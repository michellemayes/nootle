import { convertFileSrc } from "@tauri-apps/api/core";
import { clock } from "@/notes/MeetingClock";
import { cn } from "@/lib/utils";
import type { Slide } from "@/types";

const FAINT = "text-[var(--notes-faint)]";
const QUIET =
  "rounded-sm text-[13px] text-muted-foreground transition-colors hover:text-foreground disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50";

/** The slides shown in the meeting, as a row of small thumbnails at the end of the document. */
export function MeetingSlideStrip({
  slides,
  onOpen,
  onShowAll,
}: {
  slides: Slide[];
  onOpen: (slide: Slide) => void;
  onShowAll: () => void;
}) {
  if (slides.length === 0) return null;
  return (
    <section aria-label="Slides" className="mt-8">
      <div className="mb-2 flex items-baseline gap-4">
        <h3 className="text-[15px] font-semibold text-foreground">Slides</h3>
        <button type="button" className={cn(QUIET, "ml-auto")} onClick={onShowAll}>
          Recap
        </button>
      </div>
      <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
        {slides.map((slide) => (
          <button
            key={slide.id}
            type="button"
            onClick={() => onOpen(slide)}
            title={`Slide ${slide.number}${slide.headline ? `: ${slide.headline}` : ""}`}
            className="w-28 shrink-0 overflow-hidden rounded-md bg-[var(--notes-list)] transition-opacity hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
          >
            <img
              src={convertFileSrc(slide.image_path)}
              alt={`Slide ${slide.number}`}
              loading="lazy"
              className="aspect-video w-full object-cover"
            />
          </button>
        ))}
      </div>
    </section>
  );
}

/** Each slide with what was said while it was up, and a way to write or redo those recaps. */
export function MeetingSlideRecap({
  slides,
  onOpen,
  onSeek,
  onGenerate,
  generating,
  canGenerate,
}: {
  slides: Slide[];
  onOpen: (slide: Slide) => void;
  onSeek?: (ms: number) => void;
  onGenerate: (replace: boolean) => void;
  generating: boolean;
  canGenerate: boolean;
}) {
  const missing = slides.some((s) => !s.recap);
  return (
    <div className="mx-auto w-full max-w-[660px] px-6 pb-12 text-[15px] leading-[1.6] @lg/main:px-12">
      <div className="mb-5 flex items-baseline gap-4">
        <h2 className="text-[22px] font-semibold tracking-[-0.01em]">Slides</h2>
        <button
          type="button"
          className={cn(QUIET, "ml-auto")}
          onClick={() => onGenerate(!missing)}
          disabled={generating || !canGenerate}
          title={canGenerate ? undefined : "Choose a model to write slide recaps"}
        >
          {generating ? "Recapping…" : missing ? "Recap slides" : "Redo recap"}
        </button>
      </div>
      {slides.length === 0 ? (
        <p className="text-[13px] text-muted-foreground">No slides were captured in this meeting.</p>
      ) : (
        <ol className="space-y-6">
          {slides.map((slide) => (
            <li key={slide.id} className="flex gap-4 @max-md/main:flex-col">
              <button
                type="button"
                onClick={() => onOpen(slide)}
                title={`View slide ${slide.number}`}
                className="w-40 shrink-0 overflow-hidden rounded-md bg-[var(--notes-list)] transition-opacity hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
              >
                <img
                  src={convertFileSrc(slide.image_path)}
                  alt={`Slide ${slide.number}`}
                  loading="lazy"
                  className="aspect-video w-full object-cover"
                />
              </button>
              <div className="min-w-0 flex-1">
                <p className="font-semibold">
                  {slide.headline || `Slide ${slide.number}`}
                  {onSeek ? (
                    <button
                      type="button"
                      onClick={() => onSeek(slide.offset_ms)}
                      title="Play from here"
                      className={cn("ml-2 rounded-sm text-[13px] font-normal tabular-nums hover:text-foreground", FAINT)}
                    >
                      {clock(slide.offset_ms)}
                    </button>
                  ) : (
                    <span className={cn("ml-2 text-[13px] font-normal tabular-nums", FAINT)}>{clock(slide.offset_ms)}</span>
                  )}
                </p>
                <p className="text-muted-foreground">{slide.recap ?? "Not recapped yet."}</p>
              </div>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
