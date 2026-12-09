// 2.2 C: the weekly plan (PLAN-2.2.md §3, CONFIG.weekly.rotations) – which week a moment belongs to and what that
// week plays. Pure and shared: the game (meta/weekly.js, main.js) and the Cloudflare worker (it bundles this file
// through meta/ranking.js) must agree on every week, so this file imports only the config and core/time.js – no
// DOM, no browser API, no Date.now(): every time is passed in as ms.
//
//   weekKeyOf(ms) → 'YYYY-MM-DD' | null   the Monday (UTC) of the week that contains ms; a week runs from Monday
//        00:00 UTC to the next (Sunday 23:59:59.999 still belongs to the week before). null for an invalid ms or
//        one before the first Monday since 1970 (1970-01-05) – a clock that broken has no week
//   isWeekKey(v) → boolean                 a UTC day key of a Monday – the same rule as profile.js (private there)
//   msUntilNextWeek(ms) → ms > 0           until the next Monday 00:00 UTC (an invalid ms counts as 0, like core/time.js)
//   weekSeed(week) → 'weekly-YYYY-MM-DD' | null   the run seed and board name of a week
//   weekOfSeed(seed) → 'YYYY-MM-DD' | null        the week of such a seed (inverse of weekSeed)
//   weekPlan(week) → { week, seed, characterId, zoneIndex, mutators, minVersion } | null
//        the row of that week, checked (a broken row → null: main.js never starts it, the server never accepts it).
//        null for an invalid key and for every week before row 1. The cycle rule (user decision F3, 08.12.2026):
//        a week after the last row plays row (weeks since row 1) mod (row count) – the week after the last row
//        plays row 1 again, and so on. Safe only together with the server date check of F3: without it a clock set
//        ahead could collect any number of future weeks. Appending rows changes which row a later cycle week plays,
//        so the worker is deployed before the first Monday of new rows (PLAN risk R9). The cycle needs a plan without
//        gaps (one row per Monday from row 1 on, tests/weekly-plan.test.mjs); a plan with a gap never cycles.
import { CONFIG } from '../config.js';
import { DAY_MS, dayIndex, isDayKey, keyOfIndex } from '../core/time.js';

const WEEK_DAYS = 7;
const FIRST_MONDAY = 4; // 1970-01-01 was a Thursday: day 4 (1970-01-05) is the first Monday
const MAX_MS = 8.64e15 - 2 * DAY_MS; // as core/time.js: away from the end of the Date range
const SEED_RE = /^weekly-(\d{4}-\d{2}-\d{2})$/;
const VERSION_RE = /^\d+\.\d+\.\d+$/;

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

/** Weekday of UTC day n: 0 = Monday … 6 = Sunday. */
function weekday(n) {
  return (((n + 3) % WEEK_DAYS) + WEEK_DAYS) % WEEK_DAYS;
}

export function isWeekKey(v) {
  return isDayKey(v) && (dayIndex(v) + 3) % WEEK_DAYS === 0;
}

export function weekKeyOf(ms) {
  const n = typeof ms === 'number' ? ms : Number(ms);
  if (!Number.isFinite(n) || n < FIRST_MONDAY * DAY_MS || n > MAX_MS) return null;
  const day = Math.floor(n / DAY_MS);
  return keyOfIndex(day - weekday(day));
}

export function msUntilNextWeek(ms) {
  const n = typeof ms === 'number' ? ms : Number(ms);
  const t = Number.isFinite(n) && n > 0 ? Math.min(n, MAX_MS) : 0;
  const day = Math.floor(t / DAY_MS);
  return (day - weekday(day) + WEEK_DAYS) * DAY_MS - t;
}

export function weekSeed(week) {
  return isWeekKey(week) ? 'weekly-' + week : null;
}

export function weekOfSeed(seed) {
  const m = typeof seed === 'string' ? SEED_RE.exec(seed) : null;
  return m && isWeekKey(m[1]) ? m[1] : null;
}

function rows() {
  const w = CONFIG.weekly;
  return isObj(w) && Array.isArray(w.rotations) ? w.rotations : [];
}

/** One row per Monday from row 1 on, nothing missing, nothing twice – only then does the plan cycle. */
function gapless(list, start) {
  for (let i = 0; i < list.length; i++) {
    if (!isObj(list[i]) || !isWeekKey(list[i].week) || dayIndex(list[i].week) !== start + i * WEEK_DAYS) return false;
  }
  return true;
}

/** The mutator ids of a row when they are valid: 1–2 known ids, each once, no rule key shared. Else null. */
function mutatorsOf(raw) {
  const M = isObj(CONFIG.weekly) && isObj(CONFIG.weekly.mutators) ? CONFIG.weekly.mutators : null;
  const order = M && Array.isArray(M.order) ? M.order : [];
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > 2) return null;
  const keys = new Set();
  for (let i = 0; i < raw.length; i++) {
    const id = raw[i];
    if (typeof id !== 'string' || order.indexOf(id) < 0 || raw.indexOf(id) !== i) return null;
    const def = hasOwn(M, id) ? M[id] : null;
    if (!isObj(def) || !isObj(def.rules)) return null;
    for (const k of Object.keys(def.rules)) {
      if (keys.has(k)) return null; // two mutators on the same number: which one wins would be a guess
      keys.add(k);
    }
  }
  return raw.slice();
}

export function weekPlan(week) {
  if (!isWeekKey(week)) return null;
  const list = rows();
  if (list.length === 0 || !isObj(list[0]) || !isWeekKey(list[0].week)) return null;
  const start = dayIndex(list[0].week);
  const w = (dayIndex(week) - start) / WEEK_DAYS;
  if (w < 0) return null;
  let row;
  if (w < list.length) {
    row = list[w];
    if (!isObj(row) || row.week !== week) return null; // a gap or a row out of order: never guess a week
  } else {
    if (!gapless(list, start)) return null;
    row = list[w % list.length];
  }
  const c = row.characterId;
  if (typeof c !== 'string' || !hasOwn(CONFIG.characters, c) || !isObj(CONFIG.characters[c])) return null;
  const z = row.zoneIndex;
  if (!Number.isInteger(z) || z < 0 || z >= CONFIG.zones.length) return null;
  const mutators = mutatorsOf(row.mutators);
  if (!mutators) return null;
  if (typeof row.minVersion !== 'string' || !VERSION_RE.test(row.minVersion)) return null;
  return { week, seed: weekSeed(week), characterId: c, zoneIndex: z, mutators, minVersion: row.minVersion };
}
