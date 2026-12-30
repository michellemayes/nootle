/**
 * Old-style connector links, `/mcp/<id>.<key>`, put the key in the URL, where
 * request logs keep it. They're retired: the client reconnects at /mcp.
 */
const gone = () =>
  Response.json(
    { error: "This connector link is retired. Connect your AI app to https://nootle.ai/mcp and sign in again." },
    { status: 410, headers: { "Cache-Control": "no-store" } },
  );

export const GET = gone;
export const POST = gone;
export const DELETE = gone;
