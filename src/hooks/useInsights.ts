import { useState, useEffect, useCallback, useMemo } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { toast } from "@/components/Toaster";
import type { InsightWithActionItem, InsightType } from "@/types";
import { unlistenAll } from "@/lib/events";

function groupInsightsByType(
  insights: InsightWithActionItem[],
  insightTypes: InsightType[],
): Record<string, InsightWithActionItem[]> {
  const map: Record<string, InsightWithActionItem[]> = {};
  for (const t of insightTypes) {
    map[t.slug] = [];
  }
  for (const i of insights) {
    if (!map[i.type]) map[i.type] = [];
    map[i.type].push(i);
  }
  return map;
}

/** Insights from `load` alongside every insight type, grouped by type.
 * `quiet` fetches skip the loading state; reloads for new `load` arguments
 * are quiet when `reloadQuietly` is set. */
function useGroupedInsights(load: () => Promise<InsightWithActionItem[]>, reloadQuietly: boolean) {
  const [insights, setInsights] = useState<InsightWithActionItem[]>([]);
  const [insightTypes, setInsightTypes] = useState<InsightType[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchInsights = useCallback(async (quiet: boolean) => {
    try {
      if (!quiet) setLoading(true);
      setError(null);
      const [result, types] = await Promise.all([
        load(),
        invoke<InsightType[]>("list_insight_types"),
      ]);
      setInsights(result);
      setInsightTypes(types);
    } catch (err) {
      setError(String(err));
    } finally {
      setLoading(false);
    }
  }, [load]);

  useEffect(() => {
    fetchInsights(reloadQuietly);
  }, [fetchInsights, reloadQuietly]);

  const groupedByType = useMemo(
    () => groupInsightsByType(insights, insightTypes),
    [insights, insightTypes],
  );

  const toggleActionItem = useCallback(
    async (actionItemId: string, currentStatus: string) => {
      const newStatus = currentStatus === "done" ? "open" : "done";
      await invoke("update_action_item_status", {
        id: actionItemId,
        status: newStatus,
      });
      await fetchInsights(true);
    },
    [fetchInsights],
  );

  return { insights, setInsights, insightTypes, groupedByType, loading, error, fetchInsights, toggleActionItem };
}

export function useInsights(meetingId: string) {
  const load = useCallback(
    () => invoke<InsightWithActionItem[]>("get_insights", { meetingId }),
    [meetingId],
  );
  const { insights, insightTypes, groupedByType, loading, error, fetchInsights, toggleActionItem } =
    useGroupedInsights(load, false);

  useEffect(() => {
    return unlistenAll(listen<string>("insights-updated", (event) => {
      if (event.payload === meetingId) {
        fetchInsights(true);
      }
    }));
  }, [meetingId, fetchInsights]);

  const extractInsights = useCallback(
    async (provider: string, model: string) => {
      await invoke("extract_meeting_insights", {
        meetingId,
        provider,
        model,
      });
      await fetchInsights(true);
    },
    [meetingId, fetchInsights],
  );

  const reExtractInsights = useCallback(
    async (provider: string, model: string) => {
      await invoke("re_extract_meeting_insights", {
        meetingId,
        provider,
        model,
      });
      await fetchInsights(true);
    },
    [meetingId, fetchInsights],
  );

  const updateActionItem = useCallback(
    async (
      actionItemId: string,
      assignee: string | null,
      dueDate: string | null,
    ) => {
      await invoke("update_action_item", {
        id: actionItemId,
        assignee,
        dueDate,
      });
      await fetchInsights(true);
    },
    [fetchInsights],
  );

  return {
    insights,
    insightTypes,
    groupedByType,
    loading,
    error,
    extractInsights,
    reExtractInsights,
    toggleActionItem,
    updateActionItem,
    refresh: fetchInsights,
  };
}

export function useAllInsights(
  insightType?: string,
  status?: string,
  search?: string,
) {
  const load = useCallback(
    () => invoke<InsightWithActionItem[]>("get_all_insights", { insightType, status, search }),
    [insightType, status, search],
  );
  const { insights, setInsights, insightTypes, groupedByType, loading, error, fetchInsights, toggleActionItem } =
    useGroupedInsights(load, true);
  const refresh = useCallback(() => fetchInsights(true), [fetchInsights]);

  /** Clears insights from the feed at once, with an Undo. Their meetings keep them. */
  const dismiss = useCallback(
    async (ids: string[]) => {
      if (ids.length === 0) return;
      const gone = new Set(ids);
      setInsights((prev) => prev.filter((i) => !gone.has(i.id)));
      try {
        await invoke("set_insights_dismissed", { ids, dismissed: true });
      } catch (err) {
        toast(`Couldn't dismiss: ${err}`);
        await refresh();
        return;
      }
      toast(ids.length === 1 ? "Dismissed" : `Dismissed ${ids.length}`, {
        action: {
          label: "Undo",
          onClick: () => {
            invoke("set_insights_dismissed", { ids, dismissed: false }).then(refresh, (err) =>
              toast(`Couldn't restore: ${err}`),
            );
          },
        },
      });
    },
    [refresh],
  );

  return {
    insights,
    insightTypes,
    groupedByType,
    loading,
    error,
    refresh,
    toggleActionItem,
    dismiss,
  };
}
