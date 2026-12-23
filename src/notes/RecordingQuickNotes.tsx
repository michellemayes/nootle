import { useEffect, useRef, useState } from "react";
import { useScratchPad } from "@/hooks/useScratchPad";
import { formatMs } from "@/lib/utils";

/** Opens the quick-notes field from anywhere in the recording (the "…" menu, ⌘⇧N). */
export const QUICK_NOTE_EVENT = "nootle:quick-note";

export function openQuickNote() {
  window.dispatchEvent(new Event(QUICK_NOTE_EVENT));
}

/**
 * Timestamped one-liners, kept apart from the notes so they line up with the
 * transcript. Hidden until the first one, or until ⌘⇧N.
 */
export function RecordingQuickNotes({ meetingId, elapsedMs }: { meetingId: string; elapsedMs: number }) {
  const { notes, addNote, deleteNote } = useScratchPad(meetingId);
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const show = () => {
      setOpen(true);
      setTimeout(() => {
        inputRef.current?.focus();
        inputRef.current?.scrollIntoView({ block: "nearest" });
      }, 30);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey && e.shiftKey && e.key.toLowerCase() === "n") {
        e.preventDefault();
        show();
      }
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener(QUICK_NOTE_EVENT, show);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener(QUICK_NOTE_EVENT, show);
    };
  }, []);

  if (!open && notes.length === 0) return null;

  const add = async () => {
    const text = input.trim();
    if (!text) return;
    await addNote(text, elapsedMs);
    setInput("");
  };

  return (
    <section aria-label="Quick notes" className="mt-10">
      <h3 className="mb-2 text-[15px] font-semibold">Quick notes</h3>
      {notes.length > 0 && (
        <ul className="mb-2 space-y-1">
          {notes.map((note) => (
            <li key={note.id} className="group flex items-baseline gap-3 text-[15px] leading-[1.6]">
              <span className="w-12 shrink-0 text-[13px] text-(--notes-faint) tabular-nums">
                {formatMs(note.timestamp_ms)}
              </span>
              <span className="min-w-0 flex-1 break-words">{note.content}</span>
              <button
                type="button"
                onClick={() => deleteNote(note.id)}
                aria-label={`Remove "${note.content}"`}
                className="shrink-0 text-[13px] text-(--notes-faint) opacity-0 transition-opacity group-hover:opacity-100 hover:text-foreground focus-visible:opacity-100"
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
      <label className="flex items-baseline gap-3 text-[15px] leading-[1.6]">
        <span className="w-12 shrink-0 text-[13px] text-(--notes-faint) tabular-nums">{formatMs(elapsedMs)}</span>
        <input
          ref={inputRef}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void add();
            } else if (e.key === "Escape") {
              e.currentTarget.blur();
              if (!input && notes.length === 0) setOpen(false);
            }
          }}
          placeholder="Add a quick note"
          aria-label="Add a timestamped note"
          className="block min-w-0 flex-1 border-0 bg-transparent p-0 text-[15px] leading-[1.6] text-foreground outline-none placeholder:text-(--notes-faint)"
        />
      </label>
    </section>
  );
}
