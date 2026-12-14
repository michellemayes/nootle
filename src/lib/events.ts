import type { UnlistenFn } from "@tauri-apps/api/event";

/** An effect cleanup that stops each listener once it has been registered. */
export function unlistenAll(...listeners: Promise<UnlistenFn>[]) {
  return () => listeners.forEach((u) => u.then((fn) => fn()));
}
