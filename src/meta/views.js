// Display models for the menu, shop and portal screens (ARCHITECTURE §13.4, §14.5). Pure, no DOM,
// never mutates the profile: the UI renders them as they are. Number fields stay numbers (count-ups,
// comparisons); everything that is shown as text also comes pre-formatted in the page's language
// (core/i18n.js t() / NUM – the examples here are the German texts): `…Text`
// companions ('1.234', 'MAX', '4:12', countdowns '3:12 h') and the composed labels effectNow /
// effectNext ('+16 % max. HP', '+0,4 HP/s', '-8 % Abklingzeit', '+1× Neu mischen', '50 Credits/h'),
// heatInfo.label ('Credits ×1,75 · Gegner +45 %') and lockText ('Besiege OVERSEER').
//
//   menuModel(profile, now?, products?) → MenuModel  (now missing: profile.lastSeenAt, so stage-2 callers
//                                 work; products: as for shopModel – the starter offer's price)
//   shopModel(profile, products?, now?) → ShopModel   products = PurchaseService.getProducts() (store
//                                 prices); now (default profile.lastSeenAt) = the pass season shown
//   productPrice(id, products?) → string   2.0: the store's own price; '' when its list (an array) lacks
//                                 the product – never a guessed price; without a list the CONFIG price
//   productBlock(profile, id, now?, products?) → null | { reason: 'boost' | 'store', until, text, short }
//                                 2.0: why it cannot be bought now (PREMIUM row, main.js purchase guard):
//                                 'Höchstens 56 Tage im Voraus – wieder kaufbar ab 11.12.' (the booster's
//                                 days would be cut, rewards.boostFullUntil) / 'Gerade nicht verfügbar';
//                                 short: the shop's one-line note ('Wieder kaufbar ab 11.12.')
//   portalModel(world, profile?) → PortalModel
//   weaponMarksModel(profile) → { [weaponId]: { level, mark, max, title } } (mastery part 2: the marks at the
//                                 weapon symbols of the cards and the results; ShopModel.weapons[i].mastery is the same)
//   masteryModel(profile) → MasteryModel (2.1, shape at the function) · masteryRunModel(reward.mastery) →
//                                 the results row's model, null when the run brought no mastery XP
//   relicsModel(profile) → RelicsModel (2.2, the relic picker; shape below) · relicMarkModel(summary) →
//                                 { id, name, icon, color } of the relic a run wore (results), null without one
//   weeklyModel(profile, now) → WeeklyModel | null (2.2 C, shape below; null while the week has no plan row) ·
//                                 weeklyResultModel(reward.weekly) → WeeklyResultModel | null (the results card)
//   abyssResultModel(reward.abyss) → AbyssResultModel | null (2.2 A, the results card of an abyss run; shape below) ·
//                                 abyssWageText(wage, pacts) → 'Lohn 450 · 2 Pakte +40 %' (2.3: the card, the pause)
//   dailyModel(profile, now) → DailyModel · missionsModel(profile, now) → { list, swapsLeft, … }
//   loginModel(profile, now) = login.loginStatus
//   upgradeEffectText(id, level) → string ('–' at level 0; the mining rig shows its rate at every
//                                 level: '30 Credits/h')
//   abilityEffects(id, level) → [string]  2.0 Phase 5: level → level + 1 ('Abklingzeit 14 s → 12,9 s',
//                                 'Schaden +0 % → +20 %' / 'Schaden +20 % → +40 %'); at max the values of
//                                 that level ('Abklingzeit 9,5 s', 'Schaden +80 %'); [] for an unknown id
//   heatLabel(heat) → string     short, for the menu chip: 'Credits ×1,75 · Gegner +45 %' (at 360 px
//                                 the chip has room for about 200 px – the full list does not fit)
//   heatDetail(heat) → string    everything heat does: 'Gegner: +45 % Anzahl, +36 % HP, +9 % Tempo,
//                                 +15 % Schaden · Credits ×1,75' (tooltip, aria-label, info line)
//   heatStep(from, to) → HeatStep | null   what a heat change does (null when nothing changes):
//     { from, to, enemiesPct, hpPct, speedPct, dmgPct, creditsPct (differences of heatInfo, whole %),
//       riskText 'Gegner: +15 % Anzahl, +12 % HP, +3 % Tempo, +5 % Schaden' (the enemy side – a rise
//       is risk, style it amber, not as a gain), rewardText 'Credits +25 %', text (both, ' · ') }
//   nextThreat(world) → null | { kind: 'mini' | 'zone', id (the CONFIG.bosses key: 2.0 'hunter' or
//                                 'phalanx' in turn, 'boss1' …), name, inSeconds }
//   characterBars() → { [id]: { hp, speed, power } } (0..1, formula below)
//   fmtInt(n) '1.234' · fmtNum(n, maxDecimals = 1) '0,4' · fmtSigned(n, d = 1) '+0,4' / '-8'
//   fmtPct(share, d = 1) '16 %' · fmtMul(x) '×1,75' · fmtTime(s) '4:12'
//
// MenuModel = { credits, creditsText, heat (the profile's), bestHeat,
//   runHeat (2.1: the heat the next run plays at – heat, at most the selected zone's cap), heatCap (that cap),
//   heatCapText (2.1: why an extraction in the selected zone leaves heat as it is | null),
//   heatInfo: { creditsMul, enemiesPct, hpPct, speedPct, dmgPct, label, detail } (of runHeat),
//   character: { id, name, title, desc, color }, characters: [Character],
//   zone: { index, name, palette, bossName },
//   zones: [{ index, name, palette, unlocked, selected, cleared, bossName, heatMax (2.1: the heat cap),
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
//   offer: null | { id: 'starter', name, desc, price },   the one-time starter pack offer (price =
//          productPrice: none while the store's list lacks it – then there is no offer)
//   relic: null | { id: relicId | null, name, icon, color, note } }   2.2 the menu's RELIKT field: null (hidden) while
//          no relic is unlocked; id = the relic the next run wears (relics.selectedRelic), null = none ('Kein Relikt');
//          note 'Im Ion-Sturm ohne Wirkung' when the relic does nothing in the selected zone, else ''
//   weekly: null | { played, tier }   2.2 C: this week's challenge (null while the week has no plan row): played = an
//          attempt finished this week, tier = the tier paid this week (0–3; the menu's dot)
//   abyss: null | { selected, best, time, frame, title, isNew, next, name, desc, bestText, timeText, nextText, palette }
//          2.2 A DER ABGRUND, the fifth tile: null (no tile – the menu as before) while TEMPEST is not beaten
//          (abyss.abyssUnlocked); selected = profile.selected.abyss (the next START goes down, selected.zone stays);
//          best / time = the deepest depth and its time (s); frame '' | 'bronze' | 'silver' | 'gold' | 'master' and
//          title '' | 'Tiefgänger' of the best depth (derived, never stored); isNew = no abyss run yet; next = the next
//          title's depth | null; name 'DER ABGRUND', desc 'Endlos – wie tief kommst du?', bestText 'Beste Tiefe 14' ('' before
//          the first run), timeText '31:20' (''), nextText 'Nächster Titel bei Tiefe 15' (''), palette (CONFIG.abyss.zone)
// AbyssResultModel = { depth, depthText 'Tiefe 14', time, timeText '31:20', exited, headline 'Ausgestiegen in Tiefe 6' |
//   'Gefallen in Tiefe 14', best, bestText 'Beste Tiefe 16', prevBest, isBest, isBestText 'Neue beste Tiefe!' | '',
//   frame, frameText 'Kartenrahmen Gold' | '', title, titleText 'Titel „Schattenläufer“' | '', next, nextText
//   'Nächster Titel bei Tiefe 20' | '', wage, wageText 'Lohn 450 · 2 Pakte +40 %', pacts [{ id, name, icon, color }] }
//   (2.2 A; 2.3 C/D: the wage line and the pacts' marks in place of 2.2's credit cap)
// RelicsModel = { selected: relicId | null, rows: [Row], info: [string, string] }   (2.2)
//   rows[0] = { id: null, name 'Kein Relikt', desc, icon 'close', color, unlocked: true, selected } (no relic), then
//   one per CONFIG.relics.order: { id, name, bad (the drawback), good (the advantage), icon, color, unlocked,
//     selected, lockText 'Freischalten: Erfolg „Overseer offline“', lockDesc (that achievement's desc), goal (the
//     relic achievement's desc), won (its achievement unlocked), rewardText 'Titel „Glasläufer“', note ('Im
//     Ion-Sturm ohne Wirkung' for a relic that does nothing in some zone, else '') }
//   info = the two rules lines: no credit bonus; not on the global leaderboard, the daily is always without a relic
// DailyModel = { title, day, seed, endsInMs, endsInText,
//   character: { id, name, title, color, borrowed (not owned: lent for the day) },
//   zone: { index, name, palette, bossName, borrowed (not unlocked) },
//   board: [{ rank, score, scoreText, time, timeText, kills, killsText, level, extracted, characterId,
//             characterName, at, name }] (today's own attempts, best first),
//   best, bestText, played, attempts, rewardAvailable (the day's reward still to win),
//   reward: { credits, passXp, text }, rules: [{ key, label, text }] (points per kill / second …),
//   rulesText ('Heat 0 · ohne Shop-Boni · geliehener Runner') }
// WeeklyModel = { week, title 'WOCHE 07.12.', endsInMs, endsInText,   (2.2 C, meta/weekly.js)
//   character: { id, name, title, color, borrowed }, zone: { index, name, palette, bossName, borrowed },
//   mutators: [{ id, name, desc, icon, color }],
//   tiers: [{ tier (1–3), goalText, credits, passXp, rewardText, done (paid this week) }],
//   board: [as DailyModel.board] (this week's own attempts), best, bestText, played, runs, tier (paid this week),
//   rulesText ('Heat 0 · ohne Shop-Boni · beliebig viele Versuche · geliehener Runner') }
// WeeklyResultModel = { week, score, scoreText, best, bestText, isBest, rank, tierBefore, tier,
//   tiers: [{ tier, goalText, credits, passXp, rewardText, done, paidNow, earlier, statusText ('+100 Credits + 100
//            Pass-XP' | 'schon erhalten' | '–') }], reward: null | { credits, passXp, text } (what the tiers paid now) }
// MissionsModel = { day, list: missions.missionView(…), swapsLeft, done, total, resetInMs, resetInText }
// Character = { id, name, title, desc, color, owned, selected, cost, costText, affordable,
//   mastery (menu only, 2.1): null | { level, levelText 'MEISTER IV', pct, max, frame, title, xpText }
//            (owned runners with XP; the card's badge and frame),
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
//   premium: [{ id, name, desc, price, type, owned, ownedText, restorable, blocked, blockedText,
//               credits, season, endsAt, endsInMs, validText, lateText }],   CONFIG.products
//          without the bundle once a part of it is owned
//          (price = productPrice: with `products` only the store's), owned from profile.purchases (pass:
//          the current season), restorable = the store knows it but this profile has not got it;
//          blocked / blockedText = productBlock (not owned, cannot be bought now: show the text, no
//          buy button); the pass is
//          sold per season, so its entry says which one, its skin theme and how long it runs (null
//          for the others): validText 'Saison 2 „Tiefsee“ · noch 26 Tage' (countdown format, a
//          static fact; main.js hands it to the purchase dialog as its note),
//          lateText (not owned, the last 3 days of the season, else null) 'Gilt nur bis
//          Saisonende: schaltet 3 Premium-Belohnungen der erreichten Stufen frei – Saison 2
//          braucht einen neuen Pass.' – show both in the shop row and the purchase dialog
//   overclock: null | { id: 'overclock', name 'Kernboost', desc, icon 'turbo', color, unlocked,
//               level, maxLevel, cost (next level; null = MAX), costText, affordable (unlocked and
//               enough credits), missing, missingText, totalText 'Schaden ×1,78' (2.0: the damage
//               multiplier a run starts with – runner, upgrades and Kernboost, no passives),
//               nextText '×1,80' (the same after the next level; null at MAX), needText 'Alle Upgrades
//               auf Max: 16/19' (null once unlocked), upgradesMaxed, upgradesTotal } }   stage 4,
//               buy: onBuy('overclock')
// PortalModel = { credits, creditsText, keepExtract, keepExtractText, keepDeath, keepDeathText,
//   retentionPct (whole %, e.g. 35), heat, heatAfterExtract, heatAfterDeath, time, final, index,
//   daily, nextThreat, heatStep, capText (2.1: progression.heatCapText – the zone's heat cap keeps an
//   extraction from raising heat | null) }
//   keepDeath = ⌊credits × round(world.retention × 100) / 100⌋ (whole percent, the formula of
//   getRunSummary; without world.retention: CONFIG.run.deathRetention + meta bonus, capped);
//   heat = the profile's heat (daily: the run's,
//   unchanged by either choice); nextThreat = the next mini-boss or zone boss due within the next
//   60 s of sim time (world.nextMiniBossAt – null = none, missing = config schedule – and
//   CONFIG.bosses.zoneAt, 2.2: world.rules.bossAt for a relic that moves it, unless world.zoneBossDone /
//   bossKilled), else null; heatStep =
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
import { NUM, t } from '../core/i18n.js';
import { DAY_MS, dayKey, formatCountdown, msUntilNextDay } from '../core/time.js';
import { achievementCounts, isAchievementUnlocked } from './achievements.js';
import { passView } from './battlepass.js';
import { collectionCount, collectionPct } from './collection.js';
import { skinsView } from './cosmetics.js';
import { dailyBest, dailyBoard, dailyInfo, dailyRewardDue, dailyScore, dailyTries } from './daily.js';
import { loginStatus } from './login.js';
import {
  masteryFrame,
  masteryGoals,
  masteryInfo,
  masteryLadder,
  masteryLevel,
  masteryLevelLabel,
  masteryTitle,
  masteryXp,
  selectedTrail,
  trailName,
  unlockedTrails,
  weaponMasteryMark,
  romanNumeral,
  runnerRank,
  weaponRank,
} from './mastery.js';
import { miningRate, miningStatus } from './mining.js';
import { missionView, missionsDay, swapsLeft } from './missions.js';
import { boostInfo, defaultProfile } from './profile.js';
import { heatBossText, heatCapText, heatInfo, nextHeat, runHeat } from './progression.js';
import { weeklyBest, weeklyBoard, weeklyInfo, weeklyStatus } from './weekly.js';
import { weekPlan } from './weekplan.js';
import { RELIC_LIMITS } from './ranking.js';
import { RELIC_IDS, relicActiveIn, relicDef, relicMark, relicUnlocked, runRelicOf, selectedRelic, unlockedRelics } from './relics.js';
import { abyssFrame, abyssFrameText, abyssNext, abyssTitle, abyssUnlocked, normAbyssBlock, pactMarks } from './abyss.js';
import { boostFullUntil, offerDue } from './rewards.js';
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
  isArsenalWeapon,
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
  zoneHeatMax,
  zoneReward,
  zonesUnlockedOf,
} from './shop.js';

const THREAT_WINDOW = 60; // s – "NOCH EINE MINUTE?"
const BAR_MIN = 0.12;
const TYPICAL_HIT = 12;
const DASH = '–';

// One effect line per stat ('+16 % max. HP'): the signed number with its unit is {0}, so every
// language keeps its own word order and case ('+16% max HP').
const STAT_TEXT = {
  maxHp: (v) => t('{0} max. HP', v),
  damage: (v) => t('{0} Schaden', v),
  moveSpeed: (v) => t('{0} Tempo', v),
  cooldown: (v) => t('{0} Abklingzeit', v),
  magnet: (v) => t('{0} Sammelradius', v),
  area: (v) => t('{0} Fläche', v),
  xpGain: (v) => t('{0} XP', v),
  creditGain: (v) => t('{0} Credits', v),
  luck: (v) => t('{0} Glück', v),
  armor: (v) => t('{0} Panzerung', v),
  regen: (v) => t('{0} HP/s', v),
  crit: (v) => t('{0} Krit-Chance', v),
  critMult: (v) => t('{0} Krit-Schaden', v),
  projSpeed: (v) => t('{0} Geschosstempo', v),
  duration: (v) => t('{0} Reichweite', v),
  amount: (v) => t('{0} Projektile', v),
  knockback: (v) => t('{0} Rückstoß', v),
  // 2.0 Phase 6 (Spezialkern, Blitzableiter, Bossbrecher): '-8 % Spezial-Abklingzeit'
  abilityCooldown: (v) => t('{0} Spezial-Abklingzeit', v),
  hazardDamage: (v) => t('{0} Blitz- und Minenschaden', v),
  bossDamage: (v) => t('{0} Bossschaden', v),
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
  const whole = Math.max(0, Math.floor(Number(s) || 0));
  const sec = whole % 60;
  return Math.floor(whole / 60) + ':' + (sec < 10 ? '0' : '') + sec;
}

/** Signed whole percent in the page's language: 45 → '+45 %' (English '+45%'). */
function signedPct(v) {
  return fmtSigned(v, 0) + NUM.pct;
}

export function heatLabel(heat) {
  const info = heatInfo(heat);
  return t('Credits {0} · Gegner {1}', fmtMul(info.creditsMul), signedPct(info.enemiesPct));
}

/** Enemy side of a heat level or step (whole %): 'Gegner: +45 % Anzahl, +36 % HP, +9 % Tempo, +15 % Schaden'. */
function heatRiskText(enemiesPct, hpPct, speedPct, dmgPct) {
  return t('Gegner: {0} Anzahl, {1} HP, {2} Tempo, {3} Schaden', signedPct(enemiesPct), signedPct(hpPct), signedPct(speedPct), signedPct(dmgPct));
}

export function heatDetail(heat) {
  const info = heatInfo(heat);
  return t('{0} · Credits {1}', heatRiskText(info.enemiesPct, info.hpPct, info.speedPct, info.dmgPct), fmtMul(info.creditsMul));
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
  const rewardText = t('Credits {0}', signedPct(creditsPct));
  return { from: a, to: b, enemiesPct, hpPct, speedPct, dmgPct, creditsPct, riskText, rewardText, text: riskText + ' · ' + rewardText };
}

// ---------------------------------------------------------------------------------------------
// shop texts

function statText(stat, value, isPct) {
  const num = isPct || ADD_AS_PCT.has(stat) ? fmtSigned(value * 100) + NUM.pct : fmtSigned(value);
  return hasOwn(STAT_TEXT, stat) ? STAT_TEXT[stat](num) : num + ' ' + stat;
}

/** Total effect of upgrade `id` at `level`: '+16 % max. HP', '35 % Credits bei Tod', '–' at 0. */
export function upgradeEffectText(id, level) {
  const def = typeof id === 'string' && hasOwn(CONFIG.shop.upgrades, id) ? CONFIG.shop.upgrades[id] : null;
  const n = Number(level);
  const l = Number.isFinite(n) ? Math.max(0, Math.min(upgradeMaxLevel(id), Math.floor(n))) : 0;
  if (!def) return DASH;
  const fx = isObj(def.effect) ? def.effect : {};
  // the mining bot already runs before the first level: its rate is the effect at every level
  if (finite(fx.mining)) return t('{0} Credits/h', fmtInt(miningRate(l)));
  if (l <= 0) return DASH;
  const parts = [];
  const mods = isObj(def.mods) ? def.mods : {};
  if (isObj(mods.add)) for (const k in mods.add) if (finite(mods.add[k])) parts.push(statText(k, mods.add[k] * l, false));
  if (isObj(mods.pct)) for (const k in mods.pct) if (finite(mods.pct[k])) parts.push(statText(k, mods.pct[k] * l, true));
  // retention: the total share kept on death incl. the 30 % base ('35 % Credits bei Tod')
  if (finite(fx.retention)) parts.push(t('{0} Credits bei Tod', fmtPct(deathRetention(fx.retention * l))));
  // the button is called NEU MISCHEN (§14.1): one term everywhere
  if (finite(fx.rerolls)) parts.push(t('+{0}× Neu mischen', Math.round(fx.rerolls * l)));
  if (finite(fx.revives)) parts.push(t('{0}× Wiederbelebung', Math.round(fx.revives * l)));
  return parts.length ? parts.join(', ') : DASH;
}

/**
 * 2.0 (honest Kernboost numbers): the damage multiplier a run of `p` starts with at Kernboost level
 * `level` – the selected runner and the MetaBonuses (upgrades + Kernboost) summed into the one pool of
 * game/stats.js recomputeStats, (base + add) × (1 + pct), without the passives a run picks up. One
 * level adds 0,02 to that pool (like Waffenkalibrierung and the in-run Energiezelle), so +2 % of the
 * base damage is about 1 % more of a late player's real damage – the row says which.
 */
function startDamageMul(p, level) {
  return damageMulOf({ ...p, overclock: level });
}

/** The damage multiplier a run of profile `p` starts with (startDamageMul; the Waffenkalibrierung row too). */
function damageMulOf(p) {
  const k = 'damage';
  const meta = computeMetaBonuses(p);
  const c = CONFIG.characters[selectedCharacterId(p)];
  const mods = isObj(c) && isObj(c.mods) ? c.mods : {};
  const part = (o) => (isObj(o) && finite(o[k]) ? o[k] : 0);
  const add = part(mods.add) + part(meta.add);
  const pct = part(mods.pct) + part(meta.pct);
  let v = ((Number(CONFIG.stats.base[k]) || 0) + add) * (1 + pct);
  if (isObj(meta.mul) && finite(meta.mul[k]) && meta.mul[k] > 0) v *= meta.mul[k]; // 2.1: the worn skin's bonus
  const mn = isObj(CONFIG.stats.min) ? Number(CONFIG.stats.min[k]) : NaN;
  const mx = isObj(CONFIG.stats.max) ? Number(CONFIG.stats.max[k]) : NaN;
  if (Number.isFinite(mn) && v < mn) v = mn;
  if (Number.isFinite(mx) && v > mx) v = mx;
  return v;
}

/** An upgrade whose only effect is a share of the base damage (Waffenkalibrierung). */
function damageUpgrade(def) {
  const m = isObj(def) && isObj(def.mods) ? def.mods : null;
  return !!m && !isObj(m.add) && isObj(m.pct) && Object.keys(m.pct).length === 1 && finite(m.pct.damage) && !isObj(def.effect);
}

/** Profile `p` with upgrade `id` at `level`. */
function atLevel(p, id, level) {
  return { ...p, upgrades: { ...(isObj(p.upgrades) ? p.upgrades : {}), [id]: level } };
}

/** A multiplier with exactly two decimals: 1.8 → '×1,80' (the Kernboost row: '×1,78 → ×1,80'). */
function fmtMul2(x) {
  const r = Math.round(Math.max(0, Number(x) || 0) * 100);
  return '×' + group(String(Math.floor(r / 100))) + NUM.decimal + String(r % 100).padStart(2, '0');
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
  const secs = (v) => t('{0} s', fmtNum(v, 1));
  const cd = abilityCooldown(def, l);
  if (cd !== null) {
    const cdNext = next === null ? null : abilityCooldown(def, next);
    out.push(t('Abklingzeit {0}', secs(cd) + (cdNext !== null && cdNext !== cd ? ' → ' + secs(cdNext) : '')));
  }
  const dmg = abilityDamageBonus(def, l);
  if (dmg !== null) {
    const pct = (v) => signedPct(v * 100);
    const dmgNext = next === null ? null : abilityDamageBonus(def, next);
    if (dmgNext === null || dmgNext === dmg) {
      if (dmg !== 0) out.push(t('Schaden {0}', pct(dmg)));
    } else out.push(t('Schaden {0}', pct(dmg) + ' → ' + pct(dmgNext))); // 2.0.1: level 1 too – '+0 % → +20 %', not the next level alone
  }
  // 2.0 QA: the master effect – announced on the level before, then named
  const m = def.master && typeof def.master === 'object' && typeof def.master.name === 'string' ? def.master : null;
  if (m !== null) {
    if (l === max) out.push(m.name + ': ' + m.text);
    else if (next === max) out.push(t('Stufe {0}: {1}', max, m.name));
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
      costText: cost === null ? t('MAX') : fmtInt(cost),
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
    name: String(def.name || t('Kernboost')),
    desc: String(def.desc || ''),
    icon: def.icon || 'turbo',
    color: def.color || '#ff3df2',
    unlocked,
    level,
    maxLevel,
    cost,
    costText: cost === null ? t('MAX') : fmtInt(cost),
    affordable,
    missing,
    missingText: fmtInt(missing),
    // 2.0: the run's real damage multiplier now → after the next level ('Schaden ×1,78' → '×1,80'),
    // never a sum of shares that reads like a percentage of the player's damage (startDamageMul)
    totalText: t('Schaden {0}', fmtMul2(startDamageMul(p, level))),
    nextText: cost === null ? null : fmtMul2(startDamageMul(p, level + 1)),
    needText: unlocked ? null : t('Alle Upgrades auf Max: {0}/{1}', m.done, m.total),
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
      // 2.1 (user report 04.12.2026): the start weapon wears its runner's colour on the runner card and in the shop.
      // Until 2.0.4 it wore the weapon's own colour, and NOVA (then pink) showed a green one, KRAIT (then green) a
      // pink one. The user's decision the same day: the two runners swap their colours (config.js characters), so
      // runner and start weapon are one colour family in the run too; the chip keeps the runner's exact shade.
      startWeapon: { id: wid, name: w ? w.name : '', icon: w ? w.icon || wid : wid, color: c.color },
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
      heatMax: zoneHeatMax(i), // 2.1: the highest heat a run here plays at (the tile says „bis 3")
      lockText: isUnlocked ? null : prevBoss ? t('Besiege {0}', prevBoss) : t('Gesperrt'),
      best: { time, credits, timeText: fmtTime(time), creditsText: fmtInt(credits) },
    };
  });
}

// ---------------------------------------------------------------------------------------------
// models

/** `now` when it is a valid time, else the last time the profile saw (stage-2 callers pass none). */
/** 2.0 credit booster: the time left – whole days rounded up ("7 Tage" right after a purchase), h:mm below two days. */
function boostLeftText(ms) {
  return ms >= 2 * DAY_MS ? t('{0} Tage', Math.ceil(ms / DAY_MS)) : formatCountdown(ms);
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
  if (credits > 0) parts.push(t('{0} Credits', fmtInt(credits)));
  if (passXp > 0) parts.push(t('{0} Pass-XP', fmtInt(passXp)));
  return parts.join(' + ');
}

function dailyReward(p) {
  const d = isObj(CONFIG.daily) ? CONFIG.daily : {};
  // 2.1: what this profile is paid (× the factor of its highest zone, like daily.recordDaily)
  const credits = zoneReward(p, finite(d.reward) && d.reward > 0 ? Math.floor(d.reward) : 0);
  const passXp = finite(d.passXp) && d.passXp > 0 ? Math.floor(d.passXp) : 0;
  return { credits, passXp, text: rewardText(credits, passXp) };
}

/** 2.1.2: today's daily attempts – { max, used, left, text } or null (no limit). */
function dailyTriesView(p, ms) {
  const s = dailyTries(p, ms);
  if (!(s.max > 0)) return null;
  return { max: s.max, used: s.used, left: s.left, text: t('Versuche heute: {0} von {1}', s.left, s.max) };
}

function dailyMenu(p, ms) {
  const info = dailyInfo(ms);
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
    rewardText: dailyReward(p).text,
    tries: dailyTriesView(p, ms),
  };
}

function miningMenu(p, ms) {
  const m = miningStatus(p, ms);
  return {
    amount: m.amount,
    amountText: fmtInt(m.amount),
    pct: m.pct,
    full: m.full,
    rate: m.rate,
    rateText: t('{0} Credits/h', fmtInt(m.rate)),
    capacity: m.capacity,
    capacityText: fmtInt(m.capacity),
    fullInMs: m.fullInMs,
    fullInText: m.full ? t('Speicher voll') : t('voll in {0}', formatCountdown(m.fullInMs)),
    paused: m.paused,
  };
}

function missionsMenu(p, ms) {
  const list = missionView(p, ms);
  const done = list.filter((m) => m.done).length;
  const day = missionsDay(p, ms);
  return { done, total: list.length, badge: seenOf(p).missions === day ? 0 : list.length - done };
}

function passMenu(p, ms) {
  const v = passView(p, ms);
  return { season: v.season, tier: v.tier, maxTier: v.maxTier, pct: v.pct, claimable: v.claimable, premium: v.premium, maxed: v.maxed, theme: { ...v.theme } };
}

/** The one-time starter offer: with the store's price like the PREMIUM tab – none without it (productPrice). */
function offerModel(p, products) {
  const id = offerDue(p);
  const def = id && isObj(CONFIG.products) ? CONFIG.products[id] : null;
  const price = def ? productPrice(id, products) : '';
  return def && price ? { id, name: def.name, desc: def.desc, price } : null;
}

/**
 * 2.0 Phase 3: the owned skins for the menu's skin bar, in config order ('default' first): { id, name,
 * color (null = the runner's colour), trail, fx (trail style '' | 'pulse' …), aura, effectText, selected }.
 */
function menuSkins(p, ms) {
  return skinsView(p, ms)
    .filter((s) => s.owned)
    .map((s) => ({
      id: s.id,
      name: s.name,
      color: s.color,
      trail: s.trail,
      fx: s.effect ? s.effect.trail || 'fx' : '',
      aura: s.effect && s.effect.aura ? s.effect.aura : '',
      sparks: s.effect && s.effect.sparks ? s.effect.sparks : '',
      sig: s.effect && s.effect.signature ? s.effect.signature : '', // 2.0.1: exclusive skins' own effect
      exclusive: s.source === 'product', // 2.0.1: bought with real money – marked everywhere
      effectText: s.effectText || '',
      bonusText: s.bonusText || '', // 2.1: '+10 % Schaden' – what the skin adds to a run while worn
      selected: s.selected,
    }));
}

export function menuModel(profile, now, products) {
  const p = isObj(profile) ? profile : defaultProfile(0);
  const ms = timeOf(now, p);
  const credits = creditsOf(p);
  const heat = heatOf(p.heat);
  const characters = characterEntries(p, credits);
  // 2.1: the runner card's mastery badge and frame (menu only – the shop's runner list does not show it)
  for (const c of characters) c.mastery = runnerMasteryBadge(p, c.id, c.owned);
  const cur = characters.find((c) => c.selected) || characters[0];
  const zones = zoneEntries(p);
  const zone = zones.find((z) => z.selected) || zones[0];
  // 2.1: the chip says what the next run plays with – the profile's heat, at most the selected zone's cap
  const run = runHeat(heat, zone.index, false);
  const info = heatInfo(run);
  const ach = achievementCounts(p);
  const collected = collectionCount(p);
  const login = loginStatus(p, ms);
  return {
    credits,
    creditsText: fmtInt(credits),
    heat,
    runHeat: run, // 2.1: the heat of the next run in the selected zone (≤ heat)
    heatCap: zone.heatMax, // 2.1: the selected zone's heat cap
    heatCapText: heatCapText(heat, zone.index), // 2.1: why an extraction there leaves heat as it is, else null
    bestHeat: Math.max(heat, heatOf(p.bestHeat)),
    heatInfo: {
      creditsMul: info.creditsMul,
      enemiesPct: info.enemiesPct,
      hpPct: info.hpPct,
      speedPct: info.speedPct,
      dmgPct: info.dmgPct,
      label: heatLabel(run),
      detail: heatDetail(run),
    },
    character: { id: cur.id, name: cur.name, title: cur.title, desc: cur.desc, color: cur.color },
    characters,
    skins: menuSkins(p, ms), // 2.0: the menu's skin bar (owned skins only)
    zone: { index: zone.index, name: zone.name, palette: { ...zone.palette }, bossName: zone.bossName },
    zones,
    shopBadge: countAffordable(p) + countAffordableAbilities(p), // 2.0: ability levels are run upgrades too
    // 2.0 credit booster: active → the wallet shows ×2 and how long it still runs
    boost: (() => {
      const b = boostInfo(p, ms);
      return b.active ? { active: true, multiplier: b.multiplier, text: t('Credit-Booster ×{0} · noch {1}', b.multiplier, boostLeftText(b.msLeft)) } : null;
    })(),
    version: String(CONFIG.version || ''),
    daily: dailyMenu(p, ms),
    login: { claimable: login.claimable, dayInCycle: login.dayInCycle },
    missions: missionsMenu(p, ms),
    mining: miningMenu(p, ms),
    pass: passMenu(p, ms),
    collectionPct: collectionPct(p),
    collectionBadge: Math.max(0, collected - (finite(seenOf(p).collection) ? seenOf(p).collection : 0)),
    achievements: { unlocked: ach.unlocked, total: ach.total, badge: Math.max(0, ach.unlocked - (finite(seenOf(p).achievements) ? seenOf(p).achievements : 0)) },
    offer: offerModel(p, products),
    relic: relicMenu(p, zone.index), // 2.2: the RELIKT field (null = hidden until the first relic is unlocked)
    weekly: weeklyMenu(p, ms), // 2.2 C: this week's challenge (null without a plan row)
    abyss: abyssMenu(p), // 2.2 A: the DER ABGRUND tile (null until TEMPEST is beaten)
  };
}

const OWNED_TEXT = { noads: t('AKTIV'), starter: t('GEKAUFT'), pass: t('AKTIV') };

/** Store data by id (PurchaseService.getProducts()); anything malformed is ignored. */
function storeProducts(products) {
  const out = {};
  if (!Array.isArray(products)) return out;
  for (const e of products) if (isObj(e) && typeof e.id === 'string' && hasOwn(CONFIG.products, e.id)) out[e.id] = e;
  return out;
}

/**
 * 2.0: the price shown for product `id`. With the store's list (`products`, an array) only the store's
 * own, localized price – '' when the store did not return the product (not set up in the Play
 * Console, offline, not loaded yet): it is never sold with a guessed price. Without a list (stage-2
 * callers, the web demo before its mock store answered) the CONFIG price.
 */
export function productPrice(id, products) {
  const def = typeof id === 'string' && isObj(CONFIG.products) && hasOwn(CONFIG.products, id) ? CONFIG.products[id] : null;
  if (!def) return '';
  if (!Array.isArray(products)) return String(def.price || '');
  const s = storeProducts(products)[id];
  return s && typeof s.price === 'string' && s.price ? s.price : '';
}

/** The first local calendar day that begins at or after `ms` ('11.12.', English '12/11'): "ab" it is never too early. */
function dayFromText(ms) {
  // a moment inside a day: that day still has time before it, so the next day is the first one after it
  const start = dayKey(ms - 1) === dayKey(ms) ? ms + msUntilNextDay(ms) : ms;
  const m = /^(\d{4,6})-(\d{2})-(\d{2})$/.exec(dayKey(start));
  return m ? t('{0}.{1}.', m[3], m[2]) : '';
}

/**
 * 2.0: why product `id` cannot be bought right now, null when it can – the PREMIUM row shows the text
 * instead of a price, main.js refuses the purchase with it (never money for nothing):
 *   { reason: 'boost', until, text: 'Höchstens 56 Tage im Voraus – wieder kaufbar ab 11.12.',
 *     short: 'Wieder kaufbar ab 11.12.' }   the credit booster's days would not fit under
 *        CONFIG.boost.maxDays (rewards.boostFullUntil)
 *   { reason: 'store', until: 0, text: 'Gerade nicht verfügbar', short: (the same) }   the store's list
 *        (`products`) has no price for it (productPrice)
 * short: 2.0.1 – the shop's one-line note when a purchase is refused (its row shows the text; the full
 * booster text would be cut off there, date and all).
 * Owning a product is no block (the store answers 'owned', the shop shows GEKAUFT).
 */
export function productBlock(profile, id, now, products) {
  if (typeof id !== 'string' || !isObj(CONFIG.products) || !hasOwn(CONFIG.products, id)) return null;
  const p = isObj(profile) ? profile : defaultProfile(0);
  const until = boostFullUntil(p, id, timeOf(now, p));
  if (until > 0) {
    const maxDays = isObj(CONFIG.boost) && Number(CONFIG.boost.maxDays) > 0 ? Number(CONFIG.boost.maxDays) : 56;
    const day = dayFromText(until);
    return { reason: 'boost', until, text: t('Höchstens {0} Tage im Voraus – wieder kaufbar ab {1}', fmtInt(maxDays), day), short: t('Wieder kaufbar ab {0}', day) };
  }
  if (!productPrice(id, products)) {
    const text = t('Gerade nicht verfügbar');
    return { reason: 'store', until: 0, text, short: text };
  }
  return null;
}

/** The days before a season end in which an unbought pass says what it still brings. */
const PASS_LATE_MS = 3 * DAY_MS;

/**
 * What a premium pass bought now still brings (pass view `pv`, not owned): it only counts for this
 * season – the premium rewards of the tiers reached so far, the next season needs a new pass. A fact
 * for the last days before the season end, never a timer (§14.1 fair).
 */
function passLateText(pv) {
  const next = t('Saison {0} braucht einen neuen Pass.', fmtInt(pv.season + 1));
  const n = pv.premiumLocked;
  if (n > 1) return t('Gilt nur bis Saisonende: schaltet {0} Premium-Belohnungen der erreichten Stufen frei – {1}', fmtInt(n), next);
  if (n === 1) return t('Gilt nur bis Saisonende: schaltet die Premium-Belohnung der erreichten Stufe frei – {0}', next);
  if (pv.tier < 1) return t('Gilt nur bis Saisonende: noch keine Stufe erreicht – {0}', next);
  return t('Gilt nur bis Saisonende – {0}', next);
}

function premiumEntries(p, products, ms) {
  const store = storeProducts(products);
  const pu = isObj(p.purchases) ? p.purchases : {};
  // the season as syncSeason leaves it at ms (a season that just ended needs its own pass)
  const pv = passView(p, ms);
  const season = pv.season;
  const boost = boostInfo(p, ms);
  const ownedSkins = isObj(p.cosmetics) && Array.isArray(p.cosmetics.owned) ? p.cosmetics.owned : [];
  // 2.0: the bundle only while neither of its parts is owned (else it would sell one twice)
  const ids = Object.keys(isObj(CONFIG.products) ? CONFIG.products : {}).filter((id) => id !== 'bundle' || (pu.noads !== true && pu.starter !== true));
  return ids.map((id) => {
    const def = CONFIG.products[id];
    const skinOf = id !== 'starter' && def.type === 'nonconsumable' && isObj(def.grants) && typeof def.grants.skin === 'string' ? def.grants.skin : null;
    const s = store[id] || null;
    const isPass = id === 'pass';
    const pack = def.type === 'consumable'; // 2.0 credit packs and the booster: never owned
    let owned;
    if (isPass) owned = pv.premium === true;
    else if (skinOf) owned = ownedSkins.includes(skinOf); // 2.0 real-money skin
    else owned = pack ? false : pu[id] === true;
    // 2.0: the store's price only (productPrice) and nothing for sale that would take money for nothing
    const block = owned ? null : productBlock(p, id, ms, products);
    return {
      id,
      name: def.name,
      desc: def.desc,
      price: productPrice(id, products),
      type: def.type || 'nonconsumable',
      owned,
      ownedText: owned ? (isPass && season >= 1 ? t('{0} · Saison {1}', OWNED_TEXT.pass, season) : OWNED_TEXT[id] || t('GEKAUFT')) : null,
      restorable: !owned && !isPass && !pack && !!(s && s.owned === true),
      blocked: block !== null,
      blockedText: block ? block.text : null,
      credits: pack && isObj(def.grants) ? Number(def.grants.credits) || 0 : 0, // 2.0 credit pack amount
      // the pass is sold per season: which one and how long it still runs (null for the others)
      season: isPass ? season : null,
      endsAt: isPass ? pv.endsAt : null,
      endsInMs: isPass ? pv.endsInMs : null,
      // the season's skin theme belongs to what is bought: 'Saison 2 „Tiefsee“ · noch 26 Tage'
      validText: isPass
        ? pv.theme && pv.theme.name
          ? t('Saison {0} „{1}“ · noch {2}', fmtInt(season), pv.theme.name, formatCountdown(pv.endsInMs))
          : t('Saison {0} · noch {1}', fmtInt(season), formatCountdown(pv.endsInMs))
        : id === 'booster7' && boost.active
          ? t('Aktiv · noch {0}', boostLeftText(boost.msLeft))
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
      costText: cost === null ? t('MAX') : fmtInt(cost),
      affordable,
      missing,
      missingText: fmtInt(missing),
      // 2.0.1 (user decision 03.12.2026): a damage upgrade shows the run's damage multiplier now → after
      // the next level, like the Kernboost ('Schaden ×1,24 → ×1,30'): its +6 % are points of the base, in one
      // pool with Kernboost and Energiezelle – level 4 → 5 is +4,8 % of the real damage, not +6 %
      effectNow: damageUpgrade(def) ? t('Schaden {0}', fmtMul2(damageMulOf(atLevel(p, id, level)))) : upgradeEffectText(id, level),
      effectNext: cost === null ? null : damageUpgrade(def) ? fmtMul2(damageMulOf(atLevel(p, id, level + 1))) : upgradeEffectText(id, level + 1),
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
      mastery: weaponMasteryMark(p, id), // mastery part 2: the mark at the weapon's symbol (null below level 1)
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
  const ms = timeOf(now, p);
  return {
    credits,
    creditsText: fmtInt(credits),
    upgrades,
    characters: characterEntries(p, credits),
    weapons,
    abilities: abilityEntries(p, credits), // 2.0 Phase 5: the SPEZIAL tab
    skins: skinsView(p, ms),
    premium: premiumEntries(p, products, ms),
    overclock: overclockModel(p, credits),
  };
}

// ---------------------------------------------------------------------------------------------
// stage 3 screens

const DAILY_RULES = [
  ['kill', t('Gegner'), (v) => t('{0} Punkte je Gegner', fmtInt(v))],
  ['second', t('Zeit'), (v) => t('{0} Punkte je Sekunde', fmtInt(v))],
  ['level', t('Level'), (v) => t('{0} Punkte je Level', fmtInt(v))],
  ['miniBoss', t('Mini-Boss'), (v) => t('{0} Punkte je Mini-Boss', fmtInt(v))],
  ['boss', t('Zonen-Boss'), (v) => t('{0} Punkte', fmtInt(v))],
  ['extract', t('Extraktion'), (v) => t('{0} Punkte', fmtInt(v))],
];

/** One row of an own board (daily, 2.2 C weekly): the entry, formatted. */
function boardRow(p, e, i) {
  return {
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
    name: e.name || (typeof p.name === 'string' && p.name ? p.name : 'RUNNER'), // a name, the same in English
  };
}

export function dailyModel(profile, now) {
  const p = isObj(profile) ? profile : defaultProfile(0);
  const ms = timeOf(now, p);
  const info = dailyInfo(ms);
  const c = CONFIG.characters[info.characterId] || {};
  const zi = info.zoneIndex;
  const z = CONFIG.zones[zi] || CONFIG.zones[0];
  const charOwned = ownsCharacter(p, info.characterId);
  const zoneOpen = zi < zonesUnlockedOf(p);
  const board = dailyBoard(p, info.day).map((e, i) => boardRow(p, e, i));
  const best = dailyBest(p, info.day);
  const score = isObj(CONFIG.daily) && isObj(CONFIG.daily.score) ? CONFIG.daily.score : {};
  const rules = DAILY_RULES.filter(([key]) => finite(score[key]) && score[key] > 0).map(([key, label, text]) => ({ key, label, text: text(score[key]) }));
  const lent = [];
  if (!charOwned) lent.push(t('geliehener Runner'));
  if (!zoneOpen) lent.push(t('geliehene Zone'));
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
    reward: dailyReward(p),
    tries: dailyTriesView(p, ms),
    rules,
    rulesText: [t('Heat 0'), t('ohne Shop-Boni')].concat(lent).join(' · '),
  };
}

export function missionsModel(profile, now) {
  const p = isObj(profile) ? profile : defaultProfile(0);
  const ms = timeOf(now, p);
  const list = missionView(p, ms);
  const resetInMs = msUntilNextDay(ms);
  return {
    day: missionsDay(p, ms),
    list,
    swapsLeft: swapsLeft(p, ms),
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

// ---------------------------------------------------------------------------------------------
// 2.2 C weekly challenge (meta/weekly.js)

function weeklyMenu(p, ms) {
  const s = weeklyStatus(p, ms);
  return s ? { played: s.played, tier: s.tier } : null;
}

/** The fixed tier rewards (CONFIG.weekly.tiers – never × the zone factor): [{ credits, passXp }]. */
function weeklyTierRewards() {
  const list = isObj(CONFIG.weekly) && Array.isArray(CONFIG.weekly.tiers) ? CONFIG.weekly.tiers : [];
  const whole = (v) => (finite(v) && v > 0 ? Math.floor(v) : 0);
  return list.map((x) => ({ credits: whole(isObj(x) ? x.credits : 0), passXp: whole(isObj(x) ? x.passXp : 0) }));
}

/** What tier n asks for (CONFIG.weekly.goals): 'Ein Run von mindestens 1:00' … 'Besiege OVERSEER'. */
function weeklyGoalText(tier, zoneIndex) {
  const g = isObj(CONFIG.weekly) && isObj(CONFIG.weekly.goals) ? CONFIG.weekly.goals : {};
  const val = (k, d) => (finite(g[k]) && g[k] > 0 ? g[k] : d);
  if (tier === 1) return t('Ein Run von mindestens {0}', fmtTime(val('minTime', 60)));
  if (tier === 2) return t('Überlebe {0} oder extrahiere ab Portal {1}', fmtTime(val('surviveTime', 240)), fmtInt(val('extractPortal', 3)));
  const z = CONFIG.zones[zoneIndex];
  const boss = isObj(z) ? bossNameOf(z.boss) : '';
  return boss ? t('Besiege {0}', boss) : t('Besiege den Zonen-Boss');
}

export function weeklyModel(profile, now) {
  const p = isObj(profile) ? profile : defaultProfile(0);
  const ms = timeOf(now, p);
  const info = weeklyInfo(ms);
  if (!info) return null;
  const c = CONFIG.characters[info.characterId] || {};
  const zi = info.zoneIndex;
  const z = CONFIG.zones[zi] || CONFIG.zones[0];
  const charOwned = ownsCharacter(p, info.characterId);
  const zoneOpen = zi < zonesUnlockedOf(p);
  const status = weeklyStatus(p, ms);
  const tier = status ? status.tier : 0;
  const board = weeklyBoard(p, info.week).map((e, i) => boardRow(p, e, i));
  const best = weeklyBest(p, info.week);
  const lent = [];
  if (!charOwned) lent.push(t('geliehener Runner'));
  if (!zoneOpen) lent.push(t('geliehene Zone'));
  return {
    week: info.week,
    title: info.title,
    endsInMs: info.endsInMs,
    endsInText: formatCountdown(info.endsInMs),
    character: { id: info.characterId, name: String(c.name || info.characterId), title: String(c.title || ''), color: c.color || '#e8f6ff', borrowed: !charOwned },
    zone: { index: zi, name: z.name, palette: { ...z.palette }, bossName: bossNameOf(z.boss), borrowed: !zoneOpen },
    mutators: info.mutators.map((m) => ({ ...m })),
    tiers: weeklyTierRewards().map((r, i) => ({
      tier: i + 1,
      goalText: weeklyGoalText(i + 1, zi),
      credits: r.credits,
      passXp: r.passXp,
      rewardText: rewardText(r.credits, r.passXp),
      done: i + 1 <= tier,
    })),
    board,
    best,
    bestText: fmtInt(best),
    played: status ? status.played : false,
    runs: status ? status.runs : 0,
    tier,
    rulesText: [t('Heat 0'), t('ohne Shop-Boni'), t('beliebig viele Versuche')].concat(lent).join(' · '),
  };
}

export function weeklyResultModel(rw) {
  if (!isObj(rw) || typeof rw.week !== 'string') return null;
  const plan = weekPlan(rw.week);
  const zi = plan ? plan.zoneIndex : -1;
  const whole = (v) => (finite(v) && v > 0 ? Math.floor(v) : 0);
  const before = whole(rw.tierBefore);
  const after = Math.max(before, whole(rw.tier));
  const paid = Array.isArray(rw.paid) ? rw.paid.filter(isObj) : [];
  const reward = isObj(rw.reward) ? { credits: whole(rw.reward.credits), passXp: whole(rw.reward.passXp) } : null;
  return {
    week: rw.week,
    score: whole(rw.score),
    scoreText: fmtInt(whole(rw.score)),
    best: whole(rw.best),
    bestText: fmtInt(whole(rw.best)),
    isBest: rw.isBest === true,
    rank: whole(rw.rank),
    tierBefore: before,
    tier: after,
    tiers: weeklyTierRewards().map((r, i) => {
      const n = i + 1;
      const now = paid.find((x) => x.tier === n) || null;
      const earlier = n <= before;
      const credits = now ? whole(now.credits) : r.credits;
      const passXp = now ? whole(now.passXp) : r.passXp;
      return {
        tier: n,
        goalText: weeklyGoalText(n, zi),
        credits,
        passXp,
        rewardText: rewardText(credits, passXp),
        done: n <= after,
        paidNow: now !== null,
        earlier,
        statusText: now ? '+' + rewardText(credits, passXp) : earlier ? t('schon erhalten') : DASH,
      };
    }),
    reward: reward ? { ...reward, text: rewardText(reward.credits, reward.passXp) } : null,
  };
}

// --- 2.2 A: DER ABGRUND ------------------------------------------------------------------------

const ABYSS_FRAMES = new Set(['bronze', 'silver', 'gold', 'master']);
const abyssWhole = (v) => (finite(v) && v > 0 ? Math.floor(v) : 0);

/** MenuModel.abyss: the fifth tile – null while the abyss is closed (the menu stays exactly as it was). */
function abyssMenu(p) {
  if (!abyssUnlocked(p)) return null;
  const a = normAbyssBlock(p.abyss);
  const zone = isObj(CONFIG.abyss) && isObj(CONFIG.abyss.zone) ? CONFIG.abyss.zone : {};
  const next = abyssNext(a.best);
  return {
    selected: isObj(p.selected) && p.selected.abyss === true,
    best: a.best,
    time: a.time,
    frame: abyssFrame(a.best),
    title: abyssTitle(a.best),
    isNew: a.runs === 0,
    next,
    name: typeof zone.name === 'string' ? zone.name : '',
    desc: t('Endlos – wie tief kommst du?'),
    bestText: a.best > 0 ? t('Beste Tiefe {0}', a.best) : '',
    timeText: a.best > 0 ? fmtTime(a.time) : '',
    nextText: next !== null ? t('Nächster Titel bei Tiefe {0}', next) : '',
    palette: isObj(zone.palette) ? { ...zone.palette } : {},
  };
}

/**
 * 2.3 C/D: the wage line of an abyss run – „Lohn 450“, with pacts „Lohn 450 · 1 Pakt +20 %“ / „… · 2 Pakte +40 %“ (each
 * pact raises the wage by CONFIG.abyss.wage.pact). The results card and main.js's pause use it.
 */
export function abyssWageText(wage, pacts) {
  const W = isObj(CONFIG.abyss) && isObj(CONFIG.abyss.wage) ? CONFIG.abyss.wage : {};
  const step = finite(W.pact) && W.pact > 0 ? W.pact : 0;
  const base = t('Lohn {0}', fmtInt(abyssWhole(wage)));
  const n = Number.isInteger(pacts) && pacts > 0 ? pacts : 0;
  if (n === 0) return base;
  const pct = Math.round(step * n * 100);
  return base + ' · ' + (n === 1 ? t('1 Pakt +{0} %', pct) : t('{0} Pakte +{1} %', n, pct));
}

/** The results card of an abyss run (progression.applyRunResult reward.abyss) – null for any other run. */
export function abyssResultModel(ra) {
  if (!isObj(ra) || !Number.isInteger(ra.depth) || ra.depth < 1) return null;
  const depth = ra.depth;
  const time = abyssWhole(ra.time);
  const exited = ra.exited === true;
  const best = Math.max(depth, abyssWhole(ra.best));
  const isBest = ra.isBest === true;
  const frame = typeof ra.frame === 'string' && ABYSS_FRAMES.has(ra.frame) ? ra.frame : '';
  const title = typeof ra.title === 'string' ? ra.title : '';
  const next = Number.isInteger(ra.next) && ra.next > best ? ra.next : null;
  const wage = abyssWhole(ra.wage);
  const pacts = pactMarks(ra.pacts);
  return {
    depth,
    depthText: t('Tiefe {0}', depth),
    time,
    timeText: fmtTime(time),
    exited,
    headline: exited ? t('Ausgestiegen in Tiefe {0}', depth) : t('Gefallen in Tiefe {0}', depth),
    best,
    bestText: t('Beste Tiefe {0}', best),
    prevBest: abyssWhole(ra.prevBest),
    isBest,
    isBestText: isBest ? t('Neue beste Tiefe!') : '',
    frame,
    frameText: abyssFrameText(frame),
    title,
    titleText: title ? t('Titel „{0}“', title) : '',
    next,
    nextText: next !== null ? t('Nächster Titel bei Tiefe {0}', next) : '',
    wage,
    wageText: abyssWageText(wage, pacts.length),
    pacts,
  };
}

function scheduledMiniBoss(now) {
  const first = Number(CONFIG.bosses.miniFirstAt);
  const every = Number(CONFIG.bosses.miniEvery);
  if (!Number.isFinite(first)) return NaN;
  if (now < first) return first;
  return every > 0 ? first + (Math.floor((now - first) / every) + 1) * every : NaN;
}

/**
 * 2.0: which mini-boss comes next – JÄGER and PHALANX take turns (CONFIG.bosses.miniTypes, the
 * rotation of game/bosses.js miniTypeAt): the one after world.bossState.miniCount spawned so far,
 * without a boss state the one the schedule puts at `at`. A key of CONFIG.bosses or null.
 */
function nextMiniType(w, at) {
  const B = CONFIG.bosses;
  const list = Array.isArray(B.miniTypes) && B.miniTypes.length ? B.miniTypes : ['hunter'];
  const st = isObj(w.bossState) ? w.bossState : null;
  let n = st && Number.isInteger(st.miniCount) && st.miniCount >= 0 ? st.miniCount : -1;
  if (n < 0) {
    const first = Number(B.miniFirstAt);
    const every = Number(B.miniEvery);
    n = Number.isFinite(first) && every > 0 ? Math.max(0, Math.round((at - first) / every)) : 0;
  }
  const type = list[n % list.length];
  return typeof type === 'string' && isObj(B[type]) ? type : null;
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
  // 2.2 relics: Zeitdruck moves the zone boss (world.rules.bossAt; 0 = CONFIG's time)
  const zoneAt = isObj(w.rules) && finite(w.rules.bossAt) && w.rules.bossAt > 0 ? w.rules.bossAt : Number(B.zoneAt);
  if (zoneBoss && w.zoneBossDone !== true && w.bossKilled !== true && zoneAt > now && zoneAt - now <= THREAT_WINDOW) {
    threat = { kind: 'zone', id: zone.boss, name: String(zoneBoss.name || ''), inSeconds: Math.ceil(zoneAt - now) };
    at = zoneAt;
  }
  const mini = w.nextMiniBossAt === undefined ? scheduledMiniBoss(now) : w.nextMiniBossAt === null ? NaN : Number(w.nextMiniBossAt);
  const type = mini > now ? nextMiniType(w, mini) : null; // 2.0: JÄGER or PHALANX – never the wrong one
  if (type && mini - now <= THREAT_WINDOW && mini < at) {
    threat = { kind: 'mini', id: type, name: String(B[type].name || ''), inSeconds: Math.ceil(mini - now) };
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
  // 2.1: the zone's heat cap decides what an extraction does (progression.nextHeat)
  const zi = Number.isInteger(w.zoneIndex) ? w.zoneIndex : -1;
  const bossDone = w.bossKilled === true; // 2.1.3: only an extraction after the zone boss raises heat
  const heatAfterExtract = nextHeat(heat, 'extracted', daily, zi, bossDone);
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
    heatAfterDeath: nextHeat(heat, 'dead', daily, zi),
    time: finite(w.time) && w.time > 0 ? w.time : 0,
    final: !!(portal && portal.final),
    index: Number.isInteger(index) && index > 0 ? index : 0,
    daily,
    nextThreat: nextThreat(w),
    heatStep: heatStep(heat, heatAfterExtract),
    capText: daily ? null : heatCapText(heat, zi) || heatBossText(bossDone), // 2.1.3: or the zone boss still stands; 2.1: why extracting leaves heat as it is (the zone's cap), else null
  };
}

// ---------------------------------------------------------------------------------------------
// 2.1 mastery (M1): the window, the runner card's badge and the results row. Cosmetic only – read from
// profile.mastery through meta/mastery.js; titles and frames follow from the level, nothing is chosen.

function masteryXpText(info) {
  return info.max ? t('Maximum erreicht') : t('{0} / {1} XP', fmtInt(info.xp), fmtInt(info.next));
}

function ladderModel(kind, name, level, id) {
  return masteryLadder(kind, name, id).map((s) => ({
    level: s.level,
    roman: romanNumeral(s.level),
    levelText: masteryLevelLabel(s.level),
    xp: s.xp,
    xpText: t('{0} XP', fmtInt(s.xp)),
    reached: level >= s.level,
    rewards: s.rewards.map((r) => ({ kind: r.kind, id: r.id, text: r.text })),
  }));
}

/** Part 2: [{ id: style, name, on }] – what the runner may wear as its trail style. */
function trailChoices(p, id) {
  const worn = selectedTrail(p, id);
  return unlockedTrails(p, id).map((style) => ({ id: style, name: trailName(style), on: style === worn }));
}

/** One card of the window: a runner (kind 'runners') or a weapon (kind 'weapons'). */
function masteryEntry(p, kind, id) {
  const runner = kind === 'runners';
  const def = runner ? CONFIG.characters[id] : CONFIG.weapons[id];
  const name = isObj(def) && typeof def.name === 'string' && def.name ? def.name : id.toUpperCase();
  const info = masteryInfo(masteryXp(p, kind, id));
  const owned = runner ? ownsCharacter(p, id) : !isArsenalWeapon(id) || ownsWeapon(p, id);
  const rank = runner ? runnerRank(info.level) : weaponRank(info.level);
  // the one honest line of a card without XP: why it has none and how it gets some
  let state = 'active';
  let note = '';
  if (info.xp <= 0) {
    state = owned ? 'empty' : 'locked';
    if (runner) note = owned ? t('Noch keine XP – spiele einen Run mit {0}.', name) : t('Noch nicht freigeschaltet – {0} gibt es im Shop.', name);
    else note = owned ? t('Noch keine XP – halte die Waffe am Ende eines Runs.') : t('Noch nicht freigeschaltet – im Shop-Arsenal kaufen.');
  } else if (runner && !owned) {
    // the daily lends runners: their XP counts before the runner is bought
    note = t('Noch nicht gekauft – die XP aus der Daily bleiben dir.');
  }
  return {
    id,
    kind: runner ? 'runner' : 'weapon',
    name,
    color: isObj(def) && typeof def.color === 'string' ? def.color : '#3ef6ff',
    icon: runner ? 'ship' : isObj(def) && typeof def.icon === 'string' && def.icon ? def.icon : id,
    owned,
    state,
    note,
    level: info.level,
    maxLevel: info.maxLevel,
    max: info.max,
    levelText: masteryLevelLabel(info.level),
    rank,
    title: masteryTitle(name, rank),
    // only runner cards wear a frame (the menu's card); a weapon's mark outside this window: weaponMarksModel (part 2)
    frame: runner ? masteryFrame(info.level) : '',
    xp: info.xp,
    next: info.next,
    xpText: masteryXpText(info),
    pct: info.pct,
    ladder: ladderModel(kind, name, info.level, id),
    // part 2: the trail styles this runner has unlocked, the worn one marked (none unlocked: no row)
    trails: runner ? trailChoices(p, id) : [],
  };
}

/**
 * MasteryModel = { runners: [Entry], weapons: [Entry], goals: [Goal] }
 * Entry = { id, kind: 'runner' | 'weapon', name, color, icon, owned, state: 'active' | 'empty' | 'locked',
 *   note (the honest line without XP / for a runner not bought yet, else ''), level, maxLevel, max,
 *   levelText 'MEISTER IV' ('' at 0), rank, title 'VEX-Pilot' ('' without a rank), frame ('' for weapons),
 *   xp, next, xpText '1.250 / 1.700 XP' | 'Maximum erreicht', pct 0..1,
 *   ladder: [{ level, roman 'IV', levelText, xp, xpText, reached, rewards: [{ kind, id, text }] }] }
 * Goal = mastery.masteryGoals: { id, kind, level, title, have, total, done, pct, text, desc }
 */
export function masteryModel(profile) {
  const p = isObj(profile) ? profile : defaultProfile(0);
  return {
    runners: Object.keys(CONFIG.characters).map((id) => masteryEntry(p, 'runners', id)),
    weapons: Object.keys(CONFIG.weapons)
      .filter((id) => isObj(CONFIG.weapons[id]))
      .map((id) => masteryEntry(p, 'weapons', id)),
    goals: masteryGoals(p),
  };
}

/**
 * Mastery part 2 (ARCHITECTURE §35): the marks of every weapon with a mastery level, for the screens that get
 * their weapons from the run and not from a view model – the level-up / chest cards and the results list
 * (main.js passes it as opts.weaponMarks). { [weaponId]: { level, mark: 'IV', max, title } }; a weapon below
 * level 1 has no key. Cosmetic: read from profile.mastery each time, nothing is stored, the daily shows it too.
 */
export function weaponMarksModel(profile) {
  const out = {};
  for (const id of Object.keys(CONFIG.weapons)) {
    const m = weaponMasteryMark(profile, id);
    if (m) out[id] = m;
  }
  return out;
}

/** MenuModel.characters[i].mastery: the runner card's badge and frame; null for a runner not owned or without XP. */
function runnerMasteryBadge(p, id, owned) {
  if (!owned) return null;
  const info = masteryInfo(masteryXp(p, 'runners', id));
  if (info.xp <= 0) return null;
  const rank = runnerRank(info.level);
  const def = CONFIG.characters[id];
  return {
    level: info.level,
    levelText: masteryLevelLabel(info.level),
    pct: info.pct,
    max: info.max,
    frame: masteryFrame(info.level),
    title: masteryTitle(isObj(def) ? def.name : '', rank),
    xpText: masteryXpText(info),
  };
}

function runGainText(gain) {
  return t('+{0} XP', fmtInt(gain));
}

/**
 * The results row from RunReward.mastery (mastery.applyRunToMastery) – null when the run brought none:
 * { xp, runner: null | { id, name, color, gain, gainText '+118 XP', level, levelText, levelUp, title, pct,
 *   xpText }, weapons: [{ id, name, icon, color, gain, gainText, level, levelText, levelUp }],
 *   levelUps: [{ kind, id, name, level, levelText }] }
 */
export function masteryRunModel(mastery) {
  const m = isObj(mastery) ? mastery : null;
  if (!m) return null;
  const whole = (v) => (finite(v) && v > 0 ? Math.floor(v) : 0);
  const runnerOf = (r) => {
    if (!isObj(r) || typeof r.id !== 'string' || !hasOwn(CONFIG.characters, r.id) || whole(r.gain) <= 0) return null;
    const def = CONFIG.characters[r.id];
    const info = masteryInfo(r.xp);
    return {
      id: r.id,
      name: def.name,
      color: def.color,
      gain: whole(r.gain),
      gainText: runGainText(whole(r.gain)),
      level: info.level,
      levelText: masteryLevelLabel(info.level),
      levelUp: info.level > whole(r.levelBefore),
      title: masteryTitle(def.name, runnerRank(info.level)),
      pct: info.pct,
      xpText: masteryXpText(info),
    };
  };
  const weaponOf = (w) => {
    if (!isObj(w) || typeof w.id !== 'string' || !hasOwn(CONFIG.weapons, w.id) || !isObj(CONFIG.weapons[w.id]) || whole(w.gain) <= 0) return null;
    const def = CONFIG.weapons[w.id];
    const level = masteryLevel(w.xp);
    return {
      id: w.id,
      name: def.name,
      icon: def.icon || w.id,
      color: def.color,
      gain: whole(w.gain),
      gainText: runGainText(whole(w.gain)),
      level,
      levelText: masteryLevelLabel(level),
      levelUp: level > whole(w.levelBefore),
    };
  };
  const runner = runnerOf(m.runner);
  const weapons = (Array.isArray(m.weapons) ? m.weapons : []).slice(0, 8).map(weaponOf).filter(Boolean);
  if (!runner && !weapons.length) return null;
  const levelUps = (Array.isArray(m.levelUps) ? m.levelUps : [])
    .filter((u) => isObj(u) && (u.kind === 'runner' || u.kind === 'weapon') && typeof u.id === 'string')
    .map((u) => {
      // (own entries only: '__proto__' or 'constructor' is no runner – 2.1 review)
      const table = u.kind === 'runner' ? CONFIG.characters : CONFIG.weapons;
      const def = hasOwn(table, u.id) ? table[u.id] : null;
      const level = whole(u.level);
      return isObj(def) && level > 0 ? { kind: u.kind, id: u.id, name: def.name, level, levelText: masteryLevelLabel(level) } : null;
    })
    .filter(Boolean)
    .slice(0, 20);
  return { xp: whole(m.xp), runner, weapons, levelUps };
}

// ---------------------------------------------------------------------------------------------
// 2.2 relics (PLAN-2.2.md §2, meta/relics.js): the menu's RELIKT field, the picker and the results mark. The unlocks
// follow from the achievements; the profile keeps only the choice and the wins.

const RELIC_NONE = { icon: 'close', color: '#8a96b8' }; // the row and the field without a relic

function achievementById(id) {
  const list = Array.isArray(CONFIG.achievements) ? CONFIG.achievements : [];
  for (const a of list) if (isObj(a) && typeof id === 'string' && a.id === id) return a;
  return null;
}

/** 'Im Ion-Sturm ohne Wirkung' when relic `id` does nothing in zone `zoneIndex` (an index) or in some zone (no index). */
function relicNote(id, zoneIndex) {
  const quiet = Number.isInteger(zoneIndex) ? !relicActiveIn(id, zoneIndex) : CONFIG.zones.some((z, i) => !relicActiveIn(id, i));
  const notes = quiet ? [t('Im Ion-Sturm ohne Wirkung')] : [];
  // 2.2 C (measurement L, 09.12.2026): a relic the server does not judge – no entry in ranking.js RELIC_LIMITS (Stille:
  // its honest runs live past 20:00, LONG_RUN) – keeps its runs on the device (main.js onlinePath), so the player is told
  if (typeof id === 'string' && !Object.prototype.hasOwnProperty.call(RELIC_LIMITS, id)) notes.push(t('Nicht in der globalen Rangliste'));
  return notes.join(' · ');
}

/** MenuModel.relic: null while no relic is unlocked (the field stays hidden), else what the next run wears. */
function relicMenu(p, zoneIndex) {
  if (unlockedRelics(p).length === 0) return null;
  const mark = relicMark(selectedRelic(p));
  if (!mark) return { id: null, name: t('Kein Relikt'), icon: RELIC_NONE.icon, color: RELIC_NONE.color, note: '' };
  return { ...mark, note: relicNote(mark.id, zoneIndex) };
}

export function relicsModel(profile) {
  const p = isObj(profile) ? profile : defaultProfile(0);
  const sel = selectedRelic(p);
  const rows = [{ id: null, name: t('Kein Relikt'), desc: t('Ein normaler Run ohne Sonderregeln.'), icon: RELIC_NONE.icon, color: RELIC_NONE.color, unlocked: true, selected: sel === null }];
  for (const id of RELIC_IDS) {
    const def = relicDef(id);
    const mark = relicMark(id);
    const lock = achievementById(def.unlock);
    const win = achievementById(def.win);
    const title = win && isObj(win.reward) && typeof win.reward.title === 'string' ? win.reward.title : '';
    rows.push({
      id,
      name: mark.name,
      bad: typeof def.bad === 'string' ? def.bad : '',
      good: typeof def.good === 'string' ? def.good : '',
      icon: mark.icon,
      color: mark.color,
      unlocked: relicUnlocked(p, id),
      selected: id === sel,
      lockText: t('Freischalten: Erfolg „{0}“', lock && typeof lock.name === 'string' ? lock.name : ''),
      lockDesc: lock && typeof lock.desc === 'string' ? lock.desc : '',
      goal: win && typeof win.desc === 'string' ? win.desc : '',
      won: win !== null && isAchievementUnlocked(p, win.id),
      rewardText: title ? t('Titel „{0}“', title) : '',
      note: relicNote(id),
    });
  }
  return {
    selected: sel,
    rows,
    // 2.2 C: relic runs reach ALLZEIT over /v2 once the server knows it (a relic it does not judge says so in its row)
    info: [t('Kein Credit-Bonus: Heat, Meisterschaft und Credits wie in jedem Run.'), t('Daily und Woche spielen immer ohne Relikt.')],
  };
}

/** The results mark of the relic a run wore: { id, name, icon, color }, null without one (and for a daily). */
export function relicMarkModel(summary) {
  return relicMark(runRelicOf(summary));
}
