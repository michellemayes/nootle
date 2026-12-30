//! Who each unnamed speaker in a meeting probably is, and why.
//!
//! Every clue Nootle has is weighed per speaker: a voice close to a
//! remembered one, a speaker introducing themselves ("Hi, I'm Priya"),
//! someone else addressing them by name ("Priya, what do you think?" just
//! before they talk, "Thanks, Priya" just after), names read off the call
//! window, and who the calendar invited. The app shows the best guesses so a
//! speaker can be named in one click, and names the ones it's sure of
//! itself after the meeting.

use serde::Serialize;

use crate::call_names::same_person;
use crate::db::{Database, TranscriptSegment};
use crate::diarization::{is_automatic_label, SELF_LABEL};
use crate::error::Result;

/// Why a name is suggested for a speaker.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Reason {
    Introduced,
    Voice,
    Addressed,
    Call,
    Calendar,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Candidate {
    pub name: String,
    /// 0–1: how sure Nootle is that this speaker is `name`.
    pub confidence: f32,
    /// Every clue that pointed to the name, strongest first.
    pub reasons: Vec<Reason>,
}

/// One unnamed speaker, with a line to recognise them by and the names they
/// might be.
#[derive(Debug, Clone, Serialize)]
pub struct SpeakerSuggestion {
    pub label: String,
    pub talk_ms: i64,
    /// Their longest line, and where it starts, to hear what they sound like.
    pub quote: String,
    pub quote_ms: i64,
    pub candidates: Vec<Candidate>,
}

/// Lowest voice similarity worth suggesting. Below
/// [`crate::voices::MATCH_SIMILARITY`] a voice isn't named automatically,
/// but a close-ish one is still the best clue for a one-click confirm.
const VOICE_FLOOR: f32 = 0.45;
/// A line this soon after someone else's counts as answering it.
const REPLY_GAP_MS: i64 = 5_000;
/// The app names a speaker itself when its best guess is at least this sure…
const AUTO_CONFIDENCE: f32 = 0.85;
/// …and this much surer than the next guess.
const AUTO_MARGIN: f32 = 0.3;
const QUOTE_CHARS: usize = 160;

/// What people say just before their own name.
const INTRODUCTIONS: &[&[&str]] = &[
    &["i'm"],
    &["im"],
    &["i", "am"],
    &["this", "is"],
    &["my", "name's"],
    &["my", "name", "is"],
];
/// Words that follow "I'm" or "this is" and start with a capital letter but
/// aren't names.
const NOT_NAMES: &[&str] = &[
    "i",
    "a",
    "an",
    "the",
    "it",
    "that",
    "this",
    "just",
    "not",
    "so",
    "sure",
    "sorry",
    "okay",
    "ok",
    "yes",
    "yeah",
    "no",
    "here",
    "there",
    "going",
    "good",
    "great",
    "fine",
    "glad",
    "happy",
    "excited",
    "back",
    "done",
    "ready",
    "actually",
    "really",
    "also",
    "still",
    "very",
    "on",
    "in",
    "at",
    "with",
    "from",
    "monday",
    "tuesday",
    "wednesday",
    "thursday",
    "friday",
    "saturday",
    "sunday",
    "january",
    "february",
    "march",
    "april",
    "may",
    "june",
    "july",
    "august",
    "september",
    "october",
    "november",
    "december",
    "google",
    "zoom",
    "slack",
    "everyone",
    "everybody",
    "all",
    "guys",
    "team",
    "hi",
    "hello",
    "hey",
    "thanks",
    "thank",
];

/// Suggestions for each of a meeting's unnamed speakers (not the user's own
/// lines), most talkative first.
pub fn for_meeting(db: &Database, meeting_id: &str) -> Result<Vec<SpeakerSuggestion>> {
    let segments = db.get_transcript(meeting_id)?;
    let mut labels: Vec<String> = Vec::new();
    for seg in &segments {
        if is_automatic_label(&seg.speaker_label)
            && seg.speaker_label != SELF_LABEL
            && !labels.contains(&seg.speaker_label)
        {
            labels.push(seg.speaker_label.clone());
        }
    }
    if labels.is_empty() {
        return Ok(Vec::new());
    }

    let you = crate::snapshots::platform::full_user_name();
    let mut taken: Vec<String> = segments
        .iter()
        .map(|s| s.speaker_label.clone())
        .filter(|l| !is_automatic_label(l))
        .collect();
    if !you.trim().is_empty() {
        taken.push(you);
    }
    let call: Vec<String> =
        crate::call_names::unclaimed(&crate::call_names::for_meeting(db, meeting_id), &taken)
            .cloned()
            .collect();
    let invited: Vec<String> = db
        .get_meeting_calendar_context(meeting_id)?
        .map(|c| c.attendees)
        .unwrap_or_default()
        .iter()
        .filter_map(|a| attendee_name(a))
        .collect();
    let invited: Vec<String> = crate::call_names::unclaimed(&invited, &taken)
        .cloned()
        .collect();
    let (profiles, voices) = if crate::voices::enabled(db) {
        (
            db.list_voice_profiles().unwrap_or_default(),
            db.get_meeting_voices(meeting_id).unwrap_or_default(),
        )
    } else {
        Default::default()
    };

    // Names a spoken first name can be matched to, fullest first.
    let mut known: Vec<String> = invited
        .iter()
        .chain(&call)
        .cloned()
        .chain(profiles.iter().map(|p| p.name.clone()))
        .chain(db.named_speakers().unwrap_or_default())
        .collect();
    known.sort_by_key(|n| std::cmp::Reverse(n.split_whitespace().count()));

    let unnamed = labels.len();
    let mut out: Vec<SpeakerSuggestion> = labels
        .into_iter()
        .map(|label| {
            let mut clues: Vec<(String, f32, Reason)> = Vec::new();

            if let Some((_, voice)) = voices.iter().find(|(l, _)| *l == label) {
                for (p, sim) in crate::voices::scored(&profiles, voice) {
                    if sim < VOICE_FLOOR {
                        break;
                    }
                    clues.push((
                        p.name.clone(),
                        ((sim - 0.35) / 0.4).clamp(0.2, 0.95),
                        Reason::Voice,
                    ));
                }
            }
            for (name, confidence) in introductions(&segments, &label, &known) {
                clues.push((name, confidence, Reason::Introduced));
            }
            for name in addressed(&segments, &label, &known) {
                clues.push((name, 0.55, Reason::Addressed));
            }
            let only = |names: &[String]| names.len() == 1 && unnamed == 1;
            for name in &call {
                clues.push((
                    name.clone(),
                    if only(&call) { 0.8 } else { 0.4 },
                    Reason::Call,
                ));
            }
            for name in &invited {
                clues.push((
                    name.clone(),
                    if only(&invited) { 0.6 } else { 0.25 },
                    Reason::Calendar,
                ));
            }

            let mine: Vec<&TranscriptSegment> = segments
                .iter()
                .filter(|s| s.speaker_label == label)
                .collect();
            let longest = mine
                .iter()
                .max_by_key(|s| s.text.len())
                .expect("a label comes from a segment");
            SpeakerSuggestion {
                talk_ms: mine.iter().map(|s| s.end_ms - s.start_ms).sum(),
                quote: crate::ops::truncate_at_word_boundary(&longest.text, QUOTE_CHARS, "…"),
                quote_ms: longest.start_ms,
                candidates: combine(clues, &taken),
                label,
            }
        })
        .collect();
    out.sort_by_key(|s| std::cmp::Reverse(s.talk_ms));
    Ok(out)
}

/// Names the meeting's unnamed speakers whose best guess is near certain,
/// learning their voices as a person's rename would. The caller rebuilds
/// analytics and the search index. Returns how many were named.
pub fn apply_confident(db: &Database, meeting_id: &str) -> Result<usize> {
    let mut named: Vec<String> = Vec::new();
    for s in for_meeting(db, meeting_id)? {
        let Some(best) = s.candidates.first() else {
            continue;
        };
        let next = s.candidates.get(1).map_or(0.0, |c| c.confidence);
        if best.confidence < AUTO_CONFIDENCE
            || best.confidence - next < AUTO_MARGIN
            || named.iter().any(|n| same_person(n, &best.name))
        {
            continue;
        }
        db.rename_speaker(meeting_id, &s.label, &best.name)?;
        // Only a guess the voice itself backs teaches the voice: a name from a
        // self-introduction or a call window alone could be anyone's.
        let learned = if best.reasons.contains(&Reason::Voice) {
            crate::voices::learn_from_rename(db, meeting_id, &s.label, &best.name)
        } else {
            crate::voices::follow_rename_unlearned(db, meeting_id, &s.label, &best.name)
        };
        if let Err(e) = learned {
            tracing::warn!("Couldn't learn {}'s voice: {e}", best.name);
        }
        tracing::info!(
            "Named {} as {} ({:?}) in meeting {meeting_id}",
            s.label,
            best.name,
            best.reasons
        );
        named.push(best.name.clone());
    }
    Ok(named.len())
}

/// Folds the clues for each person into one candidate: independent clues
/// add up (1 − Π(1 − c)), names already used in the meeting are dropped.
fn combine(clues: Vec<(String, f32, Reason)>, taken: &[String]) -> Vec<Candidate> {
    let mut out: Vec<Candidate> = Vec::new();
    for (name, confidence, reason) in clues {
        if taken.iter().any(|t| same_person(t, &name)) {
            continue;
        }
        match out.iter_mut().find(|c| same_person(&c.name, &name)) {
            Some(c) => {
                if !c.reasons.contains(&reason) {
                    c.confidence = 1.0 - (1.0 - c.confidence) * (1.0 - confidence);
                    c.reasons.push(reason);
                } else {
                    c.confidence = c.confidence.max(confidence);
                }
                if name.split_whitespace().count() > c.name.split_whitespace().count() {
                    c.name = name;
                }
            }
            None => out.push(Candidate {
                name,
                confidence,
                reasons: vec![reason],
            }),
        }
    }
    for c in &mut out {
        c.confidence = c.confidence.min(0.99);
        c.reasons.sort();
    }
    out.sort_by(|a, b| b.confidence.total_cmp(&a.confidence));
    out
}

/// Names a speaker gives themselves: "I'm Priya", "this is Priya Shah",
/// "my name is Priya", "Priya here". A name that matches someone known
/// (invited, in the call, remembered) is surer than a bare capitalised word.
fn introductions(
    segments: &[TranscriptSegment],
    label: &str,
    known: &[String],
) -> Vec<(String, f32)> {
    let mut found = Vec::new();
    for seg in segments.iter().filter(|s| s.speaker_label == label) {
        let words: Vec<&str> = seg.text.split_whitespace().collect();
        let lower: Vec<String> = words.iter().map(|w| bare(w).to_lowercase()).collect();
        let mut starts: Vec<usize> = (0..lower.len())
            .filter_map(|i| {
                INTRODUCTIONS.iter().find_map(|phrase| {
                    lower[i..]
                        .iter()
                        .map(String::as_str)
                        .take(phrase.len())
                        .eq(phrase.iter().copied())
                        .then_some(i + phrase.len())
                })
            })
            .collect();
        if lower.get(1).is_some_and(|w| w == "here") {
            starts.push(0);
        }
        for start in starts {
            let Some(name) = name_at(&words, start) else {
                continue;
            };
            match known.iter().find(|k| same_person(k, &name)) {
                Some(k) => found.push((k.clone(), 0.9)),
                None => found.push((name, 0.6)),
            }
        }
    }
    found
}

/// Known people someone else calls by name right before this speaker talks
/// ("…what do you think, Priya?", "Priya, go ahead") or thanks right after
/// ("Thanks, Priya").
fn addressed(segments: &[TranscriptSegment], label: &str, known: &[String]) -> Vec<String> {
    let mut found: Vec<String> = Vec::new();
    for (i, seg) in segments.iter().enumerate() {
        if seg.speaker_label != label {
            continue;
        }
        let before = i
            .checked_sub(1)
            .map(|j| &segments[j])
            .filter(|p| p.speaker_label != label && seg.start_ms - p.end_ms <= REPLY_GAP_MS);
        if let Some(prev) = before {
            found.extend(vocative(&prev.text, known));
        }
        let after = segments
            .get(i + 1)
            .filter(|n| n.speaker_label != label && n.start_ms - seg.end_ms <= REPLY_GAP_MS);
        if let Some(next) = after {
            let lower = next.text.to_lowercase();
            if lower.starts_with("thanks") || lower.starts_with("thank you") {
                found.extend(
                    next.text
                        .split_whitespace()
                        .take(4)
                        .find_map(|w| known_first_name(bare(w), known)),
                );
            }
        }
    }
    found
}

/// A known person a line speaks to: a name opening it ("Priya, …") or
/// closing it ("…, Priya?").
fn vocative(text: &str, known: &[String]) -> Option<String> {
    let words: Vec<&str> = text.split_whitespace().collect();
    let first = words.first()?;
    if first.ends_with(',') {
        if let Some(name) = known_first_name(bare(first), known) {
            return Some(name);
        }
    }
    let last = words.last()?;
    let prev_ends_clause = words.len() >= 2 && words[words.len() - 2].ends_with(',');
    if (last.ends_with('?') || last.ends_with('.')) && prev_ends_clause {
        return known_first_name(bare(last), known);
    }
    None
}

fn known_first_name(word: &str, known: &[String]) -> Option<String> {
    if word.len() < 2 || !word.starts_with(|c: char| c.is_uppercase()) {
        return None;
    }
    known.iter().find(|k| same_person(k, word)).cloned()
}

/// One or two capitalised words starting at `start` that could be a name.
fn name_at(words: &[&str], start: usize) -> Option<String> {
    let is_name = |w: &str| {
        let b = bare(w);
        b.chars().count() >= 2
            && b.starts_with(|c: char| c.is_uppercase())
            && b.chars()
                .all(|c| c.is_alphabetic() || c == '-' || c == '\'')
            && !NOT_NAMES.contains(&b.to_lowercase().as_str())
    };
    let first = *words.get(start)?;
    if !is_name(first) {
        return None;
    }
    let mut name = bare(first).to_string();
    let first_ends = first.ends_with(|c: char| c.is_ascii_punctuation());
    if let Some(second) = words.get(start + 1).filter(|w| !first_ends && is_name(w)) {
        name.push(' ');
        name.push_str(bare(second));
    }
    Some(name)
}

/// A word without the punctuation around it.
fn bare(word: &str) -> &str {
    word.trim_matches(|c: char| !c.is_alphanumeric() && c != '\'')
}

/// A readable name for a calendar attendee, who may be listed by address
/// only ("priya.shah@acme.com" → "Priya Shah").
fn attendee_name(attendee: &str) -> Option<String> {
    let attendee = attendee.trim();
    if attendee.is_empty() {
        return None;
    }
    let Some((local, _)) = attendee.split_once('@') else {
        return Some(attendee.to_string());
    };
    let parts: Vec<String> = local
        .split(['.', '_', '-'])
        .filter(|p| p.len() > 1 && p.chars().all(char::is_alphabetic))
        .map(|p| {
            let mut c = p.chars();
            c.next()
                .map(|f| {
                    f.to_uppercase()
                        .chain(c.flat_map(char::to_lowercase))
                        .collect()
                })
                .unwrap_or_default()
        })
        .collect();
    (!parts.is_empty()).then(|| parts.join(" "))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::{MeetingCalendarContext, NewMeeting, NewTranscriptSegment};

    fn meeting(db: &Database, lines: &[(&str, &str)]) -> String {
        let id = db
            .create_meeting(NewMeeting {
                title: "Planning".into(),
                calendar_event_id: None,
                template_id: None,
            })
            .unwrap()
            .id;
        let segments: Vec<NewTranscriptSegment> = lines
            .iter()
            .enumerate()
            .map(|(i, (speaker, text))| NewTranscriptSegment {
                meeting_id: id.clone(),
                speaker_label: speaker.to_string(),
                text: text.to_string(),
                start_ms: i as i64 * 3_000,
                end_ms: i as i64 * 3_000 + 2_500,
                confidence: 1.0,
            })
            .collect();
        db.create_transcript_segments(segments).unwrap();
        id
    }

    fn invite(db: &Database, id: &str, attendees: &[&str]) {
        db.save_meeting_calendar_context(
            id,
            &MeetingCalendarContext {
                title: "Planning".into(),
                attendees: attendees.iter().map(|a| a.to_string()).collect(),
                agenda: None,
            },
        )
        .unwrap();
    }

    fn top(s: &[SpeakerSuggestion], label: &str) -> Option<Candidate> {
        s.iter()
            .find(|s| s.label == label)
            .and_then(|s| s.candidates.first().cloned())
    }

    #[test]
    fn a_self_introduction_matching_an_invite_is_near_certain() {
        let db = Database::new_in_memory().unwrap();
        let id = meeting(
            &db,
            &[
                ("You", "Morning! Let's do quick intros."),
                ("Speaker 1", "Hi, I'm Priya, I run the data team."),
                ("Speaker 2", "And this is great, thanks for having me."),
            ],
        );
        invite(&db, &id, &["priya.shah@acme.com", "Sam Ortiz"]);
        let s = for_meeting(&db, &id).unwrap();
        let priya = top(&s, "Speaker 1").unwrap();
        assert_eq!(priya.name, "Priya Shah");
        assert!(priya.confidence >= AUTO_CONFIDENCE);
        assert_eq!(priya.reasons, [Reason::Introduced, Reason::Calendar]);
        assert!(
            s.iter()
                .find(|s| s.label == "Speaker 2")
                .unwrap()
                .candidates
                .iter()
                .all(|c| c.reasons == [Reason::Calendar]),
            "\"this is great\" isn't a name"
        );
    }

    #[test]
    fn being_asked_or_thanked_by_name_points_to_a_known_person() {
        let db = Database::new_in_memory().unwrap();
        let id = meeting(
            &db,
            &[
                ("You", "What do you think about the launch date, Sam?"),
                ("Speaker 1", "I'd push it a week."),
                ("Speaker 2", "Thanks, Sam. I agree."),
            ],
        );
        invite(&db, &id, &["Sam Ortiz", "Ana Lima", "Priya Shah"]);
        let sam = top(&for_meeting(&db, &id).unwrap(), "Speaker 1").unwrap();
        assert_eq!(sam.name, "Sam Ortiz");
        assert_eq!(sam.reasons, [Reason::Addressed, Reason::Calendar]);
    }

    #[test]
    fn named_speakers_and_their_names_are_left_out() {
        let db = Database::new_in_memory().unwrap();
        let id = meeting(
            &db,
            &[("Ana Lima", "Let's start."), ("Speaker 2", "Sounds good.")],
        );
        invite(&db, &id, &["Ana Lima", "Sam Ortiz"]);
        let s = for_meeting(&db, &id).unwrap();
        assert_eq!(s.len(), 1);
        let names: Vec<_> = s[0].candidates.iter().map(|c| c.name.as_str()).collect();
        assert_eq!(names, ["Sam Ortiz"], "one invitee left for one speaker");
        assert!(s[0].candidates[0].confidence < AUTO_CONFIDENCE);
    }

    #[test]
    fn a_close_voice_is_suggested_and_confident_guesses_are_applied() {
        let db = Database::new_in_memory().unwrap();
        db.set_setting(crate::voices::SETTING_KEY, "true").unwrap();
        db.save_voice_profile("Jordan Lee", &[1.0, 0.0, 0.0], 3)
            .unwrap();
        let id = meeting(
            &db,
            &[
                ("Speaker 1", "Jordan here, sorry I'm late."),
                ("Speaker 2", "No worries."),
            ],
        );
        db.save_meeting_voices(
            &id,
            &[
                ("Speaker 1".into(), vec![0.7, 0.7, 0.1]),
                ("Speaker 2".into(), vec![0.0, 0.0, 1.0]),
            ],
            false,
        )
        .unwrap();
        let s = for_meeting(&db, &id).unwrap();
        let jordan = top(&s, "Speaker 1").unwrap();
        assert_eq!(jordan.reasons, [Reason::Introduced, Reason::Voice]);
        assert!(top(&s, "Speaker 2").is_none());

        assert_eq!(apply_confident(&db, &id).unwrap(), 1);
        let labels: Vec<_> = db
            .get_transcript(&id)
            .unwrap()
            .into_iter()
            .map(|s| s.speaker_label)
            .collect();
        assert_eq!(labels, ["Jordan Lee", "Speaker 2"]);
        assert_eq!(
            db.get_voice_profile("Jordan Lee").unwrap().unwrap().1,
            4,
            "naming them taught their voice"
        );
    }

    #[test]
    fn attendee_addresses_become_names() {
        assert_eq!(
            attendee_name("priya.shah@acme.com").as_deref(),
            Some("Priya Shah")
        );
        assert_eq!(attendee_name("ps1@acme.com"), None);
        assert_eq!(attendee_name(" Sam Ortiz ").as_deref(), Some("Sam Ortiz"));
    }
}
