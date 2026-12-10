import type { ReactNode } from "react";
import { ArrowUpRight } from "lucide-react";
import { Navbar } from "@/components/Navbar";
import { SiteFooter } from "@/components/SiteFooter";
import { DownloadButton } from "@/components/DownloadButton";
import { landingMetadata } from "@/components/LandingPage";
import { linkClass, outfit } from "@/components/site-config";
import { TOOLS } from "@/lib/mcp";
import { CopyField } from "./CopyField";

const MCP_URL = "https://nootle.ai/mcp";

export const metadata = landingMetadata({
  path: "/ai-connector",
  title: "Nootle MCP connector for Claude, ChatGPT and Cursor",
  description:
    "Read the meetings you record with Nootle, the open-source Granola alternative for Mac, from Claude, ChatGPT, Cursor and any app that takes a remote MCP server.",
});

const cursorLink = `cursor://anysphere.cursor-deeplink/mcp/install?name=nootle&config=${encodeURIComponent(
  Buffer.from(JSON.stringify({ url: MCP_URL })).toString("base64"),
)}`;
const vscodeLink = `vscode:mcp/install?${encodeURIComponent(JSON.stringify({ name: "nootle", type: "http", url: MCP_URL }))}`;

const button =
  "inline-flex items-center gap-1.5 rounded-full bg-[var(--color-surface-elevated)] border border-[var(--color-border)] px-4 py-2 text-sm font-semibold text-[var(--color-text)] hover:border-[var(--color-accent)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)]";

const clients: { name: string; how: ReactNode }[] = [
  {
    name: "Claude",
    how: (
      <>
        Settings → Connectors → <strong className="text-[var(--color-text)]">Add custom connector</strong>. On Team and
        Enterprise, an owner adds it once and each member signs in with their own key.
      </>
    ),
  },
  {
    name: "ChatGPT",
    how: (
      <>
        Settings → Apps → Advanced settings → turn on <strong className="text-[var(--color-text)]">Developer mode</strong>, then{" "}
        <strong className="text-[var(--color-text)]">Create app</strong> with OAuth.
      </>
    ),
  },
  {
    name: "Cursor",
    how: (
      <a href={cursorLink} className={button}>
        Add to Cursor
        <ArrowUpRight aria-hidden="true" className="w-4 h-4" />
      </a>
    ),
  },
  {
    name: "VS Code",
    how: (
      <a href={vscodeLink} className={button}>
        Install in VS Code
        <ArrowUpRight aria-hidden="true" className="w-4 h-4" />
      </a>
    ),
  },
  {
    name: "Claude Code",
    how: <CopyField value={`claude mcp add --transport http nootle ${MCP_URL}`} label="Copy Claude Code command" />,
  },
];

function Step({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <li className="grid grid-cols-[2.5rem_1fr] gap-4">
      <span aria-hidden="true" className={`${outfit} text-2xl font-bold text-[var(--color-accent)] tabular-nums`}>
        {String(n).padStart(2, "0")}
      </span>
      <div className="space-y-3 min-w-0">
        <h2 className={`${outfit} text-xl font-bold text-[var(--color-text)]`}>{title}</h2>
        {children}
      </div>
    </li>
  );
}

export default function AiConnectorPage() {
  return (
    <>
      <Navbar />
      <main id="main-content" className="relative overflow-hidden">
        <div
          aria-hidden="true"
          className="absolute inset-x-0 top-0 -z-10 h-[480px]"
          style={{
            background:
              "radial-gradient(55% 50% at 50% 0%, color-mix(in srgb, var(--color-accent) 18%, transparent), transparent 70%)",
          }}
        />
        <section aria-label="Introduction" className="pt-36 pb-14 px-6">
          <div className="max-w-2xl mx-auto text-center">
            <h1 className={`${outfit} text-4xl md:text-5xl font-extrabold tracking-tight mb-5 text-[var(--color-text)]`}>
              Your meetings, in your AI apps
            </h1>
            <p className="text-lg text-[var(--color-text-secondary)]">
              Nootle records and transcribes meetings on your Mac. Its MCP server lets Claude, ChatGPT and Cursor read
              the ones you share.
            </p>
          </div>
        </section>

        <section aria-label="Setup" className="pb-20 px-6">
          <ol className="max-w-2xl mx-auto space-y-12">
            <Step n={1} title="Install Nootle for Mac">
              <DownloadButton />
            </Step>
            <Step n={2} title="Create a connector key">
              <p className="text-[var(--color-text-secondary)]">
                In Nootle, Settings → Integrations → <strong className="text-[var(--color-text)]">AI connector</strong>.
                Then tick <strong className="text-[var(--color-text)]">Let AI connectors read this</strong> when you share a
                meeting, or turn on <strong className="text-[var(--color-text)]">Share all meetings</strong>. The
                connector is part of <a href="/pricing" className={linkClass}>Nootle Pro</a>, free for 14 days.
              </p>
            </Step>
            <Step n={3} title="Add Nootle to your AI app">
              <CopyField value={MCP_URL} label="Copy server URL" />
              <dl className="divide-y divide-[var(--color-border)] rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)]">
                {clients.map(({ name, how }) => (
                  <div key={name} className="grid sm:grid-cols-[8rem_1fr] gap-2 sm:gap-4 px-5 py-4 items-center">
                    <dt className={`${outfit} font-semibold text-[var(--color-text)]`}>{name}</dt>
                    <dd className="text-sm text-[var(--color-text-secondary)] leading-relaxed min-w-0">{how}</dd>
                  </div>
                ))}
              </dl>
              <p className="text-[var(--color-text-secondary)]">When it asks you to sign in, click <strong className="text-[var(--color-text)]">Open Nootle to connect</strong>.</p>
            </Step>
          </ol>
        </section>

        <section aria-labelledby="tools-heading" className="py-20 px-6 bg-[var(--color-surface)]">
          <div className="max-w-2xl mx-auto">
            <h2 id="tools-heading" className={`${outfit} text-3xl font-bold mb-8 text-[var(--color-text)]`}>
              Tools
            </h2>
            <ul className="space-y-5">
              {TOOLS.map((tool) => (
                <li key={tool.name}>
                  <code className="font-mono text-sm text-[var(--color-accent)]">{tool.name}</code>
                  <p className="text-[var(--color-text-secondary)] mt-1">{tool.description}</p>
                </li>
              ))}
            </ul>
            <p className="mt-10 text-[var(--color-text-secondary)]">
              Read-only. Notes stay encrypted on nootle.ai and are only decrypted in memory to answer your AI app.{" "}
              <a href="/privacy#ai-connector" className={linkClass}>
                Privacy
              </a>
              {" · "}
              <a href="https://github.com/michellemayes/nootle" className={linkClass}>
                Source
              </a>
              {" · "}
              <a href="https://github.com/michellemayes/nootle/issues" className={linkClass}>
                Support
              </a>
            </p>
            <p className="mt-4 text-[var(--color-text-secondary)]">
              Agents on your Mac can use the full local server, which also edits notes and sets up workflows:{" "}
              <a href="https://github.com/michellemayes/nootle/blob/main/docs/cli.md#mcp-server" className={linkClass}>
                local MCP
              </a>
              .
            </p>
          </div>
        </section>
      </main>
      <SiteFooter />
    </>
  );
}
