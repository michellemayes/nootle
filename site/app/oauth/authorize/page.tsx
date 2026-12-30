import type { Metadata } from "next";
import { ChevronDown, TriangleAlert } from "lucide-react";
import { headers } from "next/headers";
import { overLimit } from "@/lib/abuse";
import { isMetadataClientId } from "@/lib/client-metadata";
import { isKnownRedirect, parseAuthorizeRequest, sealAuthorizeRequest } from "@/lib/oauth";

export const metadata: Metadata = {
  title: "Connect to Nootle",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

const primary =
  "flex w-full items-center justify-center rounded-full bg-[var(--color-accent)] px-6 py-3 font-semibold text-white hover:bg-[var(--color-accent-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--color-surface)]";

/**
 * Where an AI app sends someone to connect Nootle. The Nootle app approves it
 * and hands over the person's connector key, or they paste the key themselves.
 */
export default async function AuthorizePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const params = await searchParams;
  const fetchesClient = typeof params.client_id === "string" && isMetadataClientId(params.client_id);
  const limited =
    fetchesClient && overLimit(new Request("https://nootle.ai/oauth/authorize", { headers: await headers() }), "oauth-client-fetch");
  const request = limited ? "Too many connection attempts. Wait a few minutes." : await parseAuthorizeRequest(params);
  const sealed = typeof request === "string" ? "" : sealAuthorizeRequest(request);
  const badKey = params.error === "key";

  return (
    <main className="min-h-screen flex items-center justify-center px-4 py-16">
      <div className="w-full max-w-md rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-8 space-y-6">
        <h1 className="font-[family-name:var(--font-outfit)] text-2xl font-bold text-[var(--color-text)]">
          Connect to Nootle
        </h1>
        {typeof request === "string" ? (
          <p className="text-[var(--color-text-secondary)]">{request} Try connecting again from the app.</p>
        ) : (
          <>
            <p className="text-[var(--color-text-secondary)] leading-relaxed">
              <strong className="text-[var(--color-text)]">{request.client_name || "An AI app"}</strong>{" "}
              <span className="font-mono text-sm">({new URL(request.redirect_uri).host})</span> wants to read the meetings your
              Nootle AI connector shares. It can&apos;t change anything.
            </p>
            {!isKnownRedirect(request.redirect_uri) && (
              <p
                role="alert"
                className="flex gap-3 rounded-xl border border-[var(--color-sponsor)]/40 bg-[var(--color-sponsor)]/10 px-4 py-3 text-sm leading-relaxed text-[var(--color-text)]"
              >
                <TriangleAlert aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-[var(--color-sponsor)]" />
                <span>
                  Nootle doesn&apos;t recognise{" "}
                  <strong className="font-mono font-semibold break-words">{new URL(request.redirect_uri).host}</strong>. Any app
                  can call itself anything. Connect only if you started this yourself, from an app you trust.
                </span>
              </p>
            )}
            <a href={`nootle://connector/authorize?request=${encodeURIComponent(sealed)}`} className={primary}>
              Open Nootle to connect
            </a>
            <details open={badKey} className="group rounded-xl border border-[var(--color-border)] bg-[var(--color-bg)]">
              <summary className="flex cursor-pointer list-none items-center justify-between rounded-xl px-4 py-3 text-sm text-[var(--color-text-secondary)] hover:text-[var(--color-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)] [&::-webkit-details-marker]:hidden">
                Paste a key instead
                <ChevronDown aria-hidden="true" className="h-4 w-4 transition-transform group-open:rotate-180" />
              </summary>
              <form method="post" action="/api/oauth/approve" className="space-y-4 px-4 pb-4">
                <input type="hidden" name="request" value={sealed} />
                <input
                  name="key"
                  required
                  autoComplete="off"
                  spellCheck={false}
                  aria-label="Connector key"
                  placeholder="Settings → Integrations → AI connector"
                  className="w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 font-mono text-sm text-[var(--color-text)] placeholder:font-sans placeholder:text-[var(--color-text-secondary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)]"
                />
                {badKey && (
                  <p role="alert" className="text-sm text-[var(--color-sponsor)]">
                    That key doesn&apos;t open a connector. Copy it again; if you reset the connector, use the new one.
                  </p>
                )}
                <button
                  type="submit"
                  className="w-full rounded-full border border-[var(--color-border)] px-6 py-2.5 text-sm font-semibold text-[var(--color-text)] hover:border-[var(--color-accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)]"
                >
                  Connect
                </button>
              </form>
            </details>
          </>
        )}
      </div>
    </main>
  );
}
