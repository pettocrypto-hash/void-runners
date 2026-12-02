// Lifecycle tests (node:test, ARCHITECTURE §17): the app lifecycle state machine
// (core/lifecycle.js: hold with grace, expiry, hidden / shown, self-healing, the diagnosis ring,
// DOM wiring), the timers that survive a stalled timer queue (core/timers.js: both clocks, the
// frame pump, the stall probe, the own frame chain) and the loop's kick() (core/loop.js: one frame
// on its way, no time debt, never a second chain). Everything runs on fake clocks – no real DOM,
// no real timers, fast.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ACTIVE, HIDDEN, HOLD_GRACE_MS, INACTIVE, LOG_SIZE, bindLifecycle, createLifecycle } from '../src/core/lifecycle.js';
import { PUMP_SLACK_MS, SELF_PUMP_MS, createTimers } from '../src/core/timers.js';
import { DT, createLoop } from '../src/core/loop.js';

// ---------------------------------------------------------------------------------------------
// helpers

/** A lifecycle on a fake clock that records every callback as [name, ...args]. */
function makeLife(extra = {}) {
  const clock = { t: 1000, wall: 1_700_000_000_000 };
  const calls = [];
  const rec =
    (name) =>
    (...args) => {
      while (args.length > 0 && args[args.length - 1] === undefined) args.pop(); // call(name, a, b) always passes two
      calls.push([name, ...args]);
    };
  const life = createLifecycle({
    now: () => clock.t,
    wall: () => clock.wall + clock.t,
    onHold: rec('hold'),
    onRelease: rec('release'),
    onExpire: rec('expire'),
    onHide: rec('hide'),
    onShow: rec('show'),
    onPageGone: rec('gone'),
    ...extra,
  });
  return { life, clock, calls, names: () => calls.map((c) => c[0]) };
}

/** Native timers under test control: they fire on advance() unless the queue is stalled. */
function makeNative() {
  const env = { t: 0, stalled: false };
  const queue = new Map();
  let nextId = 1;
  const frames = [];
  let nextFrame = 1;
  env.now = () => env.t;
  env.setTimeout = (fn, ms) => {
    const id = nextId++;
    queue.set(id, { fn, at: env.t + (ms > 0 ? ms : 0) });
    return id;
  };
  env.clearTimeout = (id) => {
    queue.delete(id);
  };
  env.requestAnimationFrame = (fn) => {
    const id = nextFrame++;
    frames.push({ id, fn });
    return id;
  };
  /** Moves the clock; native timers that are due fire (in order) unless stalled. */
  env.advance = (ms) => {
    const end = env.t + ms;
    for (;;) {
      if (env.stalled) break;
      let best = null;
      for (const [id, q] of queue) if (q.at <= end && (best === null || q.at < best[1].at)) best = [id, q];
      if (best === null) break;
      queue.delete(best[0]);
      env.t = Math.max(env.t, best[1].at);
      best[1].fn();
    }
    env.t = end;
  };
  /** Runs the display frames requested so far (one vsync). */
  env.frame = () => {
    const list = frames.splice(0);
    for (const f of list) f.fn(env.t);
    return list.length;
  };
  env.pendingFrames = () => frames.length;
  env.pendingTimers = () => queue.size;
  return env;
}

// ---------------------------------------------------------------------------------------------
// core/lifecycle.js

test('lifecycle: a short focus loss holds and releases on its own (no pause, no expiry)', () => {
  const { life, clock, calls, names } = makeLife();
  assert.equal(life.state, ACTIVE);
  life.set('focused', false, 'blur');
  assert.equal(life.state, INACTIVE);
  assert.equal(life.holding, true);
  assert.deepEqual(names(), ['hold']);
  clock.t += HOLD_GRACE_MS - 100;
  life.update();
  assert.deepEqual(names(), ['hold'], 'no expiry inside the grace');
  life.set('focused', true, 'focus');
  assert.equal(life.state, ACTIVE);
  assert.equal(life.holding, false);
  assert.deepEqual(calls[1], ['release', HOLD_GRACE_MS - 100, false]);
});

test('lifecycle: a long focus loss expires once, the later release is marked late', () => {
  const { life, clock, calls, names } = makeLife();
  life.set('focused', false, 'blur');
  clock.t += HOLD_GRACE_MS;
  life.update();
  life.update();
  clock.t += 5000;
  life.update();
  assert.deepEqual(names(), ['hold', 'expire'], 'exactly one expiry');
  assert.equal(life.holding, false, 'no longer holding: the pause took over');
  assert.equal(life.state, INACTIVE);
  life.set('focused', true, 'focus');
  const rel = calls.find((c) => c[0] === 'release');
  assert.equal(rel[2], true, 'late release');
  assert.equal(rel[1], HOLD_GRACE_MS + 5000);
});

test('lifecycle: hidden and shown again – hide once, show with the time away, a running hold ends', () => {
  const { life, clock, calls, names } = makeLife();
  life.set('focused', false, 'blur'); // the shade first …
  clock.t += 300;
  life.set('visible', false, 'hidden'); // … then the app goes to the background
  assert.equal(life.state, HIDDEN);
  clock.t += 60_000;
  life.update(); // no frames while hidden in reality; a stray one must not expire anything
  assert.ok(!names().includes('expire'));
  life.set('focused', true, 'focus'); // focus while hidden: still hidden
  assert.equal(life.state, HIDDEN);
  life.set('visible', true, 'visible');
  assert.equal(life.state, ACTIVE);
  assert.deepEqual(names(), ['hold', 'hide', 'show']);
  assert.deepEqual(calls[1], ['hide', 'hidden']);
  assert.deepEqual(calls[2], ['show', 60_000, ACTIVE]);
});

test('lifecycle: shown again without focus – the hold and its grace start right away', () => {
  const { life, clock, calls, names } = makeLife();
  life.set('visible', false, 'hidden');
  life.set('focused', false, 'blur');
  clock.t += 2000;
  life.set('visible', true, 'visible');
  assert.equal(life.state, INACTIVE);
  assert.deepEqual(names(), ['hide', 'show', 'hold']);
  assert.equal(calls[1][2], INACTIVE);
  clock.t += HOLD_GRACE_MS;
  life.update();
  assert.equal(names().at(-1), 'expire');
});

test('lifecycle: the native pause is a third fact; touch() heals lost focus and resume events', () => {
  const { life, names } = makeLife();
  life.set('native', false, 'app-pause');
  assert.equal(life.state, INACTIVE);
  assert.equal(life.nativeActive, false);
  life.set('focused', false, 'blur');
  life.touch(); // the 'resume' and 'focus' never came, but a finger is on the glass
  assert.equal(life.state, ACTIVE);
  assert.equal(life.focused, true);
  assert.equal(life.nativeActive, true);
  assert.deepEqual(names(), ['hold', 'release']);
  life.touch(); // all fine: nothing happens
  assert.deepEqual(names(), ['hold', 'release']);
});

test('lifecycle: visibility heals only when the document agrees (touch and frames)', () => {
  let docHidden = true;
  const { life, names } = makeLife({ isHidden: () => docHidden });
  life.set('visible', false, 'hidden');
  life.touch();
  life.update();
  assert.equal(life.state, HIDDEN, 'the document still says hidden: no healing');
  docHidden = false; // the "visible" event got lost
  life.update();
  assert.equal(life.state, ACTIVE, 'a frame on a visible document heals');
  assert.deepEqual(names(), ['hide', 'show']);
  assert.ok(life.log.some((e) => e[1] === 'heal-visible'));

  const b = makeLife({ isHidden: () => false });
  b.life.set('visible', false, 'hidden');
  b.life.touch();
  assert.equal(b.life.state, ACTIVE, 'a touch on a visible document heals too');

  const c = makeLife(); // no isHidden: never heals visibility on its own
  c.life.set('visible', false, 'hidden');
  c.life.touch();
  c.life.update();
  assert.equal(c.life.state, HIDDEN);
});

test('lifecycle: pagehide hides once and reports onPageGone every time', () => {
  const { life, names } = makeLife();
  life.pageGone();
  life.pageGone();
  assert.deepEqual(names(), ['hide', 'gone', 'gone']);
});

test('lifecycle: the diagnosis ring is bounded, handler errors are caught and logged', () => {
  const err = console.error;
  console.error = () => {};
  try {
    const { life } = makeLife({
      onHold: () => {
        throw new Error('boom');
      },
    });
    life.set('focused', false, 'blur');
    assert.equal(life.state, INACTIVE, 'the state machine goes on');
    assert.ok(life.log.some((e) => e[1] === 'error' && String(e[3]).includes('boom')));
    for (let i = 0; i < LOG_SIZE * 2; i++) life.note('n', i);
    assert.equal(life.log.length, LOG_SIZE);
    assert.equal(life.log.at(-1)[3], LOG_SIZE * 2 - 1);
    const e = life.log.at(-1);
    assert.equal(typeof e[0], 'number');
    assert.equal(e[2], INACTIVE, 'each line carries the state');
    life.set('focused', false, 'blur');
    assert.equal(life.log.at(-1)[3], 'same', 'repeated events are logged as such');
  } finally {
    console.error = err;
  }
});

test('lifecycle: bindLifecycle maps the DOM events and unbinds them again', () => {
  const make = () => {
    const l = new Map();
    return {
      l,
      addEventListener: (t, fn) => l.set(t, fn),
      removeEventListener: (t, fn) => {
        if (l.get(t) === fn) l.delete(t);
      },
      fire: (t, e) => l.get(t) && l.get(t)(e || {}),
    };
  };
  const win = make();
  const doc = make();
  doc.hidden = false;
  const { life, names } = makeLife();
  const unbind = bindLifecycle(life, win, doc);
  win.fire('blur');
  win.fire('focus');
  doc.hidden = true;
  doc.fire('visibilitychange');
  doc.hidden = false;
  doc.fire('visibilitychange');
  win.fire('pageshow', { persisted: false }); // a normal load: nothing
  doc.fire('freeze');
  doc.fire('resume');
  win.fire('pagehide');
  assert.deepEqual(names(), ['hold', 'release', 'hide', 'show', 'hide', 'gone']);
  assert.ok(life.log.some((e) => e[1] === 'freeze'));
  unbind();
  assert.equal(win.l.size + doc.l.size, 0);
});

// ---------------------------------------------------------------------------------------------
// core/timers.js

test('timers: healthy timers fire from the browser, the pump never fires them twice', () => {
  const env = makeNative();
  const T = createTimers(env);
  const got = [];
  T.setTimer(() => got.push('a'), 100);
  T.setTimer(() => got.push('b'), 50);
  for (let i = 0; i < 20; i++) {
    env.advance(16);
    T.pump();
  }
  assert.deepEqual(got, ['b', 'a']);
  assert.equal(T.stats.rescued, 0, 'the pump had nothing to rescue');
  assert.equal(T.count, 0);
});

test('timers: a stalled timer queue – the pump fires them in order, a cleared one never', () => {
  const env = makeNative();
  const T = createTimers(env);
  env.stalled = true; // WebView.pauseTimers(): no setTimeout fires any more, frames go on
  const got = [];
  T.setTimer(() => got.push(200), 200);
  const c = T.setTimer(() => got.push('cleared'), 100);
  T.setTimer(() => got.push(150), 150);
  T.setTimer(() => got.push(0), 0);
  T.clearTimer(c);
  T.clearTimer(c); // twice: ignored
  T.clearTimer(0);
  T.clearTimer(12345);
  env.advance(PUMP_SLACK_MS - 1);
  T.pump();
  assert.deepEqual(got, [], 'not late enough yet: the browser goes first');
  for (let i = 0; i < 20; i++) {
    env.advance(16);
    T.pump();
  }
  assert.deepEqual(got, [0, 150, 200]);
  assert.equal(T.stats.rescued, 3);
  env.stalled = false;
  env.advance(1000); // the native timers were cleared when the pump fired them
  assert.deepEqual(got, [0, 150, 200]);
  assert.equal(env.pendingTimers(), 0, 'nothing left (the probe fired too)');
});

test('timers: setEvery repeats on both clocks and can clear itself', () => {
  const env = makeNative();
  const T = createTimers(env);
  let n = 0;
  const id = T.setEvery(() => {
    n++;
    if (n === 5) T.clearTimer(id);
  }, 100);
  env.advance(250);
  assert.equal(n, 2, 'healthy: from the browser');
  env.stalled = true;
  for (let i = 0; i < 60; i++) {
    env.advance(16);
    T.pump();
  }
  assert.equal(n, 5, 'stalled: from the pump, until it cleared itself');
  assert.equal(T.count, 0);
});

test('timers: a callback that throws inside the pump does not stop the others', () => {
  const env = makeNative();
  const T = createTimers(env);
  const qm = globalThis.queueMicrotask;
  const thrown = [];
  globalThis.queueMicrotask = (fn) => {
    try {
      fn();
    } catch (err) {
      thrown.push(err.message);
    }
  };
  try {
    env.stalled = true;
    const got = [];
    T.setTimer(() => {
      throw new Error('bad');
    }, 10);
    T.setTimer(() => got.push('ok'), 20);
    env.advance(200);
    T.pump();
    assert.deepEqual(got, ['ok']);
    assert.deepEqual(thrown, ['bad'], 'the error is rethrown outside the frame');
  } finally {
    globalThis.queueMicrotask = qm;
  }
});

test('timers: the stall probe reports a stopped queue under steady frames, and its return', () => {
  const env = makeNative();
  const T = createTimers(env);
  const seen = [];
  T.onStall((v) => seen.push(v));
  for (let i = 0; i < 30; i++) {
    env.advance(16);
    T.pump();
  }
  assert.deepEqual(seen, [], 'healthy: nothing reported');
  env.stalled = true;
  for (let i = 0; i < 200; i++) {
    env.advance(16);
    T.pump();
  }
  assert.deepEqual(seen, [true], 'reported once');
  assert.equal(T.stats.stalled, true);
  assert.equal(T.stats.stalls, 1);
  env.stalled = false;
  env.advance(16);
  T.pump();
  assert.deepEqual(seen, [true, false]);
  assert.equal(T.stats.stalled, false);
});

test('timers: a probe that was dropped (cleared timer queue) – the return is still noticed', () => {
  const env = makeNative();
  const T = createTimers(env);
  const seen = [];
  T.onStall((v) => seen.push(v));
  env.stalled = true;
  for (let i = 0; i < 100; i++) {
    env.advance(16);
    T.pump();
  }
  assert.deepEqual(seen, [true]);
  // the queue was cleared, not paused: every pending native timer is gone
  for (let id = 0; id < 10_000; id++) env.clearTimeout(id);
  env.stalled = false;
  for (let i = 0; i < 400 && seen.length < 2; i++) {
    env.advance(16);
    T.pump();
  }
  assert.deepEqual(seen, [true, false], 'a fresh probe found the timers back');
});

test('timers: a gap between frames (hidden page) is no stall', () => {
  const env = makeNative();
  const T = createTimers(env);
  const seen = [];
  T.onStall((v) => seen.push(v));
  T.pump();
  env.stalled = true; // hidden: neither timers nor frames
  env.advance(30_000);
  T.pump(); // first frame after the return: the probe waited through the gap
  env.stalled = false;
  env.advance(16);
  T.pump();
  assert.deepEqual(seen, []);
});

test('timers: short one-shots keep their own frame chain (boot, idle screens), long ones do not', () => {
  const env = makeNative();
  const T = createTimers(env);
  T.setTimer(() => {}, SELF_PUMP_MS + 1);
  T.setEvery(() => {}, 100);
  assert.equal(env.pendingFrames(), 0, 'no chain for long or repeating timers');
  env.stalled = true;
  let fired = 0;
  T.setTimer(() => fired++, 150);
  T.setTimer(() => fired++, 300);
  assert.equal(env.pendingFrames(), 1, 'one chain, however many short timers');
  let frames = 0;
  while (env.pendingFrames() > 0 && frames < 100) {
    env.advance(16);
    env.frame();
    frames++;
  }
  assert.equal(fired, 2, 'the chain alone rescued them (no loop pump)');
  assert.equal(env.pendingFrames(), 0, 'and stopped afterwards');
  assert.ok(frames < 30);
});

// ---------------------------------------------------------------------------------------------
// core/loop.js: kick()

function withFakeDom(fn) {
  const g = globalThis;
  const saved = { raf: g.requestAnimationFrame, caf: g.cancelAnimationFrame, st: g.setTimeout, ct: g.clearTimeout, perf: g.performance };
  const env = { t: 0, frames: new Map(), timers: new Map(), id: 1 };
  g.performance = { now: () => env.t };
  g.requestAnimationFrame = (f) => {
    const id = env.id++;
    env.frames.set(id, f);
    return id;
  };
  g.cancelAnimationFrame = (id) => env.frames.delete(id);
  g.setTimeout = (f, ms) => {
    const id = env.id++;
    env.timers.set(id, { f, at: env.t + ms });
    return id;
  };
  g.clearTimeout = (id) => env.timers.delete(id);
  env.vsync = (ms = 1000 / 60) => {
    env.t += ms;
    const list = [...env.frames.values()];
    env.frames.clear();
    for (const f of list) f(env.t);
    return list.length;
  };
  try {
    fn(env);
  } finally {
    g.requestAnimationFrame = saved.raf;
    g.cancelAnimationFrame = saved.caf;
    g.setTimeout = saved.st;
    g.clearTimeout = saved.ct;
    g.performance = saved.perf;
  }
}

test('loop: kick() forgets the time away – no burst of catch-up steps, one frame on its way', () => {
  withFakeDom((env) => {
    let steps = 0;
    const loop = createLoop({ step: () => steps++, frame: () => {} });
    loop.kick(); // not running: nothing
    assert.equal(env.frames.size, 0);
    loop.start();
    assert.equal(env.frames.size, 1);
    for (let i = 0; i < 60; i++) env.vsync();
    assert.ok(Math.abs(steps - 60) <= 1, `about one step per frame (${steps})`);

    // without kick: a 5 s stall ends in a burst (clamped to MAX_STEPS)
    env.t += 5000;
    steps = 0;
    env.vsync();
    assert.ok(steps >= 5, `burst without kick (${steps})`);

    // with kick: the frame after the return runs at most one step
    env.t += 5000;
    loop.kick();
    loop.kick();
    loop.kick();
    assert.equal(env.frames.size, 1, 'never a second chain');
    steps = 0;
    env.vsync();
    assert.ok(steps <= 1, `no catch-up after kick (${steps})`);
    assert.equal(env.frames.size, 1);
    loop.stop();
  });
});

test('loop: a throttled loop skips display frames – no timer, so paused timers (WebView.pauseTimers) cannot stop it', () => {
  withFakeDom((env) => {
    let frames = 0;
    const loop = createLoop({ step: () => {}, frame: () => frames++ });
    loop.start();
    env.vsync();
    loop.throttle(10);
    frames = 0;
    for (let i = 0; i < 120; i++) {
      env.vsync(); // 2 s at 60 Hz; the fake timers never fire (like a WebView with paused timers)
      assert.equal(env.frames.size, 1, 'always exactly one display frame on its way');
    }
    assert.equal(env.timers.size, 0, 'never a timer');
    assert.ok(frames >= 18 && frames <= 21, `about 10 rendered frames per second (${frames} in 2 s)`);
    // kick: the very next display frame renders, the cap itself stays (the idle logic lifts it)
    env.vsync();
    const before = frames;
    loop.kick();
    loop.kick();
    assert.equal(env.frames.size, 1, 'never a second chain');
    env.vsync();
    assert.equal(frames, before + 1);
    assert.equal(loop.throttled, 10);
    // lifting the cap: every display frame renders again at once
    loop.throttle(0);
    const b2 = frames;
    for (let i = 0; i < 5; i++) env.vsync();
    assert.equal(frames, b2 + 5);
    loop.stop();
    assert.equal(env.frames.size + env.timers.size, 0);
  });
});

test('loop: DT is the fixed 60 Hz step', () => {
  assert.equal(DT, 1 / 60);
});
