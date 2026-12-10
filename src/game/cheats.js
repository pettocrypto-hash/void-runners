// Debug cheats (ARCHITECTURE §5.1 / §9). Pure sim functions; the debug panel calls them.
// 2.2 A security review N-S1: every cheat makes an abyss run a test run (markTest) – not only the depth jump.
import { CONFIG } from '../config.js';
import { gainXp } from './player.js';
import { killEnemy } from './combat.js';
import { spawnEnemy } from './enemies.js';
import { spawnPointAt, skipDirectorEvents } from './spawner.js';
import { addWeapon, checkLevelUp, evolveWeapon, findWeapon, isWeaponUnlocked, setPassiveLevel, setWeaponLevel } from './upgrades.js';
import { openPortalNow, skipPortalSchedule } from './extraction.js';
import { skipBossSchedule, spawnAbyssBosses, spawnBossNow } from './bosses.js';
import { spawnBossLoot } from './pickups.js';
import { abyssEndDepth, abyssHasMini, abyssMinisDue, bankCredits, depthStart } from './abyss.js';
import { checkPact, dealPacts } from './pacts.js';

const spot = { x: 0, y: 0 };

/**
 * A cheat ran on this world: an abyss run counts as a test from now on (world.abyss.dev → summary.abyssDev: never
 * online), whichever cheat it was. Every cheat calls it first; abyssDepth marks once it jumped. A normal run has no
 * abyss block: nothing changes there. Not exported – main.js binds every export of this module as a cheat.
 */
function markTest(world) {
  if (world.abyss) world.abyss.dev = true;
}

export function toggleGod(world) {
  markTest(world);
  world.debug.god = !world.debug.god;
  if (world.debug.god && world.player.hp < 1) world.player.hp = 1;
  return world.debug.god;
}

/** Grants n level-ups (cards are offered right away when the run is playing). */
export function levelUp(world, n = 1) {
  markTest(world);
  for (let i = 0; i < n; i++) gainXp(world, Math.max(0, world.xpToNext - world.xp));
  checkLevelUp(world);
  return world.level;
}

export function addCredits(world, n) {
  markTest(world);
  bankCredits(world, n); // 2.2 A: the one bank path (2.3 C: no cap in the abyss – but the run is a test run now)
  return world.credits;
}

/** Jumps the director forward by s seconds (difficulty only; skipped events, portals and bosses never come). */
export function skipTime(world, s) {
  markTest(world);
  world.time += Math.max(0, s);
  skipDirectorEvents(world);
  skipPortalSchedule(world);
  skipBossSchedule(world);
  return world.time;
}

/** Kills every enemy (with loot, without splitting). Returns the count. */
export function killAll(world) {
  markTest(world);
  const pool = world.enemies;
  let n = 0;
  for (let i = 0; i < pool.count; i++) {
    const e = pool.items[i];
    if (!e.alive) continue;
    killEnemy(world, e, false);
    n++;
  }
  pool.sweep();
  return n;
}

/** Spawns n enemies of `type` just outside the view (elite optional). */
export function spawn(world, type, n = 1, elite = false) {
  markTest(world);
  if (!CONFIG.enemies[type]) return 0;
  let k = 0;
  for (let i = 0; i < n; i++) {
    spawnPointAt(world, world.rngAI.angle(), 0, spot);
    if (spawnEnemy(world, type, spot.x, spot.y, elite, false, null) === null) break;
    k++;
  }
  return k;
}

/** Gives every weapon at max level (evolve = true also evolves them). */
export function maxWeapons(world, evolve = false) {
  markTest(world);
  for (const id in CONFIG.weapons) {
    if (!isWeaponUnlocked(world, id)) continue;
    let w = findWeapon(world, id);
    if (w === null) w = addWeapon(world, id);
    if (w === null) continue;
    setWeaponLevel(world, w, CONFIG.weapons[id].maxLevel);
    if (evolve) evolveWeapon(world, w);
  }
  return world.weapons.length;
}

/** Evolves every owned weapon (adds the required passive when missing). */
export function evolveAll(world) {
  markTest(world);
  for (let i = 0; i < world.weapons.length; i++) {
    const w = world.weapons[i];
    const cfg = CONFIG.weapons[w.id];
    if (!cfg.evolution || w.evolved) continue;
    if (!world.passives[cfg.evolution.requires]) setPassiveLevel(world, cfg.evolution.requires, 1);
    setWeaponLevel(world, w, cfg.maxLevel);
    evolveWeapon(world, w);
  }
  return world.evolutions.length;
}

export function heal(world) {
  markTest(world);
  world.player.hp = world.player.maxHp;
  return world.player.hp;
}

/** Opens a regular extraction portal near the player now (replaces an open one). Returns the portal. */
export function openPortal(world) {
  markTest(world);
  return openPortalNow(world);
}

/** Spawns the mini-boss ('mini', JÄGER) or this zone's boss ('zone') beside the screen. Returns the boss or null. */
export function spawnBoss(world, kind = 'mini') {
  markTest(world);
  return spawnBossNow(world, kind);
}

/**
 * 2.2 A (debug key '0', PLAN-2.2.md §6, decision 8): DER ABGRUND n depths on (default 1) – each to the end of its depth
 * at once, into the gate when that depth ends a block (its boss comes now; the jump stops there until it dies). The
 * time moves along as with skipTime (the abyss clock never runs ahead of world.time); skipped depths bring no
 * mini-boss, the depth jumped into brings its own at once. The run counts as a test from then on (world.abyss.dev →
 * summary.abyssDev: never online). Only while playing. Returns the depth, or false (no abyss run, not playing, a gate
 * open, nothing moved).
 */
export function abyssDepth(world, n = 1) {
  const ab = world.abyss;
  if (!ab || world.state !== 'playing') return false;
  const steps = Math.max(1, Math.floor(+n) || 1);
  let moved = 0;
  let advanced = false;
  for (let i = 0; i < steps && ab.gate === 0; i++) {
    const skip = depthStart(ab.depth + 1) - ab.clock; // 2.3 B: the depth's end on the clock (fast from fast.from)
    if (skip > 0) skipTime(world, skip);
    const d = ab.depth;
    abyssEndDepth(world);
    if (world.time < ab.clock) world.time = ab.clock; // a rounding step of the sum: never behind the abyss clock
    advanced = ab.depth > d;
    moved++;
  }
  if (moved === 0) return false;
  ab.dev = true;
  // the mini-bosses of the depths jumped over never come – only the one of the depth jumped into
  const due = abyssMinisDue(ab.depth) - (advanced && abyssHasMini(ab.depth) ? 1 : 0);
  if (ab.minis < due) ab.minis = due;
  spawnAbyssBosses(world);
  return ab.depth;
}

/**
 * Drops a boss chest on the player (collected next step: bonus credits + chest offer). Returns the pickup. 2.3 C: in
 * the abyss a chest is worth 0, as a boss's there (only its cards).
 */
export function giveChest(world) {
  markTest(world);
  const p = world.player;
  const value = world.abyss ? 0 : Math.max(1, Math.round(CONFIG.bosses.hunter.chestCredits * world.stats.creditGain * world.mods.credits * (world.mods.cache ?? 1)));
  return spawnBossLoot(world, 'chest', p.x, p.y, value);
}

/**
 * 2.3 D (__vr.abyssPact): the pacts' offer now, as after a warden (pacts.dealPacts, drawn from world.rngAbyss) – the
 * run waits for the choice at once (state 'pact'). The run counts as a test from then on. Only in an abyss run while
 * playing without an open offer; → the offer, or null (none: not an abyss run, not playing, every pact taken).
 */
export function abyssPact(world) {
  markTest(world);
  const ab = world.abyss;
  if (!ab || world.state !== 'playing' || ab.offer !== null) return null;
  const offer = dealPacts(world);
  if (offer !== null) checkPact(world);
  return offer;
}
