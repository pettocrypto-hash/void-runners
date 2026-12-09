// Worker for tests/ranking.test.mjs: one bot run (real simulation) → its summary, the submitted run and
// the leaderboard verdict. Not a test file itself (no .test.mjs).
// 2.2 C: also a weekly run (j.weekly = { week, mutators, pay }: the world itself plays it at heat 0 without the shop
// or a relic; no revive, as main.js offers none there) and a relic run (j.relic: normal rules plus the relic) – both
// submitted and judged on the v2 path (toRunV2 / checkRunV2) – and the orientation (j.landscape, j.view). The credits
// the run banked and left on the field come back as well: tools/balance/weekly.mjs measures the server's limits
// (ranking.js WEEKLY_LIMITS / RELIC_LIMITS) and the user's credit rule with this worker.
import { parentPort, workerData } from 'node:worker_threads';
import * as G from '../src/game/index.js';
import { CONFIG } from '../src/config.js';
import { checkRun, checkRunV2, toRun, toRunV2 } from '../src/meta/ranking.js';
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
  view: j.view || { w: 400, h: 866 },
  landscape: j.landscape === true, // 2.2 C: the run's frame (landscape is the default since 2.1)
  relic: j.relic, // 2.2 C (undefined: none)
  weekly: j.weekly, // 2.2 C (undefined: none)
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
  if (w.state === 'dead' && j.adRevive && !adRevived && !w.daily && !w.weekly) {
    // the rewarded revive main.js offers once per run (outside the daily and – 2.2 C – the weekly), at its 50 % HP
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
// 2.2 C: a weekly or relic run goes over /v2 (main.js queueOnline), as 2.2.0 (the plan rows' minVersion) – a weekly
// run ends on the Wednesday of its own week, so the server takes it as this week's
const v2 = summary.weekly !== undefined || summary.relic !== undefined;
const endedAt = j.weekly ? Date.parse(j.weekly.week + 'T12:00:00Z') + 2 * 86400000 : Date.UTC(2026, 11, 2, 12, 0, 0);
const run = v2 ? toRunV2(summary, { version: '2.2.0', endedAt }) : toRun(summary, { version: '2.0.0', endedAt });
const verdict = v2 ? checkRunV2(run, { now: endedAt, minVersion: '2.0.1' }) : checkRun(run, { now: endedAt, minVersion: '2.0.0' });
// 2.2 C: the credit coins (tier 0) and the boss loot (caches of tier 1, chests) still on the field when the run ended
// (tests/weekly-sim.test.mjs fieldPay): an extraction leaves them behind
const field = { coins: 0, loot: 0 };
for (let i = 0; i < w.pickups.count; i++) {
  const p = w.pickups.items[i];
  if (!p.alive) continue;
  if (p.kind === 'credit' && p.tier !== 1) field.coins += p.value;
  else if (p.kind === 'chest' || (p.kind === 'credit' && p.tier === 1)) field.loot += p.value;
}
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
  // 2.2 C: what the run banked, its outcome and what it showed of its week (tools/balance/weekly.mjs)
  v2,
  outcome: summary.outcome,
  bossKilled: summary.bossKilled,
  portalsOpened: summary.portalsOpened,
  credits: { kept: summary.creditsKept, earned: summary.credits, ...field },
  weekly: summary.weekly === undefined ? null : summary.weekly,
  mutators: summary.mutators === undefined ? null : summary.mutators,
  relic: summary.relic === undefined ? null : summary.relic,
  rules: w.rules ? { ...w.rules } : null,
  daily: w.daily,
  heat: w.heat,
  meta: w.meta !== null,
});
