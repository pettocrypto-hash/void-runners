// 2.2 A (PLAN-2.2.md §1, the build plan's §3.2): DER ABGRUND in the simulation – createWorld({ abyss }), the abyss clock
// and its depths, the gates and their depth bosses, the mini-bosses, the director without overtime, the abilities'
// share of a boss, the credit cap, the storm from depth 16, the debug jump, the bot's exit, the summary and the
// snapshot rules (game/abyss.js, bosses.js, spawner.js, pickups.js, upgrades.js, hazards.js, snapshot.js). Normal runs
// stay byte-identical: tests/run-golden.test.mjs and tests/balance-2.1.test.mjs replay them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CONFIG } from '../src/config.js';
import * as G from '../src/game/index.js';
import { RNG } from '../src/core/rng.js';
import { killEnemy } from '../src/game/combat.js';
import { spawnBossLoot, spawnPickup } from '../src/game/pickups.js';
import { bankCredits } from '../src/game/abyss.js';
import { abilityDamage, bossScale } from '../src/game/abilities.js';
import { rollChoices, setPassiveLevel } from '../src/game/upgrades.js';

const A = CONFIG.abyss;
const DT = 1 / 60;
const IDLE = { mx: 0, my: 0, ab: 0 };
const TL = CONFIG.spawner.timeline;
const LAST = TL[TL.length - 1];
const GOLDEN = JSON.parse(readFileSync(new URL('./fixtures/run-golden-2.1.4.json', import.meta.url), 'utf8'));

const close = (a, b, msg) => assert.ok(Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(b)), `${msg}: ${a} ≠ ${b}`);

/** An abyss world that cannot die (god mode: the tests drive the clock, not the fight). */
function abyssWorld(opts = {}) {
  const w = G.createWorld({ seed: 'abyss-test', characterId: 'vex', abyss: true, ...opts });
  w.debug.god = true;
  return w;
}

/** The events of the last step(s) as plain rows, and the queue cleared. */
function drain(w) {
  const out = [];
  for (let i = 0; i < w.events.count; i++) {
    const e = w.events.items[i];
    out.push({ type: e.type, v: e.v, a: e.a, ref: e.ref });
  }
  w.events.clear();
  return out;
}

/**
 * `frames` steps (level-ups take the first card, a portal is declined unless `extract`); `each(w, i)` after every
 * step (its events still queued); `until(w)` stops early. Returns the events of every step.
 */
function play(w, frames, { input = IDLE, each = null, until = null, extract = false } = {}) {
  const events = [];
  let guard = 0;
  for (let i = 0; i < frames; ) {
    if (w.state === 'levelup') {
      assert.ok(++guard < 2000, 'level-up loop');
      G.applyChoice(w, 0);
      continue;
    }
    if (w.state === 'portal') {
      G.chooseExtraction(w, extract);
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

/** The live bosses: [{ e, slot }] (kind 1 mini, 2 depth boss). */
function bosses(w) {
  return w.bossState.slots.filter((s) => s.e !== null && s.e.alive && s.e.id === s.id).map((s) => ({ e: s.e, slot: s }));
}

/**
 * cheats.abyssDepth until the start of depth `d` (a test run from then on): a gate's boss is killed on the way, and so
 * are the mini-bosses before each jump (four alive would hold the gate's boss back) – the one of depth `d` stays.
 */
function toDepth(w, d) {
  let guard = 0;
  while (w.abyss.depth < d || w.abyss.gate > 0) {
    assert.ok(++guard < 200, 'toDepth loop');
    if (w.abyss.gate > 0) {
      const b = bosses(w).find((x) => x.slot.kind === 2);
      assert.ok(b, 'the gate has its boss');
      killEnemy(w, b.e, false);
    } else {
      for (const b of bosses(w)) killEnemy(w, b.e, false);
      assert.notEqual(G.cheats.abyssDepth(w), false);
    }
    w.enemies.sweep();
  }
  w.events.clear();
}

/**
 * The run state without the session-wide id counters (worldDigest hashes them and the pool ids, so two worlds of one
 * process never share a digest – tests/abilities.test.mjs): what the run is, not which ids it drew.
 */
function fingerprint(w) {
  const en = [];
  for (let i = 0; i < w.enemies.count; i++) {
    const e = w.enemies.items[i];
    if (e.alive) en.push(e.type, e.x, e.y, e.hp, e.maxHp, e.boss);
  }
  const slots = w.bossState.slots.map((s) => [s.kind, s.type, s.e ? s.e.hp : null, s.hpScale, s.rateMul, s.dmgMul, s.act, s.actT]);
  const streams = ['rng', 'rngSpawn', 'rngCards', 'rngLoot', 'rngAI', 'rngEvents', 'rngBoss', 'rngStorm', 'rngAbyss'].map((k) => (w[k] ? { ...w[k] } : null));
  return JSON.stringify([G.getRunSummary(w), w.tick, w.time, w.state, w.credits, w.player, w.abyss, w.director, w.storm, slots, streams, en, w.pickups.count, w.bullets.count]);
}

test('createWorld({ abyss }): zone 4 at heat 0 in the abyss zone – no daily, week or relic, whatever is passed; no planned portal or boss', () => {
  const meta = { add: { maxHp: 20 }, pct: { damage: 0.2 }, rerolls: 2, revives: 1, retention: 0.1 };
  const w = G.createWorld({
    seed: 'force', characterId: 'krait', zoneIndex: 1, heat: 7, relic: 'glass', daily: true,
    weekly: { week: '2026-12-07', mutators: ['elite'], pay: 1 }, meta, lockedAbilities: ['storm'], abyss: true,
  });
  assert.equal(w.zoneIndex, G.ABYSS_ZONE);
  assert.equal(G.ABYSS_ZONE, 3);
  assert.equal(w.zone, A.zone, 'the abyss zone object itself');
  assert.deepEqual([w.heat, w.daily, w.weekly, w.rules], [0, false, null, null]);
  assert.equal(w.characterId, 'krait');
  assert.equal(w.meta, meta, 'the shop counts');
  assert.equal(w.abilities.storm.level, 0, 'locked abilities stay locked');
  // the world of ION-STURM at heat 0: the same mods as a normal run there – every credit banked × CONFIG.abyss.pay
  const z4 = G.createWorld({ seed: 'force', zoneIndex: 3, heat: 0 });
  assert.equal(z4.mods.pay, 1);
  assert.ok(A.pay > 0 && A.pay < 1, 'the abyss pays less than zone 4 (A1 measurement)');
  assert.deepEqual(w.mods, { ...z4.mods, pay: A.pay });
  assert.deepEqual([w.nextPortalAt, w.nextMiniBossAt], [Infinity, Infinity]);
  assert.ok(w.rngAbyss instanceof RNG);
  assert.deepEqual(w.abyss, { depth: 1, clock: 0, gate: 0, bosses: 0, minis: 0, cap: A.creditCap, capHit: false, stormOn: false, f: { hp: 1, damage: 1, rate: 1, alive: 1, speed: 1 }, dev: false });
  // every other stream is the normal run's (a fork never advances the base generator)
  const plain = G.createWorld({ seed: 'force', zoneIndex: 3 });
  for (const k of ['rng', 'rngSpawn', 'rngCards', 'rngLoot', 'rngAI', 'rngEvents', 'rngBoss', 'rngStorm']) assert.deepEqual({ ...w[k] }, { ...plain[k] }, k);
  // a normal run: no abyss, no abyss stream; any other value of the option is no abyss run
  assert.deepEqual([plain.abyss, plain.rngAbyss, plain.zone], [null, null, CONFIG.zones[3]]);
  for (const v of [false, 1, 'yes', null, undefined]) {
    const x = G.createWorld({ seed: 'force', zoneIndex: 1, abyss: v });
    assert.deepEqual([x.abyss, x.zoneIndex], [null, 1], String(v));
  }
  assert.equal(G.createWorld({ abyss: { dev: true } }).abyss.dev, true, '{ dev: true }: a test run from the start');
  assert.equal(G.createWorld({ abyss: {} }).abyss.dev, false);
});

test('abyss clock: depth 2 and its mini-boss at 2:00 – no portal, no normal schedule; the summary carries the depth', () => {
  const w = abyssWorld();
  const events = play(w, 125 * 60);
  const depth = events.filter((e) => e.type === 'abyssDepth');
  assert.deepEqual(depth.map((e) => e.a), [2], 'one depth on');
  assert.ok(Math.abs(depth[0].t - 120) < 2 * DT, 'at 2:00');
  const spawns = events.filter((e) => e.type === 'spawnBoss');
  assert.deepEqual(spawns.map((e) => [e.a, e.ref]), [[1, 'JÄGER']], 'the mini-boss of depth 2, nothing else');
  assert.ok(Math.abs(spawns[0].t - 120) < 2 * DT);
  assert.equal(w.abyss.depth, 2);
  assert.equal(w.abyss.minis, 1);
  close(w.abyss.clock, w.time, 'the clock runs with the run outside a gate');
  assert.deepEqual([w.portalsOpened, w.portal], [0, null], 'no planned portal');
  const mini = bosses(w).find((b) => b.slot.kind === 1);
  if (mini) {
    // depth 2: factors 1, repeat step 0
    assert.equal(mini.e.maxHp, Math.max(1, Math.round(CONFIG.bosses.hunter.hp * w.mods.miniHp)));
    assert.deepEqual([mini.slot.hpScale, mini.slot.rateMul], [1, 1]);
  }
  const s = G.getRunSummary(w);
  assert.deepEqual([s.abyss, s.abyssBosses, s.abyssCap, 'abyssDev' in s], [2, 0, false, false]);
  assert.deepEqual([s.zoneIndex, s.heat, s.daily, s.bossKilled], [3, 0, false, false]);
  assert.equal('relic' in s || 'weekly' in s || 'mutators' in s, false);
});

test('abyss gate: at 10:00 the depth boss (OVERSEER at 26000 × mods.bossHp); the clock stands while it lives; its kill → depth 6 and the golden portal; extract → abyss 6, 1 boss', () => {
  const w = abyssWorld();
  assert.equal(G.cheats.abyssDepth(w, 4), 5, 'to depth 5 (clock 8:00)');
  w.events.clear();
  // the last depth of the block runs on the real clock; the horde is cleared now and then, the gate boss never
  let events = play(w, 130 * 60, { each: (x, i) => { if (x.abyss.gate === 0 && i % 10 === 0) G.cheats.killAll(x); }, until: (x) => x.abyss.gate > 0 });
  assert.equal(w.abyss.gate, 1);
  assert.equal(w.abyss.depth, 5);
  assert.equal(w.abyss.clock, A.every * 5, 'the clock stands at the end of the block');
  assert.ok(Math.abs(w.time - 600) < 2 * DT, 'at 10:00');
  const gate = events.findIndex((e) => e.type === 'abyssGate');
  assert.ok(gate >= 0, 'abyssGate');
  assert.deepEqual([events[gate].a, events[gate].ref], [1, 'OVERSEER']);
  assert.deepEqual([events[gate + 1].type, events[gate + 1].a, events[gate + 1].ref], ['spawnBoss', 2, 'OVERSEER'], 'followed by the usual spawnBoss of kind 2');
  const boss = bosses(w).find((b) => b.slot.kind === 2);
  assert.equal(boss.e.type, 'boss1');
  assert.equal(boss.e.maxHp, Math.round(26000 * w.mods.bossHp));
  assert.deepEqual([boss.slot.hpScale, boss.slot.rateMul], [1, 1], 'block 1: zone 4\'s boss values');
  close(boss.slot.dmgMul, w.mods.damage * w.mods.bossDamage, 'its damage');
  // the clock stands while the boss lives – time spent on it brings no depth
  const t0 = w.time;
  events = play(w, 600);
  assert.ok(w.time > t0 + 9);
  assert.deepEqual([w.abyss.clock, w.abyss.depth, w.abyss.gate], [A.every * 5, 5, 1]);
  assert.equal(events.filter((e) => e.type === 'abyssDepth').length, 0);
  assert.equal(w.bossState.zoneAlive, true, 'the director is damped as for a zone boss');
  // its kill: the next depth at once and the golden portal
  G.cheats.killAll(w);
  events = drain(w);
  assert.deepEqual([w.abyss.depth, w.abyss.gate, w.abyss.bosses], [6, 0, 1]);
  assert.deepEqual(events.filter((e) => e.type === 'abyssDepth').map((e) => e.a), [6]);
  assert.ok(w.portal && w.portal.final, 'the golden portal');
  assert.deepEqual([w.bossKilled, w.zoneBossDone], [true, true]);
  play(w, 60);
  assert.ok(w.abyss.clock > A.every * 5 && w.abyss.clock < A.every * 6, 'the clock runs again in depth 6');
  // out through the golden portal
  const pt = w.portal;
  w.player.x = pt.x;
  w.player.y = pt.y;
  play(w, 120, { input: IDLE, until: (x) => x.state === 'portal' });
  assert.equal(w.state, 'portal');
  assert.equal(G.chooseExtraction(w, true), true);
  const s = G.getRunSummary(w);
  assert.deepEqual([s.outcome, s.abyss, s.abyssBosses, s.bossKilled, s.zoneCleared, s.zoneIndex, s.heat], ['extracted', 6, 1, true, true, 3, 0]);
  assert.equal(s.abyssDev, true, 'the jump made it a test run');
  assert.equal(s.creditsKept, s.credits, 'an exit keeps every credit');
});

test('abyss director: depth 8 – the last keyframe × the depth factors, no overtime; the late step after late.after', () => {
  const w = abyssWorld();
  toDepth(w, 8);
  play(w, 2); // (the director reads bossState.zoneAlive of the step before: the gate's boss died without a step)
  const d = w.director;
  const m = w.mods;
  assert.ok(w.time > LAST.t + 60, 'well past the last keyframe');
  assert.equal(bosses(w).some((b) => b.slot.kind === 2), false);
  close(d.hpMul, LAST.hp * 1.2 ** 4, 'hpMul = timeline(360).hp × 1.2^4');
  close(d.dmgMul, LAST.dmg * 1.08 ** 4, 'dmgMul');
  close(d.spdMul, LAST.spd * 1.02 ** 4, 'spdMul');
  close(d.rate, LAST.rate * m.spawn * 1.05 ** 4, 'rate');
  assert.equal(d.max, Math.min(CONFIG.limits.enemies - 20, A.maxAlive, Math.round(LAST.max * m.spawnMax * 1.02 ** 4)));
  // a normal zone-4 run at that time has overtime on top
  const z = G.createWorld({ seed: 'abyss-test', zoneIndex: 3 });
  G.cheats.skipTime(z, w.time);
  assert.ok(z.director.hpMul > LAST.hp * 2, 'a normal run grows by overtime');
  // the factors: caps and the late step
  const f = G.abyssFactors(4);
  assert.deepEqual(f, { hp: 1, damage: 1, rate: 1, alive: 1, speed: 1 }, 'depth 1–4: none');
  const f30 = G.abyssFactors(30);
  const late = A.late;
  assert.ok(late.after > A.curve.after && late.after < 30);
  close(f30.hp, 1.2 ** 26 * late.hp ** (30 - late.after), 'hp at 30');
  close(f30.damage, 1.08 ** 26 * late.damage ** (30 - late.after), 'damage at 30');
  assert.deepEqual([f30.rate, f30.alive, f30.speed], [A.curve.rateMax, A.curve.aliveMax, A.curve.speedMax], 'the caps');
  close(G.abyssFactors(late.after + 1).hp / G.abyssFactors(late.after).hp, 1.2 * late.hp, 'the late step from late.after + 1');
  close(G.abyssFactors(late.after + 1).damage / G.abyssFactors(late.after).damage, 1.08 * late.damage);
  close(G.abyssFactors(late.after).hp / G.abyssFactors(late.after - 1).hp, 1.2, 'not before');
});

test('abyss depth bosses: OVERSEER, SANDWURM, VOID-HERZ, TEMPEST, then OVERSEER again – HP +50 %, rate +10 %, damage +25 % per block', () => {
  const w = abyssWorld();
  const m = w.mods;
  const types = [];
  for (let block = 1; block <= 5; block++) {
    toDepth(w, block * A.block);
    assert.notEqual(G.cheats.abyssDepth(w), false, 'into the gate');
    assert.equal(w.abyss.gate, block);
    const b = bosses(w).find((x) => x.slot.kind === 2);
    assert.ok(b, 'block ' + block + ': its boss');
    types.push(b.e.type);
    const cfg = CONFIG.bosses[b.e.type];
    const k = block - 1;
    assert.equal(b.e.maxHp, Math.round(cfg.hp * m.bossHp * (1 + 0.5 * k)), 'block ' + block + ' HP');
    close(b.slot.hpScale, 1 + 0.5 * k, 'hpScale');
    close(b.slot.rateMul, 1 + 0.1 * k, 'rateMul');
    close(b.slot.dmgMul, m.damage * m.bossDamage * (1 + 0.25 * k), 'dmgMul');
    assert.deepEqual(G.abyssGateBoss(block), { type: b.e.type, rep: 0, hpScale: 1 + 0.5 * k, dmg: 1 + 0.25 * k, rateMul: 1 + 0.1 * k });
    assert.equal(G.cheats.abyssDepth(w), false, 'no jump out of a gate');
  }
  assert.deepEqual(types, ['boss1', 'boss2', 'boss3', 'boss4', 'boss1']);
});

test('abyss depth bosses: a later block’s boss attacks faster – its pattern timers run × (1 + boss.rate × (block − 1)) on top of zone 4’s bossRate, the same boss type as well (QA A1 G18)', () => {
  const w = abyssWorld({ seed: 'rate' });
  const N = 20; // 1/3 s: inside every measured block’s intro gap (introGap at a rate ≤ 2.1)
  const rate = {};
  for (const block of [1, 2, 3, 5]) {
    toDepth(w, block * A.block);
    assert.notEqual(G.cheats.abyssDepth(w), false, 'into the gate');
    const b = bosses(w).find((x) => x.slot.kind === 2);
    assert.ok(b, `block ${block}: its boss`);
    const s = b.slot;
    assert.deepEqual([s.act, s.phase, s.gap], [-1, 0, CONFIG.bosses.introGap], `block ${block}: fresh`);
    const n = Math.min(s.cfg.patterns.length, s.cds.length);
    const cds0 = Array.from(s.cds.subarray(0, n));
    play(w, N);
    assert.ok(s.e === b.e, 'the same boss');
    assert.deepEqual([s.act, s.phase, b.e.enraged], [-1, 0, false], 'still in its intro: no pattern, no phase, no rage');
    assert.ok(s.gap > 0, 'its intro gap ran in every step');
    const want = (w.mods.bossRate ?? 1) * (1 + A.boss.rate * (block - 1));
    rate[block] = (CONFIG.bosses.introGap - s.gap) / (N * DT);
    close(rate[block], want, `block ${block}: its intro gap`);
    let measured = 0;
    for (let k = 0; k < n; k++) {
      if (!(s.cds[k] > 0)) continue; // ran out inside the window: fewer steps counted
      close((cds0[k] - s.cds[k]) / (N * DT), want, `block ${block}: pattern ${k}’s cooldown`);
      measured++;
    }
    assert.ok(measured >= 2, `block ${block}: cooldowns measured`);
  }
  for (const block of [2, 3, 5]) close(rate[block] / rate[1], 1 + A.boss.rate * (block - 1), `block ${block} / block 1`);
  assert.equal(A.bosses[4 % A.bosses.length], A.bosses[0], 'block 5: block 1’s boss again – only its block makes it faster');
});

test('abyss mini-bosses: one per depth but the first of a block, JÄGER and PHALANX in turn, repeat step at most mini.repMax, HP and damage × the depth', () => {
  const w = abyssWorld();
  toDepth(w, 7);
  // jumped: the skipped depths' minis never come, the one of depth 7 came at once
  assert.equal(w.abyss.minis, 5, 'due by depth 7: depths 2–5 and 7');
  const mini = bosses(w).find((b) => b.slot.kind === 1);
  assert.ok(mini, 'the mini-boss of depth 7');
  const n = 4; // the fifth mini of the run (depths 2–5, 7)
  const type = CONFIG.bosses.miniTypes[n % CONFIG.bosses.miniTypes.length];
  assert.equal(mini.e.type, type);
  const cfg = CONFIG.bosses[type];
  const f = G.abyssFactors(7);
  const rep = Math.min(n, A.mini.repMax);
  assert.ok(A.mini.repMax >= 1 && A.mini.repMax < n, 'the fifth mini-boss is at the capped repeat step');
  assert.equal(rep, A.mini.repMax);
  assert.equal(mini.e.maxHp, Math.round(cfg.hp * w.mods.miniHp * (1 + cfg.hpRepeat * rep) * f.hp));
  close(mini.slot.dmgMul, w.mods.damage * (1 + cfg.dmgRepeat * rep) * f.damage, 'damage');
  close(mini.slot.hpScale, f.hp, 'hpScale');
  assert.equal(mini.slot.rateMul, 1);
  // depth 11 (the first of block 3) brings none, depth 12 one
  toDepth(w, 11);
  G.cheats.killAll(w);
  const before = w.abyss.minis;
  assert.equal(bosses(w).length, 0);
  G.cheats.abyssDepth(w);
  assert.equal(w.abyss.depth, 12);
  assert.equal(w.abyss.minis, before + 1);
  assert.equal(bosses(w).filter((b) => b.slot.kind === 1).length, 1);
});

test('abyss abilities: an ability takes the same share of a depth boss in every block – and of TEMPEST in a normal zone-4 run', () => {
  const w = abyssWorld();
  const shares = [];
  for (let block = 1; block <= 5; block++) {
    toDepth(w, block * A.block);
    G.cheats.abyssDepth(w);
    play(w, 1);
    const b = bosses(w).find((x) => x.slot.kind === 2);
    const share = (abilityDamage(w, 'nova', 1) * bossScale(w, b.e)) / b.e.maxHp;
    shares.push(share * CONFIG.bosses[b.e.type].hp); // per base HP: the bosses differ in their own HP
  }
  for (const s of shares) close(s, shares[0], 'the same share');
  // a normal zone-4 run late enough (director ≥ bossDirector): TEMPEST takes the same share
  const z = G.createWorld({ seed: 'abyss-test', zoneIndex: 3 });
  z.debug.god = true;
  G.cheats.skipTime(z, w.time);
  play(z, 1);
  const t = G.cheats.spawnBoss(z, 'zone');
  close((abilityDamage(z, 'nova', 1) * bossScale(z, t)) / t.maxHp * CONFIG.bosses.boss4.hp, shares[0], 'as TEMPEST in zone 4');
  // in a normal run the slot scale is 1 and never read
  const s = z.bossState.slots[t.bossSlot];
  assert.deepEqual([s.hpScale, s.rateMul], [1, 1]);
  const k = bossScale(z, t);
  s.hpScale = 5;
  assert.equal(bossScale(z, t), k, 'outside the abyss hpScale changes nothing');
  s.hpScale = 1;
});

test('abyss credit cap: coins, a chest, a credit card and the debug panel bank at most the cap – then no coin, no cache, no credit card; abyssCap once', () => {
  const cap = A.creditCap;
  const w = abyssWorld();
  const p = w.player;
  G.cheats.addCredits(w, cap - 10);
  assert.equal(w.credits, cap - 10);
  // a coin worth 25 banks the last 10
  spawnPickup(w, 'credit', p.x, p.y, 25);
  let events = play(w, 3);
  assert.equal(w.credits, cap);
  assert.equal(w.abyss.capHit, true);
  assert.deepEqual(events.filter((e) => e.type === 'abyssCap').map((e) => e.a), [cap]);
  assert.deepEqual(events.filter((e) => e.type === 'credit').map((e) => e.v), [10], 'the coin shows what it banked');
  // more coins and a chest: nothing more banked, no second abyssCap, the chest still opens its offer
  spawnPickup(w, 'credit', p.x, p.y, 40);
  G.cheats.giveChest(w);
  events = [];
  for (let i = 0; i < 4 && w.state === 'playing'; i++) {
    G.stepWorld(w, DT, IDLE);
    events.push(...drain(w));
  }
  assert.equal(w.credits, cap);
  assert.equal(events.filter((e) => e.type === 'abyssCap').length, 0, 'abyssCap fires once');
  assert.equal(events.filter((e) => e.type === 'credit').length, 0, 'a coin that banks nothing shows nothing');
  assert.deepEqual(events.filter((e) => e.type === 'chest').map((e) => e.v), [0]);
  assert.equal(w.state, 'levelup');
  assert.equal(w.choiceSource, 'chest');
  assert.equal(w.levelChoices.some((c) => c.kind === 'credits'), false, 'no credit card at the cap');
  G.applyChoice(w, 0);
  G.cheats.addCredits(w, 500);
  assert.equal(w.credits, cap, 'the debug panel too');
  // kills drop no coin at the cap, a mini-boss no cache (its chest still comes)
  G.cheats.skipTime(w, 150);
  G.cheats.spawn(w, 'glitch', 40);
  const coins = () => {
    let n = 0;
    for (let i = 0; i < w.pickups.count; i++) if (w.pickups.items[i].alive && w.pickups.items[i].kind === 'credit') n++;
    return n;
  };
  const had = coins();
  G.cheats.killAll(w);
  const mini = G.cheats.spawnBoss(w, 'mini');
  killEnemy(w, mini, false);
  assert.equal(coins(), had, 'no coin and no cache at the cap');
  let chests = 0;
  for (let i = 0; i < w.pickups.count; i++) if (w.pickups.items[i].alive && w.pickups.items[i].kind === 'chest') chests++;
  assert.equal(chests, 1, 'the mini-boss\'s chest');
  // the same kills in an abyss run below the cap drop coins
  const v = abyssWorld();
  G.cheats.skipTime(v, 150);
  G.cheats.spawn(v, 'glitch', 40);
  G.cheats.killAll(v);
  let vc = 0;
  for (let i = 0; i < v.pickups.count; i++) if (v.pickups.items[i].alive && v.pickups.items[i].kind === 'credit') vc++;
  assert.ok(vc > 0, 'below the cap the kills drop coins');
  const s = G.getRunSummary(w);
  assert.deepEqual([s.credits, s.abyssCap], [cap, true]);
  assert.ok(s.creditsKept <= cap);
  assert.equal(s.abyssDev, true, 'the debug panel made it a test run (security review N-S1)');
});

test('abyss bankCredits: only a real amount banks – NaN, ±Infinity, a non-number, 0 or less bank nothing and fire no abyssCap (security review L-S1)', () => {
  for (const start of [0, A.creditCap - 10]) {
    for (const n of [NaN, -1, 0, -0, Infinity, -Infinity, '25', undefined, null]) {
      const w = abyssWorld();
      if (start > 0) bankCredits(w, start);
      w.events.clear();
      const what = `${String(n)} at ${start}`;
      assert.equal(bankCredits(w, n), 0, what);
      assert.deepEqual([w.credits, w.abyss.capHit], [start, false], what);
      assert.equal(drain(w).some((e) => e.type === 'abyssCap'), false, what + ': no abyssCap');
    }
  }
  // control: a real amount still banks up to the cap and says so once
  const w = abyssWorld();
  assert.equal(bankCredits(w, A.creditCap - 10), A.creditCap - 10);
  assert.equal(bankCredits(w, 25), 10, 'the last 10');
  assert.deepEqual([w.credits, w.abyss.capHit], [A.creditCap, true]);
  assert.deepEqual(drain(w).filter((e) => e.type === 'abyssCap').map((e) => e.a), [A.creditCap]);
  // a normal run banks as before (its line is untouched: tests/run-golden.test.mjs replays it)
  const z = G.createWorld({ seed: 'abyss-test', zoneIndex: 3 });
  assert.equal(bankCredits(z, 25), 25);
  assert.equal(z.credits, 25);
});

test('abyss credit cap: the coins and caches still on the field go with the cap – chests, crystals and kits stay, nothing is drawn (security review L-S2)', () => {
  const STREAMS = ['rng', 'rngSpawn', 'rngCards', 'rngLoot', 'rngAI', 'rngEvents', 'rngBoss', 'rngStorm', 'rngAbyss'];
  const streams = (w) => STREAMS.map((k) => (w[k] ? { ...w[k] } : null));
  const live = (w, kind) => {
    const out = [];
    for (let i = 0; i < w.pickups.count; i++) if (w.pickups.items[i].alive && w.pickups.items[i].kind === kind) out.push(w.pickups.items[i].id);
    return out;
  };
  /** Far from the ship (never collected in these steps): two coins, an unseen one (value 0), a cache, a chest, a crystal, a kit. */
  const field = (w) => {
    const p = w.player;
    const at = (k) => [p.x + 700 + 40 * k, p.y + 700];
    return {
      coins: [5, 0, 12].map((v, k) => spawnPickup(w, 'credit', ...at(k), v).id),
      cache: spawnBossLoot(w, 'credit', ...at(3), 30).id,
      stay: [spawnBossLoot(w, 'chest', ...at(4), 20), spawnPickup(w, 'xp', ...at(5), 3), spawnPickup(w, 'heal', ...at(6), 0)].map((pk) => pk.id),
    };
  };
  // the cap reached outside a step (the debug panel's path): they go at once, and no stream moves
  const w = abyssWorld();
  bankCredits(w, A.creditCap - 10);
  const f = field(w);
  assert.deepEqual(live(w, 'credit'), [...f.coins, f.cache], 'below the cap they lie there');
  const before = streams(w);
  assert.equal(bankCredits(w, 25), 10);
  assert.equal(w.abyss.capHit, true);
  assert.deepEqual(live(w, 'credit'), [], 'the coins and the cache went with the cap');
  assert.deepEqual([...live(w, 'chest'), ...live(w, 'xp'), ...live(w, 'heal')], f.stay, 'the chest, the crystal and the kit stay');
  assert.deepEqual(streams(w), before, 'no draw');
  play(w, 2);
  assert.deepEqual(live(w, 'credit'), [], 'swept, and no new coin at the cap');
  assert.ok(f.stay.every((id) => live(w, 'chest').includes(id) || live(w, 'xp').includes(id) || live(w, 'heal').includes(id)), 'still there after the sweep');
  // the cap reached by a coin collected in a step (the honest path): the others go in that step
  const v = abyssWorld();
  bankCredits(v, A.creditCap - 10);
  const g = field(v);
  spawnPickup(v, 'credit', v.player.x, v.player.y, 25);
  const events = play(v, 3);
  assert.deepEqual(events.filter((e) => e.type === 'credit').map((e) => e.v), [10], 'the coin at the ship banked the last 10');
  assert.deepEqual(events.filter((e) => e.type === 'abyssCap').map((e) => e.a), [A.creditCap]);
  assert.deepEqual(live(v, 'credit'), [], 'no coin left for the bot to chase or to pay 0');
  assert.equal(live(v, 'chest').includes(g.stay[0]), true, 'the chest stays: its card offer still opens');
  // a normal run has no cap: its coins stay whatever it banks
  const z = G.createWorld({ seed: 'abyss-test', zoneIndex: 3 });
  const h = field(z);
  bankCredits(z, 100000);
  assert.deepEqual(live(z, 'credit'), [...h.coins, h.cache]);
});

test('abyss credit card: it shows what it can still bank, and none is dealt at the cap (a normal run keeps its filler)', () => {
  const fill = (w) => {
    G.cheats.maxWeapons(w, true);
    for (const id in CONFIG.passives) setPassiveLevel(w, id, CONFIG.passives[id].maxLevel);
    return rollChoices(w).map((c) => [c.kind, c.value]);
  };
  // the filler of a run without meta: creditsCard × zone 4's credits × cache × pay (the abyss: × CONFIG.abyss.pay)
  const cardOf = (x) => Math.round(CONFIG.run.creditsCard * x.mods.credits * (x.mods.cache ?? 1) * (x.mods.pay ?? 1));
  const w = abyssWorld();
  const full = cardOf(w);
  assert.ok(full < cardOf(G.createWorld({ zoneIndex: 3 })), 'the abyss pays its card × pay');
  assert.deepEqual(fill(w), [['heal', undefined], ['credits', full]], 'no options left: heal and the credit filler');
  G.cheats.addCredits(w, A.creditCap - 3);
  assert.deepEqual(rollChoices(w).map((c) => [c.kind, c.value]), [['heal', undefined], ['credits', 3]], 'the card shows the 3 left');
  G.cheats.addCredits(w, 3);
  assert.deepEqual(rollChoices(w).map((c) => c.kind), ['heal'], 'at the cap no credit card');
  const z = G.createWorld({ seed: 'abyss-test', zoneIndex: 3 });
  G.cheats.addCredits(z, 5000);
  assert.deepEqual(fill(z), [['heal', undefined], ['credits', cardOf(z)]], 'a normal run: no cap');
  assert.equal(z.credits, 5000);
});

test('abyss storm: ION-STURM\'s storm at full strength from depth 16 – not before', () => {
  const w = abyssWorld();
  toDepth(w, 15);
  assert.equal(w.abyss.stormOn, false);
  let events = play(w, 20 * 60);
  assert.equal(w.storm.volleys, 0, 'depth 15: no storm');
  assert.equal(events.some((e) => e.type === 'stormWarn'), false);
  toDepth(w, 16);
  assert.equal(w.abyss.stormOn, true);
  events = play(w, 20 * 60);
  assert.ok(w.storm.volleys >= 3, 'depth 16: the storm rages (' + w.storm.volleys + ' volleys)');
  assert.ok(events.some((e) => e.type === 'stormWarn'));
  // full strength: the volley interval of the end of the ramp
  const cfg = CONFIG.zones[3].storm;
  assert.ok(w.storm.next - w.time <= cfg.every[1] / (w.bossState.zoneAlive ? cfg.bossRelief : 1) + 1e-9);
});

test('abyss gate slot: with four mini-bosses alive the depth boss waits – it comes when one of them dies', () => {
  const w = abyssWorld();
  toDepth(w, 5);
  while (w.bossState.slots.some((s) => s.e === null)) assert.ok(G.cheats.spawnBoss(w, 'mini'), 'a mini-boss');
  assert.equal(bosses(w).length, 4);
  G.cheats.abyssDepth(w);
  assert.equal(w.abyss.gate, 1, 'the gate is open');
  let events = play(w, 120);
  assert.equal(bosses(w).some((b) => b.slot.kind === 2), false, 'no slot: the boss waits');
  assert.equal(events.some((e) => e.type === 'abyssGate'), false);
  assert.equal(w.abyss.clock, A.every * 5, 'the clock stands meanwhile');
  killEnemy(w, bosses(w)[0].e, false);
  events = play(w, 1);
  assert.ok(bosses(w).some((b) => b.slot.kind === 2 && b.e.type === 'boss1'), 'the boss came');
  assert.deepEqual(events.filter((e) => e.type === 'abyssGate').map((e) => e.a), [1]);
});

test('abyss gate: one depth boss per gate – while it lives none comes again, with slots free; after its kill none is left in the next depth (QA A1 G21)', () => {
  const w = abyssWorld({ seed: 'one-warden' });
  toDepth(w, A.block);
  assert.notEqual(G.cheats.abyssDepth(w), false, 'into the gate');
  const wardens = () => bosses(w).filter((b) => b.slot.kind === 2);
  const free = () => w.bossState.slots.filter((x) => x.e === null).length;
  assert.equal(w.abyss.gate, 1);
  assert.equal(drain(w).filter((e) => e.type === 'abyssGate').length, 1, 'its gate opened once');
  assert.equal(wardens().length, 1);
  const warden = wardens()[0].e;
  // five seconds of the open gate: slots stay free – only the guard holds a second depth boss back
  const during = play(w, 300, {
    each: (x) => {
      assert.equal(x.abyss.gate, 1, 'the gate stays open');
      assert.ok(free() > 0, 'a slot is free');
      const live = wardens();
      assert.equal(live.length, 1, 'one depth boss lives');
      assert.ok(live[0].e === warden, 'the same one'); // assert.ok: a failing equal would print the whole entity
    },
  });
  assert.equal(during.filter((e) => e.type === 'abyssGate').length, 0, 'no second abyssGate');
  assert.equal(during.filter((e) => e.type === 'spawnBoss' && e.a === 2).length, 0, 'no second spawn of kind 2');
  // its kill: depth 6 – and no depth boss is left in it, none comes
  killEnemy(w, warden, false);
  w.enemies.sweep();
  assert.deepEqual([w.abyss.depth, w.abyss.gate, w.abyss.bosses], [6, 0, 1]);
  assert.equal(wardens().length, 0, 'no depth boss left');
  const after = play(w, 300, { each: (x) => assert.equal(bosses(x).filter((b) => b.slot.kind === 2).length, 0, 'no depth boss in depth 6') });
  assert.equal(after.filter((e) => e.type === 'abyssGate' || (e.type === 'spawnBoss' && e.a === 2)).length, 0, 'none came');
  assert.equal(w.abyss.depth, 6, 'still depth 6');
});

test('abyss determinism and snapshots: same seed and inputs, same world; a snapshot in a gate and one mid-depth continue bit-exactly', () => {
  const inputs = (i) => ({ mx: Math.cos(i / 40), my: Math.sin(i / 55), ab: i % 900 === 450 ? 1 : 0 });
  const run = () => {
    const w = abyssWorld({ seed: 'det' });
    for (let i = 0; i < 7500; i++) {
      if (w.state === 'levelup') G.applyChoice(w, 0);
      G.stepWorld(w, DT, inputs(i));
      w.events.clear();
    }
    return w;
  };
  const a = run();
  const b = run();
  assert.ok(a.abyss.depth === 2 && a.time > 29, 'mid-depth 2: ' + a.abyss.depth);
  assert.equal(fingerprint(a), fingerprint(b), 'the same run');
  // a natural mid-depth snapshot (no debug jump); right after the restore even the digest is the same (no id drawn)
  const mid = G.restoreWorld(JSON.parse(JSON.stringify(G.snapshotWorld(a))));
  assert.ok(mid, 'a mid-depth abyss world restores');
  assert.equal(G.worldDigest(mid), G.worldDigest(a));
  assert.equal(mid.abyss.dev, false);
  // in a gate: the boss alive, the clock standing
  const w = abyssWorld({ seed: 'gate' });
  toDepth(w, 5);
  G.cheats.abyssDepth(w);
  play(w, 60);
  assert.equal(w.abyss.gate, 1);
  const data = JSON.parse(JSON.stringify(G.snapshotWorld(w)));
  const r = G.restoreWorld(data);
  assert.ok(r, 'a gate restores');
  assert.equal(G.worldDigest(r), G.worldDigest(w));
  for (let i = 0; i < 600; i++) {
    for (const x of [w, r]) {
      if (x.state === 'levelup') G.applyChoice(x, 0);
      G.stepWorld(x, DT, inputs(i));
      x.events.clear();
    }
  }
  assert.equal(w.abyss.gate, 1, 'still in the gate');
  assert.equal(fingerprint(r), fingerprint(w), 'the same world after 600 more steps');
});

/** The snapshot data with `edit(world entry, objs, abyss entry)` applied. */
function forged(data, edit) {
  const d = JSON.parse(JSON.stringify(data));
  const W = d.objs[d.root[0]];
  const ab = W.abyss ? d.objs[W.abyss[0]] : null;
  edit(W, d.objs, ab);
  return d;
}

test('abyss snapshots: a forged or inconsistent abyss block restores to null – and a normal snapshot never becomes an abyss run', () => {
  const w = abyssWorld({ seed: 'forge' });
  toDepth(w, 5);
  G.cheats.abyssDepth(w);
  play(w, 30);
  const data = JSON.parse(JSON.stringify(G.snapshotWorld(w)));
  assert.ok(G.restoreWorld(data), 'the honest one restores');
  const W0 = data.objs[data.root[0]];
  assert.ok(W0.credits < A.creditCap && data.objs[W0.abyss[0]].capHit === false, 'the honest one: below the cap, capHit false');
  const slotOf = (objs, W, kind) => {
    const st = objs[W.bossState[0]];
    const slots = objs[st.slots[0]];
    for (let i = 1; i < slots.length; i++) {
      const s = objs[slots[i][0]];
      if (s.kind === kind && s.e !== null) return s;
    }
    return null;
  };
  const cases = {
    'depth + 1': (W, o, ab) => { ab.depth = 6; },
    'bosses + 1': (W, o, ab) => { ab.bosses = 1; },
    'gate 2': (W, o, ab) => { ab.gate = 2; },
    'gate closed with the clock at the end': (W, o, ab) => { ab.gate = 0; },
    'clock off the end of the block': (W, o, ab) => { ab.clock = 590; },
    'clock ahead of the run': (W, o, ab) => { W.time = 500; },
    'minis': (W, o, ab) => { ab.minis = 0; },
    'cap raised': (W, o, ab) => { ab.cap = 6000; },
    'credits over the cap (capHit false)': (W, o, ab) => { W.credits = A.creditCap + 1; ab.capHit = false; },
    'credits over the cap with capHit (QA A1 S6)': (W, o, ab) => { W.credits = A.creditCap + 1; ab.capHit = true; },
    'credits a fraction over the cap with capHit (QA A1 S6)': (W, o, ab) => { W.credits = A.creditCap + 0.25; ab.capHit = true; },
    'credits far over the cap with capHit (QA A1 S6)': (W, o, ab) => { W.credits = A.creditCap * 100; ab.capHit = true; },
    'capHit without the cap': (W, o, ab) => { ab.capHit = true; },
    'storm on too early': (W, o, ab) => { ab.stormOn = true; },
    'dev not a boolean': (W, o, ab) => { ab.dev = 0; },
    'an extra key': (W, o, ab) => { ab.bonus = 1; },
    'factor eased': (W, o, ab) => { o[ab.f[0]].hp = 0.5; },
    'mods eased': (W, o) => { o[W.mods[0]].hp *= 0.5; },
    'pay of zone 4': (W, o) => { o[W.mods[0]].pay = 1; },
    'mods with an extra key': (W, o) => { o[W.mods[0]].extra = 1; },
    'heat': (W) => { W.heat = 3; },
    'daily': (W) => { W.daily = true; },
    'zone index': (W) => { W.zoneIndex = 2; },
    'another zone': (W, o) => { o.push(['C', 'zones', 3]); W.zone = [o.length - 1]; },
    'a planned portal': (W) => { W.nextPortalAt = 900; },
    'a mini schedule': (W) => { W.nextMiniBossAt = 720; },
    'no abyss stream': (W) => { W.rngAbyss = null; },
    'the depth boss slowed': (W, o) => { slotOf(o, W, 2).rateMul = 0.5; },
    'the depth boss of another block': (W, o) => { slotOf(o, W, 2).hpScale = 3; },
    'a mini-boss above its depth': (W, o) => { slotOf(o, W, 1).hpScale = G.abyssFactors(9).hp; },
    'a mini-boss slowed': (W, o) => { slotOf(o, W, 1).rateMul = 0.5; },
    'a relic': (W, o) => { o.push({ id: 'glass' }); W.rules = [o.length - 1]; },
  };
  // controls: the forging itself breaks nothing – a fresh reference to the same zone, the gate boss at its own scale
  assert.ok(G.restoreWorld(forged(data, () => {})), 'control: untouched');
  assert.ok(G.restoreWorld(forged(data, (W, o) => { o.push(['C', 'abyss', 'zone']); W.zone = [o.length - 1]; })), 'control: the same zone');
  assert.ok(G.restoreWorld(forged(data, (W, o) => { const s = slotOf(o, W, 2); s.hpScale = 1; s.rateMul = 1; })), 'control: block 1 scale');
  assert.ok(G.restoreWorld(forged(data, (W, o, ab) => { W.credits = A.creditCap; ab.capHit = true; })), 'control: credits at the cap with capHit');
  // the mini-boss of depth 5 at factor 1 (depths 1–4 bring none); one that came at an earlier depth or by debug: 1 too
  assert.equal(G.abyssFactors(5).hp, A.curve.hp);
  assert.ok(G.restoreWorld(forged(data, (W, o) => { slotOf(o, W, 1).hpScale = 1; })), 'control: an earlier depth\'s scale');
  // identity, not assert.equal: a failing equal printed the whole restored world (about a minute, W's note)
  for (const [name, edit] of Object.entries(cases)) assert.ok(G.restoreWorld(forged(data, edit)) === null, name);
  // a normal run's snapshot with an abyss block, its stream, the abyss zone or a scaled boss slot: null too
  const n = G.createWorld({ seed: 'forge', zoneIndex: 3 });
  n.debug.god = true;
  play(n, 60);
  G.cheats.spawnBoss(n, 'zone');
  const nd = JSON.parse(JSON.stringify(G.snapshotWorld(n)));
  assert.ok(G.restoreWorld(nd), 'the normal one restores');
  const nw = nd.objs[nd.root[0]];
  assert.equal(nw.abyss, null);
  assert.ok(G.restoreWorld(forged(nd, (W, o) => { slotOf(o, W, 2).rateMul = 1; })), 'control: scale 1');
  assert.ok(G.restoreWorld(forged(nd, (W, o) => { o.push(JSON.parse(JSON.stringify(G.createWorld({ abyss: true }).abyss))); W.abyss = [o.length - 1]; })) === null, 'an abyss block in a normal world');
  assert.ok(G.restoreWorld(forged(nd, (W, o) => { o.push(['X', 'RNG', 1, 2, 3, 4]); W.rngAbyss = [o.length - 1]; })) === null, 'an abyss stream');
  assert.ok(G.restoreWorld(forged(nd, (W, o) => { o.push(['C', 'abyss', 'zone']); W.zone = [o.length - 1]; })) === null, 'the abyss zone');
  assert.ok(G.restoreWorld(forged(nd, (W, o) => { slotOf(o, W, 2).rateMul = 0.5; })) === null, 'a scaled boss slot');
});

test('abyss snapshots: a run saved before the abyss fields existed restores as a normal run, its boss slots at scale 1', () => {
  const n = G.createWorld({ seed: 'old', zoneIndex: 3 });
  n.debug.god = true;
  play(n, 120);
  G.cheats.spawnBoss(n, 'zone');
  const data = JSON.parse(JSON.stringify(G.snapshotWorld(n)));
  const old = forged(data, (W, o) => {
    delete W.abyss;
    delete W.rngAbyss;
    const st = o[W.bossState[0]];
    const slots = o[st.slots[0]];
    for (let i = 1; i < slots.length; i++) {
      delete o[slots[i][0]].hpScale;
      delete o[slots[i][0]].rateMul;
    }
  });
  const r = G.restoreWorld(old);
  assert.ok(r, 'restores');
  assert.deepEqual([r.abyss, r.rngAbyss], [null, null]);
  for (const s of r.bossState.slots) assert.deepEqual([s.hpScale, s.rateMul], [1, 1]);
  const full = G.restoreWorld(data);
  for (let i = 0; i < 300; i++) {
    for (const x of [full, r]) {
      if (x.state === 'levelup') G.applyChoice(x, 0);
      G.stepWorld(x, DT, IDLE);
      x.events.clear();
    }
  }
  assert.equal(fingerprint(r), fingerprint(full), 'plays on as the full snapshot does');
});

test('abyss debug jump: cheats.abyssDepth marks a test run (summary.abyssDev); false outside the abyss, in a gate and when not playing', () => {
  const w = abyssWorld();
  assert.equal('abyssDev' in G.getRunSummary(w), false, 'an honest run has no abyssDev');
  assert.equal(G.cheats.abyssDepth(w), 2);
  assert.equal(w.abyss.dev, true);
  assert.equal(G.getRunSummary(w).abyssDev, true);
  close(w.time, A.every, 'the time moved along');
  assert.ok(w.abyss.clock <= w.time);
  assert.equal(G.cheats.abyssDepth(w, 3), 5);
  assert.equal(G.cheats.abyssDepth(w, 10), 5, 'it stops at the gate');
  assert.equal(w.abyss.gate, 1);
  assert.equal(G.cheats.abyssDepth(w), false, 'a gate needs its boss killed');
  const n = G.createWorld({ zoneIndex: 3 });
  assert.equal(G.cheats.abyssDepth(n), false, 'no abyss run');
  assert.equal(n.time, 0);
  const x = abyssWorld();
  x.state = 'levelup';
  assert.equal(G.cheats.abyssDepth(x), false, 'only while playing');
  assert.equal(x.abyss.dev, false, 'a refused jump changes nothing');
});

test('abyss debug cheats: every cheat makes an abyss run a test run (summary.abyssDev) – a normal run gets no abyss block (security review N-S1)', () => {
  const calls = {
    toggleGod: (w) => G.cheats.toggleGod(w),
    levelUp: (w) => G.cheats.levelUp(w, 1),
    addCredits: (w) => G.cheats.addCredits(w, 10),
    skipTime: (w) => G.cheats.skipTime(w, 30),
    killAll: (w) => G.cheats.killAll(w),
    spawn: (w) => G.cheats.spawn(w, 'glitch', 2),
    maxWeapons: (w) => G.cheats.maxWeapons(w),
    evolveAll: (w) => G.cheats.evolveAll(w),
    heal: (w) => G.cheats.heal(w),
    openPortal: (w) => G.cheats.openPortal(w),
    spawnBoss: (w) => G.cheats.spawnBoss(w, 'mini'),
    giveChest: (w) => G.cheats.giveChest(w),
    abyssDepth: (w) => G.cheats.abyssDepth(w),
  };
  // main.js binds every export of cheats.js for the debug panel and __vr: each one is in the table
  assert.deepEqual(Object.keys(G.cheats).filter((k) => typeof G.cheats[k] === 'function').sort(), Object.keys(calls).sort());
  for (const [name, call] of Object.entries(calls)) {
    const w = abyssWorld();
    assert.equal('abyssDev' in G.getRunSummary(w), false, name + ': honest before');
    call(w);
    assert.equal(w.abyss.dev, true, name);
    assert.equal(G.getRunSummary(w).abyssDev, true, name + ': summary.abyssDev – never online');
    const n = G.createWorld({ seed: 'abyss-test', zoneIndex: 3 });
    call(n);
    assert.equal(n.abyss, null, name + ': a normal run gets no abyss block');
    assert.equal(Object.keys(G.getRunSummary(n)).some((k) => k.startsWith('abyss')), false, name + ': nor an abyss key');
  }
});

test('abyss bot: abyssExit k leaves at the golden portal once k depth bosses fell (0: never); without it extractFinal decides', () => {
  const w = abyssWorld();
  toDepth(w, 5);
  G.cheats.abyssDepth(w);
  toDepth(w, 6); // the boss killed: the golden portal is open
  assert.ok(w.portal && w.portal.final);
  w.state = 'portal';
  const decide = (bot) => {
    w.bot = bot;
    return G.botPortal(w);
  };
  assert.equal(decide({ abyssExit: 1 }), true);
  assert.equal(decide({ abyssExit: 2 }), false, 'not before the 2nd');
  assert.equal(decide({ abyssExit: 0 }), false, 'never');
  assert.equal(decide({ abyssExit: 0, extractFinal: true }), false, 'abyssExit wins');
  assert.equal(decide({}), true, 'default: the first golden portal');
  assert.equal(decide({ extractFinal: false }), false);
  assert.equal(decide({ extractAt: 1, extractFinal: false }), false, 'extractAt counts for nothing in the abyss');
  w.portal.final = false;
  assert.equal(decide({ abyssExit: 1 }), false, 'only a golden portal');
});

test('normal runs: the summary keeps the key set of 2.1.4 – no abyss key; boss slots stay at scale 1', () => {
  const keys = Object.keys(GOLDEN.runs[0].summary).sort();
  for (const zoneIndex of [0, 3]) {
    const w = G.createWorld({ seed: 'keys', zoneIndex });
    play(w, 600);
    const s = G.getRunSummary(w);
    assert.deepEqual(Object.keys(s).sort(), keys, 'zone ' + (zoneIndex + 1));
    assert.equal(Object.keys(s).some((k) => k.startsWith('abyss')), false);
  }
  const z = G.createWorld({ seed: 'keys', zoneIndex: 3 });
  G.cheats.spawnBoss(z, 'mini');
  G.cheats.spawnBoss(z, 'zone');
  for (const s of z.bossState.slots) assert.deepEqual([s.hpScale, s.rateMul], [1, 1]);
});
