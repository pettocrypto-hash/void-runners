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
import { ABYSS_FLAG, ABYSS_LIMITS, FLAG, abyssScore, checkRun, dayOf, runScore, weekPlan } from '../src/meta/ranking.js';
import { CONFIG } from '../src/config.js';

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
    case SQL.insertExtra:
      return 5; // 2.2 C: the score row by (player_id, run_id), its primary key check, the foreign key, the row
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
      return 6 * s.rows.length + 2; // index entry, row, the player's index entry and row; 2.2 C: score_extra's (LEFT JOIN by its key)
    case SQL.deleteExtra: // 2.2 C: the player's score ids (the index of UNIQUE (player_id, run_id)), then each row of score_extra
      return 2 + 3 * s.changed + 2 * raw.prepare('SELECT COUNT(*) AS n FROM scores WHERE player_id = ?').get(p[0]).n;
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
    assert.deepEqual(again.body, { duplicate: true, flagged: false, boards: {}, api: 2 }, `repeat ${i + 1}`); // 2.2 C: every answer of scores carries api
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

// --- 2.2 C: the v2 path – weekly and relic runs (PLAN-2.2.md §3, risks R1, R7, R8, R10, R12) -----------------------
// The weeks come from the plan (meta/weekplan.js), never from rows written here: the lead may still swap rows.

const TW = Date.UTC(2026, 11, 23, 12, 0, 0); // a Wednesday: this week is 2026-12-21
const WEEK = '2026-12-21';
const LAST = '2026-12-14';
const BEFORE = '2026-12-07'; // the week before last – it has a plan row, so only its age refuses it
const NEXT = '2026-12-28';

/** A weekly run that plays its week's plan row (runner, zone, mutators), as main.js sends it (ranking.js toRunV2). */
function weeklyRun(week, over = {}) {
  const p = weekPlan(week);
  assert.ok(p, 'a plan row for ' + week);
  return run({ version: '2.2.0', endedAt: TW, heat: 0, characterId: p.characterId, zoneIndex: p.zoneIndex, mode: 'weekly', week, mutators: p.mutators.slice(), relic: null, ...over });
}

function relicRun(relic, over = {}) {
  return run({ version: '2.2.0', endedAt: TW, mode: 'relic', week: null, mutators: null, relic, ...over });
}

function setupWeek(opts) {
  const h = setup(opts);
  h.tick((TW - T0) / 1000);
  return h;
}

const extraOf = (h, playerId) =>
  h.env.DB.raw.prepare('SELECT e.mode, e.week, e.mutators, e.relic FROM score_extra e JOIN scores s ON s.score_id = e.score_id WHERE s.player_id = ? ORDER BY e.score_id').all(playerId).map((r) => ({ ...r }));
const boardsOf = (h, playerId) => h.env.DB.raw.prepare('SELECT board FROM best_scores WHERE player_id = ? ORDER BY board').all(playerId).map((r) => r.board);

test('2.2 C: a weekly run over /v2 counts only on its week – ALLZEIT stays as it was; a relic run counts on ALLZEIT with its relic in the row; the answers carry api 2', async () => {
  const h = setupWeek();
  const raw = h.env.DB.raw;
  const other = await register(h, 'Allzeit_Eins');
  await h.call('POST', '/v1/scores', { key: other.key, body: { run: run({ kills: 300, endedAt: TW }) } });
  const allBefore = JSON.stringify(raw.prepare("SELECT * FROM best_scores WHERE board = 'alltime' ORDER BY player_id").all());
  const a = await register(h, 'Wochen_Fan');
  const plan = weekPlan(WEEK);
  const wr = weeklyRun(WEEK, { kills: 900 });
  const w = await h.call('POST', '/v2/scores', { key: a.key, body: { run: wr } });
  assert.equal(w.status, 200);
  assert.equal(w.body.api, 2, 'the answer says the worker knows /v2');
  assert.deepEqual(Object.keys(w.body.boards), ['weekly-' + WEEK], 'only its week');
  assert.equal(w.body.boards['weekly-' + WEEK].rank, 1);
  assert.deepEqual(boardsOf(h, a.body.playerId), ['weekly-' + WEEK], 'no ALLZEIT best for a weekly run');
  assert.equal(JSON.stringify(raw.prepare("SELECT * FROM best_scores WHERE board = 'alltime' ORDER BY player_id").all()), allBefore, 'ALLZEIT unchanged');
  assert.deepEqual(extraOf(h, a.body.playerId), [{ mode: 'weekly', week: WEEK, mutators: JSON.stringify(plan.mutators), relic: null }], 'its markers, in the batch of its row');
  // the week's list: the entry (no relic) and the plan row the server bundles
  const top = await h.call('GET', '/v1/leaderboard/top?board=weekly-' + WEEK);
  assert.equal(top.status, 200);
  assert.equal(top.body.api, 2);
  assert.deepEqual(top.body.entries, [{ rank: 1, name: 'Wochen_Fan', score: wr.score, characterId: plan.characterId, zoneIndex: plan.zoneIndex, relic: null }]);
  assert.deepEqual(top.body.plan, { week: WEEK, seed: 'weekly-' + WEEK, characterId: plan.characterId, zoneIndex: plan.zoneIndex, mutators: plan.mutators, minVersion: plan.minVersion });
  const all = await h.call('GET', '/v1/leaderboard/top?board=alltime');
  assert.deepEqual(all.body.entries.map((e) => e.name), ['Allzeit_Eins'], 'ALLZEIT lists no weekly run');
  assert.equal(all.body.entries[0].relic, null);
  assert.equal(all.body.plan, undefined, 'no plan for another board');
  assert.equal(all.body.api, 2);
  const meW = await h.call('GET', '/v1/leaderboard/me?board=weekly-' + WEEK, { key: a.key });
  assert.deepEqual([meW.status, meW.body.rank, meW.body.total, meW.body.api], [200, 1, 1, 2]);
  const meA = await h.call('GET', '/v1/leaderboard/me', { key: a.key });
  assert.deepEqual([meA.body.rank, meA.body.best, meA.body.api], [null, null, 2]);
  // the same run again: answered, never a second row (nor a second marker row)
  const again = await h.call('POST', '/v2/scores', { key: a.key, body: { run: wr } });
  assert.deepEqual(again.body, { duplicate: true, flagged: false, boards: {}, api: 2 });
  assert.equal(raw.prepare('SELECT COUNT(*) AS n FROM score_extra').get().n, 1);
  // a relic run (Zeitdruck: the zone boss at 4:00, the second mini-boss at 3:00) counts on ALLZEIT with its relic
  h.tick(21);
  const rr = relicRun('rush', { time: 250, bossKilled: true, extracted: true, miniBossKills: 2, kills: 2000, heat: 2 });
  const { mode, week, mutators, relic, ...asV1 } = rr;
  assert.ok(checkRun(asV1, { now: h.now }).flags & FLAG.BOSS_TIME, 'judged like a normal run its zone boss came too early');
  const r = await h.call('POST', '/v2/scores', { key: a.key, body: { run: rr } });
  assert.equal(r.status, 200);
  assert.deepEqual([r.body.flagged, Object.keys(r.body.boards), r.body.api], [false, ['alltime'], 2], 'its own schedule: not flagged');
  const all2 = await h.call('GET', '/v1/leaderboard/top?board=alltime');
  assert.deepEqual(all2.body.entries.map((e) => [e.name, e.relic]), [['Wochen_Fan', 'rush'], ['Allzeit_Eins', null]], 'the relic in the row');
  assert.deepEqual(boardsOf(h, a.body.playerId), ['alltime', 'weekly-' + WEEK]);
  assert.deepEqual(extraOf(h, a.body.playerId)[1], { mode: 'relic', week: null, mutators: null, relic: 'rush' });
  // the stored list (list_cache) keeps no api and no plan: they are added to each answer
  for (const row of raw.prepare('SELECT body FROM list_cache').all()) assert.ok(!/"api"|"plan"/.test(row.body), row.body);
});

test('2.2 C: a run with a marker of the v2 path gets 422 „path“ over v1 (never a normal run, never „version“), and a normal run gets it over v2', async () => {
  const h = setupWeek();
  const a = await register(h, 'Falscher_Weg');
  for (const over of [{ mode: 'weekly' }, { week: WEEK }, { mutators: ['single'] }, { relic: 'rush' }, { mode: 'relic', relic: 'glass' }]) {
    const res = await h.call('POST', '/v1/scores', { key: a.key, body: { run: run({ endedAt: TW, ...over }) } });
    assert.deepEqual([res.status, res.body.error, res.body.api], [422, 'path', 2], JSON.stringify(over));
  }
  for (const r of [weeklyRun(WEEK), relicRun('glass')]) assert.equal((await h.call('POST', '/v1/scores', { key: a.key, body: { run: r } })).body.error, 'path', r.mode);
  assert.equal(h.env.DB.raw.prepare('SELECT COUNT(*) AS n FROM scores').get().n, 0, 'nothing written');
  // null markers are no markers: a v1 run of another client that sends them empty is a normal run
  const plain = await h.call('POST', '/v1/scores', { key: a.key, body: { run: run({ endedAt: TW, mode: null, week: null, mutators: null, relic: null }) } });
  assert.equal(plain.status, 200);
  assert.deepEqual(Object.keys(plain.body.boards), ['alltime']);
  assert.deepEqual(extraOf(h, a.body.playerId), [], 'a v1 run has no marker row');
  h.tick(21);
  for (const r of [run({ endedAt: TW }), run({ endedAt: TW, heat: 0, daily: true, day: dayOf(TW) }), run({ endedAt: TW, mode: 'normal' })]) {
    const res = await h.call('POST', '/v2/scores', { key: a.key, body: { run: r } });
    assert.deepEqual([res.status, res.body.error], [422, 'path'], JSON.stringify(r));
  }
  // MIN_VERSION still answers 'version' on both paths (2.2 E's forced update), nothing else does
  h.env.MIN_VERSION = '2.3.0';
  for (const p of ['/v1/scores', '/v2/scores']) {
    const res = await h.call('POST', p, { key: a.key, body: { run: p === '/v1/scores' ? run({ endedAt: TW, version: '2.2.0' }) : weeklyRun(WEEK) } });
    assert.deepEqual([res.status, res.body.error], [422, 'version'], p);
  }
});

test('2.2 C: a weekly run off its plan row, with heat, as a daily, with a relic, below its row’s minVersion or of the week before last gets 422 „week“; a relic run that is not one gets „relic“', async () => {
  const h = setupWeek();
  const a = await register(h, 'Pruefling');
  const plan = weekPlan(WEEK);
  assert.ok(weekPlan(BEFORE), 'the week before last has a plan row: only its age refuses it');
  const otherChar = Object.keys((await import('../src/config.js')).CONFIG.characters).find((c) => c !== plan.characterId);
  const otherMut = ['single', 'elite', 'turbo', 'glasscannon'].find((m) => !plan.mutators.includes(m));
  const cases = [
    [{ characterId: otherChar }, 'another runner'],
    [{ zoneIndex: (plan.zoneIndex + 1) % 4 }, 'another zone'],
    [{ mutators: [otherMut] }, 'another mutator'],
    [{ mutators: [...plan.mutators, otherMut] }, 'a mutator more'],
    [{ mutators: [] }, 'no mutator'],
    [{ mutators: null }, 'no list'],
    [{ heat: 1 }, 'heat'],
    [{ daily: true, day: dayOf(TW) }, 'as a daily'],
    [{ relic: 'rush' }, 'with a relic'],
    [{ version: '2.1.4' }, 'below the row’s minVersion (the worker’s MIN_VERSION allows it)'],
    [{ week: BEFORE, ...(() => { const p = weekPlan(BEFORE); return { characterId: p.characterId, zoneIndex: p.zoneIndex, mutators: p.mutators }; })() }, 'the week before last'],
    [{ week: NEXT, ...(() => { const p = weekPlan(NEXT); return { characterId: p.characterId, zoneIndex: p.zoneIndex, mutators: p.mutators }; })() }, 'next week'],
    [{ week: '2026-12-22' }, 'no Monday'],
    [{ week: null }, 'no week'],
  ];
  for (const [over, label] of cases) {
    const r = weeklyRun(WEEK, over);
    r.score = runScore(r);
    const res = await h.call('POST', '/v2/scores', { key: a.key, body: { run: r } });
    assert.deepEqual([res.status, res.body.error], [422, 'week'], label);
  }
  // last week still counts (a run ended late on Sunday, sent on Monday)
  const late = await h.call('POST', '/v2/scores', { key: a.key, body: { run: weeklyRun(LAST) } });
  assert.deepEqual(Object.keys(late.body.boards), ['weekly-' + LAST]);
  h.tick(21);
  for (const [over, label] of [
    [{ relic: 'ghost' }, 'an unknown relic'],
    [{ relic: 'single' }, 'a mutator id'],
    [{ relic: '__proto__' }, 'no relic'],
    [{ relic: null }, 'none'],
    [{ week: WEEK }, 'with a week'],
    [{ mutators: ['single'] }, 'with mutators'],
    [{ heat: 0, daily: true, day: dayOf(TW) }, 'as a daily'],
  ]) {
    const res = await h.call('POST', '/v2/scores', { key: a.key, body: { run: relicRun('glass', over) } });
    assert.deepEqual([res.status, res.body.error], [422, 'relic'], label);
  }
  assert.equal(h.env.DB.raw.prepare('SELECT COUNT(*) AS n FROM scores').get().n, 1, 'only last week’s run');
});

test('2.2 C: the week’s lists and own rank for last, this and next week (UTC) – not the week before last', async () => {
  const h = setupWeek();
  const a = await register(h, 'Wochen_Leser');
  for (const week of [LAST, WEEK, NEXT]) {
    assert.equal((await h.call('GET', '/v1/leaderboard/top?board=weekly-' + week)).status, 200, week);
    assert.equal((await h.call('GET', '/v1/leaderboard/me?board=weekly-' + week, { key: a.key })).status, 200, week);
  }
  for (const board of ['weekly-' + BEFORE, 'weekly-2026-12-22', 'weekly-', 'weekly']) {
    const top = await h.call('GET', '/v1/leaderboard/top?board=' + board);
    assert.deepEqual([top.status, top.body.error], [400, 'board'], board);
    assert.equal((await h.call('GET', '/v1/leaderboard/me?board=' + board, { key: a.key })).status, 400, board);
  }
  // Monday 00:00 UTC: the new week begins, the one before last is gone
  h.tick((Date.UTC(2026, 11, 28) - TW) / 1000);
  assert.equal((await h.call('GET', '/v1/leaderboard/top?board=weekly-' + LAST)).status, 400, 'now the week before last');
  assert.equal((await h.call('GET', '/v1/leaderboard/top?board=weekly-' + NEXT)).status, 200, 'now this week');
});

test('2.2 C: deleting the account leaves no row in score_extra – other players keep theirs', async () => {
  const h = setupWeek();
  const raw = h.env.DB.raw;
  const a = await register(h, 'Geht_Bald');
  const b = await register(h, 'Bleibt_Hier');
  await h.call('POST', '/v2/scores', { key: a.key, body: { run: weeklyRun(WEEK) } });
  h.tick(21);
  await h.call('POST', '/v2/scores', { key: a.key, body: { run: relicRun('glass') } });
  h.tick(21);
  await h.call('POST', '/v1/scores', { key: a.key, body: { run: run({ endedAt: h.now }) } });
  await h.call('POST', '/v2/scores', { key: b.key, body: { run: relicRun('solo') } });
  assert.equal(extraOf(h, a.body.playerId).length, 2);
  assert.equal((await h.call('DELETE', '/v1/players/me', { key: a.key })).status, 200);
  assert.equal(raw.prepare('SELECT COUNT(*) AS n FROM score_extra WHERE score_id NOT IN (SELECT score_id FROM scores)').get().n, 0, 'no marker row without its run');
  assert.equal(raw.prepare('SELECT COUNT(*) AS n FROM scores WHERE player_id = ?').get(a.body.playerId).n, 0);
  assert.equal(raw.prepare('SELECT COUNT(*) AS n FROM score_extra').get().n, 1, 'the other player’s stays');
  assert.deepEqual(extraOf(h, b.body.playerId), [{ mode: 'relic', week: null, mutators: null, relic: 'solo' }]);
});

test('2.2 C: migration 0003 twice on a filled 2.1 database – players, scores, best_scores and rank_buckets stay exactly as they were', () => {
  const live = readFileSync(new URL('../backend/schema.sql', import.meta.url), 'utf8') + '\n' + readFileSync(new URL('../backend/migrations/0002_quota.sql', import.meta.url), 'utf8');
  const db = createD1(live); // the live database of 2.1: schema.sql and 0002
  const raw = db.raw;
  fill(raw, 400, (i) => (i * 7919) % 150000);
  fill(raw, 60, (i) => i * 37, { board: 'daily-2026-12-22', prefix: 'd' });
  const score = raw.prepare('INSERT INTO scores (player_id, run_id, score, zone, character, heat, time_s, kills, level, mini_bosses, boss, extracted, daily_day, version, flags, ended_at, created_at) VALUES (?, ?, ?, 0, ?, 0, 200, 400, 18, 1, 0, 0, NULL, ?, ?, ?, ?)');
  for (let i = 0; i < 400; i += 3) score.run(`f-${String(i).padStart(6, '0')}`, 'run-' + i, 7100 + i, 'vex', '2.1.4', i % 7 === 0 ? 64 : 0, T0, T0);
  raw.prepare("INSERT INTO list_cache (board, body, floor, at, gen) VALUES ('alltime', '{}', 5, ?, 3)").run(T0);
  const dump = () => ['players', 'scores', 'best_scores', 'rank_buckets'].map((t) => JSON.stringify(raw.prepare(`SELECT * FROM ${t} ORDER BY 1, 2, 3`).all()));
  const before = dump();
  const migration = readFileSync(new URL('../backend/migrations/0003_weekly.sql', import.meta.url), 'utf8');
  assert.ok(!/\bALTER\b|\bDROP\b|\bUPDATE\b|\bINSERT\b/i.test(migration.replace(/--.*$/gm, '')), 'only CREATE … IF NOT EXISTS and the emptied list cache');
  raw.exec(migration);
  assert.deepEqual(dump(), before, 'the first run changes no row');
  assert.equal(raw.prepare('SELECT COUNT(*) AS n FROM list_cache').get().n, 0, 'the stored lists are rebuilt (with the relic per entry)');
  raw.prepare("INSERT INTO score_extra (score_id, mode, week, mutators, relic) VALUES ((SELECT MIN(score_id) FROM scores), 'relic', NULL, NULL, 'glass')").run();
  raw.exec(migration);
  assert.deepEqual(dump(), before, 'a second run changes no row either');
  assert.equal(raw.prepare('SELECT COUNT(*) AS n FROM score_extra').get().n, 1, 'and keeps the markers already there');
  assert.equal(bucketDrift(raw), 0);
  assert.ok(raw.prepare("SELECT 1 FROM pragma_index_list('score_extra') WHERE name = 'score_extra_week'").get(), 'the index for moderation by week');
});

test('2.2 C: the hourly sweep clears the lists of weeks before last week (and of dailies before yesterday), never this week’s or last week’s', async () => {
  const h = setupWeek();
  const raw = h.env.DB.raw;
  const put = raw.prepare("INSERT INTO list_cache (board, body, floor, at, gen) VALUES (?, '{}', 0, 1, 0)");
  for (const board of ['alltime', 'weekly-2026-11-30', 'weekly-' + BEFORE, 'weekly-' + LAST, 'weekly-' + WEEK, 'weekly-' + NEXT, 'daily-' + dayOf(TW - 2 * 86400000), 'daily-' + dayOf(TW - 86400000), 'daily-' + dayOf(TW)]) put.run(board);
  const worker = (await import('../backend/src/worker.js')).default;
  await worker.scheduled({ scheduledTime: TW }, h.env, null);
  const left = raw.prepare('SELECT board FROM list_cache ORDER BY board').all().map((r) => r.board);
  assert.deepEqual(left, ['alltime', 'daily-' + dayOf(TW - 86400000), 'daily-' + dayOf(TW), 'weekly-' + LAST, 'weekly-' + WEEK, 'weekly-' + NEXT].sort());
});

test('2.2 C: quotas – a weekly or relic run writes no more rows than a daily run and reads about as many; a refused one writes nothing', async () => {
  const h = setupWeek({ meter: true });
  const cost = async (fn, best = false) => {
    h.resetCost();
    const res = await fn();
    if (best) {
      // each a new best on its board (ranked: the daily run counts on ALLZEIT too, so the relic run may be second) – a
      // refusal (or a 404 of a worker without /v2) would cost nothing and prove nothing
      assert.equal(res.status, 200);
      assert.ok(Object.values(res.body.boards).every((b) => b.improved && b.rank >= 1), JSON.stringify(res.body));
    }
    return h.cost();
  };
  const d = await register(h, 'Daily_Lauf');
  const w = await register(h, 'Wochen_Lauf');
  const r = await register(h, 'Relikt_Lauf');
  // each a first result: a new best on each of its boards, each with its rank (the dearest case)
  const daily = await cost(() => h.call('POST', '/v1/scores', { key: d.key, body: { run: run({ endedAt: TW, heat: 0, daily: true, day: dayOf(TW) }) } }), true);
  const weekly = await cost(() => h.call('POST', '/v2/scores', { key: w.key, body: { run: weeklyRun(WEEK) } }), true);
  const relic = await cost(() => h.call('POST', '/v2/scores', { key: r.key, body: { run: relicRun('glass') } }), true);
  assert.ok(weekly.written <= daily.written, `weekly ${JSON.stringify(weekly)} vs daily ${JSON.stringify(daily)}`);
  assert.ok(relic.written <= daily.written, `relic ${JSON.stringify(relic)} vs daily ${JSON.stringify(daily)}`);
  assert.ok(weekly.read <= daily.read + 10 && relic.read <= daily.read + 10, `reads: weekly ${weekly.read}, relic ${relic.read}, daily ${daily.read}`);
  // a refused v2 run (422) costs no write; a list of the week from memory costs nothing
  h.tick(21);
  const refused = await cost(() => h.call('POST', '/v2/scores', { key: w.key, body: { run: weeklyRun(WEEK, { heat: 3 }) } }));
  assert.equal(refused.written, 0);
  await h.call('GET', '/v1/leaderboard/top?board=weekly-' + WEEK);
  const again = await cost(() => h.call('GET', '/v1/leaderboard/top?board=weekly-' + WEEK));
  assert.deepEqual(again, { read: 0, written: 0, statements: 0 }, 'the week’s list from memory');
});

test('2.2 C review M1: every top answer carries the time of its request (`now`) beside its list’s `at` – a list kept since Sunday 23:30 answers at Monday 00:10 with `now` 00:10', async () => {
  const h = setup();
  const SUN = Date.UTC(2026, 11, 13, 23, 30, 0); // a Sunday, 23:30 UTC
  h.tick((SUN - h.now) / 1000);
  const built = await h.call('GET', '/v1/leaderboard/top?board=alltime&n=1');
  assert.equal(built.status, 200);
  assert.deepEqual([built.body.at, built.body.now], [SUN, SUN]);
  h.tick(10); // inside the isolate's memory (30 s)
  const kept = await h.call('GET', '/v1/leaderboard/top?board=alltime&n=1');
  assert.deepEqual([kept.body.at, kept.body.now], [SUN, SUN + 10000], 'from memory: the list of 23:30, the time of this request');
  h.tick(40 * 60 - 10); // Monday 00:10 – the snapshot in list_cache is 40 minutes old and nothing changed: kept
  const other = await h.call('GET', '/v1/leaderboard/top?board=alltime&n=1', { db: h.isolate() });
  assert.deepEqual([other.body.at, other.body.now], [SUN, SUN + 40 * 60000], 'from list_cache: the list of 23:30, the time of this request');
  assert.equal(new Date(other.body.now).getUTCDay(), 1, 'a Monday – the date check of the game (main.js serverNow) reads this');
  // never stored: list_cache keeps the list as it was built
  const row = h.env.DB.raw.prepare("SELECT body FROM list_cache WHERE board = 'alltime'").get();
  assert.equal(JSON.parse(row.body).now, undefined);
  assert.equal(JSON.parse(row.body).at, SUN);
});

test('2.2 C review L6: the moderation SQL of backend/README.md, run as written – releasing a normal, a daily, a weekly and a relic run puts each on its boards; unbanning puts back each board’s best and never a weekly run on ALLZEIT; a banned player’s released run stays off the boards until the unban (re-review N2)', async () => {
  const h = setup();
  const raw = h.env.DB.raw;
  const blocks = [...readFileSync(new URL('../backend/README.md', import.meta.url), 'utf8').matchAll(/```sql\n([\s\S]*?)```/g)].map((m) => m[1]);
  /** The README's block that starts with the comment `marker`, each statement with `id` for every `?`. */
  const runBlock = (marker, id) => {
    const found = blocks.filter((b) => b.trim().startsWith(marker));
    assert.equal(found.length, 1, 'one block ' + marker);
    for (const part of found[0].split(/;\s*(?:\n|$)/)) {
      const sql = part
        .split('\n')
        .filter((l) => !l.trim().startsWith('--'))
        .join('\n')
        .trim();
      if (sql) raw.prepare(sql).run(...Array((sql.match(/\?/g) || []).length).fill(id));
    }
  };
  let seq = 0;
  const T = h.now;
  /** A judged run as the worker stores it (scores, and score_extra for a weekly or relic run). */
  const add = (playerId, score, { day = null, flags = 64, extra = null, at = T + ++seq * 1000 } = {}) => {
    const r = raw
      .prepare('INSERT INTO scores (player_id, run_id, score, zone, character, heat, time_s, kills, level, mini_bosses, boss, extracted, daily_day, version, flags, ended_at, created_at) VALUES (?, ?, ?, 0, \'vex\', 0, 300, 100, 10, 1, 0, 0, ?, \'2.2.0\', ?, ?, ?)')
      .run(playerId, 'run-' + seq, score, day, flags, at, at);
    const id = Number(r.lastInsertRowid);
    if (extra) raw.prepare('INSERT INTO score_extra (score_id, mode, week, mutators, relic) VALUES (?, ?, ?, ?, ?)').run(id, extra.mode, extra.week || null, extra.mutators || null, extra.relic || null);
    return id;
  };
  const bests = (playerId) =>
    Object.fromEntries(raw.prepare('SELECT board, best_score, score_id FROM best_scores WHERE player_id = ? ORDER BY board').all(playerId).map((r) => [r.board, [r.best_score, r.score_id]]));
  const DAY = '2026-12-02';
  const WK = '2026-11-30';
  const weekly = { mode: 'weekly', week: WK, mutators: JSON.stringify(['single']) };
  // releasing, one run after the other (every one held back: flags 64, on no board)
  const a = (await register(h, 'Freigabe')).body.playerId;
  const n = add(a, 1000);
  const d = add(a, 2000, { day: DAY });
  const w = add(a, 5000, { extra: weekly });
  const r = add(a, 3000, { extra: { mode: 'relic', relic: 'glass' } });
  assert.deepEqual(bests(a), {});
  for (const id of [n, d, w, r]) runBlock('-- Freigeben', id);
  assert.deepEqual(bests(a), { alltime: [3000, r], ['daily-' + DAY]: [2000, d], ['weekly-' + WK]: [5000, w] }, 'each run on its boards – the weekly one only on its week');
  assert.equal(raw.prepare('SELECT COUNT(*) AS c FROM scores WHERE player_id = ? AND flags <> 0').get(a).c, 0);
  // unbanning: the bests from the released runs – a held-back run never, a weekly run never on ALLZEIT, on a tie the
  // earlier run (the worker keeps the first record)
  const b = (await register(h, 'Gesperrt')).body.playerId;
  const bd = add(b, 1500, { day: DAY, flags: 0 });
  add(b, 1500, { flags: 0 }); // the same score, later: not the best
  add(b, 1200, { flags: 0 });
  add(b, 1400, { day: DAY, flags: 0 });
  const bw = add(b, 9000, { extra: weekly, flags: 0 });
  add(b, 1300, { extra: { mode: 'relic', relic: 'solo' }, flags: 0 });
  add(b, 99999); // still held back
  raw.prepare('UPDATE players SET banned = 1 WHERE player_id = ?').run(b);
  raw.prepare('DELETE FROM best_scores WHERE player_id = ?').run(b);
  runBlock('-- Entsperren', b);
  assert.equal(raw.prepare('SELECT banned FROM players WHERE player_id = ?').get(b).banned, 0);
  assert.deepEqual(bests(b), { alltime: [1500, bd], ['daily-' + DAY]: [1500, bd], ['weekly-' + WK]: [9000, bw] });
  // the lists follow by themselves (the triggers mark the snapshots)
  h.tick(61);
  const top = await h.call('GET', '/v1/leaderboard/top');
  assert.deepEqual(top.body.entries.map((e) => [e.name, e.score]), [['Freigabe', 3000], ['Gesperrt', 1500]]);
  // re-review N2: releasing a run of a player who is still banned only clears its flags – a board row would count in
  // everyone’s rank and total while the list hides the player; the unban puts the run on its boards
  const c = (await register(h, 'Noch_Gesperrt')).body.playerId;
  raw.prepare('UPDATE players SET banned = 1 WHERE player_id = ?').run(c);
  const cr = add(c, 2500, { day: DAY });
  runBlock('-- Freigeben', cr);
  assert.equal(raw.prepare('SELECT flags FROM scores WHERE score_id = ?').get(cr).flags, 0, 'released');
  assert.deepEqual(bests(c), {}, 'on no board while banned');
  runBlock('-- Entsperren', c);
  assert.deepEqual(bests(c), { alltime: [2500, cr], ['daily-' + DAY]: [2500, cr] }, 'on its boards after the unban');
});

test('2.2 C review L1/L2: a week’s run is taken from the clock slack before its Monday (a device a few minutes fast plays it); a weekly run that ended before its Monday (minus that slack) is refused', async () => {
  const SLACK = CONFIG.daily.clockSlackMs;
  const NEXT = '2026-12-28'; // the Monday after WEEK
  const monday = Date.parse(NEXT + 'T00:00:00Z');
  assert.ok(weekPlan(NEXT), 'a plan row for ' + NEXT);
  const h = setup();
  const a = await register(h, 'Uhr_Vor');
  // L1: Sunday, 3 minutes before the Monday – a device 4 minutes fast has started next week's row already
  h.tick((monday - 3 * 60000 - h.now) / 1000);
  const early = weeklyRun(NEXT, { endedAt: h.now + 4 * 60000 - 1000 });
  const ok = await h.call('POST', '/v2/scores', { key: a.key, body: { run: early } });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.deepEqual(Object.keys(ok.body.boards), ['weekly-' + NEXT]);
  // earlier than the slack: still refused (never a week ahead of the server)
  const b = await register(h, 'Uhr_Weit_Vor');
  h.tick(-(SLACK / 1000));
  const tooEarly = await h.call('POST', '/v2/scores', { key: b.key, body: { run: weeklyRun(NEXT, { endedAt: h.now }) } });
  assert.deepEqual([tooEarly.status, tooEarly.body.error], [422, 'week']);
  // L2: this week's run that ended before its Monday – no honest client sends that
  const c = await register(h, 'Uhr_Zurueck');
  h.tick((monday + 86400000 - h.now) / 1000); // Tuesday of NEXT
  const before = await h.call('POST', '/v2/scores', { key: c.key, body: { run: weeklyRun(NEXT, { endedAt: monday - SLACK - 60000 }) } });
  assert.deepEqual([before.status, before.body.error], [422, 'week'], 'ended before its week began');
  h.tick(21); // the next run of the same player after its 20 s
  const justBefore = await h.call('POST', '/v2/scores', { key: c.key, body: { run: weeklyRun(NEXT, { endedAt: monday - SLACK + 60000 }) } });
  assert.equal(justBefore.status, 200, 'inside the slack (a clock set back by the network time during the run)');
  // a run resumed after its week ended still counts for it while the server takes last week (no upper bound)
  const d = await register(h, 'Fortgesetzt');
  h.tick((monday + 8 * 86400000 - h.now) / 1000); // Tuesday of the week after NEXT
  const resumed = await h.call('POST', '/v2/scores', { key: d.key, body: { run: weeklyRun(NEXT, { endedAt: h.now - 60000 }) } });
  assert.equal(resumed.status, 200, JSON.stringify(resumed.body));
  assert.deepEqual(Object.keys(resumed.body.boards), ['weekly-' + NEXT]);
});

// --- 2.2 A: the abyss (DER ABGRUND) – its own board for all time over /v2, never ALLZEIT ---------------------------

/**
 * An honest abyss run as main.js sends it (ranking.js toRunV2 of an abyss summary): depth d, a minute into it, dead
 * (bossKilled from the first depth boss on, depth 6). over.score overrides its value.
 */
function abyssRun(depth, over = {}) {
  const r = run({
    version: '2.3.0', endedAt: TW, time: 120 * (depth - 1) + 60, kills: 300 * depth, // under the measured kill line from depth 1 on (400 at 60 s)
    level: 10 + 3 * depth, miniBossKills: 0,
    bossKilled: depth > 5, zoneIndex: 3, heat: 0, mode: 'abyss', week: null, mutators: null, relic: null, depth, ...over,
  });
  if (over.score === undefined) r.score = abyssScore(r);
  return r;
}

test('2.2 A: an abyss run over /v2 counts only on the board „abyss“ – ALLZEIT stays as it was; score_extra keeps mode „abyss“; top and me read the board', async () => {
  const h = setupWeek();
  const raw = h.env.DB.raw;
  const other = await register(h, 'Allzeit_Zwei');
  await h.call('POST', '/v1/scores', { key: other.key, body: { run: run({ kills: 300, endedAt: TW }) } });
  const allBefore = JSON.stringify(raw.prepare("SELECT * FROM best_scores WHERE board = 'alltime' ORDER BY player_id").all());
  const a = await register(h, 'Taucher_Zwei');
  const ar = abyssRun(7, { miniBossKills: 4 });
  assert.equal(ar.score, 70780, 'depth 7 after 12:58');
  const res = await h.call('POST', '/v2/scores', { key: a.key, body: { run: ar } });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.deepEqual([res.body.flagged, Object.keys(res.body.boards), res.body.boards.abyss.rank, res.body.api], [false, ['abyss'], 1, 2]);
  assert.deepEqual(boardsOf(h, a.body.playerId), ['abyss'], 'no ALLZEIT best for an abyss run');
  assert.equal(JSON.stringify(raw.prepare("SELECT * FROM best_scores WHERE board = 'alltime' ORDER BY player_id").all()), allBefore, 'ALLZEIT unchanged');
  assert.deepEqual(extraOf(h, a.body.playerId), [{ mode: 'abyss', week: null, mutators: null, relic: null }]);
  const stored = raw.prepare('SELECT score, zone, heat, time_s, daily_day, flags FROM scores WHERE run_id = ?').get(ar.runId);
  assert.deepEqual({ ...stored }, { score: 70780, zone: 3, heat: 0, time_s: 780, daily_day: null, flags: 0 });
  const top = await h.call('GET', '/v1/leaderboard/top?board=abyss');
  assert.equal(top.status, 200);
  assert.deepEqual(top.body.entries, [{ rank: 1, name: 'Taucher_Zwei', score: 70780, characterId: 'vex', zoneIndex: 3, relic: null }]);
  assert.deepEqual([top.body.board, top.body.plan, top.body.api], ['abyss', undefined, 2]);
  const me = await h.call('GET', '/v1/leaderboard/me?board=abyss', { key: a.key });
  assert.deepEqual([me.status, me.body.rank, me.body.best, me.body.total, me.body.api], [200, 1, 70780, 1, 2]);
  const meAll = await h.call('GET', '/v1/leaderboard/me', { key: a.key });
  assert.deepEqual([meAll.body.rank, meAll.body.best], [null, null], 'nothing on ALLZEIT');
  assert.deepEqual((await h.call('GET', '/v1/leaderboard/top?board=alltime')).body.entries.map((e) => e.name), ['Allzeit_Zwei']);
  // the board stays a week later (all time, like ALLZEIT), the same run again is answered, never a second row
  h.tick(8 * 86400);
  assert.equal((await h.call('GET', '/v1/leaderboard/top?board=abyss')).status, 200);
  const again = await h.call('POST', '/v2/scores', { key: a.key, body: { run: ar } });
  assert.deepEqual(again.body, { duplicate: true, flagged: false, boards: {}, api: 2 });
  assert.equal(raw.prepare("SELECT COUNT(*) AS n FROM score_extra WHERE mode = 'abyss'").get().n, 1);
  for (const board of ['Abyss', 'abyss ', 'abyss-1', 'abyss-2026-12-21']) assert.equal((await h.call('GET', '/v1/leaderboard/top?board=' + encodeURIComponent(board))).status, 400, board);
});

test('2.2 A: an abyss run over v1 gets 422 „path“ (a depth is a v2 marker); over v2 the judge fails closed – „abyss“ and „score“, „version“ only from MIN_VERSION; a weekly or relic run with a depth is refused', async () => {
  const h = setupWeek();
  const raw = h.env.DB.raw;
  const a = await register(h, 'Falscher_Abstieg');
  for (const over of [{ mode: 'abyss' }, { depth: 5 }, { mode: 'abyss', depth: 5, zoneIndex: 3, heat: 0 }]) {
    const res = await h.call('POST', '/v1/scores', { key: a.key, body: { run: run({ endedAt: TW, ...over }) } });
    assert.deepEqual([res.status, res.body.error, res.body.api], [422, 'path', 2], JSON.stringify(over));
  }
  assert.equal((await h.call('POST', '/v1/scores', { key: a.key, body: { run: abyssRun(3) } })).body.error, 'path');
  // a v1 run with an empty depth is no abyss run (null is no marker)
  const plain = await h.call('POST', '/v1/scores', { key: a.key, body: { run: run({ endedAt: TW, depth: null }) } });
  assert.deepEqual([plain.status, Object.keys(plain.body.boards)], [200, ['alltime']]);
  const b = await register(h, 'Abstieg_Pruefung');
  const cases = [
    [{ depth: 0 }, 'abyss', 'depth 0'],
    [{ depth: 2.5 }, 'abyss', 'no whole depth'],
    [{ depth: ABYSS_LIMITS.depthMax + 1, time: 120 * ABYSS_LIMITS.depthMax + 60 }, 'abyss', 'deeper than possible'],
    [{ time: ABYSS_LIMITS.timeMax + 1 }, 'abyss', 'longer than 4 hours'],
    [{ zoneIndex: 2 }, 'abyss', 'another zone'],
    [{ heat: 1 }, 'abyss', 'heat'],
    [{ daily: true, day: dayOf(TW) }, 'abyss', 'as a daily'],
    [{ relic: 'glass' }, 'abyss', 'with a relic'],
    [{ relic: undefined }, 'abyss', 'no relic field (the worker binds it)'],
    [{ week: WEEK }, 'abyss', 'with a week'],
    [{ mutators: [] }, 'abyss', 'with mutators'],
    [{ time: 120 * 6 - 3 }, 'abyss', 'depth 7 before its clock'],
    [{ bossKilled: false }, 'abyss', 'past depth 5 without its boss'],
    [{ miniBossKills: 6 }, 'abyss', 'more mini-bosses than came'],
    [{ extracted: true }, 'abyss', 'out at depth 7 – no golden portal there'],
    [{ score: 70781 }, 'score', 'a value off by one'],
    [{ score: runScore(abyssRun(7)) }, 'score', 'the points of a normal run'],
  ];
  for (const [over, error, label] of cases) {
    const res = await h.call('POST', '/v2/scores', { key: b.key, body: { run: abyssRun(7, over) } });
    assert.deepEqual([res.status, res.body.error], [422, error], label);
  }
  // a run of the other v2 modes with a depth: refused as what it claims to be
  assert.equal((await h.call('POST', '/v2/scores', { key: b.key, body: { run: weeklyRun(WEEK, { depth: 3 }) } })).body.error, 'week');
  assert.equal((await h.call('POST', '/v2/scores', { key: b.key, body: { run: relicRun('glass', { depth: 3 }) } })).body.error, 'relic');
  // 'version': a missing or malformed one, or one below MIN_VERSION – nothing of the mode
  assert.equal((await h.call('POST', '/v2/scores', { key: b.key, body: { run: abyssRun(7, { version: undefined }) } })).body.error, 'version');
  h.env.MIN_VERSION = '2.3.1';
  assert.equal((await h.call('POST', '/v2/scores', { key: b.key, body: { run: abyssRun(7) } })).body.error, 'version');
  delete h.env.MIN_VERSION;
  // 2.3 B: an abyss run of 2.2 (the old, easier abyss) – 422 'abyss', never 'version' (the 2.2 client drops it silently)
  for (const version of ['2.2.0', '2.2.1']) {
    const old = await h.call('POST', '/v2/scores', { key: b.key, body: { run: abyssRun(7, { version }) } });
    assert.deepEqual([old.status, old.body.error], [422, 'abyss'], version);
  }
  assert.equal(raw.prepare('SELECT COUNT(*) AS n FROM scores WHERE player_id = ?').get(b.body.playerId).n, 0, 'nothing written');
  // the honest one passes – exiting through depth 6's golden portal too
  const ok = await h.call('POST', '/v2/scores', { key: b.key, body: { run: abyssRun(6, { extracted: true, time: 690 }) } });
  assert.deepEqual([ok.status, ok.body.flagged, Object.keys(ok.body.boards)], [200, false, ['abyss']], JSON.stringify(ok.body));
});

test('2.2 A: ranks on the abyss board hold across depths – the deeper run first, on the same depth the longer time; the same place as counting every entry ahead', async () => {
  const h = setupWeek();
  const raw = h.env.DB.raw;
  // through the worker: five players, depth first, then time
  const runs = [
    ['Tief_Drei', abyssRun(3, { time: 300 })], // 30.300
    ['Tief_Drei_Lang', abyssRun(3, { time: 340 })], // 30.340: the same depth, longer
    ['Tief_Zwoelf', abyssRun(12, { time: 1500, miniBossKills: 7 })], // 121.500
    ['Tief_Acht', abyssRun(8, { time: 3500 })], // 83.500: 42 minutes longer than depth 9 below, still behind it
    ['Tief_Neun', abyssRun(9, { time: 960 })], // 90.960
  ];
  const keys = {};
  for (const [name, r] of runs) {
    const p = await register(h, name);
    keys[name] = p.key;
    const res = await h.call('POST', '/v2/scores', { key: p.key, body: { run: r } });
    assert.equal(res.status, 200, name + ' ' + JSON.stringify(res.body));
    assert.equal(res.body.flagged, false, name);
  }
  assert.equal(runs[3][1].score, 83500);
  h.tick(61);
  const order = ['Tief_Zwoelf', 'Tief_Neun', 'Tief_Acht', 'Tief_Drei_Lang', 'Tief_Drei'];
  const top = await h.call('GET', '/v1/leaderboard/top?board=abyss');
  assert.deepEqual(top.body.entries.map((e) => e.name), order);
  for (const [i, name] of order.entries()) assert.equal((await h.call('GET', '/v1/leaderboard/me?board=abyss', { key: keys[name] })).body.rank, i + 1, name);
  // a deeper run moves the player up; a shallower one later leaves the best as it was
  h.tick(21);
  const up = await h.call('POST', '/v2/scores', { key: keys.Tief_Drei, body: { run: abyssRun(11, { time: 1400, miniBossKills: 8 }) } });
  assert.deepEqual([up.body.boards.abyss.improved, up.body.boards.abyss.rank], [true, 2]);
  h.tick(21);
  const down = await h.call('POST', '/v2/scores', { key: keys.Tief_Drei, body: { run: abyssRun(2) } });
  assert.deepEqual([down.body.boards.abyss.improved, down.body.boards.abyss.best], [false, 111400]);
  // a full board straight into the tables: depths 1–60, every time of a depth, the longest time a value can hold
  // (9.999 s), ties and a cluster inside one 10-point range (fewer than its 50 counted one by one) – the summed ranks
  // are exact
  let x = 11;
  const rnd = () => (x = (x * 48271) % 2147483647) / 2147483647;
  const values = [];
  for (let i = 0; i < 700; i++) values.push(i % 5 === 0 ? (1 + (i % 60)) * 10000 + 9999 : i % 23 === 1 ? 150000 + (i % 3) : (1 + Math.floor(rnd() * 60)) * 10000 + Math.floor(rnd() * 10000));
  const filled = fill(raw, values.length, (i) => values[i], { board: 'abyss', prefix: 'a', at: (i) => TW - 86400000 + (i % 40) * 1000 });
  h.tick(61);
  const total = raw.prepare("SELECT COUNT(*) AS n FROM best_scores WHERE board = 'abyss'").get().n;
  let checked = 0;
  for (let i = 0; i < filled.length; i += 7) {
    const id = `a-${String(i).padStart(6, '0')}`;
    const r = raw.prepare("SELECT best_score AS s, best_at AS t FROM best_scores WHERE board = 'abyss' AND player_id = ?").get(id);
    const want = raw.prepare("SELECT COUNT(*) AS n FROM best_scores WHERE board = 'abyss' AND (best_score > ?1 OR (best_score = ?1 AND (best_at < ?2 OR (best_at = ?2 AND player_id < ?3))))").get(r.s, r.t, id).n + 1;
    const me = await h.call('GET', '/v1/leaderboard/me?board=abyss', { key: filled[i] });
    assert.deepEqual([me.body.rank, me.body.total], [want, total], `player ${i} with ${r.s}`);
    checked++;
  }
  assert.ok(checked >= 100, checked + ' ranks checked');
  assert.equal(bucketDrift(raw), 0, 'the counts per range are those of best_scores');
});

test('2.2 A: a flagged abyss run (too deep, too many kills or levels, too long, a clock ahead) is stored but stays off the board', async () => {
  const h = setupWeek();
  const raw = h.env.DB.raw;
  const deep = ABYSS_LIMITS.depthFlag + 1; // 27: its clock 46:40, below the long run (60:00)
  const cases = [
    [abyssRun(deep, { miniBossKills: 20 }), ABYSS_FLAG.DEPTH, 'deeper than depthFlag'],
    [abyssRun(7, { kills: 50000 }), FLAG.KILL_RATE, 'kills above the line'],
    [abyssRun(7, { level: 120 }), FLAG.LEVEL_RATE, 'a level above the line'],
    [abyssRun(ABYSS_LIMITS.depthFlag, { time: ABYSS_LIMITS.longRun + 60, miniBossKills: 20 }), FLAG.LONG_RUN, 'longer than longRun'],
    [abyssRun(7, { endedAt: TW + 2 * 86400000 }), FLAG.CLOCK, 'ended two days ahead'],
  ];
  assert.equal(ABYSS_FLAG.DEPTH, 128);
  for (const [r, flag, label] of cases) {
    const p = await register(h, 'Markiert_' + flag);
    const res = await h.call('POST', '/v2/scores', { key: p.key, body: { run: r } });
    assert.equal(res.status, 200, label + ' ' + JSON.stringify(res.body));
    assert.deepEqual([res.body.flagged, res.body.boards.abyss.rank, res.body.boards.abyss.improved], [true, null, false], label);
    assert.equal(raw.prepare('SELECT flags FROM scores WHERE run_id = ?').get(r.runId).flags, flag, label);
    assert.deepEqual(boardsOf(h, p.body.playerId), [], label + ': on no board');
    assert.deepEqual(extraOf(h, p.body.playerId), [{ mode: 'abyss', week: null, mutators: null, relic: null }], label);
  }
  const top = await h.call('GET', '/v1/leaderboard/top?board=abyss');
  assert.deepEqual(top.body.entries, [], 'none of them on the list');
});

test('2.2 A: the moderation SQL of backend/README.md for abyss runs – releasing one puts it on „abyss“ only, unbanning puts back the abyss best and never an abyss run on ALLZEIT, the list of held-back abyss runs decodes depth and time, the e-mail deletion check compares an abyss run only with abyss runs', async () => {
  const h = setup();
  const raw = h.env.DB.raw;
  const blocks = [...readFileSync(new URL('../backend/README.md', import.meta.url), 'utf8').matchAll(/```sql\n([\s\S]*?)```/g)].map((m) => m[1]);
  const blockOf = (marker) => {
    const found = blocks.filter((b) => b.trim().startsWith(marker));
    assert.equal(found.length, 1, 'one block ' + marker);
    return found[0]
      .split(/;\s*(?:\n|$)/)
      .map((part) => part.split('\n').filter((l) => !l.trim().startsWith('--')).join('\n').trim())
      .filter(Boolean);
  };
  const runBlock = (marker, id) => {
    for (const sql of blockOf(marker)) raw.prepare(sql).run(...Array((sql.match(/\?/g) || []).length).fill(id));
  };
  let seq = 0;
  const T = h.now;
  /** A judged run as the worker stores it; abyss: true adds its marker row (mode 'abyss', the rest null). */
  const add = (playerId, score, { flags = 0, abyss = false, at = T + ++seq * 1000 } = {}) => {
    const r = raw
      .prepare("INSERT INTO scores (player_id, run_id, score, zone, character, heat, time_s, kills, level, mini_bosses, boss, extracted, daily_day, version, flags, ended_at, created_at) VALUES (?, ?, ?, ?, 'vex', 0, ?, 100, 10, 0, 0, 0, NULL, '2.2.0', ?, ?, ?)")
      .run(playerId, 'run-' + seq, score, abyss ? 3 : 0, abyss ? score % 10000 : 300, flags, at, at);
    const id = Number(r.lastInsertRowid);
    if (abyss) raw.prepare("INSERT INTO score_extra (score_id, mode, week, mutators, relic) VALUES (?, 'abyss', NULL, NULL, NULL)").run(id);
    return id;
  };
  const bests = (playerId) =>
    Object.fromEntries(raw.prepare('SELECT board, best_score, score_id FROM best_scores WHERE player_id = ? ORDER BY board').all(playerId).map((r) => [r.board, [r.best_score, r.score_id]]));
  // releasing: a held-back abyss run (flag 128) goes on 'abyss', never on ALLZEIT
  const a = (await register(h, 'Abgrund_Frei')).body.playerId;
  const deep = add(a, 350420, { flags: ABYSS_FLAG.DEPTH, abyss: true });
  const normal = add(a, 2000, { flags: 64 });
  // the list of held-back abyss runs: depth and seconds from the value, the normal run not in it
  const [heldSql] = blockOf('-- Abgrund-Runs');
  assert.deepEqual(raw.prepare(heldSql).all().map((r) => [r.score_id, r.tiefe, r.sekunden, r.flags]), [[deep, 35, 420, 128]]);
  for (const id of [deep, normal]) runBlock('-- Freigeben', id);
  assert.deepEqual(bests(a), { abyss: [350420, deep], alltime: [2000, normal] });
  assert.deepEqual(raw.prepare(heldSql).all(), [], 'released: no longer held back');
  // unbanning: the abyss best on 'abyss' (a held-back deeper one never), ALLZEIT from the normal runs only
  const b = (await register(h, 'Abgrund_Gesperrt')).body.playerId;
  const bn = add(b, 1500);
  const ba = add(b, 90000, { abyss: true });
  add(b, 80000, { abyss: true });
  add(b, 95000, { abyss: true, flags: ABYSS_FLAG.DEPTH }); // still held back
  raw.prepare('UPDATE players SET banned = 1 WHERE player_id = ?').run(b);
  raw.prepare('DELETE FROM best_scores WHERE player_id = ?').run(b);
  runBlock('-- Entsperren', b);
  assert.deepEqual(bests(b), { abyss: [90000, ba], alltime: [1500, bn] });
  h.tick(61);
  const top = await h.call('GET', '/v1/leaderboard/top?board=abyss');
  assert.deepEqual(top.body.entries.map((e) => [e.name, e.score, e.zoneIndex]), [['Abgrund_Frei', 350420, 3], ['Abgrund_Gesperrt', 90000, 3]]);
  assert.deepEqual((await h.call('GET', '/v1/leaderboard/top')).body.entries.map((e) => [e.name, e.score]), [['Abgrund_Frei', 2000], ['Abgrund_Gesperrt', 1500]]);
  // deleting by e-mail: only runs that never stood on a list may prove the account – an abyss run stood on 'abyss'
  // alone, a normal run on ALLZEIT alone (the old check let an earlier abyss run hide a normal best and the other way round)
  const c = (await register(h, 'Abgrund_Loeschen')).body.playerId;
  add(c, 50000); // ALLZEIT best
  add(c, 20100, { abyss: true }); // the first abyss run: the abyss best, public – below the normal run's points
  add(c, 80900, { abyss: true }); // a deeper abyss best
  const n2 = add(c, 40000); // below the ALLZEIT best: never on a list
  const a2 = add(c, 70500, { abyss: true }); // below the abyss best: never on a list
  add(c, 60000); // a new ALLZEIT best – below the abyss best's value, but that never stood on ALLZEIT
  const held = add(c, 120060, { abyss: true, flags: FLAG.KILL_RATE }); // held back: never on a list
  const [checkSql] = blockOf('SELECT s.created_at, s.score, s.time_s');
  const listed = raw.prepare(checkSql).all('abgrund_loeschen');
  const scoreOf = (id) => raw.prepare('SELECT score FROM scores WHERE score_id = ?').get(id).score;
  assert.deepEqual(listed.map((r) => [r.score, r.mode]), [[scoreOf(held), 'abyss'], [scoreOf(a2), 'abyss'], [scoreOf(n2), null]], 'newest first: the held-back run, the abyss run below its best, the normal run below its best');
});
