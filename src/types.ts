import type { PlanInterval } from "@/lib/plan";

export interface Meeting {
  id: string;
  title: string;
  start_time: string;
  end_time: string | null;
  audio_path: string | null;
  status: "recording" | "transcribing" | "summarized" | "archived" | "idle";
  calendar_event_id: string | null;
  raw_notes: string | null;
  enriched_notes: string | null;
  template_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface RecordingStatus {
  meeting_id: string;
  paused: boolean;
  /** Recorded time so far, not counting pauses. */
  elapsed_ms: number;
  /** Latest microphone input level (RMS, 0–1). */
  mic_level: number;
  /** Latest system audio level; null when system audio isn't captured. */
  system_level: number | null;
}

/** The recording is about to stop because the meeting looks over. */
export interface PendingAutoStop {
  reason:
    | { kind: "call_ended"; app: string }
    | { kind: "silence" }
    | { kind: "calendar_over"; title: string };
  message: string;
  /** Unix milliseconds. */
  stop_at: number;
}

export interface CalendarEvent {
  id: string;
  title: string;
  start: string;
  end: string;
  calendar: string | null;
  location: string | null;
  meeting_url: string | null;
  attendee_count: number;
  /** Invitees with a name in the calendar. */
  attendees?: string[];
  /** The other invitees' email addresses. */
  attendee_emails?: string[];
  /** The event's description, usually its agenda. */
  notes?: string | null;
}

/** An open action item, as the brief and the daily digest list it. */
export interface BriefItem {
  id: string;
  content: string;
  assignee: string | null;
  due_date: string | null;
  meeting_id: string;
  meeting_title: string | null;
}

/** A year of meetings in numbers. */
export interface YearInReview {
  year: number;
  meetings: number;
  minutes: number;
  /** Meetings started in each month, January first. */
  months: number[];
  active_days: number;
  longest: { id: string; title: string; minutes: number } | null;
  people: { name: string; meetings: number }[];
  labels: { name: string; color: string; meetings: number }[];
  action_items: number;
  action_items_done: number;
  decisions: number;
  /** You first, then whoever made the most commitments; dropped ones left out. */
  follow_through: { name: string; made: number; kept: number }[];
  /** Words and two-word phrases in the most meeting titles, most first. */
  topics: { name: string; meetings: number }[];
}

export interface DailyDigest {
  meetings: {
    id: string;
    title: string;
    start_time: string;
    minutes: number;
    decisions: string[];
    summary: string | null;
  }[];
  new_items: BriefItem[];
  due_items: BriefItem[];
}

/** A pre-meeting brief, assembled on the Mac from what Nootle already has. */
export interface MeetingBrief {
  event: CalendarEvent;
  attendees: {
    name: string;
    /** Their name in People, when it differs from the calendar's. */
    person: string | null;
    last_met: string | null;
    meeting_count: number;
  }[];
  open_items: BriefItem[];
  last_meeting: {
    id: string;
    title: string;
    start_time: string;
    decisions: string[];
    summary: string | null;
  } | null;
  documents: {
    document_id: string;
    title: string;
    locator: string | null;
    snippet: string;
  }[];
}

export interface UpcomingEvents {
  status: "granted" | "denied" | "undetermined";
  events: CalendarEvent[];
}

export interface TranscriptSegment {
  id: string;
  meeting_id: string;
  speaker_label: string;
  text: string;
  start_ms: number;
  end_ms: number;
  confidence: number;
}

export type SpeakerClue = "introduced" | "voice" | "addressed" | "call" | "calendar";

export interface SpeakerCandidate {
  name: string;
  confidence: number;
  reasons: SpeakerClue[];
}

/** An unnamed speaker and who they might be. */
export interface SpeakerSuggestion {
  label: string;
  quote: string;
  quote_ms: number;
  candidates: SpeakerCandidate[];
}

export interface Label {
  id: string;
  name: string;
  color: string;
  icon: string | null;
  created_at: string;
}

export interface MeetingLabelEntry {
  meeting_id: string;
  label: Label;
}

export interface Template {
  id: string;
  name: string;
  description: string;
  sections: string;
  auto_apply_rules: string;
  prompt: string;
  is_builtin: boolean;
  is_favorite: boolean;
  is_auto_run: boolean;
  created_at: string;
  /** A built-in template's stable key, e.g. "follow-up-email"; null for your own. */
  slug: string | null;
}

export interface Summary {
  id: string;
  meeting_id: string;
  template_id: string | null;
  provider: string;
  model: string;
  content: string;
  created_at: string;
}

/** A meeting's summary generation, from `get_summary_job` and `summary-job` events. */
export interface SummaryJob {
  meeting_id: string;
  running: boolean;
  error: string | null;
}

export interface ModelInfo {
  id: string;
  name: string;
  provider: string;
}

export interface ChatMessage {
  role: "user" | "assistant" | "system";
  content: string;
  /** Changes Ask Nootle made to the meeting while replying. */
  actions?: ChatActionOutcome[];
}

/** One change Ask Nootle made (or couldn't make), worded for the user. */
export interface ChatActionOutcome {
  ok: boolean;
  summary: string;
  /** Where the change can be seen outside Nootle, such as a new Linear issue. */
  url?: string;
  /** The in-app page where a failure can be fixed. */
  fix?: string;
  /** Set while it waits for the user to send it to another tool. */
  pending?: { id: string; preview?: string; local?: boolean };
}

/** Ask Nootle's answer in a meeting, with the changes it made. */
export interface MeetingChatReply {
  reply: string;
  actions: ChatActionOutcome[];
}

/** One spoken line of an Ask the Room recap or answer. */
export interface RecapLine {
  speaker: string;
  text: string;
  voice: string;
  start_ms: number;
  end_ms: number;
}

export interface AudioRecap {
  meeting_id: string;
  audio_path: string;
  lines: RecapLine[];
  provider: string;
  model: string;
  created_at: string;
}

export interface RoomAnswer {
  line: RecapLine;
  audio_path: string;
}

export interface DetectedMeeting {
  display_name: string;
}

export interface LinearTicket {
  id: string;
  summary_id: string;
  meeting_id: string;
  linear_issue_url: string;
  linear_identifier: string;
  title: string;
  team_id: string;
  project_id: string | null;
  created_at: string;
}

export interface LinearTeam {
  id: string;
  name: string;
  key: string;
}

export interface LinearProject {
  id: string;
  name: string;
}

export interface MeetingSource {
  type?: "meeting";
  meeting_id: string;
  meeting_title: string;
  start_ms: number;
  end_ms: number;
}

export interface DocumentSource {
  type: "document";
  document_id: string;
  document_title: string;
  /** "Page 3", "Slide 2", "Sheet: Budget". */
  locator: string | null;
  location: string;
  snippet: string;
}

/** A passage an answer drew on: a moment in a meeting, or part of a document. */
export type ChatSource = MeetingSource | DocumentSource;

/** What Ask answers from. */
export type AskScope = "all" | "meetings" | "knowledge";

/** A Google Drive for desktop folder not yet in the knowledge base. */
export interface DriveFolder {
  account: string;
  path: string;
}

export interface KnowledgeSource {
  id: string;
  kind: "folder" | "file" | "url";
  location: string;
  name: string;
  tags: string[];
  status: "pending" | "indexing" | "ready" | "error";
  error: string | null;
  last_indexed_at: string | null;
  created_at: string;
  document_count: number;
}

export interface KnowledgeDocument {
  id: string;
  location: string;
  title: string;
  kind: string;
  chunk_count: number;
}

export interface KnowledgeHit {
  chunk_id: string;
  document_id: string;
  document_title: string;
  location: string;
  locator: string | null;
  text: string;
  source_name: string;
  tags: string[];
}

export interface LiveAssistCard {
  id: string;
  question: string;
  answer: string | null;
  sources: ChatSource[];
  automatic: boolean;
  /** Set on a reminder of an open commitment; `question` holds its text. */
  commitment_id: string | null;
}

/** What the menu bar popover shows about the recording. */
export interface MenuBarStatus {
  recording: RecordingStatus | null;
  /** The recorded meeting's title. */
  title: string | null;
  /** The newest Live Assist card for the recorded meeting. */
  live_assist: LiveAssistCard | null;
}

export interface GlobalChatResponse {
  response: string;
  sources: ChatSource[];
  /** What Ask Nootle sent to other tools, such as a new Linear issue. */
  actions: ChatActionOutcome[];
}

export interface GlobalChatMessage {
  role: "user" | "assistant" | "system";
  content: string;
  sources?: ChatSource[];
  actions?: ChatActionOutcome[];
}

export interface EmbeddingStatus {
  embedded: number;
  total: number;
  model_available: boolean;
}

export interface InsightType {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  extraction_prompt: string;
  icon: string;
  has_action_fields: boolean;
  is_builtin: boolean;
  created_at: string;
}

export interface ChatConversation {
  id: string;
  title: string;
  created_at: string;
  updated_at: string;
}

export interface ChatMessageRecord {
  id: string;
  role: "user" | "assistant" | "system";
  content: string;
  sources_json: string | null;
  actions_json: string | null;
  created_at: string;
}

export interface ScratchNote {
  id: string;
  meeting_id: string;
  content: string;
  timestamp_ms: number;
  created_at: string;
}

export type AnnotationKind = "comment" | "highlight" | "flag";

/** A comment, highlight, or flag pinned to a meeting: your highlights, or an agent's over MCP or the CLI. */
export interface MeetingAnnotation {
  id: string;
  meeting_id: string;
  start_ms: number;
  /** Set when it highlights a range rather than a moment. */
  end_ms: number | null;
  kind: AnnotationKind;
  /** Markdown. */
  body: string;
  /** The MCP client's name, "cli", or "You" for your own highlights. */
  author: string;
  /** Made by you in the app rather than by an agent. */
  by_user: boolean;
  created_at: string;
  resolved_at: string | null;
}

/** A meeting translated into another language with the chosen AI. */
export interface MeetingTranslation {
  language: string;
  /** Each transcript line's translation, by segment id; lines missing here show in the original. */
  segments: Record<string, string>;
  /** Each summary's translation, by summary id. */
  summaries: Record<string, string>;
  provider: string;
  model: string;
  created_at: string;
}

/** A picture of content shared on screen during a meeting. */
export interface Snapshot {
  id: string;
  meeting_id: string;
  image_path: string;
  /** Text read off the image. */
  text: string;
  offset_ms: number;
  created_at: string;
  /** What was said while it was on screen, once a slide recap is made. */
  recap?: string | null;
}

/** A snapshot numbered in meeting order, on screen from `offset_ms` to `end_ms`. */
export interface Slide extends Snapshot {
  /** What summaries cite as `[slide N]`. */
  number: number;
  end_ms: number;
  /** The first meaningful line of text read off it. */
  headline: string;
}

export interface Recipe {
  id: string;
  name: string;
  description: string;
  slash_command: string;
  prompt_template: string;
  output_format: string;
  is_builtin: boolean;
  created_at: string;
  updated_at: string;
}

export interface InsightWithActionItem {
  id: string;
  meeting_id: string;
  type: string;
  content: string;
  context: string | null;
  transcript_start_ms: number | null;
  created_at: string;
  action_item_id: string | null;
  assignee: string | null;
  due_date: string | null;
  status: "open" | "done" | null;
  linear_ticket_id: string | null;
  meeting_title: string | null;
  meeting_start_time: string | null;
}

/** A moment in a later meeting that showed a commitment done or slipped. */
export interface CommitmentEvidence {
  meeting_id: string;
  meeting_title: string;
  meeting_start_time: string;
  verdict: "done" | "slipped";
  timestamp_ms: number | null;
  quote: string | null;
}

export type CommitmentStatus = "open" | "done" | "slipped" | "dropped";

/** An action item someone owns, followed across later meetings. `id` is the action item's. */
export interface Commitment {
  id: string;
  owner: string;
  content: string;
  due_date: string | null;
  status: CommitmentStatus;
  meeting_id: string;
  meeting_title: string;
  meeting_start_time: string;
  transcript_start_ms: number | null;
  /** Meetings recorded since it was made. */
  meetings_since: number;
  evidence: CommitmentEvidence | null;
}

/** A meeting's share link on nootle.ai; `url` carries the decryption key after `#`. */
/** How to connect an AI app to the AI connector (nootle.ai's MCP server). */
export interface ConnectorAccess {
  server_url: string;
  /** Pasted when the AI app asks you to sign in. */
  key: string;
}

/** An AI app asking, through nootle.ai, to sign in to the AI connector. */
export interface ConnectorSignIn {
  request: string;
  client_name: string;
  redirect_host: string;
  /** Whether nootle.ai recognises that host as an AI app people commonly connect. */
  known: boolean;
}

export interface ShareAll {
  enabled: boolean;
  include_transcript: boolean;
}

export interface MeetingAiSharing {
  shares_all: boolean;
  include_transcript: boolean;
  uploaded: boolean;
}

export const SHARE_ALL_OFF: ShareAll = { enabled: false, include_transcript: false };

export interface MeetingShare {
  meeting_id: string;
  url: string;
  include_transcript: boolean;
  ai_access: boolean;
  updated_at: string;
}

export interface Integration {
  id: string;
  integration_type: string;
  name: string;
  created_at: string;
}

export interface Workflow {
  id: string;
  name: string;
  description: string | null;
  icon: string | null;
  integration_id: string;
  action_type: string;
  config_json: string;
  is_enabled: boolean;
  created_at: string;
}

export interface WorkflowRun {
  id: string;
  meeting_id: string;
  workflow_id: string;
  status: "pending" | "running" | "completed" | "failed";
  result_json: string | null;
  error: string | null;
  started_at: string;
  workflow_name: string | null;
}

export interface DictionaryEntry {
  id: string;
  term: string;
  misheard: string[];
  source: "manual" | "learned" | "imported";
  created_at: string;
}

export interface DictionaryImportSummary {
  added: number;
  updated: number;
}

export interface LearnedCorrection {
  from: string;
  to: string;
}

export interface SegmentEditResult {
  learned: LearnedCorrection[];
  corrected_segments: number;
}

export interface AccountStatus {
  signedIn: boolean;
  email: string | null;
  pro: boolean;
  paidPro: boolean;
  source: "plan" | "bonus" | "trial" | null;
  plan: {
    tier: "free" | "pro";
    interval?: PlanInterval;
    status?: "active" | "trialing" | "past_due" | "canceled" | "revoked";
    renewsAt?: string;
    endsAt?: string;
  } | null;
  trialEndsAt: string;
  trialDays: number;
  trialDaysLeft: number;
  proUntil: string | null;
  referral: { code: string; url: string; joined: number; paid: number; monthsEarned: number } | null;
  offline: boolean;
}
