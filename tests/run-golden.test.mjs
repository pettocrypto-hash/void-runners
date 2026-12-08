// 2.2 relics (PLAN-2.2.md §2): a relic changes a run only through world.rules – a run without one must play exactly
// as in 2.1.4. Four normal runs recorded with the 2.1.4 game (tools/make-run-golden.mjs: one per zone at its heat
// cap, portrait and landscape, a mid-level shop with a worn bonus skin – meta.mul, meta.plus, the cooldown factor –
// Phönix and rerolls, locked abilities) are replayed here: the same options (the recorded meta object, never
// recomputed) and the same inputs must give the same run summary, field by field, with no `relic` in it.
// The daily has its own replay (tests/balance-2.1.test.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CONFIG } from '../src/config.js';
import * as G from '../src/game/index.js';

const GOLDEN = JSON.parse(readFileSync(new URL('./fixtures/run-golden-2.1.4.json', import.meta.url), 'utf8'));
const zoneName = (z) => CONFIG.zones[z].name;

function replay(run) {
  const w = G.createWorld(JSON.parse(JSON.stringify(run.opts)));
  const noRules = !w.rules; // 2.2: null without a relic (2.1.4 had no such field)
  const input = { mx: 0, my: 0, ab: 0 };
  let tick = 0; // decision ticks: one entry of run.moves per run.every frames
  let frame = 0;
  let choice = 0;
  let portal = 0;
  let guard = 0;
  const abAt = new Map(run.abilities);
  while (w.time < run.cap) {
    if (w.state === 'levelup') {
      assert.ok(++guard < 500 && choice < run.choices.length, `${run.opts.seed}: more level-ups than recorded`);
      G.applyChoice(w, run.choices[choice++]);
      continue;
    }
    if (w.state === 'portal') {
      assert.ok(++guard < 500 && portal < run.portals.length, `${run.opts.seed}: more portal decisions than recorded`);
      G.chooseExtraction(w, run.portals[portal++]);
      continue;
    }
    guard = 0;
    if (w.state !== 'playing') break;
    if (frame % run.every === 0) {
      const m = run.moves[tick++];
      assert.ok(m, `${run.opts.seed}: the run lasts longer than recorded`);
      input.mx = m[0] / run.scale;
      input.my = m[1] / run.scale;
    }
    input.ab = abAt.get(frame) || 0;
    frame++;
    G.stepWorld(w, run.dt, input);
    w.events.clear();
  }
  return { summary: G.getRunSummary(w), frames: frame, choices: choice, portals: portal, noRules };
}

test('2.2: a run without a relic plays exactly as in 2.1.4 – same options and inputs, same summary in every zone', () => {
  assert.equal(GOLDEN.from, '2.1.4');
  assert.deepEqual(GOLDEN.runs.map((r) => r.opts.zoneIndex), [0, 1, 2, 3], 'one recorded run per zone');
  for (const run of GOLDEN.runs) {
    const name = `run ${run.opts.seed} in ${zoneName(run.opts.zoneIndex)}`;
    assert.equal(run.opts.daily, false, `${name}: a normal run`);
    assert.equal('relic' in run.opts, false, `${name}: recorded without a relic`);
    const r = replay(run);
    assert.ok(r.noRules, `${name}: no rules without a relic`);
    assert.equal(r.frames, run.frames, `${name}: frames played`);
    assert.equal(r.choices, run.choices.length, `${name}: level-ups`);
    assert.equal(r.portals, run.portals.length, `${name}: portal decisions`);
    const got = JSON.parse(JSON.stringify(r.summary));
    assert.equal('relic' in got, false, `${name}: the summary names no relic`);
    assert.deepEqual(got, run.summary, `${name}: the run summary differs from 2.1.4`);
  }
});

test('2.2: the recorded runs meet what the relics change – stats with every meta factor, portals, bosses, storm, abilities, cards', () => {
  const runs = GOLDEN.runs;
  // every run at its zone's heat cap, from the shop (meta), with the skin factors of 2.1 / mastery part 2
  for (const r of runs) assert.equal(r.summary.heat, CONFIG.zones[r.opts.zoneIndex].heatMax, `${r.opts.seed}: heat at the cap`);
  assert.ok(runs.every((r) => r.opts.meta && r.opts.meta.pct && r.opts.meta.revives === 1 && r.opts.meta.rerolls >= 1), 'a mid-level shop with Phönix and rerolls');
  assert.ok(runs.some((r) => r.opts.meta.mul && r.opts.meta.mul.damage > 1 && r.opts.meta.mul.maxHp > 1), 'meta.mul on damage and max HP');
  assert.ok(runs.some((r) => r.opts.meta.mul && r.opts.meta.mul.cooldown < 1), 'meta.mul on the cooldown (after the clamp)');
  assert.ok(runs.some((r) => r.opts.meta.plus && r.opts.meta.plus.crit > 0), 'meta.plus (crit)');
  assert.ok(runs.some((r) => r.opts.landscape === true) && runs.some((r) => r.opts.landscape === false), 'both orientations');
  assert.ok(runs.some((r) => r.opts.lockedAbilities.length > 0) && runs.some((r) => r.opts.lockedAbilities.length === 0), 'locked and unlocked abilities');
  assert.ok(runs.every((r) => r.abilities.length > 0), 'every run uses special abilities');
  // the schedule the relics move: mini-bosses, the zone boss, portals, the golden portal after the boss
  assert.ok(runs.every((r) => r.summary.miniBossKills >= 2 && r.reachedZoneBoss), 'every run fights two mini-bosses and the zone boss');
  assert.ok(runs.filter((r) => r.bossKilled).length >= 3, 'at least three runs beat the zone boss');
  assert.ok(runs.filter((r) => r.summary.outcome === 'extracted' && r.summary.zoneCleared).length >= 2, 'extractions through the golden portal');
  assert.ok(runs.every((r) => r.summary.portalsOpened >= 4), 'normal portals open');
  assert.ok(runs.some((r) => r.summary.outcome === 'dead'), 'a death (the retention share)');
  assert.ok(runs.some((r) => r.summary.revivesUsed > 0), 'a Phönix revive');
  // cards: level-ups, chests, more than one weapon (weapon slots), and ION-STURM's lightning in zone 4
  assert.ok(runs.every((r) => r.choices.length >= 30 && r.summary.chestsOpened >= 1), 'level-ups and chest offers');
  assert.ok(runs.every((r) => r.summary.weapons.length >= 2), 'new weapons from cards');
  assert.ok(runs.some((r) => r.summary.weapons.some((w) => w.level === 5)), 'a weapon at its top level');
});
