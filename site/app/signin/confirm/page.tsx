import type { Metadata } from "next";
import Link from "next/link";
import { LogIn } from "lucide-react";
import { primaryButton } from "@/components/ui";
import { openMagicLink } from "@/lib/account/magic";
import { AuthShell, authHeading } from "../AuthShell";

export const metadata: Metadata = {
  title: "Sign in - Nootle",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default async function ConfirmSignInPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { token } = await searchParams;
  const magic = typeof token === "string" ? openMagicLink(token) : null;
  if (!magic) {
    return (
      <AuthShell>
        <h1 className={authHeading}>This link has expired</h1>
        <Link href="/signin" className={`${primaryButton} mt-6 w-full py-3.5 text-base`}>
          Send a new link
        </Link>
      </AuthShell>
    );
  }
  return (
    <AuthShell>
      <form method="post" action="/api/auth/verify" className="text-center">
        <input type="hidden" name="token" value={token as string} />
        <h1 className={authHeading}>Sign in as</h1>
        <p className="mt-3 break-all text-lg font-medium text-[var(--color-text)]">{magic.email}</p>
        <button type="submit" autoFocus className={`${primaryButton} group mt-7 w-full py-3.5 text-base`}>
          <LogIn aria-hidden="true" className="h-4 w-4" />
          {magic.appState ? "Sign in and connect Nootle" : "Sign in"}
        </button>
      </form>
    </AuthShell>
  );
}
