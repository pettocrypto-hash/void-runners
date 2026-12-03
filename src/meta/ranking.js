// Global online leaderboard rules (PLAN-LEADERBOARD.md) – shared by the game (src/services/online-board.js)
// and the server (backend/src/worker.js imports this file), so both judge names and runs the same
// way; the server's verdict is the binding one. Pure: no DOM, no network, no Math.random, no Date.
//
//   checkName(name) → { ok, reason: null | 'short' | 'long' | 'chars' | 'blocked' }
//   normalizeName(name) → the uniqueness key (lower case): „NeoRunner“, „NEORUNNER“ and „neorunner“ are one name
//   suggestName(localName, fallbackDigits?) → a valid form of the local profile name („Runner 1234“ → „Runner_1234“)
//   runScore(run) → the points of a submitted run (the daily formula, CONFIG.daily.score)
//   checkRun(run, { now, version? }) → { ok, error?, flags, score } – hard errors reject, flags only
//                                     hide the run from the lists until it is reviewed (PLAN §4)
//   boardsFor(run, now) → ['alltime'] (+ 'daily-YYYY-MM-DD' for a daily run of today or yesterday, UTC)
//   currentBoard(board, now) → the board to show (an earlier day's daily → today's)
//   isBoard(board) · toRun(summary, extra) (game side: getRunSummary → the submitted run)
//
// Run (what the game submits, all numbers finite):
//   { runId, version, endedAt (ms), time (s), kills, level, miniBossKills, bossKilled, extracted,
//     zoneIndex, characterId, heat, daily, day: 'YYYY-MM-DD' | null, score }
import { CONFIG } from '../config.js';
import { dayKey } from '../core/time.js';

export const NAME_MIN = 3;
export const NAME_MAX = 16;
const NAME_RE = /^[A-Za-z0-9_]+$/;
export const RUN_MAX_AGE_MS = 14 * 86400000; // the offline outbox keeps a run this long
export const RUN_MAX_TIME = 3600; // s: no honest run lasts longer (the horde ends it far earlier)
const DAY_MS = 86400000;
const RUN_ID_RE = /^[a-z0-9-]{6,48}$/;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const VERSION_RE = /^\d+\.\d+\.\d+$/;

// Flags (bits): suspicious, not impossible – the run is stored but stays out of the lists until a
// review clears it (PLAN §4.2). Limits from bot measurements: LIMITS below, tests/ranking.test.mjs.
export const FLAG = Object.freeze({
  KILL_RATE: 1, // more kills per minute than the strongest bot ever reached
  LEVEL_RATE: 2, // a level the XP curve cannot reach in that time
  BOSS_TIME: 4, // more mini-bosses than had spawned by then, or a zone boss before it came
  EXTRACT_TIME: 8, // an extraction at a moment no portal was open
  CLOCK: 16, // ended in the future (device clock far ahead)
  LONG_RUN: 32, // longer than LIMITS.longRun
});

// Reserved names: blocked as the whole name (as typed, without _, digits read as letters: „V0id“) and
// as a name made of reserved words only (Dev_Team, VR_Dev, also with digits: Dev_Team1). Inside a
// longer name they stay allowed („Team_Rocket“, „Void_Walker“, „System32“, „Android18“, „VR46“,
// „Dev1988“ – Dev is a first name too), except the words that pose as the operator (STAFF_PART) and
// the game's own name (BRAND_ANYWHERE). Offensive words count after undoing common digit-for-letter
// swaps. A short list on purpose: the report address and the admin rename (PLAN §5) do the rest;
// extend it, never shrink it without a reason.
const RESERVED = new Set([
  'admin', 'administrator', 'mod', 'moderator', 'support', 'system', 'server', 'official', 'staff', 'team',
  'dev', 'developer', 'owner', 'root', 'null', 'undefined', 'anonymous', 'unknown', 'help', 'void', 'vr',
  'voidrunners', 'void_runners', 'voidrunner', 'google', 'googleplay', 'android', 'apple', 'suno', 'cloudflare',
]);
// Words that pose as the operator: blocked as any part of a name (VR_Admin, TheAdmin, Support24, Admin1).
const STAFF_PART = new Set(['admin', 'administrator', 'mod', 'moderator', 'support', 'staff', 'official', 'developer', 'owner']);
// Long, unambiguous words are blocked anywhere in the name; short ones only as a whole part of it
// (split at _, digits and case changes), so „Scunthorpe“, „Ignazio“ or „Grape“ stay allowed.
const OFFENSIVE_ANYWHERE = [
  'nigger', 'nigga', 'faggot', 'hitler', 'siegheil', 'fuck', 'whore', 'hurensohn', 'arschloch', 'wichser',
  'missgeburt', 'schwuchtel', 'schlampe', 'fotze', 'kurwa', 'pierdol', 'jebac',
];
const BRAND_ANYWHERE = ['voidrunner']; // the game's name in a player name poses as the operator
const OFFENSIVE_PART = new Set(['nazi', 'nazis', 'cunt', 'rape', 'rapist', 'pedo', 'hure', 'spast', 'kanake', 'retard', 'cipa', 'ciota', 'nsdap', 'ss', 'kkk']);
// Neo-Nazi number codes: 1488 / 8814 anywhere, the others (88 „HH“, 18 „AH“, 14 „14 words“, 28
// „B&H“) only next to a word of that scene (Heil88, Adolf_18, White14) – 88 alone is a birth year.
const HATE_ANYWHERE = /1488|8814/;
const HATE_CODES = new Set(['14', '18', '28', '88', '1488', '8814']);
const HATE_CONTEXT = new Set(['heil', 'sieg', 'adolf', 'reich', 'aryan', 'arier', 'white', 'skinhead', 'fuehrer', 'fuhrer', 'hh', 'ah', 'sa', 'nsu', 'wpww']);
const LEET = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', 8: 'b', 9: 'g' };
const LEET_L = { ...LEET, 1: 'l' }; // „Hit1er“: a 1 stands for an l as often as for an i

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const isInt = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
const isNum = (v, lo, hi) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;

export function normalizeName(name) {
  return typeof name === 'string' ? name.toLowerCase() : '';
}

const unleetWith = (map) => (x) => x.replace(/[0-9]/g, (d) => map[d] || d);
const UNLEET = [unleetWith(LEET), unleetWith(LEET_L)];
// a digit run stands for letters (N4zi), or separates words (Nazi88, SS1488), or both: the digits
// at a word's edges separate, the inner ones are letters (N4zi88)
const DIGIT_READINGS = [
  ...UNLEET.map((u) => (w) => [u(w)]),
  (w) => w.split(/[0-9]+/),
  ...UNLEET.map((u) => (w) => [u(w.replace(/^[0-9]+|[0-9]+$/g, ''))]),
];

/**
 * The parts of a name, read every way a word can hide in it: split at _ and at case changes (camelCase,
 * and an upper-case run before lower case either way: NAZI|king, NAZI|King), digits as in
 * DIGIT_READINGS, single letters in a row joined again (S_S_Kid). Each reading is one list of
 * lower-case parts.
 */
function readings(name) {
  const camel = name.replace(/([a-z])([A-Z])/g, '$1_$2');
  const out = [];
  for (const cased of [camel.replace(/([A-Z]{2,})([a-z])/g, '$1_$2'), camel.replace(/([A-Z]+)([A-Z][a-z])/g, '$1_$2')]) {
    const words = cased.toLowerCase().split('_').filter(Boolean);
    for (const read of DIGIT_READINGS) {
      const parts = words.flatMap(read).filter(Boolean);
      out.push(parts);
      const joined = parts.join(' ').replace(/\b(\w) (?=\w\b)/g, '$1').split(' ');
      if (joined.length < parts.length) out.push(joined);
    }
  }
  return out;
}

/** Is `name` a valid public name? reason: why not (the server uses the same check). */
export function checkName(name) {
  if (typeof name !== 'string' || name.length < NAME_MIN) return { ok: false, reason: 'short' };
  if (name.length > NAME_MAX) return { ok: false, reason: 'long' };
  if (!NAME_RE.test(name)) return { ok: false, reason: 'chars' };
  const blocked = { ok: false, reason: 'blocked' };
  const low = normalizeName(name);
  const flat = low.replace(/_/g, '');
  // the whole name: as typed, without _, digits read as letters (1 → i and → l)
  const wholes = [low, flat, ...UNLEET.map((u) => u(flat))];
  for (const w of wholes) if (RESERVED.has(w) || OFFENSIVE_PART.has(w)) return blocked;
  // long words anywhere, also with digits slipped in („Fu2ck“)
  for (const w of [...wholes, flat.replace(/[0-9]/g, '')]) for (const bad of [...OFFENSIVE_ANYWHERE, ...BRAND_ANYWHERE]) if (w.includes(bad)) return blocked;
  if (HATE_ANYWHERE.test(flat)) return blocked;
  const codes = (low.match(/[0-9]+/g) || []).some((c) => HATE_CODES.has(c));
  for (const parts of readings(name)) {
    for (const part of parts) {
      if (OFFENSIVE_PART.has(part) || STAFF_PART.has(part)) return blocked;
      if (codes && HATE_CONTEXT.has(part)) return blocked;
    }
    if (parts.length > 1 && parts.every((p) => RESERVED.has(p))) return blocked;
  }
  return { ok: true, reason: null };
}

/**
 * A valid suggestion for the local profile name: spaces become _, umlauts their two-letter form,
 * other characters go; too short → padded with digits. Never checks availability (the server does).
 */
export function suggestName(localName, fallbackDigits = '0000') {
  let s = typeof localName === 'string' ? localName.trim() : '';
  s = s
    .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/Ä/g, 'Ae').replace(/Ö/g, 'Oe').replace(/Ü/g, 'Ue').replace(/ß/g, 'ss')
    .replace(/[\s.-]+/g, '_') // spaces, dots and dashes become _ („RUNNER-5357“ → „RUNNER_5357“)
    .replace(/[^A-Za-z0-9_]/g, '')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '');
  if (s.length < NAME_MIN) s = ('Runner_' + String(fallbackDigits).replace(/\D/g, '')).slice(0, NAME_MAX);
  s = s.slice(0, NAME_MAX);
  return checkName(s).ok ? s : ('Runner_' + String(fallbackDigits).replace(/\D/g, '')).slice(0, NAME_MAX);
}

function rates() {
  const d = CONFIG.daily && isObj(CONFIG.daily.score) ? CONFIG.daily.score : {};
  const r = (k) => (typeof d[k] === 'number' && Number.isFinite(d[k]) && d[k] > 0 ? d[k] : 0);
  return { kill: r('kill'), second: r('second'), level: r('level'), miniBoss: r('miniBoss'), boss: r('boss'), extract: r('extract') };
}

/** Points of a run – exactly meta/daily.js dailyScore for the same summary. */
export function runScore(run) {
  const r = rates();
  const s = isObj(run) ? run : {};
  const n = (v) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);
  return (
    Math.floor(n(s.kills) * r.kill) +
    Math.floor(Math.floor(typeof s.time === 'number' && s.time > 0 ? s.time : 0) * r.second) +
    Math.floor(n(s.level) * r.level) +
    Math.floor(n(s.miniBossKills) * r.miniBoss) +
    (s.bossKilled === true ? Math.floor(r.boss) : 0) +
    (s.extracted === true ? Math.floor(r.extract) : 0)
  );
}

export function dayOf(ms) {
  return dayKey(ms, { utc: true });
}

export function isBoard(board) {
  return board === 'alltime' || (typeof board === 'string' && /^daily-\d{4}-\d{2}-\d{2}$/.test(board));
}

/** The board to show at `now`: a daily board of an earlier day (UTC) moves on to today's, any other stays. */
export function currentBoard(board, now) {
  const today = 'daily-' + dayOf(now);
  return isBoard(board) && board !== 'alltime' && board !== today ? today : board;
}

/** The boards a valid run counts on: always 'alltime'; a daily run of today or yesterday (UTC) also its day. */
export function boardsFor(run, now) {
  const out = ['alltime'];
  if (run && run.daily === true && typeof run.day === 'string' && DAY_RE.test(run.day)) {
    const today = dayOf(now);
    const yesterday = dayOf(now - DAY_MS);
    if (run.day === today || run.day === yesterday) out.push('daily-' + run.day);
  }
  return out;
}

// --- plausibility (L4) ---------------------------------------------------------------------------
// The horde grows with time and heat, so the kills a run can reach grow about with t² and the spawn
// rate (CONFIG.heat.spawnRate per heat level). Measured 2026-12-02 with god-mode bots (they cannot
// die, so they meet the whole horde) with a maxed shop, level-5 abilities, every runner × zone:
//   heat 0: 480 kills at 2:00, ≈ 11.900 at 10:00, ≈ 28.400 at 15:00
//   heat 10: ≈ 1.170 at 2:00, ≈ 15.100 at 8:00, ≈ 45.100 at 15:00
//   level: 19 at 1:00, 33 at 2:00, 65 at 5:00, 115 at 10:00, 165 at 15:00 (god runs); honest bots up to 72 at 5:21
// The limits lie 35–160 % above those envelopes; tests/ranking.test.mjs re-measures with bots
// and fails when an honest run would be flagged.
// Re-measured 2026-12-03 with the shop's real maximum (computeMetaBonuses of a maxed profile: the
// Kernboost's +50 % damage on top of the upgrades), Phönix-Protokoll and the ad revive: 120 honest
// runs to the death (every runner × zone, heat 0–10) lasted 5:57–13:44 (median 7:29–10:56 per heat),
// at most 22.726 kills, level 118, 78.667 points; the god runs reach ≈ 31.800 kills at 15:00 at heat 0
// and ≈ 59.800 at heat 10. Past the horizon nobody honest is still alive, so the limits stop growing
// there: before, they kept growing with t² up to longRun, and a forged 25-minute run (263.250 kills,
// level 435) took first place with 618.500 points unflagged; now a forged run stays below ≈ 263.000.
const HORIZON = 900; // s
export const LIMITS = Object.freeze({
  killsAt: (t, heat) => {
    const s = Math.min(t, HORIZON);
    return (300 + 2.5 * s + 0.045 * s * s) * (1 + (CONFIG.heat && CONFIG.heat.spawnRate ? CONFIG.heat.spawnRate : 0.15) * heat);
  },
  levelAt: (t) => 15 + Math.min(t, HORIZON) * 0.28, // an honest bot reached 72 at 5:21 (above the god runs: luck with cards)
  horizon: HORIZON, // s: the measured range (god runs to 15:00; the longest honest run 13:44) – the limits stop growing here
  longRun: 1200, // s: longer than any honest run lasts (the longest measured: 13:44) – flagged
  portalSlack: 2, // s around a portal's open window (rounding of world.time, the decision state)
});

function portalOpenAt(t) {
  const P = CONFIG.portal || {};
  const first = P.firstAt || 60;
  const every = P.interval || 60;
  const life = (P.life || 20) + LIMITS.portalSlack;
  if (t < first - LIMITS.portalSlack) return false;
  const into = (t - first) % every;
  return into <= life || every - into <= LIMITS.portalSlack;
}

/**
 * Judges a submitted run. Hard errors (malformed, impossible, wrong score, too old) → { ok: false,
 * error }; otherwise { ok: true, flags, score } – flags > 0 keeps the run out of the lists until it
 * is reviewed. opts.now: the server's clock (ms); opts.minVersion: the oldest accepted game version
 * (the client declares its version itself: this keeps honest old builds out, it protects nothing).
 */
export function checkRun(run, opts) {
  const now = opts && typeof opts.now === 'number' ? opts.now : 0;
  const r = isObj(run) ? run : null;
  if (!r) return { ok: false, error: 'format' };
  if (typeof r.runId !== 'string' || !RUN_ID_RE.test(r.runId)) return { ok: false, error: 'runId' };
  if (typeof r.version !== 'string' || !VERSION_RE.test(r.version)) return { ok: false, error: 'version' };
  if (opts && typeof opts.minVersion === 'string' && cmpVersion(r.version, opts.minVersion) < 0) return { ok: false, error: 'version' };
  const zones = Array.isArray(CONFIG.zones) ? CONFIG.zones.length : 1;
  const heatMax = CONFIG.heat && Number.isInteger(CONFIG.heat.max) ? CONFIG.heat.max : 10;
  if (!isNum(r.time, 1, RUN_MAX_TIME)) return { ok: false, error: 'time' };
  if (!isInt(r.kills, 0, 1e7) || !isInt(r.level, 1, 10000) || !isInt(r.miniBossKills, 0, 1000)) return { ok: false, error: 'counts' };
  if (typeof r.bossKilled !== 'boolean' || typeof r.extracted !== 'boolean' || typeof r.daily !== 'boolean') return { ok: false, error: 'format' };
  if (!isInt(r.zoneIndex, 0, zones - 1)) return { ok: false, error: 'zone' };
  if (typeof r.characterId !== 'string' || !hasOwn(CONFIG.characters || {}, r.characterId)) return { ok: false, error: 'character' };
  if (!isInt(r.heat, 0, heatMax)) return { ok: false, error: 'heat' };
  if (r.daily && (r.heat !== 0 || typeof r.day !== 'string' || !DAY_RE.test(r.day))) return { ok: false, error: 'daily' };
  if (!isInt(r.score, 0, 1e12)) return { ok: false, error: 'score' };
  const score = runScore(r);
  if (r.score !== score) return { ok: false, error: 'score' };
  if (!isNum(r.endedAt, 0, 8.64e15)) return { ok: false, error: 'endedAt' };
  if (now > 0 && r.endedAt < now - RUN_MAX_AGE_MS) return { ok: false, error: 'stale' };
  let flags = 0;
  if (now > 0 && r.endedAt > now + DAY_MS) flags |= FLAG.CLOCK;
  if (r.kills > LIMITS.killsAt(r.time, r.heat)) flags |= FLAG.KILL_RATE;
  if (r.level > LIMITS.levelAt(r.time)) flags |= FLAG.LEVEL_RATE;
  if (r.time > LIMITS.longRun) flags |= FLAG.LONG_RUN;
  const B = CONFIG.bosses || {};
  const miniFirst = B.miniFirstAt || 120;
  const miniEvery = B.miniEvery || 120;
  const minisSpawned = r.time + 1 < miniFirst ? 0 : 1 + Math.floor((r.time + 1 - miniFirst) / miniEvery);
  if (r.miniBossKills > minisSpawned) flags |= FLAG.BOSS_TIME;
  if (r.bossKilled && r.time + 1 < (B.zoneAt || 300)) flags |= FLAG.BOSS_TIME;
  if (r.extracted && !r.bossKilled && !portalOpenAt(r.time)) flags |= FLAG.EXTRACT_TIME;
  return { ok: true, flags, score };
}

export function cmpVersion(a, b) {
  const pa = String(a).split('.').map(Number);
  const pb = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d !== 0) return d < 0 ? -1 : 1;
  }
  return 0;
}

/** Game side: the run to submit for an ended run (getRunSummary + version / end time / score). */
export function toRun(summary, extra) {
  const s = isObj(summary) ? summary : {};
  const e = isObj(extra) ? extra : {};
  const m = typeof s.seed === 'string' ? /^daily-(\d{4}-\d{2}-\d{2})$/.exec(s.seed) : null;
  const run = {
    runId: typeof s.runId === 'string' ? s.runId : '',
    version: typeof e.version === 'string' ? e.version : String(CONFIG.version || '0.0.0'),
    endedAt: typeof e.endedAt === 'number' ? Math.floor(e.endedAt) : 0,
    time: typeof s.time === 'number' && Number.isFinite(s.time) ? s.time : 0, // unrounded: the score floors it like dailyScore
    kills: s.kills | 0,
    level: s.level | 0,
    miniBossKills: s.miniBossKills | 0,
    bossKilled: s.bossKilled === true || s.zoneCleared === true,
    extracted: s.outcome === 'extracted',
    zoneIndex: s.zoneIndex | 0,
    characterId: typeof s.characterId === 'string' ? s.characterId : '',
    heat: s.heat | 0,
    daily: s.daily === true,
    day: s.daily === true && m ? m[1] : null,
    score: 0,
  };
  run.score = runScore(run);
  return run;
}
