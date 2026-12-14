import { greeting } from "@/lib/momentum";
import type { Meeting } from "@/types";
import { MomentumStats, useMomentumStats } from "@/components/MomentumStrip";
import { UpcomingMeetings } from "@/components/UpcomingMeetings";
import { YearInReview } from "@/components/YearInReview";

/** The top of the Meetings page: greeting and stats on one line, then what's next on the calendar. */
export function HomeHeader({ meetings, showStats }: { meetings: Meeting[]; showStats: boolean }) {
  const stats = useMomentumStats(meetings);
  return (
    <div className="space-y-2">
      {showStats && stats.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
          <h2 className="text-sm font-semibold">{greeting()}</h2>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <MomentumStats stats={stats} />
            <YearInReview meetings={meetings} />
          </div>
        </div>
      )}
      <UpcomingMeetings />
    </div>
  );
}
