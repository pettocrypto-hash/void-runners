// Combat: damage to enemies (crits from world.rng, knockback, hit flash, 'hit' events) and kills
// (loot, combo, enemyKills, splitter children, 'kill' event with flags).
import { CONFIG } from '../config.js';
import { TAU } from '../core/math.js';
import { dropLoot } from './pickups.js';
import { spawnEnemy } from './enemies.js';
import { bossKilled } from './bosses.js';
import { abyssKillHeal } from './abyss.js';

/** Result of the last damageEnemy() call: true when it was a critical hit. */
export const lastHit = { crit: false, killed: false, dealt: 0 };

// 2.0.1: HP left below this after a hit is float noise of an exact kill and counts as 0. Hits keep their
// fraction (2.0 QA), so 25 hits of 7.2 on 180 HP left 4.4e-14 HP: the enemy walked and shot on until the
// next hit (up to 1.5 s measured). A hit takes at least 1 HP, so real HP is never this small; no rng draw.
const DEAD_HP = 1e-6;

/**
 * Damages enemy `e` by `amount` (already multiplied by stats.damage; a boss or mini-boss takes it
 * × stats.bossDamage on top – 2.0 Phase 6, the shop's Bossbrecher, 1 without it). (kx, ky) is the knockback
 * direction (any length, normalised here), `kb` the knockback speed, `src` the WeaponInstance
 * (its `damage` counter is credited). Returns the damage dealt (≤ the HP the enemy had left).
 * 2.0 QA: a hit is never rounded (at least 1). One Kernboost level adds 0.2–0.5 to a typical hit, which
 * Math.round swallowed – the bought damage changed nothing per hit. The fraction stays on e.hp; only
 * what is shown is rounded (fx damage numbers, the RunSummary totals).
 */
export function damageEnemy(world, e, amount, kx, ky, kb, src = null) {
  if (!e.alive) return 0;
  const s = world.stats;
  const crit = world.rng.next() < s.crit;
  const base = e.boss > 0 ? amount * s.bossDamage : amount;
  let dmg = crit ? base * s.critMult : base;
  // 2.0: a shielded boss (PHALANX) blocks most of a hit that comes from its front – the source lies
  // against the knockback direction (kx, ky); a hit without a direction counts as unshielded
  const sh = e.boss > 0 && e.cfg ? e.cfg.shield : null;
  if (sh && (kx !== 0 || ky !== 0)) {
    const l = Math.sqrt(kx * kx + ky * ky);
    if ((-kx * Math.cos(e.face) - ky * Math.sin(e.face)) / l > Math.cos(sh.arc)) {
      dmg *= 1 - sh.block;
      if (e.blockT <= 0) {
        e.blockT = 0.12;
        world.events.emit('block', e.x + Math.cos(e.face) * e.r, e.y + Math.sin(e.face) * e.r, 0, 0, 0, null);
      }
    }
  }
  if (dmg < 1) dmg = 1;
  const before = e.hp;
  e.hp -= dmg;
  e.flash = 0.12;
  const dealt = dmg < before ? dmg : before;
  world.damageDealt += dealt;
  // 2.0 QA: the whole hit, overkill included (results screen). damageDealt stops at the HP that spawned,
  // so a stronger build showed the same or less "Schaden" – the player's report on Kernboost
  world.damageOutput += dmg;
  if (src !== null) src.damage += dealt;
  world.events.emit('hit', e.x, e.y - e.r * 0.6, dmg, crit ? 1 : 0, 0, e.color);
  if (kb > 0) {
    const l = Math.sqrt(kx * kx + ky * ky);
    if (l > 0) {
      const f = (kb * s.knockback * (1 - e.kbRes)) / l;
      e.kbx += kx * f;
      e.kby += ky * f;
    }
  }
  lastHit.crit = crit;
  lastHit.dealt = dealt;
  lastHit.killed = false;
  if (e.hp < DEAD_HP) {
    killEnemy(world, e, true);
    lastHit.killed = true;
  }
  return dealt;
}

/** Kills `e`: loot (bosses: chest, credit cache, XP, final portal via bosses.js), counters, combo, splitter children, 'kill' event. */
export function killEnemy(world, e, allowSplit = true) {
  if (!e.alive) return;
  e.alive = false;
  e.hp = 0;
  e.tele = 0;
  world.kills++;
  world.enemyKills[e.type] = (world.enemyKills[e.type] || 0) + 1;
  const combo = world.combo;
  combo.count++;
  combo.timer = CONFIG.combo.window;
  if (combo.count > combo.best) combo.best = combo.count;
  if (e.boss > 0) bossKilled(world, e);
  else dropLoot(world, e);
  if (world.abyss) {
    // 2.3 D (Blutdurst): every kill heals a share of the max HP – its only heal (× the heal load from its depth on)
    const k = abyssKillHeal(world);
    const p = world.player;
    if (k > 0 && p.alive && p.hp > 0 && p.hp < p.maxHp) p.hp = Math.min(p.maxHp, p.hp + p.maxHp * k);
  }
  const flags = (e.elite ? 1 : 0) | (e.boss === 1 ? 2 : 0) | (e.boss === 2 ? 4 : 0);
  world.events.emit('kill', e.x, e.y, e.r, flags, 0, e.color);

  const c = e.cfg;
  if (allowSplit && c.splitMax > 0 && !e.child) {
    const rng = world.rngAI; // depends on what the player kills: keep it off rngSpawn
    const n = rng.int(c.splitMin, c.splitMax) + (e.elite ? 2 : 0);
    const a0 = rng.angle();
    for (let i = 0; i < n; i++) {
      const a = a0 + (i * TAU) / n;
      const ch = spawnEnemy(world, c.childType, e.x + Math.cos(a) * e.r * 0.7, e.y + Math.sin(a) * e.r * 0.7, false, true, c);
      if (ch === null) break;
      ch.kbx = Math.cos(a) * 160;
      ch.kby = Math.sin(a) * 160;
      ch.spawnT = 0.35; // already "materialised": skip most of the fade-in
    }
  }
}
