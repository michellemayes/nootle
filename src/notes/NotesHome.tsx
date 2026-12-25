import { Navigate, useLocation } from "react-router-dom";
import { useMeetings } from "@/hooks/useMeetings";
import { useCompactMode } from "@/contexts/CompactModeContext";
import { prefersMeetingGrid } from "@/notes/meetingView";
import { AskDock } from "@/notes/AskDock";
import { HomeDigest, HomeStats } from "@/notes/HomeDigest";
import { HomeInspector } from "@/notes/HomeInspector";

/** The document pane with no meeting open: today's date, the day read back, and a place to ask across meetings. */
export function NotesHome() {
  const { meetings, loading } = useMeetings();
  const { pathname } = useLocation();
  const { isAutoCompact: narrow } = useCompactMode();
  const today = new Date().toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" });
  if (pathname === "/" && !narrow && prefersMeetingGrid()) return <Navigate to="/grid" replace />;
  return (
    <div className="flex min-h-0 min-w-0 flex-1">
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
    <AskDock>
      <div className="mx-auto w-full max-w-[660px] px-6 pt-4 pb-12 @lg/main:px-12">
        <p className="text-center text-[13px] text-[var(--notes-faint)]">{today}</p>
        {!loading && <HomeStats meetings={meetings} />}
        {!loading && <HomeDigest meetings={meetings} />}
      </div>
    </AskDock>
    </div>
    {!narrow && <HomeInspector />}
    </div>
  );
}
