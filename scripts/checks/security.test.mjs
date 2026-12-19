// Protections from the December 2026 security sweep. Each test names what an
// edit would reopen; change one only with a replacement protection in hand.

import assert from "node:assert/strict";
import { test } from "node:test";
import { read, trackedFiles } from "./lib.mjs";

const directives = (csp) =>
  Object.fromEntries(csp.split(";").map((part) => part.trim().split(/\s+/)).map(([name, ...values]) => [name, values]));

test("the app's pages can only run Nootle's own scripts and call Nootle's own backend", () => {
  const csp = directives(JSON.parse(read("src-tauri/tauri.conf.json")).app.security.csp);
  assert.deepEqual(csp["default-src"], ["'self'"]);
  assert.deepEqual(csp["script-src"], ["'self'"]);
  assert.deepEqual(csp["connect-src"], ["ipc:", "http://ipc.localhost"]);
  for (const name of ["object-src", "base-uri", "form-action"]) assert.deepEqual(csp[name], ["'none'"], name);
  const remote = Object.entries(csp).filter(([, values]) => values.some((v) => /^(https?:(?!\/\/(asset|ipc)\.localhost)|\*)/.test(v)));
  assert.deepEqual(remote, [], "a remote source lets a note or transcript load a tracking image or script");
});

test("AI agents can't connect an integration or point one at another account", () => {
  const tools = JSON.parse(read("src-tauri/tests/fixtures/mcp_tools.json")).map((tool) => tool.name);
  const takesCredentials = tools.filter((name) => /^(create|update|add|connect)_integration/.test(name));
  assert.deepEqual(takesCredentials, [], "with one, an agent can send every meeting to an account it chose");
});

test("nootle.ai can't be framed and its pages can't load plugins or rebase links", () => {
  const { headers } = JSON.parse(read("site/vercel.json"));
  const sitewide = Object.fromEntries(headers.find((rule) => rule.source === "/(.*)").headers.map((h) => [h.key, h.value]));
  const csp = directives(sitewide["Content-Security-Policy"] ?? "");
  assert.deepEqual(csp["frame-ancestors"], ["'none'"]);
  assert.deepEqual(csp["object-src"], ["'none'"]);
  assert.deepEqual(csp["base-uri"], ["'self'"]);
  assert.equal(sitewide["X-Content-Type-Options"], "nosniff");
});

// The other POST routes need an account session, a sealed sign-in request or
// a signed webhook before they do any work.
const OPEN_TO_ANYONE = ["shares", "connectors", "auth/email", "oauth/register"];

test("every nootle.ai endpoint anyone can post to has a request cap", () => {
  for (const route of OPEN_TO_ANYONE) {
    const source = read(`site/app/api/${route}/route.ts`);
    assert.match(source, /overLimit\(request, "[a-z-]+"\)|createRoute\(\w+, "[a-z-]+"\)/, route);
  }
});

test("workflows run only actions pinned to a commit", () => {
  const unpinned = trackedFiles(".github/workflows/*.yml", ".github/actions/*/action.yml").flatMap((file) =>
    [...read(file).matchAll(/^\s*(?:- )?uses:\s*(\S+)/gm)]
      .map((m) => m[1])
      .filter((action) => !action.startsWith("./") && !/@[0-9a-f]{40}$/.test(action))
      .map((action) => `${file}: ${action}`),
  );
  assert.deepEqual(unpinned, [], "a tag can be moved to new code; a commit can't");
});
