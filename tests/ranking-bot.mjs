// Worker for tests/ranking.test.mjs: one bot run (real simulation) → its summary, the submitted run and
// the leaderboard verdict. Not a test file itself (no .test.mjs).
import { parentPort, workerData } from 'node:worker_threads';
import * as G from '../src/game/index.js';
import { CONFIG } from '../src/config.js';
import { checkRun, toRun } from '../src/meta/ranking.js';
import { dailyScore } from '../src/meta/daily.js';
import { abilityIds, abilityMaxLevel, arsenalWeaponIds, computeMetaBonuses, upgradeMaxLevel } from '../src/meta/shop.js';
import { skinBonus } from '../src/meta/cosmetics.js';

// The strongest run a player can buy: every upgrade, the Kernboost and every ability at their maximum,
// every arsenal weapon – computed by the shop itself, so a new or stronger upgrade is measured too
// (2.0: the Kernboost's +50 % damage was missing from a hand-written copy).
// 2.1: … and the skin with the largest bonus, worn (cosmetics.skinBonus: a skin for money gives +20 % damage and
// +20 % HP) – `skin`: undefined = that one, null = none (the maximum of 2.0.4), an id = this skin.
function strongestSkin() {
  let best = null;
  let most = 0;
  for (const id in CONFIG.cosmetics.skins) {
    const b = skinBonus(id);
    const sum = b ? (b.damage || 0) + (b.maxHp || 0) : 0;
    if (sum > most) {
      best = id;
      most = sum;
    }
  }
  return best;
}

function maxMeta(skin) {
  const profile = { upgrades: {}, overclock: Number.MAX_SAFE_INTEGER, overclockOpen: true, abilities: {}, weapons: arsenalWeaponIds(), characters: Object.keys(CONFIG.characters) };
  const worn = skin === undefined ? strongestSkin() : skin;
  if (worn) profile.cosmetics = { owned: ['default', worn], selected: worn };
  for (const id in CONFIG.shop.upgrades) profile.upgrades[id] = upgradeMaxLevel(id);
  for (const id of abilityIds()) profile.abilities[id] = abilityMaxLevel();
  return computeMetaBonuses(profile);
}

const j = workerData;
const w = G.createWorld({
  seed: j.seed,
  characterId: j.characterId,
  zoneIndex: j.zoneIndex,
  heat: j.heat,
  meta: j.meta ? maxMeta(j.skin) : null,
  daily: !!j.daily,
  runId: 'rk-' + j.seed.replace(/[^a-z0-9]/gi, '').toLowerCase().slice(0, 30),
  view: { w: 400, h: 866 },
});
w.bot = { extractAt: j.extractAt, extractFinal: j.extractFinal, abilities: true };
if (j.god) w.debug.god = true;
const input = { mx: 0, my: 0 };
let guard = 0;
let adRevived = false;
// j.trace (tools/ranking-envelope.mjs): the running counts once per second – [s, kills, level,
// mini-bosses, zone boss 0/1] – so the points a run had at every moment can be measured
const trace = j.trace ? [] : null;
let traced = -1;
while (w.time < j.maxTime) {
  if (trace && Math.floor(w.time) > traced) {
    traced = Math.floor(w.time);
    trace.push([traced, w.kills, w.level, w.miniBossKills, w.bossKilled ? 1 : 0]);
  }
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
  if (w.state === 'dead' && j.adRevive && !adRevived && !w.daily) {
    // the rewarded revive main.js offers once per run (outside the daily), at its 50 % HP
    adRevived = true;
    G.revivePlayer(w, 0.5);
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
  revives: w.revives,
  run,
  verdict,
  dailyScore: dailyScore(summary).score,
  stats: { damage: w.stats.damage, maxHp: w.stats.maxHp }, // 2.1: what the run really played with (the worn skin's bonus)
  version: CONFIG.version,
  trace,
});
