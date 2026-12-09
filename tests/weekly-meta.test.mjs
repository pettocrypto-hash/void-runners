// 2.2 C weekly challenge, meta side (PLAN-2.2.md §3, plan C §4 „M“): meta/weekly.js (tiers, pay cap F1, clock check
// F3, board, tier rewards once per week), progression.applyRunResult for a weekly run (heat stays, no heat notes, no
// first-death explanation, no daily run; the tier credits are never doubled or boosted), the achievement „Wochenheld“
// with its skin, relics.runRelicOf, and the view models (weeklyModel, weeklyResultModel, menuModel().weekly).
// Summaries are made by hand from the plan row (weekPlan), like the simulation will write them (summary.weekly, the
// week's seed, summary.mutators); the simulation side is tests/weekly-sim.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/config.js';
import { PROFILE_VERSION, defaultProfile, normalizeProfile } from '../src/meta/profile.js';
import {
  recordWeekly,
  weeklyBest,
  weeklyBoard,
  weeklyClockOk,
  weeklyInfo,
  weeklyPay,
  weeklyStatus,
  weeklyTierOf,
  weeklyWeekOf,
} from '../src/meta/weekly.js';
import { weekPlan, weekSeed } from '../src/meta/weekplan.js';
import { applyAdDouble, applyRunResult } from '../src/meta/progression.js';
import { achievementValue, checkAchievements, isAchievementUnlocked } from '../src/meta/achievements.js';
import { runRelicOf } from '../src/meta/relics.js';
import { menuModel, weeklyModel, weeklyResultModel } from '../src/meta/views.js';

const DAY = 86400000;
const W1 = '2026-12-07'; // row 1 of the plan
const NOW = Date.UTC(2026, 11, 8, 12); // Tuesday of W1
const clone = (v) => JSON.parse(JSON.stringify(v));
const load = (doc, now = NOW) => normalizeProfile(clone(doc), { now });
const fresh = (now = NOW) => load(defaultProfile(now - 1000), now);
const weekAt = (week) => Date.parse(week + 'T12:00:00Z') + DAY; // Tuesday noon of that week
const nextWeek = (week, n = 1) => new Date(Date.parse(week + 'T00:00:00Z') + n * 7 * DAY).toISOString().slice(0, 10);
const TIERS = CONFIG.weekly.tiers;
const tierSum = (n, k = 'credits') => TIERS.slice(0, n).reduce((a, x) => a + x[k], 0);

let seq = 0;
/** A finished weekly run of `week` as the simulation reports it (the plan row's runner, zone and mutators). */
function run(week, over = {}) {
  const plan = weekPlan(week);
  return {
    runId: 'w' + ++seq,
    outcome: 'dead',
    retention: 0.35,
    credits: 100,
    creditsKept: 35,
    time: 100,
    kills: 300,
    level: 10,
    zoneIndex: plan ? plan.zoneIndex : 0,
    characterId: plan ? plan.characterId : 'vex',
    heat: 0,
    daily: false,
    seed: weekSeed(week),
    weekly: week,
    mutators: plan ? plan.mutators.slice() : ['single'],
    bossKilled: false,
    zoneCleared: false,
    portalsOpened: 0,
    abandoned: false,
    miniBossKills: 0,
    ...over,
  };
}
const tier3 = (week, over = {}) => run(week, { time: 500, bossKilled: true, zoneCleared: true, ...over });

/** Small seeded generator for the random sequences (tests only – the game never uses Math.random either). */
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

test('weekly 2.2 C: weeklyTierOf – the edges of each tier; a given-up run counts like a death', () => {
  const G = CONFIG.weekly.goals;
  assert.deepEqual(G, { minTime: 60, surviveTime: 240, extractPortal: 3 });
  const tier = (over) => weeklyTierOf(run(W1, over));
  assert.equal(tier({ time: 59.9 }), 0, '59,9 s');
  assert.equal(tier({ time: 60 }), 1, '60 s');
  assert.equal(tier({ time: 239.9 }), 1, '239,9 s');
  assert.equal(tier({ time: 240 }), 2, '240 s');
  assert.equal(tier({ time: 150, outcome: 'extracted', portalsOpened: 2 }), 1, 'extracted at portal 2');
  assert.equal(tier({ time: 150, outcome: 'extracted', portalsOpened: 3 }), 2, 'extracted at portal 3');
  assert.equal(tier({ time: 150, outcome: 'dead', portalsOpened: 3 }), 1, 'three portals seen, then died: no extraction');
  assert.equal(tier({ time: 30, outcome: 'extracted', portalsOpened: 3 }), 2, 'the portal counts on its own');
  assert.equal(tier({ time: 500, outcome: 'dead', bossKilled: true, zoneCleared: true }), 3, 'boss beaten, died after it');
  assert.equal(tier({ time: 500, outcome: 'extracted', zoneCleared: true }), 3);
  assert.equal(tier({ time: 70, abandoned: true }), 1, 'given up after 70 s: like a death after 70 s');
  assert.equal(tier({ time: 30, abandoned: true }), 0);
  assert.equal(tier({ time: 245, abandoned: true }), 2);
  assert.equal(tier({ time: 500, abandoned: true, bossKilled: true }), 3, 'given up after the boss: the boss fell');
  assert.equal(tier({ time: Infinity }), 0, 'a broken time counts nothing');
  assert.equal(tier({ time: -300 }), 0);
  assert.equal(weeklyTierOf(null), 0);
});

test('weekly 2.2 C: weeklyWeekOf reads the run, never the clock; weeklyInfo follows the plan', () => {
  assert.equal(weeklyWeekOf(run(W1)), W1);
  assert.equal(weeklyWeekOf(run(W1, { seed: weekSeed(nextWeek(W1)) })), null, 'the seed of another week');
  assert.equal(weeklyWeekOf(run(W1, { seed: 'daily-2026-12-08' })), null);
  assert.equal(weeklyWeekOf(run(W1, { daily: true })), null, 'the daily wins: a run is never both');
  assert.equal(weeklyWeekOf(run('2026-12-08', { seed: 'weekly-2026-12-08' })), null, 'a Tuesday is no week');
  assert.equal(weeklyWeekOf({ seed: weekSeed(W1) }), null, 'no week field: a normal run');
  assert.equal(weeklyWeekOf(null), null);

  const monday = Date.parse(W1 + 'T00:00:00Z');
  assert.equal(weeklyInfo(monday - 1), null, 'Sunday 23:59:59.999 before row 1: no week');
  const info = weeklyInfo(monday);
  const plan = weekPlan(W1);
  assert.deepEqual(Object.keys(info), ['week', 'seed', 'characterId', 'zoneIndex', 'mutators', 'endsInMs', 'title', 'minVersion']);
  assert.deepEqual([info.week, info.seed, info.characterId, info.zoneIndex, info.minVersion], [W1, plan.seed, plan.characterId, plan.zoneIndex, plan.minVersion]);
  assert.equal(info.title, 'WOCHE 07.12.');
  assert.equal(info.endsInMs, 7 * DAY);
  assert.equal(weeklyInfo(NOW).endsInMs, 5.5 * DAY);
  assert.deepEqual(info.mutators.map((m) => m.id), plan.mutators);
  for (const m of info.mutators) {
    const def = CONFIG.weekly.mutators[m.id];
    assert.deepEqual(m, { id: m.id, name: def.name, desc: def.desc, icon: def.icon, color: def.color });
  }
  assert.equal(weeklyInfo(monday + 7 * DAY - 1).week, W1, 'Sunday 23:59:59.999 still belongs to it');
  assert.equal(weeklyInfo(monday + 7 * DAY).week, nextWeek(W1));
  for (const bad of [NaN, -1, 'x', null, undefined]) assert.equal(weeklyInfo(bad), null, String(bad));
});

test('weekly 2.2 C: weeklyPay (F1) – never above 1, below 1 for a week in a zone the player has not opened', () => {
  const p = fresh();
  const mul = CONFIG.zones.map((z) => z.creditMul);
  assert.deepEqual(mul, [1, 1.15, 1.3, 1.5]);
  assert.equal(p.zonesUnlocked, 1);
  assert.equal(weeklyPay(p, 0), 1);
  assert.ok(weeklyPay(p, 3) < 1, 'only zone 1 open, a zone-4 week');
  assert.equal(weeklyPay(p, 3), 1 / 1.5);
  assert.equal(weeklyPay(p, 1), 1 / 1.15);
  p.zonesUnlocked = 2;
  assert.equal(weeklyPay(p, 3), 1.15 / 1.5);
  assert.equal(weeklyPay(p, 1), 1);
  assert.equal(weeklyPay(p, 0), 1, 'a week in an easier zone pays its own credits, never more');
  p.zonesUnlocked = 4;
  for (let z = 0; z < 4; z++) assert.equal(weeklyPay(p, z), 1);
  assert.equal(weeklyPay(null, 3), 1 / 1.5, 'no profile: zone 1 open');
  assert.equal(weeklyPay(fresh(), 99), 1 / 1.5, 'an index out of range counts as the last zone');
  assert.equal(weeklyPay(fresh(), 'x'), 1);
});

test('weekly 2.2 C: weeklyClockOk (F3) – the week boundary is Monday 00:00 UTC, with the daily\'s slack', () => {
  const monday = Date.parse('2026-12-14T00:00:00Z');
  const slack = CONFIG.daily.clockSlackMs;
  assert.equal(weeklyClockOk(NOW, NOW + 3 * DAY), true, 'the same week');
  assert.equal(weeklyClockOk(monday - 1, monday + 60000), true, 'a minute across the boundary');
  assert.equal(weeklyClockOk(monday - slack, monday + 1), false, 'beyond the slack and another week');
  assert.equal(weeklyClockOk(monday + 7 * DAY, NOW), false, 'the device a week ahead');
  assert.equal(weeklyClockOk(NOW - 7 * DAY, NOW), false, 'the device a week behind');
  for (const bad of [NaN, 0, -5, 'x', null, undefined]) {
    assert.equal(weeklyClockOk(bad, NOW), false, String(bad));
    assert.equal(weeklyClockOk(NOW, bad), false, String(bad));
  }
});

test('weekly 2.2 C: tier 3 in the first run pays 500 credits and 500 pass XP once – every further run 0', () => {
  const p = fresh();
  const credits = p.credits;
  const xp = p.pass.xp;
  const r = recordWeekly(p, tier3(W1), NOW);
  assert.deepEqual(Object.keys(r), ['week', 'score', 'best', 'prevBest', 'isBest', 'rank', 'board', 'tierBefore', 'tier', 'paid', 'reward']);
  assert.deepEqual([r.week, r.tierBefore, r.tier], [W1, 0, 3]);
  assert.deepEqual(r.paid, TIERS.map((x, i) => ({ tier: i + 1, credits: x.credits, passXp: x.passXp })));
  assert.deepEqual(r.reward, { credits: 500, passXp: 500 });
  assert.equal(p.credits - credits, 500);
  assert.equal(p.pass.xp - xp, 500);
  assert.deepEqual(p.weekly.tierWeeks, [1, 1, 1]);
  assert.equal(p.weekly.lastRewardWeek, W1);
  assert.equal(p.weekly.weeks[W1].tier, 3);
  for (let i = 0; i < 5; i++) {
    const c = p.credits;
    const again = recordWeekly(p, tier3(W1), NOW + i * 1000);
    assert.deepEqual([again.tierBefore, again.tier, again.paid, again.reward], [3, 3, [], null]);
    assert.equal(p.credits, c, 'nothing more this week');
  }
  assert.deepEqual(p.weekly.tierWeeks, [1, 1, 1]);
  assert.equal(p.weekly.weeks[W1].runs, 6);
  // fixed amounts: never × the zone factor of the daily (shop.zoneReward), whatever the player has opened
  const all = fresh();
  all.zonesUnlocked = CONFIG.zones.length;
  const c0 = all.credits;
  assert.deepEqual(recordWeekly(all, tier3(W1), NOW).reward, { credits: 500, passXp: 500 });
  assert.equal(all.credits - c0, 500);
});

test('weekly 2.2 C: a week that falls out of the kept history pays nothing (its paid tier would be forgotten)', () => {
  // eight newer weeks with a short attempt each (nothing paid, lastRewardWeek stays null), then a run of the oldest
  const p = fresh();
  let week = nextWeek(W1);
  for (let i = 0; i < CONFIG.weekly.historyWeeks; i++) {
    assert.equal(recordWeekly(p, run(week, { time: 10 }), weekAt(week)).reward, null);
    week = nextWeek(week);
  }
  assert.equal(p.weekly.lastRewardWeek, null);
  const c = p.credits;
  for (let i = 0; i < 3; i++) {
    const r = recordWeekly(p, tier3(W1), weekAt(week) + i);
    assert.deepEqual([r.week, r.reward, r.paid], [W1, null, []], `attempt ${i}`);
  }
  assert.equal(p.credits, c, 'never paid, however often');
  assert.equal(p.weekly.weeks[W1], undefined, 'and not kept');
  assert.deepEqual(p.weekly.tierWeeks, [0, 0, 0]);
});

test('weekly 2.2 C: tier 1 first, then tier 3 – 100, then 400; a lower tier later pays nothing', () => {
  const p = fresh();
  const a = recordWeekly(p, run(W1, { time: 80 }), NOW);
  assert.deepEqual([a.tierBefore, a.tier, a.reward], [0, 1, { credits: 100, passXp: 100 }]);
  const b = recordWeekly(p, run(W1, { time: 70 }), NOW + 1);
  assert.deepEqual([b.tier, b.reward], [1, null], 'tier 1 again: nothing');
  const c = recordWeekly(p, tier3(W1), NOW + 2);
  assert.deepEqual([c.tierBefore, c.tier], [1, 3]);
  assert.deepEqual(c.paid.map((x) => x.tier), [2, 3]);
  assert.deepEqual(c.reward, { credits: 400, passXp: 400 });
  const d = recordWeekly(p, run(W1, { time: 250 }), NOW + 3);
  assert.deepEqual([d.tierBefore, d.tier, d.reward], [3, 3, null]);
  assert.deepEqual(p.weekly.tierWeeks, [1, 1, 1], 'each tier counts this week once');
});

test('weekly 2.2 C: random sequences never pay more than 500 credits a week – exactly the tiers reached', () => {
  const rand = rng(20261208);
  const variants = [
    { time: 20 }, { time: 59.9 }, { time: 60 }, { time: 200 }, { time: 239.9 }, { time: 240 },
    { time: 150, outcome: 'extracted', portalsOpened: 2 }, { time: 150, outcome: 'extracted', portalsOpened: 3 },
    { time: 520, bossKilled: true, zoneCleared: true }, { time: 520, bossKilled: true, abandoned: true }, { time: 90, abandoned: true },
  ];
  for (let k = 0; k < 150; k++) {
    const p = fresh();
    const start = p.credits;
    const weeks = [W1, nextWeek(W1), nextWeek(W1, 2)];
    const best = { [weeks[0]]: 0, [weeks[1]]: 0, [weeks[2]]: 0 };
    const paidIn = { [weeks[0]]: 0, [weeks[1]]: 0, [weeks[2]]: 0 };
    let wi = 0;
    const n = 1 + Math.floor(rand() * 12);
    for (let i = 0; i < n; i++) {
      if (rand() < 0.25 && wi < weeks.length - 1) wi++; // time only moves forward here
      const week = weeks[wi];
      const s = run(week, variants[Math.floor(rand() * variants.length)]);
      const r = recordWeekly(p, s, weekAt(week) + i);
      best[week] = Math.max(best[week], weeklyTierOf(s));
      paidIn[week] += r.reward ? r.reward.credits : 0;
      assert.ok(paidIn[week] <= 500, `sequence ${k}: ${paidIn[week]} credits in ${week}`);
    }
    for (const w of weeks) assert.equal(paidIn[w], tierSum(best[w]), `sequence ${k}, ${w}: exactly the tiers reached`);
    assert.equal(p.credits - start, weeks.reduce((a, w) => a + paidIn[w], 0));
    // tiers build on each other (normWeekly keeps that rule)
    const tw = p.weekly.tierWeeks;
    assert.ok(tw[0] >= tw[1] && tw[1] >= tw[2], JSON.stringify(tw));
  }
});

test('weekly 2.2 C: a clock turned back, a week without a plan row, a booked run id and a foreign run pay 0', () => {
  // clock turned back: week 2 paid, then a run of week 1 (an older seed)
  const p = fresh();
  const w2 = nextWeek(W1);
  assert.deepEqual(recordWeekly(p, run(w2, { time: 80 }), weekAt(w2)).reward, { credits: 100, passXp: 100 });
  const c = p.credits;
  const back = recordWeekly(p, tier3(W1), NOW);
  assert.deepEqual([back.week, back.paid, back.reward, back.tier], [W1, [], null, 0]);
  assert.equal(p.credits, c);
  assert.equal(p.weekly.lastRewardWeek, w2, 'the newer week stays the last paid one');
  assert.equal(weeklyBoard(p, W1).length, 1, 'the attempt still joins its board');
  assert.deepEqual(p.weekly.tierWeeks, [1, 0, 0]);

  // a week without a plan row (before row 1): board yes, tiers no
  const q = fresh();
  const old = '2026-11-30';
  assert.equal(weekPlan(old), null);
  const none = recordWeekly(q, tier3(old, { characterId: 'vex', zoneIndex: 0, mutators: ['single'] }), weekAt(old));
  assert.deepEqual([none.week, none.reward, none.paid], [old, null, []]);
  assert.deepEqual(q.weekly.tierWeeks, [0, 0, 0]);
  assert.equal(q.weekly.lastRewardWeek, null);

  // an already booked run id: nothing changes at all
  const r = fresh();
  const s = tier3(W1);
  r.recentRunIds = [s.runId];
  const before = clone(r);
  const dup = recordWeekly(r, s, NOW);
  assert.deepEqual([dup.reward, dup.paid], [null, []]);
  assert.deepEqual(r, before);
  r.recentRunIds = [];
  r.lastRunId = s.runId;
  const before2 = clone(r);
  recordWeekly(r, s, NOW);
  assert.deepEqual(r, before2, 'lastRunId too');
  // and through applyRunResult: the second call is a duplicate
  const u = fresh();
  const one = tier3(W1);
  assert.deepEqual(applyRunResult(u, one, { now: NOW }).weekly.reward, { credits: 500, passXp: 500 });
  const twice = applyRunResult(u, one, { now: NOW + 5 });
  assert.equal(twice.duplicate, true);
  assert.equal(twice.weekly, null);
  assert.deepEqual(u.weekly.tierWeeks, [1, 1, 1]);

  // a run that is not the week's row (another runner, zone, mutator set or heat): board yes, tiers no
  const plan = weekPlan(W1);
  const other = Object.keys(CONFIG.characters).find((id) => id !== plan.characterId);
  for (const over of [{ characterId: other }, { zoneIndex: plan.zoneIndex + 1 }, { mutators: ['elite'] }, { mutators: [] }, { mutators: undefined }, { heat: 2 }]) {
    const v = fresh();
    const res = recordWeekly(v, tier3(W1, over), NOW);
    assert.equal(res.reward, null, JSON.stringify(over));
    assert.equal(v.weekly.weeks[W1].runs, 1);
  }
  // not a weekly run at all
  const n = fresh();
  const plain = recordWeekly(n, tier3(W1, { weekly: undefined }), NOW);
  assert.deepEqual([plain.week, plain.reward], [null, null]);
  assert.deepEqual(n.weekly, fresh().weekly, 'a normal run writes nothing');
  assert.equal(recordWeekly(null, tier3(W1), NOW).reward, null);
});

test('weekly 2.2 C: the next week pays again; the board keeps the best attempts like the daily', () => {
  const p = fresh();
  const w2 = nextWeek(W1);
  assert.deepEqual(recordWeekly(p, tier3(W1), NOW).reward, { credits: 500, passXp: 500 });
  assert.deepEqual(recordWeekly(p, tier3(w2), weekAt(w2)).reward, { credits: 500, passXp: 500 });
  assert.deepEqual(p.weekly.tierWeeks, [2, 2, 2]);
  assert.equal(p.weekly.lastRewardWeek, w2);
  // the board: score ↓, rank, best, prevBest, weekly.boardSize kept, runs counts every attempt
  const q = fresh();
  const scores = [];
  for (let i = 0; i < CONFIG.weekly.boardSize + 4; i++) {
    const r = recordWeekly(q, run(W1, { kills: 100 + i * 7 * (i % 2 ? -1 : 1) + 1000, time: 61 }), NOW + i);
    // the place among the kept attempts (equal scores: the earlier one first), boardSize + 1 when it did not make it
    const kept = [...scores].sort((a, b) => b - a).slice(0, CONFIG.weekly.boardSize);
    assert.equal(r.rank, kept.filter((x) => x >= r.score).length + 1, `attempt ${i}`);
    scores.push(r.score);
    assert.equal(r.prevBest, i === 0 ? 0 : Math.max(...scores.slice(0, -1)));
    assert.equal(r.best, Math.max(...scores));
    assert.equal(r.isBest, r.score > r.prevBest);
  }
  assert.equal(weeklyBoard(q, W1).length, CONFIG.weekly.boardSize);
  assert.equal(q.weekly.weeks[W1].runs, CONFIG.weekly.boardSize + 4);
  assert.equal(weeklyBest(q, W1), Math.max(...scores));
  assert.deepEqual(weeklyStatus(q, NOW), { week: W1, played: true, runs: CONFIG.weekly.boardSize + 4, tier: 1, best: Math.max(...scores) });
  assert.equal(weeklyStatus(q, Date.parse('2026-12-06T12:00:00Z')), null, 'before row 1');
  assert.deepEqual(weeklyStatus(q, weekAt(nextWeek(W1))), { week: nextWeek(W1), played: false, runs: 0, tier: 0, best: 0 });
});

test('weekly 2.2 C: applyRunResult – heat stays, no heat notes, no first-death explanation, no daily run', () => {
  for (const outcome of ['dead', 'extracted']) {
    const p = fresh();
    p.heat = 3;
    p.bestHeat = 3;
    const r = applyRunResult(p, tier3(W1, { outcome }), { now: NOW, hints: true });
    assert.equal(r.heatAfter, 3, outcome);
    assert.equal(p.heat, 3, outcome);
    assert.equal(r.heatCap, null);
    assert.ok(!r.notes.some((n) => n.icon === 'heat' || n.kind === 'explain'), JSON.stringify(r.notes));
    assert.notEqual(isObjHints(p) && p.hints.death, true, 'the one-time death explanation waits for a normal run');
    assert.equal(p.stats.dailyRuns, 0);
    assert.equal(p.stats.runs, 1);
    assert.equal(r.daily, null);
    assert.deepEqual(r.weekly.reward, { credits: 500, passXp: 500 });
    assert.equal(r.relic, null);
  }
  // a weekly run before the boss: heat stays too (a normal run would lose one on death)
  const q = fresh();
  q.heat = 2;
  assert.equal(applyRunResult(q, run(W1), { now: NOW }).heatAfter, 2);
  // the same run without the week field is a normal run: heat moves, the explanation comes
  const n = fresh();
  n.heat = 2;
  const nr = applyRunResult(n, run(W1, { weekly: undefined }), { now: NOW, hints: true });
  assert.equal(nr.heatAfter, 1);
  assert.equal(nr.weekly, null);
  assert.ok(nr.notes.some((x) => x.kind === 'explain'));
  // the daily flag wins over a week field
  const d = fresh();
  d.heat = 2;
  const dr = applyRunResult(d, run(W1, { daily: true, seed: 'daily-2026-12-08' }), { now: NOW });
  assert.equal(dr.weekly, null);
  assert.notEqual(dr.daily, null);
  assert.equal(d.stats.dailyRuns, 1);
});

function isObjHints(p) {
  return p.hints !== null && typeof p.hints === 'object';
}

test('weekly 2.2 C: the tier reward is bonus credits – CREDITS VERDOPPELN and the booster act on the run credits only', () => {
  const p = fresh();
  const r = applyRunResult(p, tier3(W1, { creditsKept: 120, credits: 120, outcome: 'extracted', retention: 1 }), { now: NOW });
  assert.equal(r.credits, 120, 'the run credits');
  assert.ok(r.bonusCredits >= 500, 'the tiers are in bonusCredits');
  assert.equal(r.balance, r.balanceBefore + r.credits + r.boostCredits + r.bonusCredits);
  assert.deepEqual(r.adDouble, { available: true, credits: 120, done: false });
  const before = p.credits;
  const d = applyAdDouble(p, r);
  assert.equal(d.ok, true);
  assert.equal(d.credits, 120, 'exactly reward.credits');
  assert.equal(p.credits - before, 120);
  assert.equal(applyAdDouble(p, r).ok, false, 'once');

  // the booster: the same run with and without it differs by the boost on the run credits alone
  const s = tier3(W1, { creditsKept: 120, credits: 120, outcome: 'extracted', retention: 1, runId: 'boost-a' });
  const a = fresh();
  const b = fresh();
  b.boostUntil = NOW + 3 * DAY;
  const ra = applyRunResult(a, clone(s), { now: NOW });
  const rb = applyRunResult(b, clone(s), { now: NOW });
  assert.equal(ra.boostCredits, 0);
  assert.equal(rb.boostCredits, Math.floor(120 * (CONFIG.boost.multiplier - 1)));
  assert.ok(rb.boostCredits > 0);
  assert.equal(b.credits - a.credits, rb.boostCredits, 'the tier reward is not boosted');
  assert.deepEqual(rb.weekly.reward, { credits: 500, passXp: 500 });
});

test('weekly 2.2 C: zones unlock as in the daily – only from a zone the player had opened', () => {
  // a week in zone 1 (index 0): the boss opens zone 2
  const p = fresh();
  const r = applyRunResult(p, tier3(W1), { now: NOW });
  assert.equal(weekPlan(W1).zoneIndex, 0);
  assert.equal(r.zoneUnlocked, 1);
  assert.equal(p.zonesUnlocked, 2);
  assert.equal(p.zoneBest[0].cleared, true);
  // a week in a zone the player has not opened: the boss there skips nothing (like a daily run there)
  const later = CONFIG.weekly.rotations.map((x) => x.week).find((w) => weekPlan(w).zoneIndex >= 1);
  const zi = weekPlan(later).zoneIndex;
  const q = fresh(weekAt(later));
  const rq = applyRunResult(q, tier3(later), { now: weekAt(later) });
  assert.equal(rq.zoneUnlocked, null);
  assert.equal(q.zonesUnlocked, 1);
  assert.equal(q.zoneBest[zi].cleared, false);
  assert.deepEqual(rq.weekly.reward, { credits: 500, passXp: 500 }, 'its tiers still pay');
  // the daily does the same with the same run (the rule is shared, not a copy)
  const d = fresh(weekAt(later));
  const rd = applyRunResult(d, tier3(later, { daily: true, weekly: undefined, seed: 'daily-' + later }), { now: weekAt(later) });
  assert.deepEqual([rd.zoneUnlocked, d.zonesUnlocked, d.zoneBest[zi].cleared], [rq.zoneUnlocked, q.zonesUnlocked, q.zoneBest[zi].cleared]);
});

test('weekly 2.2 C: „Wochenheld“ comes after tier 3 in four weeks (not after three) and brings the skin, no credits', () => {
  const ach = CONFIG.achievements.find((a) => a.id === 'weekly4');
  assert.deepEqual([ach.stat, ach.n, ach.reward], ['weeklyTier3', 4, { skin: 'beacon' }]);
  const p = fresh();
  let week = W1;
  for (let i = 1; i <= 4; i++) {
    const r = applyRunResult(p, tier3(week), { now: weekAt(week) });
    assert.equal(achievementValue(p, 'weeklyTier3'), i);
    const got = r.achievements.find((a) => a.id === 'weekly4');
    if (i < 4) {
      assert.equal(got, undefined, `after ${i} weeks`);
      assert.equal(isAchievementUnlocked(p, 'weekly4'), false);
      // a second tier-3 run in the same week does not count twice
      applyRunResult(p, tier3(week), { now: weekAt(week) + 1 });
      assert.equal(achievementValue(p, 'weeklyTier3'), i);
    } else {
      assert.ok(got, 'after four weeks');
      assert.deepEqual(got.reward, { skin: 'beacon' });
    }
    week = nextWeek(week);
  }
  assert.ok(p.cosmetics.owned.includes('beacon'));
  // the achievement alone pays no credits
  const q = fresh();
  q.weekly.tierWeeks = [4, 4, 4];
  const c = q.credits;
  const got = checkAchievements(q, NOW);
  assert.deepEqual(got.map((a) => a.id), ['weekly4']);
  assert.equal(q.credits, c);
  assert.ok(q.cosmetics.owned.includes('beacon'));
  const r = fresh();
  r.weekly.tierWeeks = [3, 3, 3];
  assert.ok(!checkAchievements(r, NOW).some((a) => a.id === 'weekly4'));
  assert.equal(achievementValue({ weekly: { tierWeeks: 'x' } }, 'weeklyTier3'), 0);
  assert.equal(achievementValue({}, 'weeklyTier3'), 0);
});

test('weekly 2.2 C: runRelicOf is null for a weekly run, even with a relic field', () => {
  assert.equal(runRelicOf(run(W1, { relic: 'glass' })), null);
  assert.equal(runRelicOf({ relic: 'glass', weekly: 'junk' }), null);
  assert.equal(runRelicOf({ relic: 'glass' }), 'glass', 'a relic run without a week');
  const p = fresh();
  const r = applyRunResult(p, tier3(W1, { relic: 'glass', outcome: 'extracted' }), { now: NOW });
  assert.equal(r.relic, null);
  assert.deepEqual(p.relics.wins, {});
});

test('weekly 2.2 C: normalizeProfile after recordWeekly changes nothing (history, full boards, every tier)', () => {
  const p = fresh();
  const rand = rng(7);
  let week = W1;
  for (let w = 0; w < CONFIG.weekly.historyWeeks + 3; w++) {
    for (let i = 0; i < 4 + Math.floor(rand() * 10); i++) {
      const over = rand() < 0.2 ? { time: 520, bossKilled: true } : { time: Math.floor(rand() * 400), kills: Math.floor(rand() * 900) };
      applyRunResult(p, run(week, over), { now: weekAt(week) + i * 1000 });
      const now = weekAt(week) + i * 1000;
      assert.deepEqual(load(p, now).weekly, p.weekly, `week ${week}, run ${i}`);
    }
    week = nextWeek(week);
  }
  assert.equal(Object.keys(p.weekly.weeks).length, CONFIG.weekly.historyWeeks);
  const keys = Object.keys(p.weekly.weeks);
  assert.deepEqual(keys, [...keys].sort().reverse(), 'newest first');
  const now = weekAt(nextWeek(week, -1)) + 1e6;
  assert.deepEqual(load(p, now), load(load(p, now), now), 'stable');
  assert.deepEqual(load(p, now).weekly, p.weekly);
});

test('weekly 2.2 C: a save from a newer build (version 6) keeps achievement, skin and tiers – and pays nothing twice', () => {
  const w2 = nextWeek(W1);
  const doc = defaultProfile(NOW - 5000);
  doc.version = PROFILE_VERSION + 1;
  doc.achievements.weekly4 = NOW - 100;
  doc.cosmetics.owned = ['default', 'beacon'];
  doc.cosmetics.selected = 'beacon';
  doc.weekly = {
    lastRewardWeek: W1,
    tierWeeks: [6, 6, 5, 2],
    weeks: { [W1]: { tier: 4, best: 900, runs: 2, board: [], mutatorsSeen: ['single'] } },
    streak: 3,
  };
  const p = load(doc);
  assert.equal(p.version, PROFILE_VERSION + 1);
  assert.equal(isAchievementUnlocked(p, 'weekly4'), true);
  assert.ok(p.cosmetics.owned.includes('beacon'));
  assert.equal(p.cosmetics.selected, 'beacon');
  assert.deepEqual(p.weekly.tierWeeks, [6, 6, 5, 2]);
  assert.equal(p.weekly.weeks[W1].tier, 4);
  // a tier-3 run in that week: the newer build paid more already – nothing, and nothing is cut
  const c = p.credits;
  const r = recordWeekly(p, tier3(W1), NOW);
  assert.deepEqual([r.tierBefore, r.tier, r.reward], [3, 3, null]);
  assert.equal(p.credits, c);
  assert.equal(p.weekly.weeks[W1].tier, 4, 'the paid tier 4 stays paid');
  assert.deepEqual(p.weekly.weeks[W1].mutatorsSeen, ['single'], 'a newer field of the week stays');
  assert.equal(p.weekly.streak, 3);
  assert.deepEqual(p.weekly.tierWeeks, [6, 6, 5, 2]);
  // the next week pays this build's tiers; the counter of the fourth tier stays as it was
  const r2 = recordWeekly(p, tier3(w2), weekAt(w2));
  assert.deepEqual(r2.reward, { credits: 500, passXp: 500 });
  assert.deepEqual(p.weekly.tierWeeks, [7, 7, 6, 2]);
  const again = load(p, weekAt(w2));
  assert.deepEqual(again.weekly, p.weekly, 'and it survives the next load');
  assert.equal(isAchievementUnlocked(again, 'weekly4'), true);
  assert.ok(again.cosmetics.owned.includes('beacon'));
});

test('weekly 2.2 C: view models – menuModel().weekly, weeklyModel, weeklyResultModel', () => {
  const p = fresh();
  assert.deepEqual(menuModel(p, NOW).weekly, { played: false, tier: 0 });
  assert.equal(menuModel(p, Date.parse('2026-12-01T12:00:00Z')).weekly, null, 'before row 1');
  assert.equal(weeklyModel(p, Date.parse('2026-12-01T12:00:00Z')), null);
  const m0 = weeklyModel(p, NOW);
  assert.deepEqual(Object.keys(m0), ['week', 'title', 'endsInMs', 'endsInText', 'character', 'zone', 'mutators', 'tiers', 'board', 'best', 'bestText', 'played', 'runs', 'tier', 'rulesText']);
  const plan = weekPlan(W1);
  assert.equal(m0.week, W1);
  assert.equal(m0.character.id, plan.characterId);
  assert.equal(m0.zone.index, plan.zoneIndex);
  assert.deepEqual(m0.mutators.map((x) => x.id), plan.mutators);
  assert.deepEqual(m0.tiers.map((x) => [x.tier, x.credits, x.passXp, x.done]), [[1, 100, 100, false], [2, 150, 150, false], [3, 250, 250, false]]);
  assert.deepEqual(m0.tiers.map((x) => x.goalText), ['Ein Run von mindestens 1:00', 'Überlebe 4:00 oder extrahiere ab Portal 3', 'Besiege ' + CONFIG.bosses[CONFIG.zones[plan.zoneIndex].boss].name]);
  assert.equal(m0.tiers[0].rewardText, '100 Credits + 100 Pass-XP');
  assert.equal(m0.rulesText, 'Heat 0 · ohne Shop-Boni · beliebig viele Versuche');
  assert.deepEqual([m0.played, m0.runs, m0.tier, m0.best, m0.board], [false, 0, 0, 0, []]);

  const before = clone(p);
  weeklyModel(p, NOW);
  menuModel(p, NOW);
  assert.deepEqual(p, before, 'views never mutate the profile');

  const r1 = applyRunResult(p, run(W1, { time: 90 }), { now: NOW });
  const res1 = weeklyResultModel(r1.weekly);
  assert.deepEqual(res1.tiers.map((x) => [x.done, x.paidNow, x.earlier]), [[true, true, false], [false, false, false], [false, false, false]]);
  assert.equal(res1.tiers[0].statusText, '+100 Credits + 100 Pass-XP');
  assert.equal(res1.tiers[1].statusText, '–');
  assert.deepEqual(res1.reward, { credits: 100, passXp: 100, text: '100 Credits + 100 Pass-XP' });
  const r2 = applyRunResult(p, tier3(W1), { now: NOW + 10 });
  const res2 = weeklyResultModel(r2.weekly);
  assert.deepEqual([res2.tierBefore, res2.tier], [1, 3]);
  assert.deepEqual(res2.tiers.map((x) => [x.done, x.paidNow, x.earlier]), [[true, false, true], [true, true, false], [true, true, false]]);
  assert.equal(res2.tiers[0].statusText, 'schon erhalten');
  assert.deepEqual(res2.reward, { credits: 400, passXp: 400, text: '400 Credits + 400 Pass-XP' });
  const r3 = applyRunResult(p, tier3(W1), { now: NOW + 20 });
  const res3 = weeklyResultModel(r3.weekly);
  assert.equal(res3.reward, null);
  assert.ok(res3.tiers.every((x) => x.statusText === 'schon erhalten'));
  assert.equal(weeklyResultModel(null), null);
  assert.equal(weeklyResultModel({}), null);

  const m = weeklyModel(p, NOW);
  assert.deepEqual([m.played, m.runs, m.tier], [true, 3, 3]);
  assert.ok(m.tiers.every((x) => x.done));
  assert.equal(m.board.length, 3);
  assert.equal(m.best, m.board[0].score);
  assert.deepEqual(menuModel(p, NOW).weekly, { played: true, tier: 3 });
  // a borrowed runner and zone are named in the rules line
  const later = CONFIG.weekly.rotations.find((x) => x.zoneIndex >= 1 && x.characterId !== 'vex');
  const ml = weeklyModel(fresh(weekAt(later.week)), weekAt(later.week));
  assert.deepEqual([ml.character.borrowed, ml.zone.borrowed], [true, true]);
  assert.equal(ml.rulesText, 'Heat 0 · ohne Shop-Boni · beliebig viele Versuche · geliehener Runner · geliehene Zone');
});
