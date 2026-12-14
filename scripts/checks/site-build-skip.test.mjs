import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { test } from "node:test";
import { read, repoRoot, trackedFiles } from "./lib.mjs";

const { ignoreCommand } = JSON.parse(read("site/vercel.json"));

test("Vercel skips site builds when nothing under site/ changed", () => {
  assert.match(ignoreCommand ?? "", /git diff --quiet .* -- \.$/);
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

test("ignore step skips an unchanged site and builds when it cannot compare", () => {
  const run = (base) => {
    try {
      execFileSync("bash", ["-c", ignoreCommand], {
        cwd: path.join(repoRoot, "site"),
        env: { ...process.env, VERCEL_GIT_PREVIOUS_SHA: base },
        stdio: "ignore",
      });
      return "skip";
    } catch {
      return "build";
    }
  };
  const head = execFileSync("git", ["rev-parse", "HEAD"], { cwd: repoRoot, encoding: "utf8" }).trim();
  assert.equal(run(head), "skip");
  assert.equal(run("0000000000000000000000000000000000000000"), "build");
});
