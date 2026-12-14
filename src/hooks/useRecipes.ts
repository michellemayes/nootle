import { useCallback } from "react";
import { invoke } from "@tauri-apps/api/core";
import { useInvokeList } from "@/hooks/useInvokeList";
import type { Recipe } from "@/types";

/** What the slash command form edits, named as the backend's commands take it. */
export interface RecipeFields {
  name: string;
  description: string;
  slashCommand: string;
  promptTemplate: string;
  outputFormat: string;
}

export function useRecipes() {
  const { items: recipes, loading, refresh } = useInvokeList<Recipe>("list_recipes");

  const createRecipe = useCallback(
    async (fields: RecipeFields) => {
      const recipe = await invoke<Recipe>("create_recipe", { ...fields });
      await refresh();
      return recipe;
    },
    [refresh],
  );

  const updateRecipe = useCallback(
    async (id: string, fields: RecipeFields) => {
      const recipe = await invoke<Recipe>("update_recipe", { id, ...fields });
      await refresh();
      return recipe;
    },
    [refresh],
  );

  const deleteRecipe = useCallback(
    async (id: string) => {
      await invoke("delete_recipe", { id });
      await refresh();
    },
    [refresh],
  );

  const runRecipe = useCallback(
    async (
      meetingId: string,
      recipeId: string,
      provider: string,
      model: string,
    ) => {
      return invoke<string>("run_recipe", {
        meetingId,
        recipeId,
        provider,
        model,
      });
    },
    [],
  );

  return {
    recipes,
    loading,
    refresh,
    createRecipe,
    updateRecipe,
    deleteRecipe,
    runRecipe,
  };
}
