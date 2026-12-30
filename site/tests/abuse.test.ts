import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { LIMITS, clientKey, overLimit, reportSignal, resetForTests, signalEvent, type SecuritySignal } from "@/lib/abuse";
import { handleMcp } from "@/lib/mcp";
import { createRoute } from "@/lib/sealed-routes";
import { blobKV } from "@/lib/kv";
import { shares } from "@/lib/shares";

const from = (address: string) =>
  new Request("https://nootle.ai/api/auth/email", { method: "POST", headers: { "x-real-ip": address } });

let signals: SecuritySignal[] = [];
beforeEach(() => {
  signals = [];
  resetForTests((signal) => signals.push(signal));
});

describe("request caps", () => {
  const { limit, seconds } = LIMITS["sign-in-email"];

  it("answers 429 with Retry-After once an address has used its allowance", () => {
    for (let i = 0; i < limit; i++) assert.equal(overLimit(from("203.0.113.7"), "sign-in-email", 1000), null);
    const refused = overLimit(from("203.0.113.7"), "sign-in-email", 1000);
    assert.equal(refused?.status, 429);
    assert.equal(refused?.headers.get("Retry-After"), String(seconds));
    assert.deepEqual(signals, ["rate-limited:sign-in-email"]);
  });

  it("counts each address and each endpoint on its own", () => {
    for (let i = 0; i <= limit; i++) overLimit(from("203.0.113.7"), "sign-in-email", 1000);
    assert.equal(overLimit(from("203.0.113.8"), "sign-in-email", 1000), null);
    assert.equal(overLimit(from("203.0.113.7"), "oauth-register", 1000), null);
  });

  it("keys IPv6 callers by their /64, so rotating addresses inside it doesn't help", () => {
    assert.equal(clientKey(from("2001:db8:1:2::1")), "2001:db8:1:2::/64");
    assert.equal(clientKey(from("2001:0db8:0001:0002:aaaa:bbbb:cccc:dddd")), "2001:db8:1:2::/64");
    assert.equal(clientKey(from("::1")), "0:0:0:0::/64");
    for (let i = 0; i < limit; i++) overLimit(from(`2001:db8:1:2::${i + 1}`), "sign-in-email", 1000);
    assert.equal(overLimit(from("2001:db8:1:2:ffff::9"), "sign-in-email", 1000)?.status, 429);
  });

  it("lets the address back in when the window ends", () => {
    for (let i = 0; i <= limit; i++) overLimit(from("203.0.113.7"), "sign-in-email", 1000);
    assert.equal(overLimit(from("203.0.113.7"), "sign-in-email", 1000 + seconds * 1000), null);
  });

  it("refuses an upload over the cap before reading it", async () => {
    const POST = createRoute(shares, "connector-create");
    const upload = () =>
      new Request("https://nootle.ai/api/connectors", { method: "POST", headers: { "x-real-ip": "203.0.113.9" }, body: "{" });
    for (let i = 0; i < LIMITS["connector-create"].limit; i++) assert.equal((await POST(upload())).status, 400);
    assert.equal((await POST(upload())).status, 429);
  });
});

describe("security signals", () => {
  it("sends a message event Sentry titles by its signal", () => {
    assert.deepEqual(signalEvent("mcp-bad-credential"), {
      message: "Security signal: mcp-bad-credential",
      level: "warning",
      tags: { security: "mcp-bad-credential" },
      fingerprint: ["security-signal", "mcp-bad-credential"],
    });
  });

  it("reports each kind at most once a minute", () => {
    reportSignal("share-forbidden", 0);
    reportSignal("share-forbidden", 59_000);
    reportSignal("webhook-bad-signature", 59_000);
    reportSignal("share-forbidden", 60_000);
    assert.deepEqual(signals, ["share-forbidden", "webhook-bad-signature", "share-forbidden"]);
  });

  it("reports a wrong connector key, but not a client that hasn't signed in yet", async () => {
    blobKV.get = async () => null;
    const call = (authorization?: string) =>
      handleMcp(
        new Request("https://nootle.ai/mcp", {
          method: "POST",
          headers: { "content-type": "application/json", ...(authorization && { authorization }) },
          body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
        }),
      );
    assert.equal((await call()).status, 401);
    assert.deepEqual(signals, []);
    const guess = `${"a".repeat(22)}.${"b".repeat(43)}`;
    assert.equal((await call(`Bearer ${guess}`)).status, 401);
    assert.deepEqual(signals, ["mcp-bad-credential"]);
  });
});
