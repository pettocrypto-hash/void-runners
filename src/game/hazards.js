// Hazards (2.0, ARCHITECTURE §18): telegraphed danger zones on the ground, pooled like everything
// else in the simulation. They carry the ION-STURM zone (lightning strikes that hit the player AND
// the horde – standing well lets the storm work for you), the WEBER's electric trail and TEMPEST's
// lightning wheel and storm eye; later content builds on the same pool.
//
//   HZ_STRIKE  warning circle for `warn` s, then one hit on everything inside r: the player
//              (damagePlayer, i-frames apply) and every normal enemy (damageEnemy, never a boss);
//              the flash stays `life` s. Event 'strike' (x, y, r, a = 1 when the player was hit).
//   HZ_TRAIL   segment (x, y)–(x2, y2) of half width r: live after `warn` s for `life` s, hurts
//              the player only. 2.3 B: style 2 = a crack in the abyss's ground (updateCracks; its own look).
//   HZ_BEAM    spoke of a boss (slot / sid): from the boss centre `len` long at angle `a`, turning
//              `w` rad/s; dim for `warn` s, then live for `life` s. Ends with its boss.
//   HZ_EYE     storm eye centred on (x, y): after `warn` s its radius shrinks from r to r2 within
//              `life` s; the player outside it takes `dmg` (i-frames pace it).
//
// Player damage of every kind × stats.hazardDamage (2.0 Phase 6, the shop's Blitzableiter; 1 without
// it), applied on the hit (before armor, like any damagePlayer). Enemy damage (edmg) is not scaled.
// Fairness: everything that hurts shows itself first (warn ≥ 0.6 s for strikes, beams and the eye,
// a fade-in for trails), and only starts inside the attack frame (CONFIG.view: never under the HUD).
// Randomness: the zone's storm draws from world.rngStorm with a fixed number of draws per volley, so
// its rhythm never depends on play; boss strikes draw from rngBoss (bosses.js).
import { CONFIG } from '../config.js';
import { Pool, isLive } from '../core/pool.js';
import { TAU } from '../core/math.js';
import { damagePlayer } from './player.js';
import { damageEnemy } from './combat.js';
import { ABYSS_ZONE, abyssLoad, pactHas, pactMul } from './abyss.js';

export const HZ_STRIKE = 1;
export const HZ_TRAIL = 2;
export const HZ_BEAM = 3;
export const HZ_EYE = 4;
export const STYLE_CRACK = 2; // 2.3 B: a trail's look – a crack in the abyss's ground (renderer)

const STRIKE_FLASH = 0.22; // s the strike stays visible after hitting
const STRIKE_KB = 220; // knockback speed on enemies (outwards)
const TRAIL_RESERVE = 64; // pool slots trails never take: strikes, beams and the eye always find room

function hazardFactory() {
  return {
    alive: false,
    id: 0,
    kind: 0,
    x: 0,
    y: 0,
    x2: 0,
    y2: 0,
    r: 0, // radius (strike, eye: current) or half width (trail, beam)
    r0: 0, // eye: radius at the start
    r2: 0, // eye: radius at the end
    t: 0, // s since spawn
    warn: 0,
    life: 0,
    dmg: 0, // to the player (final value)
    edmg: 0, // to enemies (strike, final value)
    hit: false, // strike: already resolved
    a: 0, // beam angle
    w: 0, // beam turn rate
    len: 0, // beam length
    slot: -1, // beam: boss slot index …
    sid: 0, // … and that boss's id (isLive)
    boss: false, // spawned by a boss (render tint, bot)
    style: 0, // strike look: 0 lightning, 1 mine (2.0 PHALANX: no bolt, an explosion; event 'bossMine'); trail: 2 crack (2.3 B)
  };
}

export function createHazardPool() {
  return new Pool(CONFIG.limits.hazards, hazardFactory);
}

function reset(h, kind) {
  h.kind = kind;
  h.x = 0;
  h.y = 0;
  h.x2 = 0;
  h.y2 = 0;
  h.r = 0;
  h.r0 = 0;
  h.r2 = 0;
  h.t = 0;
  h.warn = 0;
  h.life = 0;
  h.dmg = 0;
  h.edmg = 0;
  h.hit = false;
  h.a = 0;
  h.w = 0;
  h.len = 0;
  h.slot = -1;
  h.sid = 0;
  h.boss = false;
  h.style = 0;
}

/** Lightning strike at (x, y). dmg / edmg are final values. → hazard or null (pool full). */
export function spawnStrike(world, x, y, r, warn, dmg, edmg, boss = false) {
  const h = world.hazards.spawn();
  if (h === null) return null;
  reset(h, HZ_STRIKE);
  h.x = x;
  h.y = y;
  h.r = r;
  h.warn = warn;
  h.life = STRIKE_FLASH;
  h.dmg = dmg;
  h.edmg = edmg;
  h.boss = boss;
  return h;
}

/** Electric trail segment (x, y)–(x2, y2). → hazard or null. */
export function spawnTrail(world, x, y, x2, y2, halfWidth, arm, life, dmg) {
  const pool = world.hazards;
  if (pool.count >= pool.capacity - TRAIL_RESERVE) return null;
  const h = pool.spawn();
  if (h === null) return null;
  reset(h, HZ_TRAIL);
  h.x = x;
  h.y = y;
  h.x2 = x2;
  h.y2 = y2;
  h.r = halfWidth;
  h.warn = arm;
  h.life = life;
  h.dmg = dmg;
  return h;
}

/** Spoke of the boss in slot `slot` (enemy e). → hazard or null. */
export function spawnBeam(world, e, slot, a, turn, len, halfWidth, warn, life, dmg) {
  const h = world.hazards.spawn();
  if (h === null) return null;
  reset(h, HZ_BEAM);
  h.slot = slot;
  h.sid = e.id;
  h.a = a;
  h.w = turn;
  h.len = len;
  h.r = halfWidth;
  h.warn = warn;
  h.life = life;
  h.dmg = dmg;
  h.boss = true;
  placeBeam(h, e);
  return h;
}

/** Storm eye around (x, y). → hazard or null. */
export function spawnEye(world, x, y, r0, r1, warn, time, dmg) {
  const h = world.hazards.spawn();
  if (h === null) return null;
  reset(h, HZ_EYE);
  h.x = x;
  h.y = y;
  h.r = r0;
  h.r0 = r0;
  h.r2 = r1;
  h.warn = warn;
  h.life = time;
  h.dmg = dmg;
  h.boss = true;
  return h;
}

function placeBeam(h, e) {
  h.x = e.x;
  h.y = e.y;
  h.x2 = e.x + Math.cos(h.a) * h.len;
  h.y2 = e.y + Math.sin(h.a) * h.len;
}

/** Removes every hazard (a revive clears the field, like it clears the enemy bullets). */
export function clearHazards(world) {
  const pool = world.hazards;
  for (let i = 0; i < pool.count; i++) pool.items[i].alive = false;
}

/** Distance² from (px, py) to the segment (ax, ay)–(bx, by). */
export function segDist2(px, py, ax, ay, bx, by) {
  const vx = bx - ax;
  const vy = by - ay;
  const wx = px - ax;
  const wy = py - ay;
  const vv = vx * vx + vy * vy;
  let t = vv > 0 ? (wx * vx + wy * vy) / vv : 0;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  const dx = wx - vx * t;
  const dy = wy - vy * t;
  return dx * dx + dy * dy;
}

/** A strike resolves: player and every normal enemy inside r; event 'strike'. */
function resolveStrike(world, h) {
  h.hit = true;
  const p = world.player;
  let hitPlayer = 0;
  if (p.alive) {
    const dx = p.x - h.x;
    const dy = p.y - h.y;
    const rr = h.r + p.r * 0.6;
    if (dx * dx + dy * dy < rr * rr && damagePlayer(world, h.dmg * world.stats.hazardDamage) > 0) hitPlayer = 1;
  }
  if (h.edmg > 0) {
    const pool = world.enemies;
    const R = h.r;
    for (let i = 0; i < pool.count; i++) {
      const e = pool.items[i];
      if (!e.alive || e.boss > 0) continue;
      const dx = e.x - h.x;
      const dy = e.y - h.y;
      const rr = R + e.r;
      if (dx * dx + dy * dy >= rr * rr) continue;
      damageEnemy(world, e, h.edmg, dx || 1, dy, STRIKE_KB, null);
    }
  }
  world.events.emit(h.style === 1 ? 'bossMine' : 'strike', h.x, h.y, h.r, hitPlayer, h.boss ? 1 : 0, null);
}

/**
 * Moves beams with their boss, resolves strikes, hurts the player in live trails / beams / outside
 * the eye. A boss's hazards (slot ≥ 0) end with their boss.
 */
export function updateHazards(world, dt) {
  const pool = world.hazards;
  if (pool.count === 0) return;
  const items = pool.items;
  const p = world.player;
  const slots = world.bossState.slots;
  const alive = p.alive;
  const pr = p.r * 0.6; // like enemy bullets: a forgiving hitbox
  for (let i = 0; i < pool.count; i++) {
    const h = items[i];
    if (!h.alive) continue;
    h.t += dt;
    const k = h.kind;
    if (h.slot >= 0 && k !== HZ_BEAM) {
      // a boss's strike or eye ends with its boss (a strike that already hit just fades out)
      const s = h.slot < slots.length ? slots[h.slot] : null;
      if ((s === null || s.e === null || !isLive(s.e, h.sid)) && !(k === HZ_STRIKE && h.hit)) {
        h.alive = false;
        continue;
      }
    }
    if (k === HZ_STRIKE) {
      if (!h.hit && h.t >= h.warn) resolveStrike(world, h);
      if (h.t >= h.warn + h.life) h.alive = false;
      continue;
    }
    if (k === HZ_BEAM) {
      const s = h.slot >= 0 && h.slot < slots.length ? slots[h.slot] : null;
      const e = s !== null ? s.e : null;
      if (e === null || !isLive(e, h.sid)) {
        h.alive = false;
        continue;
      }
      if (h.t >= h.warn) h.a += h.w * dt;
      if (h.a > TAU) h.a -= TAU;
      else if (h.a < -TAU) h.a += TAU;
      placeBeam(h, e);
    } else if (k === HZ_EYE && h.t >= h.warn) {
      const f = h.life > 0 ? Math.min(1, (h.t - h.warn) / h.life) : 1;
      h.r = h.r0 + (h.r2 - h.r0) * f;
    }
    if (h.t >= h.warn + h.life) {
      h.alive = false;
      continue;
    }
    if (!alive || h.t < h.warn || p.iframes > 0) continue;
    if (k === HZ_EYE) {
      const dx = p.x - h.x;
      const dy = p.y - h.y;
      const R = h.r - pr;
      if (dx * dx + dy * dy > R * R) damagePlayer(world, h.dmg * world.stats.hazardDamage);
    } else {
      const rr = h.r + pr;
      if (segDist2(p.x, p.y, h.x, h.y, h.x2, h.y2) < rr * rr) damagePlayer(world, h.dmg * world.stats.hazardDamage);
    }
  }
}

// --- the zone's storm ------------------------------------------------------------------------------

export function createStorm() {
  return { next: -1, volleys: 0 };
}

/**
 * ION-STURM: a volley of lightning strikes every few seconds, faster and bigger over the run. The
 * first strike of a volley lands near the player (it keeps them moving), the others farther out,
 * where the horde runs. Every volley takes the same draws from rngStorm (2 per possible strike), so
 * the storm's rhythm is the same for a seed whatever the player does (daily). Placement clamps to the
 * attack frame: a warning is never hidden under the HUD.
 * 2.2 relics (Sturmfront, world.rules.stormZone): ION-STURM's storm in a zone without one of its own – never a
 * second storm. Its damage scales with the zone played (director, mods), and it hits the horde as in ION-STURM.
 * 2.3 D: the abyss's pact Sturmfront (rules storm, strikes) – the storm from the moment it is taken, also before
 * CONFIG.abyss.stormFrom, with strikes × its volley (rounded; the draws per volley grow with it: 2 per possible strike).
 */
export function updateStorm(world, dt) {
  const R = world.rules;
  const from = R && R.stormZone >= 0 ? CONFIG.zones[R.stormZone] : null;
  // 2.2 A: DER ABGRUND – ION-STURM's storm from CONFIG.abyss.stormFrom on (world.abyss.stormOn), at full strength
  const ab = world.abyss || null;
  const on = ab !== null && (ab.stormOn || pactHas(world, 'storm'));
  const cfg = world.zone.storm || (from ? from.storm : null) || (on ? CONFIG.zones[ABYSS_ZONE].storm : null);
  if (!cfg) return;
  const st = world.storm;
  if (st.next < 0) st.next = cfg.start;
  if (world.time < st.next) return;
  const k = ab !== null ? 1 : Math.min(1, world.time / cfg.rampTime);
  const relief = world.bossState.zoneAlive ? cfg.bossRelief || 1 : 1;
  st.next = world.time + (cfg.every[0] + (cfg.every[1] - cfg.every[0]) * k) / relief;
  st.volleys++;
  world.events.emit('stormWarn', world.player.x, world.player.y, 0, 0, 0, null);
  const rng = world.rngStorm;
  let maxN = cfg.count[1];
  let n = Math.max(1, Math.min(maxN, Math.round(cfg.count[0] + (cfg.count[1] - cfg.count[0]) * k)));
  const more = ab !== null ? pactMul(world, 'strikes') : 1;
  if (more > 1) {
    maxN = Math.ceil(maxN * more);
    n = Math.min(maxN, Math.round(n * more));
  }
  const d = world.director;
  const m = world.mods;
  const dmg = cfg.dmg * d.dmgMul * m.damage;
  const edmg = cfg.enemyDmg * d.hpMul * m.hp;
  const p = world.player;
  const F = world.frame;
  const r = cfg.radius;
  const hx = F.attackHW - r - 6;
  const up = F.up - r - 6;
  const down = F.down - r - 6;
  for (let i = 0; i < maxN; i++) {
    const a = rng.angle(); // fixed: two draws per possible strike
    const u = rng.next();
    if (i >= n || !p.alive) continue;
    const band = i === 0 ? cfg.near : cfg.far;
    const dist = band[0] + (band[1] - band[0]) * u;
    let ox = Math.cos(a) * dist;
    let oy = Math.sin(a) * dist;
    if (ox > hx) ox = hx;
    else if (ox < -hx) ox = -hx;
    if (oy > down) oy = down; // +y is down (below the player)
    else if (oy < -up) oy = -up;
    spawnStrike(world, p.x + ox, p.y + oy, r, cfg.warn + i * 0.12, dmg, edmg, false);
  }
}

// --- 2.3 B: the abyss's cracks ---------------------------------------------------------------------------------------

const crackSpot = { x: 0, y: 0 };

/** Clamps the offset (dx, dy) from the player into the box ±hx, −up … +down (+y is down) – into crackSpot. */
function clampOffset(dx, dy, hx, up, down) {
  crackSpot.x = dx > hx ? hx : dx < -hx ? -hx : dx;
  crackSpot.y = dy > down ? down : dy < -up ? -up : dy;
  return crackSpot;
}

/**
 * 2.3 B (CONFIG.abyss.loads.cracks): from its depth on, a crack in the ground every `every` s near the player – a trail
 * (HZ_TRAIL, style 2) `length` long across a spot `near` units away, live after `warn` s for `life` s, hurting the
 * player with `dmg` × the director's and the zone's damage (like the storm's strikes). Both ends lie inside the attack
 * frame (never under the HUD). Three draws from world.rngAbyss per crack, whatever happens (a full pool, a dead
 * player): its rhythm never depends on play. world.abyss.crackT counts down (stepWorld, abyss runs only).
 */
export function updateCracks(world, dt) {
  const ab = world.abyss;
  const C = abyssLoad(world, 'cracks');
  if (C === null) return;
  ab.crackT -= dt;
  if (ab.crackT > 0) return;
  ab.crackT += C.every;
  if (ab.crackT <= 0) ab.crackT = C.every; // a step longer than `every` never builds a backlog
  const rng = world.rngAbyss;
  const a = rng.angle(); // the spot's direction from the player
  const u = rng.next(); // its distance in `near`
  const b = rng.angle(); // the crack's own direction
  const p = world.player;
  if (!p.alive) return;
  const F = world.frame;
  const w = C.width;
  const hx = F.attackHW - w - 6;
  const up = F.up - w - 6;
  const down = F.down - w - 6;
  const dist = C.near[0] + (C.near[1] - C.near[0]) * u;
  const cx = Math.cos(a) * dist;
  const cy = Math.sin(a) * dist;
  const half = C.length / 2;
  const ex = Math.cos(b) * half;
  const ey = Math.sin(b) * half;
  clampOffset(cx - ex, cy - ey, hx, up, down);
  const x1 = p.x + crackSpot.x;
  const y1 = p.y + crackSpot.y;
  clampOffset(cx + ex, cy + ey, hx, up, down);
  const x2 = p.x + crackSpot.x;
  const y2 = p.y + crackSpot.y;
  const d = world.director;
  const m = world.mods;
  const h = spawnTrail(world, x1, y1, x2, y2, w, C.warn, C.life, C.dmg * d.dmgMul * m.damage);
  if (h === null) return;
  h.style = STYLE_CRACK;
  world.events.emit('abyssCrack', (x1 + x2) / 2, (y1 + y2) / 2, C.length, 0, 0, null);
}
