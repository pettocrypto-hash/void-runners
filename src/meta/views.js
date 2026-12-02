// Display models for the menu, shop and portal screens (ARCHITECTURE §13.4, §14.5). Pure, no DOM,
// never mutates the profile: the UI renders them as they are. Number fields stay numbers (count-ups,
// comparisons); everything that is shown as text also comes pre-formatted in German: `…Text`
// companions ('1.234', 'MAX', '4:12', countdowns '3:12 h') and the composed labels effectNow /
// effectNext ('+16 % max. HP', '+0,4 HP/s', '-8 % Abklingzeit', '+1× Neu mischen', '50 Credits/h'),
// heatInfo.label ('Credits ×1,75 · Gegner +45 %') and lockText ('Besiege OVERSEER').
//
//   menuModel(profile, now?) → MenuModel  (now missing: profile.lastSeenAt, so stage-2 callers work)
//   shopModel(profile, products?, now?) → ShopModel   products = PurchaseService.getProducts() (store
//                                 prices); now (default profile.lastSeenAt) = the pass season shown
//   portalModel(world, profile?) → PortalModel
//   dailyModel(profile, now) → DailyModel · missionsModel(profile, now) → { list, swapsLeft, … }
//   loginModel(profile, now) = login.loginStatus
//   upgradeEffectText(id, level) → string ('–' at level 0; the mining rig shows its rate at every
//                                 level: '30 Credits/h')
//   overclockEffectText(level) → string   Kernboost in total: '+24 % Schaden' ('–' at level 0)
//   abilityEffects(id, level) → [string]  2.0 Phase 5: level → level + 1 ('Abklingzeit 14 s → 12,9 s',
//                                 'Schaden +20 %' / 'Schaden +20 % → +40 %'); at max the values of
//                                 that level ('Abklingzeit 9,5 s', 'Schaden +80 %'); [] for an unknown id
//   heatLabel(heat) → string     short, for the menu chip: 'Credits ×1,75 · Gegner +45 %' (at 360 px
//                                 the chip has room for about 200 px – the full list does not fit)
//   heatDetail(heat) → string    everything heat does: 'Gegner: +45 % Anzahl, +36 % HP, +9 % Tempo,
//                                 +15 % Schaden · Credits ×1,75' (tooltip, aria-label, info line)
//   heatStep(from, to) → HeatStep | null   what a heat change does (null when nothing changes):
//     { from, to, enemiesPct, hpPct, speedPct, dmgPct, creditsPct (differences of heatInfo, whole %),
//       riskText 'Gegner: +15 % Anzahl, +12 % HP, +3 % Tempo, +5 % Schaden' (the enemy side – a rise
//       is risk, style it amber, not as a gain), rewardText 'Credits +25 %', text (both, ' · ') }
//   nextThreat(world) → null | { kind: 'mini' | 'zone', name, inSeconds }
//   characterBars() → { [id]: { hp, speed, power } } (0..1, formula below)
//   fmtInt(n) '1.234' · fmtNum(n, maxDecimals = 1) '0,4' · fmtSigned(n, d = 1) '+0,4' / '-8'
//   fmtPct(share, d = 1) '16 %' · fmtMul(x) '×1,75' · fmtTime(s) '4:12'
//
// MenuModel = { credits, creditsText, heat, bestHeat,
//   heatInfo: { creditsMul, enemiesPct, hpPct, speedPct, dmgPct, label, detail },
//   character: { id, name, title, desc, color }, characters: [Character],
//   zone: { index, name, palette, bossName },
//   zones: [{ index, name, palette, unlocked, selected, cleared, bossName,
//             lockText (null when unlocked), best: { time, credits, timeText, creditsText } }],
//   shopBadge (purchases affordable right now: countAffordable + 2.0 ability levels
//              (countAffordableAbilities), skins excluded), version,
//   // stage 3
//   daily: { title, day, characterId, characterName, characterColor, zoneIndex, zoneName, zoneColor,
//            endsInMs, endsInText, best, bestText, played, attempts, rewardAvailable, rewardText },
//   login: { claimable, dayInCycle },
//   missions: { done, total, badge (open missions of a day not looked at yet) },
//   mining: { amount, amountText, pct, full, rate, rateText, capacity, capacityText, fullInMs,
//             fullInText ('voll in 3:12 h' | 'Speicher voll'), paused },
//   pass: { season, tier, maxTier, pct, claimable (rewards to collect), premium, maxed,
//           theme: { index, name } (stage 4: the season's skin theme, e.g. 'Tiefsee') },
//   collectionPct, collectionBadge (entries unlocked since the book was last opened),
//   achievements: { unlocked, total, badge (unlocked since the list was last opened) },
//   offer: null | { id: 'starter', name, desc, price } }   the one-time starter pack offer
// DailyModel = { title, day, seed, endsInMs, endsInText,
//   character: { id, name, title, color, borrowed (not owned: lent for the day) },
//   zone: { index, name, palette, bossName, borrowed (not unlocked) },
//   board: [{ rank, score, scoreText, time, timeText, kills, killsText, level, extracted, characterId,
//             characterName, at, name }] (today's own attempts, best first),
//   best, bestText, played, attempts, rewardAvailable (the day's reward still to win),
//   reward: { credits, passXp, text }, rules: [{ key, label, text }] (points per kill / second …),
//   rulesText ('Heat 0 · ohne Shop-Boni · geliehener Runner') }
// MissionsModel = { day, list: missions.missionView(…), swapsLeft, done, total, resetInMs, resetInText }
// Character = { id, name, title, desc, color, owned, selected, cost, costText, affordable,
//   missing (credits still needed; 0 when owned or affordable), missingText,
//   startWeapon: { id, name, icon, color }, bars: { hp, speed, power } }
// ShopModel = { credits, creditsText,
//   upgrades: [{ id, name, desc, icon, color, level, maxLevel, cost (null = MAX), costText ('MAX'),
//                affordable, missing, missingText, effectNow ('–' at level 0), effectNext (null at MAX) }],
//   characters: [Character],
//   weapons: [{ id, name, desc, icon, color, owned, cost, costText, affordable, missing, missingText,
//               evolution: { id, name, icon, color, requires: { id, name, icon } } }],
//   abilities: [{ id, name, short, desc, color, icon, level (1..max), maxLevel, cost (next level; null =
//                 MAX), costText ('MAX'), affordable, missing, missingText, effects: abilityEffects(id,
//                 level) }]   2.0 Phase 5, CONFIG.abilities.order; buy: onBuy('ability', id)
//   skins: cosmetics.skinsView(profile) [{ id, name, desc, color, trail, owned, selected, source,
//          sourceText, cost, costText, affordable, missing, missingText }],
//   premium: [{ id, name, desc, price, type, owned, ownedText, restorable,
//               season, endsAt, endsInMs, validText, lateText }],   CONFIG.products
//          (price from `products` when given), owned from profile.purchases (pass: the current
//          season), restorable = the store knows it but this profile has not got it; the pass is
//          sold per season, so its entry says which one, its skin theme and how long it runs (null
//          for the others): validText 'Saison 2 „Tiefsee“ · noch 26 Tage' (countdown format, a
//          static fact; main.js hands it to the purchase dialog as its note),
//          lateText (not owned, the last 3 days of the season, else null) 'Gilt nur bis
//          Saisonende: schaltet 3 Premium-Belohnungen der erreichten Stufen frei – Saison 2
//          braucht einen neuen Pass.' – show both in the shop row and the purchase dialog
//   overclock: null | { id: 'overclock', name 'Kernboost', desc, icon 'turbo', color, unlocked,
//               level, maxLevel, cost (next level; null = MAX), costText, affordable (unlocked and
//               enough credits), missing, missingText, totalText '+24 % Schaden' ('–' at 0),
//               nextText '+26 % Schaden' (null at MAX), needText 'Alle Upgrades auf Max: 12/16'
//               (null once unlocked), upgradesMaxed, upgradesTotal } }   stage 4, buy: onBuy('overclock')
// PortalModel = { credits, creditsText, keepExtract, keepExtractText, keepDeath, keepDeathText,
//   retentionPct (whole %, e.g. 35), heat, heatAfterExtract, heatAfterDeath, time, final, index,
//   daily, nextThreat, heatStep }
//   keepDeath = ⌊credits × round(world.retention × 100) / 100⌋ (whole percent, the formula of
//   getRunSummary; without world.retention: CONFIG.run.deathRetention + meta bonus, capped);
//   heat = the profile's heat (daily: the run's,
//   unchanged by either choice); nextThreat = the next mini-boss or zone boss due within the next
//   60 s of sim time (world.nextMiniBossAt – null = none, missing = config schedule – and
//   CONFIG.bosses.zoneAt unless world.zoneBossDone / bossKilled), else null; heatStep =
//   heatStep(heat, heatAfterExtract): what extracting costs the next runs (null: daily / max heat).
//
// Character bars are computed from CONFIG.characters[id].mods only (start weapons don't compare):
//   hp    = max HP / (1 − armor / 12)       armor measured against a typical 12-damage hit
//   speed = move speed
//   power = damage / cooldown × √area × (1 + crit × (critMult − 1)) × (1 + 0.25 × amount)
// Each axis is divided by the best character on that axis and squared (10 % less → about 19 %
// shorter bar, so the roles read at a glance), floored at 0.12, rounded to 0.01. Today (hp / speed /
// power): VEX 0.35 / 1 / 0.72 · NOVA 0.26 / 0.83 / 0.87 · KRAIT 1 / 0.75 / 1.
import { CONFIG } from '../config.js';
import { NUM } from '../core/i18n.js';
import { DAY_MS, formatCountdown, msUntilNextDay } from '../core/time.js';
import { achievementCounts } from './achievements.js';
import { passView } from './battlepass.js';
import { collectionCount, collectionPct } from './collection.js';
import { skinsView } from './cosmetics.js';
import { dailyBest, dailyBoard, dailyInfo, dailyRewardDue, dailyScore } from './daily.js';
import { loginStatus } from './login.js';
import { miningRate, miningStatus } from './mining.js';
import { missionView, missionsDay, swapsLeft } from './missions.js';
import { boostInfo, defaultProfile } from './profile.js';
import { heatInfo, nextHeat } from './progression.js';
import { offerDue } from './rewards.js';
import {
  abilityCost,
  abilityIds,
  abilityLevel,
  abilityMaxLevel,
  arsenalWeaponIds,
  abilityUnlocked,
  abilityUnlockText,
  characterCost,
  computeMetaBonuses,
  countAffordable,
  countAffordableAbilities,
  creditsOf,
  deathRetention,
  overclockCost,
  overclockLevel,
  overclockMaxLevel,
  overclockUnlocked,
  ownsCharacter,
  ownsWeapon,
  selectedCharacterId,
  selectedZoneIndex,
  upgradeCost,
  upgradeLevel,
  upgradeMaxLevel,
  upgradesMaxed,
  weaponCost,
  zonesUnlockedOf,
} from './shop.js';

const THREAT_WINDOW = 60; // s – "NOCH EINE MINUTE?"
const BAR_MIN = 0.12;
const TYPICAL_HIT = 12;
const DASH = '–';

const STAT_LABELS = {
  maxHp: 'max. HP',
  damage: 'Schaden',
  moveSpeed: 'Tempo',
  cooldown: 'Abklingzeit',
  magnet: 'Sammelradius',
  area: 'Fläche',
  xpGain: 'XP',
  creditGain: 'Credits',
  luck: 'Glück',
  armor: 'Panzerung',
  regen: 'HP/s',
  crit: 'Krit-Chance',
  critMult: 'Krit-Schaden',
  projSpeed: 'Geschosstempo',
  duration: 'Reichweite',
  amount: 'Projektile',
  knockback: 'Rückstoß',
  // 2.0 Phase 6 (Spezialkern, Blitzableiter, Bossbrecher): '-8 % Spezial-Abklingzeit'
  abilityCooldown: 'Spezial-Abklingzeit',
  hazardDamage: 'Blitz- und Minenschaden',
  bossDamage: 'Bossschaden',
};
// `add` on these stats is a share (×1 multipliers, crit chance) → shown as percent.
const ADD_AS_PCT = new Set(['damage', 'cooldown', 'area', 'projSpeed', 'duration', 'crit', 'critMult', 'xpGain', 'creditGain', 'luck', 'knockback']);

const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const finite = (v) => typeof v === 'number' && Number.isFinite(v);

function isObj(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function heatOf(v) {
  const n = Math.floor(Number(v));
  const max = Math.floor(Number(CONFIG.heat.max)) || 0;
  return Number.isFinite(n) ? Math.max(0, Math.min(max, n)) : 0;
}

// ---------------------------------------------------------------------------------------------
// number formatting in the page's language (core/i18n.js NUM: German "1.234,5", English "1,234.5")

function group(digits) {
  let out = '';
  for (let i = 0; i < digits.length; i++) {
    if (i > 0 && (digits.length - i) % 3 === 0) out += NUM.thousands;
    out += digits[i];
  }
  return out;
}

/** 1234.5 → '1.234,5'; at most `maxDecimals` decimals, trailing zeros dropped. */
export function fmtNum(n, maxDecimals = 1) {
  const v = Number(n);
  if (!Number.isFinite(v)) return '0';
  const d = Math.max(0, Math.min(6, Math.floor(maxDecimals) || 0));
  const f = 10 ** d;
  const r = Math.round(Math.abs(v) * f);
  const whole = Math.floor(r / f);
  const dec = d > 0 ? String(r - whole * f).padStart(d, '0').replace(/0+$/, '') : '';
  return (v < 0 && r > 0 ? '-' : '') + group(String(whole)) + (dec ? NUM.decimal + dec : '');
}

/** Whole number with thousands dots: 12345 → '12.345'. */
export function fmtInt(n) {
  return fmtNum(Math.trunc(Number(n) || 0), 0);
}

/** Always signed: 0.4 → '+0,4', -8 → '-8', 0 → '+0'. */
export function fmtSigned(n, d = 1) {
  const s = fmtNum(n, d);
  return s[0] === '-' ? s : '+' + s;
}

/** Share → percent: 0.16 → '16 %', 0.355 → '35,5 %'. */
export function fmtPct(share, d = 1) {
  return fmtNum(Number(share) * 100, d) + NUM.pct;
}

/** Multiplier: 1.75 → '×1,75', 2 → '×2'. */
export function fmtMul(x) {
  return '×' + fmtNum(x, 2);
}

/** Seconds → 'm:ss' (floored: a best time of 4:11.9 shows 4:11). */
export function fmtTime(s) {
  const t = Math.max(0, Math.floor(Number(s) || 0));
  const sec = t % 60;
  return Math.floor(t / 60) + ':' + (sec < 10 ? '0' : '') + sec;
}

export function heatLabel(heat) {
  const info = heatInfo(heat);
  return 'Credits ' + fmtMul(info.creditsMul) + ' · Gegner ' + fmtSigned(info.enemiesPct, 0) + ' %';
}

/** Enemy side of a heat level or step (whole %): 'Gegner: +45 % Anzahl, +36 % HP, +9 % Tempo, +15 % Schaden'. */
function heatRiskText(enemiesPct, hpPct, speedPct, dmgPct) {
  const p = (v) => fmtSigned(v, 0) + ' %';
  return 'Gegner: ' + p(enemiesPct) + ' Anzahl, ' + p(hpPct) + ' HP, ' + p(speedPct) + ' Tempo, ' + p(dmgPct) + ' Schaden';
}

export function heatDetail(heat) {
  const info = heatInfo(heat);
  return heatRiskText(info.enemiesPct, info.hpPct, info.speedPct, info.dmgPct) + ' · Credits ' + fmtMul(info.creditsMul);
}

export function heatStep(from, to) {
  const a = heatOf(from);
  const b = heatOf(to);
  if (a === b) return null;
  const x = heatInfo(a);
  const y = heatInfo(b);
  const enemiesPct = y.enemiesPct - x.enemiesPct;
  const hpPct = y.hpPct - x.hpPct;
  const speedPct = y.speedPct - x.speedPct;
  const dmgPct = y.dmgPct - x.dmgPct;
  const creditsPct = Math.round((y.creditsMul - x.creditsMul) * 100);
  const riskText = heatRiskText(enemiesPct, hpPct, speedPct, dmgPct);
  const rewardText = 'Credits ' + fmtSigned(creditsPct, 0) + ' %';
  return { from: a, to: b, enemiesPct, hpPct, speedPct, dmgPct, creditsPct, riskText, rewardText, text: riskText + ' · ' + rewardText };
}

// ---------------------------------------------------------------------------------------------
// shop texts

function statText(stat, value, isPct) {
  const label = STAT_LABELS[stat] || stat;
  if (isPct || ADD_AS_PCT.has(stat)) return fmtSigned(value * 100) + ' % ' + label;
  return fmtSigned(value) + ' ' + label;
}

/** Total effect of upgrade `id` at `level`: '+16 % max. HP', '35 % Credits bei Tod', '–' at 0. */
export function upgradeEffectText(id, level) {
  const def = typeof id === 'string' && hasOwn(CONFIG.shop.upgrades, id) ? CONFIG.shop.upgrades[id] : null;
  const n = Number(level);
  const l = Number.isFinite(n) ? Math.max(0, Math.min(upgradeMaxLevel(id), Math.floor(n))) : 0;
  if (!def) return DASH;
  const fx = isObj(def.effect) ? def.effect : {};
  // the mining bot already runs before the first level: its rate is the effect at every level
  if (finite(fx.mining)) return fmtInt(miningRate(l)) + ' Credits/h';
  if (l <= 0) return DASH;
  const parts = [];
  const mods = isObj(def.mods) ? def.mods : {};
  if (isObj(mods.add)) for (const k in mods.add) if (finite(mods.add[k])) parts.push(statText(k, mods.add[k] * l, false));
  if (isObj(mods.pct)) for (const k in mods.pct) if (finite(mods.pct[k])) parts.push(statText(k, mods.pct[k] * l, true));
  // retention: the total share kept on death incl. the 30 % base ('35 % Credits bei Tod')
  if (finite(fx.retention)) parts.push(fmtPct(deathRetention(fx.retention * l)) + ' Credits bei Tod');
  // the button is called NEU MISCHEN (§14.1): one term everywhere
  if (finite(fx.rerolls)) parts.push('+' + Math.round(fx.rerolls * l) + '× Neu mischen');
  if (finite(fx.revives)) parts.push(Math.round(fx.revives * l) + '× Wiederbelebung');
  return parts.length ? parts.join(', ') : DASH;
}

/** Total effect of `level` Kernboost levels: '+24 % Schaden' ('–' at 0). */
export function overclockEffectText(level) {
  const def = isObj(CONFIG.shop.overclock) ? CONFIG.shop.overclock : null;
  const n = Number(level);
  const l = Number.isFinite(n) ? Math.max(0, Math.min(overclockMaxLevel(), Math.floor(n))) : 0;
  if (!def || l <= 0) return DASH;
  const parts = [];
  const mods = isObj(def.mods) ? def.mods : {};
  if (isObj(mods.add)) for (const k in mods.add) if (finite(mods.add[k])) parts.push(statText(k, mods.add[k] * l, false));
  if (isObj(mods.pct)) for (const k in mods.pct) if (finite(mods.pct[k])) parts.push(statText(k, mods.pct[k] * l, true));
  return parts.length ? parts.join(', ') : DASH;
}

// 2.0 Phase 5: special abilities (CONFIG.abilities) – values at level L: cooldown × (1 +
// cooldownPerLevel × (L − 1)), damage × (1 + damagePerLevel × (L − 1)) (config comment)
function abilityDef(id) {
  const A = isObj(CONFIG.abilities) ? CONFIG.abilities : null;
  return A && typeof id === 'string' && abilityIds().indexOf(id) >= 0 && isObj(A[id]) ? A[id] : null;
}

const round9 = (v) => Math.round(v * 1e9) / 1e9;

function abilityCooldown(def, level) {
  const per = finite(def.cooldownPerLevel) ? def.cooldownPerLevel : 0;
  return finite(def.cooldown) && def.cooldown > 0 ? Math.max(0, round9(def.cooldown * (1 + per * (level - 1)))) : null;
}

/** Damage bonus over level 1 as a share (0.2 = +20 %); null when the ability has no damage. */
function abilityDamageBonus(def, level) {
  if (!finite(def.damage) || def.damage <= 0) return null;
  return round9((finite(def.damagePerLevel) ? def.damagePerLevel : 0) * (level - 1));
}

/** Effect lines of ability `id` at `level`: what the next level changes, at max what this one does. */
export function abilityEffects(id, level) {
  const def = abilityDef(id);
  if (!def) return [];
  const max = abilityMaxLevel();
  const n = Number(level);
  const l = Number.isFinite(n) ? Math.max(1, Math.min(max, Math.floor(n))) : 1;
  const next = l < max ? l + 1 : null;
  const out = [];
  const secs = (v) => fmtNum(v, 1) + ' s';
  const cd = abilityCooldown(def, l);
  if (cd !== null) {
    const cdNext = next === null ? null : abilityCooldown(def, next);
    out.push('Abklingzeit ' + secs(cd) + (cdNext !== null && cdNext !== cd ? ' → ' + secs(cdNext) : ''));
  }
  const dmg = abilityDamageBonus(def, l);
  if (dmg !== null) {
    const pct = (v) => fmtSigned(v * 100, 0) + ' %';
    const dmgNext = next === null ? null : abilityDamageBonus(def, next);
    if (dmgNext === null || dmgNext === dmg) {
      if (dmg !== 0) out.push('Schaden ' + pct(dmg));
    } else out.push('Schaden ' + (dmg === 0 ? '' : pct(dmg) + ' → ') + pct(dmgNext));
  }
  // 2.0 QA: the master effect – announced on the level before, then named
  const m = def.master && typeof def.master === 'object' && typeof def.master.name === 'string' ? def.master : null;
  if (m !== null) {
    if (l === max) out.push(m.name + ': ' + m.text);
    else if (next === max) out.push('Stufe ' + max + ': ' + m.name);
  }
  return out;
}

function abilityEntries(p, credits) {
  const maxLevel = abilityMaxLevel();
  return abilityIds().map((id) => {
    const def = CONFIG.abilities[id];
    const level = abilityLevel(p, id);
    const cost = abilityCost(p, id);
    const unlocked = abilityUnlocked(p, id); // 2.0: through progress first
    const affordable = unlocked && cost !== null && credits >= cost;
    const missing = cost !== null && !affordable ? cost - credits : 0;
    return {
      id,
      name: String(def.name || id),
      short: String(def.short || def.name || id),
      desc: String(def.desc || ''),
      color: def.color || '#3ef6ff',
      icon: def.icon || id,
      level,
      maxLevel,
      cost,
      costText: cost === null ? 'MAX' : fmtInt(cost),
      affordable,
      missing,
      missingText: fmtInt(missing),
      effects: abilityEffects(id, level),
      locked: !unlocked,
      lockText: unlocked ? null : abilityUnlockText(p, id),
    };
  });
}

/** ShopModel.overclock (stage 4): the Kernboost row below the upgrades; null without config. */
function overclockModel(p, credits) {
  const def = isObj(CONFIG.shop.overclock) ? CONFIG.shop.overclock : null;
  if (!def) return null;
  const level = overclockLevel(p);
  const maxLevel = overclockMaxLevel();
  const cost = overclockCost(level);
  const unlocked = overclockUnlocked(p);
  const affordable = unlocked && cost !== null && credits >= cost;
  const missing = unlocked && cost !== null && !affordable ? cost - credits : 0;
  const m = upgradesMaxed(p);
  return {
    id: 'overclock',
    name: String(def.name || 'Kernboost'),
    desc: String(def.desc || ''),
    icon: def.icon || 'turbo',
    color: def.color || '#ff3df2',
    unlocked,
    level,
    maxLevel,
    cost,
    costText: cost === null ? 'MAX' : fmtInt(cost),
    affordable,
    missing,
    missingText: fmtInt(missing),
    totalText: overclockEffectText(level),
    nextText: cost === null ? null : overclockEffectText(level + 1),
    needText: unlocked ? null : 'Alle Upgrades auf Max: ' + m.done + '/' + m.total,
    upgradesMaxed: m.done,
    upgradesTotal: m.total,
  };
}

// ---------------------------------------------------------------------------------------------
// characters

let barsCache = null;
let barsSource = null;

export function characterBars() {
  if (barsCache && barsSource === CONFIG.characters) return barsCache;
  const base = CONFIG.stats.base;
  const ids = Object.keys(CONFIG.characters);
  const raw = {};
  for (const id of ids) {
    const mods = isObj(CONFIG.characters[id].mods) ? CONFIG.characters[id].mods : {};
    const add = isObj(mods.add) ? mods.add : {};
    const pct = isObj(mods.pct) ? mods.pct : {};
    const stat = (k) => ((Number(base[k]) || 0) + (finite(add[k]) ? add[k] : 0)) * (1 + (finite(pct[k]) ? pct[k] : 0));
    const crit = Math.max(0, Math.min(1, stat('crit')));
    raw[id] = {
      hp: Math.max(0, stat('maxHp')) / Math.max(0.25, 1 - stat('armor') / TYPICAL_HIT),
      speed: Math.max(0, stat('moveSpeed')),
      power:
        (Math.max(0, stat('damage')) / Math.max(0.1, stat('cooldown'))) *
        Math.sqrt(Math.max(0, stat('area'))) *
        (1 + crit * Math.max(0, stat('critMult') - 1)) *
        (1 + 0.25 * Math.max(0, stat('amount'))),
    };
  }
  const best = { hp: 0, speed: 0, power: 0 };
  for (const id of ids) for (const k in best) best[k] = Math.max(best[k], raw[id][k]);
  const out = {};
  for (const id of ids) {
    const bars = {};
    for (const k in best) {
      const rel = best[k] > 0 ? raw[id][k] / best[k] : 1;
      bars[k] = Math.round(Math.max(BAR_MIN, Math.min(1, rel * rel)) * 100) / 100;
    }
    out[id] = bars;
  }
  barsCache = out;
  barsSource = CONFIG.characters;
  return out;
}

function characterEntries(p, credits) {
  const bars = characterBars();
  const sel = selectedCharacterId(p);
  return Object.keys(CONFIG.characters).map((id) => {
    const c = CONFIG.characters[id];
    const owned = ownsCharacter(p, id);
    const cost = characterCost(id);
    const affordable = !owned && credits >= cost;
    const missing = owned || affordable ? 0 : cost - credits;
    const wid = typeof c.startWeapon === 'string' ? c.startWeapon : '';
    const w = wid && hasOwn(CONFIG.weapons, wid) ? CONFIG.weapons[wid] : null;
    return {
      id,
      name: c.name,
      title: c.title,
      desc: c.desc,
      color: c.color,
      owned,
      selected: id === sel,
      cost,
      costText: fmtInt(cost),
      affordable,
      missing,
      missingText: fmtInt(missing),
      startWeapon: { id: wid, name: w ? w.name : '', icon: w ? w.icon || wid : wid, color: w ? w.color : c.color },
      bars: { ...(bars[id] || { hp: BAR_MIN, speed: BAR_MIN, power: BAR_MIN }) },
    };
  });
}

// ---------------------------------------------------------------------------------------------
// zones

function bossNameOf(key) {
  return typeof key === 'string' && isObj(CONFIG.bosses) && hasOwn(CONFIG.bosses, key) ? String(CONFIG.bosses[key].name || '') : '';
}

function zoneEntries(p) {
  const unlocked = zonesUnlockedOf(p);
  const sel = selectedZoneIndex(p);
  const zb = Array.isArray(p.zoneBest) ? p.zoneBest : [];
  return CONFIG.zones.map((z, i) => {
    const b = isObj(zb[i]) ? zb[i] : {};
    const time = finite(b.time) && b.time > 0 ? b.time : 0;
    const credits = finite(b.credits) && b.credits > 0 ? Math.floor(b.credits) : 0;
    const isUnlocked = i < unlocked;
    const prevBoss = i > 0 ? bossNameOf(CONFIG.zones[i - 1].boss) : '';
    return {
      index: i,
      name: z.name,
      palette: { ...z.palette },
      unlocked: isUnlocked,
      selected: i === sel,
      cleared: isUnlocked && b.cleared === true, // a locked zone never shows as cleared
      bossName: bossNameOf(z.boss),
      isNew: z.isNew === true, // 2.0: only the newest zone carries the „Neu" badge
      lockText: isUnlocked ? null : prevBoss ? 'Besiege ' + prevBoss : 'Gesperrt',
      best: { time, credits, timeText: fmtTime(time), creditsText: fmtInt(credits) },
    };
  });
}

// ---------------------------------------------------------------------------------------------
// models

/** `now` when it is a valid time, else the last time the profile saw (stage-2 callers pass none). */
/** 2.0 credit booster: the time left – whole days rounded up ("7 Tage" right after a purchase), h:mm below two days. */
function boostLeftText(ms) {
  return ms >= 2 * DAY_MS ? Math.ceil(ms / DAY_MS) + ' Tage' : formatCountdown(ms);
}

function timeOf(now, p) {
  if (typeof now === 'number' && Number.isFinite(now) && now >= 0) return now;
  return finite(p.lastSeenAt) && p.lastSeenAt > 0 ? p.lastSeenAt : 0;
}

function seenOf(p) {
  return isObj(p.seen) ? p.seen : {};
}

function rewardText(credits, passXp) {
  const parts = [];
  if (credits > 0) parts.push(fmtInt(credits) + ' Credits');
  if (passXp > 0) parts.push(fmtInt(passXp) + ' Pass-XP');
  return parts.join(' + ');
}

function dailyReward() {
  const d = isObj(CONFIG.daily) ? CONFIG.daily : {};
  const credits = finite(d.reward) && d.reward > 0 ? Math.floor(d.reward) : 0;
  const passXp = finite(d.passXp) && d.passXp > 0 ? Math.floor(d.passXp) : 0;
  return { credits, passXp, text: rewardText(credits, passXp) };
}

function dailyMenu(p, t) {
  const info = dailyInfo(t);
  const c = CONFIG.characters[info.characterId] || {};
  const z = CONFIG.zones[info.zoneIndex] || CONFIG.zones[0];
  const best = dailyBest(p, info.day);
  const attempts = dailyBoard(p, info.day).length;
  return {
    title: info.title,
    day: info.day,
    characterId: info.characterId,
    characterName: String(c.name || info.characterId),
    characterColor: c.color || '#e8f6ff',
    zoneIndex: info.zoneIndex,
    zoneName: z.name,
    zoneColor: z.palette.accent,
    endsInMs: info.endsInMs,
    endsInText: formatCountdown(info.endsInMs),
    best,
    bestText: fmtInt(best),
    played: attempts > 0,
    attempts,
    rewardAvailable: dailyRewardDue(p, info.day),
    rewardText: dailyReward().text,
  };
}

function miningMenu(p, t) {
  const m = miningStatus(p, t);
  return {
    amount: m.amount,
    amountText: fmtInt(m.amount),
    pct: m.pct,
    full: m.full,
    rate: m.rate,
    rateText: fmtInt(m.rate) + ' Credits/h',
    capacity: m.capacity,
    capacityText: fmtInt(m.capacity),
    fullInMs: m.fullInMs,
    fullInText: m.full ? 'Speicher voll' : 'voll in ' + formatCountdown(m.fullInMs),
    paused: m.paused,
  };
}

function missionsMenu(p, t) {
  const list = missionView(p, t);
  const done = list.filter((m) => m.done).length;
  const day = missionsDay(p, t);
  return { done, total: list.length, badge: seenOf(p).missions === day ? 0 : list.length - done };
}

function passMenu(p, t) {
  const v = passView(p, t);
  return { season: v.season, tier: v.tier, maxTier: v.maxTier, pct: v.pct, claimable: v.claimable, premium: v.premium, maxed: v.maxed, theme: { ...v.theme } };
}

function offerModel(p) {
  const id = offerDue(p);
  const def = id && isObj(CONFIG.products) ? CONFIG.products[id] : null;
  return def ? { id, name: def.name, desc: def.desc, price: def.price } : null;
}

/**
 * 2.0 Phase 3: the owned skins for the menu's skin bar, in config order ('default' first): { id, name,
 * color (null = the runner's colour), trail, fx (trail style '' | 'pulse' …), aura, effectText, selected }.
 */
function menuSkins(p, t) {
  return skinsView(p, t)
    .filter((s) => s.owned)
    .map((s) => ({
      id: s.id,
      name: s.name,
      color: s.color,
      trail: s.trail,
      fx: s.effect ? s.effect.trail || 'fx' : '',
      aura: s.effect && s.effect.aura ? s.effect.aura : '',
      sparks: s.effect && s.effect.sparks ? s.effect.sparks : '',
      effectText: s.effectText || '',
      selected: s.selected,
    }));
}

export function menuModel(profile, now) {
  const p = isObj(profile) ? profile : defaultProfile(0);
  const t = timeOf(now, p);
  const credits = creditsOf(p);
  const heat = heatOf(p.heat);
  const info = heatInfo(heat);
  const characters = characterEntries(p, credits);
  const cur = characters.find((c) => c.selected) || characters[0];
  const zones = zoneEntries(p);
  const zone = zones.find((z) => z.selected) || zones[0];
  const ach = achievementCounts(p);
  const collected = collectionCount(p);
  const login = loginStatus(p, t);
  return {
    credits,
    creditsText: fmtInt(credits),
    heat,
    bestHeat: Math.max(heat, heatOf(p.bestHeat)),
    heatInfo: {
      creditsMul: info.creditsMul,
      enemiesPct: info.enemiesPct,
      hpPct: info.hpPct,
      speedPct: info.speedPct,
      dmgPct: info.dmgPct,
      label: heatLabel(heat),
      detail: heatDetail(heat),
    },
    character: { id: cur.id, name: cur.name, title: cur.title, desc: cur.desc, color: cur.color },
    characters,
    skins: menuSkins(p, t), // 2.0: the menu's skin bar (owned skins only)
    zone: { index: zone.index, name: zone.name, palette: { ...zone.palette }, bossName: zone.bossName },
    zones,
    shopBadge: countAffordable(p) + countAffordableAbilities(p), // 2.0: ability levels are run upgrades too
    // 2.0 credit booster: active → the wallet shows ×2 and how long it still runs
    boost: (() => {
      const b = boostInfo(p, t);
      return b.active ? { active: true, multiplier: b.multiplier, text: 'Credit-Booster ×' + b.multiplier + ' · noch ' + boostLeftText(b.msLeft) } : null;
    })(),
    version: String(CONFIG.version || ''),
    daily: dailyMenu(p, t),
    login: { claimable: login.claimable, dayInCycle: login.dayInCycle },
    missions: missionsMenu(p, t),
    mining: miningMenu(p, t),
    pass: passMenu(p, t),
    collectionPct: collectionPct(p),
    collectionBadge: Math.max(0, collected - (finite(seenOf(p).collection) ? seenOf(p).collection : 0)),
    achievements: { unlocked: ach.unlocked, total: ach.total, badge: Math.max(0, ach.unlocked - (finite(seenOf(p).achievements) ? seenOf(p).achievements : 0)) },
    offer: offerModel(p),
  };
}

const OWNED_TEXT = { noads: 'AKTIV', starter: 'GEKAUFT', pass: 'AKTIV' };

/** Store data by id (PurchaseService.getProducts()); anything malformed is ignored. */
function storeProducts(products) {
  const out = {};
  if (!Array.isArray(products)) return out;
  for (const e of products) if (isObj(e) && typeof e.id === 'string' && hasOwn(CONFIG.products, e.id)) out[e.id] = e;
  return out;
}

/** The days before a season end in which an unbought pass says what it still brings. */
const PASS_LATE_MS = 3 * DAY_MS;

/**
 * What a premium pass bought now still brings (pass view `pv`, not owned): it only counts for this
 * season – the premium rewards of the tiers reached so far, the next season needs a new pass. A fact
 * for the last days before the season end, never a timer (§14.1 fair).
 */
function passLateText(pv) {
  const next = 'Saison ' + fmtInt(pv.season + 1) + ' braucht einen neuen Pass.';
  const n = pv.premiumLocked;
  if (n > 1) return 'Gilt nur bis Saisonende: schaltet ' + fmtInt(n) + ' Premium-Belohnungen der erreichten Stufen frei – ' + next;
  if (n === 1) return 'Gilt nur bis Saisonende: schaltet die Premium-Belohnung der erreichten Stufe frei – ' + next;
  if (pv.tier < 1) return 'Gilt nur bis Saisonende: noch keine Stufe erreicht – ' + next;
  return 'Gilt nur bis Saisonende – ' + next;
}

function premiumEntries(p, products, t) {
  const store = storeProducts(products);
  const pu = isObj(p.purchases) ? p.purchases : {};
  // the season as syncSeason leaves it at t (a season that just ended needs its own pass)
  const pv = passView(p, t);
  const season = pv.season;
  const boost = boostInfo(p, t);
  const ownedSkins = isObj(p.cosmetics) && Array.isArray(p.cosmetics.owned) ? p.cosmetics.owned : [];
  // 2.0: the bundle only while neither of its parts is owned (else it would sell one twice)
  const ids = Object.keys(isObj(CONFIG.products) ? CONFIG.products : {}).filter((id) => id !== 'bundle' || (pu.noads !== true && pu.starter !== true));
  return ids.map((id) => {
    const def = CONFIG.products[id];
    const skinOf = id !== 'starter' && def.type === 'nonconsumable' && isObj(def.grants) && typeof def.grants.skin === 'string' ? def.grants.skin : null;
    const s = store[id] || null;
    const isPass = id === 'pass';
    const pack = def.type === 'consumable'; // 2.0 credit packs: never owned, always for sale
    let owned;
    if (isPass) owned = pv.premium === true;
    else if (skinOf) owned = ownedSkins.includes(skinOf); // 2.0 real-money skin
    else owned = pack ? false : pu[id] === true;
    const price = s && typeof s.price === 'string' && s.price ? s.price : String(def.price || '');
    return {
      id,
      name: def.name,
      desc: def.desc,
      price,
      type: def.type || 'nonconsumable',
      owned,
      ownedText: owned ? (isPass && season >= 1 ? OWNED_TEXT.pass + ' · Saison ' + season : OWNED_TEXT[id] || 'GEKAUFT') : null,
      restorable: !owned && !isPass && !pack && !!(s && s.owned === true),
      credits: pack && isObj(def.grants) ? Number(def.grants.credits) || 0 : 0, // 2.0 credit pack amount
      // the pass is sold per season: which one and how long it still runs (null for the others)
      season: isPass ? season : null,
      endsAt: isPass ? pv.endsAt : null,
      endsInMs: isPass ? pv.endsInMs : null,
      // the season's skin theme belongs to what is bought: 'Saison 2 „Tiefsee“ · noch 26 Tage'
      validText: isPass
        ? 'Saison ' + fmtInt(season) + (pv.theme && pv.theme.name ? ' „' + pv.theme.name + '“' : '') + ' · noch ' + formatCountdown(pv.endsInMs)
        : id === 'booster7' && boost.active
          ? 'Aktiv · noch ' + boostLeftText(boost.msLeft)
          : null,
      lateText: isPass && !owned && pv.endsInMs < PASS_LATE_MS ? passLateText(pv) : null,
    };
  });
}

export function shopModel(profile, products, now) {
  const p = isObj(profile) ? profile : defaultProfile(0);
  const credits = creditsOf(p);
  const upgrades = Object.keys(CONFIG.shop.upgrades).map((id) => {
    const def = CONFIG.shop.upgrades[id];
    const level = upgradeLevel(p, id);
    const maxLevel = upgradeMaxLevel(id);
    const cost = upgradeCost(id, level);
    const affordable = cost !== null && credits >= cost;
    const missing = cost !== null && !affordable ? cost - credits : 0;
    return {
      id,
      name: def.name,
      desc: def.desc,
      icon: def.icon || id,
      color: def.color,
      level,
      maxLevel,
      cost,
      costText: cost === null ? 'MAX' : fmtInt(cost),
      affordable,
      missing,
      missingText: fmtInt(missing),
      effectNow: upgradeEffectText(id, level),
      effectNext: cost === null ? null : upgradeEffectText(id, level + 1),
    };
  });
  const weapons = arsenalWeaponIds().map((id) => {
    const w = CONFIG.weapons[id];
    const owned = ownsWeapon(p, id);
    const cost = weaponCost(id);
    const affordable = !owned && credits >= cost;
    const missing = owned || affordable ? 0 : cost - credits;
    const evo = isObj(w.evolution) ? w.evolution : null;
    const reqId = evo && typeof evo.requires === 'string' ? evo.requires : '';
    const req = reqId && hasOwn(CONFIG.passives, reqId) ? CONFIG.passives[reqId] : null;
    return {
      id,
      name: w.name,
      desc: w.desc,
      icon: w.icon || id,
      color: w.color,
      owned,
      cost,
      costText: fmtInt(cost),
      affordable,
      missing,
      missingText: fmtInt(missing),
      evolution: evo
        ? {
            id: evo.id,
            name: evo.name,
            icon: evo.icon || evo.id,
            color: evo.color,
            requires: { id: reqId, name: req ? req.name : reqId, icon: req ? req.icon || reqId : reqId },
          }
        : null,
    };
  });
  const t = timeOf(now, p);
  return {
    credits,
    creditsText: fmtInt(credits),
    upgrades,
    characters: characterEntries(p, credits),
    weapons,
    abilities: abilityEntries(p, credits), // 2.0 Phase 5: the SPEZIAL tab
    skins: skinsView(p, t),
    premium: premiumEntries(p, products, t),
    overclock: overclockModel(p, credits),
  };
}

// ---------------------------------------------------------------------------------------------
// stage 3 screens

const DAILY_RULES = [
  ['kill', 'Gegner', (v) => fmtInt(v) + ' Punkte je Gegner'],
  ['second', 'Zeit', (v) => fmtInt(v) + ' Punkte je Sekunde'],
  ['level', 'Level', (v) => fmtInt(v) + ' Punkte je Level'],
  ['miniBoss', 'Mini-Boss', (v) => fmtInt(v) + ' Punkte je Mini-Boss'],
  ['boss', 'Zonen-Boss', (v) => fmtInt(v) + ' Punkte'],
  ['extract', 'Extraktion', (v) => fmtInt(v) + ' Punkte'],
];

export function dailyModel(profile, now) {
  const p = isObj(profile) ? profile : defaultProfile(0);
  const t = timeOf(now, p);
  const info = dailyInfo(t);
  const c = CONFIG.characters[info.characterId] || {};
  const zi = info.zoneIndex;
  const z = CONFIG.zones[zi] || CONFIG.zones[0];
  const charOwned = ownsCharacter(p, info.characterId);
  const zoneOpen = zi < zonesUnlockedOf(p);
  const board = dailyBoard(p, info.day).map((e, i) => ({
    rank: i + 1,
    score: e.score,
    scoreText: fmtInt(e.score),
    time: e.time,
    timeText: fmtTime(e.time),
    kills: e.kills,
    killsText: fmtInt(e.kills),
    level: e.level,
    extracted: e.extracted,
    characterId: e.characterId,
    characterName: CONFIG.characters[e.characterId] ? CONFIG.characters[e.characterId].name : e.characterId,
    at: e.at,
    name: e.name || (typeof p.name === 'string' && p.name ? p.name : 'RUNNER'),
  }));
  const best = dailyBest(p, info.day);
  const score = isObj(CONFIG.daily) && isObj(CONFIG.daily.score) ? CONFIG.daily.score : {};
  const rules = DAILY_RULES.filter(([key]) => finite(score[key]) && score[key] > 0).map(([key, label, text]) => ({ key, label, text: text(score[key]) }));
  const lent = [];
  if (!charOwned) lent.push('geliehener Runner');
  if (!zoneOpen) lent.push('geliehene Zone');
  return {
    title: info.title,
    day: info.day,
    seed: info.seed,
    endsInMs: info.endsInMs,
    endsInText: formatCountdown(info.endsInMs),
    character: { id: info.characterId, name: String(c.name || info.characterId), title: String(c.title || ''), color: c.color || '#e8f6ff', borrowed: !charOwned },
    zone: { index: zi, name: z.name, palette: { ...z.palette }, bossName: bossNameOf(z.boss), borrowed: !zoneOpen },
    board,
    best,
    bestText: fmtInt(best),
    played: board.length > 0,
    attempts: board.length,
    rewardAvailable: dailyRewardDue(p, info.day),
    reward: dailyReward(),
    rules,
    rulesText: ['Heat 0', 'ohne Shop-Boni'].concat(lent).join(' · '),
  };
}

export function missionsModel(profile, now) {
  const p = isObj(profile) ? profile : defaultProfile(0);
  const t = timeOf(now, p);
  const list = missionView(p, t);
  const resetInMs = msUntilNextDay(t);
  return {
    day: missionsDay(p, t),
    list,
    swapsLeft: swapsLeft(p, t),
    done: list.filter((m) => m.done).length,
    total: list.length,
    resetInMs,
    resetInText: formatCountdown(resetInMs),
  };
}

export function loginModel(profile, now) {
  const p = isObj(profile) ? profile : defaultProfile(0);
  return loginStatus(p, timeOf(now, p));
}

/** A finished daily run's score breakdown, formatted (results screen). */
export function dailyScoreModel(summary) {
  const s = dailyScore(summary);
  return { score: s.score, scoreText: fmtInt(s.score), parts: s.parts };
}

function scheduledMiniBoss(now) {
  const first = Number(CONFIG.bosses.miniFirstAt);
  const every = Number(CONFIG.bosses.miniEvery);
  if (!Number.isFinite(first)) return NaN;
  if (now < first) return first;
  return every > 0 ? first + (Math.floor((now - first) / every) + 1) * every : NaN;
}

export function nextThreat(world) {
  const w = isObj(world) ? world : {};
  const B = CONFIG.bosses;
  if (!isObj(B)) return null;
  const now = finite(w.time) && w.time > 0 ? w.time : 0;
  let threat = null;
  let at = Infinity;
  const zi = Number(w.zoneIndex);
  const zone = isObj(w.zone) ? w.zone : CONFIG.zones[Number.isInteger(zi) && zi >= 0 && zi < CONFIG.zones.length ? zi : 0];
  const zoneBoss = zone && typeof zone.boss === 'string' && hasOwn(B, zone.boss) ? B[zone.boss] : null;
  const zoneAt = Number(B.zoneAt);
  if (zoneBoss && w.zoneBossDone !== true && w.bossKilled !== true && zoneAt > now && zoneAt - now <= THREAT_WINDOW) {
    threat = { kind: 'zone', name: String(zoneBoss.name || ''), inSeconds: Math.ceil(zoneAt - now) };
    at = zoneAt;
  }
  const mini = w.nextMiniBossAt === undefined ? scheduledMiniBoss(now) : w.nextMiniBossAt === null ? NaN : Number(w.nextMiniBossAt);
  if (isObj(B.hunter) && mini > now && mini - now <= THREAT_WINDOW && mini < at) {
    threat = { kind: 'mini', name: String(B.hunter.name || ''), inSeconds: Math.ceil(mini - now) };
  }
  return threat;
}

function worldRetention(w, profile) {
  if (finite(w.retention) && w.retention >= 0 && w.retention <= 1) return w.retention;
  const bonus = isObj(w.meta) && finite(w.meta.retention) ? w.meta.retention : isObj(profile) ? computeMetaBonuses(profile).retention : 0;
  return deathRetention(bonus);
}

export function portalModel(world, profile) {
  const w = isObj(world) ? world : {};
  const credits = finite(w.credits) && w.credits > 0 ? Math.floor(w.credits) : 0;
  const retention = worldRetention(w, profile);
  // whole percent, exactly like getRunSummary (180 × 0.35 is 62.999… in floating point)
  const keepDeath = Math.floor((credits * Math.round(retention * 100)) / 100);
  const daily = w.daily === true;
  const heat = !daily && isObj(profile) ? heatOf(profile.heat) : heatOf(w.heat);
  const portal = isObj(w.portal) ? w.portal : null;
  const index = portal ? Number(portal.index) : 0;
  const heatAfterExtract = nextHeat(heat, 'extracted', daily);
  return {
    credits,
    creditsText: fmtInt(credits),
    keepExtract: credits,
    keepExtractText: fmtInt(credits),
    keepDeath,
    keepDeathText: fmtInt(keepDeath),
    retentionPct: Math.round(retention * 100),
    heat,
    heatAfterExtract,
    heatAfterDeath: nextHeat(heat, 'dead', daily),
    time: finite(w.time) && w.time > 0 ? w.time : 0,
    final: !!(portal && portal.final),
    index: Number.isInteger(index) && index > 0 ? index : 0,
    daily,
    nextThreat: nextThreat(w),
    heatStep: heatStep(heat, heatAfterExtract),
  };
}
