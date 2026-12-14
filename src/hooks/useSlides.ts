import { useState, useEffect, useCallback } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { Slide, Snapshot } from "@/types";
import { unlistenAll } from "@/lib/events";

/** A meeting's snapshots as numbered slides, with their recaps. */
export function useSlides(meetingId: string) {
  const [slides, setSlides] = useState<Slide[]>([]);

  const refresh = useCallback(() => {
    invoke<Slide[]>("list_slides", { meetingId })
      .then(setSlides)
      .catch(() => {});
  }, [meetingId]);

  useEffect(() => {
    setSlides([]);
    refresh();
    // Recaps are written alongside automatic summaries.
    return unlistenAll(
      listen<string>("summaries-updated", (event) => {
        if (event.payload === meetingId) refresh();
      }),
      listen<Snapshot>("snapshot-taken", (event) => {
        if (event.payload.meeting_id === meetingId) refresh();
      }),
      listen<string>("snapshot-removed", (event) => {
        if (event.payload === meetingId) refresh();
      }),
    );
  }, [meetingId, refresh]);

  const generateRecap = useCallback(
    async (provider: string, model: string, replace: boolean) => {
      setSlides(
        await invoke<Slide[]>("generate_slide_recap", { meetingId, provider, model, replace }),
      );
    },
    [meetingId],
  );

  return { slides, refresh, generateRecap };
}
