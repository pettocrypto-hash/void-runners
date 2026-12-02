// Automatic quality levels (2.0 Phase 8, PLAN-2.0.md): the renderer's resolution cap, the particle
// budget, the size of the big additive flashes and the background motes follow the frame rate the
// device really reaches in a run. No DOM, no clock: main.js feeds the frame intervals it measured.
//
//   const q = createQuality({ level?, auto?, smoothRuns? })
//   q.frame(dtMs) → true when the level went down (call once per frame of active play only: not in the
//                   menu, a pause, an idle-throttled loop or right after the app came back)
//   q.runEnd() → true when the level went up (after UP_AFTER smooth runs in a row)
//   q.params → LEVELS[level]: { id, label, dprCap, particles, glow, motes }
//   q.level, q.auto, q.setAuto(on), q.setLevel(i), q.state() → { level, auto, smoothRuns }
//
// Down: three seconds in a row below 48 fps on average, or with more than a quarter of the frames
// over 25 ms (a missed 60-Hz frame every fourth) → one level lower, then at least HOLD_MS before the
// next step. Up: never during a run (a resize rebuilds every sprite – a hitch in the middle of a
// fight); after UP_AFTER runs in a row that stayed smooth (≥ 57 fps, < 3 % slow frames) the next run
// starts one level higher. A run that had to step down resets the count. main.js keeps level and
// count per device (localStorage), so a slow phone starts on its level the next time.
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
  let badSeconds = 0;
  let played = 0; // ms of active play (the clock for the hold)
  let holdUntil = 0;
  // the whole run
  let runMs = 0;
  let runFrames = 0;
  let runSlow = 0;
  let runDowned = false;

  return {
    frame(dtMs) {
      if (!(dtMs > 0) || dtMs > 250) return false; // a stall or a return from the background: no render cost
      played += dtMs;
      acc += dtMs;
      frames++;
      runMs += dtMs;
      runFrames++;
      if (dtMs > SLOW_FRAME_MS) {
        slow++;
        runSlow++;
      }
      if (acc < 1000) return false;
      const avg = acc / frames;
      const share = slow / frames;
      acc = 0;
      frames = 0;
      slow = 0;
      badSeconds = avg > SLOW_AVG_MS || share > SLOW_SHARE ? badSeconds + 1 : 0;
      if (!auto || played < holdUntil || badSeconds < BAD_SECONDS || level >= LEVELS.length - 1) return false;
      level++;
      badSeconds = 0;
      holdUntil = played + HOLD_MS;
      runDowned = true;
      smoothRuns = 0;
      return true;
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
      badSeconds = 0;
      if (!auto || downed || !judged) return false;
      if (!smooth) {
        smoothRuns = 0;
        return false;
      }
      smoothRuns++;
      if (smoothRuns < UP_AFTER || level === 0) return false;
      level--;
      smoothRuns = 0;
      return true;
    },
    get params() {
      return LEVELS[level];
    },
    get level() {
      return level;
    },
    get auto() {
      return auto;
    },
    setAuto(on) {
      auto = on === true;
    },
    setLevel(i) {
      level = clampLevel(i);
      badSeconds = 0;
      smoothRuns = 0;
    },
    state() {
      return { level: LEVELS[level].id, auto, smoothRuns };
    },
  };
}
