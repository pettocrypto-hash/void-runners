// tools/balance: 2.2 C (PLAN-2.2.md C, group L „Messen und Grenzen“) – honest bot runs of the weekly challenge and of
// relic runs, measured for the server's limits (src/meta/ranking.js WEEKLY_LIMITS / RELIC_LIMITS, checkRunV2) and for
// the user's credit rule: no new mode pays more than a normal run (≤ 1.15 × the same run without the mutator).
//   part=weekly  every plan row (meta/weekplan.js weekPlan of each CONFIG.weekly.rotations week) × policy × seed: the
//                weekly run as main.js starts it (heat 0, no shop, abilities at level 1, no revive, pay 1) and the same
//                run without its mutators – a normal run at heat 0 without the shop, with the same seed, frame, aim box
//                and policy. → (a) what both banked, pooled over the seeds – and for the pairs that end alike
//                ('alike': the zone boss on both sides or on neither), (b) whether the zone boss fell (tier 3) – also
//                without the mutators and for a player that cannot die –, (c) the shares of the limits. Seed 0 is
//                the week's own seed ('weekly-<Monday>', the one every player plays).
//   part=relic   every relic – and, as the yardstick, no relic ('none') – × runner × zone × heat (0, the middle, the
//                zone's cap) × policy × seed: normal rules plus the relic, the shop's real maximum with the Kernboost and
//                the strongest skin, Phönix-Protokoll and the ad revive, as tools/ranking-envelope.mjs measures ALLZEIT.
// Every run goes through tests/ranking-bot.mjs (the worker of tests/ranking.test.mjs): the same harness as the tests.
// A share is a value over its flag line at factor 1 – kills / LIMITS.killsAt, level / LIMITS.levelAt, points /
// scoreLimit (a weekly run: the daily's, heat 0; a relic run: the normal one at the heat it played) – so 1 is the line
// of a factor of 1 and the envelope share of ranking.js's comments is 1.25 × it (ENVELOPE.factor). A run counts as it
// ended and at every second it lived: as a death then, and inside an open portal window or the golden portal's time
// after the zone boss as an extraction then (+ extract) – the extracting policies are covered between their portals
// too. Every run's own verdict is checkRunV2's with today's limits ('flagged' = an honest run with flags).
// Usage: node tools/balance/weekly.mjs [part=weekly,relic] [seeds=8] [relicSeeds=2] [workers=<half the cores>]
//        [prefix=wk] [rows=0,1,…] [relics=glass,…,none] [heats=mid|ends|all] [god=0] [json=out.json]
//   seeds       per plan row and policy (weekly; each weekly run has its run without mutators: 2 runs per seed)
//   relicSeeds  per relic × runner × zone × heat × policy
//   prefix      another seed family (an independent measurement); the week's own seed stays seed 0
//   combos      instead of the plan's rows: <row>:<runner>:<zoneIndex>:<mutator+mutator>;… – a candidate row in the week
//               (and with the seeds) of plan row <row>, before it is written into the plan (verdicts: 'week')
import { Worker } from 'node:worker_threads';
import { availableParallelism } from 'node:os';
import { writeFileSync } from 'node:fs';
import { pool } from './lib.mjs';
import { CONFIG } from '../../src/config.js';
import { weekPlan } from '../../src/meta/weekplan.js';
import { weeklyTierOf } from '../../src/meta/weekly.js';
import { ENVELOPE, LIMITS, RELIC_LIMITS, WEEKLY_LIMITS, runScore, scoreLimit } from '../../src/meta/ranking.js';

const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, '').split('=')));
const PARTS = (args.part || 'weekly,relic').split(',');
const SEEDS = +(args.seeds || 8);
const RELIC_SEEDS = +(args.relicSeeds || 2);
const PREFIX = args.prefix || 'wk';
const GOD = args.god !== '0';
const HEATS = args.heats || 'mid';
// group W's child-process tests run at the same time: half the cores unless asked (never all of them)
const WORKERS = Math.max(1, Math.min(availableParallelism() - 1, +args.workers || Math.floor(availableParallelism() / 2)));
const MAX_TIME = 1500; // s: past LIMITS.longRun (1200) – an honest run that lives that long is flagged LONG_RUN
const BOT = new URL('../../tests/ranking-bot.mjs', import.meta.url);

// the policies: to the death, the zone boss then out (tier 3), out at the 4th portal (4:00, tests/weekly-sim.test.mjs
// measure A), out at the 2nd (a short run)
const POLICIES = {
  death: { extractAt: 0, extractFinal: false },
  gold: { extractAt: 0, extractFinal: true },
  p4: { extractAt: 4, extractFinal: true },
  p2: { extractAt: 2, extractFinal: true },
};
const AIM = CONFIG.targeting.dailyView; // the weekly run's fixed aim box: its run without mutators aims with the same box
const chars = Object.keys(CONFIG.characters);
const capOf = (z) => Math.min(CONFIG.heat.max, typeof CONFIG.zones[z].heatMax === 'number' ? CONFIG.zones[z].heatMax : CONFIG.heat.max);

const jobs = [];
// combos=<row>:<runner>:<zoneIndex>:<mutator+mutator>;… (2.2 C, the plan rewrite before the release): a combination
// played in the week of that plan row – its seeds, so the numbers are those of the row once it is written into
// CONFIG.weekly.rotations. checkRunV2 refuses such a run ('week': not the plan's row yet); its shares and credits still
// count, the verdicts come from rows=… once the plan holds it.
const COMBOS = args.combos
  ? args.combos.split(';').filter(Boolean).map((c) => {
      const [row, characterId, zone, muts] = c.split(':');
      const base = CONFIG.weekly.rotations[+row];
      const mutators = (muts || '').split('+').filter(Boolean);
      const ok = base && CONFIG.characters[characterId] && Number.isInteger(+zone) && +zone >= 0 && +zone < CONFIG.zones.length &&
        mutators.length >= 1 && mutators.length <= 2 && mutators.every((m) => CONFIG.weekly.mutators.order.includes(m)) &&
        new Set(mutators).size === mutators.length && !(characterId === 'krait' && mutators.includes('single'));
      if (!ok) throw new Error(`combo ${c}: not a plan row`);
      return { i: `${row}/${characterId}-z${+zone + 1}-${mutators.join('+')}`, plan: { week: base.week, seed: 'weekly-' + base.week, characterId, zoneIndex: +zone, mutators } };
    })
  : null;
const rows = COMBOS || CONFIG.weekly.rotations
  .map((r, i) => ({ i, plan: weekPlan(r.week) }))
  .filter((r) => !args.rows || args.rows.split(',').map(Number).includes(r.i));
if (PARTS.includes('weekly')) {
  for (const { i, plan } of rows) {
    if (!plan) throw new Error(`row ${i}: weekPlan is null`);
    const weekly = { week: plan.week, mutators: plan.mutators, pay: 1 };
    const one = (over) => ({ row: i, characterId: plan.characterId, zoneIndex: plan.zoneIndex, heat: 0, meta: false, maxTime: MAX_TIME, trace: true, ...over });
    for (const [pol, policy] of Object.entries(POLICIES)) {
      for (let s = 0; s < SEEDS; s++) {
        const seed = s === 0 ? plan.seed : `${PREFIX}-${plan.week}-${pol}-${s}`;
        const landscape = s % 2 === 0; // landscape is the default since 2.1
        const view = landscape ? { w: AIM.h, h: AIM.w } : { w: AIM.w, h: AIM.h };
        const common = one({ pol, seed, view, landscape, ...policy });
        jobs.push({ ...common, kind: 'weekly', weekly });
        jobs.push({ ...common, kind: 'base' });
      }
    }
    if (GOD) {
      // like measure B of tests/weekly-sim.test.mjs, but both sides to 10:00 without an extraction (a pilot of B, to the
      // golden portal or 10:00, compared a weekly run alive to 10:00 with one that left at 6:00 – time alive, not the
      // worth of a credit): nobody dies, the same 600 s, what both earned (picked up + left on the field)
      for (let s = 0; s < 2; s++) {
        const common = one({ pol: 'god10', seed: `${PREFIX}-god10-${plan.week}-${s}`, view: s === 0 ? { w: AIM.h, h: AIM.w } : { w: AIM.w, h: AIM.h }, landscape: s === 0, god: true, extractAt: 0, extractFinal: false, maxTime: 600 });
        jobs.push({ ...common, kind: 'weekly', weekly });
        jobs.push({ ...common, kind: 'base' });
      }
      // the envelope of a player that cannot die: 15:00
      jobs.push(one({ kind: 'weekly', weekly, pol: 'god', seed: `${PREFIX}-god-${plan.week}`, view: { w: AIM.h, h: AIM.w }, landscape: true, god: true, extractAt: 0, extractFinal: false, maxTime: 900 }));
    }
  }
}
if (PARTS.includes('relic')) {
  const relics = args.relics ? args.relics.split(',') : [...CONFIG.relics.order, 'none'];
  for (const group of relics) {
    if (group !== 'none' && !CONFIG.relics[group]) throw new Error(`unknown relic ${group}`);
    const relic = group === 'none' ? undefined : group;
    for (const characterId of chars) {
      for (let z = 0; z < CONFIG.zones.length; z++) {
        const cap = capOf(z);
        const heats = HEATS === 'all' ? Array.from({ length: cap + 1 }, (_, h) => h) : HEATS === 'ends' ? [0, cap] : [...new Set([0, Math.round(cap / 2), cap])];
        for (const heat of heats) {
          for (const [pol, policy] of Object.entries(POLICIES)) {
            for (let s = 0; s < RELIC_SEEDS; s++) {
              const landscape = (s + heat + z) % 2 === 0;
              const view = landscape ? { w: 866, h: 400 } : { w: 400, h: 866 };
              jobs.push({ kind: 'relic', group, relic, pol, seed: `${PREFIX}-r-${group}-${characterId}-${z}-${heat}-${pol}-${s}`, characterId, zoneIndex: z, heat, meta: true, adRevive: true, view, landscape, ...policy, maxTime: MAX_TIME, trace: true });
            }
          }
        }
      }
    }
    if (GOD) {
      // the envelope (as tests/ranking.test.mjs L4): cannot die, the highest heat, 15:00
      const zl = CONFIG.zones.length - 1;
      jobs.push({ kind: 'relic', group, relic, pol: 'god', seed: `${PREFIX}-rgod-${group}-a`, characterId: 'nova', zoneIndex: zl, heat: capOf(zl), meta: true, god: true, view: { w: 866, h: 400 }, landscape: true, extractAt: 0, extractFinal: false, maxTime: 900, trace: true });
      jobs.push({ kind: 'relic', group, relic, pol: 'god', seed: `${PREFIX}-rgod-${group}-b`, characterId: 'krait', zoneIndex: zl - 1, heat: capOf(zl - 1), meta: true, god: true, view: { w: 400, h: 866 }, landscape: false, extractAt: 0, extractFinal: false, maxTime: 900, trace: true });
    }
  }
}

// --- judging ---------------------------------------------------------------------------------------
const P = CONFIG.portal;

/** True when the game has a normal portal open at second s (the boss slot has none; Zeitdruck: 10 s open). */
function portalOpen(s, rules) {
  const life = rules && rules.portalLife > 0 ? rules.portalLife : P.life;
  const bossAt = rules && rules.bossAt > 0 ? rules.bossAt : CONFIG.bosses.zoneAt;
  if (s < P.firstAt) return false;
  const slot = P.firstAt + Math.floor((s - P.firstAt) / P.interval) * P.interval;
  return Math.abs(slot - bossAt) > 1e-6 && s - slot <= life;
}

const shareOf = (r, t, kills, level, score) => {
  const daily = r.job.kind === 'weekly';
  const heat = r.run.heat;
  return { kills: kills / LIMITS.killsAt(t, heat), level: level / LIMITS.levelAt(t), score: score / scoreLimit(t, heat, daily) };
};

/** The highest shares of one run: its end, and every second it lived (a death then, or an extraction where one was open). */
function runShares(r) {
  const out = { end: shareOf(r, r.run.time, r.run.kills, r.run.level, r.run.score), kills: { v: 0, t: 0 }, level: { v: 0, t: 0 }, score: { v: 0, t: 0, ex: false } };
  const take = (k, v, t, ex) => {
    if (v > out[k].v) out[k] = k === 'score' ? { v, t, ex } : { v, t };
  };
  take('kills', out.end.kills, r.run.time);
  take('level', out.end.level, r.run.time);
  take('score', out.end.score, r.run.time, r.run.extracted);
  let killedAt = null;
  for (const [s, kills, level, minis, boss] of r.trace || []) {
    if (s < 1) continue; // checkRun takes no run under 1 s
    if (boss && killedAt === null) killedAt = s;
    const death = { time: s, kills, level, miniBossKills: minis, bossKilled: boss === 1, extracted: false };
    const p = runScore(death);
    const sh = shareOf(r, s, kills, level, p);
    take('kills', sh.kills, s);
    take('level', sh.level, s);
    take('score', sh.score, s, false);
    const golden = killedAt !== null && s - killedAt <= P.finalLife;
    if (golden || portalOpen(s, r.rules)) take('score', (p + CONFIG.daily.score.extract) / scoreLimit(s, r.run.heat, r.job.kind === 'weekly'), s, true);
  }
  return out;
}

const t0 = Date.now();
process.stderr.write(`${jobs.length} runs on ${WORKERS} workers\n`);
let arrived = 0;
const results = await pool(BOT, jobs, WORKERS, Worker, (r) => {
  r.shares = runShares(r); // the trace is reduced to its highest shares at once (thousands of runs × 1.500 s)
  r.trace = null;
  if (++arrived % 100 === 0) process.stderr.write(`${arrived}/${jobs.length} (${Math.round((Date.now() - t0) / 1000)} s)\n`);
  return r;
});
const secs = Math.round((Date.now() - t0) / 1000);

const f2 = (v) => (v === null || v === undefined || !Number.isFinite(v) ? '–' : v.toFixed(2));
const f3 = (v) => (v === null || v === undefined || !Number.isFinite(v) ? '–' : v.toFixed(3));
const banked = (r) => r.credits.kept + (r.outcome === 'extracted' ? r.credits.coins + r.credits.loot : 0); // weekly-sim bankedWithLoot
const earned = (r) => r.credits.earned + r.credits.coins + r.credits.loot; // weekly-sim measure B
const tierOf = (r) => weeklyTierOf({ bossKilled: r.bossKilled, zoneCleared: r.bossKilled, time: r.time, outcome: r.outcome, portalsOpened: r.portalsOpened });
const out = { secs, workers: WORKERS, prefix: PREFIX, seeds: SEEDS, relicSeeds: RELIC_SEEDS, heats: HEATS, limits: { WEEKLY_LIMITS, RELIC_LIMITS, factor: ENVELOPE.factor }, weekly: null, relic: null, runs: [] };
let honestFlagged = 0;
for (const r of results) {
  r.tier = tierOf(r);
  const j = r.job;
  const refused = !r.verdict.ok && !(COMBOS && r.verdict.error === 'week'); // a combo is not the plan's row yet
  if ((j.kind === 'weekly' || j.kind === 'relic') && !j.god && (refused || r.verdict.flags)) honestFlagged++;
  out.runs.push({
    kind: j.kind, row: j.row, group: j.group, pol: j.pol, seed: j.seed, characterId: j.characterId, zoneIndex: j.zoneIndex, heat: r.run.heat, landscape: !!j.landscape, god: !!j.god,
    state: r.state, outcome: r.outcome, time: Math.round(r.time * 10) / 10, kills: r.kills, level: r.level, minis: r.run.miniBossKills, boss: r.bossKilled, extracted: r.run.extracted,
    score: r.run.score, revives: r.revives, tier: r.tier, credits: r.credits, banked: banked(r), v2: r.v2, verdict: r.verdict,
    shares: { end: r.shares.end, kills: r.shares.kills, level: r.shares.level, score: r.shares.score },
  });
}

const lines = [];
lines.push(`${results.length} runs in ${secs} s on ${WORKERS} workers (prefix ${PREFIX}; weekly: ${SEEDS} seeds per row × policy, relic: ${RELIC_SEEDS} per relic × runner × zone × heat × policy, heats ${HEATS})`);
lines.push(`honest weekly / relic runs flagged or refused by checkRunV2 with today's limits: ${honestFlagged}${COMBOS ? " (combos: 'week' refusals not counted – not the plan's rows yet)" : ''}`);

/** Max over runs of the per-run shares (with where it happened). */
function maxShares(list) {
  const m = { kills: { v: 0 }, level: { v: 0 }, score: { v: 0 }, endScore: { v: 0 }, n: list.length, longest: 0, flagged: 0, flags: {} };
  for (const r of list) {
    const where = { seed: r.job.seed, heat: r.run.heat, time: Math.round(r.time) };
    for (const k of ['kills', 'level', 'score']) if (r.shares[k].v > m[k].v) m[k] = { v: r.shares[k].v, t: r.shares[k].t, ex: r.shares[k].ex, ...where };
    if (r.shares.end.score > m.endScore.v) m.endScore = { v: r.shares.end.score, ...where, extracted: r.run.extracted };
    m.longest = Math.max(m.longest, r.time);
    if (!r.verdict.ok) m.flags[r.verdict.error] = (m.flags[r.verdict.error] || 0) + 1;
    else if (r.verdict.flags) {
      m.flagged++;
      m.flags[r.verdict.flags] = (m.flags[r.verdict.flags] || 0) + 1;
    }
  }
  return m;
}
const fmtShares = (m) =>
  `kills ${f3(m.kills.v)} (${m.kills.seed || '–'} @${m.kills.t ?? '–'}s)  level ${f3(m.level.v)} (${m.level.seed || '–'} @${m.level.t ?? '–'}s)  score ${f3(m.score.v)} (${m.score.seed || '–'} @${m.score.t ?? '–'}s${m.score.ex ? ' extract' : ''}, heat ${m.score.heat ?? '–'})  end score ${f3(m.endScore.v)}  longest ${Math.round(m.longest)} s  flagged ${m.flagged}${Object.keys(m.flags).length ? ' ' + JSON.stringify(m.flags) : ''}`;

if (PARTS.includes('weekly')) {
  const W = results.filter((r) => r.job.kind === 'weekly' || r.job.kind === 'base');
  const weekly = { rows: [], sets: {} };
  lines.push('');
  lines.push('WEEKLY – per plan row: credits weekly ÷ the same runs without the mutators (sum over the seeds; per minute alive in brackets),');
  lines.push('the zone boss beaten (tier 3) in the weekly runs that play for it, the best tier, and the highest shares of the flag line (factor 1)');
  for (const { i, plan } of rows) {
    const mine = W.filter((r) => r.job.row === i);
    const row = { row: i, week: plan.week, characterId: plan.characterId, zoneIndex: plan.zoneIndex, mutators: plan.mutators, credits: {}, tier3: null, bestTier: 0 };
    const parts = [];
    for (const pol of [...Object.keys(POLICIES), 'god10']) {
      const wk = mine.filter((r) => r.job.pol === pol && r.job.kind === 'weekly');
      const bs = mine.filter((r) => r.job.pol === pol && r.job.kind === 'base');
      if (!wk.length || !bs.length) continue;
      const val = pol === 'god10' ? earned : banked;
      const sw = wk.reduce((a, r) => a + val(r), 0);
      const sb = bs.reduce((a, r) => a + val(r), 0);
      const tw = wk.reduce((a, r) => a + r.time, 0);
      const tb = bs.reduce((a, r) => a + r.time, 0);
      const perSeed = wk.map((r, k) => (val(bs[k]) > 0 ? val(r) / val(bs[k]) : null)).filter((v) => v !== null);
      // the pairs that end alike – the zone boss beaten on both sides or on neither: what a credit is worth, without
      // "who survives" (with GLASKANONE the bot beats a boss its run without the mutator does not: the boss's pay and
      // the extraction then count on one side only – the effect tests/weekly-sim.test.mjs leaves out on purpose)
      const same = wk.map((r, k) => [r, bs[k]]).filter(([a, b]) => b && a.bossKilled === b.bossKilled);
      const ps = same.reduce((a, [, b]) => a + earned(b), 0);
      const c = {
        ratio: sb > 0 ? sw / sb : null,
        perMinute: sb > 0 && tw > 0 ? sw / tw / (sb / tb) : null,
        matched: ps > 0 ? same.reduce((a, [w]) => a + earned(w), 0) / ps : null,
        matchedPairs: same.length,
        weekly: sw,
        base: sb,
        maxPerSeed: perSeed.length ? Math.max(...perSeed) : null,
        extracted: [wk.filter((r) => r.run.extracted).length, bs.filter((r) => r.run.extracted).length, wk.length],
        boss: [wk.filter((r) => r.bossKilled).length, bs.filter((r) => r.bossKilled).length, wk.length],
      };
      row.credits[pol] = c;
      parts.push(`${pol} ${f3(c.ratio)} (${f3(c.perMinute)}; alike ${f3(c.matched)})`);
    }
    const honest = mine.filter((r) => r.job.kind === 'weekly' && !r.job.god);
    const forBoss = honest.filter((r) => r.job.pol === 'death' || r.job.pol === 'gold');
    row.tier3 = [forBoss.filter((r) => r.bossKilled).length, forBoss.length];
    // the same seeds without the mutators, and a player that cannot die (10:00 and 15:00): is it the mutator or the zone?
    const baseBoss = mine.filter((r) => r.job.kind === 'base' && (r.job.pol === 'death' || r.job.pol === 'gold'));
    const godBoss = (pol) => mine.filter((r) => r.job.kind === 'weekly' && r.job.pol === pol);
    row.tier3Base = [baseBoss.filter((r) => r.bossKilled).length, baseBoss.length];
    row.tier3God = { at600: [godBoss('god10').filter((r) => r.bossKilled).length, godBoss('god10').length], at900: [godBoss('god').filter((r) => r.bossKilled).length, godBoss('god').length] };
    row.bestTier = Math.max(0, ...honest.map((r) => r.tier));
    row.tiers = [0, 1, 2, 3].map((t) => honest.filter((r) => r.tier === t).length);
    row.shares = maxShares(honest);
    const god = mine.filter((r) => r.job.kind === 'weekly' && r.job.pol === 'god');
    row.god = god.length ? maxShares(god) : null;
    weekly.rows.push(row);
    const key = plan.mutators.join('+');
    (weekly.sets[key] = weekly.sets[key] || []).push(...honest);
    lines.push(
      `${String(i).padStart(2)} ${plan.week} ${plan.characterId.padEnd(5)} z${plan.zoneIndex + 1} ${key.padEnd(17)} | ${parts.join('  ')} | boss ${row.tier3[0]}/${row.tier3[1]} (no mutator ${row.tier3Base.join('/')}, cannot die 10:00 ${row.tier3God.at600.join('/')} 15:00 ${row.tier3God.at900.join('/')}) best tier ${row.bestTier} tiers ${row.tiers.join('/')} | ` +
        `kills ${f3(row.shares.kills.v)} level ${f3(row.shares.level.v)} score ${f3(row.shares.score.v)} (end ${f3(row.shares.endScore.v)}) longest ${Math.round(row.shares.longest)} s flagged ${row.shares.flagged}` +
        (row.god ? ` | god: kills ${f3(row.god.kills.v)} level ${f3(row.god.level.v)} score ${f3(row.god.score.v)} flags ${JSON.stringify(row.god.flags)}` : ''),
    );
  }
  // the credit bound (1.15) over every row and policy, pooled over the seeds: runs that end alike – out at the same
  // portal (p4, p2: tests/weekly-sim.test.mjs measure A) or the zone boss on both sides or on neither – and, apart, the
  // raw ratio of runs that may end differently (who survives, not what a credit is worth)
  let worst = { ratio: 0 };
  let worstAlike = { ratio: 0 };
  for (const row of weekly.rows) {
    for (const [pol, c] of Object.entries(row.credits)) {
      if (c.ratio !== null && c.ratio > worst.ratio) worst = { ratio: c.ratio, row: row.row, pol };
      const alike = pol === 'p4' || pol === 'p2' ? c.ratio : c.matched;
      if (alike !== null && alike > worstAlike.ratio) worstAlike = { ratio: alike, row: row.row, pol };
    }
  }
  lines.push(`credits – the bound is 1.15: runs that end alike at most ${f3(worstAlike.ratio)} (row ${worstAlike.row}, ${worstAlike.pol}); any ending, raw: ${f3(worst.ratio)} (row ${worst.row}, ${worst.pol})`);
  lines.push('');
  lines.push('WEEKLY – per mutator set (every honest weekly run of the rows that play it):');
  const sets = {};
  for (const [key, list] of Object.entries(weekly.sets)) {
    sets[key] = maxShares(list);
    lines.push(`${key.padEnd(18)} ${String(list.length).padStart(4)} runs  ${fmtShares(sets[key])}`);
  }
  weekly.sets = sets;
  out.weekly = weekly;
}

if (PARTS.includes('relic')) {
  const RL = results.filter((r) => r.job.kind === 'relic');
  const relic = {};
  lines.push('');
  lines.push('RELIC – per relic (none = a normal run, the yardstick of the v1 envelope): the highest shares of the flag line (factor 1)');
  for (const group of [...new Set(RL.map((r) => r.job.group))]) {
    const honest = RL.filter((r) => r.job.group === group && !r.job.god);
    const god = RL.filter((r) => r.job.group === group && r.job.god);
    const byPol = {};
    for (const pol of Object.keys(POLICIES)) byPol[pol] = maxShares(honest.filter((r) => r.job.pol === pol));
    const byZone = {};
    for (let z = 0; z < CONFIG.zones.length; z++) byZone[z] = maxShares(honest.filter((r) => r.job.zoneIndex === z));
    relic[group] = { all: maxShares(honest), god: god.length ? maxShares(god) : null, byPol, byZone };
    lines.push(`${group.padEnd(10)} ${String(honest.length).padStart(4)} runs  ${fmtShares(relic[group].all)}`);
    for (const pol of Object.keys(POLICIES)) lines.push(`    ${pol.padEnd(6)} ${fmtShares(byPol[pol])}`);
    if (relic[group].god) lines.push(`    god    ${fmtShares(relic[group].god)}`);
  }
  out.relic = relic;
}

console.log(lines.join('\n'));
if (args.json) writeFileSync(args.json, JSON.stringify(out));
