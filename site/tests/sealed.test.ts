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
