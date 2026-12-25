import { Link, useNavigate } from "react-router-dom";
import { useUpcomingEvents } from "@/notes/ListUpcoming";
import { useRecordingInProgress } from "@/notes/RecordingStatus";
import { formatClockTime } from "@/lib/utils";
import type { RecordingIntent } from "@/pages/RecordingView";
import type { CalendarEvent } from "@/types";

function when(event: CalendarEvent, now: number) {
  const start = new Date(event.start).getTime();
  const end = new Date(event.end).getTime();
  if (start <= now && now < end) return "Now";
  return formatClockTime(event.start);
}

/** Home's inspector: the next meetings on the calendar, each one click from recording or its brief. */
export function HomeInspector() {
  const upcoming = useUpcomingEvents();
  const recording = useRecordingInProgress();
  const navigate = useNavigate();
  const events = upcoming?.status === "granted" ? upcoming.events.slice(0, 4) : [];
  if (events.length === 0) return null;
  const now = Date.now();

  return (
    <aside aria-label="Up next" className="hidden w-[320px] max-w-[40%] @4xl/main:flex shrink-0 flex-col border-l border-border/70 bg-[var(--notes-ask)]">
      <h2 className="px-5 pt-1 pb-3 text-[13px] font-semibold text-muted-foreground">Up next</h2>
      <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto px-4 pb-6">
        {events.map((event) => (
          <div key={event.id} className="rounded-xl bg-background p-3.5 shadow-[0_0_0_1px_rgb(0_0_0/0.05)] dark:shadow-[0_0_0_1px_rgb(255_255_255/0.06)]">
            <Link to={`/upcoming/${encodeURIComponent(event.id)}`} className="block rounded-sm font-medium hover:underline focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none">
              {event.title || "Untitled event"}
            </Link>
            <p className="mt-0.5 text-[13px] text-muted-foreground tabular-nums">
              {when(event, now)}
              {event.attendee_count > 0 && ` · ${`${event.attendee_count} ${event.attendee_count === 1 ? "person" : "people"}`}`}
            </p>
            {!recording && (
              <button
                type="button"
                onClick={() =>
                  navigate("/recording", { state: { title: event.title, calendarEventId: event.id } satisfies RecordingIntent })
                }
                className="mt-2.5 inline-flex h-7 items-center gap-[7px] rounded-lg bg-[var(--notes-button)] px-2.5 text-[14px] font-medium shadow-[0_0_0_1px_rgb(0_0_0/0.08)] hover:brightness-[0.98] focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none dark:shadow-[0_0_0_1px_rgb(255_255_255/0.08)]"
              >
                <span className="size-2 rounded-full bg-destructive" />
                Record
              </button>
            )}
          </div>
        ))}
      </div>
    </aside>
  );
}
