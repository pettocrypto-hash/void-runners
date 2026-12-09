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
//   missionStat(summary, stat, zone?) → number  a run's value of a mission stat: kills, extractions
//        (1 when extracted), level, time, miniBossKills, bossKills (1 for a zone boss), creditsKept,
//        bestCombo, evolutions (count), runs (1), chestsOpened, dailyRuns (1 for a daily run),
//        extractHeat (the run's heat when extracted, else 0); 2.0 Phase 6: kills_<type> (the run's
//        kills of one enemy type or boss, summary.enemyKills), abilitiesUsed (special abilities used,
//        all three together), zoneExtractions (1 when extracted in zone index `zone`, else 0; 2.2 A: never for an abyss
//        run – it plays at ION-STURM's values but is no zone; review L-A1: never for any summary with an abyss marker,
//        valid or not, abyss.hasAbyssMarker)
//   draftMissions(profile, day) → [{ id, tier, progress: 0, done: false }]   the draw of a day
//
// Eligibility (draw, top-up and swap alike) – a mission only comes when the player can finish it:
// - minHeat (the heat mission): max(heat, bestHeat) ≥ minHeat AND its easiest target ≤ reach;
//   tiers only up to the target ≤ reach. reach = heat + 1 (one extraction away, never three), heat =
//   profile.heat, the heat the next run starts at (a death lowers it below bestHeat – the target counts
//   from here). 2.1: never above the heat cap of the highest zone the player has unlocked – a run plays at
//   most at its zone's cap (shop.zoneHeatMax), so „Heat 4" is not drawn while only zone 1 (cap 3) is open.
// - minBossKills (the zone-boss mission): profile.stats.bossKills ≥ minBossKills – it waits for the
//   first zone boss beaten. A pool entry may set it; without it a mission on 'bossKills' needs 1.
// - 2.0 Phase 6: zone (a mission about one zone, e.g. ION-STURM): that zone is unlocked
//   (profile.zonesUnlocked > zone); its zone stats count runs in that zone only.
// - 2.0 Phase 6: minKills (a mission on kills_<type>): the collection holds ≥ minKills kills of that
//   type already (profile.collection.enemies) – PHALANX and TEMPEST wait for the first one beaten.
// - 2.0: minAbilities (the special-attack mission): at least that many abilities unlocked
//   (shop.abilityUnlocked: their zone boss beaten) – a new player has none, so no buttons in any run.
import { CONFIG } from '../config.js';
import { t } from '../core/i18n.js';
import { dayIndex, dayKey, isDayKey } from '../core/time.js';
import { RNG, hashString } from '../core/rng.js';
import { touchClock } from './profile.js';
import { grantReward } from './rewards.js';
import { hasAbyssMarker } from './abyss.js';
import { abilityIds, abilityUnlocked, zoneHeatMax, zoneReward, zonesUnlockedOf } from './shop.js';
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
  abilitiesUsed: 'nova', // 2.0 Phase 6
  zoneExtractions: 'portal',
};
const KILLS_RE = /^kills_([a-z][a-z0-9]{0,31})$/i; // 2.0 Phase 6: kills of one enemy type or boss

const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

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

/** Kills of one enemy type the collection holds (profile.collection.enemies[type]). */
function collectionKills(profile, type) {
  const c = isObj(profile) && isObj(profile.collection) && isObj(profile.collection.enemies) ? profile.collection.enemies : null;
  return c && hasOwn(c, type) ? Math.floor(num(c[type])) : 0;
}

/** The zone index a mission plays in (def.zone), or -1 for a mission of every zone. */
function zoneOf(def) {
  const z = Number(def.zone);
  return Number.isInteger(z) && z >= 0 ? z : -1;
}

/**
 * 2.0 Phase 6: zone unlocked (def.zone) and enough kills of the type in the collection (def.minKills);
 * 2.0: enough special attacks unlocked (def.minAbilities).
 */
function contentReady(profile, def) {
  const z = zoneOf(def);
  if (z >= 0 && (z >= CONFIG.zones.length || zonesUnlockedOf(profile) <= z)) return false;
  const abilities = Number(def.minAbilities);
  if (abilities > 0 && abilityIds().filter((id) => abilityUnlocked(profile, id)).length < abilities) return false;
  const need = Number(def.minKills);
  if (!(need > 0)) return true;
  const k = KILLS_RE.exec(String(def.stat));
  return k !== null && collectionKills(profile, k[1]) >= need;
}

/** Zone bosses a player must have beaten before the mission comes (the zone-boss mission: 1). */
function minBossKills(def) {
  const n = Number(def.minBossKills);
  if (def.minBossKills !== undefined && Number.isFinite(n)) return n;
  return def.stat === 'bossKills' ? 1 : 0;
}

/**
 * The highest heat the next runs can be extracted at: one extraction above the heat they start at (runHeat),
 * and – 2.1 – never above the heat cap of the highest zone the player has unlocked (shop.zoneHeatMax).
 */
function reachHeat(profile) {
  return Math.min(runHeat(profile) + 1, zoneHeatMax(zonesUnlockedOf(profile) - 1));
}

/**
 * Highest tier of `def` a player who can reach heat `reach` (reachHeat) can finish today: missions with
 * minHeat (extract at heat n or higher) only up to n ≤ reach – one extraction away, never three, and never
 * above what the unlocked zones carry; -1 when not even the easiest tier is (the mission is not eligible then).
 */
function tierCap(def, reach) {
  if (!(Number(def.minHeat) > 0)) return def.n.length - 1;
  let cap = -1;
  for (let i = 0; i < def.n.length; i++) if (Number(def.n[i]) <= reach) cap = i;
  return cap;
}

function eligible(profile) {
  const known = knownHeat(profile);
  const reach = reachHeat(profile);
  const bosses = bossKillsOf(profile);
  return pool().filter((d) => !(Number(d.minHeat) > known) && tierCap(d, reach) >= 0 && !(minBossKills(d) > bosses) && contentReady(profile, d));
}

/** Deterministic pick of `count` missions for `day` from `defs`, excluding `skip` ids. */
function draw(defs, label, count, skip, reach = 1) {
  const rng = new RNG(hashString(label));
  const avail = defs.filter((d) => skip.indexOf(d.id) < 0);
  const out = [];
  while (out.length < count && avail.length) {
    const i = Math.floor(rng.next() * avail.length);
    const def = avail.splice(i, 1)[0];
    const tier = Math.floor(rng.next() * def.n.length); // always drawn: the sequence stays the same
    out.push({ id: def.id, tier: Math.max(0, Math.min(tier, tierCap(def, reach))), progress: 0, done: false });
  }
  return out;
}

export function draftMissions(profile, day) {
  if (!isDayKey(day)) return [];
  return draw(eligible(profile), 'missions:' + day, perDay(), [], reachHeat(profile));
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
      const extra = draw(eligible(profile), 'missions:' + day + ':fill:' + list.length, perDay() - list.length, list.map((e) => e.id), reachHeat(profile));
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

export function missionStat(summary, stat, zone) {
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
    // 2.0 Phase 6
    case 'abilitiesUsed': {
      const u = isObj(s.abilitiesUsed) ? s.abilitiesUsed : {};
      const order = isObj(CONFIG.abilities) && Array.isArray(CONFIG.abilities.order) ? CONFIG.abilities.order : [];
      let n = 0;
      for (const id of order) if (hasOwn(u, id)) n += Math.floor(num(u[id]));
      return Math.min(MAX_COUNT, n);
    }
    case 'zoneExtractions':
      // 2.2 A: an exit from the abyss (zoneIndex 3) is no extraction in ION-STURM – nor is any marked summary (L-A1)
      return extracted && !hasAbyssMarker(s) && Number.isInteger(zone) && zone >= 0 && s.zoneIndex === zone ? 1 : 0;
    default: {
      const k = KILLS_RE.exec(String(stat));
      const kills = k !== null && isObj(s.enemyKills) ? s.enemyKills : null;
      return kills && hasOwn(kills, k[1]) ? Math.floor(num(kills[k[1]])) : 0;
    }
  }
}

/** Icon of a mission: def.icon, the stat's icon, for kills_<type> the type's own (ui/icons.js). */
function iconOf(def) {
  if (typeof def.icon === 'string') return def.icon;
  if (hasOwn(ICONS, def.stat)) return ICONS[def.stat];
  const k = KILLS_RE.exec(String(def.stat));
  const boss = k && isObj(CONFIG.bosses) && hasOwn(CONFIG.bosses, k[1]) && isObj(CONFIG.bosses[k[1]]) && typeof CONFIG.bosses[k[1]].hp === 'number';
  if (k && (hasOwn(CONFIG.enemies, k[1]) || boss)) return k[1];
  return k ? 'skull' : 'star';
}

function viewOf(e, profile) {
  const def = defOf(e.id);
  const target = targetOf(def, e.tier);
  const done = e.done === true;
  const progress = done ? target : Math.min(target, num(e.progress));
  // 2.1: an open mission shows what it pays this profile today (× the factor of its highest zone). A done one
  // shows what it paid: `paid`, or the table value for one booked before 2.1, when there was no factor (browser
  // check 04.12.2026: a mission of the morning said „Gutgeschrieben +840“ after the update, it had paid 280).
  const base = rewardOf(def, e.tier);
  const paid = Math.floor(num(e.paid));
  const reward = done ? (paid > 0 ? paid : base) : zoneReward(profile, base);
  const xp = passXp();
  const parts = [];
  if (reward > 0) parts.push(t('{0} Credits', fmtInt(reward)));
  if (xp > 0) parts.push(t('{0} Pass-XP', fmtInt(xp)));
  return {
    id: e.id,
    text: missionText(def, e.tier),
    icon: iconOf(def),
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
  return currentList(profile, now).map((e) => viewOf(e, profile));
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
    const value = missionStat(summary, def.stat, zoneOf(def));
    const prev = Math.min(target, num(e.progress));
    const next = def.mode === 'max' ? Math.max(prev, value) : prev + value;
    e.tier = tierOf(def, e.tier);
    e.progress = round2(Math.min(target, next));
    if (next < target) continue;
    e.done = true;
    e.progress = target;
    // 2.1: × the factor of the highest zone the profile has opened – a run that just opened one pays with it
    const credits = zoneReward(profile, rewardOf(def, e.tier));
    if (credits > 0) e.paid = credits; // what the list shows from now on, whatever zone opens later
    const g = grantReward(profile, { credits, passXp: passXp() }, now);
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
  const fresh = draw(eligible(profile), 'missions:' + m.day + ':swap:' + used, 1, list.map((x) => x.id), reachHeat(profile));
  if (!fresh.length) return false;
  // a swap replaces a mission the player does not want – it never hands out a harder tier
  const def = defOf(e.id);
  fresh[0].tier = Math.min(fresh[0].tier, def ? tierOf(def, e.tier) : 0);
  list[index] = fresh[0];
  m.swaps = used + 1;
  return true;
}
