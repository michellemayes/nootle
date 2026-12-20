import assert from "node:assert/strict";
import { test } from "node:test";
import { read, trackedFiles } from "./lib.mjs";

// TipTap's configure() deep-copies plain-object options, so a React ref passed
// as an option is frozen at its first value. Live values go in as getters.
const files = trackedFiles("src/**/*.ts", "src/**/*.tsx");

for (const file of files) {
  const source = read(file);
  const refTypes = [...source.matchAll(/\.create<\{([^>]*)\}>/g)]
    .map(([, options]) => options)
    .filter((options) => /\bcurrent\s*:|RefObject/.test(options));
  const refValues = [...source.matchAll(/\.configure\(\{([^)]*)\}\)/g)].flatMap(([, body]) =>
    [...body.matchAll(/(?:^|[,{]\s*|:\s*)(\w+Ref)\s*(?=[,}]|$)/gm)].map(([, name]) => name),
  );
  if (refTypes.length || refValues.length) {
    test(`${file} passes live TipTap options as getters`, () => {
      assert.fail(
        `${[...refTypes.map((t) => `option type {${t.trim()}}`), ...refValues].join(", ")}: ` +
          "pass () => ref.current instead, since configure() copies the ref",
      );
    });
  }
}

test("TipTap option check scans the frontend", () => assert.ok(files.length > 0));
