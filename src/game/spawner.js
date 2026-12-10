// Director: interpolated spawn timeline (rate, max alive, scaling, enemy mix), timed swarm/ring/elite
// events, elite chance over time, spawn placement just outside the view and far-enemy recycling.
// Placement and recycling use the fixed simulation frame (CONFIG.view.simWidth × simHeight), not
// world.view: a seed plays the same on every aspect ratio (daily challenge). While a zone boss lives
// the director is damped (CONFIG.bosses.zoneSpawnRate / zoneSpawnMax); boss summons do not count
// against its alive cap.
import { CONFIG } from '../config.js';
import { TAU } from '../core/math.js';
import { spawnEnemy, DASH_APPROACH } from './enemies.js';
import { abyssLoad, abyssSpawnScale } from './abyss.js';

const TYPES = Object.keys(CONFIG.enemies);
const spot = { x: 0, y: 0 };

export function createDirector() {
  const mix = [];
  for (let i = 0; i < TYPES.length; i++) mix.push([TYPES[i], 0]);
  return {
    acc: 0, // fractional spawn backlog
    seg: 0, // cached timeline segment
    eventIdx: 0,
    rate: 0,
    max: 0,
    hpMul: 1,
    dmgMul: 1,
    spdMul: 1,
    eliteChance: 0,
    mix, // [[type, weight]] reused every step (no allocation)
    recycleT: 0,
    summons: 0, // live boss summons (counted by updateEnemies, excluded from the alive cap)
  };
}

/** Updates director values (rate, max, multipliers, mix weights) for world.time. */
export function updateDirectorValues(world) {
  const d = world.director;
  const tl = CONFIG.spawner.timeline;
  const t = world.time;
  while (d.seg < tl.length - 2 && t >= tl[d.seg + 1].t) d.seg++;
  while (d.seg > 0 && t < tl[d.seg].t) d.seg--;
  const a = tl[d.seg];
  const b = tl[Math.min(d.seg + 1, tl.length - 1)];
  let k = b.t > a.t ? (t - a.t) / (b.t - a.t) : 1;
  if (k < 0) k = 0;
  // 2.2 A: no overtime in the abyss – its depths are its overtime (world.abyss.f, applied below)
  const ab = world.abyss || null;
  let over = 0;
  if (k > 1) {
    over = ab !== null ? 0 : (t - b.t) / 60;
    k = 1;
  }
  const ot = CONFIG.spawner.overtime;
  const m = world.mods;
  d.rate = (a.rate + (b.rate - a.rate) * k) * (1 + ot.rate * over) * m.spawn;
  let maxMul = m.spawnMax;
  const bs = world.bossState;
  if (bs && bs.zoneAlive) {
    // The zone boss is the main threat while it lives: fewer regular enemies. The relief fades out
    // between zoneDampUntil and + zoneDampFade s of the fight, so stalling the boss never pays.
    const B = CONFIG.bosses;
    let k = 1 - (bs.zoneT - B.zoneDampUntil) / B.zoneDampFade;
    if (k > 1) k = 1;
    else if (k < 0) k = 0;
    d.rate *= 1 - (1 - B.zoneSpawnRate) * k;
    maxMul *= 1 - (1 - B.zoneSpawnMax) * k;
  }
  d.max = Math.min(CONFIG.limits.enemies - 20, Math.round((a.max + (b.max - a.max) * k) * (1 + ot.max * over) * maxMul));
  d.hpMul = (a.hp + (b.hp - a.hp) * k) * (1 + ot.hp * over);
  d.dmgMul = (a.dmg + (b.dmg - a.dmg) * k) * (1 + ot.dmg * over);
  // Overtime also speeds enemies up: otherwise the capped horde can never catch a kiting player and
  // a run past the last keyframe never ends. (Heat speed is applied separately at spawn.)
  d.spdMul = (a.spd + (b.spd - a.spd) * k) * (1 + (ot.spd || 0) * over);
  if (ab !== null) {
    // 2.2 A: the depth's factors (game/abyss.js abyssFactors) – rate, alive cap (never over the engine's limit nor
    // CONFIG.abyss.maxAlive, the knob for old phones), HP, damage and speed of the horde
    const f = ab.f;
    d.rate *= f.rate;
    d.max = Math.min(CONFIG.limits.enemies - 20, CONFIG.abyss.maxAlive, Math.round((a.max + (b.max - a.max) * k) * maxMul * f.alive));
    d.hpMul *= f.hp;
    d.dmgMul *= f.damage;
    d.spdMul *= f.speed;
  }
  const zm = world.zone.mix;
  const as = world.zone.mixAs; // 2.0: a type the timeline does not know follows another type's weight
  for (let i = 0; i < d.mix.length; i++) {
    const type = d.mix[i][0];
    const key = (as && as[type]) || type;
    const wa = a.mix[key] || 0;
    const wb = b.mix[key] || 0;
    d.mix[i][1] = (wa + (wb - wa) * k) * (zm[type] ?? 1);
  }
  const ec = CONFIG.elite;
  d.eliteChance = t < ec.minTime ? 0 : Math.min(ec.maxChance, ec.baseChance + (ec.chancePerMin * t) / 60);
  // 2.2 C (ELITE-JAGD): × rules.eliteMul after the cap – only the threshold moves; rollElite still draws once per
  // group, so the same groups of the same types come, just more of them elite
  const R = world.rules;
  if (R && R.eliteMul > 1) d.eliteChance *= R.eliteMul;
  // 2.3 B: the abyss's elite load the same way (from loads.elite.from on)
  if (ab !== null) {
    const L = abyssLoad(world, 'elite');
    if (L !== null) d.eliteChance *= L.mul;
  }
}

/**
 * Writes a spawn point just outside the simulation frame (centred on the player) into `out`.
 * angle = direction from the player; the point lies on the frame rectangle + margin. 2.3 B: `scale` × that distance
 * (the abyss's dark load: closer, out of the black); without it, or 1, the point of before.
 */
export function spawnPointAt(world, angle, extra, out, scale) {
  const p = world.player;
  const hw = world.frame.spawnHW + CONFIG.spawner.margin + extra;
  const hh = world.frame.spawnHH + CONFIG.spawner.margin + extra;
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const tx = Math.abs(c) > 1e-6 ? hw / Math.abs(c) : Infinity;
  const ty = Math.abs(s) > 1e-6 ? hh / Math.abs(s) : Infinity;
  let t = tx < ty ? tx : ty;
  if (scale !== undefined && scale !== 1) t *= scale;
  out.x = p.x + c * t;
  out.y = p.y + s * t;
  return out;
}

/**
 * Spawn direction from the player. Always consumes exactly three draws (ahead roll, ahead offset,
 * free angle), so whether the player happens to move never shifts the stream (daily seed).
 */
function randomSpawnAngle(world, rng) {
  const p = world.player;
  const sc = CONFIG.spawner;
  const roll = rng.next();
  const off = rng.range(-sc.aheadSpread, sc.aheadSpread);
  const free = rng.angle();
  return p.moving && roll < sc.aheadChance ? Math.atan2(p.vy, p.vx) + off : free;
}

function rollElite(world) {
  const c = world.director.eliteChance;
  const r = world.rngSpawn.next(); // drawn even before elites unlock: fixed draw count per group
  return c > 0 && r < c;
}

/**
 * One director group. rngSpawn draws per group are fixed: type (caller), size, 3× angle, elite = 6.
 * The pack scatter can stop early (pool full), so it comes from rngAI.
 */
function spawnGroup(world, type) {
  const rng = world.rngSpawn;
  const c = CONFIG.enemies[type];
  const g = rng.next();
  const n = c.group ? c.group[0] + Math.floor(g * (c.group[1] - c.group[0] + 1)) : 1;
  spawnPointAt(world, randomSpawnAngle(world, rng), 0, spot, abyssSpawnScale(world)); // 2.3 B: the dark load
  const elite = rollElite(world);
  const scatter = world.rngAI;
  for (let i = 0; i < n; i++) {
    const ox = i === 0 ? 0 : scatter.range(-26, 26);
    const oy = i === 0 ? 0 : scatter.range(-26, 26);
    if (spawnEnemy(world, type, spot.x + ox, spot.y + oy, elite && i === 0, false, null) === null) break;
  }
  return n;
}

/**
 * Spawns a scripted event: 'ring' (circle around the player), 'swarm' (pack from one side), 'elite'.
 * Placement draws come from rngEvents with a fixed count per event; the swarm's member scatter can
 * stop early (pool full), so it comes from rngAI. 2.3 B: `rng` another stream for the placement (the abyss's
 * elite packs: world.rngAbyss), rngEvents without it.
 */
export function spawnEvent(world, ev, rng = world.rngEvents) {
  const p = world.player;
  const n = ev.count || 1;
  const swap = world.zone.eventTypes; // 2.0: the zone's own types for the scripted events
  const type = (swap && swap[ev.type]) || ev.type;
  if (ev.kind === 'ring') {
    const F = world.frame;
    const R = Math.sqrt(F.spawnHW * F.spawnHW + F.spawnHH * F.spawnHH) + CONFIG.spawner.margin;
    const a0 = rng.angle();
    for (let i = 0; i < n; i++) {
      const a = a0 + (i * TAU) / n;
      if (spawnEnemy(world, type, p.x + Math.cos(a) * R, p.y + Math.sin(a) * R, false, false, null) === null) break;
    }
  } else if (ev.kind === 'swarm') {
    spawnPointAt(world, randomSpawnAngle(world, rng), 30, spot, abyssSpawnScale(world)); // 2.3 B: the dark load
    const scatter = world.rngAI;
    for (let i = 0; i < n; i++) {
      const a = scatter.angle();
      const r = scatter.range(0, 70);
      if (spawnEnemy(world, type, spot.x + Math.cos(a) * r, spot.y + Math.sin(a) * r, false, false, null) === null) break;
    }
  } else {
    for (let i = 0; i < n; i++) {
      spawnPointAt(world, rng.angle(), 0, spot);
      spawnEnemy(world, type, spot.x, spot.y, true, false, null);
    }
  }
}

/** Moves enemies that fell far behind to the opposite side (ahead of the moving player). Bosses stay. */
function recycleFarEnemies(world) {
  const p = world.player;
  const m = CONFIG.spawner.recycleMargin;
  const hw = world.frame.spawnHW + m;
  const hh = world.frame.spawnHH + m;
  const pool = world.enemies;
  for (let i = 0; i < pool.count; i++) {
    const e = pool.items[i];
    if (!e.alive || e.boss > 0) continue;
    const dx = e.x - p.x;
    const dy = e.y - p.y;
    if (dx > -hw && dx < hw && dy > -hh && dy < hh) continue;
    spawnPointAt(world, Math.atan2(-dy, -dx), 0, spot);
    e.x = spot.x;
    e.y = spot.y;
    e.kbx = 0;
    e.kby = 0;
    e.tele = 0;
    e.ai = DASH_APPROACH;
    e.t = 0;
  }
}

/**
 * 2.3 B: the elite pack at the start of an abyss depth from loads.elite.from on (world.abyss.packDue, set by the new
 * depth): loads.elite.pack elites of the type in turn (loads.elite.types by depth) from just outside the frame, like a
 * scripted elite event, placed from world.rngAbyss.
 */
function spawnAbyssPack(world) {
  const ab = world.abyss;
  ab.packDue = false;
  const L = CONFIG.abyss.loads.elite;
  const type = L.types[Math.max(0, ab.depth - L.from) % L.types.length];
  spawnEvent(world, { kind: 'elite', type, count: L.pack }, world.rngAbyss);
}

export function updateSpawner(world, dt) {
  const d = world.director;
  updateDirectorValues(world);

  const evs = CONFIG.spawner.events;
  while (d.eventIdx < evs.length && world.time >= evs[d.eventIdx].t) {
    spawnEvent(world, evs[d.eventIdx]);
    d.eventIdx++;
  }
  if (world.abyss && world.abyss.packDue) spawnAbyssPack(world);

  d.acc += d.rate * dt;
  if (d.acc > CONFIG.spawner.maxBacklog) d.acc = CONFIG.spawner.maxBacklog;
  const rng = world.rngSpawn;
  let guard = 8;
  while (d.acc >= 1 && guard-- > 0) {
    if (world.enemies.count - d.summons >= d.max) {

      // Keep pressure ready for when space frees up. A delayed group still takes the next six
      // draws (no reordering); it only uses the mix / elite chance of its actual spawn time.
      d.acc = 1;
      break;
    }
    const type = rng.weighted(d.mix);
    if (type === null) break;
    d.acc -= spawnGroup(world, type);
  }

  d.recycleT -= dt;
  if (d.recycleT <= 0) {
    d.recycleT = 0.25;
    recycleFarEnemies(world);
  }
}

/** Skips scripted events up to world.time (used by cheats.skipTime). */
export function skipDirectorEvents(world) {
  const d = world.director;
  const evs = CONFIG.spawner.events;
  while (d.eventIdx < evs.length && world.time >= evs[d.eventIdx].t) d.eventIdx++;
  updateDirectorValues(world);
}
