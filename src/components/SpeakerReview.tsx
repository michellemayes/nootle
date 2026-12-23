import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  AtSign,
  AudioLines,
  CalendarDays,
  ChevronDown,
  MessageCircle,
  Pencil,
  Play,
  Users,
  Video,
  X,
  type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { SpeakerNameInput, renameIfChanged } from "@/components/SpeakerName";
import { Switch } from "@/components/ui/switch";
import { useBooleanSetting } from "@/hooks/useBooleanSetting";
import { cn } from "@/lib/utils";
import type { SpeakerCandidate, SpeakerClue, SpeakerSuggestion } from "@/types";

const CLUES: Record<SpeakerClue, { icon: LucideIcon; text: string }> = {
  introduced: { icon: MessageCircle, text: "Introduced themselves" },
  voice: { icon: AudioLines, text: "Sounds like them" },
  addressed: { icon: AtSign, text: "Called by name" },
  call: { icon: Video, text: "In the call" },
  calendar: { icon: CalendarDays, text: "Invited" },
};
/** A guess this sure is offered as the one-click answer. */
const LIKELY = 0.6;
const SHOWN_CANDIDATES = 3;

/** "Who's speaking?": each unnamed speaker with a line of theirs and the
 * names they're most likely to be, so naming them is one click. */
export function SpeakerReview({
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
  const [open, setOpen] = useState(true);
  const [dismissed, setDismissed] = useState(false);
  const [rememberVoices, setRememberVoices] = useBooleanSetting("remember_voices", false);
  // Names to type ahead, fetched the first time someone types one.
  const [names, setNames] = useState<string[] | null>(null);
  const loadNames = () => {
    if (names) return;
    setNames([]);
    invoke<string[]>("list_speaker_names").then((n) => setNames(n ?? [])).catch(() => {});
  };

  if (dismissed || suggestions.length === 0) return null;

  return (
    <section aria-label="Who's speaking?" className="flex max-h-[45%] min-h-0 shrink-0 flex-col border-b bg-muted/40">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-5 py-2">
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          className="flex min-w-0 items-center gap-2 text-sm font-medium"
        >
          <Users className="h-4 w-4 shrink-0 text-muted-foreground" />
          <span className="truncate">Who's speaking?</span>
          <span className="rounded-full bg-primary/10 px-1.5 text-xs tabular-nums text-primary">
            {suggestions.length}
          </span>
          <ChevronDown
            className={cn("h-4 w-4 shrink-0 text-muted-foreground transition-transform", !open && "-rotate-90")}
          />
        </button>
        <div className="ml-auto flex items-center gap-2">
          {!rememberVoices && (
            <label className="flex items-center gap-2 text-xs text-muted-foreground">
              Remember voices
              <Switch
                checked={rememberVoices}
                onCheckedChange={setRememberVoices}
                aria-label="Remember voices"
              />
            </label>
          )}
          <Button variant="ghost" size="icon-xs" onClick={() => setDismissed(true)} aria-label="Dismiss">
            <X />
          </Button>
        </div>
      </div>
      {open && (
        <ul className="max-h-64 min-h-0 flex-1 divide-y divide-border/60 overflow-y-auto px-5 pb-1">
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
      )}
    </section>
  );
}

export function SpeakerRow({
  suggestion: s,
  color,
  onRename,
  onPlay,
  names,
  onStartTyping,
}: {
  suggestion: SpeakerSuggestion;
  color: string;
  onRename: (from: string, to: string) => Promise<void>;
  onPlay?: (ms: number) => void;
  names: string[];
  onStartTyping: () => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const candidates = s.candidates.slice(0, SHOWN_CANDIDATES);

  const finish = (name: string | null) => {
    setDraft(null);
    renameIfChanged(s.label, name, onRename);
  };

  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1.5 py-2 text-sm">
      <div className="flex shrink-0 items-center gap-1.5 @lg/main:w-32">
        <span className={cn("size-2 shrink-0 rounded-full bg-current", color)} />
        <span className={cn("truncate font-semibold", color)}>{s.label}</span>
        {onPlay && (
          <Button
            variant="ghost"
            size="icon-xs"
            onClick={() => onPlay(s.quote_ms)}
            aria-label={`Play ${s.label}`}
            title={`Hear ${s.label}`}
          >
            <Play />
          </Button>
        )}
      </div>
      <p className="min-w-0 flex-1 basis-40 truncate text-muted-foreground" title={s.quote}>
        “{s.quote}”
      </p>
      <div className="flex flex-wrap items-center gap-1.5">
        {draft === null ? (
          <>
            {candidates.map((c, i) => (
              <CandidateButton
                key={c.name}
                candidate={c}
                primary={i === 0 && c.confidence >= LIKELY}
                onPick={() => finish(c.name)}
              />
            ))}
            <Button
              variant="ghost"
              size="xs"
              onClick={() => {
                onStartTyping();
                setDraft("");
              }}
              aria-label={`Type a name for ${s.label}`}
              className="text-muted-foreground"
            >
              <Pencil />
              {candidates.length === 0 && "Name"}
            </Button>
          </>
        ) : (
          <SpeakerNameInput
            label={s.label}
            value={draft}
            onChange={setDraft}
            onDone={finish}
            names={names}
            className="w-40 font-normal"
          />
        )}
      </div>
    </li>
  );
}

function CandidateButton({
  candidate: c,
  primary,
  onPick,
}: {
  candidate: SpeakerCandidate;
  primary: boolean;
  onPick: () => void;
}) {
  const Icon = CLUES[c.reasons[0]]?.icon ?? Users;
  return (
    <Button
      variant={primary ? "default" : "outline"}
      size="xs"
      onClick={onPick}
      title={`${c.reasons.map((r) => CLUES[r]?.text).filter(Boolean).join(" · ")} · ${Math.round(c.confidence * 100)}%`}
      className="max-w-48"
    >
      <Icon />
      <span className="truncate">{c.name}</span>
    </Button>
  );
}
