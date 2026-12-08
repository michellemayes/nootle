import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useCallNames } from "@/hooks/useCallNames";
import { cn } from "@/lib/utils";

/** A speaker's name on a transcript line. Click to rename them across the meeting. */
export function SpeakerName({
  meetingId,
  label,
  onRename,
  className,
}: {
  meetingId: string;
  label: string;
  onRename: (from: string, to: string) => Promise<void>;
  className?: string;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  // Names read off the call window.
  const suggestions = useCallNames(meetingId, draft !== null);

  const save = async (name?: string) => {
    if (draft === null) return;
    setDraft(null);
    const to = (name ?? draft).trim();
    if (!to || to === label) return;
    try {
      await onRename(label, to);
    } catch (err) {
      console.error("Failed to rename speaker:", err);
    }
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
      <Input
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => save()}
        onKeyDown={(e) => {
          if (e.key === "Enter") save();
          if (e.key === "Escape") setDraft(null);
        }}
        aria-label={`Rename ${label}`}
        className={cn("inline-flex h-6 w-32 px-1 py-0 text-sm font-semibold", className)}
        autoFocus
      />
      {suggestions.map((name) => (
        <Button
          key={name}
          variant="outline"
          size="xs"
          // Before the input's blur saves the draft.
          onMouseDown={(e) => {
            e.preventDefault();
            save(name);
          }}
          title={`Seen in the call: rename ${label} to ${name}`}
          className="mr-1.5"
        >
          {name}
        </Button>
      ))}
    </>
  );
}
