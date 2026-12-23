import { useState } from "react";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { Markdown } from "@/components/Markdown";
import { toast } from "@/components/Toaster";
import { ANNOTATION_KINDS } from "@/components/Annotations";
import { cn } from "@/lib/utils";
import { clock } from "@/notes/MeetingClock";
import type { MeetingAnnotation } from "@/types";

const HEADING = "mt-2 mb-2 text-[15px] font-semibold text-foreground";
const TIME =
  "shrink-0 rounded-sm pt-px text-[13px] tabular-nums text-[var(--notes-faint)] transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50";
const ROW_ACTION =
  "rounded-sm text-[13px] text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 hover:text-foreground focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50";

/** Your highlights on the transcript, as a short plain list. */
export function TranscriptHighlights({
  highlights,
  onSeek,
  onRemove,
}: {
  highlights: MeetingAnnotation[];
  onSeek: (ms: number) => void;
  onRemove: (id: string) => Promise<void>;
}) {
  if (highlights.length === 0) return null;
  return (
    <section aria-label="Your highlights" className="mb-8">
      <h3 className={HEADING} title="Summaries give these moments extra attention">
        Your highlights
      </h3>
      <ul className="space-y-1.5">
        {highlights.map((a) => (
          <li key={a.id} className="group flex items-baseline gap-3">
            <button type="button" className={TIME} onClick={() => onSeek(a.start_ms)} title="Play from here">
              {clock(a.start_ms)}
            </button>
            <p className="min-w-0 flex-1">{a.body}</p>
            <button
              type="button"
              className={ROW_ACTION}
              onClick={() => onRemove(a.id).catch((err) => toast(`Couldn't remove the highlight: ${err}`))}
            >
              Remove
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Notes agents pinned to the meeting over MCP or the CLI, kept apart from yours. */
export function TranscriptAgentNotes({
  annotations,
  onSeek,
  onResolve,
  onRemove,
}: {
  annotations: MeetingAnnotation[];
  onSeek: (ms: number) => void;
  onResolve: (id: string, resolved: boolean) => Promise<void>;
  onRemove: (id: string) => Promise<void>;
}) {
  const [removing, setRemoving] = useState<MeetingAnnotation | null>(null);
  if (annotations.length === 0) return null;
  return (
    <section aria-label="Agent notes" className="mb-8">
      <h3 className={HEADING} title="Added by agents over MCP or the CLI, not by you">
        Agent notes
      </h3>
      <ul className="space-y-2.5">
        {annotations.map((a) => {
          const kind = ANNOTATION_KINDS[a.kind];
          const resolved = !!a.resolved_at;
          return (
            <li key={a.id} className={cn("group flex items-baseline gap-3", resolved && "opacity-60")}>
              <button type="button" className={TIME} onClick={() => onSeek(a.start_ms)} title="Play from here">
                {clock(a.start_ms)}
              </button>
              <div className="min-w-0 flex-1">
                <div
                  className={cn(
                    "[&_p]:mb-0! [&_p]:text-[15px]! [&_p]:leading-[1.6]! [&_p]:text-foreground!",
                    resolved && "line-through decoration-muted-foreground/50",
                  )}
                >
                  <Markdown content={a.body} />
                </div>
                <p className="text-[13px] text-[var(--notes-faint)]">
                  {kind.label} from {a.author}
                  {resolved && ", resolved"}
                </p>
              </div>
              <span className="flex shrink-0 gap-3">
                <button
                  type="button"
                  className={ROW_ACTION}
                  onClick={() =>
                    onResolve(a.id, !resolved).catch((err) => toast(`Couldn't update the note: ${err}`))
                  }
                >
                  {resolved ? "Reopen" : "Resolve"}
                </button>
                <button type="button" className={ROW_ACTION} onClick={() => setRemoving(a)}>
                  Delete
                </button>
              </span>
            </li>
          );
        })}
      </ul>
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(o) => !o && setRemoving(null)}
        title="Delete agent note?"
        description="It's removed from this meeting for good. The agent that added it can't see it any more either."
        onConfirm={async () => {
          if (removing) await onRemove(removing.id);
        }}
      />
    </section>
  );
}
