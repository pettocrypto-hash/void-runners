// 2.0.4 price ladder (user decision 04.12.2026): credit packs 1,99 € 25.000 · 4,99 € 75.000 · 9,99 € 200.000
// under new Play ids (credits25k / credits75k / credits200k), the starter pack and the bundle with 50.000
// credits, the exclusive skins at 9,99 € (Neon-Geist) and 19,99 € (Sonnensturm) – sold in the Android app
// only. The 2.0 packs credits5k / credits15k / credits35k are retired: never listed or sold again, but a
// purchase Play still holds (bought in 2.0.3, its consume failed, a pending payment that completes later)
// is credited with its old amount and consumed – Play refunds what stays unsettled for 3 days.
// The mock store and the Play adapter have their 2.0.4 tests in services.test.mjs / purchases-play.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CONFIG } from '../src/config.js';
import EN from '../src/i18n/en.js';
import { defaultProfile } from '../src/meta/profile.js';
import { applyPurchase } from '../src/meta/rewards.js';
import { productBlock, shopModel } from '../src/meta/views.js';
import { installDom } from './fake-dom.mjs';

const P = CONFIG.products;
const LADDER = [
  ['credits25k', '25.000 Credits', '1,99 €', 25000],
  ['credits75k', '75.000 Credits', '4,99 €', 75000],
  ['credits200k', '200.000 Credits', '9,99 €', 200000],
];
const RETIRED = [
  ['credits5k', 5000],
  ['credits15k', 15000],
  ['credits35k', 35000],
];
const SKINS = [
  ['skinghost', 'neonghost', '9,99 €'],
  ['skinsolar', 'solarflare', '19,99 €'],
];
const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');

/** The text of `function name(` in src (up to its closing brace at the start of a line). */
function fnText(src, name) {
  const at = src.indexOf('\nfunction ' + name + '(');
  assert.ok(at >= 0, name + ' found');
  return src.slice(at, src.indexOf('\n}\n', at) + 2);
}

test('2.0.4 config: the new packs, the starter pack at 50.000, the exclusive skins at 9,99 € / 19,99 € (app only) – the other prices unchanged', () => {
  for (const [id, name, price, credits] of LADDER) {
    assert.ok(P[id], id);
    assert.deepEqual([P[id].name, P[id].type, P[id].price, P[id].grants, P[id].retired === true, P[id].appOnly === true], [name, 'consumable', price, { credits }, false, false], id);
  }
  // more credits per euro the bigger the pack
  const perEuro = LADDER.map(([, , price, credits]) => credits / Number(price.replace(/[^\d,]/g, '').replace(',', '.')));
  for (let i = 1; i < perEuro.length; i++) assert.ok(perEuro[i] > perEuro[i - 1], LADDER[i][0]);
  assert.deepEqual([P.starter.price, P.starter.grants], ['2,99 €', { credits: 50000, skin: 'starter' }]);
  assert.ok(P.starter.desc.startsWith('50.000 Credits und der Skin „Starter-Chrom“'), P.starter.desc);
  assert.deepEqual([P.bundle.price, P.bundle.grants], ['5,99 €', { noads: true, starter: true }]);
  assert.ok(P.bundle.desc.includes('50.000 Credits'), P.bundle.desc);
  for (const [pid, skin, price] of SKINS) {
    assert.deepEqual([P[pid].type, P[pid].price, P[pid].grants, P[pid].appOnly], ['nonconsumable', price, { skin }, true], pid);
    assert.equal(CONFIG.cosmetics.skins[skin].product, pid);
  }
  assert.deepEqual([P.noads.price, P.pass.price, P.booster7.price], ['3,99 €', '4,99 €', '4,99 €'], 'unchanged');
  // the 2.0 packs stay in the config: a purchase Play still holds is credited and consumed – never sold again
  for (const [id, credits] of RETIRED) assert.deepEqual([P[id].type, P[id].grants, P[id].retired], ['consumable', { credits }, true], id);
  // retired is for consumables only: a retired one-time product would vanish from PREMIUM while owned
  assert.deepEqual(Object.keys(P).filter((id) => P[id].retired === true), RETIRED.map(([id]) => id));
  assert.deepEqual(Object.keys(P).filter((id) => P[id].appOnly === true), SKINS.map(([id]) => id));
  for (const id of Object.keys(P)) assert.match(id, /^[a-z0-9][a-z0-9_.]*$/, id + ': a valid Play product id');
  // English: the new names, texts and the new price
  assert.equal(EN['19,99 €'], '€19.99');
  for (const [id] of LADDER) assert.ok(EN[P[id].name] && EN[P[id].desc], id);
  assert.match(EN[P.starter.desc], /^50,000 Credits/);
  assert.match(EN[P.bundle.desc], /50,000 Credits/);
});

test('2.0.4 PREMIUM: the new packs cheapest first; a retired pack is never listed and never sold – also while Play still has a price for it', () => {
  const p = defaultProfile(0);
  const premium = shopModel(p, null, 0).premium;
  const ids = premium.map((e) => e.id);
  for (const [id] of RETIRED) assert.ok(!ids.includes(id), id + ' is not listed');
  assert.deepEqual(
    ids.filter((id) => P[id].type === 'consumable' && P[id].grants.credits > 0),
    LADDER.map(([id]) => id),
  );
  for (const [id, , price, credits] of LADDER) {
    const e = premium.find((x) => x.id === id);
    assert.deepEqual([e.price, e.credits, e.owned, e.blocked], [price, credits, false, false], id);
  }
  // until the user deactivates them in the Play Console, Play still returns the old products with a price
  const list = Object.keys(P).map((id) => ({ id, price: 'P:' + id }));
  const RET = { reason: 'retired', until: 0, text: 'Nicht mehr erhältlich', short: 'Nicht mehr erhältlich' };
  for (const [id] of RETIRED) {
    assert.deepEqual(productBlock(p, id, 0, list), RET, id + ': refused before the Play sheet (main.js purchaseProduct)');
    assert.deepEqual(productBlock(p, id, 0), RET, id + ': without a store list too');
  }
  for (const [id] of LADDER) assert.equal(productBlock(p, id, 0, list), null, id);
  assert.ok(!shopModel(p, list, 0).premium.some((x) => P[x.id].retired === true));
  assert.equal(EN['Nicht mehr erhältlich'], 'No longer available');
});

test('2.0.4: a 2.0 pack Play still holds is credited with its old amount once; the starter pack brings 50.000', () => {
  for (const [id, credits] of RETIRED) {
    const p = defaultProfile(0);
    const c0 = p.credits;
    assert.equal(applyPurchase(p, id, 0, { restored: false, tx: 'old-' + id }).changed, true, id);
    assert.equal(applyPurchase(p, id, 0, { restored: false, tx: 'old-' + id }).changed, false, id + ': never twice');
    assert.equal(p.credits, c0 + credits, id);
  }
  for (const id of ['starter', 'bundle']) {
    const p = defaultProfile(0);
    const c0 = p.credits;
    applyPurchase(p, id, 0, { restored: false });
    assert.equal(p.credits, c0 + 50000, id);
    assert.ok(p.cosmetics.owned.includes('starter'), id);
  }
});

test('2.0.4 shop (web demo): the exclusive skins say „Nur in der Android-App“ in SKINS and PREMIUM, no buy button; an owned one stays wearable; the app sells them', async () => {
  const dom = installDom();
  try {
    const { createUI } = await import('../src/ui/ui.js');
    const root = dom.document.createElement('div');
    dom.document.body.appendChild(root);
    const ui = createUI(root, { config: CONFIG, onSfx: () => {} });
    // what main.js hands the web demo's shop (openShop): packs, booster and the app-only products
    const web = Object.keys(P).filter((id) => P[id].type === 'consumable' || P[id].appOnly === true);
    const rowOf = (p, tab, appOnly, key) => {
      ui.showShop(shopModel(p, undefined, 0), { tab, armMs: 0, demo: appOnly.length > 0, appOnly, onBuy: () => null, onBuyProduct: () => Promise.resolve({ ok: false }), onClose: () => {} });
      const row = root.querySelector(`.vr-srow[data-key="${key}"]`);
      const out = row ? { text: row.textContent, buy: row.querySelector('.vr-money') ? row.querySelector('.vr-money').getAttribute('data-product') : null, pick: !!row.querySelector('[data-skin]') } : null;
      ui.hideShop();
      dom.advance(2000); // its leave fade (fake clock)
      return out;
    };
    const fresh = defaultProfile(0);
    for (const [pid, skin] of SKINS) {
      const s = rowOf(fresh, 'skins', web, 'skin:' + skin);
      assert.ok(s, skin + ' listed in SKINS');
      assert.equal(s.buy, null, skin + ': no buy button in the web demo');
      assert.ok(s.text.includes('Nur in der Android-App'), s.text);
      const pr = rowOf(fresh, 'premium', web, 'product:' + pid);
      assert.equal(pr.buy, null, pid + ': none in PREMIUM either');
      assert.ok(pr.text.includes('Nur in der Android-App'), pr.text);
      // the app: the store's price button
      assert.equal(rowOf(fresh, 'skins', [], 'skin:' + skin).buy, pid, skin + ': bought in the app');
      assert.equal(rowOf(fresh, 'premium', [], 'product:' + pid).buy, pid);
    }
    // a skin a demo player bought as a test purchase before 2.0.4 stays theirs: wearable, no app-only note
    const owner = defaultProfile(0);
    applyPurchase(owner, 'skinghost', 0, { restored: true });
    const own = rowOf(owner, 'skins', web, 'skin:neonghost');
    assert.ok(own.text.includes('AKTIV') || own.pick, own.text);
    assert.ok(!own.text.includes('Nur in der Android-App'), own.text);
    root.remove();
  } finally {
    dom.restore();
  }
});

test('2.0.4 main.js: the web demo marks the app-only products, and a refused purchase names what is app-only', () => {
  const main = read('src/main.js');
  const open = fnText(main, 'openShop');
  assert.match(open, /appOnly: NATIVE_APP \? \[\] : Object\.keys\(PRODUCTS_CFG\)\.filter\(\(id\) => isObj\(PRODUCTS_CFG\[id\]\) && \(PRODUCTS_CFG\[id\]\.type === 'consumable' \|\| PRODUCTS_CFG\[id\]\.appOnly === true\)\)/);
  const t = (s, ...a) => s.replace(/\{(\d+)\}/g, (_, i) => String(a[Number(i)] ?? ''));
  const isObj = (v) => v !== null && typeof v === 'object';
  const note = new Function('t', 'isObj', 'NATIVE_APP', 'PRODUCTS_CFG', fnText(main, 'purchaseNote') + '\nreturn purchaseNote;')(t, isObj, false, P);
  assert.equal(note('app-only', { id: 'skinsolar' }).text, 'Exklusive Skins gibt es nur in der Android-App.');
  assert.equal(note('app-only', { id: 'credits25k' }).text, 'Credit-Pakete und Booster gibt es nur in der Android-App.');
  assert.equal(note('app-only', {}).text, 'Credit-Pakete und Booster gibt es nur in der Android-App.', 'no id: the old text');
  for (const id of ['skinsolar', 'credits25k']) {
    const n = note('app-only', { id });
    assert.equal(n.short, 'Nur in der Android-App');
    assert.ok(EN[n.text] && EN[n.short], id + ': English texts');
  }
});

test('2.0.4 review: main.js purchaseFeedback names the starter pack’s 50.000 credits – it named only the skin', () => {
  // the starter grants a skin too, so the real-money-skin branch caught it first (since 2.0): bought from
  // the offer, or restored during a purchase, the message said „Skin „Starter-Chrom“ freigeschaltet“
  const t = (s, ...a) => s.replace(/\{(\d+)\}/g, (_, i) => String(a[Number(i)] ?? ''));
  const isObj = (v) => v !== null && typeof v === 'object';
  const fmtInt = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const feedback = new Function('t', 'isObj', 'fmtInt', 'CONFIG', 'PRODUCTS_CFG', 'STARTER_CFG', fnText(read('src/main.js'), 'purchaseFeedback') + '\nreturn purchaseFeedback;')(t, isObj, fmtInt, CONFIG, P, P.starter);
  assert.equal(feedback('starter'), 'Starterpaket: +50.000 Credits');
  assert.equal(feedback('skinghost'), `Skin „${CONFIG.cosmetics.skins[P.skinghost.grants.skin].name}“ freigeschaltet`, 'a real-money skin as before');
  assert.equal(feedback('credits75k'), '+75.000 Credits');
  assert.equal(feedback('credits5k'), '+5.000 Credits', 'an open purchase of a retired pack names its old amount');
  assert.ok(EN['Starterpaket: +{0} Credits'], 'English text');
});
