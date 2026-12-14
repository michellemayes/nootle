import { useCallback } from "react";
import { invoke } from "@tauri-apps/api/core";
import { useInvokeList } from "@/hooks/useInvokeList";
import type { Template } from "@/types";

/** What the template form edits, named as the backend's commands take it. */
export interface TemplateFields {
  name: string;
  description: string;
  sections: string;
  autoApplyRules: string;
  prompt: string;
  isFavorite: boolean;
  isAutoRun: boolean;
}

export function useTemplates() {
  const { items: templates, loading, refresh } = useInvokeList<Template>("list_templates");

  const createTemplate = useCallback(
    async (fields: TemplateFields) => {
      const template = await invoke<Template>("create_template", { ...fields });
      await refresh();
      return template;
    },
    [refresh],
  );

  const deleteTemplate = useCallback(
    async (id: string) => {
      await invoke("delete_template", { id });
      await refresh();
    },
    [refresh],
  );

  const updateTemplate = useCallback(
    async (id: string, fields: TemplateFields) => {
      const template = await invoke<Template>("update_template", { params: { id, ...fields } });
      await refresh();
      return template;
    },
    [refresh],
  );

  return { templates, loading, refresh, createTemplate, updateTemplate, deleteTemplate };
}
