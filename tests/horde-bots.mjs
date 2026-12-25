// Loads the Horde simulation and plays it with simple bots, for tests and balance tuning.
import { readFileSync } from "node:fs";

const src = readFileSync(new URL("../games/horde/sim.js", import.meta.url), "utf8");
export const { HORDE, createHorde } = new Function(`${src}; return { HORDE, createHorde };`)();

export function rng(a) { // mulberry32
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Defends when the horde's hp, weighted by closeness, exceeds `nerve` seconds of fire; otherwise works the nearest item.
const player = (nerve) => (s) => {
  let danger = 0;
  for (const e of s.enemies) if (e.y < 9) danger += e.hp * (e.y < 6 ? 1.5 : 0.7);
  if (danger / s.dps() > nerve) return 4.5;
  const it = s.items.filter((i) => i.y > HORDE.SQUAD_Y && (i.type === "crate" || i.value > 0 || i.y > 5)).sort((a, b) => a.y - b.y)[0];
  return it ? it.x : 4.5;
};
export const bots = {
  idle: () => 4.5,
  greedy: player(Infinity),
  careful: player(0.5),
  balanced: player(1.2),
};

// Bots decide every `lag` seconds, roughly a human reaction time.
export function play(bot, seed, { lag = 0.35, limit = 900, watch } = {}) {
  const s = createHorde(rng(seed));
  let next = 0;
  while (!s.over && s.t < limit) {
    if (s.t >= next) { s.target = bot(s); next = s.t + lag; watch?.(s); }
    s.step();
    s.events.length = 0;
  }
  return s;
}
