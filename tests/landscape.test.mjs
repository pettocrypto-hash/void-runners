// 2.0 "Ausrichtung: Querformat" (user request 02.12.2026): the run's fixed simulation frame turns by
// 90° (world.frame), portrait stays exactly as before, the setting lives in the profile, and the
// landscape stylesheet never touches portrait. Portals and the VOID-HERZ teleport respect the frame;
// the portals also stay clear of the HUD with the boss bar, where the stylesheets put its bottom edge.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CONFIG } from '../src/config.js';
import { TAU } from '../src/core/math.js';
import * as G from '../src/game/index.js';
import { makeFrame } from '../src/game/world.js';
import { spawnPointAt } from '../src/game/spawner.js';
import { spawnBossAt, updateBosses } from '../src/game/bosses.js';
import { fitDirection, openFinalPortal, openPortalNow, updateExtraction } from '../src/game/extraction.js';
import { DEFAULT_SETTINGS, PROFILE_VERSION, defaultProfile as createProfile, migrateProfile, normalizeProfile, setSetting } from '../src/meta/profile.js';
import { createUI } from '../src/ui/ui.js';
import { createDocument, installDom, matchesSelector } from './fake-dom.mjs';
import { loadCss, valueOf } from './css-cascade.mjs';

const DT = 1 / 60;
const V = CONFIG.view;
const LANDSCAPE_PHONES = [{ w: 640, h: 360 }, { w: 780, h: 360 }, { w: 844, h: 390 }]; // the lowest ones

/**
 * Where the real HUD (src/ui in tests/fake-dom.mjs, every chip on, the daily score beside the timer)
 * ends on each w × h screen, in CSS px from the top, without and with the boss bar → [{ env, calm,
 * boss }]. The stylesheets' cascade (tests/css-cascade.mjs) stacked the way the browser lays the HUD
 * out: px heights (border-box), padding and margins, a flex row's tallest item, the items of a block
 * or flex column one under the other, grid rows from grid-template-areas (the tallest one-row item;
 * one that spans rows must fit them), text lines (font-size × line-height), em-sized icons. Anything
 * else throws, so a new kind of size in the HUD fails the test instead of measuring wrong. Safe areas
 * are 0 (a landscape phone's cutout is at the side).
 */
function hudBottoms(landscape, screens) {
  const css = loadCss();
  const dom = installDom();
  try {
    const hud = (boss) => {
      const doc = createDocument();
      globalThis.document = doc;
      if (landscape) doc.documentElement.className = 'vr-landscape';
      const root = doc.createElement('div');
      root.id = 'ui';
      doc.body.appendChild(root);
      const ui = createUI(root, { config: CONFIG });
      const w = G.createWorld({ seed: 'hud', landscape, heat: 10 });
      if (boss) {
        spawnBossAt(w, 'hunter', 1, w.player.x + 200, w.player.y); // JÄGER, as at 2:00
        updateBosses(w, 1e-9);
      }
      ui.hud.show();
      ui.hud.update(w);
      ui.hud.setDailyScore(12345);
      const el = doc.querySelector('.vr-hud');
      assert.equal(el.classList.contains('has-boss'), boss, 'the boss bar is shown with a boss');
      return el;
    };
    const calm = hud(false);
    const boss = hud(true);
    // a lookup only goes through the rules that can match the element (the same winner, much faster)
    const mine = new Map();
    const rules = (el) => {
      if (!mine.has(el)) mine.set(el, css.filter((r) => r.selectors.some((s) => matchesSelector(el, s, { dynamic: true }))));
      return mine.get(el);
    };
    return screens.map((env) => ({ env, calm: cssBottom(rules, calm, env), boss: cssBottom(rules, boss, env) }));
  } finally {
    dom.restore();
  }
}

/** The bottom edge (CSS px) of the element `hud` on screen env, see hudBottoms (rules(el): its rules). */
function cssBottom(rules, hud, env) {
  const v = (el, prop) => valueOf(rules(el), el, prop, env);
  const sum = (list) => list.reduce((a, b) => a + b, 0);
  const fontSize = (el) => {
    for (let e = el; e; e = e.parentElement) {
      const f = v(e, 'font-size');
      if (f === undefined) continue;
      if (!/^[\d.]+px$/.test(f)) throw new Error(`.${e.className}: font-size ${f}`);
      return parseFloat(f);
    }
    return 16;
  };
  const len = (el, prop) => {
    const s = v(el, prop);
    if (s === undefined || s === 'auto') return null;
    if (s === '0') return 0;
    const m = /^(?:calc\(var\(--vr-sa[trbl]\) \+ )?([\d.]+)(px|em)\)?$/.exec(s); // safe-area insets 0
    if (!m) throw new Error(`.${el.className}: ${prop} ${s}`);
    return m[2] === 'em' ? Number(m[1]) * fontSize(el) : Number(m[1]);
  };
  const lineHeight = (el) => {
    for (let e = el; e; e = e.parentElement) {
      const l = v(e, 'line-height');
      if (l !== undefined) return /^[\d.]+$/.test(l) ? Number(l) * fontSize(el) : len(e, 'line-height');
    }
    throw new Error(`.${el.className}: line-height normal`);
  };
  // the children that take part in the layout (display: contents hands its own over)
  const flow = (el) =>
    [...el.children].flatMap((c) => {
      const d = v(c, 'display');
      if (d === 'none' || /^(absolute|fixed)$/.test(v(c, 'position') || '')) return [];
      return d === 'contents' ? flow(c) : [c];
    });
  const outer = (el) => (len(el, 'margin-top') || 0) + height(el) + (len(el, 'margin-bottom') || 0);
  const height = (el) => {
    const h = len(el, 'height');
    if (h !== null) return h;
    for (const b of ['border', 'border-top', 'border-bottom', 'border-width']) {
      if (!/^(none|0)?$/.test(v(el, b) || '')) throw new Error(`.${el.className}: a border around content`);
    }
    return Math.max(len(el, 'min-height') || 0, (len(el, 'padding-top') || 0) + content(el) + (len(el, 'padding-bottom') || 0));
  };
  const grid = (el, kids) => {
    const rows = [...String(v(el, 'grid-template-areas') || '').matchAll(/'([^']*)'|"([^"]*)"/g)].map((m) => (m[1] ?? m[2]).trim().split(/\s+/));
    if (rows.length === 0) {
      // no areas: one auto-placed row (portrait .vr-hud-row)
      const cols = String(v(el, 'grid-template-columns')).trim().split(/\s+(?![^(]*\))/).length;
      if (kids.length > cols) throw new Error(`.${el.className}: ${kids.length} items in ${cols} columns`);
      return Math.max(0, ...kids.map(outer));
    }
    const gap = len(el, 'row-gap') || 0;
    const size = rows.map(() => 0);
    const spans = [];
    for (const k of kids) {
      const area = v(k, 'grid-area');
      const at = rows.flatMap((r, i) => (r.includes(area) ? [i] : []));
      if (at.length === 0) throw new Error(`.${k.className}: area ${area} not in the template`);
      if (at.length === 1) size[at[0]] = Math.max(size[at[0]], outer(k));
      else spans.push([k, at]);
    }
    for (const [k, at] of spans) assert.ok(outer(k) <= sum(at.map((i) => size[i])) + gap * (at.length - 1), `.${k.className} fits its rows`);
    // the visible end: the bottom of the last row with an item (an empty last row adds only its gap)
    let last = size.length - 1;
    while (last > 0 && size[last] === 0) last--;
    return sum(size.slice(0, last + 1)) + gap * last;
  };
  const content = (el) => {
    const d = v(el, 'display') || '';
    const kids = flow(el);
    if (d === 'grid') return grid(el, kids);
    if (kids.length === 0) return el.textContent.trim() ? lineHeight(el) : 0;
    const hs = kids.map(outer);
    if (/flex/.test(d)) {
      if (/column/.test(v(el, 'flex-direction') || '')) return sum(hs) + (len(el, 'row-gap') || 0) * (hs.length - 1);
      if (/^wrap/.test(v(el, 'flex-wrap') || '')) throw new Error(`.${el.className}: a flex row that wraps`);
      return Math.max(...hs);
    }
    // a block: its items one under the other (none of them inline, none with a bottom margin to collapse)
    for (const k of kids) {
      const kd = v(k, 'display') || (k.localName === 'div' ? 'block' : 'inline');
      if (!/^(block|flex|grid)$/.test(kd) || len(k, 'margin-bottom')) throw new Error(`.${k.className}: not a plain block in .${el.className}`);
    }
    return sum(hs);
  };
  return (len(hud, 'padding-top') || 0) + content(hud);
}

/** World units clear above the player (the screen's centre) under a HUD that ends `bottom` CSS px down. */
const clearAbove = (env, bottom) => ((env.h / 2 - bottom) * V.width) / Math.min(env.w, env.h);

test('frame: portrait is CONFIG.view as in 1.x, landscape the same frame turned by 90°', () => {
  const p = makeFrame(false);
  assert.deepEqual(p, {
    landscape: false,
    spawnHW: V.simWidth / 2,
    spawnHH: V.simHeight / 2,
    leashHW: V.simWidth / 2,
    leashHH: Math.min(V.simHeight, V.safeHeight) / 2,
    attackHW: V.simWidth / 2,
    up: V.safeUp,
    down: V.safeDown,
    orbit: V.simWidth / 2,
    aimW: CONFIG.targeting.dailyView.w,
    aimH: CONFIG.targeting.dailyView.h,
  });
  const l = makeFrame(true);
  assert.equal(l.landscape, true);
  assert.equal(l.spawnHW, p.spawnHH, 'spawn frame turned');
  assert.equal(l.spawnHH, p.spawnHW);
  assert.equal(l.leashHW, p.leashHH, 'boss leash turned');
  assert.equal(l.leashHH, p.leashHW);
  assert.equal(l.aimW, p.aimH, 'daily auto-aim box turned');
  assert.equal(l.aimH, p.aimW);
  // the attack frame: about the same area as portrait (no orientation is easier), inside the
  // narrowest landscape screen (711 × 400 units: ±355 sideways, ±200 up and down)
  const area = (f) => 2 * f.attackHW * (f.up + f.down);
  assert.ok(Math.abs(area(l) / area(p) - 1) < 0.05, `attack area ${area(l)} vs ${area(p)}`);
  assert.ok(l.attackHW < 355 && l.up < 200 && l.down < 200);
  assert.ok(l.orbit <= l.attackHW && l.orbit <= (l.up + l.down) / 2, 'shooters keep their orbit on screen');
  assert.equal(G.createWorld({ seed: 'f' }).frame.landscape, false, 'portrait by default');
  assert.equal(G.createWorld({ seed: 'f', landscape: true }).frame.landscape, true);
});

test('frame: in landscape every spawn point lies outside the screen (no enemy pops up in view)', () => {
  // the widest supported phone in landscape: 19.5:9 → 866 × 400 units
  const w = G.createWorld({ seed: 'spawn', landscape: true, view: { w: 866, h: 400 } });
  const out = { x: 0, y: 0 };
  for (let i = 0; i < 360; i++) {
    spawnPointAt(w, (i / 360) * Math.PI * 2, 0, out);
    const dx = Math.abs(out.x - w.player.x);
    const dy = Math.abs(out.y - w.player.y);
    assert.ok(dx > 433 || dy > 200, `angle ${i}°: ${dx.toFixed(0)}, ${dy.toFixed(0)} is on screen`);
  }
});

test('fitDirection (portals, VOID-HERZ teleport): a direction that fits stays, a steeper one folds flatter in its own quadrant, uniform draws stay uniform', () => {
  const out = { x: 0, y: 0 };
  // the landscape portal box: up and down shorter than minDist
  const { up, down } = CONFIG.portal.landscapeBox;
  const minD = CONFIG.portal.minDist;
  assert.ok(up < minD && down < minD, 'the box folds directions in both halves');
  const N = 36000;
  const bins = { up: new Array(12).fill(0), down: new Array(12).fill(0) };
  for (let i = 0; i < N; i++) {
    const c = Math.cos(((i + 0.5) / N) * TAU);
    const s = Math.sin(((i + 0.5) / N) * TAU);
    const fits = Math.abs(s) * minD <= (s < 0 ? up : down);
    assert.equal(fitDirection(c, s, up, down, minD, out), !fits, `draw ${i}`);
    const x = fits ? c : out.x;
    const y = fits ? s : out.y;
    assert.ok(Math.abs(Math.hypot(x, y) - 1) < 1e-12, `draw ${i}: a unit direction`);
    assert.ok(x * c >= 0 && y * s >= 0, `draw ${i}: side or half changed`);
    const edge = y < 0 ? up : down;
    assert.ok(Math.abs(y) * minD <= edge + 1e-9, `draw ${i}: still too steep`);
    // elevation over the fitting range of its half, in 12 bins
    const h = y < 0 ? bins.up : bins.down;
    h[Math.min(11, Math.floor((Math.asin(Math.abs(y)) / Math.asin(edge / minD)) * 12))]++;
  }
  for (const half of ['up', 'down']) {
    const n = bins[half].reduce((p, q) => p + q, 0);
    for (const b of bins[half]) assert.ok(Math.abs(b / (n / 12) - 1) < 0.02, `${half}: ${bins[half]} not uniform`);
  }
  // portrait: the portal box (150 / 230) and the teleport frame (120 / 240: the attack frame minus
  // VOID-HERZ's radius and 12, see bosses.js) fit every direction
  const m = CONFIG.bosses.boss3.radius + 12;
  for (let i = 0; i < 3600; i++) {
    const c = Math.cos((i / 3600) * TAU);
    const s = Math.sin((i / 3600) * TAU);
    assert.equal(fitDirection(c, s, CONFIG.portal.box.up, CONFIG.portal.box.down, CONFIG.portal.minDist, out), false);
    assert.equal(fitDirection(c, s, V.safeUp - m, V.safeDown - m, 120, out), false);
  }
});

test('where the HUD ends, from the stylesheets: portrait at the 118 / 156 CSS px measured in the browser (renderer.js), CONFIG.portal.box clear of it', () => {
  // the measurement the landscape portal box relies on, checked where the browser measured it
  const src = readFileSync(new URL('../src/render/renderer.js', import.meta.url), 'utf8');
  const constant = (name) => Number(new RegExp(`const ${name} = (\\d+);`).exec(src)[1]);
  const top = constant('HUD_TOP_CSS');
  const boss = constant('HUD_BOSS_CSS');
  for (const m of hudBottoms(false, [{ w: 360, h: 640 }, { w: 390, h: 844 }])) {
    assert.equal(m.calm, top, `portrait ${m.env.w} × ${m.env.h}: HUD_TOP_CSS`);
    assert.equal(m.boss, top + boss, `portrait ${m.env.w} × ${m.env.h}: HUD_TOP_CSS + HUD_BOSS_CSS with the boss bar`);
    const clear = clearAbove(m.env, m.boss);
    assert.ok(CONFIG.portal.box.up + CONFIG.portal.radius <= clear, `portrait ${m.env.w} × ${m.env.h}: the portal top under the HUD (${clear.toFixed(1)} clear)`);
  }
  // landscape: the compact HUD, and the boss bar under it (portals: next test)
  for (const m of hudBottoms(true, LANDSCAPE_PHONES)) assert.ok(m.calm > 0 && m.boss > m.calm && m.boss < m.env.h / 2, `landscape ${m.env.w} × ${m.env.h}: ${m.calm} / ${m.boss} px`);
});

test('portals in landscape: on screen, clear of the HUD with the boss bar, at least minDist away – the schedule over many seeds, every direction, the golden final portal', () => {
  const P = CONFIG.portal;
  const L = V.landscape;
  const r = P.radius;
  // the landscape frame lies inside the narrowest landscape screen (±355 × ±200, see the frame test).
  // Above the player the HUD with the boss bar decides (JÄGER and PHALANX come with the 2:00 and 4:00
  // portals, a boss can still be alive at the next one): the band it leaves on the lowest landscape
  // phones, from the stylesheets (2.0.1: the box reached safeUp 110, up to 14 units under the bar)
  const band = Math.min(...hudBottoms(true, LANDSCAPE_PHONES).map((m) => clearAbove(m.env, m.boss)));
  const check = (w, pt, what) => {
    const dx = pt.x - w.player.x;
    const dy = pt.y - w.player.y;
    assert.ok(dy - r >= -band - 1e-9, `${what}: top edge ${(dy - r).toFixed(1)} under the HUD (${band.toFixed(1)} clear above the player)`);
    assert.ok(dy + r <= L.safeDown + 1e-9, `${what}: bottom edge ${(dy + r).toFixed(1)} below the frame`);
    assert.ok(Math.abs(dx) + r <= L.attackHalfWidth + 1e-9, `${what}: side edge ${(Math.abs(dx) + r).toFixed(1)} off the frame`);
    assert.ok(Math.hypot(dx, dy) >= P.minDist - 1e-6, `${what}: ${Math.hypot(dx, dy).toFixed(1)} from the player`);
  };
  const b = P.landscapeBox;
  assert.ok(b.up + r <= band + 1e-9, `landscapeBox top ${b.up + r} under the HUD with the boss bar (${band.toFixed(1)} clear)`);
  assert.ok(b.down + r <= L.safeDown && b.x + r <= L.attackHalfWidth, 'landscapeBox inside the landscape frame');
  assert.ok(b.x >= P.minDist, 'room for minDist sideways (fitDirection needs it)');
  // scheduled portals: the real schedule, two rngEvents draws per slot
  for (let i = 0; i < 300; i++) {
    const w = G.createWorld({ seed: `land-portal-${i}`, landscape: true, view: { w: 866, h: 400 } });
    for (let slot = 0; slot < 4; slot++) {
      w.portal = null;
      w.time = w.nextPortalAt;
      updateExtraction(w, 0);
      check(w, w.portal, `seed ${i} portal ${slot + 1}`);
    }
  }
  // every direction and distance draw (the cheat portal takes its draws from the rng it is given)
  const w = G.createWorld({ seed: 'land-portal', landscape: true });
  let below = 0;
  for (let a = 0; a < 720; a++) {
    for (const v of [0, 0.5, 0.999999]) {
      const draws = [a / 720, v];
      const pt = openPortalNow(w, { next: () => draws.shift() });
      check(w, pt, `u ${a / 720}, v ${v}`);
      if (pt.y > w.player.y) below++;
      w.events.clear();
    }
  }
  assert.ok(below > 720 && below < 1440, `${below}/2160 below the player: the portals still open all around`);
  // the golden final portal: wherever the zone boss dies around the player
  for (let a = 0; a < 360; a += 2) {
    for (const d of [0, 20, 80, 130, 200, 320, 600]) {
      const x = w.player.x + Math.cos((a * Math.PI) / 180) * d;
      const y = w.player.y + Math.sin((a * Math.PI) / 180) * d;
      const pt = openFinalPortal(w, x, y);
      assert.equal(pt.final, true);
      check(w, pt, `final portal, boss dead at ${a}° / ${d}`);
      w.events.clear();
    }
  }
  // a death spot inside the box stays where it is
  const pt = openFinalPortal(w, w.player.x - 200, w.player.y + 40);
  assert.deepEqual([pt.x - w.player.x, pt.y - w.player.y], [-200, 40]);
});

test('portals in portrait: CONFIG.portal.box, the placement and the golden final portal exactly as in 1.x', () => {
  const P = CONFIG.portal;
  const b = P.box;
  const w = G.createWorld({ seed: 'portrait-portal' });
  for (let a = 0; a < 360; a++) {
    const u = a / 360;
    const v = ((a * 7) % 10) / 10;
    const draws = [u, v];
    const pt = openPortalNow(w, { next: () => draws.shift() });
    const c = Math.cos(u * TAU);
    const s = Math.sin(u * TAU);
    const tx = Math.abs(c) > 1e-6 ? b.x / Math.abs(c) : Infinity;
    const ty = Math.abs(s) > 1e-6 ? (s < 0 ? b.up : b.down) / Math.abs(s) : Infinity;
    const dmax = Math.min(tx, ty);
    const dmin = Math.min(P.minDist, dmax);
    const d = dmin + v * (dmax - dmin);
    assert.equal(pt.x, w.player.x + c * d, `u ${u}`);
    assert.equal(pt.y, w.player.y + s * d, `u ${u}`);
    w.events.clear();
  }
  // the golden final portal: the 1.x clamp (out to minDist, then x and y into the box)
  const p = w.player;
  for (let a = 0; a < 360; a += 3) {
    for (const dist of [0, 20, 80, 130, 200, 320, 600]) {
      const x = p.x + Math.cos((a * Math.PI) / 180) * dist;
      const y = p.y + Math.sin((a * Math.PI) / 180) * dist;
      const pt = openFinalPortal(w, x, y);
      let dx = x - p.x;
      let dy = y - p.y;
      let d = Math.sqrt(dx * dx + dy * dy);
      if (d < 1e-3) {
        dx = 0;
        dy = -1;
        d = 1;
      }
      if (d < P.minDist) {
        dx *= P.minDist / d;
        dy *= P.minDist / d;
      }
      dx = Math.max(-b.x, Math.min(b.x, dx));
      dy = Math.max(-b.up, Math.min(b.down, dy));
      assert.deepEqual([pt.x, pt.y], [p.x + dx, p.y + dy], `final portal, boss dead at ${a}° / ${dist}`);
      w.events.clear();
    }
  }
});

test('VOID-HERZ teleport: towards the drawn side and half, inside the attack frame, at least 120 from the player – portrait exactly as before, landscape too', () => {
  const zi = CONFIG.zones.findIndex((z) => z.boss === 'boss3');
  const k = CONFIG.bosses.boss3.patterns.findIndex((pat) => pat.kind === 'teleport');
  const dist = CONFIG.bosses.boss3.patterns[k].dist;
  for (const landscape of [false, true]) {
    const w = G.createWorld({ seed: 'blink', zoneIndex: zi, landscape });
    for (let i = 0; i < w.enemies.count; i++) w.enemies.items[i].alive = false;
    w.enemies.sweep();
    const p = w.player;
    const e = spawnBossAt(w, 'boss3', 2, p.x + 130, p.y);
    const s = w.bossState.slots[e.bossSlot];
    let drawn = NaN;
    const angle = w.rngBoss.angle.bind(w.rngBoss);
    w.rngBoss.angle = () => (drawn = angle());
    const F = w.frame;
    const hx = F.attackHW - e.r - 12;
    const up = F.up - e.r - 12;
    const down = F.down - e.r - 12;
    let exact = 0;
    let folded = 0;
    let above = 0;
    for (let i = 0; i < 4000; i++) {
      // the boss idle beside the player with only the teleport ready: the next update starts it
      e.x = p.x + 130;
      e.y = p.y;
      s.cds.fill(99);
      s.cds[k] = 0;
      s.act = -1;
      s.gap = 0;
      updateBosses(w, 1e-9);
      assert.equal(s.act, k, 'the teleport started');
      const dx = e.teleX - p.x;
      const dy = e.teleY - p.y;
      const d = Math.hypot(dx, dy);
      const where = `${landscape ? 'landscape' : 'portrait'}: drawn ${drawn.toFixed(4)}, target (${dx.toFixed(1)}, ${dy.toFixed(1)})`;
      assert.ok(d >= 120 - 1e-9 && d <= dist + 1e-9, `${where}: ${d.toFixed(1)} from the player`);
      assert.ok(Math.abs(dx) <= hx + 1e-9 && dy >= -up - 1e-9 && dy <= down + 1e-9, `${where}: outside the attack frame`);
      if (dy < 0) above++;
      const c = Math.cos(drawn);
      const sn = Math.sin(drawn);
      // always on the drawn side (left / right) and in the drawn half (above / below)
      assert.ok(dx * c >= 0 && dy * sn >= 0, `${where}: side or half changed`);
      if (Math.abs(sn) * 120 <= (sn < 0 ? up : down)) {
        // the drawn direction fits the frame: the 1.x placement exactly (dist along it, x and y clamped)
        const tx = Math.max(-hx, Math.min(hx, Math.cos(drawn) * dist));
        const ty = Math.max(-up, Math.min(down, Math.sin(drawn) * dist));
        assert.equal(e.teleX, p.x + tx, `${where}: x as before`);
        assert.equal(e.teleY, p.y + ty, `${where}: y as before`);
        exact++;
      } else folded++; // too steep for the frame: folded flatter
    }
    assert.ok(above > 1600 && above < 2400, `${landscape ? 'landscape' : 'portrait'}: ${above}/4000 above the player`);
    if (landscape) assert.ok(exact > 1000 && folded > 1000, `landscape: ${exact} exact, ${folded} folded`);
    else assert.equal(folded, 0, 'portrait fits every direction');
  }
});

function botRun(opts, seconds) {
  const w = G.createWorld({ seed: 'land-bot', zoneIndex: 0, ...opts });
  const inp = { mx: 0, my: 0 };
  const steps = Math.round(seconds / DT);
  for (let i = 0; i < steps && w.state !== 'dead'; i++) {
    if (w.state === 'levelup') {
      G.applyChoice(w, G.botChoose(w));
      continue;
    }
    if (w.state !== 'playing') break;
    G.botInput(w, inp);
    G.stepWorld(w, DT, inp);
  }
  return w;
}

test('a landscape run plays like a portrait one: deterministic, enemies come, the player fights', () => {
  const a = botRun({ landscape: true, view: { w: 866, h: 400 } }, 90);
  const b = botRun({ landscape: true, view: { w: 866, h: 400 } }, 90);
  assert.deepEqual(G.getRunSummary(a), G.getRunSummary(b), 'same seed, same run');
  const s = G.getRunSummary(a);
  assert.ok(s.kills > 50, `kills ${s.kills}`);
  assert.ok(s.level >= 5, `level ${s.level}`);
  const p = botRun({ view: { w: 400, h: 866 } }, 90);
  assert.notDeepEqual(G.getRunSummary(p), s, 'the turned frame is its own run');
});

test('a landscape run keeps its frame through the run snapshot', () => {
  const w = botRun({ landscape: true, view: { w: 866, h: 400 } }, 20);
  const back = G.restoreWorld(JSON.parse(JSON.stringify(G.snapshotWorld(w))));
  assert.ok(back, 'restored');
  assert.deepEqual(back.frame, w.frame);
  assert.equal(back.frame.landscape, true);
});

// 2.1 (user decision 04.12.2026): landscape is the default, portrait the option
test('setting "Ausrichtung": landscape by default, portrait kept once chosen, anything else landscape', () => {
  assert.equal(DEFAULT_SETTINGS.orientation, 'landscape');
  assert.equal(DEFAULT_SETTINGS.landscapeDefault, true);
  const p = createProfile();
  assert.equal(p.settings.orientation, 'landscape');
  assert.equal(p.settings.landscapeDefault, true, 'a new profile is born with the landscape default');
  assert.equal(setSetting(p, 'orientation', 'portrait'), true);
  assert.equal(p.settings.orientation, 'portrait');
  const loaded = normalizeProfile(JSON.parse(JSON.stringify(p)));
  assert.equal(loaded.settings.orientation, 'portrait', 'saved and loaded: the choice stays');
  assert.equal(normalizeProfile(JSON.parse(JSON.stringify(loaded))).settings.orientation, 'portrait', 'and again');
  assert.equal(setSetting(p, 'orientation', 'sideways'), true);
  assert.equal(p.settings.orientation, 'landscape', 'unknown values are the default');
  assert.equal(setSetting(p, 'orientation', 'landscape'), false, 'already there');
  // the mark is not a setting: nobody takes it back
  assert.equal(setSetting(p, 'landscapeDefault', false), false);
  assert.equal(p.settings.landscapeDefault, true);
});

test('2.1: a save from before the landscape default opens once in landscape – after that the choice is the player’s', () => {
  // every 2.0.x save stores 'portrait', chosen or not, and has no mark
  const old = createProfile();
  old.version = 3;
  old.settings.orientation = 'portrait';
  delete old.settings.landscapeDefault;
  delete old.mastery;
  delete old.weekly;
  delete old.relics; // 2.2
  const raw = JSON.parse(JSON.stringify(old));
  const p = migrateProfile(raw, 3);
  assert.equal(p.version, PROFILE_VERSION);
  assert.equal(p.settings.orientation, 'landscape', 'once: the new default');
  assert.equal(p.settings.landscapeDefault, true, 'marked');
  assert.equal(raw.settings.orientation, 'portrait', 'the loaded data itself is not changed');
  // every other setting stays exactly as it was
  const rest = (s) => Object.fromEntries(Object.entries(s).filter(([k]) => k !== 'orientation' && k !== 'landscapeDefault'));
  assert.deepEqual(rest(p.settings), rest(old.settings));
  // the player goes back to portrait: it stays, load after load
  assert.equal(setSetting(p, 'orientation', 'portrait'), true);
  let q = p;
  for (let i = 0; i < 3; i++) {
    q = normalizeProfile(JSON.parse(JSON.stringify(q)));
    assert.equal(q.settings.orientation, 'portrait', 'load ' + (i + 1));
    assert.equal(q.settings.landscapeDefault, true);
  }
  // a 2.0.x player who had chosen landscape keeps it; a version-4 save of an earlier 2.1 build (no mark) switches once too
  const land = JSON.parse(JSON.stringify(old));
  land.settings.orientation = 'landscape';
  assert.equal(migrateProfile(land, 3).settings.orientation, 'landscape');
  const dev = createProfile();
  dev.settings.orientation = 'portrait';
  delete dev.settings.landscapeDefault;
  const d = normalizeProfile(JSON.parse(JSON.stringify(dev)));
  assert.deepEqual([d.settings.orientation, d.settings.landscapeDefault], ['landscape', true]);
  // a broken mark is no mark; a 1.1.2 save (no key at all) starts in landscape
  for (const junk of [false, 'true', 1, null, {}]) {
    const j = createProfile();
    j.settings.orientation = 'portrait';
    j.settings.landscapeDefault = junk;
    assert.equal(normalizeProfile(j).settings.orientation, 'landscape', 'mark ' + JSON.stringify(junk));
  }
  const v1 = createProfile();
  delete v1.settings.orientation;
  delete v1.settings.landscapeDefault;
  assert.equal(normalizeProfile(v1).settings.orientation, 'landscape', 'a 1.1.2 save starts in landscape');
});

test('2.1: the app, the installed web app and the settings open in landscape by default', async () => {
  const read = (rel) => readFileSync(new URL('../' + rel, import.meta.url), 'utf8');
  // Android: the activity starts in landscape, and a start without a saved choice asks for landscape
  const manifest = read('android/app/src/main/AndroidManifest.xml');
  assert.match(manifest, /android:screenOrientation="sensorLandscape"/);
  assert.doesNotMatch(manifest, /android:screenOrientation="portrait"/);
  // 2.1 review: from Android 16 (targetSdk 36) the system ignores orientation locks on large screens (tablets,
  // unfolded foldables) – except for games. Without the category neither the default nor the setting holds there.
  assert.match(manifest, /<application\b[^>]*\sandroid:appCategory="game"/);
  const activity = read('android/app/src/main/java/io/github/pettocrypto_hash/voidrunners/MainActivity.java');
  assert.match(activity, /getBoolean\(VrSystemPlugin\.KEY_LANDSCAPE, true\)/);
  // the installed web app
  assert.equal(JSON.parse(read('manifest.webmanifest')).orientation, 'landscape');
  // main.js (Node cannot load it): its copy of the defaults and its fallback
  const main = read('src/main.js');
  assert.match(main, /const DEFAULT_SETTINGS = Object\.freeze\(\{[^}]*orientation: 'landscape'[^}]*landscapeDefault: true[^}]*\}\)/);
  assert.match(main, /if \(key === 'orientation'\) return value === 'portrait' \? 'portrait' : 'landscape';/);
  // the native plugins can arrive before the profile: the lock waits for the real choice (never the defaults),
  // or a portrait player's app would turn to landscape and back at every start
  assert.match(main, /nativePlugins = p;\n(?:\s*\/\/[^\n]*\n)*\s*if \(profile\) applyOrientation\(\);/);
  assert.doesNotMatch(main, /nativePlugins = p;\n\s*applyOrientation\(\);/);
  // the settings screen lists the default first
  const S = await import('../src/ui/screens/settings.js');
  const html = S.settingsRowsHtml(S.normalizeSettings({}), { orientation: true });
  const at = (v) => html.indexOf('data-key="orientation" data-value="' + v + '"');
  assert.ok(at('landscape') > 0 && at('portrait') > at('landscape'), 'Querformat first, Hochformat as the option');
  assert.match(html, /aria-checked="true" data-key="orientation" data-value="landscape"/);
  assert.match(html, /data-note="orientation">Das Handy quer halten</);
});

test('css/landscape.css: every rule is scoped to html.vr-landscape, and index.html loads it after ui.css', () => {
  const css = readFileSync(new URL('../css/landscape.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const selectors = [];
  const re = /([^{}]+)\{[^{}]*\}/g;
  let m;
  while ((m = re.exec(css)) !== null) for (const s of m[1].split(',')) if (s.trim()) selectors.push(s.trim());
  assert.ok(selectors.length > 40, `${selectors.length} selectors`);
  for (const s of selectors) assert.ok(s.startsWith('html.vr-landscape '), `unscoped selector: ${s}`);
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const ui = html.indexOf('css/ui.css');
  const land = html.indexOf('css/landscape.css');
  assert.ok(ui > 0 && land > ui, 'landscape.css after ui.css');
});

test('the settings screen offers "Ausrichtung" in the menu only, never in the pause', async () => {
  const S = await import('../src/ui/screens/settings.js');
  const state = S.normalizeSettings({ orientation: 'landscape' });
  assert.equal(state.orientation, 'landscape');
  assert.equal(S.normalizeSettings({}).orientation, 'landscape', '2.1: the default');
  assert.equal(S.normalizeSettings({ orientation: 'portrait' }).orientation, 'portrait');
  const menu = S.settingsRowsHtml(state, { orientation: true });
  assert.match(menu, /data-key="orientation" data-value="landscape"/);
  assert.match(menu, /aria-checked="true" data-key="orientation" data-value="landscape"/);
  const pause = S.settingsRowsHtml(state, {});
  assert.doesNotMatch(pause, /data-key="orientation"/);
});

test('safe areas: the probe measures all four insets – the stick on the right keeps clear of a right cutout (2.0.1)', async () => {
  const { parseCss } = await import('./css-cascade.mjs');
  const rules = parseCss(readFileSync(new URL('../css/style.css', import.meta.url), 'utf8'), 'css/style.css');
  const probe = rules.find((r) => r.selectors.includes('.safe-probe'));
  assert.ok(probe, '.safe-probe rule');
  for (const side of ['top', 'right', 'bottom', 'left']) {
    const d = probe.decls.find((x) => x.prop === `padding-${side}`);
    assert.ok(d && d.value === `env(safe-area-inset-${side}, 0px)`, `padding-${side} measures env(safe-area-inset-${side})`);
  }
  // main.js hands the right one to the input (input.setLayout(w, h, left, bottom, right))
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  assert.match(main, /input\.setLayout\(w, h, parseFloat\(cs\.paddingLeft\) \|\| 0, safeBottom, parseFloat\(cs\.paddingRight\) \|\| 0\)/);
});

test('2.0.2: under a native window (the Google Play purchase sheet, an ad) the app shows no rotate hint – without one it shows as before', () => {
  // the phone test of 2.0.1: in landscape the Play sheet turned the screen upright, and behind it the
  // game asked „Bitte ins Querformat drehen“ (the installed app is locked: such a turn is never the player's)
  const css = loadCss();
  const dom = installDom();
  try {
    const doc = createDocument();
    globalThis.document = doc;
    const hint = doc.createElement('div');
    hint.className = 'rotate-hint';
    doc.body.appendChild(hint);
    const html = doc.documentElement;
    const shows = (cls, env) => {
      html.className = cls;
      return valueOf(css, hint, 'display', env);
    };
    const upright = { w: 390, h: 844 }; // a touch phone (css-cascade: coarse pointer)
    const sideways = { w: 844, h: 390 };
    assert.equal(shows('vr-landscape', upright), 'flex', 'landscape setting, phone upright: the hint asks to turn it (web)');
    assert.equal(shows('vr-landscape vr-native-overlay', upright), 'none', 'under the Play sheet: it rests');
    assert.equal(shows('', sideways), 'flex', 'portrait setting, phone sideways: the hint (web)');
    assert.equal(shows('vr-native-overlay', sideways), 'none', 'under an ad: it rests');
    assert.equal(shows('vr-landscape', { w: 844, h: 390 }), 'none', 'held the right way: no hint at all');
    assert.equal(shows('', upright), 'none');
  } finally {
    dom.restore();
  }
  // main.js sets the class in the app only, for exactly as long as an overlay (a purchase, an ad) is open,
  // and no run pauses for the turn (the harness boots no native app, so the wiring is read from the source)
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  const body = (name) => {
    const at = main.indexOf('\nfunction ' + name + '(');
    assert.ok(at >= 0, name);
    return main.slice(at, main.indexOf('\n}\n', at));
  };
  assert.match(body('syncNativeOverlay'), /\n  if \(NATIVE_APP\) document\.documentElement\.classList\.toggle\('vr-native-overlay', overlayDepth > 0\);/);
  assert.match(body('runOverlay'), /\n  overlayDepth\+\+;\n  syncNativeOverlay\(\);/, 'set when a purchase sheet or an ad opens');
  assert.match(body('endOverlay'), /\n  overlayDepth = Math\.max\(0, overlayDepth - 1\);\n  syncNativeOverlay\(\);/, 'cleared when it closes');
  const changes = [...main.matchAll(/\n[ \t]*overlayDepth(?:\+\+|--|\s*[-+]?=(?!=))[^\n]*\n[ \t]*([^\n]*)/g)].map((m) => m[1].trim());
  assert.deepEqual(changes, ['syncNativeOverlay();', 'syncNativeOverlay();'], 'the depth changes nowhere else (the class could stick)');
  assert.match(body('rotateBlocked'), /\n  if \(botEnabled \|\| \(NATIVE_APP && overlayDepth > 0\)\) return false;/, 'no run pauses under a native window');
});

// 2.1 review: until main.js has booted the page had no layout class – it was a portrait page, and a phone held
// sideways (every start of the app now) showed "Bitte ins Hochformat drehen" over a game that wants landscape.
test('2.1: index.html sets the landscape class before the first paint – by the same rule as the profile', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const scripts = [...html.matchAll(/<script>([^]*?)<\/script>/g)].map((m) => ({ code: m[1], at: m.index }));
  const early = scripts.filter((s) => s.code.includes('vr-landscape'));
  assert.equal(early.length, 1, 'one early script sets the class');
  assert.ok(early[0].at < html.indexOf('<body'), 'in the head: it runs before anything is painted');
  assert.ok(early[0].at > html.indexOf('css/landscape.css'), 'after the stylesheets');
  const run = (saved, opts = {}) => {
    const cls = new Set();
    const localStorage = {
      getItem(key) {
        if (opts.throws) throw new Error('storage blocked');
        return key === 'voidrunners.save' ? saved : null;
      },
    };
    const document = { documentElement: { classList: { add: (c) => cls.add(c) } } };
    new Function('localStorage', 'document', early[0].code)(localStorage, document);
    return cls.has('vr-landscape');
  };
  const save = (settings) => {
    const p = createProfile();
    if (settings === null) delete p.settings;
    else {
      Object.assign(p.settings, settings);
      for (const k of Object.keys(settings)) if (settings[k] === undefined) delete p.settings[k];
    }
    return p;
  };
  const cases = [
    ['a new profile', save({})],
    ['portrait chosen in 2.1', save({ orientation: 'portrait' })],
    ['landscape chosen', save({ orientation: 'landscape' })],
    ['a 2.0.x save: portrait stored, no mark', save({ orientation: 'portrait', landscapeDefault: undefined })],
    ['a 2.0.x save that chose landscape', save({ orientation: 'landscape', landscapeDefault: undefined })],
    ['a broken mark', save({ orientation: 'portrait', landscapeDefault: 'true' })],
    ['an unknown value', save({ orientation: 'sideways' })],
    ['no settings at all', save(null)],
  ];
  for (const [name, p] of cases) {
    const want = normalizeProfile(JSON.parse(JSON.stringify(p))).settings.orientation === 'landscape';
    assert.equal(run(JSON.stringify(p)), want, name + ': the page agrees with the profile');
  }
  assert.equal(run(JSON.stringify(save({ orientation: 'portrait' }))), false, 'only a chosen portrait starts as a portrait page');
  // no save, a broken save, a blocked storage: the default
  assert.equal(run(null), true);
  assert.equal(run('{ not json'), true);
  assert.equal(run('null'), true);
  assert.equal(run('"text"'), true);
  assert.equal(run(null, { throws: true }), true);
});
