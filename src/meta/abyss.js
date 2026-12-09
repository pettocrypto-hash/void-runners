// 2.2 A: DER ABGRUND, the meta side (PLAN-2.2.md §1, ARCHITECTURE.md §39) – the endless mode for every player who beat
// TEMPEST. A run goes down a depth every CONFIG.abyss.every s, a depth boss closes every block of depths, and its golden
// portal is the only way out (game/abyss.js). Here: when the mode is open, what a run books in the profile, and what a
// depth earns – titles and frames, at depth 25 a skin (the achievements on stat 'abyssDepth'), never credits.
// Pure: mutates only the profile passed in, no DOM, no clock.
//
//   abyssUnlocked(profile) → boolean   TEMPEST (zone 4's boss) beaten once: profile.zoneBest[3].cleared – the value of
//        the achievement „Sturmbrecher“. Nothing new is stored: a save that beat it has the abyss at once
//   normAbyssBlock(src) → { best, time, runs, exits }   profile.abyss made safe (profile.normalizeProfile): whole
//        numbers ≥ 0; best ≤ ABYSS_BEST_MAX (the deepest depth reached), time ≤ ABYSS_TIME_MAX (s: the longest time on
//        that depth – the board's tie-break), runs / exits ≤ MAX_COUNT (abyss runs booked, of them exits through a
//        golden portal); runs never below exits (raised, like stats.runs – no exit is lost), time 0 without a depth
//   ABYSS_MARKERS = ['abyss', 'abyssBosses', 'abyssCap', 'abyssDev', 'depth']   the fields that mark an abyss run: the
//        four of game/world.js getRunSummary and the depth of a submitted run (ranking.toRunV2)
//   hasAbyssMarker(summary) → boolean   any marker present with a value other than undefined or null – THE one test of
//        „this is an abyss run“, valid or not (review L-A1): progression.applyRunResult books every marked summary as an
//        abyss run (credit cap, heat stays, no zone record or unlock, no relic) and missions never count it as a zone
//        extraction, so a summary with a broken depth fails closed instead of passing as a zone-4 run; main.js
//        onlinePath (A2) uses the same test. null is no marker: a normal summary that writes abyss: null stays normal.
//        The daily and weekly flags are not looked at here (applyRunResult lets them win, as before)
//   isAbyssSummary(summary) → boolean   a RunSummary of an abyss run with a valid depth: summary.abyss a whole depth ≥ 1
//        and neither a daily nor a weekly run (summary.daily, a week key in summary.weekly – as applyRunResult reads
//        them: those flags win, a run is one of them; game/world.js never writes both). Only such a run is recorded
//        (recordAbyss, reward.abyss); a marked summary without a valid depth is capped but books no depth
//   recordAbyss(profile, summary) → null | { depth, time, best, prevBest, isBest, exited }   books an abyss run in
//        profile.abyss (progression.applyRunResult, once per run id, before the achievements): runs + 1, exits + 1
//        when it exited; best / time follow the board's order (the deeper depth, on the same depth the longer time).
//        isBest = a new deepest depth (a longer time on the same depth keeps it false: „Neue beste Tiefe!“)
//   selectAbyss(profile, on) → boolean   the menu's choice (profile.selected.abyss; selected.zone stays as it is) –
//        true only while abyssUnlocked
//   abyssFrame(depth) → '' | 'bronze' | 'silver' | 'gold' | 'master'   the frame of the deepest step of
//        CONFIG.abyss.frames reached ('' below the first) – derived from the best depth wherever it is shown, never stored
//   abyssFrameAt(depth) → ''| frame   the frame exactly this depth earns (the achievements' reward text)
//   abyssFrameText(frame) → 'Kartenrahmen Bronze' …   the mastery ladder's wording for the same frame ('' for none)
//   abyssTitle(depth) → '' | title   the title of the deepest abyssDepth achievement reached (CONFIG.achievements,
//        reward.title)
//   abyssNext(depth) → null | n   the next depth above `depth` whose achievement brings a title; null past the last
//   abyssCreditCap() → n   CONFIG.abyss.creditCap as a whole number ≥ 0 (0 when broken: never more, fail closed)
import { CONFIG } from '../config.js';
import { FRAME_TEXT } from './frames.js'; // the wording of the mastery ladder: one frame reads the same everywhere
import { isWeekKey } from './weekplan.js';

export const ABYSS_UNLOCK_ZONE = 3; // ION-STURM: its boss TEMPEST opens the abyss (and its values are the abyss's base)
export const ABYSS_BEST_MAX = 999; // depths
export const ABYSS_TIME_MAX = 86400; // s
const MAX_COUNT = Number.MAX_SAFE_INTEGER;

const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

function isObj(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

/** Whole number in lo..hi from a finite number or a numeric string, like profile.js reads a save (anything else → lo). */
function whole(v, lo, hi) {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  return Number.isFinite(n) ? Math.max(lo, Math.min(hi, Math.floor(n))) : lo;
}

export function abyssUnlocked(profile) {
  const zb = isObj(profile) && Array.isArray(profile.zoneBest) ? profile.zoneBest[ABYSS_UNLOCK_ZONE] : null;
  return isObj(zb) && zb.cleared === true;
}

export function normAbyssBlock(src) {
  const a = isObj(src) ? src : {};
  const best = whole(a.best, 0, ABYSS_BEST_MAX);
  const exits = whole(a.exits, 0, MAX_COUNT);
  return {
    best,
    time: best > 0 ? whole(a.time, 0, ABYSS_TIME_MAX) : 0,
    runs: Math.max(exits, whole(a.runs, 0, MAX_COUNT)),
    exits,
  };
}

export const ABYSS_MARKERS = Object.freeze(['abyss', 'abyssBosses', 'abyssCap', 'abyssDev', 'depth']);

export function hasAbyssMarker(s) {
  if (!isObj(s)) return false;
  for (const k of ABYSS_MARKERS) if (s[k] !== undefined && s[k] !== null) return true;
  return false;
}

export function isAbyssSummary(s) {
  return isObj(s) && s.daily !== true && !isWeekKey(s.weekly) && Number.isInteger(s.abyss) && s.abyss >= 1;
}

export function recordAbyss(profile, summary) {
  if (!isObj(profile) || !isAbyssSummary(summary)) return null;
  // the block as normalizeProfile keeps it – and unknown fields of a newer build's block stay
  const a = Object.assign(isObj(profile.abyss) ? profile.abyss : {}, normAbyssBlock(profile.abyss));
  const depth = Math.min(ABYSS_BEST_MAX, summary.abyss);
  const time = whole(summary.time, 0, ABYSS_TIME_MAX);
  const exited = summary.outcome === 'extracted';
  const prevBest = a.best;
  a.runs = Math.min(MAX_COUNT, a.runs + 1);
  if (exited) a.exits = Math.min(MAX_COUNT, a.exits + 1);
  if (depth > a.best || (depth === a.best && time > a.time)) {
    a.best = depth;
    a.time = time;
  }
  profile.abyss = a;
  return { depth, time, best: a.best, prevBest, isBest: depth > prevBest, exited };
}

export function selectAbyss(profile, on) {
  if (!isObj(profile)) return false;
  if (!isObj(profile.selected)) profile.selected = {};
  profile.selected.abyss = on === true && abyssUnlocked(profile);
  return profile.selected.abyss;
}

const FRAME_IDS = new Set(['bronze', 'silver', 'gold', 'master']); // the mastery frames (CONFIG.mastery.frames)

/** CONFIG.abyss.frames as [[depth, frame]], ascending; only whole depths ≥ 1 and known frames. */
function frameSteps() {
  const f = isObj(CONFIG.abyss) && isObj(CONFIG.abyss.frames) ? CONFIG.abyss.frames : {};
  const out = [];
  for (const k in f) {
    const n = Number(k);
    if (Number.isInteger(n) && n >= 1 && FRAME_IDS.has(f[k])) out.push([n, f[k]]);
  }
  return out.sort((a, b) => a[0] - b[0]);
}

const depthOf = (v) => (typeof v === 'number' && Number.isFinite(v) ? Math.floor(v) : 0);

export function abyssFrame(depth) {
  const d = depthOf(depth);
  let out = '';
  for (const [n, frame] of frameSteps()) if (n <= d) out = frame;
  return out;
}

export function abyssFrameAt(depth) {
  const d = depthOf(depth);
  const step = frameSteps().find(([n]) => n === d);
  return step ? step[1] : '';
}

export function abyssFrameText(frame) {
  return typeof frame === 'string' && hasOwn(FRAME_TEXT, frame) ? FRAME_TEXT[frame]() : '';
}

/** The abyssDepth achievements as [[depth, reward]], ascending (CONFIG.achievements). */
function depthSteps() {
  const list = Array.isArray(CONFIG.achievements) ? CONFIG.achievements : [];
  return list
    .filter((a) => isObj(a) && a.stat === 'abyssDepth' && Number.isInteger(a.n) && a.n >= 1)
    .map((a) => [a.n, isObj(a.reward) ? a.reward : {}])
    .sort((a, b) => a[0] - b[0]);
}

const titleOf = (reward) => (typeof reward.title === 'string' && reward.title ? reward.title : '');

export function abyssTitle(depth) {
  const d = depthOf(depth);
  let out = '';
  for (const [n, reward] of depthSteps()) if (n <= d && titleOf(reward)) out = titleOf(reward);
  return out;
}

export function abyssNext(depth) {
  const d = depthOf(depth);
  const step = depthSteps().find(([n, reward]) => n > d && titleOf(reward));
  return step ? step[0] : null;
}

export function abyssCreditCap() {
  const cap = isObj(CONFIG.abyss) ? CONFIG.abyss.creditCap : 0;
  return typeof cap === 'number' && Number.isFinite(cap) && cap > 0 ? Math.floor(cap) : 0;
}
