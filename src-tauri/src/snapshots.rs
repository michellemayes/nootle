//! Snapshots: pictures of what's shared on screen during a meeting.
//!
//! While a recording runs (and the user has turned snapshots on), the meeting
//! app's own window is captured every few seconds. A frame is kept when
//! someone is sharing their screen and the shared content has changed, so a
//! slide deck yields one picture per slide. Only the meeting window is
//! captured, except while the user shares their own screen: the meeting app
//! then hides its window, so the display being shared is captured instead
//! (with the meeting app's and Nootle's own windows left out).
//!
//! Text is read off each snapshot on-device so summaries, chat and search can
//! answer questions like "what did the revenue chart say?" (see `slides`).

use crate::audio::RecordedClock;
use crate::db::Database;
use crate::detection::DetectedMeeting;
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc;
use std::sync::Arc;
use std::time::Duration;
use tauri::Emitter;

/// App setting that turns snapshots on. Off unless set to "true".
pub const SETTING_KEY: &str = "snapshots_enabled";

/// How often the meeting window is looked at.
const POLL_INTERVAL: Duration = Duration::from_secs(3);
/// Keeps a runaway meeting from filling the disk.
const MAX_PER_MEETING: usize = 300;
/// Longest edge, in pixels, of the small frame captured each poll to spot
/// changes; the full-size capture only happens once one looks worth reading.
const THUMB_EDGE: f64 = 96.0;
/// Longest edge of a saved snapshot: sharp enough to read slide text, small
/// enough to keep each image to a few hundred KB.
const SNAPSHOT_EDGE: f64 = 2560.0;

pub fn enabled(db: &Database) -> bool {
    db.get_bool_setting(SETTING_KEY, false)
}

/// Where a meeting's snapshot images live.
pub fn dir_for(recordings_dir: &Path, meeting_id: &str) -> PathBuf {
    recordings_dir.join("snapshots").join(meeting_id)
}

// ---------------------------------------------------------------------------
// Picking the meeting window
// ---------------------------------------------------------------------------

/// What's needed of an on-screen window to decide whether it's the meeting.
#[derive(Debug, Clone)]
pub struct WindowInfo {
    pub bundle_id: String,
    pub title: String,
    pub width: f64,
    pub height: f64,
    pub on_screen: bool,
    /// 0 for normal app windows; menus, toolbars and overlays sit higher.
    pub layer: isize,
    /// Belongs to Nootle itself.
    pub is_own: bool,
    /// The window the user is working in.
    pub active: bool,
}

/// What to capture this poll.
#[derive(Debug, PartialEq)]
pub enum Target {
    /// The meeting window, by index.
    Meeting(usize),
    /// The user is sharing their own screen; the index is the meeting app's
    /// sharing toolbar, which sits on the display being shared.
    OwnShare(usize),
}

/// Browser window titles (the active tab) that mean a web meeting is showing.
const WEB_MEETING_TITLES: &[&str] = &[
    "google meet",
    "zoom",
    "microsoft teams",
    "webex",
    "whereby",
    "jitsi",
    "huddle",
];

/// Whether a window of a meeting app is the meeting itself. Browsers and chat
/// apps only count while a call is the visible tab or window, so ordinary
/// browsing or chat is never captured.
fn is_meeting_window(app: &str, w: &WindowInfo) -> bool {
    let title = w.title.to_lowercase();
    if crate::detection::is_browser(app) {
        // Google Meet tabs are titled "Meet - abc-defg-hij".
        return title.starts_with("meet ") || WEB_MEETING_TITLES.iter().any(|t| title.contains(t));
    }
    match app {
        // The huddle window starts as "Slack - Huddle Preview" or "Huddle: #design"
        // and is later retitled after the channel, so it's known by elimination:
        // the chat window and its side windows end in "- Slack" whatever the
        // language, and the border drawn round a share has no title.
        "Slack" => {
            title.contains("huddle")
                || !(title.is_empty()
                    || title == "slack"
                    || title.ends_with(" - slack")
                    || title.contains("mini panel"))
        }
        // Discord's window is mostly chat; there's no reliable call title.
        "Discord" => false,
        // Zoom's home window, as opposed to the meeting.
        "Zoom" => !title.contains("workplace"),
        _ => true,
    }
}

/// A Slack window titled as the huddle, which Slack may float above others.
fn is_named_huddle(app: &str, w: &WindowInfo) -> bool {
    app == "Slack" && w.title.to_lowercase().contains("huddle")
}

fn is_call_app(w: &WindowInfo, call: &DetectedMeeting) -> bool {
    crate::detection::meeting_app_for_bundle(&w.bundle_id)
        .is_some_and(|app| app.display_name == call.display_name)
}

/// Whether a window is the floating bar meeting apps show while the user
/// shares their own screen, e.g. Zoom's "zoom share toolbar window" or
/// Teams' "Sharing control bar". Only floating windows count, so a normal
/// window or browser tab that merely mentions sharing never does.
fn is_own_share_indicator(w: &WindowInfo) -> bool {
    w.on_screen && w.layer > 0 && w.title.to_lowercase().contains("shar")
}

/// What to capture: the display being shared while the user shares their
/// own screen, otherwise the largest normal window of the app in the call
/// whose title says it's the meeting. A window on screen wins; failing
/// that, one off screen still counts, e.g. a full-screen Zoom call in its
/// own Space while the user takes notes in another.
pub fn pick_target(windows: &[WindowInfo], call: &DetectedMeeting) -> Option<Target> {
    let app = &call.display_name;
    // Chat apps' floating windows aren't share bars.
    let chat = matches!(app.as_str(), "Slack" | "Discord");
    if let Some(i) = windows
        .iter()
        .position(|w| !chat && is_own_share_indicator(w) && is_call_app(w, call))
    {
        return Some(Target::OwnShare(i));
    }
    windows
        .iter()
        .enumerate()
        .filter(|(_, w)| w.width >= 480.0 && w.height >= 320.0)
        .filter(|(_, w)| w.layer == 0 || is_named_huddle(app, w))
        .filter(|(_, w)| is_call_app(w, call) && is_meeting_window(app, w))
        .max_by(|(_, a), (_, b)| {
            a.on_screen
                .cmp(&b.on_screen)
                .then(is_named_huddle(app, a).cmp(&is_named_huddle(app, b)))
                .then((a.width * a.height).total_cmp(&(b.width * b.height)))
        })
        .map(|(i, _)| Target::Meeting(i))
}

/// Words in a meeting app's window title that name a call outright.
const CALL_TITLE_WORDS: &[&str] = &["huddle", "meeting"];

/// A desktop meeting app with a window whose title names a call, for when no
/// meeting app is seen on the mic (muted, or its audio process unrecognised).
fn app_with_named_call(windows: &[WindowInfo]) -> Option<DetectedMeeting> {
    windows.iter().find_map(|w| {
        let app = crate::detection::meeting_app_for_bundle(&w.bundle_id)?;
        let title = w.title.to_lowercase();
        (!crate::detection::is_browser(&app.display_name)
            && CALL_TITLE_WORDS.iter().any(|t| title.contains(t)))
        .then_some(app)
    })
}

/// The call to capture and what of it: the first meeting app on the mic with
/// a meeting window, else the call captured last, else a desktop app whose
/// window names a call. The mic alone misses a muted Slack huddle, and picks
/// the wrong app when a browser tab holds the mic too.
pub fn find_call(
    windows: &[WindowInfo],
    on_mic: &[DetectedMeeting],
    last: Option<&DetectedMeeting>,
) -> Option<(DetectedMeeting, Target)> {
    on_mic
        .iter()
        .chain(last)
        .cloned()
        .chain(app_with_named_call(windows))
        .find_map(|call| pick_target(windows, &call).map(|t| (call, t)))
}

/// Windows to leave out of a capture of the user's own share: Nootle's, and
/// the meeting app's own (all of them, or for a browser just the call and its
/// floating bars, since the share may well be another tab).
pub fn hidden_while_sharing(windows: &[WindowInfo], call: &DetectedMeeting) -> Vec<usize> {
    let app = &call.display_name;
    let browser = crate::detection::is_browser(app);
    windows
        .iter()
        .enumerate()
        .filter(|(_, w)| {
            w.is_own
                || (is_call_app(w, call) && (!browser || w.layer != 0 || is_meeting_window(app, w)))
        })
        .map(|(i, _)| i)
        .collect()
}

/// What to capture of the user's own share: the windows of the app they're
/// working in, which is what they're showing, leaving out everything
/// `hidden_while_sharing` does. Meeting apps don't say whether one window or
/// the whole screen is shared, so other apps' windows (a chat, an inbox, a
/// password manager) are never captured. Empty when the user is in the call
/// or in Nootle, so nothing is captured then.
pub fn shared_windows(windows: &[WindowInfo], call: &DetectedMeeting) -> Vec<usize> {
    let hidden = hidden_while_sharing(windows, call);
    let shown = |i: usize, w: &WindowInfo| w.on_screen && w.layer == 0 && !hidden.contains(&i);
    let Some(app) = windows
        .iter()
        .enumerate()
        .find(|&(i, w)| w.active && shown(i, w))
        .map(|(_, w)| &w.bundle_id)
    else {
        return Vec::new();
    };
    windows
        .iter()
        .enumerate()
        .filter(|&(i, w)| &w.bundle_id == app && shown(i, w))
        .map(|(i, _)| i)
        .collect()
}

// ---------------------------------------------------------------------------
// Deciding which frames to keep
// ---------------------------------------------------------------------------

const SIG_W: u32 = 48;
const SIG_H: u32 = 27;

/// A tiny greyscale thumbnail, enough to tell whether two frames differ.
#[derive(Debug, Clone, PartialEq)]
pub struct Signature(Vec<u8>);

impl Signature {
    pub fn from_image(bytes: &[u8]) -> anyhow::Result<Self> {
        let img = image::load_from_memory(bytes)?;
        let small = img.resize_exact(SIG_W, SIG_H, image::imageops::FilterType::Triangle);
        Ok(Self(small.to_luma8().into_raw()))
    }

    /// Fraction of pixels that changed noticeably.
    fn changed_fraction(&self, other: &Self) -> f32 {
        let changed = self
            .0
            .iter()
            .zip(&other.0)
            .filter(|(a, b)| a.abs_diff(**b) > 24)
            .count();
        changed as f32 / self.0.len().max(1) as f32
    }
}

/// Cheap visual gate in front of text recognition. A frame is worth a closer
/// look once it has held still (shared slides and docs do; video doesn't) and
/// looks different from the last frame examined.
#[derive(Default)]
pub struct ChangeGate {
    previous: Option<Signature>,
    last_examined: Option<Signature>,
}

impl ChangeGate {
    /// At most this much of the frame may move between polls for it to count
    /// as still; faces in a filmstrip beside the share keep moving.
    const STILL: f32 = 0.05;
    /// This much must differ from the last examined frame to look again.
    const CHANGED: f32 = 0.02;

    pub fn observe(&mut self, frame: Signature) -> bool {
        let still = self
            .previous
            .as_ref()
            .is_some_and(|p| p.changed_fraction(&frame) < Self::STILL);
        let changed = self
            .last_examined
            .as_ref()
            .is_none_or(|e| e.changed_fraction(&frame) > Self::CHANGED);
        let examine = still && changed;
        if examine {
            self.last_examined = Some(frame.clone());
        }
        self.previous = Some(frame);
        examine
    }

    pub fn reset(&mut self) {
        *self = Self::default();
    }
}

/// On-screen wording meeting apps show while someone shares their screen,
/// e.g. Zoom's "You are viewing Sam's screen" or Meet's "Sam is presenting".
const SHARE_CUES: &[&str] = &[
    "presenting",
    "'s screen",
    "\u{2019}s screen",
    "is sharing",
    "are sharing",
    "sharing screen",
    "sharing their screen",
    "sharing your screen",
    "shared screen",
    "screen share",
];

pub fn shows_screen_share(text: &str) -> bool {
    let text = text.to_lowercase();
    SHARE_CUES.iter().any(|cue| text.contains(cue))
}

/// Words that identify a snapshot's content. Short tokens are mostly noise:
/// OCR fragments and the call timer.
fn words(text: &str) -> HashSet<String> {
    text.split(|c: char| !c.is_alphanumeric())
        .filter(|w| w.chars().count() >= 3)
        .map(str::to_lowercase)
        .collect()
}

/// Whether recognised text shows something new compared with the last
/// snapshot kept. Comparing words rather than pixels ignores the meeting's own
/// chrome and moving video, so each slide is kept once.
fn is_new_content(text: &HashSet<String>, last: &HashSet<String>) -> bool {
    const MIN_WORDS: usize = 5;
    const MIN_DIFFERENT: usize = 6;
    text.len() >= MIN_WORDS && text.symmetric_difference(last).count() >= MIN_DIFFERENT
}

// ---------------------------------------------------------------------------
// Running alongside a recording
// ---------------------------------------------------------------------------

/// What the call watcher does during a recording.
#[derive(Clone, Copy)]
pub struct Jobs {
    /// Keep pictures of what's shared on screen.
    pub snapshots: bool,
    /// Read people's names off the call window (see [`crate::call_names`]).
    pub names: bool,
}

/// Background capture of the meeting window for one recording. Stopping
/// waits for the thread so every snapshot and name is stored before
/// post-meeting processing reads them.
pub struct CallWatcher {
    /// Dropping it wakes and ends the thread.
    stop: mpsc::Sender<()>,
    handle: std::thread::JoinHandle<()>,
}

impl CallWatcher {
    pub fn start(
        db: Arc<Database>,
        app: tauri::AppHandle,
        meeting_id: String,
        dir: PathBuf,
        is_paused: Arc<AtomicBool>,
        clock: RecordedClock,
        jobs: Jobs,
    ) -> Self {
        let (stop, stopped) = mpsc::channel();
        let run = Run {
            db,
            app,
            meeting_id,
            dir,
            is_paused,
            clock,
            stopped,
        };
        let handle = std::thread::spawn(move || run.run(jobs));
        Self { stop, handle }
    }

    pub fn stop(self) {
        drop(self.stop);
        if self.handle.join().is_err() {
            tracing::error!("Call watcher thread panicked");
        }
    }
}

/// Names are read every this many polls: often enough to catch who's
/// talking in most turns, without reading every frame.
const NAME_POLLS: u32 = 2;

struct Run {
    db: Arc<Database>,
    app: tauri::AppHandle,
    meeting_id: String,
    dir: PathBuf,
    is_paused: Arc<AtomicBool>,
    clock: RecordedClock,
    stopped: mpsc::Receiver<()>,
}

/// Where snapshot-taking is up to across polls.
#[derive(Default)]
struct SnapshotState {
    gate: ChangeGate,
    last_words: HashSet<String>,
    taken: usize,
    own_share: bool,
    tally: Tally,
}

/// Why polls kept nothing, logged when the recording stops.
#[derive(Default, Debug)]
struct Tally {
    no_window: u32,
    read: u32,
    no_share_cue: u32,
    not_new: u32,
}

enum Examined {
    Kept,
    NoShareCue,
    NotNew,
}

impl Run {
    fn run(self, mut jobs: Jobs) {
        let mut capturer = match platform::Capturer::new() {
            Ok(c) => c,
            Err(e) => {
                tracing::warn!("Meeting window capture unavailable: {e:#}");
                return;
            }
        };
        if jobs.snapshots {
            if let Err(e) = std::fs::create_dir_all(&self.dir) {
                tracing::warn!("Can't create snapshot folder: {e}");
                jobs.snapshots = false;
            }
        }

        let mut snapshots = SnapshotState::default();
        let mut names = jobs.names.then(crate::call_names::NameReader::default);
        let mut polls: u32 = 0;
        while self.wait() {
            polls = polls.wrapping_add(1);
            if jobs.snapshots && snapshots.taken < MAX_PER_MEETING {
                self.snapshot(&mut capturer, &mut snapshots);
            }
            if let Some(names) = names.as_mut().filter(|_| polls.is_multiple_of(NAME_POLLS)) {
                match self.capture(&mut capturer, crate::call_names::CAPTURE_EDGE) {
                    Some(frame) => names.read(&self.db, &self.meeting_id, &frame, self.offset_ms()),
                    None => names.missed(),
                }
            }
        }
        if let Some(names) = &names {
            names.log_summary(&self.meeting_id);
        }
        if jobs.snapshots {
            tracing::info!(
                "Took {} snapshots for meeting {} ({:?})",
                snapshots.taken,
                self.meeting_id,
                snapshots.tally
            );
        }
    }

    /// One poll of snapshot-taking: a small frame to see whether the view
    /// has settled on something new, then a full one to read and keep.
    fn snapshot(&self, capturer: &mut platform::Capturer, state: &mut SnapshotState) {
        let Some(thumb) = self.capture(capturer, THUMB_EDGE) else {
            state.tally.no_window += 1;
            state.gate.reset();
            return;
        };
        // Switching to or from the user's own share starts over, so the
        // new view must hold still across two polls before it's read.
        if thumb.own_share != state.own_share {
            state.own_share = thumb.own_share;
            state.gate.reset();
        }
        let Ok(sig) = Signature::from_image(&thumb.jpeg) else {
            return;
        };
        if !state.gate.observe(sig) {
            return;
        }
        let Some(frame) = self.capture(capturer, SNAPSHOT_EDGE) else {
            return;
        };
        state.tally.read += 1;
        match self.examine(&frame, &mut state.last_words) {
            Ok(Examined::Kept) => state.taken += 1,
            Ok(Examined::NoShareCue) => state.tally.no_share_cue += 1,
            Ok(Examined::NotNew) => state.tally.not_new += 1,
            Err(e) => tracing::warn!("Snapshot failed: {e:#}"),
        }
    }

    /// How far into the recording it is now.
    fn offset_ms(&self) -> i64 {
        self.clock.recorded().as_millis() as i64
    }

    /// Sleep until the next poll. False once the recording has stopped.
    fn wait(&self) -> bool {
        matches!(
            self.stopped.recv_timeout(POLL_INTERVAL),
            Err(mpsc::RecvTimeoutError::Timeout)
        )
    }

    /// The meeting window (or the user's own share) as a JPEG, while
    /// recording (not paused) a call whose window is showing.
    fn capture(&self, capturer: &mut platform::Capturer, max_edge: f64) -> Option<Capture> {
        if self.is_paused.load(Ordering::Acquire) {
            return None;
        }
        let on_mic = crate::detection::meeting_apps_using_mic();
        capturer
            .capture_meeting_window(&on_mic, max_edge)
            .unwrap_or_else(|e| {
                tracing::debug!("Meeting window capture failed: {e:#}");
                None
            })
    }

    /// Read the frame's text and keep it if it's newly shared content.
    fn examine(
        &self,
        frame: &Capture,
        last_words: &mut HashSet<String>,
    ) -> anyhow::Result<Examined> {
        let offset_ms = self.offset_ms();
        let path = self.dir.join(format!("{}.jpg", uuid::Uuid::new_v4()));
        std::fs::write(&path, &frame.jpeg)?;

        let text = platform::recognize_text(&path).unwrap_or_else(|e| {
            tracing::debug!("Text recognition failed: {e:#}");
            String::new()
        });
        let found = words(&text);
        // The user's own share carries no on-screen cue; the meeting app's
        // sharing toolbar already said it's a share.
        let shared = frame.own_share || shows_screen_share(&text);
        if !shared || !is_new_content(&found, last_words) {
            let _ = std::fs::remove_file(&path);
            return Ok(if shared {
                Examined::NotNew
            } else {
                Examined::NoShareCue
            });
        }

        let snapshot =
            self.db
                .create_snapshot(&self.meeting_id, &path.to_string_lossy(), &text, offset_ms)?;
        *last_words = found;
        let _ = self.app.emit("snapshot-taken", &snapshot);
        Ok(Examined::Kept)
    }
}

/// A line of text read off an image, with its box as fractions of the
/// image's size, measured from the bottom-left corner as Vision reports it.
#[derive(Debug, Clone)]
pub struct TextLine {
    pub text: String,
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

/// One captured frame.
pub struct Capture {
    pub jpeg: Vec<u8>,
    /// Of the user's own screen share rather than the meeting window.
    pub own_share: bool,
}

// ---------------------------------------------------------------------------
// Platform: ScreenCaptureKit for the window, Vision for the text
// ---------------------------------------------------------------------------

#[cfg(all(target_os = "macos", feature = "system-audio"))]
pub(crate) mod platform {
    use super::{find_call, hidden_while_sharing, Capture, Target, TextLine, WindowInfo};
    use crate::detection::DetectedMeeting;
    use anyhow::{anyhow, Context};
    use cidre::{cf, cg, ns, sc, ut, vn};
    use std::path::Path;

    pub struct Capturer {
        // ScreenCaptureKit is async; this thread drives it.
        rt: tokio::runtime::Runtime,
        seen: Seen,
    }

    #[derive(Default)]
    struct Seen {
        /// What was on screen when no window was the meeting, logged on change.
        last_miss: String,
        /// The call captured last, kept while its app is off the mic.
        last_call: Option<DetectedMeeting>,
    }

    impl Capturer {
        pub fn new() -> anyhow::Result<Self> {
            let rt = tokio::runtime::Builder::new_current_thread()
                .enable_all()
                .build()?;
            Ok(Self {
                rt,
                seen: Seen::default(),
            })
        }

        /// The meeting window, or the display the user is sharing, as a JPEG
        /// no larger than `max_edge` pixels; None when neither is on screen.
        pub fn capture_meeting_window(
            &mut self,
            on_mic: &[DetectedMeeting],
            max_edge: f64,
        ) -> anyhow::Result<Option<Capture>> {
            self.rt.block_on(capture(on_mic, max_edge, &mut self.seen))
        }
    }

    async fn capture(
        on_mic: &[DetectedMeeting],
        max_edge: f64,
        seen: &mut Seen,
    ) -> anyhow::Result<Option<Capture>> {
        let content = sc::ShareableContent::current()
            .await
            .map_err(|e| anyhow!("list windows (check Screen Recording permission): {e:?}"))?;
        let own_pid = std::process::id() as i32;
        let windows = content.windows();
        let windows: Vec<&sc::Window> = windows.iter().collect();
        let infos: Vec<WindowInfo> = windows
            .iter()
            .map(|w| {
                let frame = w.frame();
                let app = w.owning_app();
                WindowInfo {
                    bundle_id: app
                        .as_ref()
                        .map(|a| a.bundle_id().to_string())
                        .unwrap_or_default(),
                    title: w.title().map(|t| t.to_string()).unwrap_or_default(),
                    width: frame.size.width,
                    height: frame.size.height,
                    on_screen: w.is_on_screen(),
                    layer: w.window_layer(),
                    is_own: app.is_some_and(|a| a.process_id() == own_pid),
                    active: w.is_active(),
                }
            })
            .collect();

        let Some((call, target)) = find_call(&infos, on_mic, seen.last_call.as_ref()) else {
            let miss = format!(
                "on the mic: {:?}; meeting app windows: {:?}",
                on_mic.iter().map(|m| &m.display_name).collect::<Vec<_>>(),
                infos
                    .iter()
                    .filter(|w| crate::detection::meeting_app_for_bundle(&w.bundle_id).is_some())
                    .map(|w| (
                        &w.bundle_id,
                        &w.title,
                        w.layer,
                        w.width as i32,
                        w.height as i32,
                        w.on_screen
                    ))
                    .collect::<Vec<_>>()
            );
            if miss != seen.last_miss {
                tracing::info!("No meeting window to capture; {miss}");
                seen.last_miss = miss;
            }
            return Ok(None);
        };
        if seen.last_call.as_ref() != Some(&call) {
            tracing::info!("Capturing the {} call window", call.display_name);
            seen.last_call = Some(call.clone());
        }
        let (filter, w, h, own_share) = match target {
            Target::Meeting(i) => (
                sc::ContentFilter::with_desktop_independent_window(windows[i]),
                infos[i].width,
                infos[i].height,
                false,
            ),
            Target::OwnShare(i) => {
                // The display under the sharing toolbar, else the main one.
                let displays = content.displays();
                let bar = windows[i].frame().origin;
                let Some(display) = displays
                    .iter()
                    .find(|d| d.frame().contains_point(&bar))
                    .or_else(|| displays.iter().next())
                else {
                    return Ok(None);
                };
                let shown: Vec<&sc::Window> = shared_windows(&infos, &call)
                    .into_iter()
                    .map(|i| windows[i])
                    .collect();
                if shown.is_empty() {
                    return Ok(None);
                }
                let shown = ns::Array::from_slice(&shown);
                let frame = display.frame();
                (
                    sc::ContentFilter::with_display_including_windows(display, &shown),
                    frame.size.width,
                    frame.size.height,
                    true,
                )
            }
        };

        // Points to pixels at Retina density, capped.
        let (w, h) = (w * 2.0, h * 2.0);
        let scale = (max_edge / w.max(h)).min(1.0);
        let mut cfg = sc::StreamCfg::new();
        cfg.set_width((w * scale) as usize);
        cfg.set_height((h * scale) as usize);
        cfg.set_shows_cursor(false);

        let image = sc::ScreenshotManager::capture_image(&filter, &cfg)
            .await
            .map_err(|e| anyhow!("capture: {e:?}"))?;
        Ok(Some(Capture {
            jpeg: encode_jpeg(&image)?,
            own_share,
        }))
    }

    fn encode_jpeg(image: &cg::Image) -> anyhow::Result<Vec<u8>> {
        let mut data = cf::DataMut::with_capacity(0);
        let jpeg = ut::Type::jpeg().id();
        let mut dst =
            cg::ImageDst::with_data(&mut data, jpeg.as_cf(), 1).context("create JPEG encoder")?;
        dst.add_image(image, None);
        anyhow::ensure!(dst.finalize(), "encode JPEG");
        Ok(data.as_slice().to_vec())
    }

    /// Text in the image, top to bottom, recognised on-device.
    pub fn recognize_text(path: &Path) -> anyhow::Result<String> {
        let lines: Vec<String> = recognize_lines(path, true)?
            .into_iter()
            .map(|l| l.text)
            .collect();
        Ok(lines.join("\n"))
    }

    /// Each line of text in the image and where it is, top to bottom.
    /// Language correction suits prose but turns unusual names into
    /// dictionary words.
    fn recognize_lines(path: &Path, correct: bool) -> anyhow::Result<Vec<TextLine>> {
        let url = ns::Url::with_fs_path_str(&path.to_string_lossy(), false);
        let handler = vn::ImageRequestHandler::with_url(&url, None);
        let mut request = vn::RecognizeTextRequest::new();
        request.set_recognition_level(vn::RequestTextRecognitionLevel::Accurate);
        request.set_uses_lang_correction(correct);
        let requests = ns::Array::<vn::Request>::from_slice(&[&request]);
        handler
            .perform(&requests)
            .map_err(|e| anyhow!("recognize text: {e:?}"))?;

        let Some(results) = request.results() else {
            return Ok(Vec::new());
        };
        Ok(results
            .iter()
            .filter_map(|obs| {
                let text = obs.top_candidates(1).first()?.string().to_string();
                let bounds = obs.bounding_box();
                Some(TextLine {
                    text,
                    x: bounds.origin.x,
                    y: bounds.origin.y,
                    width: bounds.size.width,
                    height: bounds.size.height,
                })
            })
            .collect())
    }

    /// Each line of text in a JPEG, top to bottom, read as names (without
    /// language correction). Vision reads from a file, so the image passes
    /// through a temporary one.
    pub fn recognize_jpeg(jpeg: &[u8]) -> anyhow::Result<Vec<TextLine>> {
        let path = std::env::temp_dir().join(format!("nootle-{}.jpg", uuid::Uuid::new_v4()));
        std::fs::write(&path, jpeg)?;
        let lines = recognize_lines(&path, false);
        let _ = std::fs::remove_file(&path);
        lines
    }

    /// The Mac account's full name, e.g. "Priya Patel".
    pub fn full_user_name() -> String {
        ns::full_user_name().to_string()
    }
}

#[cfg(not(all(target_os = "macos", feature = "system-audio")))]
pub(crate) mod platform {
    use super::{Capture, TextLine};
    use crate::detection::DetectedMeeting;
    use std::path::Path;

    /// Window capture needs ScreenCaptureKit; elsewhere snapshots are off.
    pub struct Capturer;

    impl Capturer {
        pub fn new() -> anyhow::Result<Self> {
            anyhow::bail!("snapshots need macOS with the system-audio feature")
        }

        pub fn capture_meeting_window(
            &mut self,
            _on_mic: &[DetectedMeeting],
            _max_edge: f64,
        ) -> anyhow::Result<Option<Capture>> {
            Ok(None)
        }
    }

    pub fn recognize_text(_path: &Path) -> anyhow::Result<String> {
        Ok(String::new())
    }

    pub fn recognize_jpeg(_jpeg: &[u8]) -> anyhow::Result<Vec<TextLine>> {
        Ok(Vec::new())
    }

    pub fn full_user_name() -> String {
        String::new()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn window(bundle_id: &str, title: &str, width: f64, height: f64) -> WindowInfo {
        WindowInfo {
            bundle_id: bundle_id.into(),
            title: title.into(),
            width,
            height,
            on_screen: true,
            layer: 0,
            is_own: false,
            active: false,
        }
    }

    fn call(bundle_id: &str) -> DetectedMeeting {
        crate::detection::meeting_app_for_bundle(bundle_id).unwrap()
    }

    #[test]
    fn picks_largest_zoom_meeting_window() {
        let windows = [
            window("us.zoom.xos", "Zoom Workplace", 1400.0, 900.0),
            window("us.zoom.xos", "Zoom Meeting", 1200.0, 800.0),
            window("us.zoom.xos", "", 200.0, 40.0), // floating toolbar
            window("com.apple.Notes", "Secret notes", 1600.0, 1000.0),
        ];
        assert_eq!(
            pick_target(&windows, &call("us.zoom.xos")),
            Some(Target::Meeting(1))
        );
    }

    #[test]
    fn browser_only_while_a_meeting_tab_is_showing() {
        let chrome = call("com.google.Chrome.helper");
        let browsing = [window("com.google.Chrome", "Inbox - Gmail", 1400.0, 900.0)];
        assert_eq!(pick_target(&browsing, &chrome), None);
        let meet = [window(
            "com.google.Chrome",
            "Meet - abc-defg-hij",
            1400.0,
            900.0,
        )];
        assert_eq!(pick_target(&meet, &chrome), Some(Target::Meeting(0)));
    }

    #[test]
    fn safari_window_matches_webkit_mic_process() {
        let windows = [window("com.apple.Safari", "Zoom Meeting", 1400.0, 900.0)];
        assert_eq!(
            pick_target(&windows, &call("com.apple.WebKit.GPU")),
            Some(Target::Meeting(0))
        );
    }

    #[test]
    fn ignores_other_apps() {
        let windows = [window("us.zoom.xos", "Zoom Meeting", 1400.0, 900.0)];
        assert_eq!(pick_target(&windows, &call("com.microsoft.teams2")), None);
    }

    #[test]
    fn prefers_an_on_screen_window_but_takes_one_in_another_space() {
        let mut full_screen = window("us.zoom.xos", "Zoom Meeting", 1800.0, 1100.0);
        full_screen.on_screen = false;
        let zoom = call("us.zoom.xos");
        assert_eq!(
            pick_target(std::slice::from_ref(&full_screen), &zoom),
            Some(Target::Meeting(0))
        );
        let windows = [
            full_screen,
            window("us.zoom.xos", "Zoom Meeting", 900.0, 600.0),
        ];
        assert_eq!(pick_target(&windows, &zoom), Some(Target::Meeting(1)));
    }

    const SLACK: &str = "com.tinyspeck.slackmacgap";

    #[test]
    fn slack_chat_windows_are_never_the_huddle() {
        let slack = call(SLACK);
        let chat = [
            window(SLACK, "general (Channel) - Acme - Slack", 1400.0, 900.0),
            window(SLACK, "Threads - Acme - Slack", 900.0, 700.0),
            window(SLACK, "Slack", 1400.0, 900.0),
            window(SLACK, "Slack | mini panel", 600.0, 400.0),
            window(SLACK, "", 1400.0, 900.0),
        ];
        assert_eq!(pick_target(&chat, &slack), None);
    }

    #[test]
    fn slack_huddle_window_by_any_of_its_titles() {
        let slack = call(SLACK);
        for title in [
            "Huddle: design",
            "Slack - Huddle",
            "Slack - Huddle Preview",
            "design",
            "Sam Lee, Alex Kim",
        ] {
            let windows = [
                window(SLACK, "general (Channel) - Acme - Slack", 1600.0, 1000.0),
                window(SLACK, title, 800.0, 600.0),
            ];
            assert_eq!(
                pick_target(&windows, &slack),
                Some(Target::Meeting(1)),
                "{title}"
            );
        }
    }

    #[test]
    fn slack_huddle_window_counts_while_kept_on_top() {
        let slack = call(SLACK);
        let mut huddle = window(SLACK, "Huddle: design", 800.0, 600.0);
        huddle.layer = 3;
        let border = WindowInfo {
            layer: 3,
            ..window(SLACK, "", 1800.0, 1100.0)
        };
        let windows = [
            border,
            window(SLACK, "Project notes", 1200.0, 800.0),
            huddle,
        ];
        assert_eq!(pick_target(&windows, &slack), Some(Target::Meeting(2)));
    }

    #[test]
    fn slack_huddle_in_a_browser_tab() {
        let chrome = call("com.google.Chrome.helper");
        let windows = [window(
            "com.google.Chrome",
            "Huddle: design - Acme - Slack",
            1400.0,
            900.0,
        )];
        assert_eq!(pick_target(&windows, &chrome), Some(Target::Meeting(0)));
    }

    fn huddle_with_chrome_open() -> [WindowInfo; 3] {
        [
            window("com.google.Chrome", "Inbox - Gmail", 1600.0, 1000.0),
            window(SLACK, "general (Channel) - Acme - Slack", 1400.0, 900.0),
            window(SLACK, "Huddle with Megan Lambert", 1900.0, 1150.0),
        ]
    }

    #[test]
    fn huddle_found_when_a_browser_also_holds_the_mic() {
        let windows = huddle_with_chrome_open();
        let on_mic = [call("com.google.Chrome.helper"), call(SLACK)];
        assert_eq!(
            find_call(&windows, &on_mic, None),
            Some((call(SLACK), Target::Meeting(2)))
        );
    }

    #[test]
    fn huddle_found_with_nothing_on_the_mic() {
        let windows = huddle_with_chrome_open();
        assert_eq!(
            find_call(&windows, &[], None),
            Some((call(SLACK), Target::Meeting(2)))
        );
    }

    #[test]
    fn last_call_kept_while_its_app_is_off_the_mic() {
        let windows = [window(SLACK, "design", 1400.0, 900.0)];
        assert_eq!(find_call(&windows, &[], None), None);
        assert_eq!(
            find_call(&windows, &[], Some(&call(SLACK))),
            Some((call(SLACK), Target::Meeting(0)))
        );
    }

    #[test]
    fn no_call_without_the_mic_or_a_named_call_window() {
        let windows = [
            window(SLACK, "general (Channel) - Acme - Slack", 1400.0, 900.0),
            window("com.google.Chrome", "Zoom Meeting", 1400.0, 900.0),
        ];
        assert_eq!(find_call(&windows, &[], None), None);
    }

    fn floating(bundle_id: &str, title: &str) -> WindowInfo {
        WindowInfo {
            layer: 3,
            ..window(bundle_id, title, 400.0, 50.0)
        }
    }

    #[test]
    fn own_zoom_share_captures_the_screen() {
        let zoom = call("us.zoom.xos");
        let windows = [
            window("com.apple.Keynote", "Q3 review", 1400.0, 900.0),
            floating("us.zoom.xos", "zoom share toolbar window"),
            floating("us.zoom.xos", "zoom floating video window"),
        ];
        assert_eq!(pick_target(&windows, &zoom), Some(Target::OwnShare(1)));
        assert_eq!(hidden_while_sharing(&windows, &zoom), vec![1, 2]);
    }

    #[test]
    fn own_share_wins_over_a_visible_meeting_window() {
        let teams = call("com.microsoft.teams2");
        let windows = [
            window(
                "com.microsoft.teams2",
                "Meeting | Microsoft Teams",
                1400.0,
                900.0,
            ),
            floating(
                "com.microsoft.teams2",
                "Sharing control bar | Microsoft Teams",
            ),
        ];
        assert_eq!(pick_target(&windows, &teams), Some(Target::OwnShare(1)));
    }

    #[test]
    fn sharing_in_a_normal_window_title_is_not_an_own_share() {
        let chrome = call("com.google.Chrome.helper");
        let windows = [window(
            "com.google.Chrome",
            "Share - Google Drive",
            1400.0,
            900.0,
        )];
        assert_eq!(pick_target(&windows, &chrome), None);
    }

    #[test]
    fn own_browser_share_keeps_other_tabs_and_hides_nootle() {
        let chrome = call("com.google.Chrome.helper");
        let mut nootle = window("com.nootle.desktop", "Nootle", 800.0, 600.0);
        nootle.is_own = true;
        let windows = [
            window("com.google.Chrome", "Meet - abc-defg-hij", 1400.0, 900.0),
            window(
                "com.google.Chrome",
                "Q3 deck - Google Slides",
                1400.0,
                900.0,
            ),
            floating(
                "com.google.Chrome",
                "meet.google.com is sharing your screen.",
            ),
            nootle,
        ];
        assert_eq!(pick_target(&windows, &chrome), Some(Target::OwnShare(2)));
        assert_eq!(hidden_while_sharing(&windows, &chrome), vec![0, 2, 3]);
    }

    #[test]
    fn own_share_captures_only_the_app_being_worked_in() {
        let zoom = call("us.zoom.xos");
        let active = |mut w: WindowInfo| {
            w.active = true;
            w
        };
        let keynote = window("com.apple.Keynote", "Q3 deck", 1400.0, 900.0);
        let mut windows = vec![
            window("us.zoom.xos", "Zoom Meeting", 1400.0, 900.0),
            floating("us.zoom.xos", "zoom share toolbar window"),
            active(keynote.clone()),
            keynote,
            window("com.tinyspeck.slackmacgap", "DMs - Slack", 1200.0, 800.0),
            window("com.1password.1password", "1Password", 900.0, 600.0),
        ];
        assert_eq!(shared_windows(&windows, &zoom), vec![2, 3]);

        windows[2].active = false;
        windows[0].active = true;
        assert!(shared_windows(&windows, &zoom).is_empty());
    }

    fn sig(fill: u8, changed: usize) -> Signature {
        let mut px = vec![fill; (SIG_W * SIG_H) as usize];
        for p in px.iter_mut().take(changed) {
            *p = fill.wrapping_add(100);
        }
        Signature(px)
    }

    #[test]
    fn gate_waits_for_a_still_frame() {
        let mut gate = ChangeGate::default();
        assert!(!gate.observe(sig(10, 0)), "nothing to compare with yet");
        assert!(gate.observe(sig(10, 0)), "held still");
        assert!(!gate.observe(sig(10, 0)), "already examined");
    }

    #[test]
    fn gate_skips_moving_video() {
        let mut gate = ChangeGate::default();
        let n = (SIG_W * SIG_H) as usize;
        assert!(!gate.observe(sig(10, 0)));
        assert!(!gate.observe(sig(200, n / 2)));
        assert!(!gate.observe(sig(10, n / 3)));
    }

    #[test]
    fn gate_examines_a_new_slide_once_settled() {
        let mut gate = ChangeGate::default();
        let n = (SIG_W * SIG_H) as usize;
        gate.observe(sig(10, 0));
        assert!(gate.observe(sig(10, 0)));
        // Next slide: a tenth of the frame changes, then holds.
        assert!(!gate.observe(sig(10, n / 10)), "still changing");
        assert!(gate.observe(sig(10, n / 10)), "settled on the new slide");
    }

    #[test]
    fn recognises_share_cues() {
        assert!(shows_screen_share(
            "You are viewing Sam's screen\nQ3 revenue"
        ));
        assert!(shows_screen_share("Sam (Presenting)"));
        assert!(shows_screen_share("Sam\u{2019}s screen"));
        assert!(!shows_screen_share("Mute  Stop Video  Participants  Chat"));
    }

    #[test]
    fn keeps_each_slide_once() {
        let slide1 = words("Q3 revenue grew 12% across all regions, led by EMEA");
        let slide1_again = words("Q3 revenue grew 12% across all regions, led by EMEA 10:42");
        let slide2 = words("Roadmap: launch billing, migrate search, hire two designers");
        assert!(is_new_content(&slide1, &HashSet::new()));
        assert!(!is_new_content(&slide1_again, &slide1));
        assert!(is_new_content(&slide2, &slide1));
        assert!(!is_new_content(&words("Sam Lee"), &HashSet::new()));
    }

    #[test]
    fn signature_reads_a_jpeg() {
        let img = image::RgbImage::from_pixel(64, 36, image::Rgb([200, 10, 10]));
        let mut bytes = std::io::Cursor::new(Vec::new());
        img.write_to(&mut bytes, image::ImageFormat::Jpeg).unwrap();
        let sig = Signature::from_image(bytes.get_ref()).unwrap();
        assert_eq!(sig.0.len(), (SIG_W * SIG_H) as usize);
        assert_eq!(sig.changed_fraction(&sig), 0.0);
    }
}
