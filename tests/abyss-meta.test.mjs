// 2.2 A DER ABGRUND, meta side (A-BAUPLAN §3.3, stage A1 „M“): meta/abyss.js (the unlock, the profile block, the
// record, frames and titles), profile.js (the block `abyss` and selected.abyss), progression.applyRunResult for an abyss
// run (the credit cap as the second line of defence, heat stays, no zone unlock and no zone records, no relic, the
// unlock note), missions (zoneExtractions), the achievements abyss5–abyss25 and the view models (menuModel().abyss,
// abyssResultModel). Summaries are made by hand as game/world.js getRunSummary writes them (summary.abyss = the depth,
// zoneIndex 3, heat 0, no relic, no week); the simulation side is tests/abyss-sim.test.mjs, the judge
// tests/abyss-ranking.test.mjs. Review L-A1 (the last tests): a summary with any abyss marker is booked as an abyss run
// even when its depth is broken – fail closed, never as a zone-4 run.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/config.js';
import { dayKey } from '../src/core/time.js';
import { PROFILE_VERSION, defaultProfile, normalizeProfile } from '../src/meta/profile.js';
import {
  ABYSS_BEST_MAX,
  ABYSS_TIME_MAX,
  ABYSS_UNLOCK_ZONE,
  abyssCreditCap,
  abyssFrame,
  abyssFrameAt,
  abyssFrameText,
  abyssNext,
  abyssTitle,
  abyssUnlocked,
  hasAbyssMarker,
  isAbyssSummary,
  normAbyssBlock,
  recordAbyss,
  selectAbyss,
} from '../src/meta/abyss.js';
import { applyAdDouble, applyRunResult } from '../src/meta/progression.js';
import { achievementValue, achievementsView, checkAchievements, isAchievementUnlocked } from '../src/meta/achievements.js';
import { missionStat } from '../src/meta/missions.js';
import { relicActiveIn } from '../src/meta/relics.js';
import { weekPlan, weekSeed } from '../src/meta/weekplan.js';
import { abyssResultModel, menuModel } from '../src/meta/views.js';

const DAY = 86400000;
const NOW = Date.UTC(2026, 11, 9, 12); // Wednesday 09.12.2026
const W1 = '2026-12-07'; // row 1 of the weekly plan
const clone = (v) => JSON.parse(JSON.stringify(v));
const load = (doc, now = NOW) => normalizeProfile(clone(doc), { now });
const EMPTY = Object.freeze({ best: 0, time: 0, runs: 0, exits: 0 });
const CAP = 600; // A-BAUPLAN §2 decision 4: never more than a zone-4 run at heat 0
const ABYSS_ACH = CONFIG.achievements.filter((a) => a.stat === 'abyssDepth');

let seq = 0;
/** A finished abyss run as game/world.js reports it – a death by default (30 % kept). */
function abyssRun(depth, over = {}) {
  const block = CONFIG.abyss.block;
  const bosses = Math.floor((depth - 1) / block);
  return {
    runId: 'abyss-' + ++seq,
    outcome: 'dead',
    retention: 0.3,
    credits: 400,
    creditsKept: 120,
    time: CONFIG.abyss.every * (depth - 1) + 60,
    kills: 500 * depth,
    level: 10 + 3 * depth,
    heat: 0,
    zoneIndex: 3,
    characterId: 'vex',
    seed: 'abyss-seed-' + seq,
    daily: false,
    bossKilled: depth > block,
    zoneCleared: depth > block,
    miniBossKills: depth - 1 - bosses,
    portalsOpened: 0,
    chestsOpened: 0,
    abandoned: false,
    abyss: depth,
    abyssBosses: bosses,
    abyssCap: false,
    ...over,
  };
}
/** An exit through the golden portal after a depth boss: everything kept. */
const exitAt = (depth, over = {}) => abyssRun(depth, { outcome: 'extracted', retention: 1, creditsKept: 400, ...over });

/**
 * A save that beat every zone boss, TEMPEST too (the abyss is open), at heat 6 in ION-STURM. Every achievement but the
 * abyss ones is unlocked already, so a result shows only what the abyss adds.
 */
function opened(over = {}) {
  const p = defaultProfile(NOW - DAY);
  p.zonesUnlocked = CONFIG.zones.length;
  p.zoneBest = CONFIG.zones.map((z, i) => ({ time: 300 + i, credits: 200 + i, cleared: true, extractions: 2, extractHeat: 3 }));
  p.selected.zone = 3;
  p.heat = 6;
  p.bestHeat = 7;
  p.credits = 1000;
  for (const a of CONFIG.achievements) if (a.stat !== 'abyssDepth') p.achievements[a.id] = NOW - DAY;
  return load(Object.assign(p, over));
}

/** The same save one step earlier: zones 1–3 beaten, ION-STURM open, TEMPEST not beaten – the abyss is closed. */
function beforeTempest() {
  const p = opened();
  p.zoneBest[3] = { time: 200, credits: 150, cleared: false, extractions: 0, extractHeat: 0 };
  return load(p);
}

test('abyss 2.2 A: the profile block – defaults, appended last, PROFILE_VERSION stays 5', () => {
  assert.equal(PROFILE_VERSION, 5, 'A rides on the unpublished step 4 → 5 of 2.2 (A-BAUPLAN, lead section)');
  const p = defaultProfile(NOW);
  assert.deepEqual(p.abyss, EMPTY);
  assert.equal(p.selected.abyss, false);
  assert.deepEqual(Object.keys(p).slice(-2), ['relics', 'abyss'], 'appended: every field before keeps its place');
  assert.notEqual(defaultProfile(NOW).abyss, p.abyss, 'every profile gets its own block');
  assert.deepEqual(load(p), p, 'a default profile survives the normalisation unchanged');
  // a 2.2 B save (version 5, written before A) and a 2.1.x save (version 4) gain the block and lose nothing
  const b = clone(p);
  delete b.abyss;
  delete b.selected.abyss;
  assert.deepEqual(load(b), p, 'version 5 without the block: only the block and the choice are added');
  const v4 = clone(b);
  delete v4.relics;
  v4.version = 4;
  const q = load(v4);
  assert.deepEqual([q.version, q.abyss, q.selected], [PROFILE_VERSION, EMPTY, { ...p.selected }]);
});

test('abyss 2.2 A: normAbyssBlock – whole numbers, best ≤ 999, time ≤ 86.400 s and 0 without a depth, runs ≥ exits', () => {
  const MAX = Number.MAX_SAFE_INTEGER;
  for (const [src, want, why] of [
    [{ best: 14.7, time: 1880.9, runs: 3.2, exits: 1 }, { best: 14, time: 1880, runs: 3, exits: 1 }, 'floored'],
    [{ best: '14', time: '1880', runs: '3', exits: '1' }, { best: 14, time: 1880, runs: 3, exits: 1 }, 'numeric strings count like elsewhere in a save'],
    [{ best: -3, time: 500, runs: -1, exits: -2 }, EMPTY, 'never negative; a time without a depth is dropped'],
    [{ best: 0, time: 900, runs: 4, exits: 0 }, { best: 0, time: 0, runs: 4, exits: 0 }, 'deaths at depth … 0 do not exist: no time'],
    [{ best: 5000, time: 1e9, runs: 1e300, exits: 2 }, { best: ABYSS_BEST_MAX, time: ABYSS_TIME_MAX, runs: MAX, exits: 2 }, 'capped'],
    [{ best: 6, time: 700, runs: 1, exits: 4 }, { best: 6, time: 700, runs: 4, exits: 4 }, 'runs raised to the exits – no exit is lost'],
    [{ best: NaN, time: Infinity, runs: null, exits: true }, EMPTY, 'no number'],
    [{ best: [6], time: {}, runs: '', exits: ' ' }, EMPTY, 'no number either'],
  ]) {
    assert.deepEqual(normAbyssBlock(src), want, why);
    assert.deepEqual(load({ version: 5, abyss: src }).abyss, want, 'normalizeProfile: ' + why);
  }
  for (const bad of [null, undefined, 'x', 42, [], true]) {
    assert.deepEqual(normAbyssBlock(bad), EMPTY, String(bad));
    assert.deepEqual(load({ version: 5, abyss: bad }).abyss, EMPTY, 'normalizeProfile: ' + String(bad));
  }
  assert.deepEqual([ABYSS_BEST_MAX, ABYSS_TIME_MAX], [999, 86400]);
  // a prototype key in the save is neither read nor written
  const evil = normalizeProfile(JSON.parse('{"version":5,"abyss":{"__proto__":{"best":50},"constructor":5}}'), { now: NOW });
  assert.deepEqual(evil.abyss, EMPTY);
  assert.equal({}.best, undefined);
  // a newer build may add fields to the block: a future save keeps them (the way back after a rollback)
  const fut = load({ version: PROFILE_VERSION + 1, abyss: { best: 3, time: 400, runs: 2, exits: 0, wardens: [1, 2] } });
  assert.deepEqual(fut.abyss, { best: 3, time: 400, runs: 2, exits: 0, wardens: [1, 2] });
  recordAbyss(fut, abyssRun(4));
  assert.deepEqual(fut.abyss.wardens, [1, 2], 'recordAbyss keeps them too');
  assert.equal(load({ version: PROFILE_VERSION, abyss: { best: 3, wardens: [1] } }).abyss.wardens, undefined, 'today’s save: only known fields');
});

test('abyss 2.2 A: open exactly when TEMPEST is beaten – selected.abyss only then, selected.zone stays', () => {
  assert.equal(ABYSS_UNLOCK_ZONE, 3);
  const fresh = defaultProfile(NOW);
  assert.equal(abyssUnlocked(fresh), false);
  assert.equal(abyssUnlocked(beforeTempest()), false, 'ION-STURM open but TEMPEST alive');
  assert.equal(abyssUnlocked(opened()), true);
  for (const bad of [null, undefined, {}, { zoneBest: 'x' }, { zoneBest: [{}, {}, {}, { cleared: 'true' }] }, { zoneBest: [{}, {}, {}, null] }]) {
    assert.equal(abyssUnlocked(bad), false, JSON.stringify(bad));
  }
  // the choice survives a load only while the abyss is open
  assert.equal(load({ ...opened(), selected: { character: 'vex', zone: 3, abyss: true } }).selected.abyss, true);
  for (const v of ['true', 1, {}, null]) {
    assert.equal(load({ ...opened(), selected: { character: 'vex', zone: 3, abyss: v } }).selected.abyss, false, String(v));
  }
  const closed = beforeTempest();
  closed.selected.abyss = true;
  assert.equal(load(closed).selected.abyss, false, 'not open: no choice');
  // a stray cleared flag on a locked ION-STURM (a daily boss kill there) is reset first – it opens nothing
  const stray = defaultProfile(NOW);
  stray.zoneBest[3].cleared = true;
  stray.selected.abyss = true;
  const s = load(stray);
  assert.deepEqual([s.zoneBest[3].cleared, s.selected.abyss, abyssUnlocked(s)], [false, false, false]);
  // selectAbyss: the menu's choice, never past the lock; the chosen zone stays
  const p = opened();
  assert.equal(selectAbyss(p, true), true);
  assert.deepEqual(p.selected, { character: 'vex', zone: 3, abyss: true });
  assert.equal(selectAbyss(p, false), false);
  assert.equal(selectAbyss(p, 'yes'), false, 'only true');
  const c = beforeTempest();
  assert.equal(selectAbyss(c, true), false);
  assert.equal(c.selected.abyss, false);
  assert.equal(selectAbyss(null, true), false);
});

test('abyss 2.2 A: isAbyssSummary – a whole depth ≥ 1, never a daily or a weekly run', () => {
  assert.equal(isAbyssSummary(abyssRun(1)), true);
  assert.equal(isAbyssSummary(exitAt(26)), true);
  for (const [s, why] of [
    [abyssRun(6, { abyss: 0 }), 'depth 0'],
    [abyssRun(6, { abyss: -2 }), 'negative'],
    [abyssRun(6, { abyss: 2.5 }), 'not whole'],
    [abyssRun(6, { abyss: '6' }), 'a string'],
    [abyssRun(6, { abyss: NaN }), 'NaN'],
    [abyssRun(6, { abyss: null }), 'null'],
    [abyssRun(6, { abyss: true }), 'true'],
    [abyssRun(6, { daily: true }), 'the daily flag wins'],
    [abyssRun(6, { weekly: W1 }), 'a week key wins'],
    [{ outcome: 'extracted', zoneIndex: 3 }, 'a normal ION-STURM run'],
    [null, 'null'],
    ['abyss', 'a string'],
  ]) {
    assert.equal(isAbyssSummary(s), false, why);
  }
  assert.equal(isAbyssSummary(abyssRun(6, { weekly: 'week51' })), true, 'no week key, no weekly run (as applyRunResult reads it)');
});

test('abyss 2.2 A: recordAbyss – runs, exits, and the best in the board’s order (deeper, then longer)', () => {
  const p = opened();
  assert.deepEqual(p.abyss, EMPTY);
  assert.deepEqual(recordAbyss(p, abyssRun(3, { time: 300.9 })), { depth: 3, time: 300, best: 3, prevBest: 0, isBest: true, exited: false });
  assert.deepEqual(p.abyss, { best: 3, time: 300, runs: 1, exits: 0 });
  assert.deepEqual(recordAbyss(p, exitAt(6, { time: 660.9 })), { depth: 6, time: 660, best: 6, prevBest: 3, isBest: true, exited: true });
  assert.deepEqual(p.abyss, { best: 6, time: 660, runs: 2, exits: 1 });
  // shallower, even if longer: the best stays
  assert.deepEqual(recordAbyss(p, abyssRun(4, { time: 2000 })), { depth: 4, time: 2000, best: 6, prevBest: 6, isBest: false, exited: false });
  assert.deepEqual(p.abyss, { best: 6, time: 660, runs: 3, exits: 1 });
  // the same depth, longer: the time follows (the tie-break of the board), but it is no new depth
  assert.deepEqual(recordAbyss(p, abyssRun(6, { time: 700 })), { depth: 6, time: 700, best: 6, prevBest: 6, isBest: false, exited: false });
  assert.deepEqual(p.abyss, { best: 6, time: 700, runs: 4, exits: 1 });
  recordAbyss(p, abyssRun(6, { time: 650 }));
  assert.deepEqual(p.abyss, { best: 6, time: 700, runs: 5, exits: 1 }, 'the same depth, shorter: nothing but the run');
  // beyond the block's range
  recordAbyss(p, abyssRun(1200, { time: 1e9 }));
  assert.deepEqual(p.abyss, { best: ABYSS_BEST_MAX, time: ABYSS_TIME_MAX, runs: 6, exits: 1 });
  // no abyss run: nothing written
  const q = opened();
  for (const s of [abyssRun(6, { abyss: 0 }), abyssRun(6, { daily: true }), abyssRun(6, { weekly: W1 }), null, {}]) {
    assert.equal(recordAbyss(q, s), null);
  }
  assert.deepEqual(q.abyss, EMPTY);
  assert.equal(recordAbyss(null, abyssRun(3)), null);
  // a broken block in memory starts from the empty one
  const r = opened();
  r.abyss = 'x';
  recordAbyss(r, exitAt(11, { time: 1300 }));
  assert.deepEqual(r.abyss, { best: 11, time: 1300, runs: 1, exits: 1 });
});

test('abyss 2.2 A: frames, titles and the next title follow the achievements abyss5–abyss25', () => {
  assert.deepEqual(ABYSS_ACH.map((a) => [a.id, a.n]), [['abyss5', 5], ['abyss10', 10], ['abyss15', 15], ['abyss20', 20], ['abyss25', 25]]);
  assert.deepEqual(
    [0, 4, 5, 9, 10, 14, 15, 19, 20, 24, 25, 999].map((d) => [d, abyssFrame(d), abyssTitle(d), abyssNext(d)]),
    [
      [0, '', '', 5],
      [4, '', '', 5],
      [5, 'bronze', 'Taucher', 10],
      [9, 'bronze', 'Taucher', 10],
      [10, 'silver', 'Tiefgänger', 15],
      [14, 'silver', 'Tiefgänger', 15],
      [15, 'gold', 'Schattenläufer', 20],
      [19, 'gold', 'Schattenläufer', 20],
      [20, 'master', 'Abgrundläufer', null],
      [24, 'master', 'Abgrundläufer', null],
      [25, 'master', 'Abgrundläufer', null],
      [999, 'master', 'Abgrundläufer', null],
    ],
    'depth 25 brings a skin, not a title: no next title after 20',
  );
  assert.deepEqual([4, 5, 10, 15, 20, 25].map(abyssFrameAt), ['', 'bronze', 'silver', 'gold', 'master', '']);
  assert.deepEqual(['bronze', 'silver', 'gold', 'master', '', 'pink', null].map(abyssFrameText), [
    'Kartenrahmen Bronze', 'Kartenrahmen Silber', 'Kartenrahmen Gold', 'Animierter Meister-Rahmen', '', '', '',
  ]);
  for (const bad of [NaN, -5, '12', null, undefined]) assert.deepEqual([abyssFrame(bad), abyssTitle(bad), abyssNext(bad)], ['', '', 5], String(bad));
  assert.equal(abyssTitle(12.9), 'Tiefgänger');
});

test('abyss 2.2 A: abyssCreditCap – 600 as configured; a broken value banks nothing (fail closed)', () => {
  assert.equal(CONFIG.abyss.creditCap, CAP);
  assert.equal(abyssCreditCap(), CAP);
  const was = CONFIG.abyss.creditCap;
  try {
    for (const [v, want] of [['600', 0], [-5, 0], [NaN, 0], [Infinity, 0], [null, 0], [600.7, 600]]) {
      CONFIG.abyss.creditCap = v;
      assert.equal(abyssCreditCap(), want, String(v));
    }
    CONFIG.abyss.creditCap = 'x';
    const p = opened();
    const r = applyRunResult(p, exitAt(6, { creditsKept: 500 }), { now: NOW });
    assert.equal(r.credits, 0, 'a broken cap: the run banks nothing');
  } finally {
    CONFIG.abyss.creditCap = was;
  }
  assert.equal(abyssCreditCap(), CAP);
});

test('abyss 2.2 A: an abyss exit – at most 600 credits, heat stays, no zone unlock or zone record; stats and records count', () => {
  const p = opened();
  const before = clone(p);
  const s = exitAt(11, { credits: 900, creditsKept: 900, time: 1302.7, kills: 9000, level: 60, miniBossKills: 8, abyssCap: true });
  const r = applyRunResult(p, s, { now: NOW });
  // credits: the sim caps already; this is the second line of defence (a summary above the cap is cut)
  assert.equal(r.credits, CAP);
  assert.equal(r.boostCredits, 0);
  assert.deepEqual(r.adDouble, { available: true, credits: CAP, done: false });
  // heat: like the daily – the profile's heat stays, no cap shown
  assert.deepEqual([r.heatBefore, r.heatAfter, r.heatCap, p.heat, p.bestHeat], [6, 6, null, 6, 7]);
  // no zone: nothing opens, no zone record moves (a 40-minute run would else be ION-STURM's best time)
  assert.equal(r.zoneUnlocked, null);
  assert.equal(p.zonesUnlocked, before.zonesUnlocked);
  assert.deepEqual(p.zoneBest, before.zoneBest);
  assert.equal(r.relic, null);
  // stats and records count (the records see the capped credits)
  const st = (k) => p.stats[k] - before.stats[k];
  assert.deepEqual(
    ['runs', 'extractions', 'deaths', 'kills', 'creditsEarned', 'bossKills', 'miniBossKills', 'dailyRuns'].map(st),
    [1, 1, 0, 9000, CAP, 1, 8, 0],
  );
  assert.equal(p.stats.playTime, before.stats.playTime + 1302.7);
  assert.deepEqual(r.records.map((x) => x.key).sort(), ['credits', 'kills', 'level', 'time']);
  assert.deepEqual([p.best.time, p.best.kills, p.best.level, p.best.credits], [1302.7, 9000, 60, CAP]);
  // the abyss's own record and what the best depth earns
  assert.deepEqual(p.abyss, { best: 11, time: 1302, runs: 1, exits: 1 });
  assert.deepEqual(r.abyss, {
    depth: 11, time: 1302, best: 11, prevBest: 0, isBest: true, exited: true,
    frame: 'silver', title: 'Tiefgänger', next: 15, capHit: true, cap: CAP,
  });
  assert.equal(r.abyssUnlocked, false, 'it was open before');
  assert.ok(!r.notes.some((n) => n.icon === 'down'), 'no unlock note');
  // the depths reached so far bring their achievements – titles, no credits
  assert.deepEqual(r.achievements.map((a) => a.id), ['abyss5', 'abyss10']);
  assert.equal(r.bonusCredits, r.missions.reduce((a, m) => a + m.reward, 0), 'the only credits on top are the missions’');
  // booked once
  const again = applyRunResult(p, s, { now: NOW + 1000 });
  assert.equal(again.duplicate, true);
  assert.deepEqual(p.abyss, { best: 11, time: 1302, runs: 1, exits: 1 });
});

test('abyss 2.2 A: an abyss death – the run’s share as ever, below the cap no cap note; capHit from the sim or the meta', () => {
  const p = opened();
  const r = applyRunResult(p, abyssRun(3, { credits: 400, creditsKept: 120 }), { now: NOW });
  assert.equal(r.credits, 120);
  assert.deepEqual([r.abyss.depth, r.abyss.exited, r.abyss.capHit, r.abyss.isBest], [3, false, false, true]);
  assert.deepEqual(p.abyss, { best: 3, time: 300, runs: 1, exits: 0 });
  assert.deepEqual([r.heatAfter, r.heatCap, p.stats.deaths, p.stats.bossKills], [6, null, 1, 0]);
  assert.deepEqual(r.achievements, [], 'depth 3: no achievement');
  // the sim reached the cap (600 earned, 30 % kept): capHit without a cut
  const q = opened();
  const c = applyRunResult(q, abyssRun(9, { credits: 600, creditsKept: 180, abyssCap: true }), { now: NOW });
  assert.deepEqual([c.credits, c.abyss.capHit, c.abyss.cap], [180, true, CAP]);
  // a summary above the cap without the sim's flag: cut, and capHit says so
  const x = opened();
  const k = applyRunResult(x, exitAt(6, { creditsKept: 601 }), { now: NOW });
  assert.deepEqual([k.credits, k.abyss.capHit], [CAP, true]);
  const y = opened();
  const e = applyRunResult(y, exitAt(6, { creditsKept: CAP }), { now: NOW });
  assert.deepEqual([e.credits, e.abyss.capHit], [CAP, false], 'exactly the cap is no cut');
});

test('abyss 2.2 A: the booster and CREDITS VERDOPPELN work on the capped credits, like after every run (decision 4)', () => {
  const p = opened({ boostUntil: NOW + DAY });
  const r = applyRunResult(p, exitAt(6, { creditsKept: 2000 }), { now: NOW });
  assert.equal(CONFIG.boost.multiplier, 2);
  assert.deepEqual([r.credits, r.boostCredits], [CAP, CAP], 'the booster doubles the capped 600, not the 2.000');
  const before = p.credits;
  const d = applyAdDouble(p, r, { ad: false });
  assert.deepEqual([d.ok, d.credits, p.credits - before], [true, CAP, CAP]);
});

test('abyss 2.2 A: no heat note after an abyss run, not even for a summary the sim never writes', () => {
  for (const heat of [6, 10]) {
    const p = opened({ heat, bestHeat: 10 });
    // an exit without a depth boss cannot happen (the golden portal follows the boss) – the note would read
    // „Heat steigt erst, wenn du nach dem Zonen-Boss extrahierst“
    const r = applyRunResult(p, exitAt(4, { bossKilled: false, zoneCleared: false }), { now: NOW });
    assert.deepEqual([r.heatAfter, p.heat], [heat, heat]);
    assert.ok(!r.notes.some((n) => n.icon === 'heat'), 'heat ' + heat + ': ' + JSON.stringify(r.notes));
    const d = applyRunResult(p, abyssRun(2), { now: NOW });
    assert.ok(!d.notes.some((n) => n.icon === 'heat'), 'death at heat ' + heat);
  }
});

test('abyss 2.2 A: the run that beats TEMPEST for the first time opens the abyss – reward.abyssUnlocked and a note', () => {
  const p = beforeTempest();
  assert.equal(menuModel(p, NOW).abyss, null);
  const tempest = { runId: 'tempest-1', outcome: 'extracted', retention: 1, credits: 500, creditsKept: 500, time: 640, kills: 4000, level: 40, heat: 6, zoneIndex: 3, characterId: 'vex', daily: false, bossKilled: true, zoneCleared: true, miniBossKills: 3, abandoned: false };
  const r = applyRunResult(p, tempest, { now: NOW });
  assert.equal(r.abyssUnlocked, true);
  assert.deepEqual(r.notes.filter((n) => n.icon === 'down'), [{ text: 'DER ABGRUND ist offen', kind: 'info', icon: 'down' }]);
  assert.equal(r.abyss, null, 'a normal run');
  assert.equal(p.zoneBest[3].cleared, true);
  assert.notEqual(menuModel(p, NOW).abyss, null, 'the tile is there');
  assert.equal(p.selected.abyss, false, 'not chosen for the player');
  // the next TEMPEST kill opens nothing new
  const again = applyRunResult(p, { ...tempest, runId: 'tempest-2' }, { now: NOW });
  assert.equal(again.abyssUnlocked, false);
  assert.ok(!again.notes.some((n) => n.icon === 'down'));
  // a run in ION-STURM without the boss, or a death before it, opens nothing
  const q = beforeTempest();
  assert.equal(applyRunResult(q, { ...tempest, runId: 't3', bossKilled: false, zoneCleared: false }, { now: NOW }).abyssUnlocked, false);
  assert.equal(abyssUnlocked(q), false);
});

test('abyss 2.2 A: the daily and the weekly flag win over summary.abyss – no abyss record from them', () => {
  const p = opened();
  const daily = applyRunResult(p, abyssRun(6, { daily: true, zoneIndex: 0 }), { now: NOW });
  assert.equal(daily.abyss, null);
  assert.notEqual(daily.daily, null, 'booked as the daily run it says it is');
  const plan = weekPlan(W1);
  const weekly = applyRunResult(
    p,
    abyssRun(6, { weekly: W1, seed: weekSeed(W1), mutators: plan.mutators.slice(), zoneIndex: plan.zoneIndex, characterId: plan.characterId }),
    { now: NOW },
  );
  assert.equal(weekly.abyss, null);
  assert.notEqual(weekly.weekly, null, 'booked as the weekly run it says it is');
  assert.deepEqual(p.abyss, EMPTY);
  assert.ok(!isAchievementUnlocked(p, 'abyss5'));
});

test('abyss 2.2 A: the abyss wears no relic – a relic in the summary wins nothing there', () => {
  const p = opened();
  const r = applyRunResult(p, exitAt(6, { relic: CONFIG.relics.order[0] }), { now: NOW });
  assert.equal(r.relic, null);
  assert.deepEqual(p.relics.wins, {});
});

test('abyss 2.2 A: missions count, but an exit from the abyss is no extraction in ION-STURM (zoneExtractions)', () => {
  const exit = exitAt(6);
  const ion = { outcome: 'extracted', zoneIndex: 3, kills: 3000, bossKilled: true, daily: false };
  assert.equal(missionStat(exit, 'zoneExtractions', 3), 0);
  assert.equal(missionStat(ion, 'zoneExtractions', 3), 1, 'a normal extraction in ION-STURM still counts');
  assert.deepEqual(['extractions', 'kills', 'bossKills', 'runs'].map((k) => missionStat(exit, k)), [1, 3000, 1, 1], 'everything else counts');
  // end to end: the mission „Extrahiere im Ion-Sturm“ stays where it is after an abyss exit
  const p = opened();
  p.missions = { day: dayKey(NOW), list: [{ id: 'ionExtract', tier: 0, progress: 0, done: false }], swaps: 0 };
  applyRunResult(p, exitAt(6, { kills: 0, level: 1 }), { now: NOW });
  const m = p.missions.list.find((e) => e.id === 'ionExtract');
  assert.deepEqual([m.progress, m.done === true], [0, false]);
  applyRunResult(p, { runId: 'ion-1', outcome: 'extracted', retention: 1, credits: 100, creditsKept: 100, time: 200, kills: 0, level: 1, heat: 6, zoneIndex: 3, characterId: 'vex', daily: false, bossKilled: false, zoneCleared: false, abandoned: false }, { now: NOW });
  assert.equal(p.missions.list.find((e) => e.id === 'ionExtract').done, true, 'the normal one completes it');
});

test('abyss 2.2 A: achievements – stat abyssDepth is the best depth; abyss5–20 give a title and show a frame, abyss25 the skin, never credits', () => {
  assert.equal(achievementValue(defaultProfile(NOW), 'abyssDepth'), 0);
  assert.equal(achievementValue({ abyss: { best: 7.9 } }, 'abyssDepth'), 7);
  for (const bad of [{}, { abyss: 'x' }, { abyss: { best: 'x' } }, { abyss: { best: -4 } }, null]) {
    assert.equal(achievementValue(bad, 'abyssDepth'), 0, JSON.stringify(bad));
  }
  for (const a of ABYSS_ACH) {
    assert.equal(a.icon, 'down');
    assert.ok(!('credits' in a.reward) && !('passXp' in a.reward), a.id + ': no credits, no pass XP');
  }
  const skin = CONFIG.cosmetics.skins.abyssal;
  assert.ok(skin, 'the skin of depth 25');
  // one look at everything: a save with depth 25
  const p = opened();
  p.abyss = { best: 25, time: 3100, runs: 9, exits: 2 };
  const credits = p.credits;
  const got = checkAchievements(p, NOW);
  assert.deepEqual(got.map((a) => [a.id, a.rewardText]), [
    ['abyss5', 'Titel „Taucher“ + Kartenrahmen Bronze'],
    ['abyss10', 'Titel „Tiefgänger“ + Kartenrahmen Silber'],
    ['abyss15', 'Titel „Schattenläufer“ + Kartenrahmen Gold'],
    ['abyss20', 'Titel „Abgrundläufer“ + Animierter Meister-Rahmen'],
    ['abyss25', 'Skin „' + skin.name + '“'],
  ]);
  assert.deepEqual(got.map((a) => a.icon), ['down', 'down', 'down', 'down', 'down']);
  assert.equal(p.credits, credits, 'no credits');
  assert.ok(p.cosmetics.owned.includes('abyssal'), 'abyss25 grants the skin');
  for (const a of ABYSS_ACH) assert.ok(isAchievementUnlocked(p, a.id), a.id);
  assert.deepEqual(checkAchievements(p, NOW), [], 'once');
  // the list shows the frame in the reward text before it is reached, and the progress to it
  const q = opened();
  q.abyss = { best: 11, time: 1300, runs: 3, exits: 1 };
  checkAchievements(q, NOW);
  const view = achievementsView(q).filter((a) => a.id.startsWith('abyss'));
  assert.deepEqual(view.map((a) => [a.id, a.unlocked, a.rewardText, a.progressText]), [
    ['abyss5', true, 'Titel „Taucher“ + Kartenrahmen Bronze', '5 / 5'],
    ['abyss10', true, 'Titel „Tiefgänger“ + Kartenrahmen Silber', '10 / 10'],
    ['abyss15', false, 'Titel „Schattenläufer“ + Kartenrahmen Gold', '11 / 15'],
    ['abyss20', false, 'Titel „Abgrundläufer“ + Animierter Meister-Rahmen', '11 / 20'],
    ['abyss25', false, 'Skin „' + skin.name + '“', '11 / 25'],
  ]);
});

test('abyss 2.2 A: the run that reaches depth 5 brings abyss5 – depth 4 nothing', () => {
  const p = opened();
  assert.deepEqual(applyRunResult(p, abyssRun(4), { now: NOW }).achievements, []);
  const r = applyRunResult(p, abyssRun(5), { now: NOW });
  assert.deepEqual(r.achievements.map((a) => [a.id, a.reward, a.rewardText]), [['abyss5', { title: 'Taucher' }, 'Titel „Taucher“ + Kartenrahmen Bronze']]);
  assert.deepEqual([r.abyss.frame, r.abyss.title, r.abyss.next], ['bronze', 'Taucher', 10]);
});

test('abyss 2.2 A: menuModel().abyss – no tile while closed (the menu as before), then depth, frame, title and the next goal', () => {
  assert.equal(menuModel(defaultProfile(NOW), NOW).abyss, null);
  assert.equal(menuModel(beforeTempest(), NOW).abyss, null);
  const p = opened();
  const m = menuModel(p, NOW).abyss;
  assert.deepEqual(m, {
    selected: false, best: 0, time: 0, frame: '', title: '', isNew: true, next: 5,
    name: 'DER ABGRUND', desc: 'Endlos – wie tief kommst du?', bestText: '', timeText: '', nextText: 'Nächster Titel bei Tiefe 5',
    palette: { ...CONFIG.abyss.zone.palette },
  });
  m.palette.bg = '#fff';
  assert.notEqual(CONFIG.abyss.zone.palette.bg, '#fff', 'the palette is a copy');
  selectAbyss(p, true);
  assert.equal(menuModel(p, NOW).abyss.selected, true);
  p.abyss = { best: 16, time: 1950, runs: 4, exits: 1 };
  const before = clone(p);
  const d = menuModel(p, NOW).abyss;
  assert.deepEqual(p, before, 'views never mutate the profile');
  assert.deepEqual(
    [d.best, d.time, d.frame, d.title, d.isNew, d.next, d.bestText, d.timeText, d.nextText],
    [16, 1950, 'gold', 'Schattenläufer', false, 20, 'Beste Tiefe 16', '32:30', 'Nächster Titel bei Tiefe 20'],
  );
  p.abyss = { best: 25, time: 3100, runs: 9, exits: 2 };
  const e = menuModel(p, NOW).abyss;
  assert.deepEqual([e.frame, e.title, e.next, e.nextText], ['master', 'Abgrundläufer', null, '']);
  // runs without a depth (a broken block) still count as played
  p.abyss = { best: 0, time: 0, runs: 2, exits: 0 };
  assert.deepEqual([menuModel(p, NOW).abyss.isNew, menuModel(p, NOW).abyss.bestText], [false, '']);
});

test('abyss 2.2 A: abyssResultModel – the results card of an abyss run, null for any other', () => {
  const p = opened();
  const r = applyRunResult(p, exitAt(11, { creditsKept: 900, time: 1302.7, abyssCap: true }), { now: NOW });
  assert.deepEqual(abyssResultModel(r.abyss), {
    depth: 11, depthText: 'Tiefe 11', time: 1302, timeText: '21:42', exited: true, headline: 'Ausgestiegen in Tiefe 11',
    best: 11, bestText: 'Beste Tiefe 11', prevBest: 0, isBest: true, isBestText: 'Neue beste Tiefe!',
    frame: 'silver', frameText: 'Kartenrahmen Silber', title: 'Tiefgänger', titleText: 'Titel „Tiefgänger“',
    next: 15, nextText: 'Nächster Titel bei Tiefe 15', capHit: true, cap: CAP, capText: 'Credit-Grenze erreicht (600)',
  });
  const d = abyssResultModel(applyRunResult(p, abyssRun(3), { now: NOW }).abyss);
  assert.deepEqual(
    [d.headline, d.depthText, d.bestText, d.isBest, d.isBestText, d.capText, d.frameText, d.titleText, d.nextText],
    ['Gefallen in Tiefe 3', 'Tiefe 3', 'Beste Tiefe 11', false, '', '', 'Kartenrahmen Silber', 'Titel „Tiefgänger“', 'Nächster Titel bei Tiefe 15'],
    'the card shows what the best depth earns',
  );
  const first = abyssResultModel(applyRunResult(opened(), abyssRun(2), { now: NOW }).abyss);
  assert.deepEqual([first.frame, first.frameText, first.title, first.titleText, first.next], ['', '', '', '', 5]);
  // nothing for another run, nothing from junk
  for (const bad of [null, undefined, {}, { depth: 0 }, { depth: '3' }, { depth: 2.5 }, 'x', []]) {
    assert.equal(abyssResultModel(bad), null, JSON.stringify(bad));
  }
  assert.equal(applyRunResult(opened(), { runId: 'n1', outcome: 'dead', time: 100, kills: 10, level: 2, zoneIndex: 0, characterId: 'vex', heat: 0, daily: false }, { now: NOW }).abyss, null);
  // a forged card stays in its lane: an unknown frame and a next goal below the best are dropped
  const f = abyssResultModel({ depth: 4, best: 12, frame: 'diamond', next: 10, cap: -1, time: -5 });
  assert.deepEqual([f.best, f.frame, f.frameText, f.next, f.nextText, f.cap, f.time], [12, '', '', null, '', 0, 0]);
});

// --- review L-A1: a marked summary with a broken depth fails closed -------------------------------------------------

const RELIC = CONFIG.relics.order.find((id) => relicActiveIn(id, 3)); // a relic that acts in ION-STURM
const MARKERS = ['abyss', 'abyssBosses', 'abyssCap', 'abyssDev', 'depth'];

/** A normal ION-STURM run after TEMPEST: extracted at heat 6, wearing a relic that acts there – a zone-4 run. */
function zone4Run(over = {}) {
  return {
    runId: 'zone4-' + ++seq,
    outcome: 'extracted',
    retention: 1,
    credits: 900,
    creditsKept: 900,
    time: 2400,
    kills: 9000,
    level: 60,
    heat: 6,
    zoneIndex: 3,
    characterId: 'vex',
    seed: 'zone4-seed-' + seq,
    daily: false,
    bossKilled: true,
    zoneCleared: true,
    miniBossKills: 3,
    portalsOpened: 2,
    chestsOpened: 0,
    abandoned: false,
    relic: RELIC,
    ...over,
  };
}

test('abyss 2.2 A review L-A1: hasAbyssMarker – any of abyss, abyssBosses, abyssCap, abyssDev or depth with a value; null and undefined are none', () => {
  assert.ok(RELIC, 'a relic that acts in ION-STURM');
  for (const k of MARKERS) {
    for (const v of [6, 0, -3, NaN, Infinity, '11', '', false, true, {}, []]) assert.equal(hasAbyssMarker({ ...zone4Run(), [k]: v }), true, k + ': ' + String(v));
    assert.equal(hasAbyssMarker({ ...zone4Run(), [k]: null }), false, k + ': null is no marker');
    assert.equal(hasAbyssMarker({ ...zone4Run(), [k]: undefined }), false, k + ': undefined is none');
  }
  assert.equal(hasAbyssMarker(zone4Run()), false, 'a normal summary');
  assert.equal(hasAbyssMarker(zone4Run(Object.fromEntries(MARKERS.map((k) => [k, null])))), false, 'every marker null');
  assert.equal(hasAbyssMarker(abyssRun(6)), true);
  assert.equal(hasAbyssMarker(abyssRun(6, { daily: true })), true, 'the marker alone – the daily and weekly flags are applyRunResult’s');
  for (const bad of [null, undefined, 'abyss', 42, [], true]) assert.equal(hasAbyssMarker(bad), false, String(bad));
});

test('abyss 2.2 A review L-A1: any abyss marker with a broken depth – at most 600 credits, heat, zones and the relic untouched, no record', () => {
  const huge = { credits: 1e9, creditsKept: 1e9 };
  for (const [over, why] of [
    [{ abyss: NaN, abyssCap: true }, 'abyss NaN, the cap flag set'],
    [{ abyss: 0 }, 'abyss 0'],
    [{ abyss: -3 }, 'abyss −3'],
    [{ abyss: '11' }, 'abyss as a string'],
    [{ abyss: 2.5 }, 'abyss not whole'],
    [{ depth: 7 }, 'only depth'],
    [{ abyssBosses: 1 }, 'only abyssBosses'],
    [{ abyssCap: false }, 'only abyssCap (false is a value)'],
    [{ abyssDev: true }, 'only abyssDev'],
  ]) {
    const p = opened();
    const before = clone(p);
    const s = zone4Run({ ...huge, ...over });
    const r = applyRunResult(p, s, { now: NOW });
    assert.equal(r.credits, CAP, why + ': at most the cap');
    assert.equal(p.best.credits, CAP, why + ': the record sees the cap');
    assert.equal(r.abyss, null, why + ': no abyss record without a valid depth');
    assert.deepEqual(p.abyss, before.abyss, why + ': the block untouched');
    assert.deepEqual([r.heatBefore, r.heatAfter, r.heatCap, p.heat, p.bestHeat], [6, 6, null, 6, 7], why + ': heat stays');
    assert.deepEqual(p.zoneBest, before.zoneBest, why + ': no zone record (ION-STURM’s time stays ' + before.zoneBest[3].time + ' s)');
    assert.deepEqual([p.zonesUnlocked, r.zoneUnlocked], [before.zonesUnlocked, null], why + ': no zone opens');
    assert.deepEqual([r.relic, p.relics.wins], [null, before.relics.wins], why + ': no relic');
    assert.ok(!r.notes.some((n) => n.icon === 'heat'), why + ': no heat note');
    assert.equal(missionStat(s, 'zoneExtractions', 3), 0, why + ': no extraction in ION-STURM');
    assert.equal(p.stats.runs, before.stats.runs + 1, why + ': the run itself counts');
  }
  // before TEMPEST such a summary beats nothing: ION-STURM stays unbeaten, the abyss closed
  const q = beforeTempest();
  const r = applyRunResult(q, zone4Run({ ...huge, abyss: NaN }), { now: NOW });
  assert.deepEqual([q.zoneBest[3].cleared, abyssUnlocked(q), r.abyssUnlocked, r.credits], [false, false, false, CAP]);
  // the mission „Extrahiere im Ion-Sturm“ stays where it is
  const m = opened();
  m.missions = { day: dayKey(NOW), list: [{ id: 'ionExtract', tier: 0, progress: 0, done: false }], swaps: 0 };
  applyRunResult(m, zone4Run({ depth: 7, kills: 0, level: 1 }), { now: NOW });
  assert.equal(m.missions.list.find((e) => e.id === 'ionExtract').progress, 0);
});

test('abyss 2.2 A QA (P5): a marked summary from an earlier zone with its boss beaten opens no zone – the guard holds where a next zone exists', () => {
  // the QA's mutant without `!abyss &&` before the zone unlock stayed green: the L-A1 tests above all play zone 4, which has
  // no next zone. Here the save has zones 1..had open and the marked run claims the boss of the last open one.
  for (const [had, zi] of [[1, 0], [2, 1], [3, 2]]) {
    for (const over of [{ abyss: 6 }, { abyss: NaN }, { abyssDev: true }, { depth: 'x' }]) {
      const p = opened();
      p.zonesUnlocked = had;
      p.zoneBest = p.zoneBest.map((b, i) => (i < had - 1 ? b : { time: 0, credits: 0, cleared: false, extractions: 0, extractHeat: 0 }));
      const q = load(p);
      const why = JSON.stringify(over) + ' in zone ' + (zi + 1) + ' of ' + had + ' open';
      assert.equal(q.zonesUnlocked, had, why + ': the save as set');
      const r = applyRunResult(q, zone4Run({ ...over, zoneIndex: zi, relic: null }), { now: NOW });
      assert.deepEqual([q.zonesUnlocked, r.zoneUnlocked], [had, null], why + ': no zone opens');
      assert.equal(q.zoneBest[zi].cleared, zi < had - 1, why + ': its boss stays unbeaten');
    }
  }
  // the same run without a marker opens the next zone – the case the guard is for
  const p = opened();
  p.zonesUnlocked = 2;
  p.zoneBest = p.zoneBest.map((b, i) => (i < 1 ? b : { time: 0, credits: 0, cleared: false, extractions: 0, extractHeat: 0 }));
  const q = load(p);
  const r = applyRunResult(q, zone4Run({ zoneIndex: 1, relic: null }), { now: NOW });
  assert.deepEqual([q.zonesUnlocked, r.zoneUnlocked], [3, 2], 'an unmarked zone-2 boss kill opens zone 3');
});

test('abyss 2.2 A review L-A1: a normal zone-4 run – without markers, or with abyss: null – is booked exactly as before', () => {
  const s = zone4Run({ runId: 'zone4-same' });
  const book = (summary) => {
    const p = opened();
    return { p, r: applyRunResult(p, summary, { now: NOW }) };
  };
  const a = book(s);
  for (const [summary, why] of [
    [{ ...s, abyss: null }, 'abyss: null'],
    [{ ...s, ...Object.fromEntries(MARKERS.map((k) => [k, null])) }, 'every marker null'],
    [{ ...s, abyss: undefined }, 'abyss: undefined'],
  ]) {
    const b = book(summary);
    assert.deepEqual(b.r, a.r, why + ': the same reward');
    assert.deepEqual(b.p, a.p, why + ': the same profile');
    assert.equal(missionStat(summary, 'zoneExtractions', 3), 1, why + ': an extraction in ION-STURM');
  }
  // what a zone-4 run books: all its credits, heat +1 after the boss (cap 10), ION-STURM's records, the relic win
  assert.deepEqual([a.r.credits, a.r.abyss, a.r.heatAfter, a.r.heatCap, a.p.heat], [900, null, 7, 10, 7]);
  assert.deepEqual(a.p.zoneBest[3], { time: 2400, credits: 900, cleared: true, extractions: 3, extractHeat: 6 });
  assert.deepEqual([a.r.relic, a.p.relics.wins], [RELIC, { [RELIC]: 1 }]);
  assert.deepEqual(a.p.abyss, EMPTY);
});
