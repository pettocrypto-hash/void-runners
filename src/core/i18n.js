// VOID RUNNERS 2.0 – languages: German and English (user request 02.12.2026).
//
//   import { t, LANG, NUM } from './core/i18n.js';
//   t('Besiege den Boss von {0}', zoneName)   // → the English text when LANG is 'en', else the German one
//
// - The language is fixed for a page load: the profile's choice (settings.lang 'de' | 'en'), else the
//   device's language (a German device German, every other device English). Changing it in the menu's
//   settings saves and reloads (main.js) – no screen has to re-render live, and texts built when a
//   module loads (config.js, constant tables) are right from the start.
// - Every display text goes through t(german, ...args). The English dictionary (src/i18n/en.js) is
//   keyed by the German text; {0} {1} … are filled from args, every other {placeholder} ({n} of the
//   mission texts) stays for the code that fills it. A missing translation shows the German text –
//   tests/i18n.test.mjs keeps the dictionary complete and finds texts that skip t().
// - NUM: number format of the language (thousands / decimal separator, the percent sign's spacing).
// - Outside a browser (node tests and tools, the leaderboard worker) the language is German unless
//   VR_LANG=en is set (the English checks of tests/i18n.test.mjs). A development host may force it
//   with ?lang=de / ?lang=en (the German store screenshots: tools/store-shots.mjs).
import EN from '../i18n/en.js';
import { isDevHost } from './host.js';

export const LANGS = Object.freeze(['de', 'en']);
const SAVE_KEYS = ['voidrunners.save', 'voidrunners.save.bak']; // = meta/profile.js SAVE_KEY (+ backup)

/** 'de' | 'en' | 'auto' – a setting value as the profile keeps it. */
export function langSetting(v) {
  return v === 'de' || v === 'en' ? v : 'auto';
}

function savedChoice() {
  try {
    const ls = globalThis.localStorage;
    if (!ls) return null;
    for (const key of SAVE_KEYS) {
      const raw = ls.getItem(key);
      if (!raw) continue;
      const p = JSON.parse(raw);
      const v = p && p.settings ? p.settings.lang : undefined;
      if (v === 'de' || v === 'en') return v;
      if (p && p.settings) return null; // a readable save that chose 'auto'
    }
  } catch {
    // unreadable storage: the device decides
  }
  return null;
}

/** The device's language: German for a German device, English for every other. */
export function deviceLang() {
  try {
    const nav = globalThis.navigator;
    const list = nav && Array.isArray(nav.languages) && nav.languages.length ? nav.languages : [nav && nav.language];
    const first = String(list[0] || '');
    return /^de(\b|-|_)/i.test(first) ? 'de' : 'en';
  } catch {
    return 'de';
  }
}

function detect() {
  if (typeof globalThis.window === 'undefined') {
    const env = typeof process !== 'undefined' && process && process.env ? process.env.VR_LANG : undefined;
    return env === 'en' ? 'en' : 'de';
  }
  // a development host may force the language with ?lang=de / ?lang=en (store screenshots, checks)
  try {
    if (isDevHost()) {
      const q = new URLSearchParams(globalThis.location.search).get('lang');
      if (q === 'de' || q === 'en') return q;
    }
  } catch {
    // no location: the profile or the device decides
  }
  return savedChoice() || deviceLang();
}

/** The language of this page load. */
export const LANG = detect();
export const IS_EN = LANG === 'en';

const DICT = IS_EN ? EN : null;
const hasOwn = Object.prototype.hasOwnProperty;

/**
 * The display text in the page's language: `de` itself (German) or its English translation, with
 * {0} {1} … replaced by args (null / undefined → '').
 */
export function t(de, ...args) {
  let s = de;
  if (DICT !== null && typeof de === 'string' && hasOwn.call(DICT, de)) s = DICT[de];
  if (args.length > 0 && typeof s === 'string') s = s.replace(/\{(\d)\}/g, (m, i) => (args[i] === undefined || args[i] === null ? '' : String(args[i])));
  return s;
}

/** Number format of the page's language. */
export const NUM = Object.freeze(
  IS_EN ? { thousands: ',', decimal: '.', pct: '%', million: 'M', locale: 'en-US' } : { thousands: '.', decimal: ',', pct: ' %', million: ' Mio.', locale: 'de-DE' },
);
