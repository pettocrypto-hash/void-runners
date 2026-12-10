// 2.3 B (PLAN-2.3.md B): the abyss's depth clock, the load of every block and the wardens' rage in the simulation –
// depthStart and the judge's own copy of it, the clock step by step through the gates, every load of
// CONFIG.abyss.loads from its depth on (and not one depth before), the factors per depth, boss.base and the rage
// (game/abyss.js, spawner.js, enemies.js, hazards.js, player.js, upgrades.js, bosses.js).
// The lead tunes the abyss's numbers (curve, late, boss, rage, the loads' values and depths): none of them is pinned
// here – every expectation is read from CONFIG. Pinned are only the server-coupled clock (120 s a depth, 100 s from
// depth 11, a warden every 5th depth) and the fairness rule of a hazard's warning (0.6 s).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/config.js';
import * as G from '../src/game/index.js';
import { RNG } from '../src/core/rng.js';
import { TAU } from '../src/core/math.js';
import { killEnemy } from '../src/game/combat.js';
import { abyssEnemySpeed, abyssFactors, abyssGateBoss, abyssHealMul, abyssKillHeal, abyssLoad, abyssRageAfter, abyssSpawnScale, depthStart, updateAbyss } from '../src/game/abyss.js';
import { updateBosses } from '../src/game/bosses.js';
import { spawnEnemy } from '../src/game/enemies.js';
import { skipDirectorEvents, spawnEvent, spawnPointAt, updateDirectorValues, updateSpawner } from '../src/game/spawner.js';
import { HZ_TRAIL, STYLE_CRACK, spawnTrail, updateCracks, updateHazards, updateStorm } from '../src/game/hazards.js';
import { updatePlayer } from '../src/game/player.js';
import { spawnPickup, updatePickups } from '../src/game/pickups.js';
import { applyCard, rollChoices, setPassiveLevel } from '../src/game/upgrades.js';
import { abilityDamage, bossScale } from '../src/game/abilities.js';
import { abyssMinTime } from '../src/meta/ranking.js';

const A = CONFIG.abyss;
const LOADS = A.loads;
const B = CONFIG.bosses;
const DT = 1 / 60;
const IDLE = { mx: 0, my: 0, ab: 0 };
const STREAMS = ['rng', 'rngSpawn', 'rngCards', 'rngLoot', 'rngAI', 'rngEvents', 'rngBoss', 'rngStorm', 'rngAbyss'];

const close = (a, b, msg) => assert.ok(Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(b)), `${msg}: ${a} ≠ ${b}`);

/** An abyss world that cannot die (god mode set by hand, no cheat: the tests drive the clock, not the fight). */
function abyssWorld(opts = {}) {
  const w = G.createWorld({ seed: 'abyss-loads', characterId: 'vex', abyss: true, ...opts });
  w.debug.god = true;
  return w;
}

/** The events of the last step(s) as plain rows, and the queue cleared. */
function drain(w) {
  const out = [];
  for (let i = 0; i < w.events.count; i++) {
    const e = w.events.items[i];
    out.push({ type: e.type, x: e.x, y: e.y, v: e.v, a: e.a, b: e.b, ref: e.ref });
  }
  w.events.clear();
  return out;
}

/**
 * `frames` steps (a level-up takes the first card, a portal is declined, a pact offer too); `each(w, i)` after every
 * step (its events still queued); `until(w)` stops early. Returns the events of every step.
 */
function play(w, frames, { input = IDLE, each = null, until = null } = {}) {
  const events = [];
  let guard = 0;
  for (let i = 0; i < frames; ) {
    if (w.state === 'levelup') {
      assert.ok(++guard < 2000, 'level-up loop');
      G.applyChoice(w, 0);
      continue;
    }
    if (w.state === 'portal') {
      G.chooseExtraction(w, false);
      continue;
    }
    if (w.state === 'pact') {
      assert.equal(G.choosePact(w, null), true, 'no pact');
      continue;
    }
    if (w.state !== 'playing') break;
    G.stepWorld(w, DT, input);
    if (each) each(w, i);
    for (const e of drain(w)) events.push({ ...e, t: w.time });
    i++;
    if (until && until(w)) break;
  }
  return events;
}

/** The live bosses: [{ e, slot }] (kind 1 mini, 2 the warden). */
function bosses(w) {
  return w.bossState.slots.filter((s) => s.e !== null && s.e.alive && s.e.id === s.id).map((s) => ({ e: s.e, slot: s }));
}

const warden = (w) => bosses(w).find((b) => b.slot.kind === 2) || null;

/** An offer dealt by a kill outside a step: the run waits now (a card offer of the step before goes first) – no pact. */
function declinePact(w) {
  if (w.abyss.offer === null) return;
  while (w.state === 'levelup') G.applyChoice(w, 0);
  G.checkPact(w);
  assert.equal(w.state, 'pact', 'the run waits for the choice');
  assert.equal(G.choosePact(w, null), true);
}

/**
 * cheats.abyssDepth until the start of depth `d` (a test run from then on): a gate's warden is killed on the way (no
 * pact taken), and so are the mini-bosses before each jump (four alive would hold the warden back) – the one of depth
 * `d` stays.
 */
function toDepth(w, d) {
  let guard = 0;
  while (w.abyss.depth < d || w.abyss.gate > 0) {
    assert.ok(++guard < 400, 'toDepth loop');
    if (w.abyss.gate > 0) {
      const b = warden(w);
      assert.ok(b, 'the gate has its warden');
      killEnemy(w, b.e, false);
      declinePact(w);
    } else {
      for (const b of bosses(w)) killEnemy(w, b.e, false);
      assert.notEqual(G.cheats.abyssDepth(w), false);
    }
    w.enemies.sweep();
  }
  w.events.clear();
  return w;
}

/** The abyss clock – and the run's time with it – `s` seconds on, by hand: no cheat, the run stays an honest one. */
function clockOn(w, s) {
  assert.ok(s >= 0, 'forward only');
  w.abyss.clock += s;
  w.time += s;
  skipDirectorEvents(w); // the scripted events of the time jumped over never come
}

const rngState = (r) => (r ? [r.a, r.b, r.c, r.d] : null);
const streams = (w) => STREAMS.map((k) => rngState(w[k]));

/** A generator at the same point of its stream as `r` (the world's own is not touched). */
function cloneRng(r) {
  const c = new RNG(1);
  c.a = r.a;
  c.b = r.b;
  c.c = r.c;
  c.d = r.d;
  return c;
}

/** `fn()` with `values` set on the CONFIG object `obj` – put back afterwards, whatever happens (undefined: no such key). */
function withConfig(obj, values, fn) {
  const keys = Object.keys(values);
  const had = keys.map((k) => Object.prototype.hasOwnProperty.call(obj, k));
  const old = keys.map((k) => obj[k]);
  try {
    for (const k of keys) {
      if (values[k] === undefined) delete obj[k];
      else obj[k] = values[k];
    }
    return fn();
  } finally {
    keys.forEach((k, i) => {
      if (had[i]) obj[k] = old[i];
      else delete obj[k];
    });
  }
}

/** The depths a load is checked at: the one before its start (0: it starts with the run), its start, and one block on. */
const around = (from) => ({ before: from - 1, at: from, later: from + A.block });

// --- the clock -----------------------------------------------------------------------------------------------------

test('depth clock: 120 s a depth, 100 s from depth 11, a warden every 5th depth – depthStart; the judge’s own copy (ranking.abyssMinTime) agrees for depth 1 … 60, with other clocks too', () => {
  assert.deepEqual([A.every, A.block, A.fast], [120, 5, { from: 11, every: 100 }], 'the server-coupled clock');
  assert.equal(G.depthStart, depthStart, 'the facade exports the clock');
  assert.deepEqual([1, 2, 5, 6, 10, 11, 12, 16, 21, 26, 31].map(depthStart), [0, 120, 480, 600, 1080, 1200, 1300, 1700, 2200, 2700, 3200]);
  for (let d = 1; d <= 60; d++) {
    assert.equal(depthStart(d), abyssMinTime(d), `depth ${d}: the judge reads the same clock`);
    assert.equal(depthStart(d + 1) - depthStart(d), d < 11 ? 120 : 100, `depth ${d} lasts`);
  }
  // other clocks: no fast clock at all (2.2's), an earlier and a later one, fractions of a second
  const clocks = [
    { every: 120, fast: undefined },
    { every: 120, fast: null },
    { every: 120, fast: { from: 2, every: 100 } },
    { every: 120, fast: { from: 6, every: 90 } },
    { every: 90, fast: { from: 21, every: 45.5 } },
    { every: 100.25, fast: { from: 11, every: 100.25 } },
  ];
  for (const c of clocks) {
    withConfig(A, c, () => {
      const from = c.fast ? c.fast.from : Infinity;
      for (let d = 1; d <= 60; d++) {
        const what = `${JSON.stringify(c)} depth ${d}`;
        assert.equal(depthStart(d), abyssMinTime(d), what);
        close(depthStart(d + 1) - depthStart(d), d < from ? c.every : c.fast.every, what + ' lasts');
      }
      assert.equal(depthStart(1), 0);
    });
  }
  assert.deepEqual([A.every, A.fast], [120, { from: 11, every: 100 }], 'put back');
});

test('depth clock in the run: a depth ends when the clock reaches depthStart(depth + 1) – not a step sooner; the gate stops the clock at the end of its block, the warden’s death starts the next depth with its whole time; events abyssDepth and abyssGate', () => {
  const w = abyssWorld({ seed: 'clock' });
  const ab = w.abyss;
  const last = 4 * A.block + 2; // through four gates, the last two of them on the fast clock
  const marks = (events) => events.filter((e) => e.type === 'abyssDepth' || e.type === 'abyssGate').map((e) => [e.type, e.a]);
  for (let d = 1; d <= last; d++) {
    const start = depthStart(d);
    const end = depthStart(d + 1);
    assert.equal(ab.depth, d);
    assert.ok(ab.clock >= start && ab.clock < start + 4 * DT, `depth ${d} starts with its whole time: ${ab.clock}`);
    // the mini-bosses go as they come (four alive would hold the warden back) – by hand, no cheat
    for (const b of bosses(w)) killEnemy(w, b.e, false);
    w.enemies.sweep();
    w.events.clear();
    // the middle of the depth: nothing happens
    clockOn(w, (start + end) / 2 - ab.clock);
    assert.deepEqual(marks(play(w, 3)), [], `depth ${d}: mid-depth`);
    // one step before the end: still this depth
    clockOn(w, end - 1.5 * DT - ab.clock);
    assert.deepEqual(marks(play(w, 1)), [], `depth ${d}: half a step before its end`);
    assert.deepEqual([ab.depth, ab.gate], [d, 0]);
    assert.ok(ab.clock < end);
    const events = play(w, 1);
    if (d % A.block !== 0) {
      assert.deepEqual(marks(events), [['abyssDepth', d + 1]], `depth ${d} ends`);
      assert.deepEqual([ab.depth, ab.gate], [d + 1, 0]);
      assert.ok(ab.clock >= end && ab.clock < end + DT, 'the clock runs on');
      continue;
    }
    // the last depth of a block: the gate – its warden, and the clock stands exactly at the block's end
    const gate = d / A.block;
    assert.deepEqual(marks(events), [['abyssGate', gate]], `depth ${d}: the gate, no new depth`);
    const at = events.findIndex((e) => e.type === 'abyssGate');
    assert.deepEqual([events[at + 1].type, events[at + 1].a], ['spawnBoss', 2], 'followed by the warden’s spawnBoss');
    assert.deepEqual([ab.depth, ab.gate, ab.clock, ab.bosses], [d, gate, end, gate - 1]);
    const t0 = w.time;
    assert.deepEqual(marks(play(w, 45)), [], 'no depth while the warden lives');
    assert.ok(w.time > t0 + 44 * DT, 'the run goes on');
    assert.deepEqual([ab.depth, ab.gate, ab.clock], [d, gate, end], 'the clock stands');
    const b = warden(w);
    assert.ok(b, 'the warden lives');
    assert.equal(b.e.type, A.bosses[(gate - 1) % A.bosses.length]);
    killEnemy(w, b.e, false);
    w.enemies.sweep();
    assert.deepEqual(marks(drain(w)), [['abyssDepth', d + 1]], 'its death starts the next depth at once');
    assert.deepEqual([ab.depth, ab.gate, ab.clock, ab.bosses], [d + 1, 0, end, gate]);
    declinePact(w);
  }
  assert.ok(ab.clock <= w.time, 'never ahead of the run');
  const s = G.getRunSummary(w);
  assert.deepEqual([s.abyss, s.abyssBosses, 'abyssDev' in s], [last + 1, 4, false], 'an honest run all the way');
});

test('depth clock, played: depth 11 lasts 100 s of play and depth 10 lasts 120 s – every step of the run is a step of the clock', () => {
  /** s of play until depth `d` ends (the horde thinned by hand now and then: the test measures the clock, not the fight). */
  const lasts = (d) => {
    const w = toDepth(abyssWorld({ seed: 'played' }), d);
    const c0 = w.abyss.clock;
    const t0 = w.time;
    let steps = 0;
    play(w, 130 * 60, {
      each: (x, i) => {
        steps++;
        if (i % 30 === 0) x.enemies.clear();
      },
      until: (x) => x.abyss.depth !== d || x.abyss.gate > 0,
    });
    close(w.time - t0, steps * DT, 'the run’s time');
    if (w.abyss.gate === 0) close(w.abyss.clock - c0, steps * DT, 'the clock ran with every step');
    return steps * DT;
  };
  const s11 = lasts(11);
  assert.ok(s11 >= 100 && s11 < 100 + 2 * DT, `depth 11: ${s11} s`);
  const s12 = lasts(12);
  assert.ok(s12 >= 100 && s12 < 100 + 2 * DT, `depth 12: ${s12} s`);
  const s10 = lasts(10); // the last depth of block 2: its gate opens after its 120 s
  assert.ok(s10 >= 120 && s10 < 120 + 2 * DT, `depth 10: ${s10} s`);
});

// --- the loads -----------------------------------------------------------------------------------------------------

test('loads: each acts from its depth on and stays – abyssLoad null one depth before, the load’s config from then on, in the gates too; the storm from stormFrom; never outside the abyss; one toast line per start depth', () => {
  const keys = Object.keys(LOADS);
  assert.deepEqual(keys.slice().sort(), ['cracks', 'dark', 'elite', 'heal', 'speed'], 'the loads of 2.3 B');
  for (const k of keys) assert.ok(Number.isInteger(LOADS[k].from) && LOADS[k].from >= 1, `${k}.from: a depth`);
  assert.ok(Number.isInteger(A.stormFrom) && A.stormFrom >= 1);
  const deepest = Math.max(A.stormFrom, ...keys.map((k) => LOADS[k].from));
  const w = abyssWorld({ seed: 'loads' });
  const check = (what) => {
    const d = w.abyss.depth;
    for (const k of keys) assert.equal(abyssLoad(w, k), d >= LOADS[k].from ? LOADS[k] : null, `${k} at depth ${d} ${what}`);
    assert.equal(w.abyss.stormOn, d >= A.stormFrom, `the storm at depth ${d} ${what}`);
    assert.equal(abyssSpawnScale(w), d >= LOADS.dark.from ? LOADS.dark.spawn : 1);
    assert.equal(abyssEnemySpeed(w), d >= LOADS.speed.from ? LOADS.speed.mul : 1);
    assert.equal(abyssHealMul(w), d >= LOADS.heal.from ? LOADS.heal.mul : 1);
  };
  let gates = 0;
  for (let d = 1; d <= deepest + A.block + 1; d++) {
    toDepth(w, d);
    assert.equal(w.abyss.depth, d);
    check('');
    play(w, 2);
    check('(played)');
    if (d % A.block === 0) {
      assert.notEqual(G.cheats.abyssDepth(w), false, 'into the gate');
      assert.equal(w.abyss.gate, d / A.block);
      check('(in its gate)');
      gates++;
    }
  }
  assert.ok(gates >= 2, 'through the gates');
  // a zone run, the daily and a weekly run know no load
  const others = [
    G.createWorld({ seed: 'loads', zoneIndex: 3 }),
    G.createWorld({ seed: 'loads', zoneIndex: 3, daily: true }),
    G.createWorld({ seed: 'loads', zoneIndex: 3, weekly: { week: '2026-12-07', mutators: ['elite'], pay: 1 } }),
  ];
  assert.ok(others[2].weekly, 'a weekly run');
  for (const z of others) {
    G.cheats.skipTime(z, depthStart(deepest + 1));
    for (const k of keys) assert.equal(abyssLoad(z, k), null, k);
    assert.deepEqual([abyssSpawnScale(z), abyssEnemySpeed(z), abyssHealMul(z), abyssKillHeal(z)], [1, 1, 1, 0]);
  }
  // the depth toast names each load where it starts (main.js): one line per start depth, none anywhere else
  const starts = [...new Set([A.stormFrom, ...keys.map((k) => LOADS[k].from)])].sort((a, b) => a - b);
  assert.deepEqual(Object.keys(A.loadToasts).map(Number).sort((a, b) => a - b), starts, 'loadToasts: the start depths of the loads and the storm');
  for (const d of starts) assert.ok(typeof A.loadToasts[d] === 'string' && A.loadToasts[d].trim() !== '', `the line of depth ${d}`);
});

/** How far out a point lies on the run's spawn frame around the player: 1 = on the frame (+ `extra` units), 0.8 = at 0.8 × that distance. */
function outOnFrame(w, x, y, extra = 0) {
  const hw = w.frame.spawnHW + CONFIG.spawner.margin + extra;
  const hh = w.frame.spawnHH + CONFIG.spawner.margin + extra;
  return Math.max(Math.abs(x - w.player.x) / hw, Math.abs(y - w.player.y) / hh);
}

/** The spawn point of one director group, right now: its first member (the others scatter around it). */
function directorGroup(w) {
  updateSpawner(w, DT); // whatever was due first (an elite pack)
  G.cheats.killAll(w); // room under the alive cap
  w.director.acc = 1;
  const n0 = w.enemies.count;
  updateSpawner(w, DT);
  assert.ok(w.enemies.count > n0, 'a group came');
  const e = w.enemies.items[n0];
  assert.equal(e.boss, 0);
  return outOnFrame(w, e.x, e.y);
}

/** A generator that always answers the same: a placement from the direction `angle`, a scatter of nothing. */
const fixedRng = (angle) => ({ next: () => 0.99, range: () => 0, angle: () => angle, sign: () => 1 });

/** A scripted event placed from the direction `angle` without scatter → the offsets of its enemies from the player. */
function eventAt(w, ev, angle) {
  const ai = w.rngAI;
  const n0 = w.enemies.count;
  w.rngAI = fixedRng(0);
  try {
    spawnEvent(w, ev, fixedRng(angle));
  } finally {
    w.rngAI = ai;
  }
  const out = [];
  for (let i = n0; i < w.enemies.count; i++) out.push([w.enemies.items[i].x - w.player.x, w.enemies.items[i].y - w.player.y, w.enemies.items[i].elite]);
  assert.equal(out.length, ev.count, 'all of them came');
  return out;
}

test('load dark: from its depth on director groups and swarms come at loads.dark.spawn × the distance, out of the black – not one depth before; rings, scripted elites and far enemies brought back keep theirs; a zone run too', () => {
  const L = LOADS.dark;
  assert.ok(L.spawn > 0 && L.spawn < 1, 'closer than the frame');
  const ANGLES = [0.3, 1.9, 3.6, 5.2];
  const spot = { x: 0, y: 0 };
  /** Where a spawn from `angle` lies on the frame (the 2.0 rule, scale 1), as an offset from the player. */
  const framePoint = (w, angle, extra) => {
    spawnPointAt(w, angle, extra, spot);
    return [spot.x - w.player.x, spot.y - w.player.y];
  };
  const check = (w, scale, what) => {
    for (let i = 0; i < 12; i++) close(directorGroup(w), scale, `a director group ${what}`);
    for (const angle of ANGLES) {
      G.cheats.killAll(w);
      const [fx, fy] = framePoint(w, angle, 30);
      for (const [dx, dy] of eventAt(w, { kind: 'swarm', type: 'glitch', count: 4 }, angle)) {
        close(dx, fx * scale, `a swarm’s x ${what}`);
        close(dy, fy * scale, `a swarm’s y ${what}`);
      }
      // the scripted elites and the ring: the frame's own distance at every depth
      const [ex, ey] = framePoint(w, angle, 0);
      for (const [dx, dy, elite] of eventAt(w, { kind: 'elite', type: 'brute', count: 2 }, angle)) {
        assert.equal(elite, true);
        close(dx, ex, `a scripted elite’s x ${what}`);
        close(dy, ey, `a scripted elite’s y ${what}`);
      }
      const F = w.frame;
      const R = Math.sqrt(F.spawnHW * F.spawnHW + F.spawnHH * F.spawnHH) + CONFIG.spawner.margin;
      for (const [dx, dy] of eventAt(w, { kind: 'ring', type: 'glitch', count: 8 }, angle)) close(Math.hypot(dx, dy), R, `a ring ${what}`);
    }
    // an enemy that fell far behind comes back on the frame itself (recycling is no spawn out of the black)
    G.cheats.killAll(w);
    const far = spawnEnemy(w, 'glitch', w.player.x + 4000, w.player.y + 10);
    w.director.recycleT = 0;
    w.director.acc = 0;
    updateSpawner(w, DT);
    assert.ok(far.alive);
    close(outOnFrame(w, far.x, far.y), 1, `a recycled enemy ${what}`);
  };
  const d = around(L.from);
  const w = abyssWorld({ seed: 'dark' });
  if (d.before >= 1) check(toDepth(w, d.before), 1, `at depth ${d.before}, one before the load`);
  check(toDepth(w, d.at), L.spawn, `at depth ${d.at}`);
  check(toDepth(w, d.later), L.spawn, `at depth ${d.later}, a block on`);
  // landscape: the turned frame, the same rule
  const land = toDepth(abyssWorld({ seed: 'dark', landscape: true }), d.at);
  assert.equal(land.frame.landscape, true);
  for (let i = 0; i < 6; i++) close(directorGroup(land), L.spawn, 'a director group in landscape');
  // the value is read where it acts
  withConfig(L, { spawn: 0.5 }, () => close(directorGroup(w), 0.5, 'spawn 0.5'));
  withConfig(L, { spawn: 1 }, () => close(directorGroup(w), 1, 'spawn 1: the frame'));
  // a zone run at the same time: on the frame
  const z = G.createWorld({ seed: 'dark', zoneIndex: 3 });
  z.debug.god = true;
  G.cheats.skipTime(z, w.time);
  for (let i = 0; i < 6; i++) close(directorGroup(z), 1, 'a director group of a zone run');
});

test('load elite: from its depth on the director’s elite chance × loads.elite.mul – and a pack of loads.elite.pack elites at the start of every depth, the types in turn, placed from world.rngAbyss alone, on the frame; nothing of it one depth before', () => {
  const L = LOADS.elite;
  assert.ok(L.mul > 1, 'more elites');
  assert.ok(Number.isInteger(L.pack) && L.pack >= 1 && L.types.length >= 1 && L.types.every((t) => CONFIG.enemies[t]), 'a pack of known types');
  const ec = CONFIG.elite;
  /** The director's elite chance of a run at time t without any load or rule (spawner.js). */
  const chance = (t) => (t < ec.minTime ? 0 : Math.min(ec.maxChance, ec.baseChance + (ec.chancePerMin * t) / 60));
  const spot = { x: 0, y: 0 };
  const d = around(L.from);
  const w = abyssWorld({ seed: 'elite' });
  /** One spawner step at the start of the depth just reached: the pack it brings ([] none), checked against the stream. */
  const packOf = (what) => {
    const depth = w.abyss.depth;
    const due = depth >= L.from;
    assert.equal(w.abyss.packDue, due, `packDue ${what}`);
    G.cheats.killAll(w);
    w.director.acc = 0; // no director group in this step: only the pack
    const before = streams(w);
    const rng = cloneRng(w.rngAbyss);
    const n0 = w.enemies.count;
    updateSpawner(w, DT);
    const got = [];
    for (let i = n0; i < w.enemies.count; i++) got.push(w.enemies.items[i]);
    const after = streams(w);
    if (!due) {
      assert.equal(got.length, 0, `no pack ${what}`);
      assert.deepEqual(after, before, `no draw ${what}`);
      return got;
    }
    assert.equal(got.length, L.pack, `the pack ${what}`);
    const type = L.types[(depth - L.from) % L.types.length];
    for (const e of got) {
      assert.deepEqual([e.type, e.elite, e.boss], [type, true, 0], `an elite ${type} ${what}`);
      spawnPointAt(w, rng.angle(), 0, spot); // one draw each: its direction – on the frame, not closer (dark)
      assert.deepEqual([e.x, e.y], [spot.x, spot.y], `placed from world.rngAbyss ${what}`);
      close(outOnFrame(w, e.x, e.y), 1, `on the frame ${what}`);
    }
    assert.equal(w.abyss.packDue, false);
    // world.rngAbyss moved by exactly one draw per elite; of the others only rngAI (every enemy's own draws)
    assert.deepEqual(rngState(w.rngAbyss), rngState(rng), `${L.pack} draws ${what}`);
    STREAMS.forEach((k, i) => {
      if (k !== 'rngAbyss' && k !== 'rngAI') assert.deepEqual(after[i], before[i], `${k} untouched ${what}`);
    });
    // once per depth
    const again = streams(w);
    const n1 = w.enemies.count;
    updateSpawner(w, DT);
    assert.equal(w.enemies.count, n1, 'no second pack');
    assert.deepEqual(streams(w), again);
    return got;
  };
  const chanceAt = (what, mul) => {
    updateDirectorValues(w);
    assert.ok(w.time >= ec.minTime && chance(w.time) > 0);
    close(w.director.eliteChance, chance(w.time) * mul, `the elite chance ${what}`);
  };
  if (d.before >= 1) {
    toDepth(w, d.before);
    chanceAt(`at depth ${d.before}, one before the load`, 1);
    packOf(`at depth ${d.before}`);
  }
  const seen = [];
  for (let depth = d.at; depth <= d.later + 1; depth++) {
    toDepth(w, depth);
    assert.equal(w.abyss.depth, depth);
    chanceAt(`at depth ${depth}`, L.mul);
    seen.push(packOf(`at depth ${depth}`)[0].type);
    play(w, 3);
    assert.equal(w.abyss.packDue, false, 'not again while the depth lasts');
  }
  assert.deepEqual(seen, seen.map((_, i) => L.types[i % L.types.length]), 'the types in turn, depth by depth');
  assert.ok(seen.length > A.block, 'the first depth of a block (after its warden) brings its pack too');
  // in the run itself: the step after a new depth brings the pack
  const v = toDepth(abyssWorld({ seed: 'elite-run' }), d.at);
  const live = () => {
    let n = 0;
    for (let i = 0; i < v.enemies.count; i++) if (v.enemies.items[i].alive && v.enemies.items[i].elite && v.enemies.items[i].type === L.types[0]) n++;
    return n;
  };
  G.cheats.killAll(v);
  assert.equal(live(), 0);
  play(v, 1);
  assert.ok(live() >= L.pack, 'the pack came with the first step of the depth');
  // the values are read where they act
  withConfig(L, { mul: 3 }, () => chanceAt('with mul 3', 3));
  // a zone run at the same time: its own chance
  const z = G.createWorld({ seed: 'elite', zoneIndex: 3 });
  G.cheats.skipTime(z, w.time);
  close(z.director.eliteChance, chance(z.time), 'a zone run');
});

/** Every weapon and passive at its maximum: the next offer has only fillers left. */
function fullBuild(w) {
  G.cheats.maxWeapons(w, true);
  for (const id in CONFIG.passives) setPassiveLevel(w, id, CONFIG.passives[id].maxLevel);
}

test('load heal: from its depth on regeneration, a repair kit and the heal card give × loads.heal.mul (the card says so), Blutdurst’s kill heal too – in full one depth before, and in a zone run', () => {
  const L = LOADS.heal;
  assert.ok(L.mul > 0 && L.mul < 1, 'less healing, not none');
  const REGEN = 6;
  /** What the three heals give right now: [HP/s of regeneration, a repair kit's share of the max HP (its event too), the heal card's share, the share the card shows]. */
  const heals = (w) => {
    const p = w.player;
    G.cheats.killAll(w);
    fullBuild(w);
    assert.ok(p.maxHp > 100);
    const hurt = () => {
      p.hp = Math.round(p.maxHp * 0.2);
      return p.hp;
    };
    // regeneration: one step of the player
    w.stats.regen = REGEN;
    let h0 = hurt();
    updatePlayer(w, DT, IDLE);
    const regen = (p.hp - h0) / DT;
    // a repair kit on the ship: one step of the pickups
    w.stats.regen = 0;
    h0 = hurt();
    assert.ok(spawnPickup(w, 'heal', p.x, p.y, 0));
    w.events.clear();
    updatePickups(w, DT);
    const kit = (p.hp - h0) / p.maxHp;
    const shown = drain(w).filter((e) => e.type === 'heal');
    assert.deepEqual(shown.map((e) => e.v), [Math.round(p.hp - h0)], 'the kit shows what it healed');
    // the heal card: the offer of a complete build, taken
    const card = rollChoices(w).find((c) => c.kind === 'heal');
    assert.ok(card, 'the heal card is offered');
    h0 = hurt();
    applyCard(w, card);
    return { regen, kit, card: (p.hp - h0) / p.maxHp, share: card.share, desc: card.desc };
  };
  const full = { regen: REGEN, kit: CONFIG.pickups.healAmount, card: CONFIG.run.healCard };
  const check = (w, mul, what) => {
    const h = heals(w);
    close(h.regen, full.regen * mul, `regeneration ${what}`);
    close(h.kit, full.kit * mul, `a repair kit ${what}`);
    close(h.card, full.card * mul, `the heal card ${what}`);
    return h;
  };
  const d = around(L.from);
  const w = abyssWorld({ seed: 'heal' });
  let plain = null;
  if (d.before >= 1) {
    plain = check(toDepth(w, d.before), 1, `at depth ${d.before}, one before the load`);
    close(plain.share, full.card, 'the card’s share before the load');
  }
  const at = check(toDepth(w, d.at), L.mul, `at depth ${d.at}`);
  close(at.share, full.card * L.mul, 'the card carries what it heals (its HP chip)');
  if (plain !== null) assert.notEqual(at.desc, plain.desc, 'and its text says the smaller share');
  assert.ok(at.desc.includes(String(Math.round(full.card * L.mul * 100))), at.desc);
  check(toDepth(w, d.later), L.mul, `at depth ${d.later}, a block on`);
  // Blutdurst's kill heal is a heal too: × the load from its depth on (the pact's own tests: the pacts' file)
  const k = A.pacts.bloodlust.rules.killHeal;
  assert.ok(k > 0);
  const v = abyssWorld({ seed: 'heal-kill' });
  v.abyss.pacts.push('bloodlust');
  if (d.before >= 1) close(abyssKillHeal(toDepth(v, d.before)), k, 'a kill’s heal before the load');
  close(abyssKillHeal(toDepth(v, d.at)), k * L.mul, 'a kill’s heal under the load');
  // the value is read where it acts
  withConfig(L, { mul: 0.25 }, () => check(w, 0.25, 'with mul 0.25'));
  // a zone run heals in full, its card without a share of its own (the same card as before 2.3)
  const z = G.createWorld({ seed: 'heal', zoneIndex: 3 });
  z.debug.god = true;
  G.cheats.skipTime(z, w.time);
  const zh = check(z, 1, 'in a zone run');
  assert.equal('share' in rollChoices(z).find((c) => c.kind === 'heal'), false);
  assert.equal(zh.share, undefined);
});

test('load speed: from its depth on normal enemies (elites, splitter children) and their shots are × loads.speed.mul faster at their spawn – not one depth before; mini-bosses and wardens keep their pace, enemies already there too', () => {
  const L = LOADS.speed;
  assert.ok(L.mul > 1, 'faster');
  const ec = CONFIG.elite;
  /** A shooter's shot right now: the speed of the bullet it fires in the next step. */
  const shot = (w) => {
    G.cheats.killAll(w);
    w.enemyBullets.clear();
    const p = w.player;
    const e = spawnEnemy(w, 'shooter', p.x, p.y - 120);
    e.cdT = 0.001; // aimed: it fires in the next step
    play(w, 1);
    assert.equal(w.enemyBullets.count, 1, 'one shot');
    const b = w.enemyBullets.items[0];
    return Math.hypot(b.vx, b.vy);
  };
  const check = (w, mul, what) => {
    const m = w.mods.speed;
    G.cheats.killAll(w);
    for (const type in CONFIG.enemies) {
      const c = CONFIG.enemies[type];
      close(spawnEnemy(w, type, w.player.x + 900, w.player.y).speed, c.speed * m * mul, `${type} ${what}`);
      close(spawnEnemy(w, type, w.player.x + 900, w.player.y, true).speed, c.speed * m * mul * ec.speedMul, `an elite ${type} ${what}`);
    }
    const sp = CONFIG.enemies.splitter;
    close(spawnEnemy(w, 'splitter', w.player.x + 900, w.player.y, false, true, sp).speed, sp.speed * m * mul * sp.childSpeed, `a splitter child ${what}`);
    close(shot(w), CONFIG.enemies.shooter.bulletSpeed * m * mul, `a shooter’s shot ${what}`);
    // the bosses keep their pace
    G.cheats.killAll(w);
    const mini = G.cheats.spawnBoss(w, 'mini');
    close(mini.speed, B[mini.type].speed * m, `a mini-boss ${what}`);
    close(w.bossState.slots[mini.bossSlot].spdMul, m, `its shots ${what}`);
  };
  const d = around(L.from);
  const w = abyssWorld({ seed: 'speed' });
  let old = null;
  if (d.before >= 1) {
    check(toDepth(w, d.before), 1, `at depth ${d.before}, one before the load`);
    G.cheats.killAll(w);
    old = spawnEnemy(w, 'brute', w.player.x + 900, w.player.y);
  }
  toDepth(w, d.at);
  if (old !== null) {
    assert.ok(old.alive);
    close(old.speed, CONFIG.enemies.brute.speed * w.mods.speed, 'an enemy from before the load keeps the pace it spawned with');
  }
  check(w, L.mul, `at depth ${d.at}`);
  check(toDepth(w, d.later), L.mul, `at depth ${d.later}, a block on`);
  // a warden under the load: its own pace
  toDepth(w, Math.ceil(w.abyss.depth / A.block) * A.block); // the last depth of the block being played
  assert.notEqual(G.cheats.abyssDepth(w), false, 'into the gate');
  const b = warden(w);
  assert.ok(b, 'the warden came');
  assert.ok(w.abyss.depth >= L.from);
  close(b.e.speed, B[b.e.type].speed * w.mods.speed, 'the warden');
  close(b.slot.spdMul, w.mods.speed, 'its shots');
  // the value is read where it acts; a load that would slow them down does nothing (like rules.enemySpeed)
  withConfig(L, { mul: 1.5 }, () => close(spawnEnemy(w, 'glitch', w.player.x + 900, w.player.y).speed, CONFIG.enemies.glitch.speed * w.mods.speed * 1.5, 'mul 1.5'));
  withConfig(L, { mul: 0.5 }, () => {
    close(spawnEnemy(w, 'glitch', w.player.x + 900, w.player.y).speed, CONFIG.enemies.glitch.speed * w.mods.speed, 'mul 0.5: no load');
    killEnemy(w, b.e, false);
    declinePact(w);
    close(shot(w), CONFIG.enemies.shooter.bulletSpeed * w.mods.speed, 'mul 0.5: their shots neither');
  });
  // a zone run at the same time
  const z = G.createWorld({ seed: 'speed', zoneIndex: 3 });
  z.debug.god = true;
  G.cheats.skipTime(z, w.time);
  check(z, 1, 'in a zone run');
});

/** The live cracks: the trails of the cracks' style. */
function cracks(w) {
  const out = [];
  for (let i = 0; i < w.hazards.count; i++) {
    const h = w.hazards.items[i];
    if (h.alive && h.kind === HZ_TRAIL && h.style === STYLE_CRACK) out.push(h);
  }
  return out;
}

/** The next crack now (the cracks' own step, a whole interval long) → the new hazard, or null when none came. */
function nextCrack(w) {
  const had = new Set(cracks(w).map((h) => h.id));
  updateCracks(w, LOADS.cracks.every);
  const fresh = cracks(w).filter((h) => !had.has(h.id));
  assert.ok(fresh.length <= 1, 'one crack at most per interval');
  return fresh.length === 1 ? fresh[0] : null;
}

/** The box around the player a crack must lie in: the attack frame, less the crack's half width and a margin. */
function crackBox(w) {
  const F = w.frame;
  const pad = LOADS.cracks.width + 6;
  return { hx: F.attackHW - pad, up: F.up - pad, down: F.down - pad };
}

test('load cracks: from its depth on a crack every loads.cracks.every s, the first one a whole interval after the load began (event abyssCrack) – none one depth before, where the timer waits', () => {
  const L = LOADS.cracks;
  assert.ok(L.every > 0 && L.life > 0 && L.length > 0 && L.width > 0 && L.dmg > 0);
  const thin = (x, i) => {
    if (i % 30 === 0) x.enemies.clear(); // the test watches the ground, not the fight
  };
  const d = around(L.from);
  const w = abyssWorld({ seed: 'cracks' });
  if (d.before >= 1) {
    toDepth(w, d.before);
    play(w, 2); // the depth's own draws first: its mini-boss's spot, an elite pack
    const stream = rngState(w.rngAbyss);
    const events = play(w, Math.ceil(L.every * 60 * 2.2), { each: thin });
    assert.equal(w.abyss.depth, d.before, 'still the depth before the load');
    assert.equal(events.filter((e) => e.type === 'abyssCrack').length, 0, 'no crack before the load');
    assert.equal(cracks(w).length, 0);
    assert.equal(w.abyss.crackT, L.every, 'the timer waits for the load');
    assert.deepEqual(rngState(w.rngAbyss), stream, 'and nothing is drawn for it');
  }
  toDepth(w, d.at);
  assert.equal(w.abyss.crackT, L.every);
  const t0 = w.time;
  const seen = [];
  const events = play(w, Math.ceil(L.every * 60 * 3.5), {
    each: (x, i) => {
      thin(x, i);
      assert.ok(x.abyss.crackT > 0 && x.abyss.crackT <= L.every, 'the timer stays within (0, every]');
      for (let k = 0; k < x.events.count; k++) {
        const e = x.events.items[k];
        if (e.type !== 'abyssCrack') continue;
        const fresh = cracks(x).filter((h) => h.t <= DT + 1e-9);
        assert.equal(fresh.length, 1, 'the event’s crack');
        seen.push({ ev: { x: e.x, y: e.y, v: e.v }, h: { ...fresh[0] } });
      }
    },
  });
  assert.equal(w.abyss.depth, d.at);
  const at = events.filter((e) => e.type === 'abyssCrack').map((e) => e.t - t0);
  assert.equal(at.length, 3, `three intervals, three cracks: ${at}`);
  at.forEach((t, i) => assert.ok(Math.abs(t - L.every * (i + 1)) <= 2 * DT, `crack ${i + 1} after ${t} s`));
  assert.equal(seen.length, 3);
  for (const { ev, h } of seen) {
    assert.deepEqual([h.kind, h.style, h.r, h.warn, h.life, h.boss], [HZ_TRAIL, STYLE_CRACK, L.width, L.warn, L.life, false]);
    close(ev.x, (h.x + h.x2) / 2, 'the event names the crack’s middle (x)');
    close(ev.y, (h.y + h.y2) / 2, 'the event names the crack’s middle (y)');
    assert.equal(ev.v, L.length);
  }
  // one block on: still one per interval – while a warden lives too (the clock stands, the ground goes on cracking)
  toDepth(w, Math.ceil((d.at + 1) / A.block) * A.block);
  assert.notEqual(G.cheats.abyssDepth(w), false, 'into the gate');
  assert.ok(warden(w));
  const gate = play(w, Math.ceil(L.every * 60 * 2.2), { each: thin });
  assert.equal(w.abyss.gate > 0, true, 'the gate is still open');
  assert.equal(gate.filter((e) => e.type === 'abyssCrack').length, 2, 'two intervals in the gate, two cracks');
  // a step longer than the interval never builds a backlog
  const n0 = cracks(w).length;
  updateCracks(w, L.every * 10);
  assert.equal(cracks(w).length, n0 + 1, 'one crack');
  assert.equal(w.abyss.crackT, L.every);
});

test('load cracks: a crack lies inside the attack frame around the ship (never under the HUD), portrait and landscape – loads.cracks.length long across a spot `near` units away, cut at the frame; its damage follows the director like the storm’s strikes', () => {
  const L = LOADS.cracks;
  const d = around(L.from);
  for (const landscape of [false, true]) {
    const what = landscape ? 'landscape' : 'portrait';
    const w = toDepth(abyssWorld({ seed: 'crack-frame', landscape }), d.at);
    assert.equal(w.frame.landscape, landscape);
    const p = w.player;
    const box = crackBox(w);
    const inside = (x, y, why) => {
      assert.ok(Math.abs(x - p.x) <= box.hx + 1e-9, `${why}: sideways ${x - p.x} within ±${box.hx}`);
      assert.ok(y - p.y >= -box.up - 1e-9 && y - p.y <= box.down + 1e-9, `${why}: ${y - p.y} within −${box.up} … ${box.down}`);
    };
    updateDirectorValues(w);
    for (let i = 0; i < 80; i++) {
      if (i % 20 === 0) w.hazards.clear();
      p.x = 37 * i; // wherever the ship is: the frame goes with it
      p.y = -53 * i;
      const h = nextCrack(w);
      assert.ok(h, 'a crack');
      inside(h.x, h.y, `${what} crack ${i}, one end`);
      inside(h.x2, h.y2, `${what} crack ${i}, the other end`);
      const len = Math.hypot(h.x2 - h.x, h.y2 - h.y);
      assert.ok(len > 0 && len <= L.length + 1e-9, `${what} crack ${i}: ${len} long`);
      close(h.dmg, L.dmg * w.director.dmgMul * w.mods.damage, 'its damage: loads.cracks.dmg × the director × the zone');
      assert.deepEqual([h.r, h.warn, h.life, h.style], [L.width, L.warn, L.life, STYLE_CRACK]);
    }
    // a short crack close by fits whole: exactly `length` long, its middle `near` units from the ship
    withConfig(L, { length: 20, near: [30, 50] }, () => {
      for (let i = 0; i < 40; i++) {
        if (i % 20 === 0) w.hazards.clear();
        const h = nextCrack(w);
        close(Math.hypot(h.x2 - h.x, h.y2 - h.y), 20, `${what}: a whole crack’s length`);
        const far = Math.hypot((h.x + h.x2) / 2 - p.x, (h.y + h.y2) / 2 - p.y);
        assert.ok(far >= 30 - 1e-9 && far <= 50 + 1e-9, `${what}: its middle ${far} units away`);
      }
    });
    // one far too long is cut at the frame: both ends on its edge, none beyond
    withConfig(L, { length: 4000, near: [0, 0] }, () => {
      for (let i = 0; i < 40; i++) {
        if (i % 20 === 0) w.hazards.clear();
        const h = nextCrack(w);
        for (const [x, y] of [[h.x, h.y], [h.x2, h.y2]]) {
          inside(x, y, `${what}: a cut crack`);
          const onEdge = Math.abs(Math.abs(x - p.x) - box.hx) < 1e-9 || Math.abs(y - p.y + box.up) < 1e-9 || Math.abs(y - p.y - box.down) < 1e-9;
          assert.ok(onEdge, `${what}: a cut end lies on the frame’s edge`);
        }
      }
    });
  }
});

test('load cracks: a crack warns loads.cracks.warn s (≥ 0.6: the fairness rule) before it is live, then hurts the player – and only the player – until it is gone after loads.cracks.life s', () => {
  const L = LOADS.cracks;
  assert.ok(L.warn >= 0.6, 'fairness: everything that hurts shows itself at least 0.6 s first');
  const w = toDepth(abyssWorld({ seed: 'crack-hit' }), around(L.from).at);
  G.cheats.killAll(w);
  w.hazards.clear();
  updateDirectorValues(w);
  const h = nextCrack(w);
  assert.ok(h);
  const p = w.player;
  p.x = (h.x + h.x2) / 2; // the ship stands in the crack – and so does an enemy
  p.y = (h.y + h.y2) / 2;
  p.hp = p.maxHp;
  const e = spawnEnemy(w, 'brute', p.x, p.y);
  const hp = e.hp;
  const taken = w.damageTaken;
  w.events.clear();
  let steps = 0;
  while ((steps + 1) * DT < L.warn - 1e-9) {
    updateHazards(w, DT);
    steps++;
  }
  assert.ok(steps >= 35, 'at least 0.6 s of warning were played');
  assert.equal(w.damageTaken, taken, 'while it warns it hurts nobody');
  assert.equal(drain(w).some((x) => x.type === 'hurt'), false);
  updateHazards(w, DT);
  updateHazards(w, DT);
  const dmg = Math.max(1, Math.round(h.dmg * w.stats.hazardDamage - w.stats.armor));
  assert.equal(w.damageTaken - taken, dmg, 'live: it hits the player – its damage × stats.hazardDamage, less the armor');
  assert.deepEqual(drain(w).filter((x) => x.type === 'hurt').map((x) => x.v), [dmg]);
  assert.ok(p.iframes > 0, 'a hit gives i-frames like any other');
  // off the crack nothing hurts
  p.iframes = 0;
  p.x += 4 * (h.r + p.r) + L.length;
  updateHazards(w, DT);
  assert.equal(w.damageTaken - taken, dmg, 'beside it: nothing');
  p.x = (h.x + h.x2) / 2;
  // until its time is over
  const total = Math.ceil((L.warn + L.life) / DT) + 2;
  for (let i = steps + 3; i < total; i++) {
    p.iframes = 1; // (the ship is spared: the test waits for the crack's end)
    updateHazards(w, DT);
  }
  assert.equal(h.alive, false, 'gone after warn + life');
  assert.equal(e.hp, hp, 'the enemy in the crack took nothing');
  assert.equal(e.alive, true);
});

test('load cracks: drawn from world.rngAbyss alone, three draws a crack whatever happens – the same seed gives the same cracks around the ship, wherever it flies and however full the field is; a full pool or a dead player draws the same', () => {
  const L = LOADS.cracks;
  const at = around(L.from).at;
  const mk = () => toDepth(abyssWorld({ seed: 'crack-seed' }), at);
  const a = mk();
  const b = mk();
  assert.deepEqual(streams(b), streams(a), 'twins');
  // b flies somewhere else through a crowd
  b.player.x += 900;
  b.player.y -= 400;
  G.cheats.spawn(b, 'glitch', 40);
  const offsets = (w) => {
    const before = streams(w);
    const rng = cloneRng(w.rngAbyss);
    const h = nextCrack(w);
    assert.ok(h, 'a crack');
    for (let i = 0; i < 3; i++) rng.next();
    const after = streams(w);
    STREAMS.forEach((k, i) => assert.deepEqual(after[i], k === 'rngAbyss' ? rngState(rng) : before[i], k === 'rngAbyss' ? 'three draws from world.rngAbyss' : `${k} untouched`));
    return [h.x - w.player.x, h.y - w.player.y, h.x2 - w.player.x, h.y2 - w.player.y];
  };
  const list = [];
  for (let i = 0; i < 24; i++) {
    const oa = offsets(a);
    const ob = offsets(b);
    oa.forEach((v, k) => assert.ok(Math.abs(v - ob[k]) < 1e-6, `crack ${i}: the same crack around either ship (${v} / ${ob[k]})`));
    list.push(oa.map((v) => Math.round(v * 1000)).join(','));
  }
  assert.ok(new Set(list).size > 20, 'and they differ from each other');
  const other = toDepth(abyssWorld({ seed: 'crack-seed-2' }), at);
  assert.notEqual(offsets(other).map((v) => Math.round(v * 1000)).join(','), list[0], 'another seed, other cracks');
  // a full hazard pool: no crack, no event – the same three draws
  const full = mk();
  while (spawnTrail(full, 0, 0, 1, 1, 1, 0, 1e9, 0) !== null);
  const dead = mk();
  dead.player.alive = false;
  for (const [w, why] of [[full, 'a full pool'], [dead, 'a dead player']]) {
    const before = streams(w);
    const rng = cloneRng(w.rngAbyss);
    w.events.clear();
    assert.equal(nextCrack(w), null, `${why}: no crack`);
    assert.equal(drain(w).some((e) => e.type === 'abyssCrack'), false, `${why}: no event`);
    for (let i = 0; i < 3; i++) rng.next();
    const after = streams(w);
    STREAMS.forEach((k, i) => assert.deepEqual(after[i], k === 'rngAbyss' ? rngState(rng) : before[i], `${why}: ${k}`));
    assert.equal(w.abyss.crackT, L.every, `${why}: the rhythm goes on`);
  }
});

// --- the factors, the wardens' base and their rage ------------------------------------------------------------------

test('abyssFactors: none up to curve.after, then curve.x per depth – rate, alive and speed up to their caps – and from late.after + 1 the late step on HP and damage; world.abyss.f carries them depth by depth and the director plays them', () => {
  const c = A.curve;
  const l = A.late;
  // (curve.after may lie below 1: the curve has then taken steps when depth 1 begins – no depth without a factor)
  assert.ok(Number.isInteger(c.after) && Number.isInteger(l.after) && l.after >= 1 && l.after > c.after, 'curve.after < late.after');
  for (const k of ['hp', 'damage', 'rate', 'alive', 'speed']) assert.ok(c[k] > 1, `curve.${k} grows`);
  assert.ok(l.hp > 1 && l.damage > 1, 'the late step grows');
  assert.equal(G.abyssFactors, abyssFactors, 'the facade exports the factors');
  const last = Math.max(40, l.after + 10);
  for (let d = 1; d <= last; d++) {
    const f = abyssFactors(d);
    assert.deepEqual(Object.keys(f), ['hp', 'damage', 'rate', 'alive', 'speed']);
    const n = Math.max(0, d - c.after);
    const L = Math.max(0, d - l.after);
    close(f.hp, c.hp ** n * l.hp ** L, `hp at depth ${d}`);
    close(f.damage, c.damage ** n * l.damage ** L, `damage at depth ${d}`);
    close(f.rate, Math.min(c.rateMax, c.rate ** n), `rate at depth ${d}`);
    close(f.alive, Math.min(c.aliveMax, c.alive ** n), `alive at depth ${d}`);
    close(f.speed, Math.min(c.speedMax, c.speed ** n), `speed at depth ${d}`);
    if (d <= c.after) assert.deepEqual(f, { hp: 1, damage: 1, rate: 1, alive: 1, speed: 1 }, `depth ${d}: none`);
    if (d > 1) {
      const g = abyssFactors(d - 1);
      for (const k of ['hp', 'damage', 'rate', 'alive', 'speed']) assert.ok(f[k] >= g[k], `${k} never falls (depth ${d})`);
      const step = d > c.after ? (d > l.after ? [c.hp * l.hp, c.damage * l.damage] : [c.hp, c.damage]) : [1, 1];
      close(f.hp / g.hp, step[0], `the HP step into depth ${d}`);
      close(f.damage / g.damage, step[1], `the damage step into depth ${d}`);
    }
  }
  // the caps hold however deep
  const deep = abyssFactors(500);
  assert.deepEqual([deep.rate, deep.alive, deep.speed], [c.rateMax, c.aliveMax, c.speedMax], 'the caps');
  // the values are read where they act
  withConfig(c, { hp: 2, after: 1 }, () => close(abyssFactors(4).hp, 8, 'hp 2 from depth 2 on'));
  withConfig(c, { after: 1 }, () => withConfig(l, { hp: 3, after: 2 }, () => close(abyssFactors(4).hp / abyssFactors(2).hp, (c.hp * 3) ** 2, 'the late step from depth 3')));
  // in the run: world.abyss.f at every depth, through the gates – and the director plays the horde with it
  const TL = CONFIG.spawner.timeline;
  const LAST = TL[TL.length - 1];
  const w = abyssWorld({ seed: 'factors' });
  assert.deepEqual(w.abyss.f, abyssFactors(1));
  for (let d = 2; d <= l.after + A.block + 1; d++) {
    toDepth(w, d);
    assert.deepEqual(w.abyss.f, abyssFactors(d), `world.abyss.f at depth ${d}`);
    if (d % A.block === 0) {
      G.cheats.abyssDepth(w);
      assert.ok(w.abyss.gate > 0);
      assert.deepEqual(w.abyss.f, abyssFactors(d), `in the gate of depth ${d}: still its factors`);
    }
    if (w.time <= LAST.t || d % A.block === 0) continue;
    // past the last keyframe: the keyframe × the depth's factors, no overtime
    for (const b of bosses(w)) killEnemy(w, b.e, false);
    w.bossState.zoneAlive = false; // (set by a warden killed outside a step: the next step would clear it)
    updateDirectorValues(w);
    const f = w.abyss.f;
    const dr = w.director;
    close(dr.hpMul, LAST.hp * f.hp, `hpMul at depth ${d}`);
    close(dr.dmgMul, LAST.dmg * f.damage, `dmgMul at depth ${d}`);
    close(dr.spdMul, LAST.spd * f.speed, `spdMul at depth ${d}`);
    close(dr.rate, LAST.rate * w.mods.spawn * f.rate, `rate at depth ${d}`);
    assert.equal(dr.max, Math.min(CONFIG.limits.enemies - 20, A.maxAlive, Math.round(LAST.max * w.mods.spawnMax * f.alive)), `the alive cap at depth ${d}`);
  }
});

test('wardens: boss.base × every warden’s HP, the first one’s too – on top of zone 4’s boss values and the step per block (boss.hp, boss.rate, boss.damage); no base, or a senseless one, counts as 1', () => {
  const Bo = A.boss;
  assert.ok(Bo.base > 0 && Bo.hp >= 0 && Bo.rate >= 0 && Bo.damage >= 0, 'sane warden values');
  assert.equal(G.abyssGateBoss, abyssGateBoss, 'the facade exports the wardens');
  for (let gate = 1; gate <= 9; gate++) {
    const k = gate - 1;
    const t = abyssGateBoss(gate);
    assert.equal(t.type, A.bosses[k % A.bosses.length], `gate ${gate}: its warden in turn`);
    assert.equal(t.rep, 0);
    close(t.hpScale, Bo.base * (1 + Bo.hp * k), `gate ${gate}: hpScale`);
    close(t.dmg, 1 + Bo.damage * k, `gate ${gate}: damage`);
    close(t.rateMul, 1 + Bo.rate * k, `gate ${gate}: rate`);
  }
  /** The warden of gate `gate` in a fresh run: [max HP, the slot's hpScale, rateMul, dmgMul, the boss's base HP × zone 4]. */
  const wardenOf = (gate) => {
    const w = toDepth(abyssWorld({ seed: 'base' }), gate * A.block);
    assert.notEqual(G.cheats.abyssDepth(w), false, 'into the gate');
    const b = warden(w);
    assert.ok(b, 'the warden came');
    const cfg = B[b.e.type];
    return { hp: b.e.maxHp, hpScale: b.slot.hpScale, rateMul: b.slot.rateMul, dmgMul: b.slot.dmgMul, plain: cfg.hp * w.mods.bossHp, dmg: w.mods.damage * (w.mods.bossDamage ?? 1), w, b };
  };
  for (const gate of [1, 2, 5]) {
    const x = wardenOf(gate);
    const t = abyssGateBoss(gate);
    assert.equal(x.hp, Math.max(1, Math.round(x.plain * t.hpScale)), `gate ${gate}: its HP in the run`);
    close(x.hpScale, t.hpScale, `gate ${gate}: the slot’s hpScale (snapshot.js checks it)`);
    close(x.rateMul, t.rateMul, `gate ${gate}: the slot’s rateMul`);
    close(x.dmgMul, x.dmg * t.dmg, `gate ${gate}: its damage`);
    // the abilities take the same share of it whatever its base (bossScale reads the slot's hpScale)
    const share = (abilityDamage(x.w, 'nova', 1) * bossScale(x.w, x.b.e)) / x.b.e.maxHp;
    const twice = withConfig(Bo, { base: Bo.base * 2 }, () => {
      const y = wardenOf(gate);
      return (abilityDamage(y.w, 'nova', 1) * bossScale(y.w, y.b.e)) / y.b.e.maxHp;
    });
    assert.ok(Math.abs(share / twice - 1) < 1e-3, `gate ${gate}: an ability’s share of the warden does not depend on boss.base (${share} / ${twice})`);
  }
  // the lever: base 2 doubles every warden's HP – and nothing else of it
  for (const gate of [1, 3]) {
    const one = withConfig(Bo, { base: 1 }, () => wardenOf(gate));
    const two = withConfig(Bo, { base: 2 }, () => wardenOf(gate));
    assert.equal(one.hp, Math.max(1, Math.round(one.plain * (1 + Bo.hp * (gate - 1)))), `gate ${gate}, base 1: the HP of 2.2`);
    assert.equal(two.hp, Math.max(1, Math.round(one.plain * 2 * (1 + Bo.hp * (gate - 1)))), `gate ${gate}, base 2: twice`);
    close(two.hpScale, 2 * one.hpScale, 'hpScale');
    assert.deepEqual([two.rateMul, two.dmgMul], [one.rateMul, one.dmgMul], 'rate and damage as before');
  }
  // without a base (2.2's config), or with a senseless one: 1
  for (const base of [undefined, null, 0, -2, NaN]) {
    withConfig(Bo, { base }, () => {
      for (const gate of [1, 4]) close(abyssGateBoss(gate).hpScale, 1 + Bo.hp * (gate - 1), `base ${String(base)}, gate ${gate}`);
    });
  }
  // the mini-bosses do not know it: their HP follows the depth's factors alone
  const w = toDepth(abyssWorld({ seed: 'base-mini' }), 3);
  const mini = withConfig(Bo, { base: 5 }, () => {
    play(w, 1);
    return bosses(w).find((b) => b.slot.kind === 1);
  });
  assert.ok(mini, 'the mini-boss of depth 3');
  close(mini.slot.hpScale, abyssFactors(3).hp, 'a mini-boss’s hpScale: the depth’s factor');
});

/**
 * One step of the bosses with boss `e` parked in a long pause right beside the ship (no pattern starts, no leash) →
 * how fast its timers ran (× real time), its pace, and the step's events.
 */
function bossStep(w, e) {
  const s = w.bossState.slots[e.bossSlot];
  assert.ok(s.e === e, 'the boss holds its slot');
  s.act = -1;
  s.gap = 1000;
  e.hp = e.maxHp; // phase 0: no phase rate on top
  e.x = w.player.x + 110;
  e.y = w.player.y - 50;
  const n = Math.min(s.cfg.patterns.length, s.cds.length);
  for (let k = 0; k < n; k++) s.cds[k] = 500;
  w.events.clear();
  updateBosses(w, DT);
  assert.equal(s.phase, 0);
  for (let k = 0; k < n; k++) assert.ok(Math.abs((500 - s.cds[k]) / DT - (1000 - s.gap) / DT) < 1e-3, 'its pattern cooldowns run as fast as its pause');
  return { rate: (1000 - s.gap) / DT, pace: Math.hypot(e.vx, e.vy), events: drain(w), slot: s };
}

/** The step in which a boss alive `after` s enrages: one step before it is calm, then it rages → both measurements. */
function rageAt(w, e, after) {
  const s = w.bossState.slots[e.bossSlot];
  e.enraged = false;
  s.alive = after - 1.5 * DT;
  const calm = bossStep(w, e);
  assert.equal(e.enraged, false, `calm half a step before ${after} s`);
  const raging = bossStep(w, e);
  assert.equal(e.enraged, true, `enraged at ${after} s`);
  const later = bossStep(w, e);
  assert.equal(e.enraged, true);
  return { calm, raging, later };
}

test('rage: a warden alive rage.after s enrages – its timers and its pace × rage.mul – and says so once (wardenRage, a = its gate), in every block; the pact Zeitdruck only brings it sooner', () => {
  const R = A.rage;
  assert.ok(R.after > 0 && R.mul > 1, 'a rage that comes and hurts');
  const w = abyssWorld({ seed: 'rage' });
  for (const gate of [1, 2, 4]) {
    toDepth(w, gate * A.block);
    assert.notEqual(G.cheats.abyssDepth(w), false, 'into the gate');
    const b = warden(w);
    assert.ok(b, `gate ${gate}: its warden`);
    assert.equal(abyssRageAfter(w), R.after);
    const base = (w.mods.bossRate ?? 1) * abyssGateBoss(gate).rateMul;
    const x = rageAt(w, b.e, R.after);
    close(x.calm.rate, base, `gate ${gate}: its timers before the rage`);
    close(x.calm.pace, b.e.speed, `gate ${gate}: its pace before the rage`);
    assert.equal(x.calm.events.some((e) => e.type === 'wardenRage'), false);
    close(x.raging.rate, base * R.mul, `gate ${gate}: its timers in rage`);
    close(x.raging.pace, b.e.speed * R.mul, `gate ${gate}: its pace in rage`);
    const said = x.raging.events.filter((e) => e.type === 'wardenRage');
    assert.deepEqual(said.map((e) => [e.a, e.x, e.y]), [[gate, b.e.x, b.e.y]], `gate ${gate}: wardenRage once, with its gate, where the warden is`);
    assert.equal(x.later.events.some((e) => e.type === 'wardenRage'), false, 'not again');
    close(x.later.rate, base * R.mul, 'it stays in rage');
  }
  // the values are read where they act
  const b = warden(w);
  withConfig(R, { after: 7, mul: 3 }, () => {
    const x = rageAt(w, b.e, 7);
    close(x.raging.rate / x.calm.rate, 3, 'rage.mul 3 after 7 s');
    close(x.raging.pace / x.calm.pace, 3, 'its pace too');
  });
  // Zeitdruck (2.3 D): the warden rages after the pact's time when that is sooner – never later, and no harder
  const soon = A.pacts.rush.rules.rageAfter;
  assert.ok(soon > 0);
  w.abyss.pacts.push('rush');
  assert.equal(abyssRageAfter(w), Math.min(R.after, soon));
  const z = rageAt(w, b.e, Math.min(R.after, soon));
  close(z.raging.rate / z.calm.rate, R.mul, 'Zeitdruck: the same rage');
  assert.equal(z.raging.events.filter((e) => e.type === 'wardenRage').length, 1);
  withConfig(R, { after: soon / 2 }, () => assert.equal(abyssRageAfter(w), soon / 2, 'a rage.after below the pact’s time stays'));
  w.abyss.pacts.length = 0;
});

test('rage, played: the warden of gate 1 enrages rage.after s after it came – one wardenRage in the whole fight', () => {
  const R = A.rage;
  const w = toDepth(abyssWorld({ seed: 'rage-played' }), A.block);
  assert.notEqual(G.cheats.abyssDepth(w), false, 'into the gate');
  const b = warden(w);
  assert.ok(b);
  assert.equal(b.slot.alive, 0, 'it just came');
  const t0 = w.time;
  const events = play(w, Math.ceil((R.after + 6) * 60), {
    each: (x) => {
      b.e.hp = b.e.maxHp; // the fight is not the test: the warden lives through it
    },
  });
  assert.ok(b.e.alive && w.abyss.gate === 1, 'the fight went on');
  const said = events.filter((e) => e.type === 'wardenRage');
  assert.equal(said.length, 1, 'once');
  assert.equal(said[0].a, 1, 'its gate');
  assert.ok(Math.abs(said[0].t - t0 - R.after) <= 2 * DT, `after ${said[0].t - t0} s`);
  assert.equal(b.e.enraged, true);
});

test('rage: the abyss’s mini-bosses and the bosses of a zone run, the daily and a weekly run keep bosses.enrageAfter and enrageMul – no wardenRage there', () => {
  const R = A.rage;
  assert.ok(B.enrageAfter > 0 && B.enrageMul > 1);
  const check = (w, e, what) => {
    const s = w.bossState.slots[e.bossSlot];
    const base = (s.kind === 2 ? (w.mods.bossRate ?? 1) : 1) * s.rateMul;
    // whatever the abyss's rage says: twice as soon and twice as hard changes nothing here
    for (const rage of [{}, { after: B.enrageAfter / 2, mul: B.enrageMul * 2 }, { after: B.enrageAfter * 2, mul: B.enrageMul * 2 }]) {
      withConfig(R, rage, () => {
        const x = rageAt(w, e, B.enrageAfter);
        close(x.calm.rate, base, `${what}: its timers before the rage`);
        close(x.raging.rate, base * B.enrageMul, `${what}: its timers in rage`);
        close(x.raging.pace / x.calm.pace, B.enrageMul, `${what}: its pace in rage`);
        for (const part of [x.calm, x.raging, x.later]) assert.equal(part.events.some((ev) => ev.type === 'wardenRage'), false, `${what}: no wardenRage`);
      });
    }
  };
  // the abyss's mini-bosses: both types, early and under every load
  const w = abyssWorld({ seed: 'rage-mini' });
  const deepest = Math.max(A.stormFrom, ...Object.keys(LOADS).map((k) => LOADS[k].from));
  for (const d of [2, 3, deepest + 1]) {
    toDepth(w, d);
    for (const b of bosses(w)) killEnemy(w, b.e, false);
    const e = G.cheats.spawnBoss(w, 'mini');
    assert.ok(e && e.boss === 1);
    check(w, e, `the abyss’s ${e.type} at depth ${d}`);
  }
  assert.equal(w.abyss.gate, 0);
  // the zone boss and a mini-boss of the other runs
  const runs = {
    'a zone run': { zoneIndex: 3 },
    'a zone-1 run at heat': { zoneIndex: 0, heat: 3 },
    'the daily': { zoneIndex: 3, daily: true },
    'a weekly run': { zoneIndex: 3, weekly: { week: '2026-12-07', mutators: ['elite'], pay: 1 } },
    'a relic run': { zoneIndex: 3, relic: 'glass' },
  };
  for (const [what, opts] of Object.entries(runs)) {
    const z = G.createWorld({ seed: 'rage-others', ...opts });
    z.debug.god = true;
    if (opts.weekly) assert.ok(z.weekly, 'a weekly run');
    if (opts.daily) assert.equal(z.daily, true);
    if (opts.relic) assert.ok(z.rules, 'a relic run');
    const boss = G.cheats.spawnBoss(z, 'zone');
    assert.ok(boss && boss.boss === 2);
    check(z, boss, `${what}: its zone boss`);
    const mini = G.cheats.spawnBoss(z, 'mini');
    assert.ok(mini && mini.boss === 1);
    check(z, mini, `${what}: a mini-boss`);
  }
});

// --- the streams ----------------------------------------------------------------------------------------------------

test('streams: nothing the abyss adds draws from world.rng (the crit stream) – the clock and the gate draw nothing at all, a warden’s spot, the elite pack, the pact offer and the cracks come from world.rngAbyss, the rage from nowhere', () => {
  const deepest = Math.max(A.stormFrom, ...Object.keys(LOADS).map((k) => LOADS[k].from));
  const last = Math.ceil(deepest / A.block) * A.block; // the last depth of the block in which every load acts
  const w = toDepth(abyssWorld({ seed: 'streams' }), last);
  for (const b of bosses(w)) killEnemy(w, b.e, false);
  w.enemies.clear();
  w.pickups.clear();
  w.hazards.clear();
  w.events.clear();
  w.abyss.packDue = false;
  const ab = w.abyss;
  /** `fn()` → the streams it moved. */
  const moved = (fn) => {
    const before = streams(w);
    fn();
    const after = streams(w);
    return STREAMS.filter((k, i) => JSON.stringify(after[i]) !== JSON.stringify(before[i]));
  };
  // the clock: steps of a depth, its end (the wage, the gate) – no draw
  assert.deepEqual(moved(() => { for (let i = 0; i < 30; i++) updateAbyss(w, DT); }), [], 'the clock');
  clockOn(w, depthStart(last + 1) - ab.clock - DT / 2);
  assert.deepEqual(moved(() => updateAbyss(w, DT)), [], 'the end of the block: its wage, its gate');
  assert.equal(ab.gate, last / A.block);
  assert.ok(drain(w).some((e) => e.type === 'abyssWage'), 'the wage was paid');
  // the warden: one draw from world.rngAbyss for its spot (and its own from rngAI, like every enemy)
  const rng = cloneRng(w.rngAbyss);
  rng.next();
  const spawn = moved(() => updateBosses(w, DT));
  const b = warden(w);
  assert.ok(b, 'the warden came');
  assert.ok(spawn.includes('rngAbyss') && spawn.every((k) => k === 'rngAbyss' || k === 'rngAI'), `the warden’s spawn: ${spawn}`);
  assert.deepEqual(rngState(w.rngAbyss), rngState(rng), 'one draw: its spot');
  // its rage: no draw
  b.slot.alive = abyssRageAfter(w) - DT / 2;
  b.slot.gap = 1000;
  assert.deepEqual(moved(() => updateBosses(w, DT)), [], 'the rage');
  assert.equal(b.e.enraged, true);
  // its death: the wage, the next depth, the pact offer (world.rngAbyss) and its loot – never world.rng
  const kill = moved(() => killEnemy(w, b.e, false));
  assert.equal(ab.depth, last + 1);
  assert.ok(Array.isArray(ab.offer) && ab.offer.length === A.pacts.offer, 'the pacts were dealt');
  assert.ok(kill.includes('rngAbyss') && !kill.includes('rng') && !kill.includes('rngSpawn') && !kill.includes('rngEvents') && !kill.includes('rngStorm'), `the warden’s death: ${kill}`);
  G.checkPact(w);
  assert.equal(w.state, 'pact');
  const take = moved(() => assert.equal(G.choosePact(w, ab.offer[0]), true));
  assert.deepEqual(take, [], 'taking a pact draws nothing');
  assert.equal(ab.pacts.length, 1);
  // the new depth: its elite pack from world.rngAbyss (and rngAI), then nothing of it again
  w.enemies.clear();
  w.director.acc = 0;
  assert.equal(ab.packDue, true);
  const pack = moved(() => updateSpawner(w, DT));
  assert.ok(pack.includes('rngAbyss') && pack.every((k) => k === 'rngAbyss' || k === 'rngAI'), `the elite pack: ${pack}`);
  // the cracks: world.rngAbyss alone; the storm: its own stream as ever
  assert.deepEqual(moved(() => updateCracks(w, LOADS.cracks.every)), ['rngAbyss'], 'a crack');
  w.storm.next = w.time;
  assert.deepEqual(moved(() => updateStorm(w, DT)), ['rngStorm'], 'a volley of the storm');
  // the heals under the load: no draw
  w.stats.regen = 5;
  w.player.hp = 1;
  assert.deepEqual(moved(() => updatePlayer(w, DT, IDLE)), [], 'regeneration');
});
