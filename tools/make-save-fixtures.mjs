// Real 1.1.2 save files for the save-compatibility tests (2.0 Phase 9, tests/saves.test.mjs).
//
//   node tools/make-save-fixtures.mjs        → tests/fixtures/saves/*.json
//
// Takes the 1.1.2 source straight from git (commit 14f670b, the version in the closed test) and plays
// careers with ITS code: the 1.1.2 simulation and bot, applyRunResult, shop, skins, pass, login,
// mining and the daily – the saves are what a 1.1.2 player has on the phone, written through the
// 1.1.2 storage (main key, backup key). Fixtures:
//   fresh.json     first start + one run (the first death)
//   mid.json       ~3 weeks: zone 2 open, first upgrades, a runner bought, dailies, login days
//   late.json      months: zone 3 cleared (2.0 opens ION-STURM from it), most upgrades, Kernboost,
//                  premium pass with claimed tiers, skins, high heat – plus a pending death (a run
//                  that died while the revive video was open: voidrunners.pendingDeath)
//   corrupt.json   mid with a broken main key (the 1.1.2 backup is intact)
//   rollback.json  late, migrated by THIS build to v3 (2.0 values set), then opened by 1.1.2, one
//                  more 1.1.2 run, saved by 1.1.2 – an app rollback and return (checks below)
//   ids-1.1.2.json what 2.0 must keep: the 1.1.2 storage keys, config ids (upgrades with max level,
//                  runners, weapons, zones, skins, products, achievements …), the profile's fields,
//                  the app id and the WebView settings (capacitor.config.json, android applicationId)
// Each file: { about, version: '1.1.2', commit, now, storage: { key: string }, expect: {…} }.
// The generator itself checks that 1.1.2 neither throws on the v3 save nor drops its data.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';

const COMMIT = '14f670b';
const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const outDir = join(root, 'tests', 'fixtures', 'saves');
const tmp = mkdtempSync(join(tmpdir(), 'vr-112-'));
try {
  // relative names with cwd: GNU tar reads "C:…" as a remote host
  execFileSync('git', ['-C', root, 'archive', '-o', join(tmp, 'old.tar'), COMMIT, 'src']);
  execFileSync('tar', ['-xf', 'old.tar'], { cwd: tmp });
} catch (err) {
  console.error('could not extract 1.1.2 from git:', err.message);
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
assert.equal(O.config.version, '1.1.2', 'the extracted source is 1.1.2');

const HOUR = 3600000;
const DAY = 24 * HOUR;
const T0 = Date.UTC(2026, 9, 1, 9, 0, 0); // 2026-10-01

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

/** One run with the 1.1.2 simulation and bot. */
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
    view: { w: 400, h: 866 },
  });
  w.bot = { extractAt: o.extractAt, extractFinal: o.extractFinal };
  const input = { mx: 0, my: 0 };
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
  if (w.state === 'playing') {
    // a run still going at the cap: the bot gives up there (1.1.2 has abandonRun)
    G.abandonRun(w);
  }
  return G.getRunSummary(w);
}

/** Spends credits like a player: the cheapest upgrade first, then runners, weapons, skins. */
function shopRound(p, opts = {}) {
  for (let guard = 0; guard < 200; guard++) {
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
    if (opts.skins) {
      const sk = O.cosmetics.SKIN_IDS.find((id) => O.cosmetics.canBuySkin(p, id).ok);
      if (sk) {
        O.cosmetics.buySkin(p, sk);
        continue;
      }
    }
    if (opts.overclock && O.shop.canBuyOverclock(p).ok) {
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

/** A career of `runs` runs with the 1.1.2 code; returns { profile, backend, now, pending }. */
function career(label, runs, opts = {}) {
  const backend = memBackend();
  let now = T0;
  const store = O.profile.createProfileStorage({ backend, now: () => now });
  const p = store.load().data;
  O.profile.setProfileName(p, opts.name || 'Runner_1234');
  let day = -1;
  let pending = null;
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
      if (opts.dailies && d % 2 === 0) {
        const info = O.daily.dailyInfo(now);
        const s = playRun(p, { seed: info.seed, characterId: info.characterId, zoneIndex: info.zoneIndex, daily: true, runId: `${label}-d${d}`, extractAt: 3, extractFinal: true });
        O.progression.applyRunResult(p, s, { now, hints: true });
      }
    }
    const zones = O.shop.zonesUnlockedOf(p);
    const zoneIndex = opts.topZone ? zones - 1 : i % zones;
    const owned = (p.characters || ['vex']).filter((id) => O.config.characters[id]);
    const characterId = owned[i % owned.length];
    const policy = opts.policy ? opts.policy(i) : [{ extractAt: 1, extractFinal: true }, { extractAt: 2, extractFinal: true }, { extractAt: 3, extractFinal: true }, { extractAt: 0, extractFinal: true }][i % 4];
    const s = playRun(p, { seed: `${label}-${i}`, characterId, zoneIndex, heat: p.heat | 0, runId: `${label}-r${i}`, ...policy });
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
  if (opts.pendingDeath) {
    // a run that died while the revive video was open: 1.1.2 kept its summary under its own key
    const s = playRun(p, { seed: `${label}-pending`, characterId: 'vex', zoneIndex: 0, heat: p.heat | 0, runId: `${label}-pending`, extractAt: 0, extractFinal: false, maxTime: 900 });
    pending = s;
    backend.setItem('voidrunners.pendingDeath', JSON.stringify({ summary: s }));
  }
  O.profile.touchProfile(p, now);
  store.save(p);
  // a second load copies the main key to the backup (what any later start of 1.1.2 does)
  O.profile.createProfileStorage({ backend, now: () => now }).load();
  return { profile: JSON.parse(backend.getItem(O.profile.SAVE_KEY)), backend, now, pending };
}

function expectOf(p) {
  return {
    credits: p.credits,
    heat: p.heat,
    bestHeat: p.bestHeat,
    upgrades: p.upgrades,
    overclock: p.overclock || 0,
    characters: p.characters,
    weapons: p.weapons,
    selected: p.selected,
    zonesUnlocked: p.zonesUnlocked,
    zone3Cleared: !!(p.zoneBest && p.zoneBest[2] && p.zoneBest[2].cleared),
    stats: p.stats,
    best: p.best,
    name: p.name,
    settings: p.settings,
    cosmetics: p.cosmetics,
    pass: p.pass,
    purchases: p.purchases,
    achievementsUnlocked: Object.keys(p.achievements || {}),
    dailyDays: p.daily ? Object.keys(p.daily.boards || {}) : [],
    loginClaims: p.login ? p.login.claims : 0,
  };
}

function write(name, about, c, extra = {}) {
  const storage = Object.fromEntries(c.backend.map);
  const file = { about, version: '1.1.2', commit: COMMIT, now: c.now, storage, expect: expectOf(c.profile), ...extra };
  writeFileSync(join(outDir, name), JSON.stringify(file, null, 1) + '\n');
  console.log(`${name}: ${Object.keys(storage).join(', ')} · credits ${c.profile.credits} · zones ${c.profile.zonesUnlocked} · runs ${c.profile.stats.runs}`);
}

mkdirSync(outDir, { recursive: true });

// fresh: the first start and the first death
const fresh = career('fresh', 1, { policy: () => ({ extractAt: 0, extractFinal: false, maxTime: 95 }) });
write('fresh.json', 'First start of 1.1.2 and one run (the first death).', fresh);

// mid: about three weeks of play
const mid = career('mid', 24, { dailies: true, name: 'NeonFox' });
write('mid.json', 'About three weeks of 1.1.2: dailies, login days, first upgrades and a runner bought.', mid);

// late: months – zone 3 cleared, most of the shop, Kernboost, premium pass, skins, high heat, a pending death
const late = career('late', 40, {
  dailies: true,
  topZone: true,
  boost: 6000,
  skins: true,
  overclock: true,
  premium: true,
  pendingDeath: true,
  name: 'VoidVeteran',
  policy: (i) => (i % 3 === 2 ? { extractAt: 0, extractFinal: true, maxTime: 900 } : { extractAt: 3, extractFinal: true }),
});
assert.ok(late.profile.zonesUnlocked >= 3, 'late: zone 3 reached');
write('late.json', 'Months of 1.1.2: top zone, most upgrades, Kernboost, premium pass, skins, high heat, a pending death.', late, {
  pendingDeath: late.pending ? { runId: late.pending.runId, outcome: late.pending.outcome, kills: late.pending.kills, time: late.pending.time } : null,
});

// corrupt: mid with a broken main key – 1.1.2 kept a backup
{
  const storage = Object.fromEntries(mid.backend.map);
  const main = storage[O.profile.SAVE_KEY];
  const broken = { ...storage, [O.profile.SAVE_KEY]: main.slice(0, Math.floor(main.length * 0.6)) };
  assert.ok(storage[O.profile.SAVE_KEY + '.bak'], 'mid has a backup');
  const file = { about: 'mid with a truncated main key (an interrupted write); the 1.1.2 backup is intact.', version: '1.1.2', commit: COMMIT, now: mid.now, storage: broken, expect: expectOf(mid.profile) };
  writeFileSync(join(outDir, 'corrupt.json'), JSON.stringify(file, null, 1) + '\n');
  console.log('corrupt.json: main truncated, backup kept');
}

// rollback: late → this build (v3 + 2.0 values) → 1.1.2 opens it, plays one run, saves → back
{
  const backend = memBackend(Object.fromEntries(late.backend.map));
  backend.removeItem('voidrunners.pendingDeath');
  let now = late.now + DAY;
  const v3store = N.profile.createProfileStorage({ backend, now: () => now });
  const v3 = v3store.load().data;
  assert.equal(v3.version, N.profile.PROFILE_VERSION);
  // what a 2.0 player has on top
  v3.abilities = { nova: 3, dash: 2, storm: 4 };
  v3.settings.musicVol = 0.5;
  v3.settings.sfxVol = 0.75;
  v3.settings.autoAbility = true;
  if ('quality' in v3.settings) v3.settings.quality = 'medium';
  v3.zonesUnlocked = Math.max(v3.zonesUnlocked, 4);
  while (v3.zoneBest.length < 4) v3.zoneBest.push({ time: 0, credits: 0, cleared: false, extractions: 0, extractHeat: 0 });
  v3.zoneBest[3] = { time: 321.5, credits: 777, cleared: false, extractions: 2, extractHeat: 3 };
  v3.stats.novaUses = 42;
  v3.upgrades.abilityCore = 2; // the three upgrades of 2.0 Phase 6
  v3.upgrades.lightningRod = 1;
  v3.upgrades.bossBreaker = 3;
  v3.cosmetics.owned.push('stormrider', 'ember'); // skins of 2.0, one of them worn
  v3.cosmetics.selected = 'stormrider';
  v3.achievements.boss4 = now; // achievements of 2.0
  v3.achievements.nova100 = now;
  v3.collection.abilities = { nova: true, dash: true };
  v3.zoneBest[0].extractions = 5; // 2.0's extraction records of a 1.1.2 zone
  v3.zoneBest[0].extractHeat = 4;
  v3.selected.zone = 3; // ION-STURM picked
  v3store.save(v3);
  const v3Credits = v3.credits;
  // the rollback: 1.1.2 opens the v3 save …
  now += HOUR;
  const oldStore = O.profile.createProfileStorage({ backend, now: () => now });
  const res = oldStore.load();
  assert.equal(res.source, 'main', '1.1.2 reads the v3 save');
  const op = res.data;
  assert.equal(op.credits, v3Credits, '1.1.2 keeps the credits');
  assert.equal(op.version, N.profile.PROFILE_VERSION, '1.1.2 keeps the newer version number');
  // … plays one run and saves
  const s = playRun(op, { seed: 'rollback-run', characterId: 'vex', zoneIndex: 0, heat: op.heat | 0, runId: 'rollback-r1', extractAt: 1, extractFinal: true });
  const reward = O.progression.applyRunResult(op, s, { now, hints: false });
  oldStore.save(op);
  const after = JSON.parse(backend.getItem(O.profile.SAVE_KEY));
  assert.deepEqual(after.abilities, { nova: 3, dash: 2, storm: 4 }, '1.1.2 keeps the 2.0 ability levels');
  assert.equal(after.settings.musicVol, 0.5, '1.1.2 keeps the 2.0 settings');
  assert.equal(after.zoneBest.length >= 4, true, '1.1.2 keeps the fourth zone record');
  const file = {
    about: 'late, migrated by 2.0 (v3, 2.0 values set), opened by 1.1.2, one 1.1.2 run, saved by 1.1.2 (an app rollback).',
    version: '1.1.2',
    commit: COMMIT,
    now,
    storage: Object.fromEntries(backend.map),
    expect: {
      creditsAfterRollbackRun: after.credits,
      rollbackRunCredits: reward.credits,
      v3Credits,
      abilities: { nova: 3, dash: 2, storm: 4 },
      settings: { musicVol: 0.5, sfxVol: 0.75, autoAbility: true },
      zonesUnlocked: v3.zonesUnlocked,
      zone4: v3.zoneBest[3],
      novaUses: 42,
      runsAfter: after.stats.runs,
      upgrades: { abilityCore: 2, lightningRod: 1, bossBreaker: 3 },
      skinsOwned: ['stormrider', 'ember'],
      skinSelected: 'stormrider',
      achievements: ['boss4', 'nova100'],
      collectionAbilities: { nova: true, dash: true },
      zone1Extractions: { extractions: 5, extractHeat: 4 },
      selectedZone: 3,
    },
  };
  writeFileSync(join(outDir, 'rollback.json'), JSON.stringify(file, null, 1) + '\n');
  console.log(`rollback.json: 1.1.2 kept 2.0 data, credits ${v3Credits} → ${after.credits}`);
}

// ids-1.1.2.json: the lists 2.0 must not rename or shorten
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
    about: 'Ids, keys and app identity of 1.1.2 that 2.0 keeps (tests/saves.test.mjs).',
    version: '1.1.2',
    commit: COMMIT,
    storageKeys: [...keys].sort(),
    upgrades: Object.fromEntries(Object.keys(C.shop.upgrades).map((id) => [id, C.shop.upgrades[id].maxLevel])),
    overclockMax: C.shop.overclock.maxLevel,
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
  writeFileSync(join(outDir, 'ids-1.1.2.json'), JSON.stringify(ids, null, 1) + '\n');
  console.log(`ids-1.1.2.json: ${ids.storageKeys.length} storage keys, ${ids.skins.length} skins, app ${ids.androidApplicationId}`);
}

rmSync(tmp, { recursive: true, force: true });
