// Debug cheats (ARCHITECTURE §5.1 / §9). Pure sim functions; the debug panel calls them.
import { CONFIG } from '../config.js';
import { gainXp } from './player.js';
import { killEnemy } from './combat.js';
import { spawnEnemy } from './enemies.js';
import { spawnPointAt, skipDirectorEvents } from './spawner.js';
import { addWeapon, checkLevelUp, evolveWeapon, findWeapon, isWeaponUnlocked, setPassiveLevel, setWeaponLevel } from './upgrades.js';
import { openPortalNow, skipPortalSchedule } from './extraction.js';
import { skipBossSchedule, spawnBossNow } from './bosses.js';
import { spawnBossLoot } from './pickups.js';

const spot = { x: 0, y: 0 };

export function toggleGod(world) {
  world.debug.god = !world.debug.god;
  if (world.debug.god && world.player.hp < 1) world.player.hp = 1;
  return world.debug.god;
}

/** Grants n level-ups (cards are offered right away when the run is playing). */
export function levelUp(world, n = 1) {
  for (let i = 0; i < n; i++) gainXp(world, Math.max(0, world.xpToNext - world.xp));
  checkLevelUp(world);
  return world.level;
}

export function addCredits(world, n) {
  world.credits += n;
  return world.credits;
}

/** Jumps the director forward by s seconds (difficulty only; skipped events, portals and bosses never come). */
export function skipTime(world, s) {
  world.time += Math.max(0, s);
  skipDirectorEvents(world);
  skipPortalSchedule(world);
  skipBossSchedule(world);
  return world.time;
}

/** Kills every enemy (with loot, without splitting). Returns the count. */
export function killAll(world) {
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
  world.player.hp = world.player.maxHp;
  return world.player.hp;
}

/** Opens a regular extraction portal near the player now (replaces an open one). Returns the portal. */
export function openPortal(world) {
  return openPortalNow(world);
}

/** Spawns the mini-boss ('mini', JÄGER) or this zone's boss ('zone') beside the screen. Returns the boss or null. */
export function spawnBoss(world, kind = 'mini') {
  return spawnBossNow(world, kind);
}

/** Drops a boss chest on the player (collected next step: bonus credits + chest offer). Returns the pickup. */
export function giveChest(world) {
  const p = world.player;
  const value = Math.max(1, Math.round(CONFIG.bosses.hunter.chestCredits * world.stats.creditGain * world.mods.credits * (world.mods.cache ?? 1)));
  return spawnBossLoot(world, 'chest', p.x, p.y, value);
}
