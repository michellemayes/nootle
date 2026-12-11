import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { toast } from "@/components/Toaster";
import { useHandoffApp } from "@/hooks/useHandoffApp";
import type { HandoffApp } from "@/lib/handoff";

interface Handoff {
  /** Where it opened, e.g. "the Claude app" or "ChatGPT". */
  opened: string;
  /** The whole meeting, when the link couldn't carry all of it. */
  rest: string | null;
}

/** The chosen emoji, or else the app's logo. */
export function HandoffIcon({ icon, Logo }: { icon: string; Logo: HandoffApp["Logo"] }) {
  return icon ? <span className="text-base leading-none">{icon}</span> : <Logo className="h-4 w-4" />;
}

/** Starts a conversation in the "Continue in…" app, seeded with the meeting. An item in the meeting's More menu. */
export function ContinueInMenuItem({ meetingId }: { meetingId: string }) {
  const { name, icon, Logo } = useHandoffApp();
  const [busy, setBusy] = useState(false);

  const open = async () => {
    setBusy(true);
    try {
      const { opened, rest } = await invoke<Handoff>("continue_in_app", { meetingId });
      if (rest) {
        await navigator.clipboard.writeText(rest).catch(() => {});
        toast(`Opened ${opened} with your notes. The transcript was too long for a link, so the whole meeting is on your clipboard to paste.`, { duration: 8000 });
      } else {
        toast(`Opened ${opened} with this meeting.`);
      }
    } catch (err) {
      toast(String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <DropdownMenuItem disabled={busy} onClick={open}>
      <HandoffIcon icon={icon} Logo={Logo} />
      Continue in {name}
    </DropdownMenuItem>
  );
}
