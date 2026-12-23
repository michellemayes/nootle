import { AskDock } from "@/notes/AskDock";

/** The document pane with no meeting open: today's date and a place to ask across meetings. */
export function NotesHome() {
  const today = new Date().toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" });
  return (
    <AskDock>
      <div className="mx-auto w-full max-w-[660px] px-6 pt-4 pb-12 @lg/main:px-12">
        <p className="text-center text-[13px] text-[var(--notes-faint)]">{today}</p>
      </div>
    </AskDock>
  );
}
