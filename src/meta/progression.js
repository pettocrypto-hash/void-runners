// Run results → profile (ARCHITECTURE §13.4, §14.5). Pure: no DOM, no Date – main.js passes `now` (ms).
//
//   applyRunResult(profile, summary, { now, hints = false }) → RunReward   mutates profile,
//                                                     idempotent per runId
//   RunReward = { credits (the run's kept credits, credited), balance (after everything below),
//                 heatBefore, heatAfter, heatCap (2.1: the heat cap of the run's zone | null),
//                 zoneUnlocked: index | null,
//                 records: [{ key: 'time' | 'kills' | 'level' | 'combo' | 'credits', value, prev }],
//                 firstExtraction, firstBossKill, duplicate,
//                 firstDeath,                    (extra, for the one-time death explanation)
//                 // stage 3
//                 runId, balanceBefore, bonusCredits (missions, daily, achievements, season end:
//                 balanceBefore + credits + bonusCredits = balance – count the balance up from there),
//                 missions: [{ id, text, reward, passXp }]          newly completed (credited),
//                 achievements: [{ id, name, desc, reward, rewardText, icon }]   newly unlocked (paid),
//                 collectionNew: [{ category, id, name, icon, color }],
//                 passXp (all pass XP this result brought: run + missions + daily), passTierUps,
//                 passTier (the pass tier after this result, 0..pass.tiers),
//                 passSeason: null | { endedSeason, season, granted }   (a season ended meanwhile:
//                                                     its open rewards were paid automatically),
//                 daily: recordDaily(…) | null       (daily runs: score, best, rank, board, reward),
//                 weekly: recordWeekly(…) | null     (2.2 C, weekly runs: score, best, rank, board, tiers, reward –
//                                                     the tier credits are in bonusCredits, never in credits),
//                 notes: [{ text, kind, icon }]      the first-death explanation (kind 'explain', only
//                                                     with opts.hints) + nearMissNotes (≤ 3),
//                 adDouble: { available, credits, done },   "CREDITS VERDOPPELN": available when the
//                                                     run credited something and was not doubled yet
//                 // 2.2 relics (meta/relics.js)
//                 relic: relicId | null              the relic the run wore (relics.runRelicOf: never a daily),
//                 relicsUnlocked: [{ id, name, icon, color }],   relics this result unlocked (their achievement)
//                 // 2.2 A DER ABGRUND (meta/abyss.js)
//                 abyss: null | { depth, time, best, prevBest, isBest, exited, frame, title, next, wage, pacts }   an
//                                                     abyss run: its depth and time (s, whole), the best depth after
//                                                     it and before, isBest (a new deepest depth), exited (through a
//                                                     golden portal), the frame / title / next title depth of the best
//                                                     depth (abyssFrame, abyssTitle, abyssNext), 2.3: wage (the run's
//                                                     wage, abyss.abyssWageOf) and pacts (the pact ids it took, in
//                                                     order: abyss.abyssPactsOf),
//                 abyssUnlocked: boolean }            this result opened the abyss (TEMPEST beaten for the first time:
//                                                     zoneBest[3].cleared) – with the note 'DER ABGRUND ist offen'
//   runBooked(profile, runId) → boolean   2.0: the run is among the booked ones (lastRunId or the ring
//        profile.recentRunIds) – main.js never continues a kept run that another window booked
//   applyAdDouble(profile, reward, { ad = true }?) → { ok, credits, balance, achievements }
//        rewarded ad "Credits verdoppeln": credits the run's kept credits once more – once per runId
//        (profile.ads.doubled) and once per reward object; updates reward.balance / reward.adDouble
//        (ui.updateResults(reward)); stats.adsWatched + 1 (not with ad: false – Werbefrei, no video
//        was shown), stats.creditsEarned grows
//   noteRewardedAd(profile) → n        stats.adsWatched + 1 (revive / reroll placements)
//   noteInterstitial(profile)          ads.runsSinceInterstitial = 0 (an interstitial was shown)
//   refreshMeta(profile, now) → { season: null | { endedSeason, season, granted }, achievements }
//        boot, return to the foreground, a new day, after purchases: clock guard (lastSeenAt),
//        mining start, pass season (syncSeason), today's missions (ensureMissions), achievements.
//        The day state runs on `now` (like applyRunResult); lastSeenAt is bookkeeping and only the
//        fallback for a broken `now` – a future lastSeenAt (a stage-2 updatedAt written with the
//        clock ahead, a corrupt save) never pins the missions day or the pass season
//   markSeen(profile, what, now) → boolean     'missions' | 'achievements' | 'collection': the screen
//        was opened – the menu badge of it clears (MenuModel missions.badge, achievements.badge,
//        collectionBadge)
//   heatInfo(heat) → { creditsMul, enemiesPct, hpPct, speedPct, dmgPct }
//                    what world.mods applies at this heat (game/world.js heatMods): creditsMul =
//                    1 + heat × CONFIG.heat.credits (×1,75 at heat 3); the rest whole % over heat 0:
//                    enemiesPct = heat × heat.spawnRate (spawns, +45 % at heat 3), hpPct = heat × heat.hp
//                    (enemy and boss HP, +36 %), speedPct = heat × heat.speed (enemy speed, +9 %),
//                    dmgPct = heat × heat.damage (enemy and boss damage, +15 %)
//   nextHeat(heat, outcome, daily, zoneIndex) → heat after a run: 'extracted' + heat.extract, otherwise
//                                    + heat.death, clamped 0..heat.max; daily runs keep it. 2.1: with a
//                                    zone, an extraction raises heat only up to the zone's cap
//                                    (shop.zoneHeatMax), and a profile above the cap keeps its heat
//   runHeat(heat, zoneIndex, daily) → 2.1: the heat a run in that zone plays at (min(heat, the zone's cap);
//                                    daily: 0) – what game/world.js createWorld applies
//   heatCapText(heat, zoneIndex) → 2.1: 'Heat 3 ist hier das Maximum – mehr Heat gibt es in SYNTH-WÜSTE' when
//                                    an extraction there leaves heat as it is because of the zone's cap, else null
//   RECORD_KEYS = ['time', 'kills', 'level', 'combo', 'credits']
//
// applyRunResult rules:
// - summary.runId already booked (profile.lastRunId, or 2.0 one of the last RECENT_RUNS in
//   profile.recentRunIds: a run continued in a second window may end there after other runs) →
//   nothing changes, { duplicate: true, credits: 0 } (all stage-3 lists empty, adDouble unavailable).
//   Without a runId every call counts (main.js always passes one). Not an object → no change.
// - credits += summary.creditsKept (whole credits ≥ 0; missing → ⌊credits × retention⌋), the
//   balance is capped at MAX_CREDITS; stats.creditsEarned counts what was credited for the run.
// - heat (not for daily runs): extraction CONFIG.heat.extract (+1), death heat.death (−1), clamped
//   0..heat.max; bestHeat follows. A run given up via the pause menu arrives as outcome 'dead'.
//   2.1: the zone of the run caps it (zones[].heatMax): an extraction raises heat only up to the cap, a profile
//   above the cap keeps its heat whatever happens (the run played at the cap, not at the profile's heat), and
//   such an extraction adds a note (kind 'info', icon 'heat') that names the next zone.
// - summary.bossKilled (or zoneCleared) in a zone the player had unlocked → zonesUnlocked =
//   max(zonesUnlocked, zoneIndex + 2), capped at the zone count; zoneUnlocked = the index that just
//   opened, else null. Counts even if the player died after the kill. A boss in a zone the player
//   has not unlocked (a daily run there) unlocks nothing and does not mark that zone cleared either –
//   normalizeProfile derives unlocks from cleared zones on the next load.
// - stats: runs, deaths | extractions, kills, playTime (+time), creditsEarned, bossKills,
//   miniBossKills, chestsOpened, evolutions (+summary.evolutions.length), dailyRuns; 2.0 Phase 6:
//   novaUses / dashUses / stormUses (+summary.abilitiesUsed.nova / .dash / .storm).
// - records (best over all zones): time, kills, level, combo (summary.bestCombo) and credits
//   (credits kept); listed when value > prev – on the first run prev is 0 for every key, the UI may
//   hide those. zoneBest[zoneIndex]: best time, best kept credits, cleared (boss killed while the
//   zone was unlocked); 2.0 Phase 6: extractions (+1 when extracted there) and extractHeat (the
//   highest summary.heat an extraction there started at) – daily runs count like every run.
// - firstExtraction / firstBossKill / firstDeath: the first one ever (one-time explanations).
// - stage 3, in this order: pass season sync → today's missions drawn (before heat moves, so the
//   draw matches what the menu showed) → the stage-2 part → missions progress (applyRunToMissions) →
//   daily board + daily reward (recordDaily, daily runs) → collection (updateCollection) → run pass XP
//   (runPassXp → addPassXp) → achievements (checkAchievements, after stats / records / collection) →
//   ads.runsSinceInterstitial + 1 → notes.
// - 2.2 relics: a run that wore a relic (summary.relic, a known id, never in the daily) is marked in reward.relic. It
//   wins for that relic (profile.relics.wins + 1, before the achievements, so the relic's title comes with this run)
//   when it extracted after the zone boss fell and the relic acts in that zone (relics.relicActiveIn: Sturmfront not
//   in ION-STURM); a death, a given-up run or an extraction before the boss wins nothing. Otherwise a relic run counts
//   like any run: credits, heat, records, missions, mastery and achievements as without it – no bonus.
// - 2.2 C weekly challenge (meta/weekly.js): a run with summary.weekly (a week key, never with daily) keeps heat like
//   the daily (heatCap null, no heat notes), shows no first-death explanation and is no daily run (stats.dailyRuns);
//   records, missions, mastery, pass, achievements and the zone unlock count as for the daily. Its tiers are paid by
//   recordWeekly before the achievements (reward.weekly, booked in bonusCredits); CREDITS VERDOPPELN and the booster
//   act on reward.credits only – the run's own credits, never the tier reward.
// - 2.2 A DER ABGRUND: an abyss run is any summary with an abyss marker (meta/abyss.js hasAbyssMarker: abyss,
//   abyssBosses, abyssCap, abyssDev or depth with a value), neither daily nor weekly (their flags win). Review L-A1: the
//   rules below hold for every marked summary, valid or not – one with a broken depth fails closed instead of passing as
//   a zone-4 run. 2.3 C: the run books at most abyss.abyssKeepMax – what its depth and wardens could pay as the wage
//   with a pact after every warden (the sim pays nothing else; this is the second line of defence, in place of 2.2's
//   credit cap: kept, the record and stats.creditsEarned see the bounded value; junk books 0); the booster and CREDITS
//   VERDOPPELN act on it as on every run; heat stays like the daily (heatCap null, no
//   heat notes); no zone unlock and no zoneBest (the abyss is no zone: a 40-minute run would else be ION-STURM's best
//   time); no relic (the sim wears none). Stats, records, missions (but zoneExtractions, missions.js), mastery, pass,
//   collection and achievements count. Only a valid depth (abyss.isAbyssSummary: summary.abyss a whole depth ≥ 1) is
//   recorded: recordAbyss books depth, time and exit before the achievements (stat abyssDepth) and sets reward.abyss –
//   without one reward.abyss stays null. A run that sets zoneBest[3].cleared for the first time opens the abyss:
//   reward.abyssUnlocked and a note (kind 'info', icon 'down').
// - lastRunId = summary.runId (2.0: also the newest entry of recentRunIds), updatedAt = now, lastSeenAt
//   follows.
import { CONFIG } from '../config.js';
import { t } from '../core/i18n.js';
import { dayIndex, dayKey, isDayKey } from '../core/time.js';
import { achievementCounts, checkAchievements } from './achievements.js';
import { addPassXp, runPassXp, syncSeason, tierForXp } from './battlepass.js';
import { collectionCount, updateCollection } from './collection.js';
import { recordDaily } from './daily.js';
import { applyRunToMissions, ensureMissions } from './missions.js';
import { applyRunToMastery } from './mastery.js';
import { syncMasterSkins } from './cosmetics.js';
import { nearMissNotes } from './nearmiss.js';
import { MAX_CREDITS, RECENT_RUNS, boostInfo, normalizeRunId, touchClock } from './profile.js';
import { addRelicWin, relicActiveIn, relicMark, runRelicOf, unlockedRelics } from './relics.js';
import { abyssFrame, abyssKeepMax, abyssNext, abyssPactsOf, abyssTitle, abyssUnlocked, abyssWageOf, hasAbyssMarker, isAbyssSummary, recordAbyss } from './abyss.js';
import { grantReward } from './rewards.js';
import { recordWeekly } from './weekly.js';
import { isWeekKey } from './weekplan.js';
import { abilityIds, abilityUnlocked, creditsOf, deathRetention, zoneHeatMax, zonesUnlockedOf } from './shop.js';

export const RECORD_KEYS = Object.freeze(['time', 'kills', 'level', 'combo', 'credits']);

const MAX_COUNT = Number.MAX_SAFE_INTEGER;
const MAX_RUN_TIME = 1e7; // s
const MAX_TIME_MS = 8.64e15;
const MAX_ADS_COUNTER = 1e6;
// 2.0 Phase 6: summary.abilitiesUsed[id] → profile.stats key
const ABILITY_STATS = Object.freeze({ nova: 'novaUses', dash: 'dashUses', storm: 'stormUses' });

const round1 = (v) => Math.round(v * 10) / 10;
const round2 = (v) => Math.round(v * 100) / 100;

function isObj(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

/** Whole count ≥ 0 from a finite number (anything else → 0), capped at max. */
function count(v, max = MAX_COUNT) {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.min(max, Math.floor(v)) : 0;
}

function seconds(v) {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? round2(Math.min(MAX_RUN_TIME, v)) : 0;
}

function validNow(v) {
  const n = Number(v);
  return typeof v === 'number' && Number.isFinite(n) && n >= 0 && n <= MAX_TIME_MS ? Math.floor(n) : null;
}

function heatMax() {
  const m = Math.floor(Number(CONFIG.heat.max));
  return m > 0 ? m : 0;
}

function clampHeat(v) {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) ? Math.max(0, Math.min(heatMax(), n)) : 0;
}

/** 2.1: the heat a run in zone `zoneIndex` plays at – the profile's heat, at most the zone's cap (daily: 0). */
export function runHeat(heat, zoneIndex, daily) {
  return daily ? 0 : Math.min(clampHeat(heat), zoneHeatMax(zoneIndex));
}

export function nextHeat(heat, outcome, daily, zoneIndex, bossDone) {
  const h = clampHeat(heat);
  if (daily) return h;
  // 2.1.3: an extraction before the zone boss fell leaves heat as it is (CONFIG.heat.needBoss; callers that
  // know the run pass bossDone as a boolean, without it the older rule holds)
  if (outcome === 'extracted' && bossDone === false && CONFIG.heat.needBoss === true) return h;
  // 2.1: a run plays at most at its zone's heat cap (shop.zoneHeatMax). A profile above the cap did not play at
  // its own heat, so that run moves nothing; at or below the cap an extraction raises heat up to the cap and no
  // further, a death lowers it as ever. Without a zone (older callers) only heat.max counts.
  const cap = zoneHeatMax(zoneIndex);
  if (h > cap) return h;
  const d = Number(outcome === 'extracted' ? CONFIG.heat.extract : CONFIG.heat.death);
  return Math.min(cap, clampHeat(h + (Number.isFinite(d) ? d : 0)));
}

/**
 * 2.1: why an extraction in zone `zoneIndex` leaves the profile's `heat` as it is – the zone's heat cap. null
 * when the extraction raises heat, at heat.max (nothing to explain) and for an unknown zone.
 */
/** 2.1.3: why an early extraction leaves heat as it is (CONFIG.heat.needBoss) – null when the boss fell or the rule is off. */
export function heatBossText(bossDone) {
  return bossDone === false && CONFIG.heat.needBoss === true ? t('Heat steigt erst, wenn du nach dem Zonen-Boss extrahierst') : null;
}

export function heatCapText(heat, zoneIndex) {
  if (!Number.isInteger(zoneIndex) || zoneIndex < 0 || zoneIndex >= CONFIG.zones.length) return null;
  const h = clampHeat(heat);
  const cap = zoneHeatMax(zoneIndex);
  if (cap >= heatMax() || h < cap) return null;
  if (h > cap) return t('Diese Zone läuft mit höchstens Heat {0} – dein Heat {1} bleibt', cap, h);
  const next = CONFIG.zones[zoneIndex + 1];
  return isObj(next) && next.name ? t('Heat {0} ist hier das Maximum – mehr Heat gibt es in {1}', cap, String(next.name)) : t('Heat {0} ist hier das Maximum', cap);
}

/** heat × per-level rate as whole percent (rate missing or broken → 0). */
function heatPct(h, rate) {
  return Math.round(h * (Number(rate) || 0) * 100);
}

export function heatInfo(heat) {
  const n = Number(heat);
  const h = Number.isFinite(n) ? Math.max(0, Math.min(heatMax(), n)) : 0;
  const H = CONFIG.heat;
  return {
    creditsMul: Math.round((1 + h * (Number(H.credits) || 0)) * 1e4) / 1e4,
    enemiesPct: heatPct(h, H.spawnRate),
    hpPct: heatPct(h, H.hp),
    speedPct: heatPct(h, H.speed),
    dmgPct: heatPct(h, H.damage),
  };
}

/** 2.2 A: the note of the run that opened the abyss (outside applyRunResult: there `t` is the time). */
function abyssOpenNote() {
  return { text: t('DER ABGRUND ist offen'), kind: 'info', icon: 'down' };
}

/** 2.2 A: RunReward.abyss from recordAbyss – what the best depth earns; 2.3: the run's wage and its pacts. */
function abyssReward(rec, summary) {
  if (!rec) return null;
  return {
    depth: rec.depth,
    time: rec.time,
    best: rec.best,
    prevBest: rec.prevBest,
    isBest: rec.isBest,
    exited: rec.exited,
    frame: abyssFrame(rec.best),
    title: abyssTitle(rec.best),
    next: abyssNext(rec.best),
    wage: abyssWageOf(summary),
    pacts: abyssPactsOf(summary),
  };
}

function keptCredits(s) {
  if (typeof s.creditsKept === 'number' && Number.isFinite(s.creditsKept)) return count(s.creditsKept, MAX_CREDITS);
  const r = Number(s.retention);
  const share = typeof s.retention === 'number' && r >= 0 && r <= 1 ? r : s.outcome === 'extracted' ? 1 : deathRetention();
  return Math.min(MAX_CREDITS, Math.floor(count(s.credits, MAX_CREDITS) * share));
}

function container(profile, key) {
  if (!isObj(profile[key])) profile[key] = {};
  return profile[key];
}

function bump(obj, key, n) {
  obj[key] = Math.min(MAX_COUNT, count(obj[key]) + n);
}

function adsOf(profile) {
  if (!isObj(profile.ads)) profile.ads = { runsSinceInterstitial: 0, offerShown: { starter: false }, doubled: null };
  return profile.ads;
}

function passXpOf(profile) {
  return isObj(profile.pass) ? count(profile.pass.xp) : 0;
}

/** Season end paid out meanwhile → { endedSeason, season, granted }, else null. */
function seasonResult(sync) {
  return isObj(sync) && sync.rolledOver ? { endedSeason: sync.endedSeason, season: sync.season, granted: Array.isArray(sync.granted) ? sync.granted : [] } : null;
}

/**
 * 2.0: the run was booked already – it is the lastRunId or in the ring of the last RECENT_RUNS. A run
 * continued in a second window ends there after other runs, past the single lastRunId slot.
 */
export function runBooked(profile, runId) {
  const id = normalizeRunId(runId);
  if (id === null || !isObj(profile)) return false;
  return profile.lastRunId === id || (Array.isArray(profile.recentRunIds) && profile.recentRunIds.includes(id));
}

/**
 * 2.0: a booked run joins the ring, newest last. The lastRunId it replaces stays in it – also when the
 * profile has no ring yet (an older save) or lacks it there (like profile.js normalizes it).
 */
function rememberRun(profile, runId) {
  const ring = Array.isArray(profile.recentRunIds) ? profile.recentRunIds.filter((id) => id !== runId) : [];
  const last = normalizeRunId(profile.lastRunId);
  if (last !== null && last !== runId && !ring.includes(last)) ring.push(last);
  ring.push(runId);
  profile.recentRunIds = ring.length > RECENT_RUNS ? ring.slice(ring.length - RECENT_RUNS) : ring;
}

/** First death (once per profile, not daily): what death costs and how to avoid it. */
function deathExplanation(profile, summary) {
  if (summary.outcome === 'extracted' || summary.daily === true) return null;
  if (isObj(profile.hints) && profile.hints.death === true) return null;
  const r = Number(summary.retention);
  const share = typeof summary.retention === 'number' && r > 0 && r <= 1 ? r : deathRetention();
  if (!isObj(profile.hints)) profile.hints = {};
  profile.hints.death = true;
  return { text: t('Nur {0} % behalten – extrahiere für 100 %', Math.round(share * 100)), kind: 'explain', icon: 'portal' };
}

export function applyRunResult(profile, summary, opts) {
  const heatBefore = isObj(profile) ? clampHeat(profile.heat) : 0;
  const balance = creditsOf(profile);
  const abBefore = isObj(profile) ? abilityIds().filter((id) => abilityUnlocked(profile, id)) : []; // 2.0
  const relicsBefore = isObj(profile) ? unlockedRelics(profile) : []; // 2.2
  const reward = {
    credits: 0,
    balance,
    heatBefore,
    heatAfter: heatBefore,
    heatCap: null, // 2.1: the heat cap of the run's zone (null: daily run or unknown zone)
    zoneUnlocked: null,
    abilitiesUnlocked: [], // 2.0: abilities this run unlocked (a zone boss beaten): [{ id, name, color, icon }]
    boostCredits: 0, // 2.0: the credit booster's bonus on top of credits (already credited)
    records: [],
    firstExtraction: false,
    firstBossKill: false,
    duplicate: false,
    firstDeath: false,
    runId: null,
    balanceBefore: balance,
    bonusCredits: 0,
    missions: [],
    achievements: [],
    collectionNew: [],
    mastery: null, // 2.1: what the run added to the mastery of its runner and weapons (mastery.applyRunToMastery)
    passXp: 0,
    passTierUps: 0,
    passTier: 0,
    passSeason: null,
    daily: null,
    weekly: null, // 2.2 C: recordWeekly's result for a weekly run
    notes: [],
    adDouble: { available: false, credits: 0, done: false },
    relic: null, // 2.2: the relic the run wore (results mark) | null
    relicsUnlocked: [], // 2.2: relics this result unlocked: [{ id, name, icon, color }]
    abyss: null, // 2.2 A: an abyss run's depth, best and what the best depth earns (abyssReward)
    abyssUnlocked: false, // 2.2 A: this result opened DER ABGRUND (TEMPEST beaten for the first time)
  };
  if (!isObj(profile) || !isObj(summary)) return reward;
  const runId = normalizeRunId(summary.runId);
  reward.runId = runId;
  if (runId !== null && runBooked(profile, runId)) {
    reward.duplicate = true;
    return reward;
  }
  const o = isObj(opts) ? opts : {};
  const now = validNow(o.now);
  // stage-3 parts need a time: a broken `now` falls back to the last time this profile saw
  const t = now !== null ? now : touchClock(profile, 0);

  // stage 3, before anything moves: a season that ended meanwhile is paid out first, today's
  // missions are drawn with the heat the menu showed
  reward.passSeason = seasonResult(syncSeason(profile, t));
  ensureMissions(profile, t);
  const balanceBefore = creditsOf(profile);
  const passBefore = passXpOf(profile);

  const extracted = summary.outcome === 'extracted';
  const daily = summary.daily === true;
  // 2.2 C: a weekly run – the daily flag wins (a run is never both); heat, notes and dailyRuns as below
  const weekly = !daily && isWeekKey(summary.weekly);
  // 2.2 A: an abyss run – never a daily or a weekly one (their flags win). 2.3 C: it books at most what its depth and
  // wardens could pay as the wage (abyss.abyssKeepMax), whatever the summary says (the sim pays nothing else: the
  // second line of defence). Review L-A1: any abyss marker makes it one, also with a broken depth (NaN, 0, '11', a
  // depth field alone): the bound (0 then), the heat rule and the zone and relic skips never hang on a valid depth –
  // only the record does (abyssDepthOk)
  const abyss = !daily && !weekly && hasAbyssMarker(summary);
  const abyssDepthOk = abyss && isAbyssSummary(summary);
  const keptRaw = keptCredits(summary);
  const kept = abyss ? Math.min(keptRaw, abyssKeepMax(summary)) : keptRaw;
  const abyssBefore = abyssUnlocked(profile);
  const time = seconds(summary.time);
  const bossKilled = summary.bossKilled === true || summary.zoneCleared === true;
  const zi = Number(summary.zoneIndex);
  const zoneIndex = Number.isInteger(zi) && zi >= 0 && zi < CONFIG.zones.length ? zi : -1;
  const stats = container(profile, 'stats');
  const best = container(profile, 'best');

  // credits
  profile.credits = Math.min(MAX_CREDITS, balanceBefore + kept);
  reward.credits = profile.credits - balanceBefore;
  // 2.0 credit booster: + (multiplier − 1) × the kept credits on top, its own line (the rewarded
  // ad double doubles reward.credits – the run's own credits – not the bonus)
  const boost = boostInfo(profile, t);
  if (boost.active && reward.credits > 0) {
    const before = profile.credits;
    profile.credits = Math.min(MAX_CREDITS, before + Math.floor(reward.credits * (boost.multiplier - 1)));
    reward.boostCredits = profile.credits - before;
  }

  // heat
  const bossDone = summary.zoneCleared === true || summary.bossKilled === true; // 2.1.3: heat needs the zone boss
  // 2.2 C: a weekly run plays at heat 0 like the daily and keeps the profile's heat like it
  // 2.2 A: so does an abyss run (it plays at ION-STURM's heat 0, game/world.js)
  reward.heatAfter = nextHeat(heatBefore, extracted ? 'extracted' : 'dead', daily || weekly || abyss, zoneIndex, bossDone);
  reward.heatCap = daily || weekly || abyss || zoneIndex < 0 ? null : zoneHeatMax(zoneIndex);
  profile.heat = reward.heatAfter;
  profile.bestHeat = Math.max(clampHeat(profile.bestHeat), reward.heatAfter);

  // zone unlock (only from a zone the player had access to: a daily run elsewhere skips nothing)
  const had = zonesUnlockedOf(profile);
  profile.zonesUnlocked = had;
  // 2.2 A: never from the abyss – its depth bosses are no zone boss of a zone
  if (!abyss && bossKilled && zoneIndex >= 0 && zoneIndex < had) {
    const next = Math.min(Math.max(1, CONFIG.zones.length), zoneIndex + 2);
    if (next > had) {
      profile.zonesUnlocked = next;
      reward.zoneUnlocked = next - 1;
    }
  }

  // one-time flags, read before the counters move
  reward.firstExtraction = extracted && count(stats.extractions) === 0;
  reward.firstBossKill = bossKilled && count(stats.bossKills) === 0;
  reward.firstDeath = !extracted && count(stats.deaths) === 0;

  // statistics
  bump(stats, 'runs', 1);
  bump(stats, 'deaths', extracted ? 0 : 1);
  bump(stats, 'extractions', extracted ? 1 : 0);
  bump(stats, 'kills', count(summary.kills));
  const play = Number(stats.playTime);
  stats.playTime = round1((Number.isFinite(play) && play > 0 ? play : 0) + time);
  bump(stats, 'creditsEarned', reward.credits + reward.boostCredits);
  bump(stats, 'bossKills', bossKilled ? 1 : 0);
  bump(stats, 'miniBossKills', count(summary.miniBossKills));
  bump(stats, 'chestsOpened', count(summary.chestsOpened));
  bump(stats, 'evolutions', Array.isArray(summary.evolutions) ? summary.evolutions.length : 0);
  bump(stats, 'dailyRuns', daily ? 1 : 0);
  const used = isObj(summary.abilitiesUsed) ? summary.abilitiesUsed : {};
  for (const id in ABILITY_STATS) bump(stats, ABILITY_STATS[id], count(used[id]));

  // records
  const values = { time, kills: count(summary.kills), level: count(summary.level), combo: count(summary.bestCombo), credits: kept };
  for (const key of RECORD_KEYS) {
    const p = Number(best[key]);
    const prev = Number.isFinite(p) && p > 0 ? p : 0;
    const value = values[key];
    if (value > prev) {
      reward.records.push({ key, value, prev });
      best[key] = value;
    } else {
      best[key] = prev;
    }
  }

  // per-zone bests (2.2 A: not for an abyss run – it is no zone; its own record is profile.abyss)
  if (!abyss && zoneIndex >= 0) {
    if (!Array.isArray(profile.zoneBest)) profile.zoneBest = [];
    const blank = () => ({ time: 0, credits: 0, cleared: false, extractions: 0, extractHeat: 0 });
    while (profile.zoneBest.length <= zoneIndex) profile.zoneBest.push(blank());
    if (!isObj(profile.zoneBest[zoneIndex])) profile.zoneBest[zoneIndex] = blank();
    const zb = profile.zoneBest[zoneIndex];
    zb.time = Math.max(seconds(zb.time), time);
    zb.credits = Math.max(count(zb.credits, MAX_CREDITS), kept);
    zb.cleared = zb.cleared === true || (bossKilled && zoneIndex < had);
    zb.extractions = Math.min(MAX_COUNT, count(zb.extractions) + (extracted ? 1 : 0));
    zb.extractHeat = Math.max(count(zb.extractHeat), extracted ? clampHeat(summary.heat) : 0);
  }
  // 2.2 A: TEMPEST beaten for the first time opens the abyss (abyss.abyssUnlocked reads zoneBest[3].cleared)
  reward.abyssUnlocked = !abyssBefore && abyssUnlocked(profile);

  // stage 3: missions, daily, collection, pass, achievements (after stats, records and collection)
  reward.missions = applyRunToMissions(profile, summary, t);
  if (daily) reward.daily = recordDaily(profile, summary, t);
  // 2.2 C: board and tiers of the week, before the achievements (Wochenheld counts tierWeeks)
  if (weekly) reward.weekly = recordWeekly(profile, summary, t);
  // 2.2 A: depth, time and exit of an abyss run, before the achievements (stat abyssDepth: its titles and the skin) –
  // only with a valid depth; a marked summary without one keeps reward.abyss null (review L-A1)
  if (abyssDepthOk) reward.abyss = abyssReward(recordAbyss(profile, summary), summary);
  reward.collectionNew = updateCollection(profile, summary);
  // 2.1: mastery XP for the run's runner and the weapons held at its end – once per run (a booked run id
  // never gets here again), from the summary alone: no ad, booster or purchase adds to it
  reward.mastery = applyRunToMastery(profile, summary);
  // mastery part 2: a master skin the run's XP earned (the field only exists when there is one)
  const masterSkins = syncMasterSkins(profile);
  if (masterSkins.length && reward.mastery && typeof reward.mastery === 'object') reward.mastery.skins = masterSkins;
  const runXp = runPassXp(summary);
  if (runXp > 0) addPassXp(profile, runXp, t);
  // 2.2 relics (PLAN-2.2.md §2): the win – an extraction after the zone boss, where the relic acts – before the
  // achievements, so its title comes with this run. A booked run id returned above: nothing counts twice.
  const relic = abyss ? null : runRelicOf(summary); // 2.2 A: the abyss wears no relic (game/world.js)
  if (relic !== null) {
    reward.relic = relic;
    if (extracted && bossDone && summary.abandoned !== true && relicActiveIn(relic, zoneIndex)) addRelicWin(profile, relic);
  }
  reward.achievements = checkAchievements(profile, t);
  const passAfter = passXpOf(profile);
  reward.passXp = Math.max(0, passAfter - passBefore);
  reward.passTierUps = Math.max(0, tierForXp(passAfter) - tierForXp(passBefore));
  reward.passTier = tierForXp(passAfter);
  const ads = adsOf(profile);
  ads.runsSinceInterstitial = Math.min(MAX_ADS_COUNTER, count(ads.runsSinceInterstitial) + 1);

  if (runId !== null) {
    rememberRun(profile, runId);
    profile.lastRunId = runId;
  }
  if (now !== null) profile.updatedAt = now;
  touchClock(profile, t);

  reward.balance = creditsOf(profile);
  reward.balanceBefore = balance;
  reward.bonusCredits = Math.max(0, reward.balance - balance - reward.credits);
  reward.adDouble = { available: reward.credits > 0 && (runId === null || ads.doubled !== runId), credits: reward.credits, done: false };

  // 2.0: a zone boss beaten for the first time can unlock a special ability (CONFIG.abilities[id].unlockZone)
  for (const id of abilityIds()) {
    if (abBefore.indexOf(id) >= 0 || !abilityUnlocked(profile, id)) continue;
    const def = CONFIG.abilities[id];
    reward.abilitiesUnlocked.push({ id, name: String(def.name || id), color: def.color || '#3ef6ff', icon: def.icon || id });
  }
  // 2.2: an achievement of this result can unlock a relic (CONFIG.relics[id].unlock) – the results name it
  for (const id of unlockedRelics(profile)) {
    if (relicsBefore.indexOf(id) >= 0) continue;
    const mark = relicMark(id);
    if (mark) reward.relicsUnlocked.push(mark);
  }

  // 2.1: an extraction that the zone's heat cap kept from raising heat says why – the next zone is the way up.
  // 2.1 review: so does a death above the cap – the results show the run's heat and „Heat bleibt 8“, and
  // without the reason that read like a bug (heatCapText is null wherever a death costs heat as ever)
  // 2.2 A: the run that opened the abyss says so – no zone opens after ION-STURM, so nothing else would
  if (reward.abyssUnlocked) reward.notes.push(abyssOpenNote());
  if (!daily && !weekly && !abyss && reward.heatAfter === heatBefore) {
    // 2.1.3: the cap's reason first (beating the boss would not help there), else the missing boss
    const capText = heatCapText(heatBefore, zoneIndex) || (extracted ? heatBossText(bossDone) : null);
    if (capText) reward.notes.push({ text: capText, kind: 'info', icon: 'heat' });
  }

  // 2.2 C: not after a weekly run (plan C §4, like the daily): the one-time explanation belongs to the first death in
  // a normal run, where the player chose runner, zone and heat himself
  const explain = o.hints === true && !weekly ? deathExplanation(profile, summary) : null;
  if (explain) reward.notes.push(explain);
  for (const n of nearMissNotes(profile, summary, reward)) reward.notes.push(n);
  return reward;
}

export function applyAdDouble(profile, reward, opts) {
  const out = { ok: false, credits: 0, balance: creditsOf(profile), achievements: [] };
  if (!isObj(profile) || !isObj(reward) || reward.duplicate === true) return out;
  const credits = count(reward.credits, MAX_CREDITS);
  if (credits <= 0) return out;
  const runId = normalizeRunId(reward.runId);
  const ads = adsOf(profile);
  const ad = isObj(reward.adDouble) ? reward.adDouble : null;
  if ((runId !== null && ads.doubled === runId) || (ad && ad.done === true)) return out;
  const t = touchClock(profile, 0);
  const g = grantReward(profile, { credits }, t);
  ads.doubled = runId;
  const stats = container(profile, 'stats');
  if (!(isObj(opts) && opts.ad === false)) bump(stats, 'adsWatched', 1);
  bump(stats, 'creditsEarned', g.credits);
  out.ok = true;
  out.credits = g.credits;
  out.achievements = checkAchievements(profile, t);
  out.balance = creditsOf(profile);
  // the results screen counts up from here (ui.updateResults(reward))
  reward.balance = out.balance;
  reward.adDouble = { available: false, credits: g.credits, done: true };
  return out;
}

export function noteRewardedAd(profile) {
  if (!isObj(profile)) return 0;
  const stats = container(profile, 'stats');
  bump(stats, 'adsWatched', 1);
  return stats.adsWatched;
}

export function noteInterstitial(profile) {
  if (!isObj(profile)) return;
  adsOf(profile).runsSinceInterstitial = 0;
}

export function refreshMeta(profile, now) {
  const out = { season: null, achievements: [] };
  if (!isObj(profile)) return out;
  // the day state runs on the validated now (like applyRunResult): every block only moves forward
  // on its own (§14.1), so the largest time ever seen adds no protection – it would only pin a
  // future day or season; lastSeenAt is bookkeeping and the fallback for a broken now
  const v = validNow(now);
  const seen = touchClock(profile, v !== null ? v : 0);
  const t = v !== null ? v : seen;
  if (!isObj(profile.mining)) profile.mining = { lastAt: 0 };
  if (!(Number(profile.mining.lastAt) > 0)) profile.mining.lastAt = t; // the bot starts now
  out.season = seasonResult(syncSeason(profile, t));
  ensureMissions(profile, t);
  out.achievements = checkAchievements(profile, t);
  return out;
}

export function markSeen(profile, what, now) {
  if (!isObj(profile)) return false;
  if (!isObj(profile.seen)) profile.seen = { missions: null, achievements: 0, collection: 0 };
  const s = profile.seen;
  let v;
  if (what === 'missions') {
    // the day whose missions are shown: today, or a later stored day (clock behind)
    const today = dayKey(typeof now === 'number' && Number.isFinite(now) ? now : touchClock(profile, 0));
    const day = isObj(profile.missions) ? profile.missions.day : null;
    v = isDayKey(day) && dayIndex(day) >= dayIndex(today) ? day : today;
  }
  else if (what === 'achievements') v = achievementCounts(profile).unlocked;
  else if (what === 'collection') v = collectionCount(profile);
  else return false;
  if (s[what] === v) return false;
  s[what] = v;
  return true;
}
