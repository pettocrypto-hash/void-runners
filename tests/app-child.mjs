// Child process of tests/app-flow.test.mjs: one start of the game – src/main.js on the fake browser of
// tests/app-harness.mjs, a fresh process each time like an app that was killed and opened again
// (main.js and the simulation keep module-wide state). stdin: { scenario, storage, hidden?, broken?,
// late?, shownDuringBoot?, … }. stdout: the facts the scenario collected, the storage it left behind
// and the errors.
//   broken: a META module path main.js imports ('./meta/progression.js') that fails to load
//   late: the meta layer misses the boot's 6 s timeout – main.js's import of ./meta/progression.js
//         waits until the scenario lets it arrive (arrive(): lateMeta), or for good
//   shownDuringBoot: the page turns visible (a hidden boot) or is hidden and shown again while the
//            boot still waits for the meta layer
//   spyWorld (2.2 relics): main.js's sim.createWorld records what it was handed for each run –
//            facts.worlds: [{ relic, daily }] in order (the simulation's own guards cannot hide main.js's)
//   spyAudio (2.2 relics): the sound service notes each song main.js decodes ahead (audio.prepare)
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

// late: main.js gets a stand-in for the module that waits for arrive() before it re-exports the real
// one – the whole meta layer (Promise.all) waits with it, however fast the disk is
let letMetaArrive = () => {};
if (job.late) globalThis.__vrMetaHeld = new Promise((r) => (letMetaArrive = r));
// spyWorld: main.js gets a stand-in for ./game/index.js – the real simulation, its createWorld noting the opts first
const worldsMade = [];
globalThis.__vrWorldsMade = worldsMade;
// spyAudio: main.js gets a stand-in for ./services/audio.js – the real service, each prepare(track) noted first
const prepared = [];
globalThis.__vrPrepared = prepared;
if (job.broken || job.late || job.spyWorld || job.spyAudio) {
  registerHooks({
    resolve(specifier, context, next) {
      if (!context.parentURL || !context.parentURL.endsWith('/src/main.js')) return next(specifier, context);
      if (specifier === job.broken) throw new Error('broken on purpose (tests/app-child.mjs)');
      if (job.late && specifier === './meta/progression.js') {
        const real = next(specifier, context).url;
        return { url: 'data:text/javascript,' + encodeURIComponent(`await globalThis.__vrMetaHeld; export * from ${JSON.stringify(real)};`), shortCircuit: true };
      }
      if (job.spyWorld && specifier === './game/index.js') {
        const real = JSON.stringify(next(specifier, context).url);
        const spy =
          `import * as sim from ${real}; export * from ${real};` +
          'export function createWorld(o) { globalThis.__vrWorldsMade.push({ relic: o && o.relic !== undefined ? o.relic : "(none)", daily: !!(o && o.daily) }); return sim.createWorld(o); }';
        return { url: 'data:text/javascript,' + encodeURIComponent(spy), shortCircuit: true };
      }
      if (job.spyAudio && specifier === './services/audio.js') {
        const real = JSON.stringify(next(specifier, context).url);
        const spy =
          `import * as m from ${real}; export * from ${real};` +
          'export function createAudio(o) { const a = m.createAudio(o); if (!a) return a; const b = Object.create(a);' +
          ' Object.defineProperty(b, "prepare", { value: (t) => { globalThis.__vrPrepared.push(t); return a.prepare(t); } }); return b; }';
        return { url: 'data:text/javascript,' + encodeURIComponent(spy), shortCircuit: true };
      }
      return next(specifier, context);
    },
  });
}

const { installBrowser } = await import('./app-harness.mjs');
const env = installBrowser({ storage: job.storage || {}, hidden: job.hidden === true, url: job.url });
const html = env.document.documentElement;
const $ = (sel) => env.document.querySelector(sel);
const runKept = () => {
  const text = env.storage.get('voidrunners.run');
  return text ? JSON.parse(text).runId : null;
};
const saved = () => JSON.parse(env.storage.get('voidrunners.save') || 'null');
/** The kept run as stored: its runId, whether a world is inside, whether it is a run's end (kept to be booked). */
const keptRec = () => {
  const text = env.storage.get('voidrunners.run');
  if (!text) return null;
  const r = JSON.parse(text);
  return { runId: r.runId, world: !!r.world, ended: r.ended === true, time: r.summary ? r.summary.time : null, outcome: r.summary ? r.summary.outcome : null };
};
/** The texts of the toasts on screen (also those a blocking screen holds back). */
const toasts = () => [...env.document.querySelectorAll('.vr-toast span')].map((el) => el.textContent);

// job.scores (2.2): the leaderboard of ?lb=… answers each POST /v1/scores with { status, body } – with
// hold: only once the scenario lets it (releaseScores) – every other request stays offline. facts.scorePosts:
// how many runs the game sent (2.2 relics: a relic run must never be one of them)
let releaseScores = () => {};
let scorePosts = 0;
if (job.scores) {
  const offline = env.window.fetch;
  const held = job.scores.hold ? new Promise((r) => (releaseScores = r)) : null;
  env.window.fetch = async (url, init) => {
    if (!String(url).endsWith('/v1/scores') || !init || init.method !== 'POST') return offline(url, init);
    scorePosts++;
    if (held) await held;
    const { status, body } = job.scores;
    return { ok: status >= 200 && status < 300, status, json: async () => body };
  };
}

/**
 * 2.2: a stand-in for the app's VrSystem plugin (VrSystemPlugin.java) that answers as Google Play would:
 * checkUpdate → job.play; startUpdate → the results of job.start in turn ('canceled' once they run out;
 * 'hang': no answer ever; { hold: result }: that answer once the scenario lets it, answerHeld);
 * cancelUpdate → like VrSystemPlugin: the last startUpdate still waiting ends 'canceled';
 * prepareReview → job.reviewPrep in turn (true: Google's answer is here, false: none, 'hang': it never
 * comes; true once they run out); requestReview → job.review in turn (true: the flow ran, false: it
 * could not start; true once they run out); openStore succeeds. calls: every call, in order (a resume
 * of a running update: 'startUpdate:resume'); ended: how each waiting startUpdate ended, in order (its
 * held answer – Google's dialog came up – or 'canceled' by cancelUpdate).
 */
function fakeVrSystem() {
  const calls = [];
  const ended = [];
  const starts = (job.start || []).slice();
  const preps = (job.reviewPrep || []).slice();
  const reviews = (job.review || []).slice();
  const held = [];
  let waiting = null; // VrSystemPlugin's updateWaiting: the last startUpdate, ended at most once
  const never = () => new Promise(() => {});
  const plugin = {
    checkUpdate: async () => (calls.push('checkUpdate'), job.play),
    startUpdate: (args) => {
      calls.push(args && args.resume === true ? 'startUpdate:resume' : 'startUpdate');
      const r = starts.length ? starts.shift() : 'canceled';
      if (r !== 'hang' && !(r && typeof r === 'object' && r.hold)) return Promise.resolve({ result: r });
      return new Promise((res) => {
        let done = false;
        const end = (result) => {
          if (done) return false;
          done = true;
          ended.push(result);
          res({ result });
          return true;
        };
        waiting = { end };
        if (r !== 'hang') held.push(() => end(r.hold));
      });
    },
    cancelUpdate: async () => {
      calls.push('cancelUpdate');
      return { canceled: !!waiting && waiting.end('canceled') };
    },
    openStore: async () => (calls.push('openStore'), { opened: true }),
    prepareReview: () => {
      calls.push('prepareReview');
      const r = preps.length ? preps.shift() : true;
      return r === 'hang' ? never() : Promise.resolve({ ok: r === true });
    },
    requestReview: async () => {
      calls.push('requestReview');
      const r = reviews.length ? reviews.shift() : true;
      return { ok: r === true };
    },
  };
  const answerHeld = () => {
    for (const f of held.splice(0)) f();
  };
  return { plugin, calls, ended, answerHeld };
}

/** The player has tapped (transient user activation): a sheet may open by itself, Back can close it (main.js backCatchable). */
function activate() {
  env.window.navigator.userActivation.isActive = true;
  env.window.navigator.userActivation.hasBeenActive = true;
}

// The modules main.js imports dynamically in the web build (META_MODULES, pwa, audio, haptics; the
// online board with ?lb=…): they
// load from disk with real I/O, which takes longer on a busy machine than any fixed number of turns.
const DYNAMIC = ['core/storage', 'meta/profile', 'meta/shop', 'meta/progression', 'meta/views', 'core/time', 'meta/daily', 'meta/login', 'meta/missions', 'meta/mining', 'meta/collection', 'meta/achievements', 'meta/battlepass', 'meta/cosmetics', 'meta/relics', 'meta/rewards', 'meta/nearmiss', 'services/ads', 'services/purchases', 'services/leaderboard', 'services/online-board', 'core/pwa', 'services/audio', 'services/haptics'];

/** Real event-loop turns (fake time stands still) until test() holds – at most 30 s of real time. */
async function settleUntil(test) {
  const end = env.realDateNow() + 30000;
  while (!test() && env.realDateNow() < end) await new Promise((r) => setImmediate(r));
  return test();
}

async function boot() {
  // late: core/pwa.js is already here, so its takeover check is settled when the timeout fires below
  if (job.late) await import('../src/core/pwa.js');
  await import('../src/main.js');
  if (job.shownDuringBoot) {
    if (!job.hidden) env.setHidden(true); // switched away …
    env.setHidden(false); // … and back (or a hidden boot shown) while the meta layer still loads
  }
  if (job.late) env.jump(6001); // the timeout wins: the meta layer is held back until arrive()
  // the same module instances main.js waits for: once they are here, so is its meta layer (unless late)
  await Promise.all(DYNAMIC.map((m) => import(`../src/${m}.js`).catch(() => null)));
  if (!(await settleUntil(() => globalThis.__vrBooted === true))) throw new Error('the boot did not finish');
  await env.settle(50);
  await env.advance(300);
  return globalThis.__vr;
}

/** late: the held meta layer arrives now (lateMeta) – once it has, there is a save. */
async function arrive(vr) {
  letMetaArrive();
  if (!(await settleUntil(() => vr.store !== null))) throw new Error('the late meta layer did not arrive');
  await env.settle(10);
}

/** What is on screen and in storage right now (the late scenarios). */
function lookAt(vr) {
  const w = vr.world();
  const p = saved();
  const r = vr.lastResult();
  return {
    runId: w ? w.runId : null,
    heat: w ? w.heat : null,
    hidden: env.document.hidden,
    pause: vr.ui.isOpen('pause'),
    results: vr.ui.isOpen('results'),
    kept: keptRec(),
    runs: p.stats.runs,
    savedHeat: p.heat,
    credits: p.credits,
    lastRunId: p.lastRunId,
    reward: r && r.reward ? { credits: r.reward.credits, balance: r.reward.balance, duplicate: r.reward.duplicate === true } : null,
    notes: r ? r.notes.map((n) => n.text) : [],
    toasts: toasts(),
  };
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

  /** A run played for a few seconds (job.credits: worth that much more), then the app goes to the background (the run is kept). */
  async 'leave-run'(vr) {
    vr.startRun();
    await env.advance(job.playMs || 4000);
    if (job.credits) vr.cheats.addCredits(job.credits);
    const runId = vr.world().runId;
    const heat = vr.world().heat;
    const rules = vr.world().rules ? { ...vr.world().rules } : null; // 2.2 relics: the relic the run wears
    const maxHp = vr.world().player.maxHp;
    env.setHidden(true);
    await env.advance(200);
    return { runId, heat, rules, maxHp, kept: runKept() };
  },

  /** Whatever this start did with a kept run: on screen, still kept, what the profile booked. */
  async 'look'(vr) {
    const shown = toasts(); // the boot's toasts, before they time out
    await env.advance(job.waitMs || 2000);
    const w = vr.world();
    const p = saved();
    return {
      runId: w && vr.ui.isOpen('menu') === false ? w.runId : null,
      scene: vr.ui.isOpen('menu') ? 'menu' : w ? 'run' : 'none',
      state: w ? w.state : null,
      relic: w && w.rules ? w.rules.id : null, // 2.2 relics: the relic the run on screen wears
      hidden: env.document.hidden,
      kept: runKept(),
      pendingDeath: env.storage.has('voidrunners.pendingDeath'),
      runs: p ? p.stats.runs : null,
      credits: p ? p.credits : null,
      savedHeat: p ? p.heat : null,
      lastRunId: p ? p.lastRunId : null,
      recentRunIds: p ? p.recentRunIds : null,
      toasts: shown,
      shopLabel: $('.vr-btn-shop') ? $('.vr-btn-shop').getAttribute('aria-label') : null, // the menu's SHOP for screen readers
    };
  },

  /**
   * The menu's skin bar: the colour each chip draws its ship in (data-skin → --s) after the boot, then
   * after each step of job.steps (the selected chip and runner with it): a skin id (its chip tapped),
   * 'next' (the carousel's ›) or 'buy' (the price of the runner in view tapped twice) – each followed
   * by 1.5 s of looking, so the menu's once-a-second refresh (main.js liveMenuTick) comes in between.
   */
  async 'skin-chips'(vr) {
    await env.advance(job.waitMs || 1000);
    const chips = () => {
      const out = {};
      for (const b of env.document.querySelectorAll('.vr-skin-chip[data-skin]')) {
        const m = /--s:([^;]+)/.exec(b.getAttribute('style') || '');
        out[b.getAttribute('data-skin')] = m ? m[1].trim() : null;
      }
      return out;
    };
    const selected = () => {
      const on = $('.vr-skin-chip.is-selected');
      return on ? on.getAttribute('data-skin') : null;
    };
    const runner = () => vr.profile().selected.character;
    const press = (sel) => {
      const b = $(sel);
      if (!b) throw new Error('nothing to tap: ' + sel);
      b.click();
    };
    const facts = { scene: vr.ui.isOpen('menu') ? 'menu' : 'other', boot: { runner: runner(), selected: selected(), chips: chips() }, steps: [] };
    for (const step of job.steps || []) {
      if (step === 'next') press('[data-act="next"]');
      else if (step === 'buy') {
        press('.vr-hero .vr-price'); // armed: KAUFEN?
        await env.advance(600); // past the double-tap guard (ui/dom.js CONFIRM_MIN_MS)
        press('.vr-hero .vr-price');
      } else press(`.vr-skin-chip[data-skin="${step}"]`);
      await env.advance(1500);
      const flash = !!$('.vr-hero .vr-char.is-bought'); // the card's purchase flash
      facts.steps.push({ step, runner: runner(), selected: selected(), chips: chips(), flash });
    }
    return facts;
  },

  /**
   * late: what the boot did while the meta layer is still away – then WEITER, play on, leave the app
   * and come back (newRun: NEUSTART instead; endFirst: the run then ends before the meta layer is
   * here – fullOnEnd: with the storage full for its end), the meta layer arrives (unless arrive:
   * false) and the run on screen ends (unless end: false).
   */
  async 'late-meta'(vr) {
    const facts = { boot: lookAt(vr) };
    if (job.newRun) {
      env.tap($('.vr-btn-restart'));
      await env.advance(500);
      env.tap($('.vr-btn-restart')); // WIRKLICH NEUSTARTEN?
      await env.advance(1000);
      facts.newRun = lookAt(vr);
    } else if (vr.ui.isOpen('pause')) {
      env.key('Escape'); // WEITER
      await env.advance(2000);
      env.setHidden(true); // away …
      await env.advance(200);
      facts.left = lookAt(vr);
      env.setHidden(false); // … and back: the pause again
      await env.advance(800);
      env.key('Escape');
      await env.advance(300);
      facts.back = lookAt(vr);
    }
    if (job.endFirst) {
      if (job.fullOnEnd) {
        // the storage is full just when the run's end is to be kept – for good, or ('room') only while
        // the snapshot from before still takes the room
        const set = globalThis.localStorage.setItem;
        globalThis.localStorage.setItem = (k, v) => {
          const roomless = job.fullOnEnd !== 'room' || globalThis.localStorage.getItem(k) !== null;
          if (k === 'voidrunners.run' && String(v).includes('"ended":true') && roomless) throw new Error('QuotaExceededError (tests/app-child.mjs)');
          return set(k, v);
        };
      }
      facts.endedFirst = await dieAndDecline(vr);
      facts.ended = lookAt(vr);
    }
    if (job.arrive === false) return facts;
    await arrive(vr);
    facts.arrived = lookAt(vr);
    if (job.end !== false && !job.endFirst) {
      facts.died = await dieAndDecline(vr);
      facts.end = lookAt(vr);
    }
    return facts;
  },

  /** late and hidden (Android rebuilt the app in the background): the meta layer arrives meanwhile, then the page is shown. */
  async 'late-hidden'(vr) {
    const facts = { boot: lookAt(vr) };
    if (job.arrive === false) return facts;
    await arrive(vr);
    facts.arrived = lookAt(vr);
    env.setHidden(false);
    await env.advance(500);
    facts.shown = lookAt(vr);
    return facts;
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

  /**
   * Auto quality on a device model (job.url ?bot=1: the bot plays and picks the cards; god mode): every
   * display frame 33.3 ms – job.device 'cap', a 30-Hz cap – or 33.3 ms on Hoch only and 16.7 ms below
   * – 'gpu', a GPU slow at its fill rate. The fake clock makes a frame's own work 0 ms (cheap frames).
   */
  async 'quality-device'(vr) {
    vr.cheats.toggleGod();
    const levels = [];
    const saved = [];
    const note = (list, v) => {
      if (v !== undefined && list[list.length - 1] !== v) list.push(v);
    };
    for (let t = 0; t < (job.seconds || 30) * 1000; t += 100) {
      const q = vr.report().quality;
      note(levels, q.level);
      const s = JSON.parse(env.storage.get('voidrunners.quality') || 'null');
      note(saved, s ? s.level : undefined);
      env.frameMs = job.device === 'gpu' && q.level !== 'high' ? 1000 / 60 : 1000 / 30;
      await env.advance(100);
    }
    return { levels, saved, quality: vr.report().quality, state: vr.world() ? vr.world().state : null };
  },

  /**
   * 2.2 (PLAN-2.2.md E): the app's update prompt – the stand-in plugin (fakeVrSystem) is wired as the
   * app does once its native plugins are here (job.wireAfter: ms of menu before that). The player has
   * tapped already (activate) unless job.active is false; job.offline: the device has no network from
   * the start. A look once Play answered, then after each of job.steps – 'tap' (the first tap:
   * activate), 'later' (SPÄTER), 'escape', 'back' (the Back gesture), 'go' (JETZT AKTUALISIEREN),
   * 'answer' (Play's held startUpdate answers arrive, job.start { hold }), 'release' (the held
   * leaderboard answer arrives, job.scores), 'loginLater' (the login bonus' SPÄTER), 'run' (the next
   * menu visit: a run that ends in a death, then MENÜ), 'shop' (the player opens the shop), 'offline' /
   * 'online' (the network goes / comes back), 'away1h' / 'away6h' (the app in the background that
   * long, then back; with job.playLater Play offers that from then on) – and 2 s more in the menu
   * (main.js liveMenuTick runs once a second).
   */
  async 'update-prompt'(vr) {
    await import('../src/native/play-core.js'); // the module main.js loads for the app
    const { plugin, calls, ended, answerHeld } = fakeVrSystem();
    const look = (step) => {
      const root = $('.vr-update');
      const open = vr.ui.isOpen('update') === true;
      const text = (sel) => (open && root.querySelector(sel) ? root.querySelector(sel).textContent : null);
      const go = open ? root.querySelector('.vr-up-go') : null;
      return {
        step,
        open,
        forced: open && root.classList.contains('is-forced'),
        later: open && !!root.querySelector('.vr-up-later'),
        why: open && !!root.querySelector('.vr-up-why'),
        waits: !!go && go.disabled === true, // JETZT waits for Play's answer
        version: text('.vr-up-ver'),
        installed: text('.vr-up-now'),
        note: text('.vr-up-note'),
        dismissed: JSON.parse(env.storage.get('voidrunners.update') || 'null'),
        refused: JSON.parse(env.storage.get('voidrunners.lbRefused') || 'null'),
        login: vr.ui.isOpen('login') === true,
        shop: vr.ui.isOpen('shop') === true,
        calls: calls.slice(),
        ended: ended.slice(),
      };
    };
    const away = async (ms) => {
      if (job.playLater) job.play = job.playLater;
      env.setHidden(true);
      env.jump(ms);
      env.setHidden(false);
      await env.settle(10);
    };
    if (job.offline) env.window.navigator.onLine = false;
    if (job.active !== false) activate();
    if (job.wireAfter) await env.advance(job.wireAfter); // the menu's own sheets have their turn first
    if (vr.playCore(plugin) !== true) throw new Error('__vr.playCore refused the plugin');
    if (!(await settleUntil(() => calls.includes('checkUpdate')))) throw new Error('Play was never asked');
    await until(() => vr.ui.isOpen('update') === true, job.waitMs || 2000);
    const looks = [look('start')];
    for (const step of job.steps || []) {
      await env.advance(500); // past the prompt's tap guard (armMs 400)
      if (step === 'tap') activate();
      else if (step === 'later') env.tap($('.vr-up-later'));
      else if (step === 'escape') env.key('Escape');
      else if (step === 'back') env.window.history.back();
      else if (step === 'go') env.tap($('.vr-up-go'));
      else if (step === 'answer') answerHeld();
      else if (step === 'release') releaseScores();
      else if (step === 'loginLater') env.tap($('.vr-lg-later'));
      else if (step === 'shop') vr.openShop();
      else if (step === 'offline') env.window.navigator.onLine = false;
      else if (step === 'online') env.window.navigator.onLine = true;
      else if (step === 'away1h') await away(3600000);
      else if (step === 'away6h') await away(6 * 3600000 + 60000);
      else if (step === 'run') {
        // the next menu visit: a run that ends in a death, then MENÜ
        vr.startRun();
        await env.advance(1000);
        if (!(await dieAndDecline(vr))) throw new Error('no results after the death');
        await env.advance(1500);
        env.tap($('.vr-btn-menu'));
        if (!(await until(() => vr.ui.isOpen('menu') === true, 5000))) throw new Error('not back in the menu');
      } else throw new Error('unknown step ' + step);
      await env.settle(10); // a few real turns: the fake plugin's promises
      await env.advance(2000);
      looks.push(look(step));
    }
    return { looks, scene: vr.ui.isOpen('menu') ? 'menu' : 'other' };
  },

  /**
   * 2.2 (PLAN-2.2.md G): the review question – the stand-in plugin is wired, then each of job.runs is
   * played to its end and MENÜ tapped: 'boss' (the zone boss beaten, then EXTRAHIEREN in a portal),
   * 'extract' (EXTRAHIEREN without the boss) or 'die'. After each: Google's review flow asked so far,
   * Google's review fetched ahead before MENÜ was tapped (prepared), hints.review as saved, the sheet
   * on screen (popup).
   */
  async 'review-prompt'(vr) {
    await import('../src/native/play-core.js');
    const { plugin, calls } = fakeVrSystem();
    activate(); // the sheets that open by themselves wait for a tap
    if (vr.playCore(plugin) !== true) throw new Error('__vr.playCore refused the plugin');
    if (!(await settleUntil(() => calls.includes('checkUpdate')))) throw new Error('Play was never asked');
    await env.advance(500);
    const after = [];
    for (const kind of job.runs || []) {
      vr.startRun();
      await env.advance(1000);
      const w = vr.world();
      if (kind === 'die') {
        if (!(await dieAndDecline(vr))) throw new Error('no results after the death');
      } else {
        vr.cheats.toggleGod(); // nothing ends the run before the portal
        if (kind === 'boss') w.bossKilled = true; // what bosses.js bossKilled() sets
        if (!vr.cheats.openPortal()) throw new Error('no portal');
        // standing in it, fully charged: the next step opens the decision (extraction.js checkPortal)
        w.player.x = w.portal.x;
        w.player.y = w.portal.y;
        w.portal.charge = 1;
        if (!(await until(() => vr.ui.isOpen('portal') === true, 3000))) throw new Error('no portal decision');
        await env.advance(800); // its tap guard
        env.tap($('.vr-btn-extract'));
        if (!(await until(() => vr.ui.isOpen('results') === true, 10000))) throw new Error('no results after the extraction');
      }
      await env.advance(1500); // the results' tap guard
      const prepared = calls.filter((c) => c === 'prepareReview').length; // fetched while the results show
      env.tap($('.vr-btn-menu'));
      if (!(await until(() => vr.ui.isOpen('menu') === true, 5000))) throw new Error('not back in the menu');
      await env.settle(10); // the fake plugin's promises
      await env.advance(2000); // the auto popup check (0.45 s) and the save
      const p = saved();
      after.push({ kind, outcome: vr.lastResult() ? vr.lastResult().summary.outcome : null, boss: vr.lastResult() ? vr.lastResult().summary.bossKilled : null, runs: p.stats.runs, reviews: calls.filter((c) => c === 'requestReview').length, prepared, asked: p.hints.review === true, popup: vr.report().popup });
    }
    return { after, calls: calls.slice() };
  },

  // --- 2.2 relics (PLAN-2.2.md §2): the RELIKT field, its picker, what each run wears and where it is booked ---------

  /**
   * The menu's RELIKT field (job.storage: a relic unlocked) – tapped, the picker opens; Back closes it unchanged; a
   * locked row only shakes; a pick closes it, the field shows it, the save keeps it; START wears it, the death's
   * results mark it, NOCHMAL wears it again – and the same runner without a relic (its HP to compare).
   */
  async 'relic-pick'(vr) {
    activate(); // a Back can be caught (main.js armBackGuard needs the tap's activation)
    await env.advance(600); // the menu's tap guard
    const field = () => {
      const b = $('.vr-relic-field');
      const name = b ? b.querySelector('.vr-relic-v b') : null;
      return b ? { on: b.classList.contains('is-on'), name: name ? name.textContent : null, label: b.getAttribute('aria-label') } : null;
    };
    const rows = () => [...env.document.querySelectorAll('.vr-relics .vr-rl-row')].map((r) => ({ id: r.getAttribute('data-relic'), locked: r.classList.contains('is-locked'), selected: r.classList.contains('is-selected') }));
    const sheet = () => ({ open: vr.ui.isOpen('relics') === true, popup: vr.report().popup, selected: vr.profile().relics.selected });
    const facts = { menu: vr.ui.isOpen('menu') === true, field: field() };
    env.tap($('.vr-relic-field'));
    await env.advance(400); // past the sheet's tap guard
    facts.opened = { ...sheet(), rows: rows() };
    env.window.history.back(); // the Back gesture
    await env.advance(400);
    facts.back = { ...sheet(), field: field() };
    env.tap($('.vr-relic-field'));
    await env.advance(400);
    const locked = $('.vr-relics [data-relic="solo"]');
    env.tap(locked);
    await env.advance(300);
    facts.locked = { ...sheet(), shook: locked.classList.contains('shake-a') || locked.classList.contains('shake-b') };
    env.tap($('.vr-relics [data-relic="glass"]'));
    await env.advance(2000); // the save (saveSoon) and the menu's refresh
    facts.picked = { ...sheet(), saved: saved().relics.selected, field: field() };
    env.tap($('.vr-btn-start'));
    const w = vr.world();
    facts.run = { scene: vr.report().scene, rules: w && w.rules ? { ...w.rules } : null, maxHp: w ? w.player.maxHp : null, report: vr.report().relic };
    await env.advance(1000);
    facts.died = await dieAndDecline(vr);
    await env.advance(1500); // the results' tap guard
    const r = vr.lastResult();
    const mark = $('.vr-results .vr-rs-relic b');
    facts.results = { summary: r && r.summary.relic !== undefined ? r.summary.relic : null, reward: r && r.reward ? r.reward.relic : null, mark: mark ? mark.textContent : null };
    env.tap($('.vr-results [data-act="restart"]')); // NOCHMAL
    await env.advance(1000);
    facts.again = { newRun: vr.world() !== w, relic: vr.world().rules ? vr.world().rules.id : null };
    if (vr.setRelic(null) !== true) throw new Error('__vr.setRelic(null) refused');
    const plain = vr.startRun();
    facts.none = { relic: plain.rules ? plain.rules.id : null, maxHp: plain.player.maxHp };
    await env.advance(1500);
    facts.none.saved = saved().relics.selected;
    return facts;
  },

  /**
   * One run to its death with the relic job.storage wears (or none) – then what went towards the global leaderboard
   * (job.url ?lb=…, job.scores held: a run that was sent waits in the outbox): facts.scorePosts and the storage.
   */
  async 'relic-lb'(vr) {
    const w = vr.startRun({ seed: job.seed || 'relic-lb' });
    const relic = w.rules ? w.rules.id : null;
    await env.advance(2000);
    const died = await dieAndDecline(vr);
    await env.settle(10); // the board's flush
    await env.advance(2000);
    const r = vr.lastResult();
    return { runId: w.runId, relic, died, summary: r && r.summary.relic !== undefined ? r.summary.relic : null, lastRunId: saved().lastRunId };
  },

  /**
   * A kept run at the start (job.storage from 'leave-run'): what came back – the rules it wears – then WEITER and a
   * death; or, when it could not be continued, what the start booked. With job.url ?lb=…: what was sent (scorePosts).
   */
  async 'relic-restore'(vr) {
    const w = vr.world();
    const scene = vr.report().scene;
    const back = { scene, runId: w ? w.runId : null, pause: vr.ui.isOpen('pause') === true, rules: w && w.rules ? { ...w.rules } : null, maxHp: w ? w.player.maxHp : null, kept: runKept(), toasts: toasts() };
    if (scene !== 'run') {
      await env.settle(10);
      await env.advance(2000);
      return { back, runs: saved().stats.runs, lastRunId: saved().lastRunId };
    }
    env.key('Escape'); // WEITER
    await env.advance(1000);
    const died = await dieAndDecline(vr);
    await env.settle(10); // the board's flush
    await env.advance(2000);
    const r = vr.lastResult();
    const mark = $('.vr-results .vr-rs-relic b');
    return { back, died, summary: r && r.summary.relic !== undefined ? r.summary.relic : null, reward: r && r.reward ? r.reward.relic : null, mark: mark ? mark.textContent : null, runs: saved().stats.runs, lastRunId: saved().lastRunId };
  },

  /**
   * What each kind of start wears while job.storage has a relic selected: a normal run, today's daily (startDaily,
   * the sheet's path) and a daily asked for a relic (dev opts) – each looked at as it starts. With job.spyWorld:
   * what main.js handed the simulation for each (facts.worlds).
   */
  async 'relic-daily'(vr) {
    const look = (w) => ({ daily: w.daily === true, rules: w.rules ? w.rules.id : null });
    const out = { field: !!$('.vr-relic-field') };
    out.run = look(vr.startRun());
    await env.advance(500);
    if (!vr.startDaily()) throw new Error('the daily did not start');
    out.daily = look(vr.world());
    await env.advance(500);
    out.asked = look(vr.startRun({ daily: true, seed: 'daily-2026-12-08', relic: 'glass' }));
    await env.advance(500);
    return out;
  },

  /**
   * Debug I (job.url ?debug=1): job.presses[i] presses in the menu – the overlay's note after each – then START (one
   * press more during that run: the key is the menu's only) and back to the menu. Each run's relic, and the save's
   * choice at the end (debug I never stores one).
   */
  async 'relic-debug'(vr) {
    await env.advance(600);
    const notes = [];
    const relics = [];
    for (const n of job.presses || []) {
      const these = [];
      for (let i = 0; i < n; i++) {
        env.key('i', 'KeyI');
        these.push($('.dbg-toast') ? $('.dbg-toast').textContent : null);
        await env.advance(200);
      }
      notes.push(these);
      const w = vr.startRun();
      relics.push(w.rules ? w.rules.id : null);
      await env.advance(500);
      env.key('i', 'KeyI'); // during the run: nothing changes (the next note in the menu shows it)
      await env.advance(200);
      vr.openMenu();
      await env.advance(600);
    }
    await env.advance(1500); // any save would be written by now
    return { notes, relics, selected: saved().relics.selected };
  },

  /**
   * The zone boss's song decoded ahead (job.spyAudio): a run without a relic and one with Zeitdruck (its boss a
   * minute early; dev opts), each jumped to 231 s and then to 291 s – the songs prepared by each point.
   */
  async 'relic-boss-song'(vr) {
    if (!(await settleUntil(() => vr.audio() !== null))) throw new Error('the sound module did not arrive');
    const out = {};
    for (const relic of [null, 'rush']) {
      const w = vr.startRun({ relic });
      vr.cheats.toggleGod(); // the jumps make the enemies of minute 4 and 5
      await env.advance(300);
      const from = prepared.length;
      vr.cheats.skipTime(231 - w.time);
      await env.advance(300);
      const at231 = prepared.slice(from);
      vr.cheats.skipTime(291 - w.time);
      await env.advance(300);
      out[relic || 'none'] = { bossAt: w.rules ? w.rules.bossAt : null, at231, at291: prepared.slice(from), alive: w.state !== 'dead' };
    }
    return out;
  },

  /** ?bot=1: the run the boot starts for the bot, and one asked for a relic (dev opts) – each looked at as it starts. */
  async 'relic-bot'(vr) {
    const look = (w) => (w ? { runId: w.runId, rules: w.rules ? w.rules.id : null } : null);
    const boot = look(vr.world());
    const asked = look(vr.startRun({ relic: 'glass' }));
    await env.advance(500);
    return { boot, asked, menu: vr.ui.isOpen('menu') === true };
  },

  /** The fake browser's media queries on their own: both listener styles add and remove (no game). */
  async 'media-listeners'() {
    const q = '(orientation: portrait)';
    const mq = env.window.matchMedia(q);
    const heard = [];
    const a = () => heard.push('a');
    const b = () => heard.push('b');
    mq.addListener(a);
    mq.addEventListener('change', b);
    env.setMedia(q, true);
    const both = heard.splice(0);
    mq.removeListener(a);
    mq.removeEventListener('change', b);
    env.setMedia(q, false);
    return { both, after: heard.splice(0), listeners: mq.listeners.length };
  },
};

let facts;
try {
  const vr = job.scenario === 'revive-screen' || job.scenario === 'media-listeners' ? null : await boot();
  facts = await SCENARIOS[job.scenario](vr);
} catch (err) {
  facts = { failed: String(err && err.stack ? err.stack : err) };
}
if (job.scores) facts.scorePosts = scorePosts;
if (job.spyWorld) facts.worlds = worldsMade;
facts.storage = Object.fromEntries(env.storage);
facts.errors = [...env.errors, ...reported];
process.stdout.write(JSON.stringify(facts), () => process.exit(0));
