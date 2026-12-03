// Generates the PWA / store icons procedurally (signed-distance rendering, PNG via zlib, no dependencies).
//   node tools/make-icons.mjs   ->  assets/icons/*.png + icon.svg   (then npm run build:sw); with android/
//                                   also the launcher icons and store/play-icon-512.png
// The full-bleed icons are RGB without an alpha channel (App Store rule), the rounded ones RGBA; each PNG
// takes the smallest of several lossless row-filter strategies (the precache downloads the icons).
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32, deflateSync } from 'node:zlib';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const outDir = join(root, 'assets', 'icons');
mkdirSync(outDir, { recursive: true });

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const smooth = (e0, e1, x) => {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};
const hex = (h) => [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255];


// Signed distance to a polygon (negative inside).
function sdPolygon(px, py, pts) {
  let d = Infinity;
  let s = 1;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i, i++) {
    const [vix, viy] = pts[i];
    const [vjx, vjy] = pts[j];
    const ex = vjx - vix;
    const ey = vjy - viy;
    const wx = px - vix;
    const wy = py - viy;
    const t = clamp((wx * ex + wy * ey) / (ex * ex + ey * ey), 0, 1);
    const bx = wx - ex * t;
    const by = wy - ey * t;
    d = Math.min(d, bx * bx + by * by);
    const c1 = py >= viy;
    const c2 = py < vjy;
    const c3 = ex * wy > ey * wx;
    if ((c1 && c2 && c3) || (!c1 && !c2 && !c3)) s = -s;
  }
  return s * Math.sqrt(d);
}

// 2.0 emblem (02.12.2026, the user's choice of three drafts): the game's own ship INSCRIBED in the portal
// ring – nose and both wing tips touch the ring's inner edge – tilted up and to the right in flight, inside a
// conic neon ring (cyan above, violet at the sides, magenta below), over stars and the synthwave floor grid.
// Style 'B' (upright, a soft burst behind) was the other draft. u, v in [-1, 1], y down; `scale` shrinks
// the emblem (the safe zones of maskable / adaptive icons).
function makeShade3({ clamp, smooth, hex, sdPolygon }, style = 'B') {
  const CYAN = hex('#00f0ff');
  const ICE = hex('#e6feff');
  const TEAL = hex('#008fa8');
  const MAGENTA = hex('#ff2bd6');
  const VIOLET = hex('#7a3cff');
  const BG_A = hex('#1a0a46');
  const BG_B = hex('#05020f');
  const hash = (a, b) => {
    const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
    return s - Math.floor(s);
  };
  const SHIP = [
    [1.38, 0],
    [-0.9, 0.9],
    [-0.42, 0],
    [-0.9, -0.9],
  ];
  // circumcircle of the three tips (nose, both wing tips): centre on the axis at C0, radius R0
  const C0 = (1.38 * 1.38 - 0.9 * 0.9 - 0.81) / (2 * (1.38 + 0.9));
  const R0 = 1.38 - C0;
  const RING_R = 0.7; // ring centre line
  const RING_W = 0.055; // half width
  const INNER = RING_R - RING_W; // the tips touch this edge
  const S = INNER / R0; // ship scale
  const ANG = style === 'C' ? (-60 * Math.PI) / 180 : -Math.PI / 2; // nose direction (y down)
  const CA = Math.cos(ANG);
  const SA = Math.sin(ANG);
  const CY = style === 'C' ? -0.02 : -0.02; // ring centre

  return function shade(u, v, scale) {
    const x = u / scale;
    const y = v / scale;
    const rb = Math.hypot(u, v + 0.05);
    const bgT = clamp(rb / 1.35, 0, 1);
    let cr = BG_A[0] + (BG_B[0] - BG_A[0]) * bgT;
    let cg = BG_A[1] + (BG_B[1] - BG_A[1]) * bgT;
    let cb = BG_A[2] + (BG_B[2] - BG_A[2]) * bgT;
    const dx0 = x;
    const dy0 = y - CY;
    const rr = Math.hypot(dx0, dy0);
    const ang = Math.atan2(dy0, dx0);

    if (style === 'B') {
      // a soft burst of rays behind the ring
      const rays = Math.pow(0.5 + 0.5 * Math.cos(ang * 12), 6) * Math.exp(-Math.max(rr - 0.7, 0) / 0.35) * (rr > 0.7 ? 0.22 : 0);
      cr += VIOLET[0] * rays;
      cg += VIOLET[1] * rays;
      cb += VIOLET[2] * rays;
    } else {
      // stars and the floor grid
      if (y < 0.55) {
        const n = 20;
        const gx = (u + 1) * n;
        const gy = (v + 1) * n;
        const ix = Math.floor(gx);
        const iy = Math.floor(gy);
        const h = hash(ix, iy);
        if (h > 0.9) {
          const ox = gx - ix - 0.5;
          const oy = gy - iy - 0.5;
          const b = Math.exp(-(ox * ox + oy * oy) / 0.012) * ((h - 0.9) / 0.1) * 0.7;
          cr += b;
          cg += b;
          cb += b;
        }
      }
      const horizon = 0.62;
      if (y > horizon) {
        const depth = 1 / (y - horizon + 0.07);
        const lineH = Math.abs(((depth * 0.85) % 1) - 0.5) * 2;
        const lineV = Math.abs(((((x * depth * 0.5) % 1) + 1) % 1) - 0.5) * 2;
        const g = (smooth(0.84, 1, lineH) + smooth(0.88, 1, lineV)) * smooth(horizon, 1.1, y) * 0.6;
        cr += VIOLET[0] * g;
        cg += VIOLET[1] * g;
        cb += VIOLET[2] * g;
      }
      const hg = Math.exp(-Math.abs(y - horizon) / 0.03) * 0.5;
      cr += MAGENTA[0] * hg;
      cg += MAGENTA[1] * hg;
      cb += MAGENTA[2] * hg;
    }

    // dark portal disc
    if (rr < INNER) {
      const k = 0.35 + 0.25 * (rr / INNER);
      cr *= k;
      cg *= k;
      cb *= k;
      const halo = Math.exp(-(INNER - rr) / 0.12) * 0.22;
      cr += VIOLET[0] * halo;
      cg += VIOLET[1] * halo;
      cb += VIOLET[2] * halo;
    }
    // conic neon ring: cyan at the top, violet at the sides, magenta at the bottom
    const t = 0.5 + 0.5 * Math.sin(ang); // 0 top, 1 bottom (y down)
    const m1 = clamp(t * 2, 0, 1);
    const m2 = clamp(t * 2 - 1, 0, 1);
    const rc0 = CYAN[0] * (1 - m1) + VIOLET[0] * (m1 - m2) + MAGENTA[0] * m2;
    const rc1 = CYAN[1] * (1 - m1) + VIOLET[1] * (m1 - m2) + MAGENTA[1] * m2;
    const rc2 = CYAN[2] * (1 - m1) + VIOLET[2] * (m1 - m2) + MAGENTA[2] * m2;
    const ring = Math.abs(rr - RING_R) - RING_W;
    const body = 1 - smooth(-0.004, 0.006, ring);
    const hi = 1 - smooth(0, 0.012, Math.abs(rr - (RING_R + RING_W * 0.35)) - 0.006); // a bright line on the ring
    const ringGlow = Math.exp(-Math.max(ring, 0) / 0.08) * 0.75;
    cr += rc0 * (ringGlow + body * 1.1) + hi * body * 0.45;
    cg += rc1 * (ringGlow + body * 1.1) + hi * body * 0.45;
    cb += rc2 * (ringGlow + body * 1.1) + hi * body * 0.45;

    // the ship: circumcentre on the ring centre, tips on the inner edge
    const px = (dx0 * CA + dy0 * SA) / S + C0; // ship frame, nose along +px
    const py = (-dx0 * SA + dy0 * CA) / S;
    const sd = sdPolygon(px, py, SHIP) * S;
    const fill = 1 - smooth(-0.005, 0.005, sd);
    const glow = Math.exp(-Math.max(sd, 0) / 0.06) * 0.7;
    // facets: the left wing lit, the right wing in shadow, the nose brightest
    const lit = smooth(0.05, -0.05, py);
    const nose = clamp((px + 0.42) / 1.8, 0, 1);
    const k = 1.0 + 0.55 * lit;
    const n2 = 0.35 + 0.65 * nose;
    const f0 = (TEAL[0] * (1 - n2) + CYAN[0] * n2) * k + ICE[0] * nose * nose * 0.75 * lit;
    const f1 = (TEAL[1] * (1 - n2) + CYAN[1] * n2) * k + ICE[1] * nose * nose * 0.75 * lit;
    const f2 = (TEAL[2] * (1 - n2) + CYAN[2] * n2) * k + ICE[2] * nose * nose * 0.75 * lit;
    const edge = 1 - smooth(0, 0.014, Math.abs(sd + 0.012));
    const ridge = (1 - smooth(0, 0.01, Math.abs(py) - 0.004)) * fill * smooth(-0.42, 0.2, px) * 0.5; // centre line
    cr = cr * (1 - fill) + CYAN[0] * glow * (1 - fill) + fill * f0 * 1.45 + edge * 0.8 + ridge;
    cg = cg * (1 - fill) + CYAN[1] * glow * (1 - fill) + fill * f1 * 1.45 + edge * 0.8 + ridge;
    cb = cb * (1 - fill) + CYAN[2] * glow * (1 - fill) + fill * f2 * 1.45 + edge * 0.8 + ridge;
    // engine glow in the notch
    const ex = px + 0.42;
    const eng = Math.exp(-(ex * ex + py * py) / 0.04) * (1 - fill) * 0.9;
    cr += MAGENTA[0] * eng + eng * 0.3;
    cg += MAGENTA[1] * eng + eng * 0.2;
    cb += MAGENTA[2] * eng + eng * 0.3;

    return [1 - Math.exp(-cr * 1.25), 1 - Math.exp(-cg * 1.25), 1 - Math.exp(-cb * 1.25)];
  };
}
const shade = makeShade3({ clamp, smooth, hex, sdPolygon }, 'C');

function render(size, { scale, rounded, circle, alpha }) {
  const ss = 3;
  // Rounded icons need alpha for their corners; the full-bleed ones are opaque and carry no alpha
  // channel at all (RGB): App Store Connect rejects an app icon with one (store-1024.png).
  const ch = rounded || circle || alpha ? 4 : 3; // alpha: opaque, but a 32-bit PNG (Play listing icon)
  const data = Buffer.alloc((size * ch + 1) * size);
  const radius = rounded ? 0.22 : 0;
  for (let py = 0; py < size; py++) {
    const row = py * (size * ch + 1);
    data[row] = 0; // PNG filter: none
    for (let px = 0; px < size; px++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let sy = 0; sy < ss; sy++) {
        for (let sx = 0; sx < ss; sx++) {
          const u = ((px + (sx + 0.5) / ss) / size) * 2 - 1;
          const v = ((py + (sy + 0.5) / ss) / size) * 2 - 1;
          let cover = 1;
          if (circle) cover = u * u + v * v <= 1 ? 1 : 0;
          else if (radius > 0) {
            const qx = Math.max(Math.abs(u) - (1 - radius * 2), 0);
            const qy = Math.max(Math.abs(v) - (1 - radius * 2), 0);
            cover = Math.hypot(qx, qy) <= radius * 2 ? 1 : 0;
          }
          if (!cover) continue;
          const c = shade(u, v, scale);
          r += c[0];
          g += c[1];
          b += c[2];
          a += 1;
        }
      }
      const n = ss * ss;
      const o = row + 1 + px * ch;
      data[o] = a ? Math.round((r / a) * 255) : 0;
      data[o + 1] = a ? Math.round((g / a) * 255) : 0;
      data[o + 2] = a ? Math.round((b / a) * 255) : 0;
      if (ch === 4) data[o + 3] = Math.round((a / n) * 255);
    }
  }
  return encodePng(size, size, data, ch === 4 ? 6 : 2);
}

function chunk(type, body) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(body.length);
  const typeBuf = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, body])) >>> 0);
  return Buffer.concat([len, typeBuf, body, crc]);
}

/**
 * PNG row filters (lossless) for raw rows that start with filter byte 0: strategy 0..4 filters every
 * row alike, 'adaptive' picks per row the filter with the smallest sum of |values| (the usual heuristic).
 */
function filterRows(raw, w, h, ch, strategy) {
  const stride = w * ch;
  const out = Buffer.alloc(raw.length);
  const none = Buffer.alloc(stride); // the row above the first one
  const rows = [0, 1, 2, 3, 4].map(() => Buffer.alloc(stride));
  for (let y = 0; y < h; y++) {
    const row = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    const up = y > 0 ? raw.subarray((y - 1) * (stride + 1) + 1, y * (stride + 1)) : none;
    let best = -1;
    let bestSum = Infinity;
    for (let f = 0; f < 5; f++) {
      if (strategy !== 'adaptive' && f !== strategy) continue;
      const dst = rows[f];
      let sum = 0;
      for (let x = 0; x < stride; x++) {
        const a = x >= ch ? row[x - ch] : 0;
        const b = up[x];
        const c = x >= ch ? up[x - ch] : 0;
        let p = 0;
        if (f === 1) p = a;
        else if (f === 2) p = b;
        else if (f === 3) p = (a + b) >> 1;
        else if (f === 4) {
          const q = a + b - c;
          const pa = Math.abs(q - a);
          const pb = Math.abs(q - b);
          const pc = Math.abs(q - c);
          p = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
        }
        const v = (row[x] - p) & 255;
        dst[x] = v;
        sum += v < 128 ? v : 256 - v;
      }
      if (sum < bestSum) {
        bestSum = sum;
        best = f;
      }
    }
    out[y * (stride + 1)] = best;
    rows[best].copy(out, y * (stride + 1) + 1);
  }
  return out;
}

function encodePng(w, h, raw, colorType) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = colorType; // 6 = RGBA, 2 = RGB
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  // the smallest of per-row adaptive filtering and each single filter (the precache downloads the icons)
  let idat = null;
  for (const strategy of ['adaptive', 0, 1, 2, 3, 4]) {
    const z = deflateSync(filterRows(raw, w, h, colorType === 6 ? 4 : 3, strategy), { level: 9 });
    if (!idat || z.length < idat.length) idat = z;
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', idat),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const targets = [
  { file: 'icon-512.png', size: 512, scale: 1, rounded: true },
  { file: 'icon-192.png', size: 192, scale: 1, rounded: true },
  { file: 'maskable-512.png', size: 512, scale: 0.78, rounded: false },
  { file: 'maskable-192.png', size: 192, scale: 0.78, rounded: false },
  { file: 'apple-touch-icon.png', size: 180, scale: 0.9, rounded: false },
  { file: 'favicon-32.png', size: 32, scale: 1.05, rounded: true },
  { file: 'store-1024.png', size: 1024, scale: 0.9, rounded: false },
];
for (const t of targets) {
  writeFileSync(join(outDir, t.file), render(t.size, t));
  console.log(`assets/icons/${t.file}`);
}

const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
  <defs>
    <radialGradient id="bg" cx="50%" cy="45%" r="70%"><stop offset="0" stop-color="#1a0a46"/><stop offset="1" stop-color="#05020f"/></radialGradient>
    <linearGradient id="ring" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#00f0ff"/><stop offset="0.5" stop-color="#7a3cff"/><stop offset="1" stop-color="#ff2bd6"/></linearGradient>
    <linearGradient id="hull" x1="42.3" y1="13.5" x2="20" y2="45" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#bffcff"/><stop offset="0.45" stop-color="#00e4f5"/><stop offset="1" stop-color="#008fa8"/></linearGradient>
    <filter id="g" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="1.3" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
  </defs>
  <rect width="64" height="64" rx="14" fill="url(#bg)"/>
  <path d="M0 52 H64" stroke="#ff2bd6" stroke-width="0.8" opacity="0.8"/>
  <circle cx="32" cy="31.36" r="22.4" fill="#07041a" stroke="url(#ring)" stroke-width="3.5" filter="url(#g)"/>
  <path d="M42.32 13.49 L36.67 51.46 L28.22 37.90 L12.25 37.37 Z" fill="url(#hull)" stroke="#d8feff" stroke-width="1" stroke-linejoin="round" filter="url(#g)"/>
</svg>
`;
writeFileSync(join(outDir, 'icon.svg'), svg);
console.log('assets/icons/icon.svg');

// Android app (Capacitor), once android/ exists: launcher icons per density – the rounded square and
// the round legacy icons (Android 7) and the adaptive icon's full-bleed foreground layer (108 dp; its
// visible circle is the inner 72 dp, and some launchers – Xiaomi – show only the 66-dp safe zone: 2.0.2,
// user report 03.12.2026, the emblem at 0.82 filled that circle and the phone showed only its middle; at
// 0.60 ring, ship, stars and the neon horizon fit even the 66-dp zone, like the Play icon) – and the Play listing icon
// (512 px, square: Play rounds it itself) into store/, which neither the web build nor the app ships.
const androidRes = join(root, 'android', 'app', 'src', 'main', 'res');
if (existsSync(androidRes)) {
  const densities = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
  for (const [name, k] of Object.entries(densities)) {
    const dir = join(androidRes, 'mipmap-' + name);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'ic_launcher.png'), render(Math.round(48 * k), { scale: 1, rounded: true }));
    writeFileSync(join(dir, 'ic_launcher_round.png'), render(Math.round(48 * k), { scale: 0.92, circle: true }));
    writeFileSync(join(dir, 'ic_launcher_foreground.png'), render(Math.round(108 * k), { scale: 0.6, rounded: false }));
  }
  console.log('android/app/src/main/res/mipmap-*/ic_launcher*.png');
  const storeDir = join(root, 'store');
  mkdirSync(storeDir, { recursive: true });
  writeFileSync(join(storeDir, 'play-icon-512.png'), render(512, { scale: 0.9, rounded: false, alpha: true })); // Play: 32-bit PNG
  console.log('store/play-icon-512.png');
}
