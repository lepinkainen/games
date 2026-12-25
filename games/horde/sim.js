// Horde simulation: no DOM, fixed timestep, all randomness from `rand`, so bots can play it (tests/horde.test.mjs).
// Why the numbers are what they are, and how to change them: docs/horde-balance.md.
// World units: x 0..9 (three lanes of 3), y grows upwards from the bottom of the screen. Enemies use the middle lane, gates and crates the sides.
const HORDE = {
  W: 9, H: 15, SQUAD_Y: 1.8, DT: 1 / 60,
  METRES: 10,         // distance per second
  WAVE: 15,           // seconds per wave
  FIELD: 1.8,         // speed of the ground, items and horde alike
  RANGE: 10.5,        // bullets stop here, so the horde is seen coming before it can be shot
  ROW: 0.62,          // spacing between ranks
  BREAK: [3.2, 1],    // gap between formations, shrinking from first to second value over 90 s
  START_SQUAD: 10, FIRE_RATE: 2.5, MAX_RATE: 6, MAX_BULLETS: 18, DAMAGE_UP: 1.5,
  BULLET_SPEED: 26, SQUAD_SPEED: 16,
  GATE_COST: 7,       // damage (at hpScale 1) that raises a gate by its base value
  CRATE_HP: 44,
  // The power term keeps pace with a good player; the exponential outgrows any economy, so every run ends.
  HP_CURVE: { tau: 20, power: 2.4, tail: 85 },
  hpScale: (t) => (1 + t / HORDE.HP_CURVE.tau) ** HORDE.HP_CURVE.power * Math.exp((t / HORDE.HP_CURVE.tail) ** 2),
  gateScale: (t) => Math.exp(t / 75),
  // hp is multiplied by hpScale. A leak costs `bite` (times gateScale) or `share` of the squad, whichever is more, so it always hurts.
  KINDS: {
    circle: { hp: 0.8, bite: 1, share: 0.02, r: 0.25, xs: [-1.16, -0.58, 0, 0.58, 1.16] },
    triangle: { hp: 0.65, bite: 1, share: 0.02, r: 0.25, xs: [-1.16, -0.58, 0, 0.58, 1.16] }, // breaks rank and charges at CHARGE_Y
    square: { hp: 3.2, bite: 3, share: 0.06, r: 0.4, xs: [-0.98, 0, 0.98] },
    boss: { hp: 36, bite: 20, share: 0.5, r: 1.05, xs: [0] },
  },
  CHARGE_Y: 7.5, CHARGE: 2.4,
};

function createHorde(rand = Math.random) {
  const C = HORDE;
  const s = {
    t: 0, over: false, x: C.W / 2, target: C.W / 2,
    squad: C.START_SQUAD, damage: 1, rate: C.FIRE_RATE, freeze: 0,
    enemies: [], items: [], bullets: [], events: [], // events: drained by the renderer
    distance: () => Math.floor(s.t * C.METRES),
    wave: () => Math.floor(s.t / C.WAVE) + 1,
    dps: () => s.squad * s.damage * s.rate,
    radius: () => Math.min(1.25, 0.3 + 0.075 * Math.sqrt(s.squad)),
    step,
  };
  let cooldown = 0, wave = -1, plan = [], ranks = [], gap = 0, block = 0, lastCrate = "";
  const between = (a, b) => a + rand() * (b - a);
  const emit = (type, x, y, data) => s.events.push({ type, x, y, ...data });

  function planWave(n) {
    // One crate per wave, always with a competing gate on the other side, plus gates around it.
    const side = rand() < 0.5 ? 0 : 1, start = n * C.WAVE;
    const at = (o, item, sd) => ({ t: start + o + between(-0.5, 0.5), item, side: sd });
    plan = [at(0.6, "gate", 1 - side), at(4.5, "crate", side), at(6.5, "gate", 1 - side), at(11, "gate", rand() < 0.5 ? 0 : 1)];
    plan.sort((a, b) => a.t - b.t);
  }

  // Queues the next formation, front rank first: small, medium, large, repeat. Every sixth is led by a boss.
  function planBlock() {
    const n = block++, size = n < 3 ? n + 1 : [3, 4, 7][n % 3] + Math.min(9, Math.floor(n * 0.7));
    if (n % 6 === 5) ranks.push("boss");
    if (n >= 3 && rand() < 0.6) ranks.push("square");
    const chargers = n >= 1 ? 1 + Math.floor(rand() * Math.min(3, 1 + n / 4)) : 0;
    for (let i = 0; i < size; i++) ranks.push(i >= size - chargers ? "triangle" : n >= 6 && i % 5 === 4 ? "square" : "circle");
    ranks.push("");
  }

  // Adds the next rank and returns the distance to the one after it.
  function addRank() {
    if (!ranks.length) planBlock();
    const kind = ranks.shift();
    if (!kind) return C.BREAK[0] + (C.BREAK[1] - C.BREAK[0]) * Math.min(1, s.t / 90);
    const k = C.KINDS[kind], hp = k.hp * C.hpScale(s.t);
    // `gap` is how far the previous rank overshot its slot; y puts this one exactly in formation
    for (const dx of k.xs) s.enemies.push({ kind, r: k.r, hp, max: hp, flash: 0, dx, x: C.W / 2 + dx, y: C.H + 1.2 + k.r + gap });
    return Math.max(C.ROW, k.r * 2 + 0.12);
  }

  function addItem({ item, side }) {
    const it = { type: item, x: side ? 7.5 : 1.5, y: C.H + 0.6, w: 2.7, h: item === "gate" ? 0.8 : 1.5, flash: 0 };
    if (item === "gate") {
      it.base = 5 * C.gateScale(s.t);
      it.cost = C.GATE_COST * C.hpScale(s.t);
      it.value = it.base * (s.t < 5 ? 0.6 : between(-1.2, 0.8)); // the first gate is always worth taking
      it.max = it.base * 3;
    } else {
      const pool = ["damage", "damage", "bomb", "freeze"];
      if (s.rate < C.MAX_RATE) pool.push("rate", "rate");
      const fresh = pool.filter((p) => p === "damage" || p !== lastCrate);
      it.reward = lastCrate = fresh[Math.floor(rand() * fresh.length)];
      it.hp = it.maxHp = C.CRATE_HP * C.hpScale(s.t) * (it.reward === "bomb" || it.reward === "freeze" ? 0.6 : 1);
    }
    s.items.push(it);
  }

  function openCrate(it) {
    if (it.reward === "damage") s.damage *= C.DAMAGE_UP;
    else if (it.reward === "rate") s.rate = Math.min(C.MAX_RATE, s.rate * 1.35);
    else if (it.reward === "freeze") s.freeze = 5;
    else for (const e of s.enemies) hurt(e, 25 * C.hpScale(s.t));
    emit("crate", it.x, it.y, { reward: it.reward });
  }

  function hurt(e, dmg) {
    e.hp -= dmg;
    e.flash = 0.08;
    if (e.hp <= 0 && !e.dead) {
      e.dead = true;
      emit("kill", e.x, e.y, { kind: e.kind });
    }
  }

  function fire(dt) {
    cooldown -= dt;
    if (cooldown > 0) return;
    cooldown += 1 / s.rate;
    // Beyond MAX_BULLETS each bullet just carries more damage.
    const n = Math.min(C.MAX_BULLETS, s.squad), r = s.radius();
    for (let i = 0; i < n; i++) {
      const u = n === 1 ? 0 : (i / (n - 1)) * 2 - 1;
      s.bullets.push({ x: s.x + u * r * 0.9, y: C.SQUAD_Y + between(0.1, 0.7), dmg: (s.squad * s.damage) / n });
    }
  }

  // Moves a bullet and spends its damage on what it meets, nearest first; leftovers carry through kills.
  function fly(b, dt) {
    const y0 = b.y;
    b.y += C.BULLET_SPEED * dt;
    for (const it of s.items) {
      if (it.dead || Math.abs(b.x - it.x) > it.w / 2 || b.y < it.y - it.h / 2 || y0 > it.y + it.h / 2) continue;
      it.flash = 0.06;
      if (it.type === "gate") it.value = Math.min(it.max, it.value + (b.dmg / it.cost) * it.base);
      else if ((it.hp -= b.dmg) <= 0) {
        it.dead = true;
        openCrate(it);
      }
      b.dmg = 0;
      return;
    }
    while (b.dmg > 1e-9) {
      let hit = null;
      for (const e of s.enemies) {
        if (e.dead || Math.abs(b.x - e.x) > e.r + 0.06 || b.y < e.y - e.r || y0 > e.y + e.r) continue;
        if (!hit || e.y < hit.y) hit = e;
      }
      if (!hit) return;
      const d = Math.min(b.dmg, hit.hp);
      hurt(hit, d);
      b.dmg -= d;
    }
  }

  function lose(n, x, y) {
    n = Math.min(n, s.squad);
    if (!n) return;
    s.squad -= n;
    emit("loss", x, y, { n });
    if (s.squad <= 0) s.over = true;
  }

  function step(dt = C.DT) {
    if (s.over) return;
    s.t += dt;
    const w = s.wave() - 1;
    if (w !== wave) planWave((wave = w));
    while (plan.length && plan[0].t <= s.t) {
      const p = plan.shift();
      addItem(p);
    }

    // Freezing slows the march itself, so ranks still to come keep their spacing.
    s.freeze = Math.max(0, s.freeze - dt);
    const march = C.FIELD * (s.freeze ? 0.3 : 1) * dt;
    gap -= march;
    while (gap <= 0) gap += addRank();

    const dx = Math.max(0.6, Math.min(C.W - 0.6, s.target)) - s.x, lim = C.SQUAD_SPEED * dt;
    s.x += Math.max(-lim, Math.min(lim, dx));

    fire(dt);
    for (const b of s.bullets) fly(b, dt);

    const reach = s.radius();
    for (const e of s.enemies) {
      if (e.dead) continue;
      e.flash -= dt;
      const k = C.KINDS[e.kind], charging = e.kind === "triangle" && e.y < C.CHARGE_Y;
      e.y = Math.max(C.SQUAD_Y, e.y - march * (charging ? C.CHARGE : 1));
      if (e.y < 4.2) { // the last stretch turns on the squad, keeping ranks: hiding in a side lane is not safe
        const lim = 3.5 * march;
        e.x += Math.max(-lim, Math.min(lim, s.x + e.dx * Math.min(1, reach) - e.x));
      }
      if (Math.hypot(e.x - s.x, e.y - C.SQUAD_Y) < reach + e.r) {
        e.dead = true;
        lose(Math.ceil(Math.max(k.bite * C.gateScale(s.t), k.share * s.squad)), e.x, e.y);
      }
    }
    for (const it of s.items) {
      if (it.dead) continue;
      it.flash -= dt;
      it.y -= C.FIELD * dt;
      if (it.y > C.SQUAD_Y + it.h / 2) continue;
      const level = it.y >= C.SQUAD_Y - it.h / 2; // once past the squad, a gate is missed or dodged for good
      if (it.type === "gate" && level && Math.abs(it.x - s.x) < it.w / 2) {
        const v = Math.round(it.value);
        it.dead = true;
        if (v > 0) {
          s.squad += v;
          emit("gain", it.x, it.y, { n: v });
        } else lose(-v, it.x, it.y);
      } else if (it.y < -1) it.dead = true;
    }
    s.enemies = s.enemies.filter((e) => !e.dead);
    s.items = s.items.filter((i) => !i.dead);
    s.bullets = s.bullets.filter((b) => b.dmg > 1e-9 && b.y < C.RANGE);
  }

  return s;
}
