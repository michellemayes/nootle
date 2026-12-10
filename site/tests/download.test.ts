import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { RELEASES_URL, latestRelease } from "@/lib/download";

const respond = (body: unknown, status = 200) => async () => new Response(JSON.stringify(body), { status });

describe("latestRelease", () => {
  it("points at the DMG named for the latest version", async () => {
    assert.deepEqual(await latestRelease(respond({ version: "0.60.0" })), {
      url: `${RELEASES_URL}/download/v0.60.0/Nootle_0.60.0_aarch64.dmg`,
      version: "0.60.0",
    });
  });

  it("falls back to the releases page when latest.json is missing, odd or unreachable", async () => {
    assert.deepEqual(await latestRelease(respond({ version: "0.60.0" }, 404)), { url: RELEASES_URL });
    assert.deepEqual(await latestRelease(respond({ version: "../evil" })), { url: RELEASES_URL });
    assert.deepEqual(await latestRelease(respond({})), { url: RELEASES_URL });
    assert.deepEqual(
      await latestRelease(async () => {
        throw new Error("offline");
      }),
      { url: RELEASES_URL },
    );
  });
});
