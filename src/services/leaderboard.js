// LeaderboardService (ARCHITECTURE §14.1, §14.6): boards of the daily seed challenge, one per UTC
// day ('YYYY-MM-DD'). The local board lives in the profile (profile.daily.boards / .best, own
// attempts only); the online adapter has the same interface and is prepared, not active.
//
//   createLeaderboard({ getProfile() → profile, save(profile), boardSize?, historyDays? })
//     → { submit(board, entry) → Promise<{ rank, best, kept }>, top(board, n = 10) → Promise<[entry]>,
//         days() → Promise<[board]> (newest first), online: false }
//   createOnlineLeaderboard({ endpoint, fetchImpl = fetch, timeoutMs = 8000, playerId?, headers? })
//     → same interface (+ online: true, active); never rejects: failures resolve
//       { rank: null, best: null, kept: false, error } / [] with error 'inactive' | 'board' |
//       'network' | 'timeout' | 'http' | 'format'
//   normalizeEntry(entry) → entry · compareEntries(a, b) (score desc, then earlier first)
//
// entry = { score, time (s), kills, level, extracted, characterId, zoneIndex, at (ms), name }
//
// Local rules: entries sorted by score (ties: the earlier attempt first), the board keeps
// boardSize (CONFIG.daily.boardSize) entries; rank = 1-based place of the entry (> boardSize and
// kept: false when it did not make the board); best = best score of that board; only the newest
// historyDays (CONFIG.daily.historyDays) day boards are kept. submit() is idempotent for an
// entry that is already on the board (same at, score and name – e.g. recordDaily put it there in
// applyRunResult), so calling both never lists a run twice. save(profile) after every change.
//
// Online API (for a later server; JSON over HTTPS, no cookies):
//   POST {endpoint}/v1/boards/{board}/entries
//     body { board: '2026-11-03', version: '0.3.0', playerId: '…' | null,
//            entry: { score, time, kills, level, extracted, characterId, zoneIndex, at, name } }
//     → 200 { rank: 17, best: 31250 }    rank = global place of this entry, best = the player's best
//   GET  {endpoint}/v1/boards/{board}/top?n=10
//     → 200 { entries: [entry, …] }       sorted, at most n (1..100)
// The server should re-check scores (seed + version, plausible time/kills ratio, rate limits) –
// a client can always be modified. Activate later in main.js: createOnlineLeaderboard({ endpoint })
// next to the local board (local stays the offline truth for the player's own attempts).
import { CONFIG } from '../config.js';
import { clearTimer, setTimer } from '../core/timers.js';

const BOARD_RE = /^[A-Za-z0-9_.:-]{1,40}$/;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_SCORE = 1e12;
const MAX_TIME = 1e7; // s
const MAX_COUNT = 1e9;
const MAX_TIME_MS = 8.64e15;
const MAX_NAME = 16; // = meta/profile.js NAME_MAX (the name the profile stores)
const MAX_TOP = 100;

const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

function isObj(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function int(v, max) {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.min(max, Math.floor(v)) : 0;
}

function isBoard(board) {
  return typeof board === 'string' && BOARD_RE.test(board) && board !== '__proto__' && board !== 'constructor' && board !== 'prototype';
}

function positiveInt(v, fallback) {
  const n = Number(v);
  return Number.isFinite(n) && n >= 1 ? Math.floor(n) : fallback;
}

export function normalizeEntry(entry) {
  const e = isObj(entry) ? entry : {};
  const time = typeof e.time === 'number' && Number.isFinite(e.time) && e.time > 0 ? Math.round(Math.min(MAX_TIME, e.time) * 100) / 100 : 0;
  const zones = Array.isArray(CONFIG.zones) ? CONFIG.zones.length : 1;
  const name = typeof e.name === 'string' ? e.name.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, MAX_NAME) : '';
  return {
    score: int(e.score, MAX_SCORE),
    time,
    kills: int(e.kills, MAX_COUNT),
    level: int(e.level, MAX_COUNT),
    extracted: e.extracted === true,
    characterId: typeof e.characterId === 'string' && hasOwn(CONFIG.characters, e.characterId) ? e.characterId : null,
    zoneIndex: Number.isInteger(e.zoneIndex) && e.zoneIndex >= 0 && e.zoneIndex < zones ? e.zoneIndex : 0,
    at: int(e.at, MAX_TIME_MS),
    name: name || null,
  };
}

export function compareEntries(a, b) {
  return b.score - a.score || a.at - b.at;
}

function sameEntry(a, b) {
  return a.at === b.at && a.score === b.score && a.name === b.name;
}

function boardList(raw) {
  return Array.isArray(raw) ? raw.slice(0, 1000).filter(isObj).map(normalizeEntry).sort(compareEntries) : [];
}

export function createLeaderboard(opts) {
  const o = isObj(opts) ? opts : {};
  const getProfile = typeof o.getProfile === 'function' ? o.getProfile : () => null;
  const save = typeof o.save === 'function' ? o.save : null;
  const boardSize = positiveInt(o.boardSize, positiveInt(CONFIG.daily && CONFIG.daily.boardSize, 10));
  const historyDays = positiveInt(o.historyDays, positiveInt(CONFIG.daily && CONFIG.daily.historyDays, 14));

  function profileNow() {
    try {
      const p = getProfile();
      return isObj(p) ? p : null;
    } catch {
      return null;
    }
  }

  function dailyOf(profile) {
    if (!isObj(profile.daily)) profile.daily = {};
    const d = profile.daily;
    if (!isObj(d.boards)) d.boards = {};
    if (!isObj(d.best)) d.best = {};
    return d;
  }

  /** Drops the oldest day boards beyond historyDays (other board keys are left alone). */
  function prune(d) {
    const days = Object.keys(d.boards).filter((k) => DAY_RE.test(k)).sort().reverse();
    for (let i = historyDays; i < days.length; i++) delete d.boards[days[i]];
    const keep = new Set(days.slice(0, historyDays));
    for (const k of Object.keys(d.best)) if (DAY_RE.test(k) && !keep.has(k)) delete d.best[k];
  }

  return {
    online: false,

    submit(board, entry) {
      if (!isBoard(board)) return Promise.resolve({ rank: null, best: null, kept: false, error: 'board' });
      const profile = profileNow();
      if (!profile) return Promise.resolve({ rank: null, best: null, kept: false, error: 'profile' });
      const e = normalizeEntry(entry);
      const d = dailyOf(profile);
      const list = boardList(d.boards[board]);
      let index = list.findIndex((x) => sameEntry(x, e));
      if (index < 0) {
        index = list.findIndex((x) => compareEntries(e, x) < 0);
        if (index < 0) index = list.length;
        list.splice(index, 0, e);
      }
      const rank = index + 1;
      d.boards[board] = list.slice(0, boardSize);
      const prev = typeof d.best[board] === 'number' && Number.isFinite(d.best[board]) ? d.best[board] : 0;
      const best = Math.max(prev, e.score, list.length ? list[0].score : 0);
      d.best[board] = best;
      prune(d);
      if (save) {
        try {
          save(profile);
        } catch (err) {
          console.error('[leaderboard] save failed', err);
        }
      }
      return Promise.resolve({ rank, best, kept: rank <= boardSize });
    },

    top(board, n = 10) {
      const profile = profileNow();
      if (!isBoard(board) || !profile || !isObj(profile.daily) || !isObj(profile.daily.boards)) return Promise.resolve([]);
      const count = Math.max(1, Math.min(MAX_TOP, positiveInt(n, 10)));
      return Promise.resolve(boardList(profile.daily.boards[board]).slice(0, count));
    },

    days() {
      const profile = profileNow();
      const boards = profile && isObj(profile.daily) && isObj(profile.daily.boards) ? profile.daily.boards : {};
      return Promise.resolve(Object.keys(boards).filter((k) => DAY_RE.test(k)).sort().reverse());
    },
  };
}

export function createOnlineLeaderboard(opts) {
  const o = isObj(opts) ? opts : {};
  const endpoint = typeof o.endpoint === 'string' ? o.endpoint.trim().replace(/\/+$/, '') : '';
  const fetchImpl = typeof o.fetchImpl === 'function' ? o.fetchImpl : typeof globalThis.fetch === 'function' ? globalThis.fetch.bind(globalThis) : null;
  const timeoutMs = positiveInt(o.timeoutMs, 8000);
  const headers = isObj(o.headers) ? o.headers : {};
  const active = /^https?:\/\//.test(endpoint) && !!fetchImpl;

  function playerId() {
    try {
      const id = typeof o.playerId === 'function' ? o.playerId() : o.playerId;
      return typeof id === 'string' && id ? id.slice(0, 64) : null;
    } catch {
      return null;
    }
  }

  /** fetch with a timeout → parsed JSON; throws an Error with .code on any failure. */
  async function request(method, path, body) {
    const Ctrl = globalThis.AbortController;
    const ctrl = typeof Ctrl === 'function' ? new Ctrl() : null;
    let timer = null;
    const timeout = new Promise((_, reject) => {
      timer = setTimer(() => {
        if (ctrl) ctrl.abort();
        reject(Object.assign(new Error('timeout'), { code: 'timeout' }));
      }, timeoutMs);
    });
    try {
      const init = { method, headers: { Accept: 'application/json', ...headers }, credentials: 'omit' };
      if (body !== undefined) {
        init.headers['Content-Type'] = 'application/json';
        init.body = JSON.stringify(body);
      }
      if (ctrl) init.signal = ctrl.signal;
      let res;
      try {
        res = await Promise.race([fetchImpl(endpoint + path, init), timeout]);
      } catch (err) {
        if (err && err.code === 'timeout') throw err;
        throw Object.assign(new Error('network'), { code: 'network', cause: err });
      }
      if (!res || !res.ok) throw Object.assign(new Error('http ' + (res ? res.status : '?')), { code: 'http' });
      try {
        return await Promise.race([res.json(), timeout]);
      } catch (err) {
        if (err && err.code === 'timeout') throw err;
        throw Object.assign(new Error('format'), { code: 'format' });
      }
    } finally {
      clearTimer(timer);
    }
  }

  const fail = (error) => ({ rank: null, best: null, kept: false, error });
  const num = (v) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : null);

  return {
    online: true,
    active,

    async submit(board, entry) {
      if (!active) return fail('inactive');
      if (!isBoard(board)) return fail('board');
      const body = { board, version: CONFIG.version, playerId: playerId(), entry: normalizeEntry(entry) };
      try {
        const data = await request('POST', '/v1/boards/' + encodeURIComponent(board) + '/entries', body);
        if (!isObj(data)) return fail('format');
        const rank = num(data.rank);
        return { rank: rank && rank >= 1 ? rank : null, best: num(data.best), kept: !!rank };
      } catch (err) {
        return fail((err && err.code) || 'network');
      }
    },

    async top(board, n = 10) {
      if (!active || !isBoard(board)) return [];
      const count = Math.max(1, Math.min(MAX_TOP, positiveInt(n, 10)));
      try {
        const data = await request('GET', '/v1/boards/' + encodeURIComponent(board) + '/top?n=' + count);
        return isObj(data) && Array.isArray(data.entries) ? data.entries.filter(isObj).slice(0, count).map(normalizeEntry) : [];
      } catch {
        return [];
      }
    },

    async days() {
      return [];
    },
  };
}
