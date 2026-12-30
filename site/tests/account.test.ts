import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { accountStore } from "@/lib/account/store";
import { isRevoked } from "@/lib/account/types";
import { memoryKV } from "@/lib/kv";

const NOW = Date.parse("2026-12-30T12:00:00Z");

describe("sign-in emails", () => {
  it("signs in once per link", async () => {
    const store = accountStore(memoryKV());
    const nonce = "n".repeat(22);
    assert.equal(await store.useMagicLink(nonce), true);
    assert.equal(await store.useMagicLink(nonce), false);
    assert.equal(await store.useMagicLink(undefined), false);
  });

  it("lets one of two parallel requests through the cooldown", async () => {
    const store = accountStore(memoryKV());
    const waits = await Promise.all([store.claimMagicLink("a@example.com", NOW), store.claimMagicLink("a@example.com", NOW)]);
    assert.deepEqual(waits.filter((w) => w === 0).length, 1);
  });

  it("caps each address at 10 an hour whoever asks", async () => {
    const store = accountStore(memoryKV());
    for (let i = 0; i < 10; i++) assert.equal(await store.claimMagicLink("a@example.com", NOW + i * 31_000), 0);
    assert.ok((await store.claimMagicLink("a@example.com", NOW + 10 * 31_000)) > 30_000);
    assert.equal(await store.claimMagicLink("a@example.com", NOW + 61 * 60_000), 0);
  });
});

describe("account writes", () => {
  it("a stale copy saved later can't undo signing every Mac out", async () => {
    const store = accountStore(memoryKV());
    const account = await store.createAccount({ email: "a@example.com" });
    const stale = structuredClone(account);
    await store.updateAccount(account.id, (a) => {
      a.deviceVersion += 1;
      a.revokedSessions = [{ id: "s1", until: null }];
    });
    stale.plan = { tier: "pro", interval: "monthly", status: "active" };
    await store.saveAccount(stale);
    const saved = (await store.getAccount(account.id))!;
    assert.equal(saved.deviceVersion, 2);
    assert.equal(saved.plan.tier, "pro");
    assert.ok(isRevoked(saved, "s1", NOW));
  });

  it("a revoked session stays refused until its grant would have expired", () => {
    const account = { revokedSessions: [{ id: "s", until: NOW + 1000 }] } as Parameters<typeof isRevoked>[0];
    assert.ok(isRevoked(account, "s", NOW));
    assert.ok(!isRevoked(account, "s", NOW + 2000));
    assert.ok(!isRevoked(account, undefined, NOW));
  });
});
