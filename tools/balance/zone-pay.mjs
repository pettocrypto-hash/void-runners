// tools/balance: what a zone pays (2.1, PLAN-2.1.md §4). User feedback 04.12.2026: nobody should stay in zone 1 to
// farm credits, the later zones must be worth the move, and heat must not be filled up in zone 1.
// For every meta level × zone × heat it plays two policies – extract at the 3rd portal ('p3') and stay for the zone
// boss ('full') – and reports the kept credits per minute of play (sum kept / sum time, like tests/sim.test.mjs),
// how often the run was extracted and how the zone boss went. Heats per zone: 0, the cap of the zone before (the
// heat a player arrives with) and the zone's own cap (CONFIG.zones[i].heatMax).
// Usage: node zone-pay.mjs seeds=8 metas=none,mid,strong,max modes=lag [step=0.1,0.05] [cm=1,1.5,2.2,3] [caps=3,5,7,10]
//        [hc=0.15] [xp=1,1.3,1.7,2.3] [zones=0,1,2,3] [heats=0] [ab=0] [json=1]
// heats = the same heats for every zone (capped by the simulation); ab=0 plays without abilities, ab=1 always with
// them (default: with them unless meta none) – 'modes=bot ab=0 heats=0 metas=mid' is the zone gate of tests/sim.test.mjs.
// step / cm / caps / hc / xp change the imported CONFIG in the worker's memory only (to compare variants).
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { load, runOne, pool, workerLimit } from './lib.mjs';

// ≈ 2k credits of upgrades (tests/sim.test.mjs MID_META): what a player owns when zone 2 / 3 opens
const MID_META = { add: { armor: 1 }, pct: { maxHp: 0.16, damage: 0.12, moveSpeed: 0.08, cooldown: -0.08 } };
// a fully bought shop (tests/sim.test.mjs MAX_META)
const MAX_META = {
  add: { armor: 3, regen: 0.6, crit: 0.15 },
  pct: { maxHp: 0.4, damage: 0.3, moveSpeed: 0.2, cooldown: -0.2, magnet: 0.6, area: 0.25, xpGain: 0.3, creditGain: 0.4, luck: 0.4, abilityCooldown: -0.2 },
  rerolls: 3,
  revives: 1,
  retention: 0.2,
};
// about half a shop: between the two (no revive yet, the vault half filled)
const STRONG_META = {
  add: { armor: 2, regen: 0.3, crit: 0.08 },
  pct: { maxHp: 0.28, damage: 0.21, moveSpeed: 0.14, cooldown: -0.14, magnet: 0.3, area: 0.12, xpGain: 0.15, creditGain: 0.2, luck: 0.2, abilityCooldown: -0.1 },
  rerolls: 1,
  retention: 0.1,
};
const METAS = { none: null, mid: MID_META, strong: STRONG_META, max: MAX_META };

function applyOverrides(C, o) {
  if (o.step) {
    C.zoneStep.hp = o.step[0];
    C.zoneStep.damage = o.step[1] ?? o.step[0] / 2;
  }
  if (o.cm) o.cm.forEach((v, i) => (C.zones[i].creditMul = v));
  if (o.xp) o.xp.forEach((v, i) => (C.zones[i].xpMul = v));
  if (o.caps) o.caps.forEach((v, i) => (C.zones[i].heatMax = v));
  if (o.hc !== undefined) C.heat.credits = o.hc;
}

if (!isMainThread) {
  const env = await load();
  applyOverrides(env.CONFIG, workerData.over);
  const j = workerData;
  const r = runOne(env, { seed: j.seed, mode: j.mode, zone: j.zone, heat: j.heat, meta: METAS[j.metaName], abilities: j.ab ?? j.metaName !== 'none', extractAt: j.policy === 'p3' ? 3 : 0, cap: 900 });
  parentPort.postMessage({ outcome: r.outcome, time: r.time, kept: r.creditsKept, reachedBoss: r.reachedBoss, bossKilled: r.bossKilled, level: r.level, heat: r.summary.heat });
} else {
  const args = Object.fromEntries(process.argv.slice(2).map((a) => a.split('=')));
  const nums = (s) => (s ? s.split(',').map(Number) : undefined);
  const seeds = +(args.seeds || 8);
  const metas = (args.metas || 'none,mid,strong,max').split(',');
  const modes = (args.modes || 'lag').split(',');
  const over = { step: nums(args.step), cm: nums(args.cm), caps: nums(args.caps), xp: nums(args.xp), hc: args.hc !== undefined ? +args.hc : undefined };
  const ab = args.ab !== undefined ? args.ab === '1' : undefined;
  const heatList = nums(args.heats);
  const env = await load();
  applyOverrides(env.CONFIG, over);
  const C = env.CONFIG;
  const capOf = (z) => (typeof C.zones[z].heatMax === 'number' ? C.zones[z].heatMax : C.heat.max);
  const zones = nums(args.zones) || C.zones.map((_, i) => i);
  const cells = [];
  for (const z of zones) {
    const heats = heatList || [...new Set([0, z > 0 ? capOf(z - 1) : 0, capOf(z)])];
    for (const heat of heats) cells.push({ zone: z, heat });
  }
  const jobs = [];
  for (const metaName of metas) for (const mode of modes) for (const c of cells) for (const policy of ['p3', 'full']) for (let i = 0; i < seeds; i++) jobs.push({ seed: `zp-${c.zone}-${i}`, mode, metaName, policy, zone: c.zone, heat: c.heat, over, ab });
  const t0 = Date.now();
  const res = await pool(new URL(import.meta.url), jobs, workerLimit(args.workers), Worker);
  const f = (v, d = 0) => (v === null || !Number.isFinite(v) ? '–' : v.toFixed(d));
  console.log(
    `zone-pay: step hp ${C.zoneStep.hp} / damage ${C.zoneStep.damage} · creditMul ${C.zones.map((z) => z.creditMul).join(' / ')} · caps ${C.zones.map((_, i) => capOf(i)).join(' / ')} · ` +
      `heat.credits ${C.heat.credits} · xpMul ${C.zones.map((z) => z.xpMul).join(' / ')} · ${seeds} seeds`,
  );
  const rows = [];
  for (const metaName of metas)
    for (const mode of modes) {
      console.log(`\n== meta ${metaName}, bot ${mode} ==  (kept credits per minute; ext = extracted, boss = beaten / reached)`);
      for (const c of cells) {
        const row = { meta: metaName, mode, zone: c.zone, heat: c.heat };
        for (const policy of ['p3', 'full']) {
          const rs = res.filter((_, i) => jobs[i].metaName === metaName && jobs[i].mode === mode && jobs[i].zone === c.zone && jobs[i].heat === c.heat && jobs[i].policy === policy);
          const time = rs.reduce((a, r) => a + r.time, 0);
          row[policy] = {
            cpm: time > 0 ? rs.reduce((a, r) => a + r.kept, 0) / (time / 60) : null,
            ext: rs.filter((r) => r.outcome === 'extracted').length,
            n: rs.length,
            boss: rs.filter((r) => r.bossKilled).length,
            reached: rs.filter((r) => r.reachedBoss).length,
            secs: time / Math.max(1, rs.length),
            keptRun: rs.reduce((a, r) => a + r.kept, 0) / Math.max(1, rs.length),
          };
        }
        row.best = Math.max(row.p3.cpm ?? 0, row.full.cpm ?? 0);
        rows.push(row);
        console.log(
          `${C.zones[c.zone].name.padEnd(14)} heat ${String(c.heat).padStart(2)} · p3 ${f(row.p3.cpm).padStart(5)}/min (ext ${row.p3.ext}/${row.p3.n}, ${f(row.p3.keptRun)} per run) · ` +
            `full ${f(row.full.cpm).padStart(5)}/min (ext ${row.full.ext}/${row.full.n}, boss ${row.full.boss}/${row.full.reached}, ${f(row.full.keptRun)} per run, ${f(row.full.secs)} s) · best ${f(row.best)}`,
        );
      }
    }
  if (args.json) console.log(JSON.stringify(rows));
  console.log(`\n${jobs.length} runs, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
}
