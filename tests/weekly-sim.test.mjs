// 2.2 C (PLAN-2.2.md C, the user's „Ja, alle annehmen“ of 08.12.2026): the weekly challenge in the simulation. A
// weekly run is createWorld({ weekly: { week, mutators, pay } }): fair like the daily (heat 0, no meta bonuses, no
// relic, no ad reroll, the fixed aim box), but in the world of a normal run (zone step, CONFIG.xp, credit flow) – its
// rules are its mutators' (game/rules.js buildWeekRules), and what it banks is × pay (user decision F1). This file:
// the builder, the fair world, each mutator's effect, the summary keys, the credits (no mutator pays more, pay
// scales the banked credits only) and the daily that never plays a week. Snapshots: tests/snapshot.test.mjs; normal
// runs unchanged: tests/run-golden.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/config.js';
import * as G from '../src/game/index.js';
import { bossKilled, spawnBossAt } from '../src/game/bosses.js';
import { killEnemy } from '../src/game/combat.js';
import { spawnEnemy } from '../src/game/enemies.js';
import { updateDirectorValues } from '../src/game/spawner.js';

const DT = 1 / 60;
const IDLE = { mx: 0, my: 0, ab: 0 };
const WEEK = '2026-12-07';
const MUTATORS = CONFIG.weekly.mutators.order;
// what every key of world.rules is in a run without rules (tests/relics-sim.test.mjs pins the same)
const NEUTRAL = { maxHp: 1, damage: 1, cooldown: 1, weaponSlots: 0, weaponSteps: 1, creditFill: true, noAbilities: false, stormZone: -1, portalLife: 0, bossAt: 0, miniFirstAt: 0, eliteMul: 1, enemySpeed: 1 };
// a mid-level shop with a worn bonus skin – what a weekly run must ignore
const META = {
  add: { armor: 1, regen: 0.2, crit: 0.06 },
  pct: { maxHp: 0.24, damage: 0.18, moveSpeed: 0.08, cooldown: -0.12, magnet: 0.24, area: 0.1, creditGain: 0.16, luck: 0.16 },
  mul: { damage: 1.2, maxHp: 1.2 },
  rerolls: 2,
  revives: 1,
  retention: 0.1,
  weapons: ['railgun'],
  abilities: { nova: 3, dash: 2, storm: 2 },
};

const near = (a, b, msg, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps * Math.max(1, Math.abs(b)), `${msg}: ${a}, want ${b}`);
const plain = (s) => JSON.parse(JSON.stringify(s));
const label = (v) => (typeof v === 'string' ? `'${v}'` : JSON.stringify(v) ?? String(v));
const week = (mutators, pay) => (pay === undefined ? { week: WEEK, mutators } : { week: WEEK, mutators, pay });
// the pairs of the plan (CONFIG.weekly.rotations), each once
const PAIRS = [...new Set(CONFIG.weekly.rotations.filter((r) => r.mutators.length === 2).map((r) => r.mutators.join('+')))].map((k) => k.split('+'));

/** Plays `opts` with the bot until `seconds` or the run ends, as tests/relics-sim.test.mjs does (the golden's recorder). */
function botRun(opts, seconds, policy) {
  return botRunOn(G.createWorld(opts), seconds, policy);
}

function botRunOn(w, seconds, policy = { extractAt: 0, extractFinal: true, abilities: true }) {
  w.bot = { ...policy };
  const held = { mx: 0, my: 0, ab: 0 };
  const input = { mx: 0, my: 0, ab: 0 };
  let frame = 0;
  let guard = 0;
  while (w.time < seconds) {
    if (w.state === 'levelup') {
      assert.ok(++guard < 500, 'level-up loop');
      G.applyChoice(w, G.botChoose(w));
      continue;
    }
    if (w.state === 'portal') {
      assert.ok(++guard < 500, 'portal loop');
      G.chooseExtraction(w, G.botPortal(w));
      continue;
    }
    guard = 0;
    if (w.state !== 'playing') break;
    if (frame % 12 === 0) {
      G.botInput(w, held);
      input.mx = Math.round(held.mx * 64) / 64;
      input.my = Math.round(held.my * 64) / 64;
    }
    input.ab = held.ab || 0;
    held.ab = 0;
    frame++;
    G.stepWorld(w, DT, input);
    w.events.clear();
  }
  return { w, summary: plain(G.getRunSummary(w)) };
}

/** A test mutator in CONFIG.weekly.mutators (and its order) for the duration of fn (removed afterwards). */
function withMutator(id, def, fn) {
  const M = CONFIG.weekly.mutators;
  M[id] = def;
  M.order.push(id);
  try {
    return fn();
  } finally {
    delete M[id];
    M.order.pop();
  }
}

// --- the builder -------------------------------------------------------------------------------

test('2.2 C: buildWeekRules – the mutators\' rules in a fresh plain object, every other key neutral, creditFill false', () => {
  assert.deepEqual(MUTATORS, ['single', 'elite', 'turbo', 'glasscannon']);
  const of = (ids, rules) => ({ id: `week:${ids.join('+')}`, ...NEUTRAL, ...rules, creditFill: false });
  // spelled out: what the four mutators play with (CONFIG.weekly.mutators, group V)
  assert.deepEqual(G.buildWeekRules(['single']), of(['single'], { weaponSlots: 1 }));
  assert.deepEqual(G.buildWeekRules(['elite']), of(['elite'], { eliteMul: 3 }));
  assert.deepEqual(G.buildWeekRules(['turbo']), of(['turbo'], { enemySpeed: 1.2 }));
  assert.deepEqual(G.buildWeekRules(['glasscannon']), of(['glasscannon'], { damage: 1.75, maxHp: 0.6 }));
  for (const id of MUTATORS) {
    const r = G.buildWeekRules([id]);
    assert.ok(Object.getPrototypeOf(r) === Object.prototype, `${id}: a plain object`);
    assert.deepEqual(Object.keys(r), ['id', ...Object.keys(NEUTRAL)], `${id}: the keys of a relic's rules, in their order`);
    assert.deepEqual(r, of([id], CONFIG.weekly.mutators[id].rules), `${id}: its CONFIG rules`);
    // fresh: a new object per call, never a CONFIG object
    assert.notEqual(G.buildWeekRules([id]), r);
    r.maxHp = 0.123;
    assert.notEqual(G.buildWeekRules([id]).maxHp, 0.123);
  }
  // the pairs of the plan merge both rule sets; the id keeps the plan's order
  assert.ok(PAIRS.length >= 5, `the plan has pairs (${PAIRS.length})`);
  for (const ids of PAIRS) {
    const rules = { ...CONFIG.weekly.mutators[ids[0]].rules, ...CONFIG.weekly.mutators[ids[1]].rules };
    assert.deepEqual(G.buildWeekRules(ids), of(ids, rules), ids.join('+'));
    assert.equal(G.buildWeekRules([ids[1], ids[0]]).id, `week:${ids[1]}+${ids[0]}`);
  }
  // every row of the plan builds
  for (const row of CONFIG.weekly.rotations) assert.notEqual(G.buildWeekRules(row.mutators), null, `${row.week}: ${row.mutators}`);
  // the relic builder knows no mutator (and the weekly builder no relic)
  for (const id of MUTATORS) assert.equal(G.buildRules(id, {}), null, `buildRules('${id}')`);
});

test('2.2 C: buildWeekRules is null for anything but 1–2 known mutators without a shared key', () => {
  const bad = [
    undefined, null, 7, 'single', {}, { 0: 'single', length: 1 }, [], ['single', 'elite', 'turbo'], [undefined], [null], [7], [['single']],
    ['zz'], ['SINGLE'], [' single'], ['order'], ['toString'], ['constructor'], ['__proto__'], ['hasOwnProperty'],
    ['single', 'single'], ['single', 'zz'], ['zz', 'single'], ['single', 7],
    ...CONFIG.relics.order.map((id) => [id]), ['single', 'glass'],
  ];
  for (const ids of bad) assert.equal(G.buildWeekRules(ids), null, label(ids));
  // a relic id never becomes a mutator, even when listed as one
  withMutator('glass', { rules: { eliteMul: 2 } }, () => assert.equal(G.buildWeekRules(['glass']), null, 'a relic id'));
  // two mutators on the same key: null (which one wins would be a guess)
  withMutator('zzelite', { rules: { eliteMul: 2 } }, () => {
    assert.notEqual(G.buildWeekRules(['zzelite']), null);
    assert.equal(G.buildWeekRules(['elite', 'zzelite']), null, 'eliteMul twice');
    assert.notEqual(G.buildWeekRules(['turbo', 'zzelite']), null);
  });
  withMutator('zzhp', { rules: { maxHp: 0.8 } }, () => assert.equal(G.buildWeekRules(['glasscannon', 'zzhp']), null, 'maxHp twice'));
  // a mutator without a rules object is none
  for (const def of [{}, { rules: null }, { rules: [1] }, { rules: 'x' }, null, 'single']) {
    withMutator('zzbad', def, () => assert.equal(G.buildWeekRules(['zzbad']), null, label(def)));
  }
  // a listed id without a definition, and a definition that is not listed
  CONFIG.weekly.mutators.order.push('zzgone');
  try {
    assert.equal(G.buildWeekRules(['zzgone']), null, 'listed without a definition');
  } finally {
    CONFIG.weekly.mutators.order.pop();
  }
  CONFIG.weekly.mutators.zzhidden = { rules: { eliteMul: 2 } };
  try {
    assert.equal(G.buildWeekRules(['zzhidden']), null, 'defined but not in order');
  } finally {
    delete CONFIG.weekly.mutators.zzhidden;
  }
});

test('2.2 C: eliteMul (whole 1–4) and enemySpeed (1–1.5) – a value out of range or of the wrong kind is the neutral one', () => {
  const good = { eliteMul: [1, 2, 3, 4], enemySpeed: [1, 1.05, 1.2, 1.5] };
  const bad = { eliteMul: [0, 5, 2.5, -1, NaN, Infinity, '3', null, true], enemySpeed: [0.99, 1.51, 0, -1.2, NaN, Infinity, '1.2', null] };
  for (const k of Object.keys(good)) {
    for (const v of good[k]) withMutator('zztest', { rules: { [k]: v } }, () => assert.equal(G.buildWeekRules(['zztest'])[k], v, `${k} ${label(v)}`));
    for (const v of bad[k]) {
      withMutator('zztest', { rules: { [k]: v } }, () => assert.deepEqual(G.buildWeekRules(['zztest']), { id: 'week:zztest', ...NEUTRAL, creditFill: false }, `${k} ${label(v)}`));
    }
  }
  // a mutator cannot switch the credit filler back on, nor set a key that is no rule
  withMutator('zztest', { rules: { creditFill: true, speed: 3 } }, () => assert.deepEqual(G.buildWeekRules(['zztest']), { id: 'week:zztest', ...NEUTRAL, creditFill: false }));
  // a relic may use the new keys as well (range-checked the same way); none does today
  for (const id of CONFIG.relics.order) {
    const r = G.buildRules(id, {});
    assert.equal(r.eliteMul, 1, id);
    assert.equal(r.enemySpeed, 1, id);
  }
});

// --- the world ---------------------------------------------------------------------------------

test('2.2 C: a weekly run is fair – heat 0, no meta, no relic, whatever is passed; the week and its rules in the world', () => {
  for (const ids of [['single'], ['elite'], ['turbo'], ['glasscannon'], ...PAIRS]) {
    const name = ids.join('+');
    const opt = week(ids);
    const w = G.createWorld({ seed: 'wk-fair', characterId: 'nova', zoneIndex: 2, heat: 5, meta: META, relic: 'glass', weekly: opt, lockedAbilities: [] });
    const n = G.createWorld({ seed: 'wk-fair', characterId: 'nova', zoneIndex: 2, lockedAbilities: [] });
    assert.equal(w.daily, false, `${name}: never the daily`);
    assert.deepEqual(w.weekly, { week: WEEK, mutators: ids }, `${name}: world.weekly`);
    assert.notEqual(w.weekly.mutators, ids, `${name}: a copy of the mutators`);
    assert.equal(w.heat, 0, `${name}: heat`);
    assert.equal(w.meta, null, `${name}: meta`);
    assert.deepEqual(w.rules, G.buildWeekRules(ids), `${name}: the mutators' rules, not the relic's`);
    // the world of a normal run at heat 0 without a shop: the same mods (zone step, cache, boss step), pay 1
    assert.deepEqual(w.mods, n.mods, `${name}: mods`);
    assert.equal(w.rerolls, CONFIG.run.freeRerolls, `${name}: no shop rerolls`);
    assert.equal(w.autoRevives, 0, `${name}: no Phönix`);
    assert.equal(w.retention, n.retention, `${name}: no vault`);
    for (const key of CONFIG.abilities.order) assert.equal(w.abilities[key].level, 1, `${name}: ${key} at level 1`);
    if (!ids.includes('glasscannon')) assert.deepEqual(w.stats, n.stats, `${name}: the stats of a run without a shop`);
  }
  // the zone step applies (the daily has none) and CONFIG.xp (the daily keeps CONFIG.xpDaily)
  const w = G.createWorld({ seed: 'wk-step', zoneIndex: 3, weekly: week(['turbo']) });
  const d = G.createWorld({ seed: 'wk-step', zoneIndex: 3, daily: true });
  assert.ok(w.mods.hp > d.mods.hp * 1.2, `zone step: ${w.mods.hp} vs the daily's ${d.mods.hp}`);
  assert.ok('cache' in w.mods && 'bossPay' in w.mods && !('cache' in d.mods), 'the 2.1 world, not the daily\'s');
  w.debug.god = true;
  for (let i = 0; i < 24; i++) {
    G.cheats.levelUp(w, 1);
    while (w.state === 'levelup') G.applyChoice(w, 0);
  }
  assert.equal(w.level, 25);
  assert.equal(w.xpToNext, G.xpForLevel(25, false), 'CONFIG.xp');
  assert.notEqual(G.xpForLevel(25, false), G.xpForLevel(25, true), 'the two curves differ there');
});

test('2.2 C: garbage is no weekly run – the world plays as without the option', () => {
  const opts = { seed: 'wk-garbage', characterId: 'krait', zoneIndex: 1, heat: 3, meta: META, relic: 'solo' };
  const want = G.createWorld(opts);
  const garbage = [
    undefined, null, 7, 'single', [], ['single'], {}, { week: WEEK }, { mutators: ['single'] },
    { week: '2026-12-7', mutators: ['single'] }, { week: 20261207, mutators: ['single'] }, { week: `${WEEK} `, mutators: ['single'] },
    week([]), week(['zz']), week(['glass']), week(['single', 'single']), week(['single', 'elite', 'turbo']), week('single'),
  ];
  for (const weekly of garbage) {
    const w = G.createWorld({ ...opts, weekly });
    assert.equal(w.weekly, null, label(weekly));
    assert.equal(w.heat, want.heat, label(weekly));
    assert.equal(w.meta, opts.meta, label(weekly));
    assert.deepEqual(w.rules, want.rules, `${label(weekly)}: the relic as without it`);
    assert.deepEqual(w.mods, want.mods, label(weekly));
    const s = G.getRunSummary(w);
    assert.equal('weekly' in s || 'mutators' in s, false, label(weekly));
    assert.equal(s.relic, 'solo');
  }
  // a normal run has world.weekly null (the snapshot's shape) and none of the new summary keys
  const n = G.createWorld({ seed: 'wk-garbage' });
  assert.ok('weekly' in n && n.weekly === null);
  const s = G.getRunSummary(n);
  for (const k of ['weekly', 'mutators', 'relic']) assert.equal(k in s, false, k);
});

test('2.2 C: pay – mods.pay is pay within [0.05, 1]; anything but a finite number is 1', () => {
  const cases = [
    [0.5, 0.5], [1, 1], [0.8695652173913044, 0.8695652173913044], [0.05, 0.05], [0.01, 0.05], [0, 0.05], [-1, 0.05], [1.5, 1], [7, 1],
    [undefined, 1], [null, 1], [NaN, 1], [Infinity, 1], [-Infinity, 1], ['0.5', 1], [[0.5], 1], [true, 1],
  ];
  for (const [pay, want] of cases) {
    const w = G.createWorld({ seed: 'wk-pay', weekly: week(['elite'], pay) });
    assert.equal(w.mods.pay, want, `pay ${label(pay)}`);
  }
  // pay never reaches the daily or a normal run
  assert.equal(G.createWorld({ seed: 'wk-pay', weekly: { ...week(['elite']), pay: 0.5 }, daily: true }).mods.pay, G.createWorld({ seed: 'wk-pay', daily: true }).mods.pay);
  assert.equal(G.createWorld({ seed: 'wk-pay', weekly: { week: 'x', mutators: ['elite'], pay: 0.5 } }).mods.pay, 1);
});

test('2.2 C: the daily wins – a daily with a week is the plain daily (same world, same bot run)', () => {
  const opts = { seed: 'daily-2026-12-08', characterId: 'vex', daily: true, view: { w: 400, h: 866 } };
  const d = G.createWorld(opts);
  for (const ids of [['single'], ['glasscannon'], ...PAIRS]) {
    const w = G.createWorld({ ...opts, weekly: week(ids, 0.5) });
    assert.equal(w.weekly, null, ids.join('+'));
    assert.equal(w.rules, null, ids.join('+'));
    assert.deepEqual(w.mods, d.mods, ids.join('+'));
    assert.deepEqual(w.stats, d.stats, ids.join('+'));
  }
  const want = botRun(opts, 240).summary;
  assert.ok(want.time >= 60, `the daily run lasts (${want.time} s)`);
  for (const ids of [['elite'], ['single', 'turbo']]) assert.deepEqual(botRun({ ...opts, weekly: week(ids, 0.5) }, 240).summary, want, ids.join('+'));
});

test('2.2 C: a weekly run with heat, meta and a relic passed plays exactly the run without them (bot, 240 s)', () => {
  const opts = { seed: 'weekly-2026-12-07', characterId: 'vex', zoneIndex: 0, view: { w: 400, h: 866 }, lockedAbilities: [], weekly: week(['single']) };
  const want = botRun(opts, 240).summary;
  assert.ok(want.time >= 60, `the run lasts (${want.time} s)`);
  assert.deepEqual(botRun({ ...opts, heat: 3, meta: META, relic: 'rush' }, 240).summary, want);
  assert.deepEqual(botRun({ ...opts, weekly: { ...week(['single']), pay: 1 } }, 240).summary, want, 'pay 1 is pay left out');
});

test('2.2 C: the summary names the week and its mutators – only in a weekly run; a daily summary has neither, nor a relic', () => {
  for (const ids of [['single'], ['turbo'], ...PAIRS]) {
    const w = G.createWorld({ seed: 'wk-sum', relic: 'glass', weekly: week(ids) });
    const s = G.getRunSummary(w);
    assert.equal(s.weekly, WEEK);
    assert.deepEqual(s.mutators, ids);
    assert.notEqual(s.mutators, w.weekly.mutators, 'a copy');
    assert.equal('relic' in s, false, `${ids}: no relic (its rules are the mutators')`);
    assert.equal(s.daily, false);
    assert.equal(s.heat, 0);
    // a weekly run that ended keeps them
    G.abandonRun(w);
    const e = G.getRunSummary(w);
    assert.equal(e.weekly, WEEK);
    assert.deepEqual(e.mutators, ids);
  }
  const d = G.createWorld({ seed: 'daily-2026-12-08', daily: true, relic: 'glass', weekly: week(['elite']) });
  assert.equal(d.rules, null);
  const ds = G.getRunSummary(d);
  for (const k of ['weekly', 'mutators', 'relic']) assert.equal(k in ds, false, `daily: ${k}`);
  // the summary of a normal run keeps exactly its keys of 2.2 B (the golden compares it field by field)
  const keys = Object.keys(G.getRunSummary(G.createWorld({ seed: 'wk-sum' })));
  assert.deepEqual(Object.keys(G.getRunSummary(G.createWorld({ seed: 'wk-sum', weekly: week(['elite']) }))), [...keys, 'weekly', 'mutators']);
});

test('2.2 C: no rewarded reroll and the fixed aim box in a weekly run, as in the daily', () => {
  const w = G.createWorld({ seed: 'wk-ads', weekly: week(['elite']) });
  assert.equal(G.adRerollsLeft(w), 0);
  assert.equal(G.grantRerolls(w, 1), 0);
  G.cheats.levelUp(w, 1);
  w.rerolls = 0;
  assert.equal(G.canAdReroll(w), false);
  assert.ok(G.adRerollsLeft(G.createWorld({ seed: 'wk-ads' })) > 0, 'a normal run has them');
  // the screen does not matter: two screens, the same weekly run (a normal run aims within its own view)
  const opts = { seed: 'wk-aim', characterId: 'nova', zoneIndex: 0, lockedAbilities: [] };
  const a = botRun({ ...opts, view: { w: 400, h: 866 }, weekly: week(['turbo']) }, 150).summary;
  const b = botRun({ ...opts, view: { w: 1600, h: 1600 }, weekly: week(['turbo']) }, 150).summary;
  assert.deepEqual(b, a, 'the weekly run differs by screen');
  const na = botRun({ ...opts, view: { w: 400, h: 866 } }, 150).summary;
  const nb = botRun({ ...opts, view: { w: 1600, h: 1600 } }, 150).summary;
  assert.notDeepEqual(nb, na, 'a normal run aims by its view (the check above would prove nothing otherwise)');
});

// --- the mutators ------------------------------------------------------------------------------

test('2.2 C EINZELKÄMPFER: 60 level-ups and chests – only the start weapon, +1 level per card, never a credit card', () => {
  for (const characterId of ['vex', 'nova']) {
    const w = G.createWorld({ seed: `wk-single-${characterId}`, characterId, weekly: week(['single']) });
    w.debug.god = true;
    const start = w.character.startWeapon;
    const wp = w.weapons[0];
    let ups = 0;
    let complete = 0;
    for (let i = 0; i < 60; i++) {
      if (i % 5 === 4) w.pendingChests++;
      G.cheats.levelUp(w, 1);
      assert.equal(w.state, 'levelup');
      while (w.state === 'levelup') {
        const offer = w.levelChoices;
        const name = `${characterId}, ${w.choiceSource} at level ${w.level}`;
        assert.ok(offer.length >= 1, `${name}: an offer`);
        assert.equal(offer.some((c) => c.kind === 'weapon'), false, `${name}: a new-weapon card`);
        assert.equal(offer.some((c) => c.kind === 'credits'), false, `${name}: a credit card`);
        for (const c of offer) {
          if (c.kind !== 'upgrade') continue;
          assert.equal(c.id, start, `${name}: an upgrade of another weapon`);
          if (w.choiceSource === 'level') {
            assert.equal(c.level, wp.level + 1, `${name}: +1 per card (no weaponSteps)`);
            ups++;
          }
        }
        if (offer.every((c) => c.kind === 'heal')) complete++;
        G.applyChoice(w, 0);
      }
    }
    assert.equal(w.weapons.length, 1, `${characterId}: one weapon`);
    assert.equal(w.weapons[0], wp);
    assert.ok(ups >= 1, `${characterId}: the weapon was offered (${ups})`);
    assert.ok(complete >= 5, `${characterId}: a complete build gets the heal card alone (${complete})`);
  }
  // every week has no credit filler, whatever its mutators: a complete build in an ELITE-JAGD week too
  const e = G.createWorld({ seed: 'wk-fill', weekly: week(['elite']) });
  e.debug.god = true;
  G.cheats.maxWeapons(e, false);
  let fill = 0;
  let heal = 0;
  for (let i = 0; i < 60; i++) {
    G.cheats.levelUp(e, 1);
    while (e.state === 'levelup') {
      if (e.levelChoices.some((c) => c.kind === 'credits')) fill++;
      if (e.levelChoices.every((c) => c.kind === 'heal')) heal++;
      G.applyChoice(e, 0);
    }
  }
  assert.equal(fill, 0, 'a credit card in an ELITE-JAGD week');
  assert.ok(heal >= 1, `the build got complete (${heal})`);
});

/** Plays `opts` standing still without weapons, every enemy removed after each step (no loot, nothing dies by the
 * player): the director then spawns by its own clock alone. Returns the spawns in order and the world. */
function spawnLog(opts, until) {
  const w = G.createWorld(opts);
  w.debug.god = true;
  w.weapons.length = 0;
  w.nextMiniBossAt = Infinity; // no boss: its fight would depend on where the (elite) enemies stand
  const log = [];
  let guard = 0;
  while (w.time < until) {
    if (w.state === 'portal') {
      assert.ok(++guard < 500);
      G.chooseExtraction(w, false);
      continue;
    }
    guard = 0;
    assert.equal(w.state, 'playing');
    G.stepWorld(w, DT, IDLE);
    w.events.clear();
    const fresh = [];
    for (let i = 0; i < w.enemies.count; i++) {
      const e = w.enemies.items[i];
      if (!e.alive) continue;
      fresh.push(e);
      e.alive = false;
    }
    fresh.sort((a, b) => a.id - b.id);
    for (const e of fresh) log.push({ type: e.type, elite: e.elite, boss: e.boss });
  }
  return { w, log };
}

test('2.2 C ELITE-JAGD: the elite chance × 3 after its cap – the same spawn draws, the same types, more of them elite', () => {
  const ec = CONFIG.elite;
  const n = G.createWorld({ seed: 'wk-elite' });
  const e = G.createWorld({ seed: 'wk-elite', weekly: week(['elite']) });
  for (const t of [0, 44, ec.minTime, 60, 180, 300, 420, 900, 3600]) {
    n.time = t;
    e.time = t;
    updateDirectorValues(n);
    updateDirectorValues(e);
    assert.equal(e.director.eliteChance, n.director.eliteChance * 3, `at ${t} s`);
    assert.ok(n.director.eliteChance <= ec.maxChance, `at ${t} s: the cap holds without the mutator`);
  }
  near(e.director.eliteChance, ec.maxChance * 3, 'the cap × 3 late in the run');
  let elitesN = 0;
  let elitesE = 0;
  for (const seed of ['wk-elite-a', 'wk-elite-b', 'wk-elite-c']) {
    const a = spawnLog({ seed, zoneIndex: 0 }, 295);
    const b = spawnLog({ seed, zoneIndex: 0, weekly: week(['elite']) }, 295);
    assert.ok(a.log.length > 300, `${seed}: enemies came (${a.log.length})`);
    assert.deepEqual(b.log.map((x) => `${x.type}/${x.boss}`), a.log.map((x) => `${x.type}/${x.boss}`), `${seed}: the same enemies in the same order`);
    // the same roll against a three times higher bar: every elite of the normal run is an elite here too
    for (let i = 0; i < a.log.length; i++) if (a.log[i].elite) assert.equal(b.log[i].elite, true, `${seed}: spawn ${i}`);
    elitesN += a.log.filter((x) => x.elite).length;
    elitesE += b.log.filter((x) => x.elite).length;
    assert.equal(b.w.rngSpawn.next(), a.w.rngSpawn.next(), `${seed}: the spawn stream is at the same place`);
  }
  assert.ok(elitesE >= elitesN * 2 && elitesE > elitesN + 5, `about three times the elites: ${elitesE} vs ${elitesN}`);
});

test('2.2 C TURBO-HORDE: enemies and their shots × 1.2 – the bosses keep their pace', () => {
  const R = CONFIG.weekly.mutators.turbo.rules.enemySpeed;
  assert.equal(R, 1.2);
  for (const z of [0, 2]) {
    const n = G.createWorld({ seed: 'wk-turbo', zoneIndex: z });
    const t = G.createWorld({ seed: 'wk-turbo', zoneIndex: z, weekly: week(['turbo']) });
    for (const type of Object.keys(CONFIG.enemies)) {
      for (const elite of [false, true]) {
        const a = spawnEnemy(n, type, n.player.x + 300, n.player.y, elite, false, null);
        const b = spawnEnemy(t, type, t.player.x + 300, t.player.y, elite, false, null);
        near(b.speed, a.speed * R, `zone ${z + 1}: ${type}${elite ? ' (elite)' : ''} speed`);
        assert.equal(b.hp, a.hp, `${type}: hp`);
        assert.equal(b.damage, a.damage, `${type}: damage`);
      }
    }
    // a splitter's children
    const ca = spawnEnemy(n, 'glitch', n.player.x + 300, n.player.y, false, true, CONFIG.enemies.splitter);
    const cb = spawnEnemy(t, 'glitch', t.player.x + 300, t.player.y, false, true, CONFIG.enemies.splitter);
    near(cb.speed, ca.speed * R, `zone ${z + 1}: a splitter child`);
    // the bosses: the same speed and the same pattern pace
    for (const kind of [1, 2]) {
      const zone = CONFIG.zones[z];
      const ba = spawnBossAt(n, zone.boss, kind, n.player.x + 400, n.player.y);
      const bb = spawnBossAt(t, zone.boss, kind, t.player.x + 400, t.player.y);
      assert.equal(bb.speed, ba.speed, `zone ${z + 1}: boss kind ${kind} speed`);
      assert.equal(t.bossState.spdMul, n.bossState.spdMul, `zone ${z + 1}: boss pattern pace`);
    }
  }
  // the shots: a shooter next to the player fires in the next step – single and elite (three-way spread)
  for (const elite of [false, true]) {
    const shot = (w) => {
      w.enemies.clear();
      w.enemyBullets.clear();
      const s = spawnEnemy(w, 'shooter', w.player.x + 120, w.player.y, elite, false, null);
      s.cdT = 0.0001;
      G.stepWorld(w, DT, IDLE);
      const v = [];
      for (let i = 0; i < w.enemyBullets.count; i++) {
        const b = w.enemyBullets.items[i];
        if (b.alive) v.push(Math.hypot(b.vx, b.vy));
      }
      return v;
    };
    const a = shot(G.createWorld({ seed: 'wk-shot' }));
    const b = shot(G.createWorld({ seed: 'wk-shot', weekly: week(['turbo']) }));
    assert.equal(a.length, elite ? 3 : 1, `the shooter fired (${a.length})`);
    assert.equal(b.length, a.length);
    for (let i = 0; i < a.length; i++) near(b[i], a[i] * R, `${elite ? 'elite ' : ''}shot ${i}`);
    near(a[0], CONFIG.enemies.shooter.bulletSpeed, 'the plain shot at heat 0');
  }
  // the other mutators leave the pace alone
  const n = G.createWorld({ seed: 'wk-turbo' });
  for (const ids of [['single'], ['elite'], ['glasscannon']]) {
    const w = G.createWorld({ seed: 'wk-turbo', weekly: week(ids) });
    assert.equal(spawnEnemy(w, 'brute', 300, 0, false, false, null).speed, spawnEnemy(n, 'brute', 300, 0, false, false, null).speed, ids.join('+'));
  }
});

test('2.2 C GLASKANONE: max HP × 0.6 before the floor, damage × 1.75 on the final stat', () => {
  const R = CONFIG.weekly.mutators.glasscannon.rules;
  for (const characterId of ['vex', 'nova', 'krait']) {
    const n = G.createWorld({ seed: 'wk-glass', characterId });
    const g = G.createWorld({ seed: 'wk-glass', characterId, weekly: week(['glasscannon']) });
    const want = n.stats.maxHp * R.maxHp;
    assert.ok(g.stats.maxHp === Math.floor(want) || g.stats.maxHp === Math.ceil(want), `${characterId}: max HP ${g.stats.maxHp}, 0.6 × ${n.stats.maxHp}`);
    assert.equal(g.stats.damage, n.stats.damage * R.damage, `${characterId}: damage`);
    assert.equal(g.player.hp, g.stats.maxHp, `${characterId}: starts at its max HP`);
    for (const k of Object.keys(n.stats)) if (k !== 'maxHp' && k !== 'damage') assert.equal(g.stats[k], n.stats[k], `${characterId}: ${k}`);
  }
  // the floor (CONFIG.stats.min.maxHp) holds after the factor: raised above 0.6 × the runner's HP for this check
  const min = CONFIG.stats.min;
  const old = min.maxHp;
  const base = G.createWorld({ seed: 'wk-glass' }).stats.maxHp;
  min.maxHp = Math.round(base * 0.8);
  try {
    assert.equal(G.createWorld({ seed: 'wk-glass' }).stats.maxHp, base, 'the floor below the normal HP');
    assert.equal(G.createWorld({ seed: 'wk-glass', weekly: week(['glasscannon']) }).stats.maxHp, min.maxHp, 'the floor, not 0.6 ×');
  } finally {
    min.maxHp = old;
  }
});

// --- credits ---------------------------------------------------------------------------------

/** Credit coins (tier 0) and boss loot (caches of tier 1 and chests) on the field: their worth and their number. */
function fieldPay(w) {
  const out = { coins: 0, nCoins: 0, loot: 0, nLoot: 0 };
  for (let i = 0; i < w.pickups.count; i++) {
    const p = w.pickups.items[i];
    if (!p.alive) continue;
    if (p.kind === 'credit' && p.tier !== 1) {
      out.coins += p.value;
      if (p.value > 0) out.nCoins++;
    } else if (p.kind === 'chest' || (p.kind === 'credit' && p.tier === 1)) {
      out.loot += p.value;
      out.nLoot++;
    }
  }
  return out;
}

/** The same kills (400 brutes, every `eliteEvery`-th an elite; 0 = none) and boss kills, in the world of `opts`. */
function killPay(opts, eliteEvery) {
  const w = G.createWorld(plain(opts));
  w.time = 200;
  w.pickups.clear();
  for (let i = 0; i < 400; i++) killEnemy(w, spawnEnemy(w, 'brute', w.player.x + 300 + i, w.player.y, eliteEvery > 0 && i % eliteEvery === 0, false, null));
  const kills = fieldPay(w);
  w.pickups.clear();
  const zone = CONFIG.zones[w.zoneIndex];
  bossKilled(w, spawnBossAt(w, zone.boss, 1, w.player.x + 400, w.player.y));
  const mini = fieldPay(w);
  w.pickups.clear();
  bossKilled(w, spawnBossAt(w, zone.boss, 2, w.player.x + 400, w.player.y));
  const boss = fieldPay(w);
  return { mods: plain(w.mods), creditGain: w.stats.creditGain, kills, mini, boss };
}

test('2.2 C: the same kills pay the same with and without a mutator – ELITE-JAGD\'s elites pay no more', () => {
  for (let z = 0; z < CONFIG.zones.length; z++) {
    const zone = CONFIG.zones[z];
    const opts = { seed: `wk-pay-${z}`, runId: `wk-pay-${z}`, characterId: 'vex', zoneIndex: z };
    const none = killPay(opts, 0);
    assert.ok(none.kills.coins > 50 && none.mini.nLoot === 2 && none.boss.nLoot === 2, `${zone.name}: the kills pay, each boss leaves a cache and a chest (${JSON.stringify(none)})`);
    for (const ids of [['single'], ['elite'], ['turbo'], ['glasscannon'], ...PAIRS]) {
      assert.deepEqual(killPay({ ...opts, weekly: week(ids) }, 0), none, `${zone.name}: ${ids.join('+')} pays as a run without it`);
    }
    // elites among the kills: the same flow; the bonus coin of an elite is rolled against a bar ÷ eliteMul
    const withElites = killPay(opts, 9);
    for (const ids of [['single'], ['turbo'], ['glasscannon']]) assert.deepEqual(killPay({ ...opts, weekly: week(ids) }, 9), withElites, `${zone.name}: ${ids}`);
    const elite = killPay({ ...opts, weekly: week(['elite']) }, 9);
    assert.ok(elite.kills.coins <= withElites.kills.coins, `${zone.name}: ELITE-JAGD's elites pay ${elite.kills.coins}, without it ${withElites.kills.coins}`);
    assert.deepEqual([elite.mini, elite.boss, elite.mods], [withElites.mini, withElites.boss, withElites.mods], `${zone.name}: boss loot`);
  }
  // the bonus chance itself: 600 elite kills late in a run (the flow has more than enough ready) – the flow coins are
  // the same, the bonus coins about a third (CONFIG.pickups.creditFlowEliteBonus ÷ eliteMul, the same rolls)
  const many = (weekly) => {
    const w = G.createWorld({ seed: 'wk-bonus', weekly });
    w.time = 3600;
    w.pickups.clear();
    for (let i = 0; i < 600; i++) {
      killEnemy(w, spawnEnemy(w, 'brute', w.player.x + 300, w.player.y, true, false, null));
      w.enemies.sweep(); // (stepWorld would: more kills than the pool holds)
    }
    return { pay: fieldPay(w), flowPaid: w.creditFlowPaid };
  };
  const a = many(undefined);
  const b = many(week(['elite']));
  assert.equal(b.flowPaid, a.flowPaid, 'the same flow');
  // the flow coins alone: the same kills without a bonus chance
  const pc = CONFIG.pickups;
  const old = pc.creditFlowEliteBonus;
  pc.creditFlowEliteBonus = 0;
  let flowOnly;
  try {
    flowOnly = many(undefined);
  } finally {
    pc.creditFlowEliteBonus = old;
  }
  assert.equal(flowOnly.flowPaid, a.flowPaid);
  const bonusA = a.pay.nCoins - flowOnly.pay.nCoins;
  const bonusB = b.pay.nCoins - flowOnly.pay.nCoins;
  assert.ok(bonusA > 100 && bonusB > 0, `bonus coins without ${bonusA}, with ELITE-JAGD ${bonusB}`);
  assert.ok(bonusB * 2 < bonusA && bonusB * 4 > bonusA, `about a third: ${bonusB} of ${bonusA}`);
  assert.ok(b.pay.coins < a.pay.coins, `600 elite kills: ${b.pay.coins} with ELITE-JAGD, ${a.pay.coins} without`);
});

test('2.2 C: pay scales what a weekly run banks – 0.5 halves every source (± 1 per coin), 1 is the run without pay', () => {
  for (const z of [0, 3]) {
    const opts = { seed: `wk-half-${z}`, runId: `wk-half-${z}`, characterId: 'nova', zoneIndex: z };
    for (const ids of [['elite'], ['glasscannon']]) {
      const full = killPay({ ...opts, weekly: week(ids, 1) }, 7);
      assert.deepEqual(killPay({ ...opts, weekly: week(ids) }, 7), full, 'pay 1 is pay left out');
      const half = killPay({ ...opts, weekly: week(ids, 0.5) }, 7);
      const name = `zone ${z + 1}, ${ids}`;
      // the drops are the same – only what they bank: the coins add up in whole credits (one carry for the run)
      assert.ok(Math.abs(half.kills.coins - full.kills.coins * 0.5) <= 1, `${name}: kill coins ${half.kills.coins}, half of ${full.kills.coins}`);
      for (const k of ['mini', 'boss']) {
        assert.equal(half[k].nLoot, full[k].nLoot, `${name}: ${k} loot count`);
        assert.ok(Math.abs(half[k].loot - full[k].loot * 0.5) <= half[k].nLoot, `${name}: ${k} loot ${half[k].loot}, half of ${full[k].loot}`);
      }
    }
  }
  // (a weekly run deals no credit card at all: creditFill is false in every week – the EINZELKÄMPFER test)
});

// --- bot: no mutator pays more ------------------------------------------------------------------

// What a run banks, with the correction of tests/relics-sim.test.mjs (lead, 08.12.2026) taken one step further: a run
// that extracts counts the credits it left on the field as banked – the boss loot there, and here the kill coins as
// well, on both sides. Measured 09.12.2026 (zone 1, extraction at 4:00): the run without a mutator, EINZELKÄMPFER,
// GLASKANONE and ELITE-JAGD all dropped exactly 128 credits (the flow fully paid in each) and banked 106 / 116 / 122 /
// 114 – the rest still lay on the field when the bot stepped into the portal. That spread is the bot's pickup, not a
// credit value; the bound (1.15 ×) stays.
const bankedWithLoot = (r) => {
  const f = fieldPay(r.w);
  return r.summary.creditsKept + (r.summary.outcome === 'extracted' ? f.loot + f.coins : 0);
};

// The runs compared end the same way on both sides. Measured first (08.12.2026) with the bot playing to the golden
// portal: at heat 0 without a shop the bot dies in some of these runs and extracts in others (zone 1: the run
// without a mutator died at 390 s and kept 30 %, GLASKANONE beat the zone boss and banked it all – 5 ×), which
// measures who survives, not what a credit is worth. So:
//   A  every run extracts at the 4th portal (4:00: the flow, the elites and the first mini-boss) – creditsKept with
//      the credits left behind (bankedWithLoot); every run must extract there
//   B  nobody dies (god mode) and every run plays to the golden portal or 10:00 – what it earned (credits picked up
//      plus the credits left on the field, before the death share), so the zone boss, its cache and the time alive
//      count on both sides
const BOT_RUNS = [
  { seed: 'weekly-2026-12-07', characterId: 'vex', zoneIndex: 0, view: { w: 866, h: 400 }, landscape: true },
  { seed: 'weekly-2027-01-04', characterId: 'krait', zoneIndex: 2, view: { w: 400, h: 866 }, landscape: false },
];
const earned = (r) => {
  const f = fieldPay(r.w);
  return r.summary.credits + f.loot + f.coins;
};

function godRun(opts, seconds) {
  const w = G.createWorld(opts);
  w.debug.god = true;
  return botRunOn(w, seconds);
}

test('2.2 C: no credit bonus – with fixed seeds and the bot no weekly run banks more than 1.15 × the same run without a mutator', (t) => {
  const rows = [];
  const over = [];
  for (const opts of BOT_RUNS) {
    const z = opts.zoneIndex;
    const base = { ...plain(opts), lockedAbilities: [] };
    const policyA = { extractAt: 4, extractFinal: true, abilities: true };
    const baseA = botRun(base, 900, policyA);
    const baseB = godRun(base, 600);
    const bankA = bankedWithLoot(baseA);
    const bankB = earned(baseB);
    assert.equal(baseA.summary.outcome, 'extracted', `zone ${z + 1}: the run without a mutator extracts at 4:00 (${baseA.summary.outcome} at ${baseA.summary.time} s)`);
    assert.ok(bankA > 0 && bankB > bankA, `zone ${z + 1}: the runs bank (${bankA}, ${bankB})`);
    rows.push(`zone ${z + 1} none: A ${bankA} at ${Math.round(baseA.summary.time)} s, B ${bankB} (${baseB.summary.bossKilled ? 'boss' : 'no boss'}, ${Math.round(baseB.summary.time)} s)`);
    for (const ids of [['single'], ['elite'], ['turbo'], ['glasscannon'], ...PAIRS]) {
      const name = `zone ${z + 1}, ${ids.join('+')}`;
      const a = botRun({ ...base, weekly: week(ids) }, 900, policyA);
      const b = godRun({ ...base, weekly: week(ids) }, 600);
      assert.deepEqual(a.summary.mutators, ids);
      assert.equal(a.summary.outcome, 'extracted', `${name}: extracts at 4:00 (${a.summary.outcome} at ${a.summary.time} s)`);
      const ra = bankedWithLoot(a) / bankA;
      const rb = earned(b) / bankB;
      rows.push(`${ids.join('+')}: A ${bankedWithLoot(a)} (${ra.toFixed(3)} ×), B ${earned(b)} (${rb.toFixed(3)} ×, ${b.summary.bossKilled ? 'boss' : 'no boss'}, ${Math.round(b.summary.time)} s)`);
      if (!(ra <= 1.15)) over.push(`${name} A: ${bankedWithLoot(a)}, without a mutator ${bankA} (${ra.toFixed(3)} ×)`);
      if (!(rb <= 1.15)) over.push(`${name} B: ${earned(b)}, without a mutator ${bankB} (${rb.toFixed(3)} ×)`);
    }
  }
  t.diagnostic(rows.join(' | '));
  // every row first, then the bound (1.15 × – the lead's; never loosened)
  assert.deepEqual(over, [], `weekly runs that bank more than 1.15 × the same run without a mutator: ${over.join('; ')}`);
});
