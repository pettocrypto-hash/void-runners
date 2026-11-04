// Daily missions (ARCHITECTURE §14.1, §14.5): CONFIG.missions.perDay missions per LOCAL calendar day,
// drawn deterministically from the day key (no id twice a day, difficulty tier per mission and day);
// progress over all runs of the day ('sum') or the best single run ('max'). A finished mission is
// credited right away (reward credits + missions.passXp via rewards.grantReward) and celebrated in the
// results. One free swap per day (missions.freeSwaps) for a mission that is not done yet.
// Clock rules: the list only ever moves FORWARD to a later day – a clock turned back (or a flight
// westwards) keeps the stored list, so a finished day is never drawn again and never pays twice.
// Pure: mutates only the profile passed in, no DOM, no clock (`now` in ms).
//
//   ensureMissions(profile, now) → list        draws the missions of the local day of `now` when that
//        day is after the stored one (swaps reset); tops up a damaged list of the same day; returns
//        profile.missions.list ([{ id, tier, progress, done }])
//   missionView(profile, now) → [{ id, text, icon, progress, target, done, reward, passXp, pct,
//        progressText, rewardText }]   read-only: shows the list ensureMissions would leave (a new
//        day's missions with 0 progress); pct whole % (100 only when done); progressText '120 / 300',
//        time missions 'm:ss / m:ss'; rewardText '150 Credits + 40 Pass-XP'
//   applyRunToMissions(profile, summary, now) → [{ id, text, reward, passXp }]   newly completed
//        (credited) by this run – call it once per run (applyRunResult does, idempotent per runId)
//   swapMission(profile, index, now) → boolean  replaces an unfinished mission by another one of the
//        pool (deterministic per day and swap; same eligibility and heat cap as the draw, never a
//        higher tier than the mission it replaces), uses one free swap
//   swapsLeft(profile, now) → n
//   missionsDay(profile, now) → the local day whose missions apply at now (today, or a later stored day)
//   missionStat(summary, stat) → number        a run's value of a mission stat: kills, extractions
//        (1 when extracted), level, time, miniBossKills, bossKills (1 for a zone boss), creditsKept,
//        bestCombo, evolutions (count), runs (1), chestsOpened, dailyRuns (1 for a daily run),
//        extractHeat (the run's heat when extracted, else 0)
//   draftMissions(profile, day) → [{ id, tier, progress: 0, done: false }]   the draw of a day
//
// Eligibility (draw, top-up and swap alike) – a mission only comes when the player can finish it:
// - minHeat (the heat mission): max(heat, bestHeat) ≥ minHeat AND its easiest target ≤ heat + 1;
//   tiers only up to the target ≤ heat + 1 (one extraction away, never three). heat = profile.heat,
//   the heat the next run starts at (a death lowers it below bestHeat – the target counts from here).
// - minBossKills (the zone-boss mission): profile.stats.bossKills ≥ minBossKills – it waits for the
//   first zone boss beaten. A pool entry may set it; without it a mission on 'bossKills' needs 1.
import { CONFIG } from '../config.js';
import { dayIndex, dayKey, isDayKey } from '../core/time.js';
import { RNG, hashString } from '../core/rng.js';
import { touchClock } from './profile.js';
import { grantReward } from './rewards.js';
import { fmtInt, fmtTime } from './views.js';

const MAX_COUNT = Number.MAX_SAFE_INTEGER;
const ICONS = {
  kills: 'skull',
  extractions: 'portal',
  level: 'xp',
  time: 'clock',
  miniBossKills: 'hunter',
  bossKills: 'boss',
  creditsKept: 'credits',
  bestCombo: 'combo',
  evolutions: 'evolve',
  runs: 'play',
  chestsOpened: 'chest',
  dailyRuns: 'daily',
  extractHeat: 'heat',
};

const round2 = (v) => Math.round(v * 100) / 100;

function isObj(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function num(v) {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.min(MAX_COUNT, v) : 0;
}

function M() {
  return isObj(CONFIG.missions) ? CONFIG.missions : {};
}

function perDay() {
  const n = Math.floor(Number(M().perDay));
  return Number.isFinite(n) && n > 0 ? Math.min(10, n) : 3;
}

function freeSwaps() {
  const n = Math.floor(Number(M().freeSwaps));
  return Number.isFinite(n) && n > 0 ? Math.min(99, n) : 0;
}

function passXp() {
  const n = Math.floor(Number(M().passXp));
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function pool() {
  const p = Array.isArray(M().pool) ? M().pool : [];
  return p.filter((d) => isObj(d) && typeof d.id === 'string' && Array.isArray(d.n) && d.n.length > 0);
}

function defOf(id) {
  const p = pool();
  for (let i = 0; i < p.length; i++) if (p[i].id === id) return p[i];
  return null;
}

function tierOf(def, tier) {
  return Number.isInteger(tier) && tier >= 0 && tier < def.n.length ? tier : 0;
}

function targetOf(def, tier) {
  const n = Number(def.n[tierOf(def, tier)]);
  return Number.isFinite(n) && n > 0 ? n : 1;
}

function rewardOf(def, tier) {
  const r = Array.isArray(def.reward) ? Number(def.reward[Math.min(tierOf(def, tier), def.reward.length - 1)]) : 0;
  return Number.isFinite(r) && r > 0 ? Math.floor(r) : 0;
}

function fmtValue(def, v) {
  return def.format === 'time' ? fmtTime(v) : fmtInt(v);
}

/** 'Besiege {n} Gegner' with n formatted; textPlural when n ≠ 1 (if the mission has one). */
function missionText(def, tier) {
  const n = targetOf(def, tier);
  const tpl = n !== 1 && typeof def.textPlural === 'string' ? def.textPlural : String(def.text || def.id);
  return tpl.split('{n}').join(fmtValue(def, n));
}

/** The heat the next run starts at (profile.heat): what "extract at heat n" is counted from. */
function runHeat(profile) {
  const h = isObj(profile) ? Math.floor(Number(profile.heat)) : 0;
  return Number.isFinite(h) && h > 0 ? h : 0;
}

/** The highest heat the player has known, max(heat, bestHeat): the gate of the heat mission. */
function knownHeat(profile) {
  const b = isObj(profile) ? Math.floor(Number(profile.bestHeat)) : 0;
  return Math.max(runHeat(profile), Number.isFinite(b) && b > 0 ? b : 0);
}

function bossKillsOf(profile) {
  return isObj(profile) && isObj(profile.stats) ? Math.floor(num(profile.stats.bossKills)) : 0;
}

/** Zone bosses a player must have beaten before the mission comes (the zone-boss mission: 1). */
function minBossKills(def) {
  const n = Number(def.minBossKills);
  if (def.minBossKills !== undefined && Number.isFinite(n)) return n;
  return def.stat === 'bossKills' ? 1 : 0;
}

/**
 * Highest tier of `def` a player at `heat` (runHeat) can finish today: missions with minHeat
 * (extract at heat n or higher) only up to n ≤ heat + 1 – one extraction away, never three;
 * -1 when not even the easiest tier is (the mission is not eligible then).
 */
function tierCap(def, heat) {
  if (!(Number(def.minHeat) > 0)) return def.n.length - 1;
  let cap = -1;
  for (let i = 0; i < def.n.length; i++) if (Number(def.n[i]) <= heat + 1) cap = i;
  return cap;
}

function eligible(profile) {
  const known = knownHeat(profile);
  const heat = runHeat(profile);
  const bosses = bossKillsOf(profile);
  return pool().filter((d) => !(Number(d.minHeat) > known) && tierCap(d, heat) >= 0 && !(minBossKills(d) > bosses));
}

/** Deterministic pick of `count` missions for `day` from `defs`, excluding `skip` ids. */
function draw(defs, label, count, skip, heat = 0) {
  const rng = new RNG(hashString(label));
  const avail = defs.filter((d) => skip.indexOf(d.id) < 0);
  const out = [];
  while (out.length < count && avail.length) {
    const i = Math.floor(rng.next() * avail.length);
    const def = avail.splice(i, 1)[0];
    const tier = Math.floor(rng.next() * def.n.length); // always drawn: the sequence stays the same
    out.push({ id: def.id, tier: Math.max(0, Math.min(tier, tierCap(def, heat))), progress: 0, done: false });
  }
  return out;
}

export function draftMissions(profile, day) {
  if (!isDayKey(day)) return [];
  return draw(eligible(profile), 'missions:' + day, perDay(), [], runHeat(profile));
}

function missionsOf(profile) {
  if (!isObj(profile.missions)) profile.missions = { day: null, list: [], swaps: 0 };
  const m = profile.missions;
  if (!Array.isArray(m.list)) m.list = [];
  return m;
}

/** Clean copy of the stored list (known ids only, no duplicates). */
function storedList(m) {
  const out = [];
  const raw = Array.isArray(m.list) ? m.list : [];
  for (let i = 0; i < raw.length && out.length < perDay(); i++) {
    const e = raw[i];
    if (!isObj(e) || !defOf(e.id) || out.some((x) => x.id === e.id)) continue;
    out.push(e);
  }
  return out;
}

/** The day whose missions apply at `now`: today, unless the stored day is today or later. */
function activeDay(m, today) {
  return isDayKey(m.day) && dayIndex(m.day) >= dayIndex(today) ? m.day : today;
}

export function missionsDay(profile, now) {
  return activeDay(isObj(profile) && isObj(profile.missions) ? profile.missions : {}, dayKey(now));
}

export function ensureMissions(profile, now) {
  if (!isObj(profile)) return [];
  const m = missionsOf(profile);
  const today = dayKey(now);
  const day = activeDay(m, today);
  if (day !== m.day) {
    m.day = day;
    m.list = draftMissions(profile, day);
    m.swaps = 0;
  } else {
    const list = storedList(m);
    if (list.length < perDay()) {
      // a damaged list of the same day: keep what is there (done stays done), add the missing ones
      const extra = draw(eligible(profile), 'missions:' + day + ':fill:' + list.length, perDay() - list.length, list.map((e) => e.id), runHeat(profile));
      m.list = list.concat(extra);
    } else if (list.length !== m.list.length) {
      m.list = list;
    }
  }
  touchClock(profile, now);
  return m.list;
}

/** The list ensureMissions would leave, without writing (views). */
function currentList(profile, now) {
  const m = isObj(profile) && isObj(profile.missions) ? profile.missions : {};
  const today = dayKey(now);
  const day = activeDay(m, today);
  if (day !== m.day) return draftMissions(profile, day);
  return storedList(m);
}

export function missionStat(summary, stat) {
  const s = isObj(summary) ? summary : {};
  const extracted = s.outcome === 'extracted';
  switch (stat) {
    case 'kills':
      return Math.floor(num(s.kills));
    case 'extractions':
      return extracted ? 1 : 0;
    case 'level':
      return Math.floor(num(s.level));
    case 'time':
      return round2(Math.min(1e7, num(s.time)));
    case 'miniBossKills':
      return Math.floor(num(s.miniBossKills));
    case 'bossKills':
      return s.bossKilled === true || s.zoneCleared === true ? 1 : 0;
    case 'creditsKept': {
      if (typeof s.creditsKept === 'number') return Math.floor(num(s.creditsKept));
      const r = typeof s.retention === 'number' && s.retention >= 0 && s.retention <= 1 ? s.retention : extracted ? 1 : 0;
      return Math.floor(num(s.credits) * r);
    }
    case 'bestCombo':
      return Math.floor(num(s.bestCombo));
    case 'evolutions':
      return Array.isArray(s.evolutions) ? s.evolutions.length : 0;
    case 'runs':
      return 1;
    case 'chestsOpened':
      return Math.floor(num(s.chestsOpened));
    case 'dailyRuns':
      return s.daily === true ? 1 : 0;
    case 'extractHeat':
      return extracted ? Math.floor(num(s.heat)) : 0;
    default:
      return 0;
  }
}

function viewOf(e) {
  const def = defOf(e.id);
  const target = targetOf(def, e.tier);
  const done = e.done === true;
  const progress = done ? target : Math.min(target, num(e.progress));
  const reward = rewardOf(def, e.tier);
  const xp = passXp();
  const parts = [];
  if (reward > 0) parts.push(fmtInt(reward) + ' Credits');
  if (xp > 0) parts.push(fmtInt(xp) + ' Pass-XP');
  return {
    id: e.id,
    text: missionText(def, e.tier),
    icon: ICONS[def.stat] || 'star',
    progress,
    target,
    done,
    reward,
    passXp: xp,
    pct: done ? 100 : Math.min(99, Math.floor((progress * 100) / target)),
    progressText: fmtValue(def, progress) + ' / ' + fmtValue(def, target),
    rewardText: parts.join(' + '),
  };
}

export function missionView(profile, now) {
  return currentList(profile, now).map(viewOf);
}

export function applyRunToMissions(profile, summary, now) {
  if (!isObj(profile) || !isObj(summary)) return [];
  const list = ensureMissions(profile, now);
  const out = [];
  for (const e of list) {
    if (!isObj(e) || e.done === true) continue;
    const def = defOf(e.id);
    if (!def) continue;
    const target = targetOf(def, e.tier);
    const value = missionStat(summary, def.stat);
    const prev = Math.min(target, num(e.progress));
    const next = def.mode === 'max' ? Math.max(prev, value) : prev + value;
    e.tier = tierOf(def, e.tier);
    e.progress = round2(Math.min(target, next));
    if (next < target) continue;
    e.done = true;
    e.progress = target;
    const g = grantReward(profile, { credits: rewardOf(def, e.tier), passXp: passXp() }, now);
    if (!isObj(profile.stats)) profile.stats = {};
    profile.stats.missionsDone = Math.min(MAX_COUNT, Math.floor(num(profile.stats.missionsDone)) + 1);
    out.push({ id: e.id, text: missionText(def, e.tier), reward: g.credits, passXp: g.passXp });
  }
  return out;
}

export function swapsLeft(profile, now) {
  const m = isObj(profile) && isObj(profile.missions) ? profile.missions : {};
  const day = activeDay(m, dayKey(now));
  const used = day === m.day ? Math.floor(num(m.swaps)) : 0;
  return Math.max(0, freeSwaps() - used);
}

export function swapMission(profile, index, now) {
  if (!isObj(profile) || !Number.isInteger(index) || index < 0) return false;
  const list = ensureMissions(profile, now);
  const m = profile.missions;
  if (index >= list.length || swapsLeft(profile, now) <= 0) return false;
  const e = list[index];
  if (!isObj(e) || e.done === true) return false;
  const used = Math.floor(num(m.swaps));
  const fresh = draw(eligible(profile), 'missions:' + m.day + ':swap:' + used, 1, list.map((x) => x.id), runHeat(profile));
  if (!fresh.length) return false;
  // a swap replaces a mission the player does not want – it never hands out a harder tier
  const def = defOf(e.id);
  fresh[0].tier = Math.min(fresh[0].tier, def ? tierOf(def, e.tier) : 0);
  list[index] = fresh[0];
  m.swaps = used + 1;
  return true;
}
