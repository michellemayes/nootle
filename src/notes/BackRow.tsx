import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router-dom";
import { ChevronLeft } from "lucide-react";

const ACTIONS_ID = "notes-doc-actions";

/** The "‹ Meetings" link that returns to the list when only one pane fits. */
export function BackRow() {
  return (
    <Link
      to="/"
      className="inline-flex items-center gap-0.5 rounded-md py-1 pr-2 text-[15px] text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
    >
      <ChevronLeft className="size-4" strokeWidth={1.8} />
      Meetings
    </Link>
  );
}

/** The right end of the document pane's top row, where a document puts its one "…" menu. */
export function NotesDocActionsSlot() {
  return <div id={ACTIONS_ID} className="ml-auto flex min-w-0 items-center justify-end gap-1" />;
}

/** Renders `children` into the document pane's top row (see NotesDocActionsSlot). */
export function NotesDocActions({ children }: { children: ReactNode }) {
  const [target, setTarget] = useState<HTMLElement | null>(null);
  useEffect(() => setTarget(document.getElementById(ACTIONS_ID)), []);
  return target ? createPortal(children, target) : null;
}
