import { useEffect, useState } from "react";

import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { Plug, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { openUpgrade, usePlan } from "@/hooks/usePlan";
import { useBusyAction } from "@/hooks/useBusyAction";
import type { ConnectorAccess, ConnectorSignIn } from "@/types";
import { unlistenAll } from "@/lib/events";
import { cn } from "@/lib/utils";

/** How long Connect stays off after a request appears, so a click meant for something else can't approve it. */
const ARM_DELAY_MS = 1000;

/** Mounted once: asks before an AI app that's signing in at nootle.ai gets the connector key. */
export function ConnectorSignInDialog() {
  const [signIn, setSignIn] = useState<ConnectorSignIn | null>(null);
  const [hasKey, setHasKey] = useState(true);
  const [armed, setArmed] = useState(false);
  const { pro } = usePlan();
  const { busy, error, setError, run } = useBusyAction();

  useEffect(() => {
    return unlistenAll(listen<ConnectorSignIn>("connector-sign-in", ({ payload }) => {
      // The request on screen is the one Connect approves; a newer one waits
      // until this dialog is closed and its link is opened again.
      setSignIn((shown) => shown ?? payload);
      setError(null);
      invoke<ConnectorAccess | null>("get_ai_connector")
        .then((access) => setHasKey(Boolean(access)))
        .catch(() => setHasKey(false));
    }));
  }, []);

  useEffect(() => {
    setArmed(false);
    if (!signIn) return;
    const timer = setTimeout(() => setArmed(true), ARM_DELAY_MS);
    return () => clearTimeout(timer);
  }, [signIn]);

  const locked = !hasKey && !pro;
  const unknown = signIn !== null && !signIn.known;
  const close = () => setSignIn(null);
  const connect = (request: string) =>
    run(async () => {
      await invoke("approve_ai_connector_sign_in", { request });
      close();
    });

  return (
    <Dialog open={signIn !== null} onOpenChange={(open) => !open && close()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <div
            className={cn(
              "mb-1 flex h-10 w-10 items-center justify-center rounded-xl",
              unknown ? "bg-destructive/10 text-destructive" : "bg-muted text-foreground",
            )}
          >
            {unknown ? <TriangleAlert className="h-5 w-5" /> : <Plug className="h-5 w-5" />}
          </div>
          <DialogTitle>Connect {signIn?.client_name}?</DialogTitle>
          <DialogDescription>
            It can read the meetings your AI connector shares, and can&apos;t change anything.
          </DialogDescription>
        </DialogHeader>
        <p className="rounded-lg border bg-muted/40 px-3 py-2 font-mono text-xs text-muted-foreground">
          {signIn?.redirect_host}
        </p>
        {unknown && (
          <p role="alert" className="text-sm text-destructive">
            Nootle doesn&apos;t recognise this address. Any app can call itself anything, so connect only if you started
            this yourself.
          </p>
        )}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={close}>
            Cancel
          </Button>
          {locked ? (
            <Button onClick={() => openUpgrade("ai-connector")}>Upgrade to connect</Button>
          ) : (
            <Button variant={unknown ? "destructive" : "default"} onClick={() => signIn && connect(signIn.request)} disabled={busy || !armed}>
              {busy ? "Connecting…" : unknown ? "Connect anyway" : "Connect"}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
