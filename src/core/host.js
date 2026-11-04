// Development-host detection (ARCHITECTURE.md §14.1, release safety). Cheats, the cheat panel, the
// profile debug keys (C, D, N, P), the debug clock, ?bot / ?seed / ?dpr and window.__vr exist only
// on development hosts; every other host gets the release behaviour (?debug=1 and the 5× version
// tap show the read-only performance overlay).
//
//   isDevHost(loc = location, win = window) → boolean
//     true:  http(s) on localhost, 127.0.0.1, [::1], *.localhost – and file: pages
//     false: every other host (GitHub Pages, a LAN address, 'localhost.' …), every other protocol
//            (capacitor:, ionic:, app: …) and a native app shell: Capacitor serves the bundle from
//            capacitor://localhost (iOS) or https://localhost (Android) and injects window.Capacitor
//            before any page script runs – a store build is always a release build.
// Pure apart from reading the two objects it is given; never throws.

export function isDevHost(loc, win) {
  try {
    const l = loc || globalThis.location;
    const w = win !== undefined ? win : globalThis.window;
    const cap = w && w.Capacitor;
    if (cap && (typeof cap.isNativePlatform === 'function' ? cap.isNativePlatform() === true : cap.isNative === true)) return false;
    if (!l) return false;
    if (l.protocol === 'file:') return true;
    if (l.protocol !== 'http:' && l.protocol !== 'https:') return false;
    const h = String(l.hostname || '').toLowerCase();
    return h === 'localhost' || h === '127.0.0.1' || h === '[::1]' || h === '::1' || h.endsWith('.localhost');
  } catch {
    return false;
  }
}
