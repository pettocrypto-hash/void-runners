// Global leaderboard rules (src/meta/ranking.js): names, the score formula (= the daily formula),
// boards, hard checks – and L4: honest bot runs (real simulation, the shop's real maximum with the
// Kernboost, abilities, Phönix-Protokoll and the ad revive, every runner × zone, extractions, daily
// runs) must never be flagged, while the god-mode envelope (a player that cannot die) stays under the
// limits with headroom, and the limits stop growing where no honest run is still alive. 2.0.1: the
// points have their own limit (ENVELOPE: twice the best honest bots at that time and heat), so the
// audit's forged runs (618.500, 262.700, the daily 145.700) are flagged.
// 2.1: L4's bots also wear the skin with the largest bonus (+20 % damage and HP), and every run is judged with
// the heat it really played – a zone caps it (zones[].heatMax).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Worker } from 'node:worker_threads';
import { availableParallelism } from 'node:os';
import { CONFIG } from '../src/config.js';
import { readFileSync } from 'node:fs';
import { ENVELOPE, FLAG, LIMITS, RELIC_LIMITS, WEEKLY_LIMITS, boardsFor, checkName, checkRun, checkRunV2, currentBoard, isBoard, isV2Run, normalizeName, runScore, scoreLimit, suggestName, toRun, toRunV2, weekPlan } from '../src/meta/ranking.js';
import { dailyScore } from '../src/meta/daily.js';

const T0 = Date.UTC(2026, 11, 2, 12, 0, 0);

test('names: rules, case, blocklist without false alarms, suggestions from the local name', () => {
  assert.deepEqual(checkName('NeoRunner'), { ok: true, reason: null });
  assert.equal(normalizeName('NeoRuNnEr'), normalizeName('neorunner'));
  assert.equal(checkName('ab').reason, 'short');
  assert.equal(checkName('x'.repeat(17)).reason, 'long');
  assert.equal(checkName('Neo Runner').reason, 'chars');
  assert.equal(checkName('Müller').reason, 'chars');
  for (const bad of ['Admin', 'SUPPORT', 'Void_Runners', 'N4zi_X', 'NaziKiller', 'h1tler99', 'Kurwa_', 'x_Rape_x', 'Cunt_King']) assert.equal(checkName(bad).reason, 'blocked', bad);
  for (const good of ['Scunthorpe', 'Ignazio', 'Grape', 'Torpedo', 'Principal', 'Glass_Kid', 'Moss', 'Runner_1234']) assert.ok(checkName(good).ok, good);
  // 2.0 audit: digits and capitals no longer hide a word – digit runs and case changes split a name
  // (Nazi88, SS1488, NAZIking), a 1 is read as i and as l (Hit1er), staff words pose as the operator
  // anywhere in it (VR_Admin, Admin1), a name of reserved words only too (Dev_Team1), the scene's
  // number codes count next to its words (Heil88)
  for (const bad of [
    'Nazi88', 'Nazi1488', 'SS1488', 'SS88', 'KKK88', 'Rapist1', 'Pedo123', 'Cunt69', 'Retard1', 'NAZIking', 'NAZIKing', 'xXNaziXx', 'N4zi88', 'N4Z1',
    '88Nazi', 'Hit1er', 'H1tl3r', 'SiegHeil88', 'WaffenSS', 'S_S_Kid', 'TheRapist', '1488', 'Max_14_88', 'Heil88', 'Adolf_18', 'White14', 'HH88',
    'Admin1', 'Adm1n', 'VR_Admin', 'TheAdmin', 'Moderator2', 'Support_Team', 'Dev_Team', 'Dev_Team1', 'VR_Dev', 'VR_Staff', 'Owner1', 'V0id', '_Admin_',
    'VoidRunnersDev', 'VOIDRUNNERS_TEAM', 'V01dRunner', 'Fu2ck', 'Wh0re',
  ]) assert.equal(checkName(bad).reason, 'blocked', bad);
  // ordinary names stay allowed: birth years, numbers of the scene's codes alone, reserved words
  // inside a longer name or with a number (a first name Dev, Android 18, Valentino Rossi's 46)
  for (const good of [
    'Classic88', 'Boss88', 'Lucky88', 'Anna1988', 'Leon18', 'Tom_88', 'Sniper_14', 'Agent_47', 'Siegfried88', 'Heinz88', 'Ahmed88', 'Sarah88',
    'Sascha18', 'HH_Hamburg', 'White_Tiger', 'Therapist', 'Assassin', 'Mississippi', 'Vanessa', 'Lasse', 'SSJ_Goku', 'Bass_18', 'R2D2', 'Pr0Gamer',
    'Team_Rocket', 'Void_Walker', 'VoidWalker', 'GameDevFan', 'Devin', 'Devil', 'Modest', 'Supporter', 'Admiral', 'Staffel', 'Helper',
    'Retardant', 'Pedometer', 'Rapeseed', 'Peacock', 'Juergen_Gross', 'Neon_Fox', 'Runner_77', 'Nebula_9', 'Plasma_Pia', 'Sturmjaeger',
    'Dev1988', 'Android18', 'System32', 'VR46', 'Team_1', 'Void1', 'Root66', 'Nazir', 'Nazim88', 'Ignazio_7', 'RUNNER_5357',
  ]) assert.ok(checkName(good).ok, good);
  // 2.0.1 review: a number is no word (Agent_55 is no „ss“), ss and kkk count only as letters (a phone
  // or a car model: GalaxyS5, Audi_S5), Aryan is a first name, the weak staff words are ordinary in a
  // compound (HomeOwner, SupportMain, Mod_Squad, Mod3rn) …
  for (const good of [
    'Agent_55', 'Runner_55', 'Player_55', 'Room_55', 'Mustang_55', 'GalaxyS5', 'Audi_S5', 'Aryan18', 'Aryan_14', 'Aryan1988', 'Pass_55_Go',
    'HomeOwner', 'DogOwner', 'SupportMain', 'Mod_Squad', 'Mod3rn', 'Rappe', 'Zzz_Sleepy', 'xXSniperXx', 'Kiss_Me', 'Pass55',
  ]) assert.ok(checkName(good).ok, good);
  // … but alone, with a number, an article or a decoration they still pose as the operator; plurals,
  // long forms and stretched letters no longer pass
  for (const bad of [
    'Pedophile', 'KuKluxKlan', 'Spasti', 'Admins', 'Mods', 'Moderators', 'Fvck', 'Naaazi', 'NAAAZI', 'Fuuuck',
    'Support24', 'VR_Mod', 'TheOwner', 'xXModXx', 'Mod_1', 'TheMods', 'Owners', 'GameAdmin', 'RealAdmin', 'Support_Bot',
  ]) assert.equal(checkName(bad).reason, 'blocked', bad);
  // 2.0.1 review of the review: next to the scene's words and codes the digit spellings of ss count
  // again (S5_88: the SS runes with 88) – alone they stay model names and numbers (above); stretched
  // letters in any case and to two or three letters; Aryan with 88; staff words with a service word
  for (const bad of [
    'S5_88', 'Heil_S5', 'HeilS5', 'Heil_5S', 'S5_Heil', 'Sieg_S5', 'Adolf_S5', 'Reich_S5', 'White_S5', 'Waffen_S5', 'WaffenS5',
    'Waffen_5S', 'Waffen_55', 'S5_Totenkopf', 'Nnnazi', 'Kkkk', 'Nigggger', 'Aryan88', 'Aryan_88', 'Ary4n_88',
    'TechSupport', 'CustomerSupport', 'GameMod', 'GameDeveloper', 'KundenSupport', 'Game_Mods',
  ]) assert.equal(checkName(bad).reason, 'blocked', bad);
  assert.equal(suggestName('Runner 1234'), 'Runner_1234');
  assert.equal(suggestName('Neo  Runner!'), 'Neo_Runner');
  assert.equal(suggestName('Jürgen Groß'), 'Juergen_Gross');
  assert.equal(suggestName('??', '5678'), 'Runner_5678');
  assert.equal(suggestName('Admin', '42'), 'Runner_42');
  assert.ok(checkName(suggestName('Ein sehr langer Spielername')).ok);
});

test('score: the submitted formula is the daily formula; boards; hard errors', () => {
  const base = { time: 245.7, kills: 812, level: 23, miniBossKills: 2, bossKilled: false, outcome: 'extracted', zoneIndex: 2, characterId: 'nova', heat: 3, seed: 's', daily: false, runId: 'abc-1-xyz' };
  for (const over of [{}, { outcome: 'dead' }, { bossKilled: true, zoneCleared: true, time: 333.333 }, { kills: 0, level: 1, time: 1.5 }]) {
    const s = { ...base, ...over };
    assert.equal(toRun(s, { endedAt: T0 }).score, dailyScore(s).score, JSON.stringify(over));
  }
  const r = toRun(base, { version: '2.0.0', endedAt: T0 });
  assert.deepEqual(checkRun(r, { now: T0 }), { ok: true, flags: 0, score: r.score });
  assert.deepEqual(boardsFor(r, T0), ['alltime']);
  const daily = toRun({ ...base, heat: 0, daily: true, seed: 'daily-2026-12-02' }, { endedAt: T0 });
  assert.equal(daily.day, '2026-12-02');
  assert.deepEqual(boardsFor(daily, T0), ['alltime', 'daily-2026-12-02']);
  assert.deepEqual(boardsFor(daily, T0 + 86400000), ['alltime', 'daily-2026-12-02'], 'yesterday still counts');
  assert.deepEqual(boardsFor(daily, T0 + 2 * 86400000), ['alltime'], 'older: all-time only');
  // the sheet left on DAILY HEUTE before 00:00 UTC opens on the new day's list, never on yesterday's
  assert.equal(currentBoard('daily-2026-12-02', T0), 'daily-2026-12-02');
  assert.equal(currentBoard('daily-2026-12-02', Date.UTC(2026, 11, 3, 0, 0, 1)), 'daily-2026-12-03');
  assert.equal(currentBoard('alltime', Date.UTC(2026, 11, 3, 0, 0, 1)), 'alltime');
  assert.equal(checkRun({ ...r, score: r.score + 1 }, { now: T0 }).error, 'score');
  assert.equal(checkRun({ ...r, version: '1.9.9' }, { now: T0, minVersion: '2.0.0' }).error, 'version');
  assert.equal(checkRun(null).error, 'format');
  assert.equal(checkRun({ ...r, kills: 1.5 }).error, 'counts');
  // soft: impossible counts are flagged, not rejected
  const many = { ...r, kills: 99999 };
  many.score = runScore(many);
  assert.equal(checkRun(many, { now: T0 }).flags & FLAG.KILL_RATE, FLAG.KILL_RATE);
  const early = { ...r, bossKilled: true, time: 200 };
  early.score = runScore(early);
  assert.equal(checkRun(early, { now: T0 }).flags & FLAG.BOSS_TIME, FLAG.BOSS_TIME);
  const minis = { ...r, miniBossKills: 3, time: 250 };
  minis.score = runScore(minis);
  assert.equal(checkRun(minis, { now: T0 }).flags & FLAG.BOSS_TIME, FLAG.BOSS_TIME, '3 mini-bosses by 4:10 (2 spawned)');
  const portal = { ...r, extracted: true, time: 95 };
  portal.score = runScore(portal);
  assert.equal(checkRun(portal, { now: T0 }).flags & FLAG.EXTRACT_TIME, FLAG.EXTRACT_TIME, 'no portal open at 1:35');
  const future = { ...r, endedAt: T0 + 3 * 86400000 };
  assert.equal(checkRun(future, { now: T0 }).flags & FLAG.CLOCK, FLAG.CLOCK);
});

/** The highest score a run made up to the limits reaches without a flag (every second up to an hour, every heat). */
function forgedBest(daily) {
  const B = CONFIG.bosses;
  let best = { score: 0 };
  for (let heat = 0; heat <= (daily ? 0 : CONFIG.heat.max); heat++) {
    for (let t = 1; t <= 3600; t += t < 60 ? 1 : 5) {
      const fake = {
        runId: 'forged-' + t, version: '2.0.0', endedAt: T0, time: t, kills: Math.floor(LIMITS.killsAt(t, heat)), level: Math.max(1, Math.floor(LIMITS.levelAt(t))),
        miniBossKills: t + 1 < B.miniFirstAt ? 0 : 1 + Math.floor((t + 1 - B.miniFirstAt) / B.miniEvery), bossKilled: t + 1 >= B.zoneAt, extracted: t + 1 >= B.zoneAt,
        zoneIndex: 0, characterId: 'vex', heat, daily, day: daily ? '2026-12-02' : null,
      };
      // a forger keeps the points under their limit: as many kills as it leaves (2.0.1: with the
      // stricter points limit, the kill limit alone would be flagged at most times)
      const at = (kills) => {
        const run = { ...fake, kills };
        run.score = runScore(run);
        return run;
      };
      let lo = 0;
      let hi = fake.kills;
      while (lo < hi) {
        const mid = Math.ceil((lo + hi) / 2);
        if (checkRun(at(mid), { now: T0 }).flags === 0) lo = mid;
        else hi = mid - 1;
      }
      const run = at(lo);
      const v = checkRun(run, { now: T0 });
      if (v.ok && v.flags === 0 && v.score > best.score) best = { score: v.score, t, heat };
    }
  }
  return best;
}

test('limits stop growing with t² at the measured horizon: a made-up endless run can no longer take first place unflagged', () => {
  // the audit's run: 25 minutes, heat 10, kills and level at the old (still growing) limits
  const audit = { runId: 'audit-forged', version: '2.0.0', endedAt: T0, time: 1500, kills: 263250, level: 435, miniBossKills: 12, bossKilled: true, extracted: true, zoneIndex: 0, characterId: 'vex', heat: 10, daily: false, day: null };
  audit.score = runScore(audit);
  assert.equal(audit.score, 618500);
  const v = checkRun(audit, { now: T0 });
  assert.equal(v.ok, true, 'consistent: stored, but …');
  assert.equal(v.flags & (FLAG.KILL_RATE | FLAG.LEVEL_RATE | FLAG.LONG_RUN), FLAG.KILL_RATE | FLAG.LEVEL_RATE | FLAG.LONG_RUN, '… kept out of the lists');
  for (const heat of [0, 5, CONFIG.heat.max]) {
    assert.ok(LIMITS.killsAt(LIMITS.horizon - 60, heat) < LIMITS.killsAt(LIMITS.horizon, heat), 'kills grow up to the horizon …');
    // 2.0.1 review: … and on at the slope they had there, up to longRun – no longer with t² (a frozen
    // limit flagged a player who outlives the bots: the god runs' t² past 15:00 stays below the line)
    const at = LIMITS.killsAt(LIMITS.horizon, heat);
    const slope = LIMITS.killsAt(LIMITS.horizon, heat) - LIMITS.killsAt(LIMITS.horizon - 1, heat);
    assert.ok(Math.abs(LIMITS.killsAt(LIMITS.horizon + 120, heat) - (at + 120 * slope)) < 0.02 * at, `linear past the horizon at heat ${heat}`);
    assert.equal(LIMITS.killsAt(LIMITS.longRun + 600, heat), LIMITS.killsAt(LIMITS.longRun, heat), 'and stop at longRun');
    const god = 31800 * (1 + CONFIG.heat.spawnRate * heat) * ((LIMITS.longRun / LIMITS.horizon) ** 2); // the god runs' t² from 15:00 to 20:00
    assert.ok(god < LIMITS.killsAt(LIMITS.longRun, heat), `a run that outlives the bots to 20:00 keeps its kills unflagged (${Math.round(god)})`);
  }
  // a player who lives 18 minutes at heat 0 with the god runs' kills: no flag
  const outlived = { runId: 'outlived-bots', version: '2.0.1', endedAt: T0, time: 1080, kills: Math.round(31800 * 1.44), level: 190, miniBossKills: 8, bossKilled: true, extracted: false, zoneIndex: 2, characterId: 'krait', heat: 0, daily: false, day: null };
  outlived.score = runScore(outlived);
  assert.equal(checkRun(outlived, { now: T0 }).flags & (FLAG.KILL_RATE | FLAG.LEVEL_RATE), 0, `18 minutes, ${outlived.kills} kills`);
  assert.equal(LIMITS.levelAt(LIMITS.horizon + 600), LIMITS.levelAt(LIMITS.horizon));
  assert.ok(LIMITS.horizon < LIMITS.longRun);
  assert.equal(v.flags & FLAG.SCORE_RATE, FLAG.SCORE_RATE, 'and its points are far above the envelope');
  // 2.0.1 review: kills and level at those limits still made 262.700 points (20:00, heat 10) and a
  // daily 145.700 – three times the best honest run, first place on ALLZEIT and DAILY HEUTE. The points
  // have their own limit now: twice the best honest bots at that time and heat (ENVELOPE)
  const B = CONFIG.bosses;
  const atLimits = (heat, daily) => {
    const t = LIMITS.longRun;
    const run = {
      runId: 'audit-limits', version: '2.0.0', endedAt: T0, time: t, kills: Math.floor(LIMITS.killsAt(t, heat)), level: Math.floor(LIMITS.levelAt(t)),
      miniBossKills: 1 + Math.floor((t + 1 - B.miniFirstAt) / B.miniEvery), bossKilled: true, extracted: true, zoneIndex: 0, characterId: 'vex', heat, daily, day: daily ? '2026-12-02' : null,
    };
    run.score = runScore(run);
    return run;
  };
  // (with the kills growing on past the horizon since the 2.0.1 review, a run at the limits has more
  // points still – 387.950 and 195.800 – and the points limit flags it just the same)
  for (const [run, points] of [[atLimits(CONFIG.heat.max, false), 387950], [atLimits(0, true), 195800]]) {
    assert.equal(run.score, points);
    const verdict = checkRun(run, { now: T0 });
    assert.equal(verdict.ok, true, 'stored for its owner (and a review) …');
    assert.equal(verdict.flags, FLAG.SCORE_RATE, `… but ${points} points are flagged: off the lists`);
  }
  // what a forger can still reach without a flag (it was 618.500 all-time and 302.457 daily, then
  // 262.700 and 145.700, then ≈ 200.000 and 92.000 with factor 2): since the user's decision
  // („Streng“, 03.12.2026) 1.25 × the best honest result (96.369, the daily 43.982) – the rest is held
  // back for a release by hand; only replaying the run would prevent it (PLAN §4)
  assert.equal(ENVELOPE.factor, 1.25);
  const all = forgedBest(false);
  const daily = forgedBest(true);
  assert.ok(all.score <= ENVELOPE.factor * ENVELOPE.best && all.score > 0.9 * ENVELOPE.factor * ENVELOPE.best, `all-time ${JSON.stringify(all)}`);
  assert.ok(daily.score <= ENVELOPE.factor * ENVELOPE.bestDaily && daily.score > 0.9 * ENVELOPE.factor * ENVELOPE.bestDaily, `daily ${JSON.stringify(daily)}`);
  // the limit follows the time and heat: a short run is judged by what honest runs had by then
  assert.equal(scoreLimit(300, 0, false), Math.floor(ENVELOPE.factor * (ENVELOPE.points[5] + CONFIG.daily.score.extract)));
  assert.ok(scoreLimit(300, 10, false) > scoreLimit(300, 0, false), 'more heat, more points');
  assert.ok(scoreLimit(120, 0, false) < scoreLimit(600, 0, false), 'longer, more points');
  assert.equal(scoreLimit(LIMITS.longRun, CONFIG.heat.max, false), Math.floor(ENVELOPE.factor * ENVELOPE.best), 'never above 1.25 × the best honest result');
  assert.equal(scoreLimit(LIMITS.longRun, 0, true), Math.floor(ENVELOPE.factor * ENVELOPE.bestDaily));
  const short = { ...atLimits(0, false), time: 300, kills: 12000, level: 80, miniBossKills: 2 };
  short.score = runScore(short);
  assert.ok(checkRun(short, { now: T0 }).flags & FLAG.SCORE_RATE, `a 5-minute run with ${short.score} points`);
});

function runBots(jobs) {
  const file = new URL('./ranking-bot.mjs', import.meta.url);
  const limit = Math.max(2, Math.min(jobs.length, availableParallelism() - 1));
  const out = [];
  let next = 0;
  return new Promise((resolve, reject) => {
    let active = 0;
    const launch = () => {
      while (active < limit && next < jobs.length) {
        const job = jobs[next++];
        active++;
        const w = new Worker(file, { workerData: job });
        w.once('message', (r) => out.push(r));
        w.once('error', reject);
        w.once('exit', () => {
          active--;
          if (out.length + (jobs.length - next) === jobs.length && next >= jobs.length && active === 0) resolve(out);
          else launch();
        });
      }
    };
    launch();
  });
}

test('L4: honest bot runs are never flagged; the god-mode envelope stays under the limits', { timeout: 240000 }, async () => {
  const jobs = [];
  const chars = Object.keys(CONFIG.characters);
  const zones = CONFIG.zones.length;
  let i = 0;
  for (const characterId of chars) {
    for (let zoneIndex = 0; zoneIndex < zones; zoneIndex++) {
      // the shop's real maximum (Kernboost included) with abilities, Phönix-Protokoll and the ad
      // revive: extraction at portal 1–4, the golden final portal, or to the death
      const policy = [
        { extractAt: 1 + (i % 4), extractFinal: true },
        { extractAt: 0, extractFinal: true },
        { extractAt: 0, extractFinal: false },
      ][i % 3];
      jobs.push({ seed: `rank-${characterId}-${zoneIndex}`, characterId, zoneIndex, heat: (i * 3) % (CONFIG.heat.max + 1), meta: true, adRevive: true, ...policy, maxTime: 1200 });
      i++;
    }
    // the daily: no shop, heat 0
    jobs.push({ seed: `daily-2026-12-0${(i % 9) + 1}`, characterId, zoneIndex: i % zones, heat: 0, meta: false, daily: true, extractAt: 3, extractFinal: true, maxTime: 1200 });
    i++;
  }
  // the envelope: cannot die, highest heat, maxed shop, 15 minutes. 2.1: a zone caps the heat (zones[].heatMax), so
  // the highest heat is played in the last zone and the second run at the cap of the zone before it (until 2.0.4:
  // zone 1 at heat 10 and the last zone at heat 8)
  const capOf = (zi) => Math.min(CONFIG.heat.max, CONFIG.zones[zi].heatMax || CONFIG.heat.max);
  jobs.push({ seed: 'rank-god-a', characterId: 'nova', zoneIndex: zones - 1, heat: capOf(zones - 1), meta: true, god: true, extractAt: 0, extractFinal: false, maxTime: 900 });
  jobs.push({ seed: 'rank-god-b', characterId: 'krait', zoneIndex: zones - 2, heat: capOf(zones - 2), meta: true, god: true, extractAt: 0, extractFinal: false, maxTime: 900 });
  // 2.1: "the shop's real maximum" includes the skin with the largest bonus, worn (+20 % damage and HP) – two
  // probes of half a second show what the bots really play with
  const probe = { seed: 'rank-probe', characterId: 'vex', zoneIndex: 0, heat: 0, meta: true, extractAt: 0, extractFinal: false, maxTime: 0.5, probe: true };
  jobs.push({ ...probe, skin: null }, probe);
  const all = await runBots(jobs);
  assert.equal(all.length, jobs.length);
  const bare = all.find((r) => r.job.probe && r.job.skin === null);
  const worn = all.find((r) => r.job.probe && r.job.skin !== null);
  assert.ok(Math.abs(worn.stats.damage / bare.stats.damage - 1.2) < 1e-9, `the bots wear the +20 % skin: damage ×${worn.stats.damage / bare.stats.damage}`);
  assert.ok(Math.abs(worn.stats.maxHp - bare.stats.maxHp * 1.2) <= 0.5, `… and its HP: ${worn.stats.maxHp} vs ${bare.stats.maxHp}`);
  const results = all.filter((r) => !r.job.probe);
  const lines = [];
  for (const r of results) {
    const j = r.job;
    // 2.1: the heat the run really played – a zone caps it (zones[].heatMax), and the server judges the run by
    // that heat, not by the one asked for (a limit for heat 8 would be far too kind to a run at zone 1's heat 3)
    const heat = r.run.heat;
    assert.ok(heat <= j.heat, `${j.seed}: played heat ${heat} of ${j.heat}`);
    const limit = scoreLimit(r.time, heat, !!j.daily);
    lines.push(
      `${j.seed.padEnd(22)} ${r.state.padEnd(9)} t ${Math.round(r.time)} heat ${heat} kills ${r.kills} (limit ${Math.round(LIMITS.killsAt(r.time, heat))}) level ${r.level} (limit ${Math.round(LIMITS.levelAt(r.time))}) points ${r.run.score} (limit ${limit}, ${Math.round((r.run.score / (limit / ENVELOPE.factor)) * 100)} % of the envelope)`,
    );
    assert.equal(r.run.score, r.dailyScore, `${j.seed}: the submitted score is the daily formula`);
    assert.equal(r.verdict.ok, true, `${j.seed}: ${r.verdict.error}`);
    if (j.god) {
      // a player that cannot die: still clearly under the limits (the margin covers stronger luck)
      assert.ok(r.kills < LIMITS.killsAt(r.time, heat) / 1.3, `${j.seed}: kills ${r.kills} too close to the limit`);
      assert.ok(r.level < LIMITS.levelAt(r.time) / 1.2, `${j.seed}: level ${r.level} too close to the limit`);
      // since „Streng“ (03.12.2026) their points are held back (SCORE_RATE): nobody honest lives like that
      assert.equal(r.verdict.flags & ~(FLAG.LONG_RUN | FLAG.SCORE_RATE), 0, `${j.seed}: flags ${r.verdict.flags}`);
    } else {
      assert.equal(r.verdict.flags, 0, `${j.seed}: an honest run flagged ${r.verdict.flags} (${r.state} at ${Math.round(r.time)} s)`);
      // 2.0.1: the points envelope still describes the game – an honest run above 1.15 × the measured
      // best (92 % of the flag limit since „Streng“; measured ≤ 1.10) means the game got stronger:
      // re-measure (tools/ranking-envelope.mjs)
      assert.ok(r.run.score <= (limit / ENVELOPE.factor) * 1.15, `${j.seed}: ${r.run.score} points at ${Math.round(r.time)} s, heat ${heat} (limit ${limit})`);
      // the limits stop growing with t² at the horizon because no bot lives that long (one of 984
      // lasted 15:03) – a stronger game (new upgrades, a rebalance) that outlives longRun needs new
      // measurements
      assert.ok(r.time < LIMITS.longRun, `${j.seed}: an honest run lasted ${Math.round(r.time)} s (longRun ${LIMITS.longRun} s)`);
    }
  }
  const extracted = results.filter((r) => r.run.extracted).length;
  assert.ok(extracted >= 3, `extractions covered (${extracted})`);
  console.log(lines.sort().join('\n'));
});

// --- 2.2 C: the v1 verdicts stay; the v2 path (weekly and relic runs) -------------------------------------------
// tests/fixtures/ranking-verdicts-v1.json holds what 2.1.4's ranking.js answered (tools/make-ranking-verdicts.mjs, recorded
// on a tree of commit 0e0c81e): the worker of 2.2 bundles this file and judges every v1 run of every older build with
// it (risk R2), so every answer must stay byte for byte the same.

const FIXTURE = JSON.parse(readFileSync(new URL('./fixtures/ranking-verdicts-v1.json', import.meta.url), 'utf8'));

/** The fixture's packed values back (tools/make-ranking-verdicts.mjs enc): the same keys in the same order, NaN, undefined. */
function dec(v) {
  if (Array.isArray(v)) return v.map(dec);
  if (v !== null && typeof v === 'object') {
    if ('$undef' in v) return undefined;
    if ('$num' in v) return Number(v.$num);
    const keys = FIXTURE.shapes[v.s];
    const o = {};
    keys.forEach((k, i) => {
      o[k] = dec(v.v[i]);
    });
    return o;
  }
  return v;
}

/** Packs an answer as the fixture holds it, so the comparison is of the same text. */
function enc(v) {
  if (v === undefined) return { $undef: 1 };
  if (typeof v === 'number' && !Number.isFinite(v)) return { $num: String(v) };
  if (Array.isArray(v)) return v.map(enc);
  if (v !== null && typeof v === 'object') return { keys: Object.keys(v), v: Object.keys(v).map((k) => enc(v[k])) };
  return v;
}
const packedAnswer = (v) => {
  // the fixture's object form uses shape indexes; compare by keys instead
  const norm = (x) => (Array.isArray(x) ? x.map(norm) : x !== null && typeof x === 'object' && 's' in x && 'v' in x ? { keys: FIXTURE.shapes[x.s], v: x.v.map(norm) } : x);
  return JSON.stringify(norm(v));
};

test('2.2 C: the v1 verdicts of 2.1.4 – checkRun, toRun, boardsFor, currentBoard, isBoard, runScore, scoreLimit – byte for byte', () => {
  assert.ok(FIXTURE.checkRun.length > 5000, 'a broad set');
  const same = (label, list, fn) => {
    let n = 0;
    for (const [i, row] of list.entries()) {
      const want = packedAnswer(row[row.length - 1]);
      const got = JSON.stringify(enc(fn(...row.slice(0, -1))));
      assert.equal(got, want, `${label} #${i}: ${JSON.stringify(row.slice(0, -1))}`);
      n++;
    }
    return n;
  };
  same('checkRun', FIXTURE.checkRun, (run, opts) => checkRun(dec(run), dec(opts)));
  same('toRun', FIXTURE.toRun, (s, e) => toRun(dec(s), dec(e)));
  same('boardsFor', FIXTURE.boardsFor, (r, now) => boardsFor(dec(r), now));
  same('currentBoard', FIXTURE.currentBoard, (b, now) => currentBoard(dec(b), now));
  same('isBoard', FIXTURE.isBoard, (b) => isBoard(dec(b)));
  same('runScore', FIXTURE.runScore, (r) => runScore(dec(r)));
  same('scoreLimit', FIXTURE.scoreLimit, (args) => scoreLimit(...dec(args)));
  // the cases the fixture holds: every verdict kind, every flag, unknown fields of 2.2
  const errors = new Set(FIXTURE.checkRun.map((r) => dec(r[2])).filter((v) => !v.ok).map((v) => v.error));
  for (const e of ['format', 'runId', 'version', 'time', 'counts', 'zone', 'character', 'heat', 'daily', 'score', 'endedAt', 'stale']) assert.ok(errors.has(e), 'covers error ' + e);
  const flags = FIXTURE.checkRun.map((r) => dec(r[2])).filter((v) => v.ok).reduce((a, v) => a | v.flags, 0);
  assert.equal(flags, Object.values(FLAG).reduce((a, b) => a | b, 0), 'covers every flag');
  assert.ok(FIXTURE.checkRun.some((r) => { const run = dec(r[0]); return run && run.mode === 'weekly'; }), 'covers a run with 2.2 markers');
});

test('2.2 C: pins of the values the server judges by – a change here changes the verdict of every older build (MIN_VERSION stays 2.0.1)', () => {
  // the same as 2.1.4 (the fixture above was recorded with them)
  assert.deepEqual(CONFIG.daily.score, { kill: 2, second: 15, level: 100, miniBoss: 1500, boss: 5000, extract: 3000 });
  assert.deepEqual(FIXTURE.config.daily, CONFIG.daily.score);
  assert.deepEqual([CONFIG.bosses.zoneAt, CONFIG.bosses.miniFirstAt, CONFIG.bosses.miniEvery], [300, 120, 120]);
  assert.deepEqual([CONFIG.portal.firstAt, CONFIG.portal.interval, CONFIG.portal.life], [60, 60, 20]);
  assert.deepEqual([CONFIG.heat.max, CONFIG.heat.spawnRate], [10, 0.15]);
  assert.equal(CONFIG.zones.length, 4);
  assert.equal(FIXTURE.config.zones, CONFIG.zones.length);
  assert.deepEqual(Object.keys(CONFIG.characters), ['vex', 'nova', 'krait']);
  assert.deepEqual(FIXTURE.config.characters, Object.keys(CONFIG.characters));
  const toml = readFileSync(new URL('../backend/wrangler.toml', import.meta.url), 'utf8');
  assert.match(toml, /^MIN_VERSION = "2\.0\.1"$/m);
});

const TW = Date.UTC(2026, 11, 23, 12, 0, 0); // a Wednesday: this week is 2026-12-21
const WEEK = '2026-12-21';

/** A run as main.js sends it over /v2: toRunV2 of a summary that plays `week`'s plan row (or of a relic run). */
function v2Run(over = {}, summary = {}) {
  const p = weekPlan(WEEK);
  const base = { runId: 'v2-run-1', time: 200, kills: 400, level: 18, miniBossKills: 1, bossKilled: false, outcome: 'dead', zoneIndex: p.zoneIndex, characterId: p.characterId, heat: 0, seed: 'weekly-' + WEEK, daily: false, weekly: WEEK, mutators: p.mutators.slice(), ...summary };
  const r = { ...toRunV2(base, { version: '2.2.0', endedAt: TW }), ...over };
  r.score = runScore(r);
  return r;
}
const relicV2 = (relic, summary = {}, over = {}) => v2Run(over, { weekly: undefined, mutators: undefined, seed: 's', heat: 2, zoneIndex: 1, characterId: 'nova', relic, ...summary });

test('2.2 C: boards of a week – isBoard, currentBoard moves an earlier (or later) week on to this one; boardsFor is the v1 one', () => {
  assert.equal(isBoard('weekly-' + WEEK), true);
  for (const b of ['weekly-2026-12-22', 'weekly-', 'weekly', 'weekly-2026-12-21x', 'Weekly-2026-12-21']) assert.equal(isBoard(b), false, b);
  assert.equal(currentBoard('weekly-' + WEEK, TW), 'weekly-' + WEEK);
  assert.equal(currentBoard('weekly-2026-12-14', TW), 'weekly-' + WEEK, 'last week → this week');
  assert.equal(currentBoard('weekly-2026-12-28', TW), 'weekly-' + WEEK, 'a device clock ahead');
  assert.equal(currentBoard('weekly-' + WEEK, Date.UTC(2026, 11, 27, 23, 59, 59, 999)), 'weekly-' + WEEK, 'Sunday night still this week');
  assert.equal(currentBoard('weekly-' + WEEK, Date.UTC(2026, 11, 28)), 'weekly-2026-12-28', 'Monday 00:00 UTC the next one');
  assert.equal(currentBoard('weekly-' + WEEK, -1), 'weekly-' + WEEK, 'a clock with no week keeps it');
  assert.equal(currentBoard('daily-2026-12-22', TW), 'daily-2026-12-23', 'a daily as before');
  assert.equal(currentBoard('alltime', TW), 'alltime');
  assert.deepEqual(boardsFor(v2Run(), TW), ['alltime'], 'boardsFor knows no week: a v1 run never counts on one');
});

test('2.2 C: toRunV2 – toRun plus mode, week, mutators and relic; never a v1 run, whatever the summary holds', () => {
  const p = weekPlan(WEEK);
  const s = { runId: 'wk-1', time: 245.7, kills: 812, level: 23, miniBossKills: 2, bossKilled: false, outcome: 'extracted', zoneIndex: p.zoneIndex, characterId: p.characterId, heat: 0, seed: 'weekly-' + WEEK, daily: false, weekly: WEEK, mutators: p.mutators.slice() };
  const extra = { version: '2.2.0', endedAt: TW };
  const w = toRunV2(s, extra);
  assert.deepEqual(w, { ...toRun(s, extra), mode: 'weekly', week: WEEK, mutators: p.mutators, relic: null });
  assert.notEqual(w.mutators, s.mutators, 'a copy');
  assert.equal(w.score, dailyScore(s).score, 'the daily formula, like every run');
  const { weekly, mutators, ...normal } = s;
  assert.deepEqual(toRunV2({ ...normal, relic: 'rush' }, extra), { ...toRun({ ...normal, relic: 'rush' }, extra), mode: 'relic', week: null, mutators: null, relic: 'rush' });
  for (const odd of [{ ...normal }, { ...s, weekly: 'x' }, { ...s, mutators: 'single' }, { ...s, relic: 'glass' }, null]) {
    const r = toRunV2(odd, extra);
    assert.equal(isV2Run(r), true, JSON.stringify(odd) + ' never goes over v1');
    assert.notEqual(checkRunV2(r, { now: TW }).ok, true, JSON.stringify(odd) + ' is refused');
  }
  assert.equal(isV2Run(toRun(s, extra)), false, 'toRun stays the v1 run');
  assert.equal(isV2Run({ ...toRun(s, extra), mode: null, week: null, mutators: null, relic: null }), false, 'null markers are none');
});

test('2.2 C: checkRunV2 – a weekly run plays this or last week’s plan row; its errors are „week“, never „version“', () => {
  const ok = checkRunV2(v2Run(), { now: TW, minVersion: '2.0.1' });
  assert.deepEqual(ok, { ok: true, flags: 0, score: v2Run().score, boards: ['weekly-' + WEEK] });
  const last = weekPlan('2026-12-14');
  assert.deepEqual(checkRunV2(v2Run({ week: '2026-12-14', characterId: last.characterId, zoneIndex: last.zoneIndex, mutators: last.mutators }), { now: TW }).boards, ['weekly-2026-12-14']);
  const p = weekPlan(WEEK);
  const before = weekPlan('2026-12-07');
  const next = weekPlan('2026-12-28');
  for (const [over, label] of [
    [{ characterId: Object.keys(CONFIG.characters).find((c) => c !== p.characterId) }, 'runner'],
    [{ zoneIndex: (p.zoneIndex + 1) % CONFIG.zones.length }, 'zone'],
    [{ mutators: ['glasscannon', 'single'].filter((m) => !p.mutators.includes(m)).slice(0, 1) }, 'mutator'],
    [{ mutators: [...p.mutators].reverse().concat(p.mutators.length === 1 ? ['single'] : []) }, 'order / count'],
    [{ heat: 1 }, 'heat'],
    [{ daily: true, day: '2026-12-23' }, 'daily'],
    [{ relic: 'rush' }, 'relic'],
    [{ version: '2.1.4' }, 'below the row’s minVersion'],
    [{ week: '2026-12-07', characterId: before.characterId, zoneIndex: before.zoneIndex, mutators: before.mutators }, 'the week before last'],
    [{ week: '2026-12-28', characterId: next.characterId, zoneIndex: next.zoneIndex, mutators: next.mutators }, 'next week'],
    [{ week: '2026-11-30' }, 'a week with no row'],
  ]) {
    const v = checkRunV2(v2Run(over), { now: TW, minVersion: '2.0.1' });
    assert.deepEqual(v, { ok: false, error: 'week' }, label);
  }
  assert.equal(checkRunV2(v2Run({ version: '2.0.0' }), { now: TW, minVersion: '2.0.1' }).error, 'version', 'MIN_VERSION answers as in v1');
  assert.equal(checkRunV2(v2Run(), { now: TW + 3 * 86400000 }).boards[0], 'weekly-' + WEEK, 'Saturday');
  assert.equal(checkRunV2(v2Run(), { now: Date.UTC(2027, 0, 4) }).error, 'week', 'two weeks later');
  // the run type itself
  assert.equal(checkRunV2(v2Run({ mode: undefined }), { now: TW }).error, 'path');
  assert.equal(checkRunV2(v2Run({ mode: 'daily' }), { now: TW }).error, 'path');
  assert.equal(checkRunV2(null, { now: TW }).error, 'format', 'checkRun first');
});

test('2.2 C: checkRunV2 – relic runs: a listed relic on ALLZEIT, Zeitdruck on its own schedule (boss 4:00, first mini-boss 1:00, portals 10 s)', () => {
  // 2.2 C (group L, measured 09.12.2026): every relic of 2.2 but Stille is judged – honest Stille runs outlive
  // LIMITS.longRun, so its runs stay on the device; any other relic not listed is refused as well
  assert.deepEqual(Object.keys(RELIC_LIMITS), CONFIG.relics.order.filter((id) => id !== 'silence'), 'the relics the server judges');
  for (const id of CONFIG.relics.order.filter((r) => !Object.prototype.hasOwnProperty.call(RELIC_LIMITS, r))) {
    assert.deepEqual(checkRunV2(relicV2(id), { now: TW }), { ok: false, error: 'relic' }, id + ': not judged, refused');
  }
  for (const id of CONFIG.weekly.mutators.order) assert.ok(WEEKLY_LIMITS[id], 'limits for mutator ' + id);
  const glass = checkRunV2(relicV2('glass'), { now: TW });
  assert.deepEqual([glass.ok, glass.flags, glass.boards], [true, 0, ['alltime']]);
  for (const [summary, over, label] of [
    [{ relic: 'ghost' }, {}, 'unknown'],
    [{ relic: 'single' }, {}, 'a mutator id'],
    [{ relic: 'order' }, {}, 'a key of CONFIG.relics that is no relic'],
    [{ relic: undefined }, {}, 'none'],
    [{}, { week: WEEK }, 'with a week'],
    [{}, { mutators: ['single'] }, 'with mutators'],
    [{ heat: 0, daily: true, seed: 'daily-2026-12-23' }, {}, 'daily'],
  ]) {
    assert.deepEqual(checkRunV2(relicV2('glass', summary, over), { now: TW }), { ok: false, error: 'relic' }, label);
  }
  const rush = (time, s = {}) => checkRunV2(relicV2('rush', { time, ...s }), { now: TW });
  const normal = (time, s = {}) => checkRunV2(relicV2('glass', { time, ...s }), { now: TW });
  const boss = { bossKilled: true, zoneCleared: true, miniBossKills: 2, kills: 2000 };
  assert.equal(rush(245, boss).flags & FLAG.BOSS_TIME, 0, 'Zeitdruck: the zone boss after 4:05 passes');
  assert.equal(rush(235, boss).flags & FLAG.BOSS_TIME, FLAG.BOSS_TIME, '… after 3:55 it is flagged');
  assert.equal(normal(245, boss).flags & FLAG.BOSS_TIME, FLAG.BOSS_TIME, 'without Zeitdruck 4:05 is too early');
  assert.equal(rush(62, { miniBossKills: 1 }).flags, 0, 'Zeitdruck: the first mini-boss from 1:00');
  assert.equal(rush(55, { miniBossKills: 1 }).flags & FLAG.BOSS_TIME, FLAG.BOSS_TIME);
  assert.equal(normal(62, { miniBossKills: 1 }).flags & FLAG.BOSS_TIME, FLAG.BOSS_TIME, 'without it from 2:00');
  assert.equal(rush(181, { miniBossKills: 2 }).flags & FLAG.BOSS_TIME, 0, 'the second at 3:00');
  assert.equal(rush(175, { miniBossKills: 2 }).flags & FLAG.BOSS_TIME, FLAG.BOSS_TIME);
  const out = { outcome: 'extracted', miniBossKills: 0 };
  assert.equal(rush(71, out).flags & FLAG.EXTRACT_TIME, 0, 'Zeitdruck: a portal 10 s open (and the 2 s around it)');
  assert.equal(rush(75, out).flags & FLAG.EXTRACT_TIME, FLAG.EXTRACT_TIME, '… not 15 s');
  assert.equal(normal(75, out).flags & FLAG.EXTRACT_TIME, 0, 'without it 20 s');
});

test('2.2 C: checkRunV2 flags mirror checkRun – the same schedule and limits give the same flags (over the fixture’s runs)', () => {
  const neutralTiming = (id) => {
    const r = CONFIG.relics[id].rules;
    return !('bossAt' in r) && !('miniFirstAt' in r) && !('portalLife' in r);
  };
  const timing = FLAG.BOSS_TIME | FLAG.EXTRACT_TIME | FLAG.CLOCK | FLAG.LONG_RUN;
  let n = 0;
  for (const [packed, opts] of FIXTURE.checkRun) {
    const run = dec(packed);
    const o = dec(opts);
    const v1 = checkRun(run, o);
    if (!v1.ok || run.daily || run.mode !== undefined || run.relic !== undefined || run.week !== undefined || run.mutators !== undefined) continue;
    for (const id of Object.keys(RELIC_LIMITS)) { // 2.2 C: the judged relics (Stille is refused – the test above)
      const v2 = checkRunV2({ ...run, mode: 'relic', relic: id }, o);
      assert.equal(v2.ok, true, id);
      assert.equal(v2.score, v1.score);
      const lim = RELIC_LIMITS[id];
      if (neutralTiming(id)) assert.equal(v2.flags & timing, v1.flags & timing, `${id}: timing flags of ${run.runId}`);
      for (const [bit, k] of [[FLAG.KILL_RATE, 'kills'], [FLAG.LEVEL_RATE, 'level'], [FLAG.SCORE_RATE, 'score']]) {
        if (lim[k] === 1) assert.equal(v2.flags & bit, v1.flags & bit, `${id}: ${k} of ${run.runId}`);
        else assert.ok((v2.flags & bit) <= (v1.flags & bit), `${id}: a factor above 1 never flags more (${k}, ${run.runId})`);
      }
      n++;
    }
  }
  assert.ok(n > 10000, `${n} comparisons`);
});

// --- 2.2 C (group L): the limits of the v2 path, measured ------------------------------------------------------------
// WEEKLY_LIMITS and RELIC_LIMITS come from honest bot runs (tools/balance/weekly.mjs, 09.12.2026; the numbers in the
// comment above them in ranking.js). Here the same harness (tests/ranking-bot.mjs) plays every plan row and every listed
// relic once more with other seeds: no honest run is flagged – neither as it ended nor at any second it lived (as a
// death then, or an extraction where a portal was open) – and its points keep a margin to the line; a run just over a
// line is flagged.

/** True when the game has a normal portal open at second s (the zone boss's slot has none; a relic's portalLife). */
function gamePortalOpen(s, rules) {
  const P = CONFIG.portal;
  const life = rules && rules.portalLife > 0 ? rules.portalLife : P.life;
  const bossAt = rules && rules.bossAt > 0 ? rules.bossAt : CONFIG.bosses.zoneAt;
  if (s < P.firstAt) return false;
  const slot = P.firstAt + Math.floor((s - P.firstAt) / P.interval) * P.interval;
  return slot !== bossAt && s - slot <= life;
}

/** The product of the factors of `ids` in a limits table (ranking.js limitsOf: a weekly run's mutators multiply). */
const factorsOf = (table, ids) => ({
  kills: ids.reduce((a, id) => a * table[id].kills, 1),
  level: ids.reduce((a, id) => a * table[id].level, 1),
  score: ids.reduce((a, id) => a * table[id].score, 1),
});

test('2.2 C: honest weekly and relic bot runs are never flagged by checkRunV2 – at the end and at every second they lived', { timeout: 300000 }, async () => {
  const policies = [
    { extractAt: 0, extractFinal: false }, // to the death
    { extractAt: 0, extractFinal: true }, // the zone boss, then out (tier 3)
    { extractAt: 4, extractFinal: true },
    { extractAt: 2, extractFinal: true },
  ];
  const AIM = CONFIG.targeting.dailyView;
  const capOf = (zi) => Math.min(CONFIG.heat.max, CONFIG.zones[zi].heatMax || CONFIG.heat.max);
  const jobs = [];
  // every plan row with the week's own seed (the one every player gets), as main.js starts it: heat 0, no shop, every
  // ability at level 1, no revive (tests/ranking-bot.mjs) – the policy and the orientation change from row to row
  CONFIG.weekly.rotations.forEach((row, i) => {
    const plan = weekPlan(row.week);
    const landscape = i % 2 === 0;
    const weekly = { week: plan.week, mutators: plan.mutators, pay: 1 };
    jobs.push({ seed: plan.seed, characterId: plan.characterId, zoneIndex: plan.zoneIndex, heat: 0, meta: false, weekly, view: landscape ? { w: AIM.h, h: AIM.w } : { w: AIM.w, h: AIM.h }, landscape, ...policies[i % policies.length], maxTime: 1500, trace: true });
  });
  // a weekly run that cannot die, for each mutator (its first row): 15:00
  for (const id of CONFIG.weekly.mutators.order) {
    const row = CONFIG.weekly.rotations.find((r) => r.mutators.length === 1 && r.mutators[0] === id);
    const plan = weekPlan(row.week);
    jobs.push({ seed: `rank-god-${id}`, characterId: plan.characterId, zoneIndex: plan.zoneIndex, heat: 0, meta: false, weekly: { week: plan.week, mutators: plan.mutators, pay: 1 }, god: true, extractAt: 0, extractFinal: false, maxTime: 900, trace: true });
  }
  // every listed relic × runner × zone with normal rules, the shop's real maximum, Phönix-Protokoll and the ad revive
  // (as L4), the heat and the policy changing from run to run; and per relic a run that cannot die (the last zone at
  // its cap, 15:00)
  let i = 0;
  Object.keys(RELIC_LIMITS).forEach((relic, ri) => {
    Object.keys(CONFIG.characters).forEach((characterId, ci) => {
      for (let zoneIndex = 0; zoneIndex < CONFIG.zones.length; zoneIndex++) {
        const landscape = i % 2 === 1;
        // the policy turns with the runner and the relic too: every zone is played to the death, for its boss and out early
        const policy = policies[(zoneIndex + ci + ri) % policies.length];
        jobs.push({ seed: `rank-${relic}-${characterId}-${zoneIndex}`, characterId, zoneIndex, heat: (i * 3) % (capOf(zoneIndex) + 1), meta: true, adRevive: true, relic, view: landscape ? { w: 866, h: 400 } : { w: 400, h: 866 }, landscape, ...policy, maxTime: 1500, trace: true });
        i++;
      }
    });
    const zl = CONFIG.zones.length - 1;
    jobs.push({ seed: `rank-god-${relic}`, characterId: 'nova', zoneIndex: zl, heat: capOf(zl), meta: true, relic, god: true, extractAt: 0, extractFinal: false, maxTime: 900, trace: true });
  });
  const all = await runBots(jobs);
  assert.equal(all.length, jobs.length);
  const lines = [];
  let seconds = 0;
  for (const r of all) {
    const j = r.job;
    const weekly = !!j.weekly;
    const heat = r.run.heat;
    const f = weekly ? factorsOf(WEEKLY_LIMITS, j.weekly.mutators) : RELIC_LIMITS[j.relic];
    const line = (t) => Math.floor(scoreLimit(t, heat, weekly) * f.score); // checkRunV2's points line (flagsV2)
    assert.equal(r.v2, true, `${j.seed}: a ${weekly ? 'weekly' : 'relic'} run goes over /v2`);
    assert.equal(r.verdict.ok, true, `${j.seed}: ${r.verdict.error}`);
    assert.deepEqual(r.verdict.boards, weekly ? ['weekly-' + j.weekly.week] : ['alltime'], j.seed);
    // the submitted score is the daily formula – but a run that ends a float's breadth under a whole second
    // (676.9999999997 s) gets that second from dailyScore (it rounds to 1/100 s first) and not from runScore (it floors
    // the raw time): 15 points less on the board than on the results screen. That is v1 as it is live (toRun, pinned by
    // the verdict fixture); group L reported it on 09.12.2026. Any other difference fails.
    const lostSecond = Math.floor(Math.round(r.run.time * 100) / 100) - Math.floor(r.run.time);
    assert.equal(r.dailyScore - r.run.score, lostSecond * CONFIG.daily.score.second, `${j.seed}: the submitted score is the daily formula (${r.run.time} s)`);
    assert.equal(heat, weekly ? 0 : Math.min(j.heat, capOf(j.zoneIndex)), `${j.seed}: the heat played`);
    lines.push(
      `${j.seed.padEnd(28)} ${r.state.padEnd(9)} t ${Math.round(r.time)} heat ${heat} kills ${r.kills} (${(r.kills / (LIMITS.killsAt(r.time, heat) * f.kills)).toFixed(2)}) level ${r.level} (${(r.level / (LIMITS.levelAt(r.time) * f.level)).toFixed(2)}) points ${r.run.score} (${(r.run.score / line(r.time)).toFixed(2)} of the line)`,
    );
    if (j.god) {
      // a player that cannot die: kills and level still clearly under their lines (as L4); the points may be held back
      assert.ok(r.kills < (LIMITS.killsAt(r.time, heat) * f.kills) / 1.3, `${j.seed}: kills ${r.kills} too close to the line`);
      assert.ok(r.level < (LIMITS.levelAt(r.time) * f.level) / 1.2, `${j.seed}: level ${r.level} too close to the line`);
      assert.equal(r.verdict.flags & ~(FLAG.LONG_RUN | FLAG.SCORE_RATE), 0, `${j.seed}: flags ${r.verdict.flags}`);
      continue;
    }
    assert.equal(r.verdict.flags, 0, `${j.seed}: an honest run flagged ${r.verdict.flags} (${r.state} at ${Math.round(r.time)} s)`);
    // the margin of L4: an honest run above 92 % of its line (1.15 × the measured best) means the game got stronger –
    // re-measure (tools/balance/weekly.mjs) before the limits flag honest players
    assert.ok(r.run.score <= 0.92 * line(r.time), `${j.seed}: ${r.run.score} points at ${Math.round(r.time)} s, heat ${heat} (line ${line(r.time)})`);
    assert.ok(r.time < LIMITS.longRun, `${j.seed}: an honest run lasted ${Math.round(r.time)} s`);
    // every second it lived, as a run that ended then: a death – or, with a portal open (the golden one 30 s after the
    // zone boss), an extraction. The extracting policies are the same run up to their portal.
    let killedAt = null;
    for (const [s, kills, level, minis, boss] of r.trace) {
      if (s < 1) continue;
      if (boss && killedAt === null) killedAt = s;
      const open = (killedAt !== null && s - killedAt <= CONFIG.portal.finalLife) || gamePortalOpen(s, r.rules);
      for (const extracted of open ? [false, true] : [false]) {
        const at = { ...r.run, time: s, kills, level, miniBossKills: minis, bossKilled: boss === 1, extracted };
        at.score = runScore(at);
        const v = checkRunV2(at, { now: r.run.endedAt, minVersion: '2.0.1' });
        assert.equal(v.ok, true, `${j.seed} at ${s} s: ${v.error}`);
        assert.equal(v.flags, 0, `${j.seed} at ${s} s${extracted ? ' (extracted)' : ''}: flags ${v.flags} – ${at.score} points, ${kills} kills, level ${level}`);
        seconds++;
      }
    }
  }
  assert.ok(seconds > 20000, `${seconds} moments judged`);
  assert.ok(all.filter((r) => !r.job.god && r.run.extracted).length >= 10, 'extractions covered');
  assert.ok(all.some((r) => !r.job.god && r.job.weekly && r.bossKilled), 'a weekly zone boss beaten');
  console.log(lines.sort().join('\n'));
});

test('2.2 C: the lines of WEEKLY_LIMITS and RELIC_LIMITS – a weekly or relic run on a line passes, one over it is flagged', () => {
  const capOf = (zi) => Math.min(CONFIG.heat.max, CONFIG.zones[zi].heatMax || CONFIG.heat.max);
  // one row per mutator set of the plan, and every listed relic
  const cases = [];
  const seen = new Set();
  for (const row of CONFIG.weekly.rotations) {
    const key = row.mutators.join('+');
    if (seen.has(key)) continue;
    seen.add(key);
    cases.push({ label: 'week ' + key, row, f: factorsOf(WEEKLY_LIMITS, row.mutators), heats: [0] });
  }
  for (const relic of Object.keys(RELIC_LIMITS)) cases.push({ label: relic, relic, f: RELIC_LIMITS[relic], heats: [0, capOf(1), capOf(CONFIG.zones.length - 1)] });
  assert.ok(cases.length >= CONFIG.weekly.mutators.order.length + 1, `${cases.length} cases`);
  let n = 0;
  for (const c of cases) {
    const now = c.row ? Date.parse(c.row.week + 'T12:00:00Z') + 2 * 86400000 : TW;
    const daily = !!c.row;
    for (const heat of c.heats) {
      for (const t of [61, 125, 245, 305, 610, 905]) {
        const run = (fields) => {
          const base = c.row
            ? { runId: 'line-' + n, time: t, kills: 0, level: 1, miniBossKills: 0, bossKilled: false, outcome: 'dead', zoneIndex: c.row.zoneIndex, characterId: c.row.characterId, heat: 0, seed: 'weekly-' + c.row.week, daily: false, weekly: c.row.week, mutators: c.row.mutators.slice() }
            : { runId: 'line-' + n, time: t, kills: 0, level: 1, miniBossKills: 0, bossKilled: false, outcome: 'dead', zoneIndex: heat > capOf(0) ? CONFIG.zones.length - 1 : 0, characterId: 'nova', heat, seed: 's', daily: false, relic: c.relic };
          const r = { ...toRunV2({ ...base, ...fields }, { version: '2.2.0', endedAt: now }) };
          r.score = runScore(r);
          const v = checkRunV2(r, { now, minVersion: '2.0.1' });
          assert.equal(v.ok, true, `${c.label} at ${t} s: ${v.error}`);
          n++;
          return v.flags;
        };
        const where = `${c.label}, heat ${heat}, ${t} s`;
        const kills = Math.floor(LIMITS.killsAt(t, heat) * c.f.kills);
        assert.equal(run({ kills }) & FLAG.KILL_RATE, 0, `${where}: ${kills} kills are on the line`);
        assert.equal(run({ kills: kills + 1 }) & FLAG.KILL_RATE, FLAG.KILL_RATE, `${where}: ${kills + 1} kills are over it`);
        const level = Math.floor(LIMITS.levelAt(t) * c.f.level);
        assert.equal(run({ level }) & FLAG.LEVEL_RATE, 0, `${where}: level ${level} is on the line`);
        assert.equal(run({ level: level + 1 }) & FLAG.LEVEL_RATE, FLAG.LEVEL_RATE, `${where}: level ${level + 1} is over it`);
        // the points: kills (2 points each) up to the line, then one kill more
        const line = Math.floor(scoreLimit(t, heat, daily) * c.f.score);
        const rest = runScore({ time: t, kills: 0, level: 1, miniBossKills: 0, bossKilled: false, extracted: false });
        const k = Math.floor((line - rest) / CONFIG.daily.score.kill);
        assert.equal(run({ kills: k }) & FLAG.SCORE_RATE, 0, `${where}: ${rest + k * CONFIG.daily.score.kill} points are on the line ${line}`);
        assert.equal(run({ kills: k + 1 }) & FLAG.SCORE_RATE, FLAG.SCORE_RATE, `${where}: one kill more is over it`);
      }
    }
  }
  assert.ok(n > 300, `${n} runs judged`);
});

test('2.2 C: WEEKLY_LIMITS and RELIC_LIMITS are the measured ones – a run 3 % over the normal line is flagged unless its relic has a points factor', () => {
  // group L, 09.12.2026 (the shares are in the comment above them in ranking.js): a new number needs a new measurement
  // (node tools/balance/weekly.mjs), never a guess – the live server judges every 2.2 build with them
  const plainTable = (t) => JSON.parse(JSON.stringify(t));
  assert.deepEqual(plainTable(WEEKLY_LIMITS), {
    single: { kills: 1, level: 1, score: 1 },
    elite: { kills: 1, level: 1, score: 1 },
    turbo: { kills: 1, level: 1, score: 1 },
    glasscannon: { kills: 1, level: 1, score: 1 },
  });
  assert.deepEqual(plainTable(RELIC_LIMITS), {
    glass: { kills: 1, level: 1, score: 1 },
    solo: { kills: 1, level: 1, score: 1 },
    stormfront: { kills: 1, level: 1, score: 1.1 },
    rush: { kills: 1, level: 1, score: 1.15 },
  });
  const kill = CONFIG.daily.score.kill;
  const killsFor = (points, time) => Math.ceil((points - runScore({ time, kills: 0, level: 1, miniBossKills: 0, bossKilled: false, extracted: false })) / kill);
  // Glasherz and Eine Waffe score no faster than a normal run: judged by its line (the provisional 1.1 let a Glasherz run
  // 10 % over it through); Sturmfront and Zeitdruck keep their own, wider one
  for (const [relic, flagged] of [['glass', true], ['solo', true], ['stormfront', false], ['rush', false]]) {
    for (const [time, heat] of [[125, 0], [610, 2], [905, 5]]) {
      const r = relicV2(relic, { time, heat, kills: killsFor(scoreLimit(time, heat, false) * 1.03, time), level: 1, miniBossKills: 0 });
      const v = checkRunV2(r, { now: TW });
      assert.equal(v.ok, true, `${relic} at ${time} s: ${v.error}`);
      assert.equal(v.flags & FLAG.SCORE_RATE, flagged ? FLAG.SCORE_RATE : 0, `${relic}, heat ${heat}, ${time} s: ${r.score} points, 3 % over the normal line`);
    }
  }
  // every mutator keeps the daily's line: 3 % over it is flagged in every week of the plan
  for (const row of CONFIG.weekly.rotations) {
    const now = Date.parse(row.week + 'T12:00:00Z') + 2 * 86400000;
    for (const time of [125, 305, 610]) {
      const base = { runId: 'pin-' + row.week + '-' + time, time, kills: killsFor(scoreLimit(time, 0, true) * 1.03, time), level: 1, miniBossKills: 0, bossKilled: false, outcome: 'dead', zoneIndex: row.zoneIndex, characterId: row.characterId, heat: 0, seed: 'weekly-' + row.week, daily: false, weekly: row.week, mutators: row.mutators.slice() };
      const r = toRunV2(base, { version: '2.2.0', endedAt: now });
      r.score = runScore(r);
      const v = checkRunV2(r, { now, minVersion: '2.0.1' });
      assert.equal(v.ok, true, `${row.week} at ${time} s: ${v.error}`);
      assert.equal(v.flags & FLAG.SCORE_RATE, FLAG.SCORE_RATE, `${row.week} (${row.mutators.join('+')}) at ${time} s: 3 % over the daily's line`);
    }
  }
  // why Stille has no entry: the time has no factor – a run over LIMITS.longRun is flagged with any relic
  for (const relic of Object.keys(RELIC_LIMITS)) {
    const v = checkRunV2(relicV2(relic, { time: LIMITS.longRun + 1, kills: 400, level: 18 }), { now: TW });
    assert.equal(v.flags & FLAG.LONG_RUN, FLAG.LONG_RUN, `${relic}: 20:01 is flagged`);
  }
});
