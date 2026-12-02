// End-to-end check of the LIVE leaderboard worker with the game's own client (src/services/online-board.js).
//
//   node tools/lb-live-check.mjs [endpoint]      default: CONFIG.online.endpoint
//
// Plays one real bot run (src/game, zone 1, extraction), then against the live server: name check,
// registration of a throw-away player (QA_<random>), submit through the outbox, the run in the
// all-time list and the player's own rank, CORS for the app (https://localhost), the GitHub Pages site
// and a foreign origin (must be refused) – and finally deletes the test player with every result
// (board.remove()). Prints a JSON report; exit code 1 when a step failed. Never touches real players.
import { randomBytes } from 'node:crypto';
import { CONFIG } from '../src/config.js';
import * as G from '../src/game/index.js';
import { toRun } from '../src/meta/ranking.js';
import { createOnlineBoard } from '../src/services/online-board.js';

const endpoint = (process.argv[2] || CONFIG.online.endpoint || '').replace(/\/+$/, '');
const report = { endpoint, steps: [], problems: [] };
const step = (name, ok, info) => {
  report.steps.push({ name, ok, ...(info === undefined ? {} : { info }) });
  if (!ok) report.problems.push(name);
};
if (!/^https:\/\//.test(endpoint)) {
  console.error('no https endpoint (argument or CONFIG.online.endpoint)');
  process.exit(1);
}

// a real run: the 1.1.2-era bot, zone 1, extraction at the first portal
const w = G.createWorld({ seed: 'lb-live-' + Date.now(), characterId: 'vex', zoneIndex: 0, view: { w: 400, h: 866 }, runId: 'qa-live-' + randomBytes(4).toString('hex') });
w.bot = { extractAt: 1, extractFinal: true };
const input = { mx: 0, my: 0 };
while (w.time < 900) {
  if (w.state === 'levelup') G.applyChoice(w, G.botChoose(w));
  else if (w.state === 'portal') G.chooseExtraction(w, G.botPortal(w));
  else if (w.state !== 'playing') break;
  else {
    G.botInput(w, input);
    G.stepWorld(w, 1 / 60, input);
    w.events.clear();
  }
}
const summary = G.getRunSummary(w);
const run = toRun(summary, { version: CONFIG.version, endedAt: Date.now() });
step('bot run', summary.outcome === 'extracted', { outcome: summary.outcome, time: Math.round(summary.time), kills: summary.kills });

// a device of its own (memory backend): never the real player's key
const mem = new Map();
const backend = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
const board = createOnlineBoard({ endpoint, backend, timeoutMs: 15000 });
step('client enabled', board.enabled === true);
const name = 'QA_' + randomBytes(3).toString('hex');
let registered = false;
try {
  const check = await board.checkName(name);
  step('name check', check.available === true, check);
  const reg = await board.register(name);
  registered = reg.ok === true;
  step('register', registered, { error: reg.error || null, reason: reg.reason || null });
  if (registered) {
    board.enqueue(run);
    const f = await board.flush();
    step('submit', f.sent === 1 && !f.error, { sent: f.sent, pending: f.pending, results: f.results, error: f.error || null });
    const top = await board.top('alltime', 100);
    const mine = (top.entries || []).find((e) => e && e.name === name);
    step('in the all-time list', !!mine, { entries: (top.entries || []).length, error: top.error || null });
    const me = await board.me('alltime');
    step('own rank', Number.isInteger(me.rank) && me.rank >= 1, { rank: me.rank, total: me.total, error: me.error || null });
  }
} finally {
  if (registered) {
    const rm = await board.remove();
    step('test player deleted', rm.ok === true, { error: rm.error || null });
    // the lists are cached 30 s at Cloudflare's edge (worker: Cache-Control max-age=30, saves the quota)
    await new Promise((r) => setTimeout(r, 31000));
    const after = await board.top('alltime', 100);
    step('gone from the list', !(after.entries || []).some((e) => e && e.name === name));
  }
}

// CORS: the app and the GitHub Pages site may call, a foreign origin may not
for (const [origin, allowed] of [['https://localhost', true], ['https://pettocrypto-hash.github.io', true], ['https://evil.example', false]]) {
  const res = await fetch(endpoint + '/v1/leaderboard/top?board=alltime', { method: 'OPTIONS', headers: { Origin: origin, 'Access-Control-Request-Method': 'GET' } });
  const got = res.headers.get('access-control-allow-origin');
  step('CORS ' + origin, allowed ? got === origin : got !== origin && got !== '*', { status: res.status, allowOrigin: got });
}

console.log(JSON.stringify(report, null, 1));
process.exit(report.problems.length ? 1 : 0);
