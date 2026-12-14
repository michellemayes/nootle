import { useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { CalendarCheck, Flame, ListTodo } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { computeMomentum, formatMinutes } from "@/lib/momentum";
import { useAllInsights } from "@/hooks/useInsights";
import type { Meeting } from "@/types";

interface StatItem {
  key: string;
  icon: LucideIcon;
  value: number;
  label: string;
  title: string;
  accent: string;
  onClick?: () => void;
}

/** Streak, this week's volume, and open action items; empty until the first recording. */
export function useMomentumStats(meetings: Meeting[]): StatItem[] {
  const navigate = useNavigate();
  const m = useMemo(() => computeMomentum(meetings), [meetings]);
  const actions = useAllInsights("action_item", "open");
  const open = actions.loading || actions.error ? null : actions.insights.length;
  if (m.total === 0) return [];

  const stats: StatItem[] = [
    {
      key: "streak",
      icon: Flame,
      value: m.streak,
      label: "day streak",
      title: m.today === 0 && m.streak > 0 ? `Record today to keep your ${m.streak}-day streak` : `${m.streak}-day streak`,
      accent: m.streak > 0 ? "text-warning-foreground" : "text-muted-foreground",
    },
    {
      key: "week",
      icon: CalendarCheck,
      value: m.thisWeek,
      label: "this week",
      title: `${m.thisWeek} ${m.thisWeek === 1 ? "meeting" : "meetings"} this week${
        m.minutesThisWeek > 0 ? ` · ${formatMinutes(m.minutesThisWeek)}` : ""
      }`,
      accent: "text-primary",
    },
  ];
  if (open !== null) {
    stats.push({
      key: "actions",
      icon: ListTodo,
      value: open,
      label: open === 1 ? "open item" : "open items",
      title: "Open action items",
      accent: open > 0 ? "text-success-foreground" : "text-muted-foreground",
      onClick: () => navigate("/insights"),
    });
  }
  return stats;
}

export function MomentumStats({ stats }: { stats: StatItem[] }) {
  return (
    <ul className="flex flex-wrap items-center gap-x-4 gap-y-1">
      {stats.map(({ key, icon: Icon, value, label, title, accent, onClick }) => (
        <li key={key}>
          <button
            type="button"
            onClick={onClick}
            disabled={!onClick}
            title={title}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-md text-xs text-muted-foreground",
              onClick ? "hover:text-foreground" : "cursor-default",
            )}
          >
            <Icon className={cn("h-3.5 w-3.5 shrink-0", accent)} />
            <span className="font-semibold tabular-nums text-foreground">{value}</span>
            <span className="truncate">{label}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}
