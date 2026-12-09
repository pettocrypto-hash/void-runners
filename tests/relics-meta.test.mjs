// 2.2 relics, meta side (PLAN-2.2.md §2 „B“): the unlocks from five existing achievements, the choice (meta/relics.js),
// the profile block and the version step 4 → 5 (stored data: nothing renamed, nothing shortened, a newer build's save
// keeps what it does not know), the wins and the title rewards (progression.applyRunResult, achievements, rewardText –
// never credits) and the view models of the menu's RELIKT field, the picker and the results mark (meta/views.js).
// The simulation side (world.rules): tests/relics-sim.test.mjs; the screens: tests/relics-ui.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/config.js';
import { PROFILE_VERSION, SAVE_KEY, createProfileStorage, defaultProfile, migrateProfile, normalizeProfile } from '../src/meta/profile.js';
import {
  RELIC_IDS,
  addRelicWin,
  relicActiveIn,
  relicDef,
  relicMark,
  relicUnlocked,
  runRelic,
  runRelicOf,
  selectRelic,
  selectedRelic,
  unlockedRelics,
} from '../src/meta/relics.js';
import { achievementValue, achievementsView, checkAchievements, isAchievementUnlocked } from '../src/meta/achievements.js';
import { rewardText } from '../src/meta/cosmetics.js';
import { applyRunResult } from '../src/meta/progression.js';
import { menuModel, nextThreat, relicMarkModel, relicsModel } from '../src/meta/views.js';
import { RELIC_LIMITS } from '../src/meta/ranking.js';
import { hasIcon } from '../src/ui/icons.js';

const NOW = Date.UTC(2026, 11, 8, 12);
const clone = (v) => JSON.parse(JSON.stringify(v));
const load = (doc) => normalizeProfile(clone(doc), { now: NOW });
const EMPTY = { selected: null, wins: {} };
const IDS = ['glass', 'solo', 'silence', 'stormfront', 'rush'];
// the existing achievement that unlocks each relic (PLAN-2.2.md §2) and the relic's own one (its title)
const UNLOCK = { glass: 'boss1', solo: 'evolve1', silence: 'heat3', stormfront: 'storm8', rush: 'extract10' };
const WIN = { glass: 'relicGlass', solo: 'relicSolo', silence: 'relicSilence', stormfront: 'relicStormfront', rush: 'relicRush' };
const TITLE = { glass: 'Glasläufer', solo: 'Spezialist', silence: 'Stiller Jäger', stormfront: 'Sturmrufer', rush: 'Zeitbrecher' };
const STORM_ZONE = CONFIG.zones.findIndex((z) => z.id === 'storm'); // ION-STURM, zone 4
// 2.2 C: the relics the server does not judge (no RELIC_LIMITS entry) – their runs stay on the device
const OFF_BOARD = IDS.filter((id) => !Object.prototype.hasOwnProperty.call(RELIC_LIMITS, id));

const ach = (id) => CONFIG.achievements.find((a) => a.id === id);

function backendOf(storage) {
  const m = new Map(Object.entries(storage || {}));
  return { map: m, getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
}

/** A loaded profile; `unlock` = relic ids whose unlocking achievement it holds. */
function profileWith(unlock = [], over = {}) {
  const p = normalizeProfile(defaultProfile(NOW - 1000), { now: NOW });
  for (const id of unlock) p.achievements[UNLOCK[id]] = NOW - 500;
  return Object.assign(p, over);
}

/** A run summary as game/world.js getRunSummary writes it – `relic` only when one was worn (contract G1 → G2). */
function summary(over = {}) {
  return {
    runId: 'relic-run-1',
    outcome: 'extracted',
    time: 330,
    kills: 400,
    level: 20,
    credits: 150,
    creditsKept: 150,
    retention: 1,
    heat: 0,
    bestCombo: 30,
    damageDealt: 5000,
    zoneIndex: 0,
    characterId: 'vex',
    seed: 'relic',
    daily: false,
    weapons: [{ id: 'plasma', level: 4, evolved: false, damage: 3000 }],
    passives: {},
    evolutions: [],
    enemyKills: { glitch: 300 },
    miniBossKills: 1,
    bossKilled: true,
    zoneCleared: true,
    chestsOpened: 0,
    revivesUsed: 0,
    abandoned: false,
    abilitiesUsed: { nova: 0, dash: 0, storm: 0 },
    deathContext: null,
    relic: 'glass',
    ...over,
  };
}

// ---------------------------------------------------------------------------------------------
// meta/relics.js

test('relics 2.2: five relics in a fixed order; each is unlocked by its existing achievement (boss1, evolve1, heat3, storm8, extract10)', () => {
  assert.deepEqual(RELIC_IDS, IDS, 'ids are stored data (profile.relics): never renamed, never removed');
  assert.deepEqual(RELIC_IDS, CONFIG.relics.order);
  for (const id of IDS) {
    assert.equal(CONFIG.relics[id].unlock, UNLOCK[id], id);
    assert.equal(CONFIG.relics[id].win, WIN[id], id);
    assert.equal(relicDef(id), CONFIG.relics[id]);
  }
  for (const bad of ['order', '__proto__', 'constructor', 'toString', 'zz', '', 7, null, undefined, {}]) assert.equal(relicDef(bad), null, String(bad));
  const fresh = profileWith();
  assert.deepEqual(unlockedRelics(fresh), []);
  for (const id of IDS) {
    const p = profileWith([id]);
    assert.deepEqual(unlockedRelics(p), [id], id + ' – only its own achievement counts');
    assert.equal(relicUnlocked(p, id), true);
    assert.equal(relicUnlocked(fresh, id), false);
  }
  assert.deepEqual(unlockedRelics(profileWith(['rush', 'glass', 'stormfront'])), ['glass', 'stormfront', 'rush'], 'in the picker order');
  // by play: the achievements unlock from their stats, the relics follow – nothing about relics is stored for it
  const p = profileWith();
  p.zoneBest[0].cleared = true; // OVERSEER beaten
  p.stats.evolutions = 1;
  p.bestHeat = 3;
  p.zoneBest[3].time = 480; // 8 minutes in ION-STURM
  p.stats.extractions = 10;
  p.stats.runs = 12;
  const got = checkAchievements(p, NOW).map((a) => a.id);
  for (const id of IDS) assert.ok(got.includes(UNLOCK[id]), UNLOCK[id]);
  assert.deepEqual(unlockedRelics(p), IDS);
  assert.deepEqual(p.relics, EMPTY, 'unlocks are derived, never stored');
  for (const bad of [null, undefined, 5, 'x', []]) assert.deepEqual(unlockedRelics(bad), [], String(bad));
});

test('relics 2.2: selectRelic refuses locked and unknown ids; runRelic is null for none, locked or unknown', () => {
  const p = profileWith();
  assert.equal(selectRelic(p, 'glass'), false, 'locked');
  assert.deepEqual(p.relics, EMPTY, 'nothing changed');
  assert.equal(runRelic(p), null);
  p.achievements.boss1 = NOW;
  assert.equal(selectRelic(p, 'glass'), true);
  assert.deepEqual(p.relics, { selected: 'glass', wins: {} });
  assert.equal(selectedRelic(p), 'glass');
  assert.equal(runRelic(p), 'glass');
  for (const bad of ['solo', 'zz', 'order', '__proto__', 'constructor', 7, undefined, {}, ['glass'], true]) {
    assert.equal(selectRelic(p, bad), false, String(bad));
    assert.equal(p.relics.selected, 'glass', String(bad) + ': the choice stays');
  }
  assert.equal(selectRelic(p, 'glass'), true, 'the worn relic again: stored (the picker closes)');
  assert.equal(selectRelic(p, null), true, 'none');
  assert.equal(p.relics.selected, null);
  assert.equal(runRelic(p), null);
  assert.equal(selectRelic(p, 'glass'), true);
  assert.equal(selectRelic(p, ''), true, "'' is none too");
  assert.equal(p.relics.selected, null);
  // a stored choice that is locked (a save from another device) or unknown: a normal run, the save keeps it
  p.relics.selected = 'solo';
  assert.equal(runRelic(p), null);
  assert.equal(selectedRelic(p), null);
  p.relics.selected = 'zz';
  assert.equal(runRelic(p), null);
  // broken profiles never throw; a profile without the block gets one on the first choice
  for (const bad of [null, undefined, 5, 'x', []]) {
    assert.equal(selectRelic(bad, 'glass'), false);
    assert.equal(runRelic(bad), null);
    assert.equal(selectedRelic(bad), null);
  }
  const bare = { achievements: { boss1: 1 } };
  assert.equal(runRelic(bare), null);
  assert.equal(selectRelic(bare, 'glass'), true);
  assert.deepEqual(bare.relics, { selected: 'glass', wins: {} });
  assert.equal(runRelic(bare), 'glass');
});

test('relics 2.2: Sturmfront acts only where the zone has no storm of its own; every other relic everywhere', () => {
  assert.ok(STORM_ZONE >= 0 && CONFIG.zones[STORM_ZONE].storm, 'ION-STURM has its own storm');
  const zones = CONFIG.zones.map((z, i) => i);
  assert.deepEqual(zones.map((i) => relicActiveIn('stormfront', i)), zones.map((i) => i !== STORM_ZONE));
  for (const id of ['glass', 'solo', 'silence', 'rush']) assert.deepEqual(zones.map((i) => relicActiveIn(id, i)), zones.map(() => true), id);
  for (const z of [-1, CONFIG.zones.length, 1.5, '0', null, undefined, NaN]) {
    assert.equal(relicActiveIn('stormfront', z), false, 'an unknown zone proves nothing: ' + String(z));
    assert.equal(relicActiveIn('glass', z), true, 'glass: ' + String(z));
  }
  for (const bad of ['zz', 'order', null, 7]) assert.equal(relicActiveIn(bad, 0), false, String(bad));
});

test('relics 2.2: runRelicOf – a known relic of a finished run, never in the daily; relicMark; addRelicWin', () => {
  assert.equal(runRelicOf(summary()), 'glass');
  assert.equal(runRelicOf(summary({ relic: 'stormfront', zoneIndex: STORM_ZONE })), 'stormfront', 'worn there, even without effect');
  assert.equal(runRelicOf(summary({ daily: true })), null, 'the daily never plays with a relic');
  for (const bad of ['zz', 'order', '__proto__', '', 7, null, true, { id: 'glass' }]) assert.equal(runRelicOf(summary({ relic: bad })), null, String(bad));
  const none = summary();
  delete none.relic;
  assert.equal(runRelicOf(none), null, 'a normal run has no key');
  for (const bad of [null, undefined, 'glass', 5]) assert.equal(runRelicOf(bad), null, String(bad));
  assert.deepEqual(relicMark('glass'), { id: 'glass', name: CONFIG.relics.glass.name, icon: 'heal', color: '#ff5c8a' });
  assert.equal(relicMark('zz'), null);
  assert.equal(relicMark(null), null);
  // the counter: whole numbers, capped, created where missing
  const p = { relics: { selected: null, wins: { glass: 2.7 } } };
  assert.equal(addRelicWin(p, 'glass'), 3);
  assert.equal(addRelicWin(p, 'rush'), 1);
  assert.deepEqual(p.relics.wins, { glass: 3, rush: 1 });
  p.relics.wins.solo = Number.MAX_SAFE_INTEGER;
  assert.equal(addRelicWin(p, 'solo'), Number.MAX_SAFE_INTEGER, 'capped');
  assert.equal(addRelicWin(p, 'zz'), 0);
  assert.equal(addRelicWin(p, 'order'), 0);
  assert.ok(!('zz' in p.relics.wins) && !('order' in p.relics.wins));
  const bare = {};
  assert.equal(addRelicWin(bare, 'silence'), 1);
  assert.deepEqual(bare.relics, { selected: null, wins: { silence: 1 } });
  const broken = { relics: { selected: 'glass', wins: 'x' } };
  assert.equal(addRelicWin(broken, 'glass'), 1);
  assert.deepEqual(broken.relics, { selected: 'glass', wins: { glass: 1 } });
  assert.equal(addRelicWin(null, 'glass'), 0);
});

// ---------------------------------------------------------------------------------------------
// meta/profile.js: the block and the version step (stored data)

test('relics 2.2 (profile): version 5 – the default block, its normalisation clamps and drops unknown ids', () => {
  assert.equal(PROFILE_VERSION, 5);
  const d = defaultProfile(NOW);
  assert.equal(d.version, 5);
  assert.deepEqual(d.relics, EMPTY);
  // 2.2 A: the abyss block follows the relics
  assert.deepEqual(Object.keys(d).slice(-4), ['mastery', 'weekly', 'relics', 'abyss'], 'appended: the fields of 2.1 keep their place');
  assert.notEqual(defaultProfile(NOW).relics, d.relics, 'every profile gets its own block');
  assert.notEqual(defaultProfile(NOW).relics.wins, d.relics.wins);
  assert.deepEqual(load(d), d, 'a default profile survives the normalisation unchanged');
  // whole counts of known relics; 0, junk and unknown ids dropped
  const p = load({
    version: PROFILE_VERSION,
    relics: { selected: 'glass', wins: { glass: 2.9, solo: -1, silence: '3', stormfront: 1e30, rush: 'x', zz: 4, 'bad key!': 2, order: 5 } },
  });
  assert.deepEqual(p.relics, { selected: 'glass', wins: { glass: 2, silence: 3, stormfront: Number.MAX_SAFE_INTEGER } });
  assert.deepEqual(load({ version: PROFILE_VERSION, relics: { wins: { rush: 0, glass: NaN, solo: Infinity } } }).relics.wins, {}, 'nothing > 0 that is finite');
  for (const sel of ['zz', 'order', '__proto__', 'constructor', '', 7, true, null, { id: 'glass' }]) {
    assert.equal(load({ version: PROFILE_VERSION, relics: { selected: sel } }).relics.selected, null, String(sel));
  }
  // a known but locked choice stays: whether it is unlocked is checked where it is worn (relics.runRelic)
  const locked = load({ version: PROFILE_VERSION, relics: { selected: 'rush', wins: {} } });
  assert.equal(locked.relics.selected, 'rush');
  assert.equal(runRelic(locked), null);
  for (const bad of [null, undefined, 'x', 42, [], true]) {
    assert.deepEqual(load({ version: PROFILE_VERSION, relics: bad }).relics, EMPTY, String(bad));
    assert.deepEqual(load({ version: PROFILE_VERSION, relics: { selected: bad, wins: bad } }).relics, EMPTY, 'parts: ' + String(bad));
  }
  // no prototype tricks
  const evil = JSON.parse('{"version":5,"relics":{"selected":"__proto__","wins":{"__proto__":{"glass":9},"constructor":5,"glass":1}}}');
  const e = normalizeProfile(evil, { now: NOW });
  assert.deepEqual(e.relics, { selected: null, wins: { glass: 1 } });
  assert.equal(Object.getPrototypeOf(e.relics.wins), Object.prototype);
  assert.equal({}.glass, undefined);
});

test('relics 2.2 (profile): a newer build\'s save (version 6) keeps unknown relics, wins and fields – this version drops them', () => {
  const doc = {
    version: PROFILE_VERSION + 1,
    relics: { selected: 'phoenix', wins: { glass: 3, phoenix: 2, mirror: { zones: [1, 2] }, solo: 'x', 'bad key!': 1 }, loadouts: { a: ['glass'] } },
    achievements: { relicGlass: NOW - 10, relicPhoenix: NOW - 5 },
  };
  const p = load(doc);
  assert.equal(p.version, PROFILE_VERSION + 1);
  assert.equal(p.relics.selected, 'phoenix', 'a relic this build does not know stays chosen');
  assert.deepEqual(p.relics.wins, { glass: 3, phoenix: 2, mirror: { zones: [1, 2] } }, 'its wins survive untouched; a known relic is made safe');
  assert.deepEqual(p.relics.loadouts, { a: ['glass'] }, 'an unknown field of the block');
  assert.deepEqual([p.achievements.relicGlass, p.achievements.relicPhoenix], [NOW - 10, NOW - 5]);
  assert.equal(runRelic(p), null, 'this build plays such a choice as a normal run');
  assert.deepEqual(load(p), p, 'and it survives every further load');
  // the same data in a save of this version: unknown ids go
  const own = load({ ...doc, version: PROFILE_VERSION });
  assert.deepEqual(own.relics, { selected: null, wins: { glass: 3 } });
  assert.equal(own.achievements.relicPhoenix, undefined);
  assert.equal(own.achievements.relicGlass, NOW - 10);
});

// The relics and relic achievements of each profile version (2.2 security review B-SEC-3). A save of this version
// keeps only the relics and achievements this build knows (the test above): a later build that added a relic but
// still wrote this version would have 2.2 drop its choice, its wins and its achievement with the title for good –
// the wins cannot be rebuilt from anything else. So a new relic or relic achievement needs PROFILE_VERSION + 1
// (a migration step, even an empty one), like Kernboost in tests/kernboost.test.mjs (ARCHITECTURE §29, §37).
const RELIC_SETS = {
  5: {
    relics: ['glass', 'solo', 'silence', 'stormfront', 'rush'],
    achievements: ['relicGlass', 'relicSolo', 'relicSilence', 'relicStormfront', 'relicRush'],
  },
};

test('relics 2.2 (guard): the relics and their achievements are the set of this profile version – a new one needs a version step', () => {
  const achievements = CONFIG.achievements
    .filter((a) => typeof a.relic === 'string' || (typeof a.stat === 'string' && a.stat.startsWith('relicWins_')))
    .map((a) => a.id);
  assert.ok(RELIC_SETS[PROFILE_VERSION], `profile version ${PROFILE_VERSION}: its relic set belongs in RELIC_SETS`);
  assert.deepEqual(
    { relics: [...RELIC_IDS], achievements },
    RELIC_SETS[PROFILE_VERSION],
    'A new relic or relic achievement: PROFILE_VERSION + 1 (a migration step, even an empty one), then its set here – ARCHITECTURE §37',
  );
  // every relic names its own achievement, and that one is in the set
  for (const id of RELIC_IDS) assert.ok(achievements.includes(relicDef(id).win), `${id}: its achievement ${relicDef(id).win}`);
});

/** A save as 2.1.x wrote it: profile version 4, no 2.2 block. */
function v4(over = {}) {
  const p = defaultProfile(NOW - 5000);
  delete p.relics;
  p.version = 4;
  return Object.assign(p, over);
}

test('relics 2.2 (step 4 → 5): a 2.1 save gets the empty block – nothing renamed, nothing re-seeded, every id kept', () => {
  // 2.2 C: weekly4 (the weekly challenge) is new in 2.2 as well – a 2.1 save cannot hold it; 2.2 A: so are the abyss ones
  const old = CONFIG.achievements.filter((a) => !a.relic && a.id !== 'weekly4' && a.stat !== 'abyssDepth').map((a) => a.id);
  assert.equal(old.length, 40, 'the achievements of 2.1.4');
  const save = v4({
    credits: 4321,
    heat: 2,
    bestHeat: 5,
    characters: ['vex', 'nova'],
    zonesUnlocked: 4,
    selected: { character: 'nova', zone: 3 },
    achievements: Object.fromEntries(old.map((id, i) => [id, NOW - 9000 + i])),
    stats: { ...defaultProfile(0).stats, runs: 30, deaths: 20, extractions: 10 },
    // 2.1 mastery already earned: the step 3 → 4 (the start value from the collection) must not run again
    mastery: { runners: { vex: 20, nova: 3000, krait: 0 }, weapons: { plasma: 0, drones: 5, chain: 0, wave: 0, railgun: 0, mines: 0 }, trails: { nova: 'pulse' } },
    collection: { weapons: { plasma: true, drones: true }, evolutions: { plasmaStorm: true }, passives: {}, enemies: {}, abilities: {} },
  });
  const p = migrateProfile(clone(save), 4, { now: NOW });
  assert.equal(p.version, PROFILE_VERSION);
  assert.deepEqual(p.relics, EMPTY, 'no relic chosen, none won');
  assert.deepEqual(p.achievements, save.achievements, 'every 2.1 achievement id with its time');
  assert.deepEqual(p.mastery.weapons.plasma, 0, 'the step 3 → 4 does not run for a version-4 save');
  assert.deepEqual(p.mastery.runners, { vex: 20, nova: 3000, krait: 0 });
  // the step is empty: the migration gives what the normalisation alone gives
  const rest = ({ version, relics, lastSeenAt, ...r }) => r;
  assert.deepEqual(rest(p), rest(load(save)), 'every field of 2.1 as the normalisation left it');
  assert.deepEqual(clone(save), JSON.parse(JSON.stringify(save)), 'the loaded data itself is not changed');
  // what the player of 2.1 gets: all five relics open at once (the five achievements are old ones), no title yet
  assert.deepEqual(unlockedRelics(p), IDS);
  for (const id of IDS) assert.equal(isAchievementUnlocked(p, WIN[id]), false, WIN[id]);
  // through the storage, like the app after the update
  const text = JSON.stringify(save);
  const backend = backendOf({ [SAVE_KEY]: text });
  const open = () => {
    const store = createProfileStorage({ backend, now: () => NOW });
    const res = store.load();
    return { store, res, p: res.data };
  };
  const a = open();
  assert.equal(a.res.source, 'main');
  assert.equal(a.res.migratedFrom, 4);
  assert.equal(a.p.version, PROFILE_VERSION);
  assert.deepEqual(a.p.relics, EMPTY);
  assert.equal(backend.getItem(SAVE_KEY + '.bak'), text, 'the backup is the untouched 2.1 save');
  assert.equal(selectRelic(a.p, 'stormfront'), true);
  assert.equal(a.store.save(a.p), true);
  const written = backend.getItem(SAVE_KEY);
  assert.equal(JSON.parse(written).version, PROFILE_VERSION);
  const b = open();
  assert.equal(b.res.migratedFrom, null, 'already version 5');
  assert.deepEqual(b.p, a.p);
  assert.equal(b.p.relics.selected, 'stormfront', 'the choice is saved like the zone');
  assert.equal(b.store.save(b.p), true);
  assert.equal(backend.getItem(SAVE_KEY), written, 'byte-identical on the second save');
  // older saves walk through every step to 5
  for (const from of [0, 1, 2, 3]) {
    const q = migrateProfile(clone({ ...save, version: from }), from, { now: NOW });
    assert.deepEqual([q.version, q.relics], [PROFILE_VERSION, EMPTY], 'from version ' + from);
  }
});

// ---------------------------------------------------------------------------------------------
// progression.applyRunResult: the win, the title, the mark – and nothing else

test('relics 2.2 (run): an extraction after the zone boss wins – the title comes with it, the credits stay those of a normal run', () => {
  const a = profileWith(IDS);
  const b = clone(a);
  selectRelic(a, 'glass');
  b.relics.selected = 'glass'; // the same profile; its run wore no relic
  const plain = summary();
  delete plain.relic;
  const ra = applyRunResult(a, summary(), { now: NOW });
  const rb = applyRunResult(b, plain, { now: NOW });
  assert.equal(ra.duplicate, false);
  assert.equal(ra.relic, 'glass');
  assert.equal(rb.relic, null, 'a run without the key is a normal run');
  assert.deepEqual(a.relics.wins, { glass: 1 });
  assert.deepEqual(b.relics.wins, {});
  const got = ra.achievements.find((x) => x.id === 'relicGlass');
  assert.ok(got, 'relicGlass unlocks with this run');
  assert.deepEqual(got.reward, { title: TITLE.glass });
  assert.equal(got.rewardText, 'Titel „Glasläufer“');
  assert.equal(got.icon, 'heal');
  assert.equal(isAchievementUnlocked(a, 'relicGlass'), true);
  // no credit bonus: a relic run counts like any run – credits, heat, records, stats, missions, mastery, pass
  assert.equal(a.credits, b.credits, 'the title pays nothing');
  assert.deepEqual([ra.credits, ra.bonusCredits, ra.balance], [rb.credits, rb.bonusCredits, rb.balance]);
  const strip = (p) => {
    const { relics, achievements, ...rest } = clone(p);
    delete achievements.relicGlass;
    return { rest, achievements };
  };
  assert.deepEqual(strip(a), strip(b), 'only the win and its achievement differ');
  const r = (x) => {
    const { relic, achievements, ...rest } = clone(x);
    return { rest, achievements: achievements.filter((y) => y.id !== 'relicGlass') };
  };
  assert.deepEqual(r(ra), r(rb), 'and the result says the same');
  // the second win counts, the title does not come twice
  const again = applyRunResult(a, summary({ runId: 'relic-run-2' }), { now: NOW + 1000 });
  assert.deepEqual(a.relics.wins, { glass: 2 });
  assert.ok(!again.achievements.some((x) => x.id === 'relicGlass'));
});

test('relics 2.2 (run): no win without extraction and boss, in the daily, for a given-up run, or for Sturmfront in ION-STURM', () => {
  const cases = {
    'extracted before the boss': summary({ bossKilled: false, zoneCleared: false }),
    'died after the boss': summary({ outcome: 'dead', retention: 0.3, creditsKept: 45 }),
    'died before the boss': summary({ outcome: 'dead', retention: 0.3, creditsKept: 45, bossKilled: false, zoneCleared: false }),
    'given up (pause menu)': summary({ outcome: 'dead', abandoned: true, retention: 0.3, creditsKept: 45 }),
    // the sim never writes this (abandonRun ends as 'dead'); a summary marked given up never wins all the same
    'marked given up': summary({ abandoned: true }),
    daily: summary({ daily: true, seed: 'daily-2026-12-08' }),
    'Sturmfront in ION-STURM': summary({ relic: 'stormfront', zoneIndex: STORM_ZONE }),
    'unknown relic': summary({ relic: 'zz' }),
    'no relic': summary({ relic: undefined }),
  };
  for (const [name, s] of Object.entries(cases)) {
    const p = profileWith(IDS, { zonesUnlocked: CONFIG.zones.length });
    const r = applyRunResult(p, s, { now: NOW });
    assert.equal(r.duplicate, false, name);
    assert.deepEqual(p.relics.wins, {}, name + ': no win');
    for (const id of IDS) assert.equal(isAchievementUnlocked(p, WIN[id]), false, name + ': ' + WIN[id]);
    const worn = name === 'daily' || name === 'unknown relic' || name === 'no relic' ? null : s.relic;
    assert.equal(r.relic, worn, name + ': the mark');
  }
  // Sturmfront counts in zones 1–3 – where it acts
  for (let z = 0; z < CONFIG.zones.length; z++) {
    if (z === STORM_ZONE) continue;
    const p = profileWith(IDS, { zonesUnlocked: CONFIG.zones.length });
    const r = applyRunResult(p, summary({ relic: 'stormfront', zoneIndex: z }), { now: NOW });
    assert.deepEqual(p.relics.wins, { stormfront: 1 }, 'zone ' + (z + 1));
    assert.ok(r.achievements.some((x) => x.id === 'relicStormfront'), 'zone ' + (z + 1));
  }
});

test('relics 2.2 (run): every relic has its own win and title; a booked run id counts nothing twice', () => {
  for (const id of IDS) {
    const p = profileWith(IDS);
    const r = applyRunResult(p, summary({ relic: id, runId: 'win-' + id }), { now: NOW });
    assert.deepEqual(p.relics.wins, { [id]: 1 }, id);
    assert.equal(r.relic, id);
    const got = r.achievements.filter((x) => x.id.startsWith('relic'));
    assert.deepEqual(got.map((x) => [x.id, x.reward, x.rewardText]), [[WIN[id], { title: TITLE[id] }, 'Titel „' + TITLE[id] + '“']], id);
    assert.equal(achievementValue(p, 'relicWins_' + id), 1);
    assert.equal(p.credits, r.balance, id);
  }
  // the same result again (two windows, a second start): nothing moves
  const p = profileWith(IDS);
  const s = summary({ relic: 'rush' });
  applyRunResult(p, s, { now: NOW });
  const before = clone(p);
  const twice = applyRunResult(p, s, { now: NOW + 5000 });
  assert.equal(twice.duplicate, true);
  assert.equal(twice.relic, null);
  assert.deepEqual(twice.relicsUnlocked, []);
  assert.deepEqual(p, before, 'no second win, no change at all');
  assert.deepEqual(p.relics.wins, { rush: 1 });
});

test('relics 2.2 (run): the first OVERSEER kill unlocks Glasherz – the result names it once', () => {
  const p = profileWith();
  const r = applyRunResult(p, summary({ relic: undefined, outcome: 'dead', retention: 0.3, creditsKept: 45 }), { now: NOW });
  assert.ok(r.achievements.some((x) => x.id === 'boss1'));
  assert.deepEqual(r.relicsUnlocked, [{ id: 'glass', name: CONFIG.relics.glass.name, icon: 'heal', color: '#ff5c8a' }]);
  assert.equal(relicUnlocked(p, 'glass'), true);
  const second = applyRunResult(p, summary({ relic: 'glass', runId: 'relic-run-2' }), { now: NOW + 1000 });
  assert.deepEqual(second.relicsUnlocked, [], 'already unlocked');
  // two at once, in the picker order: OVERSEER and the first evolution in one run
  const q = profileWith();
  const both = applyRunResult(q, summary({ relic: undefined, evolutions: ['plasmaStorm'] }), { now: NOW });
  assert.deepEqual(both.relicsUnlocked.map((x) => x.id), ['glass', 'solo']);
  // a result that unlocks nothing new names nothing; a broken call has the field too
  assert.deepEqual(applyRunResult(profileWith(), summary({ relic: undefined, bossKilled: false, zoneCleared: false }), { now: NOW }).relicsUnlocked, []);
  const empty = applyRunResult(null, summary(), { now: NOW });
  assert.deepEqual([empty.relic, empty.relicsUnlocked], [null, []]);
});

// ---------------------------------------------------------------------------------------------
// achievements: the title reward

test('relics 2.2 (achievements): the title is shown open and unlocked, never as credits; the stat reads profile.relics.wins', () => {
  assert.equal(rewardText({ title: 'X' }), 'Titel „X“');
  assert.equal(rewardText({ credits: 100, title: 'X' }), '100 Credits + Titel „X“');
  for (const bad of ['', 5, null, ['X'], { x: 1 }]) assert.equal(rewardText({ title: bad }), '', String(bad));
  const p = profileWith(IDS);
  const open = Object.fromEntries(achievementsView(p).map((a) => [a.id, a]));
  for (const id of IDS) {
    const a = open[WIN[id]];
    assert.equal(a.unlocked, false, id);
    assert.deepEqual(a.reward, { title: TITLE[id] }, id);
    assert.equal(a.rewardText, 'Titel „' + TITLE[id] + '“', id);
    assert.equal(a.icon, CONFIG.relics[id].icon, id);
    assert.equal(a.progressText, '0 / 1');
  }
  checkAchievements(p, NOW); // whatever this profile has reached already pays now
  p.relics.wins = { glass: 1, rush: 3 };
  const credits = p.credits;
  const pass = p.pass.xp;
  const got = checkAchievements(p, NOW).map((a) => a.id);
  assert.deepEqual(got, ['relicGlass', 'relicRush']);
  assert.equal(p.credits, credits, 'a title pays no credits');
  assert.equal(p.pass.xp, pass, 'and no pass XP');
  const done = Object.fromEntries(achievementsView(p).map((a) => [a.id, a]));
  assert.equal(done.relicGlass.unlocked, true);
  assert.deepEqual(done.relicGlass.reward, { title: TITLE.glass }, 'the title stays shown once unlocked');
  assert.equal(done.relicGlass.rewardText, 'Titel „Glasläufer“');
  assert.equal(done.relicSolo.unlocked, false);
  // the 2.0.4 rule is unchanged: an unlocked achievement shows no credit amount
  assert.equal(done.boss1.unlocked, true);
  assert.deepEqual(done.boss1.reward, {});
  assert.equal(done.boss1.rewardText, '');
  // the stat
  assert.equal(achievementValue(p, 'relicWins_rush'), 3);
  assert.equal(achievementValue(p, 'relicWins_solo'), 0);
  for (const relics of [undefined, null, 'x', { wins: 'x' }, { wins: { glass: 'x' } }, { wins: { glass: -2 } }]) {
    assert.equal(achievementValue({ relics }, 'relicWins_glass'), 0, JSON.stringify(relics));
  }
  assert.equal(achievementValue({ relics: { wins: { glass: 2.6 } } }, 'relicWins_glass'), 2);
  assert.equal(achievementValue({ relics: { wins: {} } }, 'relicWins_constructor'), 0, 'own entries only');
  assert.equal(achievementValue({ relics: { wins: { zz: 4 } } }, 'relicWins_zz'), 4, 'any id the stat names');
});

test('relics 2.2: every relic icon and the "no relic" icon exist (ui/icons.js – „mute“ comes with the UI part)', () => {
  for (const id of IDS) assert.ok(hasIcon(CONFIG.relics[id].icon), `${id}: icon "${CONFIG.relics[id].icon}" is missing in src/ui/icons.js`);
  assert.ok(hasIcon('close'));
});

// ---------------------------------------------------------------------------------------------
// view models: the RELIKT field, the picker, the results mark, the threat line

const ROW_KEYS = ['id', 'name', 'bad', 'good', 'icon', 'color', 'unlocked', 'selected', 'lockText', 'lockDesc', 'goal', 'won', 'rewardText', 'note'];

test('relics 2.2 (views): relicsModel – "no relic" first, then the five relics with their lock, goal and title', () => {
  const p = profileWith();
  const before = clone(p);
  const m = relicsModel(p);
  assert.deepEqual(p, before, 'views never mutate the profile');
  assert.deepEqual(Object.keys(m), ['selected', 'rows', 'info']);
  assert.equal(m.selected, null);
  assert.deepEqual(m.rows[0], { id: null, name: 'Kein Relikt', desc: 'Ein normaler Run ohne Sonderregeln.', icon: 'close', color: '#8a96b8', unlocked: true, selected: true });
  assert.deepEqual(m.rows.slice(1).map((r) => r.id), IDS);
  for (const r of m.rows.slice(1)) {
    const def = CONFIG.relics[r.id];
    assert.deepEqual(Object.keys(r), ROW_KEYS, r.id);
    assert.deepEqual([r.name, r.bad, r.good, r.icon, r.color], [def.name, def.bad, def.good, def.icon, def.color], r.id);
    assert.deepEqual([r.unlocked, r.selected, r.won], [false, false, false], r.id);
    assert.equal(r.lockText, 'Freischalten: Erfolg „' + ach(UNLOCK[r.id]).name + '“', r.id);
    assert.equal(r.lockDesc, ach(UNLOCK[r.id]).desc, r.id);
    assert.equal(r.goal, ach(WIN[r.id]).desc, r.id);
    assert.equal(r.rewardText, 'Titel „' + TITLE[r.id] + '“', r.id);
    // 2.2 C (measurement L, 09.12.2026): a relic without a RELIC_LIMITS entry keeps its runs home and says so
    const notes = [r.id === 'stormfront' ? 'Im Ion-Sturm ohne Wirkung' : '', OFF_BOARD.includes(r.id) ? 'Nicht in der globalen Rangliste' : ''];
    assert.equal(r.note, notes.filter(Boolean).join(' · '), r.id);
  }
  assert.deepEqual(OFF_BOARD, ['silence'], 'measurement L: only Stille stays off the global board (LONG_RUN)');
  assert.equal(m.rows.find((r) => r.id === 'silence').note, 'Nicht in der globalen Rangliste');
  assert.equal(m.rows[1].lockText, 'Freischalten: Erfolg „Overseer offline“');
  assert.equal(m.rows[1].lockDesc, 'Besiege den OVERSEER.');
  assert.deepEqual(m.info, [
    'Kein Credit-Bonus: Heat, Meisterschaft und Credits wie in jedem Run.',
    'Daily und Woche spielen immer ohne Relikt.',
  ]);
  // unlocked, chosen, won
  const q = profileWith(['glass', 'rush']);
  selectRelic(q, 'rush');
  q.relics.wins.glass = 1;
  checkAchievements(q, NOW);
  const v = relicsModel(q);
  const row = Object.fromEntries(v.rows.slice(1).map((r) => [r.id, r]));
  assert.equal(v.selected, 'rush');
  assert.equal(v.rows[0].selected, false);
  assert.deepEqual([row.rush.unlocked, row.rush.selected, row.rush.won], [true, true, false]);
  assert.deepEqual([row.glass.unlocked, row.glass.selected, row.glass.won], [true, false, true]);
  assert.deepEqual([row.solo.unlocked, row.solo.selected], [false, false]);
  // a choice that is not unlocked (another device's save) shows as none
  q.relics.selected = 'solo';
  assert.equal(relicsModel(q).selected, null);
  assert.equal(relicsModel(q).rows[0].selected, true);
  // never throws, also without a profile
  for (const bad of [null, undefined, 5, {}]) assert.equal(relicsModel(bad).rows.length, IDS.length + 1, String(bad));
});

test('relics 2.2 (views): menuModel.relic – hidden until the first unlock, then the worn relic or "Kein Relikt"; the Sturmfront note in zone 4', () => {
  assert.equal(menuModel(profileWith(), NOW).relic, null, 'no relic unlocked: no field');
  const p = profileWith(['glass', 'stormfront'], { zonesUnlocked: CONFIG.zones.length });
  assert.deepEqual(menuModel(p, NOW).relic, { id: null, name: 'Kein Relikt', icon: 'close', color: '#8a96b8', note: '' });
  selectRelic(p, 'glass');
  assert.deepEqual(menuModel(p, NOW).relic, { id: 'glass', name: 'Glasherz', icon: 'heal', color: '#ff5c8a', note: '' });
  selectRelic(p, 'stormfront');
  p.selected.zone = 0;
  assert.deepEqual(menuModel(p, NOW).relic, { id: 'stormfront', name: 'Sturmfront', icon: 'chain', color: '#fff27a', note: '' });
  p.selected.zone = STORM_ZONE;
  assert.equal(menuModel(p, NOW).relic.note, 'Im Ion-Sturm ohne Wirkung', 'worn in ION-STURM: no effect there');
  selectRelic(p, 'glass');
  assert.equal(menuModel(p, NOW).relic.note, '', 'Glasherz acts in ION-STURM too');
  // 2.2 C: Stille worn – the field says its runs stay off the global board, in every zone
  const s = profileWith(['silence'], { zonesUnlocked: CONFIG.zones.length });
  selectRelic(s, 'silence');
  for (const zone of [0, STORM_ZONE]) {
    s.selected.zone = zone;
    assert.equal(menuModel(s, NOW).relic.note, 'Nicht in der globalen Rangliste', `Stille in zone ${zone + 1}`);
  }
  // a stored choice that is not unlocked: the field says none
  p.relics.selected = 'rush';
  assert.equal(menuModel(p, NOW).relic.id, null);
});

test('relics 2.2 (views): relicMarkModel – the relic a run wore, null for none, an unknown id and the daily', () => {
  assert.deepEqual(relicMarkModel({ relic: 'glass' }), { id: 'glass', name: 'Glasherz', icon: 'heal', color: '#ff5c8a' });
  assert.deepEqual(relicMarkModel(summary({ relic: 'rush' })), { id: 'rush', name: 'Zeitdruck', icon: 'clock', color: '#4dffd2' });
  for (const s of [{}, { relic: 'zz' }, { relic: 'order' }, { relic: '__proto__' }, { relic: 7 }, { relic: 'glass', daily: true }, null, undefined, 'glass']) {
    assert.equal(relicMarkModel(s), null, JSON.stringify(s));
  }
});

test('relics 2.2 (views): nextThreat reads the zone boss time of a relic (world.rules.bossAt)', () => {
  const B = CONFIG.bosses;
  assert.ok(B.zoneAt - 200 > 60, 'without a relic the boss is more than a minute away at 3:20');
  const w = { time: 200, zoneIndex: 0, nextMiniBossAt: null, rules: { bossAt: 240 } };
  assert.deepEqual(nextThreat(w), { kind: 'zone', id: 'boss1', name: B.boss1.name, inSeconds: 40 });
  assert.equal(nextThreat({ ...w, rules: null }), null);
  assert.equal(nextThreat({ ...w, rules: { bossAt: 0 } }), null, '0 = the config time');
  assert.equal(nextThreat({ ...w, rules: { bossAt: 'x' } }), null, 'junk = the config time');
  assert.equal(nextThreat({ ...w, time: 241 }), null, 'the boss is there already');
  assert.equal(nextThreat({ ...w, bossKilled: true }), null);
  assert.deepEqual(nextThreat({ ...w, time: B.zoneAt - 50, rules: null }), { kind: 'zone', id: 'boss1', name: B.boss1.name, inSeconds: 50 }, 'a normal run as before');
});
