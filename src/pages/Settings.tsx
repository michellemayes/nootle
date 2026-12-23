import { useState, useCallback, useEffect } from "react";
import type { ReactNode } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { Link as RouterLink, useSearchParams } from "react-router-dom";
import { open } from "@tauri-apps/plugin-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardHeader, CardTitle, CardDescription, CardAction } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Collapsible } from "@/components/Collapsible";
import { PageHeader } from "@/components/PageHeader";
import { McpSetup } from "@/components/McpSetup";
import { ContinueInSettings } from "@/components/ContinueInSettings";
import { AiConnectorCard } from "@/components/AiConnectorCard";
import { PlanSettings } from "@/components/PlanSettings";
import { ProSwitch } from "@/components/ProGate";
import { useProSetting } from "@/hooks/usePlan";
import { CustomEndpointCard } from "@/components/CustomEndpointCard";
import { CopyButton } from "@/components/CopyButton";
import { DictionaryManager } from "@/components/DictionaryManager";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { LoadingState, LOADING_COPY } from "@/components/LoadingState";
import { INSIGHT_ICONS } from "@/lib/insightIcons";
import { useApiKeys } from "@/hooks/useApiKeys";
import { useLLM } from "@/hooks/useLLM";
import { useModelDownload, type ModelOnDiskStatus, type StorageUsage } from "@/hooks/useModelDownload";
import { toast } from "@/components/Toaster";
import { useTheme } from "@/hooks/useTheme";
import { useBooleanSetting, useSetting } from "@/hooks/useBooleanSetting";
import { AUTO_STOP_SETTING } from "@/components/AutoStopBanner";
import { cn, plural } from "@/lib/utils";
import { SettingRow } from "@/components/SettingRow";
import { LinearTeamSetting } from "@/components/LinearTeamSetting";

import { useInsightTypes } from "@/hooks/useInsightTypes";
import { useAppVersion } from "@/hooks/useAppVersion";
import { AUTO_UPDATE_SETTING, checkForUpdates, useUpdater } from "@/hooks/useUpdater";
import { AccentColorPicker, BackgroundThemePicker } from "@/components/ThemePickers";
import { VariantPicker, DownloadProgressBar } from "@/components/ModelDownload";
import { EyeOff, Eye, Moon, Sun, Pencil, Trash2, Plus, Link, Unlink, LogIn, ExternalLink, Terminal, Loader2, RefreshCw } from "lucide-react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { formatBytes } from "@/lib/utils";
import { useIntegrations } from "@/hooks/useIntegrations";
import { INTEGRATION_TYPES, credentialsFilled } from "@/lib/integrations";
import { SNAPSHOTS_SETTING } from "@/hooks/useSnapshots";
import { COACH_SETTING } from "@/hooks/useCoach";
import { NOTE_SUGGESTIONS_SETTING } from "@/hooks/useNoteSuggestions";
import { DAILY_DIGEST_SETTING } from "@/lib/digest";
import { PEOPLE_CHANGED, removePerson } from "@/lib/people";
import { unlistenAll } from "@/lib/events";
import { useLayoutStyle, type LayoutStyle } from "@/lib/layoutStyle";
import { useGlobalLLMSelection } from "@/contexts/LLMSelectionContext";

const PROVIDERS = ["openai", "anthropic", "google", "groq", "openrouter", "bedrock", "codex"];

const CLI_PROVIDERS = ["claude-agent", "codex-cli"] as const;

const AUTO_DETECTED_PROVIDERS = ["ollama", ...CLI_PROVIDERS] as const;

/** Providers set up in their own card rather than with a single key. */
const PROVIDERS_WITH_OWN_CARD = new Set<string>([...AUTO_DETECTED_PROVIDERS, "custom"]);

const PROVIDER_DISPLAY_NAMES: Record<string, string> = {
  openai: "OpenAI",
  anthropic: "Anthropic",
  google: "Google",
  groq: "Groq",
  openrouter: "OpenRouter",
  bedrock: "AWS Bedrock",
  ollama: "Ollama (local)",
  codex: "Codex (API key)",
  "codex-cli": "Codex CLI (ChatGPT subscription)",
  "claude-agent": "Claude CLI (claude -p)",
  linear: "Linear",
  asana: "Asana",
  obsidian: "Obsidian",
};

const PROVIDER_KEY_PLACEHOLDERS: Record<string, string> = {
  bedrock: "us-east-1:ABSK_yourkey…  (region:key)",
  codex: "sk-… (OpenAI API key with Codex access)",
};

const AUTO_DETECTED_HINTS: Record<string, { detected: string; notDetected: string }> = {
  ollama: {
    detected: "Reachable at 127.0.0.1:11434 — no API key needed.",
    notDetected: "Not detected. Start Ollama locally (e.g. `ollama serve`), then restart Nootle.",
  },
  "claude-agent": {
    detected: "Using `claude` on your PATH — no API key needed.",
    notDetected: "Not detected. Install the Claude Code CLI and sign in with your Claude subscription, then restart Nootle.",
  },
  "codex-cli": {
    detected: "Using `codex` on your PATH — no API key needed.",
    notDetected: "Not detected. Install the Codex CLI and sign in with your ChatGPT subscription, then restart Nootle.",
  },
};

function IntegrationCard({ intType, connectedIntegration, canSignIn, quickConnect, onConnect, onSignIn, onCancelSignIn, onDisconnect, children }: {
  intType: typeof INTEGRATION_TYPES[number];
  connectedIntegration: { id: string; name: string } | undefined;
  canSignIn: boolean;
  /** A no-token way to connect using a sign-in already on this Mac. */
  quickConnect?: { label: string; connect: () => Promise<unknown> };
  onConnect: (type: string, name: string, creds: Record<string, string>) => Promise<void>;
  onSignIn: (type: string) => Promise<unknown>;
  onCancelSignIn: () => Promise<unknown>;
  onDisconnect: (id: string) => Promise<void>;
  /** Settings for the integration, shown under its row. */
  children?: ReactNode;
}) {
  const [expanded, setExpanded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [signInError, setSignInError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [speakerRows, setSpeakerRows] = useState<{ label: string; name: string }[]>([]);
  const isConnected = !!connectedIntegration;

  const updateSpeakerRow = (i: number, patch: Partial<{ label: string; name: string }>) =>
    setSpeakerRows((prev) => prev.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  const resetForm = () => {
    setFields({});
    setSpeakerRows([]);
    setExpanded(false);
  };

  const handleSignIn = async () => {
    setSignInError(null);
    setSigningIn(true);
    try {
      await onSignIn(intType.type);
      setExpanded(false);
    } catch (err) {
      setSignInError(String(err));
    } finally {
      setSigningIn(false);
    }
  };

  const handleQuickConnect = async () => {
    if (!quickConnect) return;
    setSignInError(null);
    setSaving(true);
    try {
      await quickConnect.connect();
      setExpanded(false);
    } catch (err) {
      setSignInError(String(err));
    } finally {
      setSaving(false);
    }
  };
  const isEmail = intType.type === "email";
  const isObsidian = intType.type === "obsidian";

  const handleConnect = async () => {
    if (isEmail) {
      setSaving(true);
      try {
        await onConnect("email", "Email", {});
      } finally {
        setSaving(false);
      }
      return;
    }
    if (!expanded) {
      setExpanded(true);
      return;
    }

    if (!credentialsFilled(intType, fields)) return;

    let creds: Record<string, string> = fields;
    if (isObsidian) {
      const speakerMap: Record<string, string> = {};
      speakerRows.forEach((row) => {
        const label = row.label.trim();
        const name = row.name.trim();
        if (label && name) {
          speakerMap[label] = name;
        }
      });
      creds = {
        vault_path: fields.vault_path,
        speaker_map: JSON.stringify(speakerMap),
      };
    }

    setSaving(true);
    try {
      await onConnect(intType.type, intType.name, creds);
      resetForm();
    } finally {
      setSaving(false);
    }
  };

  const handleDisconnect = async () => {
    if (!connectedIntegration) return;
    setSaving(true);
    try {
      await onDisconnect(connectedIntegration.id);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="py-3">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-2 flex-1 min-w-0">
          <span className="text-sm font-medium truncate">{connectedIntegration?.name ?? intType.name}</span>
          {isConnected ? (
            <Badge variant="success" size="sm">Connected</Badge>
          ) : (
            <Badge variant="secondary" size="sm">Not connected</Badge>
          )}
        </div>
        {isConnected ? (
          <Button variant="outline" size="sm" onClick={handleDisconnect} disabled={saving}>
            <Unlink />
            Disconnect
          </Button>
        ) : signingIn ? (
          <>
            <span className="text-xs text-muted-foreground">Finish signing in in your browser…</span>
            <Button variant="ghost" size="sm" onClick={() => onCancelSignIn()}>
              Cancel
            </Button>
          </>
        ) : canSignIn ? (
          <Button variant="outline" size="sm" onClick={handleSignIn}>
            <LogIn />
            Sign in with {intType.name}
          </Button>
        ) : quickConnect ? (
          <Button variant="outline" size="sm" onClick={handleQuickConnect} disabled={saving}>
            <Terminal />
            {quickConnect.label}
          </Button>
        ) : (
          <Button variant="outline" size="sm" onClick={handleConnect} disabled={saving}>
            <Link />
            {isEmail ? "Enable" : "Connect"}
          </Button>
        )}
      </div>
      {children}
      {!isConnected && signInError && (
        <p className="mt-2 text-xs text-destructive">{signInError}</p>
      )}
      {!isConnected && (canSignIn || quickConnect) && !signingIn && !expanded && (
        <Button
          variant="link"
          size="xs"
          className="mt-1 px-0 text-muted-foreground"
          onClick={() => setExpanded(true)}
        >
          Use a token instead
        </Button>
      )}
      <Collapsible open={expanded && !isConnected && intType.fields.length > 0}>
        <div className="mt-3 space-y-2">
              {"tokenUrl" in intType && (
                <div className="flex flex-wrap items-start gap-2 rounded-md bg-muted/50 p-2">
                  <p className="text-xs text-muted-foreground flex-1 min-w-40">{intType.tokenHint}</p>
                  <Button variant="outline" size="xs" onClick={() => openUrl(intType.tokenUrl)}>
                    <ExternalLink />
                    Get a token
                  </Button>
                </div>
              )}
              {intType.fields.map((field) => (
                <div key={field.key} className="flex flex-wrap items-center gap-2">
                  <label className="text-xs text-muted-foreground w-24 shrink-0">{field.label}</label>
                  {field.key === "vault_path" ? (
                    <div className="flex gap-2 flex-1 min-w-40">
                      <Input
                        readOnly
                        placeholder={field.placeholder}
                        value={fields[field.key] ?? ""}
                        className="flex-1"
                      />
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={async () => {
                          const selected = await open({ directory: true, title: "Select Obsidian vault" });
                          if (selected) {
                            setFields((prev) => ({ ...prev, [field.key]: selected as string }));
                          }
                        }}
                      >
                        Browse
                      </Button>
                    </div>
                  ) : (
                    <Input
                      type="password"
                      placeholder={field.placeholder}
                      value={fields[field.key] ?? ""}
                      onChange={(e) => setFields((prev) => ({ ...prev, [field.key]: e.target.value }))}
                      className="flex-1"
                    />
                  )}
                </div>
              ))}
              {isObsidian && (
                <div className="space-y-2 pt-2">
                  <label className="text-xs font-medium text-muted-foreground">People links</label>
                  <p className="text-xs text-muted-foreground">Turn names that appear in summaries and action items into [[wikilinks]] to your people notes. Transcript labels like "Speaker 1" are assigned per meeting, so they can't be mapped here.</p>
                  {speakerRows.map((row, i) => (
                    <div key={i} className="flex items-center gap-2">
                      <Input
                        placeholder="Mike"
                        value={row.label}
                        onChange={(e) => updateSpeakerRow(i, { label: e.target.value })}
                        className="flex-1"
                      />
                      <span className="text-xs text-muted-foreground">→</span>
                      <Input
                        placeholder="Mike Ross"
                        value={row.name}
                        onChange={(e) => updateSpeakerRow(i, { name: e.target.value })}
                        className="flex-1"
                      />
                      <Button variant="ghost" size="icon-sm" aria-label="Remove person" onClick={() => setSpeakerRows((prev) => prev.filter((_, j) => j !== i))}>
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  ))}
                  <Button variant="outline" size="sm" onClick={() => setSpeakerRows((prev) => [...prev, { label: "", name: "" }])}>
                    <Plus /> Add person
                  </Button>
                </div>
              )}
              <div className="flex gap-2 justify-end pt-1">
                <Button variant="ghost" size="sm" onClick={resetForm}>
                  Cancel
                </Button>
                <Button
                  size="sm"
                  onClick={handleConnect}
                  disabled={saving || !credentialsFilled(intType, fields)}
                >
                  {saving ? "Saving…" : "Save"}
                </Button>
              </div>
        </div>
      </Collapsible>
    </div>
  );
}

function IntegrationsManager() {
  const { integrations, loading, signIn, cancelSignIn, githubCliAvailable, connectGithubCli, createIntegration, deleteIntegration } = useIntegrations();

  const handleConnect = async (type: string, name: string, creds: Record<string, string>) => {
    await createIntegration(type, name, JSON.stringify(creds));
  };

  const handleDisconnect = async (id: string) => {
    await deleteIntegration(id);
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Integrations</CardTitle>
      </CardHeader>
      <CardContent>
        {loading ? (
          <LoadingState message={LOADING_COPY.integrations} layout="inline" />
        ) : (
          <div className="divide-y">
            {INTEGRATION_TYPES.map((intType) => (
              <IntegrationCard
                key={intType.type}
                intType={intType}
                connectedIntegration={integrations.find((i) => i.integration_type === intType.type)}
                canSignIn={"signIn" in intType}
                quickConnect={intType.type === "github" && githubCliAvailable
                  ? { label: "Use GitHub CLI sign-in", connect: connectGithubCli }
                  : undefined}
                onConnect={handleConnect}
                onSignIn={signIn}
                onCancelSignIn={cancelSignIn}
                onDisconnect={handleDisconnect}
              >
                {intType.type === "linear" && (
                  <LinearTeamSetting key={integrations.find((i) => i.integration_type === "linear")?.id ?? "key"} />
                )}
              </IntegrationCard>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}


function ApiKeyRow({ provider, isStored, onSave, onDelete }: {
  provider: string;
  isStored: boolean;
  onSave: (key: string) => Promise<void>;
  onDelete: () => Promise<void>;
}) {
  const [editing, setEditing] = useState(false);
  const [keyValue, setKeyValue] = useState("");
  const [showKey, setShowKey] = useState(false);
  const [saving, setSaving] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const displayName = PROVIDER_DISPLAY_NAMES[provider] ?? provider;

  const handleSave = async () => {
    if (!keyValue.trim()) return;
    setSaving(true);
    try {
      await onSave(keyValue);
      setKeyValue("");
      setEditing(false);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3">
      <div className="flex items-center gap-2 w-32 shrink-0">
        <span className="text-sm font-medium">{displayName}</span>
        {isStored && <Badge variant="success" size="sm">Saved</Badge>}
      </div>

      {editing ? (
        <div className="flex min-w-0 flex-1 basis-56 items-center gap-2">
          <Input
            type={showKey ? "text" : "password"}
            placeholder={PROVIDER_KEY_PLACEHOLDERS[provider] ?? `${displayName} API key`}
            value={keyValue}
            onChange={(e) => setKeyValue(e.target.value)}
            className="min-w-0 flex-1"
          />
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={() => setShowKey(!showKey)}
            title={showKey ? "Hide key" : "Show key"}
            aria-label={showKey ? "Hide key" : "Show key"}
          >
            {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </Button>
          <Button size="sm" onClick={handleSave} disabled={saving || !keyValue.trim()}>
            {saving ? "Saving…" : "Save"}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setEditing(false);
              setKeyValue("");
            }}
          >
            Cancel
          </Button>
        </div>
      ) : (
        <div className="flex min-w-0 flex-1 basis-56 items-center gap-2">
          {isStored ? (
            <>
              <span className="min-w-0 flex-1 truncate text-sm text-muted-foreground font-mono">
                {"*".repeat(24)}
              </span>
              <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
                Update
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className="text-destructive hover:text-destructive"
                onClick={() => setConfirmingDelete(true)}
              >
                Delete
              </Button>
            </>
          ) : (
            <>
              <span className="flex-1 text-sm text-muted-foreground">
                Not configured
              </span>
              <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
                Add key
              </Button>
            </>
          )}
        </div>
      )}
      <ConfirmDialog
        open={confirmingDelete}
        onOpenChange={setConfirmingDelete}
        title="Delete API key?"
        description={`Nootle will stop using ${displayName} until you add a new key.`}
        onConfirm={onDelete}
      />
    </div>
  );
}

function AutoDetectedProviderRow({ provider, detected }: { provider: string; detected: boolean }) {
  const hint = AUTO_DETECTED_HINTS[provider];
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 py-3">
      <div className="flex items-center gap-2 w-48 shrink-0">
        <span className="text-sm font-medium">{PROVIDER_DISPLAY_NAMES[provider] ?? provider}</span>
        {detected && <Badge variant="success" size="sm">Detected</Badge>}
      </div>
      <div className="min-w-0 flex-1 basis-56 text-sm text-muted-foreground">
        {detected ? hint?.detected : hint?.notDetected}
      </div>
    </div>
  );
}

interface InsightTypeDraft {
  name: string;
  slug: string;
  description: string;
  prompt: string;
  icon: string;
  hasAction: boolean;
}

const NEW_INSIGHT_TYPE: InsightTypeDraft = {
  name: "",
  slug: "",
  description: "",
  prompt: "",
  icon: "lightbulb",
  hasAction: false,
};

function InsightIconSelect({ value, onChange }: { value: string; onChange: (icon: string) => void }) {
  return (
    <Select size="sm" containerClassName="w-40" value={value} onChange={(e) => onChange(e.target.value)} aria-label="Icon">
      {INSIGHT_ICONS.map((entry) => (
        <option key={entry.value} value={entry.value}>
          {entry.label}
        </option>
      ))}
    </Select>
  );
}

function HasActionFieldsCheckbox({ checked, onChange }: { checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <label className="flex w-fit cursor-pointer items-center gap-2 text-sm">
      <Checkbox checked={checked} onCheckedChange={(c) => onChange(c === true)} />
      Has action fields (assignee, due date)
    </label>
  );
}

function InsightTypesManager() {
  const { types, createInsightType, updateInsightType, deleteInsightType } = useInsightTypes();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [edit, setEdit] = useState(NEW_INSIGHT_TYPE);
  const patchEdit = (patch: Partial<InsightTypeDraft>) => setEdit((d) => ({ ...d, ...patch }));
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState(NEW_INSIGHT_TYPE);
  const patchDraft = (patch: Partial<InsightTypeDraft>) => setDraft((d) => ({ ...d, ...patch }));
  const [deleteTarget, setDeleteTarget] = useState<typeof types[0] | null>(null);

  const startEditing = (t: typeof types[0]) => {
    setEditingId(t.id);
    setEdit({
      ...NEW_INSIGHT_TYPE,
      name: t.name,
      description: t.description ?? "",
      prompt: t.extraction_prompt,
      icon: t.icon,
      hasAction: t.has_action_fields,
    });
  };

  const handleSaveEdit = async (id: string) => {
    await updateInsightType(id, edit.name, edit.description || null, edit.prompt, edit.icon, edit.hasAction);
    setEditingId(null);
  };

  const handleCreate = async () => {
    if (!draft.name.trim() || !draft.slug.trim() || !draft.prompt.trim()) return;
    await createInsightType(draft.name, draft.slug, draft.description || null, draft.prompt, draft.icon, draft.hasAction);
    setAdding(false);
    setDraft(NEW_INSIGHT_TYPE);
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Insight types</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {types.map((t) => (
          <div key={t.id} className="border rounded-lg p-4 space-y-3">
            {editingId === t.id ? (
              <>
                <div className="flex items-center gap-2">
                  <Input
                    value={edit.name}
                    onChange={(e) => patchEdit({ name: e.target.value })}
                    className="h-8 flex-1"
                    placeholder="Name"
                  />
                  <InsightIconSelect value={edit.icon} onChange={(icon) => patchEdit({ icon })} />
                </div>
                <Input
                  value={edit.description}
                  onChange={(e) => patchEdit({ description: e.target.value })}
                  className="h-8"
                  placeholder="Description"
                />
                <Textarea
                  value={edit.prompt}
                  onChange={(e) => patchEdit({ prompt: e.target.value })}
                  className="min-h-20"
                  placeholder="Extraction prompt"
                />
                <HasActionFieldsCheckbox checked={edit.hasAction} onChange={(hasAction) => patchEdit({ hasAction })} />
                <div className="flex gap-2">
                  <Button size="sm" onClick={() => handleSaveEdit(t.id)}>Save</Button>
                  <Button variant="ghost" size="sm" onClick={() => setEditingId(null)}>Cancel</Button>
                </div>
              </>
            ) : (
              <>
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold">{t.name}</span>
                    <Badge variant="secondary" size="sm">{t.slug}</Badge>
                    {t.is_builtin && <Badge variant="outline" size="sm">Built-in</Badge>}
                    {t.has_action_fields && <Badge variant="outline" size="sm">Action fields</Badge>}
                  </div>
                  <div className="flex gap-1">
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      className="text-muted-foreground hover:text-foreground"
                      onClick={() => startEditing(t)}
                      title="Edit"
                      aria-label="Edit"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </Button>
                    {!t.is_builtin && (
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        className="text-muted-foreground hover:text-destructive"
                        onClick={() => setDeleteTarget(t)}
                        title="Delete"
                        aria-label="Delete"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    )}
                  </div>
                </div>
                {t.description && (
                  <p className="text-xs text-muted-foreground">{t.description}</p>
                )}
                <details className="text-xs">
                  <summary className="cursor-pointer text-muted-foreground hover:text-foreground">
                    Extraction prompt
                  </summary>
                  <pre className="mt-1 whitespace-pre-wrap rounded bg-muted p-2 text-xs">
                    {t.extraction_prompt}
                  </pre>
                </details>
              </>
            )}
          </div>
        ))}

        {adding ? (
          <div className="border rounded-lg p-4 space-y-3 border-dashed">
            <div className="flex gap-2">
              <Input
                value={draft.name}
                onChange={(e) => patchDraft({ name: e.target.value })}
                className="h-8 flex-1"
                placeholder="Name (e.g. Risk)"
              />
              <Input
                value={draft.slug}
                onChange={(e) => patchDraft({ slug: e.target.value })}
                className="h-8 w-40"
                placeholder="Slug (e.g. risk)"
              />
              <InsightIconSelect value={draft.icon} onChange={(icon) => patchDraft({ icon })} />
            </div>
            <Input
              value={draft.description}
              onChange={(e) => patchDraft({ description: e.target.value })}
              className="h-8"
              placeholder="Description (optional)"
            />
            <Textarea
              value={draft.prompt}
              onChange={(e) => patchDraft({ prompt: e.target.value })}
              className="min-h-20"
              placeholder="Extraction prompt — tell the LLM how to identify this type"
            />
            <HasActionFieldsCheckbox checked={draft.hasAction} onChange={(hasAction) => patchDraft({ hasAction })} />
            <div className="flex gap-2">
              <Button size="sm" onClick={handleCreate} disabled={!draft.name.trim() || !draft.slug.trim() || !draft.prompt.trim()}>
                Create
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setAdding(false)}>Cancel</Button>
            </div>
          </div>
        ) : (
          <Button variant="outline" size="sm" onClick={() => setAdding(true)}>
            <Plus /> New insight type
          </Button>
        )}
      </CardContent>
      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        title="Delete insight type?"
        description={
          <>
            <span className="font-medium text-foreground">{deleteTarget?.name}</span>{" "}
            will be permanently deleted and no longer extracted from new meetings.
          </>
        }
        onConfirm={async () => {
          if (deleteTarget) await deleteInsightType(deleteTarget.id);
        }}
      />
    </Card>
  );
}


interface VoiceProfile {
  id: string;
  name: string;
  samples: number;
  updated_at: string;
}

/** A switch for a boolean setting, labelled with the row's label. */
function BooleanSettingRow({ setting, defaultValue, label, description }: {
  setting: string;
  defaultValue: boolean;
  label: string;
  description?: string;
}) {
  const [enabled, setEnabled] = useBooleanSetting(setting, defaultValue);
  return (
    <SettingRow
      label={label}
      description={description}
      control={<Switch checked={enabled} onCheckedChange={setEnabled} aria-label={label} />}
    />
  );
}

/** "Remember voices": off by default because a voice fingerprint is
 * biometric data. Lists what's remembered, each deletable. */
function RememberedVoices() {
  const [enabled, setEnabled] = useBooleanSetting("remember_voices", false);
  const [voices, setVoices] = useState<VoiceProfile[]>([]);

  const refresh = useCallback(() => {
    invoke<VoiceProfile[]>("list_voice_profiles").then(setVoices).catch(() => {});
  }, []);
  useEffect(() => {
    refresh();
    return unlistenAll(listen(PEOPLE_CHANGED, refresh));
  }, [refresh]);

  return (
    <div className="space-y-3">
      <SettingRow
        label="Remember voices"
        description="Name people you've named before by their voice. Voiceprints stay on this Mac"
        control={<Switch checked={enabled} onCheckedChange={setEnabled} aria-label="Remember voices" />}
      />
      {voices.length > 0 && (
        <div className="rounded-md bg-muted/50 p-3">
          <div className="mb-2 flex items-center justify-between">
            <p className="text-xs text-muted-foreground">
              {plural(voices.length, "remembered voice")}
            </p>
            <Button
              variant="ghost"
              size="sm"
              onClick={async () => {
                await invoke("forget_all_voices");
                refresh();
              }}
            >
              Forget all
            </Button>
          </div>
          <ul className="divide-y">
            {voices.map((v) => (
              <li key={v.id} className="flex items-center justify-between py-1.5 text-sm">
                <span>
                  {v.name}
                  <span className="ml-2 text-xs text-muted-foreground">
                    learned from {plural(v.samples, "meeting")}
                  </span>
                </span>
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={`Remove ${v.name}`}
                  onClick={() => removePerson(v.name)}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

/** Live Assist answers questions heard while recording from your documents and past meetings. */
function LiveAssistSetting() {
  return (
    <ProSwitch label="Live Assist" setting={useProSetting("live_assist", "live-assist")}>
      Answer questions asked in calls from your{" "}
      <RouterLink to="/knowledge" className="underline">knowledge</RouterLink> and past meetings
    </ProSwitch>
  );
}

/** Follow-through checks: each new meeting is checked against the open
 * commitments from earlier ones. Off unless turned on. */
function FollowThroughCard() {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Follow-through</CardTitle>
      </CardHeader>
      <CardContent>
        <ProSwitch
          label="Check follow-through after each meeting"
          setting={useProSetting("commitment_checks", "commitments")}
        >
          Mark open commitments done or slipped from what was said, using your summary model
        </ProSwitch>
      </CardContent>
    </Card>
  );
}

/** Pre-meeting brief: a one-screen brief a few minutes before each calendar
 * meeting. Off by default; needs calendar access. */
function PreMeetingBriefSetting() {
  // Choices match the backend's brief::LEAD_CHOICES.
  const [lead, setLead] = useSetting("pre_meeting_brief_lead_minutes", "5");
  const [calendar, setCalendar] = useState<string | null>(null);
  const brief = useProSetting("pre_meeting_brief", "brief");

  useEffect(() => {
    invoke<{ calendar: string }>("check_permissions")
      .then((p) => setCalendar(p.calendar))
      .catch(() => {});
  }, []);
  const calendarMissing = calendar !== null && calendar !== "granted";

  return (
    <div className="space-y-2">
      <ProSwitch
        label="Pre-meeting brief"
        setting={brief}
        extra={
          <Select
            size="sm"
            containerClassName="w-32"
            value={lead}
            onChange={(e) => setLead(e.target.value)}
            aria-label="How long before the meeting"
          >
            {["2", "5", "10"].map((m) => (
              <option key={m} value={m}>
                {m} min before
              </option>
            ))}
          </Select>
        }
      >
        Who's coming, open items and last decisions, shortly before each calendar meeting
      </ProSwitch>
      {calendarMissing && (
        <p className="text-xs text-muted-foreground">
          Needs calendar access to know when your meetings are.{" "}
          {calendar === "denied" ? (
            "Turn it on in System Settings → Privacy & Security → Calendars."
          ) : (
            <button
              type="button"
              className="underline"
              onClick={() =>
                invoke("request_calendar_permission")
                  .then(() => invoke<{ calendar: string }>("check_permissions"))
                  .then((p) => setCalendar(p.calendar))
                  .catch(() => {})
              }
            >
              Allow calendar access
            </button>
          )}
        </p>
      )}
    </div>
  );
}

/** Meeting Coach: a private card on how you showed up in each call. */
function MeetingCoachSetting() {
  return (
    <ProSwitch label="Meeting Coach" setting={useProSetting(COACH_SETTING, "coach")}>
      A private card after each call on talk share, interruptions and pace
    </ProSwitch>
  );
}

/** A menu bar icon with the recording's controls, optionally instead of the Dock icon. */
function MenuBarSetting() {
  const [enabled, setEnabled] = useBooleanSetting("menu_bar", false);
  const [hideDock, setHideDock] = useBooleanSetting("menu_bar_hide_dock", false);
  return (
    <>
      <SettingRow
        label="Show in menu bar"
        description="Recording controls, quick notes and your next meeting"
        control={<Switch checked={enabled} onCheckedChange={setEnabled} aria-label="Show in menu bar" />}
      />
      {enabled && (
        <SettingRow
          nested
          label="Hide Dock icon"
          control={<Switch checked={hideDock} onCheckedChange={setHideDock} aria-label="Hide Dock icon" />}
        />
      )}
    </>
  );
}

/** Privacy: the consent reminder, its message, local-only mode, and crash reports. */
function PrivacyCard() {
  const [reminder, setReminder] = useBooleanSetting("consent_reminder", true);
  const [localOnly, setLocalOnly] = useBooleanSetting("local_only", false);
  const [crashReports, setCrashReports] = useBooleanSetting("crash_reports", false);
  const [message, setMessage] = useState("");
  const [defaultMessage, setDefaultMessage] = useState("");
  useEffect(() => {
    invoke<string | null>("get_app_setting", { key: "consent_message" })
      .then((v) => setMessage(v ?? ""))
      .catch(() => {});
    invoke<{ default_message: string }>("get_consent_reminder")
      .then((r) => setDefaultMessage(r.default_message))
      .catch(() => {});
  }, []);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Privacy</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <SettingRow
          label="Consent reminder"
          description="When a recording starts, with a message to paste into the call's chat"
          control={<Switch checked={reminder} onCheckedChange={setReminder} aria-label="Consent reminder" />}
        />
        {reminder && (
          <Textarea
            value={message}
            maxLength={600}
            placeholder={defaultMessage}
            onChange={(e) => setMessage(e.target.value)}
            onBlur={() =>
              invoke("set_app_setting", { key: "consent_message", value: message }).catch(() => {})
            }
            className="text-sm"
            rows={2}
            aria-label="Consent message"
          />
        )}
        <SettingRow
          label="Local-only mode"
          description="Only local models and transcription. Workflows send nothing out"
          control={<Switch checked={localOnly} onCheckedChange={setLocalOnly} aria-label="Local-only mode" />}
        />
        <KeyProtection />
        <SettingRow
          label="Send crash reports"
          description={localOnly ? "Off while Local-only mode is on" : "Errors only. Never recordings, transcripts, notes or names"}
          control={
            <Switch
              checked={crashReports && !localOnly}
              disabled={localOnly}
              onCheckedChange={setCrashReports}
              aria-label="Send crash reports"
            />
          }
        />
        <ExportAllMeetings />
      </CardContent>
    </Card>
  );
}

/** Seals saved API keys and connections with a key kept in the macOS Keychain. */
function KeyProtection() {
  const [on, setOn] = useState(false);
  useEffect(() => {
    invoke<boolean>("get_key_protection").then(setOn).catch(() => {});
  }, []);
  const change = async (next: boolean) => {
    setOn(next);
    try {
      await invoke("set_key_protection", { on: next });
    } catch (e) {
      setOn(!next);
      toast(String(e));
    }
  };
  return (
    <SettingRow
      label="Protect keys with Keychain"
      description="API keys and connections are sealed, so a copy of Nootle's data can't use them"
      control={<Switch checked={on} onCheckedChange={change} aria-label="Protect keys with Keychain" />}
    />
  );
}

/** Your notes as plain files: every meeting as Markdown in a folder. */
function ExportAllMeetings() {
  const [result, setResult] = useState<string | null>(null);
  return (
    <SettingRow
      label="Export all meetings"
      description={result ?? "Every meeting as a Markdown file"}
      control={
        <>
          <Button
            variant="outline"
            size="sm"
            onClick={async () => {
              const dir = await open({ directory: true, multiple: false });
              if (typeof dir !== "string") return;
              try {
                const count = await invoke<number>("export_all_meetings", { dir });
                setResult(`Exported ${plural(count, "meeting")} to ${dir}`);
              } catch (err) {
                setResult(String(err));
              }
            }}
          >
            Export…
          </Button>
        </>
      }
    />
  );
}

/** A ready-to-use start link with this install's secret token, so a web
 * page can't start a recording just by opening a nootle:// link. */
function UrlControlLink() {
  const [token, setToken] = useState<string | null>(null);
  useEffect(() => {
    invoke<string>("get_remote_control_token").then(setToken).catch(() => {});
  }, []);
  if (!token) return null;
  const link = `nootle://record/start?token=${token}`;
  return (
    <div className="space-y-1.5 rounded-md bg-muted/50 p-3">
      <p className="text-xs text-muted-foreground">
        Links must include this Mac's token. <code>nootle-cli record</code> adds it for you; for
        your own scripts, copy a link and swap <code>start</code> for <code>stop</code>,{" "}
        <code>toggle</code>, or <code>status</code>.
      </p>
      <div className="flex items-center gap-2">
        <code className="min-w-0 flex-1 truncate text-xs">{link}</code>
        <CopyButton text={link} variant="button" label="Copy link" />
      </div>
    </div>
  );
}

export function SettingsPage() {
  const { storedProviders, storeKey, deleteKey } = useApiKeys();
  const { providers: llmProviders } = useLLM();
  const { theme, toggleTheme } = useTheme();
  const [layoutStyle] = useLayoutStyle();
  const version = useAppVersion();
  const [searchParams, setSearchParams] = useSearchParams();
  const [detectionEnabled, setDetectionEnabled] = useState(true);
  const [remoteControlEnabled, setRemoteControlEnabled] = useState(false);
  const [snapshotsEnabled, setSnapshotsEnabled] = useState(false);

  useEffect(() => {
    invoke<string | null>("get_app_setting", { key: "detection_enabled" })
      .then((val) => setDetectionEnabled(val !== "false"))
      .catch(() => {});
    invoke<string | null>("get_app_setting", { key: "remote_control_enabled" })
      .then((val) => setRemoteControlEnabled(val === "true"))
      .catch(() => {});
    invoke<string | null>("get_app_setting", { key: SNAPSHOTS_SETTING })
      .then((val) => setSnapshotsEnabled(val === "true"))
      .catch(() => {});
  }, []);

  const toggleDetection = async (enabled: boolean) => {
    setDetectionEnabled(enabled);
    await invoke("set_app_setting", {
      key: "detection_enabled",
      value: String(enabled),
    });
  };

  const toggleSnapshots = async (enabled: boolean) => {
    setSnapshotsEnabled(enabled);
    await invoke("set_app_setting", {
      key: SNAPSHOTS_SETTING,
      value: String(enabled),
    });
  };

  const toggleRemoteControl = async (enabled: boolean) => {
    setRemoteControlEnabled(enabled);
    await invoke("set_app_setting", {
      key: "remote_control_enabled",
      value: String(enabled),
    });
  };

  const allProviders = Array.from(
    new Set([...PROVIDERS, ...llmProviders]),
  ).filter((p) => !PROVIDERS_WITH_OWN_CARD.has(p));

  return (
    <div className="flex flex-1 flex-col overflow-hidden">
      <Tabs
        value={searchParams.get("tab") ?? "general"}
        onValueChange={(tab) => setSearchParams({ tab }, { replace: true })}
        className="flex flex-1 flex-col gap-0 overflow-hidden"
      >
        <PageHeader
          title="Settings"
          tabs={
            <TabsList>
              <TabsTrigger value="general">General</TabsTrigger>
              <TabsTrigger value="plan">Plan</TabsTrigger>
              <TabsTrigger value="api-keys">API keys</TabsTrigger>
              <TabsTrigger value="integrations">Integrations</TabsTrigger>
              <TabsTrigger value="models">Models</TabsTrigger>
              <TabsTrigger value="dictionary">Dictionary</TabsTrigger>
              <TabsTrigger value="insight-types">Insight types</TabsTrigger>
              <TabsTrigger value="about">About</TabsTrigger>
            </TabsList>
          }
        />

        <TabsContent value="general" className="mt-0 flex-1 overflow-auto">
          <div className="flex flex-col gap-8 p-6 max-w-3xl">
            <Card>
              <CardHeader>
                <CardTitle>Appearance</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <SettingRow
                  label="Theme"
                  control={
                    <Button variant="outline" size="sm" onClick={toggleTheme}>
                      {theme === "light" ? <><Moon /> Dark</> : <><Sun /> Light</>}
                    </Button>
                  }
                />
                <LayoutStyleSetting />
                {layoutStyle === "classic" && <BackgroundThemePicker />}
                <AccentColorPicker />
                <BooleanSettingRow setting={DAILY_DIGEST_SETTING} defaultValue label="Daily digest" />
                <MenuBarSetting />
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>Recording</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <SettingRow
                  label="Auto-detect meetings"
                  description="Notify me when a meeting app turns on the microphone"
                  control={
                    <Switch
                      checked={detectionEnabled}
                      onCheckedChange={toggleDetection}
                      aria-label="Auto-detect meetings"
                    />
                  }
                />
                <BooleanSettingRow
                  setting={AUTO_STOP_SETTING}
                  defaultValue
                  label="Stop when the meeting ends"
                  description="When the call or calendar event ends, or after 10 silent minutes"
                />
                <SettingRow
                  label="Snapshots"
                  description="Capture shared slides and screens into your notes. Read on this Mac"
                  control={
                    <Switch
                      checked={snapshotsEnabled}
                      onCheckedChange={toggleSnapshots}
                      aria-label="Snapshots"
                    />
                  }
                />
                <BooleanSettingRow
                  setting={NOTE_SUGGESTIONS_SETTING}
                  defaultValue
                  label="Note suggestions"
                  description="Suggest how each line goes on from what was said. Tab accepts"
                />
                <LiveAssistSetting />
                <PreMeetingBriefSetting />
                <MeetingCoachSetting />
                <SettingRow
                  label="Allow URL control"
                  description="Start and stop recordings from nootle:// links"
                  control={
                    <Switch
                      checked={remoteControlEnabled}
                      onCheckedChange={toggleRemoteControl}
                      aria-label="Allow URL control"
                    />
                  }
                />
                {remoteControlEnabled && <UrlControlLink />}
                <BooleanSettingRow
                  setting="call_names_enabled"
                  defaultValue
                  label="Names from the call"
                  description="Name speakers from the call's video tiles. Needs Screen Recording"
                />
                <RememberedVoices />
              </CardContent>
            </Card>
            <PrivacyCard />
            <PermissionsCard />
          </div>
        </TabsContent>

        <TabsContent value="plan" className="mt-0 flex-1 overflow-auto">
          <div className="flex flex-col gap-8 p-6 max-w-3xl">
            <PlanSettings />
          </div>
        </TabsContent>

        <TabsContent value="api-keys" className="mt-0 flex-1 overflow-auto">
          <div className="flex flex-col gap-8 p-6 max-w-3xl">
            <Card>
              <CardHeader>
                <CardTitle>API keys</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="divide-y">
                  {allProviders.map((provider) => (
                    <ApiKeyRow
                      key={provider}
                      provider={provider}
                      isStored={storedProviders.includes(provider)}
                      onSave={(key) => storeKey(provider, key)}
                      onDelete={() => deleteKey(provider)}
                    />
                  ))}
                </div>
              </CardContent>
            </Card>
            <CustomEndpointCard kind="chat" />
            <Card>
              <CardHeader>
                <CardTitle>Auto-detected providers</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="divide-y">
                  {AUTO_DETECTED_PROVIDERS.map((provider) => (
                    <AutoDetectedProviderRow
                      key={provider}
                      provider={provider}
                      detected={llmProviders.includes(provider)}
                    />
                  ))}
                </div>
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        <TabsContent value="integrations" className="mt-0 flex-1 overflow-auto">
          <div className="flex flex-col gap-8 p-6 max-w-3xl">
            <IntegrationsManager />
            <AiConnectorCard />
            <ContinueInSettings />
          </div>
        </TabsContent>

        <TabsContent value="models" className="mt-0 flex-1 overflow-auto">
          <div className="flex flex-col gap-8 p-6 max-w-3xl">
            <DefaultModelCard />
            <ModelManagementCard />
          </div>
        </TabsContent>


        <TabsContent value="dictionary" className="mt-0 flex-1 overflow-auto">
          <div className="flex flex-col gap-8 p-6 max-w-3xl">
            <DictionaryManager />
          </div>
        </TabsContent>

        <TabsContent value="insight-types" className="mt-0 flex-1 overflow-auto">
          <div className="flex flex-col gap-8 p-6 max-w-3xl">
            <FollowThroughCard />
            <InsightTypesManager />
          </div>
        </TabsContent>

        <TabsContent value="about" className="mt-0 flex-1 overflow-auto">
          <div className="flex flex-col gap-8 p-6 max-w-3xl">
            <Card>
              <CardHeader>
                <CardTitle>About</CardTitle>
                <CardDescription>
                  Nootle v{version}
                </CardDescription>
                <CardAction>
                  <CheckForUpdatesButton />
                </CardAction>
              </CardHeader>
              <CardContent className="space-y-6">
                <BooleanSettingRow setting={AUTO_UPDATE_SETTING} defaultValue label="Install updates automatically" />
                <McpSetup />
              </CardContent>
            </Card>
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}

function CheckForUpdatesButton() {
  const { status } = useUpdater();
  const busy = status === "checking" || status === "downloading";
  return (
    <Button variant="outline" size="sm" disabled={busy} onClick={() => checkForUpdates(true)}>
      {busy ? <Loader2 className="animate-spin" /> : <RefreshCw />}
      {status === "downloading" ? "Installing…" : "Check for updates"}
    </Button>
  );
}

function PermissionsCard() {
  const [permissions, setPermissions] = useState<{
    microphone: string;
    screen_recording: boolean;
    calendar: string;
  } | null>(null);
  const [requesting, setRequesting] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const status = await invoke<{
        microphone: string;
        screen_recording: boolean;
        calendar: string;
      }>("check_permissions");
      setPermissions(status);
    } catch {}
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const handleRequest = useCallback(async (type: "microphone" | "screen_recording" | "calendar") => {
    setRequesting(type);
    try {
      if (type === "microphone") {
        await invoke("request_microphone_permission");
      } else if (type === "screen_recording") {
        await invoke("request_screen_recording_permission");
      } else {
        await invoke("request_calendar_permission");
      }
      await refresh();
    } finally {
      setRequesting(null);
    }
  }, [refresh]);

  const statusBadge = (granted: boolean) => (
    <Badge variant={granted ? "success" : "secondary"} size="sm">
      {granted ? "Granted" : "Not granted"}
    </Badge>
  );

  const rows: { label: string; key: "microphone" | "screen_recording" | "calendar"; granted: boolean; description: string }[] = permissions ? [
    { label: "Microphone", key: "microphone", granted: permissions.microphone === "granted", description: "Required for recording audio" },
    { label: "Screen recording", key: "screen_recording", granted: permissions.screen_recording, description: "Required for system audio capture, snapshots, and names from the call" },
    { label: "Calendar", key: "calendar", granted: permissions.calendar === "granted", description: "Optional. Detect meetings from your calendar" },
  ] : [];

  return (
    <Card>
      <CardHeader>
        <CardTitle>Permissions</CardTitle>
      </CardHeader>
      <CardContent>
        {!permissions ? (
          <LoadingState message={LOADING_COPY.permissions} layout="inline" />
        ) : (
          <div className="divide-y">
            {rows.map((row) => (
              <div key={row.key} className="flex items-center gap-3 py-3">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-medium">{row.label}</span>
                    {statusBadge(row.granted)}
                  </div>
                  <p className="text-xs text-muted-foreground mt-0.5">{row.description}</p>
                </div>
                {!row.granted && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => handleRequest(row.key)}
                    disabled={requesting !== null}
                  >
                    {requesting === row.key ? "Requesting…" : "Grant"}
                  </Button>
                )}
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function ModelManagementCard() {
  const {
    registry,
    diskStatus,
    progress,
    refresh,
    downloadModel,
    cancelDownload,
    deleteModel,
    chooseVariant,
  } = useModelDownload();

  const [selectedVariants, setSelectedVariants] = useState<
    Record<string, string>
  >({});
  const [pendingDelete, setPendingDelete] = useState<{
    modelId: string;
    variantId: string;
    name: string;
    size: number;
  } | null>(null);

  const isDownloading =
    progress !== null &&
    typeof progress.state === "string" &&
    (progress.state === "downloading" || progress.state === "verifying");

  const getSelectedVariant = (model: ModelOnDiskStatus): string => {
    const choice = selectedVariants[model.model_id];
    if (choice && model.downloadable.includes(choice)) return choice;
    return model.downloadable.includes("int8") ? "int8" : model.downloadable[0];
  };

  const handleChoose = async (modelId: string, variantId: string, name: string) => {
    try {
      await chooseVariant(modelId, variantId);
      toast(`${name} will transcribe your next recording`);
    } catch (e) {
      toast(`Couldn't switch to ${name}: ${e}`);
    }
  };

  const handleDelete = async () => {
    if (!pendingDelete) return;
    try {
      await deleteModel(pendingDelete.modelId, pendingDelete.variantId);
      toast(`Deleted ${pendingDelete.name}, freeing ${formatBytes(pendingDelete.size)}`);
    } catch (e) {
      toast(`Couldn't delete ${pendingDelete.name}: ${e}`);
    }
  };

  return (
    <>
    <Card>
      <CardHeader>
        <CardTitle>Local models</CardTitle>
      </CardHeader>
      <CardContent>
        <div className="divide-y">
          {diskStatus.map((model) => {
            const regModel = registry.find((r) => r.id === model.model_id);
            const variantName = (id: string) =>
              regModel?.variants.find((v) => v.id === id)?.name ?? id;
            const downloadable =
              regModel?.variants.filter((v) => model.downloadable.includes(v.id)) ?? [];
            const isThisModelDownloading =
              isDownloading && progress?.model_id === model.model_id;
            const errorMessage =
              progress?.model_id === model.model_id &&
              typeof progress.state !== "string" &&
              "error" in progress.state
                ? progress.state.error.message
                : null;

            return (
              <div key={model.model_id} className="py-4 first:pt-0 last:pb-0">
                <div className="flex flex-wrap items-center gap-2 mb-1">
                  <span className="min-w-0 text-sm font-medium">{model.name}</span>
                  <Badge variant={model.downloaded ? "success" : "secondary"} size="sm">
                    {model.downloaded ? "Downloaded" : "Not downloaded"}
                  </Badge>
                  {model.size_on_disk > 0 && (
                    <span className="ml-auto whitespace-nowrap text-xs text-muted-foreground">
                      {formatBytes(model.size_on_disk)} on disk
                    </span>
                  )}
                </div>
                <p className="text-xs text-muted-foreground">{model.description}</p>

                {model.installed.length > 0 && (
                  <div className="mt-2 flex flex-col gap-1">
                    {model.installed.map((installed) => {
                      const name = variantName(installed.variant_id);
                      return (
                        <div
                          key={installed.variant_id}
                          className="flex items-center gap-2 rounded-md bg-muted/50 px-2 py-1"
                        >
                          <span className="text-xs">{name}</span>
                          {model.installed.length > 1 &&
                            (installed.variant_id === model.variant_id ? (
                              <Badge variant="secondary" size="sm">
                                In use
                              </Badge>
                            ) : (
                              <Button
                                variant="outline"
                                size="xs"
                                disabled={isDownloading}
                                onClick={() => handleChoose(model.model_id, installed.variant_id, name)}
                              >
                                Use
                              </Button>
                            ))}
                          <span className="ml-auto text-xs text-muted-foreground">
                            {formatBytes(installed.size_on_disk)}
                          </span>
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            className="text-muted-foreground hover:text-destructive"
                            aria-label={`Delete ${name}`}
                            disabled={isDownloading}
                            onClick={() =>
                              setPendingDelete({
                                modelId: model.model_id,
                                variantId: installed.variant_id,
                                name,
                                size: installed.size_on_disk,
                              })
                            }
                          >
                            <Trash2 className="size-3.5" />
                          </Button>
                        </div>
                      );
                    })}
                  </div>
                )}

                {downloadable.length > 0 && !isThisModelDownloading && (
                  <div className="mt-2 flex items-center gap-3">
                    {downloadable.length > 1 && (
                      <div className="flex-1 min-w-0">
                        <VariantPicker
                          name={`settings-variant-${model.model_id}`}
                          variants={downloadable}
                          selected={getSelectedVariant(model)}
                          onSelect={(variantId) =>
                            setSelectedVariants((prev) => ({
                              ...prev,
                              [model.model_id]: variantId,
                            }))
                          }
                        />
                      </div>
                    )}
                    <Button
                      variant="outline"
                      size="sm"
                      className="ml-auto shrink-0"
                      onClick={() => downloadModel(model.model_id, getSelectedVariant(model))}
                      disabled={isDownloading}
                    >
                      {model.downloaded ? "Download another" : "Download"}
                    </Button>
                  </div>
                )}

                {isThisModelDownloading && progress && (
                  <div className="mt-2 flex items-center gap-3">
                    <div className="flex-1">
                      <DownloadProgressBar progress={progress} />
                    </div>
                    <Button variant="outline" size="sm" onClick={cancelDownload}>
                      Cancel
                    </Button>
                  </div>
                )}

                {errorMessage && (
                  <p className="mt-2 text-xs text-destructive">
                    Download failed: {errorMessage}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      </CardContent>
    </Card>
    <CustomEndpointCard kind="transcription" />
    <StorageCard refreshKey={diskStatus} onCleaned={refresh} />
    <ConfirmDialog
      open={pendingDelete !== null}
      onOpenChange={(open) => !open && setPendingDelete(null)}
      title={`Delete ${pendingDelete?.name ?? "model"}?`}
      description={`This frees ${formatBytes(pendingDelete?.size ?? 0)}. You can download it again any time.`}
      onConfirm={handleDelete}
    />
    </>
  );
}

/** How much space Nootle uses, and a button to free what it no longer needs. */
function StorageCard({ refreshKey, onCleaned }: { refreshKey: unknown; onCleaned: () => void }) {
  const [usage, setUsage] = useState<StorageUsage | null>(null);
  const [cleaning, setCleaning] = useState(false);

  const load = useCallback(() => {
    invoke<StorageUsage>("get_storage_usage")
      .then(setUsage)
      .catch((e) => console.error("Failed to load storage usage:", e));
  }, []);

  useEffect(load, [load, refreshKey]);

  const handleCleanUp = async () => {
    setCleaning(true);
    try {
      const freed = await invoke<number>("clean_up_storage");
      toast(`Freed ${formatBytes(freed)}`);
      // Refreshing the models refreshes this card too.
      onCleaned();
    } catch (e) {
      toast(`Couldn't clean up: ${e}`);
    } finally {
      setCleaning(false);
    }
  };

  if (!usage) return null;

  const reclaimable = [
    { label: "Unfinished downloads and old models", bytes: usage.model_leftover_bytes },
    { label: "Audio and snapshots from deleted meetings", bytes: usage.orphaned_recording_bytes },
    { label: "Old logs", bytes: usage.old_log_bytes },
  ].filter((row) => row.bytes > 0);
  const reclaimableTotal = reclaimable.reduce((sum, row) => sum + row.bytes, 0);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Storage</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-sm [&>dd]:text-right">
          <dt className="text-muted-foreground">Models</dt>
          <dd>{formatBytes(usage.models_bytes)}</dd>
          <dt className="text-muted-foreground">Meeting audio and snapshots</dt>
          <dd>{formatBytes(usage.recordings_bytes)}</dd>
          <dt className="text-muted-foreground">Logs</dt>
          <dd>{formatBytes(usage.logs_bytes)}</dd>
        </dl>
        <div className="flex items-center gap-4 border-t pt-4">
          <div className="flex-1 min-w-0">
            <p className="text-sm font-medium">
              {reclaimableTotal > 0
                ? `${formatBytes(reclaimableTotal)} can be freed`
                : "Nothing to clean up"}
            </p>
            {reclaimable.map((row) => (
              <p key={row.label} className="text-xs text-muted-foreground">
                {row.label}: {formatBytes(row.bytes)}
              </p>
            ))}
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={handleCleanUp}
            disabled={cleaning || reclaimableTotal === 0}
          >
            {cleaning ? "Cleaning up…" : "Clean up"}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

/** The provider and model chat, summaries and every automatic step use; the Classic sidebar's picker sets the same. */
function DefaultModelCard() {
  const { providers, filteredModels, selectedProvider, selectedModel, changeProvider, setSelectedModel } = useGlobalLLMSelection();
  const row = "flex flex-wrap items-center justify-between gap-x-4 gap-y-2";
  return (
    <Card>
      <CardHeader>
        <CardTitle>AI model</CardTitle>
        <CardDescription>Used for chat, summaries and everything Nootle writes for you.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {providers.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No AI provider yet. Add an API key or run a local model to choose one.
          </p>
        ) : (
          <>
            <div className={row}>
              <span className="text-sm font-medium">Provider</span>
              <Select
                size="sm"
                containerClassName="w-64 max-w-full"
                value={selectedProvider}
                onChange={(e) => changeProvider(e.target.value)}
                aria-label="LLM provider"
              >
                {providers.map((p) => (
                  <option key={p} value={p}>{p}</option>
                ))}
              </Select>
            </div>
            <div className={row}>
              <span className="text-sm font-medium">Model</span>
              <Select
                size="sm"
                containerClassName="w-64 max-w-full"
                value={selectedModel}
                onChange={(e) => setSelectedModel(e.target.value)}
                aria-label="LLM model"
              >
                {filteredModels.length === 0 && <option value="">No models</option>}
                {filteredModels.map((m) => (
                  <option key={m.id} value={m.id}>{m.name}</option>
                ))}
              </Select>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}

const LAYOUT_OPTIONS: { value: LayoutStyle; label: string }[] = [
  { value: "notes", label: "Notes" },
  { value: "classic", label: "Classic" },
];

function LayoutStyleSetting() {
  const [style, setStyle] = useLayoutStyle();
  return (
    <SettingRow
      label="Layout"
      description="Notes shows your meetings beside the open one. Classic has the sidebar and pages"
      control={
        <div role="radiogroup" aria-label="Layout" className="inline-flex rounded-md bg-muted p-0.5">
          {LAYOUT_OPTIONS.map((option) => (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={style === option.value}
              onClick={() => setStyle(option.value)}
              className={cn(
                "rounded-[5px] px-3 py-1 text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none",
                style === option.value
                  ? "bg-background text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {option.label}
            </button>
          ))}
        </div>
      }
    />
  );
}
