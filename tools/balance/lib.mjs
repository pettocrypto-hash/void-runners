// tools/balance: shared helpers of the balance sims behind the 2.0.4 difficulty change (PLAN-SCHWIERIGKEIT.md,
// ARCHITECTURE.md §30). Read-only on the repo (imports only); lever patches change the imported CONFIG object in
// memory of the worker that runs the job. Not shipped (tools/ is outside the service worker).
// Since 2.0.4 the measured levers are in the game itself (achievements halved = 'ach1' + 'ach2', zone bosses
// 2–4 × 1,35 = 'zb135m', abilities vs bosses = 'abBoss4'): measure today's game with 'base' – applying those
// patches again would stack them. The other patches (recA, heatUp, …) are the reserve levers of the plan.
import { pathToFileURL, fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { availableParallelism } from 'node:os';

// VR_REPO=<dir> runs another tree that contains src/ (e.g. an old version: git archive <commit> src | tar -x -C <dir>);
// default: this repo
export const REPO = process.env.VR_REPO || fileURLToPath(new URL('../../', import.meta.url));
const imp = (p) => import(pathToFileURL(join(REPO, p)).href);

export const VIEW = { w: 400, h: 866 };
export const DT = 1 / 60;
export const LAG_EVERY = 12; // 'lag' = re-decide every 12 frames (0.2 s), like tests/sim.test.mjs

export async function load() {
  const G = await imp('src/game/index.js');
  const { CONFIG } = await imp('src/config.js');
  const M = {
    profile: await imp('src/meta/profile.js'),
    progression: await imp('src/meta/progression.js'),
    login: await imp('src/meta/login.js'),
    shop: await imp('src/meta/shop.js'),
    mining: await imp('src/meta/mining.js'),
  };
  return { G, CONFIG, M };
}

// small deterministic RNG for random card picks ('lagrand'), seeded from a string
export function rng(str) {
  let h = 1779033703 ^ str.length;
  for (let i = 0; i < str.length; i++) {
    h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  let a = h >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------------------------------------
// Lever patches (in memory only). Names are combined with '+', e.g. 'recA+recB'.
function zoneBossIds(C) {
  return C.zones.map((z) => z.boss);
}
function scaleZoneBosses(C, { hp = 1, dmg = 1 } = {}) {
  for (const id of zoneBossIds(C)) {
    const b = C.bosses[id];
    b.hp = Math.round(b.hp * hp);
    if (dmg !== 1) {
      b.damage *= dmg;
      for (const p of b.patterns) {
        if (typeof p.dmg === 'number') p.dmg *= dmg;
        if (p.ring && typeof p.ring.dmg === 'number') p.ring.dmg *= dmg;
      }
    }
  }
}
function scaleAchievements(C, map) {
  for (const a of C.achievements) if (a.id in map && a.reward) a.reward.credits = map[a.id];
}
const PATCHES = {
  base: () => {},
  // --- A: bosses harder (zone bosses only; mini-bosses untouched)
  hp125: (C) => scaleZoneBosses(C, { hp: 1.25 }),
  hp150: (C) => scaleZoneBosses(C, { hp: 1.5 }),
  dmg125: (C) => scaleZoneBosses(C, { dmg: 1.25 }),
  enrage60: (C) => {
    C.bosses.enrageAfter = 60;
  },
  phase: (C) => {
    C.bosses.phaseRate = 0.26;
    C.bosses.phaseCount = 0.4;
  },
  // recommended A package: a bit more HP, harder hits, sharper late phases, earlier enrage
  recA: (C) => {
    scaleZoneBosses(C, { hp: 1.25, dmg: 1.2 });
    C.bosses.phaseRate = 0.24;
    C.bosses.enrageAfter = 75;
  },
  // --- B: the free one-time / daily credits smaller (run income untouched)
  recB: (C) => {
    // the ten achievements a first run through OVERSEER unlocks: 3.750 → 1.650
    scaleAchievements(C, { extract1: 100, kills1k: 100, mini1: 100, boss1: 300, phalanx1: 150, combo100: 100, combo500: 300, level30: 150, evolve1: 100, book50: 250 });
    for (const m of C.missions.pool) m.reward = m.reward.map((r) => Math.round((r * 0.6) / 10) * 10);
    C.mining.rate = C.mining.rate.map((r, i) => (i === 0 ? 15 : r));
  },
  // --- code lever, in the game since 2.0.4 (src/game/abilities.js bossScale): abilities hit bosses on a fixed scale
  abBoss4: (C) => {
    C.abilities.bossDirector = 4;
  },
  abBoss25: (C) => {
    C.abilities.bossDirector = 2.5;
  },
  // config-only: the abilities stop one-shotting the whole horde (NOVA 55 one-shots every type but the brute)
  abNerf: (C) => {
    C.abilities.nova.damage = 30;
    C.abilities.storm.damage = 16;
    C.abilities.dash.damage = 18;
  },
  // zones 2–4: the zone boss a little tougher relative to the zone (bossHpMul × 1.2), zone 1 unchanged
  zb120: (C) => {
    for (let i = 1; i < C.zones.length; i++) C.zones[i].bossHpMul = Math.round(C.zones[i].bossHpMul * 1.2 * 100) / 100;
  },
  // config-only: fewer screen clears per run (NOVA 14 → 20 s, STORM 32 → 40 s)
  abCd: (C) => {
    C.abilities.nova.cooldown = 20;
    C.abilities.storm.cooldown = 40;
  },
  // diagnostics: NOVA without damage (knockback and bullet clearing stay) / NOVA at 15
  abNova1: (C) => {
    C.abilities.nova.damage = 0.01;
  },
  abNova15: (C) => {
    C.abilities.nova.damage = 15;
  },
  // marker for career.mjs: a zone-boss kill that extracts gives +1 heat more (emulated in the harness)
  bh1: () => {},
  zb135: (C) => {
    for (let i = 1; i < C.zones.length; i++) C.zones[i].bossHpMul = Math.round(C.zones[i].bossHpMul * 1.35 * 100) / 100;
  },
  // zb135 with the mini-bosses pinned: zones 2/3 have no miniHpMul (their JÄGER/PHALANX use bossHpMul),
  // so the implementation would set miniHpMul to the old bossHpMul there – only the zone boss gets tougher
  zb135m: (C) => {
    for (let i = 1; i < C.zones.length; i++) {
      const z = C.zones[i];
      if (z.miniHpMul === undefined) z.miniHpMul = z.bossHpMul;
      z.bossHpMul = Math.round(z.bossHpMul * 1.35 * 100) / 100;
    }
  },
  // like zb135m, but VOID-KERN only × 1.2 (its boss fight is weapons-only: STORM comes after it)
  zbmix: (C) => {
    const f = [1, 1.35, 1.2, 1.35];
    for (let i = 1; i < C.zones.length; i++) {
      const z = C.zones[i];
      if (z.miniHpMul === undefined) z.miniHpMul = z.bossHpMul;
      z.bossHpMul = Math.round(z.bossHpMul * f[i] * 100) / 100;
    }
  },
  zb160: (C) => {
    for (let i = 1; i < C.zones.length; i++) C.zones[i].bossHpMul = Math.round(C.zones[i].bossHpMul * 1.6 * 100) / 100;
  },
  // zones 2–4: less XP per kill (xpMul 1,3 / 1,7 / 2,3 → 1,15 / 1,4 / 1,8) – tuned before the abilities existed
  xpLow: (C) => {
    const v = [1, 1.15, 1.4, 1.8];
    for (let i = 1; i < C.zones.length; i++) C.zones[i].xpMul = v[i];
  },
  // only the run-1 achievement burst smaller (3.750 → 1.650), nothing else
  ach1: (C) => {
    scaleAchievements(C, { extract1: 100, kills1k: 100, mini1: 100, boss1: 300, phalanx1: 150, combo100: 100, combo500: 300, level30: 150, evolve1: 100, book50: 250 });
  },
  // B, second step: the chain bursts after the first kill smaller too (boss2–4, allBosses, funke500,
  // kills10k, mini10, earn10k: 11.900 → 6.250), on top of ach1
  ach2: (C) => {
    scaleAchievements(C, { boss2: 400, boss3: 800, boss4: 1500, allBosses: 1500, funke500: 750, kills10k: 400, mini10: 400, earn10k: 500 });
  },
  // --- C (config only): each heat level bites harder, pays the same (+15 % HP, +8 % damage per level)
  heatUp: (C) => {
    C.heat.hp = 0.15;
    C.heat.damage = 0.08;
  },
  // --- C: heat bites a little more per level, pays a little less (late game)
  recC: (C) => {
    C.heat.hp = 0.15;
    C.heat.damage = 0.06;
    C.heat.credits = 0.2;
  },
  // --- 2.1 (PLAN-2.1.md §4, user feedback 04.12.2026 after testing all zones: far too easy, credits too easy).
  // Measured against the 2.0.4 tree (d93c3a8); once the game carries these values, measure it with 'base'.
  // The game carries the rule now (CONFIG.zoneStep hp 0,1 / damage 0,05, a heat cap per zone, creditMul as in 2.0.4,
  // heat.credits 0,15): on this tree the z21 patches would stack on it – use them with VR_REPO on a 2.0.4 tree, and
  // compare variants of today's game with the overrides of zone-pay.mjs / income-mix.mjs (step= cm= caps= hc=).
  // z21: the user's rule – horde and mini-bosses of zones 2 / 3 / 4 hold +20 / 40 / 60 % more, the zone bosses
  // +55 / 75 / 95 % over 2.0.3 (dailyBossHpMul is the 2.0.3 value): SANDWURM 55.800, VOID-HERZ 68.500, TEMPEST 78.600.
  // Zone 1 and xpMul stay. z21s10 / z21s30: the same rule with a 10 % / 30 % step (to bracket the user's 20 %).
  z21: (C) => zoneStep(C, 0.2),
  z21s10: (C) => zoneStep(C, 0.1),
  z21s30: (C) => zoneStep(C, 0.3),
  // the same step for what the zone's enemies, bosses and lightning deal (damageMul 1,1 / 1,2 / 1,25 → 1,32 / 1,68 / 2,0)
  z21dmg: (C) => {
    for (let i = 1; i < C.zones.length; i++) C.zones[i].damageMul = Math.round(C.zones[i].damageMul * (1 + 0.2 * i) * 100) / 100;
  },
  // half the step for damage (1,21 / 1,44 / 1,63): the middle between the user's rule alone and z21dmg
  z21dmgH: (C) => {
    for (let i = 1; i < C.zones.length; i++) C.zones[i].damageMul = Math.round(C.zones[i].damageMul * (1 + 0.1 * i) * 100) / 100;
  },
  // later zones pay less (creditMul 1,5 / 2,2 / 3,0 → 1,3 / 1,6 / 2,0), each heat level +15 % instead of +25 %
  z21cr: (C) => {
    const v = [1, 1.3, 1.6, 2.0];
    for (let i = 1; i < C.zones.length; i++) C.zones[i].creditMul = v[i];
    C.heat.credits = 0.15;
  },
  // only the zones pay less, heat stays (decision 8's alternative)
  z21crZ: (C) => {
    const v = [1, 1.3, 1.6, 2.0];
    for (let i = 1; i < C.zones.length; i++) C.zones[i].creditMul = v[i];
  },
};
// 2.1: one step per zone. Horde and mini-bosses × (1 + step × zone index) on today's values; zone bosses
// 2.0.3 value × (1,35 + step × zone index) – the 2.0.4 package plus the same step.
function zoneStep(C, step) {
  for (let i = 1; i < C.zones.length; i++) {
    const z = C.zones[i];
    const f = 1 + step * i;
    const mini = z.miniHpMul ?? z.bossHpMul;
    z.hpMul = Math.round(z.hpMul * f * 1000) / 1000;
    z.miniHpMul = Math.round(mini * f * 1000) / 1000;
    z.bossHpMul = Math.round(z.dailyBossHpMul * (1.35 + step * i) * 10000) / 10000;
  }
}
export function applyPatch(C, name) {
  for (const part of String(name || 'base').split('+')) {
    const fn = PATCHES[part];
    if (!fn) throw new Error(`unknown patch ${part}`);
    fn(C);
  }
}

// ---------------------------------------------------------------------------------------------
// One run. job: { seed, mode 'bot'|'lag'|'lagrand', zone, heat, meta, locked, abilities, extractAt, extractFinal, cap }
export function runOne(env, job) {
  const { G } = env;
  const opts = {
    seed: job.seed,
    characterId: job.character || 'vex',
    view: VIEW,
    zoneIndex: job.zone || 0,
    heat: job.heat || 0,
    meta: job.meta || null,
    runId: job.runId || `run:${job.seed}`,
  };
  if (job.locked) opts.lockedAbilities = job.locked;
  const world = G.createWorld(opts);
  world.bot = { extractAt: job.extractAt ?? 0, extractFinal: job.extractFinal ?? true, abilities: !!job.abilities };
  const every = job.mode === 'bot' ? 1 : LAG_EVERY;
  // 'lagrand': every card at random; 'lagmix': half the picks like the bot, half at random (a player who
  // knows some synergies – the plan's "typical new player" guess, not a measured human)
  const pick = job.mode === 'lagrand' ? rng(`cards:${job.seed}`) : null;
  const mix = job.mode === 'lagmix' ? rng(`mix:${job.seed}`) : null;
  const input = { mx: 0, my: 0, ab: 0 };
  const held = { mx: 0, my: 0, ab: 0 };
  let lagLeft = 0;
  let bossAt = null;
  let bossKillAt = null;
  let hpAtBoss = null;
  let levelAtBoss = null;
  let miniDur = [];
  let miniStart = null;
  const cap = job.cap || 900;
  let guard = 0;
  while (world.time < cap) {
    if (world.state === 'levelup') {
      if (++guard > 500) throw new Error('levelup loop');
      let idx;
      if (pick) idx = Math.floor(pick() * world.levelChoices.length);
      else if (mix) idx = mix() < 0.5 ? G.botChoose(world) : Math.floor(mix() * world.levelChoices.length);
      else idx = G.botChoose(world);
      G.applyChoice(world, idx);
      continue;
    }
    if (world.state === 'portal') {
      if (++guard > 5) throw new Error('portal loop');
      G.chooseExtraction(world, G.botPortal(world));
      continue;
    }
    guard = 0;
    if (world.state !== 'playing') break;
    if (--lagLeft <= 0) {
      G.botInput(world, held);
      lagLeft = every;
    }
    input.mx = held.mx;
    input.my = held.my;
    input.ab = held.ab || 0;
    held.ab = 0; // an ability press is a single event
    G.stepWorld(world, DT, input);
    const ev = world.events;
    for (let i = 0; i < ev.count; i++) {
      const e = ev.items[i];
      if (e.type === 'spawnBoss') {
        if (e.a === 2 && bossAt === null) {
          bossAt = world.time;
          hpAtBoss = world.player.hp / world.player.maxHp;
          levelAtBoss = world.level;
        } else if (e.a === 1 && miniStart === null) miniStart = world.time;
      } else if (e.type === 'kill') {
        if (e.a & 4 && bossKillAt === null) bossKillAt = world.time;
        else if (e.a & 2 && miniStart !== null) {
          miniDur.push(world.time - miniStart);
          miniStart = null;
        }
      }
    }
    ev.clear();
  }
  const s = G.getRunSummary(world);
  const dc = s.deathContext;
  const bossHpLeft = bossAt !== null && bossKillAt === null && dc && dc.boss && dc.boss.kind === 2 ? dc.boss.hpFrac : null;
  return {
    seed: job.seed,
    mode: job.mode,
    zone: opts.zoneIndex,
    heat: opts.heat,
    outcome: s.outcome,
    time: Math.round(world.time),
    reachedBoss: bossAt !== null,
    bossKilled: bossKillAt !== null,
    killSecs: bossKillAt !== null ? Math.round(bossKillAt - bossAt) : null,
    diedInFightAfter: bossAt !== null && bossKillAt === null && s.outcome === 'dead' ? Math.round(world.time - bossAt) : null,
    bossHpLeft: bossHpLeft === null ? null : Math.round(bossHpLeft * 100) / 100,
    hpAtBoss: hpAtBoss === null ? null : Math.round(hpAtBoss * 100) / 100,
    levelAtBoss,
    firstMini: miniDur.length ? Math.round(miniDur[0]) : null,
    creditsKept: s.creditsKept,
    level: s.level,
    kills: s.kills,
    summary: s,
  };
}

export const med = (a) => {
  const b = a.filter((v) => typeof v === 'number').sort((x, y) => x - y);
  if (!b.length) return null;
  return b.length % 2 ? b[(b.length - 1) / 2] : (b[b.length / 2 - 1] + b[b.length / 2]) / 2;
};
export const range = (a) => {
  const b = a.filter((v) => typeof v === 'number');
  return b.length ? `${Math.min(...b)}–${Math.max(...b)}` : '–';
};

// workers=N: default 4, at most all cores but two (2.1: the 2.0.4 scripts capped it at 4)
export const workerLimit = (n) => Math.max(1, Math.min(availableParallelism() - 2, +n || 4));

// Worker pool: at most `limit` workers, one worker per job (fresh module state, so patches never leak).
// map (2.2 C, tools/balance/weekly.mjs): applied to each result as it arrives – a large one (a per-second trace) is
// reduced at once instead of kept for every job.
export async function pool(scriptUrl, jobs, limit, Worker, map) {
  const res = new Array(jobs.length);
  let next = 0;
  let active = 0;
  let done = 0;
  await new Promise((resolve, reject) => {
    const launch = () => {
      while (active < limit && next < jobs.length) {
        const idx = next++;
        active++;
        const wk = new Worker(scriptUrl, { workerData: jobs[idx] });
        wk.once('message', (r) => (res[idx] = typeof map === 'function' ? map(r) : r));
        wk.once('error', reject);
        wk.once('exit', () => {
          active--;
          done++;
          if (done === jobs.length) resolve();
          else launch();
        });
      }
    };
    if (!jobs.length) resolve();
    else launch();
  });
  return res;
}
