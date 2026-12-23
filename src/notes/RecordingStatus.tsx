import { useEffect, useSyncExternalStore } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useIsRecording, useRecording } from "@/hooks/useRecording";
import { cn, formatDuration } from "@/lib/utils";
import { RecordingLevel } from "@/notes/RecordingLevel";

export interface LiveRecording {
  elapsed: number;
  paused: boolean;
  stopping: boolean;
  stop: () => void;
}

let live: LiveRecording | null = null;
const listeners = new Set<() => void>();

/** The open recording view shares its clock and its Stop (which saves notes first) with the list pane. */
export function publishLiveRecording(next: LiveRecording | null) {
  live = next;
  listeners.forEach((l) => l());
}

function subscribe(onChange: () => void) {
  listeners.add(onChange);
  return () => listeners.delete(onChange);
}

export function useLiveRecording() {
  return useSyncExternalStore(subscribe, () => live);
}

/** Whether RecordingStatus has something to show, so the list pane can put it in place of Search and Record. */
export function useRecordingInProgress() {
  const published = useLiveRecording();
  const recording = useIsRecording();
  return !!published || recording;
}

/** "● Recording 14:26" and Stop, for the list pane's top row while a recording runs. */
export function RecordingStatus() {
  const published = useLiveRecording();
  const recording = useIsRecording();
  if (published) return <StatusRow {...published} />;
  if (recording) return <BackgroundRecording />;
  return null;
}

/** A recording that runs while its view is closed: the clock comes from the backend, and Stop opens the meeting. */
function BackgroundRecording() {
  const navigate = useNavigate();
  const { isRecording, isPaused, elapsed, resumeRecording, stopRecording } = useRecording();
  useEffect(() => {
    resumeRecording().catch(() => {});
  }, [resumeRecording]);
  if (!isRecording) return null;
  const stop = () => {
    stopRecording()
      .then((meeting) => navigate(`/meeting/${meeting.id}`, { state: { justRecorded: true } }))
      .catch(() => navigate("/"));
  };
  return <StatusRow elapsed={elapsed} paused={isPaused} stopping={false} stop={stop} />;
}

export function StatusRow({
  elapsed,
  paused,
  stopping,
  stop,
  compact,
  className,
}: LiveRecording & { compact?: boolean; className?: string }) {
  return (
    <div className={cn("flex min-w-0 flex-1 items-center gap-2", className)}>
      <Link
        to="/recording"
        title={paused ? "Paused. Open the recording" : "Open the recording"}
        className={cn(
          "flex min-w-0 flex-1 items-center gap-[7px] pl-1 font-medium whitespace-nowrap tabular-nums",
          paused ? "text-muted-foreground" : "text-destructive",
        )}
      >
        <span className={cn("size-2 shrink-0 rounded-full", paused ? "bg-muted-foreground" : "bg-destructive")} />
        <span className="truncate">
          <span className={cn(compact && !paused && "sr-only")}>{paused ? "Paused" : "Recording"} </span>
          {formatDuration(elapsed)}
        </span>
        {!paused && <RecordingLevel paused={paused || stopping} />}
      </Link>
      <button
        type="button"
        onClick={stop}
        disabled={stopping}
        title="Stop and save (⌘↵)"
        className="h-8 shrink-0 rounded-lg bg-(--notes-button) px-3 font-medium shadow-[0_0_0_1px_rgb(0_0_0/0.06)] transition-colors hover:bg-accent disabled:opacity-60 dark:shadow-[0_0_0_1px_rgb(255_255_255/0.08)]"
      >
        {stopping ? "Stopping…" : "Stop"}
      </button>
    </div>
  );
}
