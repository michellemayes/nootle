import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { SpeakerRow } from "@/components/SpeakerReview";
import { useBooleanSetting } from "@/hooks/useBooleanSetting";
import type { SpeakerSuggestion } from "@/types";

const QUIET =
  "rounded-sm text-[13px] text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50";

/** "Who's speaking?" for unnamed speakers: a line of theirs and their likeliest names, one click each. */
export function TranscriptSpeakers({
  suggestions,
  colors,
  onRename,
  onPlay,
}: {
  suggestions: SpeakerSuggestion[];
  colors: Map<string, string>;
  onRename: (from: string, to: string) => Promise<void>;
  onPlay?: (ms: number) => void;
}) {
  const [dismissed, setDismissed] = useState(false);
  const [rememberVoices, setRememberVoices] = useBooleanSetting("remember_voices", false);
  const [names, setNames] = useState<string[] | null>(null);
  const loadNames = () => {
    if (names) return;
    setNames([]);
    invoke<string[]>("list_speaker_names").then((n) => setNames(n ?? [])).catch(() => {});
  };

  if (dismissed || suggestions.length === 0) return null;

  return (
    <section aria-label="Who's speaking?" className="mb-8">
      <div className="mb-1 flex flex-wrap items-baseline gap-x-4">
        <h3 className="text-[15px] font-semibold text-foreground">Who's speaking?</h3>
        <span className="ml-auto flex gap-4">
          {!rememberVoices && (
            <button
              type="button"
              className={QUIET}
              onClick={() => setRememberVoices(true)}
              title="Recognise these voices in later meetings"
            >
              Remember voices
            </button>
          )}
          <button type="button" className={QUIET} onClick={() => setDismissed(true)}>
            Hide
          </button>
        </span>
      </div>
      <ul className="divide-y divide-border/60">
        {suggestions.map((s) => (
          <SpeakerRow
            key={s.label}
            suggestion={s}
            color={colors.get(s.label) ?? "text-foreground"}
            onRename={onRename}
            onPlay={onPlay}
            names={names ?? []}
            onStartTyping={loadNames}
          />
        ))}
      </ul>
    </section>
  );
}
