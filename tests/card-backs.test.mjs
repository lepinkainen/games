import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";

const script = readFileSync(new URL("../static/card-backs.js", import.meta.url), "utf8");
const sprite = readFileSync(new URL("../static/cards.svg", import.meta.url), "utf8");
const storage = new Map();
const { cardBacks, preferredCardBack } = runInNewContext(
  script + "\n({ cardBacks, preferredCardBack })",
  { localStorage: { getItem: key => storage.get(key) } }
);

test("the picker offers every card back and restores each saved choice", () => {
  const ids = [...sprite.matchAll(/<symbol id="(back[^"]*)"/g)].map(match => match[1]);
  assert.deepEqual([...cardBacks.keys()].sort(), ids.sort());
  for (const id of ids) {
    storage.set("card-back", id);
    assert.equal(preferredCardBack(), id);
  }
});

test("unknown preferences and unavailable storage fall back to Emerald", () => {
  storage.set("card-back", "AS");
  assert.equal(preferredCardBack(), "back");
  assert.equal(runInNewContext(script + "\npreferredCardBack()"), "back");
});
