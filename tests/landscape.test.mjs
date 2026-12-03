// 2.0 "Ausrichtung: Querformat" (user request 02.12.2026): the run's fixed simulation frame turns by
// 90° (world.frame), portrait stays exactly as before, the setting lives in the profile, and the
// landscape stylesheet never touches portrait.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CONFIG } from '../src/config.js';
import * as G from '../src/game/index.js';
import { makeFrame } from '../src/game/world.js';
import { spawnPointAt } from '../src/game/spawner.js';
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
