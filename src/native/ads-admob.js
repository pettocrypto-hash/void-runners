// AdService of the Android app: Google AdMob (@capacitor-community/admob) with Google's UMP consent
// form (GDPR). Same interface and rules as the mock in src/services/ads.js (ARCHITECTURE §14.1, §15.5);
// main.js loads this module instead of the mock inside the native app (src/native/native.js).
//
//   createAdService({ isNoAds() → boolean, onShow?(kind, placement), onClose?(kind, result) })
//     → the mock's AdService plus start() and hidesPage: true
//
// - start(): AdMob.initialize(), the consent flow – requestConsentInfo(), then showConsentForm() while
//   the status is REQUIRED – and the first preloads. main.js calls it on a calm screen (results, menu),
//   never during a run: the form is a dialog over the game. Nothing loads before. With Werbefrei it
//   does nothing at all – the SDK never starts (as the privacy policy says).
// - Ads load only while the consent info reports canRequestAds. Debug builds (window.Capacitor.DEBUG)
//   and CONFIG.native.admob.testing use Google's test units (cfg.test) and also load when the consent
//   request failed, so the flow stays testable; release builds use the real units and never skip the
//   consent.
// - One rewarded and one interstitial ad stay preloaded (a failed load retries after 15 s … 5 min).
//   rewardedAvailable() → a rewarded ad is ready (or Werbefrei); the UI hides ad buttons otherwise.
// - showRewarded → true only when the SDK reported the reward (its show call resolves, or the Rewarded
//   event); false on FailedToShow, a dismissal without reward or when nothing is loaded. Werbefrei:
//   true at once, without a video (as the mock).
// - The SDK's activity covers the WebView, so the page goes hidden for every ad (hidesPage: true –
//   main.js keeps a pending revive open meanwhile and persists the death itself). Should the SDK's
//   closing event never arrive, the page turning visible again ends the ad after VISIBLE_END_MS.
// - interstitialDue(ctx): the mock's rule, and only while an interstitial is loaded (the counter keeps
//   running otherwise, and the next death gets one).
// - privacyOptionsRequired() → privacyOptionsRequirementStatus === 'REQUIRED' (main.js then adds the
//   settings row „Datenschutz-Einstellungen (Werbung)“); showPrivacyOptions() opens the UMP privacy
//   options form and re-reads the consent info – a revoked consent stops further loads.
// - back() → false: while an ad shows, its own activity takes Back.

import { CONFIG } from '../config.js';
import { AD_PLACEMENTS, isInterstitialDue } from '../services/ads.js';
import { loadPlugins } from './native.js';
import { clearTimer, setTimer } from '../core/timers.js';

export { AD_PLACEMENTS, isInterstitialDue };

const RETRY_MS = [15000, 30000, 60000, 120000, 300000];
const REWARD_GRACE_MS = 300; // the Rewarded event may trail Dismissed by a few ms
const VISIBLE_END_MS = 2500;
const DEBUG_GEOGRAPHY_EEA = 1; // AdmobConsentDebugGeography.EEA (honoured on registered test devices only)

const isObj = (v) => v !== null && typeof v === 'object';

function warn(what, err) {
  console.warn('[VOID RUNNERS] AdMob ' + what + ':', err && err.message ? err.message : err);
}

export function createAdService(opts) {
  const o = isObj(opts) ? opts : {};
  const isNoAds = typeof o.isNoAds === 'function' ? o.isNoAds : () => false;
  const onShow = typeof o.onShow === 'function' ? o.onShow : null;
  const onClose = typeof o.onClose === 'function' ? o.onClose : null;
  const cfg = isObj(CONFIG.native) && isObj(CONFIG.native.admob) ? CONFIG.native.admob : {};
  // a debug build (Capacitor sets DEBUG for debuggable APKs) never requests real ads: tapping them
  // while developing counts as invalid traffic and can get the AdMob account suspended
  const debugBuild = !!(globalThis.window && globalThis.window.Capacitor && globalThis.window.Capacitor.DEBUG === true);
  const testing = cfg.testing === true || debugBuild;
  const unit = (kind) => {
    const set = testing && isObj(cfg.test) ? cfg.test : cfg;
    return typeof set[kind] === 'string' ? set[kind] : '';
  };
  const units = { rewarded: unit('rewarded'), interstitial: unit('interstitial') };

  let P = null; // the plugins, once start() has loaded them
  let started = null;
  let destroyed = false;
  let consent = null; // the latest AdmobConsentInfo (null: not asked yet, or the request failed)
  let consentFailed = false;
  let current = null; // the ad on screen: { kind, placement, rewarded, done, resolve, timer }
  const slots = {
    rewarded: { loaded: false, loading: false, tries: 0, timer: 0 },
    interstitial: { loaded: false, loading: false, tries: 0, timer: 0 },
  };
  const handles = [];

  function noAds() {
    try {
      return !!isNoAds();
    } catch {
      return false; // a broken callback must not grant rewards for free
    }
  }

  function canRequest() {
    if (destroyed || !P) return false;
    if (consent && consent.canRequestAds === true) return true;
    return testing && consentFailed;
  }

  function load(kind) {
    const s = slots[kind];
    if (s.loaded || s.loading || !units[kind] || !canRequest() || noAds()) return;
    s.loading = true;
    clearTimer(s.timer);
    const opt = { adId: units[kind], immersiveMode: true };
    let p;
    try {
      p = kind === 'rewarded' ? P.AdMob.prepareRewardVideoAd(opt) : P.AdMob.prepareInterstitial(opt);
    } catch (err) {
      p = Promise.reject(err);
    }
    Promise.resolve(p).then(
      () => {
        s.loading = false;
        s.loaded = !destroyed;
        s.tries = 0;
      },
      (err) => {
        s.loading = false;
        s.loaded = false;
        warn(kind + ' not loaded', err);
        const wait = RETRY_MS[Math.min(s.tries, RETRY_MS.length - 1)];
        s.tries++;
        if (!destroyed) s.timer = setTimer(() => load(kind), wait);
      },
    );
  }

  function preload() {
    load('rewarded');
    load('interstitial');
  }

  function finish(c, result) {
    if (!c || c.done) return;
    c.done = true;
    clearTimer(c.timer);
    if (current === c) current = null;
    const value = c.kind === 'rewarded' ? result === true : undefined;
    if (onClose) {
      try {
        onClose(c.kind, value);
      } catch (err) {
        console.error('[ads] onClose failed', err);
      }
    }
    c.resolve(value);
    preload();
  }

  function dismissed(kind) {
    const c = current;
    if (!c || c.kind !== kind || c.done) return;
    clearTimer(c.timer);
    if (kind === 'rewarded') c.timer = setTimer(() => finish(c, c.rewarded), REWARD_GRACE_MS);
    else finish(c);
  }

  function failed(kind, err) {
    const c = current;
    if (!c || c.kind !== kind || c.done) return;
    warn(kind + ' not shown', err);
    finish(c, false);
  }

  function show(kind, placement) {
    return new Promise((resolve) => {
      const c = { kind, placement, rewarded: false, done: false, resolve, timer: 0 };
      current = c;
      slots[kind].loaded = false;
      if (onShow) {
        try {
          onShow(kind, placement);
        } catch (err) {
          console.error('[ads] onShow failed', err);
        }
      }
      let p;
      try {
        p = kind === 'rewarded' ? P.AdMob.showRewardVideoAd() : P.AdMob.showInterstitial();
      } catch (err) {
        p = Promise.reject(err);
      }
      // the rewarded show call resolves only when the reward is earned (never on a plain dismissal)
      Promise.resolve(p).then(
        () => {
          if (kind === 'rewarded') c.rewarded = true;
        },
        (err) => failed(kind, err),
      );
    });
  }

  /** The page is visible again while an ad still counts as open: the SDK's close never arrived. */
  function onVisibility() {
    const c = current;
    if (!c || c.done || document.visibilityState !== 'visible') return;
    clearTimer(c.timer);
    c.timer = setTimer(() => finish(c, c.rewarded), VISIBLE_END_MS);
  }
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisibility);

  function listen(event, fn) {
    Promise.resolve(P.AdMob.addListener(event, fn)).then(
      (h) => {
        if (destroyed && h && typeof h.remove === 'function') h.remove();
        else if (h) handles.push(h);
      },
      (err) => warn('listener ' + event, err),
    );
  }

  async function askConsent() {
    try {
      let info = await P.AdMob.requestConsentInfo(testing ? { debugGeography: DEBUG_GEOGRAPHY_EEA } : undefined);
      if (isObj(info) && info.status === 'REQUIRED' && info.isConsentFormAvailable !== false) info = await P.AdMob.showConsentForm();
      consent = isObj(info) ? info : null;
      consentFailed = consent === null;
    } catch (err) {
      warn('consent', err);
      consentFailed = true;
    }
  }

  function start() {
    if (started) return started;
    // Werbefrei: the ad SDK is never started (the privacy policy promises it from the next start on)
    if (noAds()) return Promise.resolve();
    started = loadPlugins()
      .then(async (plugins) => {
        if (destroyed) return;
        P = plugins;
        const R = P.RewardAdPluginEvents;
        const I = P.InterstitialAdPluginEvents;
        listen(R.Rewarded, () => {
          if (current && current.kind === 'rewarded') current.rewarded = true;
        });
        listen(R.Dismissed, () => dismissed('rewarded'));
        listen(R.FailedToShow, (err) => failed('rewarded', err));
        listen(I.Dismissed, () => dismissed('interstitial'));
        listen(I.FailedToShow, (err) => failed('interstitial', err));
        await P.AdMob.initialize({ initializeForTesting: testing });
        await askConsent();
        preload();
      })
      .catch((err) => warn('start', err));
    return started;
  }

  return {
    hidesPage: true,
    start,
    rewardedAvailable(placement) {
      if (destroyed || AD_PLACEMENTS.indexOf(placement) < 0) return false;
      if (noAds()) return true;
      return !current && slots.rewarded.loaded;
    },
    showRewarded(placement) {
      if (destroyed || AD_PLACEMENTS.indexOf(placement) < 0) return Promise.resolve(false);
      if (noAds()) return Promise.resolve(true);
      if (current || !slots.rewarded.loaded) return Promise.resolve(false);
      return show('rewarded', placement);
    },
    interstitialDue(ctx) {
      return slots.interstitial.loaded && !current && isInterstitialDue(ctx, { noAds: noAds(), ads: CONFIG.ads });
    },
    showInterstitial() {
      if (destroyed || noAds() || current || !slots.interstitial.loaded) return Promise.resolve();
      return show('interstitial', null).then(() => undefined);
    },
    isShowing() {
      return !!current;
    },
    back() {
      return false;
    },
    privacyOptionsRequired() {
      return !!consent && consent.privacyOptionsRequirementStatus === 'REQUIRED';
    },
    showPrivacyOptions() {
      if (!P || destroyed) return Promise.resolve();
      return Promise.resolve(P.AdMob.showPrivacyOptionsForm())
        .then(() => P.AdMob.requestConsentInfo())
        .then(
          (info) => {
            if (isObj(info)) consent = info;
            if (canRequest()) preload();
          },
          (err) => warn('privacy options', err),
        );
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      if (current) finish(current, false);
      for (const s of Object.values(slots)) clearTimer(s.timer);
      for (const h of handles.splice(0)) {
        try {
          h.remove();
        } catch {
          // already gone
        }
      }
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisibility);
    },
  };
}
