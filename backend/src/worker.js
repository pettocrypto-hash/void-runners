// VOID RUNNERS global leaderboard – Cloudflare Worker (PLAN-LEADERBOARD.md §2–§4). JSON over HTTPS,
// version path /v1, the D1 database as binding env.DB (no key in the game or the repo).
//
//   GET    /v1/names/{name}              → { available, reason }            name hint (rate limited)
//   POST   /v1/players   { key, name }   → { playerId, name }               register (idempotent per key)
//   GET    /v1/players/me                → { playerId, name, renamedAt }    auth
//   PATCH  /v1/players/me { name }       → { playerId, name }               rename, at most every 30 days
//   DELETE /v1/players/me                → { deleted: true }                account + every result (Google Play)
//   POST   /v1/scores    { run }         → { duplicate, flagged, boards: { alltime: { rank, best, improved,
//                                            previous, gapUp }, 'daily-…'? } }
//   GET    /v1/leaderboard/top?board=&n= → { board, entries: [{ rank, name, score, characterId, zoneIndex }] }
//   GET    /v1/leaderboard/me?board=     → { board, rank, best, gapUp, total }   auth
//
// Auth: "Authorization: Bearer <device key>" (43-character base64url, 256 bit, made on the device);
// the server stores only its SHA-256. Errors: { error } with 400 (format), 401 (auth), 403
// (banned), 404, 409 (name taken / rename too soon), 422 (run rejected), 429 (rate limit,
// retryAfter s), 500. The game never depends on an answer (offline outbox, src/services/online-board.js).
//
// env: DB (D1), ALLOWED_ORIGINS ("https://a.example,https://localhost" – CORS; '*' only for local
// tests), MIN_VERSION (oldest accepted game version, optional), RATE_SALT (secret, optional: salts
// the IP hash of the rate limits).
import { NAME_MAX, boardsFor, checkName, checkRun, isBoard, normalizeName } from '../../src/meta/ranking.js';

const KEY_RE = /^[A-Za-z0-9_-]{43}$/;
const RENAME_EVERY_MS = 30 * 86400000;
const TOP_MAX = 100;
const LIMITS = {
  name: { n: 2, s: 1 }, // name checks per IP and second
  register: { n: 5, s: 3600 }, // registrations per IP and hour
  submit: { n: 1, s: 20 }, // results per player and 20 s …
  submitDay: { n: 300, s: 86400 }, // … and per day
  read: { n: 60, s: 60 }, // list reads per IP and minute
};

export default {
  async fetch(request, env, ctx) {
    try {
      return await handle(request, env, ctx);
    } catch (err) {
      return json(500, { error: 'server' }, cors(request, env));
    }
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
  if (Math.random() < 0.02) sweep(db, now); // expired rate-limit rows

  // GET /v1/names/{name}
  let m = /^\/v1\/names\/([^/]{1,64})$/.exec(path);
  if (m && request.method === 'GET') {
    const who = await ipKey(request, env);
    if (!(await allow(db, 'name', who, LIMITS.name, now))) return limited(head, LIMITS.name.s);
    let name;
    try {
      name = decodeURIComponent(m[1]);
    } catch {
      return json(400, { error: 'format' }, head);
    }
    const c = checkName(name);
    if (!c.ok) return json(200, { available: false, reason: c.reason }, head);
    const row = await db.prepare('SELECT 1 AS x FROM players WHERE normalized_username = ?').bind(normalizeName(name)).first();
    return json(200, { available: !row, reason: row ? 'taken' : null }, head);
  }

  // POST /v1/players
  if (path === '/v1/players' && request.method === 'POST') {
    const body = await readJson(request);
    if (!body || typeof body.key !== 'string' || !KEY_RE.test(body.key)) return json(400, { error: 'format' }, head);
    const keyHash = await sha256(body.key);
    const existing = await db.prepare('SELECT player_id, username, banned FROM players WHERE key_hash = ?').bind(keyHash).first();
    if (existing) {
      // the same device again (a lost answer, a reinstall with a backup): its account, not a new one
      if (existing.banned) return json(403, { error: 'banned' }, head);
      return json(200, { playerId: existing.player_id, name: existing.username, existing: true }, head);
    }
    const c = checkName(body.name);
    if (!c.ok) return json(400, { error: 'name', reason: c.reason }, head);
    const who = await ipKey(request, env);
    if (!(await allow(db, 'register', who, LIMITS.register, now))) return limited(head, LIMITS.register.s);
    const playerId = crypto.randomUUID();
    try {
      await db
        .prepare('INSERT INTO players (player_id, key_hash, username, normalized_username, created_at) VALUES (?, ?, ?, ?, ?)')
        .bind(playerId, keyHash, body.name, normalizeName(body.name), now)
        .run();
    } catch (err) {
      // the UNIQUE index decides two registrations of one name at the same time: one wins
      if (isUnique(err, 'normalized_username')) return json(409, { error: 'taken' }, head);
      if (isUnique(err, 'key_hash')) {
        const again = await db.prepare('SELECT player_id, username FROM players WHERE key_hash = ?').bind(keyHash).first();
        if (again) return json(200, { playerId: again.player_id, name: again.username, existing: true }, head);
      }
      throw err;
    }
    return json(201, { playerId, name: body.name }, head);
  }

  // /v1/players/me
  if (path === '/v1/players/me') {
    const me = await auth(request, db);
    if (!me) return json(401, { error: 'auth' }, head);
    if (request.method === 'GET') return json(200, { playerId: me.player_id, name: me.username, renamedAt: me.renamed_at || null, banned: !!me.banned }, head);
    if (request.method === 'DELETE') {
      await db.batch([
        db.prepare('DELETE FROM best_scores WHERE player_id = ?').bind(me.player_id),
        db.prepare('DELETE FROM scores WHERE player_id = ?').bind(me.player_id),
        db.prepare('DELETE FROM players WHERE player_id = ?').bind(me.player_id),
      ]);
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
        await db
          .prepare('UPDATE players SET username = ?, normalized_username = ?, renamed_at = ? WHERE player_id = ?')
          .bind(name, normalizeName(name), now, me.player_id)
          .run();
      } catch (err) {
        if (isUnique(err, 'normalized_username')) return json(409, { error: 'taken' }, head);
        throw err;
      }
      return json(200, { playerId: me.player_id, name }, head);
    }
    return json(405, { error: 'method' }, head);
  }

  // POST /v1/scores
  if (path === '/v1/scores' && request.method === 'POST') {
    const me = await auth(request, db);
    if (!me) return json(401, { error: 'auth' }, head);
    if (me.banned) return json(403, { error: 'banned' }, head);
    const body = await readJson(request);
    const run = body && body.run;
    const verdict = checkRun(run, { now, minVersion: typeof env.MIN_VERSION === 'string' ? env.MIN_VERSION : undefined });
    if (!verdict.ok) return json(422, { error: verdict.error }, head);
    // a run that is already there: the same answer again, never a second entry (and no rate limit)
    const dup = await db.prepare('SELECT score_id FROM scores WHERE player_id = ? AND run_id = ?').bind(me.player_id, run.runId).first();
    if (dup) return json(200, { duplicate: true, flagged: false, boards: await standings(db, me.player_id, boardsFor(run, now), null) }, head);
    if (!(await allow(db, 'submit', me.player_id, LIMITS.submit, now))) return limited(head, LIMITS.submit.s);
    if (!(await allow(db, 'submitDay', me.player_id, LIMITS.submitDay, now))) return limited(head, LIMITS.submitDay.s);
    const ins = await db
      .prepare(
        'INSERT OR IGNORE INTO scores (player_id, run_id, score, zone, character, heat, time_s, kills, level, mini_bosses, boss, extracted, daily_day, version, flags, ended_at, created_at) ' +
          'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      )
      .bind(
        me.player_id, run.runId, verdict.score, run.zoneIndex, run.characterId, run.heat, run.time, run.kills, run.level,
        run.miniBossKills, run.bossKilled ? 1 : 0, run.extracted ? 1 : 0, run.daily ? run.day : null, run.version, verdict.flags,
        Math.floor(run.endedAt), now,
      )
      .run();
    const boards = boardsFor(run, now);
    if (!ins.meta || !ins.meta.changes) {
      return json(200, { duplicate: true, flagged: false, boards: await standings(db, me.player_id, boards, null) }, head);
    }
    const scoreId = ins.meta.last_row_id;
    const previous = {};
    if (verdict.flags === 0) {
      for (const board of boards) {
        const old = await db.prepare('SELECT best_score FROM best_scores WHERE board = ? AND player_id = ?').bind(board, me.player_id).first();
        previous[board] = old ? old.best_score : null;
        // the best only ever rises; on an equal score the earlier record keeps its place
        await db
          .prepare(
            'INSERT INTO best_scores (board, player_id, best_score, best_at, score_id, zone, character) VALUES (?, ?, ?, ?, ?, ?, ?) ' +
              'ON CONFLICT (board, player_id) DO UPDATE SET best_score = excluded.best_score, best_at = excluded.best_at, ' +
              'score_id = excluded.score_id, zone = excluded.zone, character = excluded.character WHERE excluded.best_score > best_scores.best_score',
          )
          .bind(board, me.player_id, verdict.score, now, scoreId, run.zoneIndex, run.characterId)
          .run();
      }
    }
    return json(200, { duplicate: false, flagged: verdict.flags !== 0, boards: await standings(db, me.player_id, boards, verdict.flags === 0 ? { score: verdict.score, previous } : null) }, head);
  }

  // GET /v1/leaderboard/top
  if (path === '/v1/leaderboard/top' && request.method === 'GET') {
    const board = url.searchParams.get('board') || 'alltime';
    if (!isBoard(board)) return json(400, { error: 'board' }, head);
    const n = Math.max(1, Math.min(TOP_MAX, parseInt(url.searchParams.get('n') || '100', 10) || 100));
    const who = await ipKey(request, env);
    if (!(await allow(db, 'read', who, LIMITS.read, now))) return limited(head, LIMITS.read.s);
    const cached = await cacheGet(request);
    if (cached) return withHeaders(cached, head);
    const { results } = await db
      .prepare(
        'SELECT p.username AS name, b.best_score AS score, b.character AS characterId, b.zone AS zoneIndex FROM best_scores b ' +
          'JOIN players p ON p.player_id = b.player_id WHERE b.board = ? AND p.banned = 0 ' +
          'ORDER BY b.best_score DESC, b.best_at ASC, b.player_id ASC LIMIT ?',
      )
      .bind(board, n)
      .all();
    const entries = (results || []).map((r, i) => ({ rank: i + 1, name: r.name, score: r.score, characterId: r.characterId, zoneIndex: r.zoneIndex }));
    const res = json(200, { board, entries, at: now }, { ...head, 'Cache-Control': 'public, max-age=30' });
    cachePut(request, res, ctx);
    return res;
  }

  // GET /v1/leaderboard/me
  if (path === '/v1/leaderboard/me' && request.method === 'GET') {
    const me = await auth(request, db);
    if (!me) return json(401, { error: 'auth' }, head);
    const board = url.searchParams.get('board') || 'alltime';
    if (!isBoard(board)) return json(400, { error: 'board' }, head);
    const s = (await standings(db, me.player_id, [board], null))[board];
    const total = await db
      .prepare('SELECT COUNT(*) AS n FROM best_scores b JOIN players p ON p.player_id = b.player_id WHERE b.board = ? AND p.banned = 0')
      .bind(board)
      .first();
    return json(200, { board, name: me.username, rank: s.rank, best: s.best, gapUp: s.gapUp, total: total ? total.n : 0 }, head);
  }

  return json(404, { error: 'notFound' }, head);
}

/** Rank, best and the gap to the next place up per board (rank null without a visible best). */
async function standings(db, playerId, boards, fresh) {
  const out = {};
  for (const board of boards) {
    const row = await db.prepare('SELECT best_score, best_at FROM best_scores WHERE board = ? AND player_id = ?').bind(board, playerId).first();
    if (!row) {
      out[board] = { rank: null, best: null, improved: false, previous: null, gapUp: null };
      continue;
    }
    const ahead = await db
      .prepare(
        'SELECT COUNT(*) AS n FROM best_scores b JOIN players p ON p.player_id = b.player_id WHERE b.board = ?1 AND p.banned = 0 AND ' +
          '(b.best_score > ?2 OR (b.best_score = ?2 AND (b.best_at < ?3 OR (b.best_at = ?3 AND b.player_id < ?4))))',
      )
      .bind(board, row.best_score, row.best_at, playerId)
      .first();
    const above = await db
      .prepare(
        'SELECT MIN(b.best_score) AS s FROM best_scores b JOIN players p ON p.player_id = b.player_id WHERE b.board = ? AND p.banned = 0 AND b.best_score > ?',
      )
      .bind(board, row.best_score)
      .first();
    const prev = fresh && fresh.previous ? fresh.previous[board] : null;
    out[board] = {
      rank: (ahead ? ahead.n : 0) + 1,
      best: row.best_score,
      improved: !!fresh && (prev === null || fresh.score > prev),
      previous: fresh ? prev : null,
      gapUp: above && above.s !== null && above.s !== undefined ? above.s - row.best_score : null,
    };
  }
  return out;
}

async function auth(request, db) {
  const h = request.headers.get('Authorization') || '';
  const m = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(h);
  if (!m) return null;
  return db.prepare('SELECT player_id, username, renamed_at, banned FROM players WHERE key_hash = ?').bind(await sha256(m[1])).first();
}

/** Fixed-window rate limit: true while `who` stays under rule.n per rule.s seconds. */
async function allow(db, kind, who, rule, now) {
  const win = Math.floor(now / (rule.s * 1000));
  const bucket = `${kind}:${who}:${win}`;
  const row = await db
    .prepare('INSERT INTO rate_limits (bucket, count, expires) VALUES (?, 1, ?) ON CONFLICT (bucket) DO UPDATE SET count = count + 1 RETURNING count')
    .bind(bucket, (win + 1) * rule.s * 1000)
    .first();
  return !row || row.count <= rule.n;
}

function sweep(db, now) {
  try {
    const p = db.prepare('DELETE FROM rate_limits WHERE expires < ?').bind(now).run();
    if (p && typeof p.catch === 'function') p.catch(() => {});
  } catch {
    // best effort
  }
}

/** The caller's IP, hashed (salted with env.RATE_SALT) – the rate limits never store an address. */
async function ipKey(request, env) {
  const ip = request.headers.get('CF-Connecting-IP') || request.headers.get('X-Forwarded-For') || 'local';
  return (await sha256((env.RATE_SALT || 'vr-lb') + '|' + ip)).slice(0, 16);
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

function limited(headers, retryAfter) {
  return json(429, { error: 'rate', retryAfter }, { ...headers, 'Retry-After': String(retryAfter) });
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

export { NAME_MAX };
