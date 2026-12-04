// 2.0 in-app purchases (user decisions 02.12.2026): credit packs (consumable: each purchase credited
// exactly once by its token – in the profile, the mock store and the Play adapter), the credit booster
// (+100 % for 7 days), the "Werbefrei + Starterpaket" bundle, two real-money skins and Kernboost capped
// at 25 (levels above refunded). 2.0.4 price ladder (04.12.2026): packs 1,99 € 25.000 · 4,99 € 75.000 ·
// 9,99 € 200.000, the starter pack at 50.000, the skins at 9,99 € / 19,99 € – the 2.0 packs (5.000 /
// 15.000 / 35.000) are retired: still credited when Play holds a purchase of them, never sold again
// (tests/price-ladder.test.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { CONFIG } from '../src/config.js';
import { boostInfo, defaultProfile, normalizeProfile, PURCHASE_TX_LEN, PURCHASE_TX_MAX } from '../src/meta/profile.js';
import { applyAdDouble, applyRunResult } from '../src/meta/progression.js';
import { applyPurchase, boostFullUntil } from '../src/meta/rewards.js';
import { menuModel, productBlock, productPrice, shopModel } from '../src/meta/views.js';

const PACKS = [
  ['credits25k', '1,99 €', 25000],
  ['credits75k', '4,99 €', 75000],
  ['credits200k', '9,99 €', 200000],
];
const DAY = 86400000;

test('config: the packs, booster, bundle and skins with the prices the user set (end prices incl. VAT)', () => {
  for (const [id, price, credits] of PACKS) {
    const p = CONFIG.products[id];
    assert.ok(p, id);
    assert.equal(p.type, 'consumable', id);
    assert.equal(p.price, price, id);
    assert.deepEqual(p.grants, { credits }, id);
    assert.match(id, /^[a-z0-9][a-z0-9_.]*$/, 'a valid Play product id');
  }
  // more credits per euro the bigger the pack
  const perEuro = PACKS.map(([, price, credits]) => credits / Number(price.replace(/[^\d,]/g, '').replace(',', '.')));
  for (let i = 1; i < perEuro.length; i++) assert.ok(perEuro[i] > perEuro[i - 1], 'pack ' + i);
  assert.deepEqual(CONFIG.products.starter.grants, { credits: 50000, skin: 'starter' }, 'starter pack: 50.000 credits (2.0.4)');
  assert.equal(CONFIG.products.credits80k, undefined, 'never a product id');
  for (const id of ['credits5k', 'credits15k', 'credits35k']) assert.equal(CONFIG.products[id].retired, true, id + ': the 2.0 pack is retired (2.0.4)');
  assert.deepEqual([CONFIG.products.booster7.type, CONFIG.products.booster7.price, CONFIG.products.booster7.grants], ['consumable', '4,99 €', { boostDays: 7 }]);
  assert.deepEqual([CONFIG.products.bundle.type, CONFIG.products.bundle.price], ['nonconsumable', '5,99 €']);
  for (const [pid, skin, price] of [['skinghost', 'neonghost', '9,99 €'], ['skinsolar', 'solarflare', '19,99 €']]) {
    assert.deepEqual([CONFIG.products[pid].type, CONFIG.products[pid].price, CONFIG.products[pid].grants], ['nonconsumable', price, { skin }]);
    assert.equal(CONFIG.cosmetics.skins[skin].source, 'product');
    assert.equal(CONFIG.cosmetics.skins[skin].product, pid);
  }
  for (const id of Object.keys(CONFIG.products)) assert.match(id, /^[a-z0-9][a-z0-9_.]*$/, id + ': a valid Play product id');
  assert.equal(CONFIG.shop.overclock.maxLevel, 25, 'Kernboost capped at 25');
});

test('profile: a pack is credited once per purchase token, never without one', () => {
  const p = defaultProfile(0);
  const c0 = p.credits;
  assert.deepEqual(applyPurchase(p, 'credits5k', 1), { ok: false, id: 'credits5k', changed: false, reward: null }, 'no token: nothing');
  assert.equal(p.credits, c0);
  const a = applyPurchase(p, 'credits5k', 1, { restored: false, tx: 'GPA.1' });
  assert.equal(a.ok, true);
  assert.equal(a.changed, true);
  assert.equal(p.credits, c0 + 5000);
  const again = applyPurchase(p, 'credits5k', 2, { restored: false, tx: 'GPA.1' });
  assert.equal(again.ok, true);
  assert.equal(again.changed, false, 'the same purchase again (repeat, recovery): nothing more');
  assert.equal(p.credits, c0 + 5000);
  applyPurchase(p, 'credits35k', 3, { restored: false, tx: 'GPA.2' });
  assert.equal(p.credits, c0 + 40000, 'a second purchase counts');
  assert.deepEqual(p.purchases.tx, ['GPA.1', 'GPA.2']);
  assert.equal(p.purchases.noads, false, 'nothing else changes');
  // the token list keeps the newest PURCHASE_TX_MAX
  for (let i = 0; i < PURCHASE_TX_MAX + 5; i++) applyPurchase(p, 'credits5k', 4, { tx: 'T' + i });
  assert.equal(p.purchases.tx.length, PURCHASE_TX_MAX);
  assert.equal(p.purchases.tx[p.purchases.tx.length - 1], 'T' + (PURCHASE_TX_MAX + 4));
  // saved and loaded: the tokens stay, junk goes
  const back = normalizeProfile(JSON.parse(JSON.stringify({ ...p, purchases: { ...p.purchases, tx: [...p.purchases.tx.slice(-3), 7, '', 'x'.repeat(PURCHASE_TX_LEN + 1), 'T1'] } })));
  assert.deepEqual(back.purchases.tx, [...p.purchases.tx.slice(-3), 'T1'], 'valid tokens kept in order, junk dropped');
  // 2.0 review: a purchase token longer than today's ~150 characters still counts (Google sets no length)
  const long = 'G'.repeat(300);
  assert.equal(applyPurchase(p, 'credits5k', 5, { tx: long }).changed, true);
  assert.equal(normalizeProfile(JSON.parse(JSON.stringify(p))).purchases.tx.includes(long), true, 'and stays after a save');
});

test('shop: PREMIUM lists the packs with their price and amount, never as owned', () => {
  const p = defaultProfile(0);
  applyPurchase(p, 'credits35k', 1, { tx: 'A' });
  const s = shopModel(p, null, 0);
  for (const [id, price, credits] of PACKS) {
    const e = s.premium.find((x) => x.id === id);
    assert.ok(e, id);
    assert.equal(e.price, price);
    assert.equal(e.credits, credits);
    assert.equal(e.owned, false, 'bought before, still for sale');
    assert.equal(e.restorable, false);
  }
  // the store's own price string wins (Play, other currencies)
  const s2 = shopModel(p, [{ id: 'credits25k', price: 'US$1.99' }], 0);
  assert.equal(s2.premium.find((x) => x.id === 'credits25k').price, 'US$1.99');
});

// --- the Play adapter against a fake Google Play --------------------------------------------------------
// src/native/native.js loads './plugins.js' (the Capacitor bundle); the hook hands it this fake instead.
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === './plugins.js' && context.parentURL && context.parentURL.endsWith('/src/native/native.js')) {
      // a proxy: every test sets its own fake Play (globalThis.__fakePlay), the module is loaded once
      return { url: 'data:text/javascript,export const NativePurchases = new Proxy({}, { get: (_, k) => globalThis.__fakePlay[k] }); export const PURCHASE_TYPE = { INAPP: "inapp" };', shortCircuit: true };
    }
    return next(specifier, context);
  },
});

function fakePlay() {
  const play = { purchases: [], consumed: [], acknowledged: [], calls: [], seq: 0, failNext: null };
  play.purchaseProduct = async (o) => {
    play.calls.push(['purchase', o]);
    if (play.failNext) {
      const e = play.failNext;
      play.failNext = null;
      throw e;
    }
    const t = { productIdentifier: o.productIdentifier, purchaseToken: 'tok-' + ++play.seq, orderId: 'GPA.' + play.seq, purchaseState: '1', isAcknowledged: false };
    play.purchases.push(t);
    return t;
  };
  play.consumePurchase = async ({ purchaseToken }) => {
    play.consumed.push(purchaseToken);
    play.purchases = play.purchases.filter((t) => t.purchaseToken !== purchaseToken); // consumed: gone from the list
  };
  play.acknowledgePurchase = async ({ purchaseToken }) => {
    play.acknowledged.push(purchaseToken);
    for (const t of play.purchases) if (t.purchaseToken === purchaseToken) t.isAcknowledged = true;
  };
  play.getPurchases = async () => ({ purchases: play.purchases.map((t) => ({ ...t })) });
  play.restorePurchases = async () => {};
  play.getProducts = async () => ({ products: [] });
  return play;
}

async function playSetup() {
  const mem = new Map();
  globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
  globalThis.window = { Capacitor: { isNativePlatform: () => true } };
  globalThis.document = { visibilityState: 'visible', addEventListener() {}, removeEventListener() {} };
  const play = fakePlay();
  globalThis.__fakePlay = play;
  const { createPurchaseService } = await import('../src/native/purchases-play.js');
  const grants = [];
  const profile = defaultProfile(0);
  const svc = createPurchaseService({
    onGrant: (id, info) => {
      grants.push([id, info]);
      applyPurchase(profile, id, 0, info);
    },
  });
  await new Promise((r) => setTimeout(r, 5)); // the start-up recover()
  return { play, svc, grants, profile };
}

test('Play: a pack is bought as consumable, credited with its token, then consumed – and can be bought again', async () => {
  const { play, svc, grants, profile } = await playSetup();
  const c0 = profile.credits;
  const r = await svc.purchase('credits75k');
  assert.equal(r.ok, true);
  assert.equal(r.tx, 'tok-1');
  assert.equal(play.calls[0][1].isConsumable, true, 'Play is told it is a consumable');
  assert.equal(play.calls[0][1].autoAcknowledgePurchases, false, 'consumed only after the grant');
  assert.deepEqual(grants, [['credits75k', { restored: false, tx: 'tok-1' }]]);
  assert.deepEqual(play.consumed, ['tok-1']);
  assert.equal(profile.credits, c0 + 75000);
  assert.equal(svc.owns('credits75k'), false);
  const r2 = await svc.purchase('credits75k');
  assert.equal(r2.ok, true, 'bought again');
  assert.equal(profile.credits, c0 + 150000);
  // Werbefrei stays a one-time purchase: acknowledged, owned, never consumed
  await svc.purchase('noads');
  assert.equal(svc.owns('noads'), true);
  assert.equal(play.acknowledged.length, 1);
  assert.equal(play.consumed.length, 2);
  // restoring never brings a pack back (they are consumed)
  const restored = await svc.restore();
  assert.deepEqual(restored, ['noads']);
  assert.equal(profile.credits, c0 + 150000);
  svc.destroy && svc.destroy();
});

test('Play: an app that died before consuming gets the pack credited once on the next start', async () => {
  const { play, profile } = await playSetup();
  const c0 = profile.credits;
  // a purchase Play holds as PURCHASED, not consumed, its grant already saved once before the app died
  play.purchases.push({ productIdentifier: 'credits35k', purchaseToken: 'tok-x', purchaseState: '1', isAcknowledged: false });
  applyPurchase(profile, 'credits35k', 0, { tx: 'tok-x' });
  assert.equal(profile.credits, c0 + 35000);
  const { createPurchaseService } = await import('../src/native/purchases-play.js');
  const grants = [];
  const svc = createPurchaseService({ onGrant: (id, info) => (grants.push([id, info]), applyPurchase(profile, id, 0, info)) });
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(grants, [['credits35k', { restored: false, tx: 'tok-x' }]], 'recover() repeats the grant with the same token');
  assert.equal(profile.credits, c0 + 35000, '… which the profile does not count twice');
  assert.deepEqual(play.consumed, ['tok-x'], 'and now it is consumed');
  svc.destroy && svc.destroy();
});

// --- the credit booster -------------------------------------------------------------------------------------

let runSeq = 0;
function run(credits) {
  return { runId: 'r' + (++runSeq).toString(36).padStart(4, '0'), outcome: 'extracted', retention: 1, credits, creditsKept: credits, time: 200, kills: 300, level: 12, zoneIndex: 0, characterId: 'vex', heat: 0, daily: false };
}

test('booster: +100 % of every run’s kept credits for 7 days, extended by a further purchase, capped ahead', () => {
  const T = Date.UTC(2026, 11, 3, 12);
  const p = defaultProfile(T);
  assert.equal(boostInfo(p, T).active, false);
  assert.equal(applyPurchase(p, 'booster7', T).ok, false, 'never without its purchase token');
  assert.equal(applyPurchase(p, 'booster7', T, { tx: 'b1' }).changed, true);
  assert.equal(p.boostUntil, T + 7 * DAY);
  const b = boostInfo(p, T + DAY);
  assert.deepEqual([b.active, b.multiplier, b.daysLeft], [true, 2, 6]);
  // a run: its own credits, the booster's bonus on top as its own line
  const c0 = p.credits;
  const r = applyRunResult(p, run(1000), { now: T + DAY });
  assert.equal(r.credits, 1000);
  assert.equal(r.boostCredits, 1000);
  assert.ok(p.credits - c0 >= 2000, 'run + bonus credited (an achievement may add its own reward)');
  // a second purchase adds 7 days to the end; the cap keeps it within CONFIG.boost.maxDays
  applyPurchase(p, 'booster7', T + DAY, { tx: 'b2' });
  assert.equal(p.boostUntil, T + 14 * DAY);
  for (let i = 3; i < 20; i++) applyPurchase(p, 'booster7', T + DAY, { tx: 'b' + i });
  assert.equal(p.boostUntil, T + DAY + CONFIG.boost.maxDays * DAY, 'at most maxDays ahead');
  // saved and loaded; shown in the menu and on the PREMIUM row
  assert.equal(normalizeProfile(JSON.parse(JSON.stringify(p))).boostUntil, p.boostUntil);
  const m = menuModel(p, T + DAY);
  assert.equal(m.boost.active, true);
  assert.match(m.boost.text, /^Credit-Booster ×2 · noch /);
  assert.match(shopModel(p, null, T + DAY).premium.find((x) => x.id === 'booster7').validText, /^Aktiv · noch /);
  // over: runs pay their normal credits again
  const end = p.boostUntil + 1;
  assert.equal(menuModel(p, end).boost, null);
  const after = applyRunResult(p, run(1000), { now: end });
  assert.deepEqual([after.credits, after.boostCredits], [1000, 0]);
});

test('booster: never sold while a purchase would add fewer than its 7 days – the shop says from when again', () => {
  const tz = process.env.TZ;
  process.env.TZ = 'Europe/Berlin'; // the date in the text is a local one
  try {
    const T = Date.UTC(2026, 11, 3, 12); // 13:00 in Berlin
    const p = defaultProfile(T);
    const max = CONFIG.boost.maxDays;
    const days = CONFIG.products.booster7.grants.boostDays;
    const entry = (t) => shopModel(p, null, t).premium.find((x) => x.id === 'booster7');
    assert.equal(boostFullUntil(p, 'booster7', T), 0, 'no booster yet');
    assert.deepEqual([entry(T).blocked, entry(T).blockedText], [false, null]);
    // up to maxDays − days ahead every purchase still adds all its days
    for (let i = 1; i <= max / days - 1; i++) applyPurchase(p, 'booster7', T, { tx: 'c' + i });
    assert.equal(p.boostUntil, T + (max - days) * DAY);
    assert.equal(boostFullUntil(p, 'booster7', T), 0, '49 days left: 49 + 7 = 56 fits');
    assert.equal(productBlock(p, 'booster7', T), null);
    applyPurchase(p, 'booster7', T, { tx: 'last' });
    assert.equal(p.boostUntil, T + max * DAY, 'all 7 days');
    // full: another purchase would add nothing – not for sale until 49 days are left again
    const again = T + days * DAY;
    for (const t of [T, T + DAY, again - 1]) assert.equal(boostFullUntil(p, 'booster7', t), again, 'still full at ' + new Date(t).toISOString());
    assert.equal(boostFullUntil(p, 'booster7', again), 0);
    assert.equal(boostFullUntil(p, 'credits5k', T), 0, 'a credit pack has no cap');
    assert.equal(boostFullUntil(null, 'booster7', T), 0);
    const e = entry(T);
    assert.deepEqual([e.blocked, e.owned, e.validText], [true, false, 'Aktiv · noch 56 Tage'], 'still active, not owned, no buy button');
    // the date: the first whole day on which it can be bought (10.12. 13:00 → "ab 11.12.", never too early)
    assert.equal(e.blockedText, `Höchstens ${max} Tage im Voraus – wieder kaufbar ab 11.12.`);
    // 2.0.1: short = the shop's one-line note when a purchase is refused (the full text would be cut off there)
    assert.deepEqual(productBlock(p, 'booster7', T), { reason: 'boost', until: again, text: e.blockedText, short: 'Wieder kaufbar ab 11.12.' });
    assert.equal(boostFullUntil(p, 'booster7', Date.UTC(2026, 11, 10, 23)), 0, '11.12. 00:00 in Berlin: buyable');
    // 50 days left (only 6 would fit): blocked; with 49 days left it can be bought and adds all 7
    const t50 = p.boostUntil - 50 * DAY;
    assert.equal(entry(t50).blocked, true);
    const t49 = p.boostUntil - 49 * DAY;
    assert.equal(entry(t49).blocked, false);
    const until = p.boostUntil;
    applyPurchase(p, 'booster7', t49, { tx: 'next' });
    assert.equal(p.boostUntil, until + days * DAY);
    // only the booster: the other products stay for sale
    assert.ok(shopModel(p, null, T).premium.filter((x) => x.id !== 'booster7').every((x) => x.blocked === false));
    // the product text names the cap
    assert.ok(CONFIG.products.booster7.desc.includes(`höchstens ${max} Tage im Voraus`), CONFIG.products.booster7.desc);
  } finally {
    process.env.TZ = tz;
    if (tz === undefined) delete process.env.TZ;
  }
});

test('prices: with the store’s list only its own prices – nothing is sold with a guessed one', () => {
  const p = defaultProfile(0);
  // Google Play answered with localized prices – not for every product
  const list = [{ id: 'starter', price: 'US$2.99' }, { id: 'pass', price: 'US$4.99' }, { id: 'credits5k', price: '' }, { id: 'evil', price: '1 €' }, null];
  assert.equal(productPrice('starter', list), 'US$2.99');
  assert.equal(productPrice('noads', list), '', 'not returned: no price');
  assert.equal(productPrice('credits5k', list), '', 'returned without a price');
  assert.equal(productPrice('noads'), CONFIG.products.noads.price, 'no list (the web demo before its mock answered): CONFIG');
  assert.equal(productPrice('evil', list), '');
  const s = shopModel(p, list, 0);
  const e = (id) => s.premium.find((x) => x.id === id);
  assert.deepEqual([e('starter').price, e('starter').blocked, e('pass').price], ['US$2.99', false, 'US$4.99']);
  for (const id of ['noads', 'credits25k', 'booster7', 'skinghost']) {
    assert.deepEqual([e(id).price, e(id).blocked, e(id).blockedText], ['', true, 'Gerade nicht verfügbar'], id);
  }
  assert.deepEqual(productBlock(p, 'noads', 0, list), { reason: 'store', until: 0, text: 'Gerade nicht verfügbar', short: 'Gerade nicht verfügbar' });
  assert.equal(productBlock(p, 'starter', 0, list), null);
  assert.equal(productBlock(p, 'nope', 0, list), null);
  // the app before Play answered (main.js passes []): nothing for sale, nothing with a price
  assert.ok(shopModel(p, [], 0).premium.every((x) => x.blocked && x.price === ''));
  // an owned product is no block (the store answers 'owned')
  applyPurchase(p, 'noads', 0);
  assert.deepEqual([shopModel(p, [], 0).premium.find((x) => x.id === 'noads').blocked, shopModel(p, [], 0).premium.find((x) => x.id === 'noads').owned], [false, true]);
  // the starter offer after the 3rd run: the store's price – no offer without it
  const q = defaultProfile(0);
  q.stats.runs = CONFIG.products.starter.offerAfterRuns;
  assert.equal(menuModel(q, 0, list).offer.price, 'US$2.99');
  assert.equal(menuModel(q, 0, []).offer, null, 'Play has no price for it: no offer');
  assert.equal(menuModel(q, 0).offer.price, CONFIG.products.starter.price, 'without a list: CONFIG (web demo)');
});

test('booster: the rewarded ad double doubles the run’s own credits, not the bonus', () => {
  const T = Date.UTC(2026, 11, 3, 12);
  const p = defaultProfile(T);
  applyPurchase(p, 'booster7', T, { tx: 'b1' });
  const c0 = p.credits;
  const r = applyRunResult(p, run(800), { now: T + 1000 });
  const bal = p.credits;
  const d = applyAdDouble(p, r);
  assert.equal(d.credits, 800);
  assert.equal(r.boostCredits, 800, 'booster 800 on top of the run 800');
  assert.equal(p.credits, bal + 800, 'the ad adds the run credits once more – not the bonus');
});

// --- bundle, real-money skins, Kernboost refund ---------------------------------------------------------------

test('bundle: Werbefrei and the starter pack at once – each once, offered only while neither is owned', () => {
  const p = defaultProfile(0);
  assert.ok(shopModel(p, null, 0).premium.some((x) => x.id === 'bundle'), 'offered to a new player');
  const c0 = p.credits;
  const r = applyPurchase(p, 'bundle', 0, { restored: false });
  assert.deepEqual([r.ok, r.changed], [true, true]);
  assert.deepEqual([p.purchases.noads, p.purchases.starter], [true, true]);
  assert.equal(p.credits, c0 + 50000);
  assert.ok(p.cosmetics.owned.includes('starter'));
  assert.equal(applyPurchase(p, 'bundle', 0, { restored: true }).changed, false, 'a restore grants nothing twice');
  assert.equal(p.credits, c0 + 50000);
  assert.equal(shopModel(p, null, 0).premium.some((x) => x.id === 'bundle'), false, 'not offered any more');
  const q = defaultProfile(0);
  applyPurchase(q, 'noads', 0);
  assert.equal(shopModel(q, null, 0).premium.some((x) => x.id === 'bundle'), false, 'not offered once Werbefrei is owned');
});

test('real-money skins: bought once, worn right away, owned in PREMIUM and in the SKINS tab', () => {
  const p = defaultProfile(0);
  let s = shopModel(p, null, 0);
  assert.equal(s.premium.find((x) => x.id === 'skinsolar').owned, false);
  const sk = s.skins.find((x) => x.id === 'solarflare');
  assert.ok(sk, 'listed in SKINS');
  assert.deepEqual([sk.owned, sk.cost, sk.product, sk.sourceText], [false, null, 'skinsolar', 'Exklusiv · Shop PREMIUM']);
  const r = applyPurchase(p, 'skinsolar', 0, { restored: false });
  assert.deepEqual([r.ok, r.changed], [true, true]);
  assert.ok(p.cosmetics.owned.includes('solarflare'));
  assert.equal(p.cosmetics.selected, 'solarflare', 'worn right away');
  assert.equal(applyPurchase(p, 'skinsolar', 0, { restored: true }).changed, false);
  s = shopModel(p, null, 0);
  assert.equal(s.premium.find((x) => x.id === 'skinsolar').owned, true);
  assert.equal(s.skins.find((x) => x.id === 'solarflare').owned, true);
});

test('Kernboost: capped at 25 – a save with more levels keeps 25 and gets the rest of its price back once', () => {
  const O = CONFIG.shop.overclock;
  const cost = (l) => Math.round((O.baseCost * O.growth ** l) / 100) * 100;
  const p = normalizeProfile({ ...defaultProfile(0), credits: 1000, overclock: 30 });
  assert.equal(p.overclock, 25);
  let refund = 0;
  for (let l = 25; l < 30; l++) refund += cost(l);
  assert.equal(p.credits, 1000 + refund, 'levels 26–30 refunded');
  assert.equal(normalizeProfile(JSON.parse(JSON.stringify(p))).credits, p.credits, 'once only');
  assert.equal(normalizeProfile({ ...defaultProfile(0), credits: 1000, overclock: 25 }).credits, 1000, 'no refund at the cap');
});
