import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

export const read = (file) => readFileSync(path.join(repoRoot, file), "utf8");

export const trackedFiles = (...patterns) =>
  execFileSync("git", ["ls-files", "--", ...patterns], { cwd: repoRoot, encoding: "utf8" })
    .split("\n")
    .filter(Boolean);
