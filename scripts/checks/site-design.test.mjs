import assert from "node:assert/strict";
import { test } from "node:test";
import { read, trackedFiles } from "./lib.mjs";

const BANNED = [
  [/\bbg-clip-text\b|background-clip:\s*text/, "gradient text"],
  [/border-image[^;"]*gradient/, "gradient borders"],
  [/radial-gradient\([^)]*\b1px\b[^)]*\)[\s\S]{0,200}background-size/, "dot-grid backgrounds"],
];

for (const file of trackedFiles("site/app/**", "site/components/**").filter((f) => /\.(tsx?|css)$/.test(f))) {
  const source = read(file);
  const hits = BANNED.filter(([pattern]) => pattern.test(source)).map(([, name]) => name);
  if (hits.length) test(`${file} avoids banned site styles`, () => assert.fail(`${hits.join(", ")} (see site/.impeccable.md)`));
}

test("site design check scans the site", () => assert.ok(trackedFiles("site/components/**").length > 0));
