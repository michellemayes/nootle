import type { ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import type { Label, Recipe } from "@/types";

const ROW = "block w-full truncate rounded-md px-3.5 py-1 text-left text-[14px] leading-6";

/** Keeps focus in the Ask field while a line under it is clicked. */
const keepFocus = (e: React.MouseEvent) => e.preventDefault();

/** A few starter questions, as plain lines above the empty, focused Ask field. */
export function AskPrompts({
  prompts,
  onPick,
  footer,
}: {
  prompts: string[];
  onPick: (prompt: string) => void;
  footer?: ReactNode;
}) {
  return (
    <div className="pb-2" aria-label="Suggested questions" role="group">
      {prompts.map((prompt) => (
        <button
          key={prompt}
          type="button"
          onMouseDown={keepFocus}
          onClick={() => onPick(prompt)}
          className={cn(ROW, "text-muted-foreground hover:text-foreground")}
        >
          {prompt}
        </button>
      ))}
      {footer && <div className="mt-1 px-3.5 text-[13px] text-(--notes-faint)">{footer}</div>}
    </div>
  );
}

/** A recipe's command as typed, with one leading "/". */
export function recipeCommand(recipe: Recipe) {
  return `/${recipe.slash_command.replace(/^\/+/, "")}`;
}

/** The recipes whose slash command starts with what's typed. */
export function matchRecipes(input: string, recipes: Recipe[]) {
  if (!input.startsWith("/") || input.includes(" ")) return [];
  const query = input.toLowerCase();
  return recipes.filter((r) => recipeCommand(r).toLowerCase().startsWith(query));
}

/** Recipes listed while a "/" command is typed: ↑/↓ to choose, ↵ to run, Tab to complete. */
export function AskRecipeMenu({
  recipes,
  selected,
  onHover,
  onRun,
}: {
  recipes: Recipe[];
  selected: number;
  onHover: (i: number) => void;
  onRun: (recipe: Recipe) => void;
}) {
  return (
    <div role="listbox" aria-label="Recipes" className="max-h-52 overflow-y-auto pb-2">
      {recipes.map((recipe, i) => (
        <button
          key={recipe.id}
          type="button"
          role="option"
          aria-selected={i === selected}
          onMouseDown={keepFocus}
          onMouseEnter={() => onHover(i)}
          onClick={() => onRun(recipe)}
          title={recipe.description || undefined}
          className={cn(ROW, "flex items-baseline gap-3", i === selected ? "bg-(--notes-ask) text-foreground" : "text-muted-foreground")}
        >
          <span className="shrink-0 text-foreground">{recipeCommand(recipe)}</span>
          <span className="min-w-0 truncate text-[13px] text-(--notes-faint)">{recipe.name}</span>
        </button>
      ))}
    </div>
  );
}

export const DATE_PRESETS = [
  { label: "Last 7 days", days: 7 },
  { label: "Last 30 days", days: 30 },
  { label: "Last 90 days", days: 90 },
  { label: "All time", days: null },
] as const;

export const ALL_TIME = DATE_PRESETS.length - 1;

export function presetFrom(index: number) {
  const days = DATE_PRESETS[index].days;
  return days ? new Date(Date.now() - days * 86_400_000).toISOString() : null;
}

/** Which meetings an all-meetings question looks at, as one quiet text menu. */
export function AskScope({
  labels,
  labelId,
  preset,
  onChange,
}: {
  labels: Label[];
  labelId: string;
  preset: number;
  onChange: (labelId: string, preset: number) => void;
}) {
  const label = labels.find((l) => l.id === labelId);
  const name = [label?.name ?? "All meetings", preset !== ALL_TIME && DATE_PRESETS[preset].label]
    .filter(Boolean)
    .join(" · ");
  const check = (on: boolean) => on && <span className="ml-auto pl-4 text-muted-foreground">✓</span>;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={`Ask about: ${name}`}
        className="flex h-7 max-w-44 shrink-0 items-center gap-0.5 rounded-md px-1.5 text-[13px] text-(--notes-faint) hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
      >
        <span className="truncate">{name}</span>
        <ChevronDown className="size-3 shrink-0" strokeWidth={2} />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        side="top"
        sideOffset={8}
        className="max-h-(--radix-dropdown-menu-content-available-height) w-56 overflow-y-auto"
      >
        <DropdownMenuItem onSelect={() => onChange("", preset)}>
          All meetings
          {check(!labelId)}
        </DropdownMenuItem>
        {labels.length > 0 && (
          <DropdownMenuLabel className="pt-2 text-xs font-normal text-muted-foreground">Labels</DropdownMenuLabel>
        )}
        {labels.map((l) => (
          <DropdownMenuItem key={l.id} onSelect={() => onChange(l.id, preset)}>
            <span className="truncate">{l.name}</span>
            {check(l.id === labelId)}
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        {DATE_PRESETS.map((p, i) => (
          <DropdownMenuItem key={p.label} onSelect={() => onChange(labelId, i)}>
            {p.label}
            {check(i === preset)}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
