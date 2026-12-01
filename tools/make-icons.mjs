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

const CYAN = hex('#00f0ff');
const MAGENTA = hex('#ff2bd6');
const VIOLET = hex('#7a3cff');
const BG_IN = hex('#1b0b44');
const BG_OUT = hex('#04010c');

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

// Colour of the emblem at normalised coordinates (u, v in [-1, 1], y down).
function shade(u, v, scale) {
  const x = u / scale;
  const y = v / scale;
  const r = Math.hypot(u, v);
  const bgT = clamp(r / 1.25, 0, 1);
  let cr = BG_IN[0] + (BG_OUT[0] - BG_IN[0]) * bgT;
  let cg = BG_IN[1] + (BG_OUT[1] - BG_IN[1]) * bgT;
  let cb = BG_IN[2] + (BG_OUT[2] - BG_IN[2]) * bgT;

  // Perspective floor grid below the horizon.
  const horizon = 0.5 * scale;
  if (v > horizon) {
    const depth = 1 / (v - horizon + 0.08);
    const lineH = Math.abs(((depth * 0.9) % 1) - 0.5) * 2;
    const lineV = Math.abs((((u * depth * 0.55) % 1) + 1) % 1 - 0.5) * 2;
    const fade = smooth(horizon, 1.05, v) * 0.55;
    const g = (smooth(0.86, 1, lineH) + smooth(0.9, 1, lineV)) * fade;
    cr += VIOLET[0] * g;
    cg += VIOLET[1] * g;
    cb += VIOLET[2] * g;
  }
  const horizonGlow = Math.exp(-Math.abs(v - horizon) / 0.035) * 0.55;
  cr += MAGENTA[0] * horizonGlow;
  cg += MAGENTA[1] * horizonGlow;
  cb += MAGENTA[2] * horizonGlow;

  // Portal ring.
  const ring = Math.abs(Math.hypot(x, y + 0.02) - 0.64) - 0.03;
  const ringGlow = Math.exp(-Math.max(ring, 0) / 0.06) * 0.85 + (1 - smooth(-0.004, 0.006, ring)) * 0.9;
  cr += MAGENTA[0] * ringGlow;
  cg += MAGENTA[1] * ringGlow;
  cb += MAGENTA[2] * ringGlow;

  // Runner ship: arrow with a notch, pointing up.
  const ship = sdPolygon(x, y, [
    [0, -0.5],
    [0.34, 0.38],
    [0, 0.2],
    [-0.34, 0.38],
  ]);
  const glow = Math.exp(-Math.max(ship, 0) / 0.075) * 0.95;
  const fill = 1 - smooth(-0.006, 0.006, ship);
  const edge = 1 - smooth(0.0, 0.018, Math.abs(ship + 0.02));
  const hot = clamp(0.35 + (0.38 - y) * 0.9, 0, 1);
  cr += CYAN[0] * glow + fill * (CYAN[0] * (1 - hot) + hot) * 0.95 + edge * 0.6;
  cg += CYAN[1] * glow + fill * (CYAN[1] * (1 - hot) + hot) * 0.95 + edge * 0.6;
  cb += CYAN[2] * glow + fill * (CYAN[2] * (1 - hot) + hot) * 0.95 + edge * 0.6;

  // Soft tone mapping keeps glows from clipping harshly.
  return [1 - Math.exp(-cr * 1.25), 1 - Math.exp(-cg * 1.25), 1 - Math.exp(-cb * 1.25)];
}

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
    <radialGradient id="bg" cx="50%" cy="45%" r="70%"><stop offset="0" stop-color="#1b0b44"/><stop offset="1" stop-color="#04010c"/></radialGradient>
    <filter id="g" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="1.6" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
  </defs>
  <rect width="64" height="64" rx="14" fill="url(#bg)"/>
  <circle cx="32" cy="31.4" r="20.5" fill="none" stroke="#ff2bd6" stroke-width="2" filter="url(#g)"/>
  <path d="M32 16 L42.9 44.2 L32 38.4 L21.1 44.2 Z" fill="#7ff8ff" stroke="#00f0ff" stroke-width="1.4" stroke-linejoin="round" filter="url(#g)"/>
</svg>
`;
writeFileSync(join(outDir, 'icon.svg'), svg);
console.log('assets/icons/icon.svg');

// Android app (Capacitor), once android/ exists: launcher icons per density – the rounded square and
// the round legacy icons (Android 7) and the adaptive icon's full-bleed foreground layer (108 dp; its
// visible circle is the inner 72 dp, so the emblem shrinks to scale 0.82) – and the Play listing icon
// (512 px, square: Play rounds it itself) into store/, which neither the web build nor the app ships.
const androidRes = join(root, 'android', 'app', 'src', 'main', 'res');
if (existsSync(androidRes)) {
  const densities = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
  for (const [name, k] of Object.entries(densities)) {
    const dir = join(androidRes, 'mipmap-' + name);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'ic_launcher.png'), render(Math.round(48 * k), { scale: 1, rounded: true }));
    writeFileSync(join(dir, 'ic_launcher_round.png'), render(Math.round(48 * k), { scale: 0.92, circle: true }));
    writeFileSync(join(dir, 'ic_launcher_foreground.png'), render(Math.round(108 * k), { scale: 0.82, rounded: false }));
  }
  console.log('android/app/src/main/res/mipmap-*/ic_launcher*.png');
  const storeDir = join(root, 'store');
  mkdirSync(storeDir, { recursive: true });
  writeFileSync(join(storeDir, 'play-icon-512.png'), render(512, { scale: 0.9, rounded: false, alpha: true })); // Play: 32-bit PNG
  console.log('store/play-icon-512.png');
}
