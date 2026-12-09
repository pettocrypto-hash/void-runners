// 2.2 C: the weekly challenge „Wochen-Herausforderung“, meta side (PLAN-2.2.md §3, the pattern of meta/daily.js). One
// world for everyone from Monday 00:00 UTC to the next: the row of the weekly plan (meta/weekplan.js weekPlan) names
// runner, zone and one or two mutators; the run is fair like the daily (heat 0, no shop bonuses), any number of
// attempts, the best one counts. Three reward tiers per week, each paid once (CONFIG.weekly.tiers, at most 500
// credits a week). Pure: mutates only the profile passed in, no DOM, no clock (`now` in ms).
//
//   weeklyInfo(now) → { week, seed, characterId, zoneIndex, mutators: [{ id, name, desc, icon, color }], endsInMs,
//        title 'WOCHE 07.12.', minVersion } | null        null when the week has no (valid) plan row
//   weeklyWeekOf(summary) → week | null    the week a finished run belongs to: summary.weekly, a week key whose seed
//        (weekSeed) is the run's seed – never the clock (a run started before Monday counts for the week it was
//        seeded with); null for a daily run and for anything else
//   weeklyTierOf(summary) → 0–3            the tier the run reached (CONFIG.weekly.goals): 1 a run of at least minTime
//        s, 2 surviveTime s or an extraction with portalsOpened ≥ extractPortal, 3 the zone boss beaten (also when the
//        run died after it). A run given up via the pause menu counts like a death – its time and its boss count, it
//        cannot fake anything else
//   weeklyPay(profile, zoneIndex) → (0, 1]  user decision F1 (08.12.2026): what the run credits of a week in zone
//        `zoneIndex` are worth to this profile – min(1, creditMul of its highest open zone / creditMul of that zone),
//        so a week in a zone the player has not opened is no credit farm (main.js passes it to createWorld)
//   weeklyPayZone(profile, zoneIndex) → 0–zoneIndex   2.2 C QA: the zone whose pay caps that week – its highest open
//        zone, at most the week's own; createWorld caps the zone boss's cache and chest by it (F1 for every credit)
//   weeklyClockOk(deviceMs, serverMs) → boolean   user decision F3: the device's week (Monday 00:00 UTC) is the
//        server's, or the two clocks are within daily.clockSlackMs (the boundary) – like daily.dailyClockOk
//   recordWeekly(profile, summary, now) → { week, score, best, prevBest, isBest, rank, board, tierBefore, tier,
//        paid: [{ tier, credits, passXp }], reward: { credits, passXp } | null }
//        score = daily.dailyScore (the same points as the daily); the attempt joins the week's board (like
//        recordDaily: score ↓, earlier first, weekly.boardSize kept, rank may be boardSize + 1); runs + 1. Tiers:
//        tierBefore = the tier already paid that week, tier = the tier paid after this run; the tiers tierBefore + 1
//        … weeklyTierOf(summary) are paid once each, fixed (CONFIG.weekly.tiers credits + pass XP through
//        rewards.grantReward, no shop.zoneReward), tierWeeks[i] + 1 for each, lastRewardWeek = week. Paid only when
//        the week has a plan row the run matches (runner, zone, mutators, heat 0), the week is not older than
//        lastRewardWeek (a clock turned back never pays an older week) and the week stays in the kept history.
//        A run id that was booked already (profile.lastRunId / recentRunIds) changes nothing. Writes only the shape
//        profile.js normWeekly keeps (a later normalizeProfile changes nothing); a newer build's fields stay.
//   weeklyStatus(profile, now) → { week, played, runs, tier, best } | null   this week (null without a plan row)
//   weeklyBoard(profile, week) → [entry] (copies, sorted) · weeklyBest(profile, week) → score
//   entry = { score, time, kills, level, extracted, characterId, zoneIndex, at, name } (as a daily entry)
import { CONFIG } from '../config.js';
import { t } from '../core/i18n.js';
import { dayIndex } from '../core/time.js';
import { dailyScore } from './daily.js';
import { compareEntries, defaultCharacterId, normalizeName, normalizeRunId } from './profile.js';
import { grantReward } from './rewards.js';
import { zonesUnlockedOf } from './shop.js';
import { isWeekKey, msUntilNextWeek, weekKeyOf, weekPlan, weekSeed } from './weekplan.js';

const MAX_COUNT = Number.MAX_SAFE_INTEGER;
const MAX_TIME_MS = 8.64e15;
const MAX_RUN_TIME = 1e7; // s

const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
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

function cfgInt(v, fallback, max) {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) && n > 0 ? Math.min(max, n) : fallback;
}

function W() {
  return isObj(CONFIG.weekly) ? CONFIG.weekly : {};
}

// the same defaults and bounds as profile.js (weeklyBoardSize, weeklyHistory), so both keep the same entries
function boardSize() {
  return cfgInt(W().boardSize, 10, 100);
}

function historyWeeks() {
  return cfgInt(W().historyWeeks, 8, 520);
}

/** The reward tiers: [{ credits, passXp }] (whole amounts ≥ 0) – positional, tier n = index n − 1. */
function tierList() {
  const list = Array.isArray(W().tiers) ? W().tiers : [];
  return list.map((x) => ({ credits: count(isObj(x) ? x.credits : 0), passXp: count(isObj(x) ? x.passXp : 0) }));
}

function goal(key, fallback) {
  const g = isObj(W().goals) ? W().goals : {};
  const v = Number(g[key]);
  return Number.isFinite(v) && v > 0 ? v : fallback;
}

function mutatorDef(id) {
  const M = isObj(W().mutators) ? W().mutators : null;
  return M && typeof id === 'string' && id !== 'order' && hasOwn(M, id) && isObj(M[id]) ? M[id] : null;
}

export function weeklyInfo(now) {
  const week = weekKeyOf(Number(now));
  const plan = week ? weekPlan(week) : null;
  if (!plan) return null;
  return {
    week,
    seed: plan.seed,
    characterId: plan.characterId,
    zoneIndex: plan.zoneIndex,
    mutators: plan.mutators.map((id) => {
      const d = mutatorDef(id) || {};
      return {
        id,
        name: typeof d.name === 'string' && d.name ? d.name : id,
        desc: typeof d.desc === 'string' ? d.desc : '',
        icon: typeof d.icon === 'string' && d.icon ? d.icon : 'trophy',
        color: typeof d.color === 'string' && d.color ? d.color : '#3ef6ff',
      };
    }),
    endsInMs: msUntilNextWeek(Number(now)),
    title: t('WOCHE {0}.{1}.', week.slice(8, 10), week.slice(5, 7)), // {0} day, {1} month of the Monday
    minVersion: plan.minVersion,
  };
}

export function weeklyWeekOf(summary) {
  if (!isObj(summary) || summary.daily === true) return null; // the daily wins: a run is never both
  const week = summary.weekly;
  return isWeekKey(week) && summary.seed === weekSeed(week) ? week : null;
}

export function weeklyTierOf(summary) {
  if (!isObj(summary)) return 0;
  if (summary.bossKilled === true || summary.zoneCleared === true) return 3;
  const time = seconds(summary.time);
  const portal = summary.outcome === 'extracted' && count(summary.portalsOpened) >= goal('extractPortal', 3);
  if (time >= goal('surviveTime', 240) || portal) return 2;
  return time >= goal('minTime', 60) ? 1 : 0;
}

function creditMulOf(i) {
  const z = CONFIG.zones[i];
  const m = isObj(z) ? Number(z.creditMul) : 1;
  return Number.isFinite(m) && m > 0 ? m : 1;
}

/** 2.2 C QA: the highest open zone, at most the week’s zone – createWorld caps the week’s zone boss by its boss. */
export function weeklyPayZone(profile, zoneIndex) {
  const n = CONFIG.zones.length;
  const zi = Number.isInteger(zoneIndex) ? Math.max(0, Math.min(n - 1, zoneIndex)) : 0;
  const open = Math.floor(Number(zonesUnlockedOf(profile)));
  return Number.isFinite(open) ? Math.max(0, Math.min(zi, open - 1)) : 0;
}

export function weeklyPay(profile, zoneIndex) {
  const n = CONFIG.zones.length;
  const zi = Number.isInteger(zoneIndex) ? Math.max(0, Math.min(n - 1, zoneIndex)) : 0;
  const pay = creditMulOf(zonesUnlockedOf(profile) - 1) / creditMulOf(zi);
  return Number.isFinite(pay) && pay > 0 ? Math.min(1, pay) : 1;
}

export function weeklyClockOk(deviceMs, serverMs) {
  const a = Number(deviceMs);
  const b = Number(serverMs);
  if (!Number.isFinite(a) || !Number.isFinite(b) || a <= 0 || b <= 0) return false;
  const wa = weekKeyOf(a);
  if (wa !== null && wa === weekKeyOf(b)) return true;
  // the slack of the daily: a device clock a few minutes off at Monday 00:00 UTC is not a clock trick
  const slack = Number(isObj(CONFIG.daily) ? CONFIG.daily.clockSlackMs : 0);
  return Math.abs(a - b) <= (Number.isFinite(slack) && slack >= 0 ? slack : 0);
}

function weeksOf(profile) {
  const w = isObj(profile) && isObj(profile.weekly) ? profile.weekly : null;
  return w && isObj(w.weeks) ? w.weeks : null;
}

function copyEntry(e) {
  return {
    score: count(e.score),
    time: seconds(e.time),
    kills: count(e.kills),
    level: count(e.level),
    extracted: e.extracted === true,
    characterId: typeof e.characterId === 'string' && hasOwn(CONFIG.characters, e.characterId) ? e.characterId : defaultCharacterId(),
    zoneIndex: Number.isInteger(e.zoneIndex) && e.zoneIndex >= 0 && e.zoneIndex < CONFIG.zones.length ? e.zoneIndex : 0,
    at: count(e.at, MAX_TIME_MS),
    name: normalizeName(e.name),
  };
}

export function weeklyBoard(profile, week) {
  const weeks = weeksOf(profile);
  const e = weeks && isWeekKey(week) && hasOwn(weeks, week) && isObj(weeks[week]) ? weeks[week] : null;
  const raw = e && Array.isArray(e.board) ? e.board : [];
  const out = [];
  for (let i = 0; i < raw.length && i < 256; i++) if (isObj(raw[i])) out.push(copyEntry(raw[i]));
  return out.sort(compareEntries);
}

export function weeklyBest(profile, week) {
  const weeks = weeksOf(profile);
  const e = weeks && isWeekKey(week) && hasOwn(weeks, week) && isObj(weeks[week]) ? weeks[week] : null;
  const board = weeklyBoard(profile, week);
  return Math.max(e ? count(e.best) : 0, board.length ? board[0].score : 0);
}

/** The tier already paid in that week (0 when the week is not kept). */
function paidTier(profile, week) {
  const weeks = weeksOf(profile);
  const e = weeks && isWeekKey(week) && hasOwn(weeks, week) && isObj(weeks[week]) ? weeks[week] : null;
  return e ? count(e.tier) : 0;
}

export function weeklyStatus(profile, now) {
  const info = weeklyInfo(now);
  if (!info) return null;
  const weeks = weeksOf(profile);
  const e = weeks && hasOwn(weeks, info.week) && isObj(weeks[info.week]) ? weeks[info.week] : null;
  const runs = Math.max(e ? count(e.runs) : 0, weeklyBoard(profile, info.week).length);
  return { week: info.week, played: runs > 0, runs, tier: paidTier(profile, info.week), best: weeklyBest(profile, info.week) };
}

function weeklyOf(profile) {
  if (!isObj(profile.weekly)) profile.weekly = { lastRewardWeek: null, tierWeeks: tierList().map(() => 0), weeks: {} };
  const w = profile.weekly;
  if (!isWeekKey(w.lastRewardWeek)) w.lastRewardWeek = null;
  if (!Array.isArray(w.tierWeeks)) w.tierWeeks = [];
  while (w.tierWeeks.length < tierList().length) w.tierWeeks.push(0);
  if (!isObj(w.weeks)) w.weeks = {};
  return w;
}

/** The weekly.historyWeeks newest weeks stay (newest first, like normWeekly); returns whether `week` is among them. */
function pruneHistory(w, week) {
  const keys = Object.keys(w.weeks).filter(isWeekKey).sort((a, b) => dayIndex(b) - dayIndex(a));
  const keep = keys.slice(0, historyWeeks());
  const weeks = {};
  for (const k of keep) weeks[k] = w.weeks[k]; // the same objects: a newer build's fields in them stay
  w.weeks = weeks;
  return keep.indexOf(week) >= 0;
}

/** The run is the week's plan row: same runner, zone and mutators (in order), at heat 0. */
function matchesPlan(plan, s) {
  if (!plan || s.characterId !== plan.characterId || s.zoneIndex !== plan.zoneIndex || count(s.heat) !== 0) return false;
  const m = Array.isArray(s.mutators) ? s.mutators : null;
  return m !== null && m.length === plan.mutators.length && m.every((id, i) => id === plan.mutators[i]);
}

function booked(profile, runId) {
  const id = normalizeRunId(runId);
  if (id === null) return false;
  return profile.lastRunId === id || (Array.isArray(profile.recentRunIds) && profile.recentRunIds.includes(id));
}

export function recordWeekly(profile, summary, now) {
  const week = weeklyWeekOf(summary);
  const { score } = dailyScore(summary);
  const out = { week, score, best: score, prevBest: 0, isBest: false, rank: 1, board: [], tierBefore: 0, tier: 0, paid: [], reward: null };
  if (!isObj(profile) || week === null || booked(profile, summary.runId)) return out;
  const s = summary;
  const w = weeklyOf(profile);
  const tNow = Number(now);
  const entry = {
    score,
    time: seconds(s.time),
    kills: count(s.kills),
    level: count(s.level),
    extracted: s.outcome === 'extracted',
    characterId: typeof s.characterId === 'string' && hasOwn(CONFIG.characters, s.characterId) ? s.characterId : defaultCharacterId(),
    zoneIndex: Number.isInteger(s.zoneIndex) && s.zoneIndex >= 0 && s.zoneIndex < CONFIG.zones.length ? s.zoneIndex : 0,
    at: Number.isFinite(tNow) && tNow > 0 ? Math.min(MAX_TIME_MS, Math.floor(tNow)) : 0,
    name: normalizeName(profile.name),
  };
  const board = weeklyBoard(profile, week);
  out.prevBest = weeklyBest(profile, week);
  const stored = paidTier(profile, week);
  board.push(entry);
  board.sort(compareEntries);
  out.rank = board.indexOf(entry) + 1;
  if (board.length > boardSize()) board.length = boardSize();
  if (!isObj(w.weeks[week])) w.weeks[week] = { tier: 0, best: 0, runs: 0, board: [] };
  const e = w.weeks[week];
  e.tier = stored;
  out.best = Math.max(out.prevBest, score);
  e.best = out.best;
  e.runs = Math.max(board.length, Math.min(MAX_COUNT, count(e.runs) + 1));
  e.board = board;
  out.isBest = score > out.prevBest;
  const kept = pruneHistory(w, week);
  out.board = weeklyBoard(profile, week);

  // the tiers: each once per week, in order, fixed amounts (never × zoneReward: at most 500 credits a week)
  const tiers = tierList();
  const before = Math.min(stored, tiers.length);
  out.tierBefore = before;
  out.tier = before;
  const reached = Math.min(weeklyTierOf(s), tiers.length);
  const last = w.lastRewardWeek;
  const due = kept && reached > before && stored <= tiers.length && matchesPlan(weekPlan(week), s) && (last === null || dayIndex(week) >= dayIndex(last));
  if (!due) return out;
  const sum = { credits: 0, passXp: 0 };
  for (let tier = before + 1; tier <= reached; tier++) {
    const g = grantReward(profile, tiers[tier - 1], now);
    out.paid.push({ tier, credits: g.credits, passXp: g.passXp });
    sum.credits = Math.min(MAX_COUNT, sum.credits + g.credits);
    sum.passXp = Math.min(MAX_COUNT, sum.passXp + g.passXp);
    w.tierWeeks[tier - 1] = Math.min(MAX_COUNT, count(w.tierWeeks[tier - 1]) + 1);
  }
  e.tier = reached;
  out.tier = reached;
  w.lastRewardWeek = week;
  out.reward = sum;
  return out;
}
