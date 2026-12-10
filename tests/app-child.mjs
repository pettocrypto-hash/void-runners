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
//            facts.worlds: [{ relic, daily }] in order (the simulation's own guards cannot hide main.js's);
//            2.2 C: a weekly run's record adds { weekly, heat, meta, locked } (lockedAbilities)
//   spyAudio (2.2 relics): the sound service notes each song main.js decodes ahead (audio.prepare)
//   2.2 C (the weekly challenge):
//   wall: the fake browser's wall clock at the start (ms; tests/app-harness.mjs installBrowser opts.wall)
//   config: { 'a.b': value } – CONFIG keys set before the game loads (e.g. 'weekly.needServer', 'online.endpoint')
//   unlistRelic: a relic id main.js's RELIC_LIMITS (./meta/ranking.js) does not list – a relic the server does not judge
//   adRerollAlways: main.js's simulation would always offer GRATIS NEU MISCHEN ▶ (canAdReroll) – main.js's guard alone
//   net: the leaderboard's answers (every other request stays offline; facts.net counts what was asked):
//        clock: [answer, …] for the server clock (GET …/top?board=alltime&n=1), one per request in turn ('ok' once they
//               run out): 'ok' (the server's clock: the harness's own, never the skewed device clock), 'offline',
//               { shift: ms } (the server's clock that far off), 'hold' (answers only at the step 'release')
//        api: 2 – what top, me and the scores of /v2 answer (default 1: an older worker)
//        plan: 'same' | 'other' | null – the plan row a week board's top answer carries ('other': another mutator)
//        v2: true – POST /v2/scores answers { boards: {}, api } (else: held, the run waits in the outbox)
//        boards (2.2 A): what POST /v2/scores answers as its boards (default {}), e.g. { abyss: { rank, improved } }
//   2.2 A (DER ABGRUND, the scenario 'abyss'):
//   spyMenu: main.js's UI notes what it was handed – facts.ui: the last menu model's abyss tile, the last results'
//            and pause's abyss options, the last ranking model's boards and rows; the menu's handlers stay at hand
//            (the step 'tile' taps the DER ABGRUND tile as the menu screen will: handlers.onAbyss)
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
// 2.2 A: job.spyMenu. 2.3 D: the pact dialog's last model (pact), how often it was shown, and how often it was hidden
// while it was open (pactShown, pactHidden)
globalThis.__vrUiSeen = { menu: null, results: null, pause: null, ranking: null, pact: null, pactShown: 0, pactHidden: 0 };
globalThis.__vrPactOpen = false;
globalThis.__vrPactHandlers = null; // the dialog's handlers as main.js handed them (the step 'pactcall')
globalThis.__vrCues = []; // 2.3 (job.spyAudio): every audio.cue(name) main.js asked for, in order
globalThis.__vrSpyWorlds = !!job.spyWorld;
// spyAudio: main.js gets a stand-in for ./services/audio.js – the real service, each prepare(track) noted first
const prepared = [];
globalThis.__vrPrepared = prepared;
// config (2.2 C): the same CONFIG instance main.js imports – set before it loads
if (job.config) {
  const { CONFIG } = await import('../src/config.js');
  for (const [path, value] of Object.entries(job.config)) {
    const keys = path.split('.');
    let o = CONFIG;
    for (const k of keys.slice(0, -1)) o = o[k];
    o[keys[keys.length - 1]] = value;
  }
}
if (job.broken || job.late || job.spyWorld || job.spyAudio || job.unlistRelic || job.adRerollAlways || job.spyMenu) {
  registerHooks({
    resolve(specifier, context, next) {
      if (!context.parentURL || !context.parentURL.endsWith('/src/main.js')) return next(specifier, context);
      if (specifier === job.broken) throw new Error('broken on purpose (tests/app-child.mjs)');
      if (job.late && specifier === './meta/progression.js') {
        const real = next(specifier, context).url;
        return { url: 'data:text/javascript,' + encodeURIComponent(`await globalThis.__vrMetaHeld; export * from ${JSON.stringify(real)};`), shortCircuit: true };
      }
      if ((job.spyWorld || job.adRerollAlways) && specifier === './game/index.js') {
        const real = JSON.stringify(next(specifier, context).url);
        // adRerollAlways (2.2 C): the simulation would always offer GRATIS NEU MISCHEN ▶ (no reroll left) – main.js's own
        // guard alone decides then
        const always = job.adRerollAlways ? 'export function canAdReroll(w) { return w.rerolls <= 0; }' : '';
        const spy =
          `import * as sim from ${real}; export * from ${real};` + always +
          'export function createWorld(o) { const r = { relic: o && o.relic !== undefined ? o.relic : "(none)", daily: !!(o && o.daily) };' +
          // 2.2 C: what a weekly run was handed – its week, the fairness of the daily (heat, meta, abilities)
          ' if (o && o.weekly) { r.weekly = JSON.parse(JSON.stringify(o.weekly)); r.heat = o.heat; r.meta = o.meta === undefined ? "(none)" : o.meta; r.locked = Array.isArray(o.lockedAbilities) ? o.lockedAbilities.slice() : null; }' +
          // 2.2 A: an abyss start – what it was asked for ({ dev: true }: a test run), its heat and abilities
          ' if (o && o.abyss !== undefined) { r.abyss = JSON.parse(JSON.stringify(o.abyss)); r.heat = o.heat; r.locked = Array.isArray(o.lockedAbilities) ? o.lockedAbilities.slice() : null; }' +
          ' if (globalThis.__vrSpyWorlds) globalThis.__vrWorldsMade.push(r); return sim.createWorld(o); }';
        return { url: 'data:text/javascript,' + encodeURIComponent(spy), shortCircuit: true };
      }
      if (job.unlistRelic && specifier === './meta/ranking.js') {
        // 2.2 C: the shared rules without one relic in RELIC_LIMITS – the local export wins over the star export
        const real = JSON.stringify(next(specifier, context).url);
        const mod =
          `import { RELIC_LIMITS as all } from ${real}; export * from ${real};` +
          `const kept = { ...all }; delete kept[${JSON.stringify(job.unlistRelic)}]; export const RELIC_LIMITS = Object.freeze(kept);`;
        return { url: 'data:text/javascript,' + encodeURIComponent(mod), shortCircuit: true };
      }
      if (job.spyMenu && specifier === './ui/ui.js') {
        // 2.2 A: what main.js hands the screens (A2-SCHNITTSTELLE.md) – before the screens of A2 can show it
        const real = JSON.stringify(next(specifier, context).url);
        const spy =
          `import * as m from ${real}; export * from ${real};` +
          'const copy = (v) => (v === undefined ? "(none)" : JSON.parse(JSON.stringify(v)));' +
          'export function createUI(root, o) { const u = m.createUI(root, o); const ui = globalThis.__vrUiSeen;' +
          ' const wrap = (k, f) => { const g = u[k]; if (typeof g === "function") u[k] = function (...a) { f(...a); return g.apply(this, a); }; };' +
          ' wrap("showMenu", (model, h) => { ui.menu = copy(model && model.abyss); globalThis.__vrMenuHandlers = h; });' +
          ' wrap("updateMenu", (model) => { ui.menu = copy(model && model.abyss); });' +
          ' wrap("showResults", (sum, o) => { ui.results = { abyss: copy(o && o.abyss), abyssRun: copy(o && o.abyssRun) }; });' +
          ' wrap("showPause", (settings, o) => { ui.pause = { abyss: copy(o && o.abyss), restart: !!(o && o.onRestart) }; });' +
          // 2.3 D: the pact dialog – its model, each time it is shown, each time it is hidden while open; its handlers
          ' wrap("showPact", (model, h) => { ui.pact = copy(model); ui.pactShown++; globalThis.__vrPactOpen = true; globalThis.__vrPactHandlers = h; });' +
          ' wrap("hidePact", () => { if (globalThis.__vrPactOpen) ui.pactHidden++; globalThis.__vrPactOpen = false; });' +
          ' wrap("showRanking", (model) => { ui.ranking = model && model.view === "list" ? { boards: (model.boards || []).map((b) => b.id), board: model.board, rows: copy((model.entries || []).map((e) => e.abyss)), me: copy(model.me ? model.me.abyss : null) } : { view: model && model.view }; });' +
          ' return u; }';
        return { url: 'data:text/javascript,' + encodeURIComponent(spy), shortCircuit: true };
      }
      if (job.spyAudio && specifier === './services/audio.js') {
        const real = JSON.stringify(next(specifier, context).url);
        const spy =
          `import * as m from ${real}; export * from ${real};` +
          'export function createAudio(o) { const a = m.createAudio(o); if (!a) return a; const b = Object.create(a);' +
          ' Object.defineProperty(b, "prepare", { value: (t) => { globalThis.__vrPrepared.push(t); return a.prepare(t); } });' +
          // 2.3: each cue main.js asks for (the pact dialog's, the alarm, the fall, the heartbeat)
          ' Object.defineProperty(b, "cue", { value: (...x) => { globalThis.__vrCues.push(x[0]); return a.cue(...x); } }); return b; }';
        return { url: 'data:text/javascript,' + encodeURIComponent(spy), shortCircuit: true };
      }
      return next(specifier, context);
    },
  });
}

const { installBrowser } = await import('./app-harness.mjs');
const env = installBrowser({ storage: job.storage || {}, hidden: job.hidden === true, url: job.url, wall: job.wall });
// 2.2 C: the server's clock is the harness's own; the device clock (Date.now) may be moved by a step (skew)
const serverClock = Date.now;
let skew = 0;
Date.now = () => serverClock() + skew;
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
const scoreRuns = []; // 2.2 C: the runs those posts carried
if (job.scores) {
  const offline = env.window.fetch;
  const held = job.scores.hold ? new Promise((r) => (releaseScores = r)) : null;
  env.window.fetch = async (url, init) => {
    if (!String(url).endsWith('/v1/scores') || !init || init.method !== 'POST') return offline(url, init);
    scorePosts++;
    scoreRuns.push(JSON.parse(init.body).run);
    if (held) await held;
    const { status, body } = job.scores;
    return { ok: status >= 200 && status < 300, status, json: async () => body };
  };
}

// job.net (2.2 C, see the header): the server's clock, its api, a week board's plan row and POST /v2/scores.
// facts.net: { clock: requests for the server's clock, probe: the online board's questions for the api (review L7), v2: runs sent to /v2/scores, v2runs: [their runs], top: [boards
// asked], me: [boards asked] }
const net = { clock: 0, probe: 0, v2: 0, v2runs: [], top: [], me: [] };
let releaseClock = () => {};
if (job.net) {
  const before = env.window.fetch;
  const { weekPlan } = await import('../src/meta/weekplan.js');
  const { CONFIG } = await import('../src/config.js');
  const answers = (job.net.clock || []).slice();
  const held = [];
  const api = job.net.api === 2 ? 2 : undefined;
  const reply = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body });
  const aborted = (init) => new Promise((_, rej) => init && init.signal && init.signal.addEventListener('abort', () => rej(new Error('aborted'))));
  /** A week board's plan row as this server bundles it: the app's own ('same'), one with another mutator ('other'), none. */
  const planOf = (board) => {
    const row = board.startsWith('weekly-') ? weekPlan(board.slice(7)) : null;
    if (!row || job.net.plan === null) return null;
    const plan = { week: row.week, seed: row.seed, characterId: row.characterId, zoneIndex: row.zoneIndex, mutators: row.mutators.slice(), minVersion: row.minVersion };
    if (job.net.plan === 'other') plan.mutators[0] = CONFIG.weekly.mutators.order.find((id) => !row.mutators.includes(id));
    return plan;
  };
  env.window.fetch = async (url, init) => {
    const u = String(url);
    const get = !init || !init.method || init.method === 'GET';
    if (get && u.endsWith('/v1/leaderboard/top?board=alltime&n=1') && init && init.method === 'GET') {
      // review L7: the online board asks whether the server knows /v2 (its call() names the method; the game's date
      // check, serverNow, names none) – answered like a top list, never one of the clock answers
      net.probe++;
      return reply(200, { entries: [], at: serverClock(), now: serverClock(), ...(api ? { api } : {}) });
    }
    if (get && u.endsWith('/v1/leaderboard/top?board=alltime&n=1')) {
      net.clock++;
      const a = answers.length ? answers.shift() : 'ok';
      if (a === 'offline') throw new TypeError('fake browser: offline');
      if (a === 'hold') {
        await Promise.race([new Promise((r) => held.push(r)), aborted(init)]);
        return reply(200, { entries: [], at: serverClock() });
      }
      // { shift }: a worker from before 2.2 – no `now`, its list's `at` moved by `shift`. { stale }: the 2.2 worker – a
      // kept list built `stale` ms ago (`at`) and `now`, the time of the request (review M1)
      if (a && Number.isFinite(a.stale)) return reply(200, { entries: [], at: serverClock() - a.stale, now: serverClock() });
      return reply(200, { entries: [], at: serverClock() + (a && Number.isFinite(a.shift) ? a.shift : 0) });
    }
    const top = get ? /\/v1\/leaderboard\/top\?board=([^&]+)&n=100$/.exec(u) : null;
    if (top) {
      const board = decodeURIComponent(top[1]);
      net.top.push(board);
      const plan = planOf(board);
      // 2.2 A: the ABGRUND board's score is depth × 10.000 + seconds – depth 14 in 31:20
      const score = board === 'abyss' ? 141880 : 4321;
      const entries = [{ rank: 1, name: 'ANDERE', score, characterId: plan ? plan.characterId : 'vex', zoneIndex: plan ? plan.zoneIndex : board === 'abyss' ? 3 : 0, relic: null }];
      return reply(200, { entries, ...(board.startsWith('weekly-') ? { plan } : {}), at: serverClock(), api });
    }
    const me = get ? /\/v1\/leaderboard\/me\?board=([^&]+)$/.exec(u) : null;
    if (me) {
      net.me.push(decodeURIComponent(me[1]));
      // 2.2 A: on the ABGRUND board the player is 2nd with depth 9 in 19:05
      if (decodeURIComponent(me[1]) === 'abyss') return reply(200, { rank: 2, best: 91145, gapUp: 50735, total: 2, name: 'TESTER', api });
      return reply(200, { rank: null, best: null, gapUp: null, total: 0, name: 'TESTER', api });
    }
    if (u.endsWith('/v2/scores') && init && init.method === 'POST') {
      net.v2++;
      const run = JSON.parse(init.body).run;
      net.v2runs.push(run);
      if (!job.net.v2) return new Promise(() => {}); // held: the run waits in the outbox
      return reply(200, { boards: job.net.boards || {}, api });
    }
    return before(url, init);
  };
  releaseClock = () => {
    for (const r of held.splice(0)) r();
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
const DYNAMIC = ['core/storage', 'meta/profile', 'meta/shop', 'meta/progression', 'meta/views', 'core/time', 'meta/daily', 'meta/login', 'meta/missions', 'meta/mining', 'meta/collection', 'meta/achievements', 'meta/battlepass', 'meta/cosmetics', 'meta/relics', 'meta/weekly', 'meta/abyss', 'meta/rewards', 'meta/nearmiss', 'services/ads', 'services/purchases', 'services/leaderboard', 'services/online-board', 'core/pwa', 'services/audio', 'services/haptics'];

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

// --- 2.2 C: the weekly challenge (the scenario 'weekly') ----------------------------------------------------------

/** A screen root that is on screen: not hidden, not fading out (also without __vr, on a release host). */
function onScreen(sel) {
  const el = $(sel);
  return !!el && !el.hidden && !el.classList.contains('is-leaving') && !el.classList.contains('is-hidden');
}

/** The runs waiting in an outbox of the online board (v1 'voidrunners.lbOutbox', v2 'voidrunners.lbOutbox2'). */
function outboxRuns(key) {
  return JSON.parse(env.storage.get(key) || '[]').map((e) => e.run);
}

/** What the weekly steps look at after each step. */
function weekLook(vr) {
  const w = vr ? vr.world() : null;
  const r = vr ? vr.report() : null;
  const last = vr ? vr.lastResult() : null;
  const sheet = onScreen('.vr-dailys') ? $('.vr-dailys') : null;
  const pause = onScreen('.vr-pause') ? $('.vr-pause') : null;
  const line = pause ? pause.querySelector('.vr-pause-daily') : null;
  const res = onScreen('.vr-results') ? $('.vr-results') : null;
  const rank = onScreen('.vr-rank') ? $('.vr-rank') : null;
  const hud = $('.vr-hud');
  const p = saved();
  const weeks = p && p.weekly && p.weekly.weeks ? p.weekly.weeks : {};
  return {
    scene: r ? r.scene : null,
    popup: r ? r.popup : null,
    menu: onScreen('.vr-menu'),
    dailyDot: !!$('.vr-menu [data-hub="daily"]') && $('.vr-menu [data-hub="daily"]').classList.contains('is-news'), // the menu's DAILY dot
    sheetMutators: sheet ? [...sheet.querySelectorAll('.vr-wk-mut')].map((e) => e.getAttribute('data-mutator')) : null, // the WOCHE tab's
    debugOn: $('#debug') ? $('#debug').classList.contains('on') : null, // the debug overlay (?debug=1, the step 'debug')
    hud: !!hud && !hud.classList.contains('is-hidden'), // a run on screen (also on a release host)
    points: !!hud && !hud.classList.contains('is-hidden') && hud.classList.contains('is-daily'), // the HUD's points chip
    run: w
      ? {
          runId: w.runId,
          weekly: w.weekly ? JSON.parse(JSON.stringify(w.weekly)) : null,
          daily: w.daily === true,
          heat: w.heat,
          meta: w.meta,
          seed: w.seed,
          characterId: w.characterId,
          zoneIndex: w.zoneIndex,
          rules: w.rules ? w.rules.id : null,
          pay: w.mods ? w.mods.pay : null,
          state: w.state,
        }
      : null,
    report: r ? { weekly: r.weekly, mutators: r.mutators, relic: r.relic, daily: r.daily } : null,
    sheet: sheet
      ? { tabs: !!sheet.querySelector('.vr-dl-tabs'), week: sheet.classList.contains('is-week'), title: sheet.querySelector('.vr-sheet-title span') ? sheet.querySelector('.vr-sheet-title span').textContent : null }
      : null,
    pause: pause ? { restart: !!pause.querySelector('[data-act="restart"]'), week: !!line && line.classList.contains('is-week'), line: line ? line.textContent : null } : null,
    results: res ? { kicker: !!res.querySelector('.vr-weekly'), card: !!res.querySelector('.vr-rd.is-week'), tiers: res.querySelectorAll('.vr-rwk-tier').length, relic: !!res.querySelector('.vr-rs-relic') } : null,
    result: last
      ? {
          runId: last.summary.runId,
          outcome: last.summary.outcome,
          abandoned: last.summary.abandoned === true,
          weekly: last.summary.weekly ?? null,
          mutators: last.summary.mutators ?? null,
          relic: last.summary.relic ?? null,
          reward: last.reward ? { weekly: last.reward.weekly ? { week: last.reward.weekly.week, tier: last.reward.weekly.tier } : null, heatAfter: last.reward.heatAfter } : null,
          notes: last.notes.map((n) => n.text),
        }
      : null,
    rank: rank
      ? {
          boards: [...rank.querySelectorAll('[data-board]')].map((b) => b.getAttribute('data-board')),
          on: rank.querySelector('.vr-rk-tab.is-on') ? rank.querySelector('.vr-rk-tab.is-on').getAttribute('data-board') : null,
          rows: rank.querySelectorAll('.vr-rk-row').length,
          text: rank.textContent,
        }
      : null,
    outbox: outboxRuns('voidrunners.lbOutbox').map((x) => x.runId),
    v1keys: outboxRuns('voidrunners.lbOutbox').map((x) => Object.keys(x)), // the v1 run's shape (toRun, nothing more)
    v1sent: scoreRuns.map((x) => Object.keys(x)),
    ...(job.full ? { full: { summary: last ? last.summary : null, v1: outboxRuns('voidrunners.lbOutbox'), sent: scoreRuns.slice() } } : {}),
    outbox2: outboxRuns('voidrunners.lbOutbox2').map((x) => ({ runId: x.runId, mode: x.mode, week: x.week, mutators: x.mutators, relic: x.relic, heat: x.heat, daily: x.daily, characterId: x.characterId, zoneIndex: x.zoneIndex })),
    saved: p ? { heat: p.heat, runs: p.stats.runs, lastRunId: p.lastRunId, weeks: Object.fromEntries(Object.entries(weeks).map(([k, v]) => [k, { runs: v.runs, tier: v.tier }])) } : null,
    kept: keptRec(),
    net: { clock: net.clock, probe: net.probe, v2: net.v2, v2runs: net.v2runs.map((x) => ({ runId: x.runId, mode: x.mode, week: x.week, mutators: x.mutators, relic: x.relic, heat: x.heat })), top: net.top.slice() },
    scorePosts,
    toasts: toasts(),
    interstitials: vr ? vr.adLog.filter((a) => a.kind === 'interstitial').length : null,
  };
}

/** One weekly step (see the scenario) → extra facts for its look. */
async function weekStep(vr, step) {
  const at = step.indexOf(':');
  const kind = at < 0 ? step : step.slice(0, at);
  const arg = at < 0 ? null : step.slice(at + 1);
  const twice = async (sel) => {
    const b = $(sel);
    if (!b) throw new Error(`no ${sel}`);
    env.tap(b);
    await env.advance(500); // CONFIRM_MIN_MS
    env.tap(b);
    await env.settle(10);
  };
  switch (kind) {
    case 'tab': // DAILY in the menu, then its tab WOCHE
      activate();
      await env.advance(600); // the menu's tap guard
      env.tap($('.vr-menu [data-hub="daily"]'));
      await env.advance(400); // the window's tap guard
      if ($('.vr-dailys [data-tab="weekly"]')) env.tap($('.vr-dailys [data-tab="weekly"]'));
      await env.advance(400);
      return {};
    case 'daily-tab':
      env.tap($('.vr-dailys [data-tab="daily"]'));
      await env.advance(400);
      return {};
    case 'play': // SPIELEN on the open tab
      env.tap($('.vr-dailys [data-act="play"]'));
      await env.settle(10); // the server's clock, if asked
      await env.advance(600);
      return {};
    case 'die': {
      vr.kill();
      await until(() => vr.ui.isOpen('revive') || vr.ui.isOpen('results'), 5000);
      const revive = vr.ui.isOpen('revive') === true;
      if (revive) {
        await env.advance(700); // the offer's tap guard
        env.tap($('.vr-rv-no'));
      }
      if (!(await until(() => vr.ui.isOpen('results'), 5000))) throw new Error('no results after the death');
      await env.settle(10); // the board's flush
      await env.advance(1500); // the results' tap guard
      return { revive };
    }
    case 'again': // NOCHMAL
      env.tap($('.vr-results [data-act="restart"]'));
      await env.settle(10);
      await env.advance(1000);
      return {};
    case 'menu': // MENÜ (an interstitial may come first; the mock closes by itself)
      env.tap($('.vr-results .vr-btn-menu'));
      if (!(await until(() => onScreen('.vr-menu'), 20000))) throw new Error('not back in the menu');
      await env.advance(600);
      return {};
    case 'pause':
      env.key('Escape');
      await env.advance(500);
      return {};
    case 'resume':
      env.key('Escape');
      await env.advance(800);
      return {};
    case 'restart': // NEUSTART in the pause
      await twice('.vr-pause [data-act="restart"]');
      await env.advance(600);
      return {};
    case 'quit': // RUN AUFGEBEN in the pause: the death's slow motion, then the results
      await twice('.vr-pause [data-act="quit"]');
      if (!(await until(() => onScreen('.vr-results'), 8000))) throw new Error('no results after RUN AUFGEBEN');
      await env.settle(10);
      await env.advance(1500);
      return {};
    case 'away': // the app in the background and back
      env.setHidden(true);
      await env.advance(200);
      env.setHidden(false);
      await env.settle(10);
      await env.advance(800); // the pause re-arms after a return (screens/pause.js REARM_MS)
      return {};
    case 'hide': // in the background – it stays there (the run is kept)
      env.setHidden(true);
      await env.advance(200);
      return {};
    case 'skew': // the device clock jumps (the server's does not)
      skew += Number(arg);
      await env.advance(200);
      return {};
    case 'release': // the held answers of the server's clock come
      releaseClock();
      await env.settle(10);
      await env.advance(600);
      return {};
    case 'portal': {
      // a regular portal, the player in it and fully charged: the decision (as 'review-prompt'); 'portal:boss' with the
      // zone boss beaten first (what bosses.js bossKilled() sets) – the extraction that raises heat in a normal run
      const w = vr.world();
      vr.cheats.toggleGod();
      if (arg === 'boss') w.bossKilled = true;
      if (!vr.cheats.openPortal()) throw new Error('no portal');
      w.player.x = w.portal.x;
      w.player.y = w.portal.y;
      w.portal.charge = 1;
      if (!(await until(() => vr.ui.isOpen('portal') === true, 3000))) throw new Error('no portal decision');
      await env.advance(800); // its tap guard
      const root = $('.vr-portal');
      return {
        portal: {
          tags: [...root.querySelectorAll('.vr-daily-tag')].map((e) => [e.textContent, e.classList.contains('is-week')]),
          same: root.querySelectorAll('.vr-stake-heat.is-same').length,
          points: !!root.querySelector('.vr-heat-note.is-daily'),
          heatNotes: root.querySelectorAll('.vr-heat-note').length,
        },
      };
    }
    case 'extract':
      env.tap($('.vr-btn-extract'));
      if (!(await until(() => vr.ui.isOpen('results') === true, 10000))) throw new Error('no results after the extraction');
      await env.settle(10);
      await env.advance(1500);
      return {};
    case 'cards': {
      // a level-up with no reroll left: is GRATIS NEU MISCHEN ▶ offered? (the simulation's own answer beside it)
      const sim = await import('../src/game/index.js');
      const w = vr.world();
      w.rerolls = 0;
      vr.cheats.levelUp();
      if (!(await until(() => vr.ui.isOpen('levelup') === true, 3000))) throw new Error('no level-up cards');
      await env.advance(800);
      const root = $('.vr-levelup');
      const out = { cards: { adReroll: !!root.querySelector('[data-act="adreroll"]'), simOffers: sim.canAdReroll(w) === true } };
      env.tap(root.querySelector('[data-pick="0"]'));
      await env.advance(800);
      return out;
    }
    case 'dev': // __vr.startWeekly(week?): the dev tools' weekly run
      return { started: !!vr.startWeekly(arg || undefined) };
    case 'daily': // today's daily (the sheet's path, __vr.startDaily)
      if (!vr.startDaily()) throw new Error('the daily did not start');
      await env.advance(500);
      return {};
    case 'normal': // a normal run (the A of an A/B)
      vr.startRun();
      await env.advance(500);
      return {};
    case 'relic': // a normal run with a relic (dev opts)
      vr.startRun({ relic: arg });
      await env.advance(500);
      return {};
    case 'ranking': // RANGLISTE in the menu
      activate();
      await env.advance(600);
      env.tap($('.vr-menu [data-hub="ranking"]'));
      await env.settle(10);
      await env.advance(800);
      await env.settle(10);
      await env.advance(400);
      return {};
    case 'board': // a tab of the ranking
      env.tap($(`.vr-rank [data-board="${arg}"]`));
      await env.settle(10);
      await env.advance(800);
      await env.settle(10);
      await env.advance(400);
      return {};
    case 'close': // Back
      env.window.history.back();
      await env.advance(600);
      return {};
    case 'wait':
      await env.advance(Number(arg));
      return {};
    case 'key': { // a debug key by its code (debug.js; the overlay on): the overlay's note, null when it said nothing
      const toast = $('.dbg-toast');
      await env.advance(1200); // the overlay's last note is gone (debug.js shows one 1100 ms)
      env.key(arg.replace(/^Key/, '').toLowerCase(), arg);
      const note = toast && toast.classList.contains('show') ? toast.textContent : null;
      await env.advance(300);
      return { note };
    }
    case 'btn': { // a button of the debug panel by its key letter (as a tap on the phone): the overlay's note
      const toast = $('.dbg-toast');
      const b = [...env.document.querySelectorAll('.dbg-panel .dbg-btn')].find((x) => x.querySelector('b') && x.querySelector('b').textContent === arg);
      if (!b) return { note: null, button: false }; // a build without that button: the test's own checks tell
      await env.advance(1200);
      env.tap(b);
      const note = toast && toast.classList.contains('show') ? toast.textContent : null;
      await env.advance(300);
      return { note };
    }
    case 'debug': // the debug overlay on / off as on the phone: the menu's gear, the version label 5×, ZURÜCK
      activate();
      await env.advance(600); // the menu's tap guard
      env.tap($('.vr-menu [data-act="settings"]'));
      await env.advance(600);
      for (let i = 0; i < 5; i++) {
        env.tap($('.vr-settings [data-act="version"]'));
        await env.advance(100);
      }
      env.tap($('.vr-settings [data-act="close"]'));
      await env.advance(600);
      return {};
    case 'dump': // diagnosis: the markup under a selector
      return { dump: $(arg) ? $(arg).innerHTML : null };
    default:
      throw new Error(`unknown weekly step ${step}`);
  }
}

// --- 2.2 A: DER ABGRUND (the scenario 'abyss') ------------------------------------------------------------------

/** What the abyss steps look at after each step: the weekly look plus the abyss run, its HUD chip and what the UI got. */
function abyssLook(vr) {
  const w = vr ? vr.world() : null;
  const r = vr ? vr.report() : null;
  const last = vr ? vr.lastResult() : null;
  const chip = $('.vr-pchip');
  const p = saved();
  const ab = w && w.abyss ? w.abyss : null;
  const pact = $('.vr-pact');
  const hudCredits = $('.vr-chip-credits b');
  return {
    ...weekLook(vr),
    // 2.3 C / D: the wage banked so far, the pacts taken, the open offer; the run's clock (tick, time: does the sim step?)
    abyss: ab
      ? {
          depth: ab.depth, gate: ab.gate, dev: ab.dev === true, wage: ab.wage, pacts: Array.isArray(ab.pacts) ? ab.pacts.slice() : null, offer: Array.isArray(ab.offer) ? ab.offer.slice() : null,
          clock: ab.clock, credits: Math.floor(w.credits), zoneIndex: w.zoneIndex, heat: w.heat, rules: w.rules ? w.rules.id : null, state: w.state, tick: w.tick, time: w.time,
        }
      : null,
    phase: r ? r.phase : null, // main.js's own phase ('play', 'pactWait', 'pact', …)
    // 2.3 D: the pact dialog as it stands on screen (null: not on screen) – its cards, „Kein Pakt", the wage line
    pact:
      pact && onScreen('.vr-pact')
        ? {
            kicker: pact.querySelector('.vr-pact-kicker') ? pact.querySelector('.vr-pact-kicker').textContent : null,
            cards: [...pact.querySelectorAll('.vr-pact-card')].map((c) => ({
              name: c.querySelector('.vr-pact-name') ? c.querySelector('.vr-pact-name').textContent : null,
              bad: c.querySelector('.vr-pact-bad') ? c.querySelector('.vr-pact-bad').textContent : null,
              good: c.querySelector('.vr-pact-good') ? c.querySelector('.vr-pact-good').textContent : null,
              wage: c.querySelector('.vr-pact-wage') ? c.querySelector('.vr-pact-wage').textContent : null,
            })),
            none: pact.querySelector('.vr-pact-none') ? pact.querySelector('.vr-pact-none').textContent : null,
            now: pact.querySelector('.vr-pact-now') ? pact.querySelector('.vr-pact-now').textContent : null,
            marks: pact.querySelectorAll('.vr-pact-mark').length,
          }
        : null,
    pauseOpen: onScreen('.vr-pause'),
    hudCredits: hudCredits ? hudCredits.textContent : null, // the HUD's credit chip
    cues: (globalThis.__vrCues || []).slice(), // job.spyAudio: every cue main.js asked for
    reportAbyss: r ? (r.abyss === undefined ? '(none)' : r.abyss) : null,
    chip: chip && $('.vr-hud') && !$('.vr-hud').classList.contains('is-hidden') ? { cls: chip.className, label: chip.querySelector('small').textContent, value: chip.querySelector('b').textContent } : null,
    banner: $('.vr-bossban-band') ? $('.vr-bossban-band').textContent : null,
    bossKind: $('.vr-hud') && $('.vr-hud').classList.contains('has-boss') && $('.vr-bb-kind') ? $('.vr-bb-kind').textContent : null, // the boss bar's kind line
    ui: JSON.parse(JSON.stringify(globalThis.__vrUiSeen)),
    music: vr && vr.audio() ? vr.audio().engine.want : null, // the song main.js asked for
    prepared: (globalThis.__vrPrepared || []).slice(), // job.spyAudio: the songs decoded ahead
    end: last
      ? {
          // 2.3: the wage and the pacts ride along (abyssWage, abyssPacts); the five markers as before
          summary: { abyss: last.summary.abyss ?? null, abyssBosses: last.summary.abyssBosses ?? null, abyssCap: last.summary.abyssCap ?? null, abyssDev: last.summary.abyssDev ?? null, depth: last.summary.depth ?? null, abyssWage: last.summary.abyssWage ?? null, abyssPacts: last.summary.abyssPacts ?? null, credits: last.summary.credits, creditsKept: last.summary.creditsKept, retention: last.summary.retention, zoneIndex: last.summary.zoneIndex, heat: last.summary.heat, daily: last.summary.daily, relic: last.summary.relic ?? null },
          reward: last.reward ? { credits: last.reward.credits, heatAfter: last.reward.heatAfter, abyss: last.reward.abyss || null, duplicate: last.reward.duplicate === true } : null,
        }
      : null,
    profileAbyss: p ? { block: p.abyss || null, selected: p.selected ? p.selected.abyss : null, heat: p.heat, runs: p.stats.runs, zone: p.selected ? p.selected.zone : null } : null,
    outbox2Full: outboxRuns('voidrunners.lbOutbox2').map((x) => ({ runId: x.runId, mode: x.mode, depth: x.depth, score: x.score, relic: x.relic, week: x.week, version: x.version })),
    v2Full: net.v2runs.map((x) => ({ runId: x.runId, mode: x.mode, depth: x.depth, score: x.score })),
  };
}

/** One abyss step → extra facts for its look; anything else is a weekly step (weekStep). */
async function abyssStep(vr, step) {
  const at = step.indexOf(':');
  const kind = at < 0 ? step : step.slice(0, at);
  const arg = at < 0 ? null : step.slice(at + 1);
  const w = vr ? vr.world() : null;
  switch (kind) {
    case 'tile': // the DER ABGRUND tile as the menu screen taps it (showMenu's handlers.onAbyss; 'tile:off' leaves it)
      activate();
      await env.advance(600);
      return { tile: globalThis.__vrMenuHandlers && typeof globalThis.__vrMenuHandlers.onAbyss === 'function' ? globalThis.__vrMenuHandlers.onAbyss(arg !== 'off') : '(no handler)' };
    case 'zone': // a zone's tile (handlers.onZone)
      activate();
      await env.advance(600);
      return { zone: globalThis.__vrMenuHandlers.onZone(Number(arg)) };
    case 'start': // START in the menu
      activate();
      await env.advance(600);
      env.tap($('.vr-menu [data-act="start"]'));
      await env.advance(800);
      return {};
    case 'jump': // the debug jump's cheat (cheats.abyssDepth, as debug 0 calls it): one depth further
      {
        const jumped = vr.cheats.abyssDepth(1);
        await env.advance(300); // its events are announced (toast, banner)
        return { jumped };
      }
    case 'cheat': { // any other cheat of cheats.js on the run – 'cheat:<name>:<arg>' passes one argument ('spawnBoss:zone')
      const i = arg.indexOf(':');
      return { cheat: i < 0 ? vr.cheats[arg]() : vr.cheats[arg.slice(0, i)](arg.slice(i + 1)) };
    }
    case 'bank': { // credits banked the simulation's way (game/abyss.js bankCredits – 2.3 C: every credit, no cap; no cheat)
      const A = await import('../src/game/abyss.js');
      const banked = A.bankCredits(w, Number(arg));
      await env.advance(400);
      return { banked };
    }
    case 'pact': // 2.3 D: __vr.abyssPact() – the pacts' offer now (a test run from then on); no frame passes here
      return { offer: vr.abyssPact() };
    case 'pick': { // 2.3 D: a tap on a card of the pact dialog ('pick:0') or on „Kein Pakt" ('pick:none'), as a thumb does
      const el = $(`.vr-pact [data-pick="${arg}"]`);
      if (!el || !onScreen('.vr-pact')) throw new Error(`no pact dialog to pick ${arg} from`);
      env.tap(el);
      await env.advance(600);
      return {};
    }
    case 'pactcall': {
      // 2.3 D: the dialog's handler onPick called with an id the offer does not hold – 'pactcall:bogus' (no pact at all),
      // 'pactcall:@other' (a real pact that was not offered), 'pactcall:undefined' (no id)
      const h = globalThis.__vrPactHandlers;
      if (!h || typeof h.onPick !== 'function') throw new Error('main.js handed the pact dialog no onPick');
      let id = arg;
      if (arg === 'undefined') id = undefined;
      else if (arg === '@other') {
        const { CONFIG } = await import('../src/config.js');
        id = CONFIG.abyss.pacts.order.find((x) => !w.abyss.offer.includes(x) && !w.abyss.pacts.includes(x));
      }
      h.onPick(id);
      await env.advance(600);
      return { called: id === undefined ? null : id };
    }
    case 'abandon': { // 2.3 D: the run given up where it stands (sim.abandonRun – RUN AUFGEBEN's own call), whatever is open
      const sim = await import('../src/game/index.js');
      const abandoned = sim.abandonRun(w);
      await env.advance(300);
      return { abandoned };
    }
    case 'vr': { // 2.3: a call of the dev API without arguments ('vr:openMenu', 'vr:abyssWarden') or with one ('vr:abyssPreview:11')
      const i = arg.indexOf(':');
      const name = i < 0 ? arg : arg.slice(0, i);
      const out = i < 0 ? vr[name]() : vr[name](Number(arg.slice(i + 1)));
      await env.advance(300);
      return { out: out === undefined ? null : typeof out === 'object' && out !== null && !Array.isArray(out) ? true : out };
    }
    case 'abyssrun': // 2.3: a test abyss run started over the dev API (__vr.startRun({ abyss: true }))
      vr.startRun({ abyss: true });
      await env.advance(500);
      return {};
    case 'clockto': {
      // 2.3 B: frames until the abyss clock stands arg s before the end of its depth, or its gate opened ('clockto:-1':
      // past the end). Level-up cards on the way are picked (the first card), so the run never waits on them
      const sim = await import('../src/game/index.js');
      const depth = w.abyss.depth;
      const end = sim.depthStart(depth + 1);
      for (let guard = 0; guard < 600; guard++) {
        if (vr.world() !== w || w.state === 'dead' || w.state === 'extracted') throw new Error('the run ended before the abyss clock got there');
        if (w.abyss.gate > 0 || w.abyss.depth !== depth || end - w.abyss.clock <= Number(arg)) break;
        if (vr.ui.isOpen('levelup') === true) {
          await env.advance(800); // the cards' tap guard
          const card = $('.vr-levelup [data-pick="0"]');
          if (card) env.tap(card);
        }
        await env.advance(100);
      }
      return { left: end - w.abyss.clock };
    }
    case 'botpacts': // 2.3 D: the bot's pact policy for this run (game/bot.js world.bot.pacts: 'none' | 'first')
      w.bot = { ...(w.bot || {}), pacts: arg };
      return {};
    case 'forge': { // the run's world made to lie before it ends: a marker the server would refuse
      if (arg === 'relic') w.rules = { ...(w.rules || {}), id: 'glass' };
      else if (arg === 'daily') w.daily = true;
      else if (arg === 'week') w.weekly = { week: CONFIG_WEEK, mutators: [] };
      else if (arg === 'depth0') w.abyss.depth = 0;
      else if (arg === 'deep') w.abyss.depth = (await import('../src/meta/ranking.js')).ABYSS_LIMITS.depthMax + 1; // beyond the server
      else if (arg === 'zone2') w.zoneIndex = 2;
      else if (arg === 'heat1') w.heat = 1;
      // 2.3 D: a pact as taken (the first of the order) – no cheat, the run stays a real one (what a warden's pact leaves)
      else if (arg === 'pact') w.abyss.pacts.push((await import('../src/config.js')).CONFIG.abyss.pacts.order[0]);
      // 2.3: the open portal closes within the next frames (a warden's golden portal hides the depth's countdown for 30 s)
      else if (arg === 'noportal') {
        if (w.portal) w.portal.life = 0.01;
      }
      else throw new Error('unknown forge ' + arg);
      return {};
    }
    case 'clock': { // the abyss clock arg s before the end of its depth (the world's time moves along: clock ≤ time)
      // 2.3 B: by the abyss's own clock (sim.depthStart: 120 s a depth, 100 s from depth 11) – never every × depth
      const sim = await import('../src/game/index.js');
      w.abyss.clock = sim.depthStart(w.abyss.depth + 1) - Number(arg);
      if (w.time < w.abyss.clock) w.time = w.abyss.clock;
      await env.advance(300);
      return {};
    }
    default:
      return weekStep(vr, step);
  }
}
let CONFIG_WEEK = null; // a Monday of the weekly plan (the step forge:week)

const SCENARIOS = {
  /**
   * 2.2 A: job.steps in turn, a look after each (facts.looks, see abyssLook). Steps (abyssStep): 'tile[:off]', 'zone:<i>',
   * 'start', 'jump', 'cheat:<name>[:<arg>]', 'bank:<n>', 'forge:<relic|daily|week|depth0|deep|zone2|heat1|pact>',
   * 'clock:<s>'; 2.3: 'pact' (__vr.abyssPact()), 'pick:<i|none>' (a tap in the pact dialog), 'pactcall:<id|@other|undefined>'
   * (its handler onPick), 'abandon' (sim.abandonRun), 'vr:<name>[:<number>]' (the dev API), 'abyssrun' (a test abyss
   * run), 'botpacts:<none|first>' – and every weekly step (weekStep: 'die', 'again', 'menu', 'pause', 'resume', 'away',
   * 'hide', 'ranking', 'board:<id>', 'key:<code>', 'wait:<ms>', …).
   */
  async abyss(vr) {
    const { CONFIG } = await import('../src/config.js');
    CONFIG_WEEK = CONFIG.weekly.rotations[0].week;
    const looks = [];
    for (const step of job.steps || []) {
      // job.autoCards (2.3): runs are seeded at random – level-up cards that opened on the way are picked (the first
      // card) before the next step, so a step that needs the run in play (die, pause, pact) never meets them
      if (job.autoCards) {
        for (let guard = 0; guard < 12 && vr.world() && vr.world().state === 'levelup'; guard++) {
          if (vr.ui.isOpen('levelup') === true) {
            await env.advance(800); // the cards' tap guard
            const card = $('.vr-levelup [data-pick="0"]');
            if (card) env.tap(card);
          }
          await env.advance(300); // the cards come LEVELUP_DELAY after the level-up; the pick resumes the run
        }
      }
      const extra = await abyssStep(vr, String(step));
      looks.push({ step, ...abyssLook(vr), ...extra });
    }
    return { looks };
  },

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

  // --- 2.2 C (PLAN-2.2.md §3): the weekly challenge in the app – the WOCHE tab, its runs, the server's clock ----------

  /**
   * job.steps in turn, a look after each (facts.looks, see weekLook): the screens, the run on screen, the ended run,
   * the outboxes and what the leaderboard was asked (job.net). Also on a release host (no __vr: the steps that need it
   * are the dev host's). Steps (weekStep): 'tab', 'daily-tab', 'play', 'die', 'again', 'menu', 'pause', 'resume',
   * 'restart', 'quit', 'away', 'hide', 'skew:<ms>', 'release', 'portal', 'extract', 'cards', 'dev[:<week>]', 'normal',
   * 'relic:<id>', 'ranking', 'board:<id>', 'close', 'wait:<ms>'; debug F (job.url ?debug=1): 'key:<code>' and 'btn:<key>'
   * (a debug key or panel button – its note in the look), 'debug' (the overlay on / off via the version label).
   */
  async weekly(vr) {
    const looks = [];
    for (const step of job.steps || []) {
      const extra = await weekStep(vr, String(step));
      looks.push({ step, ...weekLook(vr), ...extra });
    }
    // (a build without __vr.weekly – before 2.2 C – still shows its looks: the tests' own checks then tell what it lacks)
    return { looks, dev: vr && typeof vr.weekly === 'function' ? vr.weekly() : null };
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
if (job.net) facts.net = net;
if (job.spyWorld) facts.worlds = worldsMade;
facts.storage = Object.fromEntries(env.storage);
facts.errors = [...env.errors, ...reported];
process.stdout.write(JSON.stringify(facts), () => process.exit(0));
