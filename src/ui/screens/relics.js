// 2.2 relics (PLAN-2.2.md §2 „B“): the picker "RELIKTE" behind the menu's RELIKT field. One row per relic – its
// drawback (Nachteil) and advantage (Vorteil), and below them either the goal of its achievement with the title it
// gives (marked once won) or, while locked, the achievement that unlocks it. The first row is "Kein Relikt". The two
// rules lines (no credit bonus; no global leaderboard, the daily never has a relic) sit in the footer above ZURÜCK.
//
//   ui.showRelics(view /* views.relicsModel */, { onPick(id | null), onClose });  ui.hideRelics();
//
// A tap on an unlocked row closes the sheet, then calls onPick(id) – null for "Kein Relikt", and also for the relic
// already worn (main.js stores the choice and refreshes the menu; onClose does not follow). A locked row shakes and
// plays 'error'. ZURÜCK, Back, Escape and Backspace → onClose. Taps count after the shell's tap guard (the tap on
// the RELIKT field that opened the sheet must not pick a row). showRelics while open = refresh (the list keeps its
// scroll). The row builder relicRowHtml is exported for tests/relics-ui.test.mjs.

import { hasIcon, icon } from '../icons.js';
import { esc, hexToRgb } from '../dom.js';
import { normRelics } from '../models.js';
import { accentStyle, backHtml, createShell, sheetHtml } from './shell.js';
import { t } from '../../core/i18n.js';

const ACCENT = accentStyle('#c77dff', '199, 125, 255');

const iconOf = (r) => (hasIcon(r.icon) ? r.icon : r.id === null ? 'close' : 'trophy');

/** One row of normRelics(view).rows: a button with data-relic (the id, '' for "Kein Relikt"). */
export function relicRowHtml(r) {
  const none = r.id === null;
  const cls = ['vr-rl-row', none ? 'is-none' : '', r.selected ? 'is-selected' : '', r.unlocked ? '' : 'is-locked', r.won ? 'is-won' : '']
    .filter(Boolean)
    .join(' ');
  const top =
    `<span class="vr-rl-top"><b class="vr-rl-name">${esc(r.name)}</b>` +
    (r.selected ? `<em class="vr-rl-on">${icon('check', null, { glow: false })}${t('GEWÄHLT')}</em>` : '') +
    '</span>';
  let rest = '';
  if (none) {
    if (r.desc) rest = `<span class="vr-rl-desc">${esc(r.desc)}</span>`;
  } else {
    // the rules show on a locked row too: what the relic does is part of the goal
    rest =
      '<span class="vr-rl-rules">' +
      (r.bad ? `<span class="vr-rl-bad"><small>${t('Nachteil')}</small>${esc(r.bad)}</span>` : '') +
      (r.good ? `<span class="vr-rl-good"><small>${t('Vorteil')}</small>${esc(r.good)}</span>` : '') +
      '</span>' +
      (r.note ? `<span class="vr-rl-note">${icon('info', null, { glow: false })}<span>${esc(r.note)}</span></span>` : '');
    if (!r.unlocked) {
      rest +=
        `<span class="vr-rl-lockline">${icon('lock', null, { glow: false })}` +
        `<span><b>${esc(r.lockText)}</b>${r.lockDesc ? `<small>${esc(r.lockDesc)}</small>` : ''}</span></span>`;
    } else if (r.goal) {
      rest +=
        `<span class="vr-rl-goal${r.won ? ' is-won' : ''}">${icon(r.won ? 'check' : 'trophy', null, { glow: false })}` +
        `<span>${esc(r.goal)}${r.rewardText ? `<small>${esc(r.rewardText)}</small>` : ''}</span>` +
        (r.won ? `<em class="vr-rl-won">${t('ERHALTEN')}</em>` : '') +
        '</span>';
    }
  }
  return (
    `<button type="button" class="${cls}" data-relic="${none ? '' : esc(r.id)}" aria-pressed="${r.selected}"` +
    `${r.unlocked ? '' : ' aria-disabled="true"'} style="--r:${r.color};--r-rgb:${hexToRgb(r.color)}">` +
    `<span class="vr-rl-ico">${icon(iconOf(r))}${r.unlocked ? '' : `<i class="vr-rl-lock">${icon('lock', null, { glow: false })}</i>`}</span>` +
    `<span class="vr-rl-main">${top}${rest}</span>` +
    '</button>'
  );
}

export function createRelics(layer, ctx) {
  const shell = createShell(layer, ctx, { cls: 'vr-sheet vr-relics', label: t('Relikt wählen') });
  const root = shell.root;
  let opts = {};
  let data = normRelics(null);
  let flip = false;

  function render() {
    root.className = 'vr-screen vr-sheet vr-relics';
    const info = data.info.length
      ? `<div class="vr-rl-info">${data.info.map((s) => `<p>${icon('info', null, { glow: false })}<span>${esc(s)}</span></p>`).join('')}</div>`
      : '';
    root.innerHTML = sheetHtml({
      ico: 'sparkle',
      title: t('RELIKTE'),
      accent: ACCENT,
      sub: `<span class="vr-rl-sub">${t('Ein Relikt macht den Run in einer Richtung schwerer und in einer anderen stärker.')}</span>`,
      body: data.rows.map(relicRowHtml).join(''),
      foot: info + backHtml(),
    });
  }

  function show(v, o) {
    opts = o && typeof o === 'object' ? o : {};
    data = normRelics(v);
    const reopen = shell.isOpen();
    const body = reopen ? root.querySelector('.vr-sheet-body') : null;
    const scroll = body ? body.scrollTop : 0;
    render();
    if (reopen) {
      root.classList.add('is-refresh');
      const next = root.querySelector('.vr-sheet-body');
      if (next) next.scrollTop = scroll;
      return;
    }
    shell.enter();
  }

  /** The A/B twins restart the shake without a reflow (menu.js shake). */
  function shake(el) {
    flip = !flip;
    el.classList.remove('shake-a', 'shake-b');
    el.classList.add(flip ? 'shake-a' : 'shake-b');
  }

  function pick(b) {
    const id = b.getAttribute('data-relic') || null;
    const row = data.rows.find((r) => r.id === id);
    if (!row) return;
    if (!row.unlocked) {
      shake(b);
      ctx.sfx('error');
      return;
    }
    ctx.sfx('tap');
    shell.closeWith(opts.onPick, id);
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
    if (b.hasAttribute('data-relic')) pick(b);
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
    hide: () => shell.hide(),
    back: () => (shell.isOpen() ? (close(), true) : false),
    isOpen: shell.isOpen,
    onKey,
  };
}
