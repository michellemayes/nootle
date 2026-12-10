import { useSyncExternalStore } from "react";
import data from "@/whats-new.json";

export interface WhatsNewEntry {
  id: string;
  date: string;
  title: string;
  body: string;
  prs: number[];
  /** In-app route where the feature lives. */
  to?: string;
}

/** Newest first. scripts/checks/whats-new.test.mjs keeps it in step with every feat commit. */
export const whatsNewEntries: WhatsNewEntry[] = data.entries;

const SEEN_KEY = "whats_new_seen";
const listeners = new Set<() => void>();

let seen = localStorage.getItem(SEEN_KEY);

/**
 * Entries newer than the last one seen. With nothing stored, this is an
 * install from before What's new existed, so all of it is new. A stored id
 * that's no longer listed counts as having seen everything.
 */
function unseenFor(seenId: string | null): WhatsNewEntry[] {
  if (seenId === null) return whatsNewEntries;
  const i = whatsNewEntries.findIndex((e) => e.id === seenId);
  return i === -1 ? [] : whatsNewEntries.slice(0, i);
}

let unseen = unseenFor(seen);

export function markWhatsNewSeen() {
  const newest = whatsNewEntries[0]?.id;
  if (!newest || seen === newest) return;
  localStorage.setItem(SEEN_KEY, newest);
  seen = newest;
  unseen = [];
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Entries the user hasn't seen yet, newest first. */
export function useUnseenWhatsNew(): WhatsNewEntry[] {
  return useSyncExternalStore(subscribe, () => unseen);
}
