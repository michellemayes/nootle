import { useState, useCallback, useEffect, useRef } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { ChatMessage, MeetingChatReply } from "@/types";

/** A meeting's Ask Nootle conversation. The backend saves every exchange and rereads it as context. */
export function useChat(meetingId: string) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const meetingRef = useRef(meetingId);
  meetingRef.current = meetingId;

  useEffect(() => {
    let current = true;
    setMessages([]);
    setError(null);
    invoke<ChatMessage[] | null>("get_meeting_chat", { meetingId })
      .then((saved) => {
        if (current && saved) setMessages((live) => [...saved, ...live]);
      })
      .catch((err) => current && setError(String(err)));
    return () => {
      current = false;
    };
  }, [meetingId]);

  const sendMessage = useCallback(
    async (message: string, provider: string, model: string) => {
      setMessages((prev) => [...prev, { role: "user", content: message }]);
      setLoading(true);
      setError(null);

      try {
        const response = await invoke<MeetingChatReply>("chat_with_meeting", {
          meetingId,
          message,
          provider,
          model,
        });
        if (meetingRef.current === meetingId) {
          setMessages((prev) => [
            ...prev,
            { role: "assistant", content: response.reply, actions: response.actions },
          ]);
        }
        return response.reply;
      } catch (err) {
        if (meetingRef.current === meetingId) setError(String(err));
        return null;
      } finally {
        setLoading(false);
      }
    },
    [meetingId],
  );

  const addMessages = useCallback((added: ChatMessage[]) => {
    setMessages((prev) => [...prev, ...added]);
  }, []);

  /** Clears the saved conversation and returns a function that puts it back. */
  const clearMessages = useCallback(async () => {
    const cleared = messages;
    await invoke("clear_meeting_chat", { meetingId });
    setMessages([]);
    setError(null);
    return async () => {
      await invoke("restore_meeting_chat", { meetingId, turns: cleared });
      if (meetingRef.current === meetingId) setMessages(cleared);
    };
  }, [meetingId, messages]);

  return { messages, loading, error, sendMessage, addMessages, clearMessages };
}
