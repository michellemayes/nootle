import assert from "node:assert/strict";
import { test } from "node:test";
import { read } from "./lib.mjs";

const routes = [...read("src/App.tsx").matchAll(/<Route\s+path="([^"]+)"/g)].map((m) => m[1]);
const checked = [...read("scripts/screenshots/layout-check.mjs").matchAll(/route:\s*"([^"]+)"/g)].map((m) => m[1]);

const covers = (pattern, route) =>
  new RegExp(`^${pattern.replace(/:[^/]+/g, "[^/]+")}$`).test(route.split("?")[0]);

test("App.tsx has routes", () => assert.ok(routes.length > 0));

for (const route of routes) {
  test(`layout check covers ${route}`, () => {
    assert.ok(
      checked.some((c) => covers(route, c)),
      `add a page for ${route} to PAGES in scripts/screenshots/layout-check.mjs`,
    );
  });
}
