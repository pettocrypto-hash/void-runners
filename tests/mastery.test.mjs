// 2.1 mastery (PLAN-2.1.md §3): levels 1–10 for every runner and weapon from raw XP. Cosmetic only.
// Run XP follows the pass formula; a weapon held at the end gets the run's XP × (its level, + 1 when evolved) ÷ 6.
// Booked once per run in progression.applyRunResult, right after the collection book.
// The profile block, its start value for older saves and the Kernboost guard: tests/profile-2.1.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/config.js';
import * as M from '../src/meta/mastery.js';
import { runPassXp } from '../src/meta/battlepass.js';
import { MAX_MASTERY_XP, defaultProfile, normalizeProfile } from '../src/meta/profile.js';
import { applyAdDouble, applyRunResult } from '../src/meta/progression.js';

const NOW = Date.UTC(2026, 11, 9, 12);
const fresh = () => normalizeProfile(defaultProfile(NOW), { now: NOW });
// 5:00, 1000 kills, extracted, two mini-bosses, the zone boss: 40 + 15 + 25 + 30 + 40 = 150 XP
const summary = (over = {}) => ({
  outcome: 'extracted',
  time: 300,
  kills: 1000,
  level: 20,
  credits: 500,
  creditsKept: 500,
  retention: 1,
  heat: 0,
  zoneIndex: 0,
  characterId: 'nova',
  seed: 'm',
  daily: false,
  weapons: [
    { id: 'plasma', level: 5, evolved: true, damage: 1 },
    { id: 'drones', level: 3, evolved: false, damage: 1 },
    { id: 'chain', level: 1, evolved: false, damage: 1 },
  ],
  passives: {},
  evolutions: ['plasmaStorm'],
  enemyKills: {},
  miniBossKills: 2,
  bossKilled: true,
  zoneCleared: true,
  runId: 'mastery-1',
  ...over,
});

test('mastery: the level table – ten levels, never changed, only ever appended', () => {
  // nobody may lose a level: these ten thresholds stay what they are (new levels go behind them)
  assert.deepEqual(CONFIG.mastery.levels.slice(0, 10), [100, 400, 900, 1700, 3000, 4800, 7200, 10200, 13800, 18000]);
  assert.deepEqual(M.masteryLevels(), CONFIG.mastery.levels);
  assert.ok(M.masteryLevels().every((xp, i, a) => Number.isInteger(xp) && xp > (i ? a[i - 1] : 0)), 'whole and rising');
  for (const [xp, level] of [[0, 0], [99, 0], [100, 1], [399, 1], [400, 2], [899, 2], [900, 3], [2999, 4], [3000, 5], [17999, 9], [18000, 10], [1e9, 10], [1e30, 10]]) {
    assert.equal(M.masteryLevel(xp), level, xp + ' XP');
  }
  for (const bad of [-5, NaN, Infinity, 'x', null, undefined, {}]) assert.equal(M.masteryLevel(bad), 0, String(bad));
  assert.deepEqual(M.masteryInfo(0), { xp: 0, level: 0, maxLevel: 10, max: false, floor: 0, next: 100, pct: 0 });
  assert.deepEqual(M.masteryInfo(250), { xp: 250, level: 1, maxLevel: 10, max: false, floor: 100, next: 400, pct: 0.5 });
  assert.deepEqual(M.masteryInfo(18000), { xp: 18000, level: 10, maxLevel: 10, max: true, floor: 18000, next: null, pct: 1 });
  assert.deepEqual(M.masteryInfo(25000.7), { xp: 25000, level: 10, maxLevel: 10, max: true, floor: 18000, next: null, pct: 1 });
  // a broken table ends at the first threshold that does not rise – never a level nobody can reach or tell apart
  const keep = CONFIG.mastery.levels;
  try {
    CONFIG.mastery.levels = [100, 400, 400, 900];
    assert.deepEqual(M.masteryLevels(), [100, 400]);
    assert.equal(M.masteryLevel(5000), 2);
    CONFIG.mastery.levels = 'x';
    assert.deepEqual([M.masteryLevels(), M.masteryLevel(5000), M.masteryInfo(50).max], [[], 0, true]);
  } finally {
    CONFIG.mastery.levels = keep;
  }
});

test('mastery: a run gives the XP of the pass formula – time, kills, extraction, mini-bosses, zone boss', () => {
  assert.deepEqual(CONFIG.pass.runXp, { perMinute: 8, perKill: 0.015, extract: 25, miniBoss: 15, boss: 40 });
  assert.equal(M.runMasteryXp(summary()), 150);
  assert.equal(M.runMasteryXp(summary()), runPassXp(summary()));
  assert.equal(M.runMasteryXp(summary({ outcome: 'dead', bossKilled: false, zoneCleared: false, miniBossKills: 0, time: 90, kills: 200 })), 15, '1:30 and 200 kills: 12 + 3');
  // what is not in the summary gives nothing: credits, heat, the daily flag
  assert.equal(M.runMasteryXp(summary({ credits: 9e6, creditsKept: 9e6, heat: 10, daily: true })), 150);
  for (const bad of [null, undefined, 'x', [], 7]) assert.equal(M.runMasteryXp(bad), 0, String(bad));
});

test('mastery: a weapon gets the run\'s XP by its level – an evolved weapon at level 5 gets all of it', () => {
  assert.equal(CONFIG.mastery.weaponShare, 6);
  const share = (level, evolved) => M.weaponMasteryXp(150, { id: 'plasma', level, evolved });
  assert.deepEqual([1, 2, 3, 4, 5].map((l) => share(l, false)), [25, 50, 75, 100, 125]);
  assert.equal(share(5, true), 150, 'all of it');
  assert.equal(share(3, true), 100);
  assert.equal(share(9, true), 150, 'never more than the run');
  assert.equal(M.weaponMasteryXp(100, { level: 1, evolved: false }), 16, 'floored');
  for (const bad of [0, -2, NaN, 'x', undefined]) assert.equal(share(bad, true), 0, 'level ' + String(bad));
  for (const bad of [null, 'plasma', 5, []]) assert.equal(M.weaponMasteryXp(150, bad), 0);
});

test('mastery: one run books its runner and every weapon held at the end – unknown ids and repeats get nothing', () => {
  const p = fresh();
  const r = M.applyRunToMastery(p, summary());
  assert.equal(r.xp, 150);
  assert.deepEqual(r.runner, { id: 'nova', gain: 150, xp: 150, level: 1, levelBefore: 0 });
  assert.deepEqual(r.weapons, [
    { id: 'plasma', gain: 150, xp: 150, level: 1, levelBefore: 0 },
    { id: 'drones', gain: 75, xp: 75, level: 0, levelBefore: 0 },
    { id: 'chain', gain: 25, xp: 25, level: 0, levelBefore: 0 },
  ]);
  assert.deepEqual(r.levelUps, [{ kind: 'runner', id: 'nova', level: 1 }, { kind: 'weapon', id: 'plasma', level: 1 }]);
  assert.deepEqual(p.mastery.runners, { vex: 0, nova: 150, krait: 0 }, 'only the runner of the run');
  assert.deepEqual(p.mastery.weapons, { plasma: 150, drones: 75, chain: 25, wave: 0, railgun: 0, mines: 0 });
  assert.equal(M.masteryXp(p, 'runners', 'nova'), 150);
  assert.equal(M.masteryXp(p, 'weapons', 'drones'), 75);
  assert.equal(M.masteryXp(p, 'weapons', 'laser'), 0);
  assert.equal(M.masteryXp(p, 'skins', 'nova'), 0);

  // several levels in one run are all reported, in order
  const q = fresh();
  q.mastery.runners.vex = 390;
  const big = M.applyRunToMastery(q, summary({ characterId: 'vex', time: 3600, kills: 20000, weapons: [] }));
  assert.equal(big.xp, 480 + 300 + 25 + 30 + 40);
  assert.deepEqual(big.runner, { id: 'vex', gain: 875, xp: 1265, level: 3, levelBefore: 1 });
  assert.deepEqual(big.levelUps, [{ kind: 'runner', id: 'vex', level: 2 }, { kind: 'runner', id: 'vex', level: 3 }]);

  // an unknown runner, unknown weapons, a weapon listed twice, broken entries
  const s = fresh();
  const odd = M.applyRunToMastery(s, summary({ characterId: 'ghost', weapons: [{ id: 'laser', level: 5, evolved: true }, { id: 'plasma', level: 2 }, { id: 'plasma', level: 5, evolved: true }, null, 'x', { id: 'mines', level: 0 }] }));
  assert.equal(odd.runner, null);
  assert.deepEqual(odd.weapons, [{ id: 'plasma', gain: 50, xp: 50, level: 0, levelBefore: 0 }], 'the first listing counts');
  assert.deepEqual(s.mastery.runners, { vex: 0, nova: 0, krait: 0 });
  assert.deepEqual(Object.keys(s.mastery.runners).concat(Object.keys(s.mastery.weapons)).length, 9, 'no stray id written');
  // a run without XP (0 s) books nothing; XP stops at the cap
  assert.deepEqual(M.applyRunToMastery(fresh(), summary({ time: 0, kills: 0, outcome: 'dead', miniBossKills: 0, bossKilled: false, zoneCleared: false })), { xp: 0, runner: null, weapons: [], levelUps: [] });
  const cap = fresh();
  cap.mastery.runners.nova = MAX_MASTERY_XP - 10;
  assert.deepEqual(M.applyRunToMastery(cap, summary({ weapons: [] })).runner, { id: 'nova', gain: 10, xp: MAX_MASTERY_XP, level: 10, levelBefore: 10 });
  // a profile without the block (a raw object) gets it
  const raw = {};
  assert.equal(M.applyRunToMastery(raw, summary()).runner.xp, 150);
  assert.equal(raw.mastery.weapons.plasma, 150);
  for (const bad of [null, 'x', 5]) assert.deepEqual(M.applyRunToMastery(bad, summary()), { xp: 0, runner: null, weapons: [], levelUps: [] });
});

test('mastery: applyRunResult books it once per run – daily runs count, the ad double and the booster add nothing', () => {
  const p = fresh();
  p.characters.push('nova');
  const reward = applyRunResult(p, summary(), { now: NOW });
  assert.equal(reward.duplicate, false);
  assert.equal(reward.mastery.xp, 150);
  assert.deepEqual(reward.mastery.runner, { id: 'nova', gain: 150, xp: 150, level: 1, levelBefore: 0 });
  assert.equal(reward.mastery.xp, reward.passXp, 'the same XP the pass got for this run');
  assert.deepEqual(p.mastery.weapons, { plasma: 150, drones: 75, chain: 25, wave: 0, railgun: 0, mines: 0 });
  // the same run again (a second window, a pending death credited twice): nothing
  const again = applyRunResult(p, summary(), { now: NOW + 1000 });
  assert.equal(again.duplicate, true);
  assert.equal(again.mastery, null);
  assert.equal(p.mastery.runners.nova, 150);
  // CREDITS VERDOPPELN pays credits, never XP
  const before = JSON.stringify(p.mastery);
  applyAdDouble(p, reward, { now: NOW + 2000 });
  assert.equal(JSON.stringify(p.mastery), before);
  // a daily run counts like any other
  const daily = applyRunResult(p, summary({ runId: 'mastery-daily', daily: true, seed: 'daily-2026-12-09', characterId: 'krait' }), { now: NOW + 3000 });
  assert.equal(daily.mastery.runner.id, 'krait');
  assert.equal(p.mastery.runners.krait, 150, 'the lent runner of the daily earns its XP');
  // the credit booster doubles credits, not XP
  const plain = fresh();
  const boosted = fresh();
  boosted.boostUntil = NOW + 86400000;
  const a = applyRunResult(plain, summary({ runId: 'b1' }), { now: NOW });
  const b = applyRunResult(boosted, summary({ runId: 'b1' }), { now: NOW });
  assert.ok(b.boostCredits > 0 && a.boostCredits === 0, 'the booster is on');
  assert.deepEqual(b.mastery, a.mastery);
  assert.deepEqual(boosted.mastery, plain.mastery);
  // the booked profile is a valid save: it survives a load unchanged
  assert.deepEqual(normalizeProfile(JSON.parse(JSON.stringify(p)), { now: NOW + 3000 }).mastery, p.mastery);
});
