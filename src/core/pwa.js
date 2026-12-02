// PWA glue (ARCHITECTURE.md §15.3): service worker registration with safe updates, the
// browser-tab fullscreen toggle and the request for persistent storage (the save lives in
// localStorage). Every feature is detected; nothing here throws.
//
//   swAllowed(loc?, win?) → boolean
//       'serviceWorker' in navigator, a secure context, not inside Capacitor (the store build ships
//       its files itself) – and on development hosts (core/host.js) only with ?sw=1.
//   activateWaitingWorker({ timeoutMs }?) → Promise<boolean>
//       At start, before the menu or a run begins: a new version that installed during an earlier
//       session waits (sw.js never skips waiting on its own). It gets { type: 'SKIP_WAITING' } and
//       the page reloads once when it took control (true = reloading: do not start anything). A
//       sessionStorage guard stops a reload loop; no answer within timeoutMs → false (the update
//       stays waiting and is announced instead). Never reloads later: the controllerchange
//       listener lives only while this promise is pending – never during a run or the results.
//   registerServiceWorker({ onUpdateReady, url, delayMs }?) → Promise<ServiceWorkerRegistration | null>
//       After the boot, when the page is idle (requestIdleCallback, else delayMs = 2 s). A new
//       version found while the game runs (installed next to an active worker, or already
//       waiting) calls onUpdateReady() once – the game says „Update geladen – aktiv beim nächsten
//       Start“. Development hosts without ?sw=1 unregister workers left over from a ?sw=1 session
//       (they would serve stale files cache-first).
//   checkForUpdate() → asks the browser to look for a new sw.js (at most once an hour; main.js
//       calls it when the app returns to the foreground).
//   fullscreenState() → null | boolean
//       null = no fullscreen toggle (no Fullscreen API – e.g. iPhone Safari –, already running as an
//       installed app, or inside Capacitor: the native shell owns the status bar), else whether the
//       page is fullscreen now.
//   setFullscreen(on) → Promise<boolean>   needs a user gesture; tries to lock portrait after
//       entering; resolves with the new state. Not persisted (browsers demand a gesture).
//   onFullscreenChange(fn)                 fullscreenchange (also when the browser leaves it).
//   requestPersistentStorage() → Promise<boolean | null>
//       Once per session: asks the browser to keep this origin's storage – the save, its .bak
//       backup (same localStorage) and the offline caches – out of best-effort eviction
//       (navigator.storage.persist(); nothing is asked when persisted() already says so). Safari
//       grants it to Home Screen apps (a Safari TAB still loses all script-writable storage after
//       7 days of Safari use without a visit – WebKit ITP – whatever persist() says), Chrome / Edge
//       decide silently, Firefox asks the user: call it at a calm moment (menu), not in a run.
//       true / false = persisted or not, null = not asked (no API, Capacitor – the store app keeps
//       its own data –, or already asked this session). Never throws or rejects.
//   runsInstalled() → boolean
//       Installed app: display-mode fullscreen / standalone (a browser tab in element fullscreen
//       matches that media query too and does not count), or the iOS Home Screen (navigator.standalone).
//   isIosBrowserTab() → boolean
//       An iPhone / iPad browser tab: navigator.standalone exists only in iOS WebKit and is false in
//       a tab; never inside Capacitor.

import { isDevHost } from './host.js';
import { clearTimer, setTimer } from './timers.js';

const RELOAD_KEY = 'voidrunners.swReload'; // sessionStorage: ms of the last update reload
const RELOAD_GUARD_MS = 60000; // a second update reload within this window is a loop: skip it
const UPDATE_CHECK_MS = 3600000; // checkForUpdate(): at most once an hour
const APP_MQ = '(display-mode: fullscreen), (display-mode: standalone)';

let registration = null;
let updateNotified = false;
let lastUpdateCheck = 0;
let persistAsked = false; // requestPersistentStorage(): once per session
let persistResult = null; // its answer once known (pwaState)

function nav() {
  return typeof navigator !== 'undefined' ? navigator : null;
}

function query(loc) {
  try {
    return new URLSearchParams((loc && loc.search) || '');
  } catch {
    return new URLSearchParams('');
  }
}

function swFlag(loc) {
  const v = query(loc).get('sw');
  return v !== null && v !== '0' && v !== 'false';
}

/** Service workers may be used here (see header). */
export function swAllowed(loc = globalThis.location, win = globalThis.window) {
  try {
    const n = nav();
    if (!n || !('serviceWorker' in n) || !n.serviceWorker) return false;
    if (!win || win.isSecureContext !== true) return false;
    if (win.Capacitor) return false;
    if (isDevHost(loc, win) && !swFlag(loc)) return false;
    return true;
  } catch {
    return false;
  }
}

function readReloadMark() {
  try {
    const v = Number(sessionStorage.getItem(RELOAD_KEY));
    sessionStorage.removeItem(RELOAD_KEY);
    return Number.isFinite(v) ? v : 0;
  } catch {
    return 0;
  }
}

function writeReloadMark() {
  try {
    sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
    return true;
  } catch {
    return false; // no session storage: no loop guard – do not reload at all
  }
}

function withTimeout(promise, ms) {
  return new Promise((resolve) => {
    const t = setTimer(() => resolve(null), ms);
    Promise.resolve(promise).then(
      (v) => {
        clearTimer(t);
        resolve(v);
      },
      () => {
        clearTimer(t);
        resolve(null);
      },
    );
  });
}

/** Lets a version that waited since an earlier session take over before the game starts (see header). */
export function activateWaitingWorker({ timeoutMs = 3000 } = {}) {
  if (!swAllowed()) return Promise.resolve(false);
  const sw = nav().serviceWorker;
  const mark = readReloadMark();
  if (!sw.controller) return Promise.resolve(false); // first visit: nothing old is running
  if (mark > 0 && Date.now() - mark < RELOAD_GUARD_MS) return Promise.resolve(false); // just reloaded for this
  return withTimeout(sw.getRegistration(), 600).then((reg) => {
    const waiting = reg && reg.waiting;
    if (!waiting) return false;
    return new Promise((resolve) => {
      let done = false;
      let timer = 0;
      const finish = (reload) => {
        if (done) return;
        done = true;
        clearTimer(timer);
        sw.removeEventListener('controllerchange', onChange);
        if (reload && writeReloadMark()) {
          try {
            console.info('[VOID RUNNERS] new version active – reloading once before the start');
            location.reload();
            resolve(true);
            return;
          } catch {
            // fall through: start normally
          }
        }
        resolve(false);
      };
      const onChange = () => finish(true);
      sw.addEventListener('controllerchange', onChange);
      timer = setTimer(() => finish(false), timeoutMs);
      try {
        waiting.postMessage({ type: 'SKIP_WAITING' });
      } catch {
        finish(false);
      }
    });
  });
}

function notifyUpdate(onUpdateReady) {
  if (updateNotified) return;
  updateNotified = true;
  if (typeof onUpdateReady !== 'function') return;
  try {
    onUpdateReady();
  } catch (err) {
    console.error('[VOID RUNNERS] onUpdateReady:', err);
  }
}

function watchUpdates(reg, onUpdateReady) {
  const sw = nav().serviceWorker;
  const track = (worker) => {
    if (!worker) return;
    const check = () => {
      // installed next to an active worker = an update (the very first install has no controller)
      if (worker.state === 'installed' && sw.controller) notifyUpdate(onUpdateReady);
    };
    worker.addEventListener('statechange', check);
    check();
  };
  if (reg.waiting && sw.controller) notifyUpdate(onUpdateReady);
  if (reg.installing) track(reg.installing);
  reg.addEventListener('updatefound', () => track(reg.installing));
}

/** Development host without ?sw=1: workers left over from a ?sw=1 session would serve stale files. */
function dropDevWorkers() {
  try {
    const n = nav();
    const win = globalThis.window;
    if (!n || !n.serviceWorker || !win || win.isSecureContext !== true || win.Capacitor) return;
    if (!isDevHost(globalThis.location, win) || swFlag(globalThis.location)) return;
    if (typeof n.serviceWorker.getRegistrations !== 'function') return;
    n.serviceWorker.getRegistrations().then(
      (list) => {
        for (const reg of list || []) {
          reg.unregister().then(
            (ok) => {
              if (ok) console.info('[VOID RUNNERS] dev host: stale service worker removed (use ?sw=1 to test it)');
            },
            () => {},
          );
        }
      },
      () => {},
    );
  } catch {
    // nothing to clean up
  }
}

/**
 * Runs fn once the page is idle: requestIdleCallback after a short head start (the first frames and
 * the music prefetch of the boot come first – the precache downloads the whole app once more), else
 * after delayMs.
 */
function whenIdle(fn, delayMs) {
  const w = globalThis.window;
  if (w && typeof w.requestIdleCallback === 'function') setTimer(() => w.requestIdleCallback(fn, { timeout: 3000 }), Math.min(1000, delayMs));
  else setTimer(fn, delayMs);
}

/** Registers sw.js once the page is idle (see header). Resolves with the registration or null. */
export function registerServiceWorker({ onUpdateReady, url = './sw.js', delayMs = 2000 } = {}) {
  if (!swAllowed()) {
    dropDevWorkers();
    return Promise.resolve(null);
  }
  if (registration) return Promise.resolve(registration);
  return new Promise((resolve) => {
    whenIdle(() => {
      let p;
      try {
        p = nav().serviceWorker.register(url, { scope: './' });
      } catch (err) {
        console.warn('[VOID RUNNERS] service worker not registered:', err && err.message ? err.message : err);
        resolve(null);
        return;
      }
      Promise.resolve(p).then(
        (reg) => {
          registration = reg || null;
          if (registration) {
            lastUpdateCheck = Date.now(); // register() just looked for a new sw.js
            try {
              watchUpdates(registration, onUpdateReady);
            } catch (err) {
              console.warn('[VOID RUNNERS] service worker updates:', err && err.message ? err.message : err);
            }
          }
          resolve(registration);
        },
        (err) => {
          console.warn('[VOID RUNNERS] service worker not registered:', err && err.message ? err.message : err);
          resolve(null);
        },
      );
    }, delayMs);
  });
}

/** Looks for a new version (foreground return; at most once an hour). */
export function checkForUpdate() {
  const reg = registration;
  if (!reg || typeof reg.update !== 'function') return false;
  const t = Date.now();
  if (t - lastUpdateCheck < UPDATE_CHECK_MS) return false;
  lastUpdateCheck = t;
  try {
    Promise.resolve(reg.update()).catch(() => {});
  } catch {
    return false;
  }
  return true;
}

/** Registration state for tests (development hosts read it via __vr.pwa()). */
export function pwaState() {
  const n = nav();
  const sw = n && n.serviceWorker ? n.serviceWorker : null;
  const reg = registration;
  return {
    allowed: swAllowed(),
    registered: !!reg,
    controlled: !!(sw && sw.controller),
    waiting: !!(reg && reg.waiting),
    installing: !!(reg && reg.installing),
    active: !!(reg && reg.active),
    updateNotified,
    installed: runsInstalled(),
    persistAsked,
    persisted: persistResult,
  };
}

// --- storage persistence -----------------------------------------------------------------------

/** Asks once per session to keep this origin's storage out of best-effort eviction (see header). */
export function requestPersistentStorage() {
  if (persistAsked) return Promise.resolve(null);
  persistAsked = true;
  try {
    const n = nav();
    const st = n && n.storage;
    if (!st || typeof st.persist !== 'function' || (globalThis.window && globalThis.window.Capacitor)) return Promise.resolve(null);
    const before = typeof st.persisted === 'function' ? Promise.resolve(st.persisted()) : Promise.resolve(false);
    return before
      .then((p) => (p === true ? true : Promise.resolve(st.persist()).then((v) => v === true)))
      .catch(() => false)
      .then((v) => {
        persistResult = v;
        return v;
      });
  } catch {
    return Promise.resolve(null);
  }
}

/** Installed app (see header). */
export function runsInstalled() {
  try {
    const n = nav();
    if (n && n.standalone === true) return true; // iOS Home Screen web app
    const d = typeof document !== 'undefined' ? document : null;
    return runsAsApp() && !(d && d.fullscreenElement);
  } catch {
    return false;
  }
}

/** An iPhone / iPad browser tab (see header). */
export function isIosBrowserTab() {
  try {
    const n = nav();
    return !!n && n.standalone === false && !(globalThis.window && globalThis.window.Capacitor);
  } catch {
    return false;
  }
}

// --- fullscreen (browser tab) ------------------------------------------------------------------

function runsAsApp() {
  try {
    return typeof matchMedia === 'function' && matchMedia(APP_MQ).matches;
  } catch {
    return false;
  }
}

/** null = no toggle offered (see header), else whether the page is fullscreen now. */
export function fullscreenState() {
  try {
    const d = typeof document !== 'undefined' ? document : null;
    const el = d && d.documentElement;
    if (!d || !d.fullscreenEnabled || !el || typeof el.requestFullscreen !== 'function') return null;
    if (globalThis.window && globalThis.window.Capacitor) return null; // native app: @capacitor/status-bar
    // Element fullscreen also matches (display-mode: fullscreen): only an app WITHOUT it is "installed".
    if (d.fullscreenElement) return true;
    return runsAsApp() ? null : false;
  } catch {
    return null;
  }
}

// 2.0: the orientation the settings ask for ("Ausrichtung"); the browser allows the lock only in
// fullscreen or an installed app – elsewhere main.js shows the rotate hint for the other orientation
let wantLandscape = false;

function lockOrientation() {
  try {
    const o = typeof screen !== 'undefined' ? screen.orientation : null;
    if (o && typeof o.lock === 'function') Promise.resolve(o.lock(wantLandscape ? 'landscape' : 'portrait')).catch(() => {});
  } catch {
    // not supported (desktop) – ignored
  }
}

/** 2.0: sets the wanted orientation and tries to lock it (fullscreen / installed app only). */
export function setOrientation(landscape) {
  wantLandscape = landscape === true;
  lockOrientation();
}

/** Enters / leaves fullscreen (call from the settings toggle: needs the user's gesture). */
export function setFullscreen(on) {
  try {
    const d = document;
    if (on) {
      if (d.fullscreenElement) return Promise.resolve(true);
      if (!d.fullscreenEnabled || typeof d.documentElement.requestFullscreen !== 'function') return Promise.resolve(false);
      // without the tap's (transient) activation the browser refuses – and logs it: do not even ask
      const ua = nav() && nav().userActivation;
      if (ua && ua.isActive === false) return Promise.resolve(false);
      return Promise.resolve(d.documentElement.requestFullscreen({ navigationUI: 'hide' })).then(
        () => {
          lockOrientation();
          return true;
        },
        () => !!d.fullscreenElement,
      );
    }
    if (!d.fullscreenElement || typeof d.exitFullscreen !== 'function') return Promise.resolve(false);
    return Promise.resolve(d.exitFullscreen()).then(
      () => false,
      () => !!d.fullscreenElement,
    );
  } catch {
    return Promise.resolve(false);
  }
}

/** Calls fn() whenever the page enters or leaves fullscreen. */
export function onFullscreenChange(fn) {
  try {
    if (typeof document !== 'undefined' && typeof fn === 'function') document.addEventListener('fullscreenchange', () => fn());
  } catch {
    // no document
  }
}
