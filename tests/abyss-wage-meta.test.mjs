// 2.3 C DER ABGRUND, the wage's meta side (2.3-BDC brief §2): an abyss run earns its fixed wage and nothing else –
// CONFIG.abyss.wage.depth per depth survived and wage.warden per warden, each × (1 + wage.pact × the pacts taken so far).
// The simulation pays it (game/abyss.js payWage; tests/abyss-sim.test.mjs). Here the second line of defence:
// meta/abyss.js abyssKeepMax – the most a run of that depth and those wardens can have earned – is all that
// progression.applyRunResult ever books for a summary with an abyss marker, in place of 2.2's cap of 600. Plus what
// stays as for every run (the death's share, the booster, CREDITS VERDOPPELN), what an abyss run never touches (heat,
// zone records, unlocks, relics), what did not change (recordAbyss, the menu's best depth, the titles and frames at
// depth 5 / 10 / 15 / 20 / 25) and the helpers behind the results card (abyssWageOf, abyssPactsOf, pactMarks,
// views.abyssWageText). Only the user's decisions are pinned (the wage 25 / 100 / 0.2, the pacts' ids and names, the
// depths of the titles and frames); every tuned number is read from CONFIG.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/config.js';
import * as G from '../src/game/index.js';
import { abyssBossDown, abyssEndDepth, abyssWageMax } from '../src/game/abyss.js';
import { checkPact, dealPacts } from '../src/game/pacts.js';
import { defaultProfile, normalizeProfile } from '../src/meta/profile.js';
import { ABYSS_MARKERS, abyssFrame, abyssKeepMax, abyssPactsOf, abyssTitle, abyssWageOf, hasAbyssMarker, pactMarks } from '../src/meta/abyss.js';
import { applyAdDouble, applyRunResult } from '../src/meta/progression.js';
import { computeMetaBonuses, deathRetention } from '../src/meta/shop.js';
import { abyssResultModel, abyssWageText, menuModel } from '../src/meta/views.js';

const DAY = 86400000;
const NOW = Date.UTC(2026, 11, 10, 12);
const WAGE = CONFIG.abyss.wage;
const BLOCK = CONFIG.abyss.block;
const PACTS = CONFIG.abyss.pacts;
const clone = (v) => JSON.parse(JSON.stringify(v));
const wardensAt = (depth) => Math.floor((depth - 1) / BLOCK);
/** The credits a result brings beside the run's own: the missions it completed (every achievement of the saves here pays none). */
const onTop = (r) => r.missions.reduce((a, m) => a + m.reward, 0);

/** The test's own sum of the bound: every depth and warden paid at one pact per warden. */
function bound(depth, bosses = wardensAt(depth)) {
  const m = 1 + WAGE.pact * bosses;
  return depth * Math.round(WAGE.depth * m) + bosses * Math.round(WAGE.warden * m);
}

/** A save that beat every zone boss (the abyss is open), at heat 6; every achievement but the abyss ones is unlocked. */
function opened(over = {}) {
  const p = defaultProfile(NOW - DAY);
  p.zonesUnlocked = CONFIG.zones.length;
  p.zoneBest = CONFIG.zones.map((z, i) => ({ time: 300 + i, credits: 200 + i, cleared: true, extractions: 2, extractHeat: 3 }));
  p.selected.zone = 3;
  p.heat = 6;
  p.bestHeat = 7;
  p.credits = 1000;
  for (const a of CONFIG.achievements) if (a.stat !== 'abyssDepth') p.achievements[a.id] = NOW - DAY;
  return normalizeProfile(clone(Object.assign(p, over)), { now: NOW });
}

let seq = 0;
/** An abyss summary by hand, as game/world.js getRunSummary writes it – an exit by default (everything kept). */
function abyssRun(depth, over = {}) {
  return {
    runId: 'wage-' + ++seq,
    outcome: 'extracted',
    retention: 1,
    credits: 0,
    creditsKept: 0,
    time: 100 * depth,
    kills: 400 * depth,
    level: 10 + depth,
    heat: 0,
    zoneIndex: 3,
    characterId: 'vex',
    seed: 'wage-seed-' + seq,
    daily: false,
    bossKilled: depth > BLOCK,
    zoneCleared: depth > BLOCK,
    miniBossKills: 0,
    portalsOpened: 0,
    chestsOpened: 0,
    abandoned: false,
    abyss: depth,
    abyssBosses: wardensAt(depth),
    abyssCap: false,
    abyssWage: 0,
    abyssPacts: [],
    ...over,
  };
}
/** The same with `n` credits earned and kept, and counted as the wage. */
const paid = (depth, n, over = {}) => abyssRun(depth, { credits: n, creditsKept: n, abyssWage: n, ...over });

/** A normal ION-STURM run with the same shape – what „as for every run“ is compared with. */
function zoneRun(over = {}) {
  return {
    runId: 'zone-' + ++seq,
    outcome: 'extracted',
    retention: 1,
    credits: 0,
    creditsKept: 0,
    time: 900,
    kills: 4000,
    level: 30,
    heat: 6,
    zoneIndex: 3,
    characterId: 'vex',
    seed: 'zone-seed-' + seq,
    daily: false,
    bossKilled: false,
    zoneCleared: false,
    miniBossKills: 0,
    portalsOpened: 1,
    chestsOpened: 0,
    abandoned: false,
    ...over,
  };
}

/**
 * An abyss run of the real simulation, walked instead of played: every depth ends through abyss.abyssEndDepth (the
 * clock's own step), every warden falls through abyssBossDown, and the pacts are dealt and chosen the way bosses.js
 * and main.js do it – so every credit is paid by the sim's own payWage. It stops at `depth`, with gate: true in that
 * depth's gate (the warden alive: a multiple of the block). take(warden, offer) → the pact to take, or null.
 */
function simRun(depth, { gate = false, take = () => null, meta = null } = {}) {
  const w = G.createWorld({ seed: 'wage-sim-' + ++seq, abyss: true, meta });
  const ab = w.abyss;
  for (let guard = 0; ; guard++) {
    assert.ok(guard < 5000, 'the walk ends');
    if (ab.gate > 0) {
      if (ab.depth === depth && gate) break;
      assert.equal(abyssBossDown(w), true);
      const offer = dealPacts(w);
      if (offer !== null) {
        assert.equal(checkPact(w), true, 'the run waits for the choice');
        assert.equal(G.choosePact(w, take(ab.bosses, offer)), true);
      }
    } else {
      if (ab.depth === depth && !gate) break;
      assert.equal(abyssEndDepth(w), true);
    }
  }
  return w;
}
/** The run's summary: an exit through the golden portal, or a death. */
function simSummary(w, exit) {
  w.state = exit ? 'extracted' : 'dead';
  return { ...G.getRunSummary(w), runId: 'wage-sim-run-' + ++seq };
}

// --- the numbers ----------------------------------------------------------------------------------------------------

test('wage 2.3 C: the user’s numbers – 25 a depth, 100 a warden, +20 % a pact; an exit after warden 1 / 2 / 4 without a pact banks 225 / 450 / 900, more than 2.2’s cap of 600', () => {
  assert.deepEqual(WAGE, { depth: 25, warden: 100, pact: 0.2 });
  assert.equal(CONFIG.abyss.creditCap, undefined, '2.2’s cap is gone from the config');
  assert.equal(CONFIG.abyss.pay, undefined, '2.2’s pay factor too');
  for (const [wardens, want] of [[1, 225], [2, 450], [4, 900]]) {
    const w = simRun(wardens * BLOCK + 1);
    const s = simSummary(w, true);
    assert.deepEqual([s.abyss, s.abyssBosses, s.abyssWage, s.credits, s.creditsKept, s.abyssPacts], [wardens * BLOCK + 1, wardens, want, want, want, []], 'warden ' + wardens);
    const r = applyRunResult(opened(), s, { now: NOW });
    assert.equal(r.credits, want, 'booked in full after warden ' + wardens);
  }
  // with a pact after the first warden the second block pays a fifth more: 125 + 100 + 5 × 30 + 120
  const one = simSummary(simRun(2 * BLOCK + 1, { take: (warden, offer) => (warden === 1 ? offer[0] : null) }), true);
  assert.deepEqual([one.abyssWage, one.abyssPacts.length], [495, 1]);
  assert.equal(applyRunResult(opened(), one, { now: NOW }).credits, 495);
});

test('wage 2.3 C: abyssKeepMax is the simulation’s abyssWageMax for every depth and every count of wardens that fits – and 0 for one that does not', () => {
  let checked = 0;
  for (let depth = 1; depth <= 140; depth++) {
    const fit = wardensAt(depth);
    let last = -1;
    for (let b = 0; b <= fit; b++) {
      const max = abyssKeepMax({ abyss: depth, abyssBosses: b });
      assert.equal(max, abyssWageMax(depth, b), `depth ${depth}, ${b} wardens: the sim's bound`);
      assert.equal(max, bound(depth, b), `depth ${depth}, ${b} wardens: every depth and warden at one pact per warden`);
      assert.ok(Number.isInteger(max) && max > last, 'a whole number, more with every warden');
      last = max;
      checked++;
    }
    for (const b of [fit + 1, fit + 2, 99]) assert.equal(abyssKeepMax({ abyss: depth, abyssBosses: b }), 0, `depth ${depth} cannot have ${b} wardens`);
    if (depth > 1) assert.ok(abyssKeepMax({ abyss: depth, abyssBosses: 0 }) > abyssKeepMax({ abyss: depth - 1, abyssBosses: 0 }), 'more with every depth');
  }
  assert.ok(checked > 1000);
  // the deepest depth a profile can hold is still a number
  assert.equal(abyssKeepMax({ abyss: 999, abyssBosses: wardensAt(999) }), abyssWageMax(999, wardensAt(999)));
  // the summary as a whole is read, nothing else of it matters
  assert.equal(abyssKeepMax(paid(11, 1e9, { abyssWage: 1e9, abyssPacts: PACTS.order.slice() })), bound(11, 2));
});

test('wage 2.3 C: no run of the real simulation beats the bound – every schedule of pacts, a death in a depth or in a gate, an exit – and each is booked exactly as the sim summed it', () => {
  const never = () => null;
  const always = (warden, offer) => offer[0];
  const last = (warden, offer) => offer[offer.length - 1];
  const odd = (warden, offer) => (warden % 2 === 1 ? offer[0] : null);
  const late = (warden, offer) => (warden >= 3 ? offer[0] : null);
  const stops = [
    [1, false, false], [2, false, false], [BLOCK, false, false], [BLOCK, true, false], [BLOCK + 1, false, true], [BLOCK + 3, false, false],
    [2 * BLOCK, true, false], [2 * BLOCK + 1, false, true], [3 * BLOCK + 2, false, false], [4 * BLOCK + 1, false, true],
    [5 * BLOCK, true, false], [7 * BLOCK + 1, false, true], [8 * BLOCK + 4, false, false],
  ];
  let most = 0;
  for (const [take, name] of [[never, 'no pact'], [always, 'every pact'], [last, 'the last card'], [odd, 'every second warden'], [late, 'from warden 3 on']]) {
    for (const [depth, gate, exit] of stops) {
      const w = simRun(depth, { gate, take });
      const s = simSummary(w, exit);
      const why = `${name}, depth ${depth}${gate ? ' in the gate' : ''}${exit ? ', exit' : ', death'}`;
      const max = abyssKeepMax(s);
      assert.deepEqual([s.abyss, s.abyssBosses, s.abyssCap], [depth, wardensAt(depth), false], why + ': the summary');
      assert.equal(s.credits, s.abyssWage, why + ': the wage is the run’s only credits');
      assert.equal(s.abyssWage, w.abyss.wage, why);
      assert.ok(s.abyssWage <= max, `${why}: ${s.abyssWage} ≤ ${max}`);
      assert.ok(s.abyssPacts.length <= s.abyssBosses && s.abyssPacts.length <= PACTS.order.length, why + ': a pact per warden at most');
      const p = opened();
      const before = p.credits;
      const r = applyRunResult(p, s, { now: NOW });
      assert.equal(r.credits, s.creditsKept, why + ': booked as the sim kept it');
      assert.equal(s.creditsKept, exit ? s.abyssWage : Math.floor((s.abyssWage * Math.round(deathRetention() * 100)) / 100), why);
      assert.deepEqual([r.abyss.wage, r.abyss.pacts], [s.abyssWage, s.abyssPacts], why + ': the card’s wage and pacts');
      assert.equal(p.credits, before + r.credits + onTop(r), why + ': the wallet got the kept wage and the missions’ credits');
      most = Math.max(most, s.abyssPacts.length);
    }
  }
  assert.equal(most, PACTS.order.length, 'a run took every pact there is');
  // a gate is paid for its depth already: the death there has earned what the bound of that depth and its wardens says
  const g = simSummary(simRun(BLOCK, { gate: true }), false);
  assert.equal(g.abyssWage, abyssKeepMax(g), 'depth ' + BLOCK + ' in the gate without a pact: exactly the bound');
});

// --- fail closed ----------------------------------------------------------------------------------------------------

test('wage 2.3 C: fail closed – a depth or a warden count that is junk books nothing, whatever the summary claims to have earned', () => {
  const huge = { credits: 1e9, creditsKept: 1e9, abyssWage: 1e9 };
  const cases = [
    // the depth
    [{ abyss: NaN }, 'depth NaN'],
    [{ abyss: -3 }, 'depth −3'],
    [{ abyss: 0 }, 'depth 0'],
    [{ abyss: '11' }, 'depth as a string'],
    [{ abyss: 2.5 }, 'depth not whole'],
    [{ abyss: Infinity }, 'depth ∞'],
    [{ abyss: true }, 'depth true'],
    [{ abyss: {} }, 'depth an object'],
    [{ abyss: [6] }, 'depth an array'],
    [{ abyss: null }, 'depth null beside the other markers'],
    [{ abyss: undefined }, 'no depth beside the other markers'],
    // the wardens
    [{ abyss: 11, abyssBosses: NaN }, 'wardens NaN'],
    [{ abyss: 11, abyssBosses: -1 }, 'wardens −1'],
    [{ abyss: 11, abyssBosses: '2' }, 'wardens as a string'],
    [{ abyss: 11, abyssBosses: 1.5 }, 'wardens not whole'],
    [{ abyss: 11, abyssBosses: Infinity }, 'wardens ∞'],
    [{ abyss: 11, abyssBosses: true }, 'wardens true'],
    [{ abyss: 11, abyssBosses: null }, 'wardens null'],
    [{ abyss: 11, abyssBosses: undefined }, 'wardens missing'],
    // a depth that does not fit the wardens
    [{ abyss: 3, abyssBosses: 1 }, 'a warden at depth 3'],
    [{ abyss: BLOCK, abyssBosses: 1 }, 'a warden killed in the first gate’s depth'],
    [{ abyss: BLOCK + 1, abyssBosses: 2 }, 'two wardens after one block'],
    [{ abyss: 11, abyssBosses: 99 }, '99 wardens at depth 11'],
  ];
  for (const [over, why] of cases) {
    const s = abyssRun(11, { ...huge, ...over });
    assert.equal(hasAbyssMarker(s), true, why + ': still an abyss run');
    assert.equal(abyssKeepMax(s), 0, why + ': no bound');
    assert.equal(abyssWageOf(s), 0, why + ': no wage on the card');
    const p = opened();
    const before = clone(p);
    const r = applyRunResult(p, s, { now: NOW });
    assert.equal(r.credits, 0, why + ': nothing booked');
    assert.equal(r.boostCredits, 0, why);
    assert.deepEqual(r.adDouble, { available: false, credits: 0, done: false }, why + ': nothing to double');
    assert.equal(p.credits, before.credits + onTop(r), why + ': the wallet got the missions’ credits and nothing else');
    assert.equal(p.best.credits, before.best.credits, why + ': no credit record');
    assert.equal(p.stats.creditsEarned, before.stats.creditsEarned, why + ': nothing earned in the statistics');
    assert.deepEqual([p.heat, p.zoneBest, p.zonesUnlocked, p.relics.wins], [before.heat, before.zoneBest, before.zonesUnlocked, before.relics.wins], why + ': heat, zones and relics untouched');
  }
});

test('wage 2.3 C: fail closed – with a valid depth junk in the credit fields never books more than the bound, and never anything but a whole number ≥ 0', () => {
  const junk = [undefined, null, NaN, Infinity, -Infinity, -500, 0, 0.9, 123.7, 1e9, Number.MAX_VALUE, '900', '', true, {}, [900]];
  const MAX = bound(11);
  let booked = 0;
  for (const outcome of ['extracted', 'dead']) {
    for (const credits of junk) {
      for (const creditsKept of junk) {
        for (const retention of [undefined, 1, 0.3, 7, -1, NaN, '1']) {
          const s = abyssRun(11, { outcome, credits, creditsKept, retention, abyssWage: credits });
          const p = opened();
          const before = p.credits;
          const r = applyRunResult(p, s, { now: NOW });
          const why = JSON.stringify([outcome, String(credits), String(creditsKept), String(retention)]);
          assert.ok(Number.isInteger(r.credits) && r.credits >= 0 && r.credits <= MAX, `${why}: ${r.credits}`);
          assert.equal(p.credits, before + r.credits + onTop(r), why + ': the wallet');
          const wage = abyssWageOf(s);
          assert.ok(Number.isInteger(wage) && wage >= 0 && wage <= MAX, `${why}: the card’s wage ${wage}`);
          if (r.credits === MAX) booked++;
        }
      }
    }
  }
  assert.ok(booked > 0, 'the bound itself was reached');
  // the bound is the run's own: the same claim at depth 2 books what two depths can pay
  const small = applyRunResult(opened(), paid(2, 1e9), { now: NOW });
  assert.equal(small.credits, bound(2, 0));
  assert.equal(bound(2, 0), 2 * WAGE.depth);
});

test('wage 2.3 C: a broken CONFIG.abyss.wage or block banks nothing – and the config is as before afterwards', () => {
  const s = paid(11, 400);
  assert.equal(applyRunResult(opened(), { ...s }, { now: NOW }).credits, 400);
  const wage = CONFIG.abyss.wage;
  const block = CONFIG.abyss.block;
  try {
    for (const bad of [undefined, null, 'x', 600, [], { ...wage, depth: '25' }, { ...wage, depth: -1 }, { ...wage, warden: NaN }, { ...wage, warden: null }, { ...wage, pact: Infinity }, { ...wage, pact: -0.2 }, { warden: wage.warden, pact: wage.pact }]) {
      CONFIG.abyss.wage = bad;
      assert.equal(abyssKeepMax(s), 0, 'wage ' + JSON.stringify(bad));
      assert.equal(abyssWageOf(s), 0);
      assert.equal(applyRunResult(opened(), { ...s }, { now: NOW }).credits, 0, 'wage ' + JSON.stringify(bad) + ': nothing booked');
    }
    CONFIG.abyss.wage = wage;
    for (const bad of [0, -5, 2.5, '5', NaN, Infinity, null, undefined]) {
      CONFIG.abyss.block = bad;
      assert.equal(abyssKeepMax(s), 0, 'block ' + String(bad));
      assert.equal(applyRunResult(opened(), { ...s }, { now: NOW }).credits, 0, 'block ' + String(bad) + ': nothing booked');
      assert.deepEqual(abyssPactsOf({ ...s, abyssPacts: [PACTS.order[0]] }), [], 'block ' + String(bad) + ': no pact without a warden count');
    }
  } finally {
    CONFIG.abyss.wage = wage;
    CONFIG.abyss.block = block;
  }
  assert.equal(abyssKeepMax(s), bound(11));
  assert.deepEqual(CONFIG.abyss.wage, { depth: 25, warden: 100, pact: 0.2 });
});

// --- the marker decides ---------------------------------------------------------------------------------------------

test('wage 2.3 C (review L-A1): the bound hangs on hasAbyssMarker, never on a valid depth – each of the five markers alone makes the run an abyss run', () => {
  assert.deepEqual([...ABYSS_MARKERS], ['abyss', 'abyssBosses', 'abyssCap', 'abyssDev', 'depth']);
  assert.ok(Object.isFrozen(ABYSS_MARKERS));
  const rich = { credits: 5000, creditsKept: 5000, bossKilled: true, zoneCleared: true, relic: CONFIG.relics.order[0] };
  // without a marker: a zone run, booked in full
  const plain = opened();
  const z = applyRunResult(plain, zoneRun(rich), { now: NOW });
  assert.deepEqual([z.credits, z.abyss, z.heatAfter], [5000, null, 7]);
  for (const k of ABYSS_MARKERS) {
    for (const v of [6, 0, -1, NaN, '6', false, true, {}, []]) {
      const s = zoneRun({ ...rich, [k]: v });
      const why = `${k}: ${String(v)}`;
      assert.equal(hasAbyssMarker(s), true, why);
      const p = opened();
      const before = clone(p);
      const r = applyRunResult(p, s, { now: NOW });
      // a single marker is never a depth with its wardens, so the bound is 0 – also for abyss: 6 without abyssBosses
      assert.equal(r.credits, 0, why + ': no wage, no credits');
      assert.deepEqual([r.heatBefore, r.heatAfter, r.heatCap, p.heat], [6, 6, null, 6], why + ': heat stays');
      assert.deepEqual([p.zoneBest, p.zonesUnlocked, r.zoneUnlocked], [before.zoneBest, before.zonesUnlocked, null], why + ': no zone record, no unlock');
      assert.deepEqual([r.relic, p.relics.wins], [null, before.relics.wins], why + ': no relic');
    }
    for (const none of [null, undefined]) {
      const r = applyRunResult(opened(), zoneRun({ ...rich, [k]: none }), { now: NOW });
      assert.deepEqual([r.credits, r.heatAfter], [5000, 7], `${k}: ${String(none)} is no marker – a zone run`);
    }
  }
  // depth and wardens together: the bound of exactly that run, whatever else the summary says
  const both = applyRunResult(opened(), zoneRun({ ...rich, abyss: 6, abyssBosses: 1 }), { now: NOW });
  assert.equal(both.credits, bound(6, 1));
  // the daily and the weekly flag win, as before: such a summary is theirs
  const daily = applyRunResult(opened(), paid(6, 100, { daily: true, zoneIndex: 0 }), { now: NOW });
  assert.equal(daily.abyss, null);
  assert.notEqual(daily.daily, null);
});

// --- as for every run -------------------------------------------------------------------------------------------------

test('wage 2.3 C: a death keeps 30 % of the wage, 50 % with the vault upgrade – exactly as for every run', () => {
  assert.deepEqual([CONFIG.run.deathRetention, CONFIG.run.retentionMax], [0.3, 0.5]);
  const vault = opened();
  vault.upgrades.retention = CONFIG.shop.upgrades.retention.maxLevel;
  for (const [profile, share] of [[opened(), 0.3], [vault, 0.5]]) {
    const meta = computeMetaBonuses(profile);
    assert.equal(deathRetention(meta.retention), share);
    // the real run: the sim keeps the share, the meta layer books it
    const w = simRun(2 * BLOCK + 3, { meta, take: (warden, offer) => offer[0] });
    assert.equal(w.retention, share);
    const s = simSummary(w, false);
    assert.ok(s.abyssWage > 0);
    assert.deepEqual([s.retention, s.creditsKept], [share, Math.floor((s.abyssWage * share * 100) / 100)]);
    const r = applyRunResult(profile, s, { now: NOW });
    assert.equal(r.credits, Math.floor(s.abyssWage * share), `${share * 100} % of ${s.abyssWage}`);
    assert.equal(r.abyss.wage, s.abyssWage, 'the card names the whole wage');
    // a zone run with the same numbers books the same
    const zone = applyRunResult(opened(), zoneRun({ outcome: 'dead', retention: share, credits: s.credits, creditsKept: s.creditsKept }), { now: NOW });
    assert.equal(zone.credits, r.credits);
    // without creditsKept the share is taken from the summary's retention – again as for every run
    const bare = paid(2 * BLOCK + 3, 400, { outcome: 'dead', retention: share });
    delete bare.creditsKept;
    const zoneBare = zoneRun({ outcome: 'dead', retention: share, credits: 400 });
    delete zoneBare.creditsKept;
    assert.equal(applyRunResult(opened(), bare, { now: NOW }).credits, Math.floor(400 * share));
    assert.equal(applyRunResult(opened(), zoneBare, { now: NOW }).credits, Math.floor(400 * share));
  }
  // a death never keeps more than the bound either: 30 % of a forged fortune is cut like an exit's
  const forged = applyRunResult(opened(), paid(3, 1e6, { outcome: 'dead', retention: 0.3, creditsKept: 300000 }), { now: NOW });
  assert.equal(forged.credits, bound(3, 0));
});

test('wage 2.3 C: the booster and CREDITS VERDOPPELN after an abyss run exactly as after every run – on the wage booked', () => {
  assert.equal(CONFIG.boost.multiplier, 2);
  const wage = 450;
  assert.ok(wage <= bound(11));
  const run = (summary, over) => {
    const p = opened(over);
    const before = p.credits;
    const r = applyRunResult(p, summary, { now: NOW });
    const got = [r.credits, r.boostCredits, clone(r.adDouble), p.credits - before - onTop(r)];
    const d = applyAdDouble(p, r, { ad: false });
    const again = applyAdDouble(p, r, { ad: false });
    return { got, double: [d.ok, d.credits, again.ok, again.credits], wallet: p.credits - before - onTop(r) };
  };
  for (const over of [{}, { boostUntil: NOW + DAY }]) {
    const boosted = over.boostUntil !== undefined;
    const a = run(paid(11, wage), over);
    const z = run(zoneRun({ credits: wage, creditsKept: wage }), over);
    assert.deepEqual(a.got, [wage, boosted ? wage : 0, { available: true, credits: wage, done: false }, boosted ? 2 * wage : wage], 'booster ' + boosted);
    assert.deepEqual(a.double, [true, wage, false, 0], 'CREDITS VERDOPPELN: the wage once more, once');
    assert.equal(a.wallet, boosted ? 3 * wage : 2 * wage);
    assert.deepEqual([a.got, a.double, a.wallet], [z.got, z.double, z.wallet], 'the same as a zone run with these credits');
  }
  // both work on the bounded credits, never on what the summary claimed
  const cut = run(paid(6, 5000), { boostUntil: NOW + DAY });
  assert.deepEqual([cut.got[0], cut.got[1], cut.double[1], cut.wallet], [bound(6), bound(6), bound(6), 3 * bound(6)]);
});

test('wage 2.3 C: an abyss run with its wage and pacts leaves heat, zone records, unlocks and relics alone, as in 2.2', () => {
  for (const s of [paid(11, 450, { abyssPacts: PACTS.order.slice(0, 2) }), paid(8, 200, { outcome: 'dead', retention: 0.3, creditsKept: 60, relic: CONFIG.relics.order[0] })]) {
    const p = opened();
    const before = clone(p);
    const r = applyRunResult(p, s, { now: NOW });
    assert.deepEqual([r.heatBefore, r.heatAfter, r.heatCap, p.heat, p.bestHeat], [6, 6, null, 6, 7], 'heat stays');
    assert.ok(!r.notes.some((n) => n.icon === 'heat'), 'no heat note');
    assert.deepEqual([p.zoneBest, p.zonesUnlocked, r.zoneUnlocked], [before.zoneBest, before.zonesUnlocked, null], 'no zone record, no unlock');
    assert.deepEqual([r.relic, p.relics.wins], [null, before.relics.wins], 'no relic');
    assert.equal(r.credits, s.creditsKept);
  }
});

// --- unchanged ------------------------------------------------------------------------------------------------------

test('wage 2.3: the abyss’s record, the menu’s best depth and the titles and frames at depth 5 / 10 / 15 / 20 / 25 are as in 2.2 – also for runs with a wage and pacts', () => {
  assert.deepEqual(CONFIG.abyss.frames, { 5: 'bronze', 10: 'silver', 15: 'gold', 20: 'master' });
  const want = [
    [4, '', '', 5, []],
    [5, 'bronze', 'Taucher', 10, ['abyss5']],
    [10, 'silver', 'Tiefgänger', 15, ['abyss10']],
    [15, 'gold', 'Schattenläufer', 20, ['abyss15']],
    [20, 'master', 'Abgrundläufer', null, ['abyss20']],
    [25, 'master', 'Abgrundläufer', null, ['abyss25']],
  ];
  const p = opened();
  let runs = 0;
  let exits = 0;
  for (const [depth, frame, title, next, unlocked] of want) {
    const wardens = wardensAt(depth);
    const exit = depth % BLOCK === 1 && depth > 1;
    const s = paid(depth, Math.min(300, bound(depth)), { outcome: exit ? 'extracted' : 'dead', abyssPacts: PACTS.order.slice(0, Math.min(wardens, 3)), time: 100 * depth + 0.6 });
    const r = applyRunResult(p, s, { now: NOW });
    runs++;
    if (exit) exits++;
    assert.deepEqual([abyssFrame(depth), abyssTitle(depth)], [frame, title], 'depth ' + depth);
    assert.deepEqual(
      [r.abyss.depth, r.abyss.best, r.abyss.isBest, r.abyss.frame, r.abyss.title, r.abyss.next, r.abyss.exited],
      [depth, depth, true, frame, title, next, exit],
      'the reward at depth ' + depth,
    );
    assert.deepEqual(r.achievements.map((a) => a.id), unlocked, 'achievements at depth ' + depth);
    assert.deepEqual(p.abyss, { best: depth, time: 100 * depth, runs, exits }, 'the record at depth ' + depth);
    const tile = menuModel(p, NOW).abyss;
    assert.deepEqual([tile.best, tile.bestText, tile.frame, tile.title, tile.next], [depth, 'Beste Tiefe ' + depth, frame, title, next], 'the menu at depth ' + depth);
    assert.deepEqual([r.abyss.pacts, abyssResultModel(r.abyss).pacts.map((m) => m.id)], [s.abyssPacts, s.abyssPacts], 'the pacts ride along');
  }
  // a shallower run with a bigger wage changes no record: the best depth is the deepest, the wage has no say
  const shallow = applyRunResult(p, paid(12, bound(12), { abyssPacts: PACTS.order.slice(0, 2) }), { now: NOW });
  assert.deepEqual([shallow.abyss.best, shallow.abyss.isBest, shallow.abyss.prevBest, p.abyss.best, p.abyss.time], [25, false, 25, 25, 2500]);
  assert.equal(menuModel(p, NOW).abyss.bestText, 'Beste Tiefe 25');
  // the skin of depth 25 is the achievement's, never credits
  const a25 = CONFIG.achievements.find((a) => a.id === 'abyss25');
  assert.deepEqual(a25.reward, { skin: 'abyssal' });
});

// --- the results card's helpers ---------------------------------------------------------------------------------------

test('wage 2.3 C: abyssWageOf – the wage the summary counted, else its credits, never above the bound; junk is 0', () => {
  const MAX = bound(11);
  assert.equal(abyssWageOf(paid(11, 450)), 450);
  assert.equal(abyssWageOf(paid(11, 0)), 0);
  assert.equal(abyssWageOf(paid(11, MAX)), MAX);
  assert.equal(abyssWageOf(paid(11, MAX + 1)), MAX, 'never above the bound');
  assert.equal(abyssWageOf(abyssRun(11, { credits: 120, abyssWage: 450 })), 450, 'the wage counted, not the credits');
  // no usable abyssWage: the credits, if they are a number
  for (const bad of [undefined, null, NaN, -1, 2.5, '450', Infinity, true, {}, [450]]) {
    assert.equal(abyssWageOf(abyssRun(11, { credits: 300, abyssWage: bad })), 300, 'abyssWage ' + String(bad) + ': the credits');
    assert.equal(abyssWageOf(abyssRun(11, { credits: 300.9, abyssWage: bad })), 300, 'whole');
    assert.equal(abyssWageOf(abyssRun(11, { credits: 1e9, abyssWage: bad })), MAX, 'bounded');
    for (const junk of [undefined, null, NaN, -300, '300', Infinity, true, {}, [300]]) {
      assert.equal(abyssWageOf(abyssRun(11, { credits: junk, abyssWage: bad })), 0, `abyssWage ${String(bad)}, credits ${String(junk)}`);
    }
  }
  for (const bad of [null, undefined, 'abyss', 42, true, []]) assert.equal(abyssWageOf(bad), 0, String(bad));
  assert.equal(abyssWageOf({ abyssWage: 450 }), 0, 'no depth: no wage');
  assert.equal(abyssWageOf(zoneRun({ credits: 450 })), 0, 'a zone run has no wage');
});

test('pacts 2.3 D: abyssPactsOf – the pacts taken in their order, known ids once each, at most one per warden; junk is []', () => {
  assert.deepEqual(PACTS.order, ['glass', 'silence', 'stormfront', 'rush', 'bloodlust', 'gravity']);
  const [a, b, c] = PACTS.order;
  assert.deepEqual(abyssPactsOf(abyssRun(11, { abyssPacts: [b, a] })), [b, a], 'the order taken, not the config’s');
  assert.deepEqual(abyssPactsOf(abyssRun(11, { abyssPacts: [c] })), [c]);
  assert.deepEqual(abyssPactsOf(abyssRun(11, { abyssPacts: [] })), []);
  assert.deepEqual(abyssPactsOf(abyssRun(6 * BLOCK + 1, { abyssPacts: PACTS.order.slice().reverse() })), PACTS.order.slice().reverse(), 'all of them');
  const taken = [b, a];
  const out = abyssPactsOf(abyssRun(11, { abyssPacts: taken }));
  assert.notEqual(out, taken, 'a copy');
  for (const [junk, why] of [
    [[a, 'nope'], 'an unknown id drops the list'],
    [[a, a], 'a pact twice'],
    [[a, b, c], 'more pacts than wardens (depth 11: two)'],
    [[a, 7], 'a number'],
    [[null], 'null'],
    [[['glass']], 'an array as an id'],
    [[{ id: a }], 'an object as an id'],
    [['order'], 'a key of the config that is no pact'],
    [['offer'], 'the offer’s size is no pact'],
    [['constructor'], 'an inherited key'],
    [['__proto__'], 'the prototype'],
    ['glass', 'a string'],
    [{ 0: a, length: 1 }, 'an array-like'],
    [null, 'null'],
    [undefined, 'missing'],
    [3, 'a number'],
  ]) {
    assert.deepEqual(abyssPactsOf(abyssRun(11, { abyssPacts: junk })), [], why);
  }
  // without a valid depth and wardens no pact counts
  assert.deepEqual(abyssPactsOf(abyssRun(3, { abyssPacts: [a] })), [], 'depth 3 has no warden');
  assert.deepEqual(abyssPactsOf(abyssRun(11, { abyss: NaN, abyssPacts: [a] })), []);
  assert.deepEqual(abyssPactsOf(abyssRun(11, { abyssBosses: 9, abyssPacts: [a] })), []);
  assert.deepEqual(abyssPactsOf(abyssRun(11, { abyssBosses: undefined, abyssPacts: [a] })), []);
  for (const bad of [null, undefined, 'x', 5, []]) assert.deepEqual(abyssPactsOf(bad), [], String(bad));
  // what applyRunResult hands on is this list
  const r = applyRunResult(opened(), paid(11, 300, { abyssPacts: [a, 'nope'] }), { now: NOW });
  assert.deepEqual([r.credits, r.abyss.pacts], [300, []], 'junk pacts cost the marks, not the wage');
});

test('pacts 2.3 D: pactMarks – a mark per known pact (id, name, icon, colour from the config), unknown ids and repeats dropped', () => {
  const NAMES = { glass: 'Glasherz', silence: 'Stille', stormfront: 'Sturmfront', rush: 'Zeitdruck', bloodlust: 'Blutdurst', gravity: 'Schwerkraft' };
  const all = pactMarks(PACTS.order);
  assert.deepEqual(all.map((m) => [m.id, m.name]), Object.entries(NAMES));
  for (const m of all) {
    assert.deepEqual(Object.keys(m), ['id', 'name', 'icon', 'color']);
    assert.deepEqual([m.icon, m.color], [PACTS[m.id].icon, PACTS[m.id].color], m.id);
    assert.match(m.color, /^#[0-9a-f]{6}$/i, m.id + ': a plain colour');
    assert.match(m.icon, /^[a-zA-Z]+$/, m.id + ': an icon name');
  }
  assert.deepEqual(pactMarks(['rush', 'glass']).map((m) => m.id), ['rush', 'glass'], 'the order given');
  assert.deepEqual(pactMarks(['rush', 'nope', 'rush', 7, null, 'glass', 'order', 'offer', 'constructor', '__proto__', ['glass'], { id: 'glass' }]).map((m) => m.id), ['rush', 'glass']);
  for (const bad of [null, undefined, 'glass', 3, {}, { 0: 'glass', length: 1 }]) assert.deepEqual(pactMarks(bad), [], String(bad));
  // a mark is a copy: changing it changes no config
  all[0].name = 'x';
  assert.equal(PACTS.glass.name, 'Glasherz');
  // a broken config gives no marks instead of throwing
  const pacts = CONFIG.abyss.pacts;
  try {
    for (const bad of [undefined, null, 'x', {}, { order: 'glass' }, { order: ['glass'] }]) {
      CONFIG.abyss.pacts = bad;
      assert.deepEqual(pactMarks(['glass']), [], JSON.stringify(bad));
      assert.deepEqual(abyssPactsOf(abyssRun(11, { abyssPacts: ['glass'] })), [], JSON.stringify(bad));
    }
  } finally {
    CONFIG.abyss.pacts = pacts;
  }
  assert.equal(pactMarks(['glass']).length, 1);
});

test('wage 2.3 C/D: abyssWageText – „Lohn 450“, with pacts „… · 1 Pakt +20 %“ and „… · 2 Pakte +40 %“; the step is CONFIG.abyss.wage.pact', () => {
  assert.equal(abyssWageText(450, 0), 'Lohn 450');
  assert.equal(abyssWageText(450, 1), 'Lohn 450 · 1 Pakt +20 %');
  assert.equal(abyssWageText(450, 2), 'Lohn 450 · 2 Pakte +40 %');
  assert.equal(abyssWageText(1250, 6), 'Lohn 1.250 · 6 Pakte +120 %');
  assert.equal(abyssWageText(0, 0), 'Lohn 0');
  for (const bad of [undefined, null, NaN, -2, 1.5, '2', Infinity, true, [2]]) assert.equal(abyssWageText(450, bad), 'Lohn 450', 'pacts ' + String(bad));
  for (const bad of [undefined, null, NaN, -450, '450', Infinity, {}, [450]]) assert.equal(abyssWageText(bad, 1), 'Lohn 0 · 1 Pakt +20 %', 'wage ' + String(bad));
  assert.equal(abyssWageText(450.9, 0), 'Lohn 450');
  // the percent follows the config, it is not written into the text
  const wage = CONFIG.abyss.wage;
  try {
    CONFIG.abyss.wage = { ...wage, pact: 0.25 };
    assert.equal(abyssWageText(450, 1), 'Lohn 450 · 1 Pakt +25 %');
    assert.equal(abyssWageText(450, 3), 'Lohn 450 · 3 Pakte +75 %');
    for (const bad of [undefined, null, 'x', { ...wage, pact: NaN }, { ...wage, pact: -1 }]) {
      CONFIG.abyss.wage = bad;
      assert.equal(abyssWageText(450, 2), 'Lohn 450 · 2 Pakte +0 %', 'a broken step reads as none, it never throws');
    }
  } finally {
    CONFIG.abyss.wage = wage;
  }
  // the card: the reward's wage and pacts make the line
  const r = applyRunResult(opened(), paid(11, 450, { abyssPacts: PACTS.order.slice(0, 2) }), { now: NOW });
  const card = abyssResultModel(r.abyss);
  assert.deepEqual([card.wage, card.wageText, card.pacts.map((m) => m.name)], [450, 'Lohn 450 · 2 Pakte +40 %', ['Glasherz', 'Stille']]);
  const none = abyssResultModel(applyRunResult(opened(), paid(3, 50, { outcome: 'dead', retention: 0.3, creditsKept: 15 }), { now: NOW }).abyss);
  assert.deepEqual([none.wage, none.wageText, none.pacts], [50, 'Lohn 50', []], 'a death shows the whole wage; the credits kept are the results screen’s');
});
