// 2.3 C (PLAN-2.3.md C): the abyss pays a fixed wage and nothing else – 25 credits when the clock ends a depth (a
// block's last one when its gate opens), 100 when a warden dies, each × (1 + 0.2 × the pacts taken so far) and rounded
// per payment; no cap and no pay factor. An exit after warden 1 / 2 / 4 banks 225 / 450 / 900 without a pact (the
// user's numbers). Here: the payments and their events, the totals, the bound abyssWageMax, the run played for real
// (no coin on the field) and what getRunSummary says (game/abyss.js, world.js). That no coin, cache, chest or card
// pays beside the wage: tests/abyss-sim.test.mjs.
// Pinned on purpose: the wage 25 / 100 / 0.2, the clock and the block of 5 – nothing the lead still tunes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/config.js';
import * as G from '../src/game/index.js';
import { killEnemy } from '../src/game/combat.js';
import { abyssDepthsPaid, abyssWageMax, bankCredits, depthStart } from '../src/game/abyss.js';
import { spawnBossNow } from '../src/game/bosses.js';
import { skipDirectorEvents } from '../src/game/spawner.js';
import { abyssMods } from '../src/game/world.js';
import { ABYSS_MARKERS, hasAbyssMarker } from '../src/meta/abyss.js';

const A = CONFIG.abyss;
const W = A.wage;
const DT = 1 / 60;
const IDLE = { mx: 0, my: 0, ab: 0 };

/** An abyss world that cannot die (god mode set by hand – no cheat: the run stays an honest one, abyss.dev false). */
function abyssWorld(opts = {}) {
  const w = G.createWorld({ seed: 'abyss-wage', characterId: 'vex', abyss: true, ...opts });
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
 * `frames` steps (a level-up takes the first card, a portal is declined, a pact offer takes `pact(w)` – null: none);
 * `each(w, i)` after every step (its events still queued); `until(w)` stops early. Returns the events of every step.
 */
function play(w, frames, { input = IDLE, each = null, until = null, pact = () => null } = {}) {
  const events = [];
  let guard = 0;
  for (let i = 0; i < frames; ) {
    if (w.state === 'levelup') {
      assert.ok(++guard < 4000, 'level-up loop');
      G.applyChoice(w, 0);
      continue;
    }
    if (w.state === 'portal') {
      G.chooseExtraction(w, false);
      continue;
    }
    if (w.state === 'pact') {
      assert.equal(G.choosePact(w, pact(w)), true, 'the pact choice');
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

/** The payments among `events`: [amount, 0 depth / 1 warden]. */
const wages = (events) => events.filter((e) => e.type === 'abyssWage').map((e) => [e.a, e.b]);

/**
 * An honest walk until `wardens` wardens fell – no cheat, abyss.dev stays false: the clock is set by hand to half a
 * step before the end of each depth (the run's time with it) and the run steps over it; each warden is killed by hand
 * and its offer answered at once, as the step of a real kill does (`pact(w, offer)` → the pact to take, null: none).
 * `seen(w, payment)` after every payment ({ a, b, depth, pacts: the pacts it was paid with }). Returns the payments.
 */
function walk(w, wardens, { pact = () => null, seen = null } = {}) {
  const ab = w.abyss;
  const out = [];
  const note = (events, pacts) => {
    for (const e of events) {
      if (e.type !== 'abyssWage') continue;
      const p = { a: e.a, b: e.b, depth: ab.depth, pacts };
      assert.deepEqual([e.x, e.y, e.v, e.ref], [w.player.x, w.player.y, 0, null], 'abyssWage: at the ship, the amount in a');
      out.push(p);
      if (seen) seen(w, p);
    }
  };
  let guard = 0;
  while (ab.bosses < wardens) {
    assert.ok(++guard < 2000, 'walk loop');
    const pacts = ab.pacts.length;
    if (ab.gate > 0) {
      const b = warden(w);
      assert.ok(b, 'the gate has its warden');
      w.events.clear();
      killEnemy(w, b.e, false);
      w.enemies.sweep();
      note(drain(w), pacts);
      // the step of a real kill ends in the pact offer: answered before anything else is paid
      while (w.state === 'levelup') G.applyChoice(w, 0);
      if (ab.offer !== null) {
        G.checkPact(w);
        assert.equal(w.state, 'pact', 'the run waits for the choice');
        assert.equal(G.choosePact(w, pact(w, ab.offer.slice())), true);
      }
      continue;
    }
    w.enemies.clear(); // a quiet field: the mini-bosses would fill the slots, and the walk is about the clock
    w.time += depthStart(ab.depth + 1) - DT / 2 - ab.clock;
    ab.clock = depthStart(ab.depth + 1) - DT / 2;
    skipDirectorEvents(w);
    note(play(w, 1), pacts);
  }
  assert.equal(ab.dev, false, 'an honest walk');
  return out;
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

/** Out through the golden portal that is open → the summary. */
function exit(w) {
  const pt = w.portal;
  assert.ok(pt && pt.final, 'the golden portal is open');
  w.enemies.clear();
  w.player.x = pt.x;
  w.player.y = pt.y;
  play(w, 240, { until: (x) => x.state === 'portal' });
  assert.equal(w.state, 'portal', 'the portal asks');
  assert.equal(G.chooseExtraction(w, true), true);
  assert.equal(w.state, 'extracted');
  return G.getRunSummary(w);
}

/** The run ends in a death now (god mode off, no revive) → the summary. */
function die(w) {
  w.debug.god = false;
  w.autoRevives = 0;
  w.player.hp = 0;
  play(w, 1);
  assert.equal(w.state, 'dead');
  return G.getRunSummary(w);
}

test('wage: 25 a depth, 100 a warden, + 20 % per pact – the user’s numbers; the abyss world has no pay factor', () => {
  assert.deepEqual(W, { depth: 25, warden: 100, pact: 0.2 }, 'CONFIG.abyss.wage');
  assert.deepEqual([A.every, A.block], [120, 5]);
  assert.equal(abyssMods().pay, 1, 'no pay factor');
  const w = abyssWorld();
  assert.equal(w.mods.pay, 1);
  assert.deepEqual([w.credits, w.abyss.wage, w.abyss.pacts, w.abyss.offer], [0, 0, [], null], 'a run starts with nothing');
  // a pay or a cap in the config (2.2's knobs) counts for nothing any more
  withConfig(A, { pay: 0.5, creditCap: 40 }, () => {
    const v = abyssWorld();
    assert.equal(v.mods.pay, 1, 'CONFIG.abyss.pay is not read');
    assert.deepEqual(walk(v, 1).map((p) => [p.a, p.b]), [[25, 0], [25, 0], [25, 0], [25, 0], [25, 0], [100, 1]], 'CONFIG.abyss.creditCap neither');
    assert.equal(v.credits, 225);
  });
});

test('wage in the run: 25 when the clock ends a depth – the last one of a block when its gate opens – and 100 when its warden dies; event abyssWage (a = the amount, b = 0 depth / 1 warden); world.abyss.wage is world.credits', () => {
  const w = abyssWorld({ seed: 'wage-run' });
  const ab = w.abyss;
  // depth 1, played for real up to its end: nothing before, 25 with the step that ends it
  w.enemies.clear();
  w.time += depthStart(2) - 3 * DT - ab.clock;
  ab.clock = depthStart(2) - 3 * DT;
  skipDirectorEvents(w);
  let events = play(w, 2);
  assert.deepEqual(wages(events), [], 'not before the depth ends');
  assert.deepEqual([w.credits, ab.wage, ab.depth], [0, 0, 1]);
  events = play(w, 2);
  assert.deepEqual(wages(events), [[25, 0]], 'depth 1 ends: 25');
  const kinds = events.map((e) => e.type);
  assert.ok(kinds.indexOf('abyssWage') < kinds.indexOf('abyssDepth'), 'the wage, then the next depth');
  assert.deepEqual([w.credits, ab.wage, ab.depth], [25, 25, 2]);
  assert.deepEqual(wages(play(w, 30)), [], 'once per depth');
  // on to the end of the block: depths 2, 3, 4 – and depth 5 with the step that opens the gate
  const pays = [];
  for (let d = 2; d <= 5; d++) {
    w.enemies.clear();
    w.time += depthStart(d + 1) - DT / 2 - ab.clock;
    ab.clock = depthStart(d + 1) - DT / 2;
    skipDirectorEvents(w);
    events = play(w, 1);
    pays.push(...wages(events));
    assert.deepEqual([w.credits, ab.wage], [25 * d, 25 * d], `after depth ${d}`);
    assert.equal(abyssDepthsPaid(ab), d, `${d} depths paid`);
  }
  assert.deepEqual(pays, [[25, 0], [25, 0], [25, 0], [25, 0]]);
  assert.deepEqual([ab.depth, ab.gate], [5, 1], 'the gate is open – its depth is paid');
  const order = events.map((e) => e.type).filter((t) => t === 'abyssWage' || t === 'abyssGate' || t === 'abyssDepth');
  assert.deepEqual(order, ['abyssWage', 'abyssGate'], 'the wage with the gate, no new depth');
  // the gate pays nothing while it stands
  assert.deepEqual(wages(play(w, 120)), [], 'nothing while the warden lives');
  assert.deepEqual([w.credits, ab.wage], [125, 125]);
  // the warden dies: 100
  const b = warden(w);
  assert.ok(b);
  w.events.clear();
  killEnemy(w, b.e, false);
  events = drain(w);
  assert.deepEqual(wages(events), [[100, 1]], 'the warden: 100');
  const after = events.map((e) => e.type).filter((t) => t === 'abyssWage' || t === 'abyssDepth');
  assert.deepEqual(after, ['abyssWage', 'abyssDepth'], 'its wage, then the next depth');
  assert.deepEqual([w.credits, ab.wage, ab.depth, ab.gate, ab.bosses], [225, 225, 6, 0, 1]);
  assert.equal(abyssDepthsPaid(ab), 5);
  // a mini-boss pays nothing: no wage, no cache
  const mini = spawnBossNow(w, 'mini');
  assert.ok(mini && mini.boss === 1, 'a mini-boss');
  w.events.clear();
  killEnemy(w, mini, false);
  assert.deepEqual(wages(drain(w)), [], 'no wage for a mini-boss');
  assert.deepEqual([w.credits, ab.wage, w.miniBossKills], [225, 225, 1]);
  for (let i = 0; i < w.pickups.count; i++) assert.notEqual(w.pickups.items[i].kind, 'credit', 'and no cache');
  assert.equal(ab.dev, false);
  const s = G.getRunSummary(w);
  assert.deepEqual([s.credits, s.abyssWage, s.abyss, s.abyssBosses, 'abyssDev' in s], [225, 225, 6, 1, false]);
});

test('wage totals: an exit after warden 1 / 2 / 4 banks 225 / 450 / 900 without a pact and keeps all of it – a death keeps the run’s share; the summary carries the wage', () => {
  const keep = (credits, retention) => Math.floor((credits * Math.round(retention * 100)) / 100);
  for (const [wardens, total] of [[1, 225], [2, 450], [4, 900]]) {
    const w = abyssWorld({ seed: 'wage-total-' + wardens });
    const ab = w.abyss;
    const pays = walk(w, wardens, { seen: (x) => assert.equal(x.credits, x.abyss.wage, 'world.credits is the wage at every payment') });
    assert.deepEqual(pays.map((p) => p.a), Array.from({ length: wardens }, () => [25, 25, 25, 25, 25, 100]).flat(), `${wardens} blocks: 5 × 25 and 100 each`);
    assert.deepEqual([w.credits, ab.wage, ab.bosses, ab.depth, ab.pacts.length], [total, total, wardens, wardens * 5 + 1, 0], `after warden ${wardens}: ${total}`);
    assert.equal(total, wardens * (5 * W.depth + W.warden));
    // dead right here: the share a death keeps (the vault's bonus counts as in every run)
    const dead = G.getRunSummary(w);
    assert.equal(dead.outcome, 'dead', 'a run that has not ended reports a death');
    assert.deepEqual([dead.credits, dead.abyssWage, dead.creditsKept, dead.retention], [total, total, keep(total, CONFIG.run.deathRetention), CONFIG.run.deathRetention]);
    // out through the golden portal: all of it
    const s = exit(w);
    assert.deepEqual([s.outcome, s.credits, s.creditsKept, s.abyssWage, s.retention], ['extracted', total, total, total, 1], `the exit after warden ${wardens} banks ${total}`);
    assert.deepEqual([s.abyss, s.abyssBosses, s.abyssCap, s.abyssPacts, 'abyssDev' in s], [wardens * 5 + 1, wardens, false, [], false]);
    assert.ok(total <= abyssWageMax(wardens * 5, wardens), 'within the bound');
  }
  // a death for real, with the vault (meta.retention) – and never more than retentionMax
  for (const [vault, credits] of [[0, 225], [0.1, 225], [0.5, 450]]) {
    const w = abyssWorld({ seed: 'wage-death', meta: { retention: vault } });
    walk(w, credits === 225 ? 1 : 2);
    const retention = Math.min(CONFIG.run.retentionMax, CONFIG.run.deathRetention + vault);
    const s = die(w);
    assert.deepEqual([s.outcome, s.credits, s.abyssWage, s.retention, s.creditsKept], ['dead', credits, credits, retention, keep(credits, retention)], `a death with vault ${vault}`);
    assert.ok(s.creditsKept < credits);
  }
  // giving the run up is a death too
  const g = abyssWorld({ seed: 'wage-quit' });
  walk(g, 1);
  assert.equal(G.abandonRun(g), true);
  const q = G.getRunSummary(g);
  assert.deepEqual([q.outcome, q.abandoned, q.credits, q.creditsKept], ['dead', true, 225, keep(225, CONFIG.run.deathRetention)]);
});

test('wage with pacts: every payment × (1 + 0.2 × the pacts taken so far) – the warden’s own with the pacts taken before it – 30 / 120, 35 / 140, 40 / 160; a pact declined counts for nothing', () => {
  // a pact after every warden
  const w = abyssWorld({ seed: 'wage-pacts' });
  const taken = [];
  const pays = walk(w, 4, {
    pact: (x, offer) => {
      assert.equal(offer.length, A.pacts.offer, 'the offer');
      taken.push(offer[0]);
      return offer[0];
    },
    seen: (x, p) => {
      assert.equal(p.pacts, x.abyss.bosses - p.b, 'paid with the pacts taken so far: one per warden before this payment');
      assert.equal(p.a, Math.round((p.b === 1 ? W.warden : W.depth) * (1 + W.pact * p.pacts)), 'the payment');
      assert.equal(x.credits, x.abyss.wage);
    },
  });
  assert.deepEqual(pays.map((p) => p.a), [25, 25, 25, 25, 25, 100, 30, 30, 30, 30, 30, 120, 35, 35, 35, 35, 35, 140, 40, 40, 40, 40, 40, 160]);
  assert.deepEqual([w.credits, w.abyss.wage], [1170, 1170], '225 + 270 + 315 + 360');
  assert.deepEqual(w.abyss.pacts, taken, 'the pacts in the order they were taken');
  assert.equal(new Set(taken).size, 4, 'four different pacts');
  const s = G.getRunSummary(w);
  assert.deepEqual([s.credits, s.abyssWage, s.abyssPacts, s.abyssBosses], [1170, 1170, taken, 4]);
  // declined after warden 1, taken after warden 2: block 2 pays as block 1, block 3 with one pact
  const v = abyssWorld({ seed: 'wage-pacts-late' });
  const late = walk(v, 3, { pact: (x, offer) => (x.abyss.bosses === 2 ? offer[1] : null) });
  assert.deepEqual(late.map((p) => p.a), [25, 25, 25, 25, 25, 100, 25, 25, 25, 25, 25, 100, 30, 30, 30, 30, 30, 120]);
  assert.deepEqual([v.credits, v.abyss.pacts.length], [720, 1]);
  // every pact there is: the wage grows with each – and stops with the last one
  const all = A.pacts.order.length;
  const u = abyssWorld({ seed: 'wage-pacts-all' });
  const every = walk(u, all + 2, { pact: (x, offer) => offer[0] });
  assert.equal(u.abyss.pacts.length, all, 'every pact taken');
  assert.deepEqual(u.abyss.pacts.slice().sort(), A.pacts.order.slice().sort());
  const byBlock = (list, i) => list.slice(i * 6, i * 6 + 6).map((p) => p.a);
  for (let i = 0; i < all + 2; i++) {
    const n = Math.min(i, all);
    assert.deepEqual(byBlock(every, i), [...Array(5).fill(Math.round(25 * (1 + 0.2 * n))), Math.round(100 * (1 + 0.2 * n))], `block ${i + 1}: with ${n} pacts`);
  }
  assert.equal(u.credits, u.abyss.wage);
});

test('wage rounding: each payment is rounded on its own (Math.round) – never the sum, never down', () => {
  /** The payments of blocks 1 and 2 with one pact after warden 1, at pact bonus `bonus`. */
  const blocks = (bonus) =>
    withConfig(W, { pact: bonus }, () => {
      const w = abyssWorld({ seed: 'wage-round' });
      const pays = walk(w, 2, { pact: (x, offer) => offer[0] }).map((p) => p.a);
      assert.equal(w.credits, pays.reduce((a, b) => a + b, 0), 'world.credits: the sum of the payments');
      assert.equal(w.credits, w.abyss.wage);
      assert.ok(w.credits <= abyssWageMax(10, 2), 'within the bound at this bonus');
      return pays.slice(6);
    });
  // 25 × 1.15 = 28.75 → 29 each (the sum rounded would be 144, not 145); 100 × 1.15 → 115
  assert.deepEqual(blocks(0.15), [29, 29, 29, 29, 29, 115]);
  // 25 × 1.1 = 27.5 → 28: rounded, not cut
  assert.deepEqual(blocks(0.1), [28, 28, 28, 28, 28, 110]);
  // 25 × 1.33 = 33.25 → 33; 100 × 1.33 → 133
  assert.deepEqual(blocks(0.33), [33, 33, 33, 33, 33, 133]);
  // no bonus: a pact changes nothing
  assert.deepEqual(blocks(0), [25, 25, 25, 25, 25, 100]);
  assert.equal(W.pact, 0.2, 'put back');
  // other base wages: read where they are paid
  withConfig(W, { depth: 7, warden: 31 }, () => {
    const w = abyssWorld({ seed: 'wage-base' });
    assert.deepEqual(walk(w, 1).map((p) => p.a), [7, 7, 7, 7, 7, 31]);
    assert.equal(w.credits, 66);
  });
});

test('abyssWageMax: depths × round(25 × m) + wardens × round(100 × m) with m = 1 + 0.2 × wardens – no honest run beats it, whatever pacts it takes; NaN for anything but whole numbers ≥ 0', () => {
  assert.equal(G.abyssWageMax, abyssWageMax, 'the facade exports the bound');
  for (let d = 0; d <= 60; d++) {
    for (let b = 0; b <= 12; b++) {
      const m = 1 + 0.2 * b;
      assert.equal(abyssWageMax(d, b), d * Math.round(25 * m) + b * Math.round(100 * m), `${d} depths, ${b} wardens`);
      assert.ok(abyssWageMax(d + 1, b) >= abyssWageMax(d, b) && abyssWageMax(d, b + 1) >= abyssWageMax(d, b), 'never falls');
      // without a pact the run banks d × 25 + b × 100: within the bound, and exactly it while no warden fell
      assert.ok(d * 25 + b * 100 <= abyssWageMax(d, b));
    }
    assert.equal(abyssWageMax(d, 0), d * 25);
  }
  assert.deepEqual([abyssWageMax(0, 0), abyssWageMax(5, 0), abyssWageMax(5, 1), abyssWageMax(10, 2), abyssWageMax(20, 4)], [0, 125, 270, 630, 1620]);
  for (const [d, b] of [[-1, 0], [0, -1], [1.5, 0], [0, 0.5], ['5', 1], [5, '1'], [NaN, 0], [0, NaN], [Infinity, 1], [1, Infinity], [undefined, undefined], [null, 0], [5, null], [[5], 1]]) {
    assert.ok(Number.isNaN(abyssWageMax(d, b)), `${String(d)} / ${String(b)}: NaN`);
  }
  // the walks that bank the most: a pact after every warden, as early as it can be – at every payment within the bound
  let checked = 0;
  const inBound = (x) => {
    const ab = x.abyss;
    const max = abyssWageMax(abyssDepthsPaid(ab), ab.bosses);
    assert.ok(ab.wage <= max, `depth ${ab.depth}, ${ab.bosses} wardens, ${ab.pacts.length} pacts: ${ab.wage} ≤ ${max}`);
    assert.equal(x.credits, ab.wage);
    checked++;
  };
  const greedy = abyssWorld({ seed: 'wage-max' });
  walk(greedy, A.pacts.order.length + 3, { pact: (x, offer) => offer[0], seen: inBound });
  const plain = abyssWorld({ seed: 'wage-max-plain' });
  walk(plain, 6, { seen: inBound });
  assert.ok(checked > 80);
  // the bound follows the wage it bounds
  withConfig(W, { depth: 10, warden: 40, pact: 0.5 }, () => {
    assert.equal(abyssWageMax(5, 2), 5 * 20 + 2 * 80);
    const w = abyssWorld({ seed: 'wage-max-other' });
    walk(w, 4, { pact: (x, offer) => offer[0], seen: inBound });
  });
});

test('wage without a cap: seven wardens without a pact bank 1575, every payment in full – 2.2’s 600 stops nothing, and bankCredits banks whatever is real', () => {
  const w = abyssWorld({ seed: 'wage-nocap' });
  const pays = walk(w, 7);
  assert.equal(pays.length, 42);
  assert.ok(pays.every((p) => p.a === (p.b === 1 ? 100 : 25)), 'every payment in full');
  assert.deepEqual([w.credits, w.abyss.wage, w.abyss.depth], [1575, 1575, 36]);
  const s = G.getRunSummary(w);
  assert.deepEqual([s.credits, s.abyssWage, s.abyssCap], [1575, 1575, false], 'abyssCap stays false: there is no cap');
  assert.equal('cap' in w.abyss || 'capHit' in w.abyss, false, 'no cap in the run’s state');
  // bankCredits itself: no ceiling in the abyss
  const v = abyssWorld();
  assert.equal(bankCredits(v, 250000), 250000);
  assert.equal(bankCredits(v, 1), 1);
  assert.equal(v.credits, 250001);
  assert.equal(drain(v).some((e) => e.type === 'abyssCap'), false, 'no abyssCap event any more');
});

/** The live pickups of `kind`. */
function pickups(w, kind) {
  let n = 0;
  for (let i = 0; i < w.pickups.count; i++) if (w.pickups.items[i].alive && w.pickups.items[i].kind === kind) n++;
  return n;
}

test('wage, played: the first depths for real – kills, crystals, level-ups, a mini-boss and its chest – bank the wage and not a credit more; no coin ever lies on the field, where the same seed in a zone-4 run drops them', () => {
  const steer = (i) => ({ mx: Math.cos(i / 70), my: Math.sin(i / 45), ab: 0 });
  const SECONDS = 250; // two depths and ten seconds: past the credit flow's start, the first elites and the mini-boss of depth 2
  const w = abyssWorld({ seed: 'wage-played' });
  let coins = 0;
  let chests = 0;
  let cards = 0;
  let i = 0;
  const events = [];
  while (i < SECONDS * 60) {
    if (w.state === 'levelup') {
      if (w.levelChoices.some((c) => c.kind === 'credits')) cards++;
      G.applyChoice(w, 0);
      continue;
    }
    assert.equal(w.state, 'playing');
    // the mini-boss of depth 2 falls at once: its chest lies there, and the ship flies to it
    for (const b of bosses(w)) killEnemy(w, b.e, false);
    let input = steer(i);
    for (let k = 0; k < w.pickups.count; k++) {
      const pk = w.pickups.items[k];
      if (!pk.alive || pk.kind !== 'chest') continue;
      const dx = pk.x - w.player.x;
      const dy = pk.y - w.player.y;
      const d = Math.hypot(dx, dy) || 1;
      input = { mx: dx / d, my: dy / d, ab: 0 };
    }
    G.stepWorld(w, DT, input);
    coins += pickups(w, 'credit');
    for (const e of drain(w)) {
      if (e.type === 'chest') chests++;
      if (e.type === 'credit' || e.type === 'abyssWage' || e.type === 'chest') events.push(e);
    }
    assert.equal(w.credits, w.abyss.wage, 'world.credits is the wage in every step');
    i++;
  }
  assert.equal(w.abyss.dev, false, 'an honest run');
  // (loose on purpose: how many fall and how fast the ship levels is the tuning of CONFIG.abyss.curve)
  assert.ok(w.kills > 30, `a real fight: ${w.kills} kills`);
  assert.ok(w.level > 2, `level ${w.level}`);
  assert.ok(chests >= 1 && w.chestsOpened >= 1, 'the mini-boss’s chest was opened');
  assert.equal(w.abyss.depth, 3);
  assert.deepEqual(wages(events), [[25, 0], [25, 0]], 'two depths: two payments');
  assert.deepEqual(events.filter((e) => e.type === 'chest').map((e) => e.v), Array(chests).fill(0), 'a chest banks nothing');
  assert.equal(events.some((e) => e.type === 'credit'), false, 'no coin was ever collected');
  assert.equal(coins, 0, 'no coin ever lay on the field');
  assert.equal(cards, 0, 'no credit card was ever offered');
  assert.deepEqual([w.credits, w.abyss.wage, w.payCarry, w.creditFlowPaid >= 0], [50, 50, 0, true]);
  const s = G.getRunSummary(w);
  assert.deepEqual([s.credits, s.abyssWage, s.abyss, 'abyssDev' in s], [50, 50, 3, false]);
  // the control: the same seed and steering in ION-STURM pays by coins – this test would see them
  const z = G.createWorld({ seed: 'wage-played', characterId: 'vex', zoneIndex: 3 });
  z.debug.god = true;
  let zc = 0;
  let zi = 0;
  while (zi < SECONDS * 60) {
    if (z.state === 'levelup') {
      G.applyChoice(z, 0);
      continue;
    }
    if (z.state === 'portal') {
      G.chooseExtraction(z, false);
      continue;
    }
    G.stepWorld(z, DT, steer(zi));
    zc += pickups(z, 'credit');
    z.events.clear();
    zi++;
  }
  assert.ok(zc > 0 && z.credits > 0, `the zone-4 run dropped coins (${z.credits} credits)`);
});

test('summary: an abyss run carries its markers – abyss, abyssBosses, abyssCap (always false), abyssDev only in a test run – with abyssWage and abyssPacts; never a relic, a week or mutators, whatever was passed and whichever pact was taken', () => {
  const plain = Object.keys(G.getRunSummary(G.createWorld({ seed: 'summary', zoneIndex: 3 })));
  assert.equal(plain.some((k) => k.startsWith('abyss') || k === 'relic' || k === 'weekly' || k === 'mutators' || k === 'depth'), false, 'a zone run: no abyss key');
  assert.equal(hasAbyssMarker(G.getRunSummary(G.createWorld({ seed: 'summary', zoneIndex: 3 }))), false);
  const NEW = ['abyss', 'abyssBosses', 'abyssCap', 'abyssWage', 'abyssPacts'];
  // a fresh one – started with everything an abyss run does not know
  const w = abyssWorld({ seed: 'summary', relic: 'glass', daily: true, heat: 5, weekly: { week: '2026-12-07', mutators: ['elite'], pay: 1 } });
  assert.deepEqual([w.rules, w.weekly, w.daily, w.heat], [null, null, false, 0]);
  let s = G.getRunSummary(w);
  assert.deepEqual(Object.keys(s), [...plain, ...NEW], 'the keys of a zone run and the abyss’s five');
  assert.deepEqual([s.abyss, s.abyssBosses, s.abyssCap, s.abyssWage, s.abyssPacts], [1, 0, false, 0, []]);
  assert.deepEqual([s.zoneIndex, s.heat, s.daily, s.bossKilled, s.zoneCleared], [G.ABYSS_ZONE, 0, false, false, false]);
  assert.equal(hasAbyssMarker(s), true, 'marked as an abyss run (meta/abyss.js)');
  // the markers of the meta layer: the four the simulation writes, and the depth of a submitted run
  assert.deepEqual(ABYSS_MARKERS.slice(), ['abyss', 'abyssBosses', 'abyssCap', 'abyssDev', 'depth']);
  assert.deepEqual(ABYSS_MARKERS.filter((k) => k in s), ['abyss', 'abyssBosses', 'abyssCap'], 'an honest run: no abyssDev, and depth is the judge’s field');
  // after two wardens, with the pacts Glasherz and Stille – ids that are relic ids too
  assert.ok(CONFIG.relics.glass && A.pacts.glass, 'glass: a relic and a pact');
  const want = ['glass', A.pacts.order.find((id) => id !== 'glass')];
  walk(w, 2, {
    pact: (x, offer) => {
      const id = want[x.abyss.pacts.length];
      // the offer is drawn: the pact wanted is put on it by hand (the test is about the summary, not the draw)
      if (!offer.includes(id)) x.abyss.offer[0] = id;
      return id;
    },
  });
  s = G.getRunSummary(w);
  assert.deepEqual(Object.keys(s), [...plain, ...NEW], 'the same keys');
  assert.deepEqual([s.abyss, s.abyssBosses, s.abyssCap, s.abyssWage, s.abyssPacts], [11, 2, false, 225 + 5 * 30 + 120, want]);
  assert.equal('relic' in s || 'weekly' in s || 'mutators' in s || 'abyssDev' in s || 'depth' in s, false, 'no relic, no week – the pact Glasherz is no relic');
  assert.equal(w.rules, null, 'a pact never becomes world.rules');
  assert.deepEqual([s.bossKilled, s.zoneCleared, s.credits], [true, true, s.abyssWage]);
  // abyssPacts is a copy
  s.abyssPacts.push('rush');
  assert.deepEqual(w.abyss.pacts, want);
  assert.deepEqual(G.getRunSummary(w).abyssPacts, want);
  // a test run: abyssDev true, the other markers as before
  const dev = abyssWorld({ seed: 'summary', abyss: { dev: true } });
  let d = G.getRunSummary(dev);
  assert.deepEqual(Object.keys(d), [...plain, ...NEW, 'abyssDev']);
  assert.deepEqual([d.abyssDev, d.abyssCap, d.abyssWage, d.abyssPacts], [true, false, 0, []]);
  G.cheats.addCredits(w, 1000);
  d = G.getRunSummary(w);
  assert.deepEqual([d.abyssDev, d.abyssCap, d.credits, d.abyssWage], [true, false, s.credits + 1000, s.abyssWage], 'the debug panel: a test run – its credits are no wage, and still no cap');
  // the extracted and the dead summary carry the same abyss fields
  const out = exit(abyssWalked(1));
  assert.deepEqual([out.outcome, out.abyss, out.abyssBosses, out.abyssCap, out.abyssWage, out.abyssPacts, out.extractedAt !== null], ['extracted', 6, 1, false, 225, [], true]);
  const dead = die(abyssWalked(1));
  assert.deepEqual([dead.outcome, dead.abyss, dead.abyssBosses, dead.abyssCap, dead.abyssWage, dead.abyssPacts], ['dead', 6, 1, false, 225, []]);
  assert.deepEqual(Object.keys(dead), Object.keys(out));
});

/** A fresh honest run after `wardens` wardens, no pact. */
function abyssWalked(wardens) {
  const w = abyssWorld({ seed: 'walked-' + wardens });
  walk(w, wardens);
  return w;
}
