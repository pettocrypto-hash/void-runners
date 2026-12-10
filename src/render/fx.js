// Presentation effects fed by world.events (ARCHITECTURE.md §5.4): pooled particles, damage
// numbers, rings, lightning, screen flashes, camera trauma and hit-stop / slow-motion requests.
// Purely visual, so Math.random is fine here. Pools are struct-of-arrays; nothing in here
// allocates per frame.
//
//   const fx = createFx({ sprites, camera, config, onHitStop(s), onSlowMo(scale, seconds), reducedMotion });
//   fx.prewarm();                                      // after every renderer.resize() (sprite reset)
//   fx.consume(world.events); world.events.clear();   // once per rendered frame
//   fx.update(dt);                                     // presentation dt (slow-mo scaled)
//   fx.drawRings / drawBolts / drawBeams / drawParticles / drawNumbers (ctx, view)   // by the renderer
//   fx.setReducedMotion(on)                            // prefers-reduced-motion changed
//
// Stage 2 (ARCHITECTURE.md §13.6): boss arrival (flash, strong short shake, brief slow motion, red
// edge pulse fx.warnA), boss phases, portal open / warn / enter / close, extraction (swirling
// implosion, then a delayed white flash), chest (gold rain with gravity), railgun beams (own pool,
// ~0.18 s), mine arm blips, blasts (singularity: inward swirl, then the explosion) and the
// automatic phoenix revive (fire ring). Swirl particles move on a shrinking spiral around a centre.
//
// Dosing: small hits never shake; hurt = medium shake + 0.05 s hit-stop; elite kill = strong
// shake + 0.04 s hit-stop; bosses stronger. Level-up = ring burst + screen flash.
//
// 2.3 A (DER ABGRUND, CONFIG.abyss.look): a new depth (abyssDepth) starts the fall – fx.abyssFall counts its
// seconds down (the renderer drops „TIEFE n" in with streaks and flashes a new block's colour), with a camera shake
// and a short slow motion; a warden's entrance (abyssGate) puts the lights out (fx.abyssOut) and pulses red where it
// comes in (fx.abyssPulse at abyssPulseX / Y), with a strong shake. Reduced motion: no shake and no slow motion for
// either (the boss's own arrival keeps its reduced dose).
// 2.3 B/C/D: the wage (abyssWage: a gold „+25" over the ship and a gold ring – a warden's wider), an enraged warden
// (wardenRage: red rings where it is, the red edge pulse, a shake – none with reduced motion), a crack tearing open
// (abyssCrack: red splinters along it) and a pact taken (abyssPactTaken: rings in the pact's colour around the ship).
// Stage 4 highlights: evolution = rings in the evolution colour + gold flash + ~0.6 s slow
// motion (the UI adds the „EVOLUTION!" fusion banner); boss arrival, phase change, JÄGER and zone
// boss deaths all slow time briefly; banked credits glint (a boss credit cache rings out).
// Reduced motion (prefers-reduced-motion): camera trauma × 0.25 (shake ∝ trauma², so ~6 %) and
// full-screen flashes × 0.35; hit-stop and slow motion stay (timing, not movement).

import { TAU, easeOutCubic } from '../core/math.js';
import { mixColor } from './sprites.js';

const MAX_PARTICLES = 2000;
const SOFT_PARTICLES = 1400; // above this, bursts are thinned out
const MAX_NUMBERS = 80;
const MAX_RINGS = 64;
const MAX_BOLTS = 24;
const STRIKE_POINTS = 9; // 2.0: points of a lightning bolt from the sky
const STRIKE_HEIGHT = 560; // world units above the strike where the bolt starts (off screen)
const BOLT_POINTS = 32;
const NUMBERS_PER_FRAME = 16;
const SPARKS_PER_FRAME = 140;
const MERGE_SCAN = 24; // newest numbers checked for accumulation
const MERGE_AGE = 0.3; // s – a number accepts further hits while younger than this
const MERGE_DIST2 = 18 * 18; // world units²
const MERGE_POP = 0.12; // s – re-pop of an accumulated number

const P_DOT = 0;
const P_SPARK = 1;
const P_FLASH = 2;
const P_COIN = 3; // falls with GRAVITY (chest gold rain), drawn like a dot
const P_SWIRL = 4; // spirals into (cx, cy): radius shrinks to 0 over its life, drawn like a spark
const GRAVITY = 620; // world units / s²
const MAX_BEAMS = 16;
const BEAM_LIFE = 0.18;
const PHOENIX = '#ff7a3c';

const NUM_NORMAL = 0;
const NUM_CRIT = 1;
const NUM_HEAL = 2;
const NUM_GOLD = 3;
const NUM_LIFE = [0.62, 0.85, 0.95, 0.8];
const NUM_RISE = [26, 34, 30, 26];
const NUM_POP = [1.35, 1.75, 1.4, 1.35];
const PICKUP_NUM_GAP = 16; // world units between the ship's top edge and a '+N' pickup number

const REDUCED_TRAUMA = 0.25;
const REDUCED_FLASH = 0.35;

// Stage 4 highlights (slow motion = [timeScale, seconds]; main.js eases back to 1 and never lets
// a shorter request cut a longer one short). Reduced motion keeps them: timing, not movement.
const EVOLVE_SLOWMO = [0.3, 0.6]; // evolution: a beat to see the weapon transform
const MINI_KILL_SLOWMO = [0.5, 0.45]; // JÄGER down
const PHASE_SLOWMO = [0.6, 0.32]; // a boss changes phase

const noop = () => {};

export function createFx(opts = {}) {
  const sprites = opts.sprites;
  const camera = opts.camera;
  const onHitStop = opts.onHitStop || noop;
  const onSlowMo = opts.onSlowMo || noop;
  const config = opts.config || {};
  const colors = config.colors || {};
  const weapons = config.weapons || {};
  const xpColors = Array.isArray(colors.xp) && colors.xp.length ? colors.xp : ['#4dffb8', '#4db8ff', '#c77dff'];

  const COL = {
    white: '#ffffff',
    danger: colors.danger || '#ff3b5c',
    gold: colors.gold || '#ffd84d',
    heal: colors.heal || '#ff5fa2',
    credit: colors.credit || colors.gold || '#ffd84d',
    xp: xpColors[0],
    magnet: colors.magnet || '#7f9dff',
    level: xpColors[Math.min(2, xpColors.length - 1)] || '#7af7ff',
    player: colors.player || '#00f0ff',
    chain: (weapons.chain && weapons.chain.color) || '#8fd8ff',
    chainEvo: (weapons.chain && weapons.chain.evolution && weapons.chain.evolution.color) || '#d8f4ff',
    wave: (weapons.wave && weapons.wave.color) || '#ff9a3d',
    waveEvo: (weapons.wave && weapons.wave.evolution && weapons.wave.evolution.color) || '#ffd27a',
    accent: '#00f0ff',
    accent2: '#ff2bd6',
    phoenix: PHOENIX,
    rail: (weapons.railgun && weapons.railgun.color) || '#eef3ff',
    railEvo: (weapons.railgun && weapons.railgun.evolution && weapons.railgun.evolution.color) || '#7a8cff',
    mine: (weapons.mines && weapons.mines.color) || '#2bffc6',
    mineEvo: (weapons.mines && weapons.mines.evolution && weapons.mines.evolution.color) || '#7f9dff',
    // 2.0 ION-STURM
    stormBolt: '#cfe2ff',
    stormWarn: '#fff27a',
    mineWarn: '#ff8a2a', // 2.0 PHALANX
    // 2.0 Phase 5 abilities
    abNova: (config.abilities && config.abilities.nova && config.abilities.nova.color) || '#ff3df2',
    abDash: (config.abilities && config.abilities.dash && config.abilities.dash.color) || '#3ef6ff',
    abStorm: (config.abilities && config.abilities.storm && config.abilities.storm.color) || '#9a5cff',
  };
  const shopCfg = config.shop && config.shop.upgrades;
  if (shopCfg && shopCfg.revive && shopCfg.revive.color) COL.phoenix = shopCfg.revive.color;
  const portalCfg = config.portal || {};
  // boss name (event ref) → config entry, for colours when world.bossBar is not set (yet)
  const bossByName = new Map();
  if (config.bosses) {
    for (const key in config.bosses) {
      const b = config.bosses[key];
      if (b && typeof b === 'object' && typeof b.name === 'string') bossByName.set(b.name, b);
    }
  }
  if (Array.isArray(config.zones) && config.zones[0] && config.zones[0].palette) {
    COL.accent = config.zones[0].palette.accent || COL.accent;
    COL.accent2 = config.zones[0].palette.accent2 || COL.accent2;
  }
  COL.crit = mixColor(COL.gold, '#ffffff', 0.15);

  // weapon / evolution id → colour (for 'fire' and 'evolve' refs)
  const weaponColors = new Map();
  for (const id in weapons) {
    const w = weapons[id];
    if (!w) continue;
    if (w.color) weaponColors.set(id, w.color);
    if (w.evolution && w.evolution.id) weaponColors.set(w.evolution.id, w.evolution.color || w.color);
  }

  const numberStyles = [
    { id: 'num-n', px: 13, fill: '#ffffff', stroke: 'rgba(10,4,24,0.92)', outline: 2.4 },
    { id: 'num-c', px: 19, fill: COL.crit, stroke: 'rgba(70,20,0,0.95)', outline: 3 },
    { id: 'num-h', px: 15, fill: COL.heal, stroke: 'rgba(50,0,26,0.92)', outline: 2.6 },
    { id: 'num-g', px: 13, fill: COL.credit, stroke: 'rgba(50,30,0,0.92)', outline: 2.4 },
  ];

  // --- particles (SoA) -------------------------------------------------------------------------
  const px = new Float32Array(MAX_PARTICLES);
  const py = new Float32Array(MAX_PARTICLES);
  const pvx = new Float32Array(MAX_PARTICLES);
  const pvy = new Float32Array(MAX_PARTICLES);
  const plife = new Float32Array(MAX_PARTICLES);
  const pmax = new Float32Array(MAX_PARTICLES);
  const psize = new Float32Array(MAX_PARTICLES);
  const pdrag = new Float32Array(MAX_PARTICLES);
  const palpha = new Float32Array(MAX_PARTICLES);
  const pkind = new Uint8Array(MAX_PARTICLES);
  const pspr = new Array(MAX_PARTICLES).fill(null);
  // P_SWIRL only: spiral centre, start radius, current angle, angular speed (rad/s)
  const pcx = new Float32Array(MAX_PARTICLES);
  const pcy = new Float32Array(MAX_PARTICLES);
  const pr0 = new Float32Array(MAX_PARTICLES);
  const pang = new Float32Array(MAX_PARTICLES);
  const pw = new Float32Array(MAX_PARTICLES);
  let pn = 0;

  // --- damage numbers (ring buffer, oldest overwritten) ----------------------------------------
  const nx = new Float32Array(MAX_NUMBERS);
  const ny = new Float32Array(MAX_NUMBERS);
  const nlife = new Float32Array(MAX_NUMBERS);
  const nmax = new Float32Array(MAX_NUMBERS);
  const nval = new Float32Array(MAX_NUMBERS);
  const nstyle = new Uint8Array(MAX_NUMBERS);
  const nplus = new Uint8Array(MAX_NUMBERS);
  const npop = new Float32Array(MAX_NUMBERS);
  let nCursor = 0;
  let nAlive = 0;

  // --- rings ------------------------------------------------------------------------------------
  const rx = new Float32Array(MAX_RINGS);
  const ry = new Float32Array(MAX_RINGS);
  const rr0 = new Float32Array(MAX_RINGS);
  const rr1 = new Float32Array(MAX_RINGS);
  const rlife = new Float32Array(MAX_RINGS);
  const rmax = new Float32Array(MAX_RINGS);
  const rdelay = new Float32Array(MAX_RINGS);
  const rwidth = new Float32Array(MAX_RINGS);
  const ralive = new Uint8Array(MAX_RINGS);
  const rcolor = new Array(MAX_RINGS).fill('#ffffff');
  let rCursor = 0;
  let rAlive = 0;

  // --- lightning bolts --------------------------------------------------------------------------
  const bpts = new Float32Array(MAX_BOLTS * BOLT_POINTS * 2);
  const bn = new Uint8Array(MAX_BOLTS);
  const blife = new Float32Array(MAX_BOLTS);
  const bmax = new Float32Array(MAX_BOLTS);
  const bwidth = new Float32Array(MAX_BOLTS);
  const balive = new Uint8Array(MAX_BOLTS);
  const bcolor = new Array(MAX_BOLTS).fill('#ffffff');
  let bCursor = 0;
  let bAlive = 0;

  // --- railgun beams ----------------------------------------------------------------------------
  const bmX = new Float32Array(MAX_BEAMS);
  const bmY = new Float32Array(MAX_BEAMS);
  const bmAng = new Float32Array(MAX_BEAMS);
  const bmLen = new Float32Array(MAX_BEAMS);
  const bmWid = new Float32Array(MAX_BEAMS);
  const bmLife = new Float32Array(MAX_BEAMS);
  const bmMax = new Float32Array(MAX_BEAMS);
  const bmAlive = new Uint8Array(MAX_BEAMS);
  const bmColor = new Array(MAX_BEAMS).fill('#ffffff');
  let bmCursor = 0;
  let bmCount = 0;

  // delayed finale (extraction: the white flash comes when the implosion has collapsed)
  let finaleT = 0;
  let finaleX = 0;
  let finaleY = 0;
  let finaleColor = '#ffffff';
  let lastPortalFinal = false;

  let numberBudget = 0;
  let sparkBudget = 0;
  let traumaMul = 1;
  let flashMul = 1;
  let reduced = false; // 2.3 A: the abyss's fall and warden entrance skip their shake and slow motion
  // 2.3 A: the abyss's moments (CONFIG.abyss.look.fall / warden; display only)
  const abyssLook = config.abyss && config.abyss.look && typeof config.abyss.look === 'object' ? config.abyss.look : {};
  const FALL = abyssLook.fall || {};
  const WARDEN = abyssLook.warden || {};
  const FALL_TIME = FALL.time > 0 ? FALL.time : 1.9;
  const FALL_SLOWMO = Array.isArray(FALL.slowMo) && FALL.slowMo.length === 2 ? FALL.slowMo : [0.35, 0.45];
  const OUT_TIME = WARDEN.time > 0 ? WARDEN.time : 1.5;
  const PULSE_TIME = WARDEN.pulse > 0 ? WARDEN.pulse : 1.8;
  // 2.0 Phase 8: quality level (render/quality.js) and the caps that were hit (diagnostics)
  let budget = 1; // share of the particles a burst spawns
  let softCap = SOFT_PARTICLES;
  let hardCap = MAX_PARTICLES;
  let glowMul = 1; // size of the big additive flashes
  const caps = { particlesThinned: 0, particlesDropped: 0, ringsReplaced: 0 };

  const fx = {
    /** Additive full-screen flash (0..1) and its colour; read by the renderer. */
    flashA: 0,
    flashColor: '#ffffff',
    /** Red hurt flash (0..1); read by the renderer. */
    hurtA: 0,
    /** Red edge pulse (boss arrival / phase), 0..1; read by the renderer (vignette). */
    warnA: 0,
    /** 2.3 A: seconds left of the abyss's fall to depth abyssDepth (look.fall.time); read by the renderer. */
    abyssFall: 0,
    abyssDepth: 0,
    /** 2.3 A: seconds left of a warden's lights out (look.warden.time); read by the renderer. */
    abyssOut: 0,
    /** 2.3 A: seconds left of the red pulse at the warden's spot (world units); read by the renderer. */
    abyssPulse: 0,
    abyssPulseX: 0,
    abyssPulseY: 0,
    get particleCount() {
      return pn;
    },
    /** 2.0 Phase 8: caps hit since the last resetCaps() – thinned bursts, dropped particles, rings that replaced a live one. */
    get caps() {
      return caps;
    },
    resetCaps() {
      caps.particlesThinned = 0;
      caps.particlesDropped = 0;
      caps.ringsReplaced = 0;
    },
    /** 2.0 Phase 8: quality parameters (render/quality.js LEVELS): particle budget and flash size. */
    setQuality(q) {
      budget = q && q.particles > 0 ? Math.min(1, q.particles) : 1;
      glowMul = q && q.glow > 0 ? Math.min(1, q.glow) : 1;
      softCap = Math.max(200, Math.round(SOFT_PARTICLES * budget));
      hardCap = Math.max(300, Math.round(MAX_PARTICLES * budget));
    },
    consume,
    update,
    reset,
    prewarm,
    setReducedMotion,
    drawRings,
    drawBolts,
    drawBeams,
    drawParticles,
    drawNumbers,
    burstAt,
  };

  /** prefers-reduced-motion: dose camera shake and full-screen flashes down (see header). */
  function setReducedMotion(on) {
    traumaMul = on ? REDUCED_TRAUMA : 1;
    flashMul = on ? REDUCED_FLASH : 1;
    reduced = !!on;
  }
  setReducedMotion(opts.reducedMotion === true);

  function shake(amount) {
    camera.addTrauma(amount * traumaMul);
  }

  /**
   * Builds the FX sprites of the first seconds (damage-number atlases, burst colours) up front, so
   * the first kill or level-up never builds them mid-frame. Call after every renderer.resize().
   */
  function prewarm() {
    for (let i = 0; i < numberStyles.length; i++) sprites.digits(numberStyles[i]);
    for (let i = 0; i < xpColors.length; i++) sprites.dot(xpColors[i]);
    sprites.dot(COL.white);
    sprites.dot(COL.danger);
    sprites.dot(COL.gold);
    sprites.dot(COL.credit);
    sprites.dot(COL.heal);
    sprites.dot(COL.magnet);
    sprites.dot(COL.level);
    sprites.glow(COL.level);
    // muzzle flashes / chain sparks of every weapon and evolution, soft glows (evolution flash,
    // railgun muzzle, shock waves): the first evolve or railgun shot builds nothing mid-frame
    for (const c of weaponColors.values()) {
      if (typeof c !== 'string') continue;
      sprites.dot(c);
      sprites.glow(c);
    }
    sprites.glow(COL.wave);
    sprites.glow(COL.waveEvo);
    sprites.glow(COL.rail);
    sprites.glow(COL.railEvo);
    // stage 2: portal / boss / chest / phoenix / arsenal colours
    sprites.dot(COL.phoenix);
    sprites.glow(COL.phoenix);
    sprites.glow(COL.gold);
    sprites.glow(COL.white);
    sprites.glow(COL.danger);
    sprites.beam(COL.rail, false);
    sprites.beam(COL.railEvo, false);
    sprites.glow(COL.mine);
    sprites.glow(COL.mineEvo);
    if (Array.isArray(config.zones)) {
      for (let i = 0; i < config.zones.length; i++) {
        const pal = config.zones[i] && config.zones[i].palette;
        if (!pal) continue;
        if (pal.accent) {
          sprites.dot(pal.accent);
          sprites.glow(pal.accent);
        }
        if (pal.accent2) sprites.dot(pal.accent2);
      }
    }
    for (const b of bossByName.values()) {
      if (b.color) {
        sprites.dot(b.color);
        sprites.glow(b.color);
      }
      if (b.accent) {
        sprites.dot(b.accent);
        sprites.glow(b.accent);
      }
    }
  }

  // ---------------------------------------------------------------------------------------------
  // spawning

  function particle(x, y, vx, vy, life, size, drag, kind, spr, alpha) {
    if (pn >= hardCap) {
      caps.particlesDropped++;
      return;
    }
    const i = pn++;
    px[i] = x;
    py[i] = y;
    pvx[i] = vx;
    pvy[i] = vy;
    plife[i] = life;
    pmax[i] = life;
    psize[i] = size;
    pdrag[i] = drag;
    pkind[i] = kind;
    pspr[i] = spr;
    palpha[i] = alpha;
  }

  function burst(x, y, count, color, spMin, spMax, lifeMin, lifeMax, sizeMin, sizeMax, sparkRatio) {
    let n = budget < 1 ? Math.max(1, Math.round(count * budget)) : count;
    if (pn > softCap) {
      n = Math.ceil(n * 0.35);
      caps.particlesThinned++;
    }
    const spr = sprites.dot(color);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU;
      const sp = spMin + Math.random() * (spMax - spMin);
      const spark = Math.random() < sparkRatio;
      particle(
        x,
        y,
        Math.cos(a) * sp,
        Math.sin(a) * sp,
        lifeMin + Math.random() * (lifeMax - lifeMin),
        sizeMin + Math.random() * (sizeMax - sizeMin),
        spark ? 4.5 : 3.2,
        spark ? P_SPARK : P_DOT,
        spr,
        1,
      );
    }
  }

  /** Public helper (main/renderer): generic burst in world units. */
  function burstAt(x, y, count, color, speed = 220, size = 6) {
    burst(x, y, count, color, speed * 0.3, speed, 0.25, 0.6, size * 0.5, size, 0.4);
  }

  /**
   * `count` particles on a ring of radius ~R around (x, y) that spiral into the centre within
   * ~`time` s, turning at `spin` rad/s (sign = direction). Drawn as streaks.
   */
  function swirl(x, y, count, R, time, color, size, spin) {
    let n = budget < 1 ? Math.max(1, Math.round(count * budget)) : count;
    if (pn > softCap) {
      n = Math.ceil(n * 0.35);
      caps.particlesThinned++;
    }
    const spr = sprites.dot(color);
    for (let i = 0; i < n; i++) {
      if (pn >= MAX_PARTICLES) return;
      const a = Math.random() * TAU;
      const r = R * (0.65 + Math.random() * 0.35);
      const j = pn;
      particle(x + Math.cos(a) * r, y + Math.sin(a) * r, 0, 0, time * (0.7 + Math.random() * 0.3), size * (0.6 + Math.random() * 0.5), 0, P_SWIRL, spr, 1);
      pcx[j] = x;
      pcy[j] = y;
      pr0[j] = r;
      pang[j] = a;
      pw[j] = spin * (0.75 + Math.random() * 0.5);
    }
  }

  /** Coins thrown up from (x, y) that fall back down (gold rain). */
  function coinRain(x, y, count, color) {
    let n = budget < 1 ? Math.max(1, Math.round(count * budget)) : count;
    if (pn > softCap) {
      n = Math.ceil(n * 0.35);
      caps.particlesThinned++;
    }
    const spr = sprites.dot(color);
    for (let i = 0; i < n; i++) {
      particle(
        x + (Math.random() - 0.5) * 18,
        y + (Math.random() - 0.5) * 10,
        (Math.random() - 0.5) * 300,
        -200 - Math.random() * 300,
        0.8 + Math.random() * 0.55,
        4 + Math.random() * 3.5,
        1.2,
        P_COIN,
        spr,
        1,
      );
    }
  }

  function flashAt(x, y, color, size, life, alpha, soft) {
    particle(x, y, 0, 0, life, size * glowMul, 0, P_FLASH, soft ? sprites.glow(color) : sprites.dot(color), alpha);
  }

  function addNumber(x, y, value, style, plus) {
    if (!(value > 0)) return;
    // Accumulate: a hit close to a young number of the same style adds to it (repeated hits on
    // one enemy read as one growing number instead of a pile). Only the newest few are checked.
    for (let k = 1; k <= MERGE_SCAN; k++) {
      const j = (nCursor - k + MAX_NUMBERS) % MAX_NUMBERS;
      if (nlife[j] <= 0 || nstyle[j] !== style) continue;
      if (nmax[j] - nlife[j] > MERGE_AGE) continue;
      const dx = nx[j] - x;
      const dy = ny[j] - y;
      if (dx * dx + dy * dy > MERGE_DIST2) continue;
      nval[j] += value;
      if (nlife[j] < nmax[j] * 0.55) nlife[j] = nmax[j] * 0.55; // stay a little longer
      npop[j] = MERGE_POP; // pop again without jumping back down
      return;
    }
    const i = nCursor;
    nCursor = (nCursor + 1) % MAX_NUMBERS;
    if (nlife[i] <= 0) nAlive++;
    nx[i] = x;
    ny[i] = y;
    nval[i] = value;
    nstyle[i] = style;
    nplus[i] = plus ? 1 : 0;
    npop[i] = 0;
    nlife[i] = NUM_LIFE[style];
    nmax[i] = NUM_LIFE[style];
  }

  function addRing(x, y, r0, r1, life, width, color, delay) {
    let i = -1;
    for (let k = 0; k < MAX_RINGS; k++) {
      const j = (rCursor + k) % MAX_RINGS;
      if (!ralive[j]) {
        i = j;
        break;
      }
    }
    if (i === -1) {
      i = rCursor;
      caps.ringsReplaced++;
    } else rAlive++;
    rCursor = (i + 1) % MAX_RINGS;
    rx[i] = x;
    ry[i] = y;
    rr0[i] = r0;
    rr1[i] = r1;
    rlife[i] = life;
    rmax[i] = life;
    rdelay[i] = delay;
    rwidth[i] = width;
    rcolor[i] = color;
    ralive[i] = 1;
  }

  function addBolt(pts, color, life, width) {
    const count = Math.min(BOLT_POINTS, pts.length >> 1);
    if (count < 2) return;
    let i = -1;
    for (let k = 0; k < MAX_BOLTS; k++) {
      const j = (bCursor + k) % MAX_BOLTS;
      if (!balive[j]) {
        i = j;
        break;
      }
    }
    if (i === -1) i = bCursor;
    else bAlive++;
    bCursor = (i + 1) % MAX_BOLTS;
    const base = i * BOLT_POINTS * 2;
    for (let k = 0; k < count * 2; k++) bpts[base + k] = +pts[k] || 0;
    bn[i] = count;
    blife[i] = life;
    bmax[i] = life;
    bwidth[i] = width;
    bcolor[i] = color;
    balive[i] = 1;
  }

  function screenFlash(color, alpha) {
    const a = alpha * flashMul;
    if (a > fx.flashA) {
      fx.flashA = a > 1 ? 1 : a;
      fx.flashColor = color;
    }
  }

  // '+N' of a collected credit / heal: pickups are collected on the ship, so the number starts
  // above it (slightly to the side; close ones still merge) instead of covering the player.
  function pickupNumber(e, style, world) {
    const p = world && world.player;
    if (p && p.alive !== false && Number.isFinite(p.x) && Number.isFinite(p.y)) {
      const r = p.r > 0 ? p.r : 13;
      addNumber(p.x + (Math.random() - 0.5) * 16, p.y - r - PICKUP_NUM_GAP, e.v, style, true);
    } else {
      addNumber(e.x, e.y - 20, e.v, style, true);
    }
  }

  function weaponColor(id) {
    return (typeof id === 'string' && weaponColors.get(id)) || '#bff8ff';
  }

  // ---------------------------------------------------------------------------------------------
  // event handlers

  function onHit(e) {
    const crit = (e.a & 1) === 1;
    if (crit || numberBudget > 0) {
      numberBudget--;
      addNumber(e.x + (Math.random() - 0.5) * 12, e.y - 8, e.v, crit ? NUM_CRIT : NUM_NORMAL, false);
    }
    if (sparkBudget <= 0) return;
    const color = typeof e.ref === 'string' ? e.ref : COL.white;
    const spr = sprites.dot(color);
    const n = crit ? 6 : 2;
    sparkBudget -= n;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU;
      const sp = 90 + Math.random() * (crit ? 220 : 150);
      particle(e.x, e.y, Math.cos(a) * sp, Math.sin(a) * sp, 0.1 + Math.random() * 0.16, 3 + Math.random() * 2, 6, P_SPARK, spr, 1);
    }
    if (crit) flashAt(e.x, e.y, COL.white, 22, 0.1, 0.9, false);
  }

  function onKill(e) {
    const r = e.v > 0 ? e.v : 10;
    const flags = e.a | 0;
    const color = typeof e.ref === 'string' ? e.ref : COL.danger;
    const elite = (flags & 1) !== 0;
    const mini = (flags & 2) !== 0;
    const zone = (flags & 4) !== 0;

    let n = 8 + Math.min(16, r * 0.5);
    if (elite) n *= 2.4;
    if (mini) n = 70;
    if (zone) n = 130;
    burst(e.x, e.y, n, color, 50, 200 + r * 4, 0.25, 0.65, 3, 6 + r * 0.16, 0.35);
    flashAt(e.x, e.y, COL.white, r * 3.2, 0.13, 0.8, false);
    addRing(e.x, e.y, r * 0.6, r * 2.6, 0.28, 3, color, 0);

    if (elite) {
      burst(e.x, e.y, 16, COL.gold, 120, 340, 0.3, 0.7, 3, 6, 0.7);
      addRing(e.x, e.y, r, r * 4.6, 0.45, 4, COL.gold, 0.04);
      shake(0.42);
      onHitStop(0.04);
    }
    if (mini) {
      addRing(e.x, e.y, r, r * 6, 0.6, 6, color, 0.05);
      addRing(e.x, e.y, r, r * 4, 0.5, 3, COL.white, 0.12);
      flashAt(e.x, e.y, color, r * 8, 0.35, 0.5, true);
      screenFlash(color, 0.35);
      shake(0.7);
      onHitStop(0.08);
      onSlowMo(MINI_KILL_SLOWMO[0], MINI_KILL_SLOWMO[1]);
    }
    if (zone) {
      addRing(e.x, e.y, r, r * 8, 0.8, 8, color, 0);
      addRing(e.x, e.y, r, r * 6, 0.7, 4, COL.white, 0.1);
      addRing(e.x, e.y, r, r * 10, 1, 3, COL.gold, 0.2);
      burst(e.x, e.y, 40, COL.white, 200, 600, 0.5, 1.1, 4, 9, 0.6);
      flashAt(e.x, e.y, color, r * 12, 0.6, 0.6, true);
      screenFlash(COL.white, 0.7);
      shake(1);
      onHitStop(0.12);
      onSlowMo(0.35, 0.9);
    }
  }

  function onHurt(e) {
    const dmg = e.v > 0 ? e.v : 10;
    fx.hurtA = Math.min(1, fx.hurtA + 0.55 + Math.min(0.35, dmg * 0.012));
    shake(0.3 + Math.min(0.2, dmg * 0.006));
    onHitStop(0.05);
    burst(e.x, e.y, 10, COL.danger, 80, 220, 0.2, 0.42, 3, 6, 0.6);
  }

  function onHeal(e, world) {
    pickupNumber(e, NUM_HEAL, world);
    const spr = sprites.dot(COL.heal);
    for (let i = 0; i < 8; i++) {
      particle(
        e.x + (Math.random() - 0.5) * 24,
        e.y + (Math.random() - 0.5) * 16,
        (Math.random() - 0.5) * 30,
        -50 - Math.random() * 70,
        0.4 + Math.random() * 0.35,
        4 + Math.random() * 3,
        1.5,
        P_DOT,
        spr,
        1,
      );
    }
  }

  function onLevelUp(e) {
    addRing(e.x, e.y, 10, 170, 0.55, 6, COL.level, 0);
    addRing(e.x, e.y, 10, 120, 0.5, 4, COL.gold, 0.08);
    addRing(e.x, e.y, 10, 240, 0.75, 3, COL.level, 0.16);
    burst(e.x, e.y, 34, COL.level, 120, 420, 0.4, 0.9, 3, 7, 0.5);
    burst(e.x, e.y, 14, COL.gold, 80, 300, 0.4, 0.8, 3, 6, 0.6);
    flashAt(e.x, e.y, COL.level, 150, 0.4, 0.9, true);
    screenFlash(COL.level, 0.55);
    shake(0.15);
  }

  function onChain(e) {
    const pts = e.ref;
    if (!pts || !(pts.length >= 4)) return;
    const evolved = (e.a & 1) === 1;
    const color = evolved ? COL.chainEvo : COL.chain;
    addBolt(pts, color, evolved ? 0.2 : 0.15, evolved ? 1.45 : 1);
    const spr = sprites.dot(color);
    const count = Math.min(BOLT_POINTS, pts.length >> 1);
    for (let k = 1; k < count; k++) {
      const x = +pts[k * 2] || 0;
      const y = +pts[k * 2 + 1] || 0;
      flashAt(x, y, color, 24, 0.12, 0.9, false);
      if (sparkBudget > 0) {
        sparkBudget -= 3;
        for (let i = 0; i < 3; i++) {
          const a = Math.random() * TAU;
          const sp = 100 + Math.random() * 160;
          particle(x, y, Math.cos(a) * sp, Math.sin(a) * sp, 0.12 + Math.random() * 0.12, 3, 6, P_SPARK, spr, 1);
        }
      }
    }
  }

  function onWave(e) {
    const R = e.v > 0 ? e.v : 80;
    const evolved = (e.a & 1) === 1;
    const color = evolved ? COL.waveEvo : COL.wave;
    addRing(e.x, e.y, R * 0.15, R, evolved ? 0.42 : 0.34, evolved ? 9 : 7, color, 0);
    if (evolved) addRing(e.x, e.y, R * 0.1, R * 0.82, 0.38, 4, COL.white, 0.06);
    flashAt(e.x, e.y, color, R * 2.1, 0.2, 0.35, true);
  }

  function onEvolve(e) {
    // ref = base weapon id: celebrate in the evolution's colour
    const w = typeof e.ref === 'string' ? weapons[e.ref] : null;
    const color = (w && w.evolution && w.evolution.color) || weaponColor(e.ref);
    addRing(e.x, e.y, 10, 200, 0.6, 7, color, 0);
    addRing(e.x, e.y, 10, 150, 0.55, 4, COL.gold, 0.08);
    addRing(e.x, e.y, 10, 280, 0.8, 3, COL.white, 0.18);
    burst(e.x, e.y, 50, color, 120, 460, 0.5, 1, 3, 8, 0.5);
    burst(e.x, e.y, 20, COL.gold, 100, 360, 0.5, 0.9, 3, 6, 0.6);
    flashAt(e.x, e.y, color, 180, 0.5, 0.9, true);
    flashAt(e.x, e.y, COL.gold, 110, 0.35, 0.8, true);
    screenFlash(color, 0.7);
    shake(0.35);
    onSlowMo(EVOLVE_SLOWMO[0], EVOLVE_SLOWMO[1]);
  }

  function onDeath(e, world) {
    const color = (world && world.player && world.player.color) || COL.player;
    burst(e.x, e.y, 90, color, 80, 520, 0.6, 1.4, 4, 10, 0.45);
    burst(e.x, e.y, 40, COL.white, 120, 600, 0.4, 1, 3, 7, 0.6);
    burst(e.x, e.y, 30, COL.danger, 60, 380, 0.5, 1.2, 4, 9, 0.4);
    addRing(e.x, e.y, 8, 180, 0.7, 7, color, 0);
    addRing(e.x, e.y, 8, 260, 0.9, 4, COL.white, 0.1);
    addRing(e.x, e.y, 8, 340, 1.1, 3, COL.danger, 0.22);
    flashAt(e.x, e.y, color, 220, 0.6, 1, true);
    screenFlash(COL.white, 0.75);
    fx.hurtA = 1;
    shake(0.9);
    onHitStop(0.06);
  }

  function onRevive(e, world) {
    const color = (world && world.player && world.player.color) || COL.player;
    addRing(e.x, e.y, 10, 220, 0.6, 6, color, 0);
    addRing(e.x, e.y, 10, 160, 0.5, 4, COL.white, 0.08);
    burst(e.x, e.y, 40, color, 100, 380, 0.4, 0.9, 3, 7, 0.5);
    flashAt(e.x, e.y, color, 160, 0.4, 0.8, true);
    screenFlash(COL.white, 0.5);
  }

  // --- stage 2 handlers ---------------------------------------------------------------------------

  function zonePalette(world) {
    const z = world && world.zone;
    return (z && z.palette) || null;
  }

  // Colour pairs are looked up from cached arrays (no allocation per event).
  const goldPair = [COL.gold, COL.white];
  const zonePair = [COL.accent, COL.accent2];
  function portalColors(world, final) {
    if (final) return goldPair;
    const pal = zonePalette(world);
    zonePair[0] = (pal && pal.accent) || COL.accent;
    zonePair[1] = (pal && pal.accent2) || COL.accent2;
    return zonePair;
  }

  const bossPair = [COL.danger, COL.gold];
  function bossColors(e, world) {
    const bb = world && world.bossBar;
    let cfg = null;
    if (bb && bb.color && (typeof e.ref !== 'string' || bb.name === e.ref)) cfg = bb;
    else if (typeof e.ref === 'string') cfg = bossByName.get(e.ref) || null;
    if (!cfg && bb && bb.color) cfg = bb;
    bossPair[0] = (cfg && cfg.color) || COL.danger;
    bossPair[1] = (cfg && cfg.accent) || COL.gold;
    return bossPair;
  }

  function onSpawnBoss(e, world) {
    const zone = e.a === 2;
    const c = bossColors(e, world);
    addRing(e.x, e.y, 24, zone ? 380 : 270, zone ? 0.9 : 0.75, 8, c[0], 0);
    addRing(e.x, e.y, 24, zone ? 280 : 200, 0.65, 3, c[1], 0.1);
    burst(e.x, e.y, zone ? 64 : 40, c[0], 80, 440, 0.4, 1, 4, 9, 0.5);
    flashAt(e.x, e.y, c[0], zone ? 320 : 230, 0.6, 0.7, true);
    screenFlash(c[0], zone ? 0.62 : 0.45);
    fx.warnA = 1;
    shake(zone ? 0.85 : 0.68); // strong, but trauma decays within ~0.5 s
    onHitStop(0.05);
    onSlowMo(zone ? 0.3 : 0.4, zone ? 0.6 : 0.45);
  }

  function onBossPhase(e, world) {
    const c = bossColors(e, world);
    addRing(e.x, e.y, 30, 240, 0.6, 7, c[1], 0);
    addRing(e.x, e.y, 30, 170, 0.5, 4, COL.white, 0.06);
    addRing(e.x, e.y, 30, 320, 0.8, 3, c[0], 0.14);
    burst(e.x, e.y, 46, c[1], 100, 460, 0.4, 0.9, 4, 8, 0.6);
    burst(e.x, e.y, 20, COL.white, 140, 420, 0.3, 0.7, 3, 6, 0.7);
    flashAt(e.x, e.y, c[1], 240, 0.45, 0.8, true);
    screenFlash(c[1], 0.32);
    if (fx.warnA < 0.65) fx.warnA = 0.65;
    shake(0.5);
    onHitStop(0.07);
    onSlowMo(PHASE_SLOWMO[0], PHASE_SLOWMO[1]);
  }

  function portalRadius(world) {
    const pt = world && world.portal;
    return pt && pt.r > 0 ? pt.r : portalCfg.radius > 0 ? portalCfg.radius : 30;
  }

  function onPortalOpen(e, world) {
    const final = e.a === 1;
    lastPortalFinal = final;
    const c = portalColors(world, final);
    const r = portalRadius(world);
    addRing(e.x, e.y, 6, r * 4.4, 0.7, 6, c[0], 0);
    addRing(e.x, e.y, 6, r * 3, 0.55, 3, c[1], 0.08);
    swirl(e.x, e.y, final ? 44 : 30, r * 3.6, 0.6, c[0], 6, 3.2);
    swirl(e.x, e.y, final ? 18 : 10, r * 3, 0.55, c[1], 5, 3.6);
    flashAt(e.x, e.y, c[0], r * 6, 0.45, 0.7, true);
    flashAt(e.x, e.y, COL.white, r * 2.4, 0.16, 0.9, false);
    if (final) {
      burst(e.x, e.y, 30, COL.gold, 120, 420, 0.5, 1.1, 4, 8, 0.6);
      screenFlash(COL.gold, 0.35);
      shake(0.25);
    } else {
      shake(0.1);
    }
  }

  function onPortalWarn(e, world) {
    const r = portalRadius(world);
    addRing(e.x, e.y, r * 0.9, r * 2.3, 0.5, 4, COL.danger, 0);
    addRing(e.x, e.y, r * 0.9, r * 1.8, 0.45, 2, COL.white, 0.1);
  }

  function onPortalEnter(e, world) {
    const final = world && world.portal ? !!world.portal.final : lastPortalFinal;
    const c = portalColors(world, final);
    const r = portalRadius(world);
    addRing(e.x, e.y, r * 3.2, r * 0.4, 0.34, 6, c[0], 0);
    addRing(e.x, e.y, r * 2.2, r * 0.3, 0.3, 3, COL.white, 0.05);
    swirl(e.x, e.y, 26, r * 3, 0.36, c[0], 5, 5);
    flashAt(e.x, e.y, c[0], r * 4, 0.3, 0.7, true);
    flashAt(e.x, e.y, COL.white, r * 1.6, 0.18, 0.8, false);
    screenFlash(c[0], 0.3);
    shake(0.18);
  }

  function onPortalClose(e, world) {
    const r = portalRadius(world);
    const c = portalColors(world, lastPortalFinal);
    if (e.a === 1) {
      // WEITERKÄMPFEN: the portal snaps shut and the push wave clears the area
      const push = portalCfg.pushRadius > 0 ? portalCfg.pushRadius : 170;
      addRing(e.x, e.y, r * 0.5, push, 0.45, 8, c[0], 0);
      addRing(e.x, e.y, r * 0.5, push * 0.8, 0.4, 3, COL.white, 0.05);
      burst(e.x, e.y, 30, c[0], 160, 520, 0.3, 0.7, 3, 7, 0.6);
      flashAt(e.x, e.y, c[0], r * 5, 0.3, 0.6, true);
      shake(0.3);
    } else if (e.a !== 2) {
      // expired: the swirl collapses
      addRing(e.x, e.y, r * 1.9, 3, 0.4, 5, c[0], 0);
      swirl(e.x, e.y, 20, r * 2, 0.4, c[0], 4, 4);
      flashAt(e.x, e.y, c[1], r * 2.6, 0.3, 0.5, true);
    }
  }

  function onExtract(e, world) {
    const c = portalColors(world, world && world.portal ? !!world.portal.final : lastPortalFinal);
    addRing(e.x, e.y, 230, 6, 0.42, 8, c[0], 0);
    addRing(e.x, e.y, 160, 4, 0.36, 4, COL.white, 0.06);
    addRing(e.x, e.y, 300, 8, 0.48, 3, c[1], 0.02);
    swirl(e.x, e.y, 60, 210, 0.42, c[0], 6, 4.2);
    swirl(e.x, e.y, 26, 170, 0.4, COL.white, 4, 4.8);
    swirl(e.x, e.y, 18, 150, 0.38, COL.gold, 4, 3.8);
    flashAt(e.x, e.y, c[0], 220, 0.5, 0.8, true);
    shake(0.22);
    finaleT = 0.4;
    finaleX = e.x;
    finaleY = e.y;
    finaleColor = c[0];
  }

  function finale() {
    screenFlash(COL.white, 1);
    addRing(finaleX, finaleY, 4, 260, 0.6, 9, COL.white, 0);
    addRing(finaleX, finaleY, 4, 200, 0.5, 4, finaleColor, 0.05);
    burst(finaleX, finaleY, 50, COL.white, 160, 620, 0.4, 0.9, 3, 8, 0.6);
    burst(finaleX, finaleY, 30, finaleColor, 120, 520, 0.4, 1, 3, 8, 0.5);
    flashAt(finaleX, finaleY, COL.white, 300, 0.5, 1, true);
    shake(0.3);
  }

  function onChest(e) {
    coinRain(e.x, e.y, 40, COL.gold);
    addRing(e.x, e.y, 8, 150, 0.55, 6, COL.gold, 0);
    addRing(e.x, e.y, 8, 100, 0.45, 3, COL.white, 0.06);
    burst(e.x, e.y, 22, COL.gold, 100, 360, 0.4, 0.9, 3, 7, 0.6);
    flashAt(e.x, e.y, COL.gold, 180, 0.45, 0.85, true);
    addNumber(e.x, e.y - 22, e.v, NUM_GOLD, true);
    screenFlash(COL.gold, 0.32);
    shake(0.22);
  }

  function addBeam(x, y, ang, len, wid, color) {
    let i = -1;
    for (let k = 0; k < MAX_BEAMS; k++) {
      const j = (bmCursor + k) % MAX_BEAMS;
      if (!bmAlive[j]) {
        i = j;
        break;
      }
    }
    if (i === -1) i = bmCursor;
    else bmCount++;
    bmCursor = (i + 1) % MAX_BEAMS;
    bmX[i] = x;
    bmY[i] = y;
    bmAng[i] = ang;
    bmLen[i] = len;
    bmWid[i] = wid;
    bmLife[i] = BEAM_LIFE;
    bmMax[i] = BEAM_LIFE;
    bmColor[i] = color;
    bmAlive[i] = 1;
  }

  function onBeam(e) {
    const evolved = (e.a & 1) === 1;
    const color = evolved ? COL.railEvo : COL.rail;
    const len = e.v > 0 ? e.v : 400;
    const ang = Number.isFinite(e.b) ? e.b : 0;
    const wid = typeof e.ref === 'number' && e.ref > 0 ? e.ref : 9;
    addBeam(e.x, e.y, ang, len, wid, color);
    flashAt(e.x, e.y, color, 30 + wid * 1.5, 0.12, 0.95, false);
    flashAt(e.x, e.y, color, 60 + wid * 3, 0.16, 0.5, true);
    if (sparkBudget <= 0) return;
    const c = Math.cos(ang);
    const s = Math.sin(ang);
    const spr = sprites.dot(evolved ? color : COL.white);
    const n = evolved ? 12 : 8;
    sparkBudget -= n;
    for (let i = 0; i < n; i++) {
      const d = len * (0.08 + Math.random() * 0.92);
      const side = Math.random() < 0.5 ? -1 : 1;
      const sp = 80 + Math.random() * 200;
      const along = (Math.random() - 0.3) * 120;
      particle(e.x + c * d, e.y + s * d, -s * side * sp + c * along, c * side * sp + s * along, 0.12 + Math.random() * 0.16, 3 + Math.random() * 2, 5, P_SPARK, spr, 1);
    }
  }

  function onMine(e) {
    const color = (e.a & 1) === 1 ? COL.mineEvo : COL.mine;
    addRing(e.x, e.y, 2, 15, 0.24, 2, color, 0);
    flashAt(e.x, e.y, color, 18, 0.12, 0.8, false);
  }

  function onBlast(e) {
    const R = e.v > 0 ? e.v : 64;
    const evolved = (e.a & 1) === 1;
    const color = evolved ? COL.mineEvo : COL.mine;
    if (evolved) {
      // singularity: the pull collapses inwards, then the bigger explosion follows
      swirl(e.x, e.y, 30, R * 1.7, 0.2, color, 5, -7);
      addRing(e.x, e.y, R * 1.8, R * 0.2, 0.18, 5, color, 0);
      addRing(e.x, e.y, R * 0.2, R * 1.15, 0.38, 9, color, 0.15);
      addRing(e.x, e.y, R * 0.15, R * 0.85, 0.3, 4, COL.white, 0.19);
      burst(e.x, e.y, 26, color, 120, 420, 0.3, 0.7, 4, 8, 0.5);
      flashAt(e.x, e.y, color, R * 2.6, 0.32, 0.7, true);
      flashAt(e.x, e.y, COL.white, R, 0.12, 0.9, false);
      shake(0.14);
    } else {
      addRing(e.x, e.y, R * 0.2, R, 0.3, 6, color, 0);
      addRing(e.x, e.y, R * 0.1, R * 0.75, 0.25, 3, COL.white, 0.04);
      burst(e.x, e.y, 16, color, 80, 320, 0.25, 0.55, 3, 7, 0.5);
      flashAt(e.x, e.y, color, R * 2.2, 0.2, 0.55, true);
      flashAt(e.x, e.y, COL.white, R * 0.8, 0.08, 0.9, false);
      shake(0.06);
    }
  }

  // 2.0 ION-STURM: a lightning strike (e.v = radius, e.a = 1 when it hit the player). A jagged bolt
  // from far above the screen, a white flash, a ring of sparks; the camera only shakes for strikes
  // near the ship.
  const strikePts = new Array(STRIKE_POINTS * 2).fill(0);
  function boltFromSky(x, y, sway, width, life, color) {
    const top = y - STRIKE_HEIGHT;
    let ox = (Math.random() - 0.5) * sway;
    for (let i = 0; i < STRIKE_POINTS; i++) {
      const f = i / (STRIKE_POINTS - 1);
      const jag = i === 0 || i === STRIKE_POINTS - 1 ? 0 : (Math.random() - 0.5) * 34 * (1 - f * 0.6);
      strikePts[i * 2] = x + ox * (1 - f) + jag;
      strikePts[i * 2 + 1] = top + (y - top) * f;
    }
    addBolt(strikePts, color, life, width);
  }

  function onStrike(e, world) {
    const R = e.v > 0 ? e.v : 44;
    boltFromSky(e.x, e.y, 120, 4, 0.2, COL.stormBolt);
    boltFromSky(e.x, e.y, 60, 2, 0.14, COL.white);
    flashAt(e.x, e.y, COL.white, R * 2.4, 0.18, 0.95, true);
    flashAt(e.x, e.y, COL.stormBolt, R * 3.4, 0.3, 0.5, true);
    addRing(e.x, e.y, R * 0.25, R * 1.25, 0.3, 5, COL.stormWarn, 0);
    addRing(e.x, e.y, R * 0.15, R * 0.9, 0.22, 3, COL.white, 0.03);
    burst(e.x, e.y, 14, COL.stormWarn, 90, 360, 0.2, 0.5, 3, 6, 0.7);
    const p = world && world.player;
    if (p) {
      const dx = p.x - e.x;
      const dy = p.y - e.y;
      const d2 = dx * dx + dy * dy;
      if (d2 < 260 * 260) shake(e.a === 1 ? 0.3 : 0.1 + 0.08 * (1 - Math.sqrt(d2) / 260));
      if (e.a === 1) screenFlash(COL.stormBolt, 0.35);
    }
  }

  /** 2.0 Phase 5: an ability fires (e.a = 1 NEON NOVA, 2 PHANTOM DASH, 3 VOID STORM; e.v = radius / distance). */
  function onAbility(e) {
    const R = e.v > 0 ? e.v : 150;
    if (e.a === 1) {
      addRing(e.x, e.y, 10, R, 0.42, 10, COL.abNova, 0);
      addRing(e.x, e.y, 10, R * 0.8, 0.34, 5, COL.white, 0.05);
      addRing(e.x, e.y, R * 0.2, R * 1.15, 0.55, 3, COL.abNova, 0.1);
      burst(e.x, e.y, 34, COL.abNova, 160, 520, 0.3, 0.7, 4, 8, 0.6);
      flashAt(e.x, e.y, COL.abNova, R * 2.2, 0.3, 0.8, true);
      screenFlash(COL.abNova, 0.35);
      shake(0.3);
      onHitStop(0.05);
    } else if (e.a === 2) {
      burst(e.x, e.y, 16, COL.abDash, 120, 380, 0.2, 0.45, 3, 6, 0.8);
      addRing(e.x, e.y, 6, 60, 0.25, 4, COL.abDash, 0);
      flashAt(e.x, e.y, COL.white, 50, 0.1, 0.9, false);
      shake(0.08);
    } else if (e.a === 3) {
      swirl(e.x, e.y, 40, R, 0.7, COL.abStorm, 6, 5);
      addRing(e.x, e.y, R * 1.1, R * 0.15, 0.6, 8, COL.abStorm, 0);
      flashAt(e.x, e.y, COL.abStorm, R * 2, 0.4, 0.6, true);
      screenFlash(COL.abStorm, 0.3);
      shake(0.22);
    }
  }

  /** 2.0 QA: the master effects – NOVA's Nachbeben, DASH's Phantomschlag, STORM's Kollaps. */
  function onAbilityMaster(e) {
    const R = e.v > 0 ? e.v : 120;
    if (e.a === 1) {
      addRing(e.x, e.y, R * 0.3, R, 0.38, 6, COL.abNova, 0);
      addRing(e.x, e.y, R * 0.2, R * 0.85, 0.3, 3, COL.white, 0.04);
      burst(e.x, e.y, 18, COL.abNova, 120, 380, 0.25, 0.55, 3, 6, 0.6);
      shake(0.14);
    } else if (e.a === 2) {
      addRing(e.x, e.y, 6, R, 0.26, 5, COL.abDash, 0);
      burst(e.x, e.y, 14, COL.abDash, 120, 360, 0.18, 0.4, 3, 6, 0.8);
      flashAt(e.x, e.y, COL.abDash, R * 1.6, 0.14, 0.8, true);
      shake(0.1);
    } else if (e.a === 3) {
      addRing(e.x, e.y, R * 1.25, 8, 0.28, 7, COL.abStorm, 0); // the vortex falls in …
      addRing(e.x, e.y, 10, R * 1.2, 0.45, 5, COL.white, 0.26); // … and bursts
      burst(e.x, e.y, 30, COL.abStorm, 160, 520, 0.3, 0.7, 4, 8, 0.6);
      flashAt(e.x, e.y, COL.abStorm, R * 2, 0.3, 0.7, true);
      screenFlash(COL.abStorm, 0.2);
      shake(0.24);
      onHitStop(0.04);
    }
  }

  /** 2.0 PHALANX mine goes off: an orange blast (no bolt), shake when it hit the player. */
  function onBossMine(e, world) {
    const R = e.v > 0 ? e.v : 34;
    addRing(e.x, e.y, R * 0.2, R * 1.2, 0.3, 6, COL.mineWarn, 0);
    burst(e.x, e.y, 14, COL.mineWarn, 80, 320, 0.25, 0.55, 3, 7, 0.5);
    flashAt(e.x, e.y, COL.mineWarn, R * 2.4, 0.22, 0.6, true);
    flashAt(e.x, e.y, COL.white, R * 0.8, 0.08, 0.9, false);
    if (e.a === 1) shake(0.22);
    else if (world && world.player && Math.hypot(world.player.x - e.x, world.player.y - e.y) < 200) shake(0.06);
  }

  function onPhoenix(e) {
    const c = COL.phoenix;
    addRing(e.x, e.y, 10, 240, 0.7, 9, c, 0);
    addRing(e.x, e.y, 10, 180, 0.6, 5, COL.gold, 0.06);
    addRing(e.x, e.y, 10, 300, 0.85, 3, COL.danger, 0.14);
    const s1 = sprites.dot(c);
    const s2 = sprites.dot(COL.gold);
    const n = pn > SOFT_PARTICLES ? 18 : 54;
    for (let i = 0; i < n; i++) {
      // flames rise from a ring around the ship
      const a = Math.random() * TAU;
      const r = 18 + Math.random() * 40;
      particle(
        e.x + Math.cos(a) * r,
        e.y + Math.sin(a) * r * 0.6,
        Math.cos(a) * (40 + Math.random() * 80),
        -120 - Math.random() * 260,
        0.5 + Math.random() * 0.55,
        5 + Math.random() * 5,
        1.6,
        i % 3 === 0 ? P_SPARK : P_DOT,
        i % 2 === 0 ? s1 : s2,
        1,
      );
    }
    flashAt(e.x, e.y, c, 260, 0.55, 0.9, true);
    screenFlash(c, 0.6);
    shake(0.35);
    onHitStop(0.06);
  }

  /** Consumes one frame's events (the caller clears the queue afterwards). */
  function consume(events, world) {
    if (!events || !events.items) return;
    const items = events.items;
    const n = events.count;
    numberBudget = NUMBERS_PER_FRAME;
    sparkBudget = SPARKS_PER_FRAME;
    // 2.3 A: the abyss's moments of this frame – the deepest new depth and the last warden gate, in their order
    let fallTo = 0;
    let fallAt = -1;
    let gateAt = -1;
    let gateX = 0;
    let gateY = 0;
    for (let i = 0; i < n; i++) {
      const e = items[i];
      switch (e.type) {
        case 'hit':
          onHit(e);
          break;
        case 'abyssDepth':
          if ((e.a | 0) > fallTo) fallTo = e.a | 0;
          fallAt = i;
          break;
        case 'abyssGate':
          gateAt = i;
          gateX = e.x;
          gateY = e.y;
          break;
        case 'kill':
          onKill(e);
          break;
        case 'hurt':
          onHurt(e);
          break;
        case 'xp':
          if (sparkBudget > 0) {
            sparkBudget -= 2;
            burst(e.x, e.y, 2, xpColors[e.a >= 0 && e.a < xpColors.length ? e.a | 0 : 0], 40, 110, 0.15, 0.3, 3, 5, 0.5);
          }
          break;
        case 'magnet':
          addRing(e.x, e.y, 8, 260, 0.55, 5, COL.magnet, 0);
          addRing(e.x, e.y, 8, 180, 0.45, 3, COL.white, 0.06);
          burst(e.x, e.y, 18, COL.magnet, 80, 300, 0.3, 0.7, 3, 6, 0.5);
          screenFlash(COL.magnet, 0.3);
          break;
        // 2.3 B/C/D: DER ABGRUND – its wage, an enraged warden, a crack, a pact
        case 'abyssWage':
          onAbyssWage(e, world);
          break;
        case 'wardenRage':
          onWardenRage(e);
          break;
        case 'abyssCrack':
          if (sparkBudget > 0) {
            sparkBudget -= 8;
            burst(e.x, e.y, 8, COL.danger, 40, 160, 0.2, 0.45, 2, 4, 0.7);
          }
          break;
        case 'abyssPactTaken':
          if (e.b === 1) onPactTaken(e, world);
          break;
        case 'credit':
          pickupNumber(e, NUM_GOLD, world);
          burst(e.x, e.y, 5, COL.credit, 50, 150, 0.2, 0.4, 3, 5, 0.5);
          // the coin glints as it is banked; a boss credit cache (a = 1) rings out
          flashAt(e.x, e.y, COL.white, 14, 0.1, 0.85, false);
          if (e.a === 1) {
            addRing(e.x, e.y, 6, 70, 0.4, 4, COL.credit, 0);
            burst(e.x, e.y, 14, COL.credit, 90, 280, 0.35, 0.7, 3, 6, 0.6);
            flashAt(e.x, e.y, COL.credit, 90, 0.3, 0.7, true);
          }
          break;
        case 'heal':
          onHeal(e, world);
          break;
        case 'levelup':
          onLevelUp(e);
          break;
        case 'fire':
          flashAt(e.x, e.y, weaponColor(e.ref), 16, 0.07, 0.75, false);
          break;
        case 'chain':
          onChain(e);
          break;
        case 'wave':
          onWave(e);
          break;
        case 'enemyFire':
          flashAt(e.x, e.y, COL.danger, 16, 0.09, 0.85, false);
          break;
        case 'evolve':
          onEvolve(e);
          break;
        case 'death':
          onDeath(e, world);
          break;
        case 'revive':
          if (e.a === 1) onPhoenix(e);
          else onRevive(e, world);
          break;
        case 'spawnBoss':
          onSpawnBoss(e, world);
          break;
        case 'bossPhase':
          onBossPhase(e, world);
          break;
        case 'portalOpen':
          onPortalOpen(e, world);
          break;
        case 'portalWarn':
          onPortalWarn(e, world);
          break;
        case 'portalEnter':
          onPortalEnter(e, world);
          break;
        case 'portalClose':
          onPortalClose(e, world);
          break;
        case 'extract':
          onExtract(e, world);
          break;
        case 'chest':
          onChest(e);
          break;
        case 'beam':
          onBeam(e);
          break;
        case 'mine':
          onMine(e);
          break;
        case 'blast':
          onBlast(e);
          break;
        case 'strike':
          onStrike(e, world);
          break;
        case 'bossMine':
          onBossMine(e, world);
          break;
        case 'ability':
          onAbility(e);
          break;
        case 'voidTick':
          // 2.0 VOID STORM tick: a pulse through the vortex
          addRing(e.x, e.y, (e.v || 230) * 0.95, (e.v || 230) * 0.35, 0.3, 4, COL.abStorm, 0);
          swirl(e.x, e.y, 10, (e.v || 230) * 0.9, 0.4, COL.abStorm, 5, 6);
          break;
        case 'dashHit':
          burst(e.x, e.y, 5, COL.abDash, 80, 220, 0.12, 0.3, 2, 4, 0.8);
          break;
        case 'abilityMaster':
          onAbilityMaster(e);
          break;
        case 'block':
          // 2.0 PHALANX shield: a spark burst where the hit glanced off
          burst(e.x, e.y, 6, COL.white, 80, 240, 0.12, 0.28, 2, 4, 0.8);
          flashAt(e.x, e.y, COL.white, 26, 0.08, 0.8, false);
          break;
        default:
          break;
      }
    }
    // after the loop: the warden's lights out also swallow its boss flash (spawnBoss comes right after abyssGate)
    if (fallAt >= 0 && fallTo >= 1) onAbyssFall(fallTo);
    if (gateAt > fallAt) onAbyssGate(gateX, gateY);
  }

  /** 2.3 C: the abyss's wage was banked (e.a credits; e.b 1: a warden's) – a gold „+n" over the ship and a ring. */
  function onAbyssWage(e, world) {
    const v = e.a | 0;
    if (!(v > 0)) return;
    const p = world && world.player;
    const ok = p && p.alive !== false && Number.isFinite(p.x) && Number.isFinite(p.y);
    const x = ok ? p.x : e.x;
    const y = ok ? p.y : e.y;
    const r = ok && p.r > 0 ? p.r : 13;
    addNumber(x, y - r - PICKUP_NUM_GAP, v, NUM_GOLD, true);
    addRing(x, y, r, e.b === 1 ? 120 : 64, e.b === 1 ? 0.6 : 0.4, e.b === 1 ? 5 : 3, COL.credit, 0);
    flashAt(x, y, COL.credit, e.b === 1 ? 90 : 46, 0.22, 0.6, true);
  }

  /** 2.3 B: a warden enrages at (e.x, e.y) – red rings out of it, the red edge pulse and a shake (not reduced). */
  function onWardenRage(e) {
    addRing(e.x, e.y, 40, 240, 0.7, 6, COL.danger, 0);
    addRing(e.x, e.y, 30, 180, 0.7, 4, COL.danger, 0.25);
    flashAt(e.x, e.y, COL.danger, 160, 0.4, 0.8, true);
    burst(e.x, e.y, 20, COL.danger, 120, 360, 0.3, 0.7, 3, 6, 0.6);
    fx.warnA = 1;
    if (!reduced) shake(0.5);
  }

  /** 2.3 D: a pact was taken (e.ref its id) – rings in its colour (CONFIG.abyss.pacts) close in on the ship. */
  function onPactTaken(e, world) {
    const pacts = config.abyss && config.abyss.pacts;
    const def = pacts && typeof e.ref === 'string' && Object.prototype.hasOwnProperty.call(pacts, e.ref) ? pacts[e.ref] : null;
    const color = def && typeof def.color === 'string' ? def.color : COL.danger;
    const p = world && world.player;
    const x = p && Number.isFinite(p.x) ? p.x : e.x;
    const y = p && Number.isFinite(p.y) ? p.y : e.y;
    addRing(x, y, 200, 20, 0.6, 5, color, 0);
    addRing(x, y, 150, 16, 0.6, 3, color, 0.15);
    flashAt(x, y, color, 120, 0.35, 0.7, true);
  }

  /** 2.3 A: a new depth – the fall (the renderer draws it from fx.abyssFall); a warden's lights out end with it. */
  function onAbyssFall(depth) {
    fx.abyssFall = FALL_TIME;
    fx.abyssDepth = depth;
    fx.abyssOut = 0;
    fx.abyssPulse = 0;
    if (reduced) return;
    if (FALL.shake > 0) shake(FALL.shake);
    onSlowMo(FALL_SLOWMO[0], FALL_SLOWMO[1]);
  }

  /** 2.3 A: a warden comes in at (x, y) – the lights go out, a red pulse where it comes from, a strong shake. */
  function onAbyssGate(x, y) {
    fx.abyssOut = OUT_TIME;
    fx.abyssPulse = PULSE_TIME;
    fx.abyssPulseX = x;
    fx.abyssPulseY = y;
    fx.flashA = 0; // its arrival's white flash would light the dark up
    fx.warnA = 1;
    addRing(x, y, 30, 260, 0.9, 6, COL.danger, 0);
    addRing(x, y, 20, 200, 0.9, 4, COL.danger, 0.45);
    addRing(x, y, 10, 150, 0.9, 3, COL.danger, 0.9);
    if (!reduced && WARDEN.shake > 0) shake(WARDEN.shake);
  }

  // ---------------------------------------------------------------------------------------------
  // update

  function update(dt) {
    if (!(dt > 0)) return;

    let i = 0;
    while (i < pn) {
      const l = plife[i] - dt;
      if (l <= 0) {
        const j = --pn;
        if (i !== j) {
          px[i] = px[j];
          py[i] = py[j];
          pvx[i] = pvx[j];
          pvy[i] = pvy[j];
          plife[i] = plife[j];
          pmax[i] = pmax[j];
          psize[i] = psize[j];
          pdrag[i] = pdrag[j];
          palpha[i] = palpha[j];
          pkind[i] = pkind[j];
          pspr[i] = pspr[j];
          pcx[i] = pcx[j];
          pcy[i] = pcy[j];
          pr0[i] = pr0[j];
          pang[i] = pang[j];
          pw[i] = pw[j];
        }
        pspr[j] = null;
        continue;
      }
      plife[i] = l;
      const kind = pkind[i];
      if (kind === P_SWIRL) {
        // spiral: radius shrinks linearly to the centre; the velocity is kept for the streak
        const a = pang[i] + pw[i] * dt;
        const r = pr0[i] * (l / pmax[i]);
        const nx2 = pcx[i] + Math.cos(a) * r;
        const ny2 = pcy[i] + Math.sin(a) * r;
        pvx[i] = (nx2 - px[i]) / dt;
        pvy[i] = (ny2 - py[i]) / dt;
        px[i] = nx2;
        py[i] = ny2;
        pang[i] = a;
        i++;
        continue;
      }
      const d = 1 - pdrag[i] * dt;
      const k = d > 0 ? d : 0;
      pvx[i] *= k;
      pvy[i] *= k;
      if (kind === P_COIN) pvy[i] += GRAVITY * dt;
      px[i] += pvx[i] * dt;
      py[i] += pvy[i] * dt;
      i++;
    }

    if (nAlive > 0) {
      let alive = 0;
      for (let j = 0; j < MAX_NUMBERS; j++) {
        if (nlife[j] <= 0) continue;
        nlife[j] -= dt;
        if (npop[j] > 0) npop[j] -= dt;
        if (nlife[j] > 0) alive++;
      }
      nAlive = alive;
    }

    if (rAlive > 0) {
      let alive = 0;
      for (let j = 0; j < MAX_RINGS; j++) {
        if (!ralive[j]) continue;
        if (rdelay[j] > 0) {
          rdelay[j] -= dt;
          alive++;
          continue;
        }
        rlife[j] -= dt;
        if (rlife[j] <= 0) ralive[j] = 0;
        else alive++;
      }
      rAlive = alive;
    }

    if (bAlive > 0) {
      let alive = 0;
      for (let j = 0; j < MAX_BOLTS; j++) {
        if (!balive[j]) continue;
        blife[j] -= dt;
        if (blife[j] <= 0) balive[j] = 0;
        else alive++;
      }
      bAlive = alive;
    }

    if (bmCount > 0) {
      let alive = 0;
      for (let j = 0; j < MAX_BEAMS; j++) {
        if (!bmAlive[j]) continue;
        bmLife[j] -= dt;
        if (bmLife[j] <= 0) bmAlive[j] = 0;
        else alive++;
      }
      bmCount = alive;
    }

    if (finaleT > 0) {
      finaleT -= dt;
      if (finaleT <= 0) {
        finaleT = 0;
        finale();
      }
    }

    if (fx.flashA > 0) {
      fx.flashA -= dt * 2.4;
      if (fx.flashA < 0) fx.flashA = 0;
    }
    if (fx.warnA > 0) {
      fx.warnA -= dt * 1.4;
      if (fx.warnA < 0) fx.warnA = 0;
    }
    if (fx.hurtA > 0) {
      fx.hurtA -= dt * 2.6;
      if (fx.hurtA < 0) fx.hurtA = 0;
    }
    // 2.3 A: the abyss's moments run on presentation time (they stand while the game is paused)
    if (fx.abyssFall > 0) fx.abyssFall = fx.abyssFall > dt ? fx.abyssFall - dt : 0;
    if (fx.abyssOut > 0) fx.abyssOut = fx.abyssOut > dt ? fx.abyssOut - dt : 0;
    if (fx.abyssPulse > 0) fx.abyssPulse = fx.abyssPulse > dt ? fx.abyssPulse - dt : 0;
  }

  function reset() {
    for (let i = 0; i < pn; i++) pspr[i] = null;
    pn = 0;
    nlife.fill(0);
    nAlive = 0;
    ralive.fill(0);
    rAlive = 0;
    balive.fill(0);
    bAlive = 0;
    bmAlive.fill(0);
    bmCount = 0;
    finaleT = 0;
    lastPortalFinal = false;
    fx.flashA = 0;
    fx.hurtA = 0;
    fx.warnA = 0;
    fx.abyssFall = 0;
    fx.abyssDepth = 0;
    fx.abyssOut = 0;
    fx.abyssPulse = 0;
  }

  // ---------------------------------------------------------------------------------------------
  // drawing (view = { S, ox, oy, W, H, dpr, zoom } from the renderer; device px)

  function drawRings(ctx, v) {
    if (rAlive === 0) return;
    const S = v.S;
    const ox = v.ox;
    const oy = v.oy;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < MAX_RINGS; i++) {
      if (!ralive[i] || rdelay[i] > 0) continue;
      const t = 1 - rlife[i] / rmax[i];
      const r = (rr0[i] + (rr1[i] - rr0[i]) * easeOutCubic(t)) * S;
      if (r < 1) continue;
      const sx = rx[i] * S + ox;
      const sy = ry[i] * S + oy;
      if (sx + r < 0 || sx - r > v.W || sy + r < 0 || sy - r > v.H) continue;
      const a = 1 - t;
      let lw = rwidth[i] * S * (1 - t * 0.65);
      if (lw < v.dpr) lw = v.dpr;
      ctx.strokeStyle = rcolor[i];
      ctx.beginPath();
      ctx.arc(sx, sy, r, 0, TAU);
      ctx.globalAlpha = a * 0.3;
      ctx.lineWidth = lw * 2.6;
      ctx.stroke();
      ctx.globalAlpha = a;
      ctx.lineWidth = lw * 0.7;
      ctx.stroke();
    }
  }

  function drawBolts(ctx, v) {
    if (bAlive === 0) return;
    const S = v.S;
    const ox = v.ox;
    const oy = v.oy;
    const dpr = v.dpr;
    const jitter = 7 * S;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    for (let b = 0; b < MAX_BOLTS; b++) {
      if (!balive[b]) continue;
      const t = blife[b] / bmax[b];
      const base = b * BOLT_POINTS * 2;
      const n = bn[b];
      let x0 = bpts[base] * S + ox;
      let y0 = bpts[base + 1] * S + oy;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      for (let k = 1; k < n; k++) {
        const x1 = bpts[base + k * 2] * S + ox;
        const y1 = bpts[base + k * 2 + 1] * S + oy;
        const dx = x1 - x0;
        const dy = y1 - y0;
        const len = Math.sqrt(dx * dx + dy * dy);
        if (len > 1) {
          const nxp = -dy / len;
          const nyp = dx / len;
          let sub = (len / (16 * dpr)) | 0;
          if (sub < 2) sub = 2;
          else if (sub > 9) sub = 9;
          for (let s = 1; s < sub; s++) {
            const f = s / sub;
            const off = (Math.random() * 2 - 1) * jitter * Math.sin(f * Math.PI);
            ctx.lineTo(x0 + dx * f + nxp * off, y0 + dy * f + nyp * off);
          }
        }
        ctx.lineTo(x1, y1);
        x0 = x1;
        y0 = y1;
      }
      const flicker = 0.55 + Math.random() * 0.45;
      const w = bwidth[b];
      ctx.strokeStyle = bcolor[b];
      ctx.globalAlpha = flicker * 0.45 * t;
      ctx.lineWidth = 7 * dpr * w;
      ctx.stroke();
      ctx.strokeStyle = '#ffffff';
      ctx.globalAlpha = flicker * (0.4 + 0.6 * t);
      ctx.lineWidth = 1.8 * dpr * w;
      ctx.stroke();
    }
  }

  /** Railgun beams: wide colour glow + bright core along the beam, fading over BEAM_LIFE. */
  function drawBeams(ctx, v) {
    if (bmCount === 0) return;
    const S = v.S;
    const ox = v.ox;
    const oy = v.oy;
    const minW = 2 * v.dpr;
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < MAX_BEAMS; i++) {
      if (!bmAlive[i]) continue;
      const t = bmLife[i] / bmMax[i]; // 1 → 0
      const spr = sprites.beam(bmColor[i], false);
      const c = Math.cos(bmAng[i]);
      const s = Math.sin(bmAng[i]);
      const sx = bmX[i] * S + ox;
      const sy = bmY[i] * S + oy;
      const lx = (bmLen[i] * S) / spr.w;
      let w = (bmWid[i] * S * (2.6 + 1.4 * (1 - t))) / spr.h;
      ctx.globalAlpha = 0.6 * t;
      ctx.setTransform(c * lx, s * lx, -s * w, c * w, sx, sy);
      ctx.drawImage(spr.img, spr.sx, spr.sy, spr.w, spr.h, -spr.ax, -spr.ay, spr.w, spr.h);
      let core = bmWid[i] * S * (0.5 + 0.7 * t);
      if (core < minW) core = minW;
      w = core / spr.h;
      ctx.globalAlpha = t > 0.5 ? 1 : t * 2;
      ctx.setTransform(c * lx, s * lx, -s * w, c * w, sx, sy);
      ctx.drawImage(spr.img, spr.sx, spr.sy, spr.w, spr.h, -spr.ax, -spr.ay, spr.w, spr.h);
    }
  }

  function drawParticles(ctx, v) {
    if (pn === 0) return;
    const S = v.S;
    const ox = v.ox;
    const oy = v.oy;
    const W = v.W;
    const H = v.H;
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < pn; i++) {
      const sx = px[i] * S + ox;
      const sy = py[i] * S + oy;
      const size = psize[i] * S;
      if (sx < -size || sx > W + size || sy < -size || sy > H + size) continue;
      const t = plife[i] / pmax[i]; // 1 → 0
      const spr = pspr[i];
      const kind = pkind[i];
      if (kind === P_FLASH) {
        const s = size * (1.15 - 0.4 * t);
        ctx.globalAlpha = t * palpha[i];
        ctx.setTransform(s, 0, 0, s, sx, sy);
      } else if (kind === P_SPARK || kind === P_SWIRL) {
        const vx = pvx[i];
        const vy = pvy[i];
        const sp = Math.sqrt(vx * vx + vy * vy) + 0.001;
        const len = size * (1.2 + sp * 0.014);
        const wid = size * (0.35 + 0.35 * t);
        const c = vx / sp;
        const s = vy / sp;
        ctx.globalAlpha = (t < 0.6 ? t / 0.6 : 1) * palpha[i];
        ctx.setTransform(c * len, s * len, -s * wid, c * wid, sx, sy);
      } else {
        const s = size * (0.3 + 0.7 * t);
        ctx.globalAlpha = (t < 0.5 ? t * 2 : 1) * palpha[i];
        ctx.setTransform(s, 0, 0, s, sx, sy);
      }
      ctx.drawImage(spr.img, spr.sx, spr.sy, spr.w, spr.h, -0.5, -0.5, 1, 1);
    }
  }

  function drawNumbers(ctx, v) {
    if (nAlive === 0) return;
    const S = v.S;
    const ox = v.ox;
    const oy = v.oy;
    const zoom = v.zoom;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    const a0 = sprites.digits(numberStyles[0]);
    const a1 = sprites.digits(numberStyles[1]);
    const a2 = sprites.digits(numberStyles[2]);
    const a3 = sprites.digits(numberStyles[3]);
    for (let i = 0; i < MAX_NUMBERS; i++) {
      const life = nlife[i];
      if (life <= 0) continue;
      const style = nstyle[i];
      const t = 1 - life / nmax[i]; // 0 → 1
      const sx = nx[i] * S + ox;
      const sy = (ny[i] - NUM_RISE[style] * easeOutCubic(t)) * S + oy;
      if (sx < -60 || sx > v.W + 60 || sy < -60 || sy > v.H + 60) continue;
      let popF = t < 0.14 ? 1 - t / 0.14 : 0;
      const re = npop[i] > 0 ? (npop[i] / MERGE_POP) * 0.7 : 0;
      if (re > popF) popF = re;
      const pop = 1 + (NUM_POP[style] - 1) * popF;
      ctx.globalAlpha = t > 0.65 ? 1 - (t - 0.65) / 0.35 : 1;
      const atlas = style === NUM_NORMAL ? a0 : style === NUM_CRIT ? a1 : style === NUM_HEAL ? a2 : a3;
      sprites.drawNumber(ctx, atlas, nval[i], sx, sy, pop * zoom, nplus[i] === 1);
    }
  }

  return fx;
}
