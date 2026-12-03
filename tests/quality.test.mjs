// 2.0 Phase 8: the automatic quality levels (src/render/quality.js) – when they step down, when up,
// what they never keep (2.0.1: a step down under a steady cadence with cheap frames is on trial – a
// frame-rate cap undoes it, a GPU slow at its fill rate keeps it).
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

/**
 * `seconds` of play on a device: device(level, i) → the frame interval (the governor's level feeds
 * back, as on a phone), each frame reporting `work` ms. → every change as [second, level, keep].
 */
function play(q, seconds, device, work) {
  const seen = [];
  let t = 0;
  for (let i = 0; t < seconds * 1000; i++) {
    const dt = device(q.level, i);
    t += dt;
    if (q.frame(dt, work)) seen.push([Math.round(t / 1000), q.params.id, q.state().keep]);
  }
  return seen;
}

const at30 = (lv, i) => 33.3 + (i % 2 ? 1 : -1); // 33.3 ± 1 ms on every level: a 30-Hz cap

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

test('2.0.1: a 30-Hz cap with cheap frames (iOS Low Power Mode, battery savers) – tried down to Sparsam, nothing gained: back at once, never saved', () => {
  const q = createQuality();
  // a minute capped at 30 Hz, 3 ms of work per frame: the steps come as before, but on trial
  assert.deepEqual(
    play(q, 60, at30, 3),
    [
      [3, 'medium', 'high'],
      [6, 'low', 'high'],
      [9, 'high', 'high'],
    ],
    'Mittel, Sparsam – the same cadence – and back to Hoch; the level to save never moved',
  );
  assert.equal(q.state().capped, true, 'this session runs under a cap');
  assert.equal(q.runEnd(), false);
  assert.deepEqual(play(q, 60, at30, 3), [], 'the next run of the session: no more tries');
  assert.equal(q.params.id, 'high');
  // a 20-Hz cap, frames at the work limit; one dropped frame (a GC pause) before the step proves nothing
  const q20 = createQuality();
  assert.deepEqual(play(q20, 60, (lv, i) => (i === 25 ? 100 : 50), CAP_WORK_MS).map((c) => c[1]), ['medium', 'low', 'high']);
  assert.equal(q20.state().keep, 'high');
  // the same intervals, but the frames fill them: the device itself is slow – saved at once
  const heavy = createQuality();
  assert.equal(feedWork(heavy, 30 * 4, 33.3, 24), 1, 'heavy frames at 30 Hz step down as before');
  assert.deepEqual([heavy.params.id, heavy.state().keep], ['medium', 'medium']);
  // dropped frames (irregular intervals) step down even with little work of the game's own
  const jank = createQuality();
  assert.equal(feedWork(jank, 40 * 4, (i) => (i % 2 ? 16.7 : 33.4), 4), 1);
  assert.deepEqual([jank.params.id, jank.state().keep], ['medium', 'medium']);
  // without a work time every slow second counts, as before
  const blind = createQuality();
  assert.equal(feed(blind, 30 * 4, 33.3), 1);
  assert.equal(blind.state().keep, 'medium');
});

test('2.0.1 review: one skipped frame in the second that steps down (30-Hz cap) is still a steady cadence – tried and undone, never saved', () => {
  // 30 Hz with cheap frames; in the third slow second, the one that decides, one frame is skipped
  // (66.7 ms among 33.3 ± 1): before, that second counted as unsteady and the step was saved
  const q = createQuality();
  const skipped = (lv, i) => (i === 75 ? 66.7 : at30(lv, i));
  const seen = play(q, 60, skipped, 3);
  assert.deepEqual(seen.map((c) => c[2]), ['high', 'high', 'high'], 'keep stays Hoch: ' + JSON.stringify(seen));
  assert.deepEqual([q.params.id, q.state().capped], ['high', true], 'tried, nothing gained: back on Hoch, a cap');
  // two skipped frames in one second are no steady cadence: a device that misses frames
  const twice = createQuality();
  const seen2 = play(twice, 10, (lv, i) => (i === 75 || i === 80 ? 66.7 : at30(lv, i)), 3);
  assert.equal(seen2[0] && seen2[0][2], 'medium', 'saved as a slow device: ' + JSON.stringify(seen2));
});

test('2.0.1 final check: a cap found in an earlier session (main.js keeps it a day) – no trials again, the level stays', () => {
  // the first session finds the cap: Mittel, Sparsam, back to Hoch
  const first = createQuality();
  assert.equal(play(first, 30, at30, 3).length, 3);
  assert.equal(first.state().capped, true);
  // the next session starts with the cap known: no resolution change at all
  const next = createQuality({ level: levelOf(first.state().keep), capped: true });
  assert.deepEqual(play(next, 60, at30, 3), [], 'steady 30 Hz: nothing tried');
  assert.equal(next.params.id, 'high');
  // a device that misses frames (not steady) still steps down under a known cap
  const slow = createQuality({ capped: true });
  assert.equal(feedWork(slow, 40 * 4, (i) => (i % 2 ? 16.7 : 33.4), 4), 1);
  assert.deepEqual([slow.params.id, slow.state().keep], ['medium', 'medium']);
});

test('2.0.1: a GPU slow at its fill rate (steady 30 Hz, little JS work) steps down – the step that shortens the interval stays and is saved', () => {
  // fill-bound on Hoch: Mittel reaches 60 fps
  const q = createQuality();
  assert.deepEqual(play(q, 120, (lv, i) => (lv === 0 ? at30(lv, i) : 16.7), 5.4), [[3, 'medium', 'high']], 'on trial at first');
  assert.deepEqual([q.params.id, q.state().keep, q.state().capped], ['medium', 'medium', false], '60 fps on Mittel: kept and saved');
  q.runEnd();
  assert.deepEqual(play(q, 60, (lv, i) => (lv === 0 ? at30(lv, i) : 16.7), 5.4), [], 'it stays there');
  // fill-bound on Hoch and Mittel: only Sparsam reaches 60 fps
  const weak = createQuality();
  assert.deepEqual(
    play(weak, 120, (lv, i) => (lv < 2 ? at30(lv, i) : 16.7), 5.4),
    [
      [3, 'medium', 'high'],
      [6, 'low', 'high'],
    ],
  );
  assert.equal(weak.state().keep, 'low', 'Sparsam helped: saved');
  // borderline: Mittel gets half its frames at 60 Hz – a gain, kept; the rest is ordinary jank
  const edge = createQuality();
  const changes = play(edge, 120, (lv, i) => (lv === 0 ? at30(lv, i) : lv === 1 ? (i % 2 ? 16.7 : 33.3) : 16.7), 5.4);
  assert.deepEqual(changes.map((c) => c[1]), ['medium', 'low']);
  assert.equal(edge.state().keep, 'low');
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
  // 2.0.1: a phone that found Mittel earlier plays a capped session – the trial leaves level and count alone
  const m = createQuality({ level: 1, smoothRuns: UP_AFTER - 1 });
  assert.deepEqual(play(m, 60, at30, 3).map((c) => c[1]), ['low', 'medium'], 'Sparsam tried, back to Mittel');
  assert.equal(m.runEnd(), false);
  assert.deepEqual([m.state().keep, m.state().smoothRuns], ['medium', UP_AFTER - 1]);
  feedWork(m, 1200, 16.6, 5);
  assert.equal(m.runEnd(), true, 'and the next smooth run still completes the count');
  assert.deepEqual([m.params.id, m.state().keep], ['high', 'high']);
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
