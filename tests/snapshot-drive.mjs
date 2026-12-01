// Shared by tests/snapshot.test.mjs (records a run) and tests/snapshot-child.mjs (replays it in a
// fresh process after restoreWorld). Not a test file itself (no .test. in the name).
//
// An action log entry per sim call: ['s', mx, my] stepWorld (2.0 Phase 5: ['s', mx, my, ab] when the
// bot asks for an ability, world.bot.abilities) · ['c', index] applyChoice · ['p', extract]
// chooseExtraction · ['r'] revivePlayer. The recorder decides with the bot and always keeps fighting at
// portals and revives after a death, so runs go on.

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
