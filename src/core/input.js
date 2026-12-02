// Touch / mouse / pen + keyboard → analog movement vector.
//
//   const input = createInput(canvas, { mode: 'fixed' });
//   input.setLayout(w, h, safeLeft, safeBottom, safeRight); // canvas CSS size + insets → fixed stick spot
//   input.setSide('left' | 'right')  // 2.0: which bottom corner the fixed stick sits in (default left)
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
// Modes – every contact steers relative to where it touched down (its centre), never to a spot it
// first has to hit, so landing beside the stick or a thumb drifting during a run moves nothing:
//   'fixed' ("Fest", default): the drawn stick never moves – bottom-left corner, clear of the
//            safe-area insets (setLayout) – and shows the direction; contacts anywhere below the HUD
//            band steer. The invisible centre trails the finger once it is farther away than the
//            radius, so a direction reversal never needs a long way back.
//   'float' ("Frei"): the base is drawn where the finger touched down and stays there.
//   'trail' ("Folgt"): like 'fixed', but the drawn base itself trails the finger ('follow' before
//            1.0).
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
/** Fixed stick: contacts starting below this share of the height steer (the band above is the HUD). */
const FIXED_ZONE_TOP = 0.2;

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
 *   thumb travel (~36 px) so steering stays light.
 */
export function createInput(canvas, opts = {}) {
  const radius = opts.radius > 0 ? opts.radius : 54;
  const deadzone = opts.deadzone >= 0 ? opts.deadzone : 0.1;
  const fullAt = opts.fullAt > deadzone ? opts.fullAt : 0.66;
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
  // The controlling contact's steering centre (where it touched down, trailing at one radius in
  // 'fixed' and 'trail'): output = finger − centre. The drawn base is the centre except in 'fixed'.
  let centerX = 0;
  let centerY = 0;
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
  let safeR = 0; // 2.0: right inset (stick on the right)
  let stickSide = 'left'; // 2.0: setSide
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
    setSide, // 2.0
    reset,
    dropKeys,
    holdDir, // 2.0
    update, // 2.0
    destroy,
  };

  /** Canvas CSS size and the left / bottom safe-area insets: places the fixed stick. */
  function setLayout(w, h, left = 0, bottom = 0, right = 0) {
    if (!(w > 0) || !(h > 0)) return;
    layoutW = w;
    layoutH = h;
    safeL = left > 0 ? left : 0;
    safeB = bottom > 0 ? bottom : 0;
    safeR = right > 0 ? right : 0;
    fixedX = stickSide === 'right' ? layoutW - safeR - FIXED_MARGIN - radius : safeL + FIXED_MARGIN + radius;
    fixedY = layoutH - safeB - FIXED_MARGIN - radius;
    if (input.mode === 'fixed') parkFixed();
  }

  /** 2.0: the corner of the fixed stick – 'left' (default) or 'right' (the ability buttons move left). */
  function setSide(side) {
    const next = side === 'right' ? 'right' : 'left';
    if (next === stickSide) return;
    stickSide = next;
    if (layoutW > 0) setLayout(layoutW, layoutH, safeL, safeB, safeR);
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

  /** Fixed mode: does a contact starting at (x, y) steer? Everywhere below the HUD band. */
  function inFixedZone(x, y) {
    return y >= layoutH * FIXED_ZONE_TOP;
  }

  // 2.0 Phase 5: direction hold – the thumb hops from the stick to an ability button and back; the
  // ship keeps the last heading meanwhile instead of stopping (holdDir, called by the shell on a press)
  const clock = typeof performance !== 'undefined' && performance.now ? () => performance.now() : () => Date.now();
  let lastMx = 0;
  let lastMy = 0;
  let lastRelAt = -1e9;
  let holdMx = 0;
  let holdMy = 0;
  let holdUntil = 0;

  function recompute() {
    let x = 0;
    let y = 0;
    if (pointerId === NO_POINTER && keyMask === 0 && holdUntil > 0) {
      x = holdMx;
      y = holdMy;
    } else if (pointerId !== NO_POINTER) {
      const dx = fingerX - centerX;
      const dy = fingerY - centerY;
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

  /** Moves the controlling finger to (x, y) CSS px: trailing centre, knob, base, output. */
  function moveFinger(x, y) {
    fingerX = x;
    fingerY = y;
    let dx = x - centerX;
    let dy = y - centerY;
    let d = Math.sqrt(dx * dx + dy * dy);
    if (d > radius && input.mode !== 'float') {
      // The centre is dragged along so it stays exactly one radius behind the finger: a reversal
      // never needs a long way back (in 'fixed' this happens unseen – the drawn stick stays put).
      const k = (d - radius) / d;
      centerX += dx * k;
      centerY += dy * k;
      dx = x - centerX;
      dy = y - centerY;
      d = radius;
    }
    if (input.mode === 'fixed') {
      joystick.baseX = fixedX;
      joystick.baseY = fixedY;
    } else {
      joystick.baseX = centerX;
      joystick.baseY = centerY;
    }
    // the knob shows finger − centre (clamped to the rim) on the drawn base
    const k = d > radius ? radius / d : 1;
    joystick.knobX = joystick.baseX + dx * k;
    joystick.knobY = joystick.baseY + dy * k;
    recompute();
  }

  /**
   * Makes `id` the controlling contact with its centre at (bx, by) – where it touched down – and
   * the finger at (x, y). The drawn base is that centre, or the fixed spot in fixed mode.
   */
  function control(id, bx, by, x, y) {
    pointerId = id;
    try {
      canvas.setPointerCapture(id);
    } catch {
      // synthetic or already released pointer: events still arrive on the canvas
    }
    centerX = bx;
    centerY = by;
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
    // A fresh touch takes a free stick at once, steering from where it landed (output 0 until it
    // drags, so nothing jumps); later contacts wait until they drag (see the header).
    if (pointerId === NO_POINTER) control(id, x, y, x, y);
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
    lastMx = input.mx; // the heading a thumb hop may keep (holdDir)
    lastMy = input.my;
    lastRelAt = clock();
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

  // Focus lost while the page stays visible (notification shade, a banner, a system dialog):
  // keyup events go elsewhere from now on, so held keys are dropped – but fingers on the glass
  // keep steering. If the system takes a touch away it says so itself (pointercancel), and
  // main.js resets everything once the interruption turns into a real pause (openPause).
  function onBlur() {
    dropKeys();
  }

  function dropKeys() {
    if (keyMask === 0) return;
    for (let i = 0; i < KEY_CODES.length; i++) held[KEY_CODES[i]] = false;
    keyMask = 0;
    recompute();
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
  /**
   * 2.0: keep the heading of a stick released less than 300 ms ago for `ms` (an ability button was
   * pressed by the steering thumb). A finger on the stick or a key always wins; expires in update().
   */
  function holdDir(ms) {
    if (pointerId !== NO_POINTER || clock() - lastRelAt > 300 || (lastMx === 0 && lastMy === 0)) return false;
    holdMx = lastMx;
    holdMy = lastMy;
    holdUntil = clock() + (ms > 0 ? ms : 400);
    recompute();
    return true;
  }

  /** Once per frame (main.js): ends an expired direction hold. */
  function update() {
    if (holdUntil > 0 && clock() >= holdUntil) {
      holdUntil = 0;
      recompute();
    }
  }

  function reset() {
    holdUntil = 0;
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
