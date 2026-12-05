// Mastery (2.1, PLAN-2.1.md §3, ARCHITECTURE §31): levels for every runner and every weapon, from the raw XP
// in profile.mastery. Cosmetic only – nothing here is read by the simulation, the shop or Kernboost (a level
// system of its own, ARCHITECTURE §29 C). Pure: mutates only the profile passed in, no DOM, no clock.
//
//   masteryLevels() → [xp]              total XP for level 1, 2, … (CONFIG.mastery.levels; whole and rising)
//   masteryLevel(xp) → 0..levels        the highest level whose XP is reached (0 = none yet)
//   masteryInfo(xp) → { xp, level, maxLevel, max, floor, next, pct }
//        floor = XP of the level held (0 below level 1), next = XP of the next level (null at the last one),
//        pct = the way from floor to next, 0..1 (1 at the last level)
//   masteryXp(profile, kind, id) → XP of a runner (kind 'runners') or weapon (kind 'weapons'), 0 when unknown
//   runMasteryXp(summary) → whole XP of one run: the pass formula (pass.runXp – time, kills, extraction,
//        mini-bosses, zone boss). Daily and weekly runs count like any other; ads, the credit booster and
//        purchases add nothing, because they are not part of the summary.
//   weaponMasteryXp(runXp, weapon) → runXp × (the weapon's level in the run, + 1 when evolved) ÷
//        mastery.weaponShare: an evolved weapon at level 5 gets all of it
//   applyRunToMastery(profile, summary) → { xp, runner, weapons, levelUps }   (progression.applyRunResult, once per run)
//        xp = the run's XP; runner = { id, gain, xp, level, levelBefore } | null (an unknown runner gets nothing);
//        weapons = [{ id, gain, xp, level, levelBefore }] for every weapon held at the end that gained XP;
//        levelUps = [{ kind: 'runner' | 'weapon', id, level }], one entry per level reached, in that order
//
// Display helpers (2.1 M1, the mastery window, the runner card and the results row). Every reward is derived
// from the level each time it is shown – nothing is stored, so a table that grows needs no profile step. A
// level is any number; junk (NaN, a string, below 0) counts as level 0.
//   romanNumeral(n) → 'I' … 'X' (any whole 1..3999; '' for 0 and junk)
//   runnerRank(level) → the highest CONFIG.mastery.ranks name whose level is reached ('' below the first)
//   weaponRank(level) → the same from CONFIG.mastery.weaponRanks ('Profi', 'Meister'; '' below 5)
//   masteryFrame(level) → '' | 'bronze' | 'silver' | 'gold' | 'master' (CONFIG.mastery.frames, the runner card)
//   masteryLevelLabel(level) → 'MEISTER IV' ('' at level 0)
//   masteryTitle(name, rank) → 'VEX-Pilot' / 'Plasma-Bolzen-Profi' ('' without a name or a rank)
//   masteryLadder(kind, name) → [{ level, xp, rewards: [{ kind: 'badge' | 'title' | 'frame', id, text }] }]
//        kind 'runners' | 'weapons'; one step per level of the table, rewards [] where a level brings none.
//        Only what this build gives: the badge (runner level 1), the titles, the card frames – nothing else
//   weaponMasteryMark(profile, id) → null | { level, mark: 'IV', max, title }   (part 2, ARCHITECTURE §35)
//        the small mark at a weapon's symbol outside the window: null below level 1, for an unknown weapon and
//        for a broken profile; max = the last level (the golden mark); title = 'Plasma-Bolzen-Meister' | ''
//   masteryGoals(profile) → [{ id, kind, level, title, have, total, done, pct, text, desc }]
//        CONFIG.mastery.overall with progress: have = runners / weapons (kind 'all': both) at `level` or above
import { CONFIG } from '../config.js';
import { t } from '../core/i18n.js';
import { runPassXp } from './battlepass.js';
import { MAX_MASTERY_XP } from './profile.js';

const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

function isObj(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

/** Whole XP 0..MAX_MASTERY_XP from anything a save or a summary may hold. */
function xpOf(v) {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.min(MAX_MASTERY_XP, Math.floor(v)) : 0;
}

function M() {
  return isObj(CONFIG.mastery) ? CONFIG.mastery : {};
}

export function masteryLevels() {
  const src = Array.isArray(M().levels) ? M().levels : [];
  const out = [];
  for (const v of src) {
    const xp = xpOf(v);
    // a threshold that does not rise would be a level nobody can tell from the one before: the table ends there
    if (xp <= (out.length ? out[out.length - 1] : 0)) break;
    out.push(xp);
  }
  return out;
}

export function masteryLevel(xp) {
  const have = xpOf(xp);
  const levels = masteryLevels();
  let level = 0;
  while (level < levels.length && have >= levels[level]) level++;
  return level;
}

export function masteryInfo(xp) {
  const have = xpOf(xp);
  const levels = masteryLevels();
  const level = masteryLevel(have);
  const max = level >= levels.length;
  const floor = level > 0 ? levels[level - 1] : 0;
  const next = max ? null : levels[level];
  return { xp: have, level, maxLevel: levels.length, max, floor, next, pct: max ? 1 : Math.max(0, Math.min(1, (have - floor) / (next - floor))) };
}

function isKnown(kind, id) {
  if (typeof id !== 'string') return false;
  if (kind === 'runners') return hasOwn(CONFIG.characters, id);
  return kind === 'weapons' && hasOwn(CONFIG.weapons, id) && isObj(CONFIG.weapons[id]);
}

export function masteryXp(profile, kind, id) {
  const m = isObj(profile) && isObj(profile.mastery) ? profile.mastery[kind] : null;
  return isObj(m) && isKnown(kind, id) && hasOwn(m, id) ? xpOf(m[id]) : 0;
}

export function runMasteryXp(summary) {
  return xpOf(runPassXp(summary));
}

function weaponShare() {
  const n = Math.floor(Number(M().weaponShare));
  return Number.isFinite(n) && n > 0 ? n : 6;
}

export function weaponMasteryXp(runXp, weapon) {
  if (!isObj(weapon)) return 0;
  const share = weaponShare();
  const level = typeof weapon.level === 'number' && Number.isFinite(weapon.level) && weapon.level > 0 ? Math.floor(weapon.level) : 0;
  const parts = Math.min(share, level + (level > 0 && weapon.evolved === true ? 1 : 0));
  return Math.floor((xpOf(runXp) * parts) / share);
}

function part(profile, kind) {
  if (!isObj(profile.mastery)) profile.mastery = { runners: {}, weapons: {} };
  if (!isObj(profile.mastery[kind])) profile.mastery[kind] = {};
  return profile.mastery[kind];
}

/** Adds `gain` XP to one runner or weapon; null when the id is unknown or nothing is gained. */
function grant(profile, kind, id, gain, levelUps) {
  if (!isKnown(kind, id) || gain <= 0) return null;
  const map = part(profile, kind);
  const before = hasOwn(map, id) ? xpOf(map[id]) : 0;
  const after = Math.min(MAX_MASTERY_XP, before + gain);
  map[id] = after;
  const levelBefore = masteryLevel(before);
  const level = masteryLevel(after);
  for (let l = levelBefore + 1; l <= level; l++) levelUps.push({ kind: kind === 'runners' ? 'runner' : 'weapon', id, level: l });
  return { id, gain: after - before, xp: after, level, levelBefore };
}

export function applyRunToMastery(profile, summary) {
  const out = { xp: 0, runner: null, weapons: [], levelUps: [] };
  if (!isObj(profile) || !isObj(summary)) return out;
  out.xp = runMasteryXp(summary);
  if (out.xp <= 0) return out;
  out.runner = grant(profile, 'runners', summary.characterId, out.xp, out.levelUps);
  const held = Array.isArray(summary.weapons) ? summary.weapons : [];
  const seen = new Set();
  for (let i = 0; i < held.length && i < 32; i++) {
    const w = held[i];
    if (!isObj(w) || seen.has(w.id)) continue; // a weapon counts once, however a summary lists it
    seen.add(w.id);
    const g = grant(profile, 'weapons', w.id, weaponMasteryXp(out.xp, w), out.levelUps);
    if (g) out.weapons.push(g);
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// display helpers (2.1 M1)

const FRAMES = new Set(['bronze', 'silver', 'gold', 'master']);
const ROMAN = [
  [1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'],
  [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I'],
];

/** Whole level ≥ 0 from anything (junk → 0). */
function levelOf(v) {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0;
}

/**
 * The entries of a { level: value } table that a display can use, by rising level: whole keys ≥ 1 and
 * values that pass `ok` – a broken table shows less, never something wrong.
 */
function steps(table, ok) {
  if (!isObj(table)) return [];
  const out = [];
  for (const k of Object.keys(table)) {
    const level = Number(k);
    if (!Number.isInteger(level) || level < 1 || !ok(table[k])) continue;
    out.push([level, table[k]]);
  }
  return out.sort((a, b) => a[0] - b[0]);
}

const isName = (v) => typeof v === 'string' && v.trim() !== '';
const isFrame = (v) => typeof v === 'string' && FRAMES.has(v);

/** The value of the highest step reached at `level`, else ''. */
function reached(table, ok, level) {
  const l = levelOf(level);
  let out = '';
  for (const [at, v] of steps(table, ok)) if (at <= l) out = v;
  return out;
}

export function weaponMasteryMark(profile, id) {
  const level = masteryLevel(masteryXp(profile, 'weapons', id));
  if (level <= 0) return null;
  const def = CONFIG.weapons[id];
  return {
    level,
    mark: romanNumeral(level),
    max: level >= masteryLevels().length,
    title: masteryTitle(isObj(def) ? def.name : '', weaponRank(level)),
  };
}

export function romanNumeral(n) {
  let v = typeof n === 'number' && Number.isInteger(n) && n > 0 && n < 4000 ? n : 0;
  let out = '';
  for (const [k, s] of ROMAN) {
    while (v >= k) {
      out += s;
      v -= k;
    }
  }
  return out;
}

export function runnerRank(level) {
  return reached(M().ranks, isName, level);
}

export function weaponRank(level) {
  return reached(M().weaponRanks, isName, level);
}

export function masteryFrame(level) {
  return reached(M().frames, isFrame, level);
}

export function masteryLevelLabel(level) {
  const r = romanNumeral(levelOf(level));
  return r ? t('MEISTER {0}', r) : '';
}

export function masteryTitle(name, rank) {
  return isName(name) && isName(rank) ? t('{0}-{1}', name.trim(), rank.trim()) : '';
}

// what each frame is called on the ladder; 'master' is the animated one (menu only, it rests in battery idle)
const FRAME_TEXT = {
  bronze: () => t('Kartenrahmen Bronze'),
  silver: () => t('Kartenrahmen Silber'),
  gold: () => t('Kartenrahmen Gold'),
  master: () => t('Animierter Meister-Rahmen'),
};

// --- part 2: trail styles ------------------------------------------------------------------------
// A runner unlocks trail styles with its level (CONFIG.mastery.trails[id] = { level: style }). The player picks
// one in the mastery window; it is worn over the trail of the skin (main.js skinNow). A look only.
export const TRAIL_STYLES = Object.freeze(['pulse', 'flame', 'glitch', 'bolt', 'prism']);
const isStyle = (v) => typeof v === 'string' && TRAIL_STYLES.indexOf(v) >= 0;
const TRAIL_NAME = {
  pulse: () => t('Puls'),
  flame: () => t('Flamme'),
  glitch: () => t('Glitch'),
  bolt: () => t('Blitz'),
  prism: () => t('Prisma'),
};

export function trailName(style) {
  return isStyle(style) ? TRAIL_NAME[style]() : '';
}

/** The styles of runner `id` in the order of their levels: [{ level, style }]. */
export function runnerTrails(id) {
  const all = M().trails;
  const table = isObj(all) && typeof id === 'string' && Object.prototype.hasOwnProperty.call(all, id) ? all[id] : null;
  return steps(table, isStyle).map(([level, style]) => ({ level, style }));
}

/** The styles runner `id` has reached with its level. */
export function unlockedTrails(profile, id) {
  const level = masteryLevel(masteryXp(profile, 'runners', id));
  return runnerTrails(id)
    .filter((s) => s.level <= level)
    .map((s) => s.style);
}

/** The style runner `id` wears: the chosen one while its level is reached, else ''. */
export function selectedTrail(profile, id) {
  const m = isObj(profile) && isObj(profile.mastery) && isObj(profile.mastery.trails) ? profile.mastery.trails : null;
  const style = m && typeof id === 'string' && Object.prototype.hasOwnProperty.call(m, id) ? m[id] : '';
  return isStyle(style) && unlockedTrails(profile, id).indexOf(style) >= 0 ? style : '';
}

/** Picks `style` for runner `id` ('' = none again). False when the style is not unlocked – nothing changes then. */
export function selectTrail(profile, id, style) {
  if (!isObj(profile) || !isObj(profile.mastery) || typeof id !== 'string') return false;
  if (style !== '' && unlockedTrails(profile, id).indexOf(style) < 0) return false;
  if (!isObj(profile.mastery.trails)) profile.mastery.trails = {};
  if (style === '') delete profile.mastery.trails[id];
  else profile.mastery.trails[id] = style;
  return true;
}

/** Mastery part 2: the master skin a runner earns – { id, name, level } | null (CONFIG.cosmetics.skins[…].mastery). */
export function runnerMasterSkin(runnerId) {
  const skins = isObj(CONFIG.cosmetics) && isObj(CONFIG.cosmetics.skins) ? CONFIG.cosmetics.skins : {};
  for (const id of Object.keys(skins)) {
    const d = skins[id];
    const m = isObj(d) && d.source === 'mastery' && isObj(d.mastery) ? d.mastery : null;
    if (m && typeof runnerId === 'string' && m.runner === runnerId && levelOf(m.level) >= 1 && isName(d.name)) return { id, name: d.name, level: levelOf(m.level) };
  }
  return null;
}

/** The master skin of an overall goal – { id, name } | null. */
function goalMasterSkin(goalId) {
  const skins = isObj(CONFIG.cosmetics) && isObj(CONFIG.cosmetics.skins) ? CONFIG.cosmetics.skins : {};
  for (const id of Object.keys(skins)) {
    const d = skins[id];
    if (isObj(d) && d.source === 'mastery' && isObj(d.mastery) && d.mastery.goal === goalId && isName(d.name)) return { id, name: d.name };
  }
  return null;
}

export function masteryLadder(kind, name, id) {
  const levels = masteryLevels();
  const runner = kind === 'runners';
  if (!runner && kind !== 'weapons') return [];
  const at = (table, ok) => new Map(steps(table, ok));
  const ranks = at(runner ? M().ranks : M().weaponRanks, isName);
  const frames = runner ? at(M().frames, isFrame) : new Map();
  return levels.map((xp, i) => {
    const level = i + 1;
    const rewards = [];
    // the badge on the runner card arrives with the first level (menu: owned runners from level 1 on)
    if (runner && level === 1) rewards.push({ kind: 'badge', id: 'badge', text: t('Abzeichen {0}', masteryLevelLabel(1)) });
    if (ranks.has(level)) {
      const title = masteryTitle(name, ranks.get(level));
      if (title) rewards.push({ kind: 'title', id: 'title', text: t('Titel „{0}“', title) });
    }
    if (frames.has(level)) rewards.push({ kind: 'frame', id: frames.get(level), text: FRAME_TEXT[frames.get(level)]() });
    // part 2: the trail style of this level (runners only, and only with the runner's id)
    if (runner) for (const s of runnerTrails(id)) if (s.level === level) rewards.push({ kind: 'trail', id: s.style, text: t('Spur-Stil {0}', trailName(s.style)) });
    // part 2: the master skin (runners only, with the runner's id)
    const ms = runner ? runnerMasterSkin(id) : null;
    if (ms && ms.level === level) rewards.push({ kind: 'skin', id: ms.id, text: t('Meister-Skin „{0}“', ms.name) });
    return { level, xp, rewards };
  });
}

/** The ids a goal of `kind` counts: every runner, every weapon, or both ('all'). */
function goalIds(kind) {
  const runners = Object.keys(CONFIG.characters || {}).map((id) => ['runners', id]);
  const weapons = Object.keys(CONFIG.weapons || {})
    .filter((id) => isKnown('weapons', id))
    .map((id) => ['weapons', id]);
  if (kind === 'runners') return runners;
  if (kind === 'weapons') return weapons;
  return kind === 'all' ? runners.concat(weapons) : [];
}

const GOAL_TEXT = {
  runners: (have, total, level) => t('{0} / {1} Runner auf Stufe {2}', have, total, level),
  weapons: (have, total, level) => t('{0} / {1} Waffen auf Stufe {2}', have, total, level),
  all: (have, total, level) => t('{0} / {1} Runner und Waffen auf Stufe {2}', have, total, level),
};
const GOAL_DESC = {
  runners: (level) => t('Alle Runner auf Stufe {0}', level),
  weapons: (level) => t('Alle Waffen auf Stufe {0}', level),
  all: (level) => t('Alle Runner und Waffen auf Stufe {0}', level),
};

export function masteryGoals(profile) {
  const list = Array.isArray(M().overall) ? M().overall : [];
  const out = [];
  for (const g of list) {
    if (!isObj(g) || !isName(g.id) || !isName(g.title) || !hasOwn(GOAL_TEXT, g.kind)) continue;
    const level = levelOf(g.level);
    if (level < 1) continue;
    const ids = goalIds(g.kind);
    const have = ids.filter(([kind, id]) => masteryLevel(masteryXp(profile, kind, id)) >= level).length;
    const total = ids.length;
    out.push({
      id: g.id,
      kind: g.kind,
      level,
      title: g.title,
      have,
      total,
      done: total > 0 && have >= total,
      pct: total > 0 ? have / total : 0,
      text: GOAL_TEXT[g.kind](have, total, level),
      desc: GOAL_DESC[g.kind](level),
    });
    // part 2: the goal's master skin, named beside its title (the field only exists when there is one)
    const gs = goalMasterSkin(g.id);
    if (gs) out[out.length - 1].skin = gs.name;
  }
  return out;
}
