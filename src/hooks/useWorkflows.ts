import { useCallback, useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { useInvokeList } from "@/hooks/useInvokeList";
import type { Workflow, WorkflowRun } from "@/types";

export function useWorkflows() {
  const { items: workflows, loading, refresh } = useInvokeList<Workflow>("list_workflows");

  const createWorkflow = useCallback(
    async (
      name: string,
      description: string | null,
      icon: string | null,
      integrationId: string,
      actionType: string,
      configJson: string,
    ) => {
      const result = await invoke<Workflow>("create_workflow", {
        name,
        description,
        icon,
        integrationId,
        actionType,
        configJson,
      });
      await refresh();
      return result;
    },
    [refresh],
  );

  const updateWorkflow = useCallback(
    async (
      id: string,
      name: string,
      description: string | null,
      icon: string | null,
      integrationId: string,
      actionType: string,
      configJson: string,
      isEnabled: boolean,
    ) => {
      const result = await invoke<Workflow>("update_workflow", {
        id,
        name,
        description,
        icon,
        integrationId,
        actionType,
        configJson,
        isEnabled,
      });
      await refresh();
      return result;
    },
    [refresh],
  );

  const deleteWorkflow = useCallback(
    async (id: string) => {
      await invoke("delete_workflow", { id });
      await refresh();
    },
    [refresh],
  );

  const runWorkflow = useCallback(
    async (
      meetingId: string,
      workflowId: string,
      llm?: { provider?: string; model?: string },
    ) => {
      return invoke<WorkflowRun>("run_workflow", {
        meetingId,
        workflowId,
        llmProvider: llm?.provider,
        llmModel: llm?.model,
      });
    },
    [],
  );

  return {
    workflows,
    loading,
    refresh,
    createWorkflow,
    updateWorkflow,
    deleteWorkflow,
    runWorkflow,
  };
}

export function useWorkflowRuns(meetingId: string | undefined) {
  const [runs, setRuns] = useState<WorkflowRun[]>([]);

  // Runs are optional display data, so a failed load stays quiet.
  const refresh = useCallback(async () => {
    if (!meetingId) return;
    await invoke<WorkflowRun[]>("list_workflow_runs", { meetingId }).then(setRuns, () => {});
  }, [meetingId]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  return { runs, refresh };
}
