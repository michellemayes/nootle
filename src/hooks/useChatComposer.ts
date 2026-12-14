import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";

/** What the backend fails a stopped answer with, and what a send returns when stopped. */
export const STOPPED = "Answer stopped";

export const isStopped = (err: unknown) => String(err) === STOPPED;

/** One answer in progress that the backend can stop by id. */
export function chatRun() {
  const runId = crypto.randomUUID();
  return { runId, stop: () => invoke("stop_chat", { runId }).catch(() => {}) };
}

export interface QueuedMessage {
  id: number;
  text: string;
}

interface Options {
  /** Asks one question; resolves when its answer is in, to `STOPPED` if it was stopped. */
  send: (text: string) => Promise<unknown>;
  /** Something else is answering, e.g. a slash command; queued messages wait for it. */
  busy?: boolean;
  /** Stops the answer in progress. */
  stop?: () => void;
  /** The conversation the box writes to. Switching it puts anything queued back in the box. */
  scope?: unknown;
}

let nextId = 0;

/**
 * A chat box you can keep typing in while an answer is written. Sending
 * then queues the message, and queued messages go out one at a time after
 * the answer. Stopping puts the stopped question, and everything queued,
 * back in the box.
 */
export function useChatComposer({ send, busy = false, stop, scope }: Options) {
  const [input, setInput] = useState("");
  const [queued, setQueued] = useState<QueuedMessage[]>([]);
  const [running, setRunning] = useState(false);
  const queueRef = useRef(queued);
  queueRef.current = queued;
  const runningRef = useRef(false);
  const sendRef = useRef(send);
  sendRef.current = send;

  const putBack = useCallback((texts: string[]) => {
    setQueued([]);
    setInput((current) => [...texts, current].filter((t) => t.trim()).join(" "));
  }, []);

  const run = useCallback(
    async (first: string) => {
      runningRef.current = true;
      setRunning(true);
      let text: string | undefined = first;
      try {
        while (text !== undefined) {
          const result = await sendRef.current(text);
          if (result === STOPPED) {
            putBack([text, ...queueRef.current.map((q) => q.text)]);
            break;
          }
          const [next, ...rest] = queueRef.current;
          queueRef.current = rest;
          setQueued(rest);
          text = next?.text;
        }
      } finally {
        runningRef.current = false;
        setRunning(false);
      }
    },
    [putBack],
  );

  const submit = useCallback(
    (text: string = input) => {
      if (!text.trim()) return;
      if (text === input) setInput("");
      if (busy || runningRef.current || queueRef.current.length > 0) {
        const next = [...queueRef.current, { id: nextId++, text }];
        queueRef.current = next;
        setQueued(next);
      } else {
        void run(text);
      }
    },
    [busy, input, run],
  );

  useEffect(() => {
    if (busy || runningRef.current || queued.length === 0) return;
    const [next, ...rest] = queued;
    queueRef.current = rest;
    setQueued(rest);
    void run(next.text);
  }, [busy, queued, run]);

  const scopeRef = useRef(scope);
  useEffect(() => {
    if (Object.is(scopeRef.current, scope)) return;
    scopeRef.current = scope;
    if (queueRef.current.length > 0) putBack(queueRef.current.map((q) => q.text));
  }, [scope, putBack]);

  const remove = useCallback((id: number) => {
    const next = queueRef.current.filter((q) => q.id !== id);
    queueRef.current = next;
    setQueued(next);
  }, []);

  /** Takes a queued message back into the box to change it. */
  const edit = useCallback(
    (id: number) => {
      const item = queueRef.current.find((q) => q.id === id);
      if (!item) return;
      remove(id);
      setInput((current) => [item.text, current].filter((t) => t.trim()).join(" "));
    },
    [remove],
  );

  const clearQueue = useCallback(() => {
    queueRef.current = [];
    setQueued([]);
  }, []);

  return {
    input,
    setInput,
    submit,
    queued,
    edit,
    remove,
    clearQueue,
    /** An answer is being written, by this box or by something else. */
    busy: busy || running,
    stop: running ? stop : undefined,
  };
}

export type ChatComposerState = ReturnType<typeof useChatComposer>;
