// App lifecycle as one small state machine (ARCHITECTURE.md §17).
//
//   const life = createLifecycle({ onHold, onRelease, onExpire, onHide, onShow, onPageGone });
//   bindLifecycle(life, window, document);      // DOM events → signals
//   life.update();                              // once per display frame
//   life.touch();                               // a real finger / key arrived
//   life.set('native', false, 'app-pause');     // the native shell reports the activity paused
//
// Three states, derived from three facts (page visible, window focused, native activity resumed):
//
//   ACTIVE    visible, focused, activity resumed – the game runs
//   INACTIVE  visible, but the focus is somewhere else (notification shade, a system dialog, a
//             heads-up notification on some phones, another window) or the activity is paused
//   HIDDEN    the page is not shown at all (app in the background, screen off, another tab)
//
// What the game does with them is main.js's business; this module only reports the transitions:
//
//   onHold()            ACTIVE → INACTIVE: hold the simulation, keep everything else as it is
//   onRelease(ms, late) back to ACTIVE after ms; late = false: within HOLD_GRACE_MS – just go on;
//                       late = true: onExpire() already ran, the pause decides how it continues
//   onExpire(ms)        still INACTIVE after HOLD_GRACE_MS: a real interruption – open the pause
//   onHide(reason)      → HIDDEN: pause, credit, save (the OS may kill the page without another frame)
//   onShow(ms, state)   HIDDEN → visible again after ms; if the focus is still missing, onHold()
//                       follows at once and the same grace starts
//   onPageGone()        pagehide, every time (the page may be on its way out for good)
//
// Why a grace instead of pausing on every blur: a notification must not stop the game. On phones
// where a banner takes the window focus for a moment the old behaviour was a pause panel in the
// middle of a fight; now the picture stands still for that moment and goes on by itself. A finger
// on the glass is the strongest proof that the player is here: touch() restores focus at once, so
// a thumb that keeps steering never even notices the hold.
//
// Events can get lost on a WebView (a visibilitychange that never arrives, a resume without its
// pause). The machine heals itself: update() runs only while frames are drawn – so the page is
// visible, whatever the last event said – and touch() counts as focus and as a resumed activity.
//
// Everything that happens is kept in a small ring (life.log) for the on-device diagnosis.

export const ACTIVE = 'active';
export const INACTIVE = 'inactive';
export const HIDDEN = 'hidden';

export const HOLD_GRACE_MS = 1500;
export const LOG_SIZE = 80;

const noop = () => {};

export function createLifecycle(opts = {}) {
  const now = typeof opts.now === 'function' ? opts.now : () => performance.now();
  const wall = typeof opts.wall === 'function' ? opts.wall : () => Date.now();
  const grace = opts.graceMs > 0 ? opts.graceMs : HOLD_GRACE_MS;
  const isHidden = typeof opts.isHidden === 'function' ? opts.isHidden : null; // the document's own word (healing)
  const h = {
    onHold: opts.onHold || noop,
    onRelease: opts.onRelease || noop,
    onExpire: opts.onExpire || noop,
    onHide: opts.onHide || noop,
    onShow: opts.onShow || noop,
    onPageGone: opts.onPageGone || noop,
  };

  const flags = { visible: opts.visible !== false, focused: opts.focused !== false, native: true };
  const log = [];
  let state = compute();
  let holdAt = -1; // now() when the current hold began (−1 = none)
  let expired = false;
  let hiddenAt = -1;

  function compute() {
    if (!flags.visible) return HIDDEN;
    return flags.focused && flags.native ? ACTIVE : INACTIVE;
  }

  /** One line for the diagnosis ring: [wall clock ms, event, state after it, detail]. */
  function note(ev, detail) {
    if (log.length >= LOG_SIZE) log.shift();
    log.push([wall(), ev, state, detail === undefined ? '' : detail]);
  }

  function call(name, a, b) {
    try {
      h[name](a, b);
    } catch (err) {
      note('error', name + ': ' + (err && err.message ? err.message : err));
      console.error(err);
    }
  }

  function beginHold(n) {
    holdAt = n;
    expired = false;
    call('onHold');
  }

  function apply(why) {
    const next = compute();
    if (next === state) return;
    const prev = state;
    state = next;
    const n = now();
    if (next === HIDDEN) {
      holdAt = -1;
      hiddenAt = n;
      call('onHide', why);
      return;
    }
    if (prev === HIDDEN) {
      const away = hiddenAt >= 0 ? n - hiddenAt : 0;
      hiddenAt = -1;
      call('onShow', away, next);
      if (next === INACTIVE) beginHold(n);
      return;
    }
    if (next === INACTIVE) {
      beginHold(n);
      return;
    }
    // INACTIVE → ACTIVE
    const held = holdAt >= 0 ? n - holdAt : 0;
    const late = expired;
    holdAt = -1;
    expired = false;
    call('onRelease', held, late);
  }

  /** A fact changed: kind 'visible' | 'focused' | 'native', why = the event's name (for the log). */
  function set(kind, value, why) {
    const v = value === true;
    if (!(kind in flags)) return;
    if (flags[kind] === v) {
      note(why || kind, 'same');
      return;
    }
    flags[kind] = v;
    const next = compute();
    note(why || kind, next === state ? '' : state + '>' + next); // logged first: the handlers add their own lines
    apply(why || kind);
  }

  /**
   * A finger, a mouse button or a key reached the page: the player is here. Restores focus and the
   * resumed activity when their events are missing – and visibility, if the document agrees.
   */
  function touch() {
    if (flags.visible && flags.focused && flags.native) return;
    if (!flags.visible) {
      if (isHidden === null || isHidden() !== false) return;
      flags.visible = true;
    }
    flags.focused = true;
    flags.native = true;
    note('touch', state + '>' + compute());
    apply('touch');
  }

  /** Once per display frame: the grace of a hold runs out here; a missed "visible" heals. */
  function update() {
    if (!flags.visible) {
      // a frame is being drawn, so the page is shown – unless the document itself says otherwise
      if (isHidden !== null && isHidden() === false) set('visible', true, 'heal-visible');
      return;
    }
    if (state !== INACTIVE || expired || holdAt < 0) return;
    const held = now() - holdAt;
    if (held < grace) return;
    expired = true;
    note('expire', Math.round(held));
    call('onExpire', held);
  }

  /** pagehide: the page may be gone for good. Hides (once) and always reports onPageGone. */
  function pageGone() {
    set('visible', false, 'pagehide');
    call('onPageGone');
  }

  return {
    set,
    touch,
    update,
    pageGone,
    note,
    log,
    get state() {
      return state;
    },
    get visible() {
      return flags.visible;
    },
    get focused() {
      return flags.focused;
    },
    get nativeActive() {
      return flags.native;
    },
    /** A hold is running and its grace is not over (the simulation waits without a pause panel). */
    get holding() {
      return state === INACTIVE && !expired;
    },
  };
}

/**
 * Wires the DOM's lifecycle events to `life`. Event-driven on purpose: document.hasFocus() is never
 * polled (a headless page has no focus until input arrives – bot runs would stall).
 * → unbind()
 */
export function bindLifecycle(life, win, doc) {
  const on = [];
  const add = (target, type, fn) => {
    if (!target || typeof target.addEventListener !== 'function') return;
    target.addEventListener(type, fn);
    on.push([target, type, fn]);
  };
  add(doc, 'visibilitychange', () => life.set('visible', !doc.hidden, doc.hidden ? 'hidden' : 'visible'));
  add(win, 'pagehide', () => life.pageGone());
  add(win, 'pageshow', (e) => {
    if (e && e.persisted) life.set('visible', !doc.hidden, 'pageshow'); // restored from the back/forward cache
  });
  add(win, 'blur', () => life.set('focused', false, 'blur'));
  add(win, 'focus', () => life.set('focused', true, 'focus'));
  // Page Lifecycle API (Chrome, Android WebView): frozen pages get no timers and no frames
  add(doc, 'freeze', () => life.note('freeze'));
  add(doc, 'resume', () => {
    life.note('resume');
    life.set('visible', !doc.hidden, 'resume-visible');
  });
  return () => {
    for (const [target, type, fn] of on) target.removeEventListener(type, fn);
    on.length = 0;
  };
}
