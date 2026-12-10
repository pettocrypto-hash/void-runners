// 2.3 D: the pact dialog of DER ABGRUND (world.state 'pact': a warden died and the abyss offers its pacts, PLAN-2.3.md
// D). Kicker „PAKT DES ABGRUNDS", one card per pact offered (its name, its bad side in red, its good side, the wage it
// adds) and a button „Kein Pakt". A pact stays until the run ends; the golden portal's time starts after the choice.
//
//   ui.showPact(model /* models.normPact */, { onPick(id), onNone(), armMs? }) → true when it opened;  ui.hidePact();
//
// Tap safety like the level-up cards and the portal: taps are ignored for ARM_MS after it appears (the steering thumb is
// still on the glass when the warden dies) and a choice needs pointerdown + pointerup on the same element. Keys: 1 … n
// take a card, n + 1 is „Kein Pakt" (after KEY_ARM_MS); a focused button takes Enter / Space natively. The screen
// closes itself, then calls back. Reduced motion: no entrance and no pulse (css/ui.css).

import { icon } from '../icons.js';
import { esc, h, hexToRgb, isPrimaryPress, now, pointInside } from '../dom.js';
import { normPact } from '../models.js';
import { clearTimer, setTimer } from '../../core/timers.js';
import { t } from '../../core/i18n.js';

const ARM_MS = 450;
const KEY_ARM_MS = 220;
const LEAVE_MS = 220;

function cardHtml(c, i) {
  const good = c.good ? `<span class="vr-pact-good">${icon('arrowUp', null, { glow: false })}<span>${esc(c.good)}</span></span>` : '';
  const wage = c.wage ? `<span class="vr-pact-wage">${icon('credits', null, { glow: false })}<span>${esc(c.wage)}</span></span>` : '';
  const label = [c.name, c.bad, c.good, c.wage].filter(Boolean).join(' · ');
  return (
    `<span class="vr-pact-slot" role="listitem" style="--i:${i}">` +
    `<button type="button" class="vr-pact-card" data-pick="${i}" style="--p:${c.color};--p-rgb:${hexToRgb(c.color)}" aria-label="${esc(label)}">` +
    `<span class="vr-pact-ico" aria-hidden="true">${icon(c.icon, c.color)}</span>` +
    `<span class="vr-pact-name">${esc(c.name)}</span>` +
    `<span class="vr-pact-bad">${icon('arrowDown', null, { glow: false })}<span>${esc(c.bad)}</span></span>` +
    good +
    wage +
    `<span class="vr-key" aria-hidden="true">${i + 1}</span>` +
    '</button></span>'
  );
}

/** The pacts already taken (small icons in their colours) and the wage so far. */
function nowHtml(m) {
  if (!m.wageText && m.taken.length === 0) return '';
  let marks = '';
  for (const p of m.taken) marks += `<span class="vr-pact-mark" style="--p:${p.color}" title="${esc(p.name)}">${icon(p.icon, p.color, { glow: false })}</span>`;
  return (
    '<p class="vr-pact-now">' +
    (m.wageText ? `${icon('credits', null, { glow: false })}<span>${esc(m.wageText)}</span>` : '') +
    (marks ? `<span class="vr-pact-marks" aria-label="${esc(t('Pakte: {0}', m.taken.map((p) => p.name).join(', ')))}">${marks}</span>` : '') +
    '</p>'
  );
}

export function createPact(layer, ctx) {
  const root = h('div', 'vr-screen vr-pact');
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-label', t('PAKT DES ABGRUNDS'));
  root.hidden = true;
  layer.appendChild(root);

  let open = false;
  let opts = {};
  let ids = []; // the cards' pact ids, in their order
  let shownAt = 0;
  let armedAt = 0;
  let leaveTimer = 0;
  let down = null; // { el, id }

  function render(m) {
    ids = m.cards.map((c) => c.id);
    const n = m.cards.length;
    root.className = 'vr-screen vr-pact';
    root.innerHTML =
      '<div class="vr-backdrop" aria-hidden="true"><span class="vr-pact-glow"></span></div>' +
      '<div class="vr-pact-in">' +
      '<header class="vr-pact-head">' +
      `<div class="vr-pact-kicker">${icon('skull', null, { glow: false })}<span>${esc(m.kicker || t('PAKT DES ABGRUNDS'))}</span></div>` +
      (m.title ? `<h2 class="vr-pact-title">${esc(m.title)}</h2>` : '') +
      (m.note ? `<p class="vr-pact-sub">${esc(m.note)}</p>` : '') +
      '</header>' +
      `<div class="vr-pact-cards${n === 1 ? ' is-one' : ''}" role="list">${m.cards.map(cardHtml).join('')}</div>` +
      nowHtml(m) +
      '<footer class="vr-pact-foot">' +
      `<button type="button" class="vr-btn vr-btn-ghost vr-btn-big vr-pact-none" data-pick="none">${icon('close', null, { glow: false })}<span>${esc(m.noneText || t('Kein Pakt'))}</span><span class="vr-key" aria-hidden="true">${n + 1}</span></button>` +
      '</footer>' +
      '</div>';
  }

  function show(model, o) {
    const m = normPact(model);
    if (!m) return false;
    opts = o && typeof o === 'object' ? o : {};
    clearTimer(leaveTimer);
    render(m);
    root.hidden = false;
    open = true;
    down = null;
    shownAt = now();
    armedAt = shownAt + (Number.isFinite(opts.armMs) ? opts.armMs : ARM_MS);
    ctx.changed();
    return true;
  }

  function hide() {
    if (!open) return;
    open = false;
    down = null;
    root.classList.add('is-leaving');
    clearTimer(leaveTimer);
    leaveTimer = setTimer(() => {
      if (open) return;
      root.hidden = true;
      root.textContent = '';
    }, LEAVE_MS);
    ctx.changed();
  }

  /** A card (its index) or 'none' – the screen closes, then the callback gets the pact's id (or none). */
  function choose(which) {
    if (!open) return;
    const i = which === 'none' ? -1 : Number(which);
    const id = i >= 0 && i < ids.length ? ids[i] : null;
    if (which !== 'none' && id === null) return;
    const el = root.querySelector(`[data-pick="${which}"]`);
    if (el) el.classList.add('is-picked');
    ctx.sfx(id !== null ? 'pick' : 'tap');
    hide();
    if (id !== null) {
      if (typeof opts.onPick === 'function') opts.onPick(id);
    } else if (typeof opts.onNone === 'function') opts.onNone();
  }

  root.addEventListener('pointerdown', (e) => {
    if (!open || !isPrimaryPress(e)) return;
    const target = e.target.closest('[data-pick]');
    if (!target || !root.contains(target)) return;
    if (now() < armedAt) return; // thumb from steering: ignore this press entirely
    if (down) down.el.classList.remove('is-pressed');
    down = { el: target, id: e.pointerId };
    target.classList.add('is-pressed');
  });

  root.addEventListener('pointerup', (e) => {
    const d = down;
    if (!d || d.id !== e.pointerId) return;
    down = null;
    d.el.classList.remove('is-pressed');
    if (!open || now() < armedAt) return;
    if (!pointInside(d.el, e.clientX, e.clientY)) return; // slid off
    choose(d.el.getAttribute('data-pick'));
  });

  const cancel = (e) => {
    if (!down || (e.pointerId !== undefined && e.pointerId !== down.id)) return;
    down.el.classList.remove('is-pressed');
    down = null;
  };
  root.addEventListener('pointercancel', cancel);
  root.addEventListener('pointerleave', (e) => {
    if (e.pointerType === 'mouse') cancel(e);
  });

  // Keyboard activation of a focused button (click with detail 0); pointer clicks are decided above.
  root.addEventListener('click', (e) => {
    if (e.detail !== 0) return;
    const target = e.target.closest('[data-pick]');
    if (!target || !open || now() < shownAt + KEY_ARM_MS) return;
    choose(target.getAttribute('data-pick'));
  });
  root.addEventListener('contextmenu', (e) => e.preventDefault());

  function onKey(e) {
    if (!open) return false;
    const code = e.code || '';
    let idx = -1;
    if (e.key >= '1' && e.key <= '9') idx = e.key.charCodeAt(0) - 49;
    else if (/^(Digit|Numpad)[1-9]$/.test(code)) idx = code.charCodeAt(code.length - 1) - 49;
    if (idx < 0 || idx > ids.length) return false;
    if (!e.repeat && now() >= shownAt + KEY_ARM_MS) choose(idx === ids.length ? 'none' : String(idx));
    return true;
  }

  return {
    show,
    hide,
    isOpen: () => open,
    onKey,
  };
}
