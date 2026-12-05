// Small DOM and formatting helpers for the UI layer (no framework, no dependencies).
// The string builders here are meant for show()/change paths, never for per-frame code.

import { clearTimer, setTimer } from '../core/timers.js';
import { NUM, t } from '../core/i18n.js';

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

/**
 * Mastery part 2 (ARCHITECTURE §35): the text of a weapon's mastery mark for assistive tech and the tooltip –
 * 'Meisterschaft Stufe 4', with the title where the level has one ('Meisterschaft Stufe 10 – Railgun-Meister').
 * '' without a mark (models.normWeaponMark).
 */
export function masteryMarkLabel(mark) {
  if (!mark || typeof mark !== 'object' || !(mark.level >= 1) || typeof mark.mark !== 'string' || !mark.mark) return '';
  const level = Math.floor(mark.level);
  return typeof mark.title === 'string' && mark.title ? t('Meisterschaft Stufe {0} – {1}', level, mark.title) : t('Meisterschaft Stufe {0}', level);
}

/**
 * The one mark I–X at a weapon's symbol (level-up cards, results, collection book, shop arsenal): put it as
 * the last child of the icon box, css .vr-mm pins it to the box's corner (golden with .is-max, the last level).
 * '' without a mark, so a caller can always concatenate it.
 */
export function masteryMarkHtml(mark) {
  const label = masteryMarkLabel(mark);
  if (!label) return '';
  return `<i class="vr-mm${mark.max === true ? ' is-max' : ''}" role="img" aria-label="${esc(label)}" title="${esc(label)}">${esc(mark.mark)}</i>`;
}

/** HTML-escapes any value for safe use in innerHTML templates. */
export function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ESC[c]);
}

/**
 * Keeps numbers with their unit on one line (non-breaking spaces):
 * "-10 % Tempo" -> "-10\u00A0% Tempo", "+25 HP", "120 Credits", "5 s", "\u00D7 2" -> "\u00D7\u00A02".
 * ASCII-only on purpose: every special character is an explicit escape, so no editor or
 * escaping step can silently turn \d / \b / U+00A0 into something else again.
 */
export function nbsp(text) {
  return String(text ?? '')
    .replace(/(\d) (?=%|HP\b|Credits\b|s\b)/g, '$1\u00A0')
    .replace(/([+\u00D7\u2013-]) (?=\d)/g, '$1\u00A0');
}

/** Creates an element with an optional class name and inner HTML. */
export function h(tag, className, html) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (html != null) el.innerHTML = html;
  return el;
}

/** Appends an empty text node to `parent` and returns it (update via node.data on change). */
export function textNode(parent, initial = '') {
  const node = document.createTextNode(initial);
  parent.appendChild(node);
  return node;
}

/** Integer with the language's thousands separators: 12345 → "12.345" (English "12,345"). */
export function fmtInt(value) {
  let n = Math.floor(Number(value) || 0);
  const neg = n < 0;
  if (neg) n = -n;
  let s = String(n);
  if (s.length > 3) {
    let out = s.slice(0, s.length % 3 || 3);
    for (let i = out.length; i < s.length; i += 3) out += NUM.thousands + s.slice(i, i + 3);
    s = out;
  }
  return neg ? '-' + s : s;
}

/** Decimal with the language's separator: 1.5 → "1,5" (English "1.5"). */
export function fmtDec(value, digits = 1) {
  return (Number(value) || 0).toFixed(digits).replace('.', NUM.decimal);
}

/**
 * Balances for the tight menu top row (exact below 100.000): 123.456 → "123K", 1.234.567 → "1,23M",
 * 12.345.678 → "12,3M", 123.456.789 → "123M" – at most six characters, so the heat chip next to it
 * keeps its label on a 360 px phone. Always rounded down (never shows more than the player has).
 */
export function fmtCompact(value) {
  const n = Math.max(0, Math.floor(Number(value) || 0));
  if (n < 1e5) return fmtInt(n);
  if (n < 1e6) return Math.floor(n / 1e3) + 'K';
  if (n < 1e7) return fmtDec(Math.floor(n / 1e4) / 100, 2) + 'M';
  if (n < 1e8) return fmtDec(Math.floor(n / 1e5) / 10, 1) + 'M';
  return fmtInt(Math.floor(n / 1e6)) + 'M';
}

/** Large values stay readable in narrow cells: 12.345.678 → "12,3 Mio.". */
export function fmtBig(value) {
  const n = Number(value) || 0;
  if (Math.abs(n) >= 1e7) return fmtDec(n / 1e6, 1) + NUM.million;
  return fmtInt(n);
}

/** Seconds → "mm:ss" (minutes keep counting past 59). */
export function fmtTime(seconds) {
  const t = Math.max(0, Math.floor(Number(seconds) || 0));
  const m = Math.floor(t / 60);
  const s = t % 60;
  return (m < 10 ? '0' + m : String(m)) + ':' + (s < 10 ? '0' + s : String(s));
}

/** Seconds → "m:ss" without a leading zero on the minutes ("0:14", "12:05"); rounds up. */
export function fmtClock(seconds) {
  const t = Math.max(0, Math.ceil(Number(seconds) || 0));
  const s = t % 60;
  return Math.floor(t / 60) + ':' + (s < 10 ? '0' + s : String(s));
}

/**
 * Run durations → "m:ss", floored like meta/views.fmtTime ("4:12"; a 4:59.5 run never reads as
 * 5:00). ARCHITECTURE §14.1: every time outside the live HUD timer uses this format.
 */
export function fmtDur(seconds) {
  const t = Math.max(0, Math.floor(Number(seconds) || 0));
  const s = t % 60;
  return Math.floor(t / 60) + ':' + (s < 10 ? '0' + s : String(s));
}

/**
 * Countdown in ms → "12 Tage" (≥ 48 h), "3:12 h", "12:05 min", "45 s" (core/time.formatCountdown
 * format below two days; the units in the page's language). Rounds up, so it never shows 0 while
 * time is left.
 */
export function fmtCountdown(ms) {
  const sec = Math.max(0, Math.ceil((Number(ms) || 0) / 1000));
  if (sec >= 172800) return t('{0} Tage', Math.floor(sec / 86400));
  if (sec >= 3600) {
    const m = Math.floor((sec % 3600) / 60);
    return t('{0} h', Math.floor(sec / 3600) + ':' + (m < 10 ? '0' + m : String(m)));
  }
  if (sec >= 60) {
    const s = sec % 60;
    return t('{0} min', Math.floor(sec / 60) + ':' + (s < 10 ? '0' + s : String(s)));
  }
  return t('{0} s', sec);
}

/** 'YYYY-MM-DD' → '03.11.' (withYear: '03.11.2026'; English '11/03', '11/03/2026'); anything else → ''. */
export function fmtDay(key, withYear = false) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(key ?? ''));
  if (!m) return '';
  return withYear ? t('{0}.{1}.{2}', m[3], m[2], m[1]) : t('{0}.{1}.', m[3], m[2]);
}

/**
 * Display name for the leaderboard (ARCHITECTURE §14.4 profile.name): letters (incl. umlauts),
 * digits, space, '-', '_', '.'; whitespace collapsed, trimmed, at most 16 characters.
 * Returns '' when fewer than 3 characters remain (the caller keeps the old name).
 */
export const NAME_MIN = 3;
export const NAME_MAX = 16;
export function sanitizeName(value) {
  const s = String(value ?? '')
    .normalize('NFC')
    .replace(/[^0-9A-Za-zÀ-ÖØ-öø-ÿ _.-]/g, '') // Latin-1 letters incl. ÄÖÜäöüß
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, NAME_MAX)
    .trim();
  return s.length >= NAME_MIN ? s : '';
}

// the percent sign of the language: German "30 %" (non-breaking space), English "30%" (core/i18n.js NUM)
const PCT_SIGN = NUM.pct === '%' ? '%' : '\u00A0%';

/** Share → percent string: 0.3 → "30 %" (non-breaking space; English "30%"); values above 1 are taken as percent already. */
export function fmtPct(value) {
  const n = Number(value) || 0;
  return Math.round(n > 1 ? n : n * 100) + PCT_SIGN; // non-breaking: the number never wraps away from %
}

/** Heat values are integers in practice; fractions get one decimal. */
export function fmtHeat(value) {
  const n = Number(value) || 0;
  return Number.isInteger(n) ? String(n) : fmtDec(n, 1);
}

const COLOR_RE = /^(#[0-9a-f]{3,8}|rgba?\([\d\s.,%]+\)|hsla?\([\d\s.,%a-z]+\)|[a-z]{3,20})$/i;

/** Returns the colour if it is a plain CSS colour literal, otherwise ''. Guards style injection. */
export function safeColor(color) {
  return typeof color === 'string' && COLOR_RE.test(color.trim()) ? color.trim() : '';
}

/** "#3ef6ff" / "#3ef" / "rgb(…)" → "62, 246, 255" for rgba(var(--x-rgb), a) in CSS. */
export function hexToRgb(color, fallback = '62, 246, 255') {
  if (typeof color !== 'string') return fallback;
  const c = color.trim();
  const m = /^rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/i.exec(c);
  if (m) return `${m[1]}, ${m[2]}, ${m[3]}`;
  let hex = c[0] === '#' ? c.slice(1) : '';
  if (hex.length === 3 || hex.length === 4) hex = hex[0] + hex[0] + hex[1] + hex[1] + hex[2] + hex[2];
  if (hex.length !== 6 && hex.length !== 8) return fallback;
  const v = parseInt(hex.slice(0, 6), 16);
  if (Number.isNaN(v)) return fallback;
  return `${(v >> 16) & 255}, ${(v >> 8) & 255}, ${v & 255}`;
}

/** Milliseconds, monotonic. Presentation code may use real time (src/game may not). */
export const now = typeof performance !== 'undefined' && performance.now
  ? () => performance.now()
  : () => Date.now();

export function prefersReducedMotion() {
  try {
    return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

export const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

/** True for objects whose then() can be awaited (callbacks may answer with a Promise). */
export const isThenable = (v) => !!v && (typeof v === 'object' || typeof v === 'function') && typeof v.then === 'function';

/**
 * A callback result that means "this did not work": false, { ok: false } or a Promise resolving
 * to one of those. Anything else (undefined, true, { ok: true }, ids …) counts as success.
 */
export const isFailure = (v) => v === false || (!!v && typeof v === 'object' && v.ok === false);
export const easeOutCubic = (t) => 1 - (1 - t) ** 3;

/** True when the pointer event is a primary press (left mouse button, any touch/pen contact). */
export function isPrimaryPress(e) {
  return e.pointerType !== 'mouse' || e.button === 0;
}

/** True when (x, y) lies inside the element's box, with a small tolerance in px. */
export function pointInside(el, x, y, pad = 6) {
  const r = el.getBoundingClientRect();
  return x >= r.left - pad && x <= r.right + pad && y >= r.top - pad && y <= r.bottom + pad;
}

/**
 * Animated integer display (credits): set(value) counts from the shown value to the new one
 * (ease-out, ~ms), writing the text node only when the shown number changes. The first set()
 * and reduced motion show the value at once. `format` turns the integer into text (fmtInt "1.234";
 * the menu wallet passes fmtCompact). Stage 4: onStep(progress 0..1, rising) runs whenever an
 * animated count shows a new number (the caller turns it into a throttled 'count' tick).
 */
export function createCountUp(node, ms = 650, format = fmtInt, onStep = null) {
  let shown = null;
  let from = 0;
  let to = 0;
  let t0 = 0;
  let raf = 0;

  function write(v) {
    if (v === shown) return false;
    shown = v;
    node.data = format(v);
    return true;
  }

  function tick() {
    raf = 0;
    const a = clamp01((now() - t0) / ms);
    if (write(Math.round(from + (to - from) * easeOutCubic(a))) && onStep) onStep(a, to > from);
    if (a < 1) raf = requestAnimationFrame(tick);
  }

  return {
    set(value, animate = true) {
      const v = Math.floor(Number(value) || 0);
      if (v === to && shown !== null) return;
      to = v;
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      if (shown === null || !animate || prefersReducedMotion()) {
        write(v);
        return;
      }
      from = shown;
      t0 = now();
      raf = requestAnimationFrame(tick);
    },
    stop() {
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      if (shown !== null) write(to);
    },
    get value() {
      return to;
    },
  };
}

/**
 * A second tap sooner than this after arming is the other half of a double-tap or a bounce, not
 * a confirmation: "KAUFEN?" / "WIRKLICH …?" has to be on screen before it can fire.
 */
export const CONFIRM_MIN_MS = 400;

/**
 * Two-step confirmation ("KAUFEN?", "WIRKLICH …?"): arm(key) arms one key for `ms`, a second
 * arm of another key moves it; onChange(key, armed) fires on every transition.
 * canConfirm(key) is true only once `key` has been armed for CONFIRM_MIN_MS, so one quick
 * double-tap can never arm and confirm in one go.
 */
export function createArmer(ms, onChange) {
  let key = null;
  let timer = 0;
  let armedAt = 0;
  function disarm() {
    if (key === null) return;
    const k = key;
    key = null;
    clearTimer(timer);
    if (onChange) onChange(k, false);
  }
  function arm(k) {
    disarm();
    key = k;
    armedAt = now();
    clearTimer(timer);
    timer = setTimer(disarm, ms);
    if (onChange) onChange(k, true);
  }
  return {
    arm,
    disarm,
    isArmed: (k) => key !== null && key === k,
    canConfirm: (k) => key !== null && key === k && now() - armedAt >= CONFIRM_MIN_MS,
    get key() {
      return key;
    },
  };
}

/**
 * Short "seen it – tap again" bump on an armed confirm button whose early second tap was
 * ignored (A/B twin classes restart the one-shot animation without a reflow).
 */
export function nudge(el) {
  if (!el) return;
  const flip = el.classList.contains('nudge-a');
  el.classList.remove('nudge-a', 'nudge-b');
  el.classList.add(flip ? 'nudge-b' : 'nudge-a');
}
