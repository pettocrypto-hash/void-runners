// Global leaderboard "RANGLISTE" (PLAN-LEADERBOARD.md §3): the registration on first open (public
// name with a live check 400 ms after typing, BESTÄTIGEN, the short player code) and the list
// (tabs ALLZEIT / DAILY HEUTE, top 100 with gold, silver and bronze for 1–3, runner colour and zone
// per row, AKTUALISIEREN, the player's own row pinned at the bottom – also outside the top 100).
// Nothing goes to the server before the player acts (privacy policy §8): the suggestion (made from
// the local name) gets the shared rules only – BESTÄTIGEN takes it as it is (the server decides) –
// and the live check starts with the first edit.
//
//   ui.showRanking(model, { onClose, onCheckName(name) → Promise<{ available, reason, error }>,
//                           onRegister(name) → Promise<{ ok, error, reason, retryAfter }>, onBoard(id), onRefresh() });
//   ui.hideRanking();   a re-sent showRanking while open patches the screen (keeps the input focus)
//
// model = { view: 'register' | 'list', suggestion, lost (the server no longer knows the device's
//           account: a note), board, boards: [{ id, label }], loading, error,
//           entries: [{ rank, name, score, characterId, zoneIndex }], me: { name, rank, best, gapUp,
//           total, error? (the rank could not be read: its reason instead of a rank) } | null, code, pending,
//           demo (the web demo's test purchases keep this profile's runs off the board – both views say so) }
// Never waits for the network itself: main.js answers the callbacks (src/services/online-board.js).
// 2.2 C: a third board in model.boards (the week, id 'weekly-YYYY-MM-DD', label WOCHE) adds a third tab – the tabs
// share the row in thirds then; a board's note gets the check mark of a fair board for the daily and the week.
// entries[i].relic (optional, from the server's v2 rows: a relic id, or { id, name, icon, color }) → a small relic
// mark in the row's sub line, named from CONFIG.relics. model.error 'plan' (the server plays another weekly plan
// than this app) says so instead of „not reachable".
// 2.2 A DER ABGRUND (A2-SCHNITTSTELLE.md §4): a fourth board ('abyss', ABGRUND – after the unlock, at api 2) → four tabs
// in quarters (is-4); its note gets the info symbol (not a fair board). On that board entries[i].abyss and me.abyss
// ({ depth, time, frame }, main.js from the score; models.normAbyssRow) replace the points: „Tiefe 14 · 31:20" in the
// frame of that depth, no zone (always zone 4's ground), and the own line „Platz 3 von 120 · Tiefe 14 · 31:20". A row
// whose depth the app cannot read is left out (never a raw score or „undefined").
import { icon } from '../icons.js';
import { esc, fmtInt } from '../dom.js';
import { characterColor, characterName, getConfig, zoneName } from '../data.js';
import { normAbyssRow, normRelicMark, relicId } from '../models.js';
import { checkName, NAME_MAX } from '../../meta/ranking.js';
import { clearTimer, setTimer } from '../../core/timers.js';
import { accentStyle, backHtml, backSquareHtml, createShell, sheetHtml } from './shell.js';
import { t } from '../../core/i18n.js';

const ACCENT = accentStyle('#3ef6ff', '62, 246, 255');
const CHECK_MS = 400;
const REASON = {
  short: t('Mindestens 3 Zeichen'),
  long: t('Höchstens 16 Zeichen'),
  chars: t('Nur A–Z, a–z, 0–9 und _'),
  blocked: t('Dieser Name ist nicht erlaubt'),
  taken: t('Name ist schon vergeben'),
};
const ERROR = {
  network: t('Keine Verbindung – Prüfung später'),
  timeout: t('Server antwortet nicht – später nochmal'),
  rate: t('Zu viele Versuche – kurz warten'),
  off: t('Rangliste ist gerade nicht verfügbar'),
  // 2.2 C: the server's weekly plan differs from this app's (an older or newer build) – its list would be another week
  plan: t('Der Server spielt diese Woche einen anderen Plan – nach einem Update passt es wieder.'),
};
const errText = (e) => ERROR[e] || (e ? t('Gerade nicht erreichbar – später nochmal') : '');
// 2.0 review: why a web demo profile with test-purchase advantages never appears (main.js queueOnline)
const demoText = () => t('Vorteile aus Testkäufen der Demo: Deine Runs zählen nicht für die Online-Rangliste.');

function medal(rank) {
  return rank === 1 ? ' is-gold' : rank === 2 ? ' is-silver' : rank === 3 ? ' is-bronze' : '';
}

/**
 * 2.2 C: the relic a row's run wore (the server's v2 rows carry it: an id, or a mark { id, name, icon, color }) →
 * a normalized mark, named and coloured from CONFIG.relics where the id is known; null without one.
 */
export function rowRelic(v) {
  const id = relicId(typeof v === 'string' ? v : v && typeof v === 'object' ? v.id : null);
  if (!id || id === 'order') return null; // CONFIG.relics.order is the list, never a relic
  const cfg = getConfig();
  const r = cfg && cfg.relics && Object.prototype.hasOwnProperty.call(cfg.relics, id) ? cfg.relics[id] : null;
  const given = v && typeof v === 'object' ? v : {};
  return normRelicMark({ id, name: given.name || (r && r.name), icon: given.icon || (r && r.icon), color: given.color || (r && r.color) });
}

/** 2.2 C: the small relic mark of a row ('' without one). */
function relicTagHtml(e) {
  const r = rowRelic(e.relic);
  if (!r) return '';
  return (
    ` · <i class="vr-rk-relic" style="--r:${r.color}" title="${esc(t('Relikt: {0}', r.name))}">${icon(r.icon, null, { glow: false })}` +
    `<span>${esc(r.name)}</span></i>`
  );
}

function rowHtml(e, mine) {
  const c = characterColor(e.characterId) || '#3ef6ff';
  return (
    `<li class="vr-rk-row${medal(e.rank)}${mine ? ' is-me' : ''}" style="--c:${c}">` +
    `<span class="vr-rk-rank">${e.rank <= 3 ? icon('crown', null, { glow: false }) : ''}<b>${fmtInt(e.rank)}</b></span>` +
    `<span class="vr-rk-name"><b>${esc(e.name)}</b><small><i class="vr-rk-dot" aria-hidden="true"></i>${esc(characterName(e.characterId) || '')} · ${esc(zoneName(e.zoneIndex) || '')}${relicTagHtml(e)}</small></span>` +
    `<span class="vr-rk-score">${fmtInt(e.score)}</span></li>`
  );
}

const ABYSS_BOARD = 'abyss'; // 2.2 A: the ABGRUND board's id (main.js rankingBoards)

/** 2.2 A: 'Tiefe 14 · 31:20' of a normalized abyss part (models.normAbyssRow). */
const depthText = (a) => t('Tiefe {0} · {1}', fmtInt(a.depth), a.timeText);

/**
 * 2.2 A: a row of the ABGRUND board – the depth and its time in the frame of that depth instead of the points, the
 * runner without a zone. '' for a row without a readable depth (entries[i].abyss missing or broken): it is left out.
 */
export function abyssRowHtml(e, mine) {
  const a = e && typeof e === 'object' ? normAbyssRow(e.abyss) : null;
  if (!a) return '';
  const rank = Number.isInteger(e.rank) && e.rank >= 1 ? e.rank : 0; // a rank the app cannot read: „–“
  const c = characterColor(e.characterId) || '#3ef6ff';
  return (
    `<li class="vr-rk-row is-abyss${medal(rank)}${mine ? ' is-me' : ''}" style="--c:${c}">` +
    `<span class="vr-rk-rank">${rank >= 1 && rank <= 3 ? icon('crown', null, { glow: false }) : ''}<b>${rank ? fmtInt(rank) : '–'}</b></span>` +
    `<span class="vr-rk-name"><b>${esc(typeof e.name === 'string' ? e.name : '')}</b><small><i class="vr-rk-dot" aria-hidden="true"></i>${esc(characterName(e.characterId) || '')}</small></span>` +
    `<span class="vr-rk-depth${a.frame ? ' fr-' + a.frame : ''}">${esc(depthText(a))}</span></li>`
  );
}

export function createRanking(layer, ctx) {
  const shell = createShell(layer, ctx, { cls: 'vr-sheet vr-rank', label: t('Rangliste') });
  const root = shell.root;
  let opts = {};
  let model = {};
  let checkTimer = 0;
  let checkSeq = 0;
  let checked = { name: '', available: null };
  let registering = false;
  let pristine = null; // the suggestion while the player has not edited it (no live check for it)

  function registerHtml(m) {
    const name = typeof m.suggestion === 'string' ? m.suggestion : '';
    return sheetHtml({
      ico: 'podium',
      title: t('RANGLISTE'),
      accent: ACCENT,
      sub: t('Weltweite Bestenliste – wähle deinen öffentlichen Namen.'),
      body:
        '<div class="vr-rk-reg">' +
        `<div class="vr-rk-logo">${icon('podium')}</div>` +
        (m.lost ? `<p class="vr-rk-hint">${t('Dein Online-Profil gibt es auf dem Server nicht mehr. Wähle einen Namen – deine wartenden Ergebnisse kommen dann ins neue Profil.')}</p>` : '') +
        (m.demo ? `<p class="vr-rk-hint">${esc(demoText())}</p>` : '') +
        `<label class="vr-rk-label" for="vr-rk-name">${t('Spielername')}</label>` +
        `<input id="vr-rk-name" class="vr-name-in vr-rk-in" type="text" value="${esc(name)}" maxlength="${NAME_MAX}" autocomplete="off" autocapitalize="off" spellcheck="false" inputmode="text" enterkeyhint="done">` +
        '<div class="vr-rk-check" role="status" aria-live="polite"></div>' +
        `<p class="vr-rk-hint">${t('3–16 Zeichen: A–Z, a–z, 0–9 und _. Groß- und Kleinschreibung zählt als derselbe Name.')}</p>` +
        `<p class="vr-rk-hint is-small">${t('Gespeichert werden dein Name, eine zufällige Spieler-ID und deine Ergebnisse – kein Konto, keine E-Mail. Löschen kannst du alles in den Einstellungen.')}</p>` +
        '</div>',
      foot: backSquareHtml() + `<button type="button" class="vr-btn vr-btn-primary vr-btn-huge vr-rk-ok" data-act="register" disabled>${icon('check')}<span>${t('BESTÄTIGEN')}</span></button>`,
    });
  }

  function listBody(m) {
    if (m.loading && !(m.entries && m.entries.length)) return `<div class="vr-rk-load" role="status"><i class="vr-rk-spin" aria-hidden="true"></i><span>${t('Lade Rangliste …')}</span></div>`;
    if (m.error && !(m.entries && m.entries.length)) return `<div class="vr-shop-empty">${esc(errText(m.error))}</div>`;
    const list = Array.isArray(m.entries) ? m.entries : [];
    if (!list.length) return `<div class="vr-shop-empty">${t('Noch keine Einträge – sei die oder der Erste!')}</div>`;
    const myName = m.me && m.me.name;
    if (m.board === ABYSS_BOARD) {
      // 2.2 A: depth and time instead of the points; a row without a readable depth is left out
      const rows = list.map((e) => abyssRowHtml(e, !!(myName && e && e.name === myName))).filter(Boolean);
      if (!rows.length) return `<div class="vr-shop-empty">${t('Noch keine Einträge – sei die oder der Erste!')}</div>`;
      return `<ol class="vr-rk-list">${rows.join('')}</ol>`;
    }
    return `<ol class="vr-rk-list">${list.map((e) => rowHtml(e, myName && e.name === myName)).join('')}</ol>`;
  }

  function meHtml(m) {
    const me = m.me;
    if (!me) return '';
    let line;
    if (me.error) line = errText(me.error); // the own rank could not be read (a 429, offline): not „no run yet“
    else if (!me.rank) line = t('Noch kein gewerteter Run');
    else if (m.board === ABYSS_BOARD) {
      // 2.2 A: „Platz 3 von 120 · Tiefe 14 · 31:20" – no points, no gap (a score's distance means nothing there)
      const a = normAbyssRow(me.abyss);
      line = t('Platz {0} von {1}', fmtInt(me.rank), fmtInt(me.total)) + (a ? ' · ' + depthText(a) : '');
    } else if (me.rank === 1) line = t('Platz 1 von {0} · {1} Punkte', fmtInt(me.total), fmtInt(me.best));
    else {
      line = t('Platz {0} von {1} · {2} Punkte', fmtInt(me.rank), fmtInt(me.total), fmtInt(me.best));
      if (me.gapUp) line += ' · ' + t('noch {0} bis Platz {1}', fmtInt(me.gapUp), fmtInt(me.rank - 1));
    }
    const pend =
      m.pending > 0
        ? `<small class="vr-rk-pend">${m.pending === 1 ? t('1 Ergebnis wartet auf Verbindung') : t('{0} Ergebnisse warten auf Verbindung', m.pending)}</small>`
        : '';
    return `<div class="vr-rk-me${me.rank && me.rank <= 3 ? medal(me.rank) : ''}">${icon('user', null, { glow: false })}<span><b>${esc(me.name || '')}</b><small>${esc(line)}</small>${pend}</span></div>`;
  }

  function listHtml(m) {
    const boards = Array.isArray(m.boards) ? m.boards : [];
    const tabs = boards.length > 1
      ? `<div class="vr-rk-tabs${boards.length > 3 ? ' is-4' : boards.length > 2 ? ' is-3' : ''}" role="tablist">` +
        boards.map((b) => `<button type="button" role="tab" class="vr-rk-tab${b.id === m.board ? ' is-on' : ''}" data-board="${esc(b.id)}" aria-selected="${b.id === m.board}">${esc(b.label)}</button>`).join('') +
        '</div>'
      : '';
    return sheetHtml({
      ico: 'podium',
      title: t('RANGLISTE'),
      accent: ACCENT,
      chip: `<button type="button" class="vr-sheet-chip vr-rk-refresh${m.loading ? ' is-busy' : ''}" data-act="refresh" aria-label="${esc(t('Aktualisieren'))}">${icon('shuffle', null, { glow: false })}<span>${t('AKTUALISIEREN')}</span></button>`,
      sub:
        tabs +
        // 2.0: what the board compares – the daily is the fair one
        (() => {
          const b = boards.find((x) => x.id === m.board);
          // 2.2 C: the week is a fair board like the daily (same world, no shop bonuses)
          const fair = /^(daily|weekly-)/.test(String(m.board));
          return b && b.note ? `<p class="vr-rk-note">${icon(fair ? 'check' : 'info', null, { glow: false })}<span>${esc(b.note)}</span></p>` : '';
        })() +
        (m.demo ? `<p class="vr-rk-note">${icon('info', null, { glow: false })}<span>${esc(demoText())}</span></p>` : '') +
        (m.error && m.entries && m.entries.length ? `<span class="vr-rk-warn">${esc(errText(m.error))}</span>` : ''),
      body: listBody(m),
      foot: meHtml(m) + backHtml(),
    });
  }

  function render() {
    root.className = 'vr-screen vr-sheet vr-rank' + (model.view === 'register' ? ' is-register' : '');
    root.innerHTML = model.view === 'register' ? registerHtml(model) : listHtml(model);
    if (model.view === 'register') {
      checked = { name: '', available: null };
      const input = root.querySelector('.vr-rk-in');
      pristine = input ? input.value : null;
      // the suggestion: the shared rules only – no request before the player edits or confirms
      const local = checkName(pristine);
      checkLine(local.ok ? '' : REASON[local.reason] || t('Ungültiger Name'), local.ok ? '' : 'bad');
      setOk(true);
    }
  }

  function checkLine(text, kind) {
    const el = root.querySelector('.vr-rk-check');
    if (!el) return;
    el.className = 'vr-rk-check' + (kind ? ' is-' + kind : '');
    el.innerHTML = text ? (kind === 'ok' ? icon('check', null, { glow: false }) : kind === 'bad' ? icon('close', null, { glow: false }) : '') + `<span>${esc(text)}</span>` : '';
  }

  /** BESTÄTIGEN: a name the live check found free, or the untouched suggestion (the server decides). */
  function confirmable(name) {
    if (!checkName(name).ok) return false;
    if (checked.name === name) return checked.available === true || (checked.available === null && name === pristine);
    return name === pristine;
  }

  function setOk(on) {
    const b = root.querySelector('[data-act="register"]');
    const input = root.querySelector('.vr-rk-in');
    if (b) b.disabled = !on || registering || !input || !confirmable(input.value);
  }

  function scheduleCheck(ms = CHECK_MS) {
    clearTimer(checkTimer);
    const input = root.querySelector('.vr-rk-in');
    if (!input) return;
    const name = input.value;
    const local = checkName(name);
    setOk(false);
    if (!local.ok) {
      checkLine(REASON[local.reason] || t('Ungültiger Name'), 'bad');
      return;
    }
    checkLine(t('Prüfe …'), 'wait');
    checkTimer = setTimer(() => runCheck(name), ms);
  }

  async function runCheck(name) {
    if (typeof opts.onCheckName !== 'function') return;
    const seq = ++checkSeq;
    let r;
    try {
      r = await opts.onCheckName(name);
    } catch {
      r = { error: 'network' };
    }
    const input = root.querySelector('.vr-rk-in');
    if (seq !== checkSeq || !shell.isOpen() || !input || input.value !== name) return; // typed on meanwhile
    if (r && r.error) {
      checked = { name, available: null };
      checkLine(errText(r.error), 'wait'); // offline never says "frei"
      return;
    }
    checked = { name, available: !!(r && r.available) };
    if (checked.available) {
      checkLine(t('Name ist frei'), 'ok');
      setOk(true);
    } else checkLine(REASON[r && r.reason] || t('Name nicht verfügbar'), 'bad');
  }

  async function register() {
    const input = root.querySelector('.vr-rk-in');
    if (!input || registering || typeof opts.onRegister !== 'function') return;
    const name = input.value;
    if (!confirmable(name)) return;
    registering = true;
    setOk(false);
    checkLine(t('Wird gespeichert …'), 'wait');
    let r;
    try {
      r = await opts.onRegister(name);
    } catch {
      r = { ok: false, error: 'network' };
    }
    registering = false;
    if (!shell.isOpen()) return;
    if (r && r.ok) {
      ctx.sfx('claim');
      return; // main.js shows the list
    }
    ctx.sfx('error');
    if (r && r.error === 'taken') {
      checked = { name, available: false };
      checkLine(REASON.taken, 'bad');
    } else if (r && r.error === 'name') {
      checked = { name, available: false };
      checkLine(REASON[r.reason] || t('Ungültiger Name'), 'bad');
    } else {
      // registrations are limited per network and hour (a school's Wi-Fi shares one): say how long
      const wait = r && r.error === 'rate' && r.retryAfter > 60 ? Math.ceil(r.retryAfter / 60) : 0;
      checkLine(wait ? t('Zu viele Anmeldungen aus deinem Netz – in {0} Min. nochmal', wait) : errText(r && r.error), 'wait');
      setOk(true);
    }
  }

  function show(m, o) {
    opts = o && typeof o === 'object' ? o : {};
    const prev = model;
    model = m && typeof m === 'object' ? m : {};
    if (shell.isOpen() && prev.view === 'register' && model.view === 'register') return; // keep what is typed
    if (shell.isOpen()) {
      const body = root.querySelector('.vr-sheet-body');
      const scroll = body && prev.board === model.board ? body.scrollTop : 0;
      render();
      const nb = root.querySelector('.vr-sheet-body');
      if (nb) nb.scrollTop = scroll;
      return;
    }
    render();
    shell.enter();
  }

  function close() {
    if (!shell.isOpen()) return;
    clearTimer(checkTimer);
    checkSeq++;
    ctx.sfx('close');
    shell.closeWith(opts.onClose);
  }

  root.addEventListener('click', (e) => {
    if (!shell.armed()) return;
    const b = e.target.closest('button');
    if (!b || !root.contains(b)) return;
    const act = b.getAttribute('data-act');
    if (act === 'close') return close();
    if (act === 'register') return register();
    if (act === 'refresh') {
      ctx.sfx('tap');
      if (typeof opts.onRefresh === 'function') opts.onRefresh();
      return;
    }
    const board = b.getAttribute('data-board');
    if (board) {
      ctx.sfx('toggle');
      if (board !== model.board && typeof opts.onBoard === 'function') opts.onBoard(board);
      return;
    }
    ctx.sfx('tap');
  });
  root.addEventListener('input', (e) => {
    if (!e.target || !e.target.classList || !e.target.classList.contains('vr-rk-in')) return;
    pristine = null; // edited: from now on the live check decides
    scheduleCheck();
  });
  root.addEventListener('keydown', (e) => {
    if (!e.target || !e.target.classList || !e.target.classList.contains('vr-rk-in')) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      e.target.blur();
      register();
    }
  });

  function onKey(e) {
    if (!shell.isOpen()) return false;
    if (e.key === 'Escape' || (e.key === 'Backspace' && !(e.target && e.target.tagName === 'INPUT'))) {
      if (!e.repeat) close();
      return true;
    }
    return false;
  }

  return {
    show,
    hide: () => {
      clearTimer(checkTimer);
      checkSeq++;
      shell.hide();
    },
    back: () => (shell.isOpen() ? (close(), true) : false),
    isOpen: shell.isOpen,
    onKey,
  };
}
