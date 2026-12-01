// Native app shell (Capacitor, Android) – helpers for the store adapters in this folder.
//
//   isNativeApp(win?) → boolean        window.Capacitor reports a native platform (the store app)
//   loadPlugins() → Promise<module>    the bundled plugins (./plugins.js, see there); rejects on the
//                                      web (the source file has bare imports the browser cannot load)
//   installNativeVibrate(plugins)      navigator.vibrate → @capacitor/haptics (Vibrator service), patterns
//                                      included: src/services/haptics.js keeps calling navigator.vibrate
//   bindNativeLifecycle(plugins, life) the activity's pause / resume (@capacitor/app) → core/lifecycle.js
//
// The web/PWA build never runs anything here: main.js imports the native adapters only when
// isNativeApp() is true, and they load the plugins on demand.

import { clearTimer, setTimer } from '../core/timers.js';

export function isNativeApp(win = globalThis.window) {
  const cap = win && win.Capacitor;
  if (!cap) return false;
  if (typeof cap.isNativePlatform === 'function') return cap.isNativePlatform() === true;
  return cap.isNative === true;
}

let plugins = null;

export function loadPlugins() {
  if (!plugins) plugins = isNativeApp() ? import('./plugins.js') : Promise.reject(new Error('VOID RUNNERS: not inside the native app'));
  return plugins;
}

/**
 * The activity's onPause / onResume reach the page as the App plugin's 'pause' / 'resume' events –
 * also when the WebView itself fires nothing (a dialog or another activity on top keeps the page
 * visible and focused as far as the DOM knows). They become the lifecycle's third fact ('native').
 * Never listen to 'backButton' here: a listener switches the plugin's own history.back() off.
 */
export function bindNativeLifecycle(P, life) {
  const App = P && P.App;
  if (!App || typeof App.addListener !== 'function' || !life) return false;
  const on = (event, fn) => {
    try {
      Promise.resolve(App.addListener(event, fn)).catch(() => {});
    } catch {
      // plugin missing in this build: the DOM events still drive the lifecycle
    }
  };
  on('pause', () => life.set('native', false, 'app-pause'));
  on('resume', () => life.set('native', true, 'app-resume'));
  on('appStateChange', (s) => life.note('app-state', s && s.isActive ? 'active' : 'inactive'));
  return true;
}

/**
 * The WebView's own Vibration API is not reliable across Android versions and needs its own
 * permission handling; the Haptics plugin drives the Vibrator service directly. A pattern
 * [on, off, on, …] in ms plays as a chain of vibrations; 0 or [] stops the chain (a running pulse
 * ends by itself within its few ms).
 */
export function installNativeVibrate(P, nav = globalThis.navigator) {
  const Haptics = P && P.Haptics;
  if (!Haptics || typeof Haptics.vibrate !== 'function' || !nav) return false;
  let timers = [];
  const stop = () => {
    for (const t of timers) clearTimer(t);
    timers = [];
  };
  const pulse = (ms) => {
    Promise.resolve(Haptics.vibrate({ duration: ms })).catch(() => {});
  };
  const vibrate = (pattern) => {
    const list = Array.isArray(pattern) ? pattern : [pattern];
    const steps = list.map((v) => Math.max(0, Math.floor(Number(v) || 0)));
    stop();
    let at = 0;
    for (let i = 0; i < steps.length; i++) {
      const ms = steps[i];
      if (i % 2 === 0 && ms > 0) {
        if (at === 0) pulse(ms);
        else timers.push(setTimer(() => pulse(ms), at));
      }
      at += ms;
    }
    return true;
  };
  try {
    Object.defineProperty(nav, 'vibrate', { value: vibrate, configurable: true, writable: true });
  } catch {
    return false;
  }
  return true;
}
