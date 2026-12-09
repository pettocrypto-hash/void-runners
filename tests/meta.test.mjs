// Meta + save tests (node:test, ARCHITECTURE §13.7, §14.9): core/storage.js against a fake Map backend
// (new, load, corrupt JSON → backup, quota → onError + in-memory, legacy import, migration +
// normalisation, future versions), the profile rules (v1 and the stage-3 v2 blocks, migration 1 → 2,
// corrupt and hostile values), the shop (costs, max, credits, characters, arsenal, skins, selection),
// computeMetaBonuses, applyRunResult (heat bounds, credits, idempotency, zone unlock, records,
// statistics, missions / daily / collection / pass / achievements / notes / ad double), core/time.js
// (local and UTC days across DST, odd offsets and zone changes), the daily challenge, login bonus,
// missions, mining bot, near-miss notes, rewards / purchases and the view models (shapes, German
// numbers). Pure and fast (< 3 s).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { CONFIG } from '../src/config.js';
import { createStorage, getDefaultBackend } from '../src/core/storage.js';
import { DAY_MS, HOUR_MS, dayIndex, dayKey, daysBetween, formatCountdown, isDayKey, keyOfIndex, msUntilNextDay } from '../src/core/time.js';
import { createWorld } from '../src/game/world.js';
import {
  DEFAULT_SETTINGS,
  LEGACY_KEYS,
  MAX_CREDITS,
  NAME_MAX,
  PROFILE_VERSION,
  RECENT_RUNS,
  SAVE_KEY,
  createProfileStorage,
  defaultProfile,
  markHint,
  migrateProfile,
  normalizeName,
  normalizeProfile,
  readLegacy,
  setProfileName,
  setSetting,
  touchClock,
  touchProfile,
} from '../src/meta/profile.js';
import {
  buy,
  buyCharacter,
  buyOverclock,
  buyUpgrade,
  buyWeapon,
  canBuyCharacter,
  canBuyOverclock,
  canBuyUpgrade,
  canBuyWeapon,
  computeMetaBonuses,
  countAffordable,
  grantCredits,
  overclockCost,
  overclockLevel,
  overclockMaxLevel,
  overclockUnlocked,
  selectCharacter,
  selectZone,
  upgradeCost,
  upgradeLevel,
  upgradesMaxed,
} from '../src/meta/shop.js';
import {
  applyAdDouble,
  applyRunResult,
  heatInfo,
  markSeen,
  nextHeat,
  noteInterstitial,
  noteRewardedAd,
  refreshMeta,
  runBooked,
} from '../src/meta/progression.js';
import {
  characterBars,
  dailyModel,
  fmtInt,
  fmtMul,
  fmtNum,
  fmtPct,
  fmtSigned,
  fmtTime,
  heatDetail,
  heatLabel,
  heatStep,
  loginModel,
  menuModel,
  missionsModel,
  nextThreat,
  portalModel,
  shopModel,
  upgradeEffectText,
} from '../src/meta/views.js';
import { dailyBest, dailyBoard, dailyDayOf, dailyInfo, dailyRewardDue, dailyScore, recordDaily } from '../src/meta/daily.js';
import { claimLogin, loginReward, loginStatus } from '../src/meta/login.js';
import { applyRunToMissions, draftMissions, ensureMissions, missionStat, missionView, swapMission, swapsLeft } from '../src/meta/missions.js';
import { claimMining, miningRate, miningStatus } from '../src/meta/mining.js';
import { skinOrder } from '../src/meta/cosmetics.js';
import { nearMissNotes } from '../src/meta/nearmiss.js';
import { applyPurchase, grantReward, isNoAds, markOfferShown, offerDue } from '../src/meta/rewards.js';
import { passView, seasonBounds, seasonInfo, seasonTheme } from '../src/meta/battlepass.js';

// Local days depend on the device zone: the file runs in Berlin unless a test switches (withTZ).
const BASE_TZ = 'Europe/Berlin';
process.env.TZ = BASE_TZ;

const NOW = Date.UTC(2026, 10, 3, 10, 0, 0); // Tue 2026-11-03 11:00 in Berlin, pass season 1
const KEY = 'test.save';
const ZONES = CONFIG.zones.length;
const HEAT_MAX = CONFIG.heat.max;
const H = HOUR_MS;

// ---------------------------------------------------------------------------------------------
// helpers

/** localStorage stand-in: Map-backed, optional quota (chars), switchable read/write failures. */
function fakeBackend(init = {}, quota = Infinity) {
  const map = new Map(Object.entries(init));
  const used = () => {
    let n = 0;
    for (const [k, v] of map) n += k.length + v.length;
    return n;
  };
  const b = {
    map,
    failSet: false,
    failGet: false,
    writes: 0,
    keyWrites: {},
    getItem(k) {
      if (b.failGet) throw new Error('SecurityError: storage blocked');
      return map.has(k) ? map.get(k) : null;
    },
    setItem(k, v) {
      const s = String(v);
      const old = map.has(k) ? k.length + map.get(k).length : 0;
      if (b.failSet || used() - old + k.length + s.length > quota) {
        const e = new Error('The quota has been exceeded.');
        e.name = 'QuotaExceededError';
        throw e;
      }
      map.set(k, s);
      b.writes++;
      b.keyWrites[k] = (b.keyWrites[k] || 0) + 1;
    },
    removeItem(k) {
      map.delete(k);
    },
  };
  return b;
}

/** Generic storage with a recognisable migration (version 2, records the source version). */
function makeStore(backend, extra = {}) {
  const errors = [];
  const store = createStorage({
    key: KEY,
    version: 2,
    migrate(raw, from) {
      if (raw.boom) throw new Error('bad data');
      return { ...raw, version: 2, from };
    },
    defaults: () => ({ version: 2, fresh: true }),
    backend,
    debounceMs: 0,
    onError: (e) => errors.push(e.code),
    ...extra,
  });
  return { store, errors };
}

const clone = (v) => JSON.parse(JSON.stringify(v));

/** Runs fn with the stage-2 heat rates, so the text tests below hold through a heat rebalance. */
function withHeatRates(fn) {
  const Hc = CONFIG.heat;
  const saved = { ...Hc };
  Object.assign(Hc, { spawnRate: 0.15, hp: 0.12, speed: 0.03, damage: 0.05, credits: 0.25 });
  try {
    fn();
  } finally {
    Object.assign(Hc, saved);
  }
}

/** Runs fn in another device time zone (process.env.TZ is read live by Date). */
function withTZ(tz, fn) {
  process.env.TZ = tz;
  try {
    return fn();
  } finally {
    process.env.TZ = BASE_TZ;
  }
}

function summary(over = {}) {
  return {
    runId: 'run-1',
    outcome: 'dead',
    time: 200,
    kills: 300,
    level: 12,
    credits: 400,
    creditsKept: 120,
    retention: 0.3,
    heat: 0,
    bestCombo: 40,
    damageDealt: 12345,
    zoneIndex: 0,
    characterId: 'vex',
    seed: 'abc',
    daily: false,
    weapons: [{ id: 'plasma', level: 5, evolved: true, damage: 9000 }],
    passives: { overclock: 2 },
    evolutions: ['plasmaStorm'],
    enemyKills: { glitch: 250 },
    miniBossKills: 1,
    bossKilled: false,
    zoneCleared: false,
    chestsOpened: 1,
    revivesUsed: 0,
    abandoned: false,
    deathContext: null,
    ...over,
  };
}

function missionTarget(m) {
  const def = CONFIG.missions.pool.find((d) => d.id === m.id);
  return def.n[m.tier];
}

/**
 * Silences the stage-3 income for stage-2 credit arithmetic: every achievement unlocked and the
 * missions of the day of `now` finished (both stay finished on that day).
 */
function quiet(p, now = NOW) {
  for (const a of CONFIG.achievements) p.achievements[a.id] = 1;
  const day = dayKey(now);
  p.missions = { day, list: draftMissions(p, day).map((m) => ({ ...m, progress: missionTarget(m), done: true })), swaps: 0 };
  return p;
}

/** Every number in a value tree is finite, every string free of NaN/undefined/[object. */
function assertClean(value, path = 'model') {
  if (typeof value === 'number') assert.ok(Number.isFinite(value), `${path} is ${value}`);
  else if (typeof value === 'string') assert.ok(!/NaN|undefined|\[object|Infinity/.test(value), `${path} = "${value}"`);
  else if (Array.isArray(value)) value.forEach((v, i) => assertClean(v, `${path}[${i}]`));
  else if (value && typeof value === 'object') for (const k in value) assertClean(value[k], `${path}.${k}`);
}

/** German display strings: no decimal point (thousands dots are followed by exactly 3 digits). */
function assertGermanNumbers(value, path = 'model') {
  if (typeof value === 'string') {
    assert.ok(!/\d\.(?!\d{3}(?!\d))/.test(value), `${path} = "${value}" uses a decimal point`);
  } else if (Array.isArray(value)) value.forEach((v, i) => assertGermanNumbers(v, `${path}[${i}]`));
  else if (value && typeof value === 'object') {
    for (const k in value) if (k !== 'desc' && k !== 'version' && k !== 'title') assertGermanNumbers(value[k], `${path}.${k}`);
  }
}

// ---------------------------------------------------------------------------------------------
// core/storage.js

test('storage: empty backend → defaults, nothing written by load', () => {
  const b = fakeBackend();
  const { store, errors } = makeStore(b);
  const r = store.load();
  assert.deepEqual(r, { data: { version: 2, fresh: true }, source: 'new', migratedFrom: null, error: null });
  assert.equal(b.writes, 0);
  assert.deepEqual(errors, []);
});

test('storage: save → load from main, backup copied once per session', () => {
  const b = fakeBackend();
  const { store } = makeStore(b);
  assert.equal(store.save({ version: 2, credits: 5 }), true);
  const r = store.load();
  assert.equal(r.source, 'main');
  assert.equal(r.data.credits, 5);
  assert.equal(r.migratedFrom, null);
  assert.equal(b.map.get(KEY + '.bak'), b.map.get(KEY), 'backup = last good loaded state');
  store.save({ version: 2, credits: 9 });
  const writes = b.writes;
  store.load();
  assert.equal(b.writes, writes, 'second load in the same session does not rewrite the backup');
  assert.equal(JSON.parse(b.map.get(KEY + '.bak')).credits, 5);
  // the next session copies the newer state
  const next = makeStore(b).store;
  assert.equal(next.load().data.credits, 9);
  assert.equal(JSON.parse(b.map.get(KEY + '.bak')).credits, 9);
});

test('storage: a fresh install seeds the backup with its first good save', () => {
  const b = fakeBackend();
  const { store } = makeStore(b);
  assert.equal(store.load().source, 'new');
  store.save({ version: 2, credits: 30 });
  store.save({ version: 2, credits: 60 });
  assert.equal(JSON.parse(b.map.get(KEY + '.bak')).credits, 30, 'seeded once, then left alone');
  b.map.set(KEY, '{"version":2,"cred');
  const next = makeStore(b).store.load();
  assert.equal(next.source, 'backup');
  assert.equal(next.data.credits, 30);
  // a save before any load only fills an empty slot, it never replaces a backup
  const b2 = fakeBackend({ [KEY + '.bak']: JSON.stringify({ version: 2, credits: 5 }) });
  makeStore(b2).store.save({ version: 2, credits: 1 });
  assert.equal(JSON.parse(b2.map.get(KEY + '.bak')).credits, 5);
});

test('storage: corrupt main → backup restores, broken text kept under .corrupt, main repaired', () => {
  for (const broken of ['{"version":2,"credits":', 'null', '42', '[1,2]', '"text"', '{"boom":true}']) {
    const good = JSON.stringify({ version: 2, credits: 77 });
    const b = fakeBackend({ [KEY]: broken, [KEY + '.bak']: good });
    const { store } = makeStore(b);
    const r = store.load();
    assert.equal(r.source, 'backup', broken);
    assert.equal(r.data.credits, 77);
    assert.match(r.error, /^main: /);
    assert.equal(b.map.get(KEY + '.corrupt'), broken);
    assert.equal(JSON.parse(b.map.get(KEY)).credits, 77, 'main key repaired');
  }
});

test('storage: main and backup broken → legacy import, else new', () => {
  const b = fakeBackend({ [KEY]: '{oops', [KEY + '.bak']: '{oops too' });
  const { store } = makeStore(b, { legacy: () => ({ settings: { music: false } }) });
  const r = store.load();
  assert.equal(r.source, 'legacy');
  assert.equal(r.migratedFrom, 0);
  assert.equal(r.data.from, 0);
  assert.match(r.error, /main: invalid JSON; backup: invalid JSON/);
  assert.equal(b.map.get(KEY + '.corrupt'), '{oops', 'the main text is the one kept');
  assert.deepEqual(JSON.parse(b.map.get(KEY)).settings, { music: false }, 'import written at once');

  const b2 = fakeBackend({ [KEY]: '{oops' });
  const r2 = makeStore(b2, { legacy: () => null }).store.load();
  assert.equal(r2.source, 'new');
  assert.equal(r2.data.fresh, true);
  assert.ok(r2.error);
});

test('storage: older documents are migrated, newer ones pass through untouched', () => {
  const b = fakeBackend({ [KEY]: JSON.stringify({ credits: 3 }) });
  const r = makeStore(b).store.load();
  assert.equal(r.source, 'main');
  assert.equal(r.migratedFrom, 0);
  assert.equal(r.data.from, 0);
  const b2 = fakeBackend({ [KEY]: JSON.stringify({ version: 9, credits: 3 }) });
  const r2 = makeStore(b2).store.load();
  assert.equal(r2.migratedFrom, null);
  assert.equal(r2.data.from, 9, 'migrate sees the real (newer) version');
});

test('storage: quota exceeded → onError once, keeps working in memory, recovers', () => {
  const b = fakeBackend();
  const { store, errors } = makeStore(b);
  b.failSet = true;
  assert.equal(store.save({ version: 2, credits: 1 }), false);
  assert.equal(store.save({ version: 2, credits: 2 }), false);
  assert.deepEqual(errors, ['write'], 'one report per failure streak');
  assert.equal(store.available, false);
  assert.equal(store.load().data.credits, 2, 'the session still sees its newest state');
  b.failSet = false;
  assert.equal(store.save({ version: 2, credits: 3 }), true);
  assert.equal(JSON.parse(b.map.get(KEY)).credits, 3);
  b.failSet = true;
  store.save({ version: 2, credits: 4 });
  assert.deepEqual(errors, ['write', 'write'], 'a new streak reports again');
});

test('storage: a full quota drops the .corrupt copy and retries', () => {
  const b = fakeBackend({ [KEY + '.corrupt']: 'x'.repeat(150) }, 200);
  const { store, errors } = makeStore(b);
  assert.equal(store.save({ version: 2, credits: 12345, pad: 'y'.repeat(20) }), true);
  assert.equal(b.map.has(KEY + '.corrupt'), false);
  assert.deepEqual(errors, []);
});

test('storage: no backend / throwing reads → in memory, reported, never throws', () => {
  const { store, errors } = makeStore(null);
  const r = store.load();
  assert.equal(r.source, 'new');
  assert.deepEqual(errors, ['unavailable']);
  assert.equal(store.save({ version: 2, credits: 8 }), false);
  assert.equal(store.load().data.credits, 8);
  assert.deepEqual(errors, ['unavailable']);

  const b = fakeBackend({ [KEY]: JSON.stringify({ version: 2, credits: 1 }) });
  b.failGet = true;
  const s2 = makeStore(b);
  assert.equal(s2.store.load().source, 'new');
  assert.deepEqual(s2.errors, ['read']);
});

test('storage: getDefaultBackend survives a throwing localStorage getter', () => {
  const desc = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  try {
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      get() {
        throw new Error('SecurityError: access denied');
      },
    });
    assert.equal(getDefaultBackend(), null);
    const errors = [];
    const s = createStorage({ key: KEY, version: 1, onError: (e) => errors.push(e.code) });
    assert.equal(s.load().source, 'new');
    assert.equal(s.save({ a: 1 }), false);
    assert.equal(s.load().data.a, 1);
    assert.deepEqual(errors, ['unavailable']);
    const fake = fakeBackend();
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: fake });
    assert.equal(getDefaultBackend(), fake);
  } finally {
    if (desc) Object.defineProperty(globalThis, 'localStorage', desc);
    else delete globalThis.localStorage;
  }
});

test('storage: saveSoon debounces, flush and save write the newest state', async () => {
  const b = fakeBackend();
  const { store } = makeStore(b, { debounceMs: 5 });
  store.saveSoon({ version: 2, n: 1 });
  store.saveSoon({ version: 2, n: 2 });
  assert.equal(b.writes, 0);
  assert.equal(store.pending, true);
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(b.keyWrites[KEY], 1, 'two saveSoon calls → one write');
  assert.equal(JSON.parse(b.map.get(KEY)).n, 2);
  assert.equal(store.pending, false);

  store.saveSoon({ version: 2, n: 3 });
  assert.equal(store.flush(), true);
  assert.equal(JSON.parse(b.map.get(KEY)).n, 3);
  assert.equal(store.flush(), true, 'nothing pending: last result');
  store.saveSoon({ version: 2, n: 4 });
  store.save({ version: 2, n: 5 });
  assert.equal(store.pending, false, 'save() supersedes a pending saveSoon');
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(JSON.parse(b.map.get(KEY)).n, 5);
});

test('storage: unserialisable data and clear()', () => {
  const b = fakeBackend();
  const { store, errors } = makeStore(b);
  const loop = { version: 2 };
  loop.self = loop;
  assert.equal(store.save(loop), false);
  assert.deepEqual(errors, ['serialize']);
  store.save({ version: 2, n: 1 });
  store.load();
  b.map.set(KEY + '.corrupt', 'x');
  store.clear();
  assert.equal(b.map.size, 0);
  assert.equal(store.load().source, 'new');
});

test('storage: two windows on one save – changedElsewhere, reload, both runs credited', async () => {
  const b = fakeBackend();
  const sum = (runId, kept) => ({ runId, outcome: 'extracted', credits: kept, creditsKept: kept, retention: 1, zoneIndex: 0, time: 60, kills: 10, level: 3 });
  const s1 = createProfileStorage({ backend: b, now: () => NOW, debounceMs: 5 });
  const s2 = createProfileStorage({ backend: b, now: () => NOW, debounceMs: 5 });
  assert.equal(s1.changedElsewhere(), false, 'nothing loaded yet: nothing to compare');
  let p1 = s1.load().data;
  let p2 = s2.load().data;
  assert.equal(s1.changedElsewhere(), false, 'nothing written yet');
  quiet(p2); // no mission / achievement income: only the two runs move the balance
  applyRunResult(p2, sum('r2', 200), { now: NOW });
  s2.save(p2);
  assert.equal(s2.changedElsewhere(), false, 'an own write does not count');
  assert.equal(s1.changedElsewhere(), true, 'window 1 sees the foreign write without any event');
  p1 = s1.load().data;
  assert.equal(p1.credits, 200);
  applyRunResult(p1, sum('r1', 100), { now: NOW });
  s1.save(p1);
  assert.equal(JSON.parse(b.map.get(SAVE_KEY)).credits, 300, 'both runs credited');
  assert.equal(s2.changedElsewhere(), true);
  // a pending saveSoon of the stale object is dropped by load(): the newer foreign state wins
  p2.credits = 5;
  s2.saveSoon(p2);
  assert.equal(s2.changedElsewhere(), true, 'still foreign: the own pending write has not landed');
  p2 = s2.load().data;
  assert.equal(s2.pending, false, 'load() cancels a pending saveSoon');
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(JSON.parse(b.map.get(SAVE_KEY)).credits, 300, 'the stale pending write never landed');
  p2.settings.music = false;
  s2.saveSoon(p2);
  assert.equal(s2.changedElsewhere(), false, 'an own pending change is not foreign');
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(s2.changedElsewhere(), false, 'nor is the debounced own write');
  assert.equal(s1.changedElsewhere(), true);
  s1.clear();
  assert.equal(s1.changedElsewhere(), false, 'an own reset does not count');
  assert.equal(s2.changedElsewhere(), true, 'a reset in another window counts');
});

// ---------------------------------------------------------------------------------------------
// core/time.js

test('time: local and UTC day keys, day index, countdown format', () => {
  assert.equal(dayKey(NOW, { utc: true }), '2026-11-03');
  assert.equal(dayKey(NOW), '2026-11-03');
  // 23:30 UTC is already the next day in Berlin
  const late = Date.UTC(2026, 10, 3, 23, 30);
  assert.equal(dayKey(late, { utc: true }), '2026-11-03');
  assert.equal(dayKey(late), '2026-11-04');
  assert.equal(dayKey(late, { utc: 'yes' }), '2026-11-04', 'only utc: true means UTC');
  for (const bad of [NaN, -5, 'x', null, undefined, Infinity]) assert.equal(dayKey(bad, { utc: true }), '1970-01-01');
  assert.equal(dayIndex('1970-01-01'), 0);
  assert.equal(dayIndex('2026-11-03'), Math.floor(NOW / DAY_MS));
  assert.equal(keyOfIndex(dayIndex('2026-11-03')), '2026-11-03');
  assert.equal(daysBetween('2026-10-30', '2026-11-03'), 4);
  assert.equal(dayIndex('2028-02-29'), dayIndex('2028-02-28') + 1, 'leap day');
  for (const bad of ['2026-02-30', '2026-13-01', '2026-00-10', '1969-12-31', '26-11-03', '2026-11-3', ' 2026-11-03', 'x', null, 5, '']) {
    assert.ok(Number.isNaN(dayIndex(bad)), String(bad));
    assert.equal(isDayKey(bad), false, String(bad));
  }
  assert.equal(msUntilNextDay(NOW, { utc: true }), 14 * H);
  assert.equal(msUntilNextDay(Date.UTC(2026, 10, 3), { utc: true }), DAY_MS, 'at midnight a whole day is left');
  assert.equal(formatCountdown(0), '0 s');
  assert.equal(formatCountdown(-5), '0 s');
  assert.equal(formatCountdown(NaN), '0 s');
  assert.equal(formatCountdown(200), '1 s', 'rounded up: never 0 while running');
  assert.equal(formatCountdown(45000), '45 s');
  assert.equal(formatCountdown(59999), '1:00 min', 'rounded up into the next unit');
  assert.equal(formatCountdown(60000), '1:00 min');
  assert.equal(formatCountdown((12 * 60 + 5) * 1000), '12:05 min');
  assert.equal(formatCountdown(3 * H + 12 * 60000 + 59000), '3:12 h');
  assert.equal(formatCountdown(47 * H + 59 * 60000), '47:59 h');
  assert.equal(formatCountdown(27 * DAY_MS + 5 * H), '27 Tage');
});

test('time: local days follow the zone offset of each instant (DST, half hours, negative offsets)', () => {
  // Berlin: 2026-03-29 has 23 hours, 2026-10-25 has 25
  assert.equal(dayKey(Date.UTC(2026, 2, 28, 23, 30)), '2026-03-29');
  assert.equal(msUntilNextDay(Date.UTC(2026, 2, 28, 23, 0)), 23 * H);
  assert.equal(msUntilNextDay(Date.UTC(2026, 2, 28, 23, 30)), 22.5 * H);
  assert.equal(msUntilNextDay(Date.UTC(2026, 9, 24, 22, 0)), 25 * H);
  withTZ('America/New_York', () => {
    const t = Date.UTC(2026, 10, 4, 3, 0); // 22:00 EST
    assert.equal(dayKey(t), '2026-11-03');
    assert.equal(dayKey(t, { utc: true }), '2026-11-04');
    assert.equal(msUntilNextDay(t), 2 * H);
  });
  withTZ('Asia/Kolkata', () => {
    const t = Date.UTC(2026, 10, 3, 18, 29); // 23:59 IST
    assert.equal(dayKey(t), '2026-11-03');
    assert.equal(dayKey(t + 60000), '2026-11-04');
  });
  withTZ('Pacific/Chatham', () => {
    const t = Date.UTC(2026, 10, 3, 10, 15); // +13:45 → midnight
    assert.equal(dayKey(t), '2026-11-04');
    assert.equal(dayKey(t - 1), '2026-11-03');
  });
  withTZ('America/Santiago', () => {
    // DST starts at midnight: 2026-09-06 begins at 01:00
    assert.equal(msUntilNextDay(Date.UTC(2026, 8, 5, 16)), 12 * H);
    assert.equal(dayKey(Date.UTC(2026, 8, 6, 4)), '2026-09-06');
  });
  withTZ('Pacific/Apia', () => {
    // 2011-12-30 never happened in Samoa
    assert.equal(dayKey(Date.UTC(2011, 11, 30, 9, 59, 59)), '2011-12-29');
    assert.equal(dayKey(Date.UTC(2011, 11, 30, 10)), '2011-12-31');
    assert.equal(msUntilNextDay(Date.UTC(2011, 11, 29, 22)), 12 * H);
  });
  // property: the countdown lands exactly on the first instant of the next local date
  const cases = [
    ['Europe/Berlin', Date.UTC(2026, 2, 27)], ['Europe/Berlin', Date.UTC(2026, 9, 23)],
    ['America/Santiago', Date.UTC(2026, 8, 4)], ['America/Santiago', Date.UTC(2026, 3, 3)],
    ['Australia/Lord_Howe', Date.UTC(2026, 9, 2)], ['America/St_Johns', Date.UTC(2026, 2, 7)],
    ['Pacific/Chatham', Date.UTC(2026, 8, 26)], ['Pacific/Apia', Date.UTC(2011, 11, 28)],
  ];
  for (const [tz, from] of cases) {
    withTZ(tz, () => {
      for (let t = from; t < from + 72 * H; t += 23 * 60000) {
        const u = msUntilNextDay(t);
        const k = dayKey(t);
        assert.ok(u > 0 && u <= 26 * H, `${tz} ${t}: ${u}`);
        assert.notEqual(dayKey(t + u), k, `${tz} ${t}: next day`);
        assert.equal(dayKey(t + u - 1), k, `${tz} ${t}: not too early`);
      }
    });
  }
});

// ---------------------------------------------------------------------------------------------
// meta/profile.js

test('profile: defaults have the v5 shape of §13.3 / §14.4 / §26 / §31 / §37', () => {
  const p = defaultProfile(NOW);
  assert.deepEqual(Object.keys(p), [
    'version', 'createdAt', 'updatedAt', 'credits', 'heat', 'bestHeat', 'upgrades', 'overclock', 'abilities', 'overclockOpen', 'characters', 'weapons',
    'selected', 'zonesUnlocked', 'stats', 'best', 'zoneBest', 'lastRunId', 'recentRunIds', 'settings', 'hints',
    'name', 'lastSeenAt', 'daily', 'login', 'missions', 'mining', 'collection', 'achievements', 'pass', 'cosmetics', 'purchases', 'boostUntil', 'ads', 'seen',
    'mastery', 'weekly', // 2.1: appended, the fields of 2.0 keep their place
    'relics', // 2.2: appended likewise
    'abyss', // 2.2 A: DER ABGRUND, appended likewise
  ]);
  assert.equal(p.overclock, 0, 'stage 4: Kernboost starts at 0');
  assert.equal(PROFILE_VERSION, 5, '2.2 (step 4 → 5: the relics block and the five relic achievements survive a way back to 2.1.x)');
  assert.equal(p.version, PROFILE_VERSION);
  assert.equal(p.createdAt, NOW);
  assert.deepEqual(Object.keys(p.upgrades), Object.keys(CONFIG.shop.upgrades));
  assert.equal(Object.keys(p.upgrades).length, 19, '15 stage-2 upgrades + Mining-Rig + 3 of 2.0 Phase 6');
  assert.ok(Object.values(p.upgrades).every((l) => l === 0));
  assert.deepEqual(p.characters, ['vex']);
  assert.deepEqual(p.selected, { character: 'vex', zone: 0, abyss: false }, '2.2 A: the abyss tile not chosen');
  assert.deepEqual(Object.keys(p.stats), [
    'runs', 'deaths', 'extractions', 'kills', 'playTime', 'creditsEarned', 'bossKills', 'miniBossKills', 'chestsOpened', 'evolutions',
    'dailyRuns', 'loginClaims', 'missionsDone', 'adsWatched', 'novaUses', 'dashUses', 'stormUses',
  ]);
  assert.deepEqual(Object.keys(p.best), ['time', 'kills', 'level', 'combo', 'credits']);
  assert.equal(p.zoneBest.length, ZONES);
  assert.ok(p.zoneBest.every((z) => JSON.stringify(z) === '{"time":0,"credits":0,"cleared":false,"extractions":0,"extractHeat":0}'));
  assert.deepEqual(p.settings, { music: true, sfx: true, vibration: true, control: 'fixed', showFps: false, autoAbility: false, musicVol: 1, sfxVol: 1, quality: 'auto', stickRight: false, orientation: 'landscape', lang: 'auto', landscapeDefault: true });
  assert.deepEqual(p.hints, { move: false, portal: false, boss: false, chest: false, death: false });
  assert.equal(p.name, null);
  assert.equal(p.lastSeenAt, NOW);
  assert.deepEqual(p.daily, { lastRewardDay: null, days: 0, boards: {}, best: {} });
  assert.deepEqual(p.login, { lastDay: null, claims: 0 });
  assert.deepEqual(p.missions, { day: null, list: [], swaps: 0 });
  assert.deepEqual(p.mining, { lastAt: NOW }, 'a new profile starts its mining bot right away');
  assert.deepEqual(p.collection, { weapons: {}, evolutions: {}, passives: {}, enemies: {}, abilities: {} });
  assert.deepEqual(p.achievements, {});
  assert.deepEqual(p.pass, { season: 0, xp: 0, premium: false, claimed: { free: [], premium: [] } });
  assert.deepEqual(p.cosmetics, { owned: ['default'], selected: 'default' });
  assert.deepEqual(p.purchases, { noads: false, starter: false, passSeasons: [], tx: [] });
  assert.deepEqual(p.ads, { runsSinceInterstitial: 0, offerShown: { starter: false }, doubled: null });
  assert.deepEqual(p.seen, { missions: null, achievements: 0, collection: 0 });
  assert.deepEqual(p.mastery, { runners: { vex: 0, nova: 0, krait: 0 }, weapons: { plasma: 0, drones: 0, chain: 0, wave: 0, railgun: 0, mines: 0 } });
  assert.deepEqual(p.weekly, { lastRewardWeek: null, tierWeeks: [0, 0, 0], weeks: {} });
  assert.deepEqual(p.abyss, { best: 0, time: 0, runs: 0, exits: 0 }, '2.2 A: no abyss run yet');
  assert.deepEqual(normalizeProfile(clone(p), { now: 5 }), p, 'normalising a valid profile changes nothing');
  assert.deepEqual(defaultProfile(0).mining, { lastAt: 0 }, 'without a time the first load starts it');
});

test('profile: garbage input normalises to defaults', () => {
  for (const bad of [null, undefined, 42, 'x', [], [1, 2], true]) {
    assert.deepEqual(normalizeProfile(bad, { now: NOW }), defaultProfile(NOW));
  }
});

test('profile: clamps wrong types, NaN, negatives, huge numbers and unknown ids', () => {
  const p = normalizeProfile(
    {
      version: 1,
      createdAt: 'yesterday',
      credits: 1e30,
      heat: 99,
      bestHeat: -4,
      upgrades: { hp: 9, damage: '2', speed: -1, cooldown: 2.7, crit: NaN, bogus: 3, __proto__: { polluted: true } },
      characters: ['krait', 'zed', 'krait', 7, null],
      weapons: ['plasma', 'railgun', 'laser', 'railgun'],
      selected: { character: 'nova', zone: 2 },
      zonesUnlocked: 2,
      stats: { runs: 1, deaths: 3, extractions: 'x', kills: -50, playTime: 12.345, creditsEarned: Infinity },
      best: { time: 'long', kills: 12.8, level: null, combo: [], credits: -1 },
      zoneBest: [{ time: 61.234, credits: 40.9, cleared: 'yes', extractions: '4', extractHeat: 99 }, 'nope'],
      lastRunId: { id: 1 },
      settings: { music: 'off', sfx: false, control: 'wild', showFps: 1, extra: true },
      hints: { move: 1, portal: true, shopVisited: true, other: false, 'bad key!': true },
      junk: 'dropped',
    },
    { now: NOW },
  );
  assert.equal(p.createdAt, NOW);
  assert.equal(p.credits, MAX_CREDITS);
  assert.equal(p.heat, HEAT_MAX);
  assert.equal(p.bestHeat, HEAT_MAX, 'bestHeat ≥ heat');
  assert.equal(p.upgrades.hp, CONFIG.shop.upgrades.hp.maxLevel);
  assert.equal(p.upgrades.damage, 2);
  assert.equal(p.upgrades.speed, 0);
  assert.equal(p.upgrades.cooldown, 2);
  assert.equal(p.upgrades.crit, 0);
  assert.equal('bogus' in p.upgrades, false);
  assert.equal({}.polluted, undefined);
  assert.equal(p.upgrades.polluted, undefined);
  assert.deepEqual(p.characters, ['vex', 'krait'], 'free VEX always owned, unknown and duplicates gone');
  assert.deepEqual(p.weapons, ['railgun'], 'only bought arsenal weapons');
  assert.equal(p.selected.character, 'vex', 'NOVA is not owned');
  assert.equal(p.selected.zone, 1, 'locked zone → highest unlocked');
  assert.equal(p.zonesUnlocked, 2);
  assert.deepEqual(p.stats, {
    runs: 3, deaths: 3, extractions: 0, kills: 0, playTime: 12.3, creditsEarned: 0, bossKills: 0, miniBossKills: 0, chestsOpened: 0, evolutions: 0,
    dailyRuns: 0, loginClaims: 0, missionsDone: 0, adsWatched: 0, novaUses: 0, dashUses: 0, stormUses: 0,
  });
  assert.deepEqual(p.best, { time: 0, kills: 12, level: 0, combo: 0, credits: 0 });
  assert.deepEqual(p.zoneBest[0], { time: 61.23, credits: 40, cleared: false, extractions: 4, extractHeat: HEAT_MAX });
  assert.deepEqual(p.zoneBest[1], { time: 0, credits: 0, cleared: false, extractions: 0, extractHeat: 0 });
  assert.equal(p.lastRunId, null);
  assert.deepEqual(p.settings, { music: true, sfx: false, vibration: true, control: 'fixed', showFps: false, autoAbility: false, musicVol: 1, sfxVol: 1, quality: 'auto', stickRight: false, orientation: 'landscape', lang: 'auto', landscapeDefault: true });
  assert.deepEqual(p.hints, { move: false, portal: true, boss: false, chest: false, death: false, shopVisited: true });
  assert.equal('junk' in p, false);
});

test('profile: a cleared zone keeps the next one unlocked; zonesUnlocked bounds', () => {
  const p = normalizeProfile({ version: 1, zonesUnlocked: 1, zoneBest: [{ time: 300, credits: 600, cleared: true }] });
  assert.equal(p.zonesUnlocked, 2);
  assert.equal(normalizeProfile({ version: 1, zonesUnlocked: 0 }).zonesUnlocked, 1);
  assert.equal(normalizeProfile({ version: 1, zonesUnlocked: 99, selected: { zone: 2 } }).zonesUnlocked, ZONES);
  assert.equal(normalizeProfile({ version: 1, zonesUnlocked: 99, selected: { zone: 2 } }).selected.zone, 2);
});

test('profile: cleared zones unlock only along the chain; a cleared flag on a locked zone is dropped', () => {
  const yes = { time: 300, credits: 600, cleared: true };
  const chain = normalizeProfile({ version: 1, zonesUnlocked: 1, zoneBest: [yes, yes] });
  assert.equal(chain.zonesUnlocked, Math.min(ZONES, 3), 'zone 1 cleared opens zone 2, zone 2 cleared opens zone 3');
  const stray = normalizeProfile({ version: 1, zonesUnlocked: 1, zoneBest: [{}, {}, yes], selected: { zone: 2 } });
  assert.equal(stray.zonesUnlocked, 1, 'a boss beaten in a locked zone (daily) skips nothing');
  assert.equal(stray.selected.zone, 0);
  assert.equal(stray.zoneBest[2].cleared, false);
  assert.equal(stray.zoneBest[2].time, 300, 'its bests stay');
  const gap = normalizeProfile({ version: 1, zonesUnlocked: 2, zoneBest: [{}, yes, yes] });
  assert.equal(gap.zonesUnlocked, ZONES, 'zone 2 is unlocked, so its clear counts and the next one follows');
  // a newer build's save keeps its flags (only unlocking follows this build's rule)
  const future = normalizeProfile({ version: PROFILE_VERSION + 1, zonesUnlocked: 1, zoneBest: [{}, {}, yes] });
  assert.equal(future.zonesUnlocked, 1);
  assert.equal(future.zoneBest[2].cleared, true);
});

test('profile: future versions are kept, not wiped', () => {
  const raw = {
    version: 7,
    credits: 50,
    guild: { rank: 4 },
    daily: { streak: 4, days: 2, lastRewardDay: '2026-11-02' },
    pass: { season: 3, xp: 900, premium: false, claimed: { free: [1, 2, 45], premium: [] }, boosted: true },
    achievements: { extract1: 5, futureFeat: 7 },
    collection: { weapons: { plasma: true, laser: true }, enemies: { glitch: 3, wraith: 2 }, pets: { cat: true } },
    cosmetics: { owned: ['default', 'gold', 'neonCat'], selected: 'neonCat' },
    upgrades: { hp: 8, newThing: 2 },
    characters: ['vex', 'zed'],
    weapons: ['railgun', 'laser'],
    selected: { character: 'zed', zone: 0 },
    settings: { music: false, masterVolume: 0.5 },
  };
  const p = migrateProfile(clone(raw), 7, { now: NOW });
  assert.equal(p.version, 7);
  assert.equal(p.credits, 50);
  assert.deepEqual(p.guild, { rank: 4 }, 'unknown top-level blocks survive');
  assert.equal(p.daily.streak, 4, 'unknown fields inside known blocks survive');
  assert.equal(p.daily.days, 2);
  assert.equal(p.daily.lastRewardDay, '2026-11-02');
  assert.equal(p.pass.boosted, true);
  assert.deepEqual(p.pass.claimed.free, [1, 2, 45], 'tiers of a longer future pass kept');
  assert.deepEqual(p.achievements, { extract1: 5, futureFeat: 7 });
  assert.deepEqual(p.collection.weapons, { plasma: true, laser: true });
  assert.deepEqual(p.collection.enemies, { glitch: 3, wraith: 2 });
  assert.deepEqual(p.collection.pets, { cat: true });
  assert.deepEqual(p.cosmetics.owned, ['default', 'gold', 'neonCat']);
  assert.equal(p.cosmetics.selected, 'default', 'a skin this build cannot draw is not selected');
  assert.equal(p.upgrades.hp, 8, 'level above today’s max kept in the save');
  assert.equal(upgradeLevel(p, 'hp'), CONFIG.shop.upgrades.hp.maxLevel, '…but read clamped');
  assert.equal(p.upgrades.newThing, 2);
  assert.deepEqual(p.characters, ['vex', 'zed']);
  assert.deepEqual(p.weapons, ['railgun', 'laser']);
  assert.equal(p.selected.character, 'vex', 'unknown ship cannot be flown');
  assert.equal(p.settings.masterVolume, 0.5);
  assert.equal(canBuyUpgrade(p, 'hp').reason, 'max');
  assert.equal(computeMetaBonuses(p).pct.maxHp, 0.4);
  // and it survives a full save/load cycle through the profile storage
  const b = fakeBackend({ [SAVE_KEY]: JSON.stringify(raw) });
  const st = createProfileStorage({ backend: b, now: NOW });
  const r = st.load();
  assert.equal(r.source, 'main');
  assert.equal(r.migratedFrom, null);
  st.save(r.data);
  const again = JSON.parse(b.map.get(SAVE_KEY));
  assert.equal(again.version, 7);
  assert.deepEqual(again.guild, { rank: 4 });
  assert.equal(again.daily.streak, 4);
  assert.equal(again.upgrades.hp, 8);
  assert.deepEqual(again.achievements.futureFeat, 7);
});

test('profile: __proto__ keys from save data never reach a prototype', () => {
  const text = '{"version":VER,"__proto__":{"credits":999},"credits":5,"upgrades":{"__proto__":{"hp":5},"hp":1},' +
    '"hints":{"__proto__":true,"constructor":true,"portal":true},"settings":{"__proto__":{"music":false}},' +
    '"daily":{"__proto__":{"days":9},"boards":{"__proto__":[{"score":5}]},"best":{"__proto__":7}},' +
    '"collection":{"__proto__":{"weapons":1},"weapons":{"__proto__":true,"plasma":true}},' +
    '"achievements":{"__proto__":5,"constructor":5,"extract1":9},"pass":{"__proto__":{"xp":1}},"ads":{"offerShown":{"__proto__":true}}}';
  for (const ver of [1, 2, 4]) {
    const p = normalizeProfile(JSON.parse(text.replace('VER', ver)), { now: NOW });
    assert.equal(Object.getPrototypeOf(p), Object.prototype);
    assert.equal(Object.getPrototypeOf(p.upgrades), Object.prototype);
    assert.equal(Object.getPrototypeOf(p.hints), Object.prototype);
    assert.equal(p.credits, 5);
    assert.equal(p.upgrades.hp, 1);
    assert.equal(p.settings.music, true);
    assert.equal(Object.prototype.hasOwnProperty.call(p.hints, 'constructor'), false);
    assert.equal(p.hints.portal, true);
    assert.equal(p.daily.days, 0);
    assert.deepEqual(Object.keys(p.daily.boards), []);
    assert.deepEqual(Object.keys(p.daily.best), []);
    assert.deepEqual(p.collection.weapons, { plasma: true });
    assert.deepEqual(p.achievements, { extract1: 9 });
    assert.equal(p.pass.xp, 0);
    for (const o of [p.daily, p.daily.boards, p.collection, p.collection.weapons, p.achievements, p.pass, p.ads.offerShown]) {
      assert.equal(Object.getPrototypeOf(o), Object.prototype);
    }
    assert.equal({}.credits, undefined);
    assert.equal({}.xp, undefined);
  }
});

test('profile: stage-1 keys are imported once as version 0', () => {
  const b = fakeBackend({
    [LEGACY_KEYS.settings]: JSON.stringify({ music: false, sfx: true, vibration: false, control: 'float', showFps: true, autoAbility: false }),
    [LEGACY_KEYS.hints]: JSON.stringify({ move: true }),
  });
  assert.deepEqual(readLegacy(b), {
    version: 0,
    settings: { music: false, sfx: true, vibration: false, control: 'float', showFps: true, autoAbility: false },
    hints: { move: true },
  });
  const errors = [];
  const st = createProfileStorage({ backend: b, now: () => NOW, onError: (e) => errors.push(e) });
  const r = st.load();
  assert.equal(r.source, 'legacy');
  assert.equal(r.migratedFrom, 0);
  assert.equal(r.data.version, PROFILE_VERSION, '0 → 1 → 2');
  assert.equal(r.data.createdAt, NOW);
  assert.deepEqual(r.data.settings, { music: false, sfx: true, vibration: false, control: 'float', showFps: true, autoAbility: false, musicVol: 1, sfxVol: 1, quality: 'auto', stickRight: false, orientation: 'landscape', lang: 'auto', landscapeDefault: true });
  assert.equal(r.data.hints.move, true);
  assert.equal(r.data.stats.runs, 0);
  assert.equal(r.data.mining.lastAt, NOW);
  assert.deepEqual(r.data.login, { lastDay: null, claims: 0 });
  assert.ok(b.map.has(SAVE_KEY), 'written right away');
  const second = createProfileStorage({ backend: b, now: NOW + 1 }).load();
  assert.equal(second.source, 'main', 'imported only once');
  assert.deepEqual(errors, []);

  // a debug reset is a real first start: the stage-1 keys are not imported again
  const reset = createProfileStorage({ backend: b, now: NOW });
  reset.clear();
  assert.equal(b.map.size, 0);
  assert.equal(createProfileStorage({ backend: b, now: NOW }).load().source, 'new');

  assert.equal(readLegacy(fakeBackend()), null);
  assert.deepEqual(readLegacy(fakeBackend({ [LEGACY_KEYS.settings]: '{broken', [LEGACY_KEYS.hints]: '{"move":true}' })), { version: 0, hints: { move: true } });
  const blocked = fakeBackend({ [LEGACY_KEYS.hints]: '{"move":true}' });
  blocked.failGet = true;
  assert.equal(readLegacy(blocked), null);
  assert.equal(readLegacy(null), null);
});

test('profile: migration 1 → 2 keeps every v1 value and starts the stage-3 blocks fresh', () => {
  const v1 = {
    version: 1, createdAt: NOW - 30 * DAY_MS, updatedAt: NOW - 2 * DAY_MS, credits: 1234, heat: 2, bestHeat: 3,
    upgrades: { hp: 2, reroll: 1 }, characters: ['vex', 'nova'], weapons: ['railgun'], selected: { character: 'nova', zone: 1 },
    zonesUnlocked: 2, stats: { runs: 40, deaths: 30, extractions: 10, kills: 9000, playTime: 7200, creditsEarned: 5000, bossKills: 1, miniBossKills: 6, chestsOpened: 7, evolutions: 9 },
    best: { time: 400, kills: 700, level: 30, combo: 120, credits: 600 }, zoneBest: [{ time: 400, credits: 600, cleared: true }],
    lastRunId: 'r-40', settings: { music: false, sfx: true, vibration: true, control: 'float', showFps: false, autoAbility: false }, hints: { move: true, portal: true },
  };
  const b = fakeBackend({ [SAVE_KEY]: JSON.stringify(v1) });
  const st = createProfileStorage({ backend: b, now: NOW });
  const r = st.load();
  assert.equal(r.source, 'main');
  assert.equal(r.migratedFrom, 1);
  const p = r.data;
  assert.equal(p.version, PROFILE_VERSION, "stepwise up to today");
  for (const k of ['createdAt', 'updatedAt', 'credits', 'heat', 'bestHeat', 'characters', 'weapons', 'selected', 'zonesUnlocked', 'best', 'lastRunId']) {
    assert.deepEqual(p[k], k === 'selected' ? { ...v1.selected, abyss: false } : v1[k], k); // 2.2 A: + the abyss tile, not chosen
  }
  assert.deepEqual(p.settings, { ...v1.settings, musicVol: 1, sfxVol: 1, quality: 'auto', stickRight: false, orientation: 'landscape', lang: 'auto', landscapeDefault: true }, 'settings kept, 2.0 volume sliders at full, graphics on auto, stick left');
  assert.equal(p.upgrades.hp, 2);
  assert.equal(p.upgrades.mining, 0, 'the new upgrade starts at 0');
  assert.deepEqual(p.zoneBest[0], { ...v1.zoneBest[0], extractions: 0, extractHeat: 0 }, '2.0 Phase 6: the new zone counters start at 0');
  for (const k in v1.stats) assert.equal(p.stats[k], v1.stats[k], 'stats.' + k);
  assert.deepEqual([p.stats.dailyRuns, p.stats.loginClaims, p.stats.missionsDone, p.stats.adsWatched], [0, 0, 0, 0]);
  assert.equal(p.hints.portal, true);
  assert.equal(p.mining.lastAt, NOW, 'mining starts with this load – no 8 h windfall from the past');
  assert.equal(p.lastSeenAt, NOW);
  assert.equal(miningStatus(p, NOW).amount, 0);
  assert.equal(loginStatus(p, NOW).claimable, true, 'existing players get the daily bonus right away');
  assert.deepEqual(p.cosmetics, { owned: ['default'], selected: 'default' });
  // stable across save → load
  st.save(p);
  const back = createProfileStorage({ backend: b, now: NOW + H }).load();
  assert.equal(back.migratedFrom, null);
  assert.deepEqual(back.data, { ...p, lastSeenAt: NOW + H }, 'only the clock guard moved');
  // the update time of a v1 save is the first lastSeenAt when the load has no time
  assert.equal(migrateProfile(clone(v1), 1).lastSeenAt, v1.updatedAt);
  assert.equal(migrateProfile(clone(v1), 1).mining.lastAt, 0, 'no time given: started by the next refresh');
});

test('profile: corrupt and hostile stage-3 values are repaired, never thrown', () => {
  const entries = [];
  for (let i = 0; i < 15; i++) entries.push({ score: i * 100, time: 60 + i, kills: i, level: 3, extracted: i % 2 === 0, characterId: i === 14 ? 'zed' : 'nova', zoneIndex: i === 12 ? 9 : 1, at: NOW + i, name: i === 13 ? 'x'.repeat(40) : 'ACE' });
  entries.push('junk', null, { score: '9e999' });
  const boards = { '2026-11-03': entries, nope: [{ score: 1 }], '2026-02-30': [{ score: 3 }] };
  for (let d = 1; d <= 20; d++) boards[keyOfIndex(dayIndex('2026-10-01') + d)] = [{ score: d }];
  const raw = {
    version: 2,
    name: '  \u202eRUN\u0000NER\u200b-9999   with a very long tail ',
    lastSeenAt: 'soon',
    daily: { lastRewardDay: '2026-02-30', days: -3, boards, best: { '2026-11-03': 1, '2026-13-01': 5, '2026-10-02': 77 } },
    login: { lastDay: 'yesterday', claims: 1e300 },
    missions: {
      day: '2026-11-03',
      list: [
        { id: 'kills', tier: 9, progress: 1e12, done: 'yes' }, { id: 'kills', tier: 0 }, { id: 'bogus' },
        { id: 'level', tier: -1, progress: -5, done: true }, { id: 'runs' }, { id: 'combo' },
      ],
      swaps: -1,
    },
    mining: { lastAt: -5 },
    collection: { weapons: { plasma: true, nope: true, railgun: 2.7, chain: false, wave: 0 }, enemies: { glitch: -1, hunter: '12', boss9: 3 }, passives: 'x', abilities: { nova: true, laser: true, dash: 0, storm: 'x' } },
    achievements: { extract1: 123, nope: 5, kills1k: true, mini1: -1, boss1: 'x', evolve1: 0 },
    pass: { season: -2, xp: 'lots', premium: 'yes', claimed: { free: [3, 3, 1, 0, 31, 2.5, '4'], premium: 'all' } },
    cosmetics: { owned: ['gold', 'nope', 'gold'], selected: 'inferno' },
    purchases: { noads: 'true', starter: 1, passSeasons: [2, 2, -1, 1.5, 'x', 3] },
    ads: { runsSinceInterstitial: -4, offerShown: { starter: 'yes' }, doubled: { id: 1 } },
    seen: { missions: 'today', achievements: -1, collection: 1e9 },
    stats: { dailyRuns: 2.5, loginClaims: -1, missionsDone: NaN, adsWatched: '7' },
  };
  let p;
  assert.doesNotThrow(() => (p = normalizeProfile(raw, { now: NOW })));
  assert.equal(p.name, 'RUNNER-9999 with', 'invisible characters gone, white space collapsed, 16 characters');
  assert.equal(p.lastSeenAt, NOW);
  assert.equal(p.daily.lastRewardDay, null, 'not a real date');
  assert.equal(p.daily.days, 0);
  const days = Object.keys(p.daily.boards);
  assert.equal(days.length, CONFIG.daily.historyDays, 'only the most recent days');
  assert.ok(days.includes('2026-11-03'));
  assert.ok(!days.includes('nope') && !days.includes('2026-02-30'));
  const top = p.daily.boards['2026-11-03'];
  assert.equal(top.length, CONFIG.daily.boardSize);
  assert.deepEqual(top.map((e) => e.score).slice(0, 3), [1400, 1300, 1200], 'best first');
  assert.ok(top.every((e) => Object.keys(e).join() === 'score,time,kills,level,extracted,characterId,zoneIndex,at,name'));
  assert.equal(top.find((e) => e.at === NOW + 13).name.length, NAME_MAX);
  assert.equal(top.find((e) => e.at === NOW + 12).zoneIndex, ZONES - 1);
  assert.equal(top.find((e) => e.at === NOW + 14).characterId, 'vex', 'unknown runner → the free one');
  assert.equal(p.daily.best['2026-11-03'], 1400, 'best ≥ the board');
  assert.equal(p.daily.best['2026-13-01'], undefined);
  assert.equal(p.daily.best['2026-10-02'], undefined, 'outside the kept history');
  assert.deepEqual(p.login, { lastDay: null, claims: Number.MAX_SAFE_INTEGER });
  const pool = Object.fromEntries(CONFIG.missions.pool.map((d) => [d.id, d]));
  assert.deepEqual(p.missions, {
    day: '2026-11-03',
    list: [
      { id: 'kills', tier: pool.kills.n.length - 1, progress: pool.kills.n[pool.kills.n.length - 1], done: false },
      { id: 'level', tier: 0, progress: pool.level.n[0], done: true },
      { id: 'runs', tier: 0, progress: 0, done: false },
    ],
    swaps: 0,
  });
  assert.deepEqual(p.mining, { lastAt: NOW });
  assert.deepEqual(p.collection, { weapons: { plasma: true, railgun: 2 }, evolutions: {}, passives: {}, enemies: { hunter: 12 }, abilities: { nova: true } });
  assert.deepEqual(p.achievements, { extract1: 123, kills1k: 1, evolve1: 1 });
  assert.deepEqual(p.pass, { season: 0, xp: 0, premium: false, claimed: { free: [1, 3], premium: [] } });
  assert.deepEqual(p.cosmetics, { owned: ['default', 'gold'], selected: 'default' });
  assert.deepEqual(p.purchases, { noads: false, starter: false, passSeasons: [2, 3], tx: [] });
  assert.deepEqual(p.ads, { runsSinceInterstitial: 0, offerShown: { starter: false }, doubled: null });
  assert.deepEqual(p.seen, { missions: null, achievements: 0, collection: 256 });
  assert.deepEqual([p.stats.dailyRuns, p.stats.loginClaims, p.stats.missionsDone, p.stats.adsWatched], [2, 0, 0, 7]);
  assert.deepEqual(normalizeProfile(clone(p), { now: NOW }), p, 'repaired once, stable afterwards');
  assertClean(p, 'profile');
  // every reader copes with it
  for (const m of [menuModel(p, NOW), shopModel(p), dailyModel(p, NOW), missionsModel(p, NOW), loginModel(p, NOW)]) assertClean(m);
  // premium of the current season follows the purchase list
  const prem = normalizeProfile({ version: 2, pass: { season: 3 }, purchases: { passSeasons: [3] } });
  assert.equal(prem.pass.premium, true);
});

test('profile: display names', () => {
  assert.equal(NAME_MAX, 16);
  assert.equal(normalizeName('RUNNER-1234'), 'RUNNER-1234');
  assert.equal(normalizeName('  Ärger   Ölmann  '), 'Ärger Ölmann');
  assert.equal(normalizeName('\u200b\u200e'), null);
  for (const bad of [null, undefined, 7, {}, '', '   ']) assert.equal(normalizeName(bad), null);
  assert.equal(Array.from(normalizeName('🚀'.repeat(30))).length, NAME_MAX, 'counted in characters, not code units');
  const p = defaultProfile(NOW);
  assert.equal(setProfileName(p, '  Nova  Fan '), true);
  assert.equal(p.name, 'Nova Fan');
  assert.equal(setProfileName(p, 'Nova Fan'), false);
  assert.equal(setProfileName(p, '   '), false, 'an empty name never replaces one');
  assert.equal(p.name, 'Nova Fan');
});

test('profile: fresh install and corrupt save through createProfileStorage', () => {
  const b = fakeBackend();
  const st = createProfileStorage({ backend: b, now: NOW });
  const r = st.load();
  assert.equal(r.source, 'new');
  assert.deepEqual(r.data, defaultProfile(NOW));
  r.data.credits = 640;
  st.save(r.data);
  assert.equal(createProfileStorage({ backend: b, now: NOW }).load().data.credits, 640);
  // the main key breaks: the backup (copied on that load) brings the credits back
  b.map.set(SAVE_KEY, '{"version":2,"credits":6');
  const back = createProfileStorage({ backend: b, now: NOW }).load();
  assert.equal(back.source, 'backup');
  assert.equal(back.data.credits, 640);
  assert.equal(b.map.get(SAVE_KEY + '.corrupt'), '{"version":2,"credits":6');
});

test('profile: setSetting, markHint, touchProfile, touchClock', () => {
  const p = defaultProfile(NOW);
  assert.equal(setSetting(p, 'music', false), true);
  assert.equal(setSetting(p, 'music', false), false);
  assert.equal(setSetting(p, 'control', 'float'), true);
  assert.equal(setSetting(p, 'control', 'banana'), true);
  assert.equal(p.settings.control, 'fixed');
  assert.equal(setSetting(p, 'control', 'trail'), true);
  assert.equal(p.settings.control, 'trail');
  assert.equal(setSetting(p, 'control', 'follow'), true, 'pre-1.0 trailing default loads as the fixed stick');
  assert.equal(p.settings.control, 'fixed');
  assert.equal(setSetting(p, 'volume', 3), false);
  assert.equal('volume' in p.settings, false);
  assert.deepEqual(Object.keys(p.settings), Object.keys(DEFAULT_SETTINGS));
  assert.equal(markHint(p, 'portal'), true);
  assert.equal(markHint(p, 'portal'), false);
  assert.equal(markHint(p, '__proto__'), false);
  assert.equal(p.hints.portal, true);
  touchProfile(p, NOW + 500);
  assert.equal(p.updatedAt, NOW + 500);
  assert.equal(p.lastSeenAt, NOW + 500);
  touchProfile(p, NaN);
  assert.equal(p.updatedAt, NOW + 500);
  assert.equal(touchClock(p, NOW - DAY_MS), NOW + 500, 'the clock guard never moves backwards');
  assert.equal(touchClock(p, NOW + DAY_MS), NOW + DAY_MS);
  assert.equal(touchClock(p, 'x'), NOW + DAY_MS);
  assert.equal(touchClock(null, NOW), 0);
});

// ---------------------------------------------------------------------------------------------
// meta/shop.js

test('shop: upgrade costs per level, max and unknown', () => {
  const cost = CONFIG.shop.upgrades.hp.cost;
  for (let l = 0; l < cost.length; l++) assert.equal(upgradeCost('hp', l), cost[l]);
  assert.equal(upgradeCost('hp', cost.length), null);
  assert.equal(upgradeCost('hp', 99), null);
  assert.equal(upgradeCost('hp', NaN), cost[0]);
  assert.equal(upgradeCost('nope', 0), null);
  assert.equal(upgradeCost('toString', 0), null);
});

test('shop: buying upgrades deducts integer credits and fails cleanly', () => {
  const p = defaultProfile(NOW);
  const { cost, maxLevel } = CONFIG.shop.upgrades.hp; // prices follow the config (economy tuning)
  assert.deepEqual(canBuyUpgrade(p, 'nope'), { ok: false, reason: 'unknown', cost: null });
  assert.deepEqual(canBuyUpgrade(p, 'hp'), { ok: false, reason: 'credits', cost: cost[0] });
  const before = clone(p);
  assert.deepEqual(buyUpgrade(p, 'hp'), { ok: false, reason: 'credits', cost: cost[0], level: 0 });
  assert.deepEqual(p, before, 'a failed purchase changes nothing');
  p.credits = cost[0] + cost[1] + 30.9;
  assert.deepEqual(buyUpgrade(p, 'hp'), { ok: true, reason: null, cost: cost[0], level: 1 });
  assert.equal(p.credits, cost[1] + 30);
  assert.deepEqual(buyUpgrade(p, 'hp'), { ok: true, reason: null, cost: cost[1], level: 2 });
  assert.equal(p.credits, 30);
  assert.equal(upgradeLevel(p, 'hp'), 2);
  p.credits = 9999999;
  let spent = 0;
  for (let l = 2; l < maxLevel; l++) {
    assert.equal(buyUpgrade(p, 'hp').ok, true);
    spent += cost[l];
  }
  assert.deepEqual(buyUpgrade(p, 'hp'), { ok: false, reason: 'max', cost: null, level: maxLevel });
  assert.equal(p.credits, 9999999 - spent);
  assert.ok(Number.isInteger(p.credits));
  assert.equal(buy(p, 'upgrade', 'revive').level, 1);
  assert.equal(buy(p, 'upgrade', 'revive').reason, 'max');
  assert.deepEqual(buy(p, 'potion', 'hp'), { ok: false, reason: 'unknown', cost: null, level: 0 });
});

test('shop: characters and arsenal weapons', () => {
  const p = defaultProfile(NOW);
  assert.equal(canBuyCharacter(p, 'vex').reason, 'max', 'VEX is free and owned');
  assert.equal(canBuyCharacter(p, 'ghost').reason, 'unknown');
  p.credits = CONFIG.characters.nova.cost - 1;
  assert.deepEqual(canBuyCharacter(p, 'nova'), { ok: false, reason: 'credits', cost: CONFIG.characters.nova.cost });
  assert.equal(selectCharacter(p, 'nova'), false);
  p.credits += 1;
  assert.deepEqual(buyCharacter(p, 'nova'), { ok: true, reason: null, cost: CONFIG.characters.nova.cost, level: 1 });
  assert.equal(p.credits, 0);
  assert.deepEqual(p.characters, ['vex', 'nova']);
  assert.equal(p.selected.character, 'nova', 'a new ship is selected');
  assert.equal(buyCharacter(p, 'nova').reason, 'max');
  assert.equal(selectCharacter(p, 'vex'), true);
  assert.equal(p.selected.character, 'vex');

  assert.equal(canBuyWeapon(p, 'plasma').reason, 'unknown', 'start weapons are not sold');
  assert.equal(canBuyWeapon(p, 'railgun').cost, CONFIG.weapons.railgun.unlock);
  p.credits = CONFIG.weapons.mines.unlock + 10;
  assert.equal(buyWeapon(p, 'mines').ok, true);
  assert.equal(p.credits, 10);
  assert.equal(buyWeapon(p, 'mines').reason, 'max');
  p.credits = CONFIG.weapons.railgun.unlock;
  assert.equal(buy(p, 'weapon', 'railgun').ok, true);
  assert.deepEqual(p.weapons, ['railgun', 'mines'], 'config order');
  assert.deepEqual(computeMetaBonuses(p).weapons, ['railgun', 'mines']);
});

test('shop: zone selection only for unlocked zones', () => {
  const p = defaultProfile(NOW);
  assert.equal(selectZone(p, 1), false);
  assert.equal(selectZone(p, 0), true);
  p.zonesUnlocked = 2;
  assert.equal(selectZone(p, 1), true);
  assert.equal(p.selected.zone, 1);
  assert.equal(selectZone(p, 1.5), false);
  assert.equal(selectZone(p, -1), false);
  assert.equal(selectZone(p, '0'), false);
  assert.equal(p.selected.zone, 1);
});

test('shop: computeMetaBonuses sums mods and effects per level', () => {
  const p = defaultProfile(NOW);
  assert.deepEqual(computeMetaBonuses(p), { add: {}, pct: {}, rerolls: 0, revives: 0, retention: 0, weapons: [], abilities: { nova: 1, dash: 1, storm: 1 } });
  Object.assign(p.upgrades, { hp: 3, armor: 2, regen: 3, cooldown: 5, crit: 2, reroll: 3, revive: 1, retention: 4, credits: 1 });
  const m = computeMetaBonuses(p);
  assert.deepEqual(m.add, { armor: 2, regen: 0.6, crit: 0.06 });
  assert.deepEqual(m.pct, { maxHp: 0.24, cooldown: -0.2, creditGain: 0.08 });
  assert.equal(m.rerolls, 3);
  assert.equal(m.revives, 1);
  assert.equal(m.retention, 0.2);
  assert.ok(CONFIG.run.deathRetention + m.retention <= CONFIG.run.retentionMax + 1e-9, 'retention cap');
  p.upgrades.hp = 50;
  assert.equal(computeMetaBonuses(p).pct.maxHp, 0.4, 'levels above max are clamped');
  // the mining rig is an offline upgrade: it never reaches a run
  const before = computeMetaBonuses(p);
  p.upgrades.mining = CONFIG.shop.upgrades.mining.maxLevel;
  assert.deepEqual(computeMetaBonuses(p), before);
  assert.deepEqual(Object.keys(computeMetaBonuses(p)), ['add', 'pct', 'rerolls', 'revives', 'retention', 'weapons', 'abilities']);
});

test('shop: affordability count and grantCredits clamps', () => {
  const p = defaultProfile(NOW);
  assert.equal(countAffordable(p), 0);
  p.credits = 100; // today Verstärkter Rumpf (100) + Traktorstrahl (80)
  assert.equal(countAffordable(p), Object.values(CONFIG.shop.upgrades).filter((u) => u.cost[0] <= 100).length);
  assert.ok(countAffordable(p) >= 1, 'the cheapest first upgrade costs at most 100');
  assert.equal(grantCredits(p, -1000), 0);
  assert.equal(grantCredits(p, 1e20), MAX_CREDITS);
  assert.equal(grantCredits(p, NaN), MAX_CREDITS);
});

test('shop: skins for credits through buy(); the shop badge ignores skins', () => {
  const rich = defaultProfile(NOW);
  for (const id in CONFIG.shop.upgrades) rich.upgrades[id] = CONFIG.shop.upgrades[id].maxLevel;
  rich.characters = Object.keys(CONFIG.characters);
  rich.weapons = Object.keys(CONFIG.weapons).filter((id) => CONFIG.weapons[id].unlock > 0);
  rich.credits = 1e6;
  rich.overclock = overclockMaxLevel(); // stage 4: nothing left to overclock either
  assert.equal(countAffordable(rich), 0, 'a lasting dot for optional cosmetics would be noise');
  rich.overclock = 0;
  assert.equal(countAffordable(rich), 1, 'the next Kernboost level is a run upgrade like the others: it counts');
  assert.ok(shopModel(rich).skins.some((s) => s.affordable), '…the SKINS tab shows what is affordable');
  const cost = CONFIG.cosmetics.skins.sunset.cost;
  assert.deepEqual(buy(rich, 'skin', 'sunset'), { ok: true, reason: null, cost, level: 1 });
  assert.equal(rich.credits, 1e6 - cost);
  assert.equal(rich.cosmetics.selected, 'sunset', 'a bought skin is worn right away');
  assert.equal(buy(rich, 'skin', 'sunset').reason, 'owned');
  assert.equal(buy(rich, 'skin', 'gold').reason, 'notForSale', 'premium-pass skins are not sold for credits');
  assert.equal(buy(rich, 'skin', 'nope').reason, 'unknown');
  const poor = defaultProfile(NOW);
  assert.equal(buy(poor, 'skin', 'sunset').reason, 'credits');
  assert.equal(poor.credits, 0);
});

// ---------------------------------------------------------------------------------------------
// stage 4: Kernboost – the credit sink after the upgrades, 2.0 capped at level 25 (ARCHITECTURE §15.6)

/** A profile with every shop upgrade at its max level (Kernboost unlocked). */
function maxedShop() {
  const p = defaultProfile(NOW);
  for (const id in CONFIG.shop.upgrades) p.upgrades[id] = CONFIG.shop.upgrades[id].maxLevel;
  p.characters = Object.keys(CONFIG.characters);
  p.weapons = Object.keys(CONFIG.weapons).filter((id) => CONFIG.weapons[id].unlock > 0);
  return p;
}

test('overclock: price curve rounded to 100, unlock once every upgrade is maxed, purchase and reasons', () => {
  const O = CONFIG.shop.overclock;
  // 2.0: "Grundschaden" – +0,02 on the damage multiplier (the pool of every damage bonus), not +2 % of the player's damage
  assert.deepEqual([O.name, O.desc, O.icon, O.baseCost, O.growth, O.maxLevel, O.mods], ['Kernboost', '+2 % Grundschaden je Stufe', 'turbo', 20000, 1.15, 25, { pct: { damage: 0.02 } }]);
  // no near-twin of a card or shop name: as "Übertakten" it was one letter from the passive
  // "Übertakter" that evolution hints name ("Evo braucht: Übertakter") – the two read as one thing
  const edits = (a, b) => {
    let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
    for (let i = 1; i <= a.length; i++) {
      const cur = [i];
      for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = cur;
    }
    return prev[b.length];
  };
  const names = [CONFIG.passives, CONFIG.shop.upgrades, CONFIG.characters].flatMap((g) => Object.values(g).map((d) => d.name));
  for (const w of Object.values(CONFIG.weapons)) names.push(w.name, w.evolution.name);
  const ach = CONFIG.achievements.find((a) => a.id === 'overclock10').name;
  for (const own of [O.name, ach]) for (const n of names) assert.ok(edits(own.toUpperCase(), n.toUpperCase()) >= 4, `${own} vs ${n}`);
  assert.equal(edits('ÜBERTAKTEN', 'ÜBERTAKTER'), 1);
  // price of level + 1 = baseCost × growth^level to the nearest 100 (20000 × 1.15² is 26.449,99… in floating point)
  assert.deepEqual([0, 1, 2, 9, 19].map(overclockCost), [20000, 23000, 26500, 70400, 284600]);
  for (let l = 0; l < O.maxLevel; l++) {
    const c = overclockCost(l);
    assert.ok(Number.isInteger(c) && c % 100 === 0, `level ${l + 1}: ${c}`);
    assert.ok(Math.abs(c - O.baseCost * O.growth ** l) <= 50 + c * 1e-9, `level ${l + 1}: ${c} is the rounded price`);
    if (l > 0) assert.ok(c > overclockCost(l - 1), 'prices rise per level');
  }
  assert.equal(overclockCost(O.maxLevel), null, 'MAX');
  assert.deepEqual([overclockCost(NaN), overclockCost(-3), overclockCost('x')], [O.baseCost, O.baseCost, O.baseCost]);
  assert.equal(overclockMaxLevel(), O.maxLevel);

  const p = defaultProfile(NOW);
  p.credits = 1e7;
  const ids = Object.keys(CONFIG.shop.upgrades);
  assert.deepEqual(upgradesMaxed(p), { done: 0, total: ids.length });
  assert.equal(overclockUnlocked(p), false);
  assert.deepEqual(canBuyOverclock(p), { ok: false, reason: 'locked', cost: O.baseCost });
  const before = clone(p);
  assert.deepEqual(buy(p, 'overclock'), { ok: false, reason: 'locked', cost: O.baseCost, level: 0 });
  assert.deepEqual(p, before, 'locked: nothing changes');
  // all upgrades but one at max – the mining rig counts as well ('Alle Upgrades auf Max')
  for (const id of ids) p.upgrades[id] = CONFIG.shop.upgrades[id].maxLevel;
  p.upgrades.mining -= 1;
  assert.deepEqual(upgradesMaxed(p), { done: ids.length - 1, total: ids.length });
  assert.equal(overclockUnlocked(p), false);
  p.upgrades.mining += 1;
  assert.equal(overclockUnlocked(p), true);
  assert.deepEqual(buyOverclock(p), { ok: true, reason: null, cost: 20000, level: 1 });
  assert.deepEqual(buy(p, 'overclock'), { ok: true, reason: null, cost: 23000, level: 2 }, 'one entry point for the UI');
  assert.deepEqual([p.overclock, overclockLevel(p), p.credits], [2, 2, 1e7 - 43000]);
  p.credits = 26499;
  assert.deepEqual(buyOverclock(p), { ok: false, reason: 'credits', cost: 26500, level: 2 });
  assert.equal(p.credits, 26499);
  p.overclock = O.maxLevel;
  p.credits = MAX_CREDITS;
  assert.deepEqual(buyOverclock(p), { ok: false, reason: 'max', cost: null, level: O.maxLevel });
  assert.equal(canBuyOverclock(null).reason, 'unknown');
  assert.equal(overclockLevel({ overclock: 'lots' }), 0);
  assert.equal(overclockLevel({ overclock: 1e9 }), O.maxLevel, 'readers clamp');
  // 2.0 (user decision 02.12.2026): capped at level 25 – a long goal, but a reachable one, and no
  // unlimited strength to buy (fair all-time board)
  assert.equal(O.maxLevel, 25);
  assert.ok(overclockCost(O.maxLevel - 1) < MAX_CREDITS);
});

test('overclock: level × mods in the MetaBonuses, bought levels keep it open, never in the daily', () => {
  const p = defaultProfile(NOW);
  p.overclock = 12;
  assert.deepEqual(computeMetaBonuses(p), { add: {}, pct: { damage: 0.24 }, rerolls: 0, revives: 0, retention: 0, weapons: [], abilities: { nova: 1, dash: 1, storm: 1 } });
  p.upgrades.damage = CONFIG.shop.upgrades.damage.maxLevel;
  assert.equal(computeMetaBonuses(p).pct.damage, 0.54, 'Waffenkalibrierung +30 % and Kernboost +24 % add up like upgrades');
  p.overclock = 1e6;
  assert.equal(computeMetaBonuses(p).pct.damage, Math.round((0.3 + CONFIG.shop.overclock.maxLevel * 0.02) * 100) / 100, 'clamped to maxLevel (2.0: 25 → +50 %)');
  // bought levels keep working when an upgrade is missing (e.g. a new one in an update) – and since 2.0.4
  // they keep Kernboost open as well: levels were only ever sold while it was open
  const q = maxedShop();
  q.overclock = 5;
  q.upgrades.hp = 0;
  assert.equal(overclockUnlocked(q), true);
  assert.equal(canBuyOverclock(q).reason, 'credits');
  assert.equal(computeMetaBonuses(q).pct.damage, 0.4);
  // the run: (1 + Σpct) on the character's damage; the daily drops every MetaBonus
  const m = maxedShop();
  m.overclock = 20;
  const meta = computeMetaBonuses(m);
  assert.equal(meta.pct.damage, 0.7);
  const plain = createWorld({ seed: 'oc', characterId: 'vex' });
  const strong = createWorld({ seed: 'oc', characterId: 'vex', meta });
  assert.ok(Math.abs(strong.stats.damage - plain.stats.damage * 1.7) < 1e-9, `damage ${strong.stats.damage}`);
  const daily = createWorld({ seed: 'daily-2026-11-03', characterId: 'vex', daily: true, heat: 7, meta });
  const fair = createWorld({ seed: 'daily-2026-11-03', characterId: 'vex', daily: true });
  assert.equal(daily.meta, null);
  assert.deepEqual(daily.stats, fair.stats, 'the daily (and its leaderboard) knows no Kernboost');
});

test('overclock: profile normalisation – integer 0..maxLevel, default 0, never wiped', () => {
  const O = CONFIG.shop.overclock;
  const n = (v) => normalizeProfile({ version: 2, overclock: v }, { now: NOW }).overclock;
  assert.deepEqual([n(12), n('7'), n(4.9), n(-3), n(NaN), n(null), n({}), n(1e12)], [12, 7, 4, 0, 0, 0, 0, O.maxLevel]);
  assert.equal(normalizeProfile({ version: 2, credits: 50 }, { now: NOW }).overclock, 0, 'a stage-3 save gets the new field');
  assert.equal(migrateProfile({ version: 1, credits: 5 }, 1, { now: NOW }).overclock, 0);
  assert.equal(normalizeProfile({ version: PROFILE_VERSION + 1, overclock: O.maxLevel + 50 }, { now: NOW }).overclock, O.maxLevel + 50, "a newer build's save keeps its level");
  const p = defaultProfile(NOW);
  p.overclock = 3; // a bought level without the flag (2.0.4: kept, and it keeps Kernboost open)
  const loaded = normalizeProfile(clone(p), { now: NOW });
  assert.deepEqual([loaded.overclock, overclockLevel(loaded)], [3, 3]);
  assert.equal(loaded.overclockOpen, true);
});

test('overclock: shop model, effect texts, shop badge and the near-miss note', () => {
  const O = CONFIG.shop.overclock;
  const p = defaultProfile(NOW);
  const total = Object.keys(CONFIG.shop.upgrades).length;
  const s = shopModel(p, null, NOW).overclock;
  assert.deepEqual(Object.keys(s), [
    'id', 'name', 'desc', 'icon', 'color', 'unlocked', 'level', 'maxLevel', 'cost', 'costText', 'affordable', 'missing', 'missingText',
    'totalText', 'nextText', 'needText', 'upgradesMaxed', 'upgradesTotal',
  ]);
  assert.deepEqual(
    [s.id, s.name, s.icon, s.unlocked, s.level, s.maxLevel, s.cost, s.costText, s.affordable, s.missing, s.totalText, s.nextText, s.needText],
    // 2.0: the run's real damage multiplier now → after the next level (no upgrades yet: ×1,00 → ×1,02)
    ['overclock', 'Kernboost', 'turbo', false, 0, O.maxLevel, 20000, '20.000', false, 0, 'Schaden ×1,00', '×1,02', 'Alle Upgrades auf Max: 0/' + total],
  );
  Object.assign(p.upgrades, { hp: CONFIG.shop.upgrades.hp.maxLevel, revive: 1 });
  assert.equal(shopModel(p, null, NOW).overclock.needText, 'Alle Upgrades auf Max: 2/' + total);

  const q = maxedShop();
  q.overclock = 12;
  q.credits = 100000;
  const cost = overclockCost(12);
  const u = shopModel(q, null, NOW).overclock;
  assert.deepEqual(
    [u.unlocked, u.level, u.cost, u.costText, u.affordable, u.missing, u.missingText, u.totalText, u.nextText, u.needText, u.upgradesMaxed],
    // Waffenkalibrierung 5 (+0,30) and 12 levels (+0,24) in one pool: ×1,54, the next level ×1,56 (+1,3 %)
    [true, 12, cost, fmtInt(cost), false, cost - 100000, fmtInt(cost - 100000), 'Schaden ×1,54', '×1,56', null, total],
  );
  assert.equal(countAffordable(q), 0);
  // the near-miss note names the next level within 75 % of its price and about two runs (the larger
  // of this run's credits and the average run): a quarter of a late level is weeks of runs, no
  // "almost there" (before: "Noch 138.500 Credits bis … Stufe 25" on 20 results in a row)
  q.stats.runs = 10;
  q.stats.creditsEarned = 70000; // 7.000 a run, a late regular player
  const late = (balance, credits = 7000) => nearMissNotes(q, summary({}), { records: [], balance, balanceBefore: balance - credits, credits });
  const near = Math.ceil(cost * 0.75);
  assert.ok(cost - near > 2 * 7000, `level 13: ${fmtInt(cost - near)} missing at 75 %`);
  assert.deepEqual(late(near), [], 'weeks of runs away');
  assert.deepEqual(late(cost - 14000), [{ text: 'Noch 14.000 Credits bis Kernboost Stufe 13', kind: 'near', icon: 'turbo' }]);
  assert.deepEqual(late(cost - 14001), []);
  assert.equal(late(cost - 14001, 7001).length, 1, 'two runs like this one');
  assert.equal(late(cost - 14000, 0).length, 1, 'a run without credits: the average run counts');
  // a run that reaches it says so
  q.credits = cost;
  assert.deepEqual(nearMissNotes(q, summary({}), { records: [], balance: cost, balanceBefore: cost - 10, credits: 10 }).at(-1), { text: 'Jetzt bezahlbar: Kernboost Stufe 13', kind: 'info', icon: 'shop' });
  assert.equal(countAffordable(q), 1, 'the SHOP dot shows an affordable level');
  const a = shopModel(q, null, NOW).overclock;
  assert.deepEqual([a.affordable, a.missing, a.missingText], [true, 0, '0']);
  q.overclock = O.maxLevel;
  const top = shopModel(q, null, NOW).overclock;
  assert.deepEqual([top.cost, top.costText, top.affordable, top.nextText, top.totalText], [null, 'MAX', false, null, 'Schaden ×1,80']);
  for (const x of [s, u, a, top]) {
    assertClean(x);
    assertGermanNumbers(x);
  }
});

// ---------------------------------------------------------------------------------------------
// meta/progression.js – stage-2 rules (stage-3 income silenced with quiet())

test('progression: extraction and death move credits and heat within bounds', () => {
  const p = quiet(defaultProfile(NOW));
  const r1 = applyRunResult(p, summary({ runId: 'a', outcome: 'extracted', creditsKept: 400, retention: 1, zoneCleared: true }), { now: NOW + 1 });
  assert.deepEqual(
    { credits: r1.credits, balance: r1.balance, heatBefore: r1.heatBefore, heatAfter: r1.heatAfter, firstExtraction: r1.firstExtraction, duplicate: r1.duplicate },
    { credits: 400, balance: 400, heatBefore: 0, heatAfter: CONFIG.heat.extract, firstExtraction: true, duplicate: false },
  );
  assert.equal(p.heat, 1);
  assert.equal(p.bestHeat, 1);
  assert.equal(p.updatedAt, NOW + 1);
  assert.equal(p.lastRunId, 'a');
  const r2 = applyRunResult(p, summary({ runId: 'b', outcome: 'extracted', creditsKept: 10, zoneCleared: true }), { now: NOW + 2 });
  assert.equal(r2.firstExtraction, false);
  assert.equal(p.heat, 2);
  assert.equal(r2.firstDeath, false);
  const r3 = applyRunResult(p, summary({ runId: 'c', creditsKept: 30 }), { now: NOW + 3 });
  assert.equal(r3.heatAfter, 1);
  assert.equal(r3.firstDeath, true);
  assert.equal(applyRunResult(p, summary({ runId: 'c2', creditsKept: 0 }), { now: NOW }).firstDeath, false);
  p.heat = 1;
  assert.equal(p.credits, 440);
  applyRunResult(p, summary({ runId: 'd' }), { now: NOW });
  applyRunResult(p, summary({ runId: 'e' }), { now: NOW });
  assert.equal(p.heat, 0, 'heat never drops below 0');
  assert.equal(p.bestHeat, 2);
  p.heat = HEAT_MAX;
  const r4 = applyRunResult(p, summary({ runId: 'f', outcome: 'extracted' }), { now: NOW });
  assert.equal(r4.heatAfter, HEAT_MAX, 'heat capped at heat.max');
  assert.deepEqual([p.stats.runs, p.stats.extractions, p.stats.deaths], [7, 3, 4]);
});

test('progression: daily runs never change heat', () => {
  const p = defaultProfile(NOW);
  p.heat = 3;
  p.bestHeat = 3;
  for (const outcome of ['extracted', 'dead']) {
    const r = applyRunResult(p, summary({ runId: 'daily-' + outcome, outcome, daily: true, heat: 0 }), { now: NOW });
    assert.equal(r.heatBefore, 3);
    assert.equal(r.heatAfter, 3);
    assert.equal(p.heat, 3);
  }
  assert.equal(nextHeat(3, 'extracted', true), 3);
  assert.equal(nextHeat(3, 'dead', false), 2);
});

test('progression: idempotent per runId', () => {
  const p = quiet(defaultProfile(NOW));
  applyRunResult(p, summary({ runId: 'same', outcome: 'extracted', creditsKept: 250 }), { now: NOW });
  const snap = clone(p);
  const r = applyRunResult(p, summary({ runId: 'same', outcome: 'extracted', creditsKept: 250 }), { now: NOW + 99 });
  assert.equal(r.duplicate, true);
  assert.equal(r.credits, 0);
  assert.equal(r.balance, 250);
  assert.deepEqual(r.records, []);
  assert.deepEqual([r.missions, r.achievements, r.collectionNew, r.notes, r.daily, r.passXp], [[], [], [], [], null, 0]);
  assert.equal(r.adDouble.available, false);
  assert.deepEqual(p, snap, 'nothing changes on a repeat');
  // numeric ids work too, a new id counts again
  applyRunResult(p, summary({ runId: 17, creditsKept: 5 }), { now: NOW });
  assert.equal(applyRunResult(p, summary({ runId: 17, creditsKept: 5 }), { now: NOW }).duplicate, true);
  assert.equal(p.credits, 255);
});

test('progression: 2.0 audit – a run booked before other runs came in between is still refused (ring of run ids)', () => {
  // a second window continued the kept run x and booked it, then a run y – the first window ends x
  const p = quiet(defaultProfile(NOW));
  applyRunResult(p, summary({ runId: 'x', creditsKept: 100 }), { now: NOW });
  applyRunResult(p, summary({ runId: 'y', creditsKept: 7 }), { now: NOW + 1 });
  const snap = clone(p);
  const again = applyRunResult(p, summary({ runId: 'x', creditsKept: 100 }), { now: NOW + 2 });
  assert.equal(again.duplicate, true);
  assert.equal(again.credits, 0);
  assert.deepEqual(p, snap, 'no second credit, no second run');
  assert.equal(p.lastRunId, 'y');
  assert.deepEqual(p.recentRunIds, ['x', 'y'], 'oldest first');
  assert.deepEqual([runBooked(p, 'x'), runBooked(p, 'y'), runBooked(p, 'z'), runBooked(p, null), runBooked(null, 'x')], [true, true, false, false, false]);
  // the newest RECENT_RUNS stay: the oldest drop out, lastRunId always stays in
  for (let i = 0; i < RECENT_RUNS + 5; i++) applyRunResult(p, summary({ runId: 'r' + i, creditsKept: 0 }), { now: NOW + 10 + i });
  assert.equal(p.recentRunIds.length, RECENT_RUNS);
  assert.equal(p.recentRunIds.at(-1), p.lastRunId);
  assert.deepEqual([runBooked(p, 'r5'), runBooked(p, 'r4'), runBooked(p, 'x')], [true, false, false]);
  assert.deepEqual(normalizeProfile(clone(p), { now: NOW }).recentRunIds, p.recentRunIds, 'saved and loaded');
  // a profile without a ring (main.js's stand-in, an unnormalized one) keeps its lastRunId refused
  const bare = quiet(defaultProfile(NOW));
  delete bare.recentRunIds;
  bare.lastRunId = 'old';
  applyRunResult(bare, summary({ runId: 'new' }), { now: NOW });
  assert.deepEqual(bare.recentRunIds, ['old', 'new']);
  assert.equal(applyRunResult(bare, summary({ runId: 'old' }), { now: NOW }).duplicate, true);
});

test('profile: 2.0 audit – an older save starts the ring of booked runs with its lastRunId; a broken ring is cleaned', () => {
  const old = defaultProfile(NOW);
  delete old.recentRunIds; // 1.1.2 and the 2.0 builds before the audit
  old.lastRunId = 'r-40';
  const p = normalizeProfile(old, { now: NOW });
  assert.deepEqual(p.recentRunIds, ['r-40']);
  assert.equal(applyRunResult(quiet(p), summary({ runId: 'r-40' }), { now: NOW }).duplicate, true, 'its last run stays refused');
  const messy = normalizeProfile({ ...defaultProfile(NOW), lastRunId: 'last', recentRunIds: ['a', 'a', '', null, { id: 1 }, 7, 'x'.repeat(500), 'b'] }, { now: NOW });
  assert.deepEqual(messy.recentRunIds, ['a', 7, 'b', 'last'], 'valid ids, each once, lastRunId always in');
  assert.deepEqual(normalizeProfile({ ...defaultProfile(NOW), recentRunIds: 'nope' }, { now: NOW }).recentRunIds, []);
  const long = normalizeProfile({ ...defaultProfile(NOW), lastRunId: 'z', recentRunIds: Array.from({ length: 300 }, (_, i) => 'id' + i) }, { now: NOW });
  assert.equal(long.recentRunIds.length, RECENT_RUNS, 'the newest only');
  assert.deepEqual(long.recentRunIds.slice(-2), ['id299', 'z']);
  const odd = normalizeProfile({ ...defaultProfile(NOW), lastRunId: 'id3', recentRunIds: Array.from({ length: 80 }, (_, i) => 'id' + i) }, { now: NOW });
  assert.equal(odd.recentRunIds.length, RECENT_RUNS);
  assert.equal(odd.recentRunIds.at(-1), 'id3', 'lastRunId is the newest booked run: kept, and last');
});

test('progression: zone boss unlocks the next zone (capped, not from locked zones)', () => {
  const p = defaultProfile(NOW);
  const r1 = applyRunResult(p, summary({ runId: 1, bossKilled: true, zoneCleared: true, zoneIndex: 0 }), { now: NOW });
  assert.equal(r1.zoneUnlocked, 1, 'counts even though the player died afterwards');
  assert.equal(r1.firstBossKill, true);
  assert.equal(p.zonesUnlocked, 2);
  assert.equal(p.zoneBest[0].cleared, true);
  const r2 = applyRunResult(p, summary({ runId: 2, bossKilled: true, zoneIndex: 0 }), { now: NOW });
  assert.equal(r2.zoneUnlocked, null);
  assert.equal(r2.firstBossKill, false);
  const r3 = applyRunResult(p, summary({ runId: 3, bossKilled: true, zoneIndex: 2, daily: true }), { now: NOW });
  assert.equal(r3.zoneUnlocked, null, 'a boss in a zone the player has not unlocked skips nothing');
  assert.equal(p.zonesUnlocked, 2);
  assert.equal(p.zoneBest[2].cleared, false, 'nor does it mark that zone cleared');
  // … not even after saving and loading again (normalizeProfile derives unlocks from cleared zones)
  const b = fakeBackend();
  assert.equal(createProfileStorage({ backend: b, now: NOW }).save(p), true);
  const reloaded = createProfileStorage({ backend: b, now: NOW }).load();
  assert.equal(reloaded.source, 'main');
  assert.equal(reloaded.data.zonesUnlocked, 2, 'still 2 after a reload');
  assert.deepEqual(reloaded.data.zoneBest.map((z) => z.cleared), p.zoneBest.map((z) => z.cleared));
  const r4 = applyRunResult(p, summary({ runId: 4, bossKilled: true, zoneIndex: 1 }), { now: NOW });
  assert.equal(r4.zoneUnlocked, 2);
  const r5 = applyRunResult(p, summary({ runId: 5, bossKilled: true, zoneIndex: 2 }), { now: NOW });
  assert.equal(r5.zoneUnlocked, 3, '2.0: VOID-HERZ opens the fourth zone');
  assert.equal(p.zoneBest[2].cleared, true, 'now unlocked, so its boss clears it');
  const r6 = applyRunResult(p, summary({ runId: 6, bossKilled: true, zoneIndex: ZONES - 1 }), { now: NOW });
  assert.equal(r6.zoneUnlocked, null);
  assert.equal(p.zonesUnlocked, ZONES, 'capped at the zone count');
  assert.equal(p.stats.bossKills, 6);
  assert.equal(migrateProfile(clone(p), PROFILE_VERSION, { now: NOW }).zonesUnlocked, ZONES);
});

test('progression: records, zone bests and statistics', () => {
  const p = quiet(defaultProfile(NOW));
  const r1 = applyRunResult(p, summary({ runId: 1 }), { now: NOW });
  assert.deepEqual(r1.records, [
    { key: 'time', value: 200, prev: 0 },
    { key: 'kills', value: 300, prev: 0 },
    { key: 'level', value: 12, prev: 0 },
    { key: 'combo', value: 40, prev: 0 },
    { key: 'credits', value: 120, prev: 0 },
  ]);
  const r2 = applyRunResult(p, summary({ runId: 2, time: 250.456, kills: 100, level: 12, bestCombo: 10, creditsKept: 20, zoneIndex: 1 }), { now: NOW });
  assert.deepEqual(r2.records, [{ key: 'time', value: 250.46, prev: 200 }]);
  assert.deepEqual(p.best, { time: 250.46, kills: 300, level: 12, combo: 40, credits: 120 });
  assert.deepEqual(p.zoneBest[0], { time: 200, credits: 120, cleared: false, extractions: 0, extractHeat: 0 });
  assert.deepEqual(p.zoneBest[1], { time: 250.46, credits: 20, cleared: false, extractions: 0, extractHeat: 0 });
  assert.deepEqual(p.stats, {
    runs: 2, deaths: 2, extractions: 0, kills: 400, playTime: 450.5, creditsEarned: 140,
    bossKills: 0, miniBossKills: 2, chestsOpened: 2, evolutions: 2,
    dailyRuns: 0, loginClaims: 0, missionsDone: 0, adsWatched: 0, novaUses: 0, dashUses: 0, stormUses: 0,
  });
  assert.deepEqual(normalizeProfile(clone(p), { now: 1 }), p, 'the result is a normalised profile');
});

test('progression: hostile summaries never corrupt the profile', () => {
  const p = defaultProfile(NOW);
  for (const s of [null, 7, 'x', []]) {
    const r = applyRunResult(p, s, { now: NOW });
    assert.equal(r.credits, 0);
    assert.equal(r.duplicate, false);
  }
  assert.deepEqual(p, defaultProfile(NOW));
  const r = applyRunResult(p, { runId: 'evil', outcome: 'weird', creditsKept: NaN, credits: 'lots', time: -5, kills: Infinity, level: '9', bestCombo: -2, zoneIndex: 9, evolutions: 'all', miniBossKills: 1e400, daily: 'yes', seed: { x: 1 }, enemyKills: { glitch: -3, __proto__: 5 }, weapons: 'all', passives: [1], deathContext: { boss: 'x', nextPortalIn: 'soon' } }, { now: 'later' });
  assert.equal(r.credits, 0);
  assert.equal(r.heatAfter, 0, 'unknown outcome counts as death');
  assert.equal(p.stats.deaths, 1);
  assert.equal(p.updatedAt, NOW);
  assertClean(p, 'profile');
  assertClean(r, 'reward');
  assert.deepEqual(normalizeProfile(clone(p), { now: 1 }), p);
  // creditsKept missing → credits × retention
  const q = quiet(defaultProfile(NOW));
  applyRunResult(q, { runId: 'r', outcome: 'dead', credits: 101, retention: 0.35 }, { now: NOW });
  assert.equal(q.credits, 35);
  applyRunResult(q, { runId: 's', outcome: 'dead', credits: 100 }, { now: NOW });
  assert.equal(q.credits, 35 + Math.floor(100 * CONFIG.run.deathRetention));
  // balance cap
  q.credits = MAX_CREDITS - 5;
  const capped = applyRunResult(q, summary({ runId: 't', creditsKept: 100 }), { now: NOW });
  assert.equal(capped.credits, 5);
  assert.equal(q.credits, MAX_CREDITS);
});

test('progression: heatInfo', () => {
  assert.deepEqual(heatInfo(0), { creditsMul: 1, enemiesPct: 0, hpPct: 0, speedPct: 0, dmgPct: 0 });
  withHeatRates(() => {
    assert.deepEqual(heatInfo(3), { creditsMul: 1.75, enemiesPct: 45, hpPct: 36, speedPct: 9, dmgPct: 15 });
    assert.deepEqual(heatInfo(7), { creditsMul: 2.75, enemiesPct: 105, hpPct: 84, speedPct: 21, dmgPct: 35 });
  });
  // what the menu and portal texts say is what the simulation applies (world.mods over heat 0)
  // 2.1: measured in the last zone – it carries every heat (zone 1 plays at heat 3 at most, tests/heat-cap.test.mjs)
  const top = CONFIG.zones.length - 1;
  const base = createWorld({ seed: 'heat', heat: 0, zoneIndex: top }).mods;
  const near = (shown, mod, key) => Math.abs(shown - (mod[key] / base[key] - 1) * 100) <= 0.5 + 1e-6;
  for (let h = 0; h <= HEAT_MAX; h++) {
    const w = createWorld({ seed: 'heat', heat: h, zoneIndex: top });
    assert.equal(w.heat, h);
    const m = w.mods;
    const i = heatInfo(h);
    assert.ok(Math.abs(i.creditsMul - m.credits / base.credits) < 1e-3, `credits at heat ${h}`);
    assert.ok(near(i.enemiesPct, m, 'spawn'), `spawns at heat ${h}`);
    assert.ok(near(i.hpPct, m, 'hp') && near(i.hpPct, m, 'miniHp'), `enemy and mini-boss HP at heat ${h}`);
    // 2.1.2: the zone boss of zones 2–4 carries its own step, which fades with heat (zoneStep.bossHeatFade) – it
    // gains with every heat level, but less than the horde
    const bossPct = (m.bossHp / base.bossHp - 1) * 100;
    assert.ok(bossPct <= i.hpPct + 0.5 && (h === 0 || bossPct > 0), `zone boss HP at heat ${h}: +${bossPct} %, shown +${i.hpPct} %`);
    assert.ok(near(i.speedPct, m, 'speed'), `speed at heat ${h}`);
    assert.ok(near(i.dmgPct, m, 'damage'), `damage at heat ${h}`);
  }
  assert.deepEqual(heatInfo(-2), heatInfo(0));
  assert.deepEqual(heatInfo(999), heatInfo(HEAT_MAX));
  assert.deepEqual(heatInfo('x'), heatInfo(0));
});

// ---------------------------------------------------------------------------------------------
// meta/progression.js – stage 3

test('progression: a run feeds missions, collection, pass, achievements – credits add up', () => {
  const p = defaultProfile(NOW);
  refreshMeta(p, NOW);
  const s = summary({ runId: 'x1', outcome: 'extracted', creditsKept: 400, retention: 1, enemyKills: { glitch: 250, hunter: 1 } });
  const r = applyRunResult(p, s, { now: NOW + 60000 });
  assert.equal(r.runId, 'x1');
  assert.equal(r.credits, 400, 'the run itself');
  assert.equal(r.balanceBefore, 0);
  assert.equal(r.balanceBefore + r.credits + r.bonusCredits, r.balance, 'count-up arithmetic');
  assert.equal(r.balance, p.credits);
  const paid = r.missions.reduce((n, m) => n + m.reward, 0) + r.achievements.reduce((n, a) => n + (a.reward.credits || 0), 0);
  assert.equal(r.bonusCredits, paid, 'missions + achievements, nothing else');
  assert.ok(r.achievements.some((a) => a.id === 'extract1'), 'first extraction');
  for (const a of r.achievements) assert.ok(p.achievements[a.id] >= 1);
  assert.deepEqual(r.collectionNew.map((e) => e.category + ':' + e.id).sort(), ['enemies:glitch', 'enemies:hunter', 'evolutions:plasmaStorm', 'passives:overclock', 'weapons:plasma']);
  assert.equal(r.passXp, p.pass.xp, 'all pass XP of a fresh season came from this result');
  assert.equal(r.passXp, (r.missions.reduce((n, m) => n + m.passXp, 0)) + Math.floor(200 / 60 * CONFIG.pass.runXp.perMinute + 300 * CONFIG.pass.runXp.perKill + CONFIG.pass.runXp.extract + CONFIG.pass.runXp.miniBoss + 1e-9));
  assert.equal(r.passTierUps, passView(p, NOW).tier);
  assert.equal(r.daily, null);
  assert.deepEqual(r.adDouble, { available: true, credits: 400, done: false });
  assert.equal(p.ads.runsSinceInterstitial, 1);
  assert.equal(p.stats.missionsDone, r.missions.length);
  assert.ok(r.notes.length <= 3 && r.notes.every((n) => ['near', 'record', 'info'].includes(n.kind)));
  assertClean(r);
  assertGermanNumbers(r.notes);
  // the same run again: nothing moves (missions, collection, pass, achievements, ads counter)
  const snap = clone(p);
  const again = applyRunResult(p, s, { now: NOW + 120000 });
  assert.equal(again.duplicate, true);
  assert.deepEqual(p, snap);
  assert.deepEqual(normalizeProfile(clone(p), { now: 1 }), p, 'stage-3 writes are normalised data');
});

test('progression: missions and pass also count daily runs; heat and zones stay untouched', () => {
  const p = defaultProfile(NOW);
  p.heat = 4;
  p.bestHeat = 4;
  const info = dailyInfo(NOW);
  const s = summary({ runId: 'dly', daily: true, seed: info.seed, zoneIndex: 2, bossKilled: true, zoneCleared: true, outcome: 'extracted', creditsKept: 300, retention: 1, heat: 0 });
  const r = applyRunResult(p, s, { now: NOW });
  assert.equal(p.heat, 4);
  assert.equal(p.zonesUnlocked, 1);
  assert.equal(r.zoneUnlocked, null);
  assert.equal(p.stats.dailyRuns, 1);
  assert.equal(r.daily.day, info.day);
  assert.equal(r.daily.score, dailyScore(s).score);
  assert.deepEqual(r.daily.reward, { credits: CONFIG.daily.reward, passXp: CONFIG.daily.passXp });
  assert.ok(r.passXp >= CONFIG.daily.passXp, 'the daily XP is part of the pass XP of this result');
  assert.equal(p.daily.days, 1);
  assert.equal(dailyBoard(p, info.day).length, 1);
  assert.equal(r.balanceBefore + r.credits + r.bonusCredits, r.balance);
});

test('progression: credits doubled once per run (rewarded ad)', () => {
  const p = quiet(defaultProfile(NOW));
  const r = applyRunResult(p, summary({ runId: 'd1', creditsKept: 120 }), { now: NOW });
  const bal = p.credits;
  const earned = p.stats.creditsEarned;
  const d = applyAdDouble(p, r);
  assert.deepEqual(d, { ok: true, credits: 120, balance: bal + 120, achievements: [] });
  assert.equal(p.credits, bal + 120);
  assert.deepEqual(r.adDouble, { available: false, credits: 120, done: true });
  assert.equal(r.balance, p.credits, 'the results screen counts up to the new balance');
  assert.equal(p.ads.doubled, 'd1');
  assert.equal(p.stats.adsWatched, 1);
  assert.equal(p.stats.creditsEarned, earned + 120);
  assert.equal(applyAdDouble(p, r).ok, false, 'not twice with the same result');
  assert.equal(applyAdDouble(p, { ...clone(r), adDouble: { available: true, credits: 120, done: false } }).ok, false, 'not twice per runId');
  assert.equal(p.credits, bal + 120);
  // nothing credited → nothing to double; a duplicate result never
  const z = applyRunResult(p, summary({ runId: 'd2', creditsKept: 0 }), { now: NOW });
  assert.equal(z.adDouble.available, false);
  assert.equal(applyAdDouble(p, z).ok, false);
  const dup = applyRunResult(p, summary({ runId: 'd2' }), { now: NOW });
  assert.equal(dup.duplicate, true);
  assert.equal(applyAdDouble(p, dup).ok, false);
  assert.equal(applyAdDouble(p, null).ok, false);
  assert.equal(applyAdDouble(null, r).ok, false);
  // after the next run the old result can still not be doubled again (reward object guard)
  applyRunResult(p, summary({ runId: 'd3', creditsKept: 10 }), { now: NOW });
  assert.equal(applyAdDouble(p, r).ok, false);
  assert.deepEqual(normalizeProfile(clone(p), { now: 1 }), p);
});

test('progression: explanation only with hints, near-miss notes after it', () => {
  const p = quiet(defaultProfile(NOW));
  const r1 = applyRunResult(p, summary({ runId: 'n1' }), { now: NOW });
  assert.ok(!r1.notes.some((n) => n.kind === 'explain'), 'the bot (hints: false) never learns');
  assert.equal(p.hints.death, false);
  const r2 = applyRunResult(p, summary({ runId: 'n2', retention: 0.35 }), { now: NOW, hints: true });
  assert.deepEqual(r2.notes[0], { text: 'Nur 35 % behalten – extrahiere für 100 %', kind: 'explain', icon: 'portal' });
  assert.equal(p.hints.death, true);
  assert.ok(!applyRunResult(p, summary({ runId: 'n3' }), { now: NOW, hints: true }).notes.some((n) => n.kind === 'explain'), 'once');
  const q = quiet(defaultProfile(NOW));
  assert.ok(!applyRunResult(q, summary({ runId: 'e1', outcome: 'extracted' }), { now: NOW, hints: true }).notes.some((n) => n.kind === 'explain'));
  assert.ok(!applyRunResult(q, summary({ runId: 'e2', daily: true }), { now: NOW, hints: true }).notes.some((n) => n.kind === 'explain'));
});

test('progression: refreshMeta, markSeen and the ad bookkeeping', () => {
  const p = defaultProfile(0);
  const out = refreshMeta(p, NOW);
  assert.equal(p.lastSeenAt, NOW);
  assert.equal(p.mining.lastAt, NOW, 'the mining bot starts');
  assert.equal(p.pass.season, seasonInfo(NOW).season);
  assert.equal(p.missions.day, dayKey(NOW));
  assert.equal(p.missions.list.length, CONFIG.missions.perDay);
  assert.deepEqual(out, { season: null, achievements: [] });
  // a season that ended meanwhile is paid out on the next refresh
  p.pass.xp = CONFIG.pass.xpPerTier * 3;
  const next = refreshMeta(p, NOW + CONFIG.pass.seasonDays * DAY_MS);
  assert.equal(next.season.endedSeason, 1);
  assert.ok(next.season.granted.length >= 1);
  assert.equal(p.pass.xp, 0);
  // badges clear when a screen was opened
  assert.equal(markSeen(p, 'missions', NOW), true);
  assert.equal(markSeen(p, 'missions', NOW), false);
  assert.equal(p.seen.missions, dayKey(NOW + CONFIG.pass.seasonDays * DAY_MS), 'the shown (stored, later) day');
  p.achievements.extract1 = NOW;
  assert.equal(markSeen(p, 'achievements', NOW), true);
  assert.equal(p.seen.achievements, 1);
  p.collection.weapons.plasma = true;
  assert.equal(markSeen(p, 'collection', NOW), true);
  assert.equal(p.seen.collection, 1);
  assert.equal(markSeen(p, 'nope', NOW), false);
  assert.equal(noteRewardedAd(p), 1);
  p.ads.runsSinceInterstitial = 4;
  noteInterstitial(p);
  assert.equal(p.ads.runsSinceInterstitial, 0);
  assert.deepEqual(normalizeProfile(clone(p), { now: 1 }), p);
  assert.doesNotThrow(() => refreshMeta(null, NOW));
  assert.equal(markSeen(null, 'missions', NOW), false);
});

test('progression: refreshMeta runs the day state on now – a future lastSeenAt never pins missions or the pass', () => {
  // a stage-2 save written with the clock ahead, and a corrupt one: the update time stays the clock
  // guard (§14.4), but today's missions, the season and the mining start follow the real time
  for (const updatedAt of [NOW + 400 * DAY_MS, 1e20]) {
    const p = migrateProfile({ version: 1, createdAt: NOW - 9 * DAY_MS, updatedAt, credits: 5 }, 1, { now: NOW });
    assert.ok(p.lastSeenAt > NOW + 300 * DAY_MS, 'updatedAt ' + updatedAt + ' seeds lastSeenAt');
    refreshMeta(p, NOW);
    assert.equal(p.missions.day, dayKey(NOW), 'updatedAt ' + updatedAt);
    assert.equal(p.pass.season, seasonInfo(NOW).season);
    assert.equal(p.mining.lastAt, NOW);
    assert.equal(passView(p, NOW).endsInMs, seasonInfo(NOW).endsInMs);
    refreshMeta(p, NOW + DAY_MS);
    assert.equal(p.missions.day, dayKey(NOW + DAY_MS), 'the next day draws new missions');
    applyRunResult(p, summary({ runId: 'r-' + updatedAt }), { now: NOW + DAY_MS + H });
    assert.deepEqual([p.missions.day, p.pass.season], [dayKey(NOW + DAY_MS), seasonInfo(NOW).season], 'a run books into the same day');
  }
  // a clock that really was ahead still holds: each block only moves forward (§14.1)
  const q = defaultProfile(NOW);
  refreshMeta(q, NOW + 400 * DAY_MS);
  const ahead = [q.missions.day, q.pass.season];
  assert.deepEqual(ahead, [dayKey(NOW + 400 * DAY_MS), seasonInfo(NOW + 400 * DAY_MS).season]);
  refreshMeta(q, NOW + DAY_MS);
  assert.deepEqual([q.missions.day, q.pass.season], ahead);
  // a broken now moves nothing and falls back to the last time the profile saw
  const r = defaultProfile(NOW);
  refreshMeta(r, NOW);
  for (const bad of ['x', NaN, -5, null, undefined, 1e20]) {
    assert.doesNotThrow(() => refreshMeta(r, bad));
    assert.deepEqual([r.missions.day, r.pass.season, r.lastSeenAt], [dayKey(NOW), seasonInfo(NOW).season, NOW], String(bad));
  }
});

// ---------------------------------------------------------------------------------------------
// meta/daily.js

test('daily: one UTC day, one seed – runner and zone rotate, every pair comes round', () => {
  const info = dailyInfo(NOW);
  assert.deepEqual(Object.keys(info), ['day', 'seed', 'characterId', 'zoneIndex', 'endsInMs', 'title']);
  assert.equal(info.day, '2026-11-03');
  assert.equal(info.seed, 'daily-2026-11-03');
  assert.equal(info.title, 'DAILY 03.11.');
  assert.equal(info.endsInMs, 14 * H);
  // the same run everywhere: the local zone does not matter
  for (const tz of ['Pacific/Auckland', 'America/Los_Angeles', 'Asia/Kolkata']) assert.deepEqual(withTZ(tz, () => dailyInfo(NOW)), info, tz);
  assert.equal(dailyInfo(Date.UTC(2026, 10, 3, 23, 59, 59)).seed, info.seed);
  assert.equal(dailyInfo(Date.UTC(2026, 10, 4)).seed, 'daily-2026-11-04');
  const chars = CONFIG.daily.characters;
  const zones = CONFIG.daily.zones;
  const pairs = new Set();
  for (let i = 0; i < chars.length * zones.length; i++) {
    const d = dailyInfo(NOW + i * DAY_MS);
    assert.equal(d.characterId, chars[dayIndex(d.day) % chars.length]);
    assert.ok(zones.includes(d.zoneIndex));
    pairs.add(d.characterId + ':' + d.zoneIndex);
  }
  assert.equal(pairs.size, chars.length * zones.length, 'all runner/zone pairs within one rotation');
});

test('daily: score from CONFIG.daily.score', () => {
  const S = CONFIG.daily.score;
  const s = summary({ kills: 321, time: 245.9, level: 17, miniBossKills: 2, bossKilled: true, outcome: 'extracted' });
  const r = dailyScore(s);
  assert.equal(r.score, 321 * S.kill + 245 * S.second + 17 * S.level + 2 * S.miniBoss + S.boss + S.extract);
  assert.deepEqual(r.parts.map((x) => x.key), ['kills', 'time', 'level', 'miniBoss', 'boss', 'extract']);
  assert.equal(r.parts.reduce((n, x) => n + x.points, 0), r.score);
  assert.equal(r.parts[1].valueText, '4:05');
  assert.equal(r.parts[0].pointsText, fmtInt(321 * S.kill));
  assert.deepEqual(Object.keys(r.parts[0]), ['key', 'label', 'value', 'points', 'valueText', 'pointsText']);
  const dead = dailyScore(summary({ kills: 10, time: 30, level: 2, miniBossKills: 0, bossKilled: false }));
  assert.equal(dead.score, 10 * S.kill + 30 * S.second + 2 * S.level);
  assert.equal(dailyScore(null).score, 0);
  assert.equal(dailyScore({ kills: -5, time: NaN, level: Infinity, miniBossKills: '3' }).score, 0);
  assertClean(r);
  assertGermanNumbers(r);
});

test('daily: board, rank, best – and the reward once per UTC day', () => {
  const p = defaultProfile(NOW);
  const info = dailyInfo(NOW);
  const run = (kills, over = {}) => summary({ daily: true, seed: info.seed, kills, time: 100, level: 5, miniBossKills: 0, bestCombo: 3, ...over });
  const r1 = recordDaily(p, run(100), NOW);
  assert.deepEqual(r1.reward, { credits: CONFIG.daily.reward, passXp: CONFIG.daily.passXp });
  assert.equal(p.credits, CONFIG.daily.reward);
  assert.equal(p.pass.xp, CONFIG.daily.passXp);
  assert.deepEqual([r1.rank, r1.isBest, r1.prevBest, r1.best], [1, true, 0, r1.score]);
  assert.equal(p.daily.lastRewardDay, info.day);
  assert.equal(p.daily.days, 1);
  assert.equal(dailyRewardDue(p, info.day), false);
  const r2 = recordDaily(p, run(50), NOW + 1000);
  assert.equal(r2.reward, null, 'the reward is for the first finished daily of the day');
  assert.deepEqual([r2.rank, r2.isBest, r2.prevBest, r2.best], [2, false, r1.score, r1.score]);
  const r3 = recordDaily(p, run(300), NOW + 2000);
  assert.deepEqual([r3.rank, r3.isBest, r3.prevBest], [1, true, r1.score]);
  assert.equal(p.credits, CONFIG.daily.reward, 'still one reward');
  for (let i = 0; i < 12; i++) recordDaily(p, run(200 + i), NOW + 3000 + i);
  const weak = recordDaily(p, run(1), NOW + 9000);
  assert.equal(weak.rank, CONFIG.daily.boardSize + 1, 'did not make the board');
  const board = dailyBoard(p, info.day);
  assert.equal(board.length, CONFIG.daily.boardSize);
  assert.equal(board[0].score, r3.score);
  for (let i = 1; i < board.length; i++) assert.ok(board[i - 1].score >= board[i].score);
  assert.equal(dailyBest(p, info.day), r3.score);
  assert.deepEqual(Object.keys(board[0]), ['score', 'time', 'kills', 'level', 'extracted', 'characterId', 'zoneIndex', 'at', 'name']);
  // next UTC day: a new reward
  const tomorrow = NOW + DAY_MS;
  const t1 = recordDaily(p, run(10, { seed: dailyInfo(tomorrow).seed }), tomorrow);
  assert.notEqual(t1.reward, null);
  assert.equal(p.daily.days, 2);
  // the clock turned back to the first day: the attempt is recorded there, nothing is paid twice
  const back = recordDaily(p, run(5000), NOW + 5000);
  assert.equal(back.reward, null);
  assert.equal(back.isBest, true);
  assert.equal(p.credits, 2 * CONFIG.daily.reward);
  assert.deepEqual(normalizeProfile(clone(p), { now: 1 }), p);
});

test('daily: a run seeded before UTC midnight counts for its own day; history is capped', () => {
  const p = defaultProfile(NOW);
  const seed = dailyInfo(NOW).seed;
  const after = Date.UTC(2026, 10, 4, 0, 5);
  assert.equal(dailyDayOf(summary({ seed }), after), '2026-11-03');
  assert.equal(dailyDayOf(summary({ seed: 'custom' }), after), '2026-11-04');
  assert.equal(dailyDayOf(summary({ seed: 'daily-2026-02-30' }), after), '2026-11-04');
  assert.equal(dailyDayOf(null, after), '2026-11-04');
  const r = recordDaily(p, summary({ daily: true, seed }), after);
  assert.equal(r.day, '2026-11-03');
  assert.notEqual(r.reward, null);
  assert.equal(recordDaily(p, summary({ daily: true, seed: dailyInfo(after).seed }), after + 1000).reward !== null, true, 'the new day still pays');
  const q = defaultProfile(NOW);
  for (let d = 0; d < 20; d++) {
    const t = NOW + d * DAY_MS;
    recordDaily(q, summary({ daily: true, seed: dailyInfo(t).seed, kills: d }), t);
  }
  const days = Object.keys(q.daily.boards).sort();
  assert.equal(days.length, CONFIG.daily.historyDays);
  assert.equal(days[days.length - 1], dailyInfo(NOW + 19 * DAY_MS).day, 'the most recent days are kept');
  assert.deepEqual(Object.keys(q.daily.best).sort(), days);
  assert.equal(q.daily.days, 20, 'the day counter is not capped by the history');
});

// ---------------------------------------------------------------------------------------------
// meta/login.js

test('login: 7-day cycle, cumulative, one claim per local day', () => {
  const p = defaultProfile(NOW);
  const cycle = CONFIG.login.rewards.length;
  const st = loginStatus(p, NOW);
  assert.deepEqual([st.claimable, st.dayInCycle, st.claims, st.nextInMs, st.nextInText], [true, 1, 0, 0, '']);
  assert.equal(st.rewards.length, cycle);
  assert.deepEqual(Object.keys(st.rewards[0]), ['day', 'credits', 'passXp', 'claimed', 'today', 'text']);
  assert.ok(st.rewards[0].today && !st.rewards.some((r) => r.claimed));
  const c = claimLogin(p, NOW);
  assert.equal(c.ok, true);
  assert.deepEqual(c.reward, loginReward(0));
  assert.equal(p.credits, loginReward(0).credits);
  assert.deepEqual(p.login, { lastDay: dayKey(NOW), claims: 1 });
  assert.equal(p.stats.loginClaims, 1);
  // same day: nothing more
  assert.equal(claimLogin(p, NOW + 5 * H).ok, false);
  const later = loginStatus(p, NOW + 5 * H);
  assert.deepEqual([later.claimable, later.dayInCycle, later.rewards[0].claimed, later.rewards[0].today], [false, 1, true, true]);
  assert.equal(later.nextInMs, msUntilNextDay(NOW + 5 * H));
  assert.equal(later.nextInText, formatCountdown(later.nextInMs));
  // a missed day resets nothing: two days later it is field 2
  const d3 = NOW + 2 * DAY_MS;
  assert.equal(claimLogin(p, d3).dayInCycle, 2);
  // through the cycle and around: the 8th claim is field 1 again, with the pass XP of the fields
  let xp = 0;
  for (let i = 2; i < cycle; i++) xp += claimLogin(p, d3 + (i - 1) * DAY_MS).reward.passXp;
  assert.equal(p.login.claims, cycle);
  assert.ok(loginStatus(p, d3 + (cycle - 2) * DAY_MS).rewards.every((r) => r.claimed), 'all fields of the cycle taken');
  const wrap = claimLogin(p, d3 + (cycle - 1) * DAY_MS);
  assert.equal(wrap.dayInCycle, 1);
  assert.ok(loginStatus(p, d3 + (cycle - 1) * DAY_MS).rewards.filter((r) => r.claimed).length === 1, 'a new cycle');
  assert.equal(p.stats.loginClaims, cycle + 1);
  assert.ok(xp > 0 && p.pass.xp >= xp);
  // the 7th claim unlocked the login achievement
  const ach = CONFIG.achievements.find((a) => a.stat === 'loginClaims');
  if (ach && ach.n <= cycle + 1) assert.ok(p.achievements[ach.id] >= 1);
  assertGermanNumbers(loginStatus(p, NOW));
  assert.deepEqual(claimLogin(null, NOW).ok, false);
});

test('login: a clock turned back or a flight across zones never pays a day twice', () => {
  const p = defaultProfile(NOW);
  // claim in Berlin at 00:30 on Nov 4
  const t = Date.UTC(2026, 10, 3, 23, 30);
  assert.equal(claimLogin(p, t).ok, true);
  assert.equal(p.login.lastDay, '2026-11-04');
  withTZ('America/New_York', () => {
    assert.equal(loginStatus(p, t + H).claimable, false, 'New York is still on Nov 3');
    assert.equal(loginStatus(p, Date.UTC(2026, 10, 5, 4, 30)).claimable, false, 'Nov 4, 23:30 in New York: claimed already');
    assert.equal(loginStatus(p, Date.UTC(2026, 10, 5, 5, 1)).claimable, true, 'Nov 5 in New York');
  });
  // clock turned back by three days: not claimable, and the wait is honest
  const back = loginStatus(p, t - 3 * DAY_MS);
  assert.equal(back.claimable, false);
  assert.ok(back.nextInMs > 3 * DAY_MS);
  assert.equal(claimLogin(p, t - 3 * DAY_MS).ok, false);
  assert.equal(p.login.claims, 1);
  // flying east crosses into the next day earlier – that day is new, so it pays (once)
  const q = defaultProfile(NOW);
  const ny = Date.UTC(2026, 10, 6, 1, 0); // Nov 5, 20:00 in New York
  withTZ('America/New_York', () => assert.equal(claimLogin(q, ny).ok, true));
  withTZ('Asia/Tokyo', () => {
    assert.equal(claimLogin(q, ny + 2 * H).ok, true, 'Nov 6 in Tokyo');
    assert.equal(claimLogin(q, ny + 3 * H).ok, false);
  });
});

// ---------------------------------------------------------------------------------------------
// meta/missions.js

test('missions: deterministic draw per local day, no duplicates, valid tiers, heat gate', () => {
  const p = defaultProfile(NOW);
  const pool = Object.fromEntries(CONFIG.missions.pool.map((d) => [d.id, d]));
  const seen = new Set();
  const lists = new Set();
  for (let d = 0; d < 60; d++) {
    const day = keyOfIndex(dayIndex('2026-11-03') + d);
    const a = draftMissions(p, day);
    assert.deepEqual(draftMissions(p, day), a, 'deterministic');
    assert.equal(a.length, CONFIG.missions.perDay);
    assert.equal(new Set(a.map((m) => m.id)).size, a.length, 'no id twice a day');
    for (const m of a) {
      assert.ok(Number.isInteger(m.tier) && m.tier >= 0 && m.tier < pool[m.id].n.length);
      assert.deepEqual([m.progress, m.done], [0, false]);
      seen.add(m.id);
    }
    lists.add(a.map((m) => m.id + m.tier).join());
  }
  assert.ok(lists.size > 40, 'days vary');
  // 2.0 Phase 6: zone (that zone unlocked) and minKills (that many kills in the collection) gate too;
  // 2.0: minAbilities (that many special attacks unlocked)
  const gated = (d) => d.minHeat > 0 || d.stat === 'bossKills' || d.zone !== undefined || d.minKills > 0 || d.minAbilities > 0;
  for (const id in pool) if (!gated(pool[id])) assert.ok(seen.has(id), id + ' is drawn some day');
  assert.ok(!seen.has('heat'), 'heat missions only for players who know heat');
  assert.ok(!seen.has('boss'), 'the zone-boss mission only after the first zone boss');
  for (const id of ['ionExtract', 'tempest', 'funke', 'phalanx']) assert.ok(!seen.has(id), id + ' waits for its content');
  // 2.0: a special attack unlocks with its zone boss – a new player has no button, so no such mission
  assert.ok(!seen.has('abilities'), 'the special-attack mission waits for the first special attack');
  const hot = defaultProfile(NOW);
  hot.heat = 1;
  hot.bestHeat = 2;
  const cold = defaultProfile(NOW);
  cold.bestHeat = 2; // died back to heat 0: "extract at heat 2" would be three extractions away
  let found = false;
  for (let d = 0; d < 60; d++) {
    const day = keyOfIndex(dayIndex('2026-11-03') + d);
    if (draftMissions(hot, day).some((m) => m.id === 'heat')) found = true;
    assert.ok(!draftMissions(cold, day).some((m) => m.id === 'heat'), 'heat 0 / best 2: ' + day);
  }
  assert.ok(found);
  assert.deepEqual(draftMissions(p, 'nope'), []);
  const list = ensureMissions(p, NOW);
  assert.equal(p.missions.day, dayKey(NOW));
  assert.deepEqual(list, draftMissions(p, dayKey(NOW)));
  assert.equal(ensureMissions(p, NOW + H), list, 'stable during the day');
});

test('missions: progress sum / max, credited exactly once', () => {
  const p = defaultProfile(NOW);
  const pool = Object.fromEntries(CONFIG.missions.pool.map((d) => [d.id, d]));
  const K = pool.kills.n[0];
  const L = pool.level.n[0];
  const T = pool.survive.n[0];
  p.missions = { day: dayKey(NOW), list: [{ id: 'kills', tier: 0, progress: 0, done: false }, { id: 'level', tier: 0, progress: 0, done: false }, { id: 'survive', tier: 0, progress: 0, done: false }], swaps: 0 };
  const run = (kills, level, time) => summary({ kills, level, time });
  assert.deepEqual(applyRunToMissions(p, run(K - 100, L - 5, T - 80), NOW), []);
  assert.deepEqual(p.missions.list.map((m) => m.progress), [K - 100, L - 5, T - 80]);
  const done = applyRunToMissions(p, run(150, L - 7, T + 20), NOW + H);
  assert.deepEqual(done.map((m) => m.id), ['kills', 'survive']);
  assert.deepEqual(done[0], { id: 'kills', text: pool.kills.text.replace('{n}', fmtInt(K)), reward: pool.kills.reward[0], passXp: CONFIG.missions.passXp });
  assert.deepEqual(p.missions.list.map((m) => [m.progress, m.done]), [[K, true], [L - 5, false], [T, true]], 'max keeps the best run, sum adds up');
  assert.equal(p.credits, pool.kills.reward[0] + pool.survive.reward[0]);
  assert.equal(p.stats.missionsDone, 2);
  const more = applyRunToMissions(p, run(5000, L, 999), NOW + 2 * H);
  assert.deepEqual(more.map((m) => m.id), ['level']);
  assert.deepEqual(applyRunToMissions(p, run(5000, 99, 999), NOW + 3 * H), [], 'nothing pays twice');
  assert.equal(p.credits, pool.kills.reward[0] + pool.survive.reward[0] + pool.level.reward[0]);
  assert.equal(p.pass.xp, 3 * CONFIG.missions.passXp);
  assert.deepEqual(applyRunToMissions(p, null, NOW), []);
  // every stat of the contract
  const s = summary({ outcome: 'extracted', heat: 3, daily: true, kills: 7, level: 9, time: 61.5, miniBossKills: 2, bossKilled: true, creditsKept: 80, bestCombo: 33, evolutions: ['a', 'b'], chestsOpened: 4 });
  const stats = ['kills', 'extractions', 'level', 'time', 'miniBossKills', 'bossKills', 'creditsKept', 'bestCombo', 'evolutions', 'runs', 'chestsOpened', 'dailyRuns', 'extractHeat'];
  assert.deepEqual(stats.map((k) => missionStat(s, k)), [7, 1, 9, 61.5, 2, 1, 80, 33, 2, 1, 4, 1, 3]);
  assert.equal(missionStat({ ...s, outcome: 'dead' }, 'extractHeat'), 0);
  assert.equal(missionStat(null, 'kills'), 0);
  assert.equal(missionStat(s, 'nope'), 0);
});

test('missions: one free swap per day for unfinished missions', () => {
  const p = defaultProfile(NOW);
  ensureMissions(p, NOW);
  assert.equal(swapsLeft(p, NOW), CONFIG.missions.freeSwaps);
  p.missions.list[0].done = true;
  assert.equal(swapMission(p, 0, NOW), false, 'a finished mission stays');
  const twin = clone(p);
  const ids = p.missions.list.map((m) => m.id);
  const tierBefore = p.missions.list[1].tier;
  assert.equal(swapMission(p, 1, NOW), true);
  const fresh = p.missions.list[1];
  assert.ok(!ids.includes(fresh.id), 'a different mission');
  assert.ok(fresh.tier <= tierBefore, 'never a harder tier');
  assert.deepEqual([fresh.progress, fresh.done], [0, false]);
  assert.equal(swapsLeft(p, NOW), CONFIG.missions.freeSwaps - 1);
  if (CONFIG.missions.freeSwaps === 1) assert.equal(swapMission(p, 2, NOW), false, 'one swap a day');
  swapMission(twin, 1, NOW);
  assert.deepEqual(twin.missions.list, p.missions.list, 'deterministic');
  for (const bad of [-1, 5, 1.5, '1', null]) assert.equal(swapMission(p, bad, NOW), false);
  assert.equal(swapsLeft(p, NOW + DAY_MS), CONFIG.missions.freeSwaps, 'a new day, a new swap');
  ensureMissions(p, NOW + DAY_MS);
  assert.equal(p.missions.swaps, 0);
});

test('missions: the zone-boss mission waits for the first zone boss; swaps follow the draw rules', () => {
  const heatDef = CONFIG.missions.pool.find((d) => d.id === 'heat');
  /** Every mission a swap brings in, each slot of each day swapped on its own copy. */
  const swapIns = (setup, days) => {
    const out = [];
    for (let d = 0; d < days; d++) {
      const t = NOW + d * DAY_MS;
      const base = defaultProfile(NOW);
      setup(base);
      ensureMissions(base, t);
      for (let i = 0; i < base.missions.list.length; i++) {
        const q = clone(base);
        const before = q.missions.list[i];
        assert.equal(swapMission(q, i, t), true);
        const m = q.missions.list[i];
        assert.ok(m.tier <= before.tier, `${m.id} tier ${m.tier} replaced ${before.id} tier ${before.tier}`);
        out.push(m);
      }
    }
    return out;
  };
  const draws = (p, days) => {
    const out = [];
    for (let d = 0; d < days; d++) out.push(...draftMissions(p, keyOfIndex(dayIndex('2026-11-03') + d)));
    return out;
  };
  // a fresh player: never "Besiege einen Zonen-Boss" – neither drawn nor swapped in
  assert.ok(!draws(defaultProfile(NOW), 120).some((m) => m.id === 'boss'));
  assert.ok(!swapIns(() => {}, 120).some((m) => m.id === 'boss'), 'no zone boss by swap');
  // after the first zone boss it comes like any other mission
  const vet = defaultProfile(NOW);
  vet.stats.bossKills = 1;
  const bossDays = draws(vet, 120).filter((m) => m.id === 'boss').length;
  assert.ok(bossDays > 10, 'drawn on ' + bossDays + ' of 120 days');
  assert.ok(swapIns((p) => (p.stats.bossKills = 1), 120).some((m) => m.id === 'boss'));
  // the heat mission by swap counts from the current heat too
  const heatTargets = (heat, bestHeat, zonesUnlocked = 1) => {
    const ins = swapIns((p) => Object.assign(p, { heat, bestHeat, zonesUnlocked }), 200).filter((m) => m.id === 'heat');
    return [...new Set(ins.map((m) => heatDef.n[m.tier]))].sort((a, b) => a - b);
  };
  assert.deepEqual(heatTargets(0, 3), [], 'heat 0: no heat mission by swap');
  assert.deepEqual(heatTargets(1, 5), [heatDef.n[0]], 'heat 1: one extraction away at most');
  // 2.1: zone 1 carries heat 3, so „Heat 4" only comes once zone 2 is open (tests/heat-cap.test.mjs)
  assert.deepEqual(heatTargets(3, 3), [heatDef.n[0]], 'heat 3, zone 1 only: the first tier');
  assert.deepEqual(heatTargets(3, 3, 2), heatDef.n.slice().sort((a, b) => a - b), 'heat 3, zone 2 open: every tier');
});

test('missions: a clock turned back never re-rolls a finished day', () => {
  const p = quiet(defaultProfile(NOW));
  const list = clone(p.missions.list);
  const credits = p.credits;
  const big = summary({ runId: 'big', kills: 99999, level: 99, time: 9999, outcome: 'extracted', heat: 9, daily: true, miniBossKills: 9, bossKilled: true, creditsKept: 9999, bestCombo: 999, evolutions: ['a', 'b', 'c'], chestsOpened: 9, abilitiesUsed: { nova: 99, dash: 99, storm: 99 } });
  for (const t of [NOW - DAY_MS, NOW - 30 * DAY_MS, NOW]) {
    assert.deepEqual(ensureMissions(p, t), list, 'the finished list stays');
    assert.deepEqual(applyRunToMissions(p, big, t), []);
    assert.ok(missionView(p, t).every((m) => m.done));
  }
  assert.equal(p.credits, credits);
  // forward one day, then back: the new day's missions are done once, the real next day draws nothing new
  const next = ensureMissions(p, NOW + DAY_MS);
  assert.equal(p.missions.day, dayKey(NOW + DAY_MS));
  assert.ok(next.every((m) => !m.done));
  let paid = 0;
  for (let i = 0; i < 6; i++) paid += applyRunToMissions(p, big, NOW).length; // 'Spiele 5 Runs' needs runs
  assert.equal(paid, next.length, 'all of them, once');
  assert.deepEqual(applyRunToMissions(p, big, NOW + DAY_MS), []);
  assert.equal(p.missions.day, dayKey(NOW + DAY_MS));
  // a timezone change back to the previous date keeps the list too
  withTZ('Pacific/Honolulu', () => assert.equal(ensureMissions(p, NOW + DAY_MS), p.missions.list));
});

test('missions: the view is read-only, German, and shows a new day before ensureMissions', () => {
  const p = defaultProfile(NOW);
  ensureMissions(p, NOW);
  const snap = clone(p);
  const today = missionView(p, NOW);
  assert.deepEqual(Object.keys(today[0]), ['id', 'text', 'icon', 'progress', 'target', 'done', 'reward', 'passXp', 'pct', 'progressText', 'rewardText']);
  const tomorrow = missionView(p, NOW + DAY_MS);
  assert.deepEqual(tomorrow.map((m) => m.id), draftMissions(p, dayKey(NOW + DAY_MS)).map((m) => m.id));
  assert.deepEqual(p, snap, 'views never write');
  // texts: thousands, plural forms, times
  const q = defaultProfile(NOW);
  q.missions = { day: dayKey(NOW), list: [{ id: 'kills', tier: 2, progress: 999.5, done: false }, { id: 'miniBoss', tier: 0, progress: 0, done: false }, { id: 'survive', tier: 1, progress: 125, done: false }], swaps: 0 };
  const pool = Object.fromEntries(CONFIG.missions.pool.map((d) => [d.id, d]));
  const v = missionView(q, NOW);
  assert.equal(v[0].text, pool.kills.text.replace('{n}', fmtInt(pool.kills.n[2])));
  assert.equal(v[0].progressText, fmtInt(999) + ' / ' + fmtInt(pool.kills.n[2]));
  assert.ok(v[0].pct < 100);
  const mb = pool.miniBoss.n[0];
  assert.equal(v[1].text, (mb === 1 ? pool.miniBoss.text : pool.miniBoss.textPlural).replace('{n}', String(mb)));
  assert.equal(v[2].text, pool.survive.text.replace('{n}', fmtTime(pool.survive.n[1])));
  assert.equal(v[2].progressText, '2:05 / ' + fmtTime(pool.survive.n[1]));
  assert.equal(v[1].rewardText, fmtInt(pool.miniBoss.reward[0]) + ' Credits + ' + CONFIG.missions.passXp + ' Pass-XP');
  assertClean(v);
  assertGermanNumbers(v);
  assert.deepEqual(missionView(null, NOW).length, CONFIG.missions.perDay, 'a missing profile shows a fresh draw');
});

// ---------------------------------------------------------------------------------------------
// meta/mining.js

test('mining: rate per level, storage cap, clock rules, no lost fractions', () => {
  const R = CONFIG.mining.rate;
  const cap = CONFIG.mining.capHours;
  const p = defaultProfile(NOW);
  const s0 = miningStatus(p, NOW);
  assert.deepEqual(s0, { amount: 0, rate: R[0], capacity: Math.floor(R[0] * cap), fullInMs: cap * H, level: 0, pct: 0, full: false, paused: false, elapsedMs: 0, capMs: cap * H });
  assert.equal(miningStatus(p, NOW + 2.5 * H).amount, Math.floor(R[0] * 2.5));
  const full = miningStatus(p, NOW + 100 * H);
  assert.deepEqual([full.amount, full.full, full.pct, full.fullInMs], [Math.floor(R[0] * cap), true, 100, 0], 'a jump forward is capped by the storage');
  const behind = miningStatus(p, NOW - 5 * H);
  assert.deepEqual([behind.amount, behind.paused], [0, true], 'clock behind the last collection');
  // collecting moves on by the time the credits took
  const a = Math.floor(R[0] * 2.5);
  assert.equal(claimMining(p, NOW + 2.5 * H), a);
  assert.equal(p.credits, a);
  assert.equal(p.mining.lastAt, NOW + Math.ceil((a * H) / R[0]));
  const at = p.mining.lastAt;
  // impatient taps keep the started credit
  const oneCredit = Math.ceil(H / R[0]);
  assert.equal(claimMining(p, at + oneCredit / 2), 0);
  assert.equal(p.mining.lastAt, at);
  assert.equal(claimMining(p, at + oneCredit), 1);
  // the clock turned back: nothing, and lastAt never moves backwards
  const last = p.mining.lastAt;
  assert.equal(claimMining(p, NOW - DAY_MS), 0);
  assert.equal(p.mining.lastAt, last);
  // a full storage: the overflow is gone, the bot restarts now
  assert.equal(claimMining(p, NOW + 50 * H), Math.floor(R[0] * cap));
  assert.equal(p.mining.lastAt, NOW + 50 * H);
  // the rig upgrade raises the rate (also for what is already stored)
  p.upgrades.mining = 2;
  const lv = miningStatus(p, NOW + 51 * H);
  assert.deepEqual([lv.level, lv.rate, lv.amount], [2, R[2], Math.floor(R[2])]);
  assert.equal(upgradeEffectText('mining', 2), fmtInt(R[2]) + ' Credits/h');
  assert.equal(upgradeEffectText('mining', 0), fmtInt(R[0]) + ' Credits/h', 'the bot runs before the first level');
  // never started: nothing stored, the first collection starts it
  const q = defaultProfile(0);
  assert.equal(miningStatus(q, NOW).amount, 0);
  assert.equal(claimMining(q, NOW), 0);
  assert.equal(q.mining.lastAt, NOW);
  assert.equal(miningRate(-1), R[0]);
  assert.equal(miningRate(99), R[R.length - 1]);
  // the balance cap holds (grantReward)
  const rich = defaultProfile(NOW);
  rich.credits = MAX_CREDITS - 3;
  assert.equal(claimMining(rich, NOW + 3 * H), 3);
  assert.equal(rich.credits, MAX_CREDITS);
  assert.equal(claimMining(null, NOW), 0);
  assertClean(miningStatus({ mining: { lastAt: 'x' }, upgrades: { mining: 'y' } }, NOW));
});

// ---------------------------------------------------------------------------------------------
// meta/nearmiss.js

/** Purchases sorted by price, as the near-miss rule sees them (fresh profile). */
function cheapestPurchases() {
  const out = [];
  for (const id in CONFIG.shop.upgrades) out.push({ name: CONFIG.shop.upgrades[id].name, cost: CONFIG.shop.upgrades[id].cost[0] });
  for (const id in CONFIG.characters) if (CONFIG.characters[id].cost > 0) out.push({ name: CONFIG.characters[id].name, cost: CONFIG.characters[id].cost });
  for (const id in CONFIG.weapons) if (CONFIG.weapons[id].unlock > 0) out.push({ name: CONFIG.weapons[id].name, cost: CONFIG.weapons[id].unlock });
  return out.sort((a, b) => a.cost - b.cost);
}

test('nearmiss: boss, portal, record and purchase notes with their thresholds', () => {
  const p = defaultProfile(NOW);
  const ctx = (over) => ({ portalOpen: false, nextPortalIn: 40, boss: null, ...over });
  const boss = (hpFrac, kind = 2) => ({ name: 'OVERSEER', title: 'x', kind, hpFrac });
  const notes = (s, r = {}) => nearMissNotes(p, summary(s), { records: [], balance: 0, credits: 0, ...r });
  assert.deepEqual(notes({ deathContext: ctx({ boss: boss(0.081) }) }), [{ text: 'OVERSEER hatte nur noch 9 % HP', kind: 'near', icon: 'boss' }]);
  assert.equal(notes({ deathContext: ctx({ boss: boss(0.25, 1) }) })[0].icon, 'hunter');
  assert.deepEqual(notes({ deathContext: ctx({ boss: boss(0.26) }) }), []);
  assert.deepEqual(notes({ deathContext: ctx({ boss: boss(0) }) }), [], 'a dead boss is no near miss');
  assert.deepEqual(notes({ deathContext: ctx({ nextPortalIn: 5.2 }) }), [{ text: 'Das nächste Portal war nur 6 s entfernt', kind: 'near', icon: 'portal' }]);
  assert.equal(notes({ deathContext: ctx({ nextPortalIn: 15 }) }).length, 1);
  assert.deepEqual(notes({ deathContext: ctx({ nextPortalIn: 15.1 }) }), []);
  assert.deepEqual(notes({ deathContext: ctx({ nextPortalIn: null }) }), []);
  assert.equal(notes({ deathContext: ctx({ portalOpen: true }) })[0].text, 'Das Portal war offen – du hättest alles behalten');
  assert.deepEqual(notes({ outcome: 'extracted', deathContext: ctx({ portalOpen: true, boss: boss(0.1) }) }), [], 'no death, no near death');
  // records within 85 %, not beaten – the closest one
  p.best = { time: 300, kills: 1000, level: 30, combo: 200, credits: 0 };
  assert.deepEqual(notes({ time: 270, kills: 100, level: 10, bestCombo: 10 }), [{ text: 'Nur 30 s bis zu deinem Zeitrekord', kind: 'near', icon: 'trophy' }]);
  assert.deepEqual(notes({ time: 250, kills: 100, level: 10, bestCombo: 10 }), [], '83 % is not close');
  assert.deepEqual(notes({ time: 300.5, kills: 100, level: 10, bestCombo: 10 }), [], 'a tie in whole seconds is no near miss');
  assert.equal(notes({ time: 270, kills: 960, level: 10, bestCombo: 10 })[0].text, 'Nur 40 Gegner bis zu deinem Kill-Rekord', '96 % beats 90 %');
  assert.equal(notes({ time: 10, kills: 10, level: 29, bestCombo: 10 })[0].text, 'Nur 1 Level bis zu deinem Level-Rekord');
  assert.equal(notes({ time: 10, kills: 10, level: 1, bestCombo: 190 })[0].text, 'Combo ×190 – nur 10 unter deinem Rekord');
  assert.deepEqual(notes({ time: 270, kills: 10, level: 1, bestCombo: 1 }, { records: [{ key: 'time', value: 270, prev: 260 }] }), [], 'a beaten record is no near miss');
  p.best.time = 900;
  assert.equal(notes({ time: 800, kills: 1, level: 1, bestCombo: 1 })[0].text, 'Nur 1:40 min bis zu deinem Zeitrekord');
  p.best = { time: 0, kills: 0, level: 0, combo: 0, credits: 0 };
  // purchases: ≥ 75 % of the cheapest thing out of reach
  const [c1, c2] = cheapestPurchases();
  const nearBal = Math.ceil(c1.cost * 0.75);
  assert.deepEqual(notes({}, { balance: nearBal, balanceBefore: nearBal }), [{ text: 'Noch ' + fmtInt(c1.cost - nearBal) + ' Credits bis ' + c1.name, kind: 'near', icon: CONFIG.shop.upgrades[Object.keys(CONFIG.shop.upgrades).find((id) => CONFIG.shop.upgrades[id].name === c1.name)].icon }]);
  assert.deepEqual(notes({}, { balance: nearBal - 1, balanceBefore: nearBal - 1 }), []);
  // a run that made something affordable says so (info), next to the next goal
  const r = notes({}, { balance: c1.cost, balanceBefore: c1.cost - 1, credits: 1 });
  assert.deepEqual(r[r.length - 1], { text: 'Jetzt bezahlbar: ' + c1.name, kind: 'info', icon: 'shop' });
  if (c1.cost >= 0.75 * c2.cost) assert.ok(r[0].text.startsWith('Noch '), 'a 1-credit run and no history: a run counts as 100');
  // … and about two runs away at most (the largest of this run's credits, the average run and 100):
  // Verstärkter Rumpf V at 75 % still misses 3.425 – near for a 1.713-credit run or average, not below
  const mid = defaultProfile(NOW);
  for (const k in CONFIG.shop.upgrades) mid.upgrades[k] = CONFIG.shop.upgrades[k].maxLevel;
  mid.upgrades.hp -= 1;
  mid.characters = Object.keys(CONFIG.characters);
  mid.weapons = Object.keys(CONFIG.weapons).filter((w) => CONFIG.weapons[w].unlock > 0);
  const hp = CONFIG.shop.upgrades.hp;
  const top = hp.cost[hp.maxLevel - 1];
  const bal = Math.ceil(top * 0.75);
  const half = Math.ceil((top - bal) / 2);
  const midNotes = (credits, avg) => {
    Object.assign(mid.stats, { runs: 10, creditsEarned: 10 * avg });
    return nearMissNotes(mid, summary({}), { records: [], balance: bal, balanceBefore: bal - credits, credits });
  };
  assert.deepEqual(midNotes(half, 0), [{ text: 'Noch ' + fmtInt(top - bal) + ' Credits bis ' + hp.name + ' V', kind: 'near', icon: hp.icon }], 'two runs like this one');
  assert.equal(midNotes(0, half).length, 1, 'a run without credits: two average runs');
  assert.deepEqual(midNotes(half - 1, half - 1), [], 'more than two runs away');
  // the second level of an upgrade carries its numeral
  const id = Object.keys(CONFIG.shop.upgrades).find((k) => CONFIG.shop.upgrades[k].maxLevel >= 2);
  const lv = defaultProfile(NOW);
  for (const k in CONFIG.shop.upgrades) lv.upgrades[k] = CONFIG.shop.upgrades[k].maxLevel;
  lv.upgrades[id] = 1;
  lv.characters = Object.keys(CONFIG.characters);
  lv.weapons = ['railgun', 'mines'];
  const c = CONFIG.shop.upgrades[id].cost[1];
  assert.equal(nearMissNotes(lv, summary({}), { records: [], balance: c - 1, balanceBefore: c - 1, credits: 0 })[0].text, 'Noch 1 Credit bis ' + CONFIG.shop.upgrades[id].name + ' II');
  assert.deepEqual(nearMissNotes(null, summary({}), {}), []);
  assert.deepEqual(nearMissNotes(p, null, {}), []);
});

test('nearmiss: daily notes, order and the limit of three', () => {
  const p = defaultProfile(NOW);
  const daily = (d) => nearMissNotes(p, summary({ daily: true }), { records: [], balance: 0, credits: 0, daily: d });
  assert.deepEqual(daily({ score: 1500, best: 1500, prevBest: 1000, isBest: true }), [{ text: 'Neuer Tagesrekord: 1.500 Punkte', kind: 'record', icon: 'trophy' }]);
  assert.deepEqual(daily({ score: 1500, best: 1500, prevBest: 0, isBest: true }), [], 'the first attempt of a day is no record');
  assert.deepEqual(daily({ score: 900, best: 1000, prevBest: 1000, isBest: false }), [{ text: 'Nur 100 Punkte bis zu deinem Tagesrekord', kind: 'near', icon: 'trophy' }]);
  assert.deepEqual(daily({ score: 800, best: 1000, prevBest: 1000, isBest: false }), []);
  // everything at once: most important first, at most three
  p.best = { time: 300, kills: 1000, level: 30, combo: 200, credits: 0 };
  const all = nearMissNotes(p, summary({ time: 290, deathContext: { portalOpen: true, nextPortalIn: 3, boss: { name: 'JÄGER', title: 'x', kind: 1, hpFrac: 0.05 } } }), { records: [], balance: 75, balanceBefore: 75, credits: 0 });
  assert.equal(all.length, 3);
  assert.deepEqual(all.map((n) => n.icon), ['hunter', 'portal', 'trophy']);
});

// ---------------------------------------------------------------------------------------------
// meta/rewards.js

test('rewards: grantReward is the one path – credits capped, pass XP, skins with duplicate credits', () => {
  const p = defaultProfile(NOW);
  const per = CONFIG.pass.xpPerTier;
  assert.deepEqual(grantReward(p, { credits: 150, passXp: per + 50 }, NOW), { credits: 150, passXp: per + 50, skin: null, duplicate: false, tierUps: 1 });
  assert.equal(p.credits, 150);
  assert.equal(p.pass.xp, per + 50);
  assert.equal(p.pass.season, seasonInfo(NOW).season);
  assert.deepEqual(grantReward(p, { skin: 'synth' }, NOW), { credits: 0, passXp: 0, skin: 'synth', duplicate: false, tierUps: 0 });
  assert.ok(p.cosmetics.owned.includes('synth'));
  assert.equal(p.cosmetics.selected, 'default', 'a granted skin is not forced on the player');
  const dup = grantReward(p, { skin: 'synth' }, NOW);
  assert.deepEqual(dup, { credits: CONFIG.cosmetics.duplicateCredits, passXp: 0, skin: 'synth', duplicate: true, tierUps: 0 });
  assert.equal(p.credits, 150 + CONFIG.cosmetics.duplicateCredits, 'paid once (by grantSkin), counted here');
  assert.equal(grantReward(p, { skin: 'nope' }, NOW).skin, null);
  const before = clone(p);
  for (const bad of [{ credits: -50 }, { passXp: NaN }, { credits: '100' }, { skin: 7 }, null, 5]) grantReward(p, bad, NOW);
  assert.deepEqual(p, before, 'nothing for broken rewards, never a deduction');
  p.credits = MAX_CREDITS - 10;
  assert.equal(grantReward(p, { credits: 100 }, NOW).credits, 10);
  assert.equal(p.credits, MAX_CREDITS);
  assert.deepEqual(grantReward(null, { credits: 5 }, NOW), { credits: 0, passXp: 0, skin: null, duplicate: false, tierUps: 0 });
});

test('rewards: purchases – no ads, starter pack once, premium pass per season, one-time offer', () => {
  const p = defaultProfile(NOW);
  refreshMeta(p, NOW);
  assert.equal(isNoAds(p), false);
  assert.deepEqual(applyPurchase(p, 'noads', NOW), { ok: true, id: 'noads', changed: true, reward: null });
  assert.equal(isNoAds(p), true);
  assert.equal(applyPurchase(p, 'noads', NOW).changed, false);
  const grants = CONFIG.products.starter.grants;
  const s = applyPurchase(p, 'starter', NOW);
  assert.equal(s.changed, true);
  assert.equal(s.reward.credits, grants.credits);
  assert.equal(s.reward.skin, grants.skin);
  assert.equal(p.credits, grants.credits);
  assert.equal(p.cosmetics.selected, grants.skin, 'the bought look is worn right away');
  assert.deepEqual([p.purchases.starter, p.ads.offerShown.starter], [true, true]);
  // a restore on the same profile grants nothing twice
  assert.deepEqual(applyPurchase(p, 'starter', NOW), { ok: true, id: 'starter', changed: false, reward: null });
  assert.equal(p.credits, grants.credits);
  // premium pass for the current season
  const season = seasonInfo(NOW).season;
  assert.equal(passView(p, NOW).premium, false);
  assert.equal(applyPurchase(p, 'pass', NOW).changed, true);
  assert.deepEqual(p.purchases.passSeasons, [season]);
  assert.equal(p.pass.premium, true);
  assert.equal(passView(p, NOW).premium, true);
  assert.equal(applyPurchase(p, 'pass', NOW, { season }).changed, false);
  assert.equal(passView(p, NOW + CONFIG.pass.seasonDays * DAY_MS).premium, false, 'the next season needs its own pass');
  assert.equal(applyPurchase(p, 'gems', NOW).ok, false);
  assert.equal(applyPurchase(null, 'noads', NOW).ok, false);
  assert.deepEqual(normalizeProfile(clone(p), { now: 1 }), p);
  // the starter offer: once, after the n-th run, never when owned
  const q = defaultProfile(NOW);
  assert.equal(offerDue(q), null);
  q.stats.runs = CONFIG.products.starter.offerAfterRuns;
  assert.equal(offerDue(q), 'starter');
  assert.equal(markOfferShown(q), true);
  assert.equal(markOfferShown(q), false);
  assert.equal(offerDue(q), null);
  const owner = defaultProfile(NOW);
  owner.stats.runs = 99;
  owner.purchases.starter = true;
  assert.equal(offerDue(owner), null);
});

// ---------------------------------------------------------------------------------------------
// meta/views.js

test('views: German number formatting', () => {
  assert.equal(fmtInt(0), '0');
  assert.equal(fmtInt(999), '999');
  assert.equal(fmtInt(1000), '1.000');
  assert.equal(fmtInt(1234567.9), '1.234.567');
  assert.equal(fmtInt(-1500), '-1.500');
  assert.equal(fmtInt(NaN), '0');
  assert.equal(fmtNum(0.4), '0,4');
  assert.equal(fmtNum(0.6000000000000001), '0,6');
  assert.equal(fmtNum(1.75, 2), '1,75');
  assert.equal(fmtNum(2.5, 0), '3');
  assert.equal(fmtNum(12345.5), '12.345,5');
  assert.equal(fmtSigned(-8), '-8');
  assert.equal(fmtSigned(0.4), '+0,4');
  assert.equal(fmtSigned(0), '+0');
  assert.equal(fmtPct(0.16), '16 %');
  assert.equal(fmtPct(0.355), '35,5 %');
  assert.equal(fmtMul(1.75), '×1,75');
  assert.equal(fmtMul(2), '×2');
  assert.equal(fmtTime(252.9), '4:12');
  assert.equal(fmtTime(5), '0:05');
  assert.equal(fmtTime(-3), '0:00');
  withHeatRates(() => {
    assert.equal(heatLabel(3), 'Credits ×1,75 · Gegner +45 %');
    assert.equal(heatLabel(0), 'Credits ×1 · Gegner +0 %');
  });
});

test('views: heat detail and heat steps show the enemy side too', () => {
  withHeatRates(() => {
    assert.equal(heatDetail(7), 'Gegner: +105 % Anzahl, +84 % HP, +21 % Tempo, +35 % Schaden · Credits ×2,75');
    assert.deepEqual(heatStep(7, 8), {
      from: 7, to: 8, enemiesPct: 15, hpPct: 12, speedPct: 3, dmgPct: 5, creditsPct: 25,
      riskText: 'Gegner: +15 % Anzahl, +12 % HP, +3 % Tempo, +5 % Schaden',
      rewardText: 'Credits +25 %',
      text: 'Gegner: +15 % Anzahl, +12 % HP, +3 % Tempo, +5 % Schaden · Credits +25 %',
    });
    assert.equal(heatStep(1, 0).text, 'Gegner: -15 % Anzahl, -12 % HP, -3 % Tempo, -5 % Schaden · Credits -25 %');
  });
  assert.equal(heatDetail(-1), heatDetail(0));
  assert.equal(heatStep(HEAT_MAX, HEAT_MAX + 3), null, 'clamped: nothing changes');
  assert.equal(heatStep('x', 0), null);
  for (let h = 0; h < HEAT_MAX; h++) {
    const st = heatStep(h, h + 1);
    const a = heatInfo(h);
    const b = heatInfo(h + 1);
    assert.deepEqual([st.enemiesPct, st.hpPct, st.speedPct, st.dmgPct], [b.enemiesPct - a.enemiesPct, b.hpPct - a.hpPct, b.speedPct - a.speedPct, b.dmgPct - a.dmgPct], `step ${h}`);
    assert.ok(st.creditsPct > 0 && st.enemiesPct >= 0 && st.hpPct >= 0 && st.speedPct >= 0 && st.dmgPct >= 0, `step ${h} raises`);
    assertClean(st);
    assertGermanNumbers(st);
  }
});

test('views: menuModel shape and content', () => {
  const p = defaultProfile(NOW);
  p.credits = 1234;
  p.heat = 3;
  p.bestHeat = 4;
  const before = clone(p);
  const m = menuModel(p, NOW);
  assert.deepEqual(p, before, 'views never mutate the profile');
  assert.deepEqual(Object.keys(m), [
    'credits', 'creditsText', 'heat', 'runHeat', 'heatCap', 'heatCapText', 'bestHeat', 'heatInfo', 'character', 'characters', 'skins', 'zone', 'zones', 'shopBadge', 'boost', 'version',
    'daily', 'login', 'missions', 'mining', 'pass', 'collectionPct', 'collectionBadge', 'achievements', 'offer',
    'relic', // 2.2: the RELIKT field
    'weekly', // 2.2 C: this week's challenge (played, tier) | null
    'abyss', // 2.2 A: the DER ABGRUND tile | null
  ]);
  assert.equal(m.weekly, null, '2.2 C: November 2026 lies before the first week of the plan');
  assert.equal(m.abyss, null, '2.2 A: no tile before TEMPEST is beaten');
  assert.equal(m.credits, 1234);
  assert.equal(m.creditsText, '1.234');
  assert.deepEqual(m.heatInfo, { ...heatInfo(3), label: heatLabel(3), detail: heatDetail(3) });
  assert.equal(m.bestHeat, 4);
  // 2.1: zone 1 carries heat 3 – the next run plays at it, and an extraction there no longer raises heat
  assert.equal(m.runHeat, 3);
  assert.equal(m.heatCap, 3);
  assert.equal(m.heatCapText, 'Heat 3 ist hier das Maximum – mehr Heat gibt es in ' + CONFIG.zones[1].name);
  assert.deepEqual(m.character, { id: 'vex', name: 'VEX', title: CONFIG.characters.vex.title, desc: CONFIG.characters.vex.desc, color: CONFIG.characters.vex.color });
  assert.deepEqual(m.characters.map((c) => [c.id, c.owned, c.selected, c.affordable]), [
    ['vex', true, true, false],
    ['nova', false, false, false],
    ['krait', false, false, false],
  ]);
  const nova = m.characters[1];
  assert.equal(nova.costText, fmtInt(CONFIG.characters.nova.cost));
  assert.equal(nova.missing, CONFIG.characters.nova.cost - 1234);
  // 2.1 (user report 04.12.2026): the start weapon wears the runner's colour, not the weapon's (NOVA is pink, her
  // Drohnen-Orbit green; KRAIT is green, his Schockwelle pink) – on the runner card and in the shop, for every runner
  assert.deepEqual(nova.startWeapon, { id: 'drones', name: CONFIG.weapons.drones.name, icon: 'drones', color: CONFIG.characters.nova.color });
  assert.notEqual(CONFIG.weapons.drones.color, CONFIG.characters.nova.color, 'the two colours differ, so this test can tell');
  for (const list of [m.characters, shopModel(p, null, NOW).characters]) {
    assert.deepEqual(list.map((c) => c.id), Object.keys(CONFIG.characters));
    for (const c of list) {
      assert.equal(c.startWeapon.id, CONFIG.characters[c.id].startWeapon);
      assert.equal(c.startWeapon.color, CONFIG.characters[c.id].color, `${c.id}: its start weapon wears its colour`);
    }
  }
  for (const c of m.characters) {
    assert.deepEqual(Object.keys(c.bars), ['hp', 'speed', 'power']);
    for (const v of Object.values(c.bars)) assert.ok(v > 0 && v <= 1);
  }
  const bars = characterBars();
  assert.equal(bars.krait.hp, 1, 'the tank has the most HP');
  assert.equal(bars.vex.speed, 1, 'VEX is the fastest');
  assert.ok(bars.nova.hp < bars.vex.hp && bars.krait.speed < bars.nova.speed);
  assert.deepEqual(m.zone, { index: 0, name: CONFIG.zones[0].name, palette: CONFIG.zones[0].palette, bossName: 'OVERSEER' });
  assert.deepEqual(m.zones.map((z) => [z.unlocked, z.selected, z.lockText, z.bossName]), [
    [true, true, null, CONFIG.bosses.boss1.name],
    [false, false, 'Besiege ' + CONFIG.bosses.boss1.name, CONFIG.bosses.boss2.name],
    [false, false, 'Besiege ' + CONFIG.bosses.boss2.name, CONFIG.bosses.boss3.name],
    [false, false, 'Besiege ' + CONFIG.bosses.boss3.name, CONFIG.bosses.boss4.name], // 2.0
  ]);
  assert.deepEqual(m.zones[0].best, { time: 0, credits: 0, timeText: '0:00', creditsText: '0' });
  assert.equal(m.shopBadge, countAffordable(p));
  assert.ok(m.shopBadge > 5);
  assert.equal(m.version, CONFIG.version);
  assertClean(m);
  assertGermanNumbers(m);
  // stage-2 callers without a time: the profile's last seen time
  assert.deepEqual(menuModel(p), m);
  assert.doesNotThrow(() => menuModel(null));
  assert.doesNotThrow(() => menuModel({ selected: 7, upgrades: 'x', zoneBest: {}, daily: 5, missions: [], pass: 'x', seen: 9, mining: null }, NOW));
  assertClean(menuModel({ selected: 7, upgrades: 'x', zoneBest: {}, daily: 5, missions: [], pass: 'x', seen: 9, mining: null }, NOW));
});

test('views: menuModel stage-3 parts – daily, bonus, missions, mining, pass, book, badges, offer', () => {
  const p = defaultProfile(NOW);
  refreshMeta(p, NOW);
  const t = NOW + 3 * H;
  const m = menuModel(p, t);
  const info = dailyInfo(t);
  assert.deepEqual(m.daily, {
    title: info.title, day: info.day, characterId: info.characterId, characterName: CONFIG.characters[info.characterId].name,
    characterColor: CONFIG.characters[info.characterId].color, zoneIndex: info.zoneIndex, zoneName: CONFIG.zones[info.zoneIndex].name,
    zoneColor: CONFIG.zones[info.zoneIndex].palette.accent, endsInMs: info.endsInMs, endsInText: formatCountdown(info.endsInMs),
    best: 0, bestText: '0', played: false, attempts: 0, rewardAvailable: true,
    rewardText: fmtInt(CONFIG.daily.reward) + ' Credits + ' + fmtInt(CONFIG.daily.passXp) + ' Pass-XP',
    tries: { max: 3, used: 0, left: 3, text: 'Versuche heute: 3 von 3' }, // 2.1.2
  });
  assert.deepEqual(m.login, { claimable: true, dayInCycle: 1 });
  assert.deepEqual(m.missions, { done: 0, total: CONFIG.missions.perDay, badge: CONFIG.missions.perDay });
  const R0 = CONFIG.mining.rate[0];
  assert.deepEqual(m.mining, {
    amount: Math.floor(R0 * 3), amountText: fmtInt(Math.floor(R0 * 3)), pct: Math.floor((Math.floor(R0 * 3) * 100) / Math.floor(R0 * CONFIG.mining.capHours)),
    full: false, rate: R0, rateText: fmtInt(R0) + ' Credits/h', capacity: Math.floor(R0 * CONFIG.mining.capHours),
    capacityText: fmtInt(Math.floor(R0 * CONFIG.mining.capHours)), fullInMs: (CONFIG.mining.capHours - 3) * H,
    fullInText: 'voll in ' + formatCountdown((CONFIG.mining.capHours - 3) * H), paused: false,
  });
  const th = seasonTheme(seasonInfo(t).season);
  assert.deepEqual(m.pass, { season: seasonInfo(t).season, tier: 0, maxTier: CONFIG.pass.tiers, pct: 0, claimable: 0, premium: false, maxed: false, theme: { index: th.index, name: th.name } });
  assert.deepEqual([m.collectionPct, m.collectionBadge], [0, 0]);
  assert.deepEqual(m.achievements, { unlocked: 0, total: CONFIG.achievements.length, badge: 0 });
  assert.equal(m.offer, null, 'no offer for a new player');
  assertClean(m);
  assertGermanNumbers(m);
  // after a run: missions badge cleared by looking, new entries and achievements badged until seen
  const r = applyRunResult(p, summary({ runId: 'm1', outcome: 'extracted', creditsKept: 50, retention: 1 }), { now: t });
  markSeen(p, 'missions', t);
  const m2 = menuModel(p, t);
  assert.equal(m2.missions.badge, 0);
  assert.equal(m2.missions.done, r.missions.length);
  assert.equal(m2.collectionBadge, r.collectionNew.length);
  assert.equal(m2.achievements.badge, r.achievements.length);
  assert.ok(m2.collectionPct > 0);
  markSeen(p, 'collection', t);
  markSeen(p, 'achievements', t);
  assert.deepEqual([menuModel(p, t).collectionBadge, menuModel(p, t).achievements.badge], [0, 0]);
  // the next day the missions badge is back, the bonus is claimable again after a claim today
  claimLogin(p, t);
  assert.equal(menuModel(p, t).login.claimable, false);
  const m3 = menuModel(p, t + DAY_MS);
  assert.deepEqual([m3.login.claimable, m3.login.dayInCycle], [true, 2]);
  assert.equal(m3.missions.badge, CONFIG.missions.perDay);
  // a full mining storage, the starter offer after the n-th run
  assert.equal(menuModel(p, t + 20 * H).mining.fullInText, 'Speicher voll');
  p.stats.runs = CONFIG.products.starter.offerAfterRuns;
  const prod = CONFIG.products.starter;
  assert.deepEqual(menuModel(p, t).offer, { id: 'starter', name: prod.name, desc: prod.desc, price: prod.price });
});

test('views: shopModel effects, prices, skins and premium', () => {
  const p = defaultProfile(NOW);
  const C = CONFIG.shop.upgrades;
  p.credits = C.hp.cost[2]; // exactly enough for hull level 3 (prices follow the config)
  Object.assign(p.upgrades, { hp: 2, regen: 2, cooldown: 2, crit: 2, luck: 1, area: 1, retention: 1, revive: 1 });
  const s = shopModel(p);
  assert.deepEqual(Object.keys(s), ['credits', 'creditsText', 'upgrades', 'characters', 'weapons', 'abilities', 'skins', 'premium', 'overclock']);
  assert.deepEqual(s.upgrades.map((u) => u.id), Object.keys(CONFIG.shop.upgrades), 'config order');
  assert.equal(s.upgrades.length, 19);
  const u = Object.fromEntries(s.upgrades.map((e) => [e.id, e]));
  assert.deepEqual(Object.keys(u.hp), ['id', 'name', 'desc', 'icon', 'color', 'level', 'maxLevel', 'cost', 'costText', 'affordable', 'missing', 'missingText', 'effectNow', 'effectNext']);
  assert.deepEqual([u.hp.effectNow, u.hp.effectNext, u.hp.cost, u.hp.affordable, u.hp.missing], ['+16 % max. HP', '+24 % max. HP', C.hp.cost[2], true, 0]);
  assert.deepEqual([u.regen.effectNow, u.regen.effectNext], ['+0,4 HP/s', '+0,6 HP/s']);
  const short = C.regen.cost[2] - p.credits;
  assert.ok(short > 0, 'Nano-Reparatur 3 is out of reach here');
  assert.deepEqual([u.regen.costText, u.regen.affordable, u.regen.missing, u.regen.missingText], [fmtInt(C.regen.cost[2]), false, short, fmtInt(short)]);
  assert.deepEqual([u.cooldown.effectNow, u.cooldown.effectNext], ['-8 % Abklingzeit', '-12 % Abklingzeit']);
  assert.equal(u.crit.effectNow, '+6 % Krit-Chance');
  assert.equal(u.luck.effectNow, '+8 % Glück');
  assert.equal(u.area.effectNow, '+5 % Fläche');
  // 2.0.1 (user decision 03.12.2026): the run's damage multiplier, like the Kernboost
  assert.deepEqual([u.damage.desc, u.damage.effectNow, u.damage.effectNext], ['+6 % Grundschaden', 'Schaden ×1,00', '×1,06']);
  assert.equal(u.speed.effectNext, '+4 % Tempo');
  assert.equal(u.magnet.effectNext, '+12 % Sammelradius');
  assert.equal(u.armor.effectNext, '+1 Panzerung');
  assert.equal(u.xp.effectNext, '+6 % XP');
  assert.equal(u.credits.effectNext, '+8 % Credits');
  assert.deepEqual([u.retention.effectNow, u.retention.effectNext], ['35 % Credits bei Tod', '40 % Credits bei Tod']);
  assert.deepEqual([u.reroll.effectNow, u.reroll.effectNext], ['–', '+1× Neu mischen'], 'one term: NEU MISCHEN');
  assert.deepEqual([u.revive.effectNow, u.revive.effectNext, u.revive.cost, u.revive.costText, u.revive.affordable], ['1× Wiederbelebung', null, null, 'MAX', false]);
  const R = CONFIG.mining.rate;
  assert.deepEqual([u.mining.effectNow, u.mining.effectNext], [fmtInt(R[0]) + ' Credits/h', fmtInt(R[1]) + ' Credits/h']);
  p.upgrades.retention = 4;
  p.upgrades.reroll = 2;
  const s2 = shopModel(p);
  const ret = s2.upgrades.find((e) => e.id === 'retention');
  assert.deepEqual([ret.effectNow, ret.effectNext, ret.costText], ['50 % Credits bei Tod', null, 'MAX']);
  assert.equal(s2.upgrades.find((e) => e.id === 'reroll').effectNow, '+2× Neu mischen');

  assert.deepEqual(s.weapons.map((w) => w.id), ['railgun', 'mines']);
  assert.deepEqual(s.weapons[0].evolution, {
    id: 'ionLance', name: CONFIG.evolutions.ionLance.name, icon: 'ionLance', color: CONFIG.evolutions.ionLance.color,
    requires: { id: 'cell', name: CONFIG.passives.cell.name, icon: 'cell' },
  });
  assert.equal(s.weapons[1].evolution.requires.name, CONFIG.passives.magnet.name);
  const rail = CONFIG.weapons.railgun.unlock;
  assert.ok(rail > p.credits);
  assert.deepEqual([s.weapons[0].costText, s.weapons[0].owned, s.weapons[0].affordable, s.weapons[0].missing], [fmtInt(rail), false, false, rail - p.credits]);
  assert.equal(s.characters.length, Object.keys(CONFIG.characters).length);
  // skins (cosmetics.skinsView: season 1 – the skins of later pass themes are not listed yet) and
  // premium products
  const later = new Set(CONFIG.pass.themes.slice(1).flatMap((t) => t.skins));
  // 2.1: in the display order (cosmetics.skinOrder), no longer the config order
  assert.deepEqual(s.skins.map((k) => k.id), skinOrder().filter((id) => !later.has(id)));
  assert.deepEqual([...s.skins.map((k) => k.id)].sort(), Object.keys(CONFIG.cosmetics.skins).filter((id) => !later.has(id)).sort(), 'nothing lost, nothing twice');
  assert.ok(s.skins[0].owned && s.skins[0].selected);
  assert.deepEqual(s.premium.map((e) => e.id), Object.keys(CONFIG.products));
  assert.deepEqual(Object.keys(s.premium[0]), ['id', 'name', 'desc', 'price', 'type', 'owned', 'ownedText', 'restorable', 'blocked', 'blockedText', 'credits', 'season', 'endsAt', 'endsInMs', 'validText', 'lateText']);
  assert.ok(s.premium.every((e) => !e.owned && e.ownedText === null && e.price === CONFIG.products[e.id].price));
  assert.ok(s.premium.every((e) => e.blocked === false && e.blockedText === null), 'without a store list everything is for sale at the CONFIG price');
  // the premium pass is sold per season: which one, its skin theme and how long it runs, as a static
  // fact (main.js hands validText to the purchase dialog as its note)
  const info = seasonInfo(NOW);
  const theme = '„' + seasonTheme(info.season).name + '“';
  const pass0 = s.premium.find((e) => e.id === 'pass');
  assert.deepEqual([pass0.season, pass0.endsAt, pass0.endsInMs], [info.season, info.endsAt, info.endsInMs]);
  assert.equal(pass0.validText, 'Saison ' + info.season + ' ' + theme + ' · noch ' + formatCountdown(info.endsInMs));
  assert.equal(pass0.validText, 'Saison 1 „Neonnacht“ · noch ' + formatCountdown(info.endsInMs));
  assert.equal(pass0.lateText, null, 'weeks before the season end: no note');
  for (const e of s.premium) if (e.id !== 'pass') assert.deepEqual([e.season, e.endsAt, e.endsInMs, e.validText, e.lateText], [null, null, null, null, null], e.id);
  {
    // one hour before the season end: what a pass bought now still brings – the reached tiers only
    const late = defaultProfile(NOW);
    refreshMeta(late, NOW);
    const end = seasonBounds(info.season).endsAt;
    const at = (t) => shopModel(late, null, t).premium.find((e) => e.id === 'pass');
    assert.equal(at(end - 10 * DAY_MS).lateText, null);
    const empty = at(end - H);
    assert.deepEqual([empty.season, empty.endsAt, empty.endsInMs, empty.validText], [info.season, end, H, 'Saison ' + info.season + ' ' + theme + ' · noch 1:00 h']);
    assert.equal(empty.lateText, 'Gilt nur bis Saisonende: noch keine Stufe erreicht – Saison ' + (info.season + 1) + ' braucht einen neuen Pass.');
    late.pass.xp = 2 * CONFIG.pass.xpPerTier;
    const locked = passView(late, end - H).premiumLocked;
    assert.ok(locked >= 1);
    assert.match(at(end - H).lateText, new RegExp('^Gilt nur bis Saisonende: schaltet .*' + (locked > 1 ? fmtInt(locked) + ' Premium-Belohnungen' : 'die Premium-Belohnung') + '.* Saison ' + (info.season + 1) + ' braucht einen neuen Pass\\.$'));
    assert.equal(at(end - 3 * DAY_MS).lateText, null, 'the note starts 3 days before the end');
    assert.equal(typeof at(end - 3 * DAY_MS + 1000).lateText, 'string');
    assert.equal(at(end - 47 * H).validText, 'Saison ' + info.season + ' ' + theme + ' · noch 47:00 h');
    applyPurchase(late, 'pass', end - 2 * H);
    assert.deepEqual([at(end - H).owned, at(end - H).lateText], [true, null], 'bought: nothing to warn about');
    assertClean(shopModel(late, null, end - H));
  }
  refreshMeta(p, NOW);
  applyPurchase(p, 'noads', NOW);
  applyPurchase(p, 'pass', NOW);
  const s3 = shopModel(p, [{ id: 'noads', price: '4,49 €', owned: true }, { id: 'starter', price: '2,99 €', owned: true }, { id: 'evil', price: 'x' }, null]);
  const pr = Object.fromEntries(s3.premium.map((e) => [e.id, e]));
  assert.deepEqual([pr.noads.owned, pr.noads.ownedText, pr.noads.price], [true, 'AKTIV', '4,49 €']);
  assert.deepEqual([pr.starter.owned, pr.starter.restorable], [false, true], 'the store knows it, this profile not: restore');
  assert.deepEqual([pr.pass.owned, pr.pass.ownedText], [true, 'AKTIV · Saison ' + seasonInfo(NOW).season]);
  const nextSeason = shopModel(p, null, NOW + CONFIG.pass.seasonDays * DAY_MS).premium.find((e) => e.id === 'pass');
  assert.deepEqual([nextSeason.owned, nextSeason.ownedText], [false, null], 'a new season needs its own pass');
  assert.match(nextSeason.validText, /^Saison 2 „Tiefsee“ · noch \d+ Tage$/, 'the purchase note names season and theme');
  for (const x of [s, s2, s3]) {
    assertClean(x);
    assertGermanNumbers(x);
  }
});

test('views: dailyModel, missionsModel and loginModel', () => {
  const p = defaultProfile(NOW);
  p.name = 'ACE';
  const info = dailyInfo(NOW);
  const d0 = dailyModel(p, NOW);
  assert.deepEqual(Object.keys(d0), ['title', 'day', 'seed', 'endsInMs', 'endsInText', 'character', 'zone', 'board', 'best', 'bestText', 'played', 'attempts', 'rewardAvailable', 'reward', 'tries', 'rules', 'rulesText']);
  assert.deepEqual([d0.title, d0.day, d0.seed, d0.endsInText], [info.title, info.day, info.seed, formatCountdown(info.endsInMs)]);
  assert.equal(d0.character.id, info.characterId);
  assert.equal(d0.character.borrowed, !p.characters.includes(info.characterId));
  assert.equal(d0.zone.index, info.zoneIndex);
  assert.equal(d0.zone.borrowed, info.zoneIndex >= p.zonesUnlocked);
  assert.deepEqual([d0.board, d0.played, d0.attempts, d0.rewardAvailable], [[], false, 0, true]);
  assert.equal(d0.rules.length, Object.values(CONFIG.daily.score).filter((v) => v > 0).length);
  assert.ok(d0.rulesText.startsWith('Heat 0 · ohne Shop-Boni'));
  for (const k of [50, 300, 120]) applyRunResult(p, summary({ runId: 'dm' + k, daily: true, seed: info.seed, kills: k }), { now: NOW + k });
  const d = dailyModel(p, NOW + 1000);
  assert.deepEqual(d.board.map((e) => e.rank), [1, 2, 3]);
  assert.deepEqual(d.board.map((e) => e.kills), [300, 120, 50]);
  assert.deepEqual(Object.keys(d.board[0]), ['rank', 'score', 'scoreText', 'time', 'timeText', 'kills', 'killsText', 'level', 'extracted', 'characterId', 'characterName', 'at', 'name']);
  assert.equal(d.board[0].name, 'ACE');
  assert.equal(d.best, d.board[0].score);
  assert.deepEqual([d.played, d.attempts, d.rewardAvailable], [true, 3, false]);
  assert.equal(d.board[0].timeText, fmtTime(200));
  const mm = missionsModel(p, NOW);
  assert.deepEqual(Object.keys(mm), ['day', 'list', 'swapsLeft', 'done', 'total', 'resetInMs', 'resetInText']);
  assert.deepEqual(mm.list, missionView(p, NOW));
  assert.equal(mm.swapsLeft, swapsLeft(p, NOW));
  assert.equal(mm.resetInText, formatCountdown(msUntilNextDay(NOW)));
  assert.deepEqual(loginModel(p, NOW), loginStatus(p, NOW));
  const snap = clone(p);
  for (const x of [d0, d, mm, loginModel(p, NOW), dailyModel(null, NOW), missionsModel(null, NOW), loginModel(null, NOW)]) {
    assertClean(x);
    assertGermanNumbers(x);
  }
  assert.deepEqual(p, snap);
});

test('views: portalModel stakes, heat preview and next threat', () => {
  const p = defaultProfile(NOW);
  p.heat = 2;
  const world = { credits: 1000.8, retention: 0.35, heat: 2, time: 65, daily: false, zoneIndex: 0, portal: { index: 1, final: false }, nextMiniBossAt: 120, zoneBossDone: false, bossKilled: true };
  const m = portalModel(world, p);
  assert.deepEqual(m, {
    credits: 1000, creditsText: '1.000', keepExtract: 1000, keepExtractText: '1.000', keepDeath: 350, keepDeathText: '350',
    retentionPct: 35, heat: 2, heatAfterExtract: 3, heatAfterDeath: 1, time: 65, final: false, index: 1, daily: false,
    nextThreat: { kind: 'mini', id: 'hunter', name: CONFIG.bosses.hunter.name, inSeconds: 55 },
    heatStep: heatStep(2, 3),
    capText: null,
  });
  // 2.1: at the cap of zone 1 an extraction keeps heat and says where more is; a death lowers it as ever
  p.heat = 3;
  const capped = portalModel({ ...world, heat: 3 }, p);
  assert.deepEqual([capped.heat, capped.heatAfterExtract, capped.heatAfterDeath, capped.heatStep], [3, 3, 2, null]);
  assert.equal(capped.capText, 'Heat 3 ist hier das Maximum – mehr Heat gibt es in ' + CONFIG.zones[1].name);
  p.heat = 2;
  assert.match(m.heatStep.riskText, /^Gegner: \+\d+ % Anzahl, \+\d+ % HP, \+\d+ % Tempo, \+\d+ % Schaden$/, 'what extracting costs');
  assert.equal(portalModel({ ...world, daily: true, heat: 0 }, p).heatAfterExtract, 0, 'daily: heat stays');
  assert.equal(portalModel({ ...world, daily: true, heat: 0 }, p).heatAfterDeath, 0);
  assert.equal(portalModel({ ...world, daily: true, heat: 0 }, p).heatStep, null);
  p.heat = HEAT_MAX;
  assert.equal(portalModel(world, p).heatAfterExtract, HEAT_MAX);
  assert.equal(portalModel(world, p).heatStep, null, 'max heat: no step');
  assert.equal(portalModel({ ...world, portal: { index: 6, final: true } }, p).final, true);
  // threats: zone boss at 5:00, nothing beyond 60 s, none when the schedule says so
  assert.deepEqual(nextThreat({ ...world, bossKilled: false, time: 250, nextMiniBossAt: 360 }), { kind: 'zone', id: 'boss1', name: CONFIG.bosses.boss1.name, inSeconds: 50 });
  assert.deepEqual(nextThreat({ ...world, bossKilled: false, time: 250, zoneIndex: 2, zone: CONFIG.zones[2], nextMiniBossAt: 360 }).name, CONFIG.bosses.boss3.name);
  assert.equal(nextThreat({ ...world, bossKilled: false, time: 250, zoneBossDone: true, nextMiniBossAt: 360 }), null);
  assert.equal(nextThreat({ ...world, bossKilled: false, time: 130, nextMiniBossAt: 240 }), null);
  assert.equal(nextThreat({ ...world, bossKilled: false, time: 65, nextMiniBossAt: null }), null);
  // 2.0: JÄGER and PHALANX take turns – the second mini-boss (4:00) is PHALANX
  assert.deepEqual(nextThreat({ time: 200 }), { kind: 'mini', id: 'phalanx', name: CONFIG.bosses.phalanx.name, inSeconds: 40 }, 'stage-1 world: config schedule');
  // a stage-1 world without retention/meta: base retention plus the profile's vault upgrade
  const q = defaultProfile(NOW);
  assert.equal(portalModel({ credits: 101, time: 61 }, q).keepDeath, Math.floor(101 * CONFIG.run.deathRetention));
  q.upgrades.retention = 2;
  assert.equal(portalModel({ credits: 100, time: 61 }, q).retentionPct, 40);
  assert.doesNotThrow(() => portalModel(null, null));
  assertClean(portalModel({}, null));
});

// ---------------------------------------------------------------------------------------------
// engine flow (§13.6, §14.8) and purity

test('flow: first start → instant run → result → saved → menu', () => {
  const b = fakeBackend();
  const storage = createProfileStorage({ backend: b, now: NOW, debounceMs: 0 });
  const { data: profile, source } = storage.load();
  assert.equal(source, 'new');
  assert.equal(profile.stats.runs, 0, 'first open starts a run right away');
  refreshMeta(profile, NOW);
  const meta = computeMetaBonuses(profile);
  assert.deepEqual(meta.weapons, []);
  const reward = applyRunResult(profile, summary({ runId: 'first', outcome: 'extracted', creditsKept: 160, zoneCleared: true }), { now: NOW + 60000, hints: true });
  assert.equal(storage.save(profile), true);
  assert.equal(reward.credits, 160);
  assert.equal(reward.balance, profile.credits);
  const reloaded = createProfileStorage({ backend: b, now: NOW + 120000 }).load();
  assert.equal(reloaded.source, 'main');
  assert.equal(reloaded.data.stats.runs, 1, 'second open shows the menu');
  assert.equal(reloaded.data.heat, 1);
  const menu = menuModel(reloaded.data, NOW + 120000);
  assert.equal(menu.creditsText, fmtInt(reward.balance));
  assert.equal(menu.shopBadge, countAffordable(reloaded.data));
  assert.equal(menu.login.claimable, true, 'the daily bonus window may open on this second start');
});

test('flow: a v1 player updates – bonus, missions, mining, daily run, ad double, reload', () => {
  const v1 = { version: 1, createdAt: NOW - 9 * DAY_MS, updatedAt: NOW - DAY_MS, credits: 500, heat: 1, bestHeat: 2, stats: { runs: 12, deaths: 9, extractions: 3 }, lastRunId: 'old' };
  const b = fakeBackend({ [SAVE_KEY]: JSON.stringify(v1) });
  const store = createProfileStorage({ backend: b, now: () => NOW, debounceMs: 0 });
  const p = store.load().data;
  const boot = refreshMeta(p, NOW);
  assert.equal(boot.season, null);
  setProfileName(p, 'RUNNER-4711');
  const claim = claimLogin(p, NOW);
  assert.equal(claim.ok, true);
  const info = dailyInfo(NOW);
  const s = summary({ runId: 'daily-1', daily: true, seed: info.seed, characterId: info.characterId, zoneIndex: info.zoneIndex, heat: 0, creditsKept: 90 });
  const r = applyRunResult(p, s, { now: NOW + H, hints: true });
  assert.equal(p.heat, 1, 'daily keeps the heat');
  assert.equal(r.daily.board[0].name, 'RUNNER-4711');
  const d = applyAdDouble(p, r);
  assert.equal(d.ok, true);
  const mined = claimMining(p, NOW + 5 * H);
  assert.equal(mined, Math.floor(CONFIG.mining.rate[0] * 5));
  store.save(p);
  const again = createProfileStorage({ backend: b, now: () => NOW + 6 * H }).load().data;
  assert.deepEqual(again, { ...p, lastSeenAt: NOW + 6 * H });
  assert.equal(loginStatus(again, NOW + 6 * H).claimable, false);
  assert.equal(applyRunResult(again, s, { now: NOW + 7 * H }).duplicate, true, 'the daily run is not booked twice after a reload');
});

test('purity: src/meta, core/storage and core/time use no Math.random, clock, DOM or window', () => {
  const files = readdirSync(new URL('../src/meta/', import.meta.url))
    .filter((f) => f.endsWith('.js'))
    .map((f) => new URL('../src/meta/' + f, import.meta.url));
  files.push(new URL('../src/core/storage.js', import.meta.url));
  for (const url of files) {
    const src = readFileSync(url, 'utf8').replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
    for (const bad of ['Math.random', 'Date.now', 'new Date', 'Date(', 'performance.now', 'window.', 'document.']) {
      assert.ok(!src.includes(bad), `${url.pathname} uses ${bad}`);
    }
    if (!url.pathname.endsWith('storage.js')) assert.ok(!src.includes('localStorage'), `${url.pathname} touches localStorage`);
  }
  // core/time.js uses Date only as a calendar for a timestamp it was given
  const time = readFileSync(new URL('../src/core/time.js', import.meta.url), 'utf8').replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
  for (const bad of ['Math.random', 'Date.now', 'new Date()', 'performance.now', 'window.', 'document.', 'localStorage']) assert.ok(!time.includes(bad), `core/time.js uses ${bad}`);
  assert.ok(!/new Date\(\s*\)/.test(time));
});

test('integration: heat missions ask for one extraction more at most; given-up runs get no near-death notes', () => {
  const def = CONFIG.missions.pool.find((d) => d.id === 'heat');
  const targets = (heat, bestHeat = heat, zonesUnlocked = 1) => {
    const p = defaultProfile(NOW);
    p.heat = heat;
    p.bestHeat = bestHeat;
    p.zonesUnlocked = zonesUnlocked;
    const seen = new Set();
    for (let d = 0; d < 400; d++) {
      const m = draftMissions(p, keyOfIndex(dayIndex('2026-11-03') + d)).find((x) => x.id === 'heat');
      if (m) seen.add(def.n[m.tier]);
    }
    return [...seen].sort((a, b) => a - b);
  };
  assert.deepEqual(targets(1), [def.n[0]], 'heat 1: never "extract at heat 4" (three extractions away)');
  // 2.1: zone 1 carries heat 3, so „Heat 4" only comes once zone 2 is open (tests/heat-cap.test.mjs)
  assert.deepEqual(targets(3), [def.n[0]], 'heat 3, zone 1 only: the first tier');
  assert.deepEqual(targets(3, 3, 2), def.n.slice().sort((a, b) => a - b), 'heat 3, zone 2 open: every tier');
  for (const h of [1, 2, 3, 5]) assert.ok(targets(h, h, 4).every((n) => n <= Math.max(def.n[0], h + 1)), 'heat ' + h);
  // counted from the heat the next run starts at, not the best heat (a death lowers it)
  assert.deepEqual(targets(0, 3), [], 'heat 0 / best 3: "extract at heat 2" would be three extractions away');
  assert.deepEqual(targets(1, 5), [def.n[0]], 'heat 1 / best 5');
  assert.deepEqual(targets(1, 6), [def.n[0]], 'heat 1 / best 6: never "extract at heat 4"');
  assert.deepEqual(targets(2, 6), [def.n[0]], 'heat 2 / best 6');
  assert.deepEqual(targets(3, 6, 2), def.n.slice().sort((a, b) => a - b), 'heat 3 / best 6, zone 2 open: every tier');
  for (const [h, b] of [[0, 1], [0, 6], [1, 6], [2, 9], [4, 9]]) assert.ok(targets(h, b, 4).every((n) => n <= h + 1), `heat ${h} / best ${b}`);
  // the other missions keep their whole tier range (the draw sequence is unchanged)
  const p0 = defaultProfile(NOW);
  const tiers = new Set();
  for (let d = 0; d < 120; d++) for (const m of draftMissions(p0, keyOfIndex(dayIndex('2026-11-03') + d))) if (m.id === 'kills') tiers.add(m.tier);
  assert.equal(tiers.size, CONFIG.missions.pool.find((x) => x.id === 'kills').n.length);
  // RUN AUFGEBEN: no "the portal was open" / "the boss had 5 %" – that was the player's choice
  const p = defaultProfile(NOW);
  const ctx = { portalOpen: true, nextPortalIn: 3, boss: { name: 'OVERSEER', title: 'x', kind: 2, hpFrac: 0.05 } };
  const r = { records: [], balance: 0, balanceBefore: 0, credits: 0 };
  assert.equal(nearMissNotes(p, summary({ deathContext: ctx }), r).length, 2);
  assert.deepEqual(nearMissNotes(p, summary({ deathContext: ctx, abandoned: true }), r), []);
});

test('integration: the reward carries the pass tier; the ad double counts a video only when one was shown', () => {
  const p = quiet(defaultProfile(NOW));
  const r = applyRunResult(p, summary({ runId: 'pt-1', time: 600, kills: 3000 }), { now: NOW });
  assert.ok(r.passXp > 0);
  assert.equal(r.passTier, passView(p, NOW).tier);
  const watched = p.stats.adsWatched;
  assert.equal(applyAdDouble(p, r, { ad: false }).ok, true);
  assert.equal(p.stats.adsWatched, watched, 'Werbefrei: the reward came without a video');
  const r2 = applyRunResult(p, summary({ runId: 'pt-2' }), { now: NOW + 1000 });
  assert.equal(applyAdDouble(p, r2).ok, true);
  assert.equal(p.stats.adsWatched, watched + 1, 'a watched video counts');
});

test('release safety: cheats, debug clock and __vr only on development hosts (core/host.js)', async () => {
  const { isDevHost } = await import('../src/core/host.js');
  const at = (url, win = {}) => {
    const u = new URL(url);
    return isDevHost({ protocol: u.protocol, hostname: u.hostname }, win);
  };
  for (const url of ['http://localhost:5173/', 'http://127.0.0.1:8080/', 'http://[::1]:5173/', 'http://game.localhost/', 'https://localhost/', 'file:///C:/void/index.html']) {
    assert.equal(at(url), true, url);
  }
  for (const url of ['https://someone.github.io/void-runners/', 'http://192.168.178.24:5173/', 'http://localhost.:5173/', 'https://localhost.example.com/', 'http://mylocalhost/', 'capacitor://localhost/', 'ionic://localhost/']) {
    assert.equal(at(url), false, url);
  }
  assert.equal(at('https://localhost/', { Capacitor: { isNativePlatform: () => true } }), false, 'a store build (Android: https://localhost)');
  assert.equal(at('http://localhost:5173/', { Capacitor: { isNativePlatform: () => false } }), true, 'Capacitor web runtime on the dev server');
  assert.equal(isDevHost(null, null), false);
  // main.js gates every development feature on it
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  assert.ok(main.includes('const DEV_HOST = isDevHost(location, window);'));
  assert.ok(/if \(DEV_HOST\) \{\n  window\.__vr = /.test(main), 'window.__vr only on development hosts');
  // 2.0.1: and in the DEV app (a debug build: Capacitor.DEBUG) – never a store build, never the leaderboard there
  assert.ok(main.includes('const DEV_BUILD = NATIVE_APP && !!(CAP && CAP.DEBUG === true);'), 'the DEV app: a native debug build only');
  assert.ok(main.includes('const DEV_CHEATS = DEV_HOST || DEV_BUILD;'));
  assert.ok(main.includes('allowCheats: DEV_CHEATS'), 'the cheat panel only on development hosts and in the DEV app');
  assert.ok(/if \(DEV_HOST\) return params\.get\('lb'\) \|\| '';\n  if \(DEV_BUILD\) return '';/.test(main), 'the DEV app never reaches the live leaderboard');
  assert.ok(!/DEV_HOST \? cheatsModule|allowCheats: DEV_HOST\b/.test(main), 'no cheat gate left on DEV_HOST alone');
  const dbg = readFileSync(new URL('../src/debug/debug.js', import.meta.url), 'utf8');
  assert.ok(dbg.includes("KeyY: ['Y', '+1 Mio', () => say(onAddCredits(1000000)"), 'the +1 Mio credits button');
});

// 2.0 Phase 7: volume sliders (settings.musicVol / sfxVol)
test('profile: volume sliders – 0..1 in steps of 0.05, anything else full volume; setSetting snaps and reports changes', () => {
  const p = normalizeProfile({ settings: { musicVol: 0.33, sfxVol: -2 } }, NOW);
  assert.equal(p.settings.musicVol, 0.35);
  assert.equal(p.settings.sfxVol, 0);
  for (const bad of ['0.5', null, NaN, Infinity, true, {}]) {
    assert.equal(normalizeProfile({ settings: { musicVol: bad } }, NOW).settings.musicVol, 1, String(bad));
  }
  assert.equal(normalizeProfile({ settings: { sfxVol: 7 } }, NOW).settings.sfxVol, 1);
  const q = defaultProfile(NOW);
  assert.equal(setSetting(q, 'musicVol', 0.42), true);
  assert.equal(q.settings.musicVol, 0.4);
  assert.equal(setSetting(q, 'musicVol', 0.4), false, 'unchanged');
  assert.equal(setSetting(q, 'sfxVol', 0), true);
  assert.equal(q.settings.sfxVol, 0);
  assert.equal(setSetting(q, 'music', 0), true, 'the switches stay booleans');
  assert.equal(q.settings.music, false);
});
