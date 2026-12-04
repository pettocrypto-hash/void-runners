// Glow sprite cache for the neon look.
//
// Every shape is rendered ONCE into an offscreen canvas – shadowBlur is used only here, while
// building – then copied into a shared atlas page (shelf packing), so consecutive drawImage
// calls use the same texture and the GPU can batch them. Per frame sprites are drawn with
// drawImage under setTransform (no save/restore). Lookups are nested Maps (category →
// shape/kind → color → size in device px), so a lookup never builds a string. reset(dpr)
// flushes everything (resize / DPR change); sprites are then rebuilt lazily with the new pixel
// sizes. Callers pass sizes through quantize().
//
// Sprite: { img, sx, sy, w, h, ax, ay } – source rect (sx, sy, w, h) inside img (an atlas page
// or a standalone canvas), (ax, ay) is the anchor (shape centre) within that rect. Draw with
//   ctx.drawImage(s.img, s.sx, s.sy, s.w, s.h, -s.ax, -s.ay, s.w, s.h)   // natural size
//   ctx.drawImage(s.img, s.sx, s.sy, s.w, s.h, -0.5, -0.5, 1, 1)         // unit quad, scale via transform
// Shapes point along +x at angle 0 (rotate with the entity angle).

import { TAU } from '../core/math.js';

// ---------------------------------------------------------------------------------------------
// Colour helpers (build time only – they allocate strings)

const rgbCache = new Map();
let probeCtx = null;

function parseRgb(color) {
  if (typeof color !== 'string' || color.length === 0) return [255, 255, 255];
  let s = color.trim();
  let m = /^#([0-9a-f]{3,8})$/i.exec(s);
  if (!m) {
    if (!probeCtx) probeCtx = document.createElement('canvas').getContext('2d');
    probeCtx.fillStyle = '#ffffff';
    probeCtx.fillStyle = s;
    s = String(probeCtx.fillStyle);
    m = /^#([0-9a-f]{6})$/i.exec(s);
    if (!m) {
      const r = /rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/i.exec(s);
      return r ? [Math.round(+r[1]), Math.round(+r[2]), Math.round(+r[3])] : [255, 255, 255];
    }
  }
  let h = m[1];
  if (h.length === 3 || h.length === 4) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

/** [r, g, b] (0..255) for any CSS colour; cached. */
export function toRgb(color) {
  let v = rgbCache.get(color);
  if (!v) {
    v = parseRgb(color);
    rgbCache.set(color, v);
  }
  return v;
}

/** 'rgba(r,g,b,a)' string – build time only. */
export function rgba(color, a) {
  const c = toRgb(color);
  return `rgba(${c[0]},${c[1]},${c[2]},${a})`;
}

const hex2 = (v) => {
  const n = v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
  return (n < 16 ? '0' : '') + n.toString(16);
};

/** Linear mix of two CSS colours → '#rrggbb'. */
export function mixColor(a, b, t) {
  const ca = toRgb(a);
  const cb = toRgb(b);
  return `#${hex2(ca[0] + (cb[0] - ca[0]) * t)}${hex2(ca[1] + (cb[1] - ca[1]) * t)}${hex2(ca[2] + (cb[2] - ca[2]) * t)}`;
}

/** Integer sprite size key in device px (min 2). */
export function quantize(px) {
  return px < 2 ? 2 : (px + 0.5) | 0;
}

// ---------------------------------------------------------------------------------------------
// Shapes (unit radius, pointing +x)

function regular(n, r, rot) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const a = rot + (i * TAU) / n;
    out.push(Math.cos(a) * r, Math.sin(a) * r);
  }
  return out;
}

/**
 * 2.0 QA: TEMPEST's body – n lightning arms, each with a jagged double tip (a bolt's kink) and a deep
 * valley before the next arm; the angles only grow, so the outline never crosses itself.
 */
function tempestPoints(n) {
  const out = [];
  const step = TAU / n;
  const arm = [
    [-0.2, 0.56], // valley before the arm
    [0, 1.2], // the tip
    [0.14, 0.82], // the kink
    [0.27, 1.0], // the second, shorter tip
    [0.5, 0.6],
  ];
  for (let k = 0; k < n; k++) {
    for (const [da, r] of arm) {
      const a = k * step + da;
      out.push(Math.cos(a) * r, Math.sin(a) * r);
    }
  }
  return out;
}

function starPoints(n, ro, ri, rot) {
  const out = [];
  for (let i = 0; i < n * 2; i++) {
    const a = rot + (i * Math.PI) / n;
    const r = i % 2 === 0 ? ro : ri;
    out.push(Math.cos(a) * r, Math.sin(a) * r);
  }
  return out;
}

const CROSS_HALF = 0.27;
const POLYS = {
  tri: [1.18, 0, -0.7, 0.94, -0.7, -0.94],
  square: [0.84, 0.84, -0.84, 0.84, -0.84, -0.84, 0.84, -0.84],
  arrow: [1.22, 0, -0.85, 0.9, -0.36, 0, -0.85, -0.9],
  hex: regular(6, 1.04, 0),
  diamond: [1.22, 0, 0, 0.8, -1.22, 0, 0, -0.8],
  star: starPoints(5, 1.2, 0.52, 0),
  boss: starPoints(9, 1.08, 0.8, 0),
  // 2.0 QA: the 2.0 bosses get bodies of their own – TEMPEST a spinning lightning pinwheel, PHALANX a
  // shield wall: a flat armoured front along its heading (the shield arc sits before it), rear spurs
  tempest: tempestPoints(6),
  bulwark: [1.0, -0.78, 1.0, 0.78, 0.35, 1.0, -0.45, 0.72, -0.95, 0.9, -0.7, 0.3, -1.0, 0, -0.7, -0.3, -0.95, -0.9, -0.45, -0.72, 0.35, -1.0],
  // 2.0: FUNKE – a four-point spark; WEBER – a swept double chevron (points along +x)
  spark: starPoints(4, 1.3, 0.36, 0),
  weaver: [1.2, 0, -0.35, 0.95, -0.95, 0.95, -0.25, 0, -0.95, -0.95, -0.35, -0.95],
  ship: [1.38, 0, -0.9, 0.9, -0.42, 0, -0.9, -0.9],
  gem: [0, -1.32, 0.86, 0, 0, 1.32, -0.86, 0],
  coin: regular(6, 1, Math.PI / 6),
  drone: [1.15, 0, 0, 0.72, -1.15, 0, 0, -0.72],
  chest: [0.98, 0.74, -0.98, 0.74, -0.98, -0.74, 0.98, -0.74],
  cross: [
    -CROSS_HALF, -1, CROSS_HALF, -1, CROSS_HALF, -CROSS_HALF, 1, -CROSS_HALF, 1, CROSS_HALF,
    CROSS_HALF, CROSS_HALF, CROSS_HALF, 1, -CROSS_HALF, 1, -CROSS_HALF, CROSS_HALF, -1, CROSS_HALF,
    -1, -CROSS_HALF, -CROSS_HALF, -CROSS_HALF,
  ],
};

const EXTENT = {};
for (const k in POLYS) {
  const p = POLYS[k];
  let m = 0;
  for (let i = 0; i < p.length; i += 2) m = Math.max(m, Math.hypot(p[i], p[i + 1]));
  EXTENT[k] = m;
}

function trace(c, shape, r, offX = 0, offY = 0) {
  const p = POLYS[shape];
  c.beginPath();
  if (!p) {
    c.arc(offX, offY, r, 0, TAU);
    return;
  }
  c.moveTo(offX + p[0] * r, offY + p[1] * r);
  for (let i = 2; i < p.length; i += 2) c.lineTo(offX + p[i] * r, offY + p[i + 1] * r);
  c.closePath();
}

/**
 * 2.0.4: the player hull's outline at size px, the one sprites.ship draws (+x = nose) – the renderer
 * clips Starter-Chrom's glints and Hologramm's scanlines to it (as a path under the hull's transform).
 */
export function traceShipHull(c, size) {
  trace(c, 'ship', size);
}

function newCanvas(w, h) {
  const cv = document.createElement('canvas');
  cv.width = Math.max(1, Math.ceil(w));
  cv.height = Math.max(1, Math.ceil(h));
  return cv;
}

// Builders return a standalone sprite; the cache packs it into an atlas page afterwards.
function sprite(cv, ax, ay) {
  return { img: cv, sx: 0, sy: 0, w: cv.width, h: cv.height, ax, ay };
}

const PAGE_SIZE = 1024; // atlas page edge in device px
const PAGE_PAD = 2; // transparent gap between cells (no bleeding when scaled)

function noShadow(c) {
  c.shadowBlur = 0;
  c.shadowColor = 'rgba(0,0,0,0)';
}

const NUMBER_GLYPHS = '0123456789+';
const FONT_STACK = "system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif";

// ---------------------------------------------------------------------------------------------

export function createSprites() {
  let dpr = 1;
  let version = 0;

  // --- atlas pages (shelf packing) -------------------------------------------------------------
  let page = null;
  let pageCtx = null;
  let cellX = 0;
  let cellY = 0;
  let shelfH = 0;
  let pageCount = 0;
  let standaloneBytes = 0; // 2.0 Phase 8: sprites too big for a page (bytes of their canvases)

  function newPage() {
    page = newCanvas(PAGE_SIZE, PAGE_SIZE);
    pageCtx = page.getContext('2d');
    cellX = PAGE_PAD;
    cellY = PAGE_PAD;
    shelfH = 0;
    pageCount++;
  }

  /** Reserves a w × h cell; returns false when the sprite is too big for a page. */
  function reserve(w, h) {
    if (w > PAGE_SIZE / 2 || h > PAGE_SIZE / 2) return false;
    if (page === null) newPage();
    if (cellX + w + PAGE_PAD > PAGE_SIZE) {
      cellX = PAGE_PAD;
      cellY += shelfH + PAGE_PAD;
      shelfH = 0;
    }
    if (cellY + h + PAGE_PAD > PAGE_SIZE) newPage();
    return true;
  }

  /** Copies a freshly built standalone sprite into the current atlas page (build time only). */
  function pack(s) {
    if (!reserve(s.w, s.h)) {
      standaloneBytes += s.w * s.h * 4;
      return s; // large sprites (bosses at high DPR) stay standalone
    }
    pageCtx.drawImage(s.img, s.sx, s.sy, s.w, s.h, cellX, cellY, s.w, s.h);
    s.img = page;
    s.sx = cellX;
    s.sy = cellY;
    cellX += s.w + PAGE_PAD;
    if (s.h > shelfH) shelfH = s.h;
    return s;
  }

  // Nested-map lookups without string building; new sprites are packed once.
  function get2(root, a, b, build) {
    let m = root.get(a);
    if (!m) {
      m = new Map();
      root.set(a, m);
    }
    let s = m.get(b);
    if (!s) {
      s = pack(build(a, b));
      m.set(b, s);
    }
    return s;
  }

  function get3(root, a, b, size, build) {
    let m1 = root.get(a);
    if (!m1) {
      m1 = new Map();
      root.set(a, m1);
    }
    let m2 = m1.get(b);
    if (!m2) {
      m2 = new Map();
      m1.set(b, m2);
    }
    let s = m2.get(size);
    if (!s) {
      s = pack(build(a, b, size));
      m2.set(size, s);
    }
    return s;
  }

  const enemyMap = new Map();
  const flashMap = new Map();
  const eliteMap = new Map();
  const shipMap = new Map();
  const droneMap = new Map();
  const projMap = new Map();
  const ebulletMap = new Map();
  const pickupMap = new Map();
  const dotMap = new Map();
  const glowMap = new Map();
  const ringMap = new Map();
  const beamMap = new Map();
  const arrowMap = new Map();
  const vignetteMap = new Map();
  const digitMap = new Map();
  // stage 2
  const vortexMap = new Map();
  const dashMap = new Map();
  const holeMap = new Map();
  const pillarMap = new Map();
  const chestMap = new Map();
  const cacheMap = new Map();
  const mineMap = new Map();
  const plateMap = new Map();
  const targetMap = new Map();
  const coronaMap = new Map(); // 2.0.1: the exclusive skin Sonnensturm
  const all = [
    enemyMap, flashMap, eliteMap, shipMap, droneMap, projMap, ebulletMap, pickupMap,
    dotMap, glowMap, ringMap, beamMap, arrowMap, vignetteMap, digitMap,
    vortexMap, dashMap, holeMap, pillarMap, chestMap, cacheMap, mineMap, plateMap, targetMap, coronaMap,
  ];

  function metrics(shape, size, glowMul) {
    const ext = EXTENT[shape] || 1;
    const lw = Math.max(1.5 * dpr, size * 0.13);
    const glow = Math.max(4 * dpr, size * 0.55 * glowMul);
    const half = Math.ceil(size * ext + lw + glow * 1.35 + 2);
    return { lw, glow, half };
  }

  // --- enemies ---------------------------------------------------------------------------------

  function buildEnemy(shape, color, size) {
    const { lw, glow, half } = metrics(shape, size, 1);
    const cv = newCanvas(half * 2, half * 2);
    const c = cv.getContext('2d');
    c.translate(half, half);
    c.lineJoin = 'round';
    c.lineCap = 'round';

    trace(c, shape, size);
    c.fillStyle = rgba(color, 0.2);
    c.fill();
    c.shadowColor = color;
    c.shadowBlur = glow;
    c.strokeStyle = color;
    c.lineWidth = lw;
    c.stroke();
    c.shadowBlur = glow * 0.35;
    c.stroke();
    noShadow(c);

    if (shape === 'boss' || shape === 'tempest') {
      // a zone boss: an inner plate (TEMPEST: the four-point spark of a storm eye) and a white core
      if (shape === 'tempest') trace(c, 'spark', size * 0.5);
      else trace(c, 'hex', size * 0.56);
      c.fillStyle = rgba(color, 0.35);
      c.fill();
      c.lineWidth = lw * 0.8;
      c.stroke();
      c.shadowColor = '#ffffff';
      c.shadowBlur = glow * 0.6;
      c.fillStyle = '#ffffff';
      c.beginPath();
      c.arc(0, 0, size * 0.2, 0, TAU);
      c.fill();
      noShadow(c);
    } else {
      trace(c, shape, size * 0.42);
      c.fillStyle = color;
      c.fill();
      c.fillStyle = '#ffffff';
      c.beginPath();
      c.arc(size * 0.32, 0, Math.max(1.2 * dpr, size * 0.1), 0, TAU);
      c.fill();
    }

    trace(c, shape, size);
    c.strokeStyle = 'rgba(255,255,255,0.72)';
    c.lineWidth = Math.max(1, lw * 0.3);
    c.stroke();
    return sprite(cv, half, half);
  }

  function buildFlash(shape, _unused, size) {
    const { glow, half } = metrics(shape, size, 1);
    const cv = newCanvas(half * 2, half * 2);
    const c = cv.getContext('2d');
    c.translate(half, half);
    c.lineJoin = 'round';
    c.shadowColor = '#ffffff';
    c.shadowBlur = glow * 0.55;
    c.fillStyle = '#ffffff';
    trace(c, shape, size * 1.04);
    c.fill();
    return sprite(cv, half, half);
  }

  function buildElite(shape, color, size) {
    const s = size * 1.32;
    const { lw, glow, half } = metrics(shape, s, 1.3);
    const cv = newCanvas(half * 2, half * 2);
    const c = cv.getContext('2d');
    c.translate(half, half);
    c.lineJoin = 'round';
    trace(c, shape, s);
    c.shadowColor = color;
    c.shadowBlur = glow;
    c.strokeStyle = color;
    c.lineWidth = lw * 0.9;
    c.stroke();
    c.shadowBlur = glow * 0.4;
    c.stroke();
    noShadow(c);
    c.strokeStyle = 'rgba(255,255,255,0.55)';
    c.lineWidth = Math.max(1, lw * 0.28);
    c.stroke();
    return sprite(cv, half, half);
  }

  // --- player & drones -------------------------------------------------------------------------

  function buildShip(color, _unused, size) {
    const { lw, glow, half } = metrics('ship', size, 1.1);
    const cv = newCanvas(half * 2, half * 2);
    const c = cv.getContext('2d');
    c.translate(half, half);
    c.lineJoin = 'round';
    trace(c, 'ship', size);
    c.fillStyle = rgba(color, 0.3);
    c.fill();
    c.shadowColor = color;
    c.shadowBlur = glow;
    c.strokeStyle = color;
    c.lineWidth = lw * 1.1;
    c.stroke();
    c.shadowBlur = glow * 0.35;
    c.stroke();
    c.shadowColor = '#ffffff';
    c.shadowBlur = glow * 0.5;
    trace(c, 'ship', size * 0.44, size * 0.14, 0);
    c.fillStyle = '#ffffff';
    c.fill();
    noShadow(c);
    trace(c, 'ship', size);
    c.strokeStyle = 'rgba(255,255,255,0.85)';
    c.lineWidth = Math.max(1, lw * 0.34);
    c.stroke();
    return sprite(cv, half, half);
  }

  function buildDrone(color, _unused, size) {
    const { lw, glow, half } = metrics('drone', size, 1.2);
    const cv = newCanvas(half * 2, half * 2);
    const c = cv.getContext('2d');
    c.translate(half, half);
    c.lineJoin = 'round';
    trace(c, 'drone', size);
    c.fillStyle = rgba(color, 0.35);
    c.fill();
    c.shadowColor = color;
    c.shadowBlur = glow;
    c.strokeStyle = color;
    c.lineWidth = lw;
    c.stroke();
    c.shadowColor = '#ffffff';
    c.shadowBlur = glow * 0.6;
    c.fillStyle = '#ffffff';
    c.beginPath();
    c.arc(0, 0, size * 0.3, 0, TAU);
    c.fill();
    noShadow(c);
    trace(c, 'drone', size);
    c.strokeStyle = 'rgba(255,255,255,0.75)';
    c.lineWidth = Math.max(1, lw * 0.3);
    c.stroke();
    return sprite(cv, half, half);
  }

  // --- projectiles -----------------------------------------------------------------------------

  function buildStreak(color, size, lenMul, widMul) {
    const L = Math.max(5 * dpr, size * lenMul);
    const wd = Math.max(1.5 * dpr, size * widMul);
    const glow = Math.max(4 * dpr, wd * 1.7);
    const pad = Math.ceil(glow * 1.4 + 2);
    const hw = Math.ceil(L / 2 + pad);
    const hh = Math.ceil(wd / 2 + pad);
    const cv = newCanvas(hw * 2, hh * 2);
    const c = cv.getContext('2d');
    c.translate(hw, hh);
    const x0 = -L / 2 + wd / 2;
    const x1 = L / 2 - wd / 2;
    c.lineCap = 'round';
    c.shadowColor = color;
    c.shadowBlur = glow;
    c.strokeStyle = color;
    c.lineWidth = wd;
    c.beginPath();
    c.moveTo(x0, 0);
    c.lineTo(x1, 0);
    c.stroke();
    c.shadowBlur = glow * 0.4;
    c.stroke();
    noShadow(c);
    const g = c.createLinearGradient(x0, 0, x1, 0);
    g.addColorStop(0, 'rgba(255,255,255,0)');
    g.addColorStop(0.55, 'rgba(255,255,255,0.7)');
    g.addColorStop(1, 'rgba(255,255,255,1)');
    c.strokeStyle = g;
    c.lineWidth = Math.max(1, wd * 0.45);
    c.beginPath();
    c.moveTo(x0, 0);
    c.lineTo(x1, 0);
    c.stroke();
    return sprite(cv, hw, hh);
  }

  function buildOrb(color, size) {
    const R = Math.max(2 * dpr, size);
    const glow = Math.max(4 * dpr, R * 1.1);
    const half = Math.ceil(R + glow * 1.4 + 2);
    const cv = newCanvas(half * 2, half * 2);
    const c = cv.getContext('2d');
    c.translate(half, half);
    c.shadowColor = color;
    c.shadowBlur = glow;
    c.fillStyle = color;
    c.beginPath();
    c.arc(0, 0, R, 0, TAU);
    c.fill();
    noShadow(c);
    c.fillStyle = '#ffffff';
    c.beginPath();
    c.arc(0, 0, R * 0.52, 0, TAU);
    c.fill();
    return sprite(cv, half, half);
  }

  function buildProjectile(shape, color, size) {
    if (shape === 'bolt') return buildStreak(color, size, 4.2, 0.95);
    if (shape === 'needle') return buildStreak(color, size, 6.5, 0.45);
    return buildOrb(color, size);
  }

  function buildEnemyBullet(color, _unused, size) {
    const R = Math.max(2.5 * dpr, size);
    const glow = Math.max(5 * dpr, R * 1.25);
    const half = Math.ceil(R + glow * 1.4 + 2);
    const cv = newCanvas(half * 2, half * 2);
    const c = cv.getContext('2d');
    c.translate(half, half);
    c.shadowColor = color;
    c.shadowBlur = glow;
    c.fillStyle = color;
    c.beginPath();
    c.arc(0, 0, R, 0, TAU);
    c.fill();
    noShadow(c);
    c.strokeStyle = 'rgba(30,0,14,0.6)';
    c.lineWidth = Math.max(1, R * 0.24);
    c.beginPath();
    c.arc(0, 0, R * 0.7, 0, TAU);
    c.stroke();
    c.fillStyle = '#ffffff';
    c.beginPath();
    c.arc(0, 0, R * 0.44, 0, TAU);
    c.fill();
    return sprite(cv, half, half);
  }

  // --- pickups ---------------------------------------------------------------------------------

  function buildPickup(kind, color, size) {
    const shape =
      kind === 'xp' ? 'gem' : kind === 'credit' ? 'coin' : kind === 'heal' ? 'cross' : kind === 'chest' ? 'chest' : null;
    if (kind === 'magnet') return buildMagnet(color, size);
    if (!shape) return buildOrb(color, size * 0.8);
    const { lw, glow, half } = metrics(shape, size, 1.5);
    const cv = newCanvas(half * 2, half * 2);
    const c = cv.getContext('2d');
    c.translate(half, half);
    c.lineJoin = 'round';
    trace(c, shape, size);
    c.fillStyle = rgba(color, shape === 'cross' ? 0.85 : 0.5);
    c.fill();
    c.shadowColor = color;
    c.shadowBlur = glow;
    c.strokeStyle = color;
    c.lineWidth = Math.max(1.2 * dpr, lw);
    c.stroke();
    noShadow(c);
    if (shape === 'gem') {
      c.fillStyle = 'rgba(255,255,255,0.38)';
      c.beginPath();
      c.moveTo(0, -1.32 * size);
      c.lineTo(-0.86 * size, 0);
      c.lineTo(0, 0);
      c.closePath();
      c.fill();
    } else if (shape === 'coin') {
      trace(c, 'coin', size * 0.52);
      c.strokeStyle = 'rgba(255,255,255,0.8)';
      c.lineWidth = Math.max(1, lw * 0.6);
      c.stroke();
    } else if (shape === 'cross') {
      trace(c, 'cross', size * 0.5);
      c.fillStyle = 'rgba(255,255,255,0.9)';
      c.fill();
    } else if (shape === 'chest') {
      c.strokeStyle = 'rgba(255,255,255,0.75)';
      c.lineWidth = Math.max(1, lw * 0.5);
      c.beginPath();
      c.moveTo(-0.98 * size, -0.18 * size);
      c.lineTo(0.98 * size, -0.18 * size);
      c.stroke();
      c.fillStyle = '#ffffff';
      c.fillRect(-0.14 * size, -0.3 * size, 0.28 * size, 0.36 * size);
    }
    trace(c, shape, size);
    c.strokeStyle = 'rgba(255,255,255,0.7)';
    c.lineWidth = Math.max(1, lw * 0.3);
    c.stroke();
    return sprite(cv, half, half);
  }

  function buildMagnet(color, size) {
    const lw = Math.max(2 * dpr, size * 0.42);
    const glow = Math.max(4 * dpr, size * 0.8);
    const half = Math.ceil(size * 1.1 + lw + glow * 1.4 + 2);
    const cv = newCanvas(half * 2, half * 2);
    const c = cv.getContext('2d');
    c.translate(half, half);
    const rx = size * 0.56;
    const top = -size * 0.78;
    const cy = size * 0.08;
    c.lineCap = 'butt';
    c.shadowColor = color;
    c.shadowBlur = glow;
    c.strokeStyle = color;
    c.lineWidth = lw;
    c.beginPath();
    c.moveTo(-rx, top);
    c.lineTo(-rx, cy);
    c.arc(0, cy, rx, Math.PI, 0, true);
    c.lineTo(rx, top);
    c.stroke();
    noShadow(c);
    c.fillStyle = '#ffffff';
    c.fillRect(-rx - lw / 2, top, lw, size * 0.3);
    c.fillRect(rx - lw / 2, top, lw, size * 0.3);
    return sprite(cv, half, half);
  }

  // --- generic glows ---------------------------------------------------------------------------

  function buildDot(color) {
    const s = Math.max(16, Math.round(32 * dpr));
    const h = s / 2;
    const cv = newCanvas(s, s);
    const c = cv.getContext('2d');
    const g = c.createRadialGradient(h, h, 0, h, h, h);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.2, rgba(color, 1));
    g.addColorStop(0.5, rgba(color, 0.36));
    g.addColorStop(1, rgba(color, 0));
    c.fillStyle = g;
    c.fillRect(0, 0, s, s);
    return sprite(cv, h, h);
  }

  function buildGlow(color) {
    const s = Math.max(32, Math.round(64 * dpr));
    const h = s / 2;
    const cv = newCanvas(s, s);
    const c = cv.getContext('2d');
    const g = c.createRadialGradient(h, h, 0, h, h, h);
    g.addColorStop(0, rgba(color, 0.9));
    g.addColorStop(0.3, rgba(color, 0.4));
    g.addColorStop(0.65, rgba(color, 0.1));
    g.addColorStop(1, rgba(color, 0));
    c.fillStyle = g;
    c.fillRect(0, 0, s, s);
    return sprite(cv, h, h);
  }

  function buildRing(color, radius) {
    const lw = Math.max(1.5, 1.6 * dpr);
    const glow = 5 * dpr;
    const half = Math.ceil(radius + lw + glow * 1.4 + 2);
    const cv = newCanvas(half * 2, half * 2);
    const c = cv.getContext('2d');
    c.translate(half, half);
    c.shadowColor = color;
    c.shadowBlur = glow;
    c.strokeStyle = color;
    c.lineWidth = lw;
    c.beginPath();
    c.arc(0, 0, radius, 0, TAU);
    c.stroke();
    return sprite(cv, half, half);
  }

  function buildBeam(color, soft) {
    const w = 64;
    const h = Math.max(8, Math.round(18 * dpr));
    const cv = newCanvas(w, h);
    const c = cv.getContext('2d');
    const g = c.createLinearGradient(0, 0, 0, h);
    if (soft) {
      g.addColorStop(0, rgba(color, 0));
      g.addColorStop(0.12, rgba(color, 0.55));
      g.addColorStop(0.3, rgba(color, 0.16));
      g.addColorStop(0.7, rgba(color, 0.16));
      g.addColorStop(0.88, rgba(color, 0.55));
      g.addColorStop(1, rgba(color, 0));
    } else {
      g.addColorStop(0, rgba(color, 0));
      g.addColorStop(0.3, rgba(color, 0.4));
      g.addColorStop(0.5, 'rgba(255,255,255,0.95)');
      g.addColorStop(0.7, rgba(color, 0.4));
      g.addColorStop(1, rgba(color, 0));
    }
    c.fillStyle = g;
    c.fillRect(0, 0, w, h);
    c.globalCompositeOperation = 'destination-in';
    const gx = c.createLinearGradient(0, 0, w, 0);
    gx.addColorStop(0, 'rgba(0,0,0,0.1)');
    gx.addColorStop(0.22, 'rgba(0,0,0,1)');
    gx.addColorStop(0.9, 'rgba(0,0,0,1)');
    gx.addColorStop(1, 'rgba(0,0,0,0.2)');
    c.fillStyle = gx;
    c.fillRect(0, 0, w, h);
    return sprite(cv, 0, h / 2);
  }

  function buildArrow(color) {
    const a = Math.max(6, Math.round(11 * dpr));
    const glow = 6 * dpr;
    const half = Math.ceil(a * 1.3 + glow * 1.4 + 2);
    const cv = newCanvas(half * 2, half * 2);
    const c = cv.getContext('2d');
    c.translate(half, half);
    c.lineJoin = 'round';
    c.beginPath();
    c.moveTo(a, 0);
    c.lineTo(-0.75 * a, 0.8 * a);
    c.lineTo(-0.35 * a, 0);
    c.lineTo(-0.75 * a, -0.8 * a);
    c.closePath();
    c.shadowColor = color;
    c.shadowBlur = glow;
    c.fillStyle = color;
    c.fill();
    noShadow(c);
    c.strokeStyle = 'rgba(255,255,255,0.85)';
    c.lineWidth = Math.max(1, dpr);
    c.stroke();
    return sprite(cv, half, half);
  }

  function buildVignette(color, w, h) {
    const vw = 128;
    const vh = Math.max(32, Math.round((vw * h) / Math.max(1, w)));
    const cv = newCanvas(vw, vh);
    const c = cv.getContext('2d');
    // Elliptical vignette: draw a circular gradient in a vertically scaled space.
    c.setTransform(1, 0, 0, vh / vw, 0, 0);
    const r = vw * 0.74;
    const g = c.createRadialGradient(vw / 2, vw / 2, 0, vw / 2, vw / 2, r);
    g.addColorStop(0, rgba(color, 0));
    g.addColorStop(0.52, rgba(color, 0));
    g.addColorStop(0.78, rgba(color, 0.42));
    g.addColorStop(1, rgba(color, 0.92));
    c.fillStyle = g;
    c.fillRect(0, 0, vw, vw);
    return sprite(cv, 0, 0);
  }

  // --- stage 2: portal, bosses, chest, credit cache, mines, markers -----------------------------

  /**
   * Swirl of logarithmic spiral arms (radius = size px) alternating between two colours, dark at
   * the centre and bright at the rim. Spun at draw time (negative angle = arms flow inwards).
   */
  function buildVortex(color, color2, size) {
    const R = Math.max(8 * dpr, size);
    const glow = Math.max(4 * dpr, R * 0.16);
    const half = Math.ceil(R + glow * 1.5 + 4);
    const cv = newCanvas(half * 2, half * 2);
    const c = cv.getContext('2d');
    c.translate(half, half);
    c.lineCap = 'round';
    c.lineJoin = 'round';
    const ARMS = 4;
    const TURN = 3.4; // rad an arm turns from the rim to its inner end
    const K = Math.log(10) / TURN; // r = R · e^(−K·θ): inner end at R / 10
    const STEPS = 36;
    const core = c.createRadialGradient(0, 0, 0, 0, 0, R);
    core.addColorStop(0, 'rgba(255,255,255,0)');
    core.addColorStop(0.45, 'rgba(255,255,255,0.16)');
    core.addColorStop(1, 'rgba(255,255,255,0.85)');
    for (let k = 0; k < ARMS; k++) {
      const col = k % 2 === 0 ? color : color2;
      const g = c.createRadialGradient(0, 0, 0, 0, 0, R);
      g.addColorStop(0, rgba(col, 0));
      g.addColorStop(0.3, rgba(col, 0.38));
      g.addColorStop(0.75, rgba(col, 1));
      g.addColorStop(1, rgba(col, 0.7));
      const base = (k * TAU) / ARMS;
      c.beginPath();
      for (let s = 0; s <= STEPS; s++) {
        const th = TURN * (1 - s / STEPS);
        const r = R * Math.exp(-K * th);
        const a = base + th;
        if (s === 0) c.moveTo(Math.cos(a) * r, Math.sin(a) * r);
        else c.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      c.shadowColor = col;
      c.shadowBlur = glow;
      c.strokeStyle = g;
      c.lineWidth = Math.max(1.5 * dpr, R * 0.085);
      c.stroke();
      noShadow(c);
      c.strokeStyle = core;
      c.lineWidth = Math.max(1, R * 0.026);
      c.stroke();
    }
    return sprite(cv, half, half);
  }

  /** Ring of `dashes` glowing arcs (portal rim, golden halo, off-screen portal marker). */
  /**
   * 2.0.1 – the sun corona of the exclusive skin Sonnensturm: `rays` tapered flames (long and short in
   * turn) around an open centre, white-hot at the root, fading out in `color`; radius = the long rays'
   * tip in device px. The renderer turns and pulses two of them.
   */
  function buildCorona(color, rays, radius) {
    const R = Math.max(6 * dpr, radius);
    const glow = Math.max(4 * dpr, R * 0.14);
    const half = Math.ceil(R + glow * 1.5 + 3);
    const cv = newCanvas(half * 2, half * 2);
    const c = cv.getContext('2d');
    c.translate(half, half);
    const n = rays > 0 ? rays : 12;
    const r0 = R * 0.4; // the rays start outside the hull
    const g = c.createRadialGradient(0, 0, r0 * 0.85, 0, 0, R);
    g.addColorStop(0, 'rgba(255,255,255,0.95)');
    g.addColorStop(0.3, rgba(color, 0.95));
    g.addColorStop(0.75, rgba(color, 0.4));
    g.addColorStop(1, rgba(color, 0));
    c.shadowColor = color;
    c.shadowBlur = glow;
    c.fillStyle = g;
    for (let i = 0; i < n; i++) {
      const long = i % 2 === 0;
      const len = long ? R : R * 0.68;
      const hw = r0 * (long ? 0.36 : 0.27); // half width at the root
      const a = (i * TAU) / n;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      // the ray along +x, turned by a (no save/restore: points are rotated by hand)
      const px = (x, y) => x * ca - y * sa;
      const py = (x, y) => x * sa + y * ca;
      c.beginPath();
      c.moveTo(px(r0 * 0.9, -hw), py(r0 * 0.9, -hw));
      c.quadraticCurveTo(px(len * 0.62, -hw * 0.38), py(len * 0.62, -hw * 0.38), px(len, 0), py(len, 0));
      c.quadraticCurveTo(px(len * 0.62, hw * 0.38), py(len * 0.62, hw * 0.38), px(r0 * 0.9, hw), py(r0 * 0.9, hw));
      c.closePath();
      c.fill();
    }
    noShadow(c);
    c.strokeStyle = 'rgba(255,255,255,0.75)';
    c.lineWidth = Math.max(1, R * 0.03);
    c.beginPath();
    c.arc(0, 0, r0 * 0.92, 0, TAU);
    c.stroke();
    return sprite(cv, half, half);
  }

  function buildDashRing(color, dashes, radius) {
    const R = Math.max(4 * dpr, radius);
    const lw = Math.max(2 * dpr, R * 0.075);
    const glow = Math.max(4 * dpr, R * 0.14);
    const half = Math.ceil(R + lw + glow * 1.5 + 3);
    const cv = newCanvas(half * 2, half * 2);
    const c = cv.getContext('2d');
    c.translate(half, half);
    c.lineCap = 'round';
    const n = dashes > 0 ? dashes : 12;
    const seg = TAU / n;
    c.beginPath();
    for (let i = 0; i < n; i++) {
      const a0 = i * seg + seg * 0.14;
      const a1 = (i + 1) * seg - seg * 0.14;
      c.moveTo(Math.cos(a0) * R, Math.sin(a0) * R);
      c.arc(0, 0, R, a0, a1);
    }
    c.shadowColor = color;
    c.shadowBlur = glow;
    c.strokeStyle = color;
    c.lineWidth = lw;
    c.stroke();
    c.shadowBlur = glow * 0.4;
    c.stroke();
    noShadow(c);
    c.strokeStyle = 'rgba(255,255,255,0.8)';
    c.lineWidth = Math.max(1, lw * 0.32);
    c.stroke();
    return sprite(cv, half, half);
  }

  /** Soft black disc (drawn source-over): the portal's hole, the ground shadow of big bodies. */
  function buildHole() {
    const s = Math.max(32, Math.round(64 * dpr));
    const h = s / 2;
    const cv = newCanvas(s, s);
    const c = cv.getContext('2d');
    const g = c.createRadialGradient(h, h, 0, h, h, h);
    g.addColorStop(0, 'rgba(0,0,0,0.92)');
    g.addColorStop(0.5, 'rgba(0,0,0,0.6)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = g;
    c.fillRect(0, 0, s, s);
    return sprite(cv, h, h);
  }

  /** Vertical light pillar, bright at the bottom (anchor = bottom centre); stretch it at draw time. */
  function buildPillar(color) {
    const w = Math.max(16, Math.round(24 * dpr));
    const h = Math.max(64, Math.round(128 * dpr));
    const cv = newCanvas(w, h);
    const c = cv.getContext('2d');
    const gx = c.createLinearGradient(0, 0, w, 0);
    gx.addColorStop(0, rgba(color, 0));
    gx.addColorStop(0.28, rgba(color, 0.3));
    gx.addColorStop(0.5, 'rgba(255,255,255,0.95)');
    gx.addColorStop(0.72, rgba(color, 0.3));
    gx.addColorStop(1, rgba(color, 0));
    c.fillStyle = gx;
    c.fillRect(0, 0, w, h);
    c.globalCompositeOperation = 'destination-in';
    const gy = c.createLinearGradient(0, 0, 0, h);
    gy.addColorStop(0, 'rgba(0,0,0,0)');
    gy.addColorStop(0.55, 'rgba(0,0,0,0.45)');
    gy.addColorStop(1, 'rgba(0,0,0,1)');
    c.fillStyle = gy;
    c.fillRect(0, 0, w, h);
    return sprite(cv, w / 2, h);
  }

  /** Treasure chest (size = half its height in px): arched lid, bands, lock plate, gold glow. */
  function buildChest(color, _unused, size) {
    const S = Math.max(4 * dpr, size);
    const lw = Math.max(1.4 * dpr, S * 0.11);
    const glow = Math.max(5 * dpr, S * 0.75);
    const hw = S * 1.08;
    const top = -S * 0.98;
    const seam = -S * 0.18;
    const bot = S * 0.82;
    const half = Math.ceil(S * 1.4 + lw + glow * 1.4 + 3);
    const cv = newCanvas(half * 2, half * 2);
    const c = cv.getContext('2d');
    c.translate(half, half);
    c.lineJoin = 'round';
    const outline = () => {
      c.beginPath();
      c.moveTo(-hw, bot);
      c.lineTo(-hw, seam);
      c.quadraticCurveTo(-hw, top, 0, top);
      c.quadraticCurveTo(hw, top, hw, seam);
      c.lineTo(hw, bot);
      c.closePath();
    };
    const dark = mixColor(color, '#000000', 0.55);
    outline();
    const g = c.createLinearGradient(0, top, 0, bot);
    g.addColorStop(0, mixColor(color, '#ffffff', 0.25));
    g.addColorStop(0.42, color);
    g.addColorStop(0.43, mixColor(color, '#000000', 0.3));
    g.addColorStop(1, dark);
    c.fillStyle = g;
    c.shadowColor = color;
    c.shadowBlur = glow;
    c.fill();
    noShadow(c);
    c.strokeStyle = color;
    c.lineWidth = lw;
    c.stroke();
    // metal bands
    c.strokeStyle = rgba(dark, 0.85);
    c.lineWidth = Math.max(1, S * 0.17);
    c.beginPath();
    c.moveTo(-hw * 0.56, top * 0.82);
    c.lineTo(-hw * 0.56, bot);
    c.moveTo(hw * 0.56, top * 0.82);
    c.lineTo(hw * 0.56, bot);
    c.stroke();
    // lid seam
    c.strokeStyle = 'rgba(255,255,255,0.8)';
    c.lineWidth = Math.max(1, lw * 0.55);
    c.beginPath();
    c.moveTo(-hw, seam);
    c.lineTo(hw, seam);
    c.stroke();
    // lock plate + keyhole
    c.shadowColor = '#ffffff';
    c.shadowBlur = glow * 0.35;
    c.fillStyle = '#ffffff';
    c.fillRect(-S * 0.19, seam - S * 0.18, S * 0.38, S * 0.44);
    noShadow(c);
    c.fillStyle = dark;
    c.fillRect(-S * 0.055, seam + S * 0.0, S * 0.11, S * 0.16);
    outline();
    c.strokeStyle = 'rgba(255,255,255,0.55)';
    c.lineWidth = Math.max(1, lw * 0.3);
    c.stroke();
    return sprite(cv, half, half);
  }

  /** Credit cache: three stacked coins seen at an angle (size = coin radius in px), gold glow. */
  function buildCache(color, _unused, size) {
    const R = Math.max(4 * dpr, size);
    const ry = R * 0.42;
    const th = R * 0.3;
    const lw = Math.max(1, R * 0.08);
    const glow = Math.max(5 * dpr, R * 0.85);
    const half = Math.ceil(R * 1.35 + glow * 1.4 + 3);
    const cv = newCanvas(half * 2, half * 2);
    const c = cv.getContext('2d');
    c.translate(half, half);
    const dark = mixColor(color, '#000000', 0.42);
    const ys = [th * 1.15, 0, -th * 1.15];
    const xs = [0, R * 0.12, -R * 0.07];
    for (let i = 0; i < 3; i++) {
      const x = xs[i];
      const y = ys[i] + th * 0.2;
      c.beginPath();
      c.moveTo(x + R, y);
      c.lineTo(x + R, y + th);
      c.ellipse(x, y + th, R, ry, 0, 0, Math.PI, false);
      c.lineTo(x - R, y);
      c.ellipse(x, y, R, ry, 0, Math.PI, 0, true);
      c.closePath();
      c.fillStyle = dark;
      if (i === 0) {
        c.shadowColor = color;
        c.shadowBlur = glow;
      }
      c.fill();
      noShadow(c);
      c.beginPath();
      c.ellipse(x, y, R, ry, 0, 0, TAU);
      c.fillStyle = color;
      c.fill();
      c.strokeStyle = 'rgba(255,255,255,0.8)';
      c.lineWidth = lw;
      c.stroke();
      c.beginPath();
      c.ellipse(x, y, R * 0.56, ry * 0.56, 0, 0, TAU);
      c.strokeStyle = rgba(dark, 0.9);
      c.lineWidth = Math.max(1, lw * 1.2);
      c.stroke();
    }
    return sprite(cv, half, half);
  }

  /** Mine: dark disc with a glowing rim, six stubs and a socket for the blinking light. */
  function buildMine(color, _unused, size) {
    const R = Math.max(3 * dpr, size);
    const lw = Math.max(1.2 * dpr, R * 0.18);
    const glow = Math.max(4 * dpr, R * 0.8);
    const half = Math.ceil(R * 1.45 + lw + glow * 1.4 + 3);
    const cv = newCanvas(half * 2, half * 2);
    const c = cv.getContext('2d');
    c.translate(half, half);
    c.lineCap = 'round';
    c.shadowColor = color;
    c.shadowBlur = glow * 0.6;
    c.strokeStyle = color;
    c.lineWidth = lw;
    c.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (i * TAU) / 6 + Math.PI / 6;
      c.moveTo(Math.cos(a) * R * 0.95, Math.sin(a) * R * 0.95);
      c.lineTo(Math.cos(a) * R * 1.36, Math.sin(a) * R * 1.36);
    }
    c.stroke();
    c.beginPath();
    c.arc(0, 0, R, 0, TAU);
    c.fillStyle = rgba(mixColor(color, '#000000', 0.62), 0.94);
    c.fill();
    c.shadowBlur = glow;
    c.stroke();
    noShadow(c);
    c.beginPath();
    c.arc(0, 0, R * 0.58, 0, TAU);
    c.strokeStyle = rgba(color, 0.65);
    c.lineWidth = Math.max(1, lw * 0.5);
    c.stroke();
    c.beginPath();
    c.arc(0, 0, R * 0.3, 0, TAU);
    c.fillStyle = 'rgba(0,0,0,0.7)';
    c.fill();
    c.beginPath();
    c.arc(0, 0, R, 0, TAU);
    c.strokeStyle = 'rgba(255,255,255,0.6)';
    c.lineWidth = Math.max(1, lw * 0.3);
    c.stroke();
    return sprite(cv, half, half);
  }

  /** Ring of `count` curved armour plates (boss crowns) at radius px. */
  function buildPlates(color, count, radius) {
    const R = Math.max(6 * dpr, radius);
    const th = Math.max(2.5 * dpr, R * 0.1);
    const glow = Math.max(4 * dpr, R * 0.13);
    const half = Math.ceil(R + th + glow * 1.5 + 3);
    const cv = newCanvas(half * 2, half * 2);
    const c = cv.getContext('2d');
    c.translate(half, half);
    c.lineJoin = 'round';
    const n = count > 0 ? count : 6;
    const seg = TAU / n;
    const ro = R + th * 0.5;
    const ri = R - th * 0.5;
    c.beginPath();
    for (let i = 0; i < n; i++) {
      const a0 = i * seg + seg * 0.16;
      const a1 = (i + 1) * seg - seg * 0.16;
      c.moveTo(Math.cos(a0) * ro, Math.sin(a0) * ro);
      c.arc(0, 0, ro, a0, a1);
      c.lineTo(Math.cos(a1 - seg * 0.05) * ri, Math.sin(a1 - seg * 0.05) * ri);
      c.arc(0, 0, ri, a1 - seg * 0.05, a0 + seg * 0.05, true);
      c.closePath();
    }
    c.fillStyle = rgba(color, 0.42);
    c.shadowColor = color;
    c.shadowBlur = glow;
    c.fill();
    c.strokeStyle = color;
    c.lineWidth = Math.max(1.2 * dpr, th * 0.28);
    c.stroke();
    noShadow(c);
    c.strokeStyle = 'rgba(255,255,255,0.7)';
    c.lineWidth = Math.max(1, th * 0.1);
    c.stroke();
    return sprite(cv, half, half);
  }

  /** Target marker (boss teleport): circle, four inward ticks and a centre dot. */
  function buildTarget(color, _unused, radius) {
    const R = Math.max(6 * dpr, radius);
    const lw = Math.max(1.5 * dpr, R * 0.07);
    const glow = Math.max(4 * dpr, R * 0.16);
    const half = Math.ceil(R * 1.22 + lw + glow * 1.5 + 3);
    const cv = newCanvas(half * 2, half * 2);
    const c = cv.getContext('2d');
    c.translate(half, half);
    c.lineCap = 'round';
    c.beginPath();
    c.arc(0, 0, R, 0, TAU);
    for (let i = 0; i < 4; i++) {
      const a = (i * TAU) / 4 + Math.PI / 4;
      c.moveTo(Math.cos(a) * R * 1.2, Math.sin(a) * R * 1.2);
      c.lineTo(Math.cos(a) * R * 0.62, Math.sin(a) * R * 0.62);
    }
    c.shadowColor = color;
    c.shadowBlur = glow;
    c.strokeStyle = color;
    c.lineWidth = lw;
    c.stroke();
    noShadow(c);
    c.strokeStyle = 'rgba(255,255,255,0.8)';
    c.lineWidth = Math.max(1, lw * 0.35);
    c.stroke();
    c.fillStyle = '#ffffff';
    c.beginPath();
    c.arc(0, 0, Math.max(1.5 * dpr, R * 0.1), 0, TAU);
    c.fill();
    return sprite(cv, half, half);
  }

  // --- damage-number atlas ---------------------------------------------------------------------

  function buildDigits(style) {
    const fontPx = Math.max(8, Math.round(style.px * dpr));
    const ow = Math.max(1, Math.round((style.outline || 2.5) * dpr));
    const font = `${style.weight || 900} ${fontPx}px ${FONT_STACK}`;
    const measure = newCanvas(4, 4).getContext('2d');
    measure.font = font;
    const n = NUMBER_GLYPHS.length;
    const adv = new Float32Array(n);
    const sx = new Float32Array(n);
    const sw = new Float32Array(n);
    let total = 0;
    for (let i = 0; i < n; i++) {
      const w = Math.ceil(measure.measureText(NUMBER_GLYPHS[i]).width);
      adv[i] = w;
      sw[i] = w + ow * 2 + 2;
      sx[i] = total;
      total += sw[i] + 2;
    }
    const h = Math.ceil(fontPx * 1.25) + ow * 2;
    const cv = newCanvas(total, h);
    const c = cv.getContext('2d');
    c.font = font;
    c.textBaseline = 'middle';
    c.textAlign = 'left';
    c.lineJoin = 'round';
    c.lineWidth = ow * 2;
    c.strokeStyle = style.stroke || 'rgba(8,4,20,0.92)';
    c.fillStyle = style.fill || '#ffffff';
    const midY = h / 2 + fontPx * 0.04;
    for (let i = 0; i < n; i++) {
      const x = sx[i] + ow + 1;
      c.strokeText(NUMBER_GLYPHS[i], x, midY);
      c.fillText(NUMBER_GLYPHS[i], x, midY);
    }
    const atlas = { img: cv, sy: 0, h, ow: ow + 1, adv, sx, sw };
    if (reserve(cv.width, h)) {
      pageCtx.drawImage(cv, cellX, cellY);
      for (let i = 0; i < n; i++) sx[i] += cellX;
      atlas.img = page;
      atlas.sy = cellY;
      cellX += cv.width + PAGE_PAD;
      if (h > shelfH) shelfH = h;
    }
    return atlas;
  }

  const digitBuf = new Uint8Array(12);

  /**
   * Draws an integer centred at (cx, cy) in device px under the current transform.
   * plus = true prefixes '+'. No allocation.
   */
  function drawNumber(ctx, atlas, value, cx, cy, scale, plus) {
    let v = value > 0 ? Math.round(value) : 0;
    if (v > 999999) v = 999999;
    let n = 0;
    do {
      digitBuf[n++] = v % 10;
      v = (v / 10) | 0;
    } while (v > 0);
    if (plus) digitBuf[n++] = 10;
    let total = 0;
    for (let i = 0; i < n; i++) total += atlas.adv[digitBuf[i]];
    let x = cx - (total * scale) / 2;
    const h = atlas.h * scale;
    const y = cy - h / 2;
    const pad = atlas.ow * scale;
    for (let i = n - 1; i >= 0; i--) {
      const g = digitBuf[i];
      const w = atlas.sw[g];
      ctx.drawImage(atlas.img, atlas.sx[g], atlas.sy, w, atlas.h, x - pad, y, w * scale, h);
      x += atlas.adv[g] * scale;
    }
  }

  return {
    get dpr() {
      return dpr;
    },
    /** Incremented on every reset – lets callers drop sprites they cached themselves. */
    get version() {
      return version;
    },
    /** Atlas pages created since the last reset (diagnostics). */
    get pages() {
      return pageCount;
    },
    /** 2.0 Phase 8: memory of the cache (atlas pages + standalone sprites), in bytes. */
    get bytes() {
      return pageCount * PAGE_SIZE * PAGE_SIZE * 4 + standaloneBytes;
    },
    /** Flushes all caches and atlas pages (resize / DPR change). Sprites still referenced by
     *  live particles keep their old page alive until they expire. */
    reset(newDpr) {
      dpr = newDpr > 0 ? newDpr : 1;
      version++;
      for (let i = 0; i < all.length; i++) all[i].clear();
      page = null;
      pageCtx = null;
      pageCount = 0;
      standaloneBytes = 0;
    },
    enemy: (shape, color, size) => get3(enemyMap, shape, color, size, buildEnemy),
    flash: (shape, size) => get3(flashMap, shape, '', size, buildFlash),
    elite: (shape, color, size) => get3(eliteMap, shape, color, size, buildElite),
    ship: (color, size) => get3(shipMap, color, '', size, buildShip),
    drone: (color, size) => get3(droneMap, color, '', size, buildDrone),
    projectile: (shape, color, size) => get3(projMap, shape, color, size, buildProjectile),
    enemyBullet: (color, size) => get3(ebulletMap, color, '', size, buildEnemyBullet),
    pickup: (kind, color, size) => get3(pickupMap, kind, color, size, buildPickup),
    dot: (color) => get2(dotMap, color, 0, buildDot),
    glow: (color) => get2(glowMap, color, 0, buildGlow),
    ring: (color, radiusPx) => get2(ringMap, color, radiusPx, buildRing),
    beam: (color, soft) => get2(beamMap, color, soft ? 1 : 0, buildBeam),
    arrow: (color) => get2(arrowMap, color, 0, buildArrow),
    // stage 2 (sizes / radii in device px, through quantize())
    /** Spiral-arm swirl in two colours (portal); radius = size px. */
    vortex: (color, color2, size) => get3(vortexMap, color, color2, size, buildVortex),
    /** Ring of `dashes` glowing arcs at radius px (portal rim, boss rings, telegraphs, markers). */
    dashRing: (color, dashes, radiusPx) => get3(dashMap, color, dashes, radiusPx, buildDashRing),
    /** 2.0.1: sun corona of `rays` flames, tips at radius px (exclusive skin Sonnensturm). */
    corona: (color, rays, radiusPx) => get3(coronaMap, color, rays, radiusPx, buildCorona),
    /** Soft black disc (source-over): portal hole, ground shadows. Unit-quad friendly. */
    hole: () => get2(holeMap, 0, 0, buildHole),
    /** Vertical light pillar, anchor = bottom centre (chest beacon). */
    pillar: (color) => get2(pillarMap, color, 0, buildPillar),
    chest: (color, size) => get3(chestMap, color, '', size, buildChest),
    cache: (color, size) => get3(cacheMap, color, '', size, buildCache),
    mine: (color, size) => get3(mineMap, color, '', size, buildMine),
    /** Ring of `count` curved armour plates at radius px (boss crowns). */
    plates: (color, count, radiusPx) => get3(plateMap, color, count, radiusPx, buildPlates),
    /** Target marker (boss teleport destination) at radius px. */
    target: (color, radiusPx) => get3(targetMap, color, '', radiusPx, buildTarget),
    /** Drops the cached vignettes only (their aspect follows the canvas; a height-only resize). */
    clearVignettes() {
      vignetteMap.clear();
    },
    /** Full-screen vignette (low-res, scale it to w × h). Cached per colour until reset. */
    vignette(color, w, h) {
      let s = vignetteMap.get(color);
      if (!s) {
        s = buildVignette(color, w, h);
        vignetteMap.set(color, s);
      }
      return s;
    },
    /** Glyph atlas for damage numbers; style = { id, px, fill, stroke, outline, weight }. */
    digits(style) {
      let a = digitMap.get(style.id);
      if (!a) {
        a = buildDigits(style);
        digitMap.set(style.id, a);
      }
      return a;
    },
    drawNumber,
  };
}
