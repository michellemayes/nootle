import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { test } from "node:test";
import { read, repoRoot, trackedFiles } from "./lib.mjs";

const { ignoreCommand } = JSON.parse(read("site/vercel.json"));

test("Vercel skips site builds when nothing under site/ changed", () => {
  assert.match(ignoreCommand ?? "", /git diff --quiet .* -- \. \|\| exit 1$/);
});

test("site code imports nothing from outside site/", () => {
  const site = path.join(repoRoot, "site");
  const escapes = trackedFiles("site/*.ts", "site/*.tsx", "site/*.mjs", "site/*.js", "site/*.css").flatMap((file) =>
    [...read(file).matchAll(/(?:from\s+|import\s*\(\s*|require\(\s*|@import\s+)["'](\.{1,2}\/[^"']*)["']/g)]
      .map((m) => path.resolve(path.dirname(path.join(repoRoot, file)), m[1]))
      .filter((target) => !target.startsWith(site + path.sep))
      .map((target) => `${file} -> ${path.relative(repoRoot, target)}`),
  );
  assert.deepEqual(escapes, [], "the ignore step only watches site/, so the site must not depend on files outside it");
});

// Vercel skips on exit 0, builds on exit 1 and fails the deployment on any
// other code, such as git's 128 for a base commit a force-push removed.
test("ignore step skips an unchanged site and builds when it cannot compare", () => {
  const run = (base) => {
    try {
      execFileSync("sh", ["-c", ignoreCommand], {
        cwd: path.join(repoRoot, "site"),
        env: { ...process.env, VERCEL_GIT_PREVIOUS_SHA: base },
        stdio: "ignore",
      });
      return 0;
    } catch (e) {
      return e.status;
    }
  };
  const head = execFileSync("git", ["rev-parse", "HEAD"], { cwd: repoRoot, encoding: "utf8" }).trim();
  assert.equal(run(head), 0);
  assert.equal(run("0000000000000000000000000000000000000000"), 1);
  assert.equal(run("9e5e093da6a1ef44097429f2523adb7a013cd8e3"), 1);
});
