import { Link, useLocation } from "react-router-dom";
import { BookOpen, CircleHelp, House, Lightbulb, MessageSquare, Mic, Settings, Users, Zap, type LucideIcon } from "lucide-react";
import { useCompactMode } from "@/contexts/CompactModeContext";
import { cn } from "@/lib/utils";

type Section = { to: string; label: string; icon: LucideIcon; match: (p: string) => boolean };

const SECTIONS: Section[] = [
  { to: "/today", label: "Home", icon: House, match: (p) => p === "/" || p === "/today" || p.startsWith("/upcoming/") },
  { to: "/grid", label: "Meetings", icon: Mic, match: (p) => p === "/grid" || p.startsWith("/meeting/") || p === "/recording" },
  { to: "/people", label: "People", icon: Users, match: (p) => p === "/people" },
  { to: "/insights", label: "Insights", icon: Lightbulb, match: (p) => p === "/insights" },
  { to: "/chat", label: "Chat", icon: MessageSquare, match: (p) => p === "/chat" },
  { to: "/knowledge", label: "Knowledge", icon: BookOpen, match: (p) => p === "/knowledge" },
  { to: "/templates", label: "Automations", icon: Zap, match: (p) => p === "/templates" },
];

const FOOTER: Section[] = [
  { to: "/settings", label: "Settings", icon: Settings, match: (p) => p === "/settings" },
  { to: "/help", label: "Help", icon: CircleHelp, match: (p) => p.startsWith("/help") },
];

const ROW =
  "flex items-center gap-2.5 rounded-lg px-3 py-[6px] text-[15px] focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none";

function NavLink({ section, active, className }: { section: Section; active: boolean; className?: string }) {
  const Icon = section.icon;
  return (
    <Link
      to={section.to}
      aria-current={active ? "page" : undefined}
      className={cn(
        ROW,
        active
          ? "bg-[var(--notes-selected)] font-medium text-foreground"
          : "text-foreground/80 hover:bg-black/[0.035] hover:text-foreground dark:hover:bg-white/[0.04]",
        className,
      )}
    >
      <Icon className={cn("size-[17px] shrink-0", active ? "text-primary" : "text-muted-foreground")} strokeWidth={1.75} />
      {section.label}
    </Link>
  );
}

/** The app's sections, always in sight at the top of the list pane. */
export function NavList() {
  const { pathname } = useLocation();
  const { isAutoCompact: narrow } = useCompactMode();
  return (
    <nav aria-label="Library" className="-mx-0 mb-1">
      <h2 className="mx-3 mt-1.5 mb-1 text-[13px] font-semibold text-muted-foreground">Library</h2>
      {SECTIONS.map((s) => (
        <NavLink key={s.to} section={s} active={s.match(pathname) && !(narrow && pathname === "/")} />
      ))}
    </nav>
  );
}

/** Settings and Help, pinned under the list. */
export function NavFooter() {
  const { pathname } = useLocation();
  return (
    <nav aria-label="App" className="flex shrink-0 gap-1 border-t border-black/[0.06] px-2 py-2 dark:border-white/[0.06]">
      {FOOTER.map((s) => (
        <NavLink key={s.to} section={s} active={s.match(pathname)} className="flex-1 text-[14px]" />
      ))}
    </nav>
  );
}
