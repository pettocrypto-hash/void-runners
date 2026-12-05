// AdService of the Android app: Google AdMob (@capacitor-community/admob) with Google's UMP consent
// form (GDPR). Same interface and rules as the mock in src/services/ads.js (ARCHITECTURE §14.1, §15.5);
// main.js loads this module instead of the mock inside the native app (src/native/native.js).
//
//   createAdService({ isNoAds() → boolean, onShow?(kind, placement), onClose?(kind, result), busy?() → boolean })
//     → the mock's AdService plus start() and hidesPage: true
//
// - start(): the consent flow first – requestConsentInfo(), then showConsentForm() while the status is
//   REQUIRED – and only once the consent info allows ad requests (canRequestAds) AdMob.initialize() and
//   the first preloads (2.0 audit: Google's UMP order; before, the SDK started ahead of the consent).
//   AndroidManifest.xml sets DELAY_APP_MEASUREMENT_INIT, so the SDK measures nothing before it is
//   started. main.js calls start() on a calm screen (results, menu), never during a run: the form is a
//   dialog over the game. With Werbefrei it does nothing at all – the SDK is never started (as the
//   privacy policy says). A consent given later (showPrivacyOptions) starts it then.
// - Ads load only while the consent info reports canRequestAds. Debug builds (window.Capacitor.DEBUG)
//   and CONFIG.native.admob.testing use Google's test units (cfg.test) and also load when the consent
//   request failed, so the flow stays testable; release builds use the real units and never skip the
//   consent.
// - One rewarded and one interstitial ad stay preloaded (a failed load retries after 15 s … 5 min, so
//   does a failed AdMob.initialize() – 2.0 review: nothing else would try it again in that session).
//   rewardedAvailable() → a rewarded ad is ready (or Werbefrei); the UI hides ad buttons otherwise.
// - 2.1.3: no ad loads while busy() is true (main.js: the run is in play). Loading one – the download, the
//   SDK's own WebView, the video – made the game stutter right after a revive video, in the middle of the
//   fight. The load waits (waiting → true) until main.js calls refill() on a calm screen.
// - showRewarded → true only when the SDK reported the reward (its show call resolves, or the Rewarded
//   event) before the ad ended; false on FailedToShow, a dismissal without reward or when nothing is
//   loaded. Werbefrei: true at once, without a video (as the mock). Each ad ends once (onClose once).
// - When an ad ends (2.0 audit): on the SDK's Dismissed (a rewarded one REWARD_GRACE_MS later – the
//   Rewarded event may trail it) or FailedToShow – never on the page's visibility. AdMob's activity is
//   translucent: MainActivity is only paused under it, and an interruption (screen off, a call, another
//   app) makes the page hidden and visible again while the video still plays – ending it then cost the
//   player a reward they went on to watch. Should the SDK's close never come, the activity resuming
//   again (the App plugin's 'resume': MainActivity resumes only once the ad's activity is gone) ends it
//   after RESUME_END_MS with what it earned; a 'pause' after such a resume (one that arrived before the
//   ad covered the activity) cancels that. Without the App plugin's events the page visible again for
//   VISIBLE_END_MS is the last resort. hidesPage: true – main.js keeps a pending revive open while the
//   page is hidden and persists the death itself; it also keeps the game silent during the ad
//   (onShow / onClose).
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
const RESUME_END_MS = 2500; // the activity is resumed again (the ad's activity is gone) but no close came
const VISIBLE_END_MS = 90000; // without the App plugin's events: the page visible again this long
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
  const isBusy = typeof o.busy === 'function' ? o.busy : null;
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
  let sdk = null; // AdMob.initialize() → Promise<boolean>, started once ads may be requested
  let sdkTries = 0; // failed AdMob.initialize() calls in a row (the RETRY_MS backoff)
  let sdkTimer = 0;
  let destroyed = false;
  let consent = null; // the latest AdmobConsentInfo (null: not asked yet, or the request failed)
  let consentFailed = false;
  let appEvents = 0; // App plugin listeners in place ('pause' + 'resume' → 2)
  let current = null; // the ad on screen: { kind, placement, rewarded, done, closing, resolve, timer }
  const slots = {
    rewarded: { loaded: false, loading: false, tries: 0, timer: 0 },
    interstitial: { loaded: false, loading: false, tries: 0, timer: 0 },
  };
  const handles = [];
  let waiting = false; // a load was put off while the game was busy (refill() runs it)

  /** 2.1.3: the run is in play – nothing loads now (see the header). */
  function busy() {
    if (!isBusy) return false;
    try {
      return isBusy() === true;
    } catch {
      return false;
    }
  }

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

  /** Starts the Mobile Ads SDK once – only ever after the consent flow allowed ad requests. */
  function initSdk() {
    if (!sdk) {
      let p;
      try {
        p = P.AdMob.initialize({ initializeForTesting: testing });
      } catch (err) {
        p = Promise.reject(err);
      }
      sdk = Promise.resolve(p).then(
        () => {
          sdkTries = 0;
          return !destroyed;
        },
        (err) => {
          warn('initialize', err);
          sdk = null;
          // tried again after the backoff: preload() otherwise runs only after an ad ended or the privacy
          // options – with no ad loaded, none can end (2.0 review: no ads until the app restarted)
          const wait = RETRY_MS[Math.min(sdkTries, RETRY_MS.length - 1)];
          sdkTries++;
          clearTimer(sdkTimer);
          if (!destroyed) sdkTimer = setTimer(preload, wait);
          return false;
        },
      );
    }
    return sdk;
  }

  function load(kind) {
    const s = slots[kind];
    if (s.loaded || s.loading || !units[kind] || !canRequest() || noAds()) return;
    if (busy()) {
      waiting = true; // also a retry that came due during the run
      return;
    }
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
    if (!canRequest() || noAds()) return;
    if (busy()) {
      waiting = true;
      return;
    }
    waiting = false;
    initSdk().then((ok) => {
      if (!ok) return;
      load('rewarded');
      load('interstitial');
    });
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

  /** Ends ad `c` after ms with what it earned by then (replaces an end planned before). */
  function endIn(c, ms) {
    clearTimer(c.timer);
    c.timer = setTimer(() => finish(c, c.rewarded), ms);
  }

  function dismissed(kind) {
    const c = current;
    if (!c || c.kind !== kind || c.done) return;
    c.closing = true;
    if (kind === 'rewarded') endIn(c, REWARD_GRACE_MS);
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
      const c = { kind, placement, rewarded: false, done: false, closing: false, resolve, timer: 0 };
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
          if (kind === 'rewarded' && !c.done) c.rewarded = true;
        },
        (err) => failed(kind, err),
      );
    });
  }

  /** MainActivity paused: the ad's activity covers it – an end planned by a resume before is off. */
  function onAppPause() {
    const c = current;
    if (!c || c.done || c.closing) return;
    clearTimer(c.timer);
    c.timer = 0;
  }

  /** MainActivity resumed: the ad's activity is gone – its close is due, else the ad ends here. */
  function onAppResume() {
    const c = current;
    if (!c || c.done || c.closing) return;
    endIn(c, RESUME_END_MS);
  }

  /**
   * The page is visible again while an ad counts as open. An interrupted ad goes on playing on top of
   * the visible page, so this ends nothing while the App plugin reports the activity's resume; without
   * those events it is the last resort, after VISIBLE_END_MS.
   */
  function onVisibility() {
    const c = current;
    if (!c || c.done || c.closing || appEvents >= 2 || document.visibilityState !== 'visible') return;
    if (!c.timer) endIn(c, VISIBLE_END_MS);
  }
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisibility);

  function listen(plugin, event, fn, onReady) {
    let p;
    try {
      p = plugin.addListener(event, fn);
    } catch (err) {
      p = Promise.reject(err);
    }
    Promise.resolve(p).then(
      (h) => {
        if (destroyed && h && typeof h.remove === 'function') h.remove();
        else if (h) {
          handles.push(h);
          if (onReady) onReady();
        }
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
        listen(P.AdMob, R.Rewarded, () => {
          if (current && current.kind === 'rewarded' && !current.done) current.rewarded = true;
        });
        listen(P.AdMob, R.Dismissed, () => dismissed('rewarded'));
        listen(P.AdMob, R.FailedToShow, (err) => failed('rewarded', err));
        listen(P.AdMob, I.Dismissed, () => dismissed('interstitial'));
        listen(P.AdMob, I.FailedToShow, (err) => failed('interstitial', err));
        if (P.App && typeof P.App.addListener === 'function') {
          const ready = () => appEvents++;
          listen(P.App, 'pause', onAppPause, ready);
          listen(P.App, 'resume', onAppResume, ready);
        }
        // consent first (Google's UMP order): preload() starts the SDK only once requests are allowed
        await askConsent();
        preload();
      })
      .catch((err) => warn('start', err));
    return started;
  }

  return {
    hidesPage: true,
    start,
    /** A load is waiting for a calm screen (2.1.3). */
    get waiting() {
      return waiting;
    },
    /** The screen is calm again: loads what was put off while the run was in play. */
    refill() {
      if (destroyed || !waiting || !P) return;
      preload();
    },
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
            if (canRequest()) preload(); // a consent given now starts the SDK
          },
          (err) => warn('privacy options', err),
        );
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      if (current) finish(current, false);
      for (const s of Object.values(slots)) clearTimer(s.timer);
      clearTimer(sdkTimer);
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
