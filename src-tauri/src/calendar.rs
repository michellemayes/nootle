//! Reads upcoming events from the macOS calendar (EventKit), so Nootle can
//! show what's next, name recordings after the meeting they capture, and
//! offer the call link.

use crate::db::{Database, MeetingCalendarContext};
use chrono::{DateTime, Duration, Utc};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct CalendarEvent {
    pub id: String,
    pub title: String,
    /// RFC 3339.
    pub start: String,
    pub end: String,
    pub calendar: Option<String>,
    pub location: Option<String>,
    /// Zoom, Meet, Teams, … link found in the event's URL, location or notes.
    pub meeting_url: Option<String>,
    pub attendee_count: usize,
    /// Names of invitees who have one in the calendar.
    pub attendees: Vec<String>,
    /// Email addresses of the other invitees, you left out.
    #[serde(default)]
    pub attendee_emails: Vec<String>,
    /// The event's description, which usually holds the agenda.
    pub notes: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct UpcomingEvents {
    /// Calendar permission: "granted", "denied" or "undetermined".
    pub status: String,
    pub events: Vec<CalendarEvent>,
}

/// How early a recording can start and still count as the next event.
const EARLY_START: i64 = 10;

/// Timed events overlapping the next `hours`, soonest first. Empty unless
/// calendar access has been granted.
pub fn upcoming(hours: i64) -> UpcomingEvents {
    let status = crate::permissions::check_calendar();
    let events = if status == "granted" {
        let now = Utc::now();
        let mut events = events_between(now, now + Duration::hours(hours));
        events.retain(|e| parse(&e.end).is_some_and(|end| end > now));
        dedupe(events)
    } else {
        Vec::new()
    };
    UpcomingEvents { status, events }
}

/// One meeting can sit in several calendars (a shared team calendar and your
/// own, say), each copy with its own identifier. Copies share a title and
/// time, and never two different call links: a lookalike invite with
/// another link stays a separate event instead of replacing the real one.
/// Of the copies, the one with the call link and the most guests is kept.
fn dedupe(events: Vec<CalendarEvent>) -> Vec<CalendarEvent> {
    let key = |e: &CalendarEvent| {
        (
            e.title
                .split_whitespace()
                .collect::<Vec<_>>()
                .join(" ")
                .to_lowercase(),
            e.start.clone(),
            e.end.clone(),
        )
    };
    let rank = |e: &CalendarEvent| (e.meeting_url.is_some(), e.attendee_count);
    let mut kept: Vec<CalendarEvent> = Vec::with_capacity(events.len());
    for event in events {
        let same_call = |k: &CalendarEvent| match (&k.meeting_url, &event.meeting_url) {
            (Some(a), Some(b)) => a == b,
            _ => true,
        };
        match kept
            .iter_mut()
            .find(|k| key(k) == key(&event) && same_call(k))
        {
            Some(existing) if rank(&event) > rank(existing) => *existing = event,
            Some(_) => {}
            None => kept.push(event),
        }
    }
    kept
}

/// The event a recording starting now most likely belongs to.
pub fn current_event() -> Option<CalendarEvent> {
    if crate::permissions::check_calendar() != "granted" {
        return None;
    }
    let now = Utc::now();
    let events = events_between(
        now - Duration::hours(4),
        now + Duration::minutes(EARLY_START),
    );
    pick_current(events, now)
}

/// Of the events underway (or about to start), the one that began closest to
/// `now`: when a short call sits inside a long block, the call wins.
fn pick_current(events: Vec<CalendarEvent>, now: DateTime<Utc>) -> Option<CalendarEvent> {
    events
        .into_iter()
        .filter_map(|e| Some((parse(&e.start)?, parse(&e.end)?, e)))
        .filter(|(start, end, _)| *start <= now + Duration::minutes(EARLY_START) && *end > now)
        .min_by_key(|(start, _, _)| (*start - now).num_seconds().abs())
        .map(|(_, _, e)| e)
}

/// The event with this identifier, if it's within a day of now: recordings
/// are started from the upcoming list, so that's where it will be.
pub fn event_by_id(id: &str) -> Option<CalendarEvent> {
    if crate::permissions::check_calendar() != "granted" {
        return None;
    }
    let now = Utc::now();
    events_between(now - Duration::days(1), now + Duration::days(1))
        .into_iter()
        .find(|e| e.id == id)
}

/// The address in an invitee's `mailto:` link, as EventKit gives it.
pub fn invite_email(url: &str) -> Option<String> {
    let rest = url
        .get(..7)?
        .eq_ignore_ascii_case("mailto:")
        .then(|| &url[7..])?;
    let address = rest.split('?').next()?.replace("%40", "@");
    let (user, domain) = address.split_once('@')?;
    (!user.is_empty() && domain.contains('.') && !address.contains(char::is_whitespace))
        .then_some(address)
}

/// Agendas past this are cut: invites often carry pages of dial-in numbers.
const MAX_AGENDA_CHARS: usize = 1_500;

impl From<&CalendarEvent> for MeetingCalendarContext {
    fn from(event: &CalendarEvent) -> Self {
        MeetingCalendarContext {
            title: event.title.clone(),
            attendees: event.attendees.clone(),
            agenda: event
                .notes
                .as_deref()
                .map(str::trim)
                .filter(|n| !n.is_empty())
                .map(|n| crate::ops::truncate_at_word_boundary(n, MAX_AGENDA_CHARS, "…")),
        }
    }
}

/// The calendar event a meeting was recorded for, for an LLM prompt: its
/// title, who was invited and its agenda. Empty when it had none.
pub fn context_section(db: &Database, meeting_id: &str) -> String {
    match db.get_meeting_calendar_context(meeting_id) {
        Ok(Some(context)) => format_context(&context),
        _ => String::new(),
    }
}

pub(crate) fn format_context(context: &MeetingCalendarContext) -> String {
    let mut out = format!(
        "\n\nThe calendar event for this meeting: \"{}\"",
        context.title
    );
    if !context.attendees.is_empty() {
        out.push_str(&format!("\nInvited: {}", context.attendees.join(", ")));
    }
    if let Some(agenda) = &context.agenda {
        out.push_str(&format!(
            "\nEvent description (often the agenda):\n{agenda}"
        ));
    }
    out
}

pub(crate) fn parse(rfc3339: &str) -> Option<DateTime<Utc>> {
    DateTime::parse_from_rfc3339(rfc3339)
        .ok()
        .map(|d| d.with_timezone(&Utc))
}

/// Hosts whose links are a call to join, not just any URL in the notes.
const MEETING_HOSTS: &[&str] = &[
    "zoom.us",
    "meet.google.com",
    "teams.microsoft.com",
    "teams.live.com",
    "webex.com",
    "whereby.com",
    "meet.jit.si",
    "chime.aws",
    "gotomeeting.com",
    "meet.goto.com",
    "around.co",
    "app.slack.com/huddle",
    "discord.gg",
    "facetime.apple.com",
];

/// The first video-call link in `texts`, checked in order.
pub fn find_meeting_url<'a>(texts: impl IntoIterator<Item = &'a str>) -> Option<String> {
    texts.into_iter().find_map(|text| {
        text.match_indices("https://").find_map(|(i, _)| {
            let url: String = text[i..]
                .chars()
                .take_while(|c| !c.is_whitespace() && !"<>\"'()[]".contains(*c))
                .collect();
            let url = url.trim_end_matches(['.', ',', ';']);
            // Parsed the way a browser will open it, so a backslash or an
            // `@` can't make the checked host differ from the one visited.
            let parsed = url::Url::parse(url).ok()?;
            if parsed.scheme() != "https"
                || !parsed.username().is_empty()
                || parsed.password().is_some()
            {
                return None;
            }
            let host = parsed.host_str()?;
            let rest = format!("{host}{}", parsed.path());
            MEETING_HOSTS
                .iter()
                .any(|known| match known.split_once('/') {
                    // Path-scoped entries (Slack huddles) match by prefix.
                    Some(_) => rest.starts_with(known),
                    None => host == *known || host.ends_with(&format!(".{known}")),
                })
                .then(|| url.to_string())
        })
    })
}

#[cfg(target_os = "macos")]
use eventkit::events_between;

/// Calendars are read through EventKit, which only exists on macOS.
#[cfg(not(target_os = "macos"))]
fn events_between(_from: DateTime<Utc>, _to: DateTime<Utc>) -> Vec<CalendarEvent> {
    Vec::new()
}

#[cfg(target_os = "macos")]
mod eventkit {
    use super::{find_meeting_url, invite_email, CalendarEvent};
    use chrono::{DateTime, TimeZone, Utc};
    use objc2::rc::{autoreleasepool, Retained};
    use objc2::runtime::{AnyClass, AnyObject, Bool};
    use objc2::{class, msg_send};
    use std::ffi::{c_char, CStr};

    /// Query EventKit for timed events overlapping `from..to`.
    pub(super) fn events_between(from: DateTime<Utc>, to: DateTime<Utc>) -> Vec<CalendarEvent> {
        let mut events = autoreleasepool(|_| unsafe { fetch(from, to) }).unwrap_or_default();
        events.sort_by(|a, b| a.start.cmp(&b.start));
        events
    }

    /// # Safety
    /// Sends EventKit / Foundation messages; every object is nil-checked before use.
    unsafe fn fetch(from: DateTime<Utc>, to: DateTime<Utc>) -> Option<Vec<CalendarEvent>> {
        let store_class = AnyClass::get(c"EKEventStore")?;
        let store: Option<Retained<AnyObject>> = msg_send![store_class, new];
        let store = store?;

        let start = ns_date(from)?;
        let end = ns_date(to)?;
        let all_calendars: *mut AnyObject = std::ptr::null_mut();
        let predicate: *mut AnyObject = msg_send![
            &*store,
            predicateForEventsWithStartDate: start,
            endDate: end,
            calendars: all_calendars
        ];
        let predicate = predicate.as_ref()?;
        let found: *mut AnyObject = msg_send![&*store, eventsMatchingPredicate: predicate];
        let found = found.as_ref()?;

        let count: usize = msg_send![found, count];
        let mut events = Vec::with_capacity(count);
        for i in 0..count {
            let event: *mut AnyObject = msg_send![found, objectAtIndex: i];
            let Some(event) = event.as_ref() else {
                continue;
            };
            // All-day entries are holidays and out-of-office, not meetings.
            let all_day: Bool = msg_send![event, isAllDay];
            if all_day.as_bool() {
                continue;
            }
            let (Some(id), Some(start), Some(end)) = (
                ns_string(msg_send![event, eventIdentifier]),
                date_of(msg_send![event, startDate]),
                date_of(msg_send![event, endDate]),
            ) else {
                continue;
            };

            let url: *mut AnyObject = msg_send![event, URL];
            let url = url
                .as_ref()
                .and_then(|u| ns_string(msg_send![u, absoluteString]));
            let location = ns_string(msg_send![event, location]).filter(|l| !l.trim().is_empty());
            let notes = ns_string(msg_send![event, notes]);
            let calendar: *mut AnyObject = msg_send![event, calendar];
            let calendar = calendar
                .as_ref()
                .and_then(|c| ns_string(msg_send![c, title]));
            let attendees: *mut AnyObject = msg_send![event, attendees];
            let attendee_count: usize = match attendees.as_ref() {
                Some(a) => msg_send![a, count],
                None => 0,
            };
            let attendee_names: Vec<String> = attendees
                .as_ref()
                .map(|list| {
                    (0..attendee_count)
                        .filter_map(|j| {
                            let participant: *mut AnyObject = msg_send![list, objectAtIndex: j];
                            ns_string(msg_send![participant.as_ref()?, name])
                        })
                        .filter(|n| !n.trim().is_empty())
                        .collect()
                })
                .unwrap_or_default();
            let attendee_emails: Vec<String> = attendees
                .as_ref()
                .map(|list| {
                    (0..attendee_count)
                        .filter_map(|j| {
                            let participant: *mut AnyObject = msg_send![list, objectAtIndex: j];
                            let participant = participant.as_ref()?;
                            let me: Bool = msg_send![participant, isCurrentUser];
                            if me.as_bool() {
                                return None;
                            }
                            let url: *mut AnyObject = msg_send![participant, URL];
                            invite_email(&ns_string(msg_send![url.as_ref()?, absoluteString])?)
                        })
                        .collect()
                })
                .unwrap_or_default();

            let meeting_url = find_meeting_url(
                [url.as_deref(), location.as_deref(), notes.as_deref()]
                    .into_iter()
                    .flatten(),
            );
            events.push(CalendarEvent {
                id,
                title: ns_string(msg_send![event, title])
                    .filter(|t| !t.trim().is_empty())
                    .unwrap_or_else(|| "Untitled event".to_string()),
                start: start.to_rfc3339(),
                end: end.to_rfc3339(),
                calendar,
                location,
                meeting_url,
                attendee_count,
                attendees: attendee_names,
                attendee_emails,
                notes,
            });
        }
        Some(events)
    }

    /// An autoreleased NSDate, valid until the enclosing pool drains.
    unsafe fn ns_date(at: DateTime<Utc>) -> Option<*mut AnyObject> {
        let secs = at.timestamp() as f64;
        let date: *mut AnyObject = msg_send![class!(NSDate), dateWithTimeIntervalSince1970: secs];
        (!date.is_null()).then_some(date)
    }

    unsafe fn date_of(ns_date: *mut AnyObject) -> Option<DateTime<Utc>> {
        let date = ns_date.as_ref()?;
        let secs: f64 = msg_send![date, timeIntervalSince1970];
        Utc.timestamp_opt(secs as i64, 0).single()
    }

    unsafe fn ns_string(ns_string: *mut AnyObject) -> Option<String> {
        let s = ns_string.as_ref()?;
        let utf8: *const c_char = msg_send![s, UTF8String];
        (!utf8.is_null()).then(|| CStr::from_ptr(utf8).to_string_lossy().into_owned())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn event(id: &str, start: DateTime<Utc>, minutes: i64) -> CalendarEvent {
        CalendarEvent {
            id: id.into(),
            title: id.into(),
            start: start.to_rfc3339(),
            end: (start + Duration::minutes(minutes)).to_rfc3339(),
            calendar: None,
            location: None,
            meeting_url: None,
            attendee_count: 0,
            attendees: Vec::new(),
            attendee_emails: Vec::new(),
            notes: None,
        }
    }

    #[test]
    fn reads_invitee_emails_from_mailto_links() {
        assert_eq!(
            invite_email("mailto:ana@example.com").as_deref(),
            Some("ana@example.com")
        );
        assert_eq!(
            invite_email("MAILTO:Sam.Ortiz%40example.com").as_deref(),
            Some("Sam.Ortiz@example.com")
        );
        assert_eq!(
            invite_email("mailto:ana@example.com?subject=hi").as_deref(),
            Some("ana@example.com")
        );
        assert_eq!(invite_email("https://example.com/ana"), None);
        assert_eq!(invite_email("mailto:not-an-address"), None);
        assert_eq!(invite_email("mailto:"), None);
    }

    #[test]
    fn collapses_one_meeting_on_two_calendars() {
        let start = Utc::now();
        let mut team = event("a", start, 10);
        team.title = "Operations Stand Up".into();
        team.attendee_count = 25;
        let mut mine = team.clone();
        mine.id = "b".into();
        mine.title = "operations  stand up".into();
        mine.attendee_count = 11;
        mine.meeting_url = Some("https://zoom.us/j/1".into());
        let mut later = team.clone();
        later.id = "c".into();
        later.start = (start + Duration::minutes(5)).to_rfc3339();
        let ids: Vec<_> = dedupe(vec![team, mine, later])
            .into_iter()
            .map(|e| e.id)
            .collect();
        assert_eq!(ids, ["b", "c"]);
    }

    #[test]
    fn a_lookalike_with_another_call_link_stays_separate() {
        let start = Utc::now();
        let mut real = event("real", start, 10);
        real.meeting_url = Some("https://zoom.us/j/1".into());
        let mut fake = real.clone();
        fake.id = "fake".into();
        fake.attendee_count = 99;
        fake.meeting_url = Some("https://zoom.us/j/666".into());
        let ids: Vec<_> = dedupe(vec![real, fake]).into_iter().map(|e| e.id).collect();
        assert_eq!(ids, ["real", "fake"]);
    }

    #[test]
    fn keeps_a_meetings_calendar_context() {
        let db = Database::new_in_memory().unwrap();
        let meeting = db
            .create_meeting(crate::db::NewMeeting {
                title: "Roadmap".into(),
                calendar_event_id: Some("e1".into()),
                template_id: None,
            })
            .unwrap();
        assert_eq!(context_section(&db, &meeting.id), "");

        let mut planning = event("Roadmap review", Utc::now(), 30);
        planning.attendees = vec!["Ana Lima".into(), "Sam Ortiz".into()];
        planning.notes = Some(format!("  1. Q3 goals\n2. Hiring  {}", "x ".repeat(2_000)));
        let context = MeetingCalendarContext::from(&planning);
        assert!(context.agenda.as_ref().unwrap().chars().count() <= MAX_AGENDA_CHARS + 1);
        db.save_meeting_calendar_context(&meeting.id, &context)
            .unwrap();

        let section = context_section(&db, &meeting.id);
        assert!(section.contains("\"Roadmap review\""));
        assert!(section.contains("Invited: Ana Lima, Sam Ortiz"));
        assert!(section.contains("1. Q3 goals\n2. Hiring"));
    }

    #[test]
    fn finds_call_links_but_not_other_urls() {
        assert_eq!(
            find_meeting_url([
                "Agenda: https://docs.example.com/plan.",
                "Join: https://us02web.zoom.us/j/123?pwd=abc.\nDial-in below"
            ]),
            Some("https://us02web.zoom.us/j/123?pwd=abc".into())
        );
        assert_eq!(
            find_meeting_url(["<https://meet.google.com/abc-defg-hij>"]),
            Some("https://meet.google.com/abc-defg-hij".into())
        );
        assert_eq!(
            find_meeting_url(["https://teams.microsoft.com/l/meetup-join/19%3a"]),
            Some("https://teams.microsoft.com/l/meetup-join/19%3a".into())
        );
        assert_eq!(find_meeting_url(["https://notzoom.us.evil.com/j/1"]), None);
        assert_eq!(find_meeting_url(["https://notzoom.us/j/1"]), None);
        assert_eq!(
            find_meeting_url(["https://app.slack.com/huddle/T1/C2"]),
            Some("https://app.slack.com/huddle/T1/C2".into())
        );
        assert_eq!(find_meeting_url(["Room 4B", "no link here"]), None);
        for phish in [
            r"https://evil.example\.zoom.us/j/1",
            r"https://evil.example\@zoom.us/j/1",
            "https://zoom.us@evil.example/j/1",
            "https://user:pw@zoom.us/j/1",
        ] {
            assert_eq!(find_meeting_url([phish]), None, "{phish}");
        }
    }

    #[test]
    fn picks_the_event_that_started_closest_to_now() {
        let now = Utc::now();
        let picked = pick_current(
            vec![
                event("offsite block", now - Duration::hours(2), 240),
                event("standup", now - Duration::minutes(2), 15),
                event("finished", now - Duration::minutes(40), 30),
            ],
            now,
        );
        assert_eq!(picked.unwrap().id, "standup");
    }

    #[test]
    fn counts_events_about_to_start() {
        let now = Utc::now();
        let soon = event("1:1", now + Duration::minutes(5), 30);
        assert_eq!(pick_current(vec![soon.clone()], now), Some(soon));
        let later = event("later", now + Duration::minutes(45), 30);
        assert_eq!(pick_current(vec![later], now), None);
    }
}
