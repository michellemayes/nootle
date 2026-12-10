import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { cookies } from "next/headers";
import { Gift } from "lucide-react";
import { SiGithub } from "react-icons/si";
import { FlagValues } from "flags/react";
import { CopyCommand } from "@/components/CopyCommand";
import { REPO_URL, linkClass, outfit } from "@/components/site-config";
import { cardClass, primaryButton, secondaryButton } from "@/components/ui";
import { REFERRAL_REWARD_DAYS } from "@/lib/account/plans";
import { latestRelease } from "@/lib/download";
import { HOME_FLAG, LANDING_COOKIE, isHomeVariant } from "@/lib/landing";
import { StartDownload } from "./StartDownload";

export const metadata: Metadata = {
  title: "Download Nootle for Mac",
  description: "Download Nootle, the free, open-source AI meeting recorder for Mac.",
  alternates: { canonical: "/download" },
};

const STEPS = ["Open the .dmg", "Drag Nootle into Applications", "Start a call. Nootle notices it."];

/** Views of this page are the download conversion in Vercel Web Analytics, tagged with the home page variant. */
export default async function DownloadPage() {
  const [{ url, version }, jar] = await Promise.all([latestRelease(), cookies()]);
  const landing = jar.get(LANDING_COOKIE)?.value;

  return (
    <main id="main-content" className="relative flex min-h-dvh flex-col items-center overflow-hidden px-4 py-16 sm:py-24">
      <div
        aria-hidden="true"
        className="absolute inset-x-0 top-0 -z-10 h-[520px]"
        style={{
          background:
            "radial-gradient(50% 55% at 50% 0%, color-mix(in srgb, var(--color-accent) 20%, transparent), transparent 70%)",
        }}
      />
      <Link
        href="/"
        className="group mb-10 rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)]"
      >
        <Image
          src="/nootle-icon.svg"
          alt="Nootle home"
          width={72}
          height={72}
          priority
          className="animate-[download-bob_2.4s_ease-in-out_infinite] motion-reduce:animate-none transition-transform duration-300 group-hover:-rotate-12"
        />
      </Link>

      <h1 className={`${outfit} text-center text-4xl font-extrabold tracking-tight text-[var(--color-text)] sm:text-5xl`}>
        Nootle is on its way
      </h1>
      {version && <p className="mt-3 text-sm text-[var(--color-text-secondary)]">v{version} · Apple Silicon</p>}

      <ol className="mt-10 grid w-full max-w-2xl gap-3 sm:grid-cols-3">
        {STEPS.map((step, i) => (
          <li key={step} className={`${cardClass} flex items-center gap-3 rounded-2xl px-4 py-4 sm:flex-col sm:items-start`}>
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--color-accent)]/15 text-sm font-bold text-[var(--color-accent)]">
              {i + 1}
            </span>
            <span className="text-sm text-[var(--color-text)]">{step}</span>
          </li>
        ))}
      </ol>

      <div className="mt-8 text-sm">
        <StartDownload url={url} className={`${linkClass} text-[var(--color-text-secondary)]`} />
      </div>

      <div className="mt-10 w-full max-w-xl">
        <CopyCommand />
      </div>

      <section
        aria-label="Create an account"
        className={`${cardClass} mt-14 flex w-full max-w-2xl flex-col items-center gap-5 p-7 text-center sm:flex-row sm:text-left`}
      >
        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[var(--color-sponsor)]/15 text-[var(--color-sponsor)]">
          <Gift aria-hidden="true" className="h-6 w-6" />
        </span>
        <div className="flex-1">
          <h2 className={`${outfit} text-lg font-bold text-[var(--color-text)]`}>Invite friends, earn Pro</h2>
          <p className="mt-1 text-sm text-[var(--color-text-secondary)]">
            {REFERRAL_REWARD_DAYS} days of Pro for every friend who upgrades.
          </p>
        </div>
        <div className="flex flex-col gap-2 sm:items-end">
          <Link href="/signin?next=/account" className={primaryButton}>
            Create account
          </Link>
          <a href={REPO_URL} className={secondaryButton}>
            <SiGithub aria-hidden="true" className="h-4 w-4" />
            Star on GitHub
          </a>
        </div>
      </section>

      {isHomeVariant(landing) && <FlagValues values={{ [HOME_FLAG]: landing }} />}
    </main>
  );
}
