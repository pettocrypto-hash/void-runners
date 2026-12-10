// Player: movement, regeneration, i-frames, damage intake, XP/levels and revive.
import { CONFIG } from '../config.js';
import { damp } from '../core/math.js';
import { abyssHealMul } from './abyss.js';

const HEX_COLOR = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

function colorOr(value, fallback) {
  return typeof value === 'string' && HEX_COLOR.test(value) ? value : fallback;
}

const FX_TRAILS = ['pulse', 'flame', 'glitch', 'bolt', 'prism']; // = meta/cosmetics SKIN_TRAILS
// = meta/cosmetics SKIN_SIGNATURES (2.0.1: the exclusive skins; 2.0.4: + Starter-Chrom, Hologramm)
const FX_SIGNATURES = ['ghost', 'corona', 'chrome', 'holo'];

function fxTrailOf(skin) {
  const t = skin && skin.effect ? skin.effect.trail : '';
  return typeof t === 'string' && FX_TRAILS.includes(t) ? t : '';
}

function fxSignatureOf(skin) {
  const s = skin && skin.effect ? skin.effect.signature : '';
  return typeof s === 'string' && FX_SIGNATURES.includes(s) ? s : '';
}

/**
 * skin (stage 3, cosmetic only): { color, trail, effect? } | null. Ship colour and trail colour default
 * to the character colour; a skin without a valid trail colour uses its ship colour for the trail.
 * 2.0 effect (meta/cosmetics.skinEffect): { trail, aura, sparks, signature? } → fxTrail / fxAura /
 * fxSparks / fxSignature (strings, '' = none) – read by the renderer only, never by the simulation.
 */
export function createPlayer(characterId, skin = null) {
  const ch = CONFIG.characters[characterId];
  const color = colorOr(skin && skin.color, ch.color);
  return {
    x: 0,
    y: 0,
    r: CONFIG.player.radius,
    vx: 0,
    vy: 0,
    hp: 0,
    maxHp: 0,
    iframes: 0,
    shield: 0, // s of Nova-Bastion shield (also grants i-frames); renderer may draw a bubble
    facing: -Math.PI / 2,
    moving: false,
    characterId,
    color, // ship colour (character colour or skin)
    trailColor: colorOr(skin && skin.trail, color), // motion trail (renderer)
    fxTrail: fxTrailOf(skin), // 2.0 skin effect: trail style ('' plain)
    fxAura: colorOr(skin && skin.effect && skin.effect.aura, ''), // aura colour ('' none)
    fxSparks: colorOr(skin && skin.effect && skin.effect.sparks, ''), // engine spark colour ('' none)
    fxSignature: fxSignatureOf(skin), // 2.0.1: an exclusive skin's own effect ('ghost' | 'corona' | '')
    alive: true,
  };
}

/**
 * Moves the player from analog input {mx, my} (length ≤ 1), applies regen and timers. 2.0: while a
 * PHANTOM DASH flies (world.abilities.dashT > 0) steering is ignored – abilities.js moves the ship.
 */
export function updatePlayer(world, dt, input) {
  const p = world.player;
  const ab = world.abilities;
  if (!ab || !(ab.dashT > 0)) steerPlayer(world, p, dt, input);
  if (p.iframes > 0) p.iframes = Math.max(0, p.iframes - dt);
  if (p.shield > 0) p.shield = Math.max(0, p.shield - dt);
  const s = world.stats;
  if (s.regen > 0 && p.hp > 0 && p.hp < p.maxHp) {
    // 2.3 B/D: in the abyss × its heal factor (the heal load, none with Blutdurst); every other run as before
    const regen = world.abyss ? s.regen * abyssHealMul(world) : s.regen;
    p.hp = Math.min(p.maxHp, p.hp + regen * dt);
  }
}

function steerPlayer(world, p, dt, input) {
  const s = world.stats;
  let mx = input ? +input.mx || 0 : 0;
  let my = input ? +input.my || 0 : 0;
  const l2 = mx * mx + my * my;
  if (l2 > 1) {
    const inv = 1 / Math.sqrt(l2);
    mx *= inv;
    my *= inv;
  }
  const k = damp(CONFIG.player.response, dt);
  p.vx += (mx * s.moveSpeed - p.vx) * k;
  p.vy += (my * s.moveSpeed - p.vy) * k;
  if (l2 < 1e-6 && p.vx * p.vx + p.vy * p.vy < 1) {
    p.vx = 0;
    p.vy = 0;
  }
  p.x += p.vx * dt;
  p.y += p.vy * dt;
  const sp2 = p.vx * p.vx + p.vy * p.vy;
  p.moving = sp2 > 64;
  if (l2 > 0.0025) p.facing = Math.atan2(my, mx);
}

/**
 * Applies incoming damage (armor, min 1, i-frames). Returns the damage taken (0 if blocked).
 * Death is resolved at the end of stepWorld.
 */
export function damagePlayer(world, amount) {
  const p = world.player;
  if (p.iframes > 0 || !p.alive || world.state !== 'playing') return 0;
  let dmg = Math.round(amount - world.stats.armor);
  if (dmg < 1) dmg = 1;
  p.hp -= dmg;
  p.iframes = CONFIG.player.iframes;
  world.damageTaken += dmg;
  if (CONFIG.combo.breakOnHurt) {
    world.combo.count = 0;
    world.combo.timer = 0;
  }
  world.events.emit('hurt', p.x, p.y, dmg, 0, 0, null);
  if (p.hp <= 0 && world.debug.god) p.hp = 1;
  return dmg;
}

/** A heal (repair kit, heal card) → the HP it gave. 2.3 B/D: in the abyss × its heal factor (abyss.abyssHealMul). */
export function healPlayer(world, amount) {
  const p = world.player;
  const before = p.hp;
  p.hp = Math.min(p.maxHp, p.hp + (world.abyss ? amount * abyssHealMul(world) : amount));
  return p.hp - before;
}

/** XP needed to go from `level` to `level + 1`. */
export function xpForLevel(level, daily = false) {
  // 2.1.1: the daily keeps its own (older) curve – see CONFIG.xpDaily
  const c = (daily && CONFIG.xpDaily) || CONFIG.xp;
  const n = level - 1;
  // 2.1.1: from level knee + 1 on every level costs late·(n − knee)² more (the first levels keep their pace)
  const over = c.late > 0 ? Math.max(0, n - (c.knee || 0)) : 0;
  return Math.round(c.base + c.linear * n + c.quad * n * n + (c.late || 0) * over * over);
}

/** Adds raw XP (xpGain already applied by the caller); levels immediately, queues card picks. */
export function gainXp(world, amount) {
  world.xp += amount;
  while (world.xp >= world.xpToNext) {
    world.xp -= world.xpToNext;
    world.level++;
    world.pendingLevelUps++;
    world.xpToNext = xpForLevel(world.level, world.daily);
    world.events.emit('levelup', world.player.x, world.player.y, world.level, 0, 0, null);
  }
}

/** 'dead' → 'playing' with hpFraction of max HP, long i-frames, nearby enemies/bullets pushed away. */
export function revivePlayer(world, hpFraction = 0.5) {
  if (world.state !== 'dead' || world.abandoned) return false;
  reviveCore(world, hpFraction, false);
  return true;
}

/**
 * Shared revive: the manual revive above and the automatic Phönix-Protokoll revive in the death
 * check (auto = true, the player never reaches 'dead'; event revive with a = 1).
 */
export function reviveCore(world, hpFraction, auto) {
  const p = world.player;
  const cfg = CONFIG.player;
  p.alive = true;
  p.hp = Math.max(1, Math.round(world.stats.maxHp * hpFraction));
  p.iframes = cfg.reviveIframes;
  p.vx = 0;
  p.vy = 0;
  const R = cfg.reviveRadius;
  const R2 = R * R;
  const en = world.enemies;
  for (let i = 0; i < en.count; i++) {
    const e = en.items[i];
    if (!e.alive) continue;
    const dx = e.x - p.x;
    const dy = e.y - p.y;
    const d2 = dx * dx + dy * dy;
    if (d2 >= R2) continue;
    const d = Math.sqrt(d2) || 1;
    const nx = d2 > 0 ? dx / d : 1;
    const ny = d2 > 0 ? dy / d : 0;
    e.x = p.x + nx * R;
    e.y = p.y + ny * R;
    e.kbx = nx * cfg.reviveKnockback;
    e.kby = ny * cfg.reviveKnockback;
    if (e.boss === 0 && (e.ai === 1 || e.ai === 2)) {
      e.ai = 3;
      e.t = 0;
      e.tele = 0;
    }
  }
  const eb = world.enemyBullets;
  const BR2 = (R * 1.6) * (R * 1.6);
  for (let i = 0; i < eb.count; i++) {
    const b = eb.items[i];
    if (!b.alive) continue;
    const dx = b.x - p.x;
    const dy = b.y - p.y;
    if (dx * dx + dy * dy < BR2) b.alive = false;
  }
  eb.sweep();
  // 2.0: every hazard goes too (strikes, trails, boss beams, the storm eye): a clean restart
  const hz = world.hazards;
  if (hz) {
    for (let i = 0; i < hz.count; i++) hz.items[i].alive = false;
    hz.sweep();
  }
  if (world.bossState) world.bossState.interrupt = true; // bosses drop their current attack
  world.state = 'playing';
  world.revives++;
  world.events.emit('revive', p.x, p.y, 0, auto ? 1 : 0, 0, null);
}

