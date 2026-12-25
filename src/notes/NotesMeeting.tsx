import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import ReactMarkdown, { type Components } from "react-markdown";
import { invoke, convertFileSrc } from "@tauri-apps/api/core";
import {
  AlignLeft,
  Archive,
  ArchiveRestore,
  AudioLines,
  BarChart3,
  BookA,
  PanelRight,
  Copy,
  FileText,
  Headphones,
  Images,
  Languages,
  Lightbulb,
  Link2,
  ListPlus,
  Mail,
  MoreHorizontal,
  NotebookPen,
  Presentation,
  Rows3,
  Search,
  Square,
  SquareArrowOutUpRight,
  Ticket,
  Trash2,
  Zap,
} from "lucide-react";
import { AskDock } from "@/notes/AskDock";
import { ResizeHandle } from "@/components/ResizeHandle";
import { NotesDocActions } from "@/notes/BackRow";
import { CreateTicketButton, InsightsPanel, QUICK_ACTIONS, pluralLines, speakerColors } from "@/pages/MeetingDetail";
import { BackToMeeting, TranscriptView } from "@/notes/TranscriptView";
import { MeetingPlayer } from "@/notes/MeetingPlayer";
import { InspectorTabs, InspectorToggle, ShareButton, ViewPicker, type ViewTab } from "@/notes/MeetingViewTabs";
import { MeetingLabels } from "@/notes/MeetingLabels";
import { MeetingSlideRecap, MeetingSlideStrip } from "@/notes/MeetingSlides";
import { MeetingSnapshots } from "@/notes/MeetingSnapshots";
import { clock } from "@/notes/MeetingClock";
import { Markdown, SafeLink, rehypePlugins, remarkPlugins } from "@/components/Markdown";
import { AnnotationMarkers } from "@/components/Annotations";
import { writeClipboard } from "@/components/CopyButton";
import { NotesEditor } from "@/components/NotesEditor";
import { ActionItemCheckbox } from "@/components/ActionItemCheckbox";
import { AnalyticsPanel } from "@/components/AnalyticsPanel";
import { SKIP_SECONDS, skipBy, useIsPlaying } from "@/components/AudioPlayerControls";
import { ExportSubmenu } from "@/components/ExportMenu";
import { ShareMenu } from "@/components/ShareMenu";
import { ContinueInMenuItem } from "@/components/ContinueInMenuItem";
import { TranslateSubmenu } from "@/components/TranslateMenu";
import { WorkflowsSubmenu, WorkflowsTab, useWorkflowLauncher } from "@/components/MeetingWorkflows";
import { ProGate, ProLockedMenuItem } from "@/components/ProGate";
import { RoomRecap } from "@/components/RoomRecap";
import { SlideDialog } from "@/components/SlideRecap";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { LoadingState, LOADING_COPY } from "@/components/LoadingState";
import { toast } from "@/components/Toaster";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { archiveMeeting, deleteMeeting, unarchiveMeeting, useMeeting, updateMeetingTitle } from "@/hooks/useMeetings";
import { useTranscript } from "@/hooks/useTranscripts";
import { useSummaries } from "@/hooks/useSummaries";
import { useInsights } from "@/hooks/useInsights";
import { useTemplates } from "@/hooks/useTemplates";
import { useScratchPad } from "@/hooks/useScratchPad";
import { useNoteSuggestions } from "@/hooks/useNoteSuggestions";
import { useTranslations } from "@/hooks/useTranslations";
import { useSlides } from "@/hooks/useSlides";
import { useWorkflows, useWorkflowRuns } from "@/hooks/useWorkflows";
import { usePlan } from "@/hooks/usePlan";
import { useAnnotations } from "@/hooks/useAnnotations";
import { useSnapshots } from "@/hooks/useSnapshots";
import { useApiKeys } from "@/hooks/useApiKeys";
import { useLinearProjects, useLinearSettings, useLinearTeams, useLinearTickets } from "@/hooks/useLinear";
import { useCloudTranscriptionFailures, useCustomEndpoint } from "@/hooks/useCustomEndpoint";
import { useGlobalLLMSelection } from "@/contexts/LLMSelectionContext";
import { useCompactMode } from "@/contexts/CompactModeContext";
import { emailSignature } from "@/lib/plan";
import { openMailDraft, parseEmailDraft } from "@/lib/emailDraft";
import { citedSlide, linkSlideCitations } from "@/lib/slides";
import { cn, isInteractiveTarget, statusLabel } from "@/lib/utils";
import type { InsightWithActionItem, SegmentEditResult, Slide, TranscriptSegment } from "@/types";

type View = "document" | "transcript" | "insights" | "analytics" | "listen" | "workflows" | "slides" | "snapshots";

const PAGE = "mx-auto w-full max-w-[660px] px-6 @lg/main:px-12";
const HEADING = "mt-7 mb-1.5 text-[15px] font-semibold text-foreground";
const FAINT = "text-[var(--notes-faint)]";
const QUIET_BUTTON =
  "rounded-sm underline decoration-border underline-offset-[3px] transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50";
const DOT =
  "relative pl-5 before:absolute before:top-[0.62em] before:left-1 before:size-[5px] before:rounded-full before:bg-foreground";

function whenLine(iso: string): string {
  const d = new Date(iso);
  const sameYear = d.getFullYear() === new Date().getFullYear();
  const date = d.toLocaleDateString(undefined, { month: "long", day: "numeric", ...(sameYear ? {} : { year: "numeric" }) });
  const time = d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  return `${date} at ${time}`;
}

function dueLabel(due: string): string {
  const date = new Date(`${due}T00:00:00`);
  if (Number.isNaN(date.getTime())) return due;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const days = Math.round((date.getTime() - today.getTime()) / 86_400_000);
  if (days === 0) return "today";
  if (days === 1) return "tomorrow";
  if (days > 1 && days < 7) return date.toLocaleDateString(undefined, { weekday: "long" });
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

type Section = { heading: string | null; body: string };

function splitSections(markdown: string): Section[] {
  const sections: { heading: string | null; lines: string[] }[] = [{ heading: null, lines: [] }];
  let fenced = false;
  for (const line of markdown.split("\n")) {
    if (/^\s*```/.test(line)) fenced = !fenced;
    const m = fenced ? null : /^#{1,4}\s+(.+?)\s*#*\s*$/.exec(line);
    if (m) sections.push({ heading: m[1].replace(/[*_]/g, ""), lines: [] });
    else sections[sections.length - 1].lines.push(line);
  }
  return sections
    .map((s) => ({ heading: s.heading, body: s.lines.join("\n").trim() }))
    .filter((s) => s.heading || s.body);
}

function sectionKind(heading: string | null): "overview" | "decisions" | "actions" | null {
  if (!heading) return null;
  if (/^(overview|summary|tl;?dr)$/i.test(heading.trim())) return "overview";
  if (/decision/i.test(heading)) return "decisions";
  if (/action items?|next steps|to-?dos?/i.test(heading)) return "actions";
  return null;
}

function segmentAt(segments: TranscriptSegment[], ms: number): number {
  const at = segments.findIndex((s) => s.end_ms > ms);
  return at < 0 ? segments.length - 1 : at;
}

function excerptAt(segments: TranscriptSegment[], ms: number, count = 4) {
  if (segments.length === 0) return { lines: [], focusId: null };
  const at = segmentAt(segments, ms);
  const start = Math.max(0, Math.min(at, segments.length - count));
  return { lines: segments.slice(start, start + count), focusId: segments[at].id };
}

/** A quiet grey timestamp that opens that stretch of transcript in place. */
function Moment({ ms, open, onToggle }: { ms: number; open: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={open}
      title={open ? "Hide transcript" : "Show what was said"}
      className={cn(
        "ml-1.5 rounded-sm text-[13px] whitespace-nowrap tabular-nums transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
        open ? "text-foreground" : FAINT,
      )}
    >
      {clock(ms)}
    </button>
  );
}

function Excerpt({
  segments,
  ms,
  onPlay,
  onShowAll,
}: {
  segments: TranscriptSegment[];
  ms: number;
  onPlay?: (ms: number) => void;
  onShowAll: (ms: number) => void;
}) {
  const { lines, focusId } = excerptAt(segments, ms);
  return (
    <div className="mt-3.5 mb-1.5 rounded-[10px] bg-[var(--notes-list)] px-4 pt-3.5 pb-3 @lg/main:px-[18px]">
      {lines.length === 0 ? (
        <p className="mb-2 text-sm text-muted-foreground">No transcript for this part of the meeting.</p>
      ) : (
        <div className="grid grid-cols-[auto_auto_minmax(0,1fr)] gap-x-3 gap-y-2 text-sm leading-[1.55]">
          {lines.map((seg) => (
            <div key={seg.id} className={cn("contents", seg.id === focusId ? "text-foreground" : "text-foreground/75")}>
              <TimeCell ms={seg.start_ms} onPlay={onPlay} />
              <b className="font-semibold">{seg.speaker_label}</b>
              <span>{seg.text}</span>
            </div>
          ))}
        </div>
      )}
      <button
        type="button"
        onClick={() => onShowAll(ms)}
        className="mt-2 rounded-sm text-[13px] text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
      >
        Show full transcript
      </button>
    </div>
  );
}

function TimeCell({ ms, onPlay }: { ms: number; onPlay?: (ms: number) => void }) {
  const cls = cn("pt-px text-[13px] tabular-nums", FAINT);
  if (!onPlay) return <span className={cls}>{clock(ms)}</span>;
  return (
    <button
      type="button"
      onClick={() => onPlay(ms)}
      title="Play from here"
      aria-label={`Play from ${clock(ms)}`}
      className={cn(cls, "self-start rounded-sm text-left transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50")}
    >
      {clock(ms)}
    </button>
  );
}

function ActionItem({
  item,
  open,
  onToggleMoment,
  onToggle,
  onUpdate,
  children,
}: {
  item: InsightWithActionItem;
  open: boolean;
  onToggleMoment: () => void;
  onToggle: (actionItemId: string, currentStatus: string) => void;
  onUpdate: (actionItemId: string, assignee: string | null, dueDate: string | null) => void;
  children?: ReactNode;
}) {
  const [editing, setEditing] = useState<"assignee" | "due" | null>(null);
  const [assignee, setAssignee] = useState(item.assignee ?? "");
  const [dueDate, setDueDate] = useState(item.due_date ?? "");
  const done = item.status === "done";

  useEffect(() => {
    if (editing !== "assignee") setAssignee(item.assignee ?? "");
  }, [item.assignee, editing]);
  useEffect(() => {
    if (editing !== "due") setDueDate(item.due_date ?? "");
  }, [item.due_date, editing]);

  const save = () => {
    const which = editing;
    setEditing(null);
    if (!item.action_item_id || !which) return;
    if (which === "assignee") onUpdate(item.action_item_id, assignee.trim() || null, item.due_date);
    else onUpdate(item.action_item_id, item.assignee, dueDate || null);
  };

  const field = "h-6 rounded-sm border-b border-border bg-transparent px-0.5 text-[15px] outline-none focus:border-foreground";
  const meta = "rounded-sm transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50";
  const missing = "text-[13px] opacity-0 group-hover/item:opacity-100 focus-visible:opacity-100 " + FAINT;

  return (
    <li className="group/item relative mb-2.5 pl-[30px]">
      <ActionItemCheckbox
        done={done}
        label={item.content}
        onToggle={() => item.action_item_id && onToggle(item.action_item_id, item.status ?? "open")}
        className={cn(
          "absolute top-[3px] left-0 mt-0 size-[18px] rounded-full border-[1.5px]",
          done
            ? "border-muted-foreground bg-muted-foreground text-background"
            : "border-muted-foreground/40 hover:border-muted-foreground",
        )}
      />
      <span className={cn(done && "text-[var(--notes-faint)] line-through decoration-muted-foreground/40")}>
        {item.content}
      </span>
      <span className={cn("text-muted-foreground", done && "text-[var(--notes-faint)]")}>
        {editing === "assignee" ? (
          <>
            {" — "}
            <input
              autoFocus
              value={assignee}
              onChange={(e) => setAssignee(e.target.value)}
              onBlur={save}
              onKeyDown={(e) => {
                if (e.key === "Enter") save();
                if (e.key === "Escape") setEditing(null);
              }}
              placeholder="Owner"
              aria-label="Owner"
              className={cn(field, "w-32")}
            />
          </>
        ) : item.assignee ? (
          <>
            {" — "}
            <button type="button" className={meta} onClick={() => setEditing("assignee")} title="Change owner">
              {item.assignee}
            </button>
          </>
        ) : (
          <button type="button" className={cn(meta, missing, "ml-2")} onClick={() => setEditing("assignee")}>
            Owner
          </button>
        )}
        {editing === "due" ? (
          <>
            {", "}
            <input
              autoFocus
              type="date"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
              onBlur={save}
              onKeyDown={(e) => {
                if (e.key === "Enter") save();
                if (e.key === "Escape") setEditing(null);
              }}
              aria-label="Due date"
              className={field}
            />
          </>
        ) : item.due_date ? (
          <>
            {item.assignee ? ", " : " — "}
            <button type="button" className={meta} onClick={() => setEditing("due")} title="Change due date">
              {dueLabel(item.due_date)}
            </button>
          </>
        ) : (
          <button type="button" className={cn(meta, missing, "ml-2")} onClick={() => setEditing("due")}>
            Due date
          </button>
        )}
      </span>
      {item.transcript_start_ms != null && (
        <Moment ms={item.transcript_start_ms} open={open} onToggle={onToggleMoment} />
      )}
      {children}
    </li>
  );
}

function StatusLine({ children }: { children: ReactNode }) {
  return (
    <p className="mb-6 text-[13px] text-muted-foreground" role="status">
      {children}
    </p>
  );
}

/** A meeting as one calm document: your notes, then the summary. Everything else is behind "…". */
const SPLIT_MIN_ROOM = 760;
const TRANSCRIPT_MIN = 300;
const DOCUMENT_MIN = 380;
const TRANSCRIPT_WIDTH_KEY = "notes_transcript_width";
const INSPECTOR_OPEN_KEY = "notes_inspector_open";
const INSPECTOR_TAB_KEY = "notes_inspector_tab";
const INSPECTOR_TABS = ["transcript", "insights", "analytics", "workflows"] as const;
type InspectorTab = (typeof INSPECTOR_TABS)[number];

function readInspectorOpen() {
  try {
    return localStorage.getItem(INSPECTOR_OPEN_KEY) !== "false";
  } catch {
    return true;
  }
}

function readInspectorTab(): InspectorTab {
  try {
    const saved = localStorage.getItem(INSPECTOR_TAB_KEY);
    return (INSPECTOR_TABS as readonly string[]).includes(saved ?? "") ? (saved as InspectorTab) : "transcript";
  } catch {
    return "transcript";
  }
}

function readTranscriptWidth(): number | null {
  try {
    const value = Number(localStorage.getItem(TRANSCRIPT_WIDTH_KEY));
    return value > 0 ? value : null;
  } catch {
    return null;
  }
}

function useElementWidth(el: HTMLElement | null) {
  const [width, setWidth] = useState(0);
  useEffect(() => {
    if (!el) return;
    setWidth(el.getBoundingClientRect().width);
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(el);
    return () => observer.disconnect();
  }, [el]);
  return width;
}

export function NotesMeeting() {
  const { id } = useParams<{ id: string }>();
  const { meeting, loading: meetingLoading, refresh: refreshMeeting } = useMeeting(id!);
  const navigate = useNavigate();
  const { segments, loading: transcriptLoading, refresh: refreshTranscript, renameSpeaker } = useTranscript(id!);
  const {
    summaries,
    loading: summariesLoading,
    generating,
    jobError: generateError,
    generateSummary,
    cancelSummary,
  } = useSummaries(id!);
  const {
    groupedByType,
    error: insightsError,
    refresh: refreshInsights,
    toggleActionItem,
    updateActionItem,
  } = useInsights(id!);
  const { templates } = useTemplates();
  const { notes: scratchNotes } = useScratchPad(id ?? null);
  const suggest = useNoteSuggestions(id!);
  const { selectedProvider, selectedModel, providers } = useGlobalLLMSelection();
  const { translations, translation, show: showLanguage, translating, translate } = useTranslations(id ?? null);
  const { slides, generateRecap } = useSlides(id!);
  const annotationsState = useAnnotations(id ?? null);
  const { snapshots, removeSnapshot } = useSnapshots(id ?? null);
  const { storedProviders } = useApiKeys();
  const hasLinear = storedProviders.includes("linear");
  const { tickets, createTicket } = useLinearTickets(id!);
  const { teams, fetchTeams } = useLinearTeams();
  const { defaultTeamId, defaultProjectId } = useLinearSettings();
  const [linearTeamId, setLinearTeamId] = useState<string | null>(null);
  const { projects: linearProjects } = useLinearProjects(linearTeamId);
  const { workflows, runWorkflow } = useWorkflows();
  const { runs, refresh: refreshRuns } = useWorkflowRuns(id);
  const { pro, status: planStatus } = usePlan();
  const signature = emailSignature(planStatus);
  const { endpoint: transcriptionEndpoint } = useCustomEndpoint("transcription");
  const { isCompact, isAutoCompact: narrowWindow } = useCompactMode();
  const [splitRoot, setSplitRoot] = useState<HTMLDivElement | null>(null);
  const roomWidth = useElementWidth(splitRoot);
  const canSplit = !narrowWindow && roomWidth >= SPLIT_MIN_ROOM;
  const [beside, setBeside] = useState(readInspectorOpen);
  const [inspectorTab, setInspectorTabState] = useState<InspectorTab>(readInspectorTab);
  const setInspectorTab = useCallback((tab: InspectorTab) => {
    setInspectorTabState(tab);
    try {
      localStorage.setItem(INSPECTOR_TAB_KEY, tab);
    } catch {}
  }, []);
  const splitActive = beside && canSplit;
  const [savedTranscriptWidth, setSavedTranscriptWidth] = useState<number | null>(readTranscriptWidth);
  const transcriptMax = Math.max(TRANSCRIPT_MIN, roomWidth - DOCUMENT_MIN);
  const transcriptWidth = Math.min(transcriptMax, Math.max(TRANSCRIPT_MIN, savedTranscriptWidth ?? Math.round(roomWidth * 0.38)));
  const changeTranscriptWidth = useCallback((width: number) => {
    setSavedTranscriptWidth(width);
    try {
      localStorage.setItem(TRANSCRIPT_WIDTH_KEY, String(Math.round(width)));
    } catch {}
  }, []);

  const [view, setView] = useState<View>("document");
  const [focusMs, setFocusMs] = useState<number | null>(null);
  const [openMoment, setOpenMoment] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState("");
  const [shareOpen, setShareOpen] = useState(false);
  const shareRequested = useRef(false);
  const findRequested = useRef(false);
  const ticketRef = useRef<HTMLDivElement>(null);
  const [pickedSummaryId, setPickedSummaryId] = useState<string | null>(null);
  const [viewingSlide, setViewingSlide] = useState<Slide | null>(null);
  const [enriching, setEnriching] = useState(false);
  const [confirmingRetranscribe, setConfirmingRetranscribe] = useState(false);
  const [retranscribing, setRetranscribing] = useState(false);
  const [showOriginalNotes, setShowOriginalNotes] = useState(false);
  const [ticketOpen, setTicketOpen] = useState(false);
  const [findRequest, setFindRequest] = useState(0);
  const [compactTranscript, setCompactTranscript] = useState(false);
  const [dictionaryNotice, setDictionaryNotice] = useState<string | null>(null);
  const [playerShown, setPlayerShown] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [recapping, setRecapping] = useState(false);
  useEffect(() => {
    if (ticketOpen) requestAnimationFrame(() => ticketRef.current?.scrollIntoView({ block: "center", behavior: "smooth" }));
  }, [ticketOpen]);

  const workflowLauncher = useWorkflowLauncher({
    meetingId: id!,
    workflows,
    runs,
    runWorkflow,
    refreshRuns,
    onViewRuns: () => showView("workflows"),
  });

  useCloudTranscriptionFailures((meetingId, error) => {
    if (meetingId === id) toast(`Cloud transcription failed, so this Mac's transcript is kept: ${error}`);
  });

  const [audioElement, setAudioElement] = useState<HTMLAudioElement | null>(null);
  const audioRef = useCallback((node: HTMLAudioElement | null) => setAudioElement(node), []);
  const [failedAudioSrc, setFailedAudioSrc] = useState<string | null>(null);
  const isPlaying = useIsPlaying(audioElement);
  const audioSrc = meeting?.audio_path ? convertFileSrc(meeting.audio_path) : null;
  const audioMissing = audioSrc !== null && failedAudioSrc === audioSrc;
  const canPlay = !!audioSrc && !audioMissing;
  useEffect(() => {
    const audio = audioElement;
    if (!audio) return;
    const onError = () => setFailedAudioSrc(audio.src);
    const onPlay = () => setPlayerShown(true);
    audio.addEventListener("error", onError);
    audio.addEventListener("play", onPlay);
    return () => {
      audio.removeEventListener("error", onError);
      audio.removeEventListener("play", onPlay);
    };
  }, [audioElement]);
  useEffect(() => setPlayerShown(false), [id]);
  const playFrom = useCallback(
    (ms: number) => {
      if (!audioElement) return;
      audioElement.currentTime = ms / 1000;
      setPlayerShown(true);
      audioElement.play().catch(() => {});
    },
    [audioElement],
  );
  const togglePlayback = useCallback(() => {
    if (!audioElement) return;
    if (audioElement.paused) {
      setPlayerShown(true);
      audioElement.play().catch(() => {});
    } else audioElement.pause();
  }, [audioElement]);
  const closePlayer = () => {
    audioElement?.pause();
    setPlayerShown(false);
  };

  useEffect(() => {
    if (!audioElement || audioMissing) return;
    const handler = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || isInteractiveTarget(e.target)) return;
      if (e.key === " ") {
        e.preventDefault();
        togglePlayback();
      } else if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        e.preventDefault();
        skipBy(audioElement, e.key === "ArrowLeft" ? -SKIP_SECONDS : SKIP_SECONDS);
        setPlayerShown(true);
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [audioElement, audioMissing, togglePlayback]);

  const openAnnotations = useMemo(
    () => annotationsState.annotations.filter((a) => !a.resolved_at),
    [annotationsState.annotations],
  );

  const openTranscript = useCallback(
    (ms: number | null) => {
      setFocusMs(ms);
      if (splitActive) setInspectorTab("transcript");
      setView(splitActive ? "document" : "transcript");
    },
    [splitActive, setInspectorTab],
  );
  const toggleBeside = useCallback(() => {
    if (!beside) setView((v) => ((INSPECTOR_TABS as readonly string[]).includes(v) ? "document" : v));
    try {
      localStorage.setItem(INSPECTOR_OPEN_KEY, String(!beside));
    } catch {}
    setBeside(!beside);
  }, [beside]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!e.metaKey || !e.altKey || e.ctrlKey || e.shiftKey || e.code !== "KeyI") return;
      e.preventDefault();
      toggleBeside();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toggleBeside]);
  const showView = useCallback(
    (v: View) => {
      if (splitActive && (INSPECTOR_TABS as readonly string[]).includes(v)) {
        setInspectorTab(v as InspectorTab);
        setView("document");
      } else setView(v);
    },
    [splitActive, setInspectorTab],
  );
  const jumpTo = useCallback(
    (ms: number) => {
      openTranscript(ms);
      if (canPlay) playFrom(ms);
    },
    [openTranscript, canPlay, playFrom],
  );
  const markers = useCallback(
    (duration: number) => <AnnotationMarkers annotations={openAnnotations} duration={duration} onSeek={jumpTo} />,
    [openAnnotations, jumpTo],
  );
  const openFind = useCallback(() => {
    if (splitActive) setInspectorTab("transcript");
    setView(splitActive ? "document" : "transcript");
    setFindRequest((n) => n + 1);
  }, [splitActive, setInspectorTab]);
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (!e.metaKey || e.shiftKey || e.altKey || e.ctrlKey || e.key.toLowerCase() !== "f") return;
      e.preventDefault();
      openFind();
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [openFind]);

  const [searchParams, setSearchParams] = useSearchParams();
  const momentParam = searchParams.get("t");
  useEffect(() => {
    if (momentParam === null) return;
    const ms = Number(momentParam);
    if (Number.isFinite(ms) && ms >= 0) openTranscript(ms);
    setSearchParams({}, { replace: true });
  }, [momentParam, openTranscript, setSearchParams]);

  const canGenerate = !!selectedProvider && !!selectedModel;
  const selectedTemplate = (templates.find((t) => t.id === meeting?.template_id) ?? templates[0])?.id ?? "";

  const summaryOptions = useMemo(() => {
    const seen = new Map<string, number>();
    return [...summaries].reverse().map((s) => {
      const name = templates.find((t) => t.id === s.template_id)?.name ?? "Summary";
      const n = (seen.get(name) ?? 0) + 1;
      seen.set(name, n);
      return { summary: s, label: n > 1 ? `${name} (${n})` : name };
    });
  }, [summaries, templates]);
  const activeSummary =
    summaries.find((s) => s.id === pickedSummaryId) ??
    summaries.find((s) => s.template_id === selectedTemplate) ??
    summaries[0];

  const handleGenerate = async (templateId = selectedTemplate) => {
    if (!templateId || !canGenerate) return;
    const made = await generateSummary(templateId, selectedProvider, selectedModel);
    if (made) setPickedSummaryId(made.id);
  };

  const autoGeneratedForRef = useRef<string | null>(null);
  const processing = meeting?.status === "transcribing";
  if (processing && id) autoGeneratedForRef.current = id;
  useEffect(() => {
    if (
      !id ||
      autoGeneratedForRef.current === id ||
      meeting?.status !== "summarized" ||
      summariesLoading ||
      summaries.length > 0 ||
      transcriptLoading ||
      segments.length === 0 ||
      generating ||
      generateError ||
      !selectedTemplate ||
      !canGenerate
    ) {
      return;
    }
    autoGeneratedForRef.current = id;
    handleGenerate();
  }, [id, meeting?.status, summariesLoading, summaries.length, transcriptLoading, segments.length, generating, generateError, selectedTemplate, canGenerate]);

  const translateInto = useCallback(
    (language: string) => {
      if (!canGenerate) return;
      translate(language, selectedProvider, selectedModel).catch((err) =>
        toast(`Couldn't translate into ${language}: ${err}`),
      );
    },
    [translate, canGenerate, selectedProvider, selectedModel],
  );

  const handleTitleSave = async () => {
    const next = titleDraft.trim();
    setEditingTitle(false);
    if (!meeting || !next || next === meeting.title) return;
    try {
      await updateMeetingTitle(meeting.id, next);
      await refreshMeeting();
    } catch (err) {
      toast(`Couldn't rename: ${err}`);
    }
  };

  const saveNotes = useCallback(
    (value: string) => {
      invoke("save_enriched_notes", { id, enrichedNotes: value }).catch((err) =>
        toast(`Couldn't save your notes: ${err}`),
      );
    },
    [id],
  );

  const enrichNotes = async () => {
    if (!canGenerate) return;
    setEnriching(true);
    try {
      await invoke("enrich_meeting_notes", { meetingId: id, provider: selectedProvider, model: selectedModel });
      await refreshMeeting();
    } catch (err) {
      toast(`Couldn't enrich your notes: ${err}`);
    } finally {
      setEnriching(false);
    }
  };

  const retranscribe = async () => {
    setRetranscribing(true);
    try {
      await invoke("retranscribe_meeting", { meetingId: id });
      toast(`Transcribed again with ${transcriptionEndpoint?.models[0]}`);
    } catch (err) {
      toast(`Couldn't transcribe again: ${err}`);
    } finally {
      setRetranscribing(false);
    }
  };

  const saveLine = useCallback(
    async (seg: TranscriptSegment, text: string) => {
      try {
        const result = await invoke<SegmentEditResult>("update_transcript_segment", { segmentId: seg.id, text });
        if (result.learned.length > 0) {
          const pairs = result.learned.map((c) => `“${c.from}” → “${c.to}”`).join(", ");
          const more = result.corrected_segments;
          setDictionaryNotice(`Learned ${pairs}` + (more > 0 ? ` and fixed ${pluralLines(more)} more` : ""));
        }
        await refreshTranscript();
      } catch (err) {
        setDictionaryNotice(`Couldn't save the edit: ${err}`);
      }
    },
    [refreshTranscript],
  );

  const applyDictionary = async () => {
    try {
      const changed = await invoke<number>("apply_dictionary_to_meeting", { meetingId: id });
      setDictionaryNotice(
        changed > 0 ? `Dictionary fixed ${pluralLines(changed)}` : "Nothing to fix, the transcript already matches your dictionary",
      );
      if (changed > 0) await refreshTranscript();
    } catch (err) {
      setDictionaryNotice(`Couldn't apply the dictionary: ${err}`);
    }
  };

  const copy = async (text: string, what: string, markdown = false) => {
    try {
      await writeClipboard(text, markdown);
      toast(`Copied ${what}`);
    } catch (err) {
      toast(`Couldn't copy: ${err}`);
    }
  };

  const recapSlides = async (replace: boolean) => {
    if (!canGenerate) return;
    setRecapping(true);
    try {
      await generateRecap(selectedProvider, selectedModel, replace);
    } catch (err) {
      toast(`Couldn't recap slides: ${err}`);
    } finally {
      setRecapping(false);
    }
  };

  const setArchived = async (archived: boolean) => {
    if (!meeting) return;
    const title = meeting.title;
    try {
      await (archived ? archiveMeeting : unarchiveMeeting)(meeting.id);
      await refreshMeeting();
      toast(`${archived ? "Archived" : "Restored"} "${title}"`, {
        action: { label: "Undo", onClick: () => void setArchived(!archived) },
      });
    } catch (err) {
      toast(`Couldn't ${archived ? "archive" : "restore"} the meeting: ${err}`);
    }
  };

  const removeMeeting = async () => {
    if (!meeting) return;
    await deleteMeeting(meeting.id);
    navigate("/", { replace: true });
  };

  const onToggleItem = useCallback(
    (actionItemId: string, current: string) => {
      toggleActionItem(actionItemId, current).catch((err) => toast(`Couldn't update the action item: ${err}`));
    },
    [toggleActionItem],
  );
  const onUpdateItem = useCallback(
    (actionItemId: string, assignee: string | null, due: string | null) => {
      updateActionItem(actionItemId, assignee, due).catch((err) => toast(`Couldn't update the action item: ${err}`));
    },
    [updateActionItem],
  );

  const markdownComponents = useMemo<Components>(() => {
    const heading = ({ children }: { children?: ReactNode }) => <h3 className={HEADING}>{children}</h3>;
    return {
      a: (props) => {
        const n = citedSlide(props.href);
        const slide = n ? slides[n - 1] : undefined;
        if (!slide) return <SafeLink {...props} className="underline decoration-border underline-offset-[3px]" />;
        return (
          <button type="button" onClick={() => setViewingSlide(slide)} className={cn(QUIET_BUTTON, "text-muted-foreground")}>
            slide {slide.number}
          </button>
        );
      },
      h1: heading,
      h2: heading,
      h3: heading,
      h4: heading,
      p: ({ children }) => <p className="mb-3">{children}</p>,
      ul: ({ children }) => <ul className="mb-3">{children}</ul>,
      ol: ({ children }) => <ol className="mb-3 list-decimal pl-5">{children}</ol>,
      li: ({ children }) => <li className="mb-2.5 [ol>&]:pl-1 [ul>&]:relative [ul>&]:pl-5 [ul>&]:before:absolute [ul>&]:before:top-[0.62em] [ul>&]:before:left-1 [ul>&]:before:size-[5px] [ul>&]:before:rounded-full [ul>&]:before:bg-foreground">{children}</li>,
      strong: ({ children }) => <strong className="font-semibold">{children}</strong>,
      blockquote: ({ children }) => <blockquote className="mb-3 pl-4 text-muted-foreground">{children}</blockquote>,
      code: ({ children }) => <code className="rounded bg-muted px-1 text-[13px]">{children}</code>,
      hr: () => <hr className="my-6 border-0 border-t border-border" />,
    };
  }, [slides]);

  if (meetingLoading) return <LoadingState message={LOADING_COPY.meeting} />;

  if (!meeting) {
    return (
      <div className={cn(PAGE, "pt-16 text-center")}>
        <p className="mb-2 text-[15px]">This meeting isn't here anymore.</p>
        <Link to="/" className={cn(QUIET_BUTTON, "text-sm text-muted-foreground")}>
          Back to meetings
        </Link>
      </div>
    );
  }

  const decisions = groupedByType.decision ?? [];
  const actionItems = groupedByType.action_item ?? [];
  const notesContent = meeting.enriched_notes ?? meeting.raw_notes ?? "";
  const canCompareNotes = !!meeting.enriched_notes && !!meeting.raw_notes;
  const showingOriginal = showOriginalNotes && canCompareNotes;
  const summaryText = activeSummary ? (translation?.summaries[activeSummary.id] ?? activeSummary.content) : "";
  const existingTicket = activeSummary ? tickets.find((t) => t.summary_id === activeSummary.id) : undefined;
  const quickActions = templates.filter(
    (t) => t.slug && t.slug in QUICK_ACTIONS && !summaries.some((s) => s.template_id === t.id),
  );
  const fallbackSeconds = segments.length ? segments[segments.length - 1].end_ms / 1000 : 0;
  const emailSummary = () => {
    const draft = parseEmailDraft(summaryText);
    openMailDraft(draft?.subject ?? `Recap: ${meeting.title}`, draft?.body ?? summaryText, signature);
  };
  const summaryContent = activeSummary
    ? linkSlideCitations(translation?.summaries[activeSummary.id] ?? activeSummary.content, slides.length)
    : "";

  const toggleMoment = (key: string) => setOpenMoment((k) => (k === key ? null : key));
  const excerpt = (key: string, ms: number | null | undefined) =>
    openMoment === key && ms != null ? (
      <Excerpt segments={segments} ms={ms} onPlay={canPlay ? playFrom : undefined} onShowAll={openTranscript} />
    ) : null;

  const settingsFix =
    providers.length === 0 ? (
      <Link to="/settings?tab=api-keys" className={QUIET_BUTTON}>
        Add an API key
      </Link>
    ) : (
      <Link to="/settings?tab=models" className={QUIET_BUTTON}>
        Choose a model
      </Link>
    );

  const status = (() => {
    if (meeting.status === "recording") {
      return (
        <>
          Still recording.{" "}
          <Link to="/recording" className={QUIET_BUTTON}>
            Open the recording
          </Link>
        </>
      );
    }
    if (meeting.status === "archived") {
      return (
        <>
          This meeting is archived, so it's hidden from the list.{" "}
          <button type="button" onClick={() => setArchived(false)} className={QUIET_BUTTON}>
            Restore it
          </button>
        </>
      );
    }
    if (processing) return "Finishing the transcript…";
    if (generating) {
      return (
        <>
          Writing the summary…{" "}
          <button type="button" onClick={cancelSummary} className={QUIET_BUTTON}>
            Stop
          </button>
        </>
      );
    }
    if (generateError) {
      return (
        <>
          Couldn't write the summary: {generateError}{" "}
          {canGenerate ? (
            <button type="button" onClick={() => handleGenerate()} className={QUIET_BUTTON}>
              Try again
            </button>
          ) : (
            settingsFix
          )}
        </>
      );
    }
    if (translating) return `Translating into ${translating}…`;
    if (summariesLoading || transcriptLoading) return null;
    if (meeting.status !== "summarized" && meeting.status !== "idle" && segments.length === 0) {
      return (
        <>
          {statusLabel(meeting.status)}: this meeting has no transcript.{" "}
          {transcriptionEndpoint && meeting.audio_path ? (
            <button type="button" onClick={() => setConfirmingRetranscribe(true)} className={QUIET_BUTTON}>
              Transcribe it again
            </button>
          ) : (
            <button type="button" onClick={() => setConfirmingDelete(true)} className={QUIET_BUTTON}>
              Delete it
            </button>
          )}
        </>
      );
    }
    if (summaries.length === 0) {
      if (segments.length === 0) {
        if (transcriptionEndpoint && meeting.audio_path) {
          return (
            <>
              There's no transcript to summarize.{" "}
              <button type="button" onClick={() => setConfirmingRetranscribe(true)} className={QUIET_BUTTON}>
                Transcribe it again
              </button>
            </>
          );
        }
        return "There's no transcript to summarize.";
      }
      if (!canGenerate) return <>No summary yet. {settingsFix} to write one.</>;
      return (
        <>
          No summary yet.{" "}
          <button type="button" onClick={() => handleGenerate()} className={QUIET_BUTTON}>
            Write one
          </button>
        </>
      );
    }
    return null;
  })();

  const decisionsBlock = (
    <section key="decisions">
      <h3 className={HEADING}>Decisions</h3>
      <ul className="mb-3">
        {decisions.map((d) => (
          <li key={d.id} className={cn(DOT, "mb-2.5")}>
            {d.content}
            {d.transcript_start_ms != null && (
              <Moment ms={d.transcript_start_ms} open={openMoment === d.id} onToggle={() => toggleMoment(d.id)} />
            )}
            {excerpt(d.id, d.transcript_start_ms)}
          </li>
        ))}
      </ul>
    </section>
  );
  const actionsBlock = (
    <section key="actions">
      <h3 className={HEADING}>Action items</h3>
      <ul className="mb-3">
        {actionItems.map((item) => (
          <ActionItem
            key={item.id}
            item={item}
            open={openMoment === item.id}
            onToggleMoment={() => toggleMoment(item.id)}
            onToggle={onToggleItem}
            onUpdate={onUpdateItem}
          >
            {excerpt(item.id, item.transcript_start_ms)}
          </ActionItem>
        ))}
      </ul>
    </section>
  );

  const summaryBody = (() => {
    const blocks: ReactNode[] = [];
    let shownDecisions = false;
    let shownActions = false;
    splitSections(summaryContent).forEach((section, i) => {
      const kind = sectionKind(section.heading);
      if (kind === "decisions" && decisions.length > 0) {
        if (!shownDecisions) blocks.push(decisionsBlock);
        shownDecisions = true;
        return;
      }
      if (kind === "actions" && actionItems.length > 0) {
        if (!shownActions) blocks.push(actionsBlock);
        shownActions = true;
        return;
      }
      blocks.push(
        <section key={`s${i}`}>
          {section.heading && !(kind === "overview" && blocks.length === 0) && (
            <h3 className={HEADING}>{section.heading}</h3>
          )}
          <ReactMarkdown remarkPlugins={remarkPlugins} rehypePlugins={rehypePlugins} components={markdownComponents}>
            {section.body}
          </ReactMarkdown>
        </section>,
      );
    });
    if (!shownDecisions && decisions.length > 0) blocks.push(decisionsBlock);
    if (!shownActions && actionItems.length > 0) blocks.push(actionsBlock);
    return blocks;
  })();

  const summaryFooter = activeSummary && (
    <div className={cn("mt-8 space-y-1.5 text-[13px]", FAINT)}>
      {ticketOpen && hasLinear && !existingTicket && (
        <div ref={ticketRef} className="mb-4 max-w-sm scroll-mt-6 text-foreground">
          <p className="mb-1 text-[13px] text-muted-foreground">Create a Linear ticket from this summary</p>
          <CreateTicketButton
            summaryId={activeSummary.id}
            existingTicket={undefined}
            teams={teams}
            projects={linearProjects}
            defaultTeamId={defaultTeamId}
            defaultProjectId={defaultProjectId}
            onFetchTeams={fetchTeams}
            onTeamChange={setLinearTeamId}
            onCreate={createTicket}
            initiallyOpen
            onClose={() => setTicketOpen(false)}
          />
        </div>
      )}
      <p>
        Written by {activeSummary.model}
        {existingTicket && (
          <>
            {" · Linear "}
            {existingTicket.linear_issue_url.startsWith("https://") ? (
              <a href={existingTicket.linear_issue_url} target="_blank" rel="noopener noreferrer" className={QUIET_BUTTON}>
                {existingTicket.linear_identifier}
              </a>
            ) : (
              existingTicket.linear_identifier
            )}
          </>
        )}
      </p>
      {quickActions.length > 0 && canGenerate && !generating && (
        <p>
          Turn this into{" "}
          {quickActions.map((t, i) => (
            <span key={t.id}>
              {i > 0 && (i === quickActions.length - 1 ? " or " : ", ")}
              <button type="button" onClick={() => handleGenerate(t.id)} title={t.description ?? undefined} className={QUIET_BUTTON}>
                {QUICK_ACTIONS[t.slug!].replace(/^(A|Meeting) /, (m) => m.toLowerCase())}
              </button>
            </span>
          ))}
        </p>
      )}
    </div>
  );

  const viewTabs: ViewTab[] = [
    { id: "document", label: "Notes", icon: AlignLeft, active: view === "document", onSelect: () => setView("document") },
    { id: "transcript", label: "Transcript", icon: FileText, active: view === "transcript", onSelect: () => setView("transcript") },
    { id: "insights", label: "Insights", icon: Lightbulb, active: view === "insights", onSelect: () => setView("insights") },
    { id: "analytics", label: "Stats", icon: BarChart3, active: view === "analytics", onSelect: () => setView("analytics") },
    { id: "workflows", label: "Runs", icon: Zap, active: view === "workflows", onSelect: () => setView("workflows") },
    { id: "listen", label: "Listen", icon: Headphones, active: view === "listen", onSelect: () => setView("listen") },
    ...(slides.length > 0 ? [{ id: "slides", label: "Slides", icon: Presentation, active: view === "slides", onSelect: () => setView("slides") }] : []),
    ...(snapshots.length > 0 ? [{ id: "snapshots", label: "Snapshots", icon: Images, active: view === "snapshots", onSelect: () => setView("snapshots") }] : []),
  ];
  const inspectorTabs: ViewTab[] = INSPECTOR_TABS.map((id) => {
    const tab = viewTabs.find((t) => t.id === id)!;
    return { ...tab, active: inspectorTab === id, onSelect: () => setInspectorTab(id) };
  });

  const menu = (
    <NotesDocActions>
      {!canSplit && <ViewPicker tabs={viewTabs} />}
      <ShareButton onClick={() => setShareOpen(true)} />
      {canSplit && <InspectorToggle open={splitActive} onToggle={toggleBeside} />}
      <div className="relative">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              title="Meeting options"
              aria-label="Meeting options"
              className="inline-flex h-7 w-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
            >
              <MoreHorizontal className="size-[18px]" strokeWidth={1.8} />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="end"
            className="w-56"
            onCloseAutoFocus={(e) => {
              if (findRequested.current) {
                findRequested.current = false;
                e.preventDefault();
                return;
              }
              if (!shareRequested.current) return;
              e.preventDefault();
              shareRequested.current = false;
              setShareOpen(true);
            }}
          >
            {(view === "transcript" || splitActive) && (
              <>
                <DropdownMenuItem
                  onClick={() => {
                    findRequested.current = true;
                    openFind();
                  }}
                  disabled={segments.length === 0}
                >
                  <Search />
                  Find in transcript
                  <span className="ml-auto text-xs text-muted-foreground">⌘F</span>
                </DropdownMenuItem>
                <DropdownMenuItem
                  disabled={segments.length === 0}
                  onClick={() =>
                    copy(
                      (translation
                        ? segments.map((s) => (s.id in translation.segments ? { ...s, text: translation.segments[s.id] } : s))
                        : segments
                      )
                        .map((s) => `${s.speaker_label}: ${s.text}`)
                        .join("\n"),
                      "the transcript",
                    )
                  }
                >
                  <Copy />
                  Copy transcript
                </DropdownMenuItem>
                <DropdownMenuItem onClick={applyDictionary} disabled={segments.length === 0}>
                  <BookA />
                  Apply dictionary
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => setCompactTranscript((v) => !v)}>
                  <Rows3 />
                  {compactTranscript ? "Spacious view" : "Compact view"}
                </DropdownMenuItem>
                <DropdownMenuSeparator />
              </>
            )}
            <DropdownMenuItem
              onClick={() => {
                shareRequested.current = true;
              }}
            >
              <Link2 />
              Share…
            </DropdownMenuItem>
            <ExportSubmenu meeting={meeting} />
            {pro ? (
              <TranslateSubmenu
                translations={translations}
                showing={translation?.language ?? null}
                translating={translating}
                canTranslate={canGenerate}
                onShow={showLanguage}
                onTranslate={translateInto}
              />
            ) : (
              <ProLockedMenuItem feature="translate" icon={Languages} />
            )}
            <WorkflowsSubmenu launcher={workflowLauncher} />
            <ContinueInMenuItem meetingId={meeting.id} />
            <DropdownMenuSeparator />
            <DropdownMenuSub>
              <DropdownMenuSubTrigger>
                <AlignLeft />
                Summary
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent className="w-60">
                {summaryOptions.map(({ summary, label }) => (
                  <DropdownMenuItem
                    key={summary.id}
                    onClick={() => {
                      setPickedSummaryId(summary.id);
                      setView("document");
                    }}
                    className={cn(summary.id === activeSummary?.id && "font-medium")}
                    title={`${summary.provider}/${summary.model} · ${new Date(summary.created_at).toLocaleString()}`}
                  >
                    {label}
                  </DropdownMenuItem>
                ))}
                {activeSummary && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem onClick={emailSummary}>
                      <Mail />
                      Email summary
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => copy(summaryText, "the summary", true)}>
                      <Copy />
                      Copy summary
                    </DropdownMenuItem>
                    {hasLinear &&
                      (existingTicket ? (
                        existingTicket.linear_issue_url.startsWith("https://") && (
                          <DropdownMenuItem asChild>
                            <a href={existingTicket.linear_issue_url} target="_blank" rel="noopener noreferrer">
                              <SquareArrowOutUpRight />
                              Open {existingTicket.linear_identifier}
                            </a>
                          </DropdownMenuItem>
                        )
                      ) : (
                        <DropdownMenuItem
                          onClick={() => {
                            setView("document");
                            setTicketOpen(true);
                          }}
                        >
                          <Ticket />
                          Create Linear ticket…
                        </DropdownMenuItem>
                      ))}
                  </>
                )}
                {summaryOptions.length > 0 && <DropdownMenuSeparator />}
                {generating ? (
                  <DropdownMenuItem onClick={cancelSummary}>
                    <Square />
                    Stop writing
                  </DropdownMenuItem>
                ) : (
                  templates.map((t) => (
                    <DropdownMenuItem
                      key={t.id}
                      disabled={!canGenerate || segments.length === 0}
                      onClick={() => {
                        setView("document");
                        handleGenerate(t.id);
                      }}
                      title={t.description ?? undefined}
                    >
                      Write as {t.name}
                    </DropdownMenuItem>
                  ))
                )}
              </DropdownMenuSubContent>
            </DropdownMenuSub>
            {(notesContent || meeting.raw_notes) && (
              <DropdownMenuSub>
                <DropdownMenuSubTrigger>
                  <NotebookPen />
                  Notes
                </DropdownMenuSubTrigger>
                <DropdownMenuSubContent className="w-56">
                  <DropdownMenuItem
                    onClick={() =>
                      copy(showingOriginal ? (meeting.raw_notes ?? "") : notesContent, "your notes", true)
                    }
                  >
                    <Copy />
                    Copy notes
                  </DropdownMenuItem>
                  {canCompareNotes && (
                    <DropdownMenuItem
                      onClick={() => {
                        setView("document");
                        setShowOriginalNotes((v) => !v);
                      }}
                    >
                      <FileText />
                      {showingOriginal ? "Show enriched notes" : "Show original notes"}
                    </DropdownMenuItem>
                  )}
                  {!meeting.enriched_notes && (
                    <DropdownMenuItem disabled={enriching || !canGenerate} onClick={enrichNotes}>
                      <ListPlus />
                      {enriching ? "Enriching notes…" : "Enrich with AI"}
                    </DropdownMenuItem>
                  )}
                </DropdownMenuSubContent>
              </DropdownMenuSub>
            )}
            {transcriptionEndpoint && meeting.audio_path && meeting.status !== "recording" && (
              <DropdownMenuItem disabled={retranscribing} onClick={() => setConfirmingRetranscribe(true)}>
                <AudioLines />
                Transcribe again
              </DropdownMenuItem>
            )}
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => openTranscript(null)}>
              <FileText />
              Transcript
            </DropdownMenuItem>
            {canSplit && (
              <DropdownMenuItem onClick={toggleBeside}>
                <PanelRight />
                {splitActive ? "Hide inspector" : "Show inspector"}
              </DropdownMenuItem>
            )}
            <DropdownMenuItem onClick={() => showView("insights")}>
              <Lightbulb />
              Insights
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => showView("analytics")}>
              <BarChart3 />
              Analytics
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => setView("listen")}>
              <Headphones />
              Listen
            </DropdownMenuItem>
            {slides.length > 0 && (
              <DropdownMenuItem onClick={() => setView("slides")}>
                <Presentation />
                Slides
              </DropdownMenuItem>
            )}
            {snapshots.length > 0 && (
              <DropdownMenuItem onClick={() => setView("snapshots")}>
                <Images />
                Snapshots
              </DropdownMenuItem>
            )}
            <DropdownMenuItem onClick={() => showView("workflows")}>
              <Zap />
              Workflow runs
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            {meeting.status === "archived" ? (
              <DropdownMenuItem onClick={() => setArchived(false)}>
                <ArchiveRestore />
                Unarchive
              </DropdownMenuItem>
            ) : (
              <DropdownMenuItem onClick={() => setArchived(true)} disabled={meeting.status === "recording"}>
                <Archive />
                Archive
              </DropdownMenuItem>
            )}
            <DropdownMenuItem variant="destructive" onClick={() => setConfirmingDelete(true)} disabled={meeting.status === "recording"}>
              <Trash2 />
              Delete…
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <ShareMenu
          meeting={meeting}
          open={shareOpen}
          onOpenChange={setShareOpen}
          trigger={<span aria-hidden className="pointer-events-none absolute right-0 bottom-0 size-0" />}
        />
      </div>
    </NotesDocActions>
  );

  const back = () => setView("document");
  const transcriptProps = {
    meetingId: meeting.id,
    segments,
    translation,
    onShowOriginal: () => showLanguage(null),
    loading: transcriptLoading,
    focusMs,
    audio: audioElement,
    onPlay: canPlay ? playFrom : undefined,
    onBack: back,
    renameSpeaker,
    onSaveLine: saveLine,
    annotations: annotationsState,
    findRequest,
    compact: compactTranscript,
    notice: dictionaryNotice,
    onDismissNotice: () => setDictionaryNotice(null),
  };
  const shownView = splitActive && view === "transcript" ? "document" : view;

  const player = playerShown && canPlay && view !== "listen" && !(splitActive && inspectorTab === "transcript") && (
    <MeetingPlayer
      audio={audioElement}
      playing={isPlaying}
      onToggle={togglePlayback}
      onClose={closePlayer}
      showBar={!isCompact}
      fallbackSeconds={fallbackSeconds}
      markers={markers}
    />
  );

  const secondary = (() => {
    switch (shownView) {
      case "transcript":
        return <TranscriptView {...transcriptProps} onToggleBeside={canSplit ? toggleBeside : undefined} />;
      case "insights":
        return (
          <PanelView onBack={back}>
            <InsightsPanel meetingId={meeting.id} onSeek={jumpTo} />
          </PanelView>
        );
      case "analytics":
        return (
          <PanelView onBack={back}>
            <AnalyticsPanel meetingId={meeting.id} />
          </PanelView>
        );
      case "workflows":
        return (
          <PanelView onBack={back}>
            <WorkflowsTab launcher={workflowLauncher} workflows={workflows} runs={runs} signature={signature} />
          </PanelView>
        );
      case "slides":
        return (
          <PanelView onBack={back}>
            <MeetingSlideRecap
              slides={slides}
              onOpen={setViewingSlide}
              onSeek={canPlay ? jumpTo : undefined}
              onGenerate={recapSlides}
              generating={recapping}
              canGenerate={canGenerate}
            />
          </PanelView>
        );
      case "snapshots":
        return (
          <PanelView onBack={back}>
            <MeetingSnapshots snapshots={snapshots} onRemove={removeSnapshot} />
          </PanelView>
        );
      case "listen":
        return (
          <PanelView onBack={back}>
            <div className={cn(PAGE, "pb-4")}>
              {audioMissing ? (
                <StatusLine>The recording's audio file was moved or deleted, so there's nothing to play.</StatusLine>
              ) : !audioSrc ? (
                <StatusLine>This meeting has no recording to play.</StatusLine>
              ) : (
                <MeetingPlayer
                  audio={audioElement}
                  playing={isPlaying}
                  onToggle={togglePlayback}
                  showBar={!isCompact}
                  fallbackSeconds={fallbackSeconds}
                  markers={markers}
                  className="py-1.5"
                />
              )}
            </div>
            <ProGate feature="room" className="m-5">
              <RoomRecap meetingId={meeting.id} speakerColors={new Map([...new Set(segments.map((s) => s.speaker_label))].map((s, i) => [s, speakerColors[i % speakerColors.length]]))} />
            </ProGate>
          </PanelView>
        );
      default:
        return null;
    }
  })();

  const notesClass =
    "[&_.ProseMirror]:min-h-[1.6em] [&_.notes-editor]:text-foreground [&_.notes-editor_li]:mb-1 [&_.notes-editor_li]:text-[15px] [&_.notes-editor_p]:mb-1 [&_.notes-editor_p]:text-[15px] [&_.notes-editor_p]:leading-[1.6] [&_.notes-editor_p]:text-foreground [&_.notes-editor_p.is-editor-empty]:text-[var(--notes-faint)]";

  return (
    <>
      {menu}
      <div ref={setSplitRoot} className="flex min-h-0 min-w-0 flex-1">
      {shownView === "document" ? (
        <>
        <div className="@container/main flex min-h-0 min-w-0 flex-1 flex-col">
        <AskDock meetingId={meeting.id}>
          <article className={cn(PAGE, "pt-2 pb-12 text-[15px] leading-[1.6] text-foreground")}>
            <p className={cn("mb-7 text-center text-[13px]", FAINT)}>{whenLine(meeting.start_time)}</p>
            <div className="group/head mb-[22px]">
              {editingTitle ? (
                <input
                  autoFocus
                  value={titleDraft}
                  onChange={(e) => setTitleDraft(e.target.value)}
                  onBlur={handleTitleSave}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") handleTitleSave();
                    if (e.key === "Escape") setEditingTitle(false);
                  }}
                  aria-label="Meeting title"
                  className="block w-full bg-transparent p-0 text-[24px] leading-[1.25] font-[650] tracking-[-0.015em] outline-none @lg/main:text-[28px]"
                />
              ) : (
                <h1
                  title="Rename"
                  onClick={() => {
                    setTitleDraft(meeting.title);
                    setEditingTitle(true);
                  }}
                  className="cursor-text text-[24px] leading-[1.25] font-[650] tracking-[-0.015em] break-words @lg/main:text-[28px]"
                >
                  {meeting.title}
                </h1>
              )}
              <MeetingLabels
                meetingId={meeting.id}
                className={cn("mt-1 rounded-sm text-left text-[13px] text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50")}
                emptyClassName="text-[var(--notes-faint)]"
              />
            </div>

            {showingOriginal && (
              <p className={cn("mb-3 text-[13px]", FAINT)}>
                Your original notes, before AI enrichment.{" "}
                <button type="button" onClick={() => setShowOriginalNotes(false)} className={QUIET_BUTTON}>
                  Show enriched
                </button>
              </p>
            )}
            {showingOriginal && (
              <div className="[&_li]:text-[15px]! [&_p]:mb-1! [&_p]:text-[15px]! [&_p]:leading-[1.6]! [&_p]:text-foreground!">
                <Markdown content={meeting.raw_notes ?? ""} />
              </div>
            )}
            <div className={cn(notesClass, showingOriginal && "hidden")}>
              <NotesEditor
                content={notesContent}
                hasHighlights={!!meeting.enriched_notes}
                onChange={saveNotes}
                onSuggest={suggest}
              />
            </div>
            {scratchNotes.length > 0 && (
              <ul className="mt-2">
                {scratchNotes.map((note) => (
                  <li key={note.id} className="mb-1">
                    {note.content}
                    <Moment
                      ms={note.timestamp_ms}
                      open={openMoment === note.id}
                      onToggle={() => toggleMoment(note.id)}
                    />
                    {excerpt(note.id, note.timestamp_ms)}
                  </li>
                ))}
              </ul>
            )}

            <hr className="mt-8 mb-7 border-0 border-t border-border" />

            {status && <StatusLine>{status}</StatusLine>}
            {insightsError && (
              <StatusLine>
                Couldn't load decisions and action items.{" "}
                <button type="button" onClick={() => refreshInsights(false)} className={QUIET_BUTTON}>
                  Try again
                </button>
              </StatusLine>
            )}
            <div className="[&>section:first-child>h3:first-child]:mt-0">{summaryBody}</div>
            {summaryFooter}
            <MeetingSlideStrip slides={slides} onOpen={setViewingSlide} onShowAll={() => setView("slides")} />
          </article>
          {player && <div className="sticky bottom-0 bg-background px-4 pt-1 sm:px-12">{player}</div>}
        </AskDock>
        </div>
        {splitActive && (
          <section
            aria-label="Inspector"
            className="@container/main relative flex min-h-0 shrink-0 flex-col border-l border-border/70 bg-[var(--notes-ask)]"
            style={{ width: transcriptWidth }}
          >
            <ResizeHandle
              width={transcriptWidth}
              onWidthChange={changeTranscriptWidth}
              min={TRANSCRIPT_MIN}
              max={transcriptMax}
              side="left"
              label="Resize inspector"
            />
            <div className="shrink-0 px-4 pt-1 pb-3">
              <InspectorTabs tabs={inspectorTabs} />
            </div>
            {inspectorTab === "transcript" && (
              <>
                {canPlay && (
                  <div className="shrink-0 px-4 pb-2">
                    <MeetingPlayer
                      audio={audioElement}
                      playing={isPlaying}
                      onToggle={togglePlayback}
                      showBar
                      fallbackSeconds={fallbackSeconds}
                      markers={markers}
                    />
                  </div>
                )}
                <TranscriptView {...transcriptProps} beside />
              </>
            )}
            {inspectorTab === "insights" && (
              <div className="min-h-0 flex-1 overflow-auto">
                <InsightsPanel meetingId={meeting.id} onSeek={jumpTo} />
              </div>
            )}
            {inspectorTab === "analytics" && (
              <div className="min-h-0 flex-1 overflow-auto">
                <AnalyticsPanel meetingId={meeting.id} />
              </div>
            )}
            {inspectorTab === "workflows" && (
              <div className="min-h-0 flex-1 overflow-auto">
                <WorkflowsTab launcher={workflowLauncher} workflows={workflows} runs={runs} signature={signature} />
              </div>
            )}
          </section>
        )}
        </>
      ) : (
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          {secondary}
          {player && <div className="shrink-0 px-4 pt-2 pb-3 sm:px-12">{player}</div>}
        </div>
      )}
      </div>
      {audioSrc && <audio ref={audioRef} src={audioSrc} preload="metadata" />}
      <SlideDialog slide={viewingSlide} onClose={() => setViewingSlide(null)} onSeek={canPlay ? jumpTo : undefined} />
      <ConfirmDialog
        open={confirmingRetranscribe}
        onOpenChange={setConfirmingRetranscribe}
        title="Transcribe again?"
        description={`The recording goes to ${transcriptionEndpoint?.base_url} and its transcript replaces this one, including any edits. Speaker names carry over.`}
        confirmLabel="Transcribe again"
        onConfirm={retranscribe}
      />
      <ConfirmDialog
        open={confirmingDelete}
        onOpenChange={setConfirmingDelete}
        title="Delete meeting?"
        description={
          <>
            <span className="font-medium text-foreground">{meeting.title}</span> and its transcript, summaries,
            insights, and audio will be permanently deleted. This can't be undone.
          </>
        }
        onConfirm={removeMeeting}
      />
    </>
  );
}

function PanelView({ onBack, children }: { onBack: () => void; children: ReactNode }) {
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-auto">
      <div className="shrink-0 px-3 @lg/main:px-4">
        <BackToMeeting onBack={onBack} />
      </div>
      <div className="flex min-h-0 flex-1 flex-col">{children}</div>
    </div>
  );
}
