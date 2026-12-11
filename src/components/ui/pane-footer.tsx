import * as React from "react"

import { cn } from "@/lib/utils"

/** Fixed-height bar pinned to the bottom of a pane, so footers in side-by-side panes share one top edge. */
function PaneFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="pane-footer"
      className={cn("relative flex h-15 shrink-0 items-center gap-2 border-t px-3", className)}
      {...props}
    />
  )
}

export { PaneFooter }
