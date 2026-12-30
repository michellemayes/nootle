use std::sync::Arc;

use rmcp::{
    handler::server::wrapper::Parameters, model::*, schemars, tool, tool_handler, tool_router,
    ErrorData as McpError, RoleServer, ServerHandler,
};
use serde_json::json;

use crate::automation::{
    self, InsightTypePatch, NewInsightTypeInput, NewTemplateInput, NewWorkflowInput, TemplatePatch,
    WorkflowPatch,
};
use crate::db::Database;
use crate::embedding::EmbeddingEngine;
use crate::error::NootleError;
use crate::llm::LlmRegistry;
use crate::ops;

/// Label (tag) filters for tools that return meetings.
#[derive(Debug, Default, serde::Deserialize, schemars::JsonSchema)]
pub struct LabelArgs {
    /// Only meetings with any of these labels (IDs or names, see list_labels)
    #[serde(
        default,
        alias = "label_id",
        alias = "label_ids",
        deserialize_with = "one_or_many"
    )]
    pub labels: Vec<String>,
    /// Leave out meetings with any of these labels (IDs or names)
    #[serde(default, deserialize_with = "one_or_many")]
    pub exclude_labels: Vec<String>,
}

impl LabelArgs {
    fn filter(&self, db: &Database) -> crate::error::Result<ops::LabelFilter> {
        Ok(ops::label_filter(db, &self.labels, &self.exclude_labels)?)
    }
}

/// A list, or a lone string as a list of one.
fn one_or_many<'de, D: serde::Deserializer<'de>>(d: D) -> Result<Vec<String>, D::Error> {
    #[derive(serde::Deserialize)]
    #[serde(untagged)]
    enum OneOrMany {
        One(String),
        Many(Vec<String>),
    }
    Ok(
        match <Option<OneOrMany> as serde::Deserialize>::deserialize(d)? {
            None => Vec::new(),
            Some(OneOrMany::One(one)) => vec![one],
            Some(OneOrMany::Many(many)) => many,
        },
    )
}

#[derive(Debug, serde::Deserialize, schemars::JsonSchema)]
pub struct ListMeetingsParams {
    /// Optional search query to filter meetings by title or transcript text
    #[serde(skip_serializing_if = "Option::is_none")]
    pub search: Option<String>,
    #[serde(flatten)]
    pub labels: LabelArgs,
    /// Include archived meetings
    #[serde(default)]
    pub include_archived: bool,
    /// From next_offset
    #[serde(default)]
    pub offset: usize,
}

#[derive(Debug, serde::Deserialize, schemars::JsonSchema)]
pub struct GetMeetingParams {
    /// The meeting ID to retrieve
    pub id: String,
    /// From transcript.next_offset
    #[serde(default)]
    pub transcript_offset: usize,
    /// Prefix each transcript line with its segment ID, for edit_transcript_segment
    #[serde(default)]
    pub include_segment_ids: bool,
}

#[derive(Debug, serde::Deserialize, schemars::JsonSchema)]
pub struct SearchTranscriptsParams {
    /// Full-text search query to match against transcript segments
    pub query: String,
    #[serde(flatten)]
    pub labels: LabelArgs,
    /// From next_offset
    #[serde(default)]
    pub offset: usize,
}

#[derive(Debug, serde::Deserialize, schemars::JsonSchema)]
pub struct RenameIntegrationParams {
    /// Integration ID
    pub id: String,
    /// New display name
    pub name: String,
}

#[derive(Debug, serde::Deserialize, schemars::JsonSchema)]
pub struct UpdateParams<P> {
    /// ID of the item to update
    pub id: String,
    /// Fields to change; omitted fields keep their current value
    #[serde(flatten)]
    pub patch: P,
}

#[derive(Debug, serde::Deserialize, schemars::JsonSchema)]
pub struct RunWorkflowParams {
    /// Workflow ID
    pub workflow_id: String,
    /// Meeting to run it against
    pub meeting_id: String,
    /// LLM provider for LLM-backed steps (source-template summaries, issue
    /// description prompts), e.g. "anthropic" or "ollama"
    #[serde(default)]
    pub llm_provider: Option<String>,
    /// Model ID for `llm_provider`
    #[serde(default)]
    pub llm_model: Option<String>,
}

#[derive(Debug, serde::Deserialize, schemars::JsonSchema)]
pub struct ListWorkflowRunsParams {
    /// Meeting ID
    pub meeting_id: String,
}

#[derive(Debug, serde::Deserialize, schemars::JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum DeleteKind {
    Integration,
    Workflow,
    Template,
    InsightType,
    Recipe,
    Label,
    DictionaryEntry,
    ScratchNote,
    Snapshot,
    Conversation,
}

#[derive(Debug, serde::Deserialize, schemars::JsonSchema)]
pub struct DeleteParams {
    /// What to delete
    pub kind: DeleteKind,
    /// ID of the item
    pub id: String,
}

#[derive(Debug, serde::Deserialize, schemars::JsonSchema)]
pub struct IdParams {
    /// ID of the item
    pub id: String,
}

#[derive(Debug, serde::Deserialize, schemars::JsonSchema)]
pub struct MeetingIdParams {
    /// Meeting ID
    pub meeting_id: String,
}

#[derive(Debug, serde::Deserialize, schemars::JsonSchema)]
pub struct MeetingPageParams {
    /// Meeting ID
    pub meeting_id: String,
    /// From next_offset
    #[serde(default)]
    pub offset: usize,
}

#[derive(Debug, serde::Deserialize, schemars::JsonSchema)]
pub struct UpdateMeetingParams {
    /// Meeting ID
    pub id: String,
    /// New title
    #[serde(default)]
    pub title: Option<String>,
    /// New status: recording, transcribing, summarized, or archived
    #[serde(default)]
    pub status: Option<String>,
    /// Summary template to summarize this meeting with; "" clears it so the
    /// auto-run templates apply
    #[serde(default)]
    pub template_id: Option<String>,
    /// Replacement for the user's notes (markdown)
    #[serde(default)]
    pub notes: Option<String>,
}

#[derive(Debug, serde::Deserialize, schemars::JsonSchema)]
pub struct ExportMeetingParams {
    /// Meeting ID
    pub meeting_id: String,
    /// md (summary, notes, and transcript), txt (transcript), srt, or vtt
    pub format: String,
}

#[derive(Debug, serde::Deserialize, schemars::JsonSchema)]
pub struct RenameSpeakerParams {
    /// Meeting ID
    pub meeting_id: String,
    /// Current speaker label, e.g. "Speaker 2"
    pub from: String,
    /// New name. If another speaker already has it, the two are merged.
    pub to: String,
}

#[derive(Debug, serde::Deserialize, schemars::JsonSchema)]
pub struct EditSegmentParams {
    /// Transcript segment ID (get_meeting with include_segment_ids shows them)
    pub segment_id: String,
    /// Corrected text for the segment
    pub text: String,
}

#[derive(Debug, serde::Deserialize, schemars::JsonSchema)]
pub struct SaveLabelParams {
    /// Label to update. Omit to create one.
    #[serde(default)]
    pub id: Option<String>,
    /// Unique name; required to create
    #[serde(default)]
    pub name: Option<String>,
    /// Hex color, e.g. "#4f46e5"; required to create
    #[serde(default)]
    pub color: Option<String>,
    /// Icon name; "" removes it
    #[serde(default)]
    pub icon: Option<String>,
}

#[derive(Debug, serde::Deserialize, schemars::JsonSchema)]
pub struct UpdateMeetingLabelsParams {
    /// Meeting ID
    pub meeting_id: String,
    /// Label IDs to add
    #[serde(default)]
    pub add: Vec<String>,
    /// Label IDs to remove
    #[serde(default)]
    pub remove: Vec<String>,
}

#[derive(Debug, serde::Deserialize, schemars::JsonSchema)]
pub struct AddScratchNoteParams {
    /// Meeting ID
    pub meeting_id: String,
    /// Note text
    pub content: String,
    /// Time into the meeting the note refers to, in milliseconds
    #[serde(default)]
    pub timestamp_ms: i64,
}

#[derive(Debug, serde::Deserialize, schemars::JsonSchema)]
pub struct AddAnnotationParams {
    /// Meeting ID
    pub meeting_id: String,
    /// Time into the meeting it refers to, in milliseconds (transcript lines'
    /// [HH:MM:SS.mmm] timestamps)
    pub start_ms: i64,
    /// End of the highlighted range, in milliseconds; omit for a moment
    #[serde(default)]
    pub end_ms: Option<i64>,
    pub kind: crate::db::AnnotationKind,
    /// Markdown, up to 4000 characters
    pub body: String,
}

#[derive(Debug, serde::Deserialize, schemars::JsonSchema)]
pub struct ResolveAnnotationParams {
    /// Annotation ID
    pub id: String,
    /// False to reopen it
    #[serde(default = "default_true")]
    pub resolved: bool,
}

fn default_true() -> bool {
    true
}

#[derive(Debug, serde::Deserialize, schemars::JsonSchema)]
pub struct SaveDictionaryEntryParams {
    /// Entry to update. Omit to add the term, or merge the variants into the
    /// term's existing entry.
    #[serde(default)]
    pub id: Option<String>,
    /// Correct spelling, e.g. "Kubernetes"
    pub term: String,
    /// Ways transcription gets it wrong, e.g. ["cooper netties"]. With id,
    /// replaces the entry's variants; omit to keep them.
    #[serde(default)]
    pub misheard: Option<Vec<String>>,
}

#[derive(Debug, serde::Deserialize, schemars::JsonSchema)]
pub struct ListInsightsParams {
    /// Only this meeting's insights
    #[serde(default)]
    pub meeting_id: Option<String>,
    /// Only this insight type slug, e.g. "action_item" or "decision"
    #[serde(default)]
    pub insight_type: Option<String>,
    /// Only action items with this status: open, done, or cancelled
    #[serde(default)]
    pub status: Option<String>,
    /// Only insights whose text contains this
    #[serde(default)]
    pub search: Option<String>,
    /// Also return dismissed insights
    #[serde(default)]
    pub include_dismissed: bool,
    /// From next_offset
    #[serde(default)]
    pub offset: usize,
}

#[derive(Debug, serde::Deserialize, schemars::JsonSchema)]
pub struct DismissInsightsParams {
    /// Insight IDs (`id` in list_insights)
    pub ids: Vec<String>,
    /// false brings them back
    #[serde(default = "default_true")]
    pub dismissed: bool,
}

#[derive(Debug, serde::Deserialize, schemars::JsonSchema)]
pub struct UpdateActionItemParams {
    /// Action item ID (`action_item_id` in list_insights)
    pub id: String,
    /// open, done, or cancelled
    #[serde(default)]
    pub status: Option<String>,
    /// Who owns it; "" clears it
    #[serde(default)]
    pub assignee: Option<String>,
    /// Due date, e.g. "2026-03-31"; "" clears it
    #[serde(default)]
    pub due_date: Option<String>,
}

#[derive(Debug, serde::Deserialize, schemars::JsonSchema)]
pub struct ListCommitmentsParams {
    /// Only this person's, matched by name or first name; "You" for the user's own
    #[serde(default)]
    pub owner: Option<String>,
    /// Only those with this status: open, done, slipped, or dropped
    #[serde(default)]
    pub status: Option<String>,
    /// From next_offset
    #[serde(default)]
    pub offset: usize,
}

#[derive(Debug, serde::Deserialize, schemars::JsonSchema)]
pub struct UpdateCommitmentParams {
    /// Commitment ID (its action item's ID)
    pub id: String,
    /// open, done, slipped, or dropped
    pub status: String,
}

#[derive(Debug, serde::Deserialize, schemars::JsonSchema)]
pub struct CreateRecipeParams {
    /// Display name
    pub name: String,
    /// What the recipe produces
    #[serde(default)]
    pub description: String,
    /// Command that runs it in the app, e.g. "/email"
    pub slash_command: String,
    /// Instructions for the LLM, which also gets the meeting's transcript
    pub prompt_template: String,
    /// Output format, e.g. "markdown"
    #[serde(default = "default_output_format")]
    pub output_format: String,
}

fn default_output_format() -> String {
    "markdown".into()
}

#[derive(Debug, serde::Deserialize, schemars::JsonSchema)]
pub struct UpdateRecipeParams {
    /// Recipe ID
    pub id: String,
    /// New display name
    #[serde(default)]
    pub name: Option<String>,
    /// New description
    #[serde(default)]
    pub description: Option<String>,
    /// New slash command
    #[serde(default)]
    pub slash_command: Option<String>,
    /// New instructions for the LLM
    #[serde(default)]
    pub prompt_template: Option<String>,
    /// New output format
    #[serde(default)]
    pub output_format: Option<String>,
}

/// Which LLM to use. Both optional: a provider alone uses its first model,
/// and neither uses the model Nootle's automatic summaries use.
#[derive(Debug, Default, serde::Deserialize, schemars::JsonSchema)]
pub struct LlmChoice {
    /// LLM provider from list_llm_models, e.g. "anthropic" or "ollama"
    #[serde(default)]
    pub provider: Option<String>,
    /// Model ID for the provider
    #[serde(default)]
    pub model: Option<String>,
}

#[derive(Debug, serde::Deserialize, schemars::JsonSchema)]
pub struct MeetingLlmParams {
    /// Meeting ID
    pub meeting_id: String,
    #[serde(flatten)]
    pub llm: LlmChoice,
}

#[derive(Debug, serde::Deserialize, schemars::JsonSchema)]
pub struct RunRecipeParams {
    /// Meeting ID
    pub meeting_id: String,
    /// Recipe ID or slash command, e.g. "/email"
    pub recipe: String,
    #[serde(flatten)]
    pub llm: LlmChoice,
}

#[derive(Debug, serde::Deserialize, schemars::JsonSchema)]
pub struct SummarizeMeetingParams {
    /// Meeting ID
    pub meeting_id: String,
    /// Summary template ID. Omit to do what Nootle does after a recording:
    /// the meeting's chosen template, else every auto-run template, else General.
    #[serde(default)]
    pub template_id: Option<String>,
    #[serde(flatten)]
    pub llm: LlmChoice,
}

#[derive(Debug, serde::Deserialize, schemars::JsonSchema)]
pub struct SlideRecapParams {
    /// Meeting ID
    pub meeting_id: String,
    /// Rewrite recaps that already exist
    #[serde(default)]
    pub replace: bool,
    #[serde(flatten)]
    pub llm: LlmChoice,
}

#[derive(Debug, serde::Deserialize, schemars::JsonSchema)]
pub struct ExtractInsightsParams {
    /// Meeting ID
    pub meeting_id: String,
    /// Delete the meeting's existing insights and action items first
    #[serde(default)]
    pub replace: bool,
    #[serde(flatten)]
    pub llm: LlmChoice,
}

#[derive(Debug, serde::Deserialize, schemars::JsonSchema)]
pub struct HistoryMessage {
    /// "user" or "assistant"
    pub role: String,
    /// Message text
    pub content: String,
}

#[derive(Debug, serde::Deserialize, schemars::JsonSchema)]
pub struct AskMeetingParams {
    /// Meeting ID
    pub meeting_id: String,
    /// Question about the meeting
    pub question: String,
    /// Earlier turns of this conversation, oldest first
    #[serde(default)]
    pub history: Vec<HistoryMessage>,
    #[serde(flatten)]
    pub llm: LlmChoice,
}

#[derive(Debug, serde::Deserialize, schemars::JsonSchema)]
pub struct AskMeetingsParams {
    /// Question to answer from all meetings
    pub question: String,
    /// Continue this saved conversation (from list_conversations)
    #[serde(default)]
    pub conversation_id: Option<String>,
    /// Save the question and answer as a new conversation in Nootle's Ask view
    #[serde(default)]
    pub save: bool,
    #[serde(flatten)]
    pub labels: LabelArgs,
    /// Only meetings starting on or after this date, e.g. "2026-01-01"
    #[serde(default)]
    pub date_from: Option<String>,
    /// Only meetings starting on or before this date
    #[serde(default)]
    pub date_to: Option<String>,
    /// Answer from "all" (meetings and the knowledge base, the default),
    /// "meetings" or "knowledge"
    #[serde(default)]
    pub scope: ops::AskScope,
    /// Only knowledge-base documents from sources with any of these tags
    #[serde(default)]
    pub tags: Vec<String>,
    #[serde(flatten)]
    pub llm: LlmChoice,
}

#[derive(Debug, serde::Deserialize, schemars::JsonSchema)]
pub struct SearchKnowledgeParams {
    /// What to look for, in plain words
    pub query: String,
    /// Only sources with any of these tags
    #[serde(default)]
    pub tags: Vec<String>,
    /// Only these formats: pdf, docx, pptx, xlsx, markdown, text, html, web
    #[serde(default)]
    pub kinds: Vec<String>,
}

#[derive(Debug, serde::Deserialize, schemars::JsonSchema)]
pub struct CalendarEventsParams {
    /// How many hours ahead to look, 1 to 168. Defaults to 12.
    #[serde(default)]
    pub hours: Option<i64>,
}

#[derive(Debug, serde::Deserialize, schemars::JsonSchema)]
pub struct MeetingBriefParams {
    /// Calendar event ID from list_calendar_events. Omit for the next event in the coming 12 hours.
    #[serde(default)]
    pub event_id: Option<String>,
}

#[derive(Debug, serde::Deserialize, schemars::JsonSchema)]
pub struct DailyDigestParams {
    /// The day as YYYY-MM-DD, in the user's local time. Omit for today.
    #[serde(default)]
    pub date: Option<String>,
}

#[derive(Debug, serde::Deserialize, schemars::JsonSchema)]
pub struct EmbedMeetingsParams {
    /// Meeting to index. Omit to index every meeting not yet indexed.
    #[serde(default)]
    pub meeting_id: Option<String>,
}

#[derive(Debug, serde::Deserialize, schemars::JsonSchema)]
pub struct PageParams {
    /// From next_offset
    #[serde(default)]
    pub offset: usize,
}

#[derive(Debug, serde::Deserialize, schemars::JsonSchema)]
pub struct GetConversationParams {
    /// Conversation ID
    pub id: String,
    /// From messages.next_offset
    #[serde(default)]
    pub offset: usize,
}

#[derive(Debug, serde::Deserialize, schemars::JsonSchema)]
pub struct RenameConversationParams {
    /// Conversation ID
    pub id: String,
    /// New title
    pub title: String,
}

#[derive(Debug, serde::Deserialize, schemars::JsonSchema)]
pub struct SetSettingParams {
    /// Setting key, from get_settings
    pub key: String,
    /// New value: "true"/"false" for switches, a provider name (or "" for
    /// automatic) for summarization_provider, a model ID for
    /// summarization_model
    pub value: String,
}

fn invalid(msg: impl Into<String>) -> NootleError {
    NootleError::Other(msg.into())
}

fn deleted(id: &str) -> serde_json::Value {
    json!({ "deleted": id })
}

/// Runs blocking work (database scans, model inference, process probes) off
/// the async workers.
async fn blocking<T: Send + 'static>(
    f: impl FnOnce() -> crate::error::Result<T> + Send + 'static,
) -> crate::error::Result<T> {
    tokio::task::spawn_blocking(f)
        .await
        .map_err(|e| invalid(e.to_string()))?
}

/// Serializes `result` as the tool's output. Errors go back to the model as a
/// tool error rather than a protocol error, so it can read them and retry.
fn respond<T: serde::Serialize>(
    result: crate::error::Result<T>,
) -> Result<CallToolResult, McpError> {
    Ok(match result {
        Ok(value) => {
            // Compact, since every byte counts against the client's output limit.
            let json = serde_json::to_string(&value)
                .map_err(|e| McpError::internal_error(format!("Serialization error: {e}"), None))?;
            CallToolResult::success(vec![ContentBlock::text(json)])
        }
        Err(e) => CallToolResult::error(vec![ContentBlock::text(e.to_string())]),
    })
}

/// Items per page for list and search tools, which keeps a long meeting history
/// under Claude Code's MCP output limit (25k tokens by default).
const PAGE_SIZE: usize = 50;
/// Transcript lines per `get_meeting` call, roughly 10k tokens.
const TRANSCRIPT_PAGE_SIZE: usize = 300;

/// The page of `items` starting at `offset`, with the total and, when more
/// remain, the offset of the next page.
fn page<T: serde::Serialize>(items: Vec<T>, offset: usize, size: usize) -> serde_json::Value {
    let total = items.len();
    let items: Vec<T> = items.into_iter().skip(offset).take(size).collect();
    paged(items, total, offset, size)
}

/// A page already cut from `total` items at `offset`.
fn paged<T: serde::Serialize>(
    items: Vec<T>,
    total: usize,
    offset: usize,
    size: usize,
) -> serde_json::Value {
    let next = offset.saturating_add(size);
    json!({
        "items": items,
        "total": total,
        "next_offset": (next < total).then_some(next),
    })
}

fn transcript_line(s: &crate::db::TranscriptSegment) -> String {
    format!(
        "[{}] {}: {}",
        format_ms(s.start_ms),
        s.speaker_label,
        s.text
    )
}

type EngineSlot = Arc<tokio::sync::Mutex<Option<EmbeddingEngine>>>;
type LlmSlot = Arc<tokio::sync::RwLock<Option<(String, Arc<LlmRegistry>)>>>;

#[derive(Clone)]
pub struct NootleMcpServer {
    db: Arc<Database>,
    /// Loaded on first use and kept, since loading takes a while. Lock it
    /// from blocking work only, and release it before calling an LLM.
    engine: EngineSlot,
    /// The LLMs on this machine, detected on first use and again when a
    /// caller asks for one that wasn't there.
    llm: LlmSlot,
    /// The tools this server offers: all of them, or only read-only ones.
    tool_router: rmcp::handler::server::router::tool::ToolRouter<Self>,
}

impl NootleMcpServer {
    /// Detects the LLMs on this machine and caches them.
    async fn detect_llms(&self) -> crate::error::Result<Arc<LlmRegistry>> {
        let db = self.db.clone();
        // Detection probes Ollama and spawns processes.
        let (fingerprint, llm) = blocking(move || {
            Ok((
                LlmRegistry::config_fingerprint(&db),
                Arc::new(LlmRegistry::detect(&db)),
            ))
        })
        .await?;
        *self.llm.write().await = Some((fingerprint, llm.clone()));
        Ok(llm)
    }

    /// The cached LLMs, detected again if `provider` (or, without one, any
    /// provider) is missing, since it may have been set up since, or if a key
    /// or the custom endpoint changed, so a deleted or moved endpoint's key
    /// isn't used any more.
    async fn registry(&self, provider: Option<&str>) -> crate::error::Result<Arc<LlmRegistry>> {
        let db = self.db.clone();
        let current = blocking(move || Ok(LlmRegistry::config_fingerprint(&db))).await?;
        if let Some((fingerprint, llm)) = self.llm.read().await.as_ref() {
            let found = *fingerprint == current
                && match provider {
                    Some(p) => llm.get_provider(p).is_some(),
                    None => !llm.provider_names().is_empty(),
                };
            if found {
                return Ok(llm.clone());
            }
        }
        self.detect_llms().await
    }

    /// Adds `p` as an annotation by `author`, the MCP client's name.
    fn annotate(
        &self,
        p: AddAnnotationParams,
        author: String,
    ) -> crate::error::Result<crate::db::MeetingAnnotation> {
        let annotation = crate::db::NewMeetingAnnotation {
            meeting_id: p.meeting_id,
            start_ms: p.start_ms,
            end_ms: p.end_ms,
            kind: p.kind,
            body: p.body,
            author,
            by_user: false,
        };
        Ok(ops::add_annotation(&self.db, annotation)?)
    }

    /// The LLMs on this machine, with the provider and model `choice` resolves to.
    async fn llm(
        &self,
        choice: &LlmChoice,
    ) -> crate::error::Result<(Arc<LlmRegistry>, String, String)> {
        let llm = self.registry(choice.provider.as_deref()).await?;
        let (provider, model) = ops::resolve_model(
            &self.db,
            &llm,
            choice.provider.as_deref(),
            choice.model.as_deref(),
        )?;
        Ok((llm, provider, model))
    }
}

#[tool_router]
impl NootleMcpServer {
    pub fn new(db: Arc<Database>) -> Self {
        Self {
            db,
            engine: Arc::default(),
            llm: Arc::default(),
            tool_router: Self::tool_router(),
        }
    }

    /// A server offering only tools marked read-only: an agent can search
    /// and read meetings but can't change, delete or send anything. Meeting
    /// text can be influenced by anyone in the meeting, so this is the safe
    /// choice for agents that act on what they read.
    pub fn read_only(db: Arc<Database>) -> Self {
        let mut server = Self::new(db);
        let writable: Vec<String> = server
            .tool_router
            .list_all()
            .into_iter()
            .filter(|t| t.annotations.as_ref().and_then(|a| a.read_only_hint) != Some(true))
            .map(|t| t.name.to_string())
            .collect();
        for name in writable {
            server.tool_router.remove_route(&name);
        }
        server
    }

    #[tool(
        title = "List meetings",
        description = "List meetings, newest first, with their label names, optionally filtered by title or transcript text, or by labels (tags) to keep or leave out. Archived meetings are left out unless include_archived.",
        annotations(read_only_hint = true, open_world_hint = false)
    )]
    async fn list_meetings(
        &self,
        Parameters(params): Parameters<ListMeetingsParams>,
    ) -> Result<CallToolResult, McpError> {
        let db = self.db.clone();
        respond(
            blocking(move || {
                let labels = params.labels.filter(&db)?;
                let meetings =
                    db.list_meetings(params.search.as_deref(), params.include_archived, &labels)?;
                let total = meetings.len();
                let meetings: Vec<_> = meetings
                    .into_iter()
                    .skip(params.offset)
                    .take(PAGE_SIZE)
                    .collect();
                let ids: Vec<&str> = meetings.iter().map(|m| m.id.as_str()).collect();
                let mut labels: std::collections::HashMap<String, Vec<String>> =
                    std::collections::HashMap::new();
                for (meeting_id, label) in db.get_labels_for_meetings(&ids)? {
                    labels.entry(meeting_id).or_default().push(label.name);
                }
                let items: Vec<_> = meetings
                    .into_iter()
                    .map(|m| {
                        json!({
                            "id": m.id,
                            "title": m.title,
                            "start_time": m.start_time,
                            "end_time": m.end_time,
                            "status": m.status,
                            "labels": labels.remove(&m.id).unwrap_or_default(),
                        })
                    })
                    .collect();
                Ok(paged(items, total, params.offset, PAGE_SIZE))
            })
            .await,
        )
    }

    #[tool(
        title = "Get meeting",
        description = "Get a meeting's details, notes, summaries, labels, scratch notes, Linear tickets, annotations (the user's highlights, with by_user true, and agents' notes), and transcript as \"[HH:MM:SS.mmm] Speaker: text\" lines, 300 per call.",
        annotations(read_only_hint = true, open_world_hint = false)
    )]
    async fn get_meeting(
        &self,
        Parameters(params): Parameters<GetMeetingParams>,
    ) -> Result<CallToolResult, McpError> {
        let db = self.db.clone();
        respond(
            blocking(move || {
                let meeting = db.get_meeting(&params.id)?;
                let lines: Vec<String> = db
                    .get_transcript(&params.id)?
                    .iter()
                    .map(|s| match params.include_segment_ids {
                        true => format!("{} {}", s.id, transcript_line(s)),
                        false => transcript_line(s),
                    })
                    .collect();
                Ok(json!({
                    "meeting": meeting,
                    "labels": db.get_meeting_labels(&params.id)?,
                    "summaries": db.get_summaries_for_meeting(&params.id)?,
                    "scratch_notes": db.get_scratch_notes(&params.id)?,
                    "linear_tickets": db.get_linear_tickets(&params.id)?,
                    "annotations": db.get_meeting_annotations(&params.id)?,
                    "transcript": page(lines, params.transcript_offset, TRANSCRIPT_PAGE_SIZE),
                }))
            })
            .await,
        )
    }

    #[tool(
        title = "Search transcripts",
        description = "Full-text phrase search across all meeting transcripts. Returns matching segments with their meeting's id and title, best match first.",
        annotations(read_only_hint = true, open_world_hint = false)
    )]
    fn search_transcripts(
        &self,
        Parameters(params): Parameters<SearchTranscriptsParams>,
    ) -> Result<CallToolResult, McpError> {
        respond((|| {
            let labels = params.labels.filter(&self.db)?;
            let results = self.db.search_transcripts(&params.query, &labels)?;
            Ok(page(results, params.offset, PAGE_SIZE))
        })())
    }

    #[tool(
        title = "Get automation catalog",
        description = "Describe what can be automated: each integration type with its credential fields and actions, each action's config fields, the {{placeholders}} text fields accept, and the icons insight types can use. Read this before creating integrations or workflows.",
        annotations(read_only_hint = true, open_world_hint = false)
    )]
    fn get_automation_catalog(&self) -> Result<CallToolResult, McpError> {
        respond(Ok(automation::catalog()))
    }

    #[tool(
        title = "List automations",
        description = "List the user's automations: connected integrations (credentials never included), workflows, summary templates, and insight types.",
        annotations(read_only_hint = true, open_world_hint = false)
    )]
    fn list_automations(&self) -> Result<CallToolResult, McpError> {
        respond((|| {
            Ok(json!({
                "integrations": self.db.list_integrations_safe()?,
                "workflows": self.db.list_workflows()?,
                "templates": self.db.list_templates()?,
                "insight_types": self.db.list_insight_types()?,
            }))
        })())
    }

    // Connecting an integration, or changing where one sends, happens only in
    // the app: an agent that read a poisoned transcript could otherwise point
    // a workflow at someone else's workspace and send meetings there.
    #[tool(
        title = "Rename integration",
        description = "Rename a connected integration. Connecting one, or changing its credentials, is done by the user in Nootle's Settings → Integrations.",
        annotations(
            destructive_hint = false,
            idempotent_hint = true,
            open_world_hint = false
        )
    )]
    fn rename_integration(
        &self,
        Parameters(p): Parameters<RenameIntegrationParams>,
    ) -> Result<CallToolResult, McpError> {
        respond(automation::update_integration(
            &self.db,
            &p.id,
            Some(&p.name),
            None,
            None,
        ))
    }

    #[tool(
        title = "Create workflow",
        description = "Create a workflow that sends a meeting's summary or action items to a connected integration. It can only send to a destination (channel, repo, project, database, space, folder) that an existing workflow of that integration already uses; the user sets new destinations in Nootle. The user runs it from a meeting's Run menu, or you can run it with run_workflow.",
        annotations(destructive_hint = false, open_world_hint = false)
    )]
    fn create_workflow(
        &self,
        Parameters(p): Parameters<NewWorkflowInput>,
    ) -> Result<CallToolResult, McpError> {
        respond(automation::create_workflow(&self.db, &p, None))
    }

    #[tool(
        title = "Update workflow",
        description = "Update a workflow: rename, change its config or integration, or enable/disable it. A new destination (channel, repo, project, database, space, folder) that no workflow uses yet is refused; the user sets those in Nootle.",
        annotations(
            destructive_hint = false,
            idempotent_hint = true,
            open_world_hint = false
        )
    )]
    fn update_workflow(
        &self,
        Parameters(p): Parameters<UpdateParams<WorkflowPatch>>,
    ) -> Result<CallToolResult, McpError> {
        respond(automation::update_workflow(&self.db, &p.id, &p.patch, None))
    }

    #[tool(
        title = "Run workflow",
        description = "Run a workflow against a meeting now. This sends data to the external service (posts to Slack, opens issues, ...). Returns the run with status completed or failed and its output or error.",
        annotations(destructive_hint = true, open_world_hint = true)
    )]
    async fn run_workflow(
        &self,
        Parameters(p): Parameters<RunWorkflowParams>,
    ) -> Result<CallToolResult, McpError> {
        respond(
            async {
                // Steps only need an LLM when one was asked for.
                let llm = match p.llm_provider.as_deref() {
                    Some(provider) => self.registry(Some(provider)).await?,
                    None => Arc::default(),
                };
                crate::workflows::run_workflow_for_meeting(
                    &self.db,
                    &llm,
                    &p.meeting_id,
                    &p.workflow_id,
                    p.llm_provider.as_deref(),
                    p.llm_model.as_deref(),
                )
                .await
            }
            .await,
        )
    }

    #[tool(
        title = "List workflow runs",
        description = "List past workflow runs for a meeting, newest first.",
        annotations(read_only_hint = true, open_world_hint = false)
    )]
    fn list_workflow_runs(
        &self,
        Parameters(p): Parameters<ListWorkflowRunsParams>,
    ) -> Result<CallToolResult, McpError> {
        respond(self.db.list_workflow_runs_for_meeting(&p.meeting_id))
    }

    #[tool(
        title = "Create summary template",
        description = "Create a summary template. With auto_run, every new meeting is summarized with it automatically.",
        annotations(destructive_hint = false, open_world_hint = false)
    )]
    fn create_template(
        &self,
        Parameters(p): Parameters<NewTemplateInput>,
    ) -> Result<CallToolResult, McpError> {
        respond(automation::create_template(&self.db, &p))
    }

    #[tool(
        title = "Update summary template",
        description = "Update a summary template, including turning auto-run on or off.",
        annotations(
            destructive_hint = false,
            idempotent_hint = true,
            open_world_hint = false
        )
    )]
    fn update_template(
        &self,
        Parameters(p): Parameters<UpdateParams<TemplatePatch>>,
    ) -> Result<CallToolResult, McpError> {
        respond(automation::update_template(&self.db, &p.id, &p.patch))
    }

    #[tool(
        title = "Create insight type",
        description = "Create a custom insight type that Nootle extracts from every transcript alongside decisions and action items.",
        annotations(destructive_hint = false, open_world_hint = false)
    )]
    fn create_insight_type(
        &self,
        Parameters(p): Parameters<NewInsightTypeInput>,
    ) -> Result<CallToolResult, McpError> {
        respond(automation::create_insight_type(&self.db, &p))
    }

    #[tool(
        title = "Update insight type",
        description = "Update a custom insight type's name, prompt, icon, or action fields.",
        annotations(
            destructive_hint = false,
            idempotent_hint = true,
            open_world_hint = false
        )
    )]
    fn update_insight_type(
        &self,
        Parameters(p): Parameters<UpdateParams<InsightTypePatch>>,
    ) -> Result<CallToolResult, McpError> {
        respond(automation::update_insight_type(&self.db, &p.id, &p.patch))
    }

    #[tool(
        title = "Delete",
        description = "Permanently delete an item other than a meeting. Deleting an integration deletes its workflows; deleting a label removes it from meetings. Built-in templates and insight types can't be deleted.",
        annotations(
            destructive_hint = true,
            idempotent_hint = true,
            open_world_hint = false
        )
    )]
    fn delete(&self, Parameters(p): Parameters<DeleteParams>) -> Result<CallToolResult, McpError> {
        respond((|| {
            let db = &self.db;
            match p.kind {
                DeleteKind::Integration => db.delete_integration(&p.id)?,
                DeleteKind::Workflow => db.delete_workflow(&p.id)?,
                DeleteKind::Template => db.delete_template(&p.id)?,
                DeleteKind::InsightType => db.delete_insight_type(&p.id)?,
                DeleteKind::Recipe => db.delete_recipe(&p.id)?,
                DeleteKind::Label => db.delete_label(&p.id)?,
                DeleteKind::DictionaryEntry => db.delete_dictionary_entry(&p.id)?,
                DeleteKind::ScratchNote => db.delete_scratch_note(&p.id)?,
                DeleteKind::Snapshot => ops::delete_snapshot(db, &p.id)?,
                DeleteKind::Conversation => db.delete_chat_conversation(&p.id)?,
            }
            Ok(deleted(&p.id))
        })())
    }

    // --- Meeting edits ---

    #[tool(
        title = "Update meeting",
        description = "Change a meeting's title, status, summary template, or notes. Omitted fields keep their value. Notes replace the user's notes entirely. Returns the updated meeting.",
        annotations(
            destructive_hint = false,
            idempotent_hint = true,
            open_world_hint = false
        )
    )]
    fn update_meeting(
        &self,
        Parameters(p): Parameters<UpdateMeetingParams>,
    ) -> Result<CallToolResult, McpError> {
        let patch = ops::MeetingPatch {
            title: p.title,
            status: p.status,
            template_id: p.template_id,
            notes: p.notes,
        };
        respond(ops::update_meeting(&self.db, &p.id, patch).map_err(Into::into))
    }

    #[tool(
        title = "Delete meeting",
        description = "Permanently delete a meeting with its transcript, summaries, insights, audio recording, and snapshots.",
        annotations(
            destructive_hint = true,
            idempotent_hint = true,
            open_world_hint = false
        )
    )]
    fn delete_meeting(
        &self,
        Parameters(p): Parameters<IdParams>,
    ) -> Result<CallToolResult, McpError> {
        respond(
            ops::delete_meeting(&self.db, &p.id)
                .map(|()| deleted(&p.id))
                .map_err(Into::into),
        )
    }

    #[tool(
        title = "Export meeting",
        description = "Render a meeting as Markdown (md: summaries, notes, insights, and transcript), a plain transcript (txt), or subtitles (srt, vtt). Returns the text.",
        annotations(read_only_hint = true, open_world_hint = false)
    )]
    async fn export_meeting(
        &self,
        Parameters(p): Parameters<ExportMeetingParams>,
    ) -> Result<CallToolResult, McpError> {
        let db = self.db.clone();
        respond(
            blocking(move || {
                let format = crate::export::ExportFormat::parse(&p.format)?;
                let content = crate::export::export_meeting(&db, &p.meeting_id, format)?;
                Ok(json!({ "content": content }))
            })
            .await,
        )
    }

    #[tool(
        title = "Rename speaker",
        description = "Rename a speaker throughout a meeting's transcript (\"Speaker 2\" to \"Priya\"), or merge two speakers by renaming one to the other's name. Analytics and the search index are rebuilt. Returns how many segments changed.",
        annotations(
            destructive_hint = false,
            idempotent_hint = true,
            open_world_hint = false
        )
    )]
    async fn rename_speaker(
        &self,
        Parameters(p): Parameters<RenameSpeakerParams>,
    ) -> Result<CallToolResult, McpError> {
        let (db, engine) = (self.db.clone(), self.engine.clone());
        respond(
            blocking(move || {
                let rename =
                    |engine| ops::rename_speaker(&db, engine, &p.meeting_id, &p.from, &p.to, false);
                // Load the search model only to rebuild an index the meeting
                // already had; without it the next indexing pass rebuilds it.
                let changed = if db.has_meeting_chunks(&p.meeting_id)? {
                    rename(ops::loaded_embedding_engine(&mut engine.blocking_lock()).ok())?
                } else {
                    rename(None)?
                };
                Ok(json!({ "changed_segments": changed }))
            })
            .await,
        )
    }

    #[tool(
        title = "Edit transcript segment",
        description = "Correct the text of one transcript segment. With dictionary auto-learn on, word fixes join the dictionary and are applied to the rest of the meeting. Get segment IDs from get_meeting with include_segment_ids.",
        annotations(
            destructive_hint = false,
            idempotent_hint = true,
            open_world_hint = false
        )
    )]
    async fn edit_transcript_segment(
        &self,
        Parameters(p): Parameters<EditSegmentParams>,
    ) -> Result<CallToolResult, McpError> {
        let db = self.db.clone();
        respond(blocking(move || crate::dictionary::record_edit(&db, &p.segment_id, &p.text)).await)
    }

    // --- Labels ---

    #[tool(
        title = "List labels",
        description = "List the labels meetings can be tagged with.",
        annotations(read_only_hint = true, open_world_hint = false)
    )]
    fn list_labels(&self) -> Result<CallToolResult, McpError> {
        respond(self.db.list_labels())
    }

    #[tool(
        title = "Save label",
        description = "Create a label for tagging meetings, or with id, change a label's name, color, or icon. Omitted fields keep their value.",
        annotations(destructive_hint = false, open_world_hint = false)
    )]
    fn save_label(
        &self,
        Parameters(p): Parameters<SaveLabelParams>,
    ) -> Result<CallToolResult, McpError> {
        let (name, color, icon) = (p.name.as_deref(), p.color.as_deref(), p.icon.as_deref());
        respond((|| {
            Ok(match &p.id {
                Some(id) => ops::update_label(&self.db, id, name, color, icon)?,
                None => {
                    let color = color.ok_or_else(|| invalid("A new label needs a color"))?;
                    ops::create_label(&self.db, name.unwrap_or_default(), color, icon)?
                }
            })
        })())
    }

    #[tool(
        title = "Update meeting labels",
        description = "Add labels to and remove labels from a meeting. Returns the meeting's labels.",
        annotations(
            destructive_hint = false,
            idempotent_hint = true,
            open_world_hint = false
        )
    )]
    fn update_meeting_labels(
        &self,
        Parameters(p): Parameters<UpdateMeetingLabelsParams>,
    ) -> Result<CallToolResult, McpError> {
        respond((|| {
            self.db.get_meeting(&p.meeting_id)?;
            let labels = self.db.list_labels()?;
            if let Some(unknown) = p.add.iter().find(|id| !labels.iter().any(|l| &l.id == *id)) {
                return Err(invalid(format!(
                    "Label '{unknown}' not found; list_labels lists them"
                )));
            }
            for id in &p.add {
                self.db.add_meeting_label(&p.meeting_id, id)?;
            }
            for id in &p.remove {
                self.db.remove_meeting_label(&p.meeting_id, id)?;
            }
            self.db.get_meeting_labels(&p.meeting_id)
        })())
    }

    // --- Scratch notes and snapshots ---

    #[tool(
        title = "Add scratch note",
        description = "Add a timestamped scratch note to a meeting. get_meeting lists them.",
        annotations(destructive_hint = false, open_world_hint = false)
    )]
    fn add_scratch_note(
        &self,
        Parameters(p): Parameters<AddScratchNoteParams>,
    ) -> Result<CallToolResult, McpError> {
        respond((|| {
            self.db.get_meeting(&p.meeting_id)?;
            self.db
                .add_scratch_note(&p.meeting_id, &p.content, p.timestamp_ms)
        })())
    }

    // --- Annotations ---

    #[tool(
        title = "Add meeting annotation",
        description = "Pin a comment, highlight, or flag to a moment (or, with end_ms, a range) of a meeting, e.g. \"this contradicts ADR-12\" at 14:32. The user sees it on the meeting's timeline, marked as added by you, and can resolve or delete it. Returns the annotation.",
        annotations(destructive_hint = false, open_world_hint = false)
    )]
    fn add_meeting_annotation(
        &self,
        Parameters(p): Parameters<AddAnnotationParams>,
        ctx: rmcp::service::RequestContext<RoleServer>,
    ) -> Result<CallToolResult, McpError> {
        let author = ctx.client_info().map(|c| c.name).unwrap_or_default();
        respond(self.annotate(p, author))
    }

    #[tool(
        title = "List meeting annotations",
        description = "List the comments, highlights, and flags pinned to a meeting, in timeline order, with who added each and whether it's resolved. Those with by_user true are the user's own highlights of transcript lines, quoting the line: the moments they marked as mattering most.",
        annotations(read_only_hint = true, open_world_hint = false)
    )]
    fn list_meeting_annotations(
        &self,
        Parameters(p): Parameters<MeetingPageParams>,
    ) -> Result<CallToolResult, McpError> {
        respond(
            self.db
                .get_meeting_annotations(&p.meeting_id)
                .map(|annotations| page(annotations, p.offset, PAGE_SIZE)),
        )
    }

    #[tool(
        title = "Resolve meeting annotation",
        description = "Mark a meeting annotation resolved, or reopen it with resolved false.",
        annotations(
            destructive_hint = false,
            idempotent_hint = true,
            open_world_hint = false
        )
    )]
    fn resolve_meeting_annotation(
        &self,
        Parameters(p): Parameters<ResolveAnnotationParams>,
    ) -> Result<CallToolResult, McpError> {
        respond(
            self.db
                .set_meeting_annotation_resolved(&p.id, p.resolved)
                .map(|()| json!({ "id": p.id, "resolved": p.resolved })),
        )
    }

    #[tool(
        title = "Delete meeting annotation",
        description = "Permanently delete a meeting annotation.",
        annotations(
            destructive_hint = true,
            idempotent_hint = true,
            open_world_hint = false
        )
    )]
    fn delete_meeting_annotation(
        &self,
        Parameters(p): Parameters<IdParams>,
    ) -> Result<CallToolResult, McpError> {
        respond(
            self.db
                .delete_meeting_annotation(&p.id)
                .map(|()| deleted(&p.id)),
        )
    }

    #[tool(
        title = "List snapshots",
        description = "List the screenshots of shared screens taken during a meeting, with the text read off each, in meeting order.",
        annotations(read_only_hint = true, open_world_hint = false)
    )]
    fn list_snapshots(
        &self,
        Parameters(p): Parameters<MeetingPageParams>,
    ) -> Result<CallToolResult, McpError> {
        respond(
            self.db
                .get_snapshots(&p.meeting_id)
                .map(|snapshots| page(snapshots, p.offset, PAGE_SIZE)),
        )
    }

    #[tool(
        title = "List slides",
        description = "List a meeting's snapshots as numbered slides (what summaries cite as [slide N]), with when each was on screen (start_ms to end_ms), its headline and text, and its recap of what was said while it was up, if one was made.",
        annotations(read_only_hint = true, open_world_hint = false)
    )]
    fn list_slides(
        &self,
        Parameters(p): Parameters<MeetingIdParams>,
    ) -> Result<CallToolResult, McpError> {
        respond(crate::slides::for_meeting(&self.db, &p.meeting_id).map_err(Into::into))
    }

    #[tool(
        title = "Recap slides",
        description = "With an LLM, write 1 to 3 sentences on what was said while each of a meeting's slides was on screen, and save them. Slides that already have a recap are kept unless replace is set. Returns the slides.",
        annotations(destructive_hint = false, open_world_hint = true)
    )]
    async fn generate_slide_recap(
        &self,
        Parameters(p): Parameters<SlideRecapParams>,
    ) -> Result<CallToolResult, McpError> {
        respond(
            async {
                self.db.get_meeting(&p.meeting_id)?;
                let (llm, provider, model) = self.llm(&p.llm).await?;
                crate::slides::generate_recaps(
                    &self.db,
                    &llm,
                    &p.meeting_id,
                    &provider,
                    &model,
                    p.replace,
                )
                .await
                .map_err(Into::into)
            }
            .await,
        )
    }

    // --- Dictionary ---

    #[tool(
        title = "List dictionary",
        description = "List the custom dictionary: correct spellings of names and jargon, with the ways transcription mishears them.",
        annotations(read_only_hint = true, open_world_hint = false)
    )]
    fn list_dictionary(&self) -> Result<CallToolResult, McpError> {
        respond(self.db.list_dictionary_entries())
    }

    #[tool(
        title = "Save dictionary entry",
        description = "Add a term to the dictionary, or with id, change an entry. New recordings and LLM prompts use it; apply_dictionary fixes existing meetings.",
        annotations(
            destructive_hint = false,
            idempotent_hint = true,
            open_world_hint = false
        )
    )]
    fn save_dictionary_entry(
        &self,
        Parameters(p): Parameters<SaveDictionaryEntryParams>,
    ) -> Result<CallToolResult, McpError> {
        respond((|| match &p.id {
            Some(id) => Ok(ops::update_dictionary_entry(
                &self.db,
                id,
                Some(&p.term),
                p.misheard.as_deref(),
            )?),
            None => self.db.upsert_dictionary_entry(
                &p.term,
                p.misheard.as_deref().unwrap_or_default(),
                "manual",
            ),
        })())
    }

    #[tool(
        title = "Apply dictionary",
        description = "Rewrite a recorded meeting's transcript with the dictionary's corrections. Returns how many segments changed.",
        annotations(
            destructive_hint = false,
            idempotent_hint = true,
            open_world_hint = false
        )
    )]
    async fn apply_dictionary(
        &self,
        Parameters(p): Parameters<MeetingIdParams>,
    ) -> Result<CallToolResult, McpError> {
        let db = self.db.clone();
        respond(
            blocking(move || {
                let changed = ops::apply_dictionary(&db, &p.meeting_id)?;
                Ok(json!({ "changed_segments": changed }))
            })
            .await,
        )
    }

    // --- Insights and action items ---

    #[tool(
        title = "List insights",
        description = "List insights extracted from meetings (decisions, action items, custom types), newest first, filtered by meeting, type, action item status, or text. Action items carry action_item_id, assignee, due_date, and status. Dismissed insights are left out unless include_dismissed is true.",
        annotations(read_only_hint = true, open_world_hint = false)
    )]
    fn list_insights(
        &self,
        Parameters(p): Parameters<ListInsightsParams>,
    ) -> Result<CallToolResult, McpError> {
        let query = if p.include_dismissed {
            Database::get_all_insights
        } else {
            Database::get_insight_feed
        };
        respond(
            query(
                &self.db,
                p.meeting_id.as_deref(),
                p.insight_type.as_deref(),
                p.status.as_deref(),
                p.search.as_deref(),
            )
            .map(|insights| page(insights, p.offset, PAGE_SIZE)),
        )
    }

    #[tool(
        title = "Dismiss insights",
        description = "Clear insights from the insights feed so list_insights stops returning them, or bring them back with dismissed false. Their meetings keep them. Returns how many changed.",
        annotations(
            destructive_hint = false,
            idempotent_hint = true,
            open_world_hint = false
        )
    )]
    fn dismiss_insights(
        &self,
        Parameters(p): Parameters<DismissInsightsParams>,
    ) -> Result<CallToolResult, McpError> {
        respond(
            self.db
                .set_insights_dismissed(&p.ids, p.dismissed)
                .map(|changed| serde_json::json!({ "changed": changed })),
        )
    }

    #[tool(
        title = "Update action item",
        description = "Mark an action item open, done, or cancelled, or change its assignee or due date. Omitted fields keep their value. Returns the updated item.",
        annotations(
            destructive_hint = false,
            idempotent_hint = true,
            open_world_hint = false
        )
    )]
    fn update_action_item(
        &self,
        Parameters(p): Parameters<UpdateActionItemParams>,
    ) -> Result<CallToolResult, McpError> {
        respond(
            ops::update_action_item(
                &self.db,
                &p.id,
                p.status.as_deref(),
                p.assignee.as_deref(),
                p.due_date.as_deref(),
            )
            .map_err(Into::into),
        )
    }

    // --- Commitments ---

    #[tool(
        title = "List commitments",
        description = "List commitments: action items someone owns, newest first, with whether they were followed through in later meetings. status is open, done, slipped (a later meeting said it isn't done, or its due date passed), or dropped. meetings_since counts the meetings recorded since it was made; evidence is the later moment (meeting, timestamp_ms, quote) that showed it done or slipped.",
        annotations(read_only_hint = true, open_world_hint = false)
    )]
    fn list_commitments(
        &self,
        Parameters(p): Parameters<ListCommitmentsParams>,
    ) -> Result<CallToolResult, McpError> {
        respond(
            crate::commitments::list(&self.db, p.owner.as_deref(), p.status.as_deref())
                .map(|commitments| page(commitments, p.offset, PAGE_SIZE))
                .map_err(Into::into),
        )
    }

    #[tool(
        title = "Update commitment",
        description = "Mark a commitment open, done, slipped, or dropped. Done and dropped also close its action item. Returns the updated commitment.",
        annotations(
            destructive_hint = false,
            idempotent_hint = true,
            open_world_hint = false
        )
    )]
    fn update_commitment(
        &self,
        Parameters(p): Parameters<UpdateCommitmentParams>,
    ) -> Result<CallToolResult, McpError> {
        respond(crate::commitments::set_status(&self.db, &p.id, &p.status).map_err(Into::into))
    }

    // --- Recipes ---

    #[tool(
        title = "List recipes",
        description = "List recipes: reusable prompts (like /email or /tldr) that turn a meeting into a specific output. Run one with run_recipe.",
        annotations(read_only_hint = true, open_world_hint = false)
    )]
    fn list_recipes(&self) -> Result<CallToolResult, McpError> {
        respond(self.db.list_recipes())
    }

    #[tool(
        title = "Create recipe",
        description = "Create a recipe: a reusable prompt that turns a meeting's transcript into a specific output.",
        annotations(destructive_hint = false, open_world_hint = false)
    )]
    fn create_recipe(
        &self,
        Parameters(p): Parameters<CreateRecipeParams>,
    ) -> Result<CallToolResult, McpError> {
        let recipe = crate::db::NewRecipe {
            name: p.name,
            description: p.description,
            slash_command: p.slash_command,
            prompt_template: p.prompt_template,
            output_format: p.output_format,
        };
        respond(ops::create_recipe(&self.db, recipe).map_err(Into::into))
    }

    #[tool(
        title = "Update recipe",
        description = "Update a recipe's name, description, slash command, prompt, or output format. Omitted fields keep their value.",
        annotations(
            destructive_hint = false,
            idempotent_hint = true,
            open_world_hint = false
        )
    )]
    fn update_recipe(
        &self,
        Parameters(p): Parameters<UpdateRecipeParams>,
    ) -> Result<CallToolResult, McpError> {
        let patch = ops::RecipePatch {
            name: p.name,
            description: p.description,
            slash_command: p.slash_command,
            prompt_template: p.prompt_template,
            output_format: p.output_format,
        };
        respond(ops::update_recipe(&self.db, &p.id, patch).map_err(Into::into))
    }

    // --- LLM features ---

    #[tool(
        title = "List LLM models",
        description = "List the LLM providers and models available on this machine, and which provider automatic summaries use. Pass provider and model to the LLM tools to choose one.",
        annotations(read_only_hint = true, open_world_hint = false)
    )]
    async fn list_llm_models(&self) -> Result<CallToolResult, McpError> {
        respond(
            async {
                // Detect afresh, in case providers were set up since.
                let llm = self.detect_llms().await?;
                Ok::<_, NootleError>(json!({
                    "models": llm.all_models(),
                    "default": ops::pick_auto_model(&self.db, &llm),
                }))
            }
            .await,
        )
    }

    #[tool(
        title = "Summarize meeting",
        description = "Summarize a meeting with an LLM using a summary template, and save the summary. Returns the new summaries.",
        annotations(destructive_hint = false, open_world_hint = true)
    )]
    async fn summarize_meeting(
        &self,
        Parameters(p): Parameters<SummarizeMeetingParams>,
    ) -> Result<CallToolResult, McpError> {
        respond(
            async {
                let (llm, provider, model) = self.llm(&p.llm).await?;
                Ok::<_, NootleError>(match &p.template_id {
                    Some(template_id) => vec![
                        crate::summarization::summarize_meeting(
                            &self.db,
                            &llm,
                            &p.meeting_id,
                            template_id,
                            &provider,
                            &model,
                        )
                        .await?,
                    ],
                    None => {
                        crate::summarization::run_auto_templates(
                            &self.db,
                            &llm,
                            &p.meeting_id,
                            &provider,
                            &model,
                        )
                        .await?
                    }
                })
            }
            .await,
        )
    }

    #[tool(
        title = "Extract insights",
        description = "Extract decisions, action items, and custom insight types from a meeting with an LLM, and save them. With replace, the meeting's existing insights are deleted first. Returns the meeting's insights.",
        annotations(destructive_hint = true, open_world_hint = true)
    )]
    async fn extract_insights(
        &self,
        Parameters(p): Parameters<ExtractInsightsParams>,
    ) -> Result<CallToolResult, McpError> {
        respond(
            async {
                self.db.get_meeting(&p.meeting_id)?;
                let (llm, provider, model) = self.llm(&p.llm).await?;
                ops::extract_insights(&self.db, &llm, &p.meeting_id, &provider, &model, p.replace)
                    .await
                    .map_err(Into::into)
            }
            .await,
        )
    }

    #[tool(
        title = "Ask about a meeting",
        description = "Answer a question about one meeting from its full transcript, using an LLM. Nothing is saved.",
        annotations(read_only_hint = true, open_world_hint = true)
    )]
    async fn ask_meeting(
        &self,
        Parameters(p): Parameters<AskMeetingParams>,
    ) -> Result<CallToolResult, McpError> {
        respond(
            async {
                let history = p
                    .history
                    .into_iter()
                    .map(|m| match m.role.as_str() {
                        "user" | "assistant" => Ok(crate::llm::ChatMessage {
                            role: m.role,
                            content: m.content,
                        }),
                        role => Err(invalid(format!(
                            "Invalid history role '{role}': use user or assistant"
                        ))),
                    })
                    .collect::<crate::error::Result<Vec<_>>>()?;
                self.db.get_meeting(&p.meeting_id)?;
                let (llm, provider, model) = self.llm(&p.llm).await?;
                let answer = crate::summarization::chat_with_transcript(
                    &self.db,
                    &llm,
                    &p.meeting_id,
                    &p.question,
                    history,
                    &provider,
                    &model,
                )
                .await?;
                Ok::<_, NootleError>(json!({ "answer": answer }))
            }
            .await,
        )
    }

    #[tool(
        title = "List knowledge sources",
        description = "List the folders, files and web pages in the user's knowledge base, with their tags, indexing status and document counts.",
        annotations(read_only_hint = true, open_world_hint = false)
    )]
    fn list_knowledge_sources(&self) -> Result<CallToolResult, McpError> {
        respond(self.db.list_knowledge_sources())
    }

    #[tool(
        title = "Search knowledge base",
        description = "Find the passages in the user's own documents (the folders, files and web pages in Nootle's knowledge base) most relevant to a query, by meaning and keyword. Each result names its document, page or slide, and file path or URL.",
        annotations(read_only_hint = true, open_world_hint = false)
    )]
    async fn search_knowledge(
        &self,
        Parameters(p): Parameters<SearchKnowledgeParams>,
    ) -> Result<CallToolResult, McpError> {
        let (db, engine) = (self.db.clone(), self.engine.clone());
        respond(
            blocking(move || {
                let embedding = {
                    let mut slot = engine.blocking_lock();
                    ops::embed_question(ops::loaded_embedding_engine(&mut slot)?, &p.query)?
                };
                Ok(crate::knowledge::search(
                    &db, &embedding, &p.query, &p.tags, &p.kinds, 10,
                )?)
            })
            .await,
        )
    }

    #[tool(
        title = "List calendar events",
        description = "Upcoming calendar events (macOS, with calendar access), soonest first: title, start and end (RFC 3339), calendar, location, call link, attendees and the event's notes, which usually hold the agenda. Pass an event's id to get_meeting_brief. `status` is the calendar permission; events is empty unless it's \"granted\".",
        annotations(read_only_hint = true, open_world_hint = false)
    )]
    async fn list_calendar_events(
        &self,
        Parameters(p): Parameters<CalendarEventsParams>,
    ) -> Result<CallToolResult, McpError> {
        let hours = p.hours.unwrap_or(12);
        if !(1..=168).contains(&hours) {
            return respond::<()>(Err(invalid("hours must be between 1 and 168")));
        }
        respond(blocking(move || Ok(crate::calendar::upcoming(hours))).await)
    }

    #[tool(
        title = "Get meeting brief",
        description = "A brief for an upcoming calendar meeting (macOS, with calendar access): who's coming and when the user last met each, open action items owned by attendees or from the meeting series, what was decided last time in the series, and the most related knowledge-base documents. Null when there's no such event.",
        annotations(read_only_hint = true, open_world_hint = false)
    )]
    async fn get_meeting_brief(
        &self,
        Parameters(p): Parameters<MeetingBriefParams>,
    ) -> Result<CallToolResult, McpError> {
        let (db, engine) = (self.db.clone(), self.engine.clone());
        respond(
            blocking(move || {
                Ok(crate::brief::for_event(
                    &db,
                    p.event_id.as_deref(),
                    |query| {
                        let mut slot = engine.blocking_lock();
                        ops::embed_question(ops::loaded_embedding_engine(&mut slot).ok()?, query)
                            .ok()
                    },
                )?)
            })
            .await,
        )
    }

    #[tool(
        title = "Get daily digest",
        description = "One day of meetings in the user's local time: each meeting (oldest first) with its decisions or, without any, the start of its summary; the open action items those meetings produced; and other open action items due by the end of that day, overdue included.",
        annotations(read_only_hint = true, open_world_hint = false)
    )]
    async fn get_daily_digest(
        &self,
        Parameters(p): Parameters<DailyDigestParams>,
    ) -> Result<CallToolResult, McpError> {
        let db = self.db.clone();
        respond(
            blocking(move || {
                let date = crate::digest::parse_date(p.date.as_deref())?;
                Ok(crate::digest::build(&db, date)?)
            })
            .await,
        )
    }

    #[tool(
        title = "Ask across meetings",
        description = "Answer a question from the most relevant passages across meetings indexed with embed_meetings and the user's knowledge-base documents, citing them. Can continue or save a conversation in Nootle's Ask view.",
        annotations(destructive_hint = false, open_world_hint = true)
    )]
    async fn ask_meetings(
        &self,
        Parameters(p): Parameters<AskMeetingsParams>,
    ) -> Result<CallToolResult, McpError> {
        respond(
            async {
                // Fail fast, before loading the search model.
                if let Some(id) = &p.conversation_id {
                    self.db.get_chat_conversation(id)?;
                }
                let (llm, provider, model) = self.llm(&p.llm).await?;
                let (engine, question) = (self.engine.clone(), p.question.clone());
                let embedding = blocking(move || {
                    let mut slot = engine.blocking_lock();
                    Ok(ops::embed_question(
                        ops::loaded_embedding_engine(&mut slot)?,
                        &question,
                    )?)
                })
                .await?;
                let filters = ops::AskFilters {
                    labels: p.labels.filter(&self.db)?,
                    date_from: p.date_from,
                    date_to: p.date_to,
                    scope: p.scope,
                    tags: p.tags,
                };
                ops::ask(
                    &self.db,
                    &llm,
                    &embedding,
                    &p.question,
                    p.conversation_id.as_deref(),
                    p.save,
                    &provider,
                    &model,
                    &filters,
                )
                .await
                .map_err(Into::into)
            }
            .await,
        )
    }

    #[tool(
        title = "Enrich notes",
        description = "Merge a meeting's notes with details from its transcript using an LLM, and save the result as the meeting's enriched notes. The user's notes are kept.",
        annotations(
            destructive_hint = false,
            idempotent_hint = true,
            open_world_hint = true
        )
    )]
    async fn enrich_notes(
        &self,
        Parameters(p): Parameters<MeetingLlmParams>,
    ) -> Result<CallToolResult, McpError> {
        respond(
            async {
                let (llm, provider, model) = self.llm(&p.llm).await?;
                let (db, engine, id) = (self.db.clone(), self.engine.clone(), p.meeting_id.clone());
                let embedding = blocking(move || {
                    Ok(ops::notes_embedding(&db, &mut engine.blocking_lock(), &id))
                })
                .await?;
                let notes = ops::enrich_notes(
                    &self.db,
                    &llm,
                    &p.meeting_id,
                    &provider,
                    &model,
                    embedding.as_deref(),
                )
                .await?;
                Ok::<_, NootleError>(json!({ "enriched_notes": notes }))
            }
            .await,
        )
    }

    #[tool(
        title = "Analyze sentiment",
        description = "Score the sentiment of a meeting in ~30-second windows with an LLM, and save it for the meeting's analytics. Returns the segments.",
        annotations(
            destructive_hint = false,
            idempotent_hint = true,
            open_world_hint = true
        )
    )]
    async fn analyze_sentiment(
        &self,
        Parameters(p): Parameters<MeetingLlmParams>,
    ) -> Result<CallToolResult, McpError> {
        respond(
            async {
                self.db.get_meeting(&p.meeting_id)?;
                let (llm, provider, model) = self.llm(&p.llm).await?;
                ops::analyze_sentiment(&self.db, &llm, &p.meeting_id, &provider, &model)
                    .await
                    .map_err(Into::into)
            }
            .await,
        )
    }

    #[tool(
        title = "Make audio recap",
        description = "Write a 2-4 minute spoken recap of a meeting with an LLM (a narrator, then each point in the voice of the person who raised it) and record it with macOS speech synthesis on this Mac, replacing any earlier one. Returns the script, with each line's speaker and timing, and the audio file's path. Mac only.",
        annotations(
            destructive_hint = false,
            idempotent_hint = true,
            open_world_hint = true
        )
    )]
    async fn generate_audio_recap(
        &self,
        Parameters(p): Parameters<MeetingLlmParams>,
    ) -> Result<CallToolResult, McpError> {
        respond(
            async {
                self.db.get_meeting(&p.meeting_id)?;
                let (llm, provider, model) = self.llm(&p.llm).await?;
                crate::room_recap::generate(
                    &self.db,
                    &llm,
                    crate::room_recap::system_synth()?,
                    &ops::recordings_dir()?,
                    &p.meeting_id,
                    &provider,
                    &model,
                )
                .await
                .map_err(Into::into)
            }
            .await,
        )
    }

    #[tool(
        title = "Run recipe",
        description = "Run a recipe (by ID or slash command) on a meeting with an LLM and return its output. Nothing is saved.",
        annotations(read_only_hint = true, open_world_hint = true)
    )]
    async fn run_recipe(
        &self,
        Parameters(p): Parameters<RunRecipeParams>,
    ) -> Result<CallToolResult, McpError> {
        respond(
            async {
                let recipe = self
                    .db
                    .get_recipe(&p.recipe)
                    .or_else(|_| self.db.get_recipe_by_command(&p.recipe))
                    .map_err(|_| {
                        invalid(format!(
                            "Recipe '{}' not found; list_recipes lists them",
                            p.recipe
                        ))
                    })?;
                let (llm, provider, model) = self.llm(&p.llm).await?;
                let output = crate::summarization::run_recipe(
                    &self.db,
                    &llm,
                    &p.meeting_id,
                    &recipe.id,
                    &provider,
                    &model,
                )
                .await?;
                Ok::<_, NootleError>(json!({ "output": output }))
            }
            .await,
        )
    }

    // --- Analytics and search index ---

    #[tool(
        title = "Get meeting analytics",
        description = "Get a meeting's speaker analytics (talk time, turns, interruptions, monologues), engagement, and the sentiment analyze_sentiment last saved.",
        annotations(read_only_hint = true, open_world_hint = false)
    )]
    async fn get_meeting_analytics(
        &self,
        Parameters(p): Parameters<MeetingIdParams>,
    ) -> Result<CallToolResult, McpError> {
        let db = self.db.clone();
        respond(blocking(move || Ok(ops::meeting_analytics(&db, &p.meeting_id)?)).await)
    }

    #[tool(
        title = "Get search index status",
        description = "How many meetings are indexed for ask_meetings, out of how many, and whether the search model is downloaded.",
        annotations(read_only_hint = true, open_world_hint = false)
    )]
    fn get_embedding_status(&self) -> Result<CallToolResult, McpError> {
        respond(self.db.get_embedding_status().map(|(embedded, total)| {
            json!({
                "embedded": embedded,
                "total": total,
                "model_available": EmbeddingEngine::is_available(),
            })
        }))
    }

    #[tool(
        title = "Index meetings for search",
        description = "Index one meeting, or every meeting not yet indexed, so ask_meetings can find it. Runs locally with the search model, downloaded in Nootle's settings. Indexing everything can take minutes.",
        annotations(
            destructive_hint = false,
            idempotent_hint = true,
            open_world_hint = false
        )
    )]
    async fn embed_meetings(
        &self,
        Parameters(p): Parameters<EmbedMeetingsParams>,
    ) -> Result<CallToolResult, McpError> {
        let (db, engine) = (self.db.clone(), self.engine.clone());
        respond(
            blocking(move || {
                let ids = match p.meeting_id {
                    Some(id) => vec![db.get_meeting(&id)?.id],
                    None => ops::meetings_to_index(&db)?,
                };
                // Fail once without the search model rather than per meeting.
                ops::loaded_embedding_engine(&mut engine.blocking_lock())?;
                // Lock per meeting so ask_meetings needn't wait for the batch.
                Ok(ops::embed_meetings(&ids, |id| {
                    let mut slot = engine.blocking_lock();
                    crate::chunking::embed_meeting(
                        &db,
                        ops::loaded_embedding_engine(&mut slot)?,
                        id,
                    )
                }))
            })
            .await,
        )
    }

    // --- Conversations ---

    #[tool(
        title = "List conversations",
        description = "List saved Ask conversations, most recently active first.",
        annotations(read_only_hint = true, open_world_hint = false)
    )]
    fn list_conversations(
        &self,
        Parameters(p): Parameters<PageParams>,
    ) -> Result<CallToolResult, McpError> {
        respond(
            self.db
                .list_chat_conversations()
                .map(|c| page(c, p.offset, PAGE_SIZE)),
        )
    }

    #[tool(
        title = "Get conversation",
        description = "Get a saved Ask conversation's messages, oldest first.",
        annotations(read_only_hint = true, open_world_hint = false)
    )]
    fn get_conversation(
        &self,
        Parameters(p): Parameters<GetConversationParams>,
    ) -> Result<CallToolResult, McpError> {
        respond((|| {
            let conversation = self.db.get_chat_conversation(&p.id)?;
            let messages = self.db.list_chat_messages(&p.id)?;
            Ok(json!({
                "conversation": conversation,
                "messages": page(messages, p.offset, PAGE_SIZE),
            }))
        })())
    }

    #[tool(
        title = "Rename conversation",
        description = "Rename a saved Ask conversation.",
        annotations(
            destructive_hint = false,
            idempotent_hint = true,
            open_world_hint = false
        )
    )]
    fn rename_conversation(
        &self,
        Parameters(p): Parameters<RenameConversationParams>,
    ) -> Result<CallToolResult, McpError> {
        respond(ops::rename_conversation(&self.db, &p.id, &p.title).map_err(Into::into))
    }

    // --- Settings ---

    #[tool(
        title = "Get settings",
        description = "Get Nootle's settings. detection_enabled offers to record when a call starts; summarization_provider and summarization_model are the LLM automatic work uses, as picked in the app's sidebar (unset: the first available).",
        annotations(read_only_hint = true, open_world_hint = false)
    )]
    fn get_settings(&self) -> Result<CallToolResult, McpError> {
        respond(ops::settings_map(&self.db).map_err(Into::into))
    }

    #[tool(
        title = "Set setting",
        description = "Change one of the settings get_settings lists, except these, which only the user changes: remote_control_enabled, remember_voices, local_only, crash_reports, snapshots_enabled, handoff_app, handoff_url, pre_meeting_brief, live_assist, call_names_enabled, auto_install_updates, consent_reminder and consent_message. Switches take \"true\" or \"false\"; summarization_provider takes a provider from list_llm_models, or \"\" for automatic; summarization_model one of its model IDs.",
        annotations(
            destructive_hint = false,
            idempotent_hint = true,
            open_world_hint = false
        )
    )]
    fn set_setting(
        &self,
        Parameters(p): Parameters<SetSettingParams>,
    ) -> Result<CallToolResult, McpError> {
        respond((|| {
            if ops::AGENT_LOCKED_SETTINGS.contains(&p.key.as_str()) {
                return Err(invalid(format!(
                    "'{}' can only be changed in Nootle's settings",
                    p.key
                )));
            }
            let value = ops::set_setting(&self.db, &p.key, &p.value)?;
            Ok(json!({ p.key: value }))
        })())
    }
}

#[tool_handler(router = self.tool_router)]
impl ServerHandler for NootleMcpServer {
    fn get_info(&self) -> ServerConfig {
        let capabilities = ServerCapabilities::builder()
            .enable_tools()
            .enable_resources()
            .build();
        let server_info = Implementation::new("nootle-mcp", env!("CARGO_PKG_VERSION"))
            .with_title("Nootle MCP Server")
            .with_description("MCP server for Nootle meeting data and automations");
        ServerConfig::new(capabilities)
            .with_server_info(server_info)
            .with_instructions(
                "Nootle MCP server. Read, search, and edit the user's meetings (titles, \
                 notes, labels, transcripts, action items), run LLM features on them \
                 (summaries, insights, questions, recipes, sentiment), and set up \
                 automations: integrations, workflows that send meeting output to them, \
                 summary templates, and custom insight types. To point the user at a \
                 moment of a meeting, pin an annotation to it with add_meeting_annotation. \
                 Call get_automation_catalog \
                 before creating integrations or workflows. LLM tools take optional \
                 provider and model; list_llm_models shows the options and the default. \
                 Confirm with the user before any destructive tool. Lists, searches, and \
                 transcripts are paged: when a result has a next_offset, pass it back \
                 to get more.",
            )
    }

    async fn list_resources(
        &self,
        request: Option<PaginatedRequestParams>,
        _ctx: rmcp::service::RequestContext<RoleServer>,
    ) -> Result<ListResourcesResult, McpError> {
        // The cursor is the offset of the page, newest meetings first.
        let offset: usize = match request.and_then(|r| r.cursor) {
            Some(cursor) => cursor
                .parse()
                .map_err(|_| McpError::invalid_params("Invalid cursor", None))?,
            None => 0,
        };
        let meetings = self
            .db
            .list_meetings(None, false, &Default::default())
            .map_err(|e| {
                McpError::internal_error(format!("Failed to list meetings: {}", e), None)
            })?;
        let next = offset.saturating_add(PAGE_SIZE);
        let next_cursor = (next < meetings.len()).then(|| next.to_string());

        let resources: Vec<Resource> = meetings
            .iter()
            .skip(offset)
            .take(PAGE_SIZE)
            .map(|m| {
                Resource::new(
                    format!("nootle://meetings/{}/transcript", m.id),
                    format!("Transcript: {}", m.title),
                )
                .with_title(format!("Transcript for {}", m.title))
                .with_description(format!(
                    "Full transcript for meeting '{}' ({})",
                    m.title, m.start_time
                ))
                .with_mime_type("text/plain")
            })
            .collect();

        let mut result = ListResourcesResult::with_all_items(resources);
        result.next_cursor = next_cursor;
        Ok(result)
    }

    async fn read_resource(
        &self,
        request: ReadResourceRequestParams,
        _ctx: rmcp::service::RequestContext<RoleServer>,
    ) -> Result<ReadResourceResponse, McpError> {
        let uri = &request.uri;

        // Parse nootle://meetings/{id}/transcript
        if let Some(meeting_id) = uri
            .strip_prefix("nootle://meetings/")
            .and_then(|rest| rest.strip_suffix("/transcript"))
        {
            let segments = self.db.get_transcript(meeting_id).map_err(|e| {
                McpError::internal_error(format!("Failed to get transcript: {}", e), None)
            })?;

            let transcript_text = segments
                .iter()
                .map(transcript_line)
                .collect::<Vec<_>>()
                .join("\n");

            Ok(
                ReadResourceResult::new(vec![ResourceContents::text(transcript_text, uri.clone())])
                    .into(),
            )
        } else {
            // The current spec reports unknown resources as invalid params.
            Err(McpError::invalid_params(
                "Resource not found",
                Some(json!({ "uri": uri })),
            ))
        }
    }

    async fn list_resource_templates(
        &self,
        _request: Option<PaginatedRequestParams>,
        _ctx: rmcp::service::RequestContext<RoleServer>,
    ) -> Result<ListResourceTemplatesResult, McpError> {
        let templates =
            vec![
                ResourceTemplate::new("nootle://meetings/{id}/transcript", "Meeting Transcript")
                    .with_title("Meeting Transcript")
                    .with_description("Full transcript for a specific meeting")
                    .with_mime_type("text/plain"),
            ];

        Ok(ListResourceTemplatesResult::with_all_items(templates))
    }
}

/// Serves MCP over stdin/stdout until the client disconnects. Nothing else
/// may write to stdout meanwhile, so log to stderr.
pub fn serve_stdio(db: Database, read_only: bool) -> Result<(), Box<dyn std::error::Error>> {
    use rmcp::ServiceExt;

    let db = Arc::new(db);
    let server = if read_only {
        NootleMcpServer::read_only(db)
    } else {
        NootleMcpServer::new(db)
    };
    tokio::runtime::Runtime::new()?.block_on(async {
        let service = server.serve(rmcp::transport::stdio()).await?;
        service.waiting().await?;
        Ok(())
    })
}

/// Format milliseconds as HH:MM:SS.mmm
fn format_ms(ms: i64) -> String {
    let secs = ms / 1000;
    let (hours, minutes, seconds) = (secs / 3600, (secs % 3600) / 60, secs % 60);
    format!("{hours:02}:{minutes:02}:{seconds:02}.{:03}", ms % 1000)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::{Database, NewMeeting, NewTranscriptSegment};

    #[test]
    fn read_only_server_offers_only_reading_tools() {
        let db = Arc::new(Database::new_in_memory().unwrap());
        let all = NootleMcpServer::new(db.clone()).tool_router.list_all();
        let read_only = NootleMcpServer::read_only(db).tool_router.list_all();
        assert!(!read_only.is_empty() && read_only.len() < all.len());
        for tool in &read_only {
            assert_eq!(
                tool.annotations.as_ref().and_then(|a| a.read_only_hint),
                Some(true),
                "{}",
                tool.name
            );
        }
        let names: Vec<&str> = read_only.iter().map(|t| t.name.as_ref()).collect();
        assert!(!names.contains(&"delete_meeting"));
        assert!(names.contains(&"list_meeting_annotations"));
        for write in [
            "add_meeting_annotation",
            "resolve_meeting_annotation",
            "delete_meeting_annotation",
        ] {
            assert!(!names.contains(&write), "{write}");
        }
    }

    /// The tools/list JSON, compared to a fixture so refactors can't change
    /// any tool's name, schema, description or annotations unnoticed. Run
    /// with UPDATE_SNAPSHOTS=1 to rewrite the fixture after a deliberate change.
    #[test]
    fn tool_list_matches_snapshot() {
        let db = Arc::new(Database::new_in_memory().unwrap());
        let tools = NootleMcpServer::new(db).tool_router.list_all();
        let json = serde_json::to_string_pretty(&tools).unwrap() + "\n";
        let path = concat!(env!("CARGO_MANIFEST_DIR"), "/tests/fixtures/mcp_tools.json");
        if std::env::var_os("UPDATE_SNAPSHOTS").is_some() {
            std::fs::write(path, &json).unwrap();
        }
        assert_eq!(json, std::fs::read_to_string(path).unwrap());
    }

    fn setup_test_db() -> Arc<Database> {
        let db = Database::new_in_memory().unwrap();

        let meeting = db
            .create_meeting(NewMeeting {
                title: "Test Meeting".to_string(),
                calendar_event_id: None,
                template_id: None,
            })
            .unwrap();

        for (speaker, text, start_ms, confidence) in [
            (
                "Alice",
                "Hello everyone, welcome to the test meeting.",
                0,
                0.95,
            ),
            (
                "Bob",
                "Thanks Alice, let's discuss the project updates.",
                3000,
                0.92,
            ),
        ] {
            db.create_transcript_segment(NewTranscriptSegment {
                meeting_id: meeting.id.clone(),
                speaker_label: speaker.to_string(),
                text: text.to_string(),
                start_ms,
                end_ms: start_ms + 3000,
                confidence,
            })
            .unwrap();
        }

        Arc::new(db)
    }

    #[test]
    fn test_server_creation() {
        let db = setup_test_db();
        let server = NootleMcpServer::new(db);
        let info = server.get_info();
        assert_eq!(info.server_info.name, "nootle-mcp");
        assert!(info.capabilities.tools.is_some());
        assert!(info.capabilities.resources.is_some());
    }

    #[test]
    fn test_page() {
        let first = page((0..120).collect(), 0, PAGE_SIZE);
        assert_eq!(first["items"].as_array().unwrap().len(), 50);
        assert_eq!(first["total"], 120);
        assert_eq!(first["next_offset"], 50);

        let last = page((0..120).collect(), 100, PAGE_SIZE);
        assert_eq!(last["items"][0], 100);
        assert!(last["next_offset"].is_null());
    }

    #[tokio::test]
    async fn test_list_calendar_events_bounds_hours() {
        let server = NootleMcpServer::new(Arc::new(Database::new_in_memory().unwrap()));
        for hours in [0, 169] {
            let result = server
                .list_calendar_events(Parameters(CalendarEventsParams { hours: Some(hours) }))
                .await
                .unwrap();
            assert_eq!(result.is_error, Some(true), "{hours}");
        }
    }

    #[test]
    fn test_format_ms() {
        assert_eq!(format_ms(0), "00:00:00.000");
        assert_eq!(format_ms(1500), "00:00:01.500");
        assert_eq!(format_ms(65000), "00:01:05.000");
        assert_eq!(format_ms(3661500), "01:01:01.500");
    }

    #[tokio::test]
    async fn test_list_meetings_tool() {
        let db = setup_test_db();
        let server = NootleMcpServer::new(db);

        let params = ListMeetingsParams {
            search: None,
            labels: LabelArgs::default(),
            include_archived: false,
            offset: 0,
        };
        let result = server.list_meetings(Parameters(params)).await;
        assert!(result.is_ok());
        let result = result.unwrap();
        let text = result.content[0].as_text().expect("Expected text content");
        assert!(text.text.contains("Test Meeting"));
    }

    #[test]
    fn test_search_transcripts_tool() {
        let db = setup_test_db();
        let server = NootleMcpServer::new(db);

        let params = SearchTranscriptsParams {
            query: "project updates".to_string(),
            labels: LabelArgs::default(),
            offset: 0,
        };
        let result = server.search_transcripts(Parameters(params));
        assert!(result.is_ok());
        let result = result.unwrap();
        let text = result.content[0].as_text().expect("Expected text content");
        assert!(text.text.contains("project updates"));
    }

    /// The tool's JSON output, or its error text as a JSON string.
    fn output(result: Result<CallToolResult, McpError>) -> (bool, serde_json::Value) {
        let result = result.unwrap();
        let text = &result.content[0].as_text().unwrap().text;
        let is_error = result.is_error == Some(true);
        let value = serde_json::from_str(text).unwrap_or_else(|_| json!(text));
        (is_error, value)
    }

    fn meeting_id(db: &Database) -> String {
        db.list_meetings(None, true, &Default::default()).unwrap()[0]
            .id
            .clone()
    }

    /// Adds an insight to the test meeting, returning its ID.
    fn add_insight(db: &Database, insight_type: &str, content: &str, at: Option<i64>) -> String {
        db.create_insight(crate::db::NewInsight {
            meeting_id: meeting_id(db),
            insight_type: insight_type.into(),
            content: content.into(),
            context: None,
            transcript_start_ms: at,
            transcript_end_ms: None,
        })
        .unwrap()
        .id
    }

    /// Adds an action item assigned to Alice, returning its ID.
    fn add_action_item(db: &Database, content: &str, at: Option<i64>, due: Option<&str>) -> String {
        db.create_action_item(crate::db::NewActionItem {
            insight_id: add_insight(db, "action_item", content, at),
            assignee: Some("Alice".into()),
            due_date: due.map(Into::into),
        })
        .unwrap()
        .id
    }

    #[test]
    fn test_update_meeting() {
        let db = setup_test_db();
        let server = NootleMcpServer::new(db.clone());
        let id = meeting_id(&db);
        let update = |title: Option<&str>, status: Option<&str>, template_id: Option<&str>| {
            server.update_meeting(Parameters(UpdateMeetingParams {
                id: id.clone(),
                title: title.map(Into::into),
                status: status.map(Into::into),
                template_id: template_id.map(Into::into),
                notes: Some("- ship it".into()),
            }))
        };

        let (err, meeting) = output(update(Some(" Renamed "), Some("archived"), None));
        assert!(!err);
        assert_eq!(meeting["title"], "Renamed");
        assert_eq!(meeting["status"], "archived");
        assert_eq!(meeting["raw_notes"], "- ship it");

        let (err, msg) = output(update(None, Some("bogus"), None));
        assert!(err);
        assert!(msg.as_str().unwrap().contains("Invalid meeting status"));
        let (err, msg) = output(update(None, None, Some("nope")));
        assert!(err);
        assert!(msg.as_str().unwrap().contains("Template 'nope' not found"));
        let (err, _) = output(update(Some("  "), None, None));
        assert!(err);
    }

    #[tokio::test]
    async fn test_labels_and_meeting_filter() {
        let db = setup_test_db();
        let server = NootleMcpServer::new(db.clone());
        let id = meeting_id(&db);
        let save =
            |id: Option<&str>, name: Option<&str>, color: Option<&str>, icon: Option<&str>| {
                output(server.save_label(Parameters(SaveLabelParams {
                    id: id.map(Into::into),
                    name: name.map(Into::into),
                    color: color.map(Into::into),
                    icon: icon.map(Into::into),
                })))
            };

        let (err, msg) = save(None, Some("Ops"), Some("red"), None);
        assert!(err, "{msg}");
        assert!(save(None, Some("Ops"), None, None).0);
        let (_, label) = save(None, Some("Ops"), Some("#aa0000"), Some("bolt"));
        let label_id = label["id"].as_str().unwrap().to_string();

        let (_, label) = save(Some(&label_id), Some("Infra"), None, Some(""));
        assert_eq!(label["name"], "Infra");
        assert_eq!(label["color"], "#aa0000");
        assert!(label["icon"].is_null());

        let (err, _) = output(server.update_meeting_labels(Parameters(
            UpdateMeetingLabelsParams {
                meeting_id: id.clone(),
                add: vec!["missing".into()],
                remove: vec![],
            },
        )));
        assert!(err);
        let (_, labels) = output(server.update_meeting_labels(Parameters(
            UpdateMeetingLabelsParams {
                meeting_id: id.clone(),
                add: vec![label_id.clone()],
                remove: vec![],
            },
        )));
        assert_eq!(labels[0]["name"], "Infra");

        let list = |args: serde_json::Value| {
            server.list_meetings(Parameters(serde_json::from_value(args).unwrap()))
        };
        assert_eq!(
            output(list(json!({ "label_id": label_id })).await).1["items"][0]["labels"][0],
            "Infra"
        );
        assert_eq!(
            output(list(json!({ "labels": ["infra"] })).await).1["total"],
            1
        );
        assert_eq!(
            output(list(json!({ "exclude_labels": "Infra" })).await).1["total"],
            0
        );
        let (err, _) = output(list(json!({ "exclude_labels": ["Typo"] })).await);
        assert!(err, "an unknown label must not silently filter nothing");
        let search = |args: serde_json::Value| {
            output(server.search_transcripts(Parameters(serde_json::from_value(args).unwrap()))).1
                ["total"]
                .clone()
        };
        assert_eq!(search(json!({ "query": "project updates" })), 1);
        assert_eq!(
            search(json!({ "query": "project updates", "exclude_labels": ["Infra"] })),
            0
        );

        let (_, result) = output(server.delete(Parameters(DeleteParams {
            kind: DeleteKind::Label,
            id: label_id,
        })));
        assert!(result["deleted"].is_string());
        assert!(db.get_meeting_labels(&id).unwrap().is_empty());
    }

    #[tokio::test]
    async fn test_annotations() {
        let db = setup_test_db();
        let server = NootleMcpServer::new(db.clone());
        let id = meeting_id(&db);
        let add = |start_ms: i64, end_ms: Option<i64>| AddAnnotationParams {
            meeting_id: id.clone(),
            start_ms,
            end_ms,
            kind: crate::db::AnnotationKind::Flag,
            body: "This contradicts **ADR-12**".into(),
        };
        let pinned = server
            .annotate(add(3_500, Some(5_000)), "claude-code".into())
            .unwrap();
        assert_eq!(
            (pinned.kind, pinned.author.as_str()),
            (crate::db::AnnotationKind::Flag, "claude-code")
        );
        // The transcript ends at 6s.
        assert!(server.annotate(add(7_000, None), String::new()).is_err());

        let (_, meeting) = output(
            server
                .get_meeting(Parameters(GetMeetingParams {
                    id: id.clone(),
                    transcript_offset: 0,
                    include_segment_ids: false,
                }))
                .await,
        );
        assert_eq!(meeting["annotations"][0]["end_ms"], 5_000);

        let (err, resolved) = output(server.resolve_meeting_annotation(Parameters(
            ResolveAnnotationParams {
                id: pinned.id.clone(),
                resolved: true,
            },
        )));
        assert!(!err && resolved["resolved"] == true);
        let (_, listed) = output(
            server.list_meeting_annotations(Parameters(MeetingPageParams {
                meeting_id: id.clone(),
                offset: 0,
            })),
        );
        assert!(listed["items"][0]["resolved_at"].is_string());

        output(server.delete_meeting_annotation(Parameters(IdParams {
            id: pinned.id.clone(),
        })));
        assert!(db.get_meeting_annotations(&id).unwrap().is_empty());
    }

    #[tokio::test]
    async fn test_get_meeting_segment_ids_and_edit() {
        let db = setup_test_db();
        let server = NootleMcpServer::new(db.clone());
        let id = meeting_id(&db);
        let segment = db.get_transcript(&id).unwrap()[0].clone();

        let (_, meeting) = output(
            server
                .get_meeting(Parameters(GetMeetingParams {
                    id: id.clone(),
                    transcript_offset: 0,
                    include_segment_ids: true,
                }))
                .await,
        );
        let line = meeting["transcript"]["items"][0].as_str().unwrap();
        assert!(line.starts_with(&format!("{} [00:00:00.000] Alice:", segment.id)));
        assert!(meeting["labels"].as_array().unwrap().is_empty());

        let (err, _) = output(
            server
                .edit_transcript_segment(Parameters(EditSegmentParams {
                    segment_id: segment.id.clone(),
                    text: "Hello everyone, welcome to the demo meeting.".into(),
                }))
                .await,
        );
        assert!(!err);
        assert!(db.get_transcript(&id).unwrap()[0].text.contains("demo"));
    }

    #[test]
    fn test_update_action_item_keeps_omitted_fields() {
        let db = setup_test_db();
        let server = NootleMcpServer::new(db.clone());
        let item_id = add_action_item(&db, "Write the doc", None, Some("2026-01-01"));
        let update = |status: Option<&str>, assignee: Option<&str>, due_date: Option<&str>| {
            output(
                server.update_action_item(Parameters(UpdateActionItemParams {
                    id: item_id.clone(),
                    status: status.map(Into::into),
                    assignee: assignee.map(Into::into),
                    due_date: due_date.map(Into::into),
                })),
            )
        };

        let (_, updated) = update(Some("done"), Some("Bob"), None);
        assert_eq!(updated["status"], "done");
        assert_eq!(updated["assignee"], "Bob");
        assert_eq!(updated["due_date"], "2026-01-01");
        let (_, updated) = update(None, None, Some(""));
        assert_eq!(updated["assignee"], "Bob");
        assert!(updated["due_date"].is_null());
        assert!(update(Some("finished"), None, None).0);
    }

    #[test]
    fn test_dismiss_insights_hides_them_from_the_feed_only() {
        let db = setup_test_db();
        let server = NootleMcpServer::new(db.clone());
        let meeting = meeting_id(&db);
        let insight_id = add_insight(&db, "decision", "Ship on Friday", None);
        let dismiss = |dismissed: bool| {
            output(server.dismiss_insights(Parameters(DismissInsightsParams {
                ids: vec![insight_id.clone()],
                dismissed,
            })))
            .1["changed"]
                .clone()
        };
        let feed = || db.get_insight_feed(None, None, None, None).unwrap().len();

        assert_eq!(feed(), 1);
        assert_eq!(dismiss(true), 1);
        assert_eq!(dismiss(true), 0);
        assert_eq!(feed(), 0);
        let kept = db.get_insights_for_meeting(&meeting).unwrap();
        assert_eq!(kept.len(), 1);
        assert!(kept[0].dismissed_at.is_some());
        assert_eq!(
            db.get_all_insights(None, None, None, None).unwrap().len(),
            1
        );
        assert_eq!(dismiss(false), 1);
        assert_eq!(feed(), 1);
    }

    #[test]
    fn test_commitments() {
        let db = setup_test_db();
        let server = NootleMcpServer::new(db.clone());
        let item_id = add_action_item(&db, "Send the deck", Some(3000), None);
        let list = |owner: Option<&str>, status: Option<&str>| {
            output(server.list_commitments(Parameters(ListCommitmentsParams {
                owner: owner.map(Into::into),
                status: status.map(Into::into),
                offset: 0,
            })))
        };
        let (_, open) = list(Some("alice"), Some("open"));
        assert_eq!(open["total"], 1);
        assert_eq!(open["items"][0]["id"], item_id.as_str());
        assert_eq!(list(Some("Bob"), None).1["total"], 0);
        assert!(list(None, Some("finished")).0);

        let (_, updated) = output(server.update_commitment(Parameters(UpdateCommitmentParams {
            id: item_id.clone(),
            status: "dropped".into(),
        })));
        assert_eq!(updated["status"], "dropped");
        assert_eq!(
            db.get_insight_by_action_item(&item_id)
                .unwrap()
                .status
                .as_deref(),
            Some("cancelled")
        );
    }

    #[test]
    fn test_settings() {
        let db = setup_test_db();
        let server = NootleMcpServer::new(db.clone());
        let set = |key: &str, value: &str| {
            output(server.set_setting(Parameters(SetSettingParams {
                key: key.into(),
                value: value.into(),
            })))
            .0
        };
        assert!(!set("detection_enabled", "false"));
        assert!(!set("summarization_provider", "ollama"));
        assert!(set("detection_enabled", "off"));
        assert!(set(crate::remote::ENABLED_SETTING, "true"));
        assert!(set("api_key", "x"));

        let (_, settings) = output(server.get_settings());
        assert_eq!(settings["detection_enabled"], "false");
        assert_eq!(settings["summarization_provider"], "ollama");
        assert!(settings[crate::remote::ENABLED_SETTING].is_null());
    }

    #[tokio::test]
    async fn test_scratch_notes_and_dictionary() {
        let db = setup_test_db();
        let server = NootleMcpServer::new(db.clone());
        let id = meeting_id(&db);
        let (_, note) = output(server.add_scratch_note(Parameters(AddScratchNoteParams {
            meeting_id: id.clone(),
            content: "follow up".into(),
            timestamp_ms: 1500,
        })));
        assert_eq!(db.get_scratch_notes(&id).unwrap().len(), 1);
        output(server.delete(Parameters(DeleteParams {
            kind: DeleteKind::ScratchNote,
            id: note["id"].as_str().unwrap().into(),
        })));
        assert!(db.get_scratch_notes(&id).unwrap().is_empty());

        let (_, entry) = output(server.save_dictionary_entry(Parameters(
            SaveDictionaryEntryParams {
                id: None,
                term: "Alyce".into(),
                misheard: Some(vec!["Alice".into()]),
            },
        )));
        // Omitted variants are kept.
        let (_, entry) = output(server.save_dictionary_entry(Parameters(
            SaveDictionaryEntryParams {
                id: Some(entry["id"].as_str().unwrap().into()),
                term: "Alysse".into(),
                misheard: None,
            },
        )));
        assert_eq!(entry["term"], "Alysse");
        assert_eq!(entry["misheard"][0], "Alice");
        let (_, applied) = output(
            server
                .apply_dictionary(Parameters(MeetingIdParams {
                    meeting_id: id.clone(),
                }))
                .await,
        );
        assert_eq!(applied["changed_segments"], 1);
    }

    #[tokio::test]
    async fn test_analytics_and_export() {
        let db = setup_test_db();
        let server = NootleMcpServer::new(db.clone());
        let id = meeting_id(&db);
        let (_, analytics) = output(
            server
                .get_meeting_analytics(Parameters(MeetingIdParams {
                    meeting_id: id.clone(),
                }))
                .await,
        );
        assert_eq!(analytics["speakers"].as_array().unwrap().len(), 2);
        // Computed on first request and saved.
        assert_eq!(db.get_speaker_analytics(&id).unwrap().len(), 2);

        let export = |format: &str| {
            server.export_meeting(Parameters(ExportMeetingParams {
                meeting_id: id.clone(),
                format: format.into(),
            }))
        };
        let (_, srt) = output(export("srt").await);
        assert!(srt["content"].as_str().unwrap().contains("Alice"));
        assert!(output(export("pdf").await).0);
    }

    #[tokio::test]
    async fn test_rename_speaker_without_search_model() {
        let db = setup_test_db();
        let server = NootleMcpServer::new(db.clone());
        let id = meeting_id(&db);
        let (err, result) = output(
            server
                .rename_speaker(Parameters(RenameSpeakerParams {
                    meeting_id: id.clone(),
                    from: "Bob".into(),
                    to: "Robert".into(),
                }))
                .await,
        );
        assert!(!err, "{result}");
        assert_eq!(result["changed_segments"], 1);
        assert_eq!(db.get_transcript(&id).unwrap()[1].speaker_label, "Robert");
    }
}
