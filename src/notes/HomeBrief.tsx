import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { invoke } from "@tauri-apps/api/core";
import { openUrl } from "@tauri-apps/plugin-opener";
import { ProGate } from "@/components/ProGate";
import { usePlan } from "@/hooks/usePlan";
import { useMeetings } from "@/hooks/useMeetings";
import { useAllInsights } from "@/hooks/useInsights";
import { headsUpMailto } from "@/lib/headsUp";
import { relativeWhen } from "@/lib/momentum";
import { formatClockTime, plural } from "@/lib/utils";

const dueLabel = (date: string) =>
  new Date(`${date}T00:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric" });
import { useRecordingInProgress } from "@/notes/RecordingStatus";
import { connectCalendar, useUpcomingEvents } from "@/notes/ListUpcoming";
import type { RecordingIntent } from "@/pages/RecordingView";
import type { CalendarEvent, MeetingBrief } from "@/types";

const PAGE = "mx-auto w-full max-w-[660px] px-6 pt-4 pb-16 @lg/main:px-12";
const QUIET =
  "rounded-md text-[15px] text-muted-foreground underline-offset-4 transition-colors hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none";

const normalize = (t: string) => t.trim().toLowerCase().replace(/\s+/g, " ");

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-9">
      <h2 className="mb-3 text-[17px] font-semibold tracking-[-0.005em]">{title}</h2>
      {children}
    </section>
  );
}

/** The last meeting in this event's series, worked out locally so it shows without Pro too. */
function useLastTime(event: CalendarEvent | undefined) {
  const { meetings } = useMeetings();
  const { insights } = useAllInsights("action_item", "open");
  return useMemo(() => {
    if (!event) return null;
    const title = normalize(event.title);
    const series = meetings.filter(
      (m) => m.status !== "recording" && (m.calendar_event_id === event.id || normalize(m.title) === title),
    );
    if (series.length === 0) return null;
    const ids = new Set(series.map((m) => m.id));
    return { last: series[0], open: insights.filter((i) => ids.has(i.meeting_id)).length };
  }, [event, meetings, insights]);
}

function WhatToCover({ brief }: { brief: MeetingBrief }) {
  const [text, setText] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    let current = true;
    invoke<string | null>("synthesize_meeting_brief", { brief })
      .then((t) => current && setText(t))
      .catch(() => current && setText(null));
    return () => {
      current = false;
    };
  }, [brief]);
  if (text === null) return null;
  return (
    <Section title="What to cover">
      <p className={text === undefined ? "animate-pulse text-muted-foreground" : "leading-[1.6]"}>
        {text ?? "Thinking it over…"}
      </p>
    </Section>
  );
}

function BriefBody({ brief }: { brief: MeetingBrief }) {
  const { attendees, open_items, last_meeting, documents } = brief;
  const empty = attendees.length === 0 && open_items.length === 0 && !last_meeting && documents.length === 0;
  return (
    <>
      <WhatToCover brief={brief} />
      {attendees.length > 0 && (
        <Section title="Who's coming">
          <ul className="space-y-1.5">
            {attendees.map((a) => (
              <li key={a.name} className="flex items-baseline justify-between gap-4">
                <span className="truncate">{a.name}</span>
                <span className="shrink-0 text-[13px] text-[var(--notes-faint)]">
                  {a.last_met ? `Last met ${relativeWhen(a.last_met)} · ${plural(a.meeting_count, "meeting")}` : "New to Nootle"}
                </span>
              </li>
            ))}
          </ul>
        </Section>
      )}
      {open_items.length > 0 && (
        <Section title="Still open">
          <ul className="list-disc space-y-1.5 pl-5">
            {open_items.map((item) => (
              <li key={item.id}>
                {item.content}
                {(item.assignee || item.due_date) && (
                  <span className="text-muted-foreground">
                    {" "}
                    · {[item.assignee, item.due_date && `due ${dueLabel(item.due_date)}`].filter(Boolean).join(", ")}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </Section>
      )}
      {last_meeting && (
        <Section title="Last time">
          {last_meeting.decisions.length > 0 ? (
            <ul className="list-disc space-y-1.5 pl-5">
              {last_meeting.decisions.map((d) => (
                <li key={d}>{d}</li>
              ))}
            </ul>
          ) : (
            last_meeting.summary && <p className="leading-[1.6]">{last_meeting.summary}</p>
          )}
          <Link to={`/meeting/${last_meeting.id}`} className={`mt-2 inline-block ${QUIET}`}>
            Open the notes from {relativeWhen(last_meeting.start_time)}
          </Link>
        </Section>
      )}
      {documents.length > 0 && (
        <Section title="Related documents">
          <ul className="space-y-3">
            {documents.map((doc) => (
              <li key={doc.document_id}>
                <button
                  type="button"
                  onClick={() => invoke("open_knowledge_document", { id: doc.document_id }).catch(() => {})}
                  className="block w-full text-left underline-offset-4 hover:underline"
                >
                  <span className="block truncate font-medium">
                    {doc.title}
                    {doc.locator && <span className="font-normal text-muted-foreground"> · {doc.locator}</span>}
                  </span>
                  <span className="line-clamp-2 text-muted-foreground">{doc.snippet}</span>
                </button>
              </li>
            ))}
          </ul>
        </Section>
      )}
      {empty && (
        <p className="mt-9 text-muted-foreground">
          Nothing on file for this meeting yet. Record it and next time's brief will have notes to go on.
        </p>
      )}
    </>
  );
}

/** An upcoming calendar meeting as a document: when, Record and Join, then the brief. */
export function HomeBrief() {
  const { id = "" } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const upcoming = useUpcomingEvents();
  const event = upcoming?.events.find((e) => e.id === id);
  const { pro } = usePlan();
  const recording = useRecordingInProgress();
  const lastTime = useLastTime(event);
  const [brief, setBrief] = useState<MeetingBrief | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setBrief(null);
    setError(null);
    if (!id || !pro) return;
    invoke<MeetingBrief>("get_meeting_brief", { eventId: id })
      .then(setBrief)
      .catch((e) => setError(String(e)));
  }, [id, pro]);

  if (!upcoming) return null;
  if (upcoming.status === "undetermined") {
    return (
      <div className={PAGE}>
        <p className="text-muted-foreground">Connect your calendar to see your next meetings.</p>
        <button type="button" onClick={() => connectCalendar()} className={`mt-3 ${QUIET}`}>
          Connect calendar
        </button>
      </div>
    );
  }
  if (!event) {
    return (
      <div className={PAGE}>
        <p className="text-muted-foreground">This meeting isn't on your calendar any more.</p>
        <Link to="/" className={`mt-3 inline-block ${QUIET}`}>
          Back to meetings
        </Link>
      </div>
    );
  }

  const record = () =>
    navigate("/recording", { state: { title: event.title, calendarEventId: event.id } satisfies RecordingIntent });
  const sendHeadsUp = () =>
    invoke<{ message: string }>("get_consent_reminder")
      .then(({ message }) => {
        const url = headsUpMailto(event, message);
        if (url) return openUrl(url);
      })
      .catch(() => {});

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <article className={PAGE}>
        <p className="mb-2 text-[13px] text-[var(--notes-faint)] tabular-nums">
          Today, {formatClockTime(event.start)} – {formatClockTime(event.end)}
          {event.calendar && ` · ${event.calendar}`}
        </p>
        <h1 className="mb-5 text-[24px] leading-[1.25] font-[650] tracking-[-0.015em] break-words @lg/main:text-[28px]">
          {event.title}
        </h1>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          <button
            type="button"
            onClick={record}
            disabled={recording}
            title={recording ? "A recording is already running" : `Record "${event.title}"`}
            className="inline-flex h-8 items-center gap-[7px] rounded-lg bg-[var(--notes-button)] px-3 text-[15px] font-medium shadow-[0_0_0_1px_rgb(0_0_0/0.08)] transition-colors hover:brightness-[0.98] focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none disabled:opacity-50 dark:shadow-[0_0_0_1px_rgb(255_255_255/0.08)]"
          >
            <span className="size-2 rounded-full bg-destructive" />
            Record
          </button>
          {event.meeting_url && (
            <button type="button" onClick={() => openUrl(event.meeting_url!)} title={event.meeting_url} className={QUIET}>
              Join call
            </button>
          )}
          {(event.attendee_emails?.length ?? 0) > 0 && (
            <button type="button" onClick={sendHeadsUp} title="Email everyone invited that you'll record" className={QUIET}>
              Send a heads-up
            </button>
          )}
        </div>

        {lastTime && !brief && (
          <p className="mt-7 text-muted-foreground">
            Last time{" "}
            <Link to={`/meeting/${lastTime.last.id}`} className="text-foreground underline-offset-4 hover:underline">
              {relativeWhen(lastTime.last.start_time)}
            </Link>
            {lastTime.open > 0 && `, with ${plural(lastTime.open, "open item")}`}.
          </p>
        )}

        {event.notes && !brief && (
          <Section title="Agenda">
            <p className="whitespace-pre-line leading-[1.6]">{event.notes}</p>
          </Section>
        )}

        <ProGate feature="brief" className="mt-9">
          {brief ? (
            <BriefBody brief={brief} />
          ) : (
            <p className="mt-9 text-muted-foreground">{error ?? "Putting the brief together…"}</p>
          )}
        </ProGate>
      </article>
    </div>
  );
}
