// The game's leaderboard client (src/services/online-board.js) against the real worker
// (backend/src/worker.js on tools/d1-sqlite.mjs) through a fake fetch: registration, the outbox
// offline / back online / server outage / rate limit / rejection / duplicate, timeouts, deletion,
// a deleted account (401), the outbox cap, the registration limit – and main.js's wiring (source).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createD1 } from '../tools/d1-sqlite.mjs';
import { handle } from '../backend/src/worker.js';
import { ID_KEY, OUTBOX_KEY, createOnlineBoard } from '../src/services/online-board.js';
import { runScore } from '../src/meta/ranking.js';

const SCHEMA = readFileSync(new URL('../backend/schema.sql', import.meta.url), 'utf8');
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
  assert.match(mainFn('creditPendingDeath'), /if \(reward && !reward\.duplicate\) queueOnline\(rec\.summary\)/);
  assert.match(mainFn('bookLostRun'), /queueOnline\(rec\.summary, rec\.at\)/);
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
