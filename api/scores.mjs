// Shared top-10 high scores, stored in Upstash Redis via its REST API (no SDK).
// Scores are client-reported: plausible fakes cannot be prevented, only bounded.
import { createHash } from "node:crypto";

const TOP = 10;
const MAX_BODY = 500;
const RATE_LIMIT = 10; // POSTs per IP per fixed 60 s window

// Board allowlist. high: higher is better; timed: only a time, fastest first; otherwise fewer moves, plus a time tiebreak.
// To add a board, add it here and in the game's highScores() call.
const BOARDS = {
  snake: { high: true, min: 1, max: 397, step: 1 },
  blocks: { high: true, min: 100, max: 5000000, step: 100 },
  horde: { high: true, min: 1, max: 9999, step: 1 }, // metres, 10 per second
  fifteen: { min: 20, max: 9999 },
  "solitaire-1": { min: 52, max: 9999 }, // the suffix is the draw count
  "solitaire-3": { min: 52, max: 9999 },
  freecell: { min: 52, max: 9999 },
  2048: { high: true, min: 4, max: 3932156, step: 4 },
  "minesweeper-beginner": { timed: true },
  "minesweeper-intermediate": { timed: true },
  "minesweeper-expert": { timed: true },
};
for (let n = 3; n <= 8; n++) BOARDS[`hanoi-${n}`] = { min: 2 ** n - 1, max: 9999 };

// Compared after mapping digit look-alikes to letters.
const LOOKALIKE = { 0: "O", 1: "I", 3: "E", 4: "A", 5: "S", 7: "T", 8: "B" };
const BLOCKED = new Set(
  "ASS CNT COK CUM DIK FAG FCK FUK KKK NIG NZI PIS SEX SHT TIT VAG".split(" "),
);

const JSON_HEADERS = { "content-type": "application/json; charset=utf-8" };
const reply = (body, status = 200, cache = "no-store", extra = {}) =>
  new Response(JSON.stringify(body), { status, headers: { ...JSON_HEADERS, "cache-control": cache, ...extra } });
const bad = (error, status = 400) => reply({ error }, status);

class Unavailable extends Error {}

// Runs commands as one Upstash transaction; throws on HTTP, transport or per-command errors.
async function redis(commands, path = "/multi-exec") {
  const base = process.env.KV_REST_API_URL, token = process.env.KV_REST_API_TOKEN;
  if (!base || !token) throw new Unavailable("KV_REST_API_URL/KV_REST_API_TOKEN not set");
  const res = await fetch(base.replace(/\/+$/, "") + path, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify(commands),
    signal: AbortSignal.timeout(3000),
  });
  const out = await res.json().catch(() => null);
  if (!res.ok) throw new Unavailable(`redis HTTP ${res.status}: ${out?.error ?? ""}`);
  if (!Array.isArray(out) || out.length !== commands.length) throw new Unavailable("redis: unexpected response");
  const failed = out.find((r) => r?.error);
  if (failed) throw new Unavailable(`redis command error: ${failed.error}`);
  return out.map((r) => r.result);
}

const key = (board) => `scores:${process.env.VERCEL_ENV || "development"}:${board}`;

// zset score <-> {score}, {time} or {score, time}; always ascending so rank 1 is the best entry.
const encode = (b, score, time) => (b.high ? -score : b.timed ? time : score * 100000 + time);
function decode(b, flat) {
  const list = [];
  for (let i = 0; i < flat.length; i += 2) {
    const z = Number(flat[i + 1]);
    const name = flat[i].split(":")[1];
    list.push(b.high ? { name, score: -z } : b.timed ? { name, time: z } : { name, score: Math.floor(z / 100000), time: z % 100000 });
  }
  return list;
}

const fail = (e) => {
  console.error("scores:", e instanceof Error ? e.message : "unknown error");
  return bad("Scores are unavailable right now.", 503);
};

export async function GET(request) {
  const params = [...new URL(request.url).searchParams];
  const board = params.length === 1 && params[0][0] === "board" ? params[0][1] : "";
  if (!Object.hasOwn(BOARDS, board)) return bad("Unknown board.");
  try {
    const [flat] = await redis([["ZRANGE", key(board), 0, TOP - 1, "WITHSCORES"]], "/pipeline");
    return reply({ scores: decode(BOARDS[board], flat) }, 200, "public, max-age=0, s-maxage=10");
  } catch (e) {
    return fail(e);
  }
}

async function readBody(request) {
  const reader = request.body?.getReader();
  if (!reader) return "";
  const dec = new TextDecoder();
  let text = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + dec.decode();
    text += dec.decode(value, { stream: true });
    if (text.length > MAX_BODY) {
      reader.cancel().catch(() => {});
      return null;
    }
  }
}

export async function POST(request) {
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    return bad("Content-Type must be application/json.", 415);
  }
  const text = await readBody(request);
  if (text === null) return bad("Request too large.", 413);
  let body;
  try { body = JSON.parse(text); } catch { return bad("Invalid JSON."); }
  if (!body || typeof body !== "object" || Array.isArray(body)) return bad("Invalid request.");
  if (Object.keys(body).some((k) => !["board", "name", "score", "time"].includes(k))) return bad("Invalid request.");

  const { board, name, score, time } = body;
  if (typeof board !== "string" || !Object.hasOwn(BOARDS, board)) return bad("Unknown board.");
  const b = BOARDS[board];
  if (typeof name !== "string" || !/^[A-Z0-9]{3}$/.test(name)) return bad("Name must be 3 letters or digits (A-Z, 0-9).");
  if (b.timed ? score !== undefined : !Number.isInteger(score) || score < b.min || score > b.max || score % (b.step ?? 1) !== 0) return bad("Invalid score.");
  if (b.high ? time !== undefined : !Number.isInteger(time) || time < 0 || time > 86399) return bad("Invalid time.");
  if (BLOCKED.has(name.replace(/[0-9]/g, (d) => LOOKALIKE[d] ?? d))) return bad("Please pick a different name.");

  try {
    const ip = request.headers.get("x-real-ip") || "unknown";
    const rl = `ratelimit:${process.env.VERCEL_ENV || "development"}:${createHash("sha256").update(ip).digest("hex").slice(0, 16)}`;
    const [, count] = await redis([["SET", rl, 0, "EX", 60, "NX"], ["INCR", rl]]);
    if (count > RATE_LIMIT) return reply({ error: "Too many submissions, try again in a minute." }, 429, "no-store", { "retry-after": "60" });

    const member = `${String(Date.now()).padStart(13, "0")}:${name}:${crypto.randomUUID().slice(0, 6)}`;
    const k = key(board);
    const [, , flat] = await redis([
      ["ZADD", k, encode(b, score, time), member],
      ["ZREMRANGEBYRANK", k, TOP, -1],
      ["ZRANGE", k, 0, TOP - 1, "WITHSCORES"],
    ]);
    const at = flat.findIndex((v, i) => i % 2 === 0 && v === member) / 2;
    return reply({ scores: decode(b, flat), rank: at >= 0 ? at + 1 : null });
  } catch (e) {
    return fail(e);
  }
}
