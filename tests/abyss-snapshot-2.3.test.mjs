// 2.3 (PLAN-2.3.md B, C, D): run snapshots across the update. restoreWorld never continues a snapshot of another game
// version (as before every update: the shell books the kept run from its saved summary), so no run kept by 2.2.0 is
// continued by 2.3 – also no abyss run of the old rules. What the fixtures of the released 2.2.0 prove here
// (tests/fixtures/snapshots-2.2.0.json, written by 2.2.0's own code: tools/make-snapshot-fixtures-2.2.mjs): stamped as
// this version, a zone run, relic runs and a weekly run of 2.2.0 play on exactly as 2.2.0 played them – 2.3 changed
// nothing outside the abyss; and a 2.2.0 abyss block is refused even then (a cap and coins 2.3 no longer knows).
// And the 2.3 block: honest runs with a wage and pacts restore at every stage and play on as the unsaved run; a forged
// wage, pact list, offer, pack flag or crack timer restores to null.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CONFIG } from '../src/config.js';
import * as G from '../src/game/index.js';
import { killEnemy } from '../src/game/combat.js';
import { DT, runScript, fingerprint, fingerprintHash } from './snapshot-drive.mjs';

const FX = JSON.parse(readFileSync(new URL('./fixtures/snapshots-2.2.0.json', import.meta.url), 'utf8'));
const A = CONFIG.abyss;
const plain = (v) => JSON.parse(JSON.stringify(v));
const at = (w) => ({ state: w.state, tick: w.tick, time: w.time, kills: w.kills, level: w.level, credits: w.credits });
/** The snapshot as if this version had written it (restoreWorld refuses every other game version). */
const stamped = (snap) => ({ ...plain(snap), game: CONFIG.version });

test('snapshots of 2.2.0: no run kept by another version is continued – and stamped as this version a zone run, three relic runs and a weekly run of 2.2.0 play on exactly as 2.2.0 played them', () => {
  assert.equal(FX.version, '2.2.0');
  const runs = FX.snapshots.filter((s) => s.kind !== 'abyss');
  assert.deepEqual(runs.map((s) => s.kind).sort(), ['relic', 'relic', 'relic', 'weekly', 'zone']);
  for (const fx of runs) {
    assert.equal(fx.snap.game, '2.2.0', fx.name + ': written by 2.2.0');
    assert.ok(G.restoreWorld(plain(fx.snap)) === null, fx.name + ': another game version is never continued');
    const w = G.restoreWorld(stamped(fx.snap));
    assert.ok(w !== null, fx.name + ': restores once stamped');
    assert.deepEqual(at(w), fx.at, fx.name + ': where 2.2.0 left it');
    assert.equal(w.abyss, null, fx.name + ': no abyss run');
    assert.equal(runScript(G, w, FX.steps, FX.lead), FX.steps, fx.name + ': plays on');
    const { hash, ...after } = fx.after;
    assert.deepEqual(at(w), after, fx.name + ': the same run ' + FX.steps + ' actions later');
    assert.equal(fingerprintHash(G, w), hash, fx.name + ': the same fingerprint as 2.2.0’s own run');
  }
});

test('snapshots of 2.2.0: an abyss run kept by 2.2.0 does not come back – by its version, and stamped as this version by its block (the old abyss is replaced)', () => {
  const fx = FX.snapshots.find((s) => s.kind === 'abyss');
  assert.ok(fx && fx.snap.game === '2.2.0', 'the 2.2.0 abyss snapshot');
  const W = fx.snap.objs[fx.snap.root[0]];
  const ab = fx.snap.objs[W.abyss[0]];
  assert.ok('cap' in ab && 'capHit' in ab && !('wage' in ab), 'its block is 2.2’s: a cap, no wage');
  assert.ok(W.credits > 0, 'it banked coins');
  assert.ok(G.restoreWorld(plain(fx.snap)) === null, 'another game version');
  assert.ok(G.restoreWorld(stamped(fx.snap)) === null, 'a 2.2 abyss block');
});

/** An honest abyss world in god mode (the tests drive the clock, not the fight). */
function abyssWorld(seed) {
  const w = G.createWorld({ seed, characterId: 'vex', abyss: true });
  w.debug.god = true;
  return w;
}

/** The live warden's slot, or null. */
function warden(w) {
  return w.bossState.slots.find((s) => s.kind === 2 && s.e !== null && s.e.alive && s.e.id === s.id) ?? null;
}

/**
 * Plays an honest run on the real clock (no cheat: abyss.dev stays false) until `until(w)`: the horde is killed every
 * second so the fight never matters, a warden as soon as it stands, a pact answered with `pick(offer)`.
 */
function playTo(w, until, pick = () => null) {
  let guard = 0;
  while (!until(w)) {
    assert.ok(++guard < 400000, 'playTo loop');
    if (w.state === 'levelup') G.applyChoice(w, 0);
    else if (w.state === 'portal') G.chooseExtraction(w, false);
    else if (w.state === 'pact') assert.equal(G.choosePact(w, pick(w.abyss.offer)), true);
    else {
      assert.equal(w.state, 'playing');
      G.stepWorld(w, DT, { mx: 0, my: 0 });
      if (w.tick % 60 === 0) {
        for (let i = 0; i < w.enemies.count; i++) {
          const e = w.enemies.items[i];
          if (e.alive) killEnemy(w, e, false);
        }
      }
      w.events.clear();
    }
  }
  return w;
}

test('snapshots of 2.3: an honest abyss run restores at every stage – in a depth, in a gate, with the pact offer open, with pacts taken – and plays on as the unsaved run; the wage is all it banked', () => {
  const stages = {
    'depth 2': (w) => w.abyss.depth === 2 && w.abyss.clock > G.depthStart(2) + 3,
    'gate 1': (w) => w.abyss.gate === 1 && warden(w) !== null,
    'pact offer': (w) => w.state === 'pact',
    'depth 6 with a pact': (w) => w.abyss.depth === 6 && w.abyss.offer === null && w.abyss.clock > G.depthStart(6) + 3,
  };
  for (const [name, until] of Object.entries(stages)) {
    const w = playTo(abyssWorld('snap23'), until, (offer) => offer[0]);
    assert.equal(w.abyss.dev, false, name + ': an honest run');
    assert.equal(w.credits, w.abyss.wage, name + ': the wage is all it banked');
    const snap = plain(G.snapshotWorld(w));
    const r = G.restoreWorld(plain(snap));
    assert.ok(r !== null, name + ': restores');
    assert.equal(G.worldDigest(r), G.worldDigest(w), name + ': the same world');
    assert.deepEqual([r.abyss.pacts, r.abyss.offer], [w.abyss.pacts, w.abyss.offer], name);
    assert.ok(r.abyss.pacts !== w.abyss.pacts, name + ': its own pact list');
    if (name === 'pact offer') {
      assert.deepEqual([r.state, r.abyss.offer.length], ['pact', A.pacts.offer]);
      assert.equal(r.abyss.bosses, 1);
    }
    if (name === 'depth 6 with a pact') assert.equal(r.abyss.pacts.length, 1, 'the pact of warden 1');
    for (const x of [w, r]) assert.equal(runScript(G, x, 600, 0), 600, name + ': plays on');
    assert.equal(fingerprint(G, r), fingerprint(G, w), name + ': the same run 600 actions later');
  }
});

/** The snapshot data with `edit(world entry, objs, abyss entry)` applied. */
function forged(data, edit) {
  const d = plain(data);
  const W = d.objs[d.root[0]];
  edit(W, d.objs, d.objs[W.abyss[0]]);
  return d;
}

test('snapshots of 2.3: a forged wage, pact list, offer, pack flag or crack timer restores to null – the saved lists are never a live CONFIG array', () => {
  // an honest run in depth 6 with warden 1's pact taken, and one waiting at its offer
  const taken = playTo(abyssWorld('forge23'), (w) => w.abyss.depth === 6 && w.abyss.offer === null && w.abyss.clock > G.depthStart(6) + 3, (offer) => offer[0]);
  const open = playTo(abyssWorld('forge23'), (w) => w.state === 'pact');
  const T = plain(G.snapshotWorld(taken));
  const O = plain(G.snapshotWorld(open));
  assert.ok(G.restoreWorld(plain(T)) !== null && G.restoreWorld(plain(O)) !== null, 'the honest ones restore');
  const list = (o, ...ids) => { o.push(['A', ...ids]); return [o.length - 1]; };
  const live = (o, ...path) => { o.push(['C', ...path]); return [o.length - 1]; };
  const mine = taken.abyss.pacts[0];
  const other = A.pacts.order.find((id) => id !== mine);
  const paid = taken.abyss.wage;
  // the wage is checked against its bounds (which wardens' pacts were taken is not saved): five depths and a warden
  const least = 5 * A.wage.depth + A.wage.warden;
  const most = G.abyssWageMax(5, 1);
  assert.ok(paid >= least && paid <= most, 'the honest wage lies within its bounds');
  const onTaken = {
    'wage a fraction': (W, o, ab) => { ab.wage = paid + 0.5; W.credits = paid + 0.5; },
    'wage negative': (W, o, ab) => { ab.wage = -25; W.credits = -25; },
    'wage not a number': (W, o, ab) => { ab.wage = String(paid); },
    'more banked than the wage': (W) => { W.credits = paid + 100; },
    'less banked than the wage': (W) => { W.credits = paid - 25; },
    'a wage no pact pays': (W, o, ab) => { ab.wage = most + 1; W.credits = most + 1; },
    'a wage below what the depths and the warden paid': (W, o, ab) => { ab.wage = least - 1; W.credits = least - 1; },
    'pacts no list': (W, o, ab) => { ab.pacts = null; },
    'an unknown pact': (W, o, ab) => { ab.pacts = list(o, 'solo'); },
    'a pact twice': (W, o, ab) => { ab.pacts = list(o, mine, mine); },
    'more pacts than wardens': (W, o, ab) => { ab.pacts = list(o, mine, other); },
    'an offer of a pact taken': (W, o, ab) => { ab.offer = list(o, mine); },
    'an offer with no pact left to take': (W, o, ab) => { ab.offer = list(o, other); },
    'the pack due before its depth': (W, o, ab) => { ab.packDue = true; },
    'the pack flag no boolean': (W, o, ab) => { ab.packDue = 1; },
    'crack timer 0': (W, o, ab) => { ab.crackT = 0; },
    'crack timer over its interval': (W, o, ab) => { ab.crackT = A.loads.cracks.every + 1; },
    'crack timer no number': (W, o, ab) => { ab.crackT = null; },
    'state pact without an offer': (W) => { W.state = 'pact'; },
    'a key of 2.2 (cap)': (W, o, ab) => { ab.cap = 600; },
    'a missing key (wage)': (W, o, ab) => { delete ab.wage; },
  };
  const onOpen = {
    'an offer of an unknown pact': (W, o, ab) => { ab.offer = list(o, 'solo'); },
    'an offer of one pact twice': (W, o, ab) => { ab.offer = list(o, other, other); },
    'an offer longer than CONFIG.abyss.pacts.offer': (W, o, ab) => { ab.offer = list(o, ...A.pacts.order.slice(0, A.pacts.offer + 1)); },
    'an empty offer': (W, o, ab) => { ab.offer = list(o); },
    'no offer in state pact': (W, o, ab) => { ab.offer = null; },
    'the offer open in a level-up': (W) => { W.state = 'levelup'; },
  };
  assert.ok(taken.abyss.depth < A.loads.elite.from, 'depth 6 is before the elite pack');
  // identity, not assert.equal: a failing equal printed the whole restored world
  for (const [name, edit] of Object.entries(onTaken)) assert.ok(G.restoreWorld(forged(T, edit)) === null, name);
  for (const [name, edit] of Object.entries(onOpen)) assert.ok(G.restoreWorld(forged(O, edit)) === null, name);
  // controls: the forging itself breaks nothing – the same lists written anew restore
  assert.ok(G.restoreWorld(forged(T, (W, o, ab) => { ab.pacts = list(o, mine); })) !== null, 'control: the same pact list');
  assert.ok(G.restoreWorld(forged(O, (W, o, ab) => { ab.offer = list(o, ...open.abyss.offer); })) !== null, 'control: the same offer');
  // a list that points into the live CONFIG (a hand-made save): the restored run owns a copy, the config stays as it is
  const order = A.pacts.order.slice();
  const dev = plain(G.snapshotWorld(taken));
  const aliased = forged(dev, (W, o, ab) => { ab.dev = true; ab.pacts = live(o, 'abyss', 'pacts', 'order'); });
  const r = G.restoreWorld(aliased);
  if (r !== null) {
    assert.ok(r.abyss.pacts !== A.pacts.order, 'never the live array');
    r.abyss.pacts.push('x');
    r.abyss.pacts.length = 0;
  }
  assert.deepEqual(A.pacts.order, order, 'CONFIG.abyss.pacts.order is untouched');
});
