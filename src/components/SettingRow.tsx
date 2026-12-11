import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

/** One setting: its name and an optional short note on the left, its control on the right. */
export function SettingRow({
  label,
  description,
  control,
  children,
  nested = false,
  className,
}: {
  label: ReactNode;
  description?: ReactNode;
  control?: ReactNode;
  /** Shown under the row, such as options that only apply while it's on. */
  children?: ReactNode;
  /** Indented under the setting it depends on. */
  nested?: boolean;
  className?: string;
}) {
  return (
    <div className={cn(nested && "ml-4 border-l pl-4", className)}>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="min-w-0 flex-1 basis-48">
          <div className="flex items-center gap-2 text-sm font-medium">{label}</div>
          {description && <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>}
        </div>
        {control && <div className="flex shrink-0 items-center gap-2">{control}</div>}
      </div>
      {children}
    </div>
  );
}
