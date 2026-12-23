import { useEffect, useState, useSyncExternalStore } from "react";
import { Link } from "react-router-dom";
import { invoke } from "@tauri-apps/api/core";
import { X } from "lucide-react";
import { cn, formatClockTime } from "@/lib/utils";
import type { CalendarEvent, UpcomingEvents } from "@/types";

const DISMISS_KEY = "calendarPromptDismissed";
const REFRESH_MS = 5 * 60 * 1000;
const FOCUS_REFRESH_MS = 60 * 1000;
export const UPCOMING_SHOWN = 3;

let upcoming: UpcomingEvents | null = null;
let lastLoad = 0;
let subscribers = 0;
let timer: ReturnType<typeof setInterval> | undefined;
const listeners = new Set<() => void>();

function publish(next: UpcomingEvents | null) {
  upcoming = next;
  listeners.forEach((l) => l());
}

export function loadUpcoming() {
  lastLoad = Date.now();
  return invoke<UpcomingEvents>("list_upcoming_events", { hours: 12 })
    .then(publish)
    .catch(() => publish(null));
}

const onFocus = () => {
  if (Date.now() - lastLoad > FOCUS_REFRESH_MS) loadUpcoming();
};

function subscribe(onChange: () => void) {
  listeners.add(onChange);
  if (subscribers++ === 0) {
    loadUpcoming();
    timer = setInterval(loadUpcoming, REFRESH_MS);
    window.addEventListener("focus", onFocus);
  }
  return () => {
    listeners.delete(onChange);
    if (--subscribers === 0) {
      clearInterval(timer);
      window.removeEventListener("focus", onFocus);
    }
  };
}

/** The next calendar events, shared by the list pane and the brief, refreshed every few minutes. */
export function useUpcomingEvents() {
  return useSyncExternalStore(subscribe, () => upcoming);
}

export function connectCalendar() {
  return invoke("request_calendar_permission").finally(loadUpcoming);
}

function readDismissed() {
  try {
    return localStorage.getItem(DISMISS_KEY) === "1";
  } catch {
    return false;
  }
}

export function useCalendarPrompt() {
  const [dismissed, setDismissed] = useState(readDismissed);
  const dismiss = () => {
    setDismissed(true);
    try {
      localStorage.setItem(DISMISS_KEY, "1");
    } catch {}
  };
  return { dismissed, dismiss };
}

function useNow() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);
  return now;
}

const ROW =
  "flex items-baseline gap-3 rounded-lg px-3 py-[7px] text-[15px] focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none";

/** "Upcoming" at the top of the list: the next few calendar events, or a quiet offer to connect the calendar. */
export function ListUpcoming({ selectedId }: { selectedId?: string }) {
  const data = useUpcomingEvents();
  const { dismissed, dismiss } = useCalendarPrompt();
  const now = useNow();

  if (!data || data.status === "denied") return null;

  if (data.status === "undetermined") {
    if (dismissed) return null;
    return (
      <section aria-label="Upcoming">
        <h2 className="mx-3 mt-[18px] mb-1 text-[13px] font-semibold text-muted-foreground">Upcoming</h2>
        <div className="group flex items-center rounded-lg hover:bg-black/[0.035] dark:hover:bg-white/[0.04]">
          <button
            type="button"
            onClick={() => connectCalendar()}
            title="See your next meetings here and record them with their real names"
            className={cn(ROW, "min-w-0 flex-1 text-left text-muted-foreground hover:text-foreground")}
          >
            Connect calendar…
          </button>
          <button
            type="button"
            onClick={dismiss}
            aria-label="Dismiss"
            title="Not now"
            className="mr-2 grid size-6 place-items-center rounded-md text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 hover:text-foreground focus-visible:opacity-100"
          >
            <X className="size-3.5" />
          </button>
        </div>
      </section>
    );
  }

  const events = data.events.slice(0, UPCOMING_SHOWN);
  if (events.length === 0) return null;

  return (
    <section aria-label="Upcoming">
      <h2 className="mx-3 mt-[18px] mb-1 text-[13px] font-semibold text-muted-foreground">Upcoming</h2>
      {events.map((event) => (
        <UpcomingRow key={event.id} event={event} now={now} selected={event.id === selectedId} />
      ))}
    </section>
  );
}

function UpcomingRow({ event, now, selected }: { event: CalendarEvent; now: number; selected: boolean }) {
  const live = new Date(event.start).getTime() <= now;
  return (
    <Link
      to={`/upcoming/${encodeURIComponent(event.id)}`}
      aria-current={selected ? "page" : undefined}
      title={`${event.title} · ${formatClockTime(event.start)} – ${formatClockTime(event.end)}`}
      className={cn(
        ROW,
        selected ? "bg-[var(--notes-selected)]" : "hover:bg-black/[0.035] dark:hover:bg-white/[0.04]",
      )}
    >
      <span className="min-w-0 flex-1 truncate">{event.title}</span>
      <span
        className={cn(
          "shrink-0 text-[13px] tabular-nums",
          live ? "font-medium text-foreground" : selected ? "text-muted-foreground" : "text-[var(--notes-faint)]",
        )}
      >
        {live ? "Now" : formatClockTime(event.start)}
      </span>
    </Link>
  );
}
