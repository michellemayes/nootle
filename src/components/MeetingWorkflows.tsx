import { useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "@/components/Toaster";
import { AlertTriangle, Check, Play, RotateCw, Settings2, Zap } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  DropdownMenuItem,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from "@/components/ui/dropdown-menu";
import { CopyButton } from "@/components/CopyButton";
import { EmptyState } from "@/components/EmptyState";
import { ProGate, ProLockedMenuItem } from "@/components/ProGate";
import { SectionHeading } from "@/components/SectionHeading";
import { useGlobalLLMSelection } from "@/contexts/LLMSelectionContext";
import { usePlan } from "@/hooks/usePlan";
import type { useWorkflows } from "@/hooks/useWorkflows";
import { openMailDraft, parseEmailDraft } from "@/lib/emailDraft";
import { relativeWhen } from "@/lib/momentum";
import { cn, statusLabel, statusVariant } from "@/lib/utils";
import type { Workflow, WorkflowRun } from "@/types";

const MANAGE_ROUTE = "/templates?tab=post-meeting";

function parseResult(json: string | null): { message: string | null; output: string | null } {
  if (!json) return { message: null, output: null };
  try {
    const parsed = JSON.parse(json) as { message?: string; output?: string };
    return { message: parsed.message ?? null, output: parsed.output ?? null };
  } catch {
    return { message: null, output: null };
  }
}

/**
 * Starts workflows on this meeting and tracks which are running. It lives in
 * the page rather than the menu or tab, which unmount when closed.
 */
export function useWorkflowLauncher({
  meetingId,
  workflows,
  runs,
  runWorkflow,
  refreshRuns,
  onViewRuns,
}: {
  meetingId: string;
  workflows: Workflow[];
  runs: WorkflowRun[];
  runWorkflow: ReturnType<typeof useWorkflows>["runWorkflow"];
  refreshRuns: () => Promise<void>;
  onViewRuns: () => void;
}) {
  const { selectedProvider, selectedModel } = useGlobalLLMSelection();
  // The backend only records a run once any summary it needs is generated,
  // so the run list alone can't show one that just started.
  const [startingIds, setStartingIds] = useState<Set<string>>(() => new Set());

  const items = workflows
    .filter((w) => w.is_enabled)
    .map((w) => {
      const lastRun = runs.find((r) => r.workflow_id === w.id);
      const isRunning =
        startingIds.has(w.id) || lastRun?.status === "running" || lastRun?.status === "pending";
      return { workflow: w, lastRun, status: lastRun?.status, isRunning };
    });

  const run = async (workflow: Workflow) => {
    setStartingIds((prev) => new Set(prev).add(workflow.id));
    toast(`Running "${workflow.name}"…`);
    let error: string | null = null;
    try {
      const result = await runWorkflow(meetingId, workflow.id, {
        provider: selectedProvider ?? undefined,
        model: selectedModel ?? undefined,
      });
      if (result.status === "failed") error = result.error ?? "";
    } catch (err) {
      error = String(err);
    }
    toast(
      error === null
        ? `"${workflow.name}" finished`
        : `"${workflow.name}" failed${error ? `: ${error}` : ""}`,
      { action: { label: "View", onClick: onViewRuns } },
    );
    setStartingIds((prev) => {
      const next = new Set(prev);
      next.delete(workflow.id);
      return next;
    });
    await refreshRuns();
  };

  return { items, anyRunning: items.some((i) => i.isRunning), run };
}

type Launcher = ReturnType<typeof useWorkflowLauncher>;
type LauncherItem = Launcher["items"][number];

function WorkflowGlyph({ item, className }: { item: LauncherItem; className?: string }) {
  const { workflow: w, status, isRunning } = item;
  return (
    <span className={cn("flex size-5 shrink-0 items-center justify-center text-base leading-none", className)}>
      {isRunning ? (
        <RotateCw className="size-4 animate-spin text-muted-foreground" />
      ) : status === "completed" ? (
        <Check className="size-4 text-success-foreground" />
      ) : status === "failed" ? (
        <AlertTriangle className="size-4 text-destructive" />
      ) : w.icon ? (
        <span>{w.icon}</span>
      ) : (
        <Zap className="size-4 text-muted-foreground" />
      )}
    </span>
  );
}

export function WorkflowsSubmenu({ launcher }: { launcher: Launcher }) {
  const { pro } = usePlan();
  if (launcher.items.length === 0) return null;
  if (!pro) return <ProLockedMenuItem feature="workflows" icon={Zap} />;
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger>
        {launcher.anyRunning ? <RotateCw className="animate-spin" /> : <Zap />}
        Run workflow
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent className="w-72">
        {launcher.items.map((item) => (
          <DropdownMenuItem
            key={item.workflow.id}
            disabled={item.isRunning}
            onClick={() => launcher.run(item.workflow)}
            title={item.workflow.description || item.workflow.name}
            className="items-start"
          >
            <WorkflowGlyph item={item} />
            <span className="min-w-0 flex-1">
              <span className="block font-medium leading-tight">{item.workflow.name}</span>
              {item.workflow.description && (
                <span className="mt-0.5 line-clamp-2 block text-xs text-muted-foreground">
                  {item.workflow.description}
                </span>
              )}
            </span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  );
}

function ManageButton() {
  return (
    <Button asChild variant="ghost" size="icon-sm" title="Manage workflows" aria-label="Manage workflows">
      <Link to={MANAGE_ROUTE}>
        <Settings2 />
      </Link>
    </Button>
  );
}

function WorkflowShortcuts({ launcher }: { launcher: Launcher }) {
  return (
    <div className="divide-y rounded-lg border bg-card">
      {launcher.items.map((item) => (
        <div key={item.workflow.id} className="flex items-center gap-3 px-3 py-2">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-muted text-base">
            {item.workflow.icon ?? <Zap className="size-4 text-muted-foreground" />}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-medium">{item.workflow.name}</span>
            {(item.isRunning || item.lastRun) && (
              <span
                className={cn(
                  "block truncate text-xs",
                  !item.isRunning && item.status === "failed" ? "text-destructive" : "text-muted-foreground",
                )}
              >
                {item.isRunning || !item.lastRun
                  ? "Running…"
                  : `${item.status === "failed" ? "Failed" : "Ran"} ${relativeWhen(item.lastRun.started_at).toLowerCase()}`}
              </span>
            )}
          </span>
          <Button
            variant="outline"
            size="sm"
            disabled={item.isRunning}
            onClick={() => launcher.run(item.workflow)}
            aria-label={`Run ${item.workflow.name}`}
          >
            {item.isRunning ? <RotateCw className="animate-spin" /> : <Play />}
            Run
          </Button>
        </div>
      ))}
    </div>
  );
}

function RunCard({ run, icon, signature }: { run: WorkflowRun; icon: string | null; signature: string }) {
  const { message, output } = parseResult(run.result_json);
  const emailDraft = parseEmailDraft(output);
  return (
    <div className="space-y-1.5 rounded-lg border px-3 py-2.5">
      <div className="flex items-center gap-2">
        <span className="flex size-5 shrink-0 items-center justify-center text-sm leading-none">
          {icon ?? <Zap className="size-3.5 text-muted-foreground" />}
        </span>
        <span className="min-w-0 flex-1 truncate text-sm font-medium">{run.workflow_name ?? "Workflow"}</span>
        <time
          className="shrink-0 text-xs text-muted-foreground"
          dateTime={run.started_at}
          title={new Date(run.started_at).toLocaleString()}
        >
          {relativeWhen(run.started_at)}
        </time>
        <Badge variant={statusVariant(run.status)} size="sm">
          {statusLabel(run.status)}
        </Badge>
      </div>
      {run.error && <p className="pl-7 text-xs text-destructive">{run.error}</p>}
      {run.status === "completed" && message && <p className="pl-7 text-xs text-muted-foreground">{message}</p>}
      {run.status === "completed" && output && (
        <div className="space-y-2 pl-7">
          <div className="flex flex-wrap gap-2">
            {emailDraft && (
              <Button
                size="sm"
                variant="outline"
                className="h-7 text-xs"
                onClick={() => openMailDraft(emailDraft.subject, emailDraft.body, signature)}
              >
                Open in Mail
              </Button>
            )}
            <CopyButton variant="button" text={output} label="Copy output" />
          </div>
          <pre className="max-h-64 overflow-y-auto whitespace-pre-wrap break-words rounded-md border bg-muted/40 p-3 text-xs">
            {output}
          </pre>
        </div>
      )}
    </div>
  );
}

/** The meeting's Workflows tab: one-click shortcuts, then this meeting's runs. */
export function WorkflowsTab({
  launcher,
  workflows,
  runs,
  signature,
}: {
  launcher: Launcher;
  workflows: Workflow[];
  runs: WorkflowRun[];
  signature: string;
}) {
  const iconOf = (id: string) => workflows.find((w) => w.id === id)?.icon ?? null;
  const hasShortcuts = launcher.items.length > 0;

  if (!hasShortcuts && runs.length === 0) {
    return (
      <EmptyState
        size="panel"
        icon={Zap}
        title="No workflows yet"
        action={
          <Button asChild variant="outline" size="sm">
            <Link to={MANAGE_ROUTE}>Set up workflows</Link>
          </Button>
        }
      />
    );
  }

  return (
    <ScrollArea className="flex-1">
      <div className="space-y-6 p-5">
        {hasShortcuts && (
          <section className="space-y-2">
            <div className="flex items-center justify-between">
              <SectionHeading variant="eyebrow">Run</SectionHeading>
              <ManageButton />
            </div>
            <ProGate feature="workflows" compact>
              <WorkflowShortcuts launcher={launcher} />
            </ProGate>
          </section>
        )}
        {runs.length > 0 && (
          <section className="space-y-2">
            <SectionHeading variant="eyebrow">History</SectionHeading>
            {runs.map((run) => (
              <RunCard key={run.id} run={run} icon={iconOf(run.workflow_id)} signature={signature} />
            ))}
          </section>
        )}
      </div>
    </ScrollArea>
  );
}
