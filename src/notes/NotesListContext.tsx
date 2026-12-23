import { createContext, useCallback, useContext, useDeferredValue, useMemo, useState, type ReactNode } from "react";
import { useMeetings } from "@/hooks/useMeetings";
import { useLabels } from "@/hooks/useLabels";
import { usePinnedMeetings } from "@/hooks/usePinnedMeetings";
import { useMeetingActions, type MeetingActions } from "@/notes/ListMeetingActions";
import type { Label, Meeting } from "@/types";

export type MeetingGroup = { label: string; meetings: Meeting[] };

function dayKey(d: Date) {
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

function groupByDay(meetings: Meeting[]): MeetingGroup[] {
  const now = new Date();
  const today = dayKey(now);
  const yesterday = dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1));
  const groups: MeetingGroup[] = [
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

interface NotesList {
  query: string;
  setQuery: (query: string) => void;
  search: string;
  showArchived: boolean;
  setShowArchived: (update: boolean | ((prev: boolean) => boolean)) => void;
  activeLabelIds: Set<string>;
  activeLabels: Label[];
  toggleLabel: (id: string) => void;
  clearLabels: () => void;
  filtering: boolean;
  meetings: Meeting[];
  loading: boolean;
  labels: ReturnType<typeof useLabels>;
  actions: MeetingActions;
  groups: MeetingGroup[];
}

const NotesListContext = createContext<NotesList | null>(null);

/**
 * The meeting list's state (search, label filter, archived, pins and the
 * row actions), shared by the list pane and the grid view so both show the
 * same meetings and stay in step.
 */
export function NotesListProvider({ children }: { children: ReactNode }) {
  const [query, setQuery] = useState("");
  const search = useDeferredValue(query.trim());
  const [showArchived, setShowArchived] = useState(false);
  const [activeLabelIds, setActiveLabelIds] = useState<Set<string>>(new Set());
  const { meetings, loading, refresh } = useMeetings(search || undefined, showArchived);
  const labels = useLabels();
  const { pinnedIds, togglePin } = usePinnedMeetings();
  const { actions, dialogs } = useMeetingActions({ pinnedIds, togglePin, refresh, labels });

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
  const clearLabels = useCallback(() => setActiveLabelIds(new Set()), []);

  const value: NotesList = {
    query,
    setQuery,
    search,
    showArchived,
    setShowArchived,
    activeLabelIds,
    activeLabels,
    toggleLabel,
    clearLabels,
    filtering: !!search || activeLabels.length > 0,
    meetings,
    loading,
    labels,
    actions,
    groups,
  };

  return (
    <NotesListContext.Provider value={value}>
      {children}
      {dialogs}
    </NotesListContext.Provider>
  );
}

export function useNotesList() {
  const value = useContext(NotesListContext);
  if (!value) throw new Error("useNotesList must be used inside NotesListProvider");
  return value;
}
