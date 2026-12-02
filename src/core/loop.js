// Fixed-timestep main loop on requestAnimationFrame.
//
//   const loop = createLoop({ step(dt) { ... }, frame(realDt, alpha) { ... } });
//   loop.start();
//
// step(dt)              advances the simulation in fixed DT (1/60 s) increments from an
//                       accumulator. Frame time is clamped to 0.25 s and at most 5 steps run
//                       per frame; a backlog beyond that is dropped, so a slow device slows
//                       down instead of spiralling.
// frame(realDt, alpha)  runs once per display frame, also while the simulation is paused
//                       (pause menu, level-up, results), so FX and UI keep animating.
//                       alpha = accumulator / DT in [0, 1): fraction of a step since the last
//                       simulation step (used for render extrapolation).
//
// loop.paused      stops simulation steps (rendering continues)
// loop.timeScale   scales simulation time (slow motion); presentation may read it too
// loop.hitStop(s)  freezes the simulation for s seconds of real time (longest request wins)
// loop.stats       { fps, frameMs, simMs, steps, peakMs } – frameMs/simMs are smoothed CPU
//                  milliseconds per rendered frame, peakMs the worst frame of the last 0.5 s;
//                  fps = frame callbacks per second (also while throttled)
// loop.throttle(fps)  battery saver for idle screens (stage 4): at most `fps` rendered frames per
//                  second – the display frames in between return at once (2.0: frames, never a timer,
//                  so Android's WebView.pauseTimers() cannot stop the loop; plan Phase 1.3); 0 = every
//                  display frame again, applied at once, so input that wakes an idle menu is answered
//                  on the very next display frame.
// loop.throttled   the current cap (0 = none)
// loop.kick()      back from an interruption (hidden page, lost focus, a stalled timer): makes sure
//                  exactly one frame is on its way and forgets the time that passed – the next
//                  frame starts from now with an empty accumulator, so no burst of catch-up steps
//                  follows, and a throttled loop renders that very next frame. Safe to call at any
//                  time; it never starts a second chain of frames.

export const DT = 1 / 60;
export const MAX_FRAME_DT = 0.25;
export const MAX_STEPS = 5;
const MAX_HIT_STOP = 0.25;
const STATS_WINDOW = 0.5;
const SMOOTH = 0.1;
const SKIP_SLACK_MS = 4; // a throttled frame this close to its slot runs (60 Hz at a 20 fps cap: every third)

export function createLoop({ step, frame, onError = null } = {}) {
  if (typeof step !== 'function' || typeof frame !== 'function') {
    throw new TypeError('createLoop: step(dt) and frame(realDt, alpha) are required');
  }

  let rafId = 0;
  let running = false;
  let forceNext = false; // kick(): the next display frame runs even when throttled
  let last = 0;
  let acc = 0;
  let hitStopLeft = 0;
  let windowFrames = 0;
  let windowTime = 0;
  let windowPeak = 0;
  let minFrameMs = 0; // throttle: least ms between two rendered frames (0 = every display frame)
  let capFps = 0;

  const stats = { fps: 0, frameMs: 0, simMs: 0, steps: 0, peakMs: 0 };

  const loop = {
    paused: false,
    timeScale: 1,
    alpha: 0,
    stats,
    start,
    stop,
    hitStop,
    throttle,
    kick,
    get running() {
      return running;
    },
    get hitStopLeft() {
      return hitStopLeft;
    },
    get throttled() {
      return capFps;
    },
  };

  /** Next frame: always the next display frame (throttled ones return early in tick). */
  function schedule() {
    rafId = requestAnimationFrame(tick);
  }

  function fail(err, phase) {
    if (onError) {
      try {
        onError(err, phase);
        return;
      } catch (inner) {
        console.error(inner);
      }
    }
    console.error(err);
  }

  function tick(now) {
    // Schedule first: an exception further down must never kill the loop.
    rafId = 0;
    schedule();
    // throttled: skip this display frame until the cap's slot has come (a returning frame costs nothing)
    if (minFrameMs > 0 && !forceNext && now - last < minFrameMs - SKIP_SLACK_MS) return;
    forceNext = false;

    let realDt = (now - last) / 1000;
    last = now;
    if (!(realDt > 0)) realDt = 0; // also catches NaN
    windowFrames++;
    windowTime += realDt;
    if (realDt > MAX_FRAME_DT) realDt = MAX_FRAME_DT;

    const t0 = performance.now();
    let steps = 0;
    if (!loop.paused) {
      let simDt = realDt;
      if (hitStopLeft > 0) {
        const used = hitStopLeft < simDt ? hitStopLeft : simDt;
        hitStopLeft -= used;
        simDt -= used;
      }
      const scale = loop.timeScale > 0 ? loop.timeScale : 0;
      acc += simDt * scale;
      while (acc >= DT && steps < MAX_STEPS) {
        try {
          step(DT);
        } catch (err) {
          fail(err, 'step');
          acc = 0;
          break;
        }
        acc -= DT;
        steps++;
      }
      if (acc >= DT) acc %= DT; // drop the backlog we could not run this frame
    }
    const t1 = performance.now();

    loop.alpha = acc / DT;
    try {
      frame(realDt, loop.alpha);
    } catch (err) {
      fail(err, 'frame');
    }
    const t2 = performance.now();

    const frameMs = t2 - t0;
    stats.steps = steps;
    stats.simMs += (t1 - t0 - stats.simMs) * SMOOTH;
    stats.frameMs += (frameMs - stats.frameMs) * SMOOTH;
    if (frameMs > windowPeak) windowPeak = frameMs;
    if (windowTime >= STATS_WINDOW) {
      stats.fps = Math.round(windowFrames / windowTime);
      stats.peakMs = windowPeak;
      windowFrames = 0;
      windowTime = 0;
      windowPeak = 0;
    }
  }

  function start() {
    if (running) return loop;
    running = true;
    last = performance.now();
    acc = 0;
    rafId = requestAnimationFrame(tick);
    return loop;
  }

  function stop() {
    running = false;
    cancelAnimationFrame(rafId);
    rafId = 0;
    forceNext = false;
    return loop;
  }

  /**
   * Caps rendered frames at `fps` per second (idle screens: the menu backdrop at ~10 fps saves
   * battery); 0 (or ≥ 60) lifts the cap at once – the very next display frame renders.
   */
  function throttle(fps) {
    const f = fps > 0 && fps < 60 ? fps : 0;
    if (f === capFps) return loop;
    capFps = f;
    minFrameMs = f > 0 ? 1000 / f : 0;
    if (running && rafId === 0) rafId = requestAnimationFrame(tick);
    return loop;
  }

  /** See the header: one frame on its way, no time debt. */
  function kick() {
    if (!running) return loop;
    last = performance.now();
    acc = 0;
    forceNext = true;
    if (rafId === 0) rafId = requestAnimationFrame(tick);
    return loop;
  }

  function hitStop(seconds) {
    const s = seconds > MAX_HIT_STOP ? MAX_HIT_STOP : seconds;
    if (s > hitStopLeft) hitStopLeft = s;
  }

  return loop;
}
