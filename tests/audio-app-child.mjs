// Child process of tests/audio.test.mjs (2.0.1 review, package „Sound“): one start of the Android app –
// src/main.js on the fake browser of tests/app-harness.mjs with a fake window.Capacitor (the Capacitor
// plugins faked), a WebView AudioContext that runs from its creation without a gesture (Capacitor turns
// off mediaPlaybackRequiresUserGesture) and the song files served by a fake fetch. A fresh process per
// start (main.js keeps module-wide state). stdin: { scenario, storage? }. stdout: the facts the
// scenario collected and the errors.
//   boot-hidden   the app starts in the background (the icon tapped, then switched away or the screen
//                 locked: Capacitor keeps loading the page) and comes to the front 3 s later
//   late-hidden   the meta layer misses the boot's 6 s timeout; the app goes to the background after the
//                 sound module arrived and before the meta layer does, and comes back afterwards
//   boot-visible  a normal start in the front
import { registerHooks } from 'node:module';
import { readFileSync } from 'node:fs';

// stdout carries the facts only: the game's console lines go to stderr; console.error (main.js
// reportError) is collected – a start must not report errors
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

const src = (path) => new URL('../src/' + path, import.meta.url).href;
const data = (code) => 'data:text/javascript,' + encodeURIComponent(code);
// src/native/plugins.js re-exports the npm packages of the Capacitor bundle: small fakes instead
const PLUGINS = `const ok = () => Promise.resolve({ purchases: [], products: [] });
const fake = () => new Proxy({}, { get: (_, k) => (k === 'then' ? undefined : k === 'addListener' ? () => Promise.resolve({ remove() {} }) : ok) });
export const AdMob = fake(), NativePurchases = fake(), Haptics = fake(), App = fake(), VrSystem = fake();
export const RewardAdPluginEvents = {}, InterstitialAdPluginEvents = {}, PURCHASE_TYPE = { INAPP: 'inapp', SUBS: 'subs' };`;
let arriveMeta = null;
globalThis.__metaGate = new Promise((resolve) => (arriveMeta = resolve));
registerHooks({
  resolve(specifier, context, next) {
    const from = context.parentURL || '';
    if (specifier === './plugins.js' && from.endsWith('/src/native/native.js')) return { url: data(PLUGINS), shortCircuit: true };
    if (from.endsWith('/src/main.js')) {
      // the sound service main.js creates, for the facts
      if (specifier === './services/audio.js') {
        return { url: data(`import { createAudio as make } from ${JSON.stringify(src('services/audio.js'))}; export function createAudio(o) { return (globalThis.__audio = make(o)); }`), shortCircuit: true };
      }
      // late-hidden: one module of the meta layer arrives only when the scenario lets it
      if (job.scenario === 'late-hidden' && specifier === './meta/nearmiss.js') {
        return { url: data(`await globalThis.__metaGate; export * from ${JSON.stringify(src('meta/nearmiss.js'))};`), shortCircuit: true };
      }
    }
    return next(specifier, context);
  },
});

const { installBrowser } = await import('./app-harness.mjs');
const env = installBrowser({ storage: job.storage || {}, hidden: job.scenario === 'boot-hidden' });
globalThis.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android' };

// assets/music as the app has it; a song "file" is its name and length ('zone1:120')
const TRACKS = JSON.parse(readFileSync(new URL('../assets/music/tracks.json', import.meta.url), 'utf8'));
const SONGS = new Set(TRACKS.tracks);
globalThis.fetch = async (url) => {
  const u = String(url);
  if (/assets\/music\/tracks\.json/.test(u)) return { ok: true, json: async () => JSON.parse(JSON.stringify(TRACKS)) };
  const m = /assets\/music\/([a-z0-9-]+)\.mp3/.exec(u);
  if (m) {
    const b = new TextEncoder().encode(m[1] + ':' + (SONGS.has(m[1]) ? 120 : 3));
    return { ok: true, arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) };
  }
  throw new TypeError('fake browser: offline');
};

// --- the WebView's Web Audio: running from the start, its clock follows the fake time while it runs
class Param {
  constructor(v) {
    this.value = v;
  }
}
for (const m of ['setValueAtTime', 'linearRampToValueAtTime', 'exponentialRampToValueAtTime', 'setTargetAtTime', 'cancelScheduledValues']) {
  Param.prototype[m] = function () {
    return this;
  };
}
class Node {
  constructor(ctx) {
    this.ctx = ctx;
  }
  connect(dest) {
    return dest;
  }
  disconnect() {}
}
class Source extends Node {
  constructor(ctx) {
    super(ctx);
    this.buffer = null;
    this.onended = null;
    this.frequency = new Param(440);
    this.detune = new Param(0);
    this.playbackRate = new Param(1);
  }
  /** Every voice started: its song (null for an effect or a synth note), on a running context, while hidden. */
  start() {
    const c = this.ctx;
    c.starts.push({ song: this.buffer && SONGS.has(this.buffer.name) ? this.buffer.name : null, running: c.state === 'running', hidden: env.document.hidden });
  }
  stop() {}
}
const contexts = [];
class WebViewAudioContext {
  constructor() {
    this.state = 'running'; // no gesture needed (Capacitor: setMediaPlaybackRequiresUserGesture(false))
    this.sampleRate = 8000;
    this.t0 = 0;
    this.since = performance.now();
    this.starts = [];
    this.createdHidden = env.document.hidden;
    this.destination = new Node(this);
    contexts.push(this);
  }
  get currentTime() {
    return this.t0 + (this.state === 'running' ? (performance.now() - this.since) / 1000 : 0);
  }
  setState(s) {
    this.t0 = this.currentTime;
    this.since = performance.now();
    if (this.state !== 'closed') this.state = s;
  }
  resume() {
    this.setState('running');
    return Promise.resolve();
  }
  suspend() {
    this.setState('suspended');
    return Promise.resolve();
  }
  close() {
    this.setState('closed');
    return Promise.resolve();
  }
  createGain() {
    const n = new Node(this);
    n.gain = new Param(1);
    return n;
  }
  createDynamicsCompressor() {
    const n = new Node(this);
    for (const k of ['threshold', 'knee', 'ratio', 'attack', 'release']) n[k] = new Param(0);
    return n;
  }
  createBiquadFilter() {
    const n = new Node(this);
    for (const k of ['frequency', 'Q', 'gain']) n[k] = new Param(1);
    return n;
  }
  createConvolver() {
    return new Node(this);
  }
  createDelay() {
    const n = new Node(this);
    n.delayTime = new Param(0);
    return n;
  }
  createOscillator() {
    return new Source(this);
  }
  createBufferSource() {
    return new Source(this);
  }
  createBuffer(channels, length, sampleRate) {
    const d = Array.from({ length: channels }, () => new Float32Array(length));
    return { numberOfChannels: channels, length, sampleRate, duration: length / sampleRate, getChannelData: (c) => d[c] };
  }
  decodeAudioData(ab, ok, fail) {
    const [name, len] = new TextDecoder().decode(new Uint8Array(ab)).split(':');
    Promise.resolve().then(() => (Number(len) > 0 ? ok({ name, duration: Number(len), numberOfChannels: 2, sampleRate: this.sampleRate }) : fail(new Error('EncodingError'))));
  }
}
globalThis.AudioContext = WebViewAudioContext;

/** What can be heard and what runs: the contexts, the songs started so far, the sound service's view. */
function facts() {
  const a = globalThis.__audio;
  const s = a && typeof a.state === 'function' ? a.state() : null;
  const starts = contexts.flatMap((c) => c.starts);
  return {
    hidden: env.document.hidden,
    contexts: contexts.map((c) => c.state),
    createdHidden: contexts.filter((c) => c.createdHidden).length,
    songs: [...new Set(starts.filter((e) => e.song).map((e) => e.song))],
    heardHidden: starts.filter((e) => e.running && e.hidden).length, // voices started on a running context in the background
    unlocked: s ? s.unlocked : null,
    suspended: s ? s.suspended : null,
    track: s ? s.track : null,
    played: s ? s.played : null, // effects played so far
  };
}

// the modules main.js imports dynamically in the app (META_MODULES with the native adapters, pwa,
// audio, haptics, the native glue): loaded from disk with real I/O
const DYNAMIC = ['core/storage', 'meta/profile', 'meta/shop', 'meta/progression', 'meta/views', 'core/time', 'meta/daily', 'meta/login', 'meta/missions', 'meta/mining', 'meta/collection', 'meta/achievements', 'meta/battlepass', 'meta/cosmetics', 'meta/rewards', 'meta/nearmiss', 'native/ads-admob', 'native/purchases-play', 'services/leaderboard', 'core/pwa', 'services/audio', 'services/haptics', 'native/native'];

/** Real event-loop turns (fake time stands still) until test() holds – at most 30 s of real time. */
async function settleUntil(test) {
  const end = env.realDateNow() + 30000;
  while (!test() && env.realDateNow() < end) await new Promise((r) => setImmediate(r));
  return test();
}

async function boot() {
  const late = job.scenario === 'late-hidden';
  // late: core/pwa.js is already here, so the boot decides right after the timeout (tests/app-child.mjs)
  if (late) await import('../src/core/pwa.js');
  await import('../src/main.js');
  if (late) env.jump(6001); // the boot's meta timeout wins: it goes on without the meta layer
  await Promise.all(DYNAMIC.map((m) => import(`../src/${m}.js`).catch(() => null)));
  if (!(await settleUntil(() => globalThis.__vrBooted === true && globalThis.__audio))) throw new Error('the boot did not finish');
  await env.settle(50);
}

const SCENARIOS = {
  async 'boot-hidden'() {
    await env.advance(3000); // in the background: timers run, no frames
    const hidden = facts();
    env.setHidden(false);
    await env.advance(1500);
    const shown = facts();
    env.setHidden(true);
    await env.advance(500);
    return { hidden, shown, away: facts() };
  },

  async 'late-hidden'() {
    await env.advance(300);
    const before = facts(); // the sound module is here, the saved settings are not
    env.setHidden(true);
    await env.advance(500);
    arriveMeta(); // the meta layer arrives while the app is in the background (lateMeta)
    await env.settle(50);
    await env.advance(2500);
    const hidden = { ...facts(), saved: env.storage.has('voidrunners.save') };
    env.setHidden(false);
    await env.advance(1500);
    return { before, hidden, shown: facts() };
  },

  async 'boot-visible'() {
    await env.advance(1500);
    return { shown: facts() };
  },
};

let out;
try {
  await boot();
  out = await SCENARIOS[job.scenario]();
} catch (err) {
  out = { failed: String(err && err.stack ? err.stack : err) };
}
out.errors = [...env.errors, ...reported];
process.stdout.write(JSON.stringify(out), () => process.exit(0));
