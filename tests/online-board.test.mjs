// The game's leaderboard client (src/services/online-board.js) against the real worker
// (backend/src/worker.js on tools/d1-sqlite.mjs) through a fake fetch: registration, the outbox
// offline / back online / server outage / rate limit / rejection / duplicate, timeouts, deletion.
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
