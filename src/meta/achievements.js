// Achievements "Erfolge" (ARCHITECTURE §14.1, §14.4, §14.5): CONFIG.achievements are thresholds on
// profile values; each one unlocks once and pays its reward right away (rewards.grantReward).
// Pure: mutates only the profile passed in, no DOM, no clock – `now` (ms) is passed in.
//
//   achievementValue(profile, stat) → number        the profile value a `stat` reads (mapping below)
//   checkAchievements(profile, now) → [{ id, name, desc, reward, rewardText, icon }]
//        newly unlocked ones, reward granted; profile.achievements[id] = unlockedAtMs (≥ 1). Loops
//        until nothing new unlocks (a reward can push another value over its threshold).
//   achievementsView(profile) → [{ id, name, desc, icon, unlocked, unlockedAt, progress, target, pct,
//                                  progressText, reward, rewardText }]   config order
//        progress = min(value, target) (= target once unlocked), pct whole % (100 only when reached),
//        progressText '7 / 10', '5:12 / 8:00' (times), '48 / 50 %' (collection); reward / rewardText what it
//        pays – once unlocked only the skin it gave (2.0.4: no credit amount, see achievementsView) and the
//        title it gave (2.2 relics: a title is never credits, so it stays shown)
//   achievementCounts(profile) → { unlocked, total, ready }   ready = reached but not yet checked
//   isAchievementUnlocked(profile, id) → boolean
//
// Stat mapping (ARCHITECTURE §14.4): extractions, kills, miniBossKills, evolutions, creditsEarned
// = profile.stats.*; zoneClear<i> = zoneBest[i].cleared (1 / 0); bestHeat = profile.bestHeat;
// bestCombo / bestLevel / bestTime = profile.best.combo / .level / .time; collectEvolutions =
// collected evolutions (collection.js); charactersOwned = owned runners (free ones included);
// collectionPct = collection.js pct; dailyDays = profile.daily.days; loginClaims = profile.login.claims;
// stage 4: overclock = the bought Kernboost level (shop.overclockLevel). 2.0: kills_<type> = the
// collection's kill count of one enemy type, zoneTime<i> = zoneBest[i].time (s), zonesCleared =
// zones whose boss was beaten. 2.0 Phase 6: novaUses / dashUses / stormUses = profile.stats.* (special
// abilities used over all runs), zoneExtract<i> = zoneBest[i].extractions, zoneHeat<i> =
// zoneBest[i].extractHeat, skinsOwned = owned skins without the standard one (cosmetics.ownedSkins). 2.2:
// relicWins_<relic id> = profile.relics.wins[id] (extractions after the zone boss while wearing that relic, counted by
// progression.applyRunResult; Sturmfront only where it acts). A reward { title } pays nothing (rewards.grantReward
// ignores it) – it is shown (cosmetics.rewardText). 2.2 C: weeklyTier3 = profile.weekly.tierWeeks[2] (weeks in which
// tier 3 of the weekly challenge was paid, counted by meta/weekly.js recordWeekly). 2.2 A: abyssDepth =
// profile.abyss.best (the deepest depth of DER ABGRUND, meta/abyss.js); an abyssDepth achievement whose depth earns a
// frame (CONFIG.abyss.frames) names it in its reward text – 'Titel „Taucher“ + Kartenrahmen Bronze' – the frame is
// derived from the best depth (abyss.abyssFrame), never stored or paid, so the reward itself stays { title }.
import { CONFIG } from '../config.js';
import { NUM } from '../core/i18n.js';
import { collectionCount, collectionPct } from './collection.js';
import { isMasterSkin, ownedSkins, rewardText } from './cosmetics.js';
import { abyssFrameAt, abyssFrameText } from './abyss.js';
import { grantReward } from './rewards.js';
import { overclockLevel, ownsCharacter } from './shop.js';

const MAX_COUNT = Number.MAX_SAFE_INTEGER;
const MAX_TIME_MS = 8.64e15;
const STAT_ICONS = {
  extractions: 'portal',
  kills: 'skull',
  miniBossKills: 'hunter',
  evolutions: 'evolve',
  creditsEarned: 'credits',
  bestHeat: 'heat',
  bestCombo: 'combo',
  bestLevel: 'xp',
  bestTime: 'clock',
  collectEvolutions: 'evolve',
  charactersOwned: 'ship',
  collectionPct: 'book',
  dailyDays: 'daily',
  loginClaims: 'gift',
  overclock: 'turbo',
  novaUses: 'nova', // 2.0 Phase 6: the abilities' own icons (ui/icons.js)
  dashUses: 'dash',
  stormUses: 'storm',
  skinsOwned: 'skins',
  abyssDepth: 'down', // 2.2 A
};
const ZONE_CLEAR_RE = /^zoneClear(\d{1,2})$/;
const ZONE_TIME_RE = /^zoneTime(\d{1,2})$/; // 2.0
const KILLS_RE = /^kills_([a-z][a-z0-9]{0,31})$/i; // 2.0
const ZONE_EXTRACT_RE = /^zoneExtract(\d{1,2})$/; // 2.0 Phase 6
const ZONE_HEAT_RE = /^zoneHeat(\d{1,2})$/;
const RELIC_WINS_RE = /^relicWins_([a-z][a-z0-9]{0,31})$/; // 2.2 relics

const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

function isObj(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

/** Finite number ≥ 0 (anything else → 0). */
function num(v) {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.min(MAX_COUNT, v) : 0;
}

/** Whole number with the language's thousands separator: 12500 → '12.500' (English '12,500'). */
function fmtInt(n) {
  const digits = String(Math.max(0, Math.floor(Number(n) || 0)));
  let out = '';
  for (let i = 0; i < digits.length; i++) {
    if (i > 0 && (digits.length - i) % 3 === 0) out += NUM.thousands;
    out += digits[i];
  }
  return out;
}

/** Seconds → 'm:ss'. */
function fmtTime(s) {
  const t = Math.max(0, Math.floor(Number(s) || 0));
  const sec = t % 60;
  return Math.floor(t / 60) + ':' + (sec < 10 ? '0' : '') + sec;
}

function list() {
  return Array.isArray(CONFIG.achievements) ? CONFIG.achievements.filter((a) => isObj(a) && typeof a.id === 'string') : [];
}

function sub(profile, key) {
  return isObj(profile) && isObj(profile[key]) ? profile[key] : {};
}

export function achievementValue(profile, stat) {
  if (!isObj(profile) || typeof stat !== 'string') return 0;
  switch (stat) {
    case 'extractions':
    case 'kills':
    case 'miniBossKills':
    case 'evolutions':
    case 'creditsEarned':
    case 'novaUses':
    case 'dashUses':
    case 'stormUses':
      return Math.floor(num(sub(profile, 'stats')[stat]));
    case 'skinsOwned':
      // without the standard skin; mastery part 2: without the master skins too (they are earned by playing
      // anyway – counted, they would pay the achievement's credits on top)
      return Math.max(0, ownedSkins(profile).filter((id) => !isMasterSkin(id)).length - 1);
    case 'bestHeat':
      return Math.floor(num(profile.bestHeat));
    case 'bestCombo':
      return Math.floor(num(sub(profile, 'best').combo));
    case 'bestLevel':
      return Math.floor(num(sub(profile, 'best').level));
    case 'bestTime':
      return num(sub(profile, 'best').time);
    case 'collectEvolutions':
      return collectionCount(profile, 'evolutions');
    case 'charactersOwned': {
      let n = 0;
      for (const id in CONFIG.characters) if (ownsCharacter(profile, id)) n++;
      return n;
    }
    case 'collectionPct':
      return collectionPct(profile);
    case 'dailyDays':
      return Math.floor(num(sub(profile, 'daily').days));
    case 'loginClaims':
      return Math.floor(num(sub(profile, 'login').claims));
    case 'overclock':
      return overclockLevel(profile);
    case 'abyssDepth':
      // 2.2 A: the deepest depth of DER ABGRUND (recordAbyss)
      return Math.floor(num(sub(profile, 'abyss').best));
    case 'weeklyTier3': {
      // 2.2 C: weeks in which tier 3 of the weekly challenge was reached (it outlives the kept week history)
      const tw = sub(profile, 'weekly').tierWeeks;
      return Array.isArray(tw) ? Math.floor(num(tw[2])) : 0;
    }
    case 'zonesCleared': {
      const zb = Array.isArray(profile.zoneBest) ? profile.zoneBest : [];
      let n = 0;
      for (let i = 0; i < zb.length && i < CONFIG.zones.length; i++) if (isObj(zb[i]) && zb[i].cleared === true) n++;
      return n;
    }
    default: {
      const t = ZONE_TIME_RE.exec(stat);
      if (t) {
        const zb = Array.isArray(profile.zoneBest) ? profile.zoneBest[Number(t[1])] : null;
        return isObj(zb) ? num(zb.time) : 0;
      }
      const x = ZONE_EXTRACT_RE.exec(stat) || ZONE_HEAT_RE.exec(stat);
      if (x) {
        const zb = Array.isArray(profile.zoneBest) ? profile.zoneBest[Number(x[1])] : null;
        return isObj(zb) ? Math.floor(num(x[0].startsWith('zoneHeat') ? zb.extractHeat : zb.extractions)) : 0;
      }
      const k = KILLS_RE.exec(stat);
      if (k) {
        const en = sub(sub(profile, 'collection'), 'enemies');
        return hasOwn(en, k[1]) ? Math.floor(num(en[k[1]])) : 0;
      }
      const rw = RELIC_WINS_RE.exec(stat);
      if (rw) {
        const wins = sub(sub(profile, 'relics'), 'wins');
        return hasOwn(wins, rw[1]) ? Math.floor(num(wins[rw[1]])) : 0;
      }
      const m = ZONE_CLEAR_RE.exec(stat);
      if (!m) return 0;
      const zb = Array.isArray(profile.zoneBest) ? profile.zoneBest[Number(m[1])] : null;
      return isObj(zb) && zb.cleared === true ? 1 : 0;
    }
  }
}

function target(a) {
  const n = Number(a.n);
  return Number.isFinite(n) && n > 0 ? n : 1;
}

function iconOf(a) {
  if (typeof a.icon === 'string') return a.icon;
  if (ZONE_CLEAR_RE.test(a.stat) || a.stat === 'zonesCleared') return 'boss';
  if (ZONE_TIME_RE.test(a.stat)) return 'clock';
  if (ZONE_EXTRACT_RE.test(a.stat)) return 'portal';
  if (ZONE_HEAT_RE.test(a.stat)) return 'heat';
  const k = KILLS_RE.exec(a.stat);
  // the enemy's or boss's own icon (ui/icons.js: every type, hunter, phalanx, boss1 … boss4)
  if (k) return hasOwn(CONFIG.enemies, k[1]) || (hasOwn(CONFIG.bosses, k[1]) && isObj(CONFIG.bosses[k[1]]) && typeof CONFIG.bosses[k[1]].hp === 'number') ? k[1] : 'skull';
  return hasOwn(STAT_ICONS, a.stat) ? STAT_ICONS[a.stat] : 'trophy';
}

function unlockedAt(profile, id) {
  const map = sub(profile, 'achievements');
  if (!hasOwn(map, id)) return null;
  const v = map[id];
  if (v === true) return 1;
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null;
}

export function isAchievementUnlocked(profile, id) {
  return unlockedAt(profile, id) !== null;
}

function copyReward(r) {
  return isObj(r) ? { ...r } : {};
}

/** The reward's text; 2.2 A: an abyssDepth achievement adds the frame its depth earns (shown, never paid). */
function textOf(a, reward) {
  const text = rewardText(reward);
  const frame = a.stat === 'abyssDepth' ? abyssFrameText(abyssFrameAt(target(a))) : '';
  return frame ? (text ? text + ' + ' + frame : frame) : text;
}

function stamp(now) {
  const n = Number(now);
  return Number.isFinite(n) && n >= 1 && n <= MAX_TIME_MS ? Math.floor(n) : 1; // ≥ 1: never "0 = not yet"
}

export function checkAchievements(profile, now) {
  if (!isObj(profile)) return [];
  const all = list();
  const out = [];
  // a reward can lift another value (credits → creditsEarned, a skin → …): repeat until stable
  for (let pass = 0; pass <= all.length; pass++) {
    let found = false;
    for (const a of all) {
      if (isAchievementUnlocked(profile, a.id)) continue;
      if (achievementValue(profile, a.stat) < target(a)) continue;
      if (!isObj(profile.achievements)) profile.achievements = {};
      profile.achievements[a.id] = stamp(now); // marked before paying: a re-entrant check skips it
      const reward = copyReward(a.reward);
      grantReward(profile, copyReward(reward), now);
      out.push({ id: a.id, name: a.name, desc: a.desc, reward, rewardText: textOf(a, reward), icon: iconOf(a) });
      found = true;
    }
    if (!found) break;
  }
  return out;
}

function fmtValue(stat, v) {
  if (stat === 'bestTime' || ZONE_TIME_RE.test(stat)) return fmtTime(v);
  return fmtInt(v);
}

export function achievementsView(profile) {
  return list().map((a) => {
    const goal = target(a);
    const at = unlockedAt(profile, a.id);
    const unlocked = at !== null;
    const value = achievementValue(profile, a.stat);
    const progress = unlocked ? goal : Math.min(value, goal);
    const pct = unlocked || value >= goal ? 100 : Math.min(99, Math.floor((value * 100) / goal));
    // 2.0.4 review (18 rewards about halved, CONFIG.achievements): the profile keeps only the unlock time, not what
    // was paid – a 2.0.3 player got the old amount, and the new one next to ERHALTEN would read as a cut after the
    // fact. Once unlocked, the view shows only the skin it gave; an open achievement shows what it will pay.
    // 2.2 relics: and the title it gave – a title is never credits, nothing of the 2.0.4 reason applies to it
    const reward = copyReward(a.reward);
    const title = typeof reward.title === 'string' && reward.title ? { title: reward.title } : {};
    const shown = unlocked ? { ...(reward.skin ? { skin: reward.skin } : {}), ...title } : reward;
    return {
      id: a.id,
      name: a.name,
      desc: a.desc,
      icon: iconOf(a),
      unlocked,
      unlockedAt: at,
      progress,
      target: goal,
      pct,
      progressText: fmtValue(a.stat, progress) + ' / ' + fmtValue(a.stat, goal) + (a.stat === 'collectionPct' ? NUM.pct : ''),
      reward: shown,
      rewardText: textOf(a, shown),
    };
  });
}

export function achievementCounts(profile) {
  const all = list();
  let unlocked = 0;
  let ready = 0;
  for (const a of all) {
    if (isAchievementUnlocked(profile, a.id)) unlocked++;
    else if (achievementValue(profile, a.stat) >= target(a)) ready++;
  }
  return { unlocked, total: all.length, ready };
}
