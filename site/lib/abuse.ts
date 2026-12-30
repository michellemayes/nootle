// What stands between nootle.ai's open endpoints and someone hammering them:
// a per-address request cap, and a Sentry warning when a cap or a check that
// only an attacker should fail is hit, which the "Security signals" alert
// rule watches.
//
// The counts live in this server instance's memory, so a cap is per instance
// and resets on a cold start. That stops a script in a loop; a distributed
// flood is the Vercel Firewall's job.

import * as Sentry from "@sentry/nextjs";

export const LIMITS = {
  /** Sharing every meeting uploads a whole library at once, four at a time. */
  "share-create": { limit: 300, seconds: 5 * 60 },
  "connector-create": { limit: 10, seconds: 60 * 60 },
  "sign-in-email": { limit: 5, seconds: 10 * 60 },
  "oauth-register": { limit: 30, seconds: 10 * 60 },
  /** Each authorize page view with a metadata-URL client id fetches that URL. */
  "oauth-client-fetch": { limit: 30, seconds: 10 * 60 },
} as const;

export type Limit = keyof typeof LIMITS;

export type SecuritySignal =
  | `rate-limited:${Limit}`
  | "webhook-bad-signature"
  | "share-forbidden"
  | "connector-bad-key"
  | "mcp-bad-credential"
  | "upload-quota";

const MAX_TRACKED = 10_000;
const windows = new Map<string, { count: number; resets: number }>();

/** Vercel sets x-real-ip to the caller's address; a client can't forge it. */
const rawAddress = (request: Request) =>
  request.headers.get("x-real-ip") ?? request.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? "unknown";

/**
 * One caller's key. An IPv6 caller usually holds a whole /64, so it's keyed
 * by that prefix rather than by an address it can change at will.
 */
export function clientKey(request: Request): string {
  const address = rawAddress(request);
  if (!address.includes(":")) return address;
  const [head, tail = ""] = address.toLowerCase().split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const groups = address.includes("::") ? [...left, ...Array(8 - left.length - right.length).fill("0"), ...right] : left;
  return `${groups.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, "")).join(":")}::/64`;
}

/** Drops windows that have ended, then the oldest, so a flood of new callers can't wipe everyone's count. */
function makeRoom(now: number) {
  for (const [key, w] of windows) if (w.resets <= now) windows.delete(key);
  while (windows.size >= MAX_TRACKED) windows.delete(windows.keys().next().value!);
}

/** A 429 when this caller has used up `name`'s allowance, else null. */
export function overLimit(request: Request, name: Limit, now = Date.now()): Response | null {
  const { limit, seconds } = LIMITS[name];
  const key = `${name}:${clientKey(request)}`;
  let window = windows.get(key);
  if (!window || window.resets <= now) {
    windows.delete(key);
    if (windows.size >= MAX_TRACKED) makeRoom(now);
    window = { count: 0, resets: now + seconds * 1000 };
    windows.set(key, window);
  }
  window.count += 1;
  if (window.count <= limit) return null;
  reportSignal(`rate-limited:${name}`, now);
  return Response.json(
    { error: "Too many requests. Try again later." },
    { status: 429, headers: { "Retry-After": String(Math.ceil((window.resets - now) / 1000)) } },
  );
}

const SIGNAL_EVERY_MS = 60_000;
/** Sent as an event, not captureMessage: that attaches a stack and Sentry titles the issue "reportSignal". */
export const signalEvent = (signal: SecuritySignal) => ({
  message: `Security signal: ${signal}`,
  level: "warning" as const,
  tags: { security: signal },
  fingerprint: ["security-signal", signal],
});
const toSentry = (signal: SecuritySignal) => void Sentry.captureEvent(signalEvent(signal));
let send: (signal: SecuritySignal) => void = toSentry;
const lastReported = new Map<SecuritySignal, number>();

/**
 * Tells Sentry something an attacker would cause happened, at most once a
 * minute per kind so a flood can't spend the event quota. Carries no address,
 * key or id: the alert is about the rate, and the request logs have the rest.
 */
export function reportSignal(signal: SecuritySignal, now = Date.now()): void {
  if (now - (lastReported.get(signal) ?? -Infinity) < SIGNAL_EVERY_MS) return;
  lastReported.set(signal, now);
  send(signal);
}

export function resetForTests(spy: (signal: SecuritySignal) => void = toSentry): void {
  windows.clear();
  lastReported.clear();
  send = spy;
}
