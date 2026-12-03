// Dev preview for the UI layer: shows every screen and HUD state with mock data, without the
// game. Open http://localhost:5173/dev/ui-preview.html
//   ?screen=hud | levelup | evolution | results | pause | hint | toast | icons
//   stage 2: menu | shop | settings | portal | portal-final | boss | results-extracted |
//            results-dead | levelup-chest | hud-boss
//   stage 3: menu3 | daily | missions | login | collection | achievements | pass | offer | revive |
//            results-stage3 | shop-skins | shop-premium | levelup-adreroll | settings3 (see the stage-3 block)
//   &outcome=extracted (results)  &low=1 (HUD low HP)  &heat=N  &credits=N  &notch=1 (fake safe areas)
//   &daily=1 (portal / portal-final as a daily run)
//   &tab=upgrades|characters|weapons (shop)  &view=N (menu: carousel index)
//   &config=0 (skip src/config.js) &tools=1 (floating buttons to switch screens) &freeze=1
// window.__uiPreview.check() lists overflowing / clipped elements, e.g. for
//   node tools/browser-check.mjs --url ".../dev/ui-preview.html?screen=levelup" --eval "window.__uiPreview.check()"
// The stage-2 mock "meta" below turns a tiny profile into MenuModel / ShopModel (§13.4) the way
// src/meta/views.js does, so menu and shop can be clicked through (buy, select, zones).
// Math.random is fine here: this file is dev tooling, not simulation.

import { createUI } from '../src/ui/ui.js';
import { CONFIRM_MIN_MS, fmtInt, nbsp } from '../src/ui/dom.js';
import { ICON_IDS, icon } from '../src/ui/icons.js';
import { CONFIG } from '../src/config.js';

const params = new URLSearchParams(location.search);
const screen = params.get('screen') || '';
const low = params.get('low') === '1';
const freeze = params.get('freeze') === '1';
const app = document.getElementById('app');
const uiRoot = document.getElementById('ui');

if (params.get('notch') === '1') {
  uiRoot.style.setProperty('--vr-safe-top', '47px');
  uiRoot.style.setProperty('--vr-safe-bottom', '34px');
}
if (params.get('tools') === '1') document.body.classList.add('pv-tools');

// --- mock data ------------------------------------------------------------------------------

const CARDS = {
  chainNew: {
    kind: 'weapon',
    id: 'chain',
    level: 1,
    maxLevel: 5,
    name: 'Blitzkette',
    desc: 'Blitz trifft den nächsten Gegner und springt auf 2 weitere über.',
    icon: 'chain',
    color: '#9ad8ff',
    rarity: 'rare',
  },
  plasmaUp: {
    kind: 'upgrade',
    id: 'plasma',
    level: 3,
    maxLevel: 5,
    name: 'Plasma-Bolzen',
    desc: '+1 Bolzen – trifft ein weiteres Ziel.',
    icon: 'plasma',
    color: '#3ef6ff',
    rarity: 'common',
  },
  overclockNew: {
    kind: 'passive',
    id: 'overclock',
    level: 1,
    maxLevel: 5,
    name: 'Übertakter',
    desc: 'Abklingzeit aller Waffen -7 %.',
    icon: 'overclock',
    color: '#ff9f1c',
    rarity: 'common',
  },
  waveNew: {
    kind: 'weapon',
    id: 'wave',
    level: 1,
    maxLevel: 5,
    name: 'Schockwelle',
    desc: 'Druckwelle um dich: Schaden, Rückstoß, löscht feindliche Geschosse.',
    icon: 'wave',
    color: '#ff7ad9',
    rarity: 'rare',
  },
  servoUp: {
    kind: 'passive',
    id: 'servo',
    level: 3,
    maxLevel: 5,
    name: 'Servo-Antrieb',
    desc: '+8 % Bewegungstempo.',
    icon: 'servo',
    color: '#5effd2',
    rarity: 'common',
  },
  cellUp: {
    kind: 'passive',
    id: 'cell',
    level: 4,
    maxLevel: 5,
    name: 'Energiezelle',
    desc: '+10 % Schaden.',
    icon: 'cell',
    color: '#ffd23f',
    rarity: 'rare',
  },
  magnetNew: {
    kind: 'passive',
    id: 'magnet',
    level: 1,
    maxLevel: 5,
    name: 'Magnetfeld',
    desc: '+25 % Sammelradius.',
    icon: 'magnet',
    color: '#c77dff',
    rarity: 'common',
  },
  evoPlasma: {
    kind: 'evolution',
    id: 'plasmaStorm',
    weaponId: 'plasma',
    level: 5,
    maxLevel: 5,
    name: 'Plasma-Sturm',
    desc: 'Salven aus je 3 Bolzen auf bis zu 4 Ziele. Größere Bolzen, Durchschlag 3.',
    icon: 'plasmaStorm',
    color: '#6b7bff',
    rarity: 'legendary',
  },
  dronesMax: {
    kind: 'upgrade',
    id: 'drones',
    level: 5,
    maxLevel: 5,
    name: 'Drohnen-Orbit',
    desc: 'Orbit-Radius +28 %, größere Drohnen.',
    icon: 'drones',
    color: '#5effa8',
    rarity: 'epic',
  },
  heal: {
    kind: 'heal',
    id: 'heal',
    level: 0,
    maxLevel: 0,
    name: 'Reparatur',
    desc: 'Stellt 30 % deiner HP wieder her.',
    icon: 'heal',
    color: '#ff4d79',
    rarity: 'common',
  },
  credits: {
    kind: 'credits',
    id: 'credits',
    level: 0,
    maxLevel: 0,
    name: 'Datencache',
    desc: '+30 Credits.',
    icon: 'credits',
    color: '#ffd23f',
    rarity: 'common',
    value: 30,
  },
};

const DECKS = {
  levelup: [CARDS.chainNew, CARDS.plasmaUp, CARDS.overclockNew],
  levelupAlt: [CARDS.waveNew, CARDS.servoUp, CARDS.cellUp],
  evolution: [CARDS.evoPlasma, CARDS.dronesMax, CARDS.heal],
  evolutionAlt: [CARDS.evoPlasma, CARDS.cellUp, CARDS.credits],
};

function mockWorld() {
  const evo = screen === 'levelup-evo';
  return {
    state: 'playing',
    time: 154.2,
    level: evo ? 15 : 7,
    xp: 23,
    xpToNext: 40,
    pendingLevelUps: evo ? 2 : 1,
    kills: 1238,
    credits: 157,
    heat: Number(params.get('heat') ?? 2),
    combo: { count: 12, timer: 1.6, best: 31 },
    player: { x: 0, y: 0, r: 13, hp: low ? 22 : 74, maxHp: 110, alive: true },
    weapons: evo
      ? [
          { id: 'plasma', level: 5, evolved: false },
          { id: 'drones', level: 4, evolved: false },
          { id: 'chain', level: 2, evolved: false },
        ]
      : [
          { id: 'plasma', level: 2, evolved: false },
          { id: 'drones', level: 4, evolved: false },
        ],
    passives: evo ? { overclock: 2, lens: 1, cell: 3, nanobots: 1 } : { servo: 2, lens: 1 },
    rerolls: 2,
    // stage 2
    retention: 0.3,
    nextPortalAt: 180,
    portal: screen === 'hud-boss' ? { x: 0, y: -120, r: 30, life: 14.2, maxLife: 20, final: false, charge: 0, index: 2, id: 2 } : null,
    bossBar:
      screen === 'hud-boss'
        ? { name: 'OVERSEER', title: 'Zonen-Boss · Neon-Distrikt', kind: 2, hp: 17200, maxHp: 26000, phase: 1, color: '#ff3df2', accent: '#3ef6ff' }
        : null,
  };
}

const SUMMARY_DEAD = {
  outcome: 'dead',
  time: 272.4,
  kills: 1342,
  level: 17,
  credits: 486,
  creditsKept: 145,
  retention: 0.3,
  heat: 2,
  bestCombo: 48,
  damageDealt: 184532,
  // 2.0.1: what the damage tile shows – the whole output (overkill included) and "×2,20 pro Treffer"
  // (Waffenkalibrierung 5, Energiezelle 4, Kernboost 25); landscape shows the short form "251K"
  damageOutput: 251904,
  damageMult: 2.2,
  zoneIndex: 0,
  characterId: 'vex',
  seed: 'dev',
  daily: false,
  weapons: [
    { id: 'plasma', level: 5, evolved: true },
    { id: 'drones', level: 4, evolved: false },
    { id: 'chain', level: 3, evolved: false },
    { id: 'wave', level: 1, evolved: false },
  ],
  passives: { overclock: 3, lens: 2, cell: 4, servo: 1, nanobots: 2 },
  evolutions: ['plasmaStorm'],
  enemyKills: { glitch: 980, brute: 61, dasher: 120, shooter: 77, splitter: 104 },
  miniBossKills: 0,
  bossKilled: false,
};

const SUMMARY_EXTRACTED = {
  ...SUMMARY_DEAD,
  outcome: 'extracted',
  time: 181.9,
  kills: 811,
  level: 13,
  credits: 1240,
  creditsKept: 1240,
  retention: 1,
  heat: 3,
  bestCombo: 36,
  damageDealt: 96011,
  damageOutput: 118437,
  damageMult: 1, // the daily ignores the shop, and no damage passive here
  daily: true,
  weapons: [
    { id: 'drones', level: 5, evolved: true },
    { id: 'wave', level: 3, evolved: false },
  ],
  passives: { lens: 2, plating: 1, magnet: 3 },
  evolutions: ['droneHalo'],
};

const SETTINGS = { music: true, sfx: true, vibration: false, control: 'fixed', showFps: false };

// --- stage 2 mocks: profile → MenuModel / ShopModel (stand-in for src/meta/views.js) --------------

const STAT_LABEL = {
  maxHp: 'max. HP',
  damage: 'Schaden',
  moveSpeed: 'Tempo',
  cooldown: 'Abklingzeit',
  magnet: 'Sammelradius',
  armor: 'Panzerung',
  regen: 'HP/s',
  crit: 'Krit-Chance',
  area: 'Fläche',
  xpGain: 'XP',
  creditGain: 'Credits',
  luck: 'Glück',
};
const fmtNum = (v) => String(Math.round(v * 100) / 100).replace('.', ',');

function effectText(u, level) {
  if (level <= 0) return '–';
  const parts = [];
  const m = u.mods || {};
  for (const k in m.pct || {}) {
    const v = m.pct[k] * level * 100;
    parts.push(`${v > 0 ? '+' : '–'}${fmtNum(Math.abs(v))} % ${STAT_LABEL[k] || k}`);
  }
  for (const k in m.add || {}) {
    const v = m.add[k] * level;
    parts.push(k === 'crit' ? `+${fmtNum(v * 100)} % ${STAT_LABEL[k]}` : `+${fmtNum(v)} ${STAT_LABEL[k] || k}`);
  }
  const e = u.effect || {};
  if (e.retention) parts.push(`+${fmtNum(e.retention * level * 100)} % Credits bei Tod`);
  if (e.rerolls) parts.push(`+${e.rerolls * level}× Neu mischen pro Run`);
  if (e.mining) parts.push(`${(CONFIG.mining && CONFIG.mining.rate[level]) || 0} Credits/h`);
  if (e.revives) parts.push(`${e.revives * level}× Wiederbelebung`);
  return parts.join(', ');
}

function freshProfile() {
  return {
    credits: Number(params.get('credits') ?? 1240),
    heat: Number(params.get('heat') ?? 2),
    bestHeat: 4,
    upgrades: { hp: 2, damage: 1, magnet: 5, retention: 1 },
    characters: ['vex'],
    weapons: [],
    selected: { character: 'vex', zone: 0 },
    zonesUnlocked: 2,
    zoneBest: [
      { time: 312, credits: 650, cleared: true },
      { time: 141, credits: 120, cleared: false },
      { time: 0, credits: 0, cleared: false },
    ],
  };
}
let profile = freshProfile();

const CHAR_BARS = { vex: { hp: 0.55, speed: 0.72, power: 0.6 }, nova: { hp: 0.42, speed: 0.62, power: 0.78 }, krait: { hp: 0.92, speed: 0.45, power: 0.58 } };

function charModels() {
  return Object.entries(CONFIG.characters).map(([id, c]) => {
    const owned = profile.characters.includes(id);
    const w = CONFIG.weapons[c.startWeapon];
    return {
      id,
      name: c.name,
      title: c.title,
      desc: c.desc,
      color: c.color,
      owned,
      selected: profile.selected.character === id,
      cost: c.cost,
      affordable: !owned && profile.credits >= c.cost,
      startWeapon: { id: c.startWeapon, name: w.name, icon: w.icon, color: w.color },
      bars: CHAR_BARS[id] || { hp: 0.5, speed: 0.5, power: 0.5 },
    };
  });
}

function shopModel() {
  return {
    credits: profile.credits,
    upgrades: Object.entries(CONFIG.shop.upgrades).map(([id, u]) => {
      const level = profile.upgrades[id] || 0;
      const cost = level >= u.maxLevel ? null : u.cost[level];
      return {
        id,
        name: u.name,
        desc: u.desc,
        icon: u.icon,
        color: u.color,
        level,
        maxLevel: u.maxLevel,
        cost,
        affordable: cost !== null && profile.credits >= cost,
        effectNow: effectText(u, level),
        effectNext: cost === null ? null : effectText(u, level + 1),
      };
    }),
    characters: charModels(),
    weapons: Object.entries(CONFIG.weapons)
      .filter(([, w]) => w.unlock)
      .map(([id, w]) => {
        const owned = profile.weapons.includes(id);
        const req = CONFIG.passives[w.evolution.requires];
        return {
          id,
          name: w.name,
          desc: w.desc,
          icon: w.icon,
          color: w.color,
          owned,
          cost: w.unlock,
          affordable: !owned && profile.credits >= w.unlock,
          evolution: {
            id: w.evolution.id,
            name: w.evolution.name,
            icon: w.evolution.icon,
            color: w.evolution.color,
            requires: { id: w.evolution.requires, name: req.name, icon: req.icon },
          },
        };
      }),
  };
}

function menuModel() {
  const chars = charModels();
  const zones = CONFIG.zones.map((z, i) => {
    const prevBoss = i > 0 ? CONFIG.bosses[CONFIG.zones[i - 1].boss] : null;
    const b = profile.zoneBest[i] || {};
    return {
      index: i,
      name: z.name,
      palette: z.palette,
      unlocked: i < profile.zonesUnlocked,
      selected: profile.selected.zone === i,
      cleared: !!b.cleared,
      bossName: CONFIG.bosses[z.boss].name,
      lockText: prevBoss ? `Besiege ${prevBoss.name}` : '',
      best: { time: b.time || 0, credits: b.credits || 0 },
    };
  });
  const shop = shopModel();
  const creditsMul = 1 + 0.25 * profile.heat;
  const enemiesPct = Math.round(profile.heat * 15);
  return {
    credits: profile.credits,
    heat: profile.heat,
    bestHeat: profile.bestHeat,
    heatInfo: { creditsMul, enemiesPct, label: `Credits ×${fmtNum(creditsMul)} · Gegner +${enemiesPct} %` },
    character: chars.find((c) => c.selected) || chars[0],
    characters: chars,
    zone: zones[profile.selected.zone],
    zones,
    shopBadge:
      shop.upgrades.filter((u) => u.affordable).length +
      shop.characters.filter((c) => c.affordable).length +
      shop.weapons.filter((w) => w.affordable).length,
    version: CONFIG.version,
  };
}

/** meta/shop.js stand-in: same result shape { ok, reason, cost, level }. */
function mockBuy(kind, id) {
  if (kind === 'upgrade') {
    const u = CONFIG.shop.upgrades[id];
    if (!u) return { ok: false, reason: 'unknown', cost: null };
    const lv = profile.upgrades[id] || 0;
    if (lv >= u.maxLevel) return { ok: false, reason: 'max', cost: null, level: lv };
    const cost = u.cost[lv];
    if (profile.credits < cost) return { ok: false, reason: 'credits', cost, level: lv };
    profile.credits -= cost;
    profile.upgrades[id] = lv + 1;
    return { ok: true, reason: null, cost, level: lv + 1 };
  }
  const list = kind === 'character' ? profile.characters : profile.weapons;
  const cfg = kind === 'character' ? CONFIG.characters[id] : CONFIG.weapons[id];
  if (!cfg) return { ok: false, reason: 'unknown', cost: null };
  const cost = kind === 'character' ? cfg.cost : cfg.unlock;
  if (list.includes(id)) return { ok: false, reason: 'max', cost: null };
  if (profile.credits < cost) return { ok: false, reason: 'credits', cost };
  profile.credits -= cost;
  list.push(id);
  return { ok: true, reason: null, cost };
}

const PORTAL_MODEL = {
  credits: 340,
  keepExtract: 340,
  keepDeath: 102,
  retentionPct: 30,
  heat: 2,
  heatAfterExtract: 3,
  heatAfterDeath: 1,
  time: 120,
  final: false,
  index: 2,
  daily: false,
  nextThreat: { kind: 'mini', name: 'JÄGER', inSeconds: 20 },
};

const PORTAL_FINAL = {
  ...PORTAL_MODEL,
  credits: 1240,
  keepExtract: 1240,
  keepDeath: 372,
  time: 342,
  final: true,
  index: 5,
  nextThreat: { kind: 'mini', name: 'JÄGER', inSeconds: 18 },
};

const REWARD_EXTRACTED = {
  credits: 1240,
  balance: 2480,
  heatBefore: 2,
  heatAfter: 3,
  zoneUnlocked: 1,
  records: [
    { key: 'credits', value: 1240, prev: 980 },
    { key: 'combo', value: 36, prev: 31 },
  ],
  firstExtraction: false,
  firstBossKill: true,
  duplicate: false,
};

const REWARD_DEAD = {
  credits: 145,
  balance: 1385,
  heatBefore: 2,
  heatAfter: 1,
  zoneUnlocked: null,
  records: [{ key: 'kills', value: 1342, prev: 1200 }],
  firstExtraction: false,
  firstBossKill: false,
  duplicate: false,
};

const CHEST_CARDS = () => [
  { ...CARDS.evoPlasma },
  { ...CARDS.cellUp, rarity: 'epic' },
  { ...CARDS.chainNew, rarity: 'rare' },
];

// --- fake game backdrop (drawn once; contrast check for the overlays) --------------------------

function mulberry32(a) {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function drawBackdrop() {
  const canvas = document.getElementById('bg');
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  const g = canvas.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  const rnd = mulberry32(7);

  g.fillStyle = '#07040f';
  g.fillRect(0, 0, w, h);
  g.strokeStyle = 'rgba(64, 36, 150, 0.42)';
  g.lineWidth = 1;
  g.beginPath();
  const cell = 46;
  for (let x = (w / 2) % cell; x < w; x += cell) {
    g.moveTo(Math.round(x) + 0.5, 0);
    g.lineTo(Math.round(x) + 0.5, h);
  }
  for (let y = (h / 2) % cell; y < h; y += cell) {
    g.moveTo(0, Math.round(y) + 0.5);
    g.lineTo(w, Math.round(y) + 0.5);
  }
  g.stroke();

  const glow = (x, y, r, rgb, a) => {
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, `rgba(${rgb}, ${a})`);
    gr.addColorStop(1, `rgba(${rgb}, 0)`);
    g.fillStyle = gr;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  };
  const shape = (kind, x, y, r, rot, color, rgb) => {
    glow(x, y, r * 2.6, rgb, 0.32);
    g.save();
    g.translate(x, y);
    g.rotate(rot);
    g.beginPath();
    const n = { tri: 3, square: 4, hex: 6, diamond: 4, arrow: 3 }[kind] || 4;
    const off = kind === 'diamond' ? 0 : kind === 'square' ? Math.PI / 4 : -Math.PI / 2;
    for (let i = 0; i < n; i++) {
      const a = off + (i / n) * Math.PI * 2;
      const rr = kind === 'arrow' && i === 0 ? r * 1.4 : r;
      g.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
    }
    g.closePath();
    g.fillStyle = `rgba(${rgb}, 0.22)`;
    g.fill();
    g.strokeStyle = color;
    g.lineWidth = 2;
    g.stroke();
    g.restore();
  };

  const px = w / 2;
  const py = h * 0.52;
  const enemies = [
    ['tri', '#ff3df2', '255, 61, 242', 9],
    ['square', '#ff8a2a', '255, 138, 42', 18],
    ['arrow', '#ffe23d', '255, 226, 61', 12],
    ['hex', '#9dff3a', '157, 255, 58', 13],
    ['diamond', '#a66bff', '166, 107, 255', 15],
  ];
  for (let i = 0; i < 46; i++) {
    const e = enemies[i % 7 < 4 ? 0 : (i % 5)];
    const a = rnd() * Math.PI * 2;
    const d = 90 + rnd() * Math.max(w, h) * 0.55;
    shape(e[0], px + Math.cos(a) * d, py + Math.sin(a) * d, e[3], rnd() * 6, e[1], e[2]);
  }
  const xp = [['63, 208, 255', '#3fd0ff'], ['107, 255, 142', '#6bff8e'], ['196, 107, 255', '#c46bff']];
  for (let i = 0; i < 30; i++) {
    const c = xp[i % 7 === 0 ? 2 : i % 3 === 0 ? 1 : 0];
    const x = rnd() * w;
    const y = rnd() * h;
    glow(x, y, 12, c[0], 0.45);
    g.fillStyle = c[1];
    g.beginPath();
    g.moveTo(x, y - 5);
    g.lineTo(x + 3.5, y);
    g.lineTo(x, y + 5);
    g.lineTo(x - 3.5, y);
    g.closePath();
    g.fill();
  }
  // drones + bolts + player
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.4;
    const x = px + Math.cos(a) * 64;
    const y = py + Math.sin(a) * 64;
    glow(x, y, 22, '94, 255, 168', 0.45);
    g.fillStyle = '#5effa8';
    g.beginPath();
    g.arc(x, y, 7, 0, Math.PI * 2);
    g.fill();
  }
  g.strokeStyle = '#3ef6ff';
  g.lineWidth = 3;
  g.lineCap = 'round';
  for (let i = 0; i < 5; i++) {
    const a = -1.2 + i * 0.55;
    const d = 40 + i * 26;
    const x = px + Math.cos(a) * d;
    const y = py + Math.sin(a) * d;
    glow(x, y, 14, '62, 246, 255', 0.5);
    g.beginPath();
    g.moveTo(x - Math.cos(a) * 10, y - Math.sin(a) * 10);
    g.lineTo(x, y);
    g.stroke();
  }
  glow(px, py, 70, '62, 246, 255', 0.3);
  g.fillStyle = '#e9feff';
  g.beginPath();
  g.arc(px, py, 11, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = '#3ef6ff';
  g.lineWidth = 3;
  g.beginPath();
  g.arc(px, py, 15, 0, Math.PI * 2);
  g.stroke();
  // vignette
  const v = g.createRadialGradient(px, py, Math.min(w, h) * 0.35, px, py, Math.max(w, h) * 0.75);
  v.addColorStop(0, 'rgba(0,0,0,0)');
  v.addColorStop(1, 'rgba(0,0,0,0.55)');
  g.fillStyle = v;
  g.fillRect(0, 0, w, h);
}

// --- UI wiring --------------------------------------------------------------------------------

// Stage 4: every UI sound lands here ({ name, arg, t }); &sfx=1 also logs them to the console.
const SFX = [];
const ui = createUI(uiRoot, {
  onPause() {
    ui.showPause(SETTINGS, pauseHandlers());
  },
  config: params.get('config') === '0' ? null : CONFIG, // like main.js: no lazy import race
  onSfx(name, arg) {
    SFX.push({ name, arg, t: performance.now() });
    if (SFX.length > 400) SFX.splice(0, 200);
    if (params.get('sfx') === '1') console.log('[sfx]', name, arg === undefined ? '' : arg);
  },
});

const world = mockWorld();
let worldLive = !freeze;

function pauseHandlers() {
  return {
    onResume: () => ui.toast('Weiter geht’s', 'info'),
    onRestart: () => ui.toast('Neustart', 'warn', { icon: 'restart' }),
    onQuit: () => ui.toast('Run aufgegeben', 'warn', { icon: 'flag' }),
    onSetting: (key, value) => {
      SETTINGS[key] = value;
      ui.toast(`${key} = ${value}`, 'info', { icon: 'settings' });
    },
    onDebug: () => ui.toast('Debug-Modus aktiv', 'good'),
  };
}

let deckFlip = false;
function showDeck(name) {
  const base = name === 'evolution' ? 'evolution' : 'levelup';
  const deck = DECKS[deckFlip ? base + 'Alt' : base];
  ui.showLevelUp(deck, {
    rerolls: world.rerolls,
    onPick(index) {
      const card = deck[index];
      ui.toast(`Gewählt: ${card.name}`, card.kind === 'evolution' ? 'epic' : 'good', { icon: card.icon });
      setTimeout(() => showDeck(name), 1400);
    },
    onReroll() {
      world.rerolls = Math.max(0, world.rerolls - 1);
      deckFlip = !deckFlip;
      showDeck(name);
    },
  });
}

function showResults(outcome) {
  ui.showResults(outcome === 'extracted' ? SUMMARY_EXTRACTED : SUMMARY_DEAD, {
    notes:
      outcome === 'extracted'
        ? [{ text: 'Neuer Rekord: 1.240 Credits', kind: 'record' }]
        : [{ text: 'Nur 19 s bis zum Rekord', kind: 'near' }],
    onRestart: () => {
      ui.toast('Neuer Run …', 'info', { icon: 'restart' });
      setTimeout(() => showResults(outcome), 1200);
    },
    onMenu: () => {
      ui.toast('Menü (Stufe 2)', 'info', { icon: 'menu' });
      setTimeout(() => showResults(outcome), 1200);
    },
  });
}

// --- stage 2 screens ----------------------------------------------------------------------------

function settingsHandlers() {
  return {
    onSetting: (key, value) => {
      SETTINGS[key] = value;
    },
    onClose: () => {},
    onDebug: () => ui.toast('Debug-Modus aktiv', 'good'),
  };
}

function shopHandlers() {
  return {
    onBuy(kind, id) {
      const res = mockBuy(kind, id);
      if (res.ok && kind === 'character') profile.selected.character = id;
      ui.updateShop(shopModel());
      return res;
    },
    onSelectCharacter(id) {
      if (profile.characters.includes(id)) profile.selected.character = id;
      ui.updateShop(shopModel());
    },
    onClose() {
      if (ui.isOpen('menu')) ui.updateMenu(menuModel());
    },
  };
}

function menuHandlers() {
  return {
    onStart(info) {
      ui.toast(`Run: ${String(info && info.characterId).toUpperCase()} · Zone ${((info && info.zoneIndex) | 0) + 1}`, 'good', { icon: 'play' });
      setTimeout(() => showMenu(), 1400);
    },
    onShop: () => ui.showShop(shopModel(), { ...shopHandlers(), tab: params.get('tab') || undefined }),
    onSettings: () => ui.showSettings(SETTINGS, settingsHandlers()),
    onCharacter(id) {
      if (!profile.characters.includes(id)) return;
      profile.selected.character = id;
      ui.updateMenu(menuModel());
    },
    onZone(index) {
      if (index >= profile.zonesUnlocked) return;
      profile.selected.zone = index;
      ui.updateMenu(menuModel());
    },
    onBuyCharacter(id) {
      const res = mockBuy('character', id);
      if (res.ok) profile.selected.character = id;
      ui.updateMenu(menuModel());
      return res;
    },
  };
}

function showMenu() {
  ui.showMenu(menuModel(), menuHandlers());
  const view = Number(params.get('view') || 0);
  for (let i = 0; i < view; i++) window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
}

function showPortal(final) {
  const model = final ? PORTAL_FINAL : PORTAL_MODEL;
  // &daily=1: the daily variant (heat stays; the extraction's points instead of the heat note)
  ui.showPortal(params.get('daily') === '1' ? { ...model, daily: true, heatStep: null } : model, {
    onExtract: () => {
      ui.toast('Extrahiert!', 'good', { icon: 'portal' });
      setTimeout(() => showPortal(final), 1400);
    },
    onContinue: () => {
      ui.toast('Weiterkämpfen', 'warn', { icon: 'fight' });
      setTimeout(() => showPortal(final), 1400);
    },
  });
}

function showBossLoop() {
  let n = 0;
  const next = () => {
    if (n % 2 === 0) ui.showBossBanner('OVERSEER', 2, 'Zonen-Boss · Neon-Distrikt');
    else ui.showBossBanner('JÄGER', 1, 'Mini-Boss');
    n++;
    setTimeout(next, 3200);
  };
  next();
}

function showResults2(outcome) {
  const extracted = outcome === 'extracted';
  ui.showResults(extracted ? { ...SUMMARY_EXTRACTED, daily: false, zoneCleared: true, bossKilled: true } : SUMMARY_DEAD, {
    reward: extracted ? REWARD_EXTRACTED : REWARD_DEAD,
    explainDeath: !extracted,
    notes: extracted ? [] : [{ text: 'Nur 19 s bis zum Rekord', kind: 'near' }],
    onRestart: () => {
      ui.toast('Neuer Run …', 'info', { icon: 'restart' });
      setTimeout(() => showResults2(outcome), 1200);
    },
    onMenu: () => showMenu(),
  });
}

function showChest() {
  // like main.js: a chest offers NEU MISCHEN while the run has rerolls left
  ui.showLevelUp(CHEST_CARDS(), {
    title: 'TRUHE',
    world,
    rerolls: Math.max(1, world.rerolls | 0),
    onReroll() {
      showChest();
    },
    onPick(index) {
      ui.toast(`Beute: ${CHEST_CARDS()[index].name}`, 'epic', { icon: 'chest' });
      setTimeout(showChest, 1400);
    },
  });
}

function showIcons() {
  const sheet = document.createElement('div');
  sheet.className = 'pv-icons';
  const colors = ['#3ef6ff', '#5effa8', '#ff7ad9', '#ffd23f', '#c77dff', '#ff9f1c'];
  sheet.innerHTML = ICON_IDS.map(
    (id, i) =>
      `<div>${icon(id, colors[i % colors.length])}<span class="small">${icon(id, '#e8f6ff', { glow: false })}</span>${id}</div>`,
  ).join('');
  app.appendChild(sheet);
}

function showIndex() {
  const box = document.createElement('div');
  box.className = 'pv-index';
  const links = [
    ['hud', 'HUD', 'Live-Mock: Timer, Kills, Combo, Heat, XP'],
    ['hud&low=1', 'HUD – wenig HP', 'Pulsierende HP-Warnung'],
    ['levelup', 'Level-up', '3 Karten, Neu mischen, Ausrüstung'],
    ['levelup-evo', 'Level-up mit Evolution', 'Goldene Evolutionskarte'],
    ['results', 'Ergebnis – Tod', 'SIGNAL VERLOREN, 30 % behalten'],
    ['results&outcome=extracted', 'Ergebnis – Extraktion', 'EXTRAKTION ERFOLGREICH'],
    ['pause', 'Pause', 'Einstellungen, Neustart mit Bestätigung'],
    ['hint', 'Hinweise', 'Geisterfinger + Pfeil-Hinweis'],
    ['toast', 'Toasts', 'info · good · warn · epic'],
    ['icons', 'Icons', 'Alle Symbole aus ui/icons.js'],
    ['menu', 'Hauptmenü (Stufe 2)', 'Credits, Heat, Runner-Karussell, Zonen, START'],
    ['shop', 'Shop', 'Upgrades, Runner, Arsenal – Kaufen mit Bestätigung'],
    ['settings', 'Einstellungen', 'Zahnrad im Menü'],
    ['portal', 'Portal-Entscheidung', 'NOCH EINE MINUTE?'],
    ['portal-final', 'Finales Portal', 'Zone geschafft (gold)'],
    ['boss', 'Boss-Banner', 'ACHTUNG – ZONEN-BOSS / MINI-BOSS'],
    ['hud-boss', 'HUD mit Boss + Portal', 'Boss-Leiste, PORTAL 0:14'],
    ['results-extracted', 'Ergebnis – Extraktion + Belohnung', 'Kontostand, Heat ↑, Zone frei, Rekorde'],
    ['results-dead', 'Ergebnis – Tod + Belohnung', '30 % behalten, Heat ↓, Erklärung'],
    ['levelup-chest', 'Truhe', 'Goldene Karten-Auswahl „TRUHE“'],
    ['menu3', 'Menü (Stufe 3)', 'Hub-Kacheln, Mining-Bot, Tagesbonus, Angebot'],
    ['daily', 'Daily Challenge', 'Geliehener Runner, Countdown, Bestenliste'],
    ['missions', 'Missionen', '3 Missionen, Tauschen mit Bestätigung'],
    ['login', 'Tagesbonus', '7 Felder, Abholen mit Feier'],
    ['collection', 'Sammelbuch', 'Kategorien, Silhouetten, Sterne'],
    ['achievements', 'Erfolge', 'Fortschritt, Belohnungen'],
    ['pass', 'Battle Pass', 'Gratis- und Premium-Spur, Abholen'],
    ['offer', 'Starterpaket', 'Ehrliches Angebot, Testkauf'],
    ['revive', 'Wiederbeleben', 'Countdown-Ring, Werbung freiwillig'],
    ['results-stage3', 'Ergebnis (Stufe 3)', 'Fast-geschafft, Missionen, Pass-XP, Verdoppeln'],
    ['results-stage3&daily=1', 'Ergebnis – Daily', 'Punkte, Platz, Bestwert'],
    ['results-stage3&explain=1', 'Ergebnis – erster Tod', '30-%-Regel ohne Scrollen sichtbar'],
    ['shop-skins', 'Shop – Skins', 'Farbmuster, Quelle, Kaufen, Wählen'],
    ['shop-premium', 'Shop – Premium', 'Werbefrei, Starterpaket, Premium-Pass'],
    ['levelup-adreroll', 'Level-up – Gratis neu mischen', 'Rewarded Reroll ohne Rerolls'],
    ['settings3', 'Einstellungen (Stufe 3)', 'Name, Käufe wiederherstellen'],
    ['evolution', 'Evolution (Stufe 4)', 'Fusions-Banner: Basiswaffe → Evolution'],
    ['evolution&queue=1', 'Evolution + Boss-Banner', 'Warteschlange ohne Überlappung'],
    ['combo', 'Combo-Meilensteine', '25 · 50 · 100 · 200 · 300 · 500 · 1000'],
    ['settings4', 'Einstellungen (Stufe 4)', 'Vollbild-Zeile'],
    ['pass-theme', 'Pass mit Saison-Thema', 'Thema + ehrliche Wiederholungs-Notiz'],
    ['shop-overclock', 'Shop – Kernboost', 'Credit-Senke bis Stufe 25 (&oc=locked|max)'],
    ['hud-daily', 'HUD in der Daily', 'Punkte-Chip unter dem Timer'],
    ['pause-daily', 'Pause in der Daily', 'Bestwert heute'],
  ];
  box.innerHTML =
    '<h1>VOID RUNNERS · UI</h1><p>Vorschau aller Overlays mit Mock-Daten. Zusätze: &amp;notch=1 (Safe-Area), &amp;tools=1 (Umschalter), &amp;config=0.</p>' +
    links.map(([q, t, d]) => `<a href="?screen=${q}">${t}<small>${d}</small></a>`).join('');
  app.appendChild(box);
}

// --- mock simulation for the HUD -------------------------------------------------------------

let nextKill = 0.2;
let nextHit = 2.5;
function simStep(w, dt) {
  w.time += dt;
  const lull = w.time % 11 > 8.4; // let the combo expire now and then
  nextKill -= dt;
  if (nextKill <= 0 && !lull) {
    nextKill = 0.16 + Math.random() * 0.32;
    w.kills += 1;
    w.combo.count += 1;
    w.combo.timer = 2;
    if (w.combo.count > w.combo.best) w.combo.best = w.combo.count;
    w.xp += 1 + Math.random() * 2.5;
    if (Math.random() < 0.18) w.credits += 1 + ((Math.random() * 3) | 0);
    if (w.xp >= w.xpToNext) {
      w.xp -= w.xpToNext;
      w.level += 1;
      w.xpToNext = Math.round(w.xpToNext * 1.12);
    }
  }
  if (w.combo.timer > 0) {
    w.combo.timer -= dt;
    if (w.combo.timer <= 0) {
      w.combo.timer = 0;
      w.combo.count = 0;
    }
  }
  const p = w.player;
  nextHit -= dt;
  if (nextHit <= 0) {
    nextHit = 2.2 + Math.random() * 2.5;
    p.hp = Math.max(low ? 8 : 30, p.hp - (6 + Math.random() * 12));
  }
  p.hp = Math.min(low ? 26 : p.maxHp, p.hp + dt * 1.5);

  // stage 2: portal life / next portal, boss damage in bursts, phases at 66 % / 33 %
  if (w.portal) {
    w.portal.life -= dt;
    if (w.portal.life <= 0) {
      w.portal = null;
      w.nextPortalAt = w.time + 40;
    }
  } else if (w.time >= w.nextPortalAt) {
    w.portal = { x: 0, y: -120, r: 30, life: 20, maxLife: 20, final: false, charge: 0, index: 3, id: 3 };
  }
  const b = w.bossBar;
  if (b) {
    if (!lull && Math.random() < 0.5) b.hp -= 30 + Math.random() * 140;
    if (b.hp <= 0) b.hp = b.maxHp; // endless preview
    const f = b.hp / b.maxHp;
    b.phase = f > 0.66 ? 0 : f > 0.33 ? 1 : 2;
  }
}

let last = performance.now();
function frame(t) {
  const dt = Math.min(0.05, (t - last) / 1000);
  last = t;
  if (worldLive && !ui.isBlocking()) simStep(world, dt);
  ui.hud.update(world);
  requestAnimationFrame(frame);
}

// --- overflow / clipping report (browser-check --eval) -----------------------------------------

const DECO = '.vr-rays, .vr-evo-frame, .vr-sheen, .vr-hud-shade, .vr-backdrop, .vr-combo:not(.is-on), .vr-heat:not(.is-on), .vr-bossban-stripe, .vr-lg-burst, .vr-mine-fly';

function describe(el) {
  const cls = typeof el.className === 'string' ? el.className : el.getAttribute('class') || '';
  return `${el.tagName.toLowerCase()}${cls ? '.' + cls.trim().split(/\s+/).join('.') : ''}`;
}

function check() {
  const rootRect = uiRoot.getBoundingClientRect();
  const issues = [];
  for (const el of uiRoot.querySelectorAll('*')) {
    if (el.closest('[hidden]') || el.closest(DECO) || el.closest('.vr-menu.is-covered')) continue;
    if (el.closest('svg') && el.tagName.toLowerCase() !== 'svg') continue;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden') continue;
    const r = el.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) continue;
    if (r.left < rootRect.left - 1 || r.right > rootRect.right + 1) {
      issues.push({ type: 'x-overflow', el: describe(el), left: Math.round(r.left), right: Math.round(r.right) });
    }
    if (r.top < rootRect.top - 1 || r.bottom > rootRect.bottom + 1) {
      const scroller = el.closest('.vr-scroll, .vr-res-body, .vr-shop-list, .vr-sheet-body, .vr-cb-list, .vr-ps-track');
      if (!scroller) issues.push({ type: 'y-overflow', el: describe(el), top: Math.round(r.top), bottom: Math.round(r.bottom) });
    }
    // Text boxes only (ellipsis or leaf elements); containers may clip decorations on purpose.
    const textBox = cs.textOverflow === 'ellipsis' || (cs.overflowX === 'hidden' && el.children.length === 0);
    if (textBox && el.scrollWidth > el.clientWidth + 1 && el.textContent.trim()) {
      issues.push({ type: 'text-clipped', el: describe(el), text: el.textContent.trim().slice(0, 48), scroll: el.scrollWidth, client: el.clientWidth });
    }
    if (el.classList.contains('vr-card-desc') && el.scrollHeight > el.clientHeight + 2) {
      issues.push({ type: 'desc-clamped', el: describe(el), text: el.textContent.slice(0, 48) });
    }
  }
  for (const sc of uiRoot.querySelectorAll('.vr-scroll, .vr-res-body, .vr-menu-scroll')) {
    if (sc.closest('.vr-menu.is-covered')) continue;
    if (sc.closest('[hidden]')) continue;
    if (sc.scrollHeight > sc.clientHeight + 1) {
      issues.push({ type: 'needs-scroll', el: describe(sc), scroll: sc.scrollHeight, client: sc.clientHeight });
    }
  }
  const btns = [];
  for (const b of uiRoot.querySelectorAll('button')) {
    if (b.closest('[hidden]')) continue;
    const r = b.getBoundingClientRect();
    if (r.width && (r.height < 47.5 || r.width < 47.5)) btns.push({ el: describe(b), w: Math.round(r.width), h: Math.round(r.height) });
  }
  if (btns.length) issues.push({ type: 'small-tap-targets', items: btns });
  return { screen, viewport: `${innerWidth}x${innerHeight}`, blocking: ui.isBlocking(), issues };
}

// --- behaviour self-test (?screen=selftest, then eval window.__uiPreview.selfTest()) -----------

async function selfTest() {
  const log = [];
  const ok = (name, cond, extra) => log.push(extra === undefined ? { name, pass: !!cond } : { name, pass: !!cond, extra });
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const center = (el) => {
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  };
  const ptr = (type, el, id = 7, at = center(el)) =>
    el.dispatchEvent(
      new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: id, pointerType: 'touch', isPrimary: true, button: 0, clientX: at.x, clientY: at.y }),
    );
  const tap = (el) => {
    ptr('pointerdown', el);
    ptr('pointerup', el);
  };
  const key = (k, code) => window.dispatchEvent(new KeyboardEvent('keydown', { key: k, code: code || '', bubbles: true, cancelable: true }));
  const cards = () => Array.from(document.querySelectorAll('.vr-levelup .vr-card'));

  ui.hud.show();
  ui.hud.update(world);

  // Level-up: arming, same-card rule, confirm delay
  const picks = [];
  let rerolled = 0;
  const onPick = (i) => picks.push(i);
  ui.showLevelUp(DECKS.levelup, {
    onPick,
    rerolls: 1,
    onReroll() {
      rerolled++;
      ui.showLevelUp(DECKS.levelupAlt, { onPick, rerolls: 0, onReroll() {} });
    },
  });
  ok('levelup: blocking', ui.isBlocking());
  ok('levelup: 3 cards', cards().length === 3);
  ok('levelup: Stufe shown', document.querySelector('.vr-lu-sub').textContent.includes('Stufe 7'));
  tap(cards()[0]);
  await sleep(220);
  ok('levelup: tap inside 450 ms ignored', picks.length === 0);
  await sleep(300);
  ptr('pointerdown', cards()[0]);
  ptr('pointerup', cards()[0], 7, center(cards()[1]));
  await sleep(220);
  ok('levelup: down on card 1, up on card 2 ignored', picks.length === 0);
  tap(cards()[1]);
  await sleep(60);
  ok('levelup: confirm animation before onPick', picks.length === 0 && cards()[1].classList.contains('is-picked'));
  ui.showLevelUp(DECKS.levelup, { onPick }); // main.js re-sending every frame must not cancel the pick
  await sleep(160);
  ok('levelup: onPick(1) after ~150 ms', picks.length === 1 && picks[0] === 1, picks.slice());
  ok('levelup: closed after pick', !ui.isBlocking());

  // keyboard 1/2/3
  ui.showLevelUp(DECKS.levelup, { onPick });
  key('2', 'Digit2');
  await sleep(100);
  ok('levelup: key inside 220 ms ignored', picks.length === 1);
  await sleep(200);
  key('&', 'Digit3'); // AZERTY top row still maps by code
  await sleep(220);
  ok('levelup: key 3 picks index 2', picks.length === 2 && picks[1] === 2, picks.slice());

  // reroll
  ui.showLevelUp(DECKS.levelup, {
    onPick,
    rerolls: 1,
    onReroll() {
      rerolled++;
      ui.showLevelUp(DECKS.levelupAlt, { onPick, rerolls: 0, onReroll() {} });
    },
  });
  await sleep(500);
  const rb = document.querySelector('.vr-levelup [data-act="reroll"]');
  ok('reroll: button "NEU MISCHEN (1)"', !!rb && rb.textContent.includes('NEU MISCHEN (1)'));
  if (rb) tap(rb);
  await sleep(30);
  ok('reroll: onReroll called once', rerolled === 1);
  ok('reroll: new cards dealt', cards().length === 3 && cards()[0].textContent.includes('Schockwelle'));
  ok('reroll: button gone at 0', !document.querySelector('.vr-levelup [data-act="reroll"]'));
  ui.hideLevelUp();
  ok('levelup: hideLevelUp unblocks', !ui.isBlocking());

  // evolution card
  ui.showLevelUp(DECKS.evolution, { onPick });
  ok('evolution: golden card', !!document.querySelector('.vr-card.is-evo .vr-evo-frame'));
  ok('evolution: base + passive line', document.querySelector('.vr-card.is-evo .vr-card-lvl').textContent.includes('Übertakter'));
  ui.hideLevelUp();
  await sleep(260);

  // evolution recipes: 4 of 5 passive slots used, neither Übertakter nor Zielsensor owned
  const evoText = (i) => {
    const el = cards()[i] && cards()[i].querySelector('.vr-card-evo');
    return el ? (el.classList.contains('is-warn') ? 'warn:' : el.classList.contains('is-dim') ? 'dim:' : 'gold:') + el.textContent : '';
  };
  const recipeWorld = {
    ...world,
    weapons: [
      { id: 'plasma', level: 2, evolved: false },
      { id: 'chain', level: 2, evolved: false },
    ],
    passives: { servo: 1, lens: 1, cell: 1, nanobots: 1 },
  };
  ui.showLevelUp([CARDS.plasmaUp, CARDS.magnetNew, CARDS.overclockNew], { onPick, world: recipeWorld });
  ok('recipe: upgrade card names the missing partner', evoText(0) === 'dim:Evo braucht: Übertakter', evoText(0));
  ok('recipe: new passive taking the last slot warns', evoText(1) === 'warn:Letzter Slot – Übertakter fehlt', evoText(1));
  ok('recipe: partner passive stays gold', evoText(2) === 'gold:Evo-Partner: Plasma-Bolzen', evoText(2));
  ok('recipe: hint is part of the card label', (cards()[0].getAttribute('aria-label') || '').endsWith('Evo braucht: Übertakter.'));
  ui.showLevelUp([CARDS.chainNew, CARDS.waveNew], { onPick, world: { ...recipeWorld, passives: { ...recipeWorld.passives, magnet: 1 } } });
  ok('recipe: full slots without partner warn', evoText(0) === 'warn:Keine Evo – Passiv-Slots voll', evoText(0));
  ui.hideLevelUp();
  await sleep(260);

  // toasts wait while a screen blocks (hidden layer, held timer) and show afterwards
  const toastAlive = (text) =>
    Array.from(document.querySelectorAll('.vr-toast:not(.is-out)')).some((el) => el.textContent === text);
  ui.showLevelUp(DECKS.levelup, { onPick });
  ui.toast('Gehalten', 'info', { duration: 200 });
  await sleep(450);
  ok('toast: held while a screen blocks', toastAlive('Gehalten'));
  ok('toast: layer hidden while a screen blocks', getComputedStyle(document.querySelector('.vr-layer-toasts')).opacity === '0');
  ui.hideLevelUp();
  await sleep(700);
  ok('toast: shown after the screen closed', toastAlive('Gehalten'));
  await sleep(900);
  ok('toast: expires afterwards', !toastAlive('Gehalten'));
  ok('font warm-up node invisible', (() => {
    const el = document.querySelector('.vr-font-warm');
    const r = el ? el.getBoundingClientRect() : null;
    return !!el && getComputedStyle(el).visibility === 'hidden' && r.width === 0 && r.height === 0;
  })());

  // results
  let restarted = 0;
  let menued = 0;
  ui.toast('Aus dem Run', 'info');
  ui.showResults(SUMMARY_DEAD, { onRestart: () => restarted++, onMenu: () => menued++ });
  ok('results: drops the run’s toasts', !toastAlive('Aus dem Run'));
  ok('results: dead title', document.querySelector('.vr-res-title').textContent === 'SIGNAL VERLOREN');
  ok('results: MENÜ button with umlaut', (document.querySelector('.vr-results [data-act="menu"]') || {}).textContent === 'MENÜ');
  key('Enter', 'Enter');
  await sleep(50);
  ok('results: Enter before arming ignored', restarted === 0 && ui.isBlocking());
  await sleep(1750);
  ok('results: credits counted up', document.querySelector('.vr-cr-a').textContent === '486' && document.querySelector('.vr-cr-b').textContent === '145');
  key(' ', 'Space');
  await sleep(30);
  ok('results: Space restarts once', restarted === 1 && menued === 0 && !ui.isBlocking());
  ui.showResults(SUMMARY_EXTRACTED, { onRestart: () => restarted++ });
  ok('results: extracted title', document.querySelector('.vr-results:not([hidden]) .vr-res-title').textContent === 'EXTRAKTION ERFOLGREICH');
  ok('results: no MENÜ without onMenu', !document.querySelector('.vr-results [data-act="menu"]'));
  await sleep(600);
  document.querySelector('.vr-results [data-act="restart"]').click();
  ok('results: NOCHMAL tap restarts', restarted === 2);
  await sleep(260);

  // pause
  const changes = [];
  let resumed = 0;
  let restartedP = 0;
  const handlers = { onResume: () => resumed++, onRestart: () => restartedP++, onSetting: (k, v) => changes.push(k + '=' + v) };
  ui.showPause({ music: true, sfx: false, vibration: true, control: 'float', showFps: true }, handlers);
  const row = (k) => document.querySelector(`.vr-pause .vr-row[data-key="${k}"]`);
  ok('pause: reflects sfx off', row('sfx').getAttribute('aria-checked') === 'false');
  ok('pause: reflects control float', document.querySelector('.vr-pause [data-value="float"]').getAttribute('aria-checked') === 'true');
  await sleep(250);
  row('music').click();
  document.querySelector('.vr-pause [data-value="trail"]').click();
  row('showFps').click();
  ok('pause: onSetting calls', changes.join(',') === 'music=false,control=trail,showFps=false', changes.slice());
  ok('pause: control note follows the choice', document.querySelector('.vr-pause .vr-seg-note').textContent === 'Joystick wandert mit dem Daumen mit');
  ok('pause: toggle reflects new value', row('music').getAttribute('aria-checked') === 'false');
  const goBtn = document.querySelector('.vr-pause .vr-pause-go [data-act="resume"]');
  ok(
    'pause: WEITER in the thumb zone below the settings, NEUSTART above them',
    !!goBtn &&
      goBtn.getBoundingClientRect().top >= row('showFps').getBoundingClientRect().bottom &&
      document.querySelector('.vr-pause [data-act="restart"]').getBoundingClientRect().bottom <= row('music').getBoundingClientRect().top,
  );
  const rs = document.querySelector('.vr-pause [data-act="restart"]');
  rs.click();
  ok('pause: Neustart asks first', restartedP === 0 && rs.textContent.includes('WIRKLICH'));
  ui.toast('Vor dem Neustart', 'epic');
  rs.click();
  ok('pause: a double-tap does not restart', restartedP === 0 && ui.isOpen('pause') && rs.textContent.includes('WIRKLICH'));
  await sleep(CONFIRM_MIN_MS + 50);
  rs.click();
  ok('pause: second tap restarts', restartedP === 1 && !ui.isBlocking());
  ok('pause: Neustart drops held toasts at once', !Array.from(document.querySelectorAll('.vr-toast')).some((el) => el.textContent === 'Vor dem Neustart'));
  await sleep(220);
  // back from the background (main.js auto-pauses on visibilitychange): the panel re-arms
  ui.showPause({}, handlers);
  await sleep(250);
  const n0 = changes.length;
  document.dispatchEvent(new Event('visibilitychange'));
  row('music').click();
  ok('pause: taps ignored right after returning to the app', changes.length === n0);
  await sleep(650);
  row('music').click();
  ok('pause: re-armed after returning', changes.length === n0 + 1);
  const rs2 = document.querySelector('.vr-pause [data-act="restart"]');
  rs2.click();
  document.dispatchEvent(new Event('visibilitychange'));
  ok('pause: returning drops a pending restart confirmation', !rs2.classList.contains('is-confirm') && !rs2.textContent.includes('WIRKLICH'));
  ui.hidePause();
  await sleep(220);
  ui.showPause({}, handlers);
  await sleep(10);
  key('Escape', 'Escape');
  ok('pause: Escape resumes', resumed === 1 && !ui.isBlocking());
  await sleep(220);

  // hints + toasts
  ui.showHint('move', 'Finger ziehen', { kind: 'drag' });
  ui.showHint('move', 'Ziehen!', { kind: 'drag' });
  ok('hint: drag hint, same id updates text', document.querySelectorAll('.vr-hint.k-drag').length === 1 && document.querySelector('.vr-hint.k-drag .vr-hint-text').textContent === 'Ziehen!');
  ui.showHint('portal', 'Portal', { kind: 'arrow', dir: 'up' });
  ok('hint: arrow hint', !!document.querySelector('.vr-hint.k-arrow.dir-up'));
  ui.hideHint('move');
  ui.hideHint('portal');
  await sleep(320);
  ok('hint: removed after hideHint', !document.querySelector('.vr-hint'));
  for (let i = 0; i < 6; i++) ui.toast('Toast ' + i, ['info', 'good', 'warn', 'epic'][i % 4]);
  await sleep(250);
  ok('toast: at most 4 visible', document.querySelectorAll('.vr-toast:not(.is-out)').length === 4);

  // HUD: unchanged world → zero DOM writes; changed value → only that node
  const hudEl = document.querySelector('.vr-hud');
  const mo = new MutationObserver(() => {});
  mo.observe(hudEl, { subtree: true, attributes: true, characterData: true, childList: true });
  ui.hud.update(world);
  mo.takeRecords();
  for (let i = 0; i < 2000; i++) ui.hud.update(world);
  ok('hud: 2000 unchanged updates → 0 DOM mutations', mo.takeRecords().length === 0);
  world.kills += 1;
  ui.hud.update(world);
  const recs = mo.takeRecords();
  ok('hud: one kill → 1 text mutation', recs.length === 1 && recs[0].type === 'characterData', recs.length);
  mo.disconnect();
  const w2 = { ...world, combo: { ...world.combo }, player: { ...world.player } };
  const t0 = performance.now();
  for (let i = 0; i < 20000; i++) {
    w2.time += 1 / 60;
    w2.xp = (w2.xp + 0.01) % w2.xpToNext;
    ui.hud.update(w2);
  }
  const usPerUpdate = ((performance.now() - t0) * 1000) / 20000;
  ok('hud: update cost < 20 µs', usPerUpdate < 20, Math.round(usPerUpdate * 100) / 100 + ' µs');

  // ---- Stage 2 ---------------------------------------------------------------------------------
  const $q = (sel) => document.querySelector(sel);
  const txt = (sel) => ($q(sel) || {}).textContent || '';
  const watch = (el) => {
    const m = new MutationObserver(() => {});
    m.observe(el, { subtree: true, attributes: true, characterData: true, childList: true });
    return m;
  };

  // Boss banner (non-blocking, replaced by a newer one, gone after ~2.2 s)
  ui.showBossBanner('OVERSEER', 2, 'Zonen-Boss · Neon-Distrikt');
  const ban = $q('.vr-bossban');
  ok(
    'banner: zone boss kicker, name, zone',
    !!ban && ban.textContent.includes('ACHTUNG – ZONEN-BOSS') && ban.textContent.includes('OVERSEER') && ban.textContent.includes('Neon-Distrikt'),
  );
  ok('banner: non-blocking, no pointer events', !ui.isBlocking() && getComputedStyle(ban).pointerEvents === 'none');
  ui.showBossBanner('JÄGER', 1, 'Mini-Boss');
  ok(
    'banner: a new banner replaces the old one',
    document.querySelectorAll('.vr-bossban').length === 1 && txt('.vr-bossban').includes('ACHTUNG – MINI-BOSS') && !$q('.vr-bossban-sub'),
  );
  // portal hint + JÄGER at 2:00: the top hint stack steps back and its timer starts after the banner
  ui.showHint('st-ban', 'Portal-Hinweis', { kind: 'arrow', dir: 'down', icon: 'portal', pos: 'top', duration: 150 });
  await sleep(300);
  ok(
    'banner: top hints step back meanwhile, their time starts after it',
    uiRoot.classList.contains('vr-banner-on') && !!$q('.vr-hints.is-top .vr-hint:not(.is-out)') && getComputedStyle($q('.vr-hints.is-top')).opacity !== '1',
  );
  ui.hideHint('st-ban');
  const NB = String.fromCharCode(160);
  ok(
    'nbsp: numbers stay with their unit',
    nbsp('-10 % Tempo') === '-10' + NB + '% Tempo' && nbsp('× 2') === '×' + NB + '2' && nbsp('+25 HP, 120 Credits, 5 s') === '+25' + NB + 'HP, 120' + NB + 'Credits, 5' + NB + 's',
  );

  // Results with RunReward (death: heat down, explanation, record ribbon, balance count-up)
  let resMenu = 0;
  ui.showResults(SUMMARY_DEAD, { onRestart() {}, onMenu: () => resMenu++, reward: REWARD_DEAD, explainDeath: true });
  ok('results+: heat 2 → 1 shown as down', !!$q('.vr-rw-heat.is-down') && txt('.vr-rw-heat').includes('Heat 2 → 1'));
  ok('results+: first-death explanation', txt('.vr-explain').includes('nur 30') && txt('.vr-explain').includes('100'));
  ok('results+: REKORD ribbon on the kills tile', document.querySelectorAll('.vr-stat.is-record').length === 1 && $q('.vr-stat.is-record').textContent.includes('Kills'));
  ok('results+: credited amount next to the balance', txt('.vr-rw-plus') === '+145');

  // HUD: boss bar + portal indicator
  const w3 = {
    ...world,
    combo: { count: 0, timer: 0, best: 0 },
    player: { ...world.player },
    portal: { x: 0, y: 0, r: 30, life: 14.2, maxLife: 20, final: false, charge: 0, index: 2, id: 2 },
    bossBar: { name: 'OVERSEER', title: 'Zonen-Boss · Neon-Distrikt', kind: 2, hp: 13000, maxHp: 26000, phase: 1, color: '#ff3df2', accent: '#3ef6ff' },
  };
  ui.hud.show();
  ui.hud.update(w3);
  const hud2 = $q('.vr-hud');
  ok(
    'hud+: boss bar with name and 3 phase pips (2 lit)',
    hud2.classList.contains('has-boss') && txt('.vr-bb-name') === 'OVERSEER' && document.querySelectorAll('.vr-bb-pips i').length === 3 && document.querySelectorAll('.vr-bb-pips i.on').length === 2,
  );
  ok('hud+: open portal "PORTAL 0:15"', $q('.vr-pchip').classList.contains('is-open') && txt('.vr-pchip').replace(/\s/g, '') === 'PORTAL0:15');
  const mo4 = watch(hud2);
  for (let i = 0; i < 2000; i++) ui.hud.update(w3);
  ok('hud+: 2000 unchanged updates with boss + portal → 0 DOM mutations', mo4.takeRecords().length === 0);
  mo4.disconnect();
  w3.portal.life = 4.4;
  ui.hud.update(w3);
  ok('hud+: last seconds → red pulse', $q('.vr-pchip').classList.contains('is-warn') && txt('.vr-pchip b') === '0:05');
  w3.portal.life = 12;
  w3.portal.final = true;
  ui.hud.update(w3);
  ok('hud+: final portal → gold', $q('.vr-pchip').classList.contains('is-final') && !$q('.vr-pchip').classList.contains('is-warn'));
  w3.portal = null;
  w3.time = 154.2;
  w3.nextPortalAt = 180;
  ui.hud.update(w3);
  ok('hud+: closed → subtle "Portal 0:26"', $q('.vr-pchip').classList.contains('is-next') && txt('.vr-pchip').replace(/\s/g, '') === 'Portal0:26');
  w3.bossBar.hp = 6000;
  ui.hud.update(w3);
  const fillT = $q('.vr-bb-bar .vr-bar-fill').style.transform;
  ok('hud+: boss damage → fill drops, damage chunk lags', fillT === 'scaleX(0.23)' && $q('.vr-bb-bar .vr-bar-trail').style.transform === 'scaleX(0.5)', fillT);
  await sleep(360);
  ui.hud.update(w3);
  ui.hud.update(w3);
  ok('hud+: damage chunk catches up', $q('.vr-bb-bar .vr-bar-trail').style.transform === 'scaleX(0.23)');
  w3.bossBar = null;
  w3.nextPortalAt = 0;
  ui.hud.update(w3);
  ok('hud+: boss bar and portal chip hidden when not applicable', !hud2.classList.contains('has-boss') && $q('.vr-pchip').className === 'vr-pchip');

  await sleep(1700); // banner lifetime + results count-up
  ok('banner: removed after ~2.2 s', !$q('.vr-bossban'));
  ok('banner: gone → the top hint stack is back', !uiRoot.classList.contains('vr-banner-on'));
  ok('results+: balance counted up to 1.385', txt('.vr-rw-b') === '1.385', txt('.vr-rw-b'));
  key('Enter', 'Enter');
  await sleep(240);

  ui.showResults({ ...SUMMARY_EXTRACTED, daily: false, zoneCleared: true, bossKilled: true }, { onRestart() {}, onMenu: () => resMenu++, reward: REWARD_EXTRACTED });
  ok('results+: zone unlocked banner', txt('.vr-unlock').includes('Neue Zone frei') && txt('.vr-unlock').includes('SYNTH-WÜSTE'));
  ok('results+: heat 2 → 3 shown as up, ZONE GESCHAFFT', !!$q('.vr-rw-heat.is-up') && txt('.vr-res-kicker') === 'ZONE GESCHAFFT');
  ok('results+: first boss kill note + credits record', txt('.vr-notes').includes('Zonen-Boss besiegt!') && !!$q('.vr-credits.is-record'));
  ok('results+: no explanation after an extraction', !$q('.vr-explain'));
  await sleep(560);
  $q('.vr-results [data-act="menu"]').click();
  ok('results+: MENÜ calls onMenu', resMenu === 1 && !ui.isBlocking());

  // Level-up "TRUHE"
  ui.showLevelUp(CHEST_CARDS(), { title: 'TRUHE', world, onPick() {} });
  ok(
    'chest: gold loot theme titled TRUHE',
    $q('.vr-levelup').classList.contains('is-loot') && txt('.vr-lu-title') === 'TRUHE' && txt('.vr-lu-sub') === 'Wähle deine Beute' && !!$q('.vr-loot-ico'),
  );
  ui.hideLevelUp();

  // Portal decision
  const pc = [];
  ui.showPortal(PORTAL_MODEL, { onExtract: () => pc.push('x'), onContinue: () => pc.push('c') });
  const pick = (w) => $q(`.vr-portal [data-pick="${w}"]`);
  ok(
    'portal: title, stakes and heat preview',
    txt('.vr-portal-title') === 'NOCH EINE MINUTE?' &&
      txt('.vr-stake.is-safe').includes('Sichern') &&
      txt('.vr-stake.is-risk').includes('Bei Tod') &&
      txt('.vr-stake.is-risk').includes('(30' + NB + '%)') &&
      !!$q('.vr-stake.is-safe .vr-stake-heat.is-up') &&
      txt('.vr-stake.is-safe .vr-stake-heat').includes('Heat 2 → 3') &&
      txt('.vr-stake.is-risk .vr-stake-heat').includes('Heat 2 → 1'),
  );
  ok('portal: next threat line', txt('.vr-threat') === 'Mini-Boss JÄGER in 0:20', txt('.vr-threat'));
  ok('portal: EXTRAHIEREN + WEITERKÄMPFEN', pick('extract').textContent.includes('EXTRAHIEREN') && pick('continue').textContent.includes('WEITERKÄMPFEN'));
  const pTitle = $q('.vr-portal-title');
  ui.showPortal({ ...PORTAL_MODEL }, { onExtract: () => pc.push('x'), onContinue: () => pc.push('c') });
  ok('portal: identical re-send (every frame) keeps the open screen', $q('.vr-portal-title') === pTitle);
  tap(pick('extract'));
  key('1', 'Digit1');
  await sleep(40);
  ok('portal: taps and keys right after opening ignored', pc.length === 0 && ui.isOpen('portal'));
  await sleep(450);
  ptr('pointerdown', pick('extract'));
  ptr('pointerup', pick('extract'), 7, center(pick('continue')));
  ok('portal: down on one button, up on the other → nothing', pc.length === 0);
  await sleep(300);
  ok('portal: stakes counted up', txt('.vr-stake-a') === '340' && txt('.vr-stake-b') === '102', txt('.vr-stake-a') + '/' + txt('.vr-stake-b'));
  tap(pick('continue'));
  ok('portal: tap WEITERKÄMPFEN → onContinue once, closed', pc.join() === 'c' && !ui.isOpen('portal'));
  ui.showPortal(PORTAL_FINAL, { onExtract: () => pc.push('x'), onContinue: () => pc.push('c') });
  ok('portal: final variant (gold, ZONE GESCHAFFT)', $q('.vr-portal').classList.contains('is-final') && txt('.vr-portal-kicker').includes('ZONE GESCHAFFT'));
  await sleep(240);
  key('Enter', 'Enter');
  ok('portal: Enter extracts', pc.join() === 'c,x' && !ui.isOpen('portal'));
  ui.showPortal(PORTAL_MODEL, { onExtract: () => pc.push('x'), onContinue: () => pc.push('c') });
  await sleep(240);
  key('2', 'Digit2');
  ok('portal: key 2 continues', pc.join() === 'c,x,c');

  // Pause: RUN AUFGEBEN (second tap within 3 s), kept share
  let quits = 0;
  ui.showPause(SETTINGS, { onResume() {}, onRestart() {}, onQuit: () => quits++, onSetting() {}, retention: 0.45 });
  await sleep(230);
  const quitBtn = () => $q('.vr-pause [data-act="quit"]');
  ok('pause+: RUN AUFGEBEN names the kept share', quitBtn().textContent.includes('RUN AUFGEBEN') && quitBtn().textContent.includes('Du behältst nur 45' + NB + '%'));
  quitBtn().click();
  ok('pause+: first tap asks', quits === 0 && quitBtn().textContent.includes('WIRKLICH AUFGEBEN?'));
  quitBtn().click();
  ok('pause+: a double-tap does not give up (only nudges)', quits === 0 && ui.isOpen('pause') && quitBtn().classList.contains('nudge-a'));
  await sleep(CONFIRM_MIN_MS + 50);
  quitBtn().click();
  ok('pause+: second tap gives up', quits === 1 && !ui.isOpen('pause'));
  await sleep(240);

  // Menu
  profile = freshProfile();
  profile.credits = 2000;
  const calls = [];
  const mh = {
    onStart: (info) => calls.push(`start:${info.characterId}:${info.zoneIndex}`),
    onShop: () => calls.push('shop'),
    onSettings: () => calls.push('settings'),
    onCharacter(id) {
      calls.push('char:' + id);
      if (profile.characters.includes(id)) profile.selected.character = id;
      ui.updateMenu(menuModel());
    },
    onZone(i) {
      calls.push('zone:' + i);
      profile.selected.zone = i;
      ui.updateMenu(menuModel());
    },
    onBuyCharacter(id) {
      calls.push('buy:' + id);
      const r = mockBuy('character', id);
      ui.updateMenu(menuModel());
      return r;
    },
  };
  ui.showMenu(menuModel(), mh);
  const menuEl = $q('.vr-menu');
  const startBtn = () => $q('.vr-menu [data-act="start"]');
  const mPrice = () => $q('.vr-menu .vr-char .vr-price');
  ok('menu: open, blocking, toasts not held', ui.isOpen('menu') && ui.isBlocking() && !uiRoot.classList.contains('vr-toasts-held'));
  startBtn().click();
  ok('menu: START right after opening ignored', calls.length === 0 && ui.isOpen('menu'));
  await sleep(280);
  const mo5 = watch(menuEl);
  ui.updateMenu(menuModel());
  ok('menu: unchanged updateMenu → 0 DOM mutations', mo5.takeRecords().length === 0);
  mo5.disconnect();
  const card0 = $q('.vr-menu .vr-char');
  profile.credits = 2050;
  ui.updateMenu(menuModel());
  ok('menu: credits update keeps the runner card (no re-render)', $q('.vr-menu .vr-char') === card0);
  ui.showMenu(menuModel(), mh);
  ok('menu: showMenu while open acts as an update', $q('.vr-menu .vr-char') === card0 && $q('.vr-menu') === menuEl);
  key('ArrowRight', 'ArrowRight');
  ok('menu: → shows NOVA, locked', txt('.vr-menu .vr-char-name b') === 'NOVA' && $q('.vr-menu .vr-char').classList.contains('is-locked'));
  ok('menu: START disabled with the reason', startBtn().classList.contains('is-disabled') && startBtn().textContent.includes('NOVA gesperrt'));
  startBtn().click();
  ok('menu: disabled START and locked runner call nothing', calls.length === 0);
  mPrice().click();
  ok('menu: first tap on KAUFEN arms it', mPrice().classList.contains('is-armed') && !calls.includes('buy:nova'));
  mPrice().click();
  ok('menu: a double-tap on KAUFEN does not buy', mPrice().classList.contains('is-armed') && !calls.includes('buy:nova'));
  await sleep(CONFIRM_MIN_MS + 50);
  mPrice().click();
  ok('menu: second tap → onBuyCharacter(nova)', calls.includes('buy:nova'));
  ok(
    'menu: bought runner unlocked, selected via onCharacter, START enabled',
    !$q('.vr-menu .vr-char').classList.contains('is-locked') && calls.includes('char:nova') && !startBtn().classList.contains('is-disabled'),
    calls.slice(),
  );
  key('ArrowRight', 'ArrowRight');
  mPrice().click();
  ok('menu: unaffordable KAUFEN shows "Fehlen 3.450", never buys', mPrice().classList.contains('is-miss') && txt('.vr-menu .vr-price-miss') === 'Fehlen 3.450' && !calls.includes('buy:krait'));
  $q('.vr-menu [data-zone="2"]').click();
  ok('menu: locked zone → no onZone', !calls.includes('zone:2'));
  $q('.vr-menu [data-zone="1"]').click();
  ok('menu: zone tap → onZone(1), shown as selected', calls.includes('zone:1') && $q('.vr-menu [data-zone="1"]').classList.contains('is-selected'));
  ok('menu: shop badge shows affordable purchases', !$q('.vr-menu .vr-badge').hidden);

  // Battery idle (§15.6): main.js sets #app.vr-idle – every endless loop rests (else the compositor
  // keeps drawing at the display rate), entrances and toasts still play, waking resumes the loops.
  const loopsRunning = () =>
    document.getAnimations().filter((a) => a.playState === 'running' && a.effect && app.contains(a.effect.target) && a.effect.getComputedTiming().iterations === Infinity).length;
  const loops0 = loopsRunning();
  app.classList.add('vr-idle');
  const dropIdleToast = ui.toast('Leerlauf-Test', 'info', { duration: 900 });
  await sleep(450);
  const idleLoops = loopsRunning();
  const idleToast = Array.from(document.querySelectorAll('.vr-toast')).find((t) => t.textContent.includes('Leerlauf-Test'));
  const idleToastOp = idleToast ? getComputedStyle(idleToast.querySelector('.vr-toast-in') || idleToast).opacity : '';
  app.classList.remove('vr-idle');
  ok(
    'menu: idle (#app.vr-idle) → endless loops rest, a toast still enters, waking resumes them',
    (loops0 >= 5 || matchMedia('(prefers-reduced-motion: reduce)').matches) && idleLoops === 0 && idleToastOp === '1' && loopsRunning() >= loops0,
    { loops0, idleLoops, idleToastOp, awake: loopsRunning() },
  );
  if (typeof dropIdleToast === 'function') dropIdleToast();

  // Settings over the menu: keys go to the topmost screen
  const st = [];
  $q('.vr-menu [data-act="settings"]').click();
  ok('menu: gear → onSettings', calls.includes('settings'));
  ui.showSettings({ music: true, sfx: false, vibration: true, control: 'float', showFps: false }, { onSetting: (k, v) => st.push(k + '=' + v), onClose: () => st.push('close') });
  ok('settings: over the menu, toasts held, menu loops paused', ui.isOpen('settings') && ui.isOpen('menu') && uiRoot.classList.contains('vr-toasts-held') && menuEl.classList.contains('is-covered'));
  await sleep(230);
  const sRow = (k) => $q(`.vr-settings .vr-row[data-key="${k}"]`);
  ok('settings: reflects values', sRow('sfx').getAttribute('aria-checked') === 'false' && $q('.vr-settings [data-value="float"]').getAttribute('aria-checked') === 'true');
  sRow('music').click();
  $q('.vr-settings [data-value="fixed"]').click();
  ok('settings: onSetting calls', st.join() === 'music=false,control=fixed', st.slice());
  ok('settings: three control kinds', document.querySelectorAll('.vr-settings [data-key="control"]').length === 3);
  key('ArrowLeft', 'ArrowLeft');
  ok('keys: ← with settings on top does not move the carousel', txt('.vr-menu .vr-char-name b') === 'KRAIT');
  key('Escape', 'Escape');
  ok('settings: Escape closes → onClose, menu stays', st.includes('close') && !ui.isOpen('settings') && ui.isOpen('menu') && !menuEl.classList.contains('is-covered'));
  ui.showSettings(SETTINGS, { onSetting() {}, onClose: () => st.push('close2') });
  await sleep(230);
  $q('.vr-settings [data-act="close"]').click();
  ok('settings: ZURÜCK closes', st.includes('close2') && !ui.isOpen('settings'));

  // Shop over the menu
  profile = freshProfile();
  profile.credits = 500;
  const sc = [];
  const sh = {
    onBuy(k, id) {
      sc.push(k + ':' + id);
      const r = mockBuy(k, id);
      ui.updateShop(shopModel());
      return r;
    },
    onSelectCharacter(id) {
      sc.push('sel:' + id);
      profile.selected.character = id;
      ui.updateShop(shopModel());
    },
    onClose: () => sc.push('close'),
  };
  ui.showShop(shopModel(), { ...sh, tab: 'upgrades' });
  ok('shop: open over the menu, toasts held, menu not painted', ui.isOpen('shop') && uiRoot.classList.contains('vr-toasts-held') && menuEl.classList.contains('is-under'));
  await sleep(230);
  const srow = (k) => $q(`.vr-shop .vr-srow[data-key="${k}"]`);
  const sPrice = (k) => srow(k).querySelector('.vr-price');
  // prices follow CONFIG.shop (balance may change): arm the first affordable upgrade of these
  const armKey =
    ['upgrade:hp', 'upgrade:damage', 'upgrade:xp', 'upgrade:luck'].find((k) => srow(k) && !!srow(k).querySelector('button.vr-price:not(.is-poor)')) ||
    'upgrade:hp';
  sPrice(armKey).click();
  ok('shop: first tap arms (KAUFEN?)', sPrice(armKey).classList.contains('is-armed') && sc.length === 0, armKey);
  sPrice(armKey).click();
  ok('shop: a double-tap does not buy (KAUFEN? stays, button nudges)', sc.length === 0 && sPrice(armKey).classList.contains('is-armed') && sPrice(armKey).classList.contains('nudge-a'));
  sPrice('upgrade:speed').click();
  ok('shop: another price takes the arm', !sPrice(armKey).classList.contains('is-armed') && sPrice('upgrade:speed').classList.contains('is-armed'));
  await sleep(CONFIRM_MIN_MS + 50);
  sPrice('upgrade:speed').click();
  ok('shop: second tap buys once', sc.join() === 'upgrade:speed', sc.slice());
  ok(
    'shop: success = row flash, new pip, snack',
    srow('upgrade:speed').classList.contains('is-bought') && !!srow('upgrade:speed').querySelector('.vr-pips i.new') && $q('.vr-snack').classList.contains('is-on') && txt('.vr-snack') === 'Schubdüsen – Stufe 1',
    txt('.vr-snack'),
  );
  sPrice('upgrade:revive').click();
  const reviveMiss = 'Fehlen ' + fmtInt(CONFIG.shop.upgrades.revive.cost[0] - profile.credits);
  ok(
    `shop: unaffordable → "${reviveMiss}", no purchase`,
    sPrice('upgrade:revive').classList.contains('is-miss') && srow('upgrade:revive').querySelector('.vr-price-miss').textContent === reviveMiss && sc.length === 1,
    srow('upgrade:revive').querySelector('.vr-price-miss').textContent,
  );
  ok('shop: MAX level has no price button', !srow('upgrade:magnet').querySelector('button.vr-price') && srow('upgrade:magnet').textContent.includes('MAX'));
  const stale = shopModel();
  stale.upgrades.find((u) => u.id === 'reroll').affordable = true; // UI believes 400 ≤ 380
  ui.updateShop(stale);
  sPrice('upgrade:reroll').click();
  await sleep(CONFIRM_MIN_MS + 50);
  sPrice('upgrade:reroll').click();
  ok('shop: a refused purchase (stale model) shows "Fehlen 20"', sc.includes('upgrade:reroll') && srow('upgrade:reroll').querySelector('.vr-price-miss').textContent === 'Fehlen 20' && srow('upgrade:reroll').querySelector('.vr-price').classList.contains('is-miss'));
  sPrice('upgrade:xp').click();
  await sleep(2650);
  ok('shop: the arm expires after 2.5 s', !sPrice('upgrade:xp').classList.contains('is-armed'));
  ok('shop: wallet counted down to 380', txt('.vr-shop .vr-wallet b') === '380', txt('.vr-shop .vr-wallet b'));
  const mo6 = watch($q('.vr-shop-list'));
  ui.updateShop(shopModel());
  ok('shop: unchanged updateShop → 0 DOM mutations in the list', mo6.takeRecords().length === 0);
  mo6.disconnect();
  key('ArrowRight', 'ArrowRight');
  ok('shop: → switches to RUNNER', $q('.vr-shop .vr-tab.is-on').getAttribute('data-tab') === 'characters' && !!$q('.vr-shop .vr-srow.k-char'));
  ok('keys: the shop gets ←/→, not the menu below', menuEl.classList.contains('is-covered'));
  profile.characters.push('nova');
  ui.updateShop(shopModel());
  ok('shop: newly owned runner → flash + "NOVA freigeschaltet"', srow('character:nova').classList.contains('is-bought') && txt('.vr-snack') === 'NOVA freigeschaltet');
  $q('.vr-shop [data-select="nova"]').click();
  ok('shop: WÄHLEN → onSelectCharacter(nova), row active', sc.includes('sel:nova') && srow('character:nova').classList.contains('is-active'));
  ok('ui.back(): closes the shop first', ui.back() === true && sc.includes('close') && !ui.isOpen('shop') && ui.isOpen('menu'));
  ui.showShop(shopModel(), sh);
  ok('shop: remembers the last tab', $q('.vr-shop .vr-tab.is-on').getAttribute('data-tab') === 'characters');
  key('Escape', 'Escape');
  ok('shop: Escape closes', !ui.isOpen('shop') && sc.filter((x) => x === 'close').length === 2);
  ok('ui.back(): nothing to close → false', ui.back() === false);
  await sleep(260);
  key('Enter', 'Enter');
  ok('menu: Enter on a locked runner does not start', !calls.some((c) => c.startsWith('start:')) && ui.isOpen('menu'));
  ui.updateMenu(menuModel()); // the shop sold + selected NOVA
  key('ArrowLeft', 'ArrowLeft');
  key('Enter', 'Enter');
  ok('menu: Enter starts → onStart({ characterId, zoneIndex }), menu closed', calls.includes('start:nova:0') && !ui.isOpen('menu') && !ui.isBlocking(), calls.filter((c) => c.startsWith('start')));

  // ---- Stage 3 ---------------------------------------------------------------------------------
  await selfTest3(ok, { sleep, tap, ptr, center, key, $q, txt, watch, cards });

  // ---- Stage 4 ---------------------------------------------------------------------------------
  try {
    await selfTest4(ok, { sleep, tap, ptr, center, key, $q, txt, watch, cards });
  } catch (err) {
    ok('stage 4: self-test ran through', false, String((err && err.stack) || err).split('\n').slice(0, 3).join(' | '));
  }

  const failed = log.filter((l) => !l.pass);
  return { pass: failed.length === 0, total: log.length, failed, log: log.map((l) => (l.pass ? '✓ ' : '✗ ') + l.name + (l.extra !== undefined ? ' ' + JSON.stringify(l.extra) : '')) };
}

// =============================================================================================
// Stage 3 mocks (stand-ins for src/meta/views.js etc., shapes of ARCHITECTURE §14.5) and screens:
//   ?screen=menu3 | daily | missions | login | collection | achievements | pass | offer | revive |
//           results-stage3 | shop-skins | shop-premium | levelup-adreroll
//   &noads=1 (Werbefrei)  &full=1 (mining full)  &daily=1 (results-stage3 as a daily run)
//   &explain=1 (results-stage3 as the first death: the 30 % rule under the credits card)
//   &claimed=1 (login already claimed)  &premium=1 (pass premium)  &empty=1 (daily without attempts)
// =============================================================================================

const fmtSec = (t) => {
  const s = Math.max(0, Math.floor(t));
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
};

function freshP3() {
  return {
    name: 'RUNNER-4821',
    daily: {
      day: '2026-11-03',
      rewarded: params.get('empty') !== '1',
      board:
        params.get('empty') === '1'
          ? []
          : [
              { score: 18450, time: 271.2, kills: 812, level: 21, extracted: false, at: 3, name: 'RUNNER-4821' },
              { score: 24310, time: 318.9, kills: 1104, level: 25, extracted: true, at: 2, name: 'RUNNER-4821' },
              { score: 9020, time: 151.7, kills: 402, level: 14, extracted: false, at: 1, name: 'RUNNER-4821' },
            ],
    },
    login: { claims: 2, claimable: params.get('claimed') !== '1' },
    missions: [
      { id: 'kills', tier: 1, progress: 412 },
      { id: 'extract', tier: 0, progress: 1 },
      { id: 'combo', tier: 1, progress: 64 },
    ],
    swaps: 1,
    mining: { amount: params.get('full') === '1' ? 400 : 137, rate: 50, cap: 400 },
    pass: {
      xp: 7 * CONFIG.pass.xpPerTier + 210,
      premium: params.get('premium') === '1',
      free: [1, 3],
      prem: [],
    },
    col: {
      weapons: ['plasma', 'drones', 'chain', 'wave'],
      evolutions: ['plasmaStorm', 'droneHalo'],
      passives: ['servo', 'overclock', 'lens', 'magnet', 'cell'],
      enemies: { glitch: 2140, brute: 166, dasher: 340, shooter: 88, splitter: 0, hunter: 3, boss1: 1, boss2: 0, boss3: 0 },
    },
    stats: {
      extractions: 7, kills: 4210, miniBossKills: 3, zoneClear0: 1, zoneClear1: 0, zoneClear2: 0, bestHeat: 4, bestCombo: 148,
      bestLevel: 27, bestTime: 391, evolutions: 4, collectEvolutions: 2, charactersOwned: 1, collectionPct: 41, dailyDays: 2,
      loginClaims: 9, creditsEarned: 8640,
    },
    skins: { owned: ['default', 'synth'], selected: 'default' },
    purchases: { noads: params.get('noads') === '1', starter: false, pass: params.get('premium') === '1' },
  };
}
let P3 = freshP3();

function missionDef(id) {
  return CONFIG.missions.pool.find((p) => p.id === id);
}

function missionView3() {
  return P3.missions.map((m) => {
    const def = missionDef(m.id);
    const tier = Math.min(m.tier, def.n.length - 1);
    const n = def.n[tier];
    const fmt = (v) => (def.format === 'time' ? fmtSec(v) : fmtInt(v));
    const text = (n > 1 && def.textPlural ? def.textPlural : def.text).replace('{n}', fmt(n));
    const prog = Math.min(m.progress, n);
    return {
      id: m.id,
      text,
      stat: def.stat,
      progress: prog,
      target: n,
      done: m.progress >= n,
      reward: def.reward[Math.min(tier, def.reward.length - 1)],
      passXp: CONFIG.missions.passXp,
      pct: prog / n,
      progressText: `${fmt(prog)} / ${fmt(n)}`,
    };
  });
}

const missionsModel3 = () => ({ list: missionView3(), swapsLeft: P3.swaps });

function mockSwap(index) {
  const m = P3.missions[index];
  if (!m || P3.swaps <= 0 || m.progress >= missionDef(m.id).n[Math.min(m.tier, missionDef(m.id).n.length - 1)]) return false;
  const taken = new Set(P3.missions.map((x) => x.id));
  const next = CONFIG.missions.pool.find((p) => !taken.has(p.id) && p.id !== 'heat');
  if (!next) return false;
  P3.missions[index] = { id: next.id, tier: 0, progress: 0 };
  P3.swaps--;
  return true;
}

function loginStatus3() {
  const n = CONFIG.login.rewards.length;
  const done = P3.login.claimable ? P3.login.claims % n : ((P3.login.claims - 1) % n) + 1;
  const today = P3.login.claimable ? done : done - 1;
  return {
    claimable: P3.login.claimable,
    dayInCycle: today + 1,
    rewards: CONFIG.login.rewards.map((r, i) => ({ day: i + 1, credits: r.credits, passXp: r.passXp || 0, claimed: i < done, today: i === today })),
  };
}

function mockClaimLogin() {
  if (!P3.login.claimable) return { ok: false, reward: null };
  const st = loginStatus3();
  const r = st.rewards[st.dayInCycle - 1];
  P3.login.claims++;
  P3.login.claimable = false;
  profile.credits += r.credits;
  P3.pass.xp += r.passXp;
  return { ok: true, reward: { credits: r.credits, passXp: r.passXp } };
}

const ENEMY_IDS = ['glitch', 'brute', 'dasher', 'shooter', 'splitter', 'hunter', 'boss1', 'boss2', 'boss3'];

function collectionView3() {
  const cat = (id, name, entries) => {
    const unlocked = entries.filter((e) => e.unlocked).length;
    return { id, name, pct: Math.round((unlocked / entries.length) * 100), entries };
  };
  // like meta/collection.collectionView: kills 0 + maxStars 0 outside the enemies, a hint on locked entries
  const noKills = { kills: 0, maxStars: 0 };
  const weapons = Object.entries(CONFIG.weapons).map(([id, w]) => {
    const unlocked = P3.col.weapons.includes(id);
    const hint = w.unlock > 0 ? `Im Shop-Arsenal kaufen (${fmtInt(w.unlock)} Credits)` : 'Wähle die Waffe in einem Run';
    return { id, name: w.name, desc: w.desc, icon: w.icon, color: w.color, unlocked, hint: unlocked ? null : hint, ...noKills };
  });
  const evolutions = Object.values(CONFIG.weapons).map((w) => {
    const unlocked = P3.col.evolutions.includes(w.evolution.id);
    const hint = `${w.name} Stufe ${w.maxLevel || 5} + ${CONFIG.passives[w.evolution.requires].name}`;
    return { id: w.evolution.id, name: w.evolution.name, desc: w.evolution.desc, icon: w.evolution.icon, color: w.evolution.color, unlocked, hint: unlocked ? null : hint, ...noKills };
  });
  const passives = Object.entries(CONFIG.passives).map(([id, p]) => {
    const unlocked = P3.col.passives.includes(id);
    return { id, name: p.name, desc: p.desc, icon: p.icon, color: p.color, unlocked, hint: unlocked ? null : 'Wähle das Passiv in einem Run', ...noKills };
  });
  const enemies = ENEMY_IDS.map((id) => {
    const src = CONFIG.enemies[id] || CONFIG.bosses[id];
    const kills = P3.col.enemies[id] || 0;
    const zone = CONFIG.zones.find((z) => z.boss === id);
    const hint = id === 'hunter' ? 'Besiege den Mini-Boss' : zone ? `Zonen-Boss von ${zone.name}` : 'Besiege ihn einmal';
    const stars = kills >= 1000 ? 3 : kills >= 100 ? 2 : kills > 0 ? 1 : 0;
    return { id, name: src.name, desc: src.desc, icon: id, color: src.color, unlocked: kills > 0, hint: kills > 0 ? null : hint, kills, stars, maxStars: 3 };
  });
  const cats = [cat('weapons', 'Waffen', weapons), cat('evolutions', 'Evolutionen', evolutions), cat('passives', 'Passive', passives), cat('enemies', 'Gegner', enemies)];
  const all = cats.reduce((s, c) => s + c.entries.length, 0);
  const got = cats.reduce((s, c) => s + c.entries.filter((e) => e.unlocked).length, 0);
  return { pct: Math.round((got / all) * 100), categories: cats };
}

const ACH_ICON = { extractions: 'portal', kills: 'skull', miniBossKills: 'hunter', zoneClear0: 'boss', zoneClear1: 'boss', zoneClear2: 'boss', bestHeat: 'heat', bestCombo: 'combo', bestLevel: 'star', bestTime: 'clock', evolutions: 'evolve', collectEvolutions: 'evolve', charactersOwned: 'ship', collectionPct: 'book', dailyDays: 'daily', loginClaims: 'gift', creditsEarned: 'credits' };

function achievementsView3() {
  return CONFIG.achievements.map((a) => {
    const v = P3.stats[a.stat] || 0;
    const unlocked = v >= a.n;
    return { id: a.id, name: a.name, desc: a.desc, icon: ACH_ICON[a.stat] || 'trophy', unlocked, progress: Math.min(v, a.n), target: a.n, pct: Math.min(1, v / a.n), reward: a.reward, rewardText: '' };
  });
}

function passTier3() {
  return Math.min(CONFIG.pass.tiers, Math.floor(P3.pass.xp / CONFIG.pass.xpPerTier));
}

function passView3() {
  const T = CONFIG.pass.tiers;
  const X = CONFIG.pass.xpPerTier;
  const tier = passTier3();
  const tiers = Array.from({ length: T }, (_, i) => ({
    tier: i + 1,
    free: CONFIG.pass.free[i],
    premium: CONFIG.pass.premium[i],
    freeClaimed: P3.pass.free.includes(i + 1),
    premiumClaimed: P3.pass.prem.includes(i + 1),
    reached: i + 1 <= tier,
  }));
  let claimable = 0;
  for (const t of tiers) {
    if (!t.reached) continue;
    if (t.free && !t.freeClaimed) claimable++;
    if (P3.pass.premium && t.premium && !t.premiumClaimed) claimable++;
  }
  return {
    season: 1,
    endsInMs: 25 * 86400e3 + 3 * 3600e3,
    tier,
    xp: P3.pass.xp,
    xpInTier: tier >= T ? X : P3.pass.xp - tier * X,
    xpPerTier: X,
    premium: P3.pass.premium,
    claimable,
    tiers,
  };
}

/** claimPass stand-in: grants credits / skins, returns the granted rewards. */
function mockClaimPass(tier, track) {
  const v = passView3();
  const out = [];
  for (const t of v.tiers) {
    if (!t.reached || (tier != null && t.tier !== tier)) continue;
    for (const tr of ['free', 'premium']) {
      if (track && tr !== track) continue;
      if (tr === 'premium' && !P3.pass.premium) continue;
      const r = t[tr];
      const list = tr === 'free' ? P3.pass.free : P3.pass.prem;
      if (!r || list.includes(t.tier)) continue;
      list.push(t.tier);
      if (r.credits) profile.credits += r.credits;
      if (r.skin && !P3.skins.owned.includes(r.skin)) P3.skins.owned.push(r.skin);
      out.push(r);
    }
  }
  return out;
}

function skinSourceText(id, s) {
  if (s.source === 'pass' || s.source === 'premium') {
    const list = s.source === 'pass' ? CONFIG.pass.free : CONFIG.pass.premium;
    const i = list.findIndex((r) => r && r.skin === id);
    return `${s.source === 'pass' ? 'Battle Pass' : 'Premium-Pass'} Stufe ${i + 1}`;
  }
  if (s.source === 'starter') return 'Starterpaket';
  if (s.source === 'achievement') {
    const a = CONFIG.achievements.find((x) => x.reward && x.reward.skin === id);
    return a ? `Erfolg „${a.name}“` : 'Erfolg';
  }
  return '';
}

function shopModel3() {
  const base = shopModel();
  base.skins = Object.entries(CONFIG.cosmetics.skins).map(([id, s]) => {
    const owned = P3.skins.owned.includes(id);
    const cost = s.source === 'shop' && !owned ? s.cost : null;
    return {
      id,
      name: s.name,
      desc: s.desc,
      color: s.color,
      trail: s.trail,
      owned,
      selected: P3.skins.selected === id,
      source: s.source,
      sourceText: skinSourceText(id, s),
      cost,
      costText: cost == null ? '' : fmtInt(cost),
      affordable: cost != null && profile.credits >= cost,
    };
  });
  // the pass carries its season facts like meta/views.shopModel (?late=1: the last days of a season)
  const late = params.get('late') === '1';
  base.premium = ['noads', 'starter', 'pass'].map((id) => ({
    id,
    name: CONFIG.products[id].name,
    desc: CONFIG.products[id].desc,
    price: CONFIG.products[id].price,
    owned: !!P3.purchases[id],
    ownedText: id === 'pass' ? 'AKTIV' : 'GEKAUFT',
    validText: id === 'pass' ? (late ? 'Saison 1 · noch 2 Tage' : 'Saison 1 · noch 25 Tage') : null,
    lateText:
      id === 'pass' && late && !P3.purchases.pass
        ? 'Gilt nur bis Saisonende: schaltet 4 Premium-Belohnungen der erreichten Stufen frei – Saison 2 braucht einen neuen Pass.'
        : null,
  }));
  return base;
}

function mockBuySkin(id) {
  const s = CONFIG.cosmetics.skins[id];
  if (!s) return { ok: false, reason: 'unknown', cost: null };
  if (P3.skins.owned.includes(id)) return { ok: false, reason: 'owned', cost: null };
  if (s.source !== 'shop') return { ok: false, reason: 'notForSale', cost: null };
  if (profile.credits < s.cost) return { ok: false, reason: 'credits', cost: s.cost };
  profile.credits -= s.cost;
  P3.skins.owned.push(id);
  return { ok: true, reason: null, cost: s.cost };
}

/** PurchaseService stand-in: the demo store dialog answers after a moment. */
function mockPurchase(id) {
  return new Promise((resolve) =>
    setTimeout(() => {
      P3.purchases[id] = true;
      if (id === 'starter') {
        profile.credits += CONFIG.products.starter.grants.credits;
        if (!P3.skins.owned.includes('starter')) P3.skins.owned.push('starter');
      }
      if (id === 'pass') P3.pass.premium = true;
      resolve({ ok: true, id });
    }, 450),
  );
}

function dailyModel3() {
  const d = P3.daily;
  return {
    day: d.day,
    title: 'DAILY 03.11.',
    character: { id: 'krait', name: 'KRAIT', title: CONFIG.characters.krait.title, color: CONFIG.characters.krait.color, borrowed: !profile.characters.includes('krait') },
    zone: { index: 1, name: 'SYNTH-WÜSTE', palette: CONFIG.zones[1].palette, borrowed: profile.zonesUnlocked < 2 },
    rules: [
      ['kill', 'Gegner', (n) => `${fmtInt(n)} Punkte je Gegner`],
      ['second', 'Zeit', (n) => `${fmtInt(n)} Punkte je Sekunde`],
      ['level', 'Level', (n) => `${fmtInt(n)} Punkte je Level`],
      ['miniBoss', 'Mini-Boss', (n) => `${fmtInt(n)} Punkte je Mini-Boss`],
      ['boss', 'Zonen-Boss', (n) => `${fmtInt(n)} Punkte`],
      ['extract', 'Extraktion', (n) => `${fmtInt(n)} Punkte`],
    ].map(([key, label, text]) => ({ key, label, text: `${label}: ${text(CONFIG.daily.score[key])}` })),
    endsInMs: 9 * 3600e3 + 12 * 60e3 + 7e3,
    endsInText: '9:12 h',
    board: d.board,
    best: d.board.reduce((m, e) => Math.max(m, e.score), 0),
    played: d.board.length > 0,
    rewardAvailable: !d.rewarded,
    reward: { credits: CONFIG.daily.reward, passXp: CONFIG.daily.passXp },
  };
}

function menuModel3() {
  const base = menuModel();
  const mv = missionView3();
  const pv = passView3();
  const col = collectionView3();
  const ach = achievementsView3();
  const st = loginStatus3();
  const mm = P3.mining;
  return {
    ...base,
    daily: { title: 'DAILY 03.11.', characterName: 'KRAIT', zoneName: 'SYNTH-WÜSTE', endsInText: '9:12 h', best: dailyModel3().best, played: P3.daily.board.length > 0 },
    login: { claimable: st.claimable },
    missions: { done: mv.filter((m) => m.done).length, total: mv.length, badge: 0 },
    mining: {
      amount: mm.amount,
      amountText: fmtInt(mm.amount),
      pct: mm.amount / mm.cap,
      full: mm.amount >= mm.cap,
      rate: mm.rate,
      rateText: `${mm.rate} Credits/h`,
    },
    pass: { tier: pv.tier, pct: pv.xpInTier / pv.xpPerTier, claimable: pv.claimable, premium: pv.premium },
    collectionPct: col.pct,
    achievements: { unlocked: ach.filter((a) => a.unlocked).length, total: ach.length, badge: 1 },
    offer: P3.purchases.starter
      ? null
      : { id: 'starter', name: CONFIG.products.starter.name, desc: CONFIG.products.starter.desc, price: CONFIG.products.starter.price },
  };
}

const REWARD3 = {
  ...REWARD_DEAD,
  credits: 145,
  balance: 1385,
  missions: [{ id: 'kills', text: 'Besiege 600 Gegner', reward: 160, passXp: 40 }],
  achievements: [{ id: 'kills1k', name: 'Aufräumer', desc: 'Besiege 1.000 Gegner.', reward: { credits: 200 } }],
  collectionNew: [
    { category: 'enemies', id: 'hunter', name: 'JÄGER' },
    { category: 'weapons', id: 'chain', name: 'Blitzkette' },
    { category: 'evolutions', id: 'plasmaStorm', name: 'Plasma-Sturm' },
  ],
  passXp: 86,
  passTierUps: 1,
  daily: null,
  notes: [
    { text: 'Noch 37 Credits bis Datenlink II', kind: 'near', icon: 'xp' },
    { text: 'Nur 12 s bis zu deinem Rekord', kind: 'near', icon: 'clock' },
    { text: 'Das Portal war nur 6 s entfernt', kind: 'near', icon: 'portal' },
  ],
  adDouble: { available: true },
};

const REWARD3_DAILY = {
  ...REWARD3,
  heatBefore: 2,
  heatAfter: 2,
  records: [],
  daily: { score: 21450, best: 24310, isBest: false, rank: 2, board: [1, 2, 3, 4], reward: { credits: 150, passXp: 60 } },
  notes: [{ text: 'Nur 2.860 Punkte bis zu deinem Daily-Bestwert', kind: 'near', icon: 'trophy' }],
  missions: [{ id: 'daily', text: 'Spiele die Daily Challenge', reward: 150, passXp: 40 }],
  achievements: [],
  collectionNew: [],
};

// --- stage 3 screens -------------------------------------------------------------------------

function settingsHandlers3() {
  return {
    ...settingsHandlers(),
    profileName: P3.name,
    onName(name) {
      P3.name = name;
    },
    noAds: !!P3.purchases.noads,
    onRestore: () =>
      new Promise((resolve) =>
        setTimeout(() => resolve(Object.keys(P3.purchases).filter((k) => P3.purchases[k])), 600),
      ),
  };
}

function shopHandlers3() {
  return {
    onBuy(kind, id) {
      const res = kind === 'skin' ? mockBuySkin(id) : mockBuy(kind, id);
      if (res.ok && kind === 'character') profile.selected.character = id;
      ui.updateShop(shopModel3());
      return res;
    },
    onSelectCharacter(id) {
      if (profile.characters.includes(id)) profile.selected.character = id;
      ui.updateShop(shopModel3());
    },
    onSelectSkin(id) {
      if (P3.skins.owned.includes(id)) P3.skins.selected = id;
      ui.updateShop(shopModel3());
    },
    onBuyProduct(id) {
      return mockPurchase(id).then((r) => {
        ui.updateShop(shopModel3());
        return r;
      });
    },
    onClose() {
      if (ui.isOpen('menu')) ui.updateMenu(menuModel3());
    },
  };
}

const refreshMenu3 = () => {
  if (ui.isOpen('menu')) ui.updateMenu(menuModel3());
};

function openDaily3() {
  ui.showDaily(dailyModel3(), {
    onPlay: () => ui.toast('Daily startet …', 'good', { icon: 'daily' }),
    onClose: refreshMenu3,
  });
}

function openMissions3() {
  ui.showMissions(missionsModel3(), {
    onSwap(index) {
      const ok = mockSwap(index);
      if (ok) ui.updateMissions(missionsModel3());
      return ok;
    },
    onClose: refreshMenu3,
  });
}

function openLogin3() {
  ui.showLogin(loginStatus3(), {
    onClaim() {
      const res = mockClaimLogin();
      refreshMenu3();
      return res;
    },
    onClose: refreshMenu3,
  });
}

function openPass3() {
  ui.showPass(passView3(), {
    onClaim(tier, track) {
      const got = mockClaimPass(tier, track);
      ui.updatePass(passView3());
      return got;
    },
    onBuyPremium: () =>
      mockPurchase('pass').then((r) => {
        ui.updatePass(passView3());
        return r;
      }),
    onClose: refreshMenu3,
  });
}

function openOffer3() {
  const m = menuModel3();
  ui.showOffer(m.offer || { id: 'starter' }, {
    onBuy: () => mockPurchase('starter'),
    onClose: refreshMenu3,
  });
}

function menuHandlers3() {
  return {
    ...menuHandlers(),
    onShop: () => ui.showShop(shopModel3(), { ...shopHandlers3(), tab: params.get('tab') || undefined }),
    onSettings: () => ui.showSettings(SETTINGS, settingsHandlers3()),
    onDaily: openDaily3,
    onMissions: openMissions3,
    onLogin: openLogin3,
    onPass: openPass3,
    onCollection: () => ui.showCollection(collectionView3(), { onClose: refreshMenu3 }),
    onAchievements: () => ui.showAchievements(achievementsView3(), { onClose: refreshMenu3 }),
    onOffer: openOffer3,
    onMining() {
      const got = P3.mining.amount;
      if (!got) return;
      P3.mining.amount = 0;
      profile.credits += got;
      refreshMenu3();
    },
    onStart(info) {
      ui.toast(`Run: ${String(info && info.characterId).toUpperCase()} · Zone ${((info && info.zoneIndex) | 0) + 1}`, 'good', { icon: 'play' });
      setTimeout(() => showMenu3(), 1400);
    },
  };
}

function showMenu3() {
  ui.showMenu(menuModel3(), menuHandlers3());
}

function showRevive3() {
  const noAds = params.get('noads') === '1';
  ui.showRevive(
    { seconds: CONFIG.ads.reviveSeconds, noAds },
    {
      onAccept: () => {
        ui.toast('Wiederbelebt!', 'good', { icon: 'revive' });
        setTimeout(showRevive3, 1500);
      },
      onDecline: () => {
        ui.toast('Abgelehnt', 'info');
        setTimeout(showRevive3, 1500);
      },
    },
  );
}

function showResults3() {
  const daily = params.get('daily') === '1';
  const noAds = params.get('noads') === '1';
  const reward = daily ? REWARD3_DAILY : REWARD3;
  // the daily ignores the shop: only Energiezelle 4 multiplies the damage
  const summary = daily ? { ...SUMMARY_DEAD, daily: true, characterId: 'krait', zoneIndex: 1, heat: 0, damageMult: 1.4 } : SUMMARY_DEAD;
  ui.showResults(summary, {
    reward,
    notes: [],
    explainDeath: params.get('explain') === '1', // ?explain=1: the first death's 30 % rule
    noAds,
    doubleAvailable: true,
    onDouble: () =>
      new Promise((resolve) =>
        setTimeout(() => {
          ui.updateResults({ ...reward, credits: reward.credits * 2, balance: reward.balance + reward.credits });
          resolve(true);
        }, noAds ? 50 : 900),
      ),
    onRestart: () => {
      ui.toast('Neuer Run …', 'info', { icon: 'restart' });
      setTimeout(showResults3, 1200);
    },
    onMenu: () => showMenu3(),
  });
}

let adDeck = false;
function showAdReroll(left = 2) {
  const noAds = params.get('noads') === '1';
  const deck = adDeck ? DECKS.levelupAlt : DECKS.levelup;
  ui.showLevelUp(deck, {
    world,
    rerolls: 0,
    onReroll() {},
    adRerollsLeft: left,
    noAds,
    onAdReroll: () =>
      new Promise((resolve) =>
        setTimeout(() => {
          adDeck = !adDeck;
          showAdReroll(left - 1);
          resolve(true);
        }, noAds ? 50 : 800),
      ),
    onPick(index) {
      ui.toast(`Gewählt: ${deck[index].name}`, 'good', { icon: deck[index].icon });
      setTimeout(() => showAdReroll(2), 1200);
    },
  });
}

// --- stage 3 self-test ---------------------------------------------------------------------------

async function selfTest3(ok, t) {
  const { sleep, tap, ptr, center, key, $q, txt, watch, cards } = t;
  P3 = freshP3();
  profile = freshProfile();
  profile.credits = 2000;
  for (const name of ['hidePause', 'hideResults', 'hideLevelUp', 'hidePortal', 'hideShop', 'hideSettings']) ui[name]();
  await sleep(260);

  // Menu hub: tiles, mining strip, gift + offer
  const calls = [];
  const h3 = {
    ...menuHandlers3(),
    onDaily: () => calls.push('daily'),
    onMissions: () => calls.push('missions'),
    onPass: () => calls.push('pass'),
    onCollection: () => calls.push('collection'),
    onAchievements: () => calls.push('achievements'),
    onLogin: () => calls.push('login'),
    onOffer: () => calls.push('offer'),
    onMining() {
      calls.push('mining');
      const got = P3.mining.amount;
      P3.mining.amount = 0;
      profile.credits += got;
      ui.updateMenu(menuModel3());
    },
  };
  ui.showMenu(menuModel3(), h3);
  await sleep(280);
  const tiles = () => Array.from(document.querySelectorAll('.vr-menu .vr-hub-tile'));
  ok(
    'menu3: five hub tiles in order',
    tiles().map((b) => b.getAttribute('data-hub')).join() === 'daily,missions,pass,collection,achievements',
    tiles().map((b) => b.getAttribute('data-hub')),
  );
  ok('menu3: daily countdown, missions 1/3, pass tier + ring, book %', txt('[data-hub="daily"] .vr-hub-val').replace(/s/g, ' ') === '9:12 h' && txt('[data-hub="missions"] .vr-hub-val') === '1/3' && txt('[data-hub="pass"] .vr-hub-val') === 'Stufe 7' && !!$q('[data-hub="pass"] .vr-hub-ico.is-ring') && /%$/.test(txt('[data-hub="collection"] .vr-hub-val')));
  ok('menu3: pass badge = claimable rewards', txt('[data-hub="pass"] .vr-badge') !== '' && Number(txt('[data-hub="pass"] .vr-badge')) > 0);
  ok('menu3: mining strip with ABHOLEN', !!$q('.vr-mine.is-ready .vr-mine-cta') && txt('.vr-mine-amt') === '137');
  ok('menu3: login gift + offer buttons', !!$q('.vr-menu [data-act="login"]') && !!$q('.vr-menu [data-act="offer"]'));
  const menuEl = $q('.vr-menu');
  const sc = menuEl.querySelector('.vr-menu-scroll');
  ok('menu3: fits without scrolling', sc.scrollHeight <= sc.clientHeight + 1, [sc.scrollHeight, sc.clientHeight]);
  const mo = watch(menuEl);
  ui.updateMenu(menuModel3());
  ok('menu3: unchanged updateMenu → 0 DOM mutations', mo.takeRecords().length === 0);
  mo.disconnect();
  // the DAILY countdown ticks (every second in its last hour) and the bot earns: values are patched,
  // the tile and strip nodes stay – focus, a press in progress and the badge pulse survive
  const dailyTile = $q('[data-hub="daily"]');
  const passBadge = $q('[data-hub="pass"] .vr-badge');
  const strip0 = $q('.vr-mine');
  dailyTile.focus();
  const mt = menuModel3();
  ui.updateMenu({ ...mt, daily: { ...mt.daily, endsInText: '39:57 min' }, mining: { ...mt.mining, amount: 138, amountText: '138', pct: 138 / P3.mining.cap } });
  ok(
    'menu3: countdown + mining tick patched in place (same nodes, focus kept)',
    $q('[data-hub="daily"]') === dailyTile && document.activeElement === dailyTile && txt('[data-hub="daily"] .vr-hub-val') === '39:57 min' && dailyTile.getAttribute('aria-label').includes('39:57 min') && $q('[data-hub="pass"] .vr-badge') === passBadge && $q('.vr-mine') === strip0 && txt('.vr-mine-amt') === '138',
  );
  dailyTile.blur();
  ui.updateMenu({ ...mt, collectionBadge: 2 });
  ok('menu3: SAMMELBUCH badge = entries new since the book was opened', txt('[data-hub="collection"] .vr-badge') === '2' && $q('[data-hub="collection"]').getAttribute('aria-label').includes('2 neu'));
  ui.updateMenu(menuModel3());
  ok('menu3: back to the plain model', txt('[data-hub="daily"] .vr-hub-val') === '9:12 h' && !$q('[data-hub="collection"] .vr-badge') && txt('.vr-mine-amt') === '137');
  $q('[data-hub="daily"]').click();
  $q('[data-hub="pass"]').click();
  $q('.vr-menu [data-act="login"]').click();
  $q('.vr-menu [data-act="offer"]').click();
  ok('menu3: tiles and buttons call their callbacks', calls.join() === 'daily,pass,login,offer', calls.slice());
  const card0 = $q('.vr-menu .vr-char');
  $q('.vr-mine').click();
  ok('menu3: ABHOLEN → onMining, amount 0, "+137" flies to the wallet', calls.includes('mining') && txt('.vr-mine-amt') === '0' && !!$q('.vr-mine-fly') && $q('.vr-menu .vr-char') === card0);
  $q('.vr-mine').click();
  ok('menu3: empty mining strip calls nothing', calls.filter((c) => c === 'mining').length === 1);
  ok('menu3: … but explains the bot (offline, full after 8 h)', Array.from(document.querySelectorAll('.vr-toast')).some((t) => t.textContent.includes('Sammelt auch offline')) && $q('.vr-mine').getAttribute('aria-label').includes('auch offline'));
  P3.login.claimable = false;
  P3.purchases.starter = true;
  ui.updateMenu(menuModel3());
  ok('menu3: claimed bonus / bought pack → their buttons go', !$q('.vr-menu [data-act="login"]') && !$q('.vr-menu [data-act="offer"]'));
  ui.showMenu(menuModel3(), { onStart() {} });
  ok('menu3: without stage-3 callbacks no hub row (stage-2 menu)', $q('.vr-menu .vr-hub').hidden === true && tiles().length === 0);
  ui.showMenu(menuModel3(), h3);

  // Daily
  const dc = [];
  ui.showDaily(dailyModel3(), { onPlay: () => dc.push('play'), onClose: () => dc.push('close') });
  ok('daily: over the menu (menu not painted), date chip, borrowed runner + zone', ui.isOpen('daily') && menuEl.classList.contains('is-under') && txt('.vr-dailys .vr-sheet-chip') === '03.11.' && txt('.vr-dl-char b') === 'KRAIT' && txt('.vr-dl-zone').includes('SYNTH-WÜSTE'));
  ok('daily: board sorted by score, own best highlighted', txt('.vr-dl-row.is-me .vr-dl-score b') === '24.310' && document.querySelectorAll('.vr-dl-row:not(.is-head)').length === 3 && txt('.vr-dl-row.is-me .vr-dl-rank') === '1');
  ok('daily: times as m:ss, rules line, reward state', txt('.vr-dl-row.is-me').includes('5:18') && txt('.vr-dl-rules').includes('Heat 0') && txt('.vr-dl-reward').includes('schon erhalten'));
  ok('daily: countdown "Neu in 9:12 h"', /Neu in 9:1[12]/.test(txt('.vr-dl-time')));
  key('Enter', 'Enter');
  ok('daily: Enter right after opening ignored', dc.length === 0);
  await sleep(300);
  key('Enter', 'Enter');
  ok('daily: Enter → onPlay, closed', dc.join() === 'play' && !ui.isOpen('daily'));
  P3.daily.rewarded = false;
  ui.showDaily(dailyModel3(), { onPlay: () => dc.push('play'), onClose: () => dc.push('close') });
  ok('daily: first run today → reward hint with credits', txt('.vr-dl-reward').includes('+150') && txt('.vr-dl-reward').includes('Pass-XP'));
  await sleep(300);
  ok('ui.back(): closes the daily → onClose', ui.back() === true && dc.join() === 'play,close');
  await sleep(240);

  // Missions: arm/confirm swap, patch in place
  const swaps = [];
  ui.showMissions(missionsModel3(), {
    onSwap(i) {
      swaps.push(i);
      const r = mockSwap(i);
      if (r) ui.updateMissions(missionsModel3());
      return r;
    },
    onClose() {},
  });
  await sleep(260);
  const msCards = () => Array.from(document.querySelectorAll('.vr-missions .vr-ms'));
  ok('missions: three cards, one done (ERLEDIGT), 1/3 chip', msCards().length === 3 && msCards()[1].classList.contains('is-done') && txt('.vr-missions .vr-sheet-chip') === '1/3');
  const mv0 = missionView3()[0];
  ok('missions: progress text + reward', txt('.vr-missions .vr-ms .vr-ms-prog') === mv0.progressText && msCards()[0].textContent.includes('+' + fmtInt(mv0.reward)) && msCards()[0].textContent.includes('+' + mv0.passXp + ' XP'), txt('.vr-missions .vr-ms .vr-ms-prog'));
  const swapBtn = () => $q('.vr-missions [data-buy="swap:0"]');
  ok('missions: TAUSCHEN only on open missions', !!swapBtn() && !$q('.vr-missions [data-buy="swap:1"]') && !!$q('.vr-missions [data-buy="swap:2"]'));
  swapBtn().click();
  ok('missions: first tap arms "TAUSCHEN?"', swapBtn().classList.contains('is-armed') && swaps.length === 0);
  swapBtn().click();
  ok('missions: a double-tap does not swap', swaps.length === 0 && swapBtn().classList.contains('is-armed'));
  const keepDone = msCards()[1];
  await sleep(CONFIRM_MIN_MS + 50);
  swapBtn().click();
  ok('missions: second tap → onSwap(0), the new mission flips in, the done card keeps its DOM', swaps.join() === '0' && msCards()[0].classList.contains('is-new') && msCards()[1] === keepDone && txt('.vr-missions .vr-ms .vr-ms-text') !== mv0.text);
  ok('missions: swap used → no more TAUSCHEN, snack names the mission', !$q('.vr-missions [data-buy^="swap:"]') && txt('.vr-missions .vr-snack').startsWith('Neue Mission'));
  const mo2 = watch($q('.vr-missions .vr-sheet-body'));
  ui.updateMissions(missionsModel3());
  ok('missions: unchanged update → 0 DOM mutations', mo2.takeRecords().length === 0);
  mo2.disconnect();
  key('Escape', 'Escape');
  ok('missions: Escape closes', !ui.isOpen('missions'));
  await sleep(240);

  // Login bonus
  P3.login.claimable = true;
  const lc = [];
  ui.showLogin(loginStatus3(), {
    onClaim() {
      lc.push('claim');
      return mockClaimLogin();
    },
    onClose: () => lc.push('close'),
  });
  ok('login: 7 fields, 2 claimed, day 3 = today, dialog over the dimmed menu', document.querySelectorAll('.vr-lg-day').length === 7 && document.querySelectorAll('.vr-lg-day.is-claimed').length === 2 && $q('.vr-lg-day.is-today').getAttribute('data-day') === '2' && menuEl.classList.contains('is-covered') && !menuEl.classList.contains('is-under'));
  ok('login: cumulative note', txt('.vr-lg-note').includes('Verpasste Tage setzen nichts zurück'));
  $q('.vr-login [data-act="claim"]').click();
  ok('login: claim right after opening ignored', lc.length === 0);
  await sleep(380);
  $q('.vr-login [data-act="claim"]').click();
  ok('login: ABHOLEN → onClaim once, field pops, reward counts, WEITER', lc.join() === 'claim' && !!$q('.vr-lg-day.is-pop.is-claimed') && !!$q('.vr-lg-gain.is-on') && txt('.vr-lg-foot').includes('WEITER'));
  await sleep(800);
  ok('login: count-up reached the day-3 credits', txt('.vr-lg-gain-n') === fmtInt(CONFIG.login.rewards[2].credits), txt('.vr-lg-gain-n'));
  ui.updateLogin(loginStatus3());
  ok('login: the update after the claim keeps the celebration', !!$q('.vr-lg-day.is-pop') && lc.length === 1);
  $q('.vr-login [data-act="close"]').click();
  ok('login: WEITER closes → onClose', lc.join() === 'claim,close' && !ui.isOpen('login'));
  await sleep(240);

  // Collection book
  ui.showCollection(collectionView3(), { onClose() {} });
  ok('collection: 4 tabs with %, overall % chip', document.querySelectorAll('.vr-cb-tab').length === 4 && /\d+\s%$/.test(txt('.vr-cb-total').replace(String.fromCharCode(160), ' ')));
  ok('collection: locked entries show ???', [...document.querySelectorAll('.vr-cb-e.is-locked .vr-cb-name')].every((e) => e.textContent === '???') && document.querySelectorAll('.vr-cb-e.is-locked').length === 2);
  ok('collection: no kill stars or "besiegt" outside the enemies', !$q('.vr-cb-grid .vr-cb-stars') && $q('[data-e="plasma"]').getAttribute('aria-label') === CONFIG.weapons.plasma.name);
  await sleep(240);
  $q('[data-e="railgun"]').click();
  ok('collection: a locked arsenal weapon names its way in (detail + label)', txt('.vr-cb-detail').includes('Im Shop-Arsenal kaufen (1.500') && $q('[data-e="railgun"]').getAttribute('aria-label').startsWith('Noch nicht entdeckt – Im Shop-Arsenal kaufen'));
  $q('[data-e="plasma"]').click();
  ok('collection: a weapon line has no kill count', txt('.vr-cb-detail').includes(CONFIG.weapons.plasma.name) && !txt('.vr-cb-detail').includes('besiegt'));
  for (let i = 0; i < 4 && $q('.vr-cb-tab.is-on').getAttribute('data-tab') !== 'enemies'; i++) key('ArrowRight', 'ArrowRight');
  ok('collection: → reaches GEGNER with kill stars', $q('.vr-cb-tab.is-on').getAttribute('data-tab') === 'enemies' && $q('[data-e="glitch"]').querySelectorAll('.vr-cb-stars i.on').length === 3 && $q('[data-e="brute"]').querySelectorAll('.vr-cb-stars i.on').length === 2);
  $q('[data-e="glitch"]').click();
  ok('collection: tapping an entry shows its line', txt('.vr-cb-detail').includes('Glitch') && txt('.vr-cb-detail').includes('2.140 besiegt'));
  ui.hideCollection();
  await sleep(240);

  // Achievements
  ui.showAchievements(achievementsView3(), { onClose() {} });
  const acRows = Array.from(document.querySelectorAll('.vr-ac'));
  const firstDone = acRows.findIndex((r) => r.classList.contains('is-done'));
  ok('achievements: open ones first (closest on top), unlocked last', firstDone > 0 && acRows.slice(firstDone).every((r) => r.classList.contains('is-done')) && acRows[0].getAttribute('data-id') === achievementsView3().filter((a) => !a.unlocked).sort((a, b) => b.pct - a.pct)[0].id, acRows[0].getAttribute('data-id'));
  ok('achievements: progress + reward + ERHALTEN', txt('.vr-ac[data-id="kills10k"] .vr-ac-prog small') === '4.210 / 10.000' && txt('.vr-ac[data-id="kills10k"] .vr-ac-rw').includes('+800') && txt('.vr-ac[data-id="extract1"]').includes('ERHALTEN'));
  ui.hideAchievements();
  await sleep(240);

  // Pass
  const pc = [];
  ui.showPass(passView3(), {
    onClaim(tier, track) {
      pc.push(tier == null ? 'all' : `${tier}:${track}`);
      mockClaimPass(tier, track);
      ui.updatePass(passView3());
    },
    onBuyPremium: () => {
      pc.push('premium');
      return mockPurchase('pass').then((r) => {
        ui.updatePass(passView3());
        return r;
      });
    },
    onClose() {},
  });
  await sleep(260);
  const pv0 = passView3();
  ok('pass: tier, XP bar, countdown chip, premium button with price', txt('.vr-ps-big b') === String(pv0.tier) && txt('.vr-ps-xp').includes(fmtInt(pv0.xpInTier) + ' / ' + fmtInt(pv0.xpPerTier)) && txt('.vr-pass .vr-sheet-chip').includes('25') && txt('.vr-ps-buy').includes('4,99'));
  const claimables = document.querySelectorAll('.vr-ps-cell.st-claimable');
  const openFree = passView3().tiers.filter((x) => x.reached && x.free && !x.freeClaimed).map((x) => x.tier);
  const firstOpen = openFree[0];
  ok('pass: every reached, open free reward glows', openFree.length > 1 && claimables.length === openFree.length && openFree.every((n) => !!$q('[data-claim="' + n + ':free"]')), [claimables.length, openFree]);
  const reachedPrem = passView3().tiers.filter((x) => x.reached && x.premium).length;
  ok('pass: premium column locked', document.querySelectorAll('.vr-ps-cell.is-premium.st-locked-ready').length === reachedPrem);
  const row9 = $q('.vr-ps-row[data-tier="9"]');
  $q('[data-claim="' + firstOpen + ':free"]').click();
  const firstReward = CONFIG.pass.free[firstOpen - 1];
  ok('pass: tap → onClaim(tier, free); only that row re-rendered; pop + snack', pc.join() === firstOpen + ':free' && $q('.vr-ps-row[data-tier="9"]') === row9 && !!$q('.vr-ps-row[data-tier="' + firstOpen + '"] .is-free.is-pop.st-claimed') && (firstReward.skin ? txt('.vr-pass .vr-snack').includes('Skin') : txt('.vr-pass .vr-snack').includes('+' + fmtInt(firstReward.credits) + ' Credits')), txt('.vr-pass .vr-snack'));
  $q('.vr-pass [data-act="all"]').click();
  ok('pass: ALLE ABHOLEN → onClaim() for all', pc.join() === firstOpen + ':free,all' && !$q('.vr-ps-cell.st-claimable') && !$q('.vr-pass [data-act="all"]'));
  $q('.vr-pass [data-act="premium"]').click();
  ok('pass: PREMIUM FREISCHALTEN → onBuyPremium, button waits', pc.includes('premium') && $q('.vr-pass [data-act="premium"]').classList.contains('is-busy'));
  await sleep(600);
  ok('pass: premium arrives via updatePass → right column claimable, snack', txt('.vr-ps-prem').includes('PREMIUM AKTIV') && document.querySelectorAll('.vr-ps-cell.is-premium.st-claimable').length === reachedPrem && txt('.vr-pass .vr-snack').includes('Premium'));
  ui.hidePass();
  await sleep(240);
  {
    // the seasons repeat the same skins: an owned one says so before the claim and its claim reports
    // the duplicate credits; the premium pitch only promises skins not owned yet
    const pv = passView3();
    const tiers = pv.tiers.map((x) => ({ ...x, freeClaimed: false, premiumClaimed: false, freeOwned: !!(x.free && x.free.skin), premiumOwned: !!(x.premium && x.premium.skin) }));
    const locked = { ...pv, premium: false, premiumNewSkins: 0, tiers };
    ui.showPass(locked, { onClaim() {}, onBuyPremium: () => false, onClose() {} });
    await sleep(260);
    const ownedCell = $q('.vr-ps-cell.is-premium .vr-ps-skin.is-owned');
    ok('pass: owned skin reads BESITZT DU + 300 Credits; pitch promises no skin', !!ownedCell && ownedCell.textContent.includes('BESITZT DU') && ownedCell.textContent.includes('300') && txt('.vr-ps-buy').includes('Mehr Credits pro Stufe'), txt('.vr-ps-buy'));
    ui.updatePass({ ...locked, premiumNewSkins: 1 });
    ok('pass: pitch counts the skins not owned yet (1 → singular)', txt('.vr-ps-buy').includes('1 exklusiver Skin + mehr Credits'), txt('.vr-ps-buy'));
    ui.hidePass();
    await sleep(240);
    const skinTier = tiers.find((x) => x.reached && x.premium && x.premium.skin);
    const oc2 = [];
    const open = { ...pv, premium: true, premiumNewSkins: 0, tiers };
    ui.showPass(open, { onClaim: (tier, track) => oc2.push(tier + ':' + track), onBuyPremium: () => false, onClose() {} });
    await sleep(260);
    const cell = skinTier ? $q('[data-claim="' + skinTier.tier + ':premium"]') : null;
    if (cell) cell.click();
    if (skinTier) ui.updatePass({ ...open, tiers: tiers.map((x) => (x.tier === skinTier.tier ? { ...x, premiumClaimed: true } : x)) });
    ok('pass: claiming an owned skin reports its credits, not the skin', !!cell && oc2.join() === skinTier.tier + ':premium' && txt('.vr-pass .vr-snack').includes('+300 Credits') && !txt('.vr-pass .vr-snack').includes('Skin'), txt('.vr-pass .vr-snack'));
    ui.hidePass();
    await sleep(240);
  }

  // Offer
  P3.purchases.starter = false;
  const oc = [];
  ui.showOffer(menuModel3().offer, {
    onBuy: () => {
      oc.push('buy');
      return mockPurchase('starter');
    },
    onClose: () => oc.push('close'),
  });
  ok('offer: honest card – content, "Einmalig", price, demo note', txt('.vr-of-items').includes('2.000') && txt('.vr-of-items').includes('Starter-Chrom') && txt('.vr-of-once').includes('Einmalig') && txt('.vr-of-buy').includes('2,99') && txt('.vr-of-demo').includes('Testkauf'));
  ok('offer: no timer anywhere', !/\d:\d\d/.test(txt('.vr-offer')));
  await sleep(420);
  $q('.vr-offer [data-act="buy"]').click();
  ok('offer: KAUFEN → onBuy, buttons wait', oc.join() === 'buy' && $q('.vr-offer').classList.contains('is-busy'));
  await sleep(600);
  ok('offer: bought → GEKAUFT', txt('.vr-of-buy').includes('GEKAUFT'));
  await sleep(1300);
  ok('offer: closes itself afterwards → onClose', oc.join() === 'buy,close' && !ui.isOpen('offer'));

  // Revive
  ui.hideMenu();
  await sleep(260);
  const rv = [];
  ui.showRevive({ seconds: 5, noAds: false }, { onAccept: () => rv.push('yes'), onDecline: () => rv.push('no') });
  const rvBtn = (w) => $q(`.vr-revive [data-pick="${w}"]`);
  ok('revive: ring with 5, WIEDERBELEBEN with ad tag, NEIN, DANKE same height', txt('.vr-rv-sec') === '5' && !!rvBtn('accept').querySelector('.vr-ad-tag') && Math.abs(rvBtn('accept').getBoundingClientRect().height - rvBtn('decline').getBoundingClientRect().height) < 1);
  tap(rvBtn('accept'));
  await sleep(100);
  ok('revive: taps from the steering thumb ignored', rv.length === 0 && ui.isOpen('revive'));
  await sleep(560);
  ptr('pointerdown', rvBtn('accept'));
  ptr('pointerup', rvBtn('accept'), 7, center(rvBtn('decline')));
  ok('revive: down on one, up on the other → nothing', rv.length === 0);
  tap(rvBtn('decline'));
  ok('revive: NEIN, DANKE → onDecline, closed', rv.join() === 'no' && !ui.isOpen('revive'));
  await sleep(240);
  ui.showRevive({ seconds: 1, noAds: true }, { onAccept: () => rv.push('yes'), onDecline: () => rv.push('auto') });
  ok('revive: with Werbefrei no ad tag', !rvBtn('accept').querySelector('.vr-ad-tag'));
  await sleep(1400);
  ok('revive: at 0 it declines itself', rv.join() === 'no,auto' && !ui.isOpen('revive'));
  ui.showRevive({ seconds: 5 }, { onAccept: () => rv.push('key'), onDecline() {} });
  await sleep(320);
  key('Enter', 'Enter');
  key('Enter', 'NumpadEnter');
  ok('revive: Enter alone never accepts (it is NOCHMAL on the results – no ad by reflex)', rv.join() === 'no,auto' && ui.isOpen('revive'));
  key('1', 'Digit1');
  ok('revive: key 1 accepts', rv.join() === 'no,auto,key');
  await sleep(240);

  // Results with stage-3 fields + CREDITS VERDOPPELN
  let doubled = 0;
  let restarted = 0;
  ui.showResults(SUMMARY_DEAD, {
    reward: REWARD3,
    notes: REWARD3.notes, // main.js passes the reward's notes (+ its own) as opts.notes too
    noAds: false,
    doubleAvailable: true,
    onDouble: () => {
      doubled++;
      return new Promise((r) => setTimeout(() => r(true), 300));
    },
    onRestart: () => restarted++,
    onMenu() {},
  });
  const head = $q('.vr-res-head');
  ok('results3: near-miss notes in the header (no scrolling needed)', head.querySelectorAll('.vr-note.k-near').length === 3 && head.getBoundingClientRect().bottom < innerHeight * 0.6);
  ok('results3: time tile m:ss', txt('.vr-stat:first-child b') === '4:32');
  ok('results3: pass XP + tier-up, mission, achievement, collection chips', txt('.vr-pg.is-pass').includes('+86 XP') && !!$q('.vr-pg-up') && txt('.vr-pg.is-mission').includes('Besiege 600 Gegner') && txt('.vr-pg.is-ach').includes('Aufräumer') && document.querySelectorAll('.vr-pg-chip').length === 3);
  ok('results3: CREDITS VERDOPPELN with ad tag inside the credits card', !!$q('.vr-credits .vr-double .vr-ad-tag') && txt('.vr-double').includes('+145'));
  await sleep(560);
  $q('.vr-double').click();
  ok('results3: tap → onDouble once, button waits', doubled === 1 && $q('.vr-double').classList.contains('is-busy'));
  $q('.vr-double').click();
  ok('results3: no second call while waiting', doubled === 1);
  await sleep(1500);
  const resEl = $q('.vr-results .vr-res');
  const notesAfter = [REWARD3.notes[1], REWARD3.notes[2], { text: 'Jetzt bezahlbar: Datenlink II', kind: 'info', icon: 'shop' }];
  ui.updateResults({ ...REWARD3, credits: 290, balance: 1530, notes: notesAfter });
  ok('results3: updateResults → doubled state, same DOM', $q('.vr-double').classList.contains('is-done') && txt('.vr-double').includes('VERDOPPELT') && $q('.vr-results .vr-res') === resEl && $q('.vr-credits').classList.contains('is-doubled'));
  await sleep(900);
  ok('results3: notes recomputed after the double replace the stale "Noch 37 Credits"', !txt('.vr-notes').includes('Noch 37') && txt('.vr-notes').includes('Jetzt bezahlbar: Datenlink II') && head.querySelectorAll('.vr-note').length === 3);
  ok('results3: kept ×2 and the balance counted up', txt('.vr-cr-b') === '290' && txt('.vr-rw-b') === '1.530' && txt('.vr-rw-plus') === '+290', [txt('.vr-cr-b'), txt('.vr-rw-b'), txt('.vr-rw-plus')]);
  $q('.vr-results [data-act="restart"]').click();
  ok('results3: NOCHMAL still one tap', restarted === 1 && !ui.isOpen('results'));
  await sleep(240);
  ui.showResults({ ...SUMMARY_DEAD, daily: true, damageMult: 1.4 }, { reward: REWARD3_DAILY, onRestart() {}, noAds: true, doubleAvailable: true, onDouble() {} });
  ok('results3: daily score, rank, best, daily reward', txt('.vr-rd-score') === '21.450' && txt('.vr-rd-meta').includes('Platz 2') && txt('.vr-rd-meta').includes('24.310') && txt('.vr-rd-reward').includes('+150'));
  ok('results3: Werbefrei → VERDOPPELN without ad tag', !!$q('.vr-double') && !$q('.vr-double .vr-ad-tag'));
  ui.showResults(SUMMARY_DEAD, { reward: { ...REWARD3, adDouble: { available: false } }, onRestart() {}, onDouble() {} });
  ok('results3: not available → no VERDOPPELN', !$q('.vr-double'));
  // first death (§14.1): the 30 % rule right under the credits card – visible without scrolling
  // even with three header notes, VERDOPPELN and every stage-3 row
  ui.showResults(SUMMARY_DEAD, { reward: REWARD3, notes: REWARD3.notes, explainDeath: true, doubleAvailable: true, onDouble: () => true, onRestart() {} });
  await sleep(1000);
  const exBox = $q('.vr-explain');
  const exBottom = exBox ? exBox.getBoundingClientRect().bottom : Infinity;
  const resBottom = $q('.vr-res-body').getBoundingClientRect().bottom;
  ok('results3: first-death explanation visible without scrolling', exBottom <= resBottom + 0.5 && $q('.vr-res-body').scrollTop === 0, [Math.round(exBottom), Math.round(resBottom)]);
  const NB3 = String.fromCharCode(160);
  ok('results3: numbers stay with their unit ("100 %", "12 s", "37 Credits")', txt('.vr-explain').includes('100' + NB3 + '%') && txt('.vr-notes').includes('12' + NB3 + 's') && txt('.vr-notes').includes('37' + NB3 + 'Credits'));
  ui.hideResults();
  await sleep(240);

  // Level-up: GRATIS NEU MISCHEN ▶
  const ar = [];
  let resolveAd = null;
  const adOpts = {
    world,
    rerolls: 0,
    onReroll() {},
    adRerollsLeft: 2,
    onAdReroll: () => {
      ar.push('ad');
      return new Promise((r) => (resolveAd = r));
    },
    onPick: (i) => ar.push('pick' + i),
  };
  ui.showLevelUp(DECKS.levelup, adOpts);
  const adBtn = () => $q('.vr-levelup [data-act="adreroll"]');
  ok('levelup3: no rerolls → "GRATIS NEU MISCHEN" with ad tag', !!adBtn() && adBtn().textContent.includes('GRATIS NEU MISCHEN') && !!adBtn().querySelector('.vr-ad-tag') && !$q('.vr-levelup [data-act="reroll"]'));
  await sleep(500);
  tap(adBtn());
  ok('levelup3: tap → onAdReroll, button and cards wait', ar.join() === 'ad' && adBtn().classList.contains('is-busy'));
  tap(cards()[0]);
  await sleep(200);
  ok('levelup3: no pick while the ad runs', ar.join() === 'ad');
  ui.showLevelUp(DECKS.levelupAlt, { ...adOpts, adRerollsLeft: 1 });
  resolveAd(true);
  await sleep(50);
  ok('levelup3: new cards dealt, button ready again', cards()[0].textContent.includes('Schockwelle') && !adBtn().classList.contains('is-busy'));
  ui.showLevelUp(DECKS.levelupAlt, { ...adOpts, adRerollsLeft: 0 });
  ok('levelup3: none left → no button', !adBtn());
  ui.showLevelUp(DECKS.levelup, { ...adOpts, rerolls: 1, adRerollsLeft: 2 });
  ok('levelup3: a regular reroll comes first ("NEU MISCHEN (1)")', !adBtn() && $q('.vr-levelup [data-act="reroll"]').textContent.includes('NEU MISCHEN (1)'));
  ui.showLevelUp(DECKS.levelup, { ...adOpts, noAds: true });
  ok('levelup3: Werbefrei → no ad tag', !!adBtn() && !adBtn().querySelector('.vr-ad-tag'));
  ui.hideLevelUp();
  await sleep(260);

  // Shop: SKINS + PREMIUM
  showMenu3();
  profile.credits = 7000;
  const sh = [];
  const base = shopHandlers3();
  ui.showShop(shopModel3(), {
    ...base,
    onBuy(k, id) {
      sh.push(k + ':' + id);
      return base.onBuy(k, id);
    },
    onSelectSkin(id) {
      sh.push('skin=' + id);
      base.onSelectSkin(id);
    },
    onBuyProduct(id) {
      sh.push('product:' + id);
      return base.onBuyProduct(id);
    },
    tab: 'skins',
  });
  await sleep(230);
  ok('shop3: five tabs, SKINS open', document.querySelectorAll('.vr-shop .vr-tab').length === 5 && $q('.vr-shop .vr-tab.is-on').getAttribute('data-tab') === 'skins');
  const skinRow = (id) => $q(`.vr-shop .vr-srow[data-key="skin:${id}"]`);
  ok('shop3: swatch + source text ("Battle Pass Stufe 20"), selected state', !!skinRow('toxic').querySelector('.vr-swatch') && txt('.vr-shop .vr-srow[data-key="skin:toxic"] .vr-srow-src') === 'Battle Pass Stufe 20' && skinRow('default').classList.contains('is-active'));
  const sp = () => skinRow('sunset').querySelector('.vr-price');
  sp().click();
  await sleep(CONFIRM_MIN_MS + 50);
  sp() && sp().click();
  ok('shop3: shop skin bought with credits (arm → confirm) → onBuy(skin, sunset)', sh.join() === 'skin:sunset' && !!skinRow('sunset').querySelector('[data-skin="sunset"]') && txt('.vr-shop .vr-snack').includes('Abendrot'));
  skinRow('synth').querySelector('[data-skin]').click();
  ok('shop3: WÄHLEN → onSelectSkin, row active', sh.includes('skin=synth') && skinRow('synth').classList.contains('is-active'));
  key('ArrowRight', 'ArrowRight');
  ok('shop3: → PREMIUM with demo note, no red dot on real-money items', $q('.vr-shop .vr-tab.is-on').getAttribute('data-tab') === 'premium' && txt('.vr-shop-hint.is-demo').includes('Testkäufe') && !$q('.vr-shop .vr-tab[data-tab="premium"]').classList.contains('has-dot'));
  $q('.vr-shop [data-product="noads"]').click();
  ok('shop3: price tap → onBuyProduct(noads), waits', sh.includes('product:noads') && $q('.vr-shop [data-product="noads"]').classList.contains('is-busy'));
  await sleep(600);
  ok('shop3: owned → GEKAUFT + thanks', !$q('.vr-shop [data-product="noads"]') && txt('.vr-shop .vr-srow[data-key="product:noads"]').includes('GEKAUFT') && txt('.vr-shop .vr-snack').includes('Werbefrei'));
  {
    // the premium pass says which season it is for and how long it runs (static), the last-days
    // note only while it is not owned
    const sm = shopModel3();
    sm.premium = sm.premium.map((p) => (p.id === 'pass' ? { ...p, owned: false, validText: 'Saison 1 · noch 2 Tage', lateText: 'Gilt nur bis Saisonende – Saison 2 braucht einen neuen Pass.' } : p));
    ui.updateShop(sm);
    const passRow = () => $q('.vr-shop .vr-srow[data-key="product:pass"]');
    ok('shop3: pass row shows its season (clock line) and the last-days note', !!passRow() && txt('.vr-shop .vr-srow[data-key="product:pass"] .vr-srow-valid') === 'Saison 1 · noch 2 Tage' && !!passRow().querySelector('.vr-srow-valid .vr-icon') && txt('.vr-shop .vr-srow[data-key="product:pass"] .vr-srow-late').includes('Saison 2 braucht einen neuen Pass'), passRow() && passRow().textContent);
    sm.premium = sm.premium.map((p) => (p.id === 'pass' ? { ...p, owned: true } : p));
    ui.updateShop(sm);
    ok('shop3: an owned pass drops the last-days note', !!passRow() && !passRow().querySelector('.vr-srow-late') && !!passRow().querySelector('.vr-srow-valid'));
  }
  ui.hideShop();
  await sleep(240);

  // Settings: name, restore, no-ads line
  const names = [];
  ui.showSettings(SETTINGS, { ...settingsHandlers3(), onName: (n) => names.push(n), noAds: true });
  const nameIn = $q('.vr-settings .vr-name-in');
  ok('settings3: name field with the profile name', !!nameIn && nameIn.value === 'RUNNER-4821');
  nameIn.value = 'ab';
  nameIn.dispatchEvent(new Event('change', { bubbles: true }));
  ok('settings3: too short → reverted with a hint, no onName', names.length === 0 && nameIn.value === 'RUNNER-4821' && $q('.vr-name-hint').classList.contains('is-warn'));
  nameIn.value = '  Neon<b>Fox!!  ';
  nameIn.dispatchEvent(new Event('change', { bubbles: true }));
  ok('settings3: sanitised → onName("NeonbFox")', names.join() === 'NeonbFox' && nameIn.value === 'NeonbFox', names.slice());
  ok('settings3: no-ads line', txt('.vr-settings .vr-noads').includes('Werbefrei aktiv'));
  await sleep(230);
  $q('.vr-settings [data-act="restore"]').click();
  ok('settings3: Käufe wiederherstellen → busy, "wird geprüft"', $q('.vr-settings [data-act="restore"]').classList.contains('is-busy') && txt('.vr-restore-status').includes('geprüft'));
  await sleep(700);
  ok('settings3: restored products listed', txt('.vr-restore-status').includes('Wiederhergestellt') && txt('.vr-restore-status').includes('Werbefrei'), txt('.vr-restore-status'));
  ui.hideSettings();
  await sleep(220);

  // ui.back() over the hub screens, pause line m:ss
  ui.showCollection(collectionView3(), { onClose: () => calls.push('colClose') });
  ok('ui.back(): closes the collection', ui.back() === true && calls.includes('colClose') && !ui.isOpen('collection'));
  ui.hideMenu();
  await sleep(260);
  ui.showPause(SETTINGS, { onResume() {} });
  ok('pause: run time as m:ss', /^2:34/.test(txt('.vr-pause-run span')), txt('.vr-pause-run span'));
  ui.hidePause();
  await sleep(220);
}

// =============================================================================================
// Stage 4 (ARCHITECTURE §15): UI sounds, evolution banner, combo milestones, Vollbild row, pass theme,
// KERNBOOST (id overclock), daily chip.
//   ?screen=evolution (banner loop; &queue=1 with a boss banner cutting in) | levelup-evo (the
//           evolution card) | combo (&mile=0..6: one milestone) | settings4 (&fs=1) | pass-theme
//           (&repeat=0) | shop-overclock (&oc=open|locked|max) | hud-daily | pause-daily
//   window.__uiPreview.sfx() → the onSfx log [{ name, arg, t }]
// =============================================================================================

const EVO_IDS = ['plasma', 'drones', 'chain', 'wave', 'railgun', 'mines'];

/** What main.js sends on the evolve event: base weapon id + names + the evolution colour (CONFIG). */
function evoInfo(id) {
  const w = CONFIG.weapons[id];
  return { id, from: w.name, to: w.evolution.name, color: w.evolution.color };
}

function showEvolutionLoop() {
  let n = 0;
  const queue = params.get('queue') === '1';
  const next = () => {
    ui.showEvolution(evoInfo(EVO_IDS[n % EVO_IDS.length]));
    if (queue && n % 2 === 1) setTimeout(() => ui.showBossBanner('JÄGER', 1, 'Mini-Boss'), 700); // cuts in
    n++;
    setTimeout(next, queue ? 5200 : 2700);
  };
  setTimeout(next, 250);
}

/** The combo jumps across its milestones (24 → 25, 49 → 50, …) so every pop can be seen. */
function showComboLoop() {
  worldLive = false;
  const only = params.get('mile');
  const steps = only != null ? [COMBO_STEPS[Number(only) | 0] - 1, COMBO_STEPS[Number(only) | 0]] : COMBO_STEPS.flatMap((m) => [m - 1, m]);
  let i = 0;
  world.combo.count = 12;
  world.combo.timer = 2;
  world.combo.best = 0; // the HUD pops only new heights of the run: a best of 0 lets every lap pop again
  const tick = () => {
    world.combo.count = steps[i % steps.length];
    world.combo.timer = 2;
    world.kills += 1;
    i++;
    setTimeout(tick, i % 2 ? 420 : 1500);
  };
  setTimeout(tick, 200);
}
const COMBO_STEPS = [25, 50, 100, 200, 300, 500, 1000];

function settingsHandlers4(state) {
  const base = settingsHandlers3();
  return {
    ...base,
    fullscreen: state.fs,
    onSetting(key, value) {
      if (key !== 'fullscreen') return base.onSetting(key, value);
      // like main.js: request, then re-send the real state after fullscreenchange
      setTimeout(() => {
        state.fs = value;
        if (ui.isOpen('settings')) ui.showSettings(SETTINGS, settingsHandlers4(state));
      }, 120);
    },
  };
}

function showSettings4() {
  showMenu3();
  ui.showSettings(SETTINGS, settingsHandlers4({ fs: params.get('fs') === '1' }));
}

/** passView + the stage-4 season theme ({ index, name }) and the repeat flag. */
function passView4(repeat = params.get('repeat') !== '0') {
  // like meta/battlepass.passView: season 7 = theme 0 again (CONFIG.pass.themes), repeatText only then
  const themes = CONFIG.pass.themes || [{ name: 'Neonnacht' }, { name: 'Tiefsee' }];
  return {
    ...passView3(),
    season: repeat ? 7 : 2,
    theme: repeat ? { index: 0, name: themes[0].name } : { index: 1, name: themes[1].name },
    repeat,
    repeatText: repeat ? `Wiederholung – Skins, die du hast, werden zu +${CONFIG.cosmetics.duplicateCredits} Credits` : null,
  };
}

function openPass4() {
  ui.showPass(passView4(), {
    onClaim(tier, track) {
      const got = mockClaimPass(tier, track);
      ui.updatePass(passView4());
      return got;
    },
    onBuyPremium: () => mockPurchase('pass').then((r) => (ui.updatePass(passView4()), r)),
    onClose: refreshMenu3,
  });
}

let OC = { level: 12 };

/**
 * shopModel + overclock like meta/views (stage 4; 2.0: capped at CONFIG.shop.overclock.maxLevel, the row
 * shows the run's damage multiplier now → next): locked until every upgrade is at MAX. The mock run starts
 * at ×1,30 (Waffenkalibrierung at max, a runner without a damage bonus).
 */
function shopModel4(mode = params.get('oc') || 'open') {
  const m = shopModel3();
  const O = CONFIG.shop.overclock;
  const total = m.upgrades.length;
  const maxed = m.upgrades.filter((u) => u.cost === null).length;
  const mul = (level) => '×' + (1.3 + O.mods.pct.damage * level).toFixed(2).replace('.', ',');
  // meta/shop overclockCost
  const costOf = (level) => (level >= O.maxLevel ? null : Math.max(100, Math.round(((O.baseCost * O.growth ** level) / 100) * (1 + 1e-12)) * 100));
  const look = { id: 'overclock', name: O.name, desc: O.desc, icon: O.icon, color: O.color, maxLevel: O.maxLevel, upgradesMaxed: maxed, upgradesTotal: total };
  if (mode === 'locked') {
    m.overclock = { ...look, unlocked: false, level: 0, cost: costOf(0), affordable: false, totalText: `Schaden ${mul(0)}`, nextText: mul(1), needText: `Alle Upgrades auf Max: ${maxed}/${total}` };
  } else {
    const level = mode === 'max' ? O.maxLevel : OC.level;
    const cost = costOf(level);
    m.overclock = {
      ...look,
      unlocked: true,
      level,
      cost,
      costText: cost === null ? '' : fmtInt(cost),
      affordable: cost !== null && profile.credits >= cost,
      totalText: `Schaden ${mul(level)}`,
      nextText: cost === null ? null : mul(level + 1),
      needText: null,
    };
  }
  return m;
}

function shopHandlers4() {
  const base = shopHandlers3();
  return {
    ...base,
    onBuy(kind, id) {
      if (kind !== 'overclock') return base.onBuy(kind, id);
      const o = shopModel4().overclock;
      if (!o.unlocked || o.cost === null) return { ok: false, reason: 'max' };
      if (profile.credits < o.cost) return { ok: false, reason: 'credits', cost: o.cost };
      profile.credits -= o.cost;
      OC.level++;
      ui.updateShop(shopModel4());
      return { ok: true, cost: o.cost, level: OC.level };
    },
  };
}

function showShopOverclock() {
  showMenu3();
  profile.credits = 250000;
  ui.showShop(shopModel4(), { ...shopHandlers4(), tab: 'upgrades' });
  setTimeout(() => {
    const list = document.querySelector('.vr-shop-list');
    if (list) list.scrollTop = list.scrollHeight;
  }, 60);
}

let dailyScore = 0;
function showHudDaily(pause) {
  world.heat = 0;
  ui.hud.show();
  ui.hud.update(world);
  dailyScore = 12345;
  ui.hud.setDailyScore(dailyScore);
  // like main.js: at most twice a second
  setInterval(() => {
    if (!ui.isBlocking()) dailyScore += 15 + 2 * ((Math.random() * 4) | 0);
    ui.hud.setDailyScore(dailyScore);
  }, 500);
  if (pause) setTimeout(() => ui.showPause(SETTINGS, { ...pauseHandlers(), dailyBest: 24310 }), 80);
}

// --- stage 4 self-test --------------------------------------------------------------------------

async function selfTest4(ok, t) {
  const { sleep, tap, key, $q, txt, cards } = t;
  const tick = () => sleep(0); // sounds are delivered in a microtask after the handler
  const mark = () => SFX.length;
  const since = (m) => SFX.slice(m).map((s) => s.name);
  const names = (m) => since(m).join(',');
  // the interaction's own sound(s): a count-up it starts (wallet, reward) ticks separately afterwards
  const press = (m) => since(m).filter((n) => n !== 'count').join(',');
  for (const name of ['hidePause', 'hideResults', 'hideLevelUp', 'hidePortal', 'hideShop', 'hideSettings', 'hidePass', 'hideMenu']) ui[name]();
  await sleep(280);

  // --- onSfx: one sound per interaction, the semantic name instead of 'tap' -------------------
  P3 = freshP3();
  profile = freshProfile();
  profile.credits = 2000;
  let started = 0;
  const hs = {
    ...menuHandlers3(),
    onStart() {
      started++;
    },
    onShop: () => ui.showShop(shopModel4('locked'), { ...shopHandlers4(), tab: 'upgrades' }),
  };
  ui.showMenu(menuModel3(), hs);
  await sleep(280);
  let m = mark();
  ui.updateMenu(menuModel3());
  ui.showMenu(menuModel3(), hs);
  await tick();
  ok('sfx: programmatic menu updates are silent', names(m) === '', names(m));
  m = mark();
  $q('.vr-menu [data-act="next"]').click();
  await tick();
  ok('sfx: carousel › → exactly [tap]', names(m) === 'tap', names(m));
  $q('.vr-menu [data-act="prev"]').click();
  await tick();
  m = mark();
  $q('.vr-menu [data-zone="2"]').click();
  await tick();
  ok('sfx: locked zone → [error]', names(m) === 'error', names(m));
  m = mark();
  $q('.vr-menu [data-act="mining"]').click();
  await tick();
  ok('sfx: mining ABHOLEN → [claim] (the wallet then ticks while it counts up)', press(m) === 'claim', names(m));
  m = mark();
  $q('.vr-menu [data-hub="pass"]').click();
  await tick();
  ok('sfx: hub tile opens the pass → [open] (no second sound from the opened sheet)', names(m) === 'open' && ui.isOpen('pass'), names(m));
  await sleep(240);
  m = mark();
  const cell = $q('.vr-ps-cell.st-claimable');
  cell.click();
  await tick();
  ok('sfx: pass reward cell → [claim]', names(m) === 'claim', names(m));
  m = mark();
  const allBtn = $q('.vr-pass [data-act="all"]');
  if (allBtn) allBtn.click();
  await tick();
  ok('sfx: ALLE ABHOLEN → [claim]', !!allBtn && names(m) === 'claim', names(m));
  m = mark();
  key('Escape', 'Escape');
  await tick();
  ok('sfx: Escape closes the sheet → [close]', press(m) === 'close' && !ui.isOpen('pass'), names(m));
  await sleep(240);
  m = mark();
  $q('.vr-menu [data-act="shop"]').click();
  await tick();
  ok('sfx: SHOP → [open]', names(m) === 'open' && ui.isOpen('shop'), names(m));
  await sleep(240);
  const price = () => $q('.vr-shop .vr-price:not(.is-poor):not(.is-max)');
  const poor = () => $q('.vr-shop .vr-price.is-poor');
  m = mark();
  poor().click();
  await tick();
  ok('sfx: a price you cannot afford → [error]', names(m) === 'error', names(m));
  m = mark();
  const pk = price().getAttribute('data-buy');
  price().click();
  await tick();
  ok('sfx: first tap arms KAUFEN? → [tap]', names(m) === 'tap', names(m));
  m = mark();
  $q(`.vr-shop .vr-price[data-buy="${pk}"]`).click();
  await tick();
  ok('sfx: a double-tap only nudges → [tap], nothing bought', names(m) === 'tap', names(m));
  await sleep(CONFIRM_MIN_MS + 40);
  m = mark();
  $q(`.vr-shop .vr-price[data-buy="${pk}"]`).click();
  await tick();
  ok('sfx: confirmed purchase → exactly [buy]', names(m) === 'buy', names(m));
  m = mark();
  $q('.vr-shop [data-tab="characters"]').click();
  await tick();
  ok('sfx: shop tab → [tap]', names(m) === 'tap', names(m));
  m = mark();
  $q('.vr-shop [data-act="close"]').click();
  await tick();
  ok('sfx: ZURÜCK → [close]', names(m) === 'close' && !ui.isOpen('shop'), names(m));
  await sleep(240);

  // settings: switches 'toggle', Vollbild row (stage 4 §15.3)
  const fsCalls = [];
  const fsState = { fs: false };
  const sh4 = () => ({
    ...settingsHandlers4(fsState),
    onSetting(key, value) {
      fsCalls.push(key + '=' + value);
    },
  });
  ui.showSettings(SETTINGS, { ...settingsHandlers3() });
  ok('settings4: no fullscreen option → no Vollbild row', !$q('.vr-settings .vr-row[data-key="fullscreen"]'));
  ui.hideSettings();
  await sleep(220);
  ui.showSettings(SETTINGS, { ...sh4(), fullscreen: null });
  ok('settings4: fullscreen null → no Vollbild row', !$q('.vr-settings .vr-row[data-key="fullscreen"]'));
  ui.hideSettings();
  await sleep(220);
  ui.showSettings(SETTINGS, sh4());
  await sleep(230);
  const fsRow = () => $q('.vr-settings .vr-row[data-key="fullscreen"]');
  ok(
    'settings4: fullscreen false → "Vollbild" switch row after Vibration, off',
    !!fsRow() && fsRow().textContent.includes('Vollbild') && fsRow().getAttribute('aria-checked') === 'false' && fsRow().previousElementSibling.getAttribute('data-key') === 'vibration',
  );
  m = mark();
  fsRow().click();
  await tick();
  ok('settings4: tap → onSetting(fullscreen, true), row on at once, [toggle]', fsCalls.join() === 'fullscreen=true' && fsRow().getAttribute('aria-checked') === 'true' && names(m) === 'toggle', [fsCalls, names(m)]);
  ui.showSettings(SETTINGS, { ...sh4(), fullscreen: false }); // e.g. the request was refused
  ok('settings4: a re-send patches the row (refused → off again)', fsRow().getAttribute('aria-checked') === 'false');
  ui.showSettings(SETTINGS, { ...settingsHandlers3() });
  ok('settings4: a re-send without the key keeps the row', !!fsRow());
  ui.showSettings(SETTINGS, { ...sh4(), fullscreen: null });
  ok('settings4: a re-send with null removes the row', !fsRow());
  ui.showSettings(SETTINGS, { ...sh4(), fullscreen: true });
  ok('settings4: … and true brings it back (on)', !!fsRow() && fsRow().getAttribute('aria-checked') === 'true');
  m = mark();
  $q('.vr-settings .vr-row[data-key="music"]').click();
  await tick();
  ok('sfx: a settings switch → [toggle]', names(m) === 'toggle', names(m));
  $q('.vr-settings .vr-row[data-key="music"]').click();
  await tick();
  m = mark();
  ui.back();
  await tick();
  ok('sfx: ui.back() closes the settings → [close]', names(m) === 'close' && !ui.isOpen('settings'), names(m));
  await sleep(240);

  // „Rechtliches“ (§15.5): link rows only for full https: addresses (CONFIG.legal is empty in 1.0.0 –
  // the checks above saw no group), the ad consent row only with onPrivacyOptions
  const legal = () => $q('.vr-settings .vr-legal');
  const legalLinks = () => Array.from(document.querySelectorAll('.vr-settings .vr-legal a.vr-row-link'));
  const privacyCalls = [];
  ui.showSettings(SETTINGS, {
    ...settingsHandlers3(),
    privacyUrl: 'https://example.org/datenschutz',
    imprintUrl: 'http://example.org/impressum',
    onPrivacyOptions: () => privacyCalls.push(1),
  });
  await sleep(230);
  ok(
    'settings4: Rechtliches: https link row (new tab, noopener), an http address dropped, consent row',
    !!legal() && txt('.vr-settings .vr-legal .vr-set-label') === 'Rechtliches' && legalLinks().length === 1 && legalLinks()[0].textContent === 'Datenschutz' &&
      legalLinks()[0].getAttribute('href') === 'https://example.org/datenschutz' && legalLinks()[0].getAttribute('target') === '_blank' &&
      legalLinks()[0].getAttribute('rel') === 'noopener' && txt('.vr-settings [data-act="privacy"]') === 'Datenschutz-Einstellungen (Werbung)',
    legal() ? legal().textContent : null,
  );
  m = mark();
  $q('.vr-settings [data-act="privacy"]').click();
  await tick();
  ok('settings4: Datenschutz-Einstellungen (Werbung) → onPrivacyOptions, [tap]', privacyCalls.length === 1 && names(m) === 'tap' && ui.isOpen('settings'), names(m));
  ui.showSettings(SETTINGS, { ...settingsHandlers3(), privacyUrl: 'https://example.org/recht', imprintUrl: 'https://example.org/recht' });
  ok(
    'settings4: a re-send patches the group: one address → one row „Datenschutz & Impressum“, no consent row',
    legalLinks().length === 1 && legalLinks()[0].textContent === 'Datenschutz & Impressum' && !$q('.vr-settings [data-act="privacy"]'),
  );
  ui.showSettings(SETTINGS, { ...settingsHandlers3(), privacyUrl: 'javascript:alert(1)' });
  ok('settings4: nothing valid → no group', !legal());
  ui.hideSettings();
  await sleep(240);

  // daily SPIELEN → start; START → start + launch fade (≤ 200 ms, the callback at once)
  ui.showDaily(dailyModel3(), { onPlay() {}, onClose() {} });
  await sleep(300);
  m = mark();
  $q('.vr-dailys [data-act="play"]').click();
  await tick();
  ok('sfx: daily SPIELEN → [start]', names(m) === 'start', names(m));
  await sleep(240);
  m = mark();
  const st0 = started;
  key('Enter', 'Enter');
  ok('menu4: START calls onStart in the same task (the fade never delays the run)', started === st0 + 1);
  const menuEl = $q('.vr-menu');
  const cs = getComputedStyle(menuEl);
  const durMs = parseFloat(cs.animationDuration) * (cs.animationDuration.endsWith('ms') ? 1 : 1000);
  ok('menu4: launch fade ≤ 200 ms', menuEl.classList.contains('is-launch') && cs.animationName === 'vrFadeOut' && durMs > 0 && durMs <= 200, [cs.animationName, cs.animationDuration]);
  await tick();
  ok('sfx: START → exactly [start]', names(m) === 'start', names(m));
  await sleep(260);

  // missions: TAUSCHEN armed 'tap' → confirmed 'swap'
  ui.showMissions(missionsModel3(), { onSwap: (i) => (mockSwap(i), ui.updateMissions(missionsModel3()), true), onClose() {} });
  await sleep(260);
  const swapBtn = () => $q('.vr-missions .vr-price[data-buy^="swap:"]');
  m = mark();
  swapBtn().click();
  await tick();
  ok('sfx: TAUSCHEN arms → [tap]', names(m) === 'tap', names(m));
  await sleep(CONFIRM_MIN_MS + 40);
  m = mark();
  swapBtn().click();
  await tick();
  ok('sfx: confirmed swap → exactly [swap]', names(m) === 'swap', names(m));
  ui.hideMissions();
  await sleep(240);

  // login ABHOLEN → claim (+ count ticks while the reward counts up)
  P3 = freshP3();
  ui.showLogin(loginStatus3(), { onClaim: () => mockClaimLogin(), onClose() {} });
  await sleep(380);
  m = mark();
  $q('.vr-login [data-act="claim"]').click();
  await tick();
  ok('sfx: login ABHOLEN → [claim]', press(m) === 'claim', names(m));
  await sleep(760);
  const lc = SFX.slice(m).filter((s) => s.name === 'count');
  ok('sfx: the login reward counts up with count ticks', lc.length >= 3, lc.length);
  m = mark();
  $q('.vr-login [data-act="close"]').click();
  await tick();
  ok('sfx: WEITER → [close]', names(m) === 'close', names(m));
  await sleep(240);

  // level-up: pick → 'pick' once (at the tap, before the 150 ms confirm), reroll → 'reroll';
  // fly-in ≤ 350 ms in total, the 450 ms tap guard stays
  let picked = -1;
  ui.showLevelUp(DECKS.levelup, {
    onPick: (i) => (picked = i),
    rerolls: 1,
    onReroll() {
      ui.showLevelUp(DECKS.levelupAlt, { onPick: (i) => (picked = i), rerolls: 0, onReroll() {} });
    },
  });
  const slots = Array.from(document.querySelectorAll('.vr-levelup .vr-card-slot'));
  const ends = slots.map((s) => {
    const c = getComputedStyle(s);
    return (parseFloat(c.animationDelay) + parseFloat(c.animationDuration)) * 1000;
  });
  ok('levelup4: cards fly in staggered, all in within 350 ms', slots.length === 3 && Math.max(...ends) <= 350 && ends[0] < ends[1] && ends[1] < ends[2], ends.map(Math.round));
  ok('levelup4: only transform / opacity animated', getComputedStyle(slots[0]).animationName === 'vrCardIn');
  m = mark();
  tap(cards()[0]);
  await tick();
  ok('levelup4: a tap inside the guard is silent and picks nothing', names(m) === '' && picked === -1, names(m));
  await sleep(480);
  m = mark();
  tap($q('.vr-levelup [data-act="reroll"]'));
  await tick();
  ok('sfx: NEU MISCHEN → [reroll]', names(m) === 'reroll', names(m));
  await sleep(480);
  m = mark();
  tap(cards()[1]);
  await tick();
  ok('sfx: card pick → [pick] right at the tap', names(m) === 'pick' && picked === -1, names(m));
  await sleep(200);
  ok('sfx: … and no further sound when onPick fires', names(m) === 'pick' && picked === 1, [names(m), picked]);
  await sleep(260);

  // portal / revive decisions
  ui.showPortal(PORTAL_MODEL, { onExtract() {}, onContinue() {} });
  await sleep(480);
  m = mark();
  tap($q('.vr-portal [data-pick="continue"]'));
  await tick();
  ok('sfx: WEITERKÄMPFEN → [pick]', names(m) === 'pick', names(m));
  await sleep(260);
  ui.showRevive({ seconds: 5 }, { onAccept() {}, onDecline() {} });
  await sleep(600); // revive tap guard 550 ms
  m = mark();
  tap($q('.vr-revive [data-pick="decline"]'));
  await tick();
  ok('sfx: NEIN, DANKE → [close]', names(m) === 'close', names(m));
  await sleep(260);

  // pause: WEITER 'close', switch 'toggle', HUD pause button 'open'
  ui.hud.show();
  ui.hud.update(world);
  m = mark();
  $q('.vr-pause-btn').click();
  await tick();
  ok('sfx: HUD pause button → [open]', names(m) === 'open' && ui.isOpen('pause'), names(m));
  await sleep(230);
  m = mark();
  $q('.vr-pause .vr-row[data-key="sfx"]').click();
  await tick();
  ok('sfx: pause switch → [toggle]', names(m) === 'toggle', names(m));
  m = mark();
  $q('.vr-pause [data-act="resume"]').click();
  await tick();
  ok('sfx: WEITER → [close]', names(m) === 'close' && !ui.isOpen('pause'), names(m));
  await sleep(230);

  // pause in the daily: "Bestwert heute 23.456" (+ the run's points from the HUD chip)
  ui.hud.setDailyScore(12345);
  ui.showPause(SETTINGS, { onResume() {}, dailyBest: 23456 });
  ok('pause4: daily line "Bestwert heute 23.456" with the run\'s points', txt('.vr-pause-daily').includes('Bestwert heute 23.456') && txt('.vr-pause-daily').includes('12.345'), txt('.vr-pause-daily'));
  ui.hidePause();
  await sleep(220);
  ui.showPause(SETTINGS, { onResume() {} });
  ok('pause4: no dailyBest → no daily line', !$q('.vr-pause-daily'));
  ui.hidePause();
  await sleep(220);

  // --- HUD: daily chip under the timer ---------------------------------------------------------
  const chip = $q('.vr-dchip');
  ok('hud4: setDailyScore(12345) → "12.345" chip under the timer', !chip.hidden && txt('.vr-dchip b') === '12.345' && chip.getBoundingClientRect().top >= $q('.vr-timer').getBoundingClientRect().bottom - 1);
  const rowEl = $q('.vr-hud-row');
  const hpBox = $q('.vr-hpbox').getBoundingClientRect().width;
  const rowH = rowEl.getBoundingClientRect().height;
  const row2Top = $q('.vr-hud-row2').getBoundingClientRect().top;
  ui.hud.setDailyScore(99999);
  ok(
    'hud4: the chip never moves the HUD (score 12.345 → 99.999)',
    $q('.vr-hpbox').getBoundingClientRect().width === hpBox && rowEl.getBoundingClientRect().height === rowH && $q('.vr-hud-row2').getBoundingClientRect().top === row2Top,
  );
  ok('hud4: the chip stays inside the timer row', chip.getBoundingClientRect().bottom <= rowEl.getBoundingClientRect().bottom + 0.5);
  const mo = new MutationObserver(() => {});
  mo.observe(chip, { subtree: true, characterData: true, childList: true, attributes: true });
  ui.hud.setDailyScore(99999);
  ui.hud.setDailyScore({ score: 99999 });
  ok('hud4: the same score again → no DOM write (also as dailyScore() result)', mo.takeRecords().length === 0);
  mo.disconnect();
  ui.hud.setDailyScore(null);
  ok('hud4: setDailyScore(null) hides the chip', chip.hidden && !$q('.vr-hud').classList.contains('is-daily'));
  ui.hud.setDailyScore(500);
  ui.hud.hide();
  ui.hud.show();
  ok('hud4: a new run starts without the chip (main.js sets it again in the daily)', chip.hidden);

  // --- HUD: combo milestones -------------------------------------------------------------------
  // Only a new height of the run pops: setCombo() keeps world.combo.best like the sim does (the
  // run's best chain survives chain breaks and revives).
  const wc = { ...world, combo: { count: 20, timer: 2, best: 20 }, player: { ...world.player } };
  const setCombo = (count, timer = 2) => {
    wc.combo.count = count;
    wc.combo.timer = timer;
    if (count > wc.combo.best) wc.combo.best = count;
    ui.hud.update(wc);
  };
  ui.hud.update(wc);
  ui.hud.update(wc);
  m = mark();
  setCombo(24);
  await tick();
  ok('combo4: below 25 → no pop, no sound', names(m) === '' && !/pop-[ab]/.test($q('.vr-combo-pop').className));
  setCombo(25);
  await tick();
  ok('combo4: 25 → "SAUBER!" pops, onSfx(combo, 0)', txt('.vr-combo-pop') === 'SAUBER!' && /pop-[ab]/.test($q('.vr-combo-pop').className) && SFX.length === m + 1 && SFX[m].name === 'combo' && SFX[m].arg === 0, since(m));
  m = mark();
  setCombo(26);
  setCombo(40);
  await tick();
  ok('combo4: further kills → no more milestone sounds', names(m) === '', names(m));
  setCombo(140); // a chain-lightning frame jumps over 50 and 100
  await tick();
  ok('combo4: one frame crossing 50 and 100 → only "IM FLUSS!" (index 2), one sound', txt('.vr-combo-pop') === 'IM FLUSS!' && SFX.length === m + 1 && SFX[m].arg === 2 && $q('.vr-combo-pop').classList.contains('m2'), since(m));
  ok('combo4: the counter swells (subtle scale)', /mile-[ab]/.test($q('.vr-combo-inner').className));
  m = mark();
  const popCls = $q('.vr-combo-pop').className;
  setCombo(0, 0); // hurt: the chain breaks, the run's best stays 140
  const pulseCls = $q('.vr-combo-num').className;
  setCombo(30);
  const pulsed = $q('.vr-combo-num').className !== pulseCls;
  setCombo(130); // the new chain re-crosses ×50 and ×100 – still below the run's best
  await tick();
  ok('combo4: a new chain below the run best → counter pulse only, no pop/sound', names(m) === '' && pulsed && $q('.vr-combo-pop').className === popCls, names(m));
  ui.hud.hide();
  ui.hud.show(); // a revive shows the HUD again (its caches reset, the sim's best survives)
  setCombo(0, 0);
  setCombo(60);
  setCombo(139);
  await tick();
  ok('combo4: after a revive the words stay quiet below the run best', names(m) === '', names(m));
  setCombo(199); // beats the best (140), but no milestone lies in between: no sound
  await tick();
  ok('combo4: a new best without a milestone in between → no sound', names(m) === '', names(m));
  m = mark();
  for (const c of [200, 299, 300, 499, 500, 999, 1000]) {
    setCombo(c);
    await tick();
  }
  ok('combo4: new heights 200/300/500/1000 → indices 3, 4, 5, 6', SFX.slice(m).map((s) => s.arg).join() === '3,4,5,6' && txt('.vr-combo-pop') === 'LEGENDÄR!', since(m));
  const moC = new MutationObserver(() => {});
  moC.observe($q('.vr-hud'), { subtree: true, attributes: true, characterData: true, childList: true });
  for (let i = 0; i < 500; i++) ui.hud.update(wc);
  ok('combo4: unchanged combo → 0 DOM mutations', moC.takeRecords().length === 0);
  moC.disconnect();
  // a world without combo.best (an older mock) falls back to once per chain
  const wn = { ...world, combo: { count: 0, timer: 0 }, player: { ...world.player } };
  ui.hud.update(wn);
  m = mark();
  for (const [c, t] of [[24, 2], [25, 2], [0, 0], [24, 2], [25, 2]]) {
    wn.combo.count = c;
    wn.combo.timer = t;
    ui.hud.update(wn);
    await tick();
  }
  ok('combo4: without combo.best → each chain pops ×25 once', SFX.slice(m).map((s) => `${s.name}${s.arg}`).join() === 'combo0,combo0', since(m));

  // --- evolution banner ------------------------------------------------------------------------
  ui.showEvolution(evoInfo('plasma'));
  const evo = $q('.vr-evoban');
  ok(
    'evo4: "EVOLUTION!" with both names and both icons',
    !!evo && txt('.vr-evoban-title').includes('EVOLUTION!') && txt('.vr-evoban-side.is-from') === 'Plasma-Bolzen' && txt('.vr-evoban-side.is-to') === CONFIG.weapons.plasma.evolution.name &&
      !!evo.querySelector('.is-from svg.i-plasma') && !!evo.querySelector('.is-to svg.i-plasmaStorm'),
  );
  ok('evo4: non-blocking, no pointer events, gold accent', !ui.isBlocking() && getComputedStyle(evo).pointerEvents === 'none' && uiRoot.classList.contains('vr-banner-on'));
  ui.showEvolution({ id: 'droneHalo' }); // the evolution id works too
  ok('evo4: a second evolution waits (one banner at a time)', document.querySelectorAll('.vr-evoban, .vr-bossban').length === 1);
  ui.showBossBanner('JÄGER', 1, 'Mini-Boss');
  ok('evo4: an arriving boss banner cuts the evolution short (quick fade, no overlap)', $q('.vr-evoban').classList.contains('is-cut') && !$q('.vr-bossban'));
  await sleep(200);
  ok('evo4: … then the boss warning shows alone', !!$q('.vr-bossban') && !$q('.vr-evoban'));
  ui.showLevelUp(DECKS.evolution, { onPick() {} });
  await sleep(2250);
  ok('evo4: queued evolutions wait while a blocking screen is open', !$q('.vr-bossban') && !$q('.vr-evoban'));
  ui.hideLevelUp();
  await sleep(30);
  ok('evo4: … and come after it closes (cut one first, plasma)', !!$q('.vr-evoban') && txt('.vr-evoban-side.is-from') === 'Plasma-Bolzen' && document.querySelectorAll('.vr-evoban, .vr-bossban').length === 1);
  ui.showLevelUp(DECKS.levelup, { onPick() {} });
  ok('evo4: a level-up opening mid-banner pauses it', $q('.vr-evoban').classList.contains('is-paused'));
  await sleep(600);
  ui.hideLevelUp();
  ok('evo4: … and it resumes afterwards', !!$q('.vr-evoban') && !$q('.vr-evoban').classList.contains('is-paused'));
  await sleep(1700); // QUEUED_MS: the next (drones) one follows
  ok('evo4: the queue plays in order (Drohnen-Orbit next)', txt('.vr-evoban-side.is-from') === 'Drohnen-Orbit', txt('.vr-evoban-side.is-from'));
  ui.showResults(SUMMARY_DEAD, { onRestart() {} });
  ok('evo4: the results clear every banner', !$q('.vr-evoban') && !uiRoot.classList.contains('vr-banner-on'));
  ui.hideResults();
  await sleep(240);

  // --- results: count ticks, staggered rows with their sounds, NOCHMAL -------------------------
  m = mark();
  ui.showResults(SUMMARY_DEAD, { reward: REWARD3, notes: [], onRestart() {}, onMenu() {} });
  await tick();
  ok('results4: showing the results is silent', names(m) === '', names(m));
  const rows = Array.from(document.querySelectorAll('.vr-prog .vr-pg'));
  const delays = rows.map((r) => parseFloat(getComputedStyle(r).animationDelay) * 1000);
  ok('results4: reward rows enter one after another (≥ 250 ms apart)', rows.length >= 3 && delays.every((d, i) => i === 0 || d - delays[i - 1] >= 250), delays);
  await sleep(2600);
  const res = SFX.slice(m);
  const counts = res.filter((s) => s.name === 'count');
  const gaps = counts.slice(1).map((s, i) => s.t - counts[i].t);
  ok('results4: the count-up ticks (≤ ~15 per second)', counts.length >= 8 && gaps.every((g) => g >= 60), [counts.length, Math.round(Math.min(...gaps))]);
  ok('results4: count ticks rise in pitch (arg = progress 0..1)', counts.every((s, i) => i === 0 || s.arg >= counts[i - 1].arg) && counts[counts.length - 1].arg <= 1);
  const rowSounds = res.filter((s) => s.name !== 'count');
  ok('results4: row sounds in order: tierUp, mission, achievement', rowSounds.map((s) => s.name).join() === 'tierUp,mission,achievement', rowSounds.map((s) => s.name));
  const rg = rowSounds.slice(1).map((s, i) => s.t - rowSounds[i].t);
  ok('results4: at most one row sound per 250 ms', rg.every((g) => g >= 240), rg.map(Math.round));
  const again = $q('.vr-results [data-act="restart"]');
  const r = again.getBoundingClientRect();
  ok('results4: NOCHMAL in the thumb zone', r.bottom >= innerHeight * 0.75 && r.height >= 48, [Math.round(r.top), Math.round(r.bottom), innerHeight]);
  m = mark();
  again.click();
  await tick();
  ok('sfx: NOCHMAL → [start]', names(m) === 'start', names(m));
  // leaving early cancels the rows that have not played yet
  ui.showResults(SUMMARY_DEAD, { reward: REWARD3, notes: [], onRestart() {} });
  await sleep(560);
  m = mark();
  key('Enter', 'Enter');
  await sleep(1500);
  ok('results4: NOCHMAL right away (after the 520 ms guard) – no row sounds afterwards', names(m) === 'start', names(m));

  // --- pass: theme header + honest repeat note ---------------------------------------------------
  ui.showPass(passView4(false), { onClaim() {}, onClose() {} });
  await sleep(20);
  ok('pass4: header names the season theme', txt('.vr-pass .vr-ps-theme').includes('Saison 2') && txt('.vr-pass .vr-ps-theme').includes(passView4(false).theme.name), txt('.vr-pass .vr-ps-theme'));
  ok('pass4: no repeat note on a new theme', !$q('.vr-pass .vr-ps-repeat'));
  ui.updatePass(passView4(true));
  ok(
    'pass4: a repeated theme says it honestly (+300 Credits)',
    txt('.vr-pass .vr-ps-repeat') === 'Wiederholung – Skins, die du hast, werden zu +' + fmtInt(CONFIG.cosmetics.duplicateCredits) + ' Credits' && txt('.vr-pass .vr-ps-theme').includes(passView4(true).theme.name),
    txt('.vr-pass .vr-ps-repeat'),
  );
  ui.updatePass({ ...passView4(true), theme: null, repeat: false });
  ok('pass4: no theme in the view → no header line', !$q('.vr-pass .vr-ps-theme') && !$q('.vr-pass .vr-sheet-sub'));
  ui.hidePass();
  await sleep(240);

  // --- shop: KERNBOOST (id overclock) ------------------------------------------------------------
  profile.credits = 250000;
  OC = { level: 12 };
  const ocCalls = [];
  const shop4 = (mode) => ({
    ...shopHandlers4(),
    onBuy(kind, id) {
      ocCalls.push(id === undefined ? kind : kind + ':' + id);
      return shopHandlers4().onBuy(kind, id);
    },
    tab: 'upgrades',
    _mode: mode,
  });
  ui.showShop({ ...shopModel4('open'), overclock: undefined }, shop4());
  ok('shop4: no overclock in the model → no card', !$q('.vr-shop .vr-oc'));
  ui.hideShop();
  await sleep(240);
  ui.showShop(shopModel4('locked'), shop4());
  const oc = () => $q('.vr-shop .vr-oc');
  ok(
    'shop4: locked card at the end: goal with progress bar, no price',
    !!oc() && oc() === $q('.vr-shop-list').lastElementChild && oc().classList.contains('is-locked') && txt('.vr-oc-need').includes('Alle Upgrades auf Max') && !!oc().querySelector('.vr-oc-bar b') && !oc().querySelector('.vr-price') && !!oc().querySelector('svg.i-turbo'),
  );
  ui.hideShop();
  await sleep(240);
  ui.showShop(shopModel4('open'), shop4());
  await sleep(220);
  ok(
    'shop4: unlocked: KERNBOOST, level, damage multiplier now → next, price button',
    txt('.vr-oc .vr-srow-name') === 'KERNBOOST' && txt('.vr-oc-lv') === '12' && txt('.vr-oc-total').includes('×1,54') && txt('.vr-oc-total').includes('×1,56') && !!oc().querySelector('.vr-price[data-buy="overclock:overclock"]'),
    txt('.vr-oc'),
  );
  ok('shop4: the UPGRADES tab shows the dot while it is affordable', $q('.vr-shop [data-tab="upgrades"]').classList.contains('has-dot'));
  const ocPrice = () => $q('.vr-oc .vr-price');
  m = mark();
  ocPrice().click();
  await tick();
  ok('shop4: first tap arms (KAUFEN?) → [tap], nothing bought', ocPrice().classList.contains('is-armed') && ocCalls.length === 0 && names(m) === 'tap');
  await sleep(CONFIRM_MIN_MS + 40);
  m = mark();
  ocPrice().click();
  await tick();
  ok('shop4: confirm → onBuy("overclock"), level 13, flash + snack, [buy]', ocCalls.join() === 'overclock' && txt('.vr-oc-lv') === '13' && oc().classList.contains('is-bought') && txt('.vr-shop .vr-snack').includes('Stufe 13') && names(m) === 'buy', [ocCalls, txt('.vr-oc-lv'), names(m)]);
  const moS = new MutationObserver(() => {});
  moS.observe($q('.vr-shop-list'), { subtree: true, childList: true, attributes: true, characterData: true });
  ui.updateShop(shopModel4('open'));
  ok('shop4: an unchanged model → 0 DOM mutations', moS.takeRecords().length === 0);
  moS.disconnect();
  profile.credits = 10;
  ui.updateShop(shopModel4('open'));
  m = mark();
  ocPrice().click();
  await tick();
  ok('shop4: too expensive → "Fehlen …" + [error]', ocPrice().classList.contains('is-miss') && txt('.vr-oc .vr-price-miss').startsWith('Fehlen') && names(m) === 'error', names(m));
  ui.updateShop(shopModel4('max'));
  ok('shop4: at maxLevel → MAX badge', !!$q('.vr-oc .vr-price.is-max') && txt('.vr-oc-lv') === String(CONFIG.shop.overclock.maxLevel));
  ui.hideShop();
  await sleep(240);

  // --- hub labels: ≥ 11 px from 700 px height (10.5 px below), nothing clipped --------------------
  ui.showMenu(menuModel3(), menuHandlers3());
  await sleep(320);
  const labels = Array.from(document.querySelectorAll('.vr-menu .vr-hub-label'));
  const minPx = innerHeight >= 700 ? 11 : innerWidth >= 360 ? 10.5 : 10;
  const sizes = labels.map((l) => parseFloat(getComputedStyle(l).fontSize));
  ok(`hub4: labels ≥ ${minPx} px at ${innerWidth}×${innerHeight}`, labels.length === 5 && sizes.every((s) => s >= minPx), sizes);
  ok('hub4: no label clipped', labels.every((l) => l.scrollWidth <= l.clientWidth + 0.5), labels.map((l) => `${l.textContent}:${l.scrollWidth}/${l.clientWidth}`));
  ui.hideMenu();
  await sleep(260);

  // --- season toast: „Saison <Thema>“ (main.js announceSeason) fits one epic line for every theme,
  // at this width and at 320 px, with the default font stack ---------------------------------------
  const themes = Array.isArray(CONFIG.pass && CONFIG.pass.themes) ? CONFIG.pass.themes : [];
  const toastBox = $q('.vr-toasts');
  const fits = [];
  for (const width of [0, 320]) {
    if (width && toastBox) {
      toastBox.style.right = 'auto';
      toastBox.style.width = width + 'px';
    }
    for (const th of themes) {
      const name = String(th.name);
      const text = name.length <= 13 ? `Saison ${name}` : name; // like main.js announceSeason
      const dismiss = ui.toast(text, 'epic', { icon: 'pass' });
      const sp = toastBox && toastBox.lastElementChild ? toastBox.lastElementChild.querySelector('.vr-toast-in span') : null;
      fits.push({ width: width || innerWidth, text, fit: !!sp && sp.clientWidth > 0 && sp.scrollWidth <= sp.clientWidth + 0.5, sw: sp ? sp.scrollWidth : 0, cw: sp ? sp.clientWidth : 0 });
      dismiss();
    }
  }
  if (toastBox) {
    toastBox.style.right = '';
    toastBox.style.width = '';
  }
  ok(`toast4: „Saison <Thema>“ fits one line for all ${themes.length} themes (${innerWidth} and 320 px)`, themes.length === 6 && fits.every((f) => f.fit), fits.filter((f) => !f.fit));
  await sleep(300);
}

window.__uiPreview3 = { P3: () => P3, menuModel3, dailyModel3, missionsModel3, loginStatus3, collectionView3, achievementsView3, passView3, shopModel3 };

window.__uiPreview = { ui, world, check, showDeck, showResults, selfTest, sfx: () => SFX.slice(), evoInfo };

// --- boot -------------------------------------------------------------------------------------

drawBackdrop();
window.addEventListener('resize', drawBackdrop);
document.querySelectorAll('[data-pv]').forEach((b) =>
  b.addEventListener('click', () => {
    const s = b.getAttribute('data-pv');
    ui.hidePause();
    ui.hideResults();
    ui.hideLevelUp();
    if (s === 'levelup') showDeck(s);
    else if (s === 'evolution') ui.showEvolution(evoInfo(EVO_IDS[(Math.random() * EVO_IDS.length) | 0]));
    else if (s === 'results') showResults('dead');
    else if (s === 'pause') ui.showPause(SETTINGS, pauseHandlers());
    else if (s === 'toast') ui.toast('HEAT +1', 'warn', { icon: 'heat' });
    else if (s === 'menu') {
      ui.hidePortal();
      ui.hideShop();
      ui.hideSettings();
      showMenu();
    } else if (s === 'portal') {
      ui.hideMenu();
      showPortal(false);
    } else if (s === 'boss') ui.showBossBanner('OVERSEER', 2, 'Zonen-Boss · Neon-Distrikt');
    else if (s === 'menu3') {
      for (const n of ['hidePortal', 'hideShop', 'hideSettings', 'hidePass', 'hideDaily', 'hideMissions', 'hideCollection', 'hideAchievements', 'hideLogin', 'hideOffer', 'hideRevive']) ui[n]();
      showMenu3();
    } else if (s === 'pass') {
      showMenu3();
      openPass3();
    } else if (s === 'revive') {
      ui.hideMenu();
      showRevive3();
    } else if (s === 'results3') showResults3();
  }),
);

switch (screen) {
  case '':
    showIndex();
    break;
  case 'icons':
    showIcons();
    break;
  case 'results':
    showResults(params.get('outcome') === 'extracted' ? 'extracted' : 'dead');
    break;
  case 'results-extracted':
  case 'results-dead':
    showResults2(screen === 'results-extracted' ? 'extracted' : 'dead');
    break;
  case 'menu':
    showMenu();
    break;
  case 'shop':
    showMenu();
    ui.showShop(shopModel(), { ...shopHandlers(), tab: params.get('tab') || undefined });
    break;
  case 'settings':
    showMenu();
    ui.showSettings(SETTINGS, settingsHandlers());
    break;
  case 'menu3':
    showMenu3();
    break;
  case 'daily':
    showMenu3();
    openDaily3();
    break;
  case 'missions':
    showMenu3();
    openMissions3();
    break;
  case 'login':
    showMenu3();
    openLogin3();
    break;
  case 'collection':
    showMenu3();
    ui.showCollection(collectionView3(), { onClose: refreshMenu3 });
    break;
  case 'achievements':
    showMenu3();
    ui.showAchievements(achievementsView3(), { onClose: refreshMenu3 });
    break;
  case 'pass':
    showMenu3();
    openPass3();
    break;
  case 'offer':
    showMenu3();
    openOffer3();
    break;
  case 'shop-skins':
  case 'shop-premium':
    showMenu3();
    ui.showShop(shopModel3(), { ...shopHandlers3(), tab: screen === 'shop-skins' ? 'skins' : 'premium' });
    break;
  case 'settings3':
    showMenu3();
    ui.showSettings(SETTINGS, settingsHandlers3());
    break;
  case 'results-stage3':
    showResults3();
    break;
  // stage 4
  case 'settings4':
    showSettings4();
    break;
  case 'pass-theme':
    showMenu3();
    openPass4();
    break;
  case 'shop-overclock':
    showShopOverclock();
    break;
  case 'selftest':
    worldLive = false; // deterministic HUD values for the mutation checks
    break;
  default: {
    ui.hud.show();
    ui.hud.update(world);
    requestAnimationFrame(frame);
    if (screen === 'levelup' || screen === 'levelup-evo') {
      setTimeout(() => showDeck(screen === 'levelup-evo' ? 'evolution' : 'levelup'), 60);
    } else if (screen === 'evolution') {
      showEvolutionLoop();
    } else if (screen === 'combo') {
      showComboLoop();
    } else if (screen === 'hud-daily' || screen === 'pause-daily') {
      showHudDaily(screen === 'pause-daily');
    } else if (screen === 'levelup-chest') {
      setTimeout(showChest, 60);
    } else if (screen === 'levelup-adreroll') {
      setTimeout(() => showAdReroll(2), 60);
    } else if (screen === 'revive') {
      setTimeout(showRevive3, 60);
    } else if (screen === 'portal' || screen === 'portal-final') {
      setTimeout(() => showPortal(screen === 'portal-final'), 60);
    } else if (screen === 'boss') {
      setTimeout(showBossLoop, 300);
    } else if (screen === 'pause') {
      ui.showPause(SETTINGS, pauseHandlers());
    } else if (screen === 'hint') {
      ui.showHint('move', 'Finger ziehen zum Steuern', { kind: 'drag' });
      ui.showHint('portal', 'Portal offen – hinein, um Credits zu sichern', { kind: 'arrow', dir: 'up', pos: 'top', icon: 'portal' });
    } else if (screen === 'toast') {
      const long = { duration: 600000 };
      ui.toast('Combo ×25!', 'info', { ...long, icon: 'combo' });
      setTimeout(() => ui.toast('Neue Waffe: Blitzkette', 'good', { ...long, icon: 'chain' }), 150);
      setTimeout(() => ui.toast('HEAT +1 – mehr Gegner, mehr Beute', 'warn', { ...long, icon: 'heat' }), 300);
      setTimeout(() => ui.toast('Evolution: Plasma-Sturm', 'epic', { ...long, icon: 'plasmaStorm' }), 450);
    }
  }
}
