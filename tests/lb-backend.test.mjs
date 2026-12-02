// Global leaderboard backend (backend/src/worker.js) against a real SQLite (tools/d1-sqlite.mjs –
// D1 is SQLite): the server-side scenarios of the leaderboard brief (PLAN-LEADERBOARD.md §7),
// auth, rate limits, rename, deletion, bans, daily boards, CORS.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { createD1 } from '../tools/d1-sqlite.mjs';
import { handle } from '../backend/src/worker.js';
import { runScore } from '../src/meta/ranking.js';

const SCHEMA = readFileSync(new URL('../backend/schema.sql', import.meta.url), 'utf8');
const T0 = Date.UTC(2026, 11, 2, 12, 0, 0);
const BASE = 'https://lb.test';

function setup() {
  const env = { DB: createD1(SCHEMA), ALLOWED_ORIGINS: 'https://game.test,https://localhost' };
  let now = T0;
  let ip = 0;
  async function call(method, path, { body, key, origin, from } = {}) {
    const headers = { 'CF-Connecting-IP': from || `10.0.0.${(ip++ % 200) + 1}` };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (key) headers.Authorization = 'Bearer ' + key;
    if (origin) headers.Origin = origin;
    const res = await handle(new Request(BASE + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }), env, null, { now });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null, headers: res.headers };
  }
  return {
    env,
    call,
    tick(s) {
      now += s * 1000;
    },
    get now() {
      return now;
    },
  };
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

async function register(h, name, key = newKey()) {
  const r = await h.call('POST', '/v1/players', { body: { key, name } });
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
