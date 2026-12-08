// Achievements "ERFOLGE" (ARCHITECTURE §14.1/§14.7): a list with progress bars, reward and the
// unlocked state. Sorted to motivate: open ones first, closest to done on top; unlocked ones
// follow in their config order (dimmed gold, "ERHALTEN").
//
//   ui.showAchievements(list /* achievementsView */, { onClose });  ui.hideAchievements();
//
// Rewards are credited on unlock (meta/achievements.checkAchievements); the list only shows them.

import { hasIcon, icon } from '../icons.js';
import { esc, fmtBig, fmtDur, fmtInt } from '../dom.js';
import { normAchievements } from '../models.js';
import { achievementStat, skinInfo } from '../data.js';
import { accentStyle, backHtml, createShell, sheetHtml } from './shell.js';
import { NUM, t } from '../../core/i18n.js';

const ACCENT = accentStyle('#ffd23f', '255, 210, 63');
// the percent sign of the language, kept on one line with its number ('&nbsp;%' German, '%' English)
const PCT = NUM.pct.replace(' ', '&nbsp;');

/** "+500" credits chip, "Skin: Veteran", a title … from the reward (rewardText wins). */
export function rewardChips(reward, rewardText) {
  // 2.2 relics: a reward that is only a title (the five relic achievements) gets the title chip – a medal, not the gift
  const titleOnly = !!(reward && reward.title && !reward.credits && !reward.passXp && !reward.skin);
  if (rewardText) {
    return `<span class="vr-rw-chip${titleOnly ? ' is-title' : ''}">${icon(titleOnly ? 'medal' : 'gift', null, { glow: false })}${esc(rewardText)}</span>`;
  }
  if (!reward) return '';
  let s = '';
  if (reward.credits) s += `<span class="vr-rw-chip is-cr">${icon('credits', null, { glow: false })}+${fmtInt(reward.credits)}</span>`;
  if (reward.passXp) s += `<span class="vr-rw-chip is-xp">+${fmtInt(reward.passXp)} XP</span>`;
  if (reward.skin) {
    const sk = skinInfo(reward.skin);
    const c = (sk && sk.color) || '#ffd23f';
    s += `<span class="vr-rw-chip is-skin" style="--s:${c}">${icon('ship', c, { glow: false })}${esc(sk ? sk.name : reward.skin)}</span>`;
  }
  if (reward.title) s += `<span class="vr-rw-chip is-title">${icon('medal', null, { glow: false })}${esc(reward.title)}</span>`;
  return s;
}

function sortList(list) {
  const open = list.filter((a) => !a.unlocked).sort((a, b) => b.pct - a.pct || a.index - b.index);
  const done = list.filter((a) => a.unlocked).sort((a, b) => a.index - b.index);
  return open.concat(done);
}

function rowHtml(a, i) {
  // survival times read as m:ss ("6:31 / 8:00"), everything else as German numbers
  const fmt = achievementStat(a.id) === 'bestTime' ? fmtDur : fmtBig;
  const prog = a.progressText
    ? esc(a.progressText)
    : a.target > 0
      ? `${fmt(Math.min(a.progress, a.target))} / ${fmt(a.target)}`
      : a.unlocked
        ? ''
        : `${Math.round(a.pct * 100)}${PCT}`;
  return (
    `<div class="vr-ac${a.unlocked ? ' is-done' : ''}" style="--v:${Math.round(a.pct * 1000) / 1000};--i:${i}" data-id="${esc(a.id)}">` +
    `<span class="vr-ac-ico">${icon(a.icon && hasIcon(a.icon) ? a.icon : a.unlocked ? 'trophy' : 'medal')}${a.unlocked ? `<i class="vr-ac-check">${icon('check', null, { glow: false })}</i>` : ''}</span>` +
    '<div class="vr-ac-main">' +
    `<div class="vr-ac-top"><b class="vr-ac-name">${esc(a.name)}</b><span class="vr-ac-rw">${rewardChips(a.reward, a.rewardText)}</span></div>` +
    (a.desc ? `<div class="vr-ac-desc">${esc(a.desc)}</div>` : '') +
    (a.unlocked
      ? `<div class="vr-ac-state">${icon('check', null, { glow: false })}${t('ERHALTEN')}</div>`
      : `<div class="vr-ac-prog"><span class="vr-ac-bar" aria-hidden="true"><i></i></span><small>${prog}</small></div>`) +
    '</div>' +
    '</div>'
  );
}

export function createAchievements(layer, ctx) {
  const shell = createShell(layer, ctx, { cls: 'vr-sheet vr-achieve', label: t('Erfolge') });
  const root = shell.root;
  let opts = {};

  function render(list) {
    const done = list.filter((a) => a.unlocked).length;
    const total = list.length;
    const pct = total ? done / total : 0;
    root.className = 'vr-screen vr-sheet vr-achieve';
    root.innerHTML = sheetHtml({
      ico: 'trophy',
      title: t('ERFOLGE'),
      accent: ACCENT,
      chip: `<span class="vr-sheet-chip${total && done === total ? ' is-done' : ''}">${icon('trophy', null, { glow: false })}${done}/${total}</span>`,
      sub:
        `<span class="vr-cb-sum"><span class="vr-cb-bar is-gold" aria-hidden="true"><i style="--v:${Math.round(pct * 1000) / 1000}"></i></span>` +
        `<span>${t('{0} von {1} freigeschaltet', done, total)}</span></span>`,
      body: total ? sortList(list).map(rowHtml).join('') : `<div class="vr-shop-empty">${t('Noch keine Erfolge.')}</div>`,
      foot: backHtml(),
    });
  }

  function show(list, o) {
    opts = o && typeof o === 'object' ? o : {};
    const items = normAchievements(list);
    if (shell.isOpen()) {
      const body = root.querySelector('.vr-sheet-body');
      const scroll = body ? body.scrollTop : 0;
      render(items);
      root.classList.add('is-refresh');
      const nb = root.querySelector('.vr-sheet-body');
      if (nb) nb.scrollTop = scroll;
      return;
    }
    render(items);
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
    if (b.getAttribute('data-act') === 'close') close();
    else ctx.sfx('tap');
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
