import { useDeferredValue, useMemo, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { MoreHorizontal } from "lucide-react";
import { SearchField } from "@/components/SearchField";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useMeetings } from "@/hooks/useMeetings";
import { RecordingStatus, useRecordingInProgress } from "@/notes/RecordingStatus";
import { cn, formatClockTime } from "@/lib/utils";
import type { Meeting } from "@/types";

const MENU: { to: string; label: string }[][] = [
  [
    { to: "/people", label: "People" },
    { to: "/insights", label: "Insights" },
    { to: "/knowledge", label: "Knowledge" },
    { to: "/templates", label: "Automations" },
    { to: "/chat", label: "Chat" },
  ],
  [
    { to: "/settings", label: "Settings" },
    { to: "/help", label: "Help" },
    { to: "/whats-new", label: "What's new" },
  ],
];

type Group = { label: string; meetings: Meeting[] };

function dayKey(d: Date) {
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

function groupByDay(meetings: Meeting[]): Group[] {
  const now = new Date();
  const today = dayKey(now);
  const yesterday = dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1));
  const groups: Group[] = [
    { label: "Today", meetings: [] },
    { label: "Yesterday", meetings: [] },
    { label: "Earlier", meetings: [] },
  ];
  const sorted = [...meetings].sort((a, b) => b.start_time.localeCompare(a.start_time));
  for (const m of sorted) {
    const key = dayKey(new Date(m.start_time));
    groups[key === today ? 0 : key === yesterday ? 1 : 2].meetings.push(m);
  }
  return groups.filter((g) => g.meetings.length > 0);
}

function rowTime(m: Meeting, group: string) {
  if (group !== "Earlier") return formatClockTime(m.start_time);
  const d = new Date(m.start_time);
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric", ...(sameYear ? {} : { year: "numeric" }) });
}

/** The left pane in the Notes layout: search, record, and every meeting by day. */
export function NotesListPane({ className }: { className?: string }) {
  const [query, setQuery] = useState("");
  const search = useDeferredValue(query.trim());
  const { meetings, loading } = useMeetings(search || undefined);
  const isRecording = useRecordingInProgress();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const groups = useMemo(() => groupByDay(meetings), [meetings]);

  const selectedId = pathname.startsWith("/meeting/")
    ? decodeURIComponent(pathname.slice("/meeting/".length))
    : pathname === "/recording"
      ? meetings.find((m) => m.status === "recording")?.id
      : undefined;

  return (
    <aside className={cn("flex min-h-0 min-w-0 flex-col bg-[var(--notes-list)]", className)}>
      <div data-tauri-drag-region className="flex h-11 shrink-0 items-center justify-end px-3">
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
          <DropdownMenuContent align="end" className="min-w-44">
            {MENU.map((section, i) => (
              <div key={i}>
                {i > 0 && <DropdownMenuSeparator />}
                {section.map((item) => (
                  <DropdownMenuItem key={item.to} onSelect={() => navigate(item.to)}>
                    {item.label}
                  </DropdownMenuItem>
                ))}
              </div>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <div className="flex shrink-0 items-center gap-2 px-3.5 pb-3.5">
        {isRecording ? (
          <RecordingStatus />
        ) : (
          <>
            <SearchField
              size="sm"
              value={query}
              onChange={setQuery}
              placeholder="Search"
              label="Search meetings"
              className="[&_input]:h-8 [&_input]:rounded-lg [&_input]:border-0 [&_input]:bg-[var(--notes-field)] [&_input]:text-[15px] [&_input]:shadow-none dark:[&_input]:bg-[var(--notes-field)]"
            />
            <button
              type="button"
              onClick={() => navigate("/recording")}
              title="New recording (⌘N)"
              className="inline-flex h-8 shrink-0 items-center gap-[7px] rounded-lg bg-[var(--notes-button)] px-3 text-[15px] font-medium shadow-[0_0_0_1px_rgb(0_0_0/0.06)] transition-colors hover:brightness-[0.98] focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none dark:shadow-[0_0_0_1px_rgb(255_255_255/0.06)]"
            >
              <span className="size-2 rounded-full bg-destructive" />
              Record
            </button>
          </>
        )}
      </div>

      <nav aria-label="Meetings" className="min-h-0 flex-1 overflow-y-auto px-2 pb-6">
        {groups.map((group, i) => (
          <section key={group.label} aria-label={group.label}>
            <h2 className={cn("mx-3 mb-1 text-[13px] font-semibold text-muted-foreground", i === 0 ? "mt-1.5" : "mt-[18px]")}>
              {group.label}
            </h2>
            {group.meetings.map((m) => {
              const selected = m.id === selectedId;
              return (
                <Link
                  key={m.id}
                  to={m.status === "recording" ? "/recording" : `/meeting/${m.id}`}
                  aria-current={selected ? "page" : undefined}
                  className={cn(
                    "flex items-baseline gap-3 rounded-lg px-3 py-[7px] text-[15px] focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none",
                    selected ? "bg-[var(--notes-selected)]" : "hover:bg-black/[0.035] dark:hover:bg-white/[0.04]",
                  )}
                >
                  <span className="min-w-0 flex-1 truncate">{m.title || "Untitled meeting"}</span>
                  <time
                    dateTime={m.start_time}
                    className={cn(
                      "shrink-0 text-[13px] tabular-nums",
                      selected ? "text-muted-foreground" : "text-[var(--notes-faint)]",
                    )}
                  >
                    {rowTime(m, group.label)}
                  </time>
                </Link>
              );
            })}
          </section>
        ))}
        {!loading && groups.length === 0 && (
          <p className="mx-3 mt-1.5 text-[15px] text-muted-foreground">
            {search ? "No meetings match." : "No meetings yet."}
          </p>
        )}
      </nav>
    </aside>
  );
}
