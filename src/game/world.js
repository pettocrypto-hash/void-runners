// World creation, fixed-step update order (ARCHITECTURE §5.2 / §13.2) and run summary (§5.8 / §13.2).
import { CONFIG } from '../config.js';
import { RNG } from '../core/rng.js';
import { SpatialGrid } from '../core/grid.js';
import { EventQueue } from '../core/events.js';
import { createPlayer, updatePlayer, xpForLevel, reviveCore } from './player.js';
import { createStats, recomputeStats } from './stats.js';
import { createEnemyPools, updateEnemies, updateEnemyBullets } from './enemies.js';
import { createDirector, updateSpawner, updateDirectorValues } from './spawner.js';
import { createBulletPool, updateBullets } from './projectiles.js';
import { createPickupPool, updatePickups } from './pickups.js';
import { updateWeapons } from './weapons.js';
import { addWeapon, checkLevelUp, checkChest } from './upgrades.js';
import { BOSS_TYPES, createBossState, updateBosses } from './bosses.js';
import { checkPortal, firstPortalAt, updateExtraction } from './extraction.js';
import { createHazardPool, createStorm, updateCracks, updateHazards, updateStorm } from './hazards.js';
import { createAbilities, updateAbilities } from './abilities.js';
import { buildRules, buildWeekRules, weekOf, weekPay } from './rules.js';
import { ABYSS_ZONE, createAbyss, updateAbyss } from './abyss.js';
import { checkPact } from './pacts.js';

/**
 * 2.1: the highest heat a run in `zone` plays at (zone.heatMax, never above CONFIG.heat.max; a zone without one:
 * heat.max). Heat used to be one value for every zone, so it could be filled up in zone 1 and then farmed there
 * or carried into a zone the player had never seen (user feedback 04.12.2026). meta/shop.zoneHeatMax is the same
 * rule for the profile: an extraction raises heat only up to the cap of the zone it happened in.
 */
function zoneHeatMax(zone) {
  const max = CONFIG.heat.max;
  return zone && typeof zone.heatMax === 'number' && zone.heatMax >= 0 ? Math.min(max, Math.floor(zone.heatMax)) : max;
}

function heatMods(zone, zoneIndex, heat, daily) {
  const h = CONFIG.heat;
  // 2.1: the zone step (CONFIG.zoneStep, user feedback 04.12.2026: every zone clearly harder than the one before).
  // Never in the daily: 2.0.1–2.0.4 post to the same daily boards (worker MIN_VERSION 2.0.1), so it keeps the
  // 2.0.4 world – no step, the 2.0.3 zone boss (dailyBossHpMul) and what it paid (dailyCreditMul).
  const s = (!daily && CONFIG.zoneStep) || null;
  const hpStep = s ? (+s.hp || 0) * zoneIndex : 0;
  const dmgStep = s ? (+s.damage || 0) * zoneIndex : 0;
  const boss = zone.bossHpMul ?? zone.hpMul ?? 1;
  // the 2.0.3 zone boss: what the daily fights, and what the zone step counts on (like the +35 % of 2.0.4)
  const boss203 = zone.dailyBossHpMul ?? boss;
  // 2.1.2: the zone boss alone – more HP and faster patterns per zone, and a cache that grows with its HP
  // (CONFIG.zoneStep.bossHp / bossRate / bossPay). Never in the daily.
  // Heat already hardens the boss, so the step fades with it: at the zone's heat cap only (1 - bossHeatFade) of
  // it is left – otherwise the last zone at full heat is a wall.
  const cap = zoneHeatMax(zone);
  const keep = s && cap > 0 ? 1 - (+s.bossHeatFade || 0) * Math.min(1, heat / cap) : 1;
  const bossPlain = daily ? boss203 : boss + boss203 * hpStep; // 2.1.1
  const bossBase = bossPlain * (s ? 1 + (+s.bossHp || 0) * zoneIndex * keep : 1); // before heat
  const z0 = CONFIG.zones[0];
  const hp0 = (z0.bossHpMul ?? z0.hpMul ?? 1) * ((CONFIG.bosses[z0.boss] || {}).hp || 1);
  // what the cache is paid by: the boss at heat 0 (heat pays through mods.credits)
  const hpZ = bossPlain * (s ? 1 + (+s.bossHp || 0) * zoneIndex : 1) * ((CONFIG.bosses[zone.boss] || {}).hp || 1);
  return {
    hp: (zone.hpMul ?? 1) * (1 + hpStep) * (1 + heat * h.hp),
    bossHp: bossBase * (1 + heat * h.hp),
    // 2.0: mini-bosses (zone.miniHpMul, default the zone boss multiplier)
    miniHp: (zone.miniHpMul ?? boss) * (1 + hpStep) * (1 + heat * h.hp),
    damage: (zone.damageMul ?? 1) * (1 + dmgStep) * (1 + heat * h.damage),
    speed: 1 + heat * h.speed,
    spawn: 1 + heat * h.spawnRate,
    spawnMax: 1 + heat * h.spawnRate * 0.5,
    // XP of normal enemies (zone only: heat already adds spawns); offsets the zone's tougher horde
    xp: zone.xpMul ?? 1,
    // every credit source (drops, caches, chests, credit cards) × heat bonus × zone.creditMul
    credits: ((daily ? zone.dailyCreditMul : undefined) ?? zone.creditMul ?? 1) * (1 + heat * h.credits),
    // 2.1.1: boss caches, chest credits and credit cards × run.cacheScale – no such key in the daily, whose
    // mods stay exactly what 2.0.4 had (tests/balance-2.1.test.mjs)
    ...(daily ? null : { cache: CONFIG.run.cacheScale ?? 1 }),
    // 2.1.2: the zone boss's patterns run this much faster (zone 1: 1), and its cache and chest pay
    // (its HP over the zone-1 boss's HP at heat 0) ^ zoneStep.bossPay instead of the zone's creditMul – a tougher
    // boss pays more, but far less than it is tougher. No such keys in the daily.
    ...(daily || !s ? null : {
      bossRate: 1 + (+s.bossRate || 0) * zoneIndex * keep,
      bossDamage: 1 + (+s.bossDamage || 0) * zoneIndex * keep,
      bossPay: +s.bossPay > 0 && hp0 > 0 ? Math.pow(hpZ / hp0, +s.bossPay) / (zone.creditMul ?? 1) : 1,
    }),
    // 2.1.2: what a credit source pays (kill drops: pickups.dropCredit, boss caches and chests, credit cards). 1
    // outside the daily; the daily rolls its drops as in 2.1.0 and pays what a normal run in that zone pays
    // (CONFIG.daily.runPay) – in whole credits, so nothing picked up ever shows „+0"; 2.2 C: createWorld sets a
    // weekly run's own pay over this 1 (opts.weekly.pay, user decision F1)
    pay: daily ? (CONFIG.daily.runPay ?? 1) * ((zone.creditMul ?? 1) / (zone.dailyCreditMul ?? zone.creditMul ?? 1)) : 1,
  };
}

/**
 * 2.2 C QA (user decision C1: a week pays at most what the player's highest open zone pays): the zone boss's cache
 * and chest pay by its toughness (mods.bossPay, 2.1.2), not by the zone's creditMul – so mods.pay alone let a week
 * above the highest open zone pay more for its boss than the boss of that zone (zone 2: 108 instead of 80 credits).
 * The boss's mods.bossPay of a weekly run: what makes its cache and chest (× mods.credits × mods.pay) at most what the
 * zone boss of `payZone` pays in a normal run at heat 0; never more than its own. No cap without a payZone below
 * the week's zone (the zone is open: pay is 1 there anyway).
 */
function weekBossPay(mods, zoneIndex, payZone) {
  const own = mods.bossPay ?? 1;
  if (!Number.isInteger(payZone) || payZone < 0 || payZone >= zoneIndex) return own;
  const top = heatMods(CONFIG.zones[payZone], payZone, 0, false);
  const cap = (top.credits * (top.bossPay ?? 1)) / (mods.credits * (mods.pay ?? 1));
  return Number.isFinite(cap) && cap > 0 && cap < own ? cap : own;
}

/**
 * 2.2 A: world.mods of an abyss run – ION-STURM at heat 0, as a normal run there. 2.3 C: mods.pay 1 – the abyss pays
 * its fixed wage (CONFIG.abyss.wage) and nothing else, so no pay factor (2.2's CONFIG.abyss.pay is gone). createWorld
 * uses it, snapshot.js checks a restored abyss run against it.
 */
export function abyssMods() {
  const m = heatMods(CONFIG.zones[ABYSS_ZONE], ABYSS_ZONE, 0, false);
  m.pay = 1;
  return m;
}

/**
 * opts: { seed = 'dev', characterId = 'vex', zoneIndex = 0, heat = 0, meta = null,
 *         view = { w: 400, h: 720 }, daily = false, runId = null, skin = null, relic = null, weekly = null }
 * heat (2.1): a run plays at most at its zone's heat cap (CONFIG.zones[i].heatMax); world.heat, the run summary
 *   and everything derived from them carry that heat, not the heat passed in.
 * relic (2.2, PLAN-2.2.md §2): a CONFIG.relics id → world.rules (game/rules.js buildRules: plain numbers, a fresh
 *   object) and summary.relic. Ignored in the daily and for anything that is not a relic id (world.rules null, the
 *   run as without it); the simulation checks no unlock (meta/relics.js runRelic does).
 * weekly (2.2 C, PLAN-2.2.md C): { week: 'YYYY-MM-DD', mutators: [1–2 CONFIG.weekly.mutators ids], pay, payZone } – the
 *   weekly challenge. Fair like the daily (heat 0, no meta bonuses, no relic: world.rules = buildWeekRules(mutators)), but
 *   in the world of a normal run (zone step, CONFIG.xp, credit flow, bossScale) – world.daily stays false, so no
 *   daily path changes. mods.pay = pay within [WEEK_PAY_MIN, 1] (user decision F1: the shell's meta/weekly.weeklyPay
 *   – a week in a zone above the player's best pays what that best zone pays), 1 when pay is not a number. payZone
 *   (2.2 C QA): the player's highest open zone (meta/weekly.weeklyPayZone) – the zone boss of a week above it pays
 *   at most what that zone's boss pays (weekBossPay); no cap when it is missing or not below the week's zone.
 *   Ignored in the daily; garbage (another week form, refused mutators) is no weekly run: world.weekly null and
 *   the run plays as without the option (main.js never starts such a run).
 * abyss (2.2 A, PLAN-2.2.md §1): true | { dev: true } – DER ABGRUND (game/abyss.js). It forces zoneIndex 3 (ION-STURM's
 *   values: world.mods = abyssMods()), heat 0, no daily, no weekly run and no relic, whatever is passed for them; the
 *   zone is CONFIG.abyss.zone, no portal or boss is scheduled (nextPortalAt = nextMiniBossAt = Infinity: the abyss
 *   brings its own), world.abyss = createAbyss(dev) and world.rngAbyss = rng.fork('abyss') (null in every other run, so
 *   no other stream moves). meta, skin, character, seed, runId, view, landscape and lockedAbilities as in a normal run.
 *   { dev: true }: a test run from the start (summary.abyssDev). Any other value: no abyss run.
 * meta (MetaBonuses, stage 2, from meta/shop.computeMetaBonuses):
 *   { add?: {stat: n}, pct?: {stat: n}, rerolls?: n, revives?: n, retention?: n, weapons?: [id],
 *     abilities?: { nova, dash, storm } (2.0 Phase 5: levels 1 … CONFIG.abilities.maxLevel, default 1),
 *     mul?: {stat: n} (2.1: factors on the final stat – the worn skin's bonus, game/stats.js) }
 * daily (stage 3): the fair daily challenge always plays at heat 0 without meta bonuses (no shop
 *   stats, rerolls, Phönix, vault, arsenal weapons or ability levels), whatever the caller passes; auto-aim uses the
 *   fixed CONFIG.targeting.dailyView, so a seed plus the same inputs give the same run on every screen.
 * skin (stage 3, purely visual): { color, trail } | null → player.color / player.trailColor
 *   (default: the character colour for both; a skin without trail uses its ship colour).
 */
/**
 * 2.0: the run's fixed simulation frame (never world.view, so a seed plays the same on every screen
 * of that orientation). Portrait = CONFIG.view as in 1.x; landscape turns it by 90° and uses its own
 * attack frame (CONFIG.view.landscape). The orientation is set in the menu only, so it holds for a run.
 *   spawnHW / spawnHH  half the spawn and recycling frame      leashHW / leashHH  boss leash
 *   attackHW, up, down attacks, teleports, strikes             orbit  shooter keep-distance cap
 *   aimW / aimH        daily auto-aim box (CONFIG.targeting.dailyView)
 */
export function makeFrame(landscape) {
  const V = CONFIG.view;
  const T = CONFIG.targeting && CONFIG.targeting.dailyView ? CONFIG.targeting.dailyView : { w: V.simWidth, h: V.safeHeight };
  if (landscape !== true) {
    return {
      landscape: false,
      spawnHW: V.simWidth * 0.5,
      spawnHH: V.simHeight * 0.5,
      leashHW: V.simWidth * 0.5,
      leashHH: Math.min(V.simHeight, V.safeHeight) * 0.5,
      attackHW: V.simWidth * 0.5,
      up: V.safeUp,
      down: V.safeDown,
      orbit: V.simWidth * 0.5,
      aimW: T.w,
      aimH: T.h,
    };
  }
  const L = V.landscape;
  return {
    landscape: true,
    spawnHW: V.simHeight * 0.5,
    spawnHH: V.simWidth * 0.5,
    leashHW: Math.min(V.simHeight, V.safeHeight) * 0.5,
    leashHH: V.simWidth * 0.5,
    attackHW: L.attackHalfWidth,
    up: L.safeUp,
    down: L.safeDown,
    orbit: Math.min(L.attackHalfWidth, (L.safeUp + L.safeDown) * 0.5),
    aimW: T.h,
    aimH: T.w,
  };
}

export function createWorld(opts = {}) {
  const seed = opts.seed ?? 'dev';
  const characterId = CONFIG.characters[opts.characterId] ? opts.characterId : 'vex';
  // 2.2 A: DER ABGRUND – zone 4 at heat 0, never the daily, a weekly run or a relic (see above)
  const abyss = opts.abyss === true || (opts.abyss !== null && typeof opts.abyss === 'object');
  const zoneIndex = abyss ? ABYSS_ZONE : Math.max(0, Math.min(CONFIG.zones.length - 1, opts.zoneIndex | 0));
  const daily = !abyss && !!opts.daily;
  // 2.2 C: the weekly challenge – never together with the daily (the daily keeps every rule of its own)
  const weekly = daily || abyss ? null : weekOf(opts.weekly);
  const zone = CONFIG.zones[zoneIndex];
  // 2.1: at most the zone's heat cap, whatever heat the profile carries (world.heat is what the run plays at)
  // (2.1 review: whole and finite like the meta layer's runHeat – 2.5 played as 2.5 and Infinity as the cap)
  const rawHeat = Math.floor(Number(opts.heat));
  const heat = daily || weekly !== null || abyss || !Number.isFinite(rawHeat) ? 0 : Math.max(0, Math.min(zoneHeatMax(zone), rawHeat));
  const meta = daily || weekly !== null ? null : opts.meta || null;
  // 2.2 relics: the run's rules – null for a normal run, the daily and a garbage id (every consumer tests for it);
  // 2.2 C: a weekly run plays its mutators' rules and never a relic; 2.2 A: the abyss neither
  const rules = abyss ? null : weekly !== null ? buildWeekRules(weekly.mutators) : buildRules(opts.relic, { daily });
  const mods = abyss ? abyssMods() : heatMods(zone, zoneIndex, heat, daily);
  if (weekly !== null) {
    mods.pay = weekPay(opts.weekly.pay); // 2.2 C (F1): × every credit as it is banked
    mods.bossPay = weekBossPay(mods, zoneIndex, opts.weekly.payZone); // 2.2 C QA: … and its zone boss as well
  }
  const rng = new RNG(seed);
  const pools = createEnemyPools();
  const enemyKills = {};
  for (const type in CONFIG.enemies) enemyKills[type] = 0;
  for (let i = 0; i < BOSS_TYPES.length; i++) enemyKills[BOSS_TYPES[i]] = 0;
  const run = CONFIG.run;
  const metaRetention = meta && +meta.retention > 0 ? +meta.retention : 0;

  const world = {
    seed,
    rng,
    // Separate streams keep a seed's run stable (daily seed): rngSpawn is consumed ONLY by director
    // group decisions with a fixed number of draws per group, so how the player moves or kills never
    // shifts which enemies come. Everything whose draw count depends on play uses rngAI.
    rngSpawn: rng.fork('spawn'),
    rngCards: rng.fork('cards'),
    rngLoot: rng.fork('loot'),
    rngAI: rng.fork('ai'), // per-enemy AI/cosmetic draws, splitter splits, pack scatter, cheats
    rngEvents: rng.fork('events'), // scripted events: director events, portal and boss spawns (fixed draws)
    rngBoss: rng.fork('boss'), // boss attack details (play-dependent)
    rngStorm: rng.fork('storm'), // 2.0: the zone's lightning (fixed draws per volley; a fork never advances rng)
    // 2.2 A: the depth bosses' and mini-bosses' spots (bosses.js); 2.3: the pacts offered (pacts.js), the elite packs'
    // spots (spawner.js) and the cracks (hazards.js)
    rngAbyss: abyss ? rng.fork('abyss') : null,
    runId: opts.runId ?? null,
    time: 0,
    tick: 0,
    state: 'playing',
    view: {
      w: (opts.view && opts.view.w) || CONFIG.view.width,
      h: (opts.view && opts.view.h) || CONFIG.view.height,
    },
    frame: makeFrame(opts.landscape === true), // 2.0: the fixed simulation frame of this run (portrait / landscape)
    zoneIndex,
    zone: abyss ? CONFIG.abyss.zone : zone, // 2.2 A: the abyss's own (its mix, palette and music; zones[3] gives the mods)
    heat,
    daily,
    weekly, // 2.2 C: null or { week: 'YYYY-MM-DD', mutators: [ids] } – the weekly challenge (rules: its mutators)
    abyss: abyss ? createAbyss(opts.abyss.dev === true) : null, // 2.2 A: DER ABGRUND (game/abyss.js), null otherwise
    characterId,
    character: CONFIG.characters[characterId],
    meta,
    rules, // 2.2 relics (game/rules.js): null or { id, maxHp, damage, cooldown, weaponSlots, … } – never in world.mods
    mods,
    player: createPlayer(characterId, opts.skin),
    enemies: pools.enemies,
    bullets: createBulletPool(),
    enemyBullets: pools.enemyBullets,
    pickups: createPickupPool(),
    hazards: createHazardPool(), // 2.0: strikes, trails, boss beams and the storm eye (hazards.js)
    storm: createStorm(), // 2.0: the zone's lightning schedule (zone.storm)
    grid: new SpatialGrid(CONFIG.limits.gridCell, CONFIG.limits.enemies),
    weapons: [],
    passives: {},
    stats: createStats(),
    level: 1,
    xp: 0,
    xpToNext: xpForLevel(1, daily),
    pendingLevelUps: 0,
    levelChoices: [],
    choiceSource: 'level', // 'level' | 'chest' (offer of the current 'levelup' state)
    rerolls: CONFIG.run.freeRerolls + ((meta && meta.rerolls) | 0),
    adRerolls: 0, // stage 3: rerolls granted by rewarded ads this run (grantRerolls, ≤ CONFIG.ads.rerollsPerRun)
    autoRevives: Math.max(0, (meta && meta.revives) | 0), // Phönix-Protokoll revives left
    retention: Math.min(run.retentionMax, run.deathRetention + metaRetention), // credit share kept on death
    abandoned: false,
    kills: 0,
    credits: 0,
    combo: { count: 0, timer: 0, best: 0 },
    damageDealt: 0, // capped at the HP each enemy had left (balance tests)
    damageOutput: 0, // 2.0 QA: every hit in full, overkill included (results screen, combat.js)
    damageTaken: 0,
    enemyKills,
    evolutions: [],
    revives: 0,
    events: new EventQueue(CONFIG.limits.events),
    debug: { god: false },
    director: createDirector(),
    mergeT: 0,
    bot: null, // autoplay scratch state + optional policy (bot.js: extractAt, extractFinal)
    // stage 2: extraction (extraction.js)
    portal: null, // null | { x, y, r, life, maxLife, final, charge, index, id }
    portalsOpened: 0,
    portalsDeclined: 0,
    extractedAt: null,
    // 2.2 relics: Zeitdruck moves the zone boss – and with it the portal slot it takes – to rules.bossAt
    // 2.2 A: the abyss has no planned portal – the golden one after a depth boss is its only exit
    nextPortalAt: abyss ? Infinity : firstPortalAt(rules !== null && rules.bossAt > 0 ? rules.bossAt : CONFIG.bosses.zoneAt),
    // stage 2: bosses (bosses.js) and chests
    boss: null, // the boss shown in bossBar (enemy object) or null
    bossBar: null, // null | { name, title, kind, hp, maxHp, phase, color, accent }
    bossState: createBossState(), // internal
    // 2.2 relics: Zeitdruck's first mini-boss (then every CONFIG.bosses.miniEvery as usual)
    // 2.2 A: the abyss brings its mini-bosses with its depths (bosses.spawnAbyssBosses)
    nextMiniBossAt: abyss ? Infinity : rules !== null && rules.miniFirstAt > 0 ? rules.miniFirstAt : CONFIG.bosses.miniFirstAt,
    zoneBossDone: false,
    miniBossKills: 0,
    payCarry: 0, // 2.1.2: the daily's credit drops not yet paid as a whole credit (pickups.dropCredit)
    creditFlowPaid: 0, // 2.1.1: credits (before multipliers) the kills have dropped so far – pickups.creditFlow
    bossKilled: false,
    pendingChests: 0,
    chestsOpened: 0,
    // 2.0 Phase 5: special abilities (abilities.js) – levels, cooldowns, the dash and the storm
    // 2.0: not unlocked yet (main.js, shop.js lockedAbilities); 2.2 relics: Stille locks every one for the run
    abilities: createAbilities(meta, rules !== null && rules.noAbilities ? CONFIG.abilities.order : opts.lockedAbilities),
  };
  recomputeStats(world);
  world.player.hp = world.stats.maxHp;
  world.player.maxHp = world.stats.maxHp;
  addWeapon(world, world.character.startWeapon);
  updateDirectorValues(world);
  return world;
}

function rebuildGrid(world) {
  const grid = world.grid;
  grid.clear();
  const pool = world.enemies;
  for (let i = 0; i < pool.count; i++) {
    const e = pool.items[i];
    if (e.alive) grid.insert(e);
  }
}

function updateCombo(world, dt) {
  const c = world.combo;
  if (c.timer > 0) {
    c.timer -= dt;
    if (c.timer <= 0) {
      c.timer = 0;
      c.count = 0;
    }
  }
}

function checkDeath(world) {
  const p = world.player;
  if (p.hp > 0 || !p.alive) return false;
  if (world.debug.god) {
    p.hp = 1;
    return false;
  }
  if (world.autoRevives > 0) {
    // Phönix-Protokoll: automatic revive (event revive, a = 1), the run goes on
    world.autoRevives--;
    reviveCore(world, CONFIG.player.phoenixHp, true);
    return false;
  }
  p.hp = 0;
  p.alive = false;
  p.vx = 0;
  p.vy = 0;
  world.state = 'dead';
  world.events.emit('death', p.x, p.y, 0, 0, 0, null);
  return true;
}

/**
 * One fixed simulation step. No-op unless world.state === 'playing'. input = { mx, my, ab? }
 * (ab, 2.0 Phase 5: 0 none, 1 NEON NOVA, 2 PHANTOM DASH, 3 VOID STORM – tried once this step).
 */
export function stepWorld(world, dt, input) {
  if (world.state !== 'playing') return;
  world.time += dt;
  world.tick++;
  updatePlayer(world, dt, input);
  updateAbilities(world, dt, input); // 2.0: cooldowns, input.ab, dash flight, storm
  updateSpawner(world, dt);
  rebuildGrid(world);
  updateEnemies(world, dt);
  updateWeapons(world, dt);
  updateBullets(world, dt);
  updateEnemyBullets(world, dt);
  updatePickups(world, dt);
  if (world.abyss !== null) updateAbyss(world, dt); // 2.2 A: the abyss clock – what comes due spawns in updateBosses
  updateBosses(world, dt);
  updateStorm(world, dt);
  if (world.abyss !== null) updateCracks(world, dt); // 2.3 B: the cracks in the ground (loads.cracks)
  updateHazards(world, dt);
  updateExtraction(world, dt);
  updateCombo(world, dt);
  world.enemies.sweep();
  world.bullets.sweep();
  world.enemyBullets.sweep();
  world.pickups.sweep();
  world.hazards.sweep();
  // death (or automatic revive) first, then the portal decision, then the abyss's pacts (2.3 D: state 'pact'), then
  // chests before level-ups
  if (checkDeath(world)) return;
  if (checkPortal(world)) return;
  if (world.abyss !== null && checkPact(world)) return;
  if (!checkChest(world)) checkLevelUp(world);
}

/**
 * 'playing' | 'levelup' | 'portal' | 'pact' (2.3 D) → 'dead' ("RUN AUFGEBEN" counts as a death; never auto-revived).
 * Returns false in any other state.
 */
export function abandonRun(world) {
  const s = world.state;
  if (s !== 'playing' && s !== 'levelup' && s !== 'portal' && s !== 'pact') return false;
  const p = world.player;
  world.abandoned = true;
  p.hp = 0;
  p.alive = false;
  p.vx = 0;
  p.vy = 0;
  world.state = 'dead';
  world.events.emit('death', p.x, p.y, 0, 0, 0, null);
  return true;
}

/**
 * Stage 3 (§14.3): what the player was close to when the run ended – for the near-miss notes
 * ("Das Portal war nur 6 s entfernt", "OVERSEER hatte nur noch 9 % HP"). portalOpen: a portal was
 * open; nextPortalIn: s until the next scheduled portal (0.1 s steps, null if none is scheduled);
 * boss: the boss in the boss bar (kind 1 mini-boss / 2 zone boss, hpFrac 0..1) or null.
 */
function deathContext(world) {
  const next = world.nextPortalAt - world.time;
  const bar = world.bossBar;
  return {
    portalOpen: world.portal !== null,
    nextPortalIn: Number.isFinite(next) ? Math.round(Math.max(0, next) * 10) / 10 : null,
    boss:
      bar === null
        ? null
        : {
            name: bar.name,
            title: bar.title,
            kind: bar.kind,
            hpFrac: bar.maxHp > 0 ? Math.max(0, Math.min(1, bar.hp / bar.maxHp)) : 0,
          },
  };
}

/**
 * RunSummary (§5.8 + §13.2 + §14.3). A run that has not ended yet reports outcome 'dead'.
 * 2.2 relics: + relic (the CONFIG.relics id) – only when one was worn: the daily replay compares the whole summary.
 * 2.2 C: + weekly (the week, 'YYYY-MM-DD') and mutators (their ids, a copy) – only in a weekly run, which has no relic
 *   (its world.rules are the mutators' – summary.relic would name 'week:…').
 * 2.2 A: + abyss (the depth reached, ≥ 1), abyssBosses (depth bosses killed), abyssCap and abyssDev (only when true:
 *   a test run – started as one or a debug cheat ran on it, cheats.js; never online) – only in an abyss run, which has
 *   neither a relic nor a week. zoneIndex is 3 and heat 0 there; bossKilled / zoneCleared hold from the first depth boss.
 *   2.3 C: abyssCap is always false (no cap any more) – it stays as one of the abyss markers (meta/abyss.js
 *   ABYSS_MARKERS); + abyssWage (the credits banked as the wage) and 2.3 D abyssPacts (the pact ids taken, in order).
 */
export function getRunSummary(world) {
  const outcome = world.state === 'extracted' ? 'extracted' : 'dead';
  const retention = outcome === 'extracted' ? 1 : world.retention;
  const credits = Math.floor(world.credits);
  const weapons = [];
  for (let i = 0; i < world.weapons.length; i++) {
    const w = world.weapons[i];
    weapons.push({ id: w.id, level: w.level, evolved: w.evolved, damage: Math.round(w.damage) });
  }
  const out = {
    outcome,
    time: world.time,
    kills: world.kills,
    level: world.level,
    credits,
    // in whole percent: 180 × 0.35 is 62.999… in binary floating point (the vault promises 35 %)
    creditsKept: Math.floor((credits * Math.round(retention * 100)) / 100),
    retention,
    heat: world.heat,
    bestCombo: world.combo.best,
    damageDealt: Math.round(world.damageDealt),
    // 2.0 QA (Kernboost): what the results screen shows – the whole output (a stronger build kills the
    // same horde, so the capped damageDealt stays flat) and the build's damage multiplier at the end
    // (stats.damage: runner, upgrades, Kernboost, passives; 1 in a fresh daily)
    damageOutput: Math.round(world.damageOutput),
    damageMult: Math.round(world.stats.damage * 100) / 100,
    zoneIndex: world.zoneIndex,
    characterId: world.characterId,
    seed: world.seed,
    daily: world.daily,
    weapons,
    passives: { ...world.passives },
    evolutions: world.evolutions.slice(),
    enemyKills: { ...world.enemyKills },
    miniBossKills: world.miniBossKills,
    bossKilled: world.bossKilled,
    runId: world.runId,
    extractedAt: world.extractedAt,
    portalsOpened: world.portalsOpened,
    portalsDeclined: world.portalsDeclined,
    chestsOpened: world.chestsOpened,
    zoneCleared: world.bossKilled,
    revivesUsed: world.revives,
    abandoned: world.abandoned,
    abilitiesUsed: { ...world.abilities.used }, // 2.0 Phase 5: { nova, dash, storm } uses this run
    deathContext: outcome === 'dead' ? deathContext(world) : null, // stage 3 (near-miss notes)
  };
  if (world.weekly) {
    out.weekly = world.weekly.week;
    out.mutators = world.weekly.mutators.slice();
  } else if (world.rules) out.relic = world.rules.id;
  const ab = world.abyss;
  if (ab) {
    out.abyss = ab.depth;
    out.abyssBosses = ab.bosses;
    out.abyssCap = false; // 2.3 C: no cap any more – the marker stays (meta/abyss.js ABYSS_MARKERS)
    out.abyssWage = ab.wage;
    out.abyssPacts = ab.pacts.slice();
    if (ab.dev === true) out.abyssDev = true;
  }
  return out;
}

