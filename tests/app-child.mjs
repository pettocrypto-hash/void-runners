// Child process of tests/app-flow.test.mjs: one start of the game – src/main.js on the fake browser of
// tests/app-harness.mjs, a fresh process each time like an app that was killed and opened again
// (main.js and the simulation keep module-wide state). stdin: { scenario, storage, hidden?, broken?,
// late?, shownDuringBoot? }. stdout: the facts the scenario collected, the storage it left behind and
// the errors.
//   broken: a META module path main.js imports ('./meta/progression.js') that fails to load
//   late: the meta layer misses the boot's 6 s timeout and arrives afterwards (lateMeta)
//   shownDuringBoot: the page turns visible (a hidden boot) or is hidden and shown again while the
//            boot still waits for the meta layer
import { registerHooks } from 'node:module';

// stdout carries the facts only: the game's console lines go to stderr; console.error (main.js
// reportError, the loop's error path) is also collected – a flow must not report errors
const reported = [];
const line = (a) => a.map((x) => (x && x.stack ? x.stack : String(x))).join(' ');
const toStderr = (...a) => process.stderr.write(line(a) + '\n');
for (const k of ['log', 'info', 'debug', 'warn']) console[k] = toStderr;
console.error = (...a) => {
  reported.push(line(a));
  toStderr(...a);
};

let input = '';
process.stdin.setEncoding('utf8');
for await (const chunk of process.stdin) input += chunk;
const job = JSON.parse(input);

if (job.broken) {
  registerHooks({
    resolve(specifier, context, next) {
      if (specifier === job.broken && context.parentURL && context.parentURL.endsWith('/src/main.js')) throw new Error('broken on purpose (tests/app-child.mjs)');
      return next(specifier, context);
    },
  });
}

const { installBrowser } = await import('./app-harness.mjs');
const env = installBrowser({ storage: job.storage || {}, hidden: job.hidden === true });
const html = env.document.documentElement;
const $ = (sel) => env.document.querySelector(sel);
const runKept = () => {
  const text = env.storage.get('voidrunners.run');
  return text ? JSON.parse(text).runId : null;
};
const saved = () => JSON.parse(env.storage.get('voidrunners.save') || 'null');

// The modules main.js imports dynamically in the web build (META_MODULES, pwa, audio, haptics): they
// load from disk with real I/O, which takes longer on a busy machine than any fixed number of turns.
const DYNAMIC = ['core/storage', 'meta/profile', 'meta/shop', 'meta/progression', 'meta/views', 'core/time', 'meta/daily', 'meta/login', 'meta/missions', 'meta/mining', 'meta/collection', 'meta/achievements', 'meta/battlepass', 'meta/cosmetics', 'meta/rewards', 'meta/nearmiss', 'services/ads', 'services/purchases', 'services/leaderboard', 'core/pwa', 'services/audio', 'services/haptics'];

/** Real event-loop turns (fake time stands still) until test() holds – at most 30 s of real time. */
async function settleUntil(test) {
  const end = env.realDateNow() + 30000;
  while (!test() && env.realDateNow() < end) await new Promise((r) => setImmediate(r));
  return test();
}

async function boot() {
  // late: core/pwa.js is already here, so the boot decides (resumeSavedRun, its own run) right after the
  // timeout, before the meta layer – which still loads from disk – can arrive; never the other way round
  if (job.late) await import('../src/core/pwa.js');
  await import('../src/main.js');
  if (job.shownDuringBoot) {
    if (!job.hidden) env.setHidden(true); // switched away …
    env.setHidden(false); // … and back (or a hidden boot shown) while the meta layer still loads
  }
  if (job.late) env.jump(6001); // the timeout wins: the meta modules are still loading from disk
  // the same module instances main.js waits for: once they are here, so is its meta layer (lateMeta too)
  await Promise.all(DYNAMIC.map((m) => import(`../src/${m}.js`).catch(() => null)));
  if (!(await settleUntil(() => globalThis.__vrBooted === true))) throw new Error('the boot did not finish');
  await env.settle(50);
  await env.advance(300);
  return globalThis.__vr;
}

/** Waits (fake time, in steps) until test() holds; false after maxMs. */
async function until(test, maxMs = 10000, step = 100) {
  for (let t = 0; t <= maxMs; t += step) {
    if (test()) return true;
    await env.advance(step);
  }
  return test();
}

/** Ends the current run as a death and declines a revive offer: the results show, the run is booked. */
async function dieAndDecline(vr) {
  vr.kill();
  await until(() => vr.ui.isOpen('revive') || vr.ui.isOpen('results'), 5000);
  if (vr.ui.isOpen('revive')) {
    await env.advance(700); // the offer's tap guard
    env.tap($('.vr-rv-no'));
  }
  return until(() => vr.ui.isOpen('results'), 5000);
}

const SCENARIOS = {
  /** A landscape run, the phone turned upright, „Hochformat verwenden“ tapped – then the run ends. */
  async 'landscape-hint'(vr) {
    vr.startRun();
    await env.advance(1000);
    const w = vr.world();
    env.tap($('.rotate-hint-back'));
    await env.advance(500);
    const during = {
      frame: w.frame.landscape,
      cls: html.classList.contains('vr-landscape'),
      setting: vr.profile().settings.orientation,
      saved: saved().settings.orientation,
      button: $('.rotate-hint-back').textContent,
      disabled: $('.rotate-hint-back').disabled,
      sameRun: vr.world() === w,
    };
    const results = await dieAndDecline(vr);
    const after = { results, cls: html.classList.contains('vr-landscape'), button: $('.rotate-hint-back').textContent, disabled: $('.rotate-hint-back').disabled };
    vr.startRun();
    await env.advance(500);
    const next = { frame: vr.world().frame.landscape, cls: html.classList.contains('vr-landscape') };
    return { during, after, next };
  },

  /** A landscape run while another window of the game switches „Ausrichtung“ to portrait. */
  async 'landscape-elsewhere'(vr) {
    vr.startRun();
    await env.advance(1000);
    const p = saved();
    p.settings.orientation = 'portrait';
    p.updatedAt += 1000;
    env.storage.set('voidrunners.save', JSON.stringify(p));
    env.fire(env.window, 'storage', { key: 'voidrunners.save' });
    await env.advance(500);
    return { frame: vr.world().frame.landscape, cls: html.classList.contains('vr-landscape'), setting: vr.profile().settings.orientation };
  },

  /** A run played for a few seconds, then the app goes to the background (the run is kept). */
  async 'leave-run'(vr) {
    vr.startRun();
    await env.advance(job.playMs || 4000);
    const runId = vr.world().runId;
    env.setHidden(true);
    await env.advance(200);
    return { runId, kept: runKept() };
  },

  /** Whatever this start did with a kept run: on screen, still kept, what the profile booked. */
  async 'look'(vr) {
    await env.advance(job.waitMs || 2000);
    const w = vr.world();
    const p = saved();
    return {
      runId: w && vr.ui.isOpen('menu') === false ? w.runId : null,
      scene: vr.ui.isOpen('menu') ? 'menu' : w ? 'run' : 'none',
      state: w ? w.state : null,
      hidden: env.document.hidden,
      kept: runKept(),
      pendingDeath: env.storage.has('voidrunners.pendingDeath'),
      runs: p ? p.stats.runs : null,
      credits: p ? p.credits : null,
      lastRunId: p ? p.lastRunId : null,
      recentRunIds: p ? p.recentRunIds : null,
      shopLabel: $('.vr-btn-shop') ? $('.vr-btn-shop').getAttribute('aria-label') : null, // the menu's SHOP for screen readers
    };
  },

  /** The broken meta layer: a run of this session is played and left – the kept run stays as it was. */
  async 'play-while-waiting'(vr) {
    const before = runKept();
    vr.startRun();
    await env.advance(3000);
    const runId = vr.world().runId;
    env.setHidden(true);
    await env.advance(200);
    const whileHidden = runKept();
    env.setHidden(false);
    await env.advance(500);
    return { before, runId, whileHidden, afterReturn: runKept() };
  },

  /**
   * Two windows, one run: X is played here and left (kept); another window continues X from the
   * kept run, books it and then a run Y. Back here, X goes on and ends – it must not pay twice.
   */
  async 'two-windows'(vr) {
    const P = await import('../src/meta/profile.js');
    const G = await import('../src/meta/progression.js');
    vr.startRun();
    await env.advance(4000);
    vr.cheats.addCredits(500); // a run worth something (a death keeps its share)
    const x = vr.world().runId;
    env.setHidden(true);
    await env.advance(200);
    const rec = JSON.parse(env.storage.get('voidrunners.run'));
    // the other window: its own storage instance on the same localStorage
    const other = P.createProfileStorage({ now: () => Date.now() });
    const op = other.load().data;
    env.storage.delete('voidrunners.run'); // it continued the kept run
    const rx = G.applyRunResult(op, { ...rec.summary, outcome: 'dead' }, { now: Date.now(), hints: false });
    const ry = G.applyRunResult(op, { ...rec.summary, runId: 'other-window-y', outcome: 'dead', creditsKept: 7 }, { now: Date.now() + 1000, hints: false });
    other.save(op);
    const booked = { credits: op.credits, runs: op.stats.runs, x: rx.duplicate, y: ry.duplicate, xCredits: rx.credits };
    // back in this window: WEITER, then X ends
    env.setHidden(false);
    await env.advance(300);
    env.key('Escape');
    await env.advance(500);
    const sameRun = vr.world() && vr.world().runId === x;
    const results = await dieAndDecline(vr);
    const r = vr.lastResult();
    const p = saved();
    return { x, booked, sameRun, results, duplicate: r && r.reward ? r.reward.duplicate : null, credits: p.credits, runs: p.stats.runs, profileCredits: vr.profile().credits };
  },

  /** The revive offer while the notification shade has the focus, then after it is back. */
  async 'revive-hold'(vr) {
    vr.startRun();
    await env.advance(3000);
    vr.kill();
    const offered = await until(() => vr.ui.isOpen('revive'), 5000, 50);
    const fine = $('.vr-rv-fine') ? $('.vr-rv-fine').textContent : null;
    const runs = saved().stats.runs;
    await env.advance(1000); // one of the five seconds goes by
    env.blur();
    await env.advance(12000); // the shade stays open far longer than the offer and the hold's grace
    const halves = [...env.document.querySelectorAll('.vr-rv-half i')].map((el) => el.style.animationPlayState);
    const held = { open: vr.ui.isOpen('revive'), results: vr.ui.isOpen('results'), runs: saved().stats.runs, sec: $('.vr-rv-sec') ? $('.vr-rv-sec').textContent : null, halves, life: vr.life().state };
    env.focus();
    await env.advance(2500);
    const back = { open: vr.ui.isOpen('revive'), runs: saved().stats.runs, halves: [...env.document.querySelectorAll('.vr-rv-half i')].map((el) => el.style.animationPlayState) };
    const declined = await until(() => vr.ui.isOpen('results'), 4000, 50);
    return { offered, fine, runs, held, back, declined, after: saved().stats.runs };
  },

  /** The revive screen on its own: hold / resume, the app's fine print, the screen-reader labels. */
  async 'revive-screen'() {
    const { createRevive } = await import('../src/ui/screens/revive.js');
    const layer = env.document.createElement('div');
    env.document.body.appendChild(layer);
    const picks = [];
    const rv = createRevive(layer, { changed() {}, sfx() {} });
    const fine = () => layer.querySelector('.vr-rv-fine').textContent;
    const ring = () => layer.querySelector('.vr-rv-ring').getAttribute('aria-label');
    rv.show({ seconds: 5 }, { onAccept: () => picks.push('accept'), onDecline: () => picks.push('decline') });
    const demoDefault = fine();
    rv.show({ seconds: 5, demo: false }, { onAccept: () => picks.push('accept'), onDecline: () => picks.push('decline') });
    const app = fine();
    const labels = [ring()];
    await env.advance(1000);
    rv.hold(true);
    await env.advance(20000);
    const whileHeld = { open: rv.isOpen(), picks: picks.slice(), sec: layer.querySelector('.vr-rv-sec').textContent };
    rv.hold(false);
    await env.advance(2900);
    const openBefore = rv.isOpen();
    labels.push(ring());
    await env.advance(400);
    labels.push(ring());
    await env.advance(1000);
    return { demoDefault, app, whileHeld, openBefore, labels, picks };
  },
};

let facts;
try {
  const vr = job.scenario === 'revive-screen' ? null : await boot();
  facts = await SCENARIOS[job.scenario](vr);
} catch (err) {
  facts = { failed: String(err && err.stack ? err.stack : err) };
}
facts.storage = Object.fromEntries(env.storage);
facts.errors = [...env.errors, ...reported];
process.stdout.write(JSON.stringify(facts), () => process.exit(0));
