// Canvas renderer – reads the world, never writes it (ARCHITECTURE.md §7).
//
// Layers: background (zone gradient, parallax neon grid, drifting motes) → portal → pickups
// (chest beacon, credit cache) → enemies → bosses (shadow, aura, plate crown, accent core) →
// telegraphs (lane / aim / ring / teleport) → player projectiles / mines / drones → player (+ trail;
// sucked into the portal on extraction) → FX (additive) → damage numbers → enemy bullets (the top
// world layer: never hidden by numbers or FX; under the darkening after a death) → off-screen
// markers (elite, boss, portal, chest; also for bodies behind the top HUD) → vignette / flashes →
// joystick.
// 2.3 A (DER ABGRUND, CONFIG.abyss.look – display only): an abyss run (world.abyss) has its own layers instead –
// the deep (specks far below, parallax) under a cracked floor locked to the world (both drawn once per block and
// size), pickups, enemies → the darkness around the player's light (one pre-rendered hole and four black rects) →
// rising streaks (the fall) → portal → bosses → the rest as above; after the overlays the new depth's text and block
// flash and the warden's red pulse (timers of fx.js: abyssFall, abyssOut, abyssPulse).
// 2.3 B: the abyss's cracks (trails of style 2, hazards.js updateCracks) as a jagged red rift that tears open from its
// middle and pulses while it warns, molten while live (above the darkness, with every hazard); an enraged warden
// (world.abyss, a depth boss with e.enraged) wears a red rage crown spinning against its plates (still with reduced
// motion) on top of every boss's enraged glow.
// drawMenu() paints the menu backdrop instead (zone background drifting, the selected ship idling).
//
// Device-pixel canvas (the caller caps DPR at 2). S = device px per world unit;
// scale = min(cssWidth, cssHeight) / CONFIG.view.width (2.0: the short side, for landscape). Every sprite is drawn with setTransform + drawImage –
// no save/restore and no allocation per entity. Moving entities are extrapolated by alpha·DT
// along their velocity, so motion stays smooth on 90/120 Hz displays.
//
//   const r = createRenderer(canvas, { config });
//   r.resize(cssW, cssH, dpr, rebuild?);  r.viewW / r.viewH  → world.view
//                               // sprites rebuilt only on a DPR / width change or rebuild === true
//   r.reset(world);             // new run: snap camera, clear trails, build the run's ship (skin) sprites
//   r.draw(world, fx, input.joystick, alpha, dt);
//   r.drawMenu({ palette, shipColor, trailColor?, accent, calm }, dt);   // menu scene (no world)
//   r.setMenuAnchor(xCss, yCss, hull) / r.setMenuAnchor(null)   // where the menu ship idles
//   r.prewarmShip(color, trail?, fx?)  // stage 3: menu + run sprites of a ship colour (skin selected in the menu);
//                                 // 2.0 fx = the skin effect { trail, aura, sparks } (meta/cosmetics.skinEffect)
// Skins (stage 3): the ship, its glow and i-frame bubble use player.color, the trail and the engine
// flame player.trailColor (default: the ship colour). reset() builds both before the first frame
// (never a lazy build mid-run) and they are rebuilt with the rest after a sprite flush (resize).

import { TAU, damp, easeInCubic, easeOutBack } from '../core/math.js';
import { DT } from '../core/loop.js';
import { createCamera } from './camera.js';
import { createSprites, quantize, rgba, mixColor, toRgb, traceShipHull } from './sprites.js';
import { t } from '../core/i18n.js'; // 2.3 A: the fall's „TIEFE 11" (quality.js reads its names the same way)

const SPAWN_IN = 0.32; // s – enemy materialise animation
const PICKUP_POP = 0.22; // s
const NEAR_GRID = 80; // world units
const FAR_GRID = 220;
const FAR_PARALLAX = 0.42;
const MOTES = 44;
const TRAIL = 16;
const ORB_MAX = 24;
const ORB_HIST = 5;
const OFF_MAX = 10;
const HUD_TOP_CSS = 118; // keep off-screen arrows below the HUD (level bar, HP, timer, chips)
const HUD_TOP_LANDSCAPE_CSS = 70; // 2.0: the compact landscape HUD (css/landscape.css, two rows)
const LOW_HP = 0.35;
const DEATH_ZOOM = 1.14;
// stage 2
const HUD_BOSS_CSS = 38; // extra HUD height while a boss bar is shown (measured: HUD bottom 156 CSS px at 360–390 px)
// Boss hit flash: only a tint. Auto-aim prefers bosses (targeting.bossBias), so they are hit several
// times a second – a full white-out would hide body colour and accent core for a third of the fight.
const BOSS_HIT_FLASH = 0.3;
const BOSS_HIT_FLASH_CALM = 0.15; // prefers-reduced-motion
const OFF_ELITE = 1;
const OFF_BOSS = 2;
const OFF_PORTAL = 3;
const OFF_CHEST = 4;
const MARK_R = 10; // CSS px: ring / icon next to an off-screen portal or chest arrow
const BOSS_MAX = 8;
const BOSS_SPAWN_IN = 0.6; // s
const PLATE_R = 1.42; // plate crown radius × boss radius
const CORE_R = 0.36; // accent core ring radius × boss radius
const OUTER_R = 1.85; // phase ring radius × boss radius
const TELE_RING_R = 60; // world units: sprite radius of the 'ring' telegraph (scaled at draw time)
const TARGET_R = 48; // world units: teleport target marker sprite radius
const CHEST_R_DEFAULT = 13; // world units: chest sprite base (CONFIG.pickups.chestRadius)
const CACHE_R_DEFAULT = 11; // world units: credit cache coin radius (CONFIG.pickups.cacheRadius)
const MINE_PULL_R = 70; // world units: sprite radius of the singularity pull ring
const ENEMY_BULLET_R = 6; // world units: canonical enemy bullet sprite (others are scaled)
const PORTAL_MOTES = 18;
const PORTAL_OPEN = 0.45; // s scale-in of a new portal
const EXTRACT_TIME = 0.42; // s: the ship is sucked into the portal
const EXTRACT_ZOOM = 1.2;
const MENU_SHIP_SCALE = 2.6;
const MENU_SHIP_Y = 0.36; // default menu ship height (fraction of the canvas)

const FALLBACK_PALETTE = { bg: '#0a0618', grid: '#5b2bff', accent: '#00f0ff', accent2: '#ff2bd6' };
// 2.0 storm theme (palette.theme 'storm', zone ION-STURM)
const RAIN = 110;
const RIPPLE_CELL = 120; // world units: one puddle ripple per cell (about half of the cells)
const RIPPLE_TIME = 1.3; // s per ripple
const CLOUD_PAR = [0.18, 0.4]; // parallax of the two cloud layers
const STORM_WARN = '#fff27a'; // strike warnings (yellow-white: never mistaken for the zone's blue)
const MINE_WARN = '#ff8a2a'; // 2.0 PHALANX mines (orange: a different danger than lightning)
const STORM_TRAIL = '#c9a7ff'; // fallback trail colour (the WEBER's)
const STORM_BEAM = '#9fd0ff';
const CRACK_RED = '#ff2d3d'; // 2.3 B: a crack while it warns
const CRACK_HOT = '#ffb08a'; // … and its molten core while live
const CRACK_SEGS = 9; // the rift's corners
const STORM_EYE = '#9fd0ff';
// 2.0 skin effects (CONFIG.cosmetics skins[].effect; purely visual)
const FX_SPARKS = 40; // engine sparks in the run
const FX_MENU_SPARKS = 24;
const FX_MENU_TRAIL = 12; // samples of the menu ship's preview trail
const PRISM = ['#ff3d6e', '#ffb02e', '#f4ff6b', '#4dff88', '#3ef6ff', '#9a5cff'];
const FLAME_HOT = '#ffd23f';
// 2.0.1: signature effects of the exclusive real-money skins (skins[].effect.signature; purely visual)
const GHOST_ECHOES = 3; // Neon-Geist: afterimages of the hull …
const GHOST_GAP = 5; // … every 5 trail samples back
const FLARE_EVERY = 1.5; // s – Sonnensturm: a solar flare …
const FLARE_SPARKS = 14; // … of 14 sparks in one direction …
const FLARE_FLASH = 0.42; // … with a flash ring for 0.42 s
const FX_FLARES = 32;
// 2.0.4 (user request 04.12.2026: Starter-Chrom looked like Kryo, and Hologramm – the dearest credit
// skin – had no effect at all): their own signature effects, again drawn by no other skin
const CHROME_EVERY = 2.4; // s – Starter-Chrom: a mirror glint sweeps over the hull …
const CHROME_SWEEP = 0.5; // … nose to tail in 0.5 s, …
const CHROME_TWINKLE = 0.34; // … a star of light flashes at the nose, then at a wing tip
const CHROME_LIGHT = -2.2; // rad – where the light comes from (screen: up left); it lights one flank
const CHROME_FLANK_FADE = 0.25; // |sin| below this: the lit flank fades out before it changes sides
const HOLO_CYAN = '#3ef6ff'; // Hologramm: the cyan half of the colour split (the other: the trail colour)
const HOLO_GLITCH_EVERY = 2.2; // s – one picture glitch per period, at a pseudo-random moment …
const HOLO_GLITCH = 0.16; // … lasting 0.16 s
const HOLO_LINE = 3; // CSS px between two scanlines

/**
 * Strength of Starter-Chrom's lit flank for lit = sin(heading − CHROME_LIGHT): 0.3 + 0.5·|lit|, faded out
 * towards the light axis, where the lit side changes (2.0.4 review: steering along the axis flipped it
 * from one half of the hull to the other at 30 % – a flicker).
 */
function chromeFlankAlpha(lit) {
  const a = Math.abs(lit);
  return (0.3 + 0.5 * a) * Math.min(1, a / CHROME_FLANK_FADE);
}

function makeSparkBuf(n) {
  return { n, head: 0, x: new Float32Array(n), y: new Float32Array(n), vx: new Float32Array(n), vy: new Float32Array(n), life: new Float32Array(n), max: new Float32Array(n), acc: 0 };
}
const ELITE_HUE_MIN = 15; // degrees: closer to the elite colour than this → contrasting aura
const JOYSTICK_RADIUS = 54; // CSS px, input.js default (the first joystick draw replaces it)
const JOYSTICK_IDLE_A = 0.5; // fixed stick at rest: visible enough to find, quiet enough to ignore
const KNOB_RETURN_RATE = 22; // 1/s – a released fixed-stick knob eases back to the centre
const SHIP_TURN_RATE = 20; // 1/s – the hull eases towards the steering direction (no snapping on thumb jitter)

/** Hue in degrees (0..360) of a CSS colour, or -1 for (near) greys. Build time only. */
function hueOf(color) {
  const c = toRgb(color);
  const r = c[0];
  const g = c[1];
  const b = c[2];
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  if (d < 24) return -1;
  const h = (max === r ? (g - b) / d : max === g ? 2 + (b - r) / d : 4 + (r - g) / d) * 60;
  return h < 0 ? h + 360 : h;
}

// ---------------------------------------------------------------------------------------------
// 2.3 A: the abyss's own look (CONFIG.abyss.look; PLAN-2.3.md A – the 2.2 abyss read as "a dark purple zone").
// Display only: nothing here reaches the simulation, and the decoration's randomness is the renderer's own.

const ABYSS_VIOLET = '#b06bff'; // CONFIG.abyss.zone's accent: the colour when the look names none
const ABYSS_BG = '#030108'; // the void where the lowest quality level draws no deep
// css/ui.css --vr-font-head (a canvas cannot read the custom property)
const HEAD_FONT = "'Avenir Next Condensed', 'Bahnschrift SemiCondensed', Bahnschrift, 'Roboto Condensed', sans-serif-condensed, 'Arial Narrow', system-ui, sans-serif";
const FLOOR_TILE_MAX = 1024; // device px: a larger floor tile is built at this size and drawn scaled (memory)
const DEEP_RES = 0.5; // the deep is built at half resolution: far below, soft is right (and a quarter of the memory)
const DEEP_TILE_MAX = 512;
const LIGHT_OUTER = 1.7; // the darkness is full at this × the light's radius (half dark at the radius itself)
const HOLE_PX = 256; // the light's hole: one soft texture, scaled to the light
const STREAK_MAX = 96; // pool of the rising streaks (CONFIG.abyss.look.streaks.max × the quality's motes share)
const LIGHTS_OUT_RATE = 9; // 1/s: the light shrinks this fast when a warden comes (lights out)
const FALL_DROP = 0.16; // shares of the fall (look.fall.time): the text drops in, …
const FALL_OUT = 0.72; // … stands, and fades out from here
const FALL_FLASH = 0.4; // a new block's flash fades over this share
const FALL_RUSH = 3; // the streaks are up to 1 + this × faster at the fall's start

/** The block (1, 2, …) of depth `depth`: `block` depths each (CONFIG.abyss.block). */
export function abyssBlockOf(depth, block) {
  const b = block >= 1 ? Math.floor(block) : 5;
  const d = depth >= 1 ? Math.floor(depth) : 1;
  return Math.ceil(d / b);
}

/**
 * 2.3 A: the colour of depth `depth`'s block – look.blocks[block − 1], the last one for every deeper block. The HUD's
 * depth gauge and the results card use the same rule (ui/models.js abyssDepthColor; tests/abyss-look.test.mjs).
 */
export function abyssBlockColor(depth, look, block) {
  const list = look && Array.isArray(look.blocks) ? look.blocks : null;
  if (!list || list.length === 0) return ABYSS_VIOLET;
  const c = list[Math.min(abyssBlockOf(depth, block), list.length) - 1];
  return typeof c === 'string' && c ? c : ABYSS_VIOLET;
}

/**
 * 2.3 A: the radius of the player's light at depth `depth` (world units; 0: no darkness) – none before look.dark.from,
 * then look.dark.start, closing by look.dark.step per depth down to look.dark.min, where it stays in every later block.
 */
export function abyssLight(depth, look) {
  const k = look && look.dark;
  if (!k || !(k.from >= 1) || !(depth >= k.from)) return 0;
  const r = k.start - k.step * (Math.floor(depth) - k.from);
  return r > k.min ? r : k.min;
}

/**
 * 2.3 A: how many streaks rise past the player at depth `depth` – look.streaks.count, perDepth more each depth, at most
 * look.streaks.max × the quality level's motes share (`share`, render/quality.js: high 1, medium 0.6, low 0.3); half
 * as many with reduced motion (`calm`).
 */
export function abyssStreaks(depth, look, share, calm) {
  const L = look && look.streaks ? look.streaks : {};
  const s = share > 0 ? Math.min(1, share) : 1;
  const cap = Math.max(6, Math.min(STREAK_MAX, Math.round((L.max > 0 ? L.max : 72) * s)));
  const d = depth >= 1 ? Math.floor(depth) : 1;
  const n = Math.round(((L.count > 0 ? L.count : 18) + (L.perDepth > 0 ? L.perDepth : 0) * (d - 1)) * (calm ? 0.5 : 1));
  return n < cap ? n : cap;
}

/** A small seeded generator (mulberry32): a block's floor is the same every time – never world.rng*. */
function seeded(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let x = s;
    x = Math.imul(x ^ (x >>> 15), x | 1);
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

/** Polygon `pts` ([x0, y0, x1, y1, …]) cut to the half-plane (p − m)·n ≤ 0 (Sutherland–Hodgman; build time only). */
function clipHalf(pts, mx, my, nx, ny) {
  const out = [];
  const n = pts.length;
  for (let i = 0; i < n; i += 2) {
    const ax = pts[i];
    const ay = pts[i + 1];
    const j = (i + 2) % n;
    const bx = pts[j];
    const by = pts[j + 1];
    const da = (ax - mx) * nx + (ay - my) * ny;
    const db = (bx - mx) * nx + (by - my) * ny;
    if (da <= 0) out.push(ax, ay);
    if ((da <= 0) !== (db <= 0)) {
      const k = da / (da - db);
      out.push(ax + (bx - ax) * k, ay + (by - ay) * k);
    }
  }
  return out;
}

/**
 * 2.3 A: the plates of the abyss floor – the Voronoi cells of n × n jittered seeds on a torus of `size` world units, so
 * the tile repeats without a seam: [{ x, y, pts, hole, shade }] (pts in world units; `hole` for about `holeShare` of
 * them: a gap into the deep). The same `seed` (the block) gives the same floor. Build time only.
 */
export function abyssPlates(n, size, holeShare, seed) {
  const rnd = seeded(seed);
  const cell = size / n;
  const sx = new Float64Array(n * n);
  const sy = new Float64Array(n * n);
  for (let i = 0; i < n * n; i++) {
    sx[i] = ((i % n) + 0.5 + (rnd() - 0.5) * 0.76) * cell;
    sy[i] = (Math.floor(i / n) + 0.5 + (rnd() - 0.5) * 0.76) * cell;
  }
  const plates = [];
  for (let gy = 0; gy < n; gy++) {
    for (let gx = 0; gx < n; gx++) {
      const x = sx[gy * n + gx];
      const y = sy[gy * n + gx];
      const r = cell * 2.5;
      let pts = [x - r, y - r, x + r, y - r, x + r, y + r, x - r, y + r];
      // a jittered seed's cell is bounded by seeds at most two cells away (on the torus: wrapped)
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          if (dx === 0 && dy === 0) continue;
          const ix = gx + dx;
          const iy = gy + dy;
          const j = (((iy % n) + n) % n) * n + (((ix % n) + n) % n);
          const ox = sx[j] + Math.floor(ix / n) * size;
          const oy = sy[j] + Math.floor(iy / n) * size;
          pts = clipHalf(pts, (x + ox) * 0.5, (y + oy) * 0.5, ox - x, oy - y);
        }
      }
      plates.push({ x, y, pts, hole: rnd() < holeShare, shade: rnd() });
    }
  }
  return plates;
}

export function createRenderer(canvas, opts = {}) {
  const config = opts.config || {};
  const colors = config.colors || {};
  const weaponsCfg = config.weapons || {};
  const unitsWide = (config.view && config.view.width) || 400;
  const ctx = canvas.getContext('2d', { alpha: false });
  const sprites = createSprites();
  const camera = createCamera();

  const xpList = Array.isArray(colors.xp) && colors.xp.length ? colors.xp : ['#4dffb8', '#4db8ff', '#c77dff'];
  const COL = {
    player: colors.player || '#00f0ff',
    danger: colors.danger || '#ff3b5c',
    gold: colors.gold || '#ffd84d',
    elite: colors.elite || colors.gold || '#ffd84d',
    shield: colors.shield || '#9de9ff',
    credit: colors.credit || colors.gold || '#ffd84d',
    heal: colors.heal || '#ff5fa2',
    magnet: colors.magnet || '#4d8bff',
    neutral: colors.text || '#eaf6ff',
    xp0: xpList[0],
    xp1: xpList[1] || xpList[0],
    xp2: xpList[2] || xpList[1] || xpList[0],
    white: '#ffffff',
    black: '#000000',
    barBg: 'rgba(6,3,16,0.78)',
  };

  let W = 1;
  let H = 1;
  let dpr = 1;
  let pxPerUnit = 1; // device px per world unit at zoom 1
  let viewW = unitsWide;
  let viewH = unitsWide * 1.8;
  let safeTop = 0;
  let safeBottom = 0;
  let time = 0;
  let deadT = 0;
  let lowHpPhase = 0;
  const view = { S: 1, zoom: 1, ox: 0, oy: 0, W: 1, H: 1, dpr: 1 };

  // background caches (rebuilt on resize / palette change)
  let bgPalette = null;
  let bgCanvas = null;
  let gridNearStyle = '#ffffff';
  let gridFarStyle = '#ffffff';
  let gridColor = FALLBACK_PALETTE.grid;
  const moteColors = [FALLBACK_PALETTE.accent, FALLBACK_PALETTE.accent2, '#ffffff'];

  let motesDrawn = MOTES; // 2.0 Phase 8: fewer on a lower quality level
  const moteX = new Float32Array(MOTES);
  const moteY = new Float32Array(MOTES);
  const moteZ = new Float32Array(MOTES);
  const moteP = new Float32Array(MOTES);
  const moteVX = new Float32Array(MOTES);
  const moteVY = new Float32Array(MOTES);
  const moteC = new Uint8Array(MOTES);
  const moteS = new Uint8Array(MOTES); // integer size in device px (set with the depth on resize)

  // 2.0 storm theme: rain streaks (screen space, parallax depth), two tileable cloud layers, sheet
  // lightning (render-only randomness, like the motes)
  const rainX = new Float32Array(RAIN);
  const rainY = new Float32Array(RAIN);
  const rainZ = new Float32Array(RAIN);
  let cloudCanvas = null;
  let cloudCanvas2 = null;
  let sheetT = 0; // s left of the current sheet lightning
  let sheetNext = 2; // s until the next one
  let sheetX = 0.5;
  let sheetY = 0.3;
  let sheetK = 1;

  // 2.0 skin effects: screen-space scratch of the trail samples, engine spark buffers
  const fxSX = new Float32Array(Math.max(TRAIL, FX_MENU_TRAIL));
  const fxSY = new Float32Array(Math.max(TRAIL, FX_MENU_TRAIL));
  const runSparks = makeSparkBuf(FX_SPARKS);
  const menuSparks = makeSparkBuf(FX_MENU_SPARKS);
  // 2.0.1: Sonnensturm's flare sparks and flare clocks (run and menu); the skin effects in use, so a
  // sprite flush (resize) builds their sprites again right away
  const runFlares = makeSparkBuf(FX_FLARES);
  const menuFlares = makeSparkBuf(FX_FLARES);
  const runFlare = { t: 0, flash: 9, ang: 0 };
  const menuFlare = { t: 0, flash: 9, ang: 0 };
  let runFx = null;
  let menuFx = null;
  // 2.0.4: Starter-Chrom's light gradients, built once on the canvas context (hull units, see chromeGrads)
  let chromeFlank = null;
  let chromeGlint = null;

  const trailX = new Float32Array(TRAIL);
  const trailY = new Float32Array(TRAIL);
  let trailHead = 0;
  let trailCount = 0;
  let trailLastX = 0;
  let trailLastY = 0;
  let trailDecay = 0;

  const orbHX = new Float32Array(ORB_MAX * ORB_HIST);
  const orbHY = new Float32Array(ORB_MAX * ORB_HIST);
  const orbHN = new Uint8Array(ORB_MAX);

  const offX = new Float32Array(OFF_MAX);
  const offY = new Float32Array(OFF_MAX);
  const offKind = new Uint8Array(OFF_MAX);
  const offColor = new Array(OFF_MAX).fill('#ffffff');
  let offCount = 0;
  let bossBarOn = false;
  // Device px: bottom edge of the DOM HUD (+ boss bar, + safe area). Something whose body sits
  // behind the HUD counts as off screen (it gets a marker); arrows stay below this line.
  let hudTop = 0;
  let spriteDpr = 0; // DPR + scale the sprite cache was built for (resize rebuilds only on change)
  let spritePx = 0;

  // stage 2 config (read once)
  const bossesCfg = config.bosses && typeof config.bosses === 'object' ? config.bosses : {};
  const portalCfg = config.portal || {};
  const zonesCfg = Array.isArray(config.zones) ? config.zones : [];
  const portalBaseR = portalCfg.radius > 0 ? portalCfg.radius : 30;
  const portalWarnAt = portalCfg.warnAt > 0 ? portalCfg.warnAt : 5;
  const minesCfg = weaponsCfg.mines || null;
  const mineBase = (minesCfg && minesCfg.base && minesCfg.base.size) || 7;
  const mineColor = (minesCfg && minesCfg.color) || '#2bffc6';
  const mineEvoColor = (minesCfg && minesCfg.evolution && minesCfg.evolution.color) || '';
  const playerR = (config.player && config.player.radius) || 13;
  const pickCfg = config.pickups || {};
  const CHEST_R = pickCfg.chestRadius > 0 ? pickCfg.chestRadius : CHEST_R_DEFAULT;
  const CACHE_R = pickCfg.cacheRadius > 0 ? pickCfg.cacheRadius : CACHE_R_DEFAULT;

  // portal presentation state (a new portal id restarts the open animation and the motes)
  let portalKey = null;
  let portalT = 0;
  let portalSpin = 0;
  let portalC1 = FALLBACK_PALETTE.accent;
  let portalC2 = FALLBACK_PALETTE.accent2;
  let lastPortalX = 0;
  let lastPortalY = 0;
  let lastPortalR = 30;
  let lastPortalFinal = false;
  let lastPortalLive = false;
  const pmA = new Float32Array(PORTAL_MOTES);
  const pmR = new Float32Array(PORTAL_MOTES);
  const pmV = new Float32Array(PORTAL_MOTES);
  const bossIdx = new Int32Array(BOSS_MAX);
  let extractT = 0;
  let prewarmedZone = -1; // zone whose boss + portal sprites are built (rebuilt after a resize)
  // stage 3 skins: ship colours whose sprites are built (the run's ship and the menu ship);
  // rebuilt with everything else after a sprite flush, so a resize never leaves a lazy build behind
  let runShipColor = '';
  let runTrailColor = '';
  let menuShipColor = '';
  let menuTrailColor = '';

  let calm = false; // prefers-reduced-motion: gentler closing pulse of the portal
  let abyssRun = false; // 2.3 B: the frame drawn is an abyss run's (draw): its wardens show their rage

  // 2.3 A: the abyss's look (CONFIG.abyss.look) – the floor and the deep of the current block (built once per block and
  // size), the light's hole, the streak pool, the eased light and the fall's text
  const abyssCfg = config.abyss && typeof config.abyss === 'object' ? config.abyss : null;
  const look = abyssCfg && abyssCfg.look && typeof abyssCfg.look === 'object' ? abyssCfg.look : null;
  const abyssBlock = abyssCfg && abyssCfg.block >= 1 ? Math.floor(abyssCfg.block) : 5;
  let abBlock = 0; // the block whose floor and deep are built (0: none)
  let abColor = ABYSS_VIOLET;
  let floorCanvas = null;
  let floorUnits = 420;
  let deepCanvas = null;
  let deepUnits = 420;
  let holeCanvas = null;
  let abLight = 0; // the eased radius of the player's light (world units)
  let abDark = 0; // the eased darkness (0 … look.dark.alpha; the warden's lights out: look.warden.alpha)
  let streakShare = 1; // the quality level's motes share: the streaks' cap (abyssStreaks)
  let deepOn = true; // the lowest quality level draws no deep (plain void under the holes)
  const stX = new Float32Array(STREAK_MAX);
  const stY = new Float32Array(STREAK_MAX);
  const stZ = new Float32Array(STREAK_MAX);
  let fallCanvas = null; // „TIEFE 11", drawn once per fall
  let fallDepth = 0;
  let fallColor = ABYSS_VIOLET;
  let fallBlockStart = false;
  let bossN = 0; // bosses drawEnemies left for drawDeferredBosses (the abyss: above the darkness)

  // menu backdrop
  let menuT = 0;
  let menuAnchorX = -1;
  let menuAnchorY = -1;
  let menuHull = true;
  let menuStep = 0; // 2.0: dt of the current menu frame (menu sparks)

  let jsA = 0;
  let jsBX = 0;
  let jsBY = 0;
  let jsKX = 0;
  let jsKY = 0;
  let jsR = JOYSTICK_RADIUS;
  let shipAng = -Math.PI / 2; // drawn hull angle, eased towards player.facing

  // Elite marker colour per body colour: the gold aura, or white where gold would vanish into a
  // gold-ish body (the dasher). Resolved once per colour; drawEnemies only does a Map lookup.
  const eliteAura = new Map();
  function eliteAuraOf(body) {
    let c = eliteAura.get(body);
    if (c === undefined) {
      const hb = hueOf(body);
      const he = hueOf(COL.elite);
      let dh = hb < 0 || he < 0 ? 180 : Math.abs(hb - he);
      if (dh > 180) dh = 360 - dh;
      c = dh < ELITE_HUE_MIN ? COL.white : COL.elite;
      eliteAura.set(body, c);
    }
    return c;
  }

  // Sprite at its natural size, anchored at the origin of the current transform.
  function blit(s) {
    ctx.drawImage(s.img, s.sx, s.sy, s.w, s.h, -s.ax, -s.ay, s.w, s.h);
  }

  // Sprite stretched onto a unit quad centred on the origin (size comes from the transform).
  function blitUnit(s) {
    ctx.drawImage(s.img, s.sx, s.sy, s.w, s.h, -0.5, -0.5, 1, 1);
  }

  // ---------------------------------------------------------------------------------------------
  // setup

  /**
   * Sizes the backbuffer. Sprite sizes depend only on the DPR and the scale (CSS width), so the
   * sprite cache is flushed and prewarmed only when one of them changed (or rebuild = true, e.g.
   * after a lost GPU context); a height-only resize (toolbar, split screen) keeps every sprite and
   * only drops the aspect-dependent vignettes.
   */
  function resize(cssWidth, cssHeight, deviceRatio, rebuild) {
    const cw = cssWidth > 0 ? cssWidth : 1;
    const ch = cssHeight > 0 ? cssHeight : 1;
    dpr = deviceRatio > 0 ? deviceRatio : 1;
    W = Math.max(1, Math.round(cw * dpr));
    H = Math.max(1, Math.round(ch * dpr));
    // 2.1.3: a forced rebuild also takes a fresh backing store (setting the width does that even when it is
    // unchanged) – see main.js endOverlay: after a native ad the old one could stay slow for the rest of the run
    if (canvas.width !== W || rebuild === true) canvas.width = W;
    if (canvas.height !== H) canvas.height = H;
    // 2.0 landscape: CONFIG.view.width units on the SHORT side – portrait as before (the width),
    // landscape shows the same view turned (e.g. 844 × 390 CSS px → 866 × 400 units)
    const cssPerUnit = Math.min(cw, ch) / unitsWide;
    pxPerUnit = cssPerUnit * dpr;
    viewW = cw / cssPerUnit;
    viewH = ch / cssPerUnit;
    camera.viewW = viewW;
    camera.viewH = viewH;
    view.W = W;
    view.H = H;
    view.dpr = dpr;
    bgPalette = null;
    seedMotes();
    // 2.3 A: the abyss's floor, deep and fall text follow the size (built again at the next abyss frame)
    abBlock = 0;
    floorCanvas = null;
    deepCanvas = null;
    fallCanvas = null;
    fallDepth = 0;
    seedStreaks();
    if (rebuild === true || dpr !== spriteDpr || pxPerUnit !== spritePx) {
      spriteDpr = dpr;
      spritePx = pxPerUnit;
      sprites.reset(dpr);
      prewarm();
    } else {
      sprites.clearVignettes();
      prewarmVignettes();
    }
  }

  /** Full-screen vignettes (shade + red hurt / low-HP pulse) for the current aspect ratio. */
  function prewarmVignettes() {
    sprites.vignette(COL.black, W, H);
    sprites.vignette(COL.danger, W, H);
  }

  /** Safe-area insets in CSS px (keeps off-screen arrows clear of notches). */
  function setSafeArea(top, bottom) {
    safeTop = top > 0 ? top : 0;
    safeBottom = bottom > 0 ? bottom : 0;
  }

  let hudTopCss = HUD_TOP_CSS;
  /** 2.0: the HUD's height for the off-screen arrows – the compact landscape HUD is lower. */
  function setLandscape(on) {
    hudTopCss = on === true ? HUD_TOP_LANDSCAPE_CSS : HUD_TOP_CSS;
  }

  function seedMotes() {
    for (let i = 0; i < MOTES; i++) {
      moteX[i] = Math.random() * W;
      moteY[i] = Math.random() * H;
      moteZ[i] = 0.15 + Math.random() * 0.6;
      moteS[i] = quantize((2.2 + moteZ[i] * 7) * dpr);
      moteP[i] = Math.random() * TAU;
      moteVX[i] = (Math.random() - 0.5) * 8 * dpr;
      moteVY[i] = (-4 - Math.random() * 10) * dpr;
      moteC[i] = Math.random() < 0.5 ? 0 : Math.random() < 0.6 ? 1 : 2;
    }
  }

  /** 2.3 A: the abyss's streaks over the screen (render-only randomness, like the motes). */
  function seedStreaks() {
    for (let i = 0; i < STREAK_MAX; i++) {
      stX[i] = Math.random() * W;
      stY[i] = Math.random() * H;
      stZ[i] = 0.2 + Math.random() * 0.8;
    }
  }

  /**
   * Builds the sprites of the first seconds of every run up front (same keys as the draw code), so
   * the first enemy, shot, pickup, telegraph or hit never builds a glow sprite mid-frame.
   * fx.prewarm() adds the FX colours and the damage-number atlases.
   */
  function prewarm() {
    const enemies = config.enemies;
    const eliteMul = (config.elite && config.elite.radiusMul) || 1.45;
    const bulletColor = colors.enemyBullet || COL.danger;
    if (enemies) {
      for (const type in enemies) {
        const e = enemies[type];
        if (!e || !e.color) continue;
        const r = e.radius || e.r || 12;
        const size = quantize(r * pxPerUnit);
        const eliteSize = quantize(r * eliteMul * pxPerUnit);
        sprites.enemy(e.shape, e.color, size);
        sprites.flash(e.shape, size);
        sprites.enemy(e.shape, e.color, eliteSize);
        sprites.flash(e.shape, eliteSize);
        sprites.elite(e.shape, eliteAuraOf(e.color), eliteSize);
        sprites.dot(e.color);
        if (e.childRadius > 0 && e.childType && enemies[e.childType]) {
          const child = enemies[e.childType];
          const cs = quantize(e.childRadius * pxPerUnit);
          sprites.enemy(child.shape, child.color, cs);
          sprites.flash(child.shape, cs);
        }
        if (e.bulletRadius > 0) sprites.enemyBullet(bulletColor, enemyBulletSize());
      }
    }
    // start weapons at level 1 and their evolutions at the evolved size (only sizes scaled by the
    // area stat are built when they first appear) – the evolve moment builds no sprite mid-frame
    for (const id in weaponsCfg) {
      const w = weaponsCfg[id];
      if (!w || !w.color || !w.base || !(w.base.size > 0)) continue;
      const size = quantize(w.base.size * pxPerUnit);
      const evo = w.evolution && typeof w.evolution.color === 'string' ? w.evolution : null;
      const evoSize = evo ? quantize(evolvedSize(w) * pxPerUnit) : 0;
      if (w.kind === 'bolt') {
        sprites.projectile('bolt', w.color, size);
        if (evo) sprites.projectile('bolt', evo.color, evoSize);
      } else if (w.kind === 'orbit') {
        sprites.drone(w.color, size);
        sprites.dot(w.color);
        if (evo) {
          sprites.drone(evo.color, evoSize);
          sprites.dot(evo.color);
          if (w.base.needleSize > 0) sprites.projectile('needle', evo.color, quantize(w.base.needleSize * pxPerUnit));
        }
      }
    }
    const pk = config.pickups;
    if (pk) {
      const xr = Array.isArray(pk.xpRadius) ? pk.xpRadius : [];
      if (xr[0] > 0) sprites.pickup('xp', COL.xp0, quantize(xr[0] * pxPerUnit));
      if (xr[1] > 0) sprites.pickup('xp', COL.xp1, quantize(xr[1] * pxPerUnit));
      if (xr[2] > 0) sprites.pickup('xp', COL.xp2, quantize(xr[2] * pxPerUnit));
      if (pk.creditRadius > 0) sprites.pickup('credit', COL.credit, quantize(pk.creditRadius * pxPerUnit));
      if (pk.healRadius > 0) sprites.pickup('heal', COL.heal, quantize(pk.healRadius * pxPerUnit));
      if (pk.magnetRadius > 0) sprites.pickup('magnet', COL.magnet, quantize(pk.magnetRadius * pxPerUnit));
    }
    // telegraphs, off-screen arrows, joystick
    sprites.beam(COL.danger, false);
    sprites.beam(COL.danger, true);
    sprites.arrow(COL.danger);
    sprites.ring(COL.white, quantize(jsR * dpr));
    // ship, trail, glow and i-frame bubble of every character
    const pr = (config.player && config.player.radius) || 13;
    const shipSize = quantize(pr * pxPerUnit * 1.05);
    const bubble = quantize(pr * pxPerUnit * 1.7);
    sprites.ship(COL.player, shipSize);
    sprites.ring(COL.player, bubble);
    sprites.glow(COL.player);
    sprites.dot(COL.player);
    // Nova-Bastion shield (drawPlayer) and the full-screen vignettes (shade, red hurt pulse)
    sprites.ring(COL.shield, quantize(pr * pxPerUnit * 1.9));
    sprites.glow(COL.shield);
    prewarmVignettes();
    const chars = config.characters;
    if (chars) {
      for (const id in chars) {
        const c = chars[id] && chars[id].color;
        if (typeof c !== 'string' || c === COL.player) continue;
        sprites.ship(c, shipSize);
        sprites.ring(c, bubble);
        sprites.glow(c);
        sprites.dot(c);
      }
    }
    sprites.dot(COL.white);
    sprites.dot(COL.danger);
    prewarmStage2();
  }

  function enemyBulletSize() {
    return quantize(ENEMY_BULLET_R * pxPerUnit * 1.3);
  }

  /** World size of an evolved weapon's projectile / drone before the area stat (base + levels + evolution). */
  function evolvedSize(w) {
    let s = w.base.size;
    if (Array.isArray(w.levels)) {
      for (let i = 0; i < w.levels.length; i++) {
        const add = w.levels[i] && w.levels[i].add;
        if (add && add.size > 0) s += add.size;
      }
    }
    const ea = w.evolution && w.evolution.add;
    if (ea && ea.size > 0) s += ea.size;
    return s;
  }

  function shipMenuSize() {
    return quantize(playerR * pxPerUnit * 1.05 * MENU_SHIP_SCALE);
  }

  /** Portal sprites of one colour pair (base radius in device px). */
  function prewarmPortal(c1, c2, prPx) {
    sprites.vortex(c1, c2, prPx);
    sprites.dashRing(c1, 12, quantize(prPx * 1.16));
    sprites.dashRing(c2, 7, quantize(prPx * 0.62));
    sprites.glow(c1);
    sprites.glow(c2);
    sprites.dot(c1);
    sprites.dot(c2);
    sprites.arrow(c1);
    sprites.dashRing(c1, 8, quantize(MARK_R * dpr));
  }

  /** Big, mostly empty rings are built at half resolution and drawn 2× (saves atlas space). */
  function outerRingPx(baseR) {
    return quantize(baseR * OUTER_R * pxPerUnit * 0.5);
  }

  function pullRingPx() {
    return quantize(MINE_PULL_R * pxPerUnit * 0.5);
  }

  /**
   * Every sprite one boss type needs (body, hit flash, crown, core, phase ring, aura). Boss volleys
   * use the shared enemy-bullet sprite (the sim colours every enemy bullet colors.enemyBullet).
   */
  /** Plates of a boss crown: 8 for the classic zone-boss star, 6 for TEMPEST's arms, else 5. */
  function plateCount(shape) {
    return shape === 'boss' ? 8 : shape === 'tempest' ? 6 : 5;
  }

  function prewarmBoss(b) {
    if (!b || typeof b !== 'object' || !b.color || !b.shape || !(b.radius > 0)) return;
    const accent = b.accent || COL.white;
    const size = quantize(b.radius * pxPerUnit);
    sprites.enemy(b.shape, b.color, size);
    sprites.flash(b.shape, size);
    sprites.plates(accent, plateCount(b.shape), quantize(b.radius * PLATE_R * pxPerUnit));
    sprites.dashRing(accent, 6, quantize(b.radius * CORE_R * pxPerUnit));
    sprites.dashRing(b.color, 16, outerRingPx(b.radius));
    sprites.glow(b.color);
    sprites.glow(accent);
    sprites.dot(b.color);
    sprites.dot(accent);
    sprites.arrow(b.color);
  }

  /**
   * Sprites of one zone's run: the mini-boss, the zone boss and the zone's portal colours. Called
   * on every run start (cached, so a repeat costs nothing) and again after a resize, so a boss
   * spawn or a portal never builds a sprite mid-run – without building every zone up front.
   */
  function prewarmZone(index) {
    const zone = zonesCfg[index] || null;
    prewarmedZone = index;
    prewarmBoss(bossesCfg.hunter);
    if (zone && zone.boss) prewarmBoss(bossesCfg[zone.boss]);
    const pal = (zone && zone.palette) || FALLBACK_PALETTE;
    const a1 = pal.accent || FALLBACK_PALETTE.accent;
    prewarmPortal(a1, pal.accent2 || a1, quantize(portalBaseR * pxPerUnit));
  }

  /**
   * Zone-independent stage-2 sprites (golden final portal, chest, credit cache, mines, telegraph
   * markers, menu ships); prewarmZone() adds the bosses and portal colours of the run's zone.
   */
  function prewarmStage2() {
    sprites.enemyBullet(colors.enemyBullet || COL.danger, enemyBulletSize());
    sprites.glow(COL.danger);
    sprites.hole();
    sprites.target(COL.danger, quantize(TARGET_R * pxPerUnit));
    sprites.dashRing(COL.danger, 16, quantize(TELE_RING_R * pxPerUnit));
    prewarmPortal(COL.gold, COL.white, quantize(portalBaseR * pxPerUnit));
    sprites.pillar(COL.gold);
    sprites.chest(COL.gold, quantize(CHEST_R * pxPerUnit));
    sprites.cache(COL.credit, quantize(CACHE_R * pxPerUnit));
    sprites.glow(COL.gold);
    sprites.glow(COL.credit);
    if (minesCfg) {
      const ms = quantize(mineBase * pxPerUnit);
      sprites.mine(mineColor, ms);
      sprites.glow(mineColor);
      if (mineEvoColor) {
        sprites.mine(mineEvoColor, ms);
        sprites.glow(mineEvoColor);
        sprites.dashRing(mineEvoColor, 10, pullRingPx());
      }
    }
    // menu: big idle ship of every character + the pad ring
    const big = shipMenuSize();
    sprites.ship(COL.player, big);
    const chars = config.characters;
    if (chars) {
      for (const id in chars) {
        const c = chars[id] && chars[id].color;
        if (typeof c === 'string') sprites.ship(c, big);
      }
    }
    if (prewarmedZone >= 0) prewarmZone(prewarmedZone); // resize mid-run: the run's zone again
    // stage 3: the skin colours in use (run ship and menu ship) after a sprite flush
    if (runShipColor) prewarmRunShip(runShipColor, runTrailColor);
    if (menuShipColor) prewarmMenuShip(menuShipColor, menuTrailColor);
    if (runFx) prewarmFx(runFx, runShipColor, runTrailColor); // 2.0.1: effect skins too
    if (menuFx) prewarmFx(menuFx, menuShipColor, menuTrailColor);
  }

  /**
   * Run sprites of one ship colour (skin or character): hull, glow, i-frame bubble, trail / flame
   * dots and the death / revive burst colours (fx particles use dot + glow of player.color).
   */
  function prewarmRunShip(color, trail) {
    const shipSize = quantize(playerR * pxPerUnit * 1.05);
    sprites.ship(color, shipSize);
    sprites.ring(color, quantize(playerR * pxPerUnit * 1.7));
    sprites.glow(color);
    sprites.dot(color);
    if (trail && trail !== color) {
      sprites.dot(trail);
      sprites.glow(trail);
    }
  }

  /** Menu sprites of one ship colour: the big idle hull, its glow and the engine flame. */
  function prewarmMenuShip(color, trail) {
    sprites.ship(color, shipMenuSize());
    sprites.glow(color);
    sprites.dot(color);
    if (trail && trail !== color) sprites.dot(trail);
  }

  /**
   * Builds the run and menu sprites of a ship colour pair (stage 3: a skin picked in the shop),
   * so neither the menu nor the next run builds them lazily. Remembered for rebuilds after a resize.
   */
  function prewarmShip(color, trail, fx) {
    if (typeof color !== 'string' || !color) return;
    const t = typeof trail === 'string' && trail ? trail : color;
    menuShipColor = color;
    menuTrailColor = t;
    prewarmMenuShip(color, t);
    prewarmRunShip(color, t);
    menuFx = fx && typeof fx === 'object' ? fx : null;
    prewarmFx(fx, color, t);
  }

  /**
   * 2.0: the sprites a skin effect needs (aura rings at run and menu size, spark and prism dots);
   * 2.0.1: the exclusive skins' signature effects (afterimage hulls, wisps, corona, flare ring);
   * 2.0.4: Starter-Chrom's stars of light, Hologramm's colour-split hulls and frame corners.
   */
  function prewarmFx(fx, color, trail) {
    if (!fx || typeof fx !== 'object') return;
    if (fx.signature === 'ghost' && typeof color === 'string' && color) {
      const t = typeof trail === 'string' && trail ? trail : color;
      sprites.ship(t, quantize(playerR * pxPerUnit * 1.05));
      sprites.ship(color, shipMenuSize());
      sprites.ship(t, shipMenuSize());
      sprites.glow(color);
      sprites.glow(t);
      sprites.dot(color);
      sprites.dot(t);
    } else if (fx.signature === 'corona') {
      const a = fx.aura || FLAME_HOT;
      const h = fx.sparks || COL.white;
      for (const menu of [false, true]) {
        const base = coronaBase(menu);
        sprites.corona(a, 12, base);
        sprites.corona(h, 8, quantize(base * 0.7));
        sprites.ring(a, flareRingBase(menu));
      }
      sprites.glow(a);
      sprites.glow(COL.white);
      sprites.dot(h);
    } else if (fx.signature === 'chrome') {
      sprites.dot(COL.white);
      sprites.glow(COL.white);
    } else if (fx.signature === 'holo' && typeof color === 'string' && color) {
      const t = typeof trail === 'string' && trail ? trail : color;
      for (const size of [quantize(playerR * pxPerUnit * 1.05), shipMenuSize()]) {
        sprites.ship(t, size);
        sprites.ship(HOLO_CYAN, size);
      }
      sprites.dot(color);
    }
    if (fx.aura) {
      sprites.dashRing(fx.aura, 10, auraBase(false));
      sprites.dashRing(fx.aura, 10, auraBase(true));
      sprites.glow(fx.aura);
    }
    if (fx.sparks) sprites.dot(fx.sparks);
    if (fx.trail === 'prism') for (let i = 0; i < PRISM.length; i++) sprites.dot(PRISM[i]);
    if (fx.trail === 'flame') sprites.dot(fx.sparks || FLAME_HOT);
  }

  /** Aura sprite radius in device px (run: around the ship; menu: around the big idle hull). */
  function auraBase(menu) {
    return quantize(playerR * pxPerUnit * (menu ? MENU_SHIP_SCALE : 1) * 1.9);
  }

  /** 2.0.1: corona radius (tips of the long rays) and the flare ring's start radius, device px. */
  function coronaBase(menu) {
    return quantize(playerR * pxPerUnit * (menu ? MENU_SHIP_SCALE : 1) * 2.5);
  }

  function flareRingBase(menu) {
    return quantize(playerR * pxPerUnit * (menu ? MENU_SHIP_SCALE : 1) * 1.5);
  }

  // --- 2.0 skin effects ---------------------------------------------------------------------------

  /**
   * The trail of an effect skin: n samples in screen px (xs/ys, oldest first), base size rs.
   * 'pulse' – a beat travels down the trail; 'flame' – flickering, jittering, hot sparks in between;
   * 'glitch' – stepped, shifted bars in ship and trail colour; 'bolt' – a crackling line with a white
   * core; 'prism' – the colours of the spectrum running along. Additive, like the plain trail.
   */
  function drawTrailFx(n, xs, ys, rs, color, ship, style, hot) {
    if (n <= 0) return;
    ctx.globalCompositeOperation = 'lighter';
    if (style === 'bolt') {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        const f = (i + 1) / (n + 1);
        const j = rs * 0.55 * (1 - 0.6 * f);
        const x = xs[i] + (Math.random() - 0.5) * j;
        const y = ys[i] + (Math.random() - 0.5) * j;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = color;
      ctx.lineWidth = Math.max(1, rs * 0.28);
      ctx.globalAlpha = 0.55;
      ctx.stroke();
      ctx.strokeStyle = COL.white;
      ctx.lineWidth = Math.max(1, rs * 0.09);
      ctx.globalAlpha = 0.9;
      ctx.stroke();
      return;
    }
    if (style === 'glitch') {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      const stepT = (time * 14) | 0;
      for (let i = 0; i < n; i++) {
        const f = (i + 1) / (n + 1);
        const hsh = ((i * 73 + stepT * 151) % 97) / 97;
        const jx = (hsh - 0.5) * rs * (hsh > 0.62 ? 1.6 : 0.3);
        const w = rs * (0.45 + 1.0 * f);
        const h = rs * (hsh > 0.85 ? 0.5 : 0.26);
        ctx.fillStyle = i % 2 === 0 ? color : ship;
        ctx.globalAlpha = 0.12 + 0.55 * f;
        ctx.fillRect(xs[i] + jx - w * 0.5, ys[i] - h * 0.5, w, h);
      }
      return;
    }
    const dot = sprites.dot(color);
    const dotHot = style === 'flame' ? sprites.dot(hot || FLAME_HOT) : dot;
    const shift = (time * 10) | 0;
    for (let i = 0; i < n; i++) {
      const f = (i + 1) / (n + 1);
      let s = rs * (0.45 + 1.1 * f);
      let a = 0.05 + 0.33 * f * f;
      let x = xs[i];
      let y = ys[i];
      let spr = dot;
      if (style === 'pulse') {
        const w = 0.5 + 0.5 * Math.sin(time * 9 - i * 0.9);
        s *= 0.7 + 0.7 * w;
        a *= 0.6 + 1.1 * w;
      } else if (style === 'flame') {
        const k = 1 - f;
        s *= 0.75 + 0.6 * Math.random();
        a *= 0.8 + 0.7 * Math.random();
        x += (Math.random() - 0.5) * rs * 0.5 * k;
        y += (Math.random() - 0.5) * rs * 0.5 * k;
        if (i % 3 === 1) spr = dotHot;
      } else if (style === 'prism') {
        spr = sprites.dot(PRISM[(i + shift) % PRISM.length]);
        a *= 1.4;
      }
      ctx.globalAlpha = a > 1 ? 1 : a;
      ctx.setTransform(s, 0, 0, s, x, y);
      blitUnit(spr);
    }
  }

  /** A slowly turning dashed ring with a soft glow around the ship (base = auraBase()). */
  function drawAura(color, sx, sy, k, base) {
    ctx.globalCompositeOperation = 'lighter';
    const ring = sprites.dashRing(color, 10, base);
    ctx.globalAlpha = 0.45 + 0.15 * Math.sin(time * 3.1);
    spin(time * 1.1, k, sx, sy);
    blit(ring);
    ctx.globalAlpha = 0.3 + 0.1 * Math.sin(time * 2.3 + 1);
    spin(-time * 0.7, k * 0.82, sx, sy);
    blit(ring);
    const g = sprites.glow(color);
    const gk = (base * k * 2.6) / g.w;
    ctx.globalAlpha = 0.14;
    ctx.setTransform(gk, 0, 0, gk, sx, sy);
    blit(g);
  }

  // --- 2.0.1 signature effects of the exclusive skins ----------------------------------------------

  /** Neon-Geist: how see-through the hull is right now – breathing, with a short fade every 2.6 s. */
  function ghostAlpha() {
    const a = 0.6 + 0.12 * Math.sin(time * 2.4);
    return time % 2.6 < 0.14 ? a * 0.45 : a;
  }

  /** Neon-Geist: a breathing halo in the ship colour with a core in the trail colour (instead of the aura ring). */
  function drawGhostHalo(color, trail, sx, sy, rs) {
    ctx.globalCompositeOperation = 'lighter';
    const g = sprites.glow(color);
    const k = (rs * (5.6 + 0.7 * Math.sin(time * 2.4))) / g.w;
    ctx.globalAlpha = 0.21 + 0.08 * Math.sin(time * 2.4);
    ctx.setTransform(k, 0, 0, k, sx, sy);
    blit(g);
    const g2 = sprites.glow(trail);
    const k2 = (rs * 2.8) / g2.w;
    ctx.globalAlpha = 0.12 + 0.06 * Math.sin(time * 3.1 + 1);
    ctx.setTransform(k2, 0, 0, k2, sx, sy);
    blit(g2);
  }

  /** Neon-Geist: two wisps (ship and trail colour) circling the hull, each with a short tail. */
  function drawWisps(color, trail, sx, sy, rs) {
    ctx.globalCompositeOperation = 'lighter';
    for (let w = 0; w < 2; w++) {
      const c = w === 0 ? color : trail;
      const dot = sprites.dot(c);
      const base = time * 2.6 + w * Math.PI;
      const R = rs * (1.9 + 0.2 * Math.sin(time * 1.7 + w * 2));
      for (let j = 3; j >= 0; j--) {
        const a = base - j * 0.24;
        const px = sx + Math.cos(a) * R;
        const py = sy + Math.sin(a) * R * 0.86;
        const f = 1 - j / 4;
        const sz = rs * (0.3 + 0.44 * f);
        ctx.globalAlpha = 0.95 * f;
        ctx.setTransform(sz, 0, 0, sz, px, py);
        blitUnit(dot);
        if (j === 0) {
          const g = sprites.glow(c);
          const gk = (rs * 2) / g.w;
          ctx.globalAlpha = 0.5;
          ctx.setTransform(gk, 0, 0, gk, px, py);
          blit(g);
        }
      }
    }
  }

  /** Sonnensturm: two counter-turning, breathing ray rings around the hull (base = coronaBase(), k = zoom). */
  function drawCorona(outer, inner, sx, sy, k, base) {
    ctx.globalCompositeOperation = 'lighter';
    const pulse = 1 + 0.07 * Math.sin(time * 4.2);
    ctx.globalAlpha = 0.56 + 0.12 * Math.sin(time * 2.9);
    spin(time * 0.45, k * pulse, sx, sy);
    blit(sprites.corona(outer, 12, base));
    ctx.globalAlpha = 0.36 + 0.14 * Math.sin(time * 5.3 + 1);
    spin(-time * 0.8, k * (2 - pulse), sx, sy);
    blit(sprites.corona(inner, 8, quantize(base * 0.7)));
    const g = sprites.glow(outer);
    const gk = (base * k * 2.6) / g.w;
    ctx.globalAlpha = 0.14;
    ctx.setTransform(gk, 0, 0, gk, sx, sy);
    blit(g);
  }

  /** Sonnensturm: the white-hot core, drawn under the hull (the hull stays readable on top). */
  function drawSunCore(sx, sy, rs) {
    ctx.globalCompositeOperation = 'lighter';
    const g = sprites.glow(COL.white);
    const k = (rs * (1.7 + 0.25 * Math.sin(time * 7))) / g.w;
    ctx.globalAlpha = 0.26;
    ctx.setTransform(k, 0, 0, k, sx, sy);
    blit(g);
  }

  /** Writes n sparks at (x, y) into buf, flying out in direction ang ± cone / 2 (a solar flare). */
  function sparkBurst(buf, n, x, y, ang, cone, speed, life) {
    for (let k = 0; k < n; k++) {
      const i = buf.head;
      buf.head = (buf.head + 1) % buf.n;
      const a = ang + (Math.random() - 0.5) * cone;
      const v = speed * (0.55 + 0.7 * Math.random());
      buf.x[i] = x;
      buf.y[i] = y;
      buf.vx[i] = Math.cos(a) * v;
      buf.vy[i] = Math.sin(a) * v;
      const l = life * (0.6 + 0.6 * Math.random());
      buf.life[i] = l;
      buf.max[i] = l;
    }
  }

  /**
   * Sonnensturm: every FLARE_EVERY s a flare – sparks burst out in a random direction (in the space of
   * buf: world units in the run, device px in the menu) and a flash ring opens around the hull.
   */
  function drawFlares(st, buf, dt, x, y, speed, life, S, ox, oy, size, sx, sy, k, menu, hot, ring) {
    st.t += dt;
    if (st.t >= FLARE_EVERY) {
      st.t -= FLARE_EVERY;
      st.ang = Math.random() * TAU;
      st.flash = 0;
      sparkBurst(buf, FLARE_SPARKS, x, y, st.ang, 1.4, speed, life);
    }
    sparksStep(buf, dt, 0, 0, 0, 0, 0, 0, 0, hot, S, ox, oy, size);
    if (st.flash < FLARE_FLASH) {
      st.flash += dt;
      const u = st.flash / FLARE_FLASH;
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.7 * (1 - u) * (1 - u);
      const sc = k * (0.8 + 1.5 * u);
      ctx.setTransform(sc, 0, 0, sc, sx, sy);
      blit(sprites.ring(ring, flareRingBase(menu)));
    }
  }

  // --- 2.0.4 signature effects of Starter-Chrom and Hologramm --------------------------------------
  // Both work on the hull itself: (a, b, c, d, e, f) is the transform the hull sprite is drawn with,
  // size its sprite size (traceShipHull clips to its outline), rs its radius on screen.

  /**
   * Starter-Chrom's light in hull units (nose at x = 1.38, wing tips at y = ±0.9): the lit flank,
   * brightest at the keel where it ends sharply, and the mirror glint – a broad and a thin stripe.
   */
  function chromeGrads() {
    if (chromeFlank !== null) return;
    chromeFlank = ctx.createLinearGradient(0, -1, 0, 0);
    chromeFlank.addColorStop(0, 'rgba(255,255,255,0.05)');
    chromeFlank.addColorStop(0.7, 'rgba(255,255,255,0.32)');
    chromeFlank.addColorStop(1, 'rgba(255,255,255,0.7)');
    chromeGlint = ctx.createLinearGradient(-0.5, 0, 0.5, 0);
    chromeGlint.addColorStop(0, 'rgba(255,255,255,0)');
    chromeGlint.addColorStop(0.2, 'rgba(255,255,255,0)');
    chromeGlint.addColorStop(0.38, 'rgba(255,255,255,1)');
    chromeGlint.addColorStop(0.5, 'rgba(255,255,255,0.1)');
    chromeGlint.addColorStop(0.6, 'rgba(255,255,255,0.85)');
    chromeGlint.addColorStop(0.68, 'rgba(255,255,255,0)');
    chromeGlint.addColorStop(1, 'rgba(255,255,255,0)');
  }

  /**
   * Starter-Chrom: polished metal. The flank facing the light (CHROME_LIGHT, fixed on screen, so
   * steering moves the reflection) is lit up to a sharp edge at the keel; every CHROME_EVERY s a
   * mirror glint runs from the nose to the tail, a star of light flashes at the nose and then at a
   * wing tip (the two wings take turns).
   */
  function drawChrome(a, b, c, d, e, f, size, rs, facing) {
    chromeGrads();
    ctx.globalCompositeOperation = 'lighter';
    ctx.setTransform(a, b, c, d, e, f);
    ctx.save();
    traceShipHull(ctx, size);
    ctx.clip();
    const lit = Math.sin(facing - CHROME_LIGHT); // > 0: the flank at hull y < 0 faces the light
    ctx.globalAlpha = chromeFlankAlpha(lit);
    ctx.transform(size, 0, 0, lit < 0 ? -size : size, 0, 0);
    ctx.fillStyle = chromeFlank;
    ctx.fillRect(-1, -1, 2.6, 1);
    const ph = time % CHROME_EVERY;
    if (ph < CHROME_SWEEP) {
      ctx.globalAlpha = 0.95;
      ctx.transform(1, 0, 0.5, 1, 1.75 - (ph / CHROME_SWEEP) * 3.1, 0); // slanted, nose → tail
      ctx.fillStyle = chromeGlint;
      ctx.fillRect(-0.5, -1, 1, 2);
    }
    ctx.restore();
    if (ph < CHROME_TWINKLE) drawStar(a * 1.38 * size + e, b * 1.38 * size + f, rs * 0.95, Math.sin((Math.PI * ph) / CHROME_TWINKLE));
    const u = (ph - CHROME_SWEEP * 0.75) / CHROME_TWINKLE;
    if (u > 0 && u < 1) {
      const lx = -0.9 * size;
      const ly = (Math.floor(time / CHROME_EVERY) % 2 === 0 ? 0.9 : -0.9) * size;
      drawStar(a * lx + c * ly + e, b * lx + d * ly + f, rs * 0.75, Math.sin(Math.PI * u));
    }
  }

  /** Starter-Chrom: a four-point star of light at (x, y), s px, k = 0 … 1 (it grows and turns a little). */
  function drawStar(x, y, s, k) {
    if (!(k > 0)) return;
    const dot = sprites.dot(COL.white);
    const len = s * (0.7 + 1.7 * k);
    const w = s * 0.2;
    const ca = Math.cos(0.3 + 0.5 * k);
    const sa = Math.sin(0.3 + 0.5 * k);
    ctx.globalAlpha = k;
    ctx.setTransform(ca * len, sa * len, -sa * w, ca * w, x, y);
    blitUnit(dot);
    ctx.setTransform(ca * w, sa * w, -sa * len, ca * len, x, y);
    blitUnit(dot);
    const g = sprites.glow(COL.white);
    const gk = (s * 1.4 * k) / g.w;
    ctx.globalAlpha = 0.7 * k;
    ctx.setTransform(gk, 0, 0, gk, x, y);
    blit(g);
  }

  /**
   * Hologramm: 0 = no picture glitch right now, else 0 … 1 through it. One glitch per HOLO_GLITCH_EVERY
   * s at a pseudo-random moment of the period (a hash of its index – the same in every frame); none
   * with prefers-reduced-motion.
   */
  function holoGlitch() {
    if (calm) return 0;
    const n = Math.floor(time / HOLO_GLITCH_EVERY);
    const h = Math.sin(n * 12.9898) * 43758.5453;
    const at = (h - Math.floor(h)) * (HOLO_GLITCH_EVERY - HOLO_GLITCH);
    const u = (time - n * HOLO_GLITCH_EVERY - at) / HOLO_GLITCH;
    return u >= 0 && u < 1 ? Math.max(u, 0.001) : 0;
  }

  /** Hologramm: a second pseudo-random number 0 … 1 per glitch period (where it tears, which way). */
  function holoRnd() {
    const h = Math.sin(Math.floor(time / HOLO_GLITCH_EVERY) * 78.233) * 43758.5453;
    return h - Math.floor(h);
  }

  /** Hologramm: the projection's frame – four corner brackets around the hull, breathing; a glitch jolts it. */
  function drawHoloFrame(color, sx, sy, rs) {
    ctx.globalCompositeOperation = 'lighter';
    const dot = sprites.dot(color);
    const gl = holoGlitch();
    const R = rs * (1.95 + 0.08 * Math.sin(time * 2.1));
    const L = rs * 0.8;
    const w = Math.max(1.2 * dpr, rs * 0.13);
    const jolt = gl > 0 ? rs * 0.25 * (holoRnd() < 0.5 ? 1 : -1) : 0;
    ctx.globalAlpha = gl > 0 ? 0.32 : 0.65;
    for (let q = 0; q < 4; q++) {
      const ox = q & 1 ? 1 : -1;
      const oy = q & 2 ? 1 : -1;
      const cx = sx + ox * R + jolt;
      const cy = sy + oy * R;
      ctx.setTransform(L, 0, 0, w, cx - ox * L * 0.5, cy);
      blitUnit(dot);
      ctx.setTransform(w, 0, 0, L, cx, cy - oy * L * 0.5);
      blitUnit(dot);
    }
  }

  /**
   * Hologramm: the hull as a projection – a trail-coloured and a cyan copy split sideways (wider in a
   * glitch), the hull itself slightly see-through and, in a glitch, torn into two slices that shift
   * apart; scanlines run down over it and a brighter refresh bar follows. alpha: 0.3 while blinking.
   */
  function drawHoloShip(ship, trail, a, b, c, d, x, y, size, rs, alpha) {
    const gl = holoGlitch();
    const rnd = gl > 0 ? holoRnd() : 0;
    const split = rs * (gl > 0 ? 0.36 : calm ? 0.18 : 0.18 + 0.04 * Math.sin(time * 9));
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.6 * alpha;
    ctx.setTransform(a, b, c, d, x - split, y);
    blit(sprites.ship(trail, size));
    ctx.setTransform(a, b, c, d, x + split, y);
    blit(sprites.ship(HOLO_CYAN, size));
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 0.88 * alpha;
    if (gl > 0) {
      const cut = y + rs * (rnd * 1.2 - 0.6);
      const off = rs * (0.22 + 0.2 * rnd) * (rnd < 0.5 ? 1 : -1);
      const ext = rs * 3;
      for (let part = 0; part < 2; part++) {
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.beginPath();
        if (part === 0) ctx.rect(x - ext, y - ext, ext * 2, cut - y + ext);
        else ctx.rect(x - ext, cut, ext * 2, y + ext - cut);
        ctx.clip();
        ctx.setTransform(a, b, c, d, x + (part === 0 ? off : -0.6 * off), y);
        blit(ship);
        ctx.restore();
      }
    } else {
      ctx.setTransform(a, b, c, d, x, y);
      blit(ship);
    }
    ctx.globalCompositeOperation = 'lighter';
    ctx.setTransform(a, b, c, d, x, y);
    ctx.save();
    traceShipHull(ctx, size);
    ctx.clip();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = COL.white;
    const gap = HOLO_LINE * dpr;
    const lw = Math.max(1, 0.8 * dpr);
    const span = rs * 3.2;
    const left = x - rs * 1.6;
    const top = y - rs * 1.6;
    ctx.globalAlpha = 0.34 * alpha;
    for (let ly = top + ((time * 9 * dpr) % gap); ly < top + span; ly += gap) ctx.fillRect(left, ly, span, lw);
    const bar = (time % 1.4) / 1.4;
    ctx.globalAlpha = 0.45 * alpha * Math.sin(Math.PI * bar);
    ctx.fillRect(left, top + bar * span - rs * 0.15, span, rs * 0.3);
    ctx.restore();
  }

  /** Engine sparks: emits `rate` per s at (x, y) moving (vx, vy) ± spread, then moves and draws the buffer. */
  function sparksStep(buf, dt, rate, x, y, vx, vy, spread, life, color, S, ox, oy, size) {
    if (rate > 0 && dt > 0) {
      buf.acc += rate * dt;
      while (buf.acc >= 1) {
        buf.acc -= 1;
        const i = buf.head;
        buf.head = (buf.head + 1) % buf.n;
        buf.x[i] = x;
        buf.y[i] = y;
        buf.vx[i] = vx + (Math.random() - 0.5) * spread;
        buf.vy[i] = vy + (Math.random() - 0.5) * spread;
        const l = life * (0.6 + 0.6 * Math.random());
        buf.life[i] = l;
        buf.max[i] = l;
      }
    }
    if (!color) return;
    const dot = sprites.dot(color);
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < buf.n; i++) {
      let l = buf.life[i];
      if (l <= 0) continue;
      l -= dt;
      buf.life[i] = l;
      if (l <= 0) continue;
      buf.x[i] += buf.vx[i] * dt;
      buf.y[i] += buf.vy[i] * dt;
      const f = l / buf.max[i];
      const s = size * (0.4 + 0.6 * f);
      ctx.globalAlpha = 0.9 * f;
      ctx.setTransform(s, 0, 0, s, buf.x[i] * S + ox, buf.y[i] * S + oy);
      blitUnit(dot);
    }
  }

  function clearSparks(buf) {
    buf.life.fill(0);
    buf.acc = 0;
  }

  function reset(world) {
    const p = world && world.player;
    const x = p ? p.x : 0;
    const y = p ? p.y : 0;
    if (p) {
      // stage 3: the run's ship colours (skin) are built before the first frame of the run
      runShipColor = typeof p.color === 'string' && p.color ? p.color : COL.player;
      runTrailColor = typeof p.trailColor === 'string' && p.trailColor ? p.trailColor : runShipColor;
      prewarmRunShip(runShipColor, runTrailColor);
      // 2.0 effect skins (2.0.1: + the exclusive skins' signature effect)
      runFx = { trail: p.fxTrail || '', aura: p.fxAura || '', sparks: p.fxSparks || '', signature: p.fxSignature || '' };
      prewarmFx(runFx, runShipColor, runTrailColor);
    }
    clearSparks(runSparks);
    clearSparks(runFlares);
    runFlare.t = 0;
    runFlare.flash = 9;
    camera.targetZoom = 1;
    camera.snap(x, y);
    shipAng = p && Number.isFinite(p.facing) ? p.facing : -Math.PI / 2;
    trailCount = 0;
    trailHead = 0;
    trailLastX = x;
    trailLastY = y;
    orbHN.fill(0);
    deadT = 0;
    lowHpPhase = 0;
    offCount = 0;
    jsA = 0;
    portalKey = null;
    portalT = 0;
    lastPortalLive = false;
    extractT = 0;
    if (world) prewarmZone(world.zoneIndex | 0);
    // 2.3 A: an abyss run builds its block's floor before the first frame, and a run resumed deep down starts in its
    // darkness at once; any other run lets the abyss's textures go (memory)
    const ab = world && look !== null && world.abyss && typeof world.abyss === 'object' ? world.abyss : null;
    fallDepth = 0;
    fallCanvas = null;
    bossN = 0;
    if (ab) {
      const depth = ab.depth >= 1 ? ab.depth | 0 : 1;
      buildAbyssLook(abyssBlockOf(depth, abyssBlock));
      abLight = abyssLight(depth, look);
      abDark = abLight > 0 ? look.dark.alpha : 0;
    } else {
      abBlock = 0;
      floorCanvas = null;
      deepCanvas = null;
      abLight = 0;
      abDark = 0;
    }
  }

  // ---------------------------------------------------------------------------------------------
  // background

  function paletteOf(world) {
    let z = world.zone;
    if (!z && Array.isArray(config.zones)) z = config.zones[world.zoneIndex | 0];
    return (z && z.palette) || FALLBACK_PALETTE;
  }

  function blob(c, x, y, r, color) {
    const g = c.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, color);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = g;
    c.fillRect(0, 0, c.canvas.width, c.canvas.height);
  }

  function gridGradient(color, centerA, edgeA) {
    const g = ctx.createRadialGradient(W * 0.5, H * 0.52, 0, W * 0.5, H * 0.52, Math.max(W, H) * 0.72);
    g.addColorStop(0, rgba(color, centerA));
    g.addColorStop(0.55, rgba(color, (centerA + edgeA) * 0.5));
    g.addColorStop(1, rgba(color, edgeA));
    return g;
  }

  /** Scales a colour up to a perceived brightness (luma) of `target` (keeps hue, build time only). */
  function brighten(color, target) {
    const c = toRgb(color);
    const luma = Math.max(1, 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]);
    if (luma >= target) return color;
    return mixColor('#000000', color, Math.min(3, target / luma)); // t > 1 scales (channels clamp)
  }

  function buildBackground(pal) {
    bgPalette = pal;
    const bg = pal.bg || FALLBACK_PALETTE.bg;
    const accent = pal.accent || FALLBACK_PALETTE.accent;
    const accent2 = pal.accent2 || accent;
    // Zone grid colours are very dark; additive lines need a minimum brightness to read.
    gridColor = brighten(pal.grid || accent, 50);
    const w = Math.max(32, Math.min(256, Math.round(W / 4)));
    const h = Math.max(32, Math.round((w * H) / W));
    const cv = document.createElement('canvas');
    cv.width = w;
    cv.height = h;
    const c = cv.getContext('2d');
    const lg = c.createLinearGradient(0, 0, 0, h);
    lg.addColorStop(0, mixColor(bg, '#000000', 0.4));
    lg.addColorStop(0.5, bg);
    lg.addColorStop(1, mixColor(bg, '#000000', 0.5));
    c.fillStyle = lg;
    c.fillRect(0, 0, w, h);
    blob(c, w * 0.5, h * 0.5, Math.max(w, h) * 0.62, rgba(accent, 0.07));
    blob(c, w * 0.1, h * 0.14, w * 0.95, rgba(accent2, 0.11));
    blob(c, w * 0.95, h * 0.88, w * 0.9, rgba(accent, 0.08));
    bgCanvas = cv;
    if (pal.theme === 'storm') buildStorm(pal, w, h);
    else {
      cloudCanvas = null;
      cloudCanvas2 = null;
    }
    gridNearStyle = gridGradient(gridColor, 1, 0.3);
    gridFarStyle = gridGradient(gridColor, 0.8, 0.15);
    moteColors[0] = accent;
    moteColors[1] = accent2;
    moteColors[2] = '#ffffff';
  }

  /**
   * Storm theme: two tileable cloud textures (soft blobs drawn with wrap-around, so the layers can
   * scroll forever without a seam) and the rain drops' start positions.
   */
  function buildStorm(pal, w, h) {
    const accent = pal.accent || FALLBACK_PALETTE.accent;
    const white = pal.accent2 || '#ffffff';
    const layer = (n, seedA, alphaA, alphaW) => {
      const cv = document.createElement('canvas');
      cv.width = w;
      cv.height = h;
      const c = cv.getContext('2d');
      for (let i = 0; i < n; i++) {
        // a deterministic scatter per layer (no Math.random: the clouds look the same every run)
        const u = (Math.sin(seedA * 12.9898 + i * 78.233) * 43758.5453) % 1;
        const v = (Math.sin(seedA * 39.3468 + i * 11.135) * 24634.6345) % 1;
        const x = Math.abs(u) * w;
        const y = Math.abs(v) * h;
        const r = w * (0.18 + 0.22 * Math.abs((u * 7.3) % 1));
        const col = i % 3 === 0 ? rgba(white, alphaW) : rgba(accent, alphaA);
        for (let ox = -1; ox <= 1; ox++) for (let oy = -1; oy <= 1; oy++) blob(c, x + ox * w, y + oy * h, r, col);
      }
      return cv;
    };
    cloudCanvas = layer(9, 1.7, 0.09, 0.045);
    cloudCanvas2 = layer(7, 4.1, 0.12, 0.06);
    for (let i = 0; i < RAIN; i++) {
      rainX[i] = Math.random() * W;
      rainY[i] = Math.random() * H;
      rainZ[i] = 0.25 + Math.random() * 0.75;
    }
    sheetT = 0;
    sheetNext = 1.5 + Math.random() * 3;
  }

  /** One tileable layer scrolled by (cx, cy) world units × parallax. */
  function drawCloudLayer(cv, par, cx, cy, alpha) {
    if (!cv) return;
    const S = view.S;
    let x = -((cx * par * S) % W);
    let y = -((cy * par * S) % H);
    if (x > 0) x -= W;
    if (y > 0) y -= H;
    ctx.globalAlpha = alpha;
    for (let ix = x; ix < W; ix += W) for (let iy = y; iy < H; iy += H) ctx.drawImage(cv, ix | 0, iy | 0, W + 1, H + 1);
  }

  /**
   * Storm background (palette.theme 'storm'): the base gradient, two drifting cloud layers, sheet
   * lightning behind the clouds every few seconds, a faint wet grid and puddle ripples locked to the
   * ground (they show the movement the grid shows elsewhere), and slanted rain in front.
   */
  function drawStormBackground(pal, dt, cx, cy) {
    const S = view.S;
    ctx.globalCompositeOperation = 'lighter';
    // sheet lightning: a big soft flash somewhere in the clouds, flickering twice
    if (!calm) {
      sheetNext -= dt;
      if (sheetNext <= 0 && sheetT <= 0) {
        sheetT = 0.55;
        sheetX = 0.15 + Math.random() * 0.7;
        sheetY = 0.1 + Math.random() * 0.5;
        sheetK = 0.6 + Math.random() * 0.6;
        sheetNext = 3 + Math.random() * 5;
      }
    }
    if (sheetT > 0) {
      sheetT -= dt;
      const f = sheetT > 0 ? sheetT / 0.55 : 0;
      const flick = f > 0.7 ? 1 : f > 0.55 ? 0.35 : f * 1.4;
      const g = sprites.glow(pal.accent2 || '#ffffff');
      const gk = (Math.max(W, H) * 1.1 * sheetK) / g.w;
      ctx.globalAlpha = 0.22 * flick;
      ctx.setTransform(gk, 0, 0, gk, W * sheetX, H * sheetY);
      blit(g);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
    }
    drawCloudLayer(cloudCanvas, CLOUD_PAR[0], cx + time * 6, cy, 1);
    drawCloudLayer(cloudCanvas2, CLOUD_PAR[1], cx + time * 14, cy, sheetT > 0 ? 1.4 : 1);

    // the wet ground: a faint near grid …
    const step = NEAR_GRID * S;
    gridPath(step, cx * S, cy * S);
    ctx.strokeStyle = gridNearStyle;
    ctx.globalAlpha = 0.16;
    ctx.lineWidth = Math.max(1, dpr);
    ctx.stroke();
    // … and puddle ripples locked to it
    const cell = RIPPLE_CELL;
    const x0 = Math.floor((cx - (W * 0.5) / S) / cell) - 1;
    const x1 = Math.ceil((cx + (W * 0.5) / S) / cell);
    const y0 = Math.floor((cy - (H * 0.5) / S) / cell) - 1;
    const y1 = Math.ceil((cy + (H * 0.5) / S) / cell);
    ctx.strokeStyle = pal.accent || FALLBACK_PALETTE.accent;
    ctx.lineWidth = Math.max(1, 1.2 * dpr);
    for (let gx = x0; gx <= x1; gx++) {
      for (let gy = y0; gy <= y1; gy++) {
        let hsh = (gx * 73856093) ^ (gy * 19349663);
        hsh = (hsh ^ (hsh >>> 13)) * 1274126177;
        hsh ^= hsh >>> 16;
        if ((hsh & 1) === 0) continue;
        const px = (gx + ((hsh >>> 2) & 255) / 255) * cell;
        const py = (gy + ((hsh >>> 10) & 255) / 255) * cell;
        const ph = (time / RIPPLE_TIME + ((hsh >>> 18) & 255) / 255) % 1;
        const sx = px * S + view.ox;
        const sy = py * S + view.oy;
        ctx.globalAlpha = 0.22 * (1 - ph);
        ctx.beginPath();
        ctx.ellipse(sx, sy, (3 + 15 * ph) * S, (1.6 + 6 * ph) * S, 0, 0, TAU);
        ctx.stroke();
      }
    }

    // rain: slanted streaks; the near ones longer, faster and brighter
    const wind = 0.28;
    const fall = calm ? 380 : 1150;
    ctx.strokeStyle = pal.accent2 || '#ffffff';
    for (let pass = 0; pass < 2; pass++) {
      ctx.beginPath();
      for (let i = 0; i < RAIN; i++) {
        const z = rainZ[i];
        if (pass === 0 ? z >= 0.6 : z < 0.6) continue;
        let y = rainY[i] + fall * z * dpr * dt;
        let x = rainX[i] + fall * z * wind * dpr * dt;
        if (y > H) {
          y -= H + 20 * dpr;
          x = Math.random() * W;
        }
        if (x > W) x -= W;
        rainX[i] = x;
        rainY[i] = y;
        const len = (8 + 16 * z) * dpr;
        ctx.moveTo(x, y);
        ctx.lineTo(x - len * wind, y - len);
      }
      ctx.globalAlpha = pass === 0 ? 0.12 : 0.26;
      ctx.lineWidth = Math.max(1, (pass === 0 ? 0.8 : 1.2) * dpr);
      ctx.stroke();
    }
  }

  function gridPath(step, offX, offY) {
    ctx.beginPath();
    if (!(step >= 6)) return;
    let x = (W * 0.5 - offX) % step;
    if (x < 0) x += step;
    for (; x < W; x += step) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, H);
    }
    let y = (H * 0.5 - offY) % step;
    if (y < 0) y += step;
    for (; y < H; y += step) {
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
    }
  }

  /** Background around the (shaken) camera centre cx, cy in world units. */
  function drawBackground(pal, dt, cx, cy) {
    if (pal !== bgPalette || !bgCanvas) buildBackground(pal);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.drawImage(bgCanvas, 0, 0, W, H);
    if (pal.theme === 'storm') {
      drawStormBackground(pal, dt, cx, cy);
      return;
    }

    ctx.globalCompositeOperation = 'lighter';
    const S = view.S;

    // far layer (parallax, dim, wider spacing)
    gridPath(FAR_GRID * S, cx * FAR_PARALLAX * S, cy * FAR_PARALLAX * S);
    ctx.strokeStyle = gridFarStyle;
    ctx.globalAlpha = 0.32;
    ctx.lineWidth = Math.max(1, dpr);
    ctx.stroke();

    // near layer (moves with the world): soft glow + crisp core
    const step = NEAR_GRID * S;
    gridPath(step, cx * S, cy * S);
    ctx.strokeStyle = gridNearStyle;
    ctx.globalAlpha = 0.11;
    ctx.lineWidth = 5 * dpr;
    ctx.stroke();
    ctx.globalAlpha = 0.42;
    ctx.lineWidth = Math.max(1, 1.1 * dpr);
    ctx.stroke();

    // glowing nodes on the near grid with a slow radar ripple from the centre. Destination rects
    // are integers: fractional drawImage arguments are boxed (heap garbage) on every call.
    if (step >= 24) {
      const node = sprites.dot(gridColor);
      const ns = quantize(7 * dpr);
      const nh = ns >> 1;
      let x0 = (W * 0.5 - cx * S) % step;
      if (x0 < 0) x0 += step;
      let y0 = (H * 0.5 - cy * S) % step;
      if (y0 < 0) y0 += step;
      const hw = W * 0.5;
      const hh = H * 0.5;
      const k = 0.018 / dpr;
      for (let y = y0; y < H; y += step) {
        const ay = y > hh ? y - hh : hh - y;
        for (let x = x0; x < W; x += step) {
          const d = (x > hw ? x - hw : hw - x) + ay;
          const p = 0.5 + 0.5 * Math.sin(time * 2.1 - d * k);
          ctx.globalAlpha = 0.16 + 0.34 * p * p;
          ctx.drawImage(node.img, node.sx, node.sy, node.w, node.h, (x + 0.5 - nh) | 0, (y + 0.5 - nh) | 0, ns, ns);
        }
      }
    }

    // drifting motes (screen space with parallax depth)
    const m0 = sprites.dot(moteColors[0]);
    const m1 = sprites.dot(moteColors[1]);
    const m2 = sprites.dot(moteColors[2]);
    for (let i = 0; i < motesDrawn; i++) {
      let mx = moteX[i] + moteVX[i] * dt;
      let my = moteY[i] + moteVY[i] * dt;
      if (mx < 0) mx += W;
      else if (mx >= W) mx -= W;
      if (my < 0) my += H;
      else if (my >= H) my -= H;
      moteX[i] = mx;
      moteY[i] = my;
      const z = moteZ[i];
      let x = (mx - cx * S * z) % W;
      if (x < 0) x += W;
      let y = (my - cy * S * z) % H;
      if (y < 0) y += H;
      const tw = 0.5 + 0.5 * Math.sin(time * (0.7 + z * 2.2) + moteP[i]);
      const s = moteS[i];
      const sh = s >> 1;
      ctx.globalAlpha = (0.1 + 0.42 * z) * (0.4 + 0.6 * tw);
      const spr = moteC[i] === 0 ? m0 : moteC[i] === 1 ? m1 : m2;
      ctx.drawImage(spr.img, spr.sx, spr.sy, spr.w, spr.h, (x + 0.5 - sh) | 0, (y + 0.5 - sh) | 0, s, s);
    }
  }

  // ---------------------------------------------------------------------------------------------
  // 2.3 A: the abyss (CONFIG.abyss.look) – reads world.abyss and fx's timers, writes neither

  /** Plate `pts` as a path, moved by (ox, oy) world units, k device px per unit. Build time only. */
  function platePath(c, pts, ox, oy, k) {
    c.beginPath();
    c.moveTo((pts[0] + ox) * k, (pts[1] + oy) * k);
    for (let i = 2; i < pts.length; i += 2) c.lineTo((pts[i] + ox) * k, (pts[i + 1] + oy) * k);
    c.closePath();
  }

  /** The floor and the deep of block `block`, in its colour (once per block and size; reset() builds the first). */
  function buildAbyssLook(block) {
    abBlock = block;
    abColor = abyssBlockColor((block - 1) * abyssBlock + 1, look, abyssBlock);
    floorCanvas = buildFloor(block, abColor);
    deepCanvas = deepOn ? buildDeep(block, abColor) : null;
  }

  /**
   * The cracked floor: the plates of abyssPlates in a seamless tile of look.floor.tile world units – dark, lit a little
   * in the block's colour, the cracks between them glowing faintly, a hairline crack or two in each, and the holes cut
   * out (the deep shows through them) with a bright lip and a shadow down their walls.
   */
  function buildFloor(block, color) {
    const F = look.floor || {};
    const size = F.tile > 0 ? F.tile : 420;
    const n = F.cells >= 2 ? Math.floor(F.cells) : 6;
    floorUnits = size;
    const T = Math.max(16, Math.min(FLOOR_TILE_MAX, Math.round(size * pxPerUnit)));
    const k = T / size;
    const cell = size / n;
    const plates = abyssPlates(n, size, F.void >= 0 ? F.void : 0.14, 0x2c1b3c6d ^ Math.imul(block, 0x9e3779b1));
    const rnd = seeded(0x5bd1e995 ^ Math.imul(block, 0x85ebca6b));
    for (const p of plates) {
      // bounds (for the copies that reach the tile) and a hairline crack or two from the rim towards the middle
      let x0 = Infinity;
      let y0 = Infinity;
      let x1 = -Infinity;
      let y1 = -Infinity;
      for (let i = 0; i < p.pts.length; i += 2) {
        x0 = Math.min(x0, p.pts[i]);
        x1 = Math.max(x1, p.pts[i]);
        y0 = Math.min(y0, p.pts[i + 1]);
        y1 = Math.max(y1, p.pts[i + 1]);
      }
      p.box = [x0, y0, x1, y1];
      p.hair = [];
      if (p.hole) continue;
      const lines = 1 + Math.floor(rnd() * 2);
      for (let h = 0; h < lines; h++) {
        const v = Math.floor(rnd() * (p.pts.length / 2)) * 2;
        let hx = p.pts[v];
        let hy = p.pts[v + 1];
        const line = [hx, hy];
        const steps = 2 + Math.floor(rnd() * 2);
        for (let s = 0; s < steps; s++) {
          hx += (p.x - hx) * (0.22 + rnd() * 0.18) + (rnd() - 0.5) * cell * 0.22;
          hy += (p.y - hy) * (0.22 + rnd() * 0.18) + (rnd() - 0.5) * cell * 0.22;
          line.push(hx, hy);
        }
        p.hair.push(line);
      }
    }
    // every copy of a plate that reaches the tile (the torus: the tile repeats without a seam)
    const each = (fn) => {
      for (const p of plates) {
        for (let oy = -size; oy <= size; oy += size) {
          if (p.box[3] + oy < 0 || p.box[1] + oy > size) continue;
          for (let ox = -size; ox <= size; ox += size) {
            if (p.box[2] + ox < 0 || p.box[0] + ox > size) continue;
            fn(p, ox, oy);
          }
        }
      }
    };
    const cv = document.createElement('canvas');
    cv.width = T;
    cv.height = T;
    const c = cv.getContext('2d');
    const glow = F.glow >= 0 ? F.glow : 0.5;
    const gap = Math.max(1, (F.gap > 0 ? F.gap : 2.4) * k);
    const crack = mixColor('#000000', color, 0.07);
    c.fillStyle = crack;
    c.fillRect(0, 0, T, T);
    c.lineJoin = 'round';
    c.lineCap = 'round';
    each((p, ox, oy) => {
      if (p.hole) return;
      const x = (p.x + ox) * k;
      const y = (p.y + oy) * k;
      const r = cell * k * 0.6;
      const tint = 0.04 + 0.05 * p.shade; // how much of the block's light a plate catches
      const g = c.createLinearGradient(x - r, y - r, x + r, y + r);
      g.addColorStop(0, mixColor('#17131f', color, tint * 1.7));
      g.addColorStop(1, mixColor('#07060b', color, tint * 0.6));
      platePath(c, p.pts, ox, oy, k);
      c.fillStyle = g;
      c.fill();
    });
    // hairline cracks, then the cracks between the plates, then their faint glow
    c.strokeStyle = crack;
    c.lineWidth = Math.max(1, gap * 0.45);
    each((p, ox, oy) => {
      for (const line of p.hair) {
        c.beginPath();
        c.moveTo((line[0] + ox) * k, (line[1] + oy) * k);
        for (let i = 2; i < line.length; i += 2) c.lineTo((line[i] + ox) * k, (line[i + 1] + oy) * k);
        c.stroke();
      }
    });
    c.lineWidth = gap;
    each((p, ox, oy) => {
      platePath(c, p.pts, ox, oy, k);
      c.stroke();
    });
    c.globalCompositeOperation = 'lighter';
    c.strokeStyle = rgba(color, 0.16 * glow);
    c.lineWidth = gap * 3.2;
    each((p, ox, oy) => {
      platePath(c, p.pts, ox, oy, k);
      c.stroke();
    });
    c.strokeStyle = rgba(color, 0.55 * glow);
    c.lineWidth = Math.max(1, gap * 0.4);
    each((p, ox, oy) => {
      platePath(c, p.pts, ox, oy, k);
      c.stroke();
    });
    // the holes: cut out, a shadow down their walls, the lip where the floor breaks off
    c.globalCompositeOperation = 'destination-out';
    c.fillStyle = '#000000';
    each((p, ox, oy) => {
      if (!p.hole) return;
      platePath(c, p.pts, ox, oy, k);
      c.fill();
    });
    c.globalCompositeOperation = 'source-over';
    c.strokeStyle = 'rgba(0,0,0,0.72)';
    c.lineWidth = gap * 7;
    each((p, ox, oy) => {
      if (!p.hole) return;
      c.save();
      platePath(c, p.pts, ox, oy, k);
      c.clip();
      c.stroke();
      c.restore();
    });
    c.strokeStyle = rgba(color, 0.15 + 0.5 * glow);
    c.lineWidth = Math.max(1, gap * 0.9);
    each((p, ox, oy) => {
      if (!p.hole) return;
      platePath(c, p.pts, ox, oy, k);
      c.stroke();
    });
    return cv;
  }

  /** The deep under the holes: near-black, a faint haze of the block's colour, specks far below (half resolution). */
  function buildDeep(block, color) {
    const D = look.deep || {};
    const size = D.tile > 0 ? D.tile : 420;
    deepUnits = size;
    const T = Math.max(16, Math.min(DEEP_TILE_MAX, Math.round(size * pxPerUnit * DEEP_RES)));
    const cv = document.createElement('canvas');
    cv.width = T;
    cv.height = T;
    const c = cv.getContext('2d');
    c.fillStyle = ABYSS_BG;
    c.fillRect(0, 0, T, T);
    const rnd = seeded(0x68e31da4 ^ Math.imul(block, 0x1b873593));
    const haze = rgba(color, 0.06);
    for (let i = 0; i < 3; i++) {
      const x = rnd() * T;
      const y = rnd() * T;
      const r = T * (0.3 + rnd() * 0.25);
      for (let oy = -T; oy <= T; oy += T) for (let ox = -T; ox <= T; ox += T) blob(c, x + ox, y + oy, r, haze);
    }
    const count = D.specks > 0 ? Math.floor(D.specks) : 150;
    const pale = mixColor(color, '#ffffff', 0.6);
    for (let i = 0; i < count; i++) {
      const x = rnd() * T;
      const y = rnd() * T;
      const z = rnd();
      const r = Math.max(0.5, (0.35 + z * z * z * 1.5) * dpr * DEEP_RES * 2);
      c.globalAlpha = 0.16 + 0.6 * z;
      c.fillStyle = rnd() < 0.35 ? color : pale;
      for (let oy = -T; oy <= T; oy += T) {
        if (y + oy < -r || y + oy > T + r) continue;
        for (let ox = -T; ox <= T; ox += T) {
          if (x + ox < -r || x + ox > T + r) continue;
          c.beginPath();
          c.arc(x + ox, y + oy, r, 0, TAU);
          c.fill();
        }
      }
    }
    c.globalAlpha = 1;
    return cv;
  }

  /** The light's hole: clear around the middle, half dark at 1 / LIGHT_OUTER of its radius, black at the rim and beyond. */
  function buildHole() {
    const cv = document.createElement('canvas');
    cv.width = HOLE_PX;
    cv.height = HOLE_PX;
    const c = cv.getContext('2d');
    const h = HOLE_PX / 2;
    const r = 1 / LIGHT_OUTER;
    const g = c.createRadialGradient(h, h, 0, h, h, h);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(r * 0.5, 'rgba(0,0,0,0)');
    g.addColorStop(r * 0.78, 'rgba(0,0,0,0.2)');
    g.addColorStop(r, 'rgba(0,0,0,0.5)');
    g.addColorStop(r + (1 - r) * 0.5, 'rgba(0,0,0,0.86)');
    g.addColorStop(1, 'rgba(0,0,0,1)');
    c.fillStyle = g;
    c.fillRect(0, 0, HOLE_PX, HOLE_PX);
    return cv;
  }

  /** Tile `img` (`ts` device px each) over the screen from (ox, oy): integer rects (no garbage), no gaps between them. */
  function tileLayer(img, ts, ox, oy) {
    if (img === null || !(ts >= 8)) return;
    let x0 = ox % ts;
    if (x0 > 0) x0 -= ts;
    let y0 = oy % ts;
    if (y0 > 0) y0 -= ts;
    const iw = img.width;
    const ih = img.height;
    for (let y = y0; y < H; y += ts) {
      const ya = (y + 0.5) | 0;
      const yb = (y + ts + 0.5) | 0;
      for (let x = x0; x < W; x += ts) {
        const xa = (x + 0.5) | 0;
        const xb = (x + ts + 0.5) | 0;
        ctx.drawImage(img, 0, 0, iw, ih, xa, ya, xb - xa, yb - ya);
      }
    }
  }

  /** The abyss's ground around the (shaken) camera centre cx, cy: the deep at its parallax, the floor locked to the world. */
  function drawAbyssBackground(depth, cx, cy) {
    const block = abyssBlockOf(depth, abyssBlock);
    if (block !== abBlock || floorCanvas === null) buildAbyssLook(block);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    const S = view.S;
    if (deepCanvas !== null) {
      const par = look.deep && look.deep.parallax > 0 ? look.deep.parallax : 0.45;
      tileLayer(deepCanvas, deepUnits * S, W * 0.5 - cx * par * S, H * 0.5 - cy * par * S);
    } else {
      ctx.fillStyle = ABYSS_BG;
      ctx.fillRect(0, 0, W, H);
    }
    tileLayer(floorCanvas, floorUnits * S, view.ox, view.oy);
  }

  /**
   * The darkness around the player's light (screen position sx, sy): the depth's light (abyssLight), during a warden's
   * lights out (fx.abyssOut) a small one, nearly black around it. The light eases (look.dark.rate; the lights go out
   * fast) and comes in from the screen's edge. One soft hole texture and four black rects: a single full-screen pass.
   */
  function drawAbyssDark(depth, fx, sx, sy, dt) {
    const D = look.dark || {};
    const Wd = look.warden || {};
    const out = !!fx && fx.abyssOut > 0;
    const light = abyssLight(depth, look);
    let target = light;
    let targetA = light > 0 ? (D.alpha > 0 ? D.alpha : 0.9) : 0;
    let rate = D.rate > 0 ? D.rate : 1.6;
    if (out) {
      target = Wd.light > 0 ? Wd.light : 64;
      targetA = Wd.alpha > 0 ? Wd.alpha : 0.97;
      rate = LIGHTS_OUT_RATE;
    }
    const edge = (Math.max(viewW, viewH) * 0.75) / LIGHT_OUTER; // a light this wide leaves the screen clear
    const goal = target > 0 ? target : edge;
    if (targetA > 0 && abDark < 0.01 && abLight < edge) abLight = Math.max(edge, goal * 1.5);
    if (dt > 0) {
      abLight += (goal - abLight) * damp(rate, dt);
      abDark += (targetA - abDark) * damp(rate, dt);
    }
    if (targetA === 0 && abDark < 0.004) {
      abDark = 0;
      return;
    }
    if (holeCanvas === null) holeCanvas = buildHole();
    const R = abLight * LIGHT_OUTER * view.S;
    const x0 = (sx - R + 0.5) | 0;
    const y0 = (sy - R + 0.5) | 0;
    const x1 = (sx + R + 0.5) | 0;
    const y1 = (sy + R + 0.5) | 0;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = abDark > 1 ? 1 : abDark;
    if (x1 > x0 && y1 > y0) ctx.drawImage(holeCanvas, 0, 0, HOLE_PX, HOLE_PX, x0, y0, x1 - x0, y1 - y0);
    ctx.fillStyle = COL.black;
    if (y0 > 0) ctx.fillRect(0, 0, W, y0);
    if (y1 < H) ctx.fillRect(0, y1, W, H - y1);
    const top = y0 > 0 ? y0 : 0;
    const bottom = y1 < H ? y1 : H;
    if (bottom > top) {
      if (x0 > 0) ctx.fillRect(0, top, x0, bottom - top);
      if (x1 < W) ctx.fillRect(x1, top, W - x1, bottom - top);
    }
  }

  /**
   * The fall: streaks in the block's colour rise past the player – more and faster each depth (look.streaks, at most the
   * quality level's share), rushing at the start of a new depth; with reduced motion half as many, a third as fast.
   */
  function drawAbyssStreaks(depth, fx, dt) {
    const L = look.streaks || {};
    const n = abyssStreaks(depth, look, streakShare, calm);
    if (n <= 0) return;
    const life = look.fall && look.fall.time > 0 ? look.fall.time : 1.9;
    const f = !calm && fx && fx.abyssFall > 0 ? Math.min(1, fx.abyssFall / life) : 0; // 1 → 0 through the fall
    let sp = (L.speed > 0 ? L.speed : 260) + (L.perDepthSpeed > 0 ? L.perDepthSpeed : 0) * (depth - 1);
    if (L.speedMax > 0 && sp > L.speedMax) sp = L.speedMax;
    sp *= dpr * (1 + FALL_RUSH * f * f) * (calm ? 0.35 : 1);
    const stretch = 1 + 2.5 * f;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = abColor;
    for (let pass = 0; pass < 2; pass++) {
      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        const z = stZ[i];
        if (pass === 0 ? z >= 0.6 : z < 0.6) continue;
        const len = (10 + 34 * z) * dpr * stretch;
        let y = stY[i] - sp * z * dt;
        if (y < -len) {
          y += H + len + Math.random() * 40 * dpr;
          stX[i] = Math.random() * W;
        }
        stY[i] = y;
        const x = stX[i];
        ctx.moveTo(x, y);
        ctx.lineTo(x, y + len);
      }
      ctx.globalAlpha = (pass === 0 ? 0.1 : 0.2) * (1 + f);
      ctx.lineWidth = Math.max(1, (pass === 0 ? 0.8 : 1.3) * dpr);
      ctx.stroke();
    }
    ctx.globalCompositeOperation = 'source-over';
  }

  /** „TIEFE 11" in the new depth's block colour with its glow – once per fall (its size follows the screen). */
  function buildFallText(depth) {
    fallDepth = depth;
    fallColor = abyssBlockColor(depth, look, abyssBlock);
    fallBlockStart = depth > 1 && (depth - 1) % abyssBlock === 0;
    const label = t('TIEFE {0}', depth);
    const px = Math.max(20, Math.round(Math.min(W, H) * 0.12));
    const font = `800 ${px}px ${HEAD_FONT}`;
    const pad = Math.round(px * 0.7);
    const cv = document.createElement('canvas');
    let c = cv.getContext('2d');
    c.font = font;
    const tw = Math.ceil(c.measureText(label).width) + pad * 2;
    const th = Math.ceil(px * 1.3) + pad * 2;
    cv.width = tw; // a new size resets the context: the font again below
    cv.height = th;
    c = cv.getContext('2d');
    c.font = font;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.shadowColor = fallColor;
    c.shadowBlur = px * 0.5;
    c.fillStyle = rgba(fallColor, 0.9);
    c.fillText(label, tw / 2, th / 2);
    c.shadowBlur = px * 0.16;
    c.fillStyle = mixColor(fallColor, '#ffffff', 0.72);
    c.fillText(label, tw / 2, th / 2);
    c.shadowBlur = 0;
    c.shadowColor = 'rgba(0,0,0,0)';
    fallCanvas = cv;
  }

  /**
   * In front of everything but the stick: a new depth's text dropping in with streaks behind it (reduced motion: it
   * fades in and out where it stands), a new block's flash in its colour, the warden's red pulse where it comes in.
   */
  function drawAbyssFront(fx) {
    if (fx.abyssPulse > 0) drawWardenPulse(fx);
    if (fx.abyssFall > 0 && fx.abyssDepth >= 1) drawFall(fx);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  function drawWardenPulse(fx) {
    const Wd = look.warden || {};
    const life = Wd.pulse > 0 ? Wd.pulse : 1.8;
    const v = Math.min(1, fx.abyssPulse / life); // 1 → 0
    const S = view.S;
    let x = fx.abyssPulseX * S + view.ox;
    let y = fx.abyssPulseY * S + view.oy;
    // the wardens come in at the screen's edge: off it, the pulse sits on the edge it comes from
    if (x < 0) x = 0;
    else if (x > W) x = W;
    if (y < hudTop) y = hudTop;
    else if (y > H) y = H;
    // ~2 beats a second; 2.3 A review: with reduced motion a steady glow, no beat
    const beat = calm ? 1 : 0.55 + 0.45 * Math.cos((1 - v) * life * 13);
    const g = sprites.glow(COL.danger);
    const gk = ((180 + 220 * (1 - v)) * S) / g.w;
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = (calm ? 0.5 : 0.9) * v * beat;
    ctx.setTransform(gk, 0, 0, gk, x, y);
    blit(g);
  }

  function drawFall(fx) {
    const F = look.fall || {};
    const life = F.time > 0 ? F.time : 1.9;
    const u = 1 - Math.min(1, fx.abyssFall / life); // 0 → 1
    if (fx.abyssDepth !== fallDepth || fallCanvas === null) buildFallText(fx.abyssDepth);
    if (fallBlockStart && u < FALL_FLASH) {
      const f = 1 - u / FALL_FLASH;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = (F.flash > 0 ? F.flash : 0.7) * f * f * (calm ? 0.35 : 1) * 0.5;
      ctx.fillStyle = fallColor;
      ctx.fillRect(0, 0, W, H);
    }
    const cw = fallCanvas.width;
    const ch = fallCanvas.height;
    const baseY = Math.max(H * 0.3, hudTop + ch * 0.5);
    let y = baseY;
    let k = 1;
    let a = 1;
    let trail = 0;
    if (calm) {
      a = u < 0.12 ? u / 0.12 : u > FALL_OUT ? (1 - u) / (1 - FALL_OUT) : 1;
    } else if (u < FALL_DROP) {
      const q = u / FALL_DROP;
      y = baseY - H * 0.32 * (1 - easeOutBack(q));
      k = 1 + 0.4 * (1 - q);
      a = q < 0.35 ? q / 0.35 : 1;
      trail = 1 - q;
    } else {
      y = baseY + (H * 0.025 * (u - FALL_DROP)) / (1 - FALL_DROP);
      if (u > FALL_OUT) {
        const o = (u - FALL_OUT) / (1 - FALL_OUT);
        a = 1 - o;
        y += H * 0.03 * o;
      }
    }
    if (trail > 0.01) {
      // the streaks it falls with
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = fallColor;
      ctx.lineWidth = Math.max(1, 2 * dpr);
      ctx.globalAlpha = 0.6 * trail;
      ctx.beginPath();
      const top = y - ch * 0.3 * k;
      for (let i = 0; i < 7; i++) {
        const sx = W * 0.5 + (i - 3) * cw * 0.13 * k;
        const len = H * (0.12 + 0.05 * ((i * 5) % 3)) * trail;
        ctx.moveTo(sx, top);
        ctx.lineTo(sx, top - len);
      }
      ctx.stroke();
    }
    if (a <= 0.01) return;
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = a > 1 ? 1 : a;
    ctx.setTransform(k, 0, 0, k, W * 0.5, y);
    ctx.drawImage(fallCanvas, -(cw >> 1), -(ch >> 1));
  }

  // ---------------------------------------------------------------------------------------------
  // world layers

  function recordOff(sx, sy, color, kind) {
    if (offCount >= OFF_MAX) return;
    offX[offCount] = sx;
    offY[offCount] = sy;
    offColor[offCount] = color;
    offKind[offCount] = kind;
    offCount++;
  }

  /** Rotation + uniform scale k around (x, y) in device px (no allocation). */
  function spin(a, k, x, y) {
    const c = Math.cos(a) * k;
    const sn = Math.sin(a) * k;
    ctx.setTransform(c, sn, -sn, c, x, y);
  }

  function seedPortalMotes() {
    for (let i = 0; i < PORTAL_MOTES; i++) {
      pmA[i] = Math.random() * TAU;
      pmR[i] = Math.random();
      pmV[i] = 0.35 + Math.random() * 0.45;
    }
  }

  function portalColorsFor(final) {
    if (final) {
      portalC1 = COL.gold;
      portalC2 = COL.white;
      return;
    }
    const pal = bgPalette || FALLBACK_PALETTE;
    portalC1 = pal.accent || FALLBACK_PALETTE.accent;
    portalC2 = pal.accent2 || portalC1;
  }

  /**
   * Extraction portal (world.portal = { x, y, r, life, maxLife, final, charge, index, id }):
   * glow, dark hole, two counter-rotating vortex layers in the zone accents (gold when final),
   * dashed rim, motes spiralling in, depleting life arc, charge ring while the ship is inside,
   * flicker in the last portal.warnAt seconds. Off screen → marker arrow.
   */
  function drawPortal(pt, dt) {
    const key = pt.id !== undefined ? pt.id : pt.index !== undefined ? pt.index : pt;
    if (key !== portalKey) {
      portalKey = key;
      portalT = 0;
      seedPortalMotes();
    }
    portalT += dt;
    const final = !!pt.final;
    const pr = pt.r > 0 ? pt.r : portalBaseR;
    lastPortalX = pt.x;
    lastPortalY = pt.y;
    lastPortalR = pr;
    lastPortalFinal = final;
    lastPortalLive = true;
    const charge = pt.charge > 0 ? (pt.charge > 1 ? 1 : pt.charge) : 0;
    portalSpin += dt * (1.8 + 5 * charge);
    const open = portalT < PORTAL_OPEN ? 0.15 + 0.85 * easeOutBack(portalT / PORTAL_OPEN) : 1;
    let flick = 1;
    let warn = 0;
    if (pt.maxLife > 0 && pt.life >= 0 && pt.life < portalWarnAt) {
      // closing soon: a soft pulse that speeds up from 2 to ~6.5 Hz (2 Hz steady with reduced
      // motion). Phase from the warning's own progress, never the renderer clock; sinusoidal, so it
      // never strobes.
      const ph = portalWarnAt - pt.life;
      const cycles = calm ? ph * 2 : ph * (2 + (4.5 / (2 * portalWarnAt)) * ph);
      flick = 0.71 + 0.29 * Math.cos(TAU * cycles);
      warn = ph / portalWarnAt;
    }
    drawPortalAt(pt.x, pt.y, pr, final, open, flick, charge, pt.maxLife > 0 ? pt.life / pt.maxLife : -1, warn, dt);
  }

  /** Portal collapsing after an extraction (world.portal is gone, the ship is sucked in). */
  function drawPortalCollapse(dt) {
    const u = extractT / (EXTRACT_TIME + 0.25);
    if (u >= 1) {
      lastPortalLive = false;
      return;
    }
    portalSpin += dt * 9;
    drawPortalAt(lastPortalX, lastPortalY, lastPortalR, lastPortalFinal, 1 - easeInCubic(u), 1, 1, -1, 0, dt);
  }

  function drawPortalAt(x, y, pr, final, scale, flick, charge, lifeFrac, warn, dt) {
    const S = view.S;
    const zoom = view.zoom;
    portalColorsFor(final);
    const c1 = portalC1;
    const c2 = portalC2;
    const sx = x * S + view.ox;
    const sy = y * S + view.oy;
    const rpx = pr * S;
    // marker once the body is off the canvas or mostly behind the top HUD; the glow is still drawn
    if (sx < -rpx || sx > W + rpx || sy < -rpx || sy > H + rpx || sy + rpx * 0.5 < hudTop) recordOff(sx, sy, c1, OFF_PORTAL);
    if (sx < -rpx * 2.5 || sx > W + rpx * 2.5 || sy < -rpx * 2.5 || sy > H + rpx * 2.5) return;
    if (scale <= 0.01) return;
    const k = (pr / portalBaseR) * zoom * scale;
    const a = flick;
    const prPx = quantize(portalBaseR * pxPerUnit);

    ctx.globalCompositeOperation = 'lighter';
    // beacon for the golden final portal
    if (final) {
      const pil = sprites.pillar(COL.gold);
      const pw = (rpx * 1.6 * scale) / pil.w;
      const ph = (rpx * 7 * scale) / pil.h;
      ctx.globalAlpha = (0.35 + 0.12 * Math.sin(time * 2.6)) * a;
      ctx.setTransform(pw, 0, 0, ph, sx, sy);
      blit(pil);
    }
    // the hole: darkens the swirl's centre (source-over), then the halo around it
    ctx.globalCompositeOperation = 'source-over';
    const hole = sprites.hole();
    const hk = (rpx * 2.2 * scale) / hole.w;
    ctx.globalAlpha = 0.9 * a;
    ctx.setTransform(hk, 0, 0, hk, sx, sy);
    blit(hole);
    ctx.globalCompositeOperation = 'lighter';
    const g = sprites.glow(c1);
    const gk = (rpx * (5.2 + 1.8 * charge) * scale) / g.w;
    ctx.globalAlpha = (0.34 + 0.08 * Math.sin(time * 3) + 0.3 * charge) * a;
    ctx.setTransform(gk, 0, 0, gk, sx, sy);
    blit(g);
    const g2 = sprites.glow(c2);
    const g2k = (rpx * 2.6 * scale) / g2.w;
    ctx.globalAlpha = (0.22 + 0.25 * charge) * a;
    ctx.setTransform(g2k, 0, 0, g2k, sx, sy);
    blit(g2);

    const vortex = sprites.vortex(c1, c2, prPx);
    ctx.globalAlpha = 0.95 * a;
    spin(-portalSpin, k, sx, sy);
    blit(vortex);
    ctx.globalAlpha = 0.55 * a;
    spin(-portalSpin * 0.62 + 1.3, k * 0.62, sx, sy);
    blit(vortex);

    const rim = sprites.dashRing(c1, 12, quantize(prPx * 1.16));
    ctx.globalAlpha = 0.9 * a;
    spin(time * 0.6, k, sx, sy);
    blit(rim);
    const inner = sprites.dashRing(c2, 7, quantize(prPx * 0.62));
    ctx.globalAlpha = (0.55 + 0.4 * charge) * a;
    spin(-time * 1.1, k, sx, sy);
    blit(inner);

    // motes spiralling into the centre
    const d1 = sprites.dot(c1);
    const d2 = sprites.dot(c2);
    const ms = 10 * dpr * scale;
    for (let i = 0; i < PORTAL_MOTES; i++) {
      let r = pmR[i] - dt * pmV[i] * (1 + 1.5 * charge);
      if (r <= 0.05) {
        r = 1;
        pmA[i] = Math.random() * TAU;
      }
      pmR[i] = r;
      pmA[i] += dt * (1.6 + 2.4 * (1 - r));
      const rr = rpx * scale * (0.25 + 1.45 * r);
      const spr = (i & 1) === 0 ? d1 : d2;
      const sz = ms * (0.5 + 0.7 * r);
      ctx.globalAlpha = (r > 0.85 ? (1 - r) / 0.15 : 1) * (0.4 + 0.6 * (1 - r)) * a;
      ctx.setTransform(sz, 0, 0, sz, sx + Math.cos(pmA[i]) * rr, sy + Math.sin(pmA[i]) * rr);
      blitUnit(spr);
    }

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    // life arc (depletes clockwise from the top; red while closing)
    if (lifeFrac >= 0) {
      const rr = rpx * 1.42 * scale;
      const f = lifeFrac > 1 ? 1 : lifeFrac;
      ctx.strokeStyle = warn > 0 ? COL.danger : c2;
      ctx.lineWidth = 2.2 * dpr;
      ctx.globalAlpha = 0.16 * a;
      ctx.beginPath();
      ctx.arc(sx, sy, rr, 0, TAU);
      ctx.stroke();
      ctx.lineWidth = (warn > 0 ? 3.4 : 2.8) * dpr;
      ctx.globalAlpha = 0.95 * a;
      ctx.beginPath();
      ctx.arc(sx, sy, rr, -Math.PI / 2, -Math.PI / 2 + TAU * f);
      ctx.stroke();
    }
    // charge ring while the ship hovers inside
    if (charge > 0.001) {
      const rr = rpx * 1.08 * scale;
      ctx.strokeStyle = COL.white;
      ctx.lineWidth = 5 * dpr;
      ctx.globalAlpha = 0.35;
      ctx.beginPath();
      ctx.arc(sx, sy, rr, -Math.PI / 2, -Math.PI / 2 + TAU * charge);
      ctx.stroke();
      ctx.lineWidth = 2.2 * dpr;
      ctx.globalAlpha = 1;
      ctx.stroke();
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
  }

  function drawPickups(pool, ext) {
    if (!pool || !pool.items) return;
    const items = pool.items;
    const n = pool.count;
    const S = view.S;
    const ox = view.ox;
    const oy = view.oy;
    const zoom = view.zoom;
    const margin = 40 * dpr;
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    for (let i = 0; i < n; i++) {
      const p = items[i];
      if (!p.alive) continue;
      if (p.kind === 'credit' && !(p.value > 0)) continue; // 2.1.2: a daily drop that pays nothing yet (pickups.dropCredit)
      const sx = (p.x + (p.vx || 0) * ext) * S + ox;
      const sy = (p.y + (p.vy || 0) * ext) * S + oy;
      const kind = p.kind;
      if (kind === 'chest') {
        drawChest(p, sx, sy, i);
        continue;
      }
      if (sx < -margin || sx > W + margin || sy < -margin || sy > H + margin) continue;
      const t = p.t || 0;
      const phase = (p.id || i) * 1.618;
      let k = zoom;
      if (t < PICKUP_POP) k *= 0.2 + 0.8 * easeOutBack(t / PICKUP_POP);
      const size = quantize((p.r || 6) * pxPerUnit);
      if (kind === 'xp') {
        const tier = p.tier | 0;
        const spr = sprites.pickup('xp', tier >= 2 ? COL.xp2 : tier === 1 ? COL.xp1 : COL.xp0, size);
        const bob = Math.sin(time * 3.2 + phase) * 1.6 * S;
        ctx.setTransform(k, 0, 0, k, sx, sy + bob);
        blit(spr);
      } else if (kind === 'credit') {
        if ((p.tier | 0) >= 1) {
          // credit cache (boss drop): stacked coins with a pulsing gold glow
          const bob = Math.sin(time * 2.2 + phase) * 2.2 * S;
          ctx.globalCompositeOperation = 'lighter';
          const g = sprites.glow(COL.credit);
          const gk = (CACHE_R * S * (3.8 + 0.5 * Math.sin(time * 4 + phase)) * k) / (g.w * zoom);
          ctx.globalAlpha = 0.55;
          ctx.setTransform(gk, 0, 0, gk, sx, sy + bob);
          blit(g);
          ctx.globalCompositeOperation = 'source-over';
          ctx.globalAlpha = 1;
          const spr = sprites.cache(COL.credit, quantize(CACHE_R * pxPerUnit));
          const ck = k * ((p.r > 0 ? p.r : CACHE_R) / CACHE_R);
          ctx.setTransform(ck, 0, 0, ck, sx, sy + bob);
          blit(spr);
        } else {
          const spr = sprites.pickup('credit', COL.credit, size);
          const flip = 0.3 + 0.7 * Math.abs(Math.cos(time * 3 + phase));
          ctx.setTransform(k * flip, 0, 0, k, sx, sy + Math.sin(time * 2.6 + phase) * 1.4 * S);
          blit(spr);
        }
      } else if (kind === 'heal') {
        const spr = sprites.pickup('heal', COL.heal, size);
        const kk = k * (1 + 0.1 * Math.sin(time * 6 + phase));
        ctx.setTransform(kk, 0, 0, kk, sx, sy);
        blit(spr);
      } else if (kind === 'magnet') {
        const spr = sprites.pickup('magnet', COL.magnet, size);
        const a = Math.sin(time * 2.4 + phase) * 0.35;
        const c = Math.cos(a) * k;
        const s = Math.sin(a) * k;
        ctx.setTransform(c, s, -s, c, sx, sy);
        blit(spr);
      } else {
        const spr = sprites.pickup('orb', COL.neutral, size);
        ctx.setTransform(k, 0, 0, k, sx, sy);
        blit(spr);
      }
    }
  }

  /** Boss chest: light pillar, gold glow, bobbing chest, twinkles; off screen → marker. */
  function drawChest(p, sx, sy, i) {
    const S = view.S;
    const r = p.r > 0 ? p.r : CHEST_R;
    const rp = r * S;
    const rb = rp * 1.25; // drawn 1.25× its pickup radius
    if (sx < -rb || sx > W + rb || sy < -rb || sy > H + rb || sy + rb * 0.5 < hudTop) recordOff(sx, sy, COL.gold, OFF_CHEST);
    if (sx < -rp * 3 || sx > W + rp * 3 || sy < -rp * 3 || sy > H + rp * 12) return;
    const phase = (p.id || i) * 1.618;
    const t = p.t || 0;
    // drawn 1.25× its pickup radius: loot should be seen (the magnet does the rest)
    let k = view.zoom * (r / CHEST_R) * 1.25;
    if (t < PICKUP_POP * 2) k *= 0.2 + 0.8 * easeOutBack(t / (PICKUP_POP * 2));
    const bob = Math.sin(time * 2.4 + phase) * 3 * S;
    ctx.globalCompositeOperation = 'lighter';
    const pil = sprites.pillar(COL.gold);
    const pw = (rp * 2.3) / pil.w;
    const ph = (rp * 13) / pil.h;
    ctx.globalAlpha = 0.55 + 0.15 * Math.sin(time * 3 + phase);
    ctx.setTransform(pw, 0, 0, ph, sx, sy + rp * 0.5);
    blit(pil);
    const g = sprites.glow(COL.gold);
    const gk = (rp * (4.4 + 0.4 * Math.sin(time * 4 + phase))) / g.w;
    ctx.globalAlpha = 0.5;
    ctx.setTransform(gk, 0, 0, gk, sx, sy + bob);
    blit(g);
    ctx.globalCompositeOperation = 'source-over';
    const spr = sprites.chest(COL.gold, quantize(CHEST_R * pxPerUnit));
    const kk = k * (1 + 0.04 * Math.sin(time * 5 + phase));
    ctx.globalAlpha = 1;
    ctx.setTransform(kk, 0, 0, kk, sx, sy + bob);
    blit(spr);
    // three twinkles circling the chest
    ctx.globalCompositeOperation = 'lighter';
    const dot = sprites.dot(COL.white);
    for (let j = 0; j < 3; j++) {
      const a = time * 1.7 + j * 2.09 + phase;
      const tw = 0.5 + 0.5 * Math.sin(time * 6 + j * 1.9);
      const ds = rp * (0.35 + 0.35 * tw);
      ctx.globalAlpha = 0.35 + 0.6 * tw;
      ctx.setTransform(ds, 0, 0, ds, sx + Math.cos(a) * rp * 1.6, sy + bob + Math.sin(a) * rp * 0.9 - rp * 0.4);
      blitUnit(dot);
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
  }

  function hpBar(cx, top, w, h, frac, color) {
    const f = frac < 0 ? 0 : frac > 1 ? 1 : frac;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 0.92;
    ctx.fillStyle = COL.barBg;
    ctx.fillRect(cx - w * 0.5 - dpr, top - dpr, w + 2 * dpr, h + 2 * dpr);
    ctx.fillStyle = color;
    ctx.fillRect(cx - w * 0.5, top, w * f, h);
  }

  /** Enemies, then the bosses on top – 2.3 A: defer = true leaves the bosses to drawDeferredBosses (the abyss: above its darkness). */
  function drawEnemies(pool, ext, defer) {
    bossN = 0;
    if (!pool || !pool.items) return;
    const items = pool.items;
    const n = pool.count;
    const S = view.S;
    const ox = view.ox;
    const oy = view.oy;
    const zoom = view.zoom;
    ctx.globalCompositeOperation = 'source-over';
    let nb = 0;
    for (let i = 0; i < n; i++) {
      const e = items[i];
      if (!e.alive) continue;
      if (e.boss > 0) {
        if (nb < BOSS_MAX) bossIdx[nb++] = i;
        continue;
      }
      const sx = (e.x + (e.vx || 0) * ext) * S + ox;
      const sy = (e.y + (e.vy || 0) * ext) * S + oy;
      const r = e.r > 0 ? e.r : 10;
      const cull = r * S * 2.2 + 8 * dpr;
      const special = e.elite;
      if (special && offCount < OFF_MAX - 3) {
        // marker once the body is off the canvas or mostly behind the top HUD (elites leave the
        // last slots to bosses, portal and chest)
        const rb = r * S;
        if (sx < -rb || sx > W + rb || sy < -rb || sy > H + rb || sy + rb * 0.5 < hudTop) recordOff(sx, sy, e.color || COL.danger, OFF_ELITE);
      }
      if (sx < -cull || sx > W + cull || sy < -cull || sy > H + cull) continue;
      const shape = e.shape;
      const color = e.color || COL.danger;
      const size = quantize(r * pxPerUnit);
      let k = zoom;
      let a = 1;
      const st = e.spawnT;
      const spawning = st >= 0 && st < SPAWN_IN;
      let u = 1;
      if (spawning) {
        u = st / SPAWN_IN;
        k *= 0.3 + 0.7 * easeOutBack(u);
        a = u < 0.35 ? 0.25 + (u / 0.35) * 0.75 : 1;
      }
      const ang = e.angle || 0;
      const cs = Math.cos(ang);
      const sn = Math.sin(ang);

      if (e.elite) {
        const aura = sprites.elite(shape, eliteAuraOf(color), size);
        // phase from the stable spawn id (the pool index changes when the pool compacts)
        const pulse = 0.5 + 0.5 * Math.sin(time * 6 + e.id);
        const kk = k * (1 + 0.06 * pulse);
        ctx.globalAlpha = a * (0.65 + 0.35 * pulse);
        ctx.setTransform(cs * kk, sn * kk, -sn * kk, cs * kk, sx, sy);
        blit(aura);
      }

      const spr = sprites.enemy(shape, color, size);
      ctx.globalAlpha = a;
      ctx.setTransform(cs * k, sn * k, -sn * k, cs * k, sx, sy);
      blit(spr);

      const fl = e.flash > 0 ? e.flash * 14 : 0;
      let fa = fl > 1 ? 1 : fl;
      if (spawning && 1 - u > fa) fa = 1 - u; // materialise out of white light
      if (fa > 0.02) {
        const fs = sprites.flash(shape, size);
        ctx.globalAlpha = fa * (spawning ? a : 0.9);
        blit(fs);
      }

      if (special && e.maxHp > 0 && e.hp < e.maxHp) {
        hpBar(sx, sy + r * S * 1.3 + 4 * dpr, r * S * 1.8, 3 * dpr, e.hp / e.maxHp, COL.gold);
      }
    }
    if (defer === true) bossN = nb;
    else for (let j = 0; j < nb; j++) drawBoss(items[bossIdx[j]], ext);
  }

  /** 2.3 A: the bosses drawEnemies(…, true) left out (the same frame: the pool has not changed since). */
  function drawDeferredBosses(pool, ext) {
    const nb = bossN;
    bossN = 0;
    if (nb === 0 || !pool || !pool.items) return;
    ctx.globalCompositeOperation = 'source-over';
    const items = pool.items;
    for (let j = 0; j < nb; j++) drawBoss(items[bossIdx[j]], ext);
  }

  /**
   * Boss (enemy with boss 1 = mini / 2 = zone): ground shadow, pulsing aura, rotating plate crown
   * in the accent colour, body, accent core ring. Phase ≥ 1 adds an outer ring and spins faster,
   * phase 2 flickers the crown, enraged adds a fast red pulse. Sprites are built at the configured
   * radius and scaled to e.r, so no size is ever built mid-fight.
   */
  /**
   * 2.0 shield of a shielded boss (PHALANX): a bright arc ±shield.arc around its heading (e.face) just
   * outside the body, flaring when it blocks (e.blockT).
   */
  function drawShield(e, cfg, sx, sy, rp, a) {
    const arc = cfg.shield.arc;
    const f = e.face || 0;
    const flare = e.blockT > 0 ? e.blockT / 0.12 : 0;
    const R = rp * 1.42;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = cfg.accent || COL.white;
    ctx.globalAlpha = (0.22 + 0.3 * flare) * a;
    ctx.lineWidth = rp * 0.5;
    ctx.beginPath();
    ctx.arc(sx, sy, R, f - arc, f + arc);
    ctx.stroke();
    ctx.strokeStyle = COL.white;
    ctx.globalAlpha = (0.7 + 0.3 * flare) * a;
    ctx.lineWidth = Math.max(2, rp * 0.12);
    ctx.beginPath();
    ctx.arc(sx, sy, R, f - arc, f + arc);
    ctx.stroke();
    ctx.globalCompositeOperation = 'source-over';
  }

  function drawBoss(e, ext) {
    const S = view.S;
    const zoom = view.zoom;
    const cfg = bossesCfg[e.type];
    const baseR = cfg && cfg.radius > 0 ? cfg.radius : e.r > 0 ? e.r : 30;
    const r = e.r > 0 ? e.r : baseR;
    const sx = (e.x + (e.vx || 0) * ext) * S + view.ox;
    const sy = (e.y + (e.vy || 0) * ext) * S + view.oy;
    const color = e.color || (cfg && cfg.color) || COL.danger;
    const accent = e.accent || (cfg && cfg.accent) || COL.white;
    const cull = r * S * 3 + 10 * dpr;
    const rb = r * S;
    // marker once the body is off the canvas or mostly behind the top HUD; aura and crown still drawn
    if (sx < -rb || sx > W + rb || sy < -rb || sy > H + rb || sy + rb * 0.5 < hudTop) recordOff(sx, sy, color, OFF_BOSS);
    if (sx < -cull || sx > W + cull || sy < -cull || sy > H + cull) return;
    const shape = e.shape || (cfg && cfg.shape) || 'boss';
    const zoneBoss = e.boss >= 2;
    const phase = e.phase > 0 ? e.phase | 0 : 0;
    const enraged = !!e.enraged;
    // drawn a bit larger than the hitbox (mini 1.08×, zone 1.16×): imposing, and the forgiving
    // side of the collision is the player's
    let k = zoom * (r / baseR) * (1 + 0.08 * (zoneBoss ? 2 : 1));
    let a = 1;
    const st = e.spawnT;
    let u = 1;
    if (st >= 0 && st < BOSS_SPAWN_IN) {
      u = st / BOSS_SPAWN_IN;
      k *= 0.3 + 0.7 * easeOutBack(u);
      a = u < 0.35 ? 0.25 + (u / 0.35) * 0.75 : 1;
    }
    const rp = r * S;
    const pulse = 0.5 + 0.5 * Math.sin(time * (enraged ? 9 : 3 + phase));
    const size = quantize(baseR * pxPerUnit);

    // ground shadow (flattened soft disc)
    const hole = sprites.hole();
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 0.5 * a;
    ctx.setTransform((rp * 3) / hole.w, 0, 0, (rp * 1.4) / hole.h, sx, sy + rp * 0.55);
    blit(hole);

    ctx.globalCompositeOperation = 'lighter';
    const g = sprites.glow(color);
    const gk = (rp * (4 + 0.5 * pulse + 0.4 * phase)) / g.w;
    ctx.globalAlpha = (0.36 + 0.08 * phase + 0.08 * pulse) * a;
    ctx.setTransform(gk, 0, 0, gk, sx, sy);
    blit(g);
    if (enraged) {
      const rg = sprites.glow(COL.danger);
      const rk = (rp * (5.2 + 0.8 * pulse)) / rg.w;
      ctx.globalAlpha = (0.2 + 0.3 * pulse) * a;
      ctx.setTransform(rk, 0, 0, rk, sx, sy);
      blit(rg);
      if (zoneBoss && abyssRun) {
        // 2.3 B: an enraged warden – a red rage crown spinning hard against its plates (standing still with reduced
        // motion): the rage reads at a glance, also where the dark hides its glow
        const crown = sprites.dashRing(COL.danger, 12, outerRingPx(baseR));
        ctx.globalAlpha = (calm ? 0.8 : 0.55 + 0.4 * pulse) * a;
        spin(calm ? 0 : -time * 4.2, k * 2.5, sx, sy);
        blit(crown);
      }
    }
    const speed = (0.45 + 0.4 * phase) * (enraged ? 2 : 1);
    if (phase >= 1) {
      const outer = sprites.dashRing(color, 16, outerRingPx(baseR));
      ctx.globalAlpha = (0.4 + 0.25 * pulse) * a;
      spin(-time * speed * 0.8, k * 2, sx, sy);
      blit(outer);
    }
    const plates = sprites.plates(accent, plateCount(shape), quantize(baseR * PLATE_R * pxPerUnit));
    let pa = 0.85;
    if (phase >= 2) pa = ((time * 7) | 0) % 5 === 0 ? 0.45 : 0.95; // damaged crown stutters
    ctx.globalAlpha = pa * a;
    spin(time * speed, k, sx, sy);
    blit(plates);

    // body (the sim turns e.angle)
    ctx.globalCompositeOperation = 'source-over';
    const ang = e.angle || 0;
    const body = sprites.enemy(shape, color, size);
    const bk = k * (phase >= 2 ? 1 + 0.035 * pulse : 1);
    ctx.globalAlpha = a;
    spin(ang, bk, sx, sy);
    blit(body);
    // hit flash only as a capped tint (BOSS_HIT_FLASH); the spawn-in still materialises out of white light
    const fl = e.flash > 0 ? e.flash * 14 : 0;
    let fa = (fl > 1 ? 1 : fl) * (calm ? BOSS_HIT_FLASH_CALM : BOSS_HIT_FLASH);
    if (u < 1 && 0.85 * (1 - u) > fa) fa = 0.85 * (1 - u);
    if (fa > 0.02) {
      ctx.globalAlpha = fa * a;
      blit(sprites.flash(shape, size));
    }

    // accent core: spinning ring + pulsing light
    ctx.globalCompositeOperation = 'lighter';
    const core = sprites.dashRing(accent, 6, quantize(baseR * CORE_R * pxPerUnit));
    ctx.globalAlpha = (0.7 + 0.3 * pulse) * a;
    spin(-time * (2.2 + phase), k, sx, sy);
    blit(core);
    const cg = sprites.glow(accent);
    const ck = (rp * (1.1 + 0.4 * pulse)) / cg.w;
    ctx.globalAlpha = (0.45 + 0.35 * pulse) * a;
    ctx.setTransform(ck, 0, 0, ck, sx, sy);
    blit(cg);
    ctx.globalCompositeOperation = 'source-over';

    if (e.maxHp > 0 && e.hp < e.maxHp) {
      hpBar(sx, sy + rp * 1.55 + 5 * dpr, rp * 2.4, 4 * dpr, e.hp / e.maxHp, zoneBoss ? color : COL.danger);
    }
    ctx.globalAlpha = 1;
    if (cfg && cfg.shield) drawShield(e, cfg, sx, sy, rp, a); // 2.0 PHALANX
  }

  function drawTelegraphs(pool, ext) {
    if (!pool || !pool.items) return;
    const items = pool.items;
    const n = pool.count;
    const S = view.S;
    const ox = view.ox;
    const oy = view.oy;
    let line = null;
    let lane = null;
    for (let i = 0; i < n; i++) {
      const e = items[i];
      if (!e.alive || !(e.tele > 0)) continue;
      if (line === null) {
        ctx.globalCompositeOperation = 'lighter';
        line = sprites.beam(COL.danger, false);
        lane = sprites.beam(COL.danger, true);
      }
      const tele = e.tele > 1 ? 1 : e.tele;
      const sx = (e.x + (e.vx || 0) * ext) * S + ox;
      const sy = (e.y + (e.vy || 0) * ext) * S + oy;
      const tk = e.teleKind;
      if (tk === 'ring') {
        drawRingTele(e, sx, sy, tele);
        continue;
      }
      if (tk === 'teleport') {
        drawTeleportTele(e, sx, sy, tele, line);
        continue;
      }
      const len = (e.teleLen > 0 ? e.teleLen : 140) * S;
      const ang = e.teleAngle || 0;
      const c = Math.cos(ang);
      const s = Math.sin(ang);
      const lx = len / line.w;
      // Accelerating warning pulse (1.4 → 5.7 Hz over a 0.7 s dash wind-up, 2.2 → 8.9 Hz over a
      // 0.45 s aim). The phase comes from the telegraph's own progress – never the unbounded
      // renderer clock times a changing frequency, which turns into random strobing after a while.
      // Ends at 5π (pulse 0.5): steady during the dash itself and while the sim is paused.
      const pulse = 0.5 + 0.5 * Math.sin(TAU * tele * (1 + 1.5 * tele));
      // Long telegraphs (dashes, teleKind 'lane') also show the corridor they will sweep (enemy
      // diameter); short ones (shooter / boss aim, teleKind 'aim') are just the line.
      if (tk === 'lane' || (tk !== 'aim' && e.teleLen >= 100)) {
        const laneW = ((e.r > 0 ? e.r : 10) * 2 * S) / lane.h;
        ctx.globalAlpha = (0.12 + 0.45 * tele) * (0.75 + 0.25 * pulse);
        ctx.setTransform(c * lx, s * lx, -s * laneW, c * laneW, sx, sy);
        blit(lane);
      }
      // bright centre line, thicker as the dash approaches
      const lineW = ((1.2 + 2.6 * tele) * dpr * 2.4) / line.h;
      ctx.globalAlpha = (0.3 + 0.7 * tele) * (0.7 + 0.3 * pulse);
      ctx.setTransform(c * lx, s * lx, -s * lineW, c * lineW, sx, sy);
      blit(line);
      // arrow head at the end of the dash
      const ah = sprites.arrow(COL.danger);
      const hk = 0.8 + 0.4 * tele;
      ctx.setTransform(c * hk, s * hk, -s * hk, c * hk, sx + c * len, sy + s * len);
      blit(ah);
    }
    if (line !== null) ctx.globalCompositeOperation = 'source-over';
  }

  // --- 2.0 Phase 5: ability effects that last (the storm's vortex; the dash's afterimages) ----------

  function drawAbilityFx(world) {
    const ab = world.abilities;
    const S = view.S;
    const acfg = config.abilities || {};
    if (ab.stormT > 0 && acfg.storm) {
      const c = acfg.storm.color || '#9a5cff';
      const R = (acfg.storm.radius || 230) * S;
      const sx = ab.stormX * S + view.ox;
      const sy = ab.stormY * S + view.oy;
      const dur = acfg.storm.duration || 3;
      const life = ab.stormT / dur; // 1 → 0
      const fade = life < 0.15 ? life / 0.15 : life > 0.92 ? (1 - life) / 0.08 : 1;
      ctx.globalCompositeOperation = 'lighter';
      const g = sprites.glow(c);
      const gk = (R * 2.4) / g.w;
      ctx.globalAlpha = 0.22 * fade;
      ctx.setTransform(gk, 0, 0, gk, sx, sy);
      blit(g);
      const ring = sprites.dashRing(c, 16, quantize(TELE_RING_R * pxPerUnit));
      const k = R / (TELE_RING_R * pxPerUnit);
      for (let i = 0; i < 3; i++) {
        ctx.globalAlpha = (0.55 - i * 0.14) * fade;
        spin(time * (2.2 + i * 1.3) * (i % 2 ? -1 : 1), k * (1 - i * 0.22), sx, sy);
        blit(ring);
      }
      // two spiral arms
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.strokeStyle = c;
      ctx.lineWidth = Math.max(2, 3 * dpr);
      for (let arm = 0; arm < 2; arm++) {
        ctx.globalAlpha = 0.5 * fade;
        ctx.beginPath();
        for (let j = 0; j <= 24; j++) {
          const f = j / 24;
          const a = time * 3 + arm * Math.PI + f * 5;
          const r = R * (0.12 + 0.85 * f);
          const x = sx + Math.cos(a) * r;
          const y = sy + Math.sin(a) * r;
          if (j === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
      ctx.globalCompositeOperation = 'source-over';
    }
    if (ab.dashT > 0 && world.player) {
      // afterimages of the ship along the dash
      const p = world.player;
      const c = (acfg.dash && acfg.dash.color) || COL.player;
      const ship = sprites.ship(p.color || c, quantize(playerR * pxPerUnit * 1.05));
      const fc = Math.cos(shipAng);
      const fs = Math.sin(shipAng);
      const zoom = view.zoom;
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 1; i <= 4; i++) {
        const back = i * 9;
        const x = (p.x - (ab.dashX || 0) * back) * S + view.ox;
        const y = (p.y - (ab.dashY || 0) * back) * S + view.oy;
        ctx.globalAlpha = 0.32 - i * 0.06;
        ctx.setTransform(fc * zoom, fs * zoom, -fs * zoom, fc * zoom, x, y);
        blit(ship);
      }
      ctx.globalCompositeOperation = 'source-over';
    }
  }

  // --- 2.0 hazards (src/game/hazards.js): kinds 1 strike, 2 trail, 3 beam, 4 eye -------------

  /**
   * Hazards above the enemies (a warning must never hide under the horde): the storm eye first (it
   * darkens everything outside it), then strikes, trails and beams additively.
   */
  function drawHazards(pool) {
    const items = pool.items;
    const n = pool.count;
    const S = view.S;
    const ox = view.ox;
    const oy = view.oy;
    for (let i = 0; i < n; i++) {
      const h = items[i];
      if (h.alive && h.kind === 4) drawEye(h, h.x * S + ox, h.y * S + oy, h.r * S);
    }
    ctx.globalCompositeOperation = 'lighter';
    const line = sprites.beam(COL.white, false);
    const trailLane = sprites.beam(STORM_TRAIL, true);
    const beamLane = sprites.beam(STORM_BEAM, true);
    for (let i = 0; i < n; i++) {
      const h = items[i];
      if (!h.alive) continue;
      const k = h.kind;
      if (k === 1) drawStrikeWarn(h, h.x * S + ox, h.y * S + oy, h.r * S);
      else if (k === 2 && h.style === 2) drawCrack(h, h.x * S + ox, h.y * S + oy, h.x2 * S + ox, h.y2 * S + oy, i);
      else if (k === 2 || k === 3) drawSegment(h, h.x * S + ox, h.y * S + oy, h.x2 * S + ox, h.y2 * S + oy, line, k === 2 ? trailLane : beamLane, i);
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
  }

  /** Strike: ground glow, a rim that flickers faster as it nears, a countdown ring closing in; after the hit a fading scorch. */
  function drawStrikeWarn(h, sx, sy, R) {
    const warnCol = h.style === 1 ? MINE_WARN : STORM_WARN;
    const g = sprites.glow(h.hit ? COL.white : warnCol);
    if (h.hit) {
      const f = h.life > 0 ? 1 - (h.t - h.warn) / h.life : 0;
      if (f <= 0) return;
      const gk = (R * 2.6) / g.w;
      ctx.globalAlpha = 0.55 * f;
      ctx.setTransform(gk, 0, 0, gk, sx, sy);
      blit(g);
      return;
    }
    const k = h.warn > 0 ? (h.t >= h.warn ? 1 : h.t / h.warn) : 1;
    const pulse = 0.5 + 0.5 * Math.sin(TAU * k * (2 + 4 * k));
    const gk = (R * 2.2) / g.w;
    ctx.globalAlpha = 0.08 + 0.22 * k;
    ctx.setTransform(gk, 0, 0, gk, sx, sy);
    blit(g);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.strokeStyle = warnCol;
    ctx.globalAlpha = (0.35 + 0.6 * k) * (0.7 + 0.3 * pulse);
    ctx.lineWidth = (1.4 + 2.2 * k) * dpr;
    ctx.beginPath();
    ctx.arc(sx, sy, R, 0, TAU);
    ctx.stroke();
    // the countdown: a thin ring closes from the rim to the centre – it lands when they meet
    ctx.globalAlpha = 0.3 + 0.5 * k;
    ctx.lineWidth = Math.max(1, 1.4 * dpr);
    ctx.beginPath();
    ctx.arc(sx, sy, Math.max(1, R * (1 - k)), 0, TAU);
    ctx.stroke();
    if (h.style === 1) {
      // a mine: a blinking core instead of the cross (it blinks faster as the fuse burns down)
      ctx.fillStyle = warnCol;
      ctx.globalAlpha = 0.5 + 0.5 * (Math.sin(TAU * k * (3 + 6 * k)) > 0 ? 1 : 0.2);
      ctx.beginPath();
      ctx.arc(sx, sy, Math.max(2, R * 0.18), 0, TAU);
      ctx.fill();
      return;
    }
    // a cross on the spot (readable at a glance, also for colour-blind players)
    const c = R * 0.28;
    ctx.globalAlpha = 0.25 + 0.45 * k;
    ctx.beginPath();
    ctx.moveTo(sx - c, sy);
    ctx.lineTo(sx + c, sy);
    ctx.moveTo(sx, sy - c);
    ctx.lineTo(sx, sy + c);
    ctx.stroke();
  }

  /** Trail / beam: a coloured corridor plus a white core; dim while it arms (warn), flickering when live. */
  function drawSegment(h, ax, ay, bx, by, line, lane, i) {
    const dx = bx - ax;
    const dy = by - ay;
    const len = Math.sqrt(dx * dx + dy * dy);
    if (len < 0.5) return;
    const c = dx / len;
    const s = dy / len;
    const lx = len / line.w;
    const live = h.t >= h.warn;
    let a;
    if (!live) a = 0.18 + 0.22 * (h.warn > 0 ? h.t / h.warn : 1) * (0.6 + 0.4 * Math.sin(time * 18 + i));
    else {
      const left = h.life - (h.t - h.warn);
      const fade = left < 0.3 ? left / 0.3 : 1;
      a = (0.75 + 0.25 * Math.sin(time * 41 + i * 1.7)) * (fade > 0 ? fade : 0);
    }
    const S = view.S;
    const laneW = (h.r * 2 * S * (live ? 1.6 : 1.1)) / lane.h;
    ctx.globalAlpha = a * (live ? 0.7 : 0.5);
    ctx.setTransform(c * lx, s * lx, -s * laneW, c * laneW, ax, ay);
    blit(lane);
    if (!live) return;
    const coreW = ((h.kind === 3 ? 2.4 : 1.4) * dpr * 2.4) / line.h;
    ctx.globalAlpha = a;
    ctx.setTransform(c * lx, s * lx, -s * coreW, c * coreW, ax, ay);
    blit(line);
  }

  /**
   * 2.3 B: a crack in the abyss's ground (a trail of style 2) – its lane (the hitbox's width) glowing red, and a jagged
   * rift that tears open from the middle while it warns (pulsing; steady with reduced motion), then the whole length
   * molten while live. The same corners every frame (from its spot), drawn with every hazard above the darkness.
   */
  function drawCrack(h, ax, ay, bx, by, i) {
    const dx = bx - ax;
    const dy = by - ay;
    const len = Math.sqrt(dx * dx + dy * dy);
    if (len < 0.5) return;
    const c = dx / len;
    const s = dy / len;
    const live = h.t >= h.warn;
    const k = h.warn > 0 ? (h.t >= h.warn ? 1 : h.t / h.warn) : 1;
    let a;
    if (!live) a = (0.4 + 0.45 * k) * (calm ? 1 : 0.65 + 0.35 * Math.sin(time * 14 + i));
    else {
      const left = h.life - (h.t - h.warn);
      const fade = left < 0.4 ? (left > 0 ? left / 0.4 : 0) : 1;
      a = (calm ? 0.95 : 0.85 + 0.15 * Math.sin(time * 33 + i)) * fade;
    }
    if (!(a > 0)) return;
    const S = view.S;
    const lane = sprites.beam(live ? CRACK_HOT : CRACK_RED, true);
    const lx = len / lane.w;
    const laneW = (h.r * 2 * S * (live ? 1.5 : 1.15)) / lane.h;
    ctx.globalAlpha = a * (live ? 0.7 : 0.45);
    ctx.setTransform(c * lx, s * lx, -s * laneW, c * laneW, ax, ay);
    blit(lane);
    const seed = (Math.abs(Math.round(h.x * 7 + h.y * 13)) % 997) + 1;
    const reach = live ? 1 : 0.3 + 0.7 * k;
    const jag = h.r * S * 0.6;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.strokeStyle = live ? CRACK_HOT : CRACK_RED;
    ctx.lineWidth = (live ? 2.8 : 1.8) * dpr;
    ctx.globalAlpha = a;
    ctx.beginPath();
    for (let j = 0; j <= CRACK_SEGS; j++) {
      const v = 0.5 + (j / CRACK_SEGS - 0.5) * reach; // from the middle out
      const off = j === 0 || j === CRACK_SEGS ? 0 : (((seed * (j * 7919 + 104729)) % 1000) / 1000 - 0.5) * 2 * jag;
      const px = ax + dx * v - s * off;
      const py = ay + dy * v + c * off;
      if (j === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
  }

  /** Storm eye: darkens the storm outside the ring; the ring is dashed while it warns, a solid lightning wall when live. */
  function drawEye(h, sx, sy, R) {
    const live = h.t >= h.warn;
    const k = h.warn > 0 ? Math.min(1, h.t / h.warn) : 1;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = live ? 0.34 : 0.12 * k;
    ctx.fillStyle = '#01030c';
    ctx.beginPath();
    ctx.rect(0, 0, W, H);
    ctx.arc(sx, sy, R, 0, TAU, true);
    ctx.fill('evenodd');
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = STORM_EYE;
    if (!live) {
      ctx.setLineDash([10 * dpr, 8 * dpr]);
      ctx.lineDashOffset = -time * 40 * dpr;
      ctx.globalAlpha = 0.3 + 0.5 * k;
      ctx.lineWidth = 2 * dpr;
      ctx.beginPath();
      ctx.arc(sx, sy, R, 0, TAU);
      ctx.stroke();
      ctx.setLineDash([]);
      return;
    }
    const flick = 0.8 + 0.2 * Math.sin(time * 37);
    ctx.globalAlpha = 0.25 * flick;
    ctx.lineWidth = 16 * dpr;
    ctx.beginPath();
    ctx.arc(sx, sy, R + 8 * dpr, 0, TAU);
    ctx.stroke();
    ctx.globalAlpha = 0.85 * flick;
    ctx.lineWidth = 3 * dpr;
    ctx.strokeStyle = COL.white;
    ctx.beginPath();
    ctx.arc(sx, sy, R, 0, TAU);
    ctx.stroke();
  }

  /** 'ring': a radial volley is coming – a danger ring grows around the boss with tele. */
  function drawRingTele(e, sx, sy, tele) {
    const S = view.S;
    const r = e.r > 0 ? e.r : 30;
    const R = r * S * (1.15 + 1.75 * tele);
    const pulse = 0.5 + 0.5 * Math.sin(TAU * tele * (1 + 2 * tele));
    const spr = sprites.dashRing(COL.danger, 16, quantize(TELE_RING_R * pxPerUnit));
    const k = R / (TELE_RING_R * pxPerUnit);
    ctx.globalAlpha = (0.25 + 0.6 * tele) * (0.75 + 0.25 * pulse);
    spin(time * 1.4, k, sx, sy);
    blit(spr);
    const g = sprites.glow(COL.danger);
    const gk = (R * 2.2) / g.w;
    ctx.globalAlpha = 0.1 + 0.18 * tele;
    ctx.setTransform(gk, 0, 0, gk, sx, sy);
    blit(g);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.strokeStyle = COL.danger;
    ctx.lineWidth = (1.5 + 2.5 * tele) * dpr;
    ctx.globalAlpha = 0.3 + 0.65 * tele * (0.7 + 0.3 * pulse);
    ctx.beginPath();
    ctx.arc(sx, sy, R, 0, TAU);
    ctx.stroke();
  }

  /** 'teleport': target marker at (teleX, teleY) that locks on, linked to the boss. */
  function drawTeleportTele(e, sx, sy, tele, line) {
    const S = view.S;
    if (!Number.isFinite(e.teleX) || !Number.isFinite(e.teleY)) return;
    const tx = e.teleX * S + view.ox;
    const ty = e.teleY * S + view.oy;
    const pulse = 0.5 + 0.5 * Math.sin(TAU * tele * (1.5 + 2.5 * tele));
    const dx = tx - sx;
    const dy = ty - sy;
    const d = Math.sqrt(dx * dx + dy * dy);
    if (d > 1) {
      const c = dx / d;
      const s = dy / d;
      const lx = d / line.w;
      const lw = (1.4 * dpr * 2.4) / line.h;
      ctx.globalAlpha = 0.12 + 0.3 * tele;
      ctx.setTransform(c * lx, s * lx, -s * lw, c * lw, sx, sy);
      blit(line);
    }
    const r = e.r > 0 ? e.r : TARGET_R;
    const mark = sprites.target(COL.danger, quantize(TARGET_R * pxPerUnit));
    const k = (r / TARGET_R) * view.zoom * (1.7 - 0.7 * tele);
    ctx.globalAlpha = (0.3 + 0.65 * tele) * (0.7 + 0.3 * pulse);
    spin(time * (1.5 + 3 * tele), k, tx, ty);
    blit(mark);
    const g = sprites.glow(COL.danger);
    const gk = (r * S * 2.6) / g.w;
    ctx.globalAlpha = 0.15 + 0.25 * tele * pulse;
    ctx.setTransform(gk, 0, 0, gk, tx, ty);
    blit(g);
  }

  function drawEnemyBullets(pool, ext) {
    if (!pool || !pool.items || pool.count === 0) return;
    const items = pool.items;
    const n = pool.count;
    const S = view.S;
    const ox = view.ox;
    const oy = view.oy;
    const zoom = view.zoom;
    const margin = 30 * dpr;
    const ebSize = enemyBulletSize();
    ctx.globalCompositeOperation = 'source-over';
    for (let i = 0; i < n; i++) {
      const b = items[i];
      if (!b.alive) continue;
      const sx = (b.x + (b.vx || 0) * ext) * S + ox;
      const sy = (b.y + (b.vy || 0) * ext) * S + oy;
      if (sx < -margin || sx > W + margin || sy < -margin || sy > H + margin) continue;
      // drawn 1.3× the hit radius (the player's bullet hitbox is smaller still): danger reads first.
      // One sprite per colour at ENEMY_BULLET_R, scaled to the bullet: boss volleys of any size
      // never build sprites mid-fight.
      const spr = sprites.enemyBullet(b.color || COL.danger, ebSize);
      const k = zoom * ((b.r > 0 ? b.r : 5) / ENEMY_BULLET_R) * (1 + 0.12 * Math.sin(time * 18 + b.id * 0.7));
      ctx.globalAlpha = 1;
      ctx.setTransform(k, 0, 0, k, sx, sy);
      blit(spr);
    }
  }

  function drawProjectiles(pool, ext) {
    if (!pool || !pool.items || pool.count === 0) return;
    const items = pool.items;
    const n = pool.count;
    const S = view.S;
    const ox = view.ox;
    const oy = view.oy;
    const zoom = view.zoom;
    const margin = 40 * dpr;
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < n; i++) {
      const b = items[i];
      if (!b.alive) continue;
      const vx = b.vx || 0;
      const vy = b.vy || 0;
      const sx = (b.x + vx * ext) * S + ox;
      const sy = (b.y + vy * ext) * S + oy;
      if (sx < -margin || sx > W + margin || sy < -margin || sy > H + margin) continue;
      const shape = b.shape || 'orb';
      if (shape === 'mine') {
        drawMine(b, sx, sy);
        continue;
      }
      const spr = sprites.projectile(shape, b.color || COL.player, quantize((b.r > 0 ? b.r : 4) * pxPerUnit));
      let a = 1;
      if (b.maxLife > 0) {
        const f = b.life / b.maxLife;
        if (f < 0.2) a = f > 0 ? f / 0.2 : 0;
      }
      ctx.globalAlpha = a;
      if (shape === 'bolt' || shape === 'needle') {
        const sp = Math.sqrt(vx * vx + vy * vy);
        let c = zoom;
        let s = 0;
        if (sp > 0.001) {
          c = (vx / sp) * zoom;
          s = (vy / sp) * zoom;
        }
        ctx.setTransform(c, s, -s, c, sx, sy);
      } else {
        const k = zoom * (1 + 0.1 * Math.sin(time * 22 + b.id));
        ctx.setTransform(k, 0, 0, k, sx, sy);
      }
      blit(spr);
    }
  }

  /**
   * Mine (bullet with shape 'mine'): glow + disc in the weapon colour, gently pulsing; the armed
   * light blinks, faster and red shortly before the mine blows up on its own. Singularity mines
   * (evolution colour) show their slowly turning pull ring.
   */
  function drawMine(b, sx, sy) {
    const S = view.S;
    const color = b.color || mineColor;
    const r = b.r > 0 ? b.r : mineBase;
    const k = view.zoom * (r / mineBase);
    const armed = !!b.armed;
    const evo = b.evolved === true || (mineEvoColor !== '' && color === mineEvoColor);
    // pulse phase and spike angle from the stable spawn id: the pool index changes when the pool
    // compacts, which made resting mines snap round and their glow pop
    const seed = b.id % 64;
    const pulse = 0.5 + 0.5 * Math.sin(time * 4 + seed * 1.3);
    // lighter (projectile pass): glow, pull ring
    if (evo && armed) {
      const pull = sprites.dashRing(color, 10, pullRingPx());
      const pk = view.zoom * 2 * ((b.pullR > 0 ? b.pullR : MINE_PULL_R * 2) / MINE_PULL_R) * (0.94 + 0.06 * pulse);
      ctx.globalAlpha = 0.16 + 0.1 * pulse;
      spin(-time * 1.6, pk, sx, sy);
      blit(pull);
    }
    const g = sprites.glow(color);
    const gk = (r * S * (3 + 0.6 * pulse)) / g.w;
    ctx.globalAlpha = armed ? 0.32 + 0.18 * pulse : 0.18;
    ctx.setTransform(gk, 0, 0, gk, sx, sy);
    blit(g);
    ctx.globalCompositeOperation = 'source-over';
    const spr = sprites.mine(color, quantize(mineBase * pxPerUnit));
    const kk = k * (1 + 0.05 * pulse);
    ctx.globalAlpha = armed ? 1 : 0.6;
    spin(seed * 0.7, kk, sx, sy);
    blit(spr);
    ctx.globalCompositeOperation = 'lighter';
    if (armed) {
      // blink phase from the mine's own (sim) age: accelerates over the last 2 s of its life
      const left = b.life > 0 ? b.life : 0;
      const age = b.maxLife > 0 ? b.maxLife - left : time;
      const late = left < 2 ? 2 - left : 0;
      const cycles = age * 1.6 + late * late * 2.4;
      if (cycles - Math.floor(cycles) < 0.45) {
        const dot = sprites.dot(late > 0.8 ? COL.danger : COL.white);
        const ds = r * S * (late > 0.8 ? 1.5 : 1.1);
        ctx.globalAlpha = 0.95;
        ctx.setTransform(ds, 0, 0, ds, sx, sy);
        blitUnit(dot);
      }
    }
  }

  function weaponColor(w) {
    if (typeof w.color === 'string' && w.color) return w.color;
    const cfg = weaponsCfg[w.id];
    if (!cfg) return COL.player;
    if (w.evolved && cfg.evolution && cfg.evolution.color) return cfg.evolution.color;
    return cfg.color || COL.player;
  }

  // Orbs follow the player: they are shifted by the player's extrapolation (offX, offY) so they
  // stay glued to the ship on high-refresh displays.
  function drawDrones(weapons, offX, offY) {
    if (!Array.isArray(weapons)) return;
    const S = view.S;
    const ox = view.ox + offX * S;
    const oy = view.oy + offY * S;
    const zoom = view.zoom;
    let oi = 0;
    ctx.globalCompositeOperation = 'lighter';
    for (let w = 0; w < weapons.length; w++) {
      const wi = weapons[w];
      const orbs = wi && wi.orbs;
      if (!orbs || orbs.length === 0) continue;
      const color = weaponColor(wi);
      const dot = sprites.dot(color);
      for (let j = 0; j < orbs.length; j++) {
        const o = orbs[j];
        if (!o) continue;
        const sx = o.x * S + ox;
        const sy = o.y * S + oy;
        const r = o.r > 0 ? o.r : 8;
        // short motion trail from the previous frames
        if (oi < ORB_MAX) {
          const base = oi * ORB_HIST;
          let hn = orbHN[oi];
          if (hn > 0) {
            const dx = o.x - orbHX[base];
            const dy = o.y - orbHY[base];
            if (dx * dx + dy * dy > 6400) hn = 0; // teleported (new orb layout)
          }
          for (let h = hn - 1; h >= 0; h--) {
            const f = 1 - (h + 1) / (ORB_HIST + 1);
            const s = r * S * (0.6 + 0.9 * f);
            ctx.globalAlpha = 0.32 * f;
            ctx.setTransform(s, 0, 0, s, orbHX[base + h] * S + ox, orbHY[base + h] * S + oy);
            blitUnit(dot);
          }
          for (let h = ORB_HIST - 1; h > 0; h--) {
            orbHX[base + h] = orbHX[base + h - 1];
            orbHY[base + h] = orbHY[base + h - 1];
          }
          orbHX[base] = o.x;
          orbHY[base] = o.y;
          orbHN[oi] = hn < ORB_HIST ? hn + 1 : ORB_HIST;
        }
        oi++;
        if (sx < -60 * dpr || sx > W + 60 * dpr || sy < -60 * dpr || sy > H + 60 * dpr) continue;
        const spr = sprites.drone(color, quantize(r * pxPerUnit));
        const a = time * 5 + j * 1.3;
        const c = Math.cos(a) * zoom;
        const s = Math.sin(a) * zoom;
        ctx.globalAlpha = 1;
        ctx.setTransform(c, s, -s, c, sx, sy);
        blit(spr);
      }
    }
    for (; oi < ORB_MAX; oi++) orbHN[oi] = 0;
  }

  function drawPlayer(p, x, y, dt) {
    const S = view.S;
    const zoom = view.zoom;
    const sx = x * S + view.ox;
    const sy = y * S + view.oy;
    const r = p.r > 0 ? p.r : 12;
    const color = p.color || COL.player;
    const trailColor = p.trailColor || color; // stage 3 skins: trail + engine flame
    const rs = r * S;

    // trail samples (world space)
    const dxT = x - trailLastX;
    const dyT = y - trailLastY;
    if (dxT * dxT + dyT * dyT > 2.25) {
      trailX[trailHead] = x;
      trailY[trailHead] = y;
      trailHead = (trailHead + 1) % TRAIL;
      if (trailCount < TRAIL) trailCount++;
      trailLastX = x;
      trailLastY = y;
      trailDecay = 0;
    } else if (trailCount > 0) {
      trailDecay += dt;
      while (trailDecay > 0.025 && trailCount > 0) {
        trailDecay -= 0.025;
        trailCount--;
      }
    }

    ctx.globalCompositeOperation = 'lighter';
    const glow = sprites.glow(color);
    const gs = (rs * 4.4) / glow.w;
    ctx.globalAlpha = 0.24 + 0.06 * Math.sin(time * 4);
    ctx.setTransform(gs, 0, 0, gs, sx, sy);
    blit(glow);

    const dot = sprites.dot(trailColor);
    const style = p.fxTrail || '';
    if (style) {
      // 2.0 effect skin: the same samples, drawn in its style
      for (let i = 0; i < trailCount; i++) {
        const idx = (trailHead - trailCount + i + TRAIL) % TRAIL;
        fxSX[i] = trailX[idx] * S + view.ox;
        fxSY[i] = trailY[idx] * S + view.oy;
      }
      drawTrailFx(trailCount, fxSX, fxSY, rs, trailColor, color, style, p.fxSparks);
      ctx.globalCompositeOperation = 'lighter';
    } else {
      for (let i = 0; i < trailCount; i++) {
        const idx = (trailHead - trailCount + i + TRAIL) % TRAIL;
        const f = (i + 1) / (trailCount + 1);
        const s = rs * (0.45 + 1.1 * f);
        ctx.globalAlpha = 0.05 + 0.33 * f * f;
        ctx.setTransform(s, 0, 0, s, trailX[idx] * S + view.ox, trailY[idx] * S + view.oy);
        blitUnit(dot);
      }
    }

    // The sim turns the ship instantly to the stick direction; the hull eases along the shorter
    // arc so small thumb jitter never makes it twitch.
    let turn = (p.facing || 0) - shipAng;
    turn -= TAU * Math.round(turn / TAU);
    shipAng += turn * damp(SHIP_TURN_RATE, dt > 0 ? dt : 0);
    if (shipAng > Math.PI) shipAng -= TAU;
    else if (shipAng < -Math.PI) shipAng += TAU;
    const facing = shipAng;
    const fc = Math.cos(facing);
    const fs = Math.sin(facing);
    if (p.moving) {
      const flick = 0.75 + Math.random() * 0.5;
      const s = rs * 1.25 * flick;
      ctx.globalAlpha = 0.85;
      ctx.setTransform(s, 0, 0, s, sx - fc * rs * 0.85, sy - fs * rs * 0.85);
      blitUnit(dot);
    }
    // 2.0 effect skin: aura around the hull, sparks from the engine (world space: they stay behind);
    // 2.0.1: the exclusive skins have their own aura – Neon-Geist a halo, Sonnensturm the sun corona;
    // 2.0.4: Hologramm the projection's frame
    const sig = p.fxSignature || '';
    if (sig === 'corona') drawCorona(p.fxAura || FLAME_HOT, p.fxSparks || COL.white, sx, sy, zoom, coronaBase(false));
    else if (sig === 'ghost') drawGhostHalo(color, trailColor, sx, sy, rs);
    else if (sig === 'holo') drawHoloFrame(color, sx, sy, rs);
    else if (p.fxAura) drawAura(p.fxAura, sx, sy, zoom, auraBase(false));
    if (p.fxSparks) {
      const er = r * 0.9;
      sparksStep(runSparks, dt, p.moving ? 34 : 0, x - fc * er, y - fs * er, -fc * 70 + (p.vx || 0) * 0.2, -fs * 70 + (p.vy || 0) * 0.2, 90, 0.42, p.fxSparks, S, view.ox, view.oy, Math.max(2, rs * 0.32));
    }

    const inv = p.iframes > 0;
    const blink = inv && ((time * 18) | 0) % 2 === 0;
    const shipSize = quantize(r * pxPerUnit * 1.05);
    const ship = sprites.ship(color, shipSize);
    if (sig === 'ghost') {
      // 2.0.1 Neon-Geist: afterimages of the hull along the trail, trail and ship colour in turn
      const echo = sprites.ship(trailColor, shipSize);
      ctx.globalCompositeOperation = 'lighter';
      for (let k = 1; k <= GHOST_ECHOES; k++) {
        const back = k * GHOST_GAP;
        if (back >= trailCount) break;
        const idx = (trailHead - 1 - back + TRAIL * 2) % TRAIL;
        const f = 1 - k / (GHOST_ECHOES + 1);
        ctx.globalAlpha = (0.14 + 0.34 * f) * (0.8 + 0.2 * Math.sin(time * 7 + k));
        ctx.setTransform(fc * zoom, fs * zoom, -fs * zoom, fc * zoom, trailX[idx] * S + view.ox, trailY[idx] * S + view.oy);
        blit(k % 2 === 1 ? echo : ship);
      }
    }
    if (sig === 'corona') drawSunCore(sx, sy, rs);
    ctx.globalCompositeOperation = 'source-over';
    if (sig === 'holo') {
      drawHoloShip(ship, trailColor, fc * zoom, fs * zoom, -fs * zoom, fc * zoom, sx, sy, shipSize, rs, blink ? 0.3 : 1);
    } else {
      ctx.globalAlpha = blink ? 0.3 : sig === 'ghost' ? ghostAlpha() : 1;
      ctx.setTransform(fc * zoom, fs * zoom, -fs * zoom, fc * zoom, sx, sy);
      blit(ship);
    }
    if (sig === 'ghost') {
      // see-through, but lit from inside: the hull once more, additive – then the two wisps
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = blink ? 0.12 : 0.3;
      blit(ship);
      drawWisps(color, trailColor, sx, sy, rs);
    } else if (sig === 'corona') {
      drawFlares(runFlare, runFlares, dt, x, y, 170, 0.55, S, view.ox, view.oy, Math.max(2, rs * 0.36), sx, sy, zoom, false, p.fxSparks || COL.white, p.fxAura || FLAME_HOT);
    } else if (sig === 'chrome' && !blink) {
      drawChrome(fc * zoom, fs * zoom, -fs * zoom, fc * zoom, sx, sy, shipSize, rs, facing);
    }
    ctx.globalCompositeOperation = 'source-over';

    const shielded = p.shield > 0;
    if (inv || shielded) {
      // i-frame bubble (flickers) or Nova-Bastion shield (steady, shield colour)
      const ring = sprites.ring(shielded ? COL.shield : color, quantize(r * pxPerUnit * (shielded ? 1.9 : 1.7)));
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = shielded ? 0.55 + 0.15 * Math.sin(time * 6) : 0.25 + 0.2 * Math.sin(time * 20);
      ctx.setTransform(zoom, 0, 0, zoom, sx, sy);
      blit(ring);
      if (shielded) {
        const sg = sprites.glow(COL.shield);
        const k = (rs * 4.2) / sg.w;
        ctx.globalAlpha = 0.18;
        ctx.setTransform(k, 0, 0, k, sx, sy);
        blit(sg);
      }
      ctx.globalCompositeOperation = 'source-over';
    }

    if (p.maxHp > 0 && p.hp < p.maxHp && p.hp > 0) {
      const frac = p.hp / p.maxHp;
      hpBar(sx, sy + rs * 1.6, rs * 2.6, Math.max(2, 3 * dpr * zoom), frac, frac < LOW_HP ? COL.danger : color);
    }
  }

  /** Extraction: the ship spins, shrinks and slides into the portal centre over EXTRACT_TIME. */
  function drawPlayerExtract(p, x, y) {
    const u = extractT / EXTRACT_TIME;
    if (u >= 1) return;
    const e = easeInCubic(u);
    const tx = lastPortalLive ? lastPortalX : x;
    const ty = lastPortalLive ? lastPortalY : y;
    const S = view.S;
    const sx = (x + (tx - x) * e) * S + view.ox;
    const sy = (y + (ty - y) * e) * S + view.oy;
    const r = p.r > 0 ? p.r : 12;
    const color = p.color || COL.player;
    const k = view.zoom * (1 - e);
    ctx.globalCompositeOperation = 'lighter';
    const glow = sprites.glow(color);
    const gs = (r * S * (4.4 + 3 * u)) / glow.w;
    ctx.globalAlpha = 0.35 * (1 - u);
    ctx.setTransform(gs, 0, 0, gs, sx, sy);
    blit(glow);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1 - u * 0.5;
    spin((p.facing || 0) + u * u * 10, k, sx, sy);
    blit(sprites.ship(color, quantize(r * pxPerUnit * 1.05)));
  }

  function drawOffscreen() {
    if (offCount === 0) return;
    const cx = W * 0.5;
    const cy = H * 0.5;
    const mx = 20 * dpr;
    const top = hudTop;
    const bottom = (26 + safeBottom) * dpr;
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < offCount; i++) {
      const dx = offX[i] - cx;
      const dy = offY[i] - cy;
      if (dx === 0 && dy === 0) continue;
      const hx = dx > 0 ? W - mx - cx : cx - mx;
      const hy = dy > 0 ? H - bottom - cy : cy - top;
      const tx = dx !== 0 ? hx / (dx > 0 ? dx : -dx) : 1e9;
      const ty = dy !== 0 ? hy / (dy > 0 ? dy : -dy) : 1e9;
      const t = tx < ty ? tx : ty;
      const ax = cx + dx * t;
      const ay = cy + dy * t;
      const kind = offKind[i];
      const color = offColor[i];
      const spr = sprites.arrow(color);
      const len = Math.sqrt(dx * dx + dy * dy);
      const c = dx / len;
      const s = dy / len;
      const big = kind === OFF_BOSS ? 1.6 : kind >= OFF_PORTAL ? 1.4 : 1;
      const k = big * (1 + (kind === OFF_BOSS ? 0.22 : 0.15) * Math.sin(time * (kind === OFF_BOSS ? 10 : 8) + i));
      if (kind === OFF_BOSS) {
        const g = sprites.glow(color);
        const gk = (26 * dpr) / g.w;
        ctx.globalAlpha = 0.45 + 0.25 * Math.sin(time * 10);
        ctx.setTransform(gk, 0, 0, gk, ax, ay);
        blit(g);
      }
      ctx.globalAlpha = kind >= OFF_BOSS ? 1 : 0.85;
      ctx.setTransform(c * k, s * k, -s * k, c * k, ax, ay);
      blit(spr);
      // icon just inside the arrow: spinning ring = portal, chest = chest
      if (kind === OFF_PORTAL || kind === OFF_CHEST) {
        const ix = ax - c * 30 * dpr;
        const iy = ay - s * 30 * dpr;
        if (kind === OFF_PORTAL) {
          const ring = sprites.dashRing(color, 8, quantize(MARK_R * dpr));
          ctx.globalAlpha = 0.95;
          spin(time * 3, 1, ix, iy);
          blit(ring);
        } else {
          ctx.globalCompositeOperation = 'source-over';
          const chest = sprites.chest(COL.gold, quantize(CHEST_R * pxPerUnit));
          const ck = (MARK_R * 1.1 * dpr) / (CHEST_R * pxPerUnit);
          ctx.globalAlpha = 1;
          ctx.setTransform(ck, 0, 0, ck, ix, iy);
          blit(chest);
          ctx.globalCompositeOperation = 'lighter';
        }
      }
    }
  }

  function drawOverlays(world, fx, dt) {
    const p = world.player;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'source-over';

    const vb = sprites.vignette(COL.black, W, H);
    ctx.globalAlpha = 0.6;
    ctx.drawImage(vb.img, 0, 0, W, H);

    let red = 0;
    if (p && world.state !== 'dead' && p.maxHp > 0) {
      const frac = p.hp / p.maxHp;
      if (frac < LOW_HP) {
        const danger = 1 - frac / LOW_HP;
        lowHpPhase += dt * (4 + danger * 5);
        if (lowHpPhase > TAU) lowHpPhase -= TAU;
        const beat = 0.5 + 0.5 * Math.sin(lowHpPhase);
        red = (0.22 + 0.5 * danger) * (0.55 + 0.45 * beat * beat);
      }
    }
    if (fx && fx.hurtA > red) red = fx.hurtA;
    if (fx && fx.warnA * 0.8 > red) red = fx.warnA * 0.8;
    if (red > 0.01) {
      const vr = sprites.vignette(COL.danger, W, H);
      ctx.globalAlpha = red > 1 ? 1 : red;
      ctx.drawImage(vr.img, 0, 0, W, H);
    }
    if (fx && fx.hurtA > 0.01) {
      ctx.globalAlpha = fx.hurtA * 0.14;
      ctx.fillStyle = COL.danger;
      ctx.fillRect(0, 0, W, H);
    }
    if (fx && fx.flashA > 0.01) {
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = fx.flashA * 0.32;
      ctx.fillStyle = fx.flashColor;
      ctx.fillRect(0, 0, W, H);
      ctx.globalCompositeOperation = 'source-over';
    }
  }

  function drawJoystick(js, dt) {
    if (!js) {
      // Screens / death own the frame: drop the fade, so the stick never reappears afterwards at
      // a stale spot where no finger is (input.reset() already ran).
      jsA = 0;
      return;
    }
    const step = dt > 0 ? dt : 0.016;
    // fixed mode: the stick stays on screen at rest (dimmed) at its spot in the corner
    const fixed = js.mode === 'fixed' && js.baseY > 0;
    if (js.active || fixed) {
      jsBX = js.baseX;
      jsBY = js.baseY;
      if (js.radius > 0) jsR = js.radius;
    }
    if (js.active || jsA < 0.05) {
      jsKX = js.knobX;
      jsKY = js.knobY;
    } else if (fixed) {
      const k = damp(KNOB_RETURN_RATE, step); // released: ease back instead of snapping
      jsKX += (js.knobX - jsKX) * k;
      jsKY += (js.knobY - jsKY) * k;
    }
    const target = js.active ? 1 : fixed ? JOYSTICK_IDLE_A : 0;
    jsA += (target - jsA) * damp(target > jsA ? 20 : 9, step);
    if (jsA < 0.02) return;
    const R = quantize(jsR * dpr);
    const ring = sprites.ring(COL.white, R);
    const bx = jsBX * dpr;
    const by = jsBY * dpr;
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 0.2 * jsA;
    ctx.setTransform(1, 0, 0, 1, bx, by);
    blit(ring);
    const dot = sprites.dot(COL.white);
    ctx.globalAlpha = 0.18 * jsA;
    const bs = 10 * dpr;
    ctx.setTransform(bs, 0, 0, bs, bx, by);
    blitUnit(dot);
    ctx.globalCompositeOperation = 'lighter';
    const glow = sprites.glow(COL.player);
    const ks = (R * 1.15) / glow.w;
    ctx.globalAlpha = 0.45 * jsA;
    ctx.setTransform(ks, 0, 0, ks, jsKX * dpr, jsKY * dpr);
    blit(glow);
    const kn = R * 0.42;
    ctx.globalAlpha = 0.55 * jsA;
    ctx.setTransform(kn, 0, 0, kn, jsKX * dpr, jsKY * dpr);
    blitUnit(dot);
  }

  // ---------------------------------------------------------------------------------------------

  function draw(world, fx, joystick, alpha, dt) {
    const step = dt > 0 ? dt : 0;
    time += step;
    if (!world || !world.player) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = FALLBACK_PALETTE.bg;
      ctx.fillRect(0, 0, W, H);
      return;
    }
    const player = world.player;
    const ext = alpha > 0 ? alpha * DT : 0;
    const dead = world.state === 'dead';
    const extracted = world.state === 'extracted';
    deadT = dead ? deadT + step : 0;
    extractT = extracted ? extractT + step : 0;
    camera.targetZoom = dead ? DEATH_ZOOM : extracted ? EXTRACT_ZOOM : 1;

    const pvx = player.vx || 0;
    const pvy = player.vy || 0;
    const plx = player.x + pvx * ext;
    const ply = player.y + pvy * ext;
    const still = dead || extracted;
    camera.follow(plx, ply, still ? 0 : pvx, still ? 0 : pvy, step);

    const zoom = camera.zoom;
    const S = pxPerUnit * zoom;
    view.S = S;
    view.zoom = zoom;
    view.ox = W * 0.5 - (camera.x + camera.shakeX) * S;
    view.oy = H * 0.5 - (camera.y + camera.shakeY) * S;

    // 2.3 A: an abyss run has its own ground, darkness and fall (CONFIG.abyss.look); any other run draws as before
    const ab = look !== null && world.abyss && typeof world.abyss === 'object' ? world.abyss : null;
    const abDepth = ab === null ? 0 : ab.depth >= 1 ? ab.depth | 0 : 1;
    abyssRun = !!world.abyss; // 2.3 B (drawBoss: a warden's rage crown)
    if (ab !== null) drawAbyssBackground(abDepth, camera.x + camera.shakeX, camera.y + camera.shakeY);
    else drawBackground(paletteOf(world), step, camera.x + camera.shakeX, camera.y + camera.shakeY);
    offCount = 0;
    bossBarOn = !!world.bossBar;
    hudTop = (hudTopCss + (bossBarOn ? HUD_BOSS_CSS : 0) + safeTop) * dpr;
    if (ab !== null) {
      // the pickups and the enemies sink into the darkness; the streaks, the portal and the bosses stay above it
      drawPickups(world.pickups, ext);
      drawEnemies(world.enemies, ext, true);
      drawAbyssDark(abDepth, fx, plx * S + view.ox, ply * S + view.oy, step);
      drawAbyssStreaks(abDepth, fx, step);
    }
    if (world.portal) drawPortal(world.portal, step);
    else if (extracted && lastPortalLive) drawPortalCollapse(step);
    else {
      lastPortalLive = false;
      portalKey = null;
    }
    if (ab !== null) drawDeferredBosses(world.enemies, ext);
    else {
      drawPickups(world.pickups, ext);
      drawEnemies(world.enemies, ext);
    }
    drawTelegraphs(world.enemies, ext);
    if (world.hazards && world.hazards.count > 0) drawHazards(world.hazards);
    if (world.abilities) drawAbilityFx(world); // 2.0 Phase 5: the VOID STORM vortex
    // Hostile shots are the top world layer (above player shots, the ship, FX and damage numbers:
    // a dodging game must never hide them); after a death they sink under the darkening.
    if (dead) drawEnemyBullets(world.enemyBullets, ext);
    drawProjectiles(world.bullets, ext);
    drawDrones(world.weapons, pvx * ext, pvy * ext);
    if (extracted) drawPlayerExtract(player, plx, ply);
    else if (!dead && player.alive !== false) drawPlayer(player, plx, ply, step);

    if (deadT > 0) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = deadT * 0.9 > 0.5 ? 0.5 : deadT * 0.9;
      ctx.fillStyle = COL.black;
      ctx.fillRect(0, 0, W, H);
    }

    if (fx) {
      fx.drawRings(ctx, view);
      fx.drawBolts(ctx, view);
      if (fx.drawBeams) fx.drawBeams(ctx, view);
      fx.drawParticles(ctx, view);
      fx.drawNumbers(ctx, view);
    }
    if (!dead) drawEnemyBullets(world.enemyBullets, ext);
    drawOffscreen();
    drawOverlays(world, fx, step);
    if (ab !== null && fx) drawAbyssFront(fx);
    drawJoystick(joystick, dt);

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  /**
   * Menu backdrop (no simulation): the selected zone's background drifting slowly (the grid flows
   * down, the ship cruises), the selected character's ship idling at the menu anchor on a slowly
   * turning pad ring. m = { palette, shipColor, accent, calm } (calm = prefers-reduced-motion:
   * a third of the motion). main.js calls it at ~30 fps.
   */
  function drawMenu(m, dt) {
    const step = dt > 0 ? (dt > 0.1 ? 0.1 : dt) : 0;
    menuStep = step;
    time += step;
    menuT += m && m.calm ? step * 0.35 : step;
    const pal = (m && m.palette) || FALLBACK_PALETTE;
    const S = pxPerUnit;
    const cx = Math.sin(menuT * 0.07) * 60;
    const cy = -menuT * 16;
    view.S = S;
    view.zoom = 1;
    view.ox = W * 0.5 - cx * S;
    view.oy = H * 0.5 - cy * S;
    drawBackground(pal, step, cx, cy);

    const color = (m && m.shipColor) || COL.player;
    const trail = (m && m.trailColor) || color; // stage 3 skins: engine flame in the trail colour
    const accent = (m && m.accent) || pal.accent || COL.player;
    const ax = menuAnchorX >= 0 ? menuAnchorX * dpr : W * 0.5;
    const ay = menuAnchorY >= 0 ? menuAnchorY * dpr : H * MENU_SHIP_Y;
    const rs = playerR * S * MENU_SHIP_SCALE;
    const y = ay + Math.sin(menuT * 1.6) * 5 * dpr;
    const sway = Math.sin(menuT * 0.9) * 0.07;

    ctx.globalCompositeOperation = 'lighter';
    const glow = sprites.glow(color);
    const gk = (rs * 5.2) / glow.w;
    ctx.globalAlpha = (menuHull ? 0.26 : 0.34) + 0.06 * Math.sin(menuT * 2.2);
    ctx.setTransform(gk, 0, 0, gk, ax, menuHull ? y : ay);
    blit(glow);
    if (menuHull) drawMenuShip(color, trail, accent, ax, ay, y, rs, sway, m && m.fx);

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    const vb = sprites.vignette(COL.black, W, H);
    ctx.globalAlpha = 0.7;
    ctx.drawImage(vb.img, 0, 0, W, H);
    ctx.globalAlpha = 1;
  }

  /** Menu ship: pad ring, engine flame (deterministic flicker) and the hull, facing up. */
  function drawMenuShip(color, trail, accent, ax, ay, y, rs, sway, fx) {
    const pad = sprites.dashRing(accent, 12, quantize(quantize(portalBaseR * pxPerUnit) * 1.16));
    const pk = (rs * 1.75) / (portalBaseR * pxPerUnit * 1.16);
    ctx.globalAlpha = 0.32;
    ctx.setTransform(pk, 0, 0, pk * 0.42, ax, ay + rs * 1.25);
    blit(pad);
    // 2.0 effect skins: a preview trail streams down from the engine (the backdrop flows down, so the
    // ship seems to fly), sparks fly off it, the aura turns around the hull
    if (fx && fx.trail) {
      const n = FX_MENU_TRAIL;
      for (let i = 0; i < n; i++) {
        const d = n - 1 - i; // 0 = next to the engine (newest)
        fxSX[i] = ax - Math.sin(sway) * rs * (1.3 + d * 0.42) + Math.sin(menuT * 1.7 + d * 0.55) * rs * 0.12;
        fxSY[i] = y + Math.cos(sway) * rs * (1.3 + d * 0.42);
      }
      drawTrailFx(n, fxSX, fxSY, rs * 0.42, trail, color, fx.trail, fx.sparks);
    }
    if (fx && fx.sparks) {
      sparksStep(menuSparks, menuStep, 26, ax - Math.sin(sway) * rs * 1.25, y + Math.cos(sway) * rs * 1.25, 0, 150 * dpr, 110 * dpr, 0.5, fx.sparks, 1, 0, 0, Math.max(2, rs * 0.14));
    } else if (menuSparks.acc !== 0 || menuSparks.life[menuSparks.head] > 0) clearSparks(menuSparks);
    // 2.0.1: the exclusive skins have their own aura (halo / sun corona) instead of the ring;
    // 2.0.4: Hologramm the projection's frame
    const sig = fx && fx.signature ? fx.signature : '';
    const mk = rs / (playerR * pxPerUnit * MENU_SHIP_SCALE);
    if (sig === 'corona') drawCorona(fx.aura || FLAME_HOT, fx.sparks || COL.white, ax, y, mk, coronaBase(true));
    else if (sig === 'ghost') drawGhostHalo(color, trail, ax, y, rs);
    else if (sig === 'holo') drawHoloFrame(color, ax, y, rs);
    else if (fx && fx.aura) drawAura(fx.aura, ax, y, mk, auraBase(true));
    ctx.globalCompositeOperation = 'lighter';
    // engine flame (deterministic flicker)
    const dot = sprites.dot(trail);
    const flick = 0.8 + 0.12 * Math.sin(menuT * 31) + 0.08 * Math.sin(menuT * 47 + 1.3);
    const fc = Math.cos(sway);
    const fs = Math.sin(sway);
    ctx.globalAlpha = 0.85;
    ctx.setTransform(rs * 0.75 * fc, rs * 0.75 * fs, -rs * 1.6 * flick * fs, rs * 1.6 * flick * fc, ax - fs * rs * 1.2, y + fc * rs * 1.2);
    blitUnit(dot);
    const hull = sprites.ship(color, shipMenuSize());
    if (sig === 'ghost') {
      // 2.0.1 Neon-Geist: afterimages stream down behind the ship (it seems to fly up)
      const echo = sprites.ship(trail, shipMenuSize());
      ctx.globalCompositeOperation = 'lighter';
      for (let k = 1; k <= GHOST_ECHOES; k++) {
        const d = rs * (0.75 + 0.85 * k + 0.08 * Math.sin(menuT * 2 + k));
        const f = 1 - k / (GHOST_ECHOES + 1);
        ctx.globalAlpha = (0.14 + 0.34 * f) * (0.8 + 0.2 * Math.sin(time * 7 + k));
        spin(-Math.PI / 2 + sway, 1, ax - Math.sin(sway) * d, y + Math.cos(sway) * d);
        blit(k % 2 === 1 ? echo : hull);
      }
    }
    if (sig === 'corona') drawSunCore(ax, y, rs);
    ctx.globalCompositeOperation = 'source-over';
    const ha = -Math.PI / 2 + sway; // the hull's angle (it faces up)
    const hc = Math.cos(ha);
    const hs = Math.sin(ha);
    if (sig === 'holo') {
      drawHoloShip(hull, trail, hc, hs, -hs, hc, ax, y, shipMenuSize(), rs, 1);
    } else {
      ctx.globalAlpha = sig === 'ghost' ? ghostAlpha() : 1;
      spin(ha, 1, ax, y);
      blit(hull);
    }
    if (sig === 'ghost') {
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.3;
      blit(hull);
      drawWisps(color, trail, ax, y, rs);
    } else if (sig === 'corona') {
      drawFlares(menuFlare, menuFlares, menuStep, ax, y, 300 * dpr, 0.6, 1, 0, 0, Math.max(2, rs * 0.16), ax, y, mk, true, fx.sparks || COL.white, fx.aura || FLAME_HOT);
    } else {
      if (sig === 'chrome') drawChrome(hc, hs, -hs, hc, ax, y, shipMenuSize(), rs, ha);
      if (menuFlare.flash < 9) {
        clearSparks(menuFlares); // another skin: no flare sparks left over for the next Sonnensturm preview
        menuFlare.t = 0;
        menuFlare.flash = 9;
      }
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
  }

  /** prefers-reduced-motion (main.js follows the media query live). */
  function setReducedMotion(on) {
    calm = !!on;
  }

  /**
   * Where the menu ship idles (CSS px relative to the canvas; null / negative = default spot).
   * hull = false: the menu UI shows its own ship there – only the soft light is drawn.
   */
  function setMenuAnchor(x, y, hull = true) {
    menuAnchorX = Number.isFinite(x) && x >= 0 ? x : -1;
    menuAnchorY = Number.isFinite(y) && y >= 0 ? y : -1;
    menuHull = hull !== false;
  }

  /** 2.0 Phase 8: quality parameters (render/quality.js LEVELS) – the share of background motes drawn. */
  function setQuality(q) {
    const share = q && q.motes > 0 ? Math.min(1, q.motes) : 1;
    motesDrawn = Math.max(8, Math.round(MOTES * share));
    // 2.3 A: the abyss's streaks take the same share (abyssStreaks); the lowest level draws no deep
    streakShare = share;
    const deep = share >= 0.5;
    if (deep !== deepOn) {
      deepOn = deep;
      abBlock = 0; // the next abyss frame builds the ground again (with or without its deep)
      deepCanvas = null;
    }
  }

  return {
    camera,
    sprites,
    view,
    resize,
    setQuality,
    setSafeArea,
    setLandscape, // 2.0
    reset,
    draw,
    drawMenu,
    setMenuAnchor,
    setReducedMotion,
    prewarmShip, // stage 3: skins
    /** Visible world area at zoom 1 (world units) – main.js copies it into world.view. */
    get viewW() {
      return viewW;
    },
    get viewH() {
      return viewH;
    },
    get pxPerUnit() {
      return pxPerUnit;
    },
    get dpr() {
      return dpr;
    },
  };
}
