// The game's leaderboard client (src/services/online-board.js) against the real worker
// (backend/src/worker.js on tools/d1-sqlite.mjs) through a fake fetch: registration, the outbox
// offline / back online / server outage / rate limit / rejection / duplicate, timeouts, deletion,
// a deleted account (401), the outbox cap, the registration limit – and main.js's wiring (source).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createD1, schemaSql } from '../tools/d1-sqlite.mjs';
import { handle } from '../backend/src/worker.js';
import { ID_KEY, OUTBOX_KEY, REFUSED_KEY, createOnlineBoard } from '../src/services/online-board.js';
import { checkRun, runScore, toRun } from '../src/meta/ranking.js';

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
