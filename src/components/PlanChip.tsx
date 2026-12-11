import { useNavigate } from "react-router-dom";
import { Sparkles } from "lucide-react";
import { openUpgrade, usePlan } from "@/hooks/usePlan";
import { cn, plural } from "@/lib/utils";

/** The plan's state in the sidebar: a footer row, or an icon when the sidebar is compact. */
export function PlanChip({ compact = false, className }: { compact?: boolean; className?: string }) {
  const navigate = useNavigate();
  const { status } = usePlan();
  if (!status || status.paidPro) return null;

  const trial = status.source === "trial";
  const label = trial ? `Pro trial · ${plural(status.trialDaysLeft, "day")} left` : "Upgrade to Pro";
  const quiet = trial && status.trialDaysLeft > 3;

  return (
    <button
      type="button"
      onClick={() => (trial ? navigate("/settings?tab=plan") : openUpgrade())}
      title={label}
      aria-label={label}
      className={cn(
        compact
          ? "mx-auto mb-2 flex size-8 items-center justify-center rounded-full"
          : "font-medium",
        quiet
          ? "text-muted-foreground hover:bg-accent/50 hover:text-foreground"
          : "bg-primary/10 text-primary hover:bg-primary/15",
        className,
      )}
    >
      <Sparkles className={cn("shrink-0", compact ? "size-3.5" : "size-4")} />
      {!compact && <span className="truncate">{label}</span>}
    </button>
  );
}
