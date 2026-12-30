import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { blobKV, memoryKV } from "@/lib/kv";
import { connectors } from "@/lib/shares";

Object.assign(blobKV, memoryKV());

describe("sealed blobs", () => {
  it("refuse a replace that another write got to first", async () => {
    const sealed = { iv: "a".repeat(16), ciphertext: "b".repeat(40) };
    const { id } = await connectors.create(sealed);
    const read = (await connectors.readVersioned(id))!;
    assert.equal(await connectors.write(id, read.value, read.version, sealed), true);
    assert.equal(await connectors.write(id, read.value, read.version, { ...sealed, ciphertext: "c".repeat(40) }), false);
    assert.equal((await connectors.read(id))!.ciphertext, "b".repeat(40));
  });
});

describe("upload budget", () => {
  it("stops uploads once the day's bytes are used, and starts again the next day", async () => {
    const { claimUpload, DAILY_UPLOAD_BYTES } = await import("@/lib/quota");
    const kv = memoryKV();
    const day = new Date("2026-12-30T12:00:00Z");
    assert.equal(await claimUpload(DAILY_UPLOAD_BYTES - 10, kv, day), true);
    assert.equal(await claimUpload(10, kv, day), true);
    assert.equal(await claimUpload(1, kv, day), false);
    assert.equal(await claimUpload(1, kv, new Date("2026-12-31T00:00:01Z")), true);
  });
});
