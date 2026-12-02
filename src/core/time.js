// Calendar days for the meta layer (ARCHITECTURE §14.2). Pure: Date only serves as a calendar for a
// timestamp passed in (never Date.now()), so every result depends on the arguments and – for local
// days – on the device time zone alone.
//
//   DAY_MS, HOUR_MS, MINUTE_MS
//   dayKey(ms, { utc = false } = {}) → 'YYYY-MM-DD'
//        local: the calendar date at that instant in the device time zone, i.e. with the zone offset
//        OF THAT INSTANT (DST, half-hour zones, negative offsets and a zone change between two calls
//        all just work); utc: the UTC date. Invalid ms count as 0 (1970-01-01).
//   dayIndex(key) → n            days since 1970-01-01 (rotation, draws); NaN for anything but a valid key
//   isDayKey(v) → boolean        a real calendar date as 'YYYY-MM-DD' (1970 or later)
//   keyOfIndex(n) → 'YYYY-MM-DD' inverse of dayIndex (calendar of the UTC day n)
//   daysBetween(fromKey, toKey) → n | NaN   dayIndex(to) − dayIndex(from)
//   msUntilNextDay(ms, { utc = false } = {}) → ms > 0
//        until the next calendar day begins: utc → next UTC midnight; local → the first instant of the
//        next local date (23 or 25 h away across a DST change; where DST starts at midnight that is
//        01:00, where a whole date was skipped it is the day after)
//   formatCountdown(ms) → '45 s' | '12:05 min' | '3:12 h' | '3 Tage'
//        whole seconds rounded up (a running countdown never shows 0 too early); 'm:ss min' below
//        one hour, 'h:mm h' below 48 hours, whole days above; ≤ 0 or invalid → '0 s'
//        (the units in the page's language, core/i18n.js: English '3 days')
import { t } from './i18n.js';

export const MINUTE_MS = 60000;
export const HOUR_MS = 3600000;
export const DAY_MS = 86400000;

// Largest timestamp kept away from the end of the Date range, so local getters stay valid.
const MAX_MS = 8.64e15 - 2 * DAY_MS;
const KEY_RE = /^(\d{4,6})-(\d{2})-(\d{2})$/;

function isObj(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function toMs(ms) {
  const n = typeof ms === 'number' ? ms : Number(ms);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return n > MAX_MS ? MAX_MS : Math.floor(n);
}

function pad2(n) {
  return n < 10 ? '0' + n : String(n);
}

function pad4(n) {
  const s = String(n);
  return s.length >= 4 ? s : '0000'.slice(s.length) + s;
}

function utcOpt(opts) {
  return isObj(opts) && opts.utc === true;
}

export function dayKey(ms, opts) {
  const d = new Date(toMs(ms));
  if (utcOpt(opts)) return pad4(d.getUTCFullYear()) + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate());
  // the local getters apply the zone offset that is valid at this very instant
  return pad4(d.getFullYear()) + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
}

export function dayIndex(key) {
  if (typeof key !== 'string') return NaN;
  const m = KEY_RE.exec(key);
  if (!m) return NaN;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (y < 1970 || mo < 1 || mo > 12 || d < 1 || d > 31) return NaN;
  const t = new Date(0);
  t.setUTCFullYear(y, mo - 1, d); // not Date.UTC: years below 100 would map to 19xx there
  const ms = t.getTime();
  // 2026-02-30 rolls over into March: not a real date
  if (!Number.isFinite(ms) || t.getUTCFullYear() !== y || t.getUTCMonth() !== mo - 1 || t.getUTCDate() !== d) return NaN;
  return Math.floor(ms / DAY_MS);
}

export function isDayKey(v) {
  return typeof v === 'string' && Number.isFinite(dayIndex(v));
}

export function keyOfIndex(n) {
  const i = Number(n);
  return dayKey(Number.isFinite(i) && i > 0 ? Math.floor(i) * DAY_MS : 0, { utc: true });
}

export function daysBetween(fromKey, toKey) {
  return dayIndex(toKey) - dayIndex(fromKey);
}

export function msUntilNextDay(ms, opts) {
  const t = toMs(ms);
  if (utcOpt(opts)) return DAY_MS - (t % DAY_MS);
  const next = new Date(t);
  // 24:00 of the local date = the next local midnight; a midnight that does not exist (DST starting
  // at 00:00) resolves to the instant the clock jumps, i.e. the first moment of the new date
  next.setHours(24, 0, 0, 0);
  const left = next.getTime() - t;
  return Number.isFinite(left) && left > 0 ? left : DAY_MS - (t % DAY_MS);
}

export function formatCountdown(ms) {
  const n = Number(ms);
  const s = Number.isFinite(n) && n > 0 ? Math.ceil(n / 1000) : 0;
  if (s < 60) return t('{0} s', s);
  if (s < 3600) return t('{0} min', Math.floor(s / 60) + ':' + pad2(s % 60));
  if (s < 48 * 3600) return t('{0} h', Math.floor(s / 3600) + ':' + pad2(Math.floor((s % 3600) / 60)));
  return t('{0} Tage', Math.floor(s / 86400));
}
