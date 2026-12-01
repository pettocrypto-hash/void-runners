// Read-only names and colours for the UI. Prefers src/config.js (loaded lazily, every access
// guarded, so a missing file or key never throws) and falls back to built-in German defaults
// that mirror the shipped config. Nothing here is called per frame except comboWindow().

import { safeColor } from './dom.js';

const FALLBACK = {
  weapons: {
    plasma: { name: 'Plasma-Bolzen', color: '#3ef6ff', evolution: { id: 'plasmaStorm', requires: 'overclock' } },
    drones: { name: 'Drohnen-Orbit', color: '#5effa8', evolution: { id: 'droneHalo', requires: 'lens' } },
    chain: { name: 'Blitzkette', color: '#9ad8ff', evolution: { id: 'stormNet', requires: 'sensor' } },
    wave: { name: 'Schockwelle', color: '#ff7ad9', evolution: { id: 'novaBastion', requires: 'plating' } },
  },
  evolutions: {
    plasmaStorm: { name: 'Plasma-Sturm', color: '#6b7bff', weapon: 'plasma', requires: 'overclock' },
    droneHalo: { name: 'Orbital-Halo', color: '#ffd166', weapon: 'drones', requires: 'lens' },
    stormNet: { name: 'Gewitter-Netz', color: '#c77dff', weapon: 'chain', requires: 'sensor' },
    novaBastion: { name: 'Nova-Bastion', color: '#e8f7ff', weapon: 'wave', requires: 'plating' },
  },
  passives: {
    servo: { name: 'Servo-Antrieb', color: '#5effd2' },
    overclock: { name: 'Übertakter', color: '#ff9f1c' },
    lens: { name: 'Fokuslinse', color: '#8fb8ff' },
    magnet: { name: 'Magnetfeld', color: '#c77dff' },
    plating: { name: 'Panzerplatten', color: '#9aa7c7' },
    sensor: { name: 'Zielsensor', color: '#ff4d6d' },
    cell: { name: 'Energiezelle', color: '#ffd23f' },
    nanobots: { name: 'Nanobots', color: '#4dff88' },
  },
  other: {
    heal: { name: 'Reparatur', color: '#ff4d79' },
    credits: { name: 'Datencache', color: '#ffd23f' },
  },
  kindColor: {
    weapon: '#3ef6ff',
    upgrade: '#3ef6ff',
    passive: '#5effd2',
    evolution: '#ffd23f',
    heal: '#ff4d79',
    credits: '#ffd23f',
  },
  rarity: { common: '#9aa4c7', rare: '#3ef6ff', epic: '#c77dff', legendary: '#ffd23f' },
};

let cfg = null;
let loading = null;

const isObj = (v) => v !== null && typeof v === 'object';
const str = (v) => (typeof v === 'string' && v.length > 0 ? v : '');

export function setConfig(config) {
  cfg = isObj(config) ? config : null;
}

export function getConfig() {
  return cfg;
}

/** Imports src/config.js once; resolves to the config or null (never rejects). */
export function loadConfig() {
  if (!loading) {
    loading = import('../config.js')
      .then((m) => {
        const c = m && (m.CONFIG || m.default || m.config);
        if (isObj(c) && !cfg) setConfig(c);
        return cfg;
      })
      .catch(() => cfg);
  }
  return loading;
}

/** Resolves once a pending lazy import (if any) has settled. Never starts one. */
export function whenConfig() {
  return loading || Promise.resolve(cfg);
}

function cfgGroup(name) {
  const g = cfg && cfg[name];
  return isObj(g) ? g : null;
}

function evolutionEntry(evoId) {
  const evos = cfgGroup('evolutions');
  if (evos && isObj(evos[evoId])) return evos[evoId];
  const weapons = cfgGroup('weapons');
  if (weapons) {
    for (const wid in weapons) {
      const evo = isObj(weapons[wid]) ? weapons[wid].evolution : null;
      if (isObj(evo) && evo.id === evoId) return { ...evo, weapon: wid };
    }
  }
  return null;
}

/** 'weapon' | 'evolution' | 'passive' | 'heal' | 'credits' | '' */
export function itemKind(id) {
  if (!id) return '';
  if (cfgGroup('weapons')?.[id] || FALLBACK.weapons[id]) return 'weapon';
  if (evolutionEntry(id) || FALLBACK.evolutions[id]) return 'evolution';
  if (cfgGroup('passives')?.[id] || FALLBACK.passives[id]) return 'passive';
  if (FALLBACK.other[id]) return id;
  return '';
}

/** German display name for a weapon / evolution / passive / filler id. */
export function itemName(id) {
  if (!id) return '';
  const w = cfgGroup('weapons')?.[id];
  if (isObj(w) && str(w.name)) return w.name;
  const e = evolutionEntry(id);
  if (e && str(e.name)) return e.name;
  const p = cfgGroup('passives')?.[id];
  if (isObj(p) && str(p.name)) return p.name;
  const f = FALLBACK.weapons[id] || FALLBACK.evolutions[id] || FALLBACK.passives[id] || FALLBACK.other[id];
  return f ? f.name : String(id);
}

/** Display colour (validated CSS colour) for an item id, or ''. */
export function itemColor(id) {
  if (!id) return '';
  const w = cfgGroup('weapons')?.[id];
  if (isObj(w) && safeColor(w.color)) return safeColor(w.color);
  const e = evolutionEntry(id);
  if (e && safeColor(e.color)) return safeColor(e.color);
  const p = cfgGroup('passives')?.[id];
  if (isObj(p) && safeColor(p.color)) return safeColor(p.color);
  if (id === 'heal' && safeColor(cfg?.colors?.heal)) return safeColor(cfg.colors.heal);
  if (id === 'credits' && safeColor(cfg?.colors?.credit)) return safeColor(cfg.colors.credit);
  const f = FALLBACK.weapons[id] || FALLBACK.evolutions[id] || FALLBACK.passives[id] || FALLBACK.other[id];
  return f ? f.color : '';
}

/** Icon key for an id (config `icon` field if present, else the id itself). */
export function itemIcon(id) {
  const w = cfgGroup('weapons')?.[id];
  if (isObj(w) && str(w.icon)) return w.icon;
  const e = evolutionEntry(id);
  if (e && str(e.icon)) return e.icon;
  const p = cfgGroup('passives')?.[id];
  if (isObj(p) && str(p.icon)) return p.icon;
  return id;
}

/** { id, requires } of a weapon's evolution, or null. */
export function evolutionOf(weaponId) {
  const w = cfgGroup('weapons')?.[weaponId];
  const evo = isObj(w) && isObj(w.evolution) ? w.evolution : FALLBACK.weapons[weaponId]?.evolution;
  if (!isObj(evo) || !str(evo.id)) return null;
  return { id: evo.id, requires: str(evo.requires) };
}

/** Base weapon id of an evolution id, or ''. */
export function evolutionBase(evoId) {
  const e = evolutionEntry(evoId);
  if (e && str(e.weapon)) return e.weapon;
  return FALLBACK.evolutions[evoId]?.weapon || '';
}

/** CONFIG.run.passiveSlots (5 when unknown). */
export function passiveSlots() {
  const n = Number(cfg?.run?.passiveSlots);
  return Number.isFinite(n) && n > 0 ? n : 5;
}

/** Max level of a weapon or passive (5 when unknown). */
export function maxLevelOf(id) {
  const w = cfgGroup('weapons')?.[id] || cfgGroup('passives')?.[id];
  const n = isObj(w) ? Number(w.maxLevel) : NaN;
  return Number.isFinite(n) && n > 0 ? n : 5;
}

export function kindColor(kind) {
  return FALLBACK.kindColor[kind] || FALLBACK.kindColor.upgrade;
}

export function rarityColor(rarity) {
  const c = safeColor(cfg?.colors?.rarity?.[rarity]);
  return c || FALLBACK.rarity[rarity] || FALLBACK.rarity.common;
}

/** Seconds until the kill combo expires (0 when unknown; the HUD then measures it). */
export function comboWindow() {
  const w = cfg && cfg.combo ? Number(cfg.combo.window) : 0;
  return w > 0 ? w : 0;
}

export function versionString() {
  return str(cfg?.version) || '';
}

export function characterName(id) {
  const c = cfgGroup('characters')?.[id];
  if (isObj(c) && str(c.name)) return c.name;
  return id ? String(id).toUpperCase() : '';
}

export function zoneName(index) {
  const zones = cfg && Array.isArray(cfg.zones) ? cfg.zones : null;
  const z = zones ? zones[index | 0] : null;
  if (isObj(z) && str(z.name)) return z.name;
  return 'ZONE ' + ((index | 0) + 1);
}

/** CONFIG.portal.warnAt: seconds before a portal closes in which the HUD timer turns red (5). */
export function portalWarnAt() {
  const n = Number(cfg?.portal?.warnAt);
  return Number.isFinite(n) && n > 0 ? n : 5;
}

/** CONFIG.run.deathRetention (0.3 when unknown). */
export function deathRetention() {
  const n = Number(cfg?.run?.deathRetention);
  return Number.isFinite(n) && n >= 0 && n <= 1 ? n : 0.3;
}

const ZONE_FALLBACK = [
  ['#3ef6ff', '#ff3df2'],
  ['#ff9a3c', '#a66bff'],
  ['#4dff88', '#ff3b4d'],
  ['#4d8dff', '#e9f1ff'],
];

/**
 * Zone accents { accent, accent2 } (validated colours). `palette` (e.g. from a MenuModel zone)
 * wins over CONFIG.zones[index].palette.
 */
export function zonePalette(index, palette) {
  const z = cfg && Array.isArray(cfg.zones) ? cfg.zones[index | 0] : null;
  const own = isObj(palette) ? palette : {};
  const p = isObj(z) && isObj(z.palette) ? z.palette : {};
  const fb = ZONE_FALLBACK[(index | 0) % ZONE_FALLBACK.length];
  return {
    accent: safeColor(own.accent) || safeColor(p.accent) || fb[0],
    accent2: safeColor(own.accent2) || safeColor(p.accent2) || fb[1],
  };
}

/** Run-credit share kept when giving up / dying, from the usual places (0..1). */
export function retentionShare(...candidates) {
  for (const c of candidates) {
    if (c === null || c === undefined || c === '') continue;
    const n = Number(c);
    if (Number.isFinite(n) && n >= 0) return n > 1 ? Math.min(1, n / 100) : n;
  }
  return deathRetention();
}

/** CONFIG.bosses entry whose display name (or key) is `name`, or null. */
function bossEntry(name) {
  const bosses = cfgGroup('bosses');
  if (!bosses || !name) return null;
  if (isObj(bosses[name])) return bosses[name];
  for (const key in bosses) {
    const b = bosses[key];
    if (isObj(b) && b.name === name) return b;
  }
  return null;
}

/**
 * HP fractions at which a boss changes phase (bar ticks). Looked up by display name in
 * CONFIG.bosses; zone bosses fall back to [0.66, 0.33], mini-bosses have none.
 */
export function bossPhaseMarks(name, kind) {
  const b = bossEntry(name);
  if (b) return Array.isArray(b.phases) ? b.phases.filter((v) => v > 0 && v < 1) : [];
  return kind === 2 ? [0.66, 0.33] : [];
}

/** { color, accent } of a boss (by name or key); red/gold when unknown. */
export function bossColors(name) {
  const b = bossEntry(name);
  return {
    color: safeColor(b && b.color) || '#ff2d55',
    accent: safeColor(b && b.accent) || '#ffd23f',
  };
}

/** CONFIG.heat.max (10 when unknown). */
export function heatMax() {
  const n = Number(cfg?.heat?.max);
  return Number.isFinite(n) && n > 0 ? n : 10;
}

// --- Stage 3 lookups (all guarded; the view models from src/meta win wherever they carry a value) ---

const ENEMY_FALLBACK = {
  glitch: { name: 'Glitch', color: '#ff3df2' },
  brute: { name: 'Koloss', color: '#ff8a2a' },
  dasher: { name: 'Sprinter', color: '#ffe23d' },
  shooter: { name: 'Schütze', color: '#9dff3a' },
  splitter: { name: 'Teiler', color: '#a66bff' },
  hunter: { name: 'JÄGER', color: '#ff2d55' },
  boss1: { name: 'OVERSEER', color: '#ff3df2' },
  boss2: { name: 'SANDWURM', color: '#ff9a3c' },
  boss3: { name: 'VOID-HERZ', color: '#4dff88' },
  // 2.0
  funke: { name: 'Funke', color: '#f4ff6b' },
  weber: { name: 'Weber', color: '#c9a7ff' },
  boss4: { name: 'TEMPEST', color: '#6fb6ff' },
  phalanx: { name: 'PHALANX', color: '#8fa8ff' },
};

/** { name, color } of an enemy type or boss key ('glitch', 'hunter', 'boss2' …), or null. */
export function enemyInfo(type) {
  if (!type) return null;
  const e = cfgGroup('enemies')?.[type];
  const b = cfgGroup('bosses')?.[type];
  const src = isObj(e) && str(e.name) ? e : isObj(b) && str(b.name) ? b : null;
  const fb = ENEMY_FALLBACK[type];
  if (!src && !fb) return null;
  return {
    name: (src && src.name) || fb.name,
    color: safeColor(src && src.color) || (fb && fb.color) || '#ff3df2',
  };
}

/** Name + colour for any collection id (weapon, evolution, passive, enemy, boss). */
export function entryInfo(id) {
  const en = enemyInfo(id);
  if (en) return { name: en.name, color: en.color, icon: id };
  return { name: itemName(id), color: itemColor(id), icon: itemIcon(id) };
}

const SKIN_FALLBACK = { name: 'Skin', desc: '', color: null, trail: null, source: 'shop', cost: null };

/** CONFIG.cosmetics.skins[id] → { name, desc, color, trail, source, cost } (colours validated), or null. */
export function skinInfo(id) {
  const s = cfg?.cosmetics?.skins?.[id];
  if (!isObj(s)) return id ? { ...SKIN_FALLBACK, name: String(id) } : null;
  return {
    name: str(s.name) || String(id),
    desc: str(s.desc),
    color: safeColor(s.color) || null,
    trail: safeColor(s.trail) || null,
    source: str(s.source) || 'shop',
    cost: Number.isFinite(Number(s.cost)) && s.cost != null ? Number(s.cost) : null,
  };
}

/** CONFIG.products[id] → { name, desc, price, grants } or null. */
export function productInfo(id) {
  const p = cfg?.products?.[id];
  if (!isObj(p)) return null;
  return { name: str(p.name), desc: str(p.desc), price: str(p.price), grants: isObj(p.grants) ? p.grants : null };
}

/** Character colour (validated) or ''. */
export function characterColor(id) {
  const c = cfgGroup('characters')?.[id];
  return (isObj(c) && safeColor(c.color)) || '';
}

/** CONFIG.characters[id].title or ''. */
export function characterTitle(id) {
  const c = cfgGroup('characters')?.[id];
  return (isObj(c) && str(c.title)) || '';
}

/** Daily-challenge reward for the first finished run of a day: { credits, passXp }. */
export function dailyReward() {
  const d = cfg && isObj(cfg.daily) ? cfg.daily : {};
  const c = Number(d.reward);
  const x = Number(d.passXp);
  return { credits: Number.isFinite(c) ? c : 150, passXp: Number.isFinite(x) ? x : 60 };
}

/** CONFIG.mining.capHours: the bot's store is full after this many hours, also offline (8 when unknown). */
export function miningCapHours() {
  const n = Number(cfg?.mining?.capHours);
  return Number.isFinite(n) && n > 0 ? n : 8;
}

/** CONFIG.daily.score.extract: the daily points an extraction adds (0 when unknown). */
export function dailyExtractPoints() {
  const n = Number(cfg?.daily?.score?.extract);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

/** CONFIG.daily.score → [[label, points]] for the "so zählen Punkte" line ([] when unknown). */
export function dailyScoring() {
  const s = cfg?.daily?.score;
  if (!isObj(s)) return [];
  const rows = [
    ['kill', 'Kill'],
    ['second', 'Sekunde'],
    ['level', 'Level'],
    ['miniBoss', 'Mini-Boss'],
    ['boss', 'Zonen-Boss'],
    ['extract', 'Extraktion'],
  ];
  const out = [];
  for (const [key, label] of rows) {
    const n = Number(s[key]);
    if (Number.isFinite(n) && n > 0) out.push([label, n]);
  }
  return out;
}

/** CONFIG.achievements entry stat for an id ('bestTime', 'kills' …) or ''. */
export function achievementStat(id) {
  const list = cfg && Array.isArray(cfg.achievements) ? cfg.achievements : [];
  for (const a of list) if (isObj(a) && a.id === id) return str(a.stat);
  return '';
}

/** CONFIG.products.pass.price ('' when unknown). */
export function passPrice() {
  return str(cfg?.products?.pass?.price) || '';
}

/** CONFIG.ads.reviveSeconds (5 when unknown). */
export function reviveSeconds() {
  const n = Number(cfg?.ads?.reviveSeconds);
  return Number.isFinite(n) && n > 0 ? n : 5;
}

/** CONFIG.cosmetics.duplicateCredits: what a skin reward the player owns already pays instead (300 when unknown). */
export function duplicateCredits() {
  const n = Number(cfg?.cosmetics?.duplicateCredits);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 300;
}

/** CONFIG.pass.xpPerTier (350 when unknown). */
export function passXpPerTier() {
  const n = Number(cfg?.pass?.xpPerTier);
  return Number.isFinite(n) && n > 0 ? n : 350;
}

/**
 * Stage 4: CONFIG.shop.overclock (the endless credit sink) → { name, desc, icon, color }, German
 * defaults when the config has none yet.
 */
export function overclockInfo() {
  const o = isObj(cfg?.shop?.overclock) ? cfg.shop.overclock : {};
  return {
    name: str(o.name) || 'Kernboost',
    desc: str(o.desc) || '+2 % Schaden je Stufe',
    icon: str(o.icon) || 'turbo',
    color: safeColor(o.color) || '#ff5ec4',
  };
}

/** Copies a few palette colours from CONFIG.colors into CSS custom properties on `root`. */
export function applyTheme(root) {
  const colors = cfg && isObj(cfg.colors) ? cfg.colors : null;
  if (!colors || !root || !root.style) return;
  const set = (name, value) => {
    const c = safeColor(value);
    if (c) root.style.setProperty(name, c);
  };
  set('--vr-credit', colors.credit);
  set('--vr-heal', colors.heal);
  if (Array.isArray(colors.xp)) {
    set('--vr-xp-a', colors.xp[0]);
    set('--vr-xp-b', colors.xp[colors.xp.length - 1]);
  }
}
