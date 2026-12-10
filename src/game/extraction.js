// Extraction portals (ARCHITECTURE §13.1 / §13.2): schedule, placement, lifetime, charge, the
// decision state 'portal' and chooseExtraction(). Pure simulation (no DOM, no Math.random, no Date).
//
// Schedule: a portal every CONFIG.portal.interval s from firstAt on (1:00, 2:00, 3:00, 4:00, 6:00,
// 7:00 …); the slot at CONFIG.bosses.zoneAt (5:00) belongs to the zone boss. Killing the zone boss
// opens the golden final portal where it died (clamped into reach). A scheduled portal that finds
// another portal still open is skipped (the open one stays the exit). 2.2 relics: Zeitdruck moves the
// boss slot to world.rules.bossAt (4:00, rules.zoneBossAt; 5:00 is a normal portal then) and closes
// normal portals after rules.portalLife s – the golden one keeps CONFIG.portal.finalLife. 2.3 D: the abyss's pact
// Zeitdruck (rules finalLife) closes the golden portal after a warden sooner (game/pacts.js clamps an open one).
// Placement: exactly two rngEvents draws per scheduled slot (also when skipped), so the event stream
// of a seed never depends on how the player plays (daily challenge). Final portals and cheats draw
// nothing from rngEvents. 2.0 landscape (world.frame.landscape): CONFIG.portal.landscapeBox instead of
// box – the turned screen is only 400 units high – with directions too steep for it folded flatter
// (fitDirection), so a portal opens on screen, clear of the HUD and at least minDist away there too.
// Portrait places exactly as before.
// Charge: rises while the player's centre is inside the portal (channel s to full), decays outside;
// a full charge sets state 'portal' at the end of the step (world.checkPortal, after the death check).
import { CONFIG } from '../config.js';
import { TAU } from '../core/math.js';
import { clearEnemyBullets, AI_DASHER, DASH_RECOVER, DASH_RUN, DASH_TELE } from './enemies.js';
import { zoneBossAt } from './rules.js';
import { pactLeast } from './abyss.js';

let portalSeq = 0; // portal ids: unique within the session (like pool ids), never part of a summary
const spot = { x: 0, y: 0 };

/** The slot at `at` (the run's zone boss time) belongs to the zone boss. */
function isBossSlot(t, at) {
  return Math.abs(t - at) < 1e-6;
}

/** First scheduled portal time (never the zone boss slot; `at`: the run's zone boss time, 2.2 relics). */
export function firstPortalAt(at = CONFIG.bosses.zoneAt) {
  const P = CONFIG.portal;
  let t = P.firstAt;
  while (isBossSlot(t, at)) t += P.interval;
  return t;
}

function advanceSchedule(world) {
  const P = CONFIG.portal;
  const at = zoneBossAt(world);
  world.nextPortalAt += P.interval;
  while (isBossSlot(world.nextPortalAt, at)) world.nextPortalAt += P.interval;
}

/** 2.0: the run's placement box – the turned landscape frame has its own (CONFIG.portal.landscapeBox). */
function boxOf(world) {
  const P = CONFIG.portal;
  return world.frame.landscape === true ? P.landscapeBox : P.box;
}

/**
 * 2.0: direction (c, s) made flat enough that the frame edge along it lies at least minD from the
 * player – `up` / `down`: how far the frame reaches above / below the player (its half-width must be
 * ≥ minD). A direction that fits stays as it is (returns false, out untouched). A steeper one is
 * folded back below the steepest direction that fits (angle `top` from the horizontal: top … 90° maps
 * linearly onto top … 0°), inside its own quadrant (returns true, the unit direction in out): left
 * stays left, up stays up, and uniform draws stay uniform over the fitting directions of each
 * quadrant. Only the low landscape frame needs it; portrait fits every direction. Shared with the
 * boss teleport.
 */
export function fitDirection(c, s, up, down, minD, out) {
  const k = (s < 0 ? up : down) / minD; // sine of the steepest direction that fits
  const as = s < 0 ? -s : s;
  if (k >= 1 || as <= k) return false;
  const top = k > 0 ? Math.asin(k) : 0;
  const b = top - ((Math.asin(as) - top) * top) / (Math.PI / 2 - top);
  out.x = c < 0 ? -Math.cos(b) : Math.cos(b);
  out.y = s < 0 ? -Math.sin(b) : Math.sin(b);
  return true;
}

/**
 * Maps two uniform draws (u, v) to a point inside the portal box (boxOf) around the player, at least
 * minDist away: u picks the direction, v the distance between minDist and the box edge.
 */
function placeInBox(world, u, v, out) {
  const P = CONFIG.portal;
  const b = boxOf(world);
  const a = u * TAU;
  let c = Math.cos(a);
  let s = Math.sin(a);
  // 2.0 landscape: the box is lower than minDist above and below the player
  if (fitDirection(c, s, b.up, b.down, P.minDist, out)) {
    c = out.x;
    s = out.y;
  }
  const tx = Math.abs(c) > 1e-6 ? b.x / Math.abs(c) : Infinity;
  const ty = Math.abs(s) > 1e-6 ? (s < 0 ? b.up : b.down) / Math.abs(s) : Infinity;
  const dmax = tx < ty ? tx : ty;
  const dmin = P.minDist < dmax ? P.minDist : dmax;
  const d = dmin + v * (dmax - dmin);
  out.x = world.player.x + c * d;
  out.y = world.player.y + s * d;
  return out;
}

/** Clamps (x, y) into the portal box (boxOf) around the player and keeps it at least minDist away. */
function clampIntoReach(world, x, y, out) {
  const P = CONFIG.portal;
  const b = boxOf(world);
  const p = world.player;
  let dx = x - p.x;
  let dy = y - p.y;
  let d = Math.sqrt(dx * dx + dy * dy);
  if (d < 1e-3) {
    dx = 0;
    dy = -1;
    d = 1;
  }
  if (d < P.minDist) {
    dx *= P.minDist / d;
    dy *= P.minDist / d;
  }
  if (dx > b.x) dx = b.x;
  else if (dx < -b.x) dx = -b.x;
  let cut = false;
  if (dy < -b.up) {
    dy = -b.up;
    cut = true;
  } else if (dy > b.down) {
    dy = b.down;
    cut = true;
  }
  // 2.0 landscape: the box is lower than minDist above and below the player – a spot cut there moves
  // sideways until it is minDist away again (portrait: every cut stays farther than minDist)
  if (cut && dx * dx + dy * dy < P.minDist * P.minDist) {
    const side = Math.sqrt(P.minDist * P.minDist - dy * dy);
    dx = dx < 0 ? -side : side;
  }
  out.x = p.x + dx;
  out.y = p.y + dy;
  return out;
}

function openAt(world, x, y, final) {
  const P = CONFIG.portal;
  // 2.2 relics: Zeitdruck's normal portals close sooner; the golden one after the boss keeps its time – 2.3 D: but
  // in the abyss the pact Zeitdruck closes it sooner (pactLeast: CONFIG.portal.finalLife in every other run)
  const fin = world.abyss ? pactLeast(world, 'finalLife', P.finalLife) : P.finalLife;
  const life = final ? fin : world.rules && world.rules.portalLife > 0 ? world.rules.portalLife : P.life;
  world.portalsOpened++;
  const portal = {
    x,
    y,
    r: P.radius,
    life,
    maxLife: life,
    final,
    charge: 0,
    index: world.portalsOpened,
    id: ++portalSeq,
    warned: false, // internal: portalWarn already emitted
  };
  world.portal = portal;
  world.events.emit('portalOpen', x, y, life, final ? 1 : 0, 0, null);
  return portal;
}

/** Closes the open portal (reason a: 0 expired, 1 declined, 2 extracted). */
function closePortal(world, reason) {
  const pt = world.portal;
  if (pt === null) return;
  world.events.emit('portalClose', pt.x, pt.y, 0, reason, 0, null);
  world.portal = null;
}

/** Opens a regular portal at a random spot in the box (cheats: draws from rngAI, not rngEvents). */
export function openPortalNow(world, rng = world.rngAI) {
  if (world.portal !== null) closePortal(world, 0);
  placeInBox(world, rng.next(), rng.next(), spot);
  return openAt(world, spot.x, spot.y, false);
}

/** The zone boss died at (x, y): golden final portal there, clamped into reach (replaces an open one). */
export function openFinalPortal(world, x, y) {
  if (world.portal !== null) closePortal(world, 0);
  clampIntoReach(world, x, y, spot);
  return openAt(world, spot.x, spot.y, true);
}

/** Step: schedule, lifetime (+ portalWarn once), charge. */
export function updateExtraction(world, dt) {
  const P = CONFIG.portal;
  while (world.time >= world.nextPortalAt) {
    const u = world.rngEvents.next(); // fixed draws per slot, even when the slot is skipped
    const v = world.rngEvents.next();
    if (world.portal === null) {
      placeInBox(world, u, v, spot);
      openAt(world, spot.x, spot.y, false);
    }
    advanceSchedule(world);
  }
  const pt = world.portal;
  if (pt === null) return;
  pt.life -= dt;
  if (pt.life <= 0) {
    closePortal(world, 0);
    return;
  }
  if (!pt.warned && pt.life <= P.warnAt) {
    pt.warned = true;
    world.events.emit('portalWarn', pt.x, pt.y, 0, 0, 0, null);
  }
  const p = world.player;
  const dx = p.x - pt.x;
  const dy = p.y - pt.y;
  if (p.alive && dx * dx + dy * dy < pt.r * pt.r) {
    pt.charge += dt / P.channel;
    if (pt.charge > 1) pt.charge = 1;
  } else if (pt.charge > 0) {
    pt.charge -= P.chargeDecay * dt;
    if (pt.charge < 0) pt.charge = 0;
  }
}

/** End of step (after the death check): a fully charged portal opens the decision (state 'portal'). */
export function checkPortal(world) {
  const pt = world.portal;
  if (world.state !== 'playing' || pt === null || pt.charge < 1) return false;
  world.state = 'portal';
  world.player.vx = 0;
  world.player.vy = 0;
  world.events.emit('portalEnter', pt.x, pt.y, 0, pt.final ? 1 : 0, 0, null);
  return true;
}

/** WEITERKÄMPFEN: enemies around the player are knocked away, dash telegraphs cancelled. */
function pushEnemies(world, R, speed) {
  const p = world.player;
  const R2 = R * R;
  const en = world.enemies;
  for (let i = 0; i < en.count; i++) {
    const e = en.items[i];
    if (!e.alive || e.boss > 0) continue;
    const dx = e.x - p.x;
    const dy = e.y - p.y;
    const d2 = dx * dx + dy * dy;
    if (d2 >= R2) continue;
    const d = Math.sqrt(d2);
    const nx = d > 1e-3 ? dx / d : 1;
    const ny = d > 1e-3 ? dy / d : 0;
    const f = speed * (1 - (d / R) * 0.5);
    e.kbx = nx * f;
    e.kby = ny * f;
    if (e.kind === AI_DASHER && (e.ai === DASH_TELE || e.ai === DASH_RUN)) {
      e.ai = DASH_RECOVER;
      e.t = 0;
      e.tele = 0;
    }
  }
}

/**
 * The decision of state 'portal'. extract = true: EXTRAHIEREN → state 'extracted', extractedAt,
 * events portalClose (a = 2) + extract (v = run credits). extract = false: WEITERKÄMPFEN → the
 * portal closes at once (portalClose a = 1), state 'playing', resumeIframes, enemies in pushRadius
 * are knocked away (bullets there vanish). Returns true when a decision was applied (state was 'portal').
 */
export function chooseExtraction(world, extract) {
  if (world.state !== 'portal') return false;
  const P = CONFIG.portal;
  const p = world.player;
  if (extract) {
    closePortal(world, 2);
    world.state = 'extracted';
    world.extractedAt = world.time;
    p.vx = 0;
    p.vy = 0;
    world.events.emit('extract', p.x, p.y, Math.floor(world.credits), 0, 0, null);
    return true;
  }
  closePortal(world, 1);
  world.portalsDeclined++;
  world.state = 'playing';
  if (p.iframes < P.resumeIframes) p.iframes = P.resumeIframes;
  pushEnemies(world, P.pushRadius, P.pushSpeed);
  clearEnemyBullets(world, p.x, p.y, P.pushRadius);
  if (world.bossState) world.bossState.interrupt = true;
  return true;
}

/** cheats.skipTime: skipped slots open nothing. */
export function skipPortalSchedule(world) {
  while (world.nextPortalAt <= world.time) advanceSchedule(world);
}

/** Snapshot support (snapshot.js): the last portal id handed out this session. */
export function getPortalSeq() {
  return portalSeq;
}

/** Snapshot support: raises the portal id counter to at least n (never lowers it). */
export function ensurePortalSeq(n) {
  if (n > portalSeq) portalSeq = n;
}
