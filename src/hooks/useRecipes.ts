import { useCallback } from "react";
import { invoke } from "@tauri-apps/api/core";
import { useInvokeList } from "@/hooks/useInvokeList";
import type { Recipe } from "@/types";

export function useRecipes() {
  const { items: recipes, loading, refresh } = useInvokeList<Recipe>("list_recipes");

  const createRecipe = useCallback(
    async (
      name: string,
      description: string,
      slashCommand: string,
      promptTemplate: string,
      outputFormat: string,
    ) => {
      const recipe = await invoke<Recipe>("create_recipe", {
        name,
        description,
        slashCommand,
        promptTemplate,
        outputFormat,
      });
      await refresh();
      return recipe;
    },
    [refresh],
  );

  const updateRecipe = useCallback(
    async (
      id: string,
      name: string,
      description: string,
      slashCommand: string,
      promptTemplate: string,
      outputFormat: string,
    ) => {
      const recipe = await invoke<Recipe>("update_recipe", {
        id,
        name,
        description,
        slashCommand,
        promptTemplate,
        outputFormat,
      });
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
