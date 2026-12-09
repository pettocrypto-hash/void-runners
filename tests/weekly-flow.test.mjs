// 2.2 C (lead's integration check, 09.12.2026): the simulation and the meta side of the weekly challenge together.
// Groups G (game/world.js: createWorld({ weekly }), the summary) and M (meta/weekly.js recordWeekly through
// progression.applyRunResult) were built at the same time against the plan's interface; M tested with hand-made
// summaries only. recordWeekly pays a tier only when the summary matches its week's plan row (runner, zone, the
// mutators in order, heat 0) – so a single mismatch in the form the simulation writes would mean no weekly run ever
// pays. This file plays real runs (the bot, created the way main.js will create them) and books them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/config.js';
import * as G from '../src/game/index.js';
import { defaultProfile, normalizeProfile } from '../src/meta/profile.js';
import { applyRunResult } from '../src/meta/progression.js';
import { runLockedAbilities } from '../src/meta/shop.js';
import { weeklyPay, weeklyPayZone, weeklyTierOf } from '../src/meta/weekly.js';
import { weekPlan } from '../src/meta/weekplan.js';

const DT = 1 / 60;
const DAY = 86400000;
const plain = (v) => JSON.parse(JSON.stringify(v));
const tuesday = (week) => Date.parse(week + 'T12:00:00Z') + DAY;
const fresh = (now) => normalizeProfile(plain(defaultProfile(now - 1000)), { now });
const TIERS = CONFIG.weekly.tiers;
const FIRST_WEEK = CONFIG.weekly.rotations[0].week;
const tierSum = (n, k) => TIERS.slice(0, n).reduce((a, t) => a + t[k], 0);

/** The world of a weekly run as main.js starts it (startWeeklyRun → startRun with the week's plan row). */
function weeklyWorld(profile, plan, runId) {
  return G.createWorld({
    seed: plan.seed,
    runId,
    characterId: plan.characterId,
    zoneIndex: plan.zoneIndex,
    heat: 0,
    meta: null,
    lockedAbilities: runLockedAbilities(profile, true),
    weekly: { week: plan.week, mutators: plan.mutators, pay: weeklyPay(profile, plan.zoneIndex), payZone: weeklyPayZone(profile, plan.zoneIndex) },
  });
}

/** The bot plays until `seconds` or the end of the run (the recorder of tests/weekly-sim.test.mjs). */
function play(w, seconds, policy = { extractAt: 0, extractFinal: true, abilities: true }) {
  w.bot = { ...policy };
  const held = { mx: 0, my: 0, ab: 0 };
  const input = { mx: 0, my: 0, ab: 0 };
  let frame = 0;
  let guard = 0;
  while (w.time < seconds) {
    if (w.state === 'levelup') {
      assert.ok(++guard < 500, 'level-up loop');
      G.applyChoice(w, G.botChoose(w));
      continue;
    }
    if (w.state === 'portal') {
      assert.ok(++guard < 500, 'portal loop');
      G.chooseExtraction(w, G.botPortal(w));
      continue;
    }
    guard = 0;
    if (w.state !== 'playing') break;
    if (frame % 12 === 0) {
      G.botInput(w, held);
      input.mx = Math.round(held.mx * 64) / 64;
      input.my = Math.round(held.my * 64) / 64;
    }
    input.ab = held.ab || 0;
    held.ab = 0;
    frame++;
    G.stepWorld(w, DT, input);
    w.events.clear();
  }
  return w;
}

test('2.2 C flow: every row of the plan – a real run of 70 s (given up) books its week and pays tier 1 once', () => {
  const failed = [];
  for (const row of CONFIG.weekly.rotations) {
    const plan = weekPlan(row.week);
    assert.ok(plan, `${row.week}: a plan row`);
    const now = tuesday(row.week);
    const p = fresh(now);
    const w = weeklyWorld(p, plan, `flow-${row.week}`);
    w.debug.god = true; // the booking path is tested here, not the difficulty
    play(w, 70);
    G.abandonRun(w);
    const s = plain(G.getRunSummary(w));
    assert.equal(s.weekly, row.week, `${row.week}: summary.weekly`);
    assert.deepEqual(s.mutators, row.mutators, `${row.week}: summary.mutators`);
    assert.equal(s.relic, undefined, `${row.week}: no relic in a weekly summary`);
    assert.equal(weeklyTierOf(s), 1, `${row.week}: tier 1 after ${s.time} s`);
    const r = applyRunResult(p, s, { now });
    const got = r.weekly && r.weekly.paid;
    if (!got || got.length !== 1 || got[0].tier !== 1 || got[0].credits !== TIERS[0].credits) {
      failed.push(`${row.week} (${row.characterId}, zone ${row.zoneIndex + 1}, ${row.mutators.join('+')}): ${JSON.stringify(r.weekly)}`);
    }
  }
  assert.deepEqual(failed, [], 'weeks whose real run did not pay tier 1');
});

test('2.2 C flow: a real run that beats the zone boss pays all three tiers once – the next attempt pays no tier again', () => {
  const plan = weekPlan(CONFIG.weekly.rotations[0].week);
  const now = tuesday(plan.week);
  const p = fresh(now);
  const credits0 = p.credits;
  const w = weeklyWorld(p, plan, 'flow-boss-1');
  w.debug.god = true;
  play(w, 900);
  const s = plain(G.getRunSummary(w));
  assert.ok(s.bossKilled, `the zone boss is beaten (${s.outcome} at ${s.time} s)`);
  assert.equal(weeklyTierOf(s), 3);
  const r = applyRunResult(p, s, { now });
  assert.deepEqual(r.weekly.paid.map((x) => x.tier), [1, 2, 3]);
  assert.deepEqual(r.weekly.reward, { credits: tierSum(3, 'credits'), passXp: tierSum(3, 'passXp') });
  assert.ok(r.credits > 0, 'the run itself banks credits');
  // what lands on the account: the run's credits plus the bonuses – and among the bonuses the tiers exactly once,
  // without a zone factor or a multiplier (a fresh profile also gets its first achievements and a mission here)
  assert.equal(p.credits - credits0, r.credits + r.bonusCredits, 'credits booked');
  const ach = r.achievements.reduce((a, x) => a + ((x.reward && x.reward.credits) || 0), 0);
  const mis = r.missions.reduce((a, x) => a + (x.reward || 0), 0);
  assert.equal(r.bonusCredits, ach + mis + r.weekly.reward.credits, 'bonuses: achievements + missions + the tiers');
  // a second attempt the same week: on the board, but no tier is paid twice
  const w2 = weeklyWorld(p, plan, 'flow-boss-2');
  w2.debug.god = true;
  play(w2, 900);
  const s2 = plain(G.getRunSummary(w2));
  const r2 = applyRunResult(p, s2, { now: now + 3600000 });
  assert.equal(r2.weekly.reward, null, 'no tier reward the second time');
  assert.deepEqual(r2.weekly.paid, []);
});

test('2.2 C flow: with only zone 1 open a week in the plan’s highest zone starts with pay below 1 (F1)', () => {
  // 2.2 C (lead, 09.12.2026): the plan's highest zone, whichever it is – the rows were rewritten before the release so
  // that tier 3 is reachable in every week (no zone-4 week for now, DECISIONS.md)
  const top = Math.max(...CONFIG.weekly.rotations.map((r) => r.zoneIndex));
  assert.ok(top > 0, 'the plan has a week beyond zone 1');
  const row = CONFIG.weekly.rotations.find((r) => r.zoneIndex === top);
  const plan = weekPlan(row.week);
  const p = fresh(tuesday(row.week));
  const pay = weeklyPay(p, top);
  assert.ok(pay < 1, `pay ${pay}`);
  const w = weeklyWorld(p, plan, 'flow-pay');
  assert.equal(w.mods.pay, pay);
  assert.deepEqual(w.weekly, { week: row.week, mutators: row.mutators });
});

test('2.2 C QA (C1): the zone boss of a week above the highest open zone pays at most that zone’s boss – its cache and chest; with the week’s zone open it pays as in a normal run of that zone', () => {
  // what bosses.js bossKilled spawns for the zone boss (cache + chest), before rounding
  const bossLoot = (w) => {
    const cfg = CONFIG.bosses[CONFIG.zones[w.zoneIndex].boss];
    const gain = w.stats.creditGain * w.mods.credits * (w.mods.cache ?? 1) * (w.mods.bossPay ?? 1) * (w.mods.pay ?? 1);
    return cfg.credits * gain + (cfg.chest ? cfg.chestCredits * gain : 0);
  };
  const normal = (z) => G.createWorld({ seed: 'qa-c1-normal', zoneIndex: z, heat: 0 });
  const above = CONFIG.weekly.rotations.filter((r) => r.zoneIndex > 0);
  assert.ok(above.length > 0, 'the plan has weeks beyond zone 1');
  let capped = 0;
  for (const row of above) {
    const plan = weekPlan(row.week);
    // only zone 1 open: never more than the zone-1 boss of a normal run
    const p = fresh(tuesday(row.week));
    assert.equal(weeklyPayZone(p, plan.zoneIndex), 0);
    const w = weeklyWorld(p, plan, 'qa-c1-' + row.week);
    const cap = bossLoot(normal(0));
    const own = bossLoot(w);
    assert.ok(own <= cap * (1 + 1e-12), `${row.week} zone ${plan.zoneIndex + 1}: ${own} over the zone-1 boss ${cap}`);
    if (Math.abs(own - cap) < cap * 1e-12) capped++;
    // the flow and every other source keep their pay: mods.pay unchanged by the cap
    assert.equal(w.mods.pay, weeklyPay(p, plan.zoneIndex));
    // the week’s zone open: the boss pays exactly as in a normal run of that zone at heat 0
    const q = fresh(tuesday(row.week));
    q.zonesUnlocked = CONFIG.zones.length;
    const v = weeklyWorld(q, plan, 'qa-c1-open-' + row.week);
    assert.equal(v.mods.pay, 1);
    assert.equal(bossLoot(v), bossLoot(normal(plan.zoneIndex)), `${row.week}: as in a normal run of its zone`);
  }
  assert.ok(capped > 0, 'some week’s boss would pay more uncapped (QA: zone 2 108, zone 3 111 against 80) – the cap holds it');
  // no payZone (the dev tools' and the tools' worlds): no cap, as before
  const row = above[0];
  const plan = weekPlan(row.week);
  const bare = G.createWorld({ seed: plan.seed, zoneIndex: plan.zoneIndex, heat: 0, weekly: { week: plan.week, mutators: plan.mutators, pay: 0.5 } });
  assert.equal(bare.mods.bossPay, normal(plan.zoneIndex).mods.bossPay);
});

test('2.2 C QA re-check (C1, T1/T2): the zone boss killed for real – for every count of open zones and every zone of a week: at most the highest open zone’s boss, never more than uncapped, as in a normal run once the zone is open', () => {
  // what the boss really leaves (cheats.spawnBoss + killAll → bosses.js bossKilled): its cache and its chest
  const loot = (w) => {
    const pool = w.pickups;
    const before = new Set();
    for (let i = 0; i < pool.count; i++) if (pool.items[i].alive) before.add(pool.items[i]);
    assert.ok(G.cheats.spawnBoss(w, 'zone'), 'the zone boss');
    G.cheats.killAll(w);
    let sum = 0;
    for (let i = 0; i < pool.count; i++) {
      const pk = pool.items[i];
      if (!pk.alive || before.has(pk)) continue;
      if ((pk.kind === 'credit' && pk.tier > 0) || pk.kind === 'chest') sum += pk.value;
    }
    return sum;
  };
  const now = tuesday(FIRST_WEEK);
  const boss = (o) => loot(G.createWorld({ seed: 'qa-c1-kill', characterId: 'vex', ...o }));
  const seen = {};
  for (let open = 1; open <= CONFIG.zones.length; open++) {
    const p = fresh(now);
    p.zonesUnlocked = open;
    for (let zi = 0; zi < CONFIG.zones.length; zi++) {
      const wk = { week: FIRST_WEEK, mutators: ['elite'], pay: weeklyPay(p, zi) };
      const week = boss({ zoneIndex: zi, weekly: { ...wk, payZone: weeklyPayZone(p, zi) } });
      const uncapped = boss({ zoneIndex: zi, weekly: wk });
      const top = boss({ zoneIndex: Math.min(zi, open - 1), heat: 0 });
      const id = `${open} open, zone ${zi + 1}`;
      assert.ok(week > 0, id);
      assert.ok(week <= top, `${id}: ${week} over the highest open zone’s boss ${top}`);
      assert.ok(week <= uncapped, `${id}: ${week} raised above ${uncapped}`);
      if (open > zi) assert.equal(week, boss({ zoneIndex: zi, heat: 0 }), `${id}: as in a normal run of the zone`);
      seen[id] = [week, uncapped, top];
    }
  }
  // zone 2 open, a week in zone 3: capped to the zone-2 boss (QA: 128 → 124)
  const [w23, u23, t23] = seen['2 open, zone 3'];
  assert.ok(w23 < u23 && w23 === t23, `zone 2 open, zone 3: ${w23} / ${u23} / ${t23}`);
  // zone 3 open, a week in zone 4: its own value is below the zone-3 boss – the cap never raises it (QA: 140, not 144)
  const [w34, u34, t34] = seen['3 open, zone 4'];
  assert.ok(w34 === u34 && w34 < t34, `zone 3 open, zone 4: ${w34} / ${u34} / ${t34}`);
});
