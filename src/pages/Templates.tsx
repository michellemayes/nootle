import { useSearchParams } from "react-router-dom";
import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/PageHeader";
import { EmptyState } from "@/components/EmptyState";
import { LoadingState, LOADING_COPY } from "@/components/LoadingState";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import {
  Tabs,
  TabsList,
  TabsTrigger,
  TabsContent,
} from "@/components/ui/tabs";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useTemplates, type TemplateFields } from "@/hooks/useTemplates";
import { useRecipes, type RecipeFields } from "@/hooks/useRecipes";
import { FileText, Plus, Trash2, Star, SquareSlash } from "lucide-react";
import type { Template, Recipe } from "@/types";
import { WorkflowsManager } from "@/components/WorkflowsManager";
import { ProBadge, ProGate } from "@/components/ProGate";
import { useProAction } from "@/hooks/usePlan";
import { FormField } from "@/components/FormField";

const EMPTY_TEMPLATE: TemplateFields = {
  name: "",
  description: "",
  sections: "",
  autoApplyRules: "",
  prompt: "",
  isFavorite: false,
  isAutoRun: false,
};

const EMPTY_RECIPE: RecipeFields = {
  name: "",
  description: "",
  slashCommand: "",
  promptTemplate: "",
  outputFormat: "markdown",
};

export function TemplatesPage() {
  const { templates, loading, createTemplate, updateTemplate, deleteTemplate } = useTemplates();

  const {
    recipes,
    loading: recipesLoading,
    createRecipe,
    updateRecipe,
    deleteRecipe,
  } = useRecipes();

  const [dialogOpen, setDialogOpen] = useState(false);
  const [draft, setDraft] = useState(EMPTY_TEMPLATE);
  const editDraft = (patch: Partial<TemplateFields>) => setDraft((d) => ({ ...d, ...patch }));
  const [editingTemplate, setEditingTemplate] = useState<Template | null>(null);

  const [recipeDialogOpen, setRecipeDialogOpen] = useState(false);
  const [recipeDraft, setRecipeDraft] = useState(EMPTY_RECIPE);
  const editRecipeDraft = (patch: Partial<RecipeFields>) => setRecipeDraft((d) => ({ ...d, ...patch }));
  const [editingRecipe, setEditingRecipe] = useState<Recipe | null>(null);
  const [slashCommandError, setSlashCommandError] = useState("");
  const [searchParams] = useSearchParams();
  const [activeTab, setActiveTab] = useState(searchParams.get("tab") ?? "templates");
  const [deleteTemplateTarget, setDeleteTemplateTarget] = useState<Template | null>(null);
  const [deleteRecipeTarget, setDeleteRecipeTarget] = useState<Recipe | null>(null);
  const [workflowDialogOpen, setWorkflowDialogOpen] = useState(false);
  const [newWorkflow, workflowsLocked] = useProAction("workflows", () => setWorkflowDialogOpen(true));

  const handleSubmit = async () => {
    if (!draft.name.trim()) return;
    if (editingTemplate) {
      await updateTemplate(editingTemplate.id, draft);
    } else {
      await createTemplate(draft);
    }
    resetForm();
  };

  const resetForm = () => {
    setDraft(EMPTY_TEMPLATE);
    setEditingTemplate(null);
    setDialogOpen(false);
  };

  const startEditing = (template: Template) => {
    setEditingTemplate(template);
    setDraft({
      name: template.name,
      description: template.description,
      sections: template.sections,
      autoApplyRules: template.auto_apply_rules,
      prompt: template.prompt,
      isFavorite: template.is_favorite,
      isAutoRun: template.is_auto_run,
    });
    setDialogOpen(true);
  };

  const validateSlashCommand = (value: string): boolean => {
    const valid = /^[a-zA-Z0-9-]+$/.test(value);
    if (!valid && value.length > 0) {
      setSlashCommandError("Only letters, numbers, and hyphens allowed");
    } else {
      setSlashCommandError("");
    }
    return valid || value.length === 0;
  };

  const handleRecipeSubmit = async () => {
    const { name, slashCommand, promptTemplate } = recipeDraft;
    if (!name.trim() || !slashCommand.trim() || !promptTemplate.trim()) return;
    if (!validateSlashCommand(slashCommand)) return;

    if (editingRecipe) {
      await updateRecipe(editingRecipe.id, recipeDraft);
    } else {
      await createRecipe(recipeDraft);
    }
    resetRecipeForm();
  };

  const resetRecipeForm = () => {
    setRecipeDraft(EMPTY_RECIPE);
    setEditingRecipe(null);
    setRecipeDialogOpen(false);
    setSlashCommandError("");
  };

  const startEditingRecipe = (recipe: Recipe) => {
    setEditingRecipe(recipe);
    setRecipeDraft({
      name: recipe.name,
      description: recipe.description,
      slashCommand: recipe.slash_command,
      promptTemplate: recipe.prompt_template,
      outputFormat: recipe.output_format,
    });
    setRecipeDialogOpen(true);
  };

  return (
    <div className="flex flex-1 flex-col overflow-hidden">
      <Tabs value={activeTab} onValueChange={setActiveTab} className="flex flex-1 flex-col gap-0 overflow-hidden">
        <PageHeader
          title="Automations"
          tabs={
            <>
              <TabsList>
                <TabsTrigger value="templates">Templates</TabsTrigger>
                <TabsTrigger value="recipes">Slash commands</TabsTrigger>
                <TabsTrigger value="post-meeting">Workflows{workflowsLocked && <ProBadge />}</TabsTrigger>
              </TabsList>
              {activeTab === "templates" && (
                <Button size="sm" variant="outline" onClick={() => setDialogOpen(true)}>
                  <Plus /> New template
                </Button>
              )}
              {activeTab === "recipes" && (
                <Button size="sm" variant="outline" onClick={() => setRecipeDialogOpen(true)}>
                  <Plus /> New slash command
                </Button>
              )}
              {activeTab === "post-meeting" && (
                <Button size="sm" variant="outline" onClick={newWorkflow}>
                  <Plus /> New workflow
                </Button>
              )}
            </>
          }
        />

        <Dialog open={dialogOpen} onOpenChange={(open) => {
          if (!open) resetForm();
          else setDialogOpen(true);
        }}>
                <DialogContent className="max-w-lg">
                  <DialogHeader>
                    <DialogTitle>{editingTemplate ? "Edit template" : "New template"}</DialogTitle>
                    <DialogDescription>
                      {editingTemplate
                        ? "Update how this template summarizes meetings."
                        : "Define how the AI should summarize meetings."}
                    </DialogDescription>
                  </DialogHeader>
                  <div className="space-y-4">
                    <FormField label="Name">
                      <Input
                        placeholder="e.g., Sprint Planning"
                        value={draft.name}
                        onChange={(e) => editDraft({ name: e.target.value })}
                      />
                    </FormField>
                    <FormField label="Description">
                      <Input
                        placeholder="e.g., Weekly sprint planning session"
                        value={draft.description}
                        onChange={(e) => editDraft({ description: e.target.value })}
                      />
                    </FormField>
                    <FormField label="AI prompt">
                      <Textarea
                        placeholder="e.g., Summarize this meeting transcript. Include key discussion points, decisions made, and action items."
                        value={draft.prompt}
                        onChange={(e) => editDraft({ prompt: e.target.value })}
                        rows={3}
                      />
                      <p className="mt-1 text-xs text-muted-foreground">
                        Instructions for the AI when summarizing meetings with this template.
                      </p>
                    </FormField>
                    <div className="flex items-center gap-6">
                      <label className="flex cursor-pointer items-center gap-2 text-sm">
                        <Switch
                          checked={draft.isFavorite}
                          onCheckedChange={(isFavorite) => editDraft({ isFavorite })}
                        />
                        Favorite
                      </label>
                      <label className="flex cursor-pointer items-center gap-2 text-sm">
                        <Switch
                          checked={draft.isAutoRun}
                          onCheckedChange={(isAutoRun) => editDraft({ isAutoRun })}
                        />
                        Auto-run after recording
                      </label>
                    </div>

                    <FormField label="Sections (JSON)">
                      <Textarea
                        placeholder='e.g., ["Summary", "Action Items", "Decisions"]'
                        value={draft.sections}
                        onChange={(e) => editDraft({ sections: e.target.value })}
                        rows={2}
                      />
                    </FormField>
                    <FormField label="Auto-apply rules (JSON)">
                      <Textarea
                        placeholder='e.g., {"category": "engineering"}'
                        value={draft.autoApplyRules}
                        onChange={(e) => editDraft({ autoApplyRules: e.target.value })}
                        rows={2}
                      />
                    </FormField>
                  </div>
                  <DialogFooter>
                    <Button variant="outline" onClick={resetForm}>
                      Cancel
                    </Button>
                    <Button onClick={handleSubmit} disabled={!draft.name.trim()}>
                      {editingTemplate ? "Save" : "Create"}
                    </Button>
                  </DialogFooter>
                </DialogContent>
              </Dialog>
            <Dialog
              open={recipeDialogOpen}
              onOpenChange={(open) => {
                if (!open) resetRecipeForm();
                else setRecipeDialogOpen(true);
              }}
            >
              <DialogContent className="max-w-lg">
                <DialogHeader>
                  <DialogTitle>
                    {editingRecipe ? "Edit slash command" : "New slash command"}
                  </DialogTitle>
                  <DialogDescription>
                    {editingRecipe
                      ? "Update this slash command's prompt and output."
                      : "A reusable AI prompt you can run from meeting chat by typing /."}
                  </DialogDescription>
                </DialogHeader>
                <div className="space-y-4">
                  <FormField label="Name">
                    <Input
                      placeholder="e.g., Write brief"
                      value={recipeDraft.name}
                      onChange={(e) => editRecipeDraft({ name: e.target.value })}
                    />
                  </FormField>
                  <FormField label="Slash command">
                    <div className="flex items-center gap-2">
                      <span className="text-sm text-muted-foreground">/</span>
                      <Input
                        placeholder="e.g., brief"
                        value={recipeDraft.slashCommand}
                        onChange={(e) => {
                          editRecipeDraft({ slashCommand: e.target.value });
                          validateSlashCommand(e.target.value);
                        }}
                      />
                    </div>
                    {slashCommandError && (
                      <p className="text-xs text-destructive mt-1">{slashCommandError}</p>
                    )}
                  </FormField>
                  <FormField label="Description">
                    <Input
                      placeholder="e.g., Turn a brainstorm into a structured brief"
                      value={recipeDraft.description}
                      onChange={(e) => editRecipeDraft({ description: e.target.value })}
                    />
                  </FormField>
                  <FormField label="Prompt template">
                    <Textarea
                      placeholder="Use variables: {{transcript}}, {{title}}, {{date}}, {{summary}}"
                      value={recipeDraft.promptTemplate}
                      onChange={(e) => editRecipeDraft({ promptTemplate: e.target.value })}
                      rows={6}
                    />
                    <p className="text-xs text-muted-foreground mt-1">
                      Available variables: {"{{transcript}}"}, {"{{title}}"},{" "}
                      {"{{date}}"}, {"{{summary}}"}
                    </p>
                  </FormField>
                  <FormField label="Output format">
                    <Select
                      containerClassName="w-full"
                      value={recipeDraft.outputFormat}
                      onChange={(e) => editRecipeDraft({ outputFormat: e.target.value })}
                    >
                      <option value="markdown">Markdown</option>
                      <option value="plain">Plain text</option>
                      <option value="json">JSON</option>
                    </Select>
                  </FormField>
                </div>
                <DialogFooter>
                  <Button variant="outline" onClick={resetRecipeForm}>Cancel</Button>
                  <Button
                    onClick={handleRecipeSubmit}
                    disabled={
                      !recipeDraft.name.trim() ||
                      !recipeDraft.slashCommand.trim() ||
                      !recipeDraft.promptTemplate.trim() ||
                      !!slashCommandError
                    }
                  >
                    {editingRecipe ? "Save" : "Create"}
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>

        <TabsContent value="templates" className="mt-0 flex-1 overflow-auto">
          <div className="flex flex-col gap-6 p-6">
            {loading ? (
              <LoadingState message={LOADING_COPY.templates} layout="inline" />
            ) : templates.length === 0 ? (
              <EmptyState
                icon={FileText}
                title="No templates yet"
                description="Templates control how meetings are summarized."
                action={
                  <Button size="sm" onClick={() => setDialogOpen(true)}>
                    <Plus /> New template
                  </Button>
                }
              />
            ) : (
              <CardGrid>
                {templates.map((template) => (
                  <AutomationCard
                    key={template.id}
                    name={template.name}
                    description={template.description}
                    favorite={template.is_favorite}
                    meta={template.is_auto_run && <Badge variant="secondary" size="sm">Auto-run</Badge>}
                    onEdit={() => startEditing(template)}
                    onDelete={template.is_builtin ? undefined : () => setDeleteTemplateTarget(template)}
                  />
                ))}
              </CardGrid>
            )}
          </div>
        </TabsContent>

        <TabsContent value="recipes" className="mt-0 flex-1 overflow-auto">
          <div className="flex flex-col gap-6 p-6">
            {recipesLoading ? (
              <LoadingState message={LOADING_COPY.slashCommands} layout="inline" />
            ) : recipes.length === 0 ? (
              <EmptyState
                icon={SquareSlash}
                title="No slash commands yet"
                description="Slash commands are reusable prompts you can run from meeting chat."
                action={
                  <Button size="sm" onClick={() => setRecipeDialogOpen(true)}>
                    <Plus /> New slash command
                  </Button>
                }
              />
            ) : (
              <CardGrid>
                {recipes.map((recipe) => (
                  <AutomationCard
                    key={recipe.id}
                    name={recipe.name}
                    description={recipe.description}
                    meta={<code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs">/{recipe.slash_command}</code>}
                    onEdit={() => startEditingRecipe(recipe)}
                    onDelete={recipe.is_builtin ? undefined : () => setDeleteRecipeTarget(recipe)}
                  />
                ))}
              </CardGrid>
            )}
          </div>
        </TabsContent>

        <TabsContent value="post-meeting" className="mt-0 flex-1 overflow-auto">
          <div className="p-6">
            <ProGate feature="workflows" className="max-w-xl">
              <WorkflowsManager
                creating={workflowDialogOpen}
                onCreatingChange={setWorkflowDialogOpen}
              />
            </ProGate>
          </div>
        </TabsContent>
      </Tabs>

      <ConfirmDialog
        open={deleteTemplateTarget !== null}
        onOpenChange={(open) => !open && setDeleteTemplateTarget(null)}
        title="Delete template?"
        description={
          <>
            <span className="font-medium text-foreground">{deleteTemplateTarget?.name}</span>{" "}
            will be permanently deleted. Summaries already created with it are kept.
          </>
        }
        onConfirm={async () => {
          if (deleteTemplateTarget) await deleteTemplate(deleteTemplateTarget.id);
        }}
      />

      <ConfirmDialog
        open={deleteRecipeTarget !== null}
        onOpenChange={(open) => !open && setDeleteRecipeTarget(null)}
        title="Delete slash command?"
        description={
          <>
            <span className="font-medium text-foreground">/{deleteRecipeTarget?.slash_command}</span>{" "}
            will be permanently deleted.
          </>
        }
        onConfirm={async () => {
          if (deleteRecipeTarget) await deleteRecipe(deleteRecipeTarget.id);
        }}
      />
    </div>
  );
}

function CardGrid({ children }: { children: ReactNode }) {
  return <div className="grid grid-cols-1 gap-3 @xl/main:grid-cols-2 @4xl/main:grid-cols-3">{children}</div>;
}

/** A template or slash command: the whole card opens it for editing. */
function AutomationCard({
  name,
  description,
  favorite,
  meta,
  onEdit,
  onDelete,
}: {
  name: string;
  description?: string | null;
  favorite?: boolean;
  meta?: ReactNode;
  onEdit: () => void;
  onDelete?: () => void;
}) {
  return (
    <Card className="group relative h-full gap-0 p-4 transition-colors hover:border-primary/40 hover:bg-accent/30">
      <button type="button" onClick={onEdit} className="absolute inset-0 rounded-xl" aria-label={`Edit ${name}`} />
      <div className="flex items-start gap-2">
        <h3 className="min-w-0 flex-1 font-medium leading-snug">{name}</h3>
        {favorite && <Star className="mt-0.5 size-3.5 shrink-0 fill-highlight text-highlight" aria-label="Favorite" />}
        {onDelete && (
          <Button
            variant="ghost"
            size="icon-xs"
            className="relative -mr-1 -mt-0.5 text-muted-foreground opacity-0 group-hover:opacity-100 hover:text-destructive focus-visible:opacity-100"
            onClick={onDelete}
            title="Delete"
          >
            <Trash2 />
          </Button>
        )}
      </div>
      {description && <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">{description}</p>}
      {meta && <div className="mt-3 flex flex-wrap items-center gap-1.5">{meta}</div>}
    </Card>
  );
}
