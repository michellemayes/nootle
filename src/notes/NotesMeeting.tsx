import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import ReactMarkdown, { type Components } from "react-markdown";
import { invoke, convertFileSrc } from "@tauri-apps/api/core";
import {
  AlignLeft,
  AudioLines,
  BarChart3,
  ChevronLeft,
  FileText,
  Headphones,
  Languages,
  Lightbulb,
  Link2,
  ListPlus,
  MoreHorizontal,
  Pause,
  Play,
  Square,
  Zap,
} from "lucide-react";
import { AskDock } from "@/notes/AskDock";
import { NotesDocActions } from "@/notes/BackRow";
import { InsightsPanel } from "@/pages/MeetingDetail";
import { SafeLink, rehypePlugins, remarkPlugins } from "@/components/Markdown";
import { NotesEditor } from "@/components/NotesEditor";
import { ActionItemCheckbox } from "@/components/ActionItemCheckbox";
import { AnalyticsPanel } from "@/components/AnalyticsPanel";
import { AudioPlayerControls, useIsPlaying } from "@/components/AudioPlayerControls";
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
import { useMeeting, updateMeetingTitle } from "@/hooks/useMeetings";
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
import { useCloudTranscriptionFailures, useCustomEndpoint } from "@/hooks/useCustomEndpoint";
import { useGlobalLLMSelection } from "@/contexts/LLMSelectionContext";
import { useCompactMode } from "@/contexts/CompactModeContext";
import { emailSignature } from "@/lib/plan";
import { citedSlide, linkSlideCitations } from "@/lib/slides";
import { cn } from "@/lib/utils";
import type { InsightWithActionItem, Slide, TranscriptSegment } from "@/types";

type View = "document" | "transcript" | "insights" | "analytics" | "listen" | "workflows";

const PAGE = "mx-auto w-full max-w-[660px] px-6 @lg/main:px-12";
const HEADING = "mt-7 mb-1.5 text-[15px] font-semibold text-foreground";
const FAINT = "text-[var(--notes-faint)]";
const QUIET_BUTTON =
  "rounded-sm underline decoration-border underline-offset-[3px] transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50";
const DOT =
  "relative pl-5 before:absolute before:top-[0.62em] before:left-1 before:size-[5px] before:rounded-full before:bg-foreground";

function clock(ms: number): string {
  const total = Math.floor(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}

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

function BackToMeeting({ onBack }: { onBack: () => void }) {
  return (
    <button
      type="button"
      onClick={onBack}
      className="mb-4 inline-flex items-center gap-0.5 rounded-md py-1 pr-2 text-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
    >
      <ChevronLeft className="size-4" strokeWidth={1.8} />
      Back to meeting
    </button>
  );
}

/** A meeting as one calm document: your notes, then the summary. Everything else is behind "…". */
export function NotesMeeting() {
  const { id } = useParams<{ id: string }>();
  const { meeting, loading: meetingLoading, refresh: refreshMeeting } = useMeeting(id!);
  const { segments, loading: transcriptLoading } = useTranscript(id!);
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
  const { slides } = useSlides(id!);
  const { workflows, runWorkflow } = useWorkflows();
  const { runs, refresh: refreshRuns } = useWorkflowRuns(id);
  const { pro, status: planStatus } = usePlan();
  const signature = emailSignature(planStatus);
  const { endpoint: transcriptionEndpoint } = useCustomEndpoint("transcription");
  const { isCompact } = useCompactMode();

  const [view, setView] = useState<View>("document");
  const [focusMs, setFocusMs] = useState<number | null>(null);
  const [openMoment, setOpenMoment] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState("");
  const [shareOpen, setShareOpen] = useState(false);
  const shareRequested = useRef(false);
  const [pickedSummaryId, setPickedSummaryId] = useState<string | null>(null);
  const [viewingSlide, setViewingSlide] = useState<Slide | null>(null);
  const [enriching, setEnriching] = useState(false);
  const [confirmingRetranscribe, setConfirmingRetranscribe] = useState(false);
  const [retranscribing, setRetranscribing] = useState(false);

  const workflowLauncher = useWorkflowLauncher({
    meetingId: id!,
    workflows,
    runs,
    runWorkflow,
    refreshRuns,
    onViewRuns: () => setView("workflows"),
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
    audio.addEventListener("error", onError);
    return () => audio.removeEventListener("error", onError);
  }, [audioElement]);
  const playFrom = useCallback(
    (ms: number) => {
      if (!audioElement) return;
      audioElement.currentTime = ms / 1000;
      audioElement.play().catch(() => {});
    },
    [audioElement],
  );
  const togglePlayback = () => {
    if (!audioElement) return;
    if (isPlaying) audioElement.pause();
    else audioElement.play().catch(() => {});
  };

  const openTranscript = useCallback((ms: number | null) => {
    setFocusMs(ms);
    setView("transcript");
  }, []);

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

  const menu = (
    <NotesDocActions>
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
              if (!shareRequested.current) return;
              e.preventDefault();
              shareRequested.current = false;
              setShareOpen(true);
            }}
          >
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
                    onClick={() => setPickedSummaryId(summary.id)}
                    className={cn(summary.id === activeSummary?.id && "font-medium")}
                    title={new Date(summary.created_at).toLocaleString()}
                  >
                    {label}
                  </DropdownMenuItem>
                ))}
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
                      onClick={() => handleGenerate(t.id)}
                      title={t.description ?? undefined}
                    >
                      Write as {t.name}
                    </DropdownMenuItem>
                  ))
                )}
              </DropdownMenuSubContent>
            </DropdownMenuSub>
            {notesContent && !meeting.enriched_notes && (
              <DropdownMenuItem disabled={enriching || !canGenerate} onClick={enrichNotes}>
                <ListPlus />
                {enriching ? "Enriching notes…" : "Enrich notes with AI"}
              </DropdownMenuItem>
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
            <DropdownMenuItem onClick={() => setView("insights")}>
              <Lightbulb />
              Insights
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => setView("analytics")}>
              <BarChart3 />
              Analytics
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => setView("listen")}>
              <Headphones />
              Listen
            </DropdownMenuItem>
            {runs.length > 0 && (
              <DropdownMenuItem onClick={() => setView("workflows")}>
                <Zap />
                Workflow runs
              </DropdownMenuItem>
            )}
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

  const secondary = (() => {
    switch (view) {
      case "transcript":
        return (
          <TranscriptView
            segments={translation ? segments.map((s) => (s.id in translation.segments ? { ...s, text: translation.segments[s.id] } : s)) : segments}
            loading={transcriptLoading}
            focusMs={focusMs}
            onPlay={canPlay ? playFrom : undefined}
            onBack={back}
          />
        );
      case "insights":
        return (
          <PanelView onBack={back}>
            <InsightsPanel meetingId={meeting.id} onSeek={(ms) => openTranscript(ms)} />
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
      case "listen":
        return (
          <PanelView onBack={back}>
            <div className={cn(PAGE, "pb-4")}>
              {audioMissing ? (
                <StatusLine>The recording's audio file was moved or deleted, so there's nothing to play.</StatusLine>
              ) : !audioSrc ? (
                <StatusLine>This meeting has no recording to play.</StatusLine>
              ) : (
                <div className="flex items-center gap-1 rounded-[10px] bg-[var(--notes-list)] px-2 py-1.5">
                  <button
                    type="button"
                    onClick={togglePlayback}
                    aria-label={isPlaying ? "Pause" : "Play"}
                    className="inline-flex size-8 items-center justify-center rounded-md transition-colors hover:bg-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
                  >
                    {isPlaying ? <Pause className="size-4" /> : <Play className="size-4" />}
                  </button>
                  <AudioPlayerControls
                    audio={audioElement}
                    showBar={!isCompact}
                    disabled={false}
                    fallbackDuration={segments.length ? segments[segments.length - 1].end_ms / 1000 : 0}
                  />
                </div>
              )}
            </div>
            <ProGate feature="room" className="m-5">
              <RoomRecap meetingId={meeting.id} speakerColors={new Map()} />
            </ProGate>
          </PanelView>
        );
      default:
        return null;
    }
  })();

  return (
    <>
      {menu}
      {view === "document" ? (
        <AskDock meetingId={meeting.id}>
          <article className={cn(PAGE, "pt-2 pb-12 text-[15px] leading-[1.6] text-foreground")}>
            <p className={cn("mb-7 text-center text-[13px]", FAINT)}>{whenLine(meeting.start_time)}</p>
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
                className="mb-[22px] block w-full bg-transparent p-0 text-[24px] leading-[1.25] font-[650] tracking-[-0.015em] outline-none @lg/main:text-[28px]"
              />
            ) : (
              <h1
                title="Rename"
                onClick={() => {
                  setTitleDraft(meeting.title);
                  setEditingTitle(true);
                }}
                className="mb-[22px] cursor-text text-[24px] leading-[1.25] font-[650] tracking-[-0.015em] break-words @lg/main:text-[28px]"
              >
                {meeting.title}
              </h1>
            )}

            <div className="[&_.ProseMirror]:min-h-[1.6em] [&_.notes-editor]:text-foreground [&_.notes-editor_li]:mb-1 [&_.notes-editor_li]:text-[15px] [&_.notes-editor_p]:mb-1 [&_.notes-editor_p]:text-[15px] [&_.notes-editor_p]:leading-[1.6] [&_.notes-editor_p]:text-foreground [&_.notes-editor_p.is-editor-empty]:text-[var(--notes-faint)]">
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
          </article>
        </AskDock>
      ) : (
        secondary
      )}
      {audioSrc && <audio ref={audioRef} src={audioSrc} preload="metadata" />}
      <SlideDialog slide={viewingSlide} onClose={() => setViewingSlide(null)} onSeek={canPlay ? playFrom : undefined} />
      <ConfirmDialog
        open={confirmingRetranscribe}
        onOpenChange={setConfirmingRetranscribe}
        title="Transcribe again?"
        description={`The recording goes to ${transcriptionEndpoint?.base_url} and its transcript replaces this one, including any edits. Speaker names carry over.`}
        confirmLabel="Transcribe again"
        onConfirm={retranscribe}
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

function TranscriptView({
  segments,
  loading,
  focusMs,
  onPlay,
  onBack,
}: {
  segments: TranscriptSegment[];
  loading: boolean;
  focusMs: number | null;
  onPlay?: (ms: number) => void;
  onBack: () => void;
}) {
  const listRef = useRef<HTMLDivElement>(null);
  const focusId = focusMs == null || segments.length === 0 ? null : segments[segmentAt(segments, focusMs)].id;
  useEffect(() => {
    if (!focusId) return;
    listRef.current
      ?.querySelector<HTMLElement>(`[data-segment-id="${CSS.escape(focusId)}"]`)
      ?.scrollIntoView({ block: "center" });
  }, [focusId]);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="shrink-0 px-3 @lg/main:px-4">
        <BackToMeeting onBack={onBack} />
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        <div className={cn(PAGE, "pb-12 text-[15px] leading-[1.6]")}>
          <h2 className="mb-5 text-[22px] font-semibold tracking-[-0.01em]">Transcript</h2>
          {loading ? (
            <StatusLine>Loading the transcript…</StatusLine>
          ) : segments.length === 0 ? (
            <StatusLine>There's no transcript for this meeting.</StatusLine>
          ) : (
            <div ref={listRef} className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-3">
              {segments.map((seg) => (
                <div key={seg.id} className="contents">
                  <TimeCell ms={seg.start_ms} onPlay={onPlay} />
                  <p data-segment-id={seg.id} className={cn("rounded-sm", seg.id === focusId && "bg-[var(--notes-list)] -mx-2 px-2")}>
                    <b className="mr-2 font-semibold">{seg.speaker_label}</b>
                    {seg.text}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
