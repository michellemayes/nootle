import { useCallback, useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { LabelEditor } from "@/components/LabelEditor";
import { useLabels } from "@/hooks/useLabels";
import { unlistenAll } from "@/lib/events";
import type { Label } from "@/types";

/** The meeting's labels as a quiet line of text; click it to add, remove, create or edit labels. */
export function MeetingLabels({ meetingId, className, emptyClassName }: { meetingId: string; className?: string; emptyClassName?: string }) {
  const { labels: allLabels, getMeetingLabels, addMeetingLabel, removeMeetingLabel, createLabel, updateLabel, deleteLabel } =
    useLabels();
  const [meetingLabels, setMeetingLabels] = useState<Label[]>([]);

  useEffect(() => {
    const load = () => getMeetingLabels(meetingId).then(setMeetingLabels).catch(() => {});
    load();
    return unlistenAll(
      listen<string>("labels-updated", (event) => {
        if (event.payload === meetingId) load();
      }),
    );
  }, [meetingId, getMeetingLabels]);

  const onAdd = useCallback(
    async (id: string, labelId: string) => {
      await addMeetingLabel(id, labelId);
      setMeetingLabels(await getMeetingLabels(id));
    },
    [addMeetingLabel, getMeetingLabels],
  );
  const onRemove = useCallback(
    async (id: string, labelId: string) => {
      await removeMeetingLabel(id, labelId);
      setMeetingLabels(await getMeetingLabels(id));
    },
    [removeMeetingLabel, getMeetingLabels],
  );
  const onUpdate = useCallback(
    async (labelId: string, name: string, color: string, icon: string | null) => {
      const updated = await updateLabel(labelId, name, color, icon);
      setMeetingLabels((prev) => prev.map((l) => (l.id === updated.id ? updated : l)));
      return updated;
    },
    [updateLabel],
  );
  const onDelete = useCallback(
    async (labelId: string) => {
      await deleteLabel(labelId);
      setMeetingLabels((prev) => prev.filter((l) => l.id !== labelId));
    },
    [deleteLabel],
  );

  return (
    <LabelEditor
      meetingId={meetingId}
      meetingLabels={meetingLabels}
      allLabels={allLabels}
      onAddLabel={onAdd}
      onRemoveLabel={onRemove}
      onCreateLabel={(name, color) => createLabel(name, color, null)}
      onUpdateLabel={onUpdate}
      onDeleteLabel={onDelete}
      quiet={{ className, empty: "Add labels", emptyClassName }}
    />
  );
}
