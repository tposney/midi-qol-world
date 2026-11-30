import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

// Foundry nests dotted keys: a key that is both a text and a group ("A.b" and "A.b.c") breaks the whole file's loading
test("language files: no key is both a text and a group", () => {
  for (const file of readdirSync("module/lang").filter(f => f.endsWith(".json"))) {
    const keys = Object.keys(JSON.parse(readFileSync(`module/lang/${file}`, "utf8")));
    const all = new Set(keys);
    const clashes = keys.filter(key => keys.some(other => other.startsWith(`${key}.`)) || key.split(".").slice(0, -1).some((_, i, parts) => all.has(parts.slice(0, i + 1).join("."))));
    assert.deepEqual(clashes, [], `${file}: ${clashes.join(", ")}`);
  }
});
