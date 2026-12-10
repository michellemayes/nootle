import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { save } from "@tauri-apps/plugin-dialog";
import { openUrl } from "@tauri-apps/plugin-opener";
import { Check, Copy, Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { usePlan } from "@/hooks/usePlan";
import { canvasToPng, CARD_HEIGHT, CARD_WIDTH, drawYearCard, shareCaption } from "@/lib/yearCard";
import type { YearInReview } from "@/types";

const SITE_URL = "https://nootle.ai";

function XLogo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className={className} fill="currentColor">
      <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
    </svg>
  );
}

function LinkedInLogo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className={className} fill="currentColor">
      <path d="M20.45 20.45h-3.56v-5.57c0-1.33-.02-3.04-1.85-3.04-1.85 0-2.14 1.45-2.14 2.94v5.67H9.35V9h3.41v1.56h.05c.48-.9 1.64-1.85 3.37-1.85 3.6 0 4.27 2.37 4.27 5.46v6.28zM5.34 7.43a2.06 2.06 0 1 1 0-4.13 2.06 2.06 0 0 1 0 4.13zM7.12 20.45H3.56V9h3.56v11.45zM22.22 0H1.77C.79 0 0 .77 0 1.73v20.54C0 23.23.79 24 1.77 24h20.45c.98 0 1.78-.77 1.78-1.73V1.73C24 .77 23.2 0 22.22 0z" />
    </svg>
  );
}

const toBase64 = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });

/**
 * The year's totals drawn as a postable image, with the user's invite link on
 * it, so every post sends friends to a discounted Nootle.
 */
export function YearShareCard({ review }: { review: YearInReview }) {
  const { status } = usePlan();
  const link = status?.referral?.url ?? SITE_URL;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [done, setDone] = useState<"copied" | "saved" | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    drawYearCard(canvas, review, link).then(() => setPreview(canvas.toDataURL("image/png")));
  }, [review, link]);

  useEffect(() => {
    if (!done) return;
    const t = setTimeout(() => setDone(null), 2500);
    return () => clearTimeout(t);
  }, [done]);

  const png = () => canvasToPng(canvasRef.current!);

  const copy = async () => {
    setError(null);
    try {
      await navigator.clipboard.write([new ClipboardItem({ "image/png": png() })]);
      setDone("copied");
    } catch {
      setError("Couldn't copy the image. Save it instead.");
    }
  };

  const saveFile = async () => {
    setError(null);
    const path = await save({
      defaultPath: `Nootle ${review.year} in meetings.png`,
      filters: [{ name: "PNG", extensions: ["png"] }],
    });
    if (!path) return;
    try {
      await invoke("save_png", { path, pngBase64: await toBase64(await png()) });
      setDone("saved");
    } catch (e) {
      setError(String(e));
    }
  };

  const caption = shareCaption(review, link);
  const post = (url: string) => {
    copy();
    openUrl(url).catch(() => {});
  };

  return (
    <div className="space-y-4">
      <canvas ref={canvasRef} width={CARD_WIDTH} height={CARD_HEIGHT} className="hidden" />
      <div className="mx-auto aspect-[4/5] w-full max-w-[22rem] overflow-hidden rounded-2xl border shadow-lg">
        {preview ? (
          <img src={preview} alt={`Your ${review.year} in meetings, as a shareable card`} className="h-full w-full" />
        ) : (
          <div className="h-full w-full animate-pulse bg-muted" />
        )}
      </div>
      <div className="flex flex-wrap items-center justify-center gap-2">
        <Button size="sm" onClick={copy} disabled={!preview}>
          {done === "copied" ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
          {done === "copied" ? "Copied" : "Copy image"}
        </Button>
        <Button size="sm" variant="outline" onClick={saveFile} disabled={!preview}>
          {done === "saved" ? <Check className="h-4 w-4" /> : <Download className="h-4 w-4" />}
          {done === "saved" ? "Saved" : "Save"}
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={!preview}
          onClick={() => post(`https://x.com/intent/post?text=${encodeURIComponent(caption)}`)}
          aria-label="Post on X"
          title="Copies the image, then opens X"
        >
          <XLogo className="h-3.5 w-3.5" />
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={!preview}
          onClick={() => post(`https://www.linkedin.com/feed/?shareActive=true&text=${encodeURIComponent(caption)}`)}
          aria-label="Post on LinkedIn"
          title="Copies the image, then opens LinkedIn"
        >
          <LinkedInLogo className="h-3.5 w-3.5" />
        </Button>
      </div>
      {error && <p className="text-center text-xs text-destructive">{error}</p>}
    </div>
  );
}
