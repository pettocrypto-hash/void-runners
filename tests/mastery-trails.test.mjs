// Mastery part 2 (PLAN-2.1.md §3): trail styles. A runner unlocks styles with its mastery level (VEX Puls at 3 and
// Blitz at 7, NOVA Prisma and Glitch, KRAIT Flamme at 3), the player picks one in the mastery window, and the runner
// wears it over the trail of its skin. A look only: nothing in src/game/* knows about it, and the choice is kept in
// profile.mastery.trails – a save without it loads as before.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CONFIG } from '../src/config.js';
import { SKIN_TRAILS } from '../src/meta/cosmetics.js';
import { TRAIL_STYLES, masteryLadder, runnerTrails, selectTrail, selectedTrail, trailName, unlockedTrails } from '../src/meta/mastery.js';
import { defaultProfile, normalizeProfile } from '../src/meta/profile.js';
import { masteryModel } from '../src/meta/views.js';
import { normMastery, normTrailChoices } from '../src/ui/models.js';
import { masteryCardHtml, trailsHtml } from '../src/ui/screens/mastery.js';

const NOW = Date.UTC(2026, 11, 9, 12);
const XP = CONFIG.mastery.levels; // total XP for level 1 … 10

function profileWith(runners = {}) {
  const p = normalizeProfile(defaultProfile(NOW), { now: NOW });
  for (const id in runners) p.mastery.runners[id] = runners[id];
  return p;
}

test('trail styles: the table names real styles of real runners, in the order of their levels', () => {
  assert.deepEqual([...TRAIL_STYLES], [...SKIN_TRAILS], 'the styles are the skins’ trail looks');
  for (const id in CONFIG.mastery.trails) {
    assert.ok(CONFIG.characters[id], id + ' is a runner');
    for (const s of runnerTrails(id)) {
      assert.ok(SKIN_TRAILS.includes(s.style), `${id}: ${s.style}`);
      assert.ok(s.level >= 1 && s.level <= XP.length);
      assert.ok(trailName(s.style), 'every style has a name');
    }
  }
  assert.deepEqual(runnerTrails('vex'), [{ level: 3, style: 'pulse' }, { level: 7, style: 'bolt' }]);
  assert.deepEqual(runnerTrails('nova'), [{ level: 3, style: 'prism' }, { level: 7, style: 'glitch' }]);
  assert.deepEqual(runnerTrails('krait'), [{ level: 3, style: 'flame' }]);
  assert.deepEqual(runnerTrails('nobody'), []);
  assert.deepEqual(runnerTrails('__proto__'), []);
  assert.equal(trailName('nope'), '');
});

test('trail styles: unlocked with the level, picked, taken off – never one that is not reached', () => {
  const p = profileWith({ vex: XP[1] }); // level 2
  assert.deepEqual(unlockedTrails(p, 'vex'), []);
  assert.equal(selectTrail(p, 'vex', 'pulse'), false, 'level 2: not yet');
  assert.equal(selectedTrail(p, 'vex'), '');
  p.mastery.runners.vex = XP[2]; // level 3
  assert.deepEqual(unlockedTrails(p, 'vex'), ['pulse']);
  assert.equal(selectTrail(p, 'vex', 'bolt'), false, 'level 7’s style');
  assert.equal(selectTrail(p, 'vex', 'flame'), false, 'another runner’s style');
  assert.equal(selectTrail(p, 'vex', 'pulse'), true);
  assert.equal(selectedTrail(p, 'vex'), 'pulse');
  assert.equal(selectedTrail(p, 'nova'), '', 'each runner has its own choice');
  p.mastery.runners.vex = XP[6]; // level 7
  assert.deepEqual(unlockedTrails(p, 'vex'), ['pulse', 'bolt']);
  assert.equal(selectTrail(p, 'vex', 'bolt'), true);
  assert.equal(selectedTrail(p, 'vex'), 'bolt');
  assert.equal(selectTrail(p, 'vex', ''), true, 'none again');
  assert.equal(selectedTrail(p, 'vex'), '');
  // a stored style whose level is not reached (a table that changed, an edited save) is simply not worn
  p.mastery.trails = { nova: 'glitch' };
  assert.equal(selectedTrail(p, 'nova'), '');
  // broken input never throws
  for (const bad of [null, {}, { mastery: null }, { mastery: { runners: null, trails: 5 } }]) {
    assert.equal(selectedTrail(bad, 'vex'), '');
    assert.deepEqual(unlockedTrails(bad, 'vex'), []);
    assert.equal(selectTrail(bad, 'vex', 'pulse'), false);
  }
});

test('trail styles: the save keeps the choice, drops junk, and a save without it loads as before', () => {
  const p = profileWith({ vex: XP[2] });
  assert.equal(p.mastery.trails, undefined, 'a fresh profile has none – the block keeps its 2.1 shape');
  selectTrail(p, 'vex', 'pulse');
  const again = normalizeProfile(JSON.parse(JSON.stringify(p)), { now: NOW });
  assert.deepEqual(again.mastery.trails, { vex: 'pulse' });
  assert.equal(selectedTrail(again, 'vex'), 'pulse');
  const raw = JSON.parse(JSON.stringify(p));
  raw.mastery.trails = { vex: 'rainbow', nova: 5, nobody: 'pulse', krait: 'flame' };
  assert.deepEqual(normalizeProfile(raw, { now: NOW }).mastery.trails, { krait: 'flame' });
  delete raw.mastery.trails; // a 2.1.x save
  const old = normalizeProfile(raw, { now: NOW });
  assert.equal(old.mastery.trails, undefined);
  assert.equal(old.mastery.runners.vex, XP[2], 'the XP is untouched');
  // the list in profile.js is the same as the renderer’s
  const src = readFileSync(new URL('../src/meta/profile.js', import.meta.url), 'utf8');
  const m = /const MASTERY_TRAILS = \[([^\]]*)\]/.exec(src);
  assert.deepEqual(m[1].split(',').map((s) => s.trim().slice(1, -1)), [...SKIN_TRAILS]);
});

test('trail styles: the ladder names them, the window offers the unlocked ones and marks the worn one', () => {
  const steps = masteryLadder('runners', 'VEX', 'vex');
  assert.deepEqual(steps[2].rewards.filter((r) => r.kind === 'trail'), [{ kind: 'trail', id: 'pulse', text: 'Spur-Stil Puls' }]);
  assert.deepEqual(steps[6].rewards.filter((r) => r.kind === 'trail'), [{ kind: 'trail', id: 'bolt', text: 'Spur-Stil Blitz' }]);
  assert.equal(masteryLadder('runners', 'KRAIT', 'krait')[6].rewards.some((r) => r.kind === 'trail'), false, 'KRAIT’s level 7 has none');
  assert.equal(masteryLadder('weapons', 'PLASMA', 'plasma').some((s) => s.rewards.some((r) => r.kind === 'trail')), false);
  assert.equal(masteryLadder('runners', 'VEX').some((s) => s.rewards.some((r) => r.kind === 'trail')), false, 'without an id: as before');

  const p = profileWith({ vex: XP[6], nova: XP[0] });
  selectTrail(p, 'vex', 'bolt');
  const view = masteryModel(p);
  const vex = view.runners.find((e) => e.id === 'vex');
  assert.deepEqual(vex.trails, [
    { id: 'pulse', name: 'Puls', on: false },
    { id: 'bolt', name: 'Blitz', on: true },
  ]);
  assert.deepEqual(view.runners.find((e) => e.id === 'nova').trails, [], 'level 1: no row yet');
  assert.ok(view.weapons.every((e) => e.trails.length === 0));

  const data = normMastery(view);
  const card = data.runners.find((e) => e.id === 'vex');
  assert.deepEqual(card.trails.map((s) => [s.id, s.on]), [['pulse', false], ['bolt', true]]);
  assert.ok(card.ladder[2].rewards.some((r) => r.kind === 'trail'), 'the ladder keeps the kind');
  const html = masteryCardHtml(card);
  assert.match(html, /data-act="trail" data-runner="vex" data-style="pulse" aria-pressed="false"/);
  assert.match(html, /class="vr-ma-trail is-on" data-act="trail" data-runner="vex" data-style="bolt" aria-pressed="true"/);
  assert.equal(trailsHtml(data.runners.find((e) => e.id === 'nova')), '', 'no style, no row');
  assert.equal(trailsHtml(null), '');
});

test('trail styles: the normalizer takes known styles only, one of them worn at most, and escapes names', () => {
  assert.deepEqual(normTrailChoices([{ id: 'pulse', name: 'Puls', on: true }, { id: 'bolt', name: 'Blitz', on: true }, { id: 'pulse', name: 'x' }, { id: 'evil', name: 'x' }, { id: 'flame' }, null, 7]), [
    { id: 'pulse', name: 'Puls', on: true },
    { id: 'bolt', name: 'Blitz', on: false },
  ]);
  assert.deepEqual(normTrailChoices('nope'), []);
  const html = trailsHtml({ id: 'vex"><b>', state: 'active', trails: [{ id: 'pulse', name: '<i>P</i>', on: false }] });
  assert.ok(!html.includes('<i>P</i>') && !html.includes('"><b>'), 'escaped');
});

test('trail styles: main.js wears the style over the skin – and over the runner’s own colours without a skin', () => {
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  const at = main.indexOf('\nfunction skinNow(');
  const body = main.slice(at, main.indexOf('\n}\n', at) + 2);
  const make = (skin, style, selected = { character: 'vex' }) =>
    new Function('profile', 'metaCall', 'isObj', 'CONFIG', body + '\nreturn skinNow();')(
      { selected },
      (mod, name) => (mod === 'cosmetics' ? skin : mod === 'mastery' && name === 'selectedTrail' ? style : undefined),
      (v) => v !== null && typeof v === 'object',
      CONFIG,
    );
  assert.equal(make(null, ''), null, 'no skin, no style: the runner as it is');
  assert.deepEqual(make(null, 'pulse'), { color: CONFIG.characters.vex.color, trail: CONFIG.characters.vex.color, effect: { trail: 'pulse', aura: '', sparks: '' } });
  assert.deepEqual(make({ color: '#112233', trail: '#445566', effect: null }, ''), { color: '#112233', trail: '#445566', effect: null }, 'a skin alone: unchanged');
  assert.deepEqual(make({ color: '#112233', trail: '#445566', effect: null }, 'bolt').effect, { aura: '', sparks: '', trail: 'bolt' });
  // the skin keeps its aura, sparks and signature – only the trail's look changes
  assert.deepEqual(make({ color: '#112233', trail: '#445566', effect: { trail: 'flame', aura: '#ff0000', sparks: '#00ff00', signature: 'ghost' } }, 'bolt').effect, {
    trail: 'bolt',
    aura: '#ff0000',
    sparks: '#00ff00',
    signature: 'ghost',
  });
  assert.equal(make(null, 'pulse', { character: 'nobody' }), null, 'an unknown runner: nothing');
  // wired: the window reports a pick, main.js stores it and shows the window again
  assert.ok(main.includes("onTrail: pickTrail"));
  assert.ok(main.includes("metaCall('mastery', 'selectTrail', profile, runnerId, style)"));
  // the simulation knows nothing about it
  for (const f of ['world.js', 'player.js', 'stats.js']) assert.ok(!readFileSync(new URL('../src/game/' + f, import.meta.url), 'utf8').includes('mastery'), f);
});
