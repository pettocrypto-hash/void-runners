// 2.0 audit (money-services #5 #7, ui-screens #8, texts-i18n #2 #12): what the shop and main.js say about
// real-money purchases – the web demo's app-only packs, the busy state of a skin's price button, the
// text for every outcome that is not a purchase (never „Kauf abgebrochen“ for anything but a
// cancellation), the restore hint and the English money wording.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CONFIG } from '../src/config.js';
import EN from '../src/i18n/en.js';
import { productRow, skinRow } from '../src/ui/screens/shop.js';

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');

/** The text of `function name(` in src (up to its closing brace at the start of a line). */
function fnText(src, name) {
  const at = src.indexOf('\nfunction ' + name + '(');
  assert.ok(at >= 0, name + ' found');
  const end = src.indexOf('\n}\n', at);
  return src.slice(at, end + 2);
}

const pack = { id: 'credits25k', name: '25.000 Credits', desc: 'Für Upgrades.', price: '1,99 €', owned: false, ownedText: '', validText: '', lateText: '' };

test('shop: in the web demo a credit pack / the booster is „Nur in der Android-App“ – no buy button; elsewhere the price button', () => {
  const app = productRow(pack, false, true, true);
  assert.doesNotMatch(app, /data-product=/, 'nothing to tap');
  assert.match(app, /Nur in der Android-App/);
  const normal = productRow(pack, false, true, false);
  assert.match(normal, /class="vr-money" data-product="credits25k"/);
  assert.doesNotMatch(normal, /Nur in der Android-App/);
  assert.match(productRow(pack, true, true, false), /class="vr-money is-busy"/, 'busy while the store dialog is open');
  assert.match(productRow({ ...pack, owned: true, ownedText: 'GEKAUFT' }, false, true, true), /GEKAUFT/, 'owned stays owned');
  // main.js hands the web demo's consumables (2.0.4: and the app-only skins) to the shop as appOnly – the app sells them all
  const main = read('src/main.js');
  assert.match(main, /appOnly: NATIVE_APP \? \[\] : Object\.keys\(PRODUCTS_CFG\)\.filter\(\(id\) => isObj\(PRODUCTS_CFG\[id\]\) && \(PRODUCTS_CFG\[id\]\.type === 'consumable' \|\| PRODUCTS_CFG\[id\]\.appOnly === true\)\)/);
});

test('shop: a real-money skin’s price button is busy only while its purchase runs – the SKINS tab drops it when the purchase ends', () => {
  const skin = { id: 'neonghost', name: 'Neon-Geist', color: '#3ef6ff', trail: '#3ef6ff', owned: false, selected: false, cost: null, product: 'skinghost', sourceText: '', desc: '' };
  assert.match(skinRow(skin, '#fff', '0,99 €', true), /class="vr-money is-busy" data-product="skinghost"/);
  assert.match(skinRow(skin, '#fff', '0,99 €', false), /class="vr-money" data-product="skinghost"/);
  // buyProduct's end: the premium tab renders again, the skins tab drops the busy state of that
  // product's button in place (a cancelled skin purchase left it dimmed and untappable); a failure
  // shows main.js's note, „Kauf abgebrochen“ only without one
  const shop = read('src/ui/screens/shop.js');
  const buy = shop.slice(shop.indexOf('function buyProduct('), shop.indexOf('// --- public'));
  assert.match(buy, /if \(tab === 'premium'\) renderList\(\);\s*\/\/[^\n]*\n[^\n]*\n\s*else if \(tab === 'skins' && el\.list\) \{\s*for \(const b of el\.list\.querySelectorAll\('\.vr-money\.is-busy'\)\) if \(b\.getAttribute\('data-product'\) === id\) b\.classList\.remove\('is-busy'\);/);
  assert.match(buy, /v\.note/);
  // merged with the economy package: the store price comes from skinProductPrice (never while blocked)
  assert.match(shop, /skinRow\(s, runnerColor\(\), s\.product \? skinProductPrice\(data, s\.product\) : '', !!s\.product && busyProducts\.has\(s\.product\), !!s\.product && appOnly\.includes\(s\.product\)\)/);
});

test('main.js: every purchase outcome that is no purchase names what happened – „Kauf abgebrochen“ only for a cancellation', () => {
  const main = read('src/main.js');
  const t = (s, ...a) => s.replace(/\{(\d+)\}/g, (_, i) => String(a[Number(i)] ?? ''));
  const isObj = (v) => v !== null && typeof v === 'object';
  const make = (native) => new Function('t', 'isObj', 'NATIVE_APP', 'PRODUCTS_CFG', fnText(main, 'purchaseNote') + '\nreturn purchaseNote;')(t, isObj, native, CONFIG.products);
  const app = make(true);
  const web = make(false);
  assert.equal(app('pending', {}).text, 'Zahlung ausstehend – der Kauf kommt automatisch, sobald sie bestätigt ist');
  assert.equal(app('owned', { retry: true }).short, 'Bitte noch einmal versuchen', 'a stuck pack was finished: buy again');
  assert.equal(app('owned', { retry: false }).text, 'Schon gekauft – es wurde nichts berechnet');
  assert.equal(app('unavailable', {}).text, 'Google Play ist gerade nicht erreichbar – bitte später erneut versuchen');
  assert.equal(app('unavailable', {}).short, 'Google Play nicht erreichbar');
  assert.equal(web('unavailable', {}).text, 'Käufe sind gerade nicht verfügbar', 'the web demo never mentions Google Play');
  assert.equal(web('app-only', {}).short, 'Nur in der Android-App');
  assert.equal(app('cancelled', {}), null, 'a cancellation: the shop’s „Kauf abgebrochen“');
  assert.equal(app('busy', {}), null);
  for (const e of ['pending', 'owned', 'unavailable', 'app-only']) {
    const n = app(e, {});
    assert.ok(n.text && n.short && n.kind && n.icon, e);
    assert.notEqual(n.short, 'Kauf abgebrochen', e);
    assert.ok(EN[n.text] && EN[n.short], e + ': English texts');
  }
  // the shop gets the short form on the result (global toasts wait while it is open), the others a toast
  const buy = fnText(main, 'purchaseProduct');
  assert.match(buy, /if \(note && source === 'shop'\) res\.note = \{ text: note\.short, kind: note\.kind, icon: note\.icon \};/);
  assert.match(buy, /purchaseNote\(e, res\)/);
});

test('texts: the restore hint says what really comes back; English money wording without euro and VAT', () => {
  const shop = read('src/ui/screens/shop.js');
  const key = 'Werbefrei, Starterpaket, gekaufte Skins und den Pass der laufenden Saison holst du in den Einstellungen zurück („Käufe wiederherstellen“).';
  assert.ok(shop.includes(`t('${key}')`));
  assert.ok(!shop.includes("t('Werbefrei, Starterpaket und Pass holst du"), 'the old hint is gone');
  assert.match(EN[key], /current season/);
  // English players are mostly outside the euro zone, and outside the EU Play prices exclude the tax
  for (const k of ['Preise inkl. MwSt. · bezahlt wird über Google Play.', 'Preis inkl. MwSt. · bezahlt wird über Google Play.', CONFIG.products.credits75k.desc, CONFIG.products.credits200k.desc]) {
    assert.ok(EN[k], k);
    assert.doesNotMatch(EN[k], /\beuros?\b|€|VAT/i, k + ' → ' + EN[k]);
  }
  assert.doesNotMatch(read('store/eintrag-en.md'), /per euro/i, 'the English Play product texts as well');
});
