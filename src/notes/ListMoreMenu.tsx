import { useNavigate } from "react-router-dom";
import { Check, MoreHorizontal } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { toggleCommandPalette } from "@/components/CommandPalette";
import { toggleShortcutsHelp } from "@/components/ShortcutsHelp";
import { useGlobalLLMSelection } from "@/contexts/LLMSelectionContext";
import { useTheme } from "@/hooks/useTheme";
import { useAppVersion } from "@/hooks/useAppVersion";
import { openUpgrade, usePlan } from "@/hooks/usePlan";
import { useUnseenWhatsNew } from "@/lib/whatsNew";
import { navItems } from "@/lib/navigation";
import { cn, plural } from "@/lib/utils";
import type { Label } from "@/types";

const PAGES = ["/insights", "/people", "/chat", "/knowledge", "/templates"];

function Hint({ children }: { children: React.ReactNode }) {
  return <span className="ml-auto pl-6 text-xs tracking-wide text-muted-foreground tabular-nums">{children}</span>;
}

function shortcutFor(to: string) {
  const i = navItems.findIndex((n) => n.to === to);
  return i >= 0 ? `⌘${i + 1}` : undefined;
}

function Checkmark({ on }: { on: boolean }) {
  return <Check className={cn("size-4", !on && "invisible")} />;
}

function ModelMenu() {
  const navigate = useNavigate();
  const { providers, models, selectedProvider, selectedModel, changeProvider, setSelectedModel } = useGlobalLLMSelection();
  const current = models.find((m) => m.id === selectedModel)?.name ?? (selectedModel || "None");
  const pick = (provider: string, model: string) => {
    if (provider !== selectedProvider) changeProvider(provider);
    setSelectedModel(model);
  };
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger>
        Model
        <span className="ml-auto max-w-32 truncate pl-6 text-xs text-muted-foreground">{current}</span>
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent className="max-h-[min(420px,var(--radix-dropdown-menu-content-available-height))] min-w-52 overflow-y-auto">
        {providers.length === 0 && (
          <DropdownMenuItem onSelect={() => navigate("/settings?tab=api-keys")}>Add an AI provider…</DropdownMenuItem>
        )}
        {providers.map((provider, i) => {
          const offered = models.filter((m) => m.provider === provider);
          return (
            <div key={provider}>
              {i > 0 && <DropdownMenuSeparator />}
              <DropdownMenuLabel className="text-xs font-medium text-muted-foreground">{provider}</DropdownMenuLabel>
              {offered.length === 0 && (
                <DropdownMenuItem disabled className="pl-8 text-muted-foreground">
                  No models
                </DropdownMenuItem>
              )}
              {offered.map((m) => (
                <DropdownMenuItem key={m.id} onSelect={() => pick(provider, m.id)}>
                  <Checkmark on={provider === selectedProvider && m.id === selectedModel} />
                  <span className="truncate">{m.name}</span>
                </DropdownMenuItem>
              ))}
            </div>
          );
        })}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => navigate("/settings?tab=models")}>Manage models…</DropdownMenuItem>
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  );
}

function LabelFilterMenu({
  labels,
  active,
  onToggle,
  onClear,
}: {
  labels: Label[];
  active: Set<string>;
  onToggle: (id: string) => void;
  onClear: () => void;
}) {
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger>Filter by label</DropdownMenuSubTrigger>
      <DropdownMenuSubContent className="max-h-[min(420px,var(--radix-dropdown-menu-content-available-height))] min-w-44 overflow-y-auto">
        {labels.length === 0 ? (
          <DropdownMenuItem disabled className="text-muted-foreground">
            No labels yet. Right-click a meeting to add one.
          </DropdownMenuItem>
        ) : (
          labels.map((label) => (
            <DropdownMenuItem
              key={label.id}
              onSelect={(e) => {
                e.preventDefault();
                onToggle(label.id);
              }}
            >
              <Checkmark on={active.has(label.id)} />
              <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: label.color }} />
              <span className="truncate">{label.name}</span>
            </DropdownMenuItem>
          ))
        )}
        {active.size > 0 && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={onClear}>Clear filter</DropdownMenuItem>
          </>
        )}
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  );
}

function PlanItem() {
  const navigate = useNavigate();
  const { status } = usePlan();
  if (!status || status.paidPro) return null;
  const trial = status.source === "trial";
  return (
    <DropdownMenuItem onSelect={() => (trial ? navigate("/settings?tab=plan") : openUpgrade())}>
      {trial ? `Pro trial · ${plural(status.trialDaysLeft, "day")} left` : "Upgrade to Pro"}
    </DropdownMenuItem>
  );
}

/** The list pane's one menu: every page, the list's own options, and the app's housekeeping in a quiet footer. */
export function ListMoreMenu({
  labels,
  activeLabels,
  onToggleLabel,
  onClearLabels,
  showArchived,
  onToggleArchived,
  viewingGrid,
  onToggleGrid,
  onImport,
  importing,
  canConnectCalendar,
  onConnectCalendar,
}: {
  labels: Label[];
  activeLabels: Set<string>;
  onToggleLabel: (id: string) => void;
  onClearLabels: () => void;
  showArchived: boolean;
  onToggleArchived: () => void;
  viewingGrid: boolean;
  onToggleGrid: () => void;
  onImport: () => void;
  importing: boolean;
  canConnectCalendar: boolean;
  onConnectCalendar: () => void;
}) {
  const navigate = useNavigate();
  const { theme, toggleTheme } = useTheme();
  const version = useAppVersion();
  const hasNews = useUnseenWhatsNew().length > 0;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label="More"
          title="More"
          className="grid h-7 w-8 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-black/5 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none data-[state=open]:bg-black/5 dark:hover:bg-white/5 dark:data-[state=open]:bg-white/5"
        >
          <MoreHorizontal className="size-[18px]" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className="max-h-(--radix-dropdown-menu-content-available-height) min-w-56 overflow-y-auto"
      >
        <DropdownMenuItem onSelect={toggleCommandPalette}>
          Search everything… <Hint>⌘K</Hint>
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={onImport} disabled={importing}>
          {importing ? "Importing…" : "Import a recording…"}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        {PAGES.map((to) => {
          const item = navItems.find((n) => n.to === to)!;
          return (
            <DropdownMenuItem key={to} onSelect={() => navigate(to)}>
              {item.label} <Hint>{shortcutFor(to)}</Hint>
            </DropdownMenuItem>
          );
        })}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={onToggleGrid}>{viewingGrid ? "View as list" : "View as grid"}</DropdownMenuItem>
        <LabelFilterMenu labels={labels} active={activeLabels} onToggle={onToggleLabel} onClear={onClearLabels} />
        <DropdownMenuItem onSelect={onToggleArchived}>{showArchived ? "Hide archived" : "Show archived"}</DropdownMenuItem>
        {canConnectCalendar && <DropdownMenuItem onSelect={onConnectCalendar}>Connect calendar…</DropdownMenuItem>}
        <DropdownMenuSeparator />
        <ModelMenu />
        <DropdownMenuItem onSelect={() => navigate("/settings")}>
          Settings <Hint>⌘,</Hint>
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => navigate("/help")}>
          Help <Hint>{shortcutFor("/help")}</Hint>
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={toggleShortcutsHelp}>
          Keyboard shortcuts <Hint>?</Hint>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <PlanItem />
        <DropdownMenuItem onSelect={toggleTheme}>{theme === "light" ? "Dark appearance" : "Light appearance"}</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => navigate("/whats-new")}>
          <span className="flex items-center gap-2">
            What's new
            {hasNews && <span className="size-1.5 rounded-full bg-primary" aria-label="New" />}
          </span>
          <Hint>v{version}</Hint>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
