import assert from "node:assert/strict";
import test from "node:test";
import { bots, createHorde, HORDE, play, rng } from "./horde-bots.mjs";

const median = (bot, n = 15) => Array.from({ length: n }, (_, i) => play(bot, i + 1).t).sort((a, b) => a - b)[n >> 1];

test("the same seed and inputs replay identically", () => {
  const a = play(bots.balanced, 7), b = play(bots.balanced, 7);
  assert.equal(a.t, b.t);
  assert.equal(a.damage, b.damage);
});

test("every run ends, and playing better pays", () => {
  const m = Object.fromEntries(Object.entries(bots).map(([k, b]) => [k, median(b)]));
  for (const [k, t] of Object.entries(m)) assert.ok(t > 10 && t < 240, `${k}: ${t}`);
  assert.ok(m.expert > 3 * Math.max(m.idle, m.greedy), JSON.stringify(m));
  assert.ok(m.expert > m.careful && m.careful > m.idle, JSON.stringify(m));
});

test("the horde marches in ranks and cannot be shot beyond the firing range", () => {
  const s = createHorde(rng(3));
  s.target = 1.5;
  for (let i = 0; i < 60 * 9; i++) {
    s.step();
    for (const e of s.enemies) {
      if (e.y > HORDE.RANGE + 0.5) assert.equal(e.hp, e.max);
      if (e.kind === "circle" && e.y > 4.2) assert.equal(e.x, HORDE.W / 2 + e.dx);
    }
  }
  const far = s.enemies.filter((e) => e.kind === "circle" && e.y > 4.2);
  const ys = [...new Set(far.map((e) => e.y.toFixed(3)))].map(Number).sort((a, b) => a - b);
  assert.ok(ys.length > 2);
  assert.equal(far.length, ys.length * 5);
});

test("a gate counts only while level with the squad", () => {
  // Enters a red gate's lane `delay` seconds after the gate reaches the squad; returns the squad lost.
  const lossAfter = (delay) => {
    const s = createHorde(rng(1));
    while (!s.items.length) s.step();
    const gate = s.items[0];
    gate.value = -5;
    let reached = null;
    while (s.items.includes(gate)) {
      s.enemies.length = 0; // only the gate can cost squad here
      if (reached === null && gate.y <= HORDE.SQUAD_Y + gate.h / 2) reached = s.t;
      if (reached !== null && s.t - reached >= delay) s.x = s.target = gate.x;
      s.step();
    }
    return HORDE.START_SQUAD - s.squad;
  };
  assert.equal(lossAfter(0.2), 5);
  assert.equal(lossAfter(0.6), 0);
  assert.equal(lossAfter(1.5), 0);
});
