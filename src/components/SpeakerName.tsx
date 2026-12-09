import { useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useCallNames } from "@/hooks/useCallNames";
import { cn } from "@/lib/utils";

/** Renames `label` to `name`, unless it's blank or unchanged. */
export async function renameIfChanged(
  label: string,
  name: string | null,
  onRename: (from: string, to: string) => Promise<void>,
) {
  const to = name?.trim();
  if (!to || to === label) return;
  try {
    await onRename(label, to);
  } catch (err) {
    console.error("Failed to rename speaker:", err);
  }
}

/** The text box for naming a speaker. Enter or leaving it saves, Escape
 * cancels (`onDone(null)`); `names` are offered as you type. */
export function SpeakerNameInput({
  label,
  value,
  onChange,
  onDone,
  names,
  className,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  onDone: (name: string | null) => void;
  names?: string[];
  className?: string;
}) {
  const listId = useId();
  // Escape unmounts the box, which also blurs it: only the first counts.
  const finished = useRef(false);
  const finish = (name: string | null) => {
    if (finished.current) return;
    finished.current = true;
    onDone(name);
  };
  return (
    <>
      <Input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onBlur={() => finish(value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") finish(value);
          if (e.key === "Escape") finish(null);
        }}
        list={names?.length ? listId : undefined}
        aria-label={`Rename ${label}`}
        className={cn("inline-flex h-6 w-32 px-1 py-0 text-sm font-semibold", className)}
        autoFocus
      />
      {!!names?.length && (
        <datalist id={listId}>
          {names.map((n) => (
            <option key={n} value={n} />
          ))}
        </datalist>
      )}
    </>
  );
}

/** A speaker's name on a transcript line. Click to rename them across the meeting. */
export function SpeakerName({
  meetingId,
  label,
  onRename,
  suggestions: likely,
  className,
}: {
  meetingId: string;
  label: string;
  onRename: (from: string, to: string) => Promise<void>;
  /** Who this speaker probably is, best first. */
  suggestions?: string[];
  className?: string;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  // Without better guesses, the names read off the call window.
  const callNames = useCallNames(meetingId, draft !== null && !likely?.length);
  const suggestions = likely?.length ? likely : callNames;

  const finish = (name: string | null) => {
    setDraft(null);
    renameIfChanged(label, name, onRename);
  };

  if (draft === null) {
    return (
      <button
        type="button"
        onClick={() => setDraft(label)}
        onDoubleClick={(e) => e.stopPropagation()}
        title={`Rename ${label} everywhere in this meeting`}
        className={cn(
          "rounded-sm font-semibold hover:underline decoration-dotted underline-offset-2",
          className,
        )}
      >
        {label}:
      </button>
    );
  }

  return (
    <>
      <SpeakerNameInput label={label} value={draft} onChange={setDraft} onDone={finish} className={className} />
      {suggestions.map((name) => (
        <Button
          key={name}
          variant="outline"
          size="xs"
          // Before the input's blur saves the draft.
          onMouseDown={(e) => {
            e.preventDefault();
            finish(name);
          }}
          title={`Rename ${label} to ${name}`}
          className="mr-1.5"
        >
          {name}
        </Button>
      ))}
    </>
  );
}
