import { memo, useState, useEffect, useMemo, useRef, useCallback } from "react";
import { useNavigate, useLocation, Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { ScrollArea } from "@/components/ui/scroll-area";
import { useRecording } from "@/hooks/useRecording";
import { useTemplates } from "@/hooks/useTemplates";
import { useTranscript } from "@/hooks/useTranscripts";
import { useSnapshots, useSnapshotsEnabled } from "@/hooks/useSnapshots";
import { LiveSnapshots } from "@/components/LiveSnapshots";
import { PanelToggle } from "@/components/PanelToggle";
import { SpeakerName } from "@/components/SpeakerName";
import { usePersistedToggle } from "@/hooks/usePersistedToggle";
import type { MeetingAnnotation, TranscriptSegment } from "@/types";
import { HighlightLineButton, highlightsByStart } from "@/components/Annotations";
import { toast } from "@/components/Toaster";
import { useAnnotations } from "@/hooks/useAnnotations";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { ScratchPad } from "@/components/ScratchPad";
import { GhostTextarea } from "@/components/GhostTextarea";
import { useNoteSuggestions } from "@/hooks/useNoteSuggestions";
import { LiveAssist } from "@/components/LiveAssist";
import { ProGate } from "@/components/ProGate";
import { useLiveAssistWindow } from "@/hooks/useLiveAssistWindow";
import { Collapsible } from "@/components/Collapsible";
import { useCompactMode } from "@/contexts/CompactModeContext";
import { Kbd } from "@/components/Kbd";
import { AudioLevelMeter } from "@/components/AudioLevelMeter";
import { AutoStopBanner } from "@/components/AutoStopBanner";
import { cn, formatDuration } from "@/lib/utils";
import { Markdown } from "@/components/Markdown";
import { useStickToBottom } from "@/hooks/useStickToBottom";
import { Square, ArrowLeft, ArrowDown, FileText, Highlighter, History, Loader2, MessageSquareText, MicOff, Pause, Play, ScanLine } from "lucide-react";
import { Toolbar } from "@/components/Toolbar";
import { unlistenAll } from "@/lib/events";

/** One live line, with its highlight button. Memoized so a new line doesn't re-render the rest. */
export const LiveSegment = memo(function LiveSegment({
  seg,
  mine,
  onHighlight,
  onRemove,
  onRename,
}: {
  seg: TranscriptSegment;
  /** Your highlight on this line, if any. */
  mine: MeetingAnnotation | undefined;
  onHighlight: (seg: TranscriptSegment) => Promise<void>;
  onRemove: (id: string) => Promise<void>;
  onRename: (from: string, to: string) => Promise<void>;
}) {
  return (
    <div
      className={cn(
        "group -mx-2 flex gap-2 rounded-md px-2 text-sm leading-relaxed",
        mine && "rounded-l-none border-l-2 border-l-highlight bg-highlight/10",
      )}
    >
      <p className="min-w-0 flex-1">
        <SpeakerName
          meetingId={seg.meeting_id}
          label={seg.speaker_label}
          onRename={onRename}
          className="font-medium text-primary"
        />{" "}
        <span className="text-foreground">{seg.text}</span>
      </p>
      <HighlightLineButton mine={mine} onHighlight={() => onHighlight(seg)} onRemove={onRemove} />
    </div>
  );
});

/** Highlights the newest line, the moment you just heard, with ⌘⇧H too. */
export function useHighlightLatest(
  latest: TranscriptSegment | undefined,
  highlights: Map<number, MeetingAnnotation>,
  onHighlight: (seg: TranscriptSegment) => Promise<void>,
) {
  const highlighted = !!latest && highlights.has(latest.start_ms);
  // Read by the shortcut, so its listener is added once, not per new line.
  const highlightRef = useRef(() => {});
  highlightRef.current = () => {
    if (!latest || highlighted) return;
    onHighlight(latest).catch((err) => toast(`Couldn't highlight that line: ${err}`));
  };

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.metaKey && e.shiftKey && e.key.toLowerCase() === "h") {
        e.preventDefault();
        highlightRef.current();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);

  let title = "Nothing to highlight yet";
  if (highlighted) title = "The latest line is highlighted. Your summary will give it extra attention";
  else if (latest) title = "Highlight what was just said (⌘⇧H)";

  return { highlighted, canHighlight: !!latest && !highlighted, highlight: () => highlightRef.current(), title };
}

function HighlightLatest({
  latest,
  highlights,
  onHighlight,
  compact,
}: {
  latest: TranscriptSegment | undefined;
  highlights: Map<number, MeetingAnnotation>;
  onHighlight: (seg: TranscriptSegment) => Promise<void>;
  compact: boolean;
}) {
  const { highlighted, highlight, title } = useHighlightLatest(latest, highlights, onHighlight);
  return (
    <Button
      size="sm"
      variant="outline"
      onClick={highlight}
      disabled={!latest || highlighted}
      title={title}
    >
      <Highlighter className={cn(highlighted && "fill-highlight/60 text-highlight-foreground")} />
      {!compact && (highlighted ? "Highlighted" : "Highlight")}
    </Button>
  );
}

interface ConsentReminderState {
  enabled: boolean;
  message: string;
  noted_at: string | null;
}

/** Many places require everyone's consent to record a call, and a recorder
 * with no bot in the call gives nobody a visual cue. This reminds you to say
 * so, with a message to paste into the meeting chat. */
export function useConsentReminder(meetingId: string) {
  const [state, setState] = useState<ConsentReminderState | null>(null);
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    invoke<ConsentReminderState>("get_consent_reminder", { meetingId })
      .then(setState)
      .catch(() => {});
  }, [meetingId]);
  const noted = () => {
    invoke<string>("note_consent", { meetingId })
      .then((noted_at) => setState((s) => (s ? { ...s, noted_at } : s)))
      .catch(() => {});
  };
  const copy = async () => {
    if (!state) return;
    await navigator.clipboard.writeText(state.message).catch(() => {});
    noted();
  };
  const showing = !!state?.enabled && !state.noted_at && !hidden;
  return { showing, message: state?.message ?? "", copy, noted, hide: () => setHidden(true) };
}

function ConsentReminder({ meetingId }: { meetingId: string }) {
  const { showing, message, copy, noted, hide } = useConsentReminder(meetingId);
  if (!showing) return null;
  return (
    <div className="flex items-center gap-3 border-b bg-muted/40 px-6 py-2 text-xs">
      <span className="flex-1 text-muted-foreground">
        Let everyone know they're being recorded. Paste this into the meeting chat:{" "}
        <span className="text-foreground">"{message}"</span>
      </span>
      <Button size="xs" variant="secondary" onClick={copy}>
        Copy message
      </Button>
      <Button size="xs" variant="ghost" onClick={noted} title="Mark that you told them">
        I told them
      </Button>
      <Button size="xs" variant="ghost" onClick={hide} aria-label="Hide reminder">
        ×
      </Button>
    </div>
  );
}

/** "What did I miss?": a few bullets on the last five minutes, for when
 * you stepped away or drifted off. */
export function useCatchUp(meetingId: string) {
  const [state, setState] = useState<"idle" | "loading" | "done">("idle");
  const [text, setText] = useState("");
  const ask = async () => {
    setState("loading");
    try {
      setText(await invoke<string>("catch_up", { meetingId, minutes: 5 }));
    } catch (err) {
      setText(String(err));
    }
    setState("done");
  };
  return { state, text, ask, close: () => setState("idle") };
}

function CatchUp({ meetingId }: { meetingId: string }) {
  const { state, text, ask, close } = useCatchUp(meetingId);
  return (
    <>
      <Button
        size="sm"
        variant="outline"
        onClick={ask}
        disabled={state === "loading"}
        title="Summarize the last five minutes"
      >
        {state === "loading" ? <Loader2 className="animate-spin" /> : <History />}
        {state === "loading" ? "Catching up…" : "What did I miss?"}
      </Button>
      {state === "done" && (
        <div
          role="status"
          className="absolute right-6 top-full z-20 mt-2 w-96 max-w-[calc(100%-3rem)] rounded-lg border bg-popover p-4 text-sm shadow-lg"
        >
          <div className="mb-2 flex items-center justify-between">
            <p className="font-medium">The last five minutes</p>
            <Button size="xs" variant="ghost" onClick={close} aria-label="Close">
              ×
            </Button>
          </div>
          <Markdown content={text} />
        </div>
      )}
    </>
  );
}

export interface TranscriptionStatus {
  meeting_id: string;
  available: boolean;
  reason?: string;
}

/** Passed as router state to start a recording for a calendar event. */
export interface RecordingIntent {
  title?: string;
  calendarEventId?: string;
}

/** One live recording's state and saving, shared by the Classic and Notes recording views: starts
 * or picks up the recording, keeps title, template and notes saved, and opens the meeting once stopped. */
export function useRecordingSession() {
  const navigate = useNavigate();
  const intent = (useLocation().state ?? {}) as RecordingIntent;
  const {
    isRecording,
    isPaused,
    currentMeeting,
    elapsed,
    error,
    stoppedElsewhere,
    startRecording,
    resumeRecording,
    setPaused,
    stopRecording,
  } = useRecording();
  const { templates } = useTemplates();
  // Left blank, the backend names the recording after the calendar event
  // happening now, or the time.
  const [title, setTitle] = useState(intent.title ?? "");
  const [hasStarted, setHasStarted] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [notes, setNotes] = useState("");
  const [stopping, setStopping] = useState(false);
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>("");
  const suggestNotes = useNoteSuggestions(currentMeeting?.id ?? null);
  // Live transcript (loads what's already there when resuming), plus whether
  // transcription runs at all. Imports transcribing in the background send
  // these events too, so both are matched to this recording's meeting.
  const { segments, renameSpeaker } = useTranscript(currentMeeting?.id ?? "");
  // Agents' notes aren't shown here, so there's nothing to poll for.
  const { highlights: myHighlights, highlight, remove: removeAnnotation } = useAnnotations(
    currentMeeting?.id ?? null,
    { poll: false },
  );
  const highlights = useMemo(() => highlightsByStart(myHighlights), [myHighlights]);
  const latestSegment = segments[segments.length - 1] as TranscriptSegment | undefined;
  const snapshotsEnabled = useSnapshotsEnabled();
  const { snapshots, removeSnapshot } = useSnapshots(currentMeeting?.id ?? null);
  // Listening from mount: the status can arrive before start_recording returns.
  const [latestStatus, setLatestStatus] = useState<TranscriptionStatus | null>(null);
  useEffect(() => {
    return unlistenAll(listen<TranscriptionStatus>("transcription-status", (event) =>
      setLatestStatus(event.payload),
    ));
  }, []);
  const transcriptionStatus =
    latestStatus && latestStatus.meeting_id === currentMeeting?.id ? latestStatus : null;

  const latestTitleRef = useRef(title);
  latestTitleRef.current = title;
  const latestNotesRef = useRef(notes);
  latestNotesRef.current = notes;
  const latestTemplateRef = useRef(selectedTemplateId);
  latestTemplateRef.current = selectedTemplateId;
  // What the meeting row holds, so notes are only written when they change.
  const savedNotesRef = useRef("");

  useEffect(() => {
    if (!hasStarted) {
      setHasStarted(true);
      (async () => {
        const live = await resumeRecording().catch(() => null);
        if (live) {
          setTitle(live.title);
          setSelectedTemplateId(live.template_id ?? "");
          // Notes are saved as they're typed, so they survive leaving the page.
          if (live.raw_notes) {
            savedNotesRef.current = live.raw_notes;
            setNotes(live.raw_notes);
          }
          setLoaded(true);
          return;
        }
        const meeting = await startRecording(
          latestTitleRef.current.trim(),
          intent.calendarEventId,
          latestTemplateRef.current || undefined,
        );
        if (!latestTitleRef.current.trim()) setTitle(meeting.title);
        setLoaded(true);
      })().catch(() => {
        // Error is captured in useRecording's error state
      });
    }
  }, [hasStarted, startRecording, resumeRecording, intent.calendarEventId]);

  // Title and template edits are saved to the live meeting right away so
  // they survive leaving the page mid-recording. `savedRef` mirrors what the
  // meeting row holds, so only real changes are written.
  const savedRef = useRef<{ id: string; title: string; templateId: string } | null>(null);
  const hasPendingEditsRef = useRef(false);
  // Saves run one after another, so stopping waits for a template picked a
  // moment earlier to be stored before the backend summarizes with it.
  const saveQueueRef = useRef<Promise<void>>(Promise.resolve());
  const writeDetails = useCallback(async () => {
    if (!currentMeeting) {
      // Recording is still starting; the effect below saves once it exists.
      hasPendingEditsRef.current = true;
      return;
    }
    const { id } = currentMeeting;
    if (savedRef.current?.id !== id) {
      savedRef.current = {
        id,
        title: currentMeeting.title,
        templateId: currentMeeting.template_id ?? "",
      };
    }
    const saved = savedRef.current;
    const title = latestTitleRef.current.trim();
    const templateId = latestTemplateRef.current;
    const writes: Promise<unknown>[] = [];
    if (title && title !== saved.title) {
      saved.title = title;
      writes.push(invoke("update_meeting_title", { id, title }));
    }
    if (templateId !== saved.templateId) {
      saved.templateId = templateId;
      writes.push(invoke("update_meeting_template", { id, templateId: templateId || null }));
    }
    await Promise.all(writes).catch((err) =>
      console.error("Failed to save meeting details:", err),
    );
  }, [currentMeeting]);
  const saveDetails = useCallback(() => {
    saveQueueRef.current = saveQueueRef.current.then(writeDetails);
    return saveQueueRef.current;
  }, [writeDetails]);

  useEffect(() => {
    if (currentMeeting && hasPendingEditsRef.current) {
      hasPendingEditsRef.current = false;
      saveDetails();
    }
  }, [currentMeeting, saveDetails]);

  const handleTemplateChange = useCallback(
    (templateId: string) => {
      setSelectedTemplateId(templateId);
      latestTemplateRef.current = templateId;
      saveDetails();
    },
    [saveDetails],
  );


  // Notes are saved a moment after typing stops, so leaving the page (or a
  // crash) mid-meeting doesn't lose them.
  const saveNotes = useCallback(async (meetingId: string) => {
    const notes = latestNotesRef.current;
    if (notes === savedNotesRef.current) return;
    savedNotesRef.current = notes;
    await invoke("save_meeting_notes", { id: meetingId, rawNotes: notes });
  }, []);
  useEffect(() => {
    if (!currentMeeting) return;
    const timer = setTimeout(() => {
      saveNotes(currentMeeting.id).catch((err) => console.error("Failed to save notes:", err));
    }, 800);
    return () => clearTimeout(timer);
  }, [notes, currentMeeting, saveNotes]);


  // Once stopped, here or from the menu bar: keep the notes, show the meeting.
  const showStopped = useCallback(
    async (meetingId: string) => {
      await saveNotes(meetingId);
      navigate(`/meeting/${meetingId}`, { state: { justRecorded: true } });
    },
    [saveNotes, navigate],
  );

  const handleStop = useCallback(async () => {
    if (stopping) return;
    setStopping(true);
    try {
      // ⌘↵ can stop while the title field still has focus, before it commits.
      await saveDetails();
      const meeting = await stopRecording();
      await showStopped(meeting.id);
    } catch {
      navigate("/");
    }
  }, [stopping, saveDetails, stopRecording, showStopped, navigate]);

  useEffect(() => {
    if (!stoppedElsewhere || !currentMeeting) return;
    saveDetails()
      .then(() => showStopped(currentMeeting.id))
      .catch(() => navigate("/"));
  }, [stoppedElsewhere, currentMeeting, saveDetails, showStopped, navigate]);

  // ⌘↵ wraps up the meeting from anywhere on the page, notes included.
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.metaKey && e.key === "Enter" && isRecording) {
        e.preventDefault();
        handleStop();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [handleStop, isRecording]);

  return {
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
    renameSpeaker,
    highlights,
    highlight,
    removeAnnotation,
    latestSegment,
    snapshotsEnabled,
    snapshots,
    removeSnapshot,
    transcriptionStatus,
    handleStop,
  };
}

export function RecordingView() {
  const navigate = useNavigate();
  const {
    isRecording,
    isPaused,
    currentMeeting,
    elapsed,
    error,
    setPaused,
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
    renameSpeaker,
    highlights,
    highlight,
    removeAnnotation,
    latestSegment,
    snapshotsEnabled,
    snapshots,
    removeSnapshot,
    transcriptionStatus,
    handleStop,
  } = useRecordingSession();
  const { isCompact } = useCompactMode();
  const liveAssistWindow = useLiveAssistWindow();
  const canPopIn = liveAssistWindow.open && !isCompact;
  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [transcriptOpen, setTranscriptOpen] = usePersistedToggle("recordingTranscriptOpen", false);
  const [silent, setSilent] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const notesRef = useRef<HTMLTextAreaElement>(null);

  const commitTitle = useCallback(() => {
    setIsEditingTitle(false);
    saveDetails();
  }, [saveDetails]);

  // Follow new lines while the reader is at the bottom; scrolling up to
  // re-read pauses it and offers a way back.
  const { following, sentinelRef, jumpToBottom } = useStickToBottom(scrollRef, segments);

  if (error && !isRecording) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-6 p-8">
        <div className="rounded-lg border border-destructive/50 bg-destructive/5 p-6 text-center max-w-md">
          <h2 className="text-lg font-semibold text-foreground mb-2">
            Recording failed
          </h2>
          <p className="text-sm text-destructive mb-4">{error}</p>
          <Button variant="outline" onClick={() => navigate("/")}>
            <ArrowLeft />
            Back to meetings
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Same shape as a meeting's header: the title row with its controls,
          then a row of details. Both wrap rather than push controls out of a
          narrow window. */}
      <div className="relative shrink-0 border-b px-6 py-4">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <div className="flex min-w-0 flex-1 basis-56 items-center gap-3">
            <span
              className={cn(
                "flex shrink-0 items-center gap-1.5 rounded-md px-2.5 py-1 font-mono text-xs font-medium tabular-nums",
                isPaused ? "bg-muted text-muted-foreground" : "bg-destructive/10 text-destructive",
              )}
              title={isPaused ? "Paused" : "Recording"}
            >
              <span className={cn("size-2 rounded-full", isPaused ? "bg-muted-foreground" : "animate-pulse bg-destructive")} />
              {formatDuration(elapsed)}
            </span>
            {isEditingTitle ? (
              <Input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                onBlur={commitTitle}
                onKeyDown={(e) => {
                  if (e.key === "Enter") commitTitle();
                }}
                aria-label="Meeting title"
                className="h-8 min-w-0 border-none bg-transparent px-0 py-0 text-xl font-semibold shadow-none md:text-xl dark:bg-transparent"
                autoFocus
              />
            ) : (
              <h1
                className="min-w-0 cursor-text truncate text-xl font-semibold tracking-tight"
                title="Rename"
                onClick={() => setIsEditingTitle(true)}
              >
                {title || "New recording"}
              </h1>
            )}
          </div>

          <Toolbar className="ml-auto">
            {currentMeeting && isRecording && !isCompact && <CatchUp meetingId={currentMeeting.id} />}
            {currentMeeting && isRecording && (
              <HighlightLatest
                latest={latestSegment}
                highlights={highlights}
                onHighlight={highlight}
                compact={isCompact}
              />
            )}
            {currentMeeting && isRecording && (isCompact || liveAssistWindow.open) && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => (canPopIn ? liveAssistWindow.popIn() : liveAssistWindow.popOut(currentMeeting.id))}
                title={canPopIn ? "Put Live Assist back beside your notes" : "Open Live Assist in its own window"}
              >
                <MessageSquareText />
                {!isCompact && "Live Assist"}
              </Button>
            )}
            <Button
              size="sm"
              variant="outline"
              onClick={() => setPaused(!isPaused).catch(() => {})}
              disabled={!isRecording || stopping}
              title={isPaused ? "Resume recording" : "Pause recording. Nothing is recorded or transcribed until you resume"}
            >
              {isPaused ? <Play /> : <Pause />}
              {!isCompact && (isPaused ? "Resume" : "Pause")}
            </Button>
            <Button size="sm" variant="destructive" onClick={handleStop} disabled={stopping} title="Stop and save (⌘↵)">
              <Square /> {stopping ? "Stopping…" : "Stop"}
              {!isCompact && !stopping && <Kbd onSolid>⌘↵</Kbd>}
            </Button>
          </Toolbar>
        </div>

        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2">
          <Select
            size="xs"
            icon={FileText}
            value={selectedTemplateId}
            onChange={(e) => handleTemplateChange(e.target.value)}
            aria-label="Summary template"
            title="Summarize with this template when the recording ends"
          >
            <option value="">No template</option>
            {templates.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </Select>
          <AudioLevelMeter active={isRecording && !stopping} paused={isPaused} onSilenceChange={setSilent} />
          {snapshotsEnabled && snapshots.length === 0 && (
            <span
              className="flex items-center gap-1 text-xs text-muted-foreground"
              title="Snapshots: when someone shares their screen, slides, designs and charts are snapped from the meeting window into your notes"
            >
              <ScanLine className="size-3.5" />
              Snapshots
            </span>
          )}
        </div>
      </div>

      {currentMeeting && isRecording && !stopping && <AutoStopBanner onStopNow={handleStop} />}
      {currentMeeting && isRecording && <ConsentReminder meetingId={currentMeeting.id} />}

      {silent && (
        <div
          role="alert"
          className="flex items-center gap-2 border-b border-warning/30 bg-warning/10 px-6 py-2 text-xs text-foreground"
        >
          <MicOff className="h-3.5 w-3.5 shrink-0 text-warning" />
          <span>
            Nootle hasn't heard anything for a while. Check that your microphone isn't muted and
            that the right input is selected in macOS Sound settings.
          </span>
        </div>
      )}

      {/* Notes take the remaining space, beside Live Assist */}
      <div className="flex-1 flex min-h-0">
        <GhostTextarea
          ref={notesRef}
          value={notes}
          onValueChange={setNotes}
          suggest={suggestNotes}
          aria-label="Meeting notes"
          placeholder="Jot notes in shorthand…"
          className="flex-1 min-w-0 w-full bg-transparent p-6 text-sm leading-relaxed resize-none focus:outline-none placeholder:text-muted-foreground/40"
          autoFocus
        />
        {currentMeeting && isRecording && !isCompact && !liveAssistWindow.open && (
          <ProGate
            feature="live-assist"
            className="m-3 h-fit w-72 shrink-0"
          >
            <LiveAssist
              meetingId={currentMeeting.id}
              segments={segments}
              onOpenMeeting={navigate}
              onPopOut={() => liveAssistWindow.popOut(currentMeeting.id)}
            />
          </ProGate>
        )}
      </div>

      <ScratchPad meetingId={currentMeeting?.id ?? null} elapsedMs={elapsed * 1000} />

      {snapshots.length > 0 && (
        <LiveSnapshots
          snapshots={snapshots}
          onRemove={removeSnapshot}
        />
      )}

      <div className="border-t">
        <PanelToggle open={transcriptOpen} onOpenChange={setTranscriptOpen} count={segments.length}>
          Live transcript
        </PanelToggle>
        <Collapsible open={transcriptOpen}>
          {transcriptOpen && (
            <div className="relative">
            <ScrollArea
              className="h-60 max-h-[35vh] border-t"
              viewportRef={scrollRef}
            >
                <div role="log" aria-live="polite" aria-label="Live transcript" className="px-6 py-3 space-y-1.5">
                  {segments.length === 0 && transcriptionStatus?.available === false && (
                    <div className="text-xs text-muted-foreground italic">
                      <p>{transcriptionStatus.reason}</p>
                      <p className="mt-1">
                        <Link
                          to="/settings"
                          className="text-primary underline underline-offset-2"
                        >
                          Download models in Settings
                        </Link>{" "}
                        to enable live transcription.
                      </p>
                    </div>
                  )}
                  {segments.length === 0 && transcriptionStatus?.available !== false && (
                    <p className="text-xs text-muted-foreground italic">
                      {isPaused
                        ? "Paused. Resume to keep transcribing."
                        : "Listening. The transcript appears here as people speak."}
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
              </ScrollArea>
              {!following && (
                <Button
                  size="xs"
                  variant="secondary"
                  onClick={jumpToBottom}
                  className="absolute bottom-3 left-1/2 -translate-x-1/2 shadow-md"
                >
                  <ArrowDown /> Jump to live
                </Button>
              )}
            </div>
          )}
        </Collapsible>
      </div>
    </div>
  );
}
