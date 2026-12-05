// Daily seed challenge (ARCHITECTURE §14.1, §14.5): one run for every player on a UTC day – seed
// 'daily-YYYY-MM-DD', a lent runner and zone rotating by the UTC day index, heat 0, no shop bonuses
// (main.js: createWorld({ seed, daily: true, characterId, zoneIndex, heat: 0, meta: null })).
// daily.attempts runs a day (2.1.2, dailyTries); a local board per day (the daily.boardSize best own attempts) and a history of
// daily.historyDays days; the first finished daily run of a UTC day pays daily.reward credits +
// daily.passXp. Pure: mutates only the profile passed in, no DOM, no clock (`now` in ms).
//
//   dailyInfo(now) → { day, seed, characterId, zoneIndex, endsInMs, title }
//        day = UTC day key, title 'DAILY 03.11.'; the zone rotation moves one extra step after each
//        full runner cycle, so with 3 runners × 3 zones every pair comes round within 9 days
//   dailyScore(summary) → { score, parts: [{ key, label, value, points, valueText, pointsText }] }
//        score = kills × score.kill + whole seconds × score.second + level × score.level
//        + mini-bosses × score.miniBoss + (zone boss) score.boss + (extracted) score.extract;
//        parts: kills 'Gegner', time 'Überlebt' (valueText 'm:ss'), level 'Level', miniBoss
//        'Mini-Bosse', boss 'Zonen-Boss', extract 'Extraktion' – always all six, in this order
//   dailyDayOf(summary, now) → the UTC day a run belongs to: its seed's day ('daily-2026-11-03'),
//        else the UTC day of now (a run started before midnight UTC counts for the day it was seeded)
//   recordDaily(profile, summary, now) → { day, score, best, prevBest, isBest, rank, board, reward }
//        adds the attempt to that day's board (score ↓, earlier first; rank = 1-based place among the
//        day's kept attempts, may be boardSize + 1 when it did not make the board), best = the day's
//        best score after it, isBest = score > prevBest (prevBest 0 on the first attempt);
//        reward = { credits, passXp } (granted via rewards.grantReward) only for the first finished
//        daily of a UTC day after the last rewarded one (lastRewardDay) – a clock turned back never
//        pays a day twice; then daily.days + 1. board = copies of the day's entries.
//   dailyTries(profile, now) → { day, max, used, left, ahead } (2.1.2) – daily.attempts runs may START per UTC
//        day (max 0: unlimited, left = max). The profile keeps { day, n } of the latest day it played
//        (daily.tries); a clock behind that day (turned back, or a day played with the clock ahead) has no
//        attempt left until the day comes: ahead = true.
//   useDailyTry(profile, now) → boolean – counts one start; false (and nothing changes) when none is left
//   dailyClockOk(deviceMs, serverMs) → boolean – the device's UTC day is the server's, or the two clocks are
//        within daily.clockSlackMs (midnight); main.js asks the server before every daily start
//   dailyBoard(profile, day) → [entry] (copies, sorted) · dailyBest(profile, day) → score
//   dailyRewardDue(profile, day) → boolean
//   entry = { score, time, kills, level, extracted, characterId, zoneIndex, at, name }
import { CONFIG } from '../config.js';
import { t } from '../core/i18n.js';
import { dayIndex, dayKey, isDayKey, msUntilNextDay } from '../core/time.js';
import { compareEntries, defaultCharacterId, normalizeName } from './profile.js';
import { grantReward } from './rewards.js';
import { zoneReward } from './shop.js';
import { fmtInt, fmtTime } from './views.js';

const MAX_COUNT = Number.MAX_SAFE_INTEGER;
const MAX_TIME_MS = 8.64e15;
const MAX_RUN_TIME = 1e7; // s
const SEED_RE = /^daily-(\d{4}-\d{2}-\d{2})$/;
const PART_LABELS = [
  ['kills', t('Gegner'), 'kill'],
  ['time', t('Überlebt'), 'second'],
  ['level', t('Level'), 'level'],
  ['miniBoss', t('Mini-Bosse'), 'miniBoss'],
  ['boss', t('Zonen-Boss'), 'boss'],
  ['extract', t('Extraktion'), 'extract'],
];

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

function mod(a, n) {
  return ((a % n) + n) % n;
}

function cfgInt(v, fallback, max) {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) && n > 0 ? Math.min(max, n) : fallback;
}

function D() {
  return isObj(CONFIG.daily) ? CONFIG.daily : {};
}

function boardSize() {
  return cfgInt(D().boardSize, 10, 100);
}

function historyDays() {
  return cfgInt(D().historyDays, 14, 400);
}

function dailyCharacters() {
  const list = Array.isArray(D().characters) ? D().characters.filter((id) => typeof id === 'string' && hasOwn(CONFIG.characters, id)) : [];
  return list.length ? list : [defaultCharacterId()];
}

/**
 * The zone rotation of UTC day `day`: daily.zones, or (2.0) the newest daily.zoneRotations entry whose
 * `from` day has begun – a new zone joins the daily on a fixed day, never in the middle of one.
 */
function dailyZones(day) {
  const n = CONFIG.zones.length;
  let src = D().zones;
  const rot = Array.isArray(D().zoneRotations) ? D().zoneRotations : [];
  let from = -Infinity;
  for (const r of rot) {
    if (!isObj(r) || !isDayKey(r.from) || !Array.isArray(r.zones)) continue;
    const at = dayIndex(r.from);
    if (at <= dayIndex(day) && at > from) {
      from = at;
      src = r.zones;
    }
  }
  const list = Array.isArray(src) ? src.filter((z) => Number.isInteger(z) && z >= 0 && z < n) : [];
  return list.length ? list : [0];
}

function gcd(a, b) {
  return b === 0 ? a : gcd(b, a % b);
}

export function dailyInfo(now) {
  const day = dayKey(now, { utc: true });
  const idx = dayIndex(day);
  const chars = dailyCharacters();
  const zones = dailyZones(day);
  // Equal counts (3 runners, 3 zones) would pair the same runner with the same zone forever: the
  // zone index then skips one every runner cycle. Coprime counts (2.0: 3 runners, 4 zones) already
  // walk through every pair (12 days) – the skip would hide a zone for good.
  const zk = gcd(chars.length, zones.length) === 1 ? idx : idx + Math.floor(idx / chars.length);
  return {
    day,
    seed: 'daily-' + day,
    characterId: chars[mod(idx, chars.length)],
    zoneIndex: zones[mod(zk, zones.length)],
    endsInMs: msUntilNextDay(now, { utc: true }),
    title: t('DAILY {0}.{1}.', day.slice(8, 10), day.slice(5, 7)), // {0} day, {1} month
  };
}

function scoreRate(key) {
  const s = isObj(D().score) ? D().score : {};
  const v = s[key];
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0;
}

export function dailyScore(summary) {
  const s = isObj(summary) ? summary : {};
  const bossKilled = s.bossKilled === true || s.zoneCleared === true;
  const values = {
    kills: count(s.kills),
    time: Math.floor(seconds(s.time)),
    level: count(s.level),
    miniBoss: count(s.miniBossKills),
    boss: bossKilled ? 1 : 0,
    extract: s.outcome === 'extracted' ? 1 : 0,
  };
  let score = 0;
  const parts = PART_LABELS.map(([key, label, rate]) => {
    const value = values[key];
    const points = Math.min(MAX_COUNT, Math.floor(value * scoreRate(rate)));
    score = Math.min(MAX_COUNT, score + points);
    let valueText;
    if (key === 'time') valueText = fmtTime(value);
    else if (key === 'boss') valueText = value ? t('besiegt') : '–';
    else if (key === 'extract') valueText = value ? t('geschafft') : '–';
    else valueText = fmtInt(value);
    return { key, label, value, points, valueText, pointsText: fmtInt(points) };
  });
  return { score, parts };
}

export function dailyDayOf(summary, now) {
  const m = isObj(summary) && typeof summary.seed === 'string' ? SEED_RE.exec(summary.seed) : null;
  return m && isDayKey(m[1]) ? m[1] : dayKey(now, { utc: true });
}

function dailyOf(profile) {
  if (!isObj(profile.daily)) profile.daily = { lastRewardDay: null, days: 0, boards: {}, best: {} };
  const d = profile.daily;
  if (!isObj(d.boards)) d.boards = {};
  if (!isObj(d.best)) d.best = {};
  return d;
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

export function dailyBoard(profile, day) {
  const d = isObj(profile) && isObj(profile.daily) && isObj(profile.daily.boards) ? profile.daily.boards : null;
  const raw = d && isDayKey(day) && hasOwn(d, day) && Array.isArray(d[day]) ? d[day] : [];
  const out = [];
  for (let i = 0; i < raw.length && i < 256; i++) if (isObj(raw[i])) out.push(copyEntry(raw[i]));
  return out.sort(compareEntries);
}

export function dailyBest(profile, day) {
  const d = isObj(profile) && isObj(profile.daily) ? profile.daily : null;
  const stored = d && isObj(d.best) && isDayKey(day) && hasOwn(d.best, day) ? count(d.best[day]) : 0;
  const board = dailyBoard(profile, day);
  return Math.max(stored, board.length ? board[0].score : 0);
}

function maxTries() {
  return cfgInt(D().attempts, 0, 99);
}

export function dailyTries(profile, now) {
  const day = dayKey(now, { utc: true });
  const max = maxTries();
  if (max <= 0) return { day, max: 0, used: 0, left: 0, ahead: false };
  const tr = isObj(profile) && isObj(profile.daily) && isObj(profile.daily.tries) ? profile.daily.tries : null;
  const last = tr && isDayKey(tr.day) ? tr.day : null;
  const ahead = last !== null && dayIndex(last) > dayIndex(day);
  const used = ahead ? max : last === day ? Math.min(max, count(tr.n, 99)) : 0;
  return { day, max, used, left: max - used, ahead };
}

export function useDailyTry(profile, now) {
  if (!isObj(profile)) return false;
  const s = dailyTries(profile, now);
  if (s.max <= 0) return true;
  if (s.left <= 0) return false;
  dailyOf(profile).tries = { day: s.day, n: s.used + 1 };
  return true;
}

export function dailyClockOk(deviceMs, serverMs) {
  const a = Number(deviceMs);
  const b = Number(serverMs);
  if (!Number.isFinite(a) || !Number.isFinite(b) || a <= 0 || b <= 0) return false;
  if (dayKey(a, { utc: true }) === dayKey(b, { utc: true })) return true;
  const slack = Number(D().clockSlackMs);
  return Math.abs(a - b) <= (Number.isFinite(slack) && slack >= 0 ? slack : 0);
}

export function dailyRewardDue(profile, day) {
  if (!isDayKey(day)) return false;
  const last = isObj(profile) && isObj(profile.daily) ? profile.daily.lastRewardDay : null;
  return !isDayKey(last) || dayIndex(day) > dayIndex(last);
}

/** Keeps the historyDays most recent days in boards and best. */
function pruneHistory(d) {
  const days = [];
  for (const k in d.boards) if (days.indexOf(k) < 0) days.push(k);
  for (const k in d.best) if (days.indexOf(k) < 0) days.push(k);
  const keep = days.filter(isDayKey).sort((a, b) => dayIndex(b) - dayIndex(a)).slice(0, historyDays());
  for (const k of days) {
    if (keep.indexOf(k) >= 0) continue;
    delete d.boards[k];
    delete d.best[k];
  }
}

export function recordDaily(profile, summary, now) {
  const day = dailyDayOf(summary, now);
  const { score } = dailyScore(summary);
  const out = { day, score, best: score, prevBest: 0, isBest: false, rank: 1, board: [], reward: null };
  if (!isObj(profile) || !isObj(summary)) return out;
  const d = dailyOf(profile);
  const s = summary;
  const t = Number(now);
  const entry = {
    score,
    time: seconds(s.time),
    kills: count(s.kills),
    level: count(s.level),
    extracted: s.outcome === 'extracted',
    characterId: typeof s.characterId === 'string' && hasOwn(CONFIG.characters, s.characterId) ? s.characterId : defaultCharacterId(),
    zoneIndex: Number.isInteger(s.zoneIndex) && s.zoneIndex >= 0 && s.zoneIndex < CONFIG.zones.length ? s.zoneIndex : 0,
    at: Number.isFinite(t) && t > 0 ? Math.min(MAX_TIME_MS, Math.floor(t)) : 0,
    name: normalizeName(profile.name),
  };
  const board = dailyBoard(profile, day);
  out.prevBest = dailyBest(profile, day);
  board.push(entry);
  board.sort(compareEntries);
  out.rank = board.indexOf(entry) + 1;
  if (board.length > boardSize()) board.length = boardSize();
  d.boards[day] = board;
  out.best = Math.max(out.prevBest, score);
  d.best[day] = out.best;
  out.isBest = score > out.prevBest;
  pruneHistory(d);
  out.board = dailyBoard(profile, day);

  if (dailyRewardDue(profile, day)) {
    // 2.1: the credits × the factor of the highest zone the profile has opened (shop.zoneReward). Only what this
    // device pays itself – score, seed and board stay the 2.0.4 daily (older versions post to the same boards).
    const g = grantReward(profile, { credits: zoneReward(profile, count(D().reward)), passXp: count(D().passXp) }, now);
    d.lastRewardDay = day;
    d.days = Math.min(MAX_COUNT, count(d.days) + 1);
    out.reward = { credits: g.credits, passXp: g.passXp };
  }
  return out;
}
