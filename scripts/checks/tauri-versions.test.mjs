import assert from "node:assert/strict";
import { test } from "node:test";
import { read } from "./lib.mjs";

// `tauri build` aborts when an @tauri-apps npm package and its crate are on different minors.
const crateFor = (pkg) => (pkg === "@tauri-apps/api" ? "tauri" : pkg.replace("@tauri-apps/plugin-", "tauri-plugin-"));

const lockedVersions = new Map(
  [...read("src-tauri/Cargo.lock").matchAll(/^name = "([^"]+)"\nversion = "([^"]+)"/gm)].map((m) => [m[1], m[2]]),
);
const minor = (version) => version.split(".").slice(0, 2).join(".");

const { dependencies } = JSON.parse(read("package.json"));
const pinned = Object.entries(dependencies).filter(([name]) => name.startsWith("@tauri-apps/"));

test("there are @tauri-apps packages to check", () => assert.ok(pinned.length > 0));

for (const [pkg, range] of pinned) {
  test(`${pkg} matches the minor of its crate`, () => {
    const crate = crateFor(pkg);
    const locked = lockedVersions.get(crate);
    assert.ok(locked, `${crate} isn't in src-tauri/Cargo.lock; add the crate alongside ${pkg}`);
    assert.match(range, /^~\d+\.\d+\.\d+$/, `pin ${pkg} with ~ to the crate's minor, e.g. "~${locked}"`);
    assert.equal(minor(range.slice(1)), minor(locked), `${pkg} is ${range} but ${crate} is ${locked} in Cargo.lock`);
  });
}
