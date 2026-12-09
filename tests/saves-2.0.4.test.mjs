// Save compatibility with REAL 2.0.4 saves (2.1, PLAN-2.1.md §6). The fixtures in tests/fixtures/saves-2.0.4/
// come from tools/make-save-fixtures-2.0.4.mjs: careers played with the 2.0.4 code of commit d93c3a8 (its
// simulation, bot, shop, special abilities, pass, login, mining and daily) and written by its own storage –
// what a player of the Play release 20004 has on the phone. Covered: the update to 2.1 (profile version
// 3 → 4: nothing of 2.0.4 moves, the mastery starts with what the save proves), the ids and keys 2.0.4 used,
// the app identity, a re-save, playing on, damaged data and the way back (2.1 → 2.0.4 → 2.1), which must not
// start the mastery again nor lose the weekly tier already paid.
// The sibling for 1.1.2 saves: tests/saves.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CONFIG } from '../src/config.js';
import * as P from '../src/meta/profile.js';
import { applyRunResult } from '../src/meta/progression.js';
import { computeMetaBonuses, overclockUnlocked, runLockedAbilities } from '../src/meta/shop.js';
import { dailyModel, loginModel, menuModel, missionsModel, shopModel } from '../src/meta/views.js';
import { achievementsView } from '../src/meta/achievements.js';
import { collectionView } from '../src/meta/collection.js';
import { passView } from '../src/meta/battlepass.js';
import { SKIN_IDS, skinsView } from '../src/meta/cosmetics.js';
import * as G from '../src/game/index.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const DIR = join(ROOT, 'tests', 'fixtures', 'saves-2.0.4');
const fixture = (name) => JSON.parse(readFileSync(join(DIR, name), 'utf8'));
const IDS = fixture('ids.json');
const CAREERS = ['fresh.json', 'mid.json', 'late.json'];
const KEY = P.SAVE_KEY;
const HOUR = 3600000;
const clone = (v) => JSON.parse(JSON.stringify(v));
const EMPTY_WEEKLY = { lastRewardWeek: null, tierWeeks: [0, 0, 0], weeks: {} };

function backendOf(storage) {
  const m = new Map(Object.entries(storage || {}));
  return {
    map: m,
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
  };
}

/** Opens storage the way 2.1 starts after the update (one hour after the fixture's last 2.0.4 write). */
function open(storage, now) {
  const backend = backendOf(storage);
  const errors = [];
  const store = P.createProfileStorage({ backend, now: () => now, onError: (e) => errors.push(e) });
  const res = store.load();
  return { backend, store, res, p: res.data, errors };
}

/** The profile without what the steps 3 → 4 and 4 → 5 add (and the clock, which follows every load). */
// (2.1 also changes one setting once: "Ausrichtung" opens in the new default, landscape, and the save gets its mark;
// 2.2 adds the block `relics` – the update test checks it is the empty default – and 2.2 A the block `abyss` and
// `selected.abyss`, checked the same way)
function without21(p) {
  const { version, mastery, weekly, relics, abyss, lastSeenAt, ...rest } = p;
  const { orientation, landscapeDefault, ...settings } = rest.settings;
  const { abyss: tile, ...selected } = rest.selected; // 2.2 A: the abyss tile's choice
  return { ...rest, settings, selected };
}

/** What the step 3 → 4 gives a 2.0.x save: the start value from its collection book and runners. */
function seedOf(old) {
  const S = CONFIG.mastery.seed;
  const weapons = {};
  for (const id of Object.keys(CONFIG.weapons)) {
    const evolved = Object.keys(CONFIG.evolutions).some((e) => CONFIG.evolutions[e].weapon === id && old.collection.evolutions[e] === true);
    weapons[id] = evolved ? S.evolved : old.collection.weapons[id] === true ? S.weapon : 0;
  }
  const runners = {};
  for (const id of Object.keys(CONFIG.characters)) runners[id] = old.stats.runs > 0 && old.characters.includes(id) ? S.runner : 0;
  return { runners, weapons };
}

const isSubset = (small, big) => small.every((id) => big.includes(id));
const startsWith = (big, small) => small.every((id, i) => big[i] === id);

// ---------------------------------------------------------------------------------------------

test('saves 2.0.4: the fixtures are real 2.0.4 saves (version 3, written by commit d93c3a8)', () => {
  for (const name of [...CAREERS, 'rollback.json']) {
    const fx = fixture(name);
    assert.equal(fx.version, '2.0.4', name);
    assert.equal(fx.commit, 'd93c3a8', name);
    assert.ok(typeof fx.storage[KEY] === 'string', name + ': main key');
    assert.ok(typeof fx.storage[KEY + '.bak'] === 'string', name + ': 2.0.4 keeps a backup');
  }
  for (const name of CAREERS) {
    const doc = JSON.parse(fixture(name).storage[KEY]);
    assert.equal(doc.version, 3, name);
    assert.ok(!('mastery' in doc) && !('weekly' in doc), name + ': no 2.1 block');
  }
  const fresh = JSON.parse(fixture('fresh.json').storage[KEY]);
  assert.deepEqual([fresh.stats.runs, fresh.characters], [1, ['vex']], 'fresh: one run, the free runner');
  const mid = JSON.parse(fixture('mid.json').storage[KEY]);
  assert.ok(mid.characters.length === 2 && mid.weapons.length >= 1 && mid.zonesUnlocked >= 2 && Object.keys(mid.daily.boards).length >= 3, 'mid: a runner and a weapon bought, zone 2, dailies');
  const late = JSON.parse(fixture('late.json').storage[KEY]);
  assert.ok(late.pass.premium && late.purchases.passSeasons.length > 0, 'late: premium pass bought');
  assert.ok(late.cosmetics.owned.length > 3 && late.cosmetics.selected !== 'default' && late.overclock > 0 && late.heat >= 8, 'late: skins (one worn), Kernboost, high heat');
  assert.ok(late.zonesUnlocked === 4 && late.zoneBest.every((z) => z.cleared), 'late: every zone cleared');
  assert.ok(Object.keys(IDS.upgrades).every((id) => late.upgrades[id] === IDS.upgrades[id]), 'late: the whole shop');
  assert.ok(Object.values(late.abilities).every((l) => l > 1), 'late: ability levels bought');
  assert.equal(IDS.version, '2.0.4');
});

test('saves 2.0.4: no 2.0.4 id renamed, no list shortened', () => {
  const C = CONFIG;
  for (const [id, max] of Object.entries(IDS.upgrades)) {
    assert.ok(C.shop.upgrades[id], 'upgrade ' + id);
    assert.ok(C.shop.upgrades[id].maxLevel >= max, 'upgrade ' + id + ': max level not lowered');
  }
  assert.ok(C.shop.overclock.maxLevel >= IDS.overclockMax, 'Kernboost levels never locked again');
  assert.ok(startsWith(C.abilities.order, IDS.abilities), 'special abilities');
  assert.ok(C.abilities.maxLevel >= IDS.abilityMax);
  // index- or order-bound lists keep their order (zoneBest is indexed by zone, new entries go last)
  assert.ok(startsWith(C.zones.map((z) => z.id), IDS.zones), 'zones keep their order');
  assert.ok(startsWith(Object.keys(C.characters), IDS.characters), 'runners');
  assert.ok(startsWith(Object.keys(C.weapons), IDS.weapons), 'weapons');
  assert.ok(startsWith(SKIN_IDS, IDS.skins), 'skins');
  const bosses = Object.keys(C.bosses).filter((k) => C.bosses[k] && typeof C.bosses[k] === 'object' && typeof C.bosses[k].hp === 'number');
  for (const [label, list, now] of [
    ['evolutions', IDS.evolutions, Object.keys(C.evolutions)],
    ['passives', IDS.passives, Object.keys(C.passives)],
    ['enemies', IDS.enemies, Object.keys(C.enemies)],
    ['bosses', IDS.bosses, bosses],
    ['achievements', IDS.achievements, C.achievements.map((a) => a.id)],
    ['missions', IDS.missions, C.missions.pool.map((m) => m.id)],
  ]) {
    assert.ok(isSubset(list, now), label + ': ' + list.filter((id) => !now.includes(id)).join(', '));
  }
  // CLAUDE.md: a Play product is never deleted or renamed – an open purchase would neither be credited nor closed
  for (const [id, type] of Object.entries(IDS.products)) assert.equal(C.products[id] && C.products[id].type, type, 'Play product ' + id);
  assert.equal(C.pass.tiers, IDS.passTiers, 'pass tiers (claimed tiers are numbers)');
  assert.ok(C.heat.max >= IDS.heatMax);
  const dp = P.defaultProfile(0);
  assert.ok(startsWith(Object.keys(dp), IDS.profileKeys), 'profile fields: those of 2.0.4 in their place, new ones appended');
  assert.deepEqual(Object.keys(dp).slice(IDS.profileKeys.length), ['mastery', 'weekly', 'relics', 'abyss'], 'what 2.1 and 2.2 add');
  assert.ok(isSubset(IDS.settingsKeys, Object.keys(P.DEFAULT_SETTINGS)), 'settings');
  assert.ok(isSubset(IDS.statKeys, Object.keys(dp.stats)), 'stats');
  assert.ok(isSubset(IDS.bestKeys, Object.keys(dp.best)), 'records');
  assert.ok(isSubset(IDS.zoneBestKeys, Object.keys(dp.zoneBest[0])), 'zone records');
  assert.ok(isSubset(IDS.hintIds, P.HINT_IDS), 'hints');
});

test('saves 2.0.4: every 2.0.4 storage key is still read, and the app is the same app', () => {
  const found = new Set();
  const walk = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const f = join(dir, e.name);
      if (e.isDirectory()) walk(f);
      else if (e.name.endsWith('.js')) for (const m of readFileSync(f, 'utf8').matchAll(/['"`](voidrunners\.[A-Za-z]+)['"`]/g)) found.add(m[1]);
    }
  };
  walk(join(ROOT, 'src'));
  for (const k of IDS.storageKeys) assert.ok(found.has(k), k);
  // same app id and WebView origin = the same localStorage after the update
  const cap = JSON.parse(readFileSync(join(ROOT, 'capacitor.config.json'), 'utf8'));
  assert.equal(cap.appId, IDS.capacitor.appId);
  assert.deepEqual(cap.server, IDS.capacitor.server);
  assert.deepEqual(cap.android, IDS.capacitor.android);
  const gradle = readFileSync(join(ROOT, 'android', 'app', 'build.gradle'), 'utf8');
  assert.equal((gradle.match(/applicationId\s+"([^"]+)"/) || [])[1], IDS.androidApplicationId);
  assert.ok(Number((gradle.match(/versionCode\s+(\d+)/) || [])[1]) >= IDS.androidVersionCode, 'versionCode never goes back');
});

for (const name of CAREERS) {
  test(`saves 2.0.4: ${name} – the update to 2.1 keeps everything and starts the mastery`, () => {
    const fx = fixture(name);
    const old = JSON.parse(fx.storage[KEY]);
    const now = fx.now + HOUR;
    const { backend, res, p, errors } = open(fx.storage, now);
    assert.equal(res.source, 'main');
    assert.equal(res.migratedFrom, 3);
    assert.equal(res.error, null);
    assert.deepEqual(errors, []);
    assert.equal(p.version, P.PROFILE_VERSION, '3 → 4 → 5 in one load');
    assert.equal(backend.getItem(KEY + '.bak'), fx.storage[KEY], 'the backup is the untouched 2.0.4 save');
    // nothing of 2.0.4 moves: credits, shop, Kernboost, abilities, runners, weapons, zones, records, stats,
    // settings, daily, login, missions, mining, collection, achievements, pass, skins, purchases, ads, badges
    assert.deepEqual(without21(p), without21(old), 'every field of 2.0.4, value by value');
    // 2.1 (user decision 04.12.2026): landscape is the default – the 2.0.4 save stored 'portrait' (chosen or not)
    // and opens once in landscape; the mark keeps a later choice of portrait
    assert.equal(old.settings.orientation, 'portrait');
    assert.deepEqual([p.settings.orientation, p.settings.landscapeDefault], ['landscape', true]);
    assert.equal(p.credits, fx.expect.credits);
    assert.equal(p.stats.runs, fx.expect.runs);
    assert.equal(p.lastSeenAt, now, 'only the clock follows the load');
    assert.equal(overclockUnlocked(p), old.overclockOpen === true, 'Kernboost exactly as open as before');
    // the mastery starts with what the save proves; the weekly challenge starts empty
    assert.deepEqual(p.mastery, seedOf(old));
    assert.ok(Object.values(p.mastery.weapons).some((xp) => xp > 0) && p.mastery.runners.vex === CONFIG.mastery.seed.runner, 'a played save starts with something');
    assert.deepEqual(p.weekly, EMPTY_WEEKLY);
    // 2.2: no relic chosen, none won
    assert.deepEqual(p.relics, { selected: null, wins: {} });
    // 2.2 A: no abyss run, the tile not chosen – but a save that beat TEMPEST has the abyss at once (A-BAUPLAN 1a)
    assert.deepEqual([p.abyss, p.selected.abyss], [{ best: 0, time: 0, runs: 0, exits: 0 }, false]);
    assert.equal(menuModel(p, now).abyss !== null, old.zoneBest[3].cleared === true, 'the tile exactly when TEMPEST was beaten');
    // every screen can show it
    assert.doesNotThrow(() => {
      menuModel(p, now);
      shopModel(p, null, now);
      dailyModel(p, now);
      missionsModel(p, now);
      loginModel(p, now);
      achievementsView(p);
      collectionView(p);
      passView(p, now);
      skinsView(p, now);
      computeMetaBonuses(p);
    });
  });

  test(`saves 2.0.4: ${name} – saving again changes nothing, the mastery is not started twice`, () => {
    const fx = fixture(name);
    const now = fx.now + HOUR;
    const a = open(fx.storage, now);
    assert.equal(a.store.save(a.p), true);
    const written = a.backend.getItem(KEY);
    const b = open(Object.fromEntries(a.backend.map), now);
    assert.equal(b.res.source, 'main');
    assert.equal(b.res.migratedFrom, null, 'already the current version');
    assert.deepEqual(b.p, a.p);
    assert.equal(b.store.save(b.p), true);
    assert.equal(b.backend.getItem(KEY), written, 'byte-identical on the second save');
  });
}

test('saves 2.0.4: the three careers start at different mastery levels – the start value follows the save, not a flat gift', () => {
  const seeds = CAREERS.map((name) => open(fixture(name).storage, fixture(name).now + HOUR).p.mastery);
  const [fresh, mid, late] = seeds;
  assert.deepEqual(fresh.runners, { vex: 100, nova: 0, krait: 0 });
  assert.deepEqual(mid.runners, { vex: 100, nova: 100, krait: 0 });
  assert.deepEqual(late.runners, { vex: 100, nova: 100, krait: 100 });
  assert.ok(Object.values(fresh.weapons).every((xp) => xp === 0 || xp === 100) && Object.values(fresh.weapons).includes(0), 'fresh: the weapons of one run, none evolved');
  assert.ok(Object.values(late.weapons).every((xp) => xp === 400), 'late: every weapon evolved once');
});

test('saves 2.0.4: a late 2.0.4 profile plays on in 2.1 (a real run, booked and saved)', () => {
  const fx = fixture('late.json');
  const now = fx.now + HOUR;
  const { store, p, backend } = open(fx.storage, now);
  const w = G.createWorld({ seed: 'saves-204-late', characterId: p.selected.character, zoneIndex: p.selected.zone, heat: p.heat, meta: computeMetaBonuses(p), runId: 'saves-204-late-1', lockedAbilities: runLockedAbilities(p, false), view: { w: 400, h: 866 } });
  w.bot = { extractAt: 1, extractFinal: true, abilities: true };
  const input = { mx: 0, my: 0, ab: 0 };
  let guard = 0;
  while (w.time < 30) {
    if (w.state === 'levelup') {
      if (++guard > 200) break;
      G.applyChoice(w, G.botChoose(w));
      continue;
    }
    if (w.state === 'portal') {
      if (++guard > 5) break;
      G.chooseExtraction(w, G.botPortal(w));
      continue;
    }
    guard = 0;
    if (w.state !== 'playing') break;
    G.botInput(w, input);
    G.stepWorld(w, 1 / 60, input);
    w.events.clear();
  }
  if (w.state === 'playing') G.abandonRun(w);
  const before = { credits: p.credits, runs: p.stats.runs };
  const reward = applyRunResult(p, G.getRunSummary(w), { now, hints: false });
  assert.equal(reward.duplicate, false);
  assert.equal(p.stats.runs, before.runs + 1);
  assert.equal(p.credits, Math.min(P.MAX_CREDITS, before.credits + reward.credits + reward.boostCredits + reward.bonusCredits));
  assert.equal(store.save(p), true);
  const again = open(Object.fromEntries(backend.map), now);
  assert.deepEqual(again.p, p, 'what was booked is what is loaded');
});

test('saves 2.0.4: the way back – 2.1 → 2.0.4 → 2.1 keeps the mastery and the weekly challenge', () => {
  // rollback.json: late, opened and saved by 2.1 (version 4, mastery XP earned, a weekly tier paid), then opened
  // by 2.0.4, one 2.0.4 run, saved by 2.0.4. 2.0.4 reads version 4 as "future" and keeps what it does not know.
  const fx = fixture('rollback.json');
  const e = fx.expect;
  const written = JSON.parse(fx.storage[KEY]);
  assert.equal(written.version, 4, '2.0.4 keeps the newer version number');
  assert.deepEqual(written.mastery, e.mastery, '2.0.4 wrote the mastery block back untouched');
  assert.deepEqual(written.weekly, e.weekly, '2.0.4 wrote the weekly block back untouched');
  assert.equal(e.creditsAfterRollbackRun, e.v4Credits + e.rollbackRunCredits, 'the 2.0.4 run was booked');
  const { res, p, errors } = open(fx.storage, fx.now + HOUR);
  assert.equal(res.source, 'main');
  assert.equal(res.migratedFrom, 4, 'a 2.1 save (version 4, kept by 2.0.4): only the empty step 4 → 5 runs – the step 3 → 4 does not run again');
  assert.deepEqual(errors, []);
  assert.equal(p.version, P.PROFILE_VERSION);
  assert.equal(p.credits, e.creditsAfterRollbackRun, 'credits of both versions');
  assert.equal(p.stats.runs, e.runsAfter);
  // the mastery is the earned one, not the start value again
  assert.deepEqual(p.mastery, e.mastery);
  assert.notDeepEqual(p.mastery, e.seeded);
  assert.ok(p.mastery.runners.vex > e.seeded.runners.vex && p.mastery.weapons.plasma > e.seeded.weapons.plasma);
  // the weekly tier paid before the way back is still paid: nothing to earn twice
  assert.deepEqual(p.weekly, e.weekly);
  assert.equal(p.weekly.weeks['2026-12-07'].tier, 2);
  assert.equal(p.weekly.lastRewardWeek, '2026-12-07');
  assert.equal(overclockUnlocked(p), true);

  // Without the version step 2.0.4 would have treated the save as its own and dropped both blocks – what the
  // step is for. Shown with this build's own normalisation: an unknown block survives only in a "future" save.
  const asOwn = P.normalizeProfile({ ...clone(written), version: P.PROFILE_VERSION, later: { kept: true } }, { now: fx.now });
  const asFuture = P.normalizeProfile({ ...clone(written), version: P.PROFILE_VERSION + 1, later: { kept: true } }, { now: fx.now });
  assert.equal(asOwn.later, undefined);
  assert.deepEqual(asFuture.later, { kept: true });
});

test('saves 2.0.4: damaged data – the backup, then the defaults; never a throw, never a lost credit', () => {
  const late = fixture('late.json');
  const now = late.now + HOUR;
  const main = late.storage[KEY];
  const seed = seedOf(JSON.parse(main));
  // the main key cut by an interrupted write: the 2.0.4 backup is migrated instead
  for (let cut = 0; cut < main.length; cut += 97) {
    const r = open({ [KEY]: main.slice(0, cut), [KEY + '.bak']: late.storage[KEY + '.bak'] }, now);
    assert.equal(r.res.source, 'backup', 'cut ' + cut);
    assert.equal(r.p.credits, late.expect.credits, 'cut ' + cut);
    assert.deepEqual(r.p.mastery, seed, 'cut ' + cut);
  }
  // both broken: a fresh profile, nothing thrown
  const both = open({ [KEY]: main.slice(0, 500), [KEY + '.bak']: main.slice(0, 900) }, now);
  assert.equal(both.res.source, 'new');
  assert.equal(both.p.version, P.PROFILE_VERSION);
  assert.deepEqual(both.p.mastery, P.defaultProfile(0).mastery);
  // a version-3 save whose collection and runners are broken: the rest stays, the mastery starts at 0
  const bad = clone(JSON.parse(main));
  Object.assign(bad, { collection: 'x', characters: 7, stats: null });
  const r = open({ [KEY]: JSON.stringify(bad) }, now);
  assert.equal(r.res.source, 'main');
  assert.equal(r.p.credits, late.expect.credits);
  assert.deepEqual(r.p.mastery, P.defaultProfile(0).mastery);
  // a save of this version with broken 2.1 blocks: their defaults, everything else untouched
  const v4 = clone(open(late.storage, now).p);
  for (const [mastery, weekly] of [['x', 5], [null, null], [[], []], [{ runners: 'x', weapons: [1] }, { weeks: { '2026-12-07': 'x' }, tierWeeks: 'abc' }]]) {
    const doc = { ...clone(v4), mastery, weekly };
    assert.doesNotThrow(() => {
      const o = open({ [KEY]: JSON.stringify(doc) }, now);
      assert.equal(o.p.credits, late.expect.credits);
      assert.deepEqual(o.p.mastery, P.defaultProfile(0).mastery);
      assert.deepEqual(o.p.weekly, EMPTY_WEEKLY);
      assert.deepEqual(without21(o.p), without21(v4));
    });
  }
});
