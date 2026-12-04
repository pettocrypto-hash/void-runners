// tools/balance: a fresh player's first days. Real src/game (bot modes) + real src/meta: login bonus,
// missions, achievements, mining (claimed at each day start), applyRunResult (heat ±1, zone unlocks),
// cheapest-first upgrade purchases after every run. Every run is played in the highest unlocked zone and
// goes for the zone boss (no extraction before it; the golden portal after a kill). No daily challenge,
// no pass claims, no ads (CREDITS VERDOPPELN), no runner/weapon/ability purchases.
// Usage: node career.mjs profiles=6 days=3 runs=5 modes=bot,lag,lagmix patch=base
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { load, runOne, applyPatch, med, range, pool, workerLimit } from './lib.mjs';

const DAY = 86400000;
const NOW = Date.UTC(2026, 11, 4, 8, 0); // 04.12.2026 09:00 CET

function buyCheapest(env, profile) {
  const { CONFIG, M } = env;
  let spent = 0;
  let bought = 0;
  for (;;) {
    let best = null;
    for (const id in CONFIG.shop.upgrades) {
      const c = M.shop.canBuyUpgrade(profile, id);
      if (c.ok && (best === null || c.cost < best.cost)) best = { id, cost: c.cost };
    }
    if (best === null) break;
    const r = M.shop.buyUpgrade(profile, best.id);
    if (!r.ok) break;
    spent += r.cost;
    bought++;
  }
  return { spent, bought };
}

async function career(job) {
  const env = await load();
  applyPatch(env.CONFIG, job.patch);
  const { M } = env;
  const bossHeat = job.bossHeat || (String(job.patch).split('+').includes('bh1') ? 1 : 0);
  const shopTotal = Object.values(env.CONFIG.shop.upgrades).reduce((a, u) => a + u.cost.reduce((x, y) => x + y, 0), 0);
  const profile = M.profile.defaultProfile(NOW);
  M.progression.refreshMeta(profile, NOW);
  const rows = [];
  let spentTotal = 0;
  for (let d = 0; d < job.days; d++) {
    const dayStart = NOW + d * DAY;
    M.progression.refreshMeta(profile, dayStart);
    const b0 = profile.credits;
    M.login.claimLogin(profile, dayStart);
    const login = profile.credits - b0;
    const mining = M.mining.claimMining(profile, dayStart);
    let now = dayStart + 60000;
    for (let k = 0; k < job.runs; k++) {
      const zone = Math.max(0, (profile.zonesUnlocked | 0) - 1);
      M.shop.selectZone(profile, zone);
      const meta = M.shop.computeMetaBonuses(profile);
      const locked = M.shop.runLockedAbilities(profile, false);
      const seed = `car-${job.idx}-${d}-${k}`;
      const r = runOne(env, { seed, runId: `run:${seed}`, mode: job.mode, zone, heat: profile.heat, meta, locked, abilities: locked.length < 3, extractAt: 0, extractFinal: true, cap: 900 });
      now += r.time * 1000 + 60000;
      const reward = M.progression.applyRunResult(profile, r.summary, { now });
      // emulated C lever (harness only, no game code): a zone-boss kill that extracts adds job.bossHeat more heat
      if (bossHeat && r.bossKilled && r.outcome === 'extracted') profile.heat = Math.min(env.CONFIG.heat.max, profile.heat + bossHeat);
      const ach = reward.achievements.reduce((s, a) => s + (a.reward && a.reward.credits ? a.reward.credits : 0), 0);
      const mis = reward.missions.reduce((s, m) => s + (m.reward || 0), 0);
      const buy = buyCheapest(env, profile);
      spentTotal += buy.spent;
      rows.push({
        day: d + 1, run: rows.length + 1, zone, heat: r.heat, outcome: r.outcome, time: r.time,
        reachedBoss: r.reachedBoss, bossKilled: r.bossKilled, killSecs: r.killSecs, bossHpLeft: r.bossHpLeft,
        runKept: reward.credits, ach, mis, other: reward.bonusCredits - ach - mis,
        login: k === 0 ? login : 0, mining: k === 0 ? mining : 0,
        achIds: reward.achievements.map((a) => a.id).join(' '),
        spent: buy.spent, spentTotal, balance: profile.credits,
        dmgPct: Math.round(((meta.pct && meta.pct.damage) || 0) * 100), hpPct: Math.round(((meta.pct && meta.pct.maxHp) || 0) * 100),
      });
    }
  }
  return { idx: job.idx, mode: job.mode, patch: job.patch, rows, shopTotal };
}

if (!isMainThread) {
  parentPort.postMessage(await career(workerData));
} else {
  const args = Object.fromEntries(process.argv.slice(2).map((a) => a.split('=')));
  const profiles = +(args.profiles || 6);
  const days = +(args.days || 3);
  const runs = +(args.runs || 5);
  const modes = (args.modes || 'bot,lag,lagmix').split(',');
  const patches = (args.patch || 'base').split(',');
  const verbose = args.verbose === '1';
  const bossHeat = +(args.bossHeat || 0);
  const jobs = [];
  for (const patch of patches) for (const mode of modes) for (let i = 0; i < profiles; i++) jobs.push({ idx: i, mode, patch, days, runs, bossHeat });
  const t0 = Date.now();
  const res = await pool(new URL(import.meta.url), jobs, workerLimit(args.workers), Worker);
  for (const patch of patches)
    for (const mode of modes) {
      const cs = res.filter((c) => c.mode === mode && c.patch === patch);
      if (verbose) for (const c of cs) for (const r of c.rows) console.log(mode, patch, c.idx, JSON.stringify(r));
      // first kill per zone: global run number and encounters in that zone (runs that reached its boss)
      const firstKill = [0, 1, 2, 3].map((z) =>
        cs.map((c) => {
          let enc = 0;
          for (const r of c.rows) {
            if (r.zone !== z) continue;
            if (r.reachedBoss) enc++;
            if (r.bossKilled) return { run: r.run, enc, day: r.day };
          }
          return null;
        }),
      );
      const fk = firstKill.map((list, z) => {
        const got = list.filter(Boolean);
        return `Z${z + 1}: ${got.length}/${cs.length} · run ${list.map((x) => (x ? x.run : '–')).join(',')} · enc ${list.map((x) => (x ? x.enc : '–')).join(',')}`;
      });
      const dayIncome = (d) =>
        cs.map((c) => {
          const rs = c.rows.filter((r) => r.day === d);
          const run = rs.reduce((s, r) => s + r.runKept, 0);
          const ach = rs.reduce((s, r) => s + r.ach, 0);
          const mis = rs.reduce((s, r) => s + r.mis, 0);
          const fixed = rs.reduce((s, r) => s + r.login + r.mining + r.other, 0);
          return { run, ach, mis, fixed, total: run + ach + mis + fixed };
        });
      console.log(`== ${patch}${bossHeat ? ' + bossHeat ' + bossHeat : ''} · ${mode} · ${cs.length} profiles × ${days} days × ${runs} runs (highest zone, always for the boss, cheapest-first buying)`);
      for (const line of fk) console.log('   first kill ' + line);
      for (let d = 1; d <= days; d++) {
        const inc = dayIncome(d);
        const tot = inc.map((x) => x.total);
        const share = inc.map((x) => Math.round((100 * x.ach) / Math.max(1, x.total)));
        console.log(
          `   day ${d}: income med ${med(tot)} (${range(tot)}) · runs ${med(inc.map((x) => x.run))} · achievements ${med(inc.map((x) => x.ach))} (${range(inc.map((x) => x.ach))}) · missions ${med(inc.map((x) => x.mis))} · login+mining+other ${med(inc.map((x) => x.fixed))} · achievement share ${med(share)} % (${range(share)})`,
        );
        const spentEnd = cs.map((c) => c.rows.filter((r) => r.day === d).slice(-1)[0].spentTotal);
        const z = cs.map((c) => c.rows.filter((r) => r.day === d).slice(-1)[0].zone + 1);
        const heat = cs.map((c) => c.rows.filter((r) => r.day === d).slice(-1)[0].heat);
        console.log(`          spent by end of day ${med(spentEnd)} (${range(spentEnd)}) · zone in last run ${z.join(',')} · heat ${heat.join(',')}`);
      }
      const dayAt = (frac) => cs.map((c) => { const r = c.rows.find((x) => x.spentTotal >= frac * c.shopTotal); return r ? r.day : '>' + days; });
      console.log(`   shop (${cs[0].shopTotal}) 50 % spent on day ${dayAt(0.5).join(',')} · 80 % on day ${dayAt(0.8).join(',')}`);
      const r1 = cs.map((c) => c.rows[0]);
      console.log(`   run 1: kept ${r1.map((r) => r.runKept).join(',')} · ach ${r1.map((r) => r.ach).join(',')} · mis ${r1.map((r) => r.mis).join(',')} · boss ${r1.map((r) => (r.bossKilled ? 'K' : r.reachedBoss ? 'x' : '-')).join('')}`);
    }
  console.log(`${jobs.length} careers, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
}
