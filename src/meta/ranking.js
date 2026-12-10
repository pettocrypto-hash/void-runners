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
//   currentBoard(board, now) → the board to show (an earlier day's daily → today's, 2.2 C: an earlier week → this one)
//   isBoard(board) · toRun(summary, extra) (game side: getRunSummary → the submitted run)
//
// Run (what the game submits, all numbers finite):
//   { runId, version, endedAt (ms), time (s), kills, level, miniBossKills, bossKilled, extracted,
//     zoneIndex, characterId, heat, daily, day: 'YYYY-MM-DD' | null, score }
//
// 2.2 C (weekly challenge, PLAN-2.2.md §3): weekly and relic runs have their own path, POST /v2/scores – never v1,
// so neither an old worker nor a stale client can put them on ALLZEIT as a normal run (risk R1). checkRun, toRun and
// boardsFor stay exactly as in 2.1.4: the worker of 2.2 judges every v1 run of every older build the same way
// (tests/fixtures/ranking-verdicts-v1.json, risk R2).
//   toRunV2(summary, extra) → toRun(…) + { mode: 'weekly' | 'relic', week, mutators, relic }
//   checkRunV2(run, { now, minVersion }) → { ok, error?, flags, score, boards } – checkRun first, then the mode
//   isV2Run(run) → true when a run carries a marker of the v2 path (mode, week, mutators or relic)
//   WEEKLY_LIMITS[mutator] / RELIC_LIMITS[relic] → { kills, level, score }: factors on LIMITS and the envelope
// Its errors are 'path', 'week' and 'relic' – never 'version': a 422 'version' forces the app update (2.2 E,
// src/services/online-board.js refusedVersion), so only MIN_VERSION may answer it (risk R10).
//
// 2.2 A (DER ABGRUND, the endless mode, ARCHITECTURE.md §39): abyss runs take the v2 path too, to a board of their own
// for all time – never ALLZEIT. Their value is depth × 10.000 + seconds (≤ 9.999): the depth counts first, the longer
// time breaks a tie.
//   ABYSS_BOARD = 'abyss' · abyssScore(run) → that value · abyssScoreParts(score) → { depth, time } (the rows)
//   checkAbyssRun(run, { now, minVersion }) → { ok, error?, flags, score, boards: ['abyss'] } – checkRunV2 hands every
//     run with mode 'abyss' to it before checkRun: its 3.600-s bound and its points do not fit a run of an hour.
//     Errors 'abyss' (a fixed rule of the mode broken) and 'score'; checkRun's own format errors as they are – again
//     'version' only for a missing or malformed version and MIN_VERSION.
//   ABYSS_LIMITS: its lines (kills, level over time), the long run and the depth that is flagged.
//   ABYSS_FLAG = { DEPTH: 128 }: the abyss's own flag bit, apart from FLAG (which stays checkRun's set, review L-A2).
import { CONFIG } from '../config.js';
import { dayIndex, dayKey } from '../core/time.js';
import { buildRules, buildWeekRules, zoneBossAt } from '../game/rules.js';
import { isWeekKey, weekKeyOf, weekPlan } from './weekplan.js';

// the worker bundles this file; it reads the weekly plan through it
export { weekKeyOf, weekPlan };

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
// 2.2 A review (L-A2): the abyss's own flag lives apart from FLAG. FLAG stays exactly checkRun's set, the one the v1
// golden covers (tests/ranking.test.mjs „covers every flag“) – and stays plainly enumerable: a bit hidden inside FLAG
// would be missed by any tool that walks it. A stored flags value is one bit field for both (the worker and the
// moderation SQL read flags <> 0); ABYSS_FLAG's bits never overlap FLAG's.
export const ABYSS_FLAG = Object.freeze({
  DEPTH: 128, // an abyss run deeper than ABYSS_LIMITS.depthFlag; only checkAbyssRun sets it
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

const WEEK_BOARD = 'weekly-';
export const ABYSS_BOARD = 'abyss'; // 2.2 A: one board for all time, like ALLZEIT

/** 'alltime', 'daily-YYYY-MM-DD', (2.2 C) 'weekly-<Monday>' (meta/weekplan.js isWeekKey) or (2.2 A) 'abyss'. */
export function isBoard(board) {
  return board === 'alltime' || board === ABYSS_BOARD || (typeof board === 'string' && (/^daily-\d{4}-\d{2}-\d{2}$/.test(board) || isWeekBoard(board)));
}

function isWeekBoard(board) {
  return typeof board === 'string' && board.startsWith(WEEK_BOARD) && isWeekKey(board.slice(WEEK_BOARD.length));
}

/**
 * The board to show at `now`: a daily board of an earlier day (UTC) moves on to today's, any other stays. 2.2 C: a
 * weekly board of another week moves on to this week's (a clock so broken that it has no week keeps it). 2.2 A: the
 * abyss board stays – it has no day.
 */
export function currentBoard(board, now) {
  if (board === ABYSS_BOARD) return board;
  if (isWeekBoard(board)) {
    const week = weekKeyOf(now);
    return week ? WEEK_BOARD + week : board;
  }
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

// lifeS: 2.2 C, a relic's portalLife (Zeitdruck: 10 s); checkRun passes none and keeps CONFIG's
function portalOpenAt(t, lifeS) {
  const P = CONFIG.portal || {};
  const first = P.firstAt || 60;
  const every = P.interval || 60;
  const life = (lifeS > 0 ? lifeS : P.life || 20) + LIMITS.portalSlack;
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

// --- 2.2 C: the v2 path – weekly and relic runs ----------------------------------------------------
// The limits for a run the v1 envelopes were not measured for: factors on LIMITS.killsAt / levelAt and on
// scoreLimit (≥ 1: a mutator or a relic may let an honest run kill, level or score faster). A weekly run is judged
// like the daily – heat 0, no shop, abilities at level 1 (meta/weekly.js, main.js) – so by the daily's envelope,
// times the product of its mutators' factors. A relic run is a normal run with the shop: the normal envelope at its
// heat, times its relic's factor.
// MEASURED (2.2 C, group L, 09.12.2026) with honest bot runs (tools/balance/weekly.mjs; every second a run lived
// judged as a death then and, with a portal open, as an extraction) – the highest share of the line at factor 1:
//   weekly: the 26 plan rows × to the death / for the zone boss / out at the 4th / at the 2nd portal × 15 seeds
//     (heat 0, no shop, no revive): points ≤ 0.875, kills ≤ 0.60, level ≤ 0.46 for every mutator and pair – the
//     daily's envelope fits as it is (1 is the floor: a factor under 1 refuses the run)
//   relic: each relic × runner × zone × heat 0 / middle / cap × the same four ways × 5–8 seeds, the shop at its
//     maximum, Phönix-Protokoll and the ad revive (as tools/ranking-envelope.mjs) – a normal run reaches points 0.93,
//     kills 0.77, level 0.66 there. Glasherz 0.90 and Eine Waffe 0.90: 1, as v1 judges a normal run (the provisional
//     1.1 let a Glasherz run 10 % over the line through); Sturmfront 0.99 – its lightning thins the horde in long
//     runs: 1.1 (0.90 of its line); Zeitdruck 1.03 – its zone boss comes a minute before the envelope expects one:
//     1.15 (0.90). Kills ≤ 0.79 and level ≤ 0.67 for every relic: 1.
// Stille has no entry: with −20 % cooldown and the two revives honest runs lived up to 21:55, and a run over
// LIMITS.longRun (20:00) is flagged whatever its factors – the time has none. A relic without an entry is not judged
// at all: its runs stay on the device (main.js queueOnline sends only the relics listed here; the worker answers 422
// 'relic'). A new relic or mutator, or a changed rule number, gets its entry only from a new measurement.
export const WEEKLY_LIMITS = Object.freeze({
  single: Object.freeze({ kills: 1, level: 1, score: 1 }),
  elite: Object.freeze({ kills: 1, level: 1, score: 1 }),
  turbo: Object.freeze({ kills: 1, level: 1, score: 1 }),
  glasscannon: Object.freeze({ kills: 1, level: 1, score: 1 }),
});
export const RELIC_LIMITS = Object.freeze({
  glass: Object.freeze({ kills: 1, level: 1, score: 1 }),
  solo: Object.freeze({ kills: 1, level: 1, score: 1 }),
  stormfront: Object.freeze({ kills: 1, level: 1, score: 1.1 }),
  rush: Object.freeze({ kills: 1, level: 1, score: 1.15 }),
});
// 2.2 A: 'depth' – an abyss run's marker (toRunV2); a v1 run with it gets 422 'path' like one with any other marker
const V2_MARKERS = ['mode', 'week', 'mutators', 'relic', 'depth'];
const WEEK_MS = 7 * DAY_MS;
const NEUTRAL_LIMITS = Object.freeze({ kills: 1, level: 1, score: 1 });

/** True when `run` carries a marker of the v2 path (mode, week, mutators, relic or depth, not null): it never goes over v1. */
export function isV2Run(run) {
  return isObj(run) && V2_MARKERS.some((k) => run[k] !== undefined && run[k] !== null);
}

/**
 * Game side: the run to submit over /v2 for an ended weekly, relic or abyss run – toRun plus its markers. A summary
 * with a depth (2.2 A: summary.abyss) is an abyss run – that check comes first, as in main.js onlinePath –, one with a
 * week (meta: summary.weekly) a weekly run, any other one a relic run; never a v1 run, whatever the summary holds (a
 * broken one is refused by the server, it never lands on ALLZEIT as a normal run). Contradictions are kept, not
 * cleaned: a weekly summary with a relic keeps it, and the server refuses the run ('week'); an abyss summary with a
 * week or a relic keeps them as well ('abyss'). An abyss run's score is abyssScore (its depth and time), not runScore.
 */
export function toRunV2(summary, extra) {
  const s = isObj(summary) ? summary : {};
  const run = toRun(summary, extra);
  const abyss = s.abyss !== undefined && s.abyss !== null;
  const weekly = s.weekly !== undefined && s.weekly !== null;
  run.mode = abyss ? 'abyss' : weekly ? 'weekly' : 'relic';
  run.week = weekly ? (typeof s.weekly === 'string' ? s.weekly : '') : null;
  run.mutators = weekly ? (Array.isArray(s.mutators) ? s.mutators.slice() : []) : null;
  run.relic = typeof s.relic === 'string' ? s.relic : null;
  if (abyss) {
    run.depth = typeof s.abyss === 'number' && Number.isFinite(s.abyss) ? s.abyss : 0;
    run.score = abyssScore(run);
  }
  return run;
}

const absent = (v) => v === undefined || v === null;
const sameIds = (a, b) => Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((v, i) => v === b[i]);

/** The factors of a list of keys in a limits table (each key's own, multiplied) – null when one has none. */
function limitsOf(table, ids) {
  const out = { ...NEUTRAL_LIMITS };
  for (const id of ids) {
    const l = hasOwn(table, id) ? table[id] : null;
    if (!isObj(l)) return null;
    for (const k of Object.keys(NEUTRAL_LIMITS)) {
      const f = l[k];
      if (typeof f !== 'number' || !Number.isFinite(f) || f < 1) return null;
      out[k] *= f;
    }
  }
  return out;
}

/**
 * Judges a run of the v2 path (POST /v2/scores). First everything checkRun does (its hard errors come back as they
 * are – 'version' only for MIN_VERSION); then:
 *   weekly: its week is this one or last one by the server's clock, it has a plan row (meta/weekplan.js) and plays
 *           it – runner, zone, mutators in their order –, its version is at least the row's minVersion, heat 0, no
 *           daily, no relic → boards ['weekly-' + week]; else error 'week'
 *   relic:  a relic listed in RELIC_LIMITS, no daily, no week, no mutators → boards ['alltime']; else error 'relic'
 *   abyss (2.2 A): checkAbyssRun, before checkRun – its own rules, its own board ['abyss']
 *   anything else: error 'path' (a normal or daily run goes over v1)
 * A weekly or relic run with an abyss depth is refused as well ('week' / 'relic'): a run is one of the three.
 * The flags are checkRun's, with the run's own schedule (buildRules / buildWeekRules: Zeitdruck's zone boss at 4:00,
 * its first mini-boss at 1:00, its portals open 10 s) and the limits above. → { ok, error?, flags, score, boards }
 */
export function checkRunV2(run, opts) {
  if (isObj(run) && run.mode === 'abyss') return checkAbyssRun(run, opts);
  const v = checkRun(run, opts);
  if (!v.ok) return { ok: false, error: v.error };
  const now = opts && typeof opts.now === 'number' ? opts.now : 0;
  const r = run;
  let rules;
  let limits;
  let boards;
  let daily;
  if (r.mode === 'weekly') {
    const fail = { ok: false, error: 'week' };
    // 2.2 C review L1: the client starts a week's row on a device clock up to the daily's slack ahead of the
    // server's (weekly.weeklyClockOk), so that week's run counts from the slack before its Monday on. L2: a week's
    // run never ended before its Monday, minus the same slack (the network time may set a clock back during the run).
    // No bound after the week: a run resumed from its snapshot ends later and counts while last week's runs do.
    const slack = clockSlackMs();
    if (!isWeekKey(r.week)) return fail;
    if (r.week !== weekKeyOf(now) && r.week !== weekKeyOf(now - WEEK_MS) && r.week !== weekKeyOf(now + slack)) return fail;
    if (r.endedAt < dayIndex(r.week) * DAY_MS - slack) return fail;
    const plan = weekPlan(r.week);
    if (!plan || r.characterId !== plan.characterId || r.zoneIndex !== plan.zoneIndex || !sameIds(r.mutators, plan.mutators)) return fail;
    if (cmpVersion(r.version, plan.minVersion) < 0) return fail; // never 'version': this is the row's rule, not MIN_VERSION
    if (r.heat !== 0 || r.daily !== false || !absent(r.relic) || !absent(r.depth)) return fail;
    rules = buildWeekRules(plan.mutators);
    limits = limitsOf(WEEKLY_LIMITS, plan.mutators);
    if (!rules || !limits) return fail;
    boards = [WEEK_BOARD + r.week];
    daily = true; // the daily's envelope: heat 0, no shop
  } else if (r.mode === 'relic') {
    const fail = { ok: false, error: 'relic' };
    if (typeof r.relic !== 'string' || r.daily !== false || !absent(r.week) || !absent(r.mutators) || !absent(r.depth)) return fail;
    rules = buildRules(r.relic);
    limits = limitsOf(RELIC_LIMITS, [r.relic]);
    if (!rules || !limits) return fail;
    boards = ['alltime'];
    daily = false;
  } else {
    return { ok: false, error: 'path' };
  }
  return { ok: true, flags: flagsV2(r, now, v.score, rules, limits, daily), score: v.score, boards };
}

/** 2.2 C review L1/L2: the slack the client grants a device clock at the week's boundary (CONFIG.daily.clockSlackMs). */
function clockSlackMs() {
  const s = Number(isObj(CONFIG.daily) ? CONFIG.daily.clockSlackMs : NaN);
  return Number.isFinite(s) && s >= 0 ? s : 0;
}

/** checkRun's flags (the same checks, the same order) with a run's own schedule and limits. */
function flagsV2(r, now, score, rules, limits, daily) {
  const B = CONFIG.bosses || {};
  const zoneAt = zoneBossAt({ rules }) || B.zoneAt || 300;
  const miniFirst = rules.miniFirstAt > 0 ? rules.miniFirstAt : B.miniFirstAt || 120;
  const miniEvery = B.miniEvery || 120;
  let flags = 0;
  if (now > 0 && r.endedAt > now + DAY_MS) flags |= FLAG.CLOCK;
  if (r.kills > LIMITS.killsAt(r.time, r.heat) * limits.kills) flags |= FLAG.KILL_RATE;
  if (r.level > LIMITS.levelAt(r.time) * limits.level) flags |= FLAG.LEVEL_RATE;
  if (r.time > LIMITS.longRun) flags |= FLAG.LONG_RUN;
  const minisSpawned = r.time + 1 < miniFirst ? 0 : 1 + Math.floor((r.time + 1 - miniFirst) / miniEvery);
  if (r.miniBossKills > minisSpawned) flags |= FLAG.BOSS_TIME;
  if (r.bossKilled && r.time + 1 < zoneAt) flags |= FLAG.BOSS_TIME;
  if (r.extracted && !r.bossKilled && !portalOpenAt(r.time, rules.portalLife)) flags |= FLAG.EXTRACT_TIME;
  if (score > Math.floor(scoreLimit(r.time, r.heat, daily) * limits.score)) flags |= FLAG.SCORE_RATE;
  return flags;
}

// --- 2.2 A: the abyss (DER ABGRUND) ----------------------------------------------------------------
// An abyss run lasts up to about an hour (depth 25 ≈ 50 minutes) and kills far faster than any zone run (honest bots
// up to ≈ 1.930 kills a minute over ten minutes): checkRun's LIMITS, its 3.600-s bound and its points do not fit. Its
// own judge, fail closed: checkRun's format checks, the rules the abyss clock fixes (CONFIG.abyss.every / block –
// SERVER-COUPLED: after the first deploy of worker v2 only ever looser), then flags by its own lines.
// MEASURED (2.2 A1, group W, 09.12.2026) with honest bot runs (tools/balance/abyss.mjs through tests/ranking-bot.mjs;
// every second a run lived judged as a death and, with the golden portal open, as an exit): vex / nova / krait × the
// shop at max and at mid × 20 seeds, and 10 seeds a runner of the bot deciding every frame (the shop at max), in 2 seed
// families – 300 runs. Each line runs through its points above the honest maximum of every second / 0.8 and never
// falls; no honest second and none of the 836 run ends lies above 0.798 of it (the level after 1.090 s). The
// provisional lines (the emulation × 1.25–1.3) flagged honest runs: the level at 1.11 of its line after 155 s. The
// longest honest run took 3.658 s (longRun), the deepest reached depth 30 (depthFlag).
// MEASURED AGAIN for 2.3 (10.12.2026, the same tool and method, 300 runs with and without pacts; the worker judges
// abyss runs from ABYSS_MIN_VERSION on only, so no run of the old rules meets these lines): the abyss is far harder
// and its horde thicker from the first depth on (CONFIG.abyss.curve, loads, pacts) – the lines of 2.2 flagged an honest
// second (kills at 1.01 after 584 s). 278.177 seconds judged: none above 0.8 of the new lines. The longest honest run
// took 2.450 s, the deepest reached depth 20. longRun and depthFlag leave room for the game's own last goal, depth 25
// (the skin Tiefenrausch): a run that earns it is never flagged for its depth or its length – 26 (at least 4 beyond
// the deepest honest run) and an hour (at least 1.25 × the longest honest run; depth 26 takes 45 minutes on the clock
// and its five wardens' fights on top).
export const ABYSS_SCORE_DEPTH = 10000; // the value of one depth; the seconds fill the rest (≤ 9.999)
const ABYSS_ZONE = 3; // an abyss run plays at ION-STURM's values (game/world.js createWorld forces zoneIndex 3, heat 0)
const line = (points) => Object.freeze(points.map((p) => Object.freeze(p)));
export const ABYSS_LIMITS = Object.freeze({
  depthMax: 200, // deeper is impossible (depth 30 ≈ an hour of play): 'abyss'
  timeMax: 14400, // s (4 hours): 'abyss'
  slack: 2, // s: world.time against the abyss clock (rounding)
  // [s, value]: linear between the points, the last value beyond them (abyssLine)
  killsAt: line([[0, 400], [60, 400], [180, 1500], [420, 7900], [700, 18000], [1300, 41000], [1900, 65300], [2500, 89500], [3100, 113700], [3700, 137900], [4500, 170200], [7200, 279200]]),
  levelAt: line([[0, 14], [60, 21], [180, 46], [420, 72], [700, 92], [1300, 116], [1900, 145], [2500, 157], [3100, 170], [3700, 182], [4500, 199], [7200, 255]]),
  longRun: 3600, // s: longer is flagged (FLAG.LONG_RUN) – at least 1.25 × the longest honest run, and room for depth 25
  depthFlag: 26, // deeper is flagged (ABYSS_FLAG.DEPTH) – at least 4 depths beyond the deepest honest run, never before depth 25
});

/** The value of an ABYSS_LIMITS line at `t` s: linear between its points, its last value beyond them. */
export function abyssLine(points, t) {
  if (!Array.isArray(points) || !points.length) return 0;
  const x = Math.max(0, Number(t) || 0);
  for (let i = 1; i < points.length; i++) {
    const [t1, v1] = points[i];
    if (x <= t1) {
      const [t0, v0] = points[i - 1];
      return v0 + ((v1 - v0) * (x - t0)) / (t1 - t0);
    }
  }
  return points[points.length - 1][1];
}

/** 2.2 A: an abyss run's value on its board – depth × 10.000 + its whole seconds (at most 9.999); 0 without a depth. */
export function abyssScore(run) {
  const r = isObj(run) ? run : {};
  if (!Number.isInteger(r.depth) || r.depth < 1) return 0;
  const time = typeof r.time === 'number' && Number.isFinite(r.time) && r.time > 0 ? Math.floor(r.time) : 0;
  return r.depth * ABYSS_SCORE_DEPTH + Math.min(ABYSS_SCORE_DEPTH - 1, time);
}

/** 2.2 A: a value of the abyss board as { depth, time (s, ≤ 9.999) } – the rows 'Tiefe 14 · 31:20'; zeros for junk. */
export function abyssScoreParts(score) {
  if (!Number.isInteger(score) || score < 0) return { depth: 0, time: 0 };
  return { depth: Math.floor(score / ABYSS_SCORE_DEPTH), time: score % ABYSS_SCORE_DEPTH };
}

/**
 * 2.3 B (PLAN-2.3.md §8, decision 3; risk R10, checked 09.12.2026): the improved abyss replaces the old one on the same
 * board – an app before this version plays the old, easier abyss, so its abyss runs are refused with 'abyss'. Never
 * 'version': a 2.2 client drops any 422 silently and keeps posting its normal, daily and weekly runs, while 'version'
 * would force its update prompt for every run (only MIN_VERSION may answer it). Its other runs are judged as before.
 */
export const ABYSS_MIN_VERSION = '2.3.0';

/**
 * CONFIG.abyss.every / block / fast as the judge reads them – null when the config has no valid abyss clock (then every
 * run fails). 2.3 B: `fast` (optional) – from depth fast.from on a depth lasts fast.every s, never longer than `every`
 * (a shorter depth only loosens the rule: it never refuses an honest run of an older version).
 */
function abyssClock() {
  const A = isObj(CONFIG.abyss) ? CONFIG.abyss : null;
  if (!A || typeof A.every !== 'number' || !Number.isFinite(A.every) || A.every <= 0 || !Number.isInteger(A.block) || A.block < 1) return null;
  const F = A.fast;
  if (F === undefined || F === null) return { every: A.every, block: A.block, from: Infinity, fast: A.every };
  if (!isObj(F) || !Number.isInteger(F.from) || F.from < 2 || typeof F.every !== 'number' || !Number.isFinite(F.every) || F.every <= 0 || F.every > A.every) return null;
  return { every: A.every, block: A.block, from: F.from, fast: F.every };
}

/** s on clock `c` when depth `d` starts: `every` s for each depth before fast.from, fast.every s for each one from it on. */
function depthStart(c, d) {
  return c.every * (Math.min(d, c.from) - 1) + c.fast * Math.max(0, d - c.from);
}

/**
 * 2.3 B: s on the abyss clock when depth `d` (a whole number ≥ 1) starts – the soonest an honest run is there (the clock
 * stands while a depth boss lives, so never sooner). The judge's own copy of game/abyss.js's clock: a test compares them.
 * NaN for anything else or without a valid clock.
 */
export function abyssMinTime(d) {
  const c = abyssClock();
  return c && Number.isInteger(d) && d >= 1 ? depthStart(c, d) : NaN;
}

/**
 * 2.2 A: judges an abyss run (POST /v2/scores, mode 'abyss'; checkRunV2 hands it over before checkRun).
 *   format (checkRun's checks and errors): runId, version ('version': malformed, missing or below MIN_VERSION – never
 *     for anything of the mode), counts, the booleans, the runner, endedAt, stale
 *   'abyss' (the mode's fixed rules): mode 'abyss'; 2.3 B: a version from ABYSS_MIN_VERSION on (an older app plays the
 *     old abyss); depth a whole number 1..depthMax, time 1..timeMax s; ION-STURM's
 *     zone index, heat 0, no daily; week, mutators and relic exactly null (as toRunV2 sends them – the worker stores
 *     the relic as it comes, and a missing one would not bind); depth d reached no sooner than abyssMinTime(d) s (2.3 B:
 *     120 s a depth, 100 s from depth 11; the clock stands while a depth boss lives, so never later is no rule); bossKilled exactly when past the first block
 *     (d > block: the first depth boss fell); no more mini-bosses than had come (one at the start of every depth but
 *     the first of a block); extracted only in the first depth after a depth boss (its golden portal is the way out)
 *   'score': score ≠ abyssScore
 *   flags: CLOCK, KILL_RATE / LEVEL_RATE (ABYSS_LIMITS.killsAt / levelAt), LONG_RUN (longRun) of FLAG, and
 *     ABYSS_FLAG.DEPTH (depthFlag)
 * → { ok, error?, flags, score, boards: ['abyss'] }
 */
export function checkAbyssRun(run, opts) {
  const now = opts && typeof opts.now === 'number' ? opts.now : 0;
  const r = isObj(run) ? run : null;
  if (!r) return { ok: false, error: 'format' };
  if (typeof r.runId !== 'string' || !RUN_ID_RE.test(r.runId)) return { ok: false, error: 'runId' };
  if (typeof r.version !== 'string' || !VERSION_RE.test(r.version)) return { ok: false, error: 'version' };
  if (opts && typeof opts.minVersion === 'string' && cmpVersion(r.version, opts.minVersion) < 0) return { ok: false, error: 'version' };
  if (!isInt(r.kills, 0, 1e7) || !isInt(r.level, 1, 10000) || !isInt(r.miniBossKills, 0, 1000)) return { ok: false, error: 'counts' };
  if (typeof r.bossKilled !== 'boolean' || typeof r.extracted !== 'boolean' || typeof r.daily !== 'boolean') return { ok: false, error: 'format' };
  if (typeof r.characterId !== 'string' || !hasOwn(CONFIG.characters || {}, r.characterId)) return { ok: false, error: 'character' };
  if (!isNum(r.endedAt, 0, 8.64e15)) return { ok: false, error: 'endedAt' };
  if (now > 0 && r.endedAt < now - RUN_MAX_AGE_MS) return { ok: false, error: 'stale' };
  const fail = { ok: false, error: 'abyss' };
  const L = ABYSS_LIMITS;
  const clock = abyssClock();
  if (!clock || r.mode !== 'abyss') return fail;
  if (cmpVersion(r.version, ABYSS_MIN_VERSION) < 0) return fail; // 2.3 B: the old abyss – never 'version' (see above)
  if (!isInt(r.depth, 1, L.depthMax) || !isNum(r.time, 1, L.timeMax)) return fail;
  if (r.zoneIndex !== ABYSS_ZONE || r.heat !== 0 || r.daily !== false || r.week !== null || r.mutators !== null || r.relic !== null) return fail;
  const d = r.depth;
  const bosses = Math.floor((d - 1) / clock.block); // the depth bosses beaten on the way to depth d
  if (r.time < depthStart(clock, d) - L.slack) return fail;
  if (r.bossKilled !== (d > clock.block)) return fail;
  if (r.miniBossKills > d - 1 - bosses) return fail;
  if (r.extracted && !(d > clock.block && (d - 1) % clock.block === 0)) return fail;
  const score = abyssScore(r);
  if (!isInt(r.score, 0, 1e12) || r.score !== score) return { ok: false, error: 'score' };
  let flags = 0;
  if (now > 0 && r.endedAt > now + DAY_MS) flags |= FLAG.CLOCK;
  if (r.kills > abyssLine(L.killsAt, r.time)) flags |= FLAG.KILL_RATE;
  if (r.level > abyssLine(L.levelAt, r.time)) flags |= FLAG.LEVEL_RATE;
  if (r.time > L.longRun) flags |= FLAG.LONG_RUN;
  if (d > L.depthFlag) flags |= ABYSS_FLAG.DEPTH;
  return { ok: true, flags, score, boards: [ABYSS_BOARD] };
}
