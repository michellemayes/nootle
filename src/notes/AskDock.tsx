import { Fragment, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useChat } from "@/hooks/useChat";
import { useGlobalChat } from "@/hooks/useGlobalChat";
import { useChatComposer, type ChatComposerState } from "@/hooks/useChatComposer";
import { useGlobalLLMSelection } from "@/contexts/LLMSelectionContext";
import { useRecipes } from "@/hooks/useRecipes";
import { ChatActions } from "@/components/ChatMessage";
import { Markdown } from "@/components/Markdown";
import { ThinkingDots } from "@/components/ThinkingDots";
import { openKnowledgeDocument } from "@/components/SourceCitation";
import { toast } from "@/components/Toaster";
import { cn, momentLink } from "@/lib/utils";
import type { ChatActionOutcome, ChatSource, EmbeddingStatus } from "@/types";

/** Window event that focuses the Ask box on screen (⌘J in the Notes layout). */
export const FOCUS_ASK_EVENT = "nootle:focus-ask";

export function focusAsk() {
  window.dispatchEvent(new Event(FOCUS_ASK_EVENT));
}

interface Turn {
  role: string;
  content: string;
  actions?: ChatActionOutcome[];
  sources?: ChatSource[];
}

/**
 * The document with one plain Ask box pinned under it. Asking turns the
 * column into the conversation, read as a document: each question a heading,
 * each answer prose, the meetings it drew on as links.
 */
export function AskDock({ meetingId, children }: { meetingId?: string; children: ReactNode }) {
  return meetingId ? (
    <MeetingAsk key={meetingId} meetingId={meetingId}>
      {children}
    </MeetingAsk>
  ) : (
    <LibraryAsk>{children}</LibraryAsk>
  );
}

function MeetingAsk({ meetingId, children }: { meetingId: string; children: ReactNode }) {
  const { messages, loading, error, sendMessage, stop, addMessages, clearMessages } = useChat(meetingId);
  const { selectedProvider, selectedModel } = useGlobalLLMSelection();
  const { recipes, runRecipe } = useRecipes();
  const [recipeRunning, setRecipeRunning] = useState(false);

  const askRecipe = async (recipeId: string, command: string) => {
    setRecipeRunning(true);
    addMessages([{ role: "user", content: command }]);
    try {
      const result = await runRecipe(meetingId, recipeId, selectedProvider, selectedModel);
      addMessages([{ role: "assistant", content: result }]);
    } catch (err) {
      addMessages([{ role: "assistant", content: `Couldn't run ${command}: ${String(err)}` }]);
    } finally {
      setRecipeRunning(false);
    }
  };

  const composer = useChatComposer({
    send: async (text) => {
      if (!selectedProvider || !selectedModel) return;
      const recipe = recipes.find((r) => text.trim() === `/${r.slash_command}`);
      if (recipe) return askRecipe(recipe.id, text.trim());
      return sendMessage(text, selectedProvider, selectedModel);
    },
    busy: recipeRunning,
    stop,
    scope: meetingId,
  });

  const startOver = async () => {
    try {
      const undo = await clearMessages();
      composer.clearQueue();
      toast("Conversation cleared", { action: { label: "Undo", onClick: () => void undo() } });
    } catch (err) {
      toast(`Couldn't clear the conversation: ${String(err)}`);
    }
  };

  return (
    <AskColumn
      placeholder="Ask about this meeting"
      closeLabel="Back to meeting"
      turns={messages}
      thinking={loading || recipeRunning}
      error={error}
      composer={composer}
      onStartOver={startOver}
    >
      {children}
    </AskColumn>
  );
}

function LibraryAsk({ children }: { children: ReactNode }) {
  const { messages, loading, error, sendMessage, stop, clearMessages, embeddingStatus, embedAllMeetings } =
    useGlobalChat();
  const { selectedProvider, selectedModel } = useGlobalLLMSelection();
  const composer = useChatComposer({
    send: async (text) => {
      if (!selectedProvider || !selectedModel) return;
      return sendMessage(text, selectedProvider, selectedModel);
    },
    stop,
  });

  const searchMissing = !!embeddingStatus && !embeddingStatus.model_available;

  return (
    <AskColumn
      placeholder="Ask across all meetings"
      closeLabel="Close"
      turns={messages}
      thinking={loading}
      error={error}
      composer={composer}
      onClose={() => {
        clearMessages();
        composer.clearQueue();
      }}
      missing={
        searchMissing && (
          <>
            To ask across meetings, <Link to="/settings?tab=models">download the search model in Settings</Link>.
          </>
        )
      }
      after={<IndexRest status={embeddingStatus} onIndex={embedAllMeetings} />}
    >
      {children}
    </AskColumn>
  );
}

/** Meetings recorded before search was set up can't be asked about until they're indexed. */
function IndexRest({ status, onIndex }: { status: EmbeddingStatus | null; onIndex: () => Promise<void> }) {
  const [indexing, setIndexing] = useState(false);
  if (!status?.model_available || status.embedded >= status.total) return null;
  return (
    <p className="mt-10 text-[13px] text-(--notes-faint)">
      Some meetings aren't searchable yet.{" "}
      <button
        type="button"
        disabled={indexing}
        onClick={async () => {
          setIndexing(true);
          await onIndex();
          setIndexing(false);
        }}
        className="text-muted-foreground underline decoration-border underline-offset-[3px] hover:text-foreground"
      >
        {indexing ? "Indexing…" : "Index them"}
      </button>
    </p>
  );
}

function AskColumn({
  placeholder,
  closeLabel,
  turns,
  thinking,
  error,
  composer,
  onClose,
  onStartOver,
  missing,
  after,
  children,
}: {
  placeholder: string;
  closeLabel: string;
  turns: Turn[];
  thinking: boolean;
  error: string | null;
  composer: ChatComposerState;
  onClose?: () => void;
  onStartOver?: () => void;
  missing?: ReactNode;
  after?: ReactNode;
  children: ReactNode;
}) {
  const navigate = useNavigate();
  const { providers, selectedProvider, selectedModel, loading: modelsLoading } = useGlobalLLMSelection();
  const [open, setOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const latestRef = useRef<HTMLHeadingElement>(null);
  const docScrollRef = useRef(0);

  const shown = turns.filter((t) => t.role === "user" || t.role === "assistant");
  const questions = shown.filter((t) => t.role === "user").length;
  const noModel = !modelsLoading && (!selectedModel || !providers.includes(selectedProvider));

  useEffect(() => {
    const focus = () => inputRef.current?.focus();
    window.addEventListener(FOCUS_ASK_EVENT, focus);
    return () => window.removeEventListener(FOCUS_ASK_EVENT, focus);
  }, []);

  useLayoutEffect(() => {
    if (open) latestRef.current?.scrollIntoView({ block: "start" });
  }, [open, questions]);

  const openConversation = () => {
    if (open) return;
    docScrollRef.current = scrollRef.current?.scrollTop ?? 0;
    setOpen(true);
  };

  const close = () => {
    composer.stop?.();
    setOpen(false);
    onClose?.();
    requestAnimationFrame(() => {
      if (scrollRef.current) scrollRef.current.scrollTop = docScrollRef.current;
    });
  };

  const submit = () => {
    if (!composer.input.trim()) return;
    openConversation();
    composer.submit();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    const empty = !composer.input.trim();
    const last = composer.queued[composer.queued.length - 1];
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      submit();
    } else if (e.key === "Escape" && empty) {
      e.preventDefault();
      if (composer.stop) composer.stop();
      else if (open) close();
      else inputRef.current?.blur();
    } else if (e.key === "ArrowUp" && empty && last) {
      e.preventDefault();
      composer.edit(last.id);
    }
  };

  const openMeeting = (path: string) => {
    navigate(path);
  };

  let lastQuestion = -1;
  shown.forEach((t, i) => {
    if (t.role === "user") lastQuestion = i;
  });

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto">
        <div className={cn(open && "hidden")}>{children}</div>
        {open && (
          <article aria-label="Answers" className="mx-auto max-w-[660px] px-6 pb-12 sm:px-12">
            <div className="flex h-11 items-center gap-5 text-[13px] text-muted-foreground">
              <button type="button" onClick={close} className="hover:text-foreground">
                ‹ {closeLabel}
              </button>
              {onStartOver && shown.length > 0 && !composer.busy && (
                <button type="button" onClick={onStartOver} className="ml-auto hover:text-foreground">
                  Start over
                </button>
              )}
            </div>
            {shown.map((turn, i) =>
              turn.role === "user" ? (
                <h2
                  key={i}
                  ref={i === lastQuestion ? latestRef : undefined}
                  className={cn(
                    "scroll-mt-4 text-[22px] leading-snug font-semibold tracking-[-0.01em] text-foreground whitespace-pre-wrap",
                    i === 0 ? "mt-6 mb-5" : "mt-14 mb-5",
                  )}
                >
                  {turn.content}
                </h2>
              ) : (
                <Answer key={i} turn={turn} onOpenMeeting={openMeeting} />
              ),
            )}
            {thinking && (
              <div className="flex items-center gap-4 py-1" role="status" aria-label="Writing the answer">
                <ThinkingDots />
                {composer.stop && (
                  <button
                    type="button"
                    onClick={composer.stop}
                    title="Stop (Esc)"
                    className="text-[13px] text-(--notes-faint) hover:text-foreground"
                  >
                    Stop
                  </button>
                )}
              </div>
            )}
            {error && <p className="text-[15px] text-muted-foreground">Couldn't answer that. {error}</p>}
            {composer.queued.length > 0 && (
              <ul aria-label="Asked next" className="mt-8 space-y-1 text-[15px] text-(--notes-faint)">
                {composer.queued.map((q) => (
                  <li key={q.id} className="flex items-baseline gap-3">
                    <span className="min-w-0 flex-1 truncate">Next: {q.text}</span>
                    <button
                      type="button"
                      onClick={() => composer.remove(q.id)}
                      className="text-[13px] hover:text-foreground"
                    >
                      Remove
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {after}
          </article>
        )}
      </div>

      <div className="shrink-0 px-4 pt-3 pb-4 sm:px-12 sm:pb-5">
        {noModel || missing ? (
          <p className="mx-auto flex h-10 max-w-[564px] items-center justify-center text-center text-[13px] text-(--notes-faint) [&_a]:text-muted-foreground [&_a]:underline [&_a]:decoration-border [&_a]:underline-offset-[3px] [&_a:hover]:text-foreground">
            {noModel ? (
              <span>
                To ask questions, <Link to="/settings?tab=api-keys">add an AI provider in Settings</Link>.
              </span>
            ) : (
              <span>{missing}</span>
            )}
          </p>
        ) : (
          <input
            ref={inputRef}
            value={composer.input}
            onChange={(e) => composer.setInput(e.target.value)}
            onKeyDown={onKeyDown}
            onFocus={() => questions > 0 && openConversation()}
            placeholder={placeholder}
            aria-label={placeholder}
            className="mx-auto block h-10 w-full max-w-[564px] rounded-[10px] border-0 bg-(--notes-ask) px-3.5 text-[15px] text-foreground outline-none placeholder:text-(--notes-faint) focus-visible:ring-1 focus-visible:ring-ring/30"
          />
        )}
      </div>
    </div>
  );
}

function Answer({ turn, onOpenMeeting }: { turn: Turn; onOpenMeeting: (path: string) => void }) {
  return (
    <div className="text-[15px] leading-[1.6] text-foreground [&_li]:text-[15px]! [&_li]:text-foreground! [&_li]:leading-[1.6]! [&_p]:mb-3! [&_p]:text-[15px]! [&_p]:text-foreground! [&_p]:leading-[1.6]! [&_a]:text-foreground! [&_a]:decoration-border! [&_a]:underline-offset-[3px]!">
      {turn.content && <Markdown content={turn.content} />}
      {turn.actions && turn.actions.length > 0 && <ChatActions actions={turn.actions} hasContent={!!turn.content} />}
      {turn.sources && turn.sources.length > 0 && <Sources sources={turn.sources} onOpenMeeting={onOpenMeeting} />}
    </div>
  );
}

/** The meetings and documents an answer drew on, once each, as plain links. */
function Sources({ sources, onOpenMeeting }: { sources: ChatSource[]; onOpenMeeting: (path: string) => void }) {
  const seen = new Set<string>();
  const unique = sources.filter((s) => {
    const key = s.type === "document" ? `d:${s.document_id}` : `m:${s.meeting_id}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const link =
    "text-left underline decoration-border underline-offset-[3px] hover:text-foreground hover:decoration-current";
  return (
    <p className="mt-4 text-[13px] leading-relaxed text-muted-foreground">
      From{" "}
      {unique.map((s, i) => (
        <Fragment key={i}>
          {i > 0 && (i === unique.length - 1 ? " and " : ", ")}
          {s.type === "document" ? (
            <button type="button" className={link} title={s.snippet} onClick={() => openKnowledgeDocument(s.document_id)}>
              {s.document_title}
            </button>
          ) : (
            <button type="button" className={link} onClick={() => onOpenMeeting(momentLink(s.meeting_id, s.start_ms))}>
              {s.meeting_title}
            </button>
          )}
        </Fragment>
      ))}
    </p>
  );
}
