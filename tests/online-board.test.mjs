// The game's leaderboard client (src/services/online-board.js) against the real worker
// (backend/src/worker.js on tools/d1-sqlite.mjs) through a fake fetch: registration, the outbox
// offline / back online / server outage / rate limit / rejection / duplicate, timeouts, deletion,
// a deleted account (401), the outbox cap, the registration limit – and main.js's wiring (source).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createD1, schemaSql } from '../tools/d1-sqlite.mjs';
import { handle } from '../backend/src/worker.js';
import { API_KEY, ID_KEY, OUTBOX2_KEY, OUTBOX_KEY, REFUSED_KEY, createOnlineBoard } from '../src/services/online-board.js';
import { abyssScore, checkRun, runScore, toRun, weekPlan } from '../src/meta/ranking.js';

const SCHEMA = schemaSql(); // schema.sql and the migrations, as deployed
const T0 = Date.UTC(2026, 11, 2, 12, 0, 0);

function memBackend() {
  const m = new Map();
  return { map: m, getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
}

/** A network: the worker behind a switch (online / offline / 500 / hang) and a clock both sides share. */
function net() {
  const env = { DB: createD1(SCHEMA), ALLOWED_ORIGINS: '*' };
  const n = { mode: 'online', now: T0, calls: 0, lostAnswer: false };
  n.fetch = async (url, init = {}) => {
    n.calls++;
    if (n.mode === 'offline') throw new TypeError('Failed to fetch');
    if (n.mode === 'down') return new Response(JSON.stringify({ error: 'server' }), { status: 500 });
    if (n.mode === 'hang') return new Promise(() => {});
    const res = await handle(new Request(url, { method: init.method, headers: init.headers, body: init.body }), env, null, { now: n.now });
    if (n.lostAnswer) {
      n.lostAnswer = false;
      throw new TypeError('connection reset'); // the server did it, the answer never arrived
    }
    return res;
  };
  n.env = env;
  return n;
}

let seq = 0;
function run(over = {}) {
  const r = { runId: 'c' + (++seq).toString(36).padStart(6, '0'), version: '2.0.0', endedAt: T0, time: 200, kills: 400, level: 18, miniBossKills: 1, bossKilled: false, extracted: false, zoneIndex: 0, characterId: 'vex', heat: 1, daily: false, day: null, ...over };
  r.score = runScore(r);
  return r;
}

// a generous timeout: the worker runs in-process on SQLite, and under the full parallel test suite a
// registration can take longer than 200 ms – only the hang check below uses a short one
function client(n, backend = memBackend(), extra = {}) {
  return createOnlineBoard({ endpoint: 'https://lb.test', backend, fetchImpl: n.fetch, now: () => n.now, timeoutMs: 5000, ...extra });
}

test('off without an endpoint: nothing is sent, nothing throws', async () => {
  const b = createOnlineBoard({ endpoint: '', backend: memBackend() });
  assert.equal(b.enabled, false);
  assert.equal((await b.top()).error, 'off');
  assert.equal((await b.register('NeoRunner')).error, 'off');
  assert.equal(b.enqueue(run()), 1, 'results still wait in the outbox');
  assert.equal((await b.flush()).error, 'off');
});

test('registration: name check, a lost answer registers the same device again, the key never shows', async () => {
  const n = net();
  const be = memBackend();
  const b = client(n, be);
  assert.deepEqual(await b.checkName('ab'), { available: false, reason: 'short' }, 'the shared rules first – no request');
  assert.equal(n.calls, 0);
  assert.deepEqual(await b.checkName('NeoRunner'), { available: true, reason: null });
  n.lostAnswer = true;
  const lost = await b.register('NeoRunner');
  assert.equal(lost.ok, false);
  assert.equal(lost.error, 'network');
  const again = await b.register('NeoRunner');
  assert.equal(again.ok, true, 'the second try finds the account the first one made');
  assert.equal(again.existing, true);
  const idv = b.identity();
  assert.equal(idv.registered, true);
  assert.equal(idv.name, 'NeoRunner');
  assert.match(idv.code, /^[0-9A-F]{8}$/);
  assert.equal(JSON.stringify(idv).includes(JSON.parse(be.getItem(ID_KEY)).key), false, 'identity() never contains the key');
  // another device cannot take the name
  const other = client(n);
  assert.equal((await other.register('NEORUNNER')).error, 'taken');
  // a fresh client on the same device storage knows the account
  assert.equal(client(n, be).identity().name, 'NeoRunner');
});

test('outbox: offline record, back online, server outage with backoff, rate limit, rejection, duplicate', async () => {
  const n = net();
  const results = [];
  const b = client(n, memBackend(), { onResult: (r) => results.push(r) });
  assert.equal((await b.register('Runner_One')).ok, true);
  // 9 a record made offline
  n.mode = 'offline';
  b.enqueue(run({ kills: 900 }));
  const off = await b.flush();
  assert.equal(off.sent, 0);
  assert.equal(off.pending, 1, 'the run waits');
  assert.equal(off.error, 'network');
  assert.ok(b.nextTryAt() > n.now, 'a backoff before the next try');
  const early = await b.flush();
  assert.equal(early.sent, 0, 'not before the backoff');
  // 10 the connection comes back
  n.mode = 'online';
  n.now += 31000;
  const back = await b.flush();
  assert.equal(back.sent, 1);
  assert.equal(back.pending, 0);
  assert.equal(back.results[0].boards.alltime.rank, 1);
  assert.equal(results.length, 1, 'onResult per sent run (the toast „Neuer Rang …“)');
  // 13 server outage: kept, backoff grows
  n.mode = 'down';
  b.enqueue(run());
  await b.flush();
  const first = b.nextTryAt() - n.now;
  n.now += first + 1;
  await b.flush();
  const second = b.nextTryAt() - n.now;
  assert.ok(second > first, `backoff grows (${first} → ${second} ms)`);
  assert.equal(b.state().pending, 1);
  // rate limit: two runs in a row – the second waits for retryAfter, then goes
  n.mode = 'online';
  n.now += second + 1;
  b.enqueue(run());
  const two = await b.flush();
  assert.equal(two.sent, 1);
  assert.equal(two.error, 'rate');
  assert.equal(two.pending, 1);
  n.now += 21000;
  assert.equal((await b.flush()).sent, 1);
  // 11 a manipulated run is dropped (never passes), the next one still goes
  n.now += 21000;
  const bad = run();
  bad.score += 7;
  b.enqueue(bad);
  b.enqueue(run());
  const mixed = await b.flush();
  assert.equal(mixed.sent, 1, 'a rejected run costs no rate limit: the good one goes right after it');
  assert.equal(mixed.pending, 0, 'the bad one dropped');
  n.now += 21000;
  assert.equal((await b.flush()).pending, 0);
  // 12 the same run twice: one entry
  const same = run({ kills: 50 });
  assert.equal(b.enqueue(same), 1);
  assert.equal(b.enqueue(same), 1, 'the outbox ignores a run it holds');
  n.now += 21000;
  await b.flush();
  n.now += 21000;
  b.enqueue(same);
  const dup = await b.flush();
  assert.equal(dup.results[0].duplicate, true, 'the server answers a repeat without counting it');
  assert.equal(n.env.DB.raw.prepare('SELECT COUNT(*) AS n FROM scores WHERE run_id = ?').get(same.runId).n, 1);
});

test('reads, timeouts, deletion', async () => {
  const n = net();
  const be = memBackend();
  const b = client(n, be);
  await b.register('Leser');
  b.enqueue(run({ kills: 700 }));
  await b.flush();
  const top = await b.top('alltime', 10);
  assert.equal(top.entries[0].name, 'Leser');
  const me = await b.me('alltime');
  assert.equal(me.rank, 1);
  assert.equal(me.total, 1);
  assert.equal((await b.top('nope')).error, 'board');
  n.mode = 'hang';
  assert.equal((await client(n, be, { timeoutMs: 200 }).top()).error, 'timeout', 'a hanging request ends after timeoutMs');
  n.mode = 'online';
  assert.equal((await b.rename('Leser_Zwei')).name, 'Leser_Zwei');
  b.enqueue(run());
  const del = await b.remove();
  assert.equal(del.ok, true);
  assert.equal(be.getItem(ID_KEY), null, 'the device forgets its key');
  assert.equal(be.getItem(OUTBOX_KEY), null, 'and the outbox');
  assert.equal(b.identity().registered, false);
  assert.equal(n.env.DB.raw.prepare('SELECT COUNT(*) AS n FROM players').get().n, 0);
});

// --- 2.0 audit: a deleted account, the outbox cap, the registration limit ----------------------

test('a deleted account (operator, test-data wipe): no retries for 14 days – the registration comes back and the waiting runs go to the new account', async () => {
  const n = net();
  const be = memBackend();
  const b = client(n, be);
  assert.equal((await b.register('Alter_Name')).ok, true);
  b.enqueue(run({ kills: 600 }));
  assert.equal((await b.flush()).sent, 1);
  // backend/README.md „Vor dem Release“: the test players are deleted on the server
  n.env.DB.raw.exec('DELETE FROM best_scores; DELETE FROM scores; DELETE FROM players; DELETE FROM rate_limits;');
  n.now += 21000;
  const record = run({ kills: 900 });
  b.enqueue(record);
  const f = await b.flush();
  assert.equal(f.error, 'auth');
  assert.equal(f.pending, 1, 'the run waits – it is not lost');
  assert.equal(b.nextTryAt(), 0, 'no backoff for it: it goes as soon as there is an account');
  const idn = b.identity();
  assert.equal(idn.registered, false, 'RANGLISTE offers the registration again');
  assert.equal(idn.lost, 'Alter_Name', 'with the old name as the hint');
  assert.equal(idn.name, null);
  assert.equal(client(n, be).identity().lost, 'Alter_Name', 'also after a restart');
  const calls = n.calls;
  n.now += 3600000;
  assert.equal((await b.flush()).error, 'auth');
  assert.equal((await b.me('alltime')).error, 'auth');
  assert.equal(n.calls, calls, 'and nothing is sent meanwhile');
  // registering again (the old name is free again) makes a new account with the same device key
  const again = await b.register('Alter_Name');
  assert.equal(again.ok, true);
  assert.equal(b.identity().registered, true);
  assert.equal(b.identity().lost, null);
  const sent = await b.flush();
  assert.equal(sent.sent, 1, 'the waiting run reaches the new account');
  assert.equal(sent.results[0].runId, record.runId);
  assert.equal((await b.me('alltime')).rank, 1);
});

test('a 401 on the own rank or a rename ends the old account on the device too; an outage does not', async () => {
  const n = net();
  const b = client(n);
  await b.register('Leser_Eins');
  n.env.DB.raw.exec('DELETE FROM players;');
  assert.equal((await b.me('alltime')).error, 'auth');
  assert.equal(b.identity().registered, false);
  const c = client(n);
  await c.register('Leser_Zwei');
  n.env.DB.raw.exec('DELETE FROM players;');
  assert.equal((await c.rename('Leser_Drei')).error, 'auth');
  assert.equal(c.identity().registered, false);
  assert.equal(c.identity().lost, 'Leser_Zwei');
  const d = client(n);
  await d.register('Leser_Vier');
  n.mode = 'down';
  assert.equal((await d.me('alltime')).error, 'server');
  assert.equal(d.identity().registered, true);
});

test('outbox cap: over 50 runs the weakest goes – never the best run nor the best daily of today or yesterday', () => {
  const n = net();
  const be = memBackend();
  const b = client(n, be);
  const runs = [];
  for (let i = 0; i < 60; i++) {
    // run 4 is the record, run 7 a weak daily of today, the rest rises slowly
    const r = i === 4 ? run({ kills: 5000, time: 600 }) : i === 7 ? run({ kills: 30, daily: true, day: '2026-12-02', heat: 0 }) : run({ kills: 100 + i });
    runs.push(r);
    b.enqueue(r);
  }
  const ids = JSON.parse(be.getItem(OUTBOX_KEY)).map((e) => e.run.runId);
  assert.equal(ids.length, 50);
  assert.ok(ids.includes(runs[4].runId), 'the record survives (before: the oldest went, record or not)');
  assert.ok(ids.includes(runs[7].runId), "today's daily survives although it scored least");
  const gone = runs.filter((r) => !ids.includes(r.runId)).map((r) => runs.indexOf(r));
  assert.deepEqual(gone, [0, 1, 2, 3, 5, 6, 8, 9, 10, 11], 'the ten weakest others went');
  assert.deepEqual(ids, runs.filter((r, i) => !gone.includes(i)).map((r) => r.runId), 'the order stays: oldest first');
});

test('outbox: a run older than 14 days goes, also without an account – a kept best that can never count blocks nothing', async () => {
  const n = net();
  const be = memBackend();
  const b = client(n, be);
  b.enqueue(run({ kills: 5000, time: 600, endedAt: T0 - 15 * 86400000 }));
  b.enqueue(run({ kills: 100 }));
  assert.equal(b.state().pending, 1, 'the stale record went when the next run came');
  b.enqueue(run({ kills: 120, endedAt: T0 - 13 * 86400000 }));
  n.now += 2 * 86400000;
  const f = await b.flush();
  assert.equal(f.error, 'auth', 'no account yet');
  assert.equal(f.pending, 1, 'at the next start it is gone too');
  assert.equal(JSON.parse(be.getItem(OUTBOX_KEY)).length, 1, 'also on the device');
});

// --- 2.0.1 review --------------------------------------------------------------------------------

const until = async (f) => {
  for (let i = 0; i < 2000 && !f(); i++) await new Promise((r) => setTimeout(r, 1));
  assert.ok(f(), 'the held request arrived');
};

test('outbox: the run that was sent goes by identity – a run trimmed away while its POST was out never takes an unsent one along', async () => {
  const n = net();
  const be = memBackend();
  let release = null;
  let held = false;
  const fetchImpl = async (url, init) => {
    if (!held && String(url).endsWith('/v1/scores')) {
      held = true;
      await new Promise((r) => (release = r));
    }
    return n.fetch(url, init);
  };
  const b = createOnlineBoard({ endpoint: 'https://lb.test', backend: be, fetchImpl, now: () => n.now, timeoutMs: 5000 });
  assert.equal((await b.register('Voll_Postfach')).ok, true);
  const weakest = run({ kills: 1 });
  const record = run({ kills: 5000, time: 600 });
  b.enqueue(weakest);
  b.enqueue(record);
  for (let i = 0; i < 48; i++) b.enqueue(run({ kills: 100 + i }));
  const flushing = b.flush(); // the weakest goes out first (oldest first) …
  await until(() => release);
  b.enqueue(run({ kills: 200 })); // … and a 51st run pushes it out of the full outbox meanwhile
  release();
  const f = await flushing;
  assert.equal(f.sent, 1, 'the weakest reached the server (the next one waits for the 20 s limit)');
  const ids = JSON.parse(be.getItem(OUTBOX_KEY)).map((e) => e.run.runId);
  assert.ok(ids.includes(record.runId), 'the record still waits (before, shift() dropped it unsent)');
  assert.ok(!ids.includes(weakest.runId));
  assert.equal(ids.length, 50);
});

test('a late 401 for an account registered anew ends nothing; a bare 401 (a captive portal) is no lost account', async () => {
  const n = net();
  const be = memBackend();
  let hold = false;
  let release = null;
  const fetchImpl = async (url, init) => {
    const res = await n.fetch(url, init);
    if (hold && String(url).endsWith('/v1/scores')) {
      hold = false;
      await new Promise((r) => (release = r)); // answered by the server already, held on the way back
    }
    return res;
  };
  const b = createOnlineBoard({ endpoint: 'https://lb.test', backend: be, fetchImpl, now: () => n.now, timeoutMs: 5000 });
  assert.equal((await b.register('Spaet_Dran')).ok, true);
  n.env.DB.raw.exec('DELETE FROM players;'); // the server forgets the account
  b.enqueue(run());
  hold = true;
  const flushing = b.flush(); // its POST gets the 401 for the old account – late
  await until(() => release);
  assert.equal((await b.me('alltime')).error, 'auth', 'a 401 of its own …');
  assert.equal(b.identity().registered, false, '… ends the old account');
  assert.equal((await b.register('Spaet_Dran')).ok, true, 'registered anew (one tap: the old name is suggested)');
  const fresh = b.identity().playerId;
  release();
  const f = await flushing;
  assert.equal(f.error, 'auth');
  assert.equal(b.identity().playerId, fresh, 'the late 401 was for the old account: the new one stays (before, it was wiped)');
  n.now += 21000;
  assert.equal((await b.flush()).sent, 1, 'the waiting run goes to the new account');
  // a captive portal (hotel, train) answers with its own 401 page, not the worker's { error: 'auth' }
  const portal = createOnlineBoard({ endpoint: 'https://lb.test', backend: be, fetchImpl: async () => new Response('<html>Anmelden</html>', { status: 401 }), now: () => n.now });
  assert.equal((await portal.me('alltime')).error, 'http');
  portal.enqueue(run());
  assert.equal((await portal.flush()).error, 'http');
  assert.equal(portal.state().pending, 1, 'the run waits like in an outage');
  assert.equal(portal.identity().registered, true, 'the device keeps its account');
  assert.equal(portal.identity().playerId, fresh);
});

/** The source of a top-level function of src/main.js (main.js runs in a browser only). */
function mainFn(name) {
  const src = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  const at = src.indexOf(`\nfunction ${name}(`);
  assert.ok(at >= 0, `main.js: function ${name}`);
  return src.slice(at, src.indexOf('\n}\n', at) + 2);
}

test('main.js: credited-at-start runs reach the outbox, no toast over a run, no stale daily tab, a lost account shows the registration', () => {
  // the app died during the revive video / a snapshot that cannot go on: credited at the next start,
  // before initOnline made the board – held in lbWaiting, enqueued once the board exists
  // 2.0.1 review: with the build and the end time of their own record – a run of an older build no
  // longer passes the server's MIN_VERSION as this build's, a pending death no longer escapes the 14 days
  assert.match(mainFn('creditPendingDeath'), /if \(reward && !reward\.duplicate && typeof rec\.version === 'string'\) queueOnline\(rec\.summary, rec\.at, rec\.version\);/);
  assert.match(mainFn('persistPendingDeath'), /JSON\.stringify\(\{ summary, version: CONFIG\.version, at: Date\.now\(\) \}\)/);
  assert.match(mainFn('bookLostRun'), /queueOnline\(rec\.summary, rec\.at, typeof rec\.version === 'string' \? rec\.version : '0\.0\.0'\)/);
  assert.match(mainFn('queueOnline'), /if \(typeof version === 'string' && version\) extra\.version = version;\n\s+run = toRun\(summary, extra\);/);
  const summary = { runId: 'old-build-1', time: 200, kills: 400, level: 18, miniBossKills: 1, outcome: 'dead', zoneIndex: 0, characterId: 'vex', heat: 1, seed: 's', daily: false };
  assert.equal(checkRun(toRun(summary, { endedAt: T0, version: '1.1.2' }), { now: T0, minVersion: '2.0.0' }).error, 'version', 'the snapshot of a 1.1.2 test build');
  assert.equal(checkRun(toRun(summary, { endedAt: T0 - 15 * 86400000, version: '2.0.1' }), { now: T0 }).error, 'stale', 'a death credited after 15 days');
  assert.match(mainFn('queueOnline'), /if \(!onlineBoard\) \{\n\s+if \(lbWaiting\.length < 5\) lbWaiting\.push\(run\);/);
  assert.match(mainFn('initOnline'), /for \(const run of lbWaiting\.splice\(0\)\) b\.enqueue\(run\);/);
  // a late answer during a run: the flush waits for the run's end, the toast for the results / menu
  assert.match(mainFn('flushOnline'), /if \(scene === 'run' && world && world\.state !== 'dead' && world\.state !== 'extracted'\) \{\n\s+onlineTimer = setTimer\(flushOnline, 30000\);\n\s+return;/);
  assert.ok(!/ui\.toast/.test(mainFn('onOnlineResult')), 'the rank toast goes through rankToast');
  assert.match(mainFn('rankToast'), /if \(scene === 'run'\) \{/);
  // RANGLISTE after 00:00 UTC: today's daily, not yesterday's
  assert.match(mainFn('openRanking'), /lbView\.board = rankingBoard\(\);/);
  assert.match(mainFn('rankingBoard'), /currentBoard\(lbView\.board, Date\.now\(\)\)/);
  // a 401 anywhere: the registration (with the note and the old name) instead of „Noch kein gewerteter Run“
  for (const fn of ['flushOnline', 'loadRanking', 'refreshRankTile']) assert.match(mainFn(fn), /setOnlineIdentity\(\)/, fn);
  assert.match(mainFn('rankingModel'), /suggestion: idn\.lost \|\| lbSuggestion, lost: !!idn\.lost/);
  // the hub tile asks the server only when its kept rank is old (each answer counts the board)
  assert.match(mainFn('initOnline'), /if \(!restoreRank\(\)\) refreshRankTile\(\);/);
});

test('ranking screen: opening the registration sends nothing – the live check starts with the first edit (privacy policy §8)', () => {
  const src = readFileSync(new URL('../src/ui/screens/ranking.js', import.meta.url), 'utf8');
  const nested = (name) => {
    const at = src.indexOf(`\n  function ${name}(`);
    assert.ok(at >= 0, name);
    return src.slice(at, src.indexOf('\n  }\n', at) + 4);
  };
  assert.ok(!/scheduleCheck|runCheck|onCheckName/.test(nested('render')), 'render() starts no name check');
  assert.match(src, /pristine = null; \/\/ edited: from now on the live check decides\n\s+scheduleCheck\(\);/, 'the first edit does');
  assert.match(nested('confirmable'), /return name === pristine;/, 'the untouched suggestion can be confirmed (the server decides)');
});

test('registration over the limit: the answer carries the real wait', async () => {
  const n = net();
  const fetchImpl = (url, init = {}) => handle(new Request(url, { method: init.method, headers: { ...(init.headers || {}), 'CF-Connecting-IP': '198.51.100.7' }, body: init.body }), n.env, null, { now: n.now });
  const device = () => createOnlineBoard({ endpoint: 'https://lb.test', backend: memBackend(), fetchImpl, now: () => n.now, timeoutMs: 5000 });
  n.now = Date.UTC(2026, 11, 2, 12, 50, 0); // ten minutes before the hour's window ends
  for (let i = 0; i < 5; i++) assert.equal((await device().register('Schule_' + i)).ok, true, 'one school network');
  const sixth = await device().register('Schule_5');
  assert.equal(sixth.ok, false);
  assert.equal(sixth.error, 'rate');
  assert.equal(sixth.retryAfter, 600, 'ten minutes – the screen says so instead of „kurz warten“');
});

test('RANGLISTE: an own rank that could not be read (429, offline) keeps the row last seen or says why – never „Noch kein gewerteter Run“ for a ranked player', async () => {
  // main.js: the row last seen per board (a tab switched back and forth), else the error itself
  const load = mainFn('loadRanking');
  assert.match(load, /lbView\.meBy\[board\] = lbView\.me;/);
  assert.match(load, /lbView\.me = lbView\.meBy\[board\] \|\| \{ name: idn\.name, rank: null, best: null, gapUp: null, total: 0, error: me\.error \};/);
  for (const fn of ['setOnlineIdentity', 'deleteOnlineProfile']) assert.match(mainFn(fn), /lbView\.meBy = \{\};/, fn);
  // the screen (rendered into tests/fake-dom.mjs)
  const { createDocument, installDom } = await import('./fake-dom.mjs');
  const dom = installDom();
  try {
    const doc = createDocument();
    globalThis.document = doc;
    const root = doc.createElement('div');
    doc.body.appendChild(root);
    const { createUI } = await import('../src/ui/ui.js');
    const { CONFIG } = await import('../src/config.js');
    const ui = createUI(root, { config: CONFIG, onSfx: () => {} });
    const handlers = { armMs: 0, onClose() {}, onBoard() {}, onRefresh() {} };
    const model = (me) => ({ view: 'list', board: 'alltime', boards: [{ id: 'alltime', label: 'ALLZEIT' }], loading: false, error: null, entries: [], me, code: 'ABCD1234', pending: 0 });
    ui.showRanking(model({ name: 'Leser', rank: null, best: null, gapUp: null, total: 0, error: 'rate' }), handlers);
    assert.match(root.textContent, /Zu viele Versuche – kurz warten/);
    assert.doesNotMatch(root.textContent, /Noch kein gewerteter Run/);
    ui.showRanking(model({ name: 'Leser', rank: null, best: null, gapUp: null, total: 0 }), handlers);
    assert.match(root.textContent, /Noch kein gewerteter Run/, 'a player without a result still reads it');
    ui.showRanking(model({ name: 'Leser', rank: 37, best: 5000, gapUp: 20, total: 1204 }), handlers);
    assert.match(root.textContent, /Platz 37 von 1\.204/);
  } finally {
    dom.restore();
  }
});

// 2.2 (PLAN-2.2.md E): the app's update prompt is forced only when the leaderboard demands the version
// (src/native/play-core.js) – the board remembers the newest version the server refused (MIN_VERSION).
test('2.2: a run refused for its version leaves that version behind (the newest one); a run of it or a newer one that passes clears it, so does deleting the account', async () => {
  const n = net();
  n.env.MIN_VERSION = '2.2.0';
  const backend = memBackend();
  const b = client(n, backend);
  assert.equal(b.refusedVersion(), null);
  assert.equal((await b.register('Alte_Version')).ok, true);
  b.enqueue(run({ version: '2.1.4' }));
  const first = await b.flush();
  assert.equal(first.pending, 0, 'a refused run goes (it can never pass)');
  assert.equal(b.refusedVersion(), '2.1.4');
  assert.equal(backend.map.get(REFUSED_KEY), '"2.1.4"', 'kept on the device');
  b.enqueue(run({ version: '2.1.3' })); // an older build's run, booked late
  await b.flush();
  assert.equal(b.refusedVersion(), '2.1.4', 'the newest refused version stays');
  assert.equal(client(n, backend).refusedVersion(), '2.1.4', 'the next start knows it');
  // the server lowers MIN_VERSION: a run older than the refused one passes – that says nothing about 2.1.4
  n.env.MIN_VERSION = '2.0.0';
  b.enqueue(run({ version: '2.1.3' }));
  assert.equal((await b.flush()).sent, 1);
  assert.equal(b.refusedVersion(), '2.1.4');
  // a run of the refused version itself (or a newer one) passes: history
  n.now += 21000; // the worker's submit window
  b.enqueue(run({ version: '2.1.4' }));
  assert.equal((await b.flush()).sent, 1);
  assert.equal(b.refusedVersion(), null);
  assert.equal(backend.map.has(REFUSED_KEY), false);
  // refused again, then the account is deleted: without an account the leaderboard demands nothing
  n.env.MIN_VERSION = '2.2.0';
  b.enqueue(run({ version: '2.1.4' }));
  await b.flush();
  assert.equal(b.refusedVersion(), '2.1.4');
  assert.equal((await b.remove()).ok, true);
  assert.equal(b.refusedVersion(), null);
  assert.equal(backend.map.has(REFUSED_KEY), false);
  // a stored value that is no version is ignored
  backend.map.set(REFUSED_KEY, '"latest"');
  assert.equal(client(n, backend).refusedVersion(), null);
});

test('2.2 review: a lost account (the worker\'s 401) clears the refused version like deleting it – without an account it is null whatever the storage holds', async () => {
  const n = net();
  n.env.MIN_VERSION = '2.2.0';
  const backend = memBackend();
  const b = client(n, backend);
  assert.equal((await b.register('Alte_Version')).ok, true);
  b.enqueue(run({ version: '2.1.4' }));
  await b.flush();
  assert.equal(b.refusedVersion(), '2.1.4');
  n.env.DB.raw.exec('DELETE FROM players;'); // the server forgets the account
  b.enqueue(run({ version: '2.2.0' }));
  await b.flush(); // its POST gets the worker's 401
  assert.equal(b.identity().registered, false, 'the account is gone on the device too');
  assert.equal(b.refusedVersion(), null, 'without an account the leaderboard demands no version');
  assert.equal(backend.map.has(REFUSED_KEY), false, 'and the device forgets it');
  // a refusal left in the storage of a device without an account (the account's entry lost): nothing forced
  backend.map.set(REFUSED_KEY, '"2.1.4"');
  assert.equal(client(n, backend).refusedVersion(), null);
  // registered again with the old build: the next refusal counts again
  assert.equal((await b.register('Alte_Version')).ok, true);
  b.enqueue(run({ version: '2.1.4' }));
  await b.flush();
  assert.equal(b.refusedVersion(), '2.1.4');
});

// --- 2.2 C: weekly and relic runs – their own outbox, only to /v2/scores, only once the server says api 2 ---------
// (PLAN-2.2.md §3, risk R1: no old or rolled-back worker may ever list them on ALLZEIT as normal runs)

const TW = Date.UTC(2026, 11, 23, 12, 0, 0); // a Wednesday: this week is 2026-12-21
const WEEK = '2026-12-21';

/** A weekly run as main.js sends it (toRunV2 of a summary that plays the week's plan row). */
function weeklyRun(week = WEEK, over = {}) {
  const p = weekPlan(week);
  const r = { ...run({ version: '2.2.0', endedAt: TW, heat: 0, characterId: p.characterId, zoneIndex: p.zoneIndex }), mode: 'weekly', week, mutators: p.mutators.slice(), relic: null, ...over };
  r.score = runScore(r);
  return r;
}
const relicRun = (relic = 'glass', over = {}) => {
  const r = { ...run({ version: '2.2.0', endedAt: TW }), mode: 'relic', week: null, mutators: null, relic, ...over };
  r.score = runScore(r);
  return r;
};

/**
 * The network of net() with a log of every request path, and `old`: a worker of 2.1 – no /v2 (404) and no api in its
 * answers (the real worker's answers with api taken out).
 */
function net2() {
  const n = net();
  n.now = TW;
  n.paths = [];
  n.bodies = [];
  n.old = false;
  const inner = n.fetch;
  n.fetch = async (url, init = {}) => {
    const path = new URL(url).pathname;
    n.paths.push(path);
    if (init.body) n.bodies.push({ path, body: JSON.parse(init.body) });
    if (n.old && path.startsWith('/v2/')) return new Response(JSON.stringify({ error: 'notFound' }), { status: 404 });
    const res = await inner(url, init);
    if (!n.old) return res;
    const data = await res.json().catch(() => null);
    if (data && typeof data === 'object') delete data.api;
    return new Response(JSON.stringify(data), { status: res.status });
  };
  return n;
}

const storedIds = (be, key) => (be.getItem(key) ? JSON.parse(be.getItem(key)).map((e) => e.run.runId) : []);

test('2.2 C: the keys – voidrunners.lbOutbox unchanged, the new outbox and the api of their own', () => {
  assert.equal(OUTBOX_KEY, 'voidrunners.lbOutbox');
  assert.equal(OUTBOX2_KEY, 'voidrunners.lbOutbox2');
  assert.equal(API_KEY, 'voidrunners.lbApi');
  // an outbox a 2.1 build left behind: the same entries, still sent over v1
  const be = memBackend();
  const old = run({ kills: 333 });
  be.setItem(OUTBOX_KEY, JSON.stringify([{ run: old, tries: 0, nextAt: 0, at: T0 }]));
  const b = client(net2(), be);
  assert.equal(b.state().pending, 1);
  assert.deepEqual(storedIds(be, OUTBOX_KEY), [old.runId]);
  assert.equal(b.api(), 1, 'api 1 until the server says otherwise');
  // a run with a v2 marker in the v1 outbox (a storage no build of ours writes): it moves to the v2 one, never over v1
  const be2 = memBackend();
  const odd = weeklyRun();
  be2.setItem(OUTBOX_KEY, JSON.stringify([{ run: old, tries: 0, nextAt: 0, at: T0 }, { run: odd, tries: 0, nextAt: 0, at: T0 }]));
  const c = client(net2(), be2);
  assert.deepEqual([c.state().pending, c.state().pending2], [2, 1]);
  c.enqueue(run());
  assert.deepEqual(storedIds(be2, OUTBOX_KEY).includes(odd.runId), false);
  assert.deepEqual(storedIds(be2, OUTBOX2_KEY), [odd.runId]);
});

test('2.2 C: api 1 – weekly and relic runs wait in their own outbox and nothing goes to /v2; once the server says api 2 they go there, with their markers', async () => {
  const n = net2();
  const be = memBackend();
  const results = [];
  const b = client(n, be, { onResult: (r) => results.push(r) });
  assert.equal((await b.register('Wochen_Spieler')).ok, true);
  const w = weeklyRun(WEEK, { kills: 800 });
  const rl = relicRun('glass');
  assert.equal(b.enqueue(w), 1);
  assert.equal(b.enqueue(rl), 2);
  assert.deepEqual(storedIds(be, OUTBOX2_KEY), [w.runId, rl.runId]);
  assert.deepEqual(storedIds(be, OUTBOX_KEY), [], 'never in the v1 outbox');
  n.old = true; // review L7: the flush asks the top list itself – a 2.1 worker's answer has no api, so they wait
  const f = await b.flush();
  assert.deepEqual([f.sent, f.pending, f.error], [0, 2, null]);
  assert.ok(!n.paths.some((p) => p.includes('scores')), 'api 1: nothing sent at all');
  assert.equal(b.nextTryAt(), 0, 'no timer: they wait for an answer, not a time');
  n.old = false;
  // the list of the week (any answer of top, me or scores) says api 2
  const top = await b.top('weekly-' + WEEK);
  assert.equal(top.error, undefined);
  assert.equal(b.api(), 2);
  assert.equal(be.getItem(API_KEY), '2', 'kept for the next start');
  assert.equal(client(n, be).api(), 2);
  const g = await b.flush();
  assert.deepEqual([g.sent, g.error], [1, 'rate'], 'the first goes, the second waits for the server’s 20 s');
  assert.deepEqual(n.paths.filter((p) => p.includes('scores')), ['/v2/scores', '/v2/scores']);
  assert.deepEqual(n.bodies.find((x) => x.path === '/v2/scores').body, { run: w }, 'the run with its markers');
  assert.deepEqual(g.results[0].boards['weekly-' + WEEK].rank, 1);
  assert.equal(g.results[0].mode, 'weekly');
  assert.ok(b.nextTryAt() > n.now, 'a 429 waits for retryAfter');
  n.now += 21000;
  const h = await b.flush();
  assert.deepEqual([h.sent, h.pending, h.results[0].mode, Object.keys(h.results[0].boards)], [1, 0, 'relic', ['alltime']]);
  assert.equal(results.length, 2, 'onResult for each');
  assert.equal(be.getItem(OUTBOX2_KEY), null);
  const all = await b.top('alltime');
  assert.deepEqual(all.entries.map((e) => [e.name, e.relic]), [['Wochen_Spieler', 'glass']], 'the relic in the row; no weekly run on ALLZEIT');
  assert.equal(all.plan, null);
  const wk = await b.top('weekly-' + WEEK);
  assert.deepEqual(wk.plan.mutators, weekPlan(WEEK).mutators, 'the week’s plan row as the server has it');
  assert.equal(wk.entries[0].relic, null);
  assert.equal(n.env.DB.raw.prepare("SELECT COUNT(*) AS n FROM best_scores WHERE board = 'alltime'").get().n, 1, 'only the relic run on ALLZEIT');
});

test('2.2 C: an old worker (404 on /v2): api goes to 1, the run stays and never goes over v1, the v1 outbox keeps running', async () => {
  const n = net2();
  const be = memBackend();
  const b = client(n, be);
  assert.equal((await b.register('Alter_Server')).ok, true);
  await b.top(); // the 2.2 worker: api 2
  assert.equal(b.api(), 2);
  n.old = true; // rolled back to 2.1
  const w = weeklyRun();
  b.enqueue(w);
  const f = await b.flush();
  assert.deepEqual([f.sent, f.pending], [0, 1]);
  assert.equal(b.api(), 1, 'a 404 on /v2: the worker does not know it');
  assert.equal(be.getItem(API_KEY), null);
  assert.deepEqual(storedIds(be, OUTBOX2_KEY), [w.runId], 'the run stays');
  assert.equal(b.nextTryAt(), 0, 'and waits for an answer with api 2, not for a time');
  // the v1 outbox keeps running; its answer has no api, so /v2 is not asked again
  n.now += 21000;
  const v1 = run({ endedAt: n.now });
  b.enqueue(v1);
  const g = await b.flush();
  assert.deepEqual([g.sent, g.pending], [1, 1]);
  assert.deepEqual(n.paths.filter((p) => p.includes('scores')), ['/v2/scores', '/v1/scores'], 'one try at /v2, never again while api is 1');
  for (const x of n.bodies) if (x.path === '/v1/scores') assert.notEqual(x.body.run.runId, w.runId, 'the weekly run never over v1');
  assert.equal(n.env.DB.raw.prepare('SELECT COUNT(*) AS n FROM scores WHERE run_id = ?').get(w.runId).n, 0);
  // the 2.2 worker again: its answer says api 2, the next flush sends the run
  n.old = false;
  await b.me('alltime');
  assert.equal(b.api(), 2);
  n.now += 21000;
  const h = await b.flush();
  assert.deepEqual([h.sent, h.pending], [1, 0]);
  assert.deepEqual(Object.keys(h.results[0].boards), ['weekly-' + WEEK]);
});

test('2.2 C review L7: only weekly or relic runs after the update – the flush asks the public top list itself (at most every 15 minutes) and sends them as soon as the server says api 2', async () => {
  const n = net2();
  n.old = true; // before the server update: a 2.1 worker – its answers have no api
  const be = memBackend();
  const b = client(n, be);
  assert.equal((await b.register('Nur_Relikte')).ok, true);
  const probes = () => n.paths.filter((p) => p === '/v1/leaderboard/top').length;
  // nothing waiting for /v2: no question
  n.now += 21000;
  b.enqueue(run({ endedAt: n.now }));
  assert.equal((await b.flush()).sent, 1);
  assert.deepEqual([probes(), b.api()], [0, 1], 'a normal run only: never asked');
  // a relic run: asked once, the answer has no api – the run waits
  const rl = relicRun('glass');
  b.enqueue(rl);
  const f = await b.flush();
  assert.deepEqual([f.sent, f.pending, b.api(), probes()], [0, 1, 1, 1]);
  n.now += 60000;
  await b.flush();
  assert.equal(probes(), 1, 'a minute later: not again');
  n.now += 15 * 60000;
  await b.flush();
  assert.equal(probes(), 2, 'after 15 minutes: again');
  assert.ok(!n.paths.some((p) => p.startsWith('/v2/')), 'never /v2 while the answer says nothing');
  // the update is live: the next flush learns it and sends the run in the same go
  n.old = false;
  n.now += 15 * 60000;
  const g = await b.flush();
  assert.deepEqual([g.sent, g.pending, b.api(), probes()], [1, 0, 2, 3]);
  assert.deepEqual(n.paths.filter((p) => p.startsWith('/v2/')), ['/v2/scores']);
  assert.deepEqual(Object.keys(g.results[0].boards), ['alltime']);
  // api 2 known (and kept): never asked again
  n.now += 21000;
  b.enqueue(relicRun('solo'));
  assert.equal((await b.flush()).sent, 1);
  assert.equal(probes(), 3);
  // without an account nothing is asked
  const lone = client(net2(), memBackend());
  lone.enqueue(relicRun('glass'));
  const l = await lone.flush();
  assert.equal(l.error, 'auth');
});

test('2.2 C: the v2 outbox – 401, 422, 429 as in v1; over 50 runs never the best relic run nor the best weekly run of this and last week; remove() empties both', async () => {
  const n = net2();
  const be = memBackend();
  const b = client(n, be);
  assert.equal((await b.register('Viele_Runs')).ok, true);
  await b.top();
  // 422: dropped (it can never pass), the next one still goes; 'version' leaves the update prompt like v1
  n.env.MIN_VERSION = '2.2.0';
  const bad = weeklyRun(WEEK, { heat: 2 });
  bad.score = runScore(bad);
  const tooOld = relicRun('glass', { version: '2.1.9' });
  const good = relicRun('solo');
  b.enqueue(bad);
  b.enqueue(tooOld);
  const e = await b.flush();
  assert.deepEqual([e.sent, e.pending, e.error], [0, 0, 'version'], '„week“ and „version“ dropped');
  assert.equal(b.refusedVersion(), '2.1.9', 'a refused version from /v2 counts like one from /v1');
  b.enqueue(bad);
  b.enqueue(good);
  const f = await b.flush();
  assert.deepEqual([f.sent, f.pending], [1, 0], 'a rejected run costs no rate limit: the good one goes right after it');
  assert.equal(b.refusedVersion(), null, 'a newer version passed: history, as in v1');
  // 401: the account is gone – the run waits for the next one, no backoff
  n.env.DB.raw.exec('DELETE FROM score_extra; DELETE FROM best_scores; DELETE FROM scores; DELETE FROM players;');
  n.now += 21000;
  const waits = relicRun('rush', { time: 250, bossKilled: true, extracted: true, miniBossKills: 2, kills: 2000 });
  waits.score = runScore(waits);
  b.enqueue(waits);
  const g = await b.flush();
  assert.deepEqual([g.error, g.pending, b.identity().registered, b.nextTryAt()], ['auth', 1, false, 0]);
  assert.equal((await b.register('Viele_Runs')).ok, true);
  const h = await b.flush();
  assert.deepEqual([h.sent, h.results[0].runId, h.results[0].flagged], [1, waits.runId, false]);
  // the cap: 60 runs – the record relic run and the best weekly run of this and of last week stay
  const be3 = memBackend();
  const c = client(n, be3);
  const runs = [];
  for (let i = 0; i < 60; i++) {
    // run 3 the record, 5 a weak weekly run of this week, 8 of last week, 9 of the week before last; the rest rises
    const r = i === 3 ? relicRun('glass', { kills: 9000, time: 600 }) : i === 5 ? weeklyRun(WEEK, { kills: 10 }) : i === 8 ? weeklyRun('2026-12-14', { kills: 5 }) : i === 9 ? weeklyRun('2026-12-07', { kills: 6 }) : relicRun('glass', { kills: 100 + i });
    runs.push(r);
    c.enqueue(r);
  }
  const ids = storedIds(be3, OUTBOX2_KEY);
  assert.equal(ids.length, 50);
  assert.equal(c.state().pending2, 50);
  for (const i of [3, 5, 8]) assert.ok(ids.includes(runs[i].runId), `run ${i} stays`);
  assert.ok(!ids.includes(runs[9].runId), 'a weak run of the week before last goes (the server takes it no more)');
  assert.deepEqual(ids, runs.filter((r) => ids.includes(r.runId)).map((r) => r.runId), 'the order stays: oldest first');
  assert.deepEqual(storedIds(be3, OUTBOX_KEY), [], 'the v1 outbox is not touched');
  // remove(): both outboxes go with the account
  c.enqueue(run());
  assert.equal(c.state().pending, 51);
  assert.equal((await c.remove()).ok, true);
  assert.deepEqual([be3.getItem(OUTBOX_KEY), be3.getItem(OUTBOX2_KEY), c.state().pending], [null, null, 0]);
  b.enqueue(weeklyRun());
  assert.equal((await b.remove()).ok, true);
  assert.deepEqual([be.getItem(OUTBOX_KEY), be.getItem(OUTBOX2_KEY), b.state().pending], [null, null, 0]);
});

// --- 2.2 A: abyss runs – the v2 outbox, the board 'abyss' --------------------------------------------------------

/** An honest abyss run as main.js sends it (ranking.js toRunV2 of an abyss summary): depth d, a minute into it. */
const abyssRun = (depth = 3, over = {}) => {
  const time = 120 * (depth - 1) + 60;
  const r = { ...run({ version: '2.2.0', endedAt: TW, time, kills: 300 * depth, level: 10 + 3 * depth, miniBossKills: 0, bossKilled: depth > 5, zoneIndex: 3, heat: 0 }), mode: 'abyss', week: null, mutators: null, relic: null, depth, ...over };
  r.score = abyssScore(r);
  return r;
};

test('2.2 A: an abyss run waits in the v2 outbox until the server says api 2, then goes to /v2 and onto the board „abyss“ – never ALLZEIT; top and me read that board', async () => {
  const n = net2();
  const be = memBackend();
  const b = client(n, be);
  assert.equal((await b.register('Taucher_Eins')).ok, true);
  const a = abyssRun(7, { bossKilled: true, miniBossKills: 4 });
  b.enqueue(a);
  assert.deepEqual([storedIds(be, OUTBOX2_KEY), storedIds(be, OUTBOX_KEY)], [[a.runId], []], 'never in the v1 outbox');
  n.old = true; // a 2.1 worker: no api in its answers – the run waits
  const f = await b.flush();
  assert.deepEqual([f.sent, f.pending], [0, 1]);
  assert.ok(!n.paths.some((p) => p.includes('scores')), 'api 1: nothing sent');
  n.old = false;
  await b.top('abyss');
  assert.equal(b.api(), 2);
  const g = await b.flush();
  assert.deepEqual([g.sent, g.pending, g.results[0].mode, Object.keys(g.results[0].boards)], [1, 0, 'abyss', ['abyss']]);
  assert.deepEqual(n.bodies.filter((x) => x.path.includes('scores')).map((x) => x.path), ['/v2/scores']);
  const top = await b.top('abyss');
  assert.deepEqual(top.entries.map((e) => [e.name, e.score, e.zoneIndex, e.relic]), [['Taucher_Eins', a.score, 3, null]]);
  assert.equal(top.plan, null);
  const me = await b.me('abyss');
  assert.deepEqual([me.rank, me.best, me.total], [1, a.score, 1]);
  assert.deepEqual((await b.top('alltime')).entries, [], 'no abyss run on ALLZEIT');
});

test('2.2 A: over 50 runs in the v2 outbox the best abyss run stays apart from the best relic run – neither costs the other its place', async () => {
  const n = net2();
  // 59 deep abyss runs and one relic run: its points (30.300) lie below every abyss value – the old rule kept one best
  // run of both kinds together and dropped the relic record first
  const be = memBackend();
  const c = client(n, be);
  const runs = [];
  for (let i = 0; i < 60; i++) {
    const r = i === 4 ? relicRun('glass', { kills: 9000, time: 600 }) : abyssRun(4 + (i % 4), { kills: 1000 + i });
    runs.push(r);
    c.enqueue(r);
  }
  let ids = storedIds(be, OUTBOX2_KEY);
  assert.equal(ids.length, 50);
  assert.ok(ids.includes(runs[4].runId), 'the relic record stays');
  const deepest = runs.filter((r) => r.mode === 'abyss').reduce((a, r) => (r.score > a.score ? r : a));
  assert.ok(ids.includes(deepest.runId), 'and the deepest abyss run');
  // the other way round: 59 strong relic runs and one shallow abyss run (depth 1: 10.060) below all of them
  const be2 = memBackend();
  const d = client(n, be2);
  const more = [];
  for (let i = 0; i < 60; i++) {
    const r = i === 7 ? abyssRun(1) : relicRun('glass', { kills: 5000 + i });
    more.push(r);
    d.enqueue(r);
  }
  ids = storedIds(be2, OUTBOX2_KEY);
  assert.equal(ids.length, 50);
  assert.ok(more[7].score < Math.min(...more.filter((r) => r.mode === 'relic').map((r) => r.score)), 'the abyss run is the weakest value');
  assert.ok(ids.includes(more[7].runId), 'the only abyss run stays – the record of its board');
  assert.ok(ids.includes(more[59].runId), 'and the best relic run');
  assert.deepEqual(ids, more.filter((r) => ids.includes(r.runId)).map((r) => r.runId), 'the order stays: oldest first');
});
