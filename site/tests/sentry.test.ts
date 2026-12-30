import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ErrorEvent } from "@sentry/nextjs";
import { scrubEvent } from "@/lib/sentry";

describe("scrubEvent", () => {
  it("drops request contexts that copy the raw path, keeping runtime ones", () => {
    const event = {
      type: undefined,
      request: { url: "https://nootle.ai/mcp/abc.secretkey?x=1", method: "POST" },
      transaction: "POST /mcp/abc.secretkey",
      contexts: {
        nextjs: { request_path: "/mcp/abc.secretkey", router_kind: "App Router" },
        runtime: { name: "node" },
      },
      extra: { url: "/mcp/abc.secretkey" },
    } as unknown as ErrorEvent;
    const out = scrubEvent(event)!;
    assert.equal(JSON.stringify(out).includes("secretkey"), false);
    assert.deepEqual(Object.keys(out.contexts ?? {}), ["runtime"]);
    assert.equal(out.request?.url, "https://nootle.ai/mcp/[credential]");
  });

  it("drops events from share pages", () => {
    const event = { type: undefined, request: { url: "https://nootle.ai/s/abc" } } as unknown as ErrorEvent;
    assert.equal(scrubEvent(event), null);
  });
});
