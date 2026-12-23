import type { KeyboardEvent, ReactNode } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from "@/components/ui/context-menu";
import { formatMinutes, relativeWhen } from "@/lib/momentum";
import { cn } from "@/lib/utils";
import type { Meeting } from "@/types";

export function formatMeetingDuration(start: string, end: string | null): string {
  if (!end) return "In progress";
  return formatMinutes(Math.floor((new Date(end).getTime() - new Date(start).getTime()) / 60000));
}

/** Cards and rows act as links: focusable, and Enter opens them like a click. */
export function meetingLinkProps(meeting: Meeting, open: () => void) {
  return {
    role: "link",
    tabIndex: 0,
    "aria-label": meeting.title,
    onClick: open,
    onKeyDown: (e: KeyboardEvent<HTMLElement>) => {
      if (e.key === "Enter" && e.target === e.currentTarget) {
        e.preventDefault();
        open();
      }
    },
  };
}

/**
 * One meeting in the library's grid view: title, when and how long, its
 * labels, an actions button and a right-click menu. The library decides what
 * goes in each slot.
 */
export function MeetingGridCard({
  meeting,
  onOpen,
  status,
  actions,
  labels,
  menu,
  className,
  contentClassName,
  titleClassName,
  metaClassName,
  menuClassName,
}: {
  meeting: Meeting;
  onOpen: () => void;
  status?: ReactNode;
  actions: ReactNode;
  labels: ReactNode;
  menu: ReactNode;
  className?: string;
  contentClassName?: string;
  titleClassName?: string;
  metaClassName?: string;
  menuClassName?: string;
}) {
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <div>
          <Card
            {...meetingLinkProps(meeting, onOpen)}
            className={cn(
              "group h-full cursor-pointer transition-colors hover:bg-accent/30 outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
              className,
            )}
          >
            <CardContent className={cn("space-y-3", contentClassName)}>
              <div className="flex items-start justify-between gap-2">
                <h3 className={cn("font-medium leading-snug line-clamp-2", titleClassName)}>{meeting.title}</h3>
                <div className="flex items-center gap-1 shrink-0">
                  {status}
                  {actions}
                </div>
              </div>
              <div className={cn("flex items-center gap-3 text-xs text-muted-foreground", metaClassName)}>
                <span>{relativeWhen(meeting.start_time)}</span>
                <span>·</span>
                <span>{formatMeetingDuration(meeting.start_time, meeting.end_time)}</span>
              </div>
              {labels && <div onClick={(e) => e.stopPropagation()}>{labels}</div>}
            </CardContent>
          </Card>
        </div>
      </ContextMenuTrigger>
      <ContextMenuContent className={menuClassName}>{menu}</ContextMenuContent>
    </ContextMenu>
  );
}
