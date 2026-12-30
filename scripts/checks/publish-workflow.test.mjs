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

// The release job merges its changelog and cask PR straight away, so PR
// workflows that would start on it only fail once the PR is gone.
test("pull request workflows skip the release job's changelog and cask PR", () => {
  const bump = /git add CHANGELOG\.md Casks\/nootle\.rb\n/;
  assert.match(read(".github/workflows/publish.yml"), bump);
  const runOnBump = trackedFiles(".github/workflows/*.yml").filter((file) => {
    const pr = read(file).match(/^  pull_request:\n((?: {4}.*\n)*)/m);
    return pr && !pr[1].includes('paths-ignore: ["CHANGELOG.md", "Casks/**"]');
  });
  assert.deepEqual(runOnBump, []);
});
