// Measures the honest score envelope of the global leaderboard (src/meta/ranking.js ENVELOPE): strong
// bot runs (real simulation, tests/ranking-bot.mjs) to the death – the shop's real maximum with the
// Kernboost, every ability, Phönix-Protokoll and the ad revive, every runner × zone × heat 0–10; the
// daily without the shop at heat 0 – and the points each run had at every second. Prints per heat
// the best points by minute, the longest run and the best result, and fits nothing itself: the
// numbers in ranking.js are read from this table (and re-checked by tests/ranking.test.mjs).
//   node tools/ranking-envelope.mjs [--seeds 3] [--daily-seeds 8] [--prefix env] [--policies] [--json out.json]
//                                   [--workers N] [--relic <id>]
//     --prefix    another seed family (a second, independent measurement)
//     --policies  also extracting runs (portal 2 or 4, the golden portal) besides runs to the death
//     --workers   at most N worker threads (default: all cores but one) – 2.2 C: half of them while other tests run
//     --relic     2.2 C: every ALLZEIT run wears this relic (CONFIG.relics; judged by checkRunV2 like main.js sends it),
//                 no daily runs (a relic never plays the daily) – the envelope of one relic, for its RELIC_LIMITS entry
//                 (tools/balance/weekly.mjs measures every relic and the weekly plan at once)
import { Worker } from 'node:worker_threads';
import { availableParallelism } from 'node:os';
import { writeFileSync } from 'node:fs';
import { CONFIG } from '../src/config.js';

const arg = (name, def) => {
  const i = process.argv.indexOf(name);
  return i > 0 && process.argv[i + 1] ? process.argv[i + 1] : def;
};
const SEEDS = Number(arg('--seeds', 3));
const RELIC = arg('--relic', '');
if (RELIC && !(CONFIG.relics && CONFIG.relics.order.includes(RELIC))) throw new Error(`unknown relic ${RELIC}`);
const DAILY_SEEDS = RELIC ? 0 : Number(arg('--daily-seeds', 8));
const OUT = arg('--json', '');
const PREFIX = arg('--prefix', 'env');
const WORKERS = Math.max(1, Math.min(availableParallelism() - 1, Number(arg('--workers', 0)) || availableParallelism() - 1));
const POLICIES = process.argv.includes('--policies')
  ? [{ extractAt: 0, extractFinal: false }, { extractAt: 2, extractFinal: true }, { extractAt: 4, extractFinal: true }, { extractAt: 0, extractFinal: true }]
  : [{ extractAt: 0, extractFinal: false }];
const R = CONFIG.daily.score;

const jobs = [];
for (const characterId of Object.keys(CONFIG.characters)) {
  for (let zoneIndex = 0; zoneIndex < CONFIG.zones.length; zoneIndex++) {
    for (let heat = 0; heat <= CONFIG.heat.max; heat++) {
      for (let s = 0; s < SEEDS; s++) {
        const policy = POLICIES[(s + heat + zoneIndex) % POLICIES.length];
        const seed = RELIC ? `${PREFIX}-${RELIC}-${characterId}-${zoneIndex}-${heat}-${s}` : `${PREFIX}-${characterId}-${zoneIndex}-${heat}-${s}`;
        jobs.push({ kind: 'alltime', seed, characterId, zoneIndex, heat, meta: true, adRevive: true, ...(RELIC ? { relic: RELIC } : {}), ...policy, maxTime: 1500, trace: true });
      }
    }
    for (let s = 0; s < DAILY_SEEDS; s++) {
      const month = PREFIX === 'env' ? 11 : 10; // another family: other days
      const day = `2026-${String(month + Math.floor(s / 28)).padStart(2, '0')}-${String((s % 28) + 1).padStart(2, '0')}`;
      const policy = POLICIES[s % POLICIES.length];
      jobs.push({ kind: 'daily', seed: `daily-${day}`, characterId, zoneIndex, heat: 0, meta: false, daily: true, ...policy, maxTime: 1500, trace: true });
    }
  }
}

function runAll(list) {
  const file = new URL('../tests/ranking-bot.mjs', import.meta.url);
  const limit = WORKERS;
  const out = [];
  let next = 0;
  let active = 0;
  return new Promise((resolve, reject) => {
    const launch = () => {
      while (active < limit && next < list.length) {
        const job = list[next++];
        active++;
        const w = new Worker(file, { workerData: job });
        w.once('message', (r) => {
          out.push(r);
          if (out.length % 25 === 0) process.stderr.write(`${out.length}/${list.length}\n`);
        });
        w.once('error', reject);
        w.once('exit', () => {
          active--;
          if (next >= list.length && active === 0) resolve(out);
          else launch();
        });
      }
    };
    launch();
  });
}

/** The points of a run at second s of its trace row (no extraction: that is added on top). */
const pointsAt = ([s, kills, level, minis, boss]) => kills * R.kill + s * R.second + level * R.level + minis * R.miniBoss + boss * R.boss;

const t0 = Date.now();
const results = await runAll(jobs);
const groups = new Map(); // 'alltime:<heat>' | 'daily' → { best[s], longest, top, runs }
for (const r of results) {
  const key = r.job.kind === 'daily' ? 'daily' : `alltime:${r.job.heat}`;
  let g = groups.get(key);
  if (!g) groups.set(key, (g = { best: [], longest: 0, top: 0, topRun: null, runs: 0, zoneTop: {} }));
  g.runs++;
  g.longest = Math.max(g.longest, r.time);
  const final = r.run.score;
  if (final > g.top) {
    g.top = final;
    g.topRun = { seed: r.job.seed, time: Math.round(r.time), kills: r.kills, level: r.level, state: r.state };
  }
  g.zoneTop[r.job.zoneIndex] = Math.max(g.zoneTop[r.job.zoneIndex] || 0, final);
  for (const row of r.trace || []) g.best[row[0]] = Math.max(g.best[row[0]] || 0, pointsAt(row));
  if (r.verdict.flags) console.log(`flagged honest run ${r.job.seed}: ${r.verdict.flags}`);
  if (!r.verdict.ok) console.log(`refused honest run ${r.job.seed}: ${r.verdict.error}`); // 2.2 C: a relic without RELIC_LIMITS
}
const keys = [...groups.keys()].sort((a, b) => (a === 'daily' ? 1 : b === 'daily' ? -1 : Number(a.split(':')[1]) - Number(b.split(':')[1])));
const minutes = Array.from({ length: 16 }, (_, m) => m * 60);
console.log(`${results.length} runs in ${Math.round((Date.now() - t0) / 1000)} s (${SEEDS} seeds per runner × zone × heat, ${DAILY_SEEDS} daily seeds per runner × zone${RELIC ? `, relic ${RELIC}` : ''}, ${WORKERS} workers)`);
console.log('board       runs longest   best  ' + minutes.slice(1).map((s) => String(s / 60).padStart(7)).join(''));
const json = {};
for (const k of keys) {
  const g = groups.get(k);
  // the best points reached by second s by any run still alive then (running maximum over time)
  let run = 0;
  const env = [];
  for (let s = 0; s < g.best.length; s++) {
    run = Math.max(run, g.best[s] || 0);
    env.push(run);
  }
  json[k] = { runs: g.runs, longest: Math.round(g.longest), top: g.top, topRun: g.topRun, zoneTop: g.zoneTop, env };
  console.log(
    `${k.padEnd(11)} ${String(g.runs).padStart(4)} ${String(Math.round(g.longest)).padStart(7)} ${String(g.top).padStart(6)}  ` +
      minutes.slice(1).map((s) => String(s < env.length ? env[s] : '-').padStart(7)).join(''),
  );
}
if (OUT) writeFileSync(OUT, JSON.stringify(json));
