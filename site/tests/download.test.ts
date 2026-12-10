import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { RELEASES_URL, latestDownloadUrl } from "@/lib/download";

const respond = (body: unknown, status = 200) => async () => new Response(JSON.stringify(body), { status });

describe("latestDownloadUrl", () => {
  it("points at the DMG named for the latest version", async () => {
    assert.equal(
      await latestDownloadUrl(respond({ version: "0.60.0" })),
      `${RELEASES_URL}/download/v0.60.0/Nootle_0.60.0_aarch64.dmg`,
    );
  });

  it("falls back to the releases page when latest.json is missing, odd or unreachable", async () => {
    assert.equal(await latestDownloadUrl(respond({ version: "0.60.0" }, 404)), RELEASES_URL);
    assert.equal(await latestDownloadUrl(respond({ version: "../evil" })), RELEASES_URL);
    assert.equal(await latestDownloadUrl(respond({})), RELEASES_URL);
    assert.equal(
      await latestDownloadUrl(async () => {
        throw new Error("offline");
      }),
      RELEASES_URL,
    );
  });
});
