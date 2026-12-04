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
import { ENVELOPE, FLAG, LIMITS, boardsFor, checkName, checkRun, currentBoard, normalizeName, runScore, scoreLimit, suggestName, toRun } from '../src/meta/ranking.js';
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
