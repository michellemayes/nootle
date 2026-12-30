import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { describe, it } from "node:test";
import { memoryKV } from "@/lib/kv";

process.env.OAUTH_SECRET ??= "test-oauth-secret";
const { approve, exchange } = await import("@/lib/oauth");

const verifier = "v".repeat(43);
const request = {
  client_id: "client-1",
  client_name: "Client",
  redirect_uri: "https://claude.ai/api/mcp/auth_callback",
  code_challenge: createHash("sha256").update(verifier).digest("base64url"),
};

async function signIn(kv = memoryKV()) {
  const code = new URL(approve(request, "abc.key", "https://nootle.ai")).searchParams.get("code")!;
  const form = new URLSearchParams({ grant_type: "authorization_code", code, code_verifier: verifier, ...request });
  const result = await exchange(form, kv);
  assert.ok("refresh_token" in result);
  return { kv, refresh: result.refresh_token };
}

const refreshWith = (token: string, kv: ReturnType<typeof memoryKV>) =>
  exchange(new URLSearchParams({ grant_type: "refresh_token", refresh_token: token, client_id: "client-1" }), kv);

describe("refresh tokens", () => {
  it("work once, and a reused one ends the sign-in", async () => {
    const { kv, refresh: first } = await signIn();
    const second = await refreshWith(first, kv);
    assert.ok("refresh_token" in second);
    const third = await refreshWith(second.refresh_token, kv);
    assert.ok("refresh_token" in third);

    assert.deepEqual(await refreshWith(first, kv), { error: "invalid_grant", error_description: "Sign in again" });
    assert.ok("error" in (await refreshWith(third.refresh_token, kv)));
  });

  it("keep separate sign-ins apart", async () => {
    const kv = memoryKV();
    const a = await signIn(kv);
    const b = await signIn(kv);
    await refreshWith(a.refresh, kv);
    await refreshWith(a.refresh, kv);
    assert.ok("refresh_token" in (await refreshWith(b.refresh, kv)));
  });
});
