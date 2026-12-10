import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { read, repoRoot, trackedFiles } from "./lib.mjs";

const exists = (p) => existsSync(path.join(repoRoot, p));

const files = trackedFiles("*.rs", "*.ts", "*.tsx", "*.mjs", "*.yml", "*.toml", "*.md").filter((f) => f !== "CHANGELOG.md");
const markdown = files.filter((f) => f.endsWith(".md"));

for (const file of markdown) {
  const broken = [...read(file).replace(/```[\s\S]*?```/g, "").matchAll(/\]\(([^)\s]+)\)/g)]
    .map((m) => m[1].split("#")[0])
    .filter((link) => link && !/^[a-z]+:/i.test(link) && !link.startsWith("/"))
    .filter((link) => !exists(path.join(path.dirname(file), decodeURIComponent(link))));
  if (broken.length) test(`${file} links resolve`, () => assert.fail(`broken links: ${broken.join(", ")}`));
}

for (const file of files) {
  const missing = [...read(file).matchAll(/(?<![\w./-])docs\/[\w./-]+\.md/g)].map((m) => m[0]).filter((p) => !exists(p));
  if (missing.length) test(`${file} names docs that exist`, () => assert.fail(`missing: ${[...new Set(missing)].join(", ")}`));
}

test("doc link check scans markdown", () => assert.ok(markdown.length > 0));
