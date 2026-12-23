import { useLocation, useNavigate } from "react-router-dom";
import { Megaphone } from "lucide-react";
import { FloatingCard, FloatingCardRow } from "@/components/FloatingCard";
import { Button } from "@/components/ui/button";
import { updateBannerVisible } from "@/components/UpdateBanner";
import { useIsRecording } from "@/hooks/useRecording";
import { useUpdater } from "@/hooks/useUpdater";
import { markWhatsNewSeen, useUnseenWhatsNew } from "@/lib/whatsNew";

const SHOWN = 3;

/** After an update, lists what's new until it's opened or dismissed. */
export function WhatsNewCard() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const unseen = useUnseenWhatsNew();
  const isRecording = useIsRecording();
  const updater = useUpdater();
  // The update banner shares this corner, and a recording is no time for news.
  const show =
    unseen.length > 0 && !isRecording && !updateBannerVisible(updater) && pathname !== "/whats-new";
  const more = unseen.length - SHOWN;

  return (
    <FloatingCard show={show} onDismiss={markWhatsNewSeen}>
      <FloatingCardRow icon={<Megaphone className="h-4 w-4 text-muted-foreground" />} title="What's new in Nootle">
        <ul className="space-y-1 text-sm">
          {unseen.slice(0, SHOWN).map((e) => (
            <li key={e.id} className="flex gap-2">
              <span className="mt-[7px] size-1 shrink-0 rounded-full bg-primary" />
              <span className="min-w-0">{e.title}</span>
            </li>
          ))}
          {more > 0 && <li className="pl-3 text-xs text-muted-foreground">and {more} more</li>}
        </ul>
        <Button size="sm" className="w-full" onClick={() => navigate("/whats-new")}>
          See what's new
        </Button>
      </FloatingCardRow>
    </FloatingCard>
  );
}
