// Presentation camera: smoothly follows the player with a small look-ahead in the movement
// direction, eases zoom (death close-up) and applies dosed trauma shake.
// Positions are world units; the renderer turns them into a device-pixel transform.
// Shake uses summed sines (smooth, deterministic noise) – no Math.random needed.

import { damp } from '../core/math.js';

const FOLLOW_RATE = 16; // 1/s – camera smoothing towards the target (lower felt floaty: the view slid on)
const LEAD_TIME = 0.14; // s of velocity look-ahead
const LEAD_MAX = 18; // world units
const LEAD_RATE = 7; // 1/s – how fast the look-ahead adapts (and fades when the ship stops)
const ZOOM_RATE = 3; // 1/s
const SHAKE_MAX = 11; // world units at trauma 1
const TRAUMA_DECAY = 1.6; // per second

export function createCamera() {
  const cam = {
    x: 0, // smoothed centre (without shake)
    y: 0,
    leadX: 0,
    leadY: 0,
    zoom: 1,
    targetZoom: 1,
    trauma: 0,
    shakeX: 0,
    shakeY: 0,
    t: 0,
    viewW: 400, // visible area at zoom 1 in world units (set by the renderer on resize)
    viewH: 720,
    snap,
    follow,
    addTrauma,
  };

  /** Jumps to the target without smoothing (new run). */
  function snap(x, y) {
    cam.x = x;
    cam.y = y;
    cam.leadX = 0;
    cam.leadY = 0;
    cam.zoom = cam.targetZoom;
    cam.trauma = 0;
    cam.shakeX = 0;
    cam.shakeY = 0;
  }

  /** Adds screen-shake trauma (0..1, clamped). Shake strength grows with trauma². */
  function addTrauma(amount) {
    const t = cam.trauma + amount;
    cam.trauma = t > 1 ? 1 : t < 0 ? 0 : t;
  }

  /** Per rendered frame: follow target (x, y) moving with (vx, vy) units/s. */
  function follow(x, y, vx, vy, dt) {
    if (!(dt > 0)) return;
    cam.t += dt;

    let lx = vx * LEAD_TIME;
    let ly = vy * LEAD_TIME;
    const l2 = lx * lx + ly * ly;
    if (l2 > LEAD_MAX * LEAD_MAX) {
      const k = LEAD_MAX / Math.sqrt(l2);
      lx *= k;
      ly *= k;
    }
    const kl = damp(LEAD_RATE, dt);
    cam.leadX += (lx - cam.leadX) * kl;
    cam.leadY += (ly - cam.leadY) * kl;

    const k = damp(FOLLOW_RATE, dt);
    cam.x += (x + cam.leadX - cam.x) * k;
    cam.y += (y + cam.leadY - cam.y) * k;
    cam.zoom += (cam.targetZoom - cam.zoom) * damp(ZOOM_RATE, dt);

    if (cam.trauma > 0) {
      cam.trauma -= TRAUMA_DECAY * dt;
      if (cam.trauma < 0) cam.trauma = 0;
      const s = cam.trauma * cam.trauma * SHAKE_MAX;
      const t = cam.t;
      cam.shakeX = s * (Math.sin(t * 47.3) * 0.6 + Math.sin(t * 83.1 + 1.7) * 0.4);
      cam.shakeY = s * (Math.sin(t * 53.9 + 0.8) * 0.6 + Math.sin(t * 71.3 + 2.9) * 0.4);
    } else {
      cam.shakeX = 0;
      cam.shakeY = 0;
    }
  }

  return cam;
}
