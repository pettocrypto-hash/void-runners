// Records the leaderboard's v1 verdicts as a test fixture (tests/fixtures/ranking-verdicts-v1.json): what
// src/meta/ranking.js's checkRun, toRun, boardsFor, currentBoard, isBoard, runScore and scoreLimit answer for a
// broad, deterministic set of inputs – normal and daily runs, every zone and runner, the edge times and counts,
// tampered fields, old versions, unknown fields (the markers of 2.2 C: mode, week, mutators, relic). The inputs are
// stored with the answers, so tests/ranking.test.mjs replays them on the current code without this file.
// 2.2 C (weekly challenge, PLAN-2.2.md §3, risk R2): the live worker bundles ranking.js and config.js; after the
// server update it judges every v1 run (normal and daily, every older build) with the 2.2 code. Recorded on 2.1.4
// (git diff 0e0c81e -- src/meta/ranking.js was empty), the fixture is the verdict of the live 2.1.4 worker, and
// the test demands the same answers, byte for byte.
// Left out on purpose: currentBoard and isBoard of a 'weekly-<Monday>' board – 2.2 C makes those a board.
//
// Usage (repo root):
//   node tools/make-ranking-verdicts.mjs [tree with src/, default: this repo] [--check]
//   --check: compare with the fixture instead of writing it (exit 1 on a difference)
// Not shipped (tools/ is outside the service worker).
import { pathToFileURL, fileURLToPath } from 'node:url';
import { join, resolve } from 'node:path';
import { readFileSync, writeFileSync } from 'node:fs';

const args = process.argv.slice(2);
const check = args.includes('--check');
const treeArg = args.find((a) => !a.startsWith('--'));
const repo = resolve(fileURLToPath(new URL('..', import.meta.url)));
const tree = treeArg ? resolve(treeArg) : repo;
const R = await import(pathToFileURL(join(tree, 'src/meta/ranking.js')).href);
const { CONFIG } = await import(pathToFileURL(join(tree, 'src/config.js')).href);
const OUT = join(repo, 'tests/fixtures/ranking-verdicts-v1.json');

const T0 = Date.UTC(2026, 11, 2, 12, 0, 0); // a Wednesday
const DAY = 86400000;
let seed = 20261209;
const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
const pick = (list) => list[Math.floor(rnd() * list.length)];

const chars = Object.keys(CONFIG.characters);
const zones = CONFIG.zones.length;
const TIMES = [0, 0.5, 1, 1.5, 2, 59, 59.9, 60, 61, 79, 80, 81, 82, 83, 95, 101, 118, 119, 120, 121, 139, 179, 180, 181, 238, 239, 240, 241, 245, 299, 300, 301, 359, 361, 599, 600, 899, 899.5, 900, 901, 1199, 1200, 1201, 1500, 3599, 3600, 3600.5, 3601, -1];
const VERSIONS = ['2.0.0', '2.0.1', '2.1.4', '2.2.0', '1.1.2', '10.0.0', '2.0', 'v2.0.1', '', 201];
const NOWS = [T0, T0 + DAY, T0 + 2 * DAY, Date.UTC(2026, 11, 3, 0, 0, 0), Date.UTC(2026, 11, 2, 23, 59, 59, 999), Date.UTC(2026, 11, 7, 0, 0, 0), 0];

let n = 0;
const runId = () => 'gv' + (++n).toString(36).padStart(6, '0');

function base(over = {}) {
  const r = {
    runId: runId(),
    version: '2.1.4',
    endedAt: T0,
    time: 245.7,
    kills: 812,
    level: 23,
    miniBossKills: 2,
    bossKilled: false,
    extracted: false,
    zoneIndex: 1,
    characterId: 'nova',
    heat: 3,
    daily: false,
    day: null,
    ...over,
  };
  if (!Object.prototype.hasOwnProperty.call(over, 'score')) r.score = R.runScore(r);
  return r;
}

// --- checkRun: [run, opts] ---------------------------------------------------------------------------
const checks = [];
const addCheck = (run, opts) => checks.push([run, opts]);

// every runner × zone × normal / daily, edge times, boss / extraction combinations
for (const characterId of chars) {
  for (let zoneIndex = 0; zoneIndex < zones; zoneIndex++) {
    // the verdict reads the runner and the zone only for their range: every time for the first runner, every
    // other time for the rest
    for (const time of characterId === chars[0] ? TIMES : TIMES.filter((t, i) => i % 2 === 0)) {
      for (const [bossKilled, extracted] of [[false, false], [true, false], [false, true], [true, true]]) {
        const minis = time < 0 ? 0 : Math.floor(Math.max(0, time) / 120) + (bossKilled ? 1 : 0);
        const kills = Math.max(0, Math.floor(time * (2 + zoneIndex)));
        const level = Math.max(1, Math.floor(1 + time / 12));
        addCheck(base({ characterId, zoneIndex, time, bossKilled, extracted, miniBossKills: minis, kills, level, heat: (zoneIndex * 3) % 11 }), { now: T0 });
        if (bossKilled === extracted) addCheck(base({ characterId, zoneIndex, time, bossKilled, extracted, miniBossKills: minis, kills, level, heat: 0, daily: true, day: '2026-12-02' }), { now: T0 });
      }
    }
  }
}
// the limits: kills, level, points just under and over, at every heat
for (const time of [60, 120, 300, 600, 899, 900, 1000, 1199, 1200, 1300]) {
  for (let heat = 0; heat <= 11; heat++) {
    const k = Math.floor(R.LIMITS.killsAt(time, heat));
    const l = Math.floor(R.LIMITS.levelAt(time));
    for (const kills of [k - 1, k, k + 1]) addCheck(base({ time, heat, kills, level: 10 }), { now: T0 });
    for (const level of [l - 1, l, l + 1]) addCheck(base({ time, heat, kills: 10, level }), { now: T0 });
    for (const daily of [false, true]) {
      // a run made up to the points limit: kills fill it
      const lim = R.scoreLimit(time, daily ? 0 : heat, daily);
      const rest = base({ time, heat: daily ? 0 : heat, kills: 0, level: 1, miniBossKills: 0, daily, day: daily ? '2026-12-02' : null });
      const per = CONFIG.daily.score.kill;
      for (const d of [-2, 0, 2]) {
        const kills = Math.max(0, Math.floor((lim - rest.score + d) / per));
        addCheck(base({ time, heat: daily ? 0 : heat, kills, level: 1, miniBossKills: 0, daily, day: daily ? '2026-12-02' : null }), { now: T0 });
      }
    }
  }
}
// mini-bosses around their schedule, the zone boss around its time, extractions around every portal window
for (const time of [118, 119, 120, 121, 238, 239, 240, 241, 358, 359, 361]) for (const miniBossKills of [0, 1, 2, 3, 4]) addCheck(base({ time, miniBossKills, kills: 100 }), { now: T0 });
for (const time of [297, 298, 299, 300, 301, 240, 245, 235]) addCheck(base({ time, bossKilled: true, miniBossKills: 2, kills: 400 }), { now: T0 });
for (let time = 55; time <= 400; time += 1) addCheck(base({ time, extracted: true, miniBossKills: Math.floor(time / 120), kills: Math.floor(time * 2) }), { now: T0 });
// versions and the oldest accepted one
for (const version of VERSIONS) for (const minVersion of [undefined, '2.0.0', '2.0.1', '2.2.0', 7]) addCheck(base({ version }), minVersion === undefined ? { now: T0 } : { now: T0, minVersion });
// clocks: the server's now, the end time around 14 days old and a day ahead
for (const now of NOWS) for (const endedAt of [T0, T0 - 14 * DAY, T0 - 14 * DAY - 1, T0 - 14 * DAY + 1, T0 + DAY, T0 + DAY + 1, -1, 0, 8.64e15, 8.64e15 + 1, 1.5]) addCheck(base({ endedAt }), { now });
addCheck(base(), undefined);
addCheck(base(), null);
addCheck(base(), {});
addCheck(base(), { now: '1' });
// tampered and malformed fields, one at a time
const TAMPER = {
  runId: ['', 'abc', 'abcdef', 'ABCDEF', 'x'.repeat(48), 'x'.repeat(49), 'run!id', 7, null],
  time: [0, 0.99, 1, 3600, 3600.01, NaN, Infinity, '200', null],
  kills: [-1, 0, 1.5, 1e7, 1e7 + 1, '5', null],
  level: [0, 1, 10000, 10001, 2.5, null],
  miniBossKills: [-1, 0, 1000, 1001, 0.5],
  bossKilled: [1, 'true', null, true],
  extracted: [0, 'yes', null, true],
  daily: [1, null, 'false'],
  zoneIndex: [-1, zones - 1, zones, 1.5, '1', null],
  characterId: ['ghost', '', 'VEX', 'toString', '__proto__', 'constructor', 5, null],
  heat: [-1, 0, 10, 11, 2.5, '3', null],
  score: [-1, 0, 1e12, 1e12 + 1, 1.5, '100', null],
  endedAt: [NaN, '1', null],
  day: ['2026-12-02', 'x', null, 5],
};
for (const [k, vals] of Object.entries(TAMPER)) for (const v of vals) addCheck(base({ [k]: v }), { now: T0 });
const good = base();
for (const d of [-1, 1, 1000]) addCheck({ ...good, score: good.score + d }, { now: T0 });
addCheck(null, { now: T0 });
addCheck([], { now: T0 });
addCheck('run', { now: T0 });
addCheck({}, { now: T0 });
// dailies: heat, day form, yesterday / older
for (const day of ['2026-12-02', '2026-12-01', '2026-11-20', '2026-12-03', '20261202', null]) for (const heat of [0, 1]) addCheck(base({ daily: true, day, heat }), { now: T0 });
// unknown fields (2.1.4 ignores them – a 2.2 marker on the v1 path gets the same verdict there)
for (const extra of [
  { mode: 'weekly', week: '2026-11-30', mutators: ['single'], relic: null },
  { mode: 'relic', week: null, mutators: null, relic: 'rush' },
  { relic: 'glass' },
  { week: '2026-11-30' },
  { mutators: ['elite', 'turbo'] },
  { mode: 'normal' },
  { junk: { deep: [1, 2, 3] }, __x: 1 },
]) {
  addCheck(base(extra), { now: T0 });
  addCheck(base({ ...extra, heat: 0, daily: true, day: '2026-12-02' }), { now: T0 });
}
// random runs: every field within and around its range
for (let i = 0; i < 800; i++) {
  const daily = rnd() < 0.3;
  const time = pick([rnd() * 1300, rnd() * 3700, Math.floor(rnd() * 1300)]);
  const r = base({
    characterId: pick([...chars, 'ghost']),
    zoneIndex: Math.floor(rnd() * (zones + 1)),
    time,
    kills: Math.floor(rnd() * rnd() * 60000),
    level: 1 + Math.floor(rnd() * 300),
    miniBossKills: Math.floor(rnd() * 12),
    bossKilled: rnd() < 0.3,
    extracted: rnd() < 0.4,
    heat: daily ? (rnd() < 0.05 ? 1 : 0) : Math.floor(rnd() * 12),
    daily,
    day: daily ? pick(['2026-12-02', '2026-12-01', '2026-11-28']) : null,
    version: pick(['2.0.1', '2.1.4', '2.2.0', '2.0.0']),
    endedAt: T0 - Math.floor(rnd() * 16 * DAY) + (rnd() < 0.05 ? 2 * DAY : 0),
  });
  if (rnd() < 0.05) r.score += 1;
  addCheck(r, { now: pick([T0, T0 + DAY]), minVersion: pick([undefined, '2.0.1']) });
}

// --- toRun: [summary, extra] (always with a version: CONFIG.version moves with every release) -------
const summaries = [];
const sBase = { runId: 'abc-1-xyz', time: 245.7, kills: 812, level: 23, miniBossKills: 2, bossKilled: false, outcome: 'extracted', zoneIndex: 2, characterId: 'nova', heat: 3, seed: 's', daily: false };
for (const over of [
  {},
  { outcome: 'dead' },
  { outcome: 'abandoned' },
  { bossKilled: true, zoneCleared: true, time: 333.333 },
  { zoneCleared: true },
  { kills: 0, level: 1, time: 1.5 },
  { heat: 0, daily: true, seed: 'daily-2026-12-02' },
  { heat: 0, daily: true, seed: 'daily-x' },
  { daily: true, seed: 'weekly-2026-11-30' },
  { seed: 'weekly-2026-11-30', weekly: '2026-11-30', mutators: ['single'], heat: 0 },
  { relic: 'rush', rules: { id: 'rush' } },
  { time: NaN },
  { time: '12' },
  { kills: 3.7, level: 2.2, miniBossKills: -1, zoneIndex: 1.9, heat: '2' },
  { runId: 5, characterId: 7 },
  { extra: true, junk: [1] },
]) {
  for (const extra of [{ version: '2.1.4', endedAt: T0 }, { version: '2.0.1', endedAt: T0 + 0.9 }, { version: '2.2.0', endedAt: 'x' }]) summaries.push([{ ...sBase, ...over }, extra]);
}
summaries.push([null, { version: '2.1.4', endedAt: T0 }]);
summaries.push(['summary', { version: '2.1.4' }]);
for (let i = 0; i < 200; i++) {
  const daily = rnd() < 0.3;
  summaries.push([
    {
      runId: 'rs-' + i,
      time: rnd() * 1300,
      kills: Math.floor(rnd() * 30000),
      level: 1 + Math.floor(rnd() * 150),
      miniBossKills: Math.floor(rnd() * 8),
      bossKilled: rnd() < 0.3,
      zoneCleared: rnd() < 0.2,
      outcome: pick(['dead', 'extracted', 'abandoned']),
      zoneIndex: Math.floor(rnd() * zones),
      characterId: pick(chars),
      heat: daily ? 0 : Math.floor(rnd() * 11),
      seed: daily ? 'daily-2026-12-0' + (1 + Math.floor(rnd() * 9)) : 'seed-' + i,
      daily,
    },
    { version: pick(['2.1.4', '2.2.0']), endedAt: T0 - Math.floor(rnd() * DAY) },
  ]);
}

// --- boardsFor: [run, now] · currentBoard: [board, now] · isBoard: board ------------------------------
const boards = [];
for (const now of NOWS) {
  for (const r of [
    base(),
    base({ daily: true, heat: 0, day: '2026-12-02' }),
    base({ daily: true, heat: 0, day: '2026-12-01' }),
    base({ daily: true, heat: 0, day: '2026-11-30' }),
    base({ daily: true, heat: 0, day: '2026-12-03' }),
    base({ daily: true, heat: 0, day: '2026-12-06' }),
    base({ daily: true, heat: 0, day: '2026-12-07' }),
    base({ daily: true, heat: 0, day: 'x' }),
    base({ daily: false, day: '2026-12-02' }),
    base({ daily: true, heat: 0, day: '2026-12-02', mode: 'weekly', week: '2026-11-30' }),
    base({ relic: 'rush' }),
    null,
    {},
  ]) {
    boards.push([r, now]);
  }
}
const BOARD_NAMES = ['alltime', 'daily-2026-12-02', 'daily-2026-12-01', 'daily-2026-12-03', 'daily-2026-11-01', 'daily-x', 'daily-2026-1-02', 'weekly', 'weekly-2026-12-08', 'weekly-x', 'week-2026-11-30', 'Alltime', '', null, 5, 'alltime ', 'daily-2026-12-02x'];
const current = [];
for (const now of NOWS) for (const b of BOARD_NAMES) current.push([b, now]);

// --- runScore · scoreLimit -------------------------------------------------------------------------
const scores = checks.slice(0, 400).map(([r]) => r);
const limits = [];
for (const t of [-5, 0, 30, 59, 60, 61, 300, 899, 900, 901, 1200, 5000, NaN, '120']) for (const heat of [0, 1, 5, 10, 11, -1, NaN]) for (const daily of [false, true]) limits.push([t, heat, daily]);

// --- record ---------------------------------------------------------------------------------------
// Packed so the fixture stays small: an object is { s: its key list's index in `shapes`, v: its values in that
// order }; JSON has no NaN, Infinity or undefined, so they are { $num: 'NaN' } and { $undef: 1 }. tests/ranking.test.mjs
// unpacks them (same keys, same order, same values).
const shapes = [];
const shapeIndex = new Map();
function enc(v) {
  if (v === undefined) return { $undef: 1 };
  if (typeof v === 'number' && !Number.isFinite(v)) return { $num: String(v) };
  if (Array.isArray(v)) return v.map(enc);
  if (v !== null && typeof v === 'object') {
    const keys = Object.keys(v);
    const sig = JSON.stringify(keys);
    if (!shapeIndex.has(sig)) {
      shapeIndex.set(sig, shapes.length);
      shapes.push(keys);
    }
    return { s: shapeIndex.get(sig), v: keys.map((k) => enc(v[k])) };
  }
  return v;
}
const fixture = {
  about: 'v1 leaderboard verdicts of src/meta/ranking.js, recorded by tools/make-ranking-verdicts.mjs; tests/ranking.test.mjs replays them',
  config: { daily: CONFIG.daily.score, zones, characters: chars },
  shapes,
  checkRun: checks.map(([run, opts]) => [enc(run), enc(opts), enc(R.checkRun(run, opts))]),
  toRun: summaries.map(([s, e]) => [enc(s), enc(e), enc(R.toRun(s, e))]),
  boardsFor: boards.map(([r, now]) => [enc(r), now, enc(R.boardsFor(r, now))]),
  currentBoard: current.map(([b, now]) => [enc(b), now, enc(R.currentBoard(b, now))]),
  isBoard: BOARD_NAMES.map((b) => [enc(b), R.isBoard(b)]),
  runScore: scores.map((r) => [enc(r), R.runScore(r)]),
  scoreLimit: limits.map(([t, h, d]) => [enc([t, h, d]), R.scoreLimit(t, h, d)]),
};
const text = JSON.stringify(fixture) + '\n';
if (check) {
  const old = readFileSync(OUT, 'utf8');
  if (old !== text) {
    console.error('ranking-verdicts: different from ' + OUT);
    process.exit(1);
  }
  console.log(`ranking-verdicts: the same (${fixture.checkRun.length} checkRun, ${fixture.toRun.length} toRun, ${fixture.boardsFor.length} boardsFor, ${fixture.currentBoard.length} currentBoard)`);
} else {
  writeFileSync(OUT, text);
  console.log(`ranking-verdicts: ${fixture.checkRun.length} checkRun, ${fixture.toRun.length} toRun, ${fixture.boardsFor.length} boardsFor, ${fixture.currentBoard.length} currentBoard → ${OUT}`);
}
