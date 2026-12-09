// Mastery part 2 (PLAN-2.1.md §3): master skins. A runner at mastery level 10 earns its skin (aura and sparks),
// everything at 10 earns the grand master's. Each brings a bonus of its own while worn (tests/mastery-skin-bonus.test.mjs); never for sale, not counted for "Garderobe".
// They are granted by cosmetics.syncMasterSkins – after a run's mastery XP and once when a save is loaded.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CONFIG } from '../src/config.js';
import { achievementValue } from '../src/meta/achievements.js';
import {
  isMasterSkin,
  masterSkinNeed,
  masterSkinReady,
  masterSkins,
  ownsSkin,
  selectSkin,
  skinBonus,
  skinCost,
  skinEffect,
  skinFor,
  skinOrder,
  skinsView,
  syncMasterSkins,
} from '../src/meta/cosmetics.js';
import { masteryGoals, masteryLadder, runnerMasterSkin } from '../src/meta/mastery.js';
import { defaultProfile, normalizeProfile } from '../src/meta/profile.js';
import { masteryModel } from '../src/meta/views.js';
import { normMastery } from '../src/ui/models.js';
import { masteryCardHtml, masteryGoalsHtml } from '../src/ui/screens/mastery.js';

const NOW = Date.UTC(2026, 11, 9, 12);
const XP = CONFIG.mastery.levels;
const TOP = XP[XP.length - 1];
const fresh = () => normalizeProfile(defaultProfile(NOW), { now: NOW });

test('master skins: one per runner at level 10 and one for everything at 10 – a look with aura and sparks, nothing else', () => {
  assert.deepEqual(masterSkins(), ['vexmaster', 'novamaster', 'kraitmaster', 'grandmaster']);
  // new skins go last (a save keeps the list in config order): the master skins of 2.1.4, then only the 2.2 C
  // skin of the weekly challenge after them
  const ids = Object.keys(CONFIG.cosmetics.skins);
  const at = ids.indexOf('vexmaster');
  assert.deepEqual(ids.slice(at, at + 4), masterSkins(), 'the master skins stand together, in their order');
  assert.deepEqual(ids.slice(at + 4), ['beacon', 'abyssal'], 'after them only skins added later (2.2 C: Signalfeuer, 2.2 A: Tiefenrausch)');
  for (const id of Object.keys(CONFIG.characters)) {
    const s = runnerMasterSkin(id);
    assert.ok(s, id + ' has a master skin');
    assert.equal(s.level, XP.length);
    assert.deepEqual(masterSkinNeed(s.id), { runner: id, level: XP.length });
  }
  assert.deepEqual(masterSkinNeed('grandmaster'), { goal: 'all10' });
  assert.ok(CONFIG.mastery.overall.some((g) => g.id === 'all10'), 'the goal exists');
  for (const id of masterSkins()) {
    const fx = skinEffect(id);
    assert.ok(fx && fx.aura && fx.sparks, id + ': aura and sparks');
    assert.equal(skinCost(id), null, id + ': never for sale');
    assert.equal(CONFIG.cosmetics.skins[id].product, undefined);
  }
  assert.equal(isMasterSkin('gold'), false);
  assert.equal(masterSkinNeed('gold'), null);
  assert.equal(runnerMasterSkin('nobody'), null);
  // no play product grants one
  for (const id in CONFIG.products) assert.ok(!masterSkins().includes((CONFIG.products[id].grants || {}).skin), id);
});

test('master skins: earned with the level, kept in the save, wearable – and never before', () => {
  const p = fresh();
  assert.deepEqual(syncMasterSkins(p), []);
  p.mastery.runners.vex = TOP - 1;
  assert.equal(masterSkinReady(p, 'vexmaster'), false);
  assert.deepEqual(syncMasterSkins(p), [], 'level 9: not yet');
  assert.equal(selectSkin(p, 'vexmaster'), false);
  p.mastery.runners.vex = TOP;
  assert.deepEqual(syncMasterSkins(p), ['vexmaster']);
  assert.deepEqual(syncMasterSkins(p), [], 'only once');
  assert.ok(ownsSkin(p, 'vexmaster') && !ownsSkin(p, 'novamaster') && !ownsSkin(p, 'grandmaster'));
  const credits = p.credits;
  assert.equal(selectSkin(p, 'vexmaster'), true);
  assert.equal(p.credits, credits, 'nothing is paid');
  assert.deepEqual(skinFor(p), { color: '#e6fdff', trail: '#3ef6ff', effect: { trail: 'bolt', aura: '#3ef6ff', sparks: '#ffd23f' } });
  const again = normalizeProfile(JSON.parse(JSON.stringify(p)), { now: NOW });
  assert.ok(ownsSkin(again, 'vexmaster'));
  assert.equal(again.cosmetics.selected, 'vexmaster', 'the choice survives a reload');
  // everything at 10: the last one
  for (const id in CONFIG.characters) p.mastery.runners[id] = TOP;
  assert.deepEqual(syncMasterSkins(p), ['novamaster', 'kraitmaster'], 'weapons are missing: no grand master yet');
  for (const id in p.mastery.weapons) p.mastery.weapons[id] = TOP;
  assert.deepEqual(syncMasterSkins(p), ['grandmaster']);
  // broken input never throws
  for (const bad of [null, 5, {}, { mastery: null }]) assert.deepEqual(syncMasterSkins(bad), []);
});

test('master skins: they do not count for "Garderobe" (it would pay 1.500 credits on top)', () => {
  const p = fresh();
  const before = achievementValue(p, 'skinsOwned');
  for (const id in CONFIG.characters) p.mastery.runners[id] = TOP;
  assert.equal(syncMasterSkins(p).length, 3);
  assert.equal(achievementValue(p, 'skinsOwned'), before);
});

test('master skins: a run that reaches level 10 grants the skin and reports it', async () => {
  const { applyRunResult } = await import('../src/meta/progression.js');
  const src = readFileSync(new URL('../src/meta/progression.js', import.meta.url), 'utf8');
  assert.ok(src.indexOf('syncMasterSkins(profile)') > src.indexOf('reward.mastery = applyRunToMastery(profile, summary)'), 'after the run’s XP');
  assert.equal(typeof applyRunResult, 'function');
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  assert.ok(main.includes("metaCall('cosmetics', 'syncMasterSkins', profile)"), 'once at load');
  assert.ok(main.includes("t('Meister-Skin „{0}“ freigeschaltet', def.name)"), 'the results say it');
});

test('master skins: the shop names where they come from, the ladder and the goal name the skin', () => {
  const p = fresh();
  const rows = skinsView(p, NOW);
  const row = (id) => rows.find((s) => s.id === id);
  assert.equal(row('vexmaster').sourceText, 'Meister · VEX Stufe 10');
  assert.equal(row('grandmaster').sourceText, 'Meisterschaft · Großmeister');
  assert.equal(row('vexmaster').owned, false);
  assert.equal(row('vexmaster').cost, null);
  // they bring a bonus, so they stand with the bonus skins at the end of the list
  const order = skinOrder();
  const firstBonus = order.findIndex((id) => skinBonus(id));
  for (const id of masterSkins()) assert.ok(order.indexOf(id) >= firstBonus, id);

  const top = masteryLadder('runners', 'VEX', 'vex')[XP.length - 1].rewards;
  assert.deepEqual(top.filter((r) => r.kind === 'skin'), [{ kind: 'skin', id: 'vexmaster', text: 'Meister-Skin „Plasmakern“' }]);
  assert.equal(masteryLadder('weapons', 'PLASMA', 'plasma').some((s) => s.rewards.some((r) => r.kind === 'skin')), false);
  assert.equal(masteryGoals(p).find((g) => g.id === 'all10').skin, 'Großmeister');
  assert.equal(masteryGoals(p).find((g) => g.id === 'runners5').skin, undefined);

  p.mastery.runners.vex = XP[0];
  const data = normMastery(masteryModel(p));
  const card = masteryCardHtml(data.runners.find((e) => e.id === 'vex'));
  assert.match(card, /<em class="k-skin">Meister-Skin „Plasmakern“<\/em>/);
  assert.match(masteryGoalsHtml(data.goals), /Titel „Großmeister“ · Skin „Großmeister“/);
});
