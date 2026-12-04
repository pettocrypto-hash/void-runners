// tools/balance: first encounter with a zone boss. Fresh run (no extraction before the boss; the golden
// portal after a kill), VEX, heat 0 unless given. Reports per patch × mode × meta: reached the boss,
// beat it, fight length, HP the boss had left when the player died.
// Usage: node boss-rate.mjs seeds=16 modes=bot,lag,lagrand patches=base,recA metas=none,mid zone=0 heat=0
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { load, runOne, applyPatch, med, range, pool, workerLimit } from './lib.mjs';

// ≈ 2k credits of upgrades (tests/sim.test.mjs MID_META): what a player owns when zone 2/3 opens
const MID_META = { add: { armor: 1 }, pct: { maxHp: 0.16, damage: 0.12, moveSpeed: 0.08, cooldown: -0.08 } };
// a fully bought shop (tests/sim.test.mjs MAX_META), abilities at level 1 unless maxab3
const MAX_META = { add: { armor: 3, regen: 0.6, crit: 0.15 }, pct: { maxHp: 0.4, damage: 0.3, moveSpeed: 0.2, cooldown: -0.2, magnet: 0.6, area: 0.25, xpGain: 0.3, creditGain: 0.4, luck: 0.4, abilityCooldown: -0.2, hazardDamage: -0.3, bossDamage: 0.3 }, rerolls: 3, revives: 1, retention: 0.2, weapons: ['railgun', 'mines'] };
const METAS = { none: null, mid: MID_META, max: MAX_META, maxab3: { ...MAX_META, abilities: { nova: 3, dash: 3, storm: 3 } } };

if (!isMainThread) {
  const env = await load();
  applyPatch(env.CONFIG, workerData.patch);
  const r = runOne(env, { ...workerData, meta: METAS[workerData.metaName] });
  delete r.summary;
  parentPort.postMessage(r);
} else {
  const args = Object.fromEntries(process.argv.slice(2).map((a) => a.split('=')));
  const seeds = +(args.seeds || 16);
  const modes = (args.modes || 'bot,lag,lagrand').split(',');
  const patches = (args.patches || 'base').split(',');
  const metas = (args.metas || 'none').split(',');
  const zone = +(args.zone || 0);
  const heat = +(args.heat || 0);
  const limit = workerLimit(args.workers);
  const abFlags = (args.ab || '0').split(',').map((v) => v === '1');
  const locked = args.lock ? args.lock.split(',') : undefined;
  const extractAt = +(args.extractAt || 0); // 3 = extract at the 3rd portal (3:00), like the economy gate's late runs // e.g. lock=dash,storm: NOVA only
  const jobs = [];
  for (const patch of patches) for (const metaName of metas) for (const mode of modes) for (const abilities of abFlags) for (let i = 0; i < seeds; i++) jobs.push({ seed: `br-${zone}-${i}`, mode, patch, metaName, zone, heat, abilities, locked, extractAt, extractFinal: true, cap: 900 });
  const t0 = Date.now();
  const res = await pool(new URL(import.meta.url), jobs, limit, Worker);
  const out = [];
  for (const patch of patches)
    for (const metaName of metas)
      for (const mode of modes) for (const abilities of abFlags) {
        const rs = res.filter((r, i) => jobs[i].patch === patch && jobs[i].metaName === metaName && jobs[i].mode === mode && jobs[i].abilities === abilities);
        const reached = rs.filter((r) => r.reachedBoss);
        const won = rs.filter((r) => r.bossKilled);
        const lost = reached.filter((r) => !r.bossKilled);
        const row = {
          patch, meta: metaName, mode, abilities, zone, heat, n: rs.length,
          reached: reached.length, won: won.length,
          winOfReached: reached.length ? Math.round((100 * won.length) / reached.length) : null,
          killSecsMed: med(won.map((r) => r.killSecs)), killSecs: range(won.map((r) => r.killSecs)),
          lostBossHpLeft: lost.map((r) => r.bossHpLeft).join(' '),
          diedBeforeBossAt: rs.filter((r) => !r.reachedBoss).map((r) => r.time).join(' '),
          hpAtBossMed: med(reached.map((r) => r.hpAtBoss)), levelAtBossMed: med(reached.map((r) => r.levelAtBoss)),
          firstMiniMed: med(rs.map((r) => r.firstMini)),
          survivalMed: med(rs.map((r) => r.time)),
          keptMed: med(rs.map((r) => r.creditsKept)),
        };
        out.push(row);
        console.log(JSON.stringify(row));
      }
  console.log(`${jobs.length} runs, ${((Date.now() - t0) / 1000).toFixed(0)} s, ${limit} workers`);
}
