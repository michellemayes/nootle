import type { ReactNode, Ref } from "react";
import { Search, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

/** The one search box: icon, clear button, and Escape to clear. */
export function SearchField({
  value,
  onChange,
  placeholder,
  label,
  hint,
  size = "default",
  inputRef,
  className,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  label?: string;
  /** Shown at the right while the field is empty, e.g. a shortcut. */
  hint?: ReactNode;
  size?: "default" | "sm";
  inputRef?: Ref<HTMLInputElement>;
  className?: string;
}) {
  const sm = size === "sm";
  return (
    <div className={cn("relative min-w-0 flex-1", className)}>
      <Search
        className={cn(
          "pointer-events-none absolute top-1/2 -translate-y-1/2 text-muted-foreground",
          sm ? "left-2.5 h-3.5 w-3.5" : "left-3 h-4 w-4",
        )}
      />
      <Input
        ref={inputRef}
        type="search"
        value={value}
        placeholder={placeholder}
        aria-label={label ?? placeholder}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== "Escape") return;
          if (value) {
            e.preventDefault();
            e.stopPropagation();
            onChange("");
          } else {
            e.currentTarget.blur();
          }
        }}
        className={cn(
          "[&::-webkit-search-cancel-button]:hidden",
          sm ? "h-8 pr-8 pl-8 text-sm" : "pr-9 pl-9",
        )}
      />
      {value ? (
        <button
          type="button"
          onClick={() => onChange("")}
          aria-label="Clear search"
          className={cn(
            "absolute top-1/2 -translate-y-1/2 rounded-sm p-0.5 text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none",
            sm ? "right-2" : "right-2.5",
          )}
        >
          <X className={sm ? "h-3.5 w-3.5" : "h-4 w-4"} />
        </button>
      ) : (
        hint && <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2">{hint}</span>
      )}
    </div>
  );
}
