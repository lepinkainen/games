// Run: node --test
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { GET, POST } from "../api/scores.mjs";

// --- fake redis begin (the browser test harness extracts this block)
const URL_ = "https://fake.upstash.test";
const fake = { data: new Map(), ttl: new Map(), calls: [], fail: null };
function resetFake() {
  Object.assign(fake, { data: new Map(), ttl: new Map(), calls: [], fail: null });
}
function runCommand([cmd, k, ...a]) {
  const z = () => fake.data.get(k) ?? fake.data.set(k, []).get(k);
  switch (cmd) {
    case "SET": {
      if (a.includes("NX") && fake.data.has(k)) return null;
      fake.data.set(k, a[0]);
      if (a[1] === "EX") fake.ttl.set(k, a[2]);
      return "OK";
    }
    case "INCR": {
      const v = Number(fake.data.get(k) ?? 0) + 1;
      fake.data.set(k, v);
      return v;
    }
    case "ZADD": {
      const set = z();
      set.push({ score: Number(a[0]), member: a[1] });
      set.sort((x, y) => x.score - y.score || (x.member < y.member ? -1 : x.member > y.member ? 1 : 0));
      return 1;
    }
    case "ZREMRANGEBYRANK": {
      const set = z(), n = set.length;
      const idx = (i) => (i < 0 ? n + i : i);
      const from = idx(a[0]), to = Math.min(idx(a[1]), n - 1);
      if (from > to) return 0;
      return set.splice(from, to - from + 1).length;
    }
    case "ZRANGE": {
      const set = z().slice(a[0], a[1] + 1);
      return set.flatMap((e) => [e.member, String(e.score)]);
    }
    default:
      throw new Error("fake redis: unsupported " + cmd);
  }
}
async function fakeFetch(url, init) {
  const u = new URL(url);
  const json = (o, status = 200) => new Response(JSON.stringify(o), { status });
  if (u.origin !== URL_ || !["/pipeline", "/multi-exec"].includes(u.pathname)) return json({ error: "bad path" }, 404);
  if (init.headers.authorization !== "Bearer tok") return json({ error: "Unauthorized" }, 401);
  const cmds = JSON.parse(init.body);
  fake.calls.push(cmds);
  if (fake.fail === "http") return json({ error: "ERR boom" }, 500);
  if (fake.fail === "cmd") return json(cmds.map(() => ({ error: "ERR wrong type" })));
  if (fake.fail === "throw") throw new Error("network down");
  return json(cmds.map((c) => ({ result: runCommand(c) })));
}
// --- fake redis end

const realFetch = globalThis.fetch;
beforeEach(() => {
  resetFake();
  globalThis.fetch = fakeFetch;
  process.env.KV_REST_API_URL = URL_;
  process.env.KV_REST_API_TOKEN = "tok";
  process.env.VERCEL_ENV = "production";
});

const post = (body, { ip = "1.2.3.4", type = "application/json", raw } = {}) =>
  POST(new Request("https://x.test/api/scores", {
    method: "POST",
    headers: { "content-type": type, "x-real-ip": ip },
    body: raw ?? JSON.stringify(body),
  }));
const get = (qs) => GET(new Request("https://x.test/api/scores" + qs));
let n = 0; // a fresh IP per call keeps the rate limit out of the way
const submit = (board, name, score, time, ip = `10.0.0.${n++}`) => post({ board, name, score, ...(time === undefined ? {} : { time }) }, { ip });

test("validation rejects bad input without touching Redis", async () => {
  const cases = [
    { board: "nope", name: "AAA", score: 5 },
    { board: "toString", name: "AAA", score: 5 },
    { board: "snake", name: "aaa", score: 5 },
    { board: "snake", name: "AAAA", score: 5 },
    { board: "snake", name: "AA", score: 5 },
    { board: "snake", name: "A A", score: 5 },
    { board: "snake", name: "AAA\n", score: 5 },
    { board: "snake", name: "AAA", score: "5" },
    { board: "snake", name: "AAA", score: 5.5 },
    { board: "snake", name: "AAA", score: 0 },
    { board: "snake", name: "AAA", score: 398 },
    { board: "snake", name: "AAA", score: 5, time: 3 },
    { board: "snake", name: "AAA", score: 5, extra: 1 },
    { board: "blocks", name: "AAA", score: 150 },
    { board: "blocks", name: "AAA", score: 0 },
    { board: "blocks", name: "AAA", score: 5000100 },
    { board: "horde", name: "AAA", score: 10000 },
    { board: "fifteen", name: "AAA", score: 19, time: 5 },
    { board: "fifteen", name: "AAA", score: 10000, time: 5 },
    { board: "fifteen", name: "AAA", score: 50 },
    { board: "fifteen", name: "AAA", score: 50, time: "5" },
    { board: "fifteen", name: "AAA", score: 50, time: -1 },
    { board: "fifteen", name: "AAA", score: 50, time: 86400 },
    { board: "fifteen", name: "AAA", score: 50, time: 1.5 },
    { board: "hanoi-3", name: "AAA", score: 6, time: 1 },
    { board: "hanoi-8", name: "AAA", score: 254, time: 1 },
    { board: "hanoi-9", name: "AAA", score: 600, time: 1 },
    { board: "solitaire-1", name: "AAA", score: 51, time: 1 },
    { board: "solitaire-3", name: "AAA", score: 51, time: 1 },
    { board: "solitaire-1", name: "AAA", score: 10000, time: 1 },
    { board: "solitaire-3", name: "AAA", score: 100 },
    { board: "solitaire-2", name: "AAA", score: 100, time: 1 },
    { board: "freecell", name: "AAA", score: 51, time: 1 },
    { board: "freecell", name: "AAA", score: 100 },
    { board: "2048", name: "AAA", score: 0 },
    { board: "2048", name: "AAA", score: 6 },
    { board: "2048", name: "AAA", score: 3932160 },
    { board: "minesweeper", name: "AAA", time: 5 },
    { board: "minesweeper-expert", name: "AAA" },
    { board: "minesweeper-expert", name: "AAA", score: 5 },
    { board: "minesweeper-expert", name: "AAA", score: 5, time: 5 },
    { board: "minesweeper-expert", name: "AAA", time: -1 },
    { board: "minesweeper-expert", name: "AAA", time: 86400 },
  ];
  for (const c of cases) assert.equal((await post(c)).status, 400, JSON.stringify(c));
  for (const raw of ["", "{", "null", "[]", "5", '"x"']) assert.equal((await post(null, { raw })).status, 400, raw);
  assert.equal((await post({}, { type: "text/plain" })).status, 415);
  assert.equal((await post(null, { raw: JSON.stringify({ board: "snake", name: "AAA", score: 5, pad: "x".repeat(600) }) })).status, 413);
  assert.equal(fake.calls.length, 0);
});

test("accepts the boundary values", async () => {
  for (const [b, s, t] of [["snake", 1], ["snake", 397], ["blocks", 100], ["blocks", 5000000], ["fifteen", 20, 0], ["fifteen", 9999, 86399], ["hanoi-3", 7, 0], ["hanoi-8", 255, 1], ["solitaire-1", 52, 0], ["solitaire-1", 9999, 86399], ["solitaire-3", 52, 0], ["solitaire-3", 9999, 86399], ["freecell", 52, 0], ["freecell", 9999, 86399], ["2048", 4], ["2048", 3932156], ["minesweeper-beginner", undefined, 0], ["minesweeper-expert", undefined, 86399]]) {
    assert.equal((await submit(b, "AAA", s, t)).status, 200, `${b} ${s}`);
  }
});

test("blocklist, including digit look-alikes", async () => {
  for (const name of ["ASS", "A55", "4SS", "N1G", "SEX", "5EX", "F4G", "FUK"]) {
    const res = await submit("snake", name, 5);
    assert.equal(res.status, 400, name);
    assert.match((await res.json()).error, /different name/);
  }
  assert.equal((await submit("snake", "ACE", 5)).status, 200);
  assert.equal((await submit("snake", "123", 5)).status, 200);
});

test("higher-better ordering, ties go to the earliest entry, rank", async () => {
  await submit("snake", "AAA", 10);
  await submit("snake", "BBB", 30);
  const mid = await (await submit("snake", "CCC", 20)).json();
  assert.equal(mid.rank, 2);
  await new Promise((r) => setTimeout(r, 3));
  const tie = await (await submit("snake", "DDD", 20)).json();
  assert.deepEqual(tie.scores.map((s) => s.name), ["BBB", "CCC", "DDD", "AAA"]);
  assert.equal(tie.rank, 3);
  assert.equal(tie.scores[0].time, undefined);
  assert.deepEqual(tie.scores[0], { name: "BBB", score: 30 });
});

test("fewer-moves ordering with time tiebreak, then earliest", async () => {
  await submit("fifteen", "AAA", 60, 100);
  await submit("fifteen", "BBB", 50, 500);
  await submit("fifteen", "CCC", 50, 90);
  await new Promise((r) => setTimeout(r, 3));
  const res = await (await submit("fifteen", "DDD", 50, 90)).json();
  assert.deepEqual(res.scores.map((s) => s.name), ["CCC", "DDD", "BBB", "AAA"]);
  assert.deepEqual(res.scores[0], { name: "CCC", score: 50, time: 90 });
  assert.equal(res.rank, 2);
  // a lot of time can never outweigh a move
  const r2 = await (await submit("hanoi-3", "EEE", 8, 0)).json();
  const r3 = await (await submit("hanoi-3", "FFF", 7, 86399)).json();
  assert.equal(r3.rank, 1);
  assert.equal(r3.scores[1].name, "EEE");
  assert.equal(r2.rank, 1);
  // the two solitaire draw modes are separate boards
  await submit("solitaire-1", "AAA", 120, 50);
  await submit("solitaire-1", "BBB", 110, 400);
  const s1 = await (await submit("solitaire-1", "CCC", 120, 40)).json();
  assert.deepEqual(s1.scores.map((s) => s.name), ["BBB", "CCC", "AAA"]);
  const s3 = await (await submit("solitaire-3", "DDD", 200, 40)).json();
  assert.deepEqual(s3.scores, [{ name: "DDD", score: 200, time: 40 }]);
});

test("timed boards: fastest first, ties go to the earliest entry, no score", async () => {
  await submit("minesweeper-expert", "AAA", undefined, 200);
  await submit("minesweeper-expert", "BBB", undefined, 90);
  await new Promise((r) => setTimeout(r, 3));
  const res = await (await submit("minesweeper-expert", "CCC", undefined, 200)).json();
  assert.equal(res.rank, 3);
  assert.deepEqual(res.scores, [{ name: "BBB", time: 90 }, { name: "AAA", time: 200 }, { name: "CCC", time: 200 }]);
  assert.deepEqual(await (await get("?board=minesweeper-beginner")).json(), { scores: [] });
});

test("trims to 10, rank null when it does not make it", async () => {
  for (let i = 1; i <= 10; i++) await submit("blocks", "AAA", i * 100);
  await new Promise((r) => setTimeout(r, 3)); // distinct ms so the tie goes to the earlier entry
  const miss = await (await submit("blocks", "BBB", 100)).json();
  assert.equal(miss.rank, null);
  assert.equal(miss.scores.length, 10);
  const hit = await (await submit("blocks", "CCC", 5000)).json();
  assert.equal(hit.rank, 1);
  assert.equal(hit.scores.length, 10);
  assert.equal(hit.scores.at(-1).score, 200); // the old 100 fell off
  assert.equal(fake.data.get("scores:production:blocks").length, 10);
  const listed = await (await get("?board=blocks")).json();
  assert.deepEqual(listed.scores, hit.scores);
});

test("GET: empty board, caching headers, query rejection before Redis", async () => {
  const ok = await get("?board=hanoi-5");
  assert.equal(ok.status, 200);
  assert.deepEqual(await ok.json(), { scores: [] });
  assert.equal(ok.headers.get("cache-control"), "public, max-age=0, s-maxage=10");
  assert.equal(fake.calls.length, 1);
  fake.calls.length = 0;
  for (const qs of ["", "?board=nope", "?board=snake&board=snake", "?board=snake&_=123", "?x=1", "?board=__proto__", "?board="]) {
    const r = await get(qs);
    assert.equal(r.status, 400, qs);
    assert.equal(r.headers.get("cache-control"), "no-store");
  }
  assert.equal(fake.calls.length, 0);
  const p = await submit("snake", "AAA", 5);
  assert.equal(p.headers.get("cache-control"), "no-store");
  assert.equal(p.headers.get("access-control-allow-origin"), null);
});

test("rate limit: 10 per IP per window, atomic expiry, hashed key", async () => {
  for (let i = 0; i < 10; i++) assert.equal((await submit("snake", "AAA", 5, undefined, "9.9.9.9")).status, 200);
  const limited = await submit("snake", "AAA", 5, undefined, "9.9.9.9");
  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get("cache-control"), "no-store");
  assert.equal((await submit("snake", "AAA", 5, undefined, "8.8.8.8")).status, 200);
  const rl = [...fake.data.keys()].filter((k) => k.startsWith("ratelimit:"));
  assert.equal(rl.length, 2);
  assert.ok(rl.every((k) => !k.includes("9.9.9.9") && !k.includes("8.8.8.8")));
  assert.deepEqual(fake.ttl.get(rl[0]), 60);
  // SET NX EX and INCR travel in one multi-exec call
  assert.deepEqual(fake.calls[0].map((c) => c[0]), ["SET", "INCR"]);
  assert.deepEqual(fake.calls[0][0].slice(2), [0, "EX", 60, "NX"]);
  // the 11th submission wrote nothing
  assert.equal(fake.data.get("scores:production:snake").length, 10);
});

test("Redis failures and missing env give a generic 503", async () => {
  const log = console.error;
  const logged = [];
  console.error = (...a) => logged.push(a.join(" "));
  try {
    for (const mode of ["http", "cmd", "throw"]) {
      fake.fail = mode;
      for (const res of [await submit("snake", "AAA", 5), await get("?board=snake")]) {
        assert.equal(res.status, 503, mode);
        assert.deepEqual(await res.json(), { error: "Scores are unavailable right now." });
      }
    }
    fake.fail = null;
    delete process.env.KV_REST_API_TOKEN;
    assert.equal((await get("?board=snake")).status, 503);
    assert.ok(logged.length >= 7);
    assert.ok(logged.every((l) => !l.includes("tok")));
  } finally {
    console.error = log;
  }
});

test("keys are separated by VERCEL_ENV", async () => {
  await submit("snake", "AAA", 5);
  process.env.VERCEL_ENV = "preview";
  assert.deepEqual(await (await get("?board=snake")).json(), { scores: [] });
  await submit("snake", "BBB", 6);
  delete process.env.VERCEL_ENV;
  await submit("snake", "CCC", 7);
  assert.deepEqual([...fake.data.keys()].filter((k) => k.startsWith("scores:")).sort(), [
    "scores:development:snake", "scores:preview:snake", "scores:production:snake",
  ]);
});

test.after(() => { globalThis.fetch = realFetch; });
