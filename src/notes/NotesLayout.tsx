import { Suspense, useCallback, useEffect, useState, type ReactNode } from "react";
import { PanelLeft } from "lucide-react";
import { Outlet, useLocation, useNavigate } from "react-router-dom";
import { useCompactMode } from "@/contexts/CompactModeContext";
import { NotesListPane, SIDEBAR_TOGGLE_CLASS } from "@/notes/NotesListPane";
import { cn } from "@/lib/utils";
import { BackRow, NotesDocActionsSlot } from "@/notes/BackRow";
import { NotesListProvider } from "@/notes/NotesListContext";

export const FOCUS_ASK_EVENT = "nootle:focus-ask";

function hasAskDock(pathname: string, narrow: boolean) {
  return (
    pathname.startsWith("/meeting/") ||
    pathname === "/recording" ||
    pathname === "/today" ||
    pathname === "/grid" ||
    (pathname === "/" && !narrow)
  );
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

const LIST_HIDDEN_KEY = "notes_list_hidden";

/** Whether the list pane is hidden on a wide window, remembered across launches; ⌘\ toggles it. */
function useListHidden() {
  const [hidden, setHidden] = useState(() => {
    try {
      return localStorage.getItem(LIST_HIDDEN_KEY) === "true";
    } catch {
      return false;
    }
  });
  const toggle = useCallback(() => {
    setHidden((prev) => {
      try {
        localStorage.setItem(LIST_HIDDEN_KEY, String(!prev));
      } catch {}
      return !prev;
    });
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey || e.key !== "\\") return;
      e.preventDefault();
      toggle();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toggle]);
  return [hidden, toggle] as const;
}

/** Two panes like a notes app: meetings on the left, the open document on the right. One at a time when narrow. */
export function NotesLayout({ overlays }: { overlays: ReactNode }) {
  const { isAutoCompact: narrow } = useCompactMode();
  const { pathname } = useLocation();
  const [listHidden, toggleList] = useListHidden();
  useFocusAsk(narrow);

  const showList = narrow ? pathname === "/" : !listHidden;
  const showDoc = !narrow || pathname !== "/";

  return (
    <NotesListProvider>
    <div className="flex h-full bg-background text-[15px] text-foreground">
      {showList && (
        <NotesListPane
          className={narrow ? "flex-1 bg-background" : "w-[280px] max-w-[45%] shrink-0 lg:w-[300px]"}
          onHide={narrow ? undefined : toggleList}
        />
      )}
      {showDoc && (
        <main className="@container/main relative flex min-w-0 flex-1 flex-col overflow-hidden bg-background">
          <div
            data-tauri-drag-region
            className={cn("flex h-11 shrink-0 items-center gap-1 px-3 @lg/main:px-4", !showList && "pl-[78px] @lg/main:pl-[78px]")}
          >
            {!narrow && listHidden && (
              <button type="button" onClick={toggleList} aria-label="Show sidebar" title="Show sidebar (⌘\)" className={SIDEBAR_TOGGLE_CLASS}>
                <PanelLeft className="size-[17px]" strokeWidth={1.75} />
              </button>
            )}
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
    </NotesListProvider>
  );
}
