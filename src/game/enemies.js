// Enemy pool, spawning, AI (chase / dasher / shooter, 2.0: zigzag chase and weaver; bosses steer from bosses.js), separation,
// contact damage, stun and enemy bullets (incl. homing boss orbs and the boss bullet count).
// Positions that decide behaviour use the fixed simulation frame (CONFIG.view.simWidth/simHeight),
// never world.view, so a seed plays the same on every screen (daily challenge).
import { CONFIG } from '../config.js';
import { Pool } from '../core/pool.js';
import { TAU } from '../core/math.js';
import { damagePlayer } from './player.js';
import { spawnTrail } from './hazards.js';
import { abyssEnemySpeed } from './abyss.js';

export const AI_CHASE = 0;
export const AI_DASHER = 1;
export const AI_SHOOTER = 2;
export const AI_BOSS = 3; // movement intent (vx, vy) comes from bosses.js
export const AI_WEAVER = 4; // 2.0 WEBER: circles the player and drops an electric trail (ai = 1: last drop point set)
const AI_KIND = { chase: AI_CHASE, dasher: AI_DASHER, shooter: AI_SHOOTER, weaver: AI_WEAVER };

// Dasher states (enemy.ai)
export const DASH_APPROACH = 0;
export const DASH_TELE = 1;
export const DASH_RUN = 2;
export const DASH_RECOVER = 3;

const KB_DECAY = 7.5; // knockback velocity decay (1/s)
const SEP_STRENGTH = 0.55;
const near = [];

function enemyFactory() {
  return {
    alive: false,
    id: 0,
    type: '',
    cfg: null,
    kind: 0,
    x: 0,
    y: 0,
    r: 10,
    color: '#ffffff',
    shape: 'tri',
    vx: 0,
    vy: 0,
    hp: 1,
    maxHp: 1,
    speed: 0,
    damage: 0,
    xp: 0,
    flash: 0,
    spawnT: 0,
    angle: 0,
    tele: 0,
    teleAngle: 0,
    teleLen: 0,
    elite: false,
    boss: 0,
    ai: 0,
    t: 0,
    cdT: 0,
    phase: 0,
    dir: 1,
    dashX: 0,
    dashY: 0,
    kbx: 0,
    kby: 0,
    kbRes: 0,
    mass: 1,
    droneCd: 0,
    slowT: 0,
    slow: 0,
    child: false,
    credit: 0,
    // stage 2
    accent: '',
    enraged: false,
    teleKind: '', // '' (rule of §5.3) | 'lane' | 'aim' | 'ring' | 'teleport'
    teleX: 0,
    teleY: 0,
    summon: false, // spawned by a boss: not counted against the director's alive cap
    stunT: 0, // s left stunned (Ionen-Lanze): no own movement or attacks
    bossSlot: -1,
    face: 0, // 2.0: heading of a shielded boss (its shield points there)
    blockT: 0, // 2.0: s until the next 'block' event of that shield
    dashHit: 0, // 2.0 Phase 5: world.abilities.dashSeq of the last PHANTOM DASH that hit it (once per dash)
  };
}

function enemyBulletFactory() {
  return { alive: false, id: 0, x: 0, y: 0, vx: 0, vy: 0, r: 5, color: '#ffffff', life: 0, maxLife: 0, dmg: 0, homing: 0, boss: false };
}

export function createEnemyPools() {
  const L = CONFIG.limits;
  return {
    enemies: new Pool(L.enemies, enemyFactory),
    enemyBullets: new Pool(L.enemyBullets, enemyBulletFactory),
  };
}

/** Resets the stage-2 fields of a freshly spawned enemy (shared by normal enemies and bosses). */
function resetExtra(e) {
  e.accent = '';
  e.enraged = false;
  e.teleKind = '';
  e.teleX = 0;
  e.teleY = 0;
  e.summon = false;
  e.stunT = 0;
  e.bossSlot = -1;
  e.face = 0;
  e.blockT = 0;
  e.dashHit = 0;
}

/**
 * Spawns an enemy of `type` at (x, y) scaled by the director (time), zone and heat.
 * opts: elite (bool), child (splitter child). Returns the enemy or null when the pool is full.
 */
export function spawnEnemy(world, type, x, y, elite = false, child = false, parentCfg = null) {
  const e = world.enemies.spawn();
  if (e === null) return null;
  resetExtra(e);
  const c = CONFIG.enemies[type];
  const d = world.director;
  const m = world.mods;
  const ec = CONFIG.elite;
  e.type = type;
  e.cfg = c;
  e.kind = AI_KIND[c.ai] ?? AI_CHASE;
  e.x = x;
  e.y = y;
  e.color = c.color;
  e.shape = c.shape;
  e.vx = 0;
  e.vy = 0;
  let hp = c.hp * d.hpMul * m.hp;
  let r = c.radius;
  let speed = c.speed * m.speed;
  // 2.2 C (TURBO-HORDE): normal enemies (splitter children and boss summons too) × rules.enemySpeed; the bosses
  // (spawnBossEntity, bosses.js mods.speed) keep their pace
  const es = world.rules ? world.rules.enemySpeed : 1;
  if (es > 1) speed *= es;
  // 2.3 B: the abyss's speed load the same way (from loads.speed.from on; the bosses keep theirs)
  if (world.abyss) {
    const as = abyssEnemySpeed(world);
    if (as > 1) speed *= as;
  }
  let dmg = c.damage * d.dmgMul * m.damage;
  let xp = c.xp * m.xp; // zone.xpMul (world.mods.xp); fractional XP is fine (crystals store floats)
  let credit = c.credit;
  if (child && parentCfg) {
    hp *= parentCfg.childHp;
    r = parentCfg.childRadius;
    speed *= parentCfg.childSpeed;
    xp = 1;
    credit = 0;
  }
  if (elite) {
    hp *= ec.hpMul;
    r *= ec.radiusMul;
    speed *= ec.speedMul;
    dmg *= ec.damageMul;
    xp = Math.round(xp * ec.xpMul + ec.xpBonus);
  }
  e.hp = Math.max(1, Math.round(hp));
  e.maxHp = e.hp;
  e.r = r;
  e.speed = speed;
  e.damage = dmg;
  e.xp = xp;
  e.credit = credit;
  e.flash = 0;
  e.spawnT = 0;
  e.angle = 0;
  e.tele = 0;
  e.teleAngle = 0;
  e.teleLen = 0;
  e.elite = elite;
  e.boss = 0;
  e.ai = 0;
  e.t = 0;
  e.cdT = 0;
  const rng = world.rngAI; // per-enemy draws: never on rngSpawn (kills/splits would shift it)
  e.phase = rng.next() * TAU;
  e.dir = rng.sign();
  e.dashX = 0;
  e.dashY = 0;
  e.kbx = 0;
  e.kby = 0;
  e.kbRes = elite ? Math.max(c.kbRes, ec.kbRes) : c.kbRes;
  e.mass = c.mass * (elite ? 3 : 1);
  e.droneCd = 0;
  e.slowT = 0;
  e.slow = 0;
  e.child = child;
  if (e.kind === AI_SHOOTER) e.cdT = c.fireEvery * (0.5 + 0.5 * rng.next());
  else if (e.kind === AI_DASHER) e.cdT = c.cooldown * 0.5;
  else if (e.kind === AI_WEAVER) e.cdT = c.trailEvery;
  return e;
}

/**
 * Spawns a boss entity (bosses.js owns its AI state). cfg = CONFIG.bosses[type]; hp/damage/speed are
 * final values. When the pool is full, the farthest normal enemy makes room: a boss is never lost.
 */
export function spawnBossEntity(world, type, cfg, kind, x, y, hp, damage, speed) {
  let e = world.enemies.spawn();
  if (e === null) {
    freeEnemySlot(world);
    e = world.enemies.spawn();
    if (e === null) return null;
  }
  resetExtra(e);
  e.type = type;
  e.cfg = cfg;
  e.kind = AI_BOSS;
  e.x = x;
  e.y = y;
  e.color = cfg.color;
  e.accent = cfg.accent;
  e.shape = cfg.shape;
  e.vx = 0;
  e.vy = 0;
  e.hp = Math.max(1, Math.round(hp));
  e.maxHp = e.hp;
  e.r = cfg.radius;
  e.speed = speed;
  e.damage = damage;
  e.xp = cfg.xp;
  e.credit = 0;
  e.flash = 0;
  e.spawnT = 0;
  e.angle = 0;
  e.tele = 0;
  e.teleAngle = 0;
  e.teleLen = 0;
  e.elite = false;
  e.boss = kind;
  e.ai = 0;
  e.t = 0;
  e.cdT = 0;
  e.phase = 0; // boss phase 0..2 (render reads it)
  e.dir = 1;
  e.dashX = 0;
  e.dashY = 0;
  e.kbx = 0;
  e.kby = 0;
  e.kbRes = cfg.kbRes;
  e.mass = CONFIG.bosses.mass;
  e.droneCd = 0;
  e.slowT = 0;
  e.slow = 0;
  e.child = false;
  return e;
}

/** Pool full: silently removes the farthest normal enemy (no loot) and compacts the pool. */
function freeEnemySlot(world) {
  const pool = world.enemies;
  const p = world.player;
  let far = null;
  let farD = -1;
  for (let i = 0; i < pool.count; i++) {
    const e = pool.items[i];
    if (!e.alive || e.boss > 0) continue;
    const dx = e.x - p.x;
    const dy = e.y - p.y;
    const d2 = dx * dx + dy * dy;
    if (d2 > farD) {
      farD = d2;
      far = e;
    }
  }
  if (far === null) return false;
  far.alive = false;
  far.tele = 0;
  pool.sweep();
  return true;
}

export function spawnEnemyBullet(world, x, y, vx, vy, r, dmg, life) {
  const b = world.enemyBullets.spawn();
  if (b === null) return null;
  b.x = x;
  b.y = y;
  b.vx = vx;
  b.vy = vy;
  b.r = r;
  b.color = CONFIG.colors.enemyBullet;
  b.life = life;
  b.maxLife = life;
  b.dmg = dmg;
  b.homing = 0;
  b.boss = false;
  return b;
}

/** AI, movement, knockback, separation and contact damage for all enemies. */
export function updateEnemies(world, dt) {
  const pool = world.enemies;
  const items = pool.items;
  const p = world.player;
  const px = p.x;
  const py = p.y;
  const pr = p.r;
  const grid = world.grid;
  const kbDamp = Math.exp(-KB_DECAY * dt);
  const spdMul = world.director.spdMul;
  // Fixed simulation frame (not world.view): the same seed plays the same on every screen. Attacks
  // only start inside the attack frame simWidth × [−safeUp, +safeDown] around the player, which every
  // supported phone shows clear of the top HUD (CONFIG.view).
  const F = world.frame; // 2.0: the run's frame (portrait = CONFIG.view, landscape turned)
  const halfW = F.attackHW;
  const safeUp = F.up;
  const safeDown = F.down;
  const tg = CONFIG.targeting;
  const aimInset = tg && typeof tg.viewInset === 'number' ? tg.viewInset : 0; // auto-aim box inset
  const playing = p.alive;
  let summons = 0;

  for (let i = 0; i < pool.count; i++) {
    const e = items[i];
    if (!e.alive) continue;
    const c = e.cfg;
    e.spawnT += dt;
    e.t += dt;
    if (e.flash > 0) e.flash -= dt;
    if (e.droneCd > 0) e.droneCd -= dt;
    if (e.summon) summons++;
    let slowMul = 1;
    if (e.slowT > 0) {
      e.slowT -= dt;
      slowMul = 1 - e.slow;
    }
    let dx = px - e.x;
    let dy = py - e.y;
    const d = Math.sqrt(dx * dx + dy * dy) || 0.001;
    const nx = dx / d;
    const ny = dy / d;
    const spd = e.speed * spdMul * slowMul;
    let mvx = 0;
    let mvy = 0;

    if (e.kind === AI_BOSS) {
      // bosses.js decided the movement intent (immune to slow and stun)
      mvx = e.vx;
      mvy = e.vy;
    } else if (e.stunT > 0) {
      // stunned (Ionen-Lanze): no own movement, aims and dashes are cancelled
      e.stunT -= dt;
      e.tele = 0;
      if (e.kind === AI_DASHER && (e.ai === DASH_TELE || e.ai === DASH_RUN)) {
        e.ai = DASH_RECOVER;
        e.t = 0;
      }
      if (e.kind === AI_WEAVER) e.ai = 0; // the trail starts anew once it moves again
    } else if (e.kind === AI_CHASE) {
      if (c.zigzag > 0) {
        // FUNKE: straight legs at ±zigzag off the direct line; the side flips every zigEvery s
        // (phase: each spark has its own rhythm)
        const w = (Math.floor(e.t / c.zigEvery + e.phase) & 1) === 1 ? c.zigzag : -c.zigzag;
        const cw = Math.cos(w);
        const sw = Math.sin(w);
        mvx = (nx * cw - ny * sw) * spd;
        mvy = (nx * sw + ny * cw) * spd;
      } else if (c.wobble > 0) {
        const w = Math.sin(e.t * c.wobbleFreq + e.phase) * c.wobble;
        let ux = nx - ny * w;
        let uy = ny + nx * w;
        const ul = Math.sqrt(ux * ux + uy * uy);
        ux /= ul;
        uy /= ul;
        mvx = ux * spd;
        mvy = uy * spd;
      } else {
        mvx = nx * spd;
        mvy = ny * spd;
      }
      if (e.shape === 'diamond') e.angle += dt * 2.2;
      else e.angle = Math.atan2(mvy, mvx);
    } else if (e.kind === AI_DASHER) {
      const onScreen = Math.abs(dx) < halfW - 10 && dy < safeUp - 10 && -dy < safeDown - 10; // dy > 0: above
      if (e.ai === DASH_APPROACH) {
        if (e.cdT > 0) e.cdT -= dt;
        mvx = nx * spd;
        mvy = ny * spd;
        e.angle = Math.atan2(ny, nx);
        if (d < c.triggerDist && e.cdT <= 0 && onScreen && playing) {
          e.ai = DASH_TELE;
          e.t = 0;
          e.teleAngle = e.angle;
          e.teleLen = c.teleLen;
          e.tele = 0.001;
        }
      } else if (e.ai === DASH_TELE) {
        e.tele = Math.min(1, e.t / c.teleTime);
        if (e.tele < c.lockAt) e.teleAngle = Math.atan2(ny, nx);
        e.angle = e.teleAngle;
        if (e.t >= c.teleTime) {
          e.ai = DASH_RUN;
          e.t = 0;
          e.tele = 1;
          e.dashX = Math.cos(e.teleAngle);
          e.dashY = Math.sin(e.teleAngle);
        }
      } else if (e.ai === DASH_RUN) {
        const ds = c.dashSpeed * slowMul;
        mvx = e.dashX * ds;
        mvy = e.dashY * ds;
        e.angle = e.teleAngle;
        if (e.t * c.dashSpeed >= e.teleLen) {
          e.ai = DASH_RECOVER;
          e.t = 0;
          e.tele = 0;
        }
      } else {
        // recover: drift to a halt, then approach again after the cooldown
        mvx = nx * spd * 0.15;
        mvy = ny * spd * 0.15;
        if (e.t >= c.recover) {
          e.ai = DASH_APPROACH;
          e.t = 0;
          e.cdT = c.cooldown;
        }
      }
    } else if (e.kind === AI_WEAVER) {
      // WEBER: circles the player while its orbit swings between orbitMin and orbitMax, so the trail
      // it drops (a segment every trailEvery s, only inside the attack frame) sweeps across the
      // player's path; it turns around every turnEvery s
      if (e.t >= c.turnEvery) {
        e.t = 0;
        e.dir = -e.dir;
      }
      const sw = 0.5 - 0.5 * Math.cos((e.spawnT * TAU) / c.orbitTime + e.phase);
      const keep = c.orbitMin + (c.orbitMax - c.orbitMin) * sw;
      let radial = (d - keep) / 50;
      if (radial > 1) radial = 1;
      else if (radial < -1) radial = -1;
      const tang = 0.9 * e.dir;
      let ux = nx * radial - ny * tang;
      let uy = ny * radial + nx * tang;
      const ul = Math.sqrt(ux * ux + uy * uy) || 1;
      mvx = (ux / ul) * spd;
      mvy = (uy / ul) * spd;
      e.angle = Math.atan2(mvy, mvx);
      e.cdT -= dt;
      if (e.cdT <= 0) {
        e.cdT += c.trailEvery;
        if (e.cdT < 0) e.cdT = c.trailEvery;
        const inFrame = Math.abs(dx) < halfW - e.r && dy < safeUp - e.r && -dy < safeDown - e.r;
        if (inFrame && playing && e.ai === 1) {
          const tdmg = c.trailDmg * world.director.dmgMul * world.mods.damage * (e.elite ? CONFIG.elite.damageMul : 1);
          spawnTrail(world, e.dashX, e.dashY, e.x, e.y, c.trailWidth * (e.elite ? 1.5 : 1), c.trailArm, c.trailLife, tdmg);
        }
        e.dashX = e.x;
        e.dashY = e.y;
        e.ai = inFrame ? 1 : 0;
      }
    } else {
      // shooter: keep distance, strafe, fire slow aimed bullets. It orbits inside the portrait
      // view and fires only from inside the auto-aim box (whole body visible), so it is never a
      // sniper the player's weapons are not allowed to answer.
      const edge = aimInset + e.r;
      const keep = Math.max(80, Math.min(c.keepDist, F.orbit - edge - 12));
      let radial = (d - keep) / 60;
      if (radial > 1) radial = 1;
      else if (radial < -1) radial = -1;
      if (e.t >= c.strafeTime) {
        e.t = 0;
        e.dir = -e.dir;
      }
      const tang = 0.75 * e.dir;
      let ux = nx * radial - ny * tang;
      let uy = ny * radial + nx * tang;
      const ul = Math.sqrt(ux * ux + uy * uy) || 1;
      mvx = (ux / ul) * spd;
      mvy = (uy / ul) * spd;
      e.angle += dt * 1.4;
      const onScreen = Math.abs(dx) < halfW - edge && dy < safeUp - edge && -dy < safeDown - edge;
      e.cdT -= dt;
      if (e.cdT <= c.aimTime && onScreen && playing) {
        e.tele = Math.max(0.001, 1 - e.cdT / c.aimTime);
        e.teleAngle = Math.atan2(ny, nx);
        e.teleLen = 46;
        if (e.cdT <= 0) {
          let bs = c.bulletSpeed * world.mods.speed;
          if (world.rules && world.rules.enemySpeed > 1) bs *= world.rules.enemySpeed; // 2.2 C (TURBO-HORDE): their shots too
          if (world.abyss) {
            const as = abyssEnemySpeed(world); // 2.3 B: the abyss's speed load too – as at the spawn, only a faster one
            if (as > 1) bs *= as;
          }
          const bdmg = c.bulletDmg * world.director.dmgMul * world.mods.damage * (e.elite ? CONFIG.elite.damageMul : 1);
          spawnEnemyBullet(world, e.x + nx * e.r, e.y + ny * e.r, nx * bs, ny * bs, c.bulletRadius, bdmg, c.bulletLife);
          if (e.elite) {
            // elites fire a 3-way spread
            const a = Math.atan2(ny, nx);
            for (let k = -1; k <= 1; k += 2) {
              const aa = a + k * 0.32;
              spawnEnemyBullet(world, e.x + nx * e.r, e.y + ny * e.r, Math.cos(aa) * bs, Math.sin(aa) * bs, c.bulletRadius, bdmg, c.bulletLife);
            }
          }
          world.events.emit('enemyFire', e.x, e.y, 0, 0, 0, null);
          e.cdT = c.fireEvery * (0.85 + 0.3 * (0.5 + 0.5 * Math.sin(e.phase + world.time)));
          e.tele = 0;
        }
      } else {
        if (e.cdT < 0) e.cdT = 0.3; // off screen: retry shortly after re-entering
        e.tele = 0;
      }
    }

    e.vx = mvx;
    e.vy = mvy;
    e.x += (mvx + e.kbx) * dt;
    e.y += (mvy + e.kby) * dt;
    e.kbx *= kbDamp;
    e.kby *= kbDamp;

    // Separation against neighbours (each pair once: the newer enemy resolves it).
    const nn = grid.queryInto(e.x, e.y, e.r, near);
    for (let j = 0; j < nn; j++) {
      const o = near[j];
      if (o === e || !o.alive || o.id < e.id) continue;
      const sx = e.x - o.x;
      const sy = e.y - o.y;
      const rr = e.r + o.r;
      const s2 = sx * sx + sy * sy;
      if (s2 >= rr * rr) continue;
      let sd = Math.sqrt(s2);
      let ux;
      let uy;
      if (sd < 0.001) {
        ux = Math.cos(e.phase);
        uy = Math.sin(e.phase);
        sd = 0;
      } else {
        ux = sx / sd;
        uy = sy / sd;
      }
      const push = (rr - sd) * SEP_STRENGTH;
      const tm = e.mass + o.mass;
      const pe = push * (o.mass / tm);
      const po = push * (e.mass / tm);
      e.x += ux * pe;
      e.y += uy * pe;
      o.x -= ux * po;
      o.y -= uy * po;
    }

    // Contact with the player: damage (i-frames gate it) and keep the sprite outside the player
    // (bosses are too heavy to be held back: they pass over the player).
    dx = e.x - px;
    dy = e.y - py;
    const rr = e.r + pr;
    const cd2 = dx * dx + dy * dy;
    if (cd2 < rr * rr && playing) {
      damagePlayer(world, e.damage);
      const cd = Math.sqrt(cd2) || 0.001;
      const minD = rr * 0.85;
      if (cd < minD && e.boss === 0) {
        e.x = px + (dx / cd) * minD;
        e.y = py + (dy / cd) * minD;
      }
      if (e.kind === AI_DASHER && e.ai === DASH_RUN) {
        e.ai = DASH_RECOVER;
        e.t = 0;
        e.tele = 0;
      }
    }
  }
  world.director.summons = summons;
}

/**
 * Moves enemy bullets (homing orbs turn towards the player), expires them, resolves hits on the
 * player and counts the live boss bullets (world.bossState.bulletN: the boss bullet budget).
 */
export function updateEnemyBullets(world, dt) {
  const pool = world.enemyBullets;
  const items = pool.items;
  const p = world.player;
  const hit = p.r * CONFIG.player.bulletHitbox;
  const alive = p.alive;
  let bossN = 0;
  for (let i = 0; i < pool.count; i++) {
    const b = items[i];
    if (!b.alive) continue;
    if (b.homing > 0 && alive) {
      const sp = Math.sqrt(b.vx * b.vx + b.vy * b.vy);
      const a = Math.atan2(b.vy, b.vx);
      let da = Math.atan2(p.y - b.y, p.x - b.x) - a;
      if (da > Math.PI) da -= TAU;
      else if (da < -Math.PI) da += TAU;
      const turn = b.homing * dt;
      const na = a + (da > turn ? turn : da < -turn ? -turn : da);
      b.vx = Math.cos(na) * sp;
      b.vy = Math.sin(na) * sp;
    }
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    b.life -= dt;
    if (b.life <= 0) {
      b.alive = false;
      continue;
    }
    if (alive) {
      const dx = b.x - p.x;
      const dy = b.y - p.y;
      const rr = b.r + hit;
      if (dx * dx + dy * dy < rr * rr) {
        if (p.iframes <= 0) damagePlayer(world, b.dmg);
        b.alive = false;
        continue;
      }
    }
    if (b.boss) bossN++;
  }
  if (world.bossState) world.bossState.bulletN = bossN;
}


/** Removes enemy bullets within radius R of (x, y). Returns how many were removed. */
export function clearEnemyBullets(world, x, y, R) {
  const pool = world.enemyBullets;
  const R2 = R * R;
  let n = 0;
  for (let i = 0; i < pool.count; i++) {
    const b = pool.items[i];
    if (!b.alive) continue;
    const dx = b.x - x;
    const dy = b.y - y;
    if (dx * dx + dy * dy < R2) {
      b.alive = false;
      n++;
    }
  }
  return n;
}
