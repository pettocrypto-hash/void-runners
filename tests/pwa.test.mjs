// PWA checks (ARCHITECTURE.md §15.3, §15.7), Node only: the precache list of tools/build-sw.mjs, the
// committed sw.js (parses, its list is real, its protocol in a fake ServiceWorkerGlobalScope – install,
// updates that copy unchanged files, routing, music), the manifest and app identity, the icons (PNG
// headers and pixels), the PWA links in index.html and core/pwa.js's storage persistence and
// installed / iOS-tab detection (fake navigator).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, posix, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateSync } from 'node:zlib';
import vm from 'node:vm';
import { buildServiceWorker, collectPrecache, configVersion, renderBlock, splitServiceWorker } from '../tools/build-sw.mjs';
import { CONFIG } from '../src/config.js';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const read = (file) => readFileSync(join(ROOT, file));
const readText = (file) => readFileSync(join(ROOT, file), 'utf8');
const exists = (file) => existsSync(join(ROOT, file)) && statSync(join(ROOT, file)).isFile();
const SW_SOURCE = readText('sw.js');
const MANIFEST = JSON.parse(readText('manifest.webmanifest'));
const INDEX = readText('index.html');
const BG = String(CONFIG.colors.bg).toLowerCase(); // the canvas background is the theme colour (§15.3)

// What must never be downloaded for offline play (explicit here, independent of build-sw's own rule).
const FORBIDDEN = [/^dev\//, /^tests?\//, /^tools\//, /^docs?\//, /^www\//, /^node_modules\//, /^assets\/music\//, /^assets\/screens\//, /\.md$/i, /(^|\/)store-[^/]*$/, /^sw\.js$/, /^package(-lock)?\.json$/, /(^|\/)\./];

function walk(dir, out = []) {
  for (const name of readdirSync(join(ROOT, dir))) {
    const file = dir + '/' + name;
    if (statSync(join(ROOT, file)).isDirectory()) walk(file, out);
    else out.push(file);
  }
  return out;
}

// --- images ----------------------------------------------------------------------------------------

/** PNG header and pixels (8-bit RGB / RGBA, all five filters). */
function decodePng(buf) {
  assert.equal(buf.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', 'PNG signature');
  let off = 8;
  let ihdr = null;
  const idat = [];
  while (off < buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString('ascii', off + 4, off + 8);
    const body = buf.subarray(off + 8, off + 8 + len);
    if (type === 'IHDR') ihdr = { w: body.readUInt32BE(0), h: body.readUInt32BE(4), depth: body[8], color: body[9], interlace: body[12] };
    else if (type === 'IDAT') idat.push(body);
    else if (type === 'IEND') break;
    off += 12 + len;
  }
  assert.ok(ihdr, 'IHDR');
  const ch = { 2: 3, 6: 4 }[ihdr.color];
  if (!ch || ihdr.depth !== 8 || ihdr.interlace !== 0) return { ...ihdr, px: null }; // header only
  const raw = inflateSync(Buffer.concat(idat));
  const stride = ihdr.w * ch;
  const px = Buffer.alloc(ihdr.h * stride);
  for (let y = 0; y < ihdr.h; y++) {
    const filter = raw[y * (stride + 1)];
    const src = y * (stride + 1) + 1;
    for (let x = 0; x < stride; x++) {
      const a = x >= ch ? px[y * stride + x - ch] : 0;
      const b = y > 0 ? px[(y - 1) * stride + x] : 0;
      const c = x >= ch && y > 0 ? px[(y - 1) * stride + x - ch] : 0;
      let v = raw[src + x];
      if (filter === 1) v += a;
      else if (filter === 2) v += b;
      else if (filter === 3) v += (a + b) >> 1;
      else if (filter === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      px[y * stride + x] = v & 255;
    }
  }
  return { ...ihdr, ch, px };
}

/** Width and height of a PNG, JPEG or WebP file (null for anything else). */
function imageSize(buf) {
  if (buf.subarray(0, 8).toString('hex') === '89504e470d0a1a0a') return { type: 'image/png', w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
  if (buf[0] === 0xff && buf[1] === 0xd8) {
    let off = 2;
    while (off + 9 < buf.length) {
      if (buf[off] !== 0xff) return null;
      const marker = buf[off + 1];
      const len = buf.readUInt16BE(off + 2);
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        return { type: 'image/jpeg', w: buf.readUInt16BE(off + 7), h: buf.readUInt16BE(off + 5) };
      }
      off += 2 + len;
    }
    return null;
  }
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP' && buf.toString('ascii', 12, 16) === 'VP8X') {
    return { type: 'image/webp', w: 1 + buf.readUIntLE(24, 3), h: 1 + buf.readUIntLE(27, 3) };
  }
  return null;
}

/** Opacity and where the bright emblem (cyan ship, magenta ring) sits, relative to the icon size. */
function iconStats(img) {
  let minAlpha = 255;
  let emblem = 0;
  let maxR = 0;
  for (let y = 0; y < img.h; y++) {
    for (let x = 0; x < img.w; x++) {
      const o = (y * img.w + x) * img.ch;
      if (img.ch === 4 && img.px[o + 3] < minAlpha) minAlpha = img.px[o + 3];
      const r = img.px[o];
      const g = img.px[o + 1];
      const b = img.px[o + 2];
      if ((g > 170 && b > 170) || (r > 200 && b > 170 && g < 140)) {
        emblem++;
        maxR = Math.max(maxR, Math.hypot(x + 0.5 - img.w / 2, y + 0.5 - img.h / 2) / img.w);
      }
    }
  }
  return { minAlpha, emblem: emblem / (img.w * img.h), maxR };
}

// --- references from the game's own files ----------------------------------------------------------

/** Files the game loads (index.html links, CSS url()/@import, relative module paths in src, manifest icons). */
function referencedFiles() {
  const out = new Map(); // file → where it is referenced
  const add = (fromFile, ref) => {
    if (!ref || /^(data:|blob:|https?:|mailto:|#)/i.test(ref)) return;
    const path = posix.normalize(posix.join(posix.dirname(fromFile), ref.split(/[?#]/)[0]));
    if (path && path !== '.' && !path.endsWith('/') && !out.has(path)) out.set(path, fromFile);
  };
  for (const m of INDEX.matchAll(/\b(?:href|src)\s*=\s*"([^"]+)"/g)) add('index.html', m[1]);
  for (const css of walk('css').filter((f) => f.endsWith('.css'))) {
    for (const m of readText(css).matchAll(/url\(\s*['"]?([^'")]+)['"]?\s*\)|@import\s+['"]([^'"]+)['"]/g)) add(css, m[1] || m[2]);
  }
  for (const js of walk('src').filter((f) => f.endsWith('.js'))) {
    for (const m of readText(js).matchAll(/['"`](\.{1,2}\/[^'"`\s]+\.(?:js|mjs|css|json|png|svg|webp|jpg))['"`]/g)) add(js, m[1]);
  }
  for (const icon of MANIFEST.icons) add('manifest.webmanifest', icon.src);
  return out;
}

// --- precache list ----------------------------------------------------------------------------------

test('build-sw: the precache list holds every game file and nothing else', () => {
  const list = collectPrecache();
  const files = list.map((e) => e.file);
  assert.deepEqual(files, [...new Set(files)].sort(), 'sorted, no duplicates');
  for (const e of list) {
    assert.ok(exists(e.file), `${e.file} exists`);
    assert.match(e.rev, /^[0-9a-f]{10}$/, `${e.file}: content hash`);
    assert.equal(e.size, read(e.file).length, `${e.file}: size`);
    for (const rule of FORBIDDEN) assert.doesNotMatch(e.file, rule, `${e.file} must not be precached`);
  }
  const set = new Set(files);
  const game = [
    'index.html',
    'manifest.webmanifest',
    ...walk('css').filter((f) => f.endsWith('.css')),
    ...walk('src').filter((f) => !/\.(md|txt)$/i.test(f) && !f.startsWith('src/native/')),
    ...walk('assets/icons').filter((f) => !/(^|\/)store-/.test(f)),
  ];
  for (const f of game) assert.ok(set.has(f), `${f} is precached`);
  // the Android app's adapters (Capacitor) never reach the web precache
  for (const f of walk('src').filter((x) => x.startsWith('src/native/'))) assert.ok(!set.has(f), `${f} is not precached`);
  // everything the game references is in the list (a module outside src/ or a CSS asset would show here)
  for (const [file, from] of referencedFiles()) {
    if (!exists(file)) continue; // a path in a comment or a string that is not a file
    if (file.startsWith('src/native/')) continue; // main.js loads these only inside the Android app
    assert.ok(set.has(file), `${file} (referenced by ${from}) is precached`);
  }
  assert.ok(set.has('src/main.js') && set.has('src/core/pwa.js') && set.has('src/services/audio.js'), 'core modules');
  const total = list.reduce((n, e) => n + e.size, 0);
  assert.ok(total < 4 * 1048576, `precache stays small: ${(total / 1048576).toFixed(2)} MB`);
});

test('sw.js: parses, carries a generated list of real files and a release VERSION', (t) => {
  assert.doesNotThrow(() => new vm.Script(SW_SOURCE, { filename: 'sw.js' }), 'syntax');
  const parts = splitServiceWorker(SW_SOURCE);
  assert.ok(parts, '@@PRECACHE markers');
  const { VERSION, PRECACHE } = vm.runInNewContext(`${parts.block}\n({ VERSION, PRECACHE })`);
  const pkg = JSON.parse(readText('package.json'));
  assert.match(VERSION, /^\d+\.\d+\.\d+(?:-[\w.]+)?-[0-9a-f]{12}$/, 'VERSION = package version + content hash (npm run build:sw)');
  assert.ok(Array.isArray(PRECACHE) && PRECACHE.length > 50, 'precache list');
  for (const [file, rev] of PRECACHE) {
    assert.ok(exists(file), `${file} is listed in sw.js but missing on disk – run npm run build:sw`);
    assert.match(rev, /^[0-9a-f]{10}$/);
    for (const rule of FORBIDDEN) assert.doesNotMatch(file, rule, `${file} must not be precached`);
  }
  // Out of date during development is normal (every edit changes the hash); a release runs build:sw last.
  const fresh = buildServiceWorker({ write: false });
  if (fresh.changed || !VERSION.startsWith(pkg.version + '-')) {
    t.diagnostic(`sw.js is out of date (would be ${fresh.version}) – run npm run build:sw before a release`);
  }
});

test('build-sw: the game shows the version it releases (CONFIG.version = package.json)', () => {
  const pkg = JSON.parse(readText('package.json'));
  assert.equal(configVersion(), CONFIG.version, 'build-sw reads CONFIG.version');
  // build:sw and check:sw fail on a mismatch: a release bumps both (settings and pause show CONFIG.version)
  assert.equal(CONFIG.version, pkg.version);
});

// --- service worker protocol in a fake ServiceWorkerGlobalScope -----------------------------------

const ORIGIN = 'https://runner.example';
const SUB = ORIGIN + '/void-runners/';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml', '.mp3': 'audio/mpeg' };

/** A response for a project file, as a static host serves it (the query is ignored). */
function serveFile(scope, url) {
  const u = new URL(url);
  const path = decodeURIComponent(u.pathname.slice(new URL(scope).pathname.length));
  if (!path || !exists(path)) return new Response('not found', { status: 404 });
  const ext = path.slice(path.lastIndexOf('.'));
  return new Response(read(path), { status: 200, headers: { 'content-type': TYPES[ext] || 'application/octet-stream' } });
}

/**
 * Fake worker scope. network(req) answers every request; requests with cache 'only-if-cached' go to
 * httpCache(req) instead (the browser's HTTP cache: a Response, or null for a miss → 504 like Chrome).
 * storage (cache name → Map(url → Response)) can be shared: an installed version and its update.
 * source = the worker code (default: the committed sw.js); crypto: null = a scope without crypto.subtle.
 */
function createSwEnv({
  scope = SUB,
  network = (req) => serveFile(scope, req.url),
  httpCache = () => null,
  storage = new Map(),
  source = SW_SOURCE,
  crypto = globalThis.crypto,
} = {}) {
  const listeners = {};
  const calls = { skipWaiting: 0, claim: 0, fetched: [] };
  const keyOf = (req) => new URL(typeof req === 'string' ? req : req.url, scope).href;
  const bare = (url) => url.split('?')[0];
  class FakeCache {
    constructor(map) {
      this.map = map;
    }
    async match(req, opts = {}) {
      const url = keyOf(req);
      for (const [k, res] of this.map) if (k === url || (opts.ignoreSearch && bare(k) === bare(url))) return res.clone();
      return undefined;
    }
    async put(req, res) {
      if (res.bodyUsed) throw new TypeError('Response body is already used');
      const body = await res.arrayBuffer();
      this.map.set(keyOf(req), new Response(body, { status: res.status, statusText: res.statusText, headers: res.headers }));
    }
    async keys() {
      return [...this.map.keys()].map((u) => new Request(u));
    }
    async delete(req) {
      return this.map.delete(keyOf(req));
    }
  }
  const caches = {
    async open(name) {
      if (!storage.has(name)) storage.set(name, new Map());
      return new FakeCache(storage.get(name));
    },
    async keys() {
      return [...storage.keys()];
    },
    async delete(name) {
      return storage.delete(name);
    },
  };
  const env = {
    calls,
    storage,
    network,
    httpCache,
    cacheUrls: (name) => [...(storage.get(name) || new Map()).keys()],
    async fetch(input, init) {
      const req = typeof input === 'string' ? { url: new URL(input, scope).href, cache: init?.cache } : input;
      calls.fetched.push({ url: req.url, cache: req.cache });
      if (req.cache === 'only-if-cached') return env.httpCache(req) || new Response('', { status: 504 });
      return env.network(req);
    },
    /** Downloads of the app shell (the install's music warm-up and the HTTP-cache lookups left out). */
    appFetches: () => calls.fetched.filter((f) => !f.url.includes('/assets/music/') && f.cache !== 'only-if-cached'),
    /** HTTP-cache lookups for app files (only-if-cached: never a download). */
    appLookups: () => calls.fetched.filter((f) => !f.url.includes('/assets/music/') && f.cache === 'only-if-cached'),
  };
  const self = {
    location: new URL('sw.js', scope),
    crypto: crypto || undefined,
    addEventListener: (type, fn) => (listeners[type] ||= []).push(fn),
    skipWaiting: async () => {
      calls.skipWaiting++;
    },
    clients: {
      claim: async () => {
        calls.claim++;
      },
    },
  };
  vm.runInNewContext(source, {
    self,
    caches,
    fetch: (input, init) => env.fetch(input, init),
    Request,
    Response,
    Headers,
    URL,
    console,
    setTimeout: (fn, ms) => setTimeout(fn, ms / 100), // the worker's 4 s network timeout runs in 40 ms
    clearTimeout,
  });
  /** Dispatches an (Extendable|Fetch|ExtendableMessage)Event → { response (promise | null), done }. */
  env.dispatch = (type, init = {}) => {
    const waits = [];
    let response = null;
    const event = {
      ...init,
      waitUntil: (p) => waits.push(Promise.resolve(p)),
      respondWith: (p) => {
        assert.equal(response, null, 'respondWith once');
        response = Promise.resolve(p);
      },
    };
    for (const fn of listeners[type] || []) fn(event);
    return { response, done: () => Promise.all(waits) };
  };
  env.get = (path, { mode = 'cors', method = 'GET' } = {}) => {
    const url = /^https?:/.test(path) ? path : new URL(path, scope).href;
    return env.dispatch('fetch', { request: { url, method, mode, headers: new Headers() } });
  };
  env.install = async () => env.dispatch('install').done();
  env.version = async () => {
    let reply = null;
    await env.dispatch('message', { data: 'version', ports: [], source: { postMessage: (m) => (reply = m) } }).done();
    return reply && reply.version;
  };
  return env;
}

// (JSON round trip: plain objects of this realm, so deepEqual compares values, not prototypes)
const PRECACHED = JSON.parse(JSON.stringify(vm.runInNewContext(`${splitServiceWorker(SW_SOURCE).block}\n({ VERSION, PRECACHE })`)));
const APP_CACHE = 'vr-app-' + PRECACHED.VERSION;
const MUSIC_CACHE = 'vr-music-v1';
const at = (file) => new URL(file, SUB).href;
const sha10 = (data) => createHash('sha256').update(data).digest('hex').slice(0, 10); // = build-sw's rev

// The reuse tests build their releases from the files on disk (the committed sw.js may be out of date
// while the game is edited; build:sw runs last): the worker code with a fresh precache block.
const FILES = collectPrecache();
const V1 = '1.0.0-aaaaaaaaaaaa';
const V2 = '1.0.1-bbbbbbbbbbbb';
/** sw.js of a release: version, and changed = { file: its new content hash }. */
function release(version, changed = {}) {
  const parts = splitServiceWorker(SW_SOURCE);
  return parts.before + renderBlock(version, FILES.map(({ file, rev }) => ({ file, rev: changed[file] || rev }))) + parts.after;
}

test('sw.js install: downloads the whole app shell of its version and waits (no skipWaiting)', async () => {
  const env = createSwEnv();
  await env.install();
  assert.equal(env.calls.skipWaiting, 0, 'a new version waits for SKIP_WAITING');
  const expected = PRECACHED.PRECACHE.map(([file]) => new URL(file, SUB).href).sort();
  assert.deepEqual(env.cacheUrls(APP_CACHE).sort(), expected, 'every file, under its plain URL');
  assert.equal(env.appLookups().length, PRECACHED.PRECACHE.length, 'each file looked up in the HTTP cache first (empty here)');
  assert.equal(env.appFetches().length, PRECACHED.PRECACHE.length, 'one download per file');
  for (const f of env.appFetches()) {
    assert.equal(f.cache, 'reload', `${f.url}: past the HTTP cache`);
    assert.match(f.url, /\?v=[0-9a-f]{10}$/, `${f.url}: content hash against stale CDN copies`);
  }
  const index = await env.storage.get(APP_CACHE).get(new URL('index.html', SUB).href).clone().text();
  assert.equal(index, readText('index.html'), 'stored as served');
});

test('sw.js install: a missing file fails the install; a retry fetches only what is missing', async () => {
  const missing = new URL('src/main.js', SUB).href;
  const env = createSwEnv({ network: (req) => (req.url.startsWith(missing) ? new Response('', { status: 404 }) : serveFile(SUB, req.url)) });
  await assert.rejects(env.install(), /precache src\/main\.js: HTTP 404/);
  // the other downloads of that attempt still finish (as in a browser)
  for (let i = 0; i < 200 && env.cacheUrls(APP_CACHE).length < PRECACHED.PRECACHE.length - 1; i++) await new Promise((r) => setTimeout(r, 10));
  assert.equal(env.cacheUrls(APP_CACHE).length, PRECACHED.PRECACHE.length - 1, 'everything but the missing file');
  env.network = (req) => serveFile(SUB, req.url);
  env.calls.fetched.length = 0;
  await env.install();
  assert.deepEqual(env.appFetches().map((f) => f.url.split('?')[0]), [missing], 'only the missing file');
  assert.equal(env.cacheUrls(APP_CACHE).length, PRECACHED.PRECACHE.length);
});

test('sw.js update: unchanged files are copied from the installed version, only changed ones download', async () => {
  const storage = new Map();
  const v1 = createSwEnv({ storage, source: release(V1) });
  await v1.install();
  await v1.dispatch('activate').done();
  // the next release changes src/main.js (and the worker: a new VERSION)
  const main = readText('src/main.js') + '\n// next release\n';
  const rev = sha10(main);
  const v2 = createSwEnv({
    storage,
    source: release(V2, { 'src/main.js': rev }),
    network: (req) =>
      req.url.startsWith(at('src/main.js') + '?') ? new Response(main, { status: 200, headers: { 'content-type': 'text/javascript' } }) : serveFile(SUB, req.url),
  });
  await v2.install();
  assert.deepEqual(v2.appFetches().map((f) => f.url), [at('src/main.js') + '?v=' + rev], 'one download: the changed file');
  assert.equal(v2.calls.skipWaiting, 0, 'the update waits');
  const next = storage.get('vr-app-' + V2);
  assert.deepEqual([...next.keys()].sort(), FILES.map((e) => at(e.file)).sort(), 'complete before it can activate');
  for (const { file } of FILES) {
    const body = Buffer.from(await next.get(at(file)).clone().arrayBuffer());
    assert.ok(body.equals(file === 'src/main.js' ? Buffer.from(main) : read(file)), `${file}: the content of the new release`);
  }
  assert.equal(next.get(at('css/ui.css')).headers.get('content-type'), 'text/css', 'a copy keeps its headers');
  assert.equal(storage.get('vr-app-' + V1).size, FILES.length, 'the running version stays untouched');
  await v2.dispatch('activate').done();
  assert.deepEqual([...storage.keys()].filter((name) => name.startsWith('vr-app-')), ['vr-app-' + V2], 'activating drops the old version');
});

test('sw.js install: copies what the first visit loaded from the HTTP cache, never a stale copy', async () => {
  // the page loaded every file but index.html (opened as ./?source=pwa); a CDN still had an older ui.css
  const env = createSwEnv({
    source: release(V1),
    httpCache: (req) => {
      if (req.url === at('css/ui.css')) return new Response('/* an older release */', { status: 200, headers: { 'content-type': 'text/css' } });
      return req.url === at('index.html') ? null : serveFile(SUB, req.url);
    },
  });
  await env.install();
  assert.deepEqual(env.appFetches().map((f) => f.url.split('?')[0]).sort(), [at('css/ui.css'), at('index.html')], 'only what the device lacks');
  assert.equal(env.appLookups().length, FILES.length, 'each file looked up once');
  const cache = env.storage.get('vr-app-' + V1);
  assert.equal(cache.size, FILES.length);
  assert.equal(await cache.get(at('css/ui.css')).clone().text(), readText('css/ui.css'), 'the stale copy was not kept');
  assert.equal(await cache.get(at('src/main.js')).clone().text(), readText('src/main.js'), 'a copy from the HTTP cache');
});

test('sw.js update: a damaged or lost copy is downloaded; without crypto.subtle every file is', async () => {
  const storage = new Map();
  await createSwEnv({ storage, source: release(V1) }).install();
  const installed = storage.get('vr-app-' + V1);
  installed.set(at('css/ui.css'), new Response('garbage', { status: 200, headers: { 'content-type': 'text/css' } }));
  installed.delete(at('src/config.js'));
  const env = createSwEnv({ storage, source: release(V2) });
  await env.install();
  assert.deepEqual(env.appFetches().map((f) => f.url.split('?')[0]).sort(), [at('css/ui.css'), at('src/config.js')]);
  const next = storage.get('vr-app-' + V2);
  assert.equal(next.size, FILES.length);
  assert.equal(await next.get(at('css/ui.css')).clone().text(), readText('css/ui.css'), 'never the damaged copy');
  // a scope without crypto.subtle cannot check a copy: it downloads every file
  const plain = createSwEnv({ storage: new Map([['vr-app-' + V1, installed]]), source: release(V2), crypto: null });
  await plain.install();
  assert.equal(plain.appFetches().length, FILES.length);
});

test('sw.js install: stores tracks.json and copies the songs and accents the browser already has (never downloads one)', async () => {
  const tracks = JSON.parse(readText('assets/music/tracks.json'));
  const song = (id) => new URL(`assets/music/${id}.mp3?v=${tracks.versions[id]}`, SUB).href;
  const sample = (id) => new URL(`assets/music/fx-${id}.mp3?v=${tracks.samples[id]}`, SUB).href;
  assert.ok(Object.keys(tracks.samples).length >= 3, '2.0 Phase 7: the accent samples are listed (2.0.1: the level-up is synthetic again)');
  const inHttpCache = new Set([song('menu'), song('zone1'), sample('evolve')]); // what the first visit downloaded
  const env = createSwEnv({
    httpCache: (req) => (inHttpCache.has(req.url) ? new Response('mp3:' + req.url, { status: 200, headers: { 'content-type': 'audio/mpeg' } }) : null),
  });
  await env.install();
  const music = env.calls.fetched.filter((f) => f.url.includes('/assets/music/'));
  const list = new URL('assets/music/tracks.json', SUB).href;
  assert.deepEqual(music.filter((f) => f.cache !== 'only-if-cached').map((f) => f.url), [list], 'only the list from the network');
  assert.deepEqual(
    music.filter((f) => f.cache === 'only-if-cached').map((f) => f.url).sort(),
    tracks.tracks.map(song).concat(Object.keys(tracks.samples).map(sample)).sort(),
    'every listed song and accent looked up in the HTTP cache',
  );
  assert.deepEqual(env.cacheUrls(MUSIC_CACHE).sort(), [list, song('menu'), song('zone1'), sample('evolve')].sort(), 'the list + the files found');
  // offline right after: the list names exactly the songs and accents this device holds – the page
  // never requests a file that must fail (QA 2.0: the cold offline start requested all four accents)
  env.network = () => {
    throw new TypeError('Failed to fetch');
  };
  const r = env.get('assets/music/tracks.json');
  const body = await (await r.response).json();
  assert.deepEqual(body.tracks.sort(), ['menu', 'zone1']);
  assert.deepEqual(body.samples, { evolve: tracks.samples.evolve }, 'only the accent this device holds');
  assert.deepEqual(body.versions, tracks.versions, 'versions and mix stay as listed');
  assert.deepEqual(body.mix, tracks.mix);
  // no list on the network (offline install, a release without music): the install still succeeds
  const quiet = createSwEnv({
    network: (req) => (req.url.includes('/assets/music/') ? new Response('', { status: 404 }) : serveFile(SUB, req.url)),
  });
  await quiet.install();
  assert.equal(quiet.cacheUrls(APP_CACHE).length, PRECACHED.PRECACHE.length);
  assert.deepEqual(quiet.cacheUrls(MUSIC_CACHE), []);
});

test('sw.js activate: deletes older app caches, keeps the music, claims the pages', async () => {
  const env = createSwEnv();
  for (const name of ['vr-app-0.2.0-aaaaaaaaaaaa', 'vr-app-dev', APP_CACHE, MUSIC_CACHE, 'vr-music-v0', 'other-cache']) env.storage.set(name, new Map());
  await env.dispatch('activate').done();
  assert.deepEqual([...env.storage.keys()].sort(), [APP_CACHE, 'other-cache', MUSIC_CACHE].sort());
  assert.equal(env.calls.claim, 1);
});

test('sw.js messages: SKIP_WAITING activates, version answers (sender or MessageChannel port)', async () => {
  const env = createSwEnv();
  await env.dispatch('message', { data: { type: 'SKIP_WAITING' }, ports: [] }).done();
  assert.equal(env.calls.skipWaiting, 1);
  assert.equal(await env.version(), PRECACHED.VERSION);
  let viaPort = null;
  let viaSource = null;
  await env.dispatch('message', { data: { type: 'version' }, ports: [{ postMessage: (m) => (viaPort = m) }], source: { postMessage: (m) => (viaSource = m) } }).done();
  assert.deepEqual({ ...viaPort }, { type: 'version', version: PRECACHED.VERSION });
  assert.equal(viaSource, null, 'the port wins');
  await env.dispatch('message', { data: { type: 'something-else' }, ports: [] }).done();
  await env.dispatch('message', { data: null, ports: [] }).done();
  assert.equal(env.calls.skipWaiting, 1, 'other messages do nothing');
});

test('sw.js fetch: the game from the precache, everything else untouched (sub-folder scope)', async () => {
  const env = createSwEnv();
  await env.install();
  env.calls.fetched.length = 0;
  env.network = () => {
    throw new TypeError('Failed to fetch'); // offline from here on
  };
  const text = async (r) => (await r.response).text();
  // navigations to the game: start_url, flags, index.html → the precached index.html
  for (const path of ['./?source=pwa', './', './?debug=1&bot=1&sw=1', 'index.html', 'index.html?x=1#y']) {
    const r = env.get(path, { mode: 'navigate' });
    assert.ok(r.response, `${path} answered`);
    assert.equal(await text(r), readText('index.html'), path);
  }
  // app files cache-first
  assert.equal(await text(env.get('src/main.js')), readText('src/main.js'));
  assert.equal(await text(env.get('css/ui.css')), readText('css/ui.css'));
  assert.equal(await text(env.get('manifest.webmanifest')), readText('manifest.webmanifest'));
  assert.equal(env.calls.fetched.length, 0, 'no network for the app shell');
  // not part of the app: the browser handles them (network)
  for (const [path, opts] of [
    ['dev/ui-preview.html', { mode: 'navigate' }],
    ['tools/audio-lab.html', { mode: 'navigate' }],
    ['dev/ui-preview.js', {}],
    ['README.md', {}],
    ['assets/icons/store-1024.png', {}],
    ['assets/screens/menu.jpg', {}],
    ['src/main.js?v=2', {}],
    ['assets/music/TRACKS.md', {}],
    ['sw.js', {}],
    ['src/main.js', { method: 'POST' }],
    ['https://cdn.example/lib.js', {}],
    [ORIGIN + '/src/main.js', {}], // outside the scope's folder
  ]) {
    assert.equal(env.get(path, opts).response, null, `${path} ${opts.method || opts.mode || ''} not intercepted`);
  }
  // a file the cache lost comes from the network and is not written back (no runtime caching)
  env.storage.get(APP_CACHE).delete(new URL('src/config.js', SUB).href);
  env.network = (req) => serveFile(SUB, req.url);
  const r = env.get('src/config.js');
  assert.equal(await text(r), readText('src/config.js'));
  await r.done();
  assert.equal(env.storage.get(APP_CACHE).has(new URL('src/config.js', SUB).href), false);
});

test('sw.js fetch: navigations at the root of a host', async () => {
  const env = createSwEnv({ scope: ORIGIN + '/' });
  await env.install();
  env.network = () => {
    throw new TypeError('Failed to fetch');
  };
  assert.equal(await (await env.get(ORIGIN + '/?source=pwa', { mode: 'navigate' }).response).text(), readText('index.html'));
  assert.equal(env.get(ORIGIN + '/dev/ui-preview.html', { mode: 'navigate' }).response, null);
});

test('sw.js music: songs cache-first per URL, a new version replaces the old one', async () => {
  let served = 0;
  let online = true;
  const env = createSwEnv({
    network: (req) => {
      if (!online) throw new TypeError('Failed to fetch');
      served++;
      if (req.url.includes('missing')) return new Response('', { status: 404 });
      return new Response('song:' + req.url, { status: 200, headers: { 'content-type': 'audio/mpeg' } });
    },
  });
  const play = async (path) => {
    const r = env.get(path);
    assert.ok(r.response, `${path} answered by the worker`);
    const body = await (await r.response).text();
    await r.done();
    return body;
  };
  const url = (v) => new URL('assets/music/zone1.mp3?v=' + v, SUB).href;
  assert.equal(await play('assets/music/zone1.mp3?v=aaa'), 'song:' + url('aaa'));
  assert.equal(await play('assets/music/menu.mp3?v=mmm'), 'song:' + new URL('assets/music/menu.mp3?v=mmm', SUB).href);
  assert.equal(served, 2);
  assert.equal(await play('assets/music/zone1.mp3?v=aaa'), 'song:' + url('aaa'), 'from the cache');
  assert.equal(served, 2, 'no second download');
  assert.equal(await play('assets/music/zone1.mp3?v=bbb'), 'song:' + url('bbb'), 'a new version downloads');
  assert.deepEqual(env.cacheUrls(MUSIC_CACHE).sort(), [new URL('assets/music/menu.mp3?v=mmm', SUB).href, url('bbb')].sort(), 'old version dropped');
  await play('assets/music/missing.mp3');
  assert.equal(env.cacheUrls(MUSIC_CACHE).length, 2, 'a 404 is not kept');
  online = false;
  assert.equal(await play('assets/music/zone1.mp3?v=bbb'), 'song:' + url('bbb'), 'offline from the cache');
  await assert.rejects(env.get('assets/music/zone2.mp3?v=ccc').response, /Failed to fetch/, 'offline and never played: a network error');
});

test('sw.js tracks.json: network-first; offline, on a server error or a slow network the last copy cut to the songs held', async () => {
  let mode = 'online';
  let n = 0;
  const env = createSwEnv({
    network: async (req) => {
      if (mode === 'offline') throw new TypeError('Failed to fetch');
      if (req.url.includes('.mp3')) return new Response('song:' + req.url, { status: 200, headers: { 'content-type': 'audio/mpeg' } });
      if (mode === 'error') return new Response('oops', { status: 500 });
      if (mode === 'gone') return new Response('', { status: 404 });
      if (mode === 'slow') await new Promise((r) => setTimeout(r, 300));
      n++;
      const z = 'zone' + n;
      return new Response(JSON.stringify({ tracks: ['menu', z], versions: { menu: 'm1', [z]: 'v' + n }, mix: { menu: { gainDb: -3 } } }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    },
  });
  const list = async () => {
    const r = env.get('assets/music/tracks.json');
    assert.ok(r.response, 'answered by the worker');
    const res = await r.response;
    const body = res.ok ? await res.json() : res.status;
    return { body, tracks: res.ok ? body.tracks.join(',') : res.status, done: r.done };
  };
  const play = async (path) => {
    const r = env.get(path);
    await (await r.response).arrayBuffer();
    await r.done();
  };
  // offline before any list was seen: an empty list (synth music, no failed request in the page)
  const never = createSwEnv({ network: () => Promise.reject(new TypeError('Failed to fetch')) });
  assert.deepEqual((await (await never.get('assets/music/tracks.json').response).json()).tracks, [], 'offline, never seen: no songs');
  let r = await list();
  assert.equal(r.tracks, 'menu,zone1', 'online: the network, unchanged');
  await r.done();
  await play('assets/music/menu.mp3?v=m1'); // the menu song played once
  r = await list();
  assert.equal(r.tracks, 'menu,zone2', 'always asks the network first');
  await r.done();
  mode = 'offline';
  r = await list();
  assert.equal(r.tracks, 'menu', 'offline: the last copy, only the songs this device holds');
  assert.deepEqual(r.body.versions, { menu: 'm1', zone2: 'v2' }, 'versions and mix kept');
  assert.deepEqual(r.body.mix, { menu: { gainDb: -3 } });
  mode = 'online';
  await play('assets/music/zone2.mp3?v=v2');
  mode = 'error';
  assert.equal((await list()).tracks, 'menu,zone2', 'server error: the last copy (both songs held now)');
  mode = 'slow';
  r = await list();
  assert.equal(r.tracks, 'menu,zone2', 'slow network: the last copy after the timeout');
  await r.done();
  mode = 'offline';
  r = await list();
  assert.equal(r.tracks, 'menu', 'the slow answer still updated the copy (zone3, never played)');
  assert.equal(r.body.versions.zone3, 'v3');
  mode = 'gone';
  assert.equal((await list()).tracks, 404, 'a 404 is the truth (no music in this release)');
  const music = (p) => new URL('assets/music/' + p, SUB).href;
  assert.deepEqual(env.cacheUrls(MUSIC_CACHE).sort(), [music('tracks.json'), music('menu.mp3?v=m1'), music('zone2.mp3?v=v2')].sort(), 'one list, the songs played');
});

// --- manifest, icons, index.html -------------------------------------------------------------------

test('manifest: installable fullscreen app (2.1: landscape by default) with the theme colour', () => {
  const m = MANIFEST;
  assert.equal(m.start_url, './?source=pwa');
  assert.equal(m.scope, './');
  const base = 'https://runner.example/void-runners/manifest.webmanifest';
  assert.ok(new URL(m.start_url, base).href.startsWith(new URL(m.scope, base).href), 'start_url inside the scope');
  // App identity (installed copies are keyed by it: it must never change after 1.0.0). Browsers resolve
  // id against the ORIGIN of start_url, not the manifest's folder: "./" would be the bare
  // https://<name>.github.io/ of the user site and of every other app of that account. Without id it is
  // start_url, so every deployment folder is an app of its own.
  const identity = (manifestUrl) => {
    const start = new URL(m.start_url, manifestUrl);
    const id = typeof m.id === 'string' && m.id ? new URL(m.id, start.origin) : null;
    return (id && id.origin === start.origin ? id : start).href.split('#')[0];
  };
  assert.equal(identity('https://u.github.io/void-runners/manifest.webmanifest'), 'https://u.github.io/void-runners/?source=pwa');
  assert.equal(identity('https://u.github.io/other-game/manifest.webmanifest'), 'https://u.github.io/other-game/?source=pwa', 'another folder: another app');
  assert.equal(identity('https://runner.example/manifest.webmanifest'), 'https://runner.example/?source=pwa', 'at the root of a host');
  assert.ok(typeof m.name === 'string' && m.name.length > 0);
  assert.ok(typeof m.short_name === 'string' && m.short_name.length > 0 && m.short_name.length <= 12, 'short_name fits under a home-screen icon');
  assert.ok(typeof m.description === 'string' && m.description.length > 20);
  assert.equal(m.lang, 'de');
  assert.equal(m.display, 'fullscreen');
  assert.deepEqual(m.display_override, ['fullscreen', 'standalone']);
  assert.equal(m.orientation, 'landscape'); // 2.1: landscape is the default (the setting "Ausrichtung" offers portrait)
  assert.equal(m.theme_color, BG);
  assert.equal(m.background_color, BG);
  assert.ok(Array.isArray(m.categories) && m.categories.includes('games'));
  assert.ok(!m.prefer_related_applications, 'the web app itself is offered');
});

test('manifest: every icon exists with its declared size and type (192/512 any + maskable, SVG)', () => {
  const precached = new Set(collectPrecache().map((e) => e.file));
  const need = new Set(['192 any', '512 any', '192 maskable', '512 maskable', 'svg any']);
  for (const icon of MANIFEST.icons) {
    const file = posix.normalize(icon.src);
    assert.ok(exists(file), `${file} exists`);
    assert.ok(precached.has(file), `${file} is precached`);
    const purposes = (icon.purpose || 'any').split(/\s+/);
    if (icon.type === 'image/svg+xml') {
      const svg = readText(file);
      assert.match(svg, /^<svg[^>]*\sviewBox="0 0 (\d+) \1"/, `${file}: square viewBox`);
      assert.equal(icon.sizes, 'any');
      for (const p of purposes) need.delete('svg ' + p);
      continue;
    }
    const size = imageSize(read(file));
    assert.ok(size, `${file}: an image`);
    assert.equal(size.type, icon.type, `${file}: type`);
    assert.equal(icon.sizes, `${size.w}x${size.h}`, `${file}: declared size = real size`);
    for (const p of purposes) need.delete(`${size.w} ${p}`);
  }
  assert.deepEqual([...need], [], 'icon set complete');
});

test('manifest: screenshots (optional) are portrait, narrow, real and never precached', () => {
  const list = MANIFEST.screenshots || [];
  const precached = new Set(collectPrecache().map((e) => e.file));
  for (const s of list) {
    const file = posix.normalize(s.src);
    assert.ok(file.startsWith('assets/screens/'), `${file} lives in assets/screens/`);
    assert.ok(exists(file), `${file} exists`);
    assert.ok(!precached.has(file), `${file} is not precached`);
    const size = imageSize(read(file));
    assert.ok(size, `${file}: an image`);
    assert.equal(s.type, size.type, `${file}: type`);
    assert.equal(s.sizes, `${size.w}x${size.h}`, `${file}: declared size = real size`);
    assert.equal(s.form_factor, 'narrow');
    assert.ok(size.h > size.w && size.h / size.w <= 2.3, `${file}: portrait, at most 2.3:1 (Chrome's install sheet)`);
    assert.ok(size.w >= 320 && size.h <= 3840, `${file}: 320–3840 px`);
    assert.ok(typeof s.label === 'string' && s.label.length > 0, `${file}: label`);
    assert.ok(read(file).length < 700 * 1024, `${file}: small enough for the install sheet`);
  }
});

test('icons: opaque 180 px apple-touch-icon, full-bleed maskables with the emblem in the safe zone', () => {
  const apple = decodePng(read('assets/icons/apple-touch-icon.png'));
  assert.equal(`${apple.w}x${apple.h}`, '180x180');
  assert.ok(apple.px, 'decodable');
  assert.equal(iconStats(apple).minAlpha, 255, 'opaque (iOS fills transparency with black)');
  // the full-bleed icons carry no alpha channel at all: App Store Connect rejects an app icon with one
  for (const file of ['apple-touch-icon.png', 'maskable-192.png', 'maskable-512.png', 'store-1024.png']) {
    assert.equal(read(`assets/icons/${file}`)[25], 2, `${file}: PNG colour type 2 (RGB, no alpha)`);
  }
  for (const size of [192, 512]) {
    const mask = decodePng(read(`assets/icons/maskable-${size}.png`));
    assert.equal(`${mask.w}x${mask.h}`, `${size}x${size}`);
    const s = iconStats(mask);
    assert.equal(s.minAlpha, 255, `maskable-${size}: full-bleed, no transparent padding`);
    assert.ok(s.emblem > 0.02, `maskable-${size}: emblem visible`);
    assert.ok(s.maxR <= 0.4, `maskable-${size}: emblem inside the 80 % safe circle (r ${s.maxR.toFixed(3)})`);
    const any = decodePng(read(`assets/icons/icon-${size}.png`));
    assert.equal(`${any.w}x${any.h}`, `${size}x${size}`);
    const a = iconStats(any);
    assert.ok(a.emblem > 0.02 && a.maxR < 0.48, `icon-${size}: emblem complete inside the icon`);
  }
});

test('index.html: manifest, apple-touch-icon and theme colour wired (§15.3)', () => {
  const link = (rel) => {
    const m = INDEX.match(new RegExp(`<link\\b[^>]*\\brel="${rel}"[^>]*>`));
    return m && (m[0].match(/\bhref="([^"]+)"/) || [])[1];
  };
  const manifest = link('manifest');
  assert.ok(manifest, '<link rel="manifest">');
  assert.equal(posix.normalize(manifest), 'manifest.webmanifest');
  const apple = link('apple-touch-icon');
  assert.ok(apple, '<link rel="apple-touch-icon">');
  const appleFile = posix.normalize(apple);
  assert.ok(exists(appleFile), `${appleFile} exists`);
  assert.equal(imageSize(read(appleFile)).w, 180);
  const theme = (INDEX.match(/<meta\b[^>]*\bname="theme-color"[^>]*\bcontent="([^"]+)"/) || [])[1];
  assert.equal(theme && theme.toLowerCase(), BG, 'theme-color = manifest = canvas background');
});

// --- core/pwa.js: persistent storage, installed app, iOS Safari tab (fake navigator) -------------

const PWA_MODULE = new URL('../src/core/pwa.js', import.meta.url).href;
let pwaCase = 0;
/** core/pwa.js afresh: its once-per-session state (persistAsked) lives in the module. */
const freshPwa = () => import(`${PWA_MODULE}?case=${++pwaCase}`);

/** Runs fn(set) with globalThis.navigator / window / matchMedia / document replaceable, restored afterwards. */
async function withGlobals(fn) {
  const keys = ['navigator', 'window', 'matchMedia', 'document'];
  const saved = keys.map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)]);
  const set = (k, v) => Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true });
  try {
    await fn(set);
  } finally {
    for (const [k, d] of saved) {
      if (d) Object.defineProperty(globalThis, k, d);
      else delete globalThis[k];
    }
  }
}

test('pwa.js persistence: persisted() true → persist() is never called', async () => {
  await withGlobals(async (set) => {
    let calls = 0;
    set('navigator', { storage: { persisted: async () => true, persist: async () => (calls++, true) } });
    set('window', {});
    const m = await freshPwa();
    assert.equal(await m.requestPersistentStorage(), true);
    assert.equal(calls, 0);
    assert.equal(m.pwaState().persisted, true);
    assert.equal(m.pwaState().persistAsked, true);
  });
});

test('pwa.js persistence: persist() once per session with its boolean, a second call null', async () => {
  await withGlobals(async (set) => {
    let calls = 0;
    set('navigator', { storage: { persisted: async () => false, persist: async () => (calls++, false) } });
    set('window', {});
    const m = await freshPwa();
    assert.equal(await m.requestPersistentStorage(), false);
    assert.equal(calls, 1);
    assert.equal(await m.requestPersistentStorage(), null);
    assert.equal(calls, 1);
    set('navigator', { storage: { persisted: async () => false, persist: async () => true } });
    assert.equal(await (await freshPwa()).requestPersistentStorage(), true);
    set('navigator', { storage: { persisted: async () => false, persist: async () => 'yes' } });
    assert.equal(await (await freshPwa()).requestPersistentStorage(), false, 'only a real true counts');
  });
});

test('pwa.js persistence: rejections and throws never escape', async () => {
  await withGlobals(async (set) => {
    set('window', {});
    set('navigator', { storage: { persisted: async () => { throw new Error('x'); }, persist: async () => true } });
    assert.equal(await (await freshPwa()).requestPersistentStorage(), false);
    set('navigator', { storage: { persisted: () => { throw new Error('sync'); }, persist: async () => true } });
    assert.equal(await (await freshPwa()).requestPersistentStorage(), null);
    set('navigator', { storage: { persisted: async () => false, persist: () => { throw new Error('sync'); } } });
    assert.equal(await (await freshPwa()).requestPersistentStorage(), false);
    set('navigator', { storage: { persist: async () => true } }); // no persisted()
    assert.equal(await (await freshPwa()).requestPersistentStorage(), true);
  });
});

test('pwa.js persistence: no navigator.storage or inside Capacitor → null, nothing asked', async () => {
  await withGlobals(async (set) => {
    set('navigator', {});
    set('window', {});
    assert.equal(await (await freshPwa()).requestPersistentStorage(), null);
    let calls = 0;
    set('navigator', { storage: { persisted: async () => false, persist: async () => (calls++, true) } });
    set('window', { Capacitor: {} });
    assert.equal(await (await freshPwa()).requestPersistentStorage(), null);
    assert.equal(calls, 0);
  });
});

test('pwa.js: isIosBrowserTab (navigator.standalone false) and runsInstalled (app display mode)', async () => {
  await withGlobals(async (set) => {
    set('window', {});
    set('matchMedia', () => ({ matches: false }));
    set('navigator', { standalone: false });
    let m = await freshPwa();
    assert.equal(m.isIosBrowserTab(), true);
    assert.equal(m.runsInstalled(), false);
    set('navigator', { standalone: true });
    m = await freshPwa();
    assert.equal(m.isIosBrowserTab(), false);
    assert.equal(m.runsInstalled(), true, 'iOS Home Screen app');
    set('navigator', {}); // Chrome / Firefox: no standalone property
    m = await freshPwa();
    assert.equal(m.isIosBrowserTab(), false);
    assert.equal(m.runsInstalled(), false);
    set('navigator', { standalone: false });
    set('window', { Capacitor: {} });
    assert.equal((await freshPwa()).isIosBrowserTab(), false, 'never inside Capacitor');
  });
});

test('pwa.js: runsInstalled – app display mode counts, a browser tab in element fullscreen does not', async () => {
  await withGlobals(async (set) => {
    set('window', {});
    set('navigator', {});
    set('matchMedia', () => ({ matches: true }));
    const m = await freshPwa();
    assert.equal(m.runsInstalled(), true);
    set('document', { fullscreenElement: {} });
    assert.equal(m.runsInstalled(), false);
  });
});
