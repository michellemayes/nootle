import Link from "next/link";
import { ArrowRight, HardDrive, Sparkles, VideoOff, type LucideIcon } from "lucide-react";
import { SiGithub } from "react-icons/si";
import { Comparison } from "@/components/Comparison";
import { Doodles, Squiggle } from "@/components/Doodles";
import { DownloadButton } from "@/components/DownloadButton";
import { LiveDemo } from "@/components/LiveDemo";
import { Navbar } from "@/components/Navbar";
import { PageMotion } from "@/components/PageMotion";
import { SiteFooter } from "@/components/SiteFooter";
import { REPO_URL, outfit } from "@/components/site-config";
import { secondaryButton } from "@/components/ui";

const NAV_LINKS = [
  { label: "Compare", href: "#compare" },
  { label: "GitHub", href: REPO_URL },
];

const PILLARS: { icon: LucideIcon; title: string; body: string; tone: string }[] = [
  {
    icon: VideoOff,
    title: "No bot in your call",
    body: "Nootle listens from your Mac, so Zoom, Teams, Slack and browser calls just work.",
    tone: "var(--color-cyan)",
  },
  {
    icon: HardDrive,
    title: "Stays on your Mac",
    body: "Audio is transcribed locally and never uploaded. Your notes are plain files you own.",
    tone: "var(--color-emerald)",
  },
  {
    icon: Sparkles,
    title: "Notes write themselves",
    body: "Summaries, action items and answers from every meeting, with any AI, local models included.",
    tone: "var(--color-amber)",
  },
];

/** The calm home page under test: one promise, one action, the proof, and the Granola head-to-head. */
export function CalmHome() {
  return (
    <>
      <Navbar links={NAV_LINKS} />
      <PageMotion id="main-content" className="relative overflow-hidden">
        <section aria-label="Hero" className="relative overflow-hidden px-6 pt-32 pb-16 md:pt-40">
          <div
            aria-hidden="true"
            data-parallax
            className="absolute inset-x-0 top-0 -z-10 h-[720px]"
            style={{
              background:
                "radial-gradient(60% 50% at 50% 0%, color-mix(in srgb, var(--color-accent) 18%, transparent), transparent 70%)",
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
              <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5" />
            </Link>

            <h1
              data-hero
              className={`${outfit} text-5xl md:text-7xl font-extrabold tracking-tight mb-6 text-[var(--color-text)] text-balance`}
            >
              Meeting notes that stay on your <Squiggle>Mac</Squiggle>
            </h1>

            <p data-hero className="text-lg md:text-xl text-[var(--color-text-secondary)] mb-10 max-w-xl mx-auto text-pretty">
              Record any call without a bot and get the summary and action items. Free and open source.
            </p>

            <div data-hero data-jelly className="flex flex-col sm:flex-row gap-3 justify-center items-center">
              <DownloadButton />
              <a
                href={REPO_URL}
                data-track="github"
                data-track-location="hero"
                className={`${secondaryButton} px-8 py-4 text-base`}
              >
                <SiGithub className="w-4 h-4" />
                Star on GitHub
              </a>
            </div>

            <p data-hero className="mt-5 text-xs text-[var(--color-text-secondary)]">
              macOS 14+ on Apple Silicon · MIT licensed
            </p>

            <div data-hero className="mt-16">
              <LiveDemo />
            </div>
          </div>
        </section>

        <section aria-label="Why Nootle" className="px-6 py-20">
          <ul data-reveal-stagger className="max-w-5xl mx-auto grid gap-10 md:gap-8 md:grid-cols-3">
            {PILLARS.map(({ icon: Icon, title, body, tone }) => (
              <li key={title} className="text-center md:text-left">
                <span
                  data-wiggle
                  className="inline-flex w-12 h-12 items-center justify-center rounded-2xl mb-5"
                  style={{ background: `color-mix(in srgb, ${tone} 14%, transparent)`, color: tone }}
                >
                  <Icon className="w-6 h-6" strokeWidth={2.2} />
                </span>
                <h2 className={`${outfit} text-xl font-bold mb-2 text-[var(--color-text)]`}>{title}</h2>
                <p className="text-[var(--color-text-secondary)] leading-relaxed">{body}</p>
              </li>
            ))}
          </ul>
        </section>

        <Comparison against="Granola" />

        <section aria-label="Download Nootle" className="px-6 pt-8 pb-28">
          <div data-reveal className="max-w-2xl mx-auto text-center">
            <h2 className={`${outfit} text-4xl md:text-5xl font-extrabold tracking-tight mb-10 text-[var(--color-text)]`}>
              Try it on your next call
            </h2>
            <DownloadButton location="footer" />
          </div>
        </section>
      </PageMotion>
      <SiteFooter />
    </>
  );
}
