// 2.2 relics (PLAN-2.2.md §2, ARCHITECTURE §37): the rules a relic puts on a run. createWorld copies them from
// CONFIG.relics[id].rules into world.rules – a fresh plain object of numbers and booleans (the snapshot stores it
// like any world field, never as a live CONFIG path). Every key has a neutral value, what a normal run plays with;
// a value that fails its check gets the neutral one, so a broken config can never break the schedule or make a
// relic stronger than its range. world.rules is null for a normal run, for the daily (older versions post to the
// same daily boards) and for an unknown id – the simulation checks no unlock (meta/relics.js does). Every consumer
// tests world.rules first, so a run without a relic takes exactly the paths of 2.1.4 (tests/run-golden.test.mjs).
// 2.2 C: the weekly challenge plays on the same keys – buildWeekRules merges the rules of a week's mutators
// (CONFIG.weekly.mutators) into one such object, with id 'week:' + the mutator ids. Imports only the config:
// world.js, stats.js, upgrades.js, hazards.js, extraction.js, bosses.js, spawner.js, enemies.js, pickups.js and
// snapshot.js use it without an import cycle.
//
//   maxHp, damage   factors on the final stat, before the clamp (stats.js; CONFIG.stats.min still holds)
//   cooldown        weapon cooldown factor after the clamp, like a skin's (stats.js)
//   weaponSlots     at most this many weapons, 0 = CONFIG.run.weaponSlots (upgrades.js)
//   weaponSteps     levels per level-up card of an owned weapon (upgrades.js; chests keep CONFIG.chest.levels)
//   creditFill      false = no credit filler card for a complete build (upgrades.js dealOffer)
//   noAbilities     every special ability locked for the run (world.js createAbilities)
//   stormZone       index of the zone whose storm plays in a zone without its own, -1 = none (hazards.js)
//   portalLife      s a normal portal stays open, 0 = CONFIG.portal.life (extraction.js; the golden one keeps finalLife)
//   bossAt          s of the zone boss, 0 = CONFIG.bosses.zoneAt (zoneBossAt: bosses.js, extraction.js)
//   miniFirstAt     s of the first mini-boss, 0 = CONFIG.bosses.miniFirstAt (world.js)
//   eliteMul        2.2 C: the director's elite chance × this, after its cap (spawner.js), whole 1–4; the elite's
//                   credit bonus roll ÷ this (pickups.js), so more elites never pay more
//   enemySpeed      2.2 C: normal enemies and their shots × this, 1–1.5 (enemies.js); bosses keep mods.speed
import { CONFIG } from '../config.js';

// the neutral rules, in world.rules key order (after `id`)
const NEUTRAL = Object.freeze({
  maxHp: 1,
  damage: 1,
  cooldown: 1,
  weaponSlots: 0,
  weaponSteps: 1,
  creditFill: true,
  noAbilities: false,
  stormZone: -1,
  portalLife: 0,
  bossAt: 0,
  miniFirstAt: 0,
  eliteMul: 1, // 2.2 C (ELITE-JAGD)
  enemySpeed: 1, // 2.2 C (TURBO-HORDE)
});
const KEYS = Object.freeze(Object.keys(NEUTRAL));

const own = (o, k) => o !== null && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k);
const num = (v) => typeof v === 'number' && Number.isFinite(v);
const int = (v) => Number.isInteger(v);
const inRange = (v, lo, hi) => num(v) && v >= lo && v <= hi;

/** The index of zone id `id` when that zone has a storm of its own ('storm' → 3), else -1. */
function stormZoneIndex(id) {
  if (typeof id !== 'string') return -1;
  const zones = CONFIG.zones;
  for (let i = 0; i < zones.length; i++) {
    const z = zones[i];
    if (z && z.id === id) return z.storm !== null && typeof z.storm === 'object' ? i : -1;
  }
  return -1;
}

/** `v` when it is a valid value of rule `k`, else undefined (→ the neutral value). */
function accept(k, v) {
  const P = CONFIG.portal;
  const B = CONFIG.bosses;
  switch (k) {
    case 'maxHp':
      return inRange(v, 0.1, 1) ? v : undefined;
    case 'damage':
      return inRange(v, 1, 3) ? v : undefined;
    case 'cooldown':
      return inRange(v, 0.5, 1) ? v : undefined;
    case 'weaponSlots':
      return int(v) && v >= 1 && v <= CONFIG.run.weaponSlots ? v : undefined;
    case 'weaponSteps':
      return int(v) && v >= 1 && v <= 4 ? v : undefined;
    case 'creditFill':
    case 'noAbilities':
      return typeof v === 'boolean' ? v : undefined;
    case 'stormZone': {
      const i = stormZoneIndex(v);
      return i >= 0 ? i : undefined;
    }
    case 'portalLife':
      // longer than the warning (a portal that opens flickering) and never longer than a normal one
      return num(v) && v > P.warnAt && v <= P.life ? v : undefined;
    case 'bossAt':
      // on the portal grid, before the usual time: that slot goes to the boss (extraction.js isBossSlot)
      return int(v) && v >= P.firstAt && v < B.zoneAt && (v - P.firstAt) % P.interval === 0 ? v : undefined;
    case 'miniFirstAt':
      return num(v) && v > 0 && v <= B.miniFirstAt ? v : undefined;
    case 'eliteMul':
      return int(v) && v >= 1 && v <= 4 ? v : undefined;
    case 'enemySpeed':
      return inRange(v, 1, 1.5) ? v : undefined;
    default:
      return undefined;
  }
}

/**
 * world.rules for relic `id` (a key of CONFIG.relics with a `rules` object) – or null for the daily
 * (opts.daily), a non-string and an unknown id. A fresh object each call: { id, ...every rule key }.
 */
export function buildRules(id, opts) {
  if (opts && opts.daily) return null;
  if (typeof id !== 'string' || !own(CONFIG.relics, id)) return null;
  const def = CONFIG.relics[id];
  const src = def !== null && typeof def === 'object' ? def.rules : null;
  if (src === null || typeof src !== 'object' || Array.isArray(src)) return null;
  const out = { id };
  for (let i = 0; i < KEYS.length; i++) {
    const k = KEYS[i];
    const v = own(src, k) ? accept(k, src[k]) : undefined;
    out[k] = v === undefined ? NEUTRAL[k] : v;
  }
  return out;
}

// 2.2 C (user decision F1): the lowest share of its credits a weekly run banks (world.mods.pay). The shell passes
// meta/weekly.weeklyPay (a ratio of two zone credit factors, at least about 0.67, so never near it); this only
// bounds a broken value – a weekly run never banks more than a normal run there, and never nothing.
export const WEEK_PAY_MIN = 0.05;
const WEEK_FORM = /^\d{4}-\d{2}-\d{2}$/;

/**
 * 2.2 C: world.rules of a weekly run with the mutators `ids` (1 or 2 ids of CONFIG.weekly.mutators.order, in the
 * order of the week's plan row) – a fresh object { id: 'week:' + ids.join('+'), ...every rule key, creditFill: false }.
 * Each mutator's rules go through the same checks as a relic's (a bad value is the neutral one). creditFill is false
 * in every week, whatever the mutators: a complete build gets the heal card alone, so no mutator pays a filler more
 * than another (PLAN-2.2.md C, risk R5). Null for anything but such a list: empty, more than 2 ids, a non-string,
 * an unknown or a repeated id, a relic id, a mutator without a rules object, two mutators that set the same key.
 */
export function buildWeekRules(ids) {
  const M = CONFIG.weekly ? CONFIG.weekly.mutators : null;
  if (!Array.isArray(ids) || ids.length < 1 || ids.length > 2 || M === null || typeof M !== 'object' || !Array.isArray(M.order)) return null;
  const set = {};
  for (let i = 0; i < ids.length; i++) {
    const id = ids[i];
    if (typeof id !== 'string' || !M.order.includes(id) || !own(M, id) || own(CONFIG.relics, id) || ids.indexOf(id) !== i) return null;
    const def = M[id];
    const src = def !== null && typeof def === 'object' ? def.rules : null;
    if (src === null || typeof src !== 'object' || Array.isArray(src)) return null;
    for (const k of Object.keys(src)) {
      if (own(set, k)) return null; // two mutators on one rule: which one wins would be a guess
      set[k] = src[k];
    }
  }
  const out = { id: `week:${ids.join('+')}` };
  for (let i = 0; i < KEYS.length; i++) {
    const k = KEYS[i];
    const v = own(set, k) ? accept(k, set[k]) : undefined;
    out[k] = v === undefined ? NEUTRAL[k] : v;
  }
  out.creditFill = false;
  return out;
}

/**
 * 2.2 C: what createWorld keeps of opts.weekly – { week, mutators } (a fresh copy, no other key) or null when it
 * is no weekly run: not an object, a week that is not of the form 'YYYY-MM-DD' (meta/weekplan.js checks it is a
 * Monday of the plan; the simulation knows no calendar) or mutators buildWeekRules refuses.
 */
export function weekOf(o) {
  if (o === null || typeof o !== 'object' || Array.isArray(o)) return null;
  if (typeof o.week !== 'string' || !WEEK_FORM.test(o.week)) return null;
  if (buildWeekRules(o.mutators) === null) return null;
  return { week: o.week, mutators: o.mutators.slice() };
}

/** 2.2 C: world.mods.pay of a weekly run – `v` within [WEEK_PAY_MIN, 1]; anything but a finite number is 1. */
export function weekPay(v) {
  return typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(WEEK_PAY_MIN, v)) : 1;
}

/** s of the zone boss in this run: the relic's bossAt (Zeitdruck), else CONFIG.bosses.zoneAt. */
export function zoneBossAt(world) {
  const r = world ? world.rules : null;
  return r && r.bossAt > 0 ? r.bossAt : CONFIG.bosses.zoneAt;
}

/** True when a and b are rule objects with the same id and the same value for every rule key (snapshot.js). */
export function rulesEqual(a, b) {
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return false;
  if (!own(a, 'id') || !own(b, 'id') || a.id !== b.id) return false;
  for (let i = 0; i < KEYS.length; i++) {
    const k = KEYS[i];
    if (!own(a, k) || !own(b, k) || a[k] !== b[k]) return false;
  }
  return true;
}
