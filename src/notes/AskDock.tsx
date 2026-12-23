import { Fragment, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useChat } from "@/hooks/useChat";
import { useGlobalChat } from "@/hooks/useGlobalChat";
import { useChatComposer, type ChatComposerState } from "@/hooks/useChatComposer";
import { useGlobalLLMSelection } from "@/contexts/LLMSelectionContext";
import { useRecipes } from "@/hooks/useRecipes";
import { useLabels } from "@/hooks/useLabels";
import { MEETING_PROMPTS, LIBRARY_PROMPTS } from "@/components/SuggestedPrompts";
import {
  ALL_TIME,
  AskPrompts,
  AskRecipeMenu,
  AskScope,
  matchRecipes,
  presetFrom,
  recipeCommand,
} from "@/notes/AskSuggestions";
import { ChatActions } from "@/components/ChatMessage";
import { Markdown } from "@/components/Markdown";
import { ThinkingDots } from "@/components/ThinkingDots";
import { openKnowledgeDocument } from "@/components/SourceCitation";
import { toast } from "@/components/Toaster";
import { cn, momentLink } from "@/lib/utils";
import type { ChatActionOutcome, ChatSource, EmbeddingStatus, Recipe } from "@/types";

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
      const recipe = recipes.find((r) => text.trim() === recipeCommand(r));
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
      prompts={MEETING_PROMPTS}
      recipes={recipes}
      promptsFooter={recipes.length > 0 ? "Type / for a recipe." : undefined}
    >
      {children}
    </AskColumn>
  );
}

function LibraryAsk({ children }: { children: ReactNode }) {
  const {
    messages,
    loading,
    error,
    sendMessage,
    stop,
    clearMessages,
    setFilters,
    embeddingStatus,
    refreshEmbeddingStatus,
    embedAllMeetings,
  } = useGlobalChat();
  const { selectedProvider, selectedModel } = useGlobalLLMSelection();
  const { labels } = useLabels();
  const [labelId, setLabelId] = useState("");
  const [preset, setPreset] = useState<number>(ALL_TIME);
  const composer = useChatComposer({
    send: async (text) => {
      if (!selectedProvider || !selectedModel) return;
      return sendMessage(text, selectedProvider, selectedModel);
    },
    stop,
  });

  const searchMissing = !!embeddingStatus && !embeddingStatus.model_available;
  const changeScope = (nextLabel: string, nextPreset: number) => {
    setLabelId(nextLabel);
    setPreset(nextPreset);
    composer.clearQueue();
    setFilters(nextLabel ? [nextLabel] : [], presetFrom(nextPreset), null);
  };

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
      after={<IndexRest status={embeddingStatus} onIndex={embedAllMeetings} className="mt-10" />}
      prompts={LIBRARY_PROMPTS}
      promptsFooter={<IndexRest status={embeddingStatus} onIndex={embedAllMeetings} />}
      onFocus={refreshEmbeddingStatus}
      resetKey={`${labelId}|${preset}`}
      scope={<AskScope labels={labels} labelId={labelId} preset={preset} onChange={changeScope} />}
    >
      {children}
    </AskColumn>
  );
}

/** Meetings recorded before search was set up can't be asked about until they're indexed. */
function IndexRest({
  status,
  onIndex,
  className,
}: {
  status: EmbeddingStatus | null;
  onIndex: () => Promise<void>;
  className?: string;
}) {
  const [indexing, setIndexing] = useState(false);
  if (!status?.model_available || status.embedded >= status.total) return null;
  const left = status.total - status.embedded;
  return (
    <p className={cn("text-[13px] text-(--notes-faint)", className)}>
      {left} of {status.total} {status.total === 1 ? "meeting isn't" : "meetings aren't"} searchable yet.{" "}
      <button
        type="button"
        disabled={indexing}
        onMouseDown={(e) => e.preventDefault()}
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
  prompts,
  promptsFooter,
  recipes,
  scope,
  onFocus,
  resetKey,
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
  prompts?: string[];
  promptsFooter?: ReactNode;
  recipes?: Recipe[];
  scope?: ReactNode;
  onFocus?: () => void;
  resetKey?: string;
  children: ReactNode;
}) {
  const navigate = useNavigate();
  const { providers, selectedProvider, selectedModel, loading: modelsLoading } = useGlobalLLMSelection();
  const [open, setOpen] = useState(false);
  const [focused, setFocused] = useState(false);
  const [slashIndex, setSlashIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const latestRef = useRef<HTMLHeadingElement>(null);
  const docScrollRef = useRef(0);

  const shown = turns.filter((t) => t.role === "user" || t.role === "assistant");
  const questions = shown.filter((t) => t.role === "user").length;
  const noModel = !modelsLoading && (!selectedModel || !providers.includes(selectedProvider));
  const slashMatches = recipes ? matchRecipes(composer.input, recipes) : [];
  const slashOpen = focused && slashMatches.length > 0;
  const promptsOpen = focused && !open && questions === 0 && !composer.input && !!prompts?.length;

  useEffect(() => setSlashIndex(0), [composer.input]);

  useEffect(() => {
    if (resetKey === undefined) return;
    setOpen(false);
  }, [resetKey]);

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

  const ask = (text: string) => {
    openConversation();
    composer.submit(text);
  };

  const runRecipe = (recipe: Recipe) => {
    composer.setInput("");
    ask(recipeCommand(recipe));
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (slashOpen) {
      const n = slashMatches.length;
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        setSlashIndex((i) => (e.key === "ArrowDown" ? (i + 1) % n : (i - 1 + n) % n));
        return;
      }
      if (e.key === "Tab") {
        e.preventDefault();
        composer.setInput(recipeCommand(slashMatches[Math.min(slashIndex, n - 1)]));
        return;
      }
      if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
        e.preventDefault();
        runRecipe(slashMatches[Math.min(slashIndex, n - 1)]);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        composer.setInput("");
        return;
      }
    }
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
          <div className="mx-auto max-w-[564px]">
            {slashOpen ? (
              <AskRecipeMenu
                recipes={slashMatches}
                selected={Math.min(slashIndex, slashMatches.length - 1)}
                onHover={setSlashIndex}
                onRun={runRecipe}
              />
            ) : (
              promptsOpen && <AskPrompts prompts={prompts!} onPick={ask} footer={promptsFooter} />
            )}
            <div className="relative flex items-center rounded-[10px] bg-(--notes-ask) focus-within:ring-1 focus-within:ring-ring/30">
              <input
                ref={inputRef}
                value={composer.input}
                onChange={(e) => composer.setInput(e.target.value)}
                onKeyDown={onKeyDown}
                onFocus={() => {
                  setFocused(true);
                  onFocus?.();
                  if (questions > 0) openConversation();
                }}
                onBlur={() => setFocused(false)}
                placeholder={placeholder}
                aria-label={placeholder}
                aria-expanded={slashOpen}
                aria-autocomplete={recipes ? "list" : undefined}
                className="block h-10 min-w-0 flex-1 border-0 bg-transparent px-3.5 text-[15px] text-foreground outline-none placeholder:text-(--notes-faint)"
              />
              {scope && <div className="shrink-0 pr-1.5">{scope}</div>}
            </div>
          </div>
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
