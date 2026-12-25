import assert from "node:assert/strict";
import test from "node:test";
import { bots, play } from "./horde-bots.mjs";

const median = (bot, n = 15) => Array.from({ length: n }, (_, i) => play(bot, i + 1).t).sort((a, b) => a - b)[n >> 1];

test("the same seed and inputs replay identically", () => {
  const a = play(bots.balanced, 7), b = play(bots.balanced, 7);
  assert.equal(a.t, b.t);
  assert.equal(a.damage, b.damage);
});

test("every run ends, and mixing lanes beats sticking to one", () => {
  const m = Object.fromEntries(Object.entries(bots).map(([k, b]) => [k, median(b)]));
  for (const [k, t] of Object.entries(m)) assert.ok(t > 20 && t < 400, `${k}: ${t}`);
  assert.ok(m.balanced > m.idle * 1.5, JSON.stringify(m));
  assert.ok(m.balanced > m.greedy * 1.3, JSON.stringify(m));
});
