import { useState } from "react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { Check, Pencil, Plus, X } from "lucide-react";
import { cn, labelTextColor } from "@/lib/utils";
import { checkboxClassName } from "@/components/ui/checkbox";
import type { Label } from "@/types";

// Hex, because the backend only accepts #rrggbb label colors.
const LABEL_COLORS = [
  "#00cf99",
  "#a36df0",
  "#e96cad",
  "#337aef",
  "#f47600",
  "#d0ab00",
  "#00af58",
  "#88909c",
];

function ColorSwatches({ value, onChange }: { value: string; onChange: (color: string) => void }) {
  return (
    <div className="flex gap-1.5 flex-wrap">
      {LABEL_COLORS.map((color) => (
        <button
          key={color}
          type="button"
          aria-label={`Color ${color}`}
          onClick={() => onChange(color)}
          className={`h-5 w-5 rounded-full border-2 transition-[border-color,scale] duration-150 ${
            value === color
              ? "border-foreground scale-110"
              : "border-transparent hover:border-muted-foreground/40"
          }`}
          style={{ backgroundColor: color }}
        />
      ))}
    </div>
  );
}

export function LabelEditor({
  meetingId,
  meetingLabels,
  allLabels,
  onAddLabel,
  onRemoveLabel,
  onCreateLabel,
  onUpdateLabel,
  onDeleteLabel,
  quiet,
}: {
  meetingId: string;
  meetingLabels: Label[];
  allLabels: Label[];
  onAddLabel: (meetingId: string, labelId: string) => Promise<void>;
  onRemoveLabel: (meetingId: string, labelId: string) => Promise<void>;
  onCreateLabel: (name: string, color: string) => Promise<Label>;
  onUpdateLabel: (id: string, name: string, color: string, icon: string | null) => Promise<Label>;
  onDeleteLabel: (id: string) => Promise<void>;
  /** Plain text instead of colored chips: the label names, or `quiet.empty` when there are none. */
  quiet?: { className?: string; empty: string; emptyClassName?: string };
}) {
  const [newLabelName, setNewLabelName] = useState("");
  const [newLabelColor, setNewLabelColor] = useState(LABEL_COLORS[0]);
  const [popoverOpen, setPopoverOpen] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [draft, setDraft] = useState<Label | null>(null);
  const [editError, setEditError] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<Label | null>(null);
  const [toggleError, setToggleError] = useState<string | null>(null);
  // Checks show at once; the saved labels replace them when the save lands.
  const [optimistic, setOptimistic] = useState<Map<string, boolean>>(new Map());
  const appliedIds = new Set(meetingLabels.map((l) => l.id));
  const isApplied = (labelId: string) => optimistic.get(labelId) ?? appliedIds.has(labelId);
  const shownLabels = optimistic.size === 0 ? meetingLabels : allLabels.filter((l) => isApplied(l.id));

  const handleSaveEdit = async () => {
    const name = draft?.name.trim();
    if (!draft || !name) return;
    setEditError(null);
    try {
      await onUpdateLabel(draft.id, name, draft.color, draft.icon);
      setDraft(null);
    } catch (err) {
      setEditError(String(err));
    }
  };

  const setOverride = (labelId: string, applied: boolean | null) =>
    setOptimistic((prev) => {
      const next = new Map(prev);
      if (applied === null) next.delete(labelId);
      else next.set(labelId, applied);
      return next;
    });

  const setLabelApplied = async (labelId: string, applied: boolean) => {
    setToggleError(null);
    setOverride(labelId, applied);
    try {
      await (applied ? onAddLabel : onRemoveLabel)(meetingId, labelId);
    } catch (err) {
      setToggleError(String(err));
    } finally {
      setOverride(labelId, null);
    }
  };

  const handleCreateLabel = async () => {
    const name = newLabelName.trim();
    if (!name) return;
    setCreateError(null);
    try {
      const label = await onCreateLabel(name, newLabelColor);
      await setLabelApplied(label.id, true);
      setNewLabelName("");
      setNewLabelColor(LABEL_COLORS[0]);
    } catch (err) {
      setCreateError(String(err));
    }
  };

  return (
    <div className={cn("flex items-center gap-1.5 flex-wrap", quiet && "block")}>
      {!quiet && shownLabels.map((label) => (
        <span
          key={label.id}
          className="inline-flex items-center gap-1 rounded-md py-0.5 pr-1 pl-2 text-xs font-medium"
          style={{ backgroundColor: label.color, color: labelTextColor(label.color) }}
        >
          {label.name}
          <button
            onClick={(e) => {
              e.stopPropagation();
              setLabelApplied(label.id, false);
            }}
            aria-label={`Remove ${label.name}`}
            className="rounded-sm p-0.5 hover:bg-black/20 transition-colors"
          >
            <X className="h-3 w-3" />
          </button>
        </span>
      ))}
      <Popover
        open={popoverOpen}
        onOpenChange={(open) => {
          setPopoverOpen(open);
          if (!open) setDraft(null);
        }}
      >
        <PopoverTrigger asChild>
          {quiet ? (
            <button
              onClick={(e) => e.stopPropagation()}
              title="Labels"
              className={cn(quiet.className, shownLabels.length === 0 && quiet.emptyClassName)}
            >
              {shownLabels.length > 0 ? shownLabels.map((l) => l.name).join(", ") : quiet.empty}
            </button>
          ) : (
          <button
            onClick={(e) => e.stopPropagation()}
            className="inline-flex items-center gap-1 rounded-md border border-dashed border-muted-foreground/40 px-2 py-0.5 text-xs text-muted-foreground transition-colors hover:border-foreground/40 hover:text-foreground"
          >
            <Plus className="h-3 w-3" />
            Label
          </button>
          )}
        </PopoverTrigger>
        <PopoverContent className="w-64 p-3" align="start" onClick={(e) => e.stopPropagation()}>
          <div className="space-y-3">
            <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider">Labels</p>
            {draft ? (
              <div className="space-y-2">
                <Input
                  value={draft.name}
                  onChange={(e) => {
                    setDraft({ ...draft, name: e.target.value });
                    setEditError(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") handleSaveEdit();
                    if (e.key === "Escape") {
                      e.preventDefault();
                      setDraft(null);
                    }
                  }}
                  aria-label="Label name"
                  className="h-8 text-sm"
                  autoFocus
                />
                <ColorSwatches value={draft.color} onChange={(color) => setDraft({ ...draft, color })} />
                {editError && <p className="text-xs text-destructive">{editError}</p>}
                <div className="flex items-center gap-2 pt-1">
                  <Button
                    size="sm"
                    variant="ghost"
                    className="text-destructive hover:text-destructive"
                    onClick={() => setPendingDelete(draft)}
                  >
                    Delete
                  </Button>
                  <div className="flex-1" />
                  <Button size="sm" variant="outline" onClick={() => setDraft(null)}>
                    Cancel
                  </Button>
                  <Button size="sm" onClick={handleSaveEdit} disabled={!draft.name.trim()}>
                    Save
                  </Button>
                </div>
              </div>
            ) : (
            <>
            {allLabels.length > 0 && (
              <div role="group" aria-label="Labels" className="space-y-1 max-h-40 overflow-y-auto">
                {allLabels.map((label) => {
                  const applied = isApplied(label.id);
                  return (
                    <div
                      key={label.id}
                      className="group flex items-center rounded hover:bg-accent focus-within:bg-accent"
                    >
                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={applied}
                        onClick={() => setLabelApplied(label.id, !applied)}
                        className="flex min-w-0 flex-1 items-center gap-2 rounded px-2 py-1.5 text-left outline-none cursor-pointer"
                      >
                        <span
                          aria-hidden
                          data-state={applied ? "checked" : "unchecked"}
                          className={cn(checkboxClassName, "grid place-content-center")}
                        >
                          {applied && <Check className="size-3.5" />}
                        </span>
                        <span
                          className="inline-block h-2.5 w-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: label.color }}
                        />
                        <span className="text-sm truncate flex-1">{label.name}</span>
                      </button>
                      <button
                        type="button"
                        aria-label={`Edit ${label.name}`}
                        title="Edit label"
                        onClick={() => {
                          setDraft(label);
                          setEditError(null);
                        }}
                        className="mr-1.5 rounded p-0.5 text-muted-foreground opacity-0 transition-opacity hover:text-foreground focus-visible:opacity-100 group-hover:opacity-100"
                      >
                        <Pencil className="h-3 w-3" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
            {toggleError && <p className="text-xs text-destructive">{toggleError}</p>}
            <div className="border-t pt-3 space-y-2">
              <p className="text-xs text-muted-foreground">Create new label</p>
              <div className="flex gap-2">
                <Input
                  value={newLabelName}
                  onChange={(e) => {
                    setNewLabelName(e.target.value);
                    setCreateError(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") handleCreateLabel();
                  }}
                  placeholder="Label name"
                  aria-label="New label name"
                  className="h-8 flex-1 text-sm"
                />
                <Button
                  size="sm"
                  onClick={handleCreateLabel}
                  disabled={!newLabelName.trim()}
                >
                  Add
                </Button>
              </div>
              {createError && <p className="text-xs text-destructive">{createError}</p>}
              <ColorSwatches value={newLabelColor} onChange={setNewLabelColor} />
            </div>
            </>
            )}
          </div>
        </PopoverContent>
      </Popover>
      <ConfirmDialog
        open={pendingDelete !== null}
        onOpenChange={(open) => {
          if (!open) setPendingDelete(null);
        }}
        title="Delete label?"
        description={`"${pendingDelete?.name}" will be removed from every meeting. This can't be undone.`}
        onConfirm={async () => {
          if (!pendingDelete) return;
          await onDeleteLabel(pendingDelete.id);
          setDraft(null);
        }}
      />
    </div>
  );
}
