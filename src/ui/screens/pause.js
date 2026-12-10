// Pause screen: "PAUSE" with the run line, NEUSTART / RUN AUFGEBEN right below it (far from the
// thumb), the quick settings (Musik, Soundeffekte, Vibration, Steuerung "Fest" | "Frei" | "Folgt",
// FPS anzeigen) and WEITER as the big thumb-zone button at the bottom (sticky when space is short).
// onSetting(key, value) fires on every change with keys music, sfx, vibration, control,
// showFps; the screen keeps its own copy so toggles reflect the new value immediately.
// NEUSTART (only with opts.onRestart) and RUN AUFGEBEN (only with opts.onQuit) ask for a second
// tap (3 s window) because they throw the current run away; giving up counts as a death, so the
// button says how much is kept ("Du behältst nur 30 %": opts.retention | opts.retentionPct |
// settings.retention | world.retention | CONFIG.run.deathRetention).
// Escape resumes. Tapping the version label 5× calls opts.onDebug (ARCHITECTURE §9).
// main.js opens this screen automatically when the app goes to the background; when the page
// becomes visible again the panel re-arms (REARM_MS), so the thumb that lands to steer right
// after returning cannot hit WEITER or flip a setting (both sit in the thumb band).
// Stage 4: opts.dailyBest (today's best daily score, > 0) adds "Bestwert heute 23.456" under the run
// line (2.2 C: opts.weeklyBest in a weekly run "Bestwert der Woche 23.456"; dailyBest wins when both come),
// line, next to the run's current points from the HUD chip. 2.0: opts.note (text) adds a short line under
// the title – "Run wiederhergestellt" when the app continues a run the system had ended. Sounds: WEITER 'close', switches
// 'toggle', NEUSTART armed 'tap' → confirmed 'start', RUN AUFGEBEN armed 'tap' → confirmed 'close'.
// 2.2 A DER ABGRUND (A2-SCHNITTSTELLE.md §3): opts.abyss (main.js pauseOptions in an abyss run, models.normAbyssPause:
// { depth, warden, best }) adds 'DER ABGRUND · TIEFE 7' under the run line – with 'WÄCHTER' while the depth's warden is
// due or alive (the abyss clock stands) and the best depth before this run; without it the pause is as before. 2.3:
// + wageText (the wage so far) and pacts (their marks) in a line below it.

import { icon } from '../icons.js';
import { createArmer, esc, fmtDur, fmtInt, fmtPct, h, now, nudge } from '../dom.js';
import { retentionShare } from '../data.js';
import { normAbyssPause } from '../models.js';
import { applySettingClick, applyVolumeInput, createDebugTaps, normalizeSettings, settingsRowsHtml, versionLabel } from './settings.js';
import { clearTimer, setTimer } from '../../core/timers.js';
import { t } from '../../core/i18n.js';

const ARM_MS = 200;
const REARM_MS = 600;
const LEAVE_MS = 200;
const CONFIRM_WINDOW_MS = 3000;

const LABEL = {
  restart: [t('NEUSTART'), t('WIRKLICH NEUSTARTEN?')],
  quit: [t('RUN AUFGEBEN'), t('WIRKLICH AUFGEBEN?')],
};

function retentionOf(settings, opts, world) {
  return retentionShare(opts.retention, opts.retentionPct, settings && settings.retention, world && world.retention);
}

export function createPause(layer, ctx) {
  const root = h('div', 'vr-screen vr-pause');
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-label', t('Pause'));
  root.hidden = true;
  layer.appendChild(root);

  let open = false;
  let opts = {};
  let state = normalizeSettings(null);
  let armedAt = 0;
  let leaveTimer = 0;
  const debugTaps = createDebugTaps();
  const confirm = createArmer(CONFIRM_WINDOW_MS, (act, armed) => {
    const btn = root.querySelector(`[data-act="${act}"]`);
    if (!btn) return;
    btn.classList.toggle('is-confirm', armed);
    const label = btn.querySelector('.vr-confirm-label');
    if (label && LABEL[act]) label.textContent = LABEL[act][armed ? 1 : 0];
  });

  function runLine() {
    const w = ctx.getWorld();
    if (!w) return '';
    const parts = [
      `${icon('clock', null, { glow: false })}${fmtDur(w.time)}`,
      `${icon('skull', null, { glow: false })}${fmtInt(w.kills)}`,
      `${icon('star', null, { glow: false })}${t('Stufe {0}', w.level | 0)}`,
    ];
    let html = parts.map((p) => `<span>${p}</span>`).join('');
    if (Number(w.credits) > 0) html += `<span class="is-cr">${icon('credits', null, { glow: false })}${fmtInt(w.credits)}</span>`;
    return `<div class="vr-pause-run">${html}</div>`;
  }

  /**
   * Daily run: today's best (opts.dailyBest) and the run's points so far (opts.dailyScore, else the HUD chip).
   * 2.2 C: a weekly run the week's best (opts.weeklyBest) the same way – its points are the daily's.
   */
  function dailyLine() {
    const usable = (v) => v !== null && v !== undefined && Number.isFinite(Number(v)) && Number(v) > 0;
    const week = !usable(opts.dailyBest) && usable(opts.weeklyBest);
    const best = Number(week ? opts.weeklyBest : opts.dailyBest);
    if (!week && (opts.dailyBest === null || !Number.isFinite(best) || best <= 0)) return '';
    const given = opts.dailyScore !== null && opts.dailyScore !== undefined && Number.isFinite(Number(opts.dailyScore));
    const cur = given ? Math.max(0, Math.floor(Number(opts.dailyScore))) : typeof ctx.dailyScore === 'function' ? ctx.dailyScore() : null;
    const ahead = cur !== null && cur > best;
    return (
      `<div class="vr-pause-daily${ahead ? ' is-ahead' : ''}${week ? ' is-week' : ''}">${icon('star', null, { glow: false })}` +
      (cur !== null ? `<span>${t('Punkte {0}', `<b>${fmtInt(cur)}</b>`)}</span><i aria-hidden="true">·</i>` : '') +
      `<span>${week ? t('Bestwert der Woche {0}', `<b>${fmtInt(best)}</b>`) : t('Bestwert heute {0}', `<b>${fmtInt(best)}</b>`)}</span></div>`
    );
  }

  /**
   * 2.2 A: an abyss run – the depth now ('DER ABGRUND · TIEFE 7'), 'WÄCHTER' while its warden is due or alive, and the
   * best depth before this run (is-ahead once this run is deeper); 2.3 C/D: below it the wage so far ('Lohn 175 · 1 Pakt
   * +20 %') and the pacts taken (their icons in their colours).
   */
  function abyssLine() {
    const a = normAbyssPause(opts.abyss);
    if (!a) return '';
    const pacts = a.pacts
      .map((m) => `<span class="vr-pause-pact" style="--p:${m.color}" title="${esc(m.name)}">${icon(m.icon, null, { glow: false })}</span>`)
      .join('');
    return (
      `<div class="vr-pause-abyss${a.warden ? ' is-warden' : ''}${a.best > 0 && a.depth > a.best ? ' is-ahead' : ''}">${icon('down', null, { glow: false })}` +
      `<span>${t('DER ABGRUND · TIEFE {0}', a.depth)}</span>` +
      (a.warden ? `<i aria-hidden="true">·</i><b class="vr-pause-warden">${t('WÄCHTER')}</b>` : '') +
      (a.best > 0 ? `<i aria-hidden="true">·</i><span>${t('Beste Tiefe {0}', `<b>${a.best}</b>`)}</span>` : '') +
      '</div>' +
      (a.wageText || pacts
        ? `<div class="vr-pause-wage">${a.wageText ? `${icon('credits', null, { glow: false })}<span>${esc(a.wageText)}</span>` : ''}${pacts ? `<span class="vr-pause-pacts" aria-label="${esc(t('Pakte: {0}', a.pacts.map((m) => m.name).join(', ')))}">${pacts}</span>` : ''}</div>`
        : '')
    );
  }

  /** opts.note: why this pause is on screen (e.g. a run continued after the app was ended). */
  function noteLine() {
    if (typeof opts.note !== 'string' || !opts.note) return '';
    return `<div class="vr-pause-note">${icon('restore', null, { glow: false })}<span>${esc(opts.note)}</span></div>`;
  }

  function render(settings) {
    const restart = typeof opts.onRestart === 'function';
    const quit = typeof opts.onQuit === 'function';
    const keep = fmtPct(retentionOf(settings, opts, ctx.getWorld()));
    root.className = 'vr-screen vr-pause';
    root.innerHTML =
      '<div class="vr-backdrop" aria-hidden="true"></div>' +
      '<div class="vr-scroll"><div class="vr-panel vr-pause-panel">' +
      `<header class="vr-pause-head"><h2 class="vr-pause-title">${t('PAUSE')}</h2>` +
      runLine() +
      dailyLine() +
      abyssLine() +
      noteLine() +
      '</header>' +
      // the run-ending buttons sit up top, far from the thumb; the settings separate them from WEITER
      (restart || quit
        ? '<div class="vr-pause-actions">' +
          (restart
            ? `<button type="button" class="vr-btn vr-btn-ghost vr-btn-restart" data-act="restart">${icon('restart')}<span class="vr-confirm-label">${LABEL.restart[0]}</span></button>`
            : '') +
          (quit
            ? `<button type="button" class="vr-btn vr-btn-ghost vr-btn-quit" data-act="quit">${icon('flag')}` +
              `<span class="vr-btn-stack"><span class="vr-confirm-label">${LABEL.quit[0]}</span>` +
              `<small class="vr-quit-keep">${t('Du behältst nur {0} deiner Credits', keep)}</small></span></button>`
            : '') +
          '</div>'
        : '') +
      `<div class="vr-set-label">${t('Einstellungen')}</div>` +
      settingsRowsHtml(state) +
      `<footer class="vr-pause-foot"><button type="button" class="vr-ver" data-act="version">${versionLabel(root, () => open)}</button></footer>` +
      '</div>' +
      // thumb zone (like START, NOCHMAL, EXTRAHIEREN, ZURÜCK): the most common action, sticky at the bottom
      '<div class="vr-pause-go">' +
      `<button type="button" class="vr-btn vr-btn-primary vr-btn-big vr-btn-resume" data-act="resume">${icon('play')}<span>${t('WEITER')}</span></button>` +
      '</div></div>';
  }

  function show(settings, o) {
    opts = o && typeof o === 'object' ? o : {};
    state = normalizeSettings(settings);
    clearTimer(leaveTimer);
    confirm.disarm();
    render(settings);
    root.hidden = false;
    open = true;
    armedAt = now() + ARM_MS;
    debugTaps.reset();
    ctx.changed();
  }

  function close() {
    if (!open) return;
    open = false;
    // keep the label as it is while the screen fades out
    const keepLabel = confirm.key;
    if (keepLabel) {
      const btn = root.querySelector(`[data-act="${keepLabel}"]`);
      confirm.disarm();
      if (btn) {
        btn.classList.add('is-confirm');
        const label = btn.querySelector('.vr-confirm-label');
        if (label) label.textContent = LABEL[keepLabel][1];
      }
    }
    root.classList.add('is-leaving');
    clearTimer(leaveTimer);
    leaveTimer = setTimer(() => {
      if (open) return;
      root.hidden = true;
      root.textContent = '';
    }, LEAVE_MS);
    ctx.changed();
  }

  function resume() {
    if (!open) return;
    const cb = opts.onResume;
    ctx.sfx('close');
    close();
    if (typeof cb === 'function') cb();
  }

  /**
   * NEUSTART / RUN AUFGEBEN: the first tap arms (3 s), the second one fires – but only once
   * "WIRKLICH …?" has been on screen for CONFIRM_MIN_MS; a quicker second tap (double-tap) only
   * nudges the button.
   */
  function confirmAction(act, btn) {
    const cb = act === 'restart' ? opts.onRestart : opts.onQuit;
    if (typeof cb !== 'function') return;
    if (!confirm.isArmed(act)) {
      confirm.arm(act);
      ctx.sfx('tap');
      return;
    }
    if (!confirm.canConfirm(act)) {
      nudge(btn);
      ctx.sfx('tap');
      return;
    }
    ctx.sfx(act === 'restart' ? 'start' : 'close');
    close();
    cb();
  }

  root.addEventListener('click', (e) => {
    if (!open || now() < armedAt) return;
    const b = e.target.closest('button');
    if (!b || !root.contains(b)) return;
    const act = b.getAttribute('data-act');
    if (act === 'resume') return resume();
    if (act === 'restart' || act === 'quit') return confirmAction(act, b);
    if (act === 'version') {
      ctx.sfx('tap');
      if (debugTaps.tap() && typeof opts.onDebug === 'function') opts.onDebug();
      return;
    }
    if (confirm.key) confirm.disarm();
    const change = applySettingClick(root, b, state);
    ctx.sfx(change ? 'toggle' : 'tap');
    if (change && typeof opts.onSetting === 'function') opts.onSetting(change.key, change.value);
  });
  root.addEventListener('contextmenu', (e) => e.preventDefault());
  // 2.0 Phase 7: the volume sliders – live while dragging, an effects preview when let go
  root.addEventListener('input', (e) => {
    const change = open ? applyVolumeInput(root, e.target, state) : null;
    if (change && typeof opts.onSetting === 'function') opts.onSetting(change.key, change.value);
  });
  root.addEventListener('change', (e) => {
    if (open && e.target && e.target.classList && e.target.classList.contains('vr-vol')) ctx.sfx('tap');
  });

  function onKey(e) {
    if (!open) return false;
    if (e.key === 'Escape') {
      if (!e.repeat) resume();
      return true;
    }
    return false;
  }

  // Back from the background (tab switch, app switcher, bfcache): ignore taps for a moment
  // and drop a pending "WIRKLICH …?" from before the switch.
  function rearm() {
    if (!open || document.hidden) return;
    armedAt = Math.max(armedAt, now() + REARM_MS);
    confirm.disarm();
  }
  document.addEventListener('visibilitychange', rearm);
  window.addEventListener('pageshow', rearm);

  function destroy() {
    document.removeEventListener('visibilitychange', rearm);
    window.removeEventListener('pageshow', rearm);
    confirm.disarm();
  }

  return {
    show,
    hide: close,
    isOpen: () => open,
    onKey,
    destroy,
  };
}
