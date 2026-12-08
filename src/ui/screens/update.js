// 2.2 (PLAN-2.2.md E): the update prompt of the Android app – Google Play has a newer version. Built
// like the starter offer's card (its vr-of-* layout, landscape rules included), in the game's cyan:
// it informs, it sells nothing. main.js decides when it shows (src/native/play-core.js).
//
//   ui.showUpdate({ version, current, forced }, { onUpdate, onLater, onClose });  ui.hideUpdate();
//
// JETZT AKTUALISIEREN → onUpdate(), a Promise of { ok, text? } (Google's dialog and download follow):
// ok closes the prompt (then onClose) – a forced one stays, the app restarts once the update is in;
// otherwise the button comes back, with `text` as a note under it. SPÄTER, Back and Escape → onLater,
// then the prompt closes (onClose) – also while JETZT still waits for Play, whose late answer then
// changes nothing here (2.2 review: Play may never answer, and the menu stayed blocked until the app
// restarted). A forced prompt (the leaderboard refuses this version) has no SPÄTER: Back and Escape
// do nothing, the only way on is the update. A refresh of the open prompt (show() again: it turned
// forced in place) keeps a JETZT still running – its answer comes to the prompt, and a second tap
// never starts Google's flow twice.

import { icon } from '../icons.js';
import { esc, isThenable } from '../dom.js';
import { createShell } from './shell.js';
import { t } from '../../core/i18n.js';

export function createUpdate(layer, ctx) {
  const shell = createShell(layer, ctx, { cls: 'vr-update', label: t('Update verfügbar'), armMs: 400 });
  const root = shell.root;
  let opts = {};
  let model = { version: '', current: '', forced: false };
  let busy = false;
  let asking = null; // the JETZT request in flight (a token): its answer counts only while it is still this one

  function render() {
    const m = model;
    root.className = 'vr-screen vr-update' + (m.forced ? ' is-forced' : '');
    root.setAttribute('aria-label', m.forced ? t('Update nötig') : t('Update verfügbar'));
    root.innerHTML =
      '<div class="vr-backdrop" aria-hidden="true"></div>' +
      '<div class="vr-scroll"><div class="vr-panel vr-of-panel vr-up-panel">' +
      `<div class="vr-of-ico vr-up-ico" aria-hidden="true">${icon('arrowDown')}</div>` +
      `<h2 class="vr-of-title vr-up-title">${esc(m.forced ? t('Update nötig') : t('Update verfügbar'))}</h2>` +
      (m.version ? `<div class="vr-of-once vr-up-ver">${esc(t('Version {0} ist da', m.version))}</div>` : '') +
      `<p class="vr-of-desc vr-up-desc">${esc(t('Neue Inhalte und Verbesserungen. Dein Spielstand bleibt erhalten.'))}</p>` +
      (m.forced
        ? `<p class="vr-up-why">${icon('warn', null, { glow: false })}<span>${esc(t('Die Rangliste nimmt Runs dieser Version nicht mehr an. Bitte aktualisiere, um weiterzuspielen.'))}</span></p>`
        : '') +
      (m.current ? `<p class="vr-of-demo vr-up-now">${icon('info', null, { glow: false })}<span>${esc(t('Installiert: Version {0}', m.current))}</span></p>` : '') +
      '<p class="vr-up-note" role="status" aria-live="polite"></p>' +
      '</div>' +
      '<div class="vr-of-foot vr-up-foot">' +
      `<button type="button" class="vr-btn vr-btn-primary vr-btn-huge vr-up-go" data-act="update">${icon('arrowDown')}<span>${esc(t('JETZT AKTUALISIEREN'))}</span></button>` +
      (m.forced ? '' : `<button type="button" class="vr-btn vr-btn-ghost vr-btn-big vr-of-later vr-up-later" data-act="later">${esc(t('SPÄTER'))}</button>`) +
      '</div></div>';
  }

  function show(m, o) {
    opts = o && typeof o === 'object' ? o : {};
    const src = m && typeof m === 'object' ? m : {};
    model = {
      version: typeof src.version === 'string' ? src.version : '',
      current: typeof src.current === 'string' ? src.current : '',
      forced: src.forced === true,
    };
    const refresh = shell.isOpen();
    if (!refresh) {
      busy = false;
      asking = null;
    }
    render();
    if (busy) setBusy(true); // a refresh while JETZT waits: the new button waits as well
    if (refresh) {
      root.classList.add('is-refresh');
      return;
    }
    shell.enter();
  }

  /** Only JETZT waits for Play's answer – SPÄTER (and Back, Escape) still close a dismissible prompt. */
  function setBusy(on) {
    busy = on;
    root.classList.toggle('is-busy', on);
    const go = root.querySelector('.vr-up-go');
    if (go) go.disabled = on;
  }

  function note(text) {
    const el = root.querySelector('.vr-up-note');
    if (el) el.textContent = typeof text === 'string' ? text : '';
  }

  function update() {
    if (busy || typeof opts.onUpdate !== 'function') return;
    ctx.sfx('tap');
    note('');
    const res = opts.onUpdate();
    if (!isThenable(res)) return;
    const token = {};
    asking = token;
    setBusy(true);
    const settle = (v) => {
      if (asking !== token || !shell.isOpen()) return; // the prompt was left meanwhile: too late for it
      asking = null;
      setBusy(false);
      if (v && v.ok === true && !model.forced) {
        shell.closeWith(opts.onClose);
        return;
      }
      if (v && typeof v.text === 'string') note(v.text);
    };
    res.then(settle, () => settle(null));
  }

  function later() {
    if (!shell.isOpen() || model.forced) return;
    ctx.sfx('close');
    asking = null; // a JETZT still waiting for Play is let go: its late answer changes nothing here
    busy = false;
    if (typeof opts.onLater === 'function') opts.onLater();
    shell.closeWith(opts.onClose);
  }

  root.addEventListener('click', (e) => {
    if (!shell.armed()) return; // update() itself ignores a second JETZT while the first one waits
    const b = e.target.closest('button');
    if (!b || !root.contains(b)) return;
    const act = b.getAttribute('data-act');
    if (act === 'update') update();
    else if (act === 'later') later();
  });

  function onKey(e) {
    if (!shell.isOpen()) return false;
    if (e.key === 'Escape' || e.key === 'Backspace') {
      if (!e.repeat) later(); // a forced prompt ignores it
      return true;
    }
    return false;
  }

  return {
    show,
    hide: () => {
      asking = null; // closed from outside (a run starts, another sheet): a late answer stays out
      busy = false;
      return shell.hide();
    },
    /** Back: SPÄTER – a forced prompt takes the gesture and stays. */
    back: () => (shell.isOpen() ? (later(), true) : false),
    isOpen: shell.isOpen,
    isForced: () => shell.isOpen() && model.forced,
    onKey,
  };
}
