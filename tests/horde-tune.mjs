// Compares Horde balance variants by letting the bots play them, one worker thread per variant.
// Usage: node tests/horde-tune.mjs [variant...]     see docs/horde-balance.md
//   variant: comma-separated key=value, e.g. tau=20,tail=90,hp=1.2
//   tau, power, tail   replace HP_CURVE values
//   hp, items          multiply enemy hp / gate and crate cost
//   any numeric HORDE constant by name, e.g. RANGE=9
// The committed values always run first as the baseline.
import { availableParallelism } from "node:os";
import { isMainThread, parentPort, Worker, workerData } from "node:worker_threads";
import { bots, HORDE, play } from "./horde-bots.mjs";

const SEEDS = 41, LAG = 0.25;
const EDGES = [0, 15, 30, 50, 70, 90, 110, 130, 150]; // seconds; stretches of a run
const COLUMNS = ["careful", "expert"];

function apply(variant) {
  for (const pair of variant.split(",").filter(Boolean)) {
    const [key, raw] = pair.split("="), v = Number(raw);
    if (!raw || !(v > 0)) throw new Error(`"${pair}": expected key=positive number`);
    if (key in HORDE.HP_CURVE) HORDE.HP_CURVE[key] = v;
    else if (key === "hp") for (const k of Object.values(HORDE.KINDS)) k.hp *= v;
    else if (key === "items") {
      HORDE.GATE_COST *= v;
      HORDE.CRATE_HP *= v;
    } else if (typeof HORDE[key] === "number") HORDE[key] = v;
    else throw new Error(`"${key}": unknown key`);
  }
}

const quantile = (list, q) => [...list].sort((a, b) => a - b)[Math.round(q * (list.length - 1))];

function report(variant) {
  const lines = [variant || "baseline", `  circle hp at 15/45/95 s: ${[15, 45, 95].map((t) => (HORDE.KINDS.circle.hp * HORDE.hpScale(t)).toFixed(1)).join(" / ")}`];
  for (const name of COLUMNS) {
    const times = [], front = EDGES.map(() => []), lost = EDGES.map(() => []);
    for (let seed = 1; seed <= SEEDS; seed++) {
      const near = EDGES.map(() => Infinity), loss = EDGES.map(() => 0);
      let squad = HORDE.START_SQUAD;
      const s = play(bots[name], seed, {
        lag: LAG,
        watch(s) {
          const i = EDGES.findLastIndex((e) => s.t >= e);
          for (const e of s.enemies) near[i] = Math.min(near[i], e.y);
          if (s.squad < squad) loss[i] += (squad - s.squad) / squad;
          squad = s.squad;
        },
      });
      times.push(s.t);
      EDGES.slice(1).forEach((end, i) => { // only stretches this run survived
        if (s.t < end) return;
        front[i].push(near[i]);
        lost[i].push(loss[i] * 100);
      });
    }
    lines.push(`  ${name.padEnd(8)} p10/50/90: ${[0.1, 0.5, 0.9].map((q) => quantile(times, q).toFixed(0)).join(" / ")} s`);
    if (name !== "expert") continue;
    const row = (label, data, digits) => lines.push("    " + label.padEnd(14) + data.slice(0, -1).map((d) => (d.length >= 10 ? quantile(d, 0.5).toFixed(digits) : "-").padStart(8)).join(""));
    lines.push("    " + "stretch (s)".padEnd(14) + EDGES.slice(1).map((e, i) => `${EDGES[i]}-${e}`.padStart(8)).join(""));
    row("front (y)", front, 1);
    row("squad lost %", lost, 0);
  }
  return lines.join("\n");
}

if (isMainThread) {
  const variants = ["", ...process.argv.slice(2)], results = [];
  let next = 0, bad = false;
  const run = () => new Promise((done) => {
    const i = next++;
    if (i >= variants.length) return done(false);
    const w = new Worker(new URL(import.meta.url), { workerData: variants[i], argv: [] });
    w.on("message", (m) => { results[i] = m; });
    w.on("error", (e) => { bad = true; results[i] = `error: ${e.message}`; });
    w.on("exit", () => done(true));
  });
  await Promise.all(Array.from({ length: availableParallelism() }, async () => { while (await run()); }));
  console.log(results.join("\n\n"));
  if (bad) process.exitCode = 1;
} else {
  apply(workerData);
  parentPort.postMessage(report(workerData));
}
