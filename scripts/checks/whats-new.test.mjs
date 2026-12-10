import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { test } from "node:test";
import { read, repoRoot } from "./lib.mjs";

// Every user-facing feature reaches users through What's new, so each feat
// commit needs an entry. The nootle.ai site (feat(site)) isn't in the app.
const FILE = "src/whats-new.json";
const SINCE = "2026-11-10";
const FEAT = /^feat(?!\(site\))(\([^)]*\))?!?:/;
const HINT = `add an entry to ${FILE}, or put the PR number under "skip" with the reason it isn't user-facing`;

const git = (...args) => execFileSync("git", args, { cwd: repoRoot, encoding: "utf8" }).trim();
const tryGit = (...args) => {
  try {
    return git(...args);
  } catch {
    return null;
  }
};

const { entries, skip } = JSON.parse(read(FILE));
const routes = [...read("src/App.tsx").matchAll(/<Route\s+path="([^"]+)"/g)].map((m) => m[1]);

test("entries are well formed", () => {
  assert.ok(entries.length > 0);
  const ids = new Set();
  for (const e of entries) {
    const at = `entry ${JSON.stringify(e.id ?? e.title)}`;
    assert.match(e.id, /^[a-z0-9]+(-[a-z0-9]+)*$/, `${at}: id must be kebab-case`);
    assert.ok(!ids.has(e.id), `${at}: id is used twice`);
    ids.add(e.id);
    assert.match(e.date, /^\d{4}-\d{2}-\d{2}$/, `${at}: date must be YYYY-MM-DD`);
    assert.ok(e.title?.length > 0 && e.title.length <= 60, `${at}: title must be 1-60 characters`);
    assert.ok(e.body?.length > 0 && e.body.length <= 200, `${at}: body must be 1-200 characters`);
    assert.ok(Array.isArray(e.prs) && e.prs.every(Number.isInteger), `${at}: prs must be PR numbers`);
    if (e.to !== undefined) {
      assert.ok(routes.includes(e.to.split("?")[0]), `${at}: "to" must be a route in src/App.tsx`);
    }
  }
});

test("entries are newest first", () => {
  for (let i = 1; i < entries.length; i++) {
    assert.ok(entries[i - 1].date >= entries[i].date, `move ${entries[i].id} above ${entries[i - 1].id}`);
  }
});

const mainRef = tryGit("rev-parse", "--verify", "--quiet", "origin/main") ? "origin/main" : null;
const base = (mainRef && tryGit("merge-base", "HEAD", mainRef)) || "HEAD";

const commits = (range, ...extra) =>
  (git("log", "--format=%H%x09%s", ...extra, range) || "")
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      const [sha, subject] = line.split("\t");
      return { sha, subject };
    });

const touches = (sha) => git("show", "--format=", "--name-only", sha).split("\n").includes(FILE);
const listed = new Set(entries.flatMap((e) => e.prs));

test("every merged feature has an entry", () => {
  const missing = commits(base, "--first-parent", `--since=${SINCE}`)
    .filter((c) => FEAT.test(c.subject))
    .filter((c) => {
      const pr = Number(c.subject.match(/\(#(\d+)\)$/)?.[1]);
      return !(listed.has(pr) || pr in skip || touches(c.sha));
    });
  assert.deepEqual(missing.map((c) => c.subject), [], HINT);
});

test("a branch with a feature adds an entry", (t) => {
  if (base === "HEAD") return t.skip("no origin/main to compare against");
  const feats = commits(`${base}..HEAD`).filter((c) => FEAT.test(c.subject));
  if (feats.length === 0) return;
  const before = tryGit("show", `${base}:${FILE}`);
  const oldIds = new Set(before ? JSON.parse(before).entries.map((e) => e.id) : []);
  const added = entries.filter((e) => !oldIds.has(e.id));
  const skipped = before ? Object.keys(skip).filter((pr) => !(pr in JSON.parse(before).skip)) : Object.keys(skip);
  assert.ok(added.length > 0 || skipped.length > 0, `${feats[0].subject}: ${HINT}`);
});
