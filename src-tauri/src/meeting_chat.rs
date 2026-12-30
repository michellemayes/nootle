//! Ask Nootle inside a meeting: answers questions about the meeting and, when
//! the user asks, changes it the way the CLI and MCP server can (notes, title,
//! labels, action items, summaries, speakers, timeline comments), files a
//! Linear issue when Linear is connected, a Jira issue when a Jira workflow
//! names a project, or adds a page to Notion or Confluence when a workflow
//! for it names where pages go, or logs a note on
//! the meeting's attendees in HubSpot or Salesforce when either is connected. The library-wide
//! Ask view can do the sending part too, through `outbound_guide` and
//! `send_requested`.
//!
//! Every provider here is text in, text out, so instead of native tool calls
//! the model asks for changes in a fenced `nootle-actions` block of JSON.
//! The block is cut from the reply, each change is run against this meeting
//! only, and the outcome of each is returned so the chat can show it.

use std::collections::BTreeSet;

use anyhow::{anyhow, bail, Result};
use serde::{Deserialize, Serialize};

use crate::db::{AnnotationKind, Database, MeetingChatRow, NewMeetingAnnotation};
use crate::llm::{ChatMessage, LlmRegistry};
use crate::ops;
use crate::workflows::{Crm, JiraTarget, Wiki};

/// The fence that opens a block of changes in the model's reply.
const ACTIONS_FENCE: &str = "```nootle-actions";
/// How much of the current notes the model sees, in characters.
const NOTES_PREVIEW_CHARS: usize = 6_000;
/// Who comments the chat pins to the timeline are shown as by.
const ANNOTATION_AUTHOR: &str = "Ask Nootle";

/// App events that refresh the views a change touched. The meeting's own
/// update event carries the meeting, so it's `MEETING_UPDATED`; the rest
/// carry its ID. Timeline comments need none: the timeline polls.
pub const MEETING_UPDATED: &str = "meeting-updated";
const LABELS: &[&str] = &["labels-updated"];
const INSIGHTS: &[&str] = &["insights-updated"];
const SUMMARIES: &[&str] = &["summaries-updated"];
const TRANSCRIPT: &[&str] = &["transcript-replaced", "analytics-ready"];

/// A change the model asked for, scoped to the open meeting.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "action", rename_all = "snake_case")]
pub enum ChatAction {
    AddToNotes {
        markdown: String,
    },
    RenameMeeting {
        title: String,
    },
    AddLabels {
        labels: Vec<String>,
    },
    RemoveLabels {
        labels: Vec<String>,
    },
    AddActionItem {
        task: String,
        assignee: Option<String>,
        due_date: Option<String>,
    },
    UpdateActionItem {
        id: String,
        status: Option<String>,
        assignee: Option<String>,
        due_date: Option<String>,
    },
    Summarize {
        template: String,
    },
    RenameSpeaker {
        from: String,
        to: String,
    },
    AddComment {
        at: String,
        text: String,
    },
    CreateLinearIssue {
        title: String,
        description: Option<String>,
        team: Option<String>,
    },
    CreateJiraIssue {
        title: String,
        description: Option<String>,
    },
    CreateNotionPage {
        title: String,
        markdown: String,
    },
    CreateConfluencePage {
        title: String,
        markdown: String,
    },
    LogHubspotNote {
        markdown: String,
    },
    LogSalesforceTask {
        markdown: String,
    },
}

impl ChatAction {
    /// Whether it sends meeting content to another tool. Those wait for the
    /// user to press Send: what a model asks for can be steered by anything
    /// said in the meeting, and a send can't be taken back.
    fn is_outbound(&self) -> bool {
        self.destination().is_some()
    }

    /// Whether it changes or removes something already in the meeting. Those
    /// wait for the user to press Apply too, so text said in the meeting can't
    /// quietly rewrite the record of it. Additions run at once.
    fn rewrites(&self) -> bool {
        self.change().is_some()
    }

    fn needs_approval(&self) -> bool {
        self.is_outbound() || self.rewrites()
    }

    /// What pressing Apply will change, such as "Rename Speaker 2 to “Priya”".
    fn change(&self) -> Option<String> {
        Some(match self {
            ChatAction::RenameMeeting { title } => {
                format!("Rename the meeting “{}”", title.trim())
            }
            ChatAction::RemoveLabels { labels } => format!("Remove {}", labels.join(", ")),
            ChatAction::UpdateActionItem {
                status,
                assignee,
                due_date,
                ..
            } => {
                let changes: Vec<String> = [
                    status.as_deref().map(|s| format!("mark it {s}")),
                    assignee.as_deref().map(|a| format!("assign it to {a}")),
                    due_date.as_deref().map(|d| {
                        if d.trim().is_empty() {
                            "clear its due date".to_string()
                        } else {
                            format!("make it due {d}")
                        }
                    }),
                ]
                .into_iter()
                .flatten()
                .collect();
                format!("Update an action item: {}", changes.join(", "))
            }
            ChatAction::RenameSpeaker { from, to } => {
                format!("Rename {} to “{}”", from.trim(), to.trim())
            }
            _ => return None,
        })
    }

    /// What will be sent, shown on the Send card so the user reads the content
    /// and not only its title before it leaves Nootle.
    fn preview(&self) -> String {
        match self {
            ChatAction::CreateLinearIssue {
                description, team, ..
            } => {
                let team = team
                    .as_deref()
                    .map(|t| format!("Team: {}\n\n", t.trim()))
                    .unwrap_or_default();
                format!("{team}{}", description.as_deref().unwrap_or_default())
            }
            ChatAction::CreateJiraIssue { description, .. } => {
                description.clone().unwrap_or_default()
            }
            ChatAction::CreateNotionPage { markdown, .. }
            | ChatAction::CreateConfluencePage { markdown, .. }
            | ChatAction::LogHubspotNote { markdown }
            | ChatAction::LogSalesforceTask { markdown } => markdown.clone(),
            _ => String::new(),
        }
    }

    /// What pressing Send will do, such as "File “Fix login” in Linear".
    fn destination(&self) -> Option<String> {
        Some(match self {
            ChatAction::CreateLinearIssue { title, .. } => {
                format!("File “{}” in Linear", title.trim())
            }
            ChatAction::CreateJiraIssue { title, .. } => format!("File “{}” in Jira", title.trim()),
            ChatAction::CreateNotionPage { title, .. } => {
                format!("Add “{}” to Notion", title.trim())
            }
            ChatAction::CreateConfluencePage { title, .. } => {
                format!("Add “{}” to Confluence", title.trim())
            }
            ChatAction::LogHubspotNote { .. } => "Log a note in HubSpot".into(),
            ChatAction::LogSalesforceTask { .. } => "Log a task in Salesforce".into(),
            _ => return None,
        })
    }
}

/// Something Ask Nootle prepared to send to another tool, kept with its reply
/// until the user sends or dismisses it.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PendingSend {
    pub id: String,
    /// A change to this meeting, applied here, rather than a send.
    #[serde(default)]
    pub local: bool,
    /// The content that Send will deliver.
    #[serde(default)]
    pub preview: String,
    action: ChatAction,
    /// Where it came from, signed onto what's sent.
    note: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    meeting_id: Option<String>,
}

fn pending(action: ChatAction, note: &str, meeting_id: Option<&str>) -> ActionOutcome {
    ActionOutcome {
        ok: true,
        summary: action
            .destination()
            .or_else(|| action.change())
            .unwrap_or_default(),
        url: None,
        fix: None,
        pending: Some(PendingSend {
            id: uuid::Uuid::new_v4().simple().to_string(),
            local: action.rewrites(),
            preview: action.preview().trim().to_string(),
            action,
            note: note.to_string(),
            meeting_id: meeting_id.map(str::to_string),
        }),
    }
}

/// One change's result, worded for the user: "Added to your notes", or why
/// it failed.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ActionOutcome {
    pub ok: bool,
    pub summary: String,
    /// Where the change can be seen outside Nootle, such as a new issue.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub url: Option<String>,
    /// The in-app page where a failure can be fixed.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fix: Option<String>,
    /// Set while this is waiting for the user to press Send.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pending: Option<PendingSend>,
}

const INTEGRATION_SETTINGS: &str = "/settings?tab=integrations";

/// A failure the user fixes on an in-app page, such as Settings > Integrations.
#[derive(Debug)]
struct FixOn {
    message: String,
    page: &'static str,
}

impl std::fmt::Display for FixOn {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.message)
    }
}

impl std::error::Error for FixOn {}

fn fix_in_integrations(message: impl std::fmt::Display) -> anyhow::Error {
    FixOn {
        message: message.to_string(),
        page: INTEGRATION_SETTINGS,
    }
    .into()
}

/// A change made: what to tell the user, a link to it outside Nootle, and the
/// events that refresh what it touched.
#[derive(Debug)]
struct Done {
    summary: String,
    url: Option<String>,
    events: &'static [&'static str],
}

impl From<Done> for ActionOutcome {
    fn from(done: Done) -> Self {
        ActionOutcome {
            ok: true,
            summary: done.summary,
            url: done.url,
            fix: None,
            pending: None,
        }
    }
}

/// Linear, opened on the first issue a reply files and reused for the rest,
/// with the default team and project once they're known.
struct LinearTarget {
    client: crate::linear::Linear,
    defaults: Option<(String, Option<String>)>,
}

#[derive(Debug, Default, Serialize)]
pub struct MeetingChatReply {
    pub reply: String,
    pub actions: Vec<ActionOutcome>,
    /// The app events to send so open views show the changes.
    #[serde(skip)]
    pub events: BTreeSet<&'static str>,
}

/// One message of a meeting's saved Ask Nootle conversation.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ChatTurn {
    pub role: String,
    pub content: String,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub actions: Vec<ActionOutcome>,
}

impl ChatTurn {
    pub fn user(content: &str) -> Self {
        ChatTurn {
            role: "user".into(),
            content: content.into(),
            actions: Vec::new(),
        }
    }

    pub fn assistant(content: &str, actions: Vec<ActionOutcome>) -> Self {
        ChatTurn {
            role: "assistant".into(),
            content: content.into(),
            actions,
        }
    }

    /// The message as the model rereads it: what it changed is spelled out,
    /// so a later turn knows the notes already hold what it added.
    fn for_model(&self) -> ChatMessage {
        let mut content = self.content.clone();
        if !self.actions.is_empty() {
            let changes: Vec<String> = self
                .actions
                .iter()
                .map(|a| {
                    if a.pending.is_some() {
                        format!(
                            "Not sent yet, waiting for the user to press Send: {}",
                            a.summary
                        )
                    } else if a.ok {
                        a.summary.clone()
                    } else {
                        format!("Failed: {}", a.summary)
                    }
                })
                .collect();
            content = format!("{content}\n\n[Changes made: {}]", changes.join("; "))
                .trim()
                .to_string();
        }
        ChatMessage {
            role: self.role.clone(),
            content,
        }
    }
}

/// A meeting's saved Ask Nootle conversation, oldest first.
pub fn conversation(db: &Database, meeting_id: &str) -> Result<Vec<ChatTurn>> {
    Ok(db
        .list_meeting_chat(meeting_id)?
        .into_iter()
        .map(|row| ChatTurn {
            actions: row
                .actions_json
                .and_then(|json| serde_json::from_str(&json).ok())
                .unwrap_or_default(),
            role: row.role,
            content: row.content,
        })
        .collect())
}

/// Adds turns to the end of a meeting's saved conversation.
pub fn save(db: &Database, meeting_id: &str, turns: &[ChatTurn]) -> Result<()> {
    let rows = turns
        .iter()
        .map(|turn| {
            Ok(MeetingChatRow {
                role: turn.role.clone(),
                content: turn.content.clone(),
                actions_json: if turn.actions.is_empty() {
                    None
                } else {
                    Some(serde_json::to_string(&turn.actions)?)
                },
            })
        })
        .collect::<Result<Vec<_>>>()?;
    Ok(db.append_meeting_chat(meeting_id, &rows)?)
}

/// Answers `user_message` about a meeting, with the meeting's saved
/// conversation as context, makes any changes the reply asks for, and saves
/// the exchange.
pub async fn chat(
    db: &Database,
    llm: &LlmRegistry,
    meeting_id: &str,
    user_message: &str,
    provider_name: &str,
    model: &str,
) -> Result<MeetingChatReply> {
    let provider = llm
        .get_provider(provider_name)
        .ok_or_else(|| anyhow!("Provider '{}' not found", provider_name))?;
    let transcript = db.get_transcript(meeting_id)?;
    let system = format!(
        "{}\n\n{}\n\n{}",
        crate::summarization::transcript_chat_prompt(db, meeting_id, &transcript),
        meeting_state(db, meeting_id, &transcript)?,
        actions_guide(db)
    );
    let history = conversation(db, meeting_id)?
        .iter()
        .map(ChatTurn::for_model)
        .collect();
    let messages = ops::prompt_with_history(system, history, user_message);
    let raw = crate::chat_stop::until_stopped(provider.chat(messages, model)).await?;

    let (reply, requested) = split_actions(&raw);
    let mut out = MeetingChatReply {
        reply,
        ..Default::default()
    };
    let mut linear = None;
    for action in requested {
        let result = match action {
            Ok(action) if action.needs_approval() => {
                let note = source_note(db, meeting_id)?;
                out.actions.push(pending(action, &note, Some(meeting_id)));
                continue;
            }
            Ok(action) => {
                run(
                    db,
                    llm,
                    &mut linear,
                    meeting_id,
                    action,
                    provider_name,
                    model,
                )
                .await
            }
            Err(e) => Err(e),
        };
        if let Ok(done) = &result {
            out.events.extend(done.events);
        }
        out.actions.push(outcome(result));
    }
    let turns = [
        ChatTurn::user(user_message),
        ChatTurn::assistant(&out.reply, out.actions.clone()),
    ];
    if let Err(e) = save(db, meeting_id, &turns) {
        tracing::warn!("Couldn't save the Ask Nootle conversation: {e}");
    }
    Ok(out)
}

fn outcome(result: Result<Done>) -> ActionOutcome {
    match result {
        Ok(done) => done.into(),
        Err(e) => ActionOutcome {
            ok: false,
            summary: e.to_string(),
            url: None,
            fix: e.downcast_ref::<FixOn>().map(|f| f.page.to_string()),
            pending: None,
        },
    }
}

/// Readies what a library-wide Ask reply asks to send (Linear issues, Notion
/// or Confluence pages), each signed with `note`, for the user to send.
/// Returns the reply without its block and each one's outcome.
pub fn send_requested(raw: &str, note: &str) -> (String, Vec<ActionOutcome>) {
    let (reply, requested) = split_actions(raw);
    let outcomes = requested
        .into_iter()
        .map(|action| match action {
            Ok(ChatAction::LogHubspotNote { .. } | ChatAction::LogSalesforceTask { .. }) => {
                outcome(Err(anyhow!(CRM_NEEDS_A_MEETING)))
            }
            Ok(action) if action.is_outbound() => pending(action, note, None),
            Ok(_) => outcome(Err(anyhow!(
                "Changes to a meeting only work in Ask Nootle inside that meeting"
            ))),
            Err(e) => outcome(Err(e)),
        })
        .collect();
    (reply, outcomes)
}

/// Sends or dismisses what `id` is waiting on, and saves the result with its
/// reply. A send that fails stays waiting so it can be tried again.
pub async fn resolve_pending(
    db: &Database,
    id: &str,
    send_it: bool,
) -> Result<Option<ActionOutcome>> {
    let (stored, mut actions) = db
        .find_chat_actions(id)?
        .and_then(|stored| {
            let actions: Vec<ActionOutcome> = serde_json::from_str(&stored.actions_json).ok()?;
            Some((stored, actions))
        })
        .ok_or_else(|| anyhow!("That's already been sent or dismissed"))?;
    let at = actions
        .iter()
        .position(|a| a.pending.as_ref().is_some_and(|p| p.id == id))
        .ok_or_else(|| anyhow!("That's already been sent or dismissed"))?;
    let result = if send_it {
        let waiting = actions[at]
            .pending
            .clone()
            .expect("found by its pending id");
        let sent = outcome(send_pending(db, waiting).await);
        if !sent.ok {
            return Ok(Some(sent));
        }
        actions[at] = sent.clone();
        Some(sent)
    } else {
        actions.remove(at);
        None
    };
    db.save_chat_actions(&stored, &serde_json::to_string(&actions)?)?;
    Ok(result)
}

async fn send_pending(db: &Database, waiting: PendingSend) -> Result<Done> {
    if waiting.action.rewrites() {
        let meeting_id = waiting
            .meeting_id
            .as_deref()
            .ok_or_else(|| anyhow!("Changes to a meeting only work inside that meeting"))?;
        return change(db, meeting_id, waiting.action);
    }
    let crm = match &waiting.action {
        ChatAction::LogHubspotNote { markdown } => Some((Crm::HubSpot, markdown)),
        ChatAction::LogSalesforceTask { markdown } => Some((Crm::Salesforce, markdown)),
        _ => None,
    };
    if let Some((crm, markdown)) = crm {
        let meeting_id = waiting
            .meeting_id
            .as_deref()
            .ok_or_else(|| anyhow!(CRM_NEEDS_A_MEETING))?;
        return log_in_crm(db, crm, meeting_id, markdown).await;
    }
    send(db, &mut None, waiting.action, &waiting.note).await
}

const ACTIONS_GUIDE: &str = r###"## Changing this meeting

You can also change this meeting when the user asks you to (e.g. "put those in my notes", "tag this as Interview", "add an action item for me to email Dena", "mark that done", "write a follow-up email summary", "Speaker 2 is Priya"). To do so, end your reply with one block like this, listing every change:

```nootle-actions
[
  {"action": "add_to_notes", "markdown": "## Questions to ask\n- ..."},
  {"action": "rename_meeting", "title": "..."},
  {"action": "add_labels", "labels": ["Interview"]},
  {"action": "remove_labels", "labels": ["..."]},
  {"action": "add_action_item", "task": "...", "assignee": "name or null", "due_date": "YYYY-MM-DD or null"},
  {"action": "update_action_item", "id": "action item id from the list above", "status": "open|done|cancelled", "assignee": "...", "due_date": "YYYY-MM-DD, or \"\" to clear"},
  {"action": "summarize", "template": "summary template name from the list above"},
  {"action": "rename_speaker", "from": "Speaker 2", "to": "Priya"},
  {"action": "add_comment", "at": "mm:ss", "text": "a comment pinned to that moment of the timeline"}
]
```

Rules:
- Only include the block when the user asks for a change. Never change anything they didn't ask for.
- add_to_notes appends to the end of the user's notes; it never replaces them. Write the full content to add as Markdown. When the user points at something earlier in the conversation ("those", "that list"), copy it in full, not a reference to it.
- Labels not yet created are created. In update_action_item, omit fields you aren't changing.
- Above the block, say briefly what you did, as done. Nootle runs each change and shows the user whether it worked, so don't repeat the content you added. Renaming the meeting or a speaker, removing labels and updating action items wait for the user to press Apply: describe those as ready to apply.
- You can't delete meetings or run workflows. If asked, say so and point the user to the meeting's menus."###;

const NO_SENDING: &str = "- You can't send anything outside Nootle. If asked, say so.";

const LINEAR_GUIDE: &str = r###"## Filing in Linear

Linear is connected. When the user asks for an issue or ticket ("file that in Linear", "make a ticket for the explainer copy"), add this to the block, one per issue:

  {"action": "create_linear_issue", "title": "under 80 characters, what needs doing", "description": "Markdown: what needs doing, why, and who owns it, from what was discussed", "team": "only when the user names a team: its name or key"}

Nootle files it in their default Linear team unless the user names one, and links it under your reply. If Nootle asked which team to use, ask the user and wait; don't file again until they name one."###;

const JIRA_GUIDE: &str = r###"## Filing in Jira

Jira is connected. When the user asks for a Jira issue or ticket ("file that in Jira", "open a Jira ticket for the login bug"), add this to the block, one per issue:

  {"action": "create_jira_issue", "title": "under 80 characters, what needs doing", "description": "Markdown: what needs doing, why, and who owns it, from what was discussed"}

Nootle files it in the project their Jira workflow uses and links it under your reply."###;

/// How to log the meeting in `crm`.
fn crm_guide(crm: Crm) -> String {
    let name = crm.name();
    let (action, what, on) = match crm {
        Crm::HubSpot => ("log_hubspot_note", "one note", "HubSpot contact"),
        Crm::Salesforce => (
            "log_salesforce_task",
            "a completed task",
            "Salesforce contact or open lead",
        ),
    };
    format!(
        r###"## Logging in {name}

{name} is connected. When the user asks to log or save something in {name} or their CRM ("log this call in {name}", "put the next steps on their {name} record"), add this to the block once:

  {{"action": "{action}", "markdown": "the note as Markdown (short headings, bullet lists), written from what was discussed"}}

Nootle logs it as {what}, titled with the meeting's name, on each calendar attendee who is a {on}, and says who under your reply."###
    )
}

/// How to add a page to `wiki`, which a workflow already writes pages to.
fn wiki_guide(wiki: Wiki) -> String {
    let (name, place) = (wiki.name(), wiki.place());
    let tag = name.to_lowercase();
    format!(
        r###"## Pages in {name}

{name} is connected. When the user asks for a {name} page or doc ("put the decisions in {name}", "write this up as a {name} page"), add this to the block, one per page:

  {{"action": "create_{tag}_page", "title": "the page's title", "markdown": "the full page as Markdown (headings, bullet lists, paragraphs), written from what was discussed"}}

Nootle adds it to the {name} {place} their meeting workflow uses and links it under your reply."###
    )
}

const CRM_NEEDS_A_MEETING: &str =
    "CRM logging goes on a meeting's attendees, so log it from Ask Nootle inside that meeting";

const ONLY_WHAT_WAS_ASKED: &str =
    "Only send what the user asked for. Nothing else can be sent outside Nootle. Each one waits under your reply for the user to press Send, so say what you prepared, never that it was sent.";

fn ensure_may_act(db: &Database) -> Result<(), String> {
    crate::llm::ensure_may_send_to_integrations(db)?;
    crate::account::require_pro(db, crate::account::ProFeature::Actions)
}

const OUTBOUND_GUIDE: &str = r###"## Sending to other tools

When the user asks you to send something to another tool, end your reply with one block like this, listing everything to send:

```nootle-actions
[
  {"action": "...", ...}
]
```

Above the block, say briefly what you prepared. Nothing is sent until the user presses Send under your reply, so never say it was sent, and don't repeat the content. You can't change meetings from here; if asked, say so and point the user to Ask Nootle inside the meeting."###;

/// How to file Linear or Jira issues and add Notion or Confluence pages, for each
/// that's set up, when meetings may leave this Mac.
fn outbound_tools(db: &Database) -> Vec<String> {
    if ensure_may_act(db).is_err() {
        return Vec::new();
    }
    let mut tools = Vec::new();
    if crate::linear::is_connected(db) {
        tools.push(LINEAR_GUIDE.to_string());
    }
    if JiraTarget::find(db).is_some() {
        tools.push(JIRA_GUIDE.to_string());
    }
    for wiki in [Wiki::Notion, Wiki::Confluence] {
        if wiki.target(db).is_some() {
            tools.push(wiki_guide(wiki));
        }
    }
    tools
}

/// What can be sent from inside a meeting: everything the library-wide Ask
/// can send, plus CRM logging, which goes on the meeting's attendees.
fn meeting_tools(db: &Database) -> Vec<String> {
    let mut tools = outbound_tools(db);
    if ensure_may_act(db).is_ok() {
        tools.extend(
            [Crm::HubSpot, Crm::Salesforce]
                .into_iter()
                .filter(|c| c.is_connected(db))
                .map(crm_guide),
        );
    }
    tools
}

/// `intro` followed by what can be sent, or `None` when nothing can be.
fn with_tools(intro: &str, tools: Vec<String>) -> Option<String> {
    (!tools.is_empty())
        .then(|| format!("{intro}\n\n{}\n\n{ONLY_WHAT_WAS_ASKED}", tools.join("\n\n")))
}

/// What the library-wide Ask can send, or `None` when it can send nothing.
pub fn outbound_guide(db: &Database) -> Option<String> {
    with_tools(OUTBOUND_GUIDE, outbound_tools(db))
}

/// The changes the model may ask for: always the meeting's own, plus what it
/// can send to other tools.
fn actions_guide(db: &Database) -> String {
    with_tools(ACTIONS_GUIDE, meeting_tools(db))
        .unwrap_or_else(|| format!("{ACTIONS_GUIDE}\n{NO_SENDING}"))
}

/// The meeting as it stands, for the model to act on: title, labels, notes,
/// action items, speakers, and the templates and labels it can use.
fn meeting_state(
    db: &Database,
    meeting_id: &str,
    transcript: &[crate::db::TranscriptSegment],
) -> Result<String> {
    let meeting = db.get_meeting(meeting_id)?;
    let names = |labels: Vec<crate::db::Label>| {
        labels
            .into_iter()
            .map(|l| l.name)
            .collect::<Vec<_>>()
            .join(", ")
    };
    let templates = db
        .list_templates()?
        .into_iter()
        .map(|t| t.name)
        .collect::<Vec<_>>()
        .join(", ");
    let notes = ops::shown_notes(&meeting).0.trim();
    let notes = match notes.char_indices().nth(NOTES_PREVIEW_CHARS) {
        _ if notes.is_empty() => "(none yet)".to_string(),
        Some((cut, _)) => format!("{}\n…(longer; you only see the start)", &notes[..cut]),
        None => notes.to_string(),
    };
    let action_items = db
        .get_insights_for_meeting(meeting_id)?
        .into_iter()
        .filter_map(|i| {
            let id = i.action_item_id?;
            let mut line = format!("- [{id}] {} ({})", i.content, i.status.unwrap_or_default());
            if let Some(a) = i.assignee.filter(|a| !a.is_empty()) {
                line += &format!(", assignee: {a}");
            }
            if let Some(d) = i.due_date.filter(|d| !d.is_empty()) {
                line += &format!(", due {d}");
            }
            Some(line)
        })
        .collect::<Vec<_>>()
        .join("\n");

    Ok(format!(
        "## This meeting now\n\
         Today is {today}.\n\
         Title: {title}\n\
         Labels: {labels}\n\
         Speakers: {speakers}\n\
         Action items:\n{items}\n\
         The user's notes:\n<notes>\n{notes}\n</notes>\n\
         All labels: {all_labels}\n\
         Summary templates: {templates}",
        today = crate::commitments::today(),
        title = meeting.title,
        labels = or_none(names(db.get_meeting_labels(meeting_id)?)),
        speakers = or_none(crate::room_recap::speakers_in_order(transcript).join(", ")),
        items = or_none(action_items),
        all_labels = or_none(names(db.list_labels()?)),
        templates = or_none(templates),
    ))
}

fn or_none(s: String) -> String {
    if s.is_empty() {
        "(none)".into()
    } else {
        s
    }
}

/// Cuts every `nootle-actions` block out of a reply, returning the text left
/// and the changes the blocks asked for. A block that isn't valid JSON, or a
/// change Nootle doesn't know, comes back as an error to show the user.
pub fn split_actions(raw: &str) -> (String, Vec<Result<ChatAction>>) {
    let mut text = String::new();
    let mut actions = Vec::new();
    let mut rest = raw;
    while let Some(start) = rest.find(ACTIONS_FENCE) {
        text.push_str(&rest[..start]);
        let body_start = start + ACTIONS_FENCE.len();
        let (body, after) = match rest[body_start..].find("```") {
            Some(end) => (
                &rest[body_start..body_start + end],
                &rest[body_start + end + 3..],
            ),
            None => (&rest[body_start..], ""),
        };
        actions.extend(parse_actions(body));
        rest = after;
    }
    text.push_str(rest);
    (text.trim().to_string(), actions)
}

fn parse_actions(body: &str) -> Vec<Result<ChatAction>> {
    let items = match serde_json::from_str::<serde_json::Value>(body.trim()) {
        Ok(serde_json::Value::Array(items)) => items,
        Ok(item @ serde_json::Value::Object(_)) => vec![item],
        _ => {
            return vec![Err(anyhow!(
                "Couldn't read the changes Nootle asked for, so nothing was changed"
            ))]
        }
    };
    items
        .into_iter()
        .map(|item| {
            let name = item["action"].as_str().unwrap_or("?").to_string();
            serde_json::from_value(item)
                .map_err(|_| anyhow!("Skipped a change Nootle can't make ({name})"))
        })
        .collect()
}

/// Runs one change on the meeting.
async fn run(
    db: &Database,
    llm: &LlmRegistry,
    linear: &mut Option<LinearTarget>,
    meeting_id: &str,
    action: ChatAction,
    provider: &str,
    model: &str,
) -> Result<Done> {
    let (summary, events): (String, &'static [&'static str]) = match action {
        ChatAction::Summarize { template } => {
            let template = db
                .list_templates()?
                .into_iter()
                .find(|t| t.id == template || t.name.eq_ignore_ascii_case(template.trim()))
                .ok_or_else(|| anyhow!("No summary template named “{template}”"))?;
            crate::summarization::summarize_meeting(
                db,
                llm,
                meeting_id,
                &template.id,
                provider,
                model,
            )
            .await?;
            (format!("Wrote a {} summary", template.name), SUMMARIES)
        }
        action @ (ChatAction::CreateLinearIssue { .. }
        | ChatAction::CreateJiraIssue { .. }
        | ChatAction::CreateNotionPage { .. }
        | ChatAction::CreateConfluencePage { .. }) => {
            return send(db, linear, action, &source_note(db, meeting_id)?).await;
        }
        ChatAction::LogHubspotNote { markdown } => {
            return log_in_crm(db, Crm::HubSpot, meeting_id, &markdown).await;
        }
        ChatAction::LogSalesforceTask { markdown } => {
            return log_in_crm(db, Crm::Salesforce, meeting_id, &markdown).await;
        }
        action => return change(db, meeting_id, action),
    };
    Ok(Done {
        summary,
        url: None,
        events,
    })
}

/// Makes a change to the meeting that needs no LLM and sends nothing.
fn change(db: &Database, meeting_id: &str, action: ChatAction) -> Result<Done> {
    let (summary, events): (String, &'static [&'static str]) = match action {
        ChatAction::AddToNotes { markdown } => {
            ops::append_notes(db, meeting_id, &markdown)?;
            ("Added to your notes".into(), &[MEETING_UPDATED])
        }
        ChatAction::RenameMeeting { title } => {
            let patch = ops::MeetingPatch {
                title: Some(title),
                ..Default::default()
            };
            let meeting = ops::update_meeting(db, meeting_id, patch)?;
            (
                format!("Renamed the meeting “{}”", meeting.title),
                &[MEETING_UPDATED],
            )
        }
        ChatAction::AddLabels { labels } => {
            let labels = ops::ensure_labels(db, &labels)?;
            for label in &labels {
                db.add_meeting_label(meeting_id, &label.id)?;
            }
            (format!("Added {}", label_list(labels)), LABELS)
        }
        ChatAction::RemoveLabels { labels } => {
            let all = db.list_labels()?;
            let labels = labels
                .iter()
                .map(|key| ops::find_label(&all, key.trim()).cloned())
                .collect::<Result<Vec<_>>>()?;
            for label in &labels {
                db.remove_meeting_label(meeting_id, &label.id)?;
            }
            (format!("Removed {}", label_list(labels)), LABELS)
        }
        ChatAction::AddActionItem {
            task,
            assignee,
            due_date,
        } => {
            let item = ops::add_action_item(
                db,
                meeting_id,
                &task,
                assignee.as_deref(),
                due_date.as_deref(),
            )?;
            (format!("Added action item “{}”", item.content), INSIGHTS)
        }
        ChatAction::UpdateActionItem {
            id,
            status,
            assignee,
            due_date,
        } => {
            if db.get_insight_by_action_item(&id)?.meeting_id != meeting_id {
                bail!("That action item belongs to another meeting");
            }
            if let Some(date) = due_date.as_deref().filter(|d| !d.trim().is_empty()) {
                ops::validate_due_date(date)?;
            }
            let item = ops::update_action_item(
                db,
                &id,
                status.as_deref(),
                assignee.as_deref(),
                due_date.as_deref(),
            )?;
            let status = item.status.unwrap_or_default();
            (format!("Updated “{}” ({status})", item.content), INSIGHTS)
        }
        ChatAction::RenameSpeaker { from, to } => {
            if ops::rename_speaker(db, None, meeting_id, &from, &to, false)? == 0 {
                bail!("No one called “{from}” speaks in this meeting");
            }
            (format!("Renamed {from} to {}", to.trim()), TRANSCRIPT)
        }
        ChatAction::AddComment { at, text } => {
            let start_ms = crate::transcript_import::timestamp_ms(&at)
                .ok_or_else(|| anyhow!("“{at}” isn't a time like 14:32"))?;
            ops::add_annotation(
                db,
                NewMeetingAnnotation {
                    meeting_id: meeting_id.to_string(),
                    start_ms,
                    end_ms: None,
                    kind: AnnotationKind::Comment,
                    body: text,
                    author: ANNOTATION_AUTHOR.into(),
                    by_user: false,
                },
            )?;
            let at = crate::summarization::format_ms(start_ms);
            (format!("Pinned a comment at {at}"), &[])
        }
        action => bail!("Nootle can't make that change here: {action:?}"),
    };
    Ok(Done {
        summary,
        url: None,
        events,
    })
}

/// Sends one thing to another tool, signed with `note`. Changes to a meeting
/// aren't sent anywhere, so they fail here.
async fn send(
    db: &Database,
    linear: &mut Option<LinearTarget>,
    action: ChatAction,
    note: &str,
) -> Result<Done> {
    match action {
        ChatAction::CreateLinearIssue {
            title,
            description,
            team,
        } => {
            let issue = NewIssue {
                title: &title,
                description: description.as_deref(),
                team: team.as_deref(),
            };
            create_linear_issue(db, linear, note, issue).await
        }
        ChatAction::CreateJiraIssue { title, description } => {
            create_jira_issue(db, note, &title, description.as_deref()).await
        }
        ChatAction::CreateNotionPage { title, markdown } => {
            create_wiki_page(db, note, Wiki::Notion, &title, &markdown).await
        }
        ChatAction::CreateConfluencePage { title, markdown } => {
            create_wiki_page(db, note, Wiki::Confluence, &title, &markdown).await
        }
        ChatAction::LogHubspotNote { .. } | ChatAction::LogSalesforceTask { .. } => {
            bail!(CRM_NEEDS_A_MEETING)
        }
        _ => bail!("Changes to a meeting only work in Ask Nootle inside that meeting"),
    }
}

/// A Linear issue the model asked for.
struct NewIssue<'a> {
    title: &'a str,
    description: Option<&'a str>,
    /// The team the user named, if any.
    team: Option<&'a str>,
}

/// Files an issue in the team the user named, else the default team (see
/// `Linear::defaults`), signed with `note`. A named team becomes the default
/// when there isn't one yet, so the next issue needs no name.
async fn create_linear_issue(
    db: &Database,
    linear: &mut Option<LinearTarget>,
    note: &str,
    issue: NewIssue<'_>,
) -> Result<Done> {
    let title = issue.title.trim();
    if title.is_empty() {
        bail!("Skipped a Linear issue with no title");
    }
    ensure_may_act(db).map_err(|e| anyhow!(e))?;
    let description = signed(issue.description, note);
    let target = match linear {
        Some(target) => target,
        None => linear.insert(LinearTarget {
            client: crate::linear::Linear::connected(db)
                .await
                .map_err(fix_in_integrations)?,
            defaults: None,
        }),
    };
    let (team, project) = match issue.team.map(str::trim).filter(|t| !t.is_empty()) {
        Some(named) => {
            let team = target.client.team_id(named).await.map_err(|e| anyhow!(e))?;
            let default = crate::linear::default_setting(db, "default_team_id")?;
            if default.is_none() {
                db.set_linear_setting("default_team_id", &team)?;
                db.set_linear_setting("default_project_id", "")?;
            }
            let project = if default.as_deref() == Some(team.as_str()) {
                crate::linear::default_setting(db, "default_project_id")?
            } else {
                None
            };
            (team, project)
        }
        None => match &target.defaults {
            Some(defaults) => defaults.clone(),
            None => {
                let defaults = target.client.defaults(db).await.map_err(|e| {
                    match e.downcast::<crate::linear::NoTeam>() {
                        Ok(no_team) => fix_in_integrations(no_team),
                        Err(e) => e,
                    }
                })?;
                target.defaults.insert(defaults).clone()
            }
        },
    };
    let issue = target
        .client
        .create_issue(&team, project.as_deref(), title, &description, None)
        .await
        .map_err(|e| anyhow!(e))?;
    let name = if issue.identifier.is_empty() {
        "a Linear issue".to_string()
    } else {
        issue.identifier
    };
    Ok(Done {
        summary: format!("Filed {name} “{title}”"),
        url: Some(issue.url).filter(|u| !u.is_empty()),
        events: &[],
    })
}

/// Files an issue in the Jira workflow's project, signed with `note`.
async fn create_jira_issue(
    db: &Database,
    note: &str,
    title: &str,
    description: Option<&str>,
) -> Result<Done> {
    let title = title.trim();
    if title.is_empty() {
        bail!("Skipped a Jira issue with no title");
    }
    ensure_may_act(db).map_err(|e| anyhow!(e))?;
    let jira = JiraTarget::find(db).ok_or_else(|| {
        anyhow!("Set up a Jira workflow first, so Nootle knows which project to file in")
    })?;
    let link = jira
        .file(title, &signed(description, note))
        .await
        .map_err(|e| anyhow!(e))?;
    let key = link.rsplit('/').next().unwrap_or("a Jira issue");
    Ok(Done {
        summary: format!("Filed {key} “{title}”"),
        url: Some(link),
        events: &[],
    })
}

/// Adds a page where the wiki's workflow puts them, signed with `note`.
async fn create_wiki_page(
    db: &Database,
    note: &str,
    wiki: Wiki,
    title: &str,
    markdown: &str,
) -> Result<Done> {
    let name = wiki.name();
    let title = title.trim();
    if title.is_empty() {
        bail!("Skipped a {name} page with no title");
    }
    ensure_may_act(db).map_err(|e| anyhow!(e))?;
    let (integration, location) = wiki
        .target(db)
        .ok_or_else(|| anyhow!("Set up a {name} workflow first, so Nootle knows where pages go"))?;
    let content = format!("{}\n\n{note}", markdown.trim());
    let page = wiki
        .create_page(db, &integration, &location, title, &content)
        .await
        .map_err(|e| anyhow!(e))?;
    Ok(Done {
        summary: format!("Added “{title}” to {name}"),
        url: page.output,
        events: &[],
    })
}

/// Logs `markdown` in `crm` on the meeting's attendees it has on record.
async fn log_in_crm(db: &Database, crm: Crm, meeting_id: &str, markdown: &str) -> Result<Done> {
    let markdown = markdown.trim();
    if markdown.is_empty() {
        bail!("Skipped an empty {} entry", crm.name());
    }
    ensure_may_act(db).map_err(|e| anyhow!(e))?;
    let summary = crate::workflows::log_in_crm(db, crm, meeting_id, markdown)
        .await
        .map_err(|e| anyhow!(e))?;
    Ok(Done {
        summary,
        url: None,
        events: &[],
    })
}

/// `description`, if any, followed by `note`.
fn signed(description: Option<&str>, note: &str) -> String {
    match description.map(str::trim).filter(|d| !d.is_empty()) {
        Some(d) => format!("{d}\n\n{note}"),
        None => note.to_string(),
    }
}

/// The line under anything sent out of Nootle saying which meeting it's from.
fn source_note(db: &Database, meeting_id: &str) -> Result<String> {
    Ok(format!(
        "---\nFrom the meeting “{}” in Nootle.",
        db.get_meeting(meeting_id)?.title
    ))
}

/// "label Interview" or "labels Interview, Hiring".
fn label_list(labels: Vec<crate::db::Label>) -> String {
    let s = if labels.len() == 1 { "" } else { "s" };
    let names: Vec<_> = labels.into_iter().map(|l| l.name).collect();
    format!("label{s} {}", names.join(", "))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::NewMeeting;

    fn meeting(db: &Database) -> String {
        db.create_meeting(NewMeeting {
            title: "Interview".into(),
            calendar_event_id: None,
            template_id: None,
        })
        .unwrap()
        .id
    }

    #[test]
    fn replies_lose_their_action_blocks() {
        let raw = "Done, added them.\n\n```nootle-actions\n[{\"action\": \"add_to_notes\", \"markdown\": \"- one\"}, {\"action\": \"add_labels\", \"labels\": [\"Hiring\"]}]\n```\n";
        let (text, actions) = split_actions(raw);
        assert_eq!(text, "Done, added them.");
        let actions: Vec<_> = actions.into_iter().map(Result::unwrap).collect();
        assert_eq!(
            actions,
            [
                ChatAction::AddToNotes {
                    markdown: "- one".into()
                },
                ChatAction::AddLabels {
                    labels: vec!["Hiring".into()]
                },
            ]
        );
    }

    #[test]
    fn plain_replies_ask_for_nothing() {
        let (text, actions) = split_actions("She asked about visas at 04:12.");
        assert_eq!(text, "She asked about visas at 04:12.");
        assert!(actions.is_empty());
    }

    #[test]
    fn unreadable_and_unknown_changes_are_reported() {
        let (_, actions) = split_actions("```nootle-actions\nnot json\n```");
        assert!(actions[0].is_err());
        let (_, actions) = split_actions(
            "```nootle-actions\n[{\"action\": \"delete_meeting\"}, {\"action\": \"rename_meeting\", \"title\": \"Sync\"}]\n```",
        );
        assert!(actions[0]
            .as_ref()
            .unwrap_err()
            .to_string()
            .contains("delete_meeting"));
        assert!(actions[1].is_ok());
    }

    #[tokio::test]
    async fn changes_apply_to_the_meeting_and_name_their_events() {
        let db = Database::new_in_memory().unwrap();
        let llm = LlmRegistry::new();
        let id = meeting(&db);
        let act = |action| async { run(&db, &llm, &mut None, &id, action, "none", "none").await };

        let done = act(ChatAction::AddLabels {
            labels: vec!["Hiring".into()],
        })
        .await
        .unwrap();
        assert_eq!(
            (done.summary.as_str(), done.events, done.url),
            ("Added label Hiring", LABELS, None)
        );
        assert_eq!(db.get_meeting_labels(&id).unwrap()[0].name, "Hiring");

        let done = act(ChatAction::AddActionItem {
            task: "Email Dena".into(),
            assignee: Some("".into()),
            due_date: None,
        })
        .await
        .unwrap();
        assert_eq!(done.events, INSIGHTS);
        let item = &db.get_insights_for_meeting(&id).unwrap()[0];
        assert_eq!(
            (item.content.as_str(), item.assignee.as_deref()),
            ("Email Dena", None)
        );

        let bad_date = act(ChatAction::AddActionItem {
            task: "Later".into(),
            assignee: None,
            due_date: Some("next week".into()),
        });
        assert!(bad_date.await.is_err());
        let bad_time = act(ChatAction::AddComment {
            at: "1:75".into(),
            text: "x".into(),
        });
        assert!(bad_time.await.is_err());
    }

    #[test]
    fn linear_is_offered_only_when_connected_and_allowed() {
        let db = Database::new_in_memory().unwrap();
        let offers = |db: &Database| actions_guide(db).contains("create_linear_issue");
        assert!(!offers(&db));
        assert!(actions_guide(&db).contains(NO_SENDING));

        db.set_linear_setting("api_key", "lin_api_x").unwrap();
        assert!(offers(&db));
        assert!(!actions_guide(&db).contains(NO_SENDING));

        db.set_setting(crate::llm::LOCAL_ONLY_SETTING, "true")
            .unwrap();
        assert!(!offers(&db));
    }

    fn notion_workflow(db: &Database, config: &str) {
        let notion = db.create_integration("notion", "Wiki", "{}").unwrap();
        db.create_workflow("Notes", None, None, &notion.id, "create_page", config)
            .unwrap();
    }

    #[test]
    fn notion_is_offered_only_with_a_database_to_write_to() {
        let db = Database::new_in_memory().unwrap();
        let offers = |db: &Database| actions_guide(db).contains("create_notion_page");
        notion_workflow(&db, "{}");
        assert!(!offers(&db));

        notion_workflow(&db, r#"{"database_id": " db-1 "}"#);
        assert!(offers(&db));
        assert_eq!(Wiki::Notion.target(&db).unwrap().1, "db-1");
        assert!(actions_guide(&db).contains(ONLY_WHAT_WAS_ASKED));
        assert!(!actions_guide(&db).contains("create_linear_issue"));

        db.set_setting(crate::llm::LOCAL_ONLY_SETTING, "true")
            .unwrap();
        assert!(!offers(&db));
    }

    #[test]
    fn confluence_is_offered_with_a_space_to_write_to() {
        let db = Database::new_in_memory().unwrap();
        let offers = |db: &Database| actions_guide(db).contains("create_confluence_page");
        assert!(!offers(&db));
        let wiki = db.create_integration("confluence", "Wiki", "{}").unwrap();
        db.create_workflow(
            "Notes",
            None,
            None,
            &wiki.id,
            "create_page",
            r#"{"space_key": "ENG"}"#,
        )
        .unwrap();
        assert!(offers(&db));
        assert!(!actions_guide(&db).contains("create_notion_page"));

        let (_, actions) = split_actions(
            "```nootle-actions\n{\"action\": \"create_confluence_page\", \"title\": \"Decisions\", \"markdown\": \"## Decisions\"}\n```",
        );
        assert_eq!(
            actions[0].as_ref().unwrap(),
            &ChatAction::CreateConfluencePage {
                title: "Decisions".into(),
                markdown: "## Decisions".into(),
            }
        );
    }

    #[tokio::test]
    async fn notion_pages_parse_and_need_a_title_and_a_database() {
        let (_, actions) = split_actions(
            "```nootle-actions\n[{\"action\": \"create_notion_page\", \"title\": \"Onboarding decisions\", \"markdown\": \"- Ship inline permissions\"}]\n```",
        );
        assert_eq!(
            actions[0].as_ref().unwrap(),
            &ChatAction::CreateNotionPage {
                title: "Onboarding decisions".into(),
                markdown: "- Ship inline permissions".into(),
            }
        );

        let db = Database::new_in_memory().unwrap();
        let untitled = create_wiki_page(&db, "", Wiki::Notion, " ", "x").await;
        assert!(untitled.unwrap_err().to_string().contains("no title"));
        let nowhere = create_wiki_page(&db, "", Wiki::Notion, "Decisions", "x").await;
        assert!(nowhere.unwrap_err().to_string().contains("Notion workflow"));
    }

    #[tokio::test]
    async fn linear_issues_parse_and_respect_local_only() {
        let (_, actions) = split_actions(
            "```nootle-actions\n[{\"action\": \"create_linear_issue\", \"title\": \"Write the explainer copy\", \"description\": \"Two variants\"}]\n```",
        );
        assert_eq!(
            actions[0].as_ref().unwrap(),
            &ChatAction::CreateLinearIssue {
                title: "Write the explainer copy".into(),
                description: Some("Two variants".into()),
                team: None,
            }
        );
        let (_, named) = split_actions(
            "```nootle-actions\n[{\"action\": \"create_linear_issue\", \"title\": \"x\", \"team\": \"ENG\"}]\n```",
        );
        assert!(matches!(
            named[0].as_ref().unwrap(),
            ChatAction::CreateLinearIssue { team: Some(t), .. } if t == "ENG"
        ));

        let db = Database::new_in_memory().unwrap();
        let issue = |title| NewIssue {
            title,
            description: None,
            team: None,
        };
        let empty = create_linear_issue(&db, &mut None, "", issue("  ")).await;
        assert!(empty.unwrap_err().to_string().contains("no title"));
        db.set_setting(crate::llm::LOCAL_ONLY_SETTING, "true")
            .unwrap();
        let blocked =
            create_linear_issue(&db, &mut None, "", issue("Write the explainer copy")).await;
        assert!(blocked.unwrap_err().to_string().contains("Local-only"));
    }

    #[tokio::test]
    async fn linear_failures_link_to_where_theyre_fixed() {
        let db = Database::new_in_memory().unwrap();
        let issue = NewIssue {
            title: "Write the explainer copy",
            description: None,
            team: None,
        };
        let failed = outcome(create_linear_issue(&db, &mut None, "", issue).await);
        assert!(!failed.ok);
        assert_eq!(failed.fix.as_deref(), Some(INTEGRATION_SETTINGS));

        let team = |name: &str| crate::linear::LinearTeam {
            id: name.to_lowercase(),
            name: name.into(),
            key: name[..3].to_uppercase(),
        };
        let choose = crate::linear::NoTeam(vec![team("Engineering"), team("Design")]);
        assert_eq!(
            choose.to_string(),
            "Choose a Linear team: Engineering, Design"
        );
        let wrapped = outcome(Err(fix_in_integrations(choose)));
        assert_eq!(wrapped.fix.as_deref(), Some(INTEGRATION_SETTINGS));
        assert_eq!(outcome(Err(anyhow!("Linear is down"))).fix, None);
    }

    #[tokio::test]
    async fn jira_issues_go_to_the_jira_workflows_project() {
        let db = Database::new_in_memory().unwrap();
        let id = meeting(&db);
        let file = || ChatAction::CreateJiraIssue {
            title: "Fix the login bug".into(),
            description: Some("Seen on Safari".into()),
        };
        let offers = |db: &Database| actions_guide(db).contains("create_jira_issue");
        assert!(!offers(&db));
        let unset = run(
            &db,
            &LlmRegistry::new(),
            &mut None,
            &id,
            file(),
            "none",
            "none",
        )
        .await;
        assert!(unset.unwrap_err().to_string().contains("Jira workflow"));

        let (base, requests) =
            crate::test_http::serve(vec![(201, r#"{"id": "1", "key": "ENG-9"}"#)]).await;
        let creds =
            serde_json::json!({ "base_url": base, "email": "pat@acme.com", "api_token": "tok" });
        let jira = db
            .create_integration("jira", "Jira", &creds.to_string())
            .unwrap();
        db.create_workflow(
            "Issues",
            None,
            None,
            &jira.id,
            "create_issues",
            r#"{"project_key": "ENG"}"#,
        )
        .unwrap();
        assert!(offers(&db));

        let (_, actions) = split_actions(
            "```nootle-actions\n[{\"action\": \"create_jira_issue\", \"title\": \"Fix the login bug\", \"description\": \"Seen on Safari\"}]\n```",
        );
        assert_eq!(actions[0].as_ref().unwrap(), &file());
        let done = run(
            &db,
            &LlmRegistry::new(),
            &mut None,
            &id,
            file(),
            "none",
            "none",
        )
        .await
        .unwrap();
        assert_eq!(done.summary, "Filed ENG-9 “Fix the login bug”");
        assert_eq!(done.url, Some(format!("{base}/browse/ENG-9")));
        let request = &requests.await.unwrap()[0];
        assert!(request.contains(r#""issuetype":{"name":"Task"}"#));
        assert!(request.contains("From the meeting “Interview” in Nootle."));

        db.set_setting(crate::llm::LOCAL_ONLY_SETTING, "true")
            .unwrap();
        assert!(!offers(&db));
    }

    #[test]
    fn library_ask_offers_sending_only_when_a_tool_is_set_up() {
        let db = Database::new_in_memory().unwrap();
        assert!(outbound_guide(&db).is_none());

        db.set_linear_setting("api_key", "lin_api_x").unwrap();
        let guide = outbound_guide(&db).unwrap();
        assert!(guide.contains("create_linear_issue"));
        assert!(!guide.contains("add_to_notes"));

        db.set_setting(crate::llm::LOCAL_ONLY_SETTING, "true")
            .unwrap();
        assert!(outbound_guide(&db).is_none());
    }

    #[tokio::test]
    async fn sending_waits_for_the_user_and_a_failed_send_can_be_retried() {
        let db = Database::new_in_memory().unwrap();
        let (reply, outcomes) = send_requested(
            "Done.\n```nootle-actions\n[{\"action\": \"add_to_notes\", \"markdown\": \"x\"}, {\"action\": \"create_notion_page\", \"title\": \"Decisions\", \"markdown\": \"x\"}]\n```",
            "---\nFrom Ask Nootle.",
        );
        assert_eq!(reply, "Done.");
        assert!(!outcomes[0].ok);
        assert!(outcomes[0].summary.contains("inside that meeting"));
        assert_eq!(outcomes[1].summary, "Add “Decisions” to Notion");
        let id = outcomes[1].pending.as_ref().unwrap().id.clone();

        let meeting_id = meeting(&db);
        let turn = ChatTurn::assistant(&reply, outcomes);
        assert!(turn.for_model().content.contains("Not sent yet"));
        save(&db, &meeting_id, &[turn]).unwrap();
        let saved = |db: &Database| conversation(db, &meeting_id).unwrap()[0].actions.clone();

        // No Notion workflow yet: the send fails and stays waiting.
        let failed = resolve_pending(&db, &id, true).await.unwrap().unwrap();
        assert!(!failed.ok);
        assert!(failed.summary.contains("Notion workflow"));
        assert!(saved(&db)[1].pending.is_some());

        assert_eq!(resolve_pending(&db, &id, false).await.unwrap(), None);
        assert_eq!(saved(&db).len(), 1);
        assert!(resolve_pending(&db, &id, true).await.is_err());
        assert!(resolve_pending(&db, "%", true).await.is_err());
    }

    #[test]
    fn hubspot_is_offered_only_inside_a_meeting() {
        let db = Database::new_in_memory().unwrap();
        let offers = |db: &Database| actions_guide(db).contains("log_hubspot_note");
        assert!(!offers(&db));

        db.create_integration("hubspot", "CRM", r#"{"token": "pat-1"}"#)
            .unwrap();
        assert!(offers(&db));
        assert!(outbound_guide(&db).is_none());

        db.set_setting(crate::llm::LOCAL_ONLY_SETTING, "true")
            .unwrap();
        assert!(!offers(&db));
    }

    #[tokio::test]
    async fn hubspot_notes_need_a_connection_and_an_attendee() {
        let (_, actions) = split_actions(
            "```nootle-actions\n[{\"action\": \"log_hubspot_note\", \"markdown\": \"- Send pricing\"}]\n```",
        );
        assert_eq!(
            actions[0].as_ref().unwrap(),
            &ChatAction::LogHubspotNote {
                markdown: "- Send pricing".into()
            }
        );

        let db = Database::new_in_memory().unwrap();
        let id = meeting(&db);
        let empty = log_in_crm(&db, Crm::HubSpot, &id, " ").await;
        assert!(empty.unwrap_err().to_string().contains("empty"));
        let unconnected = log_in_crm(&db, Crm::HubSpot, &id, "- Send pricing").await;
        assert!(unconnected
            .unwrap_err()
            .to_string()
            .contains("Connect HubSpot"));

        db.create_integration("hubspot", "CRM", r#"{"token": "pat-1"}"#)
            .unwrap();
        let no_attendees = log_in_crm(&db, Crm::HubSpot, &id, "- Send pricing").await;
        assert!(no_attendees
            .unwrap_err()
            .to_string()
            .contains("no calendar attendees"));

        let (_, outcomes) = send_requested(
            "```nootle-actions\n[{\"action\": \"log_hubspot_note\", \"markdown\": \"x\"}]\n```",
            "",
        );
        assert!(outcomes[0].summary.contains("CRM logging goes on"));
    }

    #[tokio::test]
    async fn salesforce_is_offered_inside_a_meeting_once_connected() {
        let db = Database::new_in_memory().unwrap();
        let offers = |db: &Database| actions_guide(db).contains("log_salesforce_task");
        assert!(!offers(&db));

        db.create_integration(
            "salesforce",
            "CRM",
            r#"{"domain": "acme.my.salesforce.com", "client_id": "k", "client_secret": "s"}"#,
        )
        .unwrap();
        assert!(offers(&db));
        assert!(!actions_guide(&db).contains("log_hubspot_note"));
        assert!(outbound_guide(&db).is_none());

        let (_, actions) = split_actions(
            "```nootle-actions\n[{\"action\": \"log_salesforce_task\", \"markdown\": \"- Send pricing\"}]\n```",
        );
        assert_eq!(
            actions[0].as_ref().unwrap(),
            &ChatAction::LogSalesforceTask {
                markdown: "- Send pricing".into()
            }
        );
        let id = meeting(&db);
        let no_attendees = log_in_crm(&db, Crm::Salesforce, &id, "- Send pricing").await;
        assert!(no_attendees
            .unwrap_err()
            .to_string()
            .contains("no calendar attendees to find in Salesforce"));
    }

    /// Replies with what it's handed in turn, and keeps every conversation it saw.
    struct ScriptedLlm {
        replies: std::sync::Mutex<Vec<String>>,
        seen: std::sync::Arc<std::sync::Mutex<Vec<Vec<ChatMessage>>>>,
    }

    #[async_trait::async_trait]
    impl crate::llm::LlmProvider for ScriptedLlm {
        fn provider_name(&self) -> &str {
            "fake"
        }
        fn available_models(&self) -> Vec<crate::llm::ModelInfo> {
            Vec::new()
        }
        async fn chat(&self, messages: Vec<ChatMessage>, _model: &str) -> Result<String> {
            self.seen.lock().unwrap().push(messages);
            Ok(self.replies.lock().unwrap().remove(0))
        }
    }

    #[test]
    fn rewrites_wait_for_apply_and_additions_run_at_once() {
        let db = Database::new_in_memory().unwrap();
        let id = meeting(&db);
        let title = db.get_meeting(&id).unwrap().title;
        let mut llm = LlmRegistry::new();
        llm.register(Box::new(ScriptedLlm {
            replies: std::sync::Mutex::new(vec![
                "Done.\n\n```nootle-actions\n[{\"action\": \"add_to_notes\", \"markdown\": \"- Ship it\"}, {\"action\": \"rename_meeting\", \"title\": \"Fired\"}]\n```".into(),
            ]),
            seen: Default::default(),
        }));
        let rt = tokio::runtime::Runtime::new().unwrap();
        let reply = rt
            .block_on(chat(&db, &llm, &id, "Add that to my notes", "fake", "m"))
            .unwrap();

        assert!(reply.actions[0].pending.is_none());
        let waiting = reply.actions[1].pending.clone().unwrap();
        assert!(waiting.local);
        assert_eq!(reply.actions[1].summary, "Rename the meeting “Fired”");
        assert_eq!(db.get_meeting(&id).unwrap().title, title);

        let applied = rt
            .block_on(resolve_pending(&db, &waiting.id, true))
            .unwrap();
        assert!(applied.unwrap().ok);
        assert_eq!(db.get_meeting(&id).unwrap().title, "Fired");
    }

    #[test]
    fn conversations_are_saved_and_reread_with_their_changes() {
        let db = Database::new_in_memory().unwrap();
        let id = meeting(&db);
        let other = meeting(&db);
        let seen = std::sync::Arc::new(std::sync::Mutex::new(Vec::new()));
        let mut llm = LlmRegistry::new();
        llm.register(Box::new(ScriptedLlm {
            replies: std::sync::Mutex::new(vec![
                "Renamed it.\n\n```nootle-actions\n[{\"action\": \"rename_meeting\", \"title\": \"Hiring sync\"}]\n```".into(),
                "You renamed it to Hiring sync.".into(),
            ]),
            seen: seen.clone(),
        }));
        let rt = tokio::runtime::Runtime::new().unwrap();
        rt.block_on(chat(&db, &llm, &id, "Call it Hiring sync", "fake", "m"))
            .unwrap();
        rt.block_on(chat(&db, &llm, &id, "What did I call it?", "fake", "m"))
            .unwrap();

        let saved = conversation(&db, &id).unwrap();
        assert_eq!(
            saved.iter().map(|t| t.content.as_str()).collect::<Vec<_>>(),
            [
                "Call it Hiring sync",
                "Renamed it.",
                "What did I call it?",
                "You renamed it to Hiring sync."
            ]
        );
        assert!(saved[1].actions[0].ok);
        assert!(conversation(&db, &other).unwrap().is_empty());

        let second = &seen.lock().unwrap()[1];
        let reread: Vec<_> = second[1..].iter().map(|m| m.content.as_str()).collect();
        assert_eq!(reread[0], "Call it Hiring sync");
        assert!(reread[1].starts_with("Renamed it.\n\n[Changes made: "));
        assert_eq!(reread[2], "What did I call it?");

        db.clear_meeting_chat(&id).unwrap();
        assert!(conversation(&db, &id).unwrap().is_empty());
        save(&db, &id, &saved).unwrap();
        assert_eq!(conversation(&db, &id).unwrap(), saved);

        db.delete_meeting(&id).unwrap();
        assert!(conversation(&db, &id).unwrap().is_empty());
    }
}
