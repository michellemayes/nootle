import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { RotateCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { CopyButton } from "@/components/CopyButton";
import { GEMINI_REMOTE_COMMAND } from "@/components/McpSetup";
import { ProGate, ProUpsell } from "@/components/ProGate";
import { useBusyAction } from "@/hooks/useBusyAction";
import { usePlan } from "@/hooks/usePlan";
import { SHARE_ALL_OFF, type ConnectorAccess, type ShareAll } from "@/types";

function CopyField({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="space-y-1">
      <p className="text-xs font-medium">{label}</p>
      <div className="flex items-center gap-1">
        <Input
          readOnly
          value={value}
          className={mono ? "h-8 font-mono text-xs" : "h-8 text-xs"}
          onFocus={(e) => e.target.select()}
          aria-label={label}
        />
        <CopyButton text={value} />
      </div>
    </div>
  );
}

export function AiConnectorCard() {
  const [access, setAccess] = useState<ConnectorAccess | null>(null);
  const [shareAll, setShareAll] = useState<ShareAll>(SHARE_ALL_OFF);
  const { busy, error, run: act } = useBusyAction();
  const [confirming, setConfirming] = useState<keyof typeof dialogs | null>(null);
  const { pro } = usePlan();
  // An existing connector stays manageable without Pro; only making one is gated.
  const locked = !access && !pro;

  useEffect(() => {
    invoke<ConnectorAccess | null>("get_ai_connector").then(setAccess).catch(() => setAccess(null));
    invoke<ShareAll>("get_ai_connector_share_all").then(setShareAll).catch(() => {});
  }, []);

  const changeShareAll = (choice: ShareAll) =>
    act(async () => {
      const previous = shareAll;
      setShareAll(choice);
      try {
        await invoke("set_ai_connector_share_all", { choice });
      } catch (e) {
        setShareAll(previous);
        throw e;
      }
    });

  const create = () => act(async () => setAccess(await invoke<ConnectorAccess>("create_ai_connector")));
  const turnOff = () =>
    act(async () => {
      await invoke("delete_ai_connector");
      setAccess(null);
      setShareAll(SHARE_ALL_OFF);
    });
  const dialogs = {
    reset: {
      title: "Reset the connector key?",
      description: "AI apps signed in with the current key lose access. Sign in again with the new one.",
      confirmLabel: "Reset key",
      onConfirm: create,
    },
    off: {
      title: "Turn off the AI connector?",
      description: "AI apps signed in with your key lose access to your shared meetings. The share links themselves keep working.",
      confirmLabel: "Turn off",
      onConfirm: turnOff,
    },
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>AI connector</CardTitle>
        <CardDescription>
          {access && shareAll.enabled ? (
            "Let Claude, ChatGPT, Gemini CLI and other AI apps read your meetings."
          ) : (
            <>
              Let Claude, ChatGPT, Gemini CLI and other AI apps read meetings you've shared. Only shares you tick{" "}
              <strong>Let AI connectors read this</strong> on are listed.
            </>
          )}
        </CardDescription>
      </CardHeader>
      <ProGate
        feature="ai-connector"
        locked={locked}
        fallback={
          <CardContent>
            <ProUpsell feature="ai-connector" compact />
          </CardContent>
        }
      >
        <CardContent className="space-y-3">
          {access ? (
            <>
              <CopyField label="Server URL" value={access.server_url} />
              <CopyField label="Gemini CLI" value={GEMINI_REMOTE_COMMAND} mono />
              <div className="space-y-1">
                <p className="text-xs font-medium">Your key</p>
                <div className="flex items-center gap-2">
                  <Input readOnly type="password" value={access.key} className="h-8 text-xs" aria-label="Connector key" />
                  <CopyButton text={access.key} variant="button" label="Copy key" />
                </div>
              </div>
              <div className="space-y-2 rounded-md border p-3">
                <label className="flex items-center justify-between gap-3 text-sm font-medium">
                  Share all meetings
                  <Switch
                    checked={shareAll.enabled}
                    disabled={busy}
                    onCheckedChange={(enabled) => changeShareAll({ ...shareAll, enabled })}
                  />
                </label>
                {shareAll.enabled && (
                  <label className="flex items-center gap-2 text-sm">
                    <Checkbox
                      checked={shareAll.include_transcript}
                      disabled={busy}
                      onCheckedChange={(v) => changeShareAll({ ...shareAll, include_transcript: v === true })}
                    />
                    Include transcripts
                  </label>
                )}
              </div>
              <p className="text-xs text-muted-foreground">
                Add the server URL as a custom connector (in Claude: Settings → Connectors → Add custom connector), or
                run the Gemini CLI command and then <code>/mcp auth nootle</code>. Paste your key when it asks you to sign in. On a Claude Team or Enterprise plan, an owner adds the
                connector once and each member signs in with their own key. Keep the key private: it unlocks the
                meetings it lists. nootle.ai uses it only while answering your AI, and never stores it.
              </p>
            </>
          ) : (
            <p className="text-sm text-muted-foreground">
              Nootle makes a private key for nootle.ai's MCP server, which you paste when your AI app asks you to sign in.
              Notes stay encrypted on nootle.ai, and only the key unlocks them.
            </p>
          )}

          {error && <p className="text-xs text-destructive">{error}</p>}

          <div className="flex justify-end gap-2">
            {access ? (
              <>
                <Button variant="ghost" size="sm" className="text-destructive" disabled={busy} onClick={() => setConfirming("off")}>
                  Turn off
                </Button>
                <Button variant="outline" size="sm" disabled={busy} onClick={() => setConfirming("reset")}>
                  {busy && <RotateCw className="h-3 w-3 animate-spin" />}
                  Reset key
                </Button>
              </>
            ) : (
              <Button size="sm" disabled={busy} onClick={create}>
                {busy && <RotateCw className="h-3 w-3 animate-spin" />}
                Create connector key
              </Button>
            )}
          </div>
        </CardContent>
      </ProGate>
      {confirming && (
        <ConfirmDialog open onOpenChange={(open) => !open && setConfirming(null)} {...dialogs[confirming]} />
      )}
    </Card>
  );
}
