// Haptic feedback (stage 4) via the Vibration API. Android Chrome vibrates; iOS Safari has no
// Vibration API and ignores it silently. Browsers only allow vibration after a user gesture
// ("sticky activation"): before that nothing is sent – Chrome would log an error-level
// intervention for every blocked call (a bot run without a tap, the settings applied at boot).
//
//   const haptics = createHaptics({ enabled: settings.vibration });
//   haptics.consume(world.events)   // once per frame, before events.clear(); at most one pattern per frame
//   haptics.pulse(name)             // UI: 'tap' | 'pick' | 'buy' | 'error' | 'start' | 'claim' | 'mission'
//                                   //   | 'achievement' | 'tierUp' | 'reward' | 'purchase' | 'combo'
//                                   //   (unknown names are ignored, returns whether it was sent)
//   haptics.setEnabled(on)
//   haptics.state() → { enabled, supported, count, last, activated }
//     count/last: patterns played (and their latest name) – also before the first gesture, when the
//     browser would block them (activated: false), so tests can follow them headless
//
// Dosed on purpose: every hurt would be too much – hurts are throttled, small hits never vibrate.
// A running pattern is cut only by a higher priority or by a big moment (priority ≥ 4).

const PATTERNS = {
  hurt: 28,
  eliteKill: 18,
  levelup: [16, 40, 22],
  evolve: [30, 50, 40, 50, 70],
  chest: [14, 30, 14, 30, 30],
  portalOpen: 20,
  portalEnter: [10, 30, 10, 30, 10],
  extract: [20, 40, 30, 40, 90],
  spawnBoss: [70, 60, 70, 60, 120],
  spawnMini: [50, 50, 50],
  bossPhase: [60, 40, 90],
  bossKill: [40, 30, 60, 30, 160],
  death: [90, 60, 160],
  revive: [20, 40, 20, 40, 60],
  // UI
  tap: 8,
  pick: 14,
  buy: [12, 40, 20],
  error: [30, 50, 30],
  start: [10, 30, 25],
  combo: [8, 24, 12], // in the run: a light double tick, never louder than a hurt
  claim: [10, 30, 10, 30, 18], // coins: three ticks
  mission: [16, 40, 26],
  achievement: [14, 35, 14, 35, 40],
  tierUp: [10, 25, 14, 25, 22], // stepping up
  reward: [12, 35, 28],
  purchase: [18, 45, 18, 45, 36],
};

// Higher wins when several events arrive in the same frame, and may cut a running pattern.
const PRIORITY = {
  tap: 0,
  pick: 1,
  combo: 1,
  hurt: 1,
  eliteKill: 1,
  buy: 2,
  error: 2,
  start: 2,
  claim: 2,
  portalOpen: 2,
  mission: 3,
  achievement: 3,
  tierUp: 3,
  reward: 3,
  purchase: 3,
  levelup: 3,
  chest: 3,
  portalEnter: 3,
  spawnMini: 4,
  revive: 4,
  bossPhase: 4,
  evolve: 5,
  spawnBoss: 5,
  extract: 6,
  bossKill: 6,
  death: 7,
};

const MIN_GAP = { hurt: 0.16, eliteKill: 0.12, combo: 0.3 };

const has = (obj, key) => typeof key === 'string' && Object.prototype.hasOwnProperty.call(obj, key);

export function createHaptics(options = {}) {
  const nav = typeof navigator !== 'undefined' ? navigator : null;
  // looked up on every pulse: the Android app swaps in a native navigator.vibrate once its plugins load
  const isSupported = () => !!(nav && typeof nav.vibrate === 'function');
  let enabled = options.enabled !== false;
  const now = typeof options.now === 'function' ? options.now : () => (typeof performance !== 'undefined' ? performance.now() / 1000 : 0);
  const lastAt = Object.create(null);
  let busyUntil = 0; // a long pattern is not cut by small ones
  let busyPri = 0;
  let count = 0;
  let last = null;

  /** Sticky user activation; without the API (older browsers) assume vibrate() decides itself. */
  function activated() {
    const ua = nav && nav.userActivation;
    return !ua || ua.hasBeenActive === true;
  }

  function vibrate(name) {
    if (!enabled || !isSupported() || !has(PATTERNS, name)) return false;
    const p = PATTERNS[name];
    const pri = PRIORITY[name] || 0;
    const t = now();
    const gap = MIN_GAP[name] || 0;
    if (gap && lastAt[name] !== undefined && t - lastAt[name] < gap) return false;
    if (t < busyUntil && pri <= busyPri && pri < 4) return false;
    lastAt[name] = t;
    const total = Array.isArray(p) ? p.reduce((s, v) => s + v, 0) : p;
    busyUntil = t + total / 1000;
    busyPri = pri;
    count++;
    last = name;
    if (!activated()) return false; // blocked by the browser anyway: skip quietly
    try {
      return nav.vibrate(p) !== false;
    } catch {
      return false;
    }
  }

  function consume(events) {
    if (!enabled || !isSupported() || !events || !(events.count > 0)) return;
    let best = null;
    let bestPri = -1;
    const items = events.items;
    for (let i = 0; i < events.count; i++) {
      const e = items[i];
      let name = null;
      switch (e.type) {
        case 'hurt':
          name = 'hurt';
          break;
        case 'kill':
          name = e.a & 6 ? 'bossKill' : e.a & 1 ? 'eliteKill' : null;
          break;
        case 'levelup':
          name = 'levelup';
          break;
        case 'ability': // 2.0 Phase 5: an ability fires – the big ones like an evolution, the dash short
          name = e.a === 2 ? 'eliteKill' : 'evolve';
          break;
        case 'abilityMaster': // 2.0 QA: a master effect (Nachbeben, Phantomschlag, Kollaps) – a short pulse
          name = 'eliteKill';
          break;
        case 'evolve':
          name = 'evolve';
          break;
        case 'chest':
          name = 'chest';
          break;
        case 'portalOpen':
          name = 'portalOpen';
          break;
        case 'portalEnter':
          name = 'portalEnter';
          break;
        case 'extract':
          name = 'extract';
          break;
        case 'spawnBoss':
          name = e.a === 2 ? 'spawnBoss' : 'spawnMini';
          break;
        case 'bossPhase':
          name = 'bossPhase';
          break;
        case 'death':
          name = 'death';
          break;
        case 'revive':
          name = 'revive';
          break;
        default:
          break;
      }
      if (name !== null && PRIORITY[name] > bestPri) {
        best = name;
        bestPri = PRIORITY[name];
      }
    }
    if (best !== null) vibrate(best);
  }

  return {
    get supported() {
      return isSupported();
    },
    consume,
    pulse(name) {
      return vibrate(name);
    },
    setEnabled(on) {
      enabled = !!on;
      if (enabled || !isSupported()) return;
      // stop a pattern that is still running (only then: a blocked call would log an intervention)
      if (now() < busyUntil && activated()) {
        try {
          nav.vibrate(0);
        } catch {
          // ignore
        }
      }
      busyUntil = 0;
      busyPri = 0;
    },
    isEnabled: () => enabled,
    state: () => ({ enabled, supported: isSupported(), count, last, activated: activated() }),
  };
}
