import { useState, useEffect, useCallback, useRef } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { Meeting } from "@/types";
import { unlistenAll } from "@/lib/events";

// Last result per query, so returning to the library paints instantly while
// a fresh copy loads in the background.
const meetingsCache = new Map<string, Meeting[]>();

export function useMeetings(search?: string, includeArchived?: boolean) {
  const cacheKey = `${includeArchived ? 1 : 0}|${search ?? ""}`;
  const [meetings, setMeetings] = useState<Meeting[]>(() => meetingsCache.get(cacheKey) ?? []);
  const [loading, setLoading] = useState(() => !meetingsCache.has(cacheKey));

  // Only the latest request may update state: a slow broad search ("pla")
  // must not overwrite the results of the narrower one typed after it.
  const requestRef = useRef(0);

  const refresh = useCallback(async () => {
    const request = ++requestRef.current;
    const result = await invoke<Meeting[]>("list_meetings", {
      search: search ?? null,
      includeArchived: includeArchived ?? false,
    }).catch(() => null);
    if (result) meetingsCache.set(cacheKey, result);
    if (request !== requestRef.current) return;
    if (result) setMeetings(result);
    setLoading(false);
  }, [search, includeArchived, cacheKey]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  // Keep titles and statuses current while post-recording processing runs.
  // The payload is the updated row, so patch it in; a search can change
  // which rows match, so only then refetch.
  useEffect(() => {
    return unlistenAll(
      listen<Meeting>("meeting-updated", (event) => {
        const updated = event.payload;
        if (search) {
          refresh();
          return;
        }
        setMeetings((prev) => {
          if (!prev.some((m) => m.id === updated.id)) return prev;
          const next = prev.map((m) => (m.id === updated.id ? updated : m));
          meetingsCache.set(cacheKey, next);
          return next;
        });
      }),
      // A failed import removes the meeting it had created.
      listen<string>("meeting-deleted", (event) => {
        setMeetings((prev) => {
          if (!prev.some((m) => m.id === event.payload)) return prev;
          const next = prev.filter((m) => m.id !== event.payload);
          meetingsCache.set(cacheKey, next);
          return next;
        });
      }),
    );
  }, [refresh, search, cacheKey]);

  return { meetings, loading, refresh };
}

export function useMeeting(id: string) {
  const [meeting, setMeeting] = useState<Meeting | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    await invoke<Meeting>("get_meeting", { id })
      .then(setMeeting, () => {})
      .finally(() => setLoading(false));
  }, [id]);

  useEffect(() => {
    setLoading(true);
    refresh();
  }, [refresh]);

  // The backend sends the whole updated meeting (new title, status), so
  // apply it directly instead of refetching.
  useEffect(() => {
    return unlistenAll(
      listen<Meeting>("meeting-updated", (event) => {
        if (event.payload.id === id) setMeeting(event.payload);
      }),
      listen<string>("meeting-deleted", (event) => {
        if (event.payload === id) setMeeting(null);
      }),
    );
  }, [id]);

  return { meeting, loading, refresh };
}

export async function deleteMeeting(id: string): Promise<void> {
  await invoke("delete_meeting", { id });
}

export async function archiveMeeting(id: string): Promise<void> {
  await invoke("update_meeting_status", { id, status: "archived" });
}

export async function unarchiveMeeting(id: string): Promise<void> {
  await invoke("update_meeting_status", { id, status: "summarized" });
}

export async function updateMeetingTitle(
  id: string,
  title: string,
): Promise<void> {
  await invoke("update_meeting_title", { id, title });
}
