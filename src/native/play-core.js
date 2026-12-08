// Google Play's in-app updates (PLAN-2.2.md E) and in-app review (G) – the game's side. The app's own
// plugin VrSystem (android: VrSystemPlugin.java) talks to Google's Play Core libraries (app-update,
// review); this module decides when to ask and keeps the little it has to remember. Apart from the
// injected plugin and storage it is pure: tests/play-core.test.mjs drives it with fakes. Only the
// Android app loads it (main.js, inside the native shell); src/native/ is not part of the web precache.
//
//   versionCodeOf('2.2.0') → 20200 · versionNameOf(20200) → '2.2.0'    (the scheme of tools/build-android.mjs)
//   updatePrompt(info, { version, refused, dismissed, now, online }) → null | { forced, code, version }
//   reviewDue({ summary, reward, runs, asked }) → boolean
//   const pc = createPlayCore({ plugin, backend?, now?, timeoutMs? })
//   pc.supported                    a plugin with the update calls is there. In the app always: the JS
//                                   ships inside the APK with its Java side, and Capacitor's plugin proxy
//                                   answers every name – a call the native side lacks rejects, which every
//                                   call here turns into null / false / 'failed'
//   pc.checkUpdate() → info | null  Play's answer; null: none (offline, no Play, a sideloaded build, timeout)
//   pc.startUpdate({ stillWanted? }) → 'ok' | 'canceled' | 'failed' | 'store' | 'none'
//   pc.resumeUpdate() → 'ok' | 'canceled' | 'failed' | 'none'   an immediate update still running, back
//   pc.cancelUpdate() → boolean     the prompt went while startUpdate still waits for Play: it ends 'canceled'
//   pc.openStore() → boolean        the game's page in the Play Store opened
//   pc.dismissed() → { code, at } | null · pc.dismiss(code)        SPÄTER, kept on the device
//   pc.prepareReview() → boolean    Google's review fetched ahead (its advice): the window then opens at once
//   pc.requestReview() → boolean    true: Google's review flow ran (whether it showed is Google's call)
// No call ever rejects.
//
// The rules (decided by the user on 05.12.2026, PLAN-2.2.md §6 no. 5 and §5 „In-App-Bewertung“):
// - The update prompt can be dismissed (SPÄTER). It is forced only when the leaderboard demands the
//   version: a run of this build came back refused for its version (the worker's MIN_VERSION, 422
//   'version'; src/services/online-board.js refusedVersion()). And only when Play really offers an
//   update – a MIN_VERSION set above what Play has never locks anybody out of the game. And only with a
//   network (2.2 review): offline Play may answer from its cache, the update cannot download, and the
//   leaderboard demands nothing of a device that cannot reach it – the prompt stays dismissible there
//   and turns forced once the device is online again.
// - SPÄTER hides the prompt for the version Play offers for CONFIG.native.update.dismissHours; a newer
//   version than the dismissed one asks again at once.
// - JETZT AKTUALISIEREN starts Google's immediate update (its full-screen download, then the app
//   restarts in the new version – the save stays, it is the app's own data). Where Play does not allow
//   it right now, the game's page in the Play Store opens instead – only while the player still waits
//   for it on the prompt (stillWanted), never after a SPÄTER. A SPÄTER (or Back) while Play's answer
//   is still out cancels the request (cancelUpdate, 2.2 review): Google's dialog never comes up after
//   the player has left the prompt.
// - An immediate update this app started that still runs comes back on screen at the next start
//   (Google's advice) – resumed only, the Play Store never opens in its place.
// - The review is asked for once per profile (hints.review, set by main.js once the flow ran): after an
//   extraction with the zone boss beaten, from the CONFIG.native.review.afterRuns-th run on, never after
//   a death and never in the daily. Google decides itself whether and how often its window shows. It is
//   fetched ahead while the results show (prepareReview), so in the menu the window opens at once –
//   not a moment later over a run that START began meanwhile (2.2 review). The Android side opens it
//   only from that answer and only while it is fresh (VrSystemPlugin REVIEW_AHEAD_MS); otherwise
//   requestReview is false and a later fitting run asks again.

import { CONFIG } from '../config.js';
import { clearTimer, setTimer } from '../core/timers.js';

export const DISMISS_KEY = 'voidrunners.update';
const VERSION_RE = /^\d+\.\d+\.\d+$/;
const HOUR_MS = 3600000;
const CHECK_MS = 15000; // Play answers in well under a second; without an answer by then there is none
const NATIVE = CONFIG.native && typeof CONFIG.native === 'object' ? CONFIG.native : {};

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const posInt = (v) => (Number.isInteger(v) && v > 0 ? v : 0);

function hours(v, fallback) {
  const n = Number(v);
  return (Number.isFinite(n) && n > 0 ? n : fallback) * HOUR_MS;
}

export const DISMISS_MS = hours(NATIVE.update && NATIVE.update.dismissHours, 24);
export const REVIEW_AFTER_RUNS = posInt(NATIVE.review && NATIVE.review.afterRuns) || 5;

/** '2.2.0' → 20200 (0: not a version). tools/build-android.mjs writes versionCode the same way. */
export function versionCodeOf(version) {
  if (typeof version !== 'string' || !VERSION_RE.test(version)) return 0;
  const [a, b, c] = version.split('.').map(Number);
  if (b > 99 || c > 99) return 0;
  return a * 10000 + b * 100 + c;
}

/** 20200 → '2.2.0' ('' for anything that is no version code). */
export function versionNameOf(code) {
  if (!posInt(code)) return '';
  return `${Math.floor(code / 10000)}.${Math.floor(code / 100) % 100}.${code % 100}`;
}

/**
 * What the menu shows for Play's answer `info` (checkUpdate): null – nothing; else the prompt,
 * forced (no SPÄTER) when the leaderboard refused this build's version.
 *   o.version   this build (CONFIG.version)
 *   o.refused   the newest version the leaderboard refused (null: none)
 *   o.dismissed the last SPÄTER ({ code, at }) · o.now ms
 *   o.online    false: the device has no network – never forced then (see the rules above)
 */
export function updatePrompt(info, o = {}) {
  if (!isObj(info) || info.available !== true) return null;
  const code = posInt(info.code);
  if (!code) return null;
  const mine = versionCodeOf(o && o.version);
  if (!mine || mine >= code) return null; // Play offers nothing newer than this build
  const refused = versionCodeOf(o.refused);
  // this build is no newer than one the leaderboard refused – and the device can reach it
  const forced = refused > 0 && mine <= refused && o.online !== false;
  if (!forced) {
    const d = o.dismissed;
    const t = Number(o.now);
    // a clock set back (t < at) never stretches a SPÄTER: the prompt comes back
    if (isObj(d) && d.code === code && Number.isFinite(t) && t >= d.at && t - d.at < DISMISS_MS) return null;
  }
  return { forced, code, version: versionNameOf(code) };
}

/** Ask for a review now (main.js, when a run ends)? Once per profile – see the rules above. */
export function reviewDue(o = {}) {
  if (!isObj(o) || o.asked === true) return false;
  const s = o.summary;
  if (!isObj(s) || s.daily || s.abandoned) return false;
  if (s.outcome !== 'extracted' || s.bossKilled !== true) return false;
  if (!isObj(o.reward) || o.reward.duplicate) return false; // only a run that was credited just now
  return (Number(o.runs) || 0) >= REVIEW_AFTER_RUNS;
}

function safeBackend(b) {
  if (b) return b;
  try {
    return globalThis.localStorage || null;
  } catch {
    return null;
  }
}

/** Play's answer as the plugin gives it → { available, inProgress, immediate, code } | null. */
function normInfo(raw) {
  if (!isObj(raw) || typeof raw.error === 'string') return null;
  return {
    available: raw.available === true,
    inProgress: raw.inProgress === true, // an immediate update this app started is still running
    immediate: raw.immediate === true, // Play allows the immediate flow right now
    code: posInt(raw.code),
  };
}

export function createPlayCore(opts = {}) {
  const plugin = opts.plugin || null;
  const backend = safeBackend(opts.backend);
  const now = typeof opts.now === 'function' ? opts.now : () => Date.now();
  const timeoutMs = Number(opts.timeoutMs) > 0 ? Number(opts.timeoutMs) : CHECK_MS;
  const has = (name) => !!plugin && typeof plugin[name] === 'function';

  /** The plugin's call → its answer, or null when it threw, rejected or (with a limit) did not answer. */
  function call(name, args, limitMs) {
    if (!has(name)) return Promise.resolve(null);
    return new Promise((resolve) => {
      let done = false;
      let timer = 0;
      const finish = (v) => {
        if (done) return;
        done = true;
        clearTimer(timer);
        resolve(v);
      };
      if (limitMs > 0) timer = setTimer(() => finish(null), limitMs);
      Promise.resolve()
        .then(() => plugin[name](args))
        .then(
          (v) => finish(v === undefined ? {} : v),
          () => finish(null),
        );
    });
  }

  async function openStore() {
    const r = await call('openStore');
    return isObj(r) && r.opened === true;
  }

  /** The plugin's startUpdate answer → 'ok' | 'canceled' | 'none', else null (failed, not allowed, no answer). */
  async function flow(args) {
    const r = await call('startUpdate', args);
    const result = isObj(r) ? r.result : null;
    return result === 'ok' || result === 'canceled' || result === 'none' ? result : null;
  }

  let kept = null; // this session's last SPÄTER: it holds where the storage fails

  return {
    supported: has('checkUpdate') && has('startUpdate'),
    async checkUpdate() {
      return normInfo(await call('checkUpdate', undefined, timeoutMs));
    },
    /**
     * No time limit here: Google's dialog stays as long as the player needs (like the Play purchase
     * sheet); the step before it is limited on the Android side (VrSystemPlugin, a Play that never
     * answers). Where Play does not allow the immediate update right now, or its flow failed, the
     * game's page in the Play Store opens instead ('store'; 'failed' when even that did not open) –
     * only while o.stillWanted() still says yes (the player has not left the prompt meanwhile).
     */
    async startUpdate(o) {
      const result = await flow();
      if (result) return result;
      let wanted = true;
      try {
        wanted = !(isObj(o) && typeof o.stillWanted === 'function') || o.stillWanted() !== false;
      } catch {
        wanted = true;
      }
      if (!wanted) return 'failed';
      return (await openStore()) ? 'store' : 'failed';
    },
    /** An immediate update this app started that still runs, back on screen – never the store in its place. */
    async resumeUpdate() {
      return (await flow({ resume: true })) || 'failed';
    },
    /**
     * The prompt went while startUpdate still waits for Play's answer: that call ends 'canceled' now,
     * and the late answer starts nothing. → true when there was one to cancel (once Play answered, its
     * dialog is on its way – Google's screen, the player closes it there).
     */
    async cancelUpdate() {
      const r = await call('cancelUpdate', undefined, timeoutMs);
      return isObj(r) && r.canceled === true;
    },
    openStore,
    dismissed() {
      if (kept) return { code: kept.code, at: kept.at };
      if (!backend) return null;
      try {
        const v = JSON.parse(backend.getItem(DISMISS_KEY) || 'null');
        return isObj(v) && posInt(v.code) && Number.isFinite(v.at) ? { code: v.code, at: v.at } : null;
      } catch {
        return null;
      }
    },
    dismiss(code) {
      if (!posInt(code)) return;
      kept = { code, at: now() };
      if (!backend) return;
      try {
        backend.setItem(DISMISS_KEY, JSON.stringify(kept));
      } catch {
        // no storage: `kept` holds it for this session – the prompt comes back at the next start
      }
    },
    async prepareReview() {
      const r = await call('prepareReview', undefined, timeoutMs);
      return isObj(r) && r.ok === true;
    },
    async requestReview() {
      const r = await call('requestReview');
      return isObj(r) && r.ok === true;
    },
  };
}
