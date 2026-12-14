import { useState, useEffect, useCallback } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { ScratchNote } from "@/types";
import { unlistenAll } from "@/lib/events";

export function useScratchPad(meetingId: string | null) {
  const [notes, setNotes] = useState<ScratchNote[]>([]);

  const refresh = useCallback(async () => {
    if (!meetingId) {
      setNotes([]);
      return;
    }
    await invoke<ScratchNote[]>("get_scratch_notes", { meetingId }).then(setNotes, () => {});
  }, [meetingId]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  // Notes can also be added from the menu bar.
  useEffect(() => {
    return unlistenAll(listen<string>("scratch-notes-changed", (event) => {
      if (event.payload === meetingId) refresh();
    }));
  }, [meetingId, refresh]);

  const addNote = useCallback(
    async (content: string, timestampMs: number) => {
      if (!meetingId) return;
      await invoke<ScratchNote>("add_scratch_note", {
        meetingId,
        content,
        timestampMs,
      });
      // The backend's scratch-notes-changed event refreshes the list.
    },
    [meetingId],
  );

  const deleteNote = useCallback(
    async (id: string) => {
      await invoke("delete_scratch_note", { id });
      await refresh();
    },
    [refresh],
  );

  return { notes, addNote, deleteNote };
}
