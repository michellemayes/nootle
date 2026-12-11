import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

interface EmptyStateProps {
  icon: LucideIcon;
  title?: string;
  description?: ReactNode;
  /** A primary action button, rendered under the description. */
  action?: ReactNode;
  /** `page` fills the viewport; `panel` suits tabs and side panels. */
  size?: "page" | "panel";
  className?: string;
}

/** The "nothing here yet" block, sized consistently wherever it appears. */
export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  size = "page",
  className,
}: EmptyStateProps) {
  const isPage = size === "page";

  return (
    <div
      className={cn(
        "flex flex-1 flex-col items-center justify-center gap-3 text-center",
        isPage ? "p-12" : "p-8",
        className,
      )}
    >
      <div
        className={cn(
          "flex items-center justify-center rounded-xl bg-muted text-muted-foreground",
          isPage ? "mb-1 size-12" : "size-10",
        )}
      >
        <Icon className={isPage ? "size-6" : "size-5"} />
      </div>
      {title && (
        <h2 className={cn("font-semibold tracking-tight", isPage ? "text-lg" : "text-base")}>{title}</h2>
      )}
      {description && <p className="max-w-sm text-sm text-balance text-muted-foreground">{description}</p>}
      {action && <div className="mt-1">{action}</div>}
    </div>
  );
}
