import { useCallback, useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { useInvokeList } from "@/hooks/useInvokeList";
import type { ChatConversation, ChatMessageRecord } from "@/types";

export function useChatConversations() {
  const { items: conversations, loading, refresh } = useInvokeList<ChatConversation>("list_chat_conversations");

  const createConversation = useCallback(async () => {
    const conv = await invoke<ChatConversation>("create_chat_conversation");
    await refresh();
    return conv;
  }, [refresh]);

  const deleteConversation = useCallback(
    async (id: string) => {
      await invoke("delete_chat_conversation", { id });
      await refresh();
    },
    [refresh],
  );

  const updateTitle = useCallback(
    async (id: string, title: string) => {
      await invoke("update_chat_conversation_title", { id, title });
      await refresh();
    },
    [refresh],
  );

  return { conversations, loading, refresh, createConversation, deleteConversation, updateTitle };
}

export function useChatMessages(conversationId: string | null) {
  const [messages, setMessages] = useState<ChatMessageRecord[]>([]);

  const refresh = useCallback(async () => {
    if (!conversationId) {
      setMessages([]);
      return;
    }
    await invoke<ChatMessageRecord[]>("list_chat_messages", { conversationId }).then(setMessages, () => {});
  }, [conversationId]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  return { messages, refresh };
}
