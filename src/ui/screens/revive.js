// Rewarded revive offer after a death (ARCHITECTURE §14.1/§14.7/§14.8): a big countdown ring
// (seconds in the middle), "WIEDERBELEBEN ▶" (with the ad icon; with Werbefrei just
// "WIEDERBELEBEN") and "NEIN, DANKE" – same size, equally easy to hit. At 0 it declines itself.
//
//   ui.showRevive({ seconds, noAds, hpPct?, demo? }, { onAccept, onDecline });  ui.hideRevive();
//   ui.holdRevive(on)   2.0: main.js – the focus is elsewhere (notification shade, system dialog): the
//                       countdown and its ring stand still; false = on from where they stood
//
// demo (2.0): the fine print says "(Demo)" only for the web demo's mock ads (default); main.js passes
// demo: false in the app, which shows real AdMob ads.
//
// Same tap safety as the portal decision: the steering thumb is still on the glass when the
// ship dies, so taps count only after ARM_MS and a choice needs pointerdown + pointerup on the
// same button. Keys (after KEY_ARM_MS): 1 = accept, 2 / Escape = decline; Enter alone does
// nothing (it is NOCHMAL on the results – a reflex must never start an ad); a focused button
// still activates natively.
// The screen closes itself, then calls the callback (the ad, revivePlayer and the run's
// continuation are main.js's job). The ring only animates transform (two rotating halves).

import { icon } from '../icons.js';
import { isPrimaryPress, now, pointInside } from '../dom.js';
import { reviveSeconds } from '../data.js';
import { createShell } from './shell.js';
import { clearTimer, setTimer } from '../../core/timers.js';
import { t } from '../../core/i18n.js';

const ARM_MS = 550;
const KEY_ARM_MS = 300;

/** The ring's label for screen readers (2.0: "Noch 1 Sekunde", never "1 Sekunden"). */
function secondsLeft(sec) {
  return sec === 1 ? t('Noch 1 Sekunde') : t('Noch {0} Sekunden', sec);
}

export function createRevive(layer, ctx) {
  const shell = createShell(layer, ctx, { cls: 'vr-revive', label: t('Wiederbeleben?'), armMs: ARM_MS, leaveMs: 200 });
  const root = shell.root;
  let opts = {};
  let total = 5;
  let endAt = 0;
  let shownAt = 0;
  let timer = 0;
  let secNode = null;
  let lastSec = -1;
  let heldLeft = -1; // ms the countdown had left when it was held (−1 = running)
  let down = null; // { el, id }

  function render(seconds, noAds, hpPct, demo) {
    const hp = Number.isFinite(hpPct) && hpPct > 0 ? t('Weiter mit {0}&nbsp;% HP', Math.round(hpPct > 1 ? hpPct : hpPct * 100)) : t('Weiterspielen, wo du warst');
    root.className = 'vr-screen vr-revive';
    root.innerHTML =
      '<div class="vr-backdrop" aria-hidden="true"></div>' +
      '<div class="vr-rv-in">' +
      '<header class="vr-rv-head">' +
      `<div class="vr-rv-kicker">${t('SIGNAL KRITISCH')}</div>` +
      `<h2 class="vr-rv-title">${t('WIEDERBELEBEN?')}</h2>` +
      '</header>' +
      `<div class="vr-rv-ring" style="--d:${seconds}s" role="timer" aria-label="${secondsLeft(seconds)}">` +
      '<span class="vr-rv-track" aria-hidden="true"></span>' +
      '<span class="vr-rv-half is-r" aria-hidden="true"><i></i></span>' +
      '<span class="vr-rv-half is-l" aria-hidden="true"><i></i></span>' +
      `<span class="vr-rv-core">${icon('revive')}<b class="vr-rv-sec"></b></span>` +
      '</div>' +
      `<p class="vr-rv-info">${hp} · ${t('{0} pro Run', '<b>1×</b>')}</p>` +
      '<footer class="vr-rv-foot">' +
      `<button type="button" class="vr-btn vr-btn-primary vr-btn-big vr-rv-yes" data-pick="accept">${icon('revive')}<span>${t('WIEDERBELEBEN')}</span>` +
      (noAds ? '' : `<span class="vr-ad-tag" aria-label="${t('mit Werbevideo')}">${icon('ad', null, { glow: false })}</span>`) +
      // keyboard hints (mouse + keyboard only, css): 1 / 2 – Enter alone does nothing here
      '<span class="vr-key" aria-hidden="true">1</span></button>' +
      `<button type="button" class="vr-btn vr-btn-ghost vr-btn-big vr-rv-no" data-pick="decline"><span>${t('NEIN, DANKE')}</span><span class="vr-key" aria-hidden="true">2</span></button>` +
      `<p class="vr-rv-fine">${noAds ? `${icon('check', null, { glow: false })}<span>${t('Werbefrei: sofort, ohne Video')}</span>` : `${icon('ad', null, { glow: false })}<span>${demo ? t('Freiwilliges Werbevideo (Demo)') : t('Freiwilliges Werbevideo')}</span>`}</p>` +
      '</footer>' +
      '</div>';
    const s = root.querySelector('.vr-rv-sec');
    secNode = s.appendChild(document.createTextNode(String(seconds)));
    lastSec = seconds;
    root.querySelector('.vr-rv-yes').setAttribute('aria-label', noAds ? t('Wiederbeleben') : t('Wiederbeleben mit Werbevideo'));
    root.querySelector('.vr-rv-in').setAttribute('data-noads', noAds ? '1' : '0');
  }

  function tick() {
    if (!shell.isOpen() || heldLeft >= 0) return;
    const left = endAt - now();
    const sec = Math.max(0, Math.ceil(left / 1000));
    if (sec !== lastSec && secNode) {
      lastSec = sec;
      secNode.data = String(sec);
      root.querySelector('.vr-rv-ring').setAttribute('aria-label', secondsLeft(sec));
      if (sec <= 2) root.classList.add('is-late');
    }
    if (left <= 0) {
      choose('decline', true); // ran out: no button sound (the results follow)
      return;
    }
    timer = setTimer(tick, Math.min(250, Math.max(16, left)));
  }

  function show(state, o) {
    const s = state && typeof state === 'object' ? state : {};
    opts = o && typeof o === 'object' ? o : {};
    const sec = Number(s.seconds);
    total = Number.isFinite(sec) && sec > 0 ? Math.min(30, sec) : reviveSeconds();
    clearTimer(timer);
    down = null;
    heldLeft = -1;
    render(Math.ceil(total), s.noAds === true, Number(s.hpPct), s.demo !== false);
    shell.enter(ARM_MS);
    shownAt = now();
    endAt = shownAt + total * 1000;
    timer = setTimer(tick, 120);
  }

  function hide() {
    clearTimer(timer);
    down = null;
    secNode = null;
    heldLeft = -1;
    shell.hide();
  }

  /**
   * 2.0 (main.js syncReviveHold): the focus is elsewhere – the countdown and the ring stand still, so
   * the offer never runs out while the player reads a notification; false = on from where they
   * stood. The touch that brings the focus back is no choice (taps re-armed).
   */
  function hold(on) {
    const want = on === true;
    if (!shell.isOpen() || want === heldLeft >= 0) return;
    clearTimer(timer);
    if (want) {
      heldLeft = Math.max(0, endAt - now());
    } else {
      endAt = now() + heldLeft;
      heldLeft = -1;
      shell.rearm();
      timer = setTimer(tick, 16);
    }
    for (const el of root.querySelectorAll('.vr-rv-half i')) el.style.animationPlayState = want ? 'paused' : '';
  }

  /** WIEDERBELEBEN 'pick' / NEIN, DANKE 'close'; the countdown running out declines silently. */
  function choose(which, silent) {
    if (!shell.isOpen()) return;
    clearTimer(timer);
    const btn = root.querySelector(`[data-pick="${which}"]`);
    if (btn) btn.classList.add('is-picked');
    if (silent !== true) ctx.sfx(which === 'accept' ? 'pick' : 'close');
    shell.closeWith(which === 'accept' ? opts.onAccept : opts.onDecline);
  }

  root.addEventListener('pointerdown', (e) => {
    if (!shell.isOpen() || !isPrimaryPress(e)) return;
    const target = e.target.closest('[data-pick]');
    if (!target || !root.contains(target) || !shell.armed()) return; // thumb from steering: ignore
    if (down) down.el.classList.remove('is-pressed');
    down = { el: target, id: e.pointerId };
    target.classList.add('is-pressed');
  });

  root.addEventListener('pointerup', (e) => {
    const d = down;
    if (!d || d.id !== e.pointerId) return;
    down = null;
    d.el.classList.remove('is-pressed');
    if (!shell.armed() || !pointInside(d.el, e.clientX, e.clientY)) return;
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
    if (!target || !shell.isOpen() || now() < shownAt + KEY_ARM_MS) return;
    choose(target.getAttribute('data-pick'));
  });

  function onKey(e) {
    if (!shell.isOpen()) return false;
    const code = e.code || '';
    let which = '';
    if (e.key === '1' || code === 'Digit1' || code === 'Numpad1') which = 'accept';
    else if (e.key === '2' || code === 'Digit2' || code === 'Numpad2' || e.key === 'Escape') which = 'decline';
    else if (e.key === 'Enter' || code === 'NumpadEnter') {
      // A focused button activates natively (click with detail 0, armed above). Enter alone never
      // accepts: after a death it is NOCHMAL on the results, and accepting starts an ad.
      return !(e.target && e.target.closest && e.target.closest('button') && root.contains(e.target));
    }
    if (!which) return false;
    if (!e.repeat && now() >= shownAt + KEY_ARM_MS) choose(which);
    return true;
  }

  return {
    show,
    hide,
    hold,
    isOpen: shell.isOpen,
    onKey,
  };
}
