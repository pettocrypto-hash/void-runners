// Normalizers for the view models (ARCHITECTURE §13.4: MenuModel, ShopModel; §14.5: the stage-3
// models further down). The meta layer builds them; the UI only reads them, never trusts their
// shape and never mutates them.

import { fmtDec, fmtDur, nbsp, safeColor } from './dom.js';
import { NUM, t } from '../core/i18n.js';
import { getConfig, itemColor, itemIcon, itemName, zoneName, zonePalette } from './data.js';

export const num = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);
export const str = (v, d = '') => (typeof v === 'string' && v ? v : d);
const clamp01 = (v) => (v > 0 ? (v < 1 ? v : 1) : 0);

/** MenuModel.characters[i] / ShopModel.characters[i]. */
export function normChar(c, i = 0) {
  const src = c && typeof c === 'object' ? c : {};
  const id = str(src.id, 'c' + i);
  const sw = src.startWeapon && typeof src.startWeapon === 'object' ? src.startWeapon : {};
  const bars = src.bars && typeof src.bars === 'object' ? src.bars : {};
  const swId = str(sw.id);
  const color = safeColor(src.color) || '#3ef6ff';
  return {
    id,
    name: str(src.name, id.toUpperCase()),
    title: str(src.title),
    desc: nbsp(str(src.desc)),
    color,
    // the runner's own colour while `color` is the selected skin's (main.js menuModelNow): the menu's
    // Werkslack chip shows it (2.0.3: it took the skin's tint)
    ownColor: safeColor(src.ownColor) || color,
    owned: src.owned !== false,
    selected: !!src.selected,
    cost: src.cost == null ? null : num(src.cost),
    affordable: !!src.affordable,
    startWeapon: swId
      ? {
          id: swId,
          name: str(sw.name, itemName(swId)),
          icon: str(sw.icon, itemIcon(swId)),
          color: safeColor(sw.color) || itemColor(swId) || '#3ef6ff',
        }
      : null,
    bars: { hp: clamp01(num(bars.hp, 0.5)), speed: clamp01(num(bars.speed, 0.5)), power: clamp01(num(bars.power, 0.5)) },
    mastery: normMasteryBadge(src.mastery), // 2.1: the menu card's badge and frame (null: none)
  };
}

/** MenuModel.zones[i]. */
export function normZone(z, i = 0) {
  const src = z && typeof z === 'object' ? z : {};
  const index = Number.isFinite(Number(src.index)) ? Number(src.index) | 0 : i;
  const best = src.best && typeof src.best === 'object' ? src.best : {};
  return {
    index,
    name: str(src.name, zoneName(index)),
    pal: zonePalette(index, src.palette),
    unlocked: src.unlocked !== false,
    selected: !!src.selected,
    cleared: !!src.cleared,
    bossName: str(src.bossName),
    isNew: src.isNew === true,
    heatMax: src.heatMax != null && Number.isFinite(Number(src.heatMax)) ? Number(src.heatMax) : null, // 2.1: the zone's heat cap
    lockText: str(src.lockText, src.bossName ? t('Besiege {0}', src.bossName) : t('Gesperrt')),
    bestTime: num(best.time),
    bestCredits: num(best.credits),
  };
}

/** ShopModel.upgrades[i]. */
export function normUpgrade(u, i = 0) {
  const src = u && typeof u === 'object' ? u : {};
  const id = str(src.id, 'u' + i);
  const maxLevel = Math.max(1, num(src.maxLevel, 1) | 0);
  const level = Math.max(0, Math.min(maxLevel, num(src.level) | 0));
  const cost = src.cost == null || level >= maxLevel ? null : num(src.cost);
  return {
    id,
    name: str(src.name, id),
    desc: nbsp(str(src.desc)),
    icon: str(src.icon, id),
    color: safeColor(src.color) || '#3ef6ff',
    level,
    maxLevel,
    cost,
    affordable: cost !== null && !!src.affordable,
    effectNow: nbsp(str(src.effectNow, '–')),
    effectNext: src.effectNext == null ? null : nbsp(String(src.effectNext)),
  };
}

/** ShopModel.weapons[i]. */
export function normWeapon(w, i = 0) {
  const src = w && typeof w === 'object' ? w : {};
  const id = str(src.id, 'w' + i);
  const evo = src.evolution && typeof src.evolution === 'object' ? src.evolution : null;
  const req = evo && evo.requires && typeof evo.requires === 'object' ? evo.requires : null;
  const reqId = req ? str(req.id) : evo && typeof evo.requires === 'string' ? evo.requires : '';
  return {
    id,
    name: str(src.name, itemName(id)),
    desc: nbsp(str(src.desc)),
    icon: str(src.icon, itemIcon(id)),
    color: safeColor(src.color) || itemColor(id) || '#3ef6ff',
    owned: !!src.owned,
    cost: src.cost == null ? null : num(src.cost),
    affordable: !!src.affordable,
    mastery: normWeaponMark(src.mastery), // mastery part 2: the mark at the symbol (null: none)
    evolution: evo
      ? {
          id: str(evo.id),
          name: str(evo.name, itemName(evo.id)),
          icon: str(evo.icon, itemIcon(evo.id)),
          color: safeColor(evo.color) || itemColor(evo.id) || '#ffd23f',
          requires: reqId
            ? {
                id: reqId,
                name: str(req && req.name, itemName(reqId)),
                icon: str(req && req.icon, itemIcon(reqId)),
                color: itemColor(reqId) || '#5effd2',
              }
            : null,
        }
      : null,
  };
}

/** "Credits ×1,5 · Gegner +30 %" when heatInfo has no ready label. */
export function heatLabel(info) {
  if (!info || typeof info !== 'object') return '';
  if (str(info.label)) return info.label;
  const mul = num(info.creditsMul, 1);
  const pct = Math.round(num(info.enemiesPct));
  const mulText = Number.isInteger(mul) ? String(mul) : fmtDec(mul, 2).replace(/0$/, '');
  return t('Credits ×{0} · Gegner +{1} %', mulText, pct);
}

// =============================================================================================
// Stage 3 (ARCHITECTURE §14.5): menu extras, daily, missions, login, collection, achievements,
// pass, shop skins/premium and the stage-3 RunReward fields. Same rules: never trust the shape,
// never mutate the input, numbers stay numbers (text fields are taken as given when present).
// =============================================================================================

const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : null);
const arr = (v) => (Array.isArray(v) ? v : []);
const int0 = (v) => Math.max(0, Math.floor(num(v)));
const has = (o, k) => !!o && Object.prototype.hasOwnProperty.call(o, k);
const count = (v) => (typeof v === 'boolean' ? (v ? 1 : 0) : int0(v));

/** 12345 → "12.345" (models only; screens use dom.fmtInt). */
function group(v) {
  let s = String(Math.floor(Number(v) || 0));
  for (let i = s.length - 3; i > 0; i -= 3) s = s.slice(0, i) + NUM.thousands + s.slice(i);
  return s;
}

/**
 * Share 0..1 for bars. Prefers progress / target when both are known; otherwise `pct` as a
 * share (≤ 1) or a whole percent (> 1).
 */
export function share(pct, progress, target) {
  const t = num(target);
  if (t > 0 && progress != null && Number.isFinite(Number(progress))) return clamp01(num(progress) / t);
  const p = num(pct);
  return clamp01(p > 1 ? p / 100 : p);
}

/** Whole percent 0..100 from a share (fractional ≤ 1) or a percent value (1 counts as 100 %). */
export function wholePct(v) {
  const p = num(v);
  if (!(p > 0)) return 0;
  if (p < 1) return Math.round(p * 100);
  return Math.min(100, Math.round(p === 1 ? 100 : p));
}

/** Reward object { credits?, passXp?, skin?, title? } (or a plain credits number) → normalized, or null. */
export function normReward(r) {
  if (typeof r === 'number') return Number.isFinite(r) && r > 0 ? { credits: Math.floor(r), passXp: 0, skin: '', title: '' } : null;
  const src = obj(r);
  if (!src) return null;
  const credits = int0(src.credits);
  const passXp = int0(src.passXp ?? src.xp);
  const skin = str(src.skin);
  // 2.2 relics: a title is a reward of its own (the relic achievements give one, never credits) – before, a
  // { title } reward normalised to null and ERFOLGE lost it
  const title = str(src.title);
  if (!credits && !passXp && !skin && !title) return null;
  return { credits, passXp, skin, title };
}

// --- menu ------------------------------------------------------------------------------------

/** The stage-3 parts of a MenuModel; a part is null when the model does not carry it. */
/** 2.0: MenuModel.skins[i] → { id, name, color, trail, fx, aura, effectText, selected } (owned skins). */
export function normMenuSkin(s, i = 0) {
  const src = obj(s) || {};
  return {
    id: str(src.id, 'skin' + i),
    name: str(src.name, str(src.id, t('Skin'))),
    color: safeColor(src.color) || null,
    trail: safeColor(src.trail) || null,
    fx: typeof src.fx === 'string' && /^[a-z]{0,12}$/.test(src.fx) ? src.fx : '',
    aura: safeColor(src.aura) || '',
    sparks: safeColor(src.sparks) || '',
    sig: typeof src.sig === 'string' && /^[a-z]{1,12}$/.test(src.sig) ? src.sig : '', // 2.0.1: exclusive skins
    exclusive: src.exclusive === true,
    effectText: str(src.effectText),
    bonusText: str(src.bonusText), // 2.1
    selected: src.selected === true,
  };
}

export function normMenuExtras(m) {
  const src = obj(m) || {};
  const d = obj(src.daily);
  const mi = obj(src.missions);
  const mn = obj(src.mining);
  const pa = obj(src.pass);
  const ac = obj(src.achievements);
  const of = obj(src.offer);
  const lo = obj(src.login);
  let minePct = 0;
  if (mn) {
    if (mn.full === true) minePct = 1;
    else if (num(mn.pct) === 1) minePct = 0.01; // not full: a whole 1 % (a share of 1 would be full)
    else minePct = share(mn.pct);
  }
  return {
    daily: d
      ? {
          title: str(d.title, t('DAILY')),
          characterName: str(d.characterName),
          zoneName: str(d.zoneName),
          endsInText: nbsp(str(d.endsInText)),
          best: int0(d.best),
          played: d.played === true,
        }
      : null,
    login: { claimable: !!(lo && lo.claimable === true) },
    // 2.0 credit booster: { multiplier, text } while active, else null
    boost: obj(src.boost) && src.boost.active === true ? { multiplier: Math.max(2, int0(src.boost.multiplier)), text: nbsp(str(src.boost.text)) } : null,
    missions: mi ? { done: int0(mi.done), total: int0(mi.total), badge: count(mi.badge) } : null,
    mining: mn
      ? {
          amount: int0(mn.amount),
          amountText: str(mn.amountText),
          pct: minePct,
          full: mn.full === true,
          rate: num(mn.rate),
          rateText: nbsp(str(mn.rateText, num(mn.rate) > 0 ? t('{0} Credits/h', group(num(mn.rate))) : '')),
        }
      : null,
    pass: pa ? { tier: int0(pa.tier), pct: share(pa.pct), claimable: count(pa.claimable), premium: pa.premium === true } : null,
    collectionPct: src.collectionPct == null ? null : wholePct(src.collectionPct),
    collectionBadge: count(src.collectionBadge), // entries unlocked since the book was last opened
    achievements: ac ? { unlocked: int0(ac.unlocked), total: int0(ac.total), badge: count(ac.badge) } : null,
    // 2.0 global leaderboard tile (only shown while main.js passes onRanking)
    ranking: obj(src.ranking) ? { registered: src.ranking.registered === true, rank: int0(src.ranking.rank) || null } : null,
    offer: of ? { id: str(of.id, 'starter'), name: str(of.name, t('Starterpaket')), desc: nbsp(str(of.desc)), price: str(of.price) } : null,
    // 2.2 relics: the RELIKT field under the zones – null (hidden) until the first relic is unlocked
    relic: normRelicField(src.relic),
    // 2.2 C: this week's challenge (MenuModel.weekly) – null without a plan row; the DAILY tile's dot lights while unplayed
    weekly: normWeeklyMenu(src.weekly),
    // 2.2 A: the DER ABGRUND tile (MenuModel.abyss) – null (no tile, the menu as before) while the abyss is closed
    abyss: normAbyssMenu(src.abyss),
  };
}

// --- daily -----------------------------------------------------------------------------------

/** One leaderboard entry (profile v2 daily board entry). */
function normEntry(e, i) {
  const src = obj(e) || {};
  return {
    score: int0(src.score),
    time: num(src.time),
    kills: int0(src.kills),
    level: int0(src.level),
    extracted: src.extracted === true,
    name: str(src.name),
    own: src.own === true || src.me === true || src.isOwn === true,
    at: num(src.at),
    index: i,
  };
}

/**
 * Daily model (meta/views.dailyModel). Accepted fields (aliases in brackets): day, title,
 * characterId [character.id], characterName [character.name], characterColor [character.color],
 * zoneIndex [zone.index], zoneName [zone.name], endsInMs, endsInText, board [entries], best,
 * played, rewardAvailable [!rewardClaimed, reward === null, !played], reward { credits, passXp }.
 * `lookups` supplies config fallbacks (ui/data.js): characterName/Title/Color, dailyReward.
 */
export function normDaily(m, lookups) {
  const src = obj(m) || {};
  const L = lookups || {};
  const ch = obj(src.character) || {};
  const zo = obj(src.zone) || {};
  const charId = str(src.characterId, str(ch.id));
  const zi = src.zoneIndex ?? zo.index;
  const zoneIndex = Number.isFinite(Number(zi)) && zi !== null ? Math.max(0, num(zi) | 0) : 0;
  const board = arr(src.board ?? src.entries)
    .map(normEntry)
    .filter((e) => e.score > 0 || e.time > 0)
    .sort((a, b) => b.score - a.score || a.index - b.index);
  let latestAt = -1;
  for (const e of board) if (e.at > latestAt) latestAt = e.at;
  // Highlight the player's own best: the first own entry, or the top one on a purely local board.
  const anyOwn = board.some((e) => e.own);
  let hl = -1;
  for (let i = 0; i < board.length; i++) {
    if (!anyOwn || board[i].own) {
      hl = i;
      break;
    }
  }
  let rewardAvailable;
  if (typeof src.rewardAvailable === 'boolean') rewardAvailable = src.rewardAvailable;
  else if (typeof src.rewardClaimed === 'boolean') rewardAvailable = !src.rewardClaimed;
  else if (has(src, 'reward') && src.reward === null) rewardAvailable = false;
  else if (typeof src.played === 'boolean') rewardAvailable = !src.played;
  else rewardAvailable = board.length === 0;
  const reward = normReward(src.reward) || (L.dailyReward ? normReward(L.dailyReward()) : null);
  const endsInMs = src.endsInMs != null && Number.isFinite(Number(src.endsInMs)) ? Math.max(0, num(src.endsInMs)) : null;
  return {
    day: str(src.day),
    title: str(src.title, t('DAILY')),
    character: {
      id: charId,
      name: str(src.characterName, str(ch.name, L.characterName ? L.characterName(charId) : charId.toUpperCase())),
      title: str(src.characterTitle, str(ch.title, L.characterTitle ? L.characterTitle(charId) : '')),
      color: safeColor(src.characterColor) || safeColor(ch.color) || (L.characterColor ? L.characterColor(charId) : '') || '#3ef6ff',
      borrowed: typeof ch.borrowed === 'boolean' ? ch.borrowed : null, // null: the model does not say
    },
    zone: {
      index: zoneIndex,
      name: str(src.zoneName, str(zo.name, zoneName(zoneIndex))),
      pal: zonePalette(zoneIndex, zo.palette || src.zonePalette),
      borrowed: typeof zo.borrowed === 'boolean' ? zo.borrowed : null,
    },
    // points per kill / second … as the meta layer words them ([{ key, label, text }])
    rules: arr(src.rules)
      .map((r) => (obj(r) ? { label: str(r.label), text: nbsp(str(r.text)) } : null))
      .filter((r) => r && r.text),
    endsInMs,
    endsInText: nbsp(str(src.endsInText)),
    board: board.map((e, i) => ({ ...e, rank: i + 1, highlight: i === hl, latest: board.length > 1 && e.at > 0 && e.at === latestAt })),
    best: int0(src.best ?? (board[0] ? board[0].score : 0)),
    played: src.played === true || board.length > 0,
    // 2.1.2: today's attempts ({ max, used, left, text }), null = no limit
    tries: obj(src.tries) && num(src.tries.max) > 0 ? { max: int0(src.tries.max), used: int0(src.tries.used), left: int0(src.tries.left), text: nbsp(str(src.tries.text)) } : null,
    rewardAvailable,
    reward,
  };
}

// --- missions --------------------------------------------------------------------------------

/** missionView entry → { id, text, stat, progress, target, done, reward, passXp, pct, progressText }. */
export function normMission(x, i = 0) {
  const src = obj(x) || {};
  const target = int0(src.target);
  const progress = Math.max(0, num(src.progress));
  const done = src.done === true;
  return {
    id: str(src.id, 'm' + i),
    text: nbsp(str(src.text, t('Mission'))),
    stat: str(src.stat),
    icon: str(src.icon),
    progress,
    target,
    done,
    reward: obj(src.reward) ? int0(src.reward.credits) : int0(src.reward),
    passXp: int0(src.passXp),
    pct: done ? 1 : share(src.pct, target > 0 ? progress : null, target),
    progressText: nbsp(str(src.progressText, target > 0 ? `${group(Math.min(progress, target))} / ${group(target)}` : '')),
  };
}

/** missionsModel → { list, swapsLeft } (a bare missionView array is accepted, swapsLeft 0). */
export function normMissions(m) {
  const src = Array.isArray(m) ? { list: m } : obj(m) || {};
  return {
    list: arr(src.list ?? src.missions).map(normMission),
    swapsLeft: int0(src.swapsLeft ?? src.swaps),
  };
}

// --- login -----------------------------------------------------------------------------------

/** loginStatus → { claimable, dayInCycle 1..7, rewards: [{ day, credits, passXp, claimed, today }], todayIndex }. */
export function normLogin(s) {
  const src = obj(s) || {};
  const rewards = arr(src.rewards).map((r, i) => {
    const o = obj(r) || {};
    return {
      day: Math.max(1, num(o.day, i + 1) | 0),
      credits: int0(o.credits),
      passXp: int0(o.passXp),
      claimed: o.claimed === true,
      today: o.today === true,
    };
  });
  let today = rewards.findIndex((r) => r.today);
  const n = rewards.length || 7;
  const dayInCycle = Math.max(1, Math.min(n, num(src.dayInCycle, today >= 0 ? today + 1 : 1) | 0));
  if (today < 0 && rewards.length) {
    today = dayInCycle - 1;
    rewards[today] = { ...rewards[today], today: true };
  }
  return { claimable: src.claimable === true, dayInCycle, rewards, todayIndex: today };
}

// --- collection ------------------------------------------------------------------------------

/**
 * collectionView → { pct, unlocked, total, categories: [{ id, name, pct, unlocked, total, entries }] }.
 * `lookups.entryInfo(id)` (ui/data.js) fills missing names, icons and colours.
 */
export function normCollection(v, lookups) {
  const src = obj(v) || {};
  const L = lookups || {};
  let all = 0;
  let got = 0;
  const categories = arr(src.categories).map((c, ci) => {
    const o = obj(c) || {};
    const id = str(o.id, 'c' + ci);
    const entries = arr(o.entries).map((e, ei) => {
      const x = obj(e) || {};
      const eid = str(x.id, 'e' + ei);
      const info = L.entryInfo ? L.entryInfo(eid) : null;
      return {
        id: eid,
        name: str(x.name, info ? info.name : eid),
        desc: nbsp(str(x.desc)),
        icon: str(x.icon, info ? info.icon : eid),
        color: safeColor(x.color) || (info && info.color) || '#3ef6ff',
        unlocked: x.unlocked === true,
        hint: nbsp(str(x.hint)), // locked: how to get it ("Im Shop-Arsenal kaufen (1.500 Credits)")
        stars: Math.max(0, Math.min(3, num(x.stars) | 0)),
        // the meta sends kills 0 + maxStars 0 for weapons / evolutions / passives: no kill count
        kills: x.kills == null || x.maxStars === 0 ? null : int0(x.kills),
        mastery: x.unlocked === true ? normWeaponMark(x.mastery) : null, // mastery part 2 (weapons only)
      };
    });
    const unlocked = entries.filter((e) => e.unlocked).length;
    all += entries.length;
    got += unlocked;
    return {
      id,
      name: str(o.name, id),
      pct: o.pct != null ? wholePct(o.pct) : entries.length ? Math.round((unlocked / entries.length) * 100) : 0,
      unlocked,
      total: entries.length,
      entries,
    };
  });
  return {
    pct: src.pct != null ? wholePct(src.pct) : all ? Math.round((got / all) * 100) : 0,
    unlocked: got,
    total: all,
    categories,
  };
}

// --- achievements ----------------------------------------------------------------------------

/** achievementsView → [{ id, name, desc, unlocked, progress, target, pct, reward, rewardText, index }]. */
export function normAchievements(list) {
  const o0 = obj(list);
  const src = Array.isArray(list) ? list : arr(o0 && (o0.list || o0.achievements));
  return src.map((a, i) => {
    const o = obj(a) || {};
    const target = Math.max(0, num(o.target));
    const progress = Math.max(0, num(o.progress));
    // unlocked may be a boolean or the unlock time (profile.achievements[id] = ms)
    const unlocked = o.unlocked === true || (typeof o.unlocked === 'number' && o.unlocked > 0);
    return {
      id: str(o.id, 'a' + i),
      name: str(o.name, t('Erfolg')),
      desc: nbsp(str(o.desc)),
      unlocked,
      progress,
      target,
      pct: unlocked ? 1 : share(o.pct, target > 0 ? progress : null, target),
      progressText: nbsp(str(o.progressText)),
      icon: str(o.icon),
      reward: normReward(o.reward),
      rewardText: nbsp(str(o.rewardText)),
      index: i,
    };
  });
}

// --- pass ------------------------------------------------------------------------------------

/**
 * passView → { season, endsInMs, tier, maxTier, xp, xpInTier, xpPerTier, premium, claimable,
 * price, tiers: [{ tier, free, premium, freeClaimed, premiumClaimed, reached }] }.
 * `lookups`: xpPerTier(), passPrice() fallbacks from the config. 2.0: a price the view carries (a string)
 * wins, '' too – main.js passes the store's, '' when Play did not return the pass: no guessed price then.
 */
export function normPass(v, lookups) {
  const src = obj(v) || {};
  const L = lookups || {};
  const xpPerTier = Math.max(1, num(src.xpPerTier, L.xpPerTier ? L.xpPerTier() : 350));
  const tiers = arr(src.tiers).map((t, i) => {
    const o = obj(t) || {};
    return {
      tier: Math.max(1, num(o.tier, i + 1) | 0),
      free: normReward(o.free),
      premium: normReward(o.premium),
      freeClaimed: o.freeClaimed === true,
      premiumClaimed: o.premiumClaimed === true,
      reached: o.reached === true,
      // the tier's skin is owned already: claiming it pays the duplicate credits instead
      freeOwned: o.freeOwned === true,
      premiumOwned: o.premiumOwned === true,
    };
  });
  const premium = src.premium === true;
  let claimable = 0;
  for (const t of tiers) {
    if (!t.reached) continue;
    if (t.free && !t.freeClaimed) claimable++;
    if (premium && t.premium && !t.premiumClaimed) claimable++;
  }
  const product = obj(src.product);
  // stage 4 (§15.6): the season's theme { index, name } and whether it ran before (owned skins → credits)
  const theme = obj(src.theme);
  const themeName = theme ? str(theme.name).trim() : typeof src.theme === 'string' ? src.theme.trim() : '';
  return {
    theme: themeName ? { index: theme ? int0(theme.index) : 0, name: themeName } : null,
    repeat: src.repeat === true,
    repeatText: src.repeat === true ? nbsp(str(src.repeatText)) : '', // the meta layer's wording ('' = the UI's)
    season: Math.max(1, num(src.season, 1) | 0),
    endsInMs: src.endsInMs == null || !Number.isFinite(Number(src.endsInMs)) ? null : Math.max(0, num(src.endsInMs)),
    tier: int0(src.tier),
    maxTier: tiers.length,
    xp: int0(src.xp),
    xpInTier: Math.max(0, Math.min(xpPerTier, num(src.xpInTier))),
    xpPerTier,
    premium,
    // the count the tiers allow (a boolean or a stale number in the view cannot invent claims)
    claimable,
    // 2.0: the view's price as it is ('' = the store has none); the config's euro price only without one
    price: typeof src.price === 'string' ? src.price : str(src.premiumPrice, str(product && product.price, L.passPrice ? L.passPrice() : '')),
    // premium-track skins of this season not owned yet (what the premium pitch may promise); null = unknown
    premiumNewSkins: src.premiumNewSkins == null || !Number.isFinite(Number(src.premiumNewSkins)) ? null : int0(src.premiumNewSkins),
    tiers,
  };
}

// --- shop: KERNBOOST (id overclock, stage 4, §15.6) ---------------------------------------------

/**
 * ShopModel.overclock (meta/views: { id, name, desc, icon, color, unlocked, level, maxLevel, cost, affordable,
 * totalText, nextText, needText, upgradesMaxed, upgradesTotal }) → { name, desc, icon, color, unlocked, level,
 * maxLevel, cost (null = MAX or locked), affordable, totalText, nextText, needText, need: { done, total } | null }
 * or null when the model has none (the card stays hidden). name / desc / icon / color: '' / null when missing
 * (the shop falls back to CONFIG). need: the way to the unlock – upgradesMaxed / upgradesTotal, else read from
 * needText ("Alle Upgrades auf Max: 16/19"), else counted from the shop's upgrades (`upgrades`, normalized).
 */
export function normOverclock(o, upgrades) {
  const src = obj(o);
  if (!src) return null;
  const maxLevel = Math.max(1, int0(num(src.maxLevel, 25))); // 2.0: Kernboost capped at 25
  const level = Math.min(maxLevel, int0(src.level));
  const unlocked = src.unlocked === true;
  const cost = !unlocked || level >= maxLevel || src.cost == null || !Number.isFinite(Number(src.cost)) ? null : Math.max(0, num(src.cost));
  const needText = nbsp(str(src.needText));
  let need = null;
  const m = /(\d+)\s*\/\s*(\d+)/.exec(needText);
  if (num(src.upgradesTotal) > 0) need = { done: Math.min(int0(src.upgradesMaxed), int0(src.upgradesTotal)), total: int0(src.upgradesTotal) };
  else if (m && Number(m[2]) > 0) need = { done: Math.min(Number(m[1]), Number(m[2])), total: Number(m[2]) };
  else if (Array.isArray(upgrades) && upgrades.length) {
    need = { done: upgrades.filter((u) => u && u.cost === null).length, total: upgrades.length };
  }
  return {
    name: str(src.name),
    desc: nbsp(str(src.desc)),
    icon: str(src.icon),
    color: safeColor(src.color) || null,
    unlocked,
    level,
    maxLevel,
    cost,
    affordable: cost !== null && src.affordable === true,
    totalText: nbsp(str(src.totalText)),
    nextText: cost === null || src.nextText == null ? '' : nbsp(str(String(src.nextText))),
    needText,
    need,
  };
}

// --- shop: SPEZIAL (2.0 Phase 5, special abilities) --------------------------------------------

/**
 * ShopModel.abilities[i] (meta/views: { id, name, short, desc, color, icon, level, maxLevel, cost, affordable,
 * effects }) → { id, name, short, desc, color, icon, level (1..maxLevel: level 1 is everyone's), maxLevel,
 * cost (null = MAX), affordable, effects: [text] (at most 4 lines, e.g. 'Abklingzeit 14 s → 12,9 s') }.
 */
export function normAbility(a, i = 0) {
  const src = obj(a) || {};
  const id = str(src.id, 'a' + i);
  const maxLevel = Math.max(1, num(src.maxLevel, 1) | 0);
  const level = Math.max(1, Math.min(maxLevel, num(src.level, 1) | 0));
  const cost = src.cost == null || level >= maxLevel || !Number.isFinite(Number(src.cost)) ? null : Math.max(0, num(src.cost));
  const name = str(src.name, id.toUpperCase());
  return {
    id,
    name,
    short: str(src.short, name),
    desc: nbsp(str(src.desc)),
    color: safeColor(src.color) || '#3ef6ff',
    icon: str(src.icon, id),
    level,
    maxLevel,
    cost,
    affordable: cost !== null && src.affordable === true && src.locked !== true,
    locked: src.locked === true, // 2.0: not unlocked yet (lockText: how)
    lockText: src.locked === true ? nbsp(str(src.lockText, t('Noch gesperrt'))) : null,
    effects: arr(src.effects)
      .filter((e) => typeof e === 'string' && e.trim())
      .slice(0, 4)
      .map((e) => nbsp(e)),
  };
}

// --- shop: skins + premium -------------------------------------------------------------------

/** ShopModel.skins[i] → { id, name, desc, color, trail, owned, selected, source, sourceText, cost, affordable }. */
export function normSkin(s, i = 0) {
  const src = obj(s) || {};
  const id = str(src.id, 's' + i);
  const owned = src.owned === true;
  const cost = src.cost == null || owned ? null : num(src.cost);
  return {
    id,
    name: str(src.name, id),
    desc: nbsp(str(src.desc)),
    color: safeColor(src.color) || null,
    trail: safeColor(src.trail) || null,
    owned,
    selected: owned && src.selected === true,
    source: str(src.source, 'shop'),
    sourceText: nbsp(str(src.sourceText)),
    cost: cost !== null && cost > 0 ? cost : null,
    affordable: !!src.affordable,
    // 2.0: the visual effect (meta/cosmetics.skinEffect) – trail style, aura colour, text
    fx: obj(src.effect) && typeof src.effect.trail === 'string' && /^[a-z]{0,12}$/.test(src.effect.trail) ? src.effect.trail : '',
    aura: obj(src.effect) ? safeColor(src.effect.aura) || '' : '',
    effectText: nbsp(str(src.effectText)),
    bonusText: nbsp(str(src.bonusText)), // 2.1: '+10 % Schaden' – the skin's bonus in a run while worn
    product: typeof src.product === 'string' && /^[a-z0-9_.]{1,40}$/.test(src.product) ? src.product : '', // 2.0 real-money skin
    // 2.0.1: the exclusive skins' signature effect ('ghost' | 'corona') and their EXKLUSIV look
    sig: obj(src.effect) && typeof src.effect.signature === 'string' && /^[a-z]{1,12}$/.test(src.effect.signature) ? src.effect.signature : '',
    exclusive: str(src.source) === 'product',
    // 2.2.1: the shop list's section (cosmetics.skinSection) and its heading – '' for none (Werkslack, older models)
    section: typeof src.section === 'string' && /^[a-z]{1,16}$/.test(src.section) ? src.section : '',
    sectionText: nbsp(str(src.sectionText)),
  };
}

/**
 * ShopModel.premium[i] → { id, name, desc, price, owned, ownedText, validText, lateText, blocked, blockedText }.
 * validText / lateText: the pass's season facts ('Saison 1 · noch 26 Tage', static) and, in the
 * last days of a season, what it still brings – '' for the other products. blocked / blockedText (2.0):
 * not for sale right now and why ('Höchstens 56 Tage im Voraus – wieder kaufbar ab 11.12.').
 */
export function normProduct(p, i = 0) {
  const src = obj(p) || {};
  return {
    id: str(src.id, 'p' + i),
    name: str(src.name, t('Produkt')),
    desc: nbsp(str(src.desc)),
    price: str(src.price),
    owned: src.owned === true,
    ownedText: str(src.ownedText),
    validText: nbsp(str(src.validText)),
    lateText: nbsp(str(src.lateText)),
    blocked: src.blocked === true,
    blockedText: nbsp(str(src.blockedText)),
  };
}

// --- results ---------------------------------------------------------------------------------

/** The stage-3 RunReward fields (meta/progression.applyRunResult), normalized. */
export function normRunExtras(reward) {
  const r = obj(reward) || {};
  const missions = arr(r.missions).map((m, i) => {
    const o = obj(m) || {};
    return {
      id: str(o.id, 'm' + i),
      text: nbsp(str(o.text, t('Mission erfüllt'))),
      reward: obj(o.reward) ? int0(o.reward.credits) : int0(o.reward),
      passXp: int0(o.passXp),
    };
  });
  const achievements = arr(r.achievements).map((a, i) => {
    const o = obj(a) || {};
    return { id: str(o.id, 'a' + i), name: str(o.name, t('Erfolg')), desc: nbsp(str(o.desc)), reward: normReward(o.reward), rewardText: nbsp(str(o.rewardText)) };
  });
  const collectionNew = arr(r.collectionNew).map((c, i) => {
    const o = obj(c) || {};
    return { category: str(o.category), id: str(o.id, 'n' + i), name: str(o.name) };
  });
  const tu = r.passTierUps;
  const passTierUps = Array.isArray(tu) ? tu.length : int0(tu);
  const passTier = Array.isArray(tu) && tu.length ? int0(tu[tu.length - 1]) : int0(r.passTier);
  const d = obj(r.daily);
  const ad = obj(r.adDouble);
  return {
    missions,
    achievements,
    collectionNew,
    passXp: int0(r.passXp),
    passTierUps,
    passTier,
    daily: d
      ? {
          score: int0(d.score),
          best: int0(d.best),
          isBest: d.isBest === true,
          rank: int0(d.rank),
          boardSize: Array.isArray(d.board) ? d.board.length : 0,
          reward: normReward(d.reward),
        }
      : null,
    notes: arr(r.notes),
    adDouble: ad ? { available: ad.available === true, done: ad.done === true || ad.doubled === true } : null,
    // 2.2 relics: the relics this result unlocked (RunReward.relicsUnlocked, their achievement came with it) – each
    // one once; the mark of the relic the run wore comes as the results option `relic`, not from here
    relicsUnlocked: arr(r.relicsUnlocked)
      .slice(0, 8)
      .map(normRelicMark)
      .filter((m, i, all) => m && all.findIndex((x) => x && x.id === m.id) === i),
  };
}

// --- 2.0 Phase 6: the next goal on the results screen ------------------------------------------

const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];

/**
 * Every purchase still open in a ShopModel (+ the MenuModel's runners, fresher after a carousel buy):
 * [{ name, cost, icon, color }], named like meta/nearmiss ('Verstärkter Rumpf II', 'Kernboost Stufe 4').
 * Skins are cosmetic and never a goal. [] without a ShopModel: its upgrades are the cheap goals, a
 * list without them would name the wrong "next" one.
 */
export function openPurchases(shop, menu) {
  const sm = obj(shop);
  if (!sm) return [];
  const out = [];
  const add = (name, cost, icon, color) => {
    if (name && cost > 0) out.push({ name, cost, icon, color });
  };
  for (const u of arr(sm.upgrades).map(normUpgrade)) {
    if (u.cost === null) continue;
    const next = u.level + 1;
    add(u.maxLevel > 1 && next >= 2 ? `${u.name} ${ROMAN[next] || next}` : u.name, u.cost, u.icon, u.color);
  }
  const mm = obj(menu);
  const chars = mm && Array.isArray(mm.characters) && mm.characters.length ? mm.characters : arr(sm.characters);
  for (const c of chars.map(normChar)) if (!c.owned && c.cost !== null) add(c.name, c.cost, 'ship', c.color);
  for (const w of arr(sm.weapons).map(normWeapon)) if (!w.owned && w.cost !== null) add(w.name, w.cost, w.icon, w.color);
  for (const a of arr(sm.abilities).map(normAbility)) if (a.cost !== null && !a.locked) add(t('{0} Stufe {1}', a.name, a.level + 1), a.cost, a.icon, a.color);
  const oc = normOverclock(sm.overclock, null);
  if (oc && oc.unlocked && oc.cost !== null) add(t('{0} Stufe {1}', oc.name || t('Kernboost'), oc.level + 1), oc.cost, oc.icon || 'turbo', oc.color || '#ff3df2');
  return out;
}

// A locked zone's lockText names the boss that opens it: 'Besiege OVERSEER' (meta/views, normZone –
// t('Besiege {0}'), English 'Defeat OVERSEER'); the prefix of the page's language finds the name.
const BEAT_PREFIX = t('Besiege {0}', '').trim();
/** The boss a lockText names ('Besiege OVERSEER' → 'OVERSEER'), '' when it names none. */
function beatBoss(lockText) {
  if (!BEAT_PREFIX || !lockText.startsWith(BEAT_PREFIX)) return '';
  const rest = lockText.slice(BEAT_PREFIX.length);
  return /^\s+\S/.test(rest) ? rest.replace(/^\s+/, '') : '';
}

/**
 * The results screen's "NÄCHSTES ZIEL" (2.0 Phase 6) from the models the UI already has:
 *   seen = { menu: MenuModel | null, shop: ShopModel | null, zonesOpened: Set } (ui.js; the models are
 *   from before the run, zonesOpened the zones runs opened since), reward = RunReward (balance,
 *   balanceBefore, zoneUnlocked), summary = the run summary, taken = texts already on the screen.
 * In this order:
 * 1. buy, missing 0: the balance pays for something – the cheapest of it and how many more
 *    ('Im Shop bezahlbar: Traktorstrahl und 14 weitere'); not when it is the only one and a header
 *    note names it already (meta/nearmiss 'Jetzt bezahlbar: …')
 * 2. zone: the first locked zone ('Besiege VOID-HERZ, um ION-STURM freizuschalten') when the run was
 *    played at the frontier (this zone's boss is the key; never for the daily)
 * 3. buy: the cheapest purchase out of reach ('Noch 1.240 Credits bis …') – unless a header note
 *    names it ('Noch 37 Credits bis …')
 * 4. zone, also away from the frontier
 * buy carries the share of the price reached (have) and reached before this result (before).
 * → null | { kind: 'zone', boss, zone, color, index }
 *        | { kind: 'buy', name, missing, more (further affordable ones), icon, color, have, before }
 */
export function runGoal(seen, reward, summary, taken) {
  const r = obj(reward);
  const s = obj(seen) || {};
  if (!r || r.duplicate === true || !Number.isFinite(Number(r.balance))) return null;
  const balance = int0(r.balance);
  const opened = new Set(s.zonesOpened instanceof Set ? s.zonesOpened : []);
  if (r.zoneUnlocked != null && Number.isFinite(Number(r.zoneUnlocked))) opened.add(Number(r.zoneUnlocked) | 0);
  const known = (text) => {
    for (const t of taken || []) if (typeof t === 'string' && text && t.includes(text)) return true;
    return false;
  };

  let zone = null;
  const mm = obj(s.menu);
  if (mm && Array.isArray(mm.zones)) {
    const z = mm.zones.map(normZone).find((x) => !x.unlocked && !opened.has(x.index));
    const boss = z ? beatBoss(z.lockText) : '';
    if (boss) zone = { kind: 'zone', boss, zone: z.name, color: z.pal.accent, index: z.index };
  }

  let ready = null; // the cheapest affordable purchase
  let count = 0;
  let next = null; // the cheapest one out of reach
  for (const p of openPurchases(s.shop, s.menu)) {
    if (p.cost <= balance) {
      count++;
      if (!ready || p.cost < ready.cost) ready = p;
    } else if (!next || p.cost < next.cost) next = p;
  }
  const before = r.balanceBefore != null && Number.isFinite(Number(r.balanceBefore)) ? Math.min(balance, int0(r.balanceBefore)) : balance;
  const buyGoal = (p, more) => ({
    kind: 'buy',
    name: p.name,
    missing: Math.max(0, p.cost - balance),
    more,
    icon: p.icon,
    color: safeColor(p.color) || '#ffd23f',
    have: clamp01(balance / p.cost),
    before: clamp01(before / p.cost),
  });
  if (ready && !(count === 1 && known(ready.name))) return buyGoal(ready, count - 1);
  const sum = obj(summary) || {};
  const frontier = zone && sum.daily !== true && Number.isFinite(Number(sum.zoneIndex)) && Number(sum.zoneIndex) >= zone.index - 1;
  if (zone && frontier) return zone;
  if (next && !known(next.name)) return buyGoal(next, 0);
  return zone;
}

// --- 2.1 mastery ------------------------------------------------------------------------------

const FRAMES = new Set(['bronze', 'silver', 'gold', 'master']);
const frameOf = (v) => (typeof v === 'string' && FRAMES.has(v) ? v : '');
const level0 = (v) => Math.min(99, int0(v));
const icon0 = (v, d) => (typeof v === 'string' && /^[A-Za-z0-9]{1,24}$/.test(v) ? v : d);

/** MenuModel.characters[i].mastery → null | { level, levelText, pct, max, frame, title, xpText }; no level text, no badge. */
export function normMasteryBadge(m) {
  const src = obj(m);
  if (!src) return null;
  const levelText = str(src.levelText);
  if (!levelText) return null;
  return {
    level: level0(src.level),
    levelText,
    pct: clamp01(num(src.pct)),
    max: src.max === true,
    frame: frameOf(src.frame),
    title: str(src.title),
    xpText: nbsp(str(src.xpText)),
  };
}

/**
 * Mastery part 2: a weapon's mark (mastery.weaponMasteryMark) → null | { level, mark: 'IV', max, title }.
 * Anything without a whole level ≥ 1 and a Roman numeral is no mark.
 */
export function normWeaponMark(m) {
  const src = obj(m);
  if (!src) return null;
  const level = level0(src.level);
  const mark = typeof src.mark === 'string' && /^[IVXLCDM]{1,8}$/.test(src.mark) ? src.mark : '';
  if (level < 1 || !mark) return null;
  return { level, mark, max: src.max === true, title: str(src.title) };
}

/** views.weaponMarksModel → { [weaponId]: mark } without a prototype (a card's id is looked up in it); junk → {}. */
export function normWeaponMarks(v) {
  const out = Object.create(null);
  const src = obj(v);
  if (!src) return out;
  let n = 0;
  for (const id of Object.keys(src)) {
    if (n >= 64 || !/^[A-Za-z0-9_-]{1,32}$/.test(id)) continue;
    const m = normWeaponMark(src[id]);
    if (m) {
      out[id] = m;
      n++;
    }
  }
  return out;
}

function normLadder(list) {
  return arr(list)
    .slice(0, 30)
    .map((s, i) => {
      const o = obj(s) || {};
      return {
        level: level0(o.level) || i + 1,
        roman: typeof o.roman === 'string' && /^[IVXLCDM]{1,12}$/.test(o.roman) ? o.roman : '',
        levelText: str(o.levelText),
        xpText: nbsp(str(o.xpText)),
        reached: o.reached === true,
        rewards: arr(o.rewards)
          .slice(0, 4)
          .map((r) => obj(r))
          .filter((r) => r && typeof r.text === 'string' && r.text)
          .map((r) => ({ kind: r.kind === 'badge' || r.kind === 'title' || r.kind === 'frame' || r.kind === 'trail' || r.kind === 'skin' ? r.kind : 'title', frame: frameOf(r.id), text: nbsp(r.text) })),
      };
    });
}

const TRAIL_IDS = ['pulse', 'flame', 'glitch', 'bolt', 'prism'];

/** views.masteryModel's runner.trails → [{ id, name, on }]: known styles with a name, one of them on at most. */
export function normTrailChoices(list) {
  let on = false;
  const out = [];
  for (const raw of arr(list).slice(0, 8)) {
    const o = obj(raw);
    if (!o || TRAIL_IDS.indexOf(o.id) < 0 || out.some((x) => x.id === o.id)) continue;
    const name = str(o.name);
    if (!name) continue;
    const isOn = o.on === true && !on;
    if (isOn) on = true;
    out.push({ id: o.id, name, on: isOn });
  }
  return out;
}

function normMasteryEntry(e, i, kind) {
  const o = obj(e) || {};
  const state = o.state === 'locked' || o.state === 'empty' ? o.state : 'active';
  const runner = kind === 'runner';
  return {
    id: str(o.id, kind + i),
    kind,
    name: str(o.name, str(o.id, '?')),
    color: safeColor(o.color) || '#3ef6ff',
    icon: icon0(o.icon, runner ? 'ship' : 'fallback'),
    owned: o.owned === true,
    state,
    note: nbsp(str(o.note)),
    level: level0(o.level),
    max: o.max === true,
    levelText: str(o.levelText),
    title: str(o.title),
    frame: runner ? frameOf(o.frame) : '',
    // part 2: the unlocked trail styles ([{ id, name, on }]); at most one is on
    trails: runner ? normTrailChoices(o.trails) : [],
    xpText: nbsp(str(o.xpText)),
    pct: clamp01(num(o.pct)),
    ladder: normLadder(o.ladder),
  };
}

/** views.masteryModel → { runners: [Entry], weapons: [Entry], goals: [{ id, title, text, desc, have, total, done, pct }] }. */
export function normMastery(v) {
  const src = obj(v) || {};
  return {
    runners: arr(src.runners).slice(0, 12).map((e, i) => normMasteryEntry(e, i, 'runner')),
    weapons: arr(src.weapons).slice(0, 24).map((e, i) => normMasteryEntry(e, i, 'weapon')),
    goals: arr(src.goals)
      .slice(0, 6)
      .map((g, i) => {
        const o = obj(g) || {};
        const total = int0(o.total);
        const have = Math.min(total, int0(o.have));
        return {
          id: str(o.id, 'g' + i),
          title: str(o.title),
          skin: str(o.skin), // mastery part 2: the goal's master skin ('' without one)
          text: nbsp(str(o.text)),
          desc: nbsp(str(o.desc)),
          have,
          total,
          done: total > 0 && have >= total && o.done !== false,
          pct: total > 0 ? have / total : 0,
        };
      })
      .filter((g) => g.title),
  };
}

/** views.masteryRunModel → null | { runner: null | { id, name, color, gainText, levelText, levelUp, title, pct, xpText }, weapons: [{ id, name, icon, color, gainText, levelText, levelUp }], levelUps } */
export function normMasteryRun(v) {
  const src = obj(v);
  if (!src) return null;
  const r = obj(src.runner);
  const runner =
    r && int0(r.gain) > 0
      ? {
          id: str(r.id, 'runner'),
          name: str(r.name, str(r.id, '?')),
          color: safeColor(r.color) || '#3ef6ff',
          gainText: nbsp(str(r.gainText, t('+{0} XP', group(int0(r.gain))))),
          levelText: str(r.levelText),
          levelUp: r.levelUp === true,
          title: str(r.title),
          pct: clamp01(num(r.pct)),
          xpText: nbsp(str(r.xpText)),
        }
      : null;
  const weapons = arr(src.weapons)
    .slice(0, 8)
    .map((w) => obj(w))
    .filter((w) => w && int0(w.gain) > 0)
    .map((w, i) => ({
      id: str(w.id, 'w' + i),
      name: str(w.name, str(w.id, '?')),
      icon: icon0(w.icon, 'fallback'),
      color: safeColor(w.color) || '#3ef6ff',
      gainText: nbsp(str(w.gainText, t('+{0} XP', group(int0(w.gain))))),
      levelText: str(w.levelText),
      levelUp: w.levelUp === true,
    }));
  if (!runner && !weapons.length) return null;
  const levelUps = arr(src.levelUps).filter((u) => obj(u) && int0(u.level) > 0).length;
  return { runner, weapons, levelUps };
}

// --- 2.2 relics -------------------------------------------------------------------------------
// PLAN-2.2.md §2: the menu's RELIKT field, the picker sheet (screens/relics.js) and the results mark. A relic id ends
// up in data-relic attributes and in the onPick callback, so only plain ids pass.

const RELIC_NONE_ICON = 'close';
const RELIC_NONE_COLOR = '#8a96b8';

/** A relic id ('glass', 'solo', …) or null: a letter first, then at most 31 letters, digits, '_' or '-'. */
export function relicId(v) {
  return typeof v === 'string' && /^[A-Za-z][A-Za-z0-9_-]{0,31}$/.test(v) ? v : null;
}

/** relics.relicMark / views.relicMarkModel / RunReward.relicsUnlocked[i] → null | { id, name, icon, color }. */
export function normRelicMark(v) {
  const src = obj(v);
  const id = src ? relicId(src.id) : null;
  if (!id) return null;
  return { id, name: str(src.name, id), icon: icon0(src.icon, 'trophy'), color: safeColor(src.color) || '#3ef6ff' };
}

/**
 * MenuModel.relic → null (the field stays hidden) | { id: relicId | null, name, icon, color, note }. id null or ''
 * is the field without a relic ('Kein Relikt'); a missing or unusable id hides the field.
 */
export function normRelicField(v) {
  const src = obj(v);
  if (!src || !has(src, 'id')) return null;
  if (src.id === null || src.id === '') {
    return {
      id: null,
      name: str(src.name, t('Kein Relikt')),
      icon: icon0(src.icon, RELIC_NONE_ICON),
      color: safeColor(src.color) || RELIC_NONE_COLOR,
      note: nbsp(str(src.note)),
    };
  }
  const mark = normRelicMark(src);
  return mark ? { ...mark, note: nbsp(str(src.note)) } : null;
}

/**
 * views.relicsModel → { selected: relicId | null, rows: [Row], info: [string] } for the picker. rows[0] is always
 * the row without a relic; relic rows need a usable, unique id; only `unlocked: true` rows can be picked, and at most
 * one row is selected – an unlocked one, or the row without a relic.
 */
export function normRelics(v) {
  const src = obj(v) || {};
  const list = arr(src.rows).slice(0, 16).map(obj).filter(Boolean);
  const blank = list.find((r) => r.id === null || r.id === '') || {};
  const rows = [
    {
      id: null,
      name: str(blank.name, t('Kein Relikt')),
      desc: nbsp(str(blank.desc)),
      icon: icon0(blank.icon, RELIC_NONE_ICON),
      color: safeColor(blank.color) || RELIC_NONE_COLOR,
      unlocked: true,
      selected: false,
    },
  ];
  for (const r of list) {
    const mark = normRelicMark(r);
    if (!mark || rows.some((x) => x.id === mark.id)) continue;
    rows.push({
      ...mark,
      bad: nbsp(str(r.bad)),
      good: nbsp(str(r.good)),
      unlocked: r.unlocked === true,
      selected: false,
      lockText: str(r.lockText, t('Gesperrt')),
      lockDesc: nbsp(str(r.lockDesc)),
      goal: nbsp(str(r.goal)),
      won: r.won === true,
      rewardText: str(r.rewardText),
      note: nbsp(str(r.note)),
    });
  }
  const pickable = (id) => id !== null && rows.some((x) => x.unlocked && x.id === id);
  // the model's own `selected` decides; the row flags only stand in when it is missing
  const flagged = list.find((r) => r.selected === true && pickable(relicId(r.id)));
  const want = has(src, 'selected') ? relicId(src.selected) : flagged ? relicId(flagged.id) : null;
  const selected = pickable(want) ? want : null;
  for (const row of rows) row.selected = row.id === selected;
  const info = arr(src.info)
    .filter((s) => typeof s === 'string' && s)
    .slice(0, 4)
    .map(nbsp);
  return { selected, rows, info };
}

// --- 2.2 C weekly challenge ---------------------------------------------------------------------
// PLAN-2.2.md §3 C: the WOCHE tab of the DAILY window (screens/daily.js), the weekly card of the results, the DAILY
// tile's dot. The meta layer builds the models (views.weeklyModel / weeklyResultModel / menuModel().weekly); a week
// key and a mutator id end up in attributes, so only plain ones pass.

const WEEK_TIERS = 3; // CONFIG.weekly.tiers – positional, the profile stores the highest tier paid (0–3)

/** A Monday key 'YYYY-MM-DD' (meta/weekplan.js isWeekKey checks the weekday; the UI only needs the form) or null. */
export function weekKey(v) {
  return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null;
}

const tier0 = (v) => Math.min(WEEK_TIERS, int0(v));

/** MenuModel.weekly → null | { played, tier }. */
export function normWeeklyMenu(v) {
  const src = obj(v);
  return src ? { played: src.played === true, tier: tier0(src.tier) } : null;
}

/** WeeklyModel.mutators[i] → null | { id, name, desc, icon, color }. */
function normMutator(v) {
  const src = obj(v);
  const id = src ? relicId(src.id) : null; // the same plain-id rule as the relics
  if (!id) return null;
  return { id, name: str(src.name, id.toUpperCase()), desc: nbsp(str(src.desc)), icon: icon0(src.icon, 'star'), color: safeColor(src.color) || '#3ef6ff' };
}

/**
 * views.weeklyModel → null | the DAILY window's WOCHE tab: everything normDaily reads (runner, zone, countdown, the
 * week's own board, best, played) plus { week, title, mutators: [Mutator] (1–2, each id once), tiers: [{ tier,
 * goalText, rewardText, credits, passXp, done }], runs, tier (paid this week, 0–3), rulesText }. null without a week
 * key: the window then shows the daily alone, exactly as before 2.2.
 */
export function normWeekly(m, lookups) {
  const src = obj(m);
  const week = src ? weekKey(src.week) : null;
  if (!week) return null;
  const base = normDaily({ ...src, day: week, rewardAvailable: false, tries: null }, lookups);
  const mutators = arr(src.mutators)
    .slice(0, 4)
    .map(normMutator)
    .filter((x, i, all) => x && all.findIndex((y) => y && y.id === x.id) === i);
  const tier = tier0(src.tier);
  const tiers = arr(src.tiers)
    .slice(0, WEEK_TIERS)
    .map((x, i) => {
      const o = obj(x) || {};
      const n = i + 1;
      return {
        tier: n,
        goalText: nbsp(str(o.goalText)),
        credits: int0(o.credits),
        passXp: int0(o.passXp),
        rewardText: nbsp(str(o.rewardText)),
        done: o.done === true || n <= tier,
      };
    });
  return {
    ...base,
    week,
    title: str(src.title, t('WOCHE')),
    mutators,
    tiers,
    runs: int0(src.runs),
    tier,
    rulesText: nbsp(str(src.rulesText)),
    reward: null,
  };
}

/**
 * views.weeklyResultModel(reward.weekly) → null | the results' weekly card: { week, score, best, isBest, rank,
 * tierBefore, tier, tiers: [{ tier, goalText, statusText, done, paidNow, earlier }], reward: null | { credits, passXp,
 * text } }. A tier paid by an earlier run of the week says „schon erhalten" (the model's statusText).
 */
export function normWeeklyResult(v) {
  const src = obj(v);
  const week = src ? weekKey(src.week) : null;
  if (!week) return null;
  const before = tier0(src.tierBefore);
  const tier = Math.max(before, tier0(src.tier));
  const tiers = arr(src.tiers)
    .slice(0, WEEK_TIERS)
    .map((x, i) => {
      const o = obj(x) || {};
      const n = i + 1;
      const paidNow = o.paidNow === true && n > before;
      return {
        tier: n,
        goalText: nbsp(str(o.goalText)),
        statusText: nbsp(str(o.statusText, '–')),
        done: o.done === true || n <= tier,
        paidNow,
        earlier: !paidNow && (o.earlier === true || n <= before),
      };
    });
  const rw = obj(src.reward);
  return {
    week,
    score: int0(src.score),
    best: int0(src.best),
    isBest: src.isBest === true,
    rank: int0(src.rank),
    tierBefore: before,
    tier,
    tiers,
    reward: rw && (int0(rw.credits) > 0 || int0(rw.passXp) > 0) ? { credits: int0(rw.credits), passXp: int0(rw.passXp), text: nbsp(str(rw.text)) } : null,
  };
}

// --- 2.2 A DER ABGRUND ----------------------------------------------------------------------------
// PLAN-2.2.md §1, A-BAUPLAN §7: the menu's tile (menuModel().abyss), the results' abyss card (views.abyssResultModel of
// reward.abyss), the pause line (main.js pauseOptions().abyss) and the rows of the ranking's ABGRUND board (main.js:
// entries[i].abyss / me.abyss from ranking.abyssScoreParts). The meta layer builds them; the shapes are the interface
// of A2-SCHNITTSTELLE.md. A depth is a whole number ≥ 1 (else: no model), capped for the layout like the profile caps
// it (meta/abyss.js ABYSS_BEST_MAX, ABYSS_TIME_MAX).

const ABYSS_DEPTH_MAX = 999;
const ABYSS_TIME_MAX = 86400; // s
const ABYSS_FRAMES = new Set(['bronze', 'silver', 'gold', 'master']); // CONFIG.abyss.frames: the mastery frames
const abyssFrame0 = (v) => (typeof v === 'string' && ABYSS_FRAMES.has(v) ? v : '');
const abyssDepth = (v) => (typeof v === 'number' && Number.isInteger(v) && v >= 1 ? Math.min(ABYSS_DEPTH_MAX, v) : null);
const abyssDepth0 = (v) => Math.min(ABYSS_DEPTH_MAX, int0(v));
const abyssTime0 = (v) => Math.min(ABYSS_TIME_MAX, int0(v));

/**
 * MenuModel.abyss → null (the abyss is closed: no tile) | { selected, best, time, timeText, frame, title, isNew, next,
 * name, desc, bestText, nextText, pal: { accent, accent2 } }.
 */
export function normAbyssMenu(v) {
  const src = obj(v);
  if (!src) return null;
  const pal = obj(src.palette) || {};
  return {
    selected: src.selected === true,
    best: abyssDepth0(src.best),
    time: abyssTime0(src.time),
    timeText: str(src.timeText),
    frame: abyssFrame0(src.frame),
    title: str(src.title),
    isNew: src.isNew === true,
    next: abyssDepth(src.next),
    name: str(src.name, t('DER ABGRUND')),
    desc: nbsp(str(src.desc)),
    bestText: nbsp(str(src.bestText)),
    nextText: nbsp(str(src.nextText)),
    pal: { accent: safeColor(pal.accent) || '#b06bff', accent2: safeColor(pal.accent2) || '#c6ff4d' },
  };
}

const ABYSS_VIOLET = '#b06bff'; // CONFIG.abyss.zone's accent

/**
 * 2.3 A: the colour of depth `depth`'s block – CONFIG.abyss.look.blocks, one per block of CONFIG.abyss.block depths, the
 * last for every deeper one (the abyss violet without a config). The HUD's depth gauge and the results card; the
 * renderer has the same rule (render/renderer.js abyssBlockColor – tests/abyss-look.test.mjs compares them). Only a
 * plain colour passes: it goes into a style attribute.
 */
export function abyssDepthColor(depth) {
  const cfg = getConfig();
  const A = obj(cfg && cfg.abyss);
  const list = A && obj(A.look) && Array.isArray(A.look.blocks) ? A.look.blocks : null;
  if (!list || list.length === 0) return ABYSS_VIOLET;
  const size = Number.isInteger(A.block) && A.block >= 1 ? A.block : 5;
  const d = Number.isInteger(depth) && depth >= 1 ? depth : 1;
  return safeColor(list[Math.min(Math.ceil(d / size), list.length) - 1]) || ABYSS_VIOLET;
}

/**
 * views.abyssResultModel(reward.abyss) → null (no card: no model, no valid depth – reward.abyss is null for a marked run
 * with a broken depth and for a run booked before) | the card: { depth, color (2.3 A: its block's, abyssDepthColor),
 * depthText, time, timeText, exited, headline, best (≥ depth), bestText, prevBest, isBest, isBestText, frame, frameText,
 * title, titleText, next (> best | null), nextText, 2.3: wage (whole ≥ 0), wageText ('Lohn 450 · 2 Pakte +40 %'), pacts
 * ([{ id, name, icon, color }]: the pacts' marks, plain ids and colours only) }.
 */
export function normAbyssResult(v) {
  const src = obj(v);
  const depth = src ? abyssDepth(src.depth) : null;
  if (depth === null) return null;
  const best = Math.max(depth, abyssDepth0(src.best));
  const isBest = src.isBest === true;
  const next = abyssDepth(src.next);
  const hasNext = next !== null && next > best;
  return {
    depth,
    color: abyssDepthColor(depth), // 2.3 A: the card in its block's colour
    depthText: str(src.depthText),
    time: abyssTime0(src.time),
    timeText: str(src.timeText),
    exited: src.exited === true,
    headline: nbsp(str(src.headline)),
    best,
    bestText: nbsp(str(src.bestText)),
    prevBest: abyssDepth0(src.prevBest),
    isBest,
    isBestText: isBest ? nbsp(str(src.isBestText)) : '',
    frame: abyssFrame0(src.frame),
    frameText: nbsp(str(src.frameText)),
    title: str(src.title),
    titleText: nbsp(str(src.titleText)),
    next: hasNext ? next : null,
    nextText: hasNext ? nbsp(str(src.nextText)) : '',
    wage: int0(src.wage),
    wageText: nbsp(str(src.wageText)),
    pacts: pactMarks0(src.pacts),
  };
}

/**
 * 2.3 D: the pact ids the loaded config knows (CONFIG.abyss.pacts.order, each with its entry) – null without a config
 * or its pact list: then the shape of an id is all there is to check.
 */
function pactIds() {
  const cfg = getConfig();
  const A = obj(cfg && cfg.abyss);
  const P = obj(A && A.pacts);
  return P && Array.isArray(P.order) ? P.order.filter((id) => relicId(id) !== null && obj(P[id]) !== null) : null;
}

/**
 * 2.3 D: a list of pact marks → [{ id, name, icon, color }] – plain ids (relicId's rule) the config knows (pactIds),
 * each once, at most 8.
 */
function pactMarks0(v) {
  const out = [];
  if (!Array.isArray(v)) return out;
  const known = pactIds();
  for (const m of v) {
    const src = obj(m);
    const id = src ? relicId(src.id) : null;
    if (!id || (known !== null && !known.includes(id)) || out.some((x) => x.id === id) || out.length >= 8) continue;
    out.push({ id, name: str(src.name, id), icon: icon0(src.icon, 'skull'), color: safeColor(src.color) || '#ff3b5c' });
  }
  return out;
}

/**
 * pauseOptions().abyss (main.js) → null | { depth, warden (the depth boss is due or alive), best (before this run), 2.3:
 * wageText ('Lohn 175 · 1 Pakt +20 %': the wage so far, '' without), pacts (the pacts' marks) }.
 */
export function normAbyssPause(v) {
  const src = obj(v);
  const depth = src ? abyssDepth(src.depth) : null;
  return depth === null ? null : { depth, warden: src.warden === true, best: abyssDepth0(src.best), wageText: nbsp(str(src.wageText)), pacts: pactMarks0(src.pacts) };
}

/**
 * 2.3 D: the pact dialog's model (main.js pactModel) → null (no dialog: no valid card) | { kicker, title, note, cards:
 * [{ id, name, bad, good, wage ('+20 % Lohn'), icon, color }] (1–3: plain ids the config knows, each once), noneText
 * ('Kein Pakt'), wageText (the wage so far, '' without), taken: [marks] (the pacts already taken) }.
 */
export function normPact(v) {
  const src = obj(v);
  if (!src || !Array.isArray(src.cards)) return null;
  const known = pactIds();
  const cards = [];
  for (const c of src.cards) {
    const o = obj(c);
    const id = o ? relicId(o.id) : null;
    // a pact the config does not know could not be taken (sim.choosePact refuses it): no card for it
    if (!id || (known !== null && !known.includes(id)) || cards.some((x) => x.id === id) || cards.length >= 3) continue;
    cards.push({ id, name: nbsp(str(o.name, id)), bad: nbsp(str(o.bad)), good: nbsp(str(o.good)), wage: nbsp(str(o.wage)), icon: icon0(o.icon, 'skull'), color: safeColor(o.color) || '#ff3b5c' });
  }
  if (cards.length === 0) return null;
  return {
    kicker: nbsp(str(src.kicker)),
    title: nbsp(str(src.title)),
    note: nbsp(str(src.note)),
    cards,
    noneText: nbsp(str(src.noneText)),
    wageText: nbsp(str(src.wageText)),
    taken: pactMarks0(src.taken),
  };
}

/** A row of the ABGRUND board (entries[i].abyss, me.abyss: main.js) → null | { depth, time, timeText, frame }. */
export function normAbyssRow(v) {
  const src = obj(v);
  const depth = src ? abyssDepth(src.depth) : null;
  if (depth === null) return null;
  const time = abyssTime0(src.time);
  // 2.2 A (lead, browser check): 'm:ss' like the tile and the results card ("Tiefe 1 · 0:07", not "00:07") – every
  // time outside the live HUD timer uses fmtDur (ARCHITECTURE §14.1)
  return { depth, time, timeText: fmtDur(time), frame: abyssFrame0(src.frame) };
}
