import type { CalendarEvent } from "@/types";

/** A draft email telling everyone invited that the meeting will be recorded,
 * with your consent message as its body. Null when no invitee has an address. */
export function headsUpMailto(event: CalendarEvent, message: string): string | null {
  const to = event.attendee_emails ?? [];
  if (to.length === 0) return null;
  const subject = `${event.title}: heads-up about recording`;
  return `mailto:${to.map(encodeURIComponent).join(",")}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(message)}`;
}
