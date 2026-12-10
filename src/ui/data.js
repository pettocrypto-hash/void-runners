// Read-only names and colours for the UI. Prefers src/config.js (loaded lazily, every access
// guarded, so a missing file or key never throws) and falls back to built-in defaults that mirror
// the shipped config (German names through t(), core/i18n.js). Nothing here is called per frame
// except comboWindow().

import { safeColor } from './dom.js';
import { NUM, t } from '../core/i18n.js';

const FALLBACK = {
  weapons: {
    plasma: { name: t('Plasma-Bolzen'), color: '#3ef6ff', evolution: { id: 'plasmaStorm', requires: 'overclock' } },
    drones: { name: t('Drohnen-Orbit'), color: '#5effa8', evolution: { id: 'droneHalo', requires: 'lens' } },
    chain: { name: t('Blitzkette'), color: '#9ad8ff', evolution: { id: 'stormNet', requires: 'sensor' } },
    wave: { name: t('Schockwelle'), color: '#ff7ad9', evolution: { id: 'novaBastion', requires: 'plating' } },
  },
  evolutions: {
    plasmaStorm: { name: t('Plasma-Sturm'), color: '#6b7bff', weapon: 'plasma', requires: 'overclock' },
    droneHalo: { name: t('Orbital-Halo'), color: '#ffd166', weapon: 'drones', requires: 'lens' },
    stormNet: { name: t('Gewitter-Netz'), color: '#c77dff', weapon: 'chain', requires: 'sensor' },
    novaBastion: { name: t('Nova-Bastion'), color: '#e8f7ff', weapon: 'wave', requires: 'plating' },
  },
  passives: {
    servo: { name: t('Servo-Antrieb'), color: '#5effd2' },
    overclock: { name: t('Übertakter'), color: '#ff9f1c' },
    lens: { name: t('Fokuslinse'), color: '#8fb8ff' },
    magnet: { name: t('Magnetfeld'), color: '#c77dff' },
    plating: { name: t('Panzerplatten'), color: '#9aa7c7' },
    sensor: { name: t('Zielsensor'), color: '#ff4d6d' },
    cell: { name: t('Energiezelle'), color: '#ffd23f' },
    nanobots: { name: t('Nanobots'), color: '#4dff88' },
  },
  other: {
    heal: { name: t('Reparatur'), color: '#ff4d79' },
    credits: { name: t('Datencache'), color: '#ffd23f' },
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

/** Display name (the page's language) for a weapon / evolution / passive / filler id. */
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
  return t('ZONE {0}', (index | 0) + 1);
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
  glitch: { name: t('Glitch'), color: '#ff3df2' },
  brute: { name: t('Koloss'), color: '#ff8a2a' },
  dasher: { name: t('Sprinter'), color: '#ffe23d' },
  shooter: { name: t('Schütze'), color: '#9dff3a' },
  splitter: { name: t('Teiler'), color: '#a66bff' },
  hunter: { name: t('JÄGER'), color: '#ff2d55' },
  boss1: { name: t('OVERSEER'), color: '#ff3df2' },
  boss2: { name: t('SANDWURM'), color: '#ff9a3c' },
  boss3: { name: t('VOID-HERZ'), color: '#4dff88' },
  // 2.0
  funke: { name: t('Funke'), color: '#f4ff6b' },
  weber: { name: t('Weber'), color: '#c9a7ff' },
  boss4: { name: t('TEMPEST'), color: '#6fb6ff' },
  phalanx: { name: t('PHALANX'), color: '#8fa8ff' },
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

const SKIN_FALLBACK = { name: t('Skin'), desc: '', color: null, trail: null, source: 'shop', cost: null, sig: '' };

/**
 * CONFIG.cosmetics.skins[id] → { name, desc, color, trail, source, cost, sig } (colours validated), or
 * null. sig (2.0.4): the skin's signature effect ('chrome', …; '' = none) – the offer's swatch shows it.
 */
export function skinInfo(id) {
  const s = cfg?.cosmetics?.skins?.[id];
  if (!isObj(s)) return id ? { ...SKIN_FALLBACK, name: String(id) } : null;
  const sig = isObj(s.effect) ? str(s.effect.signature) : '';
  return {
    name: str(s.name) || String(id),
    desc: str(s.desc),
    color: safeColor(s.color) || null,
    trail: safeColor(s.trail) || null,
    source: str(s.source) || 'shop',
    cost: Number.isFinite(Number(s.cost)) && s.cost != null ? Number(s.cost) : null,
    sig: /^[a-z]{1,12}$/.test(sig) ? sig : '',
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
    ['kill', t('Kill')],
    ['second', t('Sekunde')],
    ['level', t('Level')],
    ['miniBoss', t('Mini-Boss')],
    ['boss', t('Zonen-Boss')],
    ['extract', t('Extraktion')],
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
 * Stage 4: CONFIG.shop.overclock (the credit sink after the upgrades) → { name, desc, icon, color },
 * defaults (through t()) when the config has none yet.
 */
export function overclockInfo() {
  const o = isObj(cfg?.shop?.overclock) ? cfg.shop.overclock : {};
  return {
    name: str(o.name) || t('Kernboost'),
    desc: str(o.desc) || t('+2 % Grundschaden je Stufe'),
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

// --- 2.0 Phase 6: level-up card numbers ("Schaden 15 → 20") -------------------------------------
// Computed from CONFIG the way the simulation does it: a weapon's parameters at level L are
// base + levels[1..L-1].add (+ evolution.add when evolved, game/weapons.refreshWeapon); a passive's
// bonus at level L is the sum of levels[0..L-1].add / .pct (they stack additively, game/stats.js).
// 2.0 QA (player report "Kernboost: you keep buying, the damage does not go up"): weapon values are
// shown as the running world fires them – × the player's stats (runner, shop upgrades, Kernboost,
// passives; FIRED below), not the bare CONFIG values every player saw alike. Passive bonuses stay the
// passive's own (+10 % → +20 %). Unknown parameters are left out; an id or level the config lacks yields [].

/**
 * Number in the page's language (core/i18n.js NUM): at most `dec` decimals, no trailing zeros –
 * German decimal comma and "1.234" grouping, English "1,234.5".
 */
export function deNum(v, dec = 1) {
  const f = 10 ** dec;
  const r = Math.round((Number(v) || 0) * f) / f;
  const [int, frac] = Math.abs(r).toFixed(dec).split('.');
  let s = int;
  for (let i = s.length - 3; i > 0; i -= 3) s = s.slice(0, i) + NUM.thousands + s.slice(i);
  const tail = frac ? frac.replace(/0+$/, '') : '';
  return (r < 0 ? '-' : '') + s + (tail ? NUM.decimal + tail : '');
}

const signed = (s) => (s.charAt(0) === '-' ? s : '+' + s);
const NB = ' ';

// units of the card chips: German "15 %" / "1,4 s" (non-breaking space), English "15%" / "1.4 s"
const PCT = NUM.pct === '%' ? '%' : NB + '%';
const SEC = NB + t('s');
const HPS = NB + t('HP/s');

/**
 * Weapon parameters in display priority (the first changed ones make the card's lines). label: text
 * or { kind: text, '': fallback }; format: 'num' (1 decimal) | 'int' | 's' (seconds, 2 decimals) |
 * 'pct' (share → %) | 'rel' (relative to the level-1 value, %). A parameter without a label for the
 * weapon's kind is skipped.
 */
const WEAPON_PARAMS = [
  ['dmg', t('Schaden'), 'num'],
  ['count', { bolt: t('Bolzen'), orbit: t('Drohnen'), beam: t('Strahlen'), mine: t('Minen je Wurf'), '': t('Anzahl') }, 'int'],
  ['strikes', t('Blitze'), 'int'],
  ['burst', t('Salve'), 'int'],
  ['pulses', t('Wellen'), 'int'],
  ['pierce', t('Durchschlag'), 'int'],
  ['jumps', t('Sprünge'), 'int'],
  ['fork', t('Verzweigung'), 'int'],
  ['cd', t('Abklingzeit'), 's'],
  ['radius', { orbit: t('Orbit-Radius'), '': t('Radius') }, 'int'],
  ['range', t('Reichweite'), 'int'],
  ['width', t('Strahlbreite'), 'int'],
  ['needleDmg', t('Nadel-Schaden'), 'num'],
  ['stun', t('Lähmung'), 's'],
  ['slow', t('Verlangsamung'), 'pct'],
  ['pull', t('Sog'), 'int'],
  ['max', { mine: t('Minen max.') }, 'int'],
  ['jumpRange', t('Sprungweite'), 'int'],
  ['kb', t('Rückstoß'), 'int'],
  ['falloff', t('Durchschlagkraft'), 'pct'],
  ['speed', { orbit: t('Rotation') }, 'rel'],
  ['critArcs', t('Krit-Bögen'), 'int'],
  ['shield', t('Schild'), 's'],
  ['size', t('Größe'), 'int'],
];
const WEAPON_PARAM = new Map(WEAPON_PARAMS.map((p, i) => [p[0], { label: p[1], fmt: p[2], rank: i }]));

/** The lines of a new weapon, per kind (what it does in two or three numbers). */
const WEAPON_HEADLINE = {
  bolt: ['dmg', 'cd', 'count'],
  orbit: ['count', 'dmg'],
  chain: ['dmg', 'cd', 'jumps'],
  pulse: ['dmg', 'cd', 'radius'],
  beam: ['dmg', 'cd'],
  mine: ['dmg', 'cd', 'radius'],
  '': ['dmg', 'cd', 'count'],
};

/** Passive bonuses 'group:stat' → [label, format] ('pct': signed share in %, 'int', 'hps': HP/s). */
const PASSIVE_STAT = {
  'pct:moveSpeed': [t('Tempo'), 'pct'],
  'pct:cooldown': [t('Abklingzeit'), 'pct'],
  'pct:area': [t('Fläche'), 'pct'],
  'pct:duration': [t('Reichweite'), 'pct'],
  'pct:magnet': [t('Sammelradius'), 'pct'],
  'pct:maxHp': [t('max. HP'), 'pct'],
  'pct:damage': [t('Schaden'), 'pct'],
  'pct:xpGain': [t('XP'), 'pct'],
  'pct:creditGain': [t('Credits'), 'pct'],
  'pct:luck': [t('Glück'), 'pct'],
  'pct:projSpeed': [t('Geschosstempo'), 'pct'],
  'pct:knockback': [t('Rückstoß'), 'pct'],
  'add:armor': [t('Panzerung'), 'int'],
  'add:regen': [t('Reparatur'), 'hps'],
  'add:crit': [t('Krit-Chance'), 'pct'],
  'add:critMult': [t('Krit-Schaden'), 'pct'],
  'add:amount': [t('Geschosse'), 'int'],
  'add:maxHp': [t('max. HP'), 'int'],
  'add:moveSpeed': [t('Tempo'), 'int'],
};

// How game/weapons.js applies the player's stats at fire time, per weapon kind and parameter (keep the
// two in step – tests/cards.test.mjs checks the chips against what a running world fires):
//   dmg × damage · cd × cooldown · area × area · areaK × (1 + (area − 1) / 2)
//   durK × (1 + (duration − 1) / 2) · kb × knockback (combat.damageEnemy) · amount + amount
// count + amount is capped like the sim (MAX_TARGETS, MAX_ORBS, MAX_BEAMS, MAX_MINES_PER_DROP). A
// parameter not listed is fired as it is (pierce, falloff, stun, pulses, rotation …).
const FIRED = {
  bolt: { dmg: 'dmg', cd: 'cd', count: 'amount', range: 'durK', size: 'areaK', kb: 'kb' },
  orbit: { dmg: 'dmg', needleDmg: 'dmg', count: 'amount', radius: 'area', size: 'areaK', kb: 'kb' },
  chain: { dmg: 'dmg', cd: 'cd', jumps: 'amount', range: 'areaK', jumpRange: 'areaK', kb: 'kb' },
  pulse: { dmg: 'dmg', cd: 'cd', radius: 'area', kb: 'kb' },
  beam: { dmg: 'dmg', cd: 'cd', count: 'amount', width: 'areaK', kb: 'kb' },
  mine: { dmg: 'dmg', cd: 'cd', count: 'amount', max: 'amount', radius: 'area', kb: 'kb' },
};
const COUNT_CAP = { bolt: 16, orbit: 12, beam: 7, mine: 6 };

/** The stats game/weapons.js fires with, from world.stats (neutral for a missing world or key), or null. */
function fireStats(world) {
  const s = world && isObj(world.stats) ? world.stats : null;
  if (!s) return null;
  const f = (k, d) => (typeof s[k] === 'number' && Number.isFinite(s[k]) ? s[k] : d);
  return { damage: f('damage', 1), cooldown: f('cooldown', 1), area: f('area', 1), duration: f('duration', 1), knockback: f('knockback', 1), amount: f('amount', 0) };
}

/** Weapon parameters `p` (weaponParams) as fired with the stats `st` – a new object; `p` itself without stats. */
function firedParams(kind, p, st) {
  const map = FIRED[kind];
  if (!p || !st || !map) return p;
  const out = {};
  for (const k in p) {
    const mode = map[k];
    let v = p[k];
    if (mode === 'dmg') v *= st.damage;
    else if (mode === 'cd') v *= st.cooldown;
    else if (mode === 'area') v *= st.area;
    else if (mode === 'areaK') v *= 1 + (st.area - 1) * 0.5;
    else if (mode === 'durK') v *= 1 + (st.duration - 1) * 0.5;
    else if (mode === 'kb') v *= st.knockback;
    else if (mode === 'amount') v = k === 'count' && COUNT_CAP[kind] ? Math.min(COUNT_CAP[kind], v + st.amount) : v + st.amount;
    out[k] = v;
  }
  return out;
}

function weaponDef(id) {
  const w = cfgGroup('weapons')?.[id];
  return isObj(w) && isObj(w.base) && Array.isArray(w.levels) ? w : null;
}

/** A weapon's parameters at `level` (evolved: + evolution.add), or null. */
export function weaponParams(id, level, evolved = false) {
  const w = weaponDef(id);
  if (!w) return null;
  const p = {};
  for (const k in w.base) if (Number.isFinite(Number(w.base[k]))) p[k] = Number(w.base[k]);
  const lv = Math.max(1, level | 0);
  const addAll = (add) => {
    if (isObj(add)) for (const k in add) if (k in p && Number.isFinite(Number(add[k]))) p[k] += Number(add[k]);
  };
  for (let i = 1; i < lv && i < w.levels.length; i++) addAll(isObj(w.levels[i]) ? w.levels[i].add : null);
  if (evolved && isObj(w.evolution)) addAll(w.evolution.add);
  return p;
}

function weaponValue(fmt, v, base) {
  if (fmt === 's') return deNum(v, 2) + SEC;
  if (fmt === 'pct') return deNum(v * 100, 1) + PCT;
  if (fmt === 'rel') return deNum(base > 0 ? (v / base) * 100 : 100, 0) + PCT;
  if (fmt === 'int') return deNum(v, 0);
  return deNum(v, 1);
}

function weaponLabel(key, kind) {
  const meta = WEAPON_PARAM.get(key);
  if (!meta) return '';
  const l = meta.label;
  return typeof l === 'string' ? l : l[kind] || l[''] || '';
}

/**
 * Lines of a weapon card, at most `max`: the parameters that change from `fromP` to `toP` (priority
 * order), or – fromP null, a new weapon – its headline values at `toP`; both as fired with the player's
 * stats `st` (fireStats, null: the CONFIG values). → [{ label, from, to }]
 */
function weaponLines(id, fromP, toP, max, st = null) {
  const w = weaponDef(id);
  if (!w || !toP) return [];
  const kind = str(w.kind);
  const base = firedParams(kind, weaponParams(id, 1), st);
  fromP = firedParams(kind, fromP, st);
  toP = firedParams(kind, toP, st);
  const out = [];
  if (!fromP) {
    for (const key of WEAPON_HEADLINE[kind] || WEAPON_HEADLINE['']) {
      const label = weaponLabel(key, kind);
      if (!label || !(key in toP)) continue;
      out.push({ label, from: null, to: weaponValue(WEAPON_PARAM.get(key).fmt, toP[key], base[key]) });
      if (out.length >= max) break;
    }
    return out;
  }
  const changed = [];
  for (const key in toP) {
    if (!(key in fromP) || Math.abs(toP[key] - fromP[key]) < 1e-9) continue;
    const label = weaponLabel(key, kind);
    if (label) changed.push({ key, label, rank: WEAPON_PARAM.get(key).rank });
  }
  changed.sort((a, b) => a.rank - b.rank);
  for (const c of changed) {
    const fmt = WEAPON_PARAM.get(c.key).fmt;
    const a = weaponValue(fmt, fromP[c.key], base[c.key]);
    const b = weaponValue(fmt, toP[c.key], base[c.key]);
    if (a !== b) out.push({ label: c.label, from: a, to: b }); // rounding can hide a tiny change
    if (out.length >= max) break;
  }
  return out;
}

/** A passive's summed bonus at `level`: Map 'pct:damage' → 0.2 (definition order kept). */
function passiveBonus(id, level) {
  const p = cfgGroup('passives')?.[id];
  const out = new Map();
  if (!isObj(p) || !Array.isArray(p.levels)) return out;
  const lv = Math.min(level | 0, p.levels.length);
  for (let i = 0; i < lv; i++) {
    const l = p.levels[i];
    if (!isObj(l)) continue;
    for (const group of Object.keys(l)) {
      if ((group !== 'pct' && group !== 'add') || !isObj(l[group])) continue;
      for (const k in l[group]) {
        const v = Number(l[group][k]);
        if (!Number.isFinite(v)) continue;
        const key = group + ':' + k;
        out.set(key, (out.get(key) || 0) + v);
      }
    }
  }
  return out;
}

function passiveValue(fmt, v) {
  if (fmt === 'pct') return signed(deNum(v * 100, 1)) + PCT;
  if (fmt === 'hps') return signed(deNum(v, 1)) + HPS;
  return signed(deNum(v, 1));
}

function passiveLines(id, fromLevel, toLevel, max) {
  const before = passiveBonus(id, fromLevel);
  const out = [];
  for (const [key, v] of passiveBonus(id, toLevel)) {
    const meta = PASSIVE_STAT[key];
    if (!meta) continue;
    const prev = before.has(key) ? passiveValue(meta[1], before.get(key)) : null;
    out.push({ label: meta[0], from: prev, to: passiveValue(meta[1], v) });
    if (out.length >= max) break;
  }
  return out;
}

/** CONFIG.passives[id].desc (what the passive does in general) or ''. */
export function passiveDesc(id) {
  const p = cfgGroup('passives')?.[id];
  return (isObj(p) && str(p.desc)) || '';
}

/** CONFIG.weapons[id].desc (what the weapon does in general) or ''. */
export function weaponDesc(id) {
  const w = cfgGroup('weapons')?.[id];
  return (isObj(w) && str(w.desc)) || '';
}

/**
 * The number lines of a level-up / chest card (2.0 Phase 6); world = the running world (weapon values
 * × its stats, see FIRED; the heal and credits cards show the player's HP and the run's credits).
 * Weapon / upgrade: what the next level(s) change (≤ 3, a chest jump over two levels ≤ 4), a new weapon
 * its values at the card's level; passive: its bonus before → after (≤ 2); evolution: what it adds on top
 * of the max level (≤ 2). → [{ label, from (null: no arrow), to }], [] when the config lacks the item.
 * 2.0.1: an upgrade's chips are the only place its changes show (since 2.0 QA its text says what the
 * weapon does), so a chest jump gets a fourth one – Drohnen-Orbit 3 → 5 also makes the drones bigger.
 */
export function cardStats(card, world) {
  if (!isObj(card)) return [];
  const level = Math.max(0, card.level | 0);
  const steps = Math.max(1, card.steps | 0);
  const from = Math.max(0, level - steps);
  switch (card.kind) {
    case 'weapon':
    case 'upgrade':
      return weaponLines(card.id, from > 0 ? weaponParams(card.id, from) : null, weaponParams(card.id, level), steps > 1 ? 4 : 3, fireStats(world));
    case 'passive':
      return passiveLines(card.id, from, level, 2);
    case 'evolution': {
      const base = str(card.weaponId) || evolutionBase(card.id);
      const max = maxLevelOf(base);
      return weaponLines(base, weaponParams(base, max), weaponParams(base, max, true), 2, fireStats(world));
    }
    case 'heal': {
      const p = world && isObj(world.player) ? world.player : null;
      // 2.3 B/D: an abyss card carries what it really heals (share: the heal load, Blutdurst 0 – no chip then)
      const share = card.share !== undefined ? Number(card.share) : Number(cfg?.run?.healCard);
      if (!p || !(Number(p.maxHp) > 0) || !(share > 0)) return [];
      const hp = Math.max(0, Number(p.hp) || 0);
      const after = Math.min(p.maxHp, hp + p.maxHp * share);
      return [{ label: t('HP'), from: deNum(Math.ceil(hp), 0), to: deNum(Math.ceil(after), 0) }];
    }
    case 'credits': {
      const v = Number(card.value);
      const have = world ? Number(world.credits) : NaN;
      if (!(v > 0) || !Number.isFinite(have)) return [];
      return [{ label: t('Credits'), from: deNum(have, 0), to: deNum(have + v, 0) }];
    }
    default:
      return [];
  }
}
