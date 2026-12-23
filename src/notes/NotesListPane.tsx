import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import { ChevronLeft, PanelLeft, X } from "lucide-react";
import { SearchField } from "@/components/SearchField";
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from "@/components/ui/context-menu";
import { useMeetings } from "@/hooks/useMeetings";
import { useCompactMode } from "@/contexts/CompactModeContext";
import { useLabels } from "@/hooks/useLabels";
import { usePinnedMeetings } from "@/hooks/usePinnedMeetings";
import { formatMinutes } from "@/lib/momentum";
import { RecordingStatus, useRecordingInProgress } from "@/notes/RecordingStatus";
import { ListUpcoming, connectCalendar, useUpcomingEvents } from "@/notes/ListUpcoming";
import { ListMoreMenu } from "@/notes/ListMoreMenu";
import {
  MeetingMenuItems,
  RowActionsButton,
  contextPrimitives,
  useMeetingActions,
  type MeetingActions,
} from "@/notes/ListMeetingActions";
import { cn, formatClockTime, isTypingTarget, statusLabel } from "@/lib/utils";
import type { Meeting } from "@/types";

type Group = { label: string; meetings: Meeting[] };

export const SIDEBAR_TOGGLE_CLASS =
  "grid h-7 w-8 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-black/5 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none dark:hover:bg-white/5";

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

function shortDate(iso: string) {
  const d = new Date(iso);
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric", ...(sameYear ? {} : { year: "numeric" }) });
}

function rowTime(m: Meeting, group: string) {
  return group === "Today" || group === "Yesterday" ? formatClockTime(m.start_time) : shortDate(m.start_time);
}

function rowTitle(m: Meeting, labels: string[]) {
  const parts = [m.title || "Untitled meeting", `${shortDate(m.start_time)}, ${formatClockTime(m.start_time)}`];
  if (m.end_time) {
    const mins = Math.floor((new Date(m.end_time).getTime() - new Date(m.start_time).getTime()) / 60000);
    parts.push(formatMinutes(mins));
  }
  if (m.status !== "summarized") parts.push(statusLabel(m.status));
  if (labels.length > 0) parts.push(labels.join(", "));
  return parts.join(" · ");
}

/** Meetings that aren't simply done say so in the time column, quietly. */
function rowNote(m: Meeting, showArchived: boolean) {
  if (m.status === "summarized" || m.status === "recording") return null;
  if (m.status === "archived" && showArchived) return null;
  return statusLabel(m.status);
}

function MeetingRow({
  meeting,
  group,
  selected,
  actions,
  showArchived,
  labels,
}: {
  meeting: Meeting;
  labels: string[];
  group: string;
  selected: boolean;
  actions: MeetingActions;
  showArchived: boolean;
}) {
  const note = rowNote(meeting, showArchived);
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <div className="group/row relative">
          <Link
            to={meeting.status === "recording" ? "/recording" : `/meeting/${meeting.id}`}
            aria-current={selected ? "page" : undefined}
            title={rowTitle(meeting, labels)}
            className={cn(
              "flex items-baseline gap-3 rounded-lg px-3 py-[7px] text-[15px] focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none",
              selected ? "bg-[var(--notes-selected)]" : "group-hover/row:bg-black/[0.035] dark:group-hover/row:bg-white/[0.04]",
            )}
          >
            <span className="min-w-0 flex-1 truncate">{meeting.title || "Untitled meeting"}</span>
            <time
              dateTime={meeting.start_time}
              className={cn(
                "shrink-0 text-[13px] tabular-nums transition-opacity group-focus-within/row:opacity-0 group-hover/row:opacity-0",
                selected ? "text-muted-foreground" : "text-[var(--notes-faint)]",
              )}
            >
              {note ?? rowTime(meeting, group)}
            </time>
          </Link>
          <RowActionsButton
            meeting={meeting}
            actions={actions}
            className="absolute top-1/2 right-1.5 grid size-6 -translate-y-1/2 place-items-center rounded-md text-muted-foreground opacity-0 transition-opacity group-focus-within/row:opacity-100 group-hover/row:opacity-100 hover:bg-black/5 hover:text-foreground focus-visible:opacity-100 focus-visible:outline-none data-[state=open]:opacity-100 dark:hover:bg-white/10"
          />
        </div>
      </ContextMenuTrigger>
      <ContextMenuContent className="min-w-40">
        <MeetingMenuItems meeting={meeting} actions={actions} {...contextPrimitives} />
      </ContextMenuContent>
    </ContextMenu>
  );
}

function QuietLine({ children, onClear, clearLabel }: { children: React.ReactNode; onClear: () => void; clearLabel: string }) {
  return (
    <div className="mx-3 mb-2 flex items-baseline gap-2 text-[13px] text-muted-foreground">
      <span className="min-w-0 flex-1 truncate">{children}</span>
      <button
        type="button"
        onClick={onClear}
        aria-label={clearLabel}
        title={clearLabel}
        className="grid size-5 shrink-0 translate-y-[3px] place-items-center rounded text-muted-foreground hover:text-foreground"
      >
        <X className="size-3.5" />
      </button>
    </div>
  );
}

/** The left pane in the Notes layout: search, record, what's coming up, and every meeting by day. */
export function NotesListPane({ className, onHide }: { className?: string; onHide?: () => void }) {
  const [query, setQuery] = useState("");
  const search = useDeferredValue(query.trim());
  const [showArchived, setShowArchived] = useState(false);
  const [activeLabelIds, setActiveLabelIds] = useState<Set<string>>(new Set());
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const { meetings, loading, refresh } = useMeetings(search || undefined, showArchived);
  const labels = useLabels();
  const { pinnedIds, togglePin } = usePinnedMeetings();
  const { actions, dialogs } = useMeetingActions({ pinnedIds, togglePin, refresh, labels });
  const isRecording = useRecordingInProgress();
  const upcoming = useUpcomingEvents();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { isAutoCompact: narrow } = useCompactMode();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey || isTypingTarget(e.target)) return;
      e.preventDefault();
      searchRef.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const activeLabels = useMemo(
    () => labels.labels.filter((l) => activeLabelIds.has(l.id)),
    [labels.labels, activeLabelIds],
  );

  const visible = useMemo(() => {
    let list = showArchived ? meetings.filter((m) => m.status === "archived") : meetings;
    if (activeLabels.length > 0) {
      list = list.filter((m) => {
        const ids = new Set((labels.meetingLabelsMap[m.id] ?? []).map((l) => l.id));
        return activeLabels.every((l) => ids.has(l.id));
      });
    }
    return list;
  }, [meetings, showArchived, activeLabels, labels.meetingLabelsMap]);

  const groups = useMemo(() => {
    const byId = new Map(visible.map((m) => [m.id, m]));
    const pinned = pinnedIds.flatMap((id) => byId.get(id) ?? []);
    const pinnedSet = new Set(pinned.map((m) => m.id));
    const dated = groupByDay(visible.filter((m) => !pinnedSet.has(m.id)));
    return pinned.length > 0 ? [{ label: "Pinned", meetings: pinned }, ...dated] : dated;
  }, [visible, pinnedIds]);

  const toggleLabel = useCallback((id: string) => {
    setActiveLabelIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const handleImport = useCallback(async () => {
    setImportError(null);
    try {
      const extensions = await invoke<string[]>("import_extensions");
      const path = await open({
        multiple: false,
        directory: false,
        filters: [{ name: "Recording or transcript", extensions }],
      });
      if (typeof path !== "string") return;
      setImporting(true);
      const meeting = await invoke<Meeting>("import_recording", { path });
      navigate(`/meeting/${meeting.id}`);
    } catch (err) {
      setImportError(String(err));
    } finally {
      setImporting(false);
    }
  }, [navigate]);

  const selectedId = pathname.startsWith("/meeting/")
    ? decodeURIComponent(pathname.slice("/meeting/".length))
    : pathname === "/recording"
      ? meetings.find((m) => m.status === "recording")?.id
      : undefined;
  const selectedEventId = pathname.startsWith("/upcoming/")
    ? decodeURIComponent(pathname.slice("/upcoming/".length))
    : undefined;

  const filtering = !!search || activeLabels.length > 0;
  const showUpcoming = !filtering && !showArchived;

  return (
    <aside className={cn("flex min-h-0 min-w-0 flex-col bg-[var(--notes-list)]", className)}>
      <div data-tauri-drag-region className="flex h-11 shrink-0 items-center justify-end gap-0.5 px-3">
        {onHide && (
          <button type="button" onClick={onHide} aria-label="Hide sidebar" title="Hide sidebar (⌘\)" className={SIDEBAR_TOGGLE_CLASS}>
            <PanelLeft className="size-[17px]" strokeWidth={1.75} />
          </button>
        )}
        <ListMoreMenu
          labels={labels.labels}
          activeLabels={activeLabelIds}
          onToggleLabel={toggleLabel}
          onClearLabels={() => setActiveLabelIds(new Set())}
          showArchived={showArchived}
          onToggleArchived={() => setShowArchived((v) => !v)}
          onImport={handleImport}
          importing={importing}
          canConnectCalendar={upcoming?.status === "undetermined"}
          onConnectCalendar={() => connectCalendar()}
        />
      </div>

      {isRecording && (
        <div className="flex shrink-0 items-center px-3.5 pb-2.5">
          <RecordingStatus />
        </div>
      )}
      <div className="flex shrink-0 items-center gap-2 px-3.5 pb-3.5">
        <SearchField
          size="sm"
          inputRef={searchRef}
          value={query}
          onChange={setQuery}
          placeholder="Search"
          label="Search meetings"
          className="[&_input]:h-8 [&_input]:rounded-lg [&_input]:border-0 [&_input]:bg-[var(--notes-field)] [&_input]:text-[15px] [&_input]:shadow-none dark:[&_input]:bg-[var(--notes-field)]"
        />
        {!isRecording && (
          <button
            type="button"
            onClick={() => navigate("/recording")}
            title="New recording (⌘N)"
            className="inline-flex h-8 shrink-0 items-center gap-[7px] rounded-lg bg-[var(--notes-button)] px-3 text-[15px] font-medium shadow-[0_0_0_1px_rgb(0_0_0/0.06)] transition-colors hover:brightness-[0.98] focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none dark:shadow-[0_0_0_1px_rgb(255_255_255/0.06)]"
          >
            <span className="size-2 rounded-full bg-destructive" />
            Record
          </button>
        )}
      </div>

      <nav aria-label="Meetings" className="min-h-0 flex-1 overflow-y-auto px-2 pb-6 [&>section:first-of-type>h2]:mt-1.5">
        {importError && (
          <QuietLine onClear={() => setImportError(null)} clearLabel="Dismiss">
            <span className="text-destructive">Couldn't import: {importError}</span>
          </QuietLine>
        )}
        {showArchived && (
          <button
            type="button"
            onClick={() => setShowArchived(false)}
            className="mx-1 mb-1 inline-flex items-center gap-0.5 rounded-md py-1 pr-2 pl-1 text-[15px] font-semibold hover:text-muted-foreground"
            title="Back to all meetings"
          >
            <ChevronLeft className="size-4" strokeWidth={1.8} />
            Archived
          </button>
        )}
        {activeLabels.length > 0 && (
          <QuietLine onClear={() => setActiveLabelIds(new Set())} clearLabel="Clear label filter">
            Labelled {activeLabels.map((l) => l.name).join(", ")}
          </QuietLine>
        )}
        {narrow && showUpcoming && (
          <Link
            to="/today"
            className="mb-1 flex items-baseline gap-3 rounded-lg px-3 py-[7px] text-[15px] text-muted-foreground hover:bg-black/[0.035] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none dark:hover:bg-white/[0.04]"
          >
            {new Date().toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })}
          </Link>
        )}
        {showUpcoming && <ListUpcoming selectedId={selectedEventId} />}
        {groups.map((group) => (
          <section key={group.label} aria-label={group.label}>
            <h2 className="mx-3 mt-[18px] mb-1 text-[13px] font-semibold text-muted-foreground">{group.label}</h2>
            {group.meetings.map((m) => (
              <MeetingRow
                key={m.id}
                meeting={m}
                group={group.label}
                selected={m.id === selectedId}
                actions={actions}
                showArchived={showArchived}
                labels={(labels.meetingLabelsMap[m.id] ?? []).map((l) => l.name)}
              />
            ))}
          </section>
        ))}
        {!loading && groups.length === 0 && (
          <div className="mx-3 mt-1.5 text-[15px] text-muted-foreground">
            <p>
              {showArchived
                ? "Nothing archived."
                : filtering
                  ? "No meetings match."
                  : "No meetings yet."}
            </p>
            {!filtering && !showArchived && (
              <button
                type="button"
                onClick={handleImport}
                disabled={importing}
                className="mt-2 underline-offset-4 hover:text-foreground hover:underline"
              >
                {importing ? "Importing…" : "Import a recording…"}
              </button>
            )}
          </div>
        )}
      </nav>
      {dialogs}
    </aside>
  );
}
