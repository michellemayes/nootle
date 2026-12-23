import { useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { invoke } from "@tauri-apps/api/core";
import { openUrl } from "@tauri-apps/plugin-opener";
import { ChevronDown, CloudCheck, ExternalLink, Gift, Link2, Lock, RotateCw } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { CopyButton } from "@/components/CopyButton";
import { formatDate } from "@/lib/utils";
import { REFERRAL_DISCOUNT_PERCENT, REFERRAL_REWARD_DAYS } from "@/lib/plan";
import { useBusyAction } from "@/hooks/useBusyAction";
import { openUpgrade, usePlan } from "@/hooks/usePlan";
import { ProBadge } from "@/components/ProGate";
import type { ConnectorAccess, Meeting, MeetingAiSharing, MeetingShare } from "@/types";

/**
 * Creates, refreshes, or revokes a link to the meeting's notes on nootle.ai.
 * The note is encrypted on this Mac and only the link holds the key.
 */
export function ShareMenu({
  meeting,
  open,
  onOpenChange,
  trigger,
}: {
  meeting: Meeting;
  /** Opens the menu from outside, e.g. from another menu; pair with `trigger` to anchor it. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  trigger?: ReactNode;
}) {
  const [share, setShare] = useState<MeetingShare | null>(null);
  const [includeTranscript, setIncludeTranscript] = useState(false);
  const [aiAccess, setAiAccess] = useState(false);
  const [hasConnector, setHasConnector] = useState(false);
  const [aiSharing, setAiSharing] = useState<MeetingAiSharing | null>(null);
  const { busy, error, setError, run: act } = useBusyAction();
  const {
    status,
    actions: { signIn },
  } = usePlan();

  useEffect(() => {
    invoke<MeetingShare | null>("get_meeting_share", { meetingId: meeting.id })
      .then((s) => {
        setShare(s);
        setIncludeTranscript(s?.include_transcript ?? false);
        setAiAccess(s?.ai_access ?? false);
      })
      .catch(() => setShare(null));
    loadAiSharing();
  }, [meeting.id]);

  const loadAiSharing = () =>
    invoke<MeetingAiSharing>("get_meeting_ai_sharing", { meetingId: meeting.id }).then(setAiSharing).catch(() => {});
  const sharesAll = aiSharing?.shares_all ?? false;
  const shared = share !== null || (aiSharing?.uploaded ?? false);

  const publish = () =>
    act(async () => {
      setShare(await invoke<MeetingShare>("share_meeting", { meetingId: meeting.id, includeTranscript, aiAccess }));
    });

  const revoke = () =>
    act(async () => {
      await invoke("unshare_meeting", { meetingId: meeting.id });
      setShare(null);
    });

  const onOpened = () => {
    setError(null);
    invoke<ConnectorAccess | null>("get_ai_connector").then((access) => setHasConnector(access !== null)).catch(() => {});
    loadAiSharing();
  };
  useEffect(() => {
    if (open) onOpened();
  }, [open]);

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (open === undefined && next) onOpened();
        onOpenChange?.(next);
      }}
    >
      <PopoverTrigger asChild>
        {trigger ?? (
          <Button variant="outline" size="sm" className="text-xs gap-1.5">
            <Link2 className={`h-3 w-3 ${shared ? "text-success-foreground" : ""}`} />
            <span className="@max-md/main:sr-only">{shared ? "Shared" : "Share"}</span>
            <ChevronDown className="h-3 w-3 opacity-60" />
          </Button>
        )}
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 space-y-3">
        {sharesAll && aiSharing && (
          <div className="flex items-center gap-2 rounded-md border px-3 py-2 text-sm">
            {aiSharing.uploaded ? (
              <>
                <CloudCheck className="h-4 w-4 shrink-0 text-success-foreground" />
                <span className="min-w-0 flex-1 truncate">Shared with AI</span>
              </>
            ) : (
              <>
                <RotateCw className="h-4 w-4 shrink-0 animate-spin text-muted-foreground" />
                <span className="min-w-0 flex-1 truncate">Sharing with AI…</span>
              </>
            )}
            {aiSharing.include_transcript && (
              <Badge variant="secondary" size="sm">
                + transcript
              </Badge>
            )}
          </div>
        )}
        <div className="space-y-1">
          <p className="text-sm font-medium">Share link</p>
          <Badge variant="success">
            <Lock />
            Private and end-to-end encrypted
          </Badge>
          <p className="text-xs text-muted-foreground">
            Anyone with the link can read this meeting's summaries, action items, and notes. They're
            encrypted on your Mac and the link holds the key, so nootle.ai can't read them.
          </p>
        </div>

        {share && (
          <div className="space-y-1.5">
            <div className="flex items-center gap-1">
              <Input readOnly value={share.url} className="h-8 text-xs" onFocus={(e) => e.target.select()} />
              <CopyButton text={share.url} />
              <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0" title="Open link" onClick={() => openUrl(share.url)}>
                <ExternalLink className="h-3.5 w-3.5" />
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              Updated {formatDate(share.updated_at, "long")}. Edits here don't change the link until you update it.
            </p>
          </div>
        )}

        {status && !status.paidPro && (status.referral ? share : !status.signedIn) && (
          <div className="flex items-center gap-2 rounded-md bg-muted/60 px-3 py-2 text-xs">
            <Gift className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
            {status.referral ? (
              <span className="min-w-0 flex-1">
                Readers get {REFERRAL_DISCOUNT_PERCENT}% off Pro. You get {REFERRAL_REWARD_DAYS} days when one subscribes.
              </span>
            ) : (
              <button type="button" onClick={signIn} className="min-w-0 flex-1 text-left font-medium hover:underline">
                Sign in to earn Pro from readers who join
              </button>
            )}
          </div>
        )}

        <label className="flex items-center gap-2 text-sm">
          <Checkbox checked={includeTranscript} onCheckedChange={(v) => setIncludeTranscript(v === true)} />
          Include the transcript
        </label>

        {!sharesAll && (
          <div className="space-y-1">
            <label className="flex items-center gap-2 text-sm">
              <Checkbox checked={aiAccess} onCheckedChange={(v) => setAiAccess(v === true)} />
              Let AI connectors read this
            </label>
            <p className="pl-6 text-xs text-muted-foreground">
              {hasConnector ? (
                "AI apps you've connected can list and read it. nootle.ai opens it only while answering them."
              ) : (
                <>
                  Set up the connector in{" "}
                  <Link to="/settings?tab=integrations" className="underline">
                    Settings → Integrations
                  </Link>{" "}
                  to let Claude and other AI apps read it.
                </>
              )}
            </p>
          </div>
        )}

        {status && !status.paidPro && (
          <button
            type="button"
            onClick={() => openUpgrade("share-branding")}
            className="flex w-full items-center gap-1.5 text-left text-xs text-muted-foreground hover:text-foreground"
          >
            The page says “Made with Nootle”. Remove it with
            <ProBadge />
          </button>
        )}

        {error && <p className="text-xs text-destructive">{error}</p>}

        <div className="flex justify-end gap-2">
          {share && (
            <Button variant="ghost" size="sm" className="text-destructive" disabled={busy} onClick={revoke}>
              Stop sharing
            </Button>
          )}
          <Button size="sm" disabled={busy} onClick={publish}>
            {busy && <RotateCw className="h-3 w-3 animate-spin" />}
            {share ? "Update link" : "Create link"}
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
