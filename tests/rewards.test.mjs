// Rewards tests (node:test, ARCHITECTURE §14.9): collection book (entries, unlocks, stars, %),
// achievements (stat mapping, thresholds, reward exactly once, view), battle pass (seasons in UTC,
// XP and tiers, claiming, premium per season, season change with automatic payout, never
// backwards, run XP) and skins (buy, duplicate payout, selection, colours). Stage 4: pass season
// themes (seasons 1–7 incl. the first repeat, claim / claim all / season-end payout with theme
// skins, premiumNewSkins, the SKINS list) and the colour check of the new skins. Pure and fast.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/config.js';
import { abandonRun, cheats, createWorld, getRunSummary, stepWorld } from '../src/game/index.js';
import { defaultProfile, normalizeProfile } from '../src/meta/profile.js';
import { applyPurchase, grantReward } from '../src/meta/rewards.js';
import {
  COLLECTION_CATEGORIES,
  STAR_KILLS,
  collectionCount,
  collectionEntries,
  collectionPct,
  collectionView,
  starsFor,
  updateCollection,
} from '../src/meta/collection.js';
import { achievementCounts, achievementValue, achievementsView, checkAchievements, isAchievementUnlocked } from '../src/meta/achievements.js';
import {
  addPassXp,
  claimPass,
  grantPremium,
  passView,
  runPassXp,
  seasonBounds,
  seasonInfo,
  seasonRewards,
  seasonTheme,
  syncSeason,
  themeOfSkin,
  tierForXp,
} from '../src/meta/battlepass.js';
import { SKIN_IDS, buySkin, grantSkin, isRewardSkin, ownedSkins, ownsSkin, rewardText, selectSkin, selectedSkinId, skinFor, skinOrder, skinsView } from '../src/meta/cosmetics.js';

const DAY = 86400000;
const EPOCH = Date.UTC(2026, 10, 2); // CONFIG.pass.epoch '2026-11-02', 00:00 UTC
const SEASON = CONFIG.pass.seasonDays * DAY;
const NOW = EPOCH + DAY + 12 * 3600000; // 2026-11-03 12:00 UTC, season 1
const PER = CONFIG.pass.xpPerTier;

const fresh = () => defaultProfile(NOW);
const sumCredits = (list) => list.reduce((s, r) => s + (r && r.credits ? r.credits : 0), 0);

// ---------------------------------------------------------------------------------------------
// collection

test('collection: 36 entries from CONFIG – names, icons, colours, enemy and boss names as in the game', () => {
  assert.equal(CONFIG.pass.epoch, '2026-11-02');
  const all = collectionEntries();
  assert.equal(all.length, 36); // 2.0: + FUNKE, WEBER, TEMPEST, PHALANX; Phase 6: + the 3 special abilities
  const by = (c) => all.filter((e) => e.category === c);
  assert.deepEqual(COLLECTION_CATEGORIES, ['weapons', 'evolutions', 'passives', 'enemies', 'abilities'], 'append-only');
  assert.deepEqual(by('abilities').map((e) => e.id), CONFIG.abilities.order);
  for (const e of by('abilities')) {
    const A = CONFIG.abilities[e.id];
    assert.deepEqual([e.name, e.desc, e.icon, e.color, e.title], [A.name, A.desc, A.icon, A.color, 'Spezialattacke']);
  }
  assert.deepEqual(by('weapons').map((e) => e.id), ['plasma', 'drones', 'chain', 'wave', 'railgun', 'mines']);
  assert.deepEqual(by('evolutions').map((e) => e.id), ['plasmaStorm', 'droneHalo', 'stormNet', 'novaBastion', 'ionLance', 'singularity']);
  assert.equal(by('passives').length, 8);
  assert.deepEqual(by('enemies').map((e) => e.id), ['glitch', 'brute', 'dasher', 'shooter', 'splitter', 'funke', 'weber', 'hunter', 'boss1', 'boss2', 'boss3', 'phalanx', 'boss4']);
  assert.deepEqual(by('enemies').map((e) => e.name), ['Glitch', 'Koloss', 'Sprinter', 'Schütze', 'Teiler', 'Funke', 'Weber', 'JÄGER', 'OVERSEER', 'SANDWURM', 'VOID-HERZ', 'PHALANX', 'TEMPEST']);
  assert.equal(all.find((e) => e.id === 'phalanx').icon, 'phalanx', '2.0: a mini-boss shows its own icon');
  for (const e of by('weapons')) {
    assert.equal(e.name, CONFIG.weapons[e.id].name);
    assert.equal(e.icon, CONFIG.weapons[e.id].icon);
    assert.equal(e.color, CONFIG.weapons[e.id].color);
  }
  for (const e of by('evolutions')) assert.equal(e.color, CONFIG.evolutions[e.id].color);
  for (const e of by('passives')) assert.equal(e.icon, CONFIG.passives[e.id].icon);
  const boss1 = all.find((e) => e.id === 'boss1');
  assert.equal(boss1.color, CONFIG.bosses.boss1.color);
  assert.equal(boss1.title, CONFIG.bosses.boss1.title);
  assert.equal(all.find((e) => e.id === 'hunter').icon, 'hunter');
  assert.equal(all.find((e) => e.id === 'dasher').shape, 'arrow');
  assert.ok(Object.isFrozen(all) && Object.isFrozen(all[0]), 'shared static list cannot be changed by a caller');
});

test('collection: unlocks from a run summary, reported once; kills add up for the stars', () => {
  const p = fresh();
  const summary = {
    weapons: [
      { id: 'plasma', level: 5, evolved: true, damage: 900 },
      { id: 'chain', level: 2, evolved: false, damage: 100 },
      { id: 'laser', level: 3 }, // unknown id: ignored
    ],
    passives: { overclock: 2, lens: 0, bogus: 3 },
    evolutions: ['plasmaStorm'],
    enemyKills: { glitch: 60, brute: 0, hunter: 1, boss2: 1, rat: 9 },
  };
  const first = updateCollection(p, summary);
  assert.deepEqual(
    first.map((e) => e.category + ':' + e.id),
    ['weapons:plasma', 'weapons:chain', 'evolutions:plasmaStorm', 'passives:overclock', 'enemies:glitch', 'enemies:hunter', 'enemies:boss2'],
  );
  assert.equal(first[0].name, 'Plasma-Bolzen');
  assert.ok(first[0].icon && first[0].color);
  assert.deepEqual(p.collection.weapons, { plasma: true, chain: true });
  assert.equal(p.collection.enemies.glitch, 60);
  assert.equal(p.collection.enemies.brute, undefined, 'no kill, no entry');

  const second = updateCollection(p, { ...summary, evolutions: [] });
  assert.deepEqual(second, [], 'nothing new the second time');
  assert.equal(p.collection.enemies.glitch, 120, 'kills are cumulative');

  // an evolved weapon unlocks its evolution even without the evolutions list; a weapon id in the
  // evolutions list maps to its evolution
  const q = fresh();
  updateCollection(q, { weapons: [{ id: 'wave', level: 5, evolved: true }], evolutions: ['drones'] });
  assert.deepEqual(Object.keys(q.collection.evolutions).sort(), ['droneHalo', 'novaBastion']);

  assert.deepEqual(updateCollection(q, null), []);
  assert.deepEqual(updateCollection(null, summary), []);
  assert.deepEqual(updateCollection(fresh(), { weapons: 'x', passives: [1], enemyKills: { glitch: -5, brute: NaN } }), []);
});

test('collection: stars at 1 / 100 / 1.000 kills and the view of an enemy', () => {
  assert.deepEqual(STAR_KILLS, [1, 100, 1000]);
  assert.deepEqual([0, 1, 99, 100, 999, 1000, 50000].map(starsFor), [0, 1, 1, 2, 2, 3, 3]);
  const p = fresh();
  updateCollection(p, { enemyKills: { brute: 1234, splitter: 5 } });
  const enemies = collectionView(p).categories.find((c) => c.id === 'enemies');
  const brute = enemies.entries.find((e) => e.id === 'brute');
  assert.equal(brute.stars, 3);
  assert.equal(brute.maxStars, 3);
  assert.equal(brute.kills, 1234);
  assert.equal(brute.killsText, '1.234');
  assert.equal(brute.nextStarAt, null);
  const splitter = enemies.entries.find((e) => e.id === 'splitter');
  assert.equal(splitter.stars, 1);
  assert.equal(splitter.nextStarAt, 100);
  const glitch = enemies.entries.find((e) => e.id === 'glitch');
  assert.equal(glitch.unlocked, false);
  assert.equal(glitch.stars, 0);
  assert.equal(typeof glitch.hint, 'string');
  const weapon = collectionView(p).categories[0].entries[0];
  assert.equal(weapon.stars, 0);
  assert.equal(weapon.maxStars, 0);
  assert.equal(weapon.killsText, null);
});

test('collection: % per category and overall – whole numbers, 100 only when complete', () => {
  const p = fresh();
  assert.equal(collectionPct(p), 0);
  assert.equal(collectionView(p).pct, 0);
  const everything = {
    weapons: Object.keys(CONFIG.weapons).map((id) => ({ id, level: 1 })),
    evolutions: Object.keys(CONFIG.evolutions),
    passives: Object.fromEntries(Object.keys(CONFIG.passives).map((id) => [id, 1])),
    enemyKills: { glitch: 1, brute: 1, dasher: 1, shooter: 1, splitter: 1, funke: 1, weber: 1, hunter: 1, phalanx: 1, boss1: 1, boss2: 1, boss4: 1 }, // no boss3
    abilitiesUsed: { nova: 2, dash: 1, storm: 1 },
  };
  updateCollection(p, everything);
  const v = collectionView(p);
  assert.equal(v.unlocked, 35);
  assert.equal(v.total, 36);
  assert.equal(v.pct, 97, '35 / 36 = 97,2 % → 97, never rounded up to 100');
  assert.equal(collectionPct(p), 97);
  assert.deepEqual(v.categories.map((c) => c.pct), [100, 100, 100, 92, 100]);
  assert.deepEqual(v.categories.map((c) => c.name), ['Waffen', 'Evolutionen', 'Passive', 'Gegner', 'Spezial']);
  assert.equal(v.categories[4].icon, 'nova');
  assert.equal(collectionCount(p, 'abilities'), 3);
  assert.equal(collectionCount(p, 'evolutions'), 6);
  const locked = v.categories[3].entries.find((e) => e.id === 'boss3');
  assert.equal(locked.unlocked, false);
  assert.match(locked.hint, /VOID-KERN/);
  updateCollection(p, { enemyKills: { boss3: 1 } });
  assert.equal(collectionView(p).pct, 100);

  // the hints of locked entries name the recipe, not the entry
  const evo = collectionView(fresh()).categories[1].entries.find((e) => e.id === 'singularity');
  assert.equal(evo.hint, 'Minenleger Stufe 5 + Magnetfeld');
  const arsenal = collectionView(fresh()).categories[0].entries.find((e) => e.id === 'railgun');
  assert.equal(arsenal.hint, 'Im Shop-Arsenal kaufen (1.500 Credits)');
  // 2.0: the zone-4 types say where they live; TEMPEST names its zone like every zone boss
  const enemies = collectionView(fresh()).categories[3].entries;
  assert.equal(enemies.find((e) => e.id === 'funke').hint, 'Besiege ihn im ION-STURM');
  assert.equal(enemies.find((e) => e.id === 'weber').hint, 'Besiege ihn im ION-STURM');
  assert.equal(enemies.find((e) => e.id === 'boss4').hint, 'Zonen-Boss von ION-STURM');
  assert.equal(enemies.find((e) => e.id === 'glitch').hint, 'Besiege ihn einmal');
  // 2.0 Phase 6; 2.0: a special attack not unlocked yet names its zone boss first (no button before it)
  assert.deepEqual(collectionView(fresh()).categories[4].entries.map((e) => [e.unlocked, e.hint, e.maxStars]), CONFIG.abilities.order.map((id) => [false, 'Besiege den Boss von ' + CONFIG.zones[CONFIG.abilities[id].unlockZone].name, 0]));
  const open = fresh();
  for (const id of CONFIG.abilities.order) open.zoneBest[CONFIG.abilities[id].unlockZone].cleared = true;
  assert.ok(collectionView(open).categories[4].entries.every((e) => !e.unlocked && e.hint === 'Setze die Spezialattacke in einem Run ein'), 'unlocked: use it once in a run');
});

test('collection: 2.0 Phase 6 – a special ability is unlocked by its first use in a run', () => {
  const p = fresh();
  assert.deepEqual(updateCollection(p, { abilitiesUsed: { nova: 0, dash: 0, storm: 0 } }), [], 'not used, not unlocked');
  const got = updateCollection(p, { abilitiesUsed: { nova: 3, dash: 0, storm: 1, laser: 9 } });
  assert.deepEqual(got.map((e) => e.category + ':' + e.id), ['abilities:nova', 'abilities:storm']);
  assert.deepEqual([got[0].name, got[0].icon, got[0].color], [CONFIG.abilities.nova.name, 'nova', CONFIG.abilities.nova.color]);
  assert.deepEqual(p.collection.abilities, { nova: true, storm: true }, 'flags like weapons, unknown ids ignored');
  assert.deepEqual(updateCollection(p, { abilitiesUsed: { nova: 5, storm: 5 } }), [], 'reported once');
  assert.deepEqual(updateCollection(p, { abilitiesUsed: 'x' }), []);
  assert.deepEqual(updateCollection(p, { abilitiesUsed: { dash: 1 } }).map((e) => e.id), ['dash']);
  assert.equal(collectionCount(p, 'abilities'), 3);
  const loaded = normalizeProfile(JSON.parse(JSON.stringify(p)), { now: NOW });
  assert.deepEqual(loaded.collection.abilities, { nova: true, dash: true, storm: true }, 'survives save → load');
  assert.deepEqual(collectionView(loaded), collectionView(p));
});

test('collection + pass XP read a real run summary of the simulation', () => {
  const meta = { add: {}, pct: {}, rerolls: 0, revives: 0, retention: 0, weapons: ['railgun', 'mines'] };
  const world = createWorld({ seed: 'rewards-book', characterId: 'nova', meta, view: { w: 400, h: 866 } });
  cheats.maxWeapons(world, true);
  cheats.spawn(world, 'brute', 3);
  cheats.spawn(world, 'splitter', 2);
  cheats.spawnBoss(world, 'mini');
  const input = { mx: 0, my: 0 };
  for (let i = 0; i < 30; i++) {
    stepWorld(world, 1 / 60, input);
    world.events.clear();
  }
  cheats.killAll(world);
  world.events.clear();
  abandonRun(world);
  const s = getRunSummary(world);
  assert.ok(s.weapons.length >= 2 && s.evolutions.length >= 1, 'the cheats built an evolved arsenal');
  assert.ok(s.enemyKills.brute >= 1 && s.enemyKills.hunter >= 1);

  const p = fresh();
  const news = updateCollection(p, s);
  for (const w of s.weapons) assert.equal(p.collection.weapons[w.id], true, w.id);
  for (const id of s.evolutions) assert.equal(p.collection.evolutions[id], true, id);
  for (const id in s.passives) if (s.passives[id] > 0) assert.equal(p.collection.passives[id], true, id);
  for (const t in s.enemyKills) assert.equal(p.collection.enemies[t], s.enemyKills[t] > 0 ? s.enemyKills[t] : undefined, t);
  assert.equal(news.length, collectionCount(p), 'everything in the book is new after the first run');
  assert.ok(news.some((e) => e.id === 'hunter'));
  assert.ok(runPassXp(s) > 0);
});

test('collection: what updateCollection writes survives profile normalisation (save → load)', () => {
  const p = fresh();
  updateCollection(p, {
    weapons: [{ id: 'mines', level: 5, evolved: true }],
    passives: { magnet: 5 },
    evolutions: ['singularity'],
    enemyKills: { shooter: 150, boss1: 2 },
  });
  const loaded = normalizeProfile(JSON.parse(JSON.stringify(p)), { now: NOW });
  assert.deepEqual(collectionView(loaded), collectionView(p));
  assert.equal(collectionPct(loaded), collectionPct(p));
});

// ---------------------------------------------------------------------------------------------
// achievements

function statProfile() {
  const p = fresh();
  p.stats.extractions = 3;
  p.stats.kills = 1234;
  p.stats.miniBossKills = 2;
  p.stats.evolutions = 4;
  p.stats.creditsEarned = 9999;
  p.zoneBest[1].cleared = true;
  p.bestHeat = 6;
  p.best.combo = 150;
  p.best.level = 31;
  p.best.time = 312.5;
  p.collection.evolutions = { plasmaStorm: true, droneHalo: true };
  p.characters = ['vex', 'nova'];
  p.daily.days = 7;
  p.login.claims = 8;
  p.overclock = 3; // stage 4: Kernboost level
  // 2.0 Phase 6
  p.stats.novaUses = 12;
  p.stats.dashUses = 40;
  p.stats.stormUses = 5;
  p.collection.enemies.weber = 77;
  p.zoneBest[3].extractions = 4;
  p.zoneBest[3].extractHeat = 3;
  p.cosmetics.owned = ['default', 'gold', 'veteran'];
  return p;
}

test('achievements: every stat maps to the profile value of ARCHITECTURE §14.4', () => {
  const p = statProfile();
  const expected = {
    extractions: 3,
    kills: 1234,
    miniBossKills: 2,
    evolutions: 4,
    creditsEarned: 9999,
    zoneClear0: 0,
    zoneClear1: 1,
    zoneClear2: 0,
    zoneClear3: 0, // 2.0
    zonesCleared: 1, // 2.0 Phase 3: zoneBest[1] is cleared
    zoneTime3: 0,
    kills_funke: 0,
    kills_phalanx: 0, // 2.0 Phase 4
    // 2.0 Phase 6
    novaUses: 12,
    dashUses: 40,
    stormUses: 5,
    kills_weber: 77,
    zoneExtract3: 4,
    zoneHeat3: 3,
    skinsOwned: 2, // without the standard skin
    bestHeat: 6,
    bestCombo: 150,
    bestLevel: 31,
    bestTime: 312.5,
    collectEvolutions: 2,
    charactersOwned: 2,
    collectionPct: collectionPct(p),
    dailyDays: 7,
    loginClaims: 8,
    overclock: 3,
    // 2.2 relics (profile.relics.wins[id]): none won in this profile
    relicWins_glass: 0,
    relicWins_solo: 0,
    relicWins_silence: 0,
    relicWins_stormfront: 0,
    relicWins_rush: 0,
    weeklyTier3: 0, // 2.2 C: profile.weekly.tierWeeks[2] – this profile has played no weekly challenge
    abyssDepth: 0, // 2.2 A: profile.abyss.best – this profile has not been in DER ABGRUND
  };
  for (const stat in expected) assert.equal(achievementValue(p, stat), expected[stat], stat);
  // stage 4: 'Volle Kraft' at Kernboost level 10 (read like the shop: clamped to the max level)
  assert.equal(achievementValue({ ...p, overclock: 1e9 }, 'overclock'), CONFIG.shop.overclock.maxLevel);
  const oc = CONFIG.achievements.find((a) => a.id === 'overclock10');
  assert.deepEqual([oc.name, oc.stat, oc.n], ['Volle Kraft', 'overclock', 10]);
  assert.ok(!checkAchievements(statProfile(), NOW).some((a) => a.id === 'overclock10'));
  const q = statProfile();
  q.overclock = 10;
  const got = checkAchievements(q, NOW).find((a) => a.id === 'overclock10');
  assert.deepEqual([got.icon, got.rewardText], ['turbo', '5.000 Credits']);
  // every stat the config uses is one of them
  for (const a of CONFIG.achievements) assert.ok(a.stat in expected, a.id + ' uses an unmapped stat ' + a.stat);
  assert.equal(achievementValue(p, 'nonsense'), 0);
  assert.equal(achievementValue(null, 'kills'), 0);
  assert.equal(achievementValue(fresh(), 'charactersOwned'), 1, 'the free runner counts');
});

test('achievements: unlock at the threshold, reward credited exactly once', () => {
  const p = statProfile();
  const expect = CONFIG.achievements.filter((a) => achievementValue(p, a.stat) >= a.n).map((a) => a.id);
  const credits = p.credits;
  const got = checkAchievements(p, NOW);
  const ids = got.map((a) => a.id);
  assert.deepEqual(ids, expect);
  assert.ok(ids.includes('extract1') && ids.includes('kills1k') && ids.includes('boss2') && ids.includes('heat6') && ids.includes('daily7'));
  assert.ok(!ids.includes('extract10') && !ids.includes('boss1') && !ids.includes('kills10k'));
  assert.equal(p.credits - credits, sumCredits(got.map((a) => a.reward)));
  for (const a of got) {
    assert.equal(p.achievements[a.id], NOW);
    assert.equal(a.name, CONFIG.achievements.find((x) => x.id === a.id).name);
    assert.ok(a.rewardText.endsWith('Credits'));
  }
  assert.deepEqual(checkAchievements(p, NOW + 1000), [], 'nothing twice');
  assert.equal(p.credits - credits, sumCredits(got.map((a) => a.reward)));
  // after save → load still unlocked, still nothing twice
  const loaded = normalizeProfile(JSON.parse(JSON.stringify(p)), { now: NOW });
  assert.deepEqual(checkAchievements(loaded, NOW), []);
  assert.ok(isAchievementUnlocked(loaded, 'extract1'));
  // a broken clock still stores a usable unlock time
  const q = statProfile();
  checkAchievements(q, NaN);
  assert.equal(q.achievements.extract1, 1);
  assert.deepEqual(checkAchievements(null, NOW), []);
});

test('achievements: skin rewards and rewards that unlock the next achievement', () => {
  const p = fresh();
  p.stats.extractions = 50;
  const got = checkAchievements(p, NOW);
  assert.deepEqual(got.map((a) => a.id), ['extract1', 'extract10', 'extract50']);
  assert.equal(got[2].rewardText, '1.500 Credits + Skin „Veteran“');
  assert.ok(ownsSkin(p, 'veteran'));
  assert.equal(p.credits, 100 + 500 + 1500); // 2.0.4: extract1 pays 100 (was 200)

  // a skin that is already owned pays the duplicate credits instead
  const q = fresh();
  grantSkin(q, 'veteran', NOW);
  q.stats.extractions = 50;
  checkAchievements(q, NOW);
  assert.equal(q.credits, 100 + 500 + 1500 + CONFIG.cosmetics.duplicateCredits);

  // collection % is read live: filling the book half unlocks 'Archivar' in the same check
  const r = fresh();
  updateCollection(r, {
    weapons: Object.keys(CONFIG.weapons).map((id) => ({ id, level: 1 })),
    passives: Object.fromEntries(Object.keys(CONFIG.passives).map((id) => [id, 1])),
    enemyKills: { glitch: 1, brute: 1, dasher: 1 },
    abilitiesUsed: { nova: 1 },
  });
  assert.equal(collectionPct(r), 50); // 6 weapons + 8 passives + 3 enemies + NOVA = 18 of 36 (2.0: 7 more entries)
  assert.ok(checkAchievements(r, NOW).some((a) => a.id === 'book50'));
});

test('achievements: view with progress, target, %, texts and counts', () => {
  const p = statProfile();
  p.best.time = 312;
  const before = achievementsView(p);
  assert.equal(before.length, CONFIG.achievements.length);
  const survive = before.find((a) => a.id === 'survive8');
  assert.equal(survive.unlocked, false);
  assert.equal(survive.progress, 312);
  assert.equal(survive.target, 480);
  assert.equal(survive.pct, 65);
  assert.equal(survive.progressText, '5:12 / 8:00');
  assert.equal(survive.rewardText, '600 Credits');
  assert.equal(survive.icon, 'clock');
  const kills = before.find((a) => a.id === 'kills10k');
  assert.equal(kills.progressText, '1.234 / 10.000');
  assert.equal(kills.pct, 12);
  const book = before.find((a) => a.id === 'book50');
  assert.match(book.progressText, /^\d+ \/ 50 %$/);
  const extract1 = before.find((a) => a.id === 'extract1');
  assert.equal(extract1.pct, 100, 'reached but not yet checked');
  assert.equal(extract1.unlocked, false);
  const counts = achievementCounts(p);
  assert.equal(counts.total, CONFIG.achievements.length);
  assert.equal(counts.unlocked, 0);
  assert.ok(counts.ready > 0);

  checkAchievements(p, NOW);
  const after = achievementsView(p).find((a) => a.id === 'extract1');
  assert.equal(after.unlocked, true);
  assert.equal(after.unlockedAt, NOW);
  assert.equal(after.progress, after.target);
  assert.equal(achievementCounts(p).ready, 0);
  assert.equal(achievementCounts(p).unlocked, counts.ready);
  for (const a of achievementsView(fresh())) {
    assert.ok(Number.isInteger(a.pct) && a.pct >= 0 && a.pct <= 100);
    assert.equal(typeof a.rewardText, 'string');
  }
});

// ---------------------------------------------------------------------------------------------
// battle pass

test('pass: seasons are counted in UTC from the epoch, 28 days each', () => {
  const s1 = seasonInfo(EPOCH);
  assert.equal(s1.season, 1);
  assert.equal(s1.startsAt, EPOCH);
  assert.equal(s1.endsAt, EPOCH + SEASON);
  assert.equal(s1.endsInMs, SEASON);
  assert.equal(seasonInfo(EPOCH + SEASON - 1).season, 1);
  assert.equal(seasonInfo(EPOCH + SEASON - 1).endsInMs, 1);
  assert.equal(seasonInfo(EPOCH + SEASON).season, 2);
  assert.equal(seasonInfo(EPOCH + 5 * SEASON + 7).season, 6);
  const early = seasonInfo(EPOCH - DAY);
  assert.equal(early.season, 1, 'before the epoch: season 1, not started yet');
  assert.equal(early.endsInMs, SEASON + DAY);
  assert.equal(seasonInfo(NaN).season, 1);
  assert.deepEqual(seasonBounds(3), { startsAt: EPOCH + 2 * SEASON, endsAt: EPOCH + 3 * SEASON });
});

test('pass: XP and tiers – capped at the last tier, extra XP kept harmlessly', () => {
  const p = fresh();
  assert.equal(tierForXp(PER - 1), 0);
  assert.equal(tierForXp(PER), 1);
  let r = addPassXp(p, PER * 2 + 10, NOW);
  assert.equal(p.pass.season, 1, 'XP lands in the current season');
  assert.deepEqual([r.xp, r.added, r.tier, r.tierUps], [PER * 2 + 10, PER * 2 + 10, 2, 2]);
  r = addPassXp(p, PER - 10, NOW);
  assert.deepEqual([r.tier, r.tierUps], [3, 1]);
  r = addPassXp(p, PER * 100, NOW);
  assert.equal(r.tier, CONFIG.pass.tiers);
  assert.equal(r.tierUps, CONFIG.pass.tiers - 3);
  assert.equal(p.pass.xp, PER * 103);
  r = addPassXp(p, 500, NOW);
  assert.equal(r.tierUps, 0);
  assert.equal(r.tier, CONFIG.pass.tiers);
  for (const bad of [-50, NaN, Infinity, '200', null]) assert.equal(addPassXp(p, bad, NOW).added, 0);
  const v = passView(p, NOW);
  assert.equal(v.maxed, true);
  assert.equal(v.pct, 100);
  assert.equal(v.xpToNext, 0);
  // grantReward routes pass XP here
  const q = fresh();
  const g = grantReward(q, { passXp: PER + 5 }, NOW);
  assert.equal(g.tierUps, 1);
  assert.equal(q.pass.xp, PER + 5);
});

test('pass: claim one tier or all open rewards; premium only with the premium pass', () => {
  const p = fresh();
  addPassXp(p, PER * 10, NOW); // tier 10
  assert.deepEqual(claimPass(p, NOW, 11), [], 'not reached');
  assert.deepEqual(claimPass(p, NOW, 1, 'premium'), [], 'no premium');
  assert.deepEqual(claimPass(p, NOW, 2, 'free'), [], 'nothing on that track');
  assert.deepEqual(claimPass(p, NOW, 1.5), []);
  assert.deepEqual(claimPass(p, NOW, 1, 'gold'), []);

  const one = claimPass(p, NOW, 1);
  assert.equal(one.length, 1);
  assert.deepEqual([one[0].tier, one[0].track, one[0].credits, one[0].text], [1, 'free', 100, '100 Credits']);
  assert.equal(p.credits, 100);
  assert.deepEqual(claimPass(p, NOW, 1), [], 'claimed once');

  const before = passView(p, NOW);
  const freeOpen = CONFIG.pass.free.slice(1, 10).filter(Boolean).length;
  assert.equal(before.claimable, freeOpen);
  assert.equal(before.premiumLocked, CONFIG.pass.premium.slice(0, 10).filter(Boolean).length);
  const all = claimPass(p, NOW);
  assert.equal(all.length, freeOpen);
  assert.ok(all.every((r) => r.track === 'free'));
  assert.equal(p.credits, sumCredits(CONFIG.pass.free.slice(0, 10)));
  assert.ok(ownsSkin(p, 'synth'), 'tier 10 skin');
  assert.equal(passView(p, NOW).claimable, 0);

  // premium bought for this season: the premium track opens, earlier tiers included
  assert.equal(grantPremium(p, 1, NOW), true);
  assert.deepEqual(p.purchases.passSeasons, [1]);
  const credits = p.credits;
  const prem = claimPass(p, NOW);
  assert.equal(prem.length, CONFIG.pass.premium.slice(0, 10).filter(Boolean).length);
  assert.ok(prem.every((r) => r.track === 'premium'));
  assert.equal(p.credits - credits, sumCredits(CONFIG.pass.premium.slice(0, 10)));
  assert.ok(ownsSkin(p, 'gold'));
  assert.deepEqual(p.pass.claimed.premium, CONFIG.pass.premium.slice(0, 10).map((r, i) => (r ? i + 1 : 0)).filter(Boolean));
  const v = passView(p, NOW);
  assert.equal(v.premium, true);
  assert.equal(v.tiers[0].premiumClaimed, true);
  assert.equal(v.tiers[10].reached, false);

  // a single tier without a track claims both tracks of that tier
  const q = fresh();
  grantPremium(q, null, NOW);
  addPassXp(q, PER * 3, NOW);
  const both = claimPass(q, NOW, 3);
  assert.deepEqual(both.map((r) => r.track), ['free', 'premium']);
});

test('pass: season change pays out what was reached, then starts over; never backwards', () => {
  const p = fresh();
  addPassXp(p, PER * 10 + 100, NOW); // tier 10 in season 1
  claimPass(p, NOW, 1); // tier 1 free claimed by hand
  const credits = p.credits;
  const next = EPOCH + SEASON + 3600000; // season 2
  const r = syncSeason(p, next);
  assert.equal(r.rolledOver, true);
  assert.equal(r.endedSeason, 1);
  assert.equal(r.season, 2);
  const expected = CONFIG.pass.free.slice(1, 10).filter(Boolean);
  assert.equal(r.granted.length, expected.length, 'free tiers 2–10 that were not claimed');
  assert.ok(r.granted.every((g) => g.track === 'free'), 'no premium without the premium pass');
  assert.equal(p.credits - credits, sumCredits(expected));
  assert.ok(ownsSkin(p, 'synth'));
  assert.deepEqual(p.pass, { season: 2, xp: 0, premium: false, claimed: { free: [], premium: [] } });
  assert.deepEqual(syncSeason(p, next + 1000).granted, [], 'once');

  // clock turned back into season 1: the season stays 2, nothing changes
  addPassXp(p, 400, next);
  const back = syncSeason(p, EPOCH + DAY);
  assert.equal(back.rolledOver, false);
  assert.equal(back.season, 2);
  assert.equal(p.pass.season, 2);
  assert.equal(p.pass.xp, 400);
  assert.equal(addPassXp(p, 10, EPOCH + DAY).xp, 410);
  assert.equal(passView(p, EPOCH + DAY).season, 2);
  assert.ok(passView(p, EPOCH + DAY).endsInMs > SEASON, 'counts down to the end of the stored season');

  // premium owned for the ended season → premium rewards too; premium of the new season from
  // purchases.passSeasons
  const q = fresh();
  grantPremium(q, 1, NOW);
  q.purchases.passSeasons.push(3);
  addPassXp(q, PER * 5, NOW);
  const r2 = syncSeason(q, EPOCH + 2 * SEASON + 5); // season 3 (season 2 skipped)
  assert.equal(r2.season, 3);
  assert.equal(r2.endedSeason, 1);
  const free5 = CONFIG.pass.free.slice(0, 5).filter(Boolean);
  const prem5 = CONFIG.pass.premium.slice(0, 5).filter(Boolean);
  assert.equal(r2.granted.length, free5.length + prem5.length);
  assert.ok(ownsSkin(q, 'gold'), 'premium tier 5 skin');
  assert.equal(q.pass.premium, true, 'season 3 was bought');
  assert.equal(passView(q, EPOCH + 2 * SEASON + 5).premium, true);
});

test('pass: a profile without a season adopts the current one; the view matches the sync', () => {
  const p = fresh();
  assert.equal(p.pass.season, 0);
  const view = passView(p, NOW);
  assert.equal(view.season, 1);
  assert.equal(view.tiers.length, CONFIG.pass.tiers);
  const r = syncSeason(p, NOW);
  assert.deepEqual([r.rolledOver, r.granted.length, p.pass.season], [false, 0, 1]);
  addPassXp(p, PER * 4, NOW);
  // a stale view (season ended, not synced yet) already shows the new, empty season
  const later = EPOCH + SEASON + 10;
  const stale = passView(p, later);
  assert.deepEqual([stale.season, stale.tier, stale.claimable], [2, 0, 0]);
  syncSeason(p, later);
  const synced = passView(p, later);
  assert.deepEqual([synced.season, synced.tier, synced.xp], [stale.season, stale.tier, stale.xp]);
  // what the pass writes survives normalisation
  const loaded = normalizeProfile(JSON.parse(JSON.stringify(p)), { now: later });
  assert.deepEqual(loaded.pass, p.pass);
  // garbage in the pass block is repaired by the writers
  const q = fresh();
  q.pass = { season: 'x', xp: -4, premium: 'yes', claimed: { free: [3, 3, 'a', 99], premium: null } };
  addPassXp(q, PER, NOW);
  assert.deepEqual(q.pass, { season: 1, xp: PER, premium: false, claimed: { free: [3], premium: [] } });
});

test('pass: a premium pass confirmed over the season boundary pays that season; a late new purchase moves to the current season, a restore never does', () => {
  const boundary = EPOCH + SEASON; // season 2 starts
  const free12 = CONFIG.pass.free.slice(0, 12).filter(Boolean);
  const prem12 = CONFIG.pass.premium.slice(0, 12).filter(Boolean);
  const atTier12 = () => {
    const p = fresh();
    addPassXp(p, PER * 12, NOW);
    return p;
  };

  // the dialog opened in season 1 (it sells season 1), KAUFEN 35 s after the boundary: the
  // rollover in the grant pays season 1 with its premium track – nothing bought is lost
  const p = atTier12();
  const r = applyPurchase(p, 'pass', boundary + 35000, { season: 1 });
  assert.deepEqual([r.ok, r.changed], [true, true]);
  assert.equal(p.credits, sumCredits(free12) + sumCredits(prem12));
  assert.ok(ownsSkin(p, 'synth') && ownsSkin(p, 'gold'), 'free tier 10 and premium tier 5 skins');
  assert.deepEqual(p.pass, { season: 2, xp: 0, premium: false, claimed: { free: [], premium: [] } }, 'season 2 needs its own pass');
  assert.deepEqual(p.purchases.passSeasons, [1]);
  assert.equal(applyPurchase(p, 'pass', boundary + 40000, { season: 1 }).changed, false, 'the second grant (after the purchase resolved) changes nothing');
  assert.equal(p.credits, sumCredits(free12) + sumCredits(prem12));
  assert.equal(passView(p, boundary + 40000).premium, false);

  // a day check rolled the profile into season 2 before the grant arrived (pending / Ask-to-Buy,
  // store sheet open over midnight): season 1 was paid without premium, so the NEW purchase
  // counts for season 2 – once
  const q = atTier12();
  syncSeason(q, boundary + 3600000);
  assert.equal(grantPremium(q, 1, boundary + 7200000, { restored: false }), true);
  assert.deepEqual([q.pass.season, q.pass.premium], [2, true]);
  assert.deepEqual(q.purchases.passSeasons, [1, 2]);
  assert.equal(passView(q, boundary + 7200000).premium, true);
  assert.equal(grantPremium(q, 1, boundary + 7300000, { restored: false }), true);
  assert.deepEqual(q.purchases.passSeasons, [1, 2], 'idempotent');
  const loaded = normalizeProfile(JSON.parse(JSON.stringify(q)), { now: boundary + 7300000 });
  assert.deepEqual([loaded.pass.premium, loaded.purchases.passSeasons], [true, [1, 2]], 'survives save → load');

  // the same through rewards.applyPurchase (PurchaseService onGrant → main.js): the flag passes as
  // is – restored: false carries, a restore or a missing flag never does
  const viaNew = atTier12();
  syncSeason(viaNew, boundary + 3600000);
  const rn = applyPurchase(viaNew, 'pass', boundary + 7200000, { season: 1, restored: false });
  assert.deepEqual([rn.ok, rn.changed, viaNew.pass.season, viaNew.pass.premium, viaNew.purchases.passSeasons], [true, true, 2, true, [1, 2]]);
  for (const info of [{ season: 1, restored: true }, { season: 1 }]) {
    const viaRestore = atTier12();
    syncSeason(viaRestore, boundary + 3600000);
    const rr = applyPurchase(viaRestore, 'pass', boundary + 7200000, info);
    assert.deepEqual([rr.ok, viaRestore.pass.premium, viaRestore.purchases.passSeasons], [true, false, [1]], JSON.stringify(info));
  }

  // a restore (or a caller that does not say it is a new purchase) never moves an old season
  // into the current one – neither on the same profile nor on a fresh one (new device)
  const s3 = EPOCH + 2 * SEASON + 1000;
  const same = fresh();
  grantPremium(same, 1, NOW, { restored: false });
  syncSeason(same, s3);
  assert.equal(grantPremium(same, 1, s3, { restored: true }), false);
  assert.equal(grantPremium(same, 1, s3, { restored: false }), false, 'season 1 was used in season 1');
  assert.deepEqual(same.purchases.passSeasons, [1]);
  const device = defaultProfile(s3);
  syncSeason(device, s3);
  assert.equal(grantPremium(device, 1, s3, { restored: true }), false);
  assert.equal(grantPremium(device, 1, s3), false);
  assert.deepEqual([device.pass.season, device.pass.premium, device.purchases.passSeasons], [3, false, [1]]);
  const unsynced = defaultProfile(s3); // restore before the first season sync
  assert.equal(grantPremium(unsynced, 1, s3, { restored: true }), false);
  assert.deepEqual([unsynced.pass.season, unsynced.pass.premium], [3, false]);

  // a profile ahead of the clock (one start with the clock 40 days ahead) is in season 2 while the
  // store still sells season 1: the purchase activates the season the pass sheet shows
  const ahead = fresh();
  syncSeason(ahead, NOW + 40 * DAY);
  assert.equal(ahead.pass.season, 2);
  assert.equal(grantPremium(ahead, 1, NOW, { restored: false }), true);
  assert.deepEqual(ahead.purchases.passSeasons, [1, 2]);
  assert.deepEqual([passView(ahead, NOW).season, passView(ahead, NOW).premium], [2, true]);
  assert.equal(syncSeason(ahead, boundary + 1000).rolledOver, false, 'real season 2 arrives: nothing changes');
  assert.equal(ahead.pass.premium, true);
});

test('pass: skins the player owns already are marked – a returning premium buyer is never promised them again', () => {
  for (const r of CONFIG.pass.free.concat(CONFIG.pass.premium)) if (r && r.skin) assert.ok(isRewardSkin(r.skin), `pass skin ${r.skin} is a known skin`);
  assert.equal(isRewardSkin('default'), false);
  assert.equal(isRewardSkin('nope'), false);
  const dup = CONFIG.cosmetics.duplicateCredits;
  assert.equal(rewardText({ skin: 'gold' }, { owned: true }), `Skin „Gold-Chrom“ – besitzt du (+${dup} Credits)`);
  assert.equal(rewardText({ skin: 'gold' }, { owned: false }), 'Skin „Gold-Chrom“');

  // stage 4: every season has its own skins (CONFIG.pass.themes) – season 2 promises its new ones;
  // the theme of season 1 comes back in season 1 + themes.length (the first repeat)
  const s2 = EPOCH + SEASON + 3600000;
  const n = CONFIG.pass.themes.length;
  const sRepeat = EPOCH + n * SEASON + 3600000; // season n + 1 = theme 0 again
  const premiumOf = (theme) => theme.skins.slice(3); // order: free 10/20/30, premium 5/15/25/30
  const newcomer = passView(defaultProfile(s2), s2);
  assert.equal(newcomer.premiumNewSkins, premiumOf(CONFIG.pass.themes[1]).length, 'a new player gets every premium skin');
  assert.ok(newcomer.tiers.every((t) => !t.freeOwned && !t.premiumOwned));
  assert.equal(newcomer.tiers[4].premiumText, 'Skin „' + CONFIG.cosmetics.skins[CONFIG.pass.themes[1].skins[3]].name + '“');

  // season 1: premium bought, tier 30, everything claimed → all 7 skins of theme 0 owned
  const p = fresh();
  grantPremium(p, 1, NOW);
  addPassXp(p, PER * CONFIG.pass.tiers, NOW);
  claimPass(p, NOW);
  assert.ok(CONFIG.pass.themes[0].skins.every((id) => ownsSkin(p, id)));
  const fresh2 = passView(p, s2);
  assert.deepEqual([fresh2.theme.index, fresh2.repeat, fresh2.premiumNewSkins], [1, false, 4], 'season 2 brings new skins, nothing is "owned"');
  assert.ok(fresh2.tiers.every((t) => !t.freeOwned && !t.premiumOwned));
  const skinTiers = (v) => v.tiers.filter((t) => (t.free && t.free.skin) || (t.premium && t.premium.skin));
  const check = (v) => {
    assert.equal(v.season, n + 1);
    assert.deepEqual([v.theme.index, v.repeat], [0, true]);
    assert.equal(v.premium, false);
    assert.equal(v.premiumNewSkins, 0, 'nothing exclusive left to promise');
    for (const t of skinTiers(v)) {
      if (t.free && t.free.skin) {
        assert.equal(t.freeOwned, true);
        assert.match(t.freeText, / – besitzt du \(\+\d+ Credits\)$/);
      }
      if (t.premium && t.premium.skin) {
        assert.equal(t.premiumOwned, true);
        assert.match(t.premiumText, / – besitzt du \(\+\d+ Credits\)$/);
      }
    }
  };
  check(passView(p, sRepeat)); // stale (the repeat season not synced yet)
  syncSeason(p, sRepeat);
  check(passView(p, sRepeat));
  assert.equal(passView(p, sRepeat).repeatText, `Wiederholung – Skins, die du hast, werden zu +${dup} Credits`);
  assert.equal(passView(fresh(), s2).repeatText, null, 'a first run is no repeat');

  // a profile that owns one premium skin of the season: the others are still new
  const q = defaultProfile(s2);
  grantSkin(q, 'nautilus', s2);
  const vq = passView(q, s2);
  assert.equal(vq.premiumNewSkins, premiumOf(CONFIG.pass.themes[1]).length - 1);
  assert.equal(vq.tiers[4].premiumOwned, true);
  assert.equal(vq.tiers[4].premiumText, `Skin „Nautilus“ – besitzt du (+${dup} Credits)`);

  // claiming an owned skin pays the duplicate credits and says so
  grantPremium(p, n + 1, sRepeat, { restored: false });
  addPassXp(p, PER * 5, sRepeat);
  const credits = p.credits;
  const got = claimPass(p, sRepeat, 5, 'premium');
  assert.equal(got.length, 1);
  assert.equal(got[0].text, `Skin „Gold-Chrom“ – besitzt du (+${dup} Credits)`);
  assert.equal(got[0].result.duplicate, true);
  assert.equal(p.credits - credits, dup);
  const after = passView(p, sRepeat).tiers[4];
  assert.deepEqual([after.premiumClaimed, after.premiumOwned, after.premiumText], [true, true, 'Skin „Gold-Chrom“'], 'a claimed cell keeps its plain text');

  // a stale view already counts what the pending rollover will grant (tier 10 Synthwave of season 1
  // unclaimed, the game opened again when its theme returns)
  const r = fresh();
  addPassXp(r, PER * 10, NOW);
  assert.equal(ownsSkin(r, 'synth'), false);
  assert.equal(passView(r, sRepeat).tiers[9].freeOwned, true, 'the season-1 payout grants it');
  syncSeason(r, sRepeat);
  assert.equal(ownsSkin(r, 'synth'), true);
  assert.equal(passView(r, sRepeat).tiers[9].freeOwned, true, 'the view matched the sync');
  // …while the next season's own skin stays new
  const r2 = fresh();
  addPassXp(r2, PER * 10, NOW);
  assert.equal(passView(r2, s2).tiers[9].freeOwned, false, 'season 2 has Koralle at tier 10, the payout grants Synthwave');
});

test('pass: run XP from the summary (minutes, kills, extraction, bosses)', () => {
  const r = CONFIG.pass.runXp;
  const full = { outcome: 'extracted', time: 300, kills: 600, miniBossKills: 2, bossKilled: true };
  assert.equal(runPassXp(full), Math.floor(5 * r.perMinute + 600 * r.perKill + r.extract + 2 * r.miniBoss + r.boss));
  assert.equal(runPassXp({ outcome: 'dead', time: 90, kills: 100, miniBossKills: 0, bossKilled: false }), Math.floor(1.5 * r.perMinute + 100 * r.perKill));
  assert.equal(runPassXp({ outcome: 'dead', time: 59, kills: 0 }), Math.floor((59 / 60) * r.perMinute));
  assert.equal(runPassXp({ outcome: 'dead', zoneCleared: true }), r.boss);
  assert.equal(runPassXp({ time: -5, kills: NaN, miniBossKills: 'many' }), 0);
  assert.equal(runPassXp(null), 0);
});

// ---------------------------------------------------------------------------------------------
// skins

test('skins: buy for credits (reasons), duplicate payout, selection and colours', () => {
  const p = fresh();
  assert.deepEqual(ownedSkins(p), ['default']);
  assert.equal(skinFor(p), null, "'default' keeps the character colour");
  assert.deepEqual(buySkin(p, 'nope'), { ok: false, reason: 'unknown', cost: null, level: 0 });
  assert.equal(buySkin(p, 'synth').reason, 'notForSale');
  assert.equal(buySkin(p, 'default').reason, 'owned');
  const cost = CONFIG.cosmetics.skins.sunset.cost;
  assert.deepEqual(buySkin(p, 'sunset'), { ok: false, reason: 'credits', cost, level: 0 });
  p.credits = cost + 5;
  assert.deepEqual(buySkin(p, 'sunset'), { ok: true, reason: null, cost, level: 1 });
  assert.equal(p.credits, 5);
  assert.equal(selectedSkinId(p), 'sunset', 'a bought skin is worn right away');
  assert.deepEqual(skinFor(p), { color: CONFIG.cosmetics.skins.sunset.color, trail: CONFIG.cosmetics.skins.sunset.trail, effect: null });
  assert.equal(buySkin(p, 'sunset').reason, 'owned');
  assert.equal(p.credits, 5);

  // granted skins are owned, not selected; a second copy pays duplicateCredits
  assert.deepEqual(grantSkin(p, 'toxic', NOW), { ok: true, duplicate: false, credits: 0 });
  assert.equal(selectedSkinId(p), 'sunset');
  const dup = grantReward(p, { skin: 'toxic' }, NOW);
  assert.equal(dup.duplicate, true);
  assert.equal(dup.credits, CONFIG.cosmetics.duplicateCredits);
  assert.equal(p.credits, 5 + CONFIG.cosmetics.duplicateCredits, 'paid once (grantSkin pays, grantReward only reports)');
  assert.deepEqual(grantSkin(p, 'default', NOW), { ok: false, duplicate: false, credits: 0 });
  assert.deepEqual(grantSkin(p, 'bogus', NOW), { ok: false, duplicate: false, credits: 0 });
  assert.deepEqual(ownedSkins(p), ['default', 'toxic', 'sunset'], 'config order');

  assert.equal(selectSkin(p, 'gold'), false, 'not owned');
  assert.equal(selectSkin(p, 'toxic'), true);
  assert.deepEqual(skinFor(p), { color: CONFIG.cosmetics.skins.toxic.color, trail: CONFIG.cosmetics.skins.toxic.trail, effect: null });
  assert.equal(selectSkin(p, 'default'), true);
  assert.equal(skinFor(p), null);

  // survives save → load; a selection of a skin that is not owned falls back to 'default'
  selectSkin(p, 'sunset');
  const loaded = normalizeProfile(JSON.parse(JSON.stringify(p)), { now: NOW });
  assert.deepEqual(loaded.cosmetics, p.cosmetics);
  const q = fresh();
  q.cosmetics.selected = 'prism';
  assert.equal(selectedSkinId(q), 'default');
  assert.equal(skinFor(q), null);
});

test('skins: shop list with sources, prices and affordability; reward texts', () => {
  const p = fresh();
  p.credits = 7000;
  const list = skinsView(p, NOW);
  const later = new Set(CONFIG.pass.themes.slice(1).flatMap((t) => t.skins)); // stage 4: not started yet
  // 2.1: listed in the display order (cosmetics.skinOrder – the bonus skins last), every listed skin once
  assert.deepEqual(list.map((s) => s.id), skinOrder().filter((id) => !later.has(id)));
  assert.deepEqual(list.map((s) => s.id).sort(), SKIN_IDS.filter((id) => !later.has(id)).sort());
  assert.deepEqual(skinsView(p).map((s) => s.id), list.map((s) => s.id), 'without now: the last time the profile saw');
  const by = (id) => list.find((s) => s.id === id);
  assert.equal(by('default').sourceText, 'Standard');
  assert.equal(by('default').owned, true);
  assert.equal(by('default').selected, true);
  assert.equal(by('synth').sourceText, 'Battle Pass · Stufe 10');
  assert.equal(by('gold').sourceText, 'Premium-Pass · Stufe 5');
  assert.equal(by('starter').sourceText, 'Starterpaket');
  assert.equal(by('veteran').sourceText, 'Erfolg „Phantom“');
  assert.equal(by('sunset').sourceText, 'Shop');
  // 2.1: the user's prices of 04.12.2026 (Abendrot 5.000 instead of 6.000, Glutkern 20.000 instead of 80.000)
  assert.deepEqual([by('sunset').cost, by('sunset').costText, by('sunset').affordable], [5000, '5.000', true]);
  assert.deepEqual([by('ember').affordable, by('ember').missing, by('ember').missingText], [false, 13000, '13.000']);
  assert.equal(by('gold').cost, null);
  assert.equal(by('gold').affordable, false);
  assert.ok(list.every((s) => s.id === 'default' || /^#[0-9a-f]{6}$/i.test(s.color)));

  assert.equal(rewardText({ credits: 1500, skin: 'veteran' }), '1.500 Credits + Skin „Veteran“');
  assert.equal(rewardText({ passXp: 50, credits: 200 }), '200 Credits + 50 Pass-XP');
  assert.equal(rewardText({ skin: 'nope' }), '');
  assert.equal(rewardText(null), '');
});

// ---------------------------------------------------------------------------------------------
// stage 4: pass season themes (ARCHITECTURE §15.6)

const atSeason = (s) => EPOCH + (s - 1) * SEASON + 3600000; // one hour into season s

/** '#rrggbb' → OKLab [L, a, b] (Björn Ottosson): lightness, chroma and hue in one perceptual space. */
function oklab(hex) {
  const n = parseInt(hex.slice(1), 16);
  const lin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const r = lin(((n >> 16) & 255) / 255);
  const g = lin(((n >> 8) & 255) / 255);
  const b = lin((n & 255) / 255);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}

/** Perceptual colour distance ΔE_OK (Euclidean in OKLab). */
function dE(a, b) {
  const x = oklab(a);
  const y = oklab(b);
  return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
}

test('pass themes: season s uses theme (s − 1) % n – seasons 1–7 incl. the first repeat; only the skin slots change', () => {
  const T = CONFIG.pass.themes;
  assert.ok(T.length >= 6, 'theme 0 and at least 5 new themes');
  assert.deepEqual(T[0].skins, ['synth', 'toxic', 'ice', 'gold', 'inferno', 'void', 'prism'], 'theme 0 = the stage-3 skins');
  const slots = { free: [10, 20, 30], premium: [5, 15, 25, 30] };
  for (let s = 1; s <= 7; s++) {
    const r = seasonRewards(s);
    const idx = (s - 1) % T.length;
    assert.deepEqual(r.theme, { index: idx, name: T[idx].name, repeat: s > T.length }, `season ${s}`);
    assert.deepEqual(seasonTheme(s), r.theme);
    assert.equal(r.season, s);
    assert.deepEqual([r.free.length, r.premium.length], [CONFIG.pass.tiers, CONFIG.pass.tiers]);
    const skinsAt = (track) => slots[track].map((tier) => r[track][tier - 1].skin);
    assert.deepEqual(skinsAt('free').concat(skinsAt('premium')), T[idx].skins, `season ${s}: free 10/20/30, premium 5/15/25/30`);
    for (const track of ['free', 'premium']) {
      for (let i = 0; i < CONFIG.pass.tiers; i++) {
        const base = CONFIG.pass[track][i];
        if (!base) assert.equal(r[track][i], null);
        else if (base.skin) assert.deepEqual(Object.keys(r[track][i]), Object.keys(base));
        else assert.deepEqual(r[track][i], base, `season ${s} ${track} ${i + 1}: the credits never change`);
      }
    }
  }
  assert.deepEqual(seasonTheme(7), { index: 0, name: T[0].name, repeat: true }, 'season 7: the first repeat');
  assert.deepEqual([seasonTheme(8).index, seasonTheme(8).repeat], [1, true]);
  assert.deepEqual([seasonTheme(0).index, seasonTheme(NaN).index, seasonTheme('x').repeat], [0, 0, false], 'broken input counts as season 1');
  // copies: changing them changes nothing
  const copy = seasonRewards(2);
  copy.free[9].skin = 'gold';
  assert.equal(seasonRewards(2).free[9].skin, T[1].skins[0]);
  assert.equal(CONFIG.pass.free[9].skin, 'synth');
  // the slot every pass skin comes from
  assert.deepEqual(themeOfSkin('kraken'), { index: 1, name: 'Tiefsee', track: 'premium', tier: 25 });
  assert.deepEqual(themeOfSkin('synth'), { index: 0, name: T[0].name, track: 'free', tier: 10 });
  assert.deepEqual([themeOfSkin('holo'), themeOfSkin('default'), themeOfSkin('nope')], [null, null, null]);
});

test('pass themes: one tier, ALLE ABHOLEN and the season-end payout grant the skins of the season concerned', () => {
  const T = CONFIG.pass.themes;
  const p = defaultProfile(atSeason(2));
  addPassXp(p, PER * 10, atSeason(2));
  assert.equal(p.pass.season, 2);
  const one = claimPass(p, atSeason(2), 10, 'free');
  assert.deepEqual(one.map((r) => [r.tier, r.track, r.skin, r.text]), [[10, 'free', 'coral', 'Skin „Koralle“']]);
  assert.ok(ownsSkin(p, 'coral') && !ownsSkin(p, 'synth'), 'season 2 grants its own skin');
  grantPremium(p, 2, atSeason(2), { restored: false });
  const all = claimPass(p, atSeason(2));
  assert.deepEqual(all.filter((r) => r.skin).map((r) => r.skin), ['nautilus'], 'ALLE ABHOLEN: premium tier 5 of the theme');
  assert.ok(all.every((r) => r.tier <= 10));
  // the season ends with tier 30 reached: the open rewards are paid with season-2 skins
  addPassXp(p, PER * 20, atSeason(2));
  const credits = p.credits;
  const sync = syncSeason(p, atSeason(3));
  assert.deepEqual([sync.rolledOver, sync.endedSeason, sync.season], [true, 2, 3]);
  assert.deepEqual(
    sync.granted.filter((g) => g.skin).map((g) => g.track + ':' + g.tier + ':' + g.skin),
    ['premium:15:angler', 'free:20:lagoon', 'premium:25:kraken', 'free:30:jelly', 'premium:30:leviathan'],
  );
  assert.equal(p.credits - credits, sumCredits(sync.granted));
  for (const id of T[1].skins) assert.ok(ownsSkin(p, id), id);
  assert.ok(!T[2].skins.some((id) => ownsSkin(p, id)), 'nothing of the next theme');
  // season 3 shows its own theme, no repeat, every premium skin new
  const v = passView(p, atSeason(3));
  assert.deepEqual([v.season, v.theme, v.repeat, v.repeatText, v.premiumNewSkins], [3, { index: 2, name: T[2].name }, false, null, 4]);
  assert.deepEqual([v.tiers[9].free.skin, v.tiers[29].premium.skin], [T[2].skins[0], T[2].skins[6]]);
  // seasons skipped: only the stored season is paid, with its own theme
  const q = defaultProfile(atSeason(4));
  addPassXp(q, PER * 10, atSeason(4));
  const jump = syncSeason(q, atSeason(6));
  assert.deepEqual([jump.endedSeason, jump.season], [4, 6]);
  assert.deepEqual(jump.granted.filter((g) => g.skin).map((g) => g.skin), [T[3].skins[0]]);
  // the first repeat: the theme of season 1 again, and the pass says so
  const w = passView(p, atSeason(T.length + 1));
  assert.deepEqual([w.season, w.theme.index, w.repeat], [T.length + 1, 0, true]);
  assert.equal(w.repeatText, 'Wiederholung – Skins, die du hast, werden zu +' + CONFIG.cosmetics.duplicateCredits + ' Credits');
});

test('pass themes: 5+ new themes of 7 new skins – German names, sources, valid and clearly distinct colours', () => {
  const T = CONFIG.pass.themes;
  const S = CONFIG.cosmetics.skins;
  assert.equal(new Set(T.map((t) => t.name)).size, T.length, 'theme names are unique');
  assert.equal(new Set(Object.values(S).map((s) => s.name)).size, Object.keys(S).length, 'skin names are unique');
  const seen = new Set();
  for (const t of T) {
    assert.ok(typeof t.name === 'string' && t.name.length >= 3 && t.name.length <= 14, t.name);
    assert.equal(t.skins.length, 7, t.name);
    t.skins.forEach((id, k) => {
      assert.ok(!seen.has(id), `${id} belongs to one theme only`);
      seen.add(id);
      assert.ok(isRewardSkin(id), `${id} is a known skin`);
      assert.equal(S[id].source, k < 3 ? 'pass' : 'premium', `${id}: free slots 'pass', premium slots 'premium'`);
    });
  }
  for (const [id, s] of Object.entries(S)) if (s.source === 'pass' || s.source === 'premium') assert.ok(seen.has(id), `${id} is reachable (in a theme)`);
  // the new skins against every other look: all skins and the runners' own colours (skin 'default')
  const looks = Object.entries(S)
    .filter(([, s]) => s.color)
    .map(([id, s]) => ({ id, color: s.color, trail: s.trail || s.color }))
    .concat(Object.entries(CONFIG.characters).map(([id, c]) => ({ id: 'runner ' + id, color: c.color, trail: c.color })));
  const fresh = T.slice(1).flatMap((t) => t.skins);
  assert.ok(fresh.length >= 35);
  let minShip = Infinity;
  let minPair = Infinity;
  for (const id of fresh) {
    const s = S[id];
    assert.match(s.color, /^#[0-9a-f]{6}$/, id);
    assert.match(s.trail, /^#[0-9a-f]{6}$/, id);
    assert.ok(s.name.length >= 3 && s.name.length <= 14, `${id}: name ${s.name}`);
    assert.ok(s.desc.length >= 15 && s.desc.length <= 60 && /\.$/.test(s.desc), `${id}: one-line description`);
    assert.ok(oklab(s.color)[0] >= 0.5, `${id}: ship bright enough on the dark zone backgrounds`);
    assert.ok(dE(s.color, s.trail) >= 0.1, `${id}: ship and trail differ`);
    for (const o of looks) {
      if (o.id === id) continue;
      const ship = dE(s.color, o.color);
      const pair = ship + dE(s.trail, o.trail);
      minShip = Math.min(minShip, ship);
      minPair = Math.min(minPair, pair);
      assert.ok(ship >= 0.08, `${id} vs ${o.id}: ship colours ΔE ${ship.toFixed(3)} < 0.08`);
      assert.ok(pair >= 0.2, `${id} vs ${o.id}: ship + trail ΔE ${pair.toFixed(3)} < 0.2`);
    }
  }
  // for scale: the closest pair among the stage-3 skins is far below the bar of the new ones
  assert.ok(dE(S.ice.color, S.holo.color) < 0.05 && minShip >= 0.08 && minPair >= 0.2);
});

test('pass themes: the SKINS tab lists started themes (owned skins always) and names the theme of other seasons', () => {
  const T = CONFIG.pass.themes;
  const ids = (v) => v.map((s) => s.id);
  const by = (v, id) => v.find((s) => s.id === id);
  const p = defaultProfile(NOW);
  assert.ok(!T[1].skins.some((id) => ids(skinsView(p, NOW)).includes(id)), 'season 1: no season-2 skins yet');
  const s3 = skinsView(p, atSeason(3));
  assert.ok(T[1].skins.concat(T[2].skins).every((id) => ids(s3).includes(id)), 'seasons 2 and 3 are listed in season 3');
  assert.ok(!T[3].skins.some((id) => ids(s3).includes(id)));
  assert.equal(by(s3, 'comet').sourceText, 'Battle Pass · Stufe 10', 'a skin of this season');
  assert.equal(by(s3, 'kraken').sourceText, 'Premium-Pass „Tiefsee“', 'an earlier theme names itself (its tiers matter only while it runs)');
  assert.equal(by(s3, 'synth').sourceText, 'Battle Pass „' + T[0].name + '“');
  for (const s of s3) assert.ok(s.sourceText.length <= 28, `${s.id}: "${s.sourceText}" fits one row at 360 px`);
  assert.equal(by(skinsView(p, atSeason(T.length + 1)), 'synth').sourceText, 'Battle Pass · Stufe 10', 'the repeat: this season again');
  assert.deepEqual([by(s3, 'kraken').cost, by(s3, 'kraken').affordable], [null, false], 'pass skins are never sold');
  // an owned skin of a later theme is always listed; a profile ahead of the clock lists its season
  grantSkin(p, 'hurricane', NOW);
  assert.ok(ids(skinsView(p, NOW)).includes('hurricane'));
  const ahead = defaultProfile(NOW);
  syncSeason(ahead, atSeason(2));
  assert.ok(ids(skinsView(ahead, NOW)).includes('coral'));
  // once every theme has started, the list is complete
  assert.deepEqual(ids(skinsView(defaultProfile(atSeason(T.length)), atSeason(T.length))), skinOrder(), '2.1: in the display order');
  assert.deepEqual([...skinOrder()].sort(), [...SKIN_IDS].sort());
});
