// Bosses (ARCHITECTURE §13.1 / §13.2): mini-bosses at 2:00, 4:00, 6:00 … (2.0: JÄGER 'hunter' and
// PHALANX 'phalanx' take turns, CONFIG.bosses.miniTypes) and the zone
// boss (CONFIG.zones[i].boss: OVERSEER / SANDWURM / VOID-HERZ / 2.0 TEMPEST) at 5:00. Bosses live in the enemy pool
// (boss 1 / 2, kind AI_BOSS: updateEnemies moves them with the intent set here, handles contact damage
// and separation). This module schedules and spawns them, runs their telegraphed attack patterns,
// phases and enrage, keeps world.bossBar up to date and pays out the kill (chest, credit cache, XP,
// final portal). Pure simulation.
//
// Fairness rules: every attack is telegraphed (teleKind 'lane' | 'aim' | 'ring' | 'teleport', tele
// 0 → 1) and only starts while the boss is inside the always-visible frame; telegraph times never
// shrink (phases and enrage only shorten the pauses between attacks); boss bullets have a budget
// (CONFIG.bosses.bulletBudget) so normal shooters always find free bullets.
// Randomness: spawn positions from rngEvents (exactly one draw per scheduled spawn), attack details
// from world.rngBoss (play-dependent, never touches the director or event streams).
// 2.2 relics: Zeitdruck brings the zone boss at world.rules.bossAt (rules.zoneBossAt) and the first
// mini-boss at rules.miniFirstAt (world.nextMiniBossAt, createWorld); boss HP is not scaled by time.
// 2.2 A (DER ABGRUND, game/abyss.js): no schedule – spawnAbyssBosses brings a mini-boss with every depth that has one
// and the depth boss of a gate once a slot is free (spots from world.rngAbyss, one draw per spawn); its kill opens the
// golden portal as a zone boss's does and starts the next depth (abyssBossDown). A slot's hpScale / rateMul (1 in every
// other run) carry the boss's abyss scale: its HP (also what the abilities take, abilities.bossScale) and its rate.
// 2.3 (PLAN-2.3.md B, C, D): a depth boss (warden) enrages after CONFIG.abyss.rage.after s × rage.mul (the pact
// Zeitdruck: sooner; event 'wardenRage' once); its kill pays the wage instead of a credit cache (the abyss drops no
// boss credits, its chests are worth 0) and deals the pacts (pacts.dealPacts) – every other run as before.
import { CONFIG } from '../config.js';
import { TAU } from '../core/math.js';
import { isLive } from '../core/pool.js';
import { spawnBossEntity, spawnEnemy, spawnEnemyBullet } from './enemies.js';
import { dropXp, spawnBossLoot, spawnPickup } from './pickups.js';
import { fitDirection, openFinalPortal } from './extraction.js';
import { spawnBeam, spawnEye, spawnStrike } from './hazards.js';
import { zoneBossAt } from './rules.js';
import { abyssBossDown, abyssGateBoss, abyssMinisDue, abyssRageAfter } from './abyss.js';
import { dealPacts } from './pacts.js';

const MAX_BOSSES = 4;
const MAX_PATTERNS = 8;
const AIM_LEN = 90; // teleLen of an 'aim' telegraph (< 100: never mistaken for a dash lane)
// 2.0: a teleport never lands nearer to the player than this (centre to centre) – what the portrait
// frame gives straight up (safeUp 180 − VOID-HERZ r 48 − 12), well clear of body contact (r + 13 = 61)
// and of the ring it fires on landing
const TELE_MIN = 120;
const spot = { x: 0, y: 0 };
const dir = { x: 0, y: 0 };

/** 2.0: the mini-boss of the n-th scheduled mini spawn (0-based): CONFIG.bosses.miniTypes in turn. */
export function miniTypeAt(n) {
  const list = Array.isArray(CONFIG.bosses.miniTypes) && CONFIG.bosses.miniTypes.length ? CONFIG.bosses.miniTypes : ['hunter'];
  return list[((n % list.length) + list.length) % list.length];
}

/** Keys of CONFIG.bosses that define a boss (hunter, boss1 …). */
export const BOSS_TYPES = [];
for (const k in CONFIG.bosses) {
  const v = CONFIG.bosses[k];
  if (v && typeof v === 'object' && typeof v.hp === 'number') BOSS_TYPES.push(k);
}

function makeSlot() {
  return {
    e: null,
    id: 0,
    type: '',
    cfg: null,
    kind: 0, // 1 mini-boss, 2 zone boss
    dmgMul: 1, // zone × heat × repeat multiplier for bullets
    spdMul: 1,
    hpScale: 1, // 2.2 A: the abyss's HP scale of this boss (abilities.bossScale); 1 in every other run
    rateMul: 1, // 2.2 A: × its pattern rate (a depth boss of a later block); 1 in every other run
    act: -1, // running pattern index (-1 = none)
    stage: 0,
    actT: 0,
    sub: 0, // chain dash / volley counter
    acc: 0, // fractional shots (spirals)
    ang: 0, // spiral angle
    spin: 1, // spiral / hover direction
    gap: 0, // pause before the next pattern may start
    alive: 0, // s alive (enrage)
    phase: 0,
    fireT: 0, // throttles 'enemyFire' events of streams
    cds: new Float64Array(MAX_PATTERNS),
  };
}

export function createBossState() {
  const slots = [];
  for (let i = 0; i < MAX_BOSSES; i++) slots.push(makeSlot());
  return {
    slots,
    bulletN: 0, // live boss bullets (counted by updateEnemyBullets)
    zoneAlive: false, // a zone boss lives: the director is damped
    zoneT: 0, // s the current zone boss has been alive (director relief fades out)
    zoneSpawned: false,
    miniCount: 0, // mini-bosses spawned so far (repeat scaling)
    interrupt: false, // revive / WEITERKÄMPFEN: every boss drops its current attack
    // 2.0 Phase 8 diagnostics (never gameplay): spawns that found every boss slot taken, boss bullets
    // the budget refused
    refusedSlots: 0,
    refusedBullets: 0,
    bar: { name: '', title: '', kind: 0, hp: 0, maxHp: 0, phase: 0, color: '', accent: '' },
  };
}

// --- spawning --------------------------------------------------------------------------------

/**
 * One uniform draw → a spot beside the screen: left or right of the player (the frame edge is
 * nearest there), within ±spawnSpread/2 of horizontal, fully outside the frame and ≥ spawnDist away.
 */
function edgeSpot(world, u, r, out) {
  const B = CONFIG.bosses;
  const right = u < 0.5;
  const k = (right ? u : u - 0.5) * 2 - 0.5;
  const a = (right ? 0 : Math.PI) + k * B.spawnSpread;
  const c = Math.cos(a);
  const s = Math.sin(a);
  let d = (world.frame.spawnHW + r + 12) / Math.max(0.2, Math.abs(c));
  if (d < B.spawnDist) d = B.spawnDist;
  out.x = world.player.x + c * d;
  out.y = world.player.y + s * d;
  return out;
}

/** Index of a free boss slot, or -1. */
function freeSlot(st) {
  for (let i = 0; i < st.slots.length; i++) if (st.slots[i].e === null) return i;
  return -1;
}

/**
 * Spawns boss `type` (kind 1 mini / 2 zone) at (x, y). Returns the enemy or null (no free slot).
 * tune (2.2 A, the abyss only): { rep, hpScale, dmg, rateMul } – its repeat step instead of the mini count, HP × hpScale,
 * damage × dmg, pattern rate × rateMul. Without it everything is as before.
 */
export function spawnBossAt(world, type, kind, x, y, tune) {
  const B = CONFIG.bosses;
  const cfg = B[type];
  if (!cfg || typeof cfg.hp !== 'number') return null;
  const st = world.bossState;
  const si = freeSlot(st);
  if (si < 0) {
    st.refusedSlots++;
    return null;
  }
  const s = st.slots[si];
  const rep = tune ? tune.rep : kind === 1 ? st.miniCount : 0;
  const m = world.mods;
  let hp = cfg.hp * (kind === 1 ? m.miniHp : m.bossHp) * (1 + (cfg.hpRepeat || 0) * rep);
  // 2.1.2: × mods.bossDamage for the zone boss (later zones: its attacks hit harder)
  let dmgMul = m.damage * (1 + (cfg.dmgRepeat || 0) * rep) * (kind === 2 ? (m.bossDamage ?? 1) : 1);
  if (tune) {
    hp *= tune.hpScale;
    dmgMul *= tune.dmg;
  }
  const e = spawnBossEntity(world, type, cfg, kind, x, y, hp, cfg.damage * dmgMul, cfg.speed * m.speed);
  if (e === null) return null;
  if (kind === 1) st.miniCount++;
  e.bossSlot = si;
  s.e = e;
  s.id = e.id;
  s.type = type;
  s.cfg = cfg;
  s.kind = kind;
  s.dmgMul = dmgMul;
  s.spdMul = m.speed;
  s.hpScale = tune ? tune.hpScale : 1;
  s.rateMul = tune ? tune.rateMul : 1;
  s.act = -1;
  s.stage = 0;
  s.actT = 0;
  s.sub = 0;
  s.acc = 0;
  s.ang = 0;
  s.spin = 1;
  s.gap = B.introGap;
  s.alive = 0;
  s.phase = 0;
  s.fireT = 0;
  const pats = cfg.patterns;
  for (let k = 0; k < pats.length && k < MAX_PATTERNS; k++) s.cds[k] = pats[k].every * (pats[k].first ?? 0.4 + 0.15 * k);
  if (kind === 2) {
    st.zoneAlive = true;
    st.zoneT = 0;
  }
  e.face = Math.atan2(world.player.y - y, world.player.x - x); // 2.0: a shield faces the player at once
  world.events.emit('spawnBoss', e.x, e.y, e.maxHp, kind, 0, cfg.name);
  return e;
}

/** Cheat/debug spawn beside the screen (draws from rngAI, never from rngEvents). */
export function spawnBossNow(world, kind) {
  const zone = kind === 'zone' || kind === 2;
  const type = zone ? world.zone.boss : miniTypeAt(world.bossState.miniCount); // the next one in turn
  const cfg = CONFIG.bosses[type];
  if (!cfg) return null;
  edgeSpot(world, world.rngAI.next(), cfg.radius, spot);
  const e = spawnBossAt(world, type, zone ? 2 : 1, spot.x, spot.y);
  if (e !== null && zone) world.bossState.zoneSpawned = true;
  return e;
}

/** cheats.skipTime: skipped spawns never come. */
export function skipBossSchedule(world) {
  const B = CONFIG.bosses;
  while (world.nextMiniBossAt <= world.time) world.nextMiniBossAt += B.miniEvery;
  if (world.time >= zoneBossAt(world)) world.bossState.zoneSpawned = true;
}

function zoneBossLives(st) {
  for (let i = 0; i < st.slots.length; i++) {
    const s = st.slots[i];
    if (s.e !== null && s.kind === 2 && isLive(s.e, s.id)) return true;
  }
  return false;
}

/**
 * 2.2 A: what the abyss brought due (updateBosses, right after updateAbyss; cheats.abyssDepth): the mini-boss of every
 * depth that has one – JÄGER and PHALANX in turn, its repeat step min(minis so far, CONFIG.abyss.mini.repMax), HP and
 * damage × the depth's factors; skipped when every slot is taken, like a scheduled one – and, in a gate, its depth boss
 * once a slot is free (it waits: the gate opens only with its kill). Every spawn takes one draw from world.rngAbyss.
 */
export function spawnAbyssBosses(world) {
  const ab = world.abyss;
  if (!ab) return;
  const B = CONFIG.bosses;
  const st = world.bossState;
  const due = abyssMinisDue(ab.depth);
  while (ab.minis < due) {
    const n = ab.minis++;
    if (freeSlot(st) < 0) {
      st.refusedSlots++;
      continue;
    }
    const type = miniTypeAt(n);
    edgeSpot(world, world.rngAbyss.next(), B[type].radius, spot);
    spawnBossAt(world, type, 1, spot.x, spot.y, { rep: Math.min(n, CONFIG.abyss.mini.repMax), hpScale: ab.f.hp, dmg: ab.f.damage, rateMul: 1 });
  }
  if (ab.gate > 0 && freeSlot(st) >= 0 && !zoneBossLives(st)) {
    const tune = abyssGateBoss(ab.gate);
    const cfg = B[tune.type];
    if (!cfg) return;
    edgeSpot(world, world.rngAbyss.next(), cfg.radius, spot);
    world.events.emit('abyssGate', spot.x, spot.y, 0, ab.gate, 0, cfg.name);
    spawnBossAt(world, tune.type, 2, spot.x, spot.y, tune);
  }
}

// --- attacks -------------------------------------------------------------------------------

function scaled(n, s) {
  return Math.max(1, Math.round(n * (1 + CONFIG.bosses.phaseCount * s.phase)));
}

function bossBullet(world, e, s, a, speed, r, dmg, life, homing) {
  const st = world.bossState;
  if (st.bulletN >= CONFIG.bosses.bulletBudget) {
    st.refusedBullets++;
    return false;
  }
  const c = Math.cos(a);
  const sn = Math.sin(a);
  const sp = speed * s.spdMul;
  const b = spawnEnemyBullet(world, e.x + c * e.r * 0.7, e.y + sn * e.r * 0.7, c * sp, sn * sp, r, dmg * s.dmgMul, life);
  if (b === null) return false;
  b.boss = true;
  b.homing = homing;
  st.bulletN++;
  return true;
}

function fireRing(world, e, s, count, speed, dmg, r, life) {
  const a0 = world.rngBoss.angle();
  for (let i = 0; i < count; i++) bossBullet(world, e, s, a0 + (i * TAU) / count, speed, r, dmg, life, 0);
  world.events.emit('enemyFire', e.x, e.y, 0, 0, 0, null);
}

function setTele(e, kind, t) {
  e.teleKind = kind;
  e.tele = t < 0.001 ? 0.001 : t > 1 ? 1 : t;
}

function clearTele(e) {
  e.tele = 0;
  e.teleKind = '';
}

function startAction(world, e, s, k, nx, ny) {
  const pat = s.cfg.patterns[k];
  s.act = k;
  s.stage = 0;
  s.actT = 0;
  s.sub = 0;
  s.acc = 0;
  e.teleAngle = Math.atan2(ny, nx);
  if (pat.kind === 'teleport') {
    // target: pat.dist from the player in a random direction, inside the attack frame (clear of the
    // top HUD: frame.up above the player, frame.down below). 2.0 landscape: the frame leaves only 50
    // units above the player, and clamping a steep blink there put it next to (or on top of) a player
    // who stood still – body contact, the ring point-blank. A direction too steep for the frame is
    // folded flatter first (fitDirection: same side, same half), so the clamped target always lies at
    // least TELE_MIN away (pat.dist and the half-width are larger). Portrait fits every direction, its
    // targets stay exactly as before.
    const F = world.frame;
    const p = world.player;
    const a = world.rngBoss.angle();
    const hx = F.attackHW - e.r - 12;
    const hyUp = F.up - e.r - 12;
    const hyDown = F.down - e.r - 12;
    let c = Math.cos(a);
    let sn = Math.sin(a);
    if (fitDirection(c, sn, hyUp, hyDown, TELE_MIN, dir)) {
      c = dir.x;
      sn = dir.y;
    }
    let tx = c * pat.dist;
    let ty = sn * pat.dist;
    if (tx > hx) tx = hx;
    else if (tx < -hx) tx = -hx;
    if (ty > hyDown) ty = hyDown;
    else if (ty < -hyUp) ty = -hyUp;
    e.teleX = p.x + tx;
    e.teleY = p.y + ty;
  }
}

function endAction(e, s) {
  const pat = s.cfg.patterns[s.act];
  s.cds[s.act] = pat.every;
  s.act = -1;
  s.stage = 0;
  s.actT = 0;
  s.sub = 0;
  s.gap = CONFIG.bosses.gap;
  clearTele(e);
}

/** Dash / charge: lane telegraph (aim locks at lockAt), dash, optional bullet ring, recover; chains. */
function actDash(world, e, s, pat, nx, ny) {
  if (s.stage === 0) {
    const T = s.sub > 0 ? pat.tele * (pat.chainTele ?? 0.6) : pat.tele;
    setTele(e, 'lane', s.actT / T);
    if (e.tele < (pat.lockAt ?? 0.6)) e.teleAngle = Math.atan2(ny, nx);
    e.teleLen = pat.speed * s.spdMul * pat.time;
    if (s.actT >= T) {
      s.stage = 1;
      s.actT = 0;
      e.tele = 1;
      e.dashX = Math.cos(e.teleAngle);
      e.dashY = Math.sin(e.teleAngle);
    }
    return 0.08;
  }
  if (s.stage === 1) {
    const sp = pat.speed * s.spdMul;
    e.vx = e.dashX * sp;
    e.vy = e.dashY * sp;
    if (s.actT >= pat.time) {
      s.stage = 2;
      s.actT = 0;
      clearTele(e);
      if (pat.ring) fireRing(world, e, s, scaled(pat.ring.count, s), pat.ring.speed, pat.ring.dmg, pat.ring.r, pat.ring.life);
    }
    return -1;
  }
  if (s.actT >= (pat.recover ?? 0.35)) {
    const chain = (pat.chain || 1) + Math.floor((pat.chainPerPhase || 0) * s.phase);
    if (s.sub + 1 < chain) {
      s.sub++;
      s.stage = 0;
      s.actT = 0;
    } else endAction(e, s);
  }
  return 0.15;
}

/** Ring burst: growing ring telegraph, then bullets in every direction. */
function actRing(world, e, s, pat) {
  setTele(e, 'ring', s.actT / pat.tele);
  e.teleLen = e.r + 40;
  if (s.actT >= pat.tele) {
    fireRing(world, e, s, scaled(pat.count, s), pat.speed, pat.dmg, pat.r, pat.life);
    endAction(e, s);
  }
  return 0.3;
}

/** Aimed fan: aim telegraph (locks at 75 %), then `count` bullets over `spread` rad; volleys. */
function actFan(world, e, s, pat, nx, ny) {
  const T = s.sub > 0 ? pat.tele * 0.55 : pat.tele;
  setTele(e, 'aim', s.actT / T);
  if (e.tele < 0.75) e.teleAngle = Math.atan2(ny, nx);
  e.teleLen = AIM_LEN;
  if (s.actT >= T) {
    const n = scaled(pat.count, s);
    const spread = pat.spread * (1 + 0.15 * s.phase);
    for (let i = 0; i < n; i++) {
      const a = n > 1 ? e.teleAngle - spread * 0.5 + (spread * i) / (n - 1) : e.teleAngle;
      bossBullet(world, e, s, a, pat.speed, pat.r, pat.dmg, pat.life, 0);
    }
    world.events.emit('enemyFire', e.x, e.y, 0, 0, 0, null);
    const volleys = (pat.volleys || 1) + (s.phase >= 2 ? pat.volleysPhase2 || 0 : 0);
    if (s.sub + 1 < volleys) {
      s.sub++;
      s.actT = 0;
    } else endAction(e, s);
  }
  return 0.4;
}

/** Spiral / streams: ring telegraph, then rotating arms of bullets for `time` s. */
function actSpiral(world, e, s, pat, dt) {
  if (s.stage === 0) {
    setTele(e, 'ring', s.actT / pat.tele);
    e.teleLen = e.r + 40;
    if (s.actT >= pat.tele) {
      s.stage = 1;
      s.actT = 0;
      s.acc = 1;
      s.ang = e.teleAngle;
      s.spin = -s.spin;
      clearTele(e);
    }
    return 0.3;
  }
  const arms = Math.min(6, pat.arms + Math.floor((pat.armsPerPhase || 0) * s.phase));
  s.ang += pat.turn * s.spin * dt;
  s.acc += pat.rate * dt;
  while (s.acc >= 1) {
    s.acc -= 1;
    for (let j = 0; j < arms; j++) bossBullet(world, e, s, s.ang + (j * TAU) / arms, pat.speed, pat.r, pat.dmg, pat.life, 0);
  }
  s.fireT -= dt;
  if (s.fireT <= 0) {
    s.fireT = 0.3;
    world.events.emit('enemyFire', e.x, e.y, 0, 0, 0, null);
  }
  if (s.actT >= pat.time) endAction(e, s);
  return pat.move ?? 0.35;
}

/** Summon: short ring telegraph, then minions in a circle around the boss (not counted by the director). */
function actSummon(world, e, s, pat) {
  setTele(e, 'ring', s.actT / pat.tele);
  e.teleLen = e.r + 28;
  if (s.actT >= pat.tele) {
    const room = CONFIG.bosses.summonCap - world.director.summons;
    const n = Math.min(scaled(pat.count, s), room);
    const a0 = world.rngBoss.angle();
    const R = e.r + 22;
    for (let i = 0; i < n; i++) {
      const a = a0 + (i * TAU) / n;
      const m = spawnEnemy(world, pat.type, e.x + Math.cos(a) * R, e.y + Math.sin(a) * R, false, false, null);
      if (m === null) break;
      m.summon = true;
      m.kbx = Math.cos(a) * 140;
      m.kby = Math.sin(a) * 140;
    }
    endAction(e, s);
  }
  return 0.3;
}

/** Teleport: target marker (teleX, teleY) fills, the boss blinks there and fires a ring. */
function actTeleport(world, e, s, pat) {
  setTele(e, 'teleport', s.actT / pat.tele);
  if (s.actT >= pat.tele) {
    e.x = e.teleX;
    e.y = e.teleY;
    e.kbx = 0;
    e.kby = 0;
    if (pat.ring) fireRing(world, e, s, scaled(pat.ring.count, s), pat.ring.speed, pat.ring.dmg, pat.ring.r, pat.ring.life);
    endAction(e, s);
  }
  return 0;
}

/**
 * 2.0 Lightning volley: ring telegraph, then strikes around the player – the first on the player's
 * spot, the others within `spread` – each with its own ground warning (staggered). They burn the horde
 * too (enemyDmg), never a boss; they end with their boss.
 */
function actStrikes(world, e, s, pat) {
  setTele(e, 'ring', s.actT / pat.tele);
  e.teleLen = e.r + 36;
  if (s.actT >= pat.tele) {
    const n = Math.min(12, pat.count + Math.floor((pat.countPerPhase || 0) * s.phase));
    const p = world.player;
    const rng = world.rngBoss;
    const F = world.frame;
    const r = pat.r;
    const hx = F.attackHW - r - 6;
    const up = F.up - r - 6;
    const down = F.down - r - 6;
    const dmg = pat.dmg * s.dmgMul;
    const edmg = (pat.enemyDmg || 0) * world.director.hpMul * world.mods.hp;
    for (let i = 0; i < n; i++) {
      let ox = 0;
      let oy = 0;
      if (i > 0) {
        const a = rng.angle();
        const dist = 50 + rng.next() * pat.spread;
        ox = Math.cos(a) * dist;
        oy = Math.sin(a) * dist;
        if (ox > hx) ox = hx;
        else if (ox < -hx) ox = -hx;
        if (oy > down) oy = down;
        else if (oy < -up) oy = -up;
      }
      const h = spawnStrike(world, p.x + ox, p.y + oy, r, pat.warn + i * (pat.stagger || 0), dmg, edmg, true);
      if (h === null) break;
      h.slot = e.bossSlot;
      h.sid = e.id;
    }
    world.events.emit('enemyFire', e.x, e.y, 0, 0, 0, null);
    endAction(e, s);
  }
  return 0.3;
}

/**
 * 2.0 Lightning wheel: ring telegraph, then `arms` spokes around the boss – dim for `warn` s, then live
 * for `time` s while they turn (the direction flips every wheel). The boss drifts slowly meanwhile.
 */
function actWheel(world, e, s, pat) {
  if (s.stage === 0) {
    setTele(e, 'ring', s.actT / pat.tele);
    e.teleLen = e.r + 40;
    if (s.actT >= pat.tele) {
      s.stage = 1;
      s.actT = 0;
      s.spin = -s.spin;
      clearTele(e);
      const arms = Math.min(6, pat.arms + Math.floor((pat.armsPerPhase || 0) * s.phase));
      const a0 = world.rngBoss.angle();
      let made = 0;
      for (let i = 0; i < arms; i++) {
        if (spawnBeam(world, e, e.bossSlot, a0 + (i * TAU) / arms, pat.turn * s.spin, pat.len, pat.width, pat.warn, pat.time, pat.dmg * s.dmgMul) === null) break;
        made++;
      }
      if (made > 0) world.events.emit('bossWheel', e.x, e.y, pat.len, made, 0, null); // its own sound (2.0 QA)
    }
    return 0.3;
  }
  if (s.actT >= pat.warn + pat.time) endAction(e, s);
  return 0.25;
}

/**
 * 2.0 Storm eye (from pattern.minPhase): ring telegraph, then the eye closes around the player's
 * spot – a ring that shrinks from r0 to r1 after its own warning; outside it the storm hurts. The
 * boss attacks on meanwhile; the eye ends with its boss.
 */
function actEye(world, e, s, pat) {
  if (s.stage === 0) {
    setTele(e, 'ring', s.actT / pat.tele);
    e.teleLen = e.r + 46;
    if (s.actT >= pat.tele) {
      s.stage = 1;
      s.actT = 0;
      clearTele(e);
      const p = world.player;
      const h = spawnEye(world, p.x, p.y, pat.r0, pat.r1, pat.warn, pat.time, pat.dmg * s.dmgMul);
      if (h !== null) {
        h.slot = e.bossSlot;
        h.sid = e.id;
        world.events.emit('bossEye', p.x, p.y, pat.r0, 0, 0, null); // its own sound (2.0 QA)
      }
    }
    return 0.3;
  }
  if (s.actT >= 0.4) endAction(e, s);
  return 0.5;
}

/**
 * 2.0 Minefield (PHALANX): ring telegraph, then `count` mines around the player, each with its own
 * fuse (`warn`, staggered); a mine only hurts the player and ends with its boss.
 */
function actMines(world, e, s, pat) {
  setTele(e, 'ring', s.actT / pat.tele);
  e.teleLen = e.r + 30;
  if (s.actT >= pat.tele) {
    const n = Math.min(12, pat.count + Math.floor((pat.countPerPhase || 0) * s.phase));
    const p = world.player;
    const rng = world.rngBoss;
    const F = world.frame;
    const r = pat.r;
    const hx = F.attackHW - r - 6;
    const up = F.up - r - 6;
    const down = F.down - r - 6;
    const a0 = rng.angle();
    for (let i = 0; i < n; i++) {
      const a = a0 + (i * TAU) / n + (rng.next() - 0.5) * 0.5;
      const dist = 40 + rng.next() * pat.spread;
      let ox = Math.cos(a) * dist;
      let oy = Math.sin(a) * dist;
      if (ox > hx) ox = hx;
      else if (ox < -hx) ox = -hx;
      if (oy > down) oy = down;
      else if (oy < -up) oy = -up;
      const h = spawnStrike(world, p.x + ox, p.y + oy, r, pat.warn + i * (pat.stagger || 0), pat.dmg * s.dmgMul, 0, true);
      if (h === null) break;
      h.style = 1;
      h.slot = e.bossSlot;
      h.sid = e.id;
    }
    world.events.emit('enemyFire', e.x, e.y, 0, 0, 0, null);
    endAction(e, s);
  }
  return 0.3;
}

/** Homing orbs: aim telegraph, then slow orbs that turn towards the player. */
function actOrbs(world, e, s, pat, nx, ny) {
  setTele(e, 'aim', s.actT / pat.tele);
  if (e.tele < 0.75) e.teleAngle = Math.atan2(ny, nx);
  e.teleLen = AIM_LEN;
  if (s.actT >= pat.tele) {
    const n = scaled(pat.count, s);
    for (let i = 0; i < n; i++) {
      const a = n > 1 ? e.teleAngle - pat.spread * 0.5 + (pat.spread * i) / (n - 1) : e.teleAngle;
      bossBullet(world, e, s, a, pat.speed, pat.r, pat.dmg, pat.life, pat.homing);
    }
    world.events.emit('enemyFire', e.x, e.y, 0, 0, 0, null);
    endAction(e, s);
  }
  return 0.4;
}

function runAction(world, e, s, dt, nx, ny) {
  const pat = s.cfg.patterns[s.act];
  s.actT += dt;
  switch (pat.kind) {
    case 'dash':
      return actDash(world, e, s, pat, nx, ny);
    case 'ring':
      return actRing(world, e, s, pat);
    case 'fan':
      return actFan(world, e, s, pat, nx, ny);
    case 'spiral':
      return actSpiral(world, e, s, pat, dt);
    case 'summon':
      return actSummon(world, e, s, pat);
    case 'teleport':
      return actTeleport(world, e, s, pat);
    case 'orbs':
      return actOrbs(world, e, s, pat, nx, ny);
    case 'strikes':
      return actStrikes(world, e, s, pat);
    case 'wheel':
      return actWheel(world, e, s, pat);
    case 'eye':
      return actEye(world, e, s, pat);
    case 'mines':
      return actMines(world, e, s, pat);
    default:
      endAction(e, s);
      return 1;
  }
}

// --- per-step update -------------------------------------------------------------------------

function updateBoss(world, s, dt) {
  const B = CONFIG.bosses;
  const e = s.e;
  const cfg = s.cfg;
  const p = world.player;
  s.alive += dt;
  const ph = cfg.phases;
  if (ph && s.phase < ph.length && e.hp <= e.maxHp * ph[s.phase]) {
    s.phase++;
    e.phase = s.phase;
    world.events.emit('bossPhase', e.x, e.y, s.phase, s.kind, 0, null);
  }
  // 2.3 B: a warden (the abyss's depth boss) enrages after CONFIG.abyss.rage.after s (the pact Zeitdruck: sooner) and
  // harder (rage.mul); every other boss – the abyss's mini-bosses, zone runs, the daily, the weekly – as before
  const warden = s.kind === 2 && !!world.abyss;
  if (!e.enraged && s.alive >= (warden ? abyssRageAfter(world) : B.enrageAfter)) {
    e.enraged = true;
    if (warden) world.events.emit('wardenRage', e.x, e.y, 0, world.abyss.gate, 0, null);
  }
  const rageMul = warden ? CONFIG.abyss.rage.mul : B.enrageMul;
  // 2.1.2: × mods.bossRate for the zone boss (later zones: faster patterns); 2.2 A: × the slot's rateMul (a depth
  // boss of a later block; 1 everywhere else, and x × 1 is x: the other runs are unchanged)
  const rate = (1 + B.phaseRate * s.phase) * (e.enraged ? rageMul : 1) * (s.kind === 2 ? (world.mods.bossRate ?? 1) : 1) * s.rateMul;

  const dx = p.x - e.x;
  const dy = p.y - e.y;
  const d = Math.sqrt(dx * dx + dy * dy) || 0.001;
  const nx = dx / d;
  const ny = dy / d;
  const F = world.frame;
  const ax = Math.abs(dx);
  // leash frame (symmetric); a tighter frame here makes the leash flip at its edge (jittery turns)
  const onScreen = ax < F.leashHW - e.r * 0.5 && Math.abs(dy) < F.leashHH - e.r * 0.5;
  // attack frame: patterns only start clear of the top HUD (dy > 0: the boss is above the player)
  const canAttack = ax < F.attackHW - e.r * 0.5 && dy < F.up - e.r * 0.5 && -dy < F.down - e.r * 0.5;

  // movement intent: chase, or hover at keepDist circling the player; off screen or far behind it
  // catches up (leash), so kiting never parks a boss outside the guns' reach
  let spd = e.speed * (e.enraged ? rageMul : 1);
  const leash = !onScreen || d > B.leash.dist;
  if (leash) {
    spd *= B.leash.speedMul;
    const ps = world.stats.moveSpeed * B.leash.playerMul;
    if (spd < ps) spd = ps;
  }
  let mvx;
  let mvy;
  const keep = cfg.keepDist || 0;
  if (keep > 0 && !leash) {
    let radial = (d - keep) / 70;
    if (radial > 1) radial = 1;
    else if (radial < -1) radial = -1;
    const tang = 0.55 * s.spin;
    let ux = nx * radial - ny * tang;
    let uy = ny * radial + nx * tang;
    const ul = Math.sqrt(ux * ux + uy * uy) || 1;
    ux /= ul;
    uy /= ul;
    mvx = ux * spd;
    mvy = uy * spd;
  } else {
    mvx = nx * spd;
    mvy = ny * spd;
  }

  const pats = cfg.patterns;
  const n = pats.length < MAX_PATTERNS ? pats.length : MAX_PATTERNS;
  for (let k = 0; k < n; k++) if (s.cds[k] > 0) s.cds[k] -= dt * rate;
  let moveMul = 1;
  if (s.act < 0) {
    if (s.gap > 0) s.gap -= dt * rate;
    else if (canAttack && p.alive) {
      for (let k = 0; k < n; k++) {
        if (s.cds[k] <= 0 && (pats[k].minPhase || 0) <= s.phase) {
          startAction(world, e, s, k, nx, ny);
          break;
        }
      }
    }
  }
  if (s.act >= 0) moveMul = runAction(world, e, s, dt, nx, ny);
  if (moveMul >= 0) {
    e.vx = mvx * moveMul;
    e.vy = mvy * moveMul;
  }
  e.angle += dt * (cfg.spin || 1) * (e.enraged ? 1.6 : 1);
  // 2.0 shield: turns towards the player at shield.turn rad/s; locked while charging (stage 1 of a
  // dash) – right after a charge its back is open
  if (cfg.shield) {
    if (e.blockT > 0) e.blockT -= dt;
    const charging = s.act >= 0 && pats[s.act].kind === 'dash' && s.stage === 1;
    if (charging) e.face = Math.atan2(e.dashY, e.dashX);
    else {
      let da = Math.atan2(ny, nx) - e.face;
      da -= TAU * Math.round(da / TAU);
      const turn = cfg.shield.turn * (e.enraged ? rageMul : 1) * dt;
      e.face += da > turn ? turn : da < -turn ? -turn : da;
      if (e.face > Math.PI) e.face -= TAU;
      else if (e.face < -Math.PI) e.face += TAU;
    }
  }
}

/** Step: schedule (mini-boss every miniEvery s, zone boss at zoneAt – 2.2: zoneBossAt), AI, phases, boss bar. */
export function updateBosses(world, dt) {
  const B = CONFIG.bosses;
  const st = world.bossState;
  while (world.time >= world.nextMiniBossAt) {
    const u = world.rngEvents.next(); // exactly one draw per scheduled spawn
    const type = miniTypeAt(st.miniCount); // 2.0: JÄGER and PHALANX take turns
    edgeSpot(world, u, B[type].radius, spot);
    spawnBossAt(world, type, 1, spot.x, spot.y);
    world.nextMiniBossAt += B.miniEvery;
  }
  if (!st.zoneSpawned && world.time >= zoneBossAt(world)) {
    st.zoneSpawned = true;
    const u = world.rngEvents.next();
    const type = world.zone.boss;
    if (type && B[type]) {
      edgeSpot(world, u, B[type].radius, spot);
      spawnBossAt(world, type, 2, spot.x, spot.y);
    }
  }
  if (world.abyss) spawnAbyssBosses(world);

  let bar = null;
  let zoneAlive = false;
  for (let i = 0; i < st.slots.length; i++) {
    const s = st.slots[i];
    if (s.e === null) continue;
    if (!isLive(s.e, s.id)) {
      s.e = null;
      continue;
    }
    if (st.interrupt && s.act >= 0) endAction(s.e, s);
    updateBoss(world, s, dt);
    if (s.kind === 2) {
      zoneAlive = true;
      if (s.alive > st.zoneT) st.zoneT = s.alive;
    }
    if (bar === null || (s.kind === 2 && bar.kind !== 2)) bar = s;
  }
  st.interrupt = false;
  st.zoneAlive = zoneAlive;
  if (bar === null) {
    world.bossBar = null;
    world.boss = null;
    return;
  }
  const e = bar.e;
  const b = st.bar;
  b.name = bar.cfg.name;
  b.title = bar.cfg.title;
  b.kind = bar.kind;
  b.hp = e.hp > 0 ? e.hp : 0;
  b.maxHp = e.maxHp;
  b.phase = bar.phase;
  b.color = bar.cfg.color;
  b.accent = bar.cfg.accent;
  world.bossBar = b;
  world.boss = e;
}

// --- kill ----------------------------------------------------------------------------------

/** Called by killEnemy for bosses: XP shower, credit cache, chest, heal; zone boss → final portal. */
export function bossKilled(world, e) {
  const st = world.bossState;
  const cfg = CONFIG.bosses[e.type];
  const si = e.bossSlot;
  if (si >= 0 && si < st.slots.length && st.slots[si].e === e) st.slots[si].e = null;
  clearTele(e);
  if (!cfg) return;
  const n = e.boss === 2 ? 8 : 5;
  const per = Math.max(1, Math.round(e.xp / n));
  for (let i = 0; i < n; i++) {
    const a = (i * TAU) / n;
    dropXp(world, e.x + Math.cos(a) * e.r * 0.5, e.y + Math.sin(a) * e.r * 0.5, per);
  }
  let lx = e.x;
  let ly = e.y;
  const p = world.player;
  if (e.boss === 2) {
    world.bossKilled = true;
    world.zoneBossDone = true;
    // 2.2 A: a depth boss – the gate opens, the next depth starts now (its golden portal is the abyss's exit); 2.3:
    // it pays the warden's wage (abyssBossDown) and the pacts are dealt once its portal is open
    const down = world.abyss ? abyssBossDown(world) : false;
    const pt = openFinalPortal(world, e.x, e.y);
    if (down) dealPacts(world);
    // keep the loot just outside the portal on the player's side (collecting it never charges the portal)
    const gx = p.x - pt.x;
    const gy = p.y - pt.y;
    const gl = Math.sqrt(gx * gx + gy * gy) || 1;
    const off = pt.r + 26;
    const ox = lx - pt.x;
    const oy = ly - pt.y;
    if (ox * ox + oy * oy < off * off) {
      lx = pt.x + (gx / gl) * off;
      ly = pt.y + (gy / gl) * off;
    }
  } else {
    world.miniBossKills++;
  }
  // 2.1.2: the zone boss's cache and chest × mods.bossPay (by its toughness)
  const gain = world.stats.creditGain * world.mods.credits * (world.mods.cache ?? 1) * (e.boss === 2 ? (world.mods.bossPay ?? 1) : 1) * (world.mods.pay ?? 1); // pay: the daily (whole credits, at least 1)
  // side by side, perpendicular to the player direction
  let qx = p.y - ly;
  let qy = lx - p.x;
  const ql = Math.sqrt(qx * qx + qy * qy) || 1;
  qx = (qx / ql) * 15;
  qy = (qy / ql) * 15;
  // 2.3 C: the abyss pays its wage only – no credit cache, and the chest comes for its cards alone (worth 0)
  if (!world.abyss) spawnBossLoot(world, 'credit', lx - qx, ly - qy, Math.max(1, Math.round(cfg.credits * gain)));
  if (cfg.chest) spawnBossLoot(world, 'chest', lx + qx, ly + qy, world.abyss ? 0 : Math.max(1, Math.round(cfg.chestCredits * gain)));
  if (cfg.heal) spawnPickup(world, 'heal', lx, ly, 0);
}
