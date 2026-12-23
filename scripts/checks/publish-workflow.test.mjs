import assert from "node:assert/strict";
import { test } from "node:test";
import { read, trackedFiles } from "./lib.mjs";

// Main's ruleset only accepts pull requests, so a direct push fails the job.
test("workflows land changes on main through a pull request", () => {
  const direct = trackedFiles(".github/workflows/*.yml").filter((file) =>
    /git push\b[^\n]*\b(?:HEAD:)?(?:refs\/heads\/)?main\b/.test(read(file)),
  );
  assert.deepEqual(direct, []);
});
