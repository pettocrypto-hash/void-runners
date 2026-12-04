// Real 2.0.4 save files for the save-compatibility tests of 2.1 (tests/saves-2.0.4.test.mjs).
//
//   node tools/make-save-fixtures-2.0.4.mjs        → tests/fixtures/saves-2.0.4/*.json
//
// The sibling of tools/make-save-fixtures.mjs (1.1.2 → 2.0). Takes the 2.0.4 source straight from git
// (commit d93c3a8: the Play release 20004 of 04.12.2026 and the web demo) and plays careers with ITS code –
// the 2.0.4 simulation and bot, applyRunResult, shop, special abilities, skins, pass, login, mining and the
// daily. The saves are what a 2.0.4 player has on the phone, written through the 2.0.4 storage (main key,
// backup key). Fixtures:
//   fresh.json     first start + one run (the first death)
//   mid.json       ~3 weeks: first upgrades, a runner and an arsenal weapon bought, dailies, login days
//   late.json      months: all four zones, the whole shop, Kernboost, ability levels, premium pass with
//                  claimed tiers, skins, heat
//   rollback.json  late, migrated by THIS build to v4 (mastery XP earned, a weekly tier paid), then opened by
//                  2.0.4, one more 2.0.4 run, saved by 2.0.4 – an app rollback, or an old web-demo tab
//   ids.json       what 2.1 must keep: the 2.0.4 storage keys, config ids (upgrades with max level, runners,
//                  weapons, zones, skins, products, achievements, abilities …), the profile's fields, the app id
// Each file: { about, version: '2.0.4', commit, now, storage: { key: string }, expect: {…} }.
// The generator itself checks that 2.0.4 neither throws on the v4 save nor touches its 2.1 blocks.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';

const COMMIT = 'd93c3a8';
const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const outDir = join(root, 'tests', 'fixtures', 'saves-2.0.4');
const tmp = mkdtempSync(join(tmpdir(), 'vr-204-'));
try {
  // relative names with cwd: GNU tar reads "C:…" as a remote host
  execFileSync('git', ['-C', root, 'archive', '-o', join(tmp, 'old.tar'), COMMIT, 'src']);
  execFileSync('tar', ['-xf', 'old.tar'], { cwd: tmp });
} catch (err) {
  console.error('could not extract 2.0.4 from git:', err.message);
  process.exit(1);
}
const oldUrl = (p) => pathToFileURL(join(tmp, 'src', p)).href;
const newUrl = (p) => pathToFileURL(join(root, 'src', p)).href;

const O = {
  config: (await import(oldUrl('config.js'))).CONFIG,
  game: await import(oldUrl('game/index.js')),
  profile: await import(oldUrl('meta/profile.js')),
  progression: await import(oldUrl('meta/progression.js')),
  shop: await import(oldUrl('meta/shop.js')),
  cosmetics: await import(oldUrl('meta/cosmetics.js')),
  pass: await import(oldUrl('meta/battlepass.js')),
  login: await import(oldUrl('meta/login.js')),
  mining: await import(oldUrl('meta/mining.js')),
  daily: await import(oldUrl('meta/daily.js')),
};
const N = {
  profile: await import(newUrl('meta/profile.js')),
};
assert.equal(O.config.version, '2.0.4', 'the extracted source is 2.0.4');
assert.equal(O.profile.PROFILE_VERSION, 3, '2.0.4 writes profile version 3');
assert.equal(N.profile.PROFILE_VERSION, 4, 'this build writes profile version 4');

const HOUR = 3600000;
const DAY = 24 * HOUR;
const T0 = Date.UTC(2026, 11, 4, 9, 0, 0); // 2026-12-04, the day 2.0.4 went live

function memBackend(init = {}) {
  const m = new Map(Object.entries(init));
  return {
    map: m,
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
    key: (i) => [...m.keys()][i] ?? null,
    get length() {
      return m.size;
    },
  };
}

/** One run with the 2.0.4 simulation and bot (the world as main.js starts it). */
function playRun(profile, o) {
  const G = O.game;
  const daily = !!o.daily;
  const w = G.createWorld({
    seed: o.seed,
    characterId: o.characterId,
    zoneIndex: o.zoneIndex,
    heat: daily ? 0 : o.heat,
    meta: daily ? null : O.shop.computeMetaBonuses(profile),
    runId: o.runId,
    daily,
    lockedAbilities: O.shop.runLockedAbilities(profile, daily),
    view: { w: 400, h: 866 },
  });
  w.bot = { extractAt: o.extractAt, extractFinal: o.extractFinal, abilities: true };
  const input = { mx: 0, my: 0, ab: 0 };
  let guard = 0;
  while (w.time < (o.maxTime || 900)) {
    if (w.state === 'levelup') {
      if (++guard > 500) break;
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
  if (w.state === 'playing') G.abandonRun(w); // still going at the cap: the bot gives up there
  return G.getRunSummary(w);
}

/** Spends credits like a player: the cheapest upgrade first, then runners, weapons, abilities, skins, Kernboost. */
function shopRound(p, opts = {}) {
  // a player saving up: nothing else is bought before the wished runner is owned
  const wish = (opts.wish || []).find((id) => !O.shop.ownsCharacter(p, id));
  if (wish) {
    if (!O.shop.canBuyCharacter(p, wish).ok) return;
    O.shop.buy(p, 'character', wish);
  }
  for (let guard = 0; guard < 400; guard++) {
    const ups = Object.keys(O.config.shop.upgrades)
      .filter((id) => O.shop.canBuyUpgrade(p, id).ok)
      .sort((a, b) => O.shop.upgradeCost(a, O.shop.upgradeLevel(p, a)) - O.shop.upgradeCost(b, O.shop.upgradeLevel(p, b)));
    if (ups.length) {
      if (!O.shop.buy(p, 'upgrade', ups[0]).ok) break;
      continue;
    }
    const ch = Object.keys(O.config.characters).find((id) => O.shop.canBuyCharacter(p, id).ok);
    if (ch) {
      O.shop.buy(p, 'character', ch);
      continue;
    }
    const wp = O.shop.arsenalWeaponIds().find((id) => O.shop.canBuyWeapon(p, id).ok);
    if (wp) {
      O.shop.buy(p, 'weapon', wp);
      continue;
    }
    const ab = O.shop.abilityIds().find((id) => O.shop.canBuyAbility(p, id).ok);
    if (ab) {
      if (!O.shop.buyAbility(p, ab).ok) break;
      continue;
    }
    if (opts.skins) {
      const sk = O.cosmetics.SKIN_IDS.find((id) => O.cosmetics.canBuySkin(p, id).ok);
      if (sk) {
        O.cosmetics.buySkin(p, sk);
        continue;
      }
    }
    if (opts.overclock && O.shop.overclockLevel(p) < opts.overclock && O.shop.canBuyOverclock(p).ok) {
      O.shop.buyOverclock(p);
      continue;
    }
    break;
  }
}

/** Claims every pass tier that can be claimed (free and, when owned, premium). */
function claimAllPass(p, now) {
  const v = O.pass.passView(p, now);
  if (!v || !Array.isArray(v.tiers)) return;
  for (const t of v.tiers) {
    for (const track of ['free', 'premium']) {
      try {
        O.pass.claimPass(p, now, t.tier, track);
      } catch {
        // not claimable
      }
    }
  }
}

/** A career of `runs` runs with the 2.0.4 code; returns { profile, backend, now }. */
function career(label, runs, opts = {}) {
  const t0 = Date.now();
  const backend = memBackend();
  let now = T0;
  const store = O.profile.createProfileStorage({ backend, now: () => now });
  const p = store.load().data;
  O.profile.setProfileName(p, opts.name || 'Runner_1234');
  let day = -1;
  for (let i = 0; i < runs; i++) {
    now += opts.stepMs || 5 * HOUR;
    const d = Math.floor((now - T0) / DAY);
    if (d !== day) {
      day = d;
      try {
        O.login.claimLogin(p, now);
      } catch {
        // already claimed
      }
      try {
        O.mining.claimMining(p, now);
      } catch {
        // nothing mined
      }
      if (opts.dailyEvery && d % opts.dailyEvery === 0) {
        const info = O.daily.dailyInfo(now);
        const s = playRun(p, { seed: info.seed, characterId: info.characterId, zoneIndex: info.zoneIndex, daily: true, runId: `${label}-d${d}`, extractAt: 2, extractFinal: true });
        O.progression.applyRunResult(p, s, { now, hints: true });
      }
    }
    const zones = O.shop.zonesUnlockedOf(p);
    const zoneIndex = opts.topZone ? zones - 1 : i % zones;
    const owned = (p.characters || ['vex']).filter((id) => O.config.characters[id]);
    const characterId = owned[i % owned.length];
    if (opts.select) {
      // what the menu does: the runner and zone picked for this run
      O.shop.selectCharacter(p, characterId);
      O.shop.selectZone(p, zoneIndex);
    }
    const policy = opts.policy ? opts.policy(i, p) : [{ extractAt: 1, extractFinal: true }, { extractAt: 2, extractFinal: true }, { extractAt: 3, extractFinal: true }, { extractAt: 0, extractFinal: true }][i % 4];
    const { heat: heatOf, ...botPolicy } = policy;
    const s = playRun(p, { seed: `${label}-${i}`, characterId, zoneIndex, heat: heatOf !== undefined ? heatOf : p.heat | 0, runId: `${label}-r${i}`, ...botPolicy });
    O.progression.applyRunResult(p, s, { now, hints: true });
    if (opts.boost) O.shop.grantCredits(p, opts.boost);
    shopRound(p, opts);
    claimAllPass(p, now);
  }
  if (opts.premium) {
    const season = O.pass.seasonInfo(now).season;
    O.pass.grantPremium(p, season, now, { source: 'purchase' });
    claimAllPass(p, now);
  }
  if (opts.skin) O.cosmetics.selectSkin(p, opts.skin(p));
  O.profile.touchProfile(p, now);
  store.save(p);
  // a second load copies the main key to the backup (what any later start of 2.0.4 does)
  O.profile.createProfileStorage({ backend, now: () => now }).load();
  const profile = JSON.parse(backend.getItem(O.profile.SAVE_KEY));
  console.log(`  (${label}: ${runs} runs in ${((Date.now() - t0) / 1000).toFixed(1)} s)`);
  return { profile, backend, now };
}

function write(name, about, c, extra = {}) {
  const storage = Object.fromEntries(c.backend.map);
  const p = c.profile;
  const expect = {
    credits: p.credits,
    runs: p.stats.runs,
    zonesUnlocked: p.zonesUnlocked,
    characters: p.characters,
    weapons: p.weapons,
    collectionWeapons: Object.keys(p.collection.weapons),
    collectionEvolutions: Object.keys(p.collection.evolutions),
  };
  const file = { about, version: '2.0.4', commit: COMMIT, now: c.now, storage, expect, ...extra };
  writeFileSync(join(outDir, name), JSON.stringify(file, null, 1) + '\n');
  console.log(`${name}: ${Object.keys(storage).join(', ')} · credits ${p.credits} · zones ${p.zonesUnlocked} · runs ${p.stats.runs} · heat ${p.heat} · weapons ${expect.collectionWeapons.length} · evolutions ${expect.collectionEvolutions.length}`);
}

mkdirSync(outDir, { recursive: true });

// fresh: the first start and the first death
const fresh = career('fresh', 1, { policy: () => ({ extractAt: 0, extractFinal: false, maxTime: 95 }) });
assert.equal(fresh.profile.version, 3);
write('fresh.json', 'First start of 2.0.4 and one run (the first death).', fresh);

// mid: about three weeks of play
const mid = career('mid', 24, { stepMs: 20 * HOUR, dailyEvery: 3, select: true, wish: ['nova'], name: 'NeonFox' });
assert.ok(mid.profile.characters.length >= 2, 'mid: a runner bought');
write('mid.json', 'About three weeks of 2.0.4: dailies, login days, first upgrades, a runner bought.', mid);

// late: months – every zone, the whole shop, Kernboost, ability levels, premium pass, skins
const late = career('late', 30, {
  stepMs: 2 * DAY,
  dailyEvery: 8,
  topZone: true,
  select: true,
  boost: 30000,
  skins: true,
  overclock: 4,
  premium: true,
  name: 'VoidVeteran',
  skin: (p) => p.cosmetics.owned[p.cosmetics.owned.length - 1],
  // a zone not cleared yet: play it at heat 0 through its boss; else one run in three through the boss at the
  // profile's heat, the others out of the third portal
  policy: (i, p) => {
    const z = O.shop.zonesUnlockedOf(p) - 1;
    const cleared = p.zoneBest[z] && p.zoneBest[z].cleared === true;
    if (!cleared) return { extractAt: 0, extractFinal: true, maxTime: 900, heat: 0 };
    return i % 3 === 2 ? { extractAt: 0, extractFinal: true, maxTime: 900 } : { extractAt: 3, extractFinal: true };
  },
});
{
  const p = late.profile;
  assert.equal(p.zonesUnlocked, 4, 'late: ION-STURM open');
  assert.ok(Object.keys(O.config.shop.upgrades).every((id) => p.upgrades[id] === O.config.shop.upgrades[id].maxLevel), 'late: the whole shop');
  assert.ok(p.overclock > 0 && p.overclockOpen === true, 'late: Kernboost');
  assert.ok(p.pass.premium && p.purchases.passSeasons.length > 0, 'late: premium pass');
  assert.ok(p.cosmetics.owned.length > 3 && p.cosmetics.selected !== 'default', 'late: skins, one worn');
  assert.ok(Object.values(p.abilities).some((l) => l > 1), 'late: ability levels bought');
  assert.equal(p.characters.length, 3, 'late: every runner');
  assert.ok(p.weapons.length >= 2, 'late: the arsenal');
  assert.ok(Object.keys(p.collection.evolutions).length >= 1, 'late: an evolution in the collection book');
}
write('late.json', 'Months of 2.0.4: every zone, the whole shop, Kernboost, ability levels, premium pass, skins.', late);

// rollback: late → this build (v4, 2.1 progress) → 2.0.4 opens it, plays one run, saves → back
{
  const backend = memBackend(Object.fromEntries(late.backend.map));
  let now = late.now + DAY;
  const v4store = N.profile.createProfileStorage({ backend, now: () => now });
  const v4 = v4store.load().data;
  assert.equal(v4.version, 4);
  const seeded = JSON.parse(JSON.stringify(v4.mastery));
  // what a 2.1 player has on top: mastery XP earned, a week played with tier 2 paid
  v4.mastery.runners.vex += 5200;
  v4.mastery.runners.krait += 40;
  v4.mastery.weapons.plasma += 2600;
  v4.mastery.weapons.mines += 75;
  const entry = { score: 18250, time: 251.4, kills: 913, level: 21, extracted: true, characterId: 'nova', zoneIndex: 1, at: now - HOUR, name: v4.name };
  v4.weekly = {
    lastRewardWeek: '2026-12-07',
    tierWeeks: [2, 1, 0],
    weeks: {
      '2026-12-07': { tier: 2, best: 18250, runs: 3, board: [entry, { ...entry, score: 9100, time: 122, kills: 402, level: 13, extracted: false, at: now - 2 * HOUR }] },
      '2026-11-30': { tier: 1, best: 6400, runs: 1, board: [{ ...entry, score: 6400, time: 95.5, kills: 250, level: 10, extracted: false, characterId: 'vex', zoneIndex: 0, at: now - 8 * DAY }] },
    },
  };
  v4store.save(v4);
  const v4Doc = JSON.parse(backend.getItem(N.profile.SAVE_KEY));
  const v4Credits = v4.credits;
  // the rollback: 2.0.4 opens the v4 save …
  now += HOUR;
  const oldStore = O.profile.createProfileStorage({ backend, now: () => now });
  const res = oldStore.load();
  assert.equal(res.source, 'main', '2.0.4 reads the v4 save');
  const op = res.data;
  assert.equal(op.credits, v4Credits, '2.0.4 keeps the credits');
  assert.equal(op.version, 4, '2.0.4 keeps the newer version number');
  // … plays one run and saves
  const s = playRun(op, { seed: 'rollback-run', characterId: 'vex', zoneIndex: 0, heat: 0, runId: 'rollback-r1', extractAt: 1, extractFinal: true });
  const reward = O.progression.applyRunResult(op, s, { now, hints: false });
  oldStore.save(op);
  const after = JSON.parse(backend.getItem(O.profile.SAVE_KEY));
  assert.equal(after.version, 4, '2.0.4 writes the version it found');
  assert.deepEqual(after.mastery, v4Doc.mastery, '2.0.4 keeps the mastery block untouched');
  assert.deepEqual(after.weekly, v4Doc.weekly, '2.0.4 keeps the weekly block untouched');
  const file = {
    about: 'late, migrated by 2.1 (v4: mastery XP, a weekly tier paid), opened by 2.0.4, one 2.0.4 run, saved by 2.0.4 (an app rollback or an old web-demo tab).',
    version: '2.0.4',
    commit: COMMIT,
    now,
    storage: Object.fromEntries(backend.map),
    expect: {
      v4Credits,
      rollbackRunCredits: reward.credits + reward.boostCredits + reward.bonusCredits,
      creditsAfterRollbackRun: after.credits,
      runsAfter: after.stats.runs,
      seeded,
      mastery: v4Doc.mastery,
      weekly: v4Doc.weekly,
    },
  };
  assert.equal(file.expect.creditsAfterRollbackRun, after.credits);
  writeFileSync(join(outDir, 'rollback.json'), JSON.stringify(file, null, 1) + '\n');
  console.log(`rollback.json: 2.0.4 kept mastery and weekly, credits ${v4Credits} → ${after.credits}`);
}

// ids.json: the lists 2.1 must not rename or shorten
{
  const C = O.config;
  const keys = new Set();
  const walk = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const f = join(dir, e.name);
      if (e.isDirectory()) walk(f);
      else if (e.name.endsWith('.js')) for (const m of readFileSync(f, 'utf8').matchAll(/['"`](voidrunners\.[A-Za-z]+)['"`]/g)) keys.add(m[1]);
    }
  };
  walk(join(tmp, 'src'));
  const git = (path) => execFileSync('git', ['-C', root, 'show', `${COMMIT}:${path}`], { encoding: 'utf8' });
  const gradle = git('android/app/build.gradle');
  const dp = O.profile.defaultProfile(T0);
  const ids = {
    about: 'Ids, keys and app identity of 2.0.4 that 2.1 keeps (tests/saves-2.0.4.test.mjs).',
    version: '2.0.4',
    commit: COMMIT,
    storageKeys: [...keys].sort(),
    upgrades: Object.fromEntries(Object.keys(C.shop.upgrades).map((id) => [id, C.shop.upgrades[id].maxLevel])),
    overclockMax: C.shop.overclock.maxLevel,
    abilities: C.abilities.order,
    abilityMax: C.abilities.maxLevel,
    characters: Object.keys(C.characters),
    weapons: Object.keys(C.weapons),
    arsenal: O.shop.arsenalWeaponIds(),
    evolutions: Object.keys(C.evolutions),
    passives: Object.keys(C.passives),
    enemies: Object.keys(C.enemies),
    bosses: Object.keys(C.bosses).filter((k) => C.bosses[k] && typeof C.bosses[k] === 'object' && typeof C.bosses[k].hp === 'number'),
    zones: C.zones.map((z) => z.id),
    skins: O.cosmetics.SKIN_IDS,
    products: Object.fromEntries(Object.keys(C.products).map((id) => [id, C.products[id].type])), // the Play product ids and kinds
    achievements: C.achievements.map((a) => a.id),
    missions: C.missions.pool.map((m) => m.id),
    passTiers: C.pass.tiers,
    heatMax: C.heat.max,
    profileKeys: Object.keys(dp),
    settingsKeys: Object.keys(O.profile.DEFAULT_SETTINGS),
    statKeys: Object.keys(dp.stats),
    bestKeys: Object.keys(dp.best),
    zoneBestKeys: Object.keys(dp.zoneBest[0]),
    hintIds: O.profile.HINT_IDS,
    capacitor: JSON.parse(git('capacitor.config.json')),
    androidApplicationId: (gradle.match(/applicationId\s+"([^"]+)"/) || [])[1],
    androidVersionCode: Number((gradle.match(/versionCode\s+(\d+)/) || [])[1]),
  };
  writeFileSync(join(outDir, 'ids.json'), JSON.stringify(ids, null, 1) + '\n');
  console.log(`ids.json: ${ids.storageKeys.length} storage keys, ${ids.skins.length} skins, app ${ids.androidApplicationId}, versionCode ${ids.androidVersionCode}`);
}

rmSync(tmp, { recursive: true, force: true });
