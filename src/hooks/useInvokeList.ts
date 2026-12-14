import { useCallback, useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";

/** The list a command returns, loaded on mount. A failed `refresh` keeps the last one. */
export function useInvokeList<T>(command: string) {
  const [items, setItems] = useState<T[]>([]);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(
    () =>
      invoke<T[]>(command)
        .then(setItems, () => {})
        .finally(() => setLoading(false)),
    [command],
  );

  useEffect(() => {
    refresh();
  }, [refresh]);

  return { items, loading, refresh };
}
