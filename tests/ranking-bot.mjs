// Worker for tests/ranking.test.mjs: one bot run (real simulation) → its summary, the submitted run and
// the leaderboard verdict. Not a test file itself (no .test.mjs).
// 2.2 C: also a weekly run (j.weekly = { week, mutators, pay }: the world itself plays it at heat 0 without the shop
// or a relic; no revive, as main.js offers none there) and a relic run (j.relic: normal rules plus the relic) – both
// submitted and judged on the v2 path (toRunV2 / checkRunV2) – and the orientation (j.landscape, j.view). The credits
// the run banked and left on the field come back as well: tools/balance/weekly.mjs measures the server's limits
// (ranking.js WEEKLY_LIMITS / RELIC_LIMITS) and the user's credit rule with this worker.
// 2.2 A: an abyss run (j.abyss = { exit: k }: createWorld({ abyss: true }), the bot leaves at the golden portal once k
// depth bosses fell, 0 never – game/bot.js abyssExit) on the v2 path (toRunV2 → checkRunV2 → checkAbyssRun), with its
// depth in the trace rows. tools/balance/abyss.mjs measures the mode and ABYSS_LIMITS with it:
//   j.forks [k, …]: when depth boss k falls, a copy of the run (snapshot → restore, the bot's state copied) plays that
//     exit to its end while the run dives on – the exit runs without playing their first part again;
//   j.meta 'mid': every upgrade at half its maximum (rounded up), abilities at 2, no Kernboost, arsenal weapon or skin;
//   j.lag n: the bot decides every n frames (tools/balance/lib.mjs 'lag'); without it every frame, as before;
//   j.envelope: every second judged as a run that ended there (dead; extracted too while a golden portal is open);
//   j.summary: the summary itself comes back (pass and mastery XP: meta/battlepass.js runPassXp);
//   j.pacts (2.3 D): the bot's pact policy after every warden – 'none' (default: declines) or 'first' (game/bot.js
//     botPact); the run waits in state 'pact' until the bot chose (choosePact), here and in every exit copy.
// None of these change a job without them.
import { parentPort, workerData } from 'node:worker_threads';
import * as G from '../src/game/index.js';
import { CONFIG } from '../src/config.js';
import { performance } from 'node:perf_hooks';
import { ABYSS_LIMITS, abyssLine, checkRun, checkRunV2, toRun, toRunV2 } from '../src/meta/ranking.js';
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

// 2.2 A: the middle of the road (tools/balance/abyss.mjs 'mid', A-BAUPLAN §5)
function midMeta() {
  const profile = { upgrades: {}, overclock: 0, overclockOpen: false, abilities: {}, weapons: [], characters: Object.keys(CONFIG.characters) };
  for (const id in CONFIG.shop.upgrades) profile.upgrades[id] = Math.ceil(upgradeMaxLevel(id) / 2);
  for (const id of abilityIds()) profile.abilities[id] = Math.min(2, abilityMaxLevel());
  return computeMetaBonuses(profile);
}

const j = workerData;
const abyssJob = j.abyss !== undefined && j.abyss !== null;
const w = G.createWorld({
  seed: j.seed,
  characterId: j.characterId,
  zoneIndex: j.zoneIndex,
  heat: j.heat,
  meta: j.meta === 'mid' ? midMeta() : j.meta ? maxMeta(j.skin) : null,
  daily: !!j.daily,
  runId: 'rk-' + j.seed.replace(/[^a-z0-9]/gi, '').toLowerCase().slice(0, 30),
  view: j.view || { w: 400, h: 866 },
  landscape: j.landscape === true, // 2.2 C: the run's frame (landscape is the default since 2.1)
  relic: j.relic, // 2.2 C (undefined: none)
  weekly: j.weekly, // 2.2 C (undefined: none)
  abyss: abyssJob ? true : undefined, // 2.2 A
});
w.bot = { extractAt: j.extractAt, extractFinal: j.extractFinal, abilities: true };
if (abyssJob) {
  w.bot.abyssExit = Number(j.abyss.exit) || 0;
  w.bot.pacts = j.pacts === 'first' ? 'first' : 'none'; // 2.3 D
}
if (j.god) w.debug.god = true;
const input = { mx: 0, my: 0 };
let guard = 0;
let adRevived = false;
// j.trace (tools/ranking-envelope.mjs): the running counts once per second – [s, kills, level,
// mini-bosses, zone boss 0/1] – so the points a run had at every moment can be measured; 2.2 A: an abyss run adds its
// depth and the enemies alive ([…, depth, alive])
const trace = j.trace ? [] : null;
let traced = -1;
// 2.2 C/A: the run's end on the server's clock (a weekly run on the Wednesday of its week)
const endedAt = j.weekly ? Date.parse(j.weekly.week + 'T12:00:00Z') + 2 * 86400000 : Date.UTC(2026, 11, 2, 12, 0, 0);
// 2.2 A: the abyss extras (all null/0 outside them)
const lag = Number.isInteger(j.lag) && j.lag > 1 ? j.lag : 1;
const held = { mx: 0, my: 0, ab: 0 };
let lagLeft = 0;
const env = abyssJob && j.envelope ? { killsRatio: 0, killsAt: 0, levelRatio: 0, levelAt: 0, flags: 0, judged: 0, exits: 0, errors: [] } : null;
const forks = abyssJob && Array.isArray(j.forks) ? j.forks.slice() : [];
const exits = [];
let forkDue = 0;
let bossesSeen = 0;
const perf = abyssJob ? { alive: [], maxAlive: 0, minutes: [], t0: performance.now(), lastMs: performance.now(), lastMin: 0, lastSample: -1 } : null;
while (w.time < j.maxTime) {
  if (trace && Math.floor(w.time) > traced) {
    traced = Math.floor(w.time);
    if (w.abyss) trace.push([traced, w.kills, w.level, w.miniBossKills, w.bossKilled ? 1 : 0, w.abyss.depth, w.enemies.count]);
    else trace.push([traced, w.kills, w.level, w.miniBossKills, w.bossKilled ? 1 : 0]);
    if (env) envelopeAt(w, traced);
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
  if (w.state === 'pact') {
    // 2.3 D: the abyss's pacts after a warden – the bot's choice (one of the offer or none: never refused)
    if (++guard > 5 || !G.choosePact(w, G.botPact(w))) break;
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
  if (forkDue > 0) {
    exits.push(playExit(w, forkDue, adRevived));
    forkDue = 0;
  }
  if (lag > 1) {
    if (--lagLeft <= 0) {
      G.botInput(w, held);
      lagLeft = lag;
    }
    input.mx = held.mx;
    input.my = held.my;
    input.ab = held.ab || 0;
    held.ab = 0; // an ability press is a single event
  } else G.botInput(w, input);
  G.stepWorld(w, 1 / 60, input);
  w.events.clear();
  if (perf !== null) afterStep(w);
}
const summary = G.getRunSummary(w);
// 2.2 C: a weekly or relic run goes over /v2 (main.js queueOnline), as 2.2.0 (the plan rows' minVersion) – a weekly
// run ends on the Wednesday of its own week, so the server takes it as this week's; 2.2 A: an abyss run too
const v2 = summary.abyss !== undefined || summary.weekly !== undefined || summary.relic !== undefined;
const run = v2 ? toRunV2(summary, { version: CONFIG.version, endedAt }) : toRun(summary, { version: '2.0.0', endedAt });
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
  // 2.2 A: the abyss run (null outside it)
  // 2.3 C/D: its wage (all it banked) and the pacts it took
  abyss: w.abyss ? { depth: w.abyss.depth, bosses: w.abyss.bosses, minis: w.abyss.minis, gate: w.abyss.gate, wage: w.abyss.wage, pacts: w.abyss.pacts.slice(), dev: w.abyss.dev } : null,
  envelope: env,
  exits: abyssJob ? exits : null,
  perf: perf === null ? null : { maxAlive: perf.maxAlive, alive: perf.alive, minutes: perf.minutes, ms: Math.round(performance.now() - perf.t0) },
  deathBy: summary.outcome !== 'dead' ? summary.outcome : summary.deathContext && summary.deathContext.boss ? 'boss' + summary.deathContext.boss.kind : 'horde',
  summary: j.summary ? summary : undefined,
});

/** 2.2 A (j.envelope): the verdict of the run had it ended now – dead, and extracted while a golden portal is open. */
function envelopeAt(world, s) {
  if (s < 1) return; // the server takes no run under a second (checkAbyssRun: time ≥ 1)
  const judge = (extracted) => {
    const sum = G.getRunSummary(world);
    if (extracted) sum.outcome = 'extracted';
    const run = toRunV2(sum, { version: CONFIG.version, endedAt });
    const v = checkRunV2(run, { now: endedAt, minVersion: '2.0.1' });
    env.judged++;
    if (!v.ok) {
      if (env.errors.length < 5) env.errors.push([s, v.error, extracted]);
      return;
    }
    env.flags |= v.flags;
    const k = run.kills / abyssLine(ABYSS_LIMITS.killsAt, run.time);
    const l = run.level / abyssLine(ABYSS_LIMITS.levelAt, run.time);
    if (k > env.killsRatio) {
      env.killsRatio = k;
      env.killsAt = s;
    }
    if (l > env.levelRatio) {
      env.levelRatio = l;
      env.levelAt = s;
    }
  };
  judge(false);
  if (world.portal !== null && world.portal.final) {
    env.exits++;
    judge(true);
  }
}

/** 2.2 A: after every step of an abyss run – enemies alive, the time per simulated minute, a depth boss fallen. */
function afterStep(world) {
  const n = world.enemies.count;
  if (n > perf.maxAlive) perf.maxAlive = n;
  const sec = Math.floor(world.time);
  if (sec % 10 === 0 && sec !== perf.lastSample) {
    perf.lastSample = sec;
    perf.alive.push([sec, world.abyss.depth, n]);
  }
  const min = Math.floor(world.time / 60);
  if (min > perf.lastMin) {
    const now = performance.now();
    perf.minutes.push([min, world.abyss.depth, n, Math.round(now - perf.lastMs)]);
    perf.lastMs = now;
    perf.lastMin = min;
  }
  if (world.abyss.bosses > bossesSeen) {
    bossesSeen = world.abyss.bosses;
    if (forks.includes(bossesSeen)) forkDue = bossesSeen;
  }
}

/**
 * 2.2 A (j.forks): a copy of the run from now on, leaving at the golden portal after depth boss k – the run itself
 * dives on. Returns what that exit run brought: its end, time, depth, counts, credits, verdict and summary.
 */
function playExit(world, k, revived) {
  const t0 = performance.now();
  const r = G.restoreWorld(JSON.parse(JSON.stringify(G.snapshotWorld(world))));
  if (r === null) return { k, error: 'restore' };
  r.bot = { ...world.bot, abyssExit: k };
  const inp = { mx: 0, my: 0, ab: 0 };
  const hold = { mx: 0, my: 0, ab: 0 };
  let left = 0;
  let g = 0;
  let ad = revived;
  while (r.time < j.maxTime) {
    if (r.state === 'levelup') {
      if (++g > 500) break;
      G.applyChoice(r, G.botChoose(r));
      continue;
    }
    if (r.state === 'portal') {
      if (++g > 5) break;
      G.chooseExtraction(r, G.botPortal(r));
      continue;
    }
    if (r.state === 'pact') {
      if (++g > 5 || !G.choosePact(r, G.botPact(r))) break; // 2.3 D
      continue;
    }
    if (r.state === 'dead' && j.adRevive && !ad) {
      ad = true;
      G.revivePlayer(r, 0.5);
      continue;
    }
    g = 0;
    if (r.state !== 'playing') break;
    if (lag > 1) {
      if (--left <= 0) {
        G.botInput(r, hold);
        left = lag;
      }
      inp.mx = hold.mx;
      inp.my = hold.my;
      inp.ab = hold.ab || 0;
      hold.ab = 0;
    } else G.botInput(r, inp);
    G.stepWorld(r, 1 / 60, inp);
    r.events.clear();
    // the golden portal is gone and the run still plays: this exit is missed – it would only dive on
    if (r.portal === null && r.abyss.bosses === k && r.time > world.time + CONFIG.portal.finalLife + 1) break;
  }
  const s = G.getRunSummary(r);
  const run = toRunV2(s, { version: CONFIG.version, endedAt });
  const verdict = checkRunV2(run, { now: endedAt, minVersion: '2.0.1' });
  return { k, state: r.state, outcome: s.outcome, time: s.time, depth: r.abyss.depth, bosses: r.abyss.bosses, pacts: r.abyss.pacts.slice(), kills: s.kills, level: s.level, credits: { kept: s.creditsKept, earned: s.credits }, verdict, summary: j.summary ? s : undefined, ms: Math.round(performance.now() - t0) };
}
