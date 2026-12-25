// Horde simulation: no DOM, fixed timestep, all randomness from `rand`, so bots can play it (tests/horde.test.mjs).
// World units: x 0..9 (three lanes of 3), y grows upwards from the bottom of the screen. Enemies use the middle lane, gates and crates the sides.
const HORDE = {
  W: 9, H: 15, SQUAD_Y: 1.8, DT: 1 / 60,
  METRES: 10,         // distance per second
  WAVE: 15,           // seconds per wave; intensity follows CURVE within it
  CURVE: [0.35, 0.6, 1.2, 1.7, 0.9], // relief, build, build, squeeze, payoff
  START_SQUAD: 10, FIRE_RATE: 2.5, MAX_RATE: 6, MAX_BULLETS: 18,
  BULLET_SPEED: 26, SQUAD_SPEED: 16, ITEM_SPEED: 1.5,
  SPAWN: 3.2,         // enemies per second at intensity 1, before growth
  GATE_COST: 11,      // damage (at hpScale 1) that raises a gate by its base value
  CRATE_HP: 85,
  // The second term outgrows any compounding economy, so every run ends.
  hpScale: (t) => Math.exp(t / 34 + (t / 90) ** 2),
  gateScale: (t) => Math.exp(t / 75),
  // hp and bite (squad lost on contact) are multiplied by hpScale and gateScale
  KINDS: {
    circle: { hp: 3, bite: 2, speed: 1.25, r: 0.24 },
    triangle: { hp: 2, bite: 2, speed: 2.3, r: 0.26 },
    square: { hp: 16, bite: 8, speed: 0.95, r: 0.42 },
    boss: { hp: 110, bite: 40, speed: 0.75, r: 1 },
  },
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
  let cooldown = 0, spawnDebt = 0, wave = -1, plan = [], lastCrate = "";
  const between = (a, b) => a + rand() * (b - a);
  const emit = (type, x, y, data) => s.events.push({ type, x, y, ...data });

  function planWave(n) {
    // One crate per wave, always with a competing gate on the other side, plus gates around it.
    const side = rand() < 0.5 ? 0 : 1, start = n * C.WAVE;
    const at = (o, item, sd) => ({ t: start + o + between(-0.5, 0.5), item, side: sd });
    plan = [at(0.6, "gate", 1 - side), at(4.5, "crate", side), at(6.5, "gate", 1 - side), at(11, "gate", rand() < 0.5 ? 0 : 1)];
    if (n % 3 === 2) plan.push({ t: start + 9, boss: true });
    plan.sort((a, b) => a.t - b.t);
  }

  function addEnemy(kind) {
    const k = C.KINDS[kind], hp = k.hp * C.hpScale(s.t);
    s.enemies.push({
      kind, r: k.r, speed: k.speed * between(0.92, 1.08), hp, max: hp, flash: 0,
      bite: Math.max(1, Math.round(k.bite * C.gateScale(s.t))),
      x: kind === "boss" ? C.W / 2 : between(3 + k.r, 6 - k.r), y: C.H + k.r,
    });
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
    if (it.reward === "damage") s.damage *= 1.5;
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
      if (p.boss) addEnemy("boss");
      else addItem(p);
    }

    const intensity = C.CURVE[Math.floor(((s.t % C.WAVE) / C.WAVE) * C.CURVE.length)];
    spawnDebt += dt * intensity * C.SPAWN * Math.min(2.5, 1 + s.t / 90);
    while (spawnDebt >= 1) {
      spawnDebt--;
      const r = rand();
      addEnemy(w >= 2 && r < 0.08 ? "square" : w >= 1 && r < 0.28 ? "triangle" : "circle");
    }

    const dx = Math.max(0.6, Math.min(C.W - 0.6, s.target)) - s.x, lim = C.SQUAD_SPEED * dt;
    s.x += Math.max(-lim, Math.min(lim, dx));

    fire(dt);
    for (const b of s.bullets) fly(b, dt);

    s.freeze = Math.max(0, s.freeze - dt);
    const slow = s.freeze ? 0.3 : 1, reach = s.radius();
    for (const e of s.enemies) {
      if (e.dead) continue;
      e.flash -= dt;
      const vy = e.speed * slow * dt;
      e.y = Math.max(C.SQUAD_Y, e.y - vy);
      if (e.y < 5) e.x += Math.max(-1, Math.min(1, s.x - e.x)) * 4.5 * slow * dt; // the last stretch homes in: hiding in a side lane is not safe
      if (Math.hypot(e.x - s.x, e.y - C.SQUAD_Y) < reach + e.r) {
        e.dead = true;
        lose(e.bite, e.x, e.y);
      }
    }
    for (const it of s.items) {
      if (it.dead) continue;
      it.flash -= dt;
      it.y -= C.ITEM_SPEED * dt;
      if (it.y > C.SQUAD_Y + it.h / 2) continue;
      if (it.type === "gate" && Math.abs(it.x - s.x) < it.w / 2) {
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
    s.bullets = s.bullets.filter((b) => b.dmg > 1e-9 && b.y < C.H);
  }

  return s;
}
