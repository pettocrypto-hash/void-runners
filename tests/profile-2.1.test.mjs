// 2.1 profile step 3 → 4 (PLAN-2.1.md §3 and §6): the blocks `mastery` (raw XP per runner and weapon) and
// `weekly` (the weekly challenge), the one-time mastery start of a save from before 2.1, and what a newer
// build's save keeps. Real 2.0.4 saves and the way back to 2.0.4: tests/saves-2.0.4.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/config.js';
import { PROFILE_VERSION, SAVE_KEY, createProfileStorage, defaultProfile, migrateProfile, normalizeProfile } from '../src/meta/profile.js';
import * as S from '../src/meta/shop.js';

const NOW = Date.UTC(2026, 11, 9, 12); // Wednesday 09.12.2026
const clone = (v) => JSON.parse(JSON.stringify(v));
const load = (doc) => normalizeProfile(clone(doc), { now: NOW });
const ZERO_RUNNERS = { vex: 0, nova: 0, krait: 0 };
const ZERO_WEAPONS = { plasma: 0, drones: 0, chain: 0, wave: 0, railgun: 0, mines: 0 };
const EMPTY_WEEKLY = { lastRewardWeek: null, tierWeeks: [0, 0, 0], weeks: {} };
const entry = (score, at = 1000) => ({ score, time: 120.5, kills: 300, level: 12, extracted: true, characterId: 'nova', zoneIndex: 1, at, name: 'NeonFox' });

function backendOf(storage) {
  const m = new Map(Object.entries(storage || {}));
  return { map: m, getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
}

/** A save as 2.0.x wrote it: profile version 3, no 2.1 block (and no 2.2 block). */
function v3(over = {}) {
  const p = defaultProfile(NOW - 1000);
  delete p.mastery;
  delete p.weekly;
  delete p.relics;
  delete p.abyss; // 2.2 A
  delete p.selected.abyss;
  p.version = 3;
  return Object.assign(p, over);
}

test('profile 2.1: version 4 – every runner and weapon has its mastery entry, the weekly challenge starts empty', () => {
  assert.ok(PROFILE_VERSION >= 4, '2.1 = version 4 (2.2: 5, the relics – tests/relics-meta.test.mjs)');
  const p = defaultProfile(NOW);
  assert.equal(p.version, PROFILE_VERSION);
  assert.deepEqual(p.mastery, { runners: ZERO_RUNNERS, weapons: ZERO_WEAPONS });
  assert.deepEqual(Object.keys(p.mastery.runners), Object.keys(CONFIG.characters), 'config order');
  assert.deepEqual(Object.keys(p.mastery.weapons), Object.keys(CONFIG.weapons), 'config order');
  assert.deepEqual(p.weekly, EMPTY_WEEKLY);
  assert.equal(p.weekly.tierWeeks.length, CONFIG.weekly.tiers.length, 'one counter per reward tier');
  const q = defaultProfile(NOW);
  assert.notEqual(q.mastery.runners, p.mastery.runners, 'every profile gets its own objects');
  assert.notEqual(q.weekly.weeks, p.weekly.weeks);
  assert.deepEqual(load(p), p, 'a default profile survives the normalisation unchanged');
});

test('profile 2.1: mastery XP is a whole number from 0 on – wrong types, negatives and unknown ids never reach the profile', () => {
  const p = load({
    version: 4,
    mastery: {
      runners: { vex: 150.9, nova: -5, krait: 'abc', ghost: 300, 'bad key!': 7 },
      weapons: { plasma: '250', drones: 1e30, chain: NaN, wave: null, railgun: true, mines: 17999, zzz: 5 },
    },
  });
  assert.deepEqual(p.mastery.runners, { vex: 150, nova: 0, krait: 0 }, 'floored, never negative, an unknown runner dropped');
  assert.deepEqual(p.mastery.weapons, { plasma: 250, drones: 1e9, chain: 0, wave: 0, railgun: 0, mines: 17999 }, 'numeric strings count, a huge value is capped');
  for (const bad of [null, undefined, 'x', 42, [], true]) {
    assert.deepEqual(load({ version: 4, mastery: bad }).mastery, { runners: ZERO_RUNNERS, weapons: ZERO_WEAPONS }, String(bad));
    assert.deepEqual(load({ version: 4, mastery: { runners: bad, weapons: bad } }).mastery, { runners: ZERO_RUNNERS, weapons: ZERO_WEAPONS }, 'parts: ' + String(bad));
  }
  // a prototype key in the save is neither read nor written
  const evil = JSON.parse('{"version":4,"mastery":{"runners":{"__proto__":{"vex":999},"constructor":5},"weapons":{"__proto__":7}}}');
  const q = normalizeProfile(evil, { now: NOW });
  assert.deepEqual(q.mastery, { runners: ZERO_RUNNERS, weapons: ZERO_WEAPONS });
  assert.equal({}.vex, undefined);
});

test('profile 2.1: weekly – only real Mondays, the newest eight weeks, tier 0–3, the board like a daily board', () => {
  const mondays = ['2026-10-19', '2026-10-26', '2026-11-02', '2026-11-09', '2026-11-16', '2026-11-23', '2026-11-30', '2026-12-07', '2026-12-14', '2026-12-21'];
  const weeks = {};
  mondays.forEach((k, i) => (weeks[k] = { tier: i % 4, best: 1000 + i, runs: i + 1, board: [entry(900 + i)] }));
  Object.assign(weeks, {
    '2026-12-08': { tier: 3, best: 5, runs: 1, board: [] }, // a Tuesday
    '2026-02-30': { tier: 3, best: 5, runs: 1, board: [] }, // no date
    week51: { tier: 1 },
    '2026-12-28': 'x', // a Monday, but no entry
  });
  const p = load({ version: 4, weekly: { lastRewardWeek: '2026-12-21', tierWeeks: [9, 4, 1], weeks } });
  assert.deepEqual(Object.keys(p.weekly.weeks), mondays.slice(2).reverse(), 'the newest eight Mondays, newest first');
  assert.equal(CONFIG.weekly.historyWeeks, 8);
  assert.deepEqual(p.weekly.weeks['2026-12-21'], { tier: 1, best: 1009, runs: 10, board: [entry(909)] });
  assert.equal(p.weekly.lastRewardWeek, '2026-12-21');
  assert.deepEqual(p.weekly.tierWeeks, [9, 4, 1]);

  // one week, everything wrong that can be wrong
  const board = [];
  for (let i = 0; i < 14; i++) board.push(entry(100 * (i + 1), 5000 - i));
  board.push('x', null, 7);
  const q = load({
    version: 4,
    weekly: {
      lastRewardWeek: '2026-12-08',
      tierWeeks: [1, 5, 2, 8, 8],
      weeks: {
        '2026-12-07': { tier: 7, best: 3, runs: 2, board },
        '2026-11-30': { tier: -2, best: 'x', runs: -4, board: 'none' },
        '2026-11-23': { tier: 2.9, best: 777.7, runs: 3.2 },
      },
    },
  });
  assert.equal(q.weekly.lastRewardWeek, null, 'a Tuesday is no week');
  assert.deepEqual(q.weekly.tierWeeks, [5, 5, 2], 'three tiers; a week that reached tier 2 reached tier 1');
  const w = q.weekly.weeks['2026-12-07'];
  assert.equal(w.tier, 3, 'no tier above the last one');
  assert.equal(w.board.length, CONFIG.weekly.boardSize);
  assert.deepEqual(w.board.map((e) => e.score), [1400, 1300, 1200, 1100, 1000, 900, 800, 700, 600, 500], 'score ↓');
  assert.equal(w.best, 1400, 'never below the board');
  assert.equal(w.runs, 10, 'never fewer than the attempts kept');
  assert.deepEqual(q.weekly.weeks['2026-11-30'], { tier: 0, best: 0, runs: 0, board: [] });
  assert.deepEqual(q.weekly.weeks['2026-11-23'], { tier: 2, best: 777, runs: 3, board: [] });
  assert.deepEqual(load(q), q, 'normalising again changes nothing');
  assert.equal(JSON.stringify(load(q)), JSON.stringify(q), 'same order, same bytes');

  for (const bad of [null, undefined, 'x', 42, [], true]) {
    assert.deepEqual(load({ version: 4, weekly: bad }).weekly, EMPTY_WEEKLY, String(bad));
    assert.deepEqual(load({ version: 4, weekly: { lastRewardWeek: bad, tierWeeks: bad, weeks: bad } }).weekly, EMPTY_WEEKLY, 'parts: ' + String(bad));
  }
});

test('profile 2.1: a newer build\'s save keeps what this build does not know inside mastery and weekly', () => {
  const doc = {
    version: PROFILE_VERSION + 1,
    mastery: { runners: { vex: 500, zeta: 900, empty: 0, 'bad key!': 5 }, weapons: { plasma: 30, laser: 1200 }, titles: { selected: 'legend' } },
    weekly: {
      lastRewardWeek: '2026-12-07',
      tierWeeks: [6, 5, 4, 3, 2],
      streak: 4,
      weeks: { '2026-12-07': { tier: 5, best: 100, runs: 1, board: [], mutators: ['doubleHorde'] } },
    },
  };
  const p = load(doc);
  assert.equal(p.version, PROFILE_VERSION + 1);
  assert.deepEqual(p.mastery.runners, { ...ZERO_RUNNERS, vex: 500, zeta: 900 }, 'the unknown runner keeps its XP');
  assert.deepEqual(p.mastery.weapons, { ...ZERO_WEAPONS, plasma: 30, laser: 1200 });
  assert.deepEqual(p.mastery.titles, { selected: 'legend' });
  assert.deepEqual(p.weekly.tierWeeks, [6, 5, 4, 3, 2], 'counters of tiers this build does not have');
  assert.equal(p.weekly.streak, 4);
  assert.deepEqual(p.weekly.weeks['2026-12-07'], { tier: 5, best: 100, runs: 1, board: [], mutators: ['doubleHorde'] }, 'a paid tier 5 stays paid');
  assert.deepEqual(load(p), p, 'and it survives every further load');
  // the same data in a save of this version: unknown ids go, the tier is one of ours
  const own = load({ ...doc, version: PROFILE_VERSION });
  assert.deepEqual(own.mastery, { runners: { ...ZERO_RUNNERS, vex: 500 }, weapons: { ...ZERO_WEAPONS, plasma: 30 } });
  assert.deepEqual(own.weekly, { lastRewardWeek: '2026-12-07', tierWeeks: [6, 5, 4], weeks: { '2026-12-07': { tier: 3, best: 100, runs: 1, board: [] } } });
});

test('profile 2.1 (step 3 → 4): the mastery of an older save starts with what the save proves', () => {
  const seed = CONFIG.mastery.seed;
  assert.deepEqual(seed, { weapon: 100, evolved: 400, runner: 100 });
  assert.deepEqual(CONFIG.mastery.levels.slice(0, 2), [100, 400], 'a weapon in the book starts at level 1, an evolved one at level 2');
  const save = v3({
    characters: ['vex', 'nova'],
    stats: { ...defaultProfile(NOW).stats, runs: 12, deaths: 9, extractions: 3 },
    collection: { weapons: { plasma: true, drones: true, railgun: true }, evolutions: { plasmaStorm: true, singularity: true }, passives: {}, enemies: {}, abilities: {} },
  });
  const p = migrateProfile(clone(save), 3, { now: NOW });
  assert.equal(p.version, PROFILE_VERSION, '3 → 4 (2.2: → 5) in one load');
  assert.deepEqual(p.mastery.runners, { vex: 100, nova: 100, krait: 0 }, 'owned runners; KRAIT is not owned');
  assert.deepEqual(p.mastery.weapons, { plasma: 400, drones: 100, chain: 0, wave: 0, railgun: 100, mines: 400 }, 'the book; an evolution proves its weapon');
  assert.deepEqual(p.weekly, EMPTY_WEEKLY);
  // nothing else moved
  const rest = (o) => {
    const { version, mastery, weekly, lastSeenAt, ...r } = o;
    return r;
  };
  assert.deepEqual(rest(p), rest(load(save)), 'every field of 2.0.x as the normalisation of 2.0.x left it');

  // no run played: the save proves nothing about its runners
  const unplayed = migrateProfile(clone(v3({ characters: ['vex', 'nova', 'krait'] })), 3, { now: NOW });
  assert.deepEqual(unplayed.mastery, { runners: ZERO_RUNNERS, weapons: ZERO_WEAPONS });
  // the free runner is everyone's, also when the list is missing
  const noList = v3({ stats: { ...defaultProfile(NOW).stats, runs: 3, deaths: 3 } });
  delete noList.characters;
  assert.deepEqual(migrateProfile(clone(noList), 3, { now: NOW }).mastery.runners, { vex: 100, nova: 0, krait: 0 });
  // broken values prove nothing
  const broken = v3({
    characters: ['ghost', 7, null],
    stats: { runs: 'many' },
    collection: { weapons: { plasma: 'yes', drones: 1, zzz: true }, evolutions: { droneHalo: 'true', nope: true }, passives: 5 },
  });
  assert.deepEqual(migrateProfile(clone(broken), 3, { now: NOW }).mastery, { runners: ZERO_RUNNERS, weapons: ZERO_WEAPONS });
  for (const bad of [null, 'x', [], 5]) assert.doesNotThrow(() => migrateProfile(clone(v3({ collection: bad, stats: bad, characters: bad })), 3, { now: NOW }), String(bad));
  // XP already in the save is never lowered, the start value only fills in below it
  const kept = migrateProfile(clone({ ...save, mastery: { runners: { vex: 40, nova: 2600 }, weapons: { plasma: 900, drones: 5 } } }), 3, { now: NOW });
  assert.deepEqual(kept.mastery.runners, { vex: 100, nova: 2600, krait: 0 });
  assert.deepEqual(kept.mastery.weapons, { plasma: 900, drones: 100, chain: 0, wave: 0, railgun: 100, mines: 400 });
  // the values are config
  const keep = { ...seed };
  try {
    Object.assign(CONFIG.mastery.seed, { weapon: 250, evolved: 700, runner: 30 });
    const q = migrateProfile(clone(save), 3, { now: NOW });
    assert.deepEqual([q.mastery.weapons.drones, q.mastery.weapons.plasma, q.mastery.runners.vex], [250, 700, 30]);
  } finally {
    Object.assign(CONFIG.mastery.seed, keep);
  }
  // every older version walks through the step: a 1.1.2 save (version 2) and one without a version
  for (const from of [0, 1, 2]) {
    const old = migrateProfile(clone({ ...save, version: from }), from, { now: NOW });
    assert.deepEqual([old.version, old.mastery.weapons.plasma, old.mastery.runners.nova], [PROFILE_VERSION, 400, 100], 'from version ' + from);
  }
});

test('profile 2.1 (step 3 → 4): the start value is set once – a later load never touches earned XP', () => {
  const save = v3({
    stats: { ...defaultProfile(NOW).stats, runs: 5, deaths: 5 },
    collection: { weapons: { plasma: true, drones: true }, evolutions: {}, passives: {}, enemies: {}, abilities: {} },
  });
  const backend = backendOf({ [SAVE_KEY]: JSON.stringify(save) });
  const open = () => {
    const store = createProfileStorage({ backend, now: () => NOW });
    const res = store.load();
    return { store, res, p: res.data };
  };
  const a = open();
  assert.equal(a.res.migratedFrom, 3);
  assert.deepEqual([a.p.mastery.runners.vex, a.p.mastery.weapons.plasma, a.p.mastery.weapons.drones], [100, 100, 100]);
  // 2.1 play: XP earned, an evolution found, a runner bought, mastery spent to zero is impossible – but a
  // value below the start value must stay what it is
  a.p.mastery.weapons.drones = 130;
  a.p.mastery.weapons.plasma = 20;
  a.p.collection.evolutions.droneHalo = true;
  a.p.collection.weapons.chain = true;
  a.p.characters.push('krait');
  assert.equal(a.store.save(a.p), true);
  const b = open();
  assert.equal(b.res.migratedFrom, null, 'already the current version: the step does not run again');
  assert.deepEqual(b.p.mastery.weapons, { ...ZERO_WEAPONS, plasma: 20, drones: 130 }, 'no second start value: not for the new evolution, not for the new weapon');
  assert.deepEqual(b.p.mastery.runners, { vex: 100, nova: 0, krait: 0 }, 'a runner bought in 2.1 starts at 0');
  // a version-4 save that lost its block (damaged): zero, never a second start value
  const doc = JSON.parse(backend.getItem(SAVE_KEY));
  delete doc.mastery;
  delete doc.weekly;
  const c = normalizeProfile(doc, { now: NOW });
  assert.deepEqual(c.mastery, { runners: ZERO_RUNNERS, weapons: ZERO_WEAPONS });
  assert.deepEqual(c.weekly, EMPTY_WEEKLY);
});

test('profile 2.1 (guard): mastery and the weekly challenge are cosmetic – never part of the shop, its bonuses or Kernboost', () => {
  // ARCHITECTURE §29 C: a new level system gets its own profile block, never CONFIG.shop.upgrades
  for (const id of Object.keys(CONFIG.shop.upgrades)) assert.ok(!/mastery|weekly/i.test(id), id);
  const plain = normalizeProfile(defaultProfile(NOW), { now: NOW });
  plain.upgrades.hp = 2;
  const master = clone(plain);
  for (const id in master.mastery.runners) master.mastery.runners[id] = 1e9;
  for (const id in master.mastery.weapons) master.mastery.weapons[id] = 1e9;
  master.weekly = { lastRewardWeek: '2026-12-07', tierWeeks: [50, 50, 50], weeks: { '2026-12-07': { tier: 3, best: 99999, runs: 9, board: [entry(99999)] } } };
  const loaded = load(master);
  assert.equal(loaded.mastery.runners.vex, 1e9);
  assert.equal(loaded.overclockOpen, false, 'every mastery at its maximum opens no Kernboost');
  assert.equal(S.overclockUnlocked(loaded), false);
  assert.deepEqual(S.upgradesMaxed(loaded), S.upgradesMaxed(plain));
  assert.deepEqual(S.computeMetaBonuses(loaded), S.computeMetaBonuses(plain), 'no effect in a run');
  assert.equal(loaded.credits, plain.credits, 'and the load pays nothing');
});
