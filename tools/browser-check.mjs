// Headless browser smoke test via the Chrome DevTools Protocol (no dependencies).
//
//   node tools/browser-check.mjs --url "http://localhost:5173/?debug=1&bot=1" --seconds 20 --shots 3
//
// Options: --url, --seconds (20), --shots (2), --out <dir>, --width (390), --height (844), --dpr (3),
//          --touch (simulate a circular thumb drag the whole time), --eval "<js expression>"
//          (default: window.__vr?.report?.()), --port (random), --browser <path to chrome/edge>,
//          --setup "<js expression>" (awaited once, --setup-at seconds after load (default 1), before the
//          screenshots – e.g. force a death or open a screen so the shots show it; its value is
//          reported as setupResult), --desktop (no mobile/touch emulation, DPR 1 unless --dpr:
//          mouse + keyboard device, e.g. --width 1280 --height 800 for the desktop column).
//          --eval and --setup run like the DevTools console: promises are awaited and top-level
//          await works (--eval "await __audioLab.run()").
// Stage 4 (ARCHITECTURE.md §15.3, §15.7):
//   --offline         offline start of the PWA: loads the URL with sw=1 added, waits until the service
//                     worker controls the page (registers ./sw.js itself when the page has not registered
//                     one ~6 s after the boot), switches the network off – page and service worker
//                     (Network.emulateNetworkConditionsByRule / overrideNetworkState, the deprecated
//                     emulateNetworkConditions on older Chrome) – and reloads twice:
//                       cold  right after the first visit: the worker stored tracks.json at install and
//                             answers it with the songs it holds (none yet on a no-store dev server: synth
//                             music) – nothing may fail;
//                       warm  after one more start online (a returning player): nothing may fail.
//                     Reports offline: { controlled, booted, version, caches, network, cold, warm, … };
//                     booted = window.__vrBooted, canvas and UI present, no new error, in both starts;
//                     network = probes through the page and the worker (both must be 'blocked'). A failed
//                     offline start is an error. Setup, screenshots and eval then run offline.
//   --install         after the screenshots: install: { manifestUrl, manifestErrors, installabilityErrors,
//                     appId, recommendedId, manifest } from Page.getAppManifest, Page.getInstallability-
//                     Errors and Page.getAppId (reported only, never an error by itself).
//   --autoplay        (default) Chrome runs with --autoplay-policy=no-user-gesture-required: audio plays
//                     without a gesture (tools/audio-lab.html relies on it). --no-autoplay (or
//                     --autoplay 0) launches without it: like a real browser, audio stays locked until a
//                     trusted gesture (e.g. --touch, a CDP touch counts as one).
//   --reduced-motion  emulates prefers-reduced-motion: reduce.
//   --shot-format png|jpeg|webp (png), --shot-quality 1..100 (jpeg/webp, default 90).
//   --cpu <rate>      CPU throttling from the start (Emulation.setCPUThrottlingRate): --cpu 4 = a 4× slower
//                     CPU, roughly a mid-range phone on a fast desktop (the 60-FPS budget, sheet openings).
//   --net <kbit/s>[:<rtt ms>]  throttled network from the start, e.g. --net 8000:80 (8 Mbit/s, 80 ms):
//                     the page's requests; with --offline also the service worker's while it is online
//                     (requests a worker makes before --offline attaches to it are not throttled).
//   --http-cache      a real HTTP cache (64 MB) instead of none: needed to see what a page or service worker
//                     takes from it (e.g. only-if-cached copies after the first visit; the dev server sends
//                     no-store, so it takes a server with cache headers).
// Prints a JSON report {url, viewport, errors, warnings, logs, screenshots, setupResult, evalResult, flags,
// offline?, install?}; exit code 1 when errors occurred.
// Uses a throw-away profile directory, never the user's browser profile.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// The DevTools connection uses the global WebSocket (Node 22+, package.json engines).
if (typeof WebSocket === 'undefined') {
  console.error(`browser-check needs Node.js 22 or newer (global WebSocket); this is ${process.version}.`);
  process.exit(2);
}

// Throw-away profiles of runs that crashed or were killed would pile up in %TEMP%: remove
// ones older than 30 minutes (a check never runs that long, so parallel runs are safe).
const PROFILE_PREFIX = 'vr-cdp-';
try {
  const tmp = tmpdir();
  for (const name of readdirSync(tmp)) {
    if (!name.startsWith(PROFILE_PREFIX)) continue;
    const dir = join(tmp, name);
    try {
      if (Date.now() - statSync(dir).mtimeMs > 30 * 60 * 1000) rmSync(dir, { recursive: true, force: true });
    } catch {
      // in use or already gone
    }
  }
} catch {
  // tmpdir unreadable: nothing to clean
}

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) continue;
    const eq = a.indexOf('=');
    if (eq > 0) {
      out[a.slice(2, eq)] = a.slice(eq + 1);
      continue;
    }
    const next = argv[i + 1];
    if (next !== undefined && !next.startsWith('--')) {
      out[a.slice(2)] = next;
      i++;
    } else {
      out[a.slice(2)] = true;
    }
  }
  return out;
}

/** A boolean switch: absent → fallback; --flag → true; --flag 0|false|no|off → false. */
function flag(value, fallback) {
  if (value === undefined) return fallback;
  if (value === true) return true;
  return !/^(0|false|no|off)$/i.test(String(value));
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const opts = parseArgs(process.argv.slice(2));
const url = opts.url || 'http://localhost:5173/?debug=1&bot=1';
const seconds = Number(opts.seconds ?? 20);
const shots = Number(opts.shots ?? 2);
const width = Number(opts.width ?? 390);
const height = Number(opts.height ?? 844);
const desktop = opts.desktop === true;
const dpr = Number(opts.dpr ?? (desktop ? 1 : 3));
const port = Number(opts.port || 9300 + Math.floor(Math.random() * 600));
const outDir = opts.out || join(tmpdir(), 'vr-shots', String(Date.now()));
const evalExpr = typeof opts.eval === 'string' ? opts.eval : 'window.__vr && window.__vr.report ? window.__vr.report() : null';
const setupExpr = typeof opts.setup === 'string' ? opts.setup : null;
const setupAt = Number(opts['setup-at'] ?? 1);
const offlineMode = flag(opts.offline, false);
const installMode = flag(opts.install, false);
const autoplay = opts['no-autoplay'] === true ? false : flag(opts.autoplay, true);
const reducedMotion = flag(opts['reduced-motion'], false);
const shotFormat = ['png', 'jpeg', 'webp'].includes(String(opts['shot-format']).toLowerCase())
  ? String(opts['shot-format']).toLowerCase()
  : 'png';
const shotQuality = Math.max(1, Math.min(100, Math.round(Number(opts['shot-quality'] ?? 90)) || 90));
const cpuRate = opts.cpu === undefined ? 1 : Number(opts.cpu);
if (!(cpuRate >= 1)) {
  console.error('--cpu expects a slowdown factor ≥ 1, e.g. --cpu 4');
  process.exit(2);
}
const netSpec = opts.net === undefined ? null : String(opts.net);
const netMatch = netSpec === null ? null : netSpec.match(/^(\d+(?:\.\d+)?)(?::(\d+(?:\.\d+)?))?$/);
if (netSpec !== null && !(netMatch && Number(netMatch[1]) > 0)) {
  console.error('--net expects <kbit/s>[:<rtt ms>], e.g. --net 8000:80');
  process.exit(2);
}
// throttled conditions while the network is on (bytes/s), null = unthrottled
const net = netMatch
  ? { latency: Number(netMatch[2] || 0), downloadThroughput: (Number(netMatch[1]) * 1000) / 8, uploadThroughput: (Number(netMatch[1]) * 1000) / 8 }
  : null;
const httpCache = flag(opts['http-cache'], false);
// requests the --offline probe makes on purpose (they fail while offline; not reported as errors)
const PROBE = '__offline_probe__';

const candidates = [
  opts.browser,
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].filter((p) => typeof p === 'string');
const browserPath = candidates.find((p) => existsSync(p));
if (!browserPath) {
  console.error('No Chrome/Edge found. Pass --browser <path>.');
  process.exit(2);
}

mkdirSync(outDir, { recursive: true });
const profile = mkdtempSync(join(tmpdir(), PROFILE_PREFIX));
const proc = spawn(
  browserPath,
  [
    '--headless=new',
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${profile}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    // keep the throw-away profile small (disk space) and the browser quiet
    httpCache ? '--disk-cache-size=67108864' : '--disk-cache-size=1',
    '--media-cache-size=1',
    '--disable-gpu-shader-disk-cache',
    '--disable-component-update',
    '--disable-background-networking',
    '--disable-sync',
    '--disable-breakpad',
    '--no-pings',
    '--mute-audio',
    ...(autoplay ? ['--autoplay-policy=no-user-gesture-required'] : []),
    `--window-size=${width},${height}`,
    'about:blank',
  ],
  { stdio: 'ignore' },
);

const errors = [];
const warnings = [];
const logs = [];
const screenshots = [];
let evalResult = null;
let setupResult = null;
let offlineResult = null;
let installResult = null;
let errorCount = 0; // page errors ever reported (a revoked one stays counted)
let ws = null;

async function waitFor(fn, timeoutMs, label) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try {
      const v = await fn();
      if (v) return v;
    } catch {
      // endpoint not ready yet
    }
    await sleep(100);
  }
  throw new Error(`timeout waiting for ${label}`);
}

/** Resolves with the promise's value, or with fallback after ms. */
function within(promise, ms, fallback) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => resolve(fallback), ms);
    promise.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (err) => {
        clearTimeout(t);
        reject(err);
      },
    );
  });
}

/** The URL with name=value in its query (kept when already there). */
function withParam(href, name, value) {
  try {
    const u = new URL(href);
    if (u.searchParams.has(name)) return href;
    u.search = (u.search ? u.search + '&' : '?') + `${name}=${value}`;
    return u.href;
  } catch {
    return href;
  }
}

async function closeBrowser() {
  try {
    const version = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
    const bws = new WebSocket(version.webSocketDebuggerUrl);
    await new Promise((res, rej) => {
      bws.onopen = res;
      bws.onerror = rej;
    });
    bws.send(JSON.stringify({ id: 1, method: 'Browser.close' }));
    await sleep(500);
  } catch {
    // fall through to kill
  }
  if (proc.exitCode === null) {
    const exited = new Promise((res) => proc.once('exit', res));
    try {
      proc.kill();
    } catch {
      // already gone
    }
    await Promise.race([exited, sleep(5000)]); // Chrome must release its files before rmSync
  }
  for (let i = 0; i < 10; i++) {
    try {
      rmSync(profile, { recursive: true, force: true });
      break;
    } catch {
      await sleep(300);
    }
  }
}

async function main() {
  const target = await waitFor(async () => {
    const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
    return list.find((t) => t.type === 'page');
  }, 20000, 'DevTools endpoint');

  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => {
    ws.onopen = res;
    ws.onerror = rej;
  });

  let seq = 0;
  const pending = new Map();
  const listeners = [];
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const p = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) p.reject(new Error(msg.error.message));
      else p.resolve(msg.result);
    } else if (msg.method) {
      for (const l of listeners) l(msg);
    }
  };
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = ++seq;
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });

  const thrown = new Map(); // exceptionId → message (a promise rejection handled later is revoked)
  listeners.push((m) => {
    if (m.method === 'Runtime.exceptionThrown') {
      const d = m.params.exceptionDetails;
      const where = d.url ? ` @ ${d.url}:${d.lineNumber + 1}:${d.columnNumber + 1}` : '';
      const text = `${(d.exception && d.exception.description) || d.text}${where}`;
      errors.push(text);
      errorCount++;
      thrown.set(d.exceptionId, text);
    } else if (m.method === 'Runtime.exceptionRevoked') {
      const text = thrown.get(m.params.exceptionId);
      thrown.delete(m.params.exceptionId);
      const i = text === undefined ? -1 : errors.lastIndexOf(text);
      if (i >= 0) errors.splice(i, 1);
    } else if (m.method === 'Runtime.consoleAPICalled') {
      const text = m.params.args.map((a) => (a.value !== undefined ? a.value : a.description || a.type)).join(' ');
      const t = m.params.type;
      if (t === 'error' || t === 'assert') errorCount++;
      (t === 'error' || t === 'assert' ? errors : t === 'warning' ? warnings : logs).push(text);
    } else if (m.method === 'Log.entryAdded') {
      const e = m.params.entry;
      const text = `${e.source}: ${e.text}${e.url ? ` ${e.url}` : ''}`;
      if (e.url && e.url.endsWith('/favicon.ico')) return; // browser probes this on its own
      if (text.includes(PROBE)) return; // the --offline probe fails on purpose
      const level = e.level;
      if (level === 'error') errorCount++;
      (level === 'error' ? errors : level === 'warning' ? warnings : logs).push(text);
    }
  });

  await send('Runtime.enable');
  await send('Log.enable');
  await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: dpr, mobile: !desktop });
  if (!desktop) await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  if (reducedMotion) await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  if (cpuRate > 1) await send('Emulation.setCPUThrottlingRate', { rate: cpuRate });
  if (net) {
    await send('Network.enable');
    await setNetwork(send, false, true);
  }

  /** Page.navigate / Page.reload and wait for the load event (max 15 s). */
  const loadPage = async (method, params) => {
    const loaded = new Promise((res) => {
      let done = false; // stays in the list (removing it while the list is iterated would skip the next one)
      listeners.push((m) => {
        if (done || m.method !== 'Page.loadEventFired') return;
        done = true;
        res(true);
      });
    });
    await send(method, params);
    return Promise.race([loaded, sleep(15000).then(() => false)]);
  };
  /**
   * --setup / --eval like the DevTools console: REPL mode (top-level await, `await (…)` included),
   * then a resulting promise is awaited and the value returned by value → { result, exceptionDetails? }.
   */
  const consoleEval = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, replMode: true, awaitPromise: true, returnByValue: false });
    const res = r.result;
    if (r.exceptionDetails || !res || res.type !== 'object' || !res.objectId) return r; // primitives, functions, null
    try {
      if (res.subtype === 'promise') {
        // then() handles the promise in the page, so a rejection is not also reported as unhandled
        return await send('Runtime.callFunctionOn', {
          objectId: res.objectId,
          functionDeclaration: 'function () { return this.then((v) => v); }',
          awaitPromise: true,
          returnByValue: true,
        });
      }
      return await send('Runtime.callFunctionOn', { objectId: res.objectId, functionDeclaration: 'function () { return this; }', returnByValue: true });
    } finally {
      send('Runtime.releaseObject', { objectId: res.objectId }).catch(() => {});
    }
  };
  /** Value of an expression in the page (awaited); throws on an exception. */
  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  /** Polls an expression until it is truthy (its value) or the time is up (null); survives navigations. */
  const until = async (expression, timeoutMs, everyMs = 200) => {
    const t0 = Date.now();
    while (Date.now() - t0 < timeoutMs) {
      try {
        const v = await evaluate(expression);
        if (v) return v;
      } catch {
        // context replaced by a navigation: try again
      }
      await sleep(everyMs);
    }
    return null;
  };

  if (offlineMode) offlineResult = await offlineStart({ send, listeners, loadPage, evaluate, until });
  else await loadPage('Page.navigate', { url });

  if (setupExpr) {
    await sleep(Math.max(0, setupAt) * 1000);
    const r = await consoleEval(setupExpr);
    if (r.exceptionDetails) errors.push(`setup failed: ${r.exceptionDetails.exception?.description || r.exceptionDetails.text}`);
    else setupResult = r.result.value !== undefined ? r.result.value : r.result.description || null;
  }

  let touching = false;
  const touchLoop = async (durationMs) => {
    touching = true;
    const cx = width / 2;
    const cy = height * 0.7;
    const radius = 45;
    try {
      await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: cx + radius, y: cy }] });
      const t0 = Date.now();
      while (touching && Date.now() - t0 < durationMs) {
        const a = ((Date.now() - t0) / 1000) * 2.2;
        await send('Input.dispatchTouchEvent', {
          type: 'touchMove',
          touchPoints: [{ x: cx + Math.cos(a) * radius, y: cy + Math.sin(a) * radius }],
        });
        await sleep(33);
      }
      await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } catch (err) {
      errors.push(`touch simulation failed: ${err.message}`);
    }
  };
  const touchDone = opts.touch ? touchLoop(seconds * 1000) : Promise.resolve();

  if (shots > 0) {
    const ext = shotFormat === 'jpeg' ? 'jpg' : shotFormat;
    const params = shotFormat === 'png' ? { format: 'png' } : { format: shotFormat, quality: shotQuality };
    for (let i = 1; i <= shots; i++) {
      await sleep((seconds * 1000) / shots);
      const { data } = await send('Page.captureScreenshot', params);
      const file = join(outDir, `shot-${i}.${ext}`);
      writeFileSync(file, Buffer.from(data, 'base64'));
      screenshots.push(file);
    }
  } else {
    await sleep(seconds * 1000);
  }
  touching = false;
  await touchDone;

  if (installMode) installResult = await installCheck(send);

  if (evalExpr) {
    const r = await consoleEval(evalExpr);
    if (r.exceptionDetails) errors.push(`eval failed: ${r.exceptionDetails.exception?.description || r.exceptionDetails.text}`);
    else evalResult = r.result.value !== undefined ? r.result.value : r.result.description || null;
  }
}

// --- --offline -----------------------------------------------------------------------------------

const SW_STATE = `(async () => {
  const sw = navigator.serviceWorker;
  if (!sw) return 'unsupported';
  if (sw.controller) return 'controlled';
  return (await sw.getRegistration()) ? 'registered' : 'none';
})()`;

const OFFLINE_STATUS = `(async () => {
  const sw = navigator.serviceWorker;
  const controller = sw ? sw.controller : null;
  const canvas = document.querySelector('canvas');
  const ui = document.getElementById('ui');
  const version = controller
    ? await new Promise((resolve) => {
        const ch = new MessageChannel();
        const t = setTimeout(() => resolve(null), 2000);
        ch.port1.onmessage = (e) => {
          clearTimeout(t);
          resolve(e.data && e.data.version ? e.data.version : null);
        };
        controller.postMessage({ type: 'version' }, [ch.port2]);
      })
    : null;
  const cached = {};
  if (typeof caches !== 'undefined') {
    for (const name of await caches.keys()) cached[name] = (await (await caches.open(name)).keys()).length;
  }
  const probe = (u) => fetch(u, { cache: 'no-store' }).then((r) => 'reachable (' + r.status + ')', () => 'blocked');
  const music = window.__vr && typeof window.__vr.audio === 'function' ? window.__vr.audio() : null;
  return {
    controlled: !!controller,
    vrBooted: window.__vrBooted === true,
    canvas: !!(canvas && canvas.width > 0 && canvas.height > 0),
    ui: !!(ui && ui.childElementCount > 0),
    bootError: !!document.querySelector('.boot-error'),
    onLine: navigator.onLine,
    version,
    caches: cached,
    music: music ? { track: music.track ?? null, mode: music.mode ?? null, downloaded: music.downloaded ?? null } : null,
    network: { page: await probe('${PROBE}.txt'), serviceWorker: await probe('assets/music/${PROBE}.mp3') },
  };
})()`;

/**
 * Network on/off for one target (current protocol first, the deprecated command on older Chrome); on =
 * throttled when --net is set.
 */
async function setNetwork(send, offline, page) {
  const cond = { offline, latency: 0, downloadThroughput: -1, uploadThroughput: -1, ...(!offline && net ? net : {}) };
  try {
    await send('Network.emulateNetworkConditionsByRule', {
      ...(page ? { emulateOfflineServiceWorker: offline } : {}),
      matchedNetworkConditions: offline || net ? [{ urlPattern: '', ...cond }] : [],
    });
    await send('Network.overrideNetworkState', cond);
    return 'byRule';
  } catch {
    await send('Network.emulateNetworkConditions', cond);
    return 'legacy';
  }
}

/** DevTools sessions on other targets (service workers), kept open until the browser closes. */
const sessions = [];
async function openSession(wsUrl) {
  const sock = new WebSocket(wsUrl);
  await new Promise((res, rej) => {
    sock.onopen = res;
    sock.onerror = rej;
  });
  let seq = 0;
  const pending = new Map();
  sock.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    const p = msg.id && pending.get(msg.id);
    if (!p) return;
    pending.delete(msg.id);
    if (msg.error) p.reject(new Error(msg.error.message));
    else p.resolve(msg.result);
  };
  const session = {
    send: (method, params = {}) =>
      new Promise((resolve, reject) => {
        const id = ++seq;
        pending.set(id, { resolve, reject });
        sock.send(JSON.stringify({ id, method, params }));
      }),
    close: () => {
      try {
        sock.close();
      } catch {
        // already closed
      }
    },
  };
  sessions.push(session);
  return session;
}

/**
 * The page's emulation does not reach requests a service worker makes itself (Chrome 156): switch the
 * network of the page origin's worker targets as well, like DevTools does (an attached session keeps
 * the worker running).
 */
const workerSessions = new Map(); // target id → session
async function setWorkersNetwork(offline, origin) {
  const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  for (const t of list) {
    if (t.type !== 'service_worker' || !t.webSocketDebuggerUrl || workerSessions.has(t.id)) continue;
    if (!String(t.url).startsWith(origin + '/')) continue; // not the game's (built-in extensions run workers too)
    const s = await openSession(t.webSocketDebuggerUrl);
    await s.send('Network.enable');
    workerSessions.set(t.id, s);
  }
  for (const s of workerSessions.values()) await setNetwork(s.send, offline, false);
  return workerSessions.size;
}

async function offlineStart({ send, listeners, loadPage, evaluate, until }) {
  const t0 = Date.now();
  const result = { url: withParam(url, 'sw', '1'), controlled: false, booted: false };
  await send('Network.enable');
  const inflight = new Map(); // requestId → url
  let lastNet = Date.now();
  let failed = null; // failed requests while offline
  listeners.push((m) => {
    if (m.method === 'Network.requestWillBeSent') {
      inflight.set(m.params.requestId, m.params.request.url);
      lastNet = Date.now();
    } else if (m.method === 'Network.loadingFinished' || m.method === 'Network.loadingFailed') {
      const u = inflight.get(m.params.requestId) || '?';
      inflight.delete(m.params.requestId);
      lastNet = Date.now();
      if (failed && m.method === 'Network.loadingFailed' && !u.includes(PROBE)) failed.push(`${u} (${m.params.errorText})`);
    }
  });
  const networkIdle = async (quietMs, maxMs) => {
    const t1 = Date.now();
    while (Date.now() - t1 < maxMs) {
      if (inflight.size === 0 && Date.now() - lastNet >= quietMs) return true;
      await sleep(100);
    }
    return false;
  };
  const network = async (offline) => {
    result.emulation = await setNetwork(send, offline, true);
    result.workers = await setWorkersNetwork(offline, new URL(result.url).origin);
  };
  /** Network off, reload, look: { booted, failed, errors, music, … } of this start. */
  const offlineBoot = async () => {
    await network(true);
    const before = errorCount;
    failed = [];
    const loaded = await loadPage('Page.reload', {});
    await until('window.__vrBooted === true', 15000);
    await sleep(1500); // late module or audio errors
    let status = null;
    try {
      status = await evaluate(OFFLINE_STATUS);
    } catch (err) {
      errors.push(`offline: status failed: ${err.message}`);
    }
    const newErrors = errorCount - before;
    const phase = {
      booted: !!(status && status.vrBooted && status.canvas && status.ui && !status.bootError) && newErrors === 0,
      loaded,
      controlled: !!(status && status.controlled),
      failed,
      errors: newErrors,
      music: status ? status.music : null,
    };
    failed = null;
    return { phase, status };
  };

  // 1. online with ?sw=1: the page registers the worker after its boot (src/core/pwa.js)
  await loadPage('Page.navigate', { url: result.url });
  await until('window.__vrBooted === true', 15000);
  let state = await until(`${SW_STATE}.then((s) => (s === 'none' ? '' : s))`, 6000, 250);
  result.registeredBy = state ? 'page' : 'harness';
  if (!state) {
    const how = await evaluate(
      `navigator.serviceWorker ? navigator.serviceWorker.register(new URL('sw.js', document.baseURI).href, { scope: './' }).then(() => 'ok', (e) => 'failed: ' + e.message) : 'unsupported'`,
    ).catch((err) => `failed: ${err.message}`);
    if (how !== 'ok') result.registerError = how;
  }
  state = await until('!!(navigator.serviceWorker && navigator.serviceWorker.controller)', 30000, 250);
  if (!state) {
    errors.push('offline: the service worker never took control of the page');
    result.ms = Date.now() - t0;
    return result;
  }
  await networkIdle(500, 10000);

  try {
    // 2. cold: offline right after the first visit (installed, nothing played through the worker
    //    yet) – the game must start; the worker lists only the songs it holds (synth music for the rest)
    const cold = await offlineBoot();
    result.cold = cold.phase;
    // 3. a returning player: one start online (tracks.json and the songs the boot asks for now pass
    //    through the worker and are kept), then offline again – everything must come from the caches
    await network(false);
    await loadPage('Page.reload', {});
    await until('window.__vrBooted === true', 15000);
    await networkIdle(1000, 20000);
    await sleep(500); // the worker stores the last song after the page got it
    const warm = await offlineBoot();
    result.warm = warm.phase;
    const s = warm.status || cold.status;
    Object.assign(result, {
      controlled: result.cold.controlled && result.warm.controlled,
      booted: result.cold.booted && result.warm.booted,
      version: s ? s.version : null,
      onLine: s ? s.onLine : null,
      network: s ? s.network : null,
      caches: s ? s.caches : null,
    });
    if (!result.controlled) errors.push('offline: a reloaded page was not controlled by the service worker');
    if (!result.booted) errors.push(`offline: the game did not boot without network (cold ${result.cold.booted}, warm ${result.warm.booted})`);
    if (s && s.network && (s.network.page !== 'blocked' || s.network.serviceWorker !== 'blocked')) {
      errors.push(`offline: the network is still reachable (${JSON.stringify(s.network)})`);
    }
  } catch (err) {
    errors.push(`offline: ${err.message}`);
  }
  result.ms = Date.now() - t0;
  return result;
}

// --- --install -----------------------------------------------------------------------------------

/** 'icon-192.png 192x192 maskable' from a manifest image resource of Page.getAppManifest. */
function describeImage(img) {
  if (!img || typeof img !== 'object') return String(img);
  const part = (v) => (Array.isArray(v) ? v.join(' ') : v == null ? '' : String(v));
  return [String(img.url || img.src || '').replace(/^.*\//, ''), part(img.sizes), part(img.purpose), part(img.formFactor)]
    .filter(Boolean)
    .join(' ');
}

async function installCheck(send) {
  const result = { manifestUrl: null, manifestErrors: [], installabilityErrors: [] };
  try {
    const m = await within(send('Page.getAppManifest', {}), 10000, null);
    if (!m) result.manifestErrors.push('Page.getAppManifest: no answer within 10 s');
    else {
      result.manifestUrl = m.url || null;
      result.manifestErrors = (m.errors || []).map(
        (e) => `${e.critical ? 'critical: ' : ''}${e.message}${e.line ? ` (line ${e.line}:${e.column})` : ''}`,
      );
      const w = m.manifest;
      if (w) {
        result.manifest = {
          id: w.id,
          name: w.name,
          shortName: w.shortName,
          startUrl: w.startUrl,
          scope: w.scope,
          display: w.display,
          displayOverrides: w.displayOverrides,
          orientation: w.orientation,
          themeColor: w.themeColor,
          backgroundColor: w.backgroundColor,
          icons: Array.isArray(w.icons) ? w.icons.map(describeImage) : [],
          screenshots: Array.isArray(w.screenshots) ? w.screenshots.map((s) => describeImage(s.image || s)) : [],
        };
      }
    }
  } catch (err) {
    result.manifestErrors.push(`Page.getAppManifest failed: ${err.message}`);
  }
  try {
    const r = await within(send('Page.getInstallabilityErrors'), 20000, null);
    if (!r) result.installabilityErrors.push('Page.getInstallabilityErrors: no answer within 20 s');
    else {
      result.installabilityErrors = (r.installabilityErrors || []).map((e) => {
        const args = (e.errorArguments || []).map((a) => `${a.name}=${a.value}`).join(', ');
        return args ? `${e.errorId} (${args})` : e.errorId;
      });
    }
  } catch (err) {
    result.installabilityErrors.push(`Page.getInstallabilityErrors failed: ${err.message}`);
  }
  try {
    const a = await within(send('Page.getAppId'), 5000, null);
    if (a) {
      result.appId = a.appId || null;
      result.recommendedId = a.recommendedId || null;
    }
  } catch {
    // older Chrome
  }
  return result;
}

let exitCode = 0;
try {
  await main();
} catch (err) {
  errors.push(`harness: ${err.message}`);
}
try {
  ws?.close();
} catch {
  // ignore
}
for (const s of sessions) s.close();
await closeBrowser();
if (errors.length) exitCode = 1;
const report = { url, viewport: `${width}x${height}@${dpr}`, errors, warnings, logs: logs.slice(-40), screenshots, setupResult, evalResult };
report.flags = { autoplay, reducedMotion, offline: offlineMode, install: installMode, cpu: cpuRate, net: netSpec, httpCache };
if (offlineMode) report.offline = offlineResult;
if (installMode) report.install = installResult;
console.log(JSON.stringify(report, null, 2));
process.exit(exitCode);
