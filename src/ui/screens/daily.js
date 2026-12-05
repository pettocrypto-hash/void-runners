// Daily challenge (ARCHITECTURE §14.1/§14.7): the same run for every player on a UTC day. Shows
// the date, the borrowed runner (ship in its colour) and zone, "Neu in 5:12 h", the rules line,
// the reward hint (first finished run today) and today's local board (own best highlighted),
// with a big SPIELEN in the thumb zone next to a square back button.
//
//   ui.showDaily(model /* dailyModel, see models.normDaily */, { onPlay, onClose });
//   ui.updateDaily(model);  ui.hideDaily();       // showDaily while open = update
//
// SPIELEN closes the screen, then calls onPlay(); ZURÜCK / Escape / Backspace → onClose().
// Enter / Space start the daily. With model.endsInMs the countdown ticks every second (real time
// is fine in the UI); otherwise model.endsInText is shown as is.

import { icon } from '../icons.js';
import { esc, fmtCountdown, fmtDay, fmtDur, fmtInt, hexToRgb, now } from '../dom.js';
import { normDaily } from '../models.js';
import { characterColor, characterName, characterTitle, dailyReward, dailyScoring } from '../data.js';
import { accentStyle, backSquareHtml, createShell, sheetHtml } from './shell.js';
import { clearTimer, setEvery } from '../../core/timers.js';
import { t } from '../../core/i18n.js';

const LOOKUPS = { characterName, characterTitle, characterColor, dailyReward };
const RULES = t('Gleiche Welt für alle · Heat 0 · ohne Shop-Boni');

export function createDaily(layer, ctx) {
  const shell = createShell(layer, ctx, { cls: 'vr-sheet vr-dailys', label: t('Daily Challenge'), armMs: 260 });
  const root = shell.root;
  let opts = {};
  let model = null;
  let shownAt = 0;
  let tick = 0;
  let timeNode = null;
  let lastTime = '';
  let sig = '';

  function countdownText() {
    if (model.endsInMs == null) return model.endsInText;
    const left = model.endsInMs - (now() - shownAt);
    return left > 0 ? fmtCountdown(left) : t('jetzt');
  }

  function boardHtml(m) {
    if (!m.board.length) {
      return (
        `<div class="vr-dl-empty">${icon('daily', null, { glow: false })}` +
        `<span><b>${t('Noch kein Versuch heute.')}</b> ${t('Dein erster Run setzt die Marke.')}</span></div>`
      );
    }
    // a local board only holds the player's own attempts: names only once they differ (online)
    const named = new Set(m.board.map((e) => e.name).filter(Boolean)).size > 1;
    let rows =
      `<div class="vr-dl-row is-head${named ? ' has-name' : ''}" aria-hidden="true"><span>#</span>` +
      `${named ? `<span>${t('Name')}</span>` : ''}<span>${t('Punkte')}</span><span>${t('Zeit')}</span><span>${t('Kills')}</span></div>`;
    for (const e of m.board) {
      const tags =
        (e.highlight ? `<i class="vr-dl-tag">${t('BEST')}</i>` : '') + (e.latest && !e.highlight ? `<i class="vr-dl-tag is-last">${t('ZULETZT')}</i>` : '');
      const label = e.extracted
        ? t('Platz {0}: {1} Punkte, {2}, {3} Kills, extrahiert', e.rank, fmtInt(e.score), fmtDur(e.time), fmtInt(e.kills))
        : t('Platz {0}: {1} Punkte, {2}, {3} Kills', e.rank, fmtInt(e.score), fmtDur(e.time), fmtInt(e.kills));
      rows +=
        `<div class="vr-dl-row${e.highlight ? ' is-me' : ''}${named ? ' has-name' : ''}" aria-label="${esc(label)}">` +
        `<span class="vr-dl-rank">${e.rank}</span>` +
        (named ? `<span class="vr-dl-name">${esc(e.name || '–')}</span>` : '') +
        `<span class="vr-dl-score"><b>${fmtInt(e.score)}</b>${tags}</span>` +
        `<span>${fmtDur(e.time)}${e.extracted ? icon('portal', null, { glow: false, cls: 'vr-dl-ex' }) : ''}</span>` +
        `<span>${fmtInt(e.kills)}</span>` +
        '</div>';
    }
    return rows;
  }

  function rewardHtml(m) {
    const r = m.reward;
    if (m.rewardAvailable && r) {
      const parts = [];
      if (r.credits) parts.push(`${icon('credits', null, { glow: false })}<b>+${fmtInt(r.credits)}</b> ${t('Credits')}`);
      if (r.passXp) parts.push(`<b>+${fmtInt(r.passXp)}</b> ${t('Pass-XP')}`);
      return `<div class="vr-dl-reward">${icon('gift', null, { glow: false })}<span><small>${t('Erster Run heute')}</small><span class="vr-dl-rw">${parts.join('<i>·</i>')}</span></span></div>`;
    }
    // 2.1.2: with a limit of attempts „geht immer" would be wrong
    const done = m.tries ? t('Belohnung heute schon erhalten.') : t('Belohnung heute schon erhalten – Bestwert jagen geht immer.');
    return `<div class="vr-dl-reward is-done">${icon('check', null, { glow: false })}<span>${done}</span></div>`;
  }

  /**
   * How points are made: the compact config table ("Kill 2 · Sekunde 15 …"), else the meta
   * layer's wording (model.rules, prefixed with the label where the text does not name it).
   */
  function scoringHtml(m) {
    const table = dailyScoring();
    const items = table.length
      ? table.map(([label, n]) => `${esc(label)}&nbsp;${fmtInt(n)}`)
      : m.rules.map((r) => esc(r.label && !r.text.includes(r.label) ? `${r.label}: ${r.text}` : r.text));
    if (!items.length) return '';
    return `<p class="vr-dl-score-rules"><b>${t('Punkte')}:</b> ${items.map((s) => `<span>${s}</span>`).join(' · ')}</p>`;
  }

  /** What is lent today (the runner if not owned, the zone if not unlocked). */
  function lentText(m) {
    const c = m.character.borrowed;
    const z = m.zone.borrowed;
    if (c === null && z === null) return t('Geliehen – auch ohne Kauf');
    if (c && z) return t('Runner und Zone geliehen – auch ohne Kauf');
    if (c) return t('Runner geliehen – auch ohne Kauf');
    if (z) return t('Zone geliehen – auch ohne Freischaltung');
    return '';
  }

  function bodyHtml(m) {
    const c = m.character;
    const z = m.zone;
    const best = m.best > 0 ? `<span class="vr-dl-best">${icon('trophy', null, { glow: false })}${t('Bestwert')} <b>${fmtInt(m.best)}</b></span>` : '';
    return (
      `<section class="vr-dl-hero" style="--c:${c.color};--c-rgb:${hexToRgb(c.color)};--z:${z.pal.accent};--z-rgb:${hexToRgb(z.pal.accent)};--z2:${z.pal.accent2}">` +
      `<div class="vr-dl-ship" aria-hidden="true"><span class="vr-dl-halo"></span>${icon('ship', c.color)}</div>` +
      '<div class="vr-dl-info">' +
      `<small class="vr-dl-kicker">${t('Heute für alle')}</small>` +
      `<div class="vr-dl-char"><b>${esc(c.name)}</b>${c.title ? `<small>${esc(c.title)}</small>` : ''}</div>` +
      `<div class="vr-dl-zone"><span>${t('ZONE {0}', z.index + 1)}</span>${esc(z.name)}</div>` +
      (lentText(m) ? `<div class="vr-dl-lent">${esc(lentText(m))}</div>` : '') +
      '</div>' +
      '</section>' +
      '<div class="vr-dl-strip">' +
      `<span class="vr-dl-time">${icon('clock', null, { glow: false })}<span>${t('Neu in')} <b class="vr-dl-left"></b></span></span>` +
      best +
      '</div>' +
      `<p class="vr-dl-rules">${icon('info', null, { glow: false })}<span>${esc(RULES)}</span></p>` +
      // 2.1.2: three attempts a day
      (m.tries && m.tries.text ? `<p class="vr-dl-rules vr-dl-tries">${icon('restart', null, { glow: false })}<span><b>${esc(m.tries.text)}</b></span></p>` : '') +
      rewardHtml(m) +
      `<section class="vr-dl-board" aria-label="${esc(t('Bestenliste heute'))}">` +
      `<div class="vr-dl-board-head"><span>${icon('trophy', null, { glow: false })}${t('Bestenliste heute')}</span><small>${m.board.length ? `${m.board.length} ${m.board.length === 1 ? t('Versuch') : t('Versuche')}` : ''}</small></div>` +
      `<div class="vr-dl-rows">${boardHtml(m)}</div>` +
      '</section>' +
      scoringHtml(m)
    );
  }

  /** 2.1.2: every attempt of today is used. */
  function noTries(m) {
    return !!(m && m.tries && m.tries.left <= 0);
  }

  function sigOf(m) {
    return JSON.stringify([m.day, m.title, m.character, m.zone.index, m.zone.name, m.zone.borrowed, m.endsInText, m.board, m.best, m.rewardAvailable, m.reward, m.rules, m.tries]);
  }

  function render() {
    const m = model;
    const date = fmtDay(m.day);
    root.className = 'vr-screen vr-sheet vr-dailys';
    root.innerHTML = sheetHtml({
      ico: 'daily',
      title: t('DAILY'),
      accent: accentStyle('#ff9f1c', '255, 159, 28'),
      chip: date ? `<span class="vr-sheet-chip">${icon('daily', null, { glow: false })}${esc(date)}</span>` : '',
      body: bodyHtml(m),
      foot:
        backSquareHtml() +
        (noTries(m)
          ? `<button type="button" class="vr-btn vr-btn-primary vr-btn-huge vr-btn-play" data-act="play" disabled>${icon('clock')}<span>${t('MORGEN WIEDER')}</span></button>`
          : `<button type="button" class="vr-btn vr-btn-primary vr-btn-huge vr-btn-play" data-act="play">${icon('play')}<span>${t('SPIELEN')}</span></button>`),
    });
    const left = root.querySelector('.vr-dl-left');
    timeNode = left.appendChild(document.createTextNode(''));
    lastTime = '';
    writeTime();
  }

  function writeTime() {
    if (!timeNode) return;
    const text = countdownText() || '–';
    if (text !== lastTime) {
      lastTime = text;
      timeNode.data = text;
    }
  }

  function startTick() {
    clearTimer(tick);
    tick = model.endsInMs != null ? setEvery(writeTime, 1000) : 0;
  }

  function show(m, o) {
    if (shell.isOpen()) {
      if (o && typeof o === 'object') opts = o;
      update(m);
      return;
    }
    opts = o && typeof o === 'object' ? o : {};
    model = normDaily(m, LOOKUPS);
    sig = sigOf(model);
    shownAt = now();
    render();
    shell.enter();
    startTick();
  }

  function update(m) {
    if (!shell.isOpen()) return;
    const next = normDaily(m, LOOKUPS);
    const s = sigOf(next);
    model = next;
    shownAt = now();
    if (s !== sig) {
      sig = s;
      const body = root.querySelector('.vr-sheet-body');
      const scroll = body ? body.scrollTop : 0;
      render();
      const nb = root.querySelector('.vr-sheet-body');
      if (nb) nb.scrollTop = scroll;
    } else writeTime();
    startTick();
  }

  function hide() {
    clearTimer(tick);
    tick = 0;
    timeNode = null;
    shell.hide();
  }

  function play() {
    if (!shell.armed() || noTries(model)) return;
    const cb = opts.onPlay;
    clearTimer(tick);
    ctx.sfx('start');
    shell.closeWith(cb);
  }

  function close() {
    if (!shell.isOpen()) return;
    clearTimer(tick);
    ctx.sfx('close');
    shell.closeWith(opts.onClose);
  }

  root.addEventListener('click', (e) => {
    if (!shell.armed()) return;
    const b = e.target.closest('button');
    if (!b || !root.contains(b)) return;
    const act = b.getAttribute('data-act');
    if (act === 'play') play();
    else if (act === 'close') close();
  });

  function onKey(e) {
    if (!shell.isOpen()) return false;
    if (e.key === 'Escape' || e.key === 'Backspace') {
      if (!e.repeat) close();
      return true;
    }
    if (e.key === 'Enter' || e.key === ' ' || e.code === 'Space') {
      if (e.target && e.target.closest && e.target.closest('button') && root.contains(e.target)) return false;
      if (!e.repeat) play();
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
