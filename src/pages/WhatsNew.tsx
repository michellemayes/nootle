import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import { PageHeader } from "@/components/PageHeader";
import { Badge } from "@/components/ui/badge";
import { markWhatsNewSeen, useUnseenWhatsNew, whatsNewEntries, type WhatsNewEntry } from "@/lib/whatsNew";
import { SectionHeading } from "@/components/SectionHeading";

const parse = (date: string) => new Date(`${date}T12:00:00`);
const monthFmt = new Intl.DateTimeFormat(undefined, { month: "long", year: "numeric" });
const dayFmt = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });

function byMonth(entries: WhatsNewEntry[]) {
  const groups: { month: string; entries: WhatsNewEntry[] }[] = [];
  for (const entry of entries) {
    const month = monthFmt.format(parse(entry.date));
    const last = groups[groups.length - 1];
    if (last?.month === month) last.entries.push(entry);
    else groups.push({ month, entries: [entry] });
  }
  return groups;
}

export function WhatsNewPage() {
  const unseen = useUnseenWhatsNew();
  // Captured on arrival, so the New badges stay put after marking them seen.
  const [fresh] = useState(() => new Set(unseen.map((e) => e.id)));

  useEffect(markWhatsNewSeen, []);

  return (
    <div className="flex flex-1 flex-col overflow-hidden">
      <PageHeader title="What's new" />
      <div className="flex-1 overflow-y-auto">
        <div className="mx-auto max-w-2xl px-6 py-8">
          {byMonth(whatsNewEntries).map((group) => (
            <section key={group.month} className="mb-10 last:mb-0">
              <SectionHeading as="h2" variant="eyebrow" className="mb-4">
                {group.month}
              </SectionHeading>
              <ol className="relative space-y-6 border-l border-border pl-6">
                {group.entries.map((entry) => (
                  <Entry key={entry.id} entry={entry} fresh={fresh.has(entry.id)} />
                ))}
              </ol>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}

function Entry({ entry, fresh }: { entry: WhatsNewEntry; fresh: boolean }) {
  return (
    <li className="relative">
      <span
        className={
          fresh
            ? "absolute -left-[29px] top-1 size-2.5 rounded-full bg-primary ring-4 ring-primary/15"
            : "absolute -left-[28px] top-[5px] size-2 rounded-full bg-border"
        }
      />
      <div className="flex items-center gap-2">
        <time dateTime={entry.date} className="text-xs tabular-nums text-muted-foreground">
          {dayFmt.format(parse(entry.date))}
        </time>
        {fresh && <Badge size="sm">New</Badge>}
      </div>
      <SectionHeading className="mt-0.5">{entry.title}</SectionHeading>
      <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{entry.body}</p>
      {entry.to && (
        <Link
          to={entry.to}
          className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
        >
          Try it
          <ArrowRight className="size-3" />
        </Link>
      )}
    </li>
  );
}
