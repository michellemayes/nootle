import { Suspense, useEffect, type ReactNode } from "react";
import { Outlet, useLocation, useNavigate } from "react-router-dom";
import { useCompactMode } from "@/contexts/CompactModeContext";
import { NotesListPane } from "@/notes/NotesListPane";
import { BackRow, NotesDocActionsSlot } from "@/notes/BackRow";

export const FOCUS_ASK_EVENT = "nootle:focus-ask";

function hasAskDock(pathname: string, narrow: boolean) {
  return pathname.startsWith("/meeting/") || (pathname === "/" && !narrow);
}

/**
 * ⌘J (and anything that used to open the floating Ask panel) focuses the
 * document's Ask field, opening the all-meetings one when the current page
 * has none.
 */
function useFocusAsk(narrow: boolean) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  useEffect(() => {
    const focus = () => {
      if (hasAskDock(pathname, narrow)) {
        window.dispatchEvent(new Event(FOCUS_ASK_EVENT));
        return;
      }
      if (narrow) {
        navigate("/chat");
        return;
      }
      navigate("/");
      let tries = 0;
      const retry = () => {
        window.dispatchEvent(new Event(FOCUS_ASK_EVENT));
        const el = document.activeElement;
        if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) && ++tries < 20) {
          setTimeout(retry, 50);
        }
      };
      setTimeout(retry, 0);
    };
    const onKey = (e: KeyboardEvent) => {
      if (!e.metaKey || e.altKey || e.ctrlKey || e.shiftKey || e.key.toLowerCase() !== "j") return;
      e.preventDefault();
      focus();
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("nootle:toggle-global-chat", focus);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("nootle:toggle-global-chat", focus);
    };
  }, [pathname, narrow, navigate]);
}

/** Two panes like a notes app: meetings on the left, the open document on the right. One at a time when narrow. */
export function NotesLayout({ overlays }: { overlays: ReactNode }) {
  const { isAutoCompact: narrow } = useCompactMode();
  const { pathname } = useLocation();
  useFocusAsk(narrow);

  const showList = !narrow || pathname === "/";
  const showDoc = !narrow || pathname !== "/";

  return (
    <div className="flex h-full bg-background text-[15px] text-foreground">
      {showList && <NotesListPane className={narrow ? "flex-1 bg-background" : "w-[280px] shrink-0 lg:w-[300px]"} />}
      {showDoc && (
        <main className="@container/main relative flex min-w-0 flex-1 flex-col overflow-hidden bg-background">
          <div data-tauri-drag-region className="flex h-11 shrink-0 items-center px-3 @lg/main:px-4">
            {narrow && <BackRow />}
            <NotesDocActionsSlot />
          </div>
          <Suspense fallback={null}>
            <Outlet />
          </Suspense>
        </main>
      )}
      {overlays}
    </div>
  );
}
