// Automatic quality levels (2.0 Phase 8, PLAN-2.0.md): the renderer's resolution cap, the particle
// budget, the size of the big additive flashes and the background motes follow the frame rate the
// device really reaches in a run. No DOM, no clock: main.js feeds the frame intervals it measured.
//
//   const q = createQuality({ level?, auto?, smoothRuns? })
//   q.frame(dtMs, workMs?) → true when the level changed (call once per frame of active play only:
//                   not in the menu, a pause, an idle-throttled loop or right after the app came back);
//                   workMs = what a frame of the game costs (main.js: loop.stats.frameMs, step + draw)
//   q.runEnd() → true when the level went up (after UP_AFTER smooth runs in a row)
//   q.params → LEVELS[level]: { id, label, dprCap, particles, glow, motes }
//   q.level, q.keep (the level to save for this device), q.auto, q.setAuto(on), q.setLevel(i),
//   q.state() → { level, auto, smoothRuns, keep, capped } (ids); createQuality({ level, auto, smoothRuns, capped })
//
// Down: three seconds in a row below 48 fps on average, or with more than a quarter of the frames
// over 25 ms (a missed 60-Hz frame every fourth) → one level lower, then at least HOLD_MS before the
// next step. Up: never during a run (a resize rebuilds every sprite – a hitch in the middle of a
// fight), except to undo a trial below; after UP_AFTER runs in a row that stayed smooth (≥ 57 fps,
// < 3 % slow frames) the next run starts one level higher. A run that had to step down resets the
// count. main.js saves keep and the count per device (localStorage), so a slow phone starts on its
// level the next time.
// A steady cadence with cheap frames (2.0.1): slow seconds whose intervals are steady (spread
// ≤ CAP_SPREAD of their mean, the second's single longest interval left out – one skipped frame under
// a 30-Hz cap is no unsteady cadence) while the frames' own work stays small (≤ CAP_WORK_MS) are either a
// frame-rate cap – iOS Low Power Mode and battery savers hold requestAnimationFrame at 30 Hz, which a
// lower resolution cannot lift – or a GPU that is slow in its own process (fill rate), which the
// work time cannot see. So they step down as before, but the step is on trial and not saved (keep
// stays): an interval clearly shorter than before (by CAP_SPREAD) proves the GPU, and the step stays
// and is saved. TRIAL_SECONDS steady seconds without that gain try the next level – and at the lowest
// one the cadence is a cap: the level that was kept comes back at once, and this session stops trying
// (capped: steady seconds count neither way). Steady seconds are left out of the run's judgement
// (a run under a cap neither counts as smooth nor resets the count). Without workMs every slow second
// counts as before.
import { t } from '../core/i18n.js'; // 2.0: the level names shown in the settings ("gerade: Hoch")
export const LEVELS = Object.freeze([
  Object.freeze({ id: 'high', label: t('Hoch'), dprCap: 2, particles: 1, glow: 1, motes: 1 }),
  Object.freeze({ id: 'medium', label: t('Mittel'), dprCap: 1.5, particles: 0.6, glow: 0.8, motes: 0.6 }),
  Object.freeze({ id: 'low', label: t('Sparsam'), dprCap: 1, particles: 0.35, glow: 0.6, motes: 0.3 }),
]);
/**
 * 2.0.1 – "Grafik: Maximal": the device's full screen resolution (up to DPR 3; "Hoch" stops at 2, so on
 * a DPR 2.5 phone it drew 80 % and the picture looked soft next to the sharp HUD – user report
 * 03.12.2026). Manual only: Auto stays on LEVELS, at best "Hoch" (battery, older phones).
 */
export const MAX = Object.freeze({ id: 'max', label: t('Maximal'), dprCap: 3, particles: 1, glow: 1, motes: 1 });
export const QUALITY_IDS = Object.freeze(['auto', MAX.id, ...LEVELS.map((l) => l.id)]);

const SLOW_AVG_MS = 20.8; // 48 fps
const SLOW_FRAME_MS = 25;
const SLOW_SHARE = 0.25;
const BAD_SECONDS = 3;
const HOLD_MS = 8000;
const SMOOTH_AVG_MS = 17.6; // 57 fps
const SMOOTH_SLOW_SHARE = 0.03;
export const UP_AFTER = 3;
// a steady cadence with cheap frames (see the header): little work per frame, steady intervals
export const CAP_WORK_MS = 10;
export const CAP_SPREAD = 0.15;
export const TRIAL_SECONDS = 3; // steady seconds without a gain before a trial step counts as failed

const clampLevel = (i) => (Number.isInteger(i) ? Math.max(0, Math.min(LEVELS.length - 1, i)) : 0);

export function levelOf(id) {
  const i = LEVELS.findIndex((l) => l.id === id);
  return i < 0 ? -1 : i;
}

export function createQuality(opts = {}) {
  let level = clampLevel(opts.level);
  let auto = opts.auto !== false;
  let smoothRuns = Number.isInteger(opts.smoothRuns) && opts.smoothRuns > 0 ? opts.smoothRuns : 0;
  // the current second
  let acc = 0;
  let frames = 0;
  let slow = 0;
  let accSq = 0; // Σ dt² (the spread of the intervals)
  let maxDt = 0; // the second's longest interval: left out of its spread
  let work = 0; // Σ workMs of the frames that reported it
  let worked = 0;
  let badSeconds = 0;
  let played = 0; // ms of active play (the clock for the hold)
  let holdUntil = 0;
  // trial steps (header): keep = the level worth saving; below it, the step(s) down are on trial
  let keep = level;
  let trialAvg = 0; // the interval the trial has to beat (the second that stepped down)
  let trialSeconds = 0;
  // this session runs under a frame-rate cap – or an earlier one found it (opts.capped: main.js keeps it a
  // day, final check 2.0.1: else every session under a 30-Hz cap tried Mittel and Sparsam again, three
  // resolution changes and sprite rebuilds in the first 9 s of play)
  let capped = opts.capped === true;
  // the whole run
  let runMs = 0;
  let runFrames = 0;
  let runSlow = 0;
  let runDowned = false;

  /** One level down (or back to keep after a failed trial): the hold starts, the run never counts as smooth. */
  function moveTo(i) {
    level = i;
    badSeconds = 0;
    trialSeconds = 0;
    holdUntil = played + HOLD_MS;
    runDowned = true;
    return true;
  }

  return {
    frame(dtMs, workMs) {
      if (!(dtMs > 0) || dtMs > 250) return false; // a stall or a return from the background: no render cost
      played += dtMs;
      acc += dtMs;
      accSq += dtMs * dtMs;
      if (dtMs > maxDt) maxDt = dtMs;
      frames++;
      runMs += dtMs;
      runFrames++;
      if (dtMs > SLOW_FRAME_MS) {
        slow++;
        runSlow++;
      }
      if (Number.isFinite(workMs) && workMs >= 0) {
        work += workMs;
        worked++;
      }
      if (acc < 1000) return false;
      const avg = acc / frames;
      const share = slow / frames;
      const slowSecond = avg > SLOW_AVG_MS || share > SLOW_SHARE;
      // steady intervals and cheap frames (header): a cap or the GPU – the run's judgement leaves it out.
      // The spread leaves out the second's longest interval (2.0.1 review: one skipped frame at 30 Hz,
      // 66.7 ms among 33.3, made the deciding second unsteady – 17 % – and saved the step as a slow
      // device's; over many capped sessions a phone in Low Power Mode drifted down to Sparsam)
      const rest = frames - 1;
      const restAvg = rest > 0 ? (acc - maxDt) / rest : avg;
      const spread = rest > 0 ? Math.sqrt(Math.max(0, (accSq - maxDt * maxDt) / rest - restAvg * restAvg)) : 0;
      const steady = slowSecond && worked * 2 > frames && work / worked <= CAP_WORK_MS && spread <= CAP_SPREAD * restAvg;
      if (steady) {
        runMs -= acc;
        runFrames -= frames;
        runSlow -= slow;
      }
      acc = 0;
      frames = 0;
      slow = 0;
      accSq = 0;
      maxDt = 0;
      work = 0;
      worked = 0;
      const trial = auto && level !== keep;
      if (trial && avg < trialAvg * (1 - CAP_SPREAD)) {
        // the interval got clearly shorter: the GPU was the limit – the step stays and is saved
        keep = level;
        trialSeconds = 0;
        smoothRuns = 0;
      } else if (trial && steady && ++trialSeconds >= TRIAL_SECONDS) {
        // the same cadence a level lower: the next one is tried; nothing gained down to the lowest – a cap
        if (level < LEVELS.length - 1) return moveTo(level + 1);
        capped = true;
        return moveTo(keep);
      }
      // a cap's steady seconds (or those of a trial, which judges them) are no slow device
      const bad = slowSecond && !(steady && (capped || level !== keep));
      badSeconds = bad ? badSeconds + 1 : 0;
      if (!auto || played < holdUntil || badSeconds < BAD_SECONDS || level >= LEVELS.length - 1) return false;
      // the second that steps down decides (one dropped frame earlier on – a GC pause – proves nothing)
      if (steady && level === keep) trialAvg = avg; // on trial: keep stays
      else {
        keep = level + 1; // a slow device: the step is saved
        smoothRuns = 0;
      }
      return moveTo(level + 1);
    },
    runEnd() {
      const judged = runFrames > 600; // at least ~10 s of play: a quick death says nothing
      const smooth = judged && runMs / runFrames <= SMOOTH_AVG_MS && runSlow / runFrames < SMOOTH_SLOW_SHARE;
      const downed = runDowned;
      runMs = 0;
      runFrames = 0;
      runSlow = 0;
      runDowned = false;
      acc = 0;
      frames = 0;
      slow = 0;
      accSq = 0;
      maxDt = 0;
      work = 0;
      worked = 0;
      badSeconds = 0;
      if (!auto || downed || !judged) return false;
      if (!smooth) {
        smoothRuns = 0;
        return false;
      }
      smoothRuns++;
      if (smoothRuns < UP_AFTER || level === 0) return false;
      level--;
      keep = level;
      smoothRuns = 0;
      return true;
    },
    get params() {
      return LEVELS[level];
    },
    get level() {
      return level;
    },
    /** The level to save for this device (index; below it a step down is on trial). */
    get keep() {
      return keep;
    },
    get auto() {
      return auto;
    },
    setAuto(on) {
      auto = on === true;
    },
    setLevel(i) {
      level = clampLevel(i);
      keep = level;
      badSeconds = 0;
      trialSeconds = 0;
      smoothRuns = 0;
    },
    state() {
      return { level: LEVELS[level].id, auto, smoothRuns, keep: LEVELS[keep].id, capped };
    },
  };
}
