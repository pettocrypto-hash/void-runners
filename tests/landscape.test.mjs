// 2.0 "Ausrichtung: Querformat" (user request 02.12.2026): the run's fixed simulation frame turns by
// 90° (world.frame), portrait stays exactly as before, the setting lives in the profile, and the
// landscape stylesheet never touches portrait. Portals and the VOID-HERZ teleport respect the frame.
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
import { DEFAULT_SETTINGS, defaultProfile as createProfile, normalizeProfile, setSetting } from '../src/meta/profile.js';

const DT = 1 / 60;
const V = CONFIG.view;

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
  // the landscape portal box: 80 up, 100 down, minDist 120
  const up = 80;
  const down = 100;
  const minD = 120;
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

test('portals in landscape: on screen, clear of the HUD, at least minDist away – the schedule over many seeds, every direction, the golden final portal', () => {
  const P = CONFIG.portal;
  const L = V.landscape;
  const r = P.radius;
  // the landscape frame lies inside the narrowest landscape screen (±355 × ±200, see the frame test)
  // with the compact HUD's clear band (safeUp) above the player
  const check = (w, pt, what) => {
    const dx = pt.x - w.player.x;
    const dy = pt.y - w.player.y;
    assert.ok(dy - r >= -L.safeUp - 1e-9, `${what}: top edge ${(dy - r).toFixed(1)} under the HUD`);
    assert.ok(dy + r <= L.safeDown + 1e-9, `${what}: bottom edge ${(dy + r).toFixed(1)} below the frame`);
    assert.ok(Math.abs(dx) + r <= L.attackHalfWidth + 1e-9, `${what}: side edge ${(Math.abs(dx) + r).toFixed(1)} off the frame`);
    assert.ok(Math.hypot(dx, dy) >= P.minDist - 1e-6, `${what}: ${Math.hypot(dx, dy).toFixed(1)} from the player`);
  };
  const b = P.landscapeBox;
  assert.ok(b.up + r <= L.safeUp && b.down + r <= L.safeDown && b.x + r <= L.attackHalfWidth, 'landscapeBox inside the landscape frame');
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

test('setting "Ausrichtung": portrait by default, landscape kept, anything else portrait', () => {
  assert.equal(DEFAULT_SETTINGS.orientation, 'portrait');
  const p = createProfile();
  assert.equal(p.settings.orientation, 'portrait');
  assert.equal(setSetting(p, 'orientation', 'landscape'), true);
  assert.equal(p.settings.orientation, 'landscape');
  assert.equal(normalizeProfile(JSON.parse(JSON.stringify(p))).settings.orientation, 'landscape', 'saved and loaded');
  assert.equal(setSetting(p, 'orientation', 'sideways'), true);
  assert.equal(p.settings.orientation, 'portrait', 'unknown values are portrait');
  const old = createProfile();
  delete old.settings.orientation;
  assert.equal(normalizeProfile(old).settings.orientation, 'portrait', 'a 1.1.2 save starts in portrait');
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
  assert.equal(S.normalizeSettings({}).orientation, 'portrait');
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
