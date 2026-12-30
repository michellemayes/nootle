import { useState, type KeyboardEvent, type ReactNode, type Ref } from "react";
import { invoke } from "@tauri-apps/api/core";
import { openUrl } from "@tauri-apps/plugin-opener";
import {
  ArrowUpRight,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  Clock3,
  ListPlus,
  Pencil,
  Plus,
  Send,
  Square,
  X,
} from "lucide-react";
import { useNavigate } from "react-router-dom";

import { Button } from "@/components/ui/button";
import { CopyButton } from "@/components/CopyButton";
import { Input } from "@/components/ui/input";
import { Markdown } from "@/components/Markdown";
import { ThinkingDots } from "@/components/ThinkingDots";
import { cn } from "@/lib/utils";
import type { ChatComposerState } from "@/hooks/useChatComposer";
import type { ChatActionOutcome } from "@/types";

interface ChatMessageProps {
  role: string;
  content: string;
  /** Changes the assistant made while replying, listed under its answer. */
  actions?: ChatActionOutcome[];
  /** Rendered under the message body, e.g. source citations. */
  footer?: ReactNode;
}

/** A single chat bubble, shared by the chat page, meeting chat, and floating chat. */
export function ChatMessage({ role, content, actions, footer }: ChatMessageProps) {
  const isUser = role === "user";
  const copyable = !isUser && !!content;

  return (
    <div className={cn("flex", isUser ? "justify-end" : "justify-start")}>
      <div
        className={cn(
          "group/message max-w-[85%] rounded-lg px-3 py-2 text-sm wrap-break-word select-text cursor-text",
          isUser
            ? "bg-primary text-primary-foreground whitespace-pre-wrap"
            : "bg-muted text-foreground",
        )}
      >
        {copyable && (
          <CopyButton
            text={content}
            markdown
            className="float-right -mt-0.5 -mr-1.5 ml-2 cursor-pointer p-1.5 opacity-0 transition-opacity hover:bg-background/70 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring group-hover/message:opacity-100 data-copied:opacity-100"
          />
        )}
        {isUser ? content : content && <Markdown content={content} />}
        {actions && actions.length > 0 && <ChatActions actions={actions} hasContent={!!content} />}
        {footer}
      </div>
    </div>
  );
}

/** Identical outcomes as one, with how many times each happened. */
function grouped(actions: ChatActionOutcome[]) {
  const groups = new Map<string, { action: ChatActionOutcome; count: number }>();
  for (const action of actions) {
    const key = JSON.stringify([action.ok, action.summary, action.url, action.fix]);
    const group = groups.get(key);
    if (group) group.count++;
    else groups.set(key, { action, count: 1 });
  }
  return [...groups.values()];
}

/** What the assistant changed, one line per change, failures included, then what waits to be sent. */
export function ChatActions({ actions, hasContent }: { actions: ChatActionOutcome[]; hasContent: boolean }) {
  const waiting = actions.filter((a) => a.pending);
  const made = actions.filter((a) => !a.pending);
  return (
    <div className={cn("space-y-2 text-xs", hasContent && "mt-2 border-t border-border/60 pt-2")}>
      {made.length > 0 && (
        <ul aria-label="Changes made" className="space-y-1">
          {grouped(made).map(({ action, count }, i) => (
            <li key={i}>
              <Outcome action={action} count={count} />
            </li>
          ))}
        </ul>
      )}
      {waiting.length > 0 && (
        <ul aria-label="Ready to send" className="space-y-1.5">
          {waiting.map((action) => (
            <PendingSend key={action.pending!.id} action={action} />
          ))}
        </ul>
      )}
    </div>
  );
}

function Outcome({ action, count = 1 }: { action: ChatActionOutcome; count?: number }) {
  const navigate = useNavigate();
  const Icon = action.ok ? CircleCheck : CircleAlert;
  return (
    <div className={cn("flex items-start gap-1.5", action.ok ? "text-muted-foreground" : "text-destructive")}>
      <Icon className={cn("mt-px h-3.5 w-3.5 shrink-0", action.ok && "text-success")} aria-hidden />
      <span>
        <span className="sr-only">{action.ok ? "Done: " : "Failed: "}</span>
        {action.url || action.fix ? (
          <button
            type="button"
            onClick={() => (action.url ? openUrl(action.url) : navigate(action.fix!))}
            className="text-left underline-offset-2 hover:text-foreground hover:underline"
          >
            {action.summary}
            {action.url ? (
              <ArrowUpRight className="ml-0.5 inline h-3 w-3 align-[-2px]" aria-hidden />
            ) : (
              <ChevronRight className="ml-0.5 inline h-3 w-3 align-[-2px]" aria-hidden />
            )}
          </button>
        ) : (
          action.summary
        )}
        {count > 1 && (
          <span className="ml-1.5 rounded-sm bg-current/10 px-1 font-medium tabular-nums">×{count}</span>
        )}
      </span>
    </div>
  );
}

/**
 * Something prepared for another tool, or a change to what's already in the
 * meeting. Nothing leaves Nootle or changes until Send or Apply is pressed.
 */
function PendingSend({ action }: { action: ChatActionOutcome }) {
  const local = action.pending?.local ?? false;
  const verb = local ? "Apply" : "Send";
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ChatActionOutcome | "dismissed" | null>(null);

  async function resolve(send: boolean) {
    setBusy(true);
    try {
      const outcome = await invoke<ChatActionOutcome | null>("resolve_chat_action", { id: action.pending!.id, send });
      setResult(outcome ?? "dismissed");
    } catch (err) {
      setResult({ ok: false, summary: String(err) });
    } finally {
      setBusy(false);
    }
  }

  if (result === "dismissed") return null;
  if (result?.ok) {
    return (
      <li>
        <Outcome action={result} />
      </li>
    );
  }
  return (
    <li className="space-y-2 rounded-md border border-border bg-background p-2.5">
      <p className="font-medium text-foreground">{action.summary}</p>
      {action.pending?.preview && (
        <pre
          aria-label="What will be sent"
          className="max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-sm bg-muted px-2 py-1.5 font-sans text-xs text-muted-foreground"
        >
          {action.pending.preview}
        </pre>
      )}
      {result && (
        <div role="alert">
          <Outcome action={result} />
        </div>
      )}
      <div className="flex justify-end gap-1.5">
        <Button
          type="button"
          variant="ghost"
          size="xs"
          disabled={busy}
          aria-label={`Dismiss: ${action.summary}`}
          onClick={() => resolve(false)}
        >
          Dismiss
        </Button>
        <Button type="button" size="xs" disabled={busy} aria-label={`${verb}: ${action.summary}`} onClick={() => resolve(true)}>
          {local ? <CircleCheck aria-hidden /> : <Send aria-hidden />}
          {busy ? (local ? "Applying…" : "Sending…") : result ? "Try again" : verb}
        </Button>
      </div>
    </li>
  );
}

/** Placeholder bubble shown while the assistant is replying. */
export function ChatThinking() {
  return (
    <div className="flex justify-start">
      <div className="rounded-lg bg-muted px-3 py-2">
        <ThinkingDots />
      </div>
    </div>
  );
}

interface ChatComposerProps {
  /** A box from `useChatComposer`: typing stays open while an answer is written. */
  composer?: ChatComposerState;
  value?: string;
  onChange?: (value: string) => void;
  onSend?: () => void;
  placeholder: string;
  disabled?: boolean;
  /** An answer is being written: typing stays open, sending waits. */
  busy?: boolean;
  /** Replaces the default Enter-to-send handling, e.g. for a slash menu. */
  onKeyDown?: (e: KeyboardEvent<HTMLInputElement>) => void;
  inputRef?: Ref<HTMLInputElement>;
  /** Renders queued messages above the box; off where the caller places them itself. */
  showQueue?: boolean;
  className?: string;
}

/**
 * Message input with a send button; Enter sends unless `onKeyDown` takes over.
 * With a `composer`, sending while an answer is written queues the message,
 * the button stops the answer when the box is empty, Escape stops it too, and
 * ↑ in an empty box takes back the last queued message.
 */
export function ChatComposer({
  composer,
  value = composer?.input ?? "",
  onChange = composer?.setInput ?? (() => {}),
  onSend = () => composer?.submit(),
  placeholder,
  disabled,
  busy = composer?.busy ?? false,
  onKeyDown,
  inputRef,
  showQueue = true,
  className,
}: ChatComposerProps) {
  const empty = !value.trim();
  const queues = !!composer;
  const stop = composer?.stop;
  const last = composer?.queued[composer.queued.length - 1];

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (empty && e.key === "Escape" && stop) {
      e.preventDefault();
      stop();
      return;
    }
    if (empty && e.key === "ArrowUp" && last) {
      e.preventDefault();
      composer?.edit(last.id);
      return;
    }
    if (onKeyDown) return onKeyDown(e);
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      if (!busy || queues) onSend();
    }
  };

  return (
    <div className={cn("flex flex-col gap-2", className)}>
      {showQueue && composer && <QueuedMessages composer={composer} />}
      <div className="flex items-center gap-2">
        <Input
          ref={inputRef}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          disabled={disabled}
          className="flex-1"
          onKeyDown={handleKeyDown}
        />
        {busy && empty && stop ? (
          <Button size="icon" variant="secondary" onClick={stop} aria-label="Stop answer" title="Stop (Esc)">
            <Square className="size-3.5 fill-current" />
          </Button>
        ) : (
          <Button
            size="icon"
            onClick={onSend}
            disabled={disabled || empty || (busy && !queues)}
            aria-label={busy && queues ? "Queue message" : "Send"}
            title={busy && queues ? "Queue" : undefined}
          >
            {busy && queues ? <ListPlus /> : <Send />}
          </Button>
        )}
      </div>
    </div>
  );
}

/** Messages waiting for the answer in progress, each one editable or removable. */
export function QueuedMessages({ composer, className }: { composer: ChatComposerState; className?: string }) {
  if (composer.queued.length === 0) return null;
  return (
    <ul aria-label="Queued messages" className={cn("space-y-1", className)}>
      {composer.queued.map((q) => (
        <li
          key={q.id}
          className="flex items-center gap-2 rounded-md border border-dashed bg-muted/40 py-1 pr-1 pl-2.5 text-sm text-muted-foreground"
        >
          <Clock3 className="h-3.5 w-3.5 shrink-0" aria-label="Queued" />
          <span className="min-w-0 flex-1 truncate text-foreground" title={q.text}>
            {q.text}
          </span>
          <Button variant="ghost" size="icon-xs" onClick={() => composer.edit(q.id)} aria-label="Edit queued message" title="Edit">
            <Pencil />
          </Button>
          <Button variant="ghost" size="icon-xs" onClick={() => composer.remove(q.id)} aria-label="Remove queued message" title="Remove">
            <X />
          </Button>
        </li>
      ))}
    </ul>
  );
}

/** Starts the conversation over; the same words and look on every chat surface. */
export function NewChatButton({ onClick, disabled }: { onClick: () => void; disabled?: boolean }) {
  return (
    <Button variant="ghost" size="sm" onClick={onClick} disabled={disabled}>
      <Plus /> New chat
    </Button>
  );
}
