// What does a brand-new player's first run bring – and the runs after it? Real src/game (bot) + real
// src/meta (login, missions, achievements, applyRunResult) on a fresh profile, no shop purchases.
// Read-only on the repo: imports only.
// Usage: node first-run.mjs <repo> [seeds=8] [mode=bot|lag] [policy=full|<portal n>] [runs=3]
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';

const [repo, seedsArg = '8', mode = 'bot', policyArg = 'full', runsArg = '3'] = process.argv.slice(2);
const imp = (p) => import(pathToFileURL(join(repo, p)).href);
const G = await imp('src/game/index.js');
const { defaultProfile } = await imp('src/meta/profile.js');
const { applyRunResult, refreshMeta } = await imp('src/meta/progression.js');
const { claimLogin } = await imp('src/meta/login.js');

const DT = 1 / 60;
const VIEW = { w: 400, h: 866 };
const LAG_EVERY = 12;
const POLICY = policyArg === 'full' ? { extractAt: 0, extractFinal: true } : { extractAt: Number(policyArg), extractFinal: true };
const NOW = Date.UTC(2026, 11, 4, 0, 30); // 04.12.2026 01:30 CET

function runOnce(seed, heat) {
  const world = G.createWorld({ seed, characterId: 'vex', view: VIEW, zoneIndex: 0, heat, meta: null, runId: `run:${seed}` });
  world.bot = { ...POLICY };
  const input = { mx: 0, my: 0 };
  const held = { mx: 0, my: 0 };
  let lagLeft = 0;
  let bossKilledAt = null;
  const every = mode === 'lag' ? LAG_EVERY : 1;
  while (world.time < 1500) {
    if (world.state === 'levelup') { G.applyChoice(world, G.botChoose(world)); continue; }
    if (world.state === 'portal') { G.chooseExtraction(world, G.botPortal(world)); continue; }
    if (world.state === 'dead' || world.state === 'extracted') break;
    if (--lagLeft <= 0) { G.botInput(world, held); lagLeft = every; }
    input.mx = held.mx;
    input.my = held.my;
    G.stepWorld(world, DT, input);
    const ev = world.events;
    for (let i = 0; i < ev.count; i++) {
      const e = ev.items[i];
      if (e.type === 'kill' && e.a & 4 && bossKilledAt === null) bossKilledAt = world.time;
    }
    ev.clear();
  }
  return { world, summary: G.getRunSummary(world), bossKilledAt };
}

const n = Number(seedsArg);
const runs = Number(runsArg);
const perRun = Array.from({ length: runs }, () => []);
for (let i = 0; i < n; i++) {
  const profile = defaultProfile(NOW);
  refreshMeta(profile, NOW);
  const before = profile.credits;
  claimLogin(profile, NOW);
  const login = profile.credits - before;
  let now = NOW;
  for (let k = 0; k < runs; k++) {
    const seed = `first-${i}-${k}`;
    const heat = profile.heat;
    const { world, summary, bossKilledAt } = runOnce(seed, heat);
    now += Math.round(world.time * 1000) + 60000;
    const r = applyRunResult(profile, summary, { now });
    const achSum = r.achievements.reduce((s, a) => s + (a.reward && a.reward.credits ? a.reward.credits : 0), 0);
    const misSum = r.missions.reduce((s, m) => s + (m.reward || 0), 0);
    const row = {
      seed, run: k + 1, heat, outcome: summary.outcome, time: Math.round(world.time),
      boss: bossKilledAt === null ? '-' : Math.round(bossKilledAt), zoneUnlocked: r.zoneUnlocked,
      runKept: r.credits, achievements: achSum, missions: misSum, login: k === 0 ? login : 0,
      other: r.bonusCredits - achSum - misSum, balance: profile.credits,
      ach: r.achievements.map((a) => `${a.id}:${a.reward && a.reward.credits ? a.reward.credits : 0}`).join(' '),
      mis: r.missions.map((m) => `${m.id}:${m.reward}`).join(' '),
    };
    perRun[k].push(row);
    console.log(JSON.stringify(row));
  }
}
const med = (rows, k) => { const a = rows.map((r) => r[k]).filter((v) => typeof v === 'number').sort((x, y) => x - y); return a.length ? a[Math.floor(a.length / 2)] : null; };
const range = (rows, k) => { const a = rows.map((r) => r[k]).filter((v) => typeof v === 'number'); return a.length ? `${Math.min(...a)}–${Math.max(...a)}` : '-'; };
for (let k = 0; k < runs; k++) {
  const rows = perRun[k];
  const boss = rows.filter((r) => r.zoneUnlocked !== null).length;
  console.log(`RUN ${k + 1} (${mode}, ${policyArg}, n=${rows.length}, boss beaten ${boss}×): ` + JSON.stringify({
    runKept: `${med(rows, 'runKept')} (${range(rows, 'runKept')})`,
    achievements: `${med(rows, 'achievements')} (${range(rows, 'achievements')})`,
    missions: `${med(rows, 'missions')} (${range(rows, 'missions')})`,
    login: med(rows, 'login'),
    balance: `${med(rows, 'balance')} (${range(rows, 'balance')})`,
    time: `${med(rows, 'time')} (${range(rows, 'time')})`,
  }));
}
