// VOID RUNNERS global leaderboard – Cloudflare Worker (PLAN-LEADERBOARD.md §2–§4). JSON over HTTPS,
// version path /v1, the D1 database as binding env.DB (no key in the game or the repo).
//
//   GET    /v1/names/{name}              → { available, reason }            name hint (rate limited)
//   POST   /v1/players   { key, name }   → { playerId, name }               register (idempotent per key)
//   GET    /v1/players/me                → { playerId, name, renamedAt }    auth
//   PATCH  /v1/players/me { name }       → { playerId, name }               rename, at most every 30 days
//   DELETE /v1/players/me                → { deleted: true }                account + every result (Google Play)
//   POST   /v1/scores    { run }         → { duplicate, flagged, boards: { alltime: { rank, best, improved,
//                                            previous, gapUp }, 'daily-…'? } }   rank and gapUp only on a
//                                            board the run improved (else null); a repeated run:
//                                            { duplicate: true, boards: {} } (the first answer had them)
//   GET    /v1/leaderboard/top?board=&n= → { board, entries: [{ rank, name, score, characterId, zoneIndex }], at }
//                                            board: alltime, or the daily of yesterday, today or tomorrow (UTC)
//   GET    /v1/leaderboard/me?board=     → { board, rank, best, gapUp, total }   auth, the same boards
//
// 2.2 C (weekly challenge, PLAN-2.2.md §3; backend/migrations/0003_weekly.sql first):
//   POST   /v2/scores    { run }         → as /v1/scores, for weekly and relic runs only (ranking.js toRunV2 /
//                                            checkRunV2): a weekly run counts on 'weekly-<Monday>' alone, never on
//                                            ALLZEIT; a relic run on 'alltime'. Its markers (mode, week, mutators,
//                                            relic) go into score_extra, in the same batch as its row in scores.
//   POST   /v1/scores with a marker      → 422 { error: 'path' }: such a run never counts as a normal one
//   top, me and both scores answer api: 2 – the game sends /v2 only to a worker that says so (online-board.js)
//   boards: also the week of last week, this week and next week (UTC, from Monday); a week's top list carries its
//   plan row ({ week, seed, characterId, zoneIndex, mutators, minVersion } | null), every entry its relic (or null)
//
// 2.2 A (DER ABGRUND, the endless mode; no migration of its own – 0003 holds it):
//   POST   /v2/scores    { run }         → an abyss run (mode 'abyss', its depth; ranking.js checkAbyssRun) counts on
//                                            'abyss' alone, never on ALLZEIT; score_extra keeps mode 'abyss' (week,
//                                            mutators and relic null). Its score is depth × 10.000 + seconds (≤ 9.999)
//   top / me      board=abyss           → one list for all time, like ALLZEIT (zoneIndex 3 in every entry)
//
// Auth: "Authorization: Bearer <device key>" (43-character base64url, 256 bit, made on the device);
// the server stores only its SHA-256. Errors: { error } with 400 (format), 401 (auth: also a key the
// server no longer knows – a deleted account; the game then offers the registration again), 403
// (banned), 404, 409 (name taken / rename too soon), 422 (run rejected), 429 (rate limit,
// retryAfter s: until the limit's window ends), 500. The game never depends on an answer (offline
// outbox, src/services/online-board.js).
//
// The free D1 quota (5 million rows read and 100.000 written a day, for every player together) – 2.0.1
// audit: one looping client used it up for everyone (a rank counted every entry ahead, a counter row
// per request). Now no request reads more than a few rows unless a D1 counter (BUDGETS, table
// rate_limits) allowed it: a rank reads at most about two hundred rows on any board (rank_buckets), a
// top list is one row of list_cache (both kept by triggers, backend/migrations/0002_quota.sql), and the
// short windows live in the isolate's memory (WINDOWS, no row at all). Writes come only with a
// result, a registration, a rename, a deletion, a counted rank and a list rebuilt after a change.
// tests/lb-backend.test.mjs adds up the day of looping clients on a board of 100.000 entries. What
// no code can protect: the Worker's own free quota of 100.000 requests a day (backend/README.md).
//
// env: DB (D1), ALLOWED_ORIGINS ("https://a.example,https://localhost" – CORS; '*' only for local
// tests), MIN_VERSION (oldest accepted game version, optional; the client declares it, so it only
// keeps honest old builds out), RATE_SALT (secret, optional: salts the IP hash of the rate limits).
// Cron Trigger (wrangler.toml, hourly): deletes expired rate-limit rows and old list snapshots.
import { ABYSS_BOARD, NAME_MAX, boardsFor, checkName, checkRun, checkRunV2, dayOf, isBoard, isV2Run, normalizeName, weekKeyOf, weekPlan } from '../../src/meta/ranking.js';

const KEY_RE = /^[A-Za-z0-9_-]{43}$/;
const DAY_MS = 86400000;
const WEEK_MS = 7 * DAY_MS;
// 2.2 C: the interface this worker serves, in every answer of top, me and scores – 2: it knows /v2/scores
export const API_VERSION = 2;
const RENAME_EVERY_MS = 30 * DAY_MS;
const TOP_MAX = 100;
const TOP_TTL_MS = 30000; // a top list in the isolate's memory and the edge cache: 30 s
const LIST_MAX_AGE_MS = 3600000; // a list snapshot (list_cache): rebuilt after a change in it (triggers), at the latest after an hour
const ME_TTL_MS = 60000; // an own rank in the isolate's memory
const NEAR_MAX = 50; // entries ahead counted one by one in the player's own 10-point range (beyond: estimated)
// D1 counters (rate_limits, the same for every isolate): only for work that writes rows or reads more
// than a handful. A refused request writes nothing: a result or a counted rank has a player's and a
// network's budget, both are read first and counted only when both have room (allowAll).
const BUDGETS = {
  register: { n: 5, s: 3600 }, // registrations per network (IPv4 address, IPv6 /64) and hour
  submitDay: { n: 300, s: 86400 }, // results per player and day …
  submitNet: { n: 300, s: 86400 }, // … and per network and day (a new key costs only a registration)
  rankDay: { n: 150, s: 86400 }, // own ranks counted per player and day (GET /me; a result's rank comes with its submit) …
  rankNet: { n: 600, s: 86400 }, // … and per network and day
};
// Short windows in the isolate's memory: no D1 row at all, but per isolate – a best effort on top of
// BUDGETS, which bound the D1 work on their own.
const WINDOWS = {
  name: [{ n: 2, s: 1 }, { n: 30, s: 60 }], // name checks per network
  read: [{ n: 60, s: 60 }], // list reads per network that reach D1
  post: [{ n: 30, s: 60 }], // POST /v1/scores per player
  dup: [{ n: 10, s: 60 }], // answers to a run that is already there, per player
  submit: [{ n: 1, s: 20 }], // results per player
  me: [{ n: 20, s: 60 }], // own-rank reads per player
};
// D1 counters keyed by the player id: deleted with the account (submit, dup, me: the 2.0.0 worker's)
const PLAYER_KINDS = ['submitDay', 'rankDay', 'submit', 'dup', 'me'];

/** Every statement the worker sends to D1 (exported for the quota proof in tests/lb-backend.test.mjs). */
export const SQL = Object.freeze({
  nameTaken: 'SELECT 1 AS x FROM players WHERE normalized_username = ?',
  byKey: 'SELECT player_id, username, banned FROM players WHERE key_hash = ?',
  register: 'INSERT INTO players (player_id, key_hash, username, normalized_username, created_at) VALUES (?, ?, ?, ?, ?)',
  auth: 'SELECT player_id, username, renamed_at, banned FROM players WHERE key_hash = ?',
  rename: 'UPDATE players SET username = ?, normalized_username = ?, renamed_at = ? WHERE player_id = ?',
  deleteBest: 'DELETE FROM best_scores WHERE player_id = ?',
  // 2.2 C: a run's markers go with the account, before its rows in scores (found through them: the index of UNIQUE
  // (player_id, run_id))
  deleteExtra: 'DELETE FROM score_extra WHERE score_id IN (SELECT score_id FROM scores WHERE player_id = ?)',
  deleteScores: 'DELETE FROM scores WHERE player_id = ?',
  deleteCounters: 'DELETE FROM rate_limits WHERE bucket >= ? AND bucket < ?',
  deletePlayer: 'DELETE FROM players WHERE player_id = ?',
  dup: 'SELECT score_id FROM scores WHERE player_id = ? AND run_id = ?',
  insertScore:
    'INSERT OR IGNORE INTO scores (player_id, run_id, score, zone, character, heat, time_s, kills, level, mini_bosses, boss, extracted, daily_day, version, flags, ended_at, created_at) ' +
    'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
  // 2.2 C: the markers of a /v2 run, in the batch of its insertScore – only for the row this request wrote (its
  // created_at), never for an older one of the same run id
  insertExtra:
    'INSERT OR IGNORE INTO score_extra (score_id, mode, week, mutators, relic) ' +
    'SELECT score_id, ?, ?, ?, ? FROM scores WHERE player_id = ? AND run_id = ? AND created_at = ?',
  best: 'SELECT best_score, best_at FROM best_scores WHERE board = ? AND player_id = ?',
  // the best only ever rises; on an equal score the earlier record keeps its place
  upsertBest:
    'INSERT INTO best_scores (board, player_id, best_score, best_at, score_id, zone, character) VALUES (?, ?, ?, ?, ?, ?, ?) ' +
    'ON CONFLICT (board, player_id) DO UPDATE SET best_score = excluded.best_score, best_at = excluded.best_at, ' +
    'score_id = excluded.score_id, zone = excluded.zone, character = excluded.character WHERE excluded.best_score > best_scores.best_score',
  // The place of (?2 score, ?3 at, ?4 player) on board ?1: the entries ahead summed per score range
  // (rank_buckets: the 10.000-point ranges above its own ?6, the 1000-point ranges above ?7 inside
  // it, the 100-point ranges above ?8 inside that, the 10-point ranges above ?9 inside that – at most
  // about ten rows each) and counted one by one only inside its own 10-point range (at most ?5 of them,
  // the index best_rank), the next higher score (gapUp) and the board's total. At most about two
  // hundred rows, on any board. The range numbers come from rankOf: a bound number may arrive as REAL,
  // and ?2 / 1000 would then be no integer division.
  rank:
    'SELECT (SELECT COALESCE(SUM(n), 0) FROM rank_buckets WHERE board = ?1 AND w = 10000 AND b > ?6) + ' +
    '(SELECT COALESCE(SUM(n), 0) FROM rank_buckets WHERE board = ?1 AND w = 1000 AND b > ?7 AND b < (?6 + 1) * 10) + ' +
    '(SELECT COALESCE(SUM(n), 0) FROM rank_buckets WHERE board = ?1 AND w = 100 AND b > ?8 AND b < (?7 + 1) * 10) + ' +
    '(SELECT COALESCE(SUM(n), 0) FROM rank_buckets WHERE board = ?1 AND w = 10 AND b > ?9 AND b < (?8 + 1) * 10) AS above, ' +
    '(SELECT COUNT(*) FROM (SELECT 1 FROM best_scores WHERE board = ?1 AND best_score > ?2 AND best_score < (?9 + 1) * 10 LIMIT ?5)) AS near, ' +
    '(SELECT COUNT(*) FROM (SELECT 1 FROM best_scores WHERE board = ?1 AND best_score = ?2 AND best_at < ?3 LIMIT ?5)) + ' +
    '(SELECT COUNT(*) FROM (SELECT 1 FROM best_scores WHERE board = ?1 AND best_score = ?2 AND best_at = ?3 AND player_id < ?4 LIMIT ?5)) AS ties, ' +
    '(SELECT n FROM rank_buckets WHERE board = ?1 AND w = 10 AND b = ?9) AS here, ' +
    '(SELECT best_score FROM best_scores WHERE board = ?1 AND best_score > ?2 ORDER BY best_score ASC LIMIT 1) AS up, ' +
    '(SELECT n FROM rank_buckets WHERE board = ?1 AND w = 0 AND b = 0) AS total',
  total: 'SELECT n FROM rank_buckets WHERE board = ? AND w = 0 AND b = 0',
  // the join keeps a banned player out even if the ban left a best_scores row (backend/README.md); 2.2 C: the
  // relic of the entry's run (score_extra by its primary key, null for every other run)
  top:
    'SELECT p.username AS name, b.best_score AS score, b.character AS characterId, b.zone AS zoneIndex, e.relic AS relic FROM best_scores b ' +
    'JOIN players p ON p.player_id = b.player_id LEFT JOIN score_extra e ON e.score_id = b.score_id WHERE b.board = ? AND p.banned = 0 ' +
    'ORDER BY b.best_score DESC, b.best_at ASC, b.player_id ASC LIMIT ?',
  listGet: 'SELECT body, at, gen FROM list_cache WHERE board = ?',
  listNew: "INSERT INTO list_cache (board, body, floor, at, gen) VALUES (?, '', 0, 0, 0) ON CONFLICT (board) DO NOTHING",
  listGen: 'SELECT gen FROM list_cache WHERE board = ?',
  listPut: 'UPDATE list_cache SET body = ?, floor = ?, at = ? WHERE board = ? AND gen = ?',
  allow: 'INSERT INTO rate_limits (bucket, count, expires) VALUES (?, 1, ?) ON CONFLICT (bucket) DO UPDATE SET count = count + 1 WHERE count < ? RETURNING count',
  counts: 'SELECT bucket, count FROM rate_limits WHERE bucket IN (?, ?)', // allowAll: the two budgets of one request
  sweep: 'DELETE FROM rate_limits WHERE expires < ?',
  // the dailies before yesterday and (2.2 C) the weeks before last week
  sweepLists: "DELETE FROM list_cache WHERE (board LIKE 'daily-%' AND board < ?1) OR (board LIKE 'weekly-%' AND board < ?2)",
});

export default {
  async fetch(request, env, ctx) {
    try {
      return await handle(request, env, ctx);
    } catch (err) {
      return json(500, { error: 'server' }, cors(request, env));
    }
  },
  // the hourly Cron Trigger: expired counters are deleted within an hour, also when nobody plays (the
  // privacy policy says so); requests never sweep – a full scan of rate_limits on 2 % of them read
  // more rows than the counting itself
  async scheduled(event, env, ctx) {
    const p = sweep(env.DB, event && typeof event.scheduledTime === 'number' ? event.scheduledTime : Date.now());
    if (ctx && typeof ctx.waitUntil === 'function') ctx.waitUntil(p);
    else await p;
  },
};

/** The request router (exported for the tests and the local dev server). opts.now: a fixed clock. */
export async function handle(request, env, ctx, opts) {
  const now = opts && typeof opts.now === 'number' ? opts.now : Date.now();
  const head = cors(request, env);
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: head });
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, '');
  const db = env.DB;
  const mem = memOf(db);

  // GET /v1/names/{name}
  let m = /^\/v1\/names\/([^/]{1,64})$/.exec(path);
  if (m && request.method === 'GET') {
    const over = hit(mem, 'name', await ipKey(request, env), WINDOWS.name, now);
    if (over) return limited(head, over, now);
    let name;
    try {
      name = decodeURIComponent(m[1]);
    } catch {
      return json(400, { error: 'format' }, head);
    }
    const c = checkName(name);
    if (!c.ok) return json(200, { available: false, reason: c.reason }, head);
    const row = await db.prepare(SQL.nameTaken).bind(normalizeName(name)).first();
    return json(200, { available: !row, reason: row ? 'taken' : null }, head);
  }

  // POST /v1/players
  if (path === '/v1/players' && request.method === 'POST') {
    const body = await readJson(request);
    if (!body || typeof body.key !== 'string' || !KEY_RE.test(body.key)) return json(400, { error: 'format' }, head);
    const keyHash = await sha256(body.key);
    const existing = await db.prepare(SQL.byKey).bind(keyHash).first();
    if (existing) {
      // the same device again (a lost answer, a reinstall with a backup): its account, not a new one
      if (existing.banned) return json(403, { error: 'banned' }, head);
      return json(200, { playerId: existing.player_id, name: existing.username, existing: true }, head);
    }
    const c = checkName(body.name);
    if (!c.ok) return json(400, { error: 'name', reason: c.reason }, head);
    if (!(await allow(db, mem, 'register', await ipKey(request, env), BUDGETS.register, now))) return limited(head, BUDGETS.register, now);
    const playerId = crypto.randomUUID();
    try {
      await db.prepare(SQL.register).bind(playerId, keyHash, body.name, normalizeName(body.name), now).run();
    } catch (err) {
      // the UNIQUE index decides two registrations of one name at the same time: one wins
      if (isUnique(err, 'normalized_username')) return json(409, { error: 'taken' }, head);
      if (isUnique(err, 'key_hash')) {
        const again = await db.prepare(SQL.byKey).bind(keyHash).first();
        if (again) return json(200, { playerId: again.player_id, name: again.username, existing: true }, head);
      }
      throw err;
    }
    return json(201, { playerId, name: body.name }, head);
  }

  // /v1/players/me
  if (path === '/v1/players/me') {
    const me = await auth(request, db, mem, now, request.method !== 'GET');
    if (!me) return json(401, { error: 'auth' }, head);
    if (request.method === 'GET') return json(200, { playerId: me.player_id, name: me.username, renamedAt: me.renamed_at || null, banned: !!me.banned }, head);
    if (request.method === 'DELETE') {
      // everything with the player id: the account, every result and its rate-limit counters (as
      // konto-loeschen.html lists it; before, the counters kept the id up to a day)
      await db.batch([
        db.prepare(SQL.deleteBest).bind(me.player_id),
        db.prepare(SQL.deleteExtra).bind(me.player_id), // 2.2 C: before scores – it finds them through scores
        db.prepare(SQL.deleteScores).bind(me.player_id),
        ...PLAYER_KINDS.map((kind) => db.prepare(SQL.deleteCounters).bind(`${kind}:${me.player_id}:`, `${kind}:${me.player_id};`)),
        db.prepare(SQL.deletePlayer).bind(me.player_id),
      ]);
      memoClear(mem); // this isolate's lists drop the name at once (other isolates and the edge cache: ≤ 30 s)
      mem.auth.clear();
      return json(200, { deleted: true }, head);
    }
    if (request.method === 'PATCH') {
      if (me.banned) return json(403, { error: 'banned' }, head);
      const body = await readJson(request);
      const name = body && body.name;
      const c = checkName(name);
      if (!c.ok) return json(400, { error: 'name', reason: c.reason }, head);
      if (name === me.username) return json(200, { playerId: me.player_id, name }, head);
      if (me.renamed_at && now - me.renamed_at < RENAME_EVERY_MS) {
        return json(409, { error: 'tooSoon', retryAfter: Math.ceil((me.renamed_at + RENAME_EVERY_MS - now) / 1000) }, head);
      }
      try {
        await db.prepare(SQL.rename).bind(name, normalizeName(name), now, me.player_id).run();
      } catch (err) {
        if (isUnique(err, 'normalized_username')) return json(409, { error: 'taken' }, head);
        throw err;
      }
      memoClear(mem);
      mem.auth.clear();
      return json(200, { playerId: me.player_id, name }, head);
    }
    return json(405, { error: 'method' }, head);
  }

  // POST /v1/scores · POST /v2/scores (2.2 C: weekly and relic runs – the same auth, windows, budgets and duplicate
  // rule; every answer carries api)
  if ((path === '/v1/scores' || path === '/v2/scores') && request.method === 'POST') {
    const v2 = path === '/v2/scores';
    const reply = (status, body) => json(status, { ...body, api: API_VERSION }, head);
    let me = await auth(request, db, mem, now, false);
    if (!me) return reply(401, { error: 'auth' });
    if (me.banned) return reply(403, { error: 'banned' });
    let over = hit(mem, 'post', me.player_id, WINDOWS.post, now);
    if (over) return limited(head, over, now, true);
    const body = await readJson(request);
    const run = body && body.run;
    const minVersion = typeof env.MIN_VERSION === 'string' ? env.MIN_VERSION : undefined;
    // 2.2 C: a run with a marker of the v2 path never counts as a normal run (risk R1) – never 'version' (2.2 E)
    if (!v2 && isV2Run(run)) return reply(422, { error: 'path' });
    const verdict = v2 ? checkRunV2(run, { now, minVersion }) : checkRun(run, { now, minVersion });
    if (!verdict.ok) return reply(422, { error: verdict.error });
    // a run that is already there (a lost answer is sent again now and then): answered, never a
    // second entry – and without the standings, which the first answer had (before, a loop of
    // repeats counted both boards on every call); known for a minute, a repeat costs no row
    const dupKey = 'dup:' + me.player_id + ':' + run.runId;
    let dup = memoGet(mem, dupKey, now, ME_TTL_MS);
    if (!dup) {
      dup = await db.prepare(SQL.dup).bind(me.player_id, run.runId).first();
      if (dup) memoSet(mem, dupKey, now, true);
    }
    if (dup) {
      over = hit(mem, 'dup', me.player_id, WINDOWS.dup, now);
      if (over) return limited(head, over, now, true);
      return reply(200, { duplicate: true, flagged: false, boards: {} });
    }
    over = hit(mem, 'submit', me.player_id, WINDOWS.submit, now);
    if (over) return limited(head, over, now, true);
    // a write: the account as it is now (a ban or a deletion counts at once, not after AUTH_TTL_MS)
    me = await auth(request, db, mem, now, true);
    if (!me) return reply(401, { error: 'auth' });
    if (me.banned) return reply(403, { error: 'banned' });
    const refused = await allowAll(db, mem, [['submitDay', me.player_id, BUDGETS.submitDay], ['submitNet', await ipKey(request, env), BUDGETS.submitNet]], now);
    if (refused) return limited(head, refused, now, true);
    const insert = db
      .prepare(SQL.insertScore)
      .bind(
        me.player_id, run.runId, verdict.score, run.zoneIndex, run.characterId, run.heat, run.time, run.kills, run.level,
        run.miniBossKills, run.bossKilled ? 1 : 0, run.extracted ? 1 : 0, run.daily ? run.day : null, run.version, verdict.flags,
        Math.floor(run.endedAt), now,
      );
    // 2.2 C: a /v2 run's markers in the same batch – its row in scores never stands without them (moderation tells
    // a weekly run from an ALLZEIT one by them, backend/README.md „Pflege“)
    const weekly = v2 && run.mode === 'weekly';
    const ins = v2
      ? (
          await db.batch([
            insert,
            db
              .prepare(SQL.insertExtra)
              .bind(run.mode, weekly ? run.week : null, weekly ? JSON.stringify(run.mutators) : null, weekly ? null : run.relic, me.player_id, run.runId, now),
          ])
        )[0]
      : await insert.run();
    if (!ins || !ins.meta || !ins.meta.changes) return reply(200, { duplicate: true, flagged: false, boards: {} });
    const scoreId = ins.meta.last_row_id;
    const boards = {};
    for (const board of v2 ? verdict.boards : boardsFor(run, now)) {
      const old = await db.prepare(SQL.best).bind(board, me.player_id).first();
      const previous = old ? old.best_score : null;
      // a flagged run stays out of the lists (stored in scores for its owner and a review)
      if (verdict.flags !== 0 || (previous !== null && verdict.score <= previous)) {
        boards[board] = { rank: null, best: previous, improved: false, previous: verdict.flags === 0 ? previous : null, gapUp: null };
        continue;
      }
      const up = await db.prepare(SQL.upsertBest).bind(board, me.player_id, verdict.score, now, scoreId, run.zoneIndex, run.characterId).run();
      if (!up.meta || !up.meta.changes) {
        // a better best arrived in between (another request of the same player): this one is no record
        boards[board] = { rank: null, best: previous, improved: false, previous, gapUp: null };
        continue;
      }
      memoClear(mem); // the lists and ranks of this isolate follow at once
      // a rank only where the run set a new best – the game needs it for the toast „Neuer Rang …“
      // alone; it is part of the submit's budget
      const s = await rankOf(db, board, verdict.score, now, me.player_id);
      boards[board] = { rank: s.rank, best: verdict.score, improved: true, previous, gapUp: s.gapUp };
    }
    return reply(200, { duplicate: false, flagged: verdict.flags !== 0, boards });
  }

  // GET /v1/leaderboard/top
  if (path === '/v1/leaderboard/top' && request.method === 'GET') {
    const board = url.searchParams.get('board') || 'alltime';
    // the boards the game shows (a device clock may be a day off): a list of any other day would
    // cost a full read every time – and older daily lists are no public archive
    if (!servedBoard(board, now)) return json(400, { error: 'board', api: API_VERSION }, head);
    const n = Math.max(1, Math.min(TOP_MAX, parseInt(url.searchParams.get('n') || '100', 10) || 100));
    const top = { ...head, 'Cache-Control': 'public, max-age=30' };
    // 2.2 C: api, and a week's plan row (from the bundled plan, no row read) – added to the answer, never stored
    // in the list (memory, list_cache). 2.2 C review M1: `now`, the time of this request, too – `at` is when the
    // kept list was built (up to LIST_MAX_AGE_MS old), and the game's date check (main.js serverNow) read it as the
    // server's clock: right after 00:00 UTC an honest device stood in another day or week than a list of 23:30 and
    // was turned down for up to an hour. The edge cache keeps an answer for 30 s, far inside the check's slack.
    const answer = (list) => json(200, { ...firstOf(list, n), ...planOf(board), now, api: API_VERSION }, top);
    // one list per board, whatever n (before, every n was its own cache entry and its own query)
    const kept = memoGet(mem, 'top:' + board, now, TOP_TTL_MS);
    if (kept) return answer(kept);
    const cached = await cacheGet(request);
    if (cached) return withHeaders(cached, head);
    const over = hit(mem, 'read', await ipKey(request, env), WINDOWS.read, now);
    if (over) return limited(head, over, now, true);
    const list = await topList(db, board, now);
    memoSet(mem, 'top:' + board, now, list);
    const res = answer(list);
    cachePut(request, res, ctx);
    return res;
  }

  // GET /v1/leaderboard/me
  if (path === '/v1/leaderboard/me' && request.method === 'GET') {
    const reply = (status, body) => json(status, { ...body, api: API_VERSION }, head); // 2.2 C
    const me = await auth(request, db, mem, now, false);
    if (!me) return reply(401, { error: 'auth' });
    const board = url.searchParams.get('board') || 'alltime';
    if (!servedBoard(board, now)) return reply(400, { error: 'board' }); // as for the lists
    // the same answer for a minute (tabs switched back and forth, AKTUALISIEREN, the hub tile)
    const memoKey = 'me:' + board + ':' + me.player_id;
    const kept = memoGet(mem, memoKey, now, ME_TTL_MS);
    if (kept) return reply(200, kept);
    const over = hit(mem, 'me', me.player_id, WINDOWS.me, now);
    if (over) return limited(head, over, now, true);
    const row = await db.prepare(SQL.best).bind(board, me.player_id).first();
    let s;
    if (!row) {
      const t = await db.prepare(SQL.total).bind(board).first();
      s = { rank: null, best: null, gapUp: null, total: t ? Math.max(0, t.n) : 0 };
    } else {
      const refused = await allowAll(db, mem, [['rankDay', me.player_id, BUDGETS.rankDay], ['rankNet', await ipKey(request, env), BUDGETS.rankNet]], now);
      if (refused) return limited(head, refused, now, true);
      s = { ...(await rankOf(db, board, row.best_score, row.best_at, me.player_id)), best: row.best_score };
    }
    const body = { board, name: me.username, rank: s.rank, best: s.best, gapUp: s.gapUp, total: Math.max(s.total, s.rank || 0) };
    memoSet(mem, memoKey, now, body);
    return reply(200, body);
  }

  return json(404, { error: 'notFound' }, head);
}

/**
 * The rank of a best (score, at) of `playerId` on `board` → { rank, gapUp, total } (SQL.rank: at most
 * about two hundred rows; ≈ 140 at the bottom of 100.000 entries). More than NEAR_MAX entries ahead
 * inside one 10-point range only happen on a board of many thousands: that part is then estimated from
 * the range's count (its place in the range), so the rank is off by less than the range's entries.
 */
async function rankOf(db, board, score, at, playerId) {
  const r =
    (await db
      .prepare(SQL.rank)
      .bind(board, score, at, playerId, NEAR_MAX, Math.floor(score / 10000), Math.floor(score / 1000), Math.floor(score / 100), Math.floor(score / 10))
      .first()) || {};
  const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
  let near = num(r.near) + num(r.ties);
  if (num(r.near) >= NEAR_MAX || num(r.ties) >= NEAR_MAX) {
    const others = Math.max(0, num(r.here) - 1);
    near = Math.min(others, Math.max(near, Math.round((others * (9.5 - (score % 10))) / 10)));
  }
  const rank = num(r.above) + near + 1;
  return { rank, gapUp: typeof r.up === 'number' ? r.up - score : null, total: Math.max(num(r.total), rank) };
}

/** The top list of `board` from its snapshot (one row), rebuilt from best_scores when a change marked it or it is an hour old. */
async function topList(db, board, now) {
  const snap = await db.prepare(SQL.listGet).bind(board).first();
  if (snap && snap.at > 0 && now >= snap.at && now - snap.at < LIST_MAX_AGE_MS) {
    try {
      return JSON.parse(snap.body);
    } catch {
      // rebuilt below
    }
  }
  let gen = snap ? snap.gen : null;
  if (gen === null) {
    // a board's first list: its row first, so a change during the read below marks it (triggers)
    await db.prepare(SQL.listNew).bind(board).run();
    const g = await db.prepare(SQL.listGen).bind(board).first();
    gen = g ? g.gen : 0;
  }
  const { results } = await db.prepare(SQL.top).bind(board, TOP_MAX).all();
  const entries = (results || []).map((r, i) => ({ rank: i + 1, name: r.name, score: r.score, characterId: r.characterId, zoneIndex: r.zoneIndex, relic: r.relic ?? null }));
  const list = { board, entries, at: now };
  const floor = entries.length >= TOP_MAX ? entries[entries.length - 1].score : 0;
  // kept only if nothing changed meanwhile (gen): else the next read builds it again
  await db.prepare(SQL.listPut).bind(JSON.stringify(list), floor, now, board, gen).run();
  return list;
}

const WEEK_BOARD = 'weekly-';

/** 2.2 C: { plan } for a week's board – its row of the plan this worker bundles (null when that week has none); {} for any other board. */
function planOf(board) {
  if (!board.startsWith(WEEK_BOARD)) return {};
  const p = weekPlan(board.slice(WEEK_BOARD.length));
  return { plan: p ? { week: p.week, seed: p.seed, characterId: p.characterId, zoneIndex: p.zoneIndex, mutators: p.mutators, minVersion: p.minVersion } : null };
}

const firstOf = (list, n) => (list.entries.length > n ? { ...list, entries: list.entries.slice(0, n) } : list);

/**
 * alltime, or the daily of yesterday, today or tomorrow (UTC) – the boards the game asks for. 2.2 C: or the week of
 * last week, this week or next week (a device clock a few days off; older weeks are no public archive either). 2.2 A:
 * or the abyss – one board for all time, like ALLZEIT.
 */
function servedBoard(board, now) {
  if (board === 'alltime' || board === ABYSS_BOARD) return true;
  if (!isBoard(board)) return false;
  if (board.startsWith(WEEK_BOARD)) {
    const week = board.slice(WEEK_BOARD.length);
    return week === weekKeyOf(now) || week === weekKeyOf(now - WEEK_MS) || week === weekKeyOf(now + WEEK_MS);
  }
  const day = board.slice('daily-'.length);
  return day === dayOf(now) || day === dayOf(now - DAY_MS) || day === dayOf(now + DAY_MS);
}

/**
 * The account of the request's device key (null: none). A read takes it from the isolate's memory for
 * AUTH_TTL_MS (a loop of reads costs no row); fresh – every write – always asks D1. A key the server
 * does not know is never remembered: right after registering it must work in every isolate.
 */
async function auth(request, db, mem, now, fresh) {
  const m = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(request.headers.get('Authorization') || '');
  if (!m) return null;
  const keyHash = await sha256(m[1]);
  const kept = fresh ? null : mem.auth.get(keyHash);
  if (kept && now >= kept.at && now - kept.at < AUTH_TTL_MS) return kept.row;
  const row = await db.prepare(SQL.auth).bind(keyHash).first();
  if (!row) mem.auth.delete(keyHash);
  else {
    if (mem.auth.size >= AUTH_MAX) mem.auth.clear();
    mem.auth.set(keyHash, { at: now, row });
  }
  return row;
}

/**
 * D1 fixed-window counter: true for the first rule.n requests of `who` per rule.s seconds. Over the
 * limit the counter stays as it is and no row comes back: a refused request writes nothing, so a loop
 * of them cannot use up the free plan's daily writes (it did: every refused request counted on). A
 * refusal is remembered in the isolate until its window ends: the loop then reads no row either.
 */
async function allow(db, mem, kind, who, rule, now) {
  const win = Math.floor(now / (rule.s * 1000));
  const bucket = `${kind}:${who}:${win}`;
  if (mem.full.has(bucket)) return false;
  const row = await db.prepare(SQL.allow).bind(bucket, (win + 1) * rule.s * 1000, rule.n).first();
  if (!row) markFull(mem, bucket);
  return !!row;
}

function markFull(mem, bucket) {
  if (mem.full.size >= HITS_MAX) mem.full.clear(); // the key holds its window: an old one never matches again
  mem.full.set(bucket, true);
}

/**
 * Two budgets of one request – [[kind, who, rule], [kind, who, rule]], the player's and the network's
 * – read first and counted only when both have room (2.0.1 review): a request one of them refuses
 * writes no row for the other, so a full network never spends a player's budget (looping keys on one
 * network wrote half the free D1 writes a day that way) and a player at their own limit never spends
 * the network's that CGNAT neighbours share. → the refusing rule, or null (allowed and counted). Two
 * isolates at the same moment can both pass the read: SQL.allow still stops each counter at its
 * limit, so at worst one request is counted on one budget and refused by the other.
 */
async function allowAll(db, mem, checks, now) {
  const items = checks.map(([kind, who, rule]) => {
    const win = Math.floor(now / (rule.s * 1000));
    return { bucket: `${kind}:${who}:${win}`, expires: (win + 1) * rule.s * 1000, rule };
  });
  for (const it of items) if (mem.full.has(it.bucket)) return it.rule;
  const res = await db.prepare(SQL.counts).bind(items[0].bucket, items[1].bucket).all();
  const counts = new Map(((res && res.results) || []).map((r) => [r.bucket, r.count]));
  for (const it of items) {
    if ((counts.get(it.bucket) || 0) >= it.rule.n) {
      markFull(mem, it.bucket);
      return it.rule;
    }
  }
  for (const it of items) {
    const row = await db.prepare(SQL.allow).bind(it.bucket, it.expires, it.rule.n).first();
    if (!row) {
      markFull(mem, it.bucket);
      return it.rule;
    }
  }
  return null;
}

/**
 * Deletes the expired rate-limit rows and the snapshots of dailies before yesterday and (2.2 C) of weeks before last
 * week (the hourly cron); resolves either way.
 */
async function sweep(db, now) {
  try {
    await db.prepare(SQL.sweep).bind(now).run();
    const week = weekKeyOf(now - WEEK_MS); // a clock with no week deletes no week's list ('weekly-' sorts first)
    await db.prepare(SQL.sweepLists).bind('daily-' + dayOf(now - DAY_MS), WEEK_BOARD + (week || '')).run();
  } catch {
    // best effort: the next sweep tries again
  }
}

/**
 * The network a request comes from: an IPv4 address as it is, an IPv6 address as its /64 (one line
 * or device gets a whole /64 and can pick any address in it – per address, the limits would be void).
 */
export function netOf(ip) {
  const s = String(ip || '').trim().toLowerCase();
  if (!s.includes(':')) return s || 'local';
  const v4 = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/.exec(s);
  if (v4) return v4[1];
  const [head, tail] = s.split('::');
  const h = head ? head.split(':') : [];
  const t = tail === undefined ? null : tail ? tail.split(':') : [];
  const groups = t === null ? h : [...h, ...new Array(Math.max(0, 8 - h.length - t.length)).fill('0'), ...t];
  return groups.slice(0, 4).map((g) => (parseInt(g, 16) || 0).toString(16)).join(':') + '::/64';
}

/** The caller's network (netOf), hashed (salted with env.RATE_SALT) – the rate limits never store an address. */
async function ipKey(request, env) {
  const ip = request.headers.get('CF-Connecting-IP') || String(request.headers.get('X-Forwarded-For') || '').split(',')[0] || 'local';
  return (await sha256((env.RATE_SALT || 'vr-lb') + '|' + netOf(ip))).slice(0, 16);
}

// Per-isolate memory (module scope, keyed by the D1 binding so tests with fresh databases never share
// it): a Worker isolate answers many requests in a row. memo: top lists (TOP_TTL_MS) and own ranks
// (ME_TTL_MS) – read from D1 once per isolate and window, also on workers.dev, where the edge cache
// may not work; writes in this isolate clear it (memoClear), other isolates follow in ≤ 30 s / 60 s.
// hits: the WINDOWS counters. auth: accounts for reads (AUTH_TTL_MS). full: BUDGETS refused in this window.
const memory = new WeakMap();
const MEMO_MAX = 512;
const HITS_MAX = 4096;
const AUTH_MAX = 2048;
const AUTH_TTL_MS = 30000; // a deletion, a ban or a rename reaches the reads of other isolates within this

function memOf(db) {
  if (!db || typeof db !== 'object') return { memo: new Map(), hits: new Map(), auth: new Map(), full: new Map() }; // nothing to key by: no memory
  let m = memory.get(db);
  if (!m) memory.set(db, (m = { memo: new Map(), hits: new Map(), auth: new Map(), full: new Map() }));
  return m;
}

function memoGet(mem, key, now, ttl) {
  const e = mem.memo.get(key);
  return e && now >= e.at && now - e.at < ttl ? e.value : undefined;
}

function memoSet(mem, key, now, value) {
  if (mem.memo.size >= MEMO_MAX) mem.memo.clear(); // never grows without bound
  mem.memo.set(key, { at: now, value });
}

function memoClear(mem) {
  mem.memo.clear();
}

/**
 * Isolate-memory fixed windows: null when `who` may (every rule counts it), else the rule it is over
 * (nothing counts: a refused request uses up nothing). Over HITS_MAX keys the ended windows go, then
 * everything (the BUDGETS in D1 still bound what matters).
 */
function hit(mem, kind, who, rules, now) {
  const keys = rules.map((rule) => `${kind}:${rule.s}:${who}`);
  for (let i = 0; i < rules.length; i++) {
    const e = mem.hits.get(keys[i]);
    if (e && e.win === Math.floor(now / (rules[i].s * 1000)) && e.n >= rules[i].n) return rules[i];
  }
  for (let i = 0; i < rules.length; i++) {
    const win = Math.floor(now / (rules[i].s * 1000));
    const e = mem.hits.get(keys[i]);
    if (e && e.win === win) e.n++;
    else {
      if (mem.hits.size >= HITS_MAX) pruneHits(mem.hits, now);
      mem.hits.set(keys[i], { win, n: 1, until: (win + 1) * rules[i].s * 1000 });
    }
  }
  return null;
}

function pruneHits(hits, now) {
  for (const [k, e] of hits) if (e.until <= now) hits.delete(k);
  if (hits.size >= HITS_MAX) hits.clear();
}

async function sha256(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
}

async function readJson(request) {
  const len = Number(request.headers.get('Content-Length') || 0);
  if (len > 8192) return null;
  try {
    const text = await request.text();
    if (text.length > 8192) return null;
    const v = JSON.parse(text);
    return v && typeof v === 'object' && !Array.isArray(v) ? v : null;
  } catch {
    return null;
  }
}

function isUnique(err, column) {
  const msg = String((err && (err.message || err.cause)) || err);
  return /UNIQUE/i.test(msg) && msg.includes(column);
}

function cors(request, env) {
  const origin = request.headers.get('Origin') || '';
  const allowed = String((env && env.ALLOWED_ORIGINS) || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const h = {
    'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
  if (allowed.includes('*')) h['Access-Control-Allow-Origin'] = '*';
  else if (origin && allowed.includes(origin)) h['Access-Control-Allow-Origin'] = origin;
  return h;
}

function json(status, body, headers) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', ...(headers || {}) } });
}

/** 429 with the seconds until the rule's fixed window ends (not the whole window: a register limit hit late in its hour waits minutes, not an hour). */
function limited(headers, rule, now, withApi) {
  const ms = rule.s * 1000;
  const retryAfter = Math.max(1, Math.ceil(((Math.floor(now / ms) + 1) * ms - now) / 1000));
  const body = withApi ? { error: 'rate', retryAfter, api: API_VERSION } : { error: 'rate', retryAfter }; // 2.2 C: top, me, scores
  return json(429, body, { ...headers, 'Retry-After': String(retryAfter) });
}

function withHeaders(res, headers) {
  const h = new Headers(res.headers);
  for (const [k, v] of Object.entries(headers)) h.set(k, v);
  return new Response(res.body, { status: res.status, headers: h });
}

// the top lists change slowly: the edge cache keeps them 30 s (Workers only; not in local tests)
async function cacheGet(request) {
  if (typeof caches === 'undefined' || !caches.default) return null;
  try {
    return (await caches.default.match(new Request(request.url, { method: 'GET' }))) || null;
  } catch {
    return null;
  }
}

function cachePut(request, res, ctx) {
  if (typeof caches === 'undefined' || !caches.default || !ctx || typeof ctx.waitUntil !== 'function') return;
  try {
    ctx.waitUntil(caches.default.put(new Request(request.url, { method: 'GET' }), res.clone()));
  } catch {
    // best effort
  }
}

export { NAME_MAX, BUDGETS, WINDOWS };
