// 2.1 mastery display (M1, PLAN-2.1.md §3): the display helpers of meta/mastery.js, the view models of
// meta/views.js (masteryModel, the menu card's badge, masteryRunModel for the results row), their normalisers
// (ui/models.js), the pure HTML builders of the new window (ui/screens/mastery.js), of the results row and of the
// runner card's badge, the screens in the fake DOM, the wiring in main.js (read as source: Node cannot load it)
// and the CSS rules (battery idle, reduced motion). Cosmetic only: no reward beyond what this build gives.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
// the language before the fake window exists: German outside a browser
import { CONFIG } from '../src/config.js';
import * as M from '../src/meta/mastery.js';
import * as V from '../src/meta/views.js';
import { defaultProfile, normalizeProfile } from '../src/meta/profile.js';
import { computeMetaBonuses } from '../src/meta/shop.js';
import { normMastery, normMasteryBadge, normMasteryRun, normChar } from '../src/ui/models.js';
import { masteryCardHtml, masteryGoalsHtml, masteryListHtml, ladderHtml } from '../src/ui/screens/mastery.js';
import { masteryRowHtml } from '../src/ui/screens/results.js';
import { masteryBadgeHtml } from '../src/ui/screens/menu.js';
import { parseCss } from './css-cascade.mjs';
import { createDocument, fakeEvent, installDom } from './fake-dom.mjs';

const NOW = Date.UTC(2026, 11, 9, 12);
const src = (rel) => readFileSync(new URL('../' + rel, import.meta.url), 'utf8');
const fresh = () => normalizeProfile(defaultProfile(NOW), { now: NOW });
const RUNNERS = Object.keys(CONFIG.characters);
const WEAPONS = Object.keys(CONFIG.weapons).filter((id) => CONFIG.weapons[id] && typeof CONFIG.weapons[id] === 'object');
const LEVELS = CONFIG.mastery.levels;

/** A profile with this much XP per runner / weapon (missing ones 0). */
function withXp(runners = {}, weapons = {}, extra = {}) {
  const p = fresh();
  Object.assign(p, extra);
  p.mastery = { runners: { ...Object.fromEntries(RUNNERS.map((id) => [id, 0])), ...runners }, weapons: { ...Object.fromEntries(WEAPONS.map((id) => [id, 0])), ...weapons } };
  return p;
}
const allAt = (xp) => withXp(Object.fromEntries(RUNNERS.map((id) => [id, xp])), Object.fromEntries(WEAPONS.map((id) => [id, xp])), { characters: [...RUNNERS], weapons: [...WEAPONS] });

/** A run summary like tests/mastery.test.mjs: 5:00, 1000 kills, extracted, two mini-bosses, the zone boss = 150 XP. */
const summary = (over = {}) => ({
  outcome: 'extracted', time: 300, kills: 1000, level: 20, credits: 500, creditsKept: 500, retention: 1, heat: 0, zoneIndex: 0,
  characterId: 'vex', seed: 'm', daily: false, passives: {}, evolutions: [], enemyKills: {}, miniBossKills: 2, bossKilled: true,
  zoneCleared: true, runId: 'mv-1',
  weapons: [{ id: 'plasma', level: 5, evolved: true }, { id: 'drones', level: 3, evolved: false }],
  ...over,
});

// --- the helpers ---------------------------------------------------------------------------------------------

const RANK = ['', 'Rekrut', 'Rekrut', 'Rekrut', 'Pilot', 'Pilot', 'Veteran', 'Veteran', 'Veteran', 'Elite', 'Legende'];
const WRANK = ['', '', '', '', '', 'Profi', 'Profi', 'Profi', 'Profi', 'Profi', 'Meister'];
const FRAME = ['', '', 'bronze', 'bronze', 'bronze', 'silver', 'silver', 'silver', 'gold', 'gold', 'master'];
const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];

test('mastery helpers: rank, weapon rank, frame, roman numeral, level label and title for every level 0–10', () => {
  for (let l = 0; l <= 10; l++) {
    assert.equal(M.romanNumeral(l), ROMAN[l], `roman ${l}`);
    assert.equal(M.runnerRank(l), RANK[l], `rank ${l}`);
    assert.equal(M.weaponRank(l), WRANK[l], `weapon rank ${l}`);
    assert.equal(M.masteryFrame(l), FRAME[l], `frame ${l}`);
    assert.equal(M.masteryLevelLabel(l), l ? `MEISTER ${ROMAN[l]}` : '', `label ${l}`);
    assert.equal(M.masteryTitle('VEX', M.runnerRank(l)), l ? `VEX-${RANK[l]}` : '', `title ${l}`);
    assert.equal(M.masteryTitle('Plasma-Bolzen', M.weaponRank(l)), l >= 5 ? `Plasma-Bolzen-${WRANK[l]}` : '', `weapon title ${l}`);
  }
  assert.equal(M.romanNumeral(14), 'XIV', 'a longer table keeps counting');
  assert.equal(M.romanNumeral(49), 'XLIX');
  // above the table: the highest reached step
  assert.equal(M.runnerRank(15), 'Legende');
  assert.equal(M.masteryFrame(99), 'master');
});

test('mastery helpers: junk counts as level 0 (or the level below a fraction), never throws', () => {
  for (const bad of [NaN, -1, -0.5, '4', null, undefined, {}, [], Infinity, -Infinity, true]) {
    assert.equal(M.runnerRank(bad), '', String(bad));
    assert.equal(M.weaponRank(bad), '', String(bad));
    assert.equal(M.masteryFrame(bad), '', String(bad));
    assert.equal(M.masteryLevelLabel(bad), '', String(bad));
    assert.equal(M.romanNumeral(bad), '', String(bad));
  }
  assert.equal(M.romanNumeral(4.5), '', 'only whole numbers');
  assert.equal(M.romanNumeral(4000), '');
  assert.equal(M.runnerRank(4.9), 'Pilot', 'a fraction is the level below');
  assert.equal(M.masteryLevelLabel(4.9), 'MEISTER IV');
  for (const [name, rank] of [['', 'Pilot'], ['VEX', ''], [null, 'Pilot'], ['VEX', 7], ['  ', 'Pilot'], [{}, []]]) {
    assert.equal(M.masteryTitle(name, rank), '', JSON.stringify([name, rank]));
  }
});

test('mastery helpers: a broken table in CONFIG shows less, never something wrong', () => {
  const keep = { ranks: CONFIG.mastery.ranks, frames: CONFIG.mastery.frames, weaponRanks: CONFIG.mastery.weaponRanks, overall: CONFIG.mastery.overall };
  try {
    CONFIG.mastery.ranks = { 0: 'Null', a: 'Buchstabe', 2.5: 'Halb', 3: '', 4: 7, 5: 'Fünf' };
    CONFIG.mastery.frames = { 2: 'rainbow', 3: 'gold', 4: null };
    CONFIG.mastery.weaponRanks = 'kaputt';
    CONFIG.mastery.overall = [null, { id: 'x', kind: 'nope', level: 5, title: 'X' }, { id: 'y', kind: 'runners', level: 0, title: 'Y' }, { id: 'z', kind: 'runners', level: 2, title: '' }, { id: 'ok', kind: 'runners', level: 1, title: 'OK' }];
    assert.equal(M.runnerRank(4), '');
    assert.equal(M.runnerRank(6), 'Fünf');
    assert.equal(M.masteryFrame(2), '');
    assert.equal(M.masteryFrame(9), 'gold');
    assert.equal(M.weaponRank(10), '');
    const ladder = M.masteryLadder('runners', 'VEX');
    assert.deepEqual(ladder.find((s) => s.level === 5).rewards.map((r) => r.text), ['Titel „VEX-Fünf“']);
    assert.deepEqual(ladder.find((s) => s.level === 3).rewards.map((r) => r.id), ['gold']);
    assert.deepEqual(M.masteryGoals(fresh()).map((g) => g.id), ['ok']);
  } finally {
    Object.assign(CONFIG.mastery, keep);
  }
});

// --- honest ladder ---------------------------------------------------------------------------------------------

test('mastery ladder: every level a step, rewards only where this build gives one (badge, titles, frames)', () => {
  const runner = M.masteryLadder('runners', 'VEX');
  assert.equal(runner.length, LEVELS.length);
  assert.deepEqual(runner.map((s) => s.level), LEVELS.map((_, i) => i + 1));
  assert.deepEqual(runner.map((s) => s.xp), LEVELS);
  const withRw = (l) => l.filter((s) => s.rewards.length).map((s) => s.level);
  assert.deepEqual(withRw(runner), [1, 2, 4, 5, 6, 8, 9, 10]);
  assert.deepEqual(runner[2].rewards, [], 'level 3: a plain step (no trail style in this build)');
  assert.deepEqual(runner[6].rewards, [], 'level 7: a plain step');
  assert.deepEqual(
    runner.map((s) => s.rewards.map((r) => r.text)),
    [
      ['Abzeichen MEISTER I', 'Titel „VEX-Rekrut“'],
      ['Kartenrahmen Bronze'],
      [],
      ['Titel „VEX-Pilot“'],
      ['Kartenrahmen Silber'],
      ['Titel „VEX-Veteran“'],
      [],
      ['Kartenrahmen Gold'],
      ['Titel „VEX-Elite“'],
      ['Titel „VEX-Legende“', 'Animierter Meister-Rahmen'],
    ],
  );
  const weapon = M.masteryLadder('weapons', 'Railgun');
  assert.equal(weapon.length, LEVELS.length);
  assert.deepEqual(withRw(weapon), [5, 10]);
  assert.deepEqual(weapon.flatMap((s) => s.rewards.map((r) => r.text)), ['Titel „Railgun-Profi“', 'Titel „Railgun-Meister“']);
  assert.deepEqual(M.masteryLadder('skins', 'x'), []);
  assert.deepEqual(M.masteryLadder(null, 'x'), []);
});

test('mastery ladder: the window names only allowed rewards – nothing "coming soon" (part 2: the trail styles and master skins are built)', () => {
  const allowed = new Set(['Kartenrahmen Bronze', 'Kartenrahmen Silber', 'Kartenrahmen Gold', 'Animierter Meister-Rahmen', 'Abzeichen MEISTER I']);
  for (const name of ['Puls', 'Flamme', 'Glitch', 'Blitz', 'Prisma']) allowed.add('Spur-Stil ' + name);
  for (const name of ['Plasmakern', 'Sternenfeuer', 'Giftzahn']) allowed.add('Meister-Skin „' + name + '“');
  const view = V.masteryModel(allAt(CONFIG.mastery.levels.at(-1)));
  for (const e of [...view.runners, ...view.weapons]) {
    for (const rank of Object.values(e.kind === 'runner' ? CONFIG.mastery.ranks : CONFIG.mastery.weaponRanks)) allowed.add(`Titel „${e.name}-${rank}“`);
    for (const s of e.ladder) {
      for (const r of s.rewards) {
        assert.ok(allowed.has(r.text), `${e.id} level ${s.level}: ${r.text}`);
        assert.doesNotMatch(r.text, /aura|funken|kommt|bald/i);
        assert.ok(['badge', 'title', 'frame', 'trail', 'skin'].includes(r.kind));
      }
    }
  }
  for (const g of view.goals) assert.ok(['Staffelführer', 'Waffenmeister', 'Großmeister'].includes(g.title), g.title);
  // the screen and the menu say nothing about rewards beyond these either
  for (const f of ['src/ui/screens/mastery.js', 'src/meta/mastery.js']) assert.doesNotMatch(src(f), /t\('[^']*(kommt bald)/, f);
});

// --- overall goals ---------------------------------------------------------------------------------------------

test('mastery goals: progress over all runners / all weapons / both, done only when everything has the level', () => {
  const at = (p) => Object.fromEntries(M.masteryGoals(p).map((g) => [g.id, [g.have, g.total, g.done]]));
  assert.deepEqual(at(fresh()), { runners5: [0, 3, false], weapons5: [0, 6, false], all10: [0, 9, false] });
  assert.deepEqual(at(withXp({ vex: 3000, nova: 2999 }, { plasma: 18000 })), { runners5: [1, 3, false], weapons5: [1, 6, false], all10: [1, 9, false] });
  assert.deepEqual(at(withXp({ vex: 3000, nova: 3000, krait: 3000 })), { runners5: [3, 3, true], weapons5: [0, 6, false], all10: [0, 9, false] });
  assert.deepEqual(at(allAt(18000)), { runners5: [3, 3, true], weapons5: [6, 6, true], all10: [9, 9, true] });
  const g = M.masteryGoals(withXp({ vex: 3000, nova: 3000 }))[0];
  assert.equal(g.text, '2 / 3 Runner auf Stufe 5');
  assert.equal(g.desc, 'Alle Runner auf Stufe 5');
  assert.equal(g.title, 'Staffelführer');
  assert.ok(Math.abs(g.pct - 2 / 3) < 1e-9);
  assert.equal(M.masteryGoals(fresh())[2].text, '0 / 9 Runner und Waffen auf Stufe 10');
  for (const bad of [null, undefined, 'x', 5, [], { mastery: 'x' }]) assert.equal(M.masteryGoals(bad).length, 3, String(bad));
});

// --- masteryModel ----------------------------------------------------------------------------------------------

test('masteryModel: a fresh profile – every runner and weapon at 0, VEX owned and empty, the others locked', () => {
  const v = V.masteryModel(fresh());
  assert.deepEqual(v.runners.map((e) => e.id), RUNNERS);
  assert.deepEqual(v.weapons.map((e) => e.id), WEAPONS);
  assert.equal(v.goals.length, 3);
  for (const e of [...v.runners, ...v.weapons]) {
    assert.equal(e.level, 0, e.id);
    assert.equal(e.levelText, '');
    assert.equal(e.title, '');
    assert.equal(e.frame, '');
    assert.equal(e.xpText, '0 / 100 XP');
    assert.equal(e.pct, 0);
    assert.ok(e.note, `${e.id}: one honest line`);
    assert.equal(e.ladder.length, 10);
    assert.ok(e.ladder.every((s) => !s.reached));
  }
  const by = (id) => [...v.runners, ...v.weapons].find((e) => e.id === id);
  assert.deepEqual([by('vex').state, by('vex').owned, by('vex').kind, by('vex').icon], ['empty', true, 'runner', 'ship']);
  assert.equal(by('vex').note, 'Noch keine XP – spiele einen Run mit VEX.');
  assert.deepEqual([by('nova').state, by('nova').owned], ['locked', false]);
  assert.equal(by('nova').note, 'Noch nicht freigeschaltet – NOVA gibt es im Shop.');
  assert.deepEqual([by('plasma').state, by('plasma').owned, by('plasma').icon, by('plasma').color], ['empty', true, CONFIG.weapons.plasma.icon, CONFIG.weapons.plasma.color]);
  assert.deepEqual([by('railgun').state, by('railgun').owned], ['locked', false], 'an arsenal weapon not bought');
  assert.equal(by('vex').color, CONFIG.characters.vex.color);
});

test('masteryModel: a mid profile – level, label, rank, title, frame, XP text, bar and the reached steps', () => {
  const p = withXp({ vex: 1250, krait: 500 }, { plasma: 3200, railgun: 40 }, { characters: ['vex', 'nova'], weapons: ['railgun'] });
  const v = V.masteryModel(p);
  const vex = v.runners[0];
  assert.deepEqual(
    [vex.state, vex.level, vex.levelText, vex.rank, vex.title, vex.frame, vex.xp, vex.next, vex.xpText, vex.max, vex.note],
    ['active', 3, 'MEISTER III', 'Rekrut', 'VEX-Rekrut', 'bronze', 1250, 1700, '1.250 / 1.700 XP', false, ''],
  );
  assert.ok(Math.abs(vex.pct - (1250 - 900) / (1700 - 900)) < 1e-9);
  assert.deepEqual(vex.ladder.map((s) => s.reached), [true, true, true, false, false, false, false, false, false, false]);
  assert.deepEqual(vex.ladder.map((s) => s.roman), ROMAN.slice(1));
  assert.equal(vex.ladder[3].xpText, '1.700 XP');
  // the daily lends KRAIT: its XP counts before it is bought – said honestly on its card
  const krait = v.runners[2];
  assert.deepEqual([krait.state, krait.owned, krait.level, krait.levelText], ['active', false, 2, 'MEISTER II']);
  assert.equal(krait.note, 'Noch nicht gekauft – die XP aus der Daily bleiben dir.');
  assert.equal(v.runners[1].state, 'empty', 'NOVA bought, never played');
  const plasma = v.weapons.find((e) => e.id === 'plasma');
  assert.deepEqual([plasma.level, plasma.levelText, plasma.rank, plasma.title, plasma.frame], [5, 'MEISTER V', 'Profi', 'Plasma-Bolzen-Profi', ''], 'weapon cards wear no frame');
  const railgun = v.weapons.find((e) => e.id === 'railgun');
  assert.deepEqual([railgun.state, railgun.level, railgun.levelText, railgun.xpText], ['active', 0, '', '40 / 100 XP'], 'XP below level 1');
});

test('masteryModel: everything at the last level – MEISTER X, Legende, the master frame, "Maximum erreicht"', () => {
  const v = V.masteryModel(allAt(LEVELS.at(-1) + 5000));
  for (const e of [...v.runners, ...v.weapons]) {
    assert.deepEqual([e.level, e.max, e.levelText, e.xpText, e.pct, e.next, e.state], [10, true, 'MEISTER X', 'Maximum erreicht', 1, null, 'active'], e.id);
    assert.ok(e.ladder.every((s) => s.reached));
  }
  assert.deepEqual(v.runners.map((e) => [e.title, e.frame]), RUNNERS.map((id) => [`${CONFIG.characters[id].name}-Legende`, 'master']));
  assert.ok(v.weapons.every((e) => e.title.endsWith('-Meister') && e.frame === ''));
  assert.ok(v.goals.every((g) => g.done));
});

test('masteryModel: broken profiles never throw and show level 0', () => {
  const broken = [
    null, undefined, 5, 'x', [], {},
    { mastery: 'x' }, { mastery: [] }, { mastery: { runners: [], weapons: null } },
    { mastery: { runners: { vex: -5, nova: 'viel', krait: NaN, ghost: 9999 }, weapons: { plasma: Infinity, nope: 1e6 } } },
    { characters: 'all', weapons: 7, mastery: { runners: { vex: 1e30 } } },
  ];
  for (const p of broken) {
    let v;
    assert.doesNotThrow(() => (v = V.masteryModel(p)), JSON.stringify(p));
    assert.equal(v.runners.length, RUNNERS.length);
    assert.equal(v.weapons.length, WEAPONS.length);
    assert.ok(!v.runners.some((e) => e.id === 'ghost') && !v.weapons.some((e) => e.id === 'nope'), 'unknown ids stay out');
    for (const e of [...v.runners, ...v.weapons]) {
      assert.ok(Number.isInteger(e.level) && e.level >= 0 && e.level <= 10, `${e.id} ${e.level}`);
      assert.ok(e.pct >= 0 && e.pct <= 1);
    }
  }
  // a huge value is capped, not broken
  assert.equal(V.masteryModel({ mastery: { runners: { vex: 1e30 } } }).runners[0].level, 10);
  assert.equal(V.masteryModel({ mastery: { weapons: { plasma: Infinity } } }).weapons[0].level, 0, 'Infinity is junk');
});

test('mastery stays cosmetic: maxed mastery changes no MetaBonuses', () => {
  const a = withXp({}, {}, { characters: [...RUNNERS] });
  const b = allAt(LEVELS.at(-1));
  b.characters = [...RUNNERS];
  b.weapons = a.weapons;
  assert.deepEqual(computeMetaBonuses(b), computeMetaBonuses(a));
});

// --- menu entry --------------------------------------------------------------------------------------------------

test('menuModel: each runner carries its badge – only owned runners with XP, with level label, bar and frame', () => {
  const p = withXp({ vex: 1250, nova: 3000, krait: 500 }, {}, { characters: ['vex', 'nova'] });
  const m = V.menuModel(p, NOW);
  const by = (id) => m.characters.find((c) => c.id === id);
  assert.deepEqual(by('vex').mastery, { level: 3, levelText: 'MEISTER III', pct: (1250 - 900) / 800, max: false, frame: 'bronze', title: 'VEX-Rekrut', xpText: '1.250 / 1.700 XP' });
  assert.equal(by('nova').mastery.frame, 'silver');
  assert.equal(by('nova').mastery.title, 'NOVA-Pilot');
  assert.equal(by('krait').mastery, null, 'not owned (XP from a borrowed daily run): no badge on the card');
  assert.equal(V.menuModel(fresh(), NOW).characters[0].mastery, null, 'owned without XP: no badge');
  assert.equal(V.shopModel(p, undefined, NOW).characters[0].mastery, undefined, 'the shop list does not carry it');
  // the normalised card: the badge, or null
  assert.deepEqual(normChar(by('vex')).mastery, { level: 3, levelText: 'MEISTER III', pct: (1250 - 900) / 800, max: false, frame: 'bronze', title: 'VEX-Rekrut', xpText: '1.250 / 1.700 XP' });
  assert.equal(normChar(by('krait')).mastery, null);
});

// --- results ------------------------------------------------------------------------------------------------------

test('masteryRunModel: from a real applyRunToMastery – gain, level label, level-ups, the weapons that gained', () => {
  const p = withXp({ vex: 50 }, { plasma: 3000, drones: 360 });
  const raw = M.applyRunToMastery(p, summary());
  assert.equal(raw.xp, 150);
  const r = V.masteryRunModel(raw);
  assert.deepEqual(r.runner, {
    id: 'vex', name: 'VEX', color: CONFIG.characters.vex.color, gain: 150, gainText: '+150 XP', level: 1, levelText: 'MEISTER I', levelUp: true,
    title: 'VEX-Rekrut', pct: (200 - 100) / 300, xpText: '200 / 400 XP',
  });
  assert.deepEqual(r.weapons.map((w) => [w.id, w.gain, w.gainText, w.level, w.levelText, w.levelUp]), [
    ['plasma', 150, '+150 XP', 5, 'MEISTER V', false],
    ['drones', 75, '+75 XP', 2, 'MEISTER II', true],
  ]);
  assert.deepEqual(r.levelUps.map((u) => [u.kind, u.id, u.level, u.levelText]), [
    ['runner', 'vex', 1, 'MEISTER I'],
    ['weapon', 'drones', 2, 'MEISTER II'],
  ]);
  // two levels in one run: one entry each
  const jump = V.masteryRunModel(M.applyRunToMastery(withXp({ nova: 90 }), summary({ runId: 'mv-3', characterId: 'nova', time: 3600, weapons: [] })));
  assert.deepEqual(jump.levelUps.map((u) => u.level), [1, 2]);
  assert.deepEqual([jump.runner.level, jump.runner.levelText, jump.runner.levelUp], [2, 'MEISTER II', true]);
  // a run without level-ups
  const again = V.masteryRunModel(M.applyRunToMastery(p, summary({ runId: 'mv-2', weapons: [] })));
  assert.equal(again.runner.levelUp, false);
  assert.deepEqual(again.weapons, []);
  // nothing booked: no row
  assert.equal(V.masteryRunModel(M.applyRunToMastery(p, summary({ time: 0, kills: 0, outcome: 'dead', miniBossKills: 0, bossKilled: false, zoneCleared: false }))), null);
  for (const bad of [null, undefined, 5, 'x', [], {}, { runner: { id: 'ghost', gain: 5 } }, { runner: { id: 'vex', gain: -3 }, weapons: [{ id: 'nope', gain: 9 }, null] }]) {
    assert.equal(V.masteryRunModel(bad), null, JSON.stringify(bad));
  }
  // the reward of applyRunResult carries it
  const reward = V.masteryRunModel({ xp: 10, runner: null, weapons: [{ id: 'chain', gain: 10, xp: 110, levelBefore: 0 }], levelUps: [{ kind: 'weapon', id: 'chain', level: 1 }, { kind: 'x', id: 'chain', level: 1 }] });
  assert.equal(reward.runner, null);
  assert.deepEqual(reward.weapons.map((w) => [w.id, w.levelUp]), [['chain', true]]);
  assert.equal(reward.levelUps.length, 1);
});

// --- normalisers -------------------------------------------------------------------------------------------------

test('normalisers: junk becomes safe defaults; frames, icons and colours from a fixed set', () => {
  for (const bad of [null, undefined, 5, 'x', [], {}, { levelText: '' }, { levelText: 7 }]) assert.equal(normMasteryBadge(bad), null, JSON.stringify(bad));
  assert.deepEqual(normMasteryBadge({ levelText: 'MEISTER II', level: '2', pct: 7, frame: 'rainbow', title: 5, max: 'yes' }), {
    level: 2, levelText: 'MEISTER II', pct: 1, max: false, frame: '', title: '', xpText: '',
  });
  const empty = normMastery(null);
  assert.deepEqual(empty, { runners: [], weapons: [], goals: [] });
  for (const bad of [5, 'x', [], { runners: 'x', weapons: 7, goals: {} }]) assert.deepEqual(normMastery(bad), empty);
  const n = normMastery({
    runners: [null, { id: 'vex', name: '<b>X</b>', color: 'red;background:url(x)', icon: 'ship"><script>', state: 'weird', level: -4, pct: 'a', frame: 'gold', ladder: 'x' }],
    weapons: [{ id: 'plasma', frame: 'gold', icon: 'plasma', ladder: [null, { level: 3, roman: '<i>', rewards: [{ kind: 'weird', text: 'X' }, { text: '' }, null] }] }],
    goals: [{ id: 'g', title: 'T', have: 9, total: 3 }, { id: 'no-title' }, null],
  });
  const r = n.runners[1];
  assert.deepEqual([r.kind, r.state, r.level, r.pct, r.color, r.icon, r.frame, r.ladder], ['runner', 'active', 0, 0, '#3ef6ff', 'ship', 'gold', []]);
  assert.equal(n.runners[0].id, 'runner0');
  assert.equal(n.weapons[0].frame, '', 'weapons wear no frame');
  assert.deepEqual(n.weapons[0].ladder[1], { level: 3, roman: '', levelText: '', xpText: '', reached: false, rewards: [{ kind: 'title', frame: '', text: 'X' }] });
  assert.deepEqual(n.goals.map((g) => [g.id, g.have, g.total, g.done]), [['g', 3, 3, true]]);
  for (const bad of [null, 5, 'x', [], {}, { runner: { gain: 0 }, weapons: [{ gain: 0 }] }]) assert.equal(normMasteryRun(bad), null, JSON.stringify(bad));
  const run = normMasteryRun({ runner: { id: 'vex', gain: 12, color: 'javascript:1', levelUp: 'yes' }, weapons: [{ id: 'a', gain: 3, icon: '<svg>' }, { gain: 0 }], levelUps: [{ level: 1 }, { level: 0 }, 7] });
  assert.deepEqual([run.runner.gainText, run.runner.color, run.runner.levelUp, run.weapons.length, run.weapons[0].icon, run.weapons[0].gainText, run.levelUps], ['+12 XP', '#3ef6ff', false, 1, 'fallback', '+3 XP', 1]);
});

// --- the pure HTML builders ---------------------------------------------------------------------------------------

const XSS = '<img src=x onerror=alert(1)>';

test('mastery window builders: card states, the ladder, goals; markup from a model is escaped', () => {
  const v = normMastery(V.masteryModel(withXp({ vex: 1250, nova: 18000 }, { plasma: 3200 }, { characters: ['vex', 'nova'] })));
  const vex = masteryCardHtml(v.runners[0], 0, 'vex');
  assert.match(vex, /class="vr-ma-card st-active fr-bronze is-focus"/);
  assert.match(vex, /<span class="vr-ma-lvl">MEISTER III<\/span>/);
  assert.match(vex, /<small>VEX-Rekrut<\/small>/);
  assert.match(vex, /<span class="vr-ma-bar" aria-hidden="true"><i style="--v:0\.438"><\/i><\/span><small>1\.250 \/ 1\.700 XP<\/small>/);
  assert.equal((vex.match(/<i( class="[^"]*")?>[IVX]+<\/i>/g) || []).length, 10, 'ten steps');
  assert.equal((vex.match(/<i class="is-on[^"]*">/g) || []).length, 3, 'three reached');
  // part 2: level 3 brings VEX its first trail style
  assert.match(vex, /<li class="is-on"><b>III<\/b><span><em class="k-trail">Spur-Stil Puls<\/em>/);
  assert.match(vex, /<li class="is-on"><b>II<\/b><span><em class="k-frame fr-bronze">Kartenrahmen Bronze<\/em>/);
  const nova = masteryCardHtml(v.runners[1]);
  assert.match(nova, /fr-master is-max/);
  assert.match(nova, /Maximum erreicht/);
  const krait = masteryCardHtml(v.runners[2]);
  assert.match(krait, /st-locked/);
  assert.match(krait, /vr-ma-lock/);
  assert.match(krait, /<p class="vr-ma-note">.*Noch nicht freigeschaltet – KRAIT gibt es im Shop\.<\/span><\/p>/);
  assert.doesNotMatch(krait, /vr-ma-bar|vr-ma-ladder/, 'a locked card stays quiet');
  const chain = masteryCardHtml(v.weapons.find((e) => e.id === 'chain'));
  assert.match(chain, /st-empty/);
  assert.match(chain, /vr-ma-ladder/, 'an empty card shows what it can earn');
  assert.doesNotMatch(chain, /vr-ma-bar/);
  assert.match(masteryCardHtml(v.weapons[0]), /<small>Plasma-Bolzen-Profi<\/small>/);
  // escaped
  const evil = normMastery({ runners: [{ id: XSS, name: XSS, title: XSS, levelText: XSS, xpText: XSS, note: XSS, state: 'active', ladder: [{ level: 1, rewards: [{ kind: 'title', text: XSS }] }] }], goals: [{ id: XSS, title: XSS, text: XSS, desc: XSS, have: 1, total: 2 }] });
  const html = masteryListHtml(evil, 'runners') + masteryCardHtml({ ...evil.runners[0], state: 'empty' });
  assert.doesNotMatch(html, /<img/);
  assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.equal(ladderHtml([]), '');
  assert.equal(masteryGoalsHtml([]), '');
});

test('mastery window builders: the goals list and the tab lists', () => {
  const v = normMastery(V.masteryModel(withXp({ vex: 3000, nova: 3000, krait: 3000 })));
  const goals = masteryGoalsHtml(v.goals);
  assert.match(goals, /<li class="vr-ma-goal is-done" data-goal="runners5">/);
  assert.match(goals, /Titel „Staffelführer“/);
  assert.match(goals, /3 \/ 3 Runner auf Stufe 5/);
  assert.match(goals, /<li class="vr-ma-goal" data-goal="weapons5">.*0 \/ 6 Waffen auf Stufe 5/);
  assert.equal((goals.match(/<li class="vr-ma-goal[ "]/g) || []).length, 3);
  const runners = masteryListHtml(v, 'runners');
  const weapons = masteryListHtml(v, 'weapons');
  assert.equal((runners.match(/<article /g) || []).length, 3);
  assert.equal((weapons.match(/<article /g) || []).length, 6);
  assert.ok(runners.includes(goals) && weapons.includes(goals), 'the goals below both lists');
});

test('results row: runner, +XP, level label, level-up highlight, weapon chips; nothing without mastery', () => {
  const p = withXp({ vex: 50 }, { plasma: 3000, drones: 360 });
  const m = normMasteryRun(V.masteryRunModel(M.applyRunToMastery(p, summary())));
  const row = masteryRowHtml(m, ' data-sfx="tierUp"');
  assert.match(row, /^<li class="vr-pg is-mastery is-up" data-sfx="tierUp">/);
  assert.match(row, /<small>Meisterschaft<\/small>/);
  assert.match(row, /<b style="--c:#[0-9a-f]{6}">VEX<\/b><em class="vr-pg-up">.*MEISTER I<\/em>/);
  assert.match(row, /<b class="vr-pg-xp">\+150 XP<\/b><\/li>$/);
  assert.match(row, /<span class="vr-pg-chip vr-pg-mw" [^>]*>.*<span>Plasma-Bolzen<\/span><b>\+150 XP<\/b><small>MEISTER V<\/small><\/span>/);
  assert.match(row, /<span class="vr-pg-chip vr-pg-mw is-up" [^>]*>.*<span>Drohnen-Orbit<\/span><b>\+75 XP<\/b><small><svg[^]*MEISTER II<\/small>/);
  const calm = masteryRowHtml(normMasteryRun(V.masteryRunModel(M.applyRunToMastery(p, summary({ runId: 'mv-2', weapons: [] })))));
  assert.match(calm, /^<li class="vr-pg is-mastery">/);
  assert.match(calm, /<em class="vr-pg-lvl">MEISTER I<\/em>/);
  assert.doesNotMatch(calm, /vr-pg-up|vr-pg-chips/);
  for (const none of [null, undefined, { runner: null, weapons: [] }]) assert.equal(masteryRowHtml(none), '');
  const evil = masteryRowHtml(normMasteryRun({ runner: { name: XSS, gain: 1, gainText: XSS, levelText: XSS }, weapons: [{ name: XSS, gain: 1, levelText: XSS }] }));
  assert.doesNotMatch(evil, /<img/);
});

test('menu badge: "MEISTER IV" with a thin bar for an owned runner with a level; a button only with onMastery', () => {
  const c = normChar({ id: 'vex', name: 'VEX', owned: true, mastery: { level: 4, levelText: 'MEISTER IV', pct: 0.25, frame: 'bronze', title: 'VEX-Pilot', xpText: '2.025 / 3.000 XP' } });
  const b = masteryBadgeHtml(c);
  assert.match(b, /^<button type="button" class="vr-char-mastery fr-bronze" data-act="mastery" data-runner="vex" aria-label="Meisterschaft VEX – MEISTER IV – VEX-Pilot – 2\.025 \/ 3\.000 XP">/);
  assert.match(b, /<strong class="vr-char-mlv">MEISTER IV<\/strong><i class="vr-char-mbar" aria-hidden="true"><i style="--v:0\.25"><\/i><\/i>/);
  // 2.1 browser check: the name row styles every <b> as the runner's name (24–34 px, glowing) – in the landscape
  // menu the badge stood as large as the name. The badge holds no <b>, and its text has a rule of its own.
  assert.doesNotMatch(b, /<b[\s>]/);
  assert.doesNotMatch(masteryBadgeHtml(c, false), /<b[\s>]/);
  const lv = parseCss(src('css/ui.css'), 'css/ui.css').filter((r) => r.selectors.includes('.vr-char-mlv'));
  assert.equal(lv.length, 1);
  assert.ok(lv[0].decls.some((d) => d.prop === 'font-size' && parseFloat(d.value) <= 12), 'a small label');
  assert.match(masteryBadgeHtml(c, false), /^<span class="vr-char-mastery fr-bronze" role="img"/);
  assert.equal(masteryBadgeHtml({ ...c, owned: false }), '', 'a runner not owned shows none');
  assert.equal(masteryBadgeHtml({ ...c, mastery: null }), '');
  assert.equal(masteryBadgeHtml(null), '');
  assert.doesNotMatch(masteryBadgeHtml(normChar({ id: XSS, name: XSS, owned: true, mastery: { levelText: XSS, title: XSS } })), /<img/);
});

// --- the screens in the fake DOM ------------------------------------------------------------------------------------

const dom = installDom();
const { createUI } = await import('../src/ui/ui.js');

function page() {
  const doc = createDocument();
  globalThis.document = doc;
  const app = doc.createElement('div');
  app.id = 'app';
  doc.body.appendChild(app);
  const root = doc.createElement('div');
  app.appendChild(root);
  const sounds = [];
  const ui = createUI(root, { config: CONFIG, onSfx: (name) => sounds.push(name) });
  return { doc, ui, sounds };
}

/** Lets the sheet's tap guard pass (it reads real time). */
function later(fn) {
  const real = performance.now.bind(performance);
  const at = real() + 10000;
  performance.now = () => at;
  try {
    return fn();
  } finally {
    performance.now = real;
  }
}

test('mastery window: opens on the runner that was tapped, switches tabs, closes with onClose; ui knows it', () => {
  const { doc, ui } = page();
  const p = withXp({ vex: 1250, nova: 400 }, { plasma: 3200 }, { characters: ['vex', 'nova'] });
  let closed = 0;
  ui.showMastery(V.masteryModel(p), { onClose: () => closed++, focus: 'nova' });
  assert.equal(ui.isOpen('mastery'), true);
  assert.equal(ui.isBlocking(), true);
  const root = doc.querySelector('.vr-mastery');
  assert.equal(root.getAttribute('aria-label'), 'Meisterschaft');
  assert.match(root.querySelector('.vr-sheet-title').textContent, /MEISTERSCHAFT/);
  assert.deepEqual([...root.querySelectorAll('.vr-ma-tab')].map((b) => [b.getAttribute('data-tab'), b.classList.contains('is-on'), b.querySelector('b').textContent]), [
    ['runners', true, '2/3'],
    ['weapons', false, '1/6'],
  ]);
  assert.equal(root.querySelector('.vr-ma-card.is-focus').getAttribute('data-id'), 'nova');
  assert.equal(root.querySelectorAll('.vr-ma-goal').length, 3);
  later(() => root.querySelector('[data-tab="weapons"]').dispatchEvent(fakeEvent('click', { detail: 1 })));
  assert.equal(root.querySelectorAll('.vr-ma-card').length, 6, 'tab WAFFEN');
  assert.equal(root.querySelector('.vr-ma-card.is-focus'), null);
  assert.equal(root.querySelectorAll('.vr-ma-goal').length, 3, 'the goals under the weapons too');
  ui.back();
  assert.equal(closed, 1);
  assert.equal(ui.isOpen('mastery'), false);
  // the last tab is remembered for the session; a focus brings RUNNER back
  ui.showMastery(V.masteryModel(p), {});
  assert.equal(doc.querySelector('.vr-mastery .vr-ma-tab.is-on').getAttribute('data-tab'), 'weapons');
  ui.hideMastery();
  dom.advance(1000);
  ui.showMastery(V.masteryModel(p), { focus: 'vex' });
  assert.equal(doc.querySelector('.vr-mastery .vr-ma-tab.is-on').getAttribute('data-tab'), 'runners');
  ui.hideMastery();
  assert.equal(ui.isOpen('mastery'), false);
  // junk model: an empty window, no throw
  assert.doesNotThrow(() => ui.showMastery('junk', null));
  ui.hideMastery();
});

test('menu: the badge on the runner card opens the mastery window on that runner; the card wears its frame', async () => {
  const { doc, ui, sounds } = page();
  const calls = [];
  const p = withXp({ vex: 18000 }, {}, { characters: ['vex'] });
  ui.showMenu(V.menuModel(p, NOW), { armMs: 0, onStart() {}, onMastery: (id) => calls.push(id) });
  const card = doc.querySelector('.vr-char');
  assert.ok(card.classList.contains('fr-master'), card.className);
  const badge = doc.querySelector('.vr-char-name [data-act="mastery"]');
  assert.ok(badge, 'the badge sits in the name row');
  assert.equal(badge.querySelector('.vr-char-mlv').textContent, 'MEISTER X');
  later(() => badge.dispatchEvent(fakeEvent('click', { detail: 1 })));
  await Promise.resolve();
  assert.deepEqual(calls, ['vex']);
  assert.deepEqual(sounds, ['open']);
  // no XP: no badge, no frame; no seventh hub tile
  const { doc: doc2, ui: ui2 } = page();
  ui2.showMenu(V.menuModel(fresh(), NOW), { onStart() {}, onMastery() {} });
  assert.equal(doc2.querySelector('.vr-char-mastery'), null);
  assert.doesNotMatch(doc2.querySelector('.vr-char').className, /fr-/);
  assert.equal(doc2.querySelector('[data-hub="mastery"]'), null);
});

test('results: the row MEISTERSCHAFT after the pass row when opts.mastery is set, none without', () => {
  const S = summary();
  const p = withXp({ vex: 50 }, { plasma: 3000, drones: 360 });
  const model = V.masteryRunModel(M.applyRunToMastery(p, S));
  const { doc, ui } = page();
  ui.showResults(S, { onRestart() {}, reward: { credits: 500, balance: 900, passXp: 150 }, mastery: model });
  const rows = [...doc.querySelectorAll('.vr-prog > .vr-pg')];
  assert.deepEqual(rows.map((r) => r.className.split(' ')[1]), ['is-pass', 'is-mastery']);
  assert.equal(rows[1].getAttribute('data-sfx'), 'tierUp', 'a level reached sounds like a new tier');
  ui.hideResults();
  const { doc: doc2, ui: ui2 } = page();
  ui2.showResults(S, { onRestart() {}, reward: { credits: 500, balance: 900 } });
  assert.equal(doc2.querySelector('.vr-pg.is-mastery'), null);
});

// --- the wiring in main.js (Node cannot load it) and ui.js -----------------------------------------------------------

test('main.js: openMastery, the popup close / back, the menu handler, the results model and the dev API', () => {
  const main = src('src/main.js');
  const fn = main.slice(main.indexOf('function openMastery('), main.indexOf('function openAchievements('));
  assert.match(fn, /metaCall\('views', 'masteryModel', profile\)/);
  assert.match(fn, /showPopup\('mastery', \(\) => ui\.showMastery\(view, \{ onClose: \(\) => popupClosed\('mastery'\), focus, onTrail: pickTrail \}\)\)/);
  assert.match(fn, /if \(scene !== 'menu' \|\| !profile\) return false;/);
  assert.match(main, /const POPUP_HIDE = \{[^}]*\n {2}mastery: 'hideMastery',/);
  assert.match(main, /const STAGE3_UI = \[[^\]]*'showMastery'/);
  assert.match(main, /const menuHandlers = \{[^]*?\n {2}onMastery: \(runnerId\) => openMastery\(runnerId\),/);
  const finish = main.slice(main.indexOf('function finishRun('), main.indexOf('ui.showResults(r.summary, o);'));
  assert.match(finish, /metaCall\('views', 'masteryRunModel', r\.reward\.mastery\)/);
  assert.match(finish, /if \(mastery\) o\.mastery = mastery;/);
  assert.match(finish, /r\.reward && !r\.reward\.duplicate \?/, 'a run booked before shows no row twice');
  assert.match(main, /\n {4}openMastery, \/\/ 2\.1/, '__vr.openMastery next to openCollection');
  const ui = src('src/ui/ui.js');
  assert.match(ui, /const sheets = \[[^\]]*\bmastery\b/);
  assert.match(ui, /showMastery\(view, o\) \{\n\s*mastery\.show\(view, o\);/);
  assert.match(ui, /hideMastery\(\) \{\n\s*mastery\.hide\(\);/);
});

// --- css: battery idle and reduced motion ----------------------------------------------------------------------------

test('css: every endless mastery animation rests in battery idle and under a covering sheet, and stops with reduced motion', () => {
  const rules = parseCss(src('css/ui.css'), 'css/ui.css');
  const ours = (s) => /\.vr-(ma-|char-mastery|char-mbar|pg-ma|pg-mw)|\.vr-char\.fr-|\.is-mastery/.test(s);
  const endless = [];
  for (const r of rules) {
    if (r.conds.length) continue;
    if (!r.decls.some((d) => (d.prop === 'animation' || d.prop === 'animation-iteration-count') && /\binfinite\b/.test(d.value))) continue;
    for (const s of r.selectors) if (ours(s)) endless.push(s);
  }
  assert.deepEqual(endless, ['.vr-char.fr-master::before'], 'the master frame is the one endless loop');
  const paused = new Set();
  const still = new Set();
  for (const r of rules) {
    if (r.decls.some((d) => d.prop === 'animation-play-state' && /\bpaused\b/.test(d.value))) for (const s of r.selectors) paused.add(s);
    if (r.conds.some((c) => /prefers-reduced-motion:\s*reduce/.test(c.text)) && r.decls.some((d) => d.prop === 'animation' && d.value === 'none')) for (const s of r.selectors) still.add(s);
  }
  for (const s of endless) {
    assert.ok(paused.has('#app.vr-idle ' + s), `${s}: battery idle`);
    assert.ok(paused.has('.vr-menu.is-covered ' + s), `${s}: under a sheet`);
    assert.ok(still.has(s), `${s}: reduced motion`);
  }
  // the frame does not change the card's size (border colour + ring, no wider border)
  for (const r of rules) for (const s of r.selectors) if (/^\.vr-char\.fr-[a-z]+$/.test(s)) assert.ok(!r.decls.some((d) => /^border(-width)?$/.test(d.prop)), `${s}: no border width`);
});

// 2.1 browser check: scrollIntoView moves every scrollable ancestor as well (the UI layer shifted sideways, and
// the 2.0.1 check in menu.js saw a landscape menu open with its top cut off) – the list alone scrolls.
test('mastery window: a focused runner scrolls the list alone – never scrollIntoView, with a small gap above the card', () => {
  const { doc, ui } = page();
  const p = withXp({ vex: 1250, nova: 400, krait: 100 }, {}, { characters: [...RUNNERS] });
  const proto = Object.getPrototypeOf(doc.createElement('div'));
  const realRect = proto.getBoundingClientRect;
  const realScroll = proto.scrollIntoView;
  let scrolled = 0;
  proto.scrollIntoView = function () {
    scrolled++;
  };
  proto.getBoundingClientRect = function () {
    const cls = this.classList;
    const top = cls.contains('vr-ma-card') && cls.contains('is-focus') ? 620 : cls.contains('vr-ma-list') ? 150 : 0;
    return { left: 0, top, right: 300, bottom: top + 200, width: 300, height: 200, x: 0, y: top };
  };
  try {
    ui.showMastery(V.masteryModel(p), { focus: 'krait' });
    const list = doc.querySelector('.vr-mastery .vr-ma-list');
    assert.equal(doc.querySelector('.vr-ma-card.is-focus').getAttribute('data-id'), 'krait');
    assert.equal(scrolled, 0, 'scrollIntoView would scroll the ancestors too');
    assert.equal(list.scrollTop, 620 - 150 - 8, 'the list scrolls to the card, 8 px of the one above stay in view');
    ui.hideMastery();
    dom.advance(1000);
    // the first card is in view already: nothing scrolls
    ui.showMastery(V.masteryModel(p), { focus: RUNNERS[0] });
    assert.equal(doc.querySelector('.vr-mastery .vr-ma-list').scrollTop || 0, 0);
    assert.equal(scrolled, 0);
    ui.hideMastery();
  } finally {
    proto.getBoundingClientRect = realRect;
    proto.scrollIntoView = realScroll;
  }
  assert.doesNotMatch(src('src/ui/screens/mastery.js'), /scrollIntoView\s*\(/, 'no scrollIntoView call in the window');
});

// 2.1 review: a level-up entry was looked up without an own-property check – '__proto__' passed as a runner without a name
test('masteryRunModel: a level-up of an id that is no runner or weapon is dropped (own entries only)', () => {
  const raw = M.applyRunToMastery(withXp({ vex: 50 }), summary({ runId: 'mv-proto' }));
  const real = V.masteryRunModel(raw).levelUps.length;
  assert.ok(real > 0, 'the run itself brings a level-up');
  for (const id of ['__proto__', 'constructor', 'toString', 'hasOwnProperty', 'nope']) {
    for (const kind of ['runner', 'weapon']) {
      const model = V.masteryRunModel({ ...raw, levelUps: [...raw.levelUps, { kind, id, level: 3 }] });
      assert.equal(model.levelUps.length, real, kind + ' ' + id);
      assert.ok(model.levelUps.every((u) => typeof u.name === 'string' && u.name.length > 0), 'every level-up has a name');
    }
  }
});
