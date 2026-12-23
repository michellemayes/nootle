import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { invoke } from "@tauri-apps/api/core";
import { openUrl } from "@tauri-apps/plugin-opener";
import { CalendarDays, Circle, History, NotebookText, Users, Video, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { MeetingBriefView } from "@/components/MeetingBrief";
import type { RecordingIntent } from "@/pages/RecordingView";
import { relativeWhen } from "@/lib/momentum";
import { formatClockTime } from "@/lib/utils";
import { useMeetings } from "@/hooks/useMeetings";
import { useAllInsights } from "@/hooks/useInsights";
import type {
  CalendarEvent,
  InsightWithActionItem,
  Meeting,
  MeetingBrief,
  UpcomingEvents,
} from "@/types";
import { ProGate } from "@/components/ProGate";
import { usePlan } from "@/hooks/usePlan";

const DISMISS_KEY = "calendarPromptDismissed";
const REFRESH_MS = 5 * 60 * 1000;
/** Coming back to the window refreshes, but not more than once a minute. */
const FOCUS_REFRESH_MS = 60 * 1000;
const SHOWN = 3;

const NO_EVENTS: CalendarEvent[] = [];

const normalizeTitle = (title: string) => title.trim().toLowerCase().replace(/\s+/g, " ");

/** What you need going into a meeting you've had before. */
interface Brief {
  last: Meeting;
  openItems: InsightWithActionItem[];
}

/**
 * Past meetings in the same series as each event (same title, or recorded
 * from that calendar event), newest first, with their open action items.
 */
function useBriefs(events: CalendarEvent[]): Map<string, Brief> {
  // Same cached, event-refreshed lists the library and momentum strip use.
  const { meetings } = useMeetings();
  const { insights: openItems } = useAllInsights("action_item", "open");

  const normalized = useMemo(
    () => meetings.filter((m) => m.status !== "recording").map((m) => ({ m, title: normalizeTitle(m.title) })),
    [meetings],
  );

  return useMemo(() => {
    const briefs = new Map<string, Brief>();
    for (const event of events) {
      const title = normalizeTitle(event.title);
      const series = normalized
        .filter(({ m, title: t }) => m.calendar_event_id === event.id || t === title)
        .map(({ m }) => m);
      if (series.length === 0) continue;
      const ids = new Set(series.map((m) => m.id));
      briefs.set(event.id, {
        last: series[0],
        openItems: openItems.filter((i) => ids.has(i.meeting_id)),
      });
    }
    return briefs;
  }, [events, normalized, openItems]);
}

function BriefLine({ brief }: { brief: Brief }) {
  const navigate = useNavigate();
  const count = brief.openItems.length;
  return (
    <button
      type="button"
      onClick={() => navigate(`/meeting/${brief.last.id}`)}
      className="hidden shrink-0 items-center gap-1 text-xs text-muted-foreground hover:text-foreground @2xl/main:inline-flex"
      title={`Open "${brief.last.title}"${count > 0 ? ` · ${count} open action ${count === 1 ? "item" : "items"}` : ""}`}
    >
      <History className="h-3 w-3" />
      {relativeWhen(brief.last.start_time)}
      {count > 0 && <span className="tabular-nums">· {count} open</span>}
    </button>
  );
}

/** The full pre-meeting brief for an event, opened from the upcoming list. */
function BriefDialog({
  event,
  onClose,
  onRecord,
}: {
  event: CalendarEvent | null;
  onClose: () => void;
  onRecord: (event: CalendarEvent) => void;
}) {
  const navigate = useNavigate();
  const [brief, setBrief] = useState<MeetingBrief | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { pro } = usePlan();

  useEffect(() => {
    setBrief(null);
    setError(null);
    if (!event || !pro) return;
    invoke<MeetingBrief>("get_meeting_brief", { eventId: event.id })
      .then(setBrief)
      .catch((e) => setError(String(e)));
  }, [event, pro]);

  return (
    <Dialog open={event !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="flex max-h-[80vh] flex-col sm:max-w-md">
        <DialogTitle className="sr-only">Brief for {event?.title}</DialogTitle>
        <DialogDescription className="sr-only">
          Who's coming, open action items, last time's decisions and related documents
        </DialogDescription>
        <ProGate feature="brief" className="mt-6">
          {brief ? (
            <MeetingBriefView
              brief={brief}
              onRecord={() => event && onRecord(event)}
              onOpenMeeting={(id) => navigate(`/meeting/${id}`)}
            />
          ) : (
            <p className="py-6 text-center text-sm text-muted-foreground">
              {error ?? "Putting the brief together…"}
            </p>
          )}
        </ProGate>
      </DialogContent>
    </Dialog>
  );
}

function readDismissed(): boolean {
  try {
    return localStorage.getItem(DISMISS_KEY) === "1";
  } catch {
    return false;
  }
}

/**
 * The next few events from the Mac's calendar, each a click away from a
 * recording named after it (and the call link, when there is one).
 */
export function UpcomingMeetings() {
  const navigate = useNavigate();
  const [upcoming, setUpcoming] = useState<UpcomingEvents | null>(null);
  const [dismissed, setDismissed] = useState(readDismissed);
  const [now, setNow] = useState(() => Date.now());
  const [briefFor, setBriefFor] = useState<CalendarEvent | null>(null);
  const events = useMemo(() => upcoming?.events.slice(0, SHOWN) ?? [], [upcoming]);
  const briefs = useBriefs(upcoming?.status === "granted" ? events : NO_EVENTS);

  const load = useCallback(() => {
    invoke<UpcomingEvents>("list_upcoming_events", { hours: 12 })
      .then(setUpcoming)
      .catch(() => setUpcoming(null));
    setNow(Date.now());
  }, []);

  useEffect(() => {
    let last = Date.now();
    const refresh = () => {
      last = Date.now();
      load();
    };
    const onFocus = () => {
      if (Date.now() - last > FOCUS_REFRESH_MS) refresh();
    };
    load();
    const timer = setInterval(refresh, REFRESH_MS);
    window.addEventListener("focus", onFocus);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, [load]);

  if (!upcoming || upcoming.status === "denied") return null;

  if (upcoming.status === "undetermined") {
    if (dismissed) return null;
    return (
      <div className="flex items-center gap-3 rounded-xl border bg-card px-4 py-3 text-sm shadow-xs">
        <CalendarDays className="h-4 w-4 shrink-0 text-muted-foreground" />
        <span className="min-w-0 flex-1 text-muted-foreground">
          See your next meetings here and record them with their real names.
        </span>
        <Button
          size="sm"
          variant="outline"
          onClick={() => invoke("request_calendar_permission").finally(load)}
        >
          Connect calendar
        </Button>
        <button
          onClick={() => {
            setDismissed(true);
            try {
              localStorage.setItem(DISMISS_KEY, "1");
            } catch {
              // Not remembering the dismissal is fine.
            }
          }}
          className="shrink-0 text-muted-foreground hover:text-foreground"
          aria-label="Dismiss"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    );
  }

  if (events.length === 0) return null;

  const record = (event: CalendarEvent) =>
    navigate("/recording", {
      state: { title: event.title, calendarEventId: event.id } satisfies RecordingIntent,
    });

  return (
    <section>
      <BriefDialog event={briefFor} onClose={() => setBriefFor(null)} onRecord={record} />
      <h2 className="sr-only">Up next</h2>
      <div className="divide-y rounded-xl border bg-card shadow-xs">
        {events.map((event) => {
          const live = new Date(event.start).getTime() <= now;
          const brief = briefs.get(event.id);
          return (
            // Actions drop under the title in the narrowest windows.
            <div key={event.id} className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 px-3 py-1.5">
              <span
                className="w-16 shrink-0 whitespace-nowrap text-xs tabular-nums text-muted-foreground"
                title={`${formatClockTime(event.start)} – ${formatClockTime(event.end)}`}
              >
                {live ? (
                  <Badge variant="destructive" size="sm">
                    Now
                  </Badge>
                ) : (
                  formatClockTime(event.start)
                )}
              </span>
              <span className="min-w-24 flex-1 basis-24 truncate text-sm font-medium" title={event.title}>
                {event.title}
              </span>
              {event.attendee_count > 0 && (
                <span
                  className="hidden shrink-0 items-center gap-1 text-xs tabular-nums text-muted-foreground @xl/main:inline-flex"
                  title={event.calendar ?? undefined}
                >
                  <Users className="h-3 w-3" />
                  {event.attendee_count}
                </span>
              )}
              {brief && <BriefLine brief={brief} />}
              <span className="ml-auto flex shrink-0 items-center gap-0.5">
                <Button
                  size="icon-sm"
                  variant="ghost"
                  className="size-7"
                  onClick={() => setBriefFor(event)}
                  title="Brief"
                  aria-label={`Brief for "${event.title}"`}
                >
                  <NotebookText />
                </Button>
                {event.meeting_url && (
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    className="size-7"
                    onClick={() => openUrl(event.meeting_url!)}
                    title={`Join · ${event.meeting_url}`}
                    aria-label={`Join "${event.title}"`}
                  >
                    <Video />
                  </Button>
                )}
                <Button
                  size="xs"
                  variant={live ? "default" : "outline"}
                  className="ml-1"
                  onClick={() => record(event)}
                  title={`Record "${event.title}"`}
                >
                  <Circle /> Record
                </Button>
              </span>
            </div>
          );
        })}
      </div>
    </section>
  );
}
