// 2.0 Phase 6 – Langzeitmotivation, the meta / progression part: daily missions, achievements, the
// collection category and the permanent upgrades for the 2.0 content (ION-STURM with FUNKE / WEBER and
// TEMPEST, the mini-boss PHALANX, the special abilities NOVA / DASH / STORM). Config shape (append-only
// ids), the gates (a mission only comes when the player has its content), the profile values the
// achievements read, the three new sim stats (Spezialkern, Blitzableiter, Bossbrecher) and Kernboost,
// which never locks again (2.0.4: bought levels and the purchase that completes the shop keep it open –
// tests/kernboost.test.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/config.js';
import { DAY_MS, dayIndex, dayKey, keyOfIndex } from '../src/core/time.js';
import * as sim from '../src/game/index.js';
import { abilityCooldown } from '../src/game/abilities.js';
import { spawnBossAt } from '../src/game/bosses.js';
import { damageEnemy } from '../src/game/combat.js';
import { spawnEnemy } from '../src/game/enemies.js';
import { spawnBeam, spawnEye, spawnStrike, spawnTrail, updateHazards } from '../src/game/hazards.js';
import { achievementValue, achievementsView, checkAchievements } from '../src/meta/achievements.js';
import { collectionView } from '../src/meta/collection.js';
import { applyRunToMissions, draftMissions, ensureMissions, missionStat, missionView, swapMission } from '../src/meta/missions.js';
import { UPGRADES_112, defaultProfile, migrateProfile, normalizeProfile } from '../src/meta/profile.js';
import { applyRunResult } from '../src/meta/progression.js';
import { buy, buyOverclock, canBuyOverclock, computeMetaBonuses, overclockCost, overclockUnlocked, upgradesMaxed } from '../src/meta/shop.js';
import { shopModel, upgradeEffectText } from '../src/meta/views.js';

const DT = 1 / 60;
const H = 3600000;
const NOW = Date.UTC(2026, 10, 3, 12); // 2026-11-03 12:00 UTC
const Z4 = CONFIG.zones.findIndex((z) => z.id === 'storm');
const NEW_MISSIONS = ['ionExtract', 'phalanx', 'tempest', 'abilities', 'funke'];
const ZONE_MISSIONS = ['ionExtract', 'tempest', 'funke'];
const OLD_ACHIEVEMENTS = [
  'extract1', 'extract10', 'extract50', 'kills1k', 'kills10k', 'kills100k', 'mini1', 'mini10', 'boss1', 'boss2', 'boss3', 'boss4',
  'funke500', 'phalanx1', 'storm8', 'allBosses', 'heat3', 'heat6', 'heat10', 'combo100', 'combo500', 'level30', 'survive8',
  'evolve1', 'evolveAll', 'runners', 'book50', 'book100', 'daily7', 'login7', 'earn10k', 'overclock10',
];
const NEW_ACHIEVEMENTS = ['nova100', 'dash200', 'voidStorm50', 'phalanx10', 'weber250', 'ionExtract10', 'ionHeat5', 'skins10'];
const NEW_UPGRADES = { abilityCore: 'abilityCooldown', lightningRod: 'hazardDamage', bossBreaker: 'bossDamage' };

const poolById = () => Object.fromEntries(CONFIG.missions.pool.map((d) => [d.id, d]));
const near = (a, b) => Math.abs(a - b) < 1e-9;

/** Every mission id drawn over `days` local days from 2026-11-03. */
function seenOver(profile, days = 150) {
  const seen = new Set();
  for (let d = 0; d < days; d++) for (const m of draftMissions(profile, keyOfIndex(dayIndex('2026-11-03') + d))) seen.add(m.id);
  return seen;
}

/** A RunSummary with neutral values (the shape of game/world.js getRunSummary). */
function runSummary(over = {}) {
  return {
    runId: 'p6', outcome: 'dead', time: 200, kills: 300, level: 12, credits: 400, creditsKept: 120, retention: 0.3, heat: 0,
    bestCombo: 40, zoneIndex: 0, characterId: 'vex', daily: false, weapons: [], passives: {}, evolutions: [], enemyKills: {},
    miniBossKills: 0, bossKilled: false, chestsOpened: 0, abilitiesUsed: { nova: 0, dash: 0, storm: 0 }, ...over,
  };
}

/** A zone-4 world without the director's horde (meta: MetaBonuses or null). */
function bareWorld(seed, meta = null) {
  const w = sim.createWorld({ seed, zoneIndex: Z4, view: { w: 400, h: 866 }, meta });
  for (let i = 0; i < w.enemies.count; i++) w.enemies.items[i].alive = false;
  w.enemies.sweep();
  w.events.clear();
  return w;
}

/** Runs only the hazards until the player is first hurt (or `s` seconds); → damage of that hit. */
function firstHit(w, s = 2) {
  const before = w.damageTaken;
  for (let t = 0; t < s && w.damageTaken === before; t += DT) {
    updateHazards(w, DT);
    w.hazards.sweep();
    w.player.iframes = Math.max(0, w.player.iframes - DT);
  }
  return w.damageTaken - before;
}

function steps(w, n) {
  for (let i = 0; i < n; i++) {
    sim.stepWorld(w, DT, { mx: 0, my: 0 });
    w.events.clear();
    while (w.state === 'levelup') sim.applyChoice(w, 0);
  }
}

// ---------------------------------------------------------------------------------------------
// daily missions

test('missions: five new types appended for the 2.0 content, tiers harder and never paying less', () => {
  const ids = CONFIG.missions.pool.map((d) => d.id);
  assert.deepEqual(ids.slice(-5), NEW_MISSIONS, 'appended: the older ids keep their place');
  assert.equal(new Set(ids).size, ids.length);
  const P = poolById();
  for (const id of NEW_MISSIONS) {
    const d = P[id];
    assert.equal(d.n.length, d.reward.length, id);
    assert.ok(['sum', 'max'].includes(d.mode), id);
    for (let t = 1; t < d.n.length; t++) assert.ok(d.n[t] > d.n[t - 1] && d.reward[t] >= d.reward[t - 1], id + ' tier ' + t);
  }
  for (const id of ZONE_MISSIONS) assert.equal(P[id].zone, Z4, id + ' plays in ION-STURM');
  assert.equal(P.phalanx.zone, undefined, 'PHALANX comes in every zone');
  assert.equal(P.tempest.stat, 'kills_' + CONFIG.zones[Z4].boss);
  assert.ok(P.tempest.minKills >= 1 && P.phalanx.minKills >= 1, 'the boss missions wait for the first win');
  assert.ok(CONFIG.bosses.miniTypes.includes('phalanx'));
});

test('missions: zone-4 missions only with ION-STURM unlocked, PHALANX / TEMPEST after the first one beaten', () => {
  const fresh = defaultProfile(NOW);
  const s0 = seenOver(fresh);
  for (const id of [...ZONE_MISSIONS, 'phalanx']) assert.ok(!s0.has(id), id + ' waits for its content');
  // 2.0: the special attacks unlock with their zone boss – a new player has no button, so no mission
  assert.ok(!s0.has('abilities'), 'the special-attack mission waits for the first unlocked special attack');
  const nova = defaultProfile(NOW);
  nova.zoneBest[0].cleared = true; // OVERSEER beaten: NEON NOVA unlocked
  assert.ok(seenOver(nova).has('abilities'), 'one special attack unlocked: the mission comes');

  const z3 = defaultProfile(NOW);
  z3.zonesUnlocked = Z4; // VOID-KERN open, ION-STURM not yet
  const s3 = seenOver(z3);
  for (const id of ZONE_MISSIONS) assert.ok(!s3.has(id), id + ' before ION-STURM');

  const z4 = defaultProfile(NOW);
  z4.zonesUnlocked = Z4 + 1;
  const s4 = seenOver(z4);
  assert.ok(s4.has('ionExtract') && s4.has('funke'), 'ION-STURM open: its missions come');
  assert.ok(!s4.has('tempest'), 'TEMPEST waits for the first win');
  assert.ok(!s4.has('phalanx'), 'PHALANX waits for the first win');
  z4.collection.enemies.boss4 = 1;
  z4.collection.enemies.phalanx = 2;
  const s4b = seenOver(z4);
  assert.ok(s4b.has('tempest') && s4b.has('phalanx'));

  // a TEMPEST beaten in a daily (ION-STURM still locked): PHALANX yes, the zone mission not
  const daily = defaultProfile(NOW);
  daily.collection.enemies.boss4 = 1;
  daily.collection.enemies.phalanx = 1;
  const sd = seenOver(daily);
  assert.ok(sd.has('phalanx') && !sd.has('tempest'));
  // the gates read a saved profile the same way
  const loaded = normalizeProfile(JSON.parse(JSON.stringify(z4)), { now: NOW });
  assert.deepEqual(seenOver(loaded, 40), seenOver(z4, 40));
});

test('missions: swaps and a damaged list draw from the same gated pool', () => {
  const gated = new Set([...ZONE_MISSIONS, 'phalanx', 'abilities']);
  for (let d = 0; d < 40; d++) {
    const t = NOW + d * DAY_MS;
    const p = defaultProfile(t);
    ensureMissions(p, t);
    assert.equal(swapMission(p, 0, t), true);
    p.missions.list.pop(); // a damaged list of the same day is topped up
    ensureMissions(p, t);
    assert.equal(p.missions.list.length, CONFIG.missions.perDay);
    for (const m of p.missions.list) assert.ok(!gated.has(m.id), m.id + ' on ' + dayKey(t));
  }
});

test('missions: the new stats read the run summary', () => {
  const s = runSummary({ outcome: 'extracted', zoneIndex: Z4, heat: 2, enemyKills: { funke: 640, phalanx: 1, boss4: 1, weber: 20 }, abilitiesUsed: { nova: 3, dash: 7, storm: 2 } });
  assert.equal(missionStat(s, 'abilitiesUsed'), 12, 'all three together');
  assert.equal(missionStat({ abilitiesUsed: { nova: 2, laser: 9 } }, 'abilitiesUsed'), 2, 'only CONFIG.abilities.order');
  assert.equal(missionStat(s, 'kills_funke'), 640);
  assert.equal(missionStat(s, 'kills_phalanx'), 1);
  assert.equal(missionStat(s, 'kills_boss4'), 1);
  assert.equal(missionStat(s, 'kills_glitch'), 0);
  assert.equal(missionStat(s, 'zoneExtractions', Z4), 1);
  assert.equal(missionStat(s, 'zoneExtractions', 0), 0, 'another zone');
  assert.equal(missionStat(s, 'zoneExtractions'), 0, 'without a zone');
  assert.equal(missionStat({ ...s, outcome: 'dead' }, 'zoneExtractions', Z4), 0, 'a death is no extraction');
  const bad = { abilitiesUsed: { nova: -4, dash: NaN, storm: 'x' }, enemyKills: { funke: Infinity, phalanx: '3' } };
  assert.deepEqual([missionStat(bad, 'abilitiesUsed'), missionStat(bad, 'kills_funke'), missionStat(bad, 'kills_phalanx')], [0, 0, 0]);
  assert.deepEqual([missionStat(null, 'kills_funke'), missionStat({ abilitiesUsed: [5] }, 'abilitiesUsed'), missionStat(s, 'kills_')], [0, 0, 0]);
});

test('missions: progress, rewards, texts and icons of the new missions', () => {
  const P = poolById();
  const p = defaultProfile(NOW);
  p.zonesUnlocked = Z4 + 1;
  p.collection.enemies.boss4 = 1;
  p.missions = {
    day: dayKey(NOW),
    list: [{ id: 'ionExtract', tier: 1, progress: 0, done: false }, { id: 'tempest', tier: 0, progress: 0, done: false }, { id: 'abilities', tier: 0, progress: 0, done: false }],
    swaps: 0,
  };
  const v = missionView(p, NOW);
  assert.deepEqual(v.map((m) => m.text), ['Extrahiere 2× im Ion-Sturm', 'Besiege TEMPEST', 'Setze 8 Spezialattacken ein']);
  assert.deepEqual(v.map((m) => m.icon), ['portal', 'boss4', 'nova']);
  assert.deepEqual(v.map((m) => m.target), [2, 1, 8]);

  const run = (over) => runSummary({ outcome: 'extracted', zoneIndex: Z4, ...over });
  assert.deepEqual(applyRunToMissions(p, run({ zoneIndex: Z4 - 1, abilitiesUsed: { nova: 3, dash: 2, storm: 1 } }), NOW), []);
  assert.deepEqual(p.missions.list.map((m) => m.progress), [0, 0, 6], 'an extraction in VOID-KERN is not one in ION-STURM');
  const credits = p.credits;
  const done = applyRunToMissions(p, run({ enemyKills: { boss4: 1 }, abilitiesUsed: { nova: 1, dash: 1, storm: 0 } }), NOW + H);
  assert.deepEqual(done.map((m) => m.id), ['tempest', 'abilities']);
  // 2.1 (decision 11): a profile that has opened ION-STURM is paid × 3 (tests/economy-2.1.test.mjs)
  assert.equal(p.credits - credits, (P.tempest.reward[0] + P.abilities.reward[0]) * 3);
  assert.equal(p.missions.list[0].progress, 1);
  assert.deepEqual(applyRunToMissions(p, run({ outcome: 'dead' }), NOW + 2 * H), [], 'a death in ION-STURM counts nothing');
  const last = applyRunToMissions(p, run({ daily: true }), NOW + 3 * H);
  assert.deepEqual(last, [{ id: 'ionExtract', text: 'Extrahiere 2× im Ion-Sturm', reward: P.ionExtract.reward[1] * 3, passXp: CONFIG.missions.passXp }], 'a daily run there counts too');
  assert.equal(p.stats.missionsDone, 3);

  const q = defaultProfile(NOW);
  q.zonesUnlocked = Z4 + 1;
  q.missions = { day: dayKey(NOW), list: [{ id: 'funke', tier: 0, progress: 0, done: false }, { id: 'phalanx', tier: 1, progress: 0, done: false }, { id: 'ionExtract', tier: 0, progress: 0, done: false }], swaps: 0 };
  const w = missionView(q, NOW);
  assert.deepEqual(w.map((m) => m.text), ['Besiege ' + P.funke.n[0] + ' Funken', 'Besiege die PHALANX 2×', 'Extrahiere im Ion-Sturm']);
  assert.deepEqual(w.map((m) => m.icon), ['funke', 'phalanx', 'portal']);
  applyRunToMissions(q, run({ enemyKills: { funke: 300, phalanx: 1 } }), NOW);
  applyRunToMissions(q, run({ zoneIndex: 0, outcome: 'dead', enemyKills: { phalanx: 1 } }), NOW + H);
  assert.deepEqual(q.missions.list.map((m) => [m.progress, m.done]), [[300, false], [2, true], [1, true]], 'PHALANX counts in every zone');
});

// ---------------------------------------------------------------------------------------------
// achievements

test('achievements: eight new ones appended in 2.0 (40), five relic ones and the weekly one in 2.2 (46), the old ids unchanged, credit rewards', () => {
  const ids = CONFIG.achievements.map((a) => a.id);
  assert.equal(ids.length, 51); // 2.2 A: + the five depths of DER ABGRUND (abyss5 … abyss25, after weekly4)
  assert.equal(new Set(ids).size, ids.length);
  assert.deepEqual(ids.slice(0, OLD_ACHIEVEMENTS.length), OLD_ACHIEVEMENTS, 'ids never change, new ones only at the end');
  assert.deepEqual(ids.slice(OLD_ACHIEVEMENTS.length, OLD_ACHIEVEMENTS.length + NEW_ACHIEVEMENTS.length), NEW_ACHIEVEMENTS);
  // 2.2 (PLAN-2.2.md §2): one per relic, at the end, a title and never credits
  const RELIC_ACHIEVEMENTS = ['relicGlass', 'relicSolo', 'relicSilence', 'relicStormfront', 'relicRush'];
  const relicStart = OLD_ACHIEVEMENTS.length + NEW_ACHIEVEMENTS.length;
  assert.deepEqual(ids.slice(relicStart, relicStart + RELIC_ACHIEVEMENTS.length), RELIC_ACHIEVEMENTS);
  // 2.2 C (PLAN-2.2.md §3): the weekly challenge's one, after the relic ones – its skin, never credits
  assert.deepEqual(ids.slice(relicStart + RELIC_ACHIEVEMENTS.length), ['weekly4', 'abyss5', 'abyss10', 'abyss15', 'abyss20', 'abyss25']);
  assert.deepEqual(CONFIG.achievements.find((x) => x.id === 'weekly4').reward, { skin: 'beacon' }, 'weekly4: the skin only');
  for (const id of RELIC_ACHIEVEMENTS) {
    const a = CONFIG.achievements.find((x) => x.id === id);
    assert.deepEqual(Object.keys(a.reward), ['title'], id + ': a title only');
    assert.equal(a.n, 1, id);
    assert.equal(CONFIG.relics[a.relic].win, a.id, id + ': the relic names it as its own');
    assert.equal(a.stat, 'relicWins_' + a.relic, id);
    assert.equal(a.icon, CONFIG.relics[a.relic].icon, id + ': the relic\'s icon');
  }
  assert.deepEqual(CONFIG.relics.order.map((r) => CONFIG.relics[r].win), RELIC_ACHIEVEMENTS, 'one per relic, in the relics\' order');
  for (const r of CONFIG.relics.order) assert.ok(ids.includes(CONFIG.relics[r].unlock), r + ': unlocked by an existing achievement');
  const fresh = defaultProfile(NOW);
  for (const id of NEW_ACHIEVEMENTS) {
    const a = CONFIG.achievements.find((x) => x.id === id);
    assert.deepEqual(Object.keys(a.reward), ['credits'], id + ': credits only');
    assert.ok(a.reward.credits >= 500 && a.n >= 5, id);
    assert.equal(achievementValue(fresh, a.stat), 0, id + ' starts at 0');
  }
  assert.deepEqual(checkAchievements(fresh, NOW), []);
  const icons = Object.fromEntries(achievementsView(fresh).map((a) => [a.id, a.icon]));
  assert.deepEqual(NEW_ACHIEVEMENTS.map((id) => icons[id]), ['nova', 'dash', 'storm', 'phalanx', 'weber', 'portal', 'heat', 'skins']);
  assert.equal(icons.phalanx1, 'phalanx', 'a mini-boss achievement shows the mini-boss');
  assert.equal(icons.funke500, 'funke');
});

test('achievements: ability uses, ION-STURM extractions and heat, PHALANX and WEBER kills over many runs', () => {
  const p = defaultProfile(NOW);
  p.zonesUnlocked = Z4 + 1;
  const got = [];
  for (let i = 0; i < 10; i++) {
    const r = applyRunResult(p, runSummary({
      runId: 'run-' + i, outcome: 'extracted', zoneIndex: Z4, heat: i < 9 ? 4 : 5,
      enemyKills: { phalanx: 1, weber: 25, funke: 10 }, abilitiesUsed: { nova: 10, dash: 20, storm: 5 },
    }), { now: NOW + i * H });
    got.push(r.achievements.map((a) => a.id).filter((id) => NEW_ACHIEVEMENTS.includes(id)));
    if (i === 8) {
      const view = Object.fromEntries(achievementsView(p).map((a) => [a.id, a]));
      assert.deepEqual(['nova100', 'ionExtract10', 'ionHeat5'].map((id) => view[id].progressText), ['90 / 100', '9 / 10', '4 / 5']);
    }
  }
  assert.ok(got.slice(0, 9).every((l) => l.length === 0), 'nothing before the thresholds');
  assert.deepEqual(got[9], ['nova100', 'dash200', 'voidStorm50', 'phalanx10', 'weber250', 'ionExtract10', 'ionHeat5']);
  assert.deepEqual([p.stats.novaUses, p.stats.dashUses, p.stats.stormUses], [100, 200, 50]);
  assert.deepEqual(p.zoneBest[Z4], { time: 200, credits: 120, cleared: false, extractions: 10, extractHeat: 5 });
  assert.deepEqual([p.collection.enemies.phalanx, p.collection.enemies.weber], [10, 250]);
  // the counters survive save → load
  const loaded = normalizeProfile(JSON.parse(JSON.stringify(p)), { now: NOW + DAY_MS });
  assert.deepEqual([loaded.stats.novaUses, loaded.zoneBest[Z4].extractions, loaded.zoneBest[Z4].extractHeat], [100, 10, 5]);

  // heat and extractions count per zone: a hot extraction in zone 1 or a death in ION-STURM is none
  const q = defaultProfile(NOW);
  applyRunResult(q, runSummary({ runId: 'z1', outcome: 'extracted', zoneIndex: 0, heat: 9 }), { now: NOW });
  applyRunResult(q, runSummary({ runId: 'z4', outcome: 'dead', zoneIndex: Z4, heat: 8 }), { now: NOW + H });
  assert.deepEqual([achievementValue(q, 'zoneHeat0'), achievementValue(q, 'zoneExtract0'), achievementValue(q, 'zoneHeat' + Z4), achievementValue(q, 'zoneExtract' + Z4)], [9, 1, 0, 0]);
  assert.ok(!q.achievements.ionHeat5);
});

test('achievements: Garderobe counts owned skins without the standard one', () => {
  const p = defaultProfile(NOW);
  const skins = Object.keys(CONFIG.cosmetics.skins).filter((id) => id !== 'default');
  p.cosmetics.owned = ['default', ...skins.slice(0, 9)];
  assert.equal(achievementValue(p, 'skinsOwned'), 9);
  assert.ok(!checkAchievements(p, NOW).some((a) => a.id === 'skins10'));
  p.cosmetics.owned.push(skins[9], 'nope');
  assert.equal(achievementValue(p, 'skinsOwned'), 10, 'unknown ids do not count');
  const got = checkAchievements(p, NOW).find((a) => a.id === 'skins10');
  assert.deepEqual([got.name, got.icon, got.rewardText], ['Garderobe', 'skins', '1.500 Credits']);
});

// ---------------------------------------------------------------------------------------------
// a real run

test('a real ION-STURM run: abilities, extraction and the book flow from getRunSummary into the profile', () => {
  const w = sim.createWorld({ seed: 'p6-real', zoneIndex: Z4, view: { w: 400, h: 866 }, runId: 'p6-real' });
  w.debug.god = true;
  assert.ok(sim.useAbility(w, 'nova'));
  assert.ok(sim.useAbility(w, 'storm'));
  sim.cheats.openPortal(w);
  for (let i = 0; i < 600 && w.state !== 'portal'; i++) {
    w.player.x = w.portal.x;
    w.player.y = w.portal.y;
    steps(w, 1);
  }
  assert.equal(w.state, 'portal');
  assert.ok(sim.chooseExtraction(w, true));
  const s = sim.getRunSummary(w);
  assert.deepEqual([s.outcome, s.zoneIndex], ['extracted', Z4]);
  assert.deepEqual(s.abilitiesUsed, { nova: 1, dash: 0, storm: 1 });
  assert.deepEqual([missionStat(s, 'abilitiesUsed'), missionStat(s, 'zoneExtractions', Z4)], [2, 1]);

  const p = defaultProfile(NOW);
  p.zonesUnlocked = Z4 + 1;
  const r = applyRunResult(p, s, { now: NOW });
  assert.deepEqual([p.stats.novaUses, p.stats.dashUses, p.stats.stormUses], [1, 0, 1]);
  assert.deepEqual([p.zoneBest[Z4].extractions, p.zoneBest[Z4].extractHeat], [1, 0]);
  const book = r.collectionNew.filter((e) => e.category === 'abilities').map((e) => e.id);
  assert.deepEqual(book, ['nova', 'storm'], 'used once in a run: in the book');
  const cat = collectionView(p).categories.find((c) => c.id === 'abilities');
  assert.deepEqual(cat.entries.map((e) => e.unlocked), [true, false, true]);
});

// ---------------------------------------------------------------------------------------------
// permanent upgrades

test('upgrades: Spezialkern, Blitzableiter and Bossbrecher appended, each with its own stat (base 1)', () => {
  const ids = Object.keys(CONFIG.shop.upgrades);
  assert.equal(ids.length, 19);
  assert.deepEqual(ids.slice(-3), Object.keys(NEW_UPGRADES), 'appended: display order, nothing else moves');
  assert.deepEqual(ids.slice(-3).map((id) => CONFIG.shop.upgrades[id].name), ['Spezialkern', 'Blitzableiter', 'Bossbrecher']);
  for (const [id, stat] of Object.entries(NEW_UPGRADES)) {
    const u = CONFIG.shop.upgrades[id];
    assert.equal(CONFIG.stats.base[stat], 1, stat);
    assert.equal(u.maxLevel, u.cost.length, id);
    assert.deepEqual(Object.keys(u.mods), ['pct'], id);
    assert.deepEqual(Object.keys(u.mods.pct), [stat], id);
    assert.equal(u.effect, undefined, id);
    assert.ok(u.cost[0] >= 150 && u.cost[0] <= 300, id + ': the first level is an early purchase');
    for (let l = 1; l < u.cost.length; l++) assert.ok(u.cost[l] > u.cost[l - 1], id + ': prices rise');
  }
  const p = defaultProfile(NOW);
  Object.assign(p.upgrades, { abilityCore: 3, lightningRod: 5, bossBreaker: 2 });
  const meta = computeMetaBonuses(p);
  assert.deepEqual(meta.pct, { abilityCooldown: -0.12, hazardDamage: -0.3, bossDamage: 0.12 });
  assert.deepEqual(meta.add, {});
  const w = sim.createWorld({ seed: 'p6-up', meta });
  assert.ok(near(w.stats.abilityCooldown, 0.88) && near(w.stats.hazardDamage, 0.7) && near(w.stats.bossDamage, 1.12), JSON.stringify(w.stats));
  const plain = sim.createWorld({ seed: 'p6-up' });
  assert.deepEqual([plain.stats.abilityCooldown, plain.stats.hazardDamage, plain.stats.bossDamage], [1, 1, 1]);
  const daily = sim.createWorld({ seed: 'p6-up', daily: true, meta });
  assert.deepEqual([daily.stats.abilityCooldown, daily.stats.hazardDamage, daily.stats.bossDamage], [1, 1, 1], 'the daily knows no shop bonus');
  // shop texts
  assert.deepEqual(
    [upgradeEffectText('abilityCore', 3), upgradeEffectText('lightningRod', 5), upgradeEffectText('bossBreaker', 2), upgradeEffectText('bossBreaker', 0)],
    ['-12 % Spezial-Abklingzeit', '-30 % Blitz- und Minenschaden', '+12 % Bossschaden', '–'],
  );
  const row = shopModel(p, null, NOW).upgrades.find((u) => u.id === 'abilityCore');
  assert.deepEqual([row.level, row.maxLevel, row.effectNow, row.effectNext, row.icon], [3, 5, '-12 % Spezial-Abklingzeit', '-16 % Spezial-Abklingzeit', 'sparkle']);
});

test('Kernboost: a 1.1.2 player who had it keeps it open (user decision 02.12.2026) – the three new upgrades never lock it', () => {
  const OLD = Object.keys(CONFIG.shop.upgrades).filter((id) => !(id in NEW_UPGRADES));
  assert.deepEqual(OLD, [...UPGRADES_112], 'the 16 upgrades of 1.1.2');
  // a 1.1.2 save (version 2): the 16 upgrades maxed, no entries for the new ids
  const old = (overclock, maxed = OLD) => {
    const raw = defaultProfile(NOW);
    raw.version = 2;
    delete raw.overclockOpen;
    for (const id of OLD) raw.upgrades[id] = maxed.includes(id) ? CONFIG.shop.upgrades[id].maxLevel : 1;
    for (const id in NEW_UPGRADES) delete raw.upgrades[id];
    raw.overclock = overclock;
    raw.credits = 1e6;
    return migrateProfile(JSON.parse(JSON.stringify(raw)), 2, { now: NOW });
  };
  const had = old(5);
  assert.equal(had.overclockOpen, true);
  assert.equal(overclockUnlocked(had), true);
  assert.equal(had.overclock, 5, 'bought levels are kept');
  assert.deepEqual(buyOverclock(had), { ok: true, reason: null, cost: overclockCost(5), level: 6 }, 'buying goes on');
  assert.equal(old(0).overclockOpen, true, 'unlocked but never bought: open as well');
  assert.equal(old(0, OLD.slice(1)).overclockOpen, false, 'one 1.1.2 upgrade short of max: it was never open');
  // it stays open through every later load
  const again = normalizeProfile(JSON.parse(JSON.stringify(had)), { now: NOW });
  assert.equal(again.overclockOpen, true);
  // 2.0.4: `had` holds bought levels, which keep it open by themselves – the base here never had it
  assert.equal(normalizeProfile({ ...JSON.parse(JSON.stringify(old(0, OLD.slice(1)))), overclockOpen: 'yes' }, { now: NOW }).overclockOpen, false, 'only true counts');
});

test('Kernboost: a profile that never had it waits for every upgrade at max – the last purchase opens it for good at once', () => {
  const OLD = Object.keys(CONFIG.shop.upgrades).filter((id) => !(id in NEW_UPGRADES));
  // a 2.0 profile (never unlocked, so no Kernboost level): the 16 older upgrades maxed, the three new ones at 0
  const raw = defaultProfile(NOW);
  for (const id of OLD) raw.upgrades[id] = CONFIG.shop.upgrades[id].maxLevel;
  for (const id in NEW_UPGRADES) delete raw.upgrades[id];
  raw.overclock = 0;
  raw.credits = 1e6;
  const p = normalizeProfile(JSON.parse(JSON.stringify(raw)), { now: NOW });
  assert.equal(p.overclockOpen, false);
  for (const id in NEW_UPGRADES) assert.equal(p.upgrades[id], 0, id + ' starts at 0');
  assert.deepEqual(upgradesMaxed(p), { done: OLD.length, total: OLD.length + 3 });
  assert.equal(overclockUnlocked(p), false);
  assert.equal(canBuyOverclock(p).reason, 'locked');
  assert.equal(buy(p, 'overclock').ok, false);
  assert.equal(p.overclock, 0);
  assert.equal(shopModel(p, null, NOW).overclock.needText, 'Alle Upgrades auf Max: ' + OLD.length + '/' + (OLD.length + 3));
  // level by level: locked until the last level of the last new upgrade – that purchase writes the unlock
  // into the profile right away (2.0.4: before, only the next load did)
  const order = [];
  for (const id in NEW_UPGRADES) for (let l = 0; l < CONFIG.shop.upgrades[id].maxLevel; l++) order.push(id);
  for (const id of order) {
    assert.equal(overclockUnlocked(p), false);
    assert.equal(p.overclockOpen, false);
    assert.equal(buy(p, 'upgrade', id).ok, true, id);
  }
  assert.equal(overclockUnlocked(p), true);
  assert.equal(p.overclockOpen, true, 'written by the purchase, no load needed');
  assert.deepEqual(buyOverclock(p), { ok: true, reason: null, cost: overclockCost(0), level: 1 });
  assert.equal(normalizeProfile(JSON.parse(JSON.stringify(p)), { now: NOW }).overclockOpen, true, 'every upgrade at max: open for good');
});

// ---------------------------------------------------------------------------------------------
// the new sim stats

test('Spezialkern: a cooldown starts × stats.abilityCooldown, the HUD ring (cd / max) starts full', () => {
  const levels = { nova: 3, dash: 1, storm: 2 };
  const w = sim.createWorld({ seed: 'p6-cd', meta: { add: {}, pct: { abilityCooldown: -0.2 }, abilities: levels } });
  const plain = sim.createWorld({ seed: 'p6-cd', meta: { add: {}, pct: {}, abilities: levels } });
  w.debug.god = true;
  for (const key of CONFIG.abilities.order) {
    const base = abilityCooldown(key, levels[key]);
    assert.equal(plain.abilities[key].max, base);
    assert.ok(sim.useAbility(w, key) && sim.useAbility(plain, key), key);
    assert.equal(plain.abilities[key].cd, base, key + ': without the upgrade nothing changes');
    assert.ok(near(w.abilities[key].cd, base * 0.8), key + ': ' + w.abilities[key].cd);
    assert.equal(w.abilities[key].max, w.abilities[key].cd, key + ': full ring');
  }
  steps(w, Math.ceil((abilityCooldown('nova', 3) * 0.8) / DT) + 2);
  assert.equal(sim.abilityReady(w, 'nova'), true, 'back after 80 % of the time');
  const d = sim.createWorld({ seed: 'p6-cd', daily: true, meta: { add: {}, pct: { abilityCooldown: -0.2 }, abilities: levels } });
  assert.ok(sim.useAbility(d, 'nova'));
  assert.equal(d.abilities.nova.cd, abilityCooldown('nova', 1), 'the daily: level 1, no Spezialkern');
});

test('Blitzableiter: strikes, mines, trails, beams and the storm eye hurt the player × stats.hazardDamage – the horde takes the full strike', () => {
  const meta = { add: {}, pct: { hazardDamage: -0.3 } };
  const cases = {
    strike: (w, p) => spawnStrike(w, p.x, p.y, 46, 0.8, 40, 30, false),
    mine: (w, p) => {
      spawnStrike(w, p.x, p.y, 34, 0.8, 40, 0, true).style = 1;
    },
    trail: (w, p) => spawnTrail(w, p.x - 30, p.y, p.x + 30, p.y, 5, 0.12, 0.5, 20),
    beam: (w, p) => {
      const boss = spawnBossAt(w, 'boss4', 2, p.x + 100, p.y);
      spawnBeam(w, boss, boss.bossSlot, Math.PI, 0, 200, 7, 0.6, 2, 18);
    },
    eye: (w, p) => {
      spawnEye(w, p.x + 300, p.y, 200, 100, 0.6, 2, 10);
    },
  };
  const want = { strike: [40, 28], mine: [40, 28], trail: [20, 14], beam: [18, 13], eye: [10, 7] };
  for (const kind in cases) {
    const got = [null, meta].map((m) => {
      const w = bareWorld('p6-hz-' + kind, m);
      assert.equal(w.stats.armor, 0);
      cases[kind](w, w.player);
      return firstHit(w);
    });
    assert.deepEqual(got, want[kind], kind);
  }
  // enemies in a strike take its full damage either way
  const hp = [null, meta].map((m) => {
    const w = bareWorld('p6-hz-horde', m);
    const p = w.player;
    const e = spawnEnemy(w, 'brute', p.x + 20, p.y, false, false, null);
    spawnStrike(w, p.x, p.y, 46, 0.8, 40, 30, false);
    firstHit(w);
    return e.maxHp - e.hp;
  });
  assert.ok(hp[0] > 0 && hp[0] === hp[1], 'enemy damage ' + hp.join(' / '));
});

test('Bossbrecher: hits on bosses and mini-bosses × stats.bossDamage (before the PHALANX shield), the horde unchanged', () => {
  const hit = (meta) => {
    const w = bareWorld('p6-boss', meta);
    w.stats.crit = 0;
    const p = w.player;
    const hunter = spawnBossAt(w, 'hunter', 1, p.x + 200, p.y);
    const zone = spawnBossAt(w, 'boss4', 2, p.x - 200, p.y);
    const phalanx = spawnBossAt(w, 'phalanx', 1, p.x, p.y + 200);
    phalanx.face = 0; // facing +x: a hit from +x is a front hit
    const brute = spawnEnemy(w, 'brute', p.x, p.y - 150, false, false, null);
    return [
      damageEnemy(w, hunter, 100, 0, 0, 0),
      damageEnemy(w, zone, 100, 1, 0, 0),
      damageEnemy(w, phalanx, 100, -1, 0, 0),
      damageEnemy(w, phalanx, 100, 1, 0, 0),
      damageEnemy(w, brute, 10, 0, 1, 0),
    ];
  };
  const block = CONFIG.bosses.phalanx.shield.block;
  // 2.0 QA: hits are no longer rounded – a shielded hit keeps its fraction (compared without float noise)
  const r6 = (a) => a.map((v) => Math.round(v * 1e6) / 1e6);
  assert.deepEqual(r6(hit(null)), r6([100, 100, 100 * (1 - block), 100, 10]));
  assert.deepEqual(r6(hit({ add: {}, pct: { bossDamage: 0.3 } })), r6([130, 130, 130 * (1 - block), 130, 10]));
});
