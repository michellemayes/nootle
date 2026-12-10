import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { Plug } from "lucide-react";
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

/** Mounted once: asks before an AI app that's signing in at nootle.ai gets the connector key. */
export function ConnectorSignInDialog() {
  const [signIn, setSignIn] = useState<ConnectorSignIn | null>(null);
  const [hasKey, setHasKey] = useState(true);
  const { pro } = usePlan();
  const { busy, error, setError, run } = useBusyAction();

  useEffect(() => {
    const unlisten = listen<ConnectorSignIn>("connector-sign-in", ({ payload }) => {
      setError(null);
      setSignIn(payload);
      invoke<ConnectorAccess | null>("get_ai_connector")
        .then((access) => setHasKey(Boolean(access)))
        .catch(() => setHasKey(false));
    });
    return () => {
      unlisten.then((fn) => fn());
    };
  }, []);

  const locked = !hasKey && !pro;
  const close = () => setSignIn(null);
  const connect = () =>
    run(async () => {
      await invoke("approve_ai_connector_sign_in", { request: signIn!.request });
      close();
    });

  return (
    <Dialog open={signIn !== null} onOpenChange={(open) => !open && close()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <div className="mb-1 flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <Plug className="h-5 w-5" />
          </div>
          <DialogTitle>Connect {signIn?.client_name}?</DialogTitle>
          <DialogDescription>
            It can read the meetings your AI connector shares, and can&apos;t change anything.
          </DialogDescription>
        </DialogHeader>
        <p className="rounded-lg border bg-muted/40 px-3 py-2 font-mono text-xs text-muted-foreground">
          {signIn?.redirect_host}
        </p>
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
            <Button onClick={connect} disabled={busy}>
              {busy ? "Connecting…" : "Connect"}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
