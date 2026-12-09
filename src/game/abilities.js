// 2.0 Phase 5: special abilities NEON NOVA, PHANTOM DASH and VOID STORM (CONFIG.abilities).
//
//   ABILITY_IDS                    = CONFIG.abilities.order (['nova', 'dash', 'storm']; input id = index + 1)
//   abilityReady(world, key)       state 'playing', player alive, cooldown 0
//   useAbility(world, key) → bool  fires it now (false: not ready / unknown key); stepWorld does the same
//                                  for input.ab (0 none, 1 nova, 2 dash, 3 storm), once per step
//
// world.abilities (plain numbers, the run snapshot serialises it generically):
//   { nova|dash|storm: { level, cd (s until ready, 0 = ready), max (full cooldown of that level; from
//     the first use on × stats.abilityCooldown, the shop's Spezialkern – cd / max stays the HUD ring) },
//     dashT (s of dash left), dashX, dashY (unit direction), dashSeq (dashes so far; enemy.dashHit),
//     stormT (s of vortex left), stormX, stormY (its fixed centre), stormAcc (s since the last tick),
//     used: { nova, dash, storm } }
// Level L (opts.meta.abilities, 1 … maxLevel, daily always 1): cooldown × (1 + cooldownPerLevel × (L − 1)),
// damage × (1 + damagePerLevel × (L − 1)); the damage also scales with the run like the ION-STURM strikes
// (× director.hpMul × mods.hp) and with the build (× stats.damage); bosses take it on a fixed scale (2.0.4,
// bossScale: director up to CONFIG.abilities.bossDirector, zone and heat like their own HP; the daily keeps the
// 2.0.3 rule). Every hit goes through damageEnemy
// (crits, PHALANX shield: the knockback direction points away from the source).
// Events: 'ability' (player, v radius | distance, a id 1…3, b level), 'abilityReady' (player, a id,
// b level), 'voidTick' (centre, v radius, a enemies hit), 'dashHit' (enemy, v damage dealt, ref colour),
// 'abilityMaster' (centre, v radius, a id, b enemies hit).
// Master level (maxLevel, CONFIG.abilities[id].master – plan Phase 5 "Zusatzeffekt"): NOVA Nachbeben
// (a second wave master.delay s later at the cast spot, novaEchoT / novaX / novaY), DASH Phantomschlag
// (a shock wave where the dash ends), STORM Kollaps (one heavy hit at the vortex's end that throws the
// gathered horde out). The daily plays at level 1, so never there.
// Pure: no Math.random/Date/DOM. No grid queries either: useAbility may run between steps, and a restored
// world rebuilds the grid only inside stepWorld.
import { CONFIG } from '../config.js';
import { damageEnemy } from './combat.js';
import { clearEnemyBullets } from './enemies.js';
import { segDist2 } from './hazards.js';

const AC = CONFIG.abilities;
export const ABILITY_IDS = AC.order;
const EPS = 1e-9;

// 2.0.4 balance (user feedback 04.12.2026: the bosses fell at the first try): ability damage follows the horde's
// HP (× director.hpMul × mods.hp), a boss's HP only zone and heat (mods.bossHp / miniHp) – late in a run and in
// the higher zones an ability took far more of a boss than early in zone 1 (one VOID STORM 12–23 % of TEMPEST).
// Against bosses the director counts up to AC.bossDirector, and zone and heat count like the boss's own HP, so a
// hit takes the same share of a boss everywhere (same base HP). The horde is unchanged; bossDirector 0: off.
// 2.2 A: in the abyss also × the boss's own HP scale (its slot's hpScale: a depth boss's block, a mini-boss's depth),
// so a hit takes the same share of a depth boss in every block. Exported for tests/abyss-sim.test.mjs.
export function bossScale(world, e) {
  // 2.0.4 review: the daily keeps the 2.0.3 rule – 2.0.1–2.0.3 still post to the same daily boards (worker
  // MIN_VERSION 2.0.1), and the daily promises the same world for all (zones[].dailyBossHpMul likewise)
  if (world.daily) return 1;
  const d = world.director.hpMul;
  const m = world.mods;
  if (!(e.boss > 0) || !(AC.bossDirector > 0) || !(d > 0) || !(m.hp > 0)) return 1;
  const k = (Math.min(AC.bossDirector, d) / d) * ((e.boss === 2 ? m.bossHp : m.miniHp) / m.hp);
  if (!world.abyss) return k;
  const s = world.bossState.slots[e.bossSlot];
  return s && s.e === e && s.hpScale > 0 ? k * s.hpScale : k;
}

/** Level of ability `key` from MetaBonuses (meta.abilities[key]), clamped to 1 … maxLevel (default 1). */
export function abilityLevel(meta, key) {
  const src = meta && meta.abilities && typeof meta.abilities === 'object' ? meta.abilities[key] : 1;
  const l = Math.floor(+src);
  if (!(l >= 1)) return 1;
  return l > AC.maxLevel ? AC.maxLevel : l;
}

/** Full cooldown (s) of ability `key` at `level`. */
export function abilityCooldown(key, level) {
  const c = AC[key];
  return c.cooldown * (1 + c.cooldownPerLevel * (level - 1));
}

/** Damage of ability `key` at `level` right now (per hit / per storm tick). */
export function abilityDamage(world, key, level) {
  const c = AC[key];
  return c.damage * (1 + c.damagePerLevel * (level - 1)) * world.director.hpMul * world.mods.hp * world.stats.damage;
}

function slot(meta, key, locked) {
  if (locked) return { level: 0, cd: 0, max: 0 }; // 2.0: not unlocked yet – no button, never ready
  const level = abilityLevel(meta, key);
  return { level, cd: 0, max: abilityCooldown(key, level) };
}

/**
 * world.abilities for a new run (meta: MetaBonuses or null; the daily passes null → level 1). locked: ids the
 * player has not unlocked yet (shop.js lockedAbilities; level 0). Headless runs and tests pass none: all three.
 */
export function createAbilities(meta, locked) {
  const lk = Array.isArray(locked) ? locked : [];
  return {
    nova: slot(meta, 'nova', lk.indexOf('nova') >= 0),
    dash: slot(meta, 'dash', lk.indexOf('dash') >= 0),
    storm: slot(meta, 'storm', lk.indexOf('storm') >= 0),
    dashT: 0,
    dashX: 0,
    dashY: 0,
    dashSeq: 0,
    stormT: 0,
    stormX: 0,
    stormY: 0,
    stormAcc: 0,
    novaEchoT: 0, // 2.0 QA: s until NOVA's Nachbeben (master level), at novaX / novaY
    novaX: 0,
    novaY: 0,
    used: { nova: 0, dash: 0, storm: 0 },
  };
}

/** True when ability slot `s` of `key` is at the master level and the config has a master effect. */
function master(key, s) {
  return s.level >= AC.maxLevel && AC[key].master !== null && typeof AC[key].master === 'object';
}

/**
 * One shock wave of a master effect: damage and knockback (away from the centre) on every enemy inside
 * R; event 'abilityMaster'. Returns the enemies hit.
 */
function masterWave(world, id, x, y, R, dmg, knockback) {
  const en = world.enemies;
  const n = en.count;
  let hits = 0;
  for (let i = 0; i < n; i++) {
    const e = en.items[i];
    if (!e.alive) continue;
    let dx = e.x - x;
    const dy = e.y - y;
    const rr = R + e.r;
    if (dx * dx + dy * dy >= rr * rr) continue;
    if (dx === 0 && dy === 0) dx = 1;
    damageEnemy(world, e, dmg * bossScale(world, e), dx, dy, knockback, null);
    hits++;
  }
  world.events.emit('abilityMaster', x, y, R, id, hits, null);
  return hits;
}

function known(key) {
  return typeof key === 'string' && ABILITY_IDS.indexOf(key) >= 0;
}

/** True when ability `key` can fire now: state 'playing', player alive, cooldown 0. */
export function abilityReady(world, key) {
  const ab = world.abilities;
  if (!ab || !known(key)) return false;
  const p = world.player;
  return world.state === 'playing' && p.alive && p.hp > 0 && ab[key].level > 0 && ab[key].cd <= 0;
}

/** Fires ability `key` (one use, starts its cooldown). Returns false when it is not ready. */
export function useAbility(world, key) {
  if (!abilityReady(world, key)) return false;
  const ab = world.abilities;
  const s = ab[key];
  const p = world.player;
  const id = ABILITY_IDS.indexOf(key) + 1;
  // 2.0 Phase 6: the cooldown starts × stats.abilityCooldown (Spezialkern, 1 without it)
  s.max = abilityCooldown(key, s.level) * world.stats.abilityCooldown;
  s.cd = s.max;
  ab.used[key]++;
  if (key === 'nova') {
    world.events.emit('ability', p.x, p.y, AC.nova.radius, id, s.level, null);
    nova(world, s.level);
    if (master('nova', s)) {
      ab.novaEchoT = AC.nova.master.delay;
      ab.novaX = p.x;
      ab.novaY = p.y;
    }
  } else if (key === 'dash') {
    const c = AC.dash;
    // the input direction: updatePlayer has just turned the ship there (standing still: the old facing)
    ab.dashX = Math.cos(p.facing);
    ab.dashY = Math.sin(p.facing);
    ab.dashT = c.time;
    ab.dashSeq++;
    if (p.iframes < c.iframes) p.iframes = c.iframes;
    world.events.emit('ability', p.x, p.y, c.distance, id, s.level, null);
  } else {
    const c = AC.storm;
    ab.stormX = p.x;
    ab.stormY = p.y;
    ab.stormT = c.duration;
    ab.stormAcc = c.tickEvery; // the first tick lands at once
    world.events.emit('ability', p.x, p.y, c.radius, id, s.level, null);
  }
  return true;
}

function nova(world, level) {
  const c = AC.nova;
  const p = world.player;
  const R = c.radius;
  const dmg = abilityDamage(world, 'nova', level);
  const en = world.enemies;
  const n = en.count; // splitter children spawned by these kills are not hit by the same blast
  for (let i = 0; i < n; i++) {
    const e = en.items[i];
    if (!e.alive) continue;
    let dx = e.x - p.x;
    const dy = e.y - p.y;
    const rr = R + e.r;
    if (dx * dx + dy * dy >= rr * rr) continue;
    if (dx === 0 && dy === 0) dx = 1;
    damageEnemy(world, e, dmg * bossScale(world, e), dx, dy, c.knockback, null);
  }
  if (c.clearBullets) clearEnemyBullets(world, p.x, p.y, R);
}

/** The dash's flight for this step plus its hits along the swept segment (each enemy once per dash). */
function dashStep(world, ab, dt) {
  const c = AC.dash;
  const p = world.player;
  const v = c.distance / c.time;
  const t = ab.dashT < dt ? ab.dashT : dt;
  const x0 = p.x;
  const y0 = p.y;
  p.vx = ab.dashX * v;
  p.vy = ab.dashY * v;
  p.x += p.vx * t;
  p.y += p.vy * t;
  p.moving = true;
  ab.dashT -= t;
  let ended = false;
  if (ab.dashT <= EPS) {
    // dash over: the normal movement takes over at cruising speed
    ab.dashT = 0;
    ended = true;
    const sp = world.stats.moveSpeed;
    p.vx = ab.dashX * sp;
    p.vy = ab.dashY * sp;
  }
  const seq = ab.dashSeq;
  const dmg = abilityDamage(world, 'dash', ab.dash.level);
  const en = world.enemies;
  const n = en.count;
  for (let i = 0; i < n; i++) {
    const e = en.items[i];
    if (!e.alive || e.dashHit === seq) continue;
    const rr = e.r + p.r;
    if (segDist2(e.x, e.y, x0, y0, p.x, p.y) >= rr * rr) continue;
    e.dashHit = seq;
    let kx = e.x - p.x;
    let ky = e.y - p.y;
    if (kx === 0 && ky === 0) {
      kx = ab.dashX;
      ky = ab.dashY;
    }
    const ex = e.x;
    const ey = e.y;
    const color = e.color;
    const dealt = damageEnemy(world, e, dmg * bossScale(world, e), kx, ky, 0, null);
    world.events.emit('dashHit', ex, ey, dealt, 0, 0, color);
  }
  if (ended && master('dash', ab.dash)) {
    const m = c.master;
    masterWave(world, 2, p.x, p.y, m.radius, dmg * m.damage, m.knockback); // Phantomschlag
  }
}

/** VOID STORM: a tick every tickEvery s (the first at the cast), pull on normal enemies, duration. */
function stormStep(world, ab, dt) {
  const c = AC.storm;
  const cx = ab.stormX;
  const cy = ab.stormY;
  const R = c.radius;
  const en = world.enemies;
  if (ab.stormAcc >= c.tickEvery - EPS) {
    ab.stormAcc -= c.tickEvery;
    const dmg = abilityDamage(world, 'storm', ab.storm.level);
    const n = en.count;
    let hits = 0;
    for (let i = 0; i < n; i++) {
      const e = en.items[i];
      if (!e.alive) continue;
      const dx = e.x - cx;
      const dy = e.y - cy;
      const rr = R + e.r;
      if (dx * dx + dy * dy >= rr * rr) continue;
      damageEnemy(world, e, dmg * bossScale(world, e), dx, dy, 0, null); // (0, 0): dead centre counts as unshielded
      hits++;
    }
    world.events.emit('voidTick', cx, cy, R, hits, 0, null);
  }
  ab.stormAcc += dt;
  // pull: normal enemies drift to the centre (bosses are too heavy)
  const k = c.pull * dt;
  if (k > 0) {
    for (let i = 0; i < en.count; i++) {
      const e = en.items[i];
      if (!e.alive || e.boss > 0) continue;
      const dx = cx - e.x;
      const dy = cy - e.y;
      const d2 = dx * dx + dy * dy;
      const rr = R + e.r;
      if (d2 >= rr * rr || d2 < 4) continue;
      const d = Math.sqrt(d2);
      const s = k < d - 2 ? k : d - 2;
      e.x += (dx / d) * s;
      e.y += (dy / d) * s;
    }
  }
  ab.stormT -= dt;
  if (ab.stormT <= EPS) {
    ab.stormT = 0;
    ab.stormAcc = 0;
    if (master('storm', ab.storm)) {
      const m = c.master;
      masterWave(world, 3, cx, cy, R * m.radius, abilityDamage(world, 'storm', ab.storm.level) * m.damage, m.knockback); // Kollaps
    }
  }
}

/**
 * One step (stepWorld, right after updatePlayer): cooldowns ('abilityReady' when one reaches 0), the
 * request input.ab, the dash in flight, the storm. Only runs in state 'playing' (stepWorld).
 */
export function updateAbilities(world, dt, input) {
  const ab = world.abilities;
  if (!ab) return;
  const p = world.player;
  for (let i = 0; i < ABILITY_IDS.length; i++) {
    const s = ab[ABILITY_IDS[i]];
    if (s.cd > 0) {
      s.cd -= dt;
      if (s.cd <= EPS) {
        s.cd = 0;
        world.events.emit('abilityReady', p.x, p.y, 0, i + 1, s.level, null);
      }
    }
  }
  if (ab.novaEchoT > 0) {
    ab.novaEchoT -= dt;
    if (ab.novaEchoT <= EPS) {
      // NOVA's Nachbeben at the cast spot (master level)
      ab.novaEchoT = 0;
      const c = AC.nova;
      const m = c.master;
      masterWave(world, 1, ab.novaX, ab.novaY, c.radius * m.radius, abilityDamage(world, 'nova', ab.nova.level) * m.damage, c.knockback * m.knockback);
    }
  }
  const req = input ? input.ab | 0 : 0;
  if (req >= 1 && req <= ABILITY_IDS.length) useAbility(world, ABILITY_IDS[req - 1]);
  if (ab.dashT > 0) dashStep(world, ab, dt);
  if (ab.stormT > 0) stormStep(world, ab, dt);
}
