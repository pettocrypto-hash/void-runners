// 2.0 Phase 8: the automatic quality levels (src/render/quality.js) – when they step down, when up,
// what they never react to (2.0 audit: a frame-rate cap with cheap frames).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CAP_WORK_MS, LEVELS, UP_AFTER, createQuality, levelOf } from '../src/render/quality.js';

/** n frames of dt ms each. */
function feed(q, n, dt) {
  let changed = 0;
  for (let i = 0; i < n; i++) if (q.frame(dt)) changed++;
  return changed;
}

/** n frames, each reporting `work` ms of game work (main.js: loop.stats.frameMs); dt may be a function of i. */
function feedWork(q, n, dt, work) {
  let changed = 0;
  for (let i = 0; i < n; i++) if (q.frame(typeof dt === 'function' ? dt(i) : dt, work)) changed++;
  return changed;
}

test('levels: high → medium → low lower the resolution, particles, flashes and motes', () => {
  assert.deepEqual(LEVELS.map((l) => l.id), ['high', 'medium', 'low']);
  for (let i = 1; i < LEVELS.length; i++) {
    for (const k of ['dprCap', 'particles', 'glow', 'motes']) assert.ok(LEVELS[i][k] < LEVELS[i - 1][k], `${LEVELS[i].id}.${k}`);
  }
  assert.equal(levelOf('medium'), 1);
  assert.equal(levelOf('nope'), -1);
});

test('down: three slow seconds in a row step one level down, then a hold; smooth play never does', () => {
  const q = createQuality();
  assert.equal(feed(q, 600, 16.7), 0, '10 s at 60 fps');
  assert.equal(q.level, 0);
  assert.equal(feed(q, 2 * 40, 25), 0, 'two slow seconds are not enough');
  assert.equal(feed(q, 60, 16.7), 0, 'a good second resets the count');
  assert.equal(feed(q, 3 * 40, 25), 1, 'three slow seconds (40 fps)');
  assert.equal(q.params.id, 'medium');
  assert.equal(feed(q, 4 * 40, 25), 0, 'the hold: no second step right away');
  assert.equal(feed(q, 10 * 40, 25), 1, 'still slow after the hold → low');
  assert.equal(q.params.id, 'low');
  assert.equal(feed(q, 20 * 40, 25), 0, 'nothing below low');
});

test('down: every fourth frame missed counts as slow even at a good average', () => {
  const q = createQuality();
  let changed = 0;
  for (let s = 0; s < 4; s++) {
    for (let i = 0; i < 60; i++) if (q.frame(i % 3 === 0 ? 30 : 12)) changed++; // a third over 25 ms, average 18 ms
  }
  assert.equal(changed, 1);
  assert.equal(q.level, 1);
});

test('2.0 audit: a 30-Hz cap with cheap frames (iOS Low Power Mode, battery savers) is no slow device', () => {
  const q = createQuality();
  assert.equal(feedWork(q, 30 * 60, 33.3, 3), 0, 'a minute capped at 30 Hz, 3 ms of work per frame');
  assert.equal(q.params.id, 'high');
  assert.equal(feedWork(createQuality(), 30 * 60, 50, CAP_WORK_MS), 0, 'a 20-Hz cap, frames at the work limit');
  // the same intervals, but the frames fill them: the device itself is slow
  const heavy = createQuality();
  assert.equal(feedWork(heavy, 30 * 4, 33.3, 24), 1, 'heavy frames at 30 Hz step down as before');
  assert.equal(heavy.params.id, 'medium');
  // dropped frames (irregular intervals) step down even with little work of the game's own
  const jank = createQuality();
  assert.equal(feedWork(jank, 40 * 4, (i) => (i % 2 ? 16.7 : 33.4), 4), 1);
  assert.equal(jank.params.id, 'medium');
  // without a work time every slow second counts, as before
  assert.equal(feed(createQuality(), 30 * 4, 33.3), 1);
});

test('2.0 audit: a run under a frame-rate cap neither counts as smooth nor resets the count', () => {
  const q = createQuality({ level: 2, smoothRuns: UP_AFTER - 1 });
  assert.equal(feedWork(q, 30 * 60, 33.3, 3), 0, 'a whole run capped at 30 Hz');
  assert.equal(q.runEnd(), false);
  assert.equal(q.state().smoothRuns, UP_AFTER - 1, 'the count waits for a run it can judge');
  assert.equal(q.params.id, 'low');
  feedWork(q, 1200, 16.6, 5); // the cap is gone: a smooth run
  assert.equal(q.runEnd(), true, 'the next smooth run completes the count');
  assert.equal(q.params.id, 'medium');
});

test('stalls and returns from the background are no render cost', () => {
  const q = createQuality();
  assert.equal(feed(q, 50, 400), 0);
  assert.equal(feed(q, 50, 0), 0);
  assert.equal(q.level, 0);
});

test('up: only after enough smooth runs in a row; a short run does not count, a slow run resets', () => {
  const q = createQuality({ level: 2 });
  const smoothRun = () => {
    feed(q, 1200, 16.6); // 20 s at 60 fps
    return q.runEnd();
  };
  for (let i = 1; i < UP_AFTER; i++) assert.equal(smoothRun(), false, `run ${i}`);
  feed(q, 300, 16.6); // 5 s: too short to judge
  assert.equal(q.runEnd(), false);
  assert.equal(q.state().smoothRuns, UP_AFTER - 1, 'the short run left the count alone');
  assert.equal(smoothRun(), true, 'the third smooth run → one level up');
  assert.equal(q.params.id, 'medium');
  // a run with stutters resets the count
  smoothRun();
  feed(q, 1200, 19);
  assert.equal(q.runEnd(), false);
  assert.equal(q.state().smoothRuns, 0);
  // a run that stepped down never counts as smooth
  const d = createQuality({ level: 0 });
  feed(d, 4 * 40, 25);
  feed(d, 1200, 16.6);
  assert.equal(d.runEnd(), false);
  assert.equal(d.state().smoothRuns, 0);
});

test('a fixed level (Einstellungen → Grafik) never moves', () => {
  const q = createQuality({ auto: false, level: 0 });
  assert.equal(feed(q, 20 * 40, 30), 0);
  for (let i = 0; i < 5; i++) {
    feed(q, 1200, 16.6);
    assert.equal(q.runEnd(), false);
  }
  assert.equal(q.level, 0);
  q.setLevel(2);
  assert.equal(q.params.id, 'low');
  q.setLevel(9);
  assert.equal(q.level, 2, 'clamped');
});

test('2.0.1: Maximal is the full resolution, chosen by hand only – Auto never climbs above Hoch', async () => {
  const { MAX, QUALITY_IDS } = await import('../src/render/quality.js');
  const { QUALITY_SETTINGS, normalizeProfile, defaultProfile } = await import('../src/meta/profile.js');
  assert.equal(MAX.id, 'max');
  assert.equal(MAX.dprCap, 3, 'the device resolution up to DPR 3');
  assert.ok(MAX.dprCap > LEVELS[0].dprCap, 'sharper than Hoch');
  for (const k of ['particles', 'glow', 'motes']) assert.equal(MAX[k], LEVELS[0][k], `${k} as Hoch`);
  assert.equal(levelOf('max'), -1, 'not a level of the governor');
  assert.deepEqual(QUALITY_IDS, ['auto', 'max', 'high', 'medium', 'low']);
  assert.ok(QUALITY_SETTINGS.includes('max'), 'a saved "max" survives the profile check');
  const p = defaultProfile(0);
  p.settings.quality = 'max';
  assert.equal(normalizeProfile(p).settings.quality, 'max');
  const q = createQuality();
  for (let r = 0; r < 12; r++) {
    feed(q, 900, 16.7);
    q.runEnd();
  }
  assert.equal(q.params.id, 'high', 'twelve smooth runs: Auto stays on Hoch');
});
