import { useCallback, useState, type ComponentType, type ReactNode } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { MoreHorizontal } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ContextMenuItem, ContextMenuSeparator } from "@/components/ui/context-menu";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { LabelEditor } from "@/components/LabelEditor";
import { toast } from "@/components/Toaster";
import { archiveMeeting, deleteMeeting, unarchiveMeeting } from "@/hooks/useMeetings";
import type { useLabels } from "@/hooks/useLabels";
import type { Meeting } from "@/types";

type Labels = ReturnType<typeof useLabels>;

type MenuItemType = ComponentType<{ children: ReactNode; onClick?: () => void; className?: string }>;
type MenuSeparatorType = ComponentType<{ className?: string }>;

export const contextPrimitives = { MenuItem: ContextMenuItem as MenuItemType, MenuSeparator: ContextMenuSeparator as MenuSeparatorType };
const dropdownPrimitives = { MenuItem: DropdownMenuItem as MenuItemType, MenuSeparator: DropdownMenuSeparator as MenuSeparatorType };

export interface MeetingActions {
  isPinned: (id: string) => boolean;
  togglePin: (id: string) => void;
  setArchived: (meeting: Meeting, archived: boolean) => void;
  askDelete: (meeting: Meeting) => void;
  editLabels: (meeting: Meeting) => void;
}

/**
 * Pin, archive, labels and delete for meetings in the list, with the same
 * Undo toast and delete confirmation as the Classic library. Render `dialogs`
 * once.
 */
export function useMeetingActions({
  pinnedIds,
  togglePin,
  refresh,
  labels,
}: {
  pinnedIds: string[];
  togglePin: (id: string) => void;
  refresh: () => void;
  labels: Labels;
}) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [deleteTarget, setDeleteTarget] = useState<Meeting | null>(null);
  const [labelTarget, setLabelTarget] = useState<Meeting | null>(null);

  const setArchived = useCallback(
    async (meeting: Meeting, archived: boolean) => {
      await (archived ? archiveMeeting : unarchiveMeeting)(meeting.id);
      refresh();
      toast(`${archived ? "Archived" : "Restored"} "${meeting.title}"`, {
        action: { label: "Undo", onClick: () => setArchived(meeting, !archived) },
      });
    },
    [refresh],
  );

  const handleDelete = async () => {
    if (!deleteTarget) return;
    await deleteMeeting(deleteTarget.id);
    if (pathname === `/meeting/${deleteTarget.id}`) navigate("/");
    refresh();
  };

  const handleDeleteLabel = async (id: string) => {
    await labels.deleteLabel(id);
  };

  const actions: MeetingActions = {
    isPinned: (id) => pinnedIds.includes(id),
    togglePin,
    setArchived,
    askDelete: setDeleteTarget,
    editLabels: setLabelTarget,
  };

  const dialogs = (
    <>
      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        title="Delete meeting?"
        description={
          <>
            <span className="font-medium text-foreground">{deleteTarget?.title}</span> and its transcript, summaries,
            insights, and audio will be permanently deleted. This can't be undone.
          </>
        }
        onConfirm={handleDelete}
      />
      <Dialog open={labelTarget !== null} onOpenChange={(open) => !open && setLabelTarget(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Labels</DialogTitle>
            <DialogDescription className="truncate">{labelTarget?.title}</DialogDescription>
          </DialogHeader>
          {labelTarget && (
            <LabelEditor
              meetingId={labelTarget.id}
              meetingLabels={labels.meetingLabelsMap[labelTarget.id] ?? []}
              allLabels={labels.labels}
              onAddLabel={labels.addMeetingLabel}
              onRemoveLabel={labels.removeMeetingLabel}
              onCreateLabel={(name, color) => labels.createLabel(name, color, null)}
              onUpdateLabel={labels.updateLabel}
              onDeleteLabel={handleDeleteLabel}
            />
          )}
        </DialogContent>
      </Dialog>
    </>
  );

  return { actions, dialogs };
}

export function MeetingMenuItems({
  meeting,
  actions,
  MenuItem,
  MenuSeparator,
}: {
  meeting: Meeting;
  actions: MeetingActions;
  MenuItem: MenuItemType;
  MenuSeparator: MenuSeparatorType;
}) {
  const archived = meeting.status === "archived";
  return (
    <>
      <MenuItem onClick={() => actions.togglePin(meeting.id)}>
        {actions.isPinned(meeting.id) ? "Unpin" : "Pin to top"}
      </MenuItem>
      <MenuItem onClick={() => actions.editLabels(meeting)}>Labels…</MenuItem>
      <MenuItem onClick={() => actions.setArchived(meeting, !archived)}>{archived ? "Unarchive" : "Archive"}</MenuItem>
      <MenuSeparator />
      <MenuItem onClick={() => actions.askDelete(meeting)} className="text-destructive focus:text-destructive">
        Delete…
      </MenuItem>
    </>
  );
}

/** The "…" that appears on a hovered or selected row, with the same items as its right-click menu. */
export function RowActionsButton({
  meeting,
  actions,
  className,
}: {
  meeting: Meeting;
  actions: MeetingActions;
  className?: string;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={`Actions for ${meeting.title || "Untitled meeting"}`}
          title="Actions"
          onClick={(e) => e.stopPropagation()}
          className={className}
        >
          <MoreHorizontal className="size-4" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-40">
        <MeetingMenuItems meeting={meeting} actions={actions} {...dropdownPrimitives} />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
