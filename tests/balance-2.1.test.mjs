// 2.1: difficulty and pay of the zones (PLAN-2.1.md §4). The story of 04.12.2026:
// - after testing all zones of 2.0.4: „noch viel zu einfach … man bekommt weiterhin zu leicht Credits“. The user's
//   rule: every zone clearly harder than the one before (+20 / 40 / 60 % HP, half of it as damage), later zones and
//   heat pay less.
// - on the phone, the same day: now too hard („pro Zone etwas schwieriger“), the later zones gave no reason to leave
//   zone 1, and heat could be filled up in zone 1. So: half the step again (+10 / 20 / 30 % HP, +5 / 10 / 15 %
//   damage), the zone pay of 2.0.4 back (× 1,5 / 2,2 / 3,0) and a heat cap per zone (3 / 5 / 7 / 10; its rules:
//   tests/heat-cap.test.mjs). Heat still pays +15 % per level instead of +25 %.
// Zone 1 and the XP per zone stay. The daily keeps the 2.0.4 world: 2.0.1–2.0.4 post to the same daily boards
// (worker MIN_VERSION 2.0.1).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CONFIG } from '../src/config.js';
import * as G from '../src/game/index.js';

const near = (a, b, msg, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${msg}: ${a}, want ${b}`);
const world = (z, o = {}) => G.createWorld({ seed: 'z21', zoneIndex: z, ...o });
const zoneName = (z) => CONFIG.zones[z].name;
const capOf = (z) => CONFIG.zones[z].heatMax; // a run plays at most at its zone's heat cap

// the zones before the step (2.0.4): what CONFIG.zones holds, and what the daily plays
const V204 = {
  hp: [1, 1.4, 2.0, 2.6],
  mini: [1, 1.2, 1.45, 1.2],
  boss203: [1, 1.2, 1.45, 1.55], // 2.0.3 zone boss = the daily's
  damage: [1, 1.1, 1.2, 1.25],
  xp: [1, 1.3, 1.7, 2.3],
  credits: [1, 1.5, 2.2, 3.0],
};

test('2.1: one step per zone – horde and mini-bosses of zones 2 / 3 / 4 hold 10 / 20 / 30 % more, zone 1 stays', () => {
  assert.equal(CONFIG.zoneStep.hp, 0.1, 'the rule has one value');
  assert.equal(CONFIG.zones.length, 4);
  for (let z = 0; z < 4; z++) {
    for (const heat of [0, capOf(z)]) {
      const w = world(z, { heat });
      assert.equal(w.heat, heat);
      const h = 1 + heat * CONFIG.heat.hp;
      const f = 1 + 0.1 * z;
      near(w.mods.hp / h, V204.hp[z] * f, `${zoneName(z)}, heat ${heat}: horde`);
      near(w.mods.miniHp / h, V204.mini[z] * f, `${zoneName(z)}, heat ${heat}: mini-bosses`);
    }
  }
  // spelled out, heat 0 (2.0.4: 1 / 1,4 / 2,0 / 2,6 and 1 / 1,2 / 1,45 / 1,2; the first 2.1 build: 1 / 1,68 / 2,8 / 4,16)
  const hp = [0, 1, 2, 3].map((z) => world(z).mods.hp);
  const mini = [0, 1, 2, 3].map((z) => world(z).mods.miniHp);
  [1, 1.54, 2.4, 3.38].forEach((v, z) => near(hp[z], v, `${zoneName(z)}: horde`));
  [1, 1.32, 1.74, 1.56].forEach((v, z) => near(mini[z], v, `${zoneName(z)}: mini-bosses`));
  // „etwas schwieriger": no zone holds more than 60 % over the one before (the first 2.1 build: up to 68 %)
  for (let z = 1; z < 4; z++) assert.ok(hp[z] > hp[z - 1] * 1.3 && hp[z] < hp[z - 1] * 1.6, `${zoneName(z)}: ${hp[z] / hp[z - 1]} × the zone before`);
});

test('2.1: the zone bosses hold 45 / 55 / 65 % more than in 2.0.3, and each one more than the one before', (t) => {
  // 2.1.2 puts a step for the zone boss alone on top (tests/boss-2.1.2.test.mjs); this is the base it counts on
  const bossHp = CONFIG.zoneStep.bossHp;
  CONFIG.zoneStep.bossHp = 0;
  t.after(() => {
    CONFIG.zoneStep.bossHp = bossHp;
  });
  const hpOf = (z, o) => world(z, o).mods.bossHp * CONFIG.bosses[CONFIG.zones[z].boss].hp;
  const want = [26000, 52200, 60682.5, 66495]; // 2.0.4: 26.000 / 48.600 / 52.852,5 / 54.405; the first 2.1 build: 55.800 / 68.512,5 / 78.585
  for (let z = 0; z < 4; z++) {
    near(world(z).mods.bossHp, V204.boss203[z] * (z === 0 ? 1 : 1.35 + 0.1 * z), `${zoneName(z)}: zone boss multiplier`);
    near(hpOf(z), want[z], `${zoneName(z)}: zone boss HP`, 1e-6);
    if (z > 0) assert.ok(hpOf(z) > hpOf(z - 1) * 1.05, `${zoneName(z)}: its boss holds more than the one before`);
    // heat counts on top as before – up to the zone's cap
    near(hpOf(z, { heat: 10 }), want[z] * (1 + capOf(z) * CONFIG.heat.hp), `${zoneName(z)}, heat 10: zone boss HP`, 1e-6);
  }
});

test('2.1: half the step for what a zone deals (+5 / 10 / 15 %); the XP per zone stays', () => {
  assert.equal(CONFIG.zoneStep.damage, 0.05);
  for (let z = 0; z < 4; z++) {
    near(world(z).mods.damage, V204.damage[z] * (1 + 0.05 * z), `${zoneName(z)}: damage`);
    near(world(z, { heat: 10 }).mods.damage, V204.damage[z] * (1 + 0.05 * z) * (1 + capOf(z) * CONFIG.heat.damage), `${zoneName(z)}, heat 10: damage`);
    assert.equal(world(z).mods.xp, V204.xp[z], `${zoneName(z)}: XP as in 2.0.4 (faster levelling would undo the tougher horde)`);
  }
  [1, 1.155, 1.32, 1.4375].forEach((v, z) => near(world(z).mods.damage, v, `${zoneName(z)}: damage`));
  // every zone hits a little harder than the one before (2.0.4: zone 4 only 4 % harder than zone 3)
  for (let z = 1; z < 4; z++) assert.ok(world(z).mods.damage >= world(z - 1).mods.damage * 1.08, `${zoneName(z)}: hits harder than the zone before`);
});

test('2.1.1: later zones and heat pay a little more, never much – zone 1 is the worst farm', () => {
  // 2.1.1 (user, 04.12.2026: a run should pay about 200–500 at most): × 1 / 1.15 / 1.3 / 1.5, were × 1 / 1.5 / 2.2 / 3
  [1, 1.15, 1.3, 1.5].forEach((v, z) => near(world(z).mods.credits, v, `${zoneName(z)}: credits at heat 0`));
  // +3 % per heat level (2.1.0: +10 %, the user's decision 11; the 2.1 builds before had +15 %)
  // 2.1.3: +5 % (the user's decision, 05.12.2026 – heat has to be earned behind the zone boss now)
  assert.equal(CONFIG.heat.credits, 0.05);
  // the most a zone pays, whatever heat the profile carries: zone factor × the heat of its cap
  // (2.0.4: × 3,5 / 5,25 / 7,7 / 10,5; the first 2.1 build: × 2,5 / 3,25 / 4,0 / 5,0; with +15 %: × 1,45 / 2,625 /
  // 4,51 / 7,5)
  const top = [0, 1, 2, 3].map((z) => world(z, { heat: 10 }).mods.credits);
  // 2.1.1: × 1,09 / 1,3225 / 1,573 / 1,95 (2.1.0: × 1,3 / 2,25 / 3,74 / 6)
  // 2.1.3: × 1,15 / 1,4375 / 1,755 / 2,25
  [1.15, 1.4375, 1.755, 2.25].forEach((v, z) => near(top[z], v, `${zoneName(z)}: the most it pays`));
  for (let z = 1; z < 4; z++) assert.ok(top[z] >= top[z - 1] * 1.15, `${zoneName(z)} pays more at its cap than the zone before at its cap`);
  assert.ok(top[3] <= 2.25, 'the best zone at the highest heat pays at most 2.25 × zone 1 at heat 0');
  // at the same heat a later zone always pays more than the one before
  for (let z = 1; z < 4; z++) {
    for (let heat = 0; heat <= capOf(z - 1); heat++) {
      const a = world(z - 1, { heat }).mods.credits;
      const b = world(z, { heat }).mods.credits;
      assert.ok(b / a >= 1.1, `${zoneName(z)}, heat ${heat}: pays ${b / a} × the zone before`);
    }
  }
  // boss caches, chest credits and credit cards pay 40 % outside the daily; the daily has no such factor
  assert.equal(world(0).mods.cache, CONFIG.run.cacheScale);
  assert.equal(CONFIG.run.cacheScale, 0.4);
  assert.equal('cache' in world(0, { daily: true }).mods, false);
});

test('2.1: a step of 0 turns the rule off (the zones as CONFIG.zones holds them)', () => {
  const keep = { ...CONFIG.zoneStep };
  try {
    CONFIG.zoneStep.hp = 0;
    CONFIG.zoneStep.damage = 0;
    CONFIG.zoneStep.bossHp = 0;
    for (let z = 0; z < 4; z++) {
      const m = world(z).mods;
      near(m.hp, V204.hp[z], `${zoneName(z)}: horde`);
      near(m.miniHp, V204.mini[z], `${zoneName(z)}: mini-bosses`);
      near(m.bossHp, V204.boss203[z] * (z === 0 ? 1 : 1.35), `${zoneName(z)}: zone boss`);
      near(m.damage, V204.damage[z], `${zoneName(z)}: damage`);
    }
  } finally {
    Object.assign(CONFIG.zoneStep, keep);
  }
});

test('2.1: the daily keeps the 2.0.4 world in every zone – no step, the 2.0.3 zone boss, the old credits', () => {
  // version-coupled: 2.0.1–2.0.4 post to the same daily boards. These numbers change only together with the worker's
  // MIN_VERSION (backend/README.md), never alone.
  for (let z = 0; z < 4; z++) {
    for (const o of [{}, { heat: 9, meta: { pct: { damage: 0.5 } } }]) {
      const w = world(z, { daily: true, ...o });
      assert.deepEqual(
        w.mods,
        { hp: V204.hp[z], bossHp: V204.boss203[z], miniHp: V204.mini[z], damage: V204.damage[z], speed: 1, spawn: 1, spawnMax: 1, xp: V204.xp[z], credits: V204.credits[z], pay: CONFIG.daily.runPay * (CONFIG.zones[z].creditMul / V204.credits[z]) }, // 2.1.2: pay
        `daily in ${zoneName(z)}`,
      );
    }
  }
});

// ---------------------------------------------------------------------------------------------
// The daily, replayed: four daily runs recorded with the 2.0.4 game (tools/make-daily-golden.mjs, one per zone,
// through the mini-bosses and the zone boss). The same seed and the same inputs must give the same run summary,
// field by field – whatever 2.1 changes around the daily.
const GOLDEN = JSON.parse(readFileSync(new URL('./fixtures/daily-golden-2.0.4.json', import.meta.url), 'utf8'));

function replay(run) {
  const w = G.createWorld({ ...run.opts });
  const input = { mx: 0, my: 0, ab: 0 };
  let tick = 0; // decision ticks: one entry of run.moves per run.every frames
  let frame = 0;
  let choice = 0;
  let portal = 0;
  let guard = 0;
  const abAt = new Map(run.abilities);
  while (w.time < run.cap) {
    if (w.state === 'levelup') {
      assert.ok(++guard < 500 && choice < run.choices.length, `${run.opts.seed}: more level-ups than recorded`);
      G.applyChoice(w, run.choices[choice++]);
      continue;
    }
    if (w.state === 'portal') {
      assert.ok(++guard < 500 && portal < run.portals.length, `${run.opts.seed}: more portal decisions than recorded`);
      G.chooseExtraction(w, run.portals[portal++]);
      continue;
    }
    guard = 0;
    if (w.state !== 'playing') break;
    if (frame % run.every === 0) {
      const m = run.moves[tick++];
      assert.ok(m, `${run.opts.seed}: the run lasts longer than recorded`);
      input.mx = m[0] / run.scale;
      input.my = m[1] / run.scale;
    }
    input.ab = abAt.get(frame) || 0;
    frame++;
    G.stepWorld(w, run.dt, input);
    w.events.clear();
  }
  return { summary: G.getRunSummary(w), frames: frame, choices: choice, portals: portal };
}

test('2.1: the daily plays exactly as in 2.0.4 – same seed and inputs, same summary in every zone', () => {
  assert.equal(GOLDEN.from, '2.0.4');
  assert.deepEqual(GOLDEN.runs.map((r) => r.opts.zoneIndex), [0, 1, 2, 3], 'one recorded daily run per zone');
  for (const run of GOLDEN.runs) {
    assert.equal(run.opts.daily, true);
    const r = replay(run);
    const name = `daily ${run.opts.seed} in ${zoneName(run.opts.zoneIndex)}`;
    assert.equal(r.frames, run.frames, `${name}: frames played`);
    assert.equal(r.choices, run.choices.length, `${name}: level-ups`);
    // 2.1.2: a daily run banks what a normal run banks (CONFIG.daily.runPay, world.mods.pay) – the only fields that
    // may differ are the credits; everything else, and with it every random draw, is as recorded
    const got = JSON.parse(JSON.stringify(r.summary));
    const pay = CONFIG.daily.runPay * (CONFIG.zones[run.opts.zoneIndex].creditMul / V204.credits[run.opts.zoneIndex]);
    for (const k of ['credits', 'creditsKept']) {
      assert.ok(Math.abs(got[k] - run.summary[k] * pay) <= Math.max(3, run.summary[k] * pay * 0.03), `${name}: ${k} ${got[k]}, 2.0.4 had ${run.summary[k]} × ${pay}`);
      got[k] = run.summary[k];
    }
    assert.deepEqual(got, run.summary, `${name}: the run summary differs from 2.0.4`);
  }
  // … and with a pay of 1 the credits are the recorded ones too
  const keep = CONFIG.daily.runPay;
  try {
    CONFIG.daily.runPay = V204.credits[0] / CONFIG.zones[0].creditMul;
    const run = GOLDEN.runs[0];
    assert.deepEqual(JSON.parse(JSON.stringify(replay(run).summary)), run.summary, 'pay 1: the run summary of 2.0.4, credits included');
  } finally {
    CONFIG.daily.runPay = keep;
  }
  // the recorded runs really meet what 2.1 changes outside the daily: mini-bosses and the zone boss
  assert.ok(GOLDEN.runs.every((r) => r.summary.miniBossKills >= 1), 'every recorded run fights a mini-boss');
  assert.ok(GOLDEN.runs.filter((r) => r.reachedZoneBoss).length >= 3, 'at least three recorded runs fight the zone boss');
});
