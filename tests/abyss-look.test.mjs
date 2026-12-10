// 2.3 A (PLAN-2.3.md, the preview of DER ABGRUND's own look and sound): what an abyss run looks and sounds like – and
// that it is a look only. CONFIG.abyss.look is display only: no file of the simulation, the meta layer, the shared
// ranking rules or the server reads it, and an abyss run plays the same with another look.
// - render/renderer.js: the block colour per depth (the HUD and the results card agree), the light per depth (none in
//   the first block, closing to its minimum and staying there), the streaks per depth and quality level, the cracked
//   floor's plates (a seamless tile); abyss frames on a recording canvas: the floor and the deep built once per block,
//   nothing built in a steady frame, the darkness in one pass (one hole, at most four black rects, every pixel once),
//   the streaks, the fall's text and a block's flash, the warden's lights out; the lowest quality level draws no deep;
//   reduced motion halves the streaks; a zone run draws none of it;
// - render/fx.js: a new depth starts the fall (slow motion, shake), a warden's gate puts the lights out – reduced
//   motion: neither shake nor slow motion;
// - ui/hud.js: the depth gauge (its model, and in the HUD: hidden outside the abyss); ui/screens/menu.js and the css:
//   the tile's streaks and ring (resting in battery idle and under a sheet, still with reduced motion);
//   ui/screens/results.js: the card in the block's colour with the depth big behind it (a plain colour only, the depth
//   as text);
// - services/audio.js: the five sounds (their LEVEL_DB trims, a part a phone speaker plays), audio.cue and its gaps,
//   audio.setMusicDepth (the music chain as before until asked, then a low-pass and a low shelf behind it, open again
//   outside the abyss), the fall's rumble and the warden's roar from the events;
// - main.js on the fake browser (a child process): __vr.abyssPreview(depth) and __vr.abyssWarden() – the depth, the fall,
//   the gauge, the music's depth, the darkness breathing in, the alarm, the warden, the heartbeat (only while played)
//   and the music open again in the menu.
// Normal, daily and weekly runs stay byte-identical: tests/run-golden.test.mjs and tests/balance-2.1.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createDocument, installDom } from './fake-dom.mjs';
import { loadCss, valueOf } from './css-cascade.mjs';

const clock = 1000; // the screens' tap guard reads performance.now() (src/ui/dom.js now)
Object.defineProperty(globalThis, 'performance', { configurable: true, writable: true, value: { now: () => clock } });
installDom();
const { CONFIG } = await import('../src/config.js');
const G = await import('../src/game/index.js');
const { killEnemy } = await import('../src/game/combat.js');
const R = await import('../src/render/renderer.js');
const { createFx } = await import('../src/render/fx.js');
const { LEVELS } = await import('../src/render/quality.js');
const { abyssGauge } = await import('../src/ui/hud.js');
const M = await import('../src/ui/models.js');
const { setConfig } = await import('../src/ui/data.js');
const { createUI } = await import('../src/ui/ui.js');
const { abyssTileHtml } = await import('../src/ui/screens/menu.js');
const { abyssCardHtml } = await import('../src/ui/screens/results.js');
const { createAudio } = await import('../src/services/audio.js');
const { defaultProfile } = await import('../src/meta/profile.js');
const { dayKey } = await import('../src/core/time.js');

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const A = CONFIG.abyss;
const LOOK = A.look;
const B = LOOK.blocks;
const CSS = loadCss();
const read = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const near = (actual, expected, tol, msg) => assert.ok(Math.abs(actual - expected) <= tol, `${msg}: ${actual} (expected ${expected} ± ${tol})`);

// --- CONFIG.abyss.look --------------------------------------------------------------------------------------------------

test('CONFIG.abyss.look (2.3 A): the abyss’s look in one place – five block colours (block 1 the abyss violet of 2.2), the floor, the deep, the streaks, the darkness after the first block, the fall, the warden, the heartbeat', () => {
  assert.deepEqual(Object.keys(LOOK), ['blocks', 'floor', 'deep', 'streaks', 'dark', 'fall', 'warden', 'heart']);
  assert.equal(B.length, 5);
  for (const c of B) assert.match(c, /^#[0-9a-f]{6}$/, c);
  assert.equal(new Set(B).size, 5, 'five different colours');
  assert.equal(B[0], '#b06bff', 'the violet of the tile, the chip and the card of 2.2');
  assert.ok(LOOK.dark.from > A.block, 'the first block plays in the light');
  assert.ok(LOOK.dark.min > 0 && LOOK.dark.min < LOOK.dark.start && LOOK.dark.step > 0);
  assert.ok(LOOK.dark.alpha > 0 && LOOK.dark.alpha <= 1 && LOOK.warden.alpha > 0 && LOOK.warden.alpha <= 1);
  assert.ok(LOOK.warden.light > 0 && LOOK.warden.light < LOOK.dark.min, 'the lights out leave less than the deepest light');
  assert.ok(LOOK.warden.alarm > 0 && LOOK.warden.alarm < A.every);
  assert.ok(LOOK.fall.slowMo[0] > 0 && LOOK.fall.slowMo[0] < 1 && LOOK.fall.slowMo[1] > 0 && LOOK.fall.slowMo[1] < LOOK.fall.time);
  assert.ok(LOOK.heart.below > 0 && LOOK.heart.below < 1 && LOOK.heart.fast > 0 && LOOK.heart.fast < LOOK.heart.slow);
  assert.ok(LOOK.streaks.count <= LOOK.streaks.max && LOOK.streaks.max <= 96, 'the renderer’s pool holds 96');
});

// --- render: the pure rules ---------------------------------------------------------------------------------------------

test('render 2.3 A: each block of five depths has its colour – 1–5 violet, 6–10 red, 11–15 acid, 16–20 ice, 21–25 pale gold, every deeper block the last; the HUD gauge and the results card use the same rule (a plain colour only)', () => {
  const at = (d) => R.abyssBlockColor(d, LOOK, A.block);
  assert.deepEqual([1, 5, 6, 10, 11, 15, 16, 20, 21, 25, 26, 60, 200].map(at), [B[0], B[0], B[1], B[1], B[2], B[2], B[3], B[3], B[4], B[4], B[4], B[4], B[4]]);
  assert.deepEqual([1, 5, 6, 11, 21, 26].map((d) => R.abyssBlockOf(d, A.block)), [1, 1, 2, 3, 5, 6]);
  setConfig(CONFIG);
  for (let d = 1; d <= 200; d++) assert.equal(M.abyssDepthColor(d), at(d), 'models.abyssDepthColor, depth ' + d);
  for (const bad of [0, -3, NaN, '11', 2.5, null]) assert.equal(M.abyssDepthColor(bad), B[0], 'no depth: block 1 – ' + bad);
  // a config of before 2.3 (no look) or an empty list: the abyss violet
  assert.equal(R.abyssBlockColor(11, null, 5), '#b06bff');
  assert.equal(R.abyssBlockColor(11, { blocks: [] }, 5), '#b06bff');
  try {
    setConfig({ ...CONFIG, abyss: { ...A, look: undefined } });
    assert.equal(M.abyssDepthColor(11), '#b06bff');
    setConfig({ ...CONFIG, abyss: { ...A, look: { ...LOOK, blocks: ['red;background:url(x)', ...B.slice(1)] } } });
    assert.equal(M.abyssDepthColor(3), '#b06bff', 'it goes into a style attribute: a plain colour only');
    assert.equal(M.abyssDepthColor(6), B[1]);
  } finally {
    setConfig(CONFIG);
  }
});

test('render 2.3 A: the light – no darkness in the first block, from depth 6 a light of 340 units closing by 35 a depth to 180 at depth 11, where it stays in every deeper block', () => {
  const r = (d) => R.abyssLight(d, LOOK);
  assert.deepEqual([1, 2, 3, 4, 5].map(r), [0, 0, 0, 0, 0]);
  assert.deepEqual([6, 7, 8, 9, 10].map(r), [340, 305, 270, 235, 200]);
  assert.deepEqual([11, 12, 15, 16, 21, 60, 200].map(r), [180, 180, 180, 180, 180, 180, 180]);
  for (let d = 7; d <= 200; d++) assert.ok(r(d) <= r(d - 1), 'it never opens again: depth ' + d);
  assert.equal(R.abyssLight(30, null), 0, 'no look: no darkness');
  assert.equal(R.abyssLight(30, {}), 0);
});

test('render 2.3 A: the streaks – 18 at depth 1, 3 more each depth, at most 72 on “Hoch”, 43 on “Mittel”, 22 on “Sparsam” (the quality level’s motes share); half as many with reduced motion', () => {
  const [high, medium, low] = LEVELS.map((q) => q.motes);
  const n = (d, s, calm = false) => R.abyssStreaks(d, LOOK, s, calm);
  assert.deepEqual([1, 2, 10, 19, 20, 60].map((d) => n(d, high)), [18, 21, 45, 72, 72, 72]);
  assert.deepEqual([1, 9, 10, 60].map((d) => n(d, medium)), [18, 42, 43, 43]);
  assert.deepEqual([1, 2, 3, 60].map((d) => n(d, low)), [18, 21, 22, 22]);
  assert.deepEqual([1, 21, 60].map((d) => n(d, high, true)), [9, 39, 72]);
  for (let d = 2; d <= 100; d++) for (const s of [high, medium, low]) assert.ok(n(d, s) >= n(d - 1, s), 'never fewer deeper down');
  assert.equal(R.abyssStreaks(5, null, 1, false), 18, 'no look: the defaults');
});

test('render 2.3 A: the cracked floor – the Voronoi plates of a seamless tile (together exactly the tile: every point of the torus in one plate), convex, about one in seven a hole into the deep; the same block, the same floor', () => {
  const area = (p) => {
    let s = 0;
    for (let i = 0; i < p.length; i += 2) {
      const j = (i + 2) % p.length;
      s += p[i] * p[j + 1] - p[j] * p[i + 1];
    }
    return s / 2;
  };
  const F = LOOK.floor;
  let holes = 0;
  let plates = 0;
  for (const seed of [1, 2, 3, 0x2c1b3c6d, 0x9e3779b1]) {
    const P = R.abyssPlates(F.cells, F.tile, F.void, seed);
    assert.equal(P.length, F.cells * F.cells);
    let sum = 0;
    for (const p of P) {
      assert.ok(p.pts.length >= 6, 'a polygon');
      const k = p.pts.length;
      for (let i = 0; i < k; i += 2) {
        const [ax, ay, bx, by, cx, cy] = [0, 1, 2, 3, 4, 5].map((o) => p.pts[(i + o) % k]);
        assert.ok((bx - ax) * (cy - by) - (by - ay) * (cx - bx) >= -1e-6, 'convex: every corner turns the same way');
      }
      sum += area(p.pts);
      holes += p.hole ? 1 : 0;
      plates++;
    }
    near(sum, F.tile * F.tile, 1e-6 * F.tile * F.tile, 'the plates cover the tile once (seed ' + seed + ')');
    assert.deepEqual(R.abyssPlates(F.cells, F.tile, F.void, seed), P, 'the same seed, the same plates');
  }
  assert.notDeepEqual(R.abyssPlates(6, 420, 0.14, 1), R.abyssPlates(6, 420, 0.14, 2), 'another block, another floor');
  assert.ok(holes / plates > 0.05 && holes / plates < 0.3, `holes: ${holes} of ${plates}`);
});

// --- render: abyss frames on a recording canvas -------------------------------------------------------------------------

/** A 2D context that records every call of its canvas (op, args, the fill / stroke / alpha / composite of the moment). */
function recorder(cv) {
  const st = { canvas: cv, globalAlpha: 1, globalCompositeOperation: 'source-over', fillStyle: '#000000', strokeStyle: '#000000', lineWidth: 1, font: '10px sans-serif', textAlign: 'start', textBaseline: 'alphabetic', filter: 'none', imageSmoothingEnabled: true, shadowBlur: 0, shadowColor: 'transparent', lineCap: 'butt', lineJoin: 'miter' };
  const grad = () => ({ addColorStop() {} });
  const special = {
    createLinearGradient: grad,
    createRadialGradient: grad,
    createConicGradient: grad,
    createPattern: () => ({ setTransform() {} }),
    measureText: (s) => ({ width: String(s).length * 6, actualBoundingBoxAscent: 7, actualBoundingBoxDescent: 2, actualBoundingBoxLeft: 0, actualBoundingBoxRight: String(s).length * 6 }),
    isPointInPath: () => false,
    getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }),
    getLineDash: () => [],
    isContextLost: () => false,
  };
  const fns = new Map();
  return new Proxy(st, {
    get(t, k) {
      if (k in special) return special[k];
      if (k in t) return t[k];
      if (typeof k !== 'string') return undefined;
      let f = fns.get(k);
      if (!f) {
        f = (...a) => {
          cv.log.push({ op: k, a, fill: t.fillStyle, stroke: t.strokeStyle, alpha: t.globalAlpha, comp: t.globalCompositeOperation });
        };
        fns.set(k, f);
      }
      return f;
    },
    set(t, k, v) {
      t[k] = v;
      return true;
    },
  });
}

/** A document whose canvases know which of the renderer's builders made them (their stack) and record their calls. */
function canvasDocument() {
  const made = [];
  // the renderer's builders by name and file (render/sprites.js has a buildHole of its own: the portal's)
  const by = (stack, name) => new RegExp(`at ${name} \\([^)]*render/renderer\\.js:`).test(stack.replace(/\\/g, '/'));
  const kindOf = (stack) => (by(stack, 'buildHole') ? 'hole' : by(stack, 'buildFloor') ? 'floor' : by(stack, 'buildDeep') ? 'deep' : by(stack, 'buildFallText') ? 'fall' : 'other');
  const canvas = (kind) => {
    const cv = { tagName: 'CANVAS', kind, width: 300, height: 150, style: {}, log: [] };
    cv.getContext = () => cv.ctx || (cv.ctx = recorder(cv));
    return cv;
  };
  const doc = {
    createElement(tag) {
      const cv = canvas(String(tag).toLowerCase() === 'canvas' ? kindOf(new Error().stack) : 'element');
      made.push(cv);
      return cv;
    },
  };
  return { doc, made, canvas, count: (kind) => made.filter((c) => c.kind === kind).length };
}

/** What one frame drew: the darkness (its hole, the black rects after it), the ground, the streaks of `color`, the fall. */
function frameFacts(log, W, H, color) {
  const at = log.findIndex((e) => e.op === 'drawImage' && e.a[0] && e.a[0].kind === 'hole');
  const holes = log.filter((e) => e.op === 'drawImage' && e.a[0] && e.a[0].kind === 'hole').length;
  const rects = [];
  if (at >= 0) for (let j = at + 1; j < log.length && log[j].op === 'fillRect' && log[j].fill === '#000000'; j++) rects.push(log[j].a);
  let cover = 0;
  let overlap = 0;
  if (at >= 0) {
    const [dx, dy, dw, dh] = log[at].a.slice(5, 9);
    const hole = [Math.max(0, dx), Math.max(0, dy), Math.min(W, dx + dw), Math.min(H, dy + dh)];
    cover = Math.max(0, hole[2] - hole[0]) * Math.max(0, hole[3] - hole[1]);
    const boxes = [hole, ...rects.map(([x, y, w, h]) => [x, y, x + w, y + h])];
    for (const [x, y, w, h] of rects) cover += w * h;
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const [a, b] = [boxes[i], boxes[j]];
        overlap += Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
      }
    }
  }
  return {
    holes,
    holeW: at >= 0 ? log[at].a[7] : 0,
    rects: rects.length,
    cover,
    overlap,
    floors: log.filter((e) => e.op === 'drawImage' && e.a[0] && e.a[0].kind === 'floor').length,
    deeps: log.filter((e) => e.op === 'drawImage' && e.a[0] && e.a[0].kind === 'deep').length,
    void: log.some((e) => e.op === 'fillRect' && e.fill === '#030108' && e.a[2] === W && e.a[3] === H),
    streaks: log.filter((e) => e.op === 'moveTo' && e.stroke === color && e.comp === 'lighter').length,
    falls: log.filter((e) => e.op === 'drawImage' && e.a[0] && e.a[0].kind === 'fall').length,
    flash: log.some((e) => e.op === 'fillRect' && e.fill === color && e.comp === 'lighter' && e.a[2] === W && e.a[3] === H),
  };
}

const ev = (...items) => ({ count: items.length, items: items.map((e) => ({ x: 0, y: 0, v: 0, a: 0, b: 0, ref: null, ...e })) });

test('render 2.3 A: abyss frames – the floor and the deep built once per block (nothing in a steady frame), the darkness in one pass (one hole, at most four black rects, every pixel once) from depth 6, the streaks in the block’s colour per quality level, the fall’s text and a block’s flash, the warden’s lights out; “Sparsam” draws no deep, reduced motion halves the streaks, a zone run draws none of it', () => {
  const env = canvasDocument();
  const before = globalThis.document;
  globalThis.document = env.doc;
  try {
    const main = env.canvas('main');
    const r = R.createRenderer(main, { config: CONFIG });
    r.resize(390, 844, 2);
    r.setQuality(LEVELS[0]);
    const slow = [];
    const fx = createFx({ sprites: r.sprites, camera: r.camera, config: CONFIG, onSlowMo: (s, d) => slow.push([s, d]) });
    const w = G.createWorld({ seed: 'look-frames', runId: 'look-frames', characterId: 'vex', abyss: true, view: { w: r.viewW, h: r.viewH } });
    let W = 780;
    let H = 1688;
    const frames = (n, color, dt = 1 / 60) => {
      let f = null;
      for (let i = 0; i < n; i++) {
        main.log.length = 0;
        fx.update(dt);
        r.draw(w, fx, null, 0, dt);
        f = frameFacts(main.log, W, H, color);
      }
      return f;
    };
    const ours = () => ['floor', 'deep', 'hole', 'fall'].map(env.count);

    // depth 1: the floor and the deep of block 1, built before the first frame (reset); no darkness yet
    r.reset(w);
    assert.deepEqual(ours(), [1, 1, 0, 0], 'reset builds block 1’s floor and deep');
    let f = frames(3, B[0]);
    assert.ok(f.floors >= 1 && f.deeps >= 1, 'the deep at its parallax, the floor over it');
    assert.equal(f.holes, 0, 'no darkness in the first block');
    assert.equal(f.streaks, R.abyssStreaks(1, LOOK, 1, false));
    frames(30, B[0]);
    assert.deepEqual(ours(), [1, 1, 0, 0], 'nothing built in a steady frame');

    // depth 6: block 2 – its floor and deep (once), the darkness closing in from the edge
    w.abyss.depth = 6;
    f = frames(1, B[1]);
    assert.deepEqual(ours(), [2, 2, 1, 0], 'block 2’s ground and the light’s hole, once');
    assert.equal(f.holes, 1);
    f = frames(240, B[1]);
    assert.deepEqual(ours(), [2, 2, 1, 0]);
    assert.deepEqual([f.holes, f.cover, f.overlap], [1, W * H, 0], 'one hole and its black rects: every pixel once');
    assert.ok(f.rects <= 4);
    assert.equal(f.streaks, R.abyssStreaks(6, LOOK, 1, false));
    for (const d of [7, 8, 9, 10]) {
      w.abyss.depth = d;
      frames(2, B[1]);
    }
    assert.deepEqual(ours(), [2, 2, 1, 0], 'the depths of a block share its ground');

    // depth 11: block 3, the light at its minimum (180 units → 1.7 × 180 × 1.95 px to the rim of the hole)
    w.abyss.depth = 11;
    f = frames(300, B[2]);
    assert.deepEqual(ours(), [3, 3, 1, 0]);
    near(f.holeW, 2 * 180 * 1.7 * r.pxPerUnit, 4, 'the hole’s size');
    assert.deepEqual([f.holes, f.rects, f.cover, f.overlap], [1, 2, W * H, 0], 'portrait: the black above and below the light');
    assert.equal(f.streaks, R.abyssStreaks(11, LOOK, 1, false));

    // the quality levels: “Mittel” keeps the deep with fewer streaks, “Sparsam” plain void under the holes
    w.abyss.depth = 21;
    f = frames(2, B[4]);
    assert.equal(f.streaks, 72, 'Hoch: at most 72');
    r.setQuality(LEVELS[1]);
    f = frames(2, B[4]);
    assert.equal(f.streaks, 43, 'Mittel');
    assert.ok(f.deeps >= 1 && !f.void);
    const built = ours();
    r.setQuality(LEVELS[2]);
    f = frames(2, B[4]);
    assert.equal(f.streaks, 22, 'Sparsam');
    assert.deepEqual([f.deeps, f.void], [0, true], 'no deep: the void in one fill');
    assert.deepEqual(ours(), [built[0] + 1, built[1], 1, 0], 'its floor again, without a deep');
    r.setQuality(LEVELS[0]);
    r.setReducedMotion(true);
    f = frames(2, B[4]);
    assert.equal(f.streaks, R.abyssStreaks(21, LOOK, 1, true), 'reduced motion: half as many');
    assert.equal(f.streaks, 39);
    r.setReducedMotion(false);

    // the fall to depth 11: slow motion and its text („TIEFE 11“ once, in block 3’s colour), the block’s flash
    w.abyss.depth = 11;
    frames(2, B[2]);
    fx.consume(ev({ type: 'abyssDepth', x: w.player.x, y: w.player.y, a: 11 }), w);
    assert.deepEqual(slow, [LOOK.fall.slowMo], 'the fall asks for its slow motion');
    f = frames(1, B[2]);
    assert.equal(env.count('fall'), 1);
    const text = env.made.find((c) => c.kind === 'fall');
    assert.deepEqual(text.log.filter((e) => e.op === 'fillText').map((e) => e.a[0]), ['TIEFE 11', 'TIEFE 11'], 'glow and core');
    assert.deepEqual([f.falls, f.flash], [1, true], 'a new block flashes in its colour');
    f = frames(Math.ceil(0.5 * LOOK.fall.time * 60), B[2]);
    assert.deepEqual([f.falls, f.flash], [1, false], 'the flash is over, the text still there');
    f = frames(Math.ceil(0.6 * LOOK.fall.time * 60), B[2]);
    assert.equal(f.falls, 0, 'the fall is over');
    assert.equal(env.count('fall'), 1, 'built once for its fall');
    w.abyss.depth = 12;
    fx.consume(ev({ type: 'abyssDepth', x: w.player.x, y: w.player.y, a: 12 }), w);
    f = frames(1, B[2]);
    assert.deepEqual([f.falls, f.flash], [1, false], 'not a block’s first depth: no flash');

    // the warden’s lights out at depth 5 (block 1’s last: no darkness of its own) of a new run: a small light at once,
    // gone after the warden came
    w.abyss.depth = 5;
    r.reset(w);
    fx.reset();
    f = frames(2, B[0]);
    assert.equal(f.holes, 0);
    fx.consume(ev({ type: 'abyssGate', x: w.player.x + 500, y: w.player.y, a: 1, ref: 'OVERSEER' }), w);
    f = frames(60, B[0]);
    assert.equal(f.holes, 1, 'the lights go out');
    near(f.holeW, 2 * LOOK.warden.light * 1.7 * r.pxPerUnit, 8, 'a small light');
    f = frames(Math.ceil((LOOK.warden.time + 4) * 60), B[0]);
    assert.equal(f.holes, 0, 'back to the first block’s light');

    // landscape: the black left and right of the light, the ground built again for the new size
    r.resize(844, 390, 2);
    W = 1688;
    H = 780;
    w.abyss.depth = 11;
    const floors = env.count('floor');
    f = frames(240, B[2]);
    assert.equal(env.count('floor'), floors + 1);
    assert.deepEqual([f.holes, f.rects, f.cover, f.overlap], [1, 2, W * H, 0], 'landscape: one pass');

    // a zone run: none of it – no ground, darkness or streaks of the abyss, nothing of it built
    const z = G.createWorld({ seed: 'look-zone', runId: 'look-zone', characterId: 'vex', zoneIndex: 0, view: { w: r.viewW, h: r.viewH } });
    r.reset(z);
    const zoneBuilt = ours();
    main.log.length = 0;
    for (let i = 0; i < 30; i++) r.draw(z, fx, null, 0, 1 / 60);
    const zf = frameFacts(main.log, W, H, B[0]);
    assert.deepEqual([zf.holes, zf.floors, zf.deeps, zf.void, zf.falls], [0, 0, 0, false, 0]);
    assert.deepEqual(ours(), zoneBuilt);
  } finally {
    globalThis.document = before;
  }
});

// --- fx ---------------------------------------------------------------------------------------------------------------

test('fx 2.3 A: a new depth starts the fall (look.fall: its time, slow motion, a shake), a warden’s gate the lights out and a red pulse where it comes (look.warden) – the last of a frame wins; reduced motion: no shake, no slow motion', () => {
  for (const reducedMotion of [false, true]) {
    const slow = [];
    const trauma = [];
    const sprite = () => ({ w: 1, h: 1 });
    const sprites = new Proxy({}, { get: () => sprite }); // (nothing is drawn here: whatever sprite an event asks for)
    const fx = createFx({ sprites, camera: { addTrauma: (v) => trauma.push(v) }, config: CONFIG, onSlowMo: (s, d) => slow.push([s, d]), reducedMotion });
    fx.consume(ev({ type: 'abyssDepth', a: 6 }, { type: 'abyssDepth', a: 7 }), null);
    assert.deepEqual([fx.abyssFall, fx.abyssDepth, fx.abyssOut], [LOOK.fall.time, 7, 0], 'the deepest depth of the frame');
    assert.deepEqual(slow, reducedMotion ? [] : [LOOK.fall.slowMo]);
    assert.equal(trauma.length, reducedMotion ? 0 : 1);
    fx.update(0.5);
    near(fx.abyssFall, LOOK.fall.time - 0.5, 1e-9, 'on presentation time');
    trauma.length = 0;
    fx.flashA = 0.8; // the boss's arrival flash of the same frame
    fx.consume(ev({ type: 'abyssGate', x: 120, y: -40, a: 1, ref: 'OVERSEER' }), null);
    assert.deepEqual([fx.abyssOut, fx.abyssPulse, fx.abyssPulseX, fx.abyssPulseY], [LOOK.warden.time, LOOK.warden.pulse, 120, -40]);
    assert.equal(fx.flashA, 0, 'no white flash in the dark');
    assert.equal(fx.warnA, 1);
    assert.equal(trauma.length, reducedMotion ? 0 : 1);
    if (!reducedMotion) near(trauma[0], LOOK.warden.shake, 1e-9, 'the warden’s strong shake');
    // 2.3 A review: the gate and its boss come in one batch (spawnBoss right after abyssGate) – the boss's own arrival
    // flash is swallowed as well (the reset runs after the loop)
    fx.consume(ev({ type: 'abyssGate', x: 120, y: -40, a: 1, ref: 'OVERSEER' }, { type: 'spawnBoss', x: 120, y: -40, a: 2, ref: 'OVERSEER' }), null);
    assert.equal(fx.flashA, 0, 'no white flash in the dark – the boss of the same batch included');
    assert.ok(fx.abyssOut > 0 && fx.abyssPulse > 0, 'the lights are out, the pulse beats');
    // a fall after the gate in one frame (the warden died at once): the fall wins, the lights come back
    fx.consume(ev({ type: 'abyssGate', x: 1, y: 2, a: 2 }, { type: 'abyssDepth', a: 11 }), null);
    assert.deepEqual([fx.abyssOut, fx.abyssPulse, fx.abyssDepth], [0, 0, 11]);
    // a gate after a fall: both
    fx.consume(ev({ type: 'abyssDepth', a: 15 }, { type: 'abyssGate', x: 3, y: 4, a: 3 }), null);
    assert.deepEqual([fx.abyssDepth, fx.abyssOut > 0, fx.abyssPulseX], [15, true, 3]);
    fx.update(10);
    assert.deepEqual([fx.abyssFall, fx.abyssOut, fx.abyssPulse], [0, 0, 0]);
    fx.consume(ev({ type: 'abyssDepth', a: 16 }), null);
    fx.reset();
    assert.deepEqual([fx.abyssFall, fx.abyssDepth, fx.abyssOut, fx.abyssPulse], [0, 0, 0, 0], 'a new run starts without them');
  }
});

// --- HUD: the depth gauge -----------------------------------------------------------------------------------------------

test('hud 2.3 A: the depth gauge model – the depth’s place in its block, how far its clock is, the gate (full), the alarm’s last seconds of a block’s last depth; off outside the abyss; written into the object it is given', () => {
  const g = (ab, alarm = LOOK.warden.alarm) => ({ ...abyssGauge(ab, A.every, A.block, alarm, null) });
  const off = { on: false, depth: 0, seg: 0, q: 0, gate: false, near: false };
  assert.deepEqual(g(null), off);
  assert.deepEqual(g(undefined), off);
  assert.deepEqual(g({ depth: 1, gate: 0, clock: 0 }), { on: true, depth: 1, seg: 0, q: 0, gate: false, near: false });
  assert.deepEqual(g({ depth: 3, gate: 0, clock: 300 }), { on: true, depth: 3, seg: 2, q: 0.5, gate: false, near: false });
  assert.deepEqual(g({ depth: 4, gate: 0, clock: 479 }), { on: true, depth: 4, seg: 3, q: 119 / 120, gate: false, near: false }, 'not the block’s last depth');
  assert.deepEqual(g({ depth: 5, gate: 0, clock: 597 }), { on: true, depth: 5, seg: 4, q: 117 / 120, gate: false, near: true }, 'the alarm’s 3 s');
  assert.equal(g({ depth: 5, gate: 0, clock: 596.5 }).near, false);
  assert.equal(g({ depth: 5, gate: 0, clock: 599 }, 0).near, false, 'no alarm: never near');
  assert.deepEqual(g({ depth: 5, gate: 1, clock: 600 }), { on: true, depth: 5, seg: 4, q: 1, gate: true, near: false }, 'the warden is due or alive');
  assert.deepEqual(g({ depth: 6, gate: 0, clock: 600 }), { on: true, depth: 6, seg: 0, q: 0, gate: false, near: false }, 'the next block');
  assert.deepEqual(g({ depth: 11, gate: 0, clock: 1260 }), { on: true, depth: 11, seg: 0, q: 0.5, gate: false, near: false });
  assert.deepEqual(g({ depth: 'x', gate: null, clock: NaN }), { on: true, depth: 1, seg: 0, q: 0, gate: false, near: false }, 'garbage: depth 1');
  const out = { on: false };
  assert.equal(abyssGauge({ depth: 2, gate: 0, clock: 130 }, A.every, A.block, 3, out), out, 'no allocation per frame');
  assert.equal(out.seg, 1);
});

const HUD_WORLD = {
  state: 'playing', time: 610, level: 20, xp: 23, xpToNext: 40, pendingLevelUps: 0, kills: 4000, credits: 600, heat: 0,
  combo: { count: 3, timer: 1.6, best: 31 }, player: { x: 0, y: 0, r: 13, hp: 250, maxHp: 250, alive: true },
  weapons: [{ id: 'plasma', level: 2, evolved: false }], passives: {}, rerolls: 2, retention: 0.3, nextPortalAt: 0, portal: null, bossBar: null,
  abilities: { nova: { cd: 2, max: 10, level: 1 }, dash: { cd: 0, max: 8, level: 1 }, storm: { cd: 5, max: 20, level: 1 } },
};

/** The game's UI on a fresh page (#app > #ui), portrait or landscape. */
function page(landscape = false) {
  const doc = createDocument();
  globalThis.document = doc;
  if (landscape) doc.documentElement.className = 'vr-landscape';
  const app = doc.createElement('div');
  app.id = 'app';
  doc.body.appendChild(app);
  const root = doc.createElement('div');
  root.id = 'ui';
  app.appendChild(root);
  const ui = createUI(root, { config: CONFIG, onSfx: () => {} });
  return { doc, app, root, ui, $: (s) => doc.querySelector(s), $$: (s) => [...doc.querySelectorAll(s)] };
}

test('hud 2.3 A: the depth gauge in the HUD – hidden outside the abyss, in an abyss run one segment per depth of the block (the done ones full, the current one filling with the clock) in the block’s colour, the warden’s mark pulsing in the alarm’s seconds and red at the gate; hidden again in the next zone run; fixed at the left edge, shorter in landscape', () => {
  const pg = page();
  pg.ui.hud.show();
  const g = pg.$('.vr-dgauge');
  assert.ok(g, 'in the HUD');
  assert.equal(g.getAttribute('aria-hidden'), 'true', 'decoration: the chip says it in words');
  const segs = () => pg.$$('.vr-dg-seg');
  const fills = () => segs().map((s) => s.firstElementChild.style.transform);
  pg.ui.hud.update({ ...HUD_WORLD, abyss: null });
  assert.equal(g.hidden, true, 'a zone run');
  const P = { w: 390, h: 844 };
  assert.equal(valueOf(CSS, g, 'display', P), 'none');
  pg.ui.hud.update({ ...HUD_WORLD, abyss: { depth: 3, gate: 0, clock: 300 } });
  assert.equal(g.hidden, false, 'an abyss run');
  assert.equal(valueOf(CSS, g, 'display', P), 'flex');
  assert.equal(segs().length, A.block);
  assert.deepEqual(segs().map((s) => s.className), ['vr-dg-seg is-done', 'vr-dg-seg is-done', 'vr-dg-seg is-cur', 'vr-dg-seg', 'vr-dg-seg']);
  assert.deepEqual(fills(), ['scaleY(1)', 'scaleY(1)', 'scaleY(0.5)', 'scaleY(0)', 'scaleY(0)']);
  assert.equal(g.style.getPropertyValue('--g'), B[0]);
  assert.equal(g.style.getPropertyValue('--g-rgb'), '176, 107, 255');
  assert.equal(g.className, 'vr-dgauge');
  pg.ui.hud.update({ ...HUD_WORLD, abyss: { depth: 5, gate: 0, clock: 598 } });
  assert.equal(g.className, 'vr-dgauge is-near', 'the alarm’s seconds');
  assert.equal(segs()[4].className, 'vr-dg-seg is-cur');
  pg.ui.hud.update({ ...HUD_WORLD, abyss: { depth: 5, gate: 1, clock: 600 } });
  assert.equal(g.className, 'vr-dgauge is-gate', 'the warden is due or alive');
  assert.equal(fills()[4], 'scaleY(1)');
  pg.ui.hud.update({ ...HUD_WORLD, abyss: { depth: 11, gate: 0, clock: 1230 } });
  assert.deepEqual([g.className, g.style.getPropertyValue('--g'), g.style.getPropertyValue('--g-rgb')], ['vr-dgauge', B[2], '198, 255, 77'], 'block 3');
  // 2.3 B: 30 s into depth 11, which lasts fast.every s from fast.from on – in the gauge's 48 steps (ui/hud.js)
  const len11 = A.fast && 11 >= A.fast.from ? A.fast.every : A.every;
  assert.deepEqual(fills(), ['scaleY(' + Math.round((30 / len11) * 48) / 48 + ')', 'scaleY(0)', 'scaleY(0)', 'scaleY(0)', 'scaleY(0)']);
  pg.ui.hud.update({ ...HUD_WORLD, abyss: { depth: 21, gate: 0, clock: 2400 } });
  assert.equal(g.style.getPropertyValue('--g'), B[4], 'block 5');
  pg.ui.hud.hide();
  pg.ui.hud.show();
  pg.ui.hud.update({ ...HUD_WORLD, abyss: null });
  assert.equal(g.hidden, true, 'the next zone run');
  // its place: fixed (never in the HUD’s grid), at the left edge under the HUD; landscape under the HUD’s left end
  assert.deepEqual(['position', 'top', 'left', 'pointer-events'].map((p) => valueOf(CSS, g, p, P)), ['fixed', 'calc(var(--vr-sat) + 176px)', 'calc(var(--vr-sal) + 7px)', 'none']);
  assert.equal(valueOf(CSS, pg.$('.vr-dg-segs'), 'height', P), '128px');
  const land = page(true);
  land.ui.hud.show();
  land.ui.hud.update({ ...HUD_WORLD, abyss: { depth: 1, gate: 0, clock: 10 } });
  const L = { w: 844, h: 390 };
  assert.equal(valueOf(CSS, land.$('.vr-dgauge'), 'top', L), 'calc(var(--vr-sat) + 66px)');
  assert.equal(valueOf(CSS, land.$('.vr-dg-segs'), 'height', L), '72px', '66 + 72 + 6 + 15 = 159 px: above the special arc’s top button (170 px)');
  // the mark’s pulse rests in battery idle and on the hidden HUD, and stands with reduced motion
  pg.ui.hud.update({ ...HUD_WORLD, abyss: { depth: 5, gate: 1, clock: 600 } });
  const mark = pg.$('.vr-dg-warden');
  assert.match(valueOf(CSS, mark, 'animation', P), /^vrWarnPulse 0\.5s/);
  assert.equal(valueOf(CSS, mark, 'animation', { ...P, reducedMotion: true }), 'none');
  pg.app.classList.add('vr-idle');
  assert.equal(valueOf(CSS, mark, 'animation-play-state', P), 'paused');
});

// --- menu: the tile ----------------------------------------------------------------------------------------------------

test('menu 2.3 A: the abyss tile moves – streaks falling past and a dark ring breathing under its text (decoration, transform and opacity only), resting in battery idle and under a sheet, still with reduced motion', () => {
  const pg = page();
  const menu = pg.doc.createElement('div');
  menu.className = 'vr-menu';
  const zones = pg.doc.createElement('div');
  zones.className = 'vr-zones has-abyss';
  zones.innerHTML = abyssTileHtml(M.normAbyssMenu({ name: 'DER ABGRUND', best: 14, bestText: 'Tiefe 14' }));
  menu.appendChild(zones);
  pg.root.appendChild(menu);
  const tile = pg.$('.vr-abyss');
  const fx = pg.$('.vr-abyss .vr-abyss-fx');
  assert.ok(fx, 'the tile’s moving layer');
  assert.equal(tile.firstElementChild, fx, 'under everything the tile shows');
  assert.equal(fx.getAttribute('aria-hidden'), 'true');
  assert.equal(fx.textContent, '');
  const E = { w: 360, h: 740 };
  assert.deepEqual([valueOf(CSS, tile, 'isolation', E), valueOf(CSS, fx, 'z-index', E), valueOf(CSS, fx, 'position', E), valueOf(CSS, fx, 'pointer-events', E)], ['isolate', '-1', 'absolute', 'none']);
  const before = { ...E, pseudo: 'before' };
  const after = { ...E, pseudo: 'after' };
  assert.match(valueOf(CSS, fx, 'animation', before), /^vrAbyssFall 2\.6s linear infinite$/);
  assert.match(valueOf(CSS, fx, 'animation', after), /^vrAbyssBreath 3\.6s ease-in-out infinite alternate$/);
  const ui = read('css/ui.css');
  assert.match(ui, /@keyframes vrAbyssFall \{\s*from \{\s*transform: translateY\(0\);\s*\}\s*to \{\s*transform: translateY\(64px\);\s*\}\s*\}/, 'the streaks slide one period: transform only');
  assert.match(ui, /@keyframes vrAbyssBreath \{\s*from \{\s*opacity: [\d.]+;\s*transform: scale\([\d.]+\);\s*\}\s*to \{\s*opacity: [\d.]+;\s*transform: scale\([\d.]+\);\s*\}\s*\}/, 'the ring: opacity and transform only');
  for (const env of [before, after]) {
    assert.notEqual(valueOf(CSS, fx, 'animation-play-state', env), 'paused', 'it moves on the menu');
    pg.app.classList.add('vr-idle');
    assert.equal(valueOf(CSS, fx, 'animation-play-state', env), 'paused', 'battery idle');
    pg.app.classList.remove('vr-idle');
    menu.classList.add('is-covered');
    assert.equal(valueOf(CSS, fx, 'animation-play-state', env), 'paused', 'under a sheet');
    menu.classList.remove('is-covered');
    assert.equal(valueOf(CSS, fx, 'animation', { ...env, reducedMotion: true }), 'none', 'reduced motion');
  }
});

// --- results: the card --------------------------------------------------------------------------------------------------

test('results 2.3 A: the abyss card in its block’s colour with the depth big behind the text – a plain colour only into its style, the depth as text', () => {
  setConfig(CONFIG);
  const a = M.normAbyssResult({ depth: 11, depthText: 'Tiefe 11', headline: 'Gefallen in Tiefe 11', best: 11, isBest: true, isBestText: 'Neue beste Tiefe!' });
  assert.equal(a.color, B[2]);
  const html = abyssCardHtml(a);
  assert.match(html, /data-depth="11" style="--blk:#c6ff4d;--blk-rgb:198, 255, 77"/);
  assert.match(html, /<span class="vr-rd-deep" aria-hidden="true">11<\/span>/);
  assert.match(abyssCardHtml(M.normAbyssResult({ depth: 21 })), /--blk:#ffe7a3;--blk-rgb:255, 231, 163/);
  assert.match(abyssCardHtml(M.normAbyssResult({ depth: 3 })), /--blk:#b06bff;--blk-rgb:176, 107, 255/);
  // a model that skipped the normalizer: the violet instead of a style injection, the depth escaped
  const forged = abyssCardHtml({ ...a, depth: '<img src=x onerror=alert(1)>', color: 'red;background:url(//x)' });
  assert.ok(!forged.includes('<img'), forged);
  assert.match(forged, /style="--blk:#b06bff;--blk-rgb:176, 107, 255"/);
  assert.match(forged, /data-depth="&lt;img src=x onerror=alert\(1\)&gt;"/);
  assert.match(forged, /<span class="vr-rd-deep" aria-hidden="true">&lt;img src=x onerror=alert\(1\)&gt;<\/span>/);
  // in the cascade: the number behind the text (the card isolates), in the block’s colour
  const pg = page();
  const box = pg.doc.createElement('div');
  box.innerHTML = html;
  pg.root.appendChild(box);
  const E = { w: 360, h: 740 };
  const card = pg.$('.vr-rd.is-abyss');
  const deep = pg.$('.vr-rd-deep');
  assert.deepEqual(['position', 'overflow', 'isolation'].map((p) => valueOf(CSS, card, p, E)), ['relative', 'hidden', 'isolate']);
  // lead (browser check, 2.3 A preview): overflow hidden takes away a flex item's automatic minimum height – the
  // landscape results column squeezed the card to one line (22 px of 115), the depth and the title cut off
  for (const env of [E, { w: 800, h: 370 }]) assert.equal(valueOf(CSS, card, 'flex-shrink', env), '0', `the card keeps its height (${env.w}×${env.h})`);
  assert.deepEqual(['position', 'z-index', 'font-size', 'pointer-events'].map((p) => valueOf(CSS, deep, p, E)), ['absolute', '-1', '84px', 'none']);
  assert.match(valueOf(CSS, deep, 'color', E), /var\(--blk-rgb\)/);
  assert.equal(deep.textContent, '11');
});

// --- audio --------------------------------------------------------------------------------------------------------------

class Param {
  constructor(v) {
    this.base = v;
    this.events = [];
  }
  get value() {
    return this.events.length ? this.events[this.events.length - 1].value : this.base;
  }
  set value(v) {
    if (this.events.length === 0) this.base = v;
    else this.events.push({ type: 'set', value: v, time: 0 });
  }
  setValueAtTime(value, time) {
    this.events.push({ type: 'set', value, time });
    return this;
  }
  linearRampToValueAtTime(value, time) {
    this.events.push({ type: 'linear', value, time });
    return this;
  }
  exponentialRampToValueAtTime(value, time) {
    this.events.push({ type: 'exp', value, time });
    return this;
  }
  setTargetAtTime(value, time, tc) {
    this.events.push({ type: 'target', value, time, tc });
    return this;
  }
  cancelScheduledValues(time) {
    this.events = this.events.filter((e) => e.time < time);
    return this;
  }
}

class Node {
  constructor(ctx, kind) {
    this.ctx = ctx;
    this.kind = kind;
    this.outputs = [];
    ctx.nodes.push(this);
  }
  connect(dest) {
    this.outputs.push(dest);
    return dest;
  }
  disconnect() {
    this.outputs = [];
  }
}

class Source extends Node {
  start(t) {
    this.startedAt = t;
  }
  stop(t) {
    this.stopAt = t;
  }
}

/** A small AudioContext: the graph as built, every param's events as scheduled (the clock moves only when told). */
class Ctx {
  constructor() {
    this.currentTime = 1;
    this.sampleRate = 48000;
    this.state = 'running';
    this.nodes = [];
    this.destination = new Node(this, 'destination');
    Ctx.last = this;
  }
  param(n, k, v) {
    n[k] = new Param(v);
    return n;
  }
  createGain() {
    return this.param(new Node(this, 'gain'), 'gain', 1);
  }
  createDynamicsCompressor() {
    const n = new Node(this, 'comp');
    for (const k of ['threshold', 'knee', 'ratio', 'attack', 'release']) this.param(n, k, 0);
    return n;
  }
  createBiquadFilter() {
    const n = new Node(this, 'filter');
    for (const k of ['frequency', 'Q', 'gain']) this.param(n, k, 1);
    return n;
  }
  createConvolver() {
    return new Node(this, 'convolver');
  }
  createDelay() {
    return this.param(new Node(this, 'delay'), 'delayTime', 0);
  }
  createOscillator() {
    const n = new Source(this, 'osc');
    this.param(n, 'frequency', 440);
    return this.param(n, 'detune', 0);
  }
  createBufferSource() {
    return this.param(new Source(this, 'buffer'), 'playbackRate', 1);
  }
  createBuffer(channels, length, sampleRate) {
    const data = Array.from({ length: channels }, () => new Float32Array(length));
    return { numberOfChannels: channels, length, sampleRate, duration: length / sampleRate, getChannelData: (c) => data[c] };
  }
  resume() {
    this.state = 'running';
    return Promise.resolve();
  }
  suspend() {
    this.state = 'suspended';
    return Promise.resolve();
  }
  close() {
    this.state = 'closed';
    return Promise.resolve();
  }
}

const ABYSS_SOUNDS = ['abyssDepth', 'abyssAlarm', 'wardenRoar', 'heartbeat', 'abyssSuck'];
const SOUND = { music: true, sfx: true, musicVolume: 1, sfxVolume: 1 };

/** A sound service on its own context (an injected context needs no gesture). */
function sound(t, settings = {}) {
  globalThis.fetch = async () => ({ ok: false, status: 404 }); // no songs: the effects only
  const ctx = new Ctx();
  const a = createAudio({ context: ctx, settings: { ...SOUND, ...settings } });
  t.after(() => a.destroy());
  return { a, ctx };
}

test('audio 2.3 A: the abyss’s five sounds – each with its LEVEL_DB trim, several voices and a part between 500 Hz and 6 kHz (what a phone speaker plays: the sub alone would be silent there)', (t) => {
  const src = read('src/services/audio.js');
  const levels = /const LEVEL_DB = \{([\s\S]*?)\n\};/.exec(src);
  assert.ok(levels, 'LEVEL_DB');
  const { a, ctx } = sound(t);
  for (const name of ABYSS_SOUNDS) {
    const m = new RegExp(`\\b${name}: (-?\\d+(?:\\.\\d+)?)`).exec(levels[1]);
    assert.ok(m, name + ': its trim in LEVEL_DB');
    assert.ok(a.effects.includes(name), name + ': a recipe');
    const from = ctx.nodes.length;
    assert.equal(a.play(name, 0.5), true);
    const made = ctx.nodes.slice(from);
    assert.equal(made[0].kind, 'gain', name + ': its trim bus first');
    near(made[0].gain.value, 10 ** (Number(m[1]) / 20), 1e-9, name + ': the trim');
    assert.ok(made.filter((n) => n.kind === 'osc' || n.kind === 'buffer').length >= 3, name + ': several voices');
    const mid = made.some((n) => (n.kind === 'osc' || (n.kind === 'filter' && n.type === 'bandpass')) && n.frequency.events.some((e) => e.value >= 500 && e.value <= 6000));
    assert.ok(mid, name + ': a part between 500 Hz and 6 kHz');
  }
  assert.deepEqual(ABYSS_SOUNDS.map((n) => a.stats().fired[n]), [1, 1, 1, 1, 1]);
});

test('audio 2.3 A: audio.cue – the alarm (the music dips under it), the darkness’s breath and the heartbeat, each with its gap; a delay of at most 2 s; nothing else, and silent with the effects off', (t) => {
  const { a, ctx } = sound(t);
  assert.equal(a.cue('abyssAlarm'), true);
  assert.equal(a.cue('abyssAlarm'), false, 'its gap: 2.5 s');
  ctx.currentTime += 2.6;
  assert.equal(a.cue('abyssAlarm'), true);
  assert.equal(a.stats().fired.abyssAlarm, 2);
  const starts = (from) => ctx.nodes.slice(from).filter((n) => n.startedAt !== undefined).map((n) => n.startedAt);
  let from = ctx.nodes.length;
  assert.equal(a.cue('abyssSuck', null, 0.6), true);
  assert.ok(Math.min(...starts(from)) >= ctx.currentTime + 0.6, 'after its delay');
  ctx.currentTime += 2;
  from = ctx.nodes.length;
  assert.equal(a.cue('abyssSuck', null, 9), true);
  assert.ok(Math.min(...starts(from)) <= ctx.currentTime + 2.01, 'a delay of at most 2 s');
  assert.equal(a.cue('heartbeat', 0.5), true);
  assert.equal(a.cue('heartbeat', 0.5), false, 'its gap: 0.3 s');
  ctx.currentTime += 0.31;
  assert.equal(a.cue('heartbeat', 1), true);
  for (const other of ['hit', 'bossKill', 'abyssDepth', 'wardenRoar', 'nonsense', '', null]) assert.equal(a.cue(other), false, 'not a cue: ' + other);
  a.setSfxEnabled(false);
  ctx.currentTime += 5;
  const fired = { ...a.stats().fired };
  assert.equal(a.cue('abyssAlarm'), false, 'effects off');
  assert.deepEqual(a.stats().fired, fired);
});

test('audio 2.3 A: audio.setMusicDepth – the music chain as before until asked; then a low-pass (1800 Hz → open through the block, the curve 0.6) and a low shelf (+1.5 → +4 dB) behind the music’s dip, for every song; null opens both fully again, exactly; asked before the first gesture it applies once the context exists', async (t) => {
  const { a, ctx } = sound(t);
  const filters = () => ctx.nodes.filter((n) => n.kind === 'filter' && (n.type === 'lowshelf' || (n.type === 'lowpass' && n.Q.base === 0)));
  a.setMusicDepth(null);
  assert.equal(filters().length, 0, 'never asked: nothing in the chain');
  const master = ctx.nodes.find((n) => n.kind === 'gain' && n.outputs.some((o) => o.kind === 'comp'));
  const into = (node) => ctx.nodes.filter((n) => n.outputs.includes(node));
  const toMaster = into(master).length;
  a.setMusicDepth(0);
  const [lp, shelf] = filters();
  assert.ok(lp && shelf, 'a low-pass and a low shelf');
  assert.deepEqual([lp.type, shelf.type, shelf.frequency.base], ['lowpass', 'lowshelf', 160]);
  const dip = into(lp);
  assert.equal(dip.length, 1, 'the music’s dip feeds it');
  assert.deepEqual(dip[0].outputs, [lp], 'and nothing else: every song passes it');
  assert.deepEqual([lp.outputs, shelf.outputs], [[shelf], [master]]);
  assert.equal(into(master).length, toMaster, 'the same number of paths into the master');
  const target = (p) => p.events.filter((e) => e.type === 'target').at(-1);
  assert.equal(lp.frequency.base, ctx.sampleRate / 2, 'it starts open and glides in');
  assert.deepEqual([target(lp.frequency).value, target(lp.frequency).tc], [1800, 0.6]);
  near(target(shelf.gain).value, 1.5, 1e-9, 'the bass lifts');
  a.setMusicDepth(0.5);
  near(target(lp.frequency).value, 1800 * Math.pow(16000 / 1800, Math.pow(0.5, 0.6)), 1e-6, 'halfway');
  near(target(shelf.gain).value, 2.75, 1e-9, 'halfway');
  a.setMusicDepth(1);
  assert.deepEqual([target(lp.frequency).value, target(shelf.gain).value], [16000, 4]);
  a.setMusicDepth(7);
  assert.equal(target(lp.frequency).value, 16000, 'at most 1');
  assert.equal(filters().length, 2, 'the same two filters');
  // the alarm dips the music under it (the dip before the filters)
  a.cue('abyssAlarm');
  assert.ok(dip[0].gain.events.some((e) => e.type === 'target' && e.value === 0.7));
  ctx.currentTime += 1;
  a.setMusicDepth(null);
  const t0 = ctx.currentTime;
  assert.equal(target(lp.frequency).value, ctx.sampleRate / 2);
  assert.equal(target(shelf.gain).value, 0);
  assert.deepEqual(lp.frequency.events.at(-1), { type: 'set', value: ctx.sampleRate / 2, time: t0 + 3.6 }, 'exactly open after the glide');
  assert.deepEqual(shelf.gain.events.at(-1), { type: 'set', value: 0, time: t0 + 3.6 });
  for (const bad of [-1, NaN, 'x', undefined]) {
    a.setMusicDepth(bad);
    assert.equal(target(lp.frequency).value, ctx.sampleRate / 2, 'not a depth: open – ' + bad);
  }
  // before the first gesture: kept, applied when the context is built
  globalThis.AudioContext = Ctx;
  try {
    const b = createAudio({ settings: SOUND });
    t.after(() => b.destroy());
    b.setMusicDepth(0.25);
    b.unlock();
    await new Promise((r) => setImmediate(r));
    const c = Ctx.last;
    const lp2 = c.nodes.find((n) => n.kind === 'filter' && n.type === 'lowpass' && n.Q.base === 0);
    assert.ok(lp2, 'built with the graph');
    near(lp2.frequency.events.filter((e) => e.type === 'target').at(-1).value, 1800 * Math.pow(16000 / 1800, Math.pow(0.25, 0.6)), 1e-6, 'the depth asked for');
  } finally {
    delete globalThis.AudioContext;
  }
});

test('audio 2.3 A: the events – a new depth rumbles once (the music dips), a warden’s gate roars right after its siren; their gaps', (t) => {
  const { a, ctx } = sound(t);
  a.consume(ev({ type: 'abyssDepth', a: 6 }, { type: 'abyssDepth', a: 7 }), null);
  assert.equal(a.stats().fired.abyssDepth, 1, 'one rumble a frame');
  ctx.currentTime += 0.3;
  a.consume(ev({ type: 'abyssDepth', a: 8 }), null);
  assert.equal(a.stats().fired.abyssDepth, 1, 'its gap: 0.8 s');
  ctx.currentTime += 1;
  const from = ctx.nodes.length;
  const at = ctx.currentTime;
  a.consume(ev({ type: 'abyssGate', a: 1, ref: 'OVERSEER' }), null);
  assert.equal(a.stats().fired.wardenRoar, 1);
  const starts = ctx.nodes.slice(from).filter((n) => n.startedAt !== undefined).map((n) => n.startedAt);
  assert.ok(Math.min(...starts) >= at + 0.45, 'after the siren starts');
  a.consume(ev({ type: 'abyssGate', a: 1 }), null);
  assert.equal(a.stats().fired.wardenRoar, 1, 'its gap: 1 s');
});

// --- display only -------------------------------------------------------------------------------------------------------

/** Every .js / .mjs file under `dir` (relative to the repository). */
function walk(dir) {
  const out = [];
  for (const name of readdirSync(new URL('../' + dir, import.meta.url))) {
    const p = dir + '/' + name;
    if (statSync(new URL('../' + p, import.meta.url)).isDirectory()) out.push(...walk(p));
    else if (/\.m?js$/.test(name)) out.push(p);
  }
  return out;
}

/** The code without its comments (the word „look“ in a comment is no read). */
const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:\\'"`])\/\/.*$/gm, '$1');

/** An abyss run of one seed: 20 s, through the first gate (its warden killed) into depth 6, 20 s more → its fingerprint. */
function lookRun() {
  const w = G.createWorld({ seed: 'look-only', runId: 'look-only', characterId: 'vex', abyss: true });
  w.debug.god = true;
  const input = { mx: 0, my: 0, ab: 0 };
  const play = (frames) => {
    for (let i = 0, guard = 0; i < frames; ) {
      assert.ok(++guard < 20000, 'play loop');
      if (w.state === 'levelup') {
        G.applyChoice(w, 0);
        continue;
      }
      if (w.state === 'portal') {
        G.chooseExtraction(w, false);
        continue;
      }
      if (w.state !== 'playing') break;
      input.mx = Math.cos(w.tick / 90);
      input.my = Math.sin(w.tick / 70);
      G.stepWorld(w, 1 / 60, input);
      w.events.clear();
      i++;
    }
  };
  play(1200);
  for (let guard = 0; w.abyss.depth < 6; guard++) {
    assert.ok(guard < 50, 'to depth 6');
    if (w.abyss.gate > 0) {
      for (const s of w.bossState.slots) if (s.e && s.e.alive && s.e.id === s.id && s.kind === 2) killEnemy(w, s.e, false);
      w.enemies.sweep();
    } else assert.notEqual(G.cheats.abyssDepth(w, 6 - w.abyss.depth), false);
  }
  play(1200);
  const streams = ['rng', 'rngSpawn', 'rngCards', 'rngLoot', 'rngAI', 'rngEvents', 'rngBoss', 'rngStorm', 'rngAbyss'].map((k) => (w[k] ? { ...w[k] } : null));
  return JSON.stringify([G.getRunSummary(w), w.tick, w.time, w.state, w.credits, w.player, w.abyss, w.director, streams, w.enemies.count, w.pickups.count, w.bullets.count]);
}

test('2.3 A: CONFIG.abyss.look is display only – no file of the simulation, the meta layer, the shared ranking rules or the server reads it; an abyss run plays the same with another look, with none and with the look of 2.3', () => {
  assert.ok(CONFIG.abyss.look && typeof CONFIG.abyss.look === 'object', 'the look of 2.3 exists');
  const files = [...walk('src/game'), ...walk('src/meta'), ...walk('backend/src')];
  assert.ok(files.includes('src/meta/ranking.js') && files.includes('backend/src/worker.js') && files.includes('src/game/abyss.js'));
  for (const f of files) assert.ok(!/\blook\b/.test(code(read(f))), f + ' reads no look');
  const plain = lookRun();
  const look = CONFIG.abyss.look;
  const kept = structuredClone(look);
  try {
    // another look in place (a module that kept the object would see it too): every number and colour changed
    look.blocks.reverse();
    Object.assign(look.dark, { from: 1, start: 50, step: 1, min: 10, alpha: 0.2, rate: 30 });
    Object.assign(look.streaks, { count: 1, perDepth: 0, max: 1 });
    Object.assign(look.fall, { time: 9, slowMo: [0.05, 8], shake: 3, flash: 0 });
    Object.assign(look.warden, { time: 9, light: 1, alpha: 0.1, pulse: 9, shake: 3, alarm: 99 });
    Object.assign(look.heart, { below: 1, slow: 9, fast: 9 });
    Object.assign(look.floor, { tile: 64, cells: 2, void: 1 });
    assert.equal(lookRun(), plain, 'another look');
    CONFIG.abyss.look = undefined;
    assert.equal(lookRun(), plain, 'no look');
  } finally {
    for (const k of Object.keys(kept)) look[k] = kept[k];
    CONFIG.abyss.look = look;
  }
  assert.deepEqual(CONFIG.abyss.look, kept);
  assert.equal(lookRun(), plain, 'the look of 2.3 again');
});

// --- main.js: the preview on the fake browser ---------------------------------------------------------------------------

const WALL = Date.parse('2026-12-09T12:00:00Z');

/** A returning player (hints seen, today’s login claimed): no hint or popup over the run. */
function previewSave() {
  const p = defaultProfile(WALL - 86400000);
  p.stats.runs = 5;
  p.stats.deaths = 5;
  p.name = 'TESTER';
  for (const k of Object.keys(p.hints)) p.hints[k] = true;
  p.login = { lastDay: dayKey(WALL), claims: 3 };
  p.ads.offerShown.starter = true;
  return JSON.stringify(p);
}

/** main.js on tests/app-harness.mjs (a development host), the sound service's cue / setMusicDepth calls noted. */
function previewFacts() {
  const script = `
    import { registerHooks } from 'node:module';
    const reported = [];
    console.error = (...a) => reported.push(a.map((x) => (x && x.stack ? x.stack : String(x))).join(' '));
    for (const k of ['log', 'info', 'debug', 'warn']) console[k] = () => {};
    globalThis.__heard = [];
    registerHooks({
      resolve(specifier, context, next) {
        if (specifier === './services/audio.js' && context.parentURL && context.parentURL.endsWith('/src/main.js')) {
          const real = JSON.stringify(next(specifier, context).url);
          const spy = 'import * as m from ' + real + '; export * from ' + real + ';' +
            'export function createAudio(o) { const a = m.createAudio(o); if (!a) return a; const b = Object.create(a);' +
            ' for (const k of ["cue", "setMusicDepth"]) Object.defineProperty(b, k, { value: (...x) => { globalThis.__heard.push([k, ...x]); return a[k](...x); } });' +
            ' return b; }';
          return { url: 'data:text/javascript,' + encodeURIComponent(spy), shortCircuit: true };
        }
        return next(specifier, context);
      },
    });
    const { installBrowser } = await import('./tests/app-harness.mjs');
    const env = installBrowser({ storage: { 'voidrunners.save': ${JSON.stringify(previewSave())} }, url: 'http://localhost:5173/', wall: ${WALL} });
    await import('./src/main.js');
    const end = env.realDateNow() + 30000;
    while (globalThis.__vrBooted !== true && env.realDateNow() < end) await new Promise((r) => setImmediate(r));
    if (globalThis.__vrBooted !== true) throw new Error('the boot did not finish');
    await env.settle(50);
    await env.advance(300);
    const vr = globalThis.__vr;
    const $ = (s) => env.document.querySelector(s);
    const $$ = (s) => [...env.document.querySelectorAll(s)];
    const heard = () => globalThis.__heard.splice(0).map((x) => JSON.parse(JSON.stringify(x === undefined ? null : x)));
    const gauge = () => { const g = $('.vr-dgauge'); return { hidden: g.hidden, cls: g.className, color: g.style.getPropertyValue('--g'), segs: $$('.vr-dg-seg').map((s) => s.className) }; };
    const abyss = () => { const ab = vr.world().abyss; return { depth: ab.depth, gate: ab.gate, dev: ab.dev === true, left: Math.round((${A.every} * (Math.min(ab.depth + 1, ${A.fast ? A.fast.from : 'Infinity'}) - 1) + ${A.fast ? A.fast.every : A.every} * Math.max(0, ab.depth + 1 - ${A.fast ? A.fast.from : 'Infinity'}) - ab.clock) * 1000) / 1000, state: vr.world().state }; };
    // the player takes no damage in these runs (the HP the test sets stay): the heartbeat only where the test asks for it
    // – and never levels up: the cards would stop the run and its clock in the middle of the alarm (how fast a ship
    // levels down there is the tuning of CONFIG.abyss.curve)
    const shield = () => { const w = vr.world(); w.debug.god = true; w.player.iframes = 1e9; w.xpToNext = 1e12; };
    const out = { inMenu: heard() };
    out.preview = vr.abyssPreview(11);
    out.start = abyss();
    shield();
    await env.advance(120);
    out.slow = vr.loop.timeScale;
    out.toasts = $$('.vr-toast span').map((el) => el.textContent);
    await env.advance(2400);
    out.after = { slow: vr.loop.timeScale, gauge: gauge(), abyss: abyss() };
    out.heardFall = heard();
    out.warden = vr.abyssWarden();
    out.wardenAt = abyss();
    await env.advance(2500);
    out.near = { gauge: gauge(), abyss: abyss() };
    await env.advance(3000);
    out.gate = { gauge: gauge(), abyss: abyss(), kind: $('.vr-bb-kind') ? $('.vr-bb-kind').textContent : null };
    out.heardWarden = heard();
    const p = vr.world().player;
    // the HP pinned for these 1.5 s: a heal pickup lifted them over the threshold and stopped the beat (seen with the
    // curve of 2.3 B) – the heartbeat is the test here, not the healing
    const low = Math.max(1, Math.round(p.maxHp * 0.1));
    Object.defineProperty(p, 'hp', { get: () => low, set: () => {}, enumerable: true, configurable: true });
    out.hp = p.hp / p.maxHp;
    await env.advance(1500);
    out.heardHeart = heard();
    Object.defineProperty(p, 'hp', { value: low, writable: true, enumerable: true, configurable: true });
    env.key('Escape');
    await env.advance(1500);
    out.heardPaused = heard();
    vr.openMenu();
    await env.advance(600);
    out.heardMenu = heard();
    out.preview12 = vr.abyssPreview(12);
    shield();
    await env.advance(800);
    out.heard12 = heard();
    out.depth12 = abyss();
    vr.openMenu();
    await env.advance(300);
    out.release = vr.abyssWarden();
    out.errors = [...env.errors, ...reported];
    process.stdout.write(JSON.stringify(out), () => process.exit(0));
  `;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', script], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 26 });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
}

test('main 2.3 A (dev host): __vr.abyssPreview(depth) drops into a test abyss run at that depth with its fall – the gauge, the music’s depth, the darkness breathing in; __vr.abyssWarden() brings the block’s warden – the alarm once, the gate; the heartbeat only while played; the music opens again in the menu', { timeout: 120000 }, () => {
  const f = previewFacts();
  assert.deepEqual(f.errors, [], 'no error in a frame, a timer or a handler');
  assert.deepEqual(f.inMenu, [], 'the menu never touches the music’s depth');
  // the preview: depth 11 (two wardens on the way), a test run (never online), the fall’s slow motion and toast
  assert.equal(f.preview, 11);
  assert.deepEqual(f.start, { depth: 11, gate: 0, dev: true, left: G.depthStart(12) - G.depthStart(11), state: 'playing' }, 'a whole depth to go, on the abyss’s clock (2.3 B)');
  assert.ok(f.slow >= LOOK.fall.slowMo[0] - 1e-9 && f.slow < 0.45, 'the fall’s slow motion (easing back in): ' + f.slow);
  // 2.3 B: a depth where loads start names them (CONFIG.abyss.loadToasts) – every other depth keeps the plain line
  const toast11 = A.loadToasts && A.loadToasts[11] ? 'Tiefe 11 · ' + A.loadToasts[11] : 'Tiefe 11 – die Gegner werden stärker';
  assert.ok(f.toasts.includes(toast11), JSON.stringify(f.toasts));
  assert.equal(f.after.slow, 1);
  assert.deepEqual(f.after.gauge, { hidden: false, cls: 'vr-dgauge', color: B[2], segs: ['vr-dg-seg is-cur', 'vr-dg-seg', 'vr-dg-seg', 'vr-dg-seg', 'vr-dg-seg'] });
  const fallDepths = f.heardFall.filter((c) => c[0] === 'setMusicDepth');
  assert.equal(fallDepths.length, 1, 'block 3 begins: the music deep down, once – ' + JSON.stringify(fallDepths));
  near(fallDepths[0][1], 0, 0.005, 'at the block’s start (its first frame)');
  assert.deepEqual(f.heardFall.filter((c) => c[0] === 'cue'), [['cue', 'abyssSuck', null, 0.6]], 'the light closed in by a step: the darkness breathes in');
  // the warden: the block's last depth, the gate 4.5 s away; the alarm once, then the gate
  assert.equal(f.warden, 15);
  assert.deepEqual([f.wardenAt.depth, f.wardenAt.gate, f.wardenAt.left], [15, 0, LOOK.warden.alarm + 1.5]);
  assert.equal(f.near.abyss.gate, 0);
  assert.deepEqual([f.near.gauge.cls, f.near.gauge.segs[4]], ['vr-dgauge is-near', 'vr-dg-seg is-cur'], 'the alarm’s seconds');
  assert.deepEqual([f.gate.abyss.gate, f.gate.gauge.cls, f.gate.kind], [3, 'vr-dgauge is-gate', 'WÄCHTER']);
  const cues = f.heardWarden.filter((c) => c[0] === 'cue');
  assert.deepEqual(cues, [['cue', 'abyssAlarm']], 'the alarm once; no breath (the light stays at its minimum)');
  const depths = f.heardWarden.filter((c) => c[0] === 'setMusicDepth').map((c) => c[1]);
  assert.equal(depths.at(-1), 1, 'the warden: the music at its deepest');
  assert.ok(depths.every((x, i) => x >= 0 && x <= 1 && (i === 0 || x > depths[i - 1])), JSON.stringify(depths));
  // the heartbeat at 10 % HP (under 30 %): faster than at the threshold; none while paused
  const beats = f.heardHeart.filter((c) => c[0] === 'cue' && c[1] === 'heartbeat');
  assert.ok(beats.length >= 2 && beats.length <= 3, JSON.stringify(f.heardHeart));
  for (const b of beats) near(b[2], 1 - f.hp / LOOK.heart.below, 1e-9, 'its urgency');
  assert.deepEqual(f.heardPaused.filter((c) => c[1] === 'heartbeat'), [], 'the pause stops it');
  assert.deepEqual(f.heardMenu, [['setMusicDepth', null]], 'the menu: the music open again');
  // depth 12: the light stays at its minimum – no breath; the music a fifth through block 3
  assert.equal(f.preview12, 12);
  assert.equal(f.depth12.depth, 12);
  assert.deepEqual(f.heard12.filter((c) => c[0] === 'cue'), []);
  const d12 = f.heard12.filter((c) => c[0] === 'setMusicDepth').map((c) => c[1]);
  assert.equal(d12.length, 1);
  near(d12[0], 0.2, 0.01, 'a fifth through block 3');
  assert.equal(f.release, null, 'abyssWarden outside an abyss run: nothing');
});

test('main 2.3 A: the preview helpers are the dev host’s only (inside if (DEV_HOST)); the run’s sound follows its state (syncAbyssAudio from syncAudio, once a frame)', () => {
  const main = read('src/main.js');
  const at = main.indexOf('if (DEV_HOST) {\n  window.__vr = {');
  assert.ok(at > 0);
  const end = main.indexOf('\n}\n', at);
  for (const name of ['abyssPreview(depth = 6) {', 'abyssWarden() {']) {
    const i = main.indexOf(name);
    assert.ok(i > at && i < end, name + ' in window.__vr');
    assert.equal(main.indexOf(name, i + 1), -1, name + ' once');
  }
  const from = main.indexOf('function syncAudio(dt) {');
  const sync = main.slice(from, main.indexOf('\n}\n', from));
  assert.equal(sync.split('syncAbyssAudio(dt); // 2.3 A').length, 2, 'once in syncAudio (the menu calls it too: the music opens again there)');
  const head = sync.slice(sync.indexOf('if (audio === null) return;') + 'if (audio === null) return;'.length, sync.indexOf('syncAbyssAudio(dt)'));
  assert.ok(!/\breturn\b/.test(head), 'no way around it once there is a sound service');
});
