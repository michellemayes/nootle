import { NavLink, useNavigate } from "react-router-dom";
import { Separator } from "@/components/ui/separator";
import { cn } from "@/lib/utils";
import { useTheme } from "@/hooks/useTheme";
import { useAppVersion } from "@/hooks/useAppVersion";
import { useGlobalLLMSelection } from "@/contexts/LLMSelectionContext";
import { useCompactMode } from "@/contexts/CompactModeContext";
import { Popover, PopoverTrigger, PopoverContent } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { NootleLogo } from "@/components/NootleLogo";
import { Circle, Moon, Sun, Bot, PanelLeftClose, PanelLeftOpen, Search, MessageCircleQuestion, Megaphone } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { navItems } from "@/lib/navigation";
import { Kbd } from "@/components/Kbd";
import { useIsRecording } from "@/hooks/useRecording";
import { toggleCommandPalette } from "@/components/CommandPalette";
import { PlanChip } from "@/components/PlanChip";
import { useUnseenWhatsNew } from "@/lib/whatsNew";
import { toggleGlobalChat } from "@/components/GlobalChatPanel";

/** One sidebar row: nav links and the quick actions above them share it, so their icons and labels line up. */
const NAV_ROW = "flex w-full items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors";

/** The quieter, smaller rows in the sidebar's footer, icons still on the nav's column. */
const FOOTER_ROW = "flex w-full min-w-0 items-center gap-3 rounded-md px-3 py-1.5 text-xs transition-colors";

const quickActions: { label: string; keys: string; icon: LucideIcon; onClick: () => void }[] = [
  { label: "Search", keys: "⌘K", icon: Search, onClick: toggleCommandPalette },
  { label: "Ask anything", keys: "⌘J", icon: MessageCircleQuestion, onClick: toggleGlobalChat },
];

export function Sidebar() {
  const navigate = useNavigate();
  const isRecording = useIsRecording();
  const { theme, toggleTheme } = useTheme();
  const version = useAppVersion();
  const hasNews = useUnseenWhatsNew().length > 0;
  const { selectedProvider, selectedModel, providers, models, filteredModels, changeProvider, setSelectedModel } = useGlobalLLMSelection();
  const { isCompact, isAutoCompact, toggleCollapsed } = useCompactMode();

  return (
    <aside
      className={cn("flex flex-col bg-sidebar backdrop-blur-xl backdrop-saturate-[1.8] border-r border-sidebar-border transition-[width] duration-200 ease-out", isCompact ? "w-12" : "w-60")}
    >
      {/* Window drag handle. The static logo and name ignore clicks so they reach it; when collapsed by hand, the logo is the expand button. */}
      <div data-tauri-drag-region className={cn("flex items-center pt-10", isCompact ? "justify-center px-2 pb-3" : "gap-2 px-5 pb-4")}>
        {isCompact && !isAutoCompact ? (
          <Button variant="ghost" size="icon-sm" onClick={toggleCollapsed} title="Expand sidebar" className="group/expand grid place-items-center text-muted-foreground">
            <NootleLogo className="col-start-1 row-start-1 size-8 text-primary transition-opacity duration-150 group-hover/expand:opacity-0 group-focus-visible/expand:opacity-0" />
            <PanelLeftOpen className="col-start-1 row-start-1 size-4 opacity-0 transition-opacity duration-150 group-hover/expand:opacity-100 group-focus-visible/expand:opacity-100" />
          </Button>
        ) : (
          <NootleLogo className="pointer-events-none size-8 shrink-0 text-primary" aria-label="Nootle" />
        )}
        {!isCompact && (
          <>
            <span className="pointer-events-none text-lg font-semibold tracking-tight">Nootle</span>
            <Button variant="ghost" size="icon-sm" onClick={toggleCollapsed} title="Collapse sidebar" className="ml-auto text-muted-foreground">
              <PanelLeftClose />
            </Button>
          </>
        )}
      </div>

      <div className={cn("flex flex-col gap-1 pb-3", isCompact ? "items-center px-2" : "px-3")}>
        <Button
          variant={isRecording ? "ghost" : "default"}
          size={isCompact ? "icon-sm" : "default"}
          className={cn(
            !isCompact && "mb-1 w-full justify-start gap-2",
            isRecording && "bg-destructive/10 text-destructive hover:bg-destructive/15 hover:text-destructive",
          )}
          onClick={() => navigate("/recording")}
          title={isRecording ? "Back to recording" : "New recording (⌘N)"}
        >
          {isRecording ? <LiveDot /> : <Circle />}
          {!isCompact && (isRecording ? "Back to recording" : "New recording")}
          {!isCompact && !isRecording && (
            <Kbd onSolid className="ml-auto">⌘N</Kbd>
          )}
        </Button>
        {quickActions.map((action) =>
          isCompact ? (
            <Button
              key={action.label}
              variant="ghost"
              size="icon-sm"
              onClick={action.onClick}
              title={`${action.label} (${action.keys})`}
              className="text-muted-foreground"
            >
              <action.icon />
            </Button>
          ) : (
            <button
              key={action.label}
              type="button"
              onClick={action.onClick}
              title={`${action.label} (${action.keys})`}
              className={cn(NAV_ROW, "text-muted-foreground hover:bg-accent/50 hover:text-foreground")}
            >
              <action.icon className="size-4 shrink-0" />
              <span className="flex-1 truncate text-left">{action.label}</span>
              <Kbd>{action.keys}</Kbd>
            </button>
          ),
        )}
      </div>

      <Separator />

      {/* Navigation */}
      <nav className={cn("flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto py-3", isCompact ? "items-center px-2" : "px-3")}>
        {navItems.map((item, i) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.to === "/"}
            title={`${item.label} (⌘${i + 1})`}
            className={({ isActive }) =>
              cn(
                "flex items-center rounded-md transition-colors",
                isCompact ? "size-8 justify-center" : NAV_ROW,
                isActive
                  ? "bg-accent text-accent-foreground"
                  : "text-muted-foreground hover:bg-accent/50 hover:text-foreground",
              )
            }
          >
            <item.icon className="h-4 w-4 shrink-0" />
            {!isCompact && item.label}
          </NavLink>
        ))}
      </nav>

      {isCompact && <PlanChip compact />}

      {!isCompact && (
        <div className="flex flex-col gap-0.5 px-3 pb-3">
          <Popover>
            <PopoverTrigger asChild>
              <button type="button" className={cn(FOOTER_ROW, "text-muted-foreground hover:bg-accent/50 hover:text-foreground")}>
                <Bot className="size-4 shrink-0" />
                <span className="truncate">
                  {selectedModel
                    ? models.find((m) => m.id === selectedModel)?.name ?? selectedModel
                    : "No model selected"}
                </span>
              </button>
            </PopoverTrigger>
            <PopoverContent side="top" align="start" className="w-56 p-2">
              <div className="space-y-2">
                <Select
                  size="xs"
                  containerClassName="w-full"
                  value={selectedProvider}
                  onChange={(e) => changeProvider(e.target.value)}
                  aria-label="LLM provider"
                >
                  <option value="">Provider</option>
                  {providers.map((p) => (
                    <option key={p} value={p}>{p}</option>
                  ))}
                </Select>
                <Select
                  size="xs"
                  containerClassName="w-full"
                  value={selectedModel}
                  onChange={(e) => setSelectedModel(e.target.value)}
                  aria-label="LLM model"
                >
                  <option value="">Model</option>
                  {filteredModels.map((m) => (
                    <option key={m.id} value={m.id}>{m.name}</option>
                  ))}
                </Select>
              </div>
            </PopoverContent>
          </Popover>
          <PlanChip className={FOOTER_ROW} />
          <div className="flex items-center gap-1">
            <NavLink
              to="/whats-new"
              title="What's new"
              className={({ isActive }) =>
                cn(FOOTER_ROW, "w-auto", isActive ? "text-foreground" : "text-muted-foreground hover:bg-accent/50 hover:text-foreground")
              }
            >
              <span className="relative shrink-0">
                <Megaphone className="size-4" />
                {hasNews && <span className="absolute -right-0.5 -top-0.5 size-1.5 rounded-full bg-primary" />}
              </span>
              v{version}
              {hasNews && <span className="sr-only">New features</span>}
            </NavLink>
            <Button
              variant="ghost"
              size="icon-sm"
              className="ml-auto text-muted-foreground"
              onClick={toggleTheme}
              title={theme === "light" ? "Switch to dark mode" : "Switch to light mode"}
            >
              {theme === "light" ? <Moon /> : <Sun />}
            </Button>
          </div>
        </div>
      )}
    </aside>
  );
}

function LiveDot() {
  return (
    <span className="relative flex size-2.5 shrink-0">
      <span className="absolute inset-0 animate-ping rounded-full bg-destructive opacity-60 motion-reduce:animate-none" />
      <span className="relative size-2.5 rounded-full bg-destructive" />
    </span>
  );
}
