import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

const VARIANTS = {
  /** A titled block inside a page or pane. */
  section: "text-sm font-semibold",
  /** A small caps label over a group of rows. */
  eyebrow: "text-xs font-semibold uppercase tracking-wide text-muted-foreground",
} as const;

/** The type scale below PageHeader: every in-page heading uses one of these. */
export function SectionHeading({
  as: Tag = "h3",
  variant = "section",
  className,
  ...props
}: ComponentProps<"h3"> & { as?: "h2" | "h3"; variant?: keyof typeof VARIANTS }) {
  return <Tag className={cn(VARIANTS[variant], className)} {...props} />;
}
