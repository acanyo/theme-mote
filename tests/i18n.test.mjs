import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";

function messages(locale) {
  const lines = readFileSync(`i18n/${locale}.properties`, "utf8").split(
    /\r?\n/,
  );
  const values = new Map();
  for (const line of lines) {
    if (!line.trim() || line.startsWith("#")) continue;
    const sep = line.indexOf("=");
    assert.ok(sep > 0, line);
    const key = line.slice(0, sep);
    assert.ok(!values.has(key), `duplicate key ${key}`);
    const value = line.slice(sep + 1);
    assert.ok(value.trim(), key);
    values.set(key, value.match(/\{\d+\}/g)?.sort() ?? []);
  }
  return values;
}

test("Chinese and English messages have matching keys and arguments", () => {
  assert.deepEqual(messages("default"), messages("en"));
});

test("every static theme message used by a template exists", () => {
  const keys = messages("default");
  for (const path of readdirSync("src", { recursive: true })) {
    if (!path.endsWith(".astro")) continue;
    const source = readFileSync("src/" + path, "utf8");
    for (const [key] of source.matchAll(
      /(?<=["\x27{])mote\.[\w-]+(?=['"}(])/g,
    )) {
      assert.ok(keys.has(key), path + ": " + key);
    }
  }
});
