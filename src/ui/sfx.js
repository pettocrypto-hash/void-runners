// UI sound hooks (ARCHITECTURE §15.1): createUI(root, { onSfx }) → onSfx(name, arg) at every
// user-facing UI moment; main.js maps it to audio.ui(name, arg) (+ haptics.pulse for some names).
//
//   const sfx = createSfx(() => opts.onSfx);
//   sfx.play('buy');            // one interaction = one sound (see below)
//   sfx.count(progress);        // count-up tick, throttled to COUNT_GAP_MS (≈ 15 per second)
//
// Names: tap · open · close · toggle · pick · reroll · buy · error · start · claim · swap · count ·
// mission · achievement · tierUp · combo ('reward' and 'purchase' come from the engine itself).
//
// Exactly one sound per interaction: every call made while one event handler runs (the click, the
// key, everything the callbacks do synchronously) is merged into one sound, played in a microtask
// right after the handler. A semantic name beats a plain 'tap' (the first semantic one wins), so a
// screen can never stack "tap + buy" or "open + close" for one press. Calls from separate tasks
// (count-up frames, staggered result rows, combo milestones) are separate sounds.
// No allocations per call: the pending sound lives in two variables, the microtask callback is bound
// once (the HUD may call this from its per-frame update).

import { now } from './dom.js';

export const SFX_NAMES = [
  'tap',
  'open',
  'close',
  'toggle',
  'pick',
  'reroll',
  'buy',
  'error',
  'start',
  'claim',
  'swap',
  'count',
  'mission',
  'achievement',
  'tierUp',
  'combo',
];

/** Minimum gap between two 'count' ticks (≈ 15 per second). */
export const COUNT_GAP_MS = 66;

/**
 * @param {() => ((name: string, arg?: number) => void) | null | undefined} getHandler
 *        returns the current onSfx callback (read at play time, so it can change)
 */
export function createSfx(getHandler) {
  let pendingName = '';
  let pendingArg;
  let queued = false;
  let lastCount = -Infinity;
  let warned = false;

  function flush() {
    queued = false;
    const name = pendingName;
    const arg = pendingArg;
    pendingName = '';
    pendingArg = undefined;
    if (!name) return;
    const fn = getHandler();
    if (typeof fn !== 'function') return;
    try {
      if (arg === undefined) fn(name);
      else fn(name, arg);
    } catch (err) {
      if (!warned) {
        warned = true;
        console.warn('[VOID RUNNERS] onSfx failed', err);
      }
    }
  }

  /** Queues `name` for the current interaction (merged with other calls of the same handler). */
  function play(name, arg) {
    if (!name || typeof getHandler() !== 'function') return;
    if (queued) {
      // same handler: a semantic sound replaces a plain tap, otherwise the first one stays
      if (pendingName === 'tap' && name !== 'tap') {
        pendingName = name;
        pendingArg = arg;
      }
      return;
    }
    pendingName = name;
    pendingArg = arg;
    queued = true;
    queueMicrotask(flush);
  }

  /** One count-up tick (arg = progress 0..1 for a rising pitch); false when throttled. */
  function count(progress) {
    const t = now();
    if (t - lastCount < COUNT_GAP_MS) return false;
    lastCount = t;
    play('count', progress > 0 ? (progress < 1 ? Math.round(progress * 100) / 100 : 1) : 0);
    return true;
  }

  return { play, count };
}
