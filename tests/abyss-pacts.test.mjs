// 2.3 D (PLAN-2.3.md D, the build brief §3): the pacts of DER ABGRUND in the simulation – the offer after a warden
// (game/pacts.js dealPacts, drawn from world.rngAbyss), the state 'pact' and choosePact, every pact's rule where it acts
// (stats.js, hazards.js, bosses.js, extraction.js, player.js, combat.js – read through abyss.js's pact helpers), the
// wage with pacts, never outside the abyss, the summary, the bot (bot.js botPact), the cheats (cheats.js) and the facade
// (index.js). The tuned abyss numbers (curve, late, boss, rage, the loads' values) are read from CONFIG; pinned is only
// what the plan fixes: the pact ids and their order, each pact's rules, the wage 25 / 100 / 0.2 and the clock 120 s /
// 100 s from depth 11. The snapshot rules: tests/abyss-snapshot-2.3.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CONFIG } from '../src/config.js';
import * as G from '../src/game/index.js';
import { RNG } from '../src/core/rng.js';
import { killEnemy } from '../src/game/combat.js';
import { spawnEnemy } from '../src/game/enemies.js';
import { spawnPickup, updatePickups } from '../src/game/pickups.js';
import { gainXp, updatePlayer } from '../src/game/player.js';
import { recomputeStats } from '../src/game/stats.js';
import { setPassiveLevel } from '../src/game/upgrades.js';
import { HZ_STRIKE, updateHazards } from '../src/game/hazards.js';
import { dealPacts } from '../src/game/pacts.js';
import { abyssHealMul, abyssKillHeal, abyssRageAfter, depthStart, pactHas, pactLeast, pactMul, pactSum } from '../src/game/abyss.js';
import { botAct } from './snapshot-drive.mjs';

const A = CONFIG.abyss;
const P = A.pacts;
const DT = 1 / 60;
const IDLE = { mx: 0, my: 0, ab: 0 };
const STREAMS = ['rng', 'rngSpawn', 'rngCards', 'rngLoot', 'rngAI', 'rngEvents', 'rngBoss', 'rngStorm', 'rngAbyss'];
const FX = JSON.parse(readFileSync(new URL('./fixtures/snapshots-2.2.0.json', import.meta.url), 'utf8'));
// what a full offer holds: CONFIG.abyss.pacts.offer pacts (never more than there are)
const OFFER = Math.min(P.offer, P.order.length);

const close = (a, b, msg, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps * Math.max(1, Math.abs(b)), `${msg}: ${a} ≠ ${b}`);
const streamOf = (r) => (r ? [r.a, r.b, r.c, r.d] : null);
const streams = (w) => Object.fromEntries(STREAMS.map((k) => [k, streamOf(w[k])]));
const cloneRng = (r) => Object.assign(Object.create(RNG.prototype), { a: r.a, b: r.b, c: r.c, d: r.d });

/** An abyss world that cannot die (god mode, set directly: no cheat ran – the run is an honest one until one does). */
function abyssWorld(opts = {}) {
  const w = G.createWorld({ seed: 'pact-test', characterId: 'vex', abyss: true, ...opts });
  w.debug.god = true;
  return w;
}

/** The events queued as plain rows, and the queue cleared. */
function drain(w) {
  const out = [];
  for (let i = 0; i < w.events.count; i++) {
    const e = w.events.items[i];
    out.push({ type: e.type, v: e.v, a: e.a, b: e.b, ref: e.ref });
  }
  w.events.clear();
  return out;
}

/**
 * `frames` steps (level-ups take the first card, a portal is declined; an open pact offer stops the run – the test
 * answers it); input: a row or (i) → row; `each(w, i)` after every step; `until(w)` stops early. → the events.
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
    if (w.state !== 'playing') break;
    G.stepWorld(w, DT, typeof input === 'function' ? input(i) : input);
    if (each) each(w, i);
    for (const e of drain(w)) events.push({ ...e, t: w.time });
    i++;
    if (until && until(w)) break;
  }
  return events;
}

/** The live bosses: [{ e, slot }] (kind 1 mini-boss, 2 warden). */
function bosses(w) {
  return w.bossState.slots.filter((s) => s.e !== null && s.e.alive && s.e.id === s.id).map((s) => ({ e: s.e, slot: s }));
}
const warden = (w) => bosses(w).find((b) => b.slot.kind === 2) ?? null;
const hazards = (w, kind) => w.hazards.items.filter((h, i) => i < w.hazards.count && h.alive && h.kind === kind);

/**
 * The gate's warden dies now, outside a step; its offer opens at once (checkPact, as the end of its step would) and
 * stays open: state 'pact'. → the offer (null: no pact was left, the run plays on).
 */
function open(w) {
  const b = warden(w);
  assert.ok(b, 'a warden to kill');
  killEnemy(w, b.e, false);
  w.enemies.sweep();
  assert.equal(G.checkPact(w), w.abyss.offer !== null);
  return w.abyss.offer === null ? null : w.abyss.offer.slice();
}

/** open(w), answered by pick(offer) → id | null (default: no pact). → the offer. */
function fell(w, pick = () => null) {
  const offer = open(w);
  if (offer !== null) assert.equal(G.choosePact(w, pick(offer)), true);
  return offer;
}

/** One debug jump on, the mini-bosses cleared first (four alive would hold a warden back). */
function jump(w) {
  for (const b of bosses(w)) killEnemy(w, b.e, false);
  w.enemies.sweep();
  assert.notEqual(G.cheats.abyssDepth(w), false);
}

/**
 * The run at the gate of block `block`, its warden alive – by the debug jump (a test run from the first jump on); the
 * wardens on the way are killed, their offers answered by pick (default: no pact).
 */
function toGate(w, block = 1, pick = () => null) {
  let guard = 0;
  while (w.abyss.gate !== block) {
    assert.ok(++guard < 400, 'toGate loop');
    if (w.abyss.gate > 0) fell(w, pick);
    else jump(w);
  }
  assert.ok(warden(w), 'the gate has its warden');
  w.events.clear();
}

/** The run at the start of depth `d`, like toGate. */
function toDepth(w, d, pick = () => null) {
  let guard = 0;
  while (w.abyss.depth < d || w.abyss.gate > 0) {
    assert.ok(++guard < 400, 'toDepth loop');
    if (w.abyss.gate > 0) fell(w, pick);
    else jump(w);
  }
  w.events.clear();
}

/** Pact(s) `ids` taken now, whatever the abyss would offer: a test-side offer of exactly that pact. */
function take(w, ...ids) {
  for (const id of ids) {
    assert.equal(w.state, 'playing');
    w.abyss.offer = [id];
    w.state = 'pact';
    assert.equal(G.choosePact(w, id), true, id);
  }
  w.events.clear();
}

// --- the pool ---------------------------------------------------------------------------------------------------------

test('pacts config: six pacts in their order with the rules of the plan; the first four are the relics of the same id; solo is none', () => {
  // ids are stored (summary.abyssPacts): never changed, reused or reordered
  assert.deepEqual(P.order, ['glass', 'silence', 'stormfront', 'rush', 'bloodlust', 'gravity']);
  assert.ok(Number.isInteger(P.offer) && P.offer >= 1 && P.offer <= P.order.length, 'offer: a whole number of pacts');
  assert.deepEqual(P.glass.rules, { maxHp: 0.5, damage: 1.3 });
  assert.deepEqual(P.silence.rules, { noAbilities: true, cooldown: 0.8 });
  assert.deepEqual(P.stormfront.rules, { storm: true, strikes: 1.5 });
  assert.deepEqual(P.rush.rules, { rageAfter: 20, finalLife: 10 });
  assert.deepEqual(P.gravity.rules, { moveSpeed: 0.85, damage: 1.2 });
  // Blutdurst: no heal, and a kill heals a small share (a starting value: read where it is used)
  assert.deepEqual(Object.keys(P.bloodlust.rules).sort(), ['killHeal', 'noHeal']);
  assert.equal(P.bloodlust.rules.noHeal, true);
  assert.ok(P.bloodlust.rules.killHeal > 0 && P.bloodlust.rules.killHeal <= 0.05, 'a little: ' + P.bloodlust.rules.killHeal);
  // every rule key is one the simulation reads (a misspelt key would be a pact without its rule)
  const KNOWN = ['maxHp', 'damage', 'moveSpeed', 'cooldown', 'noAbilities', 'storm', 'strikes', 'rageAfter', 'finalLife', 'noHeal', 'killHeal'];
  for (const id of P.order) {
    const p = P[id];
    assert.ok(p && typeof p === 'object', id);
    for (const k of Object.keys(p.rules)) assert.ok(KNOWN.includes(k), `${id}.rules.${k}`);
    for (const k of ['name', 'bad']) assert.ok(typeof p[k] === 'string' && p[k].length > 0, `${id}.${k}`);
    assert.equal(typeof p.good, 'string', `${id}.good`);
    assert.ok(typeof p.icon === 'string' && p.icon.length > 0 && /^#[0-9a-f]{6}$/i.test(p.color), `${id}: icon and colour`);
  }
  // nothing else in the block is a pact, and Eine Waffe never is (lead's decision: it stays a relic)
  assert.deepEqual(Object.keys(P).filter((k) => k !== 'offer' && k !== 'order').sort(), P.order.slice().sort());
  assert.equal('solo' in P, false);
  for (const id of ['glass', 'silence', 'stormfront', 'rush']) {
    const r = CONFIG.relics[id];
    assert.deepEqual([P[id].name, P[id].icon, P[id].color], [r.name, r.icon, r.color], `${id}: the relic's name, icon and colour`);
  }
  // the wage of the plan (the user's decision: 25 a depth, 100 a warden, +20 % a pact)
  assert.deepEqual(A.wage, { depth: 25, warden: 100, pact: 0.2 });
});

// --- the offer --------------------------------------------------------------------------------------------------------

test('dealPacts: a warden’s death offers CONFIG.abyss.pacts.offer different pacts not taken – drawn from world.rngAbyss only; the same seed, the same offers', () => {
  const run = (seed) => {
    const w = abyssWorld({ seed });
    toGate(w, 1);
    const before = streams(w);
    const mark = cloneRng(w.rngAbyss);
    const b = warden(w);
    killEnemy(w, b.e, false);
    const events = drain(w);
    return { w, before, mark, events, offer: w.abyss.offer };
  };
  const a = run('offer-seed');
  const { w } = a;
  assert.ok(Array.isArray(a.offer), 'an offer');
  assert.equal(a.offer.length, OFFER);
  assert.equal(new Set(a.offer).size, a.offer.length, 'different pacts');
  for (const id of a.offer) assert.ok(P.order.includes(id), id);
  assert.deepEqual(a.events.filter((e) => e.type === 'abyssPact').map((e) => e.a), [OFFER], 'event abyssPact: a = the pacts offered');
  // the warden's wage, the next depth and its golden portal come before the offer
  const order = ['abyssWage', 'abyssDepth', 'portalOpen', 'abyssPact'].map((t) => a.events.findIndex((e) => e.type === t));
  assert.ok(order.every((i, k) => i >= 0 && (k === 0 || i > order[k - 1])), 'wage, depth, portal, then the offer: ' + order);
  assert.equal(w.state, 'playing', 'outside a step the state waits for checkPact');
  // only the abyss stream moved: exactly `offer` draws (the kill itself draws from none of the others here … but
  // the boss's loot does: compare the offer's own draws on a world where nothing else happens)
  const x = abyssWorld({ seed: 'offer-seed' });
  const s0 = streams(x);
  const m0 = cloneRng(x.rngAbyss);
  const dealt = dealPacts(x);
  for (let i = 0; i < P.offer; i++) m0.next();
  const s1 = streams(x);
  assert.deepEqual(s1.rngAbyss, streamOf(m0), `exactly ${P.offer} draws from the abyss stream`);
  for (const k of STREAMS) if (k !== 'rngAbyss') assert.deepEqual(s1[k], s0[k], `${k} untouched`);
  assert.equal(dealt, x.abyss.offer);
  // the same seed, the same offer – through the same warden
  const b = run('offer-seed');
  assert.deepEqual(b.offer, a.offer);
  assert.deepEqual(streamOf(b.w.rngAbyss), streamOf(w.rngAbyss));
  // … and other seeds deal other offers: every pact comes up, in both places
  const seen = new Set();
  const firsts = new Set();
  for (let i = 0; i < 60; i++) {
    const y = abyssWorld({ seed: 'offer-' + i });
    const o = dealPacts(y);
    assert.equal(o.length, OFFER);
    assert.equal(new Set(o).size, o.length);
    firsts.add(o[0]);
    for (const id of o) seen.add(id);
  }
  assert.deepEqual([...seen].sort(), P.order.slice().sort(), 'every pact is offered');
  assert.equal(firsts.size, P.order.length, 'every pact comes first');
});

test('dealPacts: a pact taken is never offered again; what is taken never shifts the draws', () => {
  const dive = (pick) => {
    const w = abyssWorld({ seed: 'stack' });
    const offers = [];
    for (let block = 1; block <= 3; block++) {
      toGate(w, block);
      const o = fell(w, pick);
      for (const id of o) assert.equal(w.abyss.pacts.slice(0, offers.length).includes(id), false, `block ${block}: ${id} was taken before`);
      offers.push(o);
    }
    return { w, offers };
  };
  const first = dive((o) => o[0]);
  const none = dive(() => null);
  assert.deepEqual(first.w.abyss.pacts, first.offers.map((o) => o[0]), 'in the order taken');
  assert.equal(new Set(first.w.abyss.pacts).size, 3, 'each id once');
  assert.deepEqual(none.w.abyss.pacts, []);
  // the same number of draws per warden, whatever was taken: the stream – and with it every later spot – is the same
  assert.deepEqual(streamOf(first.w.rngAbyss), streamOf(none.w.rngAbyss));
  assert.deepEqual(first.offers[0], none.offers[0], 'the first offer is the same: nothing was taken before it');
});

test('dealPacts: fewer pacts left than the offer → what is left; none left → no offer, no event, no state pact', () => {
  const rest = P.order.slice(P.order.length - 1); // one pact left
  const w = abyssWorld({ seed: 'left' });
  take(w, ...P.order.slice(0, P.order.length - 1));
  let mark = cloneRng(w.rngAbyss);
  assert.deepEqual(dealPacts(w), rest);
  assert.deepEqual(drain(w).filter((e) => e.type === 'abyssPact').map((e) => e.a), [1]);
  for (let i = 0; i < P.offer; i++) mark.next();
  assert.deepEqual(streamOf(w.rngAbyss), streamOf(mark), 'still `offer` draws');
  assert.equal(G.checkPact(w), true);
  assert.equal(G.choosePact(w, rest[0]), true);
  assert.deepEqual(w.abyss.pacts.slice().sort(), P.order.slice().sort(), 'all six, each once');
  w.events.clear();
  // none left
  mark = cloneRng(w.rngAbyss);
  assert.equal(dealPacts(w), null);
  assert.equal(w.abyss.offer, null);
  assert.deepEqual(drain(w), [], 'no event: no dialog');
  for (let i = 0; i < P.offer; i++) mark.next();
  assert.deepEqual(streamOf(w.rngAbyss), streamOf(mark), 'the draws all the same');
  assert.equal(G.checkPact(w), false);
  assert.equal(w.state, 'playing');
  // … and through a warden: its death opens the portal and the next depth, the run never waits
  toGate(w, 1);
  assert.equal(open(w), null);
  const pt = w.portal;
  assert.ok(pt && pt.final);
  const life = pt.life;
  play(w, 3);
  assert.equal(w.state, 'playing');
  assert.ok(pt.life < life, 'the portal’s time runs');
  // exactly `offer` left: those, in some order
  const y = abyssWorld({ seed: 'left-2' });
  take(y, ...P.order.slice(0, P.order.length - OFFER));
  assert.deepEqual(dealPacts(y).slice().sort(), P.order.slice(P.order.length - OFFER).sort());
});

// --- the state 'pact' -------------------------------------------------------------------------------------------------

test('state pact: the warden dies in a step and the step ends in pact – the sim does not step while the offer is open, the golden portal’s time stands and starts after the choice', () => {
  const w = abyssWorld({ seed: 'in-step' });
  toGate(w, 1);
  const b = warden(w);
  b.e.hp = 1; // the ship's own weapon ends it, inside a step
  const events = play(w, 1800, { each: () => { if (b.e.alive) b.e.hp = 1; }, until: (x) => x.state !== 'playing' });
  assert.equal(w.state, 'pact');
  assert.equal(b.e.alive, false);
  assert.equal(w.abyss.offer.length, OFFER);
  assert.deepEqual(events.filter((e) => e.type === 'abyssPact').map((e) => e.a), [OFFER]);
  assert.deepEqual([w.abyss.depth, w.abyss.gate, w.abyss.bosses], [A.block + 1, 0, 1], 'the next depth has begun');
  const pt = w.portal;
  assert.ok(pt && pt.final, 'the golden portal is open');
  const F = CONFIG.portal.finalLife;
  assert.ok(pt.life <= F && pt.life > F - 2 * DT, 'opened in this step: ' + pt.life);
  // nothing moves while the offer is open
  const digest = G.worldDigest(w);
  const mark = { time: w.time, tick: w.tick, life: pt.life, clock: w.abyss.clock };
  for (let i = 0; i < 180; i++) G.stepWorld(w, DT, { mx: 1, my: 0, ab: 1 + (i % 3) });
  assert.deepEqual({ time: w.time, tick: w.tick, life: pt.life, clock: w.abyss.clock }, mark);
  assert.equal(w.events.count, 0);
  assert.equal(G.worldDigest(w), digest, 'the same world after 180 calls');
  assert.equal(w.state, 'pact');
  // the choice: the run goes on, the portal's time starts
  assert.equal(G.choosePact(w, null), true);
  assert.equal(w.state, 'playing');
  assert.deepEqual(drain(w).filter((e) => e.type === 'abyssPactTaken').map((e) => [e.a, e.b, e.ref]), [[0, 0, null]]);
  assert.equal(pt.life, mark.life, 'not before the next step');
  G.stepWorld(w, DT, IDLE);
  close(pt.life, mark.life - DT, 'one step off the portal’s time');
  close(w.time, mark.time + DT, 'one step on');
  assert.ok(w.abyss.clock > mark.clock, 'the abyss clock runs again');
});

test('state pact: it comes before a chest and a level-up, and a death in the warden’s step keeps the offer for after the revive; abandonRun ends the run from it', () => {
  // a level-up due in the same step waits behind the pact
  const w = abyssWorld({ seed: 'order' });
  toGate(w, 1);
  gainXp(w, w.xpToNext - w.xp);
  assert.equal(w.pendingLevelUps, 1);
  killEnemy(w, warden(w).e, false);
  G.stepWorld(w, DT, IDLE);
  assert.equal(w.state, 'pact', 'the pact first');
  assert.equal(w.pendingLevelUps, 1);
  assert.equal(G.applyChoice(w, 0), null, 'no card while the pact is open');
  assert.equal(G.chooseExtraction(w, true), false, 'no portal decision either');
  assert.equal(G.choosePact(w, null), true);
  G.stepWorld(w, DT, IDLE);
  assert.equal(w.state, 'levelup', 'then the cards');
  // the player dies in the step the warden falls: dead first, the offer waits
  const d = abyssWorld({ seed: 'order' });
  toGate(d, 1);
  d.debug.god = false;
  d.autoRevives = 0;
  killEnemy(d, warden(d).e, false);
  d.player.hp = -5; // test-side: the last hit of that step
  G.stepWorld(d, DT, IDLE);
  assert.equal(d.state, 'dead');
  const offer = d.abyss.offer.slice();
  assert.equal(offer.length, OFFER);
  assert.equal(G.choosePact(d, offer[0]), false, 'not while dead');
  assert.deepEqual(d.abyss.offer, offer);
  assert.equal(G.revivePlayer(d, 0.5), true);
  assert.equal(d.state, 'playing');
  G.stepWorld(d, DT, IDLE);
  assert.equal(d.state, 'pact', 'the offer opens after the revive');
  assert.equal(G.choosePact(d, offer[0]), true);
  assert.deepEqual(d.abyss.pacts, [offer[0]]);
  // RUN AUFGEBEN while the offer is open
  const q = abyssWorld({ seed: 'order' });
  toGate(q, 1);
  open(q);
  assert.equal(q.state, 'pact');
  assert.equal(G.abandonRun(q), true);
  assert.deepEqual([q.state, q.abandoned], ['dead', true]);
  assert.equal(G.choosePact(q, null), false);
  assert.deepEqual(G.getRunSummary(q).abyssPacts, []);
});

test('choosePact: one of the offer or none; an id not in the offer, a junk value or a call outside state pact is false and changes nothing', () => {
  const w = abyssWorld({ seed: 'choose' });
  toGate(w, 1);
  const offer = open(w);
  w.events.clear();
  const other = P.order.find((id) => !offer.includes(id));
  const digest = G.worldDigest(w);
  const junk = [undefined, 0, 1, NaN, '', 'zz', 'solo', other, offer[0].toUpperCase(), ` ${offer[0]}`, {}, [], [offer[0]], true, false, Symbol('x'), new String(offer[0]), () => offer[0], { id: offer[0] }];
  for (const v of junk) {
    assert.equal(G.choosePact(w, v), false, String(typeof v === 'symbol' ? 'symbol' : JSON.stringify(v) ?? typeof v));
    assert.equal(w.state, 'pact');
  }
  assert.equal(w.events.count, 0, 'no event');
  assert.equal(G.worldDigest(w), digest, 'nothing changed');
  assert.deepEqual(w.abyss.offer, offer);
  // outside state 'pact': an offer that is open but not yet the state, and every other state
  for (const state of ['playing', 'levelup', 'portal', 'dead', 'extracted']) {
    w.state = state;
    assert.equal(G.choosePact(w, offer[0]), false, state);
    assert.equal(G.choosePact(w, null), false, state + ', none');
    assert.deepEqual([w.state, w.abyss.offer, w.abyss.pacts], [state, offer, []], state + ': unchanged');
  }
  w.state = 'pact';
  assert.equal(G.worldDigest(w), digest);
  // the second of the offer
  const id = offer[offer.length - 1];
  assert.equal(G.choosePact(w, id), true);
  assert.deepEqual([w.state, w.abyss.offer, w.abyss.pacts], ['playing', null, [id]]);
  assert.deepEqual(drain(w).filter((e) => e.type === 'abyssPactTaken').map((e) => [e.a, e.b, e.ref]), [[1, 1, id]]);
  // … once: the offer is gone
  assert.equal(G.choosePact(w, id), false);
  assert.equal(G.choosePact(w, null), false);
  assert.deepEqual(w.abyss.pacts, [id]);
  // an offer that names a pact already taken, or no pact at all (never dealt – a forged one): refused, nothing taken
  for (const bad of [[id], ['zz'], ['solo'], ['constructor'], ['__proto__'], ['offer'], ['order']]) {
    w.abyss.offer = bad;
    w.state = 'pact';
    const before = G.worldDigest(w);
    assert.equal(G.choosePact(w, bad[0]), false, bad[0]);
    assert.equal(G.worldDigest(w), before, bad[0] + ': nothing changed');
    assert.equal(G.choosePact(w, null), true, 'none still closes it');
    assert.deepEqual(w.abyss.pacts, [id]);
  }
  // no pact (null) takes none
  toGate(w, 2);
  const stats = { ...w.stats };
  const o2 = open(w);
  assert.equal(o2.includes(id), false);
  assert.equal(G.choosePact(w, null), true);
  assert.deepEqual(w.abyss.pacts, [id]);
  assert.deepEqual({ ...w.stats }, stats, 'no pact, no change');
  assert.equal(w.portal.maxLife, pactLeast(w, 'finalLife', CONFIG.portal.finalLife));
});

test('pacts stack and last until the run ends: every warden one more, each id once, all six at once – then no offer', () => {
  const w = abyssWorld({ seed: 'all-six', meta: { abilities: { nova: 2, dash: 2, storm: 2 } } });
  const plain = abyssWorld({ seed: 'all-six', meta: { abilities: { nova: 2, dash: 2, storm: 2 } } });
  const taken = [];
  for (let block = 1; block <= P.order.length; block++) {
    toGate(w, block);
    const o = open(w);
    assert.equal(o.length, Math.min(OFFER, P.order.length - taken.length), `block ${block}: what is left`);
    for (const id of o) assert.equal(taken.includes(id), false, `block ${block}: ${id} again`);
    assert.equal(G.choosePact(w, o[0]), true);
    taken.push(o[0]);
    assert.deepEqual(w.abyss.pacts, taken, 'in the order taken');
  }
  assert.deepEqual(taken.slice().sort(), P.order.slice().sort(), 'all six');
  // every rule at once
  const s = w.stats;
  const b = plain.stats;
  close(s.damage, b.damage * 1.3 * 1.2, 'damage: Glasherz × Schwerkraft');
  assert.ok(Math.abs(s.maxHp - b.maxHp * 0.5) <= 0.75, 'half the max HP');
  close(s.moveSpeed, b.moveSpeed * 0.85, 'move speed');
  close(s.cooldown, b.cooldown * 0.8, 'weapon cooldown');
  for (const k of G.ABILITY_IDS) assert.equal(w.abilities[k].level, 0, k + ' locked');
  assert.equal(pactHas(w, 'storm'), true);
  assert.equal(abyssRageAfter(w), Math.min(A.rage.after, 20));
  assert.equal(abyssHealMul(w), 0);
  // the seventh warden: nothing left to offer, and they are all still there
  toGate(w, P.order.length + 1);
  assert.equal(open(w), null);
  assert.equal(w.state, 'playing');
  assert.equal(w.portal.maxLife, 10, 'Zeitdruck: the golden portal');
  play(w, 120);
  assert.deepEqual(w.abyss.pacts, taken);
  assert.deepEqual(G.getRunSummary(w).abyssPacts, taken);
});

// --- every pact's rule ------------------------------------------------------------------------------------------------

test('pact Glasherz: max HP × 0.5 with the HP clamped, damage × 1.3 – recomputed when it is taken, as the relic’s', () => {
  const meta = { add: { maxHp: 37 }, pct: { damage: 0.2, maxHp: 0.13 } };
  const w = abyssWorld({ meta });
  const before = { ...w.stats };
  const p = w.player;
  assert.equal(p.hp, before.maxHp, 'at full HP');
  take(w, 'glass');
  assert.ok(Math.abs(w.stats.maxHp - before.maxHp * 0.5) <= 0.75, `max HP ${before.maxHp} → ${w.stats.maxHp}`);
  assert.ok(Number.isInteger(w.stats.maxHp));
  close(w.stats.damage, before.damage * 1.3, 'damage');
  assert.deepEqual([p.maxHp, p.hp], [w.stats.maxHp, w.stats.maxHp], 'the HP clamped to the new max');
  for (const k of Object.keys(before)) if (k !== 'maxHp' && k !== 'damage') assert.equal(w.stats[k], before[k], k + ' as before');
  // exactly the relic's numbers: a normal run in ION-STURM with Glasherz and the same shop
  const relic = G.createWorld({ seed: 'pact-test', characterId: 'vex', zoneIndex: G.ABYSS_ZONE, relic: 'glass', meta });
  assert.deepEqual([w.stats.maxHp, w.stats.damage], [relic.stats.maxHp, relic.stats.damage]);
  // a wounded ship keeps what it has left
  const x = abyssWorld({ meta });
  x.player.hp = 11;
  take(x, 'glass');
  assert.equal(x.player.hp, 11);
  // … and it stays: a later recompute (a passive bought) keeps the factors
  const twin = abyssWorld({ meta });
  setPassiveLevel(w, 'plating', 1);
  setPassiveLevel(twin, 'plating', 1);
  assert.ok(Math.abs(w.stats.maxHp - twin.stats.maxHp * 0.5) <= 0.75);
  close(w.stats.damage, twin.stats.damage * 1.3, 'damage after a recompute');
  assert.ok(p.hp <= p.maxHp);
});

test('pact Stille: no special ability from then on – the slots locked, nothing in flight goes on – and weapon cooldown × 0.8', () => {
  const meta = { abilities: { nova: 5, dash: 2, storm: 4 } };
  const w = abyssWorld({ meta });
  for (const k of G.ABILITY_IDS) assert.equal(G.abilityReady(w, k), true, k + ' ready before');
  // all three in the air when the pact is taken: a VOID STORM turning, NOVA's Nachbeben due, a PHANTOM DASH flying
  assert.equal(G.useAbility(w, 'storm'), true);
  assert.equal(G.useAbility(w, 'nova'), true);
  G.stepWorld(w, DT, { mx: 1, my: 0, ab: 2 });
  const ab = w.abilities;
  assert.ok(ab.stormT > 0 && ab.dashT > 0 && ab.novaEchoT > 0 && ab.nova.cd > 0, 'in flight');
  const used = { ...ab.used };
  const cooldown = w.stats.cooldown;
  w.events.clear();
  take(w, 'silence');
  close(w.stats.cooldown, cooldown * 0.8, 'weapon cooldown');
  for (const k of G.ABILITY_IDS) {
    assert.deepEqual(ab[k], { level: 0, cd: 0, max: 0 }, k + ': a locked slot');
    assert.equal(G.abilityReady(w, k), false);
    assert.equal(G.useAbility(w, k), false);
  }
  assert.deepEqual([ab.stormT, ab.stormAcc, ab.dashT, ab.novaEchoT], [0, 0, 0, 0], 'the storm, the dash and the Nachbeben end with it');
  // from then on: presses do nothing, no cooldown ever gets ready, nothing of an ability hits
  const events = play(w, 480, { input: (i) => ({ mx: 0, my: 0, ab: 1 + (i % 3) }) });
  const mine = events.filter((e) => ['ability', 'abilityReady', 'voidTick', 'dashHit', 'novaEcho'].includes(e.type));
  assert.deepEqual(mine, [], 'no ability event');
  assert.deepEqual(ab.used, used);
  for (const k of G.ABILITY_IDS) assert.deepEqual(ab[k], { level: 0, cd: 0, max: 0 });
  // the relic's numbers: a normal run with Stille has the same slots and the same cooldown
  const relic = G.createWorld({ seed: 'pact-test', characterId: 'vex', zoneIndex: G.ABYSS_ZONE, relic: 'silence', meta });
  assert.equal(w.stats.cooldown, relic.stats.cooldown);
  for (const k of G.ABILITY_IDS) assert.deepEqual(ab[k], relic.abilities[k]);
  // the other stats stay, and a later recompute keeps the factor (also at the cooldown floor: it comes after the clamp)
  const floor = abyssWorld({ meta: { ...meta, pct: { cooldown: -5 } } });
  assert.equal(floor.stats.cooldown, CONFIG.stats.min.cooldown, 'at the floor');
  take(floor, 'silence');
  close(floor.stats.cooldown, CONFIG.stats.min.cooldown * 0.8, 'below the floor by the pact');
  recomputeStats(floor);
  close(floor.stats.cooldown, CONFIG.stats.min.cooldown * 0.8, 'and it stays');
});

test('pact Sturmfront: the ion storm from then on, also before stormFrom, with 50 % more strikes – and it still hits the horde', () => {
  const S = CONFIG.zones[G.ABYSS_ZONE].storm;
  const base = S.count[1]; // the abyss plays the storm at full strength
  const more = Math.round(base * 1.5);
  assert.ok(more > base, 'more strikes');
  assert.ok(A.stormFrom > 1, 'depth 1 has no storm of its own');
  const w = abyssWorld({ seed: 'storm-pact' });
  w.time = S.start; // test-side: the storm's first volley would be due
  play(w, 2);
  assert.deepEqual([w.storm.volleys, hazards(w, HZ_STRIKE).length], [0, 0], 'no storm at depth 1 without the pact');
  const mark = cloneRng(w.rngStorm);
  take(w, 'stormfront');
  const events = play(w, 1);
  assert.equal(w.storm.volleys, 1, 'the storm is here');
  assert.equal(events.filter((e) => e.type === 'stormWarn').length, 1);
  const strikes = hazards(w, HZ_STRIKE);
  assert.equal(strikes.length, more, `${base} strikes × 1.5`);
  // two draws per possible strike, whatever lands (the storm's rhythm never depends on play)
  for (let i = 0; i < 2 * Math.ceil(base * 1.5); i++) mark.next();
  assert.deepEqual(streamOf(w.rngStorm), streamOf(mark), 'the draws of a volley');
  // ION-STURM's strikes: they hurt the player and the horde alike
  for (const h of strikes) {
    close(h.dmg, S.dmg * w.director.dmgMul * w.mods.damage, 'to the player');
    close(h.edmg, S.enemyDmg * w.director.hpMul * w.mods.hp, 'to the horde');
    assert.ok(h.edmg > 0);
  }
  const h = strikes[strikes.length - 1];
  const e = spawnEnemy(w, 'brute', h.x, h.y, false, false, null);
  const hp = e.hp;
  for (let i = 0; i < 240 && !h.hit; i++) updateHazards(w, DT); // the hazards alone: the enemy stays where it is
  assert.equal(h.hit, true, 'the strike landed');
  assert.ok(!e.alive || e.hp < hp, 'the horde burns too');
  // from then on: the next volley after the abyss's interval
  play(w, Math.ceil(S.every[1] / DT) + 2);
  assert.equal(w.storm.volleys, 2);
  // at a depth with the storm of its own: without the pact the plain volley, with it 50 % more
  const count = (pact) => {
    const x = abyssWorld({ seed: 'storm-deep' });
    toDepth(x, A.stormFrom);
    assert.equal(x.abyss.stormOn, true);
    if (pact) take(x, 'stormfront');
    play(x, 1);
    assert.equal(x.storm.volleys, 1);
    return hazards(x, HZ_STRIKE).length;
  };
  assert.deepEqual([count(false), count(true)], [base, more]);
});

test('pact Zeitdruck: the warden enrages after 20 s – a mini-boss keeps its time', () => {
  const B = CONFIG.bosses;
  for (const pact of [false, true]) {
    const w = abyssWorld({ seed: 'rage' });
    if (pact) take(w, 'rush');
    toGate(w, 1);
    const b = warden(w);
    const after = pact ? Math.min(A.rage.after, 20) : A.rage.after;
    assert.equal(abyssRageAfter(w), after);
    b.slot.alive = after - 1.5 * DT; // test-side: the fight has lasted this long
    let events = play(w, 1);
    assert.equal(b.e.enraged, false, 'not before its time');
    assert.equal(events.filter((e) => e.type === 'wardenRage').length, 0);
    events = play(w, 1);
    assert.equal(b.e.enraged, true, `enraged after ${after} s`);
    assert.deepEqual(events.filter((e) => e.type === 'wardenRage').map((e) => e.a), [1], 'event wardenRage: a = the block');
    events = play(w, 30);
    assert.equal(events.filter((e) => e.type === 'wardenRage').length, 0, 'once');
  }
  if (A.rage.after > 20 + 1) {
    // without the pact a warden of 20 s is calm
    const w = abyssWorld({ seed: 'rage' });
    toGate(w, 1);
    const b = warden(w);
    b.slot.alive = 20 + DT;
    play(w, 2);
    assert.equal(b.e.enraged, false);
  }
  if (B.enrageAfter > 20 + 1) {
    // a mini-boss is no warden: with Zeitdruck it still enrages at CONFIG.bosses.enrageAfter
    const w = abyssWorld({ seed: 'rage' });
    take(w, 'rush');
    toDepth(w, 2);
    const mini = bosses(w).find((x) => x.slot.kind === 1);
    assert.ok(mini, 'the mini-boss of depth 2');
    mini.slot.alive = 20 + DT;
    play(w, 2);
    assert.equal(mini.e.enraged, false, 'not at 20 s');
    mini.slot.alive = B.enrageAfter - 0.5 * DT;
    const events = play(w, 1);
    assert.equal(mini.e.enraged, true, 'at its own time');
    assert.equal(events.filter((e) => e.type === 'wardenRage').length, 0);
  }
});

test('pact Zeitdruck: the golden portal closes after 10 s – an open one too, a later one from its start; a normal portal keeps its time', () => {
  const F = CONFIG.portal.finalLife;
  assert.ok(F > 10, 'the golden portal of a run without the pact stays longer');
  const w = abyssWorld({ seed: 'rush-portal' });
  toGate(w, 1);
  open(w);
  const pt = w.portal;
  assert.deepEqual([pt.final, pt.life, pt.maxLife], [true, F, F], 'the golden portal of the warden that just fell');
  w.abyss.offer = ['rush']; // test-side: Zeitdruck is on offer
  assert.equal(G.choosePact(w, 'rush'), true);
  assert.deepEqual([pt.life, pt.maxLife], [10, 10], 'the open one closes sooner as well');
  // … and it does: ten seconds on it is gone
  const events = play(w, 10 * 60 + 5, { until: (x) => x.portal === null });
  const shut = events.filter((e) => e.type === 'portalClose');
  assert.deepEqual(shut.map((e) => e.a), [0], 'expired');
  assert.equal(w.portal, null);
  assert.ok(events.length > 0 && Math.abs(shut[0].t - (events[0].t - DT) - 10) <= 2 * DT, 'after 10 s');
  // the next warden's portal opens with 10 s
  toGate(w, 2);
  open(w);
  assert.deepEqual([w.portal.final, w.portal.life, w.portal.maxLife], [true, 10, 10]);
  G.choosePact(w, null);
  // a portal with less time left is not prolonged
  const x = abyssWorld({ seed: 'rush-portal' });
  toGate(x, 1);
  open(x);
  x.portal.life = 4;
  x.abyss.offer = ['rush'];
  assert.equal(G.choosePact(x, 'rush'), true);
  assert.deepEqual([x.portal.life, x.portal.maxLife], [4, 10]);
  // a normal portal (the debug panel's) is none of the pact's business – open when it is taken, or opened later
  const y = abyssWorld({ seed: 'rush-portal' });
  const normal = G.cheats.openPortal(y);
  assert.deepEqual([normal.final, normal.life], [false, CONFIG.portal.life]);
  take(y, 'rush');
  assert.deepEqual([normal.life, normal.maxLife], [CONFIG.portal.life, CONFIG.portal.life]);
  assert.equal(G.cheats.openPortal(y).life, CONFIG.portal.life);
  // and no other pact touches the golden portal
  for (const id of P.order.filter((k) => k !== 'rush')) {
    const z = abyssWorld({ seed: 'rush-portal' });
    toGate(z, 1);
    open(z);
    z.abyss.offer = [id];
    assert.equal(G.choosePact(z, id), true);
    assert.deepEqual([z.portal.life, z.portal.maxLife], [F, F], id);
  }
});

test('pact Blutdurst: no regeneration, repair kits and heal cards heal nothing – every kill heals killHeal of the max HP, × the heal load from its depth on', () => {
  const K = P.bloodlust.rules.killHeal;
  const H = A.loads.heal;
  const meta = { add: { regen: 6, maxHp: 300 } }; // regeneration to lose, room to heal
  const make = (pact, depth = 1) => {
    const w = abyssWorld({ seed: 'blood', meta });
    if (depth > 1) toDepth(w, depth);
    if (pact) take(w, 'bloodlust');
    w.player.hp = 50;
    return w;
  };
  // What heals, each by the function the step runs for it and alone: with Blutdurst every kill heals – the ion
  // storm's too –, so whole steps would mix a kill into the measure.
  const regen = (w) => {
    const hp = w.player.hp;
    for (let i = 0; i < 60; i++) updatePlayer(w, DT, IDLE);
    return w.player.hp - hp;
  };
  const kit = (w) => {
    const hp = w.player.hp;
    for (let i = 0; i < w.pickups.count; i++) w.pickups.items[i].alive = false; // (nothing else to pick up)
    w.pickups.sweep();
    w.events.clear();
    assert.ok(spawnPickup(w, 'heal', w.player.x + 4, w.player.y, 0), 'a repair kit');
    for (let i = 0; i < 240 && w.pickups.count > 0; i++) {
      updatePickups(w, DT);
      w.pickups.sweep();
    }
    const heal = drain(w).filter((e) => e.type === 'heal');
    assert.equal(heal.length, 1, 'the kit was picked up');
    return [w.player.hp - hp, heal[0].v]; // the HP it gave, and what its event shows
  };
  const card = (w) => {
    const hp = w.player.hp;
    w.state = 'levelup';
    w.choiceSource = 'level';
    w.pendingLevelUps = 1;
    w.levelChoices = [{ kind: 'heal', id: 'heal' }];
    assert.ok(G.applyChoice(w, 0));
    assert.equal(w.state, 'playing');
    return w.player.hp - hp;
  };
  const kill = (w) => {
    const hp = w.player.hp;
    const e = spawnEnemy(w, 'glitch', w.player.x + 400, w.player.y, false, false, null);
    killEnemy(w, e, false);
    return w.player.hp - hp;
  };
  assert.ok(H.from > 1 && H.mul > 0 && H.mul < 1, 'the heal load: less healing from a depth on');
  for (const depth of [1, H.from]) {
    const load = depth >= H.from ? H.mul : 1;
    // without the pact: regeneration and heals as the depth has them, a kill heals nothing
    const n = make(false, depth);
    const max = n.player.maxHp;
    assert.equal(abyssHealMul(n), load);
    assert.equal(abyssKillHeal(n), 0);
    assert.equal(kill(n), 0, 'no heal for a kill without the pact');
    close(regen(n), n.stats.regen * load, `depth ${depth}: a second of regeneration`, 1e-6);
    const [got, shown] = kit(n);
    close(got, max * CONFIG.pickups.healAmount * load, `depth ${depth}: a repair kit`);
    assert.equal(shown, Math.round(got), 'the event shows what it gave');
    close(card(n), max * CONFIG.run.healCard * load, `depth ${depth}: a heal card`);
    // with it
    const w = make(true, depth);
    assert.equal(abyssHealMul(w), 0);
    close(abyssKillHeal(w), K * load, 'the share a kill heals');
    assert.ok(w.stats.regen > 0, 'the build still regenerates on paper');
    assert.equal(regen(w), 0, `depth ${depth}: no regeneration`);
    assert.deepEqual(kit(w), [0, 0], `depth ${depth}: a repair kit heals nothing`);
    assert.equal(card(w), 0, `depth ${depth}: a heal card heals nothing`);
    close(kill(w), w.player.maxHp * K * load, `depth ${depth}: a kill heals`);
    assert.ok(kill(w) > 0);
    // never above the max, never a dead ship
    w.player.hp = w.player.maxHp - 1e-3;
    kill(w);
    assert.equal(w.player.hp, w.player.maxHp);
    w.player.hp = 0;
    assert.equal(kill(w), 0, 'at 0 HP');
    w.player.hp = 20;
    w.player.alive = false;
    assert.equal(kill(w), 0, 'a dead ship');
  }
  // … and through whole steps: two seconds of play with a kit in reach – the HP move by the kills alone
  for (const depth of [1, H.from]) {
    const w = make(true, depth);
    const max = w.player.maxHp;
    w.player.iframes = 1e6; // test-side: no hit moves the HP (god mode only keeps the ship alive)
    spawnPickup(w, 'heal', w.player.x + 4, w.player.y, 0);
    const events = play(w, 120);
    assert.equal(events.some((e) => e.type === 'hurt'), false);
    const kills = events.filter((e) => e.type === 'kill').length;
    assert.deepEqual(events.filter((e) => e.type === 'heal').map((e) => e.v), [0], `depth ${depth}: the kit, for nothing`);
    assert.ok(w.player.hp < max, 'room to heal left');
    close(w.player.hp - 50, kills * max * abyssKillHeal(w), `depth ${depth}: ${kills} kill(s) healed, nothing else`);
  }
});

test('pact Schwerkraft: move speed × 0.85, damage × 1.2 – the ship really flies slower; two damage pacts multiply', () => {
  const w = abyssWorld({ seed: 'gravity' });
  const plain = abyssWorld({ seed: 'gravity' });
  const before = { ...w.stats };
  take(w, 'gravity');
  close(w.stats.moveSpeed, before.moveSpeed * 0.85, 'move speed');
  close(w.stats.damage, before.damage * 1.2, 'damage');
  for (const k of Object.keys(before)) if (k !== 'moveSpeed' && k !== 'damage') assert.equal(w.stats[k], before[k], k + ' as before');
  assert.equal(w.player.hp, w.player.maxHp);
  for (const x of [w, plain]) play(x, 120, { input: { mx: 1, my: 0, ab: 0 } });
  assert.ok(plain.player.x > 100, 'two seconds to the right');
  close(w.player.x / plain.player.x, 0.85, 'the way flown', 1e-6);
  // Glasherz on top: × 1.3 × 1.2
  take(w, 'glass');
  close(w.stats.damage, before.damage * 1.3 * 1.2, 'both damage pacts');
  close(pactMul(w, 'damage'), 1.56, 'pactMul');
  close(w.stats.moveSpeed, before.moveSpeed * 0.85, 'the speed stays');
  assert.ok(Math.abs(w.stats.maxHp - before.maxHp * 0.5) <= 0.75);
  assert.deepEqual(w.abyss.pacts, ['gravity', 'glass']);
});

// --- the wage ---------------------------------------------------------------------------------------------------------

test('wage with pacts: every payment × (1 + 0.2 × the pacts taken so far) – a warden pays with the pacts taken before it', () => {
  const pay = (base, pacts) => Math.round(base * (1 + 0.2 * pacts));
  const w = abyssWorld({ seed: 'wage' });
  const wages = () => drain(w).filter((e) => e.type === 'abyssWage').map((e) => [e.a, e.b]);
  const block = (pacts) => {
    // the block's depths: each pays as its clock ends it, the last one as its gate opens
    const out = [];
    while (w.abyss.gate === 0) {
      jump(w);
      out.push(...wages());
    }
    assert.deepEqual(out, new Array(A.block).fill([pay(25, pacts), 0]), `the depths of a block with ${pacts} pact(s)`);
  };
  block(0);
  assert.equal(w.credits, 125);
  // warden 1: no pact yet – 225 banked (PLAN-2.3.md C: an exit after warden 1)
  let offer = open(w);
  assert.deepEqual(wages(), [[100, 1]]);
  assert.equal(w.credits, 225);
  assert.equal(G.choosePact(w, offer[0]), true);
  assert.equal(w.credits, 225, 'a pact pays nothing by itself');
  // block 2 with one pact: 30 a depth; warden 2 with one pact: 120 – the pact taken after it counts from then on
  block(1);
  assert.equal(w.credits, 225 + 5 * 30);
  offer = open(w);
  assert.deepEqual(wages(), [[120, 1]], 'warden 2 pays with the pact taken before it');
  assert.equal(w.credits, 495);
  assert.equal(G.choosePact(w, offer[0]), true);
  assert.deepEqual(wages(), []);
  // block 3 with two pacts: 35 a depth, warden 3: 140; no pact taken there – block 4 pays the same
  block(2);
  assert.equal(w.credits, 495 + 5 * 35);
  open(w);
  assert.deepEqual(wages(), [[140, 1]]);
  assert.equal(G.choosePact(w, null), true);
  jump(w);
  assert.deepEqual(wages(), [[35, 0]], 'still two pacts');
  const total = 495 + 5 * 35 + 140 + 35;
  assert.deepEqual([w.credits, w.abyss.wage, G.getRunSummary(w).abyssWage, G.getRunSummary(w).credits], [total, total, total, total]);
  assert.ok(total <= G.abyssWageMax(3 * A.block + 1, 3), 'within the bound of a pact after every warden');
  // the same dive without a pact: 225 after warden 1, 450 after warden 2
  const n = abyssWorld({ seed: 'wage' });
  toGate(n, 1);
  fell(n);
  assert.equal(n.credits, 225);
  toGate(n, 2);
  fell(n);
  assert.deepEqual([n.credits, n.abyss.wage], [450, 450]);
});

// --- never outside the abyss --------------------------------------------------------------------------------------------

test('never outside the abyss: a zone run, the daily, the weekly and a relic run – the pact helpers are neutral, no offer ever comes, choosePact is false', () => {
  const meta = { add: { regen: 2 }, pct: { maxHp: 0.2 }, abilities: { nova: 2, dash: 2, storm: 2 } };
  const runs = {
    zone: { zoneIndex: 3, heat: 2, meta },
    daily: { daily: true, seed: 'daily-2026-12-10' },
    weekly: { zoneIndex: 1, weekly: { week: '2027-01-25', mutators: ['elite', 'glasscannon'], pay: 0.8 } },
    'relic glass': { zoneIndex: 2, relic: 'glass', meta },
    'relic rush': { zoneIndex: 0, relic: 'rush', meta },
  };
  for (const [name, opts] of Object.entries(runs)) {
    const w = G.createWorld({ seed: 'outside', characterId: 'vex', ...opts });
    w.debug.god = true;
    assert.deepEqual([w.abyss, w.rngAbyss], [null, null], name);
    // the helpers the rules are read through
    for (const k of ['maxHp', 'damage', 'moveSpeed', 'cooldown', 'strikes']) assert.equal(pactMul(w, k), 1, `${name}: pactMul ${k}`);
    assert.equal(pactSum(w, 'killHeal'), 0, name);
    for (const k of ['noAbilities', 'storm', 'noHeal']) assert.equal(pactHas(w, k), false, `${name}: pactHas ${k}`);
    assert.equal(pactLeast(w, 'finalLife', CONFIG.portal.finalLife), CONFIG.portal.finalLife, name);
    assert.deepEqual([abyssHealMul(w), abyssKillHeal(w)], [1, 0], name);
    // no offer, by no way
    const s0 = streams(w);
    assert.equal(dealPacts(w), null, name);
    assert.equal(G.checkPact(w), false, name);
    assert.equal(G.cheats.abyssPact(w), null, name);
    assert.equal(G.botPact(w), null, name);
    assert.deepEqual(streams(w), s0, name + ': no draw');
    assert.equal(w.state, 'playing');
    // a kill heals nothing, a repair kit all of its share
    w.player.hp = 10;
    const e = spawnEnemy(w, 'glitch', w.player.x + 400, w.player.y, false, false, null);
    killEnemy(w, e, false);
    assert.equal(w.player.hp, 10, name + ': no heal for a kill');
    // its zone boss dies: the golden portal at its full time, the run plays on – never a pact
    const boss = G.cheats.spawnBoss(w, 'zone');
    assert.ok(boss, name + ': the zone boss');
    w.events.clear();
    killEnemy(w, boss, false);
    const events = [...drain(w), ...play(w, 3)];
    assert.equal(events.some((x) => x.type === 'abyssPact' || x.type === 'abyssWage' || x.type === 'abyssPactTaken' || x.type === 'wardenRage'), false, name + ': no abyss event');
    assert.notEqual(w.state, 'pact');
    assert.deepEqual([w.portal.final, w.portal.maxLife], [true, CONFIG.portal.finalLife], name + ': the golden portal keeps its time');
    // a forced state: nothing to choose
    const state = w.state;
    w.state = 'pact';
    for (const id of [null, ...P.order]) assert.equal(G.choosePact(w, id), false, `${name}: choosePact ${id}`);
    assert.equal(w.state, 'pact');
    for (let i = 0; i < 3; i++) G.stepWorld(w, DT, IDLE); // (a state the run never has there: it would not step)
    w.state = state;
    const sum = G.getRunSummary(w);
    assert.equal(Object.keys(sum).some((k) => k.startsWith('abyss')), false, name + ': no abyss key in the summary');
  }
});

test('never outside the abyss: a relic of a pact’s id acts exactly as before – the rules 2.2.0 built, the storm’s plain volley, the golden portal’s time', () => {
  // the rules of every relic, key by key what the released 2.2.0 built (tests/fixtures/snapshots-2.2.0.json)
  assert.deepEqual(CONFIG.relics.order, ['glass', 'solo', 'silence', 'stormfront', 'rush']);
  for (const id of CONFIG.relics.order) assert.deepEqual(G.buildRules(id, {}), FX.rules[id], id);
  const meta = { add: { maxHp: 37 }, pct: { damage: 0.2 }, abilities: { nova: 2, dash: 2, storm: 2 } };
  const plain = G.createWorld({ seed: 'relic', characterId: 'vex', zoneIndex: 1, meta });
  // Glasherz: half the max HP, +30 % damage – and the summary names the relic
  const glass = G.createWorld({ seed: 'relic', characterId: 'vex', zoneIndex: 1, relic: 'glass', meta });
  assert.ok(Math.abs(glass.stats.maxHp - plain.stats.maxHp * 0.5) <= 0.75);
  close(glass.stats.damage, plain.stats.damage * 1.3, 'damage');
  assert.equal(glass.stats.moveSpeed, plain.stats.moveSpeed);
  assert.equal(G.getRunSummary(glass).relic, 'glass');
  assert.equal('abyssPacts' in G.getRunSummary(glass), false);
  // Stille: locked from the start, cooldown × 0.8
  const silence = G.createWorld({ seed: 'relic', characterId: 'vex', zoneIndex: 1, relic: 'silence', meta });
  close(silence.stats.cooldown, plain.stats.cooldown * 0.8, 'cooldown');
  for (const k of G.ABILITY_IDS) assert.equal(silence.abilities[k].level, 0);
  // Sturmfront: ION-STURM's volley as it is there – never the pact's 50 % more
  const S = CONFIG.zones[3].storm;
  const storm = G.createWorld({ seed: 'relic', characterId: 'vex', zoneIndex: 0, relic: 'stormfront' });
  storm.debug.god = true;
  storm.time = S.rampTime + S.start; // test-side: the storm at its full strength
  const mark = cloneRng(storm.rngStorm);
  G.stepWorld(storm, DT, IDLE);
  assert.equal(storm.storm.volleys, 1);
  assert.equal(hazards(storm, HZ_STRIKE).length, S.count[1]);
  for (let i = 0; i < 2 * S.count[1]; i++) mark.next();
  assert.deepEqual(streamOf(storm.rngStorm), streamOf(mark), 'two draws per strike of the plain volley');
  // Zeitdruck: its normal portals close after 10 s, the golden one keeps its 30 – and its zone boss the usual rage
  const rush = G.createWorld({ seed: 'relic', characterId: 'vex', zoneIndex: 0, relic: 'rush' });
  rush.debug.god = true;
  assert.equal(G.cheats.openPortal(rush).life, 10);
  const boss = G.cheats.spawnBoss(rush, 'zone');
  const slot = rush.bossState.slots.find((s) => s.e === boss);
  slot.alive = Math.max(20, A.rage.after) + DT;
  G.stepWorld(rush, DT, IDLE);
  if (CONFIG.bosses.enrageAfter > Math.max(20, A.rage.after) + 1) assert.equal(boss.enraged, false, 'a zone boss enrages at CONFIG.bosses.enrageAfter');
  killEnemy(rush, boss, false);
  assert.deepEqual([rush.portal.final, rush.portal.life], [true, CONFIG.portal.finalLife]);
});

// --- the summary --------------------------------------------------------------------------------------------------------

test('getRunSummary of an abyss run with pacts: no relic, abyssPacts holds the ids in the order taken', () => {
  const w = abyssWorld({ seed: 'summary', relic: 'glass' }); // (a relic chosen in the menu counts for nothing there)
  assert.deepEqual(G.getRunSummary(w).abyssPacts, [], 'none yet');
  toGate(w, 1);
  const o1 = fell(w, (o) => o[o.length - 1]);
  toGate(w, 2);
  const o2 = fell(w, (o) => o[0]);
  toGate(w, 3);
  fell(w); // none
  const want = [o1[o1.length - 1], o2[0]];
  const s = G.getRunSummary(w);
  assert.deepEqual(s.abyssPacts, want);
  assert.notEqual(s.abyssPacts, w.abyss.pacts, 'a copy');
  s.abyssPacts.push('zz');
  assert.deepEqual(w.abyss.pacts, want);
  assert.equal(w.rules, null);
  for (const k of ['relic', 'weekly', 'mutators']) assert.equal(k in s, false, k);
  assert.deepEqual([s.abyss, s.abyssBosses, s.abyssCap, s.abyssWage], [3 * A.block + 1, 3, false, w.abyss.wage]);
  // Glasherz taken as a pact is still no relic
  const g = abyssWorld({ seed: 'summary' });
  take(g, 'glass');
  const gs = G.getRunSummary(g);
  assert.equal('relic' in gs, false);
  assert.deepEqual(gs.abyssPacts, ['glass']);
  assert.equal('abyssDev' in gs, false, 'a pact makes no test run');
});

// --- the bot ------------------------------------------------------------------------------------------------------------

test('bot: world.bot.pacts – none (the default) declines, first takes offer[0]; botPact answers an open offer only, and never with what the run would refuse', () => {
  const w = abyssWorld({ seed: 'bot-policy' });
  toGate(w, 1);
  const offer = open(w);
  const decide = (bot) => {
    w.bot = bot;
    return G.botPact(w);
  };
  assert.equal(decide(null), null, 'no policy: none');
  assert.equal(decide({}), null);
  assert.equal(decide({ pacts: 'none' }), null);
  assert.equal(decide({ pacts: 'first' }), offer[0]);
  for (const junk of ['FIRST', 'all', 1, true, ['first'], { first: true }]) assert.equal(decide({ pacts: junk }), null, JSON.stringify(junk));
  assert.deepEqual(w.abyss.offer, offer, 'asking changes nothing');
  assert.equal(w.state, 'pact');
  // only while the offer is the state
  for (const state of ['playing', 'levelup', 'portal', 'dead']) {
    w.state = state;
    assert.equal(decide({ pacts: 'first' }), null, state);
  }
  w.state = 'pact';
  // an offer the run would refuse (never dealt): the bot takes none instead of hanging on it
  for (const bad of [['zz'], [7], [], null, 'glass', [P.order[0]]]) {
    const x = abyssWorld({ seed: 'bot-policy' });
    if (Array.isArray(bad) && bad[0] === P.order[0]) take(x, P.order[0]); // … one that names a pact already taken
    x.abyss.offer = bad;
    x.state = 'pact';
    x.bot = { pacts: 'first' };
    assert.equal(G.botPact(x), null, JSON.stringify(bad));
  }
  // outside the abyss
  const n = G.createWorld({ seed: 'bot-policy', zoneIndex: 3 });
  n.bot = { pacts: 'first' };
  n.state = 'pact';
  assert.equal(G.botPact(n), null);
});

test('bot: a bot-driven abyss run never hangs on an open offer – through a warden’s death with both policies', () => {
  for (const policy of [undefined, 'none', 'first']) {
    const w = abyssWorld({ seed: 'bot-drive' });
    toGate(w, 1);
    w.bot = policy === undefined ? { abyssExit: 0 } : { abyssExit: 0, pacts: policy };
    const b = warden(w);
    const inp = { mx: 0, my: 0 };
    const picks = [];
    let offered = null;
    let at = -1;
    let i = 0;
    for (; i < 4000 && !(at >= 0 && i >= at + 300); i++) {
      if (b.e.alive) b.e.hp = 1; // the bot's own weapon ends the warden, inside a step
      if (w.state === 'pact') offered = w.abyss.offer.slice();
      const a = botAct(G, w, inp);
      assert.notEqual(a, null, `${policy}: the run goes on`);
      if (a[0] === 'k') {
        picks.push(a[1]);
        at = i;
      }
    }
    assert.ok(at >= 0, `${policy}: the warden fell and its offer was answered`);
    assert.equal(offered.length, OFFER);
    assert.deepEqual(picks, [policy === 'first' ? offered[0] : null], `${policy}: one answer`);
    assert.deepEqual(w.abyss.pacts, policy === 'first' ? [offered[0]] : []);
    assert.equal(w.abyss.offer, null);
    assert.notEqual(w.state, 'pact');
    assert.deepEqual([w.abyss.depth, w.abyss.bosses], [A.block + 1, 1], `${policy}: it plays on in the next depth`);
  }
});

// --- the cheats ---------------------------------------------------------------------------------------------------------

test('cheats: every cheat makes an abyss run a test run (abyss.dev, summary.abyssDev) – abyssPact too; a normal run gets no abyss block', () => {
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
    abyssPact: (w) => G.cheats.abyssPact(w),
  };
  // main.js binds every export of cheats.js for the debug panel and __vr: each one is in the table
  assert.deepEqual(Object.keys(G.cheats).filter((k) => typeof G.cheats[k] === 'function').sort(), Object.keys(calls).sort());
  for (const [name, call] of Object.entries(calls)) {
    const w = G.createWorld({ seed: 'cheat', characterId: 'vex', abyss: true });
    assert.equal(w.abyss.dev, false, name + ': honest before');
    assert.equal('abyssDev' in G.getRunSummary(w), false, name);
    call(w);
    assert.equal(w.abyss.dev, true, name);
    assert.equal(G.getRunSummary(w).abyssDev, true, name + ': summary.abyssDev – never online');
    const n = G.createWorld({ seed: 'cheat', zoneIndex: 3 });
    call(n);
    assert.equal(n.abyss, null, name + ': a normal run gets no abyss block');
    assert.equal(Object.keys(G.getRunSummary(n)).some((k) => k.startsWith('abyss')), false, name + ': nor an abyss key');
    assert.notEqual(n.state, 'pact', name);
  }
  // the credits a cheat banks are not the wage: the run is a test run, its wage stays what the depths paid
  const w = G.createWorld({ seed: 'cheat', characterId: 'vex', abyss: true });
  assert.equal(G.cheats.addCredits(w, 500), 500);
  assert.deepEqual([w.credits, w.abyss.wage, w.abyss.dev], [500, 0, true]);
});

test('cheats.abyssPact: the offer now and the state pact at once, in an abyss run while playing without an open offer – more pacts than wardens only there', () => {
  const w = G.createWorld({ seed: 'cheat-pact', characterId: 'vex', abyss: true });
  const s0 = streams(w);
  const mark = cloneRng(w.rngAbyss);
  const offer = G.cheats.abyssPact(w);
  assert.equal(offer.length, OFFER);
  assert.deepEqual([w.state, w.abyss.offer, w.abyss.dev], ['pact', offer, true]);
  assert.deepEqual(drain(w).filter((e) => e.type === 'abyssPact').map((e) => e.a), [OFFER]);
  for (let i = 0; i < P.offer; i++) mark.next();
  const s1 = streams(w);
  assert.deepEqual(s1.rngAbyss, streamOf(mark));
  for (const k of STREAMS) if (k !== 'rngAbyss') assert.deepEqual(s1[k], s0[k], k + ' untouched');
  // not again while it is open
  assert.equal(G.cheats.abyssPact(w), null);
  assert.deepEqual([w.state, w.abyss.offer], ['pact', offer]);
  assert.deepEqual(streams(w), s1, 'no draw');
  // taken at depth 1, no warden killed: a test run may hold more pacts than wardens
  assert.equal(G.choosePact(w, offer[0]), true);
  assert.deepEqual([w.abyss.pacts, w.abyss.bosses], [[offer[0]], 0]);
  // … up to all of them; then there is nothing to offer and the run plays on
  let guard = 0;
  while (w.abyss.pacts.length < P.order.length) {
    assert.ok(++guard < 20);
    const o = G.cheats.abyssPact(w);
    assert.equal(w.state, 'pact');
    assert.equal(G.choosePact(w, o[0]), true);
  }
  assert.equal(G.cheats.abyssPact(w), null);
  assert.deepEqual([w.state, w.abyss.offer], ['playing', null]);
  // only while playing
  for (const state of ['levelup', 'portal', 'dead', 'extracted', 'pact']) {
    const x = G.createWorld({ seed: 'cheat-pact', characterId: 'vex', abyss: true });
    x.state = state;
    const before = streams(x);
    assert.equal(G.cheats.abyssPact(x), null, state);
    assert.deepEqual([x.state, x.abyss.offer], [state, null], state);
    assert.deepEqual(streams(x), before, state + ': no draw');
  }
});

test('cheats.abyssDepth follows the 2.3 clock: 120 s a depth, 100 s from depth 11 (depthStart)', () => {
  assert.deepEqual([depthStart(1), depthStart(2), depthStart(10), depthStart(11), depthStart(12), depthStart(16)], [0, 120, 1080, 1200, 1300, 1700]);
  assert.equal(G.depthStart, depthStart, 'the facade exports it');
  const w = abyssWorld({ seed: 'clock' });
  let guard = 0;
  while (w.abyss.depth < 17) {
    assert.ok(++guard < 100);
    const ab = w.abyss;
    if (ab.gate > 0) {
      const t = w.time;
      fell(w);
      assert.equal(w.time, t, 'a warden’s death takes no time');
      assert.equal(ab.clock, depthStart(ab.depth), 'the next depth starts where the block ended');
      continue;
    }
    const d = ab.depth;
    const t0 = w.time;
    const left = depthStart(d + 1) - ab.clock;
    jump(w);
    close(w.time - t0, left, `depth ${d}: the time moves to its end`);
    close(left, d >= 11 ? 100 : 120, `depth ${d} lasts`);
    // into the gate (the clock stands at the end of the block) or to the next depth
    assert.equal(ab.clock, depthStart(d + 1), `after depth ${d}`);
    assert.deepEqual([ab.depth, ab.gate], d % A.block === 0 ? [d, d / A.block] : [d + 1, 0]);
    assert.ok(ab.clock <= w.time, 'never ahead of the run');
  }
  assert.equal(w.abyss.dev, true);
  // n depths at once stop at the gate, on the fast clock too
  const x = abyssWorld({ seed: 'clock' });
  toDepth(x, 11);
  const t0 = x.time;
  assert.equal(G.cheats.abyssDepth(x, 9), 15);
  assert.deepEqual([x.abyss.gate, x.abyss.clock], [3, 1700]);
  close(x.time - t0, 500, 'five depths of 100 s');
});

// --- the facade -----------------------------------------------------------------------------------------------------------

test('index.js: the header lists what the facade exports, and everything it lists exists', () => {
  const src = readFileSync(new URL('../src/game/index.js', import.meta.url), 'utf8');
  const lines = src.split('\n');
  const head = lines.slice(0, lines.findIndex((l) => !l.startsWith('//')));
  // an entry line: "//   name(args) → …", "//   NAME   text", "//   a / b / c   text" (continuation lines are indented deeper)
  const listed = [];
  for (const line of head) {
    const m = /^\/\/ {3}(\S.*)$/.exec(line);
    if (m === null) continue;
    const names = m[1].split(/\(| {2,}| → /)[0].split(' / ');
    for (const name of names) {
      assert.match(name, /^[A-Za-z_][\w.]*$/, `an entry name: ${JSON.stringify(name)} in ${JSON.stringify(line)}`);
      listed.push(name);
    }
  }
  assert.ok(listed.length > 30, 'the header was read: ' + listed.length);
  for (const name of listed) {
    if (name.startsWith('cheats.')) assert.equal(typeof G.cheats[name.slice(7)], 'function', `${name} is listed but no cheat`);
    else assert.ok(name in G, `${name} is listed but not exported`);
  }
  for (const name of Object.keys(G)) {
    if (name === 'cheats') assert.ok(listed.some((n) => n.startsWith('cheats.')), 'the cheats namespace');
    else assert.ok(listed.includes(name), `${name} is exported but not in the header`);
  }
  // 2.3 D: the pact API is there
  for (const name of ['choosePact', 'checkPact', 'botPact', 'depthStart', 'abyssWageMax']) assert.equal(typeof G[name], 'function', name);
  assert.equal(typeof G.cheats.abyssPact, 'function');
  assert.equal('dealPacts' in G, false, 'dealing is the simulation’s own business (bosses.js, the cheat)');
});
