// Daily missions (ARCHITECTURE §14.1/§14.7): three cards with icon, text, progress bar,
// "212 / 300", reward (credits + pass XP) and a done state; one free swap per day.
//
//   ui.showMissions(model /* { list: missionView[], swapsLeft } */, { onSwap(index), onClose });
//   ui.updateMissions(model);  ui.hideMissions();          // showMissions while open = update
//
// TAUSCHEN (open missions only, while swapsLeft > 0) uses the price mechanics: first tap arms
// "TAUSCHEN?" for 2.5 s, a second tap (≥ 400 ms later) calls onSwap(index). main.js swaps
// (meta/missions.swapMission) and sends the new model; the replaced card flips in and a snack
// names the new mission. onSwap may return false / { ok: false } → "Tausch nicht möglich".
// Completed missions are credited automatically (the results screen celebrates them).
// Updates patch the cards in place: unchanged cards keep their DOM.

import { icon, hasIcon } from '../icons.js';
import { esc, fmtInt, isFailure } from '../dom.js';
import { normMissions } from '../models.js';
import { createBuyControl, confirmHtml } from '../buy.js';
import { accentStyle, backHtml, createShell, createSnack, sheetHtml } from './shell.js';
import { t } from '../../core/i18n.js';

const ACCENT = accentStyle('#4dff88', '77, 255, 136');

/** Icon for a mission: the view's icon, its id (CONFIG.missions.pool ids), its stat, else the clipboard. */
function missionIcon(m) {
  if (m.icon && hasIcon(m.icon)) return m.icon;
  if (m.id && hasIcon(m.id)) return m.id;
  if (m.stat && hasIcon(m.stat)) return m.stat;
  return 'missions';
}

function cardSig(m, swappable) {
  return `${m.id}|${m.text}|${m.progressText}|${m.done ? 1 : 0}|${Math.round(m.pct * 1000)}|${m.reward}|${m.passXp}|${swappable ? 1 : 0}`;
}

export function createMissions(layer, ctx) {
  const shell = createShell(layer, ctx, { cls: 'vr-sheet vr-missions', label: t('Missionen') });
  const root = shell.root;
  let opts = {};
  let data = { list: [], swapsLeft: 0 };
  let sigs = [];
  let headSig = '';
  let el = {};
  const snack = createSnack(() => el.snack);
  const swap = createBuyControl(root, {
    credits: () => 0,
    sfx: (name) => ctx.sfx(name), // TAUSCHEN armed: 'tap'
    confirm(key, btn) {
      const index = Number(key.slice(key.indexOf(':') + 1));
      if (typeof opts.onSwap !== 'function') return;
      const res = opts.onSwap(index);
      if (isFailure(res)) {
        snack(t('Tausch nicht möglich'), 'warn', 'warn');
        if (btn && btn.isConnected) swap.miss(btn);
        ctx.sfx('error');
        return;
      }
      ctx.sfx('swap');
    },
  });

  const swappableOf = (m) => !m.done && data.swapsLeft > 0 && typeof opts.onSwap === 'function';

  function cardHtml(m, i) {
    const swappable = swappableOf(m);
    const reward =
      (m.reward ? `<span class="vr-ms-cr">${icon('credits', null, { glow: false })}+${fmtInt(m.reward)}</span>` : '') +
      (m.passXp ? `<span class="vr-ms-xp">+${fmtInt(m.passXp)} XP</span>` : '');
    const act = m.done
      ? `<span class="vr-state is-on">${icon('check', null, { glow: false })}<b>${t('ERLEDIGT')}</b></span>`
      : swappable
        ? confirmHtml('swap:' + i, { label: t('TAUSCHEN'), armLabel: t('TAUSCHEN?'), icon: 'swap', aria: t('Mission tauschen: {0}', m.text) })
        : '';
    return (
      `<div class="vr-ms${m.done ? ' is-done' : ''}" data-i="${i}" data-id="${esc(m.id)}" style="--v:${Math.round(m.pct * 1000) / 1000}">` +
      `<span class="vr-ms-ico">${icon(missionIcon(m))}${m.done ? `<i class="vr-ms-check">${icon('check', null, { glow: false })}</i>` : ''}</span>` +
      '<div class="vr-ms-main">' +
      `<b class="vr-ms-text">${esc(m.text)}</b>` +
      '<span class="vr-ms-bar" aria-hidden="true"><i></i></span>' +
      `<span class="vr-ms-meta"><span class="vr-ms-prog">${m.done ? t('Gutgeschrieben') : esc(m.progressText)}</span><span class="vr-ms-rw">${reward}</span></span>` +
      '</div>' +
      (act ? `<div class="vr-ms-act">${act}</div>` : '') +
      '</div>'
    );
  }

  function headChip() {
    const done = data.list.filter((m) => m.done).length;
    const total = data.list.length;
    return `<span class="vr-sheet-chip${total && done === total ? ' is-done' : ''}">${icon('check', null, { glow: false })}${done}/${total}</span>`;
  }

  function subHtml() {
    const swaps =
      data.swapsLeft > 0
        ? `${icon('swap', null, { glow: false })}<span>${data.swapsLeft === 1 ? t('1 Gratis-Tausch heute') : t('{0} Gratis-Tausche heute', data.swapsLeft)}</span>`
        : `${icon('swap', null, { glow: false })}<span>${t('Tausch heute verbraucht')}</span>`;
    return `<span>${icon('clock', null, { glow: false })}<span>${t('Neue Missionen um Mitternacht')}</span></span><span>${swaps}</span>`;
  }

  function listHtml() {
    if (!data.list.length) return `<div class="vr-shop-empty">${t('Heute keine Missionen.')}</div>`;
    return data.list.map(cardHtml).join('') + `<p class="vr-ms-note">${icon('info', null, { glow: false })}<span>${t('Erfüllte Missionen werden automatisch gutgeschrieben – auch Pass-XP.')}</span></p>`;
  }

  function render() {
    root.className = 'vr-screen vr-sheet vr-missions';
    root.innerHTML = sheetHtml({ ico: 'missions', title: t('MISSIONEN'), accent: ACCENT, chip: headChip(), sub: subHtml(), body: listHtml(), foot: backHtml() });
    el = {
      chip: root.querySelector('.vr-sheet-chip'),
      sub: root.querySelector('.vr-sheet-sub'),
      body: root.querySelector('.vr-sheet-body'),
      snack: root.querySelector('.vr-snack'),
    };
    sigs = data.list.map((m) => cardSig(m, swappableOf(m)));
    headSig = headSigOf();
  }

  const headSigOf = () => `${data.list.map((m) => (m.done ? 1 : 0)).join('')}|${data.swapsLeft}`;

  function show(m, o) {
    if (shell.isOpen()) {
      if (o && typeof o === 'object') opts = o;
      update(m);
      return;
    }
    opts = o && typeof o === 'object' ? o : {};
    data = normMissions(m);
    swap.reset();
    render();
    shell.enter();
  }

  function update(m) {
    if (!shell.isOpen()) return;
    const prev = data;
    data = normMissions(m);
    if (data.list.length !== prev.list.length) {
      render();
      return;
    }
    const hs = headSigOf();
    if (hs !== headSig) {
      headSig = hs;
      el.chip.outerHTML = headChip();
      el.chip = root.querySelector('.vr-sheet-chip');
      el.sub.innerHTML = subHtml();
    }
    const cards = el.body.querySelectorAll('.vr-ms');
    for (let i = 0; i < data.list.length; i++) {
      const s = cardSig(data.list[i], swappableOf(data.list[i]));
      if (s === sigs[i]) continue;
      const old = cards[i];
      const swapped = prev.list[i] && prev.list[i].id !== data.list[i].id;
      // another mission in this slot (a swap, or the new day's list): an armed TAUSCHEN? belonged
      // to the old one – the key is the slot, so restore() would re-arm it on the new card
      if (swapped && swap.isArmed('swap:' + i)) swap.disarm();
      const holder = document.createElement('div');
      holder.innerHTML = cardHtml(data.list[i], i);
      const card = holder.firstElementChild;
      if (swapped) card.classList.add('is-new');
      else if (data.list[i].done && prev.list[i] && !prev.list[i].done) card.classList.add('is-won');
      if (old) old.replaceWith(card);
      sigs[i] = s;
      if (swapped) snack(t('Neue Mission: {0}', data.list[i].text), 'good', 'swap');
    }
    swap.restore(el.body);
  }

  function hide() {
    swap.reset();
    shell.hide();
  }

  function close() {
    if (!shell.isOpen()) return;
    swap.reset();
    ctx.sfx('close');
    shell.closeWith(opts.onClose);
  }

  root.addEventListener('click', (e) => {
    if (!shell.armed()) return;
    const b = e.target.closest('button');
    if (!b || !root.contains(b)) return;
    if (swap.tap(b)) return;
    swap.disarm();
    if (b.getAttribute('data-act') === 'close') close();
  });

  function onKey(e) {
    if (!shell.isOpen()) return false;
    if (e.key === 'Escape' || e.key === 'Backspace') {
      if (!e.repeat) close();
      return true;
    }
    return false;
  }

  return {
    show,
    update,
    hide,
    back: () => (shell.isOpen() ? (close(), true) : false),
    isOpen: shell.isOpen,
    onKey,
  };
}
