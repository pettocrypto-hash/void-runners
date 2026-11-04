// Player projectiles ('bolt' | 'orb' | 'needle'): movement, lifetime, hits via the enemy grid, pierce.
// Mines (shape 'mine', Minenleger / Singularität) live in the same pool but never move and skip the
// projectile hit loop: they arm, pull (evolved), trigger and blast (updateMine / detonateMine).
import { CONFIG } from '../config.js';
import { Pool } from '../core/pool.js';
import { damageEnemy } from './combat.js';

const HIT_MEMORY = 8;
const near = [];

function bulletFactory() {
  return {
    alive: false,
    id: 0,
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    r: 4,
    color: '#ffffff',
    shape: 'bolt',
    life: 0,
    maxLife: 0,
    dmg: 0,
    pierce: 0,
    kb: 0,
    weapon: '',
    src: null,
    hits: new Float64Array(HIT_MEMORY),
    hitN: 0,
    // mines
    armed: false,
    armT: 0, // s until armed
    fuse: -1, // evolved mines: s of pull before the blast once triggered (-1 = not triggered)
    radius: 0, // blast radius
    trigger: 0, // enemy distance (+ its radius) that sets the mine off
    pull: 0, // units/s towards the mine (Singularität)
    pullR: 0,
    evolved: false,
  };
}

export function createBulletPool() {
  return new Pool(CONFIG.limits.bullets, bulletFactory);
}

export function spawnBullet(world, x, y, vx, vy, r, color, shape, life, dmg, pierce, kb, src) {
  const b = world.bullets.spawn();
  if (b === null) return null;
  b.x = x;
  b.y = y;
  b.vx = vx;
  b.vy = vy;
  b.r = r;
  b.color = color;
  b.shape = shape;
  b.life = life;
  b.maxLife = life;
  b.dmg = dmg;
  b.pierce = pierce;
  b.kb = kb;
  b.weapon = src !== null ? src.id : '';
  b.src = src;
  b.hitN = 0;
  b.armed = false;
  b.armT = 0;
  b.fuse = -1;
  b.radius = 0;
  b.trigger = 0;
  b.pull = 0;
  b.pullR = 0;
  b.evolved = false;
  return b;
}

/** Blows mine `b` up: damage + knockback to every enemy in its radius, 'blast' event. */
export function detonateMine(world, b) {
  if (!b.alive) return;
  b.alive = false;
  const R = b.radius;
  world.events.emit('blast', b.x, b.y, R, b.evolved ? 1 : 0, 0, null);
  if (b.src !== null && b.src.mines > 0) b.src.mines--;
  const nn = world.grid.queryInto(b.x, b.y, R, near);
  for (let j = 0; j < nn; j++) {
    const e = near[j];
    if (!e.alive) continue;
    const dx = e.x - b.x;
    const dy = e.y - b.y;
    const rr = R + e.r;
    if (dx * dx + dy * dy >= rr * rr) continue;
    damageEnemy(world, e, b.dmg, dx || 1, dy, b.kb, b.src);
  }
}

/** Mine step: arming, life, Singularität pull, trigger. */
function updateMine(world, b, dt) {
  b.life -= dt;
  if (b.life <= 0) {
    detonateMine(world, b);
    return;
  }
  if (!b.armed) {
    b.armT -= dt;
    if (b.armT > 0) return;
    b.armed = true;
  }
  const grid = world.grid;
  if (b.pull > 0) {
    // Singularität: drag nearby enemies in (bosses are too heavy); stronger once it is collapsing
    const k = (b.fuse >= 0 ? 1.6 : 1) * b.pull * dt;
    const nn = grid.queryInto(b.x, b.y, b.pullR, near);
    const pr2 = b.pullR * b.pullR;
    for (let j = 0; j < nn; j++) {
      const e = near[j];
      if (!e.alive || e.boss > 0) continue;
      const dx = b.x - e.x;
      const dy = b.y - e.y;
      const d2 = dx * dx + dy * dy;
      if (d2 >= pr2 || d2 < 4) continue;
      const d = Math.sqrt(d2);
      const step = k * (1 - e.kbRes * 0.6);
      const s = step < d - 2 ? step : d - 2;
      e.x += (dx / d) * s;
      e.y += (dy / d) * s;
    }
  }
  if (b.fuse >= 0) {
    b.fuse -= dt;
    if (b.fuse <= 0) detonateMine(world, b);
    return;
  }
  const nn = grid.queryInto(b.x, b.y, b.trigger, near);
  for (let j = 0; j < nn; j++) {
    const e = near[j];
    if (!e.alive) continue;
    const dx = e.x - b.x;
    const dy = e.y - b.y;
    const rr = b.trigger + e.r;
    if (dx * dx + dy * dy >= rr * rr) continue;
    // a Singularität pulls before it blows; a boss is too heavy to be pulled, so it sets it off at once
    if (b.pull > 0 && e.boss === 0) b.fuse = CONFIG.weapons.mines.fuse;
    else detonateMine(world, b);
    return;
  }
}

function alreadyHit(b, id) {
  const h = b.hits;
  for (let k = 0; k < b.hitN; k++) if (h[k] === id) return true;
  return false;
}

export function updateBullets(world, dt) {
  const pool = world.bullets;
  const items = pool.items;
  const grid = world.grid;
  for (let i = 0; i < pool.count; i++) {
    const b = items[i];
    if (!b.alive) continue;
    if (b.shape === 'mine') {
      updateMine(world, b, dt);
      continue;
    }
    b.x += b.vx * dt;

    b.y += b.vy * dt;
    b.life -= dt;
    if (b.life <= 0) {
      b.alive = false;
      continue;
    }
    const nn = grid.queryInto(b.x, b.y, b.r, near);
    for (let j = 0; j < nn; j++) {
      const e = near[j];
      if (!e.alive) continue;
      const dx = e.x - b.x;
      const dy = e.y - b.y;
      const rr = e.r + b.r;
      if (dx * dx + dy * dy >= rr * rr) continue;
      if (b.hitN > 0 && alreadyHit(b, e.id)) continue;
      damageEnemy(world, e, b.dmg, b.vx, b.vy, b.kb, b.src);
      if (b.hitN < HIT_MEMORY) b.hits[b.hitN++] = e.id;
      if (b.pierce <= 0 || b.hitN >= HIT_MEMORY) {
        b.alive = false;
        break;
      }
      b.pierce--;
    }
  }
}
