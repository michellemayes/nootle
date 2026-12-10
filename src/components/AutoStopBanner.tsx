import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { PhoneOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { PendingAutoStop } from "@/types";

export const AUTO_STOP_SETTING = "auto_stop_enabled";
const COUNTDOWN_MS = 30_000;

/** Counts down to the recording stopping on its own, with a way to keep going. */
export function AutoStopBanner({ onStopNow }: { onStopNow: () => void }) {
  const [pending, setPending] = useState<PendingAutoStop | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    invoke<PendingAutoStop | null>("get_auto_stop").then(setPending).catch(() => {});
    const unlisten = [
      listen<PendingAutoStop>("auto-stop-pending", (e) => setPending(e.payload)),
      listen("auto-stop-cancelled", () => setPending(null)),
    ];
    return () => {
      unlisten.forEach((u) => u.then((fn) => fn()));
    };
  }, []);

  useEffect(() => {
    if (!pending) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(timer);
  }, [pending]);

  if (!pending) return null;
  const left = Math.max(0, pending.stop_at - now);
  const seconds = Math.ceil(left / 1000);

  const keep = () => {
    setPending(null);
    invoke("keep_recording").catch(() => {});
  };

  return (
    <div role="alert" className="relative overflow-hidden border-b bg-primary/5">
      <div className="flex items-center gap-3 px-6 py-2 text-xs">
        <PhoneOff className="h-3.5 w-3.5 shrink-0 text-primary" />
        <span className="flex-1">
          <span className="font-medium text-foreground">{pending.message}.</span>{" "}
          <span className="text-muted-foreground">
            Stopping in <span className="font-mono tabular-nums">{seconds}s</span>
          </span>
        </span>
        <Button size="xs" variant="secondary" onClick={keep}>
          Keep recording
        </Button>
        <Button size="xs" variant="ghost" onClick={onStopNow}>
          Stop now
        </Button>
      </div>
      <div
        aria-hidden
        className="absolute bottom-0 left-0 h-0.5 bg-primary transition-[width] duration-300 ease-linear"
        style={{ width: `${(left / COUNTDOWN_MS) * 100}%` }}
      />
    </div>
  );
}
