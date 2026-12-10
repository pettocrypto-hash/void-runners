// Level-up cards (seeded via world.rngCards), applying them, rerolls and evolutions (ARCHITECTURE §5.7)
// and boss chests (§13.1): a chest offer ('TRUHE', world.choiceSource = 'chest') guarantees a possible
// evolution, prefers owned items and raises them by CONFIG.chest.levels at once (rarity one tier up).
// Chests take precedence over pending level-ups.
// 2.2 relics (world.rules, game/rules.js): Eine Waffe keeps the run to its start weapon (weaponSlots), raises it by
// weaponSteps levels per level-up card (chests keep theirs) and deals no credit filler (creditFill).
// 2.2 A (DER ABGRUND): a credit card banks through abyss.bankCredits. 2.3 C: the abyss pays its wage only – no credit
// filler there; 2.3 B/D: its heal card says what it heals (the heal load, Blutdurst: nothing).
import { CONFIG } from '../config.js';
import { NUM, t } from '../core/i18n.js';
import { createWeapon, refreshWeapon } from './weapons.js';
import { recomputeStats } from './stats.js';
import { healPlayer } from './player.js';
import { abyssHealMul, bankCredits } from './abyss.js';

const RARITY_BY_LEVEL = ['common', 'common', 'common', 'common', 'rare', 'epic'];
const RARITY_UP = { common: 'rare', rare: 'epic', epic: 'epic', legendary: 'legendary' };

function weaponRarity(level, isNew) {
  if (isNew) return 'rare';
  return RARITY_BY_LEVEL[Math.min(level, 5)];
}

function passiveRarity(level) {
  return RARITY_BY_LEVEL[Math.min(level, 5)];
}

export function findWeapon(world, id) {
  const ws = world.weapons;
  for (let i = 0; i < ws.length; i++) if (ws[i].id === id) return ws[i];
  return null;
}

export function passiveCount(world) {
  let n = 0;
  for (const id in world.passives) if (world.passives[id] > 0) n++;
  return n;
}

/** Weapons that may evolve now: max level, not evolved, required passive owned. */
export function evolutionCandidates(world, out = []) {
  out.length = 0;
  const ws = world.weapons;
  for (let i = 0; i < ws.length; i++) {
    const w = ws[i];
    const cfg = CONFIG.weapons[w.id];
    const evo = cfg.evolution;
    if (!evo || w.evolved || w.level < cfg.maxLevel) continue;
    if ((world.passives[evo.requires] || 0) > 0) out.push(w);
  }
  return out;
}

function weaponCard(id, level, isNew) {
  const cfg = CONFIG.weapons[id];
  return {
    kind: isNew ? 'weapon' : 'upgrade',
    id,
    level,
    maxLevel: cfg.maxLevel,
    name: cfg.name,
    desc: cfg.levels[level - 1].desc,
    icon: cfg.icon,
    color: cfg.color,
    rarity: weaponRarity(level, isNew),
  };
}

function passiveCard(id, level) {
  const cfg = CONFIG.passives[id];
  return {
    kind: 'passive',
    id,
    level,
    maxLevel: cfg.maxLevel,
    name: cfg.name,
    desc: cfg.levels[level - 1].desc,
    icon: cfg.icon,
    color: cfg.color,
    rarity: passiveRarity(level),
  };
}

function evolutionCard(w) {
  const cfg = CONFIG.weapons[w.id];
  const evo = cfg.evolution;
  return {
    kind: 'evolution',
    id: evo.id,
    weaponId: w.id,
    level: cfg.maxLevel,
    maxLevel: cfg.maxLevel,
    name: evo.name,
    desc: evo.desc,
    icon: evo.icon,
    color: evo.color,
    rarity: 'legendary',
  };
}

function healCard(world) {
  const pct = Math.round(CONFIG.run.healCard * 100);
  const card = {
    kind: 'heal',
    id: 'heal',
    level: 0,
    maxLevel: 0,
    name: t('Reparatur'),
    desc: t('Stellt {0} % deiner HP wieder her.', pct),
    icon: 'heal',
    color: CONFIG.colors.heal,
    rarity: 'common',
  };
  if (world.abyss) {
    // 2.3 B/D: what it really heals there (healPlayer × abyssHealMul) – the card's text and its HP chip (ui/data.js
    // reads share); every other run's card is the same object as before
    const share = CONFIG.run.healCard * abyssHealMul(world);
    card.share = share;
    if (share > 0) card.desc = t('Stellt {0} % deiner HP wieder her.', Math.round(share * 100));
    else card.desc = t('Heilt nichts – Blutdurst.');
  }
  return card;
}

function creditsCard(world, mul = 1) {
  // 2.1.2: × mods.pay – the card shows what it banks (the daily banks less than it drops)
  const v = Math.round(CONFIG.run.creditsCard * mul * world.stats.creditGain * world.mods.credits * (world.mods.cache ?? 1) * (world.mods.pay ?? 1));
  return {
    kind: 'credits',
    id: 'credits',
    level: 0,
    maxLevel: 0,
    name: t('Datencache'),
    desc: t('+{0} Credits.', v),
    icon: 'credits',
    color: CONFIG.colors.credit,
    rarity: 'common',
    value: v,
  };
}

/** Arsenal weapons (CONFIG.weapons[id].unlock > 0) are offered only once bought (opts.meta.weapons). */
export function isWeaponUnlocked(world, id) {
  const cfg = CONFIG.weapons[id];
  if (!cfg) return false;
  if (!(cfg.unlock > 0)) return true;
  const list = world.meta && world.meta.weapons;
  return Array.isArray(list) && list.indexOf(id) >= 0;
}

/** 2.2 relics: the weapons a run may carry (Eine Waffe: 1, the start weapon). */
function slotsOf(world) {
  return world.rules && world.rules.weaponSlots > 0 ? world.rules.weaponSlots : CONFIG.run.weaponSlots;
}

/** All non-evolution options for the current build, with selection weights. */
function collectOptions(world, cards, weights) {
  const cw = CONFIG.cards.weights;
  const run = CONFIG.run;
  const slots = slotsOf(world);
  const steps = world.rules ? world.rules.weaponSteps : 1; // 2.2 relics: Eine Waffe's levels per card
  for (const id in CONFIG.weapons) {
    const cfg = CONFIG.weapons[id];
    const w = findWeapon(world, id);
    if (w === null) {
      if (world.weapons.length < slots && isWeaponUnlocked(world, id)) {
        cards.push(weaponCard(id, 1, true));
        weights.push(cw.newWeapon);
      }
    } else if (w.level < cfg.maxLevel) {
      const c = weaponCard(id, w.level + 1, false);
      cards.push(steps > 1 ? jumpCard(c, cfg, w.level, steps) : c);
      weights.push(cw.upgrade);
    }
  }
  const slotsFree = passiveCount(world) < run.passiveSlots;
  for (const id in CONFIG.passives) {
    const cfg = CONFIG.passives[id];
    const lvl = world.passives[id] || 0;
    if (lvl === 0) {
      if (slotsFree) {
        cards.push(passiveCard(id, 1));
        weights.push(cw.newPassive);
      }
    } else if (lvl < cfg.maxLevel) {
      cards.push(passiveCard(id, lvl + 1));
      weights.push(cw.passiveUp);
    }
  }
}

const SIGNED_NUM = /[+-]\d+(?:[.,]\d+)?/g; // '+25', '-7', '+0,3' (German comma, English point)
const NUM_SLOT = '\u0001'; // placeholder for a signed number in a level-text template
const NUM_SLOTS = /\u0001/g;
const toNum = (s) => parseFloat(s.replace(',', '.'));

/**
 * Level texts that differ only in their signed numbers (every passive): the values added up
 * ('+25 % Sammelradius.' twice → '+50 % Sammelradius.'); stats and weapon deltas stack additively
 * (stats.js, weapons.js). Otherwise null.
 */
function summedDesc(levels, from, to) {
  const first = levels[from].desc;
  const tokens = first.match(SIGNED_NUM);
  if (tokens === null) return null;
  const tpl = first.replace(SIGNED_NUM, NUM_SLOT);
  const sum = tokens.map(toNum);
  for (let i = from + 1; i < to; i++) {
    const d = levels[i].desc;
    if (d.replace(SIGNED_NUM, NUM_SLOT) !== tpl) return null;
    const m = d.match(SIGNED_NUM);
    for (let k = 0; k < sum.length; k++) sum[k] += toNum(m[k]);
  }
  let k = 0;
  return tpl.replace(NUM_SLOTS, () => {
    const v = Math.round(sum[k++] * 100) / 100;
    return (v > 0 ? '+' : '') + String(v).replace('.', NUM.decimal);
  });
}

/**
 * Description for a jump over several levels (chest cards). The card's level row already shows
 * 'NEU → Stufe 2' / 'Stufe 1 → 3' (card.steps), so there is no prefix: equal level texts are summed
 * ('Abklingzeit aller Waffen -14 %.'), different ones follow each other in level order.
 */
function multiLevelDesc(levels, from, to) {
  const s = summedDesc(levels, from, to);
  if (s !== null) return s;
  let d = levels[from].desc;
  for (let i = from + 1; i < to; i++) d += ' ' + levels[i].desc;
  return d;
}

/** Turns a +1 card into a chest card: +steps levels (capped), rarity one tier up. */
function chestCard(card, cfg, from, steps) {
  const to = Math.min(cfg.maxLevel, from + steps);
  if (to - from > 1) {
    card.level = to;
    card.desc = multiLevelDesc(cfg.levels, from, to);
    card.steps = to - from;
  } else {
    card.steps = 1;
  }
  card.rarity = RARITY_UP[card.rarity] || card.rarity;
  return card;
}

/**
 * 2.2 relics (Eine Waffe): turns the +1 card of an owned weapon into a +steps card (capped) – like chestCard, but
 * with the rarity of the level reached instead of a tier up. The level row already shows 'Stufe 1 → 3' (card.steps).
 */
function jumpCard(card, cfg, from, steps) {
  const to = Math.min(cfg.maxLevel, from + steps);
  if (to - from > 1) {
    card.level = to;
    card.desc = multiLevelDesc(cfg.levels, from, to);
    card.steps = to - from;
    card.rarity = weaponRarity(to, false);
  } else {
    card.steps = 1;
  }
  return card;
}

/** Chest options: owned items first (upgraded by CONFIG.chest.levels), new ones rarely. */
function collectChestOptions(world, cards, weights) {
  const cw = CONFIG.cards.weights;
  const ch = CONFIG.chest;
  const run = CONFIG.run;
  const steps = ch.levels;
  const slots = slotsOf(world);
  for (const id in CONFIG.weapons) {
    const cfg = CONFIG.weapons[id];
    const w = findWeapon(world, id);
    if (w === null) {
      if (world.weapons.length < slots && isWeaponUnlocked(world, id)) {
        cards.push(chestCard(weaponCard(id, 1, true), cfg, 0, steps));
        weights.push(cw.newWeapon * ch.newWeight);
      }
    } else if (w.level < cfg.maxLevel) {
      cards.push(chestCard(weaponCard(id, w.level + 1, false), cfg, w.level, steps));
      weights.push(cw.upgrade * ch.ownedWeight);
    }
  }
  const slotsFree = passiveCount(world) < run.passiveSlots;
  for (const id in CONFIG.passives) {
    const cfg = CONFIG.passives[id];
    const lvl = world.passives[id] || 0;
    if (lvl === 0) {
      if (slotsFree) {
        cards.push(chestCard(passiveCard(id, 1), cfg, 0, steps));
        weights.push(cw.newPassive * ch.newWeight);
      }
    } else if (lvl < cfg.maxLevel) {
      cards.push(chestCard(passiveCard(id, lvl + 1), cfg, lvl, steps));
      weights.push(cw.passiveUp * ch.ownedWeight);
    }
  }
}

const cardKey = (c) => c.kind + ':' + c.id;

/**
 * Rolls world.levelChoices: a guaranteed evolution when one is eligible, the rest weighted
 * without duplicates, 'heal' / 'credits' fillers when the build is complete.
 * `avoid` (optional, rerolls) lists card keys that are dealt only once no other card is left,
 * so a reroll shows every new card that fits before repeating an old one.
 */
export function rollChoices(world, avoid = null) {
  return dealOffer(world, avoid, false);
}

/** Chest offer ('TRUHE'): same rules as rollChoices, chest options and bigger credit filler. */
export function rollChestChoices(world, avoid = null) {
  return dealOffer(world, avoid, true);
}

function dealOffer(world, avoid, chest) {
  const rng = world.rngCards;
  const n = CONFIG.run.choices;
  const choices = [];
  const evos = evolutionCandidates(world);
  if (evos.length > 0) {
    const w = evos.length === 1 ? evos[0] : evos[Math.floor(rng.next() * evos.length)];
    choices.push(evolutionCard(w));
  }
  const cards = [];
  const weights = [];
  for (let i = 0; i < evos.length; i++) {
    const c = evolutionCard(evos[i]);
    if (c.id === (choices[0] && choices[0].id)) continue;
    cards.push(c);
    weights.push(CONFIG.cards.weights.evolution);
  }
  if (chest) collectChestOptions(world, cards, weights);
  else collectOptions(world, cards, weights);
  const stale = avoid ? cards.map((c) => avoid.indexOf(cardKey(c)) >= 0) : null;
  while (choices.length < n && cards.length > 0) {
    let freshOnly = false;
    if (stale !== null) for (let i = 0; i < stale.length && !freshOnly; i++) freshOnly = !stale[i];
    let total = 0;
    for (let i = 0; i < weights.length; i++) if (!freshOnly || !stale[i]) total += weights[i];
    let r = rng.next() * total;
    let pick = -1;
    for (let i = 0; i < weights.length; i++) {
      if (freshOnly && stale[i]) continue;
      pick = i;
      r -= weights[i];
      if (r < 0) break;
    }
    choices.push(cards[pick]);
    cards.splice(pick, 1);
    weights.splice(pick, 1);
    if (stale !== null) stale.splice(pick, 1);
  }
  if (choices.length < n) choices.push(healCard(world));
  // 2.2 relics (Eine Waffe): one weapon completes the build ~20 levels early – a credit filler on every later level
  // would be a hidden credit bonus (rules.creditFill false: the heal card alone)
  // 2.3 C: … and never in the abyss (it pays its wage only)
  if (choices.length < n && !(world.rules && world.rules.creditFill === false) && !world.abyss) choices.push(creditsCard(world, chest ? CONFIG.chest.creditsMul : 1));
  world.levelChoices = choices;
  return choices;
}

export function addWeapon(world, id) {
  if (findWeapon(world, id) !== null) return null;
  const w = createWeapon(id);
  world.weapons.push(w);
  return w;
}

export function setWeaponLevel(world, w, level) {
  w.level = Math.max(1, Math.min(CONFIG.weapons[w.id].maxLevel, level));
  refreshWeapon(w);
}

export function evolveWeapon(world, w) {
  const evo = CONFIG.weapons[w.id].evolution;
  if (!evo || w.evolved) return false;
  w.evolved = true;
  refreshWeapon(w);
  world.evolutions.push(evo.id);
  world.events.emit('evolve', world.player.x, world.player.y, 0, 0, 0, w.id);
  return true;
}

export function setPassiveLevel(world, id, level) {
  world.passives[id] = Math.max(0, Math.min(CONFIG.passives[id].maxLevel, level));
  if (world.passives[id] === 0) delete world.passives[id];
  recomputeStats(world);
}

/** Applies a card to the build (no state handling). */
export function applyCard(world, card) {
  switch (card.kind) {
    case 'weapon': {
      const w = addWeapon(world, card.id);
      if (w !== null && card.level > 1) setWeaponLevel(world, w, card.level);
      break;
    }
    case 'upgrade': {
      const w = findWeapon(world, card.id);
      if (w) setWeaponLevel(world, w, card.level);
      break;
    }
    case 'passive':
      setPassiveLevel(world, card.id, card.level);
      break;
    case 'evolution': {
      const w = findWeapon(world, card.weaponId);
      if (w) evolveWeapon(world, w);
      break;
    }
    case 'heal':
      healPlayer(world, world.player.maxHp * CONFIG.run.healCard);
      break;
    case 'credits':
      // 2.2 A: the one bank path. 2.3 C: the abyss pays its wage only – it deals no credit card (dealOffer), and one
      // that is offered all the same (a forged snapshot's offer) banks nothing
      if (!world.abyss) bankCredits(world, card.value || 0);
      break;
    default:
      break;
  }
}

/** state 'playing' with queued level-ups → 'levelup' and fresh choices. */
export function checkLevelUp(world) {
  if (world.state !== 'playing' || world.pendingLevelUps <= 0) return false;
  world.state = 'levelup';
  world.choiceSource = 'level';
  rollChoices(world);
  return true;
}

/** state 'playing' with an unopened chest → 'levelup' with the chest offer (before level-ups). */
export function checkChest(world) {
  if (world.state !== 'playing' || world.pendingChests <= 0) return false;
  world.state = 'levelup';
  world.choiceSource = 'chest';
  rollChestChoices(world);
  return true;
}

/** Deals the next offer after a pick: chests first, then level-ups, else back to 'playing'. */
function nextOffer(world) {
  if (world.pendingChests > 0) {
    world.choiceSource = 'chest';
    rollChestChoices(world);
  } else if (world.pendingLevelUps > 0) {
    world.choiceSource = 'level';
    rollChoices(world);
  } else {
    world.state = 'playing';
    world.choiceSource = 'level';
  }
}

/** Picks choice `index` in state 'levelup' (level-up or chest offer). Returns the applied card or null. */
export function applyChoice(world, index) {
  if (world.state !== 'levelup') return null;
  const card = world.levelChoices[index];
  if (!card) return null;
  applyCard(world, card);
  if (world.choiceSource === 'chest') {
    world.pendingChests = Math.max(0, world.pendingChests - 1);
    world.chestsOpened++;
  } else {
    world.pendingLevelUps = Math.max(0, world.pendingLevelUps - 1);
  }
  world.levelChoices = [];
  nextOffer(world);
  return card;
}

function isOffered(world, key) {
  const cs = world.levelChoices;
  for (let i = 0; i < cs.length; i++) if (cardKey(cs[i]) === key) return true;
  return false;
}

/** True in state 'levelup' when a reroll could deal a card that is not on offer right now. */
function offerCanChange(world) {
  if (world.state !== 'levelup') return false;
  const evos = evolutionCandidates(world);
  for (let i = 0; i < evos.length; i++) if (!isOffered(world, 'evolution:' + CONFIG.weapons[evos[i].id].evolution.id)) return true;
  // chest options have the same keys as level-up options (only levels and weights differ)
  const cards = [];
  const weights = [];
  collectOptions(world, cards, weights);
  for (let i = 0; i < cards.length; i++) if (!isOffered(world, cardKey(cards[i]))) return true;
  return false;
}

/**
 * True when a reroll is available AND could deal a card that is not on offer right now. A complete
 * (or nearly complete) build only has the offered cards and the fillers left: rerolling would show
 * the same cards again and waste the reroll. The UI hides the button when this is false.
 */
export function canReroll(world) {
  return world.rerolls > 0 && offerCanChange(world);
}

// --- rewarded rerolls (stage 3, ARCHITECTURE §14.3) -------------------------------------------
// "GRATIS NEU MISCHEN ▶": a level-up / chest offer without rerolls left may grant one via a
// rewarded ad, at most CONFIG.ads.rerollsPerRun per run (world.adRerolls counts them) and never in
// the daily challenge (watching ads must not buy leaderboard points).

function adRerollCap() {
  const n = CONFIG.ads && CONFIG.ads.rerollsPerRun;
  return typeof n === 'number' && n > 0 ? Math.floor(n) : 0;
}

/** Rewarded rerolls still available in this run (0 in the daily challenge and, 2.2 C, the weekly one). */
export function adRerollsLeft(world) {
  if (world.daily || world.weekly) return 0;
  const left = adRerollCap() - (world.adRerolls | 0);
  return left > 0 ? left : 0;
}

/**
 * True when the UI should offer "GRATIS NEU MISCHEN ▶": state 'levelup', no regular reroll left, a
 * rewarded reroll left (not daily) and a reroll could change the offer (never an ad for nothing).
 */
export function canAdReroll(world) {
  return world.rerolls <= 0 && adRerollsLeft(world) > 0 && offerCanChange(world);
}

/**
 * Grants up to n rerolls from a rewarded ad (capped by adRerollsLeft) and counts them in
 * world.adRerolls. Returns the number granted (0 in the daily or when the cap is reached). Afterwards
 * canReroll(world) is true whenever the offer can change; the caller then calls rerollChoices().
 */
export function grantRerolls(world, n = 1) {
  let k = Math.floor(+n || 0);
  const left = adRerollsLeft(world);
  if (k > left) k = left;
  if (k <= 0) return 0;
  world.rerolls += k;
  world.adRerolls = (world.adRerolls | 0) + k;
  return k;
}

/** Re-rolls the current choices (consumes world.rerolls). False (nothing consumed) when no different offer is possible. */
export function rerollChoices(world) {
  if (!canReroll(world)) return false;
  world.rerolls--;
  const avoid = [];
  for (let i = 0; i < world.levelChoices.length; i++) {
    const c = world.levelChoices[i];
    if (c.kind !== 'evolution') avoid.push(cardKey(c));
  }
  if (world.choiceSource === 'chest') rollChestChoices(world, avoid);
  else rollChoices(world, avoid);
  return true;
}

