// Autoplay bot for headless tests and ?bot=1: samples move directions and scores each against
// predicted enemy positions, dash lines, boss telegraphs, bullets (closest approach) and – 2.0 – the
// hazards on the ground (strikes about to land, electric trails, boss beams, the storm eye), then
// adds pickup attraction and inertia. Pure function of the world (scratch state lives in world.bot).
//
// Portal policy (world.bot, optional; tests set it right after createWorld):
//   world.bot = { extractAt: n, extractFinal: bool }
//   extractAt   (default CONFIG.bot.extractAt) extract at the first portal whose index ≥ n; 0 = never
//   extractFinal (default true) always extract at the golden final portal (zone boss killed)
//   abyssExit   2.2 A (DER ABGRUND, whose only exit is the golden portal after a depth boss): extract at the golden
//               portal once this many depth bosses fell (k = 1: after the first), 0 = never; without it extractFinal
//               decides (true: the first). extractAt counts for nothing there (the abyss plans no portal)
//   pacts       2.3 D (the abyss's pacts after every warden): 'none' (default) declines every offer, 'first' takes
//               the first pact offered (offer[0]). botPact(world) returns the choice for state 'pact' (the caller
//               applies it with choosePact) – always null or a pact choosePact takes, so the bot never hangs there
// When the bot intends to extract it flies into the portal and holds still inside; otherwise it
// keeps out of portals. botPortal(world) returns the decision for state 'portal' (the caller
// applies it with chooseExtraction).
// 2.0 Phase 5: world.bot.abilities === true lets botInput request special abilities (out.ab, see
// botAbility); without it out.ab is always 0, so balance and determinism runs keep their numbers.
import { CONFIG } from '../config.js';
import { TAU } from '../core/math.js';
import { AI_BOSS, AI_CHASE, AI_DASHER, DASH_APPROACH } from './enemies.js';
import { HZ_BEAM, HZ_EYE, HZ_STRIKE, HZ_TRAIL } from './hazards.js';

const BC = CONFIG.bot;
const NDIR = BC.dirs;
const DX = new Float64Array(NDIR);
const DY = new Float64Array(NDIR);
for (let k = 0; k < NDIR; k++) {
  DX[k] = Math.cos((k * TAU) / NDIR);
  DY[k] = Math.sin((k * TAU) / NDIR);
}
const scores = new Float64Array(NDIR);
const MAX_NEAR = 192;
const nearE = new Array(MAX_NEAR).fill(null);
const MAX_BUL = 160;
const nearB = new Array(MAX_BUL).fill(null);
const MAX_CAND = 40;
const MAX_HZ = 96;
const nearH = new Array(MAX_HZ).fill(null);
const candP = new Array(MAX_CAND).fill(null);
const candV = new Float64Array(MAX_CAND);
const candD = new Float64Array(MAX_CAND);

function botState(world) {
  let st = world.bot;
  if (st === null || st === undefined) st = world.bot = {};
  if (st.dx === undefined) {
    st.dx = 0;
    st.dy = -1;
    st.wander = 0;
    st.danger = 0;
  }
  return st;
}

/** Portal policy: does the bot want to extract through portal `pt`? (ab: world.abyss, 2.2 A) */
function wantsExtract(st, pt, ab) {
  const fin = typeof st.extractFinal === 'boolean' ? st.extractFinal : true;
  if (ab) {
    if (!pt.final) return false;
    const k = typeof st.abyssExit === 'number' ? st.abyssExit : fin ? 1 : 0;
    return k > 0 && ab.bosses >= k;
  }
  const at = typeof st.extractAt === 'number' ? st.extractAt : BC.extractAt;
  if (pt.final && fin) return true;
  return at > 0 && pt.index >= at;
}

/** Decision for state 'portal': true = EXTRAHIEREN, false = WEITERKÄMPFEN (caller applies it). */
export function botPortal(world) {
  if (world.state !== 'portal' || world.portal === null) return false;
  return wantsExtract(botState(world), world.portal, world.abyss);
}

/** 2.3 D: the choice for state 'pact' (pacts policy, see the header): a pact id of the offer, or null (none). */
export function botPact(world) {
  const ab = world.abyss;
  if (!ab || world.state !== 'pact' || !Array.isArray(ab.offer) || ab.offer.length === 0) return null;
  const st = botState(world);
  if (st.pacts !== 'first') return null;
  // 2.3 review: only what choosePact takes – a pact that exists and is not taken yet (an offer never holds anything
  // else); a caller that applies the answer as it comes would wait on a refused one for ever
  const id = ab.offer[0];
  return typeof id === 'string' && CONFIG.abyss.pacts.order.indexOf(id) >= 0 && ab.pacts.indexOf(id) < 0 ? id : null;
}

/** Distance² from the player to a hazard's segment (trail, beam). */
function segDistTo(px, py, h) {
  return segDist2(px, py, h.x, h.y, h.x2, h.y2);
}

/** Distance² from point (px, py) to segment (ax, ay)–(bx, by). */
function segDist2(px, py, ax, ay, bx, by) {
  const vx = bx - ax;
  const vy = by - ay;
  const wx = px - ax;
  const wy = py - ay;
  const l2 = vx * vx + vy * vy;
  let t = l2 > 0 ? (wx * vx + wy * vy) / l2 : 0;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  const dx = wx - vx * t;
  const dy = wy - vy * t;
  return dx * dx + dy * dy;
}

/**
 * 2.0 Phase 5: which ability the bot asks for (0 none, 1 NEON NOVA, 2 PHANTOM DASH, 3 VOID STORM).
 * NOVA when a crowd (or a volley of bullets) is close, or when it is in danger with enemies in
 * reach; DASH when the danger is high and the landing point along the chosen direction (dx, dy) is
 * clearly calmer; STORM when a big crowd or a boss is within its reach.
 */
function botAbility(world, ne, nb, danger, dx, dy) {
  const ab = world.abilities;
  if (!ab) return 0;
  const A = CONFIG.abilities;
  const U = BC.abilityUse;
  const p = world.player;
  const px = p.x;
  const py = p.y;
  const nR = A.nova.radius * U.novaReach;
  const sR = A.storm.radius * U.stormReach;
  let nNova = 0;
  let nStorm = 0;
  let boss = false;
  for (let i = 0; i < ne; i++) {
    const e = nearE[i];
    const ex = e.x - px;
    const ey = e.y - py;
    const d2 = ex * ex + ey * ey;
    const rn = nR + e.r;
    if (d2 < rn * rn) nNova += e.boss > 0 ? 4 : e.elite ? 2 : 1;
    const rs = sR + e.r;
    if (d2 < rs * rs) {
      nStorm += e.elite ? 2 : 1;
      if (e.boss > 0) boss = true;
    }
  }
  let bNova = 0;
  const bR2 = A.nova.radius * A.nova.radius;
  for (let i = 0; i < nb; i++) {
    const b = nearB[i];
    const bx = b.x - px;
    const by = b.y - py;
    if (bx * bx + by * by < bR2) bNova++;
  }
  const hurt = p.hp < p.maxHp * U.hurtHp;
  if (ab.nova.cd <= 0 && (nNova >= U.novaCrowd || bNova >= U.novaBullets || (danger >= U.novaDanger && nNova >= U.novaDangerCrowd))) return 1;
  if (ab.storm.cd <= 0 && (nStorm >= U.stormCrowd || boss)) return 3;
  if (ab.dash.cd <= 0 && (dx !== 0 || dy !== 0) && (danger >= U.dashDanger || (hurt && danger >= U.dashDanger * 0.5))) {
    // landing point: clearly calmer than where the ship is now
    const D = A.dash.distance;
    const lx = px + dx * D;
    const ly = py + dy * D;
    const pad = p.r + U.dashLandPad;
    let here = 0;
    let there = 0;
    for (let i = 0; i < ne; i++) {
      const e = nearE[i];
      const w = 1 + e.damage / 20 + (e.boss > 0 ? 2 : 0);
      const rr = e.r + pad;
      let ex = e.x - px;
      let ey = e.y - py;
      if (ex * ex + ey * ey < rr * rr) here += w;
      ex = e.x - lx;
      ey = e.y - ly;
      if (ex * ex + ey * ey < rr * rr) there += w;
    }
    if (there <= here * U.dashLandRatio) return 2;
  }
  return 0;
}

/** Sets out.mx / out.my (unit vector or 0) for the current world, and out.ab (2.0). Returns out. */
export function botInput(world, out) {
  const st = botState(world);
  const p = world.player;
  out.mx = 0;
  out.my = 0;
  out.ab = 0;
  if (world.state !== 'playing' || !p.alive) return out;
  const speed = world.stats.moveSpeed;
  const px = p.x;
  const py = p.y;
  const pr = p.r;

  // Gather nearby threats: the close ring first so a crowd never pushes them out of the cap.
  const sense2 = BC.senseRadius * BC.senseRadius;
  const close2 = sense2 * 0.25;
  let ne = 0;
  const en = world.enemies;
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < en.count && ne < MAX_NEAR; i++) {
      const e = en.items[i];
      if (!e.alive) continue;
      const dx = e.x - px;
      const dy = e.y - py;
      const d2 = dx * dx + dy * dy;
      if (pass === 0 ? d2 < close2 : d2 >= close2 && d2 < sense2) nearE[ne++] = e;
    }
  }
  let nb = 0;
  const eb = world.enemyBullets;
  for (let i = 0; i < eb.count && nb < MAX_BUL; i++) {
    const b = eb.items[i];
    if (!b.alive) continue;
    const dx = b.x - px;
    const dy = b.y - py;
    if (dx * dx + dy * dy < 90000) nearB[nb++] = b;
  }

  // 2.0: hazards that can matter within the longest horizon
  let nh = 0;
  const hzp = world.hazards;
  if (hzp && hzp.count > 0) {
    const reach2 = (speed * BC.horizons[BC.horizons.length - 1] + 300) ** 2;
    for (let i = 0; i < hzp.count && nh < MAX_HZ; i++) {
      const h = hzp.items[i];
      if (!h.alive) continue;
      if (h.kind === HZ_STRIKE && h.hit) continue;
      if (h.kind !== HZ_EYE) {
        const dx = h.x - px;
        const dy = h.y - py;
        if (dx * dx + dy * dy > reach2 && (h.kind === HZ_STRIKE || segDistTo(px, py, h) > reach2)) continue;
      }
      nearH[nh++] = h;
    }
  }

  // Pickup target: the best cluster value / distance, avoiding crowded spots; heal when hurt.
  let tx = 0;
  let ty = 0;
  let attract = 0;
  {
    const pk = world.pickups;
    const range2 = BC.pickupRange * BC.pickupRange;
    const hurt = p.hp < p.maxHp * BC.healHp;
    let nc = 0;
    for (let i = 0; i < pk.count; i++) {
      const q = pk.items[i];
      if (!q.alive || q.magnetized) continue;
      const dx = q.x - px;
      const dy = q.y - py;
      const d2 = dx * dx + dy * dy;
      if (d2 > range2) continue;
      let v;
      if (q.kind === 'xp') v = 1 + q.value * 0.2;
      else if (q.kind === 'credit') v = q.tier > 0 ? 10 : 0.8;
      else if (q.kind === 'heal') v = hurt ? 14 : 0;
      else if (q.kind === 'chest') v = 30;
      else v = 6; // magnet
      if (v <= 0) continue;
      const d = Math.sqrt(d2);
      if (nc < MAX_CAND) {
        candP[nc] = q;
        candV[nc] = v;
        candD[nc] = d;
        nc++;
      } else {
        // keep the nearest MAX_CAND candidates
        let far = 0;
        for (let k = 1; k < MAX_CAND; k++) if (candD[k] > candD[far]) far = k;
        if (d < candD[far]) {
          candP[far] = q;
          candV[far] = v;
          candD[far] = d;
        }
      }
    }
    let best = -1;
    let bestS = 0;
    const cl2 = BC.clusterRadius * BC.clusterRadius;
    for (let i = 0; i < nc; i++) {
      const q = candP[i];
      let v = candV[i];
      for (let j = 0; j < nc; j++) {
        if (j === i) continue;
        const o = candP[j];
        const dx = o.x - q.x;
        const dy = o.y - q.y;
        if (dx * dx + dy * dy < cl2) v += candV[j] * 0.6;
      }
      let crowd = 0;
      for (let j = 0; j < ne; j++) {
        const e = nearE[j];
        const dx = e.x - q.x;
        const dy = e.y - q.y;
        const rr = e.r + 34;
        if (dx * dx + dy * dy < rr * rr) crowd += 1 + e.damage / 15;
      }
      const s = v / ((candD[i] + 50) * (1 + crowd * 0.6));
      if (s > bestS) {
        bestS = s;
        best = i;
      }
    }
    if (best >= 0) {
      const q = candP[best];
      const dx = q.x - px;
      const dy = q.y - py;
      const d = candD[best] || 1;
      tx = dx / d;
      ty = dy / d;
      const hpFrac = p.hp / p.maxHp;
      attract = BC.pickupWeight * (0.5 + hpFrac) * (q.kind === 'heal' ? 2.5 : 1);
    } else {
      // wander slowly so the bot keeps meeting enemies
      st.wander += 0.004;
      tx = Math.cos(st.wander);
      ty = Math.sin(st.wander);
      attract = 0.12;
    }
  }

  // Portal: fly in (and hold still inside) when extracting, otherwise keep out of it.
  const pt = world.portal;
  const portalGo = pt !== null && wantsExtract(st, pt, world.abyss);
  let portalD = Infinity;
  if (pt !== null) {
    const dx = pt.x - px;
    const dy = pt.y - py;
    portalD = Math.sqrt(dx * dx + dy * dy);
    if (portalGo && portalD > 1) {
      // the pull grows close to the portal: a player pushes through the last metres
      tx = dx / portalD;
      ty = dy / portalD;
      const near = portalD < BC.portalNear ? 1 - portalD / BC.portalNear : 0;
      attract = BC.portalWeight * (1 + 3 * near);
    }
  }

  for (let k = 0; k < NDIR; k++) scores[k] = attract * (DX[k] * tx + DY[k] * ty) + BC.inertia * (DX[k] * st.dx + DY[k] * st.dy);
  // Boss fight: keep the boss on screen like a player would (the guns only aim at what is visible).
  const bo = world.boss;
  if (bo !== null && bo.alive && !portalGo) {
    const bx = bo.x - px;
    const by = bo.y - py;
    const eb = BC.bossEngageBox;
    if (Math.abs(bx) > eb[0] || Math.abs(by) > eb[1]) {
      const bl = Math.sqrt(bx * bx + by * by) || 1;
      for (let k = 0; k < NDIR; k++) scores[k] += BC.bossEngage * ((DX[k] * bx + DY[k] * by) / bl);
    }
  }
  // 2.0: a shielded boss is hit from the side or back – the bot works its way round it, like a player
  if (bo !== null && bo.alive && !portalGo && bo.cfg && bo.cfg.shield) {
    const fd = BC.flankDist || 130;
    const gx = bo.x - Math.cos(bo.face) * fd - px;
    const gy = bo.y - Math.sin(bo.face) * fd - py;
    const gl = Math.sqrt(gx * gx + gy * gy);
    if (gl > 20) for (let k = 0; k < NDIR; k++) scores[k] += (BC.flank || 1.6) * ((DX[k] * gx + DY[k] * gy) / gl);
  }
  if (pt !== null && !portalGo && portalD < pt.r + speed * 0.6) {
    const ring0 = speed * 0.22;
    const keep = pt.r + 10;
    for (let k = 0; k < NDIR; k++) {
      const qx = px + DX[k] * ring0 - pt.x;
      const qy = py + DY[k] * ring0 - pt.y;
      if (qx * qx + qy * qy < keep * keep) scores[k] -= 3;
    }
  }

  const hz = BC.horizons;
  const hw = BC.horizonWeights;
  const hr = BC.dangerRadius;
  let totalDanger = 0;
  for (let h = 0; h < hz.length; h++) {
    const T = hz[h];
    const W = hw[h];
    const R = hr[h];
    const ring = speed * T;
    for (let i = 0; i < ne; i++) {
      const e = nearE[i];
      const boss = e.boss > 0;
      const threat = 0.6 + e.damage / 20 + (e.elite ? 0.6 : 0) + (boss ? BC.bossThreat : 0);
      // Chasers home in on wherever the player goes: model them as closing the distance to each
      // sample point; everything else (dashing, recovering, strafing) moves on its current line.
      const homing =
        e.kind === AI_CHASE || (e.kind === AI_DASHER && e.ai === DASH_APPROACH) || (e.kind === AI_BOSS && e.teleKind !== 'lane');
      const closing = homing ? Math.sqrt(e.vx * e.vx + e.vy * e.vy) * T : 0;
      const ex = homing ? e.x : e.x + e.vx * T;
      const ey = homing ? e.y : e.y + e.vy * T;
      const rx = ex - px;
      const ry = ey - py;
      const dc = Math.sqrt(rx * rx + ry * ry);
      // a boss charging a bullet ring: more room around it
      const ringPad = boss && e.teleKind === 'ring' ? 70 * e.tele : 0;
      const reach = R + e.r + pr + closing + ringPad;
      // Dash lanes and aim lines (telegraph or running): penalise sample points inside the lane.
      const tk = e.teleKind;
      const laned = e.tele > 0 && e.teleLen > 60 && (tk === '' || tk === 'lane' || tk === 'aim');
      const blink = e.tele > 0 && tk === 'teleport';
      if (!laned && !blink && Math.abs(dc - ring) > reach) continue;
      let ax = 0;
      let ay = 0;
      let bx = 0;
      let by = 0;
      let lane2 = 0;
      let laneW = 3.5;
      if (laned) {
        const L = tk === 'aim' ? 300 : e.teleLen + 30;
        ax = e.x;
        ay = e.y;
        bx = e.x + Math.cos(e.teleAngle) * L;
        by = e.y + Math.sin(e.teleAngle) * L;
        const lw = (tk === 'aim' ? 10 : e.r) + pr + BC.dashPad;
        lane2 = lw * lw;
        if (tk === 'aim') laneW = 1.6;
      }
      const blinkR = e.r + pr + 34;
      for (let k = 0; k < NDIR; k++) {
        const qx = px + DX[k] * ring;
        const qy = py + DY[k] * ring;
        const dx = qx - ex;
        const dy = qy - ey;
        const dist = Math.sqrt(dx * dx + dy * dy) - e.r - pr - closing - ringPad;
        if (dist < R) {
          const f = dist > -R ? 1 - dist / R : 2;
          const v = W * threat * f * f;
          scores[k] -= v;
          if (h === 0) totalDanger += v;
        }
        if (laned && segDist2(qx, qy, ax, ay, bx, by) < lane2) scores[k] -= W * laneW * (0.4 + e.tele);
        if (blink) {
          const bdx = qx - e.teleX;
          const bdy = qy - e.teleY;
          if (bdx * bdx + bdy * bdy < blinkR * blinkR) scores[k] -= W * 3 * (0.4 + e.tele);
        }
      }
    }
    // 2.0 hazards: keep out of strikes landing within the horizon, live (or arming) trails and
    // beams, and stay inside a closing storm eye
    for (let i = 0; i < nh; i++) {
      const z = nearH[i];
      const zk = z.kind;
      if (zk === HZ_STRIKE) {
        const left = z.warn - z.t;
        if (left > T + 0.3) continue;
        const R2 = z.r + pr + 16;
        for (let k = 0; k < NDIR; k++) {
          const dx = px + DX[k] * ring - z.x;
          const dy = py + DY[k] * ring - z.y;
          const dd = Math.sqrt(dx * dx + dy * dy);
          if (dd < R2) scores[k] -= W * 5 * (1.2 - dd / R2);
        }
      } else if (zk === HZ_EYE) {
        const tt = z.t + T;
        const f = tt <= z.warn ? 0 : z.life > 0 ? Math.min(1, (tt - z.warn) / z.life) : 1;
        const rIn = z.r0 + (z.r2 - z.r0) * f - pr - 22;
        for (let k = 0; k < NDIR; k++) {
          const dx = px + DX[k] * ring - z.x;
          const dy = py + DY[k] * ring - z.y;
          const dd = Math.sqrt(dx * dx + dy * dy);
          if (dd > rIn) scores[k] -= W * 4 * (1 + Math.min(2, (dd - rIn) / 40));
        }
      } else {
        // trail or beam: the segment as it is now (a beam turns; the pad covers part of that)
        const pad = zk === HZ_BEAM ? 26 : 10;
        const lw = z.r + pr + pad;
        const lw2 = lw * lw;
        const wgt = zk === HZ_BEAM ? 4 : 3;
        for (let k = 0; k < NDIR; k++) {
          if (segDist2(px + DX[k] * ring, py + DY[k] * ring, z.x, z.y, z.x2, z.y2) < lw2) scores[k] -= W * wgt;
        }
      }
    }
    if (h < 2) {
      for (let i = 0; i < nb; i++) {
        const b = nearB[i];
        for (let k = 0; k < NDIR; k++) {
          // closest approach between bullet and player moving along direction k within [0, T]
          const rx0 = b.x - px;
          const ry0 = b.y - py;
          const vx = b.vx - DX[k] * speed;
          const vy = b.vy - DY[k] * speed;
          const vv = vx * vx + vy * vy;
          let t = vv > 0 ? -(rx0 * vx + ry0 * vy) / vv : 0;
          if (t < 0) t = 0;
          else if (t > T) t = T;
          const cx = rx0 + vx * t;
          const cy = ry0 + vy * t;
          const dist = Math.sqrt(cx * cx + cy * cy) - b.r - pr;
          const BR = BC.bulletRadius;
          if (dist < BR) {
            const f = 1 - dist / BR;
            scores[k] -= W * 2.2 * f * f;
          }
        }
      }
    }
  }

  let best = 0;
  let bestS = -Infinity;
  for (let k = 0; k < NDIR; k++) {
    if (scores[k] > bestS) {
      bestS = scores[k];
      best = k;
    }
  }
  // Remember the heading (inertia term) and the immediate danger (debug / tests).
  st.dx = DX[best];
  st.dy = DY[best];
  st.danger = totalDanger;
  out.mx = DX[best];
  out.my = DY[best];
  if (portalGo && portalD < pt.r * 0.7 && (p.hp > p.maxHp * BC.portalHoldHp || totalDanger < BC.portalHoldDanger)) {
    // inside the portal: hold still until the charge is full (a hit or two is worth the exit)
    out.mx = 0;
    out.my = 0;
  }
  if (st.abilities === true) out.ab = botAbility(world, ne, nb, totalDanger, out.mx, out.my);

  for (let i = 0; i < ne; i++) nearE[i] = null;
  for (let i = 0; i < nb; i++) nearB[i] = null;
  for (let i = 0; i < MAX_CAND; i++) candP[i] = null;
  for (let i = 0; i < nh; i++) nearH[i] = null;
  return out;
}

function evolutionPassiveFor(world, passiveId) {
  // Highest level among owned, not yet evolved weapons whose evolution needs this passive.
  let lvl = 0;
  for (let i = 0; i < world.weapons.length; i++) {
    const w = world.weapons[i];
    const evo = CONFIG.weapons[w.id].evolution;
    if (evo && !w.evolved && evo.requires === passiveId && w.level > lvl) lvl = w.level;
  }
  return lvl;
}

function scoreCard(world, c) {
  switch (c.kind) {
    case 'evolution':
      return 1000;
    case 'upgrade': {
      const evo = CONFIG.weapons[c.id].evolution;
      const ready = evo && (world.passives[evo.requires] || 0) > 0 ? 25 : 0;
      return 500 + c.level * 8 + ready;
    }
    case 'weapon':
      return world.weapons.length < 3 ? 540 : 470;
    case 'passive': {
      const forEvo = evolutionPassiveFor(world, c.id);
      if (forEvo >= 2 && c.level === 1) return 420 + forEvo * 10;
      const prio = BC.passivePriority.indexOf(c.id);
      return 220 - (prio < 0 ? 80 : prio * 12) + (c.level > 1 ? 20 : 0);
    }
    case 'heal':
      return world.player.hp < world.player.maxHp * 0.5 ? 600 : 60;
    case 'credits':
      return 50;
    default:
      return 0;
  }
}

/** Index of the card the bot would pick: evolutions, weapons, then useful passives. */
export function botChoose(world) {
  const cards = world.levelChoices;
  let best = 0;
  let bestS = -Infinity;
  for (let i = 0; i < cards.length; i++) {
    const s = scoreCard(world, cards[i]);
    if (s > bestS) {
      bestS = s;
      best = i;
    }
  }
  return best;
}
