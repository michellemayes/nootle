import { INSTRUCTIONS, LATEST_PROTOCOL_VERSION, PROTOCOL_VERSIONS, SERVER_INFO, TOOLS } from "@/lib/mcp";

/** What /mcp offers, for directories that list servers before signing in (SEP-1649). */
export const GET = (request: Request) => {
  const origin = new URL(request.url).origin;
  return Response.json({
    protocolVersion: LATEST_PROTOCOL_VERSION,
    supportedProtocolVersions: PROTOCOL_VERSIONS,
    serverInfo: SERVER_INFO,
    description: "Read the meetings you share from the Nootle Mac app.",
    iconUrl: `${origin}/nootle-icon.png`,
    documentationUrl: `${origin}/ai-connector`,
    transport: { type: "streamable-http", endpoint: "/mcp" },
    capabilities: { tools: {} },
    authentication: { required: true, schemes: ["oauth2"] },
    instructions: INSTRUCTIONS,
    tools: TOOLS,
    resources: [],
    prompts: [],
  });
};
