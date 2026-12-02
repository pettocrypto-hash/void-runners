// Price buttons with arm-then-confirm (ARCHITECTURE §13.5), shared by the shop and the menu:
//   first tap on the price → "KAUFEN?" (armed for ARM_MS, a draining bar shows the window),
//   second tap → confirm(key); a tap on another price moves the arm there. A second tap within
//   CONFIRM_MIN_MS of arming (a double-tap) only nudges the armed button, so "KAUFEN?" is seen.
//   Not affordable → dimmed; a tap shows "Fehlen 120" for MISS_MS (and shakes), never buys.
//   MAX / owned → a static badge (no button).
// All three labels share one grid cell, so arming or "Fehlen …" never changes the width.
// Buttons may be re-rendered at any time (updateShop): the armed state lives here, keyed by
// data-buy, and restore(container) re-applies it to fresh markup.

import { icon } from './icons.js';
import { createArmer, esc, fmtInt, nudge } from './dom.js';
import { clearTimer, setTimer } from '../core/timers.js';
import { t } from '../core/i18n.js';

export const BUY_ARM_MS = 2500;
const MISS_MS = 1400;

const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);

/**
 * Markup for a price button.
 * @param {string} key  'upgrade:hp' | 'character:nova' | 'weapon:railgun' (data-buy)
 * @param {{ cost: number|null, affordable?: boolean, label?: string, armLabel?: string }} item
 *        cost null → "MAX" badge; label = text before the price ("KAUFEN" in the menu)
 */
export function priceHtml(key, item) {
  const cost = item && item.cost != null ? num(item.cost) : null;
  if (cost === null) {
    return `<span class="vr-price is-max" aria-label="${t('Maximale Stufe')}">${icon('check', null, { glow: false })}<b>${t('MAX')}</b></span>`;
  }
  const poor = !(item && item.affordable);
  const label = item && item.label ? `<em>${esc(item.label)}</em>` : '';
  return (
    `<button type="button" class="vr-price${poor ? ' is-poor' : ''}" data-buy="${esc(key)}" data-cost="${cost}"` +
    ` aria-label="${t('{0} für {1} Credits', esc((item && item.label) || t('Kaufen')), fmtInt(cost))}">` +
    `<span class="vr-price-main">${label}${icon('credits', null, { glow: false })}<b>${fmtInt(cost)}</b></span>` +
    `<span class="vr-price-arm">${esc((item && item.armLabel) || t('KAUFEN?'))}</span>` +
    '<span class="vr-price-miss"></span>' +
    '<i class="vr-price-timer" aria-hidden="true"></i>' +
    '</button>'
  );
}

/**
 * A generic arm-then-confirm button with the price mechanics (stage 3: TAUSCHEN → TAUSCHEN?):
 * same control (createBuyControl), same 2.5 s window and double-tap guard, cyan instead of gold.
 * @param {string} key  data-buy key, e.g. 'swap:1'
 * @param {{ label: string, armLabel?: string, icon?: string, aria?: string }} o
 */
export function confirmHtml(key, o) {
  const label = (o && o.label) || t('OK');
  const arm = (o && o.armLabel) || label + '?';
  const ic = o && o.icon ? icon(o.icon, null, { glow: false }) : '';
  return (
    `<button type="button" class="vr-price is-cf" data-buy="${esc(key)}" aria-label="${esc((o && o.aria) || label)}">` +
    `<span class="vr-price-main">${ic}<b>${esc(label)}</b></span>` +
    `<span class="vr-price-arm">${esc(arm)}</span>` +
    '<span class="vr-price-miss"></span>' +
    '<i class="vr-price-timer" aria-hidden="true"></i>' +
    '</button>'
  );
}

/**
 * @param {HTMLElement} root  container with the price buttons (one screen)
 * @param {{ credits(): number, confirm(key: string, btn: HTMLElement): void, armMs?: number,
 *           sfx?: (name: string) => void }} o
 *        sfx (stage 4): 'tap' when a price arms (or a too-early second tap nudges it), 'error' for a
 *        price the player cannot afford; the confirming tap's sound is the caller's (buy / swap / error).
 */
export function createBuyControl(root, o) {
  const sound = (name) => {
    if (typeof o.sfx === 'function') o.sfx(name);
  };
  const find = (key) => root.querySelector(`.vr-price[data-buy="${CSS.escape(key)}"]`);
  const armer = createArmer(o.armMs || BUY_ARM_MS, (key, armed) => {
    const btn = find(key);
    if (btn) btn.classList.toggle('is-armed', armed);
  });
  const missTimers = new Map();

  function miss(btn) {
    const key = btn.getAttribute('data-buy');
    const lack = Math.max(1, num(btn.getAttribute('data-cost')) - Math.floor(num(o.credits())));
    const text = t('Fehlen {0}', fmtInt(lack));
    const label = btn.querySelector('.vr-price-miss');
    if (label) label.textContent = text;
    // restart the shake by swapping twin classes (no reflow)
    const flip = btn.classList.contains('shake-a');
    btn.classList.remove('shake-a', 'shake-b');
    btn.classList.add('is-miss', flip ? 'shake-b' : 'shake-a');
    const prev = missTimers.get(key);
    if (prev) clearTimer(prev.timer);
    missTimers.set(key, {
      text,
      timer: setTimer(() => {
        missTimers.delete(key);
        const b = find(key);
        if (b) b.classList.remove('is-miss');
      }, MISS_MS),
    });
  }

  /** Handles a tap on a price button; returns true when `btn` was one. */
  function tap(btn) {
    if (!btn || !btn.classList.contains('vr-price') || btn.classList.contains('is-max')) return false;
    const key = btn.getAttribute('data-buy');
    if (!key) return false;
    if (btn.classList.contains('is-poor')) {
      armer.disarm();
      miss(btn);
      sound('error');
      return true;
    }
    if (armer.isArmed(key)) {
      // the other half of a double-tap (or a bounce): "KAUFEN?" stays up, nothing is bought
      if (!armer.canConfirm(key)) {
        nudge(btn);
        sound('tap');
        return true;
      }
      armer.disarm();
      o.confirm(key, btn);
    } else {
      armer.arm(key);
      sound('tap');
    }
    return true;
  }

  /** Re-applies armed / "Fehlen" states after `container` was re-rendered. */
  function restore(container) {
    const scope = container || root;
    const k = armer.key;
    if (k) {
      const btn = scope.querySelector(`.vr-price[data-buy="${CSS.escape(k)}"]`);
      if (btn) {
        if (btn.classList.contains('is-poor')) armer.disarm();
        else btn.classList.add('is-armed');
      }
    }
    for (const [key, m] of missTimers) {
      const btn = scope.querySelector(`.vr-price[data-buy="${CSS.escape(key)}"]`);
      if (!btn || !btn.classList.contains('is-poor')) continue;
      const label = btn.querySelector('.vr-price-miss');
      if (label) label.textContent = m.text;
      btn.classList.add('is-miss');
    }
  }

  function reset() {
    armer.disarm();
    for (const m of missTimers.values()) clearTimer(m.timer);
    missTimers.clear();
  }

  return { tap, miss, restore, reset, disarm: () => armer.disarm(), isArmed: (k) => armer.isArmed(k), get armedKey() { return armer.key; } };
}
