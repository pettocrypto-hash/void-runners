// The test scenarios of the leaderboard brief (PLAN-LEADERBOARD.md §7, L6) against the LIVE worker, with
// the game's own client (src/services/online-board.js) and real bot runs. Every test player is a
// throw-away account (QA_<random>) and is deleted at the end with all its results.
//
//   node tools/lb-live-scenarios.mjs [endpoint]      default: CONFIG.online.endpoint   (≈ 3 minutes)
//
// Registrations are limited to 5 per IP and hour (worker LIMITS): this run uses 3. Scenario 8 (a player
// outside the top 100) needs more than 100 accounts and stays with the local test (lb-backend.test).
// Prints a JSON report; exit code 1 when a scenario failed.
import { randomBytes } from 'node:crypto';
import { CONFIG } from '../src/config.js';
import * as G from '../src/game/index.js';
import { toRun } from '../src/meta/ranking.js';
import { createOnlineBoard } from '../src/services/online-board.js';

const endpoint = (process.argv[2] || CONFIG.online.endpoint || '').replace(/\/+$/, '');
if (!/^https:\/\//.test(endpoint)) {
  console.error('no https endpoint (argument or CONFIG.online.endpoint)');
  process.exit(1);
}
const report = { endpoint, scenarios: [], problems: [] };
const sc = (n, name, ok, info) => {
  report.scenarios.push({ n, name, ok, ...(info === undefined ? {} : { info }) });
  if (!ok) report.problems.push(n + ' ' + name);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const SUBMIT_GAP = 21000; // the worker takes one result per player and 20 s
const CACHE = 31000; // the lists are cached 30 s at the edge

/** A real bot run (zone 1); extractAt 0 = never extract (ends at maxTime as a death). */
function botRun(seed, extractAt, maxTime) {
  const w = G.createWorld({ seed, characterId: 'vex', zoneIndex: 0, view: { w: 400, h: 866 }, runId: 'qa-' + randomBytes(5).toString('hex') });
  w.bot = { extractAt, extractFinal: true };
  const input = { mx: 0, my: 0 };
  while (w.time < maxTime) {
    if (w.state === 'levelup') G.applyChoice(w, G.botChoose(w));
    else if (w.state === 'portal') G.chooseExtraction(w, G.botPortal(w));
    else if (w.state !== 'playing') break;
    else {
      G.botInput(w, input);
      G.stepWorld(w, 1 / 60, input);
      w.events.clear();
    }
  }
  if (w.state === 'playing') G.abandonRun(w);
  return toRun(G.getRunSummary(w), { version: CONFIG.version, endedAt: Date.now() });
}

/** A device of its own (memory backend, optional switch to cut the network). */
function device() {
  const mem = new Map();
  const net = { offline: false };
  const fetchImpl = (url, opts) => (net.offline ? Promise.reject(new TypeError('Failed to fetch')) : fetch(url, opts));
  const board = createOnlineBoard({
    endpoint,
    backend: { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) },
    fetchImpl,
    timeoutMs: 15000,
  });
  return { board, net };
}

const high = botRun('lb-s-high', 2, 900);
const low = botRun('lb-s-low', 0, 45);
const mid = botRun('lb-s-mid', 1, 900);
report.runs = { high: high.score, low: low.score, mid: mid.score };
if (!(high.score > low.score)) report.problems.push('setup: the high run must outscore the low run');

const nameA = 'QA_' + randomBytes(3).toString('hex');
const nameX = 'QA_' + randomBytes(3).toString('hex');
const A = device();
const D1 = device();
const D2 = device();
const accounts = [];
try {
  // 1 free name
  const free = await A.board.checkName(nameA);
  sc(1, 'freier Name', free.available === true, free);
  const regA = await A.board.register(nameA);
  if (regA.ok) accounts.push(A);
  report.problems.push(...(regA.ok ? [] : ['setup: register A ' + (regA.error || '')]));
  await sleep(700);
  // 2 taken name
  const taken = await D1.board.checkName(nameA);
  sc(2, 'vergebener Name', taken.available === false && taken.reason === 'taken', taken);
  await sleep(700);
  // 3 upper / lower case are the same name
  const upper = await D1.board.checkName(nameA.toUpperCase().replace('QA_', 'qa_'));
  sc(3, 'Groß- und Kleinschreibung', upper.available === false && upper.reason === 'taken', upper);
  // 4 the same new name registered at the same time on two devices: exactly one wins
  const [r1, r2] = await Promise.all([D1.board.register(nameX), D2.board.register(nameX)]);
  const winners = [r1, r2].filter((r) => r.ok);
  const B = r1.ok ? D1 : D2;
  if (r1.ok) accounts.push(D1);
  if (r2.ok) accounts.push(D2);
  sc(4, 'gleichzeitige Registrierung', winners.length === 1 && [r1, r2].some((r) => !r.ok && r.error === 'taken'), { first: r1.ok || r1.error, second: r2.ok || r2.error });
  // 5 new record
  A.board.enqueue(high);
  const f5 = await A.board.flush();
  const b5 = f5.results && f5.results[0] && f5.results[0].boards && f5.results[0].boards.alltime;
  sc(5, 'neuer Rekord', f5.sent === 1 && !!b5 && b5.improved === true && b5.best === high.score, { sent: f5.sent, alltime: b5, error: f5.error || null });
  // 6 a lower score keeps the record
  await sleep(SUBMIT_GAP);
  A.board.enqueue(low);
  const f6 = await A.board.flush();
  const b6 = f6.results && f6.results[0] && f6.results[0].boards && f6.results[0].boards.alltime;
  sc(6, 'niedrigere Punktzahl', f6.sent === 1 && !!b6 && b6.improved === false && b6.best === high.score, { alltime: b6, error: f6.error || null });
  // 7 tie: B reaches exactly A's score later – A stays ahead (the earlier record wins)
  B.board.enqueue({ ...high, runId: 'qa-' + randomBytes(5).toString('hex'), endedAt: Date.now() });
  const f7 = await B.board.flush();
  const b7 = f7.results && f7.results[0] && f7.results[0].boards && f7.results[0].boards.alltime;
  const rankA = (await A.board.me('alltime')).rank;
  sc(7, 'Gleichstand', !!b7 && b7.best === high.score && Number.isInteger(rankA) && Number.isInteger(b7.rank) && rankA < b7.rank, { rankA, rankB: b7 && b7.rank, error: f7.error || null });
  // 9 a result made offline waits in the outbox …
  await sleep(SUBMIT_GAP);
  A.net.offline = true;
  A.board.enqueue(mid);
  const f9 = await A.board.flush();
  sc(9, 'Highscore offline erzielt', f9.sent === 0 && f9.pending === 1 && f9.error === 'network', { pending: f9.pending, error: f9.error });
  // 10 … and goes out when the connection is back
  A.net.offline = false;
  // the outbox waits after a failure (30 s · 2^tries backoff) – the next flush after that sends it
  let f10 = await A.board.flush();
  for (let i = 0; i < 2 && f10.sent === 0; i++) {
    await sleep(31000);
    f10 = await A.board.flush();
  }
  sc(10, 'Verbindung kommt zurück', f10.sent === 1 && f10.pending === 0, { sent: f10.sent, pending: f10.pending, error: f10.error || null });
  // 11 a manipulated result never reaches the list
  await sleep(SUBMIT_GAP);
  const forged = { ...high, runId: 'qa-' + randomBytes(5).toString('hex'), kills: high.kills * 1000, score: high.score * 50, endedAt: Date.now() };
  B.board.enqueue(forged);
  const f11 = await B.board.flush();
  const r11 = f11.results && f11.results[0];
  const b11 = r11 && r11.boards && r11.boards.alltime;
  sc(11, 'manipulierte Einsendung', (r11 && r11.flagged === true) || (f11.sent === 0 && f11.pending === 0), { flagged: r11 && r11.flagged, best: b11 && b11.best, error: f11.error || null });
  // 12 the same run twice counts once
  await sleep(SUBMIT_GAP);
  A.board.enqueue(high);
  const f12 = await A.board.flush();
  const r12 = (f12.results || []).find((r) => r.runId === high.runId);
  sc(12, 'doppelter Run', !!r12 && r12.duplicate === true && (f12.results || []).length === 1, { result: r12 || null, sent: f12.sent, error: f12.error || null });
  // 13 server outage: the client answers, nothing throws, the run stays for later
  const down = createOnlineBoard({ endpoint: 'https://void-runners-lb.invalid', backend: { getItem: () => null, setItem() {}, removeItem() {} }, timeoutMs: 5000 });
  const t13 = await down.top('alltime');
  sc(13, 'Serverausfall', Array.isArray(t13.entries) && t13.entries.length === 0 && (t13.error === 'network' || t13.error === 'timeout'), { error: t13.error });
  // 14 the list follows (after the 30 s edge cache)
  await sleep(CACHE);
  const top = await A.board.top('alltime', 100);
  const ea = (top.entries || []).find((e) => e.name === nameA);
  const eb = (top.entries || []).find((e) => e.name === nameX);
  sc(14, 'Aktualisierung der Rangliste', !!ea && !!eb && ea.score === high.score && eb.score === high.score && ea.rank < eb.rank && !(top.entries || []).some((e) => e.score > high.score && /^QA_/.test(e.name)), { a: ea, b: eb, error: top.error || null });
  sc(8, 'Spieler außerhalb der Top 100', true, 'nur lokal (tests/lb-backend.test.mjs): live bräuchte es über 100 Konten');
} finally {
  for (const d of accounts) {
    const rm = await d.board.remove();
    if (!rm.ok) report.problems.push('cleanup: ' + (rm.error || 'remove failed'));
  }
  report.cleanup = accounts.length + ' test player(s) deleted';
}
report.scenarios.sort((a, b) => a.n - b.n);
console.log(JSON.stringify(report, null, 1));
process.exit(report.problems.length ? 1 : 0);
