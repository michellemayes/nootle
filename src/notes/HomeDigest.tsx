import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { invoke } from "@tauri-apps/api/core";
import { ActionItemCheckbox } from "@/components/ActionItemCheckbox";
import { localIsoDate } from "@/components/DueDate";
import { toast } from "@/components/Toaster";
import { YearInReview } from "@/components/YearInReview";
import { useBooleanSetting } from "@/hooks/useBooleanSetting";
import { useAllInsights } from "@/hooks/useInsights";
import { openUpgrade, usePlan } from "@/hooks/usePlan";
import { DAILY_DIGEST_SETTING } from "@/lib/digest";
import { addDays, computeMomentum, formatMinutes, startOfDay } from "@/lib/momentum";
import { cn, formatClockTime, plural } from "@/lib/utils";
import type { BriefItem, DailyDigest, Meeting } from "@/types";

type Day = "today" | "yesterday";

const QUIET = "underline-offset-4 transition-colors hover:text-foreground hover:underline";
const recaps = new Map<string, string>();

/** Streak, this week and open items as one faint line, plus the year in review through the holidays. */
export function HomeStats({ meetings }: { meetings: Meeting[] }) {
  const m = useMemo(() => computeMomentum(meetings), [meetings]);
  const actions = useAllInsights("action_item", "open");
  const open = actions.loading || actions.error ? null : actions.insights.length;
  if (m.total === 0) return null;

  const streak =
    m.today === 0 && m.streak > 0
      ? `Record today to keep your ${m.streak}-day streak`
      : m.streak > 0
        ? `${m.streak}-day streak`
        : null;
  const week = `${plural(m.thisWeek, "meeting")} this week${m.minutesThisWeek > 0 ? `, ${formatMinutes(m.minutesThisWeek)}` : ""}`;

  return (
    <p className="mt-1 text-center text-[13px] text-[var(--notes-faint)]">
      {[streak, week].filter(Boolean).join(" · ")}
      {open !== null && open > 0 && (
        <>
          {" · "}
          <Link to="/insights" className={QUIET}>
            {plural(open, "open item")}
          </Link>
        </>
      )}
      <YearInReview
        meetings={meetings}
        renderTrigger={(show, year) => (
          <>
            {" · "}
            <button type="button" onClick={show} className={QUIET}>
              Your {year} in meetings
            </button>
          </>
        )}
      />
    </p>
  );
}

function Recap({ date, cacheKey }: { date: string; cacheKey: string }) {
  const key = `${date}:${cacheKey}`;
  const [text, setText] = useState<string | null | undefined>(() => recaps.get(key));
  useEffect(() => {
    const cached = recaps.get(key);
    setText(cached);
    if (cached !== undefined) return;
    let current = true;
    invoke<string | null>("synthesize_daily_digest", { date })
      .then((t) => {
        if (t) recaps.set(key, t);
        if (current) setText(t);
      })
      .catch(() => current && setText(null));
    return () => {
      current = false;
    };
  }, [date, key]);
  if (text === null) return null;
  return (
    <p className={cn("text-[16px] leading-[1.6]", text === undefined && "animate-pulse text-muted-foreground")}>
      {text ?? "Reading the day back…"}
    </p>
  );
}

function Due({ date, done }: { date: string; done: boolean }) {
  const label = new Date(`${date}T00:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric" });
  const overdue = !done && date < localIsoDate(new Date());
  return <span className={overdue ? "text-destructive" : undefined}>{overdue ? `Overdue since ${label}` : `Due ${label}`}</span>;
}

function Items({
  items,
  done,
  onToggle,
  showMeeting,
}: {
  items: BriefItem[];
  done: Set<string>;
  onToggle: (item: BriefItem) => void;
  showMeeting?: boolean;
}) {
  return (
    <ul className="space-y-2">
      {items.map((item) => {
        const isDone = done.has(item.id);
        return (
          <li key={item.id} className="flex items-start gap-2.5">
            <ActionItemCheckbox done={isDone} onToggle={() => onToggle(item)} label={item.content} className="mt-[3px]" />
            <span className="min-w-0 flex-1">
              <span className={cn("block", isDone && "text-muted-foreground line-through")}>{item.content}</span>
              {(item.assignee || item.due_date || (showMeeting && item.meeting_title)) && (
                <span className="flex flex-wrap items-center gap-x-2 text-[13px] text-muted-foreground">
                  {item.assignee && <span>{item.assignee}</span>}
                  {item.due_date && <Due date={item.due_date} done={isDone} />}
                  {showMeeting && item.meeting_title && (
                    <Link to={`/meeting/${item.meeting_id}`} className={cn("truncate", QUIET)}>
                      {item.meeting_title}
                    </Link>
                  )}
                </span>
              )}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

function Heading({ children }: { children: React.ReactNode }) {
  return <h3 className="mt-8 mb-2.5 text-[15px] font-semibold">{children}</h3>;
}

/** The day read back as a short document: recap, meetings and what they decided, new and due action items. */
export function HomeDigest({ meetings }: { meetings: Meeting[] }) {
  const [enabled, setEnabled, loaded] = useBooleanSetting(DAILY_DIGEST_SETTING, true);
  const on = loaded && enabled;
  const { pro } = usePlan();
  const [day, setDay] = useState<Day>(() => {
    const today = startOfDay(new Date()).getTime();
    return meetings.some((m) => m.status !== "recording" && new Date(m.start_time).getTime() >= today)
      ? "today"
      : "yesterday";
  });
  const [digest, setDigest] = useState<DailyDigest | null>(null);
  const [done, setDone] = useState<Set<string>>(new Set());
  const date = localIsoDate(addDays(new Date(), day === "today" ? 0 : -1));

  useEffect(() => {
    if (!on) return;
    let current = true;
    invoke<DailyDigest>("get_daily_digest", { date })
      .then((d) => {
        if (!current) return;
        setDigest(d);
        setDone(new Set());
      })
      .catch(() => current && setDigest(null));
    return () => {
      current = false;
    };
  }, [on, date, meetings]);

  const toggle = (item: BriefItem) => {
    const wasDone = done.has(item.id);
    const flip = (prev: Set<string>) => {
      const next = new Set(prev);
      if (wasDone) next.delete(item.id);
      else next.add(item.id);
      return next;
    };
    setDone(flip);
    invoke("update_action_item_status", { id: item.id, status: wasDone ? "open" : "done" }).catch((err) => {
      setDone(flip);
      toast(`Couldn't update: ${err}`);
    });
  };

  const hide = () => {
    setEnabled(false);
    toast("Daily digest hidden. Turn it back on in Settings.", {
      action: { label: "Undo", onClick: () => setEnabled(true) },
    });
  };

  if (!on || !digest || meetings.length === 0) return null;

  return (
    <section aria-label="Daily digest" className="mt-12">
      <div role="tablist" aria-label="Day" className="mb-4 flex items-baseline gap-4">
        {(["today", "yesterday"] as const).map((d) => (
          <button
            key={d}
            type="button"
            role="tab"
            aria-selected={day === d}
            onClick={() => setDay(d)}
            className={cn(
              "text-[22px] font-semibold tracking-[-0.01em] transition-colors",
              day === d ? "text-foreground" : "text-[var(--notes-faint)] hover:text-muted-foreground",
            )}
          >
            {d === "today" ? "Today" : "Yesterday"}
          </button>
        ))}
      </div>

      {digest.meetings.length > 0 &&
        (pro ? (
          <Recap date={date} cacheKey={JSON.stringify(digest)} />
        ) : (
          <p className="text-muted-foreground">
            A written recap of the day comes with Pro.{" "}
            <button type="button" onClick={() => openUpgrade("digest")} className={cn("text-foreground", QUIET)}>
              Upgrade
            </button>
          </p>
        ))}

      {digest.meetings.length === 0 ? (
        <p className="text-muted-foreground">
          {day === "today" ? "Nothing recorded yet today." : "Nothing recorded yesterday."}
        </p>
      ) : (
        <>
          <Heading>Meetings</Heading>
          <ul className="space-y-4">
            {digest.meetings.map((m) => (
              <li key={m.id} className="min-w-0">
                <Link to={`/meeting/${m.id}`} className="flex min-w-0 items-baseline gap-2 underline-offset-4 hover:underline">
                  <span className="truncate font-medium">{m.title}</span>
                  <span className="shrink-0 text-[13px] text-[var(--notes-faint)] tabular-nums">
                    {formatClockTime(m.start_time)}
                    {m.minutes > 0 && ` · ${formatMinutes(m.minutes)}`}
                  </span>
                </Link>
                {m.decisions.length > 0 ? (
                  <ul className="mt-1 list-disc space-y-0.5 pl-5 text-foreground/85">
                    {m.decisions.map((d) => (
                      <li key={d}>{d}</li>
                    ))}
                  </ul>
                ) : (
                  m.summary && <p className="mt-0.5 line-clamp-2 text-foreground/85">{m.summary}</p>
                )}
              </li>
            ))}
          </ul>
        </>
      )}

      {digest.new_items.length > 0 && (
        <>
          <Heading>New action items</Heading>
          <Items items={digest.new_items} done={done} onToggle={toggle} />
        </>
      )}
      {digest.due_items.length > 0 && (
        <>
          <Heading>Due</Heading>
          <Items items={digest.due_items} done={done} onToggle={toggle} showMeeting />
        </>
      )}

      <button type="button" onClick={hide} className={cn("mt-10 text-[13px] text-[var(--notes-faint)]", QUIET)}>
        Hide the daily digest
      </button>
    </section>
  );
}
