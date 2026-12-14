import { useSyncExternalStore } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { check, type DownloadEvent, type Update } from "@tauri-apps/plugin-updater";
import { checkIsRecording } from "@/hooks/useRecording";

export type UpdateStatus =
  | "idle"
  | "checking"
  | "upToDate"
  | "available"
  | "downloading"
  | "ready"
  | "error";

export interface UpdaterState {
  status: UpdateStatus;
  version: string | null;
  /** Download progress as a whole percent, or null while the total size is unknown. */
  progress: number | null;
  /** The banner was dismissed for this version; cleared by a manual check. */
  dismissed: boolean;
  /** The last check was user-initiated, so "up to date" and errors are worth showing. */
  manual: boolean;
  /** Installing on its own, so the card stays hidden unless a manual check asks. */
  background: boolean;
}

export const AUTO_UPDATE_SETTING = "auto_install_updates";

const STARTUP_DELAY_MS = 5000;
const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;
const RECORDING_POLL_MS = 30 * 1000;

// Module-level so every route's Layout shares one check, one download, one banner.
let state: UpdaterState = {
  status: "idle",
  version: null,
  progress: null,
  dismissed: false,
  manual: false,
  background: false,
};
let pending: Update | null = null;
const listeners = new Set<() => void>();

function set(patch: Partial<UpdaterState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

const autoInstallEnabled = () =>
  invoke<string | null>("get_app_setting", { key: AUTO_UPDATE_SETTING })
    .then((v) => v !== "false")
    .catch(() => false);

async function whenNotRecording() {
  while (await checkIsRecording()) await new Promise((r) => setTimeout(r, RECORDING_POLL_MS));
}

export async function checkForUpdates(manual = false) {
  if (state.status === "ready") {
    if (manual) set({ manual, dismissed: false });
    return;
  }
  if (state.status === "downloading") {
    if (manual) set({ manual, dismissed: false });
    return;
  }
  if (state.status === "checking") return;
  // A background re-check would only flicker a banner that's already offering an update.
  if (!manual && state.status === "available" && !state.dismissed) return;
  set({ status: "checking", manual, ...(manual && { dismissed: false }) });
  try {
    const update = await check();
    // Each Update holds a Rust-side resource; release the one it replaces.
    pending?.close().catch(() => {});
    pending = update;
    if (update && !manual && (await autoInstallEnabled())) {
      void installInBackground(update);
    } else if (update) {
      const isNewVersion = update.version !== state.version;
      set({
        status: "available",
        version: update.version,
        ...(isNewVersion && { dismissed: false }),
      });
    } else {
      set({ status: "upToDate", version: null });
    }
  } catch (err) {
    console.warn("Update check failed:", err);
    set({ status: "error" });
  }
}

function trackProgress() {
  let total = 0;
  let received = 0;
  return (event: DownloadEvent) => {
    if (event.event === "Started") {
      total = event.data.contentLength ?? 0;
    } else if (event.event === "Progress") {
      received += event.data.chunkLength;
      // Only notify on whole-percent steps, not every chunk.
      const progress = total > 0 ? Math.min(Math.floor((received / total) * 100), 100) : null;
      if (progress !== state.progress) set({ progress });
    }
  };
}

/** Downloads and installs between meetings. macOS swaps the app in place, so
 * the new version opens on the next launch or from the card's Restart now. */
async function installInBackground(update: Update) {
  set({ status: "downloading", version: update.version, progress: null, background: true });
  try {
    await whenNotRecording();
    await update.download(trackProgress());
    await whenNotRecording();
    await update.install();
    set({ status: "ready", background: false, manual: false, dismissed: false });
  } catch (err) {
    console.warn("Background update failed:", err);
    // Fall back to the card, so the update can still be installed by hand.
    set({ status: "available", background: false });
  }
}

export async function restartToUpdate() {
  if (await checkIsRecording()) return;
  await invoke("relaunch");
}

export async function installUpdate() {
  if (!pending || state.status === "downloading") return;
  // Relaunching would cut off a meeting, so every caller waits for recording to end.
  if (await checkIsRecording()) return;
  set({ status: "downloading", progress: null, manual: true, background: false });
  try {
    await pending.downloadAndInstall(trackProgress());
    await invoke("relaunch");
  } catch (err) {
    console.warn("Update install failed:", err);
    set({ status: "error" });
  }
}

export function dismissUpdate() {
  set({ dismissed: true });
}

let started = false;

/** Check on launch, every few hours after, and when Help › Check for Updates… is picked. */
function startAutoCheck() {
  if (started) return;
  started = true;
  // Let startup work settle before going to the network.
  setTimeout(() => checkForUpdates(), STARTUP_DELAY_MS);
  setInterval(() => checkForUpdates(), CHECK_INTERVAL_MS);
  listen("menu-check-for-updates", () => checkForUpdates(true));
}

function subscribe(listener: () => void) {
  startAutoCheck();
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useUpdater(): UpdaterState {
  return useSyncExternalStore(subscribe, () => state);
}
