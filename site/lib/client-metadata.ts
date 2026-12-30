// OAuth Client ID Metadata Documents (draft-ietf-oauth-client-id-metadata-document),
// the way MCP clients identify themselves from protocol 2026-07-28 on: the
// client_id is an https URL whose JSON names the client and its redirect URIs.

import { lookup as dnsLookup } from "node:dns/promises";
import { request as httpsRequest } from "node:https";
import { BlockList, isIP } from "node:net";

export interface ClientMetadata {
  name: string;
  redirect_uris: string[];
}

export interface FetchDeps {
  /** Connects to `address`, the one that was checked, while keeping the URL's host for TLS and Host. */
  fetch: (url: string, init: { headers: Record<string, string>; signal: AbortSignal }, address: string) => Promise<Response>;
  lookup: (hostname: string) => Promise<{ address: string }[]>;
  now: () => number;
}

const MAX_BYTES = 5 * 1024;
const TIMEOUT_MS = 5000;
const MAX_CACHED = 500;
const DEFAULT_TTL_MS = 5 * 60 * 1000;
const MAX_TTL_MS = 24 * 60 * 60 * 1000;

const PRIVATE = new BlockList();
for (const [net, prefix] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16],
  ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["224.0.0.0", 3],
] as const) PRIVATE.addSubnet(net, prefix, "ipv4");
for (const [net, prefix] of [["::", 127], ["fc00::", 7], ["fe80::", 10], ["ff00::", 8]] as const) {
  PRIVATE.addSubnet(net, prefix, "ipv6");
}

const isPrivateAddress = (address: string) => {
  const mapped = address.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i);
  if (mapped) return PRIVATE.check(mapped[1], "ipv4");
  return PRIVATE.check(address, isIP(address) === 6 ? "ipv6" : "ipv4");
};

/** Whether `clientId` is a metadata document URL rather than a client id this server sealed. */
export function isMetadataClientId(clientId: unknown): clientId is string {
  if (typeof clientId !== "string" || !URL.canParse(clientId)) return false;
  const url = new URL(clientId);
  return (
    url.protocol === "https:" &&
    url.pathname !== "/" &&
    !url.hash &&
    !url.username &&
    !url.password &&
    !clientId.split("?")[0].split("/").slice(3).some((segment) => segment === "." || segment === "..")
  );
}

const cache = new Map<string, { expires: number; client: ClientMetadata }>();

function ttl(cacheControl: string | null): number {
  if (!cacheControl) return DEFAULT_TTL_MS;
  if (/no-store|no-cache/i.test(cacheControl)) return 0;
  const maxAge = cacheControl.match(/max-age=(\d+)/i);
  return maxAge ? Math.min(Number(maxAge[1]) * 1000, MAX_TTL_MS) : DEFAULT_TTL_MS;
}

/**
 * GET over https to an address already checked, so a DNS answer that
 * changes between the check and the connection (rebinding) can't send the
 * request to a private address. Redirects are not followed.
 */
function pinnedFetch(
  url: string,
  init: { headers: Record<string, string>; signal: AbortSignal },
  address: string,
): Promise<Response> {
  return new Promise((resolve, reject) => {
    const family = isIP(address);
    const request = httpsRequest(
      url,
      {
        method: "GET",
        headers: init.headers,
        signal: init.signal,
        lookup: (_host, options, callback) =>
          (options as { all?: boolean }).all
            ? (callback as (e: null, a: { address: string; family: number }[]) => void)(null, [{ address, family }])
            : callback(null, address, family),
      },
      (res) => {
        const headers = new Headers();
        for (const [key, value] of Object.entries(res.headers)) {
          if (typeof value === "string") headers.set(key, value);
          else if (Array.isArray(value)) headers.set(key, value.join(", "));
        }
        const status = res.statusCode ?? 502;
        const body = new ReadableStream<Uint8Array>({
          start(controller) {
            res.on("data", (chunk: Buffer) => controller.enqueue(new Uint8Array(chunk)));
            res.on("end", () => controller.close());
            res.on("error", (e) => controller.error(e));
          },
          cancel() {
            res.destroy();
          },
        });
        const noBody = [101, 204, 205, 304].includes(status) || (status >= 300 && status < 400);
        resolve(new Response(noBody ? null : body, { status, headers }));
      },
    );
    request.on("error", reject);
    request.end();
  });
}

async function readCapped(response: Response): Promise<string | null> {
  const reader = response.body?.getReader();
  if (!reader) return null;
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BYTES) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

/**
 * The client a metadata document URL describes, or null when it can't be
 * fetched or doesn't hold a valid document for exactly that URL.
 */
export async function fetchClientMetadata(
  clientId: string,
  isRedirectUri: (uri: unknown) => boolean,
  deps: FetchDeps = { fetch: pinnedFetch, lookup: (host) => dnsLookup(host, { all: true }), now: Date.now },
): Promise<ClientMetadata | null> {
  if (!isMetadataClientId(clientId)) return null;
  const cached = cache.get(clientId);
  if (cached && cached.expires > deps.now()) return cached.client;

  const { hostname } = new URL(clientId);
  const host = hostname.replace(/^\[|\]$/g, "");
  try {
    const addresses = isIP(host) ? [{ address: host }] : await deps.lookup(host);
    if (addresses.length === 0 || addresses.some(({ address }) => isPrivateAddress(address))) return null;

    const response = await deps.fetch(
      clientId,
      { headers: { accept: "application/json" }, signal: AbortSignal.timeout(TIMEOUT_MS) },
      addresses[0].address,
    );
    if (!response.ok) return null;
    const body = await readCapped(response);
    const doc = body && (JSON.parse(body) as Record<string, unknown>);
    if (!doc || typeof doc !== "object" || Array.isArray(doc)) return null;
    const { client_id, client_name, redirect_uris } = doc;
    if (
      client_id !== clientId ||
      typeof client_name !== "string" ||
      !Array.isArray(redirect_uris) ||
      redirect_uris.length === 0 ||
      !redirect_uris.every(isRedirectUri)
    ) {
      return null;
    }
    const client = { name: client_name.slice(0, 100), redirect_uris: redirect_uris as string[] };
    const keep = ttl(response.headers.get("cache-control"));
    if (cache.size >= MAX_CACHED) cache.clear();
    if (keep > 0) cache.set(clientId, { expires: deps.now() + keep, client });
    return client;
  } catch {
    return null;
  }
}
