// Neon line icons: icon(id, color?, opts?) → inline SVG string (24×24 viewBox, stroke-based).
// The glow is a second, wider, translucent copy of the strokes (no CSS/SVG filters), so icons
// stay cheap to render on mobile. Results are cached per (id, colour, options).
//
//   icon('plasma')                       // currentColor
//   icon('drones', '#5effa8')            // explicit colour
//   icon('skull', null, { glow: false }) // crisp, for small HUD glyphs
//
// Unknown ids return the fallback glyph, so a missing icon never breaks a card.

import { safeColor } from './dom.js';

const F = ' fill="currentColor" stroke="none"';
const r2 = (v) => String(Math.round(v * 100) / 100);
const rad = (deg) => (deg * Math.PI) / 180;

function polar(cx, cy, r, deg) {
  return [cx + r * Math.cos(rad(deg)), cy + r * Math.sin(rad(deg))];
}

function poly(points) {
  return 'M' + points.map((p) => r2(p[0]) + ' ' + r2(p[1])).join('L') + 'Z';
}

/** Regular polygon path (pointy-top for hexagons with rot = -90). */
function ngon(cx, cy, r, n, rot = -90) {
  const pts = [];
  for (let k = 0; k < n; k++) pts.push(polar(cx, cy, r, rot + (360 / n) * k));
  return poly(pts);
}

/** Star / burst path with n spikes. */
function star(cx, cy, n, outer, inner, rot = -90) {
  const pts = [];
  for (let k = 0; k < n * 2; k++) pts.push(polar(cx, cy, k % 2 ? inner : outer, rot + (180 / n) * k));
  return poly(pts);
}

/** Cog outline with `teeth` teeth. */
function gear(cx, cy, outer, inner, teeth) {
  const pts = [];
  const step = 360 / teeth;
  for (let k = 0; k < teeth; k++) {
    const a = -90 + step * k;
    pts.push(polar(cx, cy, inner, a - step * 0.5 + step * 0.12));
    pts.push(polar(cx, cy, outer, a - step * 0.22));
    pts.push(polar(cx, cy, outer, a + step * 0.22));
    pts.push(polar(cx, cy, inner, a + step * 0.5 - step * 0.12));
  }
  return poly(pts);
}

/** Small filled diamond centred at (x, y). */
function gem(x, y, s) {
  return `<path d="M${r2(x)} ${r2(y - s)}l${s} ${s}-${s} ${s}-${s}-${s}z"${F}/>`;
}

/** Arc segment of a circle from angle a0 to a1 (degrees, clockwise on screen). */
function arc(cx, cy, r, a0, a1) {
  const [x0, y0] = polar(cx, cy, r, a0);
  const [x1, y1] = polar(cx, cy, r, a1);
  const large = Math.abs(a1 - a0) > 180 ? 1 : 0;
  return `M${r2(x0)} ${r2(y0)}A${r} ${r} 0 ${large} 1 ${r2(x1)} ${r2(y1)}`;
}

function rays(cx, cy, r0, r1, n, rot = -90) {
  let d = '';
  for (let k = 0; k < n; k++) {
    const a = rot + (360 / n) * k;
    const [x0, y0] = polar(cx, cy, r0, a);
    const [x1, y1] = polar(cx, cy, r1, a);
    d += `M${r2(x0)} ${r2(y0)}L${r2(x1)} ${r2(y1)}`;
  }
  return d;
}

function orbs(cx, cy, r, n, size, rot = -90) {
  let s = '';
  for (let k = 0; k < n; k++) {
    const [x, y] = polar(cx, cy, r, rot + (360 / n) * k);
    s += `<circle cx="${r2(x)}" cy="${r2(y)}" r="${size}"${F}/>`;
  }
  return s;
}

/** Spiral path from radius r0 (centre) out to r1 over `turns` turns (clockwise on screen). */
function spiral(cx, cy, r0, r1, turns, rot = -90) {
  const steps = Math.max(8, Math.round(turns * 24));
  const pts = [];
  for (let k = 0; k <= steps; k++) {
    const t = k / steps;
    pts.push(polar(cx, cy, r0 + (r1 - r0) * t, rot + 360 * turns * t));
  }
  return 'M' + pts.map((p) => r2(p[0]) + ' ' + r2(p[1])).join('L');
}

const quadArcs = (r) =>
  arc(12, 12, r, -125, -55) + arc(12, 12, r, -35, 35) + arc(12, 12, r, 55, 125) + arc(12, 12, r, 145, 215);

// --- glyphs ----------------------------------------------------------------------------------
const S = {
  // Weapons
  plasma:
    '<circle cx="15" cy="12" r="5"/>' +
    `<circle cx="15" cy="12" r="1.9"${F}/>` +
    '<path d="M2.5 12H8M3.8 7.6h4.4M3.8 16.4h4.4"/>',
  drones:
    '<circle cx="12" cy="12" r="2.8"/>' +
    '<circle cx="12" cy="12" r="8.5" stroke-dasharray="2.4 3.1" opacity=".7"/>' +
    gem(18.01, 5.99, 2.5) +
    gem(5.99, 18.01, 2.5),
  chain:
    '<path d="M5.5 16.7 9.3 15.3 7.2 8.2 11 6.8M13.2 6.6l3.2.3-1.3 6.2 3.2.3"/>' +
    `<circle cx="4.4" cy="18.4" r="2.1"${F}/>` +
    `<circle cx="12" cy="5" r="2.1"${F}/>` +
    `<circle cx="19.6" cy="15.1" r="2.1"${F}/>`,
  wave:
    `<circle cx="12" cy="12" r="2.3"${F}/>` +
    '<circle cx="12" cy="12" r="5.6"/>' +
    `<path d="${quadArcs(9.6)}"/>`,

  // Evolutions
  plasmaStorm:
    '<circle cx="12" cy="12" r="3.3"/>' +
    `<circle cx="12" cy="12" r="1.2"${F}/>` +
    `<path d="${rays(12, 12, 5.2, 7.4, 6, -90)}"/>` +
    orbs(12, 12, 9.4, 6, 1.55, -90),
  droneHalo:
    '<circle cx="12" cy="12" r="8.6"/>' +
    '<circle cx="12" cy="12" r="3.1"/>' +
    `<circle cx="12" cy="12" r="1.1"${F}/>` +
    gem(12, 3.4, 2.3) +
    gem(20.6, 12, 2.3) +
    gem(12, 20.6, 2.3) +
    gem(3.4, 12, 2.3),
  stormNet:
    `<path d="${ngon(12, 12, 9.2, 6)}"/>` +
    `<path d="${rays(12, 12, 2.4, 9.2, 6, -90)}" opacity=".65"/>` +
    orbs(12, 12, 9.2, 6, 1.45, -90) +
    `<circle cx="12" cy="12" r="2.1"${F}/>`,
  novaBastion:
    '<path d="M12 6.4l4.6 1.8v3.5c0 3-1.9 5.1-4.6 6.1-2.7-1-4.6-3.1-4.6-6.1V8.2z"/>' +
    `<path d="${quadArcs(10.2)}"/>` +
    `<circle cx="12" cy="12" r="1.3"${F}/>`,

  // Passives
  servo: '<path d="M4.5 6l6 6-6 6M11.5 6l6 6-6 6"/><path d="M19.5 7v10" opacity=".55"/>',
  overclock:
    `<path d="${arc(12, 14, 8, 150, 390)}"/>` +
    '<path d="M12 14l3.9-4.7"/>' +
    `<circle cx="12" cy="14" r="1.7"${F}/>` +
    `<path d="${rays(12, 14, 5.4, 6.9, 1, 210)}${rays(12, 14, 5.4, 6.9, 1, -90)}${rays(12, 14, 5.4, 6.9, 1, -30)}" opacity=".6"/>`,
  lens:
    '<path d="M12 3.4c2.5 2.3 2.5 14.9 0 17.2-2.5-2.3-2.5-14.9 0-17.2z"/>' +
    '<path d="M2.6 8.2 9.6 12l-7 3.8M14.6 12h6.8"/>' +
    `<circle cx="21.2" cy="12" r="1.2"${F}/>`,
  magnet:
    '<path d="M5.4 3.6h4v7.9a2.6 2.6 0 0 0 5.2 0V3.6h4v7.9a6.6 6.6 0 0 1-13.2 0z"/>' +
    '<path d="M5.4 7.6h4M14.6 7.6h4"/>',
  plating:
    '<path d="M12 2.8l7.4 2.9v5.7c0 4.6-3.1 8.1-7.4 9.7-4.3-1.6-7.4-5.1-7.4-9.7V5.7z"/>' +
    '<path d="M8.4 10.2 12 12.2l3.6-2M8.4 14.2 12 16.2l3.6-2"/>',
  sensor:
    '<circle cx="12" cy="12" r="6.8"/>' +
    `<circle cx="12" cy="12" r="1.8"${F}/>` +
    '<path d="M12 2.4v4.2M12 17.4v4.2M2.4 12h4.2M17.4 12h4.2"/>',
  cell:
    '<rect x="6.4" y="4.6" width="11.2" height="16.6" rx="2.3"/>' +
    '<path d="M9.6 2.6h4.8"/>' +
    '<path d="M13 7.9 10.1 12.8h3.8l-2.9 4.9"/>',
  nanobots:
    `<path d="${ngon(12, 12, 7.6, 6)}"/>` +
    '<path d="M12 8.6v6.8M8.6 12h6.8"/>' +
    `<circle cx="20.4" cy="4.6" r="1.35"${F}/>` +
    `<circle cx="3.6" cy="19.4" r="1.35"${F}/>` +
    `<circle cx="20.6" cy="19" r=".95"${F}/>`,

  // General
  heal: '<path d="M12 20.2s-7.8-4.6-7.8-10.3A4.4 4.4 0 0 1 12 7.2a4.4 4.4 0 0 1 7.8 2.7c0 5.7-7.8 10.3-7.8 10.3z"/>',
  credits: `<path d="${ngon(12, 12, 9.2, 6)}"/><path d="M12 7.4l3.7 4.6-3.7 4.6-3.7-4.6z"/>`,
  heat:
    '<path d="M12 2.8c.5 3.2 5.8 5.2 5.8 10.9a5.8 5.8 0 0 1-11.6 0c0-2.7 1.4-4.5 2.7-5.6.1 2.1 1 3.3 2.2 3.8-.4-3.1.2-6.4.9-9.1z"/>' +
    '<path d="M12 20.1c-1.4 0-2.4-1-2.4-2.3 0-1.4 1.1-2.3 2.4-3.6 1.3 1.3 2.4 2.2 2.4 3.6 0 1.3-1 2.3-2.4 2.3z"/>',
  skull:
    '<path d="M12 3.2c-4.3 0-7.5 3.1-7.5 7.3 0 2.5 1.2 4.4 3 5.5v2.6c0 .8.7 1.5 1.5 1.5h6c.8 0 1.5-.7 1.5-1.5V16c1.8-1.1 3-3 3-5.5 0-4.2-3.2-7.3-7.5-7.3z"/>' +
    `<circle cx="9" cy="11" r="1.9"${F}/><circle cx="15" cy="11" r="1.9"${F}/>` +
    '<path d="M10.6 20v-2.1M13.4 20v-2.1"/>',
  clock: '<circle cx="12" cy="12" r="8.6"/><path d="M12 7.2V12l3.2 2.1"/>',
  combo:
    '<path d="M10 3.2l1.9 5.7 5.7 1.9-5.7 1.9L10 18.4l-1.9-5.7-5.7-1.9 5.7-1.9z"/>' +
    '<path d="M18.4 14.2l.9 2.6 2.6.9-2.6.9-.9 2.6-.9-2.6-2.6-.9 2.6-.9z"/>',
  pause: '<rect x="6.4" y="5" width="3.8" height="14" rx="1.2"/><rect x="13.8" y="5" width="3.8" height="14" rx="1.2"/>',
  play: '<path d="M8 5.2v13.6L18.8 12z"/>',
  restart: `<path d="${arc(12, 12, 7.6, -45, 270)}"/><path d="M9.5 2 12 4.4 9.5 6.8"/>`,
  settings: `<path d="${gear(12, 12, 9.4, 7, 8)}"/><circle cx="12" cy="12" r="3"/>`,

  // Extras (UI chrome, hints, toasts, settings rows)
  star: `<path d="${star(12, 12.6, 5, 9.4, 4)}"/>`,
  evolve: '<path d="M6 12.6l6-6 6 6M6 18.6l6-6 6 6"/>' + `<circle cx="12" cy="3.4" r="1.2"${F}/>`,
  reroll:
    '<path d="M3.5 7.5h3.1c2 0 3.2 1 4.3 2.7l2.2 3.6c1.1 1.7 2.3 2.7 4.3 2.7h2.6"/>' +
    '<path d="M3.5 16.5h3.1c1.3 0 2.3-.4 3.1-1.2M14 8.7c.8-.8 1.8-1.2 3.1-1.2h2.6"/>' +
    '<path d="M17.8 4.9l2.6 2.6-2.6 2.6M17.8 13.9l2.6 2.6-2.6 2.6"/>',
  menu: '<path d="M3.8 11.2 12 4.4l8.2 6.8"/><path d="M6.4 9.2v10.3h11.2V9.2"/><path d="M10 19.5v-5h4v5"/>',
  music:
    '<path d="M9 17.4V5.8l10-2.3v11.6"/>' +
    '<circle cx="6.6" cy="17.5" r="2.4"/><circle cx="16.6" cy="15.2" r="2.4"/>',
  sound:
    '<path d="M4 9.3h3.6l4.6-3.8v13l-4.6-3.8H4z"/>' +
    '<path d="M15.6 9a4.3 4.3 0 0 1 0 6M18.3 6.3a8 8 0 0 1 0 11.4"/>',
  // 2.2 relics: Stille (no special attack) and its achievement – the speaker of `sound`, its waves crossed out
  mute: '<path d="M4.4 9.4h3.4l4.8-4.2v13.6l-4.8-4.2H4.4z"/><path d="M16.2 9.6l4.8 4.8M21 9.6l-4.8 4.8"/>',
  vibration:
    '<rect x="8" y="3.6" width="8" height="16.8" rx="2"/>' +
    '<path d="M4.6 8.4 3 10l1.6 1.6L3 13.2l1.6 1.6M19.4 8.4 21 10l-1.6 1.6 1.6 1.6-1.6 1.6"/>',
  joystick: '<circle cx="12" cy="12" r="8.6" opacity=".8"/>' + `<circle cx="14.1" cy="9.9" r="3.4"/><circle cx="14.1" cy="9.9" r="1.2"${F}/>`,
  fps: '<path d="M4 19.6h16"/><path d="M6.6 16.2v-4M10.6 16.2V7.6M14.6 16.2v-6M18.6 16.2V5"/>',
  info: '<circle cx="12" cy="12" r="8.6"/><path d="M12 11v5.4"/>' + `<circle cx="12" cy="7.8" r="1.15"${F}/>`,
  warn: '<path d="M12 3.6 21 19.4H3z"/><path d="M12 9.4v4.6"/>' + `<circle cx="12" cy="16.7" r="1.1"${F}/>`,
  check: '<path d="M4.8 12.6 9.6 17.2 19.2 7.2"/>',
  trophy:
    '<path d="M7.6 4h8.8v4.8a4.4 4.4 0 0 1-8.8 0z"/>' +
    '<path d="M7.6 6H4.6v1.2a3.2 3.2 0 0 0 3.2 3.2M16.4 6h3v1.2a3.2 3.2 0 0 1-3.2 3.2M12 13.2v3.6M8.4 20h7.2M9.6 16.8h4.8v3.2"/>',
  // 2.0 global leaderboard: a podium with a star
  podium: '<path d="M3 20.4h18"/><path d="M9.4 20.4V10.2h5.2v10.2M4 20.4v-6h5.4M14.6 20.4v-8.2H20v8.2"/><path d="m12 2.8 1 2 2.2.3-1.6 1.5.4 2.2-2-1.1-2 1.1.4-2.2-1.6-1.5 2.2-.3z"/>',
  xp: '<path d="M12 3 17.6 9.6 12 21 6.4 9.6z"/><path d="M6.4 9.6h11.2M12 3v18" opacity=".55"/>',
  damage: `<path d="${star(12, 12, 8, 9.6, 4.4, -90)}"/>` + `<circle cx="12" cy="12" r="1.6"${F}/>`,
  portal:
    '<ellipse cx="12" cy="12" rx="6.4" ry="9.2"/>' +
    '<ellipse cx="12" cy="12" rx="2.9" ry="5.2" opacity=".7"/>' +
    `<circle cx="20.6" cy="5" r="1.1"${F}/><circle cx="3.6" cy="18.6" r="1.1"${F}/>`,
  arrowUp: '<path d="M12 19.5v-15M5.6 10.9 12 4.5l6.4 6.4"/>',
  arrowDown: '<path d="M12 4.5v15M5.6 13.1 12 19.5l6.4-6.4"/>',
  arrowLeft: '<path d="M19.5 12h-15M10.9 5.6 4.5 12l6.4 6.4"/>',
  arrowRight: '<path d="M4.5 12h15M13.1 5.6l6.4 6.4-6.4 6.4"/>',
  close: '<path d="M6.2 6.2l11.6 11.6M17.8 6.2 6.2 17.8"/>',
  finger:
    '<path d="M9.4 13.4V5.2a1.7 1.7 0 0 1 3.4 0v6.2"/>' +
    '<path d="M12.8 10.8V9.6a1.7 1.7 0 0 1 3.4 0v2"/>' +
    '<path d="M16.2 11.2a1.7 1.7 0 0 1 3.4 0v3.6c0 3.5-2.7 6.2-6.2 6.2h-1.3c-2 0-3.4-.8-4.6-2.3l-2.8-3.6a1.75 1.75 0 0 1 2.6-2.3l1.9 2"/>',
  fallback: `<path d="${ngon(12, 12, 8.8, 6)}"/>` + `<circle cx="12" cy="12" r="2"${F}/>`,

  // Stage 2: arsenal weapons + evolutions
  railgun:
    '<g transform="rotate(-45 12 12)">' +
    '<path d="M1.6 9.7h12.6M1.6 14.3h12.6"/>' +
    '<path d="M4.6 8v8M8 8v8M11.4 8v8" opacity=".55"/>' +
    '<path d="M17 12h6.2"/>' +
    `<circle cx="16.4" cy="12" r="1.5"${F}/>` +
    '</g>',
  ionLance:
    '<path d="M6.2 17.8 20.6 3.4"/>' +
    '<path d="M6.2 17.8 21 11.2M6.2 17.8 12.8 3" opacity=".7"/>' +
    '<circle cx="5.2" cy="18.8" r="2.7"/>' +
    `<circle cx="13.4" cy="10.6" r="1.25"${F}/><circle cx="17.2" cy="12.6" r="1"${F}/><circle cx="11.4" cy="6.8" r="1"${F}/>`,
  mines:
    '<circle cx="12" cy="12" r="5.3"/>' +
    `<path d="${rays(12, 12, 7, 9.7, 8, -90)}"/>` +
    `<circle cx="12" cy="12" r="1.7"${F}/>`,
  singularity:
    '<ellipse cx="12" cy="12" rx="10" ry="3.7" transform="rotate(-24 12 12)"/>' +
    '<circle cx="12" cy="12" r="3.5"/>' +
    `<path d="${arc(12, 12, 6.8, 196, 300)}${arc(12, 12, 6.8, 16, 120)}" opacity=".6"/>` +
    `<circle cx="12" cy="12" r="1.1"${F}/>`,

  // Stage 2: shop upgrades
  luck:
    [0, 90, 180, 270]
      .map(
        (a) =>
          `<path transform="rotate(${a} 12 12)" d="M12 11.3C9.4 9.7 8.5 7.4 9.4 5.9c.8-1.3 2.2-1.1 2.6.1.4-1.2 1.8-1.4 2.6-.1.9 1.5 0 3.8-2.6 5.4z"/>`,
      )
      .join('') + '<path d="M13.1 13.2c1.4 1.4 2.4 3.6 2.8 6.6" opacity=".7"/>',
  vault:
    '<rect x="3.4" y="3.8" width="17.2" height="15.2" rx="2.4"/>' +
    '<circle cx="11" cy="11.4" r="4.1"/>' +
    `<path d="${rays(11, 11.4, 1.5, 4.1, 4, -45)}" opacity=".65"/>` +
    '<path d="M18 8.6v5.6M6.4 19v1.8M17.6 19v1.8"/>',
  revive:
    '<path d="M12 21c-1.9-2.4-1.9-5.4 0-8 1.9 2.6 1.9 5.6 0 8z"/>' +
    '<path d="M12 13C9.4 9.6 5.8 9.8 3 6.4c.4 4.6 3.4 7.8 7.2 8.6M12 13c2.6-3.4 6.2-3.2 9-6.6-.4 4.6-3.4 7.8-7.2 8.6"/>' +
    `<circle cx="12" cy="8.2" r="1.7"${F}/>` +
    '<path d="M12 5.2V3"/>',

  // Stage 2: hub, portal, bosses, chest
  chest:
    '<path d="M3.6 10.6h16.8v8a1.6 1.6 0 0 1-1.6 1.6H5.2a1.6 1.6 0 0 1-1.6-1.6z"/>' +
    '<path d="M3.6 10.6V8.4A4.4 4.4 0 0 1 8 4h8a4.4 4.4 0 0 1 4.4 4.4v2.2"/>' +
    '<path d="M8.2 4.4v6.2M15.8 4.4v6.2" opacity=".55"/>' +
    `<rect x="10.1" y="9" width="3.8" height="4.6" rx=".9"${F}/>`,
  boss:
    '<path d="M4 3.4c.3 3.6 1.9 5.8 4.4 6.8M20 3.4c-.3 3.6-1.9 5.8-4.4 6.8"/>' +
    '<path d="M12 7c-3.9 0-6.5 2.7-6.5 6.4 0 2.2 1 4 2.6 5.1v2h7.8v-2c1.6-1.1 2.6-2.9 2.6-5.1C18.5 9.7 15.9 7 12 7z"/>' +
    `<path d="M7.9 12.4l3.2 1.2-2.7 1.5z"${F}/><path d="M16.1 12.4l-3.2 1.2 2.7 1.5z"${F}/>` +
    '<path d="M10.6 20.4v-1.7M13.4 20.4v-1.7"/>',
  hunter:
    '<path d="M2.4 12c2.6-4.3 5.8-6.4 9.6-6.4s7 2.1 9.6 6.4c-2.6 4.3-5.8 6.4-9.6 6.4S5 16.3 2.4 12z"/>' +
    `<path d="M12 7.9c-1.3 1.3-1.3 6.9 0 8.2 1.3-1.3 1.3-6.9 0-8.2z"${F}/>` +
    '<path d="M5.6 3.4 7.4 6M18.4 3.4 16.6 6M5.6 20.6 7.4 18M18.4 20.6 16.6 18" opacity=".6"/>',
  lock:
    '<rect x="5.2" y="10.4" width="13.6" height="10.2" rx="2.2"/>' +
    '<path d="M8.4 10.4V7.6a3.6 3.6 0 0 1 7.2 0v2.8"/>' +
    `<circle cx="12" cy="14.7" r="1.35"${F}/>` +
    '<path d="M12 15.6v2"/>',
  unlock:
    '<rect x="5.2" y="10.4" width="13.6" height="10.2" rx="2.2"/>' +
    '<path d="M8.4 10.4V7.4a3.6 3.6 0 0 1 7-1.2"/>' +
    `<circle cx="12" cy="14.7" r="1.35"${F}/>` +
    '<path d="M12 15.6v2"/>',
  shop:
    '<path d="M5 8.4h14l-1.1 11.3a1.6 1.6 0 0 1-1.6 1.4H7.7a1.6 1.6 0 0 1-1.6-1.4z"/>' +
    '<path d="M9 11V7a3 3 0 0 1 6 0v4"/>' +
    gem(12, 15.6, 2),
  ship:
    '<path d="M12 3.6 18.7 20.4 12 16.9 5.3 20.4z"/>' +
    `<path d="M12 8.3 14.9 15.7 12 14.1 9.1 15.7z"${F}/>`,
  flag: '<path d="M5.6 21V3.4"/><path d="M5.6 4.2c4.2-2.1 6.8 2.1 11.4 0v8.4c-4.6 2.1-7.2-2.1-11.4 0"/>',
  fight:
    '<path d="M4.2 4.2 14.6 14.6M19.8 4.2 9.4 14.6"/>' +
    '<path d="M11.8 17.8l6-6M6.2 11.8l6 6"/>' +
    '<path d="M15.6 15.6l4 4M8.4 15.6l-4 4"/>',
  chevLeft: '<path d="M14.8 4.8 7.6 12l7.2 7.2"/>',
  chevRight: '<path d="M9.2 4.8 16.4 12l-7.2 7.2"/>',

  // Stage 3: retention hub, pass, shop tabs, ads, purchases
  mining:
    '<path d="M6.6 6.1c3.6-2.6 8.6-2.4 12 .5"/>' +
    '<path d="M18.6 6.6c-.9 1.9-2.3 3.2-4.1 3.9"/>' +
    '<path d="M14.6 8.4 4.4 18.6"/>' +
    `<path d="M17.2 14.4l2.1 2.5-2.1 2.5-2.1-2.5z"${F}/>` +
    `<circle cx="20.8" cy="12.6" r=".9"${F}/>`,
  daily:
    '<rect x="3.8" y="5.4" width="16.4" height="15" rx="2.4"/>' +
    '<path d="M3.8 9.8h16.4M8.2 3.2v4.2M15.8 3.2v4.2"/>' +
    `<path d="${star(12, 15.3, 5, 3.6, 1.55)}"${F}/>`,
  missions:
    '<rect x="5" y="4.4" width="14" height="16.6" rx="2.2"/>' +
    '<path d="M9.4 4.4V3h5.2v1.4"/>' +
    '<path d="M7.9 10.1l1.4 1.4 2.4-2.6M7.9 15.4l1.4 1.4 2.4-2.6"/>' +
    '<path d="M13.8 10.2h2.6M13.8 15.6h2.6" opacity=".7"/>',
  gift:
    '<rect x="3.6" y="9.2" width="16.8" height="4.2" rx="1"/>' +
    '<path d="M5.2 13.4v5.8a1.4 1.4 0 0 0 1.4 1.4h10.8a1.4 1.4 0 0 0 1.4-1.4v-5.8M12 9.2v11.4"/>' +
    '<path d="M12 9.2C10.9 6 7.2 4.4 6.4 6.4c-.6 1.6 2.4 2.8 5.6 2.8zM12 9.2c1.1-3.2 4.8-4.8 5.6-2.8.6 1.6-2.4 2.8-5.6 2.8z"/>',
  pass:
    '<path d="M3.4 7.4A1.8 1.8 0 0 1 5.2 5.6h13.6a1.8 1.8 0 0 1 1.8 1.8v2.4a2.2 2.2 0 0 0 0 4.4v2.4a1.8 1.8 0 0 1-1.8 1.8H5.2a1.8 1.8 0 0 1-1.8-1.8v-2.4a2.2 2.2 0 0 0 0-4.4z"/>' +
    '<path d="M15.4 6.2v1.8M15.4 11.1v1.8M15.4 16v1.8" opacity=".6"/>' +
    `<path d="${star(9.6, 12.2, 5, 3.4, 1.45)}"${F}/>`,
  crown:
    '<path d="M3.6 8.4l4.4 3.8L12 5.6l4 6.6 4.4-3.8-1.7 9.8H5.3z"/>' +
    '<path d="M5.6 21h12.8"/>' +
    `<circle cx="12" cy="14.6" r="1.25"${F}/>`,
  book:
    '<path d="M12 6.6C9.8 4.9 6.8 4.4 3.4 4.8v13.6c3.4-.4 6.4.1 8.6 1.8 2.2-1.7 5.2-2.2 8.6-1.8V4.8c-3.4-.4-6.4.1-8.6 1.8z"/>' +
    '<path d="M12 6.6v13.6"/>' +
    '<path d="M6.2 9.2c1.5-.1 2.8.2 3.8.8M6.2 12.6c1.5-.1 2.8.2 3.8.8M14 10c1-.6 2.3-.9 3.8-.8" opacity=".6"/>',
  ad: '<rect x="2.8" y="5.2" width="18.4" height="13.6" rx="3.2"/>' + `<path d="M10 9v6l5.2-3z"${F}/>`,
  noads:
    '<rect x="2.8" y="5.2" width="18.4" height="13.6" rx="3.2"/>' +
    `<path d="M10 9v6l5.2-3z"${F} opacity=".55"/>` +
    '<path d="M4.2 20.4 19.8 3.6"/>',
  palette:
    '<path d="M12 3.4a8.6 8.6 0 1 0 0 17.2c1.2 0 1.9-.8 1.9-1.8 0-1.1-1-1.6-1-2.6 0-1.1.9-1.9 2-1.9h2.3c2.1 0 3.4-1.5 3.4-3.6 0-4.1-3.8-7.3-8.6-7.3z"/>' +
    `<circle cx="7.4" cy="12" r="1.35"${F}/><circle cx="9" cy="7.8" r="1.35"${F}/>` +
    `<circle cx="13.6" cy="6.8" r="1.35"${F}/><circle cx="17.2" cy="9.4" r="1.35"${F}/>`,
  premium:
    '<path d="M6.6 4.4h10.8l3.8 5.2L12 20.4 2.8 9.6z"/>' +
    '<path d="M2.8 9.6h18.4M9.6 4.4 8.2 9.6 12 20.4l3.8-10.8-1.4-5.2" opacity=".6"/>',
  restore:
    `<path d="${arc(12, 12, 8.4, -60, 225)}"/>` +
    '<path d="M2.6 4.6l3.4 1.6-.6 3.8"/>' +
    '<path d="M12 8.2v7M9.2 12.6 12 15.4l2.8-2.8"/>',
  medal:
    '<path d="M8.2 2.8l3.2 6.2M15.8 2.8l-3.2 6.2"/>' +
    '<circle cx="12" cy="14.8" r="6"/>' +
    `<path d="${star(12, 15.1, 5, 3.1, 1.35)}"${F}/>`,
  // 2.0: "Sprache" – a globe
  globe:
    '<circle cx="12" cy="12" r="8.6"/>' +
    '<path d="M3.6 12h16.8M12 3.4c2.6 2.4 3.9 5.3 3.9 8.6s-1.3 6.2-3.9 8.6c-2.6-2.4-3.9-5.3-3.9-8.6s1.3-6.2 3.9-8.6z" opacity=".85"/>',
  // 2.0: "Ausrichtung" – a phone with a turn arrow
  phone:
    '<rect x="7.2" y="3" width="9.6" height="18" rx="2.2"/>' +
    '<path d="M10.6 18.2h2.8" opacity=".7"/>' +
    '<path d="M19.8 7.6a7.6 7.6 0 0 1 0 8.8M18.2 15.2l1.6 1.4 1.4-1.6" opacity=".85"/>',
  swap:
    '<path d="M4.4 8.4h14.2M15.2 5l3.4 3.4-3.4 3.4"/>' +
    '<path d="M19.6 15.6H5.4M8.8 12.2l-3.4 3.4L8.8 19"/>',
  edit:
    '<path d="M4.6 19.4l1-4.3L15.4 5.3a2 2 0 0 1 2.8 0l.5.5a2 2 0 0 1 0 2.8L8.9 18.4z"/>' +
    '<path d="M13.6 7.1l3.3 3.3M4.6 19.4h14.8" opacity=".7"/>',
  user: '<circle cx="12" cy="8.4" r="4"/><path d="M4.4 20.4c.9-4 3.9-6.2 7.6-6.2s6.7 2.2 7.6 6.2"/>',
  // 2.0: the skin bar's "more in the shop" chip
  plus: '<path d="M12 5v14M5 12h14"/>',
  sparkle:
    '<path d="M12 2.8l2.1 6.6 6.6 2.1-6.6 2.1L12 20.2l-2.1-6.6-6.6-2.1 6.6-2.1z"/>' +
    `<circle cx="19.4" cy="4.6" r="1.1"${F}/><circle cx="4.6" cy="19.4" r="1.1"${F}/>`,

  // Stage 3: enemies for the collection book (their in-game shapes)
  glitch:
    `<path d="${ngon(12, 13, 8.6, 3)}"/>` +
    '<path d="M2.6 9.6h4.6M16.8 16.4h4.6M15.2 7.4h3" opacity=".6"/>' +
    `<circle cx="12" cy="14.6" r="1.4"${F}/>`,
  brute: '<rect x="4.4" y="4.4" width="15.2" height="15.2" rx="2.2"/><rect x="8.8" y="8.8" width="6.4" height="6.4" rx="1.2"/>',
  dasher:
    '<path d="M20.6 3.4 13.4 20l-2.2-7.2L4 10.6z"/>' +
    '<path d="M2.8 16.2l3.4-1.4M4.4 20.4l3.6-2.6" opacity=".6"/>',
  shooter:
    `<path d="${ngon(12, 12, 8.8, 6)}"/>` +
    '<circle cx="12" cy="12" r="3.4"/>' +
    `<circle cx="12" cy="12" r="1.2"${F}/>`,
  splitter:
    '<path d="M12 2.8 21.2 12 12 21.2 2.8 12z"/>' +
    '<path d="M12 2.8v18.4" stroke-dasharray="2.2 2"/>',
  boss1:
    `<path d="${ngon(12, 12, 9.6, 6)}"/>` +
    '<path d="M5.2 12c2-3 4.3-4.4 6.8-4.4s4.8 1.4 6.8 4.4c-2 3-4.3 4.4-6.8 4.4S7.2 15 5.2 12z"/>' +
    `<circle cx="12" cy="12" r="1.9"${F}/>`,
  boss2:
    '<circle cx="12" cy="12" r="8.8"/>' +
    '<circle cx="12" cy="12" r="3.6"/>' +
    `<path d="${rays(12, 12, 4.6, 7, 8, -90)}"/>`,
  boss3:
    '<path d="M12 20.6s-8.2-4.8-8.2-10.8A4.6 4.6 0 0 1 12 6.9a4.6 4.6 0 0 1 8.2 2.9c0 6-8.2 10.8-8.2 10.8z"/>' +
    '<path d="M12 9.6l2.4 3-2.4 3-2.4-3z"/>' +
    `<circle cx="12" cy="12.6" r=".9"${F}/>`,
  // 2.0 Phase 4: PHALANX – a hexagon behind its front shield
  phalanx:
    `<path d="${ngon(13.4, 12, 7.2, 6)}"/>` +
    '<path d="M6.2 4.6a10.4 10.4 0 0 0 0 14.8" stroke-width="2.6"/>' +
    `<circle cx="13.4" cy="12" r="1.8"${F}/>`,
  // 2.0: ION-STURM – the spark, the weaver with its trail, TEMPEST's storm eye with a bolt
  funke:
    '<path d="M13.4 3.2l1.4 6.2 6 1.6-6 1.6-1.4 6.2-1.4-6.2-6-1.6 6-1.6z"/>' +
    '<path d="M2.8 7.2l2.6 1.8-2 1.6 2.6 1.8" opacity=".6"/>',
  weber:
    '<path d="M21 9.8 12.6 4l1.6 5.8-1.6 5.8L21 9.8z"/>' +
    '<path d="M12.6 9.8H9.4" opacity=".7"/>' +
    '<path d="M2.6 17.6c1.8-2 3.2 2 5 0s3.2 2 5 0 3.2 2 5 0" opacity=".6"/>',
  boss4:
    '<circle cx="12" cy="12" r="8.8"/>' +
    '<path d="M13.4 5.6 8.8 12.4h3.4l-1.6 6 4.6-6.8h-3.4z"/>' +
    `<circle cx="12" cy="12" r="11" opacity=".35"/>`,

  // Stage 4: KERNBOOST (credit sink, 2.0: up to level 25) – a spinning turbine with a spark; Vollbild (settings)
  turbo:
    `<path d="${arc(12, 12, 9, -28, 242)}"/>` +
    [0, 72, 144, 216, 288]
      .map((a) => {
        const [x0, y0] = polar(12, 12, 2.3, a);
        const [qx, qy] = polar(12, 12, 6.2, a - 14);
        const [x1, y1] = polar(12, 12, 6.6, a + 52);
        return `<path d="M${r2(x0)} ${r2(y0)}Q${r2(qx)} ${r2(qy)} ${r2(x1)} ${r2(y1)}"/>`;
      })
      .join('') +
    `<circle cx="12" cy="12" r="1.25"${F}/>` +
    '<path d="M19.6 1.6 16.6 5.3h3l-2.5 3.4"/>',
  fullscreen: '<path d="M4 9.2V4h5.2M14.8 4H20v5.2M20 14.8V20h-5.2M9.2 20H4v-5.2"/>' + '<path d="M9 9l-3.2-3.2M15 9l3.2-3.2M15 15l3.2 3.2M9 15l-3.2 3.2" opacity=".55"/>',

  // 2.0 Phase 5: special abilities (CONFIG.abilities[id].icon) – NEON NOVA: a burst inside its shock
  // ring, the outer wave breaking up; PHANTOM DASH: a chevron with its afterimage and speed lines;
  // VOID STORM: a spiral vortex with debris
  nova:
    `<path d="${star(12, 12, 8, 4.9, 2.1, -90)}"${F}/>` +
    '<circle cx="12" cy="12" r="7.3"/>' +
    `<path d="${[0, 1, 2, 3, 4, 5, 6, 7].map((k) => arc(12, 12, 10.4, -78 + 45 * k, -57 + 45 * k)).join('')}" opacity=".6"/>`,
  dash:
    '<path d="M13.2 5.4 19.8 12l-6.6 6.6"/>' +
    '<path d="M8.2 5.4 14.8 12l-6.6 6.6" opacity=".5"/>' +
    '<path d="M2.4 8.8h4.2M2.4 15.2h4.2M4 12h3" opacity=".7"/>',
  storm:
    `<path d="${spiral(12, 12, 0.9, 9.4, 2.2, 200)}"/>` +
    `<circle cx="12" cy="12" r="1.2"${F}/>` +
    `<circle cx="20.4" cy="5.6" r="1.1"${F}/><circle cx="3.8" cy="18.8" r=".9"${F}/>`,
};

// Same glyphs under the stage-2 ids (kept as real ids so ICON_IDS lists them).
S.gear = S.settings;
S.home = S.menu;

const ALIAS = {
  hp: 'heal',
  health: 'heal',
  kills: 'skull',
  kill: 'skull',
  time: 'clock',
  timer: 'clock',
  credit: 'credits',
  sfx: 'sound',
  control: 'joystick',
  showFps: 'fps',
  vibrate: 'vibration',
  extract: 'portal',
  quit: 'flag',
  unlocked: 'unlock',
  locked: 'lock',
  miniBoss: 'hunter',
  zoneBoss: 'boss',
  shuffle: 'reroll',
  good: 'check',
  epic: 'star',
  resume: 'play',
  level: 'star',
  evolution: 'evolve',
  up: 'arrowUp',
  down: 'arrowDown',
  left: 'arrowLeft',
  right: 'arrowRight',
  // stage 3
  calendar: 'daily',
  login: 'gift',
  offer: 'gift',
  starter: 'gift',
  collection: 'book',
  achievements: 'trophy',
  achievement: 'trophy',
  battlepass: 'pass',
  skin: 'palette',
  skins: 'palette',
  pass_premium: 'crown',
  video: 'ad',
  rewarded: 'ad',
  edit_name: 'edit',
  name: 'user',
  purchases: 'restore',
  // enemy shapes (CONFIG.enemies[type].shape) and stage-2 boss types
  tri: 'glitch',
  square: 'brute',
  arrow: 'dasher',
  hex: 'shooter',
  diamond: 'splitter',
  // mission stats (CONFIG.missions.pool[i].stat / id)
  extractions: 'portal',
  survive: 'clock',
  miniBossKills: 'hunter',
  bossKills: 'boss',
  creditsKept: 'credits',
  bestCombo: 'combo',
  evolutions: 'evolve',
  evolve: 'evolve',
  runs: 'play',
  chests: 'chest',
  chestsOpened: 'chest',
  dailyRuns: 'daily',
  extractHeat: 'heat',
  // stage 4
  overclockShop: 'turbo',
  overdrive: 'turbo',
  vollbild: 'fullscreen',
};

const cache = new Map();

/** All icon ids (without aliases), e.g. for an icon sheet. */
export const ICON_IDS = Object.keys(S);

export function hasIcon(id) {
  return Object.prototype.hasOwnProperty.call(S, id) || Object.prototype.hasOwnProperty.call(ALIAS, id);
}

/**
 * Inline SVG string for `id`.
 * @param {string} id      icon key (weapon/evolution/passive id or a general symbol)
 * @param {string} [color] CSS colour; default currentColor
 * @param {{ glow?: boolean, cls?: string, label?: string }} [opts]
 */
export function icon(id, color, opts) {
  const glow = !(opts && opts.glow === false);
  const cls = opts && opts.cls ? ' ' + String(opts.cls).replace(/[^\w -]/g, '') : '';
  const label = opts && opts.label ? String(opts.label) : '';
  const col = color ? safeColor(color) : '';
  const key = id + '|' + col + '|' + (glow ? 1 : 0) + '|' + cls + '|' + label;
  let svg = cache.get(key);
  if (svg !== undefined) return svg;
  const name = S[id] !== undefined ? id : ALIAS[id] !== undefined ? ALIAS[id] : 'fallback';
  const body = S[name];
  const a11y = label
    ? ` role="img" aria-label="${label.replace(/[<>"&]/g, '')}"`
    : ' aria-hidden="true" focusable="false"';
  svg =
    `<svg class="vr-icon i-${name}${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor"` +
    ` stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" overflow="visible"` +
    (col ? ` style="color:${col}"` : '') +
    a11y +
    '>' +
    (glow ? `<g class="vr-icon-glow" stroke-width="4.8" opacity=".24">${body}</g>` : '') +
    body +
    '</svg>';
  cache.set(key, svg);
  return svg;
}
