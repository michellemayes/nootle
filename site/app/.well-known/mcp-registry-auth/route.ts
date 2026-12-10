/** Proves to the MCP Registry (registry.modelcontextprotocol.io) that nootle.ai publishes the ai.nootle/* servers. */
export const GET = () =>
  new Response("v=MCPv1; k=ed25519; p=dJaiOXn5Mzopqybl9/Nu5tCRW2B6uDYE9Cp7W+w+fkE=\n", {
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
