// Settings: the rows shared by the pause screen and the menu's settings screen
// (Musik, Soundeffekte, Vibration, Steuerung "Finger ziehen" | "Joystick", FPS anzeigen) and the
// settings screen itself (menu gear): panel, version label (5× → opts.onDebug), big ZURÜCK.
//
//   ui.showSettings(settings, { onSetting(key, value), onClose, onDebug?,
//                               profileName?, onName?(name), noAds?, onRestore?(),
//                               fullscreen?, privacyUrl?, imprintUrl?, onPrivacyOptions?() });  ui.hideSettings();
//
// onSetting fires on every change; the screen keeps its own copy so toggles flip at once.
// Escape and ZURÜCK close it (then onClose). Stacks above the menu and the shop.
// Stage 3: the player name (3–16 characters, sanitised with dom.sanitizeName; onName(name) on
// Enter / blur / close, invalid input is reverted), "Käufe wiederherstellen" (onRestore() may
// return a Promise of the restored product ids: the result is shown in place, toasts wait
// meanwhile) and a no-ads status line. showSettings while open patches values (keeps focus).
// Stage 4 (§15.3): opts.fullscreen = true | false adds the switch row "Vollbild" (the current state;
// null / undefined / anything else hides it) → onSetting('fullscreen', on). The row flips at once;
// main.js re-sends showSettings with the real state after fullscreenchange (or a refused request),
// which patches the row in place (or adds / removes it). Not part of the saved settings.
// Stage 4 (§15.5) „Rechtliches“ after the purchases: opts.privacyUrl / opts.imprintUrl (full https:
// addresses, anything else = no row) become link rows „Datenschutz“ / „Impressum“ (one row
// „Datenschutz & Impressum“ for the same address; target _blank, rel noopener), and a function
// opts.onPrivacyOptions() adds the button row „Datenschutz-Einstellungen (Werbung)“ (the ad SDK's
// consent form). Nothing of it → no group. A re-sent showSettings patches the group.
// Sounds: switches and the segment 'toggle', ZURÜCK / Escape 'close', other buttons and links 'tap'.
// 2.0 global leaderboard (L5): opts.online = { name, code } (this device has an account) and
// opts.onDeleteOnline() → Promise<{ ok, error }> add the group „Online-Rangliste": the public name,
// the short player code and „Online-Profil löschen" – a first tap arms it („Wirklich löschen?",
// 4 s), the second deletes; the result shows in place. Re-sent without opts.online, the group goes.
// 2.0 Phase 7: a volume slider under Musik and under Soundeffekte (keys musicVol / sfxVol, 0..1 in
// steps of 0.05) → onSetting(key, value) live while dragging; letting go plays 'tap' (an effects
// preview at the new level). Shared with the pause screen (applyVolumeInput).

import { icon } from '../icons.js';
import { NAME_MAX, NAME_MIN, esc, h, isFailure, isThenable, now, sanitizeName } from '../dom.js';
import { productInfo, versionString, whenConfig } from '../data.js';
import { clearTimer, setTimer } from '../../core/timers.js';
import { LANG, NUM, t } from '../../core/i18n.js';

const ARM_MS = 200;
const LEAVE_MS = 200;
const DEBUG_TAPS = 5;
const DEBUG_WINDOW_MS = 2500;

const TOGGLES = [
  { key: 'music', label: t('Musik'), icon: 'music' },
  { key: 'sfx', label: t('Soundeffekte'), icon: 'sound' },
  { key: 'vibration', label: t('Vibration'), icon: 'vibration' },
];

/** Joystick kinds (src/core/input.js): segment label and the one-line explanation below it. */
const CONTROLS = [
  { value: 'fixed', label: t('Fest'), note: t('Joystick fest unten links') },
  { value: 'float', label: t('Frei'), note: t('Joystick dort, wo dein Daumen landet') },
  { value: 'trail', label: t('Folgt'), note: t('Joystick wandert mit dem Daumen mit') },
];
// anything else – also the pre-1.0 'follow' – is the fixed stick, like the profile does it
const controlOf = (v) => (CONTROLS.some((c) => c.value === v) ? v : 'fixed');
const controlNote = (v) => (CONTROLS.find((c) => c.value === v) || CONTROLS[0]).note;
// 2.0 Phase 8: „Grafik" – Auto follows the device's frame rate (render/quality.js)
const QUALITIES = [
  { value: 'auto', label: t('Auto'), note: t('Passt sich deinem Gerät an') },
  // 2.0.1: the device's full resolution (Hoch stops at 2 pixels per point – soft on sharper screens)
  { value: 'max', label: t('Maximal'), note: t('Volle Bildschirmauflösung: am schärfsten, braucht mehr Akku') },
  { value: 'high', label: t('Hoch'), note: t('Scharf und alle Effekte') },
  { value: 'medium', label: t('Mittel'), note: t('Etwas weniger Auflösung und Partikel') },
  { value: 'low', label: t('Sparsam'), note: t('Für ältere Geräte: flüssig vor schön') },
];
const qualityOf = (v) => (QUALITIES.some((c) => c.value === v) ? v : 'auto');
// 2.0: "Ausrichtung" – only in the menu's settings (never in the pause: a run keeps its orientation)
// 2.1 (user decision 04.12.2026): landscape is the default and stands first, portrait is the option
const ORIENTATIONS = [
  { value: 'landscape', label: t('Querformat'), note: t('Das Handy quer halten') },
  { value: 'portrait', label: t('Hochformat'), note: t('Das Handy aufrecht halten – Menüs und Anzeigen ordnen sich neu') },
];
const orientationOf = (v) => (v === 'portrait' ? 'portrait' : 'landscape');
// 2.0: "Sprache" – each language named in itself; the page's language (core/i18n.js LANG) is marked
const LANGUAGES = [
  { value: 'de', label: 'Deutsch' },
  { value: 'en', label: 'English' },
];
const langOf = (v) => (v === 'de' || v === 'en' ? v : 'auto');
const orientationNote = (v) => (ORIENTATIONS.find((c) => c.value === v) || ORIENTATIONS[0]).note;
const qualityNote = (v, now) => {
  const q = QUALITIES.find((c) => c.value === v) || QUALITIES[0];
  return q.value === 'auto' && now ? `${q.note} · ${t('gerade: {0}', now)}` : q.note;
};
// 2.0 Phase 7 volume sliders (like profile.js volumeOf)
const volOf = (v) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, Math.round(v * 20) / 20)) : 1);
const VOLUMES = { music: { key: 'musicVol', label: t('Musik-Lautstärke') }, sfx: { key: 'sfxVol', label: t('Effekt-Lautstärke') } };

export function normalizeSettings(s) {
  const src = s && typeof s === 'object' ? s : {};
  return {
    music: src.music !== false,
    sfx: src.sfx !== false,
    vibration: src.vibration !== false,
    control: controlOf(src.control),
    showFps: src.showFps === true,
    autoAbility: src.autoAbility === true, // 2.0 Phase 5: NOVA / STORM fire on their own
    stickRight: src.stickRight === true, // 2.0: the stick bottom right, the ability buttons bottom left
    quality: qualityOf(src.quality), // 2.0 Phase 8
    orientation: orientationOf(src.orientation), // 2.0: Hochformat | Querformat
    lang: langOf(src.lang), // 2.0: 'auto' | 'de' | 'en'
    musicVol: volOf(src.musicVol), // 2.0 Phase 7
    sfxVol: volOf(src.sfxVol),
  };
}

function switchRow(t, on) {
  return (
    `<button type="button" class="vr-row" role="switch" aria-checked="${on}" data-key="${t.key}">` +
    `${icon(t.icon, null, { glow: false })}<span class="vr-row-label">${t.label}</span>` +
    '<span class="vr-switch" aria-hidden="true"><i></i></span></button>'
  );
}

/** 2.0 Phase 7: a volume slider row (0–100 %) under its switch. */
function volumeRow(v, value) {
  const pct = Math.round(volOf(value) * 100);
  return (
    `<div class="vr-row vr-row-vol" data-vol="${v.key}">` +
    `<input type="range" class="vr-vol" min="0" max="100" step="5" value="${pct}" data-vol-key="${v.key}" aria-label="${v.label}" style="--v:${pct}%">` +
    `<output class="vr-vol-val">${pct}${NUM.pct}</output></div>`
  );
}

/**
 * 2.0 Phase 7: a slider moved (input event on .vr-vol): updates `state`, the fill and the label and
 * returns { key, value } – or null when `el` is no volume slider / nothing changed.
 */
export function applyVolumeInput(root, el, state) {
  if (!el || !el.classList || !el.classList.contains('vr-vol')) return null;
  const key = el.getAttribute('data-vol-key');
  if (key !== 'musicVol' && key !== 'sfxVol') return null;
  const value = volOf(Number(el.value) / 100);
  const pct = Math.round(value * 100);
  el.style.setProperty('--v', pct + '%');
  const row = el.closest('.vr-row-vol');
  const out = row ? row.querySelector('.vr-vol-val') : null;
  if (out) out.textContent = pct + NUM.pct;
  if (state[key] === value) return null;
  state[key] = value;
  return { key, value };
}

/** Re-sent settings while a screen is open: the sliders follow (not the one being dragged). */
export function patchVolumes(root, state) {
  for (const key of ['musicVol', 'sfxVol']) {
    const el = root.querySelector(`.vr-vol[data-vol-key="${key}"]`);
    if (!el || el === document.activeElement) continue;
    const pct = Math.round(volOf(state[key]) * 100);
    el.value = String(pct);
    el.style.setProperty('--v', pct + '%');
    const out = el.closest('.vr-row-vol') && el.closest('.vr-row-vol').querySelector('.vr-vol-val');
    if (out) out.textContent = pct + NUM.pct;
  }
}

const FULLSCREEN = { key: 'fullscreen', label: t('Vollbild'), icon: 'fullscreen' };

/** The "Vollbild" switch row (stage 4) for fullscreen === true | false, '' otherwise. */
export function fullscreenRowHtml(fullscreen) {
  return typeof fullscreen === 'boolean' ? switchRow(FULLSCREEN, fullscreen) : '';
}

/**
 * The settings rows (switches + control segment) for `state` (normalized). `extra.fullscreen`
 * (boolean) adds the "Vollbild" row after Vibration; `extra.orientation` (true: the menu's settings
 * only) adds "Ausrichtung".
 */
export function settingsRowsHtml(state, extra) {
  const fs = extra && typeof extra === 'object' ? extra.fullscreen : undefined;
  return (
    '<div class="vr-set">' +
    TOGGLES.map((t) => switchRow(t, state[t.key]) + (VOLUMES[t.key] ? volumeRow(VOLUMES[t.key], state[VOLUMES[t.key].key]) : '')).join('') +
    fullscreenRowHtml(fs) +
    '<div class="vr-row vr-row-seg">' +
    `<div class="vr-row-head">${icon('joystick', null, { glow: false })}<span class="vr-row-label">${t('Steuerung')}</span></div>` +
    `<div class="vr-seg is-3" role="radiogroup" aria-label="${t('Steuerung')}">` +
    CONTROLS.map(
      (c) =>
        `<button type="button" role="radio" aria-checked="${state.control === c.value}" data-key="control" data-value="${c.value}">${c.label}</button>`,
    ).join('') +
    '</div>' +
    `<div class="vr-seg-note">${controlNote(state.control)}</div>` +
    '</div>' +
    '<div class="vr-row vr-row-seg">' +
    `<div class="vr-row-head">${icon('fps', null, { glow: false })}<span class="vr-row-label">${t('Grafik')}</span></div>` +
    `<div class="vr-seg is-5" role="radiogroup" aria-label="${t('Grafik')}">` +
    QUALITIES.map(
      (c) => `<button type="button" role="radio" aria-checked="${state.quality === c.value}" data-key="quality" data-value="${c.value}">${c.label}</button>`,
    ).join('') +
    '</div>' +
    `<div class="vr-seg-note" data-note="quality">${esc(qualityNote(state.quality, extra && extra.qualityNow))}</div>` +
    '</div>' +
    // 2.0: "Sprache" (menu only, like "Ausrichtung") – a choice saves and reloads the game (main.js)
    (extra && extra.orientation === true
      ? '<div class="vr-row vr-row-seg">' +
        `<div class="vr-row-head">${icon('globe', null, { glow: false })}<span class="vr-row-label">Sprache · Language</span></div>` +
        '<div class="vr-seg is-2" role="radiogroup" aria-label="Sprache · Language">' +
        LANGUAGES.map(
          (c) =>
            `<button type="button" role="radio" aria-checked="${LANG === c.value}" data-key="lang" data-value="${c.value}" lang="${c.value}">${c.label}</button>`,
        ).join('') +
        '</div>' +
        '</div>'
      : '') +
    (extra && extra.orientation === true
      ? '<div class="vr-row vr-row-seg">' +
        `<div class="vr-row-head">${icon('phone', null, { glow: false })}<span class="vr-row-label">${t('Ausrichtung')}</span></div>` +
        `<div class="vr-seg is-2" role="radiogroup" aria-label="${t('Ausrichtung')}">` +
        ORIENTATIONS.map(
          (c) =>
            `<button type="button" role="radio" aria-checked="${state.orientation === c.value}" data-key="orientation" data-value="${c.value}">${c.label}</button>`,
        ).join('') +
        '</div>' +
        `<div class="vr-seg-note" data-note="orientation">${esc(orientationNote(state.orientation))}</div>` +
        '</div>'
      : '') +
    switchRow({ key: 'stickRight', label: t('Joystick rechts, Spezial links'), icon: 'swap' }, state.stickRight) +
    switchRow({ key: 'autoAbility', label: t('Spezial automatisch'), icon: 'sparkle' }, state.autoAbility) +
    switchRow({ key: 'showFps', label: t('FPS anzeigen'), icon: 'fps' }, state.showFps) +
    '</div>'
  );
}

/**
 * Applies a click on a settings button to `state`, reflects it in `root` and returns
 * { key, value } (or null when `btn` is no settings button / nothing changed).
 */
export function applySettingClick(root, btn, state) {
  const key = btn.getAttribute('data-key');
  if (!key || !(key in state)) return null;
  const dv = btn.getAttribute('data-value');
  // 2.0: "Sprache" – reported as chosen (main.js saves and reloads when it changes the page's language)
  if (key === 'lang') {
    const v = langOf(dv);
    if (v === 'auto' || v === LANG) return null;
    state.lang = v;
    root.querySelectorAll('[data-key="lang"]').forEach((b) => b.setAttribute('aria-checked', String(b.getAttribute('data-value') === v)));
    return { key, value: v };
  }
  const value = key === 'control' ? controlOf(dv) : key === 'quality' ? qualityOf(dv) : key === 'orientation' ? orientationOf(dv) : !state[key];
  if (state[key] === value) return null;
  state[key] = value;
  if (key === 'control' || key === 'quality' || key === 'orientation') {
    root.querySelectorAll(`[data-key="${key}"]`).forEach((b) => {
      b.setAttribute('aria-checked', String(b.getAttribute('data-value') === value));
    });
    const note = root.querySelector(key === 'control' ? '.vr-seg-note:not([data-note])' : `.vr-seg-note[data-note="${key}"]`);
    if (note) note.textContent = key === 'quality' ? qualityNote(value, null) : key === 'orientation' ? orientationNote(value) : controlNote(value);
  } else {
    const row = root.querySelector(`.vr-row[data-key="${key}"]`);
    if (row) row.setAttribute('aria-checked', String(value));
  }
  return { key, value };
}

/** Version label text; fills in once a lazily loaded config arrives. */
export function versionLabel(root, isOpen) {
  const ver = versionString();
  if (!ver) {
    whenConfig().then(() => {
      const v = versionString();
      const el = isOpen() ? root.querySelector('.vr-ver') : null;
      if (v && el) el.textContent = 'VOID RUNNERS v' + v;
    });
  }
  return 'VOID RUNNERS' + (ver ? ' v' + esc(ver) : '');
}

/** Counts taps on the version label: DEBUG_TAPS within DEBUG_WINDOW_MS → true. */
export function createDebugTaps() {
  let taps = 0;
  let first = 0;
  return {
    tap() {
      const t = now();
      if (!taps || t - first > DEBUG_WINDOW_MS) {
        taps = 0;
        first = t;
      }
      taps++;
      if (taps < DEBUG_TAPS) return false;
      taps = 0;
      return true;
    },
    reset() {
      taps = 0;
    },
  };
}

/** A legal page address (CONFIG.legal via main.js): only a full https: URL, else ''. */
export function legalUrl(v) {
  if (typeof v !== 'string') return '';
  const s = v.trim();
  if (!/^https:\/\/[^\s"'<>]+$/i.test(s)) return '';
  try {
    return new URL(s).protocol === 'https:' ? s : '';
  } catch {
    return '';
  }
}

function linkRow(url, label, iconId) {
  return (
    `<a class="vr-row vr-row-btn vr-row-link" href="${esc(url)}" target="_blank" rel="noopener">${icon(iconId, null, { glow: false })}` +
    `<span class="vr-row-label">${label}</span>${icon('chevRight', null, { glow: false, cls: 'vr-row-go' })}</a>`
  );
}

/**
 * The „Rechtliches“ group (stage 4) for these settings options: link rows for valid https: addresses,
 * the ad consent row for a function onPrivacyOptions; '' when there is nothing to show.
 */
export function legalHtml(o) {
  const opt = o && typeof o === 'object' ? o : {};
  const privacy = legalUrl(opt.privacyUrl);
  const imprint = legalUrl(opt.imprintUrl);
  const consent = typeof opt.onPrivacyOptions === 'function';
  if (!privacy && !imprint && !consent) return '';
  let rows = '';
  if (privacy && privacy === imprint) rows += linkRow(privacy, t('Datenschutz &amp; Impressum'), 'book');
  else {
    if (privacy) rows += linkRow(privacy, t('Datenschutz'), 'book');
    if (imprint) rows += linkRow(imprint, t('Impressum'), 'info');
  }
  if (consent) {
    rows +=
      `<button type="button" class="vr-row vr-row-btn" data-act="privacy">${icon('ad', null, { glow: false })}` +
      `<span class="vr-row-label">${t('Datenschutz-Einstellungen (Werbung)')}</span>${icon('chevRight', null, { glow: false, cls: 'vr-row-go' })}</button>`;
  }
  return '<div class="vr-legal"><div class="vr-set-label">' + t('Rechtliches') + '</div><div class="vr-set vr-set-legal">' + rows + '</div></div>';
}

/** Product names for the restore result line (CONFIG.products, else the id). */
function productNames(ids) {
  return ids.map((id) => (productInfo(id) && productInfo(id).name) || String(id)).join(', ');
}

export function createSettings(layer, ctx) {
  const root = h('div', 'vr-screen vr-settings');
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-label', t('Einstellungen'));
  root.hidden = true;
  layer.appendChild(root);

  let open = false;
  let opts = {};
  let state = normalizeSettings(null);
  let armedAt = 0;
  let leaveTimer = 0;
  let name = '';
  let restoring = false;
  let fullscreen = null; // stage 4: null = no row, else the shown state
  let legalShown = ''; // stage 4: the „Rechtliches“ group as rendered ('' = none)
  let deleteArmed = 0; // 2.0: time until which a tap on „Online-Profil löschen" confirms
  let deleteTimer = 0;
  let deleting = false;
  const debugTaps = createDebugTaps();

  const fullscreenOf = (o) => (typeof o.fullscreen === 'boolean' ? o.fullscreen : null);

  /** The "Vollbild" row follows a re-sent showSettings: patched, added (after Vibration) or removed. */
  function patchFullscreen(next) {
    const row = root.querySelector('.vr-row[data-key="fullscreen"]');
    if (next === null) {
      if (row) row.remove();
    } else if (row) {
      row.setAttribute('aria-checked', String(next));
    } else {
      const after = root.querySelector('.vr-row[data-key="vibration"]');
      if (after) after.insertAdjacentHTML('afterend', fullscreenRowHtml(next));
    }
    fullscreen = next;
  }

  /** The „Rechtliches“ group follows a re-sent showSettings (e.g. the ad consent became required). */
  function patchLegal() {
    const html = legalHtml(opts);
    if (html === legalShown) return;
    legalShown = html;
    const box = root.querySelector('.vr-legal');
    if (box) box.remove();
    const foot = root.querySelector('.vr-settings-panel > .vr-pause-foot');
    if (html && foot) foot.insertAdjacentHTML('beforebegin', html);
  }

  const hasName = () => typeof opts.onName === 'function' || (typeof opts.profileName === 'string' && opts.profileName !== '');
  const hasPurchases = () => typeof opts.onRestore === 'function' || typeof opts.noAds === 'boolean';
  // 2.0: this name stays on the device (the daily's own list, the suggestion when registering) – the
  // online leaderboard has its own public name (the group „Online-Rangliste“ below)
  const NAME_HINT = t('{0}–{1} Zeichen · nur auf diesem Gerät, nicht in der Online-Rangliste', NAME_MIN, NAME_MAX);

  function nameHtml() {
    if (!hasName()) return '';
    const editable = typeof opts.onName === 'function';
    return (
      '<div class="vr-name">' +
      `<label class="vr-row vr-row-name">${icon('user', null, { glow: false })}<span class="vr-row-label">${t('Name')}</span>` +
      `<input class="vr-name-in" type="text" value="${esc(name)}" maxlength="${NAME_MAX}" autocomplete="off"` +
      ` autocorrect="off" autocapitalize="off" spellcheck="false" enterkeyhint="done" aria-describedby="vr-name-hint"${editable ? '' : ' readonly'}` +
      ` aria-label="${t('Name auf diesem Gerät')}"></label>` +
      `<div class="vr-name-hint" id="vr-name-hint">${NAME_HINT}</div>` +
      '</div>'
    );
  }

  function noAdsHtml() {
    return opts.noAds === true
      ? `<div class="vr-row vr-row-info is-on">${icon('noads', null, { glow: false })}<span class="vr-row-label">${t('Werbefrei aktiv – danke!')}</span>${icon('check', null, { glow: false, cls: 'vr-row-ok' })}</div>`
      : `<div class="vr-row vr-row-info">${icon('ad', null, { glow: false })}<span class="vr-row-label">${t('Werbung nur freiwillig für Boni – selten eine kurze nach einem Tod')}</span></div>`;
  }

  function purchasesHtml() {
    if (!hasPurchases()) return '';
    return (
      `<div class="vr-set-label">${t('Käufe')}</div>` +
      '<div class="vr-set vr-set-buy">' +
      (typeof opts.onRestore === 'function'
        ? `<button type="button" class="vr-row vr-row-btn${restoring ? ' is-busy' : ''}" data-act="restore">${icon('restore', null, { glow: false })}` +
          `<span class="vr-row-label">${t('Käufe wiederherstellen')}</span>${icon('chevRight', null, { glow: false, cls: 'vr-row-go' })}</button>` +
          '<div class="vr-restore-status" aria-live="polite"></div>'
        : '') +
      `<div class="vr-noads">${noAdsHtml()}</div>` +
      '</div>'
    );
  }

  /** 2.0 global leaderboard: the „Online-Rangliste" group (only with an account on this device). */
  function onlineHtml() {
    const o = opts.online;
    if (!o || typeof opts.onDeleteOnline !== 'function') return '';
    return (
      `<div class="vr-online"><div class="vr-set-label">${t('Online-Rangliste')}</div><div class="vr-set vr-set-online">` +
      `<div class="vr-row vr-row-info">${icon('podium', null, { glow: false })}<span class="vr-row-label">${esc(o.name || '')}<small class="vr-row-sub">${t('Spieler-Code {0}', esc(o.code || '–'))}</small></span></div>` +
      `<button type="button" class="vr-row vr-row-btn is-danger" data-act="deleteOnline">${icon('close', null, { glow: false })}<span class="vr-row-label">${t('Online-Profil löschen')}</span></button>` +
      '<div class="vr-online-status" aria-live="polite"></div>' +
      '</div></div>'
    );
  }

  function patchOnline() {
    const box = root.querySelector('.vr-online');
    const html = onlineHtml();
    if (box && html) return; // still there: keep the armed / status state
    if (box) box.remove();
    const before = root.querySelector('.vr-legal') || root.querySelector('.vr-settings-panel > .vr-pause-foot');
    if (html && before) before.insertAdjacentHTML('beforebegin', html);
  }

  function onlineStatus(text) {
    const el = root.querySelector('.vr-online-status');
    if (el) el.textContent = text;
  }

  function deleteOnline(b) {
    if (deleting) return;
    if (now() > deleteArmed) {
      deleteArmed = now() + 4000;
      b.classList.add('is-armed');
      const label = b.querySelector('.vr-row-label');
      if (label) label.textContent = t('Wirklich löschen? Nochmal tippen');
      onlineStatus(t('Löscht Name, Spieler-ID und alle Online-Ergebnisse. Lokale Spielstände bleiben.'));
      clearTimer(deleteTimer);
      deleteTimer = setTimer(() => {
        deleteArmed = 0;
        b.classList.remove('is-armed');
        if (label) label.textContent = t('Online-Profil löschen');
        onlineStatus('');
      }, 4000);
      ctx.sfx('tap');
      return;
    }
    clearTimer(deleteTimer);
    deleteArmed = 0;
    deleting = true;
    b.classList.add('is-busy');
    onlineStatus(t('Wird gelöscht …'));
    ctx.sfx('tap');
    Promise.resolve(opts.onDeleteOnline())
      .catch(() => ({ ok: false }))
      .then((r) => {
        deleting = false;
        b.classList.remove('is-busy', 'is-armed');
        const label = b.querySelector('.vr-row-label');
        if (label) label.textContent = t('Online-Profil löschen');
        if (!open) return;
        if (r && r.ok) onlineStatus(t('Gelöscht.'));
        else onlineStatus(r && r.error === 'network' ? t('Keine Verbindung – bitte später nochmal') : t('Löschen gerade nicht möglich – bitte später nochmal'));
      });
  }

  function render() {
    root.className = 'vr-screen vr-settings';
    root.innerHTML =
      '<div class="vr-backdrop" aria-hidden="true"></div>' +
      '<div class="vr-scroll"><div class="vr-panel vr-settings-panel">' +
      `<header class="vr-settings-head">${icon('gear')}<h2 class="vr-settings-title">${t('EINSTELLUNGEN')}</h2></header>` +
      nameHtml() +
      settingsRowsHtml(state, { fullscreen, qualityNow: opts.qualityNow, orientation: true }) +
      purchasesHtml() +
      onlineHtml() +
      legalShown +
      `<footer class="vr-pause-foot"><button type="button" class="vr-ver" data-act="version">${versionLabel(root, () => open)}</button></footer>` +
      '</div>' +
      '<div class="vr-settings-foot">' +
      `<button type="button" class="vr-btn vr-btn-ghost vr-btn-big vr-btn-back" data-act="close">${icon('arrowLeft')}<span>${t('ZURÜCK')}</span></button>` +
      '</div></div>';
  }

  function show(settings, o) {
    const nextOpts = o && typeof o === 'object' ? o : {};
    if (open) {
      // re-sent while open (e.g. Werbefrei after a restore): patch, never steal the input focus
      opts = nextOpts;
      state = normalizeSettings(settings);
      const box = root.querySelector('.vr-noads');
      if (box) box.innerHTML = noAdsHtml();
      const input = root.querySelector('.vr-name-in');
      const pn = typeof opts.profileName === 'string' ? opts.profileName : name;
      if (input && document.activeElement !== input && pn !== name) {
        name = pn;
        input.value = pn;
      }
      for (const t of ['music', 'sfx', 'vibration', 'stickRight', 'autoAbility', 'showFps']) {
        const row = root.querySelector(`.vr-row[data-key="${t}"]`);
        if (row) row.setAttribute('aria-checked', String(state[t]));
      }
      root.querySelectorAll('[data-key="control"]').forEach((b) => b.setAttribute('aria-checked', String(b.getAttribute('data-value') === state.control)));
      root.querySelectorAll('[data-key="quality"]').forEach((b) => b.setAttribute('aria-checked', String(b.getAttribute('data-value') === state.quality)));
      root.querySelectorAll('[data-key="orientation"]').forEach((b) => b.setAttribute('aria-checked', String(b.getAttribute('data-value') === state.orientation)));
      const on = root.querySelector('.vr-seg-note[data-note="orientation"]');
      if (on) on.textContent = orientationNote(state.orientation);
      const qn = root.querySelector('.vr-seg-note[data-note="quality"]');
      if (qn) qn.textContent = qualityNote(state.quality, opts.qualityNow);
      patchVolumes(root, state);
      // a re-send without the key (e.g. after a restore) keeps the row; null removes it
      if ('fullscreen' in opts) patchFullscreen(fullscreenOf(opts));
      patchOnline();
      patchLegal();
      return;
    }
    opts = nextOpts;
    state = normalizeSettings(settings);
    fullscreen = fullscreenOf(opts);
    legalShown = legalHtml(opts);
    name = typeof opts.profileName === 'string' ? opts.profileName : '';
    restoring = false;
    clearTimer(leaveTimer);
    render();
    root.hidden = false;
    open = true;
    armedAt = now() + ARM_MS;
    debugTaps.reset();
    ctx.changed();
  }

  function hide() {
    if (!open) return;
    commitName(); // a name typed without Enter still counts
    open = false;
    const input = root.querySelector('.vr-name-in');
    if (input && document.activeElement === input) input.blur();
    root.classList.add('is-leaving');
    clearTimer(leaveTimer);
    leaveTimer = setTimer(() => {
      if (open) return;
      root.hidden = true;
      root.textContent = '';
    }, LEAVE_MS);
    ctx.changed();
  }

  function closeAction() {
    if (!open) return;
    const cb = opts.onClose;
    ctx.sfx('close');
    hide();
    if (typeof cb === 'function') cb();
  }

  /** "Vollbild": flips at once (browsers need the gesture), main.js re-sends the real state. */
  function toggleFullscreen(row) {
    const on = !(row.getAttribute('aria-checked') === 'true');
    fullscreen = on;
    row.setAttribute('aria-checked', String(on));
    ctx.sfx('toggle');
    if (typeof opts.onSetting === 'function') opts.onSetting('fullscreen', on);
  }

  function nameHint(text, kind) {
    const el = root.querySelector('.vr-name-hint');
    if (!el) return;
    el.textContent = text;
    el.className = 'vr-name-hint' + (kind ? ' is-' + kind : '');
  }

  /** Sanitises the typed name; a valid new one goes to onName, an invalid one is reverted. */
  function commitName() {
    const input = root.querySelector('.vr-name-in');
    if (!input || !open || typeof opts.onName !== 'function') return;
    const raw = input.value;
    const clean = sanitizeName(raw);
    if (!clean) {
      input.value = name;
      if (raw.trim() !== name) nameHint(t('Mindestens {0} Zeichen: Buchstaben, Ziffern, - _ .', NAME_MIN), 'warn');
      return;
    }
    input.value = clean;
    if (clean === name) return;
    name = clean;
    const res = opts.onName(clean);
    if (isFailure(res)) nameHint(t('Name konnte nicht gespeichert werden'), 'warn');
    else nameHint(t('Gespeichert'), 'ok');
  }

  function restore(btn) {
    if (restoring || typeof opts.onRestore !== 'function') return;
    const status = root.querySelector('.vr-restore-status');
    const say = (text, kind) => {
      if (status) {
        status.textContent = text;
        status.className = 'vr-restore-status is-on' + (kind ? ' is-' + kind : '');
      }
    };
    let res;
    try {
      res = opts.onRestore();
    } catch {
      res = false;
    }
    const done = (v) => {
      restoring = false;
      if (!open) return;
      btn.classList.remove('is-busy');
      if (isFailure(v)) say(t('Wiederherstellen fehlgeschlagen – bitte später erneut versuchen.'), 'warn');
      else if (Array.isArray(v)) say(v.length ? t('Wiederhergestellt: {0}', productNames(v)) : t('Keine Käufe gefunden.'), v.length ? 'ok' : '');
      else say(t('Käufe geprüft.'), 'ok');
    };
    if (isThenable(res)) {
      restoring = true;
      btn.classList.add('is-busy');
      say(t('Käufe werden geprüft …'));
      res.then(done, () => done(false));
    } else done(res);
  }

  root.addEventListener('click', (e) => {
    // „Rechtliches“ links open the page in a new tab / the browser (the tap that opened the screen does not)
    const link = e.target.closest('a.vr-row-link');
    if (link && root.contains(link)) {
      if (!open || now() < armedAt) e.preventDefault();
      else ctx.sfx('tap');
      return;
    }
    if (!open || now() < armedAt) return;
    const b = e.target.closest('button');
    if (!b || !root.contains(b)) return;
    const act = b.getAttribute('data-act');
    if (act === 'close') return closeAction();
    if (act === 'privacy') {
      ctx.sfx('tap');
      if (typeof opts.onPrivacyOptions === 'function') opts.onPrivacyOptions();
      return;
    }
    if (act === 'version') {
      ctx.sfx('tap');
      if (debugTaps.tap() && typeof opts.onDebug === 'function') opts.onDebug();
      return;
    }
    if (act === 'restore') {
      ctx.sfx('tap');
      return restore(b);
    }
    if (act === 'deleteOnline') return deleteOnline(b);
    if (b.getAttribute('data-key') === 'fullscreen') return toggleFullscreen(b);
    const change = applySettingClick(root, b, state);
    ctx.sfx(change ? 'toggle' : 'tap');
    if (change && typeof opts.onSetting === 'function') opts.onSetting(change.key, change.value);
  });
  root.addEventListener('contextmenu', (e) => {
    if (!(e.target && e.target.tagName === 'INPUT')) e.preventDefault();
  });
  root.addEventListener('change', (e) => {
    if (e.target && e.target.classList && e.target.classList.contains('vr-name-in')) commitName();
    else if (open && e.target && e.target.classList && e.target.classList.contains('vr-vol')) ctx.sfx('tap'); // preview at the new level
  });
  root.addEventListener('keydown', (e) => {
    const t = e.target;
    if (!t || !t.classList || !t.classList.contains('vr-name-in')) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      t.blur(); // → change → commitName
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      t.value = name;
      t.blur();
    }
  });
  root.addEventListener('input', (e) => {
    const t = e.target;
    if (t && t.classList && t.classList.contains('vr-name-in')) nameHint(NAME_HINT, '');
    const change = open ? applyVolumeInput(root, t, state) : null;
    if (change && typeof opts.onSetting === 'function') opts.onSetting(change.key, change.value);
  });

  function onKey(e) {
    if (!open) return false;
    if (e.key === 'Escape' || e.key === 'Backspace') {
      if (!e.repeat) closeAction();
      return true;
    }
    return false;
  }

  return {
    show,
    hide,
    back: () => (open ? (closeAction(), true) : false),
    isOpen: () => open,
    onKey,
  };
}
