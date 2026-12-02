// Shared plumbing of the stage-3 screens (daily, missions, login, collection, achievements, pass,
// offer, revive): one root in the screens layer, the open state, a tap guard right after show,
// the leave fade and the sheet chrome (title row, scrolling body, thumb-zone footer).
//
//   const shell = createShell(layer, ctx, { cls: 'vr-daily', label: 'Daily Challenge' });
//   shell.root.innerHTML = sheetHtml({ … });  shell.enter();     // open (arms taps)
//   shell.armed() → true once the tap guard has passed
//   shell.closeWith(cb, …args)                                   // hide, then call cb
//
// Screens close themselves before their callback fires, so a callback that also calls the
// matching hide*() is harmless (hide() on a closed shell does nothing).

import { icon } from '../icons.js';
import { esc, h, now } from '../dom.js';
import { clearTimer, setTimer } from '../../core/timers.js';
import { t } from '../../core/i18n.js';

/**
 * @param {HTMLElement} layer
 * @param {{ changed(): void }} ctx
 * @param {{ cls: string, label: string, armMs?: number, leaveMs?: number, onHidden?: () => void }} o
 */
export function createShell(layer, ctx, o) {
  const root = h('div', 'vr-screen ' + o.cls);
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-label', o.label);
  root.hidden = true;
  layer.appendChild(root);
  root.addEventListener('contextmenu', (e) => e.preventDefault());

  const armMs = Number.isFinite(o.armMs) ? o.armMs : 220;
  const leaveMs = Number.isFinite(o.leaveMs) ? o.leaveMs : 220;
  let open = false;
  let armedAt = 0;
  let leaveTimer = 0;

  const shell = {
    root,
    isOpen: () => open,
    /** Taps count only after the guard (the tap that opened the screen must not hit a button). */
    armed: () => open && now() >= armedAt,
    /** Re-arms the guard, e.g. after returning from the background. */
    rearm(ms = armMs) {
      armedAt = Math.max(armedAt, now() + ms);
    },
    /** Shows the root after the caller rendered into it. */
    enter(ms = armMs) {
      clearTimer(leaveTimer);
      root.classList.remove('is-leaving');
      root.hidden = false;
      open = true;
      armedAt = now() + ms;
      ctx.changed();
    },
    hide() {
      if (!open) return false;
      open = false;
      root.classList.add('is-leaving');
      clearTimer(leaveTimer);
      leaveTimer = setTimer(() => {
        if (open) return;
        root.hidden = true;
        root.textContent = '';
        if (typeof o.onHidden === 'function') o.onHidden();
      }, leaveMs);
      ctx.changed();
      return true;
    },
    /** Closes the screen, then calls `cb` with `args`. */
    closeWith(cb, ...args) {
      if (!open) return;
      shell.hide();
      if (typeof cb === 'function') cb(...args);
    },
  };
  return shell;
}

/**
 * Opaque full-screen sheet like the shop: title row (icon + title, optional chip on the right),
 * optional sub line, scrolling body and footer.
 */
export function sheetHtml({ ico, title, accent, chip = '', sub = '', body = '', foot = '', bodyCls = '' }) {
  return (
    '<div class="vr-backdrop" aria-hidden="true"></div>' +
    `<div class="vr-sheet-in"${accent ? ` style="${accent}"` : ''}>` +
    '<header class="vr-sheet-head">' +
    `<h2 class="vr-sheet-title">${ico ? icon(ico) : ''}<span>${esc(title)}</span></h2>` +
    chip +
    '</header>' +
    (sub ? `<div class="vr-sheet-sub">${sub}</div>` : '') +
    `<div class="vr-sheet-body${bodyCls ? ' ' + bodyCls : ''}">${body}</div>` +
    '<div class="vr-snack" role="status" aria-live="polite"></div>' +
    `<footer class="vr-sheet-foot">${foot}</footer>` +
    '</div>'
  );
}

/** Big ZURÜCK button (thumb zone), the shop's back button. */
export function backHtml(label = t('ZURÜCK')) {
  return `<button type="button" class="vr-btn vr-btn-ghost vr-btn-big vr-btn-back" data-act="close">${icon('arrowLeft')}<span>${esc(label)}</span></button>`;
}

/** Square back button for a footer that also holds a primary action. */
export function backSquareHtml() {
  return `<button type="button" class="vr-btn vr-btn-ghost vr-btn-big vr-btn-backsq" data-act="close" aria-label="${esc(t('Zurück'))}">${icon('arrowLeft')}</button>`;
}

/** "--a:#hex;--a-rgb:r, g, b" for a screen accent. */
export function accentStyle(color, rgb) {
  return `--a:${color};--a-rgb:${rgb}`;
}

/**
 * Small in-screen toast (the global toasts wait while a screen is open), the shop's "snack".
 * @returns {(text: string, kind?: 'good'|'warn', ic?: string) => void}
 */
export function createSnack(getEl, ms = 1900) {
  let timer = 0;
  let flip = false;
  return (text, kind = 'good', ic = 'check') => {
    const el = getEl();
    if (!el) return;
    clearTimer(timer);
    el.className = 'vr-snack is-on k-' + kind + (flip ? ' re-a' : ' re-b');
    flip = !flip;
    el.innerHTML = `${icon(ic, null, { glow: false })}<span>${esc(text)}</span>`;
    timer = setTimer(() => {
      const e = getEl();
      if (e) e.classList.remove('is-on');
    }, ms);
  };
}
