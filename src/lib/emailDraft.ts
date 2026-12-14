import { openUrl } from "@tauri-apps/plugin-opener";

/**
 * Email drafts start with a `Subject: <line>` (execute_email in workflows.rs
 * writes them, and so does the Follow-up Email template, sometimes in bold).
 * Returns null if `output` isn't one.
 */
export function parseEmailDraft(output: string | null): { subject: string; body: string } | null {
  const match = output?.trimStart().match(/^\**subject:\**\s*(.+?)\**\s*\n+([\s\S]*)$/i);
  if (!match) return null;
  return { subject: match[1], body: match[2] };
}

/** Opens a new message in the default mail app. */
export function openMailDraft(subject: string, body: string, signature: string) {
  return openUrl(
    `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body + signature)}`,
  ).catch(() => {});
}
