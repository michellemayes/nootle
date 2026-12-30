import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { analyticsLocation, isPrivatePage } from "@/lib/share-page";

describe("analytics", () => {
  it("skips every page whose URL carries a secret", () => {
    for (const path of ["/s/abc", "/oauth/authorize", "/signin/app", "/signin/check-email"]) assert.ok(isPrivatePage(path), path);
    for (const path of ["/", "/signin", "/pricing"]) assert.ok(!isPrivatePage(path), path);
  });

  it("keeps only campaign tags from the query", () => {
    assert.equal(
      analyticsLocation(new URL("https://nootle.ai/signin?app=1&state=secret&utm_source=x&email=a%40b.c")),
      "https://nootle.ai/signin?utm_source=x",
    );
    assert.equal(analyticsLocation(new URL("https://nootle.ai/pricing")), "https://nootle.ai/pricing");
  });
});
