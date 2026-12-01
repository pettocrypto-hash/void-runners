// Short stacked messages ("HEAT +1", achievements, …). Newest on top, older ones slide down
// (transform only), each auto-dismisses; at most MAX are visible, the oldest drops first.
// Kinds: info · good · warn · epic (epic = gold, larger, longer).
//
// hold(true) while a blocking screen is open: the toast layer is faded out by CSS
// (.vr-blocking .vr-layer-toasts), so the timers pause and new toasts wait instead of expiring
// unseen; hold(false) resumes them with at least MIN_SHOW_MS left, so an announcement that
// fired while the cards were up (e.g. "Evolution: …") is still readable afterwards.

import { icon } from './icons.js';
import { esc, h, now } from './dom.js';
import { clearTimer, setTimer } from '../core/timers.js';

const DURATION = { info: 2200, good: 2400, warn: 2800, epic: 3600 };
const HEIGHT = { info: 40, good: 40, warn: 40, epic: 52 }; // must match css/ui.css
const ICON = { info: 'info', good: 'check', warn: 'warn', epic: 'star' };
const GAP = 8;
const MAX = 4;
const LEAVE_MS = 260;
const MIN_SHOW_MS = 1200;

export function createToasts(layer) {
  const box = h('div', 'vr-toasts');
  box.setAttribute('aria-live', 'polite');
  layer.appendChild(box);
  const list = []; // newest first
  let held = false;

  function layout() {
    let y = 0;
    for (let i = 0; i < list.length; i++) {
      const t = list[i];
      t.el.style.transform = `translateY(${y}px)`;
      y += t.h + GAP;
    }
  }

  function dismiss(t, fast) {
    if (t.out) return;
    t.out = true;
    clearTimer(t.timer);
    const i = list.indexOf(t);
    if (i >= 0) list.splice(i, 1);
    t.el.classList.add('is-out');
    setTimer(() => t.el.remove(), fast ? 160 : LEAVE_MS);
    layout();
  }

  /** Starts (or restarts) the auto-dismiss timer with the time the toast has left. */
  function arm(t) {
    clearTimer(t.timer);
    t.at = now();
    t.timer = setTimer(() => dismiss(t), t.left);
  }

  /**
   * @param {string} text
   * @param {'info'|'good'|'warn'|'epic'} [kind]
   * @param {{ icon?: string, duration?: number }} [opts]
   */
  function toast(text, kind, opts) {
    const k = DURATION[kind] ? kind : 'info';
    const o = opts && typeof opts === 'object' ? opts : {};
    const el = h(
      'div',
      `vr-toast k-${k}`,
      `<div class="vr-toast-in">${icon(o.icon || ICON[k], null, { glow: k === 'epic' })}<span>${esc(text)}</span></div>`,
    );
    const ms = Number.isFinite(o.duration) && o.duration > 0 ? o.duration : DURATION[k];
    const t = { el, h: HEIGHT[k], timer: 0, out: false, left: ms, at: 0 };
    list.unshift(t);
    box.appendChild(el);
    while (list.length > MAX) dismiss(list[list.length - 1], true);
    layout();
    if (!held) arm(t);
    return () => dismiss(t);
  }

  /** Pauses (true) or resumes (false) every toast timer; see the header comment. */
  function hold(on) {
    const next = !!on;
    if (next === held) return;
    held = next;
    const t0 = now();
    for (let i = 0; i < list.length; i++) {
      const t = list[i];
      if (held) {
        clearTimer(t.timer);
        t.timer = 0;
        t.left = Math.max(0, t.left - (t0 - t.at));
      } else {
        t.left = Math.max(t.left, MIN_SHOW_MS);
        arm(t);
      }
    }
  }

  /** Dismisses every toast; `instant` removes them without the leave animation. */
  function clear(instant) {
    if (!instant) {
      while (list.length) dismiss(list[0], true);
      return;
    }
    for (let i = 0; i < list.length; i++) {
      const t = list[i];
      t.out = true;
      clearTimer(t.timer);
      t.el.remove();
    }
    list.length = 0;
  }

  return { toast, clear, hold };
}
