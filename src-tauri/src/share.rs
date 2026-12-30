//! A public share link to a meeting's notes.
//!
//! Share links live on nootle.ai and are end-to-end encrypted: the note is
//! encrypted here with a key of its own, only the ciphertext is uploaded, and
//! the key goes in the link's #fragment, which browsers never send to a
//! server. The share page decrypts it in the reader's browser, so nootle.ai
//! (and Vercel, which hosts it) can't read what's shared.
//!
//! The AI connector lets Claude and other cloud AI clients read the shares the
//! user ticks for it, through nootle.ai's MCP server. Its list of those shares,
//! with their keys, is sealed the same way under a key of its own, which the
//! user pastes when their AI client signs in to nootle.ai/mcp. The client's
//! token carries it with each request, so nootle.ai can open the notes in
//! memory to answer it, and never stores the key.
//!
//! When the user has it share every meeting, the connector lists copies of its
//! own instead, kept apart from share links so that turning it off revokes
//! them all and the links stay as they were. A background task keeps the
//! copies in step with the meetings.

use crate::db::{ConnectorShare, Database, MeetingShare};
use crate::export::meeting_as_markdown;
use aes_gcm::aead::{Aead, AeadCore, KeyInit, OsRng};
use aes_gcm::{Aes256Gcm, Key};
use base64::engine::general_purpose::URL_SAFE_NO_PAD as BASE64URL;
use base64::Engine;
use futures_util::{stream, StreamExt};
use std::collections::{HashMap, HashSet};
use std::sync::Arc;
use std::time::Duration;
use tokio::sync::Notify;

pub(crate) const SITE: &str = "https://nootle.ai";
/// The connector's id, key and token, as JSON.
const CONNECTOR_SETTING: &str = "ai_connector";
/// Whether the connector shares every meeting: "", "notes" or "transcript".
const SHARE_ALL_SETTING: &str = "ai_connector_share_all";
/// How often the copies are checked against the meetings, besides when asked.
const SHARE_ALL_INTERVAL: Duration = Duration::from_secs(5 * 60);
/// Uploads or revokes at once, so the first pass over a big library is quick.
const SHARE_ALL_CONCURRENCY: usize = 4;
const SHARE_ALL_DEBOUNCE: Duration = Duration::from_secs(3);
static SHARE_ALL_WAKE: Notify = Notify::const_new();
/// The connector id and list hash last uploaded, so unchanged lists aren't re-sent.
/// Held across every change to the connector (create, delete, list sync), so
/// overlapping calls can't drop a live connector's token or bring back one
/// that was just turned off.
static CONNECTOR_LOCK: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

static LAST_CONNECTOR_LIST: std::sync::Mutex<Option<(String, String)>> =
    std::sync::Mutex::new(None);

/// Encrypts `plaintext` with AES-256-GCM into the `{ iv, ciphertext }` the
/// share page decrypts with WebCrypto (the tag rides at the ciphertext's end).
fn seal(key: &Key<Aes256Gcm>, plaintext: &str) -> serde_json::Value {
    let nonce = Aes256Gcm::generate_nonce(&mut OsRng);
    let ciphertext = Aes256Gcm::new(key)
        .encrypt(&nonce, plaintext.as_bytes())
        .expect("AES-GCM encrypts any input that fits in memory");
    serde_json::json!({
        "iv": BASE64URL.encode(nonce),
        "ciphertext": BASE64URL.encode(ciphertext),
    })
}

/// Adds the sharer's referral code, for the share page's "Made with Nootle"
/// link, and `branding: false` for paid Pro, which drops that footer. Trial
/// shares stay branded.
fn with_growth(db: &Database, mut body: serde_json::Value) -> serde_json::Value {
    let (code, paid) = crate::account::share_growth(db);
    if let Some(code) = code {
        body["ref"] = code.into();
    }
    if paid {
        body["branding"] = false.into();
    }
    body
}

/// A request to nootle.ai's API (`/api/shares…` or `/api/connectors…`),
/// authorized by the share's or connector's token when given.
pub(crate) async fn send_api(
    method: reqwest::Method,
    path: &str,
    token: Option<&str>,
    body: Option<serde_json::Value>,
) -> Result<reqwest::Response, String> {
    let mut request = crate::http::CLIENT
        .request(method, format!("{SITE}/api{path}"))
        .header("User-Agent", "Nootle");
    if let Some(token) = token {
        request = request.bearer_auth(token);
    }
    if let Some(body) = body {
        request = request.json(&body);
    }
    request
        .send()
        .await
        .map_err(|e| format!("Couldn't reach nootle.ai: {e}"))
}

pub(crate) fn api_error(resp: &reqwest::Response, what: &str) -> String {
    format!("nootle.ai couldn't {what} ({}).", resp.status())
}

/// Deletes a share or connector from nootle.ai. Already gone counts as done.
async fn delete_api(path: &str, token: &str, what: &str) -> Result<(), String> {
    let resp = send_api(reqwest::Method::DELETE, path, Some(token), None).await?;
    if resp.status().is_success() || resp.status() == reqwest::StatusCode::NOT_FOUND {
        Ok(())
    } else {
        Err(api_error(&resp, what))
    }
}

/// Creates the meeting's share link, or brings the existing one up to date
/// with the meeting as it is now, keeping its link.
pub async fn share_meeting(
    db: &Arc<Database>,
    meeting_id: &str,
    include_transcript: bool,
    ai_access: bool,
) -> Result<MeetingShare, String> {
    let (share, was_listed) = save_share(db, meeting_id, include_transcript, ai_access).await?;
    // The connector lists titles, so a listed share may have a new one.
    if was_listed || ai_access {
        sync_connector(db).await?;
    }
    Ok(share)
}

/// Uploads the note and saves its share, saying whether the share was
/// already listed by the connector.
async fn save_share(
    db: &Arc<Database>,
    meeting_id: &str,
    include_transcript: bool,
    ai_access: bool,
) -> Result<(MeetingShare, bool), String> {
    crate::llm::ensure_may_send(db, "nootle.ai")?;
    let (content, existing) = {
        let (db, id) = (db.clone(), meeting_id.to_string());
        tokio::task::spawn_blocking(move || -> Result<_, String> {
            let content =
                meeting_as_markdown(&db, &id, include_transcript).map_err(|e| e.to_string())?;
            let existing = db.get_meeting_share(&id).map_err(|e| e.to_string())?;
            Ok((content, existing))
        })
        .await
        .map_err(|e| e.to_string())??
    };
    let was_listed = existing.as_ref().is_some_and(|s| s.ai_access);
    let previous = existing.as_ref().map(Upload::from);
    let upload = upload(db, previous, &content, "save the share link").await?;
    let share = db.save_meeting_share(MeetingShare {
        meeting_id: meeting_id.to_string(),
        url: format!("{SITE}/s/{}#{}", upload.id, upload.key),
        share_id: upload.id,
        key: upload.key,
        token: upload.token,
        include_transcript,
        ai_access,
        updated_at: String::new(),
    });
    let share = match share {
        Ok(share) => share,
        Err(e) => {
            let _ = revoke_deleted(db).await;
            return Err(e.to_string());
        }
    };
    Ok((share, was_listed))
}

/// A note sealed on nootle.ai: its id, its key (base64url) and the token
/// that updates or deletes it.
struct Upload {
    id: String,
    key: String,
    token: String,
}

impl From<&MeetingShare> for Upload {
    fn from(s: &MeetingShare) -> Self {
        Upload {
            id: s.share_id.clone(),
            key: s.key.clone(),
            token: s.token.clone(),
        }
    }
}

impl From<&ConnectorShare> for Upload {
    fn from(c: &ConnectorShare) -> Self {
        Upload {
            id: c.share_id.clone(),
            key: c.key.clone(),
            token: c.token.clone(),
        }
    }
}

/// Seals `content` and uploads it over `previous`, or as a new note when
/// there's none or it's gone from nootle.ai since.
async fn upload(
    db: &Database,
    previous: Option<Upload>,
    content: &str,
    what: &str,
) -> Result<Upload, String> {
    if let Some(previous) = previous {
        let key = BASE64URL
            .decode(&previous.key)
            .map_err(|e| format!("Stored share key is corrupt: {e}"))?;
        let body = with_growth(db, seal(Key::<Aes256Gcm>::from_slice(&key), content));
        let path = format!("/shares/{}", previous.id);
        let resp = send_api(
            reqwest::Method::PUT,
            &path,
            Some(&previous.token),
            Some(body),
        )
        .await?;
        if resp.status().is_success() {
            return Ok(previous);
        }
        if resp.status() != reqwest::StatusCode::NOT_FOUND {
            return Err(api_error(&resp, what));
        }
    }

    let key = Aes256Gcm::generate_key(OsRng);
    let resp = send_api(
        reqwest::Method::POST,
        "/shares",
        None,
        Some(with_growth(db, seal(&key, content))),
    )
    .await?;
    if !resp.status().is_success() {
        return Err(api_error(&resp, what));
    }
    let created = created(resp).await?;
    Ok(Upload {
        id: created.id,
        key: BASE64URL.encode(key),
        token: created.token,
    })
}

#[derive(serde::Deserialize)]
struct Created {
    id: String,
    token: String,
}

/// The id and token nootle.ai gives a new share or connector.
async fn created(resp: reqwest::Response) -> Result<Created, String> {
    resp.json()
        .await
        .map_err(|e| format!("Unexpected reply from nootle.ai: {e}"))
}

/// Deletes the shared note from nootle.ai, so the link stops working.
pub async fn unshare_meeting(db: &Database, meeting_id: &str) -> Result<(), String> {
    let Some(share) = db
        .get_meeting_share(meeting_id)
        .map_err(|e| e.to_string())?
    else {
        return Ok(());
    };
    delete_share(&share).await?;
    db.delete_meeting_share(meeting_id)
        .map_err(|e| e.to_string())?;
    if share.ai_access {
        sync_connector(db).await?;
    }
    Ok(())
}

async fn delete_share(share: &MeetingShare) -> Result<(), String> {
    delete_note(&share.share_id, &share.token, "delete the share link").await
}

async fn delete_note(id: &str, token: &str, what: &str) -> Result<(), String> {
    delete_api(&format!("/shares/{id}"), token, what).await
}

/// Takes down the share links of deleted meetings, which `Database::delete_meeting`
/// queued. One that fails stays queued for the next pass, so a link never
/// outlives its meeting because the Mac was offline.
pub async fn revoke_deleted(db: &Database) -> Result<(), String> {
    let pending = db.list_share_revocations().map_err(|e| e.to_string())?;
    let results: Vec<Result<(), String>> = stream::iter(pending)
        .map(|(share_id, token)| async move {
            delete_note(&share_id, &token, "delete the share link").await?;
            db.delete_share_revocation(&share_id)
                .map_err(|e| e.to_string())
        })
        .buffer_unordered(SHARE_ALL_CONCURRENCY)
        .collect()
        .await;
    results.into_iter().collect()
}

/// Takes a just-deleted meeting's share link down now, not at the sync task's
/// next pass, and says so when it couldn't: the notes are still readable at
/// the link until a retry gets through.
pub fn revoke_after_delete(db: &Arc<Database>, app: tauri::AppHandle) {
    let db = db.clone();
    tauri::async_runtime::spawn(async move {
        if let Err(e) = revoke_deleted(&db).await {
            tracing::warn!("Couldn't revoke a deleted meeting's share link yet: {e}");
            crate::notify(
                &app,
                "Share link still up",
                "Nootle couldn't take down the deleted meeting's share link yet. It will keep trying.",
            );
        }
    });
}

// --- AI connector ---

#[derive(serde::Serialize, serde::Deserialize)]
struct Connector {
    id: String,
    /// Opens the connector's list of shares, base64url. Only AI clients signed in with it hold it.
    key: String,
    /// Lets this Mac update or delete the connector.
    token: String,
}

/// What a person needs to connect an AI app: the MCP server's URL, and the
/// key they paste when it asks them to sign in.
#[derive(Debug, serde::Serialize)]
pub struct ConnectorAccess {
    pub server_url: String,
    pub key: String,
}

impl Connector {
    fn access(&self) -> ConnectorAccess {
        ConnectorAccess {
            server_url: format!("{SITE}/mcp"),
            key: format!("{}.{}", self.id, self.key),
        }
    }

    fn path(&self) -> String {
        format!("/connectors/{}", self.id)
    }
}

fn connector(db: &Database) -> Result<Option<Connector>, String> {
    let Some(json) = db
        .get_setting(CONNECTOR_SETTING)
        .map_err(|e| e.to_string())?
        .filter(|v| !v.is_empty())
    else {
        return Ok(None);
    };
    serde_json::from_str(&json)
        .map(Some)
        .map_err(|e| format!("Stored AI connector is corrupt: {e}"))
}

fn save_connector(db: &Database, connector: Option<&Connector>) -> Result<(), String> {
    let json = connector.map_or(Ok(String::new()), serde_json::to_string);
    db.set_setting(CONNECTOR_SETTING, &json.map_err(|e| e.to_string())?)
        .map_err(|e| e.to_string())
}

/// The list of shares the connector may read, as JSON.
fn connector_list(db: &Database) -> Result<String, String> {
    let meetings = db
        .list_connector_meetings(share_all(db).enabled)
        .map_err(|e| e.to_string())?;
    Ok(serde_json::json!({ "meetings": meetings }).to_string())
}

fn seal_connector_list(list: &str, key: &str) -> Result<serde_json::Value, String> {
    let key = BASE64URL
        .decode(key)
        .map_err(|e| format!("Stored connector key is corrupt: {e}"))?;
    Ok(seal(Key::<Aes256Gcm>::from_slice(&key), list))
}

/// The list of shares the connector may read, sealed with its `key`.
fn sealed_connector_list(db: &Database, key: &str) -> Result<serde_json::Value, String> {
    seal_connector_list(&connector_list(db)?, key)
}

/// How to connect an AI app to the connector, if it's on.
/// An AI app asking to sign in to the connector, as nootle.ai describes the
/// sealed OAuth request, so the app shows details a web page can't forge.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize, PartialEq)]
pub struct ConnectorSignIn {
    pub request: String,
    pub client_name: String,
    pub redirect_host: String,
    /// Whether nootle.ai recognises where the app sends the key. Anyone can
    /// register a client under any name, so an unknown host gets a warning.
    pub known: bool,
}

async fn describe_sign_in(request: &str) -> Result<ConnectorSignIn, String> {
    let url = reqwest::Url::parse_with_params(
        &format!("{SITE}/api/oauth/describe"),
        [("request", request)],
    )
    .map_err(|e| e.to_string())?;
    let resp = crate::http::CLIENT
        .get(url)
        .header("User-Agent", "Nootle")
        .send()
        .await
        .map_err(|e| format!("Couldn't reach nootle.ai: {e}"))?;
    if !resp.status().is_success() {
        return Err("This sign-in link has expired. Connect again from your AI app.".into());
    }
    #[derive(serde::Deserialize)]
    struct Described {
        client_name: String,
        redirect_host: String,
        #[serde(default)]
        known: bool,
    }
    let described: Described = resp.json().await.map_err(|e| e.to_string())?;
    Ok(ConnectorSignIn {
        request: request.to_string(),
        client_name: described.client_name,
        redirect_host: described.redirect_host,
        known: described.known,
    })
}

/// `nootle://connector/authorize?request=…`, opened by nootle.ai's sign-in
/// page: asks the person, in the app, whether to let that AI app in.
pub async fn handle_sign_in_link(app: tauri::AppHandle, url: &url::Url) {
    use tauri::Emitter;
    let Some(request) = crate::remote::query_value(url, "request") else {
        return;
    };
    match describe_sign_in(&request).await {
        Ok(sign_in) => {
            crate::show_main_window(&app);
            let _ = app.emit("connector-sign-in", &sign_in);
        }
        Err(e) => crate::notify(&app, "Nootle: couldn't connect", &e),
    }
}

/// Where the browser finishes signing in: the key rides in the fragment, which
/// browsers never send to a server, until the page posts it to approve.
pub fn sign_in_url(request: &str, key: &str) -> String {
    let fragment = url::form_urlencoded::Serializer::new(String::new())
        .append_pair("request", request)
        .append_pair("key", key)
        .finish();
    format!("{SITE}/oauth/connect#{fragment}")
}

pub fn connector_access(db: &Database) -> Result<Option<ConnectorAccess>, String> {
    Ok(connector(db)?.map(|c| c.access()))
}

/// The id the connector lists this meeting by, when the connector is on and
/// can read it: its share-all copy, or its share link ticked for AI.
pub fn connector_meeting_id(db: &Database, meeting_id: &str) -> Result<Option<String>, String> {
    if connector(db)?.is_none() {
        return Ok(None);
    }
    let id = if share_all(db).enabled {
        db.get_connector_share(meeting_id)
            .map_err(|e| e.to_string())?
            .map(|s| s.share_id)
    } else {
        db.get_meeting_share(meeting_id)
            .map_err(|e| e.to_string())?
            .filter(|s| s.ai_access)
            .map(|s| s.share_id)
    };
    Ok(id)
}

/// Turns the connector on with a new key, replacing (and so revoking) any
/// earlier one.
pub async fn create_connector(db: &Arc<Database>) -> Result<ConnectorAccess, String> {
    crate::llm::ensure_may_send(db, "nootle.ai")?;
    let _lock = CONNECTOR_LOCK.lock().await;
    // The old key is revoked before its token is dropped: if that fails,
    // nothing changes and the user can try again.
    if let Some(old) = connector(db)? {
        delete_api(&old.path(), &old.token, "revoke the old connector key").await?;
        save_connector(db, None)?;
    }
    let key = BASE64URL.encode(Aes256Gcm::generate_key(OsRng));
    let body = sealed_connector_list(db, &key)?;
    let resp = send_api(reqwest::Method::POST, "/connectors", None, Some(body)).await?;
    if !resp.status().is_success() {
        return Err(api_error(&resp, "create the connector"));
    }
    let created = created(resp).await?;
    let connector = Connector {
        id: created.id,
        key,
        token: created.token,
    };
    save_connector(db, Some(&connector))?;
    Ok(connector.access())
}

/// Turns the connector off: its link stops working.
pub async fn delete_connector(db: &Database) -> Result<(), String> {
    let _lock = CONNECTOR_LOCK.lock().await;
    let Some(connector) = connector(db)? else {
        return Ok(());
    };
    delete_api(
        &connector.path(),
        &connector.token,
        "turn the connector off",
    )
    .await?;
    save_connector(db, None)?;
    set_share_all(db, ShareAll::default())
}

/// Brings the connector's list up to date with the shares, if it's on and
/// the list changed since this app last sent it.
async fn sync_connector(db: &Database) -> Result<(), String> {
    if crate::llm::local_only_enabled(db) {
        return Ok(());
    }
    let _lock = CONNECTOR_LOCK.lock().await;
    let Some(connector) = connector(db)? else {
        return Ok(());
    };
    let list = connector_list(db)?;
    let sent = Some((
        connector.id.clone(),
        crate::knowledge::content_hash(list.as_bytes()),
    ));
    if *LAST_CONNECTOR_LIST.lock().map_err(|e| e.to_string())? == sent {
        return Ok(());
    }
    let body = seal_connector_list(&list, &connector.key)?;
    let resp = send_api(
        reqwest::Method::PUT,
        &connector.path(),
        Some(&connector.token),
        Some(body),
    )
    .await?;
    if resp.status() == reqwest::StatusCode::NOT_FOUND {
        save_connector(db, None)?;
        return Err(
            "The AI connector is gone from nootle.ai. Set it up again in Settings → Integrations."
                .into(),
        );
    }
    if !resp.status().is_success() {
        return Err(api_error(&resp, "update the AI connector"));
    }
    *LAST_CONNECTOR_LIST.lock().map_err(|e| e.to_string())? = sent;
    Ok(())
}

// --- Sharing every meeting with the connector ---

#[derive(Debug, Default, Clone, Copy, PartialEq, serde::Serialize, serde::Deserialize)]
pub struct ShareAll {
    pub enabled: bool,
    pub include_transcript: bool,
}

impl ShareAll {
    const OPTIONS: [(&'static str, ShareAll); 2] = [
        (
            "notes",
            ShareAll {
                enabled: true,
                include_transcript: false,
            },
        ),
        (
            "transcript",
            ShareAll {
                enabled: true,
                include_transcript: true,
            },
        ),
    ];

    fn from_setting(value: &str) -> Self {
        Self::OPTIONS
            .into_iter()
            .find_map(|(v, choice)| (v == value).then_some(choice))
            .unwrap_or_default()
    }

    fn as_setting(self) -> &'static str {
        Self::OPTIONS
            .into_iter()
            .find_map(|(v, choice)| (choice == self).then_some(v))
            .unwrap_or("")
    }
}

pub fn share_all(db: &Database) -> ShareAll {
    ShareAll::from_setting(
        &db.get_setting(SHARE_ALL_SETTING)
            .ok()
            .flatten()
            .unwrap_or_default(),
    )
}

/// How the connector shares one meeting while it shares every meeting.
#[derive(Debug, Default, PartialEq, serde::Serialize)]
pub struct MeetingAiSharing {
    pub shares_all: bool,
    pub include_transcript: bool,
    /// Its copy is on nootle.ai. A new or still-recording meeting's isn't yet.
    pub uploaded: bool,
}

pub fn meeting_ai_sharing(db: &Database, meeting_id: &str) -> Result<MeetingAiSharing, String> {
    let choice = share_all(db);
    if !choice.enabled {
        return Ok(MeetingAiSharing::default());
    }
    let uploaded = db
        .get_connector_share(meeting_id)
        .map_err(|e| e.to_string())?
        .is_some();
    Ok(MeetingAiSharing {
        shares_all: true,
        include_transcript: choice.include_transcript,
        uploaded,
    })
}

/// Saves whether the connector shares every meeting, and wakes the task that
/// uploads or revokes its copies to match.
pub fn set_share_all(db: &Database, choice: ShareAll) -> Result<(), String> {
    if choice.enabled {
        crate::llm::ensure_may_send(db, "nootle.ai")?;
        if connector(db)?.is_none() {
            return Err("Create a connector key first.".into());
        }
    }
    db.set_setting(SHARE_ALL_SETTING, choice.as_setting())
        .map_err(|e| e.to_string())?;
    request_share_all_sync();
    Ok(())
}

/// Asks the background task to bring the connector's copies up to date now,
/// such as when a meeting's notes are ready.
pub fn request_share_all_sync() {
    SHARE_ALL_WAKE.notify_one();
}

/// Keeps the connector's copies in step with the meetings, every few
/// minutes and whenever asked.
pub fn spawn_share_all_sync(db: Arc<Database>) {
    tauri::async_runtime::spawn(async move {
        // Out of the way of launch.
        let mut wait = Duration::from_secs(30);
        loop {
            tokio::select! {
                () = tokio::time::sleep(wait) => {}
                () = SHARE_ALL_WAKE.notified() => {
                    // A burst of edits makes one pass.
                    tokio::time::sleep(SHARE_ALL_DEBOUNCE).await;
                }
            }
            wait = SHARE_ALL_INTERVAL;
            if let Err(e) = sync_share_all(&db).await {
                tracing::warn!("Couldn't update the AI connector's meetings: {e}");
            }
        }
    });
}

/// Uploads a copy of each finished meeting that's new or changed, and
/// revokes copies the connector shouldn't hold, such as all of them once
/// sharing every meeting is off. One meeting failing doesn't stop the rest.
async fn sync_share_all(db: &Arc<Database>) -> Result<(), String> {
    if let Err(e) = revoke_deleted(db).await {
        tracing::warn!("Couldn't revoke a deleted meeting's share link yet: {e}");
    }
    let choice = share_all(db);
    let on = choice.enabled && connector(db)?.is_some() && !crate::llm::local_only_enabled(db);
    let wanted: HashSet<String> = if on {
        db.list_finished_meeting_ids()
            .map_err(|e| e.to_string())?
            .into_iter()
            .collect()
    } else {
        HashSet::new()
    };
    let mut copies: HashMap<String, ConnectorShare> = db
        .list_connector_shares()
        .map_err(|e| e.to_string())?
        .into_iter()
        .map(|c| (c.meeting_id.clone(), c))
        .collect();
    if wanted.is_empty() && copies.is_empty() {
        // Labels may have changed on meetings shared one by one.
        return if crate::llm::local_only_enabled(db) {
            Ok(())
        } else {
            sync_connector(db).await
        };
    }

    let stale: Vec<_> = copies
        .values()
        .filter(|c| !wanted.contains(&c.meeting_id))
        .cloned()
        .collect();
    let revokes = stream::iter(stale).map(|copy| async move {
        delete_note(&copy.share_id, &copy.token, "revoke the connector's copy").await?;
        db.delete_connector_share(&copy.meeting_id)
            .map_err(|e| e.to_string())
    });
    let uploads = stream::iter(wanted).map(|id| {
        let previous = copies.remove(&id);
        async move { upload_copy(db, &id, previous, choice.include_transcript).await }
    });
    let results: Vec<Result<(), String>> = revokes
        .buffer_unordered(SHARE_ALL_CONCURRENCY)
        .chain(uploads.buffer_unordered(SHARE_ALL_CONCURRENCY))
        .collect()
        .await;

    let mut first_error = None;
    for result in results {
        if let Err(e) = result {
            first_error.get_or_insert(e);
        }
    }
    // Uploads change the list, and so can label edits.
    if !crate::llm::local_only_enabled(db) {
        sync_connector(db).await?;
    }
    first_error.map_or(Ok(()), Err)
}

/// Uploads the meeting's copy if it's new or its notes changed since
/// `previous`.
async fn upload_copy(
    db: &Arc<Database>,
    meeting_id: &str,
    previous: Option<ConnectorShare>,
    include_transcript: bool,
) -> Result<(), String> {
    let content = {
        let (db, id) = (db.clone(), meeting_id.to_string());
        tokio::task::spawn_blocking(move || meeting_as_markdown(&db, &id, include_transcript))
            .await
            .map_err(|e| e.to_string())?
            .map_err(|e| e.to_string())?
    };
    let content_hash = crate::knowledge::content_hash(content.as_bytes());
    if previous
        .as_ref()
        .is_some_and(|c| c.content_hash == content_hash)
    {
        return Ok(());
    }
    let previous = previous.as_ref().map(Upload::from);
    let upload = upload(
        db,
        previous,
        &content,
        "share the meeting with the AI connector",
    )
    .await?;
    db.save_connector_share(&ConnectorShare {
        meeting_id: meeting_id.to_string(),
        share_id: upload.id,
        key: upload.key,
        token: upload.token,
        content_hash,
    })
    .map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sign_in_url_keeps_the_key_in_the_fragment() {
        let url = url::Url::parse(&sign_in_url("a+b/c=", "id.k_y-")).unwrap();
        assert_eq!(
            url.as_str().split('#').next(),
            Some("https://nootle.ai/oauth/connect")
        );
        assert_eq!(url.query(), None);
        let pairs: HashMap<_, _> =
            url::form_urlencoded::parse(url.fragment().unwrap().as_bytes()).collect();
        assert_eq!(pairs["request"], "a+b/c=");
        assert_eq!(pairs["key"], "id.k_y-");
    }

    fn decode(sealed: &serde_json::Value, field: &str) -> Vec<u8> {
        BASE64URL.decode(sealed[field].as_str().unwrap()).unwrap()
    }

    /// Opens what `seal` sealed, as the share page and nootle.ai's MCP server do.
    fn unseal(key: &Key<Aes256Gcm>, sealed: &serde_json::Value) -> aes_gcm::aead::Result<Vec<u8>> {
        Aes256Gcm::new(key).decrypt(
            aes_gcm::Nonce::from_slice(&decode(sealed, "iv")),
            decode(sealed, "ciphertext").as_slice(),
        )
    }

    #[test]
    fn sealed_notes_open_with_their_key_only() {
        let key = Aes256Gcm::generate_key(OsRng);
        let sealed = seal(&key, "# Launch sync");
        // The share page expects a 12-byte nonce and the 16-byte tag appended.
        assert_eq!(decode(&sealed, "iv").len(), 12);
        assert_eq!(
            decode(&sealed, "ciphertext").len(),
            "# Launch sync".len() + 16
        );
        assert_eq!(unseal(&key, &sealed).unwrap(), b"# Launch sync");
        let other = Aes256Gcm::generate_key(OsRng);
        assert!(unseal(&other, &sealed).is_err());
    }

    #[test]
    fn shared_note_leaves_out_the_transcript_unless_asked() {
        let db = Database::new_in_memory().unwrap();
        let meeting = db
            .create_meeting(crate::db::NewMeeting {
                title: "Launch sync".into(),
                calendar_event_id: None,
                template_id: None,
            })
            .unwrap();
        db.create_transcript_segment(crate::db::NewTranscriptSegment {
            meeting_id: meeting.id.clone(),
            speaker_label: "Sam".into(),
            text: "Secret aside".into(),
            start_ms: 0,
            end_ms: 1_000,
            confidence: 0.9,
        })
        .unwrap();
        let notes = meeting_as_markdown(&db, &meeting.id, false).unwrap();
        assert!(notes.starts_with("# Launch sync"), "{notes}");
        assert!(!notes.contains("Secret aside"), "{notes}");
        assert!(meeting_as_markdown(&db, &meeting.id, true)
            .unwrap()
            .contains("Secret aside"));
    }

    #[tokio::test]
    async fn sharing_is_refused_in_local_only_mode() {
        let db = Arc::new(Database::new_in_memory().unwrap());
        db.set_setting(crate::llm::LOCAL_ONLY_SETTING, "true")
            .unwrap();
        assert!(share_meeting(&db, "m", false, false).await.is_err());
        assert!(create_connector(&db).await.is_err());
    }

    #[test]
    fn connector_lists_only_the_shares_ticked_for_it() {
        let db = Database::new_in_memory().unwrap();
        let share = |title: &str, ai_access: bool| {
            let meeting = db
                .create_meeting(crate::db::NewMeeting {
                    title: title.into(),
                    calendar_event_id: None,
                    template_id: None,
                })
                .unwrap();
            db.save_meeting_share(MeetingShare {
                meeting_id: meeting.id,
                share_id: format!("share-{title}"),
                url: String::new(),
                key: format!("key-{title}"),
                token: "t".into(),
                include_transcript: false,
                ai_access,
                updated_at: String::new(),
            })
            .unwrap();
        };
        share("Standup", true);
        share("Offsite", true);
        share("1:1", false);
        let label = crate::ops::create_label(&db, "Private", "#aa0000", None).unwrap();
        let standup_id = db
            .list_meetings(None, true, &Default::default())
            .unwrap()
            .into_iter()
            .find(|m| m.title == "Standup")
            .unwrap()
            .id;
        db.add_meeting_label(&standup_id, &label.id).unwrap();

        let key = Aes256Gcm::generate_key(OsRng);
        let sealed = sealed_connector_list(&db, &BASE64URL.encode(key)).unwrap();
        #[derive(serde::Deserialize)]
        struct List {
            meetings: Vec<crate::db::ConnectorMeeting>,
        }
        let list: List = serde_json::from_slice(&unseal(&key, &sealed).unwrap()).unwrap();
        let mut titles: Vec<_> = list.meetings.iter().map(|m| m.title.as_str()).collect();
        titles.sort();
        assert_eq!(titles, ["Offsite", "Standup"]);
        let standup = list.meetings.iter().find(|m| m.title == "Standup").unwrap();
        assert_eq!(
            (standup.id.as_str(), standup.key.as_str()),
            ("share-Standup", "key-Standup")
        );
        assert!(!standup.date.is_empty());
        assert_eq!(standup.labels, ["Private"]);
        let offsite = list.meetings.iter().find(|m| m.title == "Offsite").unwrap();
        assert!(offsite.labels.is_empty());
    }

    #[test]
    fn deleting_a_meeting_queues_its_share_link_for_revoking() {
        let db = Database::new_in_memory().unwrap();
        let meeting = db
            .create_meeting(crate::db::NewMeeting {
                title: "Sync".into(),
                calendar_event_id: None,
                template_id: None,
            })
            .unwrap();
        db.save_meeting_share(MeetingShare {
            meeting_id: meeting.id.clone(),
            share_id: "link".into(),
            url: String::new(),
            key: "k".into(),
            token: "t".into(),
            include_transcript: false,
            ai_access: false,
            updated_at: String::new(),
        })
        .unwrap();
        assert!(db.list_share_revocations().unwrap().is_empty());

        // Every delete path (app, CLI, MCP) ends here.
        crate::ops::delete_meeting(&db, &meeting.id).unwrap();
        assert!(db.get_meeting_share(&meeting.id).unwrap().is_none());
        assert_eq!(
            db.list_share_revocations().unwrap(),
            [("link".to_string(), "t".to_string())]
        );

        db.delete_share_revocation("link").unwrap();
        assert!(db.list_share_revocations().unwrap().is_empty());
    }

    #[test]
    fn connector_meeting_id_follows_what_the_connector_lists() {
        let db = Database::new_in_memory().unwrap();
        let meeting = db
            .create_meeting(crate::db::NewMeeting {
                title: "Sync".into(),
                calendar_event_id: None,
                template_id: None,
            })
            .unwrap();
        let link = |ai_access| MeetingShare {
            meeting_id: meeting.id.clone(),
            share_id: "link".into(),
            url: String::new(),
            key: "k".into(),
            token: "t".into(),
            include_transcript: false,
            ai_access,
            updated_at: String::new(),
        };
        let id = || connector_meeting_id(&db, &meeting.id).unwrap();

        db.save_meeting_share(link(true)).unwrap();
        assert_eq!(id(), None, "no connector, no id");

        let connector = Connector {
            id: "c".into(),
            key: "k".into(),
            token: "t".into(),
        };
        save_connector(&db, Some(&connector)).unwrap();
        assert_eq!(id().as_deref(), Some("link"));

        db.save_meeting_share(link(false)).unwrap();
        assert_eq!(id(), None, "a link not ticked for AI");

        db.set_setting(SHARE_ALL_SETTING, "notes").unwrap();
        assert_eq!(id(), None, "its copy isn't uploaded yet");
        db.save_connector_share(&ConnectorShare {
            meeting_id: meeting.id.clone(),
            share_id: "copy".into(),
            key: "k".into(),
            token: "t".into(),
            content_hash: String::new(),
        })
        .unwrap();
        assert_eq!(id().as_deref(), Some("copy"));
    }

    #[test]
    fn connector_key_carries_its_id_and_key() {
        let connector = Connector {
            id: "c".into(),
            key: "k".into(),
            token: "t".into(),
        };
        let access = connector.access();
        assert_eq!(access.server_url, "https://nootle.ai/mcp");
        assert_eq!(access.key, "c.k");
    }

    #[test]
    fn share_rows_follow_their_meeting() {
        let db = Database::new_in_memory().unwrap();
        let meeting = db
            .create_meeting(crate::db::NewMeeting {
                title: "T".into(),
                calendar_event_id: None,
                template_id: None,
            })
            .unwrap();
        assert!(db.get_meeting_share(&meeting.id).unwrap().is_none());
        let share = MeetingShare {
            meeting_id: meeting.id.clone(),
            share_id: "s1".into(),
            url: "https://nootle.ai/s/s1#k".into(),
            key: "k".into(),
            token: "t".into(),
            include_transcript: false,
            ai_access: false,
            updated_at: String::new(),
        };
        db.save_meeting_share(share.clone()).unwrap();
        let saved = db
            .save_meeting_share(MeetingShare {
                include_transcript: true,
                ..share
            })
            .unwrap();
        assert!(saved.include_transcript);
        assert!(!saved.updated_at.is_empty());
        assert_eq!(
            db.get_meeting_share(&meeting.id).unwrap().unwrap().token,
            "t"
        );
        db.delete_meeting(&meeting.id).unwrap();
        assert!(db.get_meeting_share(&meeting.id).unwrap().is_none());

        let late = MeetingShare {
            share_id: "s2".into(),
            token: "t2".into(),
            ..saved
        };
        assert!(db.save_meeting_share(late).is_err());
        assert!(db
            .list_share_revocations()
            .unwrap()
            .contains(&("s2".to_string(), "t2".to_string())));
    }

    #[test]
    fn sharing_every_meeting_lists_the_connectors_own_copies() {
        let db = Database::new_in_memory().unwrap();
        let meeting = |title: &str| {
            db.create_meeting(crate::db::NewMeeting {
                title: title.into(),
                calendar_event_id: None,
                template_id: None,
            })
            .unwrap()
            .id
        };
        let (ticked, unticked) = (meeting("Standup"), meeting("1:1"));
        db.save_meeting_share(MeetingShare {
            meeting_id: ticked.clone(),
            share_id: "link".into(),
            url: String::new(),
            key: "link-key".into(),
            token: "t".into(),
            include_transcript: false,
            ai_access: true,
            updated_at: String::new(),
        })
        .unwrap();
        for id in [&ticked, &unticked] {
            db.save_connector_share(&ConnectorShare {
                meeting_id: id.clone(),
                share_id: format!("copy-{id}"),
                key: "copy-key".into(),
                token: "t".into(),
                content_hash: String::new(),
            })
            .unwrap();
        }

        let titles = |db: &Database| {
            let mut titles: Vec<_> = db
                .list_connector_meetings(share_all(db).enabled)
                .unwrap()
                .into_iter()
                .map(|m| (m.title, m.id))
                .collect();
            titles.sort();
            titles
        };
        assert_eq!(titles(&db), [("Standup".to_string(), "link".to_string())]);

        db.set_setting(SHARE_ALL_SETTING, "notes").unwrap();
        assert_eq!(
            titles(&db),
            [
                ("1:1".to_string(), format!("copy-{unticked}")),
                ("Standup".to_string(), format!("copy-{ticked}")),
            ]
        );

        // The sync task revokes a deleted meeting's copy, so its row stays
        // until then, but the connector stops listing it at once.
        db.delete_meeting(&unticked).unwrap();
        assert!(db.get_connector_share(&unticked).unwrap().is_some());
        assert_eq!(
            titles(&db),
            [("Standup".to_string(), format!("copy-{ticked}"))]
        );
    }

    #[test]
    fn share_all_choice_round_trips_and_needs_a_connector() {
        let db = Database::new_in_memory().unwrap();
        assert_eq!(share_all(&db), ShareAll::default());
        let with_transcript = ShareAll {
            enabled: true,
            include_transcript: true,
        };
        assert!(set_share_all(&db, with_transcript).is_err());

        save_connector(
            &db,
            Some(&Connector {
                id: "c".into(),
                key: BASE64URL.encode(Aes256Gcm::generate_key(OsRng)),
                token: "t".into(),
            }),
        )
        .unwrap();
        set_share_all(&db, with_transcript).unwrap();
        assert_eq!(share_all(&db), with_transcript);
        let notes_only = ShareAll {
            enabled: true,
            include_transcript: false,
        };
        set_share_all(&db, notes_only).unwrap();
        assert_eq!(share_all(&db), notes_only);
        set_share_all(&db, ShareAll::default()).unwrap();
        assert_eq!(share_all(&db), ShareAll::default());
    }

    #[test]
    fn only_finished_meetings_are_shared_with_the_connector() {
        let db = Database::new_in_memory().unwrap();
        let new = |title: &str| {
            db.create_meeting(crate::db::NewMeeting {
                title: title.into(),
                calendar_event_id: None,
                template_id: None,
            })
            .unwrap()
            .id
        };
        new("Still recording");
        let done = new("Done");
        db.update_meeting_status(&done, "summarized").unwrap();
        assert_eq!(db.list_finished_meeting_ids().unwrap(), [done]);
    }

    #[test]
    fn a_meeting_reports_its_ai_sharing() {
        let db = Database::new_in_memory().unwrap();
        let id = db
            .create_meeting(crate::db::NewMeeting {
                title: "Standup".into(),
                calendar_event_id: None,
                template_id: None,
            })
            .unwrap()
            .id;
        assert_eq!(
            meeting_ai_sharing(&db, &id).unwrap(),
            MeetingAiSharing::default()
        );

        db.set_setting(SHARE_ALL_SETTING, "transcript").unwrap();
        let pending = MeetingAiSharing {
            shares_all: true,
            include_transcript: true,
            uploaded: false,
        };
        assert_eq!(meeting_ai_sharing(&db, &id).unwrap(), pending);

        db.save_connector_share(&ConnectorShare {
            meeting_id: id.clone(),
            share_id: "copy".into(),
            key: "k".into(),
            token: "t".into(),
            content_hash: String::new(),
        })
        .unwrap();
        assert!(meeting_ai_sharing(&db, &id).unwrap().uploaded);
    }
}
