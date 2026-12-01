// Timers that survive a stalled timer queue (ARCHITECTURE.md §17).
//
//   const id = setTimer(fn, ms);   clearTimer(id);      like setTimeout / clearTimeout
//   const id = setEvery(fn, ms);   clearTimer(id);      like setInterval / clearInterval
//   pumpTimers(now?)                                    once per display frame (main.js frame())
//   timerStats                                          { rescued, stalled, stalls } for the diagnosis
//   onTimerStall(fn)                                    fn(stalled) when the page's timers stop / return
//   createTimers(env)                                   an own instance with injected clocks (tests)
//
// Why: an Android WebView can lose its JavaScript timers while the page stays visible and keeps
// drawing – WebView.pauseTimers() is global for the whole process, any SDK inside the app can call
// it (an ad SDK does when the app is interrupted), and the notification shade, a system dialog or a
// call may arrive in between. requestAnimationFrame goes on, setTimeout does not: every flow that
// waits on a timer (the level-up pick, a closing screen, the result of an ad) would hang for good.
// So every timer here has two clocks – the browser's timer and display frames – and fires once, on
// whichever comes first. With healthy timers the browser's timer always wins (the pump only fires
// what is PUMP_SLACK_MS overdue), so nothing changes in the normal case.
//
// Frames come from two places: main.js pumps once per frame of the game loop, and a short one-shot
// timer (≤ SELF_PUMP_MS) keeps an own requestAnimationFrame chain alive until it fired – so the
// flows before the loop starts (boot) and on a throttled idle screen are covered too. Long and
// repeating timers ride on the loop's frames only: an idle menu never spins a frame chain for them.
//
// The probe: about once a second a zero-delay timeout is started; when it has not fired although
// frames kept coming the whole time, the timer queue is stalled – reported once (onTimerStall: the
// lifecycle log, and the native shell is asked to resume its timers). While stalled, a fresh probe
// follows every REPROBE_MS: a timer queue that was cleared instead of paused never fires the first
// one, and the return of the timers must still be noticed.

export const PUMP_SLACK_MS = 50; // the pump fires a timer only when it is this late (the browser's timer goes first)
export const SELF_PUMP_MS = 5000; // one-shots up to this delay keep their own frame chain
const STEADY_GAP_MS = 100; // frames closer than this: the page was awake in between
const PROBE_EVERY_MS = 1000;
const PROBE_STALL_MS = 500; // a zero-delay timeout this late under steady frames: timers are stalled
const REPROBE_MS = 5000; // while stalled: another probe this often (the first one may have been dropped)

function byDue(a, b) {
  return a.at - b.at || a.id - b.id;
}

/**
 * env: { now(), setTimeout, clearTimeout, requestAnimationFrame } – each defaults to the global of
 * that name, looked up at call time (so a test may install fakes, and Node simply has no frames).
 */
export function createTimers(env = {}) {
  const g = globalThis;
  const clock =
    typeof env.now === 'function'
      ? env.now
      : typeof performance !== 'undefined' && typeof performance.now === 'function'
        ? () => performance.now()
        : () => Date.now();
  const nativeSet = (fn, ms) => (env.setTimeout || g.setTimeout)(fn, ms);
  const nativeClear = (h) => (env.clearTimeout || g.clearTimeout)(h);
  const raf = (fn) => {
    const r = env.requestAnimationFrame || g.requestAnimationFrame;
    return typeof r === 'function' ? r(fn) : 0;
  };

  const list = []; // live timers, unordered
  const due = []; // scratch of pump()
  let nextId = 1;
  let urgent = 0; // pending short one-shots: they keep the frame chain alive
  let chainId = 0;
  let lastPumpAt = -1;
  let steadySince = -1; // first frame of the current gap-free run of frames
  let probeAt = -1; // when the pending probe was started (−1 = none pending)
  let lastProbeAt = -1;
  let stallFn = null;

  const stats = { rescued: 0, stalled: false, stalls: 0 };

  function setStalled(v) {
    if (stats.stalled === v) return;
    stats.stalled = v;
    if (v) stats.stalls++;
    if (stallFn) {
      try {
        stallFn(v);
      } catch (err) {
        console.error(err);
      }
    }
  }

  function onChain() {
    chainId = 0;
    pump();
    chain();
  }

  function chain() {
    if (urgent > 0 && chainId === 0) chainId = raf(onChain) || 0;
  }

  function remove(i) {
    if (i < 0) return;
    const t = list[i];
    if (t.urgent) urgent--;
    const last = list.pop();
    if (i < list.length) list[i] = last;
  }

  function arm(t, ms) {
    t.at = clock() + ms;
    t.native = nativeSet(t.onNative, ms);
  }

  function fire(t, fromPump) {
    if (t.dead) return;
    if (fromPump) nativeClear(t.native);
    if (t.every > 0) arm(t, t.every); // re-armed first: the callback may clear it
    else {
      t.dead = true;
      remove(list.indexOf(t));
    }
    if (!fromPump) {
      t.fn();
      return;
    }
    // inside a frame one failing callback must not take the frame (or the other timers) down; the
    // error still reaches window.onerror like any timer's
    try {
      t.fn();
    } catch (err) {
      if (typeof queueMicrotask === 'function') {
        queueMicrotask(() => {
          throw err;
        });
      } else console.error(err);
    }
  }

  function add(fn, ms, every) {
    if (typeof fn !== 'function') return 0;
    let d = Number(ms);
    if (!(d > 0)) d = 0;
    if (every && d < 1) d = 1;
    const t = { id: nextId++, fn, at: 0, every: every ? d : 0, native: 0, dead: false, urgent: !every && d <= SELF_PUMP_MS, onNative: null };
    t.onNative = () => fire(t, false);
    list.push(t);
    arm(t, d);
    if (t.urgent) {
      urgent++;
      chain();
    }
    return t.id;
  }

  /** Like setTimeout(fn, ms): fires once, also while the page's timer queue is stalled. → id (> 0) */
  function setTimer(fn, ms) {
    return add(fn, ms, false);
  }

  /** Like setInterval(fn, ms): every `ms` (≥ 1), measured from the last call. → id (> 0) */
  function setEvery(fn, ms) {
    return add(fn, ms, true);
  }

  /** Like clearTimeout / clearInterval; unknown, spent and falsy ids are ignored. */
  function clearTimer(id) {
    if (!id) return;
    for (let i = 0; i < list.length; i++) {
      const t = list[i];
      if (t.id !== id) continue;
      t.dead = true;
      nativeClear(t.native);
      remove(i);
      return;
    }
  }

  function onProbe() {
    probeAt = -1;
    setStalled(false);
  }

  /**
   * Once per display frame: fires every timer that is PUMP_SLACK_MS overdue (the browser's own
   * timer did not come) and runs the stall probe. Allocation-free while nothing is due. → timers fired
   */
  function pump(now) {
    const n = typeof now === 'number' ? now : clock();
    if (lastPumpAt < 0 || n - lastPumpAt > STEADY_GAP_MS || n < lastPumpAt) steadySince = n;
    lastPumpAt = n;

    if (probeAt < 0) {
      if (lastProbeAt < 0 || n - lastProbeAt >= PROBE_EVERY_MS) {
        lastProbeAt = n;
        probeAt = n;
        nativeSet(onProbe, 0);
      }
    } else if (!stats.stalled) {
      if (n - probeAt >= PROBE_STALL_MS && steadySince <= probeAt) setStalled(true);
    } else if (n - lastProbeAt >= REPROBE_MS) {
      lastProbeAt = n;
      nativeSet(onProbe, 0); // any probe that fires ends the stall
    }

    if (list.length === 0) return 0;
    const limit = n - PUMP_SLACK_MS;
    for (let i = 0; i < list.length; i++) {
      if (list[i].at <= limit) due.push(list[i]);
    }
    const count = due.length;
    if (count === 0) return 0;
    if (count > 1) due.sort(byDue);
    let fired = 0;
    for (let i = 0; i < count; i++) {
      if (due[i].dead) continue; // cleared by a callback earlier in this pump
      fire(due[i], true);
      fired++;
    }
    due.length = 0;
    stats.rescued += fired;
    return fired;
  }

  return {
    setTimer,
    setEvery,
    clearTimer,
    pump,
    stats,
    /** fn(stalled: boolean) – the timer queue stopped (true) or came back (false). One listener. */
    onStall(fn) {
      stallFn = typeof fn === 'function' ? fn : null;
    },
    /** Live timers (tests, debug overlay). */
    get count() {
      return list.length;
    },
  };
}

const shared = createTimers();

export const setTimer = shared.setTimer;
export const setEvery = shared.setEvery;
export const clearTimer = shared.clearTimer;
export const pumpTimers = shared.pump;
export const timerStats = shared.stats;
export const onTimerStall = shared.onStall;
export const timerCount = () => shared.count;

/** The same functions under their DOM names, for modules that take a `timers` object. */
export const robustTimers = {
  setTimeout: setTimer,
  clearTimeout: clearTimer,
  setInterval: setEvery,
  clearInterval: clearTimer,
};
