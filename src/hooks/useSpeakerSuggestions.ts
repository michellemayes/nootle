import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { SpeakerSuggestion } from "@/types";

/** Who each unnamed speaker in a meeting might be. Fetched again whenever
 * `speakers` (the meeting's speaker labels) changes, e.g. after a rename. */
export function useSpeakerSuggestions(meetingId: string, speakers: string[]) {
  const [suggestions, setSuggestions] = useState<SpeakerSuggestion[]>([]);
  const key = [...speakers].sort().join("\n");

  useEffect(() => {
    let cancelled = false;
    invoke<SpeakerSuggestion[]>("get_speaker_suggestions", { meetingId })
      .then((result) => {
        if (!cancelled) setSuggestions(result ?? []);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [meetingId, key]);

  return suggestions;
}
