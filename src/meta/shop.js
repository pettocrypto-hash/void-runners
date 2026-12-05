// Meta shop (ARCHITECTURE §13.4, §14.5): permanent upgrades (CONFIG.shop.upgrades), characters
// (CONFIG.characters[id].cost), arsenal weapons (CONFIG.weapons[id].unlock) and – stage 3 – cosmetic
// skins for credits (cosmetics.buySkin), the menu selection and the MetaBonuses handed to createWorld.
// Pure: mutates only the profile passed in, no DOM, no Date. Every function tolerates a
// non-normalised profile (missing fields count as empty).
//
//   upgradeLevel(profile, id) → n (0..maxLevel) · upgradeMaxLevel(id) → n
//   upgradeCost(id, level) → number | null            price of level + 1; null = max (or unknown id)
//   canBuyUpgrade(profile, id) → { ok, reason: null | 'max' | 'credits' | 'unknown', cost }
//   buyUpgrade(profile, id) → { ok, reason, cost, level }   level = level after the call
//   canBuyCharacter(profile, id) / buyCharacter(profile, id)   same shapes; reason 'max' = owned;
//                                                     a bought character is selected right away
//   canBuyWeapon(profile, id) / buyWeapon(profile, id)          arsenal weapons only (unlock > 0)
//   buy(profile, kind: 'upgrade' | 'character' | 'weapon' | 'skin', id) → buy* result
//                                                     'skin' → cosmetics.buySkin: { ok, reason: null |
//                                                     'owned' | 'credits' | 'unknown' | 'notForSale',
//                                                     cost, level } (a bought skin is selected)
//   selectCharacter(profile, id) → boolean            only owned characters
//   selectZone(profile, index) → boolean              only unlocked zones
//   (2.1: computeMetaBonuses also returns mul: { damage?, maxHp? } – the factors of the worn skin's bonus, only
//    when the skin has one)
//   computeMetaBonuses(profile) → { add: { stat: n }, pct: { stat: n }, rerolls, revives,
//                                   retention, weapons: [id], abilities: { nova, dash, storm } }
//       add / pct = Σ mods × level (same format as passives, only non-zero stats);
//       rerolls / revives = Σ effect × level; retention = bonus share on top of
//       CONFIG.run.deathRetention, already capped at run.retentionMax − deathRetention;
//       weapons = bought arsenal ids (CONFIG order). effect.mining (the offline mining bot,
//       meta/mining.js) never reaches a run and is ignored here. abilities = the ability levels
//       (1..maxLevel, every CONFIG.abilities.order id; the simulation reads opts.meta.abilities).
//   deathRetention(bonus = 0) → share kept on death (base + bonus, capped at run.retentionMax)
//   creditsOf(profile) → int · grantCredits(profile, n) → balance (rewards / debug, clamped)
//   ownsCharacter / ownsWeapon(profile, id) → boolean · characterCost(id) / weaponCost(id) → n | null
//   isArsenalWeapon(id) → boolean · arsenalWeaponIds() → [id]
//   selectedCharacterId(profile) → id · zonesUnlockedOf(profile) → n · selectedZoneIndex(profile) → n
//   zoneHeatMax(zoneIndex) → n   2.1: the heat cap of a zone (CONFIG.zones[i].heatMax, at most heat.max)
//   countAffordable(profile) → n                      purchases possible right now (menu shop badge):
//                                                     upgrades, runners, arsenal weapons and the next
//                                                     Kernboost level – skins are optional cosmetics (a
//                                                     lasting dot for them would be noise; the SKINS tab
//                                                     shows affordability). Ability levels are not in
//                                                     here: the menu badge adds countAffordableAbilities
// 2.0 Phase 5 – special abilities (CONFIG.abilities, the SPEZIAL tab): level 1 is free and owned by
// everyone, costs[L − 1] buys level L. Separate from the shop upgrades: they never count for the
// Kernboost unlock (upgradesMaxed) nor for countAffordable.
//   abilityIds() → [id] (CONFIG.abilities.order) · isAbility(id) → boolean · abilityMaxLevel() → n
//   abilityLevel(profile, id) → n (1..maxLevel; 0 for an unknown id)
//   abilityCost(profile, id) → number | null           price of the next level; null = max (or unknown id)
//   canBuyAbility(profile, id) → { ok, reason: null | 'max' | 'credits' | 'unknown', cost }
//   buyAbility(profile, id) → { ok, reason, cost, level }   level = level after the call
//   buy(profile, 'ability', id) → buyAbility(profile, id)
//   abilityLevels(profile) → { [id]: level }           = computeMetaBonuses(profile).abilities
//   countAffordableAbilities(profile) → n              abilities whose next level is affordable (menu badge)
// Stage 4 – Kernboost (CONFIG.shop.overclock, ARCHITECTURE §15.6), the credit sink after the upgrades
// (2.0: capped at maxLevel 25; +0,02 on the damage multiplier per level – meta/views shows the real one):
//   upgradesMaxed(profile) → { done, total }           upgrades at their max level (the unlock condition)
//   overclockUnlocked(profile) → boolean               every CONFIG.shop.upgrades entry at max level – or
//                                                     unlocked before, for good: profile.overclockOpen or
//                                                     (2.0.4) a bought level. Weapons, abilities, runners
//                                                     and skins never count
//   markOverclockOpen(profile) → boolean               2.0.4: writes overclockOpen once it is unlocked (the
//                                                     purchase that completes the shop: buyUpgrade) – true =
//                                                     set just now
//   overclockLevel(profile) → n (0..max) · overclockMaxLevel() → n
//   overclockCost(level) → number | null               price of level + 1: baseCost × growth^level,
//                                                     rounded to 100; null at max (or without config)
//   canBuyOverclock(profile) / buyOverclock(profile) → { ok, reason: null | 'max' | 'locked' | 'credits'
//                                                     | 'unknown', cost } / + level (after the call);
//                                                     buyOverclock writes overclockOpen too (2.0.4)
//   buy(profile, 'overclock') → buyOverclock(profile)
//   computeMetaBonuses adds level × overclock.mods – bought levels always work and, since 2.0.4, keep
//   Kernboost open when a later update adds an upgrade. Never in the daily: createWorld
//   ({ daily: true }) drops every MetaBonus.
import { CONFIG } from '../config.js';
import { t } from '../core/i18n.js';
import { buySkin, wornSkinBonus } from './cosmetics.js';
import { MAX_CREDITS, defaultCharacterId, isFreeCharacter } from './profile.js';

const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const round9 = (v) => Math.round(v * 1e9) / 1e9; // 0.08 × 3 → 0.24, not 0.24000000000000002

function isObj(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function upgradeDef(id) {
  return typeof id === 'string' && hasOwn(CONFIG.shop.upgrades, id) ? CONFIG.shop.upgrades[id] : null;
}

function characterDef(id) {
  return typeof id === 'string' && hasOwn(CONFIG.characters, id) ? CONFIG.characters[id] : null;
}

/** Price from config: finite ≥ 0, rounded up to whole credits; anything else → null. */
function price(v) {
  const n = Number(v);
  return typeof v === 'number' && Number.isFinite(n) && n >= 0 ? Math.ceil(n) : null;
}

function fail(reason, cost) {
  return { ok: false, reason, cost };
}

export function creditsOf(profile) {
  const n = isObj(profile) ? Number(profile.credits) : NaN;
  return Number.isFinite(n) && n > 0 ? Math.min(MAX_CREDITS, Math.floor(n)) : 0;
}

/** Adds (or with a negative n removes) credits, clamped to 0..MAX_CREDITS. Returns the balance. */
export function grantCredits(profile, n) {
  if (!isObj(profile)) return 0;
  const add = Number.isFinite(Number(n)) ? Math.trunc(Number(n)) : 0;
  profile.credits = Math.max(0, Math.min(MAX_CREDITS, creditsOf(profile) + add));
  return profile.credits;
}

// ---------------------------------------------------------------------------------------------
// upgrades

export function upgradeMaxLevel(id) {
  const def = upgradeDef(id);
  if (!def) return 0;
  const m = Math.floor(Number(def.maxLevel));
  return m > 0 ? m : Array.isArray(def.cost) ? def.cost.length : 0;
}

export function upgradeLevel(profile, id) {
  if (!upgradeDef(id) || !isObj(profile) || !isObj(profile.upgrades)) return 0;
  const n = Number(profile.upgrades[id]);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.min(upgradeMaxLevel(id), Math.floor(n));
}

export function upgradeCost(id, level) {
  const def = upgradeDef(id);
  if (!def) return null;
  const n = Number(level);
  const l = Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
  if (l >= upgradeMaxLevel(id) || !Array.isArray(def.cost)) return null;
  return price(def.cost[l]);
}

export function canBuyUpgrade(profile, id) {
  if (!upgradeDef(id) || !isObj(profile)) return fail('unknown', null);
  const cost = upgradeCost(id, upgradeLevel(profile, id));
  if (cost === null) return fail('max', null);
  if (creditsOf(profile) < cost) return fail('credits', cost);
  return { ok: true, reason: null, cost };
}

export function buyUpgrade(profile, id) {
  const check = canBuyUpgrade(profile, id);
  const level = upgradeLevel(profile, id);
  if (!check.ok) return { ok: false, reason: check.reason, cost: check.cost, level };
  profile.credits = creditsOf(profile) - check.cost;
  if (!isObj(profile.upgrades)) profile.upgrades = {};
  profile.upgrades[id] = level + 1;
  // 2.0.4 review: the level that completes the shop writes the Kernboost unlock at once – before, only the
  // next load did, and an update with a new upgrade in between locked it again
  markOverclockOpen(profile);
  return { ok: true, reason: null, cost: check.cost, level: level + 1 };
}

// ---------------------------------------------------------------------------------------------
// characters

export function characterCost(id) {
  const def = characterDef(id);
  if (!def) return null;
  return price(def.cost) ?? 0; // no price = free
}

export function ownsCharacter(profile, id) {
  if (!characterDef(id)) return false;
  if (isFreeCharacter(id)) return true;
  return isObj(profile) && Array.isArray(profile.characters) && profile.characters.indexOf(id) >= 0;
}

export function canBuyCharacter(profile, id) {
  if (!characterDef(id) || !isObj(profile)) return fail('unknown', null);
  if (ownsCharacter(profile, id)) return fail('max', null);
  const cost = characterCost(id);
  if (creditsOf(profile) < cost) return fail('credits', cost);
  return { ok: true, reason: null, cost };
}

export function buyCharacter(profile, id) {
  const check = canBuyCharacter(profile, id);
  if (!check.ok) return { ok: false, reason: check.reason, cost: check.cost, level: ownsCharacter(profile, id) ? 1 : 0 };
  profile.credits = creditsOf(profile) - check.cost;
  profile.characters = addInOrder(profile.characters, id, Object.keys(CONFIG.characters));
  selectCharacter(profile, id); // a new ship is what the player wants to fly next
  return { ok: true, reason: null, cost: check.cost, level: 1 };
}

export function selectCharacter(profile, id) {
  if (!isObj(profile) || !ownsCharacter(profile, id)) return false;
  if (!isObj(profile.selected)) profile.selected = { character: id, zone: 0 };
  profile.selected.character = id;
  return true;
}

export function selectedCharacterId(profile) {
  const id = isObj(profile) && isObj(profile.selected) ? profile.selected.character : null;
  return ownsCharacter(profile, id) ? id : defaultCharacterId();
}

// ---------------------------------------------------------------------------------------------
// arsenal weapons

export function isArsenalWeapon(id) {
  return typeof id === 'string' && hasOwn(CONFIG.weapons, id) && Number(CONFIG.weapons[id].unlock) > 0;
}

export function arsenalWeaponIds() {
  return Object.keys(CONFIG.weapons).filter(isArsenalWeapon);
}

export function weaponCost(id) {
  return isArsenalWeapon(id) ? price(CONFIG.weapons[id].unlock) : null;
}

export function ownsWeapon(profile, id) {
  return isArsenalWeapon(id) && isObj(profile) && Array.isArray(profile.weapons) && profile.weapons.indexOf(id) >= 0;
}

export function canBuyWeapon(profile, id) {
  if (!isArsenalWeapon(id) || !isObj(profile)) return fail('unknown', null);
  if (ownsWeapon(profile, id)) return fail('max', null);
  const cost = weaponCost(id);
  if (creditsOf(profile) < cost) return fail('credits', cost);
  return { ok: true, reason: null, cost };
}

export function buyWeapon(profile, id) {
  const check = canBuyWeapon(profile, id);
  if (!check.ok) return { ok: false, reason: check.reason, cost: check.cost, level: ownsWeapon(profile, id) ? 1 : 0 };
  profile.credits = creditsOf(profile) - check.cost;
  profile.weapons = addInOrder(profile.weapons, id, Object.keys(CONFIG.weapons));
  return { ok: true, reason: null, cost: check.cost, level: 1 };
}

/** One entry point for the shop UI: onBuy(kind, id). */
export function buy(profile, kind, id) {
  if (kind === 'upgrade') return buyUpgrade(profile, id);
  if (kind === 'character') return buyCharacter(profile, id);
  if (kind === 'weapon') return buyWeapon(profile, id);
  if (kind === 'skin') return buySkin(profile, id);
  if (kind === 'overclock') return buyOverclock(profile);
  if (kind === 'ability') return buyAbility(profile, id);
  return { ok: false, reason: 'unknown', cost: null, level: 0 };
}

// ---------------------------------------------------------------------------------------------
// Kernboost (stage 4)

const MAX_OVERCLOCK = 1000; // sanity cap for the config value

function overclockDef() {
  return isObj(CONFIG.shop.overclock) ? CONFIG.shop.overclock : null;
}

export function overclockMaxLevel() {
  const def = overclockDef();
  const m = def ? Math.floor(Number(def.maxLevel)) : 0;
  return Number.isFinite(m) && m > 0 ? Math.min(MAX_OVERCLOCK, m) : 0;
}

export function overclockLevel(profile) {
  const n = isObj(profile) ? Number(profile.overclock) : NaN;
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.min(overclockMaxLevel(), Math.floor(n));
}

export function upgradesMaxed(profile) {
  let done = 0;
  let total = 0;
  for (const id in CONFIG.shop.upgrades) {
    total++;
    if (upgradeLevel(profile, id) >= upgradeMaxLevel(id)) done++;
  }
  return { done, total };
}

/**
 * Kernboost can be bought: every upgrade at max – or it was unlocked before, for good (user decision
 * 02.12.2026): profile.overclockOpen (a 1.1.2 player who had it, anyone who once had every upgrade at max)
 * or, 2.0.4 review, a bought level (levels were only ever sold while it was open – a save that reached
 * the disk before its flag never locks again). Weapons, abilities, runners and skins never count.
 */
export function overclockUnlocked(profile) {
  if (overclockMaxLevel() <= 0) return false;
  if (isObj(profile) && profile.overclockOpen === true) return true;
  if (overclockLevel(profile) > 0) return true;
  const m = upgradesMaxed(profile);
  return m.total > 0 && m.done === m.total;
}

/**
 * 2.0.4: writes the unlock into the profile (overclockOpen = true) once Kernboost is unlocked – every path
 * that hands out upgrade levels calls it, so the save holds the unlock before an update can add an
 * upgrade. → true when the flag was set just now.
 */
export function markOverclockOpen(profile) {
  if (!isObj(profile) || profile.overclockOpen === true || !overclockUnlocked(profile)) return false;
  profile.overclockOpen = true;
  return true;
}

export function overclockCost(level) {
  const def = overclockDef();
  if (!def) return null;
  const n = Number(level);
  const l = Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
  if (l >= overclockMaxLevel()) return null;
  const base = Number(def.baseCost);
  const growth = Number(def.growth);
  if (!Number.isFinite(base) || base <= 0 || !Number.isFinite(growth) || growth < 1) return null;
  // × (1 + 1e-12): 20000 × 1.15² is 26449.999… in floating point – the price list says 26.500
  return Math.max(100, Math.round(((base * growth ** l) / 100) * (1 + 1e-12)) * 100);
}

export function canBuyOverclock(profile) {
  if (!overclockDef() || !isObj(profile)) return fail('unknown', null);
  const cost = overclockCost(overclockLevel(profile));
  if (cost === null) return fail('max', null);
  if (!overclockUnlocked(profile)) return fail('locked', cost);
  if (creditsOf(profile) < cost) return fail('credits', cost);
  return { ok: true, reason: null, cost };
}

export function buyOverclock(profile) {
  const check = canBuyOverclock(profile);
  const level = overclockLevel(profile);
  if (!check.ok) return { ok: false, reason: check.reason, cost: check.cost, level };
  profile.credits = creditsOf(profile) - check.cost;
  profile.overclock = level + 1;
  // 2.0.4: the unlock is part of the save from now on (an older 2.0.x reads only the flag)
  profile.overclockOpen = true;
  return { ok: true, reason: null, cost: check.cost, level: level + 1 };
}

// ---------------------------------------------------------------------------------------------
// special abilities (2.0 Phase 5)

const MAX_ABILITY_LEVEL = 99; // sanity cap for the config value

function abilitiesDef() {
  return isObj(CONFIG.abilities) ? CONFIG.abilities : null;
}

export function abilityIds() {
  const A = abilitiesDef();
  if (!A || !Array.isArray(A.order)) return [];
  return A.order.filter((id, i) => typeof id === 'string' && hasOwn(A, id) && isObj(A[id]) && A.order.indexOf(id) === i);
}

export function isAbility(id) {
  return abilityIds().indexOf(id) >= 0;
}

export function abilityMaxLevel() {
  const A = abilitiesDef();
  const m = A ? Math.floor(Number(A.maxLevel)) : 0;
  return Number.isFinite(m) && m > 1 ? Math.min(MAX_ABILITY_LEVEL, m) : 1;
}

export function abilityLevel(profile, id) {
  if (!isAbility(id)) return 0;
  const n = isObj(profile) && isObj(profile.abilities) ? Number(profile.abilities[id]) : NaN;
  if (!Number.isFinite(n) || n < 1) return 1; // level 1 is everyone's
  return Math.min(abilityMaxLevel(), Math.floor(n));
}

/** 2.0: the ability is unlocked – the boss of its CONFIG.abilities[id].unlockZone is beaten (no zone: always). */
export function abilityUnlocked(profile, id) {
  if (!isAbility(id)) return false;
  const z = abilitiesDef()[id].unlockZone;
  if (!Number.isInteger(z) || z < 0) return true;
  const zb = isObj(profile) && Array.isArray(profile.zoneBest) ? profile.zoneBest[z] : null;
  return isObj(zb) && zb.cleared === true;
}

/** 2.0: the abilities a run starts without (createWorld lockedAbilities) – CONFIG order. */
export function lockedAbilities(profile) {
  return abilityIds().filter((id) => !abilityUnlocked(profile, id));
}

/**
 * 2.0.1: what a run passes as lockedAbilities – none in the daily: there everyone has all three special
 * abilities at level 1, the same start for every player (user decision 03.12.2026; before, a new player
 * played the daily without them while a veteran had all three on the same seed and board).
 */
export function runLockedAbilities(profile, daily) {
  return daily === true ? [] : lockedAbilities(profile);
}

/** 2.0: how a locked ability is unlocked ('Besiege den Boss von NEON-DISTRIKT'); null when unlocked. */
export function abilityUnlockText(profile, id) {
  if (!isAbility(id) || abilityUnlocked(profile, id)) return null;
  const z = abilitiesDef()[id].unlockZone;
  const zone = Array.isArray(CONFIG.zones) ? CONFIG.zones[z] : null;
  return t('Besiege den Boss von {0}', zone && zone.name ? String(zone.name) : t('Zone {0}', z + 1));
}

export function abilityCost(profile, id) {
  if (!isAbility(id)) return null;
  const level = abilityLevel(profile, id);
  if (level >= abilityMaxLevel()) return null;
  const costs = abilitiesDef()[id].costs;
  return Array.isArray(costs) ? price(costs[level]) : null; // costs[L − 1] buys L: the next one is costs[level]
}

export function canBuyAbility(profile, id) {
  if (!isAbility(id) || !isObj(profile)) return fail('unknown', null);
  const cost = abilityCost(profile, id);
  if (cost === null) return fail('max', null);
  if (!abilityUnlocked(profile, id)) return fail('locked', cost); // 2.0: unlocked through progress first
  if (creditsOf(profile) < cost) return fail('credits', cost);
  return { ok: true, reason: null, cost };
}

export function buyAbility(profile, id) {
  const check = canBuyAbility(profile, id);
  const level = abilityLevel(profile, id);
  if (!check.ok) return { ok: false, reason: check.reason, cost: check.cost, level };
  profile.credits = creditsOf(profile) - check.cost;
  if (!isObj(profile.abilities)) profile.abilities = {};
  profile.abilities[id] = level + 1;
  return { ok: true, reason: null, cost: check.cost, level: level + 1 };
}

/** { [id]: level } for every ability (CONFIG order) – what a run plays with (computeMetaBonuses). */
export function abilityLevels(profile) {
  const out = {};
  for (const id of abilityIds()) out[id] = abilityLevel(profile, id);
  return out;
}

/** Abilities whose next level the player can afford right now (the menu's SHOP dot adds these). */
export function countAffordableAbilities(profile) {
  let n = 0;
  for (const id of abilityIds()) if (canBuyAbility(profile, id).ok) n++;
  return n;
}

/** Adds id to a list kept in config order (ids the config does not know stay at the end). */
function addInOrder(list, id, order) {
  const out = Array.isArray(list) ? list.slice() : [];
  if (out.indexOf(id) < 0) out.push(id);
  const rank = (v) => {
    const i = order.indexOf(v);
    return i < 0 ? order.length : i;
  };
  return out.sort((a, b) => rank(a) - rank(b));
}

// ---------------------------------------------------------------------------------------------
// zones

export function zonesUnlockedOf(profile) {
  const max = Math.max(1, CONFIG.zones.length);
  const n = isObj(profile) ? Math.floor(Number(profile.zonesUnlocked)) : 1;
  return Number.isFinite(n) ? Math.max(1, Math.min(max, n)) : 1;
}

/**
 * 2.1 (the user's decision 11 of 04.12.2026, PLAN-2.1.md §4): what the daily bonus, the daily challenge and the
 * missions pay grows with the highest zone the profile has opened (CONFIG.zones[i].rewardMul: ×1 / 1,5 / 2,2 / 3),
 * so these rewards keep their weight beside what a run in a later zone brings. Never below 1.
 */
export function zoneRewardMul(profile) {
  const zone = CONFIG.zones[zonesUnlockedOf(profile) - 1];
  const m = isObj(zone) ? Number(zone.rewardMul) : 1;
  return Number.isFinite(m) && m > 1 ? m : 1;
}

/**
 * The credits such a reward of `credits` pays this profile: × zoneRewardMul, whole – and in steps of 10 once the
 * factor applies („+260 Credits“, not „+264“). Never less than the reward itself.
 */
export function zoneReward(profile, credits) {
  const base = typeof credits === 'number' && Number.isFinite(credits) && credits > 0 ? Math.floor(credits) : 0;
  const m = zoneRewardMul(profile);
  return m > 1 ? Math.max(base, Math.round((base * m) / 10) * 10) : base;
}

export function selectZone(profile, index) {
  if (!isObj(profile) || !Number.isInteger(index) || index < 0 || index >= zonesUnlockedOf(profile)) return false;
  if (!isObj(profile.selected)) profile.selected = { character: selectedCharacterId(profile), zone: index };
  profile.selected.zone = index;
  return true;
}

/** Selected zone, clamped to the unlocked ones (like normalizeProfile). */
export function selectedZoneIndex(profile) {
  const z = isObj(profile) && isObj(profile.selected) ? Number(profile.selected.zone) : 0;
  if (!Number.isFinite(z)) return 0;
  return Math.max(0, Math.min(zonesUnlockedOf(profile) - 1, Math.floor(z)));
}

/**
 * 2.1: the highest heat a run in zone `zoneIndex` plays at, and the highest an extraction there raises the
 * profile's heat to (CONFIG.zones[i].heatMax, never above CONFIG.heat.max). A zone without a cap: heat.max.
 * The simulation clamps a run the same way (game/world.js zoneHeatMax). 2.1 review: an index that is no zone
 * means the zone createWorld would play (it clamps `zoneIndex | 0` into the list) – it used to mean „no cap“,
 * so a summary with a broken zone index lifted heat past every cap.
 */
export function zoneHeatMax(zoneIndex) {
  const m = Math.floor(Number(CONFIG.heat && CONFIG.heat.max));
  const max = m > 0 ? m : 0;
  const zone = CONFIG.zones[Math.max(0, Math.min(CONFIG.zones.length - 1, zoneIndex | 0))];
  return isObj(zone) && typeof zone.heatMax === 'number' && zone.heatMax >= 0 ? Math.min(max, Math.floor(zone.heatMax)) : max;
}

// ---------------------------------------------------------------------------------------------
// bonuses

/** Share of run credits kept on death: CONFIG.run.deathRetention + bonus, capped at retentionMax. */
export function deathRetention(bonus = 0) {
  const base = Number(CONFIG.run.deathRetention) || 0;
  const cap = Number.isFinite(Number(CONFIG.run.retentionMax)) ? Number(CONFIG.run.retentionMax) : base;
  const b = Number.isFinite(Number(bonus)) && Number(bonus) > 0 ? Number(bonus) : 0;
  return round9(Math.max(0, Math.min(Math.max(base, cap), base + b)));
}

/** Adds `mods` × lvl to the add / pct sums (known stats only). */
function addMods(add, pct, mods, lvl) {
  const statKeys = CONFIG.stats.base;
  if (!isObj(mods)) return;
  if (isObj(mods.add)) {
    for (const k in mods.add) if (hasOwn(statKeys, k) && Number.isFinite(mods.add[k])) add[k] = (add[k] || 0) + mods.add[k] * lvl;
  }
  if (isObj(mods.pct)) {
    for (const k in mods.pct) if (hasOwn(statKeys, k) && Number.isFinite(mods.pct[k])) pct[k] = (pct[k] || 0) + mods.pct[k] * lvl;
  }
}

export function computeMetaBonuses(profile) {
  const add = {};
  const pct = {};
  let rerolls = 0;
  let revives = 0;
  let retention = 0;
  for (const id in CONFIG.shop.upgrades) {
    const lvl = upgradeLevel(profile, id);
    if (!lvl) continue;
    const def = CONFIG.shop.upgrades[id];
    addMods(add, pct, def.mods, lvl);
    const fx = isObj(def.effect) ? def.effect : null; // effect.mining: offline only, not a run bonus
    if (fx) {
      if (Number.isFinite(fx.rerolls)) rerolls += fx.rerolls * lvl;
      if (Number.isFinite(fx.revives)) revives += fx.revives * lvl;
      if (Number.isFinite(fx.retention)) retention += fx.retention * lvl;
    }
  }
  const oc = overclockLevel(profile); // stage 4: bought Kernboost levels
  if (oc > 0) addMods(add, pct, overclockDef().mods, oc);
  for (const k in add) if ((add[k] = round9(add[k])) === 0) delete add[k];
  for (const k in pct) if ((pct[k] = round9(pct[k])) === 0) delete pct[k];
  const base = Number(CONFIG.run.deathRetention) || 0;
  const out = {
    add,
    pct,
    rerolls: Math.max(0, Math.floor(rerolls + 1e-9)),
    revives: Math.max(0, Math.floor(revives + 1e-9)),
    retention: round9(deathRetention(retention) - base),
    weapons: arsenalWeaponIds().filter((id) => ownsWeapon(profile, id)),
    abilities: abilityLevels(profile), // 2.0 Phase 5: levels 1..max (the daily plays at 1: createWorld)
  };
  // 2.1 (user decision 04.12.2026): the skin the profile wears may bring a bonus (cosmetics.skinBonus). It is a
  // factor on the run's final stat – „+10 % Schaden“ is 10 % more damage, whatever upgrades and passives add – so
  // it stays apart from the pct pool (game/stats.js multiplies it in last). Only present when there is one; the
  // daily drops it with every other meta bonus (createWorld).
  const worn = wornSkinBonus(profile);
  if (worn) {
    // mastery part 2: a shorter cooldown is a factor below 1; crit chance is points on top (meta.plus), since
    // a factor on a chance of 5 % would add next to nothing
    for (const k in worn) {
      if (k === 'crit') out.plus = { crit: round9(worn[k]) };
      else {
        if (!out.mul) out.mul = {};
        out.mul[k] = round9(k === 'cooldown' ? 1 - worn[k] : 1 + worn[k]);
      }
    }
  }
  return out;
}

/** Number of purchases the player can afford right now (dot on the SHOP button). */
export function countAffordable(profile) {
  let n = 0;
  for (const id in CONFIG.shop.upgrades) if (canBuyUpgrade(profile, id).ok) n++;
  for (const id in CONFIG.characters) if (canBuyCharacter(profile, id).ok) n++;
  for (const id of arsenalWeaponIds()) if (canBuyWeapon(profile, id).ok) n++;
  if (canBuyOverclock(profile).ok) n++; // the next Kernboost level (a run upgrade like the others)
  return n;
}
