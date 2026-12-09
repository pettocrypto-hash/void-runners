// 2.2 A: DER ABGRUND (CONFIG.abyss, PLAN-2.2.md §1, ARCHITECTURE.md §39) – the endless mode. An abyss run is a normal
// run with the shop at the values of ION-STURM at heat 0 (world.mods), in a zone of its own (world.zone =
// CONFIG.abyss.zone: the enemies of all four zones mixed, no zone boss, no storm of its own), without planned portals
// and without the normal boss schedule (world.nextPortalAt = nextMiniBossAt = Infinity). Pure simulation: no DOM, no
// Math.random, no Date; this module draws nothing (the depth bosses' spots come from world.rngAbyss in bosses.js).
//
// world.abyss (null in every other run):
//   depth    the depth being played: 1, 2, …
//   clock    s on the abyss clock: depth d runs from every × (d − 1) to every × d. It stands while gate > 0 (time spent
//            on a depth boss brings no depth) – so clock ≤ world.time
//   gate     the block whose depth boss is due or alive: from the end of the block's last depth (depth = block × gate)
//            until that boss dies, else 0. The boss waits for a free boss slot (bosses.js spawnAbyssBosses)
//   bosses   depth bosses killed (= floor((depth − 1) / block))
//   minis    mini-bosses that came due: one at the start of every depth but the first of a block (abyssMinisDue). A
//            mini that finds every boss slot taken is skipped, like a scheduled one in a normal run
//   cap      the credits the run can bank (CONFIG.abyss.creditCap); capHit: they were reached (event 'abyssCap' once;
//            the coins and caches still on the field go with it – bankCredits)
//   stormOn  ION-STURM's storm rages (depth ≥ CONFIG.abyss.stormFrom; hazards.updateStorm)
//   f        the depth's factors (abyssFactors): hp, damage, rate, alive, speed – the director's values × these
//            (spawner.updateDirectorValues), a mini-boss's HP and damage × f.hp / f.damage
//   dev      a test run, never online (summary.abyssDev): started as one (createWorld({ abyss: { dev: true } })) or a
//            debug cheat ran on it – any of cheats.js, the depth jump once it jumped (security review N-S1)
// The step (updateAbyss) runs in stepWorld before updateBosses, which spawns what came due in the same step; a depth
// boss's death (bosses.bossKilled → abyssBossDown) opens the golden portal – the abyss's only exit – and starts the
// next depth at once. Snapshot rules: snapshot.js (abyssWorldOk).
// Events: 'abyssDepth' (a = the new depth), 'abyssGate' (a = the block, ref = the boss name; bosses.js, just before
// the usual 'spawnBoss' of kind 2), 'abyssCap' (a = the cap).
import { CONFIG } from '../config.js';

/** The zone whose values an abyss run plays at (world.mods, the storm, zoneIndex in the summary): ION-STURM. */
export const ABYSS_ZONE = 3;

/**
 * The factors of depth `depth` (into `out`): n = depth − curve.after and L = depth − late.after (never below 0) –
 * hp = curve.hp^n · late.hp^L, damage = curve.damage^n · late.damage^L, rate / alive / speed = curve.x^n up to their cap.
 * Depth 1 … curve.after: all 1.
 */
export function abyssFactors(depth, out = { hp: 1, damage: 1, rate: 1, alive: 1, speed: 1 }) {
  const c = CONFIG.abyss.curve;
  const l = CONFIG.abyss.late;
  const n = Math.max(0, depth - c.after);
  const L = Math.max(0, depth - l.after);
  out.hp = Math.pow(c.hp, n) * Math.pow(l.hp, L);
  out.damage = Math.pow(c.damage, n) * Math.pow(l.damage, L);
  out.rate = Math.min(c.rateMax, Math.pow(c.rate, n));
  out.alive = Math.min(c.aliveMax, Math.pow(c.alive, n));
  out.speed = Math.min(c.speedMax, Math.pow(c.speed, n));
  return out;
}

/** True when depth `d` starts with a mini-boss: every depth but the first of a block (and the very first). */
export function abyssHasMini(d) {
  return d > 1 && d % CONFIG.abyss.block !== 1;
}

/** Mini-bosses that came due by depth `d`: one per depth 2 … d, but the first depth of a block brings none. */
export function abyssMinisDue(d) {
  return d - 1 - Math.floor((d - 1) / CONFIG.abyss.block);
}

/**
 * The depth boss of block `gate` (1, 2, …): bosses[(gate − 1) % n] at zone 4's boss values (mods.bossHp, bossRate,
 * bossDamage), its HP × hpScale, its damage × dmg, its pattern rate × rateMul – each 1 + k × (gate − 1).
 */
export function abyssGateBoss(gate) {
  const A = CONFIG.abyss;
  const g = gate - 1;
  return {
    type: A.bosses[g % A.bosses.length],
    rep: 0,
    hpScale: 1 + A.boss.hp * g,
    dmg: 1 + A.boss.damage * g,
    rateMul: 1 + A.boss.rate * g,
  };
}

/** world.abyss of a new abyss run (dev: started as a test run). */
export function createAbyss(dev) {
  const A = CONFIG.abyss;
  return {
    depth: 1,
    clock: 0,
    gate: 0,
    bosses: 0,
    minis: 0,
    cap: A.creditCap,
    capHit: false,
    stormOn: 1 >= A.stormFrom,
    f: abyssFactors(1),
    dev: dev === true,
  };
}

function nextDepth(world, ab) {
  ab.depth++;
  abyssFactors(ab.depth, ab.f);
  ab.stormOn = ab.depth >= CONFIG.abyss.stormFrom;
  const p = world.player;
  world.events.emit('abyssDepth', p.x, p.y, 0, ab.depth, 0, null);
}

/** The clock reached the end of the depth: the gate when the depth ends a block (the clock stands there), else the next depth. */
function endDepth(world, ab) {
  const A = CONFIG.abyss;
  if (ab.depth % A.block === 0) {
    ab.gate = ab.depth / A.block;
    ab.clock = A.every * ab.depth; // exactly the end of the block: snapshot.js checks it
  } else nextDepth(world, ab);
}

/** Step (stepWorld, before updateBosses): the abyss clock and the depths. */
export function updateAbyss(world, dt) {
  const ab = world.abyss;
  if (!ab || ab.gate > 0) return;
  ab.clock += dt;
  if (ab.clock >= CONFIG.abyss.every * ab.depth) endDepth(world, ab);
}

/** bosses.bossKilled: the depth boss of the gate died – its golden portal opens there, the next depth starts now. */
export function abyssBossDown(world) {
  const ab = world.abyss;
  if (!ab || !(ab.gate > 0)) return false;
  ab.bosses++;
  ab.gate = 0;
  nextDepth(world, ab);
  return true;
}

/**
 * cheats.abyssDepth: the clock straight to the end of the depth (the caller moved world.time along) – into the gate
 * or to the next depth. False while a gate is open (its boss has to die).
 */
export function abyssEndDepth(world) {
  const ab = world.abyss;
  if (!ab || ab.gate > 0) return false;
  ab.clock = CONFIG.abyss.every * ab.depth;
  endDepth(world, ab);
  return true;
}

/** Credits the run can still bank: Infinity outside the abyss, else what is left up to the cap. */
export function creditRoom(world) {
  const ab = world.abyss;
  if (!ab) return Infinity;
  const room = ab.cap - world.credits;
  return room > 0 ? room : 0;
}

/**
 * 2.2 A security review L-S2: the cap was just reached – the coins and caches still on the field could bank nothing
 * any more (collecting one took it for 0 without a word, and the bot still went for them), so they go with the cap.
 * Chests stay: their card offer still opens. Pool order, no draw – the same in every replay; like any pickup killed
 * mid-step, they leave the pool at its sweep (core/pool.js).
 */
function clearCoins(world) {
  const pool = world.pickups;
  for (let i = 0; i < pool.count; i++) {
    const pk = pool.items[i];
    if (pk.alive && pk.kind === 'credit') pk.alive = false;
  }
}

/**
 * The one way the run banks credits (coins, boss caches, chests, credit cards, the debug cheat) → what it banked. A
 * normal run banks all of `n`, exactly as before (world.credits += n). The abyss banks at most up to its cap (PLAN-2.2.md
 * §6, decision 2: never more than a zone-4 run) and says so once: capHit, event 'abyssCap' – and the coins and caches
 * still on the field go (clearCoins). Only a real amount banks there: NaN, ±Infinity, a non-number, 0 or less → 0.
 */
export function bankCredits(world, n) {
  const ab = world.abyss;
  if (!ab) {
    world.credits += n;
    return n;
  }
  // 2.2 A security review L-S1: NaN failed `n < room` below and banked the whole room, capHit included
  if (!Number.isFinite(n) || n <= 0) return 0;
  const room = creditRoom(world);
  const v = n < room ? n : room;
  if (v > 0) world.credits += v;
  if (!ab.capHit && world.credits >= ab.cap) {
    ab.capHit = true;
    clearCoins(world);
    const p = world.player;
    world.events.emit('abyssCap', p.x, p.y, 0, ab.cap, 0, null);
  }
  return v > 0 ? v : 0;
}

/** True when the abyss run banks no more credits (no coin drops, no credit card; bosses.js, pickups.js, upgrades.js). */
export function abyssCapped(world) {
  const ab = world.abyss;
  return !!ab && ab.capHit === true;
}
