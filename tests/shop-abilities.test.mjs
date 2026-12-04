// Special abilities – meta and shop side (node:test, 2.0 Phase 5): the profile field `abilities`
// (defaults, normalisation of old, broken and future saves), buying levels 2…maxLevel for credits
// (meta/shop: same result shape and reasons as upgrades), computeMetaBonuses().abilities (what the
// simulation reads as opts.meta.abilities), the unchanged Kernboost unlock and shop badge rules, the
// SPEZIAL tab's shop model with its effect texts – and the UI normaliser / icons the tab uses.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/config.js';
import { PROFILE_VERSION, SAVE_KEY, createProfileStorage, defaultProfile, migrateProfile, normalizeProfile } from '../src/meta/profile.js';
import {
  abilityCost,
  abilityIds,
  abilityLevel,
  abilityLevels,
  abilityMaxLevel,
  buy,
  buyAbility,
  buyOverclock,
  buyUpgrade,
  canBuyAbility,
  computeMetaBonuses,
  countAffordable,
  countAffordableAbilities,
  isAbility,
  overclockMaxLevel,
  overclockUnlocked,
  upgradesMaxed,
} from '../src/meta/shop.js';
import { abilityEffects, fmtNum, menuModel, shopModel } from '../src/meta/views.js';
import { normAbility } from '../src/ui/models.js';
import { hasIcon, icon } from '../src/ui/icons.js';

const NOW = Date.UTC(2026, 11, 1, 12);
const A = CONFIG.abilities;
const IDS = ['nova', 'dash', 'storm'];
const BASE = { nova: 1, dash: 1, storm: 1 };

// the abilities are unlocked here (the three zone bosses beaten): this file tests the shop mechanics; the
// unlock through progress has its own test at the end
const fresh = () => {
  const p = defaultProfile(NOW);
  for (let i = 0; i < 3; i++) p.zoneBest[i].cleared = true;
  p.zonesUnlocked = CONFIG.zones.length;
  return p;
};
const clone = (v) => JSON.parse(JSON.stringify(v));
const load = (doc) => normalizeProfile(clone(doc), { now: NOW });

/** A profile with every shop upgrade, runner and arsenal weapon bought (Kernboost unlocked). */
function maxedShop() {
  const p = fresh();
  for (const id in CONFIG.shop.upgrades) p.upgrades[id] = CONFIG.shop.upgrades[id].maxLevel;
  p.characters = Object.keys(CONFIG.characters);
  p.weapons = Object.keys(CONFIG.weapons).filter((id) => CONFIG.weapons[id].unlock > 0);
  return p;
}

function memoryBackend() {
  const map = new Map();
  return {
    map,
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}

/** German display strings: no decimal point (thousands dots are followed by exactly 3 digits). */
function assertGerman(value, path = 'model') {
  if (typeof value === 'string') {
    assert.ok(!/\d\.(?!\d{3}(?!\d))/.test(value), `${path} = "${value}" uses a decimal point`);
    assert.ok(!/NaN|undefined|Infinity|\[object/.test(value), `${path} = "${value}"`);
  } else if (typeof value === 'number') assert.ok(Number.isFinite(value), `${path} is ${value}`);
  else if (Array.isArray(value)) value.forEach((v, i) => assertGerman(v, `${path}[${i}]`));
  else if (value && typeof value === 'object') for (const k in value) if (k !== 'desc') assertGerman(value[k], `${path}.${k}`);
}

// ---------------------------------------------------------------------------------------------
// config contract (what this side relies on)

test('config: three abilities in order, level 1 free, a price for every further level', () => {
  assert.deepEqual(A.order, IDS);
  assert.equal(A.maxLevel, 5);
  assert.deepEqual(abilityIds(), IDS);
  assert.equal(abilityMaxLevel(), 5);
  for (const id of IDS) {
    const d = A[id];
    assert.ok(isAbility(id), id);
    assert.equal(d.costs.length, A.maxLevel, `${id}: costs[L − 1] for every level`);
    assert.equal(d.costs[0], 0, `${id}: level 1 is free`);
    for (let l = 1; l < d.costs.length; l++) assert.ok(d.costs[l] > d.costs[l - 1], `${id}: level ${l + 1} costs more`);
    for (const k of ['name', 'short', 'desc', 'color', 'icon']) assert.equal(typeof d[k], 'string', `${id}.${k}`);
    assert.ok(Number.isFinite(d.cooldownPerLevel) && d.cooldownPerLevel < 0 && Number.isFinite(d.damagePerLevel) && d.damagePerLevel > 0);
  }
  for (const id of ['laser', 'order', 'maxLevel', '', null, undefined, 3, '__proto__']) assert.equal(isAbility(id), false, String(id));
});

// ---------------------------------------------------------------------------------------------
// profile

test('profile: abilities default to level 1 each, right after the Kernboost field', () => {
  const p = fresh();
  assert.deepEqual(p.abilities, BASE);
  assert.deepEqual(Object.keys(p.abilities), IDS, 'config order');
  const keys = Object.keys(p);
  assert.equal(keys.indexOf('abilities'), keys.indexOf('overclock') + 1);
  assert.ok(PROFILE_VERSION >= 3, 'Phase 9 bumped the version (step 2 → 3, ARCHITECTURE §26); 2.1 is version 4');
  assert.equal(p.version, PROFILE_VERSION);
  assert.notEqual(fresh().abilities, p.abilities, 'every profile gets its own object');
  assert.deepEqual(load(p), p, 'a default profile survives the normalisation unchanged');
});

test('profile: old saves without the field get level 1 each (v2, v1 migration, stage-1 import)', () => {
  const v2 = clone(fresh());
  delete v2.abilities;
  assert.deepEqual(load(v2).abilities, BASE);
  assert.deepEqual(migrateProfile({ version: 1, credits: 500, upgrades: { hp: 2 } }, 1, { now: NOW }).abilities, BASE);
  assert.deepEqual(migrateProfile({ settings: { music: false } }, 0, { now: NOW }).abilities, BASE);
  assert.deepEqual(normalizeProfile(null).abilities, BASE);
  // through the real storage: a 1.x save (no abilities) loads with level 1 and is written back with it
  const backend = memoryBackend();
  const old = clone(fresh());
  delete old.abilities;
  old.credits = 1234;
  backend.setItem(SAVE_KEY, JSON.stringify(old));
  const storage = createProfileStorage({ backend, now: NOW, debounceMs: 0 });
  const { data, source } = storage.load();
  assert.equal(source, 'main');
  assert.deepEqual(data.abilities, BASE);
  assert.equal(data.credits, 1234);
  data.abilities.dash = 3;
  assert.equal(storage.save(data), true);
  assert.deepEqual(JSON.parse(backend.getItem(SAVE_KEY)).abilities, { nova: 1, dash: 3, storm: 1 });
  assert.deepEqual(createProfileStorage({ backend, now: NOW }).load().data.abilities, { nova: 1, dash: 3, storm: 1 });
});

test('profile: broken ability levels become integers 1..maxLevel, unknown ids are dropped', () => {
  const ab = (v) => load({ version: 2, abilities: v }).abilities;
  assert.deepEqual(ab({ nova: 3, dash: 5, storm: 2 }), { nova: 3, dash: 5, storm: 2 });
  assert.deepEqual(ab({ nova: 'x', dash: -3, storm: 99 }), { nova: 1, dash: 1, storm: 5 }, 'NaN / below 1 → 1, above max → max');
  assert.deepEqual(ab({ nova: 3.7, dash: '4', storm: 0 }), { nova: 3, dash: 4, storm: 1 }, 'floored, numeric strings read, 0 → 1');
  assert.deepEqual(ab({ nova: null, dash: true, storm: Infinity }), BASE);
  assert.deepEqual(ab({ nova: 2, laser: 4, __proto__: { storm: 5 } }), { nova: 2, dash: 1, storm: 1 }, 'unknown ids dropped');
  assert.deepEqual(ab(JSON.parse('{"__proto__": {"nova": 5}, "constructor": 3, "dash": 2}')), { nova: 1, dash: 2, storm: 1 });
  for (const bad of [null, 'nova', 42, [3, 3, 3], true]) assert.deepEqual(ab(bad), BASE, JSON.stringify(bad));
  assert.deepEqual(Object.keys(ab({ storm: 2, laser: 1, nova: 4 })), IDS, 'config order, nothing else');
  const twice = load(load({ version: 2, abilities: { nova: '2', dash: 9 } }));
  assert.deepEqual(twice.abilities, { nova: 2, dash: 5, storm: 1 }, 'idempotent');
});

test('profile: a future save keeps levels above today\'s maximum and ability ids this build does not know', () => {
  const p = load({ version: PROFILE_VERSION + 1, abilities: { nova: 7, dash: 2, storm: 'x', laser: 4, shield: 0, 'bad key!': 3, __proto__: { x: 1 } } });
  assert.equal(p.version, PROFILE_VERSION + 1);
  assert.deepEqual(p.abilities, { nova: 7, dash: 2, storm: 1, laser: 4 }, 'level 0 and unsafe keys are not kept');
  // readers clamp: this build plays NOVA at its own max and sells nothing above it
  assert.equal(abilityLevel(p, 'nova'), A.maxLevel);
  assert.equal(abilityCost(p, 'nova'), null);
  assert.equal(canBuyAbility(p, 'nova').reason, 'max');
  assert.equal(abilityLevel(p, 'laser'), 0, 'an unknown id is no ability of this build');
  assert.deepEqual(computeMetaBonuses(p).abilities, { nova: 5, dash: 2, storm: 1 });
  assert.deepEqual(load(p).abilities, p.abilities, 'survives our next save');
  assert.equal(load({ version: 99, abilities: { nova: 1e9 } }).abilities.nova, 99, 'sanity cap like the upgrade levels');
});

// ---------------------------------------------------------------------------------------------
// shop logic

test('shop: level, price of the next level, and the buy reasons of upgrades (credits, max, unknown)', () => {
  const p = fresh();
  for (const id of IDS) {
    assert.equal(abilityLevel(p, id), 1);
    assert.equal(abilityCost(p, id), A[id].costs[1], `${id}: level 2 costs costs[1]`);
    assert.deepEqual(canBuyAbility(p, id), { ok: false, reason: 'credits', cost: A[id].costs[1] });
    assert.deepEqual(buyAbility(p, id), { ok: false, reason: 'credits', cost: A[id].costs[1], level: 1 });
  }
  assert.equal(p.credits, 0);
  assert.deepEqual(p.abilities, BASE, 'a refused buy changes nothing');
  for (const [prof, id] of [[p, 'laser'], [p, ''], [p, undefined], [null, 'nova'], ['x', 'nova']]) {
    assert.deepEqual(canBuyAbility(prof, id), { ok: false, reason: 'unknown', cost: null });
  }
  assert.deepEqual(buyAbility(p, 'laser'), { ok: false, reason: 'unknown', cost: null, level: 0 });
  assert.deepEqual(buyAbility(null, 'nova'), { ok: false, reason: 'unknown', cost: null, level: 1 });
  assert.deepEqual(buy(p, 'ability', 'laser'), { ok: false, reason: 'unknown', cost: null, level: 0 });
  // readers tolerate non-normalised profiles
  assert.equal(abilityLevel({}, 'nova'), 1);
  assert.equal(abilityLevel({ abilities: { nova: 50 } }, 'nova'), A.maxLevel);
  assert.equal(abilityLevel({ abilities: { nova: 0 } }, 'nova'), 1);
  assert.equal(abilityLevel({ abilities: { nova: '3' } }, 'nova'), 3);
  assert.equal(abilityLevel({ abilities: 'x' }, 'dash'), 1);
  assert.equal(abilityCost(null, 'storm'), A.storm.costs[1]);
  assert.equal(abilityCost(p, 'laser'), null);
});

test('shop: buying levels 2…5 with credits, through buyAbility and buy(profile, \'ability\', id)', () => {
  for (const id of IDS) {
    const p = fresh();
    const costs = A[id].costs;
    const total = costs.reduce((s, c) => s + c, 0);
    p.credits = total + 7;
    for (let level = 2; level <= A.maxLevel; level++) {
      const before = p.credits;
      assert.deepEqual(canBuyAbility(p, id), { ok: true, reason: null, cost: costs[level - 1] });
      const res = level % 2 ? buy(p, 'ability', id) : buyAbility(p, id);
      assert.deepEqual(res, { ok: true, reason: null, cost: costs[level - 1], level }, `${id} → level ${level}`);
      assert.equal(p.credits, before - costs[level - 1]);
      assert.equal(p.abilities[id], level);
      assert.equal(abilityLevel(p, id), level);
    }
    assert.equal(p.credits, 7, `${id}: exactly the sum of the prices`);
    assert.equal(abilityCost(p, id), null, 'null at max');
    assert.deepEqual(canBuyAbility(p, id), { ok: false, reason: 'max', cost: null });
    assert.deepEqual(buyAbility(p, id), { ok: false, reason: 'max', cost: null, level: A.maxLevel });
    assert.equal(p.credits, 7);
    for (const other of IDS) if (other !== id) assert.equal(p.abilities[other], 1, 'the others stay at level 1');
  }
  // exactly enough is enough, one credit less is not; a profile without the field gets it on purchase
  const q = { credits: A.dash.costs[1] - 1, zoneBest: [{ cleared: true }, { cleared: true }] }; // DASH: SYNTH-WÜSTE beaten
  assert.equal(buyAbility(q, 'dash').reason, 'credits');
  q.credits++;
  assert.deepEqual(buyAbility(q, 'dash'), { ok: true, reason: null, cost: A.dash.costs[1], level: 2 });
  assert.deepEqual(q.abilities, { dash: 2 });
  assert.equal(q.credits, 0);
  assert.equal(buyAbility(q, 'dash').reason, 'credits');
  assert.deepEqual(load({ version: 2, ...q }).abilities, { nova: 1, dash: 2, storm: 1 });
});

test('shop: computeMetaBonuses().abilities carries the levels (the simulation reads opts.meta.abilities)', () => {
  const p = fresh();
  const base = computeMetaBonuses(p);
  assert.deepEqual(base.abilities, BASE);
  assert.deepEqual(Object.keys(base.abilities), IDS);
  assert.deepEqual(abilityLevels(p), BASE);
  p.credits = 1e6;
  buyAbility(p, 'nova');
  buyAbility(p, 'nova');
  buyAbility(p, 'storm');
  const m = computeMetaBonuses(p);
  assert.deepEqual(m.abilities, { nova: 3, dash: 1, storm: 2 });
  const { abilities: _a, ...rest } = m;
  const { abilities: _b, ...restBase } = base;
  assert.deepEqual(rest, restBase, 'ability levels are no stat bonus: add / pct / rerolls … unchanged');
  p.abilities = { nova: 77, dash: 'x', storm: -1, laser: 3 };
  assert.deepEqual(computeMetaBonuses(p).abilities, { nova: 5, dash: 1, storm: 1 }, 'clamped, unknown ids ignored');
  assert.deepEqual(computeMetaBonuses(null).abilities, BASE);
  assert.notEqual(computeMetaBonuses(p).abilities, computeMetaBonuses(p).abilities, 'a fresh object every call');
});

test('Kernboost: ability levels never count as shop upgrades – the unlock rule is unchanged', () => {
  const total = Object.keys(CONFIG.shop.upgrades).length;
  const p = fresh();
  p.abilities = { nova: 5, dash: 5, storm: 5 };
  assert.deepEqual(upgradesMaxed(p), { done: 0, total }, 'only CONFIG.shop.upgrades count');
  assert.equal(overclockUnlocked(p), false, 'maxed abilities unlock nothing');
  p.credits = 1e6;
  assert.equal(buy(p, 'overclock').reason, 'locked');
  const q = maxedShop(); // every upgrade maxed, abilities at level 1
  assert.deepEqual(q.abilities, BASE);
  assert.deepEqual(upgradesMaxed(q), { done: total, total });
  assert.equal(overclockUnlocked(q), true, 'level-1 abilities do not hold the Kernboost back');
  q.credits = 1e6;
  assert.equal(buyOverclock(q).ok, true);
  assert.equal(buyAbility(q, 'storm').ok, true);
  assert.equal(overclockUnlocked(q), true);
  // the same profile without the field (a 1.x save) unlocks the same way
  const r = maxedShop();
  delete r.abilities;
  assert.equal(overclockUnlocked(r), true);
  // and buying an upgrade level still works as before
  const s = fresh();
  s.credits = 1e6;
  assert.equal(buyUpgrade(s, 'hp').ok, true);
  assert.deepEqual(s.abilities, BASE);
  // 2.0.4 (guard for later updates, the user's question about new weapons): arsenal weapons and runners
  // never count either – a new weapon can never lock or unlock Kernboost
  const w = fresh();
  w.weapons = Object.keys(CONFIG.weapons).filter((id) => CONFIG.weapons[id].unlock > 0);
  w.characters = Object.keys(CONFIG.characters);
  w.credits = 1e6;
  assert.ok(w.weapons.length > 0);
  assert.deepEqual(upgradesMaxed(w), { done: 0, total });
  assert.equal(overclockUnlocked(w), false);
  assert.equal(buy(w, 'overclock').reason, 'locked');
});

test('shop badge: countAffordable keeps its meaning, the menu dot adds the affordable ability levels', () => {
  const rich = maxedShop();
  rich.overclock = overclockMaxLevel();
  rich.credits = 1e6;
  assert.equal(countAffordable(rich), 0, 'countAffordable: upgrades, runners, arsenal, Kernboost – no abilities');
  assert.equal(countAffordableAbilities(rich), 3);
  assert.equal(menuModel(rich, NOW).shopBadge, 3, 'the SHOP dot points at the SPEZIAL tab');
  rich.abilities = { nova: 5, dash: 2, storm: 5 };
  assert.equal(countAffordableAbilities(rich), 1);
  assert.equal(menuModel(rich, NOW).shopBadge, 1);
  rich.abilities.dash = 5;
  assert.equal(menuModel(rich, NOW).shopBadge, 0);
  const p = fresh();
  p.credits = A.dash.costs[1]; // the cheapest level 2
  assert.equal(countAffordableAbilities(p), 1);
  assert.equal(menuModel(p, NOW).shopBadge, countAffordable(p) + 1);
  p.credits = 0;
  assert.equal(countAffordableAbilities(p), 0);
  assert.equal(countAffordableAbilities(null), 0);
});

// ---------------------------------------------------------------------------------------------
// views

/** Expected effect lines from the config formula (independent of views.js). */
function expectedEffects(id, level) {
  const d = A[id];
  const cd = (l) => fmtNum(d.cooldown * (1 + d.cooldownPerLevel * (l - 1)), 1) + ' s';
  const dmg = (l) => '+' + Math.round(d.damagePerLevel * (l - 1) * 100) + ' %';
  if (level >= A.maxLevel) return ['Abklingzeit ' + cd(level), 'Schaden ' + dmg(level), d.master.name + ': ' + d.master.text];
  const base = ['Abklingzeit ' + cd(level) + ' → ' + cd(level + 1), 'Schaden ' + dmg(level) + ' → ' + dmg(level + 1)] // 2.0.1: level 1 too ('+0 % → +20 %');
  return level + 1 === A.maxLevel ? base.concat('Stufe ' + A.maxLevel + ': ' + d.master.name) : base; // 2.0 QA: the master effect
}

test('views: abilityEffects compares this level with the next one, German number format', () => {
  assert.deepEqual(abilityEffects('nova', 1), ['Abklingzeit 14 s → 12,9 s', 'Schaden +0 % → +20 %']);
  assert.deepEqual(abilityEffects('nova', 2), ['Abklingzeit 12,9 s → 11,8 s', 'Schaden +20 % → +40 %']);
  assert.deepEqual(abilityEffects('nova', 5), ['Abklingzeit 9,5 s', 'Schaden +80 %', 'Nachbeben: eine zweite Druckwelle folgt'], 'at max: what this level does, with its master effect');
  assert.deepEqual(abilityEffects('dash', 1), ['Abklingzeit 6 s → 5,6 s', 'Schaden +0 % → +20 %']);
  assert.deepEqual(abilityEffects('storm', 4), ['Abklingzeit 25,3 s → 23 s', 'Schaden +60 % → +80 %', 'Stufe 5: Kollaps'], 'the level before announces the master effect');
  assert.deepEqual(abilityEffects('dash', 5).slice(-1), ['Phantomschlag: Schockwelle am Ziel']);
  for (const id of IDS) {
    for (let l = 1; l <= A.maxLevel; l++) {
      assert.deepEqual(abilityEffects(id, l), expectedEffects(id, l), `${id} level ${l}`);
      assertGerman(abilityEffects(id, l), `${id}[${l}]`);
    }
  }
  assert.deepEqual(abilityEffects('nova', 99), abilityEffects('nova', 5), 'clamped');
  assert.deepEqual(abilityEffects('nova', NaN), abilityEffects('nova', 1));
  assert.deepEqual(abilityEffects('nova', 0), abilityEffects('nova', 1));
  assert.deepEqual(abilityEffects('laser', 1), []);
});

test('views: shopModel.abilities – the SPEZIAL tab entries in config order', () => {
  const p = fresh();
  p.credits = 4000;
  const before = clone(p);
  const s = shopModel(p, null, NOW);
  assert.deepEqual(p, before, 'views never mutate the profile');
  assert.deepEqual(s.abilities.map((a) => a.id), IDS);
  assert.deepEqual(Object.keys(s.abilities[0]), [
    'id', 'name', 'short', 'desc', 'color', 'icon', 'level', 'maxLevel', 'cost', 'costText', 'affordable', 'missing', 'missingText', 'effects', 'locked', 'lockText',
  ]);
  const [nova, dash, storm] = s.abilities;
  assert.deepEqual(
    [nova.name, nova.short, nova.desc, nova.color, nova.icon, nova.level, nova.maxLevel],
    [A.nova.name, A.nova.short, A.nova.desc, A.nova.color, A.nova.icon, 1, 5],
  );
  assert.deepEqual([nova.cost, nova.costText, nova.affordable, nova.missing, nova.missingText], [3000, '3.000', true, 0, '0']);
  assert.deepEqual([dash.cost, dash.affordable, dash.missing], [2500, true, 0]);
  assert.deepEqual([storm.cost, storm.costText, storm.affordable, storm.missing, storm.missingText], [5000, '5.000', false, 1000, '1.000']);
  assert.deepEqual(nova.effects, ['Abklingzeit 14 s → 12,9 s', 'Schaden +0 % → +20 %']);
  assert.deepEqual(storm.effects, ['Abklingzeit 32 s → 29,8 s', 'Schaden +0 % → +20 %']);
  assertGerman(s.abilities);

  p.credits = 30000;
  p.abilities = { nova: 5, dash: 3, storm: 4 };
  const t = shopModel(p, null, NOW).abilities;
  assert.deepEqual([t[0].level, t[0].cost, t[0].costText, t[0].affordable, t[0].missing], [5, null, 'MAX', false, 0], 'MAX');
  assert.deepEqual(t[0].effects, ['Abklingzeit 9,5 s', 'Schaden +80 %', 'Nachbeben: eine zweite Druckwelle folgt']);
  assert.deepEqual([t[1].level, t[1].cost, t[1].affordable], [3, A.dash.costs[3], true]);
  assert.deepEqual(t[1].effects, ['Abklingzeit 5,3 s → 4,9 s', 'Schaden +40 % → +60 %']);
  assert.deepEqual([t[2].level, t[2].cost, t[2].costText, t[2].affordable, t[2].missing, t[2].missingText], [4, 70000, '70.000', false, 40000, '40.000']);
  assertGerman(t);
  // after a purchase the model shows the new level (what the shop screen diffs for its feedback)
  assert.equal(buy(p, 'ability', 'dash').ok, true);
  const u = shopModel(p, null, NOW).abilities[1];
  assert.deepEqual([u.level, u.cost, u.effects[0]], [4, A.dash.costs[4], 'Abklingzeit 4,9 s → 4,6 s']);
  // a 1.x save without the field
  const old = clone(fresh());
  delete old.abilities;
  assert.deepEqual(shopModel(old, null, NOW).abilities.map((a) => [a.level, a.cost]), IDS.map((id) => [1, A[id].costs[1]]));
  assert.deepEqual(shopModel(null).abilities.map((a) => a.level), [1, 1, 1]);
});

// ---------------------------------------------------------------------------------------------
// UI side: the normaliser and icons of the SPEZIAL tab

test('ui: normAbility never trusts the shape; the three icons exist', () => {
  const p = fresh();
  p.credits = 9000;
  const m = shopModel(p, null, NOW).abilities.map(normAbility);
  assert.deepEqual(m[0], {
    id: 'nova', name: 'NEON NOVA', short: 'NOVA', desc: m[0].desc, color: A.nova.color, icon: 'nova',
    level: 1, maxLevel: 5, cost: 3000, affordable: true, locked: false, lockText: null, effects: ['Abklingzeit 14 s → 12,9 s', 'Schaden +0\u00a0% → +20\u00a0%'],
  });
  assert.equal(m[0].desc.replace(/ /g, ' '), A.nova.desc);
  const odd = normAbility({ id: 'x', level: 9, maxLevel: 3, cost: 500, affordable: true, effects: ['a', 3, '', null, 'b', 'c', 'd', 'e'] });
  assert.deepEqual([odd.level, odd.cost, odd.affordable, odd.effects], [3, null, false, ['a', 'b', 'c', 'd']], 'at max no price; at most 4 lines');
  const empty = normAbility(null, 2);
  assert.deepEqual([empty.id, empty.name, empty.level, empty.maxLevel, empty.cost, empty.affordable, empty.effects, empty.color], ['a2', 'A2', 1, 1, null, false, [], '#3ef6ff']);
  assert.equal(normAbility({ id: 'nova', level: 2, maxLevel: 5, cost: 'x', affordable: true }).cost, null);
  assert.equal(normAbility({ id: 'nova', color: 'red;}' }).color, '#3ef6ff');
  for (const id of IDS) {
    assert.ok(hasIcon(A[id].icon), `icon ${A[id].icon}`);
    const svg = icon(A[id].icon, A[id].color);
    assert.match(svg, new RegExp(`class="vr-icon i-${A[id].icon}"`), 'its own glyph, not the fallback');
    assert.ok(!/NaN|undefined/.test(svg), svg);
  }
  assert.ok(hasIcon('nova') && hasIcon('dash') && hasIcon('storm'));
});

test('unlock through progress (2.0, user decision): NOVA after NEON-DISTRIKT, DASH after SYNTH-WÜSTE, STORM after VOID-KERN', async () => {
  const S = await import('../src/meta/shop.js');
  const sim = await import('../src/game/index.js');
  const { applyRunResult } = await import('../src/meta/progression.js');
  assert.deepEqual(IDS.map((id) => A[id].unlockZone), [0, 1, 2]);
  // a new player: everything locked, the way to get it in the shop, no purchase possible
  const p = defaultProfile(NOW);
  p.credits = 1e6;
  assert.deepEqual(S.lockedAbilities(p), ['nova', 'dash', 'storm']);
  assert.deepEqual(IDS.map((id) => S.abilityUnlocked(p, id)), [false, false, false]);
  assert.equal(S.abilityUnlockText(p, 'nova'), 'Besiege den Boss von ' + CONFIG.zones[0].name);
  assert.equal(S.canBuyAbility(p, 'nova').reason, 'locked');
  assert.equal(S.buyAbility(p, 'nova').ok, false);
  assert.equal(S.countAffordableAbilities(p), 0, 'no shop dot for a locked ability');
  const rows = shopModel(p, null, NOW).abilities;
  assert.deepEqual(rows.map((r) => [r.locked, r.affordable]), [[true, false], [true, false], [true, false]]);
  assert.deepEqual(rows.map((r) => normAbility(r).lockText.replace(/ /g, ' ')), CONFIG.zones.slice(0, 3).map((z) => 'Besiege den Boss von ' + z.name));
  // zone by zone
  p.zoneBest[0].cleared = true;
  assert.deepEqual(S.lockedAbilities(p), ['dash', 'storm']);
  assert.equal(S.abilityUnlockText(p, 'nova'), null);
  assert.equal(S.canBuyAbility(p, 'nova').ok, true);
  p.zoneBest[1].cleared = true;
  p.zoneBest[2].cleared = true;
  assert.deepEqual(S.lockedAbilities(p), []);
  // the run: a locked ability has level 0, is never ready, and the bot / a key press cannot fire it
  const w = sim.createWorld({ seed: 'lock', zoneIndex: 0, lockedAbilities: ['dash', 'storm'] });
  assert.deepEqual([w.abilities.nova.level, w.abilities.dash.level, w.abilities.storm.level], [1, 0, 0]);
  assert.equal(sim.abilityReady(w, 'nova'), true);
  assert.equal(sim.abilityReady(w, 'dash'), false);
  assert.equal(sim.useAbility(w, 'storm'), false);
  const all = sim.createWorld({ seed: 'lock', zoneIndex: 0 });
  assert.deepEqual([all.abilities.nova.level, all.abilities.dash.level, all.abilities.storm.level], [1, 1, 1], 'headless runs: all three');
  // the results: the first win against the NEON-DISTRIKT boss announces NEON NOVA
  const q = defaultProfile(NOW);
  const summary = { runId: 'unlock-1', outcome: 'extracted', time: 330, kills: 900, level: 20, credits: 400, creditsKept: 400, retention: 1, heat: 0, zoneIndex: 0, characterId: 'vex', bossKilled: true, zoneCleared: true, miniBossKills: 2, weapons: [], passives: {}, evolutions: [], enemyKills: {} };
  const r = applyRunResult(q, summary, { now: NOW });
  assert.equal(q.zoneBest[0].cleared, true);
  assert.deepEqual(r.abilitiesUnlocked.map((a) => a.id), ['nova']);
  assert.equal(r.abilitiesUnlocked[0].name, A.nova.name);
  const again = applyRunResult(q, { ...summary, runId: 'unlock-2' }, { now: NOW + 1000 });
  assert.deepEqual(again.abilitiesUnlocked, [], 'announced once');
});

test('2.0.1: the daily gives everyone all three special abilities at level 1 – the same start for all', async () => {
  const S = await import('../src/meta/shop.js');
  const sim = await import('../src/game/index.js');
  const fresh = defaultProfile(0);
  assert.deepEqual(S.lockedAbilities(fresh), ['nova', 'dash', 'storm'], 'a new player has none in normal runs');
  assert.deepEqual(S.runLockedAbilities(fresh, false), ['nova', 'dash', 'storm']);
  assert.deepEqual(S.runLockedAbilities(fresh, true), [], 'but all three in the daily');
  const veteran = defaultProfile(0);
  for (const z of [0, 1, 2]) veteran.zoneBest[z] = { time: 300, credits: 100, cleared: true, extractions: 0, extractHeat: 0 };
  veteran.abilities = { nova: 5, dash: 5, storm: 5 };
  assert.deepEqual(S.runLockedAbilities(veteran, true), []);
  // the daily plays level 1 (meta null), so a new player and a veteran start the same
  const a = sim.createWorld({ seed: 'daily-same', daily: true, meta: null, lockedAbilities: S.runLockedAbilities(fresh, true) });
  const b = sim.createWorld({ seed: 'daily-same', daily: true, meta: null, lockedAbilities: S.runLockedAbilities(veteran, true) });
  for (const id of ['nova', 'dash', 'storm']) {
    assert.equal(a.abilities[id].level, 1, `${id}: level 1 for the new player`);
    assert.equal(b.abilities[id].level, 1, `${id}: level 1 for the veteran`);
  }
});
