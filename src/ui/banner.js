// Banner layer (ARCHITECTURE §13.5, stage 4 §15.4): non-blocking announcements in the upper third.
//
//   ui.showBossBanner(name, kind, title?, kicker?)  // kind 2: "ACHTUNG – ZONEN-BOSS", 1: "ACHTUNG – MINI-BOSS";
//                                                  // kicker replaces that line (2.2 A: the abyss warden)
//   ui.showEvolution({ id, from, to, color })       // "EVOLUTION!": base weapon icon → evolved icon, both names
//
// A hazard-striped (boss) or golden (evolution) band sweeps through the upper third (~2.2 s) and
// removes itself. Banners never take input (pointer-events: none) and fade while a blocking screen
// is open; with reduced motion they only fade in and out. While one is up, the UI root carries
// .vr-banner-on: the top hint stack steps back and keeps its own timer.
//
// One banner at a time, never two on top of each other:
//  - a boss banner is urgent: it replaces a running boss banner; a running evolution banner gives
//    way with a quick fade (CUT_MS) and, if it had not shown half of its time yet, comes back after
//    the boss banner;
//  - evolution banners queue behind whatever is showing. They also wait while a blocking screen is
//    open (the evolution card is picked inside the level-up screen, more level-ups may follow) and
//    pause there if one opens mid-banner, so the highlight is always seen in full;
//  - with something waiting behind it, a banner is shortened to QUEUED_MS (no long backlog).

import { hasIcon, icon } from './icons.js';
import { esc, h, hexToRgb, now, safeColor } from './dom.js';
import { bossColors, evolutionBase, evolutionOf, itemColor, itemIcon, itemKind, itemName } from './data.js';
import { clearTimer, setTimer } from '../core/timers.js';
import { t } from '../core/i18n.js';

export const BANNER_MS = 2200;
export const EVOLUTION_MS = 2200;
const QUEUED_MS = 1500;
const CUT_MS = 170;
const MAX_QUEUE = 4;
const GOLD = '#ffd23f';

// The title's kind prefix (CONFIG.bosses[*].title) in both languages: German "Zonen-Boss · Neon-Distrikt"
// / "Mini-Boss", English "Zone Boss · Neon District" / "Mini-Boss".
const ZONE_PREFIX = /^(?:zonen-boss|zone[\s-]boss)\s*[·:–-]?\s*/i;
const MINI_PREFIX = /^mini[\s-]boss\s*[·:–-]?\s*/i;
const ZONE_KICKER = t('ACHTUNG – ZONEN-BOSS');
const MINI_KICKER = t('ACHTUNG – MINI-BOSS');

/** "Zonen-Boss · Neon-Distrikt" → "Neon-Distrikt"; "Mini-Boss" → '' (the kicker says it). */
function subtitle(title, zone) {
  if (typeof title !== 'string') return '';
  let s = title.trim();
  s = s.replace(zone ? ZONE_PREFIX : MINI_PREFIX, '');
  return s;
}

const str = (v) => (typeof v === 'string' && v.trim() ? v.trim() : '');

/**
 * Evolution info from whatever the engine sends: id may be the base weapon id (the evolve event's
 * ref) or the evolution id; weaponId / evolutionId / evoId are accepted as well. Names and colours
 * come from the info first, then from CONFIG (ui/data.js).
 */
export function evolutionInfo(info) {
  const src = info && typeof info === 'object' ? info : {};
  const id = str(src.id);
  let base = str(src.weaponId) || str(src.weapon) || str(src.base);
  let evo = str(src.evolutionId) || str(src.evoId) || str(src.evolution);
  if (id && !base && itemKind(id) === 'weapon') base = id;
  else if (id && !evo && itemKind(id) === 'evolution') evo = id;
  if (!evo && base) evo = (evolutionOf(base) && evolutionOf(base).id) || '';
  if (!base && evo) base = evolutionBase(evo);
  const from = str(src.from) || (base ? itemName(base) : '');
  const to = str(src.to) || (evo ? itemName(evo) : '') || str(src.name);
  const color = safeColor(src.color) || (evo && itemColor(evo)) || GOLD;
  const baseColor = (base && itemColor(base)) || '#3ef6ff';
  // icon keys: the info's own (fromIcon / toIcon) when ui/icons.js knows them, else from CONFIG
  const fromIcon = hasIcon(str(src.fromIcon)) ? str(src.fromIcon) : base ? itemIcon(base) : 'evolve';
  const toIcon = hasIcon(str(src.toIcon)) ? str(src.toIcon) : evo ? itemIcon(evo) : 'star';
  return { base, evo, from, to, color, baseColor, fromIcon, toIcon };
}

function bossBannerEl(name, kind, title, kicker) {
  const zone = kind === 2 || kind === '2' || kind === 'zone';
  // 2.2 A (lead): the abyss warden brings its own warning line – under the zone kicker it read "ACHTUNG" twice
  const kick = str(kicker) || (zone ? ZONE_KICKER : MINI_KICKER);
  const { color, accent } = bossColors(name);
  const sub = subtitle(title, zone);
  const el = h(
    'div',
    'vr-bossban ' + (zone ? 'k-zone' : 'k-mini'),
    '<div class="vr-bossban-band">' +
      '<i class="vr-bossban-stripe is-top" aria-hidden="true"></i>' +
      `<div class="vr-bossban-kicker">${icon('warn', null, { glow: false })}<span>${esc(kick)}</span></div>` +
      `<div class="vr-bossban-name">${icon(zone ? 'boss' : 'hunter', null, { glow: false })}<b>${esc(name || (zone ? t('ZONEN-BOSS') : t('MINI-BOSS')))}</b></div>` +
      (sub ? `<div class="vr-bossban-sub">${esc(sub)}</div>` : '') +
      '<i class="vr-bossban-stripe is-bottom" aria-hidden="true"></i>' +
      '</div>',
  );
  el.setAttribute('role', 'alert');
  el.style.setProperty('--b', color);
  el.style.setProperty('--b-rgb', hexToRgb(color));
  el.style.setProperty('--b2', accent);
  el.style.setProperty('--b2-rgb', hexToRgb(accent));
  return el;
}

function evolutionBannerEl(e) {
  const fromIco = icon(e.fromIcon, e.baseColor);
  const toIco = icon(e.toIcon, e.color);
  const el = h(
    'div',
    'vr-evoban',
    '<div class="vr-evoban-band">' +
      '<i class="vr-evoban-edge is-top" aria-hidden="true"></i>' +
      `<div class="vr-evoban-title">${icon('evolve', null, { glow: false })}<b>${t('EVOLUTION!')}</b>${icon('evolve', null, { glow: false })}</div>` +
      '<div class="vr-evoban-fuse">' +
      `<span class="vr-evoban-side is-from" style="--c:${e.baseColor};--c-rgb:${hexToRgb(e.baseColor)}">` +
      `<span class="vr-evoban-ico">${fromIco}</span><span class="vr-evoban-name">${esc(e.from)}</span></span>` +
      `<span class="vr-evoban-arrow" aria-hidden="true">${icon('chevRight', null, { glow: false })}${icon('chevRight', null, { glow: false })}</span>` +
      `<span class="vr-evoban-side is-to" style="--c:${e.color};--c-rgb:${hexToRgb(e.color)}">` +
      `<span class="vr-evoban-ico"><i class="vr-evoban-ring" aria-hidden="true"></i>${toIco}</span><span class="vr-evoban-name">${esc(e.to)}</span></span>` +
      '</div>' +
      '<i class="vr-evoban-edge is-bottom" aria-hidden="true"></i>' +
      '</div>',
  );
  el.setAttribute('role', 'status');
  el.setAttribute('aria-label', e.from ? t('Evolution: {0} wird zu {1}', e.from, e.to) : t('Evolution: {0}', e.to));
  return el;
}

export function createBanner(layer) {
  let el = null; // the banner on screen
  let cur = null; // its item: { kind: 'boss' | 'evo', make(), ms }
  let timer = 0;
  let endsAt = 0;
  let shownAcc = 0; // ms the banner on screen has shown before its current (unpaused) stretch
  let segStart = 0; // when that stretch began
  let leftMs = 0; // paused evolution banner: time it still has
  let paused = false;
  let fadeOut = false; // the banner leaves early with the quick fade (another evolution waits)
  let held = false; // a blocking screen is open
  let cutting = null; // banner element fading out for a boss banner
  let cutTimer = 0;
  const queue = []; // items waiting (evolution banners; a cut boss item in front)

  // While a banner is up, the UI root carries .vr-banner-on: the top hint stack (e.g. the portal
  // hint at 2:00, when the portal lies below the player) steps back instead of being painted over.
  function mark(on) {
    if (layer.parentNode) layer.parentNode.classList.toggle('vr-banner-on', on);
  }

  function drop() {
    clearTimer(timer);
    timer = 0;
    if (el) el.remove();
    el = null;
    cur = null;
    paused = false;
  }

  function finish() {
    drop();
    next();
  }

  /** The banner on screen ends in `ms`; fade: with the quick exit (its css timeline runs longer). */
  function endIn(ms, fade) {
    clearTimer(timer);
    endsAt = now() + ms;
    if (!fade) {
      timer = setTimer(finish, ms);
      return;
    }
    const mine = el;
    timer = setTimer(() => {
      if (el !== mine) return;
      mine.classList.add('is-cut');
      timer = setTimer(finish, CUT_MS);
    }, Math.max(0, ms - CUT_MS));
  }

  function start(item) {
    drop();
    cur = item;
    el = item.make();
    layer.appendChild(el);
    mark(true);
    // an evolution with more waiting behind it is shortened; a boss warning always gets its full time
    const ms = queue.length && item.kind === 'evo' ? Math.min(item.ms, QUEUED_MS) : item.ms;
    if (item.kind === 'evo') el.style.setProperty('--ban-ms', ms + 'ms'); // css fade-out follows the time
    shownAcc = 0;
    segStart = now();
    endsAt = segStart + ms;
    leftMs = ms;
    fadeOut = false;
    if (held && item.kind === 'evo') pause();
    else endIn(ms, false);
  }

  /** Shows the next queued banner if nothing is up (evolution banners wait while held). */
  function next() {
    if (el || cutting) return;
    if (!queue.length || (held && queue[0].kind === 'evo')) {
      mark(false);
      return;
    }
    start(queue.shift());
  }

  function pause() {
    if (!el || paused) return;
    paused = true;
    clearTimer(timer);
    timer = 0;
    leftMs = Math.max(0, endsAt - now());
    shownAcc += now() - segStart;
    el.classList.add('is-paused');
  }

  function resume() {
    if (!el || !paused) return;
    paused = false;
    el.classList.remove('is-paused');
    segStart = now();
    endIn(leftMs, fadeOut);
  }

  /** How long the banner on screen has been visible (paused time does not count). */
  const shownMs = () => shownAcc + (paused ? 0 : now() - segStart);

  function clearCut() {
    clearTimer(cutTimer);
    cutTimer = 0;
    if (cutting) cutting.remove();
    cutting = null;
  }

  function clear() {
    drop();
    clearCut();
    queue.length = 0;
    mark(false);
  }

  function show(name, kind, title, kicker) {
    const item = { kind: 'boss', make: () => bossBannerEl(name, kind, title, kicker), ms: BANNER_MS };
    if (el && cur && cur.kind === 'evo') {
      // the evolution gives way: a quick fade, then the warning; seen less than half → again later
      if (shownMs() < cur.ms / 2 && queue.length < MAX_QUEUE) queue.unshift(cur);
      clearCut();
      cutting = el;
      cutting.classList.add('is-cut');
      clearTimer(timer);
      timer = 0;
      el = null;
      cur = null;
      paused = false;
      queue.unshift(item);
      cutTimer = setTimer(() => {
        clearCut();
        next();
      }, CUT_MS);
      return;
    }
    if (cutting) {
      // a boss banner is already waiting for the cut: the newer one replaces it
      if (queue.length && queue[0].kind === 'boss') queue[0] = item;
      else queue.unshift(item);
      return;
    }
    start(item); // nothing up, or a boss banner: the new one replaces it
  }

  function showEvolution(info) {
    const e = evolutionInfo(info);
    if (!e.to) return;
    // the same evolution twice in a row (a re-sent event) is shown once
    const last = queue.length ? queue[queue.length - 1] : cur;
    if (last && last.kind === 'evo' && last.key === e.evo + '|' + e.to) return;
    if (queue.length >= MAX_QUEUE) return;
    queue.push({ kind: 'evo', key: e.evo + '|' + e.to, make: () => evolutionBannerEl(e), ms: EVOLUTION_MS });
    if (el && queue.length === 1 && cur && cur.kind === 'evo' && cur.ms > QUEUED_MS) {
      // another evolution waits now: the running one keeps at most QUEUED_MS in total and leaves
      // with the quick fade (its css timeline was set for the full time)
      const rest = Math.max(CUT_MS, QUEUED_MS - shownMs());
      if (paused && leftMs > rest) {
        leftMs = rest; // paused under a screen: it resumes with the shorter rest
        fadeOut = true;
      } else if (!paused && endsAt - now() > rest) {
        fadeOut = true;
        endIn(rest, true);
      }
    }
    next();
  }

  /** ui.js: a blocking screen opened / closed (queued evolution banners wait, a running one pauses). */
  function setHeld(on) {
    if (held === !!on) return;
    held = !!on;
    if (held) {
      if (cur && cur.kind === 'evo') pause();
    } else {
      if (paused) resume();
      next();
    }
  }

  /** Time until every banner that is up or queued has played (top hints extend by this). */
  function remaining() {
    if (!el && !cutting && !queue.length) return 0;
    let ms = el ? (paused ? leftMs : Math.max(0, endsAt - now())) : cutting ? CUT_MS : 0;
    for (const q of queue) ms += q.kind === 'evo' ? Math.min(q.ms, QUEUED_MS) : q.ms;
    return ms;
  }

  return {
    show,
    showEvolution,
    clear,
    setHeld,
    isShowing: () => !!el || !!cutting,
    remaining,
    /** 'boss' | 'evo' | '' – what is on screen (tests). */
    current: () => (el && cur ? cur.kind : ''),
    queued: () => queue.length,
  };
}
