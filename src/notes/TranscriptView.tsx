import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ChevronLeft } from "lucide-react";
import { SegmentText, speakerColors } from "@/pages/MeetingDetail";
import { SpeakerName } from "@/components/SpeakerName";
import { annotationsBySegment, HighlightLineButton, highlightsByStart } from "@/components/Annotations";
import { segmentIndexAt, useFollowPlayback } from "@/components/AudioPlayerControls";
import { TranscriptAgentNotes, TranscriptHighlights } from "@/notes/TranscriptAnnotations";
import { TranscriptSpeakers } from "@/notes/TranscriptSpeakers";
import { clock } from "@/notes/MeetingClock";
import { useSpeakerSuggestions } from "@/hooks/useSpeakerSuggestions";
import { cn } from "@/lib/utils";
import type { MeetingAnnotation, MeetingTranslation, TranscriptSegment } from "@/types";

const PAGE = "mx-auto w-full max-w-[660px] px-6 @lg/main:px-12";
const FAINT = "text-[var(--notes-faint)]";
const QUIET =
  "rounded-sm text-[13px] text-muted-foreground transition-colors hover:text-foreground disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50";
const LINK = "underline decoration-border underline-offset-[3px] hover:text-foreground";

export interface TranscriptAnnotationsState {
  annotations: MeetingAnnotation[];
  highlights: MeetingAnnotation[];
  agentNotes: MeetingAnnotation[];
  setResolved: (id: string, resolved: boolean) => Promise<void>;
  remove: (id: string) => Promise<void>;
  highlight: (seg: TranscriptSegment) => Promise<void>;
}

export function BackToMeeting({ onBack }: { onBack: () => void }) {
  return (
    <button
      type="button"
      onClick={onBack}
      className="mb-4 inline-flex items-center gap-0.5 rounded-md py-1 pr-2 text-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
    >
      <ChevronLeft className="size-4" strokeWidth={1.8} />
      Back to meeting
    </button>
  );
}

/**
 * The whole transcript as a plain document. Everything Classic's transcript
 * pane does is here, but revealed on hover, by double-click, or from the
 * meeting's "…" menu rather than shown as toolbars.
 */
export function TranscriptView({
  meetingId,
  segments,
  translation,
  onShowOriginal,
  loading,
  focusMs,
  audio,
  onPlay,
  onBack,
  renameSpeaker,
  onSaveLine,
  annotations,
  findRequest,
  compact,
  notice,
  onDismissNotice,
  beside = false,
  onToggleBeside,
}: {
  meetingId: string;
  segments: TranscriptSegment[];
  translation: MeetingTranslation | undefined;
  onShowOriginal: () => void;
  loading: boolean;
  focusMs: number | null;
  audio: HTMLAudioElement | null;
  onPlay?: (ms: number) => void;
  onBack: () => void;
  renameSpeaker: (from: string, to: string) => Promise<void>;
  onSaveLine: (seg: TranscriptSegment, text: string) => Promise<void>;
  annotations: TranscriptAnnotationsState;
  findRequest: number;
  compact: boolean;
  notice: string | null;
  onDismissNotice: () => void;
  beside?: boolean;
  onToggleBeside?: () => void;
}) {
  const [viewport, setViewport] = useState<HTMLDivElement | null>(null);
  useFollowPlayback(audio, segments, viewport);

  const shown = useMemo(
    () =>
      translation
        ? segments.map((s) => (s.id in translation.segments ? { ...s, text: translation.segments[s.id] } : s))
        : segments,
    [segments, translation],
  );

  const scrollTo = (id: string, smooth = false) =>
    viewport
      ?.querySelector<HTMLElement>(`[data-segment-id="${CSS.escape(id)}"]`)
      ?.scrollIntoView({ block: "center", behavior: smooth ? "smooth" : "auto" });

  const focusId = focusMs == null || segments.length === 0 ? null : segments[Math.max(0, segmentIndexAt(segments, focusMs))]?.id;
  useEffect(() => {
    if (focusId) scrollTo(focusId);
  }, [focusId, viewport]);

  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState("");
  const [findIndex, setFindIndex] = useState(0);
  const findRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (findRequest > 0) setFindOpen(true);
  }, [findRequest]);
  useEffect(() => {
    if (!findOpen) return;
    const frame = requestAnimationFrame(() => findRef.current?.select());
    return () => cancelAnimationFrame(frame);
  }, [findOpen, findRequest]);
  const query = useDeferredValue(findOpen ? findQuery.trim() : "");
  const matches = useMemo(() => {
    if (!query) return [];
    const needle = query.toLowerCase();
    return shown.filter((s) => s.text.toLowerCase().includes(needle) || s.speaker_label.toLowerCase() === needle);
  }, [shown, query]);
  const matchPos = matches.length > 0 ? findIndex % matches.length : -1;
  const current = matchPos >= 0 ? matches[matchPos] : null;
  useEffect(() => {
    if (current) scrollTo(current.id, true);
  }, [current]);
  const step = (delta: number) => {
    if (matches.length > 0) setFindIndex((i) => (i + delta + matches.length) % matches.length);
  };
  const closeFind = () => {
    setFindOpen(false);
    setFindQuery("");
  };

  const speakers = useMemo(() => [...new Set(segments.map((s) => s.speaker_label))], [segments]);
  const colors = useMemo(() => new Map(speakers.map((s, i) => [s, speakerColors[i % speakerColors.length]])), [speakers]);
  const suggestions = useSpeakerSuggestions(meetingId, speakers);
  const likelyNames = useMemo(
    () => new Map(suggestions.map((s) => [s.label, s.candidates.map((c) => c.name)])),
    [suggestions],
  );

  const openHighlights = useMemo(() => annotations.highlights.filter((a) => !a.resolved_at), [annotations.highlights]);
  const mine = useMemo(() => highlightsByStart(openHighlights), [openHighlights]);
  const pins = useMemo(
    () => annotationsBySegment(segments, annotations.agentNotes.filter((a) => !a.resolved_at)),
    [segments, annotations.agentNotes],
  );
  const seek = (ms: number) => {
    const index = segmentIndexAt(segments, ms);
    if (index >= 0) scrollTo(segments[index].id, true);
    onPlay?.(ms);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {!beside && (
        <div className="shrink-0 px-3 @lg/main:px-4">
          <BackToMeeting onBack={onBack} />
        </div>
      )}
      <div ref={setViewport} className="min-h-0 flex-1 overflow-auto">
        <div className={cn(PAGE, "pb-12 text-[15px] leading-[1.6]", beside && "pt-2")}>
          {!beside && <div className="mb-5 flex items-baseline gap-3">
            <h2 className="text-[22px] font-semibold tracking-[-0.01em]">Transcript</h2>
            {onToggleBeside && (
              <button
                type="button"
                className={cn(QUIET, "ml-auto")}
                onClick={onToggleBeside}
                title={beside ? "Hide the transcript" : "Show the transcript beside the meeting"}
              >
                {beside ? "Close" : "Show beside"}
              </button>
            )}
          </div>}

          {findOpen && (
            <div className="mb-5 flex items-center gap-3">
              <input
                ref={findRef}
                autoFocus
                value={findQuery}
                onChange={(e) => {
                  setFindQuery(e.target.value);
                  setFindIndex(0);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    step(e.shiftKey ? -1 : 1);
                  } else if (e.key === "Escape") {
                    e.preventDefault();
                    closeFind();
                  }
                }}
                placeholder="Find in transcript"
                aria-label="Find in transcript"
                className="h-9 min-w-0 flex-1 rounded-[10px] border-0 bg-(--notes-ask) px-3 text-[15px] outline-none placeholder:text-(--notes-faint) focus-visible:ring-1 focus-visible:ring-ring/30"
              />
              <span className={cn("w-16 shrink-0 text-center text-[13px] tabular-nums", FAINT)} aria-live="polite">
                {query ? (matches.length === 0 ? "No lines" : `${matchPos + 1} of ${matches.length}`) : ""}
              </span>
              <button type="button" className={QUIET} onClick={() => step(-1)} disabled={matches.length === 0} title="Previous (⇧↵)">
                Previous
              </button>
              <button type="button" className={QUIET} onClick={() => step(1)} disabled={matches.length === 0} title="Next (↵)">
                Next
              </button>
              <button type="button" className={QUIET} onClick={closeFind} title="Close (Esc)">
                Done
              </button>
            </div>
          )}

          {translation && (
            <p className={cn("mb-5 text-[13px]", FAINT)}>
              In {translation.language}, translated by {translation.provider}/{translation.model}. Hover a line for the
              original.{" "}
              <button type="button" className={cn(QUIET, LINK)} onClick={onShowOriginal}>
                Show original
              </button>
            </p>
          )}

          {notice && (
            <p className="mb-5 text-[13px] text-muted-foreground" role="status">
              {notice}.{" "}
              <Link to="/settings?tab=dictionary" className={LINK}>
                Dictionary
              </Link>{" "}
              <button type="button" className={cn(QUIET, "ml-2")} onClick={onDismissNotice}>
                Dismiss
              </button>
            </p>
          )}

          <TranscriptSpeakers suggestions={suggestions} colors={colors} onRename={renameSpeaker} onPlay={onPlay} />
          <TranscriptHighlights highlights={openHighlights} onSeek={seek} onRemove={annotations.remove} />
          <TranscriptAgentNotes
            annotations={annotations.agentNotes}
            onSeek={seek}
            onResolve={annotations.setResolved}
            onRemove={annotations.remove}
          />

          {loading ? (
            <p className="text-[13px] text-muted-foreground" role="status">
              Loading the transcript…
            </p>
          ) : segments.length === 0 ? (
            <p className="text-[13px] text-muted-foreground" role="status">
              There's no transcript for this meeting.
            </p>
          ) : (
            <div className={compact ? "space-y-0.5" : "space-y-2.5"}>
              {shown.map((seg, i) => {
                const pinned = pins.get(seg.id);
                const highlighted = mine.get(seg.start_ms);
                return (
                  <div
                    key={seg.id}
                    data-segment-id={seg.id}
                    title={pinned?.map((a) => `${a.author}: ${a.body}`).join("\n")}
                    className={cn(
                      "group -mx-2 flex items-baseline gap-4 rounded-md px-2 py-0.5 transition-colors data-[active=true]:bg-[var(--notes-list)]",
                      "[&>p]:text-[15px] [&>p]:leading-[1.6] [&>textarea]:text-[15px]",
                      seg.id === focusId && !current && "bg-[var(--notes-list)]",
                      current?.id === seg.id && "ring-1 ring-foreground/20",
                      highlighted
                        ? "rounded-l-none border-l-2 border-l-foreground/60"
                        : pinned && "rounded-l-none border-l-2 border-l-foreground/20",
                    )}
                  >
                    {onPlay ? (
                      <button
                        type="button"
                        onClick={() => onPlay(seg.start_ms)}
                        title="Play from here"
                        aria-label={`Play from ${clock(seg.start_ms)}`}
                        className={cn(
                          "w-11 shrink-0 rounded-sm text-left text-[13px] tabular-nums transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
                          FAINT,
                        )}
                      >
                        {clock(seg.start_ms)}
                      </button>
                    ) : (
                      <span className={cn("w-11 shrink-0 text-[13px] tabular-nums", FAINT)}>{clock(seg.start_ms)}</span>
                    )}
                    <SegmentText
                      seg={seg}
                      original={translation ? segments[i].text : undefined}
                      speaker={
                        <SpeakerName
                          meetingId={meetingId}
                          label={seg.speaker_label}
                          onRename={renameSpeaker}
                          suggestions={likelyNames.get(seg.speaker_label)}
                          className={cn("mr-1.5", colors.get(seg.speaker_label) ?? "text-foreground")}
                        />
                      }
                      query={query}
                      onSave={onSaveLine}
                    />
                    <HighlightLineButton
                      mine={highlighted}
                      onHighlight={() => annotations.highlight(seg)}
                      onRemove={annotations.remove}
                    />
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
