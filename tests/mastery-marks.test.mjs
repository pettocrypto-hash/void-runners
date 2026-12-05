// Mastery part 2 (PLAN-2.1.md §3, ARCHITECTURE §35): a weapon's mastery mark I–X at its symbol outside the
// mastery window – level-up / chest cards, the results list, the collection book and the shop's arsenal.
// The level comes from meta/mastery.js (weaponMasteryMark) through the view models (views.weaponMarksModel,
// ShopModel.weapons[i].mastery, collectionView's weapon entries), ui/models.js normalizes it and ONE helper
// (ui/dom.js masteryMarkHtml) renders it. Cosmetic only: nothing is stored, the simulation never sees it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CONFIG } from '../src/config.js';
import * as M from '../src/meta/mastery.js';
import * as V from '../src/meta/views.js';
import { collectionView } from '../src/meta/collection.js';
import { arsenalWeaponIds } from '../src/meta/shop.js';
import { defaultProfile, normalizeProfile } from '../src/meta/profile.js';
import { normCollection, normWeapon, normWeaponMark, normWeaponMarks } from '../src/ui/models.js';
import { masteryMarkHtml, masteryMarkLabel } from '../src/ui/dom.js';
import { cardHtml } from '../src/ui/screens/levelup.js';
import { weaponsHtml } from '../src/ui/screens/results.js';
import { entryHtml } from '../src/ui/screens/collection.js';
import { weaponRow } from '../src/ui/screens/shop.js';
import { createDocument, installDom } from './fake-dom.mjs';

const NOW = Date.UTC(2026, 11, 9, 12);
const src = (rel) => readFileSync(new URL('../' + rel, import.meta.url), 'utf8');
const fresh = () => normalizeProfile(defaultProfile(NOW), { now: NOW });
const ARSENAL = arsenalWeaponIds();
const A1 = ARSENAL[0];
const A2 = ARSENAL[1];
const XSS = '<img src=x onerror=1>';

/** A profile with this mastery XP per weapon; every weapon seen in the collection, the arsenal owned. */
function withXp(weapons = {}) {
  const p = fresh();
  p.mastery = { runners: {}, weapons: { ...weapons } };
  p.weapons = [...ARSENAL];
  for (const id of Object.keys(CONFIG.weapons)) p.collection.weapons[id] = true;
  return p;
}

const BROKEN = [null, undefined, 'junk', 7, [], { weapons: null }, { weapons: 'x' }, { weapons: { plasma: 'many', [A1]: NaN, [A2]: -5 } }];
const count = (html) => (html.match(/class="vr-mm/g) || []).length;

// --- the level -------------------------------------------------------------------------------------------------

test('weaponMasteryMark: level, Roman numeral, golden only at the last level, title from level 5', () => {
  const p = withXp({ plasma: 400, drones: 18000, chain: 99, wave: 3000 });
  assert.deepEqual(M.weaponMasteryMark(p, 'plasma'), { level: 2, mark: 'II', max: false, title: '' });
  assert.deepEqual(M.weaponMasteryMark(p, 'drones'), { level: 10, mark: 'X', max: true, title: `${CONFIG.weapons.drones.name}-Meister` });
  assert.deepEqual(M.weaponMasteryMark(p, 'wave'), { level: 5, mark: 'V', max: false, title: `${CONFIG.weapons.wave.name}-Profi` });
  assert.equal(M.weaponMasteryMark(p, 'chain'), null, '99 XP: below level 1');
  assert.equal(M.weaponMasteryMark(p, 'railgun'), null, 'no XP');
  assert.equal(M.weaponMasteryMark(p, 'nope'), null, 'unknown weapon');
  assert.equal(M.weaponMasteryMark(p, 'constructor'), null);
  for (const bad of [null, undefined, 'junk', 7, []]) assert.equal(M.weaponMasteryMark(bad, 'plasma'), null);
  for (const m of BROKEN) assert.equal(M.weaponMasteryMark({ ...fresh(), mastery: m }, 'plasma'), null);
  // every level of the table has its numeral
  CONFIG.mastery.levels.forEach((xp, i) => {
    const m = M.weaponMasteryMark(withXp({ plasma: xp }), 'plasma');
    assert.equal(m.level, i + 1);
    assert.equal(m.mark, M.romanNumeral(i + 1));
    assert.equal(m.max, i + 1 === CONFIG.mastery.levels.length);
  });
});

test('weaponMarksModel (cards and results): one key per weapon with a level, none without; broken mastery → {}', () => {
  const p = withXp({ plasma: 400, drones: 18000, chain: 99 });
  const before = JSON.stringify(p);
  const marks = V.weaponMarksModel(p);
  assert.deepEqual(Object.keys(marks).sort(), ['drones', 'plasma']);
  assert.deepEqual(marks.plasma, { level: 2, mark: 'II', max: false, title: '' });
  assert.equal(marks.drones.mark, 'X');
  assert.equal(marks.drones.max, true);
  assert.equal(JSON.stringify(p), before, 'nothing is stored');
  assert.deepEqual(V.weaponMarksModel(fresh()), {});
  for (const bad of [null, undefined, 'junk', 7]) assert.deepEqual(V.weaponMarksModel(bad), {});
  for (const m of BROKEN) assert.deepEqual(V.weaponMarksModel({ ...fresh(), mastery: m }), {});
});

test('shop model (arsenal): each weapon carries its mark, null without a level or with a broken mastery', () => {
  const p = withXp({ [A1]: 400, [A2]: 18000 });
  const weapons = V.shopModel(p, null, NOW).weapons;
  const by = Object.fromEntries(weapons.map((w) => [w.id, w.mastery]));
  assert.deepEqual(by[A1], { level: 2, mark: 'II', max: false, title: '' });
  assert.equal(by[A2].mark, 'X');
  assert.equal(by[A2].max, true);
  for (const id of ARSENAL.slice(2)) assert.equal(by[id], null, id);
  for (const w of V.shopModel(fresh(), null, NOW).weapons) assert.equal(w.mastery, null);
  for (const m of BROKEN) {
    const bad = { ...withXp(), mastery: m };
    for (const w of V.shopModel(bad, null, NOW).weapons) assert.equal(w.mastery, null);
  }
});

test('collection model: unlocked weapon entries carry the mark; locked ones, other categories and broken mastery none', () => {
  const p = withXp({ plasma: 400, drones: 18000, chain: 99 });
  const cats = Object.fromEntries(collectionView(p).categories.map((c) => [c.id, c.entries]));
  const by = Object.fromEntries(cats.weapons.map((e) => [e.id, e.mastery]));
  assert.deepEqual(by.plasma, { level: 2, mark: 'II', max: false, title: '' });
  assert.equal(by.drones.mark, 'X');
  assert.equal(by.drones.max, true);
  assert.equal(by.chain, null);
  assert.equal(by.railgun, null);
  for (const id of ['evolutions', 'passives', 'enemies']) for (const e of cats[id]) assert.equal(e.mastery, null, `${id}:${e.id}`);
  // XP without the collection entry (cannot happen in play): a silhouette never wears a mark
  const locked = withXp({ plasma: 400 });
  locked.collection.weapons = {};
  for (const e of collectionView(locked).categories.find((c) => c.id === 'weapons').entries) assert.equal(e.mastery, null);
  for (const m of BROKEN) {
    const bad = { ...withXp(), mastery: m };
    for (const e of collectionView(bad).categories.find((c) => c.id === 'weapons').entries) assert.equal(e.mastery, null);
  }
});

// --- the normalizers -------------------------------------------------------------------------------------------

test('normWeaponMark / normWeaponMarks: a whole level and a Roman numeral, everything else is no mark', () => {
  assert.deepEqual(normWeaponMark({ level: 4, mark: 'IV', max: false, title: 'x', extra: 1 }), { level: 4, mark: 'IV', max: false, title: 'x' });
  assert.deepEqual(normWeaponMark({ level: 10.9, mark: 'X', max: true }), { level: 10, mark: 'X', max: true, title: '' });
  assert.equal(normWeaponMark({ level: 3, mark: 'III', max: 'yes' }).max, false, 'max only when true');
  for (const junk of [null, undefined, 0, 'IV', [], {}, { level: 0, mark: 'I' }, { level: -2, mark: 'I' }, { level: NaN, mark: 'I' }, { level: 'x', mark: 'I' },
    { level: 2 }, { level: 2, mark: '' }, { level: 2, mark: 2 }, { level: 2, mark: XSS }, { level: 2, mark: 'ii' }, { level: 2, mark: 'IIIIIIIII' }]) {
    assert.equal(normWeaponMark(junk), null, JSON.stringify(junk));
  }
  const marks = normWeaponMarks({ plasma: { level: 2, mark: 'II' }, drones: 'junk', chain: { level: 0, mark: 'I' }, [XSS]: { level: 3, mark: 'III' }, __proto__: { level: 1, mark: 'I' } });
  assert.deepEqual(Object.keys(marks), ['plasma']);
  assert.equal(marks.constructor, undefined, 'no prototype: a card id like "constructor" finds nothing');
  for (const junk of [null, undefined, 'junk', 7, []]) assert.deepEqual(Object.keys(normWeaponMarks(junk)), []);
  // the shop's and the collection's normalizers pass the mark through – and drop junk
  assert.deepEqual(normWeapon({ id: 'railgun', mastery: { level: 2, mark: 'II' } }).mastery, { level: 2, mark: 'II', max: false, title: '' });
  assert.equal(normWeapon({ id: 'railgun', mastery: XSS }).mastery, null);
  assert.equal(normWeapon({ id: 'railgun' }).mastery, null);
  const col = normCollection({ categories: [{ id: 'weapons', entries: [
    { id: 'plasma', unlocked: true, mastery: { level: 10, mark: 'X', max: true } },
    { id: 'drones', unlocked: false, mastery: { level: 3, mark: 'III' } },
    { id: 'chain', unlocked: true, mastery: { level: 3, mark: XSS } },
    { id: 'wave', unlocked: true },
  ] }] });
  assert.deepEqual(col.categories[0].entries.map((e) => e.mastery && e.mastery.mark), ['X', null, null, null]);
});

// --- the one helper --------------------------------------------------------------------------------------------

test('masteryMarkHtml: the numeral with its label, golden class only at the last level, escaped, "" without a mark', () => {
  const two = masteryMarkHtml({ level: 2, mark: 'II', max: false, title: '' });
  assert.equal(two, '<i class="vr-mm" role="img" aria-label="Meisterschaft Stufe 2" title="Meisterschaft Stufe 2">II</i>');
  const ten = masteryMarkHtml({ level: 10, mark: 'X', max: true, title: 'Railgun-Meister' });
  assert.match(ten, /^<i class="vr-mm is-max" /);
  assert.match(ten, /aria-label="Meisterschaft Stufe 10 – Railgun-Meister"/);
  assert.match(ten, />X<\/i>$/);
  assert.equal(masteryMarkLabel({ level: 4, mark: 'IV' }), 'Meisterschaft Stufe 4');
  for (const none of [null, undefined, 'x', 3, {}, { level: 0, mark: 'I' }, { level: 2 }, { level: 2, mark: '' }]) {
    assert.equal(masteryMarkHtml(none), '', JSON.stringify(none));
    assert.equal(masteryMarkLabel(none), '');
  }
  // a model that skipped the normalizer still cannot inject markup
  const evil = masteryMarkHtml({ level: 3, mark: XSS, max: true, title: `"${XSS}` });
  assert.doesNotMatch(evil, /<img/);
  assert.match(evil, /&lt;img/);
  assert.doesNotMatch(evil, /title=""/);
  assert.equal((evil.match(/"/g) || []).length, 8, 'no quote breaks out of an attribute');
});

// --- the four places -------------------------------------------------------------------------------------------

test('level-up cards: weapon, weapon level and evolution cards wear the mark, passives and bonus cards never', () => {
  const marks = normWeaponMarks(V.weaponMarksModel(withXp({ plasma: 400, drones: 18000 })));
  const evo = CONFIG.weapons.plasma.evolution;
  const passive = Object.keys(CONFIG.passives)[0];
  const up = cardHtml({ kind: 'upgrade', id: 'plasma', level: 3 }, 0, null, 3, marks);
  assert.equal(count(up), 1);
  assert.match(up, /<span class="vr-card-ico"><svg[\s\S]*?<\/svg><i class="vr-mm" [^>]*>II<\/i><\/span>/, 'inside the icon box, after the icon');
  assert.match(up, /aria-label="[^"]*Meisterschaft Stufe 2\."/, 'the card\'s own label names it');
  const fresh10 = cardHtml({ kind: 'weapon', id: 'drones', level: 1 }, 1, null, 3, marks);
  assert.match(fresh10, /<i class="vr-mm is-max" [^>]*>X<\/i>/);
  // an evolution shows its base weapon's mark – by the card's weaponId or by CONFIG
  assert.match(cardHtml({ kind: 'evolution', id: evo.id, weaponId: 'plasma' }, 2, null, 3, marks), /class="vr-mm"[^>]*>II<\/i>/);
  assert.match(cardHtml({ kind: 'evolution', id: evo.id }, 2, null, 3, marks), /class="vr-mm"[^>]*>II<\/i>/);
  // no mark: a weapon without a level, a passive (even with a weapon's id), heal / credits, no marks at all
  assert.equal(count(cardHtml({ kind: 'upgrade', id: 'chain', level: 2 }, 0, null, 3, marks)), 0);
  assert.equal(count(cardHtml({ kind: 'passive', id: passive, level: 1 }, 0, null, 3, marks)), 0);
  assert.equal(count(cardHtml({ kind: 'passive', id: 'plasma', level: 1 }, 0, null, 3, marks)), 0);
  assert.equal(count(cardHtml({ kind: 'heal', id: 'plasma' }, 0, null, 3, marks)), 0);
  assert.equal(count(cardHtml({ kind: 'credits', id: 'plasma' }, 0, null, 3, marks)), 0);
  assert.equal(count(cardHtml({ kind: 'upgrade', id: 'constructor' }, 0, null, 3, marks)), 0);
  assert.equal(count(cardHtml({ kind: 'upgrade', id: 'plasma', level: 3 }, 0, null, 3)), 0, 'without marks the card is as before');
  assert.equal(count(cardHtml({ kind: 'upgrade', id: 'plasma', level: 3 }, 0, null, 3, null)), 0);
  assert.doesNotMatch(cardHtml({ kind: 'upgrade', id: 'plasma', level: 3 }, 0, null, 3), /Meisterschaft/);
});

test('results: the run\'s weapons wear their marks (an evolved weapon its own), junk marks none', () => {
  const s = { weapons: [{ id: 'plasma', level: 5, evolved: true }, { id: 'drones', level: 3 }, { id: 'chain', level: 1 }, null, { id: 7 }] };
  const html = weaponsHtml(s, V.weaponMarksModel(withXp({ plasma: 400, drones: 18000 })));
  assert.equal(count(html), 2);
  const rows = html.split('<li ').slice(1);
  assert.match(rows[0], /<span class="vr-w-ico"><svg[\s\S]*?<\/svg><i class="vr-mm" [^>]*>II<\/i><\/span>/, 'plasma, evolved');
  assert.match(rows[1], /<i class="vr-mm is-max" [^>]*>X<\/i>/, 'drones');
  assert.doesNotMatch(rows[2], /vr-mm/, 'chain: no level');
  for (const junk of [undefined, null, 'junk', 7, [], { plasma: XSS }, { plasma: { level: 2, mark: XSS } }]) {
    const out = weaponsHtml(s, junk);
    assert.equal(count(out), 0, JSON.stringify(junk));
    assert.doesNotMatch(out, /<img/);
  }
  assert.equal(weaponsHtml(s), weaponsHtml(s, {}), 'no marks: the list as before');
});

test('collection book and arsenal: the entry and the row wear the mark from their models', () => {
  const p = withXp({ plasma: 400, drones: 18000, [A1]: 900, [A2]: 18000 });
  const entries = normCollection(collectionView(p)).categories.find((c) => c.id === 'weapons').entries;
  const by = Object.fromEntries(entries.map((e) => [e.id, entryHtml(e, false, 0)]));
  assert.match(by.plasma, /<span class="vr-cb-ico"><svg[\s\S]*?<\/svg><i class="vr-mm" [^>]*>II<\/i><\/span>/);
  assert.match(by.plasma, new RegExp(`aria-label="${CONFIG.weapons.plasma.name}, Meisterschaft Stufe 2"`));
  assert.match(by.drones, /<i class="vr-mm is-max" [^>]*>X<\/i>/);
  assert.equal(count(by.chain), 0);
  // a locked entry stays the silhouette with its question mark
  const lockedHtml = entryHtml({ ...entries[0], unlocked: false, mastery: { level: 2, mark: 'II', max: false, title: '' } }, false, 0);
  assert.equal(count(lockedHtml), 0);
  assert.match(lockedHtml, /vr-cb-q/);
  assert.match(entryHtml(entries[0], false, 0, true), /class="vr-cb-e is-sel"/);

  const rows = Object.fromEntries(V.shopModel(p, null, NOW).weapons.map((w, i) => [w.id, weaponRow(normWeapon(w, i))]));
  assert.match(rows[A1], /<span class="vr-srow-ico"><svg[\s\S]*?<\/svg><i class="vr-mm" [^>]*>III<\/i><\/span>/);
  assert.match(rows[A2], /<i class="vr-mm is-max" [^>]*>X<\/i>/);
  for (const id of ARSENAL.slice(2)) assert.equal(count(rows[id]), 0, id);
  for (const w of V.shopModel(fresh(), null, NOW).weapons) assert.equal(count(weaponRow(normWeapon(w))), 0);
});

// --- the screens in the fake DOM, the wiring and the CSS -------------------------------------------------------------

installDom();
const { createUI } = await import('../src/ui/ui.js');

function page() {
  const doc = createDocument();
  globalThis.document = doc;
  const app = doc.createElement('div');
  app.id = 'app';
  doc.body.appendChild(app);
  const root = doc.createElement('div');
  app.appendChild(root);
  return { doc, ui: createUI(root, { config: CONFIG, onSfx() {} }) };
}

test('screens: level-up, results, collection book and shop show the marks from what main.js hands them', () => {
  const p = withXp({ plasma: 400, drones: 18000, [A1]: 900 });
  const marks = V.weaponMarksModel(p);
  const { doc, ui } = page();
  const texts = (sel) => [...doc.querySelectorAll(sel)].map((n) => n.textContent);

  ui.showLevelUp([{ kind: 'upgrade', id: 'plasma', level: 2 }, { kind: 'weapon', id: 'drones', level: 1 }, { kind: 'passive', id: Object.keys(CONFIG.passives)[0], level: 1 }], { onPick() {}, weaponMarks: marks });
  assert.deepEqual(texts('.vr-levelup .vr-card-ico .vr-mm'), ['II', 'X']);
  ui.hideLevelUp();
  ui.showLevelUp([{ kind: 'upgrade', id: 'plasma', level: 3 }], { onPick() {}, weaponMarks: 'junk' });
  assert.deepEqual(texts('.vr-levelup .vr-mm'), []);
  ui.hideLevelUp();

  const S = { outcome: 'extracted', time: 300, kills: 10, level: 5, credits: 50, creditsKept: 50, weapons: [{ id: 'plasma', level: 5, evolved: true }, { id: 'drones', level: 2 }, { id: 'chain', level: 1 }], passives: {} };
  ui.showResults(S, { onRestart() {}, weaponMarks: marks });
  assert.deepEqual(texts('.vr-results .vr-w-ico .vr-mm'), ['II', 'X']);
  ui.hideResults();
  ui.showResults(S, { onRestart() {} });
  assert.deepEqual(texts('.vr-results .vr-mm'), []);
  ui.hideResults();

  ui.showCollection(collectionView(p), {});
  assert.deepEqual(texts('.vr-collection .vr-cb-ico .vr-mm').slice(0, 2), ['II', 'X']);
  ui.hideCollection();

  ui.showShop(V.shopModel(p, null, NOW), { tab: 'weapons', onBuy() {}, onClose() {} });
  assert.deepEqual(texts('.vr-shop .vr-srow.k-weapon .vr-srow-ico .vr-mm'), ['III']);
  ui.hideShop();
});

test('wiring and CSS: main.js hands the marks to the cards and the results; the mark rests and leaves the layout alone', () => {
  const main = src('src/main.js');
  const opts = main.slice(main.indexOf('function levelUpOptions('), main.indexOf('function showCards('));
  assert.match(opts, /metaCall\('views', 'weaponMarksModel', profile\)/);
  assert.match(opts, /o\.weaponMarks = marks/);
  assert.doesNotMatch(opts, /world\.daily[^\n]*weaponMarks/, 'the daily shows the marks too');
  const finish = main.slice(main.indexOf('function finishRun('), main.indexOf('ui.showResults(r.summary, o);'));
  assert.match(finish, /metaCall\('views', 'weaponMarksModel', profile\)/);
  assert.match(finish, /o\.weaponMarks = marks/);
  // the simulation knows nothing about it
  for (const f of ['src/game/world.js', 'src/game/upgrades.js', 'src/game/weapons.js']) assert.doesNotMatch(src(f), /weaponMarks|weaponMasteryMark|vr-mm/, f);

  const css = src('css/ui.css').replace(/\r\n/g, '\n');
  const rule = (sel) => {
    const at = css.indexOf(`\n${sel} {`);
    assert.ok(at >= 0, sel);
    return css.slice(at, css.indexOf('}', at));
  };
  const mm = rule('.vr-mm');
  assert.match(mm, /position: absolute;/, 'out of the flow: the icon box keeps its size');
  assert.match(mm, /pointer-events: none;/);
  assert.doesNotMatch(mm + rule('.vr-mm.is-max'), /animation|backdrop-filter|filter:/);
  assert.match(rule('.vr-mm.is-max'), /border-color: var\(--vr-gold\)/);
  // every icon box that carries the mark positions it
  assert.match(css, /\n\.vr-card-ico,\n\.vr-w-ico \{\n  position: relative;/);
  assert.match(rule('.vr-srow-ico'), /position: relative;/);
  assert.match(rule('.vr-cb-ico'), /position: relative;/);
});
