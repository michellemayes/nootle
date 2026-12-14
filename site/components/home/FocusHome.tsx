import type { ComponentType } from "react";
import Link from "next/link";
import { ArrowRight, BotOff, Check, LaptopMinimalCheck, Sparkles, X } from "lucide-react";
import { SiGithub } from "@/components/BrandIcons";
import { columns, rows, type Cell } from "@/components/comparison-data";
import { CopyCommand } from "@/components/CopyCommand";
import { Doodles, Squiggle } from "@/components/Doodles";
import { DownloadButton } from "@/components/DownloadButton";
import { Features } from "@/components/Features";
import { LiveDemo } from "@/components/LiveDemo";
import { Navbar } from "@/components/Navbar";
import { PageMotion } from "@/components/PageMotion";
import { Screenshots } from "@/components/Screenshots";
import { SiteFooter } from "@/components/SiteFooter";
import { REPO_URL, outfit } from "@/components/site-config";

const pillars: { icon: ComponentType<{ className?: string }>; title: string; body: string; tint: string }[] = [
  {
    icon: BotOff,
    title: "No bot joins",
    body: "Nootle hears the call through your Mac, so nobody sees a recorder in the room.",
    tint: "var(--color-cyan)",
  },
  {
    icon: LaptopMinimalCheck,
    title: "Stays on your Mac",
    body: "Audio and transcripts never leave your computer. Pick a local model and nothing does.",
    tint: "var(--color-emerald)",
  },
  {
    icon: Sparkles,
    title: "Answers mid-call",
    body: "Live Assist pulls answers from your docs and past meetings while people are still talking.",
    tint: "var(--color-amber)",
  },
];

const versus = rows.filter((row) => row.short).map((row) => ({ label: row.short!, nootle: row.cells[0], granola: row.cells[1] }));

function Verdict({ cell, ours }: { cell: Cell; ours?: boolean }) {
  if (cell.ok === undefined) {
    return <span className={`text-sm ${ours ? "font-semibold text-[var(--color-text)]" : "text-[var(--color-text-secondary)]"}`}>{cell.text}</span>;
  }
  const Icon = cell.ok ? Check : X;
  return (
    <span
      className={`inline-flex w-7 h-7 items-center justify-center rounded-full ${
        cell.ok
          ? ours
            ? "bg-[var(--color-accent)] text-white"
            : "bg-[var(--color-emerald)]/15 text-[var(--color-emerald)]"
          : "bg-[var(--color-border)]/60 text-[var(--color-text-secondary)]"
      }`}
    >
      <Icon aria-hidden="true" className="w-4 h-4" strokeWidth={3} />
      <span className="sr-only">{cell.ok ? "Yes" : "No"}</span>
    </span>
  );
}

export function FocusHome() {
  return (
    <>
      <Navbar sections={false} />
      <PageMotion id="main-content" className="relative overflow-hidden">
        <section aria-label="Hero" className="relative px-6 pt-32 pb-8 md:pt-40 md:pb-16">
          <div
            aria-hidden="true"
            data-parallax
            className="absolute inset-x-0 top-0 -z-10 h-[720px]"
            style={{
              background:
                "radial-gradient(60% 50% at 50% 0%, color-mix(in srgb, var(--color-accent) 22%, transparent), transparent 70%)",
            }}
          />
          <Doodles />

          <div className="max-w-4xl mx-auto text-center">
            <Link
              href="/granola-alternative"
              data-wiggle
              className="group inline-flex items-center gap-1.5 mb-8 rounded-full border border-[var(--color-border)] bg-[var(--color-surface)] px-3.5 py-1 text-sm text-[var(--color-text-secondary)] hover:text-[var(--color-text)] hover:border-[var(--color-accent)]/60 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)]"
            >
              The open-source Granola alternative
              <ArrowRight aria-hidden="true" className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5" />
            </Link>

            <h1
              data-hero
              className={`${outfit} text-5xl sm:text-6xl md:text-7xl font-extrabold tracking-tight leading-[1.05] mb-6 text-[var(--color-text)]`}
            >
              Meeting notes that stay on <Squiggle>your Mac</Squiggle>
            </h1>

            <p data-hero className="text-lg md:text-xl text-[var(--color-text-secondary)] mb-10 max-w-xl mx-auto">
              No bot in your calls. Nootle transcribes on your Mac and writes the notes for you, free and open source.
            </p>

            <div data-hero data-jelly className="flex flex-col sm:flex-row gap-3 justify-center items-center">
              <DownloadButton from="hero" />
              <a
                href={REPO_URL}
                className="inline-flex items-center justify-center px-6 py-4 text-base font-semibold rounded-full border border-[var(--color-border)] text-[var(--color-text)] hover:border-[var(--color-text-secondary)] hover:bg-[var(--color-surface)] active:scale-[0.96] transition-[background-color,border-color,transform,scale] duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--color-bg)]"
              >
                <SiGithub aria-hidden="true" className="w-4 h-4 mr-2" />
                Star on GitHub
              </a>
            </div>

            <p data-hero className="mt-5 text-sm text-[var(--color-text-secondary)]">
              macOS 14+ on Apple Silicon
            </p>

            <div data-hero className="mt-16">
              <LiveDemo />
            </div>
          </div>
        </section>

        <section aria-label="Why Nootle" className="px-6 py-16">
          <ul data-reveal-stagger className="max-w-5xl mx-auto grid gap-4 md:grid-cols-3">
            {pillars.map(({ icon: Icon, title, body, tint }) => (
              <li
                key={title}
                className="flex gap-4 rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-5 md:block md:p-7"
              >
                <span
                  data-pop
                  className="shrink-0 inline-flex w-11 h-11 items-center justify-center rounded-xl md:mb-5"
                  style={{ background: `color-mix(in srgb, ${tint} 15%, transparent)`, color: tint }}
                >
                  <Icon className="w-5 h-5" />
                </span>
                <div>
                  <h2 className={`${outfit} text-lg md:text-xl font-bold mb-1 md:mb-2 text-[var(--color-text)]`}>{title}</h2>
                  <p className="text-[var(--color-text-secondary)] leading-relaxed">{body}</p>
                </div>
              </li>
            ))}
          </ul>
        </section>

        <Screenshots />
        <Features compact />

        <section aria-labelledby="versus-heading" className="px-6 py-16">
          <div data-reveal className="max-w-2xl mx-auto">
            <h2
              id="versus-heading"
              className={`${outfit} text-3xl md:text-4xl font-bold text-center mb-10 text-[var(--color-text)]`}
            >
              Nootle vs Granola
            </h2>
            <table className="w-full rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] overflow-hidden border-separate border-spacing-0">
              <thead>
                <tr>
                  <th scope="col" className="sr-only">
                    Feature
                  </th>
                  <th scope="col" className={`${outfit} w-1/4 py-4 bg-[var(--color-accent)]/10 text-[var(--color-accent)] font-semibold`}>
                    {columns[0]}
                  </th>
                  <th scope="col" className={`${outfit} w-1/4 py-4 text-[var(--color-text)] font-semibold`}>
                    {columns[1]}
                  </th>
                </tr>
              </thead>
              <tbody>
                {versus.map((row) => (
                  <tr key={row.label}>
                    <th scope="row" className="border-t border-[var(--color-border)] px-4 sm:px-5 py-3.5 text-left font-medium text-[var(--color-text)]">
                      {row.label}
                    </th>
                    <td className="border-t border-[var(--color-border)] bg-[var(--color-accent)]/10 px-2 py-3.5 text-center">
                      <Verdict cell={row.nootle} ours />
                    </td>
                    <td className="border-t border-[var(--color-border)] px-2 py-3.5 text-center">
                      <Verdict cell={row.granola} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-5 text-center">
              <Link
                href="/granola-alternative"
                className="group inline-flex items-center gap-1 text-sm text-[var(--color-text-secondary)] hover:text-[var(--color-text)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)] focus-visible:rounded-sm"
              >
                Full comparison
                <ArrowRight aria-hidden="true" className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5" />
              </Link>
            </p>
          </div>
        </section>

        <section aria-labelledby="try-heading" className="px-6 pt-16 pb-28">
          <div data-reveal className="max-w-xl mx-auto text-center">
            <h2 id="try-heading" className={`${outfit} text-4xl md:text-5xl font-extrabold tracking-tight mb-8 text-[var(--color-text)]`}>
              Try it on your next call
            </h2>
            <div className="flex justify-center">
              <DownloadButton from="footer" />
            </div>
            <CopyCommand className="mt-8" />
          </div>
        </section>
      </PageMotion>
      <SiteFooter />
    </>
  );
}
