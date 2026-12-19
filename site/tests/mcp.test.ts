import assert from "node:assert/strict";
import { createCipheriv, randomBytes } from "node:crypto";
import { describe, it } from "node:test";
import { fetchClientMetadata, isMetadataClientId, type FetchDeps } from "@/lib/client-metadata";
import { blobKV } from "@/lib/kv";
import { handleMcp, PROTOCOL_VERSIONS } from "@/lib/mcp";
import { authorizationServerMetadata, isKnownRedirect } from "@/lib/oauth";

const store = new Map<string, unknown>();
blobKV.get = async <T,>(key: string) => (store.get(key) as T) ?? null;

const newId = () => randomBytes(16).toString("base64url");
const newKey = () => randomBytes(32).toString("base64url");

function seal(plaintext: string, key: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", Buffer.from(key, "base64url"), iv);
  const data = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final(), cipher.getAuthTag()]);
  return { iv: iv.toString("base64url"), ciphertext: data.toString("base64url") };
}

const meeting = { id: newId(), key: newKey(), title: "Planning", date: "2026-12-01T15:00:00Z" };
store.set(`shares/${meeting.id}.json`, { ...seal("# Planning\n\nShip the MCP update.", meeting.key), tokenHash: "x" });
const therapy = { id: newId(), key: newKey(), title: "Therapy", date: "2026-11-30T15:00:00Z", labels: ["Personal"] };
store.set(`shares/${therapy.id}.json`, { ...seal("# Therapy\n\nShip less, sleep more.", therapy.key), tokenHash: "x" });
const connectorId = newId();
const connectorKey = newKey();
store.set(`connectors/${connectorId}.json`, {
  ...seal(JSON.stringify({ meetings: [meeting, therapy] }), connectorKey),
  tokenHash: "x",
});
const credential = `${connectorId}.${connectorKey}`;

const MODERN = "2026-07-28";
const meta = (version = MODERN) => ({
  "io.modelcontextprotocol/protocolVersion": version,
  "io.modelcontextprotocol/clientCapabilities": {},
  "io.modelcontextprotocol/clientInfo": { name: "test", version: "1" },
});

function post(body: unknown, headers: Record<string, string> = {}) {
  return new Request("https://nootle.ai/mcp", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${credential}`, ...headers },
    body: JSON.stringify(body),
  });
}

function modern(method: string, params: Record<string, unknown> = {}, headers: Record<string, string> = {}) {
  const name: Record<string, string> = typeof params.name === "string" ? { "mcp-name": params.name } : {};
  return post(
    { jsonrpc: "2.0", id: 1, method, params: { ...params, _meta: meta() } },
    { "mcp-protocol-version": MODERN, "mcp-method": method, ...name, ...headers },
  );
}

async function call(request: Request, pathCredential?: string) {
  const response = await handleMcp(request, pathCredential);
  return { status: response.status, body: response.status === 202 ? null : await response.json() };
}

describe("MCP 2026-07-28 (stateless)", () => {
  it("advertises every supported version in server/discover", async () => {
    const { status, body } = await call(modern("server/discover"));
    assert.equal(status, 200);
    assert.equal(body.result.resultType, "complete");
    assert.deepEqual(body.result.supportedVersions, PROTOCOL_VERSIONS);
    assert.equal(body.result.supportedVersions[0], MODERN);
    assert.deepEqual(body.result.capabilities, { tools: {} });
    assert.equal(body.result._meta["io.modelcontextprotocol/serverInfo"].name, "nootle");
    assert.equal(body.result.cacheScope, "public");
    assert.ok(body.result.ttlMs > 0);
  });

  it("lists tools with caching hints and no handshake", async () => {
    const { body } = await call(modern("tools/list"));
    assert.equal(body.result.resultType, "complete");
    assert.ok(body.result.tools.some((t: { name: string }) => t.name === "get_shared_meeting"));
    assert.equal(body.result.cacheScope, "public");
  });

  it("calls a tool", async () => {
    const { body } = await call(modern("tools/call", { name: "get_shared_meeting", arguments: { id: meeting.id } }));
    assert.equal(body.result.resultType, "complete");
    assert.match(body.result.content[0].text, /Ship the MCP update/);
  });

  it("filters meetings by label", async () => {
    const titles = async (name: string, args: Record<string, unknown>) => {
      const { body } = await call(modern("tools/call", { name, arguments: args }));
      return (JSON.parse(body.result.content[0].text) as { title: string }[]).map((m) => m.title);
    };
    assert.deepEqual(await titles("list_shared_meetings", {}), ["Planning", "Therapy"]);
    assert.deepEqual(await titles("list_shared_meetings", { exclude_labels: ["personal"] }), ["Planning"]);
    assert.deepEqual(await titles("list_shared_meetings", { labels: "Personal" }), ["Therapy"]);
    assert.deepEqual(await titles("search_shared_meetings", { query: "ship" }), ["Planning", "Therapy"]);
    assert.deepEqual(await titles("search_shared_meetings", { query: "ship", exclude_labels: ["Personal"] }), ["Planning"]);
  });

  it("accepts a base64-encoded Mcp-Name", async () => {
    const encoded = `=?base64?${Buffer.from("list_shared_meetings").toString("base64")}?=`;
    const { status } = await call(modern("tools/call", { name: "list_shared_meetings" }, { "mcp-name": encoded }));
    assert.equal(status, 200);
  });

  it("works at an old connector link", async () => {
    const request = modern("tools/list", {}, { authorization: "" });
    const { status } = await call(request, credential);
    assert.equal(status, 200);
  });

  it("rejects an unsupported version with the supported list", async () => {
    const request = post(
      { jsonrpc: "2.0", id: 7, method: "tools/list", params: { _meta: meta("1900-01-01") } },
      { "mcp-protocol-version": "1900-01-01", "mcp-method": "tools/list" },
    );
    const { status, body } = await call(request);
    assert.equal(status, 400);
    assert.equal(body.error.code, -32022);
    assert.deepEqual(body.error.data, { supported: PROTOCOL_VERSIONS, requested: "1900-01-01" });
  });

  it("rejects headers that don't match the body", async () => {
    const cases: Record<string, string>[] = [
      { "mcp-protocol-version": "" },
      { "mcp-method": "tools/list" },
      { "mcp-name": "read_share_link" },
    ];
    for (const headers of cases) {
      const { status, body } = await call(modern("tools/call", { name: "list_shared_meetings" }, headers));
      assert.equal(status, 400, JSON.stringify(headers));
      assert.equal(body.error.code, -32020);
    }
  });

  it("requires client capabilities in _meta", async () => {
    const request = post(
      { jsonrpc: "2.0", id: 1, method: "tools/list", params: { _meta: { "io.modelcontextprotocol/protocolVersion": MODERN } } },
      { "mcp-protocol-version": MODERN, "mcp-method": "tools/list" },
    );
    const { status, body } = await call(request);
    assert.equal(status, 400);
    assert.equal(body.error.code, -32602);
  });

  it("answers removed methods with 404", async () => {
    for (const method of ["ping", "initialize"]) {
      const { status, body } = await call(modern(method));
      assert.equal(status, 404);
      assert.equal(body.error.code, -32601);
    }
  });

  it("rejects a 2026-07-28 header without _meta", async () => {
    const request = post({ jsonrpc: "2.0", id: 1, method: "tools/list" }, { "mcp-protocol-version": MODERN });
    const { status, body } = await call(request);
    assert.equal(status, 400);
    assert.equal(body.error.code, -32602);
  });
});

describe("MCP 2025-11-25 and earlier (handshake)", () => {
  const initialize = (protocolVersion: string) =>
    post({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion, capabilities: {}, clientInfo: { name: "t", version: "1" } } });

  it("negotiates the version the client asks for", async () => {
    for (const version of ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"]) {
      const { body } = await call(initialize(version));
      assert.equal(body.result.protocolVersion, version);
      assert.equal(body.result.resultType, undefined);
    }
  });

  it("offers its newest handshake version for one it doesn't know", async () => {
    for (const version of ["2026-07-28", "2099-01-01"]) {
      const { body } = await call(initialize(version));
      assert.equal(body.result.protocolVersion, "2025-11-25");
    }
  });

  it("still serves ping, tools and notifications", async () => {
    const headers = { "mcp-protocol-version": "2025-11-25" };
    assert.deepEqual((await call(post({ jsonrpc: "2.0", id: 2, method: "ping" }, headers))).body.result, {});
    const { body } = await call(post({ jsonrpc: "2.0", id: 3, method: "tools/list" }, headers));
    assert.equal(body.result.tools.length, 4);
    assert.equal((await call(post({ jsonrpc: "2.0", method: "notifications/initialized" }))).status, 202);
  });

  it("filters meetings by label", async () => {
    const params = { name: "list_shared_meetings", arguments: { exclude_labels: ["Personal"] } };
    const request = post({ jsonrpc: "2.0", id: 4, method: "tools/call", params }, { "mcp-protocol-version": "2025-11-25" });
    const { body } = await call(request);
    assert.deepEqual(JSON.parse(body.result.content[0].text).map((m: { title: string }) => m.title), ["Planning"]);
  });

  it("treats a request without a version header as 2025-03-26", async () => {
    const { status } = await call(post({ jsonrpc: "2.0", id: 3, method: "tools/list" }));
    assert.equal(status, 200);
  });

  it("rejects an unknown version header", async () => {
    const request = post({ jsonrpc: "2.0", id: 3, method: "tools/list" }, { "mcp-protocol-version": "2025-01-01" });
    const { status, body } = await call(request);
    assert.equal(status, 400);
    assert.equal(body.error.code, -32022);
  });
});

describe("MCP transport", () => {
  it("rejects foreign browser origins", async () => {
    assert.equal((await call(modern("tools/list", {}, { origin: "http://evil.example" }))).status, 403);
    assert.equal((await call(modern("tools/list", {}, { origin: "https://claude.ai" }))).status, 200);
    assert.equal((await call(modern("tools/list", {}, { origin: "http://localhost:6274" }))).status, 200);
  });

  it("points unauthenticated clients at sign-in", async () => {
    const response = await handleMcp(modern("server/discover", {}, { authorization: "" }));
    assert.equal(response.status, 401);
    assert.match(response.headers.get("www-authenticate") ?? "", /resource_metadata=/);
  });
});

describe("OAuth client ID metadata documents", () => {
  const url = "https://client.example/oauth/metadata.json";
  const isRedirect = (uri: unknown) => typeof uri === "string" && uri.startsWith("https://");
  const deps = (doc: unknown, address = "93.184.216.34", headers: Record<string, string> = {}): FetchDeps => ({
    fetch: (async () => new Response(JSON.stringify(doc), { headers })) as typeof fetch,
    lookup: async () => [{ address }],
    now: () => Date.now(),
  });
  const doc = { client_id: url, client_name: "Example", redirect_uris: ["https://client.example/cb"] };

  it("is advertised with the iss parameter", () => {
    const metadata = authorizationServerMetadata("https://nootle.ai");
    assert.equal(metadata.client_id_metadata_document_supported, true);
    assert.equal(metadata.authorization_response_iss_parameter_supported, true);
  });

  it("recognizes only https URLs with a path", () => {
    assert.ok(isMetadataClientId(url));
    for (const id of ["http://client.example/x", "https://client.example/", "https://u:p@client.example/x", "https://client.example/x#f", "https://client.example/a/../b", "sealed.token"]) {
      assert.equal(isMetadataClientId(id), false, id);
    }
  });

  it("reads the client's name and redirect URIs", async () => {
    assert.deepEqual(await fetchClientMetadata(url, isRedirect, deps(doc, "93.184.216.34", { "cache-control": "no-store" })), {
      name: "Example",
      redirect_uris: ["https://client.example/cb"],
    });
  });

  it("rejects a document for another URL or without redirect URIs", async () => {
    assert.equal(await fetchClientMetadata(url + "?x", isRedirect, deps(doc)), null);
    assert.equal(await fetchClientMetadata(url, isRedirect, deps({ ...doc, redirect_uris: ["http://evil.example/cb"] }, "93.184.216.35", { "cache-control": "no-store" })), null);
  });

  it("won't fetch from private addresses", async () => {
    for (const address of ["127.0.0.1", "10.1.2.3", "169.254.169.254", "::1", "fd00::1", "::ffff:192.168.0.1"]) {
      assert.equal(await fetchClientMetadata("https://internal.example/meta.json", isRedirect, deps(doc, address)), null, address);
    }
  });
});

describe("OAuth consent", () => {
  it("recognises only this machine and the AI apps people commonly connect", () => {
    for (const uri of ["https://claude.ai/api/mcp/auth_callback", "https://chatgpt.com/connector/oauth/x", "http://localhost:33418/callback", "http://127.0.0.1:9/cb"]) {
      assert.equal(isKnownRedirect(uri), true, uri);
    }
    for (const uri of ["https://claude.ai.evil.example/cb", "https://evil.example/claude.ai", "https://notclaude.ai/cb"]) {
      assert.equal(isKnownRedirect(uri), false, uri);
    }
  });
});
