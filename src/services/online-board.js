// Global online leaderboard – the game's side (PLAN-LEADERBOARD.md §3, server: backend/src/worker.js).
// Identity without e-mail or password: a random 256-bit device key that never leaves the device except
// in the Authorization header (HTTPS); the server keeps only its hash and hands out the player id.
// Results go through an outbox on the device, so a run never waits for the network and a result
// made offline is sent later. Never throws and never rejects: every call resolves, failures carry
// { error: 'off' | 'network' | 'timeout' | 'http' | 'format' | 'rate' | <server error> }.
//
//   const board = createOnlineBoard({ endpoint, backend?, fetchImpl?, now?, timeoutMs?, onResult? })
//   board.enabled                              endpoint set (CONFIG.online.endpoint or ?lb= on a dev host)
//   board.identity() → { registered, playerId, name, code, lost }   code: a short id to show (never the
//                                                             key); lost: the name of an account the
//                                                             server no longer knows (else null)
//   board.checkName(name) → { available, reason }             the shared rules first, then the server
//   board.register(name) → { ok, name, playerId, error, reason, retryAfter }
//   board.rename(name) → { ok, name, error, retryAfter }
//   board.remove() → { ok, error }                            account + every result on the server; the
//                                                             device forgets its key and the outbox
//   board.enqueue(run) → pending count                        a finished run (ranking.js toRun)
//   board.flush() → { sent, pending, results: [{ runId, boards, flagged, duplicate }], error }
//   board.top(board = 'alltime', n = 100) → { entries, error }
//   board.me(board = 'alltime') → { rank, best, gapUp, total, error }
//   board.state() → { enabled, registered, pending, busy, lastError, lastSentAt }
//   board.refusedVersion() → '2.2.0' | null                   the newest game version the server refused
//                                                             (2.2, PLAN-2.2.md E: the update prompt is
//                                                             forced for a build no newer than it)
//
// Outbox (backend key 'voidrunners.lbOutbox'): at most OUTBOX_MAX runs, each kept RUN_MAX_AGE_MS (also
// without an account), sent oldest first, one at a time. Over the cap the weakest run goes, never the best one nor the best
// daily run of today or yesterday (UTC). A failure waits (network / server error: 30 s · 2^tries, at
// most 1 h; 429: the server's retryAfter); a run the server rejects (422) is dropped – it can never pass.
// A 401 of the worker ({ error: 'auth' }) for the account a request was sent for means the server no
// longer knows it (deleted, a data wipe): the device keeps its key and the outbox, identity() is
// unregistered again (lost = the old name), and registering again sends the waiting runs to the new
// account. A late 401 for an account registered anew, or a bare 401 (a captive portal), ends nothing.
// flush() runs only outside the game loop (main.js: start, back in the app, online again, after a run).
// 2.2: a run refused for its version (422 'version': older than the worker's MIN_VERSION) leaves that
// version behind (REFUSED_KEY, the newest one refused); a run of that version or a newer one that the
// server takes later clears it, so does deleting the account or losing it (the server's 401) – a
// device without one sends nothing, and refusedVersion() is null for it whatever the storage holds.
import { RUN_MAX_AGE_MS, checkName as rules, cmpVersion, dayOf, isBoard } from '../meta/ranking.js';

export const ID_KEY = 'voidrunners.lbId';
export const OUTBOX_KEY = 'voidrunners.lbOutbox';
export const REFUSED_KEY = 'voidrunners.lbRefused';
const VERSION_RE = /^\d+\.\d+\.\d+$/;
const OUTBOX_MAX = 50;
const BACKOFF_MS = 30000;
const BACKOFF_MAX_MS = 3600000;
const KEY_RE = /^[A-Za-z0-9_-]{43}$/;

function safeBackend(b) {
  if (b) return b;
  try {
    return globalThis.localStorage || null;
  } catch {
    return null;
  }
}

function readJson(backend, key) {
  if (!backend) return null;
  try {
    const raw = backend.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeJson(backend, key, value) {
  if (!backend) return false;
  try {
    if (value === null) backend.removeItem(key);
    else backend.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

function newKey() {
  const bytes = new Uint8Array(32);
  globalThis.crypto.getRandomValues(bytes);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function createOnlineBoard(opts = {}) {
  const endpoint = typeof opts.endpoint === 'string' ? opts.endpoint.replace(/\/+$/, '') : '';
  const enabled = /^https?:\/\/[^\s]+$/.test(endpoint);
  const backend = safeBackend(opts.backend);
  const fetchImpl = typeof opts.fetchImpl === 'function' ? opts.fetchImpl : typeof fetch === 'function' ? (...a) => fetch(...a) : null;
  const now = typeof opts.now === 'function' ? opts.now : () => Date.now();
  const timeoutMs = Number(opts.timeoutMs) > 0 ? Number(opts.timeoutMs) : 8000;
  const onResult = typeof opts.onResult === 'function' ? opts.onResult : null;

  let id = loadId();
  let outbox = loadOutbox();
  let refused = loadRefused();
  let busy = null; // the running flush (one at a time)
  let lastError = null;
  let lastSentAt = 0;

  function loadId() {
    const v = readJson(backend, ID_KEY);
    return v && typeof v.key === 'string' && KEY_RE.test(v.key) ? v : null;
  }

  function loadRefused() {
    const v = readJson(backend, REFUSED_KEY);
    return typeof v === 'string' && VERSION_RE.test(v) ? v : null;
  }

  /** The server refused a run of `version` (422 'version'): kept when it is the newest one refused. */
  function noteRefused(version) {
    if (typeof version !== 'string' || !VERSION_RE.test(version)) return;
    if (refused && cmpVersion(version, refused) <= 0) return;
    refused = version;
    writeJson(backend, REFUSED_KEY, refused);
  }

  /** A run of `version` went through: a refused version no newer than it is history. */
  function noteAccepted(version) {
    if (!refused || typeof version !== 'string' || !VERSION_RE.test(version) || cmpVersion(version, refused) < 0) return;
    refused = null;
    writeJson(backend, REFUSED_KEY, null);
  }

  function loadOutbox() {
    const v = readJson(backend, OUTBOX_KEY);
    return Array.isArray(v) ? v.filter((e) => e && e.run && typeof e.run.runId === 'string') : [];
  }

  function saveOutbox() {
    writeJson(backend, OUTBOX_KEY, outbox.length ? outbox : null);
  }

  // A 401 from the server: the account is gone (deleted on request, by moderation, a test-data wipe).
  // Before, it was retried like an outage for 14 days while the game still looked registered, so no
  // run ever reached the list again. The key stays: registering again with it makes a new account (or
  // finds the old one, should the database come back), and the outbox waits for it.
  // 2.0.1 review: only the worker's own answer ({ error: 'auth' } – not a captive portal's bare 401)
  // and only for the account the request was sent for: an answer that arrives after the player has
  // registered again must not end the new account.
  function lostAccount(r, sentFor) {
    if (!r || r.status !== 401 || r.error !== 'auth') return false;
    if (!id || !id.playerId || id.playerId !== sentFor) return false;
    id = { key: id.key, playerId: null, name: null, lost: id.name || null, at: now() };
    writeJson(backend, ID_KEY, id);
    // 2.2 review: like remove() – without an account the leaderboard demands no version (the update
    // prompt is no longer forced); registering again with an old build gets refused anew
    refused = null;
    writeJson(backend, REFUSED_KEY, null);
    return true;
  }

  // A run older than RUN_MAX_AGE_MS can never count (the server answers 'stale'): it goes – also while
  // the device has no account, so a kept „best“ never blocks the outbox for good. → true when one went.
  function dropStale() {
    const t = now();
    const n = outbox.length;
    outbox = outbox.filter((e) => typeof e.run.endedAt !== 'number' || e.run.endedAt >= t - RUN_MAX_AGE_MS);
    return outbox.length !== n;
  }

  // Over OUTBOX_MAX the weakest run goes – never the best one (a record that waits for an account) nor
  // the best daily run of a day that still counts; before, the oldest went, record or not.
  function trim() {
    const score = (e) => (Number.isFinite(e.run.score) ? e.run.score : 0);
    while (outbox.length > OUTBOX_MAX) {
      const t = now();
      const days = [dayOf(t), dayOf(t - 86400000)];
      const keep = new Set();
      let best = null;
      const bestOfDay = new Map();
      for (const e of outbox) {
        if (!best || score(e) > score(best)) best = e;
        if (e.run.daily === true && days.includes(e.run.day)) {
          const b = bestOfDay.get(e.run.day);
          if (!b || score(e) > score(b)) bestOfDay.set(e.run.day, e);
        }
      }
      keep.add(best);
      for (const e of bestOfDay.values()) keep.add(e);
      let victim = -1;
      for (let i = 0; i < outbox.length; i++) {
        if (keep.has(outbox[i])) continue;
        if (victim < 0 || score(outbox[i]) < score(outbox[victim])) victim = i;
      }
      outbox.splice(Math.max(0, victim), 1);
    }
  }

  async function call(method, path, body, withAuth) {
    if (!enabled || !fetchImpl) return { error: 'off' };
    const headers = { Accept: 'application/json' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (withAuth) {
      if (!id) return { error: 'auth' };
      headers.Authorization = 'Bearer ' + id.key;
    }
    let timer = 0;
    const ctl = typeof AbortController === 'function' ? new AbortController() : null;
    const timeout = new Promise((res) => {
      timer = setTimeout(() => {
        if (ctl) ctl.abort();
        res({ error: 'timeout' });
      }, timeoutMs);
    });
    const req = (async () => {
      try {
        const res = await fetchImpl(endpoint + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: ctl ? ctl.signal : undefined, credentials: 'omit' });
        let data = null;
        try {
          data = await res.json();
        } catch {
          data = null;
        }
        if (!res.ok) {
          const err = data && typeof data.error === 'string' ? data.error : 'http';
          return { error: err, status: res.status, data };
        }
        if (!data || typeof data !== 'object') return { error: 'format', status: res.status };
        return { data, status: res.status };
      } catch {
        return { error: 'network' };
      }
    })();
    const out = await Promise.race([req, timeout]);
    clearTimeout(timer);
    return out;
  }

  const shortCode = (playerId) => (typeof playerId === 'string' ? playerId.replace(/-/g, '').slice(0, 8).toUpperCase() : null);

  return {
    enabled,
    identity() {
      return {
        registered: !!(id && id.playerId),
        playerId: id ? id.playerId || null : null,
        name: id ? id.name || null : null,
        code: id ? shortCode(id.playerId) : null,
        lost: id && !id.playerId && typeof id.lost === 'string' ? id.lost : null,
      };
    },
    async checkName(name) {
      const c = rules(name);
      if (!c.ok) return { available: false, reason: c.reason };
      const r = await call('GET', '/v1/names/' + encodeURIComponent(name));
      if (r.error) return { available: null, reason: null, error: r.error };
      return { available: r.data.available === true, reason: r.data.reason || null };
    },
    async register(name) {
      const c = rules(name);
      if (!c.ok) return { ok: false, error: 'name', reason: c.reason };
      // the key is made once and kept: a lost answer or a second try registers the same device again
      if (!id) {
        id = { key: newKey(), playerId: null, name: null, at: now() };
        writeJson(backend, ID_KEY, id);
      }
      const r = await call('POST', '/v1/players', { key: id.key, name });
      if (r.error) {
        // 429 carries the seconds left in the limit's window (registrations: per network and hour)
        const retryAfter = r.data && Number(r.data.retryAfter) > 0 ? Number(r.data.retryAfter) : null;
        return { ok: false, error: r.error, reason: r.data && r.data.reason ? r.data.reason : null, retryAfter };
      }
      id = { key: id.key, playerId: r.data.playerId, name: r.data.name, at: now() };
      writeJson(backend, ID_KEY, id);
      return { ok: true, name: id.name, playerId: id.playerId, existing: !!r.data.existing };
    },
    async rename(name) {
      const c = rules(name);
      if (!c.ok) return { ok: false, error: 'name', reason: c.reason };
      if (!id || !id.playerId) return { ok: false, error: 'auth' };
      const sentFor = id.playerId;
      const r = await call('PATCH', '/v1/players/me', { name }, true);
      lostAccount(r, sentFor);
      if (r.error) return { ok: false, error: r.error, retryAfter: r.data && r.data.retryAfter ? r.data.retryAfter : null };
      id = { ...id, name: r.data.name };
      writeJson(backend, ID_KEY, id);
      return { ok: true, name: id.name };
    },
    async remove() {
      if (!id || !id.playerId) {
        id = null;
        outbox = [];
        writeJson(backend, ID_KEY, null);
        saveOutbox();
        refused = null;
        writeJson(backend, REFUSED_KEY, null);
        return { ok: true };
      }
      const r = await call('DELETE', '/v1/players/me', undefined, true);
      if (r.error && r.error !== 'auth') return { ok: false, error: r.error };
      id = null;
      outbox = [];
      writeJson(backend, ID_KEY, null);
      saveOutbox();
      refused = null; // 2.2: without an account the leaderboard demands no version
      writeJson(backend, REFUSED_KEY, null);
      return { ok: true };
    },
    enqueue(run) {
      if (!run || typeof run.runId !== 'string' || !run.runId) return outbox.length;
      if (outbox.some((e) => e.run.runId === run.runId)) return outbox.length;
      dropStale();
      outbox.push({ run, tries: 0, nextAt: 0, at: now() });
      trim();
      saveOutbox();
      return outbox.length;
    },
    flush() {
      if (busy) return busy;
      busy = (async () => {
        const results = [];
        let sent = 0;
        let error = null;
        if (!enabled) return { sent, pending: outbox.length, results, error: 'off' };
        if (dropStale()) saveOutbox(); // also without an account: a run older than 14 days never counts
        if (!id || !id.playerId) return { sent, pending: outbox.length, results, error: 'auth' };
        while (outbox.length) {
          if (!id || !id.playerId) {
            error = 'auth'; // the account went meanwhile (a 401 of another call): the rest waits for the next one
            break;
          }
          const e = outbox[0];
          if (e.nextAt > now()) break;
          const sentFor = id.playerId;
          const r = await call('POST', '/v1/scores', { run: e.run }, true);
          // 2.0.1 review: the run that was sent goes, found by identity – while the POST was out, a new
          // run can have pushed it out of a full outbox (trim), and shift() then removed the next one
          // unsent, possibly the very record trim() keeps
          const drop = () => {
            const i = outbox.indexOf(e);
            if (i >= 0) outbox.splice(i, 1);
          };
          if (!r.error) {
            drop();
            sent++;
            lastSentAt = now();
            noteAccepted(e.run.version);
            const res = { runId: e.run.runId, boards: r.data.boards || {}, flagged: !!r.data.flagged, duplicate: !!r.data.duplicate };
            results.push(res);
            if (onResult) {
              try {
                onResult(res);
              } catch {
                // the UI's problem, never the outbox's
              }
            }
            continue;
          }
          error = r.error;
          if (r.status === 401 && r.error === 'auth') {
            // the account is gone – or was, before a new registration: the run waits for the next
            // account (or goes with the new one at the next flush), no backoff for it
            lostAccount(r, sentFor);
            break;
          }
          if (r.status === 422 || r.error === 'banned') {
            if (r.status === 422 && r.error === 'version') noteRefused(e.run.version); // 2.2: the update prompt
            drop(); // can never pass: drop it, keep the rest moving
            continue;
          }
          if (r.status === 429) {
            const wait = r.data && Number(r.data.retryAfter) > 0 ? Number(r.data.retryAfter) * 1000 : BACKOFF_MS;
            e.nextAt = now() + wait;
          } else {
            e.tries = (e.tries | 0) + 1;
            e.nextAt = now() + Math.min(BACKOFF_MAX_MS, BACKOFF_MS * Math.pow(2, e.tries - 1));
          }
          break;
        }
        saveOutbox();
        lastError = error;
        return { sent, pending: outbox.length, results, error };
      })().finally(() => {
        busy = null;
      });
      return busy;
    },
    /** When the next try is due (ms, 0 = nothing waiting) – main.js schedules a timer for it. */
    nextTryAt() {
      return outbox.length ? outbox[0].nextAt || 0 : 0;
    },
    async top(board = 'alltime', n = 100) {
      if (!isBoard(board)) return { entries: [], error: 'board' };
      const r = await call('GET', `/v1/leaderboard/top?board=${encodeURIComponent(board)}&n=${Math.max(1, Math.min(100, n | 0))}`);
      if (r.error) return { entries: [], error: r.error };
      return { entries: Array.isArray(r.data.entries) ? r.data.entries : [], at: r.data.at || null };
    },
    async me(board = 'alltime') {
      if (!isBoard(board)) return { error: 'board' };
      if (!id || !id.playerId) return { error: 'auth' };
      const sentFor = id.playerId;
      const r = await call('GET', `/v1/leaderboard/me?board=${encodeURIComponent(board)}`, undefined, true);
      lostAccount(r, sentFor);
      if (r.error) return { error: r.error };
      const d = r.data;
      return { rank: d.rank ?? null, best: d.best ?? null, gapUp: d.gapUp ?? null, total: d.total | 0, name: d.name || null };
    },
    state() {
      return { enabled, registered: !!(id && id.playerId), pending: outbox.length, busy: !!busy, lastError, lastSentAt };
    },
    /** 2.2: the newest game version the server refused (422 'version'), null when none is – or no account. */
    refusedVersion() {
      return id && id.playerId ? refused : null;
    },
  };
}
