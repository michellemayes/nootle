import * as React from "react"
import { ChevronDown, type LucideIcon } from "lucide-react"
import { cva, type VariantProps } from "class-variance-authority"

import { cn } from "@/lib/utils"

const selectVariants = cva(
  "min-w-0 flex-1 appearance-none truncate rounded-md border border-input bg-transparent text-foreground shadow-xs outline-none transition-[color,box-shadow] dark:bg-input/30 focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px] disabled:cursor-not-allowed disabled:opacity-50 [&>option]:bg-popover [&>option]:text-popover-foreground",
  {
    variants: {
      size: {
        default: "h-9 pl-3 pr-8 text-sm",
        sm: "h-8 pl-2.5 pr-7 text-sm",
        xs: "h-7 pl-2 pr-6 text-xs",
      },
      withIcon: {
        true: "",
      },
    },
    compoundVariants: [
      { withIcon: true, size: "default", className: "pl-8" },
      { withIcon: true, size: "sm", className: "pl-7" },
      { withIcon: true, size: "xs", className: "pl-6" },
    ],
    defaultVariants: {
      size: "default",
    },
  }
)

/**
 * Native `<select>` styled to match `Input`. Width comes from the wrapper, so
 * pass layout classes (`w-full`, `flex-1`, `w-40`) as `containerClassName`.
 * `icon` renders inside the field so it reads as part of the dropdown.
 */
function Select({
  className,
  containerClassName,
  size = "default",
  icon: Icon,
  children,
  ...props
}: Omit<React.ComponentProps<"select">, "size"> &
  Omit<VariantProps<typeof selectVariants>, "withIcon"> & {
    containerClassName?: string
    icon?: LucideIcon
  }) {
  return (
    <div
      className={cn(
        "relative inline-flex min-w-0 max-w-full shrink-0 items-center",
        containerClassName
      )}
    >
      {Icon && (
        <Icon
          aria-hidden
          className={cn(
            "pointer-events-none absolute text-muted-foreground",
            size === "xs" ? "left-2 size-3" : size === "sm" ? "left-2.5 size-3.5" : "left-3 size-3.5"
          )}
        />
      )}
      <select
        data-slot="select"
        className={cn(selectVariants({ size, withIcon: !!Icon }), className)}
        {...props}
      >
        {children}
      </select>
      <ChevronDown
        aria-hidden
        className={cn(
          "pointer-events-none absolute text-muted-foreground opacity-60",
          size === "xs" ? "right-1.5 size-3" : "right-2.5 size-3.5"
        )}
      />
    </div>
  )
}

export { Select, selectVariants }
