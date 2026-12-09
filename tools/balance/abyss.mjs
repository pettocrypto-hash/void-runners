// tools/balance: 2.2 A (PLAN-2.2.md §1 DER ABGRUND, A-BAUPLAN §5) – honest bot runs of the abyss, measured against the
// plan's targets and for the server's lines (src/meta/ranking.js ABYSS_LIMITS, checkAbyssRun). Every run goes through
// tests/ranking-bot.mjs (the worker of tests/ranking.test.mjs): the same harness as the tests.
//   dive      runners × equipment × seeds: createWorld({ abyss: true }), the bot never leaves – the depth it reaches,
//             what kills it, when the depths come. Equipment 'max': the shop's real maximum with the Kernboost and the
//             strongest skin, Phönix-Protokoll and one ad revive; 'mid': every upgrade at half its maximum (rounded up),
//             abilities at 2, no Kernboost, arsenal weapon or skin, no ad revive. The bot decides every `lag` frames
//             (tools/balance/lib.mjs 'lag', the bot of the plan's emulation and of tests/sim.test.mjs).
//   exit      the same runs leaving at the golden portal after depth boss 1, 2 or 3 (ranking-bot forks: the run copied
//             when the boss falls) – a run that died before, or missed the portal, counts with its dive.
//   strong    `strong` seeds per runner again with the every-frame bot and max equipment: the strongest honest player
//             (the envelope, longRun and depthFlag count it; the depth targets do not).
//   envelope  every second of every run judged as a run that ended there (dead; extracted while a golden portal is
//             open) by checkRunV2: errors, flags and the share of today's ABYSS_LIMITS lines – and the proposal: the
//             lines through `points` that keep every honest second at ≤ 0.8 of them, longRun ≥ 1.25 × the longest
//             honest run, depthFlag = the deepest honest depth + 4.
//   pay, xp   credits kept and pass / mastery XP per minute (meta/battlepass.js runPassXp, meta/mastery.js
//             runMasteryXp) against a normal zone-4 run at heat 0 with the same equipment, seeds and bot that leaves at
//             its golden portal (to 900 s).
//   perf      enemies alive (every 10 s) and the milliseconds per simulated minute from depth 10 – with `workers`
//             workers at once, so the time is a thread's, not a phone's.
// Usage: node tools/balance/abyss.mjs [seeds=20] [cap=5400] [lag=12] [strong=10] [runners=vex,nova,krait]
//        [metas=max,mid] [workers=<half the cores>] [prefix=ab] [points=0,60,…] [json=out.json]
import { Worker } from 'node:worker_threads';
import { availableParallelism } from 'node:os';
import { writeFileSync } from 'node:fs';
import { pool, med } from './lib.mjs';
import { CONFIG } from '../../src/config.js';
import { ABYSS_LIMITS, abyssLine } from '../../src/meta/ranking.js';
import { runPassXp } from '../../src/meta/battlepass.js';
import { runMasteryXp } from '../../src/meta/mastery.js';

const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, '').split('=')));
const SEEDS = +(args.seeds || 20);
const CAP = +(args.cap || 5400);
const LAG = +(args.lag || 12);
const STRONG = +(args.strong ?? 10);
const PREFIX = args.prefix || 'ab';
const RUNNERS = (args.runners || 'vex,nova,krait').split(',');
const METAS = (args.metas || 'max,mid').split(',');
const WORKERS = Math.max(1, Math.min(availableParallelism() - 1, +args.workers || Math.floor(availableParallelism() / 2)));
const POINTS = (args.points || '0,60,180,420,700,1300,1900,2500,3100,3700,4500,7200').split(',').map(Number);
const BOT = new URL('../../tests/ranking-bot.mjs', import.meta.url);
const Z4_CAP = 900; // s: a zone-4 run that has not left by then
const SHARE = 0.8; // A-BAUPLAN §5: every honest second at ≤ 0.8 of every line
const A = CONFIG.abyss;

// --- the jobs (the long ones first) -------------------------------------------------------------------------------
const jobs = [];
for (const characterId of RUNNERS) {
  for (let i = 0; i < STRONG; i++) {
    jobs.push({ kind: 'strong', seed: `${PREFIX}-strong-${characterId}-${i}`, characterId, zoneIndex: 3, heat: 0, meta: true, adRevive: true, summary: true, abyss: { exit: 0 }, forks: [1, 2, 3], envelope: true, trace: true, maxTime: CAP, extractAt: 0, extractFinal: false });
  }
}
for (const kind of ['dive', 'z4']) {
  for (const meta of METAS) {
    for (const characterId of RUNNERS) {
      for (let i = 0; i < SEEDS; i++) {
        const base = { seed: `${PREFIX}-${meta}-${characterId}-${i}`, characterId, zoneIndex: 3, heat: 0, meta: meta === 'max' ? true : 'mid', adRevive: meta === 'max', lag: LAG, summary: true };
        if (kind === 'dive') jobs.push({ ...base, kind, abyss: { exit: 0 }, forks: [1, 2, 3], envelope: true, trace: true, maxTime: CAP, extractAt: 0, extractFinal: false });
        else jobs.push({ ...base, kind, extractAt: 0, extractFinal: true, maxTime: Z4_CAP });
      }
    }
  }
}

// --- reduced as they come: the per-second maxima (kills, level) of every honest abyss run, the rest per run ------
const maxKills = new Float64Array(CAP + 2);
const maxLevel = new Float64Array(CAP + 2);
let lastSec = 0;
// the fastest honest rise over RATE_WINDOW s inside each segment of POINTS (a window that ends in it, from RATE_FROM s
// on): kills and level per second – the least a late segment of the proposal's lines rises (where the best runs have
// died, the maxima of the others would stand still); a segment no run reached rises like the last one that has data
const RATE_WINDOW = 600;
const RATE_FROM = 1200;
const segRate = { kills: new Float64Array(POINTS.length), level: new Float64Array(POINTS.length) };
const segOf = (t) => {
  for (let i = 0; i + 1 < POINTS.length; i++) if (t <= POINTS[i + 1]) return i;
  return POINTS.length - 2;
};
const raise = (s, kills, level) => {
  const t = Math.min(CAP + 1, Math.max(0, Math.floor(s)));
  if (kills > maxKills[t]) maxKills[t] = kills;
  if (level > maxLevel[t]) maxLevel[t] = level;
  if (t > lastSec) lastSec = t;
};
const metaOf = (j) => (j.meta === 'mid' ? 'mid' : 'max');
const payOf = (time, kept) => (time > 0 ? kept / (time / 60) : 0);

function reduce(r) {
  const j = r.job;
  const out = {
    kind: j.kind, meta: metaOf(j), runner: j.characterId, seed: j.seed, state: r.state, outcome: r.outcome, time: r.time, kills: r.kills, level: r.level,
    revives: r.revives, credits: r.credits, verdict: r.verdict, deathBy: r.deathBy, abyss: r.abyss, envelope: r.envelope,
    passXp: r.summary ? runPassXp(r.summary) : null, masteryXp: r.summary ? runMasteryXp(r.summary) : null,
  };
  if (j.kind === 'z4') return out;
  out.exits = (r.exits || []).map((e) => ({
    k: e.k, error: e.error || null, state: e.state, outcome: e.outcome, time: e.time, depth: e.depth, kills: e.kills, level: e.level, credits: e.credits,
    verdict: e.verdict, passXp: e.summary ? runPassXp(e.summary) : null, masteryXp: e.summary ? runMasteryXp(e.summary) : null,
  }));
  for (const e of out.exits) if (!e.error && e.outcome === 'extracted') raise(e.time, e.kills, e.level);
  const reach = {};
  let firstBoss = null;
  const tr = r.trace || [];
  for (let i = 0; i < tr.length; i++) {
    const [s, kills, level, , boss, depth] = tr[i];
    raise(s, kills, level);
    if (boss === 1 && firstBoss === null) firstBoss = s;
    for (const d of [5, 10, 15, 20, 25, 30]) if (depth >= d && reach[d] === undefined) reach[d] = s;
    // rows are one a second from 0 on: row i − RATE_WINDOW is RATE_WINDOW s earlier
    if (s >= RATE_FROM && i >= RATE_WINDOW && tr[i - RATE_WINDOW][0] === s - RATE_WINDOW) {
      const back = tr[i - RATE_WINDOW];
      const g = segOf(s);
      segRate.kills[g] = Math.max(segRate.kills[g], (kills - back[1]) / RATE_WINDOW);
      segRate.level[g] = Math.max(segRate.level[g], (level - back[2]) / RATE_WINDOW);
    }
  }
  raise(r.time, r.kills, r.level);
  out.firstBoss = firstBoss;
  out.reach = reach;
  const p = r.perf || { alive: [], minutes: [], maxAlive: 0, ms: 0 };
  out.maxAlive = p.maxAlive;
  out.alive10 = p.alive.filter((a) => a[1] >= 10).map((a) => a[2]);
  out.ms10 = p.minutes.filter((m) => m[1] >= 10).map((m) => m[3]);
  out.wallMs = p.ms;
  return out;
}

const t0 = Date.now();
console.log(`abyss: ${jobs.length} jobs on ${WORKERS} workers (seeds ${SEEDS}, strong ${STRONG}, lag ${LAG}, cap ${CAP} s)`);
const results = await pool(BOT, jobs, WORKERS, Worker, reduce);
const mins = ((Date.now() - t0) / 60000).toFixed(1);

// --- statistics --------------------------------------------------------------------------------------------------
const q = (a, p) => {
  const b = a.filter((v) => Number.isFinite(v)).sort((x, y) => x - y);
  return b.length ? b[Math.min(b.length - 1, Math.max(0, Math.ceil(p * b.length) - 1))] : null;
};
const pct = (n, of) => (of ? `${Math.round((n / of) * 1000) / 10} %` : '–');
const f1 = (v) => (v === null || v === undefined ? '–' : Math.round(v * 10) / 10);
const f2 = (v) => (v === null || v === undefined ? '–' : Math.round(v * 100) / 100);
const ok = (b) => (b ? 'ok' : 'MISSED');
const lines = [];
const say = (s = '') => {
  lines.push(s);
  console.log(s);
};
const dives = results.filter((r) => r.kind === 'dive');
const strong = results.filter((r) => r.kind === 'strong');
const z4 = results.filter((r) => r.kind === 'z4');
const abyssRuns = dives.concat(strong);
const depthOf = (r) => r.abyss.depth;
const capped = (r) => r.state === 'playing';

say(`# DER ABGRUND – measured ${new Date().toISOString().slice(0, 16)}Z, ${mins} min, CONFIG ${CONFIG.version}`);
say(`curve hp ${A.curve.hp} damage ${A.curve.damage} rate ${A.curve.rate}≤${A.curve.rateMax} alive ${A.curve.alive}≤${A.curve.aliveMax} speed ${A.curve.speed}≤${A.curve.speedMax} after ${A.curve.after}; late ${A.late.hp}/${A.late.damage} after ${A.late.after}; boss +${A.boss.hp}/+${A.boss.rate}/+${A.boss.damage} per block; storm from ${A.stormFrom}; maxAlive ${A.maxAlive}; cap ${A.creditCap}`);
say();
say('## dive (bot every ' + LAG + ' frames; never leaves)');
const targets = { max: { med: [13, 17], p90: 26, deep: [0.03, 0.12], max: 30 }, mid: { med: [8, 12], d5: 0.95 } };
for (const meta of METAS) {
  const rs = dives.filter((r) => r.meta === meta);
  if (!rs.length) continue;
  const d = rs.map(depthOf);
  const m = med(d);
  const p90 = q(d, 0.9);
  const deep = d.filter((x) => x >= 25).length;
  const top = Math.max(...d);
  say(`${meta} (${rs.length} runs): depth median ${m}, P90 ${p90}, ≥25 ${pct(deep, d.length)}, ≥20 ${pct(d.filter((x) => x >= 20).length, d.length)}, ≥10 ${pct(d.filter((x) => x >= 10).length, d.length)}, ≥5 ${pct(d.filter((x) => x >= 5).length, d.length)}, max ${top}; alive at the cap ${rs.filter(capped).length}`);
  for (const id of RUNNERS) {
    const x = rs.filter((r) => r.runner === id).map(depthOf);
    say(`  ${id}: median ${med(x)}, range ${Math.min(...x)}–${Math.max(...x)}`);
  }
  const by = {};
  for (const r of rs) by[r.deathBy] = (by[r.deathBy] || 0) + 1;
  say(`  ends: ${Object.entries(by).map(([k, v]) => `${k} ${pct(v, rs.length)}`).join(', ')} (boss1 a mini-boss, boss2 a depth boss)`);
  say(`  first depth boss down: median ${med(rs.map((r) => r.firstBoss))} s; depth 25 reached at ${rs.filter((r) => r.reach[25] !== undefined).map((r) => r.reach[25]).sort((a, b) => a - b).join(', ') || '–'} s`);
  const t = targets[meta];
  if (t && meta === 'max') say(`  targets: median ${t.med.join('–')} ${ok(m >= t.med[0] && m <= t.med[1])}, P90 ≤ ${t.p90} ${ok(p90 <= t.p90)}, ≥25 in 3–12 % ${ok(deep / d.length >= t.deep[0] && deep / d.length <= t.deep[1])}, max ≤ ${t.max} ${ok(top <= t.max)}`);
  if (t && meta === 'mid') say(`  targets: median ${t.med.join('–')} ${ok(m >= t.med[0] && m <= t.med[1])}, depth 5 in ≥ 95 % ${ok(d.filter((x) => x >= 5).length / d.length >= t.d5)}`);
}
if (strong.length) {
  const d = strong.map(depthOf);
  say(`strong (every frame, max; ${strong.length} runs): depth median ${med(d)}, P90 ${q(d, 0.9)}, max ${Math.max(...d)}; alive at the cap ${strong.filter(capped).length}; per runner ${RUNNERS.map((id) => `${id} ${med(strong.filter((r) => r.runner === id).map(depthOf))}`).join(', ')}`);
}

// the strategies: dive (0) or leave after depth boss k – the exit when it happened, else the dive's own end
const strategy = (r, k) => {
  if (k === 0) return { time: r.time, kept: r.credits.kept, earned: r.credits.earned, passXp: r.passXp, masteryXp: r.masteryXp, out: r.outcome };
  const e = r.exits.find((x) => x.k === k && !x.error && x.outcome === 'extracted');
  return e ? { time: e.time, kept: e.credits.kept, earned: e.credits.earned, passXp: e.passXp, masteryXp: e.masteryXp, out: 'extracted' } : strategy(r, 0);
};
const pooled = (xs, key) => {
  const t = xs.reduce((a, x) => a + x.time, 0) / 60;
  return t > 0 ? xs.reduce((a, x) => a + x[key], 0) / t : 0;
};
say();
say('## pay and xp per minute (pooled: the sum over the runs / their minutes; median of the runs in brackets)');
const payRows = {};
for (const meta of METAS) {
  const rs = dives.filter((r) => r.meta === meta);
  const zs = z4.filter((r) => r.meta === meta).map((r) => ({ time: r.time, kept: r.credits.kept, earned: r.credits.earned, passXp: r.passXp, masteryXp: r.masteryXp, out: r.outcome }));
  if (!rs.length || !zs.length) continue;
  const zPay = pooled(zs, 'kept');
  const zXp = pooled(zs, 'passXp');
  const zM = pooled(zs, 'masteryXp');
  say(`${meta}: zone 4 heat 0 – ${f1(zPay)} credits/min (${f1(med(zs.map((x) => payOf(x.time, x.kept))))}), pass XP ${f1(zXp)}/min, mastery XP ${f1(zM)}/min, ${pct(zs.filter((x) => x.out === 'extracted').length, zs.length)} out, median ${f1(med(zs.map((x) => x.kept)))} credits in ${f1(med(zs.map((x) => x.time)))} s`);
  let best = null;
  let bestXp = 0;
  for (const k of [0, 1, 2, 3]) {
    const xs = rs.map((r) => strategy(r, k));
    const pay = pooled(xs, 'kept');
    const xp = pooled(xs, 'passXp');
    const mx = pooled(xs, 'masteryXp');
    const out = xs.filter((x) => x.out === 'extracted').length;
    say(`  ${k === 0 ? 'dive  ' : 'exit ' + k + ' '}: ${f1(pay)} credits/min (${f1(med(xs.map((x) => payOf(x.time, x.kept))))}) = ${f2(pay / zPay)} × zone 4; pass XP ${f1(xp)}/min = ${f2(xp / zXp)} ×; mastery ${f2(mx / zM)} ×; out ${pct(out, xs.length)}; median ${f1(med(xs.map((x) => x.kept)))} credits in ${f1(med(xs.map((x) => x.time)))} s`);
    if (best === null || pay > best.pay) best = { k, pay };
    bestXp = Math.max(bestXp, xp / zXp, mx / zM);
  }
  payRows[meta] = { zPay, zXp, best, bestXp };
  say(`  targets: best strategy (${best.k === 0 ? 'dive' : 'exit ' + best.k}) ≤ 0.6 × zone 4: ${f2(best.pay / zPay)} ${ok(best.pay / zPay <= 0.6)}; XP ≤ 1.1 × zone 4: ${f2(bestXp)} ${ok(bestXp <= 1.1)}`);
}
const kept = [];
const earned = [];
for (const r of abyssRuns) {
  kept.push(r.credits.kept);
  earned.push(r.credits.earned);
  for (const e of r.exits) if (!e.error) {
    kept.push(e.credits.kept);
    earned.push(e.credits.earned);
  }
}
say(`credits of every abyss run and exit: kept ≤ ${Math.max(...kept)}, earned ≤ ${Math.max(...earned)} (cap ${A.creditCap}) ${ok(Math.max(...kept, ...earned) <= A.creditCap)}; at the cap ${abyssRuns.filter((r) => r.abyss.capHit).length} of ${abyssRuns.length} runs`);

// --- envelope ----------------------------------------------------------------------------------------------------
say();
say('## envelope (every second of every abyss run as a death, every golden-portal second as an exit; strong runs included)');
const errors = [];
let flags = 0;
let kr = { v: 0 };
let lr = { v: 0 };
let judged = 0;
for (const r of abyssRuns) {
  const e = r.envelope;
  judged += e.judged;
  flags |= e.flags;
  for (const x of e.errors) errors.push(`${r.seed} @${x[0]} s ${x[1]}${x[2] ? ' (exit)' : ''}`);
  if (e.killsRatio > kr.v) kr = { v: e.killsRatio, at: e.killsAt, seed: r.seed };
  if (e.levelRatio > lr.v) lr = { v: e.levelRatio, at: e.levelAt, seed: r.seed };
  if (!r.verdict.ok) errors.push(`${r.seed} end: ${r.verdict.error}`);
  else flags |= r.verdict.flags;
  for (const x of r.exits) {
    if (x.error) errors.push(`${r.seed} exit ${x.k}: ${x.error}`);
    else if (!x.verdict.ok) errors.push(`${r.seed} exit ${x.k}: ${x.verdict.error}`);
    else flags |= x.verdict.flags;
  }
}
say(`${judged} seconds judged; errors ${errors.length}${errors.length ? ': ' + errors.slice(0, 8).join('; ') : ''}`);
say(`today's ABYSS_LIMITS: flags ${flags} (${flags ? 'MISSED' : 'ok'}); highest share kills ${f2(kr.v)} (${kr.seed} @${kr.at} s), level ${f2(lr.v)} (${lr.seed} @${lr.at} s) – target ≤ ${SHARE} ${ok(kr.v <= SHARE && lr.v <= SHARE)}`);

/**
 * The line through POINTS that keeps every second's honest maximum at ≤ SHARE of it: the running maximum of the
 * honest runs / SHARE up to the longest of them; a segment from RATE_FROM on rises at least by the fastest honest
 * rise inside it / SHARE (rates: per segment, per s; one no run reached by the last one that has data – with `keep`
 * never less than an earlier late segment: the kill rate of a living strong player does not fall, the horde is
 * capped, and the runs still alive in a later segment are the weaker ones); never falling,
 * and at 0 s never below `floor` (today's first point: a run of a few seconds is never worth flagging). Points between
 * are lifted until no honest second lies above the line.
 */
function fitLine(arr, rates, floor, round, keep) {
  const need = new Float64Array(lastSec + 1);
  let run = 0;
  for (let t = 0; t <= lastSec; t++) {
    run = Math.max(run, arr[t] / SHARE);
    need[t] = run;
  }
  const slopes = Array.from(rates, (r) => r / SHARE);
  for (let i = 1; i < slopes.length; i++) {
    if (POINTS[i] < RATE_FROM || POINTS[i - 1] < RATE_FROM) continue;
    if (!(slopes[i] > 0) || (keep && slopes[i] < slopes[i - 1])) slopes[i] = slopes[i - 1];
  }
  const v = POINTS.map((t) => (t <= lastSec ? need[t] : 0));
  v[0] = Math.max(v[0], floor);
  for (let pass = 0; pass < 200; pass++) {
    let changed = false;
    for (let i = 1; i < v.length; i++) {
      const least = v[i - 1] + (POINTS[i - 1] >= RATE_FROM ? slopes[i - 1] * (POINTS[i] - POINTS[i - 1]) : 0);
      if (v[i] < least - 1e-9) {
        v[i] = least;
        changed = true;
      }
    }
    for (let i = 0; i + 1 < POINTS.length; i++) {
      const a = POINTS[i];
      const b = POINTS[i + 1];
      let def = 0;
      for (let t = Math.ceil(a); t <= Math.min(b, lastSec); t++) def = Math.max(def, need[t] - (v[i] + ((v[i + 1] - v[i]) * (t - a)) / (b - a)));
      if (def > 1e-9) {
        v[i] += def;
        v[i + 1] += def;
        changed = true;
      }
    }
    if (!changed) break;
  }
  return POINTS.map((t, i) => [t, round(v[i])]);
}
const killsAt = fitLine(maxKills, segRate.kills, ABYSS_LIMITS.killsAt[0][1], (x) => Math.ceil(x / 100) * 100, true);
const levelAt = fitLine(maxLevel, segRate.level, ABYSS_LIMITS.levelAt[0][1], (x) => Math.ceil(x));
let rising = true;
for (const l of [killsAt, levelAt]) for (let i = 1; i < l.length; i++) if (l[i][1] < l[i - 1][1] || (l[i - 1][0] >= RATE_FROM && l[i][1] <= l[i - 1][1])) rising = false;
let share = 0;
for (let t = 1; t <= lastSec; t++) share = Math.max(share, maxKills[t] / abyssLine(killsAt, t), maxLevel[t] / abyssLine(levelAt, t));
const longest = Math.max(...abyssRuns.map((r) => r.time));
const anyCapped = abyssRuns.some(capped);
const deepest = Math.max(...abyssRuns.map(depthOf));
const longRun = Math.ceil((1.25 * longest) / 100) * 100;
const depthFlag = deepest + 4;
say(`longest honest run ${Math.round(longest)} s${anyCapped ? ' (alive at the cap: a lower bound)' : ''}, deepest ${deepest}`);
say('proposal (ABYSS_LIMITS):');
say(`  killsAt: ${JSON.stringify(killsAt)}`);
say(`  levelAt: ${JSON.stringify(levelAt)}`);
say(`  longRun: ${longRun}, depthFlag: ${depthFlag}`);
say(`  highest share of an honest second on the proposal: ${f2(share)} (≤ ${SHARE} by construction); never falling ${ok(rising)}`);
say(`  least rise a minute per segment from ${RATE_FROM} s (the fastest honest ${RATE_WINDOW} s ending in it, before / ${SHARE}): kills ${POINTS.slice(0, -1).map((t, i) => (t >= RATE_FROM ? t + ' ' + f1(segRate.kills[i] * 60) : null)).filter(Boolean).join(', ')}; level ${POINTS.slice(0, -1).map((t, i) => (t >= RATE_FROM ? t + ' ' + f2(segRate.level[i] * 60) : null)).filter(Boolean).join(', ')}`);
say(`  today: killsAt ${JSON.stringify(ABYSS_LIMITS.killsAt)}, levelAt ${JSON.stringify(ABYSS_LIMITS.levelAt)}, longRun ${ABYSS_LIMITS.longRun}, depthFlag ${ABYSS_LIMITS.depthFlag}`);

// --- perf --------------------------------------------------------------------------------------------------------
say();
say(`## perf (${WORKERS} workers at once)`);
const alive = abyssRuns.flatMap((r) => r.alive10);
const ms = abyssRuns.flatMap((r) => r.ms10);
const maxAlive = Math.max(...abyssRuns.map((r) => r.maxAlive));
say(`enemies alive from depth 10: median ${med(alive)}, P90 ${q(alive, 0.9)}, max ${Math.max(0, ...alive)}; highest ever ${maxAlive} (maxAlive ${A.maxAlive}, the pool's limit ${CONFIG.limits.enemies}) – ≤ 480 ${ok(maxAlive <= 480)}`);
say(`ms per simulated minute from depth 10: median ${med(ms)}, P90 ${q(ms, 0.9)}, max ${Math.max(0, ...ms)}`);

if (args.json) {
  writeFileSync(args.json, JSON.stringify({ args, results, maxKills: Array.from(maxKills.slice(0, lastSec + 1)), maxLevel: Array.from(maxLevel.slice(0, lastSec + 1)), proposal: { killsAt, levelAt, longRun, depthFlag }, segRate: { kills: Array.from(segRate.kills), level: Array.from(segRate.level) }, points: POINTS, lastSec, payRows, report: lines }, null, 0));
  console.log('json → ' + args.json);
}
