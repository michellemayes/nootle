import type { ReactNode } from "react";
import { Pause, Play, X } from "lucide-react";
import { AudioPlayerControls } from "@/components/AudioPlayerControls";
import { cn } from "@/lib/utils";

const ICON =
  "inline-flex size-8 shrink-0 items-center justify-center rounded-md text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50";

/** The recording, as one slim row: play, skip, scrub, speed. Shown once you start listening. */
export function MeetingPlayer({
  audio,
  playing,
  onToggle,
  onClose,
  showBar,
  fallbackSeconds,
  markers,
  className,
}: {
  audio: HTMLAudioElement | null;
  playing: boolean;
  onToggle: () => void;
  onClose?: () => void;
  showBar: boolean;
  fallbackSeconds: number;
  markers?: (duration: number) => ReactNode;
  className?: string;
}) {
  return (
    <div
      role="group"
      aria-label="Recording"
      className={cn(
        "mx-auto flex w-full max-w-[564px] items-center gap-1 rounded-[10px] py-1 [&_[role=slider]_.bg-primary]:bg-foreground/70",
        className,
      )}
    >
      <button
        type="button"
        onClick={onToggle}
        aria-label={playing ? "Pause" : "Play"}
        title={playing ? "Pause (Space)" : "Play (Space)"}
        className={ICON}
      >
        {playing ? <Pause className="size-4" /> : <Play className="size-4" />}
      </button>
      <AudioPlayerControls
        audio={audio}
        showBar={showBar}
        disabled={false}
        markers={markers}
        fallbackDuration={fallbackSeconds}
      />
      {onClose && (
        <button type="button" onClick={onClose} aria-label="Close player" title="Close" className={cn(ICON, "text-muted-foreground")}>
          <X className="size-4" />
        </button>
      )}
    </div>
  );
}
