"use client";

import { CopyIcon, useCopy } from "@/components/CopyCommand";

export function CopyField({ value, label }: { value: string; label: string }) {
  const [copied, copy] = useCopy(value);

  return (
    <div className="flex items-center gap-2 rounded-xl border border-[var(--color-border)] bg-[var(--color-bg)] pl-4 pr-1.5 py-1.5">
      <code className="flex-1 min-w-0 overflow-x-auto whitespace-nowrap font-mono text-sm text-[var(--color-text)] select-all [scrollbar-width:none]">
        {value}
      </code>
      <button
        type="button"
        onClick={copy}
        aria-label={copied ? "Copied" : label}
        className="shrink-0 inline-flex items-center justify-center w-8 h-8 rounded-lg text-[var(--color-text-secondary)] hover:text-[var(--color-text)] hover:bg-[var(--color-surface-elevated)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)]"
      >
        <CopyIcon copied={copied} checkClassName="text-[var(--color-emerald)]" />
      </button>
      <span role="status" className="sr-only">
        {copied ? "Copied to clipboard" : ""}
      </span>
    </div>
  );
}
