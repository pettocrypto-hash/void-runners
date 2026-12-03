// Global leaderboard backend (backend/src/worker.js) against a real SQLite (tools/d1-sqlite.mjs –
// D1 is SQLite): the server-side scenarios of the leaderboard brief (PLAN-LEADERBOARD.md §7),
// auth, rate limits, rename, deletion, bans, daily boards, CORS – and (2.0.1 audit) the free D1
// quota: ranks from rank_buckets, the list snapshot, and the day of looping clients on a big board.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash, randomBytes } from 'node:crypto';
import { createD1, schemaSql } from '../tools/d1-sqlite.mjs';
import { BUDGETS, SQL, handle, netOf } from '../backend/src/worker.js';
import { dayOf, runScore } from '../src/meta/ranking.js';

const SCHEMA = schemaSql(); // schema.sql and the migrations, as deployed
const T0 = Date.UTC(2026, 11, 2, 12, 0, 0);
const BASE = 'https://lb.test';
// the D1 free plan per day, for every player together (Cloudflare's pricing page)
const FREE = { read: 5000000, written: 100000 };

/** opts.meter: every statement is counted – h.cost() → { read, written, statements } since h.resetCost(). */
function setup(opts = {}) {
  const log = [];
  const env = { ALLOWED_ORIGINS: 'https://game.test,https://localhost' };
  env.DB = createD1(SCHEMA, ':memory:', opts.meter ? { onStatement: (s) => log.push({ ...s, read: rowsRead(env.DB.raw, s) }) } : {});
  let now = T0;
  let ip = 0;
  async function call(method, path, { body, key, origin, from, db } = {}) {
    const headers = { 'CF-Connecting-IP': from || `10.0.0.${(ip++ % 200) + 1}` };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (key) headers.Authorization = 'Bearer ' + key;
    if (origin) headers.Origin = origin;
    // db: another isolate on the same database (its own memory: the worker keys it by the binding)
    const res = await handle(new Request(BASE + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }), db ? { ...env, DB: db } : env, null, { now });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null, headers: res.headers };
  }
  return {
    env,
    call,
    log,
    resetCost() {
      log.length = 0;
    },
    cost() {
      return { read: log.reduce((a, s) => a + s.read, 0), written: log.reduce((a, s) => a + s.written, 0), statements: log.length };
    },
    isolate: () => ({ ...env.DB }),
    tick(s) {
      now += s * 1000;
    },
    get now() {
      return now;
    },
  };
}

/**
 * The rows D1 bills as read for one statement of the worker (SQL): its own rows, its index probes and
 * its triggers' lookups – derived from the statement and the data, because SQLite does not show them
 * from outside. Generous where it guesses (an index entry and its row count twice). An unknown
 * statement fails the test: a new query needs its cost here first.
 */
function rowsRead(raw, s) {
  const p = s.params;
  const lists = () => raw.prepare('SELECT COUNT(*) AS n FROM list_cache').get().n;
  switch (s.sql) {
    case SQL.nameTaken:
    case SQL.dup:
    case SQL.total:
    case SQL.listGet:
    case SQL.listNew:
    case SQL.listGen:
    case SQL.listPut:
    case SQL.allow:
      return 2;
    case SQL.counts:
      return 4; // two buckets by their key
    case SQL.byKey:
    case SQL.auth:
    case SQL.best:
      return 2;
    case SQL.register:
      return 4; // three unique checks and the row
    case SQL.insertScore:
      return 3; // the unique check, the player (foreign key), the row
    case SQL.rename:
      return 4 + lists(); // the row, the name's index, the trigger's snapshots
    case SQL.upsertBest:
      return 12; // the conflict, the player, the trigger: three ranges (old and new) and the snapshot
    case SQL.rank: {
      const [board, , , , , b4, b3, b2, b1] = p;
      const ranges = raw
        .prepare(
          'SELECT (SELECT COUNT(*) FROM rank_buckets WHERE board = ?1 AND w = 10000 AND b > ?2) + ' +
            '(SELECT COUNT(*) FROM rank_buckets WHERE board = ?1 AND w = 1000 AND b > ?3 AND b < (?2 + 1) * 10) + ' +
            '(SELECT COUNT(*) FROM rank_buckets WHERE board = ?1 AND w = 100 AND b > ?4 AND b < (?3 + 1) * 10) + ' +
            '(SELECT COUNT(*) FROM rank_buckets WHERE board = ?1 AND w = 10 AND b > ?5 AND b < (?4 + 1) * 10) AS n',
        )
        .get(board, b4, b3, b2, b1).n;
      const r = s.rows[0] || { near: 0, ties: 0 };
      return ranges + r.near + r.ties + 12; // the ranges, the entries counted, the ends of each range, here, up, total
    }
    case SQL.top:
      return 4 * s.rows.length + 2; // index entry, row, the player's index entry and row
    case SQL.deleteBest:
    case SQL.deleteScores:
    case SQL.deleteCounters:
    case SQL.deletePlayer:
      return 2 + 3 * s.changed; // index entry and row of each, the triggers' lookups
    case SQL.sweep:
      return 1 + s.changed + raw.prepare('SELECT COUNT(*) AS n FROM rate_limits').get().n; // a full scan
    case SQL.sweepLists:
      return 1 + s.changed + lists();
    default:
      throw new Error('rowsRead: no cost for ' + s.sql);
  }
}

const newKey = () => randomBytes(32).toString('base64url');

let runSeq = 0;
function run(over = {}) {
  const r = {
    runId: 'r' + (++runSeq).toString(36).padStart(6, '0'),
    version: '2.0.0',
    endedAt: T0,
    time: 200,
    kills: 400,
    level: 18,
    miniBossKills: 1,
    bossKilled: false,
    extracted: false,
    zoneIndex: 1,
    characterId: 'vex',
    heat: 2,
    daily: false,
    day: null,
    ...over,
  };
  r.score = over.score !== undefined ? over.score : runScore(r);
  return r;
}

async function register(h, name, key = newKey(), from) {
  const r = await h.call('POST', '/v1/players', { body: { key, name }, from });
  return { ...r, key };
}

test('names: free, taken, case-insensitive, invalid; the hint is rate-limited per IP', async () => {
  const h = setup();
  assert.deepEqual((await h.call('GET', '/v1/names/NeoRunner')).body, { available: true, reason: null }, '1 free name');
  const p = await register(h, 'NeoRunner');
  assert.equal(p.status, 201);
  assert.match(p.body.playerId, /^[0-9a-f-]{36}$/);
  assert.deepEqual((await h.call('GET', '/v1/names/NeoRunner')).body, { available: false, reason: 'taken' }, '2 taken');
  assert.deepEqual((await h.call('GET', '/v1/names/neorunner')).body, { available: false, reason: 'taken' }, '3 case');
  assert.equal((await register(h, 'NEORUNNER')).status, 409, '3 case on registration');
  assert.deepEqual((await h.call('GET', '/v1/names/ab')).body, { available: false, reason: 'short' });
  assert.deepEqual((await h.call('GET', '/v1/names/' + encodeURIComponent('Neo Runner'))).body, { available: false, reason: 'chars' });
  assert.deepEqual((await h.call('GET', '/v1/names/Admin')).body, { available: false, reason: 'blocked' });
  assert.equal((await register(h, 'Bad Name')).status, 400);
  const same = '10.9.9.9';
  assert.equal((await h.call('GET', '/v1/names/One', { from: same })).status, 200);
  assert.equal((await h.call('GET', '/v1/names/Two', { from: same })).status, 200);
  const third = await h.call('GET', '/v1/names/Three', { from: same });
  assert.equal(third.status, 429, 'at most 2 name checks per second and IP');
  assert.equal(third.headers.get('Retry-After'), '1');
});

test('registration: two requests for one name at the same time – exactly one wins; the same key again keeps its account', async () => {
  const h = setup();
  const [a, b] = await Promise.all([register(h, 'Zwilling'), register(h, 'zwilling')]);
  const codes = [a.status, b.status].sort();
  assert.deepEqual(codes, [201, 409], '4 simultaneous registration');
  const winner = a.status === 201 ? a : b;
  const again = await h.call('POST', '/v1/players', { body: { key: winner.key, name: 'Anders' } });
  assert.equal(again.status, 200);
  assert.equal(again.body.playerId, winner.body.playerId, 'no second account for the same device');
  assert.equal(again.body.name, 'Zwilling', 'and the name stays');
  assert.equal((await h.call('POST', '/v1/players', { body: { key: 'short', name: 'Ok_Name' } })).status, 400);
});

test('scores: record, lower score, tie, rank outside the top 100, top list order', async () => {
  const h = setup();
  const a = await register(h, 'Alpha');
  const r1 = await h.call('POST', '/v1/scores', { key: a.key, body: { run: run({ kills: 500 }) } });
  assert.equal(r1.status, 200);
  const s1 = r1.body.boards.alltime;
  assert.equal(s1.rank, 1);
  assert.equal(s1.improved, true, '5 new record');
  assert.equal(s1.previous, null);
  h.tick(21);
  const lower = await h.call('POST', '/v1/scores', { key: a.key, body: { run: run({ kills: 100 }) } });
  assert.equal(lower.body.boards.alltime.improved, false, '6 lower score');
  assert.equal(lower.body.boards.alltime.best, s1.best, 'the best stays');
  // tie: the earlier record stands first
  const b = await register(h, 'Bravo');
  h.tick(5);
  const tie = await h.call('POST', '/v1/scores', { key: b.key, body: { run: run({ kills: 500 }) } });
  assert.equal(tie.body.boards.alltime.best, s1.best);
  assert.equal(tie.body.boards.alltime.rank, 2, '7 tie: the earlier record wins');
  assert.equal(tie.body.boards.alltime.gapUp, null, 'no higher score above (equal)');
  // 105 players: the lowest one is outside the top 100
  const keys = [];
  for (let i = 0; i < 103; i++) {
    const p = await register(h, 'P' + String(i).padStart(3, '0'));
    keys.push(p.key);
    await h.call('POST', '/v1/scores', { key: p.key, body: { run: run({ kills: 1000 + i }) } });
  }
  const low = await register(h, 'Tiefflieger');
  const lr = await h.call('POST', '/v1/scores', { key: low.key, body: { run: run({ kills: 1 }) } });
  assert.equal(lr.body.boards.alltime.rank, 106, '8 rank outside the top 100');
  const top = await h.call('GET', '/v1/leaderboard/top?board=alltime&n=500');
  assert.equal(top.body.entries.length, 100, 'never more than 100');
  assert.equal(top.body.entries[0].name, 'P102');
  for (let i = 1; i < top.body.entries.length; i++) assert.ok(top.body.entries[i - 1].score >= top.body.entries[i].score);
  assert.deepEqual(top.body.entries.map((e) => e.rank).slice(0, 3), [1, 2, 3]);
  const me = await h.call('GET', '/v1/leaderboard/me?board=alltime', { key: low.key });
  assert.equal(me.body.rank, 106);
  assert.equal(me.body.total, 106);
  assert.ok(me.body.gapUp > 0, 'gap to the next place up');
  // 14 the list follows a new record
  h.tick(21);
  await h.call('POST', '/v1/scores', { key: low.key, body: { run: run({ kills: 3000, time: 600 }) } }); // plausible: 10 min
  const top2 = await h.call('GET', '/v1/leaderboard/top?board=alltime&n=3');
  assert.equal(top2.body.entries[0].name, 'Tiefflieger', '14 the refreshed list shows the new record');
});

test('scores: a duplicate run is answered, never counted twice; manipulated runs are rejected or kept out of the list', async () => {
  const h = setup();
  const a = await register(h, 'Ehrlich');
  const r = run({ kills: 300 });
  const first = await h.call('POST', '/v1/scores', { key: a.key, body: { run: r } });
  assert.equal(first.body.duplicate, false);
  const again = await h.call('POST', '/v1/scores', { key: a.key, body: { run: r } });
  assert.equal(again.status, 200);
  assert.equal(again.body.duplicate, true, '12 duplicate run');
  assert.equal(h.env.DB.raw.prepare('SELECT COUNT(*) AS n FROM scores').get().n, 1);
  // 11 manipulated: a score that does not match its parts
  h.tick(21);
  const fake = await h.call('POST', '/v1/scores', { key: a.key, body: { run: run({ score: 999999 }) } });
  assert.equal(fake.status, 422);
  assert.equal(fake.body.error, 'score');
  for (const [over, err] of [
    [{ characterId: 'ghost' }, 'character'],
    [{ zoneIndex: 99 }, 'zone'],
    [{ heat: -1 }, 'heat'],
    [{ time: 0 }, 'time'],
    [{ time: 99999 }, 'time'],
    [{ runId: 'X!' }, 'runId'],
    [{ endedAt: T0 - 20 * 86400000 }, 'stale'],
    [{ daily: true, day: '2026-12-02', heat: 3 }, 'daily'],
  ]) {
    const res = await h.call('POST', '/v1/scores', { key: a.key, body: { run: run(over) } });
    assert.equal(res.status, 422, JSON.stringify(over));
    assert.equal(res.body.error, err, JSON.stringify(over));
  }
  // impossible but consistent: stored, flagged, not listed
  const cheat = await register(h, 'Schummler');
  const big = await h.call('POST', '/v1/scores', { key: cheat.key, body: { run: run({ kills: 900000, time: 120 }) } });
  assert.equal(big.status, 200);
  assert.equal(big.body.flagged, true);
  assert.equal(big.body.boards.alltime.rank, null);
  const top = await h.call('GET', '/v1/leaderboard/top');
  assert.deepEqual(top.body.entries.map((e) => e.name), ['Ehrlich'], 'the flagged run stays out of the list');
  assert.equal(h.env.DB.raw.prepare('SELECT flags FROM scores WHERE player_id = ?').get(big.body && cheat.body.playerId).flags > 0, true);
});

test('auth, rate limit, daily board, rename every 30 days, bans, deletion', async () => {
  const h = setup();
  assert.equal((await h.call('POST', '/v1/scores', { body: { run: run() } })).status, 401);
  assert.equal((await h.call('POST', '/v1/scores', { key: newKey(), body: { run: run() } })).status, 401, 'an unknown key');
  const a = await register(h, 'Daily_Fan');
  const day = '2026-12-02';
  const d = await h.call('POST', '/v1/scores', { key: a.key, body: { run: run({ daily: true, day, heat: 0 }) } });
  assert.deepEqual(Object.keys(d.body.boards).sort(), ['alltime', 'daily-' + day]);
  const soon = await h.call('POST', '/v1/scores', { key: a.key, body: { run: run() } });
  assert.equal(soon.status, 429, 'one result per 20 s');
  h.tick(21);
  assert.equal((await h.call('POST', '/v1/scores', { key: a.key, body: { run: run() } })).status, 200);
  const old = await h.call('POST', '/v1/scores', { key: a.key, body: { run: run({ daily: true, day: '2026-11-20', heat: 0 }) } });
  assert.equal(old.status, 429);
  h.tick(21);
  const late = await h.call('POST', '/v1/scores', { key: a.key, body: { run: run({ daily: true, day: '2026-11-25', heat: 0 }) } });
  assert.deepEqual(Object.keys(late.body.boards), ['alltime'], 'an old daily run counts only all-time');
  assert.equal((await h.call('GET', `/v1/leaderboard/top?board=daily-${day}`)).body.entries.length, 1);
  assert.equal((await h.call('GET', '/v1/leaderboard/top?board=weekly')).status, 400);
  // rename
  const r1 = await h.call('PATCH', '/v1/players/me', { key: a.key, body: { name: 'Neuer_Name' } });
  assert.equal(r1.body.name, 'Neuer_Name');
  const r2 = await h.call('PATCH', '/v1/players/me', { key: a.key, body: { name: 'Zu_Frueh' } });
  assert.equal(r2.status, 409);
  assert.equal(r2.body.error, 'tooSoon');
  h.tick(31 * 86400);
  assert.equal((await h.call('PATCH', '/v1/players/me', { key: a.key, body: { name: 'Zu_Frueh' } })).status, 200);
  assert.equal((await h.call('GET', '/v1/players/me', { key: a.key })).body.name, 'Zu_Frueh');
  // ban: hidden from the lists, no more results
  const b = await register(h, 'Gesperrt');
  await h.call('POST', '/v1/scores', { key: b.key, body: { run: run({ kills: 9000, time: 600, endedAt: h.now }) } });
  h.env.DB.raw.prepare('UPDATE players SET banned = 1 WHERE username = ?').run('Gesperrt');
  assert.ok(!(await h.call('GET', '/v1/leaderboard/top')).body.entries.some((e) => e.name === 'Gesperrt'));
  h.tick(21);
  assert.equal((await h.call('POST', '/v1/scores', { key: b.key, body: { run: run({ endedAt: h.now }) } })).status, 403);
  // deletion: account and every result
  const del = await h.call('DELETE', '/v1/players/me', { key: a.key });
  assert.deepEqual(del.body, { deleted: true });
  assert.equal((await h.call('GET', '/v1/players/me', { key: a.key })).status, 401);
  const left = h.env.DB.raw.prepare('SELECT (SELECT COUNT(*) FROM scores WHERE player_id = ?) + (SELECT COUNT(*) FROM best_scores WHERE player_id = ?) AS n').get(a.body.playerId, a.body.playerId);
  assert.equal(left.n, 0);
  assert.equal((await h.call('GET', '/v1/names/Zu_Frueh')).body.available, true, 'the name is free again');
});

test('CORS: only the listed origins; preflight answers', async () => {
  const h = setup();
  const ok = await h.call('GET', '/v1/leaderboard/top', { origin: 'https://game.test' });
  assert.equal(ok.headers.get('Access-Control-Allow-Origin'), 'https://game.test');
  const other = await h.call('GET', '/v1/leaderboard/top', { origin: 'https://evil.test' });
  assert.equal(other.headers.get('Access-Control-Allow-Origin'), null);
  const pre = await h.call('OPTIONS', '/v1/scores', { origin: 'https://localhost' });
  assert.equal(pre.status, 204);
  assert.match(pre.headers.get('Access-Control-Allow-Headers'), /Authorization/);
  assert.equal((await h.call('GET', '/v1/nope')).status, 404);
});

// --- 2.0 audit: names, quotas, deletion, networks --------------------------------------------

test('names: digit and case variants of blocked words are refused by the server too', async () => {
  const h = setup();
  for (const bad of ['Nazi1488', 'SS1488', 'NAZIking', 'VR_Admin', 'Admin1', 'S5_88', 'Waffen_55', 'Heil_S5', 'TechSupport']) {
    assert.deepEqual((await h.call('GET', '/v1/names/' + bad)).body, { available: false, reason: 'blocked' }, bad);
    const r = await register(h, bad);
    assert.equal(r.status, 400, bad);
    assert.equal(r.body.reason, 'blocked', bad);
  }
  assert.equal((await register(h, 'Classic88')).status, 201, 'a birth year stays allowed');
});

test('quotas: an own rank is counted once a minute and up to a daily budget; repeated runs are limited; a refused request costs no row', async () => {
  const h = setup({ meter: true });
  const a = await register(h, 'Viel_Leser');
  const r = run();
  await h.call('POST', '/v1/scores', { key: a.key, body: { run: r } });
  h.tick(5);
  h.resetCost();
  // 2.0.1 review: 20 answers a minute each counted the board – now one count answers the minute
  for (let i = 0; i < 30; i++) assert.equal((await h.call('GET', '/v1/leaderboard/me', { key: a.key })).status, 200, `read ${i + 1}`);
  assert.equal(h.log.filter((s) => s.sql === SQL.rank).length, 1, '30 reads in a minute: one count, the same answer');
  assert.ok(h.log.filter((s) => s.sql === SQL.auth).length <= 1, 'and the account from memory');
  // new bests of others clear this isolate's answers: still at most 20 counted reads a minute
  const others = [];
  for (let i = 0; i < 20; i++) others.push(await register(h, 'Andere_' + i));
  let status = 0;
  for (let i = 0; i < others.length && status !== 429; i++) {
    await h.call('POST', '/v1/scores', { key: others[i].key, body: { run: run({ kills: 500 + i }) } });
    status = (await h.call('GET', '/v1/leaderboard/me', { key: a.key })).status;
  }
  assert.equal(status, 429, 'at most 20 own-rank counts a minute');
  h.resetCost();
  const over = await h.call('GET', '/v1/leaderboard/me', { key: a.key });
  assert.equal(over.status, 429);
  assert.equal(over.body.retryAfter, 55, 'the rest of the minute, not a whole one');
  assert.equal(over.headers.get('Retry-After'), '55');
  assert.deepEqual(h.cost(), { read: 0, written: 0, statements: 0 }, 'a refused request costs no row at all (the window is in memory)');
  // a repeated run: answered without the standings, at most 10 times a minute
  h.tick(60);
  h.resetCost();
  for (let i = 0; i < 10; i++) {
    const again = await h.call('POST', '/v1/scores', { key: a.key, body: { run: r } });
    assert.deepEqual(again.body, { duplicate: true, flagged: false, boards: {} }, `repeat ${i + 1}`);
  }
  assert.equal((await h.call('POST', '/v1/scores', { key: a.key, body: { run: r } })).status, 429, 'at most 10 answers to a repeated run per minute');
  assert.equal(h.cost().written, 0, 'repeats write nothing');
  assert.ok(h.cost().read <= 6, `and read the run once (${h.cost().read} rows)`);
  h.tick(60);
  assert.equal((await h.call('POST', '/v1/scores', { key: a.key, body: { run: r } })).body.duplicate, true, 'the next minute answers again');
  assert.equal(h.env.DB.raw.prepare('SELECT COUNT(*) AS n FROM scores').get().n, 21, 'never a second entry');
  // the daily budget of counted ranks (D1, the same in every isolate): then 429 until the UTC day ends,
  // and the refusal is remembered – the loop reads no row either
  status = 0;
  for (let i = 0; i < BUDGETS.rankDay.n + 5 && status !== 429; i++) {
    h.tick(61);
    status = (await h.call('GET', '/v1/leaderboard/me', { key: a.key })).status;
  }
  assert.equal(status, 429);
  const day = await h.call('GET', '/v1/leaderboard/me', { key: a.key });
  assert.equal(day.body.retryAfter, Math.ceil((Date.UTC(2026, 11, 3) - h.now) / 1000), 'until the end of the UTC day');
  h.tick(61);
  h.resetCost();
  assert.equal((await h.call('GET', '/v1/leaderboard/me', { key: a.key })).status, 429);
  assert.ok(!h.log.some((s) => s.sql === SQL.rank || s.sql === SQL.allow) && h.cost().written === 0, `refused by the remembered budget: ${JSON.stringify(h.cost())}`);
  const counted = h.env.DB.raw.prepare("SELECT count FROM rate_limits WHERE bucket LIKE 'rankDay:' || ? || ':%'").get(a.body.playerId).count;
  assert.equal(counted, BUDGETS.rankDay.n, 'the counter stops at the budget');
});

test('quotas (2.0.1 review): a request one budget refuses counts on no other – a full network writes nothing for its players, a player at their limit spends none of the network’s', async () => {
  const h = setup({ meter: true });
  const raw = h.env.DB.raw;
  const day = Math.floor(h.now / 86400000);
  const expires = (day + 1) * 86400000;
  const netKey = (ip) => createHash('sha256').update('vr-lb|' + netOf(ip)).digest('hex').slice(0, 16);
  const count = (bucket) => (raw.prepare('SELECT count FROM rate_limits WHERE bucket = ?').get(bucket) || { count: 0 }).count;
  const fill = (bucket, n) => raw.prepare('INSERT INTO rate_limits (bucket, count, expires) VALUES (?, ?, ?) ON CONFLICT (bucket) DO UPDATE SET count = excluded.count').run(bucket, n, expires);
  // a dozen keys, each with a best (sent from their own networks) …
  const players = [];
  for (let i = 0; i < 12; i++) {
    const p = await register(h, 'Netz_Spieler_' + i, undefined, '10.40.' + i + '.1');
    assert.equal((await h.call('POST', '/v1/scores', { key: p.key, body: { run: run({ kills: 400 + i }) }, from: '10.40.' + i + '.1' })).status, 200);
    players.push(p);
  }
  // … then one network has used up its daily results and counted ranks: its requests are refused
  // and write no row at all – no player counter grows (before: one row per request, per key up to
  // its own 300 + 150)
  const NET = '10.77.0.1';
  fill('submitNet:' + netKey(NET) + ':' + day, BUDGETS.submitNet.n);
  fill('rankNet:' + netKey(NET) + ':' + day, BUDGETS.rankNet.n);
  h.tick(61);
  h.resetCost();
  for (const p of players) {
    for (let i = 0; i < 3; i++) {
      h.tick(61);
      assert.equal((await h.call('POST', '/v1/scores', { key: p.key, body: { run: run({ kills: 900 + i }) }, from: NET })).status, 429, 'the network’s results are used up');
      assert.equal((await h.call('GET', '/v1/leaderboard/me', { key: p.key, from: NET })).status, 429, 'and its counted ranks');
    }
  }
  assert.equal(h.cost().written, 0, `a refused request writes nothing: ${JSON.stringify(h.cost())}`);
  for (const p of players) {
    assert.equal(count('submitDay:' + p.body.playerId + ':' + day), 1, 'the player’s results: only the one from their own network');
    assert.equal(count('rankDay:' + p.body.playerId + ':' + day), 0, 'and no counted rank');
  }
  // the other way round: a player at their own limit spends none of a shared network's budget
  const own = players[0];
  fill('submitDay:' + own.body.playerId + ':' + day, BUDGETS.submitDay.n);
  fill('rankDay:' + own.body.playerId + ':' + day, BUDGETS.rankDay.n);
  const SHARED = '10.88.0.1';
  h.tick(61);
  h.resetCost();
  assert.equal((await h.call('POST', '/v1/scores', { key: own.key, body: { run: run({ kills: 950 }) }, from: SHARED })).status, 429);
  h.tick(61);
  assert.equal((await h.call('GET', '/v1/leaderboard/me', { key: own.key, from: SHARED })).status, 429);
  assert.equal(h.cost().written, 0, 'refused by the player’s budget: no row written');
  assert.equal(count('submitNet:' + netKey(SHARED) + ':' + day) + count('rankNet:' + netKey(SHARED) + ':' + day), 0, 'the shared network keeps its whole budget');
  // and another player on that network is still served
  h.tick(61);
  assert.equal((await h.call('POST', '/v1/scores', { key: players[1].key, body: { run: run({ kills: 960 }) }, from: SHARED })).status, 200);
  assert.equal(count('submitNet:' + netKey(SHARED) + ':' + day), 1);
});

test('quotas: a run without a new best is answered without counting the board; a new best gets its rank', async () => {
  const h = setup();
  const sql = [];
  const prepare = h.env.DB.prepare;
  h.env.DB.prepare = (q) => (sql.push(q), prepare(q));
  const counts = () => sql.filter((q) => /COUNT\(\*\)/.test(q)).length;
  const others = [];
  for (let i = 0; i < 3; i++) {
    const p = await register(h, 'Vorne_' + i);
    await h.call('POST', '/v1/scores', { key: p.key, body: { run: run({ kills: 2000 + i }) } });
    others.push(p);
  }
  const a = await register(h, 'Hinten');
  const day = '2026-12-02';
  const first = await h.call('POST', '/v1/scores', { key: a.key, body: { run: run({ kills: 900, daily: true, day, heat: 0 }) } });
  assert.equal(first.body.boards.alltime.rank, 4, 'a first result: its rank (the toast „Neuer Rang 4 weltweit“)');
  assert.equal(first.body.boards['daily-' + day].rank, 1);
  h.tick(21);
  sql.length = 0;
  const lower = await h.call('POST', '/v1/scores', { key: a.key, body: { run: run({ kills: 100, daily: true, day, heat: 0 }) } });
  assert.equal(lower.status, 200);
  assert.equal(counts(), 0, 'no count over a board for a run that set no new best');
  assert.deepEqual(lower.body.boards.alltime, { rank: null, best: first.body.boards.alltime.best, improved: false, previous: first.body.boards.alltime.best, gapUp: null });
  assert.equal(lower.body.boards['daily-' + day].improved, false);
  h.tick(21);
  sql.length = 0;
  const better = await h.call('POST', '/v1/scores', { key: a.key, body: { run: run({ kills: 2100 }) } });
  assert.equal(better.body.boards.alltime.rank, 1, 'a new best: counted');
  assert.equal(better.body.boards.alltime.improved, true);
  assert.ok(counts() > 0);
  // a flagged run: stored, no rank
  h.tick(21);
  const flagged = await h.call('POST', '/v1/scores', { key: a.key, body: { run: run({ kills: 900000, time: 120 }) } });
  assert.equal(flagged.body.flagged, true);
  assert.equal(flagged.body.boards.alltime.rank, null);
  assert.equal((await h.call('GET', '/v1/leaderboard/me', { key: others[0].key })).body.rank, 4, 'the others see the new order');
});

test('networks: IPv6 addresses of one /64 share the registration limit; the wait is the rest of the hour', async () => {
  const h = setup();
  h.tick(50 * 60); // 12:50 – ten minutes left in the hour's window
  const net = (i) => `2001:db8:abcd:12::${(i + 1).toString(16)}`;
  for (let i = 0; i < 5; i++) assert.equal((await h.call('POST', '/v1/players', { body: { key: newKey(), name: 'Sechs_' + i }, from: net(i) })).status, 201);
  const sixth = await h.call('POST', '/v1/players', { body: { key: newKey(), name: 'Sechs_5' }, from: '2001:0db8:abcd:0012:ffff:1:2:3' });
  assert.equal(sixth.status, 429, 'another address of the same /64');
  assert.equal(sixth.body.retryAfter, 600, 'ten minutes, not an hour');
  assert.equal((await h.call('POST', '/v1/players', { body: { key: newKey(), name: 'Nachbar' }, from: '2001:db8:abcd:13::1' })).status, 201, 'the next /64 is another line');
  assert.equal(netOf('2001:db8:abcd:12::1'), '2001:db8:abcd:12::/64');
  assert.equal(netOf('2001:0DB8:ABCD:0012:0000:0000:0000:0001'), '2001:db8:abcd:12::/64');
  assert.equal(netOf('::1'), '0:0:0:0::/64');
  assert.equal(netOf('fe80::1:2:3:4'), 'fe80:0:0:0::/64');
  assert.equal(netOf('::ffff:192.0.2.7'), '192.0.2.7', 'IPv4 in IPv6 notation');
  assert.equal(netOf('192.0.2.7'), '192.0.2.7');
  assert.equal(netOf(''), 'local');
});

test('deletion: the player id leaves no rate-limit counter behind; the hourly cron deletes expired ones', async () => {
  const h = setup();
  const a = await register(h, 'Weg_Damit');
  const b = await register(h, 'Bleibt_Da');
  const ra = run();
  await h.call('POST', '/v1/scores', { key: a.key, body: { run: ra } });
  await h.call('POST', '/v1/scores', { key: a.key, body: { run: ra } }); // a repeat: the 'dup' counter
  await h.call('GET', '/v1/leaderboard/me', { key: a.key });
  await h.call('POST', '/v1/scores', { key: b.key, body: { run: run() } });
  const rows = (id) => h.env.DB.raw.prepare("SELECT COUNT(*) AS n FROM rate_limits WHERE bucket LIKE '%' || ? || '%'").get(id).n;
  assert.equal(rows(a.body.playerId), 2, 'submitDay, rankDay (the short windows live in memory: no row)');
  // a counter of the 2.0.0 worker, still in the database when 2.0.1 goes live
  h.env.DB.raw.prepare('INSERT INTO rate_limits (bucket, count, expires) VALUES (?, 1, ?)').run(`me:${a.body.playerId}:${Math.floor(T0 / 60000)}`, T0 + 60000);
  assert.equal((await h.call('DELETE', '/v1/players/me', { key: a.key })).status, 200);
  assert.equal(rows(a.body.playerId), 0, 'nothing with the deleted id');
  assert.equal(rows(b.body.playerId), 1, 'other players keep theirs');
  assert.ok(h.env.DB.raw.prepare('SELECT COUNT(*) AS n FROM rate_limits').get().n > 0);
  // all of them expired a few days later (no request swept them): the hourly cron deletes them
  const worker = (await import('../backend/src/worker.js')).default;
  const waits = [];
  await worker.scheduled({ cron: '17 * * * *', scheduledTime: T0 + 3 * 86400000 }, h.env, { waitUntil: (p) => waits.push(p) });
  await Promise.all(waits);
  assert.equal(h.env.DB.raw.prepare('SELECT COUNT(*) AS n FROM rate_limits').get().n, 0, 'every expired counter is gone');
});

test('lists: from memory, else one snapshot row in any isolate; a new record, a rename, a deletion or a ban by hand shows at once', async () => {
  const h = setup({ meter: true });
  const names = async (db) => (await h.call('GET', '/v1/leaderboard/top', { db })).body.entries.map((e) => e.name);
  const a = await register(h, 'Erste');
  await h.call('POST', '/v1/scores', { key: a.key, body: { run: run({ kills: 500 }) } });
  h.resetCost();
  assert.equal((await h.call('GET', '/v1/leaderboard/top', { from: '10.7.7.7' })).body.entries.length, 1);
  assert.equal(h.log.filter((s) => s.sql === SQL.top).length, 1, 'the first list reads the board once');
  h.resetCost();
  for (let i = 0; i < 5; i++) await h.call('GET', '/v1/leaderboard/top?n=' + (5 + i), { from: '10.7.7.8' });
  assert.equal(h.cost().statements, 0, 'served from memory, whatever n: no row (before: a query and a counter row per n)');
  // another isolate (its own memory): the snapshot – one row instead of 100 entries and their players
  const other = h.isolate();
  assert.deepEqual(await names(other), ['Erste']);
  assert.deepEqual(h.log.map((s) => s.sql), [SQL.listGet]);
  const b = await register(h, 'Zweite');
  h.tick(1);
  await h.call('POST', '/v1/scores', { key: b.key, body: { run: run({ kills: 900 }) } });
  assert.deepEqual(await names(), ['Zweite', 'Erste'], 'the new record at once');
  h.tick(31); // the other isolate's memory is old now: its snapshot was marked by the trigger
  assert.deepEqual(await names(other), ['Zweite', 'Erste'], 'every isolate within 30 s');
  await h.call('PATCH', '/v1/players/me', { key: b.key, body: { name: 'Zweite_Neu' } });
  assert.deepEqual(await names(), ['Zweite_Neu', 'Erste'], 'the new name at once');
  h.tick(31);
  assert.deepEqual(await names(other), ['Zweite_Neu', 'Erste']);
  const meA = await h.call('GET', '/v1/leaderboard/me', { key: a.key });
  assert.deepEqual([meA.body.rank, meA.body.total], [2, 2]);
  // a ban by hand (backend/README.md): the flag, and the player's best_scores rows go – the triggers
  // mark the snapshots, nobody has to remember them
  h.env.DB.raw.prepare('UPDATE players SET banned = 1 WHERE player_id = ?').run(b.body.playerId);
  h.env.DB.raw.prepare('DELETE FROM best_scores WHERE player_id = ?').run(b.body.playerId);
  h.tick(61);
  const after = await h.call('GET', '/v1/leaderboard/me', { key: a.key });
  assert.deepEqual([after.body.rank, after.body.total], [1, 1], 'the banned player counts no more');
  assert.deepEqual(await names(), ['Erste']);
  assert.deepEqual(await names(other), ['Erste']);
  await h.call('DELETE', '/v1/players/me', { key: a.key });
  assert.ok(!h.env.DB.raw.prepare('SELECT body FROM list_cache').all().some((r) => r.body.includes('Erste')), 'no snapshot keeps the deleted name');
  assert.deepEqual(await names(), [], 'the deleted name at once');
  h.tick(31);
  assert.deepEqual(await names(other), [], 'and everywhere within 30 s');
  // the boards the game shows: all-time and the daily of yesterday, today and tomorrow (a device
  // clock a day off); any other day is no public archive and would cost a full read each time
  const today = dayOf(h.now);
  for (const board of ['alltime', 'daily-' + today, 'daily-' + dayOf(h.now - 86400000), 'daily-' + dayOf(h.now + 86400000)]) {
    assert.equal((await h.call('GET', '/v1/leaderboard/top?board=' + board)).status, 200, board);
  }
  assert.equal((await h.call('GET', '/v1/leaderboard/top?board=daily-2026-11-01')).status, 400);
  assert.equal((await h.call('GET', '/v1/leaderboard/me?board=daily-2026-11-01', { key: b.key })).status, 400);
});

// --- 2.0.1 audit: ranks without counting the board, the migration, a day of looping clients -----

const sha256hex = (s) => createHash('sha256').update(s).digest('hex');

/**
 * n players with a best on `board`, straight into the tables (the triggers count them into
 * rank_buckets) → their device keys. scoreOf(i), at(i): best_score and best_at of player i.
 */
function fill(raw, n, scoreOf, { board = 'alltime', prefix = 'f', at = (i) => T0 - 86400000 + i * 1000 } = {}) {
  const player = raw.prepare('INSERT INTO players (player_id, key_hash, username, normalized_username, created_at) VALUES (?, ?, ?, ?, ?)');
  const best = raw.prepare('INSERT INTO best_scores (board, player_id, best_score, best_at, score_id, zone, character) VALUES (?, ?, ?, ?, ?, 0, ?)');
  const keys = [];
  raw.exec('BEGIN');
  for (let i = 0; i < n; i++) {
    const key = createHash('sha256').update(prefix + i).digest('base64url');
    const id = `${prefix}-${String(i).padStart(6, '0')}`;
    player.run(id, sha256hex(key), `${prefix}_${i}`, `${prefix}_${i}`, T0 - 2 * 86400000);
    best.run(board, id, scoreOf(i), at(i), i + 1, 'vex');
    keys.push(key);
  }
  raw.exec('COMMIT');
  return keys;
}

/** rank_buckets against a count of best_scores per board and range: the number of rows that differ (0 = right). */
function bucketDrift(raw) {
  let off = 0;
  for (const w of [0, 10000, 1000, 100, 10]) {
    const b = w === 0 ? '0' : `best_score / ${w}`;
    const kept = new Map(raw.prepare('SELECT board, b, n FROM rank_buckets WHERE w = ? AND n <> 0').all(w).map((r) => [r.board + ':' + r.b, r.n]));
    const real = raw.prepare(`SELECT board, ${b} AS b, COUNT(*) AS n FROM best_scores GROUP BY board${w === 0 ? '' : ', ' + b}`).all();
    for (const r of real) if (kept.get(r.board + ':' + r.b) !== r.n) off++;
    if (real.length !== kept.size) off += Math.abs(real.length - kept.size);
  }
  return off;
}

test('ranks: summed from rank_buckets – the same place as counting every entry ahead, with ties, range edges, new bests and deletions', async () => {
  const h = setup();
  const raw = h.env.DB.raw;
  // scores on and around the edges of every range level, ties (and equal times), a dense cluster
  const edges = [0, 9, 10, 99, 100, 101, 999, 1000, 1009, 1010, 9999, 10000, 10009, 54321, 99990, 99999, 100000, 123456];
  let x = 7;
  const rnd = () => (x = (x * 48271) % 2147483647) / 2147483647;
  const scores = [];
  for (let i = 0; i < 900; i++) scores.push(i % 4 === 0 ? edges[(i / 4) % edges.length] : i % 20 === 3 ? 5000 + (i % 7) : Math.floor(rnd() * 120000));
  const keys = fill(raw, scores.length, (i) => scores[i], { at: (i) => T0 - 86400000 + (i % 50) * 1000 });
  const idOf = (i) => `f-${String(i).padStart(6, '0')}`;
  const exact = (i) => {
    const r = raw.prepare("SELECT best_score AS s, best_at AS t FROM best_scores WHERE board = 'alltime' AND player_id = ?").get(idOf(i));
    if (!r) return null;
    const ahead = "SELECT COUNT(*) AS n FROM best_scores WHERE board = 'alltime' AND (best_score > ?1 OR (best_score = ?1 AND (best_at < ?2 OR (best_at = ?2 AND player_id < ?3))))";
    return raw.prepare(ahead).get(r.s, r.t, idOf(i)).n + 1;
  };
  const check = async (label) => {
    const total = raw.prepare("SELECT COUNT(*) AS n FROM best_scores WHERE board = 'alltime'").get().n;
    let checked = 0;
    for (let i = 0; i < keys.length; i += 3) {
      const want = exact(i);
      if (want === null) continue;
      const me = await h.call('GET', '/v1/leaderboard/me', { key: keys[i] });
      assert.equal(me.body.rank, want, `${label}: player ${i} with ${me.body.best}`);
      assert.equal(me.body.total, total, label);
      checked++;
    }
    assert.ok(checked > 200, `${label}: ${checked} ranks checked`);
    assert.equal(bucketDrift(raw), 0, `${label}: the counts per range are those of best_scores`);
  };
  await check('filled');
  // new bests through the worker, across range edges
  for (let i = 1; i < keys.length; i += 9) {
    const r = run({ time: 600, kills: 2000 + ((i * 131) % 20000), heat: 4, endedAt: h.now });
    const res = await h.call('POST', '/v1/scores', { key: keys[i], body: { run: r } });
    assert.equal(res.status, 200);
    if (res.body.boards.alltime.improved) assert.equal(res.body.boards.alltime.rank, exact(i), `new best of player ${i}`);
  }
  h.tick(61);
  await check('after new bests');
  // a ban and deletions by hand (backend/README.md), the top of the board among them
  raw.exec("DELETE FROM best_scores WHERE player_id IN (SELECT player_id FROM best_scores WHERE board = 'alltime' ORDER BY best_score DESC LIMIT 40)");
  raw.prepare('DELETE FROM players WHERE player_id = ?').run(idOf(5)); // the foreign key takes its best along
  h.tick(61);
  await check('after deletions');
  // more than NEAR_MAX entries inside one 10-point range (a board of many thousands): estimated,
  // never off by more than that range holds
  const day = 'daily-' + dayOf(h.now);
  const dense = fill(raw, 400, (i) => 7000 + (i % 10), { board: day, prefix: 'd' });
  for (const i of [0, 3, 9, 155, 399]) {
    const me = await h.call('GET', '/v1/leaderboard/me?board=' + day, { key: dense[i] });
    const r = raw.prepare('SELECT best_score AS s, best_at AS t FROM best_scores WHERE board = ? AND player_id = ?').get(day, `d-${String(i).padStart(6, '0')}`);
    const want = raw.prepare('SELECT COUNT(*) AS n FROM best_scores WHERE board = ?1 AND (best_score > ?2 OR (best_score = ?2 AND best_at < ?3))').get(day, r.s, r.t).n + 1;
    assert.ok(Math.abs(me.body.rank - want) < 400 && me.body.rank >= 1 && me.body.rank <= 400, `dense range: ${me.body.rank} for ${want}`);
  }
});

test('migration 0002: on a 2.0.0 database with entries the counts match; a second run changes nothing; the 2.0.0 statements keep them right', () => {
  const db = createD1(readFileSync(new URL('../backend/schema.sql', import.meta.url), 'utf8')); // as it is live: no migration yet
  const raw = db.raw;
  fill(raw, 700, (i) => (i * 7919) % 150000);
  fill(raw, 90, (i) => i * 37, { board: 'daily-2026-12-02', prefix: 'd' });
  const migration = readFileSync(new URL('../backend/migrations/0002_quota.sql', import.meta.url), 'utf8');
  raw.exec(migration);
  assert.equal(bucketDrift(raw), 0, 'the entries already there are counted');
  assert.equal(raw.prepare("SELECT n FROM rank_buckets WHERE board = 'alltime' AND w = 0").get().n, 700);
  const before = JSON.stringify(raw.prepare('SELECT * FROM rank_buckets ORDER BY board, w, b').all());
  raw.exec(migration);
  assert.equal(JSON.stringify(raw.prepare('SELECT * FROM rank_buckets ORDER BY board, w, b').all()), before, 'a second run changes nothing');
  // the statements of the 2.0.0 worker (the same upsert, its deletions) on the migrated database
  const upsert = raw.prepare(SQL.upsertBest);
  for (let i = 0; i < 700; i += 13) upsert.run('alltime', `f-${String(i).padStart(6, '0')}`, 150000 + i, T0, 1, 0, 'vex');
  upsert.run('daily-2026-12-02', 'f-000001', 99, T0, 2, 0, 'nova'); // a first daily result
  raw.prepare('DELETE FROM best_scores WHERE player_id = ?').run('f-000002');
  raw.exec("DELETE FROM best_scores; DELETE FROM scores; DELETE FROM players WHERE player_id LIKE 'd-%'"); // the test-data wipe
  assert.equal(bucketDrift(raw), 0, 'kept right by the triggers');
  assert.equal(raw.prepare('SELECT COALESCE(SUM(n), 0) AS n FROM rank_buckets').get().n, 0);
});

test('lists (2.0.1 review): an emptied snapshot keeps no floor – a new best below the old floor still stops a rebuild that read the list before it', async () => {
  const h = setup();
  const raw = h.env.DB.raw;
  const high = run({ kills: 900 });
  const low = run({ kills: 400 });
  assert.ok(runScore(low) < runScore(high));
  const a = await register(h, 'Boden_Hoch');
  await h.call('POST', '/v1/scores', { key: a.key, body: { run: high } });
  // a snapshot as a full list has it: its 100th (the floor) above the coming best, at or below the deleted one
  const floor = runScore(low) + 1;
  raw.prepare("INSERT INTO list_cache (board, body, floor, at, gen) VALUES ('alltime', '[]', ?, 1, 7) ON CONFLICT (board) DO UPDATE SET body = '[]', floor = excluded.floor, at = 1, gen = 7").run(floor);
  raw.prepare('DELETE FROM best_scores WHERE player_id = ?').run(a.body.playerId); // a ban by hand
  assert.deepEqual({ ...raw.prepare("SELECT body, floor, gen FROM list_cache WHERE board = 'alltime'").get() }, { body: '', floor: 0, gen: 8 }, 'emptied, without its old floor');
  // a rebuild reads the list now (gen 8) – a new best below the old floor arrives before it stores
  const b = await register(h, 'Boden_Neu');
  raw.prepare("UPDATE list_cache SET body = '', at = 0, floor = 0, gen = 8 WHERE board = 'alltime'").run(); // whatever the submit itself did
  await h.call('POST', '/v1/scores', { key: b.key, body: { run: low } });
  assert.ok(raw.prepare("SELECT gen FROM list_cache WHERE board = 'alltime'").get().gen > 8, 'the new gen drops the rebuild that read gen 8');
});

test('quotas: looping clients stay far below the free D1 quota for a whole day – on a board of 100.000 entries', { timeout: 600000 }, async () => {
  const h = setup({ meter: true });
  const raw = h.env.DB.raw;
  // the board: 100.000 all-time bests, many low and few high, even scores only (ties)
  let x = 11;
  const rnd = () => (x = (x * 48271) % 2147483647) / 2147483647;
  fill(raw, 100000, () => 200 + 2 * Math.floor(45000 * rnd() ** 3), { prefix: 'big' });
  const worker = (await import('../backend/src/worker.js')).default;
  const DAY = 86400;
  const share = (c) => `${((100 * c.read) / FREE.read).toFixed(2)} % read, ${((100 * c.written) / FREE.written).toFixed(2)} % written`;
  const report = [];
  const nextDay = () => h.tick((Math.floor(h.now / 86400000) + 1) * 86400 - h.now / 1000);
  // a client loop: fn every `every` s for `seconds` s, the hourly cron included (it reads rate_limits)
  async function day(label, seconds, every, fn) {
    nextDay();
    h.resetCost();
    for (let t = 0; t < seconds; t += every) {
      if (t % 3600 === 0) await worker.scheduled({ scheduledTime: h.now }, h.env, null);
      await fn(t);
      h.tick(every);
    }
    const c = h.cost();
    report.push(`${label.padEnd(62)} ${String(c.read).padStart(8)} rows read ${String(c.written).padStart(6)} written  (${share(c)})`);
    return c;
  }
  const weak = () => run({ kills: 1, time: 30, level: 1, miniBossKills: 0, heat: 0, endedAt: h.now });

  // A – the review's case: one key with a single weak run (rank ≈ 100.000) asks for its rank in a loop
  const A = await register(h, 'Ganz_Unten', undefined, '10.20.0.1');
  await h.call('POST', '/v1/scores', { key: A.key, from: '10.20.0.1', body: { run: weak() } });
  const a = await day('A  one key, its rank in a loop (one request every 10 s)', DAY, 10, () => h.call('GET', '/v1/leaderboard/me', { key: A.key, from: '10.20.0.1' }));
  // … and a ten times faster loop costs no more: in between, everything comes from memory
  const A2 = await register(h, 'Noch_Tiefer', undefined, '10.20.0.2');
  await h.call('POST', '/v1/scores', { key: A2.key, from: '10.20.0.2', body: { run: weak() } });
  const slow = await day('A2 the same for an hour, every 10 s', 3600, 10, () => h.call('GET', '/v1/leaderboard/me', { key: A2.key, from: '10.20.0.2' }));
  const fast = await day('A2 … every second', 3600, 1, () => h.call('GET', '/v1/leaderboard/me', { key: A2.key, from: '10.20.0.2' }));
  assert.ok(fast.read <= slow.read + 40 && fast.written <= slow.written + 4, `a faster loop: ${JSON.stringify(fast)} vs ${JSON.stringify(slow)}`);
  // B – one key sends the same run again and again
  const B = await register(h, 'Immer_Wieder', undefined, '10.20.0.3');
  const same = weak();
  await h.call('POST', '/v1/scores', { key: B.key, from: '10.20.0.3', body: { run: same } });
  const b = await day('B  one key, the same run again (every 5 s)', DAY, 5, () => h.call('POST', '/v1/scores', { key: B.key, from: '10.20.0.3', body: { run: same } }));
  // C – name checks from one network (no account needed): periodic, so 3 hours stand for 8 times as many
  let n = 0;
  const c3 = await day('C  one network, name checks (every 2 s) – 3 h', 3 * 3600, 2, () => h.call('GET', '/v1/names/Name_' + n++, { from: '10.20.0.4' }));
  const c = { read: c3.read * 8, written: c3.written * 8 };
  report.push(`${'C  … for the day (8 × 3 h)'.padEnd(62)} ${String(c.read).padStart(8)} rows read ${String(c.written).padStart(6)} written  (${share(c)})`);
  // D – the lists from one network, both tabs
  const tabs = () => ['alltime', 'daily-' + dayOf(h.now)];
  const d = await day('D  one network, both lists in a loop (every 5 s)', DAY, 5, (t) => h.call('GET', '/v1/leaderboard/top?board=' + tabs()[(t / 5) % 2], { from: '10.20.0.5' }));
  // E – the worst mix of one network: as many keys as it may register (5 an hour), new bests as fast
  // as allowed (every 20 s, at the top of the board: each one rebuilds the list), the rank every
  // minute (every second key at the bottom of the board: the most rows a rank costs), the lists
  const keysE = [];
  let kills = 25000;
  const top = () => {
    const r = run({ time: 899, kills: (kills += 7), level: 120, miniBossKills: 7, bossKilled: true, extracted: true, heat: 10, endedAt: h.now });
    return r;
  };
  const e = await day('E  one network, 5 keys an hour, new bests, ranks and lists', DAY, 5, async (t) => {
    if (t % 720 === 0) {
      const k = await register(h, 'Netz_' + t, undefined, '10.20.0.6');
      if (k.status === 201) {
        keysE.push(k.key);
        if (keysE.length % 2 === 0) await h.call('POST', '/v1/scores', { key: k.key, from: '10.20.0.6', body: { run: weak() } });
      }
    }
    const key = keysE[keysE.length - 1];
    const climber = keysE.length % 2 === 1;
    if (t % 20 === 0 && climber) await h.call('POST', '/v1/scores', { key, from: '10.20.0.6', body: { run: top() } });
    if (t % 60 === 0) await h.call('GET', '/v1/leaderboard/me', { key, from: '10.20.0.6' });
    if (t % 15 === 0) await h.call('GET', '/v1/leaderboard/top', { from: '10.20.0.6' });
  });
  assert.equal(keysE.length, 120, 'five registrations an hour');
  // what one request costs at most without a budget (the cheap ones above), and the budgets' work
  const unit = async (label, fn) => {
    h.resetCost();
    await fn();
    return h.cost();
  };
  h.tick(3600);
  const U = await register(h, 'Teuerste', undefined, '10.20.0.7');
  await h.call('POST', '/v1/scores', { key: U.key, from: '10.20.0.7', body: { run: weak() } });
  h.tick(61);
  const rankCost = await unit('rank', () => h.call('GET', '/v1/leaderboard/me', { key: U.key, from: '10.20.0.8' }));
  h.tick(61);
  const meNoEntry = await unit('me', () => h.call('GET', '/v1/leaderboard/me?board=daily-' + dayOf(h.now), { key: U.key, from: '10.20.0.8' }));
  const submitCost = await unit('submit', () => h.call('POST', '/v1/scores', { key: U.key, from: '10.20.0.7', body: { run: top() } }));
  const listCost = await unit('list', () => h.call('GET', '/v1/leaderboard/top', { from: '10.20.0.9' }));
  const regCost = await unit('register', () => register(h, 'Neu_Hier', undefined, '10.20.0.10'));
  const perRequest = Math.max(meNoEntry.read, 6);
  assert.ok(meNoEntry.written === 0, 'a read without a budget writes nothing');
  // one network, every budget used up, and the rest of the Worker's 100.000 free requests a day on
  // the dearest request without a budget – the Worker itself stops there (backend/README.md)
  const extreme = {
    read: 100000 * perRequest + BUDGETS.register.n * 24 * regCost.read + BUDGETS.submitNet.n * (submitCost.read + listCost.read) + BUDGETS.rankNet.n * rankCost.read + 24 * 4 * listCost.read,
    written: BUDGETS.register.n * 24 * regCost.written + BUDGETS.submitNet.n * (submitCost.written + listCost.written) + BUDGETS.rankNet.n * rankCost.written + 24 * 4 * listCost.written,
  };
  report.push(`${'max one network: every budget + 100.000 requests (the Worker quota)'.padEnd(62)} ${String(extreme.read).padStart(8)} rows read ${String(extreme.written).padStart(6)} written  (${share(extreme)})`);
  report.push(`unit costs: rank ${rankCost.read}/${rankCost.written}, result ${submitCost.read}/${submitCost.written}, list rebuilt ${listCost.read}/${listCost.written}, registration ${regCost.read}/${regCost.written}, cheapest-but-dearest request ${perRequest}/0 (read/written)`);
  console.log(report.join('\n'));
  // before (2.0.0 review): scenario A alone read ≈ 28.8 M rows a day, the name loop wrote ≈ 260.000
  for (const [label, cost] of Object.entries({ a, b, c, d })) {
    assert.ok(cost.read < FREE.read * 0.02, `${label}: ${share(cost)}`);
    assert.ok(cost.written < FREE.written * 0.01, `${label}: ${share(cost)}`);
  }
  assert.ok(e.read < FREE.read * 0.1 && e.written < FREE.written * 0.1, `E: ${share(e)}`);
  assert.ok(extreme.read < FREE.read * 0.25 && extreme.written < FREE.written * 0.1, `extreme: ${share(extreme)}`);
  assert.ok(rankCost.read < 200, `a rank at the bottom of 100.000 entries: ${rankCost.read} rows`);
});
