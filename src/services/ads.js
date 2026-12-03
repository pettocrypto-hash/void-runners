// AdService (ARCHITECTURE §14.1, §14.6): fixed interface, mock implementation. Fair by design:
// rewarded ads are always optional, the interstitial is rare (rules below), with "Werbefrei"
// rewards come instantly and no interstitial ever shows. The mock draws a full-screen overlay
// „WERBUNG (Demo)“ with a countdown ring (CONFIG.ads.mockSeconds) – no network, no tracking.
// It never pauses the game itself (main.js pauses) and brings its own small stylesheet.
//
//   createAdService({ isNoAds() → boolean, onShow?(kind, placement), onClose?(kind, result),
//                     root = document.body,
//                     ads?, doc?, win?, timers?, now? })        (last five: tests / previews)
//     → { rewardedAvailable(placement) → boolean,     placement 'revive' | 'double' | 'reroll'
//         showRewarded(placement) → Promise<boolean>,   true = give the reward
//         interstitialDue({ outcome, runs, runsSinceInterstitial, daily }) → boolean,
//         showInterstitial() → Promise<void>,
//         isShowing() → boolean, back() → boolean (closes an open ad like ✕; Back button),
//         privacyOptionsRequired() → boolean,   stage 4 (§15.5): the settings need a lasting row
//                                      „Datenschutz-Einstellungen (Werbung)“ (the mock: false)
//         showPrivacyOptions() → Promise,       opens the ad SDK's consent form (the mock: nothing)
//         destroy(), hidesPage? }      hidesPage: a native adapter's flag (see the adapter notes);
//                                      the in-page mock has none
//   isInterstitialDue(ctx, { noAds, ads }?) → boolean    the pure rule (also used by the service)
//   AD_PLACEMENTS = ['revive', 'double', 'reroll']
//
// Rules (ARCHITECTURE §14.1):
// - Rewarded: always optional; the reward only after the countdown ran out – closing early (✕,
//   Escape, back()) = no reward, the overlay says so („Belohnung erst nach Ablauf“). With no-ads:
//   resolves true at once, no overlay, no onShow. Unknown placement or an ad already open → false.
// - Interstitial: interstitialDue is true only when outcome === 'dead', not daily, no no-ads,
//   runs >= ads.interstitialMinRuns and runsSinceInterstitial >= ads.interstitialEvery.
//   runs = runs finished BEFORE this one (profile.stats.runs − 1 once applyRunResult booked the
//   run) → never during a new player's first interstitialMinRuns runs; the one-time starter offer
//   never follows an interstitial directly (main.js skips the auto popup in the menu visit right
//   after one – the offer comes on the next visit); runsSinceInterstitial =
//   profile.ads.runsSinceInterstitial, which applyRunResult already counted up for this run and
//   progression.noteInterstitial(profile) resets after an interstitial → at most one every
//   interstitialEvery runs (with the defaults: after runs 4, 7, 10 … of a player who always dies).
//   Shown when the results screen is left, never on top of it. With no-ads it resolves at once.
// - The mock closes by itself shortly after the countdown (✓ state). ✕ / Escape work any time
//   (armed 300 ms after opening, so the tap that opened the ad cannot close it).
// - Keyboard: a window keydown listener (capture) swallows every key while an ad is open, so
//   nothing reaches the game or the screen below. Create the service BEFORE createUI() so this
//   guard runs before the UI's own capture listener.
//
// Store adapter (later, Capacitor app): replace the mock body of showRewarded / showInterstitial,
// keep the interface and the rules above.
// - Plugins: the game has no build step, so `import … from '@capacitor-community/admob'` cannot
//   resolve in the browser. Load the plugin from src/native/plugins.js (re-exports only, bundled into
//   www/ with esbuild after each build:www – README checklist) via `await import('../native/plugins.js')`,
//   and only when window.Capacitor exists; the web version never loads it and keeps this mock.
// - Google AdMob via @capacitor-community/admob (src/native/ads-admob.js): the UMP consent flow first
//   (AdMob.requestConsentInfo() → showConsentForm() when required – GDPR, plus ATT on iOS), and
//   AdMob.initialize() only once the consent info reports canRequestAds (Google's UMP order; the
//   manifest delays the SDK's app measurement until then); load and show ads only while it does. Then per ad
//   AdMob.prepareRewardVideoAd({ adId }) → AdMob.showRewardVideoAd(); resolve true only on the
//   RewardAdPluginEvents.Rewarded event, false on Dismissed without reward / FailedToLoad /
//   FailedToShow. Interstitial: prepareInterstitial({ adId }) → showInterstitial(), resolve on
//   InterstitialAdPluginEvents.Dismissed or a failure. Preload the next ad after each show.
// - rewardedAvailable() then reports whether an ad is loaded (fill rate < 100 %); the UI hides the
//   ad buttons when it is false – never a button that leads to "no ad available".
// - A native SDK shows its ads in an activity of its own over the WebView: such an adapter sets
//   `hidesPage: true` on the service. main.js then lets `hidden` during the revive video wait for
//   the ad's result (instead of booking the death at once, as it does for this in-page mock) – it
//   therefore persists the pending death itself before showing the ad (the app may be killed while
//   the ad runs); `pagehide` always books the death. AdMob's activity is translucent: the page may
//   stay visible under it and turns hidden only on an interruption, so an ad ends on the SDK's own
//   events, never on the page's visibility (2.0 audit), and main.js silences the game meanwhile
//   (onShow / onClose).
// - Consent must stay changeable and revocable: keep privacyOptionsRequirementStatus from
//   requestConsentInfo(); privacyOptionsRequired() returns true for 'REQUIRED' (main.js then adds the
//   settings row „Datenschutz-Einstellungen (Werbung)“) and showPrivacyOptions() opens
//   AdMob.showPrivacyOptionsForm(), resolving when it closes (then re-read canRequestAds).
// - Use test ad unit ids in development; real ids only in release builds. No-ads stays a profile
//   flag (PurchaseService), checked here through isNoAds().
// - On the web/PWA build there is no ad network: keep this mock or switch rewarded placements off.
import { CONFIG } from '../config.js';
import { t } from '../core/i18n.js';

export const AD_PLACEMENTS = Object.freeze(['revive', 'double', 'reroll']);

const STYLE_ID = 'vr-ad-style';
const ARM_MS = 300; // ✕ ignores taps this long after opening (the opening tap)
const DONE_HOLD_MS = 650; // ✓ state visible before the overlay closes by itself
const FADE_MS = 170; // closing fade (.is-closing), then the element leaves the DOM
const TICK_MS = 100;
const RING_LEN = 339.29; // 2π × r (54)
const PLACEMENT_TEXT = { revive: t('Wiederbeleben'), double: t('Credits verdoppeln'), reroll: t('Gratis neu mischen') };

const styleUsers = new WeakMap(); // document → number of live services (the style goes with the last)
let overlaySeq = 0;

function isObj(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function count(v) {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0;
}

export function isInterstitialDue(ctx, opts) {
  const c = isObj(ctx) ? ctx : {};
  const o = isObj(opts) ? opts : {};
  const ads = isObj(o.ads) ? o.ads : CONFIG.ads;
  if (o.noAds === true) return false;
  if (c.outcome !== 'dead' || c.daily === true) return false;
  const minRuns = count(ads.interstitialMinRuns);
  const every = Math.max(1, count(ads.interstitialEvery));
  return count(c.runs) >= minRuns && count(c.runsSinceInterstitial) >= every;
}

function defaultNow() {
  const p = globalThis.performance;
  return p && typeof p.now === 'function' ? p.now() : Date.now();
}

const CSS = `
.vr-ad{position:fixed;inset:0;z-index:1000;display:flex;align-items:center;justify-content:center;box-sizing:border-box;
padding:calc(env(safe-area-inset-top,0px) + 76px) calc(env(safe-area-inset-right,0px) + 16px) calc(env(safe-area-inset-bottom,0px) + 24px) calc(env(safe-area-inset-left,0px) + 16px);
background:radial-gradient(120% 80% at 50% 38%,#170b38 0%,#07040f 62%,#030208 100%);color:#e8f6ff;
font:500 15px/1.35 system-ui,-apple-system,'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif;
pointer-events:auto;touch-action:none;-webkit-user-select:none;user-select:none;-webkit-tap-highlight-color:transparent;
animation:vrAdIn .2s ease-out both}
.vr-ad *{box-sizing:border-box}
.vr-ad-badge{position:absolute;top:calc(env(safe-area-inset-top,0px) + 18px);left:calc(env(safe-area-inset-left,0px) + 16px);
padding:7px 11px;border-radius:9px;background:#ffd23f;color:#1b1300;font-weight:800;font-size:13px;letter-spacing:.12em;
box-shadow:0 0 18px rgba(255,210,63,.45)}
.vr-ad-close{position:absolute;top:calc(env(safe-area-inset-top,0px) + 8px);right:calc(env(safe-area-inset-right,0px) + 8px);
width:56px;height:56px;margin:0;padding:0;border:1px solid rgba(232,246,255,.38);border-radius:50%;
background:rgba(14,12,40,.86);color:#e8f6ff;font:700 24px/1 system-ui,sans-serif;cursor:pointer;
touch-action:manipulation;transition:transform .1s ease-out}
.vr-ad-close:active{transform:scale(.92)}
.vr-ad-close:focus-visible{outline:2px solid #3ef6ff;outline-offset:3px}
.vr-ad-card{position:relative;width:100%;max-width:360px;padding:22px 20px 22px;border-radius:22px;text-align:center;
background:linear-gradient(180deg,rgba(28,18,72,.92),rgba(10,9,28,.94));
box-shadow:0 0 0 1px rgba(62,246,255,.38),0 0 34px rgba(62,246,255,.16),inset 0 0 26px rgba(199,125,255,.1)}
.vr-ad-kicker{color:#929ec6;font-size:12px;font-weight:700;letter-spacing:.16em;text-transform:uppercase}
.vr-ad-title{margin:8px 0 16px;color:#3ef6ff;font:800 25px/1.1 'Avenir Next Condensed','Bahnschrift SemiCondensed',Bahnschrift,'Roboto Condensed','Arial Narrow',system-ui,sans-serif;
letter-spacing:.08em;text-transform:uppercase;text-shadow:0 0 14px rgba(62,246,255,.55)}
.vr-ad-ring{position:relative;width:136px;height:136px;margin:0 auto 16px}
.vr-ad-ring svg{display:block;width:100%;height:100%;transform:rotate(-90deg)}
.vr-ad-ring-bg{fill:none;stroke:rgba(62,246,255,.14);stroke-width:8}
.vr-ad-ring-fg{fill:none;stroke:#3ef6ff;stroke-width:8;stroke-linecap:round;stroke-dasharray:${RING_LEN};stroke-dashoffset:0;animation:vrAdRing linear forwards}
.vr-ad-sec{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:46px;font-weight:800;
font-variant-numeric:tabular-nums;text-shadow:0 0 16px rgba(62,246,255,.5)}
.vr-ad-reward{display:inline-flex;align-items:center;gap:8px;min-height:36px;padding:8px 16px;border-radius:999px;
border:1px solid rgba(255,210,63,.45);background:rgba(255,210,63,.1);color:#ffd23f;font-weight:700;letter-spacing:.02em}
.vr-ad-note{margin-top:14px;color:#c9d3f2;font-size:15px}
.vr-ad-sub{margin-top:6px;color:#929ec6;font-size:12.5px}
.vr-ad.is-done .vr-ad-ring-fg{stroke:#4dff88;animation:none;stroke-dashoffset:0}
.vr-ad.is-done .vr-ad-sec{color:#4dff88;text-shadow:0 0 16px rgba(77,255,136,.55)}
.vr-ad.is-done .vr-ad-note{color:#4dff88;font-weight:700}
.vr-ad.is-closing{pointer-events:none;animation:vrAdOut .16s ease-in both}
@keyframes vrAdIn{from{opacity:0}to{opacity:1}}
@keyframes vrAdOut{to{opacity:0}}
@keyframes vrAdRing{to{stroke-dashoffset:${RING_LEN}}}
@media (prefers-reduced-motion:reduce){.vr-ad,.vr-ad.is-closing{animation:none}}
`;

function addStyle(doc) {
  if (!doc || typeof doc.createElement !== 'function') return;
  styleUsers.set(doc, (styleUsers.get(doc) || 0) + 1);
  if (typeof doc.getElementById === 'function' && doc.getElementById(STYLE_ID)) return;
  const el = doc.createElement('style');
  el.id = STYLE_ID;
  el.textContent = CSS;
  const host = doc.head || doc.body;
  if (host) host.appendChild(el);
}

function dropStyle(doc) {
  if (!doc || !styleUsers.has(doc)) return;
  const n = styleUsers.get(doc) - 1;
  if (n > 0) {
    styleUsers.set(doc, n);
    return;
  }
  styleUsers.delete(doc);
  const el = typeof doc.getElementById === 'function' ? doc.getElementById(STYLE_ID) : null;
  if (el && el.parentNode) el.parentNode.removeChild(el);
}

function make(doc, tag, cls, text) {
  const el = doc.createElement(tag);
  if (cls) el.className = cls;
  if (text !== undefined) el.textContent = text;
  return el;
}

export function createAdService(opts) {
  const o = isObj(opts) ? opts : {};
  const isNoAds = typeof o.isNoAds === 'function' ? o.isNoAds : () => false;
  const onShow = typeof o.onShow === 'function' ? o.onShow : null;
  const onClose = typeof o.onClose === 'function' ? o.onClose : null;
  const ads = isObj(o.ads) ? { ...CONFIG.ads, ...o.ads } : CONFIG.ads;
  const doc = o.doc || (o.root && o.root.ownerDocument) || globalThis.document || null;
  const win = o.win !== undefined ? o.win : (doc && doc.defaultView) || globalThis.window || null;
  const timers = isObj(o.timers) ? o.timers : globalThis;
  const now = typeof o.now === 'function' ? o.now : defaultNow;
  let current = null; // the open overlay
  let styled = false;
  let destroyed = false;

  function noAds() {
    try {
      return !!isNoAds();
    } catch {
      return false; // a broken callback must not grant rewards for free
    }
  }

  function seconds(kind) {
    const s = isObj(ads.mockSeconds) ? Number(ads.mockSeconds[kind]) : NaN;
    return Number.isFinite(s) && s >= 0 ? s : kind === 'rewarded' ? 5 : 3;
  }

  function onKey(e) {
    if (!current) return;
    // the ad is modal: no key reaches the game or the screen below
    if (typeof e.stopImmediatePropagation === 'function') e.stopImmediatePropagation();
    const key = e.key;
    if (key === 'Escape' || key === 'Esc') {
      if (typeof e.preventDefault === 'function') e.preventDefault();
      close();
    } else if (key === 'Tab' || ((key === 'Enter' || key === ' ') && e.repeat)) {
      if (typeof e.preventDefault === 'function') e.preventDefault(); // focus stays on ✕
    }
  }
  if (win && typeof win.addEventListener === 'function') win.addEventListener('keydown', onKey, true);

  // Closed overlays fade out for FADE_MS (input already goes to the game), then leave the DOM.
  const fading = new Map(); // element → removal timer

  function removeEl(el) {
    fading.delete(el);
    if (el.parentNode) el.parentNode.removeChild(el);
  }

  function fadeOut(el) {
    el.classList.add('is-closing');
    el.setAttribute('aria-hidden', 'true');
    fading.set(el, timers.setTimeout(() => removeEl(el), FADE_MS));
  }

  function tick() {
    const c = current;
    if (!c || c.done) return;
    const left = Math.max(0, c.endAt - now());
    const sec = Math.ceil(left / 1000);
    if (sec !== c.sec) {
      c.sec = sec;
      c.secEl.textContent = String(sec);
    }
    if (left <= 0) complete(c);
  }

  function complete(c) {
    c.done = true;
    if (c.interval !== null) timers.clearInterval(c.interval);
    c.interval = null;
    c.el.classList.add('is-done');
    c.secEl.textContent = '✓';
    c.titleEl.textContent = c.kind === 'rewarded' ? t('Video beendet') : t('Pause vorbei');
    c.noteEl.textContent = c.kind === 'rewarded' ? t('Belohnung erhalten!') : t('Weiter geht’s!');
    c.subEl.textContent = t('Geht gleich weiter …');
    c.closeBtn.setAttribute('aria-label', t('Schließen'));
    c.doneTimer = timers.setTimeout(() => finish(c), DONE_HOLD_MS);
  }

  function finish(c) {
    if (current !== c) return;
    current = null;
    if (c.interval !== null) timers.clearInterval(c.interval);
    if (c.doneTimer !== null) timers.clearTimeout(c.doneTimer);
    c.interval = null;
    c.doneTimer = null;
    fadeOut(c.el);
    const prev = c.prevFocus;
    if (prev && typeof prev.focus === 'function' && prev.isConnected !== false) {
      try {
        prev.focus({ preventScroll: true });
      } catch {
        // element gone or not focusable any more
      }
    }
    const result = c.kind === 'rewarded' ? c.done : undefined;
    if (onClose) {
      try {
        onClose(c.kind, result);
      } catch (err) {
        console.error('[ads] onClose failed', err);
      }
    }
    c.resolve(result);
  }

  /** ✕ / Escape / back(): closes now – a rewarded ad pays only if its countdown ran out. */
  function close() {
    const c = current;
    if (!c) return false;
    finish(c);
    return true;
  }

  function open(kind, placement) {
    const host = o.root || (doc && doc.body) || null;
    if (destroyed || current || !doc || !host || typeof doc.createElement !== 'function') {
      return Promise.resolve(kind === 'rewarded' ? false : undefined);
    }
    if (!styled) {
      addStyle(doc);
      styled = true;
    }
    const rewarded = kind === 'rewarded';
    const dur = seconds(kind) * 1000;
    const titleId = 'vr-ad-title-' + ++overlaySeq;
    const el = make(doc, 'div', 'vr-ad');
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-labelledby', titleId);
    el.setAttribute('data-kind', kind);

    const badge = make(doc, 'div', 'vr-ad-badge', t('WERBUNG (Demo)'));
    const closeBtn = make(doc, 'button', 'vr-ad-close', '✕');
    closeBtn.setAttribute('type', 'button');
    closeBtn.setAttribute('aria-label', rewarded ? t('Schließen – ohne Belohnung') : t('Werbung schließen'));

    const card = make(doc, 'div', 'vr-ad-card');
    const kicker = make(doc, 'div', 'vr-ad-kicker', t('Testanzeige · kein echtes Video'));
    const title = make(doc, 'div', 'vr-ad-title', rewarded ? t('Werbevideo läuft') : t('Kurze Werbepause'));
    title.id = titleId;
    const ring = make(doc, 'div', 'vr-ad-ring');
    ring.innerHTML =
      '<svg viewBox="0 0 120 120" aria-hidden="true" focusable="false">' +
      '<circle class="vr-ad-ring-bg" cx="60" cy="60" r="54"></circle>' +
      '<circle class="vr-ad-ring-fg" cx="60" cy="60" r="54" style="animation-duration:' + dur / 1000 + 's"></circle></svg>';
    const secEl = make(doc, 'div', 'vr-ad-sec', String(Math.ceil(dur / 1000)));
    secEl.setAttribute('aria-hidden', 'true');
    ring.appendChild(secEl);
    card.appendChild(kicker);
    card.appendChild(title);
    card.appendChild(ring);
    if (rewarded) card.appendChild(make(doc, 'div', 'vr-ad-reward', t('Belohnung: {0}', PLACEMENT_TEXT[placement] || t('Bonus'))));
    const noteEl = make(doc, 'div', 'vr-ad-note', rewarded ? t('Belohnung erst nach Ablauf') : t('Danach geht es weiter.'));
    noteEl.setAttribute('role', 'status');
    card.appendChild(noteEl);
    const subEl = make(doc, 'div', 'vr-ad-sub', rewarded ? t('Vorher schließen (✕) = keine Belohnung') : t('Mit „Werbefrei“ entfällt diese Pause.'));
    card.appendChild(subEl);
    el.appendChild(badge);
    el.appendChild(card);
    el.appendChild(closeBtn);

    return new Promise((resolve) => {
      const start = now();
      const c = {
        kind,
        placement: placement || null,
        el,
        closeBtn,
        titleEl: title,
        secEl,
        noteEl,
        subEl,
        endAt: start + dur,
        armAt: start + ARM_MS,
        sec: -1,
        done: false,
        interval: null,
        doneTimer: null,
        prevFocus: doc.activeElement || null,
        resolve,
      };
      current = c;
      closeBtn.addEventListener('click', () => {
        if (current === c && now() >= c.armAt) finish(c);
      });
      host.appendChild(el);
      try {
        closeBtn.focus({ preventScroll: true });
      } catch {
        // focus is a nicety
      }
      if (onShow) {
        try {
          onShow(kind, c.placement);
        } catch (err) {
          console.error('[ads] onShow failed', err);
        }
      }
      if (dur <= 0) complete(c);
      else {
        c.interval = timers.setInterval(tick, TICK_MS);
        tick();
      }
    });
  }

  return {
    rewardedAvailable(placement) {
      if (destroyed || AD_PLACEMENTS.indexOf(placement) < 0) return false;
      return noAds() || !current;
    },
    showRewarded(placement) {
      if (destroyed || AD_PLACEMENTS.indexOf(placement) < 0) return Promise.resolve(false);
      if (noAds()) return Promise.resolve(true);
      return open('rewarded', placement);
    },
    interstitialDue(ctx) {
      return isInterstitialDue(ctx, { noAds: noAds(), ads });
    },
    showInterstitial() {
      if (destroyed || noAds()) return Promise.resolve();
      return open('interstitial', null).then(() => undefined);
    },
    isShowing() {
      return !!current;
    },
    back() {
      return close();
    },
    /** The mock asks for no consent (no ad network, no tracking): no settings row. */
    privacyOptionsRequired() {
      return false;
    },
    showPrivacyOptions() {
      return Promise.resolve();
    },
    destroy() {
      if (destroyed) return;
      close();
      destroyed = true;
      for (const [el, timer] of Array.from(fading)) {
        timers.clearTimeout(timer);
        removeEl(el);
      }
      if (win && typeof win.removeEventListener === 'function') win.removeEventListener('keydown', onKey, true);
      if (styled) dropStyle(doc);
      styled = false;
    },
  };
}
