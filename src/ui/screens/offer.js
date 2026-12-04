// Starter pack offer (ARCHITECTURE §14.1/§14.7), shown once after the n-th run and from the menu
// tile: an honest product card – what is inside, the price, "einmalig" – with KAUFEN and SPÄTER.
// No timers, no struck-through "was" prices, no pressure; demo purchases say so.
//
//   ui.showOffer(product /* { id, name, desc, price, grants? } */, { onBuy, onClose });  ui.hideOffer();
//
// KAUFEN → onBuy(). When it returns a Promise (the store dialog), the button waits: success
// ({ ok: true } / true / nothing) shows "GEKAUFT" and closes after a moment (then onClose),
// { ok: false } (cancelled) re-enables the buttons. A plain return closes right away.
// SPÄTER / Escape → onClose.

import { icon } from '../icons.js';
import { esc, fmtInt, isFailure, isThenable } from '../dom.js';
import { normReward } from '../models.js';
import { productInfo, skinInfo } from '../data.js';
import { createShell } from './shell.js';
import { clearTimer, setTimer } from '../../core/timers.js';
import { t } from '../../core/i18n.js';

const DONE_MS = 1100;

export function createOffer(layer, ctx) {
  const shell = createShell(layer, ctx, { cls: 'vr-offer', label: t('Starterpaket'), armMs: 400 });
  const root = shell.root;
  let opts = {};
  let busy = false;
  let doneTimer = 0;

  function contentHtml(p) {
    const grants = normReward(p.grants) || normReward(productInfo(p.id || 'starter')?.grants) || null;
    let items = '';
    if (grants && grants.credits) {
      items += `<li class="vr-of-item is-cr">${icon('credits')}<span><b>${fmtInt(grants.credits)}</b><small>${t('Credits')}</small></span></li>`;
    }
    if (grants && grants.skin) {
      const sk = skinInfo(grants.skin);
      const c = (sk && sk.color) || '#a9b2bf';
      const trail = (sk && sk.trail) || c;
      // 2.0.4: the swatch previews the skin's signature effect (Starter-Chrom's mirror glint)
      const sig = sk && sk.sig ? ' sig-' + sk.sig : '';
      items +=
        `<li class="vr-of-item is-skin" style="--s:${c};--t:${trail}"><span class="vr-swatch${sig}">${icon('ship', c)}<i></i></span>` +
        `<span><b>${esc(sk ? sk.name : grants.skin)}</b><small>${t('Skin – rein optisch')}</small></span></li>`;
    }
    return items ? `<ul class="vr-of-items">${items}</ul>` : '';
  }

  function render(p) {
    const content = contentHtml(p);
    root.className = 'vr-screen vr-offer';
    root.innerHTML =
      '<div class="vr-backdrop" aria-hidden="true"></div>' +
      '<div class="vr-scroll"><div class="vr-panel vr-of-panel">' +
      `<div class="vr-of-ico" aria-hidden="true">${icon('gift')}</div>` +
      `<h2 class="vr-of-title">${esc(p.name)}</h2>` +
      `<div class="vr-of-once">${t('Einmalig · nur einmal kaufbar')}</div>` +
      content +
      // the cards already say what is inside; the store text only shows when there are none
      (!content && p.desc ? `<p class="vr-of-desc">${esc(p.desc)}</p>` : '') +
      // 2.0: "Testkauf" only in the web demo (opts.demo); the app sells through Google Play
      (opts.demo === false
        ? `<p class="vr-of-demo">${icon('info', null, { glow: false })}<span>${t('Preis inkl. MwSt. · bezahlt wird über Google Play.')}</span></p>`
        : `<p class="vr-of-demo">${icon('info', null, { glow: false })}<span>${t('Demo-Version: Testkauf – es wird nichts berechnet.')}</span></p>`) +
      '</div>' +
      '<div class="vr-of-foot">' +
      `<button type="button" class="vr-btn vr-btn-primary vr-btn-huge vr-of-buy" data-act="buy">${icon('premium')}<span class="vr-of-buy-t">${t('KAUFEN')}</span>` +
      (p.price ? `<em>${esc(p.price)}</em>` : '') +
      '</button>' +
      `<button type="button" class="vr-btn vr-btn-ghost vr-btn-big vr-of-later" data-act="close">${t('SPÄTER')}</button>` +
      '</div></div>';
  }

  function show(product, o) {
    opts = o && typeof o === 'object' ? o : {};
    const src = product && typeof product === 'object' ? product : {};
    const info = productInfo(typeof src.id === 'string' && src.id ? src.id : 'starter') || {};
    const p = {
      id: typeof src.id === 'string' && src.id ? src.id : 'starter',
      name: (typeof src.name === 'string' && src.name) || info.name || t('Starterpaket'),
      desc: (typeof src.desc === 'string' && src.desc) || info.desc || '',
      price: (typeof src.price === 'string' && src.price) || info.price || '',
      grants: src.grants || info.grants || null,
    };
    clearTimer(doneTimer);
    busy = false;
    render(p);
    if (shell.isOpen()) {
      root.classList.add('is-refresh');
      return;
    }
    shell.enter();
  }

  function setBusy(on) {
    busy = on;
    root.classList.toggle('is-busy', on);
    for (const b of root.querySelectorAll('.vr-of-foot button')) b.disabled = on;
  }

  function bought() {
    root.classList.add('is-bought');
    const label = root.querySelector('.vr-of-buy-t');
    if (label) label.textContent = t('GEKAUFT');
    const ic = root.querySelector('.vr-of-buy .vr-icon');
    if (ic) ic.outerHTML = icon('check');
    clearTimer(doneTimer);
    doneTimer = setTimer(() => shell.closeWith(opts.onClose), DONE_MS);
  }

  function buy() {
    if (busy || typeof opts.onBuy !== 'function') return;
    ctx.sfx('tap'); // the store dialog follows; main.js plays 'purchase' when it went through
    const res = opts.onBuy();
    if (!isThenable(res)) {
      if (isFailure(res)) return;
      shell.hide(); // main.js handles the purchase on its own
      return;
    }
    setBusy(true);
    res.then(
      (v) => {
        if (!shell.isOpen()) return;
        setBusy(false);
        if (isFailure(v)) return; // cancelled in the store dialog: the offer stays, SPÄTER works
        bought();
      },
      () => {
        if (shell.isOpen()) setBusy(false);
      },
    );
  }

  function close() {
    if (!shell.isOpen()) return;
    clearTimer(doneTimer);
    ctx.sfx('close');
    shell.closeWith(opts.onClose);
  }

  root.addEventListener('click', (e) => {
    if (!shell.armed() || busy) return;
    const b = e.target.closest('button');
    if (!b || !root.contains(b) || root.classList.contains('is-bought')) return;
    const act = b.getAttribute('data-act');
    if (act === 'buy') buy();
    else if (act === 'close') close();
  });

  function onKey(e) {
    if (!shell.isOpen()) return false;
    if (e.key === 'Escape' || e.key === 'Backspace') {
      if (!e.repeat && !busy) close();
      return true;
    }
    return false;
  }

  return {
    show,
    hide: () => {
      clearTimer(doneTimer);
      shell.hide();
    },
    back: () => (shell.isOpen() ? (busy || close(), true) : false),
    isOpen: shell.isOpen,
    onKey,
  };
}
