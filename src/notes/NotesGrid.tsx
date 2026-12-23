import { useNavigate } from "react-router-dom";
import { ChevronLeft } from "lucide-react";
import { MeetingGridCard } from "@/components/MeetingGridCard";
import { useCompactMode } from "@/contexts/CompactModeContext";
import { AskDock } from "@/notes/AskDock";
import { MeetingMenuItems, RowActionsButton, contextPrimitives } from "@/notes/ListMeetingActions";
import { useNotesList } from "@/notes/NotesListContext";
import { closeMeetingGrid } from "@/notes/meetingView";
import { statusLabel } from "@/lib/utils";
import type { Meeting } from "@/types";

function quietStatus(m: Meeting, showArchived: boolean) {
  if (m.status === "summarized") return null;
  if (m.status === "archived" && showArchived) return null;
  return statusLabel(m.status);
}

/** Every meeting in the list, as Classic's grid of cards, filling the document pane. */
export function NotesGrid() {
  const { groups, loading, labels, actions, showArchived, filtering } = useNotesList();
  const navigate = useNavigate();
  const { isAutoCompact: narrow } = useCompactMode();

  return (
    <AskDock>
      <div className="mx-auto w-full max-w-[1080px] px-6 pb-12 @lg/main:px-10">
        {!narrow && (
          <button
            type="button"
            onClick={() => closeMeetingGrid(navigate)}
            className="mb-2 inline-flex items-center gap-0.5 rounded-md py-1 pr-2 text-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
          >
            <ChevronLeft className="size-4" strokeWidth={1.8} />
            Back
          </button>
        )}
        {groups.map((group) => (
          <section key={group.label} aria-label={group.label}>
            <h2 className="mt-5 mb-2.5 text-[13px] font-semibold text-muted-foreground">{group.label}</h2>
            <div className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-3">
              {group.meetings.map((m) => {
                const status = quietStatus(m, showArchived);
                const labelNames = (labels.meetingLabelsMap[m.id] ?? []).map((l) => l.name);
                return (
                  <MeetingGridCard
                    key={m.id}
                    meeting={m}
                    onOpen={() => navigate(m.status === "recording" ? "/recording" : `/meeting/${m.id}`)}
                    className="gap-0 rounded-xl border-0 bg-[var(--notes-list)] py-3.5 shadow-none hover:bg-[var(--notes-field)]"
                    contentClassName="space-y-1.5 px-4"
                    titleClassName="text-[15px] leading-[1.35]"
                    metaClassName="gap-1.5 text-[13px]"
                    menuClassName="min-w-40"
                    status={status && <span className="text-[13px] text-muted-foreground">{status}</span>}
                    actions={
                      <RowActionsButton
                        meeting={m}
                        actions={actions}
                        className="-my-1 -mr-1.5 grid size-6 place-items-center rounded-md text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 hover:bg-black/5 hover:text-foreground focus-visible:opacity-100 focus-visible:outline-none data-[state=open]:opacity-100 dark:hover:bg-white/10"
                      />
                    }
                    labels={
                      labelNames.length > 0 && (
                        <p className="truncate text-[13px] text-muted-foreground">{labelNames.join(", ")}</p>
                      )
                    }
                    menu={<MeetingMenuItems meeting={m} actions={actions} {...contextPrimitives} />}
                  />
                );
              })}
            </div>
          </section>
        ))}
        {!loading && groups.length === 0 && (
          <p className="mt-5 text-[15px] text-muted-foreground">
            {showArchived ? "Nothing archived." : filtering ? "No meetings match." : "No meetings yet."}
          </p>
        )}
      </div>
    </AskDock>
  );
}
