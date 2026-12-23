import { SnapshotTile, useSnapshotLightbox } from "@/components/SnapshotLightbox";
import type { Snapshot } from "@/types";

/** Screens captured during the meeting: open one large, or remove it. */
export function MeetingSnapshots({
  snapshots,
  onRemove,
}: {
  snapshots: Snapshot[];
  onRemove: (id: string) => Promise<void>;
}) {
  const { open, askRemove, lightbox } = useSnapshotLightbox(snapshots, onRemove);
  return (
    <div className="mx-auto w-full max-w-[660px] px-6 pb-12 @lg/main:px-12">
      <h2 className="mb-5 text-[22px] font-semibold tracking-[-0.01em]">Snapshots</h2>
      {snapshots.length === 0 ? (
        <p className="text-[13px] text-muted-foreground">No screens were captured in this meeting.</p>
      ) : (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(180px,1fr))] gap-3">
          {snapshots.map((snapshot) => (
            <SnapshotTile
              key={snapshot.id}
              snapshot={snapshot}
              onOpen={() => open(snapshot.id)}
              onRemove={() => askRemove(snapshot)}
              className="border-0 bg-[var(--notes-list)]"
            />
          ))}
        </div>
      )}
      {lightbox}
    </div>
  );
}
