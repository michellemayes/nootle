import { createPortal } from "react-dom";
import { cn, plural } from "@/lib/utils";
import type { MentionDraft } from "@/lib/mentionSuggest";

export interface MentionCandidate {
  name: string;
  meeting_count: number;
}

/** People matching the @mention being typed, under the `@`. */
export function MentionMenu({
  draft,
  people,
  active,
  onPick,
  onHover,
}: {
  draft: MentionDraft;
  people: MentionCandidate[];
  active: number;
  onPick: (name: string) => void;
  onHover: (index: number) => void;
}) {
  if (people.length === 0) return null;
  return createPortal(
    <ul
      role="listbox"
      aria-label="Mention someone"
      style={{ left: Math.max(8, Math.min(draft.left, window.innerWidth - 248)), top: draft.bottom + 4 }}
      className="fixed z-50 w-60 overflow-hidden rounded-md border bg-popover p-1 text-popover-foreground shadow-md animate-in fade-in-0 zoom-in-95"
    >
      {people.map((p, i) => (
        <li
          key={p.name}
          role="option"
          aria-selected={i === active}
          onMouseDown={(e) => {
            e.preventDefault();
            onPick(p.name);
          }}
          onMouseEnter={() => onHover(i)}
          className={cn(
            "flex cursor-default items-center gap-2 rounded-sm px-2 py-1.5 text-sm",
            i === active && "bg-muted",
          )}
        >
          <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-[11px] font-medium text-primary">
            {initials(p.name)}
          </span>
          <span className="min-w-0 flex-1 truncate">{p.name}</span>
          <span className="shrink-0 text-xs text-muted-foreground">{plural(p.meeting_count, "meeting")}</span>
        </li>
      ))}
    </ul>,
    document.body,
  );
}

function initials(name: string) {
  const words = name.trim().split(/\s+/);
  return ((words[0]?.[0] ?? "") + (words.length > 1 ? words[words.length - 1][0] : "")).toUpperCase();
}
