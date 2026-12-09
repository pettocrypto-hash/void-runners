// Save compatibility with REAL 1.1.2 saves (2.0 Phase 9, ARCHITECTURE §26). The fixtures in
// tests/fixtures/saves/ come from tools/make-save-fixtures.mjs: careers played with the 1.1.2 code of
// commit 14f670b (its simulation, bot, shop, pass, login, mining and daily) and written by its own
// storage – exactly what a player of the closed test has on the phone. Covered: the update to 2.0
// (profile version 2 → 3; since 2.1 on to 4, which also starts the mastery), the ids and keys 1.1.2 used, the app identity (same app id, same WebView
// origin = same localStorage), a re-save, a pending death from 1.1.2, damaged data and the way back
// (2.0 → 1.1.2 → 2.0).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CONFIG } from '../src/config.js';
import * as P from '../src/meta/profile.js';
import { applyRunResult } from '../src/meta/progression.js';
import { canBuyOverclock, computeMetaBonuses, lockedAbilities, overclockUnlocked } from '../src/meta/shop.js';
import { dailyModel, loginModel, menuModel, missionsModel, shopModel } from '../src/meta/views.js';
import { achievementsView } from '../src/meta/achievements.js';
import { collectionView } from '../src/meta/collection.js';
import { passView } from '../src/meta/battlepass.js';
import { SKIN_IDS, skinsView } from '../src/meta/cosmetics.js';
import * as G from '../src/game/index.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const DIR = join(ROOT, 'tests', 'fixtures', 'saves');
const fixture = (name) => JSON.parse(readFileSync(join(DIR, name), 'utf8'));
const IDS = fixture('ids-1.1.2.json');
const CAREERS = ['fresh.json', 'mid.json', 'late.json'];
const KEY = P.SAVE_KEY;
const HOUR = 3600000;
const clone = (v) => JSON.parse(JSON.stringify(v));

function backendOf(storage) {
  const m = new Map(Object.entries(storage || {}));
  return {
    map: m,
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
  };
}

/** Opens storage the way 2.0 starts after the update (one hour after the fixture's last 1.1.2 write). */
function open(storage, now) {
  const backend = backendOf(storage);
  const errors = [];
  const store = P.createProfileStorage({ backend, now: () => now, onError: (e) => errors.push(e) });
  const res = store.load();
  return { backend, store, res, p: res.data, errors };
}

const isSubset = (small, big) => small.every((id) => big.includes(id));
const startsWith = (big, small) => small.every((id, i) => big[i] === id);

// ---------------------------------------------------------------------------------------------

test('saves: the fixtures are real 1.1.2 saves (version 2, written by commit 14f670b)', () => {
  for (const name of [...CAREERS, 'corrupt.json', 'rollback.json']) {
    const fx = fixture(name);
    assert.equal(fx.version, '1.1.2', name);
    assert.equal(fx.commit, '14f670b', name);
    assert.ok(typeof fx.storage[KEY] === 'string', name + ': main key');
    assert.ok(typeof fx.storage[KEY + '.bak'] === 'string', name + ': 1.1.2 keeps a backup');
  }
  for (const name of CAREERS) assert.equal(JSON.parse(fixture(name).storage[KEY]).version, 2, name);
  const late = JSON.parse(fixture('late.json').storage[KEY]);
  assert.ok(late.pass.premium && late.purchases.passSeasons.length > 0, 'late: premium pass bought');
  assert.ok(late.cosmetics.owned.length > 3 && late.overclock > 0 && late.heat >= 8, 'late: skins, Kernboost, high heat');
  assert.ok(late.zoneBest[2].cleared, 'late: zone 3 cleared');
  assert.equal(IDS.version, '1.1.2');
});

test('saves: no 1.1.2 id renamed, no list shortened', () => {
  const C = CONFIG;
  for (const [id, max] of Object.entries(IDS.upgrades)) {
    assert.ok(C.shop.upgrades[id], 'upgrade ' + id);
    assert.ok(C.shop.upgrades[id].maxLevel >= max, 'upgrade ' + id + ': max level not lowered');
  }
  // the one deliberate exception (user decision 02.12.2026): Kernboost capped at 25 (was 100) – a save
  // with more levels gets what they cost back as credits (tests/credit-packs.test.mjs)
  assert.equal(C.shop.overclock.maxLevel, 25, 'Kernboost capped at 25');
  assert.ok(IDS.overclockMax >= 25);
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
  assert.deepEqual(
    Object.fromEntries(Object.keys(IDS.products).map((id) => [id, C.products[id] && C.products[id].type])),
    IDS.products,
    'Play products: same ids and kinds (a bought noads / starter / pass is restored by its id)',
  );
  assert.equal(C.pass.tiers, IDS.passTiers, 'pass tiers (claimed tiers are numbers)');
  assert.ok(C.heat.max >= IDS.heatMax);
  const dp = P.defaultProfile(0);
  assert.ok(isSubset(IDS.profileKeys, Object.keys(dp)), 'profile fields');
  assert.ok(isSubset(IDS.settingsKeys, Object.keys(P.DEFAULT_SETTINGS)), 'settings');
  assert.ok(isSubset(IDS.statKeys, Object.keys(dp.stats)), 'stats');
  assert.ok(isSubset(IDS.bestKeys, Object.keys(dp.best)), 'records');
  assert.ok(isSubset(IDS.zoneBestKeys, Object.keys(dp.zoneBest[0])), 'zone records');
  assert.ok(isSubset(IDS.hintIds, P.HINT_IDS), 'hints');
});

test('saves: every 1.1.2 storage key is still read by 2.0', () => {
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
  const main = readFileSync(join(ROOT, 'src', 'main.js'), 'utf8');
  assert.match(main, /PENDING_DEATH_KEY = 'voidrunners\.pendingDeath'/);
  // 2.0.1 adds the build and the time of the death (the global leaderboard judges the run by them);
  // 1.1.2 reads only rec.summary, so its format stays the core of the record
  assert.match(main, /JSON\.stringify\(\{ summary(, version: CONFIG\.version, at: Date\.now\(\))? \}\)/, 'pending death: the 1.1.2 format { summary }');
});

test('saves: same app, same WebView origin (localStorage is not lost by the update)', () => {
  const cap = JSON.parse(readFileSync(join(ROOT, 'capacitor.config.json'), 'utf8'));
  assert.equal(cap.appId, IDS.capacitor.appId);
  assert.equal(cap.appId, 'io.github.pettocrypto_hash.voidrunners');
  // server.hostname / androidScheme / url would move the WebView to another origin: an empty localStorage
  assert.deepEqual(cap.server, IDS.capacitor.server);
  assert.equal(cap.server, undefined, 'Capacitor default origin https://localhost, as in 1.1.2');
  assert.deepEqual(cap.android, IDS.capacitor.android);
  assert.equal(cap.webDir, IDS.capacitor.webDir);
  const gradle = readFileSync(join(ROOT, 'android', 'app', 'build.gradle'), 'utf8');
  assert.equal((gradle.match(/applicationId\s+"([^"]+)"/) || [])[1], IDS.androidApplicationId);
  assert.ok(Number((gradle.match(/versionCode\s+(\d+)/) || [])[1]) >= IDS.androidVersionCode, 'versionCode never goes back');
  const release = (gradle.match(/buildTypes\s*\{[\s\S]*?release\s*\{([\s\S]*?)\n {8}\}/) || [])[1];
  assert.ok(typeof release === 'string' && !/applicationIdSuffix/.test(release), 'the release build is the Play app itself (".dev" only in debug)');
});

for (const name of CAREERS) {
  test(`saves: ${name} – the update to 2.0 keeps everything`, () => {
    const fx = fixture(name);
    const old = JSON.parse(fx.storage[KEY]);
    const e = fx.expect;
    const now = fx.now + HOUR;
    const { backend, res, p, errors } = open(fx.storage, now);
    assert.equal(res.source, 'main');
    assert.equal(res.migratedFrom, 2);
    assert.equal(res.error, null);
    assert.deepEqual(errors, []);
    assert.equal(p.version, P.PROFILE_VERSION, '2 → 3 → 4 → 5 in one load');
    assert.equal(backend.getItem(KEY + '.bak'), fx.storage[KEY], 'the backup is the untouched 1.1.2 save');
    // money, progress, purchases
    assert.equal(p.credits, e.credits);
    assert.equal(p.heat, e.heat);
    assert.equal(p.bestHeat, e.bestHeat);
    assert.equal(p.overclock, e.overclock);
    // Kernboost stays open for a 1.1.2 player who had it (user decision 02.12.2026): the 16 upgrades of
    // 1.1.2 at max – the three new upgrades of 2.0 do not lock it again
    const had = P.UPGRADES_112.every((id) => e.upgrades[id] >= CONFIG.shop.upgrades[id].maxLevel);
    assert.equal(p.overclockOpen, had, 'Kernboost open exactly when it was open in 1.1.2');
    assert.equal(overclockUnlocked(p), had);
    if (had) assert.notEqual(canBuyOverclock(p).reason, 'locked');
    for (const id of Object.keys(e.upgrades)) assert.equal(p.upgrades[id], e.upgrades[id], 'upgrade ' + id);
    for (const id of Object.keys(p.upgrades)) if (!(id in e.upgrades)) assert.equal(p.upgrades[id], 0, 'new upgrade ' + id);
    assert.deepEqual(p.characters, e.characters);
    assert.deepEqual(p.weapons, e.weapons);
    assert.deepEqual(p.selected, { ...e.selected, abyss: false }, '2.2 A: + the abyss tile, not chosen');
    assert.deepEqual(p.abyss, { best: 0, time: 0, runs: 0, exits: 0 }, '2.2 A: no abyss run yet');
    assert.deepEqual(p.purchases, { ...e.purchases, tx: [] }, 'purchases kept; 2.0 adds the credited credit-pack tokens (none yet)');
    assert.deepEqual(p.pass, e.pass);
    assert.deepEqual(p.cosmetics, e.cosmetics);
    assert.equal(p.name, e.name);
    // zones: the 1.1.2 records stay, a cleared zone 3 opens ION-STURM
    assert.equal(p.zonesUnlocked, e.zone3Cleared ? 4 : e.zonesUnlocked);
    assert.equal(p.zoneBest.length, CONFIG.zones.length);
    old.zoneBest.forEach((z, i) => assert.deepEqual(p.zoneBest[i], { ...z, extractions: 0, extractHeat: 0 }, 'zone ' + (i + 1)));
    // records and stats: old values unchanged, new counters start at 0
    assert.deepEqual(p.best, e.best);
    for (const k of Object.keys(e.stats)) assert.equal(p.stats[k], e.stats[k], 'stat ' + k);
    for (const k of ['novaUses', 'dashUses', 'stormUses']) assert.equal(p.stats[k], 0, 'new stat ' + k);
    // settings: old ones unchanged, the 2.0 ones at their defaults
    for (const k of Object.keys(e.settings)) assert.equal(p.settings[k], e.settings[k], 'setting ' + k);
    assert.deepEqual([p.settings.autoAbility, p.settings.musicVol, p.settings.sfxVol, p.settings.quality], [false, 1, 1, 'auto']);
    // 2.0 blocks: every special ability at the free level 1, unlocked by the zone bosses this player has beaten
    assert.deepEqual(p.abilities, Object.fromEntries(CONFIG.abilities.order.map((id) => [id, 1])));
    const beaten = CONFIG.abilities.order.filter((id) => old.zoneBest[CONFIG.abilities[id].unlockZone] && old.zoneBest[CONFIG.abilities[id].unlockZone].cleared === true);
    assert.deepEqual(lockedAbilities(p), CONFIG.abilities.order.filter((id) => !beaten.includes(id)), 'what the 1.1.2 player already earned is unlocked');
    // the stage-3 blocks of 1.1.2
    assert.deepEqual(Object.keys(p.achievements).sort(), [...e.achievementsUnlocked].sort());
    for (const id of e.achievementsUnlocked) assert.equal(p.achievements[id], old.achievements[id], 'achievement ' + id);
    assert.deepEqual(Object.keys(p.daily.boards).sort(), [...e.dailyDays].sort(), 'daily days (2.0 lists the newest first, same data)');
    assert.deepEqual(p.daily, old.daily);
    assert.deepEqual(p.login, old.login);
    assert.equal(p.login.claims, e.loginClaims);
    assert.deepEqual(p.missions, old.missions);
    assert.equal(p.mining.lastAt, old.mining.lastAt, 'mining keeps running from its last claim');
    assert.deepEqual(p.hints, old.hints);
    assert.deepEqual(p.ads, old.ads);
    assert.deepEqual(p.seen, old.seen);
    assert.equal(p.createdAt, old.createdAt);
    // 2.0 audit: the ring of booked runs starts with the run 1.1.2 booked last – it stays refused
    assert.equal(p.lastRunId, old.lastRunId);
    assert.deepEqual(p.recentRunIds, [old.lastRunId]);
    for (const cat of Object.keys(old.collection)) assert.deepEqual(p.collection[cat], old.collection[cat], 'collection ' + cat);
    assert.deepEqual(p.collection.abilities, {});
    // 2.1 (step 3 → 4): the mastery starts with what the save proves – weapons of the collection book 100 XP,
    // evolved ones 400 XP, owned runners 100 XP; the weekly challenge starts empty
    const S = CONFIG.mastery.seed;
    for (const id of Object.keys(CONFIG.weapons)) {
      const evolved = Object.keys(CONFIG.evolutions).some((e) => CONFIG.evolutions[e].weapon === id && old.collection.evolutions[e] === true);
      assert.equal(p.mastery.weapons[id], evolved ? S.evolved : old.collection.weapons[id] === true ? S.weapon : 0, 'mastery of ' + id);
    }
    for (const id of Object.keys(CONFIG.characters)) assert.equal(p.mastery.runners[id], e.characters.includes(id) ? S.runner : 0, 'mastery of ' + id);
    assert.ok(Object.values(p.mastery.weapons).some((xp) => xp > 0), 'every career has used a weapon');
    assert.deepEqual(p.weekly, { lastRewardWeek: null, tierWeeks: [0, 0, 0], weeks: {} });
    // every screen of 2.0 can show it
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

  test(`saves: ${name} – saving again changes nothing`, () => {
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

test('saves: a late 1.1.2 profile plays on in 2.0 (a real run, booked and saved)', () => {
  const fx = fixture('late.json');
  const now = fx.now + HOUR;
  const { store, p, backend } = open(fx.storage, now);
  assert.equal(p.zonesUnlocked, 4);
  const w = G.createWorld({ seed: 'saves-late', characterId: p.selected.character, zoneIndex: 3, heat: p.heat, meta: computeMetaBonuses(p), runId: 'saves-late-1', view: { w: 400, h: 866 } });
  w.bot = { extractAt: 1, extractFinal: true, abilities: true };
  const input = { mx: 0, my: 0 };
  let guard = 0;
  while (w.time < 40) {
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
  assert.ok(reward.credits > 0, 'the run paid credits');
  assert.equal(p.credits, Math.min(P.MAX_CREDITS, before.credits + reward.credits));
  assert.equal(p.stats.runs, before.runs + 1);
  assert.equal(store.save(p), true);
  const again = open(Object.fromEntries(backend.map), now);
  assert.equal(again.p.credits, p.credits);
  assert.equal(again.p.stats.runs, before.runs + 1);
});

test('saves: a death 1.1.2 left pending (revive video open) is credited once by 2.0', () => {
  const fx = fixture('late.json');
  const now = fx.now + HOUR;
  const rec = JSON.parse(fx.storage['voidrunners.pendingDeath']);
  assert.ok(rec && rec.summary && rec.summary.runId === fx.pendingDeath.runId, 'the 1.1.2 record { summary }');
  assert.equal(rec.summary.outcome, 'dead');
  const { p } = open(fx.storage, now);
  const before = { credits: p.credits, runs: p.stats.runs, deaths: p.stats.deaths, kills: p.stats.kills };
  // what main.js creditPendingDeath() does with it
  const reward = applyRunResult(p, rec.summary, { now, hints: false });
  assert.equal(reward.duplicate, false);
  assert.ok(reward.credits > 0, 'a death keeps a share of its credits');
  assert.equal(p.credits, before.credits + reward.credits);
  assert.equal(p.stats.runs, before.runs + 1);
  assert.equal(p.stats.deaths, before.deaths + 1);
  assert.equal(p.stats.kills, before.kills + rec.summary.kills);
  assert.equal(p.lastRunId, rec.summary.runId);
  // a second start (the key could not be removed) books nothing twice
  const credits = p.credits;
  const twice = applyRunResult(p, rec.summary, { now: now + 1000, hints: false });
  assert.equal(twice.duplicate, true);
  assert.equal(p.credits, credits);
  assert.equal(p.stats.runs, before.runs + 1);
});

test('saves: the way back – 2.0 → 1.1.2 → 2.0 keeps the 2.0 progress', () => {
  // rollback.json: late, opened and saved by 2.0 (version 3, 2.0 values set), then opened by 1.1.2,
  // one 1.1.2 run, saved by 1.1.2. 1.1.2 reads version 3 as "future" and keeps what it does not know.
  const fx = fixture('rollback.json');
  const e = fx.expect;
  const written = JSON.parse(fx.storage[KEY]);
  assert.equal(written.version, 3, '1.1.2 keeps the newer version number');
  assert.equal(e.creditsAfterRollbackRun, e.v3Credits + e.rollbackRunCredits, 'the 1.1.2 run was booked');
  const { res, p, errors } = open(fx.storage, fx.now + HOUR);
  assert.equal(res.source, 'main');
  assert.equal(res.migratedFrom, 3, 'a 2.0 save (version 3, kept by 1.1.2): one step behind since 2.1, two since 2.2');
  assert.deepEqual(errors, []);
  assert.equal(p.version, P.PROFILE_VERSION);
  assert.equal(p.credits, e.creditsAfterRollbackRun, 'credits of both versions');
  assert.equal(p.stats.runs, e.runsAfter);
  assert.deepEqual(p.abilities, e.abilities);
  assert.equal(p.overclockOpen, true, 'the Kernboost unlock 2.0 recorded survives 1.1.2');
  assert.equal(overclockUnlocked(p), true);
  for (const [k, v] of Object.entries(e.settings)) assert.equal(p.settings[k], v, 'setting ' + k);
  assert.equal(p.settings.quality, 'medium');
  for (const [k, v] of Object.entries(e.upgrades)) assert.equal(p.upgrades[k], Math.min(v, CONFIG.shop.upgrades[k].maxLevel), 'upgrade ' + k);
  assert.ok(isSubset(e.skinsOwned, p.cosmetics.owned), '2.0 skins stay owned');
  for (const id of e.achievements) assert.ok(p.achievements[id] >= 1, 'achievement ' + id);
  assert.deepEqual(p.collection.abilities, e.collectionAbilities);
  assert.equal(p.stats.novaUses, e.novaUses);
  assert.deepEqual(p.zoneBest[3], e.zone4, 'the ION-STURM record');
  assert.equal(p.zonesUnlocked, e.zonesUnlocked, 'ION-STURM open again (1.1.2 cut it to 3, the zone-3 clear reopens it)');
  // Known and accepted: 1.1.2 resets three things it cannot show. None of them pays or unlocks anything.
  assert.equal(written.cosmetics.selected, 'default');
  assert.equal(p.cosmetics.selected, 'default', 'the worn 2.0 skin → standard (still owned, one tap to wear it again)');
  assert.notEqual(p.selected.zone, e.selectedZone, 'the picked ION-STURM → zone 3 (1.1.2 has 3 zones)');
  assert.equal(p.selected.zone, 2);
  assert.deepEqual([p.zoneBest[0].extractions, p.zoneBest[0].extractHeat], [0, 0], 'zone 1–3 extraction counters (no achievement reads them)');
  assert.ok(e.zone1Extractions.extractions > 0, 'they were set before the way back');
});

test('saves: damaged data – the backup, then the defaults; never a throw', () => {
  const fx = fixture('corrupt.json');
  const now = fx.now + HOUR;
  const e = fx.expect;
  // the main key was cut by an interrupted write, 1.1.2's backup is intact
  const a = open(fx.storage, now);
  assert.equal(a.res.source, 'backup');
  assert.equal(a.p.version, P.PROFILE_VERSION);
  assert.equal(a.p.credits, e.credits);
  assert.deepEqual(a.p.upgrades.hp, e.upgrades.hp);
  assert.equal(a.p.stats.runs, e.stats.runs);
  assert.equal(a.backend.getItem(KEY + '.corrupt'), fx.storage[KEY], 'the broken text is kept for diagnosis');
  assert.equal(JSON.parse(a.backend.getItem(KEY)).credits, e.credits, 'the recovered state is written back right away');

  // the late save cut at many places: always the backup, always the same credits
  const late = fixture('late.json');
  const main = late.storage[KEY];
  for (let cut = 0; cut < main.length; cut += 61) {
    const r = open({ [KEY]: main.slice(0, cut), [KEY + '.bak']: late.storage[KEY + '.bak'] }, now);
    assert.equal(r.res.source, 'backup', 'cut ' + cut);
    assert.equal(r.p.credits, late.expect.credits, 'cut ' + cut);
  }
  // both broken: a fresh profile, nothing thrown
  const both = open({ [KEY]: main.slice(0, 500), [KEY + '.bak']: main.slice(0, 900) }, now);
  assert.equal(both.res.source, 'new');
  assert.equal(both.p.version, P.PROFILE_VERSION);
  assert.equal(both.p.credits, 0);
  // valid JSON but not a profile → the backup
  for (const text of ['null', '[]', '"save"', '42', 'true']) {
    const r = open({ [KEY]: text, [KEY + '.bak']: late.storage[KEY + '.bak'] }, now);
    assert.equal(r.res.source, 'backup', text);
    assert.equal(r.p.credits, late.expect.credits, text);
  }
  // a profile with wrong types: what is broken gets its default, the rest stays
  const bad = clone(JSON.parse(main));
  Object.assign(bad, { upgrades: 'x', stats: null, zoneBest: {}, settings: [], cosmetics: 5, pass: 'p', abilities: { nova: 'max', dash: -4, storm: 99 } });
  const r = open({ [KEY]: JSON.stringify(bad) }, now);
  assert.equal(r.res.source, 'main');
  assert.equal(r.p.credits, late.expect.credits);
  assert.deepEqual(r.p.characters, late.expect.characters);
  assert.equal(r.p.upgrades.hp, 0);
  assert.equal(r.p.stats.runs, 0);
  assert.equal(r.p.cosmetics.selected, 'default');
  assert.deepEqual(r.p.settings, { ...P.DEFAULT_SETTINGS });
  assert.deepEqual(r.p.abilities, { nova: 1, dash: 1, storm: CONFIG.abilities.maxLevel });
  for (const [k, v] of [['credits', 1e30], ['credits', -5], ['credits', 'abc'], ['version', '2'], ['version', -1], ['heat', 1e9]]) {
    const doc = clone(JSON.parse(main));
    doc[k] = v;
    assert.doesNotThrow(() => {
      const o = open({ [KEY]: JSON.stringify(doc) }, now);
      assert.equal(o.p.version, P.PROFILE_VERSION, k + '=' + v);
      assert.ok(Number.isInteger(o.p.credits) && o.p.credits >= 0 && o.p.credits <= P.MAX_CREDITS, k + '=' + v);
    });
  }
});
