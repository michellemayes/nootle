import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";

import { CopyButton } from "@/components/CopyButton";
import { SectionHeading } from "@/components/SectionHeading";

interface McpCommand {
  command: string;
  args: string[];
}

const DEFAULT_COMMAND: McpCommand = {
  command: "/Applications/Nootle.app/Contents/MacOS/nootle-cli",
  args: ["mcp"],
};

const REMOTE_MCP_URL = "https://nootle.ai/mcp";
export const GEMINI_REMOTE_COMMAND = `gemini mcp add --transport http --scope user nootle ${REMOTE_MCP_URL}`;

// The command can't change while the app runs, so fetch it once.
let commandPromise: Promise<McpCommand | null> | undefined;

function CodeSnippet({ title, code }: { title: string; code: string }) {
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <SectionHeading>{title}</SectionHeading>
        <CopyButton variant="button" text={code} />
      </div>
      <pre className="overflow-x-auto rounded-lg border bg-muted/50 p-4 font-mono text-xs leading-5">{code}</pre>
    </div>
  );
}

/** The hosted server for cloud AI apps, which reads only meetings shared to AI connectors. */
export function RemoteMcpSetup() {
  return (
    <div className="space-y-4">
      <CodeSnippet title="Server URL" code={REMOTE_MCP_URL} />
      <CodeSnippet title="Claude Code" code={`claude mcp add --transport http nootle ${REMOTE_MCP_URL}`} />
      <CodeSnippet title="Gemini CLI" code={GEMINI_REMOTE_COMMAND} />
    </div>
  );
}

/**
 * MCP client config and the Claude Code and Gemini CLI install commands, filled in with this
 * install's paths. Shown in Settings → About and Help → MCP server.
 */
export function McpSetup() {
  const [mcp, setMcp] = useState(DEFAULT_COMMAND);

  useEffect(() => {
    commandPromise ??= invoke<McpCommand>("get_mcp_command").catch(() => null);
    commandPromise.then((cmd) => cmd && setMcp(cmd));
  }, []);

  const mcpConfig = JSON.stringify(
    { mcpServers: { nootle: { command: mcp.command, args: mcp.args } } },
    null,
    2,
  );
  const claudeCommand = `claude mcp add --scope user nootle -- "${mcp.command}" ${mcp.args.join(" ")}`;
  const geminiCommand = `gemini mcp add --scope user nootle "${mcp.command}" ${mcp.args.join(" ")}`;

  return (
    <div className="space-y-4">
      <CodeSnippet title="Claude Code" code={claudeCommand} />
      <CodeSnippet title="Gemini CLI" code={geminiCommand} />
      <CodeSnippet title="Other MCP clients" code={mcpConfig} />
    </div>
  );
}
