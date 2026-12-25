import { Check, ChevronDown, PanelRight, Share } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

export type ViewTab = { id: string; label: string; icon: LucideIcon; active: boolean; onSelect: () => void };

const QUIET_BUTTON =
  "inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2.5 text-[14px] transition-colors focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none disabled:opacity-50";
const IDLE = "text-muted-foreground hover:bg-black/5 hover:text-foreground dark:hover:bg-white/5";
const PRESSED = "bg-[var(--notes-selected)] font-medium text-foreground [&_svg]:text-primary";

/** A quiet labelled button for the document's top row; `pressed` marks a panel that's open. */
export function DocButton({
  icon: Icon,
  label,
  onClick,
  pressed,
  disabled,
  title,
  className,
}: {
  icon: LucideIcon;
  label: string;
  onClick: () => void;
  pressed?: boolean;
  disabled?: boolean;
  title?: string;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={title}
      aria-pressed={pressed}
      className={cn(QUIET_BUTTON, pressed ? PRESSED : IDLE, className)}
    >
      <Icon className="size-4" strokeWidth={1.8} />
      {label}
    </button>
  );
}

/** When the inspector doesn't fit, the current view names itself and opens the others. */
export function ViewPicker({ tabs }: { tabs: ViewTab[] }) {
  const current = tabs.find((t) => t.active) ?? tabs[0];
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label="Meeting view"
        className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-[14px] font-medium text-foreground transition-colors hover:bg-black/5 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none data-[state=open]:bg-black/5 dark:hover:bg-white/5"
      >
        {current.label}
        <ChevronDown className="size-3.5 text-muted-foreground" strokeWidth={2} />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-44">
        {tabs.map(({ id, label, icon: Icon, active, onSelect }) => (
          <DropdownMenuItem key={id} onSelect={onSelect}>
            <Icon />
            {label}
            <Check className={cn("ml-auto", !active && "invisible")} />
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function ShareButton({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className={cn(QUIET_BUTTON, "font-medium text-foreground hover:bg-black/5 dark:hover:bg-white/5")}>
      <Share className="size-4" strokeWidth={1.8} />
      Share
    </button>
  );
}

export function InspectorToggle({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-pressed={open}
      aria-label={open ? "Hide inspector" : "Show inspector"}
      title={`${open ? "Hide" : "Show"} inspector (⌥⌘I)`}
      className={cn("grid h-7 w-8 place-items-center rounded-md transition-colors focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none", open ? PRESSED : IDLE)}
    >
      <PanelRight className="size-[17px]" strokeWidth={1.75} />
    </button>
  );
}

/** The inspector's views as one segmented control across its top. */
export function InspectorTabs({ tabs }: { tabs: ViewTab[] }) {
  return (
    <div role="tablist" aria-label="Inspector" className="flex gap-0.5 rounded-lg bg-[var(--notes-field)] p-0.5">
      {tabs.map(({ id, label, active, onSelect }) => (
        <button
          key={id}
          type="button"
          role="tab"
          aria-selected={active}
          onClick={onSelect}
          className={cn(
            "h-7 min-w-0 flex-auto truncate rounded-md px-2 text-[13.5px] transition-colors focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none",
            active
              ? "bg-[var(--notes-button)] font-medium text-foreground shadow-[0_0_0_1px_rgb(0_0_0/0.06),0_1px_2px_rgb(0_0_0/0.06)]"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
