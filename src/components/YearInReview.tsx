import { useEffect, useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import { ArrowLeft, CalendarCheck, CalendarDays, CalendarRange, CheckCheck, Clock, Lightbulb, Share2, Timer, Users } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Progress } from "@/components/ui/progress";
import { LoadingState } from "@/components/LoadingState";
import { Button } from "@/components/ui/button";
import { YearShareCard } from "@/components/YearShareCard";
import { formatMinutes } from "@/lib/momentum";
import { cn } from "@/lib/utils";
import type { Meeting, YearInReview as Review } from "@/types";
import { SectionHeading } from "@/components/SectionHeading";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTH_NAMES = new Intl.DateTimeFormat("en-US", { month: "long" });

/** The year to look back on: this one in December, last year until Jan 15. */
export function reviewYear(now = new Date()): number | null {
  if (now.getMonth() === 11) return now.getFullYear();
  if (now.getMonth() === 0 && now.getDate() <= 15) return now.getFullYear() - 1;
  return null;
}

function hours(minutes: number): string {
  return minutes < 60 ? formatMinutes(minutes) : `${Math.round(minutes / 60)}h`;
}

function Stat({ icon: Icon, value, label, delay }: { icon: LucideIcon; value: string | number; label: string; delay: number }) {
  const text = typeof value === "string" && !/^\d/.test(value);
  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3, delay }}
      className="min-w-0 rounded-xl border bg-card px-3 py-3"
    >
      <Icon className="mb-2 h-4 w-4 text-muted-foreground" />
      <div className={cn("truncate font-semibold leading-none tabular-nums", text ? "py-0.5 text-lg" : "text-2xl")} title={text ? value : undefined}>
        {value}
      </div>
      <div className="mt-1 truncate text-xs text-muted-foreground">{label}</div>
    </motion.div>
  );
}

function MonthBars({ months }: { months: number[] }) {
  const max = Math.max(...months, 1);
  const busiest = months.indexOf(max);
  return (
    <div className="space-y-2">
      <div className="flex items-baseline justify-between gap-2">
        <SectionHeading>By month</SectionHeading>
        <span className="truncate text-xs text-muted-foreground">
          Busiest: {MONTH_NAMES.format(new Date(2000, busiest, 1))} · {max} {max === 1 ? "meeting" : "meetings"}
        </span>
      </div>
      <div className="flex h-24 items-end gap-1.5" role="img" aria-label="Meetings by month">
        {months.map((n, i) => (
          <div key={MONTHS[i]} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1" title={`${MONTHS[i]}: ${n}`}>
            <motion.div
              initial={{ height: 0 }}
              animate={{ height: `${(n / max) * 100}%` }}
              transition={{ duration: 0.5, delay: 0.15 + i * 0.03, ease: "easeOut" }}
              className={cn("w-full rounded-t-sm", i === busiest ? "bg-primary" : "bg-primary/30", n === 0 && "min-h-px bg-muted")}
            />
          </div>
        ))}
      </div>
      <div className="flex gap-1.5">
        {MONTHS.map((m) => (
          <span key={m} className="min-w-0 flex-1 text-center text-[10px] text-muted-foreground">
            {m[0]}
          </span>
        ))}
      </div>
    </div>
  );
}

function Ranked({ title, rows }: { title: string; rows: { name: string; meetings: number; color?: string }[] }) {
  const max = rows[0]?.meetings ?? 1;
  return (
    <div className="min-w-0 space-y-2">
      <SectionHeading>{title}</SectionHeading>
      <ol className="space-y-1.5">
        {rows.map((r) => (
          <li key={r.name} className="relative flex items-center gap-2 overflow-hidden rounded-md px-2 py-1 text-sm">
            <span className="absolute inset-y-0 left-0 rounded-md bg-primary/10" style={{ width: `${(r.meetings / max) * 100}%` }} />
            {r.color && <span className="relative h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: r.color }} />}
            <span className="relative min-w-0 flex-1 truncate">{r.name}</span>
            <span className="relative shrink-0 tabular-nums text-muted-foreground">{r.meetings}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

function Topics({ topics }: { topics: Review["topics"] }) {
  const max = topics[0]?.meetings ?? 1;
  return (
    <div className="space-y-2">
      <h3 className="text-sm font-medium">Topics</h3>
      <ul className="flex flex-wrap gap-1.5">
        {topics.map((t, i) => (
          <motion.li
            key={t.name}
            initial={{ opacity: 0, scale: 0.9 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.2, delay: 0.15 + i * 0.04 }}
            className="inline-flex max-w-full items-center gap-1.5 rounded-md border px-3 py-1 text-sm"
            style={{ backgroundColor: `color-mix(in oklch, var(--primary) ${Math.round(6 + 16 * (t.meetings / max))}%, transparent)` }}
          >
            <span className="truncate">{t.name}</span>
            <span className="shrink-0 tabular-nums text-xs text-muted-foreground">{t.meetings}</span>
          </motion.li>
        ))}
      </ul>
    </div>
  );
}

function FollowThrough({ rows }: { rows: Review["follow_through"] }) {
  return (
    <div className="space-y-2">
      <SectionHeading>Commitments kept</SectionHeading>
      <ol className="space-y-2.5">
        {rows.map((r, i) => {
          const percent = r.made ? Math.round((r.kept / r.made) * 100) : 0;
          return (
            <motion.li
              key={r.name}
              initial={{ opacity: 0, x: -6 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.25, delay: 0.2 + i * 0.05 }}
              className="grid grid-cols-[minmax(0,8rem)_1fr_auto] items-center gap-3 text-sm"
            >
              <span className={cn("truncate", r.name === "You" && "font-medium")}>{r.name}</span>
              <Progress percent={percent} className="h-1.5" />
              <span className="tabular-nums text-muted-foreground">
                <span className="font-medium text-foreground">{r.kept}</span> of {r.made}
              </span>
            </motion.li>
          );
        })}
      </ol>
    </div>
  );
}

function ReviewBody({ review, onOpenMeeting }: { review: Review; onOpenMeeting: (id: string) => void }) {
  const done = review.action_items ? Math.round((review.action_items_done / review.action_items) * 100) : 0;
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Stat icon={CalendarDays} value={review.meetings} label={review.meetings === 1 ? "meeting" : "meetings"} delay={0} />
        <Stat icon={Clock} value={hours(review.minutes)} label="in meetings" delay={0.05} />
        <Stat icon={CalendarCheck} value={review.active_days} label={review.active_days === 1 ? "day with meetings" : "days with meetings"} delay={0.1} />
        <Stat icon={Users} value={review.people.length ? review.people[0].name : "—"} label="met with most" delay={0.15} />
      </div>

      <MonthBars months={review.months} />

      {(review.people.length > 0 || review.labels.length > 0) && (
        <div className="grid gap-5 sm:grid-cols-2">
          {review.people.length > 0 && <Ranked title="People" rows={review.people} />}
          {review.labels.length > 0 && <Ranked title="Labels" rows={review.labels} />}
        </div>
      )}

      {review.topics.length > 0 && <Topics topics={review.topics} />}

      {review.follow_through.length > 0 && <FollowThrough rows={review.follow_through} />}

      <div className="grid gap-2 sm:grid-cols-3">
        <div className="min-w-0 rounded-xl border bg-card p-3 sm:col-span-1">
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <CheckCheck className="h-3.5 w-3.5 text-success" /> Action items done
          </div>
          <div className="mt-1 text-lg font-semibold tabular-nums">
            {review.action_items_done} <span className="text-sm font-normal text-muted-foreground">of {review.action_items}</span>
          </div>
          <Progress percent={done} className="mt-2 h-1.5" />
        </div>
        <div className="min-w-0 rounded-xl border bg-card p-3">
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <Lightbulb className="h-3.5 w-3.5 text-warning" /> Decisions
          </div>
          <div className="mt-1 text-lg font-semibold tabular-nums">{review.decisions}</div>
        </div>
        {review.longest && (
          <button
            type="button"
            onClick={() => onOpenMeeting(review.longest!.id)}
            className="min-w-0 rounded-xl border bg-card p-3 text-left transition-colors hover:bg-accent/40"
          >
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <Timer className="h-3.5 w-3.5 text-muted-foreground" /> Longest · {formatMinutes(review.longest.minutes)}
            </div>
            <div className="mt-1 truncate text-sm font-medium">{review.longest.title}</div>
          </button>
        )}
      </div>
    </div>
  );
}

/**
 * A "your year in meetings" button for the home screen through the holidays,
 * opening the year's numbers. Hidden the rest of the year and for a year
 * without meetings.
 */
export function YearInReview({
  meetings,
  renderTrigger,
}: {
  meetings: Meeting[];
  /** Replaces the default button, for layouts with their own look. */
  renderTrigger?: (open: () => void, year: number) => React.ReactNode;
}) {
  const navigate = useNavigate();
  const year = reviewYear();
  const hasMeetings = useMemo(
    () => year !== null && meetings.some((m) => new Date(m.start_time).getFullYear() === year),
    [meetings, year],
  );
  const [open, setOpen] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [review, setReview] = useState<Review | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || year === null) return;
    setError(null);
    invoke<Review>("get_year_in_review", { year })
      .then(setReview)
      .catch((e) => setError(String(e)));
  }, [open, year]);

  if (year === null || !hasMeetings) return null;

  return (
    <>
      {renderTrigger ? (
        renderTrigger(() => setOpen(true), year)
      ) : (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-md border bg-card px-2.5 py-0.5 text-xs font-medium text-foreground transition-colors hover:bg-accent"
        >
          <CalendarRange className="h-3.5 w-3.5 text-muted-foreground" />
          Your {year} in meetings
        </button>
      )}
      <Dialog
        open={open}
        onOpenChange={(o) => {
          setOpen(o);
          if (!o) setSharing(false);
        }}
      >
        <DialogContent className="max-h-[calc(100vh-2rem)] grid-cols-[minmax(0,1fr)] gap-5 overflow-y-auto sm:max-w-2xl">
          <DialogHeader className="flex-row flex-wrap items-center justify-between gap-3 space-y-0 pr-8">
            <DialogTitle className="min-w-0 text-xl">Your {year} in meetings</DialogTitle>
            {review && !error && (
              <Button size="sm" variant={sharing ? "ghost" : "outline"} onClick={() => setSharing((s) => !s)}>
                {sharing ? <ArrowLeft className="h-4 w-4" /> : <Share2 className="h-4 w-4" />}
                {sharing ? "Back" : "Share"}
              </Button>
            )}
            <DialogDescription className="sr-only">Your meetings this year in numbers.</DialogDescription>
          </DialogHeader>
          {error ? (
            <p className="text-sm text-destructive">Couldn't add up your year: {error}</p>
          ) : review && sharing ? (
            <YearShareCard review={review} />
          ) : review ? (
            <ReviewBody
              review={review}
              onOpenMeeting={(id) => {
                setOpen(false);
                navigate(`/meeting/${id}`);
              }}
            />
          ) : (
            <LoadingState message="Adding up your year…" />
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
