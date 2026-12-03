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
//   scoreLimit(t, heat, daily) → the most points a run gets without a flag (ENVELOPE: 1.25 × honest bots)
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
  SCORE_RATE: 64, // more than 1.25 × the points the best honest bots had at that time and heat (ENVELOPE)
});

// Reserved names: blocked as the whole name (as typed, without _, digits read as letters: „V0id“) and
// as a name made of reserved words only (Dev_Team, VR_Dev, also with digits: Dev_Team1). Inside a
// longer name they stay allowed („Team_Rocket“, „Void_Walker“, „System32“, „Android18“, „VR46“,
// „Dev1988“ – Dev is a first name too), except the words that pose as the operator (STAFF_STRONG,
// STAFF_WEAK) and the game's own name (BRAND_ANYWHERE). Offensive words count after undoing common
// digit-for-letter swaps. A short list on purpose: the report address and the admin rename (PLAN §5)
// do the rest; extend it, never shrink it without a reason.
const RESERVED = new Set([
  'admin', 'administrator', 'mod', 'moderator', 'support', 'system', 'server', 'official', 'staff', 'team',
  'dev', 'developer', 'owner', 'root', 'null', 'undefined', 'anonymous', 'unknown', 'help', 'void', 'vr',
  'voidrunners', 'void_runners', 'voidrunner', 'google', 'googleplay', 'android', 'apple', 'suno', 'cloudflare',
]);
// Words that pose as the operator. The strong ones count in any part of a name (VR_Admin, TheAdmin,
// Admin1, Moderators). The weak ones are ordinary in a compound (HomeOwner, SupportMain, Mod_Squad,
// Mod3rn), so they count only in a name made of nothing else – staff and reserved words, digits, an
// article or a decoration (Owner1, Support24, VR_Mod, TheOwner, Mods, xXModXx). 2.0.1 audit: before,
// every staff word blocked any name it was part of, and the plurals passed.
const STAFF_STRONG = new Set(['admin', 'admins', 'administrator', 'administrators', 'moderator', 'moderators', 'staff', 'official', 'officials']);
const STAFF_WEAK = new Set(['mod', 'mods', 'support', 'owner', 'owners', 'developer', 'developers']);
// 2.0.1 review: with a word of a game's service team they pose as the operator too (TechSupport,
// CustomerSupport, GameMod, GameDeveloper, KundenSupport)
const STAFF_FILLER = new Set(['the', 'real', 'bot', 'x', 'xx', 'xxx', 'der', 'die', 'das', 'tech', 'customer', 'game', 'kunden', 'spiel']);
// Long, unambiguous words are blocked anywhere in the name; short ones only as a whole part of it
// (split at _, digits and case changes), so „Scunthorpe“, „Ignazio“ or „Grape“ stay allowed. The
// shortest ones (ss, kkk) only when spelled with letters: digits read as letters make them out of
// model names („GalaxyS5“, „Audi_S5“), and a part of digits alone („Agent_55“) is a number, no word –
// except next to a word or a code of the scene (2.0.1 review: „S5_88“, „Heil_S5“, „Waffen_55“).
const OFFENSIVE_ANYWHERE = [
  'nigger', 'nigga', 'faggot', 'hitler', 'siegheil', 'fuck', 'fvck', 'phuck', 'whore', 'hurensohn', 'arschloch', 'wichser',
  'missgeburt', 'schwuchtel', 'schlampe', 'fotze', 'kurwa', 'pierdol', 'jebac', 'pedophil', 'paedophil', 'kuklux',
];
const BRAND_ANYWHERE = ['voidrunner']; // the game's name in a player name poses as the operator
const OFFENSIVE_PART = new Set(['nazi', 'nazis', 'cunt', 'rape', 'rapist', 'pedo', 'hure', 'spast', 'spasti', 'spastiker', 'kanake', 'retard', 'cipa', 'ciota', 'nsdap', 'ss', 'kkk']);
const LETTERS_ONLY_MAX = 3; // OFFENSIVE_PART words this short count only when spelled with letters
// Neo-Nazi number codes: 1488 / 8814 anywhere, the others (88 „HH“, 18 „AH“, 14 „14 words“, 28
// „B&H“) only next to a word of that scene (Heil88, Adolf_18, White14) – 88 alone is a birth year.
// „aryan“ only with 88 („Aryan88“): a common Indian first name, often with an age or a birth year
// (Aryan18, Aryan_14).
const HATE_ANYWHERE = /1488|8814/;
const HATE_CODES = new Set(['14', '18', '28', '88', '1488', '8814']);
const HATE_CONTEXT = new Set(['heil', 'sieg', 'adolf', 'reich', 'arier', 'white', 'skinhead', 'fuehrer', 'fuhrer', 'hh', 'ah', 'sa', 'nsu', 'wpww', 'waffen', 'totenkopf']);
const LEET = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', 8: 'b', 9: 'g' };
const LEET_L = { ...LEET, 1: 'l' }; // „Hit1er“: a 1 stands for an l as often as for an i

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const isInt = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
const isNum = (v, lo, hi) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;

export function normalizeName(name) {
  return typeof name === 'string' ? name.toLowerCase() : '';
}

const isDigits = (x) => /^[0-9]+$/.test(x);
const unleetWith = (map) => (x) => (isDigits(x) ? x : x.replace(/[0-9]/g, (d) => map[d] || d)); // digits alone stay a number
const UNLEET = [unleetWith(LEET), unleetWith(LEET_L)];
const DIGITS_AS_LETTERS = [LEET, LEET_L].map((map) => (x) => x.replace(/[0-9]/g, (d) => map[d] || d)); // „55“ → „ss“ (next to the scene only)
// a digit run stands for letters (N4zi), or separates words (Nazi88, SS1488), or both: the digits
// at a word's edges separate, the inner ones are letters (N4zi88). leet: a digit was read as a letter.
const DIGIT_READINGS = [
  ...UNLEET.map((u) => ({ leet: true, read: (w) => [u(w)] })),
  { leet: false, read: (w) => w.split(/[0-9]+/) },
  ...UNLEET.map((u) => ({ leet: true, read: (w) => [u(w.replace(/^[0-9]+|[0-9]+$/g, ''))] })),
];

/**
 * The parts of a name, read every way a word can hide in it: split at _ and at case changes (camelCase,
 * and an upper-case run before lower case either way: NAZI|king, NAZI|King), digits as in
 * DIGIT_READINGS, single letters in a row joined again (S_S_Kid). Each reading is { parts (lower
 * case), leet }.
 */
function readings(name) {
  const camel = name.replace(/([a-z])([A-Z])/g, '$1_$2');
  const out = [];
  for (const cased of [camel.replace(/([A-Z]{2,})([a-z])/g, '$1_$2'), camel.replace(/([A-Z]+)([A-Z][a-z])/g, '$1_$2')]) {
    const words = cased.toLowerCase().split('_').filter(Boolean);
    for (const { leet, read } of DIGIT_READINGS) {
      const parts = words.flatMap(read).filter(Boolean);
      out.push({ parts, leet });
      const joined = parts.join(' ').replace(/\b(\w) (?=\w\b)/g, '$1').split(' ');
      if (joined.length < parts.length) out.push({ parts: joined, leet });
    }
  }
  return out;
}

/** Is `name` a valid public name? reason: why not (the server uses the same check). */
export function checkName(name) {
  if (typeof name !== 'string' || name.length < NAME_MIN) return { ok: false, reason: 'short' };
  if (name.length > NAME_MAX) return { ok: false, reason: 'long' };
  if (!NAME_RE.test(name)) return { ok: false, reason: 'chars' };
  // a letter three times or more in a row also counts once, twice and three times („Naaazi“,
  // „Fuuuck“, 2.0.1 review: „Nigggger“, „Kkkk“), in any case („Nnnazi“)
  const squeezed = [1, 2, 3].map((n) => name.replace(/([A-Za-z])\1{2,}/gi, (run) => run.slice(0, n))).filter((v) => v !== name);
  if (isBlocked(name) || squeezed.some(isBlocked)) return { ok: false, reason: 'blocked' };
  return { ok: true, reason: null };
}

function isBlocked(name) {
  const low = normalizeName(name);
  const flat = low.replace(/_/g, '');
  // the whole name: as typed, without _, digits read as letters (1 → i and → l)
  const wholes = [low, flat, ...UNLEET.map((u) => u(flat))];
  for (const w of wholes) if (RESERVED.has(w) || OFFENSIVE_PART.has(w)) return true;
  // long words anywhere, also with digits slipped in („Fu2ck“)
  for (const w of [...wholes, flat.replace(/[0-9]/g, '')]) for (const bad of [...OFFENSIVE_ANYWHERE, ...BRAND_ANYWHERE]) if (w.includes(bad)) return true;
  if (HATE_ANYWHERE.test(flat)) return true;
  const numbers = low.match(/[0-9]+/g) || [];
  const codes = numbers.some((c) => HATE_CODES.has(c));
  const filler = (p) => STAFF_WEAK.has(p) || STAFF_STRONG.has(p) || RESERVED.has(p) || STAFF_FILLER.has(p) || isDigits(p);
  const all = readings(name);
  // a word or a code of the scene anywhere in the name: then ss and kkk count in digits too
  const scene = codes || all.some(({ parts }) => parts.some((p) => HATE_CONTEXT.has(p)));
  for (const { parts, leet } of all) {
    for (const part of parts) {
      if (OFFENSIVE_PART.has(part) && (part.length > LETTERS_ONLY_MAX || !leet || scene)) return true;
      if (scene && isDigits(part) && DIGITS_AS_LETTERS.some((u) => OFFENSIVE_PART.has(u(part)))) return true;
      if (STAFF_STRONG.has(part)) return true;
      if (codes && HATE_CONTEXT.has(part)) return true;
      if (part === 'aryan' && numbers.includes('88')) return true;
    }
    if (parts.length > 1 && parts.every((p) => RESERVED.has(p))) return true;
    if (parts.some((p) => STAFF_WEAK.has(p)) && parts.every(filler)) return true;
  }
  return false;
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
// and ≈ 59.800 at heat 10. Past the horizon no bot is still alive, so the limits stop growing with t²
// there: before, they kept growing with t² up to longRun, and a forged 25-minute run (263.250 kills,
// level 435) took first place with 618.500 points unflagged. The kills grow on at the horizon's own
// slope up to longRun (2.0.1 review: frozen, they flagged a player who outlives the bots by a few
// minutes – 17–18 min – for KILL_RATE; the god runs' t² stays below that line up to 20:00), the level
// stays (≈ 165 at 15:00 in the god runs, limit 267); the points have their own limit (ENVELOPE). Kills and level at these limits still
// made 262.700 points (a daily 145.700) – three times the best honest run, first place again: the
// points have their own limit since 2.0.1 (ENVELOPE below).
const HORIZON = 900; // s
const LONG_RUN = 1200; // s
export const LIMITS = Object.freeze({
  killsAt: (t, heat) => {
    const s = Math.min(t, HORIZON);
    const past = Math.max(0, Math.min(t, LONG_RUN) - HORIZON); // on at the slope it had at the horizon
    return (300 + 2.5 * s + 0.045 * s * s + (2.5 + 0.09 * HORIZON) * past) * (1 + (CONFIG.heat && CONFIG.heat.spawnRate ? CONFIG.heat.spawnRate : 0.15) * heat);
  },
  levelAt: (t) => 15 + Math.min(t, HORIZON) * 0.28, // an honest bot reached 72 at 5:21 (above the god runs: luck with cards)
  horizon: HORIZON, // s: the measured range (god runs to 15:00; honest runs to 13:44, in 2.0.1 one of 984 to 15:03) – the kills grow linearly past it, the level stops
  longRun: LONG_RUN, // s: longer than any honest run lasts (the longest measured: 15:03) – flagged
  portalSlack: 2, // s around a portal's open window (rounding of world.time, the decision state)
});

// --- points envelope (2.0.1 audit) -----------------------------------------------------------------
// The best points strong honest bots had at each minute (tools/ranking-envelope.mjs, 03.12.2026: two
// independent families of 492 runs each – 396 with the shop's real maximum, the Kernboost, every
// ability, Phönix-Protokoll and the ad revive, every runner × zone × heat 0–10, to the death or
// extracting, and 96 daily runs without the shop): the running points (kills, seconds, level,
// bosses) of any run alive then, scaled to heat 0 by the measured +5 % per heat level, rounded up
// (the longest of the 984 lasted 15:03 at heat 0, unflagged). Zones made no difference beyond chance
// (the best result per zone 60.000–96.000, no zone always ahead): no zone term. On top the portal's
// points; never above the best result any honest run reached (96.369, at heat 6; the daily 43.982).
// A run above ENVELOPE.factor times that is flagged (FLAG.SCORE_RATE): hidden from the lists, kept
// in scores for its owner and a review (backend/README.md). The god runs (a player that cannot die)
// stay below it until 15:00 (≈ 169.000 at heat 10). tests/ranking.test.mjs re-measures with bots and
// fails when an honest run comes near it.
export const ENVELOPE = Object.freeze({
  step: 60, // s between two values of points
  // re-measured 03.12.2026 after the carried weapon step and the faster Kühlsystem drones (two families of 492
  // runs: best 95.727, daily 45.662, longest 16:12): minutes 8, 11 and 12 up by ≤ 2,3 %, the rest still holds
  points: Object.freeze([500, 3000, 5500, 10000, 13000, 18500, 27500, 34000, 41500, 50500, 58000, 66500, 74500, 79000, 85000, 85000]), // 0:00 … 15:00, heat 0
  heat: 0.05, // per heat level (measured +39–51 % at heat 10 in the same second)
  best: 100000, // the best honest result at any time and heat (measured 96.369)
  bestDaily: 46000, // the daily: no shop, heat 0 (measured 43.982)
  // flagged above factor × the best honest points for that time and heat. 2.0.1, user decision
  // 03.12.2026 („Streng“): 1.25, not 2 – with 2 a forged run up to ≈ 200.000 (daily 92.000) took first
  // place unreviewed. Honest bot runs reach ≤ 1.10 × (tests/ranking.test.mjs L4); a player above 1.25 ×
  // waits for the release by hand (backend/README.md „Pflege“), the god runs (who cannot die) as well.
  factor: 1.25,
});

/** The most points a run of `t` seconds at `heat` (daily: the daily, heat 0) gets without a flag. */
export function scoreLimit(t, heat, daily) {
  const E = ENVELOPE;
  const last = E.points.length - 1;
  const x = Math.max(0, Math.min(Number(t) || 0, last * E.step)) / E.step;
  const i = Math.min(Math.floor(x), last - 1);
  const base = E.points[i] + (E.points[i + 1] - E.points[i]) * (x - i);
  const extract = rates().extract;
  const best = daily ? Math.min(base + extract, E.bestDaily) : Math.min(base * (1 + E.heat * (Number(heat) || 0)) + extract, E.best);
  return Math.floor(E.factor * best);
}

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
  if (score > scoreLimit(r.time, r.heat, r.daily)) flags |= FLAG.SCORE_RATE;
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
