// Global leaderboard rules (src/meta/ranking.js): names, the score formula (= the daily formula),
// boards, hard checks – and L4: honest bot runs (real simulation, maxed shop, abilities, every
// runner × zone, extractions, daily runs) must never be flagged, while the god-mode envelope (a
// player that cannot die) stays under the limits with headroom.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Worker } from 'node:worker_threads';
import { availableParallelism } from 'node:os';
import { CONFIG } from '../src/config.js';
import { FLAG, LIMITS, boardsFor, checkName, checkRun, normalizeName, runScore, suggestName, toRun } from '../src/meta/ranking.js';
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
      // a maxed shop with abilities: extraction at portal 1–4, the golden final portal, or to the death
      const policy = [
        { extractAt: 1 + (i % 4), extractFinal: true },
        { extractAt: 0, extractFinal: true },
        { extractAt: 0, extractFinal: false },
      ][i % 3];
      jobs.push({ seed: `rank-${characterId}-${zoneIndex}`, characterId, zoneIndex, heat: (i * 3) % (CONFIG.heat.max + 1), meta: true, ...policy, maxTime: 1200 });
      i++;
    }
    // the daily: no shop, heat 0
    jobs.push({ seed: `daily-2026-12-0${(i % 9) + 1}`, characterId, zoneIndex: i % zones, heat: 0, meta: false, daily: true, extractAt: 3, extractFinal: true, maxTime: 1200 });
    i++;
  }
  // the envelope: cannot die, highest heat, maxed shop, 15 minutes
  jobs.push({ seed: 'rank-god-a', characterId: 'nova', zoneIndex: 0, heat: CONFIG.heat.max, meta: true, god: true, extractAt: 0, extractFinal: false, maxTime: 900 });
  jobs.push({ seed: 'rank-god-b', characterId: 'krait', zoneIndex: zones - 1, heat: 8, meta: true, god: true, extractAt: 0, extractFinal: false, maxTime: 900 });
  const results = await runBots(jobs);
  assert.equal(results.length, jobs.length);
  const lines = [];
  for (const r of results) {
    const j = r.job;
    lines.push(`${j.seed.padEnd(22)} ${r.state.padEnd(9)} t ${Math.round(r.time)} kills ${r.kills} (limit ${Math.round(LIMITS.killsAt(r.time, j.heat))}) level ${r.level} (limit ${Math.round(LIMITS.levelAt(r.time))})`);
    assert.equal(r.run.score, r.dailyScore, `${j.seed}: the submitted score is the daily formula`);
    assert.equal(r.verdict.ok, true, `${j.seed}: ${r.verdict.error}`);
    if (j.god) {
      // a player that cannot die: still clearly under the limits (the margin covers stronger luck)
      assert.ok(r.kills < LIMITS.killsAt(r.time, j.heat) / 1.3, `${j.seed}: kills ${r.kills} too close to the limit`);
      assert.ok(r.level < LIMITS.levelAt(r.time) / 1.2, `${j.seed}: level ${r.level} too close to the limit`);
      assert.equal(r.verdict.flags & ~FLAG.LONG_RUN, 0, `${j.seed}: flags ${r.verdict.flags}`);
    } else {
      assert.equal(r.verdict.flags, 0, `${j.seed}: an honest run flagged ${r.verdict.flags} (${r.state} at ${Math.round(r.time)} s)`);
    }
  }
  const extracted = results.filter((r) => r.run.extracted).length;
  assert.ok(extracted >= 3, `extractions covered (${extracted})`);
  console.log(lines.sort().join('\n'));
});
