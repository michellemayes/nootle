import { handleMcp, methodNotAllowed } from "@/lib/mcp";

/** The MCP server. Clients sign each person in with OAuth (lib/oauth.ts), then send their token. */
export const POST = (request: Request) => handleMcp(request);
/** A person who opens the server's URL in a browser gets the setup page. */
export const GET = (request: Request) =>
  request.headers.get("accept")?.includes("text/html")
    ? Response.redirect(new URL("/ai-connector", request.url), 307)
    : methodNotAllowed();
export const DELETE = methodNotAllowed;
