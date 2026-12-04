// tools/balance: where a player's credits come from (2.1, user question 04.12.2026: "eventuell verdient man im
// Run zu viel" – do the runs pay too much next to login bonus, missions, daily, achievements, pass and mining?).
// A fresh profile plays `days` days of `runs` runs with the real src/game (bot modes) and the real src/meta:
// login bonus, mining (one claim per session), missions, achievements, applyRunResult (heat, zone unlocks), the
// free pass track (claimed every evening), cheapest-first upgrades and then Kernboost. The daily challenge is
// not played: its reward (CONFIG.daily.reward + passXp) is credited once a day, and „Stammgast" on day 7.
// Not modelled: the weekly challenge (≤ 500 credits a week), the premium pass, runner / weapon / ability / skin
// purchases, the free mission swap, interstitials.
// Policies: 'full' = every run stays for the zone boss; 'p3' = every run extracts at the 3rd portal; 'smart' =
// while the boss of the highest zone is unbeaten every other run tries it, afterwards three of four runs extract
// at the 3rd portal. Zone: always the highest unlocked one.
// Usage: node income-mix.mjs profiles=3 days=30 runs=4 modes=lag,lagmix,lagrand policy=smart [double=1] [mine=2]
//        [step=0.1,0.05] [cm=1,1.5,2.2,3] [caps=3,5,7,10] [hc=0.1] [rw=1,1.5,2.2,3] [workers=9] [verbose=1]
// double=1: CREDITS VERDOPPELN after every run but the first (a player who watches every video, or owns
// Werbefrei). mine=2: two sessions a day, ten hours apart, each with a mining claim.
// step / cm / caps / hc change the imported CONFIG in the worker's memory only ('step=0,0 caps=10,10,10,10
// hc=0.25' is the 2.0.4 world: no zone step, no heat cap, heat pays +25 % a level).
// rw = CONFIG.zones[i].rewardMul (2.1, decision 11: login bonus, daily reward and missions pay × the factor of
// the highest unlocked zone – meta/shop.js zoneReward; until 04.12.2026 a what-if of this harness). 'rw=1,1,1,1
// hc=0.15' is the 2.1 build before the decision.
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { load, runOne, med, pool, workerLimit, REPO } from './lib.mjs';

const DAY = 86400000;
const HOUR = 3600000;
const NOW = Date.UTC(2026, 11, 4, 8, 0); // 04.12.2026 09:00 CET
const WINDOWS = [
  [1, 1],
  [2, 3],
  [4, 7],
  [8, 14],
  [15, 21],
  [22, 30],
  [31, 45],
  [46, 60],
];

function applyOverrides(C, o) {
  if (o.step) {
    C.zoneStep.hp = o.step[0];
    C.zoneStep.damage = o.step[1] ?? o.step[0] / 2;
  }
  if (o.cm) o.cm.forEach((v, i) => (C.zones[i].creditMul = v));
  if (o.caps) o.caps.forEach((v, i) => (C.zones[i].heatMax = v));
  if (o.hc !== undefined) C.heat.credits = o.hc;
  if (o.rw) o.rw.forEach((v, i) => (C.zones[i].rewardMul = v));
}

function buyAll(env, profile) {
  const { CONFIG, M } = env;
  let spent = 0;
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
  }
  // the endless sink once every upgrade is bought
  for (let guard = 0; guard < 50; guard++) {
    const c = M.shop.canBuyOverclock(profile);
    if (!c || !c.ok) break;
    const before = M.shop.creditsOf(profile);
    const r = M.shop.buyOverclock(profile);
    if (!r || !r.ok) break;
    spent += before - M.shop.creditsOf(profile);
  }
  return spent;
}

async function career(job) {
  const env = await load();
  const imp = (p) => import(pathToFileURL(join(REPO, p)).href);
  const pass = await imp('src/meta/battlepass.js');
  const rewards = await imp('src/meta/rewards.js');
  applyOverrides(env.CONFIG, job.over);
  const { M, CONFIG: C } = env;
  const credits = () => M.shop.creditsOf(profile);
  const shopTotal = Object.values(C.shop.upgrades).reduce((a, u) => a + u.cost.reduce((x, y) => x + y, 0), 0);
  const profile = M.profile.defaultProfile(NOW);
  M.progression.refreshMeta(profile, NOW);
  const beaten = C.zones.map(() => false);
  const days = [];
  let spentTotal = 0;
  let runNo = 0;
  for (let d = 0; d < job.days; d++) {
    const dayStart = NOW + d * DAY;
    M.progression.refreshMeta(profile, dayStart);
    const row = { day: d + 1, run: 0, dbl: 0, ach: 0, mis: 0, other: 0, login: 0, mining: 0, daily: 0, pass: 0, secs: 0, deaths: 0, bossKills: 0, runs: [] };
    let b = credits();
    M.login.claimLogin(profile, dayStart);
    row.login = credits() - b;
    b = credits();
    M.mining.claimMining(profile, dayStart);
    row.mining = credits() - b;
    // the daily challenge, not played here: its reward once a day, and „Stammgast" (7 days) by hand
    b = credits();
    rewards.grantReward(profile, { credits: M.shop.zoneReward(profile, C.daily.reward), passXp: C.daily.passXp }, dayStart);
    row.daily = credits() - b;
    if (d === 6) {
      const a = C.achievements.find((x) => x.id === 'daily7');
      b = credits();
      rewards.grantReward(profile, { credits: a.reward.credits }, dayStart);
      row.ach += credits() - b;
    }
    let now = dayStart + 60000;
    for (let k = 0; k < job.runs; k++) {
      if (job.mine === 2 && k === Math.ceil(job.runs / 2)) {
        now = Math.max(now, dayStart + 10 * HOUR);
        b = credits();
        M.mining.claimMining(profile, now);
        row.mining += credits() - b;
        now += 60000;
      }
      const zone = Math.max(0, (profile.zonesUnlocked | 0) - 1);
      M.shop.selectZone(profile, zone);
      const meta = M.shop.computeMetaBonuses(profile);
      const locked = M.shop.runLockedAbilities(profile, false);
      let full;
      if (job.policy === 'full') full = true;
      else if (job.policy === 'p3') full = false;
      else full = beaten[zone] ? k % 4 === 0 : k % 2 === 0;
      const seed = `inc-${job.idx}-${d}-${k}`;
      const r = runOne(env, { seed, runId: `run:${seed}`, mode: job.mode, zone, heat: profile.heat, meta, locked, abilities: locked.length < 3, extractAt: full ? 0 : 3, extractFinal: true, cap: 900 });
      now += r.time * 1000 + 60000;
      const reward = M.progression.applyRunResult(profile, r.summary, { now });
      if (r.bossKilled) beaten[zone] = true;
      const ach = reward.achievements.reduce((s, a) => s + (a.reward && a.reward.credits ? a.reward.credits : 0), 0);
      const mis = reward.missions.reduce((s, m) => s + (m.reward || 0), 0);
      let dbl = 0;
      if (job.double && runNo > 0) {
        const out = M.progression.applyAdDouble(profile, reward, { ad: true });
        dbl = out.ok ? out.credits : 0;
        // an achievement the doubled credits unlocked
        row.ach += (out.achievements || []).reduce((s, a) => s + (a.reward && a.reward.credits ? a.reward.credits : 0), 0);
      }
      runNo++;
      row.run += reward.credits;
      row.dbl += dbl;
      row.ach += ach;
      row.mis += mis;
      row.other += reward.bonusCredits - ach - mis;
      row.secs += r.time;
      if (r.outcome !== 'extracted') row.deaths++;
      if (r.bossKilled) row.bossKills++;
      row.runs.push({ zone, heat: r.summary.heat, full, outcome: r.outcome, time: r.time, kept: reward.credits });
      spentTotal += buyAll(env, profile);
    }
    // the free pass track, claimed in the evening
    b = credits();
    pass.claimPass(profile, now, null, 'free');
    row.pass = credits() - b;
    spentTotal += buyAll(env, profile);
    row.zone = Math.max(0, (profile.zonesUnlocked | 0) - 1);
    row.heat = profile.heat;
    row.spentTotal = spentTotal;
    row.balance = credits();
    row.overclock = M.shop.overclockLevel(profile);
    days.push(row);
  }
  return { idx: job.idx, mode: job.mode, days, shopTotal };
}

if (!isMainThread) {
  parentPort.postMessage(await career(workerData));
} else {
  const args = Object.fromEntries(process.argv.slice(2).map((a) => a.split('=')));
  const nums = (s) => (s ? s.split(',').map(Number) : undefined);
  const profiles = +(args.profiles || 3);
  const days = +(args.days || 30);
  const runs = +(args.runs || 4);
  const modes = (args.modes || 'lag,lagmix,lagrand').split(',');
  const policy = args.policy || 'smart';
  const double = args.double === '1';
  const mine = +(args.mine || 1);
  const rw = nums(args.rw);
  const over = { step: nums(args.step), cm: nums(args.cm), caps: nums(args.caps), hc: args.hc !== undefined ? +args.hc : undefined, rw };
  const env = await load();
  applyOverrides(env.CONFIG, over);
  const C = env.CONFIG;
  const jobs = [];
  for (const mode of modes) for (let i = 0; i < profiles; i++) jobs.push({ idx: i, mode, days, runs, policy, double, mine, over });
  const t0 = Date.now();
  const res = await pool(new URL(import.meta.url), jobs, workerLimit(args.workers), Worker);
  const f = (v) => String(Math.round(v)).padStart(6);
  console.log(
    `income-mix: step hp ${C.zoneStep.hp} / damage ${C.zoneStep.damage} · creditMul ${C.zones.map((z) => z.creditMul).join(' / ')} · ` +
      `caps ${C.zones.map((z) => (typeof z.heatMax === 'number' ? z.heatMax : C.heat.max)).join(' / ')} · heat.credits ${C.heat.credits} · ` +
      `${profiles} profiles × ${days} days × ${runs} runs · policy ${policy}${double ? ' · every run doubled' : ''}${mine === 2 ? ' · two mining claims a day' : ''}${rw ? ` · rewards × ${rw.join(' / ')} by zone` : ''}`,
  );
  const out = [];
  for (const mode of modes) {
    const cs = res.filter((c) => c.mode === mode);
    console.log(`\n== ${mode} ==  credits per day (median of the profiles' averages); rewards = login + mining + daily + missions + pass (+ one-time achievements apart)`);
    console.log('  days      runs  (x2 ad) | login mining  daily missns   pass | rewards  runs:rew | achievm | min/day deaths | zone heat | spent so far');
    for (const [from, to] of WINDOWS) {
      if (from > days) break;
      const last = Math.min(to, days);
      const avg = (key) => med(cs.map((c) => {
        const rs = c.days.filter((x) => x.day >= from && x.day <= last);
        return rs.reduce((s, x) => s + x[key], 0) / rs.length;
      }));
      const run = avg('run');
      const rec = { mode, from, to: last, run, dbl: avg('dbl'), login: avg('login'), mining: avg('mining'), daily: avg('daily'), mis: avg('mis'), pass: avg('pass'), ach: avg('ach'), other: avg('other'), secs: avg('secs'), deaths: avg('deaths') };
      rec.rewards = rec.login + rec.mining + rec.daily + rec.mis + rec.pass;
      const ends = cs.map((c) => c.days[last - 1]);
      rec.zone = ends.map((x) => x.zone + 1).join(',');
      rec.heat = ends.map((x) => x.heat).join(',');
      rec.spent = med(ends.map((x) => x.spentTotal));
      out.push(rec);
      console.log(
        `  ${String(from).padStart(2)}–${String(last).padEnd(2)}  ${f(run)}  ${f(rec.dbl)}  | ${f(rec.login)} ${f(rec.mining)} ${f(rec.daily)} ${f(rec.mis)} ${f(rec.pass)} | ${f(rec.rewards)}   ${(run / Math.max(1, rec.rewards)).toFixed(1).padStart(5)}:1 | ${f(rec.ach)}  | ` +
          `${(rec.secs / 60).toFixed(1).padStart(6)} ${rec.deaths.toFixed(1).padStart(6)} | ${rec.zone.padEnd(5)} ${rec.heat.padEnd(8)} | ${f(rec.spent)}`,
      );
    }
    const sum = (key) => med(cs.map((c) => c.days.reduce((s, x) => s + x[key], 0)));
    const run = sum('run');
    const rew = sum('login') + sum('mining') + sum('daily') + sum('mis') + sum('pass');
    const ach = sum('ach');
    const total = run + sum('dbl') + rew + ach + sum('other');
    const pct = (v) => `${Math.round((100 * v) / Math.max(1, total))} %`;
    console.log(
      `  all ${days} days: runs ${Math.round(run)} (${pct(run)})${double ? ` + doubled ${Math.round(sum('dbl'))} (${pct(sum('dbl'))})` : ''} · recurring rewards ${Math.round(rew)} (${pct(rew)}) · ` +
        `achievements ${Math.round(ach)} (${pct(ach)}) · other ${Math.round(sum('other'))} · total ${Math.round(total)}`,
    );
    const dayAt = (frac) => cs.map((c) => {
      const r = c.days.find((x) => x.spentTotal >= frac * c.shopTotal);
      return r ? r.day : '>' + days;
    });
    console.log(`  upgrades (${cs[0].shopTotal}): 50 % bought on day ${dayAt(0.5).join(',')} · 100 % on day ${dayAt(1).join(',')} · Kernboost at the end ${cs.map((c) => c.days[c.days.length - 1].overclock).join(',')}`);
    if (args.verbose === '1') for (const c of cs) for (const x of c.days) console.log(mode, c.idx, JSON.stringify(x));
  }
  if (args.json) console.log(JSON.stringify(out));
  console.log(`\n${jobs.length} careers, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
}
