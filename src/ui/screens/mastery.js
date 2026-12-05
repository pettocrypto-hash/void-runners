// Mastery window "MEISTERSCHAFT" (2.1 M1, PLAN-2.1.md §3): the levels 1–10 of every runner (tab RUNNER) and
// every weapon (tab WAFFEN), one card each – symbol, name, level label ('MEISTER IV'), title ('VEX-Pilot'),
// XP bar with its text and the reward ladder (every level a step; the ones with a reward name it). Below the
// list the three overall goals with progress. Cosmetic only: titles and frames follow from the level, there is
// nothing to choose or buy here. Same sheet mechanics as the collection book (screens/collection.js).
//
//   ui.showMastery(view /* views.masteryModel */, { onClose, focus? /* a runner id: its card, tab RUNNER */ });
//   ui.hideMastery();
//
// A runner not bought and never played, or a weapon never held at the end of a run: a quiet card with one
// honest line (how it gets XP), no bar. The last tab is remembered for the session. ←/→ switch tabs,
// Escape / Backspace / ZURÜCK close. The pure builders (masteryCardHtml, masteryGoalsHtml, masteryListHtml)
// are exported for tests/mastery-view.test.mjs.

import { icon, hasIcon } from '../icons.js';
import { esc, hexToRgb } from '../dom.js';
import { normMastery } from '../models.js';
import { accentStyle, backHtml, createShell, sheetHtml } from './shell.js';
import { t } from '../../core/i18n.js';

const ACCENT = accentStyle('#ffd23f', '255, 210, 63');
// px of the card above the focused one that stay in view: the focused card never sticks to the tab bar
const FOCUS_GAP = 8;
const TABS = [
  { id: 'runners', label: () => t('RUNNER') },
  { id: 'weapons', label: () => t('WAFFEN') },
];

let lastTab = 'runners'; // remembered for the session

const iconOf = (e) => (hasIcon(e.icon) ? e.icon : e.kind === 'runner' ? 'ship' : 'fallback');
const bar = (v) => String(Math.round(Math.max(0, Math.min(1, Number(v) || 0)) * 1000) / 1000);

/** The ladder: every level a step (I … X), lit when reached; the levels with a reward list it below. */
export function ladderHtml(ladder) {
  if (!Array.isArray(ladder) || !ladder.length) return '';
  let pips = '';
  let rows = '';
  for (const s of ladder) {
    const has = s.rewards.length > 0;
    const roman = s.roman || String(s.level);
    const cls = [s.reached ? 'is-on' : '', has ? 'has-rw' : ''].filter(Boolean).join(' ');
    pips += `<i${cls ? ` class="${cls}"` : ''}>${roman}</i>`;
    if (has) {
      rows +=
        `<li${s.reached ? ' class="is-on"' : ''}><b>${roman}</b>` +
        `<span>${s.rewards.map((r) => `<em class="k-${esc(r.kind)}${r.frame ? ' fr-' + esc(r.frame) : ''}">${esc(r.text)}</em>`).join('')}</span></li>`;
    }
  }
  return (
    `<div class="vr-ma-ladder"><div class="vr-ma-steps" aria-hidden="true">${pips}</div>` +
    (rows ? `<ul class="vr-ma-rw">${rows}</ul>` : '') +
    '</div>'
  );
}

/** One card (a normalized entry of normMastery). */
/**
 * Part 2: the runner's trail styles – one button per unlocked style, the worn one pressed (a tap on it takes
 * it off again). '' without a style: the row appears with the first one (level 3).
 */
export function trailsHtml(e) {
  const list = e && Array.isArray(e.trails) ? e.trails : [];
  if (!list.length || e.state === 'locked') return '';
  return (
    `<div class="vr-ma-trails" role="group" aria-label="${esc(t('Spur-Stil'))}"><small>${esc(t('Spur-Stil'))}</small>` +
    list
      .map(
        (s) =>
          `<button type="button" class="vr-ma-trail${s.on ? ' is-on' : ''}" data-act="trail" data-runner="${esc(e.id)}" data-style="${esc(s.id)}" aria-pressed="${s.on ? 'true' : 'false'}">${esc(s.name)}</button>`,
      )
      .join('') +
    '</div>'
  );
}

export function masteryCardHtml(e, i = 0, focus = '') {
  const quiet = e.state !== 'active';
  const cls =
    `vr-ma-card st-${e.state}` +
    (e.frame ? ' fr-' + e.frame : '') +
    (e.max ? ' is-max' : '') +
    (focus && focus === e.id ? ' is-focus' : '');
  const label = [e.name, e.levelText, e.title, quiet ? e.note : e.xpText].filter(Boolean).join(' – ');
  const ico = quiet ? icon(iconOf(e), '#3a4266', { glow: false }) : icon(iconOf(e), e.color, { glow: false });
  return (
    `<article class="${cls}" data-id="${esc(e.id)}" style="--c:${e.color};--c-rgb:${hexToRgb(e.color)};--i:${i}" aria-label="${esc(label)}">` +
    '<div class="vr-ma-top">' +
    `<span class="vr-ma-ico">${ico}${e.state === 'locked' ? `<i class="vr-ma-lock">${icon('lock', null, { glow: false })}</i>` : ''}</span>` +
    `<span class="vr-ma-name"><b>${esc(e.name)}</b>${e.title ? `<small>${esc(e.title)}</small>` : ''}</span>` +
    (e.levelText ? `<span class="vr-ma-lvl">${esc(e.levelText)}</span>` : '') +
    '</div>' +
    (quiet
      ? `<p class="vr-ma-note">${icon(e.state === 'locked' ? 'lock' : 'info', null, { glow: false })}<span>${esc(e.note)}</span></p>`
      : `<div class="vr-ma-xp"><span class="vr-ma-bar" aria-hidden="true"><i style="--v:${bar(e.pct)}"></i></span><small>${esc(e.xpText)}</small></div>` +
        (e.note ? `<p class="vr-ma-note is-soft">${icon('info', null, { glow: false })}<span>${esc(e.note)}</span></p>` : '')) +
    trailsHtml(e) +
    // a locked card stays quiet: what it would earn shows once it is bought or played
    (e.state === 'locked' ? '' : ladderHtml(e.ladder)) +
    '</article>'
  );
}

/** The overall goals: title, what it needs, progress ('2 / 3 Runner auf Stufe 5'). */
export function masteryGoalsHtml(goals) {
  if (!Array.isArray(goals) || !goals.length) return '';
  const rows = goals
    .map(
      (g) =>
        `<li class="vr-ma-goal${g.done ? ' is-done' : ''}" data-goal="${esc(g.id)}">` +
        `${icon(g.done ? 'check' : 'crown', null, { glow: false })}` +
        `<span class="vr-ma-goal-t"><b>${esc(t('Titel „{0}“', g.title))}${g.skin ? ' · ' + esc(t('Skin „{0}“', g.skin)) : ''}</b><small>${esc(g.desc)}</small>` +
        `<span class="vr-ma-bar" aria-hidden="true"><i style="--v:${bar(g.pct)}"></i></span><em>${esc(g.text)}</em></span></li>`,
    )
    .join('');
  return `<section class="vr-ma-goals"><h3>${icon('crown', null, { glow: false })}<span>${t('GESAMT')}</span></h3><ul>${rows}</ul></section>`;
}

/** The scrolling list of one tab: its cards, then the overall goals. */
export function masteryListHtml(data, tab, focus = '') {
  const list = tab === 'weapons' ? data.weapons : data.runners;
  const cards = list.length ? list.map((e, i) => masteryCardHtml(e, i, focus)).join('') : `<div class="vr-shop-empty">${t('Noch nichts gesammelt.')}</div>`;
  return `<div class="vr-ma-cards">${cards}</div>${masteryGoalsHtml(data.goals)}`;
}

function tabsHtml(data, tab) {
  return TABS.map((x) => {
    const list = x.id === 'weapons' ? data.weapons : data.runners;
    const ranked = list.filter((e) => e.level > 0).length;
    return (
      `<button type="button" role="tab" class="vr-cb-tab vr-ma-tab${x.id === tab ? ' is-on' : ''}" data-tab="${x.id}" aria-selected="${x.id === tab}">` +
      `<span>${esc(x.label())}</span><b>${ranked}/${list.length}</b></button>`
    );
  }).join('');
}

export function createMastery(layer, ctx) {
  const shell = createShell(layer, ctx, { cls: 'vr-sheet vr-mastery', label: t('Meisterschaft') });
  const root = shell.root;
  let opts = {};
  let data = normMastery(null);
  let tab = lastTab;
  let focus = '';
  let el = {};

  function render() {
    root.className = 'vr-screen vr-sheet vr-mastery';
    root.innerHTML = sheetHtml({
      ico: 'medal',
      title: t('MEISTERSCHAFT'),
      accent: ACCENT,
      sub: `<span class="vr-ma-sub">${t('Titel, Rahmen und Spur-Stile kommen mit der Stufe. Stufe 10 bringt einen Skin mit Bonus.')}</span>`,
      body: `<nav class="vr-cb-tabs vr-ma-tabs" role="tablist">${tabsHtml(data, tab)}</nav><div class="vr-cb-list vr-ma-list" role="tabpanel">${masteryListHtml(data, tab, focus)}</div>`,
      foot: backHtml(),
      bodyCls: 'is-flat',
    });
    el = { tabs: root.querySelector('.vr-ma-tabs'), list: root.querySelector('.vr-ma-list') };
  }

  function setTab(id) {
    if (!TABS.some((x) => x.id === id) || id === tab) return;
    tab = id;
    lastTab = id;
    focus = '';
    el.tabs.innerHTML = tabsHtml(data, tab);
    el.list.innerHTML = masteryListHtml(data, tab, focus);
    el.list.scrollTop = 0;
  }

  function show(v, o) {
    opts = o && typeof o === 'object' ? o : {};
    data = normMastery(v);
    const want = typeof opts.focus === 'string' && data.runners.some((e) => e.id === opts.focus) ? opts.focus : '';
    const reopen = shell.isOpen();
    if (want) {
      tab = 'runners';
      focus = want;
    } else if (!reopen) {
      tab = lastTab;
      focus = '';
    }
    const scroll = reopen && el.list ? el.list.scrollTop : 0;
    render();
    if (reopen) {
      root.classList.add('is-refresh');
      if (el.list) el.list.scrollTop = scroll;
      return;
    }
    shell.enter();
    // the runner card that opened the window: its card in view (the first one already is). The list alone
    // scrolls – scrollIntoView moves every scrollable ancestor as well (2.0.1 browser check, menu.js: a
    // landscape menu opened with its top cut off; 2.1 browser check: #app's UI layer can shift sideways too)
    const card = want && el.list ? el.list.querySelector('.vr-ma-card.is-focus') : null;
    if (card && card.previousElementSibling && typeof card.getBoundingClientRect === 'function' && typeof el.list.getBoundingClientRect === 'function') {
      const by = card.getBoundingClientRect().top - el.list.getBoundingClientRect().top - FOCUS_GAP;
      if (by > 0) el.list.scrollTop = (Number(el.list.scrollTop) || 0) + by;
    }
  }

  function close() {
    if (!shell.isOpen()) return;
    ctx.sfx('close');
    shell.closeWith(opts.onClose);
  }

  root.addEventListener('click', (e) => {
    if (!shell.armed()) return;
    const b = e.target.closest('button');
    if (!b || !root.contains(b)) return;
    if (b.getAttribute('data-act') === 'close') return close();
    // part 2: a trail style – main.js stores the choice and shows the window again with the new model
    if (b.getAttribute('data-act') === 'trail') {
      ctx.sfx('tap');
      if (typeof opts.onTrail === 'function') opts.onTrail(b.getAttribute('data-runner') || '', b.getAttribute('aria-pressed') === 'true' ? '' : b.getAttribute('data-style') || '');
      return;
    }
    const tabId = b.getAttribute('data-tab');
    if (tabId) {
      ctx.sfx('tap');
      setTab(tabId);
    }
  });

  function onKey(e) {
    if (!shell.isOpen()) return false;
    if (e.key === 'Escape' || e.key === 'Backspace') {
      if (!e.repeat) close();
      return true;
    }
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      const i = Math.max(0, TABS.findIndex((x) => x.id === tab));
      ctx.sfx('tap');
      setTab(TABS[(i + (e.key === 'ArrowLeft' ? TABS.length - 1 : 1)) % TABS.length].id);
      return true;
    }
    return false;
  }

  return {
    show,
    hide: () => shell.hide(),
    back: () => (shell.isOpen() ? (close(), true) : false),
    isOpen: shell.isOpen,
    onKey,
    get tab() {
      return tab;
    },
  };
}
