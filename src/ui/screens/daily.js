// Daily challenge (ARCHITECTURE §14.1/§14.7): the same run for every player on a UTC day. Shows
// the date, the borrowed runner (ship in its colour) and zone, "Neu in 5:12 h", the rules line,
// the reward hint (first finished run today) and today's local board (own best highlighted),
// with a big SPIELEN in the thumb zone next to a square back button.
//
//   ui.showDaily(model /* dailyModel, see models.normDaily */, { onPlay, onClose, onPlayWeekly?, onTab?, tab? });
//   ui.updateDaily(model);  ui.hideDaily();       // showDaily while open = update
//
// SPIELEN closes the screen, then calls onPlay(); ZURÜCK / Escape / Backspace → onClose().
// Enter / Space start the daily. With model.endsInMs the countdown ticks every second (real time
// is fine in the UI); otherwise model.endsInText is shown as is.
//
// 2.2 C weekly challenge (PLAN-2.2.md §3 C): model.weekly (views.weeklyModel, models.normWeekly) together with
// opts.onPlayWeekly adds the tabs DAILY and WOCHE under the title. WOCHE shows the week's runner and zone, its
// mutators (icon and colour), the time left, the three tiers (goal, reward, a check mark once paid this week), the
// own best and the week's local board, and the rules line. SPIELEN / Enter play the open tab: onPlay() or
// onPlayWeekly(). A tab tap (or ← / →) switches without a callback to main.js except opts.onTab(id) ('daily' |
// 'weekly'). The window opens on opts.tab, else on WOCHE when the daily is played and the week is not, else on
// DAILY. Without model.weekly (or without onPlayWeekly) the window is the daily alone, exactly as before 2.2.

import { icon } from '../icons.js';
import { esc, fmtCountdown, fmtDay, fmtDur, fmtInt, hexToRgb, now } from '../dom.js';
import { normDaily, normWeekly } from '../models.js';
import { characterColor, characterName, characterTitle, dailyReward, dailyScoring } from '../data.js';
import { accentStyle, backSquareHtml, createShell, sheetHtml } from './shell.js';
import { clearTimer, setEvery } from '../../core/timers.js';
import { t } from '../../core/i18n.js';

const LOOKUPS = { characterName, characterTitle, characterColor, dailyReward };
const RULES = t('Gleiche Welt für alle · Heat 0 · ohne Shop-Boni');
// 2.2 C: the week's accent – the neon pink of the zone bosses, apart from the daily's orange
const WEEK_ACCENT = accentStyle('#ff3df2', '255, 61, 242');

export function createDaily(layer, ctx) {
  const shell = createShell(layer, ctx, { cls: 'vr-sheet vr-dailys', label: t('Daily Challenge'), armMs: 260 });
  const root = shell.root;
  let opts = {};
  let model = null;
  let weekly = null; // 2.2 C: models.normWeekly(model.weekly) – null: the daily alone
  let tab = 'daily'; // 2.2 C: the open tab ('daily' | 'weekly')
  let shownAt = 0;
  let tick = 0;
  let timeNode = null;
  let lastTime = '';
  let sig = '';

  /** 2.2 C: the tabs show only with a week and its play handler (like the menu's hub tiles need theirs). */
  const hasWeek = () => !!weekly && typeof opts.onPlayWeekly === 'function';
  const onWeek = () => tab === 'weekly' && hasWeek();
  /** The model of the open tab: its countdown, its SPIELEN. */
  const cur = () => (onWeek() ? weekly : model);

  function countdownText() {
    const m = cur();
    if (m.endsInMs == null) return m.endsInText;
    const left = m.endsInMs - (now() - shownAt);
    return left > 0 ? fmtCountdown(left) : t('jetzt');
  }

  function boardHtml(m, empty = t('Noch kein Versuch heute.')) {
    if (!m.board.length) {
      return (
        `<div class="vr-dl-empty">${icon('daily', null, { glow: false })}` +
        `<span><b>${empty}</b> ${t('Dein erster Run setzt die Marke.')}</span></div>`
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

  /** The runner card: the ship in its colour, the kicker, name, title, zone and what is lent. */
  function heroHtml(m, kicker) {
    const c = m.character;
    const z = m.zone;
    return (
      `<section class="vr-dl-hero" style="--c:${c.color};--c-rgb:${hexToRgb(c.color)};--z:${z.pal.accent};--z-rgb:${hexToRgb(z.pal.accent)};--z2:${z.pal.accent2}">` +
      `<div class="vr-dl-ship" aria-hidden="true"><span class="vr-dl-halo"></span>${icon('ship', c.color)}</div>` +
      '<div class="vr-dl-info">' +
      `<small class="vr-dl-kicker">${kicker}</small>` +
      `<div class="vr-dl-char"><b>${esc(c.name)}</b>${c.title ? `<small>${esc(c.title)}</small>` : ''}</div>` +
      `<div class="vr-dl-zone"><span>${t('ZONE {0}', z.index + 1)}</span>${esc(z.name)}</div>` +
      (lentText(m) ? `<div class="vr-dl-lent">${esc(lentText(m))}</div>` : '') +
      '</div>' +
      '</section>'
    );
  }

  function bodyHtml(m) {
    const best = m.best > 0 ? `<span class="vr-dl-best">${icon('trophy', null, { glow: false })}${t('Bestwert')} <b>${fmtInt(m.best)}</b></span>` : '';
    return (
      heroHtml(m, t('Heute für alle')) +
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

  // --- 2.2 C: the WOCHE tab ------------------------------------------------------------------

  /** The week's mutators: icon and colour, name and what it does. */
  function mutatorsHtml(w) {
    if (!w.mutators.length) return '';
    return (
      `<ul class="vr-wk-muts" aria-label="${esc(t('Mutatoren der Woche'))}">` +
      w.mutators
        .map(
          (x) =>
            `<li class="vr-wk-mut" data-mutator="${esc(x.id)}" style="--m:${x.color};--m-rgb:${hexToRgb(x.color)}">${icon(x.icon, null, { glow: false })}` +
            `<span><b>${esc(x.name)}</b>${x.desc ? `<small>${esc(x.desc)}</small>` : ''}</span></li>`,
        )
        .join('') +
      '</ul>'
    );
  }

  /** The three tiers: goal, reward, a check mark once paid this week. */
  function tiersHtml(w) {
    if (!w.tiers.length) return '';
    const rows = w.tiers
      .map((x) => {
        const name = t('Stufe {tier}').replace('{tier}', x.tier);
        const label = [name, x.goalText, x.rewardText, x.done ? t('erreicht') : ''].filter(Boolean).join(', ');
        return (
          `<li class="vr-wk-tier${x.done ? ' is-done' : ''}" data-tier="${x.tier}" aria-label="${esc(label)}">` +
          `<span class="vr-wk-n" aria-hidden="true">${x.done ? icon('check', null, { glow: false }) : `<b>${x.tier}</b>`}</span>` +
          `<span class="vr-wk-goal"><small>${esc(name)}</small>${esc(x.goalText)}</span>` +
          (x.rewardText ? `<b class="vr-wk-rw">${esc(x.rewardText)}</b>` : '') +
          '</li>'
        );
      })
      .join('');
    return (
      `<section class="vr-wk-tiers" aria-label="${esc(t('Stufen der Woche'))}">` +
      `<div class="vr-dl-board-head"><span>${icon('medal', null, { glow: false })}${t('Stufen der Woche')}</span><small>${esc(t('Stufe {0} von {1}', w.tier, w.tiers.length))}</small></div>` +
      `<ol class="vr-wk-list">${rows}</ol>` +
      `<p class="vr-wk-once">${t('Jede Stufe zahlt einmal pro Woche.')}</p>` +
      '</section>'
    );
  }

  function weeklyBodyHtml(w) {
    const best = w.best > 0 ? `<span class="vr-dl-best">${icon('trophy', null, { glow: false })}${t('Bestwert')} <b>${fmtInt(w.best)}</b></span>` : '';
    return (
      heroHtml(w, t('Diese Woche für alle')) +
      mutatorsHtml(w) +
      '<div class="vr-dl-strip">' +
      `<span class="vr-dl-time">${icon('clock', null, { glow: false })}<span>${t('Neu in')} <b class="vr-dl-left"></b></span></span>` +
      best +
      '</div>' +
      `<p class="vr-dl-rules">${icon('info', null, { glow: false })}<span>${esc(w.rulesText || RULES)}</span></p>` +
      tiersHtml(w) +
      `<section class="vr-dl-board" aria-label="${esc(t('Bestenliste der Woche'))}">` +
      `<div class="vr-dl-board-head"><span>${icon('trophy', null, { glow: false })}${t('Bestenliste der Woche')}</span><small>${w.board.length ? `${w.board.length} ${w.board.length === 1 ? t('Versuch') : t('Versuche')}` : ''}</small></div>` +
      `<div class="vr-dl-rows">${boardHtml(w, t('Noch kein Versuch diese Woche.'))}</div>` +
      '</section>' +
      scoringHtml(w)
    );
  }

  /** DAILY | WOCHE under the title; a dot on a tab whose challenge is still unplayed. */
  function tabsHtml() {
    const dot = '<i class="vr-dl-tab-dot" aria-hidden="true"></i>';
    const one = (id, ico, label, open) =>
      `<button type="button" role="tab" class="vr-dl-tab${tab === id ? ' is-on' : ''}" data-tab="${id}" aria-selected="${tab === id}">` +
      `${icon(ico, null, { glow: false })}<span>${label}</span>${open ? dot : ''}</button>`;
    return (
      '<div class="vr-dl-tabs" role="tablist">' +
      one('daily', 'daily', t('DAILY'), !model.played && !noTries(model)) +
      one('weekly', 'medal', t('WOCHE'), !weekly.played) +
      '</div>'
    );
  }

  /** 2.1.2: every attempt of today is used. */
  function noTries(m) {
    return !!(m && m.tries && m.tries.left <= 0);
  }

  function sigOf(m, w) {
    const base = JSON.stringify([m.day, m.title, m.character, m.zone.index, m.zone.name, m.zone.borrowed, m.endsInText, m.board, m.best, m.rewardAvailable, m.reward, m.rules, m.tries]);
    // 2.2 C: without a week the signature is the one of 2.1
    if (!w || !hasWeek()) return base;
    return base + JSON.stringify([w.week, w.title, w.character, w.zone.index, w.zone.name, w.zone.borrowed, w.endsInText, w.board, w.best, w.mutators, w.tiers, w.tier, w.played, w.rulesText]);
  }

  function render() {
    const m = model;
    if (!hasWeek()) tab = 'daily';
    if (onWeek()) {
      const w = weekly;
      root.className = 'vr-screen vr-sheet vr-dailys has-week is-week';
      root.innerHTML = sheetHtml({
        ico: 'medal', // 'calendar' is the daily's icon (icons.js alias); the medal of the tiers and of Wochenheld
        title: w.title,
        accent: WEEK_ACCENT,
        chip: w.tiers.length
          ? `<span class="vr-sheet-chip${w.tier >= w.tiers.length ? ' is-done' : ''}" aria-label="${esc(t('Stufe {0} von {1}', w.tier, w.tiers.length))}">${icon('check', null, { glow: false })}${w.tier}/${w.tiers.length}</span>`
          : '',
        sub: tabsHtml(),
        body: weeklyBodyHtml(w),
        foot:
          backSquareHtml() +
          `<button type="button" class="vr-btn vr-btn-primary vr-btn-huge vr-btn-play" data-act="play">${icon('play')}<span>${t('SPIELEN')}</span></button>`,
      });
    } else {
      const date = fmtDay(m.day);
      root.className = 'vr-screen vr-sheet vr-dailys' + (hasWeek() ? ' has-week' : '');
      root.innerHTML = sheetHtml({
        ico: 'daily',
        title: t('DAILY'),
        accent: accentStyle('#ff9f1c', '255, 159, 28'),
        chip: date ? `<span class="vr-sheet-chip">${icon('daily', null, { glow: false })}${esc(date)}</span>` : '',
        sub: hasWeek() ? tabsHtml() : '',
        body: bodyHtml(m),
        foot:
          backSquareHtml() +
          (noTries(m)
            ? `<button type="button" class="vr-btn vr-btn-primary vr-btn-huge vr-btn-play" data-act="play" disabled>${icon('clock')}<span>${t('MORGEN WIEDER')}</span></button>`
            : `<button type="button" class="vr-btn vr-btn-primary vr-btn-huge vr-btn-play" data-act="play">${icon('play')}<span>${t('SPIELEN')}</span></button>`),
      });
    }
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
    tick = cur().endsInMs != null ? setEvery(writeTime, 1000) : 0;
  }

  /** 2.2 C: the tab to open with – opts.tab, else WOCHE while only the week is still unplayed. */
  function firstTab(o) {
    if (!hasWeek()) return 'daily';
    if (o && (o.tab === 'daily' || o.tab === 'weekly')) return o.tab;
    return (model.played || noTries(model)) && !weekly.played ? 'weekly' : 'daily';
  }

  function show(m, o) {
    if (shell.isOpen()) {
      if (o && typeof o === 'object') opts = o;
      update(m);
      return;
    }
    opts = o && typeof o === 'object' ? o : {};
    model = normDaily(m, LOOKUPS);
    weekly = normWeekly(m && m.weekly, LOOKUPS);
    tab = firstTab(opts);
    sig = sigOf(model, weekly) + tab;
    shownAt = now();
    render();
    shell.enter();
    startTick();
  }

  function update(m) {
    if (!shell.isOpen()) return;
    const next = normDaily(m, LOOKUPS);
    const nextWeek = normWeekly(m && m.weekly, LOOKUPS);
    model = next;
    weekly = nextWeek;
    if (!hasWeek()) tab = 'daily'; // the week went away (the server's api, a new week without a plan row)
    const s = sigOf(next, nextWeek) + tab;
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

  /** 2.2 C: switch to the tab `id` (a tap or ← / →): its own body from the top, its own countdown. */
  function setTab(id) {
    if (!hasWeek() || (id !== 'daily' && id !== 'weekly')) return;
    ctx.sfx('toggle');
    if (id === tab) return;
    tab = id;
    sig = sigOf(model, weekly) + tab;
    render();
    startTick();
    if (typeof opts.onTab === 'function') opts.onTab(id);
  }

  function play() {
    if (!shell.armed()) return;
    // 2.2 C: the open tab decides what SPIELEN starts
    if (onWeek()) {
      const cb = opts.onPlayWeekly;
      clearTimer(tick);
      ctx.sfx('start');
      shell.closeWith(cb);
      return;
    }
    if (noTries(model)) return;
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
    else if (b.hasAttribute('data-tab')) setTab(b.getAttribute('data-tab'));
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
    // 2.2 C: ← / → switch the tabs (only while there are two)
    if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && hasWeek()) {
      if (!e.repeat && shell.armed()) setTab(e.key === 'ArrowLeft' ? 'daily' : 'weekly');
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
