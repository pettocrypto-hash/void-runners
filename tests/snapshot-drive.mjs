// Shared by tests/snapshot.test.mjs (records a run) and tests/snapshot-child.mjs (replays it in a
// fresh process after restoreWorld). Not a test file itself (no .test. in the name).
// 2.3: also by tests/abyss-pacts.test.mjs and tests/abyss-snapshot-2.3.test.mjs (the bot through a pact, the fixed
// script and the fingerprint) and by tools/make-snapshot-fixtures-2.2.mjs, which drives the RELEASED 2.2.0 simulation
// with it – so everything here takes the simulation as `sim` and uses only what both versions export.
//
// An action log entry per sim call: ['s', mx, my] stepWorld (2.0 Phase 5: ['s', mx, my, ab] when the
// bot asks for an ability, world.bot.abilities) · ['c', index] applyChoice · ['p', extract]
// chooseExtraction · ['r'] revivePlayer · 2.3 D: ['k', id | null] choosePact (the abyss's pact after a warden; null:
// none). The recorder decides with the bot and always keeps fighting at portals and revives after a death, so runs go
// on.
import { createHash } from 'node:crypto';

export const DT = 1 / 60;
export const DENSE = 300; // digest after every one of the first DENSE actions …
export const SPARSE = 10; // … then after every SPARSE-th and the last one

export function digestDue(i, n) {
  return i < DENSE || i % SPARSE === 0 || i === n - 1;
}

/** One bot decision for the world's state, applied. Returns the action or null (run over). */
export function botAct(sim, world, inp) {
  switch (world.state) {
    case 'playing':
      sim.botInput(world, inp);
      sim.stepWorld(world, DT, inp);
      return inp.ab ? ['s', inp.mx, inp.my, inp.ab] : ['s', inp.mx, inp.my];
    case 'levelup': {
      const i = sim.botChoose(world);
      sim.applyChoice(world, i);
      return ['c', i];
    }
    case 'portal':
      sim.chooseExtraction(world, false);
      return ['p', false];
    case 'pact': {
      // 2.3 D: the bot's pact (world.bot.pacts) – a choice the run refuses is no pact, so a driven run never waits here
      let id = sim.botPact(world);
      if (!sim.choosePact(world, id)) {
        id = null;
        sim.choosePact(world, null);
      }
      return ['k', id];
    }
    case 'dead':
      sim.revivePlayer(world, 0.5);
      return ['r'];
    default:
      return null;
  }
}

export function applyAction(sim, world, a) {
  switch (a[0]) {
    case 's':
      sim.stepWorld(world, DT, a.length > 3 ? { mx: a[1], my: a[2], ab: a[3] } : { mx: a[1], my: a[2] });
      return;
    case 'c':
      sim.applyChoice(world, a[1]);
      return;
    case 'p':
      sim.chooseExtraction(world, a[1]);
      return;
    case 'k':
      sim.choosePact(world, a[1]);
      return;
    case 'r':
      sim.revivePlayer(world, 0.5);
      return;
    default:
      throw new Error(`unknown action ${a[0]}`);
  }
}

/** Runs the bot for up to n actions, digest per digestDue. Returns { actions, digests }. */
export function record(sim, world, n) {
  const inp = { mx: 0, my: 0 };
  const actions = [];
  const digests = [];
  for (let i = 0; i < n; i++) {
    const a = botAct(sim, world, inp);
    if (a === null) break;
    actions.push(a);
    digests.push(digestDue(i, n) ? sim.worldDigest(world) : null);
  }
  return { actions, digests };
}

/** Replays a recorded log; digests at the same positions as record(). */
export function replay(sim, world, actions, n) {
  const digests = [];
  for (let i = 0; i < actions.length; i++) {
    applyAction(sim, world, actions[i]);
    digests.push(digestDue(i, n) ? sim.worldDigest(world) : null);
  }
  return digests;
}

// Inputs may be -0 (JSON would turn it into 0, and atan2 tells them apart)
export function encodeActions(actions) {
  return JSON.stringify(actions, (k, v) => (typeof v === 'number' && Object.is(v, -0) ? '-0' : v));
}

export function decodeActions(text) {
  return JSON.parse(text, (k, v) => (v === '-0' ? -0 : v));
}

// --- 2.3: a fixed script and a fingerprint (two versions of the simulation, or two worlds of one process) ---------

// Move directions of the script: exact binary fractions (no Math.cos – its last bit is the engine's business), each
// held for SCRIPT_HOLD steps
const SCRIPT_DIRS = [[1, 0], [0.5, 0.5], [0, 1], [-0.5, 0.5], [-1, 0], [-0.5, -0.5], [0, -1], [0.5, -0.5]];
const SCRIPT_HOLD = 24;

/**
 * `n` actions of a fixed script that asks no bot (a bot may decide differently in another version): a step along
 * SCRIPT_DIRS in turn, the first card of every offer, every portal declined, no pact, a revive after a death.
 * `from`: the script position to go on from. Returns the actions done (fewer: the run is over).
 */
export function runScript(sim, world, n, from = 0) {
  let done = 0;
  for (; done < n; done++) {
    const state = world.state;
    if (state === 'playing') {
      const d = SCRIPT_DIRS[Math.floor((from + done) / SCRIPT_HOLD) % SCRIPT_DIRS.length];
      sim.stepWorld(world, DT, { mx: d[0], my: d[1] });
    } else if (state === 'levelup') sim.applyChoice(world, 0);
    else if (state === 'portal') sim.chooseExtraction(world, false);
    else if (state === 'pact') sim.choosePact(world, null);
    else if (state === 'dead') sim.revivePlayer(world, 0.5);
    else break;
    world.events.clear(); // (presentation only: nothing of the run reads it back)
  }
  return done;
}

const STREAMS = ['rng', 'rngSpawn', 'rngCards', 'rngLoot', 'rngAI', 'rngEvents', 'rngBoss', 'rngStorm', 'rngAbyss'];

function live(pool, pick) {
  const out = [];
  for (let i = 0; i < pool.count; i++) {
    const e = pool.items[i];
    if (e.alive) out.push(pick(e));
  }
  return out;
}

/**
 * What the run is, without the ids it drew: worldDigest hashes the session-wide id counters, the pool ids and the
 * game version, so two worlds of one process – or the same run in two versions of the game – never share a digest.
 * The summary, the clock, the build, the player, the director, every random stream and what is on the field.
 */
export function fingerprint(sim, world) {
  const streams = STREAMS.map((k) => (world[k] ? [world[k].a, world[k].b, world[k].c, world[k].d] : null));
  const portal = world.portal === null ? null : [world.portal.x, world.portal.y, world.portal.life, world.portal.maxLife, world.portal.final, world.portal.charge];
  const slots = world.bossState.slots.map((s) => [s.kind, s.type, s.e !== null && s.e.alive && s.e.id === s.id ? s.e.hp : null, s.alive, s.phase]);
  return JSON.stringify([
    sim.getRunSummary(world),
    [world.tick, world.time, world.state, world.credits, world.level, world.xp, world.pendingLevelUps, world.pendingChests],
    world.stats,
    world.player,
    world.abilities,
    world.director,
    world.storm,
    world.abyss ?? null,
    world.rules ?? null,
    streams,
    portal,
    slots,
    live(world.enemies, (e) => [e.type, e.x, e.y, e.hp, e.boss, e.elite]),
    live(world.bullets, (b) => [b.x, b.y]),
    live(world.enemyBullets, (b) => [b.x, b.y]),
    live(world.pickups, (p) => [p.kind, p.x, p.y, p.value]),
    live(world.hazards, (h) => [h.kind, h.x, h.y, h.t]),
  ]);
}

/** The fingerprint as a short hash (the fixtures of tools/make-snapshot-fixtures-2.2.mjs store it). */
export function fingerprintHash(sim, world) {
  return createHash('sha256').update(fingerprint(sim, world)).digest('hex').slice(0, 32);
}
