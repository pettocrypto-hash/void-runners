// Headless simulation tests (node --test): bot runs over many seeds, determinism, daily-seed
// stability, idle death, performance per step, API/contract checks and a gated balance report.
// Stage 2: portals/extraction, bosses, chests, arsenal weapons, MetaBonuses, abandonRun, boss
// fight durations and the credit curve.
// Stage 3: daily runs identical on every screen (fixed aim frame), meta/heat ignored in the daily,
// deathContext, rewarded rerolls, skins, the arsenal DPS benchmark gate and a content report (daily
// score parts, pass XP per run, mission tiers and pass pacing).
// Stage 4: heat still challenges a maxed shop with 20 Kernboost levels (top zone, max heat).
// Long runs execute in parallel worker threads (this same file, see runJob) to keep the suite fast.
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { availableParallelism } from 'node:os';

const DT = 1 / 60;
const VIEW = { w: 400, h: 760 }; // perf, determinism, idle and unit checks
// Balance runs use the shipped setup: a 390×844 phone (browser-check default), which main.js turns
// into world.view 400 × 865.6. Spawning, recycling and portals use CONFIG.view.simWidth/simHeight.
const PHONE_VIEW = { w: 400, h: 866 };
const BAL_CAP = 900; // s: every modelled player has to be dead by 15:00 (runs end)
const LAG_EVERY = 12; // 'lag' players re-decide only every 12 steps (0.2 s reaction)
const NO_EXTRACT = { extractAt: 0, extractFinal: false };
// A fully bought meta shop (CONFIG.shop.upgrades at max level, no Kernboost levels), see the
// meta-profile balance gate. 2.0 Phase 6: + Spezialkern, Blitzableiter, Bossbrecher (the bot fires no
// abilities here, so abilityCooldown changes nothing; hazards and bosses do).
const MAX_META = {
  add: { armor: 3, regen: 0.6, crit: 0.15 },
  pct: {
    maxHp: 0.4, damage: 0.3, moveSpeed: 0.2, cooldown: -0.2, magnet: 0.6, area: 0.25, xpGain: 0.3, creditGain: 0.4, luck: 0.4,
    abilityCooldown: -0.2, hazardDamage: -0.3, bossDamage: 0.3,
  },
  rerolls: 3,
  revives: 1,
  retention: 0.2,
  weapons: ['railgun', 'mines'],
};
// Stage 4: Kernboost levels on top of MAX_META for the heat gate (a regular player after ≈ 3 months)
const OC_LEVEL = 20;
// About 2k credits of upgrades (2 levels of HP, damage, speed, cooldown + 1 armor): a player who
// just unlocked zone 2 or 3. Zone balance gate: see 'balance: zones 2/3 …'.
const MID_META = { add: { armor: 1 }, pct: { maxHp: 0.16, damage: 0.12, moveSpeed: 0.08, cooldown: -0.08 } };
const ZONE_POLICIES = [
  { extractAt: 3, extractFinal: true }, // extract at the 3rd portal (3:00)
  { extractAt: 0, extractFinal: true }, // full run: only the golden final portal after the zone boss
];
const ZONE_SEEDS = 12;
// 2.0.1: the full runs of zones 2+ carry the JÄGER and zone-boss gates – 12 seeds measured them too
// roughly for a bound that is both stable and tight (see 'balance: zones 2/3 …'). ≈ +40 % CPU for the file.
const ZONE_GATE_SEEDS = 36;
// Stage 3: daily-challenge screens (360×640, 390×844 and 430×932 CSS px phones → world.view)
const DAILY_VIEWS = [
  { w: 400, h: 710 },
  { w: 400, h: 866 },
  { w: 400, h: 933 },
];
// Arsenal benchmark (single weapon at level 5 / evolved, god mode, bot movement): crowd = the
// director's horde of minute 3, boss = a JÄGER with endless HP and no horde.
const BENCH = { seeds: 6, warm: 6, measure: 30, crowdAt: 180, ids: ['plasma', 'chain', 'railgun', 'mines'] };
const gameUrl = new URL('../src/game/index.js', import.meta.url).href;
const configUrl = new URL('../src/config.js', import.meta.url).href;

// ---------------------------------------------------------------------------------------------
// Simulation job (runs in workers and, for perf/determinism checks, in the main thread)

function finite(v) {
  return typeof v === 'number' && Number.isFinite(v);
}

function checkWorld(world) {
  const p = world.player;
  if (!finite(p.x) || !finite(p.y) || !finite(p.hp) || !finite(p.vx) || !finite(p.vy)) return `player not finite @${world.time.toFixed(2)}`;
  const pools = [
    ['enemies', world.enemies],
    ['bullets', world.bullets],
    ['enemyBullets', world.enemyBullets],
    ['pickups', world.pickups],
  ];
  for (const [name, pool] of pools) {
    if (pool.count > pool.capacity || pool.items.length !== pool.capacity) return `${name} over capacity`;
    for (let i = 0; i < pool.count; i++) {
      const o = pool.items[i];
      if (!o.alive) continue;
      if (!finite(o.x) || !finite(o.y)) return `${name} position not finite @${world.time.toFixed(2)}`;
      if (name === 'enemies' && (!finite(o.hp) || !finite(o.vx) || !finite(o.vy) || !finite(o.r))) return `enemy state not finite @${world.time.toFixed(2)}`;
      if (name === 'pickups' && !finite(o.value)) return `pickup value not finite`;
    }
  }
  for (const w of world.weapons) {
    for (const o of w.orbs) if (!finite(o.x) || !finite(o.y)) return `orb not finite @${world.time.toFixed(2)}`;
  }
  const pt = world.portal;
  if (pt !== null && (!finite(pt.x) || !finite(pt.y) || !finite(pt.charge) || pt.charge < 0 || pt.charge > 1)) return 'portal state invalid';
  const bb = world.bossBar;
  if (bb !== null && (!finite(bb.hp) || !finite(bb.maxHp) || bb.hp < 0 || bb.hp > bb.maxHp)) return 'boss bar invalid';
  if (world.events.dropped > 0) return 'event queue overflow';
  return null;
}

/** Small xorshift32 for the 'lagrand' player's card picks (independent of every sim stream). */
function pickRng(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619) >>> 0;
  let s = h || 1;
  return () => {
    s ^= s << 13;
    s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5;
    s >>>= 0;
    return s / 4294967296;
  };
}

/**
 * Arsenal benchmark of one weapon: DPS alone at level 5 and evolved (no passives), crowd and boss.
 * job: { mode: 'dps', weapon } → { mode, weapon, crowd: [L5, evolved], boss: [L5, evolved], error }
 */
function benchWeapon(G, id, evolved, scen, seed) {
  const w = G.createWorld({ seed, view: PHONE_VIEW, meta: { weapons: ['railgun', 'mines'] } });
  w.debug.god = true;
  w.bot = { ...NO_EXTRACT };
  w.xpToNext = 1e12; // no level-up screens
  if (scen === 'crowd') G.cheats.skipTime(w, BENCH.crowdAt);
  else w.director.acc = -1e9; // the boss alone
  w.nextPortalAt = 1e9;
  w.nextMiniBossAt = 1e9;
  w.bossState.zoneSpawned = true;
  G.cheats.maxWeapons(w, evolved); // evolves without adding the evolution passive
  w.weapons = w.weapons.filter((x) => x.id === id);
  if (scen === 'boss') {
    const b = G.cheats.spawnBoss(w, 'mini');
    b.hp = b.maxHp = 1e8;
  }
  const input = { mx: 0, my: 0 };
  const wp = w.weapons[0];
  const warm = Math.round(BENCH.warm / DT);
  const steps = warm + Math.round(BENCH.measure / DT);
  let d0 = 0;
  for (let i = 0; i < steps; i++) {
    if (i === warm) d0 = wp.damage;
    G.botInput(w, input);
    G.stepWorld(w, DT, input);
    w.events.clear();
  }
  if (w.state !== 'playing') throw new Error(`benchmark ${id} left state playing (${w.state})`);
  return (wp.damage - d0) / BENCH.measure;
}

function runDpsJob(job, G) {
  const out = { mode: 'dps', weapon: job.weapon, crowd: [0, 0], boss: [0, 0], error: null };
  try {
    for (const scen of ['crowd', 'boss']) {
      for (let tier = 0; tier < 2; tier++) {
        let sum = 0;
        for (let i = 0; i < BENCH.seeds; i++) sum += benchWeapon(G, job.weapon, tier === 1, scen, `arsenal-${i}`);
        out[scen][tier] = sum / BENCH.seeds;
      }
    }
  } catch (err) {
    out.error = `${err && err.stack ? err.stack : err}`;
  }
  return out;
}

/**
 * Runs one seed. job: { seed, characterId, view, maxTime, mode, god, timing, policy, zoneIndex, heat,
 * meta, daily, skin }
 * mode: 'bot' (botInput every step) | 'lag' (botInput every LAG_EVERY steps, input held in
 * between) | 'lagrand' (lag + uniformly random card picks) | 'idle' (no input) | 'script' (a fixed
 * input sequence: a wide circle, the same on every device) | 'dps' (arsenal benchmark).
 * policy: the bot's portal policy (world.bot, default: never extract); portal decisions use botPortal.
 * Returns metrics (HP lost per minute, visible enemies per 30 s, levels, boss fights, credits at
 * 1/2/3 min …) plus the RunSummary.
 */
export async function runJob(job, G = null) {
  if (G === null) G = await import(gameUrl);
  if (job.mode === 'dps') return runDpsJob(job, G);
  const view = job.view || VIEW;
  const world = G.createWorld({
    seed: job.seed,
    characterId: job.characterId || 'vex',
    view,
    zoneIndex: job.zoneIndex || 0,
    heat: job.heat || 0,
    meta: job.meta || null,
    runId: `run:${job.seed}`,
    daily: !!job.daily,
    skin: job.skin || null,
  });
  world.bot = { ...(job.policy || NO_EXTRACT) };
  if (job.god) world.debug.god = true;
  if (job.arsenal) {
    // stress: every weapon (arsenal included) maxed and evolved, difficulty of job.arsenal s
    G.cheats.maxWeapons(world, true);
    G.cheats.evolveAll(world);
    G.cheats.skipTime(world, job.arsenal);
  }
  const input = { mx: 0, my: 0 };
  const held = { mx: 0, my: 0 };
  const every = job.mode === 'lag' || job.mode === 'lagrand' ? LAG_EVERY : 1;
  const randomPick = job.mode === 'lagrand' ? pickRng(`cards:${job.seed}`) : null;
  let lagLeft = 0;
  const levelsAt = { 60: null, 120: null, 180: null, 240: null, 300: null, 360: null };
  const creditsAt = { 60: null, 120: null, 180: null, 240: null, 300: null };
  const evolutions = [];
  const bosses = []; // { kind, t0, dur | null }
  const times = job.timing ? new Float64Array(Math.ceil(job.maxTime / DT) + 10) : null;
  const hurtMin = new Float64Array(Math.ceil(job.maxTime / 60) + 1);
  const visSum = new Float64Array(Math.ceil(job.maxTime / 30) + 1);
  const visN = new Float64Array(Math.ceil(job.maxTime / 30) + 1);
  let taken = 0;
  let nTimes = 0;
  let peakEnemies = 0;
  let peakBullets = 0;
  let peakPickups = 0;
  let peakEnemyBullets = 0;
  let peakBossBullets = 0;
  let error = null;
  let picks = 0;
  let chestPicks = 0;
  let decisions = 0;
  let checksum = 0;
  try {
    let guard = 0;
    while (world.time < job.maxTime) {
      if (world.state === 'levelup') {
        if (++guard > 500) throw new Error('level-up loop does not terminate');
        const chest = world.choiceSource === 'chest';
        const before = chest ? world.pendingChests : world.pendingLevelUps;
        const idx = randomPick !== null ? Math.floor(randomPick() * world.levelChoices.length) : G.botChoose(world);
        const card = G.applyChoice(world, idx);
        if (!card) throw new Error('applyChoice returned null in levelup state');
        const after = chest ? world.pendingChests : world.pendingLevelUps;
        if (after !== before - 1) throw new Error(`${chest ? 'pendingChests' : 'pendingLevelUps'} not decremented`);
        if (card.kind === 'evolution') evolutions.push({ id: card.id, t: Math.round(world.time) });
        if (chest) chestPicks++;
        else picks++;
        continue;
      }
      if (world.state === 'portal') {
        if (++guard > 5) throw new Error('portal decision loop');
        if (!G.chooseExtraction(world, G.botPortal(world))) throw new Error('chooseExtraction refused in state portal');
        decisions++;
        continue;
      }
      guard = 0;
      if (world.state === 'dead' || world.state === 'extracted') break;
      if (world.state !== 'playing') throw new Error(`unexpected state ${world.state}`);
      if (job.mode === 'idle') {
        input.mx = 0;
        input.my = 0;
      } else if (job.mode === 'script') {
        const a = world.tick * 0.006; // a wide circle (≈ 17 s per lap)
        input.mx = Math.cos(a);
        input.my = Math.sin(a);
      } else {
        if (--lagLeft <= 0) {
          G.botInput(world, held);
          lagLeft = every;
        }
        input.mx = held.mx;
        input.my = held.my;
        input.ab = held.ab | 0; // 2.0.4: botInput sets 0 unless the policy says abilities: true
      }
      if (times !== null) {
        const t0 = performance.now();
        G.stepWorld(world, DT, input);
        times[nTimes++] = performance.now() - t0;
      } else {
        G.stepWorld(world, DT, input);
      }
      const ev = world.events;
      for (let i = 0; i < ev.count; i++) {
        const e = ev.items[i];
        if (e.type === 'spawnBoss') bosses.push({ kind: e.a, t0: Math.round(world.time), start: world.time, dur: null });
        else if (e.type === 'kill' && e.a & 6) {
          const kind = e.a & 4 ? 2 : 1;
          const b = bosses.find((x) => x.kind === kind && x.dur === null);
          if (b) b.dur = world.time - b.start;
        }
      }
      ev.clear();
      if (world.damageTaken !== taken) {
        hurtMin[Math.min(hurtMin.length - 1, Math.floor(world.time / 60))] += world.damageTaken - taken;
        taken = world.damageTaken;
      }
      if (world.enemies.count > peakEnemies) peakEnemies = world.enemies.count;
      if (world.bullets.count > peakBullets) peakBullets = world.bullets.count;
      if (world.pickups.count > peakPickups) peakPickups = world.pickups.count;
      if (world.enemyBullets.count > peakEnemyBullets) peakEnemyBullets = world.enemyBullets.count;
      if (world.bossState.bulletN > peakBossBullets) peakBossBullets = world.bossState.bulletN;
      if (world.tick % 5 === 0) {
        const bad = checkWorld(world);
        if (bad) throw new Error(bad);
      }
      if (world.tick % 30 === 0) {
        // enemies (partly) inside the visible view
        const p = world.player;
        const en = world.enemies;
        let vis = 0;
        for (let i = 0; i < en.count; i++) {
          const e = en.items[i];
          if (e.alive && Math.abs(e.x - p.x) < view.w * 0.5 + e.r && Math.abs(e.y - p.y) < view.h * 0.5 + e.r) vis++;
        }
        const b = Math.min(visSum.length - 1, Math.floor(world.time / 30));
        visSum[b] += vis;
        visN[b]++;
      }
      if (world.tick % 60 === 0) {
        const s = Math.round(world.time);
        if (s in levelsAt && levelsAt[s] === null) levelsAt[s] = world.level;
        if (s in creditsAt && creditsAt[s] === null) creditsAt[s] = Math.floor(world.credits);
        checksum = (checksum * 31 + Math.round(world.player.x * 100) + Math.round(world.player.y * 7) + world.enemies.count) % 1000000007;
      }
    }
  } catch (err) {
    error = `${err && err.stack ? err.stack : err}`;
  }
  let avgMs = 0;
  let p99Ms = 0;
  let maxMs = 0;
  if (times !== null && nTimes > 0) {
    const arr = Array.from(times.subarray(0, nTimes)).sort((a, b) => a - b);
    avgMs = arr.reduce((a, b) => a + b, 0) / nTimes;
    p99Ms = arr[Math.floor(nTimes * 0.99)];
    maxMs = arr[nTimes - 1];
  }
  const dmgShare = {};
  for (const w of world.weapons) dmgShare[w.id] = world.damageDealt > 0 ? w.damage / world.damageDealt : 0;
  const visible = [];
  for (let b = 0; b < visSum.length; b++) visible.push(visN[b] > 0 ? visSum[b] / visN[b] : null);
  return {
    seed: job.seed,
    characterId: world.characterId,
    mode: job.mode,
    maxTime: job.maxTime,
    error,
    state: world.state,
    time: world.time,
    level: world.level,
    kills: world.kills,
    credits: world.credits,
    picks,
    chestPicks,
    decisions,
    pending: world.pendingLevelUps,
    levelsAt,
    creditsAt,
    bosses,
    evolutions,
    peakEnemies,
    peakBullets,
    peakPickups,
    peakEnemyBullets,
    peakBossBullets,
    dmgShare,
    hurtMin: Array.from(hurtMin),
    visible,
    checksum,
    avgMs,
    p99Ms,
    maxMs,
    steps: nTimes,
    summary: G.getRunSummary(world),
  };
}

/**
 * Daily-seed stability probe: god mode, records for every director group the rngSpawn draw index at
 * which it starts, its tick and its type, and every rngEvents draw (tick + value: director events,
 * portal placement, boss spawns). mode: 'idle' | 'stopgo' (1 s right, 1 s stand) | 'bot'.
 */
function directorLog(G, seed, mode, seconds) {
  const w = G.createWorld({ seed, view: VIEW });
  w.debug.god = true;
  w.bot = { ...NO_EXTRACT };
  const rs = w.rngSpawn;
  let draws = 0;
  const next = rs.next.bind(rs);
  rs.next = () => {
    draws++;
    return next();
  };
  const weighted = rs.weighted.bind(rs);
  const log = { pos: [], ticks: [], types: [], events: [], portals: [], bosses: [] };
  rs.weighted = (mix) => {
    log.pos.push(draws);
    log.ticks.push(w.tick);
    const type = weighted(mix);
    log.types.push(type);
    return type;
  };
  const re = w.rngEvents;
  const reNext = re.next.bind(re);
  re.next = () => {
    const v = reNext();
    log.events.push(`${w.tick}:${v.toFixed(9)}`);
    return v;
  };
  const input = { mx: 0, my: 0 };
  while (w.time < seconds) {
    if (w.state === 'levelup') {
      G.applyChoice(w, 0);
      continue;
    }
    if (w.state === 'portal') {
      G.chooseExtraction(w, false);
      continue;
    }
    if (mode === 'bot') G.botInput(w, input);
    else {
      input.mx = mode === 'stopgo' && Math.floor(w.time) % 2 === 0 ? 1 : 0;
      input.my = 0;
    }
    G.stepWorld(w, DT, input);
    const px = w.player.x;
    const py = w.player.y;
    for (let i = 0; i < w.events.count; i++) {
      const e = w.events.items[i];
      // positions relative to the player (the world position follows the player, the draws do not)
      if (e.type === 'portalOpen' && e.a === 0) log.portals.push(`${w.tick}:${Math.round(e.x - px)},${Math.round(e.y - py)}`);
      if (e.type === 'spawnBoss') log.bosses.push(`${w.tick}:${e.ref}:${Math.round(e.x - px)},${Math.round(e.y - py)}`);
    }
    w.events.clear();
  }
  return log;
}

if (!isMainThread) {
  const result = await runJob(workerData);
  parentPort.postMessage(result);
} else {
  await mainTests();
}

// ---------------------------------------------------------------------------------------------
// Test suite (main thread only)

function runInWorkers(jobs) {
  const file = fileURLToPath(import.meta.url);
  const limit = Math.max(2, Math.min(jobs.length, availableParallelism() - 1));
  const results = new Array(jobs.length);
  let next = 0;
  return new Promise((resolve, reject) => {
    let active = 0;
    let done = 0;
    const launch = () => {
      while (active < limit && next < jobs.length) {
        const idx = next++;
        active++;
        const w = new Worker(file, { workerData: jobs[idx] });
        w.once('message', (r) => {
          results[idx] = r;
        });
        w.once('error', reject);
        w.once('exit', (code) => {
          active--;
          done++;
          if (code !== 0 && !results[idx]) return reject(new Error(`worker for ${jobs[idx].seed} exited with ${code}`));
          if (done === jobs.length) resolve(results);
          else launch();
        });
      }
    };
    launch();
  });
}

const median = (arr) => {
  const a = [...arr].sort((x, y) => x - y);
  return a.length ? a[Math.floor(a.length / 2)] : NaN;
};
const mean = (arr) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : NaN);
const fmt = (v, d = 1) => (v === null || v === undefined || Number.isNaN(v) ? '-' : Number(v).toFixed(d));
const alive = (rs) => rs.filter((r) => r.state !== 'dead' && r.state !== 'extracted').length;
// survival of one run; a run that reached its cap is printed as '>=cap', never as a plain result
const survival = (r) => (r.state === 'dead' ? fmt(r.time, 0) : `>=${r.maxTime}`);
/** Durations of the boss fights that started at t0 (± 1 s) and were won. */
const fights = (rs, kind, t0) => rs.flatMap((r) => r.bosses.filter((b) => b.kind === kind && Math.abs(b.t0 - t0) <= 1 && b.dur !== null).map((b) => b.dur));
const encounters = (rs, kind, t0) => rs.reduce((n, r) => n + r.bosses.filter((b) => b.kind === kind && Math.abs(b.t0 - t0) <= 1).length, 0);

/** Mean HP lost in minute m (index) over the runs still alive at that minute's start. */
function hurtPerMinute(rs, minutes) {
  const out = [];
  for (let m = 0; m < minutes; m++) {
    const live = rs.filter((r) => r.time >= m * 60);
    if (live.length === 0) break;
    out.push(`${fmt(mean(live.map((r) => r.hurtMin[m] || 0)), 0)}`);
  }
  return out.join(' / ');
}

function visiblePer30s(rs, buckets) {
  const out = [];
  for (let b = 0; b < buckets; b++) {
    const v = rs.map((r) => r.visible[b]).filter((x) => x !== null && x !== undefined);
    if (v.length === 0) break;
    out.push(fmt(mean(v), 0));
  }
  return out.join(' ');
}

function stepN(G, w, n, input = { mx: 0, my: 0 }, onEvent = null) {
  for (let i = 0; i < n && w.state === 'playing'; i++) {
    G.stepWorld(w, DT, input);
    if (onEvent) for (let k = 0; k < w.events.count; k++) onEvent(w.events.items[k]);
    w.events.clear();
  }
}

function aliveEnemies(w) {
  return w.enemies.items.slice(0, w.enemies.count).filter((e) => e.alive);
}

async function mainTests() {
  const { test } = await import('node:test');
  const assert = (await import('node:assert/strict')).default;
  const G = await import(gameUrl);
  const { CONFIG } = await import(configUrl);

  // Gating balance runs (zone 1, heat 0, no meta, never extracting): the bot (perfect reactions),
  // the bot re-deciding every 0.2 s, and that lag model with random card picks (weak builds).
  const balJob = (seed, mode, extra = {}) => ({ seed, characterId: 'vex', view: PHONE_VIEW, maxTime: BAL_CAP, mode, ...extra });
  const botJobs = [];
  const lagJobs = [];
  for (let i = 0; i < 24; i++) botJobs.push(balJob(`sim-${i}`, 'bot'));
  for (let i = 0; i < 12; i++) lagJobs.push(balJob(`sim-${i}`, 'lag'));
  const randJobs = [];
  for (let i = 0; i < 6; i++) randJobs.push(balJob(`rand-${i}`, 'lagrand'));
  // NOVA / KRAIT on the bot's seeds: median survival within ±20 % of VEX
  const sideJobs = [];
  for (const ch of ['nova', 'krait']) for (let i = 0; i < 16; i++) sideJobs.push({ ...balJob(`sim-${i}`, 'bot'), characterId: ch });
  // Full run: extract through the golden final portal after the zone boss (credit target)
  const fullJobs = [];
  for (let i = 0; i < 16; i++) fullJobs.push(balJob(`full-${i}`, 'bot', { policy: { extractAt: 0, extractFinal: true } }));
  // A fully bought meta shop: clearly stronger, but runs still end
  const metaJobs = [];
  for (let i = 0; i < 6; i++) metaJobs.push(balJob(`meta-${i}`, 'bot', { maxTime: 1500, meta: MAX_META }));
  const CHARS = ['vex', 'nova', 'krait'];
  const idleJobs = [];
  for (let i = 0; i < 6; i++) idleJobs.push({ seed: `idle-${i}`, characterId: CHARS[i % 3], maxTime: 240, mode: 'idle' });
  // determinism across isolates: the same seed in two different workers, with bosses, chests and
  // the bot extracting at the 3rd portal
  const detJob = { seed: 'det-A', characterId: 'vex', maxTime: 400, mode: 'bot', policy: { extractAt: 3, extractFinal: true } };
  const detJobs = [detJob, { ...detJob }];
  // Zones at a mid meta profile (what a player owns when zones 2/3 open), every zone on the same
  // seeds: extraction at the 3rd portal and the full run through the golden final portal (zones 2+: more
  // seeds, the JÄGER and zone-boss gates; zone 1 is only their credit baseline).
  const zoneJobs = [];
  for (let z = 0; z < CONFIG.zones.length; z++) {
    for (let p = 0; p < ZONE_POLICIES.length; p++) {
      const n = p === 1 && z > 0 ? ZONE_GATE_SEEDS : ZONE_SEEDS;
      for (let i = 0; i < n; i++) zoneJobs.push(balJob(`zone-${i}`, 'bot', { zoneIndex: z, meta: MID_META, policy: ZONE_POLICIES[p], pol: p }));
    }
  }
  // Late-game income against the shop prices: fully upgraded, max heat, extraction at the 3rd portal,
  // in the top zone – where a maxed player farms (creditMul 2.2; zone 1 kept only ≈ 0.43 × as much)
  const lateJobs = [];
  for (let i = 0; i < 6; i++) lateJobs.push(balJob(`late-${i}`, 'bot', { zoneIndex: CONFIG.zones.length - 1, heat: CONFIG.heat.max, meta: MAX_META, policy: { extractAt: 3, extractFinal: true }, maxTime: 240 }));
  // Stage 3 daily challenge: the same seed and inputs on three phone screens (bot through the zone
  // boss; a fixed input sequence) must give identical runs. 'ctl': a normal run on the smallest and
  // the tallest screen, for the report (auto-aim follows world.view there).
  const dailyJobs = [];
  for (const view of DAILY_VIEWS) {
    dailyJobs.push({ seed: 'daily-2026-11-03', characterId: 'vex', zoneIndex: 0, daily: true, view, maxTime: 330, mode: 'bot', policy: { extractAt: 0, extractFinal: true }, grp: 'bot' });
    dailyJobs.push({ seed: 'daily-2026-11-04', characterId: 'krait', zoneIndex: 1, daily: true, view, maxTime: 240, mode: 'script', grp: 'script' });
  }
  for (const view of [DAILY_VIEWS[0], DAILY_VIEWS[2]]) dailyJobs.push({ seed: 'daily-2026-11-03', characterId: 'vex', view, maxTime: 330, mode: 'bot', policy: { extractAt: 0, extractFinal: true }, grp: 'ctl' });
  const arsenalJobs = BENCH.ids.map((weapon) => ({ mode: 'dps', weapon, seed: `bench-${weapon}` }));
  // Stage 4: Kernboost. A maxed shop plus OC_LEVEL levels (+2 % damage each, CONFIG.shop.overclock) –
  // what a regular player reaches in about three months – at max heat in the top zone, never
  // extracting: heat must still challenge (see 'balance: heat still challenges …').
  const ocMeta = { ...MAX_META, pct: { ...MAX_META.pct } };
  ocMeta.pct.damage = Math.round((ocMeta.pct.damage + OC_LEVEL * CONFIG.shop.overclock.mods.pct.damage) * 1e9) / 1e9;
  const ocJobs = [];
  for (let i = 0; i < 6; i++) ocJobs.push(balJob(`heat-${i}`, 'bot', { zoneIndex: CONFIG.zones.length - 1, heat: CONFIG.heat.max, meta: ocMeta }));
  // 2.0.4: TEMPEST against the special abilities – the bot fires them (policy.abilities; runJob forwards input.ab),
  // full shop, max heat, abilities at level 1, never through a portal before the boss. See 'balance 2.0.4: TEMPEST …'.
  const tempestJobs = [];
  for (let i = 0; i < 10; i++) tempestJobs.push(balJob(`t4-${i}`, 'bot', { zoneIndex: CONFIG.zones.length - 1, heat: CONFIG.heat.max, meta: MAX_META, policy: { extractAt: 0, extractFinal: true, abilities: true } }));
  const groups = [botJobs, lagJobs, randJobs, sideJobs, fullJobs, metaJobs, idleJobs, detJobs, zoneJobs, lateJobs, dailyJobs, arsenalJobs, ocJobs, tempestJobs];
  const all = await runInWorkers(groups.flat());
  const take = (() => {
    let at = 0;
    return (n) => all.slice(at, (at += n));
  })();
  const [botRes, lagRes, randRes, sideRes, fullRes, metaRes, idleRes, detRes, zoneResAll, lateRes, dailyRes, arsenalRes, ocRes, tempestRes] = groups.map((g) => take(g.length));
  dailyRes.forEach((r, i) => Object.assign(r, { grp: dailyJobs[i].grp, view: dailyJobs[i].view }));
  zoneResAll.forEach((r, i) => Object.assign(r, { zoneIndex: zoneJobs[i].zoneIndex, pol: zoneJobs[i].pol }));
  const novaRes = sideRes.filter((r) => r.characterId === 'nova');
  const kraitRes = sideRes.filter((r) => r.characterId === 'krait');
  const balRes = [...botRes, ...lagRes, ...randRes];

  // ----- 1) long runs -------------------------------------------------------------------------
  test('long runs: VEX up to 15 min (bot, lag, lag + random cards), NOVA/KRAIT, full runs, max meta: no exceptions / NaN / pool overflow', () => {
    for (const r of [...balRes, ...sideRes, ...fullRes, ...metaRes, ...zoneResAll, ...lateRes, ...ocRes, ...tempestRes]) {
      assert.equal(r.error, null, `${r.mode} ${r.seed}: ${r.error}`);
      assert.ok(r.peakEnemies <= CONFIG.limits.enemies);
      assert.ok(r.peakBullets <= CONFIG.limits.bullets);
      assert.ok(r.peakPickups <= CONFIG.limits.pickups);
      assert.ok(r.peakEnemyBullets <= CONFIG.limits.enemyBullets);
      assert.ok(r.peakBossBullets <= CONFIG.bosses.bulletBudget + 40, `${r.seed}: ${r.peakBossBullets} boss bullets (budget ${CONFIG.bosses.bulletBudget})`);
      assert.equal(r.picks, r.level - 1 - r.pending, `${r.mode} ${r.seed}: every level-up must be offered exactly once`);
      assert.equal(r.chestPicks, r.summary.chestsOpened, `${r.seed}: chest offers`);
    }
    for (const r of [...botRes, ...sideRes]) {
      assert.ok(r.time > 60, `seed ${r.seed} died suspiciously early (${r.time.toFixed(1)} s)`);
      assert.ok(r.level >= 10, `seed ${r.seed} reached only level ${r.level}`);
    }
  });

  // ----- 2) determinism ------------------------------------------------------------------------
  test('determinism: same seed + bot (bosses, chests, bot extraction) ⇒ identical summary (across isolates and in-process)', async () => {
    assert.equal(detRes[0].error, null);
    assert.deepEqual(detRes[0].summary, detRes[1].summary);
    assert.equal(detRes[0].checksum, detRes[1].checksum);
    assert.ok(detRes[0].bosses.length >= 1, 'the determinism run meets a boss');
    // in-process twice: module scratch state and shared pool id counters must not leak between runs
    const job = { seed: 'det-B', characterId: 'nova', maxTime: 200, mode: 'bot', policy: { extractAt: 3, extractFinal: true } };
    const a = await runJob(job, G);
    const b = await runJob(job, G);
    assert.equal(a.error, null);
    assert.deepEqual(a.summary, b.summary);
    assert.equal(a.checksum, b.checksum);
    const c = await runJob({ ...job, seed: 'det-C' }, G);
    assert.notDeepEqual(a.summary, c.summary, 'different seeds should differ');
  });

  // ----- 3) daily-seed stability ---------------------------------------------------------------
  test('daily seed: director, portal and boss streams do not depend on player input', () => {
    // rngSpawn is consumed only by director groups with a fixed number of draws each, so group k
    // gets the same random numbers however the player moves or kills. A group the alive cap delays
    // uses the mix of its actual spawn time: that may change its type locally, never later groups.
    // rngEvents (director events, portal placement, boss spawns) is drawn at fixed times with fixed
    // counts: the same draws on the same ticks, and portals / bosses at the same offsets.
    for (const seed of ['daily-2026-11-03', 'x7']) {
      const ref = directorLog(G, seed, 'idle', 250);
      assert.ok(ref.portals.length >= 4, `${seed}: portals at 1:00–4:00`);
      assert.ok(ref.bosses.length >= 2, `${seed}: mini-bosses at 2:00 and 4:00`);
      for (const mode of ['stopgo', 'bot']) {
        const o = directorLog(G, seed, mode, 250);
        const n = Math.min(ref.pos.length, o.pos.length, 400);
        assert.ok(n >= 300, `${seed}/${mode}: only ${n} director groups in 250 s`);
        assert.deepEqual(o.pos.slice(0, n), ref.pos.slice(0, n), `${seed}/${mode}: rngSpawn drifted with the input`);
        let sameType = 0;
        for (let k = 0; k < n; k++) {
          if (o.types[k] === ref.types[k]) sameType++;
          else assert.notEqual(o.ticks[k], ref.ticks[k], `${seed}/${mode}: group ${k} spawned on the same tick with another type`);
        }
        assert.ok(sameType >= n * 0.85, `${seed}/${mode}: only ${sameType}/${n} groups have the same type`);
        assert.deepEqual(o.events, ref.events, `${seed}/${mode}: rngEvents drifted with the input`);
        assert.deepEqual(o.portals, ref.portals, `${seed}/${mode}: portal schedule/offsets drifted`);
        assert.deepEqual(o.bosses, ref.bosses, `${seed}/${mode}: boss spawns drifted`);
      }
    }
  });

  // ----- 4) idle player ---------------------------------------------------------------------
  test('idle player (no input) dies within ~40–150 s', () => {
    for (const r of idleRes) {
      assert.equal(r.error, null, `seed ${r.seed}: ${r.error}`);
      assert.equal(r.state, 'dead', `idle ${r.characterId} survived ${r.time.toFixed(0)} s`);
      assert.ok(r.time >= 30 && r.time <= 150, `idle ${r.characterId} (${r.seed}) died at ${r.time.toFixed(1)} s`);
    }
  });

  // ----- 5) performance ---------------------------------------------------------------------
  test('performance: stepWorld avg < 1 ms, p99 < 4 ms (crowded god-mode run with bosses; all weapons evolved)', async () => {
    const runs = [
      ['crowd', await runJob({ seed: 'perf', characterId: 'vex', maxTime: 390, mode: 'bot', god: true, timing: true }, G)],
      ['arsenal', await runJob({ seed: 'perf-arsenal', characterId: 'vex', maxTime: 420, mode: 'bot', god: true, timing: true, arsenal: 330, meta: { weapons: ['railgun', 'mines'] } }, G)],
    ];
    for (const [name, r] of runs) {
      assert.equal(r.error, null);
      console.log(
        `\n[perf] ${name.padEnd(7)} steps ${r.steps}  avg ${r.avgMs.toFixed(3)} ms  p99 ${r.p99Ms.toFixed(3)} ms  max ${r.maxMs.toFixed(2)} ms  ` +
          `peak enemies ${r.peakEnemies}  bullets ${r.peakBullets}  enemy bullets ${r.peakEnemyBullets}  pickups ${r.peakPickups}  bosses ${r.bosses.length}`,
      );
      assert.ok(r.avgMs < 1, `${name}: avg ${r.avgMs.toFixed(3)} ms`);
      assert.ok(r.p99Ms < 4, `${name}: p99 ${r.p99Ms.toFixed(3)} ms`);
    }
    assert.ok(runs[0][1].peakEnemies >= 150, `stress run should get crowded (peak ${runs[0][1].peakEnemies})`);
    assert.ok(runs[0][1].bosses.length >= 3, 'stress run meets the mini-bosses and the zone boss');
  });

  // ----- 6) balance report + gates ------------------------------------------------------------
  test('balance: pressure from minute 2, bosses, credit curve, characters, meta, every run ends', () => {
    const lines = [];
    lines.push('');
    lines.push(`[balance] VEX zone 1, heat 0, no meta, never extracting, view ${PHONE_VIEW.w}x${PHONE_VIEW.h}, cap ${BAL_CAP} s`);
    lines.push('[balance] seed     model    survival  L@2m L@4m L@5m  kills  cr@1/2/3m   bosses (s)');
    for (const r of [...botRes, ...lagRes, ...randRes, ...sideRes]) {
      const model = r.characterId === 'vex' ? r.mode : `${r.characterId}`;
      const bs = r.bosses.map((b) => `${b.kind === 2 ? 'Z' : 'J'}${b.t0}:${b.dur === null ? '-' : b.dur.toFixed(0)}`).join(' ');
      const cr = [60, 120, 180].map((t) => r.creditsAt[t] ?? '-').join('/');
      lines.push(
        `[balance] ${r.seed.padEnd(8)} ${model.padEnd(7)} ${survival(r).padStart(6)} s ` +
          `${String(r.levelsAt[120] ?? '-').padStart(4)} ${String(r.levelsAt[240] ?? '-').padStart(4)} ${String(r.levelsAt[300] ?? '-').padStart(4)} ` +
          `${String(r.kills).padStart(6)}  ${cr.padEnd(11)} ${bs}`,
      );
    }
    const models = [
      ['bot', botRes],
      ['lag', lagRes],
      ['lagrand', randRes],
      ['nova', novaRes],
      ['krait', kraitRes],
    ];
    for (const [name, rs] of models) {
      const surv = rs.map((r) => r.time);
      lines.push(
        `[balance] ${name.padEnd(7)} survival min ${fmt(Math.min(...surv), 0)} s · median ${fmt(median(surv), 0)} s · max ${alive(rs) ? `>=${BAL_CAP}` : fmt(Math.max(...surv), 0)} s · ` +
          `alive at 5:00 ${rs.filter((r) => r.time >= 300).length}/${rs.length} · zone boss killed ${rs.filter((r) => r.summary.bossKilled).length}/${rs.length}`,
      );
      if (name === 'bot' || name === 'lag') {
        lines.push(`[balance] ${name.padEnd(7)} HP lost per minute (runs alive): ${hurtPerMinute(rs, 10)}`);
        lines.push(`[balance] ${name.padEnd(7)} visible enemies per 30 s: ${visiblePer30s(rs, 16)}`);
      }
    }
    const lv = (k) => mean(botRes.map((r) => r.levelsAt[k]).filter((v) => v !== null));
    const share = {};
    for (const r of botRes) for (const k in r.dmgShare) share[k] = (share[k] || 0) + r.dmgShare[k] / botRes.length;
    lines.push(`[balance] bot avg level @2:00 ${fmt(lv(120))} · @4:00 ${fmt(lv(240))} · @5:00 ${fmt(lv(300))}`);
    lines.push(
      `[balance] bot evolutions per run ${fmt(mean(botRes.map((r) => r.evolutions.length)), 2)} · chests per run ${fmt(mean(botRes.map((r) => r.summary.chestsOpened)), 2)} · damage share ` +
        Object.entries(share)
          .map(([k, v]) => `${k} ${(v * 100).toFixed(0)} %`)
          .join(', '),
    );
    const j1 = fights(botRes, 1, 120);
    const j2 = fights(botRes, 1, 240);
    const zb = fights(botRes, 2, 300);
    const zbN = encounters(botRes, 2, 300);
    lines.push(
      `[balance] boss fights (bot, s): JÄGER@2:00 median ${fmt(median(j1))} (${j1.length}/${encounters(botRes, 1, 120)} won) · ` +
        `JÄGER@4:00 median ${fmt(median(j2))} (${j2.length}/${encounters(botRes, 1, 240)}) · OVERSEER@5:00 median ${fmt(median(zb))} (${zb.length}/${zbN})`,
    );
    const cr = (t) => median(botRes.map((r) => r.creditsAt[t]).filter((v) => v !== null));
    const ext = fullRes.filter((r) => r.state === 'extracted');
    const fullCredits = median(ext.map((r) => r.summary.credits));
    lines.push(
      `[balance] credits (bot, median): 1:00 ${fmt(cr(60), 0)} · 2:00 ${fmt(cr(120), 0)} · 3:00 ${fmt(cr(180), 0)} · 4:00 ${fmt(cr(240), 0)} · 5:00 ${fmt(cr(300), 0)} · ` +
        `full run (final portal) ${fmt(fullCredits, 0)} at ${fmt(median(ext.map((r) => r.summary.extractedAt)), 0)} s, ${ext.length}/${fullRes.length} extracted`,
    );
    const mSurv = metaRes.map((r) => r.time);
    const mz = fights(metaRes, 2, 300);
    lines.push(
      `[balance] max meta: survival median ${fmt(median(mSurv), 0)} s (max ${fmt(Math.max(...mSurv), 0)} s, ${alive(metaRes)} alive at 25:00) · ` +
        `OVERSEER median ${fmt(median(mz))} s · auto-revives used ${metaRes.filter((r) => r.summary.revivesUsed > 0).length}/${metaRes.length}`,
    );
    lines.push(`[balance] idle deaths: ${idleRes.map((r) => `${r.characterId} ${fmt(r.time, 0)} s`).join(', ')}`);
    const early = mean([...botRes, ...lagRes].map((r) => r.hurtMin[2] + r.hurtMin[3]));
    const first = mean([...botRes, ...lagRes].map((r) => r.hurtMin[0]));
    lines.push(`[balance] bot+lag HP lost: minute 1 ${fmt(first)} · minutes 3–4 ${fmt(early)}`);
    console.log(lines.join('\n'));

    // Pressure and run end (stage 1 gates, still valid).
    assert.ok(early >= 22, `bot+lag lose only ${fmt(early)} HP in minutes 3–4: the first minutes carry no threat`);
    assert.ok(first <= 10, `bot+lag lose ${fmt(first)} HP in minute 1: the opening must stay gentle`);
    assert.ok(alive(balRes) <= 1, `still alive at ${BAL_CAP} s: bot ${alive(botRes)}, lag ${alive(lagRes)}, lagrand ${alive(randRes)} (runs must end)`);
    // Stage 2: the zone boss at 5:00 is the climax; a bot that never extracts dies in overtime.
    const m = median(botRes.map((r) => r.time));
    assert.ok(m >= 330 && m <= 510, `median bot survival ${fmt(m, 0)} s, target 5:30–8:30 without extraction`);
    const l5 = lv(300);
    assert.ok(l5 >= 24 && l5 <= 44, `avg level at 5:00 = ${fmt(l5)}`);
    // Boss fight durations (targets JÄGER 12–25 s, zone boss 40–75 s; tolerance for 24 seeds).
    assert.ok(median(j1) >= 10 && median(j1) <= 28, `JÄGER at 2:00 median ${fmt(median(j1))} s`);
    // 2.0: the 4:00 mini-boss is PHALANX – its shield makes a tactical fight a little longer (target 15–30 s)
    // 2.1.1 (slower levels from level 17 on, CONFIG.xp.late; user 04.12.2026: the enemies held out too little): the
    // build at 4:00 / 5:00 is weaker – PHALANX ≈ 30 s (was ≈ 24), OVERSEER ≈ 79 s (was ≈ 60), beaten 17/22
    assert.ok(median(j2) >= 10 && median(j2) <= 40, `PHALANX at 4:00 median ${fmt(median(j2))} s`);
    assert.ok(median(zb) >= 45 && median(zb) <= 100, `OVERSEER median ${fmt(median(zb))} s`);
    assert.ok(zb.length >= zbN * 0.5, `OVERSEER beaten only ${zb.length}/${zbN} times`);
    // Credit curve. 2.1.1 (user 04.12.2026: a run should pay about 200–500 at most, a first run in zone 1 100–200):
    // 14 / 40 / 90 at 1/2/3 min and ≈ 240 for a full run with the zone boss (2.1.0: 40 / 120 / 250 and ≈ 650).
    // The upper bounds are the ones that count: with the kill chances of 2.1.0 this run pays 2.7 × as much.
    assert.ok(cr(60) >= 8 && cr(60) <= 22, `credits at 1:00 ${cr(60)}`);
    assert.ok(cr(120) >= 28 && cr(120) <= 55, `credits at 2:00 ${cr(120)}`);
    assert.ok(cr(180) >= 65 && cr(180) <= 115, `credits at 3:00 ${cr(180)}`);
    assert.ok(ext.length >= 4, `only ${ext.length}/${fullRes.length} full runs extracted through the final portal`);
    assert.ok(fullCredits >= 170 && fullCredits <= 320, `full run credits ${fullCredits}`);
    // Characters: NOVA / KRAIT median survival within ±20 % of VEX (same seeds).
    const mv = median(botRes.slice(0, 16).map((r) => r.time));
    for (const [name, rs] of [
      ['NOVA', novaRes],
      ['KRAIT', kraitRes],
    ]) {
      const mc = median(rs.map((r) => r.time));
      assert.ok(mc >= mv * 0.8 && mc <= mv * 1.2, `${name} median ${fmt(mc, 0)} s vs VEX ${fmt(mv, 0)} s`);
    }
    // A maxed meta profile is clearly stronger, but runs still end.
    assert.equal(alive(metaRes), 0, 'max meta runs must end');
    assert.ok(median(mSurv) > m * 1.15, `max meta median ${fmt(median(mSurv), 0)} s vs ${fmt(m, 0)} s`);
    assert.ok(median(mz) < median(zb) * 0.7, `max meta beats the OVERSEER in ${fmt(median(mz))} s`);
  });

  test('balance: zones 2/3 keep pace with zone 1 at a mid meta profile (levels, JÄGER, zone boss, credits per minute)', () => {
    // kept credits per minute of play over all runs of one policy
    const cpm = (rs) => rs.reduce((a, r) => a + r.summary.creditsKept, 0) / (rs.reduce((a, r) => a + r.time, 0) / 60);
    const lines = ['', `[zones] VEX, mid meta (${JSON.stringify(MID_META.pct)}, armor +1), heat 0, ${ZONE_SEEDS} seeds per zone and policy, ${ZONE_GATE_SEEDS} for the full runs of zones 2+`];
    const best = [];
    const rows = [];
    for (let z = 0; z < CONFIG.zones.length; z++) {
      const p3 = zoneResAll.filter((r) => r.zoneIndex === z && r.pol === 0);
      const full = zoneResAll.filter((r) => r.zoneIndex === z && r.pol === 1);
      // both policies play the same until the 3rd portal opens: JÄGER@2:00 and levels from the full runs
      const j1 = fights(full, 1, 120);
      const zb = fights(full, 2, 300);
      const zbN = encounters(full, 2, 300);
      const lv = (k) => median(full.map((r) => r.levelsAt[k]).filter((v) => v !== null));
      const row = { z, j1: median(j1), j1Mean: mean(j1), j1N: j1.length, zbWon: zb.length, zbN, cp3: cpm(p3), cFull: cpm(full) };
      row.best = Math.max(row.cp3, row.cFull);
      best.push(row.best);
      rows.push(row);
      lines.push(
        `[zones] ${CONFIG.zones[z].name.padEnd(14)} L@2/4 ${lv(120)}/${lv(240)} · JÄGER@2:00 median ${fmt(row.j1)} s, mean ${fmt(row.j1Mean)} s (${j1.length}/${encounters(full, 1, 120)} won) · ` +
          `zone boss won ${zb.length}/${zbN} (median ${fmt(median(zb))} s) · kept credits/min: portal 3 ${fmt(row.cp3)}, full run ${fmt(row.cFull)} ` +
          `(${full.filter((r) => r.state === 'extracted').length}/${full.length} extracted)`,
      );
    }
    console.log(lines.join('\n'));
    for (const row of rows) {
      if (row.z === 0) continue;
      const name = CONFIG.zones[row.z].name;
      // target 12–25 s like zone 1; the JÄGER has miniHpMul × the HP here (2.0.4: his 2.0.3 HP). 2.0.1, measured with 240 seeds
      // per zone: the fights fall in two groups, 5–15 s and 20–70 s, the slow one spread flat over 20–70 s – even
      // 48 seeds put the VOID-KERN median anywhere in 21–41 s (p1–p99 of re-rolled seed sets; 12 seeds:
      // 11–54 s), so no median bound was both stable and tight. The mean of 36 seeds is steadier: VOID-KERN
      // 35 s (p1–p99 26–46 s), SYNTH-WÜSTE and ION-STURM 25 s. ≤ 48 s passes 99.7 % of re-rolls and stops
      // a VOID-KERN JÄGER that fights 50 % longer three times in four (the 12-seed median ≤ 45 s passed 93 %
      // and stopped it six times in ten). Zone boss beaten 83 / 67 / 58 % (2.0.1): ≥ 35 % held 99.5 % of the re-rolls.
      // 2.0.4 (zone bosses 2–4 × 1,35, ARCHITECTURE §30): without abilities – the only zone-boss check without them,
      // the player who never presses SPEZIAL – beaten ≈ 73 / 61 / 39 % (252 / 252 / 504 seeds; ION-STURM 13/30 here).
      // ≥ 35 % still holds ≈ 100 % of the re-rolls in SYNTH-WÜSTE and VOID-KERN; in ION-STURM it failed 3 of 13
      // re-rolled 36-seed sets and ≥ 20 % would fail ≈ 1–2 %, so its floor is 15 % (≈ 0.3 %). A TEMPEST beaten in only
      // 10 % of the fights still fails ≈ 80 % of the sets; with all three abilities he falls in ≈ 85 %.
      // 2.1 (zone step hp 0,1 / damage 0,05 and a heat cap per zone – the first values after the user's verdict of
      // 04.12.2026 „pro Zone etwas schwieriger“; to be set again after the phone test): every zone is a little
      // tougher than the one before, so this profile – mid meta and never an ability – is under-geared from
      // VOID-KERN on. Measured here (36 seeds) and with tools/balance/zone-pay.mjs (modes=bot ab=0 heats=0
      // metas=mid seeds=48): JÄGER mean 30.5 / 51.0 / 37.9 s; zone boss beaten 63 / 31 / 12.5 % here and 62 / 36 /
      // 12.5 % there, TEMPEST reached in only 16 of 36 runs. With the abilities a player owns by then it is the
      // old picture (zone-pay, 0.2-s bot, mid meta: beaten 6/8, 7/8, 3/8; strong meta 8/8, 8/8, 7/8). So the floors
      // of SYNTH-WÜSTE stay, VOID-KERN's fall to 20 % (≈ 3 % of re-rolled seed sets would fail) and ION-STURM only
      // asks that TEMPEST is reached in a third of the runs and falls at least once.
      // 2.1.1 (slower levels from level 17 on; user 04.12.2026: the enemies held out too little, even in zone 4):
      // this profile – a mid shop and never an ability – now beats the zone boss in 11/12, 12/33, 1/31 and 0/22
      // fights. With the abilities and the shop a player owns in each zone it is the old picture (tools/balance,
      // 0.2-s bot, 8 seeds: zone 2 half a shop heat 3 8/8, zone 3 heat 5 6/8, ION-STURM full shop 8/8). So SYNTH-WÜSTE
      // asks for 20 %, and VOID-KERN and ION-STURM only that their boss is reached.
      const id = CONFIG.zones[row.z].id;
      const zbMin = id === 'storm' || id === 'core' ? 0 : 0.2;
      const zbReach = id === 'storm' ? ZONE_GATE_SEEDS / 3 : ZONE_GATE_SEEDS / 2;
      assert.ok(row.j1Mean <= 60, `${name}: JÄGER at 2:00 takes ${fmt(row.j1Mean)} s on average (mid meta; 2.1: VOID-KERN ≈ 51 s, was ≈ 35 s)`);
      assert.ok(row.zbWon >= (zbMin > 0 ? Math.max(1, row.zbN * zbMin) : 0) && row.zbN >= zbReach, `${name}: zone boss beaten only ${row.zbWon}/${row.zbN} times (floor ${zbMin * 100} %, reached in ≥ ${fmt(zbReach, 0)} runs)`);
      // creditMul must pay off: the zone's better policy earns at least zone 1's better policy. 2.1: that holds for
      // SYNTH-WÜSTE; from VOID-KERN on this under-geared profile may earn less than in zone 1 (81 / 71 vs 90 here,
      // 112 / 92 vs 102 with 48 seeds) but never far less. With abilities every zone pays more per minute than the
      // one before from mid meta on, for the 0.2-s bot and for random cards alike (zone-pay), and
      // tests/balance-2.1.test.mjs pins the factors and the heat caps that keep zone 1 from being the best farm.
      // 2.1.1: the zones multiply the credits far less (× 1.15 / 1.3 / 1.5, were × 1.5 / 2.2 / 3) and a death keeps
      // 30 %, so this under-geared profile earns 25 / 24 / 25 a minute against 33 in zone 1 – floor × 0.7 for
      // every zone. A profile that survives earns what the factors say (tests/balance-2.1.test.mjs).
      const payMin = 0.7;
      assert.ok(row.best >= best[0] * payMin, `${name}: ${fmt(row.best)} kept credits/min vs zone 1 ${fmt(best[0])} (floor × ${payMin})`);
    }
  });

  test('economy: shop prices outlast late-game income (no maxed shop after a few hours)', () => {
    // K = credits a fully upgraded profile keeps from a 3-minute run at max heat (portal 3) in the top
    // zone, where it farms (measuring zone 1 understated late income ≈ 2.3×)
    const K = median(lateRes.map((r) => r.summary.creditsKept));
    const ups = Object.values(CONFIG.shop.upgrades);
    const levels = ups.flatMap((u) => u.cost);
    const sum = levels.reduce((a, b) => a + b, 0);
    const top = Math.max(...levels);
    const cheapest = Math.min(...ups.map((u) => u.cost[0]));
    const extracted = lateRes.filter((r) => r.state === 'extracted').length;
    console.log(
      `\n[economy] late run (zone ${CONFIG.zones.length}, heat ${CONFIG.heat.max}, max meta, portal 3): kept median ${fmt(K, 0)} credits ` +
        `(${extracted}/${lateRes.length} extracted) · shop: all levels ${sum} = ${fmt(sum / K)} K · ` +
        `priciest level ${top} = ${fmt(top / K, 2)} K · cheapest first level ${cheapest}`,
    );
    // K is the income of a run that banks everything: deaths (≤ 50 % kept) must not drag the median down
    assert.ok(extracted >= lateRes.length - 2, `only ${extracted}/${lateRes.length} late runs extracted`);
    for (const u of ups) for (let l = 1; l < u.cost.length; l++) assert.ok(u.cost[l] > u.cost[l - 1], `${u.name}: prices rise per level`);
    // measured with careers (real meta, highest unlocked zone, 55 % portal-3 extractions / 25 % full runs /
    // 20 % deaths, cheapest purchase first, all stage-3 income): ≥ 45 K ≈ 6.5–8 h of play – 18–20 days
    // at 4 runs a day – until the shop is maxed (see CONFIG.shop). 2.0.4 careers that farm ION-STURM at high heat
    // were faster (≈ day 10 for a 0.2-s bot, ARCHITECTURE §30): this K is a portal-3 run, not a heat-10 full run
    assert.ok(sum >= 45 * K, `all shop levels cost ${sum} = ${fmt(sum / K)} × a late run (${fmt(K, 0)}), target ≥ 45 ×`);
    assert.ok(top >= 3 * K, `priciest level ${top} = ${fmt(top / K, 2)} × a late run, target ≥ 3 ×`);
    assert.ok(cheapest <= 150, `cheapest first level ${cheapest}: the first upgrade must come after 1–2 runs`);
    // Stage 4: Kernboost is the endless sink after that – its first level costs several late runs
    const oc = CONFIG.shop.overclock;
    assert.ok(oc.baseCost >= 2 * K && oc.growth > 1, `Kernboost level 1 costs ${oc.baseCost} = ${fmt(oc.baseCost / K, 2)} × a late run`);
  });

  test('balance: heat still challenges a max-meta player with Kernboost 20 (max heat, top zone, never extracting)', () => {
    const surv = ocRes.map((r) => r.time);
    const zb = fights(ocRes, 2, 300);
    const zbN = encounters(ocRes, 2, 300);
    const early = mean(ocRes.map((r) => (r.hurtMin[1] + r.hurtMin[2] + r.hurtMin[3]) / 3));
    console.log(
      `\n[overclock] max meta + Kernboost ${OC_LEVEL} (damage ${fmt(1 + MAX_META.pct.damage + OC_LEVEL * CONFIG.shop.overclock.mods.pct.damage, 2)}×), zone ${CONFIG.zones.length}, heat ${CONFIG.heat.max}: ` +
        `survival ${ocRes.map(survival).join(' / ')} s (median ${fmt(median(surv), 0)}) · HP lost per minute ${hurtPerMinute(ocRes, 10)} · ` +
        `zone boss beaten ${zb.length}/${zbN} (median ${fmt(median(zb))} s) · Phönix used ${ocRes.filter((r) => r.summary.revivesUsed > 0).length}/${ocRes.length}`,
    );
    for (const r of ocRes) assert.equal(r.error, null, `${r.seed}: ${r.error}`);
    // measured (stage 4, 8 seeds): survival 345–744 s, median ≈ 590 s; without Kernboost ≈ 400 s; even
    // level 78 (the last one a balance can pay) dies at max heat (median ≈ 540 s) – the overtime ramp
    // ends every run, Kernboost only buys time and faster kills
    assert.equal(alive(ocRes), 0, 'every run ends');
    assert.ok(median(surv) <= 720, `median survival ${fmt(median(surv), 0)} s: max heat must stay dangerous (≤ 12:00)`);
    assert.ok(early >= 20, `only ${fmt(early)} HP lost per minute in minutes 2–4: the horde must still hurt`);
    assert.ok(ocRes.filter((r) => r.summary.revivesUsed > 0).length >= (ocRes.length * 2) / 3, 'most runs need the Phönix revive');
    assert.ok(zb.length < zbN || median(zb) >= 30, `the zone boss falls in ${fmt(median(zb))} s every time: no challenge left`);
  });

  test('balance 2.0.4: TEMPEST stays a real fight against the special abilities (full shop, max heat)', () => {
    const won = fights(tempestRes, 2, 300);
    const n = encounters(tempestRes, 2, 300);
    console.log(
      `\n[tempest] VEX, max meta, abilities level 1 (the bot fires them), zone ${CONFIG.zones.length}, heat ${CONFIG.heat.max}, golden portal after the boss: ` +
        `TEMPEST beaten ${won.length}/${n} (median ${fmt(median(won))} s: ${won.map((d) => fmt(d, 0)).join(' / ')}) · ` +
        `extracted ${tempestRes.filter((r) => r.state === 'extracted').length}/${tempestRes.length}`,
    );
    for (const r of tempestRes) assert.equal(r.error, null, `${r.seed}: ${r.error}`);
    // 2.0.4 (user feedback 04.12.2026: the bosses fell at the first try): the abilities scaled with the horde's HP
    // (director × zone × heat), the bosses only with zone and heat – one VOID STORM took 12–23 % of TEMPEST, and
    // here he fell in ≈ 26 s. Now the abilities hit bosses on a fixed scale (CONFIG.abilities.bossDirector) and the
    // zone bosses 2–4 have 35 % more HP: ≈ 65 s (bot, 10 seeds). The other gates never fire abilities.
    // 2.0.4 review: 45 s, not 40. Over 20.000 random 10-seed sets from 50 seeds the median of this setup was
    // ≥ 48.9 s in 99 % and never below 45 s; without the fixed scale (bossDirector 0, the 35 % HP kept) it is
    // ≈ 36 s and passes 45 s in 3 % of the sets (40 s: 21 %). abilities.test.mjs guards every single hit path.
    assert.ok(n >= 8, `only ${n}/${tempestRes.length} runs reached TEMPEST`);
    assert.ok(won.length >= 3, `TEMPEST beaten only ${won.length}/${n} times: the abilities must still count`);
    assert.ok(median(won) >= 45 && median(won) <= 120, `TEMPEST falls in ${fmt(median(won))} s (median of the won fights, target 45–120 s)`);
  });

  test('director: steady ramp without a wall, overtime keeps enemies speeding up', () => {
    const w = G.createWorld({ seed: 'ramp' });
    const at = (t) => {
      w.time = t;
      G.cheats.skipTime(w, 0);
      const d = w.director;
      return { load: d.rate * d.hpMul, spd: d.spdMul };
    };
    let prev = at(0);
    for (let t = 30; t <= 600; t += 30) {
      const cur = at(t);
      assert.ok(cur.load > prev.load, `spawned HP per second must keep growing (${t} s)`);
      assert.ok(cur.load <= prev.load * 2, `spawned HP per second jumps ×${(cur.load / prev.load).toFixed(2)} in 30 s at ${t} s`);
      prev = cur;
    }
    const last = CONFIG.spawner.timeline[CONFIG.spawner.timeline.length - 1];
    const s6 = at(last.t).spd;
    const s10 = at(last.t + 240).spd;
    assert.ok(s10 > s6 * 1.25, `overtime speed ${s6.toFixed(2)} → ${s10.toFixed(2)}`);
    // by 10:00 a glitch outruns VEX: kiting alone cannot last forever
    assert.ok(CONFIG.enemies.glitch.speed * s10 > G.createWorld({ characterId: 'vex' }).stats.moveSpeed);
  });

  // ----- contract & unit checks --------------------------------------------------------------
  test('createWorld: defaults, characters, zones, heat, stage-2 fields', () => {
    const w = G.createWorld();
    assert.equal(w.state, 'playing');
    assert.equal(w.seed, 'dev');
    assert.equal(w.level, 1);
    assert.equal(w.weapons.length, 1);
    assert.equal(w.weapons[0].id, 'plasma');
    assert.equal(w.rerolls, CONFIG.run.freeRerolls);
    assert.deepEqual(w.view, { w: CONFIG.view.width, h: CONFIG.view.height });
    for (const k of Object.keys(CONFIG.stats.base)) assert.ok(finite(w.stats[k]), `stat ${k}`);
    assert.equal(w.player.hp, w.player.maxHp);
    for (const k of ['rng', 'rngSpawn', 'rngCards', 'rngLoot', 'rngAI', 'rngEvents', 'grid', 'events', 'enemies', 'bullets', 'enemyBullets', 'pickups', 'combo', 'enemyKills', 'debug']) {
      assert.ok(w[k], `world.${k}`);
    }
    assert.equal(w.runId, null);
    assert.equal(w.portal, null);
    assert.equal(w.bossBar, null);
    assert.equal(w.choiceSource, 'level');
    assert.equal(w.nextPortalAt, CONFIG.portal.firstAt);
    assert.equal(w.nextMiniBossAt, CONFIG.bosses.miniFirstAt);
    assert.equal(w.retention, CONFIG.run.deathRetention);
    assert.equal(w.autoRevives, 0);
    for (const k of ['portalsOpened', 'portalsDeclined', 'miniBossKills', 'chestsOpened', 'pendingChests']) assert.equal(w[k], 0, k);
    for (const k of ['zoneBossDone', 'bossKilled', 'abandoned']) assert.equal(w[k], false, k);
    assert.equal(w.extractedAt, null);
    for (const t of ['hunter', 'boss1', 'boss2', 'boss3']) assert.equal(w.enemyKills[t], 0, `enemyKills.${t}`);
    const nova = G.createWorld({ characterId: 'nova' });
    assert.equal(nova.weapons[0].id, 'drones');
    assert.equal(nova.player.maxHp, 85);
    assert.ok(nova.weapons[0].orbs.length >= 2);
    const krait = G.createWorld({ characterId: 'krait' });
    assert.equal(krait.weapons[0].id, 'wave');
    assert.equal(krait.stats.armor, 2);
    assert.equal(krait.player.maxHp, 140);
    assert.ok(krait.stats.moveSpeed < w.stats.moveSpeed);
    for (let z = 0; z < CONFIG.zones.length; z++) {
      const zw = G.createWorld({ zoneIndex: z, heat: 3, seed: 7 });
      assert.equal(zw.zone, CONFIG.zones[z]);
      assert.ok(zw.mods.hp > 1 && zw.mods.credits > 1 && zw.mods.spawn > 1);
      // credits × (1 + heat.credits · heat) × zone.creditMul
      assert.ok(Math.abs(zw.mods.credits - CONFIG.zones[z].creditMul * (1 + 3 * CONFIG.heat.credits)) < 1e-9);
    }
    assert.equal(CONFIG.zones[1].name, 'SYNTH-WÜSTE');
    assert.equal(G.createWorld({ runId: 'r-1' }).runId, 'r-1');
  });

  test('cards: no duplicates, slots/max levels respected, guaranteed evolution', () => {
    const w = G.createWorld({ seed: 'cards' });
    for (let i = 0; i < 60; i++) {
      G.cheats.levelUp(w, 1);
      assert.equal(w.state, 'levelup');
      const keys = w.levelChoices.map((c) => `${c.kind}:${c.id}`);
      assert.equal(new Set(keys).size, keys.length, 'duplicate card');
      assert.ok(w.levelChoices.length >= 2 && w.levelChoices.length <= CONFIG.run.choices, 'card count');
      for (const c of w.levelChoices) {
        for (const f of ['kind', 'id', 'level', 'maxLevel', 'name', 'desc', 'icon', 'color', 'rarity']) assert.ok(c[f] !== undefined, `card.${f}`);
        if (c.kind === 'upgrade' || c.kind === 'passive') assert.ok(c.level <= c.maxLevel);
        assert.ok(!CONFIG.weapons[c.id] || !CONFIG.weapons[c.id].unlock, `locked arsenal weapon ${c.id} offered`);
      }
      const evo = w.levelChoices.findIndex((c) => c.kind === 'evolution');
      G.applyChoice(w, evo >= 0 ? evo : G.botChoose(w));
      assert.ok(Object.keys(w.passives).length <= CONFIG.run.passiveSlots);
      assert.ok(w.weapons.length <= CONFIG.run.weaponSlots);
    }
    assert.equal(w.state, 'playing');
    // after 60 picks the build is complete: only the heal / credits fillers remain
    G.cheats.levelUp(w, 1);
    assert.deepEqual(w.levelChoices.map((c) => c.kind).sort(), ['credits', 'heal']);
    const credits = w.credits;
    G.applyChoice(w, w.levelChoices.findIndex((c) => c.kind === 'credits'));
    assert.ok(w.credits > credits);

    const e = G.createWorld({ seed: 'evo' });
    const plasma = e.weapons[0];
    for (let i = 0; i < 4; i++) {
      G.cheats.levelUp(e, 1);
      e.levelChoices = [{ kind: 'upgrade', id: 'plasma', level: plasma.level + 1, maxLevel: 5 }];
      G.applyChoice(e, 0);
    }
    assert.equal(plasma.level, 5);
    G.cheats.levelUp(e, 1);
    e.levelChoices = [{ kind: 'passive', id: 'overclock', level: 1, maxLevel: 5 }];
    G.applyChoice(e, 0);
    G.cheats.levelUp(e, 1);
    const idx = e.levelChoices.findIndex((c) => c.kind === 'evolution');
    assert.ok(idx >= 0, 'evolution card must be guaranteed');
    const card = e.levelChoices[idx];
    assert.equal(card.id, 'plasmaStorm');
    assert.equal(card.rarity, 'legendary');
    e.events.clear();
    G.applyChoice(e, idx);
    assert.equal(plasma.evolved, true);
    assert.deepEqual(e.evolutions, ['plasmaStorm']);
    const ev = e.events.items.slice(0, e.events.count).find((x) => x.type === 'evolve');
    assert.ok(ev && ev.ref === 'plasma');
  });

  test('rerolls, revive, summary', () => {
    const w = G.createWorld({ seed: 'misc', runId: 'misc-1' });
    assert.equal(G.rerollChoices(w), false, 'no reroll outside levelup');
    G.cheats.levelUp(w, 2);
    assert.equal(w.pendingLevelUps, 2);
    assert.equal(G.rerollChoices(w), true);
    assert.equal(w.rerolls, 0);
    assert.equal(G.rerollChoices(w), false);
    G.applyChoice(w, 0);
    assert.equal(w.state, 'levelup', 'second pending level-up keeps the screen open');
    G.applyChoice(w, 0);
    assert.equal(w.state, 'playing');
    assert.equal(G.applyChoice(w, 0), null);

    G.cheats.spawn(w, 'brute', 5);
    for (let i = 0; i < w.enemies.count; i++) {
      w.enemies.items[i].x = w.player.x + 30;
      w.enemies.items[i].y = w.player.y;
    }
    w.player.hp = 1;
    w.player.iframes = 0;
    const input = { mx: 0, my: 0 };
    for (let i = 0; i < 30 && w.state === 'playing'; i++) G.stepWorld(w, DT, input);
    assert.equal(w.state, 'dead');
    assert.equal(w.player.alive, false);
    const t = w.time;
    G.stepWorld(w, DT, input);
    assert.equal(w.time, t, 'stepWorld is a no-op while dead');
    w.credits = 101;
    const s = G.getRunSummary(w);
    for (const k of [
      'outcome', 'time', 'kills', 'level', 'credits', 'creditsKept', 'retention', 'heat', 'bestCombo', 'damageDealt', 'damageOutput', 'damageMult', 'zoneIndex', 'characterId', 'seed', 'daily',
      'weapons', 'passives', 'evolutions', 'enemyKills', 'miniBossKills', 'bossKilled',
      'runId', 'extractedAt', 'portalsOpened', 'portalsDeclined', 'chestsOpened', 'zoneCleared', 'revivesUsed', 'abandoned', 'deathContext',
    ]) {
      assert.ok(k in s, `summary.${k}`);
    }
    assert.equal(s.outcome, 'dead');
    assert.equal(s.runId, 'misc-1');
    assert.equal(s.retention, CONFIG.run.deathRetention);
    assert.equal(s.creditsKept, Math.floor(101 * CONFIG.run.deathRetention));
    assert.equal(s.extractedAt, null);
    assert.equal(s.abandoned, false);
    assert.equal(G.revivePlayer(w, 0.5), true);
    assert.equal(w.state, 'playing');
    assert.equal(w.player.hp, Math.round(w.player.maxHp * 0.5));
    assert.ok(w.player.iframes > 1);
    for (let i = 0; i < w.enemies.count; i++) {
      const e = w.enemies.items[i];
      if (e.alive) assert.ok(Math.hypot(e.x - w.player.x, e.y - w.player.y) >= CONFIG.player.reviveRadius - 1);
    }
    assert.equal(G.revivePlayer(w), false, 'only from dead');
    assert.equal(G.getRunSummary(w).revivesUsed, 1);
  });

  test('rerolls: new cards first, never spent when the offer cannot change', () => {
    const key = (c) => `${c.kind}:${c.id}`;
    const w = G.createWorld({ seed: 'reroll' });
    G.cheats.levelUp(w, 1);
    const before = w.levelChoices.map(key);
    assert.equal(G.canReroll(w), true);
    assert.equal(G.rerollChoices(w), true);
    const after = w.levelChoices.map(key);
    assert.ok(after.every((k) => !before.includes(k)), `reroll repeated a card although new ones were left: ${before} → ${after}`);
    G.applyChoice(w, 0);
    // Build up to completion. Whenever fillers are on offer, every real card left is on offer too,
    // so a reroll could not change anything: it must be refused and must not cost the reroll.
    let fillerOffers = 0;
    for (let i = 0; i < 90; i++) {
      G.cheats.levelUp(w, 1);
      w.rerolls = 1;
      if (w.levelChoices.some((c) => c.kind === 'heal' || c.kind === 'credits')) {
        fillerOffers++;
        assert.equal(G.canReroll(w), false, `offer ${w.levelChoices.map(key)} cannot change`);
        assert.equal(G.rerollChoices(w), false);
        assert.equal(w.rerolls, 1, 'a refused reroll is not consumed');
      }
      if (w.levelChoices.every((c) => c.kind === 'heal' || c.kind === 'credits')) break;
      const evo = w.levelChoices.findIndex((c) => c.kind === 'evolution');
      G.applyChoice(w, evo >= 0 ? evo : G.botChoose(w));
    }
    assert.deepEqual(w.levelChoices.map((c) => c.kind).sort(), ['credits', 'heal'], 'build complete');
    assert.ok(fillerOffers >= 1);
    w.rerolls = 0;
    assert.equal(G.canReroll(w), false, 'no reroll left');
  });

  test('cheats', () => {
    const w = G.createWorld({ seed: 'cheats' });
    assert.equal(G.cheats.toggleGod(w), true);
    assert.equal(G.cheats.toggleGod(w), false);
    assert.equal(G.cheats.addCredits(w, 50), 50);
    assert.equal(G.cheats.spawn(w, 'splitter', 4), 4);
    assert.equal(G.cheats.killAll(w), 4);
    assert.equal(w.enemies.count, 0, 'killAll does not split');
    assert.equal(w.kills, 4);
    G.cheats.skipTime(w, 120);
    assert.ok(w.time >= 120 && w.director.hpMul > 1.5);
    assert.ok(w.nextPortalAt > w.time && w.nextMiniBossAt > w.time, 'skipped portals / bosses never come');
    G.cheats.maxWeapons(w);
    assert.equal(w.weapons.length, 4, 'arsenal weapons stay locked without opts.meta.weapons');
    assert.ok(w.weapons.every((x) => x.level === 5));
    G.cheats.evolveAll(w);
    assert.equal(w.evolutions.length, 4);
    w.player.hp = 3;
    assert.equal(G.cheats.heal(w), w.player.maxHp);
    const lvl = w.level;
    G.cheats.levelUp(w, 3);
    assert.equal(w.level, lvl + 3);
    assert.equal(w.state, 'levelup');
    // stage 2 cheats
    const c = G.createWorld({ seed: 'cheats2' });
    const pt = G.cheats.openPortal(c);
    assert.ok(pt && c.portal === pt && pt.final === false && pt.index === 1);
    const d = Math.hypot(pt.x - c.player.x, pt.y - c.player.y);
    assert.ok(d >= CONFIG.portal.minDist - 1e-6, `portal ${d.toFixed(0)} from the player`);
    const mini = G.cheats.spawnBoss(c, 'mini');
    assert.ok(mini && mini.boss === 1 && mini.type === 'hunter');
    const zone = G.cheats.spawnBoss(c, 'zone');
    assert.ok(zone && zone.boss === 2 && zone.type === c.zone.boss);
    const chest = G.cheats.giveChest(c);
    assert.ok(chest && chest.kind === 'chest' && chest.value > 0);
  });

  test('portals: schedule (none at 5:00), lifetime, warn, final portal after the zone boss', () => {
    const w = G.createWorld({ seed: 'portals', view: PHONE_VIEW });
    w.debug.god = true;
    w.weapons.length = 0; // nobody kills the bosses
    w.director.acc = -1e9;
    const opens = [];
    const closes = [];
    const warns = [];
    const spawns = [];
    stepN(G, w, 60 * 385, { mx: 0, my: 0 }, (e) => {
      if (e.type === 'portalOpen') opens.push({ t: w.time, final: e.a, life: e.v, x: e.x, y: e.y });
      if (e.type === 'portalClose') closes.push({ t: w.time, a: e.a });
      if (e.type === 'portalWarn') warns.push(w.time);
      if (e.type === 'spawnBoss') spawns.push({ t: w.time, kind: e.a, name: e.ref, hp: e.v });
    });
    assert.deepEqual(
      opens.map((o) => Math.round(o.t)),
      [60, 120, 180, 240, 360],
      'portals at 1:00–4:00, none at 5:00 (zone boss), again from 6:00',
    );
    assert.ok(opens.every((o) => o.final === 0 && o.life === CONFIG.portal.life));
    assert.deepEqual(
      closes.map((c) => Math.round(c.t)),
      [80, 140, 200, 260, 380],
      'unused portals close after their lifetime',
    );
    assert.ok(closes.every((c) => c.a === 0));
    assert.deepEqual(
      warns.map((t) => Math.round(t)),
      [75, 135, 195, 255, 375],
    );
    assert.equal(w.portalsOpened, 5);
    assert.deepEqual(
      spawns.map((s) => `${Math.round(s.t)}:${s.kind}:${s.name}`),
      ['120:1:JÄGER', '240:1:PHALANX', '300:2:OVERSEER', '360:1:JÄGER'], // 2.0: the mini-bosses take turns
    );
    assert.ok(spawns[1].hp > spawns[0].hp * 1.5, 'the second mini-boss is tougher');
    assert.ok(spawns[3].hp > spawns[1].hp, 'and the third tougher still');
    assert.equal(w.nextPortalAt, 420);
    assert.equal(w.nextMiniBossAt, 480);
    assert.ok(w.bossBar && w.bossBar.kind === 2 && w.bossBar.name === 'OVERSEER', 'the zone boss owns the boss bar');
    for (const k of ['name', 'title', 'kind', 'hp', 'maxHp', 'phase', 'color', 'accent']) assert.ok(w.bossBar[k] !== undefined, `bossBar.${k}`);
    // kill the zone boss: final golden portal + chest + credit cache, zone cleared
    const zb = aliveEnemies(w).find((e) => e.boss === 2);
    assert.ok(zb, 'zone boss alive');
    for (const e of aliveEnemies(w)) if (e.boss === 1) e.alive = false; // keep only the zone boss loot
    G.cheats.openPortal(w); // an open regular portal: the final portal replaces it
    w.events.clear();
    const creditsBefore = w.credits;
    zb.x = w.player.x + 200;
    zb.y = w.player.y - 40;
    G.cheats.killAll(w);
    assert.ok(w.events.items.slice(0, w.events.count).some((e) => e.type === 'portalClose' && e.a === 0), 'the regular portal closed');
    assert.equal(w.bossKilled, true);
    assert.equal(w.zoneBossDone, true);
    assert.ok(w.portal && w.portal.final === true && w.portal.life === CONFIG.portal.finalLife, 'final portal open');
    const pd = Math.hypot(w.portal.x - w.player.x, w.portal.y - w.player.y);
    assert.ok(pd >= CONFIG.portal.minDist - 1e-6, 'final portal at least minDist away');
    assert.ok(Math.abs(w.portal.x - w.player.x) <= CONFIG.portal.box.x + 1e-6, 'final portal clamped into reach');
    const killEv = w.events.items.slice(0, w.events.count).find((e) => e.type === 'kill' && e.a & 4);
    assert.ok(killEv, 'kill event with the zone boss flag');
    const pk = w.pickups.items.slice(0, w.pickups.count).filter((p) => p.alive);
    const chest = pk.find((p) => p.kind === 'chest');
    const cache = pk.find((p) => p.kind === 'credit' && p.tier === 1);
    // 2.1.1: × mods.cache (run.cacheScale) outside the daily
    assert.ok(chest && chest.value === Math.round(CONFIG.bosses.boss1.chestCredits * w.stats.creditGain * w.mods.credits * w.mods.cache), 'chest dropped');
    assert.ok(cache && cache.value === Math.round(CONFIG.bosses.boss1.credits * w.stats.creditGain * w.mods.credits * w.mods.cache), 'credit cache dropped');
    assert.ok(Math.hypot(chest.x - w.portal.x, chest.y - w.portal.y) > w.portal.r, 'loot lies outside the final portal');
    // walk over the loot: credits + chest offer before anything else
    chest.x = cache.x = w.player.x;
    chest.y = cache.y = w.player.y;
    stepN(G, w, 2);
    assert.equal(w.state, 'levelup');
    assert.equal(w.choiceSource, 'chest');
    assert.ok(w.credits >= creditsBefore + chest.value + cache.value);
    assert.equal(G.getRunSummary(w).zoneCleared, true);
  });

  test('extraction: charge → state portal, WEITERKÄMPFEN and EXTRAHIEREN, summary', () => {
    const w = G.createWorld({ seed: 'extract', view: PHONE_VIEW });
    w.director.acc = -1e9;
    w.credits = 77;
    const pt = G.cheats.openPortal(w);
    // passing straight through the middle at full speed does nothing
    w.player.x = pt.x - pt.r - 30;
    w.player.y = pt.y;
    w.player.vx = w.stats.moveSpeed;
    let maxCharge = 0;
    for (let i = 0; i < 60 && w.player.x < pt.x + pt.r + 30; i++) {
      G.stepWorld(w, DT, { mx: 1, my: 0 });
      w.events.clear();
      if (w.portal) maxCharge = Math.max(maxCharge, w.portal.charge);
    }
    assert.equal(w.state, 'playing', 'a pass-through must not open the decision');
    assert.ok(maxCharge > 0.3 && maxCharge < 1, `pass-through charge ${maxCharge.toFixed(2)}`);
    stepN(G, w, 30, { mx: 1, my: 0 });
    assert.ok(w.portal.charge === 0, 'charge decays outside');
    // hover inside: the decision opens within channel s
    w.player.x = pt.x;
    w.player.y = pt.y;
    w.player.vx = 0;
    let enter = 0;
    let steps = 0;
    for (; steps < 120 && w.state === 'playing'; steps++) {
      G.stepWorld(w, DT, { mx: 0, my: 0 });
      for (let k = 0; k < w.events.count; k++) if (w.events.items[k].type === 'portalEnter') enter++;
      w.events.clear();
    }
    assert.equal(w.state, 'portal');
    assert.equal(enter, 1);
    assert.ok(Math.abs(steps / 60 - CONFIG.portal.channel) < 0.05, `decision after ${(steps / 60).toFixed(2)} s`);
    const t = w.time;
    G.stepWorld(w, DT, { mx: 0, my: 0 });
    assert.equal(w.time, t, 'the sim stands still in state portal');
    assert.equal(G.botPortal(w), false, 'default bot policy: extract at portal 3, this is portal 1');
    // WEITERKÄMPFEN
    G.cheats.spawn(w, 'glitch', 3);
    for (const e of aliveEnemies(w)) {
      e.x = w.player.x + 40;
      e.y = w.player.y;
    }
    w.events.clear();
    assert.equal(G.chooseExtraction(w, false), true);
    assert.equal(w.state, 'playing');
    assert.equal(w.portal, null);
    assert.equal(w.portalsDeclined, 1);
    assert.ok(w.player.iframes >= CONFIG.portal.resumeIframes - 1e-9);
    assert.ok(aliveEnemies(w).every((e) => e.kbx > 100), 'enemies around the player are knocked away');
    const close1 = w.events.items.slice(0, w.events.count).find((e) => e.type === 'portalClose');
    assert.ok(close1 && close1.a === 1);
    assert.equal(G.chooseExtraction(w, true), false, 'only in state portal');
    // EXTRAHIEREN
    const p2 = G.cheats.openPortal(w);
    assert.equal(p2.index, 2);
    w.player.x = p2.x;
    w.player.y = p2.y;
    stepN(G, w, 60);
    assert.equal(w.state, 'portal');
    w.events.clear();
    w.bot = { extractAt: 2 };
    assert.equal(G.botPortal(w), true, 'policy extractAt 2');
    assert.equal(G.chooseExtraction(w, true), true);
    assert.equal(w.state, 'extracted');
    assert.ok(Math.abs(w.extractedAt - w.time) < 1e-9);
    const evs = w.events.items.slice(0, w.events.count);
    assert.ok(evs.some((e) => e.type === 'portalClose' && e.a === 2));
    const ex = evs.find((e) => e.type === 'extract');
    assert.ok(ex && ex.v === Math.floor(w.credits));
    G.stepWorld(w, DT, { mx: 0, my: 0 });
    assert.equal(w.state, 'extracted');
    const s = G.getRunSummary(w);
    assert.equal(s.outcome, 'extracted');
    assert.equal(s.retention, 1);
    assert.equal(s.creditsKept, s.credits);
    assert.equal(s.portalsOpened, 2);
    assert.equal(s.portalsDeclined, 1);
    assert.equal(G.abandonRun(w), false, 'an extracted run cannot be abandoned');
  });

  test('bosses: telegraphed patterns, phases, summons, budget, recycling immunity, kill rewards', () => {
    const w = G.createWorld({ seed: 'bosses', view: PHONE_VIEW });
    w.debug.god = true;
    w.weapons.length = 0;
    w.director.acc = -1e9;
    w.nextPortalAt = 1e9;
    w.nextMiniBossAt = 1e9;
    w.bossState.zoneSpawned = true;
    const h = G.cheats.spawnBoss(w, 'mini');
    assert.equal(h.shape, 'star');
    assert.ok(h.accent && h.kbRes >= 0.9);
    const seen = new Set();
    let maxTele = 0;
    let phaseEv = 0;
    let bossBullets = 0;
    stepN(G, w, 60 * 25, { mx: 0, my: 0 }, (e) => {
      if (e.type === 'bossPhase') phaseEv++;
    });
    // run again while recording telegraphs (enemy fields)
    for (let i = 0; i < 60 * 20; i++) {
      if (i === 60 * 5) h.hp = Math.floor(h.maxHp * 0.4); // phase 1 at 50 %
      G.stepWorld(w, DT, { mx: 0, my: 0 });
      for (let k = 0; k < w.events.count; k++) if (w.events.items[k].type === 'bossPhase') phaseEv++;
      w.events.clear();
      if (h.tele > 0) seen.add(h.teleKind);
      if (h.tele > maxTele) maxTele = h.tele;
      bossBullets = Math.max(bossBullets, w.bossState.bulletN);
    }
    assert.ok(seen.has('lane') && seen.has('ring'), `JÄGER telegraphs ${[...seen]}`);
    assert.ok(maxTele >= 0.99);
    assert.ok(bossBullets > 0, 'JÄGER fires bullet rings');
    assert.equal(phaseEv, 1, 'one phase change at 50 %');
    assert.equal(h.phase, 1);
    assert.equal(w.bossBar.phase, 1);
    // zone boss: aim fans, spirals, dashes, summons (not counted against the director cap)
    const z = G.cheats.spawnBoss(w, 'zone');
    const zs = new Set();
    let summons = 0;
    for (let i = 0; i < 60 * 30; i++) {
      G.stepWorld(w, DT, { mx: 0, my: 0 });
      w.events.clear();
      if (z.tele > 0) zs.add(z.teleKind);
      summons = Math.max(summons, w.director.summons);
      bossBullets = Math.max(bossBullets, w.bossState.bulletN);
    }
    assert.ok(zs.has('aim') && zs.has('ring') && zs.has('lane'), `OVERSEER telegraphs ${[...zs]}`);
    assert.ok(summons > 0, 'OVERSEER summons glitches');
    assert.ok(bossBullets <= CONFIG.bosses.bulletBudget + 20, `boss bullets ${bossBullets}`);
    assert.equal(w.bossBar.kind, 2, 'zone boss shown first');
    assert.equal(w.bossState.zoneAlive, true);
    // far-enemy recycling never moves a boss; a far boss catches up (leash)
    z.x = w.player.x + 2000;
    z.y = w.player.y;
    stepN(G, w, 120);
    assert.ok(z.alive && z.x > w.player.x + 1500, 'boss not recycled');
    assert.ok(z.x < w.player.x + 2000 - 50, 'far boss runs back (leash)');
    // kills: flags, rewards, counters, bar
    w.events.clear();
    h.hp = 1;
    z.hp = 1;
    G.cheats.killAll(w);
    const flags = w.events.items.slice(0, w.events.count).filter((e) => e.type === 'kill').map((e) => e.a & 6);
    assert.ok(flags.includes(2) && flags.includes(4));
    assert.equal(w.miniBossKills, 1);
    assert.equal(w.bossKilled, true);
    const loot = w.pickups.items.slice(0, w.pickups.count).filter((p) => p.alive);
    assert.equal(loot.filter((p) => p.kind === 'chest').length, 2, 'both bosses drop a chest');
    assert.equal(loot.filter((p) => p.kind === 'credit' && p.tier === 1).length, 2, 'and a credit cache');
    stepN(G, w, 1);
    assert.equal(w.bossBar, null);
    assert.equal(w.boss, null);
    const s = G.getRunSummary(w);
    assert.equal(s.miniBossKills, 1);
    assert.equal(s.bossKilled, true);
    assert.equal(s.enemyKills.hunter, 1);
    assert.equal(s.enemyKills.boss1, 1);
  });

  test('chests: offer with guaranteed evolution, owned items +2 levels, rerolls, precedence over level-ups', () => {
    const w = G.createWorld({ seed: 'chest' });
    w.director.acc = -1e9;
    const plasma = w.weapons[0];
    // plasma at max level + its passive: the chest must offer the evolution
    for (let i = 0; i < 4; i++) {
      G.cheats.levelUp(w, 1);
      w.levelChoices = [{ kind: 'upgrade', id: 'plasma', level: plasma.level + 1, maxLevel: 5 }];
      G.applyChoice(w, 0);
    }
    G.cheats.levelUp(w, 1);
    w.levelChoices = [{ kind: 'passive', id: 'overclock', level: 1, maxLevel: 5 }];
    G.applyChoice(w, 0);
    assert.equal(w.state, 'playing');
    w.pendingLevelUps = 2; // queued level-ups must wait for the chest
    const credits = w.credits;
    const chest = G.cheats.giveChest(w);
    w.events.clear();
    G.stepWorld(w, DT, { mx: 0, my: 0 });
    assert.equal(w.state, 'levelup');
    assert.equal(w.choiceSource, 'chest');
    assert.equal(w.pendingChests, 1);
    assert.equal(w.credits, credits + chest.value);
    const ev = w.events.items.slice(0, w.events.count).find((e) => e.type === 'chest');
    assert.ok(ev && ev.v === chest.value);
    assert.equal(w.levelChoices.length, CONFIG.run.choices);
    assert.equal(w.levelChoices[0].kind, 'evolution', 'evolution guaranteed in the chest');
    const keys = w.levelChoices.map((c) => `${c.kind}:${c.id}`);
    assert.equal(new Set(keys).size, keys.length);
    // reroll a chest offer: still a chest offer, evolution kept
    w.rerolls = 1;
    assert.equal(G.canReroll(w), true);
    assert.equal(G.rerollChoices(w), true);
    assert.equal(w.choiceSource, 'chest');
    assert.equal(w.levelChoices[0].kind, 'evolution');
    G.applyChoice(w, 0);
    assert.equal(w.chestsOpened, 1);
    assert.equal(w.pendingChests, 0);
    assert.equal(plasma.evolved, true);
    assert.equal(w.state, 'levelup', 'the queued level-ups follow');
    assert.equal(w.choiceSource, 'level');
    G.applyChoice(w, 0);
    G.applyChoice(w, 0);
    assert.equal(w.state, 'playing');
    // without an evolution: owned items are preferred and jump 2 levels (rarity up)
    const v = G.createWorld({ seed: 'chest2' });
    v.director.acc = -1e9;
    let owned = 0;
    let total = 0;
    for (let i = 0; i < 12; i++) {
      G.cheats.giveChest(v);
      stepN(G, v, 1);
      assert.equal(v.choiceSource, 'chest');
      for (const c of v.levelChoices) {
        total++;
        if (c.kind === 'upgrade' || (c.kind === 'passive' && (v.passives[c.id] || 0) > 0)) {
          owned++;
          const from = c.kind === 'upgrade' ? v.weapons.find((x) => x.id === c.id).level : v.passives[c.id];
          assert.equal(c.level, Math.min(c.maxLevel, from + CONFIG.chest.levels), `${c.id} chest card level`);
        }
        assert.ok(c.rarity !== 'common', 'chest cards are rare or better');
      }
      G.applyChoice(v, G.botChoose(v));
    }
    assert.ok(owned >= total * 0.3, `owned items on ${owned}/${total} chest cards`);
    assert.equal(v.chestsOpened, 12);
    // chest texts: no prefix (the card's level row shows the jump), equal level texts summed
    const t = G.createWorld({ seed: 'chest3' });
    t.director.acc = -1e9;
    Object.assign(t.passives, { magnet: 1, nanobots: 3, overclock: 1, plating: 1, cell: 4 }); // slots full
    G.cheats.giveChest(t);
    stepN(G, t, 1);
    assert.equal(t.choiceSource, 'chest');
    const seen = {};
    t.rerolls = 30;
    for (let i = 0; i < 30; i++) {
      for (const c of t.levelChoices) seen[c.id] = c;
      if (!G.rerollChoices(t)) break;
    }
    for (const id in seen) assert.ok(!/^Doppelstufe/.test(seen[id].desc), `${id}: ${seen[id].desc}`);
    assert.equal(seen.magnet.desc, '+50 % Sammelradius.');
    assert.equal(seen.nanobots.desc, '+0,7 HP pro Sekunde.');
    assert.equal(seen.overclock.desc, 'Abklingzeit aller Waffen -14 %.');
    assert.equal(seen.plating.desc, '+2 Panzerung, +8 % max. HP.');
    assert.equal(seen.cell.steps, 1, 'level 4 → 5 is a single step');
    assert.equal(seen.cell.desc, CONFIG.passives.cell.levels[4].desc);
    const pl = CONFIG.weapons.plasma.levels;
    assert.deepEqual([seen.plasma.steps, seen.plasma.desc], [2, `${pl[1].desc} ${pl[2].desc}`]);
  });

  test('meta bonuses: stats, rerolls, Phönix auto-revive, retention cap, arsenal unlocks, abandonRun', () => {
    const meta = { add: { armor: 2 }, pct: { maxHp: 0.5, damage: 0.2 }, rerolls: 2, revives: 1, retention: 0.4, weapons: ['railgun'] };
    const w = G.createWorld({ seed: 'meta', meta });
    assert.equal(w.stats.armor, 2);
    assert.equal(w.player.maxHp, 150);
    assert.ok(Math.abs(w.stats.damage - 1.2) < 1e-9);
    assert.equal(w.rerolls, CONFIG.run.freeRerolls + 2);
    assert.equal(w.autoRevives, 1);
    assert.equal(w.retention, CONFIG.run.retentionMax, 'retention capped at run.retentionMax');
    assert.equal(G.isWeaponUnlocked(w, 'railgun'), true);
    assert.equal(G.isWeaponUnlocked(w, 'mines'), false);
    assert.equal(G.isWeaponUnlocked(w, 'plasma'), true);
    assert.equal(G.isWeaponUnlocked(G.createWorld(), 'railgun'), false);
    // unlocked arsenal weapons appear as cards, locked ones never
    const seen = new Set();
    const u = G.createWorld({ seed: 'arsenal', meta: { weapons: ['railgun', 'mines'] } });
    for (let i = 0; i < 40; i++) {
      G.cheats.levelUp(u, 1);
      for (const c of u.levelChoices) seen.add(c.id);
      G.applyChoice(u, 0);
    }
    assert.ok(seen.has('railgun') || seen.has('mines'), 'bought arsenal weapons are offered');
    G.cheats.maxWeapons(u);
    assert.ok(u.weapons.some((x) => x.id === 'railgun') && u.weapons.some((x) => x.id === 'mines'), 'maxWeapons includes unlocked arsenal weapons');
    // Phönix-Protokoll: the first death revives automatically (event revive a = 1)
    w.director.acc = -1e9;
    w.player.hp = 0;
    w.events.clear();
    G.stepWorld(w, DT, { mx: 0, my: 0 });
    assert.equal(w.state, 'playing');
    assert.equal(w.autoRevives, 0);
    assert.ok(w.player.hp > 0 && w.player.iframes > 1);
    const rev = w.events.items.slice(0, w.events.count).find((e) => e.type === 'revive');
    assert.ok(rev && rev.a === 1, 'automatic revive event');
    assert.ok(!w.events.items.slice(0, w.events.count).some((e) => e.type === 'death'));
    w.player.hp = 0;
    w.player.iframes = 0;
    G.stepWorld(w, DT, { mx: 0, my: 0 });
    assert.equal(w.state, 'dead', 'only one automatic revive');
    w.credits = 200;
    const s = G.getRunSummary(w);
    assert.equal(s.retention, CONFIG.run.retentionMax);
    assert.equal(s.creditsKept, Math.floor(200 * CONFIG.run.retentionMax));
    assert.equal(s.revivesUsed, 1);
    // retention in whole percent: 180 × 0.35 is 62.999… in floating point, the vault promises 35 %
    for (const [bonus, credits, kept] of [[0.05, 180, 63], [0.15, 60, 27], [0.05, 20, 7]]) {
      const rw = G.createWorld({ seed: 'retention', meta: { retention: bonus } });
      rw.credits = credits + 0.9;
      G.abandonRun(rw);
      assert.equal(G.getRunSummary(rw).creditsKept, kept, `${credits} credits at ${CONFIG.run.deathRetention + bonus}`);
    }
    // abandonRun: counts as a death, no automatic revive, no manual revive
    const a = G.createWorld({ seed: 'abandon', meta: { revives: 1 } });
    G.cheats.levelUp(a, 1);
    assert.equal(a.state, 'levelup');
    a.events.clear();
    assert.equal(G.abandonRun(a), true);
    assert.equal(a.state, 'dead');
    assert.ok(a.events.items.slice(0, a.events.count).some((e) => e.type === 'death'));
    assert.equal(G.abandonRun(a), false);
    assert.equal(G.revivePlayer(a), false, 'an abandoned run stays dead');
    const as = G.getRunSummary(a);
    assert.equal(as.abandoned, true);
    assert.equal(as.outcome, 'dead');
    assert.equal(as.retention, CONFIG.run.deathRetention);
  });

  test('arsenal: railgun beams pierce with falloff, Ionen-Lanze stuns; mines arm, blast, Singularität pulls', () => {
    const setup = (seed, id) => {
      const w = G.createWorld({ seed, view: PHONE_VIEW, meta: { weapons: ['railgun', 'mines'] } });
      w.debug.god = true;
      w.director.acc = -1e9;
      w.nextPortalAt = 1e9;
      w.nextMiniBossAt = 1e9;
      w.xpToNext = 1e12; // no level-up screens during the checks
      G.cheats.maxWeapons(w);
      w.weapons = w.weapons.filter((x) => x.id === id);
      return w;
    };
    // Railgun L5: one line of brutes, the beam hits all of them, nearer ones harder
    const r = setup('rail', 'railgun');
    const gun = r.weapons[0];
    assert.equal(gun.kind, 'beam');
    G.cheats.spawn(r, 'brute', 5);
    const line = aliveEnemies(r);
    line.forEach((e, i) => {
      e.x = r.player.x + 60 + i * 45;
      e.y = r.player.y;
      e.speed = 0;
    });
    let beam = null;
    for (let i = 0; i < 120 && !beam; i++) {
      G.stepWorld(r, DT, { mx: 0, my: 0 });
      beam = r.events.items.slice(0, r.events.count).find((e) => e.type === 'beam') || null;
      if (beam) beam = { ...beam };
      r.events.clear();
    }
    assert.ok(beam, 'railgun fires');
    assert.equal(beam.a, 0);
    assert.equal(typeof beam.ref, 'number');
    assert.ok(beam.v >= CONFIG.weapons.railgun.base.length, 'beam length');
    assert.ok(Math.abs(beam.b) < 0.05, `beam angle ${beam.b}`);
    const lost = line.map((e) => e.maxHp - e.hp);
    assert.ok(lost.every((x) => x > 0), 'every enemy in the line is hit');
    assert.ok(lost[0] > lost[4], 'falloff along the beam');
    // Ionen-Lanze: stuns (bosses immune)
    G.cheats.evolveAll(r);
    assert.equal(gun.evolved, true);
    G.cheats.spawn(r, 'brute', 3);
    for (const e of aliveEnemies(r)) {
      e.x = r.player.x + 80;
      e.y = r.player.y + (e.id % 3) * 4;
      e.hp = e.maxHp = 1e6;
    }
    const boss = G.cheats.spawnBoss(r, 'mini');
    boss.x = r.player.x + 140;
    boss.y = r.player.y;
    let stunned = false;
    let evoBeam = false;
    for (let i = 0; i < 240; i++) {
      G.stepWorld(r, DT, { mx: 0, my: 0 });
      for (let k = 0; k < r.events.count; k++) if (r.events.items[k].type === 'beam' && r.events.items[k].a === 1) evoBeam = true;
      r.events.clear();
      if (aliveEnemies(r).some((e) => e.boss === 0 && e.stunT > 0)) stunned = true;
      assert.equal(boss.stunT, 0, 'bosses are never stunned');
    }
    assert.ok(evoBeam && stunned, 'Ionen-Lanze beams stun');
    // Mines: laid as resting bullets, armed after `arm`, blast with knockback
    const m = setup('mines', 'mines');
    const layer = m.weapons[0];
    assert.equal(layer.kind, 'mine');
    G.cheats.spawn(m, 'brute', 1);
    const target = aliveEnemies(m)[0];
    target.x = m.player.x + 150;
    target.y = m.player.y;
    target.speed = 0;
    target.hp = target.maxHp = 1e6;
    let mineEv = 0;
    for (let i = 0; i < 90 && mineEv === 0; i++) {
      G.stepWorld(m, DT, { mx: 0, my: 0 });
      for (let k = 0; k < m.events.count; k++) if (m.events.items[k].type === 'mine') mineEv++;
      m.events.clear();
    }
    assert.ok(mineEv > 0, 'mines are laid while an enemy is on screen');
    const mines = m.bullets.items.slice(0, m.bullets.count).filter((b) => b.alive && b.shape === 'mine');
    assert.ok(mines.length > 0);
    for (const b of mines) {
      assert.equal(b.vx, 0);
      assert.equal(b.vy, 0);
      for (const f of ['armed', 'life', 'maxLife', 'color']) assert.ok(b[f] !== undefined, `mine.${f}`);
      assert.equal(b.armed, false, 'a fresh mine is not armed');
    }
    // an enemy standing on an unarmed mine is not hit by the projectile loop
    target.x = mines[0].x;
    target.y = mines[0].y;
    const hp0 = target.hp;
    stepN(G, m, 5);
    assert.equal(target.hp, hp0, 'unarmed mines never hit');
    let blast = null;
    for (let i = 0; i < 60 && !blast; i++) {
      G.stepWorld(m, DT, { mx: 0, my: 0 });
      blast = m.events.items.slice(0, m.events.count).find((e) => e.type === 'blast') || null;
      if (blast) blast = { ...blast };
      m.events.clear();
    }
    assert.ok(blast && blast.v > 30 && blast.a === 0, 'armed mine blasts');
    assert.ok(target.hp < hp0, 'blast damages');
    // Singularität: armed mines pull enemies in
    G.cheats.evolveAll(m);
    assert.equal(layer.evolved, true);
    target.x = m.player.x + 150; // on screen (mines are only laid then), outside every pull radius
    target.y = m.player.y - 150;
    stepN(G, m, 60 * 3);
    const evoMine = m.bullets.items.slice(0, m.bullets.count).find((b) => b.alive && b.shape === 'mine' && b.armed && b.pull > 0);
    assert.ok(evoMine, 'evolved mine armed');
    G.cheats.spawn(m, 'brute', 1);
    const victim = aliveEnemies(m).find((e) => e !== target);
    victim.speed = 0;
    victim.hp = victim.maxHp = 1e6;
    victim.x = evoMine.x + evoMine.pullR * 0.8;
    victim.y = evoMine.y;
    const d0 = victim.x - evoMine.x;
    stepN(G, m, 10);
    assert.ok(victim.x - evoMine.x < d0 - 5, 'Singularität pulls');
  });

  test('enemy behaviours: dasher telegraph, shooter fire, splitter split, chain/wave events', () => {
    const w = G.createWorld({ seed: 'behave' });
    w.weapons.length = 0; // unarmed: observe enemies
    G.cheats.toggleGod(w);
    const input = { mx: 0, my: 0 };
    const d = G.cheats.spawn(w, 'dasher', 1) && w.enemies.items[0];
    d.x = w.player.x + 150;
    d.y = w.player.y;
    let maxTele = 0;
    let dashed = false;
    for (let i = 0; i < 240; i++) {
      G.stepWorld(w, DT, input);
      w.events.clear();
      if (d.tele > maxTele) maxTele = d.tele;
      if (d.ai === 2) dashed = true;
    }
    assert.ok(maxTele >= 0.99, 'dasher telegraphs to 1');
    assert.ok(dashed, 'dasher dashes');
    assert.ok(d.teleLen >= 200);

    // Shooters orbit inside the portrait view and fire only from inside the auto-aim box, so the
    // player's weapons can always answer them.
    const s = G.createWorld({ seed: 'shoot', view: PHONE_VIEW });
    s.weapons.length = 0;
    G.cheats.toggleGod(s);
    s.director.acc = -1e9; // no director spawns during the check
    G.cheats.spawn(s, 'shooter', 1);
    const sh = s.enemies.items[0];
    sh.x = s.player.x + 230;
    sh.y = s.player.y;
    const box = s.view.w * 0.5 - CONFIG.targeting.viewInset;
    let fired = 0;
    let worstFire = 0;
    let worstOrbit = 0;
    for (let i = 0; i < 60 * 8; i++) {
      G.stepWorld(s, DT, input);
      for (let k = 0; k < s.events.count; k++) {
        const ev = s.events.items[k];
        if (ev.type !== 'enemyFire') continue;
        fired++;
        worstFire = Math.max(worstFire, Math.abs(ev.x - s.player.x) + sh.r, Math.abs(ev.y - s.player.y) + sh.r);
      }
      s.events.clear();
      if (i > 120) worstOrbit = Math.max(worstOrbit, Math.abs(sh.x - s.player.x) + sh.r);
    }
    assert.ok(fired >= 2, 'shooter fires');
    assert.ok(worstFire < box, `shooter fired from outside the auto-aim box (${worstFire.toFixed(0)} ≥ ${box})`);
    assert.ok(worstOrbit < s.view.w * 0.5, `shooter orbit leaves the portrait view (${worstOrbit.toFixed(0)})`);

    // Elite shooters fire a 3-way spread; every bullet carries the elite damage.
    const es = G.createWorld({ seed: 'shoot-elite', view: PHONE_VIEW });
    es.weapons.length = 0;
    G.cheats.toggleGod(es);
    es.director.acc = -1e9;
    G.cheats.spawn(es, 'shooter', 1, true);
    const el = es.enemies.items[0];
    el.x = es.player.x + 120;
    el.y = es.player.y;
    for (let i = 0; i < 60 * 6 && es.enemyBullets.count < 3; i++) {
      G.stepWorld(es, DT, input);
      es.events.clear();
    }
    const shots = es.enemyBullets.items.slice(0, es.enemyBullets.count).filter((b) => b.alive);
    assert.equal(shots.length, 3, 'elite shooter fires a 3-way spread');
    assert.ok(shots.every((b) => b.dmg === shots[0].dmg), `elite spread damage ${shots.map((b) => b.dmg.toFixed(1))}`);
    assert.ok(shots[0].dmg > CONFIG.enemies.shooter.bulletDmg * CONFIG.elite.damageMul * 0.99);

    const sp = G.createWorld({ seed: 'split' });
    G.cheats.spawn(sp, 'splitter', 1);
    const victim = sp.enemies.items[0];
    victim.hp = 1;
    victim.x = sp.player.x + 40;
    victim.y = sp.player.y;
    for (let i = 0; i < 120 && sp.kills === 0; i++) {
      G.stepWorld(sp, DT, input);
      sp.events.clear();
    }
    assert.equal(sp.kills, 1);
    const children = sp.enemies.items.slice(0, sp.enemies.count).filter((e) => e.alive && e.type === 'glitch' && e.child);
    assert.ok(children.length >= 2 && children.length <= 3, `splitter children ${children.length}`);

    const c = G.createWorld({ seed: 'chain', characterId: 'krait' });
    G.cheats.maxWeapons(c);
    G.cheats.spawn(c, 'brute', 8);
    for (let i = 0; i < c.enemies.count; i++) {
      c.enemies.items[i].x = c.player.x + 60 + i * 20;
      c.enemies.items[i].y = c.player.y + (i % 2) * 30;
    }
    let chainOk = false;
    let waveOk = false;
    for (let i = 0; i < 180; i++) {
      G.stepWorld(c, DT, input);
      for (let k = 0; k < c.events.count; k++) {
        const ev = c.events.items[k];
        if (ev.type === 'chain') chainOk = Array.isArray(ev.ref) && ev.ref.length >= 4 && ev.ref.length % 2 === 0;
        if (ev.type === 'wave') waveOk = ev.v > 50;
      }
      c.events.clear();
    }
    assert.ok(chainOk, 'chain event with point array');
    assert.ok(waveOk, 'wave event with radius');
    const drones = c.weapons.find((x) => x.id === 'drones');
    assert.equal(drones.orbs.length, CONFIG.weapons.drones.base.count + 1);
  });

  test('auto-aim ignores enemies beyond the screen edge; grid.queryInto matches query()', async () => {
    const { SpatialGrid } = await import(new URL('../src/core/grid.js', import.meta.url).href);
    const g = new SpatialGrid(64, 64);
    for (let i = 0; i < 20; i++) g.insert({ x: (i % 5) * 30, y: Math.floor(i / 5) * 30, r: 5 });
    const ref = g.query(40, 40, 50, []);
    const out = new Array(64).fill(null);
    const n = g.queryInto(40, 40, 50, out);
    assert.equal(n, ref.length);
    assert.deepEqual(new Set(out.slice(0, n)), new Set(ref));
    assert.equal(out.length, 64, 'queryInto never shortens the output array');

    // A glitch inside plasma range (380) but beyond the right screen edge (view 400 wide): no shot.
    const w = G.createWorld({ seed: 'aim', view: { w: 400, h: 760 } });
    w.director.acc = -1e9; // no director spawns during the check
    G.cheats.spawn(w, 'glitch', 1);
    const e = w.enemies.items[0];
    e.speed = 0;
    e.x = w.player.x + 260;
    e.y = w.player.y;
    const input = { mx: 0, my: 0 };
    for (let i = 0; i < 40; i++) {
      G.stepWorld(w, DT, input);
      w.events.clear();
    }
    assert.equal(w.bullets.count, 0, 'no bolts at an enemy the player cannot see');
    e.x = w.player.x + 150;
    let fired = false;
    for (let i = 0; i < 40 && !fired; i++) {
      G.stepWorld(w, DT, input);
      fired = w.bullets.count > 0 || !e.alive;
      w.events.clear();
    }
    assert.ok(fired, 'fires as soon as the enemy is on screen');
  });

  test('fixed simulation frame: spawning does not depend on world.view', () => {
    // Same seed, same (idle) input, two very different screens: the director places every enemy
    // at the same spot (spawn ring and recycling use CONFIG.view.simWidth/simHeight).
    const run = (view) => {
      const w = G.createWorld({ seed: 'frame', view });
      w.debug.god = true;
      w.weapons.length = 0;
      stepN(G, w, 60 * 20);
      return aliveEnemies(w)
        .map((e) => `${e.type}:${e.x.toFixed(3)},${e.y.toFixed(3)}`)
        .sort();
    };
    assert.deepEqual(run({ w: 400, h: 500 }), run({ w: 400, h: 900 }));
  });

  // ----- stage 3 --------------------------------------------------------------------------------
  test('stage 3 daily: heat 0 and no meta bonuses whatever is passed; same seed + inputs ⇒ identical run on 400×710 / 400×866 / 400×933', () => {
    const base = { seed: 'daily-2026-11-03', characterId: 'krait', zoneIndex: 2 };
    const plain = G.createWorld(base);
    const d = G.createWorld({ ...base, daily: true, heat: 0, meta: null });
    assert.equal(d.daily, true);
    assert.equal(d.heat, 0);
    assert.equal(d.meta, null);
    assert.deepEqual(d.stats, plain.stats, 'meta: null ⇒ no shop bonuses');
    // 2.0.4 review: the daily keeps the 2.0.3 zone boss (zones[].dailyBossHpMul) – 2.0.1–2.0.3 still post to the same
    // daily boards. 2.1: it keeps the whole 2.0.4 world (no zone step, the old credits; tests/balance-2.1.test.mjs
    // pins every zone) – here VOID-KERN, spelled out
    const dailyMods = { hp: 2.0, bossHp: 1.45, miniHp: 1.45, damage: 1.2, speed: 1, spawn: 1, spawnMax: 1, xp: 1.7, credits: 2.2, pay: (0.37 * 1.3) / 2.2 }; // 2.1.2: pay
    assert.deepEqual(d.mods, dailyMods);
    assert.notDeepEqual(plain.mods, dailyMods, 'a normal run plays the 2.1 zone step');
    // the fair daily ignores shop bonuses, arsenal weapons and heat even if a caller passes them
    const forced = G.createWorld({ ...base, daily: true, heat: 7, meta: MAX_META });
    assert.equal(forced.heat, 0);
    assert.equal(forced.meta, null);
    assert.deepEqual(forced.stats, plain.stats);
    assert.deepEqual(forced.mods, dailyMods);
    assert.equal(forced.rerolls, CONFIG.run.freeRerolls);
    assert.equal(forced.autoRevives, 0);
    assert.equal(forced.retention, CONFIG.run.deathRetention);
    for (const id of ['railgun', 'mines']) assert.equal(G.isWeaponUnlocked(forced, id), false, `${id} locked in the daily`);
    for (let i = 0; i < 40; i++) {
      G.cheats.levelUp(forced, 1);
      for (const c of forced.levelChoices) assert.ok(!CONFIG.weapons[c.id] || !CONFIG.weapons[c.id].unlock, `arsenal card ${c.id} in the daily`);
      G.applyChoice(forced, 0);
    }
    const s = G.getRunSummary(d);
    assert.equal(s.daily, true);
    assert.equal(s.heat, 0);
    // identical runs on every screen: the daily aims inside CONFIG.targeting.dailyView
    const lines = ['', `[daily] same seed + inputs on ${DAILY_VIEWS.map((v) => `${v.w}x${v.h}`).join(' / ')} (aim frame ${CONFIG.targeting.dailyView.w}x${CONFIG.targeting.dailyView.h})`];
    for (const grp of ['bot', 'script']) {
      const rs = dailyRes.filter((r) => r.grp === grp);
      assert.equal(rs.length, DAILY_VIEWS.length);
      for (const r of rs) assert.equal(r.error, null, `${grp} ${r.view.h}: ${r.error}`);
      for (let i = 1; i < rs.length; i++) {
        assert.deepEqual(rs[i].summary, rs[0].summary, `${grp}: daily run on 400×${rs[i].view.h} differs from 400×${rs[0].view.h}`);
        assert.equal(rs[i].checksum, rs[0].checksum, `${grp}: positions differ on 400×${rs[i].view.h}`);
      }
      const sm = rs[0].summary;
      assert.equal(sm.daily, true);
      lines.push(`[daily] ${grp.padEnd(6)} identical: ${rs[0].state} at ${fmt(sm.time, 0)} s, ${sm.kills} kills, level ${sm.level}, bosses ${rs[0].bosses.length}`);
    }
    assert.ok(dailyRes.find((r) => r.grp === 'bot').bosses.length >= 2, 'the bot daily run meets the bosses');
    const ctl = dailyRes.filter((r) => r.grp === 'ctl');
    lines.push(`[daily] normal run (aim = world.view) on 400×710 vs 400×933: ${JSON.stringify(ctl[0].summary) === JSON.stringify(ctl[1].summary) ? 'identical' : 'different'} (kills ${ctl[0].summary.kills} / ${ctl[1].summary.kills})`);
    console.log(lines.join('\n'));
  });

  test('stage 3 deathContext: open portal, seconds to the next portal, boss in the bar; null after extraction', () => {
    const still = { mx: 0, my: 0 };
    const make = (seed) => {
      const w = G.createWorld({ seed, view: PHONE_VIEW });
      w.director.acc = -1e9; // no horde during the checks
      return w;
    };
    const die = (w) => {
      w.player.hp = 0;
      w.player.iframes = 0;
      G.stepWorld(w, DT, still);
      w.events.clear();
      assert.equal(w.state, 'dead');
      return G.getRunSummary(w).deathContext;
    };
    // a death at 0:50: no portal open, the first one 10 s away, no boss
    const a = make('dc-a');
    G.cheats.skipTime(a, 50);
    assert.deepEqual(die(a), { portalOpen: false, nextPortalIn: 10, boss: null });
    // between 4:00 and 6:00 the next portal is the one at 6:00 (5:00 belongs to the zone boss)
    const b = make('dc-b');
    G.cheats.skipTime(b, 270);
    assert.equal(die(b).nextPortalIn, 90);
    // a death with an open portal
    const c = make('dc-c');
    G.cheats.openPortal(c);
    const cc = die(c);
    assert.equal(cc.portalOpen, true);
    assert.equal(cc.nextPortalIn, CONFIG.portal.firstAt);
    // the boss in the bar: JÄGER at 9 % HP, then the zone boss takes the bar
    const d = make('dc-d');
    d.weapons.length = 0;
    const hunter = G.cheats.spawnBoss(d, 'mini');
    hunter.hp = hunter.maxHp * 0.09;
    stepN(G, d, 1);
    const dc = die(d);
    assert.deepEqual({ ...dc.boss, hpFrac: Math.round(dc.boss.hpFrac * 100) }, { name: CONFIG.bosses.hunter.name, title: CONFIG.bosses.hunter.title, kind: 1, hpFrac: 9 });
    const e = make('dc-e');
    e.weapons.length = 0;
    G.cheats.spawnBoss(e, 'mini');
    const zb = G.cheats.spawnBoss(e, 'zone');
    zb.hp = zb.maxHp * 0.2;
    stepN(G, e, 1);
    const ec = die(e);
    assert.equal(ec.boss.name, CONFIG.bosses[CONFIG.zones[0].boss].name);
    assert.equal(ec.boss.kind, 2);
    assert.ok(Math.abs(ec.boss.hpFrac - 0.2) < 1e-9);
    // RUN AUFGEBEN is a death too
    const f = make('dc-f');
    G.abandonRun(f);
    assert.equal(G.getRunSummary(f).deathContext.portalOpen, false);
    // extracted: no death context
    const g = make('dc-g');
    const pt = G.cheats.openPortal(g);
    g.player.x = pt.x;
    g.player.y = pt.y;
    stepN(G, g, 90);
    assert.equal(g.state, 'portal');
    assert.equal(G.chooseExtraction(g, true), true);
    const gs = G.getRunSummary(g);
    assert.equal(gs.outcome, 'extracted');
    assert.equal(gs.deathContext, null);
    // every summary carries the field
    assert.ok('deathContext' in G.getRunSummary(G.createWorld()));
  });

  test('stage 3 rewarded rerolls: grantRerolls / canAdReroll / adRerollsLeft (cap per run, never in the daily)', () => {
    const cap = CONFIG.ads.rerollsPerRun;
    assert.ok(cap >= 1);
    const w = G.createWorld({ seed: 'adreroll' });
    assert.equal(w.adRerolls, 0);
    assert.equal(G.adRerollsLeft(w), cap);
    assert.equal(G.canAdReroll(w), false, 'only in a level-up / chest offer');
    G.cheats.levelUp(w, 1);
    assert.equal(G.canAdReroll(w), false, 'a regular reroll is left: no ad');
    assert.equal(G.rerollChoices(w), true);
    assert.equal(w.rerolls, 0);
    assert.equal(G.canReroll(w), false);
    assert.equal(G.canAdReroll(w), true, 'no reroll left, the offer can change: offer the ad');
    for (let i = 0; i < cap; i++) {
      assert.equal(G.grantRerolls(w, 1), 1);
      assert.equal(w.adRerolls, i + 1);
      assert.equal(w.rerolls, 1);
      assert.equal(G.canReroll(w), true, 'after the ad the reroll works');
      assert.equal(G.rerollChoices(w), true);
    }
    assert.equal(G.adRerollsLeft(w), 0);
    assert.equal(G.canAdReroll(w), false, 'cap reached');
    assert.equal(G.grantRerolls(w, 1), 0);
    assert.equal(w.rerolls, 0);
    // n above the cap is clipped; nonsense grants nothing
    const v = G.createWorld({ seed: 'adreroll-2' });
    assert.equal(G.grantRerolls(v, 0), 0);
    assert.equal(G.grantRerolls(v, -3), 0);
    assert.equal(G.grantRerolls(v, NaN), 0);
    assert.equal(G.grantRerolls(v, cap + 5), cap);
    assert.equal(v.rerolls, CONFIG.run.freeRerolls + cap);
    // chest offers count the same way
    const c = G.createWorld({ seed: 'adreroll-chest', view: PHONE_VIEW });
    c.director.acc = -1e9;
    c.rerolls = 0;
    G.cheats.giveChest(c);
    stepN(G, c, 2);
    assert.equal(c.choiceSource, 'chest');
    assert.equal(G.canAdReroll(c), true);
    G.grantRerolls(c, 1);
    assert.equal(G.rerollChoices(c), true);
    // the daily never sells rerolls (leaderboard fairness)
    const d = G.createWorld({ seed: 'daily-2026-11-03', daily: true });
    G.cheats.levelUp(d, 1);
    d.rerolls = 0;
    assert.equal(G.adRerollsLeft(d), 0);
    assert.equal(G.canAdReroll(d), false);
    assert.equal(G.grantRerolls(d, 1), 0);
    assert.equal(d.rerolls, 0);
    // a complete build: only the fillers are left, an ad could not change the offer
    const full = G.createWorld({ seed: 'adreroll-full' });
    G.cheats.maxWeapons(full, true);
    const passives = Object.keys(CONFIG.passives).slice(0, CONFIG.run.passiveSlots);
    for (const id of passives) {
      G.cheats.levelUp(full, 1);
      full.levelChoices = [{ kind: 'passive', id, level: CONFIG.passives[id].maxLevel, maxLevel: CONFIG.passives[id].maxLevel }];
      G.applyChoice(full, 0);
    }
    G.cheats.levelUp(full, 1);
    assert.deepEqual(full.levelChoices.map((x) => x.kind).sort(), ['credits', 'heal']);
    full.rerolls = 0;
    assert.equal(G.canAdReroll(full), false, 'no ad for an offer that cannot change');
    assert.equal(G.adRerollsLeft(full), cap);
  });

  test('stage 3 skins: player.color / player.trailColor, default = character colour, purely visual', async () => {
    for (const id of Object.keys(CONFIG.characters)) {
      const w = G.createWorld({ characterId: id });
      assert.equal(w.player.color, CONFIG.characters[id].color);
      assert.equal(w.player.trailColor, CONFIG.characters[id].color);
      const n = G.createWorld({ characterId: id, skin: null });
      assert.equal(n.player.color, CONFIG.characters[id].color);
    }
    const vex = CONFIG.characters.vex.color;
    for (const [id, sk] of Object.entries(CONFIG.cosmetics.skins)) {
      const w = G.createWorld({ skin: { color: sk.color, trail: sk.trail } });
      assert.equal(w.player.color, sk.color || vex, `skin ${id}`);
      assert.equal(w.player.trailColor, sk.trail || sk.color || vex, `skin ${id} trail`);
    }
    const only = G.createWorld({ skin: { color: '#123abc' } });
    assert.equal(only.player.trailColor, '#123abc', 'no trail colour: the trail follows the ship');
    const bad = G.createWorld({ skin: { color: 'red; x', trail: 42 } });
    assert.deepEqual([bad.player.color, bad.player.trailColor], [vex, vex], 'invalid colours fall back');
    // no effect on the simulation: same seed + bot with and without a skin ⇒ identical run
    const job = { seed: 'skin-det', characterId: 'nova', maxTime: 150, mode: 'bot', policy: { extractAt: 2, extractFinal: true } };
    const a = await runJob(job, G);
    const b = await runJob({ ...job, skin: { color: CONFIG.cosmetics.skins.gold.color, trail: CONFIG.cosmetics.skins.gold.trail } }, G);
    assert.equal(a.error, null);
    assert.deepEqual(a.summary, b.summary);
    assert.equal(a.checksum, b.checksum);
  });

  test('arsenal benchmark: railgun / mines at level 5 and evolved stay within a band of plasma / chain', () => {
    // DPS of one weapon alone (no passives), relative to the mean of plasma and chain at the same tier.
    // Bands: crowd 0.7–1.75 (arsenal weapons may shine in a horde, never dominate it), boss
    // 0.15–1.5 (area weapons may be weak against a single boss, never useless); an evolution is a
    // real upgrade (crowd DPS ≥ 1.5 × level 5).
    for (const r of arsenalRes) assert.equal(r.error, null, `${r.weapon}: ${r.error}`);
    const by = Object.fromEntries(arsenalRes.map((r) => [r.weapon, r]));
    const tiers = ['L5', 'evolved'];
    const lines = ['', `[arsenal] single weapon, god mode, bot movement, ${BENCH.seeds} seeds × ${BENCH.measure} s; crowd = horde of ${BENCH.crowdAt / 60}:00, boss = JÄGER (DPS, ratio to mean(plasma, chain))`];
    for (const scen of ['crowd', 'boss']) {
      for (let t = 0; t < 2; t++) {
        const ref = (by.plasma[scen][t] + by.chain[scen][t]) / 2;
        lines.push(`[arsenal] ${scen.padEnd(5)} ${tiers[t].padEnd(7)} ` + BENCH.ids.map((id) => `${id} ${fmt(by[id][scen][t], 0)} (${fmt(by[id][scen][t] / ref, 2)})`).join(' · '));
      }
    }
    console.log(lines.join('\n'));
    for (const id of ['railgun', 'mines']) {
      for (let t = 0; t < 2; t++) {
        const crowd = by[id].crowd[t] / ((by.plasma.crowd[t] + by.chain.crowd[t]) / 2);
        const boss = by[id].boss[t] / ((by.plasma.boss[t] + by.chain.boss[t]) / 2);
        assert.ok(crowd >= 0.7 && crowd <= 1.75, `${id} ${tiers[t]}: crowd DPS ${fmt(crowd, 2)} × plasma/chain (band 0.7–1.75)`);
        assert.ok(boss >= 0.15 && boss <= 1.5, `${id} ${tiers[t]}: boss DPS ${fmt(boss, 2)} × plasma/chain (band 0.15–1.5)`);
      }
      assert.ok(by[id].crowd[1] >= by[id].crowd[0] * 1.5, `${id}: the evolution must be a real upgrade (${fmt(by[id].crowd[0], 0)} → ${fmt(by[id].crowd[1], 0)})`);
    }
  });

  test('stage 3 content: daily score parts, pass XP per run, mission tiers, pass pacing (report + gates)', () => {
    // formulas as documented in CONFIG.daily.score / CONFIG.pass.runXp (implemented by src/meta)
    const sc = CONFIG.daily.score;
    const parts = (s) => ({
      kills: s.kills * sc.kill,
      time: Math.floor(s.time) * sc.second,
      level: s.level * sc.level,
      bosses: s.miniBossKills * sc.miniBoss + (s.bossKilled ? sc.boss : 0),
      extract: s.outcome === 'extracted' ? sc.extract : 0,
    });
    const rx = CONFIG.pass.runXp;
    const runXp = (s) => (s.time / 60) * rx.perMinute + s.kills * rx.perKill + (s.outcome === 'extracted' ? rx.extract : 0) + s.miniBossKills * rx.miniBoss + (s.bossKilled ? rx.boss : 0);
    const p3 = zoneResAll.filter((r) => r.zoneIndex === 0 && r.pol === 0);
    const full = fullRes.filter((r) => r.state === 'extracted');
    const groups = [
      ['extract 3:00', p3],
      ['full run', full],
      ['death bot', botRes],
      ['death lag', lagRes],
      ['death rand', randRes],
    ];
    const lines = ['', `[content] daily score ${JSON.stringify(sc)} · run XP ${JSON.stringify(rx)}`];
    const stats = {};
    for (const [name, rs] of groups) {
      const ps = rs.map((r) => parts(r.summary));
      const tot = ps.map((p) => Object.values(p).reduce((a, b) => a + b, 0));
      const share = {};
      for (const k of Object.keys(ps[0])) share[k] = mean(ps.map((p, i) => p[k] / tot[i]));
      const xp = median(rs.map((r) => runXp(r.summary)));
      stats[name] = { share, xp, score: median(tot) };
      lines.push(
        `[content] ${name.padEnd(12)} n ${String(rs.length).padStart(2)} · score median ${fmt(median(tot), 0).padStart(6)} (` +
          Object.entries(share).map(([k, v]) => `${k} ${fmt(v * 100, 0)} %`).join(', ') +
          `) · run XP median ${fmt(xp, 0)} · kills ${fmt(median(rs.map((r) => r.summary.kills)), 0)} · combo ${fmt(median(rs.map((r) => r.summary.bestCombo)), 0)}`,
      );
    }
    // daily score: kills never drown time, level, bosses and extraction
    for (const [name, st] of Object.entries(stats)) {
      assert.ok(st.share.kills <= 0.45, `${name}: kills are ${fmt(st.share.kills * 100, 0)} % of the daily score`);
      assert.ok(st.share.time + st.share.level >= 0.3, `${name}: time + level only ${fmt((st.share.time + st.share.level) * 100, 0)} %`);
    }
    assert.ok(stats['extract 3:00'].share.extract >= 0.15, 'the extraction bonus matters');
    assert.ok(stats['full run'].share.bosses >= 0.2, 'bosses matter');
    assert.ok(stats['full run'].score > stats['extract 3:00'].score * 1.4, 'going deeper pays');
    // pass XP per run: time-driven, kills a small part
    assert.ok(stats['extract 3:00'].xp >= 55 && stats['extract 3:00'].xp <= 110, `run XP of a 3-minute extraction ${fmt(stats['extract 3:00'].xp, 0)}`);
    assert.ok(stats['full run'].xp >= 130 && stats['full run'].xp <= 260, `run XP of a full run ${fmt(stats['full run'].xp, 0)}`);
    assert.ok(stats['death bot'].xp <= 330, `run XP of a long death run ${fmt(stats['death bot'].xp, 0)}`);
    // pass pacing: a regular player's run mix (55 % short extractions, 25 % full runs, 20 % deaths
    // later on); a regular day = 3 runs + 2.5 of 3 missions + login + daily, one run a day = 1 run +
    // 1.4 missions + login + the daily every other day (mission rates from the season simulation in
    // the stage-3 report). Targets: tier 30 after ~16–22 days, one run a day ends near tier 20–30.
    const P = CONFIG.pass;
    const loginXp = CONFIG.login.rewards.reduce((a, r) => a + (r.passXp || 0), 0) / CONFIG.login.rewards.length;
    const avgRun = 0.55 * stats['extract 3:00'].xp + 0.25 * stats['full run'].xp + 0.2 * stats['death lag'].xp;
    const day3 = 3 * avgRun + 2.5 * CONFIG.missions.passXp + loginXp + CONFIG.daily.passXp;
    const day1 = avgRun + 1.4 * CONFIG.missions.passXp + loginXp + CONFIG.daily.passXp / 2;
    const days = (P.tiers * P.xpPerTier) / day3;
    const tier1 = Math.min(P.tiers, Math.floor((day1 * P.seasonDays) / P.xpPerTier));
    lines.push(`[content] pass: ≈ ${fmt(day3, 0)} XP/day with 3 runs → tier ${P.tiers} after ${fmt(days, 1)} days · 1 run/day ≈ ${fmt(day1, 0)} XP → tier ${tier1} after ${P.seasonDays} days`);
    assert.ok(days >= 12 && days <= 24, `3 runs/day reach tier ${P.tiers} after ${fmt(days, 1)} days`);
    assert.ok(tier1 >= 18 && tier1 <= P.tiers, `1 run/day ends at tier ${tier1}`);
    // missions: tiers get harder; tier 0 fits one ordinary run, the top tier needs more than a short run
    const kept = median(p3.map((r) => r.summary.creditsKept));
    const per = { kills: median(p3.map((r) => r.summary.kills)), creditsKept: kept, level: median(p3.map((r) => r.summary.level)), time: median(p3.map((r) => r.summary.time)), bestCombo: median(p3.map((r) => r.summary.bestCombo)) };
    for (const m of CONFIG.missions.pool) {
      assert.equal(m.n.length, m.reward.length, `${m.id}: one reward per tier`);
      for (let t = 1; t < m.n.length; t++) {
        assert.ok(m.n[t] > m.n[t - 1], `${m.id}: tier ${t} must be harder`);
        assert.ok(m.reward[t] >= m.reward[t - 1], `${m.id}: tier ${t} must not pay less`);
      }
      if (!(m.stat in per)) continue;
      const v = per[m.stat];
      if (m.mode === 'max') assert.ok(m.n[0] <= v, `${m.id}: tier 0 (${m.n[0]}) not reached by a 3-minute run (${fmt(v, 0)})`);
      else assert.ok(m.n[0] <= 2 * v, `${m.id}: tier 0 (${m.n[0]}) needs more than two 3-minute runs (${fmt(v, 0)} each)`);
      // (the bot is almost never hit early, so its combos are far above a person's: the combo tiers
      // were measured offline with extra combo breaks, see CONFIG.missions)
      if (m.n.length > 2 && m.stat !== 'bestCombo') assert.ok(m.n[m.n.length - 1] > v, `${m.id}: the top tier (${m.n[m.n.length - 1]}) falls to one 3-minute run (${fmt(v, 0)})`);
    }
    lines.push(`[content] 3-minute run (median): ${Object.entries(per).map(([k, v]) => `${k} ${fmt(v, 0)}`).join(' · ')}`);
    console.log(lines.join('\n'));
  });

  test('purity: src/game uses no Math.random, Date, DOM or window', () => {
    const dir = new URL('../src/game/', import.meta.url);
    const files = readdirSync(dir).filter((f) => f.endsWith('.js'));
    for (const f of ['extraction.js', 'bosses.js']) assert.ok(files.includes(f), `${f} exists`);
    for (const f of files) {
      const src = readFileSync(new URL(f, dir), 'utf8').replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
      for (const bad of ['Math.random', 'Date.now', 'new Date', 'performance.now', 'window.', 'document.', 'localStorage']) {
        assert.ok(!src.includes(bad), `${f} uses ${bad}`);
      }
      // rngSpawn belongs to the director (fixed draws per group, daily seed): nothing else may use it
      if (f !== 'spawner.js' && f !== 'world.js') assert.ok(!src.includes('rngSpawn'), `${f} uses world.rngSpawn`);
      // world.view is the visible area: only auto-aim (weapons.js) may read it (fixed sim frame)
      if (f !== 'weapons.js' && f !== 'world.js') assert.ok(!/world\.view\b/.test(src), `${f} reads world.view`);
    }
  });
}
