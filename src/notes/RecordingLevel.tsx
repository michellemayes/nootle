import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { invoke } from "@tauri-apps/api/core";
import { cn } from "@/lib/utils";
import type { RecordingStatus } from "@/types";

const POLL_MS = 120;
const SILENCE_RMS = 0.002;
const SILENCE_WARNING_MS = 20_000;
const BAR_SHAPE = [0.6, 1, 0.7];

interface Levels {
  mic: number;
  system: number | null;
  heard: boolean;
}

const QUIET: Levels = { mic: 0, system: null, heard: false };
let levels: Levels = QUIET;
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setTimeout> | null = null;

function toMeter(rms: number) {
  if (rms <= 0) return 0;
  return Math.max(0, Math.min(1, (20 * Math.log10(rms) + 60) / 50));
}

async function poll() {
  const status = await invoke<RecordingStatus | null>("recording_status").catch(() => null);
  if (listeners.size === 0) return;
  timer = setTimeout(poll, POLL_MS);
  if (!status) return;
  const sys = status.system_level;
  levels = {
    mic: Math.max(toMeter(status.mic_level), levels.mic * 0.6),
    system: sys === null ? null : Math.max(toMeter(sys), (levels.system ?? 0) * 0.6),
    heard: status.mic_level > SILENCE_RMS || (sys ?? 0) > SILENCE_RMS,
  };
  listeners.forEach((l) => l());
}

/** One poll of the backend's input levels, shared by everything on screen that shows or watches them. */
function subscribe(onChange: () => void) {
  listeners.add(onChange);
  if (listeners.size === 1) void poll();
  return () => {
    listeners.delete(onChange);
    if (listeners.size === 0) {
      if (timer) clearTimeout(timer);
      timer = null;
      levels = QUIET;
    }
  };
}

const noop = () => () => {};

function useLevels(active: boolean) {
  return useSyncExternalStore(active ? subscribe : noop, () => (active ? levels : QUIET));
}

/** Calls `onSilenceChange(true)` after a long stretch with nothing on either input. */
export function useRecordingSilence(active: boolean, onSilenceChange: (silent: boolean) => void) {
  const { heard } = useLevels(active);
  const since = useRef<number | null>(null);
  const report = useRef(onSilenceChange);
  report.current = onSilenceChange;
  const [, tick] = useState(0);

  useEffect(() => {
    if (!active || heard) {
      since.current = null;
      report.current(false);
      return;
    }
    since.current ??= Date.now();
    const left = SILENCE_WARNING_MS - (Date.now() - since.current);
    if (left <= 0) {
      report.current(true);
      return;
    }
    const t = setTimeout(() => tick((n) => n + 1), left + 50);
    return () => clearTimeout(t);
  });
}

function Bars({ level, label }: { level: number; label: string }) {
  return (
    <span className="flex h-3 items-center gap-[1.5px]" title={label}>
      {BAR_SHAPE.map((shape, i) => (
        <span
          key={i}
          className="w-[2px] rounded-full bg-current transition-[height] duration-100 ease-out"
          style={{ height: `${Math.max(2, Math.round(12 * level * shape))}px` }}
        />
      ))}
    </span>
  );
}

/** A tiny live input level: the microphone, and the call audio when it's captured. */
export function RecordingLevel({ paused, className }: { paused: boolean; className?: string }) {
  const { mic, system } = useLevels(!paused);
  return (
    <span
      role="img"
      aria-label={paused ? "Audio input paused" : "Live audio input levels"}
      className={cn("flex shrink-0 items-center gap-[5px] opacity-55", className)}
    >
      <Bars level={mic} label="Microphone" />
      {system !== null && <Bars level={system} label="Call audio (other people in the call)" />}
    </span>
  );
}
