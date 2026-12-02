// 2.0 credit packs (user decision 02.12.2026): 1,99 € 5.000 · 4,99 € 15.000 · 9,99 € 35.000 ·
// 19,99 € 80.000 · 39,99 € 200.000. Consumable: bought any number of times, each purchase credited
// exactly once by its token – in the profile (meta/rewards), the mock store and the Play adapter.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { CONFIG } from '../src/config.js';
import { defaultProfile, normalizeProfile, PURCHASE_TX_MAX } from '../src/meta/profile.js';
import { applyPurchase } from '../src/meta/rewards.js';
import { shopModel } from '../src/meta/views.js';

const PACKS = [
  ['credits5k', '1,99 €', 5000],
  ['credits15k', '4,99 €', 15000],
  ['credits35k', '9,99 €', 35000],
  ['credits80k', '19,99 €', 80000],
  ['credits200k', '39,99 €', 200000],
];

test('config: the five packs with the prices and amounts the user set (end prices incl. VAT)', () => {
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
  assert.deepEqual(CONFIG.products.starter.grants, { credits: 20000, skin: 'starter' }, 'starter pack: 20.000 credits');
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
  applyPurchase(p, 'credits200k', 3, { restored: false, tx: 'GPA.2' });
  assert.equal(p.credits, c0 + 205000, 'a second purchase counts');
  assert.deepEqual(p.purchases.tx, ['GPA.1', 'GPA.2']);
  assert.equal(p.purchases.noads, false, 'nothing else changes');
  // the token list keeps the newest PURCHASE_TX_MAX
  for (let i = 0; i < PURCHASE_TX_MAX + 5; i++) applyPurchase(p, 'credits5k', 4, { tx: 'T' + i });
  assert.equal(p.purchases.tx.length, PURCHASE_TX_MAX);
  assert.equal(p.purchases.tx[p.purchases.tx.length - 1], 'T' + (PURCHASE_TX_MAX + 4));
  // saved and loaded: the tokens stay, junk goes
  const back = normalizeProfile(JSON.parse(JSON.stringify({ ...p, purchases: { ...p.purchases, tx: [...p.purchases.tx.slice(-3), 7, '', 'x'.repeat(300), 'T1'] } })));
  assert.deepEqual(back.purchases.tx, [...p.purchases.tx.slice(-3), 'T1'], 'valid tokens kept in order, junk dropped');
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
  const s2 = shopModel(p, [{ id: 'credits5k', price: 'US$1.99' }], 0);
  assert.equal(s2.premium.find((x) => x.id === 'credits5k').price, 'US$1.99');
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
  const r = await svc.purchase('credits15k');
  assert.equal(r.ok, true);
  assert.equal(r.tx, 'tok-1');
  assert.equal(play.calls[0][1].isConsumable, true, 'Play is told it is a consumable');
  assert.equal(play.calls[0][1].autoAcknowledgePurchases, false, 'consumed only after the grant');
  assert.deepEqual(grants, [['credits15k', { restored: false, tx: 'tok-1' }]]);
  assert.deepEqual(play.consumed, ['tok-1']);
  assert.equal(profile.credits, c0 + 15000);
  assert.equal(svc.owns('credits15k'), false);
  const r2 = await svc.purchase('credits15k');
  assert.equal(r2.ok, true, 'bought again');
  assert.equal(profile.credits, c0 + 30000);
  // Werbefrei stays a one-time purchase: acknowledged, owned, never consumed
  await svc.purchase('noads');
  assert.equal(svc.owns('noads'), true);
  assert.equal(play.acknowledged.length, 1);
  assert.equal(play.consumed.length, 2);
  // restoring never brings a pack back (they are consumed)
  const restored = await svc.restore();
  assert.deepEqual(restored, ['noads']);
  assert.equal(profile.credits, c0 + 30000);
  svc.destroy && svc.destroy();
});

test('Play: an app that died before consuming gets the pack credited once on the next start', async () => {
  const { play, profile } = await playSetup();
  const c0 = profile.credits;
  // a purchase Play holds as PURCHASED, not consumed, its grant already saved once before the app died
  play.purchases.push({ productIdentifier: 'credits80k', purchaseToken: 'tok-x', purchaseState: '1', isAcknowledged: false });
  applyPurchase(profile, 'credits80k', 0, { tx: 'tok-x' });
  assert.equal(profile.credits, c0 + 80000);
  const { createPurchaseService } = await import('../src/native/purchases-play.js');
  const grants = [];
  const svc = createPurchaseService({ onGrant: (id, info) => (grants.push([id, info]), applyPurchase(profile, id, 0, info)) });
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(grants, [['credits80k', { restored: false, tx: 'tok-x' }]], 'recover() repeats the grant with the same token');
  assert.equal(profile.credits, c0 + 80000, '… which the profile does not count twice');
  assert.deepEqual(play.consumed, ['tok-x'], 'and now it is consumed');
  svc.destroy && svc.destroy();
});
