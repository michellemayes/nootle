import assert from "node:assert/strict";
import { test } from "node:test";
import { read, trackedFiles } from "./lib.mjs";

// A fixed width or height this large overflows a 300 × 600 window unless it is capped.
const LIMIT_PX = 280;
const FIXED = /(?<![\w-])(w|h)-\[(\d+(?:\.\d+)?)(px|rem)\]/g;

for (const file of trackedFiles("src/**/*.tsx")) {
  const strings = read(file).match(/"[^"\n]*"|`[^`]*`/g) ?? [];
  const offenders = strings.flatMap((s) =>
    [...s.matchAll(FIXED)]
      .filter(([, axis, n, unit]) => Number(n) * (unit === "rem" ? 16 : 1) >= LIMIT_PX)
      .filter(([, axis]) => !new RegExp(`(?<![\\w-])max-${axis}-`).test(s))
      .map(([cls]) => cls),
  );
  if (offenders.length) {
    test(`${file} caps its fixed sizes`, () => {
      assert.fail(`${offenders.join(", ")} needs a max-w-/max-h- in the same class list so it fits a 300 × 600 window`);
    });
  }
}

test("fixed-size check scans the frontend", () => assert.ok(trackedFiles("src/**/*.tsx").length > 0));
