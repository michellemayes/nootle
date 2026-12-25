import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { FileText, Highlighter, History, MessageSquareText, MoreHorizontal, Pause, Play } from "lucide-react";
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
import { NotesEditor } from "@/components/NotesEditor";
import { LiveAssist } from "@/components/LiveAssist";
import { ProGate } from "@/components/ProGate";
import { LiveSnapshots } from "@/components/LiveSnapshots";
import { AutoStopBanner } from "@/components/AutoStopBanner";
import { Markdown } from "@/components/Markdown";
import { ThinkingDots } from "@/components/ThinkingDots";
import { useCompactMode } from "@/contexts/CompactModeContext";
import { useLiveAssistWindow } from "@/hooks/useLiveAssistWindow";
import { usePersistedToggle } from "@/hooks/usePersistedToggle";
import { useStickToBottom } from "@/hooks/useStickToBottom";
import {
  LiveSegment,
  useCatchUp,
  useConsentReminder,
  useHighlightLatest,
  useRecordingSession,
} from "@/pages/RecordingView";
import { AskDock } from "@/notes/AskDock";
import { NotesDocActions } from "@/notes/BackRow";
import { StatusRow, publishLiveRecording } from "@/notes/RecordingStatus";
import { RecordingQuickNotes, openQuickNote } from "@/notes/RecordingQuickNotes";
import { DocButton } from "@/notes/MeetingViewTabs";
import { useRecordingSilence } from "@/notes/RecordingLevel";
import { cn } from "@/lib/utils";

const PAGE = "mx-auto max-w-[660px] px-6 sm:px-12";
const QUIET_LINK = "text-muted-foreground underline decoration-border underline-offset-[3px] hover:text-foreground";

function whenStarted(iso: string) {
  const d = new Date(iso);
  const day = d.toLocaleDateString("en-US", { month: "long", day: "numeric" });
  const time = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  return `${day} at ${time}`;
}

/** The live meeting as a calm document: when, the title, and your notes. Everything else waits in "…". */
export function NotesRecording() {
  const navigate = useNavigate();
  const session = useRecordingSession();
  const {
    isRecording,
    isPaused,
    currentMeeting,
    elapsed,
    error,
    setPaused,
    loaded,
    templates,
    title,
    setTitle,
    notes,
    setNotes,
    stopping,
    selectedTemplateId,
    handleTemplateChange,
    saveDetails,
    suggestNotes,
    segments,
    highlights,
    highlight,
    latestSegment,
    snapshotsEnabled,
    snapshots,
    removeSnapshot,
    handleStop,
  } = session;
  const { isAutoCompact: isCompact } = useCompactMode();
  const liveAssistWindow = useLiveAssistWindow();
  const [transcriptOpen, setTranscriptOpen] = usePersistedToggle("notesTranscriptOpen", false);
  const [assistOpen, setAssistOpen] = usePersistedToggle("notesLiveAssistOpen", true);
  const [snapshotsOpen, setSnapshotsOpen] = useState(false);
  const [silent, setSilent] = useState(false);
  const meetingId = currentMeeting?.id ?? "";
  const latest = useHighlightLatest(latestSegment, highlights, highlight);
  const catchUp = useCatchUp(meetingId);
  const consent = useConsentReminder(meetingId);
  const live = isRecording && !!currentMeeting;
  useRecordingSilence(isRecording && !stopping && !isPaused, setSilent);

  const stopRef = useRef(handleStop);
  stopRef.current = handleStop;
  useEffect(() => {
    publishLiveRecording(live ? { elapsed, paused: isPaused, stopping, stop: () => stopRef.current() } : null);
  }, [live, elapsed, isPaused, stopping]);
  useEffect(() => () => publishLiveRecording(null), []);

  if (error && !isRecording) {
    return (
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className={cn(PAGE, "pt-[52px]")}>
          <h1 className="mb-4 text-[28px] leading-tight font-semibold tracking-[-0.015em]">The recording didn't start</h1>
          <p className="mb-6 text-[15px] text-muted-foreground">{error}</p>
          <Link to="/" className={cn("text-[15px]", QUIET_LINK)}>
            Back to meetings
          </Link>
        </div>
      </div>
    );
  }

  const showAssistBeside = live && assistOpen && !isCompact && !liveAssistWindow.open;
  const toggleAssist = () => {
    if (!currentMeeting) return;
    if (liveAssistWindow.open) liveAssistWindow.popIn();
    else if (isCompact) liveAssistWindow.popOut(currentMeeting.id);
    else setAssistOpen(!assistOpen);
  };

  return (
    <div className="flex min-h-0 min-w-0 flex-1">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <NotesDocActions>
          {isCompact && live && (
            <StatusRow
              elapsed={elapsed}
              paused={isPaused}
              stopping={stopping}
              stop={handleStop}
              compact
              className="mr-1 max-w-48"
            />
          )}
          {live && (
            <div className="hidden items-center gap-0.5 @4xl/main:flex">
              <DocButton
                icon={isPaused ? Play : Pause}
                label={isPaused ? "Resume" : "Pause"}
                onClick={() => setPaused(!isPaused).catch(() => {})}
                disabled={stopping}
              />
              <DocButton
                icon={Highlighter}
                label="Highlight"
                onClick={latest.highlight}
                disabled={!latest.canHighlight}
                pressed={latest.highlighted}
                title={`${latest.title ?? "Highlight the last line"} (⌘⇧H)`}
              />
              <DocButton icon={History} label="What did I miss?" onClick={catchUp.ask} disabled={catchUp.state === "loading"} />
              <span className="mx-1 h-4 w-px bg-border" />
              <DocButton
                icon={FileText}
                label="Transcript"
                onClick={() => setTranscriptOpen(!transcriptOpen)}
                pressed={transcriptOpen}
              />
              <DocButton
                icon={MessageSquareText}
                label="Live Assist"
                onClick={toggleAssist}
                pressed={showAssistBeside || liveAssistWindow.open}
              />
            </div>
          )}
          {live && (
            <DropdownMenu>
              <DropdownMenuTrigger
                aria-label="Recording options"
                className="flex h-7 w-8 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
              >
                <MoreHorizontal className="size-[18px]" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-60">
                <DropdownMenuItem onSelect={() => setPaused(!isPaused).catch(() => {})} disabled={stopping}>
                  {isPaused ? "Resume recording" : "Pause recording"}
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={latest.highlight} disabled={!latest.canHighlight} title={latest.title}>
                  {latest.highlighted ? "Last line highlighted" : "Highlight last line"}
                  <span className="ml-auto pl-4 text-xs text-muted-foreground">⌘⇧H</span>
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={catchUp.ask} disabled={catchUp.state === "loading"}>
                  What did I miss?
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={openQuickNote}>
                  Add a quick note
                  <span className="ml-auto pl-4 text-xs text-muted-foreground">⌘⇧N</span>
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => setTranscriptOpen(!transcriptOpen)}>
                  {transcriptOpen ? "Hide live transcript" : "Show live transcript"}
                  {segments.length > 0 && (
                    <span className="ml-auto pl-4 text-xs text-muted-foreground tabular-nums">
                      {segments.length} {segments.length === 1 ? "line" : "lines"}
                    </span>
                  )}
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={toggleAssist}>
                  {liveAssistWindow.open
                    ? "Bring Live Assist back"
                    : showAssistBeside
                      ? "Hide Live Assist"
                      : "Show Live Assist"}
                </DropdownMenuItem>
                {snapshots.length > 0 && (
                  <DropdownMenuItem onSelect={() => setSnapshotsOpen(!snapshotsOpen)}>
                    {snapshotsOpen ? "Hide snapshots" : "Show snapshots"}
                  </DropdownMenuItem>
                )}
                <DropdownMenuSub>
                  <DropdownMenuSubTrigger>Summary template</DropdownMenuSubTrigger>
                  <DropdownMenuSubContent className="max-h-72 overflow-y-auto">
                    {[{ id: "", name: "No template" }, ...templates].map((t) => (
                      <DropdownMenuItem key={t.id} onSelect={() => handleTemplateChange(t.id)}>
                        <span className={cn(t.id === selectedTemplateId && "font-medium")}>{t.name}</span>
                        {t.id === selectedTemplateId && <span className="ml-auto pl-4 text-muted-foreground">✓</span>}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuSubContent>
                </DropdownMenuSub>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </NotesDocActions>

        {live && !stopping && <AutoStopBanner onStopNow={handleStop} />}

        {currentMeeting && loaded ? (
          <AskDock meetingId={currentMeeting.id}>
            <div className={cn(PAGE, "pb-12")}>
              <p className="mt-2 mb-7 text-center text-[13px] text-(--notes-faint)">
                {whenStarted(currentMeeting.start_time)}
                {snapshotsEnabled && snapshots.length === 0 && (
                  <span title="When someone shares their screen, slides, designs and charts are snapped into your notes">
                    {" "}
                    · Snapshots on
                  </span>
                )}
              </p>
              <TitleField value={title} onChange={setTitle} onDone={() => saveDetails()} />

              {consent.showing && (
                <p className="-mt-2 mb-6 text-[13px] text-muted-foreground">
                  Let everyone know they're being recorded.{" "}
                  <button type="button" onClick={consent.copy} className={QUIET_LINK}>
                    Copy a message for the chat
                  </button>{" "}
                  ·{" "}
                  <button type="button" onClick={consent.noted} className={QUIET_LINK}>
                    I told them
                  </button>{" "}
                  ·{" "}
                  <button type="button" onClick={consent.hide} className={QUIET_LINK}>
                    Hide
                  </button>
                </p>
              )}
              {silent && (
                <p role="alert" className="-mt-2 mb-6 text-[13px] text-muted-foreground">
                  Nootle hasn't heard anything for a while. Check that your microphone isn't muted.
                </p>
              )}

              {catchUp.state !== "idle" && (
                <section aria-label="The last five minutes" className="mb-8">
                  <div className="mb-1.5 flex items-baseline gap-4">
                    <h3 className="text-[15px] font-semibold">The last five minutes</h3>
                    {catchUp.state === "done" && (
                      <button type="button" onClick={catchUp.close} className="text-[13px] text-(--notes-faint) hover:text-foreground">
                        Dismiss
                      </button>
                    )}
                  </div>
                  {catchUp.state === "loading" ? (
                    <ThinkingDots />
                  ) : (
                    <div className="[&_li]:text-[15px]! [&_li]:text-foreground! [&_p]:text-[15px]! [&_p]:text-foreground!">
                      <Markdown content={catchUp.text} />
                    </div>
                  )}
                </section>
              )}

              <div className="text-[15px] leading-[1.6] [&_.notes-editor]:text-[15px] [&_li]:mb-1! [&_li]:text-[15px]! [&_li]:marker:text-(--notes-faint) [&_p]:mb-1! [&_p]:text-[15px]! [&_p]:leading-[1.6]! [&_ul]:list-['–__']! [&_ul]:pl-5!">
                <NotesEditor content={notes} hasHighlights={false} onChange={setNotes} onSuggest={suggestNotes} />
              </div>

              <RecordingQuickNotes meetingId={currentMeeting.id} elapsedMs={elapsed * 1000} />

              {snapshotsOpen && snapshots.length > 0 && (
                <div className="mt-8">
                  <LiveSnapshots snapshots={snapshots} onRemove={removeSnapshot} />
                </div>
              )}

              {transcriptOpen && (
                <LiveTranscript session={session} onHide={() => setTranscriptOpen(false)} />
              )}
            </div>
          </AskDock>
        ) : (
          <div className="min-h-0 flex-1" />
        )}
      </div>

      {showAssistBeside && currentMeeting && (
        <ProGate feature="live-assist" className="m-3 h-fit w-72 shrink-0">
          <LiveAssist
            meetingId={currentMeeting.id}
            segments={segments}
            onOpenMeeting={navigate}
            onPopOut={() => liveAssistWindow.popOut(currentMeeting.id)}
          />
        </ProGate>
      )}
    </div>
  );
}

/** The title wraps onto more lines instead of running off a narrow window. */
function TitleField({ value, onChange, onDone }: { value: string; onChange: (v: string) => void; onDone: () => void }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fit = () => {
      el.style.height = "auto";
      el.style.height = `${el.scrollHeight}px`;
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(el.parentElement ?? el);
    return () => observer.disconnect();
  }, [value]);
  return (
    <textarea
      ref={ref}
      value={value}
      rows={1}
      onChange={(e) => onChange(e.target.value.replace(/\n/g, " "))}
      onBlur={onDone}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          e.currentTarget.blur();
        }
      }}
      placeholder="New recording"
      aria-label="Meeting title"
      className="mb-[22px] block w-full resize-none overflow-hidden border-0 bg-transparent p-0 text-[28px] leading-tight font-semibold tracking-[-0.015em] break-words text-foreground outline-none placeholder:text-(--notes-faint)"
    />
  );
}

type Session = ReturnType<typeof useRecordingSession>;

function LiveTranscript({ session, onHide }: { session: Session; onHide: () => void }) {
  const { segments, highlights, highlight, removeAnnotation, renameSpeaker, isPaused } = session;
  const status = session.transcriptionStatus;
  const scrollRef = useRef<HTMLDivElement>(null);
  const { following, sentinelRef, jumpToBottom } = useStickToBottom(scrollRef, segments);

  return (
    <section aria-label="Live transcript" className="mt-10">
      <div className="mb-2 flex items-baseline gap-4">
        <h3 className="text-[15px] font-semibold">Live transcript</h3>
        <button type="button" onClick={onHide} className="text-[13px] text-(--notes-faint) hover:text-foreground">
          Hide
        </button>
        {!following && (
          <button type="button" onClick={jumpToBottom} className="ml-auto text-[13px] text-muted-foreground hover:text-foreground">
            Jump to live
          </button>
        )}
      </div>
      <div ref={scrollRef} className="max-h-[40vh] overflow-y-auto rounded-[10px] bg-(--notes-ask) px-4 py-3">
        <div role="log" aria-live="polite" className="space-y-1.5">
          {segments.length === 0 && status?.available === false && (
            <p className="text-sm text-muted-foreground">
              {status.reason}{" "}
              <Link to="/settings?tab=models" className={QUIET_LINK}>
                Download a transcription model in Settings
              </Link>
            </p>
          )}
          {segments.length === 0 && status?.available !== false && (
            <p className="text-sm text-muted-foreground">
              {isPaused ? "Paused. Resume to keep transcribing." : "Listening. Lines appear here as people speak."}
            </p>
          )}
          {segments.map((seg) => (
            <LiveSegment
              key={seg.id}
              seg={seg}
              mine={highlights.get(seg.start_ms)}
              onHighlight={highlight}
              onRemove={removeAnnotation}
              onRename={renameSpeaker}
            />
          ))}
          <div ref={sentinelRef} />
        </div>
      </div>
    </section>
  );
}
