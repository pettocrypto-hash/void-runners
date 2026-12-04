// 2.0.4 prices (user decision 04.12.2026): the credit packs stay those of 2.0 – 1,99 € 5.000 · 4,99 € 15.000 ·
// 9,99 € 35.000 – and the starter pack and the bundle bring 10.000 credits. Only the exclusive skins cost
// more: 4,99 € (Neon-Geist) and 9,99 € (Sonnensturm, both were 0,99 € / 1,99 €), sold in the Android app only.
// Taken back the same day, before any build or Play Console step (commit 5f8d6f7): a ladder of 25.000 /
// 75.000 / 200.000 credits under new Play ids (credits25k / credits75k / credits200k), the starter pack at
// 50.000, the skins at 9,99 € / 19,99 € and `retired` for the 2.0 packs. It rested on "a run already keeps
// over 4.000 credits" – a first run through OVERSEER did in 2.0.3, but ≈ 3.750 of that were one-time achievement
// rewards (1.650 since the 2.0.4 balance, ARCHITECTURE.md §30); an early run in zone 1 keeps a few hundred
// (ARCHITECTURE.md §29). The withdrawn ids never reached Play.
// The web demo's app-only skins have a 2.0.4 test in services.test.mjs as well.
// 2.1 (user decision 04.12.2026, evening): Neon-Geist costs 9,99 € like Sonnensturm – worn, both give +20 % damage
// and +20 % HP (tests/skin-bonus.test.mjs). The ids and everything else here stay as in 2.0.4.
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
const PACKS = [
  ['credits5k', '5.000 Credits', '1,99 €', 5000],
  ['credits15k', '15.000 Credits', '4,99 €', 15000],
  ['credits35k', '35.000 Credits', '9,99 €', 35000],
];
const WITHDRAWN = ['credits25k', 'credits75k', 'credits200k'];
const SKINS = [
  ['skinghost', 'neonghost', '9,99 €'], // 2.1 (2.0.4: 4,99 €)
  ['skinsolar', 'solarflare', '9,99 €'],
];
const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');

/** The text of `function name(` in src (up to its closing brace at the start of a line). */
function fnText(src, name) {
  const at = src.indexOf('\nfunction ' + name + '(');
  assert.ok(at >= 0, name + ' found');
  return src.slice(at, src.indexOf('\n}\n', at) + 2);
}

test('2.0.4 config: the 2.0 packs, the starter pack at 10.000, the exclusive skins (app only; 2.1: both 9,99 €) – the withdrawn ladder is gone', () => {
  for (const [id, name, price, credits] of PACKS) {
    assert.ok(P[id], id);
    assert.deepEqual([P[id].name, P[id].type, P[id].price, P[id].grants, P[id].appOnly === true], [name, 'consumable', price, { credits }, false], id);
  }
  // more credits per euro the bigger the pack
  const perEuro = PACKS.map(([, , price, credits]) => credits / Number(price.replace(/[^\d,]/g, '').replace(',', '.')));
  for (let i = 1; i < perEuro.length; i++) assert.ok(perEuro[i] > perEuro[i - 1], PACKS[i][0]);
  // never created in the Play Console, never in a build: gone again, and nothing is withdrawn from sale
  for (const id of WITHDRAWN) assert.equal(P[id], undefined, id);
  assert.deepEqual(Object.keys(P).filter((id) => 'retired' in P[id]), [], 'every product is on sale');
  // the PREMIUM order of 2.0.3
  assert.deepEqual(Object.keys(P), ['noads', 'starter', 'bundle', 'pass', 'credits5k', 'credits15k', 'credits35k', 'booster7', 'skinghost', 'skinsolar']);
  assert.deepEqual([P.starter.price, P.starter.grants], ['2,99 €', { credits: 10000, skin: 'starter' }]);
  assert.ok(P.starter.desc.startsWith('10.000 Credits und der Skin „Starter-Chrom“'), P.starter.desc);
  assert.deepEqual([P.bundle.price, P.bundle.grants], ['5,99 €', { noads: true, starter: true }]);
  assert.ok(P.bundle.desc.includes('10.000 Credits'), P.bundle.desc);
  for (const [pid, skin, price] of SKINS) {
    assert.deepEqual([P[pid].type, P[pid].price, P[pid].grants, P[pid].appOnly], ['nonconsumable', price, { skin }, true], pid);
    assert.equal(CONFIG.cosmetics.skins[skin].product, pid);
  }
  assert.deepEqual(Object.keys(P).filter((id) => P[id].appOnly === true), SKINS.map(([id]) => id));
  assert.deepEqual([P.noads.price, P.pass.price, P.booster7.price], ['3,99 €', '4,99 €', '4,99 €'], 'unchanged');
  // English: every text of the products; texts no product uses any more left the table – the withdrawn ladder and
  // '0,99 €' (Neon-Geist's price up to 2.0.3; 2.0.4 review: it was the one unused key of the table)
  for (const id of Object.keys(P)) assert.ok(EN[P[id].name] && EN[P[id].desc] && EN[P[id].price], id);
  assert.match(EN[P.starter.desc], /^10,000 Credits/);
  assert.match(EN[P.bundle.desc], /10,000 Credits/);
  for (const k of ['25.000 Credits', '75.000 Credits', '200.000 Credits', '19,99 €', '0,99 €', 'Nicht mehr erhältlich']) assert.equal(EN[k], undefined, k);
});

test('2.0.4 PREMIUM: every product is listed and sold with the store’s price – the 2.0 packs cheapest first', () => {
  const p = defaultProfile(0);
  const premium = shopModel(p, null, 0).premium;
  assert.deepEqual(premium.map((e) => e.id), Object.keys(P), 'nothing hidden (a fresh profile owns no part of the bundle)');
  assert.deepEqual(
    premium.filter((e) => P[e.id].type === 'consumable' && P[e.id].grants.credits > 0).map((e) => e.id),
    PACKS.map(([id]) => id),
  );
  for (const [id, , price, credits] of PACKS) {
    const e = premium.find((x) => x.id === id);
    assert.deepEqual([e.price, e.credits, e.owned, e.blocked], [price, credits, false, false], id);
  }
  // with Play's list: Play's price everywhere, nothing refused
  const list = Object.keys(P).map((id) => ({ id, price: 'P:' + id }));
  for (const id of Object.keys(P)) assert.equal(productBlock(p, id, 0, list), null, id);
  assert.deepEqual(
    shopModel(p, list, 0).premium.map((e) => [e.id, e.price, e.blocked]),
    Object.keys(P).map((id) => [id, 'P:' + id, false]),
  );
});

test('2.0.4: the starter pack and the bundle bring 10.000 credits and Starter-Chrom – once', () => {
  for (const id of ['starter', 'bundle']) {
    const p = defaultProfile(0);
    const c0 = p.credits;
    applyPurchase(p, id, 0, { restored: false });
    assert.equal(p.credits, c0 + 10000, id);
    assert.ok(p.cosmetics.owned.includes('starter'), id);
    assert.equal(applyPurchase(p, id, 0, { restored: true }).changed, false, id + ': a restore grants nothing twice');
    assert.equal(p.credits, c0 + 10000, id);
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
  assert.equal(note('app-only', { id: 'credits5k' }).text, 'Credit-Pakete und Booster gibt es nur in der Android-App.');
  assert.equal(note('app-only', {}).text, 'Credit-Pakete und Booster gibt es nur in der Android-App.', 'no id: the old text');
  for (const id of ['skinsolar', 'credits5k']) {
    const n = note('app-only', { id });
    assert.equal(n.short, 'Nur in der Android-App');
    assert.ok(EN[n.text] && EN[n.short], id + ': English texts');
  }
});

test('2.0.4 review: main.js purchaseFeedback names the starter pack’s 10.000 credits – it named only the skin', () => {
  // the starter grants a skin too, so the real-money-skin branch caught it first (since 2.0): bought from
  // the offer, or restored during a purchase, the message said „Skin „Starter-Chrom“ freigeschaltet“
  const t = (s, ...a) => s.replace(/\{(\d+)\}/g, (_, i) => String(a[Number(i)] ?? ''));
  const isObj = (v) => v !== null && typeof v === 'object';
  const fmtInt = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const feedback = new Function('t', 'isObj', 'fmtInt', 'CONFIG', 'PRODUCTS_CFG', 'STARTER_CFG', fnText(read('src/main.js'), 'purchaseFeedback') + '\nreturn purchaseFeedback;')(t, isObj, fmtInt, CONFIG, P, P.starter);
  assert.equal(feedback('starter'), 'Starterpaket: +10.000 Credits');
  assert.equal(feedback('skinghost'), `Skin „${CONFIG.cosmetics.skins[P.skinghost.grants.skin].name}“ freigeschaltet`, 'a real-money skin as before');
  assert.equal(feedback('credits15k'), '+15.000 Credits');
  assert.ok(EN['Starterpaket: +{0} Credits'], 'English text');
});
