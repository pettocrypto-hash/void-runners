// Weapons: Plasma-Bolzen (bolt), Drohnen-Orbit (orbit), Blitzkette (chain), Schockwelle (pulse) and
// the arsenal weapons Railgun (beam) and Minenleger (mine), plus their evolutions. Parameters come
// from CONFIG.weapons (base + level deltas + evolution deltas, recomputed only on build changes);
// player stats multiply at fire time.
import { CONFIG } from '../config.js';
import { TAU, wrapAngle } from '../core/math.js';
import { damageEnemy, lastHit } from './combat.js';
import { spawnBullet, detonateMine } from './projectiles.js';
import { clearEnemyBullets } from './enemies.js';

const MAX_ORBS = 12;
const MAX_TARGETS = 16;
const MAX_BEAMS = 7;
const MAX_MINES_PER_DROP = 6;
const BEAM_CANDIDATES = 8; // nearest visible enemies whose direction is scored for the railgun
const MAX_BEAM_HITS = 64;
const beamE = new Array(MAX_BEAM_HITS).fill(null); // enemies on the current beam, sorted by distance
const beamT = new Float64Array(MAX_BEAM_HITS);
const MAX_INTRUDERS = 24;
const DRONE_SNAP_ANGLE = 0.5; // rad: a drone this close (in angle) to an intruder dives in
const DRONE_SNAP_SPEED = 520; // radial speed of the dive (units/s)
const FIRE_EVENT_GAP = 0.12; // s, throttles 'fire' events per weapon (sound)

const near = [];
const tgt = new Array(MAX_TARGETS).fill(null);
const tgtD = new Float64Array(MAX_TARGETS);
const intrA = new Float64Array(MAX_INTRUDERS);
const intrD = new Float64Array(MAX_INTRUDERS);

// Chain scratch: ids already struck in the current cast + pooled polyline arrays for 'chain' events.
const chainHit = new Float64Array(96);
let chainHitN = 0;
const POLY_RING = 96;
const polys = [];
for (let i = 0; i < POLY_RING; i++) polys.push([]);
let polyIdx = 0;

// Auto-aim box: weapons only pick targets the player can see, i.e. inside world.view (centred on
// the player) shrunk by CONFIG.targeting.viewInset. Refreshed once per step by setAimBox().
// Daily challenge (stage 3): the fixed CONFIG.targeting.dailyView replaces world.view, so a daily
// seed plus the same inputs give the same run on every screen (fair leaderboard).
let aimX = 0;
let aimY = 0;
let aimHX = Infinity;
let aimHY = Infinity;
// Bosses count as this much nearer for auto-aim (CONFIG.targeting.bossBias, squared for d²): the
// guns visibly work on the boss without ignoring fodder right next to the player.
let bossBias2 = 1;

function setAimBox(world) {
  const t = CONFIG.targeting;
  const inset = t ? t.viewInset : null;
  const bb = t && typeof t.bossBias === 'number' ? t.bossBias : 1;
  bossBias2 = bb * bb;
  aimX = world.player.x;
  aimY = world.player.y;
  if (typeof inset !== 'number') {
    aimHX = Infinity;
    aimHY = Infinity;
    return;
  }
  if ((world.daily || world.weekly) && t.dailyView) {
    // the fixed daily box, turned with the run's frame in landscape (world.frame.aimW × aimH); 2.2 C: the weekly
    // challenge has a board of its own as well, so it aims the same on every screen
    aimHX = world.frame.aimW * 0.5 - inset;
    aimHY = world.frame.aimH * 0.5 - inset;
    return;
  }
  const v = world.view;
  aimHX = v.w * 0.5 - inset;
  aimHY = v.h * 0.5 - inset;
}

function inAim(o) {
  const dx = o.x - aimX;
  const dy = o.y - aimY;
  return dx < aimHX && dx > -aimHX && dy < aimHY && dy > -aimHY;
}

const aliveFilter = (o) => o.alive;
const aimFilter = (o) => o.alive && inAim(o);
const chainFilter = (o) => {
  if (!o.alive) return false;
  for (let k = 0; k < chainHitN; k++) if (chainHit[k] === o.id) return false;
  return true;
};
const chainAimFilter = (o) => inAim(o) && chainFilter(o);

function takePoly() {
  const a = polys[polyIdx];
  polyIdx = (polyIdx + 1) % POLY_RING;
  a.length = 0;
  return a;
}

function markChainHit(e) {
  if (chainHitN < chainHit.length) chainHit[chainHitN++] = e.id;
}

export function createWeapon(id) {
  const cfg = CONFIG.weapons[id];
  const w = {
    id,
    level: 1,
    evolved: false,
    kind: cfg.kind,
    cd: 0.25, // first activation shortly after acquiring
    color: cfg.color,
    p: {},
    orbs: [],
    angle: 0,
    burstLeft: 0,
    burstT: 0,
    needleT: 0,
    needleIdx: 0,
    pulseLeft: 0,
    pulseT: 0,
    arcsLeft: 0,
    fireT: 0,
    mines: 0, // live mines of this weapon (Minenleger)
    damage: 0, // total damage dealt this run (results screen / balancing)
  };
  refreshWeapon(w);
  return w;
}

/** Recomputes w.p from base + level deltas (+ evolution) and the display colour. */
export function refreshWeapon(w) {
  const cfg = CONFIG.weapons[w.id];
  const p = w.p;
  const base = cfg.base;
  for (const k in base) p[k] = base[k];
  for (let i = 1; i < w.level && i < cfg.levels.length; i++) {
    const add = cfg.levels[i].add;
    if (add) for (const k in add) p[k] += add[k];
  }
  if (w.evolved && cfg.evolution) {
    const add = cfg.evolution.add;
    if (add) for (const k in add) p[k] += add[k];
  }
  w.color = w.evolved && cfg.evolution ? cfg.evolution.color : cfg.color;
  if (w.kind === 'orbit') syncOrbs(w, Math.min(MAX_ORBS, p.count));
}

function syncOrbs(w, n) {
  while (w.orbs.length < n) w.orbs.push({ x: 0, y: 0, r: 0, rad: 0 });
  if (w.orbs.length > n) w.orbs.length = n;
}

/** Fills tgt[0..n) with the n nearest live, visible enemies within range (sorted). Returns the count. */
function findTargets(world, x, y, range, n) {
  if (n > MAX_TARGETS) n = MAX_TARGETS;
  const nn = world.grid.queryInto(x, y, range, near);
  const r2 = range * range;
  let found = 0;
  for (let j = 0; j < nn; j++) {
    const e = near[j];
    if (!e.alive || !inAim(e)) continue;
    const dx = e.x - x;
    const dy = e.y - y;
    let d2 = dx * dx + dy * dy;
    if (d2 > r2) continue;
    if (e.boss > 0) d2 *= bossBias2;
    if (found === n && d2 >= tgtD[found - 1]) continue;
    let k = found < n ? found++ : found - 1;
    while (k > 0 && tgtD[k - 1] > d2) {
      tgtD[k] = tgtD[k - 1];
      tgt[k] = tgt[k - 1];
      k--;
    }
    tgtD[k] = d2;
    tgt[k] = e;
  }
  for (let k = found; k < MAX_TARGETS && tgt[k] !== null; k++) tgt[k] = null;
  return found;
}

function emitFire(world, w, x, y) {
  if (w.fireT > 0) return;
  w.fireT = FIRE_EVENT_GAP;
  world.events.emit('fire', x, y, 0, 0, 0, w.id);
}

// --- Plasma-Bolzen -----------------------------------------------------------------------

function fireBolt(world, w, e, offset) {
  const pl = world.player;
  const s = world.stats;
  const p = w.p;
  const speed = p.speed * s.projSpeed;
  const dx0 = e.x - pl.x;
  const dy0 = e.y - pl.y;
  const tf = Math.sqrt(dx0 * dx0 + dy0 * dy0) / speed;
  const tx = e.x + e.vx * tf * 0.7;
  const ty = e.y + e.vy * tf * 0.7;
  const a = Math.atan2(ty - pl.y, tx - pl.x) + offset;
  const ca = Math.cos(a);
  const sa = Math.sin(a);
  const size = p.size * (1 + (s.area - 1) * 0.5);
  spawnBullet(
    world,
    pl.x + ca * pl.r * 0.6,
    pl.y + sa * pl.r * 0.6,
    ca * speed,
    sa * speed,
    size,
    w.color,
    'bolt',
    p.life * s.duration,
    p.dmg * s.damage,
    p.pierce,
    p.kb,
    w,
  );
}

function plasmaSalvo(world, w) {
  const p = w.p;
  const s = world.stats;
  const count = Math.min(MAX_TARGETS, p.count + s.amount);
  const range = p.range * (1 + (s.duration - 1) * 0.5);
  const n = findTargets(world, world.player.x, world.player.y, range, count);
  if (n === 0) return false;
  for (let k = 0; k < count; k++) {
    if (k < n) fireBolt(world, w, tgt[k], 0);
    else {
      const extra = k - n + 1;
      const side = extra & 1 ? 1 : -1;
      fireBolt(world, w, tgt[k % n], side * p.spread * Math.ceil(extra / 2));
    }
  }
  emitFire(world, w, world.player.x, world.player.y);
  return true;
}

function updatePlasma(world, w, dt) {
  const p = w.p;
  if (w.burstLeft > 0) {
    w.burstT -= dt;
    if (w.burstT <= 0) {
      w.burstLeft--;
      w.burstT = p.burstGap;
      plasmaSalvo(world, w);
    }
  }
  w.cd -= dt;
  if (w.cd > 0) return;
  if (!plasmaSalvo(world, w)) {
    w.cd = 0; // hold fire until something is in range
    return;
  }
  w.cd = nextWait(w.cd, p.cd * world.stats.cooldown);
  w.burstLeft = p.burst - 1;
  w.burstT = p.burstGap;
}

// --- Drohnen-Orbit -----------------------------------------------------------------------

function updateDrones(world, w, dt) {
  const p = w.p;
  const s = world.stats;
  const pl = world.player;
  const grid = world.grid;
  const n = Math.min(MAX_ORBS, p.count + s.amount);
  if (w.orbs.length !== n) syncOrbs(w, n);
  // 2.0.1 (Befund B, user decision 03.12.2026): the purchased Kühlsystem speeds up the orbit – a drone rams
  // an enemy once per pass, so more passes are its fire rate (before, NOVA got nothing from it for her
  // start weapon). Only the meta's cooldown (droneCooldown): the drones were balanced without a runner's
  // own cooldown and the in-run Übertakter, and with them the orbit made max-meta runs outlive 20:00.
  const metaCd = droneCooldown(world);
  w.angle += (p.speed / metaCd) * dt;
  if (w.angle > TAU) w.angle -= TAU;
  let R = p.radius * s.area;
  if (p.pulse > 0) R *= 1 + p.pulse * Math.sin(world.time * p.pulseSpeed);
  const orbR = p.size * (1 + (s.area - 1) * 0.5);
  const dmg = p.dmg * s.damage;

  // Intruders: enemies that slipped inside the ring. A drone sweeping past one dives in to swat it.
  let ni = 0;
  const nIn = grid.queryInto(pl.x, pl.y, R, near);
  const inner = R - orbR;
  for (let j = 0; j < nIn && ni < MAX_INTRUDERS; j++) {
    const e = near[j];
    if (!e.alive) continue;
    const dx = e.x - pl.x;
    const dy = e.y - pl.y;
    const d2 = dx * dx + dy * dy;
    if (d2 >= inner * inner) continue;
    intrA[ni] = Math.atan2(dy, dx);
    intrD[ni] = Math.sqrt(d2);
    ni++;
  }
  const snap = DRONE_SNAP_SPEED * dt;
  const minRad = pl.r + orbR * 0.5;

  for (let i = 0; i < n; i++) {
    const a = w.angle + (i * TAU) / n;
    const o = w.orbs[i];
    let target = R;
    for (let k = 0; k < ni; k++) {
      if (intrD[k] < target && Math.abs(wrapAngle(a - intrA[k])) < DRONE_SNAP_ANGLE) target = intrD[k] < minRad ? minRad : intrD[k];
    }
    if (o.rad <= 0) o.rad = R;
    const diff = target - o.rad;
    o.rad += diff > snap ? snap : diff < -snap ? -snap : diff;
    o.x = pl.x + Math.cos(a) * o.rad;
    o.y = pl.y + Math.sin(a) * o.rad;
    o.r = orbR;
    const nn = grid.queryInto(o.x, o.y, orbR, near);
    for (let j = 0; j < nn; j++) {
      const e = near[j];
      if (!e.alive || e.droneCd > 0) continue;
      const dx = e.x - o.x;
      const dy = e.y - o.y;
      const rr = e.r + orbR;
      if (dx * dx + dy * dy >= rr * rr) continue;
      // 2.0.1 (Befund B): the per-enemy wait shortens with the purchased Kühlsystem too (before: a fixed 0.4 s)
      e.droneCd = nextWait(e.droneCd, p.hitCd * metaCd);
      damageEnemy(world, e, dmg, e.x - pl.x, e.y - pl.y, p.kb, w);
    }
  }
  if (p.needleCd > 0 && n > 0) {
    w.needleT -= dt;
    if (w.needleT <= 0) {
      w.needleT = nextWait(w.needleT, (p.needleCd * s.cooldown) / n);
      const o = w.orbs[w.needleIdx % n];
      w.needleIdx = (w.needleIdx + 1) % n;
      const e = grid.nearest(o.x, o.y, p.needleRange * (1 + (s.duration - 1) * 0.5), aimFilter);
      if (e !== null) {
        const a = Math.atan2(e.y - o.y, e.x - o.x);
        const sp = p.needleSpeed * s.projSpeed;
        spawnBullet(
          world,
          o.x,
          o.y,
          Math.cos(a) * sp,
          Math.sin(a) * sp,
          p.needleSize * (1 + (s.area - 1) * 0.5),
          w.color,
          'needle',
          0.6 * s.duration,
          p.needleDmg * s.damage,
          p.needlePierce,
          30,
          w,
        );
        emitFire(world, w, o.x, o.y);
      }
    }
  }
}

// --- Blitzkette ------------------------------------------------------------------------------

function strikeChain(world, w, e, dmg, fromX, fromY, jr) {
  damageEnemy(world, e, dmg, e.x - fromX, e.y - fromY, w.p.kb, w);
  if (lastHit.crit && w.arcsLeft > 0) {
    // Gewitter-Netz: critical hits spawn an extra arc to a nearby enemy
    const t = world.grid.nearest(e.x, e.y, jr, chainFilter);
    if (t !== null) {
      w.arcsLeft--;
      markChainHit(t);
      const poly = takePoly();
      poly.push(e.x, e.y, t.x, t.y);
      damageEnemy(world, t, dmg * 0.6, t.x - e.x, t.y - e.y, w.p.kb, w);
      world.events.emit('chain', e.x, e.y, 0, 1, 0, poly);
    }
  }
}

function chainWalk(world, w, from, poly, jumps, dmg, jr) {
  const p = w.p;
  let cur = from;
  let d = dmg;
  for (let j = 0; j < jumps; j++) {
    const next = world.grid.nearest(cur.x, cur.y, jr, chainFilter);
    if (next === null) break;
    markChainHit(next);
    d *= p.falloff;
    poly.push(next.x, next.y);
    strikeChain(world, w, next, d, cur.x, cur.y, jr);
    cur = next;
  }
}

function fireChain(world, w) {
  const p = w.p;
  const s = world.stats;
  const pl = world.player;
  const areaK = 1 + (s.area - 1) * 0.5;
  const range = p.range * areaK;
  const jr = p.jumpRange * areaK;
  const jumps = p.jumps + s.amount;
  const dmg = p.dmg * s.damage;
  const evo = w.evolved ? 1 : 0;
  chainHitN = 0;
  w.arcsLeft = p.critArcs;
  let any = false;
  for (let k = 0; k < p.strikes; k++) {
    const t = findTargets(world, pl.x, pl.y, range, 1) > 0 && chainFilter(tgt[0]) ? tgt[0] : world.grid.nearest(pl.x, pl.y, range, chainAimFilter);
    if (t === null) break;
    any = true;
    markChainHit(t);
    const poly = takePoly();
    poly.push(pl.x, pl.y, t.x, t.y);
    strikeChain(world, w, t, dmg, pl.x, pl.y, jr);
    chainWalk(world, w, t, poly, jumps, dmg, jr);
    world.events.emit('chain', pl.x, pl.y, 0, evo, 0, poly);
    for (let f = 1; f < p.fork; f++) {
      const branch = takePoly();
      branch.push(t.x, t.y);
      chainWalk(world, w, t, branch, jumps, dmg, jr);
      if (branch.length >= 4) world.events.emit('chain', t.x, t.y, 0, evo, 0, branch);
    }
  }
  return any;
}

/**
 * The drones' cooldown factor: the purchased Kühlsystem only (the meta's cooldown percentage; 1 in the
 * daily, which has no shop bonuses). 2.0.1, Befund B: it speeds up the orbit and shortens the per-enemy
 * wait, so every bought level rams more; a runner's own cooldown and the in-run Übertakter stay out, as
 * the drones were balanced without them (with them, max-meta runs outlived 20:00).
 */
export function droneCooldown(world) {
  const m = world.meta && world.meta.pct && typeof world.meta.pct.cooldown === 'number' ? world.meta.pct.cooldown : 0;
  const min = CONFIG.stats.min && typeof CONFIG.stats.min.cooldown === 'number' ? CONFIG.stats.min.cooldown : 0.3;
  return Math.max(min, 1 + m);
}

/**
 * The wait after a shot fired at `left` ≤ 0: the overshoot of the last 60-Hz step is carried into the
 * next interval (2.0.1, user decision 03.12.2026 – Befund A of tests/upgrade-value.test.mjs: a reset to
 * `interval` rounded every interval up to whole steps, so a Kühlsystem level gave fast weapons only
 * part of its −4 %; carried, the mean interval is the stat's). Never below 0: an interval shorter than
 * a step fires once a step, without a debt that would burst later.
 */
export function nextWait(left, interval) {
  const t = left + interval;
  return t > 0 ? t : 0;
}

function updateChain(world, w, dt) {
  w.cd -= dt;
  if (w.cd > 0) return;
  if (!fireChain(world, w)) {
    w.cd = 0;
    return;
  }
  w.cd = nextWait(w.cd, w.p.cd * world.stats.cooldown);
}

// --- Schockwelle -----------------------------------------------------------------------------

function pulseWave(world, w, scale) {
  const p = w.p;
  const s = world.stats;
  const pl = world.player;
  const R = p.radius * s.area * scale;
  world.events.emit('wave', pl.x, pl.y, R, w.evolved ? 1 : 0, 0, null);
  const nn = world.grid.queryInto(pl.x, pl.y, R, near);
  const dmg = p.dmg * s.damage;
  for (let j = 0; j < nn; j++) {
    const e = near[j];
    if (!e.alive) continue;
    const dx = e.x - pl.x;
    const dy = e.y - pl.y;
    const rr = R + e.r;
    if (dx * dx + dy * dy >= rr * rr) continue;
    damageEnemy(world, e, dmg, dx || 1, dy, p.kb, w);
    if (p.slow > 0 && e.alive) {
      e.slow = p.slow;
      e.slowT = p.slowTime;
    }
  }
  clearEnemyBullets(world, pl.x, pl.y, R);
  if (p.shield > 0 && scale === 1) {
    if (pl.shield < p.shield) pl.shield = p.shield;
    if (pl.iframes < p.shield) pl.iframes = p.shield;
  }
}

function waveHasTarget(world, R) {
  const pl = world.player;
  if (world.grid.nearest(pl.x, pl.y, R, aliveFilter) !== null) return true;
  const eb = world.enemyBullets;
  const R2 = R * R;
  for (let i = 0; i < eb.count; i++) {
    const b = eb.items[i];
    if (!b.alive) continue;
    const dx = b.x - pl.x;
    const dy = b.y - pl.y;
    if (dx * dx + dy * dy < R2) return true;
  }
  return false;
}

function updateWave(world, w, dt) {
  const p = w.p;
  if (w.pulseLeft > 0) {
    w.pulseT -= dt;
    if (w.pulseT <= 0) {
      w.pulseLeft--;
      w.pulseT = p.pulseGap;
      pulseWave(world, w, p.pulseScale);
    }
  }
  w.cd -= dt;
  if (w.cd > 0) return;
  if (!waveHasTarget(world, p.radius * world.stats.area * 1.05)) {
    w.cd = 0;
    return;
  }
  pulseWave(world, w, 1);
  w.pulseLeft = p.pulses - 1;
  w.pulseT = p.pulseGap;
  w.cd = nextWait(w.cd, p.cd * world.stats.cooldown);
}

// --- Railgun / Ionen-Lanze -------------------------------------------------------------------
// Instant beams: everything along the line is hit (unlimited pierce); each further enemy takes
// `falloff` × the damage of the one before it (full damage on a single target, capped crowd damage).
// The aim is scored over the directions to the nearest visible enemies: the line that hits the most
// enemies wins, ties go to the nearer target (deterministic). Extra beams fan out around it.

function lineHits(nn, px, py, ca, sa, len, hw) {
  let c = 0;
  for (let j = 0; j < nn; j++) {
    const e = near[j];
    if (!e.alive) continue;
    const dx = e.x - px;
    const dy = e.y - py;
    const t = dx * ca + dy * sa;
    if (t < -e.r || t > len + e.r) continue;
    const perp = dx * sa - dy * ca;
    const lim = hw + e.r;
    if (perp < lim && perp > -lim) c++;
  }
  return c;
}

function beamStrike(world, w, nn, px, py, a, len, width, dmg) {
  const p = w.p;
  const ca = Math.cos(a);
  const sa = Math.sin(a);
  const hw = width * 0.5;
  // collect the enemies on the line, sorted by distance along it (insertion sort, ≤ MAX_BEAM_HITS)
  let n = 0;
  for (let j = 0; j < nn; j++) {
    const e = near[j];
    if (!e.alive) continue;
    const dx = e.x - px;
    const dy = e.y - py;
    const t = dx * ca + dy * sa;
    if (t < -e.r || t > len + e.r) continue;
    const perp = dx * sa - dy * ca;
    const lim = hw + e.r;
    if (perp >= lim || perp <= -lim) continue;
    if (n === MAX_BEAM_HITS && t >= beamT[n - 1]) continue;
    let k = n < MAX_BEAM_HITS ? n++ : n - 1;
    while (k > 0 && beamT[k - 1] > t) {
      beamT[k] = beamT[k - 1];
      beamE[k] = beamE[k - 1];
      k--;
    }
    beamT[k] = t;
    beamE[k] = e;
  }
  let d = dmg;
  for (let k = 0; k < n; k++) {
    const e = beamE[k];
    beamE[k] = null;
    if (!e.alive) continue;
    damageEnemy(world, e, d, ca, sa, p.kb, w);
    if (p.stun > 0 && e.alive && e.boss === 0 && e.stunT < p.stun) e.stunT = p.stun;
    d *= p.falloff;
  }
  world.events.emit('beam', px, py, len, w.evolved ? 1 : 0, a, width);
}


function fireRailgun(world, w) {
  const p = w.p;
  const s = world.stats;
  const pl = world.player;
  const len = p.length * (1 + (s.duration - 1) * 0.5);
  const width = p.width * (1 + (s.area - 1) * 0.5);
  const nt = findTargets(world, pl.x, pl.y, len, BEAM_CANDIDATES);
  if (nt === 0) return false;
  const nn = world.grid.queryInto(pl.x, pl.y, len, near);
  let bestA = 0;
  let bestN = -1;
  for (let k = 0; k < nt; k++) {
    const t = tgt[k];
    const a = Math.atan2(t.y - pl.y, t.x - pl.x);
    const c = lineHits(nn, pl.x, pl.y, Math.cos(a), Math.sin(a), len, width * 0.5);
    if (c > bestN) {
      bestN = c;
      bestA = a;
    }
  }
  const count = Math.min(MAX_BEAMS, p.count + s.amount);
  const dmg = p.dmg * s.damage;
  for (let i = 0; i < count; i++) {
    const off = i === 0 ? 0 : (i & 1 ? 1 : -1) * Math.ceil(i / 2) * p.spread;
    beamStrike(world, w, nn, pl.x, pl.y, bestA + off, len, width, dmg);
  }
  emitFire(world, w, pl.x, pl.y);
  return true;
}

function updateRailgun(world, w, dt) {
  w.cd -= dt;
  if (w.cd > 0) return;
  if (!fireRailgun(world, w)) {
    w.cd = 0; // hold fire until something is on screen
    return;
  }
  w.cd = nextWait(w.cd, w.p.cd * world.stats.cooldown);
}

// --- Minenleger / Singularität ---------------------------------------------------------------
// Drops mines at the player's position (several in a small arc behind the heading); enemies on
// the player's trail set them off. Beyond `max` live mines the oldest blows up first.

function oldestMine(world, w) {
  const pool = world.bullets;
  let best = null;
  let bestLife = Infinity;
  for (let i = 0; i < pool.count; i++) {
    const b = pool.items[i];
    if (!b.alive || b.src !== w || b.shape !== 'mine') continue;
    if (b.life < bestLife) {
      bestLife = b.life;
      best = b;
    }
  }
  return best;
}

function layMines(world, w) {
  const p = w.p;
  const s = world.stats;
  const pl = world.player;
  // only when an enemy is on screen (no mines wasted on an empty field)
  if (findTargets(world, pl.x, pl.y, 420, 1) === 0) return false;
  const count = Math.min(MAX_MINES_PER_DROP, p.count + s.amount);
  const maxLive = p.max + s.amount;
  const back = pl.facing + Math.PI;
  const evo = w.evolved ? 1 : 0;
  for (let i = 0; i < count; i++) {
    if (w.mines >= maxLive) {
      const old = oldestMine(world, w);
      if (old === null) w.mines = 0;
      else detonateMine(world, old);
    }
    let x = pl.x;
    let y = pl.y;
    if (count > 1) {
      const a = back + (i - (count - 1) * 0.5) * 0.95;
      x += Math.cos(a) * 24;
      y += Math.sin(a) * 24;
    }
    const b = spawnBullet(world, x, y, 0, 0, p.size, w.color, 'mine', p.life * s.duration, p.dmg * s.damage, 0, p.kb, w);
    if (b === null) break;
    b.armT = p.arm;
    b.radius = p.radius * s.area;
    b.trigger = p.trigger;
    b.pull = p.pull;
    b.pullR = p.pullRadius * s.area;
    b.evolved = w.evolved;
    w.mines++;
    world.events.emit('mine', x, y, 0, evo, 0, null);
  }
  return true;
}

function updateMineLayer(world, w, dt) {
  w.cd -= dt;
  if (w.cd > 0) return;
  if (!layMines(world, w)) {
    w.cd = 0;
    return;
  }
  w.cd = nextWait(w.cd, w.p.cd * world.stats.cooldown);
}

// ---------------------------------------------------------------------------------------------

export function updateWeapons(world, dt) {
  const ws = world.weapons;
  setAimBox(world);
  for (let i = 0; i < ws.length; i++) {
    const w = ws[i];
    if (w.fireT > 0) w.fireT -= dt;
    switch (w.kind) {
      case 'bolt':
        updatePlasma(world, w, dt);
        break;
      case 'orbit':
        updateDrones(world, w, dt);
        break;
      case 'chain':
        updateChain(world, w, dt);
        break;
      case 'pulse':
        updateWave(world, w, dt);
        break;
      case 'beam':
        updateRailgun(world, w, dt);
        break;
      case 'mine':
        updateMineLayer(world, w, dt);
        break;

      default:
        break;
    }
  }
}
