//! Year in review: a year of meetings in a few numbers. How many and how
//! long, the busiest month, who you met with most, what you labelled them,
//! the topics their titles keep coming back to,
//! how many action items and decisions came out of them, and who kept the
//! commitments they made.

use std::collections::{HashMap, HashSet};

use anyhow::{anyhow, Result};
use chrono::{DateTime, Datelike, Local, NaiveDate, Utc};
use serde::{Deserialize, Serialize};

use crate::db::{Database, Meeting};

const TOP: usize = 5;
/// At most this many topics.
const TOP_TOPICS: usize = 8;

/// Words that never make a topic and split the words around them.
const STOP: &[&str] = &[
    "a",
    "about",
    "after",
    "all",
    "an",
    "and",
    "are",
    "at",
    "be",
    "before",
    "by",
    "call",
    "calls",
    "can",
    "catch",
    "catchup",
    "chat",
    "check",
    "checkin",
    "daily",
    "do",
    "for",
    "from",
    "get",
    "google",
    "how",
    "in",
    "into",
    "is",
    "it",
    "its",
    "meet",
    "meeting",
    "meetings",
    "monthly",
    "my",
    "new",
    "next",
    "of",
    "on",
    "or",
    "our",
    "out",
    "over",
    "quick",
    "re",
    "recording",
    "standup",
    "sync",
    "syncs",
    "teams",
    "the",
    "this",
    "to",
    "untitled",
    "up",
    "us",
    "vs",
    "we",
    "weekly",
    "what",
    "with",
    "you",
    "your",
    "zoom",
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
];
/// Words that can sharpen a topic ("Design review") but aren't one alone.
const GENERIC: &[&str] = &[
    "discussion",
    "followup",
    "follow",
    "intro",
    "kickoff",
    "notes",
    "planning",
    "prep",
    "review",
    "session",
    "team",
    "update",
    "updates",
];

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
pub struct YearInReview {
    pub year: i32,
    pub meetings: usize,
    pub minutes: i64,
    /// Meetings started in each month, January first.
    pub months: [usize; 12],
    /// Days with at least one meeting.
    pub active_days: usize,
    pub longest: Option<LongestMeeting>,
    /// Who spoke in the most meetings, most first.
    pub people: Vec<Tally>,
    /// The labels on the most meetings, most first.
    pub labels: Vec<LabelTally>,
    pub action_items: usize,
    pub action_items_done: usize,
    pub decisions: usize,
    /// You first, then whoever made the most commitments.
    pub follow_through: Vec<FollowThrough>,
    /// Words and two-word phrases in the most meeting titles, most first.
    pub topics: Vec<Tally>,
}

/// Commitments someone made in the year's meetings, leaving out dropped
/// ones, and how many they finished.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
pub struct FollowThrough {
    pub name: String,
    pub made: usize,
    pub kept: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct LongestMeeting {
    pub id: String,
    pub title: String,
    pub minutes: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Tally {
    pub name: String,
    pub meetings: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct LabelTally {
    pub name: String,
    pub color: String,
    pub meetings: usize,
}

/// Local midnight on New Year's Day of `year` and of the next, in UTC.
fn local_year(year: i32) -> Result<(DateTime<Utc>, DateTime<Utc>)> {
    let new_year = |y: i32| {
        NaiveDate::from_ymd_opt(y, 1, 1)
            .and_then(|d| d.and_hms_opt(0, 0, 0))
            .and_then(|t| t.and_local_timezone(Local).earliest())
            .map(|t| t.with_timezone(&Utc))
            .ok_or_else(|| anyhow!("No New Year's Day in {y}"))
    };
    Ok((new_year(year)?, new_year(year + 1)?))
}

/// The `TOP` names counted most, ties broken by name.
fn top(counts: HashMap<String, usize>) -> Vec<(String, usize)> {
    let mut counts: Vec<_> = counts.into_iter().collect();
    counts.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| a.0.cmp(&b.0)));
    counts.truncate(TOP);
    counts
}

/// The review of the meetings started in `year`, in local time.
pub fn build(db: &Database, year: i32) -> Result<YearInReview> {
    let (since, until) = local_year(year)?;
    let meetings: Vec<(DateTime<Local>, Meeting)> = db
        .list_meetings(None, false, &Default::default())?
        .into_iter()
        .filter(|m| m.status != "recording")
        .filter_map(|m| {
            let start = crate::calendar::parse(&m.start_time)?;
            (start >= since && start < until).then(|| (start.with_timezone(&Local), m))
        })
        .collect();

    let mut review = YearInReview {
        year,
        meetings: meetings.len(),
        ..Default::default()
    };
    let mut days = HashSet::new();
    for (start, m) in &meetings {
        review.months[start.month0() as usize] += 1;
        days.insert(start.date_naive());
        let minutes = m
            .end_time
            .as_deref()
            .and_then(crate::calendar::parse)
            .map_or(0, |end| {
                (end - start.with_timezone(&Utc)).num_minutes().max(0)
            });
        review.minutes += minutes;
        if review.longest.as_ref().is_none_or(|l| minutes > l.minutes) && minutes > 0 {
            review.longest = Some(LongestMeeting {
                id: m.id.clone(),
                title: m.title.clone(),
                minutes,
            });
        }
    }
    review.active_days = days.len();

    let ids: HashSet<&str> = meetings.iter().map(|(_, m)| m.id.as_str()).collect();
    let mut people: HashMap<String, usize> = HashMap::new();
    for (meeting_id, speaker) in db.meeting_speakers()? {
        if ids.contains(meeting_id.as_str()) && !crate::diarization::is_automatic_label(&speaker) {
            *people.entry(speaker).or_default() += 1;
        }
    }
    let names: HashSet<String> = people
        .keys()
        .flat_map(|name| name.split_whitespace().map(str::to_lowercase))
        .collect();
    review.people = top(people)
        .into_iter()
        .map(|(name, meetings)| Tally { name, meetings })
        .collect();

    let mut labels: HashMap<String, usize> = HashMap::new();
    let mut colors: HashMap<String, String> = HashMap::new();
    let id_list: Vec<&str> = ids.iter().copied().collect();
    for (_, label) in db.get_labels_for_meetings(&id_list)? {
        *labels.entry(label.name.clone()).or_default() += 1;
        colors.insert(label.name, label.color);
    }
    review.labels = top(labels)
        .into_iter()
        .map(|(name, meetings)| LabelTally {
            color: colors.remove(&name).unwrap_or_default(),
            name,
            meetings,
        })
        .collect();

    for insight in db.get_all_insights(None, None, None, None)? {
        if !ids.contains(insight.meeting_id.as_str()) {
            continue;
        }
        match insight.insight_type.as_str() {
            "action_item" => {
                review.action_items += 1;
                if insight.status.as_deref() == Some("done") {
                    review.action_items_done += 1;
                }
            }
            "decision" => review.decisions += 1,
            _ => {}
        }
    }

    review.topics = topics(meetings.iter().map(|(_, m)| m.title.as_str()), &names);

    let you = crate::diarization::SELF_LABEL;
    let mut owners: Vec<FollowThrough> = Vec::new();
    for c in db.list_commitments(&crate::commitments::today())? {
        if c.status == "dropped" || !ids.contains(c.meeting_id.as_str()) {
            continue;
        }
        let name = if crate::commitments::same_person(&c.owner, you) {
            you.to_string()
        } else {
            c.owner
        };
        let i = match owners
            .iter()
            .position(|o| crate::commitments::same_person(&o.name, &name))
        {
            Some(i) => i,
            None => {
                owners.push(FollowThrough::default());
                owners.len() - 1
            }
        };
        let owner = &mut owners[i];
        if name.len() > owner.name.len() && owner.name != you {
            owner.name = name;
        }
        owner.made += 1;
        owner.kept += usize::from(c.status == "done");
    }
    owners.sort_by(|a, b| (a.name != you, b.made, &a.name).cmp(&(b.name != you, a.made, &b.name)));
    owners.truncate(TOP);
    review.follow_through = owners;
    Ok(review)
}

/// The runs of words in a title that could name a topic: split at
/// punctuation and stop words, with numbers and people's names left out.
fn runs(title: &str, names: &HashSet<String>) -> Vec<Vec<String>> {
    let mut runs = vec![Vec::new()];
    for word in title.split(|c: char| !(c.is_alphanumeric() || c == '\'')) {
        let key = word.trim_matches('\'').to_lowercase();
        let keep = key.chars().count() > 1
            && !key.chars().all(|c| c.is_ascii_digit())
            && !STOP.contains(&key.as_str())
            && !names.contains(&key);
        match runs.last_mut() {
            Some(run) if keep => run.push(word.trim_matches('\'').to_string()),
            Some(run) if !run.is_empty() => runs.push(Vec::new()),
            _ => {}
        }
    }
    runs.retain(|r| !r.is_empty());
    runs
}

/// The words and adjacent pairs in at least two titles, most first. A
/// pair wins over its own words when it is as common; a word or pair
/// overlapping one already picked is skipped.
fn topics<'a>(titles: impl Iterator<Item = &'a str>, names: &HashSet<String>) -> Vec<Tally> {
    // Meetings per lowercase phrase, and the spelling first seen.
    let mut counts: HashMap<String, (usize, String)> = HashMap::new();
    for title in titles {
        let mut seen = HashSet::new();
        for run in runs(title, names) {
            let generic = |w: &String| GENERIC.contains(&w.to_lowercase().as_str());
            let mut phrases: Vec<String> = run.iter().filter(|w| !generic(w)).cloned().collect();
            phrases.extend(
                run.windows(2)
                    .filter(|p| !(generic(&p[0]) && generic(&p[1])))
                    .map(|p| p.join(" ")),
            );
            for phrase in phrases {
                let key = phrase.to_lowercase();
                if seen.insert(key.clone()) {
                    counts.entry(key).or_insert((0, phrase)).0 += 1;
                }
            }
        }
    }
    let mut ranked: Vec<(String, usize, String)> = counts
        .into_iter()
        .filter(|(_, (n, _))| *n >= 2)
        .map(|(key, (n, name))| (key, n, name))
        .collect();
    let words = |key: &str| key.split(' ').count();
    ranked.sort_by(|a, b| (b.1, words(&b.0), &a.0).cmp(&(a.1, words(&a.0), &b.0)));
    let count: HashMap<String, usize> = ranked.iter().map(|(k, n, _)| (k.clone(), *n)).collect();
    // Words only ever seen in a pair that was skipped.
    let mut covered: HashSet<String> = HashSet::new();
    let mut picked: Vec<(String, Tally)> = Vec::new();
    for (key, meetings, name) in ranked {
        let overlaps = picked
            .iter()
            .any(|(k, _)| k.split(' ').any(|w| key.split(' ').any(|x| x == w)));
        if overlaps {
            covered.extend(
                key.split(' ')
                    .filter(|w| count.get(*w) == Some(&meetings))
                    .map(String::from),
            );
        } else if !covered.contains(&key) {
            picked.push((key, Tally { name, meetings }));
        }
        if picked.len() == TOP_TOPICS {
            break;
        }
    }
    picked.into_iter().map(|(_, t)| t).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::{NewActionItem, NewInsight, NewMeeting, NewTranscriptSegment};

    fn meeting(db: &Database, title: &str, speakers: &[&str]) -> String {
        let m = db
            .create_meeting(NewMeeting {
                title: title.into(),
                calendar_event_id: None,
                template_id: None,
            })
            .unwrap();
        db.update_meeting_status(&m.id, "summarized").unwrap();
        for speaker in speakers {
            db.create_transcript_segment(NewTranscriptSegment {
                meeting_id: m.id.clone(),
                speaker_label: (*speaker).into(),
                text: "Hi".into(),
                start_ms: 0,
                end_ms: 1000,
                confidence: 1.0,
            })
            .unwrap();
        }
        m.id
    }

    fn insight(db: &Database, meeting_id: &str, kind: &str) -> String {
        commitment(db, meeting_id, kind, None)
    }

    fn commitment(db: &Database, meeting_id: &str, kind: &str, owner: Option<&str>) -> String {
        let insight = db
            .create_insight(NewInsight {
                meeting_id: meeting_id.into(),
                insight_type: kind.into(),
                content: "x".into(),
                context: None,
                transcript_start_ms: None,
                transcript_end_ms: None,
            })
            .unwrap();
        if kind != "action_item" {
            return insight.id;
        }
        db.create_action_item(NewActionItem {
            insight_id: insight.id,
            assignee: owner.map(Into::into),
            due_date: None,
        })
        .unwrap()
        .id
    }

    #[test]
    fn counts_the_years_meetings_people_labels_and_items() {
        let db = Database::new_in_memory().unwrap();
        let sync = meeting(&db, "Sync", &["Ana", "Ben", "Speaker 2"]);
        let review_meeting = meeting(&db, "Design review", &["Ana"]);
        let hiring = db.create_label("Hiring", "#6366f1", None).unwrap();
        db.add_meeting_label(&sync, &hiring.id).unwrap();
        db.add_meeting_label(&review_meeting, &hiring.id).unwrap();
        let done = insight(&db, &sync, "action_item");
        insight(&db, &sync, "action_item");
        db.update_action_item_status(&done, "done").unwrap();
        insight(&db, &review_meeting, "decision");

        let year = Local::now().year();
        let review = build(&db, year).unwrap();
        assert_eq!(
            (review.year, review.meetings, review.active_days),
            (year, 2, 1)
        );
        assert_eq!(review.months[Local::now().month0() as usize], 2);
        assert_eq!(
            review.people,
            vec![
                Tally {
                    name: "Ana".into(),
                    meetings: 2
                },
                Tally {
                    name: "Ben".into(),
                    meetings: 1
                },
            ]
        );
        assert_eq!(review.labels[0].name, "Hiring");
        assert_eq!(review.labels[0].meetings, 2);
        assert_eq!(
            (
                review.action_items,
                review.action_items_done,
                review.decisions
            ),
            (2, 1, 1)
        );

        assert!(review.follow_through.is_empty());

        let last_year = build(&db, year - 1).unwrap();
        assert_eq!(
            last_year,
            YearInReview {
                year: year - 1,
                ..Default::default()
            }
        );
    }

    #[test]
    fn tallies_kept_commitments_with_you_first() {
        let db = Database::new_in_memory().unwrap();
        let sync = meeting(&db, "Sync", &[]);
        let item = |owner, status: &str| {
            let id = commitment(&db, &sync, "action_item", Some(owner));
            db.update_action_item_status(&id, status).unwrap();
        };
        item("Priya", "done");
        item("Priya Shah", "done");
        item("Priya", "open");
        item("Ben", "done");
        item("Ben", "cancelled");
        item("me", "done");
        item("You", "open");

        let review = build(&db, Local::now().year()).unwrap();
        let tally = |name: &str, made, kept| FollowThrough {
            name: name.into(),
            made,
            kept,
        };
        assert_eq!(
            review.follow_through,
            vec![
                tally("You", 2, 1),
                tally("Priya Shah", 3, 2),
                tally("Ben", 1, 1),
            ]
        );
    }

    #[test]
    fn finds_topics_in_titles_without_names_or_filler() {
        let titles = [
            "Design Review — Onboarding Flow",
            "Onboarding flow: copy pass",
            "Weekly sync with Priya",
            "1:1 Priya / Ana",
            "Pricing experiment readout",
            "Pricing experiment, round 2",
            "Pricing page",
            "Design review: settings",
            "Meeting 2026-12-11 14:05",
            "Team sync",
            "Team planning",
        ];
        let names: HashSet<String> = ["priya", "ana"].iter().map(|s| s.to_string()).collect();
        let topics: Vec<(String, usize)> = topics(titles.into_iter(), &names)
            .into_iter()
            .map(|t| (t.name, t.meetings))
            .collect();
        assert_eq!(
            topics,
            vec![
                ("Pricing".to_string(), 3),
                ("Design Review".to_string(), 2),
                ("Onboarding Flow".to_string(), 2),
            ]
        );
    }
}
