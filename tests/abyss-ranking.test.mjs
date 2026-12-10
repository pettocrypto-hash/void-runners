// 2.2 A (DER ABGRUND, PLAN-2.2.md §1, A-BAUPLAN §3.4): the abyss on the leaderboard – its board, its value
// (depth × 10.000 + seconds), its judge checkAbyssRun (fail closed: 'abyss' and 'score', 'version' only for the version
// and MIN_VERSION), its flags on the lines of ABYSS_LIMITS, the v2 marker and toRunV2's abyss branch. The worker side
// (score_extra, the board's ranks, moderation) is in tests/lb-backend.test.mjs, the outbox in tests/online-board.test.mjs.
// The last test plays honest abyss runs in the real simulation (tests/ranking-bot.mjs, its abyss job) and judges them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Worker } from 'node:worker_threads';
import { availableParallelism } from 'node:os';
import { CONFIG } from '../src/config.js';
import { abyssKeepMax } from '../src/meta/abyss.js';
import {
  ABYSS_BOARD,
  ABYSS_FLAG,
  ABYSS_LIMITS,
  ABYSS_MIN_VERSION,
  FLAG,
  RUN_MAX_AGE_MS,
  abyssLine,
  abyssMinTime,
  abyssScore,
  abyssScoreParts,
  checkAbyssRun,
  checkRun,
  checkRunV2,
  currentBoard,
  isBoard,
  isV2Run,
  runScore,
  toRunV2,
  weekPlan,
} from '../src/meta/ranking.js';

const NOW = Date.UTC(2026, 11, 23, 12, 0, 0);
const DAY = 86400000;
const EVERY = CONFIG.abyss.every;
const BLOCK = CONFIG.abyss.block;
let seq = 0;

/** An honest abyss run as toRunV2 sends it: depth d, a minute into it (bossKilled from the first depth boss on). */
function abyssRun(depth, over = {}) {
  const r = {
    runId: 'abyss-' + ++seq,
    version: '2.3.0', // 2.3 B: the worker takes abyss runs from ABYSS_MIN_VERSION on only
    endedAt: NOW,
    time: EVERY * (depth - 1) + 60,
    kills: 300 * depth, // under the measured kill line at every depth: 0.75 of it at depth 1 (400 in the first minute)
    level: 10 + 3 * depth,
    miniBossKills: 0,
    bossKilled: depth > BLOCK,
    extracted: false,
    zoneIndex: 3,
    characterId: 'vex',
    heat: 0,
    daily: false,
    day: null,
    mode: 'abyss',
    week: null,
    mutators: null,
    relic: null,
    depth,
    ...over,
  };
  if (over.score === undefined) r.score = abyssScore(r);
  return r;
}
const judge = (r, opts = {}) => checkRunV2(r, { now: NOW, ...opts });

test('2.2 A: the contract – the board „abyss“, the server-coupled clock (every 120 s, a block of 5), the measured limits', () => {
  assert.equal(ABYSS_BOARD, 'abyss');
  assert.deepEqual([EVERY, BLOCK], [120, 5], 'checkAbyssRun reads them – after the first worker v2 deploy only ever looser');
  // 2.3 B: from depth 11 a depth lasts 100 s (looser for every older run); abyss runs from 2.3.0 on only
  assert.deepEqual(CONFIG.abyss.fast, { from: 11, every: 100 });
  assert.equal(ABYSS_MIN_VERSION, '2.3.0');
  assert.deepEqual(
    { ...ABYSS_LIMITS, killsAt: ABYSS_LIMITS.killsAt.map((p) => [...p]), levelAt: ABYSS_LIMITS.levelAt.map((p) => [...p]) },
    {
      depthMax: 200,
      timeMax: 14400,
      slack: 2,
      // measured for 2.3 (10.12.2026, tools/balance/abyss.mjs, 300 runs): every honest second ≤ 0.8 of them
      killsAt: [[0, 400], [60, 400], [180, 1500], [420, 7900], [700, 18000], [1300, 41000], [1900, 65300], [2500, 89500], [3100, 113700], [3700, 137900], [4500, 170200], [7200, 279200]],
      levelAt: [[0, 14], [60, 21], [180, 46], [420, 72], [700, 92], [1300, 116], [1900, 145], [2500, 157], [3100, 170], [3700, 182], [4500, 199], [7200, 255]],
      longRun: 3600,
      depthFlag: 26,
    },
  );
  assert.ok(Object.isFrozen(ABYSS_LIMITS) && Object.isFrozen(ABYSS_LIMITS.killsAt) && Object.isFrozen(ABYSS_LIMITS.killsAt[0]));
  for (const line of [ABYSS_LIMITS.killsAt, ABYSS_LIMITS.levelAt]) {
    for (let i = 1; i < line.length; i++) assert.ok(line[i][0] > line[i - 1][0] && line[i][1] >= line[i - 1][1], 'rising in time and value');
  }
  assert.ok(ABYSS_LIMITS.depthFlag < ABYSS_LIMITS.depthMax && ABYSS_LIMITS.longRun < ABYSS_LIMITS.timeMax);
  assert.ok(abyssMinTime(ABYSS_LIMITS.depthFlag) < ABYSS_LIMITS.longRun, 'the depth flag comes before the long-run flag');
  // the game's own last goal (the skin Tiefenrausch at depth 25) is never flagged for its depth or its length: the
  // clock to the end of depth 25 and two minutes a warden on top
  const goal = Math.max(...CONFIG.achievements.filter((a) => a.stat === 'abyssDepth').map((a) => a.n));
  assert.equal(goal, 25);
  assert.ok(ABYSS_LIMITS.depthFlag > goal, 'depthFlag beyond the last depth goal');
  assert.ok(abyssMinTime(goal + 1) + 120 * Math.floor(goal / BLOCK) <= ABYSS_LIMITS.longRun, 'longRun leaves room for it');
});

test('2.2 A: ABYSS_FLAG.DEPTH is bit 128 of its own – FLAG stays exactly checkRun’s set, plainly enumerable (review L-A2)', () => {
  assert.deepEqual({ ...ABYSS_FLAG }, { DEPTH: 128 });
  assert.ok(Object.isFrozen(ABYSS_FLAG));
  assert.throws(() => {
    ABYSS_FLAG.DEPTH = 1; // a module is strict: a frozen object throws
  });
  assert.equal(ABYSS_FLAG.DEPTH, 128);
  // FLAG as in 2.1.4: seven bits, every one of them enumerable – nothing hidden that a tool walking FLAG would miss
  assert.deepEqual({ ...FLAG }, { KILL_RATE: 1, LEVEL_RATE: 2, BOSS_TIME: 4, EXTRACT_TIME: 8, CLOCK: 16, LONG_RUN: 32, SCORE_RATE: 64 });
  assert.deepEqual(Object.getOwnPropertyNames(FLAG), Object.keys(FLAG), 'no hidden property');
  assert.equal(FLAG.DEPTH, undefined);
  assert.ok(Object.isFrozen(FLAG));
  // one stored bit field for both: no abyss bit overlaps a bit of FLAG
  const v1 = Object.values(FLAG).reduce((a, b) => a | b, 0);
  for (const bit of Object.values(ABYSS_FLAG)) assert.equal(v1 & bit, 0, 'bit ' + bit + ' is free in FLAG');
});

test('2.2 A: the board helpers – isBoard and currentBoard keep „abyss“ (a board for all time), nothing like it', () => {
  assert.equal(isBoard('abyss'), true);
  for (const b of ['Abyss', 'abyss ', ' abyss', 'abyss-1', 'abyss-2026-12-21', 'daily-abyss', 'weekly-abyss', 'abyssal']) assert.equal(isBoard(b), false, b);
  for (const now of [NOW, NOW + 400 * DAY, Date.UTC(2027, 0, 4), 0, NaN]) assert.equal(currentBoard('abyss', now), 'abyss', String(now));
  // the others as before
  assert.equal(currentBoard('alltime', NOW), 'alltime');
  assert.equal(currentBoard('daily-2026-12-01', NOW), 'daily-2026-12-23');
  assert.equal(currentBoard('weekly-2026-12-14', NOW), 'weekly-2026-12-21');
});

test('2.2 A: the value – depth × 10.000 + whole seconds (≤ 9.999), its parts back; zeros for junk', () => {
  assert.equal(abyssScore({ depth: 1, time: 60 }), 10060);
  assert.equal(abyssScore({ depth: 14, time: 1880.99 }), 141880, 'Tiefe 14 · 31:20');
  assert.equal(abyssScore({ depth: 8, time: 9999.5 }), 89999);
  assert.equal(abyssScore({ depth: 8, time: 14400 }), 89999, 'the seconds never reach a depth more');
  assert.ok(abyssScore({ depth: 9, time: 1 }) > abyssScore({ depth: 8, time: 14400 }), 'depth first');
  assert.ok(abyssScore({ depth: 8, time: 1001 }) > abyssScore({ depth: 8, time: 1000 }), 'then the longer time');
  for (const r of [null, {}, { depth: 0, time: 60 }, { depth: -1, time: 60 }, { depth: 2.5, time: 60 }, { depth: '3', time: 60 }, { depth: NaN }]) assert.equal(abyssScore(r), 0, JSON.stringify(r));
  assert.equal(abyssScore({ depth: 3 }), 30000, 'no time: its depth');
  assert.equal(abyssScore({ depth: 3, time: -5 }), 30000);
  assert.equal(abyssScore({ depth: 3, time: Infinity }), 30000);
  assert.deepEqual(abyssScoreParts(141880), { depth: 14, time: 1880 });
  assert.deepEqual(abyssScoreParts(89999), { depth: 8, time: 9999 });
  assert.deepEqual(abyssScoreParts(10000), { depth: 1, time: 0 });
  for (const s of [-1, 1.5, '141880', null, undefined, NaN]) assert.deepEqual(abyssScoreParts(s), { depth: 0, time: 0 }, String(s));
  for (const d of [1, 5, 6, 34, 200]) {
    for (const t of [1, 599.9, 4800, 9999, 14400]) {
      const p = abyssScoreParts(abyssScore({ depth: d, time: t }));
      assert.deepEqual(p, { depth: d, time: Math.min(9999, Math.floor(t)) }, `${d} ${t}`);
    }
  }
});

test('2.2 A: abyssLine – linear between its points, the first value before them, the last beyond them', () => {
  // (the lines of 2.2 as sample data: the live ones are measured again with every change of the abyss)
  const L = [[0, 400], [60, 400], [180, 1300], [420, 6200], [700, 13700], [1300, 32700], [1900, 55900], [2500, 80000], [3100, 104100], [3700, 128300], [4500, 160500], [7200, 269100]];
  const LV = [[0, 13], [60, 21], [180, 45], [420, 69], [700, 86], [1300, 108], [1900, 136], [2500, 158], [3100, 173], [3700, 181], [4500, 191], [7200, 224]];
  assert.equal(abyssLine(L, 0), 400);
  assert.equal(abyssLine(L, 30), 400, 'flat through the first minute');
  assert.equal(abyssLine(L, 120), 850, 'halfway from 60 to 180 s');
  assert.equal(abyssLine(L, 700), 13700);
  assert.equal(Math.round(abyssLine(L, 350) * 100) / 100, 4770.83, '1300 + 4900 · 170 / 240');
  assert.equal(abyssLine(L, 1000), 23200);
  assert.equal(abyssLine(L, 1600), 44300);
  assert.equal(abyssLine(L, 7200), 269100);
  assert.equal(abyssLine(L, 14400), 269100);
  assert.equal(abyssLine(L, -50), 400);
  assert.equal(abyssLine(L, NaN), 400);
  assert.equal(abyssLine(LV, 3100), 173);
  assert.equal(abyssLine(LV, 2800), 165.5, 'halfway from 2.500 to 3.100 s');
  assert.equal(abyssLine(LV, 155), 40);
  // … and the live lines end where their last point says
  assert.equal(abyssLine(ABYSS_LIMITS.killsAt, 1e6), ABYSS_LIMITS.killsAt.at(-1)[1]);
  assert.equal(abyssLine(ABYSS_LIMITS.levelAt, 1e6), ABYSS_LIMITS.levelAt.at(-1)[1]);
  assert.equal(abyssLine([], 100), 0);
  assert.equal(abyssLine(null, 100), 0);
});

test('2.2 A: isV2Run – mode „abyss“ and a depth are markers of the v2 path (a v1 post with them gets „path“); null is none', () => {
  assert.equal(isV2Run({ mode: 'abyss' }), true);
  assert.equal(isV2Run({ depth: 7 }), true);
  assert.equal(isV2Run({ depth: 0 }), true, 'any depth – a broken one never counts as a normal run');
  assert.equal(isV2Run({ depth: null }), false);
  assert.equal(isV2Run({ depth: undefined }), false);
  assert.equal(isV2Run(abyssRun(3)), true);
});

test('2.2 A: toRunV2 of an abyss summary – mode „abyss“, its depth, no week, mutators or relic, the abyss value; contradictions are kept for the judge', () => {
  const summary = { runId: 'run-abyss-1', time: 780.6, kills: 3500, level: 31, miniBossKills: 4, bossKilled: true, zoneCleared: true, outcome: 'dead', zoneIndex: 3, characterId: 'krait', heat: 0, daily: false, abyss: 7, abyssBosses: 1, abyssCap: false };
  const r = toRunV2(summary, { version: '2.2.0', endedAt: NOW + 0.7 });
  assert.deepEqual(r, {
    runId: 'run-abyss-1', version: '2.2.0', endedAt: NOW, time: 780.6, kills: 3500, level: 31, miniBossKills: 4, bossKilled: true, extracted: false,
    zoneIndex: 3, characterId: 'krait', heat: 0, daily: false, day: null, score: 70780, mode: 'abyss', week: null, mutators: null, relic: null, depth: 7,
  });
  // an exit through the golden portal after the first depth boss
  const out = toRunV2({ ...summary, outcome: 'extracted', abyss: 6, time: 690 }, { version: '2.2.0', endedAt: NOW });
  assert.deepEqual([out.extracted, out.depth, out.score], [true, 6, 60690]);
  // kept, not cleaned – and so refused: a week, a relic, a broken depth
  const withWeek = toRunV2({ ...summary, weekly: '2026-12-21', mutators: ['single'] }, { version: '2.2.0', endedAt: NOW });
  assert.deepEqual([withWeek.mode, withWeek.week, withWeek.mutators], ['abyss', '2026-12-21', ['single']]);
  const withRelic = toRunV2({ ...summary, relic: 'glass' }, { version: '2.2.0', endedAt: NOW });
  assert.deepEqual([withRelic.mode, withRelic.relic], ['abyss', 'glass']);
  const broken = toRunV2({ ...summary, abyss: '7' }, { version: '2.2.0', endedAt: NOW });
  assert.deepEqual([broken.mode, broken.depth, broken.score], ['abyss', 0, 0]);
  for (const x of [withWeek, withRelic, broken]) assert.equal(judge(x).error, 'abyss');
  // the weekly and relic runs as before: no depth key, their own value
  const relic = toRunV2({ ...summary, abyss: undefined, abyssBosses: undefined, relic: 'glass', zoneIndex: 1 }, { version: '2.2.0', endedAt: NOW });
  assert.equal(relic.mode, 'relic');
  assert.equal('depth' in relic, false);
  assert.equal(relic.score, runScore(relic));
  const wk = toRunV2({ ...summary, abyss: null, weekly: '2026-12-21', mutators: ['single'] }, { version: '2.2.0', endedAt: NOW });
  assert.deepEqual([wk.mode, 'depth' in wk], ['weekly', false]);
});

test('2.2 A: honest abyss runs pass with 0 flags on the board „abyss“ – deaths at every depth, exits after each depth boss, at the edges of the clock', () => {
  for (let d = 1; d <= ABYSS_LIMITS.depthFlag; d++) {
    const bosses = Math.floor((d - 1) / BLOCK);
    const minis = d - 1 - bosses;
    // 2.3 B: the clock's edges – 120 s a depth, 100 s from depth 11 (abyssMinTime)
    for (const time of [abyssMinTime(d) - ABYSS_LIMITS.slack, abyssMinTime(d) + 60, abyssMinTime(d + 1) - 0.5]) {
      if (time < 1) continue;
      const r = abyssRun(d, { time, miniBossKills: minis, kills: Math.floor(abyssLine(ABYSS_LIMITS.killsAt, time)), level: Math.floor(abyssLine(ABYSS_LIMITS.levelAt, time)) });
      const v = judge(r);
      assert.deepEqual(v, { ok: true, flags: 0, score: abyssScore(r), boards: ['abyss'] }, `depth ${d} at ${time} s`);
      assert.deepEqual(checkAbyssRun(r, { now: NOW }), v, 'checkRunV2 hands it to checkAbyssRun');
    }
    if (d > BLOCK && (d - 1) % BLOCK === 0) {
      // the golden portal of the depth boss: 30 s – and a gate as long as the player needs
      for (const time of [abyssMinTime(d), abyssMinTime(d) + 29, abyssMinTime(d) + 900]) assert.equal(judge(abyssRun(d, { time, extracted: true })).ok, true, `exit at depth ${d}, ${time} s`);
    }
  }
  // the clock stands while a depth boss lives: a long fight is no later depth, any time after the clock is fine
  assert.deepEqual(judge(abyssRun(5, { time: 3000 })), { ok: true, flags: 0, score: 53000, boards: ['abyss'] });
  // every runner, a version above 2.2.0
  for (const characterId of Object.keys(CONFIG.characters)) assert.equal(judge(abyssRun(9, { characterId, version: '2.3.1' })).ok, true, characterId);
});

test('2.2 A: an abyss run between 3.600 and 14.400 s is accepted (checkRun’s 3.600-s bound is not its bound) – flagged only past its lines', () => {
  for (const [d, time, flags] of [
    // (2.3: longRun an hour, depthFlag 26 – the run is accepted all the same, only flagged)
    [26, 3600, 0],
    [26, 3601, FLAG.LONG_RUN],
    [27, 3600, ABYSS_FLAG.DEPTH],
    [31, 3700, FLAG.LONG_RUN | ABYSS_FLAG.DEPTH],
    [34, 4800.5, FLAG.LONG_RUN | ABYSS_FLAG.DEPTH],
    [40, 7200, FLAG.LONG_RUN | ABYSS_FLAG.DEPTH],
    [40, 14400, FLAG.LONG_RUN | ABYSS_FLAG.DEPTH],
    // 2.3 B: 100 s a depth from depth 11 – depth 143 starts at 14.400 s
    [143, 14400, FLAG.LONG_RUN | ABYSS_FLAG.DEPTH],
  ]) {
    const v = judge(abyssRun(d, { time, level: 120 }));
    assert.deepEqual([v.ok, v.flags, v.boards], [true, flags, ['abyss']], `depth ${d} at ${time} s`);
  }
  assert.equal(judge(abyssRun(144, { time: 14400 })).error, 'abyss', 'depth 144 needs more than 4 hours');
  // the same run as a v1 run: past checkRun's bound
  const { mode, week, mutators, relic, depth, ...asV1 } = abyssRun(31, { time: 3700 });
  assert.equal(checkRun(asV1, { now: NOW }).ok, false);
});

test('2.2 A: every fixed rule of the mode broken – 422 „abyss“ (fail closed); a wrong value – „score“', () => {
  const cases = [
    [{ depth: 0 }, 'depth 0'],
    [{ depth: -3 }, 'a negative depth'],
    [{ depth: 2.5 }, 'no whole depth'],
    [{ depth: '7' }, 'a depth as text'],
    [{ depth: null }, 'no depth'],
    [{ depth: undefined }, 'no depth field'],
    [{ depth: ABYSS_LIMITS.depthMax + 1, time: 14400 }, 'deeper than depthMax'],
    [{ time: 0 }, 'no time'],
    [{ time: 0.5 }, 'under a second'],
    [{ time: ABYSS_LIMITS.timeMax + 0.1 }, 'longer than timeMax'],
    [{ time: NaN }, 'NaN'],
    [{ time: '780' }, 'a time as text'],
    [{ zoneIndex: 0 }, 'zone 1'],
    [{ zoneIndex: 2 }, 'zone 3'],
    [{ zoneIndex: 4 }, 'no zone'],
    [{ zoneIndex: '3' }, 'a zone as text'],
    [{ heat: 1 }, 'heat'],
    [{ heat: -1 }, 'negative heat'],
    [{ daily: true, day: '2026-12-23' }, 'as a daily'],
    [{ week: '2026-12-21' }, 'with a week'],
    [{ week: undefined }, 'no week field'],
    [{ mutators: [] }, 'with mutators'],
    [{ mutators: undefined }, 'no mutators field'],
    [{ relic: 'glass' }, 'with a relic'],
    [{ relic: '' }, 'an empty relic'],
    [{ relic: undefined }, 'no relic field (the worker binds it)'],
    [{ time: EVERY * 6 - ABYSS_LIMITS.slack - 0.01 }, 'depth 7 before its clock'],
    [{ bossKilled: false }, 'past depth 5 without the first depth boss'],
    [{ miniBossKills: 6 }, 'more mini-bosses than had come (5 by depth 7)'],
    [{ extracted: true }, 'an exit at depth 7 – no golden portal there'],
  ];
  for (const [over, label] of cases) {
    const v = judge(abyssRun(7, over));
    assert.deepEqual([v.ok, v.error], [false, 'abyss'], label);
  }
  // the clock at the edge, per depth: abyssMinTime(d) − slack passes, a bit earlier fails (2.3 B: 100 s from depth 11)
  for (const d of [2, 6, 11, 12, 34]) {
    assert.equal(judge(abyssRun(d, { time: abyssMinTime(d) - ABYSS_LIMITS.slack })).ok, true, 'edge ' + d);
    assert.equal(judge(abyssRun(d, { time: abyssMinTime(d) - ABYSS_LIMITS.slack - 0.01 })).error, 'abyss', 'early ' + d);
  }
  // the depth boss: before depth 6 never, from depth 6 always
  for (let d = 1; d <= 16; d++) {
    assert.equal(judge(abyssRun(d, { bossKilled: d <= BLOCK })).error, 'abyss', `bossKilled ${d <= BLOCK} at depth ${d}`);
  }
  // the mini-bosses: one at the start of every depth but the first of a block
  for (const [d, most] of [[1, 0], [2, 1], [5, 4], [6, 4], [7, 5], [11, 8], [12, 9], [26, 20]]) {
    assert.equal(judge(abyssRun(d, { miniBossKills: most })).ok, true, `${most} minis by depth ${d}`);
    assert.equal(judge(abyssRun(d, { miniBossKills: most + 1 })).error, 'abyss', `${most + 1} minis by depth ${d}`);
  }
  // the exit: only in the first depth after a depth boss (6, 11, 16 …)
  for (let d = 1; d <= 21; d++) {
    const ok = d > BLOCK && (d - 1) % BLOCK === 0;
    assert.equal(judge(abyssRun(d, { extracted: true })).ok, ok, `exit at depth ${d}`);
  }
  // a mode not 'abyss' handed straight to checkAbyssRun
  for (const mode of ['relic', 'weekly', 'Abyss', undefined]) assert.equal(checkAbyssRun(abyssRun(7, { mode }), { now: NOW }).error, 'abyss', String(mode));
  // the value
  for (const [over, label] of [
    [{ score: 70781 }, 'off by one'],
    [{ score: 70780.5 }, 'a fraction'],
    [{ score: undefined }, 'none'],
    [{ score: '70780' }, 'as text'],
    [{ score: 0 }, 'zero'],
  ]) {
    const r = abyssRun(7);
    if ('score' in over) r.score = over.score;
    assert.deepEqual([judge(r).ok, judge(r).error], [false, 'score'], label);
  }
  const pts = abyssRun(7);
  pts.score = runScore(pts);
  assert.equal(judge(pts).error, 'score', 'the points of a normal run');
  // a fixed rule comes before the value
  assert.equal(judge(abyssRun(7, { heat: 2, score: 1 })).error, 'abyss');
});

test('2.2 A: the shared format checks come first, as in checkRun – „version“ only for a missing or malformed version and MIN_VERSION', () => {
  const v = (over, opts) => judge(abyssRun(7, over), opts).error;
  assert.equal(v({ version: undefined }), 'version', 'no version');
  assert.equal(v({ version: '2.2' }), 'version', 'malformed');
  assert.equal(v({ version: 220 }), 'version');
  assert.equal(v({}, { minVersion: '2.3.1' }), 'version', 'below MIN_VERSION');
  assert.equal(judge(abyssRun(7), { minVersion: '2.2.0' }).ok, true, 'at MIN_VERSION');
  assert.equal(v({ version: undefined, depth: 0 }), 'version', 'the version before the rules of the mode');
  assert.equal(v({ runId: 'x' }), 'runId');
  assert.equal(v({ runId: 'ABYSS-1' }), 'runId');
  assert.equal(v({ kills: -1 }), 'counts');
  assert.equal(v({ level: 0 }), 'counts');
  assert.equal(v({ miniBossKills: 1.5 }), 'counts');
  assert.equal(v({ bossKilled: 'yes' }), 'format');
  assert.equal(v({ extracted: 1 }), 'format');
  assert.equal(v({ daily: null }), 'format');
  assert.equal(v({ characterId: 'nobody' }), 'character');
  assert.equal(v({ characterId: '__proto__' }), 'character');
  assert.equal(v({ endedAt: undefined }), 'endedAt');
  assert.equal(v({ endedAt: NOW - RUN_MAX_AGE_MS - 1 }), 'stale');
  for (const junk of [null, 'abyss', 7, []]) assert.equal(checkAbyssRun(junk, { now: NOW }).error, 'format', String(junk));
  // never 'version' for anything of the mode
  for (const over of [{ depth: 0 }, { heat: 3 }, { relic: 'glass' }, { score: 1 }, { time: 99999 }]) assert.notEqual(v(over), 'version', JSON.stringify(over));
});

test('2.2 A: each flag fires on its line – kills and level over the time, the long run, the depth, a clock ahead', () => {
  for (const time of [60, 155, 180, 350, 700, 1000, 1900, 2600, 3100, ABYSS_LIMITS.longRun]) {
    const d = Math.min(Math.floor(time / EVERY) + 1, ABYSS_LIMITS.depthFlag);
    const minis = d - 1 - Math.floor((d - 1) / BLOCK);
    const kills = Math.floor(abyssLine(ABYSS_LIMITS.killsAt, time));
    const level = Math.floor(abyssLine(ABYSS_LIMITS.levelAt, time));
    const base = { time, miniBossKills: minis, kills, level };
    assert.equal(judge(abyssRun(d, base)).flags, 0, `on the lines at ${time} s`);
    assert.equal(judge(abyssRun(d, { ...base, kills: kills + 1 })).flags, FLAG.KILL_RATE, `a kill more at ${time} s`);
    assert.equal(judge(abyssRun(d, { ...base, level: level + 1 })).flags, FLAG.LEVEL_RATE, `a level more at ${time} s`);
  }
  // beyond the last point the last value holds
  const lastKills = ABYSS_LIMITS.killsAt.at(-1)[1];
  const lastLevel = ABYSS_LIMITS.levelAt.at(-1)[1];
  const late = judge(abyssRun(80, { time: 9600, kills: lastKills + 1, level: lastLevel + 1 }));
  assert.equal(late.flags & (FLAG.KILL_RATE | FLAG.LEVEL_RATE), FLAG.KILL_RATE | FLAG.LEVEL_RATE);
  assert.equal(judge(abyssRun(80, { time: 9600, kills: lastKills, level: lastLevel })).flags & (FLAG.KILL_RATE | FLAG.LEVEL_RATE), 0);
  // the long run
  assert.equal(judge(abyssRun(ABYSS_LIMITS.depthFlag, { time: ABYSS_LIMITS.longRun })).flags, 0);
  assert.equal(judge(abyssRun(ABYSS_LIMITS.depthFlag, { time: ABYSS_LIMITS.longRun + 0.01 })).flags, FLAG.LONG_RUN);
  // the depth
  const at = ABYSS_LIMITS.depthFlag;
  assert.equal(judge(abyssRun(at)).flags, 0);
  assert.equal(judge(abyssRun(at + 1)).flags, ABYSS_FLAG.DEPTH);
  // the clock: a day ahead is a time zone, more is flagged
  assert.equal(judge(abyssRun(7, { endedAt: NOW + DAY })).flags, 0);
  assert.equal(judge(abyssRun(7, { endedAt: NOW + DAY + 1 })).flags, FLAG.CLOCK);
  // checkRun's other flags never come from the abyss judge: its boss, exit and value are fixed rules
  const all = judge(abyssRun(60, { time: 9000, kills: 1e7, level: 10000, endedAt: NOW + 3 * DAY, miniBossKills: 40 }));
  assert.equal(all.ok, true);
  assert.equal(all.flags, FLAG.KILL_RATE | FLAG.LEVEL_RATE | FLAG.LONG_RUN | ABYSS_FLAG.DEPTH | FLAG.CLOCK);
});

// 2.2 A1 measurement (group W, A-MESSUNG.md, 09.12.2026): the provisional lines (the emulation × 1.25–1.3) flagged
// honest runs. W's run ab-max-nova-11 (nova, the shop at its maximum, the bot every 12 frames) stood at level 30 with
// 779 kills after 155 s – 1.11 of the provisional level line (27.06 there) – and 279 of W's 300 honest runs got
// LEVEL_RATE in their first 7 minutes (the same jobs played to 420 s, every second judged). The measured lines take
// that run at 0.75 and all 300 with 0 flags there; a run clearly above them is flagged still.
const PROVISIONAL = {
  killsAt: [[0, 400], [700, 12600], [1300, 30500], [1900, 52000], [2500, 75000], [3700, 113000], [7200, 220000]],
  levelAt: [[0, 12], [700, 80], [1300, 100], [1900, 120], [2500, 130], [3700, 143], [7200, 180]],
};

test('2.2 A: the measured lines – W’s honest run after 155 s (level 30: 1.11 of the provisional line) passes; a run clearly above them is still flagged', () => {
  const honest = abyssRun(2, { time: 155, kills: 779, level: 30, miniBossKills: 1 });
  assert.ok(honest.level > 1.1 * abyssLine(PROVISIONAL.levelAt, 155), 'above the provisional level line, as W measured');
  assert.deepEqual(judge(honest), { ok: true, flags: 0, score: 20155, boards: ['abyss'] });
  // (on 2.2's lines it stood at 0.75 – level 30 of 40 – and 779 of 1112.5 kills; 2.3's lines lie higher there)
  assert.ok(honest.level / abyssLine(ABYSS_LIMITS.levelAt, 155) <= 0.8, 'level 30 within 0.8 of the line');
  assert.ok(honest.kills / abyssLine(ABYSS_LIMITS.killsAt, 155) < 0.71, 'its kills well below');
  // clearly above – a quarter over a line, early and late: flagged for that line, and only for it
  for (const [d, time, minis] of [[2, 155, 1], [10, 1200, 8], [22, 2600, 17]]) {
    const kills = Math.ceil(1.25 * abyssLine(ABYSS_LIMITS.killsAt, time));
    const level = Math.ceil(1.25 * abyssLine(ABYSS_LIMITS.levelAt, time));
    const base = { time, miniBossKills: minis };
    assert.equal(judge(abyssRun(d, base)).flags, 0, `an honest run at ${time} s`);
    assert.equal(judge(abyssRun(d, { ...base, kills })).flags, FLAG.KILL_RATE, `${kills} kills at ${time} s`);
    assert.equal(judge(abyssRun(d, { ...base, level })).flags, FLAG.LEVEL_RATE, `level ${level} at ${time} s`);
    assert.equal(judge(abyssRun(d, { ...base, kills, level })).flags, FLAG.KILL_RATE | FLAG.LEVEL_RATE, `both at ${time} s`);
  }
  // W's rule for the first point: never under the provisional one (a run of a few seconds is never worth a flag)
  assert.ok(abyssLine(ABYSS_LIMITS.levelAt, 0) >= abyssLine(PROVISIONAL.levelAt, 0) && abyssLine(ABYSS_LIMITS.killsAt, 0) >= abyssLine(PROVISIONAL.killsAt, 0), 'the first point never under the provisional one');
});

test('2.2 A: the judge fails closed when the config has no valid abyss clock – every run „abyss“; it reads CONFIG.abyss.every and block when it judges', () => {
  const A = CONFIG.abyss;
  const r = abyssRun(7);
  try {
    for (const [key, value] of [['every', 0], ['every', -120], ['every', NaN], ['every', '120'], ['block', 0], ['block', 2.5], ['block', null]]) {
      CONFIG.abyss = { ...A, [key]: value };
      assert.equal(judge(r).error, 'abyss', `${key} ${value}`);
    }
    // 2.3 B: a broken `fast` fails closed as well – never longer than `every`, from depth 2 on, whole
    for (const fast of [{ from: 11, every: 130 }, { from: 1, every: 100 }, { from: 11.5, every: 100 }, { from: 11, every: 0 }, { from: 11, every: NaN }, { from: 11 }, 'fast', 7]) {
      CONFIG.abyss = { ...A, fast };
      assert.equal(judge(r).error, 'abyss', `fast ${JSON.stringify(fast)}`);
      assert.ok(Number.isNaN(abyssMinTime(7)));
    }
    CONFIG.abyss = undefined;
    assert.equal(judge(r).error, 'abyss', 'no abyss in the config');
    // looser later (a shorter clock): the same run passes earlier
    CONFIG.abyss = { ...A, every: 90, fast: undefined };
    assert.equal(judge(abyssRun(7, { time: 90 * 6 })).ok, true);
    // without `fast` every depth lasts `every` s (2.2's clock)
    CONFIG.abyss = { ...A, fast: undefined };
    assert.deepEqual([abyssMinTime(11), abyssMinTime(12), abyssMinTime(21)], [1200, 1320, 2400]);
  } finally {
    CONFIG.abyss = A;
  }
  assert.equal(judge(abyssRun(7, { time: 90 * 6 })).error, 'abyss', 'at 120 s a depth, depth 7 comes at 12:00');
});

test('2.3 B: the clock of the improved abyss – 120 s a depth up to depth 10, 100 s from depth 11 on; sooner is refused, the edge passes', () => {
  assert.deepEqual([1, 2, 5, 10, 11, 12, 16, 21, 26].map(abyssMinTime), [0, 120, 480, 1080, 1200, 1300, 1700, 2200, 2700]);
  for (const bad of [0, -1, 1.5, '3', null, undefined, NaN]) assert.ok(Number.isNaN(abyssMinTime(bad)), String(bad));
  for (const d of [11, 12, 16, 21, 26]) {
    const t = abyssMinTime(d);
    const at = (time) => judge(abyssRun(d, { time, kills: 100, level: 10, miniBossKills: 0 }));
    assert.equal(at(t - ABYSS_LIMITS.slack).ok, true, `depth ${d} at its start − slack`);
    assert.equal(at(t - ABYSS_LIMITS.slack - 0.5).error, 'abyss', `depth ${d} half a second too soon`);
  }
  // looser than 2.2's clock (120 s every depth), so an honest older run would still pass the time rule
  for (let d = 1; d <= 60; d++) assert.ok(abyssMinTime(d) <= EVERY * (d - 1), `depth ${d}`);
});

test('2.3 B: abyss runs of an app before 2.3.0 (the old, easier abyss) – 422 „abyss“, never „version“; its other runs are judged as before', () => {
  for (const version of ['2.2.0', '2.2.1', '2.2.9', '1.9.9']) {
    const v = judge(abyssRun(9, { version }));
    assert.deepEqual(v, { ok: false, error: 'abyss' }, version);
    // the 2.2 client throws any 422 away silently; only 'version' would force its update prompt (risk R10)
    assert.notEqual(v.error, 'version');
  }
  for (const version of ['2.3.0', '2.3.1', '2.10.0', '3.0.0']) assert.equal(judge(abyssRun(9, { version })).ok, true, version);
  // MIN_VERSION stays the worker's switch for 'version' – for every mode alike
  assert.equal(judge(abyssRun(9, { version: '2.3.0' }), { minVersion: '2.3.1' }).error, 'version');
  // a 2.2.0 relic run on the v2 path and a 2.2.0 normal run on v1 are judged exactly as before
  const relic = { ...abyssRun(1), runId: 'relic-220', version: '2.2.0', mode: 'relic', relic: 'glass', depth: undefined, zoneIndex: 1, time: 300, kills: 400, level: 12 };
  relic.score = runScore(relic);
  const rv = judge(relic);
  assert.equal(rv.error, undefined, JSON.stringify(rv));
  const normal = { ...relic, runId: 'normal-220', mode: undefined, relic: undefined };
  assert.equal(checkRun(normal, { now: NOW }).ok, true);
});

test('2.2 A: checkRunV2 – mode „abyss“ goes to the abyss judge before checkRun; a weekly or relic run with a depth is refused as what it claims to be', () => {
  // a run checkRun would refuse (an hour and a half) is an abyss run's business
  assert.equal(judge(abyssRun(40, { time: 5400 })).ok, true);
  const p = weekPlan('2026-12-21');
  const weekly = { ...abyssRun(1), mode: 'weekly', week: '2026-12-21', mutators: p.mutators.slice(), characterId: p.characterId, zoneIndex: p.zoneIndex, time: 300, kills: 400, level: 10, bossKilled: false, extracted: false, depth: undefined };
  weekly.score = runScore(weekly);
  assert.equal(judge(weekly).ok, true, 'the weekly run itself passes');
  assert.equal(judge({ ...weekly, depth: 3 }).error, 'week');
  const relic = { ...abyssRun(1), mode: 'relic', relic: 'glass', zoneIndex: 1, time: 300, kills: 400, level: 10, depth: undefined };
  relic.score = runScore(relic);
  assert.equal(judge(relic).ok, true, 'the relic run itself passes');
  assert.equal(judge({ ...relic, depth: 3 }).error, 'relic');
  // a run without a mode but with a depth (and the points of a normal run) is no abyss run: the v2 path refuses it
  const { mode, ...noMode } = abyssRun(7);
  noMode.score = runScore(noMode);
  assert.equal(judge(noMode).error, 'path');
});

// --- honest bot runs: the real simulation through the harness of tests/ranking.test.mjs -----------------------------

/** The jobs in worker threads (tests/ranking-bot.mjs), at most half the cores at once. */
function runBots(jobs) {
  const file = new URL('./ranking-bot.mjs', import.meta.url);
  const limit = Math.max(1, Math.min(jobs.length, Math.floor(availableParallelism() / 2)));
  const out = [];
  let next = 0;
  let active = 0;
  return new Promise((resolve, reject) => {
    const launch = () => {
      while (active < limit && next < jobs.length) {
        const w = new Worker(file, { workerData: jobs[next++] });
        active++;
        w.once('message', (r) => out.push(r));
        w.once('error', reject);
        w.once('exit', () => {
          active--;
          if (next >= jobs.length && active === 0) resolve(out);
          else launch();
        });
      }
    };
    launch();
  });
}

test('2.2 A / 2.3: honest bot runs (real simulation) – a runner that beats the first warden leaves at depth 6 with its wage, and each dives on to its end; all pass with 0 flags on „abyss“, at their end and at every second before it', { timeout: 600000 }, async () => {
  const DIVE = 2400; // s: 40 minutes – a run still alive then is judged as it stands (no exit: a death there)
  const jobs = [];
  for (const characterId of Object.keys(CONFIG.characters)) {
    // the shop's real maximum (Kernboost, every ability, the strongest skin), Phönix and the ad revive: the abyss plays
    // like a normal run (A-BAUPLAN §2 decision 3); the harness ends a run on the server's clock and judges it on v2 –
    // and with the envelope every second too, as a death there (and as an exit while the golden portal is open): the
    // provisional lines passed these runs at their end but flagged honest seconds after two to four minutes (A1, W)
    const base = { characterId, zoneIndex: 3, heat: 0, meta: true, adRevive: true, envelope: true, trace: true };
    jobs.push({ ...base, seed: 'abyss-exit-' + characterId, abyss: { exit: 1 }, maxTime: 1500 });
    jobs.push({ ...base, seed: 'abyss-dive-' + characterId, abyss: { exit: 0 }, maxTime: DIVE });
  }
  const results = await runBots(jobs);
  assert.equal(results.length, jobs.length, 'every job came back');
  for (const r of results) {
    const id = r.job.seed;
    const exit = r.job.abyss.exit === 1;
    assert.equal(r.v2, true, id + ': the v2 path');
    assert.deepEqual(
      [r.run.mode, r.run.depth, r.run.zoneIndex, r.run.heat, r.run.daily, r.run.week, r.run.mutators, r.run.relic],
      ['abyss', r.abyss.depth, 3, 0, false, null, null, null],
      id + ': what toRunV2 sends',
    );
    assert.deepEqual(r.verdict, { ok: true, flags: 0, score: abyssScore(r.run), boards: [ABYSS_BOARD] }, id + ': ' + JSON.stringify(r.verdict));
    const env = r.envelope;
    assert.deepEqual([env.flags, env.errors], [0, []], id + ': every second on the lines ' + JSON.stringify(env));
    assert.ok(env.judged >= Math.floor(r.time) - 1, id + ': every second judged (' + env.judged + ' of ' + Math.floor(r.time) + ')');
    assert.equal(r.run.score, abyssScore(r.run));
    // 2.3 C: the fixed wage – never more than the meta layer books at most (meta/abyss.js abyssKeepMax)
    assert.ok(r.credits.kept <= abyssKeepMax({ abyss: r.abyss.depth, abyssBosses: r.abyss.bosses }), id + ': never more than the wage’s bound (' + r.credits.kept + ')');
    assert.ok(r.state === 'dead' || r.state === 'extracted' || (r.state === 'playing' && r.time >= r.job.maxTime), id + ': it ended, or was judged as it stood at the end of its time (' + r.state + ')');
    // (how deep a runner comes is the tuning of CONFIG.abyss – 2.3 made the abyss far harder: tools/balance/abyss.mjs
    // measures it; here every run is judged wherever it ends)
    if (exit && r.state === 'extracted') {
      const W = CONFIG.abyss.wage;
      assert.deepEqual([r.run.extracted, r.abyss.depth, r.abyss.bosses], [true, CONFIG.abyss.block + 1, 1], id + ': out through the golden portal after the first warden');
      assert.equal(r.credits.kept, CONFIG.abyss.block * W.depth + W.warden, id + ': its wage in full (the bot takes no pact)');
    } else {
      // (an exit job that did not leave fell before the first warden did – or missed its golden portal and dived on)
      assert.equal(r.run.extracted, false, id + ': no exit');
    }
  }
  assert.ok(results.some((r) => r.state === 'dead'), 'at least one run ends in a real death');
  assert.ok(results.some((r) => r.abyss.bosses >= 1), 'at least one run beats the first warden: the gate, the pact offer and the golden portal are judged too');
});
