// Collection book "SAMMELBUCH" (ARCHITECTURE §14.1/§14.7): tabs per category with their share,
// a grid of entries (unlocked: icon in its colour + name, enemies with kill stars; locked: dark
// silhouette "???") and the overall percentage. Tapping an entry shows its line at the bottom –
// for a locked one the meta's hint ("Im Shop-Arsenal kaufen (1.500 Credits)", an evolution's recipe).
//
//   ui.showCollection(view /* collectionView */, { onClose });  ui.hideCollection();
//
// Mastery part 2 (ARCHITECTURE §35): an unlocked weapon with a mastery level wears its mark I–X at the symbol
// (entry.mastery from collectionView; entryHtml is exported for tests/mastery-marks.test.mjs).
// The last tab is remembered for the session. ←/→ switch tabs, Escape / Backspace / ZURÜCK close.

import { icon, hasIcon } from '../icons.js';
import { esc, fmtInt, hexToRgb, masteryMarkHtml, masteryMarkLabel } from '../dom.js';
import { normCollection } from '../models.js';
import { entryInfo } from '../data.js';
import { accentStyle, backHtml, createShell, sheetHtml } from './shell.js';
import { NUM, t } from '../../core/i18n.js';

const ACCENT = accentStyle('#3ef6ff', '62, 246, 255');
const LOOKUPS = { entryInfo };
const HOW = {
  weapons: t('Waffen erscheinen, sobald du sie einmal im Run hattest. Arsenal-Waffen kaufst du vorher im Shop.'),
  evolutions: t('Evolutionen erscheinen, sobald du sie einmal entwickelt hast.'),
  passives: t('Passive erscheinen, sobald du sie einmal im Run hattest.'),
  enemies: t('Gegner erscheinen nach dem ersten Sieg. Sterne: ★ 1 · ★★ 100 · ★★★ 1.000 besiegt.'),
};
// the percent sign of the language, kept on one line with its number ('&nbsp;%' German, '%' English)
const PCT = NUM.pct.replace(' ', '&nbsp;');

let lastTab = ''; // remembered for the session

function iconFor(e) {
  if (hasIcon(e.icon)) return e.icon;
  if (hasIcon(e.id)) return e.id;
  return 'fallback';
}

function starsHtml(n) {
  let s = '<span class="vr-cb-stars" aria-hidden="true">';
  for (let k = 1; k <= 3; k++) s += `<i class="${k <= n ? 'on' : ''}">★</i>`;
  return s + '</span>';
}

/** One grid entry (a normalized entry of normCollection); enemy: with kill stars; selected: the one in the detail line. */
export function entryHtml(e, enemy, i, selected = false) {
  const base = e.unlocked
    ? enemy && e.kills != null
      ? t('{0}, {1} besiegt', e.name, fmtInt(e.kills))
      : e.name
    : e.hint
      ? t('Noch nicht entdeckt – {0}', e.hint)
      : t('Noch nicht entdeckt');
  const mark = e.unlocked ? e.mastery : null; // mastery part 2: weapons only (models.normCollection)
  const label = mark ? `${base}, ${masteryMarkLabel(mark)}` : base;
  return (
    `<button type="button" class="vr-cb-e${e.unlocked ? '' : ' is-locked'}${selected ? ' is-sel' : ''}" data-e="${esc(e.id)}"` +
    ` style="--c:${e.color};--c-rgb:${hexToRgb(e.color)};--i:${i}" aria-label="${esc(label)}">` +
    `<span class="vr-cb-ico">${e.unlocked ? icon(iconFor(e), e.color) : icon(iconFor(e), '#2b3152', { glow: false })}` +
    (e.unlocked ? masteryMarkHtml(mark) : '<i class="vr-cb-q" aria-hidden="true">?</i>') +
    '</span>' +
    `<span class="vr-cb-name">${e.unlocked ? esc(e.name) : '???'}</span>` +
    (enemy ? starsHtml(e.unlocked ? e.stars : 0) : '') +
    '</button>'
  );
}

export function createCollection(layer, ctx) {
  const shell = createShell(layer, ctx, { cls: 'vr-sheet vr-collection', label: t('Sammelbuch') });
  const root = shell.root;
  let opts = {};
  let data = normCollection(null);
  let tab = '';
  let sel = '';
  let el = {};

  const cat = () => data.categories.find((c) => c.id === tab) || data.categories[0] || null;
  const isEnemyCat = (c) => !!c && c.id === 'enemies'; // only enemies carry kill stars

  function detailHtml(c) {
    const e = c ? c.entries.find((x) => x.id === sel) : null;
    if (!e) {
      const how = c ? HOW[c.id] || t('Spiele Runs, um Einträge freizuschalten.') : '';
      return `<span class="vr-cb-how">${icon('info', null, { glow: false })}<span>${esc(how)}</span></span>`;
    }
    if (!e.unlocked) {
      return `<span class="vr-cb-how">${icon('lock', null, { glow: false })}<span><b>???</b> – ${esc(e.hint || HOW[c.id] || t('Noch nicht entdeckt.'))}</span></span>`;
    }
    const kills = isEnemyCat(c) && e.kills != null ? `<small>${t('{0} besiegt', fmtInt(e.kills))}</small>` : '';
    return (
      `<span class="vr-cb-det" style="--c:${e.color};--c-rgb:${hexToRgb(e.color)}">${icon(iconFor(e), e.color, { glow: false })}` +
      `<span><b>${esc(e.name)}</b>${kills}${e.desc ? `<em>${esc(e.desc)}</em>` : ''}</span></span>`
    );
  }

  function tabsHtml() {
    return data.categories
      .map(
        (c) =>
          `<button type="button" role="tab" class="vr-cb-tab${c.id === tab ? ' is-on' : ''}${c.pct >= 100 ? ' is-full' : ''}" data-tab="${esc(c.id)}" aria-selected="${c.id === tab}">` +
          `<span>${esc(c.name)}</span><b>${c.pct}${PCT}</b></button>`,
      )
      .join('');
  }

  function gridHtml() {
    const c = cat();
    if (!c) return `<div class="vr-shop-empty">${t('Noch nichts gesammelt.')}</div>`;
    const enemy = isEnemyCat(c);
    return `<div class="vr-cb-grid${enemy ? ' is-enemies' : ''}">${c.entries.map((e, i) => entryHtml(e, enemy, i, sel === e.id)).join('')}</div>`;
  }

  function render() {
    root.className = 'vr-screen vr-sheet vr-collection';
    const chip = `<span class="vr-sheet-chip vr-cb-total" style="--p:${data.pct / 100}"><i class="vr-ring" aria-hidden="true"></i><b>${data.pct}${PCT}</b></span>`;
    const sub =
      `<span class="vr-cb-sum"><span class="vr-cb-bar" aria-hidden="true"><i style="--v:${data.pct / 100}"></i></span>` +
      `<span>${t('{0} von {1} entdeckt', fmtInt(data.unlocked), fmtInt(data.total))}</span></span>`;
    root.innerHTML = sheetHtml({
      ico: 'book',
      title: t('SAMMELBUCH'),
      accent: ACCENT,
      chip,
      sub,
      body: `<nav class="vr-cb-tabs" role="tablist">${tabsHtml()}</nav><div class="vr-cb-list" role="tabpanel">${gridHtml()}</div>`,
      foot: `<div class="vr-cb-detail" aria-live="polite">${detailHtml(cat())}</div>` + backHtml(),
      bodyCls: 'is-flat',
    });
    el = {
      tabs: root.querySelector('.vr-cb-tabs'),
      list: root.querySelector('.vr-cb-list'),
      detail: root.querySelector('.vr-cb-detail'),
    };
  }

  function setTab(id) {
    if (!data.categories.some((c) => c.id === id) || id === tab) return;
    tab = id;
    lastTab = id;
    sel = '';
    el.tabs.innerHTML = tabsHtml();
    el.list.innerHTML = gridHtml();
    el.list.scrollTop = 0;
    el.detail.innerHTML = detailHtml(cat());
  }

  function select(id) {
    sel = sel === id ? '' : id;
    for (const b of el.list.querySelectorAll('.vr-cb-e')) b.classList.toggle('is-sel', b.getAttribute('data-e') === sel);
    el.detail.innerHTML = detailHtml(cat());
  }

  function show(v, o) {
    opts = o && typeof o === 'object' ? o : {};
    data = normCollection(v, LOOKUPS);
    const want = data.categories.some((c) => c.id === lastTab) ? lastTab : data.categories[0] ? data.categories[0].id : '';
    if (!shell.isOpen()) {
      tab = want;
      sel = '';
    } else if (!data.categories.some((c) => c.id === tab)) tab = want;
    const reopen = shell.isOpen();
    const scroll = reopen && el.list ? el.list.scrollTop : 0;
    render();
    if (reopen) {
      root.classList.add('is-refresh');
      if (el.list) el.list.scrollTop = scroll;
      return;
    }
    shell.enter();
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
    ctx.sfx('tap'); // tabs and entries
    const tabId = b.getAttribute('data-tab');
    if (tabId) return setTab(tabId);
    const id = b.getAttribute('data-e');
    if (id) return select(id);
  });

  function onKey(e) {
    if (!shell.isOpen()) return false;
    if (e.key === 'Escape' || e.key === 'Backspace') {
      if (!e.repeat) close();
      return true;
    }
    if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && data.categories.length > 1) {
      const n = data.categories.length;
      const i = Math.max(0, data.categories.findIndex((c) => c.id === tab));
      ctx.sfx('tap');
      setTab(data.categories[(i + (e.key === 'ArrowLeft' ? n - 1 : 1)) % n].id);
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
