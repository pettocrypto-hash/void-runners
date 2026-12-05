// Collection book "Sammelbuch" (ARCHITECTURE §14.1, §14.5): 36 entries in five categories –
// weapons (6, incl. the arsenal), evolutions (6), passives (8), enemies (7 types + JÄGER, PHALANX +
// 4 zone bosses) and – 2.0 Phase 6 – abilities (NEON NOVA, PHANTOM DASH, VOID STORM).
// Pure: mutates only the profile passed in, no DOM, no clock.
//
//   COLLECTION_CATEGORIES = ['weapons', 'evolutions', 'passives', 'enemies', 'abilities']   append-only
//   STAR_KILLS = [1, 100, 1000]               kills for ★ / ★★ / ★★★ (enemies, cumulative)
//   collectionEntries() → [{ category, id, name, desc, icon, color, title, shape }]   static, 36
//   updateCollection(profile, summary) → [{ category, id, name, icon, color }]        newly unlocked
//        weapon / passive: owned once in a run (summary.weapons / summary.passives);
//        evolution: reached (summary.evolutions, or an evolved weapon); enemy: killed once
//        (summary.enemyKills, incl. the mini-bosses and zone bosses – kills add up for the stars);
//        ability: used once in a run (summary.abilitiesUsed[id] > 0, CONFIG.abilities.order).
//        Not idempotent for kills: call it once per run (applyRunResult is idempotent per runId).
//   collectionView(profile) → { pct, unlocked, total,
//        categories: [{ id, name, icon, pct, unlocked, total,
//                       entries: [{ id, name, desc, icon, color, title, shape, unlocked, hint,
//                                   stars, maxStars, kills, killsText, nextStarAt, mastery }] }] }
//        mastery (weapons only, unlocked): mastery.weaponMasteryMark – { level, mark: 'IV', max, title } | null
//        pct = ⌊unlocked × 100 / total⌋ (whole %, 100 only when complete); stars / kills only
//        for enemies (others 0, maxStars 0); hint = how to unlock a locked entry (no spoiler
//        names: the UI shows locked entries as a silhouette „???“), null when unlocked – 2.0: a
//        special attack not unlocked yet names its zone boss first ('Besiege den Boss von
//        NEON-DISTRIKT', shop.abilityUnlockText), then 'Setze die Spezialattacke in einem Run ein'
//   collectionPct(profile) → whole % over all entries · collectionCount(profile, category?) → n
//   starsFor(kills) → 0..3
//
// profile.collection = { weapons: { id: true }, evolutions: { id: true }, passives: { id: true },
//   enemies: { type: kills }, abilities: { id: true } } – readers also accept a positive number as
//   "unlocked".
import { CONFIG } from '../config.js';
import { NUM, t } from '../core/i18n.js';
import { abilityUnlockText } from './shop.js';
import { weaponMasteryMark } from './mastery.js';

export const COLLECTION_CATEGORIES = Object.freeze(['weapons', 'evolutions', 'passives', 'enemies', 'abilities']);
export const STAR_KILLS = Object.freeze([1, 100, 1000]);

const CATEGORY_INFO = {
  weapons: { name: t('Waffen'), icon: 'plasma' },
  evolutions: { name: t('Evolutionen'), icon: 'evolve' },
  passives: { name: t('Passive'), icon: 'cell' },
  enemies: { name: t('Gegner'), icon: 'skull' },
  abilities: { name: t('Spezial'), icon: 'nova' }, // 2.0 Phase 6 (the shop's SPEZIAL tab)
};
// 2.0: derived from CONFIG.bosses (every entry with hp), config order – a new boss joins on its own
const BOSS_IDS = Object.keys(CONFIG.bosses).filter((k) => isObj(CONFIG.bosses[k]) && typeof CONFIG.bosses[k].hp === 'number');
const MINI_IDS = Array.isArray(CONFIG.bosses.miniTypes) ? CONFIG.bosses.miniTypes : ['hunter'];
const MAX_COUNT = Number.MAX_SAFE_INTEGER;

const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

function isObj(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

/** Whole count ≥ 0 from a finite number (anything else → 0). */
function count(v) {
  const n = Number(v);
  return (typeof v === 'number' || typeof v === 'string') && Number.isFinite(n) && n > 0 ? Math.min(MAX_COUNT, Math.floor(n)) : 0;
}

/** Whole number with the language's thousands separator: 12500 → '12.500' (English '12,500'). */
function fmtInt(n) {
  const digits = String(Math.max(0, Math.trunc(Number(n) || 0)));
  let out = '';
  for (let i = 0; i < digits.length; i++) {
    if (i > 0 && (digits.length - i) % 3 === 0) out += NUM.thousands;
    out += digits[i];
  }
  return out;
}

function isBaseEnemy(id) {
  return typeof id === 'string' && hasOwn(CONFIG.enemies, id);
}

function isBoss(id) {
  return typeof id === 'string' && BOSS_IDS.indexOf(id) >= 0 && isObj(CONFIG.bosses[id]);
}

function enemyIds() {
  return Object.keys(CONFIG.enemies).concat(BOSS_IDS.filter(isBoss));
}

function weaponName(id) {
  return hasOwn(CONFIG.weapons, id) ? CONFIG.weapons[id].name : id;
}

function passiveName(id) {
  return hasOwn(CONFIG.passives, id) ? CONFIG.passives[id].name : id;
}

/** 2.0 Phase 6: ability ids in config order (CONFIG.abilities.order, only ids with a definition). */
function abilityIds() {
  const A = isObj(CONFIG.abilities) ? CONFIG.abilities : null;
  if (!A || !Array.isArray(A.order)) return [];
  return A.order.filter((id, i) => typeof id === 'string' && hasOwn(A, id) && isObj(A[id]) && A.order.indexOf(id) === i);
}

/** How a locked entry is unlocked (without naming the entry itself); `profile` for what it still lacks. */
function hintFor(category, id, profile) {
  if (category === 'weapons') {
    const cost = Number(CONFIG.weapons[id].unlock);
    return cost > 0 ? t('Im Shop-Arsenal kaufen ({0} Credits)', fmtInt(cost)) : t('Wähle die Waffe in einem Run');
  }
  if (category === 'evolutions') {
    const evo = CONFIG.evolutions[id];
    return t('{0} Stufe {1} + {2}', weaponName(evo.weapon), CONFIG.weapons[evo.weapon].maxLevel || 5, passiveName(evo.requires));
  }
  if (category === 'passives') return t('Wähle das Passiv in einem Run');
  // 2.0: a special attack has no button before its zone boss is beaten – first that (shop's lock text)
  if (category === 'abilities') return abilityUnlockText(profile, id) || t('Setze die Spezialattacke in einem Run ein');
  if (MINI_IDS.includes(id)) return t('Besiege den Mini-Boss');
  if (isBoss(id)) {
    const zone = CONFIG.zones.find((z) => z.boss === id);
    return zone ? t('Zonen-Boss von {0}', zone.name) : t('Besiege den Zonen-Boss');
  }
  // 2.0: a type only one zone brings (its mixAs / eventTypes) says where to find it
  const home = CONFIG.zones.find((z) => (isObj(z.mixAs) && hasOwn(z.mixAs, id)) || (isObj(z.eventTypes) && Object.values(z.eventTypes).includes(id)));
  if (home) return t('Besiege ihn im {0}', home.name);
  return t('Besiege ihn einmal');
}

let entryCache = null;

/** The 36 entries in display order (built on first use – no work at module level). */
export function collectionEntries() {
  if (entryCache) return entryCache;
  const out = [];
  const add = (category, id, def, extra) => {
    out.push(Object.freeze({
      category,
      id,
      name: def.name,
      desc: def.desc || '',
      icon: def.icon || id,
      color: def.color || '#e8f6ff',
      title: (extra && extra.title) || null,
      shape: (extra && extra.shape) || null,
    }));
  };
  for (const id in CONFIG.weapons) add('weapons', id, CONFIG.weapons[id]);
  for (const id in CONFIG.evolutions) add('evolutions', id, CONFIG.evolutions[id]);
  for (const id in CONFIG.passives) add('passives', id, CONFIG.passives[id]);
  for (const id of enemyIds()) {
    const boss = isBoss(id);
    const def = boss ? CONFIG.bosses[id] : CONFIG.enemies[id];
    // enemies have no icon in CONFIG: the base types use their own id (ui/icons.js may draw the
    // shape), JÄGER 'hunter', the zone bosses 'boss'
    const icon = boss ? (MINI_IDS.includes(id) ? id : 'boss') : id; // mini-bosses: their own icon
    add('enemies', id, { name: def.name, desc: def.desc, color: def.color, icon }, { title: boss ? def.title || null : t('Gegner'), shape: def.shape || null });
  }
  for (const id of abilityIds()) add('abilities', id, CONFIG.abilities[id], { title: t('Spezialattacke') });
  entryCache = Object.freeze(out);
  return entryCache;
}

export function starsFor(kills) {
  const k = count(kills);
  let s = 0;
  for (let i = 0; i < STAR_KILLS.length; i++) if (k >= STAR_KILLS[i]) s = i + 1;
  return s;
}

/** Read-only view of profile.collection[category] (missing → empty). */
function mapOf(profile, category) {
  const c = isObj(profile) && isObj(profile.collection) ? profile.collection : null;
  return c && isObj(c[category]) ? c[category] : null;
}

function isUnlocked(map, category, id) {
  if (!map || !hasOwn(map, id)) return false;
  const v = map[id];
  return category === 'enemies' ? count(v) > 0 : v === true || count(v) > 0;
}

/** profile.collection with all four maps, created / repaired in place. */
function collectionOf(profile) {
  if (!isObj(profile.collection)) profile.collection = {};
  const c = profile.collection;
  for (const k of COLLECTION_CATEGORIES) if (!isObj(c[k])) c[k] = {};
  return c;
}

export function collectionCount(profile, category) {
  let n = 0;
  const list = collectionEntries();
  const maps = {};
  for (const k of COLLECTION_CATEGORIES) maps[k] = mapOf(profile, k);
  for (let i = 0; i < list.length; i++) {
    const e = list[i];
    if (category && e.category !== category) continue;
    if (isUnlocked(maps[e.category], e.category, e.id)) n++;
  }
  return n;
}

export function collectionPct(profile) {
  const total = collectionEntries().length;
  return total > 0 ? Math.floor((collectionCount(profile) * 100) / total) : 0;
}

export function updateCollection(profile, summary) {
  if (!isObj(profile) || !isObj(summary)) return [];
  const c = collectionOf(profile);
  const seen = { weapons: new Set(), evolutions: new Set(), passives: new Set(), abilities: new Set() };

  if (Array.isArray(summary.weapons)) {
    for (const w of summary.weapons) {
      const id = isObj(w) ? w.id : w;
      if (typeof id !== 'string' || !hasOwn(CONFIG.weapons, id)) continue;
      if (isObj(w) && w.level !== undefined && !(count(w.level) > 0)) continue;
      seen.weapons.add(id);
      const evo = CONFIG.weapons[id].evolution;
      if (isObj(w) && w.evolved === true && evo && hasOwn(CONFIG.evolutions, evo.id)) seen.evolutions.add(evo.id);
    }
  }
  if (Array.isArray(summary.evolutions)) {
    for (const id of summary.evolutions) {
      if (typeof id !== 'string') continue;
      if (hasOwn(CONFIG.evolutions, id)) seen.evolutions.add(id);
      else if (hasOwn(CONFIG.weapons, id) && CONFIG.weapons[id].evolution) seen.evolutions.add(CONFIG.weapons[id].evolution.id);
    }
  }
  if (isObj(summary.passives)) {
    for (const id in summary.passives) if (hasOwn(CONFIG.passives, id) && count(summary.passives[id]) > 0) seen.passives.add(id);
  }
  if (isObj(summary.abilitiesUsed)) {
    for (const id of abilityIds()) if (hasOwn(summary.abilitiesUsed, id) && count(summary.abilitiesUsed[id]) > 0) seen.abilities.add(id);
  }

  const before = {};
  for (const e of collectionEntries()) before[e.category + ':' + e.id] = isUnlocked(c[e.category], e.category, e.id);

  for (const k of ['weapons', 'evolutions', 'passives', 'abilities']) for (const id of seen[k]) if (!isUnlocked(c[k], k, id)) c[k][id] = true;
  if (isObj(summary.enemyKills)) {
    for (const id in summary.enemyKills) {
      if (!isBaseEnemy(id) && !isBoss(id)) continue;
      const n = count(summary.enemyKills[id]);
      if (n > 0) c.enemies[id] = Math.min(MAX_COUNT, count(c.enemies[id]) + n);
    }
  }

  const fresh = [];
  for (const e of collectionEntries()) {
    if (!before[e.category + ':' + e.id] && isUnlocked(c[e.category], e.category, e.id)) {
      fresh.push({ category: e.category, id: e.id, name: e.name, icon: e.icon, color: e.color });
    }
  }
  return fresh;
}

export function collectionView(profile) {
  const list = collectionEntries();
  const categories = [];
  let unlockedAll = 0;
  for (const cat of COLLECTION_CATEGORIES) {
    const map = mapOf(profile, cat);
    const entries = [];
    let unlocked = 0;
    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      if (e.category !== cat) continue;
      const open = isUnlocked(map, cat, e.id);
      if (open) unlocked++;
      const enemy = cat === 'enemies';
      const kills = enemy && map ? count(map[e.id]) : 0;
      const stars = enemy ? starsFor(kills) : 0;
      entries.push({
        id: e.id,
        name: e.name,
        desc: e.desc,
        icon: e.icon,
        color: e.color,
        title: e.title,
        shape: e.shape,
        unlocked: open,
        hint: open ? null : hintFor(cat, e.id, profile),
        stars,
        maxStars: enemy ? STAR_KILLS.length : 0,
        kills,
        killsText: enemy ? fmtInt(kills) : null,
        nextStarAt: enemy && stars < STAR_KILLS.length ? STAR_KILLS[stars] : null,
        // mastery part 2: the mark I–X at a weapon's symbol (null: below level 1, locked, not a weapon)
        mastery: cat === 'weapons' && open ? weaponMasteryMark(profile, e.id) : null,
      });
    }
    unlockedAll += unlocked;
    const info = CATEGORY_INFO[cat];
    categories.push({
      id: cat,
      name: info.name,
      icon: info.icon,
      pct: entries.length > 0 ? Math.floor((unlocked * 100) / entries.length) : 0,
      unlocked,
      total: entries.length,
      entries,
    });
  }
  return {
    pct: list.length > 0 ? Math.floor((unlockedAll * 100) / list.length) : 0,
    unlocked: unlockedAll,
    total: list.length,
    categories,
  };
}
