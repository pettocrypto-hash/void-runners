// Mastery part 2, user decision 05.12.2026: each master skin brings a bonus of its own while worn – Plasmakern
// −10 % cooldown, Sternenfeuer +15 % area, Giftzahn +10 points crit chance, Großmeister +15 % damage, +15 % HP and
// +10 % speed. Like the other bonus skins it comes on top of everything the shop gives ("auch wenn man im Shop
// bereits alles auf max hat"), and never in the daily.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/config.js';
import * as G from '../src/game/index.js';
import { recomputeStats } from '../src/game/stats.js';
import { bonusText, selectSkin, skinBonus, skinsView, syncMasterSkins } from '../src/meta/cosmetics.js';
import { defaultProfile, normalizeProfile } from '../src/meta/profile.js';
import { computeMetaBonuses, upgradeMaxLevel } from '../src/meta/shop.js';
import EN from '../src/i18n/en.js';

const NOW = Date.UTC(2026, 11, 9, 12);
const TOP = CONFIG.mastery.levels[CONFIG.mastery.levels.length - 1];

/** A profile with everything mastered (all four skins owned); maxed: every shop upgrade at its last level. */
function master(maxed) {
  const p = normalizeProfile(defaultProfile(NOW), { now: NOW });
  for (const id in p.mastery.runners) p.mastery.runners[id] = TOP;
  for (const id in p.mastery.weapons) p.mastery.weapons[id] = TOP;
  assert.equal(syncMasterSkins(p).length, 4);
  if (maxed) for (const id in CONFIG.shop.upgrades) p.upgrades[id] = upgradeMaxLevel(id);
  return p;
}
function wearing(id, maxed) {
  const p = master(maxed);
  assert.equal(selectSkin(p, id), true);
  return p;
}
const world = (p, characterId = 'vex', daily = false) => G.createWorld({ seed: daily ? 'daily-2026-12-06' : 'msb', characterId, daily, meta: computeMetaBonuses(p) });
const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-9, `${msg}: ${a} vs ${b}`);

test('master skin bonus: the four bonuses, each its own, with their text', () => {
  assert.deepEqual(skinBonus('vexmaster'), { cooldown: 0.1 });
  assert.deepEqual(skinBonus('novamaster'), { area: 0.15 });
  assert.deepEqual(skinBonus('kraitmaster'), { crit: 0.1 });
  assert.deepEqual(skinBonus('grandmaster'), { damage: 0.15, maxHp: 0.15, moveSpeed: 0.1 });
  assert.equal(bonusText(skinBonus('vexmaster')), '−10 % Abklingzeit');
  assert.equal(bonusText(skinBonus('novamaster')), '+15 % Fläche');
  assert.equal(bonusText(skinBonus('kraitmaster')), '+10 % Krit-Chance');
  assert.equal(bonusText(skinBonus('grandmaster')), '+15 % Schaden · +15 % HP · +10 % Tempo');
  for (const k of ['−{0} Abklingzeit', '+{0} Fläche', '+{0} Krit-Chance', '+{0} Tempo']) assert.ok(EN[k], k + ' has its English text');
  // none is stronger than the skins for money
  const sum = (id) => Object.values(skinBonus(id)).reduce((a, b) => a + b, 0);
  for (const id of ['vexmaster', 'novamaster', 'kraitmaster', 'grandmaster']) assert.ok(sum(id) <= sum('neonghost'), id);
  // the shop card of an owned, worn skin shows it
  const row = skinsView(wearing('vexmaster'), NOW).find((s) => s.id === 'vexmaster');
  assert.deepEqual([row.bonusText, row.owned, row.selected], ['−10 % Abklingzeit', true, true]);
});

test('master skin bonus: what the run gets – a factor, a shorter cooldown, crit points', () => {
  assert.equal('mul' in computeMetaBonuses(master()), false, 'owned but not worn: nothing');
  assert.equal('plus' in computeMetaBonuses(master()), false);
  assert.deepEqual(computeMetaBonuses(wearing('vexmaster')).mul, { cooldown: 0.9 });
  assert.deepEqual(computeMetaBonuses(wearing('novamaster')).mul, { area: 1.15 });
  const krait = computeMetaBonuses(wearing('kraitmaster'));
  assert.deepEqual([krait.mul, krait.plus], [undefined, { crit: 0.1 }]);
  assert.deepEqual(computeMetaBonuses(wearing('grandmaster')).mul, { damage: 1.15, maxHp: 1.15, moveSpeed: 1.1 });
});

for (const maxed of [false, true]) {
  test(`master skin bonus: on top of ${maxed ? 'a shop with everything at max' : 'a fresh shop'} – for every runner`, () => {
    for (const characterId of Object.keys(CONFIG.characters)) {
      const plain = world(master(maxed), characterId).stats;
      const vex = world(wearing('vexmaster', maxed), characterId).stats;
      near(vex.cooldown, plain.cooldown * 0.9, characterId + ' cooldown');
      const nova = world(wearing('novamaster', maxed), characterId).stats;
      near(nova.area, plain.area * 1.15, characterId + ' area');
      const krait = world(wearing('kraitmaster', maxed), characterId).stats;
      near(krait.crit, plain.crit + 0.1, characterId + ' crit');
      const grand = world(wearing('grandmaster', maxed), characterId).stats;
      near(grand.damage, plain.damage * 1.15, characterId + ' damage');
      near(grand.moveSpeed, plain.moveSpeed * 1.1, characterId + ' speed');
      assert.ok(Math.abs(grand.maxHp - plain.maxHp * 1.15) <= 0.5, characterId + ' HP');
      // each skin moves its own stats only
      for (const [stats, keys] of [[vex, ['cooldown']], [nova, ['area']], [krait, ['crit']], [grand, ['damage', 'maxHp', 'moveSpeed']]]) {
        for (const k in plain) if (!keys.includes(k)) assert.equal(stats[k], plain[k], `${characterId}: ${k} untouched`);
      }
    }
  });
}

test('master skin bonus: a build at the cooldown floor still gets Plasmakern’s 10 %', () => {
  const floor = CONFIG.stats.min.cooldown;
  const build = (p) => {
    const w = world(p, 'krait');
    w.passives.overclock = CONFIG.passives.overclock.levels.length; // Übertakter at its last level
    recomputeStats(w);
    return w.stats.cooldown;
  };
  assert.equal(build(master(true)), floor, 'KRAIT, Kühlsystem and Übertakter at max sit on the floor');
  near(build(wearing('vexmaster', true)), floor * 0.9, 'the skin goes below it');
});

test('master skin bonus: never in the daily, and crit never passes 100 %', () => {
  for (const id of ['vexmaster', 'novamaster', 'kraitmaster', 'grandmaster']) {
    const plain = world(master(true), 'vex', true).stats;
    const worn = world(wearing(id, true), 'vex', true).stats;
    assert.deepEqual(worn, plain, id + ': the daily plays without it');
  }
  const w = world(wearing('kraitmaster', true), 'krait');
  w.meta.plus = { crit: 5 };
  recomputeStats(w);
  assert.equal(w.stats.crit, CONFIG.stats.max.crit);
  // junk in meta.plus adds nothing
  w.meta.plus = { crit: -1, toString: 3, nope: 2, damage: 'x' };
  recomputeStats(w);
  assert.ok(Number.isFinite(w.stats.crit) && w.stats.nope === undefined);
});
