//! Stops a recording once the meeting it captures is over: the call app lets
//! go of the microphone, nobody has spoken for a long while, or the calendar
//! event has ended and the room has gone quiet. The user gets a short
//! countdown in the recording view to keep going.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};

use crate::audio::AudioLevels;
use crate::commands::{DbState, RecordingState};
use crate::detection::{is_browser, DetectedMeeting};

pub const SETTING_KEY: &str = "auto_stop_enabled";
pub const PENDING_EVENT: &str = "auto-stop-pending";
pub const CANCELLED_EVENT: &str = "auto-stop-cancelled";

/// Time to change your mind once the meeting looks over.
const COUNTDOWN: Duration = Duration::from_secs(30);
/// How long the call app must stay off the mic, so a reconnect or a device
/// switch doesn't end the recording.
const CALL_GONE: Duration = Duration::from_secs(30);
/// Quiet needed after a desktop call app lets go of the mic.
const QUIET_AFTER_CALL: Duration = Duration::from_secs(30);
/// Browsers can let go of the mic while you're muted, so a browser call
/// also needs a longer stretch with nobody talking.
const QUIET_AFTER_BROWSER_CALL: Duration = Duration::from_secs(120);
/// Nobody speaking this long ends any recording, call or not.
const SILENCE_LIMIT: Duration = Duration::from_secs(10 * 60);
/// Meetings run over, so the calendar alone never ends one: it has to be
/// this far past the event's end, and quiet.
const CALENDAR_GRACE: Duration = Duration::from_secs(5 * 60);
const QUIET_AFTER_CALENDAR: Duration = Duration::from_secs(2 * 60);

const TICK: Duration = Duration::from_secs(1);
const MIC_POLL_TICKS: u32 = 5;

pub fn enabled(db: &crate::db::Database) -> bool {
    db.get_bool_setting(SETTING_KEY, true)
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum EndReason {
    CallEnded { app: String },
    Silence,
    CalendarOver { title: String },
}

impl EndReason {
    pub fn message(&self) -> String {
        match self {
            Self::CallEnded { app } if is_browser(app) => "Your call ended".into(),
            Self::CallEnded { app } => format!("Your {app} call ended"),
            Self::Silence => format!(
                "No one has spoken for {} minutes",
                SILENCE_LIMIT.as_secs() / 60
            ),
            Self::CalendarOver { title } => format!("“{title}” is over on your calendar"),
        }
    }
}

/// A stop on its way, for the recording view's countdown.
#[derive(Debug, Clone, Serialize)]
pub struct PendingStop {
    pub reason: EndReason,
    pub message: String,
    /// Unix milliseconds.
    pub stop_at: i64,
}

/// What the watcher sees on one poll.
pub struct Signals {
    pub on_mic: Option<DetectedMeeting>,
    pub last_speech: Instant,
    /// How long ago the calendar event ended, once it has.
    pub past_event_end: Option<Duration>,
}

/// Decides from what it has seen so far whether the meeting is over.
#[derive(Default)]
pub struct EndDetector {
    call: Option<DetectedMeeting>,
    last_on_mic: Option<Instant>,
    /// Nothing before this counts as quiet: set on pause and on "keep
    /// recording", so the countdown doesn't come straight back.
    floor: Option<Instant>,
    calendar_waived: bool,
    event_title: Option<String>,
}

impl EndDetector {
    pub fn for_event(title: Option<String>) -> Self {
        Self {
            event_title: title,
            ..Self::default()
        }
    }

    /// Start counting quiet again from `now`.
    pub fn reset(&mut self, now: Instant) {
        self.floor = Some(now);
    }

    /// The user wants to keep recording: ignore everything so far, and the
    /// calendar from here on since they know the meeting is running over.
    pub fn keep(&mut self, now: Instant) {
        self.reset(now);
        self.calendar_waived = true;
    }

    pub fn observe(&mut self, now: Instant, signals: &Signals) -> Option<EndReason> {
        if let Some(app) = &signals.on_mic {
            self.call = Some(app.clone());
            self.last_on_mic = Some(now);
        }
        let since = |t: Instant| now.saturating_duration_since(self.floor.map_or(t, |f| f.max(t)));
        let quiet = since(signals.last_speech);

        if let (Some(call), Some(on_mic)) = (&self.call, self.last_on_mic) {
            let needed = if is_browser(&call.display_name) {
                QUIET_AFTER_BROWSER_CALL
            } else {
                QUIET_AFTER_CALL
            };
            if since(on_mic) >= CALL_GONE && quiet >= needed {
                return Some(EndReason::CallEnded {
                    app: call.display_name.clone(),
                });
            }
        }
        if quiet >= SILENCE_LIMIT {
            return Some(EndReason::Silence);
        }
        if let (false, Some(title), Some(past)) = (
            self.calendar_waived,
            &self.event_title,
            signals.past_event_end,
        ) {
            if past >= CALENDAR_GRACE && quiet >= QUIET_AFTER_CALENDAR {
                return Some(EndReason::CalendarOver {
                    title: title.clone(),
                });
            }
        }
        None
    }
}

/// Shared with the commands so the view can ask for the countdown and the
/// user can call it off.
#[derive(Default)]
pub struct AutoStopState {
    pending: Mutex<Option<PendingStop>>,
    keep: AtomicBool,
}

impl AutoStopState {
    pub fn pending(&self) -> Option<PendingStop> {
        self.pending.lock().unwrap().clone()
    }

    fn set_pending(&self, pending: Option<PendingStop>) {
        *self.pending.lock().unwrap() = pending;
    }
}

#[tauri::command]
pub fn get_auto_stop(state: tauri::State<'_, Arc<AutoStopState>>) -> Option<PendingStop> {
    state.pending()
}

#[tauri::command]
pub fn keep_recording(app: AppHandle, state: tauri::State<'_, Arc<AutoStopState>>) {
    state.keep.store(true, Ordering::Release);
    state.set_pending(None);
    let _ = app.emit(CANCELLED_EVENT, ());
}

struct Event {
    title: String,
    end: chrono::DateTime<chrono::Utc>,
}

fn load_event(id: &str) -> Option<Event> {
    let event = crate::calendar::event_by_id(id)?;
    let end = chrono::DateTime::parse_from_rfc3339(&event.end).ok()?;
    Some(Event {
        title: event.title,
        end: end.with_timezone(&chrono::Utc),
    })
}

async fn still_recording(app: &AppHandle, meeting_id: &str) -> bool {
    let session = app.state::<RecordingState>();
    let session = session.lock().await;
    session
        .as_ref()
        .is_some_and(|s| s.meeting_id() == meeting_id)
}

/// Watches the recording of `meeting_id` until it stops, and stops it when
/// the meeting is over.
pub fn watch(
    app: AppHandle,
    meeting_id: String,
    calendar_event_id: Option<String>,
    levels: Arc<AudioLevels>,
    paused: Arc<AtomicBool>,
) {
    tauri::async_runtime::spawn(async move {
        let event = match calendar_event_id {
            Some(id) => tokio::task::spawn_blocking(move || load_event(&id))
                .await
                .ok()
                .flatten(),
            None => None,
        };
        let event_end = event.as_ref().map(|e| e.end);
        let mut detector = EndDetector::for_event(event.map(|e| e.title));
        let state = app.state::<Arc<AutoStopState>>().inner().clone();
        state.keep.store(false, Ordering::Release);
        state.set_pending(None);
        let db = app.state::<DbState>().inner().clone();

        let mut on_mic = None;
        let mut deadline: Option<Instant> = None;
        let mut ticks = 0u32;
        let cancel = |deadline: &mut Option<Instant>| {
            if deadline.take().is_some() {
                state.set_pending(None);
                let _ = app.emit(CANCELLED_EVENT, ());
            }
        };

        loop {
            tokio::time::sleep(TICK).await;
            if !still_recording(&app, &meeting_id).await {
                state.set_pending(None);
                return;
            }
            let now = Instant::now();
            if state.keep.swap(false, Ordering::AcqRel) {
                detector.keep(now);
                deadline = None;
            }
            if paused.load(Ordering::Acquire) || !enabled(&db) {
                detector.reset(now);
                cancel(&mut deadline);
                continue;
            }
            if ticks.is_multiple_of(MIC_POLL_TICKS) {
                on_mic = tokio::task::spawn_blocking(crate::detection::meeting_app_using_mic)
                    .await
                    .ok()
                    .flatten();
            }
            ticks += 1;

            let signals = Signals {
                on_mic: on_mic.clone(),
                last_speech: levels.last_speech(),
                past_event_end: event_end.and_then(|end| (chrono::Utc::now() - end).to_std().ok()),
            };
            let Some(reason) = detector.observe(now, &signals) else {
                cancel(&mut deadline);
                continue;
            };
            match deadline {
                None => {
                    deadline = Some(now + COUNTDOWN);
                    let pending = PendingStop {
                        message: reason.message(),
                        reason,
                        stop_at: chrono::Utc::now().timestamp_millis()
                            + COUNTDOWN.as_millis() as i64,
                    };
                    tracing::info!("Meeting looks over ({}), stopping soon", pending.message);
                    state.set_pending(Some(pending.clone()));
                    let _ = app.emit(PENDING_EVENT, &pending);
                }
                Some(at) if now >= at => {
                    state.set_pending(None);
                    let outcome = crate::remote::do_stop(&app).await;
                    if outcome.ok {
                        crate::notify(
                            &app,
                            "Recording stopped",
                            &format!("{}, so Nootle stopped recording.", reason.message()),
                        );
                    } else {
                        tracing::warn!("Auto-stop failed: {}", outcome.message);
                    }
                    return;
                }
                Some(_) => {}
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::detection::meeting_app_for_bundle;

    const S: Duration = Duration::from_secs(1);

    fn zoom() -> Option<DetectedMeeting> {
        meeting_app_for_bundle("us.zoom.xos")
    }

    fn chrome() -> Option<DetectedMeeting> {
        meeting_app_for_bundle("com.google.Chrome")
    }

    fn signals(on_mic: Option<DetectedMeeting>, last_speech: Instant) -> Signals {
        Signals {
            on_mic,
            last_speech,
            past_event_end: None,
        }
    }

    #[test]
    fn zoom_hanging_up_ends_the_meeting() {
        let t = Instant::now();
        let mut d = EndDetector::default();
        assert_eq!(d.observe(t, &signals(zoom(), t)), None);
        let later = t + 40 * S;
        assert_eq!(
            d.observe(later, &signals(None, t)),
            Some(EndReason::CallEnded { app: "Zoom".into() })
        );
    }

    #[test]
    fn talking_after_the_call_app_lets_go_keeps_recording() {
        let t = Instant::now();
        let mut d = EndDetector::default();
        d.observe(t, &signals(zoom(), t));
        let later = t + 40 * S;
        assert_eq!(d.observe(later, &signals(None, later - 5 * S)), None);
    }

    #[test]
    fn a_short_mic_drop_is_not_the_end() {
        let t = Instant::now();
        let mut d = EndDetector::default();
        d.observe(t, &signals(zoom(), t));
        assert_eq!(d.observe(t + 20 * S, &signals(None, t)), None);
    }

    #[test]
    fn a_muted_browser_call_needs_longer_quiet() {
        let t = Instant::now();
        let mut d = EndDetector::default();
        d.observe(t, &signals(chrome(), t));
        assert_eq!(d.observe(t + 60 * S, &signals(None, t)), None);
        assert_eq!(
            d.observe(t + 121 * S, &signals(None, t)),
            Some(EndReason::CallEnded {
                app: "Google Chrome".into()
            })
        );
    }

    #[test]
    fn an_in_person_meeting_ends_after_long_silence() {
        let t = Instant::now();
        let mut d = EndDetector::default();
        assert_eq!(d.observe(t + 9 * 60 * S, &signals(None, t)), None);
        assert_eq!(
            d.observe(t + SILENCE_LIMIT, &signals(None, t)),
            Some(EndReason::Silence)
        );
    }

    #[test]
    fn calendar_end_needs_grace_and_quiet() {
        let t = Instant::now();
        let mut d = EndDetector::for_event(Some("Weekly sync".into()));
        let at = |past: u32, quiet: u32| Signals {
            on_mic: None,
            last_speech: t + 1000 * S - quiet * S,
            past_event_end: Some(past * S),
        };
        let now = t + 1000 * S;
        assert_eq!(d.observe(now, &at(60, 300)), None, "just ended");
        assert_eq!(d.observe(now, &at(400, 30)), None, "still talking");
        assert_eq!(
            d.observe(now, &at(400, 150)),
            Some(EndReason::CalendarOver {
                title: "Weekly sync".into()
            })
        );
    }

    #[test]
    fn keep_recording_starts_the_clock_again_and_ignores_the_calendar() {
        let t = Instant::now();
        let mut d = EndDetector::for_event(Some("Weekly sync".into()));
        d.observe(t, &signals(zoom(), t));
        let now = t + 60 * S;
        assert!(d.observe(now, &signals(None, t)).is_some());
        d.keep(now);
        assert_eq!(d.observe(now + 10 * S, &signals(None, t)), None);
        let quiet_calendar = Signals {
            on_mic: None,
            last_speech: t,
            past_event_end: Some(600 * S),
        };
        assert_eq!(
            d.observe(now + 40 * S, &quiet_calendar),
            Some(EndReason::CallEnded { app: "Zoom".into() }),
            "the call is still over once it's quiet again"
        );
        let mut d = EndDetector::for_event(Some("Weekly sync".into()));
        d.keep(t);
        assert_eq!(d.observe(t + 200 * S, &quiet_calendar), None);
    }

    #[test]
    fn messages_name_the_app_but_not_the_browser() {
        let zoom = EndReason::CallEnded { app: "Zoom".into() };
        assert_eq!(zoom.message(), "Your Zoom call ended");
        let meet = EndReason::CallEnded {
            app: "Google Chrome".into(),
        };
        assert_eq!(meet.message(), "Your call ended");
    }
}
