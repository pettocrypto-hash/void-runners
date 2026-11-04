// Touch / mouse / pen + keyboard → analog movement vector.
//
//   const input = createInput(canvas, { mode: 'fixed' });
//   input.setLayout(w, h, safeLeft, safeBottom); // canvas CSS size + insets → fixed stick spot
//   stepWorld(world, dt, input);   // reads input.mx / input.my (vector length ≤ 1)
//   input.joystick                 // { active, baseX, baseY, knobX, knobY, radius, mode } in CSS px
//                                  // relative to the canvas – the renderer draws it
//
// Pointer events are bound to the canvas only (CSS touch-action: none, so there is no
// gesture delay). The first contact controls. Further contacts (second thumb, palm, gripping
// finger) are tracked but can never steal a stick that steers: a waiting contact takes over only
// while the stick is idle (no controlling contact, or its output rests inside the deadzone) and
// only once it drags more than half the radius. So switching thumbs works, a resting palm that
// landed first does not block the real thumb, and a sliding grip finger never hijacks a held
// direction. No timers, no allocation per event.
// Modes:
//   'fixed' ("Fest", default): the base never moves – bottom-left corner, clear of the safe-area
//            insets (setLayout). Only contacts that start in the lower-left zone steer, relative to
//            that fixed centre; the knob clamps to the rim. A contact that lands near the stick
//            steers at once, one farther out (e.g. a palm on the edge) only once it drags.
//   'float' ("Frei"): the base stays where the finger touched down.
//   'trail' ("Folgt"): the base trails the finger once the finger is farther away than the max
//            radius, so a direction reversal never needs a long way back ('follow' before 1.0).
// Keyboard: WASD / arrow keys (physical key codes, so AZERTY etc. work), used while no
// pointer is active. reset() drops all held input – call it whenever an overlay opens or closes.

const UP = 1;
const DOWN = 2;
const LEFT = 4;
const RIGHT = 8;

const KEY_BITS = {
  KeyW: UP,
  ArrowUp: UP,
  KeyS: DOWN,
  ArrowDown: DOWN,
  KeyA: LEFT,
  ArrowLeft: LEFT,
  KeyD: RIGHT,
  ArrowRight: RIGHT,
};
const KEY_CODES = Object.keys(KEY_BITS);

/** Contacts tracked at once (thumbs, palm, grip); further ones are ignored. */
const MAX_CONTACTS = 5;
const NO_POINTER = -1;

export const CONTROL_MODES = Object.freeze(['fixed', 'float', 'trail']);
/** Fixed stick: gap between the safe edges and the ring (CSS px). */
const FIXED_MARGIN = 24;
/** Fixed stick zone: contacts starting left of this share of the width / below this share of the
 *  height steer it (at least 2.4 / 2.6 radii around the stick on small screens). */
const FIXED_ZONE_W = 0.65;
const FIXED_ZONE_TOP = 0.5;
/** Fixed stick: a contact landing within this many radii of the centre steers at once. */
const FIXED_INSTANT_R = 2;

function normalizeMode(mode) {
  if (mode === 'float' || mode === 'trail') return mode;
  if (mode === 'follow') return 'trail'; // pre-1.0 name of the trailing stick
  return 'fixed';
}

function isTextTarget(t) {
  if (!t || !t.tagName) return false;
  const tag = t.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || t.isContentEditable === true;
}

/**
 * @param {HTMLCanvasElement} canvas
 * @param {{ mode?: 'fixed'|'float'|'trail', radius?: number, deadzone?: number, fullAt?: number }} [opts]
 *   radius: max joystick deflection in CSS px; deadzone / fullAt: fractions of the radius where
 *   output starts / reaches full magnitude (analog in between). Full speed comes after a short
 *   thumb travel (~39 px) so steering stays light.
 */
export function createInput(canvas, opts = {}) {
  const radius = opts.radius > 0 ? opts.radius : 54;
  const deadzone = opts.deadzone >= 0 ? opts.deadzone : 0.1;
  const fullAt = opts.fullAt > deadzone ? opts.fullAt : 0.72;
  // A waiting contact must drag this far from its anchor to take an idle stick (half the radius,
  // about 4 mm): a deliberate thumb drag, not a resting palm or grip finger that shifts a little.
  const takeoverPx2 = radius * 0.5 * (radius * 0.5);

  const held = Object.create(null);
  let keyMask = 0;
  let pointerId = NO_POINTER; // the controlling contact
  let originX = 0;
  let originY = 0;
  let fingerX = 0;
  let fingerY = 0;
  // Every contact on the canvas, the controller included: pointer id (NO_POINTER = free slot) and
  // anchor in CSS px. A waiting contact is re-anchored on every move while the stick steers.
  const contactId = new Int32Array(MAX_CONTACTS).fill(NO_POINTER);
  const anchorX = new Float64Array(MAX_CONTACTS);
  const anchorY = new Float64Array(MAX_CONTACTS);
  // Fixed stick: canvas CSS size + insets (setLayout; 0 = unknown, read from the canvas on touch)
  let layoutW = 0;
  let layoutH = 0;
  let safeL = 0;
  let safeB = 0;
  let fixedX = 0;
  let fixedY = 0;

  const joystick = { active: false, baseX: 0, baseY: 0, knobX: 0, knobY: 0, radius, mode: 'fixed' };

  const input = {
    mx: 0,
    my: 0,
    mode: 'fixed',
    joystick,
    /** True while a pointer drags or a movement key is held. */
    get active() {
      return pointerId !== NO_POINTER || keyMask !== 0;
    },
    setMode,
    setLayout,
    reset,
    destroy,
  };

  /** Canvas CSS size and the left / bottom safe-area insets: places the fixed stick. */
  function setLayout(w, h, left = 0, bottom = 0) {
    if (!(w > 0) || !(h > 0)) return;
    layoutW = w;
    layoutH = h;
    safeL = left > 0 ? left : 0;
    safeB = bottom > 0 ? bottom : 0;
    fixedX = safeL + FIXED_MARGIN + radius;
    fixedY = layoutH - safeB - FIXED_MARGIN - radius;
    if (input.mode === 'fixed') parkFixed();
  }

  /** Fixed mode: base at the fixed spot; the knob rests in the centre unless a finger steers. */
  function parkFixed() {
    joystick.baseX = fixedX;
    joystick.baseY = fixedY;
    if (pointerId === NO_POINTER) {
      joystick.knobX = fixedX;
      joystick.knobY = fixedY;
    } else {
      moveFinger(fingerX, fingerY);
    }
  }

  /** Fixed mode: does a contact starting at (x, y) belong to the stick? */
  function inFixedZone(x, y) {
    const zx = Math.max(layoutW * FIXED_ZONE_W, fixedX + radius * 2.4);
    const zy = Math.min(layoutH * FIXED_ZONE_TOP, fixedY - radius * 2.6);
    return x <= zx && y >= zy;
  }

  /** Fixed mode: close enough to the stick to steer on touch-down (farther out it must drag). */
  function nearFixed(x, y) {
    const dx = x - fixedX;
    const dy = y - fixedY;
    const r = radius * FIXED_INSTANT_R;
    return dx * dx + dy * dy <= r * r;
  }

  function recompute() {
    let x = 0;
    let y = 0;
    if (pointerId !== NO_POINTER) {
      const dx = fingerX - joystick.baseX;
      const dy = fingerY - joystick.baseY;
      const d = Math.sqrt(dx * dx + dy * dy);
      const n = d / radius;
      if (n > deadzone) {
        let m = (n - deadzone) / (fullAt - deadzone);
        if (m > 1) m = 1;
        x = (dx / d) * m;
        y = (dy / d) * m;
      }
    } else if (keyMask !== 0) {
      x = (keyMask & RIGHT ? 1 : 0) - (keyMask & LEFT ? 1 : 0);
      y = (keyMask & DOWN ? 1 : 0) - (keyMask & UP ? 1 : 0);
      if (x !== 0 && y !== 0) {
        x *= Math.SQRT1_2;
        y *= Math.SQRT1_2;
      }
    }
    input.mx = x;
    input.my = y;
  }

  /** Slot of a tracked pointer id (NO_POINTER finds a free slot); -1 if none. */
  function contactOf(id) {
    for (let i = 0; i < MAX_CONTACTS; i++) if (contactId[i] === id) return i;
    return -1;
  }

  /** Moves the controlling finger to (x, y) CSS px: knob, trailing base (trail mode), output. */
  function moveFinger(x, y) {
    fingerX = x;
    fingerY = y;
    const dx = x - joystick.baseX;
    const dy = y - joystick.baseY;
    const d = Math.sqrt(dx * dx + dy * dy);
    if (d > radius) {
      if (input.mode === 'trail') {
        // Drag the base along so it stays exactly one radius behind the finger.
        const k = (d - radius) / d;
        joystick.baseX += dx * k;
        joystick.baseY += dy * k;
        joystick.knobX = x;
        joystick.knobY = y;
      } else {
        joystick.knobX = joystick.baseX + (dx / d) * radius;
        joystick.knobY = joystick.baseY + (dy / d) * radius;
      }
    } else {
      joystick.knobX = x;
      joystick.knobY = y;
    }
    recompute();
  }

  /**
   * Makes `id` the controlling contact with its base at (bx, by) – the fixed spot in fixed mode –
   * and the finger at (x, y).
   */
  function control(id, bx, by, x, y) {
    pointerId = id;
    try {
      canvas.setPointerCapture(id);
    } catch {
      // synthetic or already released pointer: events still arrive on the canvas
    }
    joystick.baseX = input.mode === 'fixed' ? fixedX : bx;
    joystick.baseY = input.mode === 'fixed' ? fixedY : by;
    joystick.active = true;
    moveFinger(x, y);
  }

  function onPointerDown(e) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const id = e.pointerId;
    let c = contactOf(id);
    if (c === -1) c = contactOf(NO_POINTER);
    if (c === -1 && pointerId !== NO_POINTER) return; // every slot busy and the stick is taken
    const r = canvas.getBoundingClientRect();
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    const fixed = input.mode === 'fixed';
    if (fixed) {
      if (!(layoutW > 0) && r.width > 0 && r.height > 0) setLayout(r.width, r.height, safeL, safeB);
      if (!inFixedZone(x, y)) return; // the fixed stick only listens to its corner
    }
    if (e.cancelable) e.preventDefault();
    originX = r.left;
    originY = r.top;
    if (c !== -1) {
      contactId[c] = id;
      anchorX[c] = x;
      anchorY[c] = y;
    }
    // A fresh touch takes an idle stick at once – in fixed mode only near the stick; a contact
    // farther out (palm, grip) waits until it drags like any other waiting contact.
    if (pointerId === NO_POINTER && (!fixed || nearFixed(x, y))) control(id, x, y, x, y);
  }

  function onPointerMove(e) {
    const id = e.pointerId;
    if (id === pointerId) {
      moveFinger(e.clientX - originX, e.clientY - originY);
      return;
    }
    const c = contactOf(id);
    if (c === -1) return; // untracked (e.g. mouse hover, or a finger that was down before reset())
    const x = e.clientX - originX;
    const y = e.clientY - originY;
    if (pointerId !== NO_POINTER && (input.mx !== 0 || input.my !== 0)) {
      // The stick steers: a waiting contact may never steal it; it only counts from here on.
      anchorX[c] = x;
      anchorY[c] = y;
      return;
    }
    const dx = x - anchorX[c];
    const dy = y - anchorY[c];
    if (dx * dx + dy * dy <= takeoverPx2) return;
    // Idle stick (lifted thumb, or a resting palm/grip that landed first) and this contact drags:
    // it takes over with its base at its anchor, so the output matches the drag at once. The
    // previous controller stays tracked and may take the stick back the same way.
    const prev = pointerId === NO_POINTER ? -1 : contactOf(pointerId);
    if (prev !== -1) {
      anchorX[prev] = fingerX;
      anchorY[prev] = fingerY;
    }
    control(id, anchorX[c], anchorY[c], x, y);
  }

  function release() {
    pointerId = NO_POINTER;
    joystick.active = false;
    if (input.mode === 'fixed') parkFixed(); // knob back to the centre (the renderer eases it)
    recompute();
  }

  // pointerup / pointercancel / lostpointercapture – idempotent (lostpointercapture follows pointerup).
  function onPointerEnd(e) {
    const id = e.pointerId;
    const c = contactOf(id);
    if (c !== -1) contactId[c] = NO_POINTER;
    if (id !== pointerId) return;
    release(); // no instant hand-over: a contact still on the glass takes over once it drags
  }

  function onContextMenu(e) {
    e.preventDefault();
  }

  function updateMask() {
    let m = 0;
    for (let i = 0; i < KEY_CODES.length; i++) {
      const code = KEY_CODES[i];
      if (held[code]) m |= KEY_BITS[code];
    }
    keyMask = m;
    recompute();
  }

  function onKeyDown(e) {
    const bit = KEY_BITS[e.code];
    if (!bit || e.ctrlKey || e.metaKey || e.altKey || isTextTarget(e.target)) return;
    e.preventDefault();
    if (held[e.code]) return;
    held[e.code] = true;
    updateMask();
  }

  function onKeyUp(e) {
    if (!KEY_BITS[e.code]) return;
    if (!held[e.code]) return;
    held[e.code] = false;
    updateMask();
  }

  function onBlur() {
    reset();
  }

  function onVisibility() {
    if (document.hidden) reset();
  }

  function setMode(mode) {
    const m = normalizeMode(mode);
    if (m === input.mode) return;
    input.mode = m;
    joystick.mode = m;
    if (pointerId !== NO_POINTER) release(); // a held stick never jumps to another kind of stick
    if (m === 'fixed') parkFixed();
  }

  /**
   * Drops the controlling contact, every tracked contact and all held keys (overlay opened/closed,
   * focus lost). Fingers still on the glass are ignored until they lift and touch down again.
   */
  function reset() {
    if (pointerId !== NO_POINTER) {
      const id = pointerId;
      pointerId = NO_POINTER;
      try {
        if (canvas.hasPointerCapture && canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
      } catch {
        // pointer already gone
      }
    }
    contactId.fill(NO_POINTER);
    joystick.active = false;
    if (input.mode === 'fixed') parkFixed();
    for (let i = 0; i < KEY_CODES.length; i++) held[KEY_CODES[i]] = false;
    keyMask = 0;
    recompute();
  }

  const passiveFalse = { passive: false };
  canvas.addEventListener('pointerdown', onPointerDown, passiveFalse);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerEnd);
  canvas.addEventListener('pointercancel', onPointerEnd);
  canvas.addEventListener('lostpointercapture', onPointerEnd);
  canvas.addEventListener('contextmenu', onContextMenu);
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onBlur);
  document.addEventListener('visibilitychange', onVisibility);

  function destroy() {
    reset();
    canvas.removeEventListener('pointerdown', onPointerDown, passiveFalse);
    canvas.removeEventListener('pointermove', onPointerMove);
    canvas.removeEventListener('pointerup', onPointerEnd);
    canvas.removeEventListener('pointercancel', onPointerEnd);
    canvas.removeEventListener('lostpointercapture', onPointerEnd);
    canvas.removeEventListener('contextmenu', onContextMenu);
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('keyup', onKeyUp);
    window.removeEventListener('blur', onBlur);
    document.removeEventListener('visibilitychange', onVisibility);
  }

  input.mode = '';
  setMode(opts.mode);
  return input;
}
