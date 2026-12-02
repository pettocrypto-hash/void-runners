// Worker for tests/ranking.test.mjs: one bot run (real simulation) → its summary, the submitted run and
// the leaderboard verdict. Not a test file itself (no .test.mjs).
import { parentPort, workerData } from 'node:worker_threads';
import * as G from '../src/game/index.js';
import { CONFIG } from '../src/config.js';
import { checkRun, toRun } from '../src/meta/ranking.js';
import { dailyScore } from '../src/meta/daily.js';

const MAX_META = {
  add: { armor: 3, regen: 0.6, crit: 0.15 },
  pct: { maxHp: 0.4, damage: 0.3, moveSpeed: 0.2, cooldown: -0.2, magnet: 0.6, area: 0.25, xpGain: 0.3, creditGain: 0.4, luck: 0.4, abilityCooldown: -0.2, hazardDamage: -0.3, bossDamage: 0.3 },
  rerolls: 3,
  revives: 1,
  retention: 0.2,
  weapons: ['railgun', 'mines'],
  abilities: { nova: 5, dash: 5, storm: 5 },
};

const j = workerData;
const w = G.createWorld({
  seed: j.seed,
  characterId: j.characterId,
  zoneIndex: j.zoneIndex,
  heat: j.heat,
  meta: j.meta ? MAX_META : null,
  daily: !!j.daily,
  runId: 'rk-' + j.seed.replace(/[^a-z0-9]/gi, '').toLowerCase().slice(0, 30),
  view: { w: 400, h: 866 },
});
w.bot = { extractAt: j.extractAt, extractFinal: j.extractFinal, abilities: true };
if (j.god) w.debug.god = true;
const input = { mx: 0, my: 0 };
let guard = 0;
while (w.time < j.maxTime) {
  if (w.state === 'levelup') {
    if (++guard > 500) break;
    G.applyChoice(w, G.botChoose(w));
    continue;
  }
  if (w.state === 'portal') {
    if (++guard > 5) break;
    G.chooseExtraction(w, G.botPortal(w));
    continue;
  }
  guard = 0;
  if (w.state !== 'playing') break;
  G.botInput(w, input);
  G.stepWorld(w, 1 / 60, input);
  w.events.clear();
}
const summary = G.getRunSummary(w);
const endedAt = Date.UTC(2026, 11, 2, 12, 0, 0);
const run = toRun(summary, { version: '2.0.0', endedAt });
const verdict = checkRun(run, { now: endedAt, minVersion: '2.0.0' });
parentPort.postMessage({
  job: j,
  state: w.state,
  time: w.time,
  kills: w.kills,
  level: w.level,
  run,
  verdict,
  dailyScore: dailyScore(summary).score,
  version: CONFIG.version,
});
