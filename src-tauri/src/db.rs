pub use crate::dictionary::DictionaryEntry;
use crate::error::{NootleError, Result};
use rusqlite::{ffi::sqlite3_auto_extension, params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use sqlite_vec::sqlite3_vec_init;
use std::sync::{Mutex, MutexGuard};

/// Trims and de-duplicates dictionary variants (case-insensitively), dropping
/// any that already read exactly as the term.
fn merge_variants(term: &str, existing: &[String], added: &[String]) -> Vec<String> {
    let mut merged: Vec<String> = Vec::new();
    for variant in existing.iter().chain(added) {
        let variant = variant.trim();
        if variant.is_empty()
            || variant == term
            || merged.iter().any(|m| m.eq_ignore_ascii_case(variant))
        {
            continue;
        }
        merged.push(variant.to_string());
    }
    merged
}

/// Every row `sql` returns, mapped by `map`.
fn query_vec<T>(
    conn: &Connection,
    sql: &str,
    params: impl rusqlite::Params,
    map: impl FnMut(&rusqlite::Row) -> rusqlite::Result<T>,
) -> Result<Vec<T>> {
    let mut stmt = conn.prepare(sql)?;
    let rows = stmt
        .query_map(params, map)?
        .collect::<rusqlite::Result<_>>()?;
    Ok(rows)
}

trait OrNotFound<T> {
    /// Reports a query that found no row as `message`.
    fn or_not_found(self, message: impl FnOnce() -> String) -> Result<T>;
}

impl<T> OrNotFound<T> for Result<Option<T>> {
    fn or_not_found(self, message: impl FnOnce() -> String) -> Result<T> {
        self?.ok_or_else(|| NootleError::Other(message()))
    }
}

impl<T> OrNotFound<T> for rusqlite::Result<T> {
    fn or_not_found(self, message: impl FnOnce() -> String) -> Result<T> {
        self.optional()?
            .ok_or_else(|| NootleError::Other(message()))
    }
}

/// Turns a UNIQUE constraint failure into a readable error.
fn unique_violation(e: rusqlite::Error, message: String) -> NootleError {
    match e {
        rusqlite::Error::SqliteFailure(err, _)
            if err.extended_code == rusqlite::ffi::SQLITE_CONSTRAINT_UNIQUE =>
        {
            NootleError::Other(message)
        }
        other => NootleError::Database(other),
    }
}

/// Label names are UNIQUE; turn that constraint failure into a readable error.
fn duplicate_label_error(e: rusqlite::Error, name: &str) -> NootleError {
    unique_violation(e, format!("A label named \"{}\" already exists", name))
}

const SEGMENT_COLUMNS: &str = "id, meeting_id, speaker_label, text, start_ms, end_ms, confidence";

fn segment_from_row(row: &rusqlite::Row) -> rusqlite::Result<TranscriptSegment> {
    Ok(TranscriptSegment {
        id: row.get(0)?,
        meeting_id: row.get(1)?,
        speaker_label: row.get(2)?,
        text: row.get(3)?,
        start_ms: row.get(4)?,
        end_ms: row.get(5)?,
        confidence: row.get(6)?,
    })
}

const DICTIONARY_COLUMNS: &str = "id, term, misheard, source, created_at";

/// Keeps people lists to speakers who weren't removed; `t` is the transcripts alias.
const NOT_REMOVED: &str =
    "NOT EXISTS (SELECT 1 FROM removed_people r WHERE r.name = t.speaker_label)";

fn dictionary_entry_from_row(row: &rusqlite::Row) -> rusqlite::Result<DictionaryEntry> {
    let misheard: String = row.get(2)?;
    Ok(DictionaryEntry {
        id: row.get(0)?,
        term: row.get(1)?,
        misheard: serde_json::from_str(&misheard).unwrap_or_default(),
        source: row.get(3)?,
        created_at: row.get(4)?,
    })
}

fn non_empty_term(term: &str) -> Result<&str> {
    match term.trim() {
        "" => Err(NootleError::Other("Dictionary term cannot be empty".into())),
        term => Ok(term),
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Meeting {
    pub id: String,
    pub title: String,
    pub start_time: String,
    pub end_time: Option<String>,
    pub audio_path: Option<String>,
    pub status: String,
    pub calendar_event_id: Option<String>,
    pub raw_notes: Option<String>,
    pub enriched_notes: Option<String>,
    pub template_id: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NewMeeting {
    pub title: String,
    pub calendar_event_id: Option<String>,
    pub template_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TranscriptSegment {
    pub id: String,
    pub meeting_id: String,
    pub speaker_label: String,
    pub text: String,
    pub start_ms: i64,
    pub end_ms: i64,
    pub confidence: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NewTranscriptSegment {
    pub meeting_id: String,
    pub speaker_label: String,
    pub text: String,
    pub start_ms: i64,
    pub end_ms: i64,
    pub confidence: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Label {
    pub id: String,
    pub name: String,
    pub color: String,
    pub icon: Option<String>,
    pub created_at: String,
}

fn label_from_row(row: &rusqlite::Row) -> rusqlite::Result<Label> {
    Ok(Label {
        id: row.get(0)?,
        name: row.get(1)?,
        color: row.get(2)?,
        icon: row.get(3)?,
        created_at: row.get(4)?,
    })
}

/// A `(meeting_id, label)` pair: the label's columns, then the meeting's id.
fn meeting_label_from_row(row: &rusqlite::Row) -> rusqlite::Result<(String, Label)> {
    Ok((row.get(5)?, label_from_row(row)?))
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Template {
    pub id: String,
    pub name: String,
    pub description: String,
    pub sections: String,
    pub auto_apply_rules: String,
    pub prompt: String,
    pub is_builtin: bool,
    pub is_favorite: bool,
    pub is_auto_run: bool,
    pub created_at: String,
    /// A built-in template's stable key, e.g. `follow-up-email`.
    #[serde(default)]
    pub slug: Option<String>,
}

fn template_from_row(row: &rusqlite::Row) -> rusqlite::Result<Template> {
    Ok(Template {
        id: row.get(0)?,
        name: row.get(1)?,
        description: row.get(2)?,
        sections: row.get(3)?,
        auto_apply_rules: row.get(4)?,
        prompt: row.get(5)?,
        is_builtin: row.get::<_, i32>(6)? != 0,
        is_favorite: row.get::<_, i32>(7)? != 0,
        is_auto_run: row.get::<_, i32>(8)? != 0,
        created_at: row.get(9)?,
        slug: row.get(10)?,
    })
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NewTemplate {
    pub name: String,
    pub description: String,
    pub sections: String,
    pub auto_apply_rules: String,
    pub prompt: String,
    pub is_favorite: bool,
    pub is_auto_run: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateTemplate {
    pub id: String,
    pub name: String,
    pub description: String,
    pub sections: String,
    pub auto_apply_rules: String,
    pub prompt: String,
    pub is_favorite: bool,
    pub is_auto_run: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Summary {
    pub id: String,
    pub meeting_id: String,
    pub template_id: Option<String>,
    pub provider: String,
    pub model: String,
    pub content: String,
    pub created_at: String,
}

fn summary_from_row(row: &rusqlite::Row) -> rusqlite::Result<Summary> {
    Ok(Summary {
        id: row.get(0)?,
        meeting_id: row.get(1)?,
        template_id: row.get(2)?,
        provider: row.get(3)?,
        model: row.get(4)?,
        content: row.get(5)?,
        created_at: row.get(6)?,
    })
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NewSummary {
    pub meeting_id: String,
    pub template_id: Option<String>,
    pub provider: String,
    pub model: String,
    pub content: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LinearTicket {
    pub id: String,
    pub summary_id: String,
    pub meeting_id: String,
    pub linear_issue_id: String,
    pub linear_issue_url: String,
    pub linear_identifier: String,
    pub title: String,
    pub team_id: String,
    pub project_id: Option<String>,
    pub created_at: String,
}

pub struct NewLinearTicket<'a> {
    pub summary_id: &'a str,
    pub meeting_id: &'a str,
    pub linear_issue_id: &'a str,
    pub linear_issue_url: &'a str,
    pub linear_identifier: &'a str,
    pub title: &'a str,
    pub team_id: &'a str,
    pub project_id: Option<&'a str>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TranscriptSearchResult {
    pub meeting_id: String,
    pub meeting_title: String,
    pub speaker_label: String,
    pub text: String,
    pub start_ms: i64,
    pub end_ms: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TranscriptChunk {
    pub id: String,
    pub meeting_id: String,
    pub chunk_index: i32,
    pub text: String,
    pub start_ms: i64,
    pub end_ms: i64,
    pub speaker_labels: String, // JSON array
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ChunkSearchResult {
    pub chunk_id: String,
    pub meeting_id: String,
    pub meeting_title: String,
    pub chunk_text: String,
    pub start_ms: i64,
    pub end_ms: i64,
    pub speaker_labels: String,
    pub distance: f64,
}

/// Appends Ask's label and date filters to a chunk query over meetings `m`.
fn push_meeting_filters(
    sql: &mut String,
    params: &mut Vec<Box<dyn rusqlite::types::ToSql>>,
    filters: &AskFilters,
) {
    for condition in filters.labels.conditions("m.id", params) {
        sql.push_str(" AND ");
        sql.push_str(&condition);
    }
    if let Some(from) = &filters.date_from {
        sql.push_str(&format!(" AND m.start_time >= ?{}", params.len() + 1));
        params.push(Box::new(from.clone()));
    }
    if let Some(to) = &filters.date_to {
        sql.push_str(&format!(" AND m.start_time <= ?{}", params.len() + 1));
        // A bare YYYY-MM-DD would sort before every RFC3339 timestamp on
        // that day, so make the end date inclusive.
        let to = if to.len() == 10 {
            format!("{to}T23:59:59.999999999Z")
        } else {
            to.to_string()
        };
        params.push(Box::new(to));
    }
}

fn query_chunks(
    conn: &Connection,
    sql: &str,
    params: &[Box<dyn rusqlite::types::ToSql>],
) -> Result<Vec<ChunkSearchResult>> {
    let param_refs: Vec<&dyn rusqlite::types::ToSql> = params.iter().map(|p| p.as_ref()).collect();
    query_vec(conn, sql, param_refs.as_slice(), |row| {
        Ok(ChunkSearchResult {
            chunk_id: row.get(0)?,
            meeting_id: row.get(1)?,
            meeting_title: row.get(2)?,
            chunk_text: row.get(3)?,
            start_ms: row.get(4)?,
            end_ms: row.get(5)?,
            speaker_labels: row.get(6)?,
            distance: row.get(7)?,
        })
    })
}

/// An FTS5 query matching any word of a natural-language question. Each word
/// is quoted, so punctuation and FTS operators in the question are inert.
/// `None` when the question has no searchable words.
fn fts_any_terms(query: &str) -> Option<String> {
    let terms: Vec<String> = query
        .split(|c: char| !c.is_alphanumeric())
        .filter(|w| w.chars().count() >= 2)
        .map(|w| format!("\"{w}\""))
        .collect();
    (!terms.is_empty()).then(|| terms.join(" OR "))
}

/// Where an @mention of `name` in notes links to. Matches `mentionHref` in
/// src/lib/mentions.ts: everything but letters, digits, `-`, `_` and `.` is
/// percent-encoded, so the link never holds a `)` that would end it early.
pub fn mention_link(name: &str) -> String {
    let mut out = String::from("/people?person=");
    for b in name.bytes() {
        if b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.') {
            out.push(b as char);
        } else {
            out.push_str(&format!("%{b:02X}"));
        }
    }
    out
}

/// Someone you've met: a name you gave a speaker in at least one meeting.
#[derive(Debug, Clone, Serialize)]
pub struct Person {
    pub name: String,
    pub meeting_count: i64,
    pub last_met: String,
    /// Time they spent talking, across all meetings.
    pub talk_time_ms: i64,
    pub open_action_items: i64,
}

const MEETING_COLUMNS: &str = "id, title, start_time, end_time, audio_path, status, \
    calendar_event_id, raw_notes, enriched_notes, template_id, created_at, updated_at";

fn meeting_from_row(row: &rusqlite::Row) -> rusqlite::Result<Meeting> {
    Ok(Meeting {
        id: row.get(0)?,
        title: row.get(1)?,
        start_time: row.get(2)?,
        end_time: row.get(3)?,
        audio_path: row.get(4)?,
        status: row.get(5)?,
        calendar_event_id: row.get(6)?,
        raw_notes: row.get(7)?,
        enriched_notes: row.get(8)?,
        template_id: row.get(9)?,
        created_at: row.get(10)?,
        updated_at: row.get(11)?,
    })
}

/// A remembered voice: a name and the mean fingerprint of their speech.
#[derive(Debug, Clone, Serialize)]
pub struct VoiceProfile {
    pub id: String,
    pub name: String,
    #[serde(skip)]
    pub embedding: Vec<f32>,
    /// How many meetings the fingerprint was learned from.
    pub samples: i64,
    pub updated_at: String,
}

fn bytes_to_f32s(bytes: &[u8]) -> Vec<f32> {
    let (chunks, _) = bytes.as_chunks::<4>();
    chunks.iter().map(|b| f32::from_le_bytes(*b)).collect()
}

/// Meetings carrying any label in `any`, and none in `none`, by label ID.
#[derive(Debug, Default, Clone)]
pub struct LabelFilter {
    pub any: Vec<String>,
    pub none: Vec<String>,
}

impl LabelFilter {
    pub fn is_empty(&self) -> bool {
        self.any.is_empty() && self.none.is_empty()
    }

    /// SQL conditions on the meeting ID column `column`, binding the label IDs to `params`.
    fn conditions(
        &self,
        column: &str,
        params: &mut Vec<Box<dyn rusqlite::types::ToSql>>,
    ) -> Vec<String> {
        [(&self.any, "IN"), (&self.none, "NOT IN")]
            .into_iter()
            .filter(|(ids, _)| !ids.is_empty())
            .map(|(ids, op)| {
                let placeholders: Vec<String> = (1..=ids.len())
                    .map(|i| format!("?{}", params.len() + i))
                    .collect();
                params.extend(
                    ids.iter()
                        .map(|id| Box::new(id.clone()) as Box<dyn rusqlite::types::ToSql>),
                );
                format!(
                    "{column} {op} (SELECT meeting_id FROM meeting_labels WHERE label_id IN ({}))",
                    placeholders.join(", ")
                )
            })
            .collect()
    }
}

/// Filters for questions asked across all meetings and the knowledge base.
/// Label and date filters narrow meetings; `tags` narrows documents.
#[derive(Debug, Default)]
pub struct AskFilters {
    pub labels: LabelFilter,
    pub date_from: Option<String>,
    pub date_to: Option<String>,
    pub scope: AskScope,
    pub tags: Vec<String>,
}

/// What a question is answered from.
#[derive(
    Debug, Default, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, schemars::JsonSchema,
)]
#[serde(rename_all = "lowercase")]
pub enum AskScope {
    #[default]
    All,
    Meetings,
    Knowledge,
}

impl AskScope {
    pub fn meetings(self) -> bool {
        self != AskScope::Knowledge
    }
    pub fn knowledge(self) -> bool {
        self != AskScope::Meetings
    }
}

/// A folder, file or web page in the knowledge base.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct KnowledgeSource {
    pub id: String,
    /// "folder", "file" or "url".
    pub kind: String,
    /// A path, or a URL for web pages.
    pub location: String,
    pub name: String,
    pub tags: Vec<String>,
    /// "pending", "indexing", "ready" or "error".
    pub status: String,
    pub error: Option<String>,
    pub last_indexed_at: Option<String>,
    pub created_at: String,
    pub document_count: i64,
}

/// One indexed file or page of a knowledge source.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct KnowledgeDocument {
    pub id: String,
    pub source_id: String,
    pub location: String,
    pub title: String,
    /// The format: "pdf", "docx", "pptx", "xlsx", "markdown", "text", "web", …
    pub kind: String,
    /// Size and modification time, to skip unchanged files cheaply.
    pub signature: String,
    pub content_hash: String,
    pub indexed_at: String,
    pub chunk_count: i64,
}

/// A document as it's (re)indexed.
#[derive(Debug, Clone, Copy)]
pub struct NewKnowledgeDocument<'a> {
    pub source_id: &'a str,
    pub location: &'a str,
    pub title: &'a str,
    pub kind: &'a str,
    pub signature: &'a str,
    pub content_hash: &'a str,
}

/// A passage of a document, ready to store with its embedding.
#[derive(Debug, Clone)]
pub struct NewKnowledgeChunk {
    /// Where in the document: "Page 3", "Slide 2", "Sheet: Budget".
    pub locator: Option<String>,
    pub text: String,
}

/// A knowledge-base passage matching a search.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct KnowledgeHit {
    pub chunk_id: String,
    pub document_id: String,
    pub document_title: String,
    pub document_kind: String,
    pub location: String,
    pub locator: Option<String>,
    pub text: String,
    pub source_name: String,
    pub tags: Vec<String>,
    /// Vector distance, or BM25 rank for keyword matches (lower is better).
    pub distance: f64,
}

/// The calendar event a meeting was recorded for.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
pub struct MeetingCalendarContext {
    pub title: String,
    pub attendees: Vec<String>,
    /// The event's notes, which usually hold the agenda.
    pub agenda: Option<String>,
}

/// Appends knowledge filters (tags, formats) to a query over sources `s`
/// and documents `d`.
fn push_knowledge_filters(
    sql: &mut String,
    params: &mut Vec<Box<dyn rusqlite::types::ToSql>>,
    tags: &[String],
    kinds: &[String],
) {
    // Appends ` AND {before}(?n, ?n+1, …){after}` with `values` as the parameters.
    let mut push_in = |before: &str, values: &[String], after: &str| {
        if values.is_empty() {
            return;
        }
        let placeholders: Vec<String> = (0..values.len())
            .map(|i| format!("?{}", params.len() + i + 1))
            .collect();
        sql.push_str(&format!(
            " AND {before}({}){after}",
            placeholders.join(", ")
        ));
        params.extend(
            values
                .iter()
                .map(|v| Box::new(v.clone()) as Box<dyn rusqlite::types::ToSql>),
        );
    };
    push_in(
        "EXISTS (SELECT 1 FROM json_each(s.tags) WHERE json_each.value IN ",
        tags,
        ")",
    );
    push_in("d.kind IN ", kinds, "");
}

fn query_knowledge_hits(
    conn: &Connection,
    sql: &str,
    params: &[Box<dyn rusqlite::types::ToSql>],
) -> Result<Vec<KnowledgeHit>> {
    let param_refs: Vec<&dyn rusqlite::types::ToSql> = params.iter().map(|p| p.as_ref()).collect();
    query_vec(conn, sql, param_refs.as_slice(), |row| {
        Ok(KnowledgeHit {
            chunk_id: row.get(0)?,
            document_id: row.get(1)?,
            document_title: row.get(2)?,
            document_kind: row.get(3)?,
            location: row.get(4)?,
            locator: row.get(5)?,
            text: row.get(6)?,
            source_name: row.get(7)?,
            tags: parse_tags(&row.get::<_, String>(8)?),
            distance: row.get(9)?,
        })
    })
}

fn parse_tags(json: &str) -> Vec<String> {
    serde_json::from_str(json).unwrap_or_default()
}

const KNOWLEDGE_HIT_COLUMNS: &str =
    "kc.id, d.id, d.title, d.kind, d.location, kc.locator, kc.text, \
    s.name, s.tags";

const KNOWLEDGE_SOURCE_COLUMNS: &str = "s.id, s.kind, s.location, s.name, s.tags, s.status, \
    s.error, s.last_indexed_at, s.created_at, \
    (SELECT COUNT(*) FROM knowledge_documents d WHERE d.source_id = s.id)";

fn knowledge_source_from_row(row: &rusqlite::Row) -> rusqlite::Result<KnowledgeSource> {
    Ok(KnowledgeSource {
        id: row.get(0)?,
        kind: row.get(1)?,
        location: row.get(2)?,
        name: row.get(3)?,
        tags: parse_tags(&row.get::<_, String>(4)?),
        status: row.get(5)?,
        error: row.get(6)?,
        last_indexed_at: row.get(7)?,
        created_at: row.get(8)?,
        document_count: row.get(9)?,
    })
}

/// Convert a f32 slice to a little-endian byte vector for sqlite-vec.
fn f32_slice_to_bytes(v: &[f32]) -> Vec<u8> {
    v.iter().flat_map(|f| f.to_le_bytes()).collect()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct InsightType {
    pub id: String,
    pub name: String,
    pub slug: String,
    pub description: Option<String>,
    pub extraction_prompt: String,
    pub icon: String,
    pub has_action_fields: bool,
    pub is_builtin: bool,
    pub sort_order: i32,
    pub created_at: String,
}

fn insight_type_from_row(row: &rusqlite::Row) -> rusqlite::Result<InsightType> {
    Ok(InsightType {
        id: row.get(0)?,
        name: row.get(1)?,
        slug: row.get(2)?,
        description: row.get(3)?,
        extraction_prompt: row.get(4)?,
        icon: row.get(5)?,
        has_action_fields: row.get::<_, i32>(6)? != 0,
        is_builtin: row.get::<_, i32>(7)? != 0,
        sort_order: row.get(8)?,
        created_at: row.get(9)?,
    })
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Insight {
    pub id: String,
    pub meeting_id: String,
    #[serde(rename = "type")]
    pub insight_type: String,
    pub content: String,
    pub context: Option<String>,
    pub transcript_start_ms: Option<i64>,
    pub transcript_end_ms: Option<i64>,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NewInsight {
    pub meeting_id: String,
    pub insight_type: String,
    pub content: String,
    pub context: Option<String>,
    pub transcript_start_ms: Option<i64>,
    pub transcript_end_ms: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ActionItem {
    pub id: String,
    pub insight_id: String,
    pub assignee: Option<String>,
    pub due_date: Option<String>,
    pub status: String,
    pub linear_ticket_id: Option<String>,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NewActionItem {
    pub insight_id: String,
    pub assignee: Option<String>,
    pub due_date: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ExtractionRun {
    pub id: String,
    pub meeting_id: String,
    pub provider: String,
    pub model: String,
    pub status: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct InsightWithActionItem {
    pub id: String,
    pub meeting_id: String,
    #[serde(rename = "type")]
    pub insight_type: String,
    pub content: String,
    pub context: Option<String>,
    pub transcript_start_ms: Option<i64>,
    pub transcript_end_ms: Option<i64>,
    pub created_at: String,
    pub action_item_id: Option<String>,
    pub assignee: Option<String>,
    pub due_date: Option<String>,
    pub status: Option<String>,
    pub linear_ticket_id: Option<String>,
    pub action_item_updated_at: Option<String>,
    pub meeting_title: Option<String>,
    pub meeting_start_time: Option<String>,
    /// When it was cleared from the insights feed; `get_insight_feed` leaves these out.
    pub dismissed_at: Option<String>,
}

const INSIGHT_COLUMNS: &str =
    "i.id, i.meeting_id, i.type, i.content, i.context, i.transcript_start_ms, i.transcript_end_ms, i.created_at,
     a.id, a.assignee, a.due_date, a.status, a.linear_ticket_id, a.updated_at,
     m.title, m.start_time, i.dismissed_at";

fn insight_from_row(row: &rusqlite::Row) -> rusqlite::Result<InsightWithActionItem> {
    Ok(InsightWithActionItem {
        id: row.get(0)?,
        meeting_id: row.get(1)?,
        insight_type: row.get(2)?,
        content: row.get(3)?,
        context: row.get(4)?,
        transcript_start_ms: row.get(5)?,
        transcript_end_ms: row.get(6)?,
        created_at: row.get(7)?,
        action_item_id: row.get(8)?,
        assignee: row.get(9)?,
        due_date: row.get(10)?,
        status: row.get(11)?,
        linear_ticket_id: row.get(12)?,
        action_item_updated_at: row.get(13)?,
        meeting_title: row.get(14)?,
        meeting_start_time: row.get(15)?,
        dismissed_at: row.get(16)?,
    })
}

/// Joins each commitment to the latest moment that showed it done or slipped.
const LATEST_EVIDENCE: &str = "LEFT JOIN commitment_evidence e ON e.rowid = (
     SELECT rowid FROM commitment_evidence WHERE action_item_id = a.id
     ORDER BY created_at DESC, rowid DESC LIMIT 1)";

/// An action item someone owns, followed across the meetings after it.
#[derive(Debug, Clone, Serialize)]
pub struct Commitment {
    /// The action item's ID.
    pub id: String,
    pub owner: String,
    pub content: String,
    pub due_date: Option<String>,
    /// open, done, slipped, or dropped.
    pub status: String,
    /// The meeting it was made in, and when in it.
    pub meeting_id: String,
    pub meeting_title: String,
    pub meeting_start_time: String,
    pub transcript_start_ms: Option<i64>,
    /// Meetings recorded since it was made.
    pub meetings_since: i64,
    /// The latest later moment that showed it done or slipped.
    pub evidence: Option<CommitmentEvidence>,
}

/// A moment in a later meeting that showed a commitment done or slipped.
#[derive(Debug, Clone, Serialize)]
pub struct CommitmentEvidence {
    pub meeting_id: String,
    pub meeting_title: String,
    pub meeting_start_time: String,
    /// done or slipped.
    pub verdict: String,
    pub timestamp_ms: Option<i64>,
    pub quote: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ChatConversation {
    pub id: String,
    pub title: String,
    pub created_at: String,
    pub updated_at: String,
}

fn chat_conversation_from_row(row: &rusqlite::Row) -> rusqlite::Result<ChatConversation> {
    Ok(ChatConversation {
        id: row.get(0)?,
        title: row.get(1)?,
        created_at: row.get(2)?,
        updated_at: row.get(3)?,
    })
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ChatMessage {
    pub id: String,
    pub conversation_id: String,
    pub role: String,
    pub content: String,
    pub sources_json: Option<String>,
    /// What the reply sent to other tools, as `meeting_chat::ActionOutcome`s.
    pub actions_json: Option<String>,
    pub created_at: String,
}

/// One message of a meeting's Ask Nootle conversation.
#[derive(Debug, Clone, PartialEq)]
pub struct MeetingChatRow {
    pub role: String,
    pub content: String,
    /// The changes the reply made, as `meeting_chat::ActionOutcome`s.
    pub actions_json: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SpeakerAnalytics {
    pub id: String,
    pub meeting_id: String,
    pub speaker_label: String,
    pub talk_time_ms: i64,
    pub turn_count: i64,
    pub interruption_count: i64,
    pub avg_turn_length_ms: i64,
    pub longest_monologue_ms: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SentimentSegment {
    pub id: String,
    pub meeting_id: String,
    pub start_ms: i64,
    pub end_ms: i64,
    pub sentiment: String,
    pub score: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MeetingEngagement {
    pub id: String,
    pub meeting_id: String,
    pub engagement_level: String,
    pub participation_balance: f64,
    pub question_count: i64,
    pub back_and_forth_ratio: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ScratchNote {
    pub id: String,
    pub meeting_id: String,
    pub content: String,
    pub timestamp_ms: i64,
    pub created_at: String,
}

#[derive(
    Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, schemars::JsonSchema, clap::ValueEnum,
)]
#[serde(rename_all = "snake_case")]
pub enum AnnotationKind {
    /// A remark on a moment
    Comment,
    /// A stretch worth rereading; give an end
    Highlight,
    /// Something wrong or risky, e.g. a contradiction
    Flag,
}

impl AnnotationKind {
    fn as_str(self) -> &'static str {
        match self {
            Self::Comment => "comment",
            Self::Highlight => "highlight",
            Self::Flag => "flag",
        }
    }

    pub fn label(self) -> &'static str {
        match self {
            Self::Comment => "Comment",
            Self::Highlight => "Highlight",
            Self::Flag => "Flag",
        }
    }

    fn parse(s: &str) -> Self {
        match s {
            "highlight" => Self::Highlight,
            "flag" => Self::Flag,
            _ => Self::Comment,
        }
    }
}

/// A comment, highlight, or flag an agent pinned to a moment (or a range)
/// of a meeting through the MCP server or the CLI.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MeetingAnnotation {
    pub id: String,
    pub meeting_id: String,
    pub start_ms: i64,
    /// Set when it highlights a range rather than a moment.
    pub end_ms: Option<i64>,
    pub kind: AnnotationKind,
    /// Markdown.
    pub body: String,
    /// The MCP client's name, `cli`, or "You" for your own highlights.
    pub author: String,
    /// Made by the user in the app rather than by an agent.
    #[serde(default)]
    pub by_user: bool,
    pub created_at: String,
    pub resolved_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NewMeetingAnnotation {
    pub meeting_id: String,
    pub start_ms: i64,
    pub end_ms: Option<i64>,
    pub kind: AnnotationKind,
    pub body: String,
    pub author: String,
    pub by_user: bool,
}

/// A picture of something shared on screen during a meeting, with the text
/// read off it so the meeting can be searched and asked about.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Snapshot {
    pub id: String,
    pub meeting_id: String,
    pub image_path: String,
    pub text: String,
    /// Recorded time into the meeting when it was taken.
    pub offset_ms: i64,
    pub created_at: String,
    /// What was said while it was on screen, once a slide recap is made
    /// (see `slides`).
    #[serde(default)]
    pub recap: Option<String>,
}

/// Reads `id, meeting_id, image_path, text, offset_ms, created_at, recap`.
fn snapshot_from_row(row: &rusqlite::Row) -> rusqlite::Result<Snapshot> {
    Ok(Snapshot {
        id: row.get(0)?,
        meeting_id: row.get(1)?,
        image_path: row.get(2)?,
        text: row.get(3)?,
        offset_ms: row.get(4)?,
        created_at: row.get(5)?,
        recap: row.get(6)?,
    })
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Recipe {
    pub id: String,
    pub name: String,
    pub description: String,
    pub slash_command: String,
    pub prompt_template: String,
    pub output_format: String,
    pub is_builtin: bool,
    pub created_at: String,
    pub updated_at: String,
}

fn recipe_from_row(row: &rusqlite::Row) -> rusqlite::Result<Recipe> {
    Ok(Recipe {
        id: row.get(0)?,
        name: row.get(1)?,
        description: row.get(2)?,
        slash_command: row.get(3)?,
        prompt_template: row.get(4)?,
        output_format: row.get(5)?,
        is_builtin: row.get::<_, i32>(6)? != 0,
        created_at: row.get(7)?,
        updated_at: row.get(8)?,
    })
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NewRecipe {
    pub name: String,
    pub description: String,
    pub slash_command: String,
    pub prompt_template: String,
    pub output_format: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Integration {
    pub id: String,
    pub integration_type: String,
    pub name: String,
    pub credentials_json: String,
    pub created_at: String,
}

fn integration_from_row(row: &rusqlite::Row) -> rusqlite::Result<Integration> {
    Ok(Integration {
        id: row.get(0)?,
        integration_type: row.get(1)?,
        name: row.get(2)?,
        credentials_json: row.get(3)?,
        created_at: row.get(4)?,
    })
}

impl Integration {
    /// The integration without its credentials, safe to return to callers.
    pub fn redacted(mut self) -> Self {
        self.credentials_json = String::new();
        self
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Workflow {
    pub id: String,
    pub name: String,
    pub description: Option<String>,
    pub icon: Option<String>,
    pub integration_id: String,
    pub action_type: String,
    pub config_json: String,
    pub is_enabled: bool,
    pub created_at: String,
}

fn workflow_from_row(row: &rusqlite::Row) -> rusqlite::Result<Workflow> {
    Ok(Workflow {
        id: row.get(0)?,
        name: row.get(1)?,
        description: row.get(2)?,
        icon: row.get(3)?,
        integration_id: row.get(4)?,
        action_type: row.get(5)?,
        config_json: row.get(6)?,
        is_enabled: row.get::<_, i32>(7)? != 0,
        created_at: row.get(8)?,
    })
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WorkflowRun {
    pub id: String,
    pub meeting_id: String,
    pub workflow_id: String,
    pub status: String,
    pub result_json: Option<String>,
    pub error: Option<String>,
    pub started_at: String,
    pub completed_at: Option<String>,
    pub workflow_name: Option<String>,
    pub workflow_icon: Option<String>,
}

fn workflow_run_from_row(row: &rusqlite::Row) -> rusqlite::Result<WorkflowRun> {
    Ok(WorkflowRun {
        id: row.get(0)?,
        meeting_id: row.get(1)?,
        workflow_id: row.get(2)?,
        status: row.get(3)?,
        result_json: row.get(4)?,
        error: row.get(5)?,
        started_at: row.get(6)?,
        completed_at: row.get(7)?,
        workflow_name: row.get(8)?,
        workflow_icon: row.get(9)?,
    })
}

/// A meeting's public share link on nootle.ai (see `share.rs`).
#[derive(Debug, Clone, Serialize)]
pub struct MeetingShare {
    pub meeting_id: String,
    pub share_id: String,
    /// The link, with the decryption key in its #fragment.
    pub url: String,
    /// The note's AES-256 key, base64url.
    #[serde(skip_serializing)]
    pub key: String,
    /// Lets this Mac update or delete the shared note.
    #[serde(skip_serializing)]
    pub token: String,
    pub include_transcript: bool,
    /// Whether the AI connector lists this share (see `share.rs`).
    pub ai_access: bool,
    pub updated_at: String,
}

/// A shared meeting the AI connector lists, with the key that opens it.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ConnectorMeeting {
    pub id: String,
    pub key: String,
    pub title: String,
    pub date: String,
    /// Label names, so the connector can filter by them.
    #[serde(default)]
    pub labels: Vec<String>,
}

/// The AI connector's own copy of a meeting, uploaded while it shares every
/// meeting. `content_hash` is the SHA-256 of the Markdown last uploaded.
pub enum ChatActionsRow {
    Meeting(i64),
    Library(String),
}

/// A saved chat reply's actions, and the row they came from.
pub struct StoredChatActions {
    pub row: ChatActionsRow,
    pub actions_json: String,
}

#[derive(Debug, Clone, PartialEq)]
pub struct ConnectorShare {
    pub meeting_id: String,
    pub share_id: String,
    pub key: String,
    pub token: String,
    pub content_hash: String,
}

pub struct Database {
    conn: Mutex<Connection>,
    pub(crate) account: crate::account::Cache,
    keys: Box<dyn crate::vault::KeyStore>,
    vault: std::sync::OnceLock<crate::vault::Vault>,
    /// Writers of a credential hold it shared from deciding whether to seal
    /// until the row is written; turning protection on or off holds it alone,
    /// so no credential is written in plain text while everything is sealed.
    sealing: std::sync::RwLock<()>,
}

const PROTECT_KEYS_SETTING: &str = "protect_keys";

/// Every column that holds a credential: table, row id, value, and which rows.
const SECRET_COLUMNS: [(&str, &str, &str, &str); 10] = [
    ("api_keys", "provider", "key_value", "1"),
    // A share link's key opens the note and its token deletes it.
    ("meeting_shares", "meeting_id", "url", "1"),
    ("meeting_shares", "meeting_id", "key", "1"),
    ("meeting_shares", "meeting_id", "token", "1"),
    ("connector_shares", "meeting_id", "key", "1"),
    ("connector_shares", "meeting_id", "token", "1"),
    ("share_revocations", "share_id", "token", "1"),
    ("integrations", "id", "credentials_json", "1"),
    ("linear_settings", "key", "value", "key = 'api_key'"),
    (
        "app_settings",
        "key",
        "value",
        "key IN ('account_token', 'remote_control_token', 'ai_connector')",
    ),
];

fn is_secret_setting(key: &str) -> bool {
    matches!(
        key,
        "account_token" | "remote_control_token" | "ai_connector"
    )
}

impl Database {
    /// Register sqlite-vec as an auto-extension so every new connection loads it.
    fn ensure_vec_extension() {
        use std::sync::Once;
        static INIT: Once = Once::new();
        INIT.call_once(|| unsafe {
            sqlite3_auto_extension(Some(std::mem::transmute::<
                *const (),
                unsafe extern "C" fn(
                    *mut rusqlite::ffi::sqlite3,
                    *mut *mut i8,
                    *const rusqlite::ffi::sqlite3_api_routines,
                ) -> i32,
            >(sqlite3_vec_init as *const ())));
        });
    }

    fn lock_conn(&self) -> Result<MutexGuard<'_, Connection>> {
        self.conn
            .lock()
            .map_err(|e| NootleError::Other(format!("Database lock poisoned: {e}")))
    }

    fn query_vec<T>(
        &self,
        sql: &str,
        params: impl rusqlite::Params,
        map: impl FnMut(&rusqlite::Row) -> rusqlite::Result<T>,
    ) -> Result<Vec<T>> {
        query_vec(&*self.lock_conn()?, sql, params, map)
    }

    fn query_opt<T>(
        &self,
        sql: &str,
        params: impl rusqlite::Params,
        map: impl FnOnce(&rusqlite::Row) -> rusqlite::Result<T>,
    ) -> Result<Option<T>> {
        Ok(self.lock_conn()?.query_row(sql, params, map).optional()?)
    }

    fn exec(&self, sql: &str, params: impl rusqlite::Params) -> Result<()> {
        self.lock_conn()?.execute(sql, params)?;
        Ok(())
    }

    pub fn new(path: &str) -> Result<Self> {
        Self::ensure_vec_extension();
        Self::with_keys(Connection::open(path)?, crate::vault::system_keys())
    }

    fn with_keys(conn: Connection, keys: Box<dyn crate::vault::KeyStore>) -> Result<Self> {
        // WAL lets readers (the CLI, MCP server) run alongside the app's
        // writes, and NORMAL sync skips an fsync per commit, which matters
        // when live transcription inserts a segment every few seconds.
        conn.execute_batch(
            "PRAGMA journal_mode=WAL;
             PRAGMA synchronous=NORMAL;
             PRAGMA busy_timeout=5000;
             PRAGMA temp_store=MEMORY;
             PRAGMA cache_size=-16000;",
        )?;
        let db = Self {
            conn: Mutex::new(conn),
            account: Default::default(),
            keys,
            vault: Default::default(),
            sealing: Default::default(),
        };
        db.initialize()?;
        Ok(db)
    }

    pub fn new_in_memory() -> Result<Self> {
        Self::ensure_vec_extension();
        Self::with_keys(
            Connection::open_in_memory()?,
            Box::<crate::vault::MemoryKeys>::default(),
        )
    }

    // --- Key protection ---

    fn vault(&self) -> Result<&crate::vault::Vault> {
        if let Some(vault) = self.vault.get() {
            return Ok(vault);
        }
        let key = self.keys.load()?.ok_or_else(|| {
            NootleError::Other(
                "Nootle's Keychain entry is missing. Turn off Keychain protection in Settings, then enter your keys again."
                    .into(),
            )
        })?;
        Ok(self.vault.get_or_init(|| crate::vault::Vault::new(&key)))
    }

    pub fn keys_protected(&self) -> bool {
        self.get_bool_setting(PROTECT_KEYS_SETTING, false)
    }

    /// Hold across `seal` and the write that stores its result.
    fn sealing(&self) -> std::sync::RwLockReadGuard<'_, ()> {
        self.sealing.read().unwrap_or_else(|e| e.into_inner())
    }

    /// `value` as it should be stored. Takes the connection lock: call it before `lock_conn`.
    fn seal(&self, value: &str) -> Result<String> {
        if self.keys_protected() {
            self.vault()?.seal(value)
        } else {
            Ok(value.to_string())
        }
    }

    fn unseal(&self, stored: String) -> Result<String> {
        if crate::vault::is_sealed(&stored) {
            self.vault()?.open(&stored)
        } else {
            Ok(stored)
        }
    }

    fn unsealed(&self, mut integration: Integration) -> Result<Integration> {
        integration.credentials_json = self.unseal(integration.credentials_json)?;
        Ok(integration)
    }

    /// Seals every stored credential with a key kept in the Keychain, or puts
    /// them back as plain text. Turning it off always works: a credential
    /// whose key is gone can't be read by anyone, so it is cleared for the
    /// user to enter again.
    pub fn set_keys_protected(&self, on: bool) -> Result<()> {
        let _alone = self.sealing.write().unwrap_or_else(|e| e.into_inner());
        let vault = if on {
            if self.keys.load()?.is_none() {
                self.keys.save(&crate::vault::new_key())?;
            }
            let vault = self.vault()?;
            // Everything sealed from here on needs the Keychain to hand this key back.
            let stored = self.keys.load()?.map(|key| crate::vault::Vault::new(&key));
            let kept = stored.and_then(|stored| stored.open(&vault.seal("check").ok()?).ok());
            if kept.as_deref() != Some("check") {
                return Err(NootleError::Other(
                    "The Keychain didn't keep Nootle's key, so nothing was changed.".into(),
                ));
            }
            Some(vault)
        } else {
            self.vault().ok()
        };

        let conn = self.lock_conn()?;
        let tx = conn.unchecked_transaction()?;
        for (table, id, value, rows) in SECRET_COLUMNS {
            let stored: Vec<(String, String)> = query_vec(
                &tx,
                &format!("SELECT {id}, {value} FROM {table} WHERE {rows}"),
                [],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )?;
            for (row, current) in stored {
                let sealed = crate::vault::is_sealed(&current);
                let next = match (on, sealed, vault) {
                    (true, false, Some(vault)) => Some(vault.seal(&current)?),
                    (false, true, Some(vault)) => vault.open(&current).ok(),
                    (false, true, None) => None,
                    _ => continue,
                };
                match next {
                    Some(next) => tx.execute(
                        &format!("UPDATE {table} SET {value} = ?1 WHERE {id} = ?2"),
                        params![next, row],
                    )?,
                    None if table == "integrations" => tx.execute(
                        "UPDATE integrations SET credentials_json = '{}' WHERE id = ?1",
                        params![row],
                    )?,
                    None => tx.execute(
                        &format!("DELETE FROM {table} WHERE {id} = ?1"),
                        params![row],
                    )?,
                };
            }
        }
        if on {
            tx.execute(
                "INSERT OR REPLACE INTO app_settings (key, value) VALUES (?1, 'true')",
                params![PROTECT_KEYS_SETTING],
            )?;
        } else {
            tx.execute(
                "DELETE FROM app_settings WHERE key = ?1",
                params![PROTECT_KEYS_SETTING],
            )?;
        }
        tx.commit()?;
        Ok(())
    }

    fn initialize(&self) -> Result<()> {
        let conn = self.lock_conn()?;
        conn.execute_batch(
            "
            CREATE TABLE IF NOT EXISTS labels (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL UNIQUE,
                color TEXT NOT NULL DEFAULT '#6366f1',
                icon TEXT,
                created_at TEXT NOT NULL DEFAULT (datetime('now'))
            );

            CREATE TABLE IF NOT EXISTS meeting_labels (
                meeting_id TEXT NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
                label_id TEXT NOT NULL REFERENCES labels(id) ON DELETE CASCADE,
                PRIMARY KEY (meeting_id, label_id)
            );

            CREATE TABLE IF NOT EXISTS meetings (
                id TEXT PRIMARY KEY,
                title TEXT NOT NULL,
                start_time TEXT NOT NULL,
                end_time TEXT,
                audio_path TEXT,
                status TEXT NOT NULL DEFAULT 'recording',
                calendar_event_id TEXT,
                created_at TEXT NOT NULL DEFAULT (datetime('now')),
                updated_at TEXT NOT NULL DEFAULT (datetime('now'))
            );

            CREATE TABLE IF NOT EXISTS transcripts (
                id TEXT PRIMARY KEY,
                meeting_id TEXT NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
                speaker_label TEXT NOT NULL DEFAULT 'Speaker',
                text TEXT NOT NULL,
                start_ms INTEGER NOT NULL,
                end_ms INTEGER NOT NULL,
                confidence REAL NOT NULL DEFAULT 1.0
            );

            CREATE TABLE IF NOT EXISTS summaries (
                id TEXT PRIMARY KEY,
                meeting_id TEXT NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
                prompt_id TEXT,
                provider TEXT NOT NULL,
                model TEXT NOT NULL,
                content TEXT NOT NULL,
                created_at TEXT NOT NULL DEFAULT (datetime('now'))
            );

            CREATE TABLE IF NOT EXISTS linear_tickets (
                id TEXT PRIMARY KEY,
                summary_id TEXT NOT NULL REFERENCES summaries(id) ON DELETE CASCADE,
                meeting_id TEXT NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
                linear_issue_id TEXT NOT NULL,
                linear_issue_url TEXT NOT NULL,
                linear_identifier TEXT NOT NULL,
                title TEXT NOT NULL,
                team_id TEXT NOT NULL,
                project_id TEXT,
                created_at TEXT NOT NULL DEFAULT (datetime('now'))
            );

            CREATE TABLE IF NOT EXISTS api_keys (
                provider TEXT PRIMARY KEY,
                key_value TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS linear_settings (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS templates (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                sections TEXT NOT NULL DEFAULT '[]',
                auto_apply_rules TEXT NOT NULL DEFAULT '{}',
                created_at TEXT NOT NULL DEFAULT (datetime('now'))
            );

            CREATE VIRTUAL TABLE IF NOT EXISTS transcripts_fts USING fts5(
                text, content='transcripts', content_rowid='rowid'
            );

            CREATE VIRTUAL TABLE IF NOT EXISTS summaries_fts USING fts5(
                content, content='summaries', content_rowid='rowid'
            );

            CREATE TRIGGER IF NOT EXISTS transcripts_ai AFTER INSERT ON transcripts BEGIN
                INSERT INTO transcripts_fts(rowid, text) VALUES (new.rowid, new.text);
            END;
            CREATE TRIGGER IF NOT EXISTS transcripts_ad AFTER DELETE ON transcripts BEGIN
                INSERT INTO transcripts_fts(transcripts_fts, rowid, text) VALUES('delete', old.rowid, old.text);
            END;
            CREATE TRIGGER IF NOT EXISTS transcripts_au AFTER UPDATE OF text ON transcripts BEGIN
                INSERT INTO transcripts_fts(transcripts_fts, rowid, text) VALUES('delete', old.rowid, old.text);
                INSERT INTO transcripts_fts(rowid, text) VALUES (new.rowid, new.text);
            END;
            CREATE TRIGGER IF NOT EXISTS summaries_ai AFTER INSERT ON summaries BEGIN
                INSERT INTO summaries_fts(rowid, content) VALUES (new.rowid, new.content);
            END;
            CREATE TRIGGER IF NOT EXISTS summaries_ad AFTER DELETE ON summaries BEGIN
                INSERT INTO summaries_fts(summaries_fts, rowid, content) VALUES('delete', old.rowid, old.content);
            END;

            CREATE TABLE IF NOT EXISTS transcript_chunks (
                id TEXT PRIMARY KEY,
                meeting_id TEXT NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
                chunk_index INTEGER NOT NULL,
                text TEXT NOT NULL,
                start_ms INTEGER NOT NULL,
                end_ms INTEGER NOT NULL,
                speaker_labels TEXT NOT NULL DEFAULT '[]'
            );

            CREATE TABLE IF NOT EXISTS embedding_config (
                id TEXT PRIMARY KEY,
                model_name TEXT NOT NULL,
                dimensions INTEGER NOT NULL,
                created_at TEXT NOT NULL DEFAULT (datetime('now'))
            );

            -- Dimension (384) must match the embedding model output (all-MiniLM-L6-v2).
            -- Changing models requires recreating this table and re-embedding all chunks.
            CREATE VIRTUAL TABLE IF NOT EXISTS chunk_embeddings USING vec0(
                chunk_id TEXT PRIMARY KEY,
                embedding float[384]
            );

            CREATE TABLE IF NOT EXISTS insights (
                id TEXT PRIMARY KEY,
                meeting_id TEXT NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
                type TEXT NOT NULL,
                content TEXT NOT NULL,
                context TEXT,
                transcript_start_ms INTEGER,
                transcript_end_ms INTEGER,
                created_at TEXT NOT NULL DEFAULT (datetime('now'))
            );

            CREATE TABLE IF NOT EXISTS action_items (
                id TEXT PRIMARY KEY,
                insight_id TEXT NOT NULL UNIQUE REFERENCES insights(id) ON DELETE CASCADE,
                assignee TEXT,
                due_date TEXT,
                status TEXT NOT NULL DEFAULT 'open',
                linear_ticket_id TEXT,
                updated_at TEXT NOT NULL DEFAULT (datetime('now'))
            );

            CREATE TABLE IF NOT EXISTS extraction_runs (
                id TEXT PRIMARY KEY,
                meeting_id TEXT NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
                provider TEXT NOT NULL,
                model TEXT NOT NULL,
                status TEXT NOT NULL DEFAULT 'running',
                created_at TEXT NOT NULL DEFAULT (datetime('now'))
            );

            CREATE VIRTUAL TABLE IF NOT EXISTS insights_fts USING fts5(
                content, content='insights', content_rowid='rowid'
            );

            CREATE TRIGGER IF NOT EXISTS insights_ai AFTER INSERT ON insights BEGIN
                INSERT INTO insights_fts(rowid, content) VALUES (new.rowid, new.content);
            END;
            CREATE TRIGGER IF NOT EXISTS insights_ad AFTER DELETE ON insights BEGIN
                INSERT INTO insights_fts(insights_fts, rowid, content) VALUES('delete', old.rowid, old.content);
            END;

            CREATE TABLE IF NOT EXISTS insight_types (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                slug TEXT NOT NULL UNIQUE,
                description TEXT,
                extraction_prompt TEXT NOT NULL,
                icon TEXT DEFAULT 'lightbulb',
                has_action_fields INTEGER DEFAULT 0,
                is_builtin INTEGER DEFAULT 0,
                sort_order INTEGER DEFAULT 0,
                created_at TEXT NOT NULL DEFAULT (datetime('now'))
            );

            CREATE TABLE IF NOT EXISTS chat_conversations (
                id TEXT PRIMARY KEY,
                title TEXT NOT NULL DEFAULT 'New Conversation',
                created_at TEXT NOT NULL DEFAULT (datetime('now')),
                updated_at TEXT NOT NULL DEFAULT (datetime('now'))
            );

            CREATE TABLE IF NOT EXISTS chat_messages (
                id TEXT PRIMARY KEY,
                conversation_id TEXT NOT NULL REFERENCES chat_conversations(id) ON DELETE CASCADE,
                role TEXT NOT NULL,
                content TEXT NOT NULL,
                sources_json TEXT,
                created_at TEXT NOT NULL DEFAULT (datetime('now'))
            );

            CREATE TABLE IF NOT EXISTS app_settings (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS meeting_analytics (
                id TEXT PRIMARY KEY,
                meeting_id TEXT NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
                speaker_label TEXT NOT NULL,
                talk_time_ms INTEGER NOT NULL DEFAULT 0,
                turn_count INTEGER NOT NULL DEFAULT 0,
                interruption_count INTEGER NOT NULL DEFAULT 0,
                avg_turn_length_ms INTEGER NOT NULL DEFAULT 0,
                longest_monologue_ms INTEGER NOT NULL DEFAULT 0
            );

            CREATE TABLE IF NOT EXISTS sentiment_segments (
                id TEXT PRIMARY KEY,
                meeting_id TEXT NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
                start_ms INTEGER NOT NULL,
                end_ms INTEGER NOT NULL,
                sentiment TEXT NOT NULL,
                score REAL NOT NULL DEFAULT 0.0,
                created_at TEXT NOT NULL DEFAULT (datetime('now'))
            );

            CREATE TABLE IF NOT EXISTS meeting_engagement (
                id TEXT PRIMARY KEY,
                meeting_id TEXT NOT NULL UNIQUE REFERENCES meetings(id) ON DELETE CASCADE,
                engagement_level TEXT NOT NULL DEFAULT 'medium',
                participation_balance REAL NOT NULL DEFAULT 0.0,
                question_count INTEGER NOT NULL DEFAULT 0,
                back_and_forth_ratio REAL NOT NULL DEFAULT 0.0
            );

            CREATE TABLE IF NOT EXISTS scratch_notes (
                id TEXT PRIMARY KEY,
                meeting_id TEXT NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
                content TEXT NOT NULL,
                timestamp_ms INTEGER NOT NULL,
                created_at TEXT NOT NULL DEFAULT (datetime('now'))
            );

            CREATE TABLE IF NOT EXISTS snapshots (
                id TEXT PRIMARY KEY,
                meeting_id TEXT NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
                image_path TEXT NOT NULL,
                text TEXT NOT NULL DEFAULT '',
                offset_ms INTEGER NOT NULL,
                created_at TEXT NOT NULL DEFAULT (datetime('now'))
            );

            CREATE TABLE IF NOT EXISTS meeting_annotations (
                id TEXT PRIMARY KEY,
                meeting_id TEXT NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
                start_ms INTEGER NOT NULL,
                end_ms INTEGER,
                kind TEXT NOT NULL,
                body TEXT NOT NULL,
                author TEXT NOT NULL,
                created_at TEXT NOT NULL,
                resolved_at TEXT
            );

            CREATE TABLE IF NOT EXISTS recipes (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                description TEXT NOT NULL DEFAULT '',
                slash_command TEXT NOT NULL UNIQUE,
                prompt_template TEXT NOT NULL,
                output_format TEXT NOT NULL DEFAULT 'markdown',
                is_builtin INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL DEFAULT (datetime('now')),
                updated_at TEXT NOT NULL DEFAULT (datetime('now'))
            );

            CREATE TABLE IF NOT EXISTS integrations (
                id TEXT PRIMARY KEY,
                integration_type TEXT NOT NULL,
                name TEXT NOT NULL,
                credentials_json TEXT NOT NULL,
                created_at TEXT NOT NULL DEFAULT (datetime('now'))
            );

            CREATE TABLE IF NOT EXISTS workflows (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                description TEXT,
                icon TEXT,
                integration_id TEXT NOT NULL REFERENCES integrations(id) ON DELETE CASCADE,
                action_type TEXT NOT NULL,
                config_json TEXT NOT NULL DEFAULT '{}',
                is_enabled INTEGER NOT NULL DEFAULT 1,
                created_at TEXT NOT NULL DEFAULT (datetime('now'))
            );

            CREATE TABLE IF NOT EXISTS workflow_runs (
                id TEXT PRIMARY KEY,
                meeting_id TEXT NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
                workflow_id TEXT NOT NULL REFERENCES workflows(id) ON DELETE CASCADE,
                status TEXT NOT NULL DEFAULT 'pending',
                result_json TEXT,
                error TEXT,
                started_at TEXT NOT NULL DEFAULT (datetime('now')),
                completed_at TEXT
            );

            CREATE TABLE IF NOT EXISTS dictionary_entries (
                id TEXT PRIMARY KEY,
                term TEXT NOT NULL UNIQUE,
                misheard TEXT NOT NULL DEFAULT '[]',
                source TEXT NOT NULL DEFAULT 'manual',
                created_at TEXT NOT NULL DEFAULT (datetime('now'))
            );

            CREATE TABLE IF NOT EXISTS coach_tips (
                meeting_id TEXT PRIMARY KEY REFERENCES meetings(id) ON DELETE CASCADE,
                tip TEXT NOT NULL,
                created_at TEXT NOT NULL DEFAULT (datetime('now'))
            );

            ",
        )?;
        Self::seed_default_insight_types(&conn)?;
        Self::refresh_builtin_insight_prompts(&conn)?;

        // Migrations: add notes columns to meetings
        let _ = conn.execute("ALTER TABLE meetings ADD COLUMN raw_notes TEXT", []);
        let _ = conn.execute("ALTER TABLE meetings ADD COLUMN enriched_notes TEXT", []);

        // Migration: add description, prompt, is_builtin to templates (idempotent)
        Self::run_template_migrations(&conn)?;

        // Migration: add template_id to meetings (idempotent)
        let _ = conn.execute(
            "ALTER TABLE meetings ADD COLUMN template_id TEXT REFERENCES templates(id)",
            [],
        );

        // Commitment tracking: when a later meeting showed an open action
        // item slipping, and the moments that showed it done or slipped.
        let _ = conn.execute("ALTER TABLE action_items ADD COLUMN slipped_at TEXT", []);
        conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS commitment_evidence (
                 action_item_id TEXT NOT NULL REFERENCES action_items(id) ON DELETE CASCADE,
                 meeting_id TEXT NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
                 verdict TEXT NOT NULL,
                 timestamp_ms INTEGER,
                 quote TEXT,
                 created_at TEXT NOT NULL,
                 PRIMARY KEY (action_item_id, meeting_id)
             );
             CREATE INDEX IF NOT EXISTS idx_commitment_evidence_meeting
                 ON commitment_evidence(meeting_id);",
        )?;

        // Migration: slide recaps on snapshots (idempotent)
        let _ = conn.execute("ALTER TABLE snapshots ADD COLUMN recap TEXT", []);

        // Migration: tags+categories → labels
        let has_labels: bool = conn
            .prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='labels'")
            .and_then(|mut s| s.exists([]))
            .unwrap_or(false);

        if !has_labels {
            conn.execute_batch("
                -- Create labels table
                CREATE TABLE labels (
                    id TEXT PRIMARY KEY,
                    name TEXT NOT NULL UNIQUE,
                    color TEXT NOT NULL DEFAULT '#6366f1',
                    icon TEXT,
                    created_at TEXT NOT NULL DEFAULT (datetime('now'))
                );

                CREATE TABLE meeting_labels (
                    meeting_id TEXT NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
                    label_id TEXT NOT NULL REFERENCES labels(id) ON DELETE CASCADE,
                    PRIMARY KEY (meeting_id, label_id)
                );

                -- Migrate tags → labels
                INSERT OR IGNORE INTO labels (id, name, color, created_at)
                    SELECT id, name, color, created_at FROM tags;

                -- Migrate categories → labels (with icon)
                INSERT OR IGNORE INTO labels (id, name, color, icon, created_at)
                    SELECT id, name, color, icon, created_at FROM categories;

                -- Migrate meeting_tags → meeting_labels
                INSERT OR IGNORE INTO meeting_labels (meeting_id, label_id)
                    SELECT meeting_id, tag_id FROM meeting_tags;

                -- Migrate category_id assignments → meeting_labels
                INSERT OR IGNORE INTO meeting_labels (meeting_id, label_id)
                    SELECT id, category_id FROM meetings WHERE category_id IS NOT NULL;

                -- Recreate meetings without category_id
                CREATE TABLE meetings_new (
                    id TEXT PRIMARY KEY,
                    title TEXT NOT NULL,
                    start_time TEXT NOT NULL,
                    end_time TEXT,
                    audio_path TEXT,
                    status TEXT NOT NULL DEFAULT 'recording',
                    calendar_event_id TEXT,
                    raw_notes TEXT,
                    enriched_notes TEXT,
                    template_id TEXT,
                    created_at TEXT NOT NULL DEFAULT (datetime('now')),
                    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
                );
                INSERT INTO meetings_new SELECT id, title, start_time, end_time, audio_path, status, calendar_event_id, raw_notes, enriched_notes, template_id, created_at, updated_at FROM meetings;
                DROP TABLE meetings;
                ALTER TABLE meetings_new RENAME TO meetings;

                -- Recreate templates without category_id
                CREATE TABLE templates_new (
                    id TEXT PRIMARY KEY,
                    name TEXT NOT NULL,
                    description TEXT NOT NULL DEFAULT '',
                    sections TEXT NOT NULL DEFAULT '[]',
                    auto_apply_rules TEXT NOT NULL DEFAULT '{}',
                    prompt TEXT NOT NULL DEFAULT '',
                    is_builtin INTEGER NOT NULL DEFAULT 0,
                    is_favorite INTEGER NOT NULL DEFAULT 0,
                    is_auto_run INTEGER NOT NULL DEFAULT 0,
                    created_at TEXT NOT NULL DEFAULT (datetime('now'))
                );
                INSERT INTO templates_new SELECT id, name, description, sections, auto_apply_rules, prompt, is_builtin, is_favorite, is_auto_run, created_at FROM templates;
                DROP TABLE templates;
                ALTER TABLE templates_new RENAME TO templates;

                -- Drop old tables
                DROP TABLE IF EXISTS meeting_tags;
                DROP TABLE IF EXISTS tags;
                DROP TABLE IF EXISTS categories;
            ")?;
        }

        Self::seed_builtin_recipes(&conn)?;

        Ok(())
    }

    /// Replace extraction_prompt on built-in insight types if it still matches
    /// an older default. Custom user-edited prompts are left alone.
    fn refresh_builtin_insight_prompts(conn: &rusqlite::Connection) -> Result<()> {
        let updates: &[(&str, &str, &[&str])] = &[
            (
                "action_item",
                "Extract action items — anything someone said they'd do, follow up on, look into, or send. Phrasing is often casual ('I'll handle that', 'let's circle back', 'TODO: ...'). Capture the task even if no assignee or deadline is named. Include who's responsible (assignee) only if explicitly mentioned.",
                &["Extract action items — tasks that someone needs to do. Include who is responsible (assignee) and any deadline mentioned."],
            ),
            (
                "decision",
                "Extract decisions that were agreed upon during the meeting. Include both formal decisions ('we decided X') and de facto choices implied by what people committed to. Each decision should be a clear statement of what was settled.",
                &["Extract clear decisions that were agreed upon. Each decision should be a definitive statement of what was decided."],
            ),
            (
                "key_moment",
                "Extract key moments — important statements, revelations, surprises, disagreements, or turning points in the discussion that are worth remembering.",
                &["Extract key moments — important statements, revelations, or turning points in the discussion that are worth remembering."],
            ),
        ];
        for (slug, new_prompt, old_prompts) in updates {
            for old in *old_prompts {
                conn.execute(
                    "UPDATE insight_types SET extraction_prompt = ?1 WHERE slug = ?2 AND is_builtin = 1 AND extraction_prompt = ?3",
                    params![new_prompt, slug, old],
                )?;
            }
        }
        Ok(())
    }

    fn seed_default_insight_types(conn: &rusqlite::Connection) -> Result<()> {
        let count: i64 =
            conn.query_row("SELECT COUNT(*) FROM insight_types", [], |row| row.get(0))?;
        if count > 0 {
            return Ok(());
        }
        let now = chrono::Utc::now().to_rfc3339();
        let defaults = [
            ("decision", "Decision", "Decisions made during the meeting", "Extract decisions that were agreed upon during the meeting. Include both formal decisions ('we decided X') and de facto choices implied by what people committed to. Each decision should be a clear statement of what was settled.", "lightbulb", false, true, 0),
            ("action_item", "Action Item", "Tasks assigned to team members", "Extract action items — anything someone said they'd do, follow up on, look into, or send. Phrasing is often casual ('I'll handle that', 'let's circle back', 'TODO: ...'). Capture the task even if no assignee or deadline is named. Include who's responsible (assignee) only if explicitly mentioned.", "list-checks", true, true, 1),
            ("key_moment", "Key Moment", "Important moments worth remembering", "Extract key moments — important statements, revelations, surprises, disagreements, or turning points in the discussion that are worth remembering.", "star", false, true, 2),
        ];
        for (slug, name, desc, prompt, icon, has_action, is_builtin, sort) in defaults {
            let id = uuid::Uuid::new_v4().to_string();
            conn.execute(
                "INSERT INTO insight_types (id, name, slug, description, extraction_prompt, icon, has_action_fields, is_builtin, sort_order, created_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
                params![id, name, slug, desc, prompt, icon, has_action as i32, is_builtin as i32, sort, now],
            )?;
        }
        Ok(())
    }

    fn run_template_migrations(conn: &rusqlite::Connection) -> Result<()> {
        let mut stmt = conn.prepare("PRAGMA table_info(templates)")?;
        let existing_columns: std::collections::HashSet<String> = stmt
            .query_map([], |row| row.get::<_, String>(1))?
            .collect::<std::result::Result<_, _>>()?;

        let migrations: &[(&str, &str)] = &[
            (
                "description",
                "ALTER TABLE templates ADD COLUMN description TEXT NOT NULL DEFAULT ''",
            ),
            (
                "prompt",
                "ALTER TABLE templates ADD COLUMN prompt TEXT NOT NULL DEFAULT ''",
            ),
            (
                "is_builtin",
                "ALTER TABLE templates ADD COLUMN is_builtin INTEGER NOT NULL DEFAULT 0",
            ),
            (
                "is_favorite",
                "ALTER TABLE templates ADD COLUMN is_favorite INTEGER NOT NULL DEFAULT 0",
            ),
            (
                "is_auto_run",
                "ALTER TABLE templates ADD COLUMN is_auto_run INTEGER NOT NULL DEFAULT 0",
            ),
        ];

        for (column, sql) in migrations {
            if !existing_columns.contains(*column) {
                conn.execute(sql, [])?;
            }
        }

        // Migrate existing prompts into templates (one-time migration)
        let has_prompts_table: bool = conn
            .query_row(
                "SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name='prompts'",
                [],
                |row| row.get::<_, i64>(0),
            )
            .map(|c| c > 0)
            .unwrap_or(false);

        if has_prompts_table {
            let prompt_count: i64 = conn
                .query_row("SELECT COUNT(*) FROM prompts", [], |row| row.get(0))
                .unwrap_or(0);

            if prompt_count > 0 {
                let now = chrono::Utc::now().to_rfc3339();
                let mut prompt_stmt = conn
                    .prepare("SELECT id, name, content, is_favorite, is_auto_run FROM prompts")?;
                let prompts: Vec<(String, String, String, i32, i32)> = prompt_stmt
                    .query_map([], |row| {
                        Ok((
                            row.get(0)?,
                            row.get(1)?,
                            row.get(2)?,
                            row.get(3)?,
                            row.get(4)?,
                        ))
                    })?
                    .collect::<std::result::Result<Vec<_>, _>>()?;

                for (id, name, content, is_favorite, is_auto_run) in prompts {
                    // Skip if a template with this name already exists
                    let exists: bool = conn
                        .query_row(
                            "SELECT COUNT(*) FROM templates WHERE name = ?1",
                            params![name],
                            |row| row.get::<_, i64>(0),
                        )
                        .map(|c| c > 0)
                        .unwrap_or(false);
                    if exists {
                        continue;
                    }
                    conn.execute(
                        "INSERT INTO templates (id, name, description, sections, auto_apply_rules, prompt, is_builtin, is_favorite, is_auto_run, created_at)
                         VALUES (?1, ?2, '', '[]', '{}', ?3, 0, ?4, ?5, ?6)",
                        params![id, name, content, is_favorite, is_auto_run, now],
                    )?;
                }
            }
            conn.execute("DROP TABLE IF EXISTS prompts", [])?;
        }

        // Rebuild summaries if its stored schema still has the dangling FK
        // `prompt_id TEXT REFERENCES prompts(id)` — the prompts table was
        // dropped above but SQLite preserves the original CREATE TABLE
        // statement, so any insert hits "no such table: main.prompts".
        let summaries_sql: Option<String> = conn
            .query_row(
                "SELECT sql FROM sqlite_master WHERE type='table' AND name='summaries'",
                [],
                |row| row.get(0),
            )
            .ok();
        if summaries_sql
            .as_deref()
            .map(|s| s.contains("REFERENCES prompts"))
            .unwrap_or(false)
        {
            // Standard SQLite table rebuild: turn foreign_keys off, do the
            // swap inside a transaction, turn foreign_keys back on. PRAGMA
            // foreign_keys cannot run inside a transaction, so it stays
            // outside the BEGIN/COMMIT. The leading DROP recovers from any
            // pre-existing partial state from earlier failed attempts.
            conn.execute_batch("PRAGMA foreign_keys=OFF;")?;
            let rebuild_result = conn.execute_batch(
                "
                BEGIN;
                DROP TABLE IF EXISTS summaries_new;
                CREATE TABLE summaries_new (
                    id TEXT PRIMARY KEY,
                    meeting_id TEXT NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
                    prompt_id TEXT,
                    provider TEXT NOT NULL,
                    model TEXT NOT NULL,
                    content TEXT NOT NULL,
                    created_at TEXT NOT NULL DEFAULT (datetime('now'))
                );
                INSERT INTO summaries_new (id, meeting_id, prompt_id, provider, model, content, created_at)
                    SELECT id, meeting_id, prompt_id, provider, model, content, created_at
                    FROM summaries
                    WHERE meeting_id IN (SELECT id FROM meetings);
                DROP TABLE summaries;
                ALTER TABLE summaries_new RENAME TO summaries;
                CREATE TRIGGER IF NOT EXISTS summaries_ai AFTER INSERT ON summaries BEGIN
                    INSERT INTO summaries_fts(rowid, content) VALUES (new.rowid, new.content);
                END;
                CREATE TRIGGER IF NOT EXISTS summaries_ad AFTER DELETE ON summaries BEGIN
                    INSERT INTO summaries_fts(summaries_fts, rowid, content) VALUES('delete', old.rowid, old.content);
                END;
                COMMIT;
                ",
            );
            conn.execute_batch("PRAGMA foreign_keys=ON;")?;
            rebuild_result?;
        }

        // Nearly every per-meeting read filters on meeting_id; without these
        // each one scans every row of every meeting.
        conn.execute_batch(
            "
            CREATE INDEX IF NOT EXISTS idx_meetings_start_time ON meetings(start_time);
            CREATE INDEX IF NOT EXISTS idx_meeting_labels_label ON meeting_labels(label_id);
            CREATE INDEX IF NOT EXISTS idx_transcripts_meeting ON transcripts(meeting_id, start_ms);
            CREATE INDEX IF NOT EXISTS idx_summaries_meeting ON summaries(meeting_id, created_at);
            CREATE INDEX IF NOT EXISTS idx_linear_tickets_meeting ON linear_tickets(meeting_id);
            CREATE INDEX IF NOT EXISTS idx_transcript_chunks_meeting ON transcript_chunks(meeting_id);
            CREATE INDEX IF NOT EXISTS idx_insights_meeting ON insights(meeting_id);
            CREATE INDEX IF NOT EXISTS idx_extraction_runs_meeting ON extraction_runs(meeting_id);
            CREATE INDEX IF NOT EXISTS idx_chat_messages_conversation ON chat_messages(conversation_id, created_at);
            CREATE INDEX IF NOT EXISTS idx_meeting_analytics_meeting ON meeting_analytics(meeting_id);
            CREATE INDEX IF NOT EXISTS idx_sentiment_segments_meeting ON sentiment_segments(meeting_id, start_ms);
            CREATE INDEX IF NOT EXISTS idx_scratch_notes_meeting ON scratch_notes(meeting_id, timestamp_ms);
            CREATE INDEX IF NOT EXISTS idx_meeting_annotations_meeting ON meeting_annotations(meeting_id, start_ms);
            CREATE INDEX IF NOT EXISTS idx_workflow_runs_meeting ON workflow_runs(meeting_id, started_at);
            CREATE INDEX IF NOT EXISTS idx_workflow_runs_workflow ON workflow_runs(workflow_id);
            ",
        )?;

        Self::run_versioned_migrations(conn)?;
        // After the migrations, which give built-ins the slugs this keys on.
        Self::seed_builtin_templates(conn)?;

        Ok(())
    }

    /// One-time data migrations, each applied once and in order, tracked in
    /// `PRAGMA user_version`. Schema additions that are safe to repeat stay
    /// in `initialize`; anything that rewrites data belongs here so it can't
    /// run twice.
    fn run_versioned_migrations(conn: &Connection) -> Result<()> {
        const MIGRATIONS: &[&str] = &[
            // 1: the search index was built with a tokenizer that turned most
            // words into [UNK]: drop it so every meeting is re-embedded, and
            // add a keyword index over the chunks so Ask finds exact names,
            // numbers and jargon that embeddings blur together.
            "DELETE FROM chunk_embeddings;
             DELETE FROM transcript_chunks;
             CREATE VIRTUAL TABLE chunks_fts USING fts5(
                 text, content='transcript_chunks', content_rowid='rowid'
             );
             CREATE TRIGGER transcript_chunks_ai AFTER INSERT ON transcript_chunks BEGIN
                 INSERT INTO chunks_fts(rowid, text) VALUES (new.rowid, new.text);
             END;
             CREATE TRIGGER transcript_chunks_ad AFTER DELETE ON transcript_chunks BEGIN
                 INSERT INTO chunks_fts(chunks_fts, rowid, text) VALUES('delete', old.rowid, old.text);
             END;",
            // 2: speaker analytics counted every sentence as a turn. Drop
            // them; they're recomputed from the transcript when next viewed.
            "DELETE FROM meeting_analytics;
             DELETE FROM meeting_engagement;",
            // 3: remembered voices (opt-in), and each meeting's speaker
            // fingerprints so naming a speaker can teach Nootle their voice.
            "CREATE TABLE meeting_voices (
                 meeting_id TEXT NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
                 speaker_label TEXT NOT NULL,
                 embedding BLOB NOT NULL,
                 PRIMARY KEY (meeting_id, speaker_label)
             );
             CREATE TABLE voice_profiles (
                 id TEXT PRIMARY KEY,
                 name TEXT NOT NULL UNIQUE,
                 embedding BLOB NOT NULL,
                 samples INTEGER NOT NULL DEFAULT 1,
                 updated_at TEXT NOT NULL DEFAULT (datetime('now'))
             );",
            // 4: when you told a meeting's participants they were recorded.
            "CREATE TABLE meeting_consent (
                 meeting_id TEXT PRIMARY KEY REFERENCES meetings(id) ON DELETE CASCADE,
                 noted_at TEXT NOT NULL
             );",
            // 5: names read off the call window's video tiles, which name
            // the meeting's speakers and are offered when renaming one.
            "CREATE TABLE meeting_call_names (
                 meeting_id TEXT NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
                 name TEXT NOT NULL,
                 position INTEGER NOT NULL,
                 PRIMARY KEY (meeting_id, name)
             );
             -- Whether a meeting's fingerprint was folded into the remembered
             -- voice of its speaker's name, so renaming them can take it out.
             ALTER TABLE meeting_voices ADD COLUMN learned INTEGER NOT NULL DEFAULT 0;",
            // 6: the knowledge base (folders, files and web pages you point
            // Nootle at, searchable alongside meetings), and the calendar
            // event a meeting was recorded for, so its agenda and attendees
            // can ground notes and answers.
            "CREATE TABLE knowledge_sources (
                 id TEXT PRIMARY KEY,
                 kind TEXT NOT NULL,
                 location TEXT NOT NULL UNIQUE,
                 name TEXT NOT NULL,
                 tags TEXT NOT NULL DEFAULT '[]',
                 status TEXT NOT NULL DEFAULT 'pending',
                 error TEXT,
                 last_indexed_at TEXT,
                 created_at TEXT NOT NULL DEFAULT (datetime('now'))
             );
             CREATE TABLE knowledge_documents (
                 id TEXT PRIMARY KEY,
                 source_id TEXT NOT NULL REFERENCES knowledge_sources(id) ON DELETE CASCADE,
                 location TEXT NOT NULL,
                 title TEXT NOT NULL,
                 kind TEXT NOT NULL,
                 signature TEXT NOT NULL,
                 content_hash TEXT NOT NULL,
                 indexed_at TEXT NOT NULL,
                 UNIQUE (source_id, location)
             );
             CREATE TABLE knowledge_chunks (
                 id TEXT PRIMARY KEY,
                 document_id TEXT NOT NULL REFERENCES knowledge_documents(id) ON DELETE CASCADE,
                 chunk_index INTEGER NOT NULL,
                 locator TEXT,
                 text TEXT NOT NULL
             );
             CREATE INDEX idx_knowledge_chunks_document ON knowledge_chunks(document_id);
             CREATE VIRTUAL TABLE knowledge_embeddings USING vec0(
                 chunk_id TEXT PRIMARY KEY,
                 embedding float[384]
             );
             CREATE VIRTUAL TABLE knowledge_fts USING fts5(
                 text, content='knowledge_chunks', content_rowid='rowid'
             );
             CREATE TRIGGER knowledge_chunks_ai AFTER INSERT ON knowledge_chunks BEGIN
                 INSERT INTO knowledge_fts(rowid, text) VALUES (new.rowid, new.text);
             END;
             CREATE TRIGGER knowledge_chunks_ad AFTER DELETE ON knowledge_chunks BEGIN
                 INSERT INTO knowledge_fts(knowledge_fts, rowid, text) VALUES('delete', old.rowid, old.text);
             END;
             CREATE TABLE meeting_calendar_context (
                 meeting_id TEXT PRIMARY KEY REFERENCES meetings(id) ON DELETE CASCADE,
                 title TEXT NOT NULL,
                 attendees TEXT NOT NULL DEFAULT '[]',
                 agenda TEXT
             );",
            // 7: public share links on nootle.ai, with the key and token
            // needed to update or revoke each one later.
            "CREATE TABLE meeting_shares (
                 meeting_id TEXT PRIMARY KEY REFERENCES meetings(id) ON DELETE CASCADE,
                 share_id TEXT NOT NULL,
                 url TEXT NOT NULL,
                 key TEXT NOT NULL,
                 token TEXT NOT NULL,
                 include_transcript INTEGER NOT NULL DEFAULT 0,
                 updated_at TEXT NOT NULL
             );",
            // 8: which shares the AI connector may list.
            "ALTER TABLE meeting_shares ADD COLUMN ai_access INTEGER NOT NULL DEFAULT 0;",
            // 9: annotations the user made in the app, apart from agents'.
            "ALTER TABLE meeting_annotations ADD COLUMN by_user INTEGER NOT NULL DEFAULT 0;",
            // 10: meetings translated into other languages, one row per
            // language, the translation as JSON (see `translation`).
            "CREATE TABLE meeting_translations (
                 meeting_id TEXT NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
                 language TEXT NOT NULL,
                 data TEXT NOT NULL,
                 PRIMARY KEY (meeting_id, language)
             );",
            // 11: a stable key for each built-in template, so renaming one
            // doesn't hide it from what looks it up, or make seeding add it
            // again. Existing built-ins are matched by their original name or
            // prompt.
            "ALTER TABLE templates ADD COLUMN slug TEXT;
             UPDATE templates SET slug = CASE
                 WHEN name = 'General' OR prompt LIKE 'Summarize this meeting transcript.%' THEN 'general'
                 WHEN name = '1-on-1' OR prompt LIKE 'Summarize this 1-on-1 meeting.%' THEN 'one-on-one'
                 WHEN name = 'Daily Standup' OR prompt LIKE 'Summarize this standup.%' THEN 'standup'
                 WHEN name = 'Sprint Retro' OR prompt LIKE 'Summarize this retrospective.%' THEN 'retro'
                 WHEN name = 'Customer Call' OR prompt LIKE 'Summarize this customer call.%' THEN 'customer-call'
                 WHEN name = 'User Interview' OR prompt LIKE 'Summarize this user interview.%' THEN 'user-interview'
                 WHEN name = 'Brainstorm' OR prompt LIKE 'Summarize this brainstorm session.%' THEN 'brainstorm'
                 WHEN name = 'All-Hands' OR prompt LIKE 'Summarize this all-hands meeting.%' THEN 'all-hands'
             END
             WHERE is_builtin = 1;
             CREATE UNIQUE INDEX idx_templates_slug ON templates(slug) WHERE slug IS NOT NULL;",
            // 12: who the call window showed talking, and when, which names
            // the meeting's voices after it ends.
            "CREATE TABLE meeting_call_speakers (
                 meeting_id TEXT NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
                 offset_ms INTEGER NOT NULL,
                 name TEXT NOT NULL,
                 outlined INTEGER NOT NULL
             );
             CREATE INDEX idx_call_speakers_meeting ON meeting_call_speakers(meeting_id, offset_ms);",
            // 13: insights cleared from the insights feed. The meeting keeps them.
            "ALTER TABLE insights ADD COLUMN dismissed_at TEXT;",
            // 14: what an Ask reply sent to other tools, such as Linear.
            "ALTER TABLE chat_messages ADD COLUMN actions_json TEXT;",
            // 15: the AI connector's own copy of each meeting while it shares
            // every meeting, apart from public share links. A row outlives its
            // meeting until the copy is revoked from nootle.ai.
            "CREATE TABLE connector_shares (
                 meeting_id TEXT PRIMARY KEY,
                 share_id TEXT NOT NULL,
                 key TEXT NOT NULL,
                 token TEXT NOT NULL,
                 content_hash TEXT NOT NULL
             );",
            // 16: speakers renamed while their meeting is still being
            // transcribed, so lines that arrive later get the new name.
            "CREATE TABLE speaker_renames (
                 meeting_id TEXT NOT NULL,
                 from_label TEXT NOT NULL,
                 to_label TEXT NOT NULL,
                 PRIMARY KEY (meeting_id, from_label)
             );",
            // 17: people removed from Nootle. Their transcripts keep the name,
            // but people lists leave them out until they're named again.
            "CREATE TABLE removed_people (
                 name TEXT PRIMARY KEY COLLATE NOCASE,
                 removed_at TEXT NOT NULL
             );",
            // 18: each meeting's Ask Nootle conversation, so it's there when
            // the meeting is opened again.
            "CREATE TABLE meeting_chat_messages (
                 id INTEGER PRIMARY KEY AUTOINCREMENT,
                 meeting_id TEXT NOT NULL,
                 role TEXT NOT NULL,
                 content TEXT NOT NULL,
                 actions_json TEXT,
                 created_at TEXT NOT NULL
             );
             CREATE INDEX idx_meeting_chat_meeting ON meeting_chat_messages(meeting_id, id);",
            // 19: share links of deleted meetings that nootle.ai hasn't been
            // told to delete yet, kept until it has.
            "CREATE TABLE share_revocations (
                 share_id TEXT PRIMARY KEY,
                 token TEXT NOT NULL
             );",
        ];

        let current: usize =
            conn.query_row("PRAGMA user_version", [], |r| r.get::<_, i64>(0))? as usize;
        for (i, sql) in MIGRATIONS.iter().enumerate().skip(current) {
            let version = i + 1;
            conn.execute_batch("BEGIN")?;
            let result = conn.execute_batch(&format!("{sql}\nPRAGMA user_version = {version};"));
            match result {
                Ok(()) => conn.execute_batch("COMMIT")?,
                Err(e) => {
                    let _ = conn.execute_batch("ROLLBACK");
                    return Err(e.into());
                }
            }
            tracing::info!("Applied database migration {version}");
        }
        Ok(())
    }

    /// Adds each built-in template the library doesn't have yet, by slug, so
    /// built-ins added in later versions reach existing libraries too.
    fn seed_builtin_templates(conn: &rusqlite::Connection) -> Result<()> {
        let now = chrono::Utc::now().to_rfc3339();
        let builtins: Vec<(&str, &str, &str, &str, &str)> = vec![
            (
                "general",
                "General",
                "Default for any meeting",
                "Summarize this meeting transcript. Include key discussion points, decisions made, and action items.",
                r#"["Summary","Key Discussion Points","Decisions","Action Items"]"#,
            ),
            (
                "one-on-one",
                "1-on-1",
                "Manager/report check-ins",
                "Summarize this 1-on-1 meeting. Structure as: Updates, Feedback, Blockers, Action Items.",
                r#"["Updates","Feedback","Blockers","Action Items"]"#,
            ),
            (
                "standup",
                "Daily Standup",
                "Quick team sync",
                "Summarize this standup. For each speaker list: What they did, what they'll do, blockers.",
                r#"["Yesterday","Today","Blockers"]"#,
            ),
            (
                "retro",
                "Sprint Retro",
                "What went well/poorly",
                "Summarize this retrospective. Organize into: What Went Well, What Didn't, Action Items for Improvement.",
                r#"["What Went Well","What Didn't Go Well","Action Items for Improvement"]"#,
            ),
            (
                "customer-call",
                "Customer Call",
                "External stakeholder meeting",
                "Summarize this customer call. Include: Customer requests, commitments made, follow-ups needed, sentiment.",
                r#"["Customer Requests","Commitments Made","Follow-ups","Sentiment"]"#,
            ),
            (
                "user-interview",
                "User Interview",
                "UX research session",
                "Summarize this user interview. Capture: Key quotes, pain points, feature requests, surprising insights.",
                r#"["Key Quotes","Pain Points","Feature Requests","Surprising Insights"]"#,
            ),
            (
                "brainstorm",
                "Brainstorm",
                "Ideation session",
                "Summarize this brainstorm session. List: Ideas proposed, ideas with most support, next steps to evaluate.",
                r#"["Ideas Proposed","Ideas with Most Support","Next Steps"]"#,
            ),
            (
                "all-hands",
                "All-Hands",
                "Company-wide meeting",
                "Summarize this all-hands meeting. Cover: Announcements, Q&A highlights, key decisions, action items.",
                r#"["Announcements","Q&A Highlights","Key Decisions","Action Items"]"#,
            ),
            (
                "follow-up-email",
                "Follow-up Email",
                "Email to send attendees",
                "Write a follow-up email to the people in this meeting, ready to send from the user. Start with a line \"Subject: ...\", then a blank line and the body. Open with a one-line thank-you, recap what was decided, list next steps with owners and due dates, and close with any open questions. Keep it under 200 words, warm and plain, in the first person. Write only the email.",
                r#"["Subject","Recap","Next Steps","Open Questions"]"#,
            ),
            (
                "project-update",
                "Project Update",
                "Status for stakeholders",
                "Write a short project status update from this meeting for stakeholders who weren't in it. Start with the overall status (On track, At risk, or Off track) and one line on why, then cover progress, decisions, risks and blockers, and next steps with owners. Use short bullets and skip anything the meeting didn't cover.",
                r#"["Status","Progress","Decisions","Risks & Blockers","Next Steps"]"#,
            ),
            (
                "meeting-minutes",
                "Meeting Minutes",
                "Formal record of the meeting",
                "Write formal minutes of this meeting: who attended (if known), each topic discussed in order with a neutral one- or two-sentence record of the discussion, decisions made, action items with owners and due dates, and items deferred to a later meeting. Be factual and neutral, with no opinions.",
                r#"["Attendees","Discussion","Decisions","Action Items","Deferred"]"#,
            ),
            (
                "sales-call",
                "Sales Call",
                "Discovery notes for the CRM",
                "Summarize this sales call as notes for a CRM. Cover the customer's situation and pain points, budget, decision makers and buying process, timeline, objections and how they were handled, competitors mentioned, and the agreed next steps with dates. Write \"Not covered\" for anything the call didn't discuss.",
                r#"["Situation & Pain Points","Budget","Decision Process","Timeline","Objections","Competitors","Next Steps"]"#,
            ),
        ];

        for (slug, name, description, prompt, sections) in builtins {
            let id = uuid::Uuid::new_v4().to_string();
            conn.execute(
                "INSERT INTO templates (id, slug, name, description, sections, auto_apply_rules, prompt, is_builtin, created_at)
                 SELECT ?1, ?2, ?3, ?4, ?5, '{}', ?6, 1, ?7
                 WHERE NOT EXISTS (SELECT 1 FROM templates WHERE slug = ?2)",
                params![id, slug, name, description, sections, prompt, now],
            )?;
        }
        Ok(())
    }

    pub fn list_tables(&self) -> Result<Vec<String>> {
        self.query_vec(
            "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '%_fts%' AND name NOT LIKE '%_content%' AND name NOT LIKE '%_docsize%' AND name NOT LIKE '%_data%' AND name NOT LIKE '%_idx%' AND name NOT LIKE '%_config%'",
            [],
            |row| row.get::<_,
            String>(0),
        )
    }

    pub fn create_meeting(&self, new: NewMeeting) -> Result<Meeting> {
        let conn = self.lock_conn()?;
        let id = uuid::Uuid::new_v4().to_string();
        let now = chrono::Utc::now().to_rfc3339();
        let status = "recording";

        conn.execute(
            "INSERT INTO meetings (id, title, start_time, status, calendar_event_id, template_id, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
            params![id, new.title, now, status, new.calendar_event_id, new.template_id, now, now],
        )?;

        Ok(Meeting {
            id,
            title: new.title,
            start_time: now.clone(),
            end_time: None,
            audio_path: None,
            status: status.to_string(),
            calendar_event_id: new.calendar_event_id,
            raw_notes: None,
            enriched_notes: None,
            template_id: new.template_id,
            created_at: now.clone(),
            updated_at: now,
        })
    }

    pub fn get_meeting(&self, id: &str) -> Result<Meeting> {
        self.query_opt(
            "SELECT id, title, start_time, end_time, audio_path, status, calendar_event_id, raw_notes, enriched_notes, template_id, created_at, updated_at
             FROM meetings WHERE id = ?1",
            params![id],
            meeting_from_row,
        )
        .or_not_found(|| format!("Meeting not found: {}", id))
    }

    /// Every meeting's id and audio file, archived ones included.
    pub fn meeting_audio_paths(&self) -> Result<Vec<(String, Option<String>)>> {
        let conn = self.lock_conn()?;
        query_vec(&conn, "SELECT id, audio_path FROM meetings", [], |row| {
            Ok((row.get(0)?, row.get(1)?))
        })
    }

    pub fn has_meetings(&self) -> Result<bool> {
        let conn = self.lock_conn()?;
        Ok(
            conn.query_row("SELECT EXISTS (SELECT 1 FROM meetings)", [], |row| {
                row.get(0)
            })?,
        )
    }

    /// Meetings newest first, optionally only those whose title or transcript
    /// contains `search`, narrowed by `labels`.
    pub fn list_meetings(
        &self,
        search: Option<&str>,
        include_archived: bool,
        labels: &LabelFilter,
    ) -> Result<Vec<Meeting>> {
        let conn = self.lock_conn()?;

        let mut sql = String::from(
            "SELECT id, title, start_time, end_time, audio_path, status, calendar_event_id, raw_notes, enriched_notes, template_id, created_at, updated_at
             FROM meetings"
        );
        let mut conditions: Vec<String> = Vec::new();
        let mut param_values: Vec<Box<dyn rusqlite::types::ToSql>> = Vec::new();

        if !include_archived {
            conditions.push("status != 'archived'".to_string());
        }

        if let Some(query) = search {
            // Titles match anywhere; transcripts go through the FTS index as
            // a quoted phrase with a prefix wildcard, so search-as-you-type
            // finds "pric" in "pricing" without scanning every segment.
            let n = param_values.len() + 1;
            conditions.push(format!(
                "(title LIKE ?{n} ESCAPE '\\' OR id IN (
                    SELECT t.meeting_id FROM transcripts_fts f
                    JOIN transcripts t ON t.rowid = f.rowid
                    WHERE transcripts_fts MATCH ?{}))",
                n + 1
            ));
            let escaped = query
                .replace('\\', "\\\\")
                .replace('%', "\\%")
                .replace('_', "\\_");
            param_values.push(Box::new(format!("%{}%", escaped)));
            param_values.push(Box::new(format!("\"{}\"*", query.replace('"', "\"\""))));
        }

        conditions.extend(labels.conditions("id", &mut param_values));

        if !conditions.is_empty() {
            sql.push_str(" WHERE ");
            sql.push_str(&conditions.join(" AND "));
        }

        sql.push_str(" ORDER BY start_time DESC");

        let param_refs: Vec<&dyn rusqlite::types::ToSql> =
            param_values.iter().map(|p| p.as_ref()).collect();
        query_vec(&conn, &sql, param_refs.as_slice(), meeting_from_row)
    }

    pub fn update_meeting_status(&self, id: &str, status: &str) -> Result<()> {
        const VALID_STATUSES: &[&str] = &["recording", "transcribing", "summarized", "archived"];
        if !VALID_STATUSES.contains(&status) {
            return Err(NootleError::Other(format!(
                "Invalid meeting status: {}",
                status
            )));
        }
        let conn = self.lock_conn()?;
        let now = chrono::Utc::now().to_rfc3339();

        conn.execute(
            "UPDATE meetings SET status = ?1, updated_at = ?2 WHERE id = ?3",
            params![status, now, id],
        )?;

        Ok(())
    }

    pub fn update_meeting_title(&self, id: &str, title: &str) -> Result<()> {
        let conn = self.lock_conn()?;
        let now = chrono::Utc::now().to_rfc3339();

        conn.execute(
            "UPDATE meetings SET title = ?1, updated_at = ?2 WHERE id = ?3",
            params![title, now, id],
        )?;

        Ok(())
    }

    /// Sets (or clears, with `None`) the summary template this meeting should be
    /// summarized with once transcription finishes.
    pub fn update_meeting_template(&self, id: &str, template_id: Option<&str>) -> Result<()> {
        let conn = self.lock_conn()?;
        let now = chrono::Utc::now().to_rfc3339();

        conn.execute(
            "UPDATE meetings SET template_id = ?1, updated_at = ?2 WHERE id = ?3",
            params![template_id, now, id],
        )?;

        Ok(())
    }

    pub fn update_meeting_notes(&self, id: &str, raw_notes: &str) -> Result<()> {
        let now = chrono::Utc::now().to_rfc3339();
        self.exec(
            "UPDATE meetings SET raw_notes = ?1, updated_at = ?2 WHERE id = ?3",
            params![raw_notes, now, id],
        )
    }

    pub fn update_meeting_enriched_notes(&self, id: &str, enriched_notes: &str) -> Result<()> {
        let now = chrono::Utc::now().to_rfc3339();
        self.exec(
            "UPDATE meetings SET enriched_notes = ?1, updated_at = ?2 WHERE id = ?3",
            params![enriched_notes, now, id],
        )
    }

    pub fn finalize_meeting(
        &self,
        id: &str,
        end_time: &str,
        audio_path: Option<&str>,
        status: &str,
    ) -> Result<()> {
        let conn = self.lock_conn()?;
        let now = chrono::Utc::now().to_rfc3339();

        conn.execute(
            "UPDATE meetings SET end_time = ?1, audio_path = ?2, status = ?3, updated_at = ?4 WHERE id = ?5",
            params![end_time, audio_path, status, now, id],
        )?;

        Ok(())
    }

    /// Meetings a previous run left recording or transcribing: the app quit
    /// or crashed before their pipeline finished.
    pub fn interrupted_meetings(&self) -> Result<Vec<Meeting>> {
        let ids: Vec<String> = self.query_vec(
            "SELECT id FROM meetings WHERE status IN ('recording', 'transcribing') ORDER BY start_time",
            [],
            |row| row.get(0),
        )?;
        ids.iter().map(|id| self.get_meeting(id)).collect()
    }

    pub fn delete_meeting(&self, id: &str) -> Result<()> {
        let conn = self.lock_conn()?;

        // The token is the only way to take the link down, so it outlives
        // the row until nootle.ai confirms. First, as deleting the meeting can cascade.
        conn.execute(
            "INSERT OR IGNORE INTO share_revocations (share_id, token)
             SELECT share_id, token FROM meeting_shares WHERE meeting_id = ?1",
            params![id],
        )?;
        conn.execute("DELETE FROM meetings WHERE id = ?1", params![id])?;
        conn.execute(
            "DELETE FROM meeting_calendar_context WHERE meeting_id = ?1",
            params![id],
        )?;
        conn.execute(
            "DELETE FROM meeting_shares WHERE meeting_id = ?1",
            params![id],
        )?;
        conn.execute(
            "DELETE FROM meeting_translations WHERE meeting_id = ?1",
            params![id],
        )?;
        conn.execute(
            "DELETE FROM meeting_call_names WHERE meeting_id = ?1",
            params![id],
        )?;
        conn.execute(
            "DELETE FROM meeting_call_speakers WHERE meeting_id = ?1",
            params![id],
        )?;
        conn.execute(
            "DELETE FROM speaker_renames WHERE meeting_id = ?1",
            params![id],
        )?;
        conn.execute(
            "DELETE FROM meeting_chat_messages WHERE meeting_id = ?1",
            params![id],
        )?;

        Ok(())
    }

    // --- Translations ---

    /// Saves a meeting's translation, replacing any earlier one into the same language.
    pub fn save_meeting_translation(
        &self,
        meeting_id: &str,
        translation: &crate::translation::MeetingTranslation,
    ) -> Result<()> {
        let data =
            serde_json::to_string(translation).map_err(|e| NootleError::Other(e.to_string()))?;
        self.lock_conn()?.execute(
            "INSERT OR REPLACE INTO meeting_translations (meeting_id, language, data) VALUES (?1, ?2, ?3)",
            params![meeting_id, translation.language, data],
        )?;
        Ok(())
    }

    /// Every translation of a meeting, by language.
    pub fn list_meeting_translations(
        &self,
        meeting_id: &str,
    ) -> Result<Vec<crate::translation::MeetingTranslation>> {
        let rows = self.query_vec(
            "SELECT data FROM meeting_translations WHERE meeting_id = ?1 ORDER BY language",
            params![meeting_id],
            |row| row.get::<_, String>(0),
        )?;
        // A row that no longer parses is skipped rather than failing the meeting.
        Ok(rows
            .iter()
            .filter_map(|data| serde_json::from_str(data).ok())
            .collect())
    }

    // --- Share links ---

    pub fn get_meeting_share(&self, meeting_id: &str) -> Result<Option<MeetingShare>> {
        self.query_opt_share(meeting_id)?
            .map(|share| self.unsealed_share(share))
            .transpose()
    }

    fn unsealed_share(&self, share: MeetingShare) -> Result<MeetingShare> {
        Ok(MeetingShare {
            url: self.unseal(share.url)?,
            key: self.unseal(share.key)?,
            token: self.unseal(share.token)?,
            ..share
        })
    }

    fn query_opt_share(&self, meeting_id: &str) -> Result<Option<MeetingShare>> {
        self.query_opt(
            "SELECT meeting_id, share_id, url, key, token, include_transcript, ai_access, updated_at
             FROM meeting_shares WHERE meeting_id = ?1",
            params![meeting_id],
            |row| {
                Ok(MeetingShare {
                    meeting_id: row.get(0)?,
                    share_id: row.get(1)?,
                    url: row.get(2)?,
                    key: row.get(3)?,
                    token: row.get(4)?,
                    include_transcript: row.get(5)?,
                    ai_access: row.get(6)?,
                    updated_at: row.get(7)?,
                })
            },
        )
    }

    /// Stores `share`, stamping it with the current time.
    pub fn save_meeting_share(&self, share: MeetingShare) -> Result<MeetingShare> {
        let share = MeetingShare {
            updated_at: chrono::Utc::now().to_rfc3339(),
            ..share
        };
        let _sealing = self.sealing();
        let (url, key, token) = (
            self.seal(&share.url)?,
            self.seal(&share.key)?,
            self.seal(&share.token)?,
        );
        let mut conn = self.lock_conn()?;
        let tx = conn.transaction()?;
        let exists: bool = tx.query_row(
            "SELECT EXISTS(SELECT 1 FROM meetings WHERE id = ?1)",
            params![share.meeting_id],
            |r| r.get(0),
        )?;
        if !exists {
            // Deleted while the upload ran: queue the new link to be taken
            // down, since no meeting row will keep its token.
            tx.execute(
                "INSERT OR IGNORE INTO share_revocations (share_id, token) VALUES (?1, ?2)",
                params![share.share_id, token],
            )?;
            tx.commit()?;
            return Err(NootleError::Other(
                "The meeting was deleted while it was being shared".into(),
            ));
        }
        tx.execute(
            "INSERT OR REPLACE INTO meeting_shares
                 (meeting_id, share_id, url, key, token, include_transcript, ai_access, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
            params![
                share.meeting_id,
                share.share_id,
                url,
                key,
                token,
                share.include_transcript,
                share.ai_access,
                share.updated_at
            ],
        )?;
        tx.commit()?;
        Ok(share)
    }

    /// The shares the AI connector lists, newest meeting first: its own copy
    /// of every meeting when `all_meetings`, else the shares ticked for it.
    pub fn list_connector_meetings(&self, all_meetings: bool) -> Result<Vec<ConnectorMeeting>> {
        let (table, condition) = if all_meetings {
            ("connector_shares", "")
        } else {
            ("meeting_shares", "WHERE s.ai_access = 1")
        };
        self.query_vec(
            &format!(
                "SELECT s.share_id, s.key, m.title, m.start_time,
                    (SELECT json_group_array(name) FROM (
                        SELECT l.name FROM meeting_labels ml JOIN labels l ON l.id = ml.label_id
                        WHERE ml.meeting_id = m.id ORDER BY l.name))
                 FROM {table} s JOIN meetings m ON m.id = s.meeting_id
                 {condition} ORDER BY m.start_time DESC"
            ),
            [],
            |row| {
                Ok(ConnectorMeeting {
                    id: row.get(0)?,
                    key: row.get(1)?,
                    title: row.get(2)?,
                    date: row.get(3)?,
                    labels: parse_tags(&row.get::<_, String>(4)?),
                })
            },
        )?
        .into_iter()
        .map(|m| {
            Ok(ConnectorMeeting {
                key: self.unseal(m.key)?,
                ..m
            })
        })
        .collect()
    }

    /// Meetings that are no longer recording or transcribing.
    pub fn list_finished_meeting_ids(&self) -> Result<Vec<String>> {
        self.query_vec(
            "SELECT id FROM meetings WHERE status NOT IN ('recording', 'transcribing')",
            [],
            |row| row.get(0),
        )
    }

    fn connector_share_row(row: &rusqlite::Row) -> rusqlite::Result<ConnectorShare> {
        Ok(ConnectorShare {
            meeting_id: row.get(0)?,
            share_id: row.get(1)?,
            key: row.get(2)?,
            token: row.get(3)?,
            content_hash: row.get(4)?,
        })
    }

    fn unsealed_connector_share(&self, share: ConnectorShare) -> Result<ConnectorShare> {
        Ok(ConnectorShare {
            key: self.unseal(share.key)?,
            token: self.unseal(share.token)?,
            ..share
        })
    }

    pub fn list_connector_shares(&self) -> Result<Vec<ConnectorShare>> {
        self.query_vec(
            "SELECT meeting_id, share_id, key, token, content_hash FROM connector_shares",
            [],
            Self::connector_share_row,
        )?
        .into_iter()
        .map(|s| self.unsealed_connector_share(s))
        .collect()
    }

    pub fn get_connector_share(&self, meeting_id: &str) -> Result<Option<ConnectorShare>> {
        let share = self
            .lock_conn()?
            .query_row(
                "SELECT meeting_id, share_id, key, token, content_hash
                 FROM connector_shares WHERE meeting_id = ?1",
                params![meeting_id],
                Self::connector_share_row,
            )
            .optional()?;
        share.map(|s| self.unsealed_connector_share(s)).transpose()
    }

    pub fn save_connector_share(&self, share: &ConnectorShare) -> Result<()> {
        let _sealing = self.sealing();
        self.exec(
            "INSERT OR REPLACE INTO connector_shares (meeting_id, share_id, key, token, content_hash)
             VALUES (?1, ?2, ?3, ?4, ?5)",
            params![
                share.meeting_id,
                share.share_id,
                self.seal(&share.key)?,
                self.seal(&share.token)?,
                share.content_hash
            ],
        )
    }

    pub fn delete_connector_share(&self, meeting_id: &str) -> Result<()> {
        self.exec(
            "DELETE FROM connector_shares WHERE meeting_id = ?1",
            params![meeting_id],
        )
    }

    /// `(share_id, token)` of each deleted meeting's link still up on nootle.ai.
    pub fn list_share_revocations(&self) -> Result<Vec<(String, String)>> {
        self.query_vec("SELECT share_id, token FROM share_revocations", [], |row| {
            Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
        })?
        .into_iter()
        .map(|(id, token)| Ok((id, self.unseal(token)?)))
        .collect()
    }

    pub fn delete_share_revocation(&self, share_id: &str) -> Result<()> {
        self.exec(
            "DELETE FROM share_revocations WHERE share_id = ?1",
            params![share_id],
        )
    }

    pub fn delete_meeting_share(&self, meeting_id: &str) -> Result<()> {
        self.exec(
            "DELETE FROM meeting_shares WHERE meeting_id = ?1",
            params![meeting_id],
        )
    }

    pub fn create_label(&self, name: &str, color: &str, icon: Option<&str>) -> Result<Label> {
        let conn = self.lock_conn()?;
        let id = uuid::Uuid::new_v4().to_string();
        let now = chrono::Utc::now().to_rfc3339();

        conn.execute(
            "INSERT INTO labels (id, name, color, icon, created_at) VALUES (?1, ?2, ?3, ?4, ?5)",
            params![id, name, color, icon, now],
        )
        .map_err(|e| duplicate_label_error(e, name))?;

        Ok(Label {
            id,
            name: name.to_string(),
            color: color.to_string(),
            icon: icon.map(|s| s.to_string()),
            created_at: now,
        })
    }

    pub fn list_labels(&self) -> Result<Vec<Label>> {
        self.query_vec(
            "SELECT id, name, color, icon, created_at FROM labels ORDER BY name ASC",
            [],
            label_from_row,
        )
    }

    pub fn get_label(&self, id: &str) -> Result<Label> {
        self.query_opt(
            "SELECT id, name, color, icon, created_at FROM labels WHERE id = ?1",
            params![id],
            label_from_row,
        )
        .or_not_found(|| format!("Label not found: {id}"))
    }

    pub fn update_label(
        &self,
        id: &str,
        name: &str,
        color: &str,
        icon: Option<&str>,
    ) -> Result<Label> {
        let conn = self.lock_conn()?;
        conn.execute(
            "UPDATE labels SET name = ?1, color = ?2, icon = ?3 WHERE id = ?4",
            params![name, color, icon, id],
        )
        .map_err(|e| duplicate_label_error(e, name))?;
        conn.query_row(
            "SELECT id, name, color, icon, created_at FROM labels WHERE id = ?1",
            params![id],
            label_from_row,
        )
        .or_not_found(|| format!("Label not found: {}", id))
    }

    pub fn delete_label(&self, id: &str) -> Result<()> {
        let mut conn = self.lock_conn()?;
        // Foreign keys are only enabled after the legacy summaries migration,
        // so don't rely on ON DELETE CASCADE to clear assignments.
        let tx = conn.transaction()?;
        tx.execute(
            "DELETE FROM meeting_labels WHERE label_id = ?1",
            params![id],
        )?;
        tx.execute("DELETE FROM labels WHERE id = ?1", params![id])?;
        tx.commit()?;
        Ok(())
    }

    pub fn add_meeting_label(&self, meeting_id: &str, label_id: &str) -> Result<()> {
        self.exec(
            "INSERT OR IGNORE INTO meeting_labels (meeting_id, label_id) VALUES (?1, ?2)",
            params![meeting_id, label_id],
        )
    }

    pub fn remove_meeting_label(&self, meeting_id: &str, label_id: &str) -> Result<()> {
        self.exec(
            "DELETE FROM meeting_labels WHERE meeting_id = ?1 AND label_id = ?2",
            params![meeting_id, label_id],
        )
    }

    pub fn get_meeting_labels(&self, meeting_id: &str) -> Result<Vec<Label>> {
        self.query_vec(
            "SELECT l.id, l.name, l.color, l.icon, l.created_at
             FROM labels l
             INNER JOIN meeting_labels ml ON ml.label_id = l.id
             WHERE ml.meeting_id = ?1
             ORDER BY l.name ASC",
            params![meeting_id],
            label_from_row,
        )
    }

    pub fn get_all_meeting_labels(&self) -> Result<Vec<(String, Label)>> {
        self.query_vec(
            "SELECT l.id, l.name, l.color, l.icon, l.created_at, ml.meeting_id
             FROM meeting_labels ml
             INNER JOIN labels l ON ml.label_id = l.id
             ORDER BY l.name ASC",
            [],
            meeting_label_from_row,
        )
    }

    /// `(meeting_id, label)` pairs for just these meetings.
    pub fn get_labels_for_meetings(&self, meeting_ids: &[&str]) -> Result<Vec<(String, Label)>> {
        if meeting_ids.is_empty() {
            return Ok(Vec::new());
        }
        let conn = self.lock_conn()?;
        let placeholders = vec!["?"; meeting_ids.len()].join(", ");
        query_vec(
            &conn,
            &format!(
                "SELECT l.id, l.name, l.color, l.icon, l.created_at, ml.meeting_id
             FROM meeting_labels ml
             INNER JOIN labels l ON ml.label_id = l.id
             WHERE ml.meeting_id IN ({placeholders})
             ORDER BY l.name ASC"
            ),
            rusqlite::params_from_iter(meeting_ids),
            meeting_label_from_row,
        )
    }

    pub fn add_scratch_note(
        &self,
        meeting_id: &str,
        content: &str,
        timestamp_ms: i64,
    ) -> Result<ScratchNote> {
        let conn = self.lock_conn()?;
        let id = uuid::Uuid::new_v4().to_string();
        let now = chrono::Utc::now().to_rfc3339();

        conn.execute(
            "INSERT INTO scratch_notes (id, meeting_id, content, timestamp_ms, created_at) VALUES (?1, ?2, ?3, ?4, ?5)",
            params![id, meeting_id, content, timestamp_ms, now],
        )?;

        Ok(ScratchNote {
            id,
            meeting_id: meeting_id.to_string(),
            content: content.to_string(),
            timestamp_ms,
            created_at: now,
        })
    }

    pub fn get_scratch_notes(&self, meeting_id: &str) -> Result<Vec<ScratchNote>> {
        self.query_vec(
            "SELECT id, meeting_id, content, timestamp_ms, created_at
             FROM scratch_notes
             WHERE meeting_id = ?1
             ORDER BY timestamp_ms ASC",
            params![meeting_id],
            |row| {
                Ok(ScratchNote {
                    id: row.get(0)?,
                    meeting_id: row.get(1)?,
                    content: row.get(2)?,
                    timestamp_ms: row.get(3)?,
                    created_at: row.get(4)?,
                })
            },
        )
    }

    pub fn delete_scratch_note(&self, id: &str) -> Result<()> {
        self.exec("DELETE FROM scratch_notes WHERE id = ?1", params![id])
    }

    pub fn add_meeting_annotation(&self, a: NewMeetingAnnotation) -> Result<MeetingAnnotation> {
        let conn = self.lock_conn()?;
        let id = uuid::Uuid::new_v4().to_string();
        let now = chrono::Utc::now().to_rfc3339();
        conn.execute(
            "INSERT INTO meeting_annotations (id, meeting_id, start_ms, end_ms, kind, body, author, by_user, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
            params![id, a.meeting_id, a.start_ms, a.end_ms, a.kind.as_str(), a.body, a.author, a.by_user, now],
        )?;
        Ok(MeetingAnnotation {
            id,
            meeting_id: a.meeting_id,
            start_ms: a.start_ms,
            end_ms: a.end_ms,
            kind: a.kind,
            body: a.body,
            author: a.author,
            by_user: a.by_user,
            created_at: now,
            resolved_at: None,
        })
    }

    /// A meeting's annotations in timeline order.
    pub fn get_meeting_annotations(&self, meeting_id: &str) -> Result<Vec<MeetingAnnotation>> {
        self.query_vec(
            "SELECT id, meeting_id, start_ms, end_ms, kind, body, author, created_at, resolved_at, by_user
             FROM meeting_annotations
             WHERE meeting_id = ?1
             ORDER BY start_ms ASC, created_at ASC",
            params![meeting_id],
            |row| {
                Ok(MeetingAnnotation {
                    id: row.get(0)?,
                    meeting_id: row.get(1)?,
                    start_ms: row.get(2)?,
                    end_ms: row.get(3)?,
                    kind: AnnotationKind::parse(&row.get::<_, String>(4)?),
                    body: row.get(5)?,
                    author: row.get(6)?,
                    created_at: row.get(7)?,
                    resolved_at: row.get(8)?,
                    by_user: row.get(9)?,
                })
            },
        )
    }

    /// Marks an annotation resolved, or open again. Errors if there's none.
    pub fn set_meeting_annotation_resolved(&self, id: &str, resolved: bool) -> Result<()> {
        let conn = self.lock_conn()?;
        let resolved_at = resolved.then(|| chrono::Utc::now().to_rfc3339());
        let changed = conn.execute(
            "UPDATE meeting_annotations SET resolved_at = ?2 WHERE id = ?1",
            params![id, resolved_at],
        )?;
        if changed == 0 {
            return Err(NootleError::Other(format!("Annotation not found: {id}")));
        }
        Ok(())
    }

    pub fn delete_meeting_annotation(&self, id: &str) -> Result<()> {
        self.exec("DELETE FROM meeting_annotations WHERE id = ?1", params![id])
    }

    /// Where a meeting's transcript ends, or 0 without one.
    pub fn transcript_end_ms(&self, meeting_id: &str) -> Result<i64> {
        let conn = self.lock_conn()?;
        Ok(conn.query_row(
            "SELECT COALESCE(MAX(end_ms), 0) FROM transcripts WHERE meeting_id = ?1",
            params![meeting_id],
            |row| row.get(0),
        )?)
    }

    pub fn create_snapshot(
        &self,
        meeting_id: &str,
        image_path: &str,
        text: &str,
        offset_ms: i64,
    ) -> Result<Snapshot> {
        let conn = self.lock_conn()?;
        let id = uuid::Uuid::new_v4().to_string();
        let now = chrono::Utc::now().to_rfc3339();
        conn.execute(
            "INSERT INTO snapshots (id, meeting_id, image_path, text, offset_ms, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![id, meeting_id, image_path, text, offset_ms, now],
        )?;
        Ok(Snapshot {
            id,
            meeting_id: meeting_id.to_string(),
            image_path: image_path.to_string(),
            text: text.to_string(),
            offset_ms,
            created_at: now,
            recap: None,
        })
    }

    pub fn get_snapshots(&self, meeting_id: &str) -> Result<Vec<Snapshot>> {
        self.query_vec(
            "SELECT id, meeting_id, image_path, text, offset_ms, created_at, recap
             FROM snapshots WHERE meeting_id = ?1 ORDER BY offset_ms ASC",
            params![meeting_id],
            snapshot_from_row,
        )
    }

    /// Saves what was said while a snapshot was on screen.
    pub fn set_snapshot_recap(&self, id: &str, recap: &str) -> Result<()> {
        self.exec(
            "UPDATE snapshots SET recap = ?2 WHERE id = ?1",
            params![id, recap],
        )
    }

    /// Removes a snapshot, returning it so its image can be deleted too.
    pub fn delete_snapshot(&self, id: &str) -> Result<Option<Snapshot>> {
        self.query_opt(
            "DELETE FROM snapshots WHERE id = ?1
                 RETURNING id, meeting_id, image_path, text, offset_ms, created_at, recap",
            params![id],
            snapshot_from_row,
        )
    }

    fn seed_builtin_recipes(conn: &rusqlite::Connection) -> Result<()> {
        let count: i64 = conn.query_row(
            "SELECT COUNT(*) FROM recipes WHERE is_builtin = 1",
            [],
            |row| row.get(0),
        )?;
        if count > 0 {
            return Ok(());
        }

        let now = chrono::Utc::now().to_rfc3339();
        let builtins: Vec<(&str, &str, &str, &str)> = vec![
            (
                "brief",
                "Write Brief",
                "Turn a brainstorm into a structured brief",
                "Based on this meeting transcript:\n\n{{transcript}}\n\nWrite a structured project brief with: Objective, Background, Scope, Key Requirements, Timeline, and Next Steps.",
            ),
            (
                "followup",
                "Draft Follow-up",
                "Draft a follow-up email",
                "Based on this meeting:\n\n{{transcript}}\n\nDraft a concise follow-up email summarizing what was discussed and listing next steps for each participant.",
            ),
            (
                "tickets",
                "Extract Tickets",
                "Extract work items as tickets",
                "From this meeting transcript:\n\n{{transcript}}\n\nExtract discrete work items as tickets. For each: Title, Description, Assignee (if mentioned), Priority (if implied).",
            ),
            (
                "recap",
                "Meeting Recap",
                "Casual recap for Slack",
                "Create a brief, casual recap of this meeting suitable for posting in a Slack channel:\n\n{{transcript}}",
            ),
            (
                "decisions",
                "List Decisions",
                "Extract all decisions made",
                "From this transcript, extract every decision that was made. For each: What was decided, who made the call, and any conditions or caveats:\n\n{{transcript}}",
            ),
        ];

        for (slash_command, name, description, prompt_template) in builtins {
            let id = uuid::Uuid::new_v4().to_string();
            conn.execute(
                "INSERT INTO recipes (id, name, description, slash_command, prompt_template, output_format, is_builtin, created_at, updated_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, 'markdown', 1, ?6, ?7)",
                params![id, name, description, slash_command, prompt_template, now, now],
            )?;
        }
        Ok(())
    }

    pub fn create_recipe(&self, new: NewRecipe) -> Result<Recipe> {
        let conn = self.lock_conn()?;
        let id = uuid::Uuid::new_v4().to_string();
        let now = chrono::Utc::now().to_rfc3339();

        conn.execute(
            "INSERT INTO recipes (id, name, description, slash_command, prompt_template, output_format, is_builtin, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, 0, ?7, ?8)",
            params![id, new.name, new.description, new.slash_command, new.prompt_template, new.output_format, now, now],
        )?;

        Ok(Recipe {
            id,
            name: new.name,
            description: new.description,
            slash_command: new.slash_command,
            prompt_template: new.prompt_template,
            output_format: new.output_format,
            is_builtin: false,
            created_at: now.clone(),
            updated_at: now,
        })
    }

    pub fn list_recipes(&self) -> Result<Vec<Recipe>> {
        self.query_vec(
            "SELECT id, name, description, slash_command, prompt_template, output_format, is_builtin, created_at, updated_at
             FROM recipes ORDER BY is_builtin DESC, name ASC",
            [],
            recipe_from_row,
        )
    }

    pub fn get_recipe(&self, id: &str) -> Result<Recipe> {
        self.query_opt(
            "SELECT id, name, description, slash_command, prompt_template, output_format, is_builtin, created_at, updated_at
             FROM recipes WHERE id = ?1",
            params![id],
            recipe_from_row,
        )
        .or_not_found(|| format!("Recipe not found: {}", id))
    }

    pub fn get_recipe_by_command(&self, slash_command: &str) -> Result<Recipe> {
        self.query_opt(
            "SELECT id, name, description, slash_command, prompt_template, output_format, is_builtin, created_at, updated_at
             FROM recipes WHERE slash_command = ?1",
            params![slash_command],
            recipe_from_row,
        )
        .or_not_found(|| format!("Recipe not found for command: {}", slash_command))
    }

    pub fn update_recipe(
        &self,
        id: &str,
        name: &str,
        description: &str,
        slash_command: &str,
        prompt_template: &str,
        output_format: &str,
    ) -> Result<Recipe> {
        let conn = self.lock_conn()?;
        let now = chrono::Utc::now().to_rfc3339();

        conn.execute(
            "UPDATE recipes SET name = ?1, description = ?2, slash_command = ?3, prompt_template = ?4, output_format = ?5, updated_at = ?6 WHERE id = ?7",
            params![name, description, slash_command, prompt_template, output_format, now, id],
        )?;

        conn.query_row(
            "SELECT id, name, description, slash_command, prompt_template, output_format, is_builtin, created_at, updated_at
             FROM recipes WHERE id = ?1",
            params![id],
            recipe_from_row,
        )
        .or_not_found(|| format!("Recipe not found: {}", id))
    }

    pub fn delete_recipe(&self, id: &str) -> Result<()> {
        self.exec("DELETE FROM recipes WHERE id = ?1", params![id])
    }

    pub fn create_transcript_segment(
        &self,
        new: NewTranscriptSegment,
    ) -> Result<TranscriptSegment> {
        self.create_transcript_segments(vec![new])?
            .pop()
            .ok_or_else(|| NootleError::Other("Transcript segment not stored".into()))
    }

    /// Stores several segments in one transaction.
    pub fn create_transcript_segments(
        &self,
        new: Vec<NewTranscriptSegment>,
    ) -> Result<Vec<TranscriptSegment>> {
        let mut conn = self.lock_conn()?;
        let tx = conn.transaction()?;
        let mut stored = Vec::with_capacity(new.len());
        {
            let mut renamed = tx.prepare_cached(
                "SELECT to_label FROM speaker_renames WHERE meeting_id = ?1 AND from_label = ?2",
            )?;
            let mut stmt = tx.prepare_cached(
                "INSERT INTO transcripts (id, meeting_id, speaker_label, text, start_ms, end_ms, confidence)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            )?;
            for n in new {
                let id = uuid::Uuid::new_v4().to_string();
                let speaker_label = renamed
                    .query_row(params![n.meeting_id, n.speaker_label], |r| r.get(0))
                    .optional()?
                    .unwrap_or(n.speaker_label);
                stmt.execute(params![
                    id,
                    n.meeting_id,
                    speaker_label,
                    n.text,
                    n.start_ms,
                    n.end_ms,
                    n.confidence
                ])?;
                stored.push(TranscriptSegment {
                    id,
                    meeting_id: n.meeting_id,
                    speaker_label,
                    text: n.text,
                    start_ms: n.start_ms,
                    end_ms: n.end_ms,
                    confidence: n.confidence,
                });
            }
        }
        tx.commit()?;
        Ok(stored)
    }

    /// Relabel every transcript line spoken by `from` in a meeting. Renaming
    /// onto an existing label merges the two speakers. Returns lines changed.
    /// Lines still to be transcribed as `from` are stored under `to` too.
    /// Search chunks quote speaker names, so they are dropped for the next
    /// embedding pass to rebuild.
    pub fn rename_speaker(&self, meeting_id: &str, from: &str, to: &str) -> Result<usize> {
        let mut conn = self.lock_conn()?;
        let tx = conn.transaction()?;
        let changed = tx.execute(
            "UPDATE transcripts SET speaker_label = ?3 WHERE meeting_id = ?1 AND speaker_label = ?2",
            params![meeting_id, from, to],
        )?;
        tx.execute(
            "UPDATE speaker_renames SET to_label = ?3 WHERE meeting_id = ?1 AND to_label = ?2",
            params![meeting_id, from, to],
        )?;
        tx.execute(
            "INSERT OR REPLACE INTO speaker_renames (meeting_id, from_label, to_label) VALUES (?1, ?2, ?3)",
            params![meeting_id, from, to],
        )?;
        tx.execute(
            "DELETE FROM speaker_renames WHERE meeting_id = ?1 AND from_label = to_label",
            params![meeting_id],
        )?;
        tx.execute("DELETE FROM removed_people WHERE name = ?1", params![to])?;
        if changed > 0 {
            Self::delete_meeting_chunks_with(&tx, meeting_id)?;
        }
        tx.commit()?;
        Ok(changed)
    }

    pub fn get_transcript(&self, meeting_id: &str) -> Result<Vec<TranscriptSegment>> {
        self.query_vec(
            &format!(
            "SELECT {SEGMENT_COLUMNS} FROM transcripts WHERE meeting_id = ?1 ORDER BY start_ms ASC"
        ),
            params![meeting_id],
            segment_from_row,
        )
    }

    pub fn get_transcript_segment(&self, id: &str) -> Result<TranscriptSegment> {
        self.query_opt(
            &format!("SELECT {SEGMENT_COLUMNS} FROM transcripts WHERE id = ?1"),
            params![id],
            segment_from_row,
        )
        .or_not_found(|| format!("Transcript segment not found: {}", id))
    }

    /// Sets each segment's speaker in one transaction, e.g. after the
    /// post-meeting speaker pass. Search chunks quote speaker names, so they
    /// are dropped for the next embedding pass to rebuild.
    pub fn relabel_transcript(&self, meeting_id: &str, labels: &[(String, String)]) -> Result<()> {
        self.update_segments(meeting_id, "speaker_label", labels)
    }

    /// Removes a meeting's transcript (and its search chunks), so it can be
    /// transcribed again from the recording.
    pub fn delete_transcript(&self, meeting_id: &str) -> Result<()> {
        let mut conn = self.lock_conn()?;
        let tx = conn.transaction()?;
        tx.execute(
            "DELETE FROM transcripts WHERE meeting_id = ?1",
            params![meeting_id],
        )?;
        // A new transcript numbers its speakers afresh.
        tx.execute(
            "DELETE FROM speaker_renames WHERE meeting_id = ?1",
            params![meeting_id],
        )?;
        Self::delete_meeting_chunks_with(&tx, meeting_id)?;
        tx.commit()?;
        Ok(())
    }

    /// Rewrites segment texts of one meeting in a single transaction. Search
    /// chunks are dropped so the next embedding pass picks up the new text.
    pub fn replace_transcript_texts(
        &self,
        meeting_id: &str,
        updates: &[(String, String)],
    ) -> Result<()> {
        self.update_segments(meeting_id, "text", updates)
    }

    /// Sets `column` of each `(segment id, value)` in one transaction and
    /// drops the meeting's now-stale search chunks.
    fn update_segments(
        &self,
        meeting_id: &str,
        column: &'static str,
        updates: &[(String, String)],
    ) -> Result<()> {
        if updates.is_empty() {
            return Ok(());
        }
        let mut conn = self.lock_conn()?;
        let tx = conn.transaction()?;
        {
            let mut stmt = tx.prepare_cached(&format!(
                "UPDATE transcripts SET {column} = ?1 WHERE id = ?2 AND meeting_id = ?3"
            ))?;
            for (id, value) in updates {
                stmt.execute(params![value, id, meeting_id])?;
            }
        }
        Self::delete_meeting_chunks_with(&tx, meeting_id)?;
        tx.commit()?;
        Ok(())
    }

    // --- People ---

    /// Everyone you've named as a speaker ("You" and "Speaker N" aren't
    /// people), most recently met first.
    pub fn list_people(&self) -> Result<Vec<Person>> {
        let people = self.query_vec(
            &format!(
                "SELECT t.speaker_label, COUNT(DISTINCT t.meeting_id), MAX(m.start_time),
                    SUM(t.end_ms - t.start_ms), COALESCE(MAX(open.n), 0)
             FROM transcripts t
             JOIN meetings m ON m.id = t.meeting_id
             LEFT JOIN (SELECT assignee COLLATE NOCASE AS assignee, COUNT(*) AS n
                        FROM action_items WHERE status = 'open'
                        GROUP BY assignee COLLATE NOCASE) open
                    ON open.assignee = t.speaker_label COLLATE NOCASE
             WHERE m.status != 'archived'
             GROUP BY t.speaker_label
             HAVING {NOT_REMOVED}
             ORDER BY MAX(m.start_time) DESC"
            ),
            [],
            |row| {
                Ok(Person {
                    name: row.get(0)?,
                    meeting_count: row.get(1)?,
                    last_met: row.get(2)?,
                    talk_time_ms: row.get(3)?,
                    open_action_items: row.get(4)?,
                })
            },
        )?;

        Ok(people
            .into_iter()
            .filter(|p| !crate::diarization::is_automatic_label(&p.name))
            .collect())
    }

    /// Leaves someone out of every people list and forgets their voice.
    /// Their transcript lines keep the name.
    pub fn remove_person(&self, name: &str) -> Result<()> {
        let mut conn = self.lock_conn()?;
        let tx = conn.transaction()?;
        tx.execute(
            "INSERT OR REPLACE INTO removed_people (name, removed_at) VALUES (?1, ?2)",
            params![name, chrono::Utc::now().to_rfc3339()],
        )?;
        Self::delete_voice_profile_named_with(&tx, name)?;
        tx.execute(
            "DELETE FROM meeting_voices WHERE speaker_label = ?1 COLLATE NOCASE",
            params![name],
        )?;
        tx.commit()?;
        Ok(())
    }

    pub fn restore_person(&self, name: &str) -> Result<()> {
        self.exec("DELETE FROM removed_people WHERE name = ?1", params![name])
    }

    /// Every name a speaker has been given in any meeting.
    pub fn named_speakers(&self) -> Result<Vec<String>> {
        let names = self.query_vec(
            &format!("SELECT DISTINCT speaker_label FROM transcripts t WHERE {NOT_REMOVED}"),
            [],
            |row| row.get::<_, String>(0),
        )?;
        Ok(names
            .into_iter()
            .filter(|n| !crate::diarization::is_automatic_label(n))
            .collect())
    }

    /// Each meeting's speakers, one pair per meeting and speaker.
    pub fn meeting_speakers(&self) -> Result<Vec<(String, String)>> {
        self.query_vec(
            &format!(
                "SELECT meeting_id, speaker_label
             FROM (SELECT DISTINCT meeting_id, speaker_label FROM transcripts) t
             WHERE {NOT_REMOVED}"
            ),
            [],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
    }

    /// Meetings someone spoke in, newest first.
    pub fn meetings_with(&self, name: &str) -> Result<Vec<Meeting>> {
        self.query_vec(
            &format!(
                "SELECT {MEETING_COLUMNS} FROM meetings m
             WHERE m.status != 'archived'
               AND EXISTS (SELECT 1 FROM transcripts t
                           WHERE t.meeting_id = m.id AND t.speaker_label = ?1)
             ORDER BY m.start_time DESC"
            ),
            params![name],
            meeting_from_row,
        )
    }

    /// Meetings whose notes @mention someone, newest first. A mention is a
    /// link to their People page, written as `mention_link` writes it.
    pub fn meetings_mentioning(&self, name: &str) -> Result<Vec<Meeting>> {
        let target = format!("]({})", mention_link(name));
        self.query_vec(
            &format!(
                "SELECT {MEETING_COLUMNS} FROM meetings
             WHERE status != 'archived'
               AND (instr(coalesce(raw_notes, ''), ?1) > 0
                    OR instr(coalesce(enriched_notes, ''), ?1) > 0)
             ORDER BY start_time DESC"
            ),
            params![target],
            meeting_from_row,
        )
    }

    // --- Recording consent ---

    /// Records that participants were told about the recording (first time
    /// only), returning when.
    pub fn note_consent(&self, meeting_id: &str) -> Result<String> {
        let conn = self.lock_conn()?;
        conn.execute(
            "INSERT OR IGNORE INTO meeting_consent (meeting_id, noted_at) VALUES (?1, ?2)",
            params![meeting_id, chrono::Utc::now().to_rfc3339()],
        )?;
        Ok(conn.query_row(
            "SELECT noted_at FROM meeting_consent WHERE meeting_id = ?1",
            params![meeting_id],
            |row| row.get(0),
        )?)
    }

    /// When participants were told about the recording, if they were.
    pub fn consent_noted_at(&self, meeting_id: &str) -> Result<Option<String>> {
        self.query_opt(
            "SELECT noted_at FROM meeting_consent WHERE meeting_id = ?1",
            params![meeting_id],
            |row| row.get(0),
        )
    }

    // --- Names from the call window ---

    /// Replaces the names read off a meeting's call window, in order.
    pub fn set_call_names(&self, meeting_id: &str, names: &[String]) -> Result<()> {
        let mut conn = self.lock_conn()?;
        let tx = conn.transaction()?;
        tx.execute(
            "DELETE FROM meeting_call_names WHERE meeting_id = ?1",
            params![meeting_id],
        )?;
        {
            let mut stmt = tx.prepare_cached(
                "INSERT INTO meeting_call_names (meeting_id, name, position) VALUES (?1, ?2, ?3)",
            )?;
            for (position, name) in names.iter().enumerate() {
                stmt.execute(params![meeting_id, name, position as i64])?;
            }
        }
        tx.commit()?;
        Ok(())
    }

    /// Names read off a meeting's call window, most seen first.
    pub fn get_call_names(&self, meeting_id: &str) -> Result<Vec<String>> {
        let conn = self.lock_conn()?;
        let mut stmt = conn.prepare_cached(
            "SELECT name FROM meeting_call_names WHERE meeting_id = ?1 ORDER BY position",
        )?;
        let names = stmt
            .query_map(params![meeting_id], |row| row.get(0))?
            .collect::<std::result::Result<Vec<_>, _>>()?;
        Ok(names)
    }

    /// Notes who the call window showed talking at a point in a meeting.
    pub fn add_call_speaker(
        &self,
        meeting_id: &str,
        sighting: &crate::call_names::Sighting,
    ) -> Result<()> {
        let conn = self.lock_conn()?;
        conn.prepare_cached(
            "INSERT INTO meeting_call_speakers (meeting_id, offset_ms, name, outlined)
             VALUES (?1, ?2, ?3, ?4)",
        )?
        .execute(params![
            meeting_id,
            sighting.offset_ms,
            sighting.name,
            sighting.outlined
        ])?;
        Ok(())
    }

    /// Who the call window showed talking over a meeting, in order.
    pub fn get_call_speakers(&self, meeting_id: &str) -> Result<Vec<crate::call_names::Sighting>> {
        let conn = self.lock_conn()?;
        let mut stmt = conn.prepare_cached(
            "SELECT offset_ms, name, outlined FROM meeting_call_speakers
             WHERE meeting_id = ?1 ORDER BY offset_ms",
        )?;
        let sightings = stmt
            .query_map(params![meeting_id], |row| {
                Ok(crate::call_names::Sighting {
                    offset_ms: row.get(0)?,
                    name: row.get(1)?,
                    outlined: row.get(2)?,
                })
            })?
            .collect::<std::result::Result<Vec<_>, _>>()?;
        Ok(sightings)
    }

    // --- Remembered voices ---

    /// Replaces the stored fingerprints of these speakers in a meeting;
    /// `learned` says they're now part of their names' remembered voices.
    pub fn save_meeting_voices(
        &self,
        meeting_id: &str,
        voices: &[(String, Vec<f32>)],
        learned: bool,
    ) -> Result<()> {
        let mut conn = self.lock_conn()?;
        let tx = conn.transaction()?;
        {
            let mut stmt = tx.prepare_cached(
                "INSERT INTO meeting_voices (meeting_id, speaker_label, embedding, learned) VALUES (?1, ?2, ?3, ?4)
                 ON CONFLICT(meeting_id, speaker_label) DO UPDATE
                 SET embedding = excluded.embedding, learned = excluded.learned",
            )?;
            for (label, embedding) in voices {
                stmt.execute(params![
                    meeting_id,
                    label,
                    f32_slice_to_bytes(embedding),
                    learned
                ])?;
            }
        }
        tx.commit()?;
        Ok(())
    }

    /// Removes and returns a speaker's fingerprint in a meeting, and whether
    /// it had been learned as their name's remembered voice.
    pub fn take_meeting_voice(
        &self,
        meeting_id: &str,
        label: &str,
    ) -> Result<Option<(Vec<f32>, bool)>> {
        self.query_opt(
            "DELETE FROM meeting_voices WHERE meeting_id = ?1 AND speaker_label = ?2
             RETURNING embedding, learned",
            params![meeting_id, label],
            |row| Ok((bytes_to_f32s(&row.get::<_, Vec<u8>>(0)?), row.get(1)?)),
        )
    }

    /// Every stored speaker fingerprint in a meeting, by speaker label.
    pub fn get_meeting_voices(&self, meeting_id: &str) -> Result<Vec<(String, Vec<f32>)>> {
        self.query_vec(
            "SELECT speaker_label, embedding FROM meeting_voices WHERE meeting_id = ?1",
            params![meeting_id],
            |row| Ok((row.get(0)?, bytes_to_f32s(&row.get::<_, Vec<u8>>(1)?))),
        )
    }

    /// `name`'s remembered voice and how many meetings it was learned from.
    pub fn get_voice_profile(&self, name: &str) -> Result<Option<(Vec<f32>, i64)>> {
        self.query_opt(
            "SELECT embedding, samples FROM voice_profiles WHERE name = ?1",
            params![name],
            |row| Ok((bytes_to_f32s(&row.get::<_, Vec<u8>>(0)?), row.get(1)?)),
        )
    }

    /// Creates or replaces `name`'s remembered voice.
    pub fn save_voice_profile(&self, name: &str, embedding: &[f32], samples: i64) -> Result<()> {
        self.exec(
            "INSERT INTO voice_profiles (id, name, embedding, samples, updated_at)
             VALUES (?1, ?2, ?3, ?4, datetime('now'))
             ON CONFLICT(name) DO UPDATE SET embedding = excluded.embedding,
                 samples = excluded.samples, updated_at = excluded.updated_at",
            params![
                uuid::Uuid::new_v4().to_string(),
                name,
                f32_slice_to_bytes(embedding),
                samples
            ],
        )
    }

    pub fn list_voice_profiles(&self) -> Result<Vec<VoiceProfile>> {
        self.query_vec(
            "SELECT id, name, embedding, samples, updated_at FROM voice_profiles ORDER BY name COLLATE NOCASE",
            [],
            |row| {
                Ok(VoiceProfile {
                    id: row.get(0)?,
                    name: row.get(1)?,
                    embedding: bytes_to_f32s(&row.get::<_, Vec<u8>>(2)?),
                    samples: row.get(3)?,
                    updated_at: row.get(4)?,
                })
            },
        )
    }

    pub fn delete_voice_profile_named(&self, name: &str) -> Result<()> {
        Self::delete_voice_profile_named_with(&*self.lock_conn()?, name)
    }

    fn delete_voice_profile_named_with(conn: &Connection, name: &str) -> Result<()> {
        conn.execute(
            "DELETE FROM voice_profiles WHERE name = ?1 COLLATE NOCASE",
            params![name],
        )?;
        Ok(())
    }

    /// Forgets every remembered voice and every meeting's fingerprints.
    pub fn forget_all_voices(&self) -> Result<()> {
        let conn = self.lock_conn()?;
        conn.execute_batch("DELETE FROM voice_profiles; DELETE FROM meeting_voices;")?;
        Ok(())
    }

    // --- Dictionary ---

    pub fn list_dictionary_entries(&self) -> Result<Vec<DictionaryEntry>> {
        self.query_vec(
            &format!(
                "SELECT {DICTIONARY_COLUMNS} FROM dictionary_entries ORDER BY term COLLATE NOCASE"
            ),
            [],
            dictionary_entry_from_row,
        )
    }

    pub fn get_dictionary_entry(&self, id: &str) -> Result<DictionaryEntry> {
        self.query_opt(
            &format!("SELECT {DICTIONARY_COLUMNS} FROM dictionary_entries WHERE id = ?1"),
            params![id],
            dictionary_entry_from_row,
        )
        .or_not_found(|| format!("Dictionary entry not found: {id}"))
    }

    /// Creates an entry, or merges the variants into the existing entry for
    /// `term`.
    pub fn upsert_dictionary_entry(
        &self,
        term: &str,
        misheard: &[String],
        source: &str,
    ) -> Result<DictionaryEntry> {
        let conn = self.lock_conn()?;
        Ok(Self::upsert_dictionary_entry_with(&conn, term, misheard, source)?.0)
    }

    /// Upserts like `upsert_dictionary_entry`, also returning the term's
    /// variants from before the upsert, or `None` if the term is new.
    fn upsert_dictionary_entry_with(
        conn: &Connection,
        term: &str,
        misheard: &[String],
        source: &str,
    ) -> Result<(DictionaryEntry, Option<Vec<String>>)> {
        let term = non_empty_term(term)?;
        let previous: Option<Vec<String>> = conn
            .query_row(
                "SELECT misheard FROM dictionary_entries WHERE term = ?1",
                params![term],
                |row| row.get::<_, String>(0),
            )
            .optional()?
            .map(|json| serde_json::from_str(&json).unwrap_or_default());
        let existing = previous.as_deref().unwrap_or_default();
        let merged = serde_json::to_string(&merge_variants(term, existing, misheard))?;
        let entry = conn.query_row(
            &format!(
                "INSERT INTO dictionary_entries (id, term, misheard, source, created_at)
                 VALUES (?1, ?2, ?3, ?4, ?5)
                 ON CONFLICT(term) DO UPDATE SET misheard = excluded.misheard
                 RETURNING {DICTIONARY_COLUMNS}"
            ),
            params![
                uuid::Uuid::new_v4().to_string(),
                term,
                merged,
                source,
                chrono::Utc::now().to_rfc3339()
            ],
            dictionary_entry_from_row,
        )?;
        Ok((entry, previous))
    }

    /// Merges imported terms (each term at most once) into the dictionary in
    /// one transaction, counting new terms and existing terms that gained
    /// variants.
    pub fn import_dictionary_entries(
        &self,
        entries: &[crate::dictionary::ImportedTerm],
    ) -> Result<crate::dictionary::ImportSummary> {
        let mut conn = self.lock_conn()?;
        let tx = conn.transaction()?;
        let mut summary = crate::dictionary::ImportSummary {
            added: 0,
            updated: 0,
        };
        for (term, misheard) in entries {
            match Self::upsert_dictionary_entry_with(&tx, term, misheard, "imported")? {
                (_, None) => summary.added += 1,
                (entry, Some(previous)) if entry.misheard != previous => summary.updated += 1,
                _ => {}
            }
        }
        tx.commit()?;
        Ok(summary)
    }

    pub fn update_dictionary_entry(&self, id: &str, term: &str, misheard: &[String]) -> Result<()> {
        let term = non_empty_term(term)?;
        let conn = self.lock_conn()?;
        conn.execute(
            "UPDATE dictionary_entries SET term = ?1, misheard = ?2 WHERE id = ?3",
            params![
                term,
                serde_json::to_string(&merge_variants(term, &[], misheard))?,
                id
            ],
        )
        .map_err(|e| unique_violation(e, format!("\"{}\" is already in the dictionary", term)))?;
        Ok(())
    }

    pub fn delete_dictionary_entry(&self, id: &str) -> Result<()> {
        self.exec("DELETE FROM dictionary_entries WHERE id = ?1", params![id])
    }

    /// Records corrections learned from a transcript edit. The latest edit
    /// wins: a variant moves to its new term, and a term the user just typed
    /// stops being treated as a misheard variant elsewhere.
    pub fn learn_dictionary_corrections(
        &self,
        corrections: &[crate::dictionary::LearnedCorrection],
    ) -> Result<()> {
        let mut conn = self.lock_conn()?;
        let tx = conn.transaction()?;
        let entries = query_vec(
            &tx,
            &format!("SELECT {DICTIONARY_COLUMNS} FROM dictionary_entries"),
            [],
            dictionary_entry_from_row,
        )?;
        for entry in entries {
            let kept: Vec<&String> = entry
                .misheard
                .iter()
                .filter(|m| {
                    !corrections.iter().any(|c| {
                        entry.term != c.to
                            && (m.eq_ignore_ascii_case(&c.from) || m.eq_ignore_ascii_case(&c.to))
                    })
                })
                .collect();
            if kept.len() != entry.misheard.len() {
                tx.execute(
                    "UPDATE dictionary_entries SET misheard = ?1 WHERE id = ?2",
                    params![serde_json::to_string(&kept)?, entry.id],
                )?;
            }
        }
        for c in corrections {
            Self::upsert_dictionary_entry_with(
                &tx,
                &c.to,
                std::slice::from_ref(&c.from),
                "learned",
            )?;
        }
        tx.commit()?;
        Ok(())
    }

    pub fn create_template(&self, new: NewTemplate) -> Result<Template> {
        let conn = self.lock_conn()?;
        let id = uuid::Uuid::new_v4().to_string();
        let now = chrono::Utc::now().to_rfc3339();
        let is_fav = new.is_favorite as i32;
        let is_auto = new.is_auto_run as i32;

        conn.execute(
            "INSERT INTO templates (id, name, description, sections, auto_apply_rules, prompt, is_builtin, is_favorite, is_auto_run, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, 0, ?7, ?8, ?9)",
            params![
                id,
                new.name,
                new.description,
                new.sections,
                new.auto_apply_rules,
                new.prompt,
                is_fav,
                is_auto,
                now
            ],
        )?;

        Ok(Template {
            id,
            name: new.name,
            description: new.description,
            sections: new.sections,
            auto_apply_rules: new.auto_apply_rules,
            prompt: new.prompt,
            is_builtin: false,
            is_favorite: new.is_favorite,
            is_auto_run: new.is_auto_run,
            created_at: now,
            slug: None,
        })
    }

    pub fn list_templates(&self) -> Result<Vec<Template>> {
        self.query_vec(
            "SELECT id, name, description, sections, auto_apply_rules, prompt, is_builtin, is_favorite, is_auto_run, created_at, slug
             FROM templates ORDER BY is_builtin DESC, created_at DESC",
            [],
            template_from_row,
        )
    }

    pub fn get_template(&self, id: &str) -> Result<Template> {
        self.query_opt(
            "SELECT id, name, description, sections, auto_apply_rules, prompt, is_builtin, is_favorite, is_auto_run, created_at, slug
             FROM templates WHERE id = ?1",
            params![id],
            template_from_row,
        )
        .or_not_found(|| format!("Template not found: {}", id))
    }

    pub fn get_auto_run_templates(&self) -> Result<Vec<Template>> {
        self.query_vec(
            "SELECT id, name, description, sections, auto_apply_rules, prompt, is_builtin, is_favorite, is_auto_run, created_at, slug
             FROM templates WHERE is_auto_run = 1 ORDER BY created_at DESC",
            [],
            template_from_row,
        )
    }

    /// The template used when nothing else is picked: the built-in "General",
    /// else the oldest built-in, else any template.
    pub fn get_default_template(&self) -> Result<Option<Template>> {
        self.query_opt(
            "SELECT id, name, description, sections, auto_apply_rules, prompt, is_builtin, is_favorite, is_auto_run, created_at, slug
                 FROM templates
                 ORDER BY is_builtin DESC, name = 'General' DESC, created_at ASC, rowid ASC
                 LIMIT 1",
            [],
            template_from_row,
        )
    }

    pub fn delete_template(&self, id: &str) -> Result<()> {
        let conn = self.lock_conn()?;
        let is_builtin: bool = conn
            .query_row(
                "SELECT is_builtin FROM templates WHERE id = ?1",
                params![id],
                |row| row.get::<_, i32>(0).map(|v| v != 0),
            )
            .map_err(|_| NootleError::Other("Template not found".to_string()))?;
        if is_builtin {
            return Err(NootleError::Other(
                "Cannot delete built-in templates".to_string(),
            ));
        }
        // meetings.template_id references templates(id) with no ON DELETE
        // action on databases created after that column was added, so
        // detach meetings first or the delete trips the foreign key.
        let tx = conn.unchecked_transaction()?;
        tx.execute(
            "UPDATE meetings SET template_id = NULL WHERE template_id = ?1",
            params![id],
        )?;
        tx.execute("DELETE FROM templates WHERE id = ?1", params![id])?;
        tx.commit()?;
        Ok(())
    }

    pub fn update_template(&self, params: &UpdateTemplate) -> Result<Template> {
        let conn = self.lock_conn()?;
        let is_fav = params.is_favorite as i32;
        let is_auto = params.is_auto_run as i32;

        conn.execute(
            "UPDATE templates SET name = ?1, description = ?2, sections = ?3, auto_apply_rules = ?4, prompt = ?5, is_favorite = ?6, is_auto_run = ?7 WHERE id = ?8",
            rusqlite::params![params.name, params.description, params.sections, params.auto_apply_rules, params.prompt, is_fav, is_auto, params.id],
        )?;

        conn.query_row(
            "SELECT id, name, description, sections, auto_apply_rules, prompt, is_builtin, is_favorite, is_auto_run, created_at, slug
             FROM templates WHERE id = ?1",
            rusqlite::params![params.id],
            template_from_row,
        )
        .or_not_found(|| format!("Template not found: {}", params.id))
    }

    pub fn create_summary(&self, new: NewSummary) -> Result<Summary> {
        let conn = self.lock_conn()?;
        let id = uuid::Uuid::new_v4().to_string();
        let now = chrono::Utc::now().to_rfc3339();

        conn.execute(
            "INSERT INTO summaries (id, meeting_id, prompt_id, provider, model, content, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![id, new.meeting_id, new.template_id, new.provider, new.model, new.content, now],
        )?;

        Ok(Summary {
            id,
            meeting_id: new.meeting_id,
            template_id: new.template_id,
            provider: new.provider,
            model: new.model,
            content: new.content,
            created_at: now,
        })
    }

    pub fn get_summaries_for_meeting(&self, meeting_id: &str) -> Result<Vec<Summary>> {
        self.query_vec(
            "SELECT id, meeting_id, prompt_id, provider, model, content, created_at
             FROM summaries WHERE meeting_id = ?1 ORDER BY created_at DESC",
            params![meeting_id],
            summary_from_row,
        )
    }

    pub fn create_linear_ticket(&self, params: NewLinearTicket<'_>) -> Result<LinearTicket> {
        let conn = self.lock_conn()?;
        let id = uuid::Uuid::new_v4().to_string();
        let now = chrono::Utc::now().to_rfc3339();

        conn.execute(
            "INSERT INTO linear_tickets (id, summary_id, meeting_id, linear_issue_id, linear_issue_url, linear_identifier, title, team_id, project_id, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
            params![id, params.summary_id, params.meeting_id, params.linear_issue_id, params.linear_issue_url, params.linear_identifier, params.title, params.team_id, params.project_id, now],
        )?;

        Ok(LinearTicket {
            id,
            summary_id: params.summary_id.to_string(),
            meeting_id: params.meeting_id.to_string(),
            linear_issue_id: params.linear_issue_id.to_string(),
            linear_issue_url: params.linear_issue_url.to_string(),
            linear_identifier: params.linear_identifier.to_string(),
            title: params.title.to_string(),
            team_id: params.team_id.to_string(),
            project_id: params.project_id.map(|s| s.to_string()),
            created_at: now,
        })
    }

    pub fn get_linear_tickets(&self, meeting_id: &str) -> Result<Vec<LinearTicket>> {
        self.query_vec(
            "SELECT id, summary_id, meeting_id, linear_issue_id, linear_issue_url, linear_identifier, title, team_id, project_id, created_at
             FROM linear_tickets WHERE meeting_id = ?1 ORDER BY created_at DESC",
            params![meeting_id],
            |row| {
                Ok(LinearTicket {
                    id: row.get(0)?,
                    summary_id: row.get(1)?,
                    meeting_id: row.get(2)?,
                    linear_issue_id: row.get(3)?,
                    linear_issue_url: row.get(4)?,
                    linear_identifier: row.get(5)?,
                    title: row.get(6)?,
                    team_id: row.get(7)?,
                    project_id: row.get(8)?,
                    created_at: row.get(9)?,
                })
            },
        )
    }

    pub fn get_summary(&self, id: &str) -> Result<Summary> {
        self.query_opt(
            "SELECT id, meeting_id, prompt_id, provider, model, content, created_at
             FROM summaries WHERE id = ?1",
            params![id],
            summary_from_row,
        )
        .or_not_found(|| format!("Summary not found: {}", id))
    }

    // --- API Keys (stored in SQLite) ---

    pub fn store_api_key(&self, provider: &str, key: &str) -> Result<()> {
        let _sealing = self.sealing();
        self.exec(
            "INSERT INTO api_keys (provider, key_value) VALUES (?1, ?2)
             ON CONFLICT(provider) DO UPDATE SET key_value = excluded.key_value",
            params![provider, self.seal(key)?],
        )
    }

    pub fn get_api_key(&self, provider: &str) -> Result<Option<String>> {
        self.query_opt(
            "SELECT key_value FROM api_keys WHERE provider = ?1",
            params![provider],
            |row| row.get::<_, String>(0),
        )?
        .map(|stored| self.unseal(stored))
        .transpose()
    }

    pub fn delete_api_key(&self, provider: &str) -> Result<()> {
        self.exec(
            "DELETE FROM api_keys WHERE provider = ?1",
            params![provider],
        )
    }

    pub fn list_api_key_providers(&self) -> Result<Vec<String>> {
        self.query_vec(
            "SELECT provider FROM api_keys ORDER BY provider ASC",
            [],
            |row| row.get::<_, String>(0),
        )
    }

    // --- Linear Settings ---

    pub fn get_linear_setting(&self, key: &str) -> Result<Option<String>> {
        self.query_opt(
            "SELECT value FROM linear_settings WHERE key = ?1",
            params![key],
            |row| row.get::<_, String>(0),
        )?
        .map(|stored| self.unseal(stored))
        .transpose()
    }

    pub fn set_linear_setting(&self, key: &str, value: &str) -> Result<()> {
        let _sealing = self.sealing();
        let value = if key == "api_key" {
            self.seal(value)?
        } else {
            value.to_string()
        };
        self.exec(
            "INSERT INTO linear_settings (key, value) VALUES (?1, ?2)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            params![key, value],
        )
    }

    pub fn delete_linear_setting(&self, key: &str) -> Result<()> {
        self.exec("DELETE FROM linear_settings WHERE key = ?1", params![key])
    }

    // --- FTS5 Search ---

    pub fn search_transcripts(
        &self,
        query: &str,
        labels: &LabelFilter,
    ) -> Result<Vec<TranscriptSearchResult>> {
        let conn = self.lock_conn()?;
        // Sanitize for FTS5: escape internal double quotes and wrap as phrase
        let mut params: Vec<Box<dyn rusqlite::types::ToSql>> =
            vec![Box::new(format!("\"{}\"", query.replace('"', "\"\"")))];
        let mut sql = String::from(
            "SELECT t.meeting_id, m.title, t.speaker_label, t.text, t.start_ms, t.end_ms
             FROM transcripts_fts fts
             JOIN transcripts t ON t.rowid = fts.rowid
             JOIN meetings m ON m.id = t.meeting_id
             WHERE transcripts_fts MATCH ?1",
        );
        for condition in labels.conditions("m.id", &mut params) {
            sql.push_str(" AND ");
            sql.push_str(&condition);
        }
        sql.push_str(" ORDER BY fts.rank");
        let param_refs: Vec<&dyn rusqlite::types::ToSql> =
            params.iter().map(|p| p.as_ref()).collect();
        query_vec(&conn, &sql, param_refs.as_slice(), |row| {
            Ok(TranscriptSearchResult {
                meeting_id: row.get(0)?,
                meeting_title: row.get(1)?,
                speaker_label: row.get(2)?,
                text: row.get(3)?,
                start_ms: row.get(4)?,
                end_ms: row.get(5)?,
            })
        })
    }

    // --- Transcript Chunks & Embeddings ---

    pub fn insert_chunk(&self, chunk: &TranscriptChunk) -> Result<()> {
        self.exec(
            "INSERT INTO transcript_chunks (id, meeting_id, chunk_index, text, start_ms, end_ms, speaker_labels)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![
                chunk.id,
                chunk.meeting_id,
                chunk.chunk_index,
                chunk.text,
                chunk.start_ms,
                chunk.end_ms,
                chunk.speaker_labels
            ],
        )
    }

    /// Writes a meeting's chunks and their embeddings in one transaction, so
    /// a failure part-way can't leave a half-built index that looks done.
    pub fn insert_embedded_chunks(&self, chunks: &[(TranscriptChunk, Vec<f32>)]) -> Result<()> {
        let mut conn = self.lock_conn()?;
        let tx = conn.transaction()?;
        {
            let mut insert_chunk = tx.prepare_cached(
                "INSERT INTO transcript_chunks (id, meeting_id, chunk_index, text, start_ms, end_ms, speaker_labels)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            )?;
            let mut insert_embedding = tx.prepare_cached(
                "INSERT INTO chunk_embeddings (chunk_id, embedding) VALUES (?1, ?2)",
            )?;
            for (chunk, embedding) in chunks {
                insert_chunk.execute(params![
                    chunk.id,
                    chunk.meeting_id,
                    chunk.chunk_index,
                    chunk.text,
                    chunk.start_ms,
                    chunk.end_ms,
                    chunk.speaker_labels
                ])?;
                insert_embedding.execute(params![chunk.id, f32_slice_to_bytes(embedding)])?;
            }
        }
        tx.commit()?;
        Ok(())
    }

    pub fn insert_chunk_embedding(&self, chunk_id: &str, embedding: &[f32]) -> Result<()> {
        let bytes = f32_slice_to_bytes(embedding);
        self.exec(
            "INSERT INTO chunk_embeddings (chunk_id, embedding) VALUES (?1, ?2)",
            params![chunk_id, bytes],
        )
    }

    pub fn search_similar_chunks(
        &self,
        query_embedding: &[f32],
        limit: usize,
        filters: &AskFilters,
    ) -> Result<Vec<ChunkSearchResult>> {
        let conn = self.lock_conn()?;
        let mut params: Vec<Box<dyn rusqlite::types::ToSql>> = Vec::new();
        params.push(Box::new(f32_slice_to_bytes(query_embedding)));
        // Over-fetch 4x when filters are active so post-filter still yields enough results.
        // With strict filters on a small dataset, the caller may receive fewer than `limit` rows.
        let filtered =
            !filters.labels.is_empty() || filters.date_from.is_some() || filters.date_to.is_some();
        let k = if filtered { limit * 4 } else { limit };
        params.push(Box::new(k as i64));

        // First get KNN results from vec0, then join with metadata and apply filters.
        let mut sql = String::from(
            "SELECT ce.chunk_id, tc.meeting_id, m.title, tc.text, tc.start_ms, tc.end_ms, tc.speaker_labels, ce.distance
             FROM chunk_embeddings ce
             JOIN transcript_chunks tc ON tc.id = ce.chunk_id
             JOIN meetings m ON m.id = tc.meeting_id
             WHERE ce.embedding MATCH ?1
             AND ce.k = ?2",
        );
        push_meeting_filters(&mut sql, &mut params, filters);
        sql.push_str(&format!(
            " ORDER BY ce.distance LIMIT ?{}",
            params.len() + 1
        ));
        params.push(Box::new(limit as i64));
        query_chunks(&conn, &sql, &params)
    }

    /// Chunks matching any of `query`'s words, best BM25 match first. The
    /// `distance` field holds the BM25 rank (lower is better).
    pub fn search_chunks_by_keywords(
        &self,
        query: &str,
        limit: usize,
        filters: &AskFilters,
    ) -> Result<Vec<ChunkSearchResult>> {
        let Some(match_expr) = fts_any_terms(query) else {
            return Ok(Vec::new());
        };
        let conn = self.lock_conn()?;
        let mut params: Vec<Box<dyn rusqlite::types::ToSql>> = vec![Box::new(match_expr)];
        let mut sql = String::from(
            "SELECT tc.id, tc.meeting_id, m.title, tc.text, tc.start_ms, tc.end_ms, tc.speaker_labels, fts.rank
             FROM chunks_fts fts
             JOIN transcript_chunks tc ON tc.rowid = fts.rowid
             JOIN meetings m ON m.id = tc.meeting_id
             WHERE chunks_fts MATCH ?1",
        );
        push_meeting_filters(&mut sql, &mut params, filters);
        sql.push_str(&format!(" ORDER BY fts.rank LIMIT ?{}", params.len() + 1));
        params.push(Box::new(limit as i64));
        query_chunks(&conn, &sql, &params)
    }

    pub fn get_embedding_status(&self) -> Result<(u32, u32)> {
        let conn = self.lock_conn()?;

        let embedded_count: u32 = conn.query_row(
            "SELECT COUNT(DISTINCT tc.meeting_id) FROM transcript_chunks tc
             JOIN chunk_embeddings ce ON ce.chunk_id = tc.id",
            [],
            |row| row.get(0),
        )?;

        let total_meetings: u32 = conn.query_row(
            "SELECT COUNT(*) FROM meetings WHERE status IN ('transcribing', 'summarized', 'archived')",
            [],
            |row| row.get(0),
        )?;

        Ok((embedded_count, total_meetings))
    }

    pub fn has_meeting_chunks(&self, meeting_id: &str) -> Result<bool> {
        let conn = self.lock_conn()?;
        let count: u32 = conn.query_row(
            "SELECT COUNT(*) FROM transcript_chunks WHERE meeting_id = ?1",
            params![meeting_id],
            |row| row.get(0),
        )?;
        Ok(count > 0)
    }

    // ---- Knowledge base ----

    pub fn create_knowledge_source(
        &self,
        kind: &str,
        location: &str,
        name: &str,
        tags: &[String],
    ) -> Result<KnowledgeSource> {
        let conn = self.lock_conn()?;
        let id = uuid::Uuid::new_v4().to_string();
        let now = chrono::Utc::now().to_rfc3339();
        conn.execute(
            "INSERT INTO knowledge_sources (id, kind, location, name, tags, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![id, kind, location, name, serde_json::to_string(tags)?, now],
        )
        .map_err(|e| match e {
            rusqlite::Error::SqliteFailure(f, _)
                if f.code == rusqlite::ErrorCode::ConstraintViolation =>
            {
                NootleError::Other(format!("{location} is already in your knowledge base"))
            }
            e => e.into(),
        })?;
        Self::get_knowledge_source_with(&conn, &id)
    }

    pub fn list_knowledge_sources(&self) -> Result<Vec<KnowledgeSource>> {
        self.query_vec(
            &format!(
            "SELECT {KNOWLEDGE_SOURCE_COLUMNS} FROM knowledge_sources s ORDER BY s.name COLLATE NOCASE"
        ),
            [],
            knowledge_source_from_row,
        )
    }

    pub fn get_knowledge_source(&self, id: &str) -> Result<KnowledgeSource> {
        let conn = self.lock_conn()?;
        Self::get_knowledge_source_with(&conn, id)
    }

    fn get_knowledge_source_with(conn: &Connection, id: &str) -> Result<KnowledgeSource> {
        conn.query_row(
            &format!("SELECT {KNOWLEDGE_SOURCE_COLUMNS} FROM knowledge_sources s WHERE s.id = ?1"),
            params![id],
            knowledge_source_from_row,
        )
        .or_not_found(|| format!("Knowledge source {id} not found"))
    }

    pub fn update_knowledge_source_tags(&self, id: &str, tags: &[String]) -> Result<()> {
        let conn = self.lock_conn()?;
        let changed = conn.execute(
            "UPDATE knowledge_sources SET tags = ?1 WHERE id = ?2",
            params![serde_json::to_string(tags)?, id],
        )?;
        if changed == 0 {
            return Err(NootleError::Other(format!(
                "Knowledge source {id} not found"
            )));
        }
        Ok(())
    }

    /// Records an indexing pass starting ("indexing") or ending ("ready" or
    /// "error"); a finished pass also stamps `last_indexed_at`.
    pub fn set_knowledge_source_status(
        &self,
        id: &str,
        status: &str,
        error: Option<&str>,
    ) -> Result<()> {
        let finished = (status != "indexing").then(|| chrono::Utc::now().to_rfc3339());
        self.exec(
            "UPDATE knowledge_sources
             SET status = ?1, error = ?2, last_indexed_at = COALESCE(?3, last_indexed_at)
             WHERE id = ?4",
            params![status, error, finished, id],
        )
    }

    /// Deletes a source with its documents, passages and embeddings.
    pub fn delete_knowledge_source(&self, id: &str) -> Result<()> {
        let mut conn = self.lock_conn()?;
        let tx = conn.transaction()?;
        let document_ids: Vec<String> = tx
            .prepare("SELECT id FROM knowledge_documents WHERE source_id = ?1")?
            .query_map(params![id], |row| row.get(0))?
            .collect::<std::result::Result<_, _>>()?;
        for document_id in document_ids {
            Self::delete_knowledge_document_with(&tx, &document_id)?;
        }
        tx.execute("DELETE FROM knowledge_sources WHERE id = ?1", params![id])?;
        tx.commit()?;
        Ok(())
    }

    pub fn list_knowledge_documents(&self, source_id: &str) -> Result<Vec<KnowledgeDocument>> {
        self.query_vec(
            "SELECT d.id, d.source_id, d.location, d.title, d.kind, d.signature, d.content_hash,
                    d.indexed_at,
                    (SELECT COUNT(*) FROM knowledge_chunks kc WHERE kc.document_id = d.id)
             FROM knowledge_documents d WHERE d.source_id = ?1
             ORDER BY d.title COLLATE NOCASE",
            params![source_id],
            |row| {
                Ok(KnowledgeDocument {
                    id: row.get(0)?,
                    source_id: row.get(1)?,
                    location: row.get(2)?,
                    title: row.get(3)?,
                    kind: row.get(4)?,
                    signature: row.get(5)?,
                    content_hash: row.get(6)?,
                    indexed_at: row.get(7)?,
                    chunk_count: row.get(8)?,
                })
            },
        )
    }

    /// The location of a document, for opening it.
    pub fn get_knowledge_document_location(&self, id: &str) -> Result<(String, String)> {
        self.query_opt(
            "SELECT d.location, s.kind FROM knowledge_documents d
             JOIN knowledge_sources s ON s.id = d.source_id WHERE d.id = ?1",
            params![id],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .or_not_found(|| format!("Knowledge document {id} not found"))
    }

    /// Replaces a document's passages and embeddings (adding the document if
    /// it's new) in one transaction, so a search never sees half of it.
    pub fn replace_knowledge_document(
        &self,
        doc: &NewKnowledgeDocument,
        chunks: &[(NewKnowledgeChunk, Vec<f32>)],
    ) -> Result<String> {
        let NewKnowledgeDocument {
            source_id,
            location,
            title,
            kind,
            signature,
            content_hash,
        } = *doc;
        let mut conn = self.lock_conn()?;
        let tx = conn.transaction()?;
        if let Some(old_id) = tx
            .query_row(
                "SELECT id FROM knowledge_documents WHERE source_id = ?1 AND location = ?2",
                params![source_id, location],
                |row| row.get::<_, String>(0),
            )
            .optional()?
        {
            Self::delete_knowledge_document_with(&tx, &old_id)?;
        }
        let id = uuid::Uuid::new_v4().to_string();
        tx.execute(
            "INSERT INTO knowledge_documents
                 (id, source_id, location, title, kind, signature, content_hash, indexed_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
            params![
                id,
                source_id,
                location,
                title,
                kind,
                signature,
                content_hash,
                chrono::Utc::now().to_rfc3339()
            ],
        )?;
        {
            let mut insert_chunk = tx.prepare_cached(
                "INSERT INTO knowledge_chunks (id, document_id, chunk_index, locator, text)
                 VALUES (?1, ?2, ?3, ?4, ?5)",
            )?;
            let mut insert_embedding = tx.prepare_cached(
                "INSERT INTO knowledge_embeddings (chunk_id, embedding) VALUES (?1, ?2)",
            )?;
            for (i, (chunk, embedding)) in chunks.iter().enumerate() {
                let chunk_id = uuid::Uuid::new_v4().to_string();
                insert_chunk.execute(params![chunk_id, id, i as i64, chunk.locator, chunk.text])?;
                insert_embedding.execute(params![chunk_id, f32_slice_to_bytes(embedding)])?;
            }
        }
        tx.commit()?;
        Ok(id)
    }

    /// Notes that a document changed on disk without its content changing
    /// (it was touched or copied), so it isn't read again next pass.
    pub fn update_knowledge_document_signature(&self, id: &str, signature: &str) -> Result<()> {
        self.exec(
            "UPDATE knowledge_documents SET signature = ?1 WHERE id = ?2",
            params![signature, id],
        )
    }

    pub fn delete_knowledge_document(&self, id: &str) -> Result<()> {
        let mut conn = self.lock_conn()?;
        let tx = conn.transaction()?;
        Self::delete_knowledge_document_with(&tx, id)?;
        tx.commit()?;
        Ok(())
    }

    fn delete_knowledge_document_with(conn: &Connection, id: &str) -> Result<()> {
        conn.execute(
            "DELETE FROM knowledge_embeddings WHERE chunk_id IN (
                SELECT id FROM knowledge_chunks WHERE document_id = ?1
            )",
            params![id],
        )?;
        conn.execute(
            "DELETE FROM knowledge_chunks WHERE document_id = ?1",
            params![id],
        )?;
        conn.execute("DELETE FROM knowledge_documents WHERE id = ?1", params![id])?;
        Ok(())
    }

    /// Whether the knowledge base has anything to search.
    pub fn has_knowledge(&self) -> Result<bool> {
        let conn = self.lock_conn()?;
        Ok(conn.query_row(
            "SELECT EXISTS (SELECT 1 FROM knowledge_chunks)",
            [],
            |row| row.get(0),
        )?)
    }

    /// Every tag used on a knowledge source, alphabetically.
    pub fn list_knowledge_tags(&self) -> Result<Vec<String>> {
        self.query_vec(
            "SELECT DISTINCT json_each.value FROM knowledge_sources, json_each(knowledge_sources.tags)
             ORDER BY json_each.value COLLATE NOCASE",
            [],
            |row| row.get(0),
        )
    }

    /// Knowledge passages closest in meaning to `query_embedding`.
    pub fn search_knowledge_similar(
        &self,
        query_embedding: &[f32],
        limit: usize,
        tags: &[String],
        kinds: &[String],
    ) -> Result<Vec<KnowledgeHit>> {
        let conn = self.lock_conn()?;
        let mut params: Vec<Box<dyn rusqlite::types::ToSql>> =
            vec![Box::new(f32_slice_to_bytes(query_embedding))];
        // Over-fetch when filtering, as for meetings.
        let k = if tags.is_empty() && kinds.is_empty() {
            limit
        } else {
            limit * 4
        };
        params.push(Box::new(k as i64));
        let mut sql = format!(
            "SELECT {KNOWLEDGE_HIT_COLUMNS}, ke.distance
             FROM knowledge_embeddings ke
             JOIN knowledge_chunks kc ON kc.id = ke.chunk_id
             JOIN knowledge_documents d ON d.id = kc.document_id
             JOIN knowledge_sources s ON s.id = d.source_id
             WHERE ke.embedding MATCH ?1 AND ke.k = ?2"
        );
        push_knowledge_filters(&mut sql, &mut params, tags, kinds);
        sql.push_str(&format!(
            " ORDER BY ke.distance LIMIT ?{}",
            params.len() + 1
        ));
        params.push(Box::new(limit as i64));
        query_knowledge_hits(&conn, &sql, &params)
    }

    /// Knowledge passages matching any of `query`'s words, best BM25 first.
    pub fn search_knowledge_keywords(
        &self,
        query: &str,
        limit: usize,
        tags: &[String],
        kinds: &[String],
    ) -> Result<Vec<KnowledgeHit>> {
        let Some(match_expr) = fts_any_terms(query) else {
            return Ok(Vec::new());
        };
        let conn = self.lock_conn()?;
        let mut params: Vec<Box<dyn rusqlite::types::ToSql>> = vec![Box::new(match_expr)];
        let mut sql = format!(
            "SELECT {KNOWLEDGE_HIT_COLUMNS}, fts.rank
             FROM knowledge_fts fts
             JOIN knowledge_chunks kc ON kc.rowid = fts.rowid
             JOIN knowledge_documents d ON d.id = kc.document_id
             JOIN knowledge_sources s ON s.id = d.source_id
             WHERE knowledge_fts MATCH ?1"
        );
        push_knowledge_filters(&mut sql, &mut params, tags, kinds);
        sql.push_str(&format!(" ORDER BY fts.rank LIMIT ?{}", params.len() + 1));
        params.push(Box::new(limit as i64));
        query_knowledge_hits(&conn, &sql, &params)
    }

    pub fn save_meeting_calendar_context(
        &self,
        meeting_id: &str,
        context: &MeetingCalendarContext,
    ) -> Result<()> {
        self.exec(
            "INSERT OR REPLACE INTO meeting_calendar_context (meeting_id, title, attendees, agenda)
             VALUES (?1, ?2, ?3, ?4)",
            params![
                meeting_id,
                context.title,
                serde_json::to_string(&context.attendees)?,
                context.agenda
            ],
        )
    }

    pub fn get_meeting_calendar_context(
        &self,
        meeting_id: &str,
    ) -> Result<Option<MeetingCalendarContext>> {
        self.query_opt(
            "SELECT title, attendees, agenda FROM meeting_calendar_context WHERE meeting_id = ?1",
            params![meeting_id],
            |row| {
                Ok(MeetingCalendarContext {
                    title: row.get(0)?,
                    attendees: parse_tags(&row.get::<_, String>(1)?),
                    agenda: row.get(2)?,
                })
            },
        )
    }

    pub fn delete_meeting_chunks(&self, meeting_id: &str) -> Result<()> {
        let conn = self.lock_conn()?;
        Self::delete_meeting_chunks_with(&conn, meeting_id)
    }

    fn delete_meeting_chunks_with(conn: &Connection, meeting_id: &str) -> Result<()> {
        // Delete embeddings first (referencing chunks), then chunks
        conn.execute(
            "DELETE FROM chunk_embeddings WHERE chunk_id IN (
                SELECT id FROM transcript_chunks WHERE meeting_id = ?1
            )",
            params![meeting_id],
        )?;
        conn.execute(
            "DELETE FROM transcript_chunks WHERE meeting_id = ?1",
            params![meeting_id],
        )?;
        Ok(())
    }

    // --- Insights ---

    pub fn create_insight(&self, new: NewInsight) -> Result<Insight> {
        let conn = self.lock_conn()?;
        let id = uuid::Uuid::new_v4().to_string();
        let now = chrono::Utc::now().to_rfc3339();
        conn.execute(
            "INSERT INTO insights (id, meeting_id, type, content, context, transcript_start_ms, transcript_end_ms, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
            params![id, new.meeting_id, new.insight_type, new.content, new.context, new.transcript_start_ms, new.transcript_end_ms, now],
        )?;
        Ok(Insight {
            id,
            meeting_id: new.meeting_id,
            insight_type: new.insight_type,
            content: new.content,
            context: new.context,
            transcript_start_ms: new.transcript_start_ms,
            transcript_end_ms: new.transcript_end_ms,
            created_at: now,
        })
    }

    pub fn get_insights_for_meeting(&self, meeting_id: &str) -> Result<Vec<InsightWithActionItem>> {
        self.query_vec(
            &format!(
                "SELECT {INSIGHT_COLUMNS}
             FROM insights i
             LEFT JOIN action_items a ON a.insight_id = i.id
             LEFT JOIN meetings m ON m.id = i.meeting_id
             WHERE i.meeting_id = ?1
             ORDER BY i.transcript_start_ms ASC NULLS LAST, i.created_at ASC"
            ),
            params![meeting_id],
            insight_from_row,
        )
    }

    pub fn get_all_insights(
        &self,
        meeting_id: Option<&str>,
        insight_type: Option<&str>,
        status: Option<&str>,
        search: Option<&str>,
    ) -> Result<Vec<InsightWithActionItem>> {
        self.query_insights(meeting_id, insight_type, status, search, true)
    }

    /// The insights feed: every meeting's insights except the dismissed ones.
    pub fn get_insight_feed(
        &self,
        meeting_id: Option<&str>,
        insight_type: Option<&str>,
        status: Option<&str>,
        search: Option<&str>,
    ) -> Result<Vec<InsightWithActionItem>> {
        self.query_insights(meeting_id, insight_type, status, search, false)
    }

    fn query_insights(
        &self,
        meeting_id: Option<&str>,
        insight_type: Option<&str>,
        status: Option<&str>,
        search: Option<&str>,
        include_dismissed: bool,
    ) -> Result<Vec<InsightWithActionItem>> {
        let conn = self.lock_conn()?;
        let mut sql = format!(
            "SELECT {INSIGHT_COLUMNS}
             FROM insights i
             LEFT JOIN action_items a ON a.insight_id = i.id
             LEFT JOIN meetings m ON m.id = i.meeting_id"
        );
        let mut conditions: Vec<String> = Vec::new();
        if !include_dismissed {
            conditions.push("i.dismissed_at IS NULL".into());
        }
        let mut param_values: Vec<Box<dyn rusqlite::types::ToSql>> = Vec::new();

        if let Some(m) = meeting_id {
            conditions.push(format!("i.meeting_id = ?{}", param_values.len() + 1));
            param_values.push(Box::new(m.to_string()));
        }
        if let Some(t) = insight_type {
            conditions.push(format!("i.type = ?{}", param_values.len() + 1));
            param_values.push(Box::new(t.to_string()));
        }
        if let Some(s) = status {
            conditions.push(format!(
                "(a.status = ?{} OR a.status IS NULL)",
                param_values.len() + 1
            ));
            param_values.push(Box::new(s.to_string()));
        }
        if let Some(q) = search {
            // Sanitize for FTS5: escape internal double quotes and wrap as phrase
            let safe_query = format!("\"{}\"", q.replace('"', "\"\""));
            conditions.push(format!(
                "i.rowid IN (SELECT rowid FROM insights_fts WHERE insights_fts MATCH ?{})",
                param_values.len() + 1
            ));
            param_values.push(Box::new(safe_query));
        }
        if !conditions.is_empty() {
            sql.push_str(" WHERE ");
            sql.push_str(&conditions.join(" AND "));
        }
        sql.push_str(" ORDER BY CASE WHEN a.status = 'open' THEN 0 ELSE 1 END, a.due_date ASC NULLS LAST, i.created_at DESC");

        let param_refs: Vec<&dyn rusqlite::types::ToSql> =
            param_values.iter().map(|p| p.as_ref()).collect();
        query_vec(&conn, &sql, param_refs.as_slice(), insight_from_row)
    }

    pub fn get_insight_by_action_item(
        &self,
        action_item_id: &str,
    ) -> Result<InsightWithActionItem> {
        self.query_opt(
            &format!(
                "SELECT {INSIGHT_COLUMNS}
             FROM action_items a
             JOIN insights i ON i.id = a.insight_id
             LEFT JOIN meetings m ON m.id = i.meeting_id
             WHERE a.id = ?1"
            ),
            params![action_item_id],
            insight_from_row,
        )
        .or_not_found(|| format!("Action item not found: {}", action_item_id))
    }

    /// Clears insights from the insights feed, or brings them back. Returns how many changed.
    pub fn set_insights_dismissed(&self, ids: &[String], dismissed: bool) -> Result<usize> {
        let mut conn = self.lock_conn()?;
        let tx = conn.transaction()?;
        let mut stmt = tx.prepare(if dismissed {
            "UPDATE insights SET dismissed_at = datetime('now') WHERE id = ?1 AND dismissed_at IS NULL"
        } else {
            "UPDATE insights SET dismissed_at = NULL WHERE id = ?1 AND dismissed_at IS NOT NULL"
        })?;
        let mut changed = 0;
        for id in ids {
            changed += stmt.execute(params![id])?;
        }
        drop(stmt);
        tx.commit()?;
        Ok(changed)
    }

    /// The action item belonging to an insight, if it has one.
    pub fn get_action_item_id_for_insight(&self, insight_id: &str) -> Result<Option<String>> {
        self.query_opt(
            "SELECT id FROM action_items WHERE insight_id = ?1",
            params![insight_id],
            |row| row.get(0),
        )
    }

    pub fn delete_insights_for_meeting(&self, meeting_id: &str) -> Result<()> {
        self.exec(
            "DELETE FROM insights WHERE meeting_id = ?1",
            params![meeting_id],
        )
    }

    pub fn create_action_item(&self, new: NewActionItem) -> Result<ActionItem> {
        let conn = self.lock_conn()?;
        let id = uuid::Uuid::new_v4().to_string();
        let now = chrono::Utc::now().to_rfc3339();
        conn.execute(
            "INSERT INTO action_items (id, insight_id, assignee, due_date, status, updated_at)
             VALUES (?1, ?2, ?3, ?4, 'open', ?5)",
            params![id, new.insight_id, new.assignee, new.due_date, now],
        )?;
        Ok(ActionItem {
            id,
            insight_id: new.insight_id,
            assignee: new.assignee,
            due_date: new.due_date,
            status: "open".to_string(),
            linear_ticket_id: None,
            updated_at: now,
        })
    }

    pub fn update_action_item_status(&self, id: &str, status: &str) -> Result<()> {
        let now = chrono::Utc::now().to_rfc3339();
        self.exec(
            "UPDATE action_items SET status = ?1, updated_at = ?2 WHERE id = ?3",
            params![status, now, id],
        )
    }

    pub fn update_action_item(
        &self,
        id: &str,
        assignee: Option<&str>,
        due_date: Option<&str>,
    ) -> Result<()> {
        let now = chrono::Utc::now().to_rfc3339();
        self.exec(
            "UPDATE action_items SET assignee = ?1, due_date = ?2, updated_at = ?3 WHERE id = ?4",
            params![assignee, due_date, now, id],
        )
    }

    pub fn set_action_item_linear_ticket(&self, id: &str, linear_ticket_id: &str) -> Result<()> {
        let now = chrono::Utc::now().to_rfc3339();
        self.exec(
            "UPDATE action_items SET linear_ticket_id = ?1, updated_at = ?2 WHERE id = ?3",
            params![linear_ticket_id, now, id],
        )
    }

    // --- Commitments ---

    /// Every action item with an owner, from meetings that aren't archived,
    /// newest first, each with the latest moment that showed it done or
    /// slipped. `today` (YYYY-MM-DD) decides which open ones are past due.
    pub fn list_commitments(&self, today: &str) -> Result<Vec<Commitment>> {
        self.query_commitments(LATEST_EVIDENCE, "", None, today)
    }

    /// The commitments still to be done (open or slipped).
    pub fn pending_commitments(&self, today: &str) -> Result<Vec<Commitment>> {
        self.query_commitments(LATEST_EVIDENCE, "AND a.status = 'open'", None, today)
    }

    /// One commitment by its action item's ID; `None` if it has no owner.
    pub fn get_commitment(&self, id: &str, today: &str) -> Result<Option<Commitment>> {
        Ok(self
            .query_commitments(LATEST_EVIDENCE, "AND a.id = ?1", Some(id), today)?
            .pop())
    }

    /// Commitments from earlier meetings that `meeting_id` showed done or
    /// slipped, each with what this meeting showed.
    pub fn commitment_followups(&self, meeting_id: &str, today: &str) -> Result<Vec<Commitment>> {
        self.query_commitments(
            "JOIN commitment_evidence e ON e.action_item_id = a.id AND e.meeting_id = ?1",
            "",
            Some(meeting_id),
            today,
        )
    }

    /// Commitments joined to their evidence by `evidence_join`, narrowed by
    /// `filter`; `param` binds ?1 in either.
    fn query_commitments(
        &self,
        evidence_join: &str,
        filter: &str,
        param: Option<&str>,
        today: &str,
    ) -> Result<Vec<Commitment>> {
        // Meetings since each one, counted once per meeting rather than per row.
        let sql = format!(
            "WITH since AS (
                 SELECT id, RANK() OVER (ORDER BY start_time DESC) - 1 AS n
                 FROM meetings WHERE status != 'recording'
             )
             SELECT a.id, a.assignee, i.content, a.due_date, a.status, a.slipped_at IS NOT NULL,
                    i.meeting_id, m.title, m.start_time, i.transcript_start_ms,
                    COALESCE(since.n, 0),
                    e.meeting_id, em.title, em.start_time, e.verdict, e.timestamp_ms, e.quote
             FROM action_items a
             JOIN insights i ON i.id = a.insight_id
             JOIN meetings m ON m.id = i.meeting_id
             LEFT JOIN since ON since.id = m.id
             {evidence_join}
             LEFT JOIN meetings em ON em.id = e.meeting_id
             WHERE TRIM(COALESCE(a.assignee, '')) != '' AND m.status != 'archived' {filter}
             ORDER BY m.start_time DESC, i.transcript_start_ms ASC NULLS LAST"
        );
        let row_to_commitment = |row: &rusqlite::Row| -> rusqlite::Result<Commitment> {
            let status: String = row.get(4)?;
            let due_date: Option<String> = row.get(3)?;
            let evidence = match row.get::<_, Option<String>>(11)? {
                Some(meeting_id) => Some(CommitmentEvidence {
                    meeting_id,
                    meeting_title: row.get(12)?,
                    meeting_start_time: row.get(13)?,
                    verdict: row.get(14)?,
                    timestamp_ms: row.get(15)?,
                    quote: row.get(16)?,
                }),
                None => None,
            };
            Ok(Commitment {
                id: row.get(0)?,
                owner: row.get::<_, String>(1)?.trim().to_string(),
                content: row.get(2)?,
                status: crate::commitments::follow_through_status(
                    &status,
                    row.get(5)?,
                    due_date.as_deref(),
                    today,
                )
                .to_string(),
                due_date,
                meeting_id: row.get(6)?,
                meeting_title: row.get(7)?,
                meeting_start_time: row.get(8)?,
                transcript_start_ms: row.get(9)?,
                meetings_since: row.get(10)?,
                evidence,
            })
        };
        self.query_vec(&sql, rusqlite::params_from_iter(param), row_to_commitment)
    }

    /// Records what `meeting_id` showed about an open commitment: `done`
    /// closes it, `slipped` flags it. Returns false, recording nothing, when
    /// it's no longer open, so a check never overrides the user's own call.
    pub fn record_commitment_evidence(
        &self,
        action_item_id: &str,
        meeting_id: &str,
        verdict: &str,
        timestamp_ms: Option<i64>,
        quote: Option<&str>,
    ) -> Result<bool> {
        let mut conn = self.lock_conn()?;
        let tx = conn.transaction()?;
        let now = chrono::Utc::now().to_rfc3339();
        let update = if verdict == "done" {
            "UPDATE action_items SET status = 'done', updated_at = ?1 WHERE id = ?2 AND status = 'open'"
        } else {
            "UPDATE action_items SET slipped_at = ?1, updated_at = ?1 WHERE id = ?2 AND status = 'open'"
        };
        let changed = tx.execute(update, params![now, action_item_id])? > 0;
        if changed {
            tx.execute(
                "INSERT OR REPLACE INTO commitment_evidence
                     (action_item_id, meeting_id, verdict, timestamp_ms, quote, created_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
                params![
                    action_item_id,
                    meeting_id,
                    verdict,
                    timestamp_ms,
                    quote,
                    now
                ],
            )?;
        }
        tx.commit()?;
        Ok(changed)
    }

    /// Flags an action item as slipped, or clears the flag.
    pub fn set_action_item_slipped(&self, id: &str, slipped: bool) -> Result<()> {
        let now = chrono::Utc::now().to_rfc3339();
        self.exec(
            "UPDATE action_items SET slipped_at = ?1, updated_at = ?2 WHERE id = ?3",
            params![slipped.then_some(&now), now, id],
        )
    }

    /// A meeting's search passages by index, as (text, start, end).
    pub fn meeting_chunks(&self, meeting_id: &str) -> Result<Vec<(String, i64, i64)>> {
        let conn = self.lock_conn()?;
        let mut stmt = conn.prepare_cached(
            "SELECT text, start_ms, end_ms FROM transcript_chunks
             WHERE meeting_id = ?1 ORDER BY chunk_index",
        )?;
        let chunks = stmt
            .query_map(params![meeting_id], |row| {
                Ok((row.get(0)?, row.get(1)?, row.get(2)?))
            })?
            .collect::<std::result::Result<Vec<_>, _>>()?;
        Ok(chunks)
    }

    /// The `limit` passages of one meeting closest in meaning to
    /// `embedding`, as (chunk index, distance). A meeting holds few enough
    /// passages to compare against every one.
    pub fn meeting_chunks_similar(
        &self,
        meeting_id: &str,
        embedding: &[f32],
        limit: usize,
    ) -> Result<Vec<(i64, f64)>> {
        let conn = self.lock_conn()?;
        let mut stmt = conn.prepare_cached(
            "SELECT tc.chunk_index, vec_distance_l2(ce.embedding, ?1) AS distance
             FROM transcript_chunks tc
             JOIN chunk_embeddings ce ON ce.chunk_id = tc.id
             WHERE tc.meeting_id = ?2
             ORDER BY distance LIMIT ?3",
        )?;
        let hits = stmt
            .query_map(
                params![f32_slice_to_bytes(embedding), meeting_id, limit as i64],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )?
            .collect::<std::result::Result<Vec<_>, _>>()?;
        Ok(hits)
    }

    pub fn create_extraction_run(
        &self,
        meeting_id: &str,
        provider: &str,
        model: &str,
    ) -> Result<ExtractionRun> {
        let conn = self.lock_conn()?;
        let id = uuid::Uuid::new_v4().to_string();
        let now = chrono::Utc::now().to_rfc3339();
        conn.execute(
            "INSERT INTO extraction_runs (id, meeting_id, provider, model, status, created_at)
             VALUES (?1, ?2, ?3, ?4, 'running', ?5)",
            params![id, meeting_id, provider, model, now],
        )?;
        Ok(ExtractionRun {
            id,
            meeting_id: meeting_id.to_string(),
            provider: provider.to_string(),
            model: model.to_string(),
            status: "running".to_string(),
            created_at: now,
        })
    }

    pub fn update_extraction_run_status(&self, id: &str, status: &str) -> Result<()> {
        self.exec(
            "UPDATE extraction_runs SET status = ?1 WHERE id = ?2",
            params![status, id],
        )
    }

    // --- Insight Types ---

    pub fn list_insight_types(&self) -> Result<Vec<InsightType>> {
        self.query_vec(
            "SELECT id, name, slug, description, extraction_prompt, icon, has_action_fields, is_builtin, sort_order, created_at
             FROM insight_types ORDER BY sort_order ASC, created_at ASC",
            [],
            insight_type_from_row,
        )
    }

    pub fn get_insight_type(&self, id: &str) -> Result<InsightType> {
        self.list_insight_types()?
            .into_iter()
            .find(|t| t.id == id)
            .ok_or_else(|| NootleError::Other(format!("Insight type not found: {id}")))
    }

    pub fn create_insight_type(
        &self,
        name: &str,
        slug: &str,
        description: Option<&str>,
        extraction_prompt: &str,
        icon: &str,
        has_action_fields: bool,
    ) -> Result<InsightType> {
        let conn = self.lock_conn()?;
        let id = uuid::Uuid::new_v4().to_string();
        let now = chrono::Utc::now().to_rfc3339();
        let max_sort: i32 = conn.query_row(
            "SELECT COALESCE(MAX(sort_order), 0) FROM insight_types",
            [],
            |row| row.get(0),
        )?;
        conn.execute(
            "INSERT INTO insight_types (id, name, slug, description, extraction_prompt, icon, has_action_fields, is_builtin, sort_order, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 0, ?8, ?9)",
            params![id, name, slug, description, extraction_prompt, icon, has_action_fields as i32, max_sort + 1, now],
        )
        .map_err(|e| match e {
            rusqlite::Error::SqliteFailure(f, _)
                if f.code == rusqlite::ErrorCode::ConstraintViolation =>
            {
                NootleError::Other(format!("An insight type with slug '{slug}' already exists"))
            }
            other => NootleError::Database(other),
        })?;
        Ok(InsightType {
            id,
            name: name.to_string(),
            slug: slug.to_string(),
            description: description.map(|s| s.to_string()),
            extraction_prompt: extraction_prompt.to_string(),
            icon: icon.to_string(),
            has_action_fields,
            is_builtin: false,
            sort_order: max_sort + 1,
            created_at: now,
        })
    }

    pub fn update_insight_type(
        &self,
        id: &str,
        name: &str,
        description: Option<&str>,
        extraction_prompt: &str,
        icon: &str,
        has_action_fields: bool,
    ) -> Result<InsightType> {
        let conn = self.lock_conn()?;
        conn.execute(
            "UPDATE insight_types SET name = ?1, description = ?2, extraction_prompt = ?3, icon = ?4, has_action_fields = ?5 WHERE id = ?6",
            params![name, description, extraction_prompt, icon, has_action_fields as i32, id],
        )?;
        Ok(conn.query_row(
            "SELECT id, name, slug, description, extraction_prompt, icon, has_action_fields, is_builtin, sort_order, created_at
             FROM insight_types WHERE id = ?1",
            params![id],
            insight_type_from_row,
        )?)
    }

    pub fn delete_insight_type(&self, id: &str) -> Result<()> {
        let conn = self.lock_conn()?;
        let is_builtin: i32 = conn
            .query_row(
                "SELECT is_builtin FROM insight_types WHERE id = ?1",
                params![id],
                |row| row.get(0),
            )
            .map_err(|_| NootleError::Other(format!("Insight type not found: {}", id)))?;
        if is_builtin != 0 {
            return Err(NootleError::Other(
                "Cannot delete built-in insight types".into(),
            ));
        }
        conn.execute("DELETE FROM insight_types WHERE id = ?1", params![id])?;
        Ok(())
    }

    // --- App Settings ---

    pub fn get_setting(&self, key: &str) -> Result<Option<String>> {
        self.query_opt(
            "SELECT value FROM app_settings WHERE key = ?1",
            params![key],
            |row| row.get::<_, String>(0),
        )?
        .map(|stored| self.unseal(stored))
        .transpose()
    }

    /// Reads a "true"/"false" setting, falling back to `default` when unset.
    pub fn get_bool_setting(&self, key: &str, default: bool) -> bool {
        match self.get_setting(key) {
            Ok(Some(value)) => value != "false",
            _ => default,
        }
    }

    pub fn set_setting(&self, key: &str, value: &str) -> Result<()> {
        let _sealing = self.sealing();
        let value = if is_secret_setting(key) {
            self.seal(value)?
        } else {
            value.to_string()
        };
        self.exec(
            "INSERT OR REPLACE INTO app_settings (key, value) VALUES (?1, ?2)",
            params![key, value],
        )
    }

    pub fn delete_setting(&self, key: &str) -> Result<()> {
        self.exec("DELETE FROM app_settings WHERE key = ?1", params![key])
    }

    // --- Meeting Coach ---

    pub fn get_coach_tip(&self, meeting_id: &str) -> Result<Option<String>> {
        self.query_opt(
            "SELECT tip FROM coach_tips WHERE meeting_id = ?1",
            params![meeting_id],
            |row| row.get(0),
        )
    }

    pub fn save_coach_tip(&self, meeting_id: &str, tip: &str) -> Result<()> {
        self.exec(
            "INSERT OR REPLACE INTO coach_tips (meeting_id, tip) VALUES (?1, ?2)",
            params![meeting_id, tip],
        )
    }

    // --- Chat Conversations ---

    pub fn create_chat_conversation(&self) -> Result<ChatConversation> {
        let conn = self.lock_conn()?;
        let id = uuid::Uuid::new_v4().to_string();
        let now = chrono::Utc::now().to_rfc3339();
        conn.execute(
            "INSERT INTO chat_conversations (id, title, created_at, updated_at) VALUES (?1, 'New Conversation', ?2, ?2)",
            params![id, now],
        )?;
        Ok(ChatConversation {
            id,
            title: "New Conversation".into(),
            created_at: now.clone(),
            updated_at: now,
        })
    }

    pub fn list_chat_conversations(&self) -> Result<Vec<ChatConversation>> {
        self.query_vec(
            "SELECT id, title, created_at, updated_at FROM chat_conversations ORDER BY updated_at DESC",
            [],
            chat_conversation_from_row,
        )
    }

    pub fn get_chat_conversation(&self, id: &str) -> Result<ChatConversation> {
        self.query_opt(
            "SELECT id, title, created_at, updated_at FROM chat_conversations WHERE id = ?1",
            params![id],
            chat_conversation_from_row,
        )
        .or_not_found(|| format!("Conversation not found: {id}"))
    }

    pub fn update_chat_conversation_title(&self, id: &str, title: &str) -> Result<()> {
        self.exec(
            "UPDATE chat_conversations SET title = ?1 WHERE id = ?2",
            params![title, id],
        )
    }

    pub fn touch_chat_conversation(&self, id: &str) -> Result<()> {
        let now = chrono::Utc::now().to_rfc3339();
        self.exec(
            "UPDATE chat_conversations SET updated_at = ?1 WHERE id = ?2",
            params![now, id],
        )
    }

    pub fn delete_chat_conversation(&self, id: &str) -> Result<()> {
        self.exec("DELETE FROM chat_conversations WHERE id = ?1", params![id])
    }

    pub fn delete_chat_message(&self, id: &str) -> Result<()> {
        self.exec("DELETE FROM chat_messages WHERE id = ?1", params![id])
    }

    pub fn create_chat_message(
        &self,
        conversation_id: &str,
        role: &str,
        content: &str,
        sources_json: Option<&str>,
        actions_json: Option<&str>,
    ) -> Result<ChatMessage> {
        let conn = self.lock_conn()?;
        let id = uuid::Uuid::new_v4().to_string();
        let now = chrono::Utc::now().to_rfc3339();
        conn.execute(
            "INSERT INTO chat_messages (id, conversation_id, role, content, sources_json, actions_json, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![id, conversation_id, role, content, sources_json, actions_json, now],
        )?;
        Ok(ChatMessage {
            id,
            conversation_id: conversation_id.to_string(),
            role: role.to_string(),
            content: content.to_string(),
            sources_json: sources_json.map(|s| s.to_string()),
            actions_json: actions_json.map(|s| s.to_string()),
            created_at: now,
        })
    }

    pub fn list_chat_messages(&self, conversation_id: &str) -> Result<Vec<ChatMessage>> {
        self.query_vec(
            "SELECT id, conversation_id, role, content, sources_json, actions_json, created_at FROM chat_messages WHERE conversation_id = ?1 ORDER BY created_at ASC",
            params![conversation_id],
            |row| {
                Ok(ChatMessage {
                    id: row.get(0)?,
                    conversation_id: row.get(1)?,
                    role: row.get(2)?,
                    content: row.get(3)?,
                    sources_json: row.get(4)?,
                    actions_json: row.get(5)?,
                    created_at: row.get(6)?,
                })
            },
        )
    }

    // --- Meeting chat ---

    /// Adds messages to the end of a meeting's Ask Nootle conversation, all or none.
    pub fn append_meeting_chat(&self, meeting_id: &str, rows: &[MeetingChatRow]) -> Result<()> {
        let mut conn = self.lock_conn()?;
        let tx = conn.transaction()?;
        let now = chrono::Utc::now().to_rfc3339();
        for row in rows {
            tx.execute(
                "INSERT INTO meeting_chat_messages (meeting_id, role, content, actions_json, created_at) VALUES (?1, ?2, ?3, ?4, ?5)",
                params![meeting_id, row.role, row.content, row.actions_json, now],
            )?;
        }
        tx.commit()?;
        Ok(())
    }

    /// A meeting's Ask Nootle conversation, oldest first.
    pub fn list_meeting_chat(&self, meeting_id: &str) -> Result<Vec<MeetingChatRow>> {
        self.query_vec(
            "SELECT role, content, actions_json FROM meeting_chat_messages WHERE meeting_id = ?1 ORDER BY id",
            params![meeting_id],
            |row| {
                Ok(MeetingChatRow {
                    role: row.get(0)?,
                    content: row.get(1)?,
                    actions_json: row.get(2)?,
                })
            },
        )
    }

    /// The saved reply, in a meeting's chat or the library-wide one, whose
    /// actions hold the pending send `id`.
    pub fn find_chat_actions(&self, id: &str) -> Result<Option<StoredChatActions>> {
        if id.is_empty() || !id.chars().all(|c| c.is_ascii_alphanumeric()) {
            return Ok(None);
        }
        let holds = format!("%\"id\":\"{id}\"%");
        let conn = self.lock_conn()?;
        let in_meeting = conn
            .query_row(
                "SELECT id, actions_json FROM meeting_chat_messages WHERE actions_json LIKE ?1",
                params![holds],
                |row| {
                    Ok(StoredChatActions {
                        row: ChatActionsRow::Meeting(row.get(0)?),
                        actions_json: row.get(1)?,
                    })
                },
            )
            .optional()?;
        if in_meeting.is_some() {
            return Ok(in_meeting);
        }
        Ok(conn
            .query_row(
                "SELECT id, actions_json FROM chat_messages WHERE actions_json LIKE ?1",
                params![holds],
                |row| {
                    Ok(StoredChatActions {
                        row: ChatActionsRow::Library(row.get(0)?),
                        actions_json: row.get(1)?,
                    })
                },
            )
            .optional()?)
    }

    pub fn save_chat_actions(&self, stored: &StoredChatActions, actions_json: &str) -> Result<()> {
        match &stored.row {
            ChatActionsRow::Meeting(id) => self.exec(
                "UPDATE meeting_chat_messages SET actions_json = ?1 WHERE id = ?2",
                params![actions_json, id],
            ),
            ChatActionsRow::Library(id) => self.exec(
                "UPDATE chat_messages SET actions_json = ?1 WHERE id = ?2",
                params![actions_json, id],
            ),
        }
    }

    pub fn clear_meeting_chat(&self, meeting_id: &str) -> Result<()> {
        self.exec(
            "DELETE FROM meeting_chat_messages WHERE meeting_id = ?1",
            params![meeting_id],
        )
    }

    // --- Meeting Analytics ---

    pub fn save_speaker_analytics(
        &self,
        meeting_id: &str,
        analytics: &[SpeakerAnalytics],
    ) -> Result<()> {
        let mut conn = self.lock_conn()?;
        let tx = conn.transaction()?;
        tx.execute(
            "DELETE FROM meeting_analytics WHERE meeting_id = ?1",
            params![meeting_id],
        )?;
        for a in analytics {
            tx.execute(
                "INSERT INTO meeting_analytics (id, meeting_id, speaker_label, talk_time_ms, turn_count, interruption_count, avg_turn_length_ms, longest_monologue_ms) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
                params![a.id, a.meeting_id, a.speaker_label, a.talk_time_ms, a.turn_count, a.interruption_count, a.avg_turn_length_ms, a.longest_monologue_ms],
            )?;
        }
        tx.commit()?;
        Ok(())
    }

    pub fn get_speaker_analytics(&self, meeting_id: &str) -> Result<Vec<SpeakerAnalytics>> {
        self.query_vec(
            "SELECT id, meeting_id, speaker_label, talk_time_ms, turn_count, interruption_count, avg_turn_length_ms, longest_monologue_ms FROM meeting_analytics WHERE meeting_id = ?1",
            params![meeting_id],
            |row| {
                Ok(SpeakerAnalytics {
                    id: row.get(0)?,
                    meeting_id: row.get(1)?,
                    speaker_label: row.get(2)?,
                    talk_time_ms: row.get(3)?,
                    turn_count: row.get(4)?,
                    interruption_count: row.get(5)?,
                    avg_turn_length_ms: row.get(6)?,
                    longest_monologue_ms: row.get(7)?,
                })
            },
        )
    }

    pub fn save_sentiment_segments(
        &self,
        meeting_id: &str,
        segments: &[SentimentSegment],
    ) -> Result<()> {
        let mut conn = self.lock_conn()?;
        let tx = conn.transaction()?;
        tx.execute(
            "DELETE FROM sentiment_segments WHERE meeting_id = ?1",
            params![meeting_id],
        )?;
        for s in segments {
            tx.execute(
                "INSERT INTO sentiment_segments (id, meeting_id, start_ms, end_ms, sentiment, score) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
                params![s.id, s.meeting_id, s.start_ms, s.end_ms, s.sentiment, s.score],
            )?;
        }
        tx.commit()?;
        Ok(())
    }

    pub fn get_sentiment_segments(&self, meeting_id: &str) -> Result<Vec<SentimentSegment>> {
        self.query_vec(
            "SELECT id, meeting_id, start_ms, end_ms, sentiment, score FROM sentiment_segments WHERE meeting_id = ?1 ORDER BY start_ms",
            params![meeting_id],
            |row| {
                Ok(SentimentSegment {
                    id: row.get(0)?,
                    meeting_id: row.get(1)?,
                    start_ms: row.get(2)?,
                    end_ms: row.get(3)?,
                    sentiment: row.get(4)?,
                    score: row.get(5)?,
                })
            },
        )
    }

    pub fn save_engagement(&self, engagement: &MeetingEngagement) -> Result<()> {
        self.exec(
            "INSERT OR REPLACE INTO meeting_engagement (id, meeting_id, engagement_level, participation_balance, question_count, back_and_forth_ratio) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![engagement.id, engagement.meeting_id, engagement.engagement_level, engagement.participation_balance, engagement.question_count, engagement.back_and_forth_ratio],
        )
    }

    pub fn get_engagement(&self, meeting_id: &str) -> Result<Option<MeetingEngagement>> {
        let conn = self.lock_conn()?;
        let mut stmt = conn.prepare(
            "SELECT id, meeting_id, engagement_level, participation_balance, question_count, back_and_forth_ratio FROM meeting_engagement WHERE meeting_id = ?1"
        )?;
        let result = stmt.query_row(params![meeting_id], |row| {
            Ok(MeetingEngagement {
                id: row.get(0)?,
                meeting_id: row.get(1)?,
                engagement_level: row.get(2)?,
                participation_balance: row.get(3)?,
                question_count: row.get(4)?,
                back_and_forth_ratio: row.get(5)?,
            })
        });
        Ok(result.optional()?)
    }

    pub fn create_integration(
        &self,
        integration_type: &str,
        name: &str,
        credentials_json: &str,
    ) -> Result<Integration> {
        let _sealing = self.sealing();
        let stored = self.seal(credentials_json)?;
        let conn = self.lock_conn()?;
        let id = uuid::Uuid::new_v4().to_string();
        let now = chrono::Utc::now().to_rfc3339();

        conn.execute(
            "INSERT INTO integrations (id, integration_type, name, credentials_json, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5)",
            params![id, integration_type, name, stored, now],
        )?;

        Ok(Integration {
            id,
            integration_type: integration_type.to_string(),
            name: name.to_string(),
            credentials_json: credentials_json.to_string(),
            created_at: now,
        })
    }

    pub fn get_integration(&self, id: &str) -> Result<Integration> {
        self.query_opt(
            "SELECT id, integration_type, name, credentials_json, created_at
             FROM integrations WHERE id = ?1",
            params![id],
            integration_from_row,
        )
        .or_not_found(|| format!("Integration not found: {}", id))
        .and_then(|integration| self.unsealed(integration))
    }

    pub fn list_integrations(&self) -> Result<Vec<Integration>> {
        self.query_vec(
            "SELECT id, integration_type, name, credentials_json, created_at
             FROM integrations ORDER BY created_at DESC",
            [],
            integration_from_row,
        )?
        .into_iter()
        .map(|integration| self.unsealed(integration))
        .collect()
    }

    pub fn list_integrations_safe(&self) -> Result<Vec<Integration>> {
        Ok(self
            .list_integrations()?
            .into_iter()
            .map(Integration::redacted)
            .collect())
    }

    pub fn update_integration(
        &self,
        id: &str,
        name: &str,
        credentials_json: &str,
    ) -> Result<Integration> {
        {
            let _sealing = self.sealing();
            self.exec(
                "UPDATE integrations SET name = ?1, credentials_json = ?2 WHERE id = ?3",
                params![name, self.seal(credentials_json)?, id],
            )?;
        }
        self.get_integration(id)
    }

    pub fn delete_integration(&self, id: &str) -> Result<()> {
        let conn = self.lock_conn()?;
        conn.execute(
            "DELETE FROM workflow_runs WHERE workflow_id IN (SELECT id FROM workflows WHERE integration_id = ?1)",
            params![id],
        )?;
        conn.execute(
            "DELETE FROM workflows WHERE integration_id = ?1",
            params![id],
        )?;
        conn.execute("DELETE FROM integrations WHERE id = ?1", params![id])?;
        Ok(())
    }

    pub fn get_integration_by_type(&self, integration_type: &str) -> Result<Option<Integration>> {
        self.query_opt(
            "SELECT id, integration_type, name, credentials_json, created_at
             FROM integrations WHERE integration_type = ?1
             ORDER BY created_at DESC LIMIT 1",
            params![integration_type],
            integration_from_row,
        )?
        .map(|integration| self.unsealed(integration))
        .transpose()
    }

    /// Replaces the credentials of the integration of this type, or creates
    /// one. Used by sign-in flows, which connect at most one per type.
    pub fn upsert_integration_by_type(
        &self,
        integration_type: &str,
        name: &str,
        credentials_json: &str,
    ) -> Result<Integration> {
        match self.get_integration_by_type(integration_type)? {
            Some(existing) => self.update_integration(&existing.id, name, credentials_json),
            None => self.create_integration(integration_type, name, credentials_json),
        }
    }

    pub fn create_workflow(
        &self,
        name: &str,
        description: Option<&str>,
        icon: Option<&str>,
        integration_id: &str,
        action_type: &str,
        config_json: &str,
    ) -> Result<Workflow> {
        let conn = self.lock_conn()?;
        let id = uuid::Uuid::new_v4().to_string();
        let now = chrono::Utc::now().to_rfc3339();

        conn.execute(
            "INSERT INTO workflows (id, name, description, icon, integration_id, action_type, config_json, is_enabled, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 1, ?8)",
            params![id, name, description, icon, integration_id, action_type, config_json, now],
        )?;

        Ok(Workflow {
            id,
            name: name.to_string(),
            description: description.map(|s| s.to_string()),
            icon: icon.map(|s| s.to_string()),
            integration_id: integration_id.to_string(),
            action_type: action_type.to_string(),
            config_json: config_json.to_string(),
            is_enabled: true,
            created_at: now,
        })
    }

    pub fn get_workflow(&self, id: &str) -> Result<Workflow> {
        self.query_opt(
            "SELECT id, name, description, icon, integration_id, action_type, config_json, is_enabled, created_at
             FROM workflows WHERE id = ?1",
            params![id],
            workflow_from_row,
        )
        .or_not_found(|| format!("Workflow not found: {}", id))
    }

    pub fn list_workflows(&self) -> Result<Vec<Workflow>> {
        self.query_vec(
            "SELECT id, name, description, icon, integration_id, action_type, config_json, is_enabled, created_at
             FROM workflows ORDER BY created_at DESC",
            [],
            workflow_from_row,
        )
    }

    #[allow(clippy::too_many_arguments)]
    pub fn update_workflow(
        &self,
        id: &str,
        name: &str,
        description: Option<&str>,
        icon: Option<&str>,
        integration_id: &str,
        action_type: &str,
        config_json: &str,
        is_enabled: bool,
    ) -> Result<Workflow> {
        let conn = self.lock_conn()?;
        conn.execute(
            "UPDATE workflows SET name = ?1, description = ?2, icon = ?3, integration_id = ?4, action_type = ?5, config_json = ?6, is_enabled = ?7 WHERE id = ?8",
            params![
                name,
                description,
                icon,
                integration_id,
                action_type,
                config_json,
                is_enabled as i32,
                id
            ],
        )?;

        conn.query_row(
            "SELECT id, name, description, icon, integration_id, action_type, config_json, is_enabled, created_at
             FROM workflows WHERE id = ?1",
            params![id],
            workflow_from_row,
        )
        .or_not_found(|| format!("Workflow not found: {}", id))
    }

    pub fn delete_workflow(&self, id: &str) -> Result<()> {
        self.exec("DELETE FROM workflows WHERE id = ?1", params![id])
    }

    pub fn create_workflow_run(&self, meeting_id: &str, workflow_id: &str) -> Result<WorkflowRun> {
        let conn = self.lock_conn()?;
        let id = uuid::Uuid::new_v4().to_string();
        let now = chrono::Utc::now().to_rfc3339();

        conn.execute(
            "INSERT INTO workflow_runs (id, meeting_id, workflow_id, status, started_at)
             VALUES (?1, ?2, ?3, 'pending', ?4)",
            params![id, meeting_id, workflow_id, now],
        )?;

        Ok(WorkflowRun {
            id,
            meeting_id: meeting_id.to_string(),
            workflow_id: workflow_id.to_string(),
            status: "pending".to_string(),
            result_json: None,
            error: None,
            started_at: now,
            completed_at: None,
            workflow_name: None,
            workflow_icon: None,
        })
    }

    pub fn get_workflow_run(&self, id: &str) -> Result<WorkflowRun> {
        self.query_opt(
            "SELECT wr.id, wr.meeting_id, wr.workflow_id, wr.status, wr.result_json, wr.error, wr.started_at, wr.completed_at, w.name, w.icon
             FROM workflow_runs wr
             LEFT JOIN workflows w ON w.id = wr.workflow_id
             WHERE wr.id = ?1",
            params![id],
            workflow_run_from_row,
        )
        .or_not_found(|| format!("WorkflowRun not found: {}", id))
    }

    pub fn update_workflow_run_status(
        &self,
        id: &str,
        status: &str,
        result_json: Option<&str>,
        error: Option<&str>,
    ) -> Result<()> {
        let conn = self.lock_conn()?;
        let completed_at = if status == "completed" || status == "failed" {
            Some(chrono::Utc::now().to_rfc3339())
        } else {
            None
        };

        conn.execute(
            "UPDATE workflow_runs SET status = ?1, result_json = ?2, error = ?3, completed_at = ?4 WHERE id = ?5",
            params![status, result_json, error, completed_at, id],
        )?;

        Ok(())
    }

    pub fn list_workflow_runs_for_meeting(&self, meeting_id: &str) -> Result<Vec<WorkflowRun>> {
        self.query_vec(
            "SELECT wr.id, wr.meeting_id, wr.workflow_id, wr.status, wr.result_json, wr.error, wr.started_at, wr.completed_at, w.name, w.icon
             FROM workflow_runs wr
             LEFT JOIN workflows w ON w.id = wr.workflow_id
             WHERE wr.meeting_id = ?1
             ORDER BY wr.started_at DESC",
            params![meeting_id],
            workflow_run_from_row,
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_meetings_whose_notes_mention_someone() {
        let db = Database::new_in_memory().unwrap();
        let new = |title: &str| NewMeeting {
            title: title.into(),
            calendar_event_id: None,
            template_id: None,
        };
        let kickoff = db.create_meeting(new("Kickoff")).unwrap();
        let review = db.create_meeting(new("Review")).unwrap();
        let other = db.create_meeting(new("Other")).unwrap();
        assert_eq!(
            mention_link("Ana (PM) 50%"),
            "/people?person=Ana%20%28PM%29%2050%25"
        );
        db.update_meeting_notes(
            &kickoff.id,
            &format!(
                "- Ask [@Ana (PM) 50%]({}) about it",
                mention_link("Ana (PM) 50%")
            ),
        )
        .unwrap();
        db.update_meeting_enriched_notes(
            &review.id,
            &format!(
                "[@Ana (PM) 50%]({}) owns this",
                mention_link("Ana (PM) 50%")
            ),
        )
        .unwrap();
        db.update_meeting_notes(
            &other.id,
            &format!(
                "Ana (PM) 50% was there, and [@Ana]({})",
                mention_link("Ana")
            ),
        )
        .unwrap();

        let mut ids: Vec<_> = db
            .meetings_mentioning("Ana (PM) 50%")
            .unwrap()
            .into_iter()
            .map(|m| m.id)
            .collect();
        ids.sort();
        let mut want = vec![kickoff.id, review.id];
        want.sort();
        assert_eq!(ids, want);
    }

    #[test]
    fn list_meetings_search_matches_title_or_transcript() {
        let db = Database::new_in_memory().unwrap();
        let new = |title: &str| NewMeeting {
            title: title.into(),
            calendar_event_id: None,
            template_id: None,
        };
        let pricing = db.create_meeting(new("Pricing review")).unwrap();
        let standup = db.create_meeting(new("Standup")).unwrap();
        db.create_meeting(new("Retro")).unwrap();
        db.create_transcript_segment(NewTranscriptSegment {
            meeting_id: standup.id.clone(),
            speaker_label: "You".into(),
            text: "Let's revisit pricing next week".into(),
            start_ms: 0,
            end_ms: 1_000,
            confidence: 1.0,
        })
        .unwrap();

        let mut ids: Vec<_> = db
            .list_meetings(Some("pricing"), false, &Default::default())
            .unwrap()
            .into_iter()
            .map(|m| m.id)
            .collect();
        ids.sort();
        let mut expected = vec![pricing.id, standup.id];
        expected.sort();
        assert_eq!(ids, expected);
        assert!(db
            .list_meetings(Some("100%"), false, &Default::default())
            .unwrap()
            .is_empty());
    }

    #[test]
    fn snapshots_are_listed_in_order_and_deleted_with_their_meeting() {
        let db = Database::new_in_memory().unwrap();
        let meeting = db
            .create_meeting(NewMeeting {
                title: "Review".into(),
                calendar_event_id: None,
                template_id: None,
            })
            .unwrap();
        let later = db
            .create_snapshot(&meeting.id, "/s/2.jpg", "Roadmap", 9_000)
            .unwrap();
        db.create_snapshot(&meeting.id, "/s/1.jpg", "Revenue", 3_000)
            .unwrap();
        let texts: Vec<_> = db
            .get_snapshots(&meeting.id)
            .unwrap()
            .into_iter()
            .map(|s| s.text)
            .collect();
        assert_eq!(texts, ["Revenue", "Roadmap"]);

        db.set_snapshot_recap(&later.id, "Sam walked through the roadmap.")
            .unwrap();
        let recaps: Vec<_> = db
            .get_snapshots(&meeting.id)
            .unwrap()
            .into_iter()
            .map(|s| s.recap)
            .collect();
        assert_eq!(
            recaps,
            [None, Some("Sam walked through the roadmap.".to_string())]
        );

        let removed = db.delete_snapshot(&later.id).unwrap().unwrap();
        assert_eq!(removed.image_path, "/s/2.jpg");
        assert!(db.delete_snapshot(&later.id).unwrap().is_none());

        db.delete_meeting(&meeting.id).unwrap();
        assert!(db.get_snapshots(&meeting.id).unwrap().is_empty());
    }

    #[test]
    fn annotations_resolve_delete_and_follow_their_meeting() {
        let db = Database::new_in_memory().unwrap();
        let meeting = db
            .create_meeting(NewMeeting {
                title: "Design review".into(),
                calendar_event_id: None,
                template_id: None,
            })
            .unwrap();
        let new = |start_ms: i64, body: &str| NewMeetingAnnotation {
            meeting_id: meeting.id.clone(),
            start_ms,
            end_ms: None,
            kind: AnnotationKind::Comment,
            body: body.into(),
            author: "claude-code".into(),
            by_user: false,
        };
        let later = db.add_meeting_annotation(new(9_000, "Later")).unwrap();
        db.add_meeting_annotation(new(3_000, "Earlier")).unwrap();
        let bodies: Vec<_> = db
            .get_meeting_annotations(&meeting.id)
            .unwrap()
            .into_iter()
            .map(|a| a.body)
            .collect();
        assert_eq!(bodies, ["Earlier", "Later"]);

        db.set_meeting_annotation_resolved(&later.id, true).unwrap();
        let resolved = db.get_meeting_annotations(&meeting.id).unwrap();
        assert!(resolved[1].resolved_at.is_some());
        db.set_meeting_annotation_resolved(&later.id, false)
            .unwrap();
        assert!(db.get_meeting_annotations(&meeting.id).unwrap()[1]
            .resolved_at
            .is_none());
        assert!(db.set_meeting_annotation_resolved("nope", true).is_err());

        db.delete_meeting_annotation(&later.id).unwrap();
        assert_eq!(db.get_meeting_annotations(&meeting.id).unwrap().len(), 1);
        db.delete_meeting(&meeting.id).unwrap();
        assert!(db.get_meeting_annotations(&meeting.id).unwrap().is_empty());
    }

    #[test]
    fn builtin_templates_are_seeded_once_by_slug() {
        let db = Database::new_in_memory().unwrap();
        let builtins = |db: &Database| -> Vec<Template> {
            db.list_templates()
                .unwrap()
                .into_iter()
                .filter(|t| t.is_builtin)
                .collect()
        };
        assert_eq!(builtins(&db).len(), 12);
        let email = builtins(&db)
            .into_iter()
            .find(|t| t.slug.as_deref() == Some("follow-up-email"))
            .unwrap();
        assert_eq!(email.name, "Follow-up Email");
        assert!(email.prompt.contains("\"Subject: ...\""));
        assert!(db.delete_template(&email.id).is_err());

        // Renamed, it keeps its slug, and opening again adds nothing.
        db.update_template(&UpdateTemplate {
            id: email.id.clone(),
            name: "Thank-you note".into(),
            description: email.description.clone(),
            sections: email.sections.clone(),
            auto_apply_rules: email.auto_apply_rules.clone(),
            prompt: email.prompt.clone(),
            is_favorite: false,
            is_auto_run: false,
        })
        .unwrap();
        db.initialize().unwrap();
        let after = builtins(&db);
        assert_eq!(after.len(), 12);
        let slugs: std::collections::HashSet<_> =
            after.iter().filter_map(|t| t.slug.clone()).collect();
        assert_eq!(slugs.len(), 12);
    }

    #[test]
    fn libraries_from_before_slugs_get_them_and_only_the_new_builtins() {
        let db = Database::new_in_memory().unwrap();
        {
            // As an older version left it: no slugs, one built-in renamed,
            // none of the follow-up templates, nor any later tables.
            let conn = db.lock_conn().unwrap();
            conn.execute_batch(
                "DROP INDEX idx_templates_slug;
                 UPDATE templates SET slug = NULL;
                 DELETE FROM templates WHERE name IN ('Follow-up Email', 'Project Update', 'Meeting Minutes', 'Sales Call');
                 UPDATE templates SET name = 'Weekly 1:1' WHERE name = '1-on-1';
                 ALTER TABLE templates DROP COLUMN slug;
                 DROP TABLE meeting_call_speakers;
                 ALTER TABLE insights DROP COLUMN dismissed_at;
                 ALTER TABLE chat_messages DROP COLUMN actions_json;
                 DROP TABLE connector_shares;
                 DROP TABLE speaker_renames;
                 DROP TABLE removed_people;
                 DROP TABLE meeting_chat_messages;
                 DROP TABLE share_revocations;
                 PRAGMA user_version = 10;",
            )
            .unwrap();
        }
        db.initialize().unwrap();
        let builtins: Vec<Template> = db
            .list_templates()
            .unwrap()
            .into_iter()
            .filter(|t| t.is_builtin)
            .collect();
        assert_eq!(builtins.len(), 12);
        let one_on_one = builtins
            .iter()
            .find(|t| t.slug.as_deref() == Some("one-on-one"))
            .unwrap();
        assert_eq!(one_on_one.name, "Weekly 1:1");
        assert!(builtins.iter().all(|t| t.slug.is_some()));
    }

    #[test]
    fn default_template_is_builtin_general() {
        let db = Database::new_in_memory().unwrap();
        let template = db.get_default_template().unwrap().unwrap();
        assert_eq!(template.name, "General");
        assert!(template.is_builtin);
    }

    fn raw(db: &Database, sql: &str) -> String {
        db.lock_conn()
            .unwrap()
            .query_row(sql, [], |row| row.get(0))
            .unwrap()
    }

    fn with_credentials() -> (Database, String) {
        let db = Database::new_in_memory().unwrap();
        db.store_api_key("openai", "sk-live-123").unwrap();
        db.set_linear_setting("api_key", "lin_api_456").unwrap();
        db.set_linear_setting("team_id", "TEAM").unwrap();
        db.set_setting("account_token", "acct-789").unwrap();
        db.set_setting("theme", "dark").unwrap();
        let id = db
            .create_integration("notion", "Notion", r#"{"token":"secret_abc"}"#)
            .unwrap()
            .id;
        (db, id)
    }

    const STORED: [&str; 4] = [
        "SELECT key_value FROM api_keys",
        "SELECT value FROM linear_settings WHERE key = 'api_key'",
        "SELECT value FROM app_settings WHERE key = 'account_token'",
        "SELECT credentials_json FROM integrations",
    ];

    #[test]
    fn protected_keys_are_sealed_on_disk_and_read_back_the_same() {
        let (db, id) = with_credentials();
        db.set_keys_protected(true).unwrap();
        db.store_api_key("anthropic", "sk-ant-1").unwrap();
        db.update_integration(&id, "Notion", r#"{"token":"secret_new"}"#)
            .unwrap();

        for sql in STORED {
            assert!(crate::vault::is_sealed(&raw(&db, sql)), "{sql}");
        }
        assert!(crate::vault::is_sealed(&raw(
            &db,
            "SELECT key_value FROM api_keys WHERE provider = 'anthropic'"
        )));
        assert_eq!(
            raw(
                &db,
                "SELECT value FROM linear_settings WHERE key = 'team_id'"
            ),
            "TEAM"
        );
        assert_eq!(
            raw(&db, "SELECT value FROM app_settings WHERE key = 'theme'"),
            "dark"
        );

        assert_eq!(db.get_api_key("openai").unwrap().unwrap(), "sk-live-123");
        assert_eq!(db.get_api_key("anthropic").unwrap().unwrap(), "sk-ant-1");
        assert_eq!(
            db.get_linear_setting("api_key").unwrap().unwrap(),
            "lin_api_456"
        );
        assert_eq!(
            db.get_setting("account_token").unwrap().unwrap(),
            "acct-789"
        );
        let expected = r#"{"token":"secret_new"}"#;
        assert_eq!(db.get_integration(&id).unwrap().credentials_json, expected);
        assert_eq!(
            db.list_integrations().unwrap()[0].credentials_json,
            expected
        );
        assert_eq!(
            db.get_integration_by_type("notion")
                .unwrap()
                .unwrap()
                .credentials_json,
            expected
        );
    }

    #[test]
    fn share_link_keys_and_tokens_are_sealed_too() {
        let (db, _) = with_credentials();
        let meeting = db
            .create_meeting(NewMeeting {
                title: "M".into(),
                calendar_event_id: None,
                template_id: None,
            })
            .unwrap();
        let share = MeetingShare {
            meeting_id: meeting.id.clone(),
            share_id: "s1".into(),
            url: "https://nootle.ai/s/s1#k".into(),
            key: "k".into(),
            token: "t".into(),
            include_transcript: false,
            ai_access: true,
            updated_at: String::new(),
        };
        db.save_meeting_share(share.clone()).unwrap();
        db.set_keys_protected(true).unwrap();
        for col in ["url", "key", "token"] {
            assert!(crate::vault::is_sealed(&raw(
                &db,
                &format!("SELECT {col} FROM meeting_shares")
            )));
        }
        let read = db.get_meeting_share(&meeting.id).unwrap().unwrap();
        assert_eq!(
            (read.url, read.key, read.token),
            (share.url, share.key, share.token)
        );
        assert_eq!(db.list_connector_meetings(false).unwrap()[0].key, "k");

        db.delete_meeting(&meeting.id).unwrap();
        assert_eq!(
            db.list_share_revocations().unwrap(),
            [("s1".to_string(), "t".to_string())]
        );
        db.set_keys_protected(false).unwrap();
        assert_eq!(raw(&db, "SELECT token FROM share_revocations"), "t");
    }

    #[test]
    fn turning_protection_off_puts_keys_back_as_they_were() {
        let (db, id) = with_credentials();
        db.set_keys_protected(true).unwrap();
        db.set_keys_protected(false).unwrap();

        assert!(!db.keys_protected());
        assert_eq!(raw(&db, STORED[0]), "sk-live-123");
        assert_eq!(raw(&db, STORED[1]), "lin_api_456");
        assert_eq!(raw(&db, STORED[2]), "acct-789");
        assert_eq!(raw(&db, STORED[3]), r#"{"token":"secret_abc"}"#);
        assert_eq!(
            db.get_integration(&id).unwrap().credentials_json,
            r#"{"token":"secret_abc"}"#
        );
    }

    /// Keys that keep nothing, as a Mac whose Keychain entry was deleted.
    struct LostKeys;
    impl crate::vault::KeyStore for LostKeys {
        fn load(&self) -> Result<Option<crate::vault::SealingKey>> {
            Ok(None)
        }
        fn save(&self, _: &crate::vault::SealingKey) -> Result<()> {
            Ok(())
        }
    }

    #[test]
    fn protection_stays_off_when_the_keychain_does_not_keep_the_key() {
        let db =
            Database::with_keys(Connection::open_in_memory().unwrap(), Box::new(LostKeys)).unwrap();
        db.store_api_key("openai", "sk-live-123").unwrap();

        assert!(db.set_keys_protected(true).is_err());
        assert!(!db.keys_protected());
        assert_eq!(raw(&db, STORED[0]), "sk-live-123");
    }

    #[test]
    fn a_lost_keychain_entry_never_locks_the_user_out() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("nootle.db");
        let path = path.to_str().unwrap();
        let id = {
            let db = Database::with_keys(
                Connection::open(path).unwrap(),
                Box::<crate::vault::MemoryKeys>::default(),
            )
            .unwrap();
            db.store_api_key("openai", "sk-live-123").unwrap();
            db.set_setting("account_token", "acct-789").unwrap();
            let id = db
                .create_integration("notion", "Notion", r#"{"token":"secret_abc"}"#)
                .unwrap()
                .id;
            db.set_keys_protected(true).unwrap();
            id
        };

        let db = Database::with_keys(Connection::open(path).unwrap(), Box::new(LostKeys)).unwrap();
        assert!(db.get_api_key("openai").is_err());
        assert!(db.store_api_key("openai", "sk-live-new").is_err());

        db.set_keys_protected(false).unwrap();
        assert_eq!(db.get_api_key("openai").unwrap(), None);
        assert_eq!(db.get_setting("account_token").unwrap(), None);
        assert_eq!(db.get_integration(&id).unwrap().credentials_json, "{}");
        db.store_api_key("openai", "sk-live-new").unwrap();
        assert_eq!(db.get_api_key("openai").unwrap().unwrap(), "sk-live-new");
    }
}
