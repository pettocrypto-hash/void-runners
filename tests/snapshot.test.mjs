// Run snapshot (src/game/snapshot.js, 2.0): snapshot → JSON → restore in a FRESH process (child,
// like a killed Android WebView) → the same recorded inputs give the same worldDigest as the
// uninterrupted run, over thousands of steps, for many states (seeds, all zones and characters,
// level-up / chest offer, portal open / decision, JÄGER, zone boss, crowded late game, evolved
// arsenal, death + revive, daily, endless; 2.0: ION-STURM hazards, TEMPEST, a VOID STORM and a PHANTOM
// DASH in flight; 2.2: a run with each relic; 2.2 C: a weekly run with each mutator). Plus: CONFIG and entity
// identity, a just-killed entity that is still referenced, exotic numbers, value-kind coverage (unknown kinds fail
// loudly), robustness against bad data, size and speed; 2.2: world.rules only as the game builds it (never changed,
// never in a daily); 2.2 C: world.weekly only as createWorld builds it (fair, its mutators' rules, pay in bounds).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { botAct, encodeActions, record } from './snapshot-drive.mjs';

const sim = await import(new URL('../src/game/index.js', import.meta.url).href);
const { CONFIG } = await import(new URL('../src/config.js', import.meta.url).href);
const { RNG } = await import(new URL('../src/core/rng.js', import.meta.url).href);
const { Pool } = await import(new URL('../src/core/pool.js', import.meta.url).href);
const { SpatialGrid } = await import(new URL('../src/core/grid.js', import.meta.url).href);
const { EventQueue } = await import(new URL('../src/core/events.js', import.meta.url).href);

const CHILD = fileURLToPath(new URL('./snapshot-child.mjs', import.meta.url));
const VIEW = { w: 400, h: 760 };
const N = 3000; // actions after the interruption (≈ 50 s of play)
const META = {
  add: { armor: 2, regen: 0.4 },
  pct: { maxHp: 0.3, damage: 0.2, cooldown: -0.1, luck: 0.3 },
  rerolls: 2,
  revives: 1,
  retention: 0.1,
  weapons: ['railgun', 'mines'],
};

/** Runs the bot until done(world) (checked after every action) or `max` actions. */
function runner(world) {
  const inp = { mx: 0, my: 0 };
  return (max, done = null) => {
    for (let i = 0; i < max; i++) {
      if (done !== null && done(world)) return true;
      if (botAct(sim, world, inp) === null) return false;
    }
    return done === null || done(world);
  };
}

const bossAlive = (w, kind) => w.boss !== null && w.boss.alive && w.boss.boss === kind;
// 2.0: live hazards of a kind (1 strike, 2 trail, 3 beam, 4 eye)
const hazards = (w, kind) => w.hazards.items.filter((h, i) => i < w.hazards.count && h.alive && h.kind === kind).length;

const SCENARIOS = [
  {
    name: 'early, 3 s (vex, neon)',
    opts: { seed: 'snap-a', characterId: 'vex', zoneIndex: 0 },
    reach: (w, run) => run(180),
    expect: (w) => w.state === 'playing' && w.tick === 180,
  },
  {
    name: 'level-up offer pending (nova, desert)',
    opts: { seed: 'snap-b', characterId: 'nova', zoneIndex: 1 },
    reach: (w, run) => run(6000, () => w.state === 'levelup'),
    expect: (w) => w.state === 'levelup' && w.choiceSource === 'level' && w.levelChoices.length > 0,
  },
  {
    name: 'chest offer pending (krait, core)',
    opts: { seed: 'snap-c', characterId: 'krait', zoneIndex: 2 },
    reach: (w, run) => {
      w.debug.god = true;
      run(600);
      sim.cheats.giveChest(w);
      run(30, () => w.state === 'levelup' && w.choiceSource === 'chest');
    },
    expect: (w) => w.state === 'levelup' && w.choiceSource === 'chest',
  },
  {
    name: 'portal open (krait, core)',
    opts: { seed: 'snap-d', characterId: 'krait', zoneIndex: 2 },
    reach: (w, run) => {
      w.debug.god = true;
      sim.cheats.skipTime(w, 55);
      run(1200, () => w.portal !== null);
      run(60);
    },
    expect: (w) => w.portal !== null && w.state === 'playing',
  },
  {
    name: 'portal decision pending (vex, neon)',
    opts: { seed: 'snap-e', characterId: 'vex', zoneIndex: 0 },
    reach: (w, run) => {
      w.debug.god = true;
      w.bot = { extractAt: 1, extractFinal: true }; // the bot walks into the portal
      sim.cheats.skipTime(w, 55);
      run(3000, () => w.state === 'portal');
    },
    expect: (w) => w.state === 'portal',
  },
  {
    name: 'mini boss JÄGER alive (nova, neon)',
    opts: { seed: 'snap-f', characterId: 'nova', zoneIndex: 0 },
    reach: (w, run) => {
      w.debug.god = true;
      sim.cheats.skipTime(w, 115);
      run(1500, () => bossAlive(w, 1));
      run(150);
    },
    expect: (w) => bossAlive(w, 1),
  },
  {
    name: 'evolved arsenal + meta, heat 2 (vex, desert)',
    opts: { seed: 'snap-g', characterId: 'vex', zoneIndex: 1, heat: 2, meta: META },
    reach: (w, run) => {
      w.debug.god = true;
      sim.cheats.skipTime(w, 200);
      sim.cheats.maxWeapons(w, true);
      sim.cheats.evolveAll(w);
      run(900);
    },
    expect: (w) => w.evolutions.length >= 3 && w.weapons.length >= 5,
  },
  {
    name: 'late and crowded, heat 5 (krait, core)',
    opts: { seed: 'snap-h', characterId: 'krait', zoneIndex: 2, heat: 5 },
    reach: (w, run) => {
      w.debug.god = true;
      sim.cheats.skipTime(w, 420);
      run(900);
    },
    expect: (w) => w.enemies.count >= 200,
    crowded: true,
  },
  {
    name: 'zone boss fight (nova, core)',
    opts: { seed: 'snap-i', characterId: 'nova', zoneIndex: 2 },
    reach: (w, run) => {
      w.debug.god = true;
      sim.cheats.skipTime(w, 296);
      sim.cheats.maxWeapons(w, false);
      run(1500, () => bossAlive(w, 2));
      run(240);
    },
    expect: (w) => bossAlive(w, 2),
  },
  {
    name: 'dead, revive pending (krait, neon)',
    opts: { seed: 'snap-j', characterId: 'krait', zoneIndex: 0 },
    reach: (w, run) => {
      run(900, () => w.state === 'dead');
      if (w.state !== 'dead') {
        w.player.hp = -1e6; // test-side kill (no production cheat)
        run(5, () => w.state === 'dead');
      }
    },
    expect: (w) => w.state === 'dead' && w.revives === 0,
  },
  {
    name: 'daily run (vex)',
    opts: { seed: 'daily-2026-12-01', characterId: 'vex', daily: true },
    reach: (w, run) => run(1800),
    expect: (w) => w.daily && w.time > 20,
  },
  {
    name: 'endless after the zone boss (vex, neon)',
    opts: { seed: 'snap-k', characterId: 'vex', zoneIndex: 0 },
    reach: (w, run) => {
      w.debug.god = true;
      sim.cheats.skipTime(w, 296);
      sim.cheats.maxWeapons(w, true);
      run(12000, () => w.zoneBossDone && w.state === 'playing' && w.portal === null);
      run(300);
    },
    expect: (w) => w.zoneBossDone && w.portal === null && w.state === 'playing',
    n: 6000,
  },
  {
    name: '2.0 ION-STURM: strikes warning and WEBER trails live (vex)',
    opts: { seed: 'snap-l', characterId: 'vex', zoneIndex: 3 },
    reach: (w, run) => {
      w.debug.god = true;
      sim.cheats.skipTime(w, 150);
      run(6000, () => hazards(w, 1) > 0 && hazards(w, 2) > 0 && w.hazards.items.some((h, i) => i < w.hazards.count && h.alive && h.kind === 1 && !h.hit));
    },
    expect: (w) => hazards(w, 1) > 0 && hazards(w, 2) > 0,
  },
  {
    name: '2.0 TEMPEST in its third phase, storm eye closing (krait)',
    opts: { seed: 'snap-m', characterId: 'krait', zoneIndex: 3 },
    reach: (w, run) => {
      w.debug.god = true;
      sim.cheats.skipTime(w, 296);
      run(1500, () => bossAlive(w, 2));
      w.boss.hp = Math.round(w.boss.maxHp * 0.3); // test-side: into the third phase
      run(6000, () => hazards(w, 4) > 0 && bossAlive(w, 2));
    },
    expect: (w) => bossAlive(w, 2) && w.boss.phase === 2 && hazards(w, 4) > 0,
  },
  {
    // 2.0 Phase 5: a VOID STORM turning and a PHANTOM DASH in flight at the interruption; the bot keeps
    // using abilities afterwards (the recorded actions carry ab)
    name: '2.0 abilities: VOID STORM active, PHANTOM DASH in flight, levels from meta (nova, desert)',
    opts: { seed: 'snap-n', characterId: 'nova', zoneIndex: 1, meta: { ...META, abilities: { nova: 2, dash: 3, storm: 4 } } },
    reach: (w, run) => {
      w.debug.god = true;
      w.bot = { extractAt: 0, extractFinal: false, abilities: true };
      sim.cheats.skipTime(w, 250); // a crowd: the bot asks for all three after the interruption
      run(900);
      for (let tries = 0; tries < 20; tries++) {
        run(6000, () => w.state === 'playing' && sim.abilityReady(w, 'storm') && sim.abilityReady(w, 'dash'));
        sim.useAbility(w, 'storm');
        for (let i = 0; i < 40 && w.state === 'playing'; i++) sim.stepWorld(w, 1 / 60, { mx: 0.6, my: -0.8 });
        if (sim.useAbility(w, 'dash')) {
          sim.stepWorld(w, 1 / 60, { mx: -1, my: 0 });
          sim.stepWorld(w, 1 / 60, { mx: -1, my: 0 });
        }
        if (w.state === 'playing' && w.abilities.stormT > 0 && w.abilities.dashT > 0) return;
      }
    },
    expect: (w) => w.state === 'playing' && w.abilities.stormT > 0 && w.abilities.dashT > 0 && w.abilities.storm.level === 4,
  },
  // 2.2 relics (world.rules, game/rules.js): each relic at a moment where its rule acts after the interruption
  {
    name: '2.2 relic Glasherz: level-up offer pending at half HP (krait, core)',
    opts: { seed: 'snap-r1', characterId: 'krait', zoneIndex: 2, relic: 'glass', meta: META },
    reach: (w, run) => {
      w.debug.god = true;
      run(6000, () => w.state === 'levelup');
    },
    expect: (w) => w.state === 'levelup' && w.rules !== null && w.rules.id === 'glass' && w.rules.maxHp === 0.5,
  },
  {
    name: '2.2 relic Eine Waffe: a +2 card of the only weapon on offer (nova, neon)',
    opts: { seed: 'snap-r2', characterId: 'nova', zoneIndex: 0, relic: 'solo', meta: META },
    reach: (w, run) => {
      w.debug.god = true;
      run(20000, () => w.state === 'levelup' && w.levelChoices.some((c) => c.kind === 'upgrade' && c.steps === 2));
    },
    expect: (w) => w.state === 'levelup' && w.weapons.length === 1 && w.levelChoices.some((c) => c.kind === 'upgrade' && c.steps === 2),
  },
  {
    name: '2.2 relic Stille: no special attack while the bot keeps asking (vex, desert)',
    opts: { seed: 'snap-r3', characterId: 'vex', zoneIndex: 1, relic: 'silence', meta: { ...META, abilities: { nova: 3, dash: 3, storm: 3 } } },
    reach: (w, run) => {
      w.debug.god = true;
      w.bot = { extractAt: 0, extractFinal: false, abilities: true };
      sim.cheats.skipTime(w, 150);
      run(900);
    },
    expect: (w) => w.rules.noAbilities === true && w.abilities.nova.level === 0 && w.abilities.storm.level === 0 && w.abilities.used.nova === 0 && w.time > 150,
  },
  {
    name: '2.2 relic Sturmfront: ION-STURM strikes warning in NEON-DISTRIKT (vex)',
    opts: { seed: 'snap-r4', characterId: 'vex', zoneIndex: 0, relic: 'stormfront' },
    reach: (w, run) => {
      w.debug.god = true;
      sim.cheats.skipTime(w, 100);
      run(6000, () => w.hazards.items.some((h, i) => i < w.hazards.count && h.alive && h.kind === 1 && !h.hit));
    },
    expect: (w) => w.zone.storm === undefined && w.storm.volleys > 0 && hazards(w, 1) > 0,
  },
  {
    name: '2.2 relic Zeitdruck: the zone boss at 4:00, the 10-s portal at 5:00 ahead (krait, desert)',
    opts: { seed: 'snap-r5', characterId: 'krait', zoneIndex: 1, relic: 'rush' },
    reach: (w, run) => {
      w.debug.god = true;
      sim.cheats.skipTime(w, 236);
      sim.cheats.maxWeapons(w, false);
      run(1500, () => bossAlive(w, 2));
      run(240);
    },
    expect: (w) => bossAlive(w, 2) && w.time < 290 && w.nextPortalAt === 300,
    n: 4200, // ≈ 70 s: through the 5:00 portal (10 s) and the mini-boss there
  },
  // 2.2 C (world.weekly, game/rules.js buildWeekRules): each mutator at a moment where it acts after the interruption
  {
    name: '2.2 C weekly EINZELKÄMPFER: a level-up offer of the only weapon (vex, neon)',
    opts: { seed: 'weekly-2026-12-07', characterId: 'vex', zoneIndex: 0, weekly: { week: '2026-12-07', mutators: ['single'], pay: 1 } },
    reach: (w, run) => {
      w.debug.god = true;
      run(6000, () => w.state === 'levelup');
    },
    expect: (w) => w.state === 'levelup' && w.weekly !== null && w.rules.weaponSlots === 1 && w.weapons.length === 1,
  },
  {
    name: '2.2 C weekly ELITE-JAGD: elites in the field at three times the chance (nova, desert)',
    opts: { seed: 'weekly-2026-12-14', characterId: 'nova', zoneIndex: 1, weekly: { week: '2026-12-14', mutators: ['elite'], pay: 0.9 } },
    reach: (w, run) => {
      w.debug.god = true;
      sim.cheats.skipTime(w, 170);
      run(6000, () => w.state === 'playing' && w.enemies.items.some((e, i) => i < w.enemies.count && e.alive && e.elite && e.boss === 0));
    },
    expect: (w) => w.rules.eliteMul === 3 && w.director.eliteChance > 0 && w.enemies.items.some((e, i) => i < w.enemies.count && e.alive && e.elite && e.boss === 0),
  },
  {
    name: '2.2 C weekly TURBO-HORDE: fast enemies and their shots in flight (krait, core)',
    opts: { seed: 'weekly-2026-12-21', characterId: 'krait', zoneIndex: 2, weekly: { week: '2026-12-21', mutators: ['turbo'], pay: 0.7692307692307692 } },
    reach: (w, run) => {
      w.debug.god = true;
      run(9000, () => w.state === 'playing' && w.time > 40 && w.enemyBullets.count > 0);
    },
    expect: (w) => w.rules.enemySpeed === 1.2 && w.enemyBullets.count > 0,
  },
  {
    name: '2.2 C weekly GLASKANONE + ELITE-JAGD: 0.6 × HP, coins of a pay below 1 (vex, storm)',
    opts: { seed: 'weekly-2027-01-25', characterId: 'vex', zoneIndex: 3, weekly: { week: '2027-01-25', mutators: ['elite', 'glasscannon'], pay: 0.6666666666666666 } },
    reach: (w, run) => {
      w.debug.god = true;
      run(4000);
    },
    expect: (w) => w.rules.maxHp === 0.6 && w.rules.eliteMul === 3 && w.mods.pay < 1 && w.time > 30,
  },
];

function runChild(job) {
  return new Promise((resolve, reject) => {
    const cp = spawn(process.execPath, [CHILD], { stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    cp.stdout.setEncoding('utf8');
    cp.stderr.setEncoding('utf8');
    cp.stdout.on('data', (d) => (out += d));
    cp.stderr.on('data', (d) => (err += d));
    cp.on('error', reject);
    cp.on('close', (code) => {
      if (code !== 0) reject(new Error(`child exited ${code}: ${err}`));
      else resolve(JSON.parse(out));
    });
    cp.stdin.end(JSON.stringify(job));
  });
}

// Records every scenario in order (one world at a time: the module id counters are shared) and
// starts its child right away, so children replay while the next scenario is recorded.
let prepared = null;
function prepare() {
  if (prepared !== null) return prepared;
  prepared = SCENARIOS.map((sc) => {
    const world = sim.createWorld({ view: VIEW, ...sc.opts });
    sc.reach(world, runner(world));
    const reached = sc.expect(world);
    const start = sim.worldDigest(world);
    const snap = JSON.stringify(sim.snapshotWorld(world));
    // in-process round trip right away (counters unchanged): identical snapshot again
    const back = sim.restoreWorld(JSON.parse(snap));
    const again = back === null ? null : JSON.stringify(sim.snapshotWorld(back));
    const backDigest = back === null ? null : sim.worldDigest(back); // (digest includes the session counters)
    const state = { state: world.state, time: world.time, enemies: world.enemies.count, bullets: world.bullets.count };
    const n = sc.n ?? N;
    const rec = record(sim, world, n);
    const job = { snap, actions: encodeActions(rec.actions), n };
    const child = runChild(job);
    return { sc, world, back, backDigest, reached, start, snap, again, state, rec, child };
  });
  return prepared;
}

function firstMismatch(a, b) {
  const n = Math.max(a.length, b.length);
  for (let i = 0; i < n; i++) if (a[i] !== b[i]) return i;
  return -1;
}

for (let k = 0; k < SCENARIOS.length; k++) {
  test(`snapshot: fresh-process continuation – ${SCENARIOS[k].name}`, async (t) => {
    const p = prepare()[k];
    assert.ok(p.reached, `scenario state not reached: ${JSON.stringify(p.state)}`);
    assert.ok(p.back !== null, 'in-process restore failed');
    assert.equal(p.again, p.snap, 'snapshot(restore(snapshot)) differs');
    assert.equal(p.backDigest, p.start);
    const n = p.sc.n ?? N;
    assert.equal(p.rec.actions.length, n, 'the recorded run ended early');
    const res = await p.child;
    assert.equal(res.error, undefined, res.error);
    assert.equal(res.start, p.start, 'restored digest differs before the first step');
    const at = firstMismatch(res.digests, p.rec.digests);
    assert.equal(at, -1, `digest diverges after action ${at} (${JSON.stringify(p.rec.actions[at])})`);
    t.diagnostic(`${JSON.stringify(p.state)} · ${(p.snap.length / 1024).toFixed(1)} KB · ${n} actions, ${p.rec.digests.filter((d) => d !== null).length} digests compared`);
  });
}

test('snapshot: identity of CONFIG objects and shared entities survives', () => {
  const list = prepare();
  for (const p of list) {
    const w = p.back;
    const o = p.world; // (has moved on; only structure is compared here)
    assert.equal(w.zone, CONFIG.zones[w.zoneIndex]);
    assert.equal(w.character, CONFIG.characters[w.characterId]);
    assert.ok(w.rng instanceof RNG && w.rngAI instanceof RNG && w.rngAI !== w.rng);
    for (const key of ['enemies', 'bullets', 'enemyBullets', 'pickups']) {
      assert.ok(w[key] instanceof Pool);
      assert.equal(w[key].items.length, o[key].capacity);
      assert.equal(new Set(w[key].items).size, w[key].capacity, `${key}: slots must be distinct objects`);
    }
    for (let i = 0; i < w.enemies.count; i++) {
      const e = w.enemies.items[i];
      assert.equal(e.cfg, e.boss > 0 ? CONFIG.bosses[e.type] : CONFIG.enemies[e.type]);
    }
    for (let i = 0; i < w.bullets.count; i++) {
      const b = w.bullets.items[i];
      if (b.src !== null) assert.ok(w.weapons.includes(b.src), 'bullet.src must be the owning weapon object');
    }
    if (w.boss !== null) {
      assert.ok(w.enemies.items.includes(w.boss), 'world.boss must be a slot of the enemy pool');
      assert.equal(w.bossBar, w.bossState.bar);
      const slot = w.bossState.slots.find((s) => s.e === w.boss);
      assert.ok(slot !== undefined, 'boss slot must reference the same enemy object');
      assert.equal(slot.cfg, CONFIG.bosses[slot.type]);
    }
    assert.equal(w.bot, null);
    assert.ok(w.grid instanceof SpatialGrid && w.events instanceof EventQueue && w.events.count === 0);
  }
});

// --- value kinds ---------------------------------------------------------------------------------

const KNOWN = new Set(['Object', 'Array', 'Float64Array', 'Float32Array', 'Int32Array', 'Uint32Array', 'Int16Array', 'Uint16Array', 'Int8Array', 'Uint8Array', 'Uint8ClampedArray', 'RNG', 'Pool', 'SpatialGrid', 'EventQueue']);

function configSet() {
  const s = new Set();
  const walk = (o) => {
    if (s.has(o)) return;
    s.add(o);
    for (const k of Object.keys(o)) if (o[k] !== null && (typeof o[k] === 'object' || typeof o[k] === 'function')) walk(o[k]);
  };
  walk(CONFIG);
  return s;
}

/** Independent of snapshot.js: every value kind reachable from the world (skipping world.bot). */
function reachableKinds(world) {
  const cfg = configSet();
  const kinds = new Map(); // kind → example path
  const seen = new Set();
  const note = (kind, path) => {
    if (!kinds.has(kind)) kinds.set(kind, path);
  };
  const walk = (v, path) => {
    if (v === null) return note('null', path);
    const t = typeof v;
    if (t !== 'object' && t !== 'function') return note(t, path);
    if (cfg.has(v)) return note('CONFIG', path);
    if (t === 'function') return note('function', path);
    if (seen.has(v)) return;
    seen.add(v);
    const proto = Object.getPrototypeOf(v);
    const name = proto === null ? 'Object' : proto.constructor.name;
    note(name, path);
    if (Object.getOwnPropertySymbols(v).length > 0) note('symbol key', path);
    const own = Object.getOwnPropertyNames(v).filter((k) => !(Array.isArray(v) && k === 'length') && !ArrayBuffer.isView(v));
    for (const k of own) {
      const d = Object.getOwnPropertyDescriptor(v, k);
      if (!d.enumerable) note('non-enumerable field', `${path}.${k}`);
      if (d.get || d.set) note('accessor', `${path}.${k}`);
    }
    if (ArrayBuffer.isView(v) || name === 'RNG' || name === 'SpatialGrid' || name === 'EventQueue') return; // codecs
    for (const k of Object.keys(v)) {
      if (v === world && k === 'bot') continue;
      walk(v[k], `${path}.${k}`);
    }
  };
  walk(world, 'world');
  return kinds;
}

test('snapshot: every value kind reachable from real worlds has a codec', () => {
  const all = new Map();
  for (const p of prepare()) for (const w of [p.world, p.back]) for (const [k, path] of reachableKinds(w)) if (!all.has(k)) all.set(k, path);
  const bad = [...all].filter(([k]) => !KNOWN.has(k) && !['number', 'string', 'boolean', 'null', 'undefined', 'CONFIG'].includes(k));
  assert.deepEqual(bad, [], `uncovered kinds: ${bad.map(([k, path]) => `${k} at ${path}`).join(', ')}`);
  for (const k of ['Pool', 'RNG', 'CONFIG', 'Float64Array', 'SpatialGrid', 'EventQueue']) assert.ok(all.has(k), `expected to see ${k}`);
});

test('snapshot: unknown kinds fail loudly instead of being dropped', () => {
  const make = () => {
    const w = sim.createWorld({ seed: 'kinds', view: VIEW });
    runner(w)(240);
    return w;
  };
  const cases = [
    ['function', (w) => (w.director.hook = () => 1)],
    ['Map', (w) => (w.extra = new Map())],
    ['Set', (w) => (w.player.tags = new Set())],
    ['class instance', (w) => (w.extra = new (class Thing {})())],
    ['Date', (w) => (w.extra = new Date(0))],
    ['bigint', (w) => (w.extra = 1n)],
    ['symbol', (w) => (w.extra = Symbol('x'))],
    ['pool object shape', (w) => (w.enemies.items[w.enemies.count - 1].extraField = 1)],
    ['nested pool', (w) => (w.director.pool = w.enemies) && (w.enemies = null)],
    ['RNG field', (w) => (w.rngAI.extra = 1)],
  ];
  for (const [name, mutate] of cases) {
    const w = make();
    mutate(w);
    assert.throws(() => sim.snapshotWorld(w), /snapshot: unsupported/, name);
  }
});

test('snapshot: -0, NaN, ±Infinity and tiny numbers round-trip in fields and typed arrays', () => {
  const w = sim.createWorld({ seed: 'numbers', view: VIEW });
  const odd = [-0, NaN, Infinity, -Infinity, 5e-324, -1.7976931348623157e308, 0.1 + 0.2];
  const cds = w.bossState.slots[0].cds;
  for (let i = 0; i < odd.length; i++) cds[i] = odd[i];
  w.director.oddValues = odd.slice();
  w.director.oddHole = [1, , 3]; // eslint-disable-line no-sparse-arrays
  w.director.oddUndef = undefined;
  // a pooled column of raw numbers (base64) and one with mixed kinds
  for (let i = 0; i < 4; i++) {
    const pk = w.pickups.items[w.pickups.count++];
    pk.alive = true;
    pk.id = 1e6 + i;
    pk.x = odd[i];
    pk.y = 1 / 3 + i;
    pk.value = i === 0 ? -0 : NaN;
    pk.t = i === 0 ? -0 : i; // small numbers: stays a 'v' column with a tagged -0
  }
  const r = sim.restoreWorld(JSON.parse(JSON.stringify(sim.snapshotWorld(w))));
  assert.ok(r !== null);
  for (let i = 0; i < odd.length; i++) {
    assert.ok(Object.is(r.bossState.slots[0].cds[i], odd[i]), `cds[${i}]`);
    assert.ok(Object.is(r.director.oddValues[i], odd[i]), `field ${i}`);
  }
  assert.ok(r.bossState.slots[0].cds instanceof Float64Array);
  assert.equal(r.director.oddHole.length, 3);
  assert.ok(!(1 in r.director.oddHole));
  assert.ok('oddUndef' in r.director && r.director.oddUndef === undefined);
  for (let i = 0; i < 4; i++) {
    const a = w.pickups.items[i];
    const b = r.pickups.items[i];
    assert.ok(Object.is(a.x, b.x) && Object.is(a.y, b.y) && Object.is(a.value, b.value) && Object.is(a.t, b.t) && a.id === b.id, `pickup ${i}`);
  }
});

test('snapshot: a free pool slot that is still referenced keeps its content', () => {
  const w = sim.createWorld({ seed: 'dead-ref', view: VIEW });
  const boss = sim.cheats.spawnBoss(w, 'mini');
  runner(w)(30);
  assert.equal(w.boss, boss);
  boss.alive = false; // killed this step: world.boss and the boss slot still point at the slot
  w.enemies.sweep();
  const idx = w.enemies.items.indexOf(boss);
  assert.ok(idx >= w.enemies.count);
  const r = sim.restoreWorld(JSON.parse(JSON.stringify(sim.snapshotWorld(w))));
  assert.ok(r !== null);
  assert.equal(r.boss, r.enemies.items[idx]);
  assert.equal(r.bossState.slots.find((s) => s.e !== null).e, r.boss);
  for (const k of Object.keys(boss)) assert.ok(Object.is(r.boss[k], boss[k]) || k === 'cfg', k);
  assert.equal(r.boss.cfg, boss.cfg);
  assert.equal(sim.worldDigest(r), sim.worldDigest(w));
});

// --- robustness --------------------------------------------------------------------------------

test('snapshot: bad data gives null and never throws', () => {
  const w = sim.createWorld({ seed: 'robust', characterId: 'nova', view: VIEW });
  runner(w)(600);
  const good = sim.snapshotWorld(w);
  const text = JSON.stringify(good);
  const fresh = () => JSON.parse(text);
  assert.ok(sim.restoreWorld(fresh()) !== null);
  // wrong versions
  assert.equal(sim.restoreWorld({ ...fresh(), v: sim.SNAPSHOT_VERSION + 1 }), null);
  assert.equal(sim.restoreWorld({ ...fresh(), v: String(sim.SNAPSHOT_VERSION) }), null);
  assert.equal(sim.restoreWorld({ ...fresh(), game: '0.0.0' }), null);
  // missing / wrong kinds
  for (const bad of [undefined, null, 0, 'x', [], {}, () => 1, { v: 1 }, { ...fresh(), objs: [] }, { ...fresh(), objs: null }, { ...fresh(), root: [99999] }, { ...fresh(), root: 1 }, { ...fresh(), counters: null }, { ...fresh(), counters: { poolId: -1, portalSeq: 0 } }]) {
    assert.equal(sim.restoreWorld(bad), null);
  }
  // truncated tables
  for (const keep of [1, 2, 5, 0.5]) {
    const d = fresh();
    d.objs = d.objs.slice(0, keep < 1 ? Math.floor(d.objs.length * keep) : keep);
    assert.equal(sim.restoreWorld(d), null);
  }
  // prototype pollution attempt
  const pol = fresh();
  const rootEntry = pol.objs[pol.root[0]];
  pol.objs[pol.root[0]] = JSON.parse('{"__proto__": {"polluted": true}}');
  Object.assign(pol.objs[pol.root[0]], rootEntry);
  assert.equal(sim.restoreWorld(pol), null);
  assert.equal({}.polluted, undefined);
  // seeded fuzz: random values replaced with garbage at random places
  const rng = new RNG('fuzz');
  const garbage = [null, -1, 1e300, 'zz', [], [1e9], ['X', 'Pool', 'enemies', 1, 2, [], [], []], ['n', 'x'], ['c', 'zones'], ['C', 'nope'], { a: [1] }, ['T', 'Function', 1], ['I', 0, 1e9], true];
  let survivors = 0;
  for (let k = 0; k < 400; k++) {
    const d = fresh();
    for (let m = 0; m < 1 + rng.int(0, 3); m++) {
      // walk down a random path and replace a value
      let node = d;
      let key = null;
      for (let depth = 0; depth < 6; depth++) {
        const keys = node !== null && typeof node === 'object' ? Object.keys(node) : [];
        if (keys.length === 0) break;
        key = keys[rng.int(0, keys.length - 1)];
        if (depth >= 2 && rng.chance(0.3)) break;
        if (node[key] === null || typeof node[key] !== 'object') break;
        node = node[key];
      }
      if (key !== null && node !== null && typeof node === 'object') node[key] = rng.pick(garbage);
    }
    let r;
    assert.doesNotThrow(() => (r = sim.restoreWorld(d)));
    if (r !== null) survivors++;
  }
  // truncated JSON text cannot even be parsed (the shell's JSON.parse must catch that)
  assert.throws(() => JSON.parse(text.slice(0, text.length >> 1)));
  assert.ok(survivors < 400);
});

test('snapshot: a snapshot of an earlier 2.0.0 build (no world.damageOutput yet) continues instead of being booked as a death', () => {
  const w = sim.createWorld({ seed: 'pre-output', characterId: 'vex', view: VIEW });
  w.debug.god = true;
  runner(w)(1200);
  const d = JSON.parse(JSON.stringify(sim.snapshotWorld(w)));
  assert.ok('damageOutput' in d.objs[d.root[0]], 'the world entry holds the field');
  delete d.objs[d.root[0]].damageOutput; // what an earlier 2.0.0 build wrote
  const r = sim.restoreWorld(d);
  assert.ok(r !== null, 'restored');
  assert.ok(r.damageDealt > 0);
  assert.equal(r.damageOutput, r.damageDealt, 'continues from the capped total');
  const before = r.damageOutput;
  runner(r)(600);
  assert.ok(Number.isFinite(r.damageOutput) && r.damageOutput > before);
  const s = sim.getRunSummary(r);
  assert.ok(s.damageOutput >= s.damageDealt);
});

test('snapshot: 2.2 relics – the rules come back as a fresh plain copy; a snapshot from before world.rules continues without a relic', () => {
  for (const p of prepare()) {
    const wk = p.sc.opts.weekly; // 2.2 C: a weekly run's rules are its mutators'
    const want = wk !== undefined ? sim.buildWeekRules(wk.mutators) : p.sc.opts.relic === undefined ? null : sim.buildRules(p.sc.opts.relic, { daily: p.sc.opts.daily === true });
    assert.deepEqual(p.back.rules, want, p.sc.name);
    // 2.2 C: world.weekly comes back as a fresh copy of the week – null in every other run
    if (wk === undefined) assert.equal(p.back.weekly, null, `${p.sc.name}: no week`);
    else {
      assert.deepEqual(p.back.weekly, { week: wk.week, mutators: wk.mutators }, `${p.sc.name}: the week`);
      assert.notEqual(p.back.weekly, p.world.weekly, `${p.sc.name}: its own week object`);
      assert.notEqual(p.back.weekly.mutators, p.world.weekly.mutators, `${p.sc.name}: its own mutator list`);
      assert.equal(p.back.mods.pay, wk.pay, `${p.sc.name}: pay`);
      const sum = sim.getRunSummary(p.back);
      assert.equal(sum.weekly, wk.week);
      assert.deepEqual(sum.mutators, wk.mutators);
      assert.equal('relic' in sum, false);
    }
    if (want === null) continue;
    assert.notEqual(p.back.rules, p.world.rules, `${p.sc.name}: its own object`);
    assert.equal(Object.getPrototypeOf(p.back.rules), Object.prototype);
    assert.equal(configSet().has(p.back.rules), false, `${p.sc.name}: never a CONFIG object`);
    if (wk === undefined) assert.equal(sim.getRunSummary(p.back).relic, p.sc.opts.relic);
  }
  // a 2.2 build's snapshot of a run, saved before the field existed
  const w = sim.createWorld({ seed: 'pre-rules', characterId: 'nova', view: VIEW });
  runner(w)(600);
  const d = JSON.parse(JSON.stringify(sim.snapshotWorld(w)));
  const root = d.objs[d.root[0]];
  assert.ok('rules' in root && root.rules === null, 'a run without a relic stores rules: null');
  delete root.rules;
  const r = sim.restoreWorld(d);
  assert.ok(r !== null, 'restored');
  assert.equal(r.rules, null);
  runner(r)(600);
  assert.ok(r.time > w.time);
  assert.equal('relic' in sim.getRunSummary(r), false);
});

test('snapshot: 2.2 relics – changed or unknown rules, and rules in a daily, are not restored', () => {
  const w = sim.createWorld({ seed: 'relic-snap', characterId: 'vex', relic: 'glass', view: VIEW });
  runner(w)(300);
  const text = JSON.stringify(sim.snapshotWorld(w));
  const fresh = () => JSON.parse(text);
  const rulesOf = (d) => d.objs[d.objs[d.root[0]].rules[0]];
  assert.ok(sim.restoreWorld(fresh()) !== null, 'the snapshot as it is');
  assert.deepEqual(rulesOf(fresh()), sim.buildRules('glass', {}), 'stored as plain numbers, not as a CONFIG path');
  const edits = [
    ['maxHp 1', (x) => (x.maxHp = 1)],
    ['damage 1.5', (x) => (x.damage = 1.5)],
    ['another relic', (x) => (x.id = 'solo')],
    ['an unknown id', (x) => (x.id = 'zz')],
    ['no id', (x) => delete x.id],
    ['a rule missing', (x) => delete x.bossAt],
    ['a string for a number', (x) => (x.maxHp = '0.5')],
    ['a rule of another relic on top', (x) => (x.portalLife = 10)],
  ];
  for (const [name, edit] of edits) {
    const d = fresh();
    edit(rulesOf(d));
    assert.equal(sim.restoreWorld(d), null, name);
  }
  // not a rule object at all (['u']: undefined)
  for (const v of [7, 'glass', true, ['u']]) {
    const d = fresh();
    d.objs[d.root[0]].rules = v;
    assert.equal(sim.restoreWorld(d), null, JSON.stringify(v));
  }
  // a key that is no rule changes nothing: restored with a fresh copy that does not carry it
  const extra = fresh();
  rulesOf(extra).extra = 1;
  const back = sim.restoreWorld(extra);
  assert.ok(back !== null);
  assert.deepEqual(back.rules, sim.buildRules('glass', {}));
  // a daily never continues with rules
  const day = sim.createWorld({ seed: 'daily-2026-12-08', characterId: 'vex', daily: true, view: VIEW });
  runner(day)(300);
  const dd = JSON.parse(JSON.stringify(sim.snapshotWorld(day)));
  assert.ok(sim.restoreWorld(JSON.parse(JSON.stringify(dd))) !== null, 'the daily as it is');
  dd.objs.push(sim.buildRules('glass', {})); // a plain-object entry: numbers, strings and booleans as they are
  dd.objs[dd.root[0]].rules = [dd.objs.length - 1];
  assert.equal(sim.restoreWorld(dd), null, 'a daily with rules');
  const nd = fresh();
  nd.objs[nd.root[0]].daily = true;
  assert.equal(sim.restoreWorld(nd), null, 'a relic run marked as a daily');
});

test('snapshot: 2.2 C weekly – only as createWorld builds it: tampered mutators, a weekly daily or relic, heat, meta or pay are not restored', () => {
  const W = { week: '2026-12-07', mutators: ['single'], pay: 0.8 };
  const w = sim.createWorld({ seed: 'week-snap', characterId: 'vex', view: VIEW, weekly: W });
  runner(w)(300);
  const text = JSON.stringify(sim.snapshotWorld(w));
  const fresh = () => JSON.parse(text);
  const root = (d) => d.objs[d.root[0]];
  const entry = (d, o, k) => d.objs[o[k][0]];
  const weeklyOf = (d) => entry(d, root(d), 'weekly');
  const push = (d, v) => {
    d.objs.push(v);
    return [d.objs.length - 1];
  };
  const back = sim.restoreWorld(fresh());
  assert.ok(back !== null, 'the snapshot as it is');
  assert.deepEqual(back.weekly, { week: W.week, mutators: W.mutators });
  assert.deepEqual(back.rules, sim.buildWeekRules(['single']));
  assert.equal(back.mods.pay, 0.8);
  assert.deepEqual(weeklyOf(fresh()), { week: W.week, mutators: weeklyOf(fresh()).mutators }, 'stored as a plain object');
  const edits = [
    // the mutators (an array entry ['A', …]) and the week
    ['another mutator', (d) => (d.objs[weeklyOf(d).mutators[0]] = ['A', 'elite'])],
    ['an unknown mutator', (d) => (d.objs[weeklyOf(d).mutators[0]] = ['A', 'zz'])],
    ['a relic as mutator', (d) => (d.objs[weeklyOf(d).mutators[0]] = ['A', 'glass'])],
    ['a mutator added', (d) => (d.objs[weeklyOf(d).mutators[0]] = ['A', 'single', 'elite'])],
    ['the mutator twice', (d) => (d.objs[weeklyOf(d).mutators[0]] = ['A', 'single', 'single'])],
    ['no mutator', (d) => (d.objs[weeklyOf(d).mutators[0]] = ['A'])],
    ['mutators not a list', (d) => (weeklyOf(d).mutators = 'single')],
    ['mutators missing', (d) => delete weeklyOf(d).mutators],
    ['a week of another form', (d) => (weeklyOf(d).week = '2026-12-7')],
    ['a week as a number', (d) => (weeklyOf(d).week = 20261207)],
    ['the week missing', (d) => delete weeklyOf(d).week],
    ['the week not an object', (d) => (root(d).weekly = '2026-12-07')],
    // the fair world
    ['a weekly daily', (d) => (root(d).daily = true)],
    ['heat 1', (d) => (root(d).heat = 1)],
    ['meta bonuses', (d) => (root(d).meta = push(d, { rerolls: 2 }))],
    ['pay 0', (d) => (entry(d, root(d), 'mods').pay = 0)],
    ['pay below its floor', (d) => (entry(d, root(d), 'mods').pay = 0.04)],
    ['pay above 1', (d) => (entry(d, root(d), 'mods').pay = 1.5)],
    ['pay a string', (d) => (entry(d, root(d), 'mods').pay = '0.8')],
    ['pay missing', (d) => delete entry(d, root(d), 'mods').pay],
    // the rules: only the mutators'
    ['a relic\'s rules', (d) => (root(d).rules = push(d, sim.buildRules('glass', {})))],
    ['no rules', (d) => (root(d).rules = null)],
    ['another mutator\'s rules', (d) => (root(d).rules = push(d, sim.buildWeekRules(['elite'])))],
    ['a rule changed', (d) => (entry(d, root(d), 'rules').weaponSlots = 2)],
    ['the filler on', (d) => (entry(d, root(d), 'rules').creditFill = true)],
    ['eliteMul raised', (d) => (entry(d, root(d), 'rules').eliteMul = 3)],
    // the week taken away: its rules alone are no relic
    ['the week null', (d) => (root(d).weekly = null)],
    ['the week deleted', (d) => delete root(d).weekly],
  ];
  for (const [name, edit] of edits) {
    const d = fresh();
    edit(d);
    assert.equal(sim.restoreWorld(d), null, name);
  }
  // a key that is no part of the week changes nothing: restored as a fresh { week, mutators }
  const extra = fresh();
  weeklyOf(extra).extra = 1;
  const x = sim.restoreWorld(extra);
  assert.ok(x !== null);
  assert.deepEqual(x.weekly, { week: W.week, mutators: W.mutators });
  // a relic run with a week added, and a daily with one, never continue
  const relic = sim.createWorld({ seed: 'week-snap-r', characterId: 'vex', view: VIEW, relic: 'glass' });
  runner(relic)(300);
  const rd = JSON.parse(JSON.stringify(sim.snapshotWorld(relic)));
  assert.ok(sim.restoreWorld(JSON.parse(JSON.stringify(rd))) !== null, 'the relic run as it is');
  root(rd).weekly = push(rd, { week: W.week, mutators: push(rd, ['A', 'single']) });
  assert.equal(sim.restoreWorld(rd), null, 'a relic run with a week');
  const day = sim.createWorld({ seed: 'daily-2026-12-08', characterId: 'vex', daily: true, view: VIEW });
  runner(day)(300);
  const dd = JSON.parse(JSON.stringify(sim.snapshotWorld(day)));
  root(dd).weekly = push(dd, { week: W.week, mutators: push(dd, ['A', 'single']) });
  root(dd).rules = push(dd, sim.buildWeekRules(['single']));
  assert.equal(sim.restoreWorld(dd), null, 'a daily with a week');
  // a normal run's snapshot from before world.weekly existed continues as a normal run
  const n = sim.createWorld({ seed: 'pre-weekly', characterId: 'nova', view: VIEW });
  runner(n)(600);
  const nd = JSON.parse(JSON.stringify(sim.snapshotWorld(n)));
  const same = sim.restoreWorld(JSON.parse(JSON.stringify(nd))); // with the key (world.bot comes back null in both)
  assert.ok('weekly' in root(nd) && root(nd).weekly === null, 'a normal run stores weekly: null');
  delete root(nd).weekly;
  const r = sim.restoreWorld(nd);
  assert.ok(r !== null, 'restored');
  assert.equal(r.weekly, null);
  // the same run on as the snapshot with the key (the digest differs: the restored world lists weekly last)
  runner(r)(600);
  runner(same)(600);
  assert.deepEqual(sim.getRunSummary(r), sim.getRunSummary(same), 'the same run');
});

test('snapshot: snapshotWorld does not change the world', () => {
  const w = sim.createWorld({ seed: 'pure', characterId: 'krait', zoneIndex: 1, view: VIEW });
  w.debug.god = true;
  sim.cheats.skipTime(w, 130);
  runner(w)(900);
  const d0 = sim.worldDigest(w);
  const s0 = JSON.stringify(sim.snapshotWorld(w));
  for (let i = 0; i < 3; i++) sim.snapshotWorld(w);
  assert.equal(sim.worldDigest(w), d0);
  assert.equal(JSON.stringify(sim.snapshotWorld(w)), s0);
  assert.equal(w.bot !== null, true, 'the bot scratch stays on the original world');
});

test('snapshot: size and speed of a late, crowded world', (t) => {
  const p = prepare().find((x) => x.sc.crowded);
  const w = p.world; // after its continuation: still late and crowded
  sim.snapshotWorld(w); // warm-up
  const reps = 20;
  let t0 = performance.now();
  let s;
  for (let i = 0; i < reps; i++) s = sim.snapshotWorld(w);
  const snapMs = (performance.now() - t0) / reps;
  t0 = performance.now();
  let text;
  for (let i = 0; i < reps; i++) text = JSON.stringify(s);
  const jsonMs = (performance.now() - t0) / reps;
  t0 = performance.now();
  for (let i = 0; i < reps; i++) sim.restoreWorld(JSON.parse(text));
  const restoreMs = (performance.now() - t0) / reps;
  t.diagnostic(
    `enemies ${w.enemies.count}, bullets ${w.bullets.count}, enemy bullets ${w.enemyBullets.count}, pickups ${w.pickups.count}: ` +
      `${(text.length / 1024).toFixed(1)} KB, snapshotWorld ${snapMs.toFixed(2)} ms, JSON.stringify ${jsonMs.toFixed(2)} ms, parse+restore ${restoreMs.toFixed(2)} ms`,
  );
  assert.ok(w.enemies.count >= 200);
  assert.ok(text.length < 500 * 1024, `${text.length} bytes`);
  assert.ok(snapMs < 50, `${snapMs} ms`);
});
