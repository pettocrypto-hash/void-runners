// Real run snapshots of the RELEASED 2.2.0 for tests/abyss-snapshot-2.3.test.mjs:
//
//   node tools/make-snapshot-fixtures-2.2.mjs <tree with src/ of 2.2.0>   → tests/fixtures/snapshots-2.2.0.json
//
// The sibling of tools/make-save-fixtures-2.0.4.mjs (saves) for the kept run (game/snapshot.js): 2.3 rebuilt the abyss
// (PLAN-2.3.md B, C, D – a wage, loads, pacts) and must not touch any other run. Every snapshot here is written by the
// 2.2.0 simulation itself – its createWorld, its stepWorld, its snapshotWorld – a few seconds into a run:
//   zone           a normal zone run (shop bonuses, heat 2)
//   relic-glass    a relic run: Glasherz (the same id as a pact of 2.3)
//   relic-silence  a relic run: Stille (locked special abilities, the pact's twin)
//   relic-rush     a relic run: Zeitdruck (its own boss and portal schedule)
//   weekly         a weekly run with two mutators and a pay below 1
//   abyss          an abyss run of 2.2.0: the OLD abyss block (cap, capHit – no wage, pacts, offer, packDue, crackT),
//                  coins banked
// For every run but the abyss the 2.2.0 code then plays on (tests/snapshot-drive.mjs runScript: a fixed script, no bot)
// and its fingerprint afterwards is stored: today's code must restore the snapshot and reach the same one. The abyss
// snapshot has none – 2.3 drops an unfinished 2.2 abyss run (lead's decision: fail closed).
// `rules`: what 2.2.0 built as world.rules for every relic and every week of its plan (rulesEqual compares every key).
//
// The tree lives outside the repo (never the working copy): for example
//   git archive cf667d2 src package.json | tar -x -C <dir>       (cf667d2: the 2.2.0 release; package.json makes the
//                                                                 .js files ES modules there)
// The generator checks itself: the extracted source is 2.2.0, and 2.2.0 restores each of its snapshots and plays on
// to the stored fingerprint. Not shipped (tools/ is outside the service worker).
import { pathToFileURL, fileURLToPath } from 'node:url';
import { join, resolve } from 'node:path';
import { writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { botAct, fingerprintHash, runScript } from '../tests/snapshot-drive.mjs';

const VERSION = '2.2.0';
const [treeArg] = process.argv.slice(2);
if (!treeArg) {
  console.error('usage: node tools/make-snapshot-fixtures-2.2.mjs <tree with src/ of 2.2.0>');
  process.exit(1);
}
const tree = resolve(treeArg);
const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
assert.notEqual(tree, root, 'the 2.2.0 tree, not this working copy');
const G = await import(pathToFileURL(join(tree, 'src/game/index.js')).href);
const { CONFIG } = await import(pathToFileURL(join(tree, 'src/config.js')).href);
assert.equal(CONFIG.version, VERSION, 'the tree is 2.2.0');

const VIEW = { w: 400, h: 760 };
const LEAD = 300; // actions before the snapshot (5 s)
const STEPS = 600; // actions after it, by 2.2.0 here and by today's code in the test (10 s)
const META = {
  add: { armor: 2, regen: 0.4 },
  pct: { maxHp: 0.3, damage: 0.2, cooldown: -0.1, luck: 0.3 },
  rerolls: 2,
  revives: 1,
  retention: 0.1,
  weapons: ['railgun', 'mines'],
  abilities: { nova: 2, dash: 3, storm: 2 },
};

const SCENARIOS = [
  { name: 'zone', kind: 'zone', opts: { seed: 'fx22-zone', runId: 'fx22-zone', characterId: 'nova', zoneIndex: 1, heat: 2, meta: META } },
  { name: 'relic-glass', kind: 'relic', opts: { seed: 'fx22-glass', runId: 'fx22-glass', characterId: 'krait', zoneIndex: 2, relic: 'glass', meta: META } },
  { name: 'relic-silence', kind: 'relic', opts: { seed: 'fx22-silence', runId: 'fx22-silence', characterId: 'vex', zoneIndex: 1, relic: 'silence', meta: META } },
  { name: 'relic-rush', kind: 'relic', opts: { seed: 'fx22-rush', runId: 'fx22-rush', characterId: 'vex', zoneIndex: 0, relic: 'rush' } },
  {
    name: 'weekly',
    kind: 'weekly',
    opts: { seed: 'weekly-2027-01-25', runId: 'fx22-weekly', characterId: 'nova', zoneIndex: 1, weekly: { week: '2027-01-25', mutators: ['elite', 'glasscannon'], pay: 0.6666666666666666 } },
  },
  { name: 'abyss', kind: 'abyss', opts: { seed: 'fx22-abyss', runId: 'fx22-abyss', characterId: 'vex', abyss: true, meta: META } },
];

const plain = (v) => JSON.parse(JSON.stringify(v));
const at = (w) => ({ state: w.state, tick: w.tick, time: w.time, kills: w.kills, level: w.level, credits: w.credits });

function make(sc) {
  const w = G.createWorld({ view: VIEW, ...plain(sc.opts) });
  if (sc.kind === 'abyss') {
    // the 2.2.0 bot, until the old abyss has banked coins (its block then holds what 2.3 no longer knows)
    w.bot = { extractAt: 0, extractFinal: false };
    const inp = { mx: 0, my: 0 };
    for (let i = 0; i < 7200 && !(i >= LEAD && w.credits > 0 && w.state === 'playing'); i++) assert.notEqual(botAct(G, w, inp), null, 'the abyss run goes on');
    assert.ok(w.abyss && w.credits > 0 && w.state === 'playing', 'an abyss run with coins banked');
    assert.deepEqual(Object.keys(w.abyss), ['depth', 'clock', 'gate', 'bosses', 'minis', 'cap', 'capHit', 'stormOn', 'f', 'dev'], 'the 2.2.0 abyss block');
    const snap = plain(G.snapshotWorld(w));
    assert.ok(G.restoreWorld(plain(snap)) !== null, '2.2.0 restores its own abyss snapshot');
    return { name: sc.name, kind: sc.kind, opts: sc.opts, at: at(w), snap, after: null };
  }
  assert.equal(runScript(G, w, LEAD, 0), LEAD, `${sc.name}: the lead`);
  const snap = plain(G.snapshotWorld(w));
  const here = at(w);
  // the uninterrupted 2.2.0 run …
  assert.equal(runScript(G, w, STEPS, LEAD), STEPS, `${sc.name}: plays on`);
  const after = { ...at(w), hash: fingerprintHash(G, w) };
  // … and 2.2.0 continuing its own snapshot: the same run (the fixture is sound)
  const back = G.restoreWorld(plain(snap));
  assert.ok(back !== null, `${sc.name}: 2.2.0 restores its own snapshot`);
  assert.equal(runScript(G, back, STEPS, LEAD), STEPS);
  assert.equal(fingerprintHash(G, back), after.hash, `${sc.name}: 2.2.0 continues its snapshot as the unsaved run`);
  return { name: sc.name, kind: sc.kind, opts: sc.opts, at: here, snap, after };
}

const rules = {};
for (const id of CONFIG.relics.order) rules[id] = G.buildRules(id, {});
for (const row of CONFIG.weekly.rotations) {
  const r = G.buildWeekRules(row.mutators);
  assert.ok(r !== null, `the plan row ${JSON.stringify(row.mutators)}`);
  rules[r.id] = r;
}

const out = {
  about:
    'Run snapshots written by the released 2.2.0 (its own createWorld, stepWorld and snapshotWorld), a few seconds into a run – a normal zone run, relic runs, a weekly run and an abyss run. For every run but the abyss: the fingerprint (tests/snapshot-drive.mjs) after `steps` more actions of the fixed script, played by 2.2.0. `rules`: world.rules as 2.2.0 built them, for every relic and every week of its plan. Read by tests/abyss-snapshot-2.3.test.mjs.',
  version: VERSION,
  madeWith: 'tools/make-snapshot-fixtures-2.2.mjs',
  lead: LEAD,
  steps: STEPS,
  rules,
  snapshots: SCENARIOS.map(make),
};
for (const s of out.snapshots) assert.equal(s.snap.game, VERSION, `${s.name}: written as 2.2.0`);

// one snapshot per line: a diff of the file shows which run changed
const lines = out.snapshots.map((s) => JSON.stringify(s));
const head = JSON.stringify({ about: out.about, version: out.version, madeWith: out.madeWith, lead: out.lead, steps: out.steps, rules: out.rules }, null, 1);
const text = `${head.slice(0, head.lastIndexOf('}'))}, "snapshots": [\n${lines.join(',\n')}\n]}\n`;
assert.deepEqual(JSON.parse(text), out, 'the file reads back as built');
const file = join(root, 'tests', 'fixtures', 'snapshots-2.2.0.json');
writeFileSync(file, text);
for (const s of out.snapshots) console.log(`${s.name.padEnd(14)} ${s.at.state} at ${s.at.time.toFixed(2)} s, ${(JSON.stringify(s.snap).length / 1024).toFixed(1)} KB${s.after ? ` → ${s.after.state} at ${s.after.time.toFixed(2)} s, ${s.after.kills} kills, level ${s.after.level}, ${s.after.hash}` : ''}`);
console.log(`wrote ${file} (${(text.length / 1024).toFixed(1)} KB)`);
