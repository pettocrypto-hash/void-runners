// 2.2.1 (PLAN-2.3 E, user decision 09.12.2026): the skins in a fixed order with sections. The Battle Pass by tier –
// free and premium mixed, the free skin first at the same tier, season by season (until 2.2.0 the free skins of
// tiers 10, 20, 30 stood before the premium ones of 5, 15, 25, 30, so tier 5 came after tier 30). The shop's SKINS
// list in sections with a heading – Shop · Battle Pass · Erfolge · Meisterschaft · Exklusiv · Mit Bonus – each in a
// fixed order; the menu's skin bar in the same order. Display only: ids, ownedSkins and the save keep the config
// order (tests/skins.test.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { CONFIG } from '../src/config.js';
// the namespace, not named imports: run against 2.2.0 the new exports are missing, and only their tests fail
import * as C from '../src/meta/cosmetics.js';
import { seasonInfo, themeOfSkin } from '../src/meta/battlepass.js';
import { defaultProfile } from '../src/meta/profile.js';
import * as V from '../src/meta/views.js';
import { normSkin } from '../src/ui/models.js';
import { createDocument, installDom, fakeEvent } from './fake-dom.mjs';

const NOW = Date.UTC(2026, 11, 1, 12);
const S = CONFIG.cosmetics.skins;
const SECTIONS = ['default', 'shop', 'pass', 'achievement', 'mastery', 'exclusive', 'other', 'bonus'];
const HEADING = { default: '', shop: 'Shop', pass: 'Battle Pass', achievement: 'Erfolge', mastery: 'Meisterschaft', exclusive: 'Exklusiv', other: 'Spezial', bonus: 'Mit Bonus' };
const SOURCE_SECTION = { default: 'default', shop: 'shop', pass: 'pass', premium: 'pass', achievement: 'achievement', mastery: 'mastery', starter: 'exclusive', product: 'exclusive' };
const isPass = (id) => S[id].source === 'pass' || S[id].source === 'premium';
const bonusSum = (id) => {
  const b = C.skinBonus(id);
  return b ? Math.round(Object.values(b).reduce((a, v) => a + v, 0) * 1e6) / 1e6 : 0;
};

/** Runs fn with the bonus of every listed skin removed for a moment (to see their own section's order). */
function withoutBonus(ids, fn) {
  const saved = ids.map((id) => [id, S[id].bonus]);
  try {
    for (const id of ids) delete S[id].bonus;
    fn();
  } finally {
    for (const [id, b] of saved) if (b !== undefined) S[id].bonus = b;
  }
}

test('2.2.1: the Battle Pass by tier – free and premium mixed, the free skin first at the same tier, season by season', () => {
  const pass = C.skinOrder().filter(isPass);
  // season 1 „Neonnacht“: premium 5, free 10, premium 15, free 20, premium 25, free 30, premium 30 (the crown)
  assert.deepEqual(pass.slice(0, 7), ['gold', 'synth', 'inferno', 'toxic', 'void', 'ice', 'prism']);
  assert.ok(pass.indexOf('gold') < pass.indexOf('synth'), 'premium tier 5 before free tier 10');
  assert.ok(pass.indexOf('ice') < pass.indexOf('prism'), 'tier 30: the free skin first');
  // every season the same way, the seasons in their order
  for (let i = 1; i < pass.length; i++) {
    const a = themeOfSkin(pass[i - 1]);
    const b = themeOfSkin(pass[i]);
    const key = (s) => [s.index, s.tier, s.track === 'premium' ? 1 : 0];
    const [ka, kb] = [key(a), key(b)];
    const d = ka[0] - kb[0] || ka[1] - kb[1] || ka[2] - kb[2];
    assert.ok(d < 0, `${pass[i - 1]} (season theme ${a.index + 1}, tier ${a.tier} ${a.track}) before ${pass[i]} (${b.index + 1}, ${b.tier} ${b.track})`);
  }
  for (let k = 0; k < CONFIG.pass.themes.length; k++) {
    const season = pass.slice(k * 7, k * 7 + 7);
    assert.deepEqual([...season].sort(), [...CONFIG.pass.themes[k].skins].sort(), `season theme ${k + 1} in one block`);
    assert.deepEqual(season.map((id) => themeOfSkin(id).tier), [5, 10, 15, 20, 25, 30, 30], `season theme ${k + 1}: by tier`);
  }
  // the shop list shows the same order (themes that have not run yet are left out until they run)
  const season = seasonInfo(NOW).season;
  assert.ok(season >= 2 && season < CONFIG.pass.themes.length, 'a season with earlier and later themes');
  const view = C.skinsView(defaultProfile(NOW), NOW).map((k) => k.id).filter(isPass);
  assert.deepEqual(view, pass.filter((id) => themeOfSkin(id).index + 1 <= season));
  assert.deepEqual(view.slice(0, 7), ['gold', 'synth', 'inferno', 'toxic', 'void', 'ice', 'prism']);
});

test('2.2.1: sections – every skin in one, in the order of the plan, each with its heading', () => {
  assert.equal(typeof C.skinSection, 'function');
  assert.deepEqual(C.SKIN_SECTIONS, SECTIONS);
  for (const id of C.SKIN_IDS) {
    const want = bonusSum(id) > 0 ? 'bonus' : SOURCE_SECTION[S[id].source];
    assert.equal(C.skinSection(id), want, id);
  }
  // the order runs section by section, never back
  const order = C.skinOrder();
  const idx = order.map((id) => SECTIONS.indexOf(C.skinSection(id)));
  for (let i = 1; i < idx.length; i++) assert.ok(idx[i] >= idx[i - 1], `${order[i]} (${C.skinSection(order[i])}) after ${order[i - 1]}`);
  assert.equal(order[0], 'default', 'Werkslack on top');
  // the shop list carries section and heading; Werkslack has none
  const rows = C.skinsView(defaultProfile(NOW), NOW);
  for (const r of rows) {
    assert.equal(r.section, C.skinSection(r.id), r.id);
    assert.equal(r.sectionText, HEADING[r.section], r.id);
  }
  const headings = [];
  let last = null;
  for (const r of rows) if (r.section !== last) (last = r.section), r.sectionText && headings.push(r.sectionText);
  // today every master skin brings a bonus, so Meisterschaft is empty and left out
  assert.deepEqual(headings, ['Shop', 'Battle Pass', 'Erfolge', 'Exklusiv', 'Mit Bonus']);
  assert.equal(rows[0].id, 'default');
  assert.equal(rows.find((r) => r.id === 'starter').section, 'exclusive', 'Starter-Chrom (the starter pack, real money) is exclusive');
});

test('2.2.1: a fixed order inside each section – price, tier, the ERFOLGE list, runner by runner, Starter-Chrom first', () => {
  const order = () => C.skinOrder();
  const inSection = (sec) => order().filter((id) => C.skinSection(id) === sec);
  assert.deepEqual(inSection('shop'), ['sunset', 'matrix', 'aurora', 'cobalt', 'volt', 'heartbeat', 'ember'], 'the shop by price');
  // without their bonus the achievement, master and money skins show their own section's order
  const achievementSkins = C.SKIN_IDS.filter((id) => S[id].source === 'achievement');
  const masterSkins = C.SKIN_IDS.filter((id) => S[id].source === 'mastery');
  const moneySkins = C.SKIN_IDS.filter((id) => S[id].source === 'product');
  withoutBonus([...achievementSkins, ...masterSkins, ...moneySkins], () => {
    const list = CONFIG.achievements.filter((a) => a && a.reward && typeof a.reward.skin === 'string').map((a) => a.reward.skin);
    assert.deepEqual(inSection('achievement'), list, 'the achievement skins in the order of the ERFOLGE list');
    assert.deepEqual(inSection('achievement'), ['veteran', 'stormrider', 'glitch', 'stormrunner', 'worldbreaker', 'beacon', 'abyssal']);
    assert.deepEqual(inSection('mastery'), ['vexmaster', 'novamaster', 'kraitmaster', 'grandmaster'], 'runner by runner (VEX, NOVA, KRAIT), then everything at 10');
    assert.deepEqual(inSection('exclusive'), ['starter', 'neonghost', 'solarflare'], 'Starter-Chrom before the skins for money');
    assert.deepEqual(inSection('bonus'), ['holo', 'prismatic'], 'only the shop skins keep a bonus here');
  });
  // the order follows CONFIG: an achievement moved up in the list moves its skin up
  const list = CONFIG.achievements;
  const at = list.findIndex((a) => a && a.id === 'funke500');
  const moved = list.splice(at, 1)[0];
  try {
    list.unshift(moved);
    withoutBonus(achievementSkins, () => assert.equal(inSection('achievement')[0], 'glitch'));
  } finally {
    list.splice(list.indexOf(moved), 1);
    list.splice(at, 0, moved);
  }
  assert.equal(CONFIG.achievements[at].id, 'funke500');
});

test('2.2.1: Mit Bonus – the stronger later, at the same strength in the order of the sections', () => {
  const bonus = C.skinOrder().filter((id) => C.skinSection(id) === 'bonus');
  assert.deepEqual(bonus, ['holo', 'prismatic', 'veteran', 'stormrider', 'stormrunner', 'worldbreaker', 'beacon', 'abyssal', 'vexmaster', 'kraitmaster', 'novamaster', 'grandmaster', 'neonghost', 'solarflare']);
  const own = (id) => SECTIONS.indexOf(SOURCE_SECTION[S[id].source]);
  for (let i = 1; i < bonus.length; i++) {
    const [a, b] = [bonus[i - 1], bonus[i]];
    assert.ok(bonusSum(b) >= bonusSum(a), `${b} is not weaker than ${a}`);
    if (bonusSum(a) === bonusSum(b)) assert.ok(own(b) >= own(a), `${b} (${S[b].source}) after ${a} (${S[a].source}) at the same strength`);
  }
  // until 2.2.0 the ties kept the config order: Veteran (achievement) before Hologramm (shop)
  assert.ok(bonus.indexOf('holo') < bonus.indexOf('veteran'));
});

test('2.2.1 review: a tie in strength is a tie despite float sums – 10 % + 20 % is as strong as 30 %', () => {
  const keep = ['matrix', 'glitch'].map((id) => [id, S[id].bonus]);
  S.matrix.bonus = { damage: 0.1, maxHp: 0.2 }; // a shop skin: summed as floats 0.30000000000000004
  S.glitch.bonus = { area: 0.3 }; // an achievement skin
  try {
    assert.equal(C.skinSection('matrix'), 'bonus');
    assert.equal(C.skinSection('glitch'), 'bonus');
    const order = C.skinOrder();
    assert.ok(order.indexOf('matrix') < order.indexOf('glitch'), 'the same strength: the order of the sections decides, Shop before Erfolge');
  } finally {
    for (const [id, b] of keep) {
      if (b === undefined) delete S[id].bonus;
      else S[id].bonus = b;
    }
  }
});

test('2.2.1: the menu bar shows the owned skins in the same order', () => {
  const p = defaultProfile(NOW);
  p.cosmetics.owned.push('solarflare', 'ice', 'gold', 'holo', 'veteran', 'synth', 'volt', 'starter', 'worldbreaker', 'sunset', 'glitch', 'prism', 'grandmaster');
  const bar = V.menuModel(p, NOW).skins.map((k) => k.id);
  assert.deepEqual(bar, C.skinOrder().filter((id) => bar.includes(id)), 'a part of the order, in order');
  assert.deepEqual(bar, ['default', 'sunset', 'volt', 'gold', 'synth', 'ice', 'prism', 'glitch', 'starter', 'holo', 'veteran', 'worldbreaker', 'grandmaster', 'solarflare']);
});

test('2.2.1: normSkin keeps section and heading, drops junk', () => {
  const row = C.skinsView(defaultProfile(NOW), NOW).find((r) => r.id === 'sunset');
  const n = normSkin(row);
  assert.equal(n.section, 'shop');
  assert.equal(n.sectionText, 'Shop');
  assert.equal(normSkin({ ...row, section: '<b>' }).section, '');
  assert.equal(normSkin({ ...row, section: 42, sectionText: 7 }).section, '');
  assert.equal(normSkin({ ...row, section: undefined, sectionText: undefined }).sectionText, '');
});

// --- the shop screen in the fake DOM -----------------------------------------------------------------------------

const dom = installDom();
// the purchase flash finds its row with CSS.escape, which Node does not have
globalThis.CSS ??= { escape: (s) => String(s).replace(/["\\]/g, (c) => '\\' + c), supports: () => false };
const { createUI } = await import('../src/ui/ui.js');
const { skinSectionHtml } = await import('../src/ui/screens/shop.js');
const { CONFIRM_MIN_MS } = await import('../src/ui/dom.js');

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

const handlers = { tab: 'skins', armMs: 0, onBuy: () => null, onSelectSkin() {}, onBuyProduct: () => Promise.resolve({ ok: false }), onClose() {} };

test('2.2.1 screen: SKINS shows a heading where a section begins, none over Werkslack', () => {
  const { doc, ui } = page();
  const model = V.shopModel(defaultProfile(NOW), undefined, NOW);
  ui.showShop(model, handlers);
  const list = doc.querySelector('.vr-shop .vr-shop-list');
  assert.ok(list, 'the list is there');
  const kids = list.children;
  assert.equal(kids[0].getAttribute('data-key'), 'skin:default', 'Werkslack is the first row, without a heading');
  const heads = kids.filter((k) => k.classList.contains('vr-shop-sec'));
  assert.deepEqual(heads.map((h) => h.textContent), ['Shop', 'Battle Pass', 'Erfolge', 'Exklusiv', 'Mit Bonus']);
  for (const h of heads) {
    assert.equal(h.getAttribute('role'), 'heading');
    assert.equal(h.getAttribute('aria-level'), '3');
  }
  // each heading stands right over the first skin of its section, and every skin of the model is listed once
  const rows = kids.filter((k) => k.classList.contains('vr-srow'));
  assert.deepEqual(rows.map((r) => r.getAttribute('data-key')), model.skins.map((s) => 'skin:' + s.id));
  const firstOf = { Shop: 'sunset', 'Battle Pass': 'gold', Erfolge: 'glitch', Exklusiv: 'starter', 'Mit Bonus': 'holo' };
  for (const h of heads) assert.equal(kids[kids.indexOf(h) + 1].getAttribute('data-key'), 'skin:' + firstOf[h.textContent], h.textContent);
  ui.hideShop();

  // a model without sections (an older one) lists the rows without headings
  const { doc: doc2, ui: ui2 } = page();
  ui2.showShop({ ...model, skins: model.skins.map(({ section, sectionText, ...rest }) => rest) }, handlers);
  assert.equal(doc2.querySelectorAll('.vr-shop .vr-shop-sec').length, 0);
  assert.equal(doc2.querySelectorAll('.vr-shop .vr-srow.k-skin').length, model.skins.length);
  ui2.hideShop();
  // the heading is escaped
  assert.equal(skinSectionHtml('<b>x</b>'), '<div class="vr-shop-sec" role="heading" aria-level="3">&lt;b&gt;x&lt;/b&gt;</div>');
});

test('2.2.1 review: SKINS purchases work with headings between the rows – arm, confirm once, WÄHLEN, a skin for money', async () => {
  const { doc, ui } = page();
  const p = defaultProfile(NOW);
  p.credits = 6000;
  const products = Object.keys(CONFIG.products).map((id) => ({ id, price: '4,99 €' }));
  const model = () => V.shopModel(p, products, NOW);
  const log = [];
  let pending = null;
  const flow = {
    tab: 'skins',
    armMs: 0,
    demo: false,
    onBuy(kind, id) {
      log.push(['buy', kind, id]);
      const r = C.buySkin(p, id);
      ui.updateShop(model());
      return r;
    },
    onSelectSkin(id) {
      log.push(['select', id]);
      C.selectSkin(p, id);
      ui.updateShop(model());
    },
    onBuyProduct(id) {
      log.push(['product', id]);
      return new Promise((res) => (pending = res));
    },
    onClose() {},
  };
  const list = () => doc.querySelector('.vr-shop .vr-shop-list');
  const heads = () => list().children.filter((k) => k.classList.contains('vr-shop-sec')).map((h) => h.textContent);
  const click = (sel) => {
    const b = doc.querySelector(sel);
    assert.ok(b, 'no element for ' + sel);
    b.dispatchEvent(fakeEvent('click', { detail: 1 }));
  };
  const H = ['Shop', 'Battle Pass', 'Erfolge', 'Exklusiv', 'Mit Bonus'];
  ui.showShop(model(), flow);
  dom.advance(10);
  assert.deepEqual(heads(), H);

  // the first tap arms, a tap on a heading (no button) changes nothing, the second tap buys – once
  const sunset = '.vr-price[data-buy="skin:sunset"]';
  click(sunset);
  assert.ok(doc.querySelector(sunset).classList.contains('is-armed'), 'the first tap arms');
  assert.equal(log.length, 0, 'the first tap only arms');
  list().children.find((k) => k.classList.contains('vr-shop-sec')).dispatchEvent(fakeEvent('click', { detail: 1 }));
  assert.ok(doc.querySelector(sunset).classList.contains('is-armed'), 'still armed after a tap on a heading');
  await sleep(CONFIRM_MIN_MS + 50); // canConfirm reads the real clock
  click(sunset);
  assert.deepEqual(log, [['buy', 'skin', 'sunset']], 'bought once');
  assert.ok(C.ownsSkin(p, 'sunset'));
  assert.deepEqual(heads(), H, 'after the redraw every heading once');
  assert.ok(doc.querySelector('.vr-srow[data-key="skin:sunset"]').classList.contains('is-bought'), 'the flash finds its row by data-key');

  // WÄHLEN
  click('button[data-skin="default"]');
  assert.deepEqual(log.at(-1), ['select', 'default']);
  assert.ok(doc.querySelector('.vr-srow[data-key="skin:default"]').classList.contains('is-active'));

  // a skin for money: busy while the store is open, also through a redraw; a second tap is ignored; free after a cancel
  const money = '.vr-money[data-product="skinghost"]';
  click(money);
  assert.deepEqual(log.at(-1), ['product', 'skinghost']);
  p.credits = 60000; // what is affordable changes: the list is drawn again
  ui.updateShop(model());
  assert.ok(doc.querySelector(money).classList.contains('is-busy'), 'still busy after a redraw');
  click(money);
  assert.equal(log.filter((l) => l[0] === 'product').length, 1, 'no second purchase while busy');
  pending({ ok: false });
  await new Promise((r) => setImmediate(r));
  assert.ok(!doc.querySelector(money).classList.contains('is-busy'), 'free again after the cancel');
  assert.deepEqual(heads(), H);
  ui.hideShop();
});

test('2.2.1 CSS: the heading looks like the settings’ group labels and spans both columns in landscape', () => {
  const ui = readFileSync(new URL('../css/ui.css', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  const at = ui.indexOf('\n.vr-shop-sec {');
  assert.ok(at >= 0, '.vr-shop-sec has a rule');
  const rule = ui.slice(at, ui.indexOf('}', at));
  assert.match(rule, /text-transform: uppercase/);
  assert.match(rule, /flex: none/, 'it never shrinks in the scrolling column');
  const land = readFileSync(new URL('../css/landscape.css', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  const span = land.indexOf('html.vr-landscape .vr-shop-list > .vr-shop-sec');
  assert.ok(span >= 0);
  assert.match(land.slice(span, land.indexOf('}', span)), /grid-column: 1 \/ -1/);
});
