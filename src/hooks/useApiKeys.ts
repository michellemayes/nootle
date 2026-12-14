import { useCallback } from "react";
import { invoke } from "@tauri-apps/api/core";
import { useInvokeList } from "@/hooks/useInvokeList";
import { announceProvidersChanged } from "@/hooks/useLLM";

export function useApiKeys() {
  const { items: storedProviders, loading, refresh } = useInvokeList<string>("list_stored_providers");

  const storeKey = useCallback(
    async (provider: string, key: string) => {
      await invoke("store_api_key", { provider, key });
      await refresh();
      announceProvidersChanged();
    },
    [refresh],
  );

  const deleteKey = useCallback(
    async (provider: string) => {
      await invoke("delete_api_key", { provider });
      await refresh();
      announceProvidersChanged();
    },
    [refresh],
  );

  const hasKey = useCallback(async (provider: string) => {
    return invoke<boolean>("has_api_key", { provider });
  }, []);

  return { storedProviders, loading, refresh, storeKey, deleteKey, hasKey };
}
