// Pickups: XP crystals (3 tiers), credits (tier 1 = boss credit cache), heal, magnet and boss chests.
// Magnet radius from stats, magnetised pickups accelerate to the player, far crystals merge when the
// pool gets crowded. Credit drops follow CONFIG.pickups.creditPace (run time → drop chance factor).
// 2.2 A: credits are banked through abyss.bankCredits (a normal run: all of it, as before). 2.3 C: the abyss pays only
// its wage (abyss.js) – no coin ever drops there, and its chests bank nothing (their cards stay).
import { CONFIG } from '../config.js';
import { Pool } from '../core/pool.js';
import { gainXp, healPlayer } from './player.js';
import { bankCredits } from './abyss.js';

const MAX_ANCHORS = 24;
const anchors = new Array(MAX_ANCHORS).fill(null);

function pickupFactory() {
  return { alive: false, id: 0, kind: 'xp', x: 0, y: 0, r: 5, tier: 0, t: 0, value: 0, vx: 0, vy: 0, magnetized: false };
}

export function createPickupPool() {
  return new Pool(CONFIG.limits.pickups, pickupFactory);
}

export function xpTier(value) {
  const t = CONFIG.pickups.xpTiers;
  return value >= t[2] ? 2 : value >= t[1] ? 1 : 0;
}

function setXpValue(pk, value) {
  pk.value = value;
  pk.tier = xpTier(value);
  pk.r = CONFIG.pickups.xpRadius[pk.tier];
}

export function spawnPickup(world, kind, x, y, value) {
  // 2.0 Phase 8: credits are never lost to a full pool (the farthest XP crystal merges and makes room);
  // a heal or magnet that finds it full is skipped and counted (world.pickups.refused)
  const pk = kind === 'credit' ? reservePickup(world) : world.pickups.spawn();
  if (pk === null) return null;
  const pc = CONFIG.pickups;
  const rng = world.rngLoot;
  pk.kind = kind;
  pk.x = x;
  pk.y = y;
  pk.t = 0;
  pk.tier = 0;
  pk.magnetized = false;
  const a = rng.angle();
  const s = rng.range(pc.scatterSpeed[0], pc.scatterSpeed[1]);
  pk.vx = Math.cos(a) * s;
  pk.vy = Math.sin(a) * s;
  if (kind === 'xp') setXpValue(pk, value);
  else {
    pk.value = value;
    pk.r = kind === 'credit' ? pc.creditRadius : kind === 'heal' ? pc.healRadius : pc.magnetRadius;
  }
  return pk;
}

/**
 * A pickup slot that is guaranteed (chests, credit caches): when the pool is full, the farthest
 * XP crystal is merged into its nearest neighbour and its slot is reused.
 */
function reservePickup(world) {
  const pool = world.pickups;
  if (pool.count < pool.capacity) return pool.spawn();
  const p = world.player;
  let far = null;
  let farD = -1;
  for (let i = 0; i < pool.count; i++) {
    const pk = pool.items[i];
    if (!pk.alive || pk.kind !== 'xp') continue;
    const dx = pk.x - p.x;
    const dy = pk.y - p.y;
    const d2 = dx * dx + dy * dy;
    if (d2 > farD) {
      farD = d2;
      far = pk;
    }
  }
  if (far === null) return null;
  let best = null;
  let bestD = Infinity;
  for (let i = 0; i < pool.count; i++) {
    const pk = pool.items[i];
    if (!pk.alive || pk.kind !== 'xp' || pk === far) continue;
    const dx = pk.x - far.x;
    const dy = pk.y - far.y;
    const d2 = dx * dx + dy * dy;
    if (d2 < bestD) {
      bestD = d2;
      best = pk;
    }
  }
  if (best !== null) setXpValue(best, best.value + far.value);
  return far; // still alive: the caller re-initialises every field
}

/** Boss loot: a chest (value = bonus credits) or a credit cache (big 'credit', tier 1). Never lost. */
export function spawnBossLoot(world, kind, x, y, value) {
  const pk = reservePickup(world);
  if (pk === null) return null;
  const pc = CONFIG.pickups;
  pk.kind = kind;
  pk.x = x;
  pk.y = y;
  pk.t = 0;
  pk.magnetized = false;
  pk.value = value;
  pk.vx = 0;
  pk.vy = 0;
  if (kind === 'chest') {
    pk.tier = 0;
    pk.r = pc.chestRadius;
  } else {
    pk.tier = 1;
    pk.r = pc.cacheRadius;
  }
  return pk;
}

/** Drops an XP crystal; merges into an existing crystal when the pool is full. */
export function dropXp(world, x, y, value) {
  if (value <= 0) return;
  const pool = world.pickups;
  if (pool.count < pool.capacity) {
    spawnPickup(world, 'xp', x, y, value);
    return;
  }
  // Pool full: add to the nearest non-magnetised crystal (rare path).
  let best = null;
  let bestD = Infinity;
  for (let i = 0; i < pool.count; i++) {
    const pk = pool.items[i];
    if (!pk.alive || pk.kind !== 'xp') continue;
    const dx = pk.x - x;
    const dy = pk.y - y;
    const d2 = dx * dx + dy * dy;
    if (d2 < bestD) {
      bestD = d2;
      best = pk;
    }
  }
  if (best !== null) setXpValue(best, best.value + value);
}

/** Credit value for one drop: base × creditGain × heat, stochastic rounding (rngLoot). */
function creditValue(world, base) {
  const v = base * world.stats.creditGain * world.mods.credits;
  const f = Math.floor(v);
  return f + (world.rngLoot.next() < v - f ? 1 : 0);
}

/**
 * Credit drop chance factor for the run time: CONFIG.pickups.creditPace = [[t, factor], …],
 * linear in between, flat after the last point. Kills per minute grow much faster than the run's
 * credit curve should (economy targets in CONFIG.shop), so later kills drop credits less often.
 */
export function creditPace(t) {
  const pace = CONFIG.pickups.creditPace;
  if (!pace || pace.length === 0) return 1;
  if (t <= pace[0][0]) return pace[0][1];
  for (let i = 1; i < pace.length; i++) {
    const b = pace[i];
    if (t < b[0]) {
      const a = pace[i - 1];
      return a[1] + ((b[1] - a[1]) * (t - a[0])) / (b[0] - a[0]);
    }
  }
  return pace[pace.length - 1][1];
}

/**
 * 2.1.1: credits (before multipliers) the kills of a run may have dropped by the time t – CONFIG.pickups.creditFlow
 * = [[t, total], …], linear in between, flat after the last point. Null = no flow configured.
 */
export function creditFlow(t) {
  const flow = CONFIG.pickups.creditFlow;
  if (!flow || flow.length === 0) return null;
  if (t <= flow[0][0]) return flow[0][1];
  for (let i = 1; i < flow.length; i++) {
    const b = flow[i];
    if (t < b[0]) {
      const a = flow[i - 1];
      return a[1] + ((b[1] - a[1]) * (t - a[0])) / (b[0] - a[0]);
    }
  }
  return flow[flow.length - 1][1];
}

/** 2.1.1: one kill's share of the credit flow – what is ready, at most `max`; 0 = nothing ready yet. */
function takeFlow(world, max) {
  const ready = Math.floor(creditFlow(world.time) - (world.creditFlowPaid || 0));
  if (ready < 1) return 0;
  const n = Math.min(ready, max);
  world.creditFlowPaid = (world.creditFlowPaid || 0) + n;
  return n;
}

/**
 * 2.1.2: a credit drop of the daily. The daily rolls its drops as in 2.1.0 but pays what a normal run pays
 * (world.mods.pay < 1). 2.2 C: the weekly's drops too (mods.pay = meta/weekly.weeklyPay, user decision F1) – pay
 * changes what a coin banks, never whether it drops or a draw; with pay 1 this is spawnPickup itself. Every coin on the field is worth whole credits: the worth of the drops adds up in
 * world.payCarry, a coin carries the whole credits that are due, and a drop that brings none yet is a coin of
 * value 0: the renderer does not draw it and collecting it does nothing (user, 05.12.2026: a coin picked up showed
 * „+0"). It stays in the pool, so the run itself – pool, loot rolls, everything the score comes from – is as before.
 */
function dropCredit(world, x, y, value) {
  if (world.abyss) return null; // 2.3 C: the abyss pays its wage only – no coins (PLAN-2.3.md C)
  const pk = spawnPickup(world, 'credit', x, y, value);
  const pay = world.mods.pay ?? 1;
  if (pk === null || pay === 1) return pk;
  const due = (world.payCarry || 0) + value * pay;
  const whole = Math.floor(due + 1e-9);
  world.payCarry = due - whole;
  pk.value = whole; // 0: an unseen coin
  return pk;
}

/**
 * Loot for a killed enemy (XP, credits, rare heal / magnet; elites drop more). Luck (Glücksmodul)
 * raises heal / magnet chances and the elite loot, never the normal credit drop chance: that would
 * be one more hidden multiplier on the late-game economy (CONFIG.shop).
 */
export function dropLoot(world, e) {
  const pc = CONFIG.pickups;
  const rng = world.rngLoot;
  const luck = world.stats.luck;
  dropXp(world, e.x, e.y, e.xp);
  // 2.1.1: outside the daily the credits come by time (creditFlow) – a kill drops what is ready, no chance roll
  if (!world.daily && creditFlow(0) !== null) {
    const n = e.elite || e.credit > 0 ? takeFlow(world, e.elite ? pc.creditFlowElite || 5 : pc.creditFlowDrop || 2) : 0;
    // 2.2 C: through dropCredit, so the weekly's mods.pay applies (pay 1: the very spawnPickup of before)
    if (n > 0) {
      const v = creditValue(world, n);
      if (v > 0) dropCredit(world, e.x, e.y, v);
    }
    if (e.elite) {
      const ec = CONFIG.elite;
      // 2.2 C (ELITE-JAGD): eliteMul × the elites, ÷ eliteMul their bonus chance – the same roll, a lower bar, so
      // more elites never pay more (their flow share is bounded by creditFlow anyway)
      const em = world.rules && world.rules.eliteMul > 1 ? world.rules.eliteMul : 1;
      // the roll comes first and always, so a higher luck only ever adds a drop (same rolls at every level)
      if (rng.next() < ((pc.creditFlowEliteBonus || 0) * luck) / em) {
        const b = creditValue(world, 1);
        if (b > 0) dropCredit(world, e.x, e.y, b);
      }
      if (rng.next() < ec.healChance * luck) spawnPickup(world, 'heal', e.x, e.y, 0);
      if (rng.next() < ec.magnetChance * luck) spawnPickup(world, 'magnet', e.x, e.y, 0);
      return;
    }
    const r = rng.next();
    if (r < pc.healChance * luck) spawnPickup(world, 'heal', e.x, e.y, 0);
    else if (r < (pc.healChance + pc.magnetChance) * luck) spawnPickup(world, 'magnet', e.x, e.y, 0);
    return;
  }
  const pace = creditPace(world.time);
  if (e.elite) {
    const ec = CONFIG.elite;
    const raw = rng.int(ec.credits[0], ec.credits[1]) * pace * luck;
    const fl = Math.floor(raw);
    const n = Math.max(1, fl + (rng.next() < raw - fl ? 1 : 0));
    for (let i = 0; i < n; i++) {
      const v = creditValue(world, rng.int(pc.creditValue[0], pc.creditValue[1]));
      if (v > 0) dropCredit(world, e.x, e.y, v);
    }
    if (rng.next() < ec.healChance * luck) spawnPickup(world, 'heal', e.x, e.y, 0);
    if (rng.next() < ec.magnetChance * luck) spawnPickup(world, 'magnet', e.x, e.y, 0);
    return;
  }
  if (e.credit > 0 && rng.next() < e.credit * pace) {
    const v = creditValue(world, rng.int(pc.creditValue[0], pc.creditValue[1]));
    if (v > 0) dropCredit(world, e.x, e.y, v);
  }
  const roll = rng.next();
  if (roll < pc.healChance * luck) spawnPickup(world, 'heal', e.x, e.y, 0);
  else if (roll < (pc.healChance + pc.magnetChance) * luck) spawnPickup(world, 'magnet', e.x, e.y, 0);
}

function magnetizeAll(world) {
  const pool = world.pickups;
  for (let i = 0; i < pool.count; i++) {
    const pk = pool.items[i];
    if (pk.alive && pk.kind === 'xp') pk.magnetized = true;
  }
}

function collect(world, pk) {
  const p = world.player;
  pk.alive = false;
  switch (pk.kind) {
    case 'xp': {
      const v = pk.value * world.stats.xpGain;
      gainXp(world, v);
      world.events.emit('xp', pk.x, pk.y, pk.value, pk.tier, 0, null);
      break;
    }
    case 'credit': {
      if (!(pk.value > 0)) break; // 2.1.2: an unseen coin of the daily (dropCredit)
      // 2.3 C: the abyss pays its wage only. No coin or cache drops there, so one that lies there all the same (a
      // forged snapshot) banks nothing – else it would pay beside the wage (world.credits = abyss.wage, snapshot.js)
      if (world.abyss) break;
      // 2.2 A: what it banked – nothing banked, nothing shown
      const v = bankCredits(world, pk.value);
      if (v > 0) world.events.emit('credit', pk.x, pk.y, v, pk.tier, 0, null);
      break;
    }
    case 'chest': {
      // bonus credits now, the card offer ('TRUHE') opens at the end of the step (upgrades.checkChest)
      // 2.2 A: what it banked. 2.3 C: nothing in the abyss, whatever the chest carries (its own are worth 0)
      const v = world.abyss ? 0 : bankCredits(world, pk.value);
      world.pendingChests++;
      world.events.emit('chest', pk.x, pk.y, v, 0, 0, null);
      break;
    }

    case 'heal': {
      const healed = healPlayer(world, p.maxHp * CONFIG.pickups.healAmount);
      world.events.emit('heal', pk.x, pk.y, Math.round(healed), 0, 0, null);
      break;
    }
    case 'magnet':
      magnetizeAll(world);
      world.events.emit('magnet', pk.x, pk.y, 0, 0, 0, null);
      break;
    default:
      break;
  }
}

/** Merges far, idle XP crystals into a few anchors (runs only when the pool is crowded). */
function mergeFarCrystals(world) {
  const pool = world.pickups;
  const pc = CONFIG.pickups;
  const p = world.player;
  const far2 = pc.mergeFarDist * pc.mergeFarDist;
  const mr2 = pc.mergeRadius * pc.mergeRadius;
  let n = 0;
  for (let i = 0; i < pool.count; i++) {
    const pk = pool.items[i];
    if (!pk.alive || pk.kind !== 'xp' || pk.magnetized) continue;
    const dx = pk.x - p.x;
    const dy = pk.y - p.y;
    if (dx * dx + dy * dy < far2) continue;
    let best = null;
    let bestD = Infinity;
    for (let k = 0; k < n; k++) {
      const a = anchors[k];
      const ax = a.x - pk.x;
      const ay = a.y - pk.y;
      const d2 = ax * ax + ay * ay;
      if (d2 < bestD) {
        bestD = d2;
        best = a;
      }
    }
    if (best !== null && (bestD < mr2 || n >= MAX_ANCHORS)) {
      setXpValue(best, best.value + pk.value);
      pk.alive = false;
    } else if (n < MAX_ANCHORS) {
      anchors[n++] = pk;
    }
  }
  for (let k = 0; k < n; k++) anchors[k] = null;
}

export function updatePickups(world, dt) {
  const pool = world.pickups;
  const items = pool.items;
  const pc = CONFIG.pickups;
  const p = world.player;
  const px = p.x;
  const py = p.y;
  const mag = world.stats.magnet;
  const mag2 = mag * mag;
  const accel = pc.magnetAccel * dt;
  const maxSp = pc.magnetMaxSpeed;
  const scatter = Math.exp(-pc.scatterDamp * dt);
  const needHeal = p.hp < p.maxHp;
  const alive = p.alive;

  for (let i = 0; i < pool.count; i++) {
    const pk = items[i];
    if (!pk.alive) continue;
    pk.t += dt;
    let dx = px - pk.x;
    let dy = py - pk.y;
    let d2 = dx * dx + dy * dy;
    if (!pk.magnetized) {
      if (alive && d2 < mag2 && (pk.kind !== 'heal' || needHeal)) pk.magnetized = true;
      else {
        pk.x += pk.vx * dt;
        pk.y += pk.vy * dt;
        pk.vx *= scatter;
        pk.vy *= scatter;
      }
    }
    if (pk.magnetized && pk.kind === 'heal' && !needHeal) {
      pk.magnetized = false; // full HP again: leave the repair kit for later
      pk.vx = 0;
      pk.vy = 0;
    }
    if (pk.magnetized) {
      const d = Math.sqrt(d2) || 0.001;
      let sp = Math.sqrt(pk.vx * pk.vx + pk.vy * pk.vy) + accel;
      if (sp > maxSp) sp = maxSp;
      pk.vx = (dx / d) * sp;
      pk.vy = (dy / d) * sp;
      const step = sp * dt;
      if (step >= d) {
        pk.x = px;
        pk.y = py;
      } else {
        pk.x += pk.vx * dt;
        pk.y += pk.vy * dt;
      }
      dx = px - pk.x;
      dy = py - pk.y;
      d2 = dx * dx + dy * dy;
    }
    if (!alive) continue;
    const cr = p.r + pk.r + pc.collectPad;
    if (d2 < cr * cr && (pk.kind !== 'heal' || needHeal)) collect(world, pk);
  }

  world.mergeT -= dt;
  if (world.mergeT <= 0) {
    world.mergeT = pc.mergeInterval;
    if (pool.count > pool.capacity * pc.mergeAt) mergeFarCrystals(world);
  }
}
