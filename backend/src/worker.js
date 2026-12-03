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
//                                            board the run improved (else null), a repeated run: all
//   GET    /v1/leaderboard/top?board=&n= → { board, entries: [{ rank, name, score, characterId, zoneIndex }] }
//   GET    /v1/leaderboard/me?board=     → { board, rank, best, gapUp, total }   auth
//
// Auth: "Authorization: Bearer <device key>" (43-character base64url, 256 bit, made on the device);
// the server stores only its SHA-256. Errors: { error } with 400 (format), 401 (auth: also a key the
// server no longer knows – a deleted account; the game then offers the registration again), 403
// (banned), 404, 409 (name taken / rename too soon), 422 (run rejected), 429 (rate limit,
// retryAfter s: until the limit's window ends), 500. The game never depends on an answer (offline
// outbox, src/services/online-board.js).
//
// env: DB (D1), ALLOWED_ORIGINS ("https://a.example,https://localhost" – CORS; '*' only for local
// tests), MIN_VERSION (oldest accepted game version, optional; the client declares it, so it only
// keeps honest old builds out), RATE_SALT (secret, optional: salts the IP hash of the rate limits).
// Cron Trigger (wrangler.toml, hourly): deletes expired rate-limit rows (scheduled below).
import { NAME_MAX, boardsFor, checkName, checkRun, isBoard, normalizeName } from '../../src/meta/ranking.js';

const KEY_RE = /^[A-Za-z0-9_-]{43}$/;
const RENAME_EVERY_MS = 30 * 86400000;
const TOP_MAX = 100;
const TOP_TTL_MS = 30000; // top lists: 30 s, like the edge cache
const TOTAL_TTL_MS = 60000; // board totals ("Platz 37 von 1.204")
const LIMITS = {
  name: { n: 2, s: 1 }, // name checks per IP (IPv6: per /64) and second
  register: { n: 5, s: 3600 }, // registrations per IP (IPv6: per /64) and hour
  submit: { n: 1, s: 20 }, // results per player and 20 s …
  submitDay: { n: 300, s: 86400 }, // … and per day
  dup: { n: 10, s: 60 }, // answers to a run that is already there, per player and minute
  me: { n: 20, s: 60 }, // own rank reads per player and minute (each one counts the board)
  read: { n: 60, s: 60 }, // list reads per IP (IPv6: per /64) and minute
};
const PLAYER_KINDS = ['submit', 'submitDay', 'dup', 'me']; // rate-limit buckets keyed by the player id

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

  // GET /v1/names/{name}
  let m = /^\/v1\/names\/([^/]{1,64})$/.exec(path);
  if (m && request.method === 'GET') {
    const who = await ipKey(request, env);
    if (!(await allow(db, 'name', who, LIMITS.name, now))) return limited(head, LIMITS.name, now);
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
    if (!(await allow(db, 'register', who, LIMITS.register, now))) return limited(head, LIMITS.register, now);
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
      // everything with the player id: the account, every result and its rate-limit counters (as
      // konto-loeschen.html lists it; before, the counters kept the id up to a day)
      await db.batch([
        db.prepare('DELETE FROM best_scores WHERE player_id = ?').bind(me.player_id),
        db.prepare('DELETE FROM scores WHERE player_id = ?').bind(me.player_id),
        ...PLAYER_KINDS.map((kind) => db.prepare('DELETE FROM rate_limits WHERE bucket >= ? AND bucket < ?').bind(`${kind}:${me.player_id}:`, `${kind}:${me.player_id};`)),
        db.prepare('DELETE FROM players WHERE player_id = ?').bind(me.player_id),
      ]);
      memoClear(db); // this isolate's lists drop the name at once (other isolates and the edge cache: ≤ 30 s)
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
      memoClear(db);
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
    // a run that is already there: the same answer again, never a second entry – under its own limit
    // (a lost answer is sent again now and then; a loop would count the board on every call)
    const dup = await db.prepare('SELECT score_id FROM scores WHERE player_id = ? AND run_id = ?').bind(me.player_id, run.runId).first();
    if (dup) {
      if (!(await allow(db, 'dup', me.player_id, LIMITS.dup, now))) return limited(head, LIMITS.dup, now);
      return json(200, { duplicate: true, flagged: false, boards: await standings(db, me.player_id, boardsFor(run, now), null) }, head);
    }
    if (!(await allow(db, 'submit', me.player_id, LIMITS.submit, now))) return limited(head, LIMITS.submit, now);
    if (!(await allow(db, 'submitDay', me.player_id, LIMITS.submitDay, now))) return limited(head, LIMITS.submitDay, now);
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
        if (previous[board] === null || verdict.score > previous[board]) memoClear(db); // the lists of this isolate follow at once
      }
    }
    // a rank (a count over the board) only where the run set a new best – the game needs it for the
    // toast „Neuer Rang …“ alone; counting every board on every run read more rows than anything else
    const ranked = verdict.flags === 0 ? boards.filter((b) => previous[b] === null || verdict.score > previous[b]) : [];
    const fresh = verdict.flags === 0 ? { score: verdict.score, previous } : null;
    return json(200, { duplicate: false, flagged: verdict.flags !== 0, boards: await standings(db, me.player_id, boards, fresh, ranked) }, head);
  }

  // GET /v1/leaderboard/top
  if (path === '/v1/leaderboard/top' && request.method === 'GET') {
    const board = url.searchParams.get('board') || 'alltime';
    if (!isBoard(board)) return json(400, { error: 'board' }, head);
    const n = Math.max(1, Math.min(TOP_MAX, parseInt(url.searchParams.get('n') || '100', 10) || 100));
    const top = { ...head, 'Cache-Control': 'public, max-age=30' };
    // a list that is still fresh costs no database row: no rate-limit row either
    const kept = memoGet(db, 'top:' + board + ':' + n, now, TOP_TTL_MS);
    if (kept) return json(200, kept, top);
    const cached = await cacheGet(request);
    if (cached) return withHeaders(cached, head);
    const who = await ipKey(request, env);
    if (!(await allow(db, 'read', who, LIMITS.read, now))) return limited(head, LIMITS.read, now);
    // the join keeps a banned player out even if the ban left a best_scores row (backend/README.md)
    const { results } = await db
      .prepare(
        'SELECT p.username AS name, b.best_score AS score, b.character AS characterId, b.zone AS zoneIndex FROM best_scores b ' +
          'JOIN players p ON p.player_id = b.player_id WHERE b.board = ? AND p.banned = 0 ' +
          'ORDER BY b.best_score DESC, b.best_at ASC, b.player_id ASC LIMIT ?',
      )
      .bind(board, n)
      .all();
    const entries = (results || []).map((r, i) => ({ rank: i + 1, name: r.name, score: r.score, characterId: r.characterId, zoneIndex: r.zoneIndex }));
    const body = { board, entries, at: now };
    memoSet(db, 'top:' + board + ':' + n, now, body);
    const res = json(200, body, top);
    cachePut(request, res, ctx);
    return res;
  }

  // GET /v1/leaderboard/me
  if (path === '/v1/leaderboard/me' && request.method === 'GET') {
    const me = await auth(request, db);
    if (!me) return json(401, { error: 'auth' }, head);
    const board = url.searchParams.get('board') || 'alltime';
    if (!isBoard(board)) return json(400, { error: 'board' }, head);
    if (!(await allow(db, 'me', me.player_id, LIMITS.me, now))) return limited(head, LIMITS.me, now);
    const s = (await standings(db, me.player_id, [board], null))[board];
    let total = memoGet(db, 'total:' + board, now, TOTAL_TTL_MS);
    if (total === undefined) {
      const row = await db.prepare('SELECT COUNT(*) AS n FROM best_scores WHERE board = ?').bind(board).first();
      total = row ? row.n : 0;
      memoSet(db, 'total:' + board, now, total);
    }
    // a total remembered by another isolate may lag a new player by up to a minute: never below the rank
    return json(200, { board, name: me.username, rank: s.rank, best: s.best, gapUp: s.gapUp, total: Math.max(total, s.rank || 0) }, head);
  }

  return json(404, { error: 'notFound' }, head);
}

/**
 * Rank, best and the gap to the next place up per board (rank null without a visible best, and for a
 * board outside `rankBoards` when given: its best only). The counts read only the index best_rank (no
 * join): a banned player has no best_scores rows (the ban deletes them, backend/README.md). The
 * entries ahead are counted in two ranges (higher score; equal score and earlier), so the index is
 * walked only up to the player's own place, never over the whole board.
 */
async function standings(db, playerId, boards, fresh, rankBoards) {
  const out = {};
  for (const board of boards) {
    const row = await db.prepare('SELECT best_score, best_at FROM best_scores WHERE board = ? AND player_id = ?').bind(board, playerId).first();
    if (!row) {
      out[board] = { rank: null, best: null, improved: false, previous: null, gapUp: null };
      continue;
    }
    if (rankBoards && !rankBoards.includes(board)) {
      out[board] = { rank: null, best: row.best_score, improved: false, previous: fresh && fresh.previous ? fresh.previous[board] : null, gapUp: null };
      continue;
    }
    const ahead = await db
      .prepare(
        'SELECT (SELECT COUNT(*) FROM best_scores WHERE board = ?1 AND best_score > ?2) + ' +
          '(SELECT COUNT(*) FROM best_scores WHERE board = ?1 AND best_score = ?2 AND (best_at < ?3 OR (best_at = ?3 AND player_id < ?4))) AS n',
      )
      .bind(board, row.best_score, row.best_at, playerId)
      .first();
    const above = await db
      .prepare('SELECT best_score AS s FROM best_scores WHERE board = ? AND best_score > ? ORDER BY best_score ASC LIMIT 1')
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

/**
 * Fixed-window rate limit: true for the first rule.n requests of `who` per rule.s seconds. Over the
 * limit the counter stays as it is and no row comes back: a refused request writes nothing, so a loop
 * of them cannot use up the free plan's daily writes (it did: every refused request counted on).
 */
async function allow(db, kind, who, rule, now) {
  const win = Math.floor(now / (rule.s * 1000));
  const bucket = `${kind}:${who}:${win}`;
  const row = await db
    .prepare('INSERT INTO rate_limits (bucket, count, expires) VALUES (?, 1, ?) ON CONFLICT (bucket) DO UPDATE SET count = count + 1 WHERE count < ? RETURNING count')
    .bind(bucket, (win + 1) * rule.s * 1000, rule.n)
    .first();
  return !!row;
}

/** Deletes the expired rate-limit rows (the hourly cron); resolves either way (best effort). */
async function sweep(db, now) {
  try {
    await db.prepare('DELETE FROM rate_limits WHERE expires < ?').bind(now).run();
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
// it): a Worker isolate answers many requests in a row, so a top list (TOP_TTL_MS) and a board total
// (TOTAL_TTL_MS) are read from D1 once per isolate and window – also on workers.dev, where the edge
// cache may not work. Writes that change a list clear it (memoClear); other isolates follow in ≤ 30 s.
const memo = new WeakMap();

function memoGet(db, key, now, ttl) {
  const m = db && typeof db === 'object' ? memo.get(db) : null;
  const e = m ? m.get(key) : null;
  return e && now >= e.at && now - e.at < ttl ? e.value : undefined;
}

function memoSet(db, key, now, value) {
  if (!db || typeof db !== 'object') return;
  let m = memo.get(db);
  if (!m) memo.set(db, (m = new Map()));
  if (m.size >= 64) m.clear(); // a handful of boards: never grows without bound
  m.set(key, { at: now, value });
}

function memoClear(db) {
  if (db && typeof db === 'object') memo.delete(db);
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
function limited(headers, rule, now) {
  const ms = rule.s * 1000;
  const retryAfter = Math.max(1, Math.ceil(((Math.floor(now / ms) + 1) * ms - now) / 1000));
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
