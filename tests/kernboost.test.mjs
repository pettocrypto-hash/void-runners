// 2.0.4 (the user's question of 04.12.2026: what happens to players who already started Kernboost when a
// later update brings new upgrades?): whoever had Kernboost keeps it for good – the rule of the user's
// decision of 02.12.2026 (profile.overclockOpen), now without its gap. The flag used to be written only
// when a save was loaded: a player who bought the last upgrade level and maybe Kernboost levels in one
// session, and whose app then updated to a version with a new upgrade before it was opened again, found
// Kernboost locked. Now the purchase that completes the shop writes the flag at once, buyOverclock writes
// it, a bought level counts as proof, and a guard makes the first version with a new upgrade (or a higher
// maxLevel) bump the profile version with a migration step for the saves of the version before.
// Weapons, special abilities, runners and skins never count for the unlock.
// Own file: the tests add an upgrade to CONFIG for a while (always taken out again in finally).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CONFIG } from '../src/config.js';
import { PROFILE_VERSION, SAVE_KEY, UPGRADES_112, createProfileStorage, defaultProfile, migrateProfile, normalizeProfile } from '../src/meta/profile.js';
// a namespace import: on the code before 2.0.4 only the test of the new function fails, not the file
import * as S from '../src/meta/shop.js';
import { shopModel } from '../src/meta/views.js';
import { installDom } from './fake-dom.mjs';

const NOW = Date.UTC(2026, 11, 4, 12);
const clone = (v) => JSON.parse(JSON.stringify(v));
const near = (a, b) => Math.abs(a - b) < 1e-9;
const fixture = (name) => JSON.parse(readFileSync(new URL('./fixtures/saves/' + name, import.meta.url), 'utf8'));
const IDS_112 = fixture('ids-1.1.2.json');

// The shop upgrades (id → maxLevel, in order) of every profile version that had Kernboost. Version 3 =
// 2.0 … 2.0.4, version 4 = 2.1 (mastery and the weekly challenge: the same shop – the step was for the way
// back, not for an upgrade), version 5 = 2.2 (relics). A version that adds an upgrade or raises a maxLevel adds its
// own entry (with the step).
const UPGRADES_20 = { hp: 5, damage: 5, speed: 5, cooldown: 5, magnet: 5, armor: 3, regen: 3, crit: 5, area: 5, xp: 5, credits: 5, luck: 5, retention: 4, reroll: 3, revive: 1, mining: 5, abilityCore: 5, lightningRod: 5, bossBreaker: 5 };
const UPGRADE_SETS = {
  2: IDS_112.upgrades,
  3: UPGRADES_20,
  4: { ...UPGRADES_20 },
  5: { ...UPGRADES_20 }, // 2.2: same shop, the step is for the way back
};

/** Runs fn while CONFIG sells one more upgrade – what a later update would bring. */
function withNewUpgrade(fn) {
  CONFIG.shop.upgrades.zzFuture = { name: 'Test', desc: 'Test', icon: 'cell', color: '#ffffff', maxLevel: 2, cost: [10, 20], mods: { pct: { maxHp: 0.01 } } };
  try {
    return fn();
  } finally {
    delete CONFIG.shop.upgrades.zzFuture;
  }
}

/** A loaded profile with every shop upgrade at its max level. */
function maxedShop() {
  const p = normalizeProfile(defaultProfile(NOW), { now: NOW });
  for (const id in CONFIG.shop.upgrades) p.upgrades[id] = CONFIG.shop.upgrades[id].maxLevel;
  return p;
}

function backendOf(storage) {
  const m = new Map(Object.entries(storage || {}));
  return { map: m, getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
}

test('Kernboost 2.0.4: the purchase that completes the shop writes the unlock at once – an update with a new upgrade before the next start keeps it open', () => {
  const p = normalizeProfile(defaultProfile(NOW), { now: NOW });
  p.credits = 2e6;
  const ids = Object.keys(CONFIG.shop.upgrades);
  const order = [];
  for (const id of ids) for (let l = 0; l < CONFIG.shop.upgrades[id].maxLevel; l++) order.push(id);
  for (const id of order) {
    assert.equal(p.overclockOpen, false, 'not before the last level');
    assert.equal(S.buy(p, 'upgrade', id).ok, true, id);
  }
  assert.equal(p.overclockOpen, true, 'the last level writes it – no load needed');
  // the save as the app wrote it after that purchase; the next start is already the version with a new upgrade
  const saved = clone(p);
  withNewUpgrade(() => {
    const q = migrateProfile(clone(saved), PROFILE_VERSION, { now: NOW });
    assert.equal(q.upgrades.zzFuture, 0, 'the new upgrade starts at 0');
    assert.deepEqual(S.upgradesMaxed(q), { done: ids.length, total: ids.length + 1 });
    assert.equal(S.overclockUnlocked(q), true);
    assert.equal(S.canBuyOverclock(q).ok, true);
    const oc = shopModel(q, null, NOW).overclock;
    assert.deepEqual([oc.unlocked, oc.needText], [true, null]);
  });
});

test('Kernboost 2.0.4: bought levels prove the unlock – a 2.0.0–2.0.3 save that reached the disk without its flag stays open', () => {
  const raw = maxedShop();
  raw.overclock = 2;
  raw.overclockOpen = false; // what 2.0.0–2.0.3 saved when the shop was completed and Kernboost bought in one session
  raw.credits = 1e6;
  withNewUpgrade(() => {
    const backend = backendOf({ [SAVE_KEY]: JSON.stringify(raw) });
    const store = createProfileStorage({ backend, now: () => NOW });
    const q = store.load().data;
    assert.equal(q.overclockOpen, true, 'set while loading');
    assert.equal(S.overclockUnlocked(q), true);
    assert.ok(near(S.computeMetaBonuses(q).pct.damage, 0.34), 'Waffenkalibrierung +30 %, Kernboost 2 × +2 %');
    assert.deepEqual(S.buyOverclock(q), { ok: true, reason: null, cost: S.overclockCost(2), level: 3 });
    assert.equal(store.save(q), true);
    assert.equal(JSON.parse(backend.getItem(SAVE_KEY)).overclockOpen, true, 'written back with the flag');
  });
  // a bought level alone, without loading: Kernboost levels were only ever sold while it was open
  assert.equal(S.overclockUnlocked({ overclock: 1, upgrades: {} }), true);
  assert.equal(S.overclockUnlocked({ overclock: 0, upgrades: {} }), false);
  // the shape of the 2.0 test before 2.0.4: the 16 upgrades of 1.1.2 at max, the three of 2.0 at 0, 5 levels, no flag
  const old = defaultProfile(NOW);
  for (const id of UPGRADES_112) old.upgrades[id] = CONFIG.shop.upgrades[id].maxLevel;
  for (const id of ['abilityCore', 'lightningRod', 'bossBreaker']) delete old.upgrades[id];
  old.overclock = 5;
  old.credits = 1e6;
  delete old.overclockOpen;
  const o = normalizeProfile(clone(old), { now: NOW });
  assert.equal(o.overclockOpen, true);
  assert.ok(near(S.computeMetaBonuses(o).pct.damage, 0.4));
  assert.deepEqual(S.buyOverclock(o), { ok: true, reason: null, cost: S.overclockCost(5), level: 6 });
});

test('Kernboost 2.0.4: buyOverclock and markOverclockOpen write the flag', () => {
  const p = maxedShop();
  p.overclockOpen = false;
  p.credits = 1e6;
  assert.equal(S.buyOverclock(p).ok, true);
  assert.equal(p.overclockOpen, true);
  assert.equal(clone(p).overclockOpen, true, 'part of the save');
  const q = maxedShop();
  q.overclockOpen = false;
  assert.equal(S.markOverclockOpen(q), true, 'newly set');
  assert.equal(q.overclockOpen, true);
  assert.equal(S.markOverclockOpen(q), false, 'already set');
  const fresh = defaultProfile(NOW);
  assert.equal(S.markOverclockOpen(fresh), false, 'not unlocked: nothing written');
  assert.equal(fresh.overclockOpen, false);
  assert.equal(S.markOverclockOpen(null), false);
});

test('Kernboost 2.0.4 (guard): nobody who had it loses it – through a save, a load and an update with a new upgrade', () => {
  const fromFixture = (name) => {
    const fx = fixture(name);
    const raw = JSON.parse(fx.storage[SAVE_KEY]);
    return migrateProfile(raw, raw.version, { now: NOW });
  };
  const veteran = defaultProfile(NOW); // a 1.1.2 player who had Kernboost: the three new upgrades at 0
  for (const id of UPGRADES_112) veteran.upgrades[id] = CONFIG.shop.upgrades[id].maxLevel;
  veteran.overclockOpen = true;
  const short = maxedShop();
  short.upgrades.mining -= 1;
  const flagOnly = defaultProfile(NOW);
  flagOnly.overclockOpen = true;
  const levelsOnly = defaultProfile(NOW);
  levelsOnly.overclock = 3;
  const cases = {
    fresh: fromFixture('fresh.json'),
    mid: fromFixture('mid.json'),
    late: fromFixture('late.json'),
    rollback: fromFixture('rollback.json'),
    new: defaultProfile(NOW),
    maxed: maxedShop(),
    short,
    flagOnly,
    levelsOnly,
    veteran,
  };
  for (const [name, p] of Object.entries(cases)) {
    const m = S.upgradesMaxed(p);
    const before = p.overclockOpen === true || (m.total > 0 && m.done === m.total); // the rule of 2.0.3
    if (before) assert.equal(S.overclockUnlocked(p), true, name + ': open under the old rule, open now');
    if (!S.overclockUnlocked(p)) continue;
    const loaded = normalizeProfile(clone(p), { now: NOW });
    assert.equal(S.overclockUnlocked(loaded), true, name + ': after a save and a load');
    withNewUpgrade(() => {
      const next = migrateProfile(clone(loaded), PROFILE_VERSION, { now: NOW });
      assert.equal(S.overclockUnlocked(next), true, name + ': after an update with a new upgrade');
    });
  }
  assert.equal(S.overclockUnlocked(cases.short), false, 'one level short of a complete shop: still locked – the rule is not "always open"');
  assert.equal(S.overclockUnlocked(cases.new), false);
  assert.equal(S.overclockUnlocked(cases.late), true, 'the 1.1.2 career with Kernboost levels');
});

test('Kernboost 2.0.4 (guard): the shop upgrades are the set of this profile version – a new one needs a version step for Kernboost', () => {
  const now = Object.fromEntries(Object.entries(CONFIG.shop.upgrades).map(([id, d]) => [id, d.maxLevel]));
  assert.deepEqual(
    Object.entries(now),
    Object.entries(UPGRADE_SETS[PROFILE_VERSION]),
    'A new shop upgrade or a higher maxLevel: PROFILE_VERSION + 1, freeze the old set (with its levels) in profile.js, ' +
      'add the migration step that sets overclockOpen for every save that had all of them at max, and add the set here – ARCHITECTURE §26',
  );
  // every older version with Kernboost: a save with all of its upgrades at their level opens it on the way up, one level less does not
  for (const [v, set] of Object.entries(UPGRADE_SETS)) {
    if (Number(v) >= PROFILE_VERSION) continue;
    const save = (short) => {
      const raw = defaultProfile(NOW);
      raw.version = Number(v);
      raw.upgrades = { ...set };
      if (short) raw.upgrades[Object.keys(set)[0]] -= 1;
      raw.overclock = 0;
      delete raw.overclockOpen;
      return migrateProfile(clone(raw), Number(v), { now: NOW });
    };
    assert.equal(S.overclockUnlocked(save(false)), true, 'version ' + v + ': complete shop → open');
    assert.equal(save(false).overclockOpen, true, 'version ' + v + ': written into the save');
    assert.equal(S.overclockUnlocked(save(true)), false, 'version ' + v + ': one level short → locked');
  }
  // the way back: a newer build's save keeps its unknown upgrade and the flag
  const newer = maxedShop();
  newer.version = PROFILE_VERSION + 1;
  newer.upgrades.zzNew = 3;
  newer.overclock = 4;
  newer.overclockOpen = true;
  const back = normalizeProfile(clone(newer), { now: NOW });
  assert.deepEqual([back.upgrades.zzNew, back.overclockOpen, S.overclockUnlocked(back)], [3, true, true]);
});

test('Kernboost 2.0.4: the locked card says it stays unlocked once unlocked – the open card does not', async () => {
  const dom = installDom();
  try {
    const { createUI } = await import('../src/ui/ui.js');
    const root = dom.document.createElement('div');
    dom.document.body.appendChild(root);
    const ui = createUI(root, { config: CONFIG, onSfx: () => {} });
    const KEEP = 'Einmal freigeschaltet, immer freigeschaltet – auch wenn neue Upgrades kommen.';
    const total = Object.keys(CONFIG.shop.upgrades).length;
    const show = (p) => {
      ui.showShop(shopModel(p, undefined, NOW), { tab: 'upgrades', armMs: 0, onBuy: () => null, onClose: () => {} });
      const card = root.querySelector('.vr-oc');
      const out = { locked: card.classList.contains('is-locked'), text: card.textContent, buy: !!card.querySelector('[data-buy]') };
      ui.hideShop();
      dom.advance(2000); // its leave fade (fake clock)
      return out;
    };
    const locked = show(defaultProfile(NOW));
    assert.equal(locked.locked, true);
    assert.ok(locked.text.includes(`Alle Upgrades auf Max: 0/${total}`), locked.text);
    assert.ok(locked.text.includes(KEEP), locked.text);
    const vet = defaultProfile(NOW);
    for (const id of UPGRADES_112) vet.upgrades[id] = CONFIG.shop.upgrades[id].maxLevel;
    vet.overclockOpen = true;
    vet.overclock = 3;
    vet.credits = 5e6;
    const open = show(vet);
    assert.deepEqual([open.locked, open.buy], [false, true]);
    assert.ok(open.text.includes(`Stufe 3/${CONFIG.shop.overclock.maxLevel}`), open.text);
    assert.ok(!open.text.includes(KEEP), 'only the locked card explains it');
    root.remove();
  } finally {
    dom.restore();
  }
});

test('Kernboost 2.0.4: the dev command that maxes the shop writes the unlock too (main.js debugMaxUpgrades)', () => {
  // 2.0.4 review: the fix in main.js had no test; main.js is not loaded by any Node test, so read its source
  const src = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  const at = src.indexOf('\nfunction debugMaxUpgrades(');
  assert.ok(at >= 0, 'debugMaxUpgrades found');
  const fn = src.slice(at, src.indexOf('\n}\n', at) + 2);
  assert.match(fn, /metaCall\('shop', 'markOverclockOpen', profile\)/);
});
