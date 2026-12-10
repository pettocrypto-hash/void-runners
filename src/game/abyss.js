// 2.2 A: DER ABGRUND (CONFIG.abyss, PLAN-2.2.md §1, ARCHITECTURE.md §39) – the endless mode. An abyss run is a normal
// run with the shop at the values of ION-STURM at heat 0 (world.mods), in a zone of its own (world.zone =
// CONFIG.abyss.zone: the enemies of all four zones mixed, no zone boss, no storm of its own), without planned portals
// and without the normal boss schedule (world.nextPortalAt = nextMiniBossAt = Infinity). Pure simulation: no DOM, no
// Math.random, no Date; this module draws nothing (the depth bosses' spots come from world.rngAbyss in bosses.js, the
// pacts' offer in pacts.js, the elite packs in spawner.js, the cracks in hazards.js).
// 2.3 (PLAN-2.3.md B, C, D): a load per block that stays (CONFIG.abyss.loads – the helpers below read them from the
// depth), a fixed wage instead of coins and the cap (CONFIG.abyss.wage), and pacts after every warden (pacts.js; their
// effects are read through the pact helpers below, never through world.rules: an abyss run wears no relic).
//
// world.abyss (null in every other run):
//   depth    the depth being played: 1, 2, …
//   clock    s on the abyss clock: depth d runs from depthStart(d) to depthStart(d + 1) – CONFIG.abyss.every s a
//            depth, CONFIG.abyss.fast.every s from depth fast.from on (2.3 B; the judge's copy: ranking.abyssMinTime).
//            It stands while gate > 0 (time spent on a depth boss brings no depth) and while a pact is chosen (the
//            run waits) – so clock ≤ world.time
//   gate     the block whose depth boss is due or alive: from the end of the block's last depth (depth = block × gate)
//            until that boss dies, else 0. The boss waits for a free boss slot (bosses.js spawnAbyssBosses)
//   bosses   depth bosses killed (= floor((depth − 1) / block))
//   minis    mini-bosses that came due: one at the start of every depth but the first of a block (abyssMinisDue). A
//            mini that finds every boss slot taken is skipped, like a scheduled one in a normal run
//   wage     2.3 C: the credits the run banked as its wage (payWage) – in an honest run all it banked (world.credits)
//   pacts    2.3 D: the ids of the pacts taken, in their order (CONFIG.abyss.pacts; summary.abyssPacts)
//   offer    2.3 D: null, or the pacts offered after the warden that just died ([id, id], fewer when fewer are left):
//            the run waits in state 'pact' until pacts.choosePact
//   packDue  2.3 B: the elite pack of the depth just started is still to come (spawner.updateSpawner)
//   crackT   2.3 B: s until the next crack (hazards.updateCracks, from loads.cracks.from on)
//   stormOn  ION-STURM's storm rages (depth ≥ CONFIG.abyss.stormFrom; hazards.updateStorm – Sturmfront also before)
//   f        the depth's factors (abyssFactors): hp, damage, rate, alive, speed – the director's values × these
//            (spawner.updateDirectorValues), a mini-boss's HP and damage × f.hp / f.damage
//   dev      a test run, never online (summary.abyssDev): started as one (createWorld({ abyss: { dev: true } })) or a
//            debug cheat ran on it – any of cheats.js, the depth jump once it jumped (security review N-S1)
// The step (updateAbyss) runs in stepWorld before updateBosses, which spawns what came due in the same step; a depth
// boss's death (bosses.bossKilled → abyssBossDown) pays its wage, opens the golden portal – the abyss's only exit –,
// starts the next depth at once and deals the pacts (pacts.dealPacts). Snapshot rules: snapshot.js (abyssWorldOk).
// Events: 'abyssDepth' (a = the new depth), 'abyssGate' (a = the block, ref = the boss name; bosses.js, just before
// the usual 'spawnBoss' of kind 2), 2.3: 'abyssWage' (a = the credits banked, b = 0 a depth / 1 a warden),
// 'abyssPact' (a = the pacts offered; pacts.js), 'wardenRage' (a = the block; bosses.js), 'abyssCrack' (hazards.js).
import { CONFIG } from '../config.js';

/** The zone whose values an abyss run plays at (world.mods, the storm, zoneIndex in the summary): ION-STURM. */
export const ABYSS_ZONE = 3;

/**
 * 2.3 B: s on the abyss clock when depth `d` (1, 2, …) starts – `every` s for each depth before fast.from, fast.every
 * s for each one from it on: every × (min(d, from) − 1) + fast × max(0, d − from); without `fast` every depth lasts
 * `every` s (2.2's clock). Depth d ends where d + 1 starts. SERVER-COUPLED: ranking.js abyssMinTime is the judge's own
 * copy (the same operations in the same order – tests/abyss-loads.test.mjs compares them for d = 1 … 60).
 */
export function depthStart(d) {
  const A = CONFIG.abyss;
  const F = A.fast;
  const from = F ? F.from : Infinity;
  const fast = F ? F.every : A.every;
  return A.every * (Math.min(d, from) - 1) + fast * Math.max(0, d - from);
}

/**
 * The factors of depth `depth` (into `out`): n = depth − curve.after and L = depth − late.after (never below 0) –
 * hp = curve.hp^n · late.hp^L, damage = curve.damage^n · late.damage^L, rate / alive / speed = curve.x^n up to their cap.
 * Depth 1 … curve.after: all 1.
 */
export function abyssFactors(depth, out = { hp: 1, damage: 1, rate: 1, alive: 1, speed: 1 }) {
  const c = CONFIG.abyss.curve;
  const l = CONFIG.abyss.late;
  const n = Math.max(0, depth - c.after);
  const L = Math.max(0, depth - l.after);
  out.hp = Math.pow(c.hp, n) * Math.pow(l.hp, L);
  out.damage = Math.pow(c.damage, n) * Math.pow(l.damage, L);
  out.rate = Math.min(c.rateMax, Math.pow(c.rate, n));
  out.alive = Math.min(c.aliveMax, Math.pow(c.alive, n));
  out.speed = Math.min(c.speedMax, Math.pow(c.speed, n));
  return out;
}

/** True when depth `d` starts with a mini-boss: every depth but the first of a block (and the very first). */
export function abyssHasMini(d) {
  return d > 1 && d % CONFIG.abyss.block !== 1;
}

/** Mini-bosses that came due by depth `d`: one per depth 2 … d, but the first depth of a block brings none. */
export function abyssMinisDue(d) {
  return d - 1 - Math.floor((d - 1) / CONFIG.abyss.block);
}

/**
 * The depth boss of block `gate` (1, 2, …): bosses[(gate − 1) % n] at zone 4's boss values (mods.bossHp, bossRate,
 * bossDamage), its HP × hpScale, its damage × dmg, its pattern rate × rateMul – each 1 + k × (gate − 1); 2.3 B: the HP
 * also × boss.base, the first warden's too (it fell to a full shop in about 20 s: no fight, and no rage ever).
 */
export function abyssGateBoss(gate) {
  const A = CONFIG.abyss;
  const g = gate - 1;
  const base = A.boss.base > 0 ? A.boss.base : 1;
  return {
    type: A.bosses[g % A.bosses.length],
    rep: 0,
    hpScale: base * (1 + A.boss.hp * g),
    dmg: 1 + A.boss.damage * g,
    rateMul: 1 + A.boss.rate * g,
  };
}

/** world.abyss of a new abyss run (dev: started as a test run). */
export function createAbyss(dev) {
  const A = CONFIG.abyss;
  return {
    depth: 1,
    clock: 0,
    gate: 0,
    bosses: 0,
    minis: 0,
    wage: 0,
    pacts: [],
    offer: null,
    packDue: 1 >= A.loads.elite.from,
    crackT: A.loads.cracks.every,
    stormOn: 1 >= A.stormFrom,
    f: abyssFactors(1),
    dev: dev === true,
  };
}

// --- 2.3 C: the wage ------------------------------------------------------------------------------------------------

/**
 * 2.3 C: the wage of a depth (base wage.depth) or a warden (wage.warden) × (1 + wage.pact × the pacts taken so far),
 * rounded – banked through bankCredits (no cap, no pay factor) and counted in ab.wage; event 'abyssWage' for the "+25".
 */
function payWage(world, ab, base, kind) {
  const W = CONFIG.abyss.wage;
  const v = bankCredits(world, Math.round(base * (1 + W.pact * ab.pacts.length)));
  if (!(v > 0)) return;
  ab.wage += v;
  const p = world.player;
  world.events.emit('abyssWage', p.x, p.y, 0, v, kind, null);
}

/** 2.3 C: the depths whose wage is banked – the ones before the depth played, and in a gate the block's last one too. */
export function abyssDepthsPaid(ab) {
  return ab.gate > 0 ? ab.depth : ab.depth - 1;
}

/**
 * 2.3 C: the most an abyss run's wage can be after `depths` paid depths and `bosses` wardens killed: every payment at
 * the most pacts it could have had – a pact after every warden, at most `bosses` (each payment rounded on its own, as
 * payWage rounds it). The bound of snapshot.js (abyssWorldOk) and of the meta layer (meta/abyss.js abyssKeepMax). No
 * honest run beats it; NaN for anything but whole numbers ≥ 0.
 */
export function abyssWageMax(depths, bosses) {
  if (!Number.isInteger(depths) || !Number.isInteger(bosses) || depths < 0 || bosses < 0) return NaN;
  const W = CONFIG.abyss.wage;
  const m = 1 + W.pact * bosses;
  return depths * Math.round(W.depth * m) + bosses * Math.round(W.warden * m);
}

// --- the depths -----------------------------------------------------------------------------------------------------

function nextDepth(world, ab) {
  const A = CONFIG.abyss;
  ab.depth++;
  abyssFactors(ab.depth, ab.f);
  ab.stormOn = ab.depth >= A.stormFrom;
  if (ab.depth >= A.loads.elite.from) ab.packDue = true; // 2.3 B: the depth's elite pack (spawner.updateSpawner)
  const p = world.player;
  world.events.emit('abyssDepth', p.x, p.y, 0, ab.depth, 0, null);
}

/**
 * The clock reached the end of the depth: its wage (2.3 C), then the gate when the depth ends a block (the clock stands
 * there), else the next depth.
 */
function endDepth(world, ab) {
  const A = CONFIG.abyss;
  payWage(world, ab, A.wage.depth, 0);
  if (ab.depth % A.block === 0) {
    ab.gate = ab.depth / A.block;
    ab.clock = depthStart(ab.depth + 1); // exactly the end of the block: snapshot.js checks it
  } else nextDepth(world, ab);
}

/** Step (stepWorld, before updateBosses): the abyss clock and the depths. */
export function updateAbyss(world, dt) {
  const ab = world.abyss;
  if (!ab || ab.gate > 0) return;
  ab.clock += dt;
  if (ab.clock >= depthStart(ab.depth + 1)) endDepth(world, ab);
}

/**
 * bosses.bossKilled: the depth boss of the gate died – its wage (2.3 C, with the pacts taken before it), the next depth
 * starts now; its golden portal opens there and the pacts are dealt (bosses.js, pacts.dealPacts).
 */
export function abyssBossDown(world) {
  const ab = world.abyss;
  if (!ab || !(ab.gate > 0)) return false;
  ab.bosses++;
  ab.gate = 0;
  payWage(world, ab, CONFIG.abyss.wage.warden, 1);
  nextDepth(world, ab);
  return true;
}

/**
 * cheats.abyssDepth: the clock straight to the end of the depth (the caller moved world.time along) – into the gate
 * or to the next depth. False while a gate is open (its boss has to die).
 */
export function abyssEndDepth(world) {
  const ab = world.abyss;
  if (!ab || ab.gate > 0) return false;
  ab.clock = depthStart(ab.depth + 1);
  endDepth(world, ab);
  return true;
}

/**
 * The one way the run banks credits (the wage; in a normal run coins, boss caches, chests, credit cards; the debug
 * cheat) → what it banked. A normal run banks all of `n`, exactly as before (world.credits += n). 2.3 C: the abyss
 * banks all of it too – no cap any more (its only source is the wage) – but only a real amount: NaN, ±Infinity, a
 * non-number, 0 or less bank nothing (2.2 A security review L-S1).
 */
export function bankCredits(world, n) {
  if (!world.abyss) {
    world.credits += n;
    return n;
  }
  if (typeof n !== 'number' || !Number.isFinite(n) || n <= 0) return 0;
  world.credits += n;
  return n;
}

// --- 2.3 B: the loads -----------------------------------------------------------------------------------------------

/** 2.3 B: CONFIG.abyss.loads[key] while it acts – an abyss run at its depth `from` or deeper – else null. */
export function abyssLoad(world, key) {
  const ab = world.abyss;
  if (!ab) return null;
  const L = CONFIG.abyss.loads[key];
  return L && ab.depth >= L.from ? L : null;
}

/** 2.3 B (dark): × the distance of a director group's or a swarm's spawn point – 1 outside the load. */
export function abyssSpawnScale(world) {
  const L = abyssLoad(world, 'dark');
  return L !== null ? L.spawn : 1;
}

/** 2.3 B (speed): × a normal enemy's speed and its shots' at their spawn – 1 outside the load (bosses never). */
export function abyssEnemySpeed(world) {
  const L = abyssLoad(world, 'speed');
  return L !== null ? L.mul : 1;
}

/**
 * 2.3 B/D: × every heal of an abyss run – regeneration, a repair kit, a heal card: 0 with Blutdurst (noHeal), the heal
 * load's `mul` from its depth on, else 1 (and 1 in every other run).
 */
export function abyssHealMul(world) {
  if (!world.abyss) return 1;
  if (pactHas(world, 'noHeal')) return 0;
  const L = abyssLoad(world, 'heal');
  return L !== null ? L.mul : 1;
}

/** 2.3 D (Blutdurst): the share of the max HP every kill heals – × the heal load from its depth on; 0 without. */
export function abyssKillHeal(world) {
  const k = pactSum(world, 'killHeal');
  if (!(k > 0)) return 0;
  const L = abyssLoad(world, 'heal');
  return L !== null ? k * L.mul : k;
}

// --- 2.3 D: the pacts' rules (pacts.js deals and takes them) ---------------------------------------------------------

function pactsOf(world) {
  const ab = world.abyss;
  return ab && Array.isArray(ab.pacts) ? ab.pacts : null;
}

/** 2.3 D: the product of rule `key` over the pacts taken – 1 without any (and in every other run). */
export function pactMul(world, key) {
  const list = pactsOf(world);
  if (list === null || list.length === 0) return 1;
  const P = CONFIG.abyss.pacts;
  let m = 1;
  for (let i = 0; i < list.length; i++) {
    const v = P[list[i]].rules[key];
    if (typeof v === 'number') m *= v;
  }
  return m;
}

/** 2.3 D: the sum of rule `key` over the pacts taken – 0 without any. */
export function pactSum(world, key) {
  const list = pactsOf(world);
  if (list === null || list.length === 0) return 0;
  const P = CONFIG.abyss.pacts;
  let s = 0;
  for (let i = 0; i < list.length; i++) {
    const v = P[list[i]].rules[key];
    if (typeof v === 'number') s += v;
  }
  return s;
}

/** 2.3 D: a pact taken sets rule `key` (true). */
export function pactHas(world, key) {
  const list = pactsOf(world);
  if (list === null || list.length === 0) return false;
  const P = CONFIG.abyss.pacts;
  for (let i = 0; i < list.length; i++) if (P[list[i]].rules[key] === true) return true;
  return false;
}

/** 2.3 D: the least of `base` and rule `key` of the pacts taken (a time that only gets shorter). */
export function pactLeast(world, key, base) {
  const list = pactsOf(world);
  if (list === null || list.length === 0) return base;
  const P = CONFIG.abyss.pacts;
  let v = base;
  for (let i = 0; i < list.length; i++) {
    const r = P[list[i]].rules[key];
    if (typeof r === 'number' && r < v) v = r;
  }
  return v;
}

/** 2.3 B/D: s a warden lives before it enrages – rage.after, sooner with Zeitdruck (rageAfter). */
export function abyssRageAfter(world) {
  return pactLeast(world, 'rageAfter', CONFIG.abyss.rage.after);
}
