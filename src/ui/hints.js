// In-game hints instead of tutorial text (spec: "Erklärungen passieren im Spiel").
//   show(id, text, { kind: 'drag' })              ghost finger dragging along an arc + text
//   show(id, text, { kind: 'arrow', dir, icon })  badge with a bouncing arrow / icon
// Extra options: pos 'top' | 'center' | 'bottom' (default bottom; drag is always bottom),
// duration (ms, auto-hide). Calling show() again with the same id only updates the text.
// Hints never take pointer input and fade out while a blocking screen is open (CSS).

import { icon } from './icons.js';
import { esc, h } from './dom.js';
import { clearTimer, setTimer } from '../core/timers.js';

const LEAVE_MS = 260;
const DIR_ICON = { up: 'arrowUp', down: 'arrowDown', left: 'arrowLeft', right: 'arrowRight' };
const POSITIONS = ['top', 'center', 'bottom'];

export function createHints(layer) {
  const boxes = {};
  for (const pos of POSITIONS) {
    boxes[pos] = h('div', 'vr-hints is-' + pos);
    layer.appendChild(boxes[pos]);
  }
  const map = new Map(); // id → { el, textEl, kind, pos, timer, leaving }

  function build(kind, text, o) {
    if (kind === 'drag') {
      const el = h(
        'div',
        'vr-hint k-drag',
        '<div class="vr-drag" aria-hidden="true">' +
          '<svg class="vr-drag-path" viewBox="0 0 200 80"><path d="M30 56C72 14 128 14 170 52"/></svg>' +
          '<span class="vr-drag-dot is-a"></span><span class="vr-drag-dot is-b"></span>' +
          `<div class="vr-drag-finger"><span class="vr-drag-ring"></span>${icon('finger', '#ffffff')}</div>` +
          '</div>' +
          `<div class="vr-hint-text">${esc(text)}</div>`,
      );
      return el;
    }
    const dir = DIR_ICON[o.dir] ? o.dir : 'down';
    const safeKind = String(kind).replace(/[^\w-]/g, '') || 'arrow';
    return h(
      'div',
      `vr-hint k-${safeKind} dir-${dir}`,
      `<span class="vr-hint-ico">${icon(o.icon || DIR_ICON[dir])}</span>` +
        `<span class="vr-hint-text">${esc(text)}</span>`,
    );
  }

  function arm(entry, duration) {
    clearTimer(entry.timer);
    entry.timer = 0;
    if (Number.isFinite(duration) && duration > 0) entry.timer = setTimer(() => hide(entry.id), duration);
  }

  function removeNow(entry) {
    clearTimer(entry.timer);
    entry.el.remove();
    if (map.get(entry.id) === entry) map.delete(entry.id);
  }

  function show(id, text, o) {
    const opts = o && typeof o === 'object' ? o : {};
    const key = String(id ?? 'hint');
    const kind = opts.kind ? String(opts.kind) : 'arrow';
    const pos = kind === 'drag' ? 'bottom' : POSITIONS.includes(opts.pos) ? opts.pos : 'bottom';
    const current = map.get(key);
    if (current && !current.leaving && current.kind === kind && current.pos === pos) {
      current.textEl.textContent = String(text ?? '');
      arm(current, opts.duration);
      return;
    }
    if (current) removeNow(current);
    const el = build(kind, String(text ?? ''), opts);
    el.setAttribute('role', 'status');
    const entry = { id: key, el, textEl: el.querySelector('.vr-hint-text'), kind, pos, timer: 0, leaving: false };
    map.set(key, entry);
    boxes[pos].appendChild(el);
    arm(entry, opts.duration);
  }

  function hide(id) {
    if (id === undefined) {
      for (const key of Array.from(map.keys())) hide(key);
      return;
    }
    const entry = map.get(String(id));
    if (!entry || entry.leaving) return;
    entry.leaving = true;
    clearTimer(entry.timer);
    entry.el.classList.add('is-out');
    entry.timer = setTimer(() => removeNow(entry), LEAVE_MS);
  }

  return {
    show,
    hide,
    has: (id) => {
      const e = map.get(String(id));
      return !!e && !e.leaving;
    },
  };
}
