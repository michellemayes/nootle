import type { ReactNode } from "react";

/** A labelled field in a dialog form. */
export function FormField({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <div>
      <label className="text-sm font-medium mb-1.5 block">{label}</label>
      {children}
    </div>
  );
}
