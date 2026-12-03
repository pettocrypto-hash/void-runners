// 2.0 audit (money-services #1 #2 #3 #7 #8 #13): the Google Play adapter (src/native/purchases-play.js)
// against a fake Google Play that copies @capgo/native-purchases 8.9.6 (android/…/NativePurchasesPlugin.java):
// - ONE BillingClient: every call first closes the client of a call still in flight (initBillingClient →
//   closeBillingClientLocked; Play Billing's endConnection drops that call's callbacks, so it never
//   settles) and its own callback closes the client again;
// - restorePurchases() acknowledges every open PURCHASED purchase – consumables included
//   (PurchaseActionDecider.decide(false, …)) – while autoFinishTransactions is on (the plugin default);
// - rejections carry Play's BillingResponseCode name in err.code (USER_CANCELED, ITEM_ALREADY_OWNED,
//   NETWORK_ERROR …), a failed billing setup swaps message and code (rejectBillingSetupCall), a pending
//   payment rejects 'Purchase is pending' without a code, a missing product 'Product not found';
// - getPurchases lists what is not consumed (PENDING '2' too) with purchaseDate in UTC seconds and
//   rejects QUERY_PURCHASES_FAILED when Play cannot be asked; a consumed purchase is gone for good;
// - a call whose callback is lost (play.hang: a RuntimeException in the plugin's task) never settles.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { CONFIG } from '../src/config.js';
import { defaultProfile } from '../src/meta/profile.js';
import { applyPurchase } from '../src/meta/rewards.js';
import { seasonBounds, seasonInfo } from '../src/meta/battlepass.js';

// src/native/native.js loads './plugins.js' (the Capacitor bundle); the hook hands it the fake instead
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === './plugins.js' && context.parentURL && context.parentURL.endsWith('/src/native/native.js')) {
      return { url: 'data:text/javascript,export const NativePurchases = new Proxy({}, { get: (_, k) => globalThis.__fakePlay[k] }); export const PURCHASE_TYPE = { INAPP: "inapp" };', shortCircuit: true };
    }
    return next(specifier, context);
  },
});

const DAY = 86400000;
const S2 = seasonBounds(2).startsAt + 3 * DAY; // pass season 2 is running
const S3 = seasonBounds(3).startsAt + DAY; // … and over: season 3

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const iso = (ms) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z'); // the plugin's yyyy-MM-dd'T'HH:mm:ss'Z'

function playError(message, code) {
  const e = new Error(message); // Capacitor rejects with a CapacitorException: message + code
  if (code !== undefined) e.code = code;
  return e;
}

function fakePlay(o = {}) {
  const play = {
    now: o.now || S2, // the purchase clock (purchaseDate)
    autoFinish: true, // autoFinishTransactions: the plugin's default unless capacitor.config.json says false
    products: Object.keys(CONFIG.products).map((id) => ({ identifier: id, priceString: 'P:' + id, currencyCode: 'EUR' })),
    purchases: [], // what Play still holds: not consumed (PURCHASED '1' and PENDING '2')
    consumed: [],
    acknowledged: [],
    calls: [],
    lost: [], // calls whose client a later call closed: they never settle
    answer: 'buy', // the player on the Play sheet: 'buy' | 'cancel' | 'pending' | 'network' | null (play.respond)
    sheet: null,
    offline: false, // the purchase query fails, products are not found
    setupFails: false, // the billing setup fails (message and code swapped, as the plugin does)
    hang: new Set(), // calls whose callback is lost (the plugin: a RuntimeException in its task, a dropped listener)
    active: 0,
    maxActive: 0,
    client: 0,
    seq: 0,
    tok: 0,
  };

  function call(name, args, body) {
    play.calls.push(name);
    if (play.hang.has(name)) return new Promise(() => {}); // never settles
    const c = ++play.seq;
    play.client = c; // initBillingClient: the client of any call in flight is closed
    play.active++;
    play.maxActive = Math.max(play.maxActive, play.active);
    return new Promise((resolve, reject) => {
      setTimeout(async () => {
        let value;
        let error = null;
        try {
          if (play.setupFails) throw playError('BILLING_SETUP_FAILED', 'Billing service unavailable. Please check your internet connection and Google Play Services.');
          value = await body();
        } catch (e) {
          error = e;
        }
        play.active--;
        if (play.client !== c) {
          play.lost.push(name); // endConnection dropped this call's callback
          return;
        }
        play.client = 0; // closeBillingClient() in the callback
        if (error) reject(error);
        else resolve(value);
      }, 1);
    });
  }

  const find = (token) => play.purchases.find((t) => t.purchaseToken === token);
  play.getPurchases = (a) =>
    call('getPurchases', a, () => {
      if (play.offline) throw playError('Failed to query purchases: inapp: SERVICE_UNAVAILABLE (2) ', 'QUERY_PURCHASES_FAILED');
      return { purchases: play.purchases.map((t) => ({ ...t })) };
    });
  play.getProducts = (a) =>
    call('getProducts', a, () => {
      const list = play.offline ? [] : play.products.filter((p) => a.productIdentifiers.includes(p.identifier));
      if (!list.length) throw playError('Product not found');
      return { products: list.map((p) => ({ ...p })) };
    });
  play.restorePurchases = () =>
    call('restorePurchases', undefined, () => {
      // processUnfinishedPurchases: with autoFinishTransactions every open purchase is acknowledged
      if (play.autoFinish) for (const t of play.purchases) if (t.purchaseState === '1' && !t.isAcknowledged) ack(t);
    });
  play.consumePurchase = (a) =>
    call('consumePurchase', a, () => {
      const t = find(a.purchaseToken);
      if (!t) throw playError('Failed to consume purchase: Item not owned');
      play.consumed.push(t.purchaseToken);
      play.purchases = play.purchases.filter((x) => x !== t);
    });
  play.acknowledgePurchase = (a) =>
    call('acknowledgePurchase', a, () => {
      const t = find(a.purchaseToken);
      if (!t) throw playError('Failed to acknowledge purchase: Item not owned');
      ack(t);
    });
  play.purchaseProduct = (a) =>
    call('purchaseProduct', a, async () => {
      if (play.offline || !play.products.some((p) => p.identifier === a.productIdentifier)) throw playError('Product not found');
      if (play.purchases.some((t) => t.productIdentifier === a.productIdentifier)) throw playError('Purchase is not purchased', 'ITEM_ALREADY_OWNED');
      const answer = play.answer || (await new Promise((r) => (play.sheet = { id: a.productIdentifier, respond: r })));
      play.sheet = null;
      if (answer === 'cancel') throw playError('Purchase is not purchased', 'USER_CANCELED');
      if (answer === 'network') throw playError('Purchase is not purchased', 'NETWORK_ERROR');
      const t = add(a.productIdentifier, answer === 'pending' ? '2' : '1');
      if (answer === 'pending') throw playError('Purchase is pending');
      if (play.autoFinish && a.autoAcknowledgePurchases !== false) throw new Error('the adapter must settle itself, after its grant');
      return { ...t, quantity: 1, productType: 'inapp', appAccountToken: null, willCancel: null };
    });
  function ack(t) {
    t.isAcknowledged = true;
    play.acknowledged.push(t.purchaseToken);
  }
  function add(id, state = '1', extra = {}) {
    const n = ++play.tok;
    const t = { transactionId: 'tok-' + n, productIdentifier: id, purchaseToken: 'tok-' + n, orderId: 'GPA.' + n, purchaseDate: iso(play.now), purchaseState: state, isAcknowledged: false, ...extra };
    play.purchases.push(t);
    return t;
  }
  play.add = add; // a purchase Play holds already (made earlier, elsewhere, or in a session that died)
  play.complete = (token) => (find(token).purchaseState = '1'); // a pending payment went through
  play.refund = (id) => (play.purchases = play.purchases.filter((t) => t.productIdentifier !== id));
  play.holds = (id) => play.purchases.some((t) => t.productIdentifier === id);
  return play;
}

function fakeDocument() {
  const ls = new Map();
  return {
    visibilityState: 'visible',
    addEventListener(type, fn) {
      if (!ls.has(type)) ls.set(type, new Set());
      ls.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      if (ls.has(type)) ls.get(type).delete(fn);
    },
    /** The app comes back to the foreground. */
    back() {
      for (const fn of ls.get('visibilitychange') || []) fn({ type: 'visibilitychange' });
    },
  };
}

/** Resolves once the fake has had no call in flight for a few ms (the adapter's queue ran dry). */
async function quiet(play, ms = 3000) {
  const end = Date.now() + ms;
  let calm = 0;
  while (calm < 4) {
    if (Date.now() > end) assert.fail('Play never went quiet: ' + play.calls.join(', '));
    await sleep(3);
    calm = play.active === 0 && !play.sheet ? calm + 1 : 0;
  }
}

/** { done, value | error } – or { done: false } when `p` has not settled within ms. */
function within(p, ms = 1500) {
  return Promise.race([p.then((value) => ({ done: true, value }), (error) => ({ done: true, error })), sleep(ms).then(() => ({ done: false }))]);
}

async function until(cond, what, ms = 3000) {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) assert.fail('timed out: ' + what);
    await sleep(2);
  }
}

const storages = new Map(); // a phone's localStorage (the adapter's record lives there)

/** A phone with the game: its own storage (`phone`), the profile, the adapter on the fake Play. */
async function device(play, { phone = 'a', profile = null, getSeason = null, callMs = undefined } = {}) {
  if (!storages.has(phone)) storages.set(phone, new Map());
  const mem = storages.get(phone);
  globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
  globalThis.window = { Capacitor: { isNativePlatform: () => true } };
  const doc = fakeDocument();
  globalThis.document = doc;
  globalThis.__fakePlay = play;
  const { createPurchaseService } = await import('../src/native/purchases-play.js');
  const p = profile || defaultProfile(play.now);
  const grants = [];
  const svc = createPurchaseService({
    // like main.js: true when the profile changed (meta/rewards.applyPurchase)
    onGrant: (id, info) => {
      grants.push([id, info]);
      return applyPurchase(p, id, play.now, info).changed === true;
    },
    getSeason: getSeason || (() => seasonInfo(play.now).season),
    callMs,
  });
  return { svc, grants, profile: p, doc };
}

test('Play: one call at a time – the start-up recovery and the price list both arrive', async () => {
  const play = fakePlay();
  play.add('credits15k'); // a pack the app died with: PURCHASED, not consumed, its grant never ran
  const { svc, profile } = await device(play, { phone: 'q1' });
  const c0 = profile.credits;
  // main.js asks for the prices right after creating the service (initServices → refreshProducts)
  const prices = await within(svc.getProducts({ season: 2 }));
  assert.equal(prices.done, true, 'the price list arrives');
  assert.equal(prices.value.find((p) => p.id === 'noads').price, 'P:noads', 'with the store price');
  await quiet(play);
  assert.equal(profile.credits, c0 + 15000, 'the start-up recovery credited the pack');
  assert.deepEqual(play.consumed, ['tok-1'], '… and consumed it');
  assert.deepEqual(play.lost, [], 'no call lost its result');
  assert.equal(play.maxActive, 1, 'never two calls on the one BillingClient');
  svc.destroy();
});

test('Play: a purchase while the return-to-app recovery runs, a price refresh while the Play sheet is open – nothing is lost', async () => {
  const play = fakePlay();
  const { svc, profile, doc } = await device(play, { phone: 'q2' });
  await quiet(play);
  const c0 = profile.credits;
  doc.back(); // the recovery of the return to the app starts …
  const r = await within(svc.purchase('credits5k')); // … and KAUFEN comes right after it
  assert.equal(r.done, true, 'the purchase settles');
  assert.equal(r.value.ok, true);
  await quiet(play);
  assert.deepEqual(play.lost, [], 'the recovery was not lost either');
  // the Play sheet stays open while something else asks Play (a price refresh after a grant)
  play.answer = null;
  const buying = svc.purchase('credits5k');
  await until(() => play.sheet, 'the Play sheet opens');
  const prices = svc.getProducts();
  play.sheet.respond('buy');
  const r2 = await within(buying);
  assert.equal(r2.done, true, 'the purchase on the open sheet is not lost');
  assert.equal(r2.value.ok, true);
  assert.equal((await within(prices)).done, true, 'the price refresh follows it');
  await quiet(play);
  assert.equal(profile.credits, c0 + 10000, 'two packs, each credited once');
  assert.equal(play.consumed.length, 2);
  assert.deepEqual(play.lost, []);
  assert.equal(play.maxActive, 1);
  // a later return still recovers (the recovery is not stuck)
  play.answer = 'buy';
  play.add('credits5k');
  doc.back();
  await quiet(play);
  assert.equal(profile.credits, c0 + 15000, 'the next return recovers again');
  svc.destroy();
});

test('Play: a call whose answer never comes does not stall the queue – it fails after its limit, the next purchase goes through', async () => {
  const play = fakePlay();
  const { svc, profile } = await device(play, { phone: 'h1', callMs: 80 });
  await quiet(play);
  const c0 = profile.credits;
  play.hang.add('getProducts'); // the price query's callback is lost
  const prices = svc.getProducts();
  const r = await within(svc.purchase('credits5k'), 2000);
  assert.equal(r.done, true, 'the purchase is not stuck behind the lost call');
  assert.equal(r.value.ok, true);
  assert.equal(profile.credits, c0 + 5000);
  const pr = await within(prices, 500);
  assert.equal(pr.done, true, 'the price list settles – without store prices');
  assert.equal(pr.value.find((p) => p.id === 'noads').price, '');
  // a lost purchase-list query: the restore fails (never "no purchases"), the queue goes on
  play.hang.clear();
  play.hang.add('getPurchases');
  assert.ok((await within(svc.restore(), 2000)).error, 'restore rejects');
  play.hang.clear();
  const r2 = await within(svc.purchase('credits5k'), 2000);
  assert.equal(r2.done && r2.value.ok, true);
  assert.equal(profile.credits, c0 + 10000);
  svc.destroy();
});

test('Play: a profile ahead of the clock – the pass stays acknowledged for the season it was credited for, not consumed at once', async () => {
  const play = fakePlay({ now: S2 }); // Google's clock (purchaseDate): season 2
  const ahead = () => 3; // the profile already lives in season 3 (its clock was ahead once; seasons never run back)
  const a = await device(play, { phone: 'k1', getSeason: ahead });
  await quiet(play);
  const r = await a.svc.purchase('pass', { season: 3 });
  assert.equal(r.ok, true);
  assert.equal(r.season, 3);
  await quiet(play);
  assert.deepEqual(play.consumed, [], 'not consumed although its purchaseDate lies in season 2');
  assert.deepEqual(play.acknowledged, ['tok-1']);
  a.doc.back(); // the return-to-app recovery leaves it as it is
  await quiet(play);
  assert.deepEqual(play.consumed, []);
  assert.ok((await a.svc.restore()).includes('pass'), 'restorable');
  assert.ok(a.grants.every(([id, info]) => id !== 'pass' || info.season === 3), 'always for season 3');
  a.svc.destroy();
  // a reinstall (no record): Play's purchaseDate decides – season 2, the one the new phone is in
  const b = await device(play, { phone: 'k2' });
  await quiet(play);
  assert.deepEqual(b.profile.purchases.passSeasons, [2]);
  assert.equal(b.profile.pass.premium, true);
  b.svc.destroy();
});

test('Play: restore names a pack it credited only now; a stuck pack credited before is finished – retry, nothing granted twice', async () => {
  const play = fakePlay();
  play.add('credits5k'); // never credited: the app died before the grant
  const t15 = play.add('credits15k'); // credited before, its consume failed
  play.offline = true; // the start-up recovery cannot ask Play
  const { svc, profile } = await device(play, { phone: 'c1' });
  await quiet(play);
  applyPurchase(profile, 'credits15k', play.now, { restored: false, tx: t15.purchaseToken });
  play.offline = false;
  const c0 = profile.credits;
  assert.deepEqual(await svc.restore(), ['credits5k'], 'only the pack that came now (the settings: „Wiederhergestellt: 5.000 Credits“)');
  assert.equal(profile.credits, c0 + 5000, 'credits15k is not credited twice');
  assert.deepEqual(play.consumed.slice().sort(), ['tok-1', 'tok-2'], 'both consumed');
  // KAUFEN while an older purchase of the same pack is stuck (acknowledged by an older build)
  const t3 = play.add('credits35k', '1', { isAcknowledged: true });
  applyPurchase(profile, 'credits35k', play.now, { tx: t3.purchaseToken });
  const c1 = profile.credits;
  const r = await svc.purchase('credits35k');
  assert.deepEqual([r.ok, r.error, r.retry], [false, 'owned', true], 'already owned – finished now, buy again (main.js: „bitte noch einmal versuchen“)');
  assert.equal(profile.credits, c1, 'nothing granted twice');
  assert.equal(play.holds('credits35k'), false, 'consumed: Play sells it again');
  const again = await svc.purchase('credits35k');
  assert.equal(again.ok, true);
  assert.equal(profile.credits, c1 + 35000);
  svc.destroy();
});

test('Play: no auto-acknowledge on restore – a stuck pack is credited once by its token, consumed whatever isAcknowledged says, and sells again', async () => {
  const play = fakePlay(); // autoFinishTransactions on, as the plugin defaults
  play.add('credits35k'); // a purchase still open on Play (a pending payment that went through, a failed consume)
  const { svc, profile, grants } = await device(play, { phone: 'q3' });
  const c0 = profile.credits;
  // „Käufe wiederherstellen“ right away (before any return to the app)
  const r = await within(svc.restore());
  assert.equal(r.done, true, 'restore settles');
  await quiet(play);
  assert.ok(!play.calls.includes('restorePurchases'), 'restorePurchases (auto-acknowledge) is never called');
  assert.equal(profile.credits, c0 + 35000, 'the pack is credited');
  assert.equal(grants.filter(([id]) => id === 'credits35k').length >= 1, true);
  assert.deepEqual(play.consumed, ['tok-1'], 'and consumed');
  const again = await within(svc.purchase('credits35k'));
  assert.equal(again.done && again.value.ok, true, 'the same pack can be bought again');
  // an older build's restorePurchases acknowledged a pack without consuming it: credited once, consumed
  play.add('booster7', '1', { isAcknowledged: true });
  play.add('credits5k', '1', { isAcknowledged: true });
  applyPurchase(profile, 'credits5k', play.now, { tx: 'tok-4' }); // its grant had run before
  const c1 = profile.credits;
  await svc.restore();
  await quiet(play);
  assert.equal(profile.credits, c1, 'the pack credited before is not credited twice');
  assert.ok(profile.boostUntil > play.now, 'the booster arrives');
  assert.ok(play.consumed.includes('tok-3') && play.consumed.includes('tok-4'), 'both consumed although acknowledged');
  assert.equal(play.holds('booster7') || play.holds('credits5k'), false, 'Play sells both again');
  svc.destroy();
});

test('Play: the premium pass – acknowledged while its season runs, restored after a reinstall and a rollback, consumed when the season is over, the next one buyable', async () => {
  const play = fakePlay({ now: S2 });
  const a = await device(play, { phone: 'p1' });
  await quiet(play);
  const r = await a.svc.purchase('pass', { season: 2 });
  assert.equal(r.ok, true);
  assert.equal(r.season, 2);
  await quiet(play);
  assert.deepEqual(play.consumed, [], 'not consumed while season 2 runs');
  assert.deepEqual(play.acknowledged, ['tok-1'], 'acknowledged (Play keeps it, no refund after 3 days)');
  assert.equal(a.profile.pass.premium, true);
  a.svc.destroy();

  // a reinstall / a new phone in the same season: the pass comes back for season 2
  const b = await device(play, { phone: 'p2' });
  await quiet(play);
  const ids = await b.svc.restore();
  assert.ok(ids.includes('pass'), 'restore reports the pass');
  assert.deepEqual(b.profile.purchases.passSeasons, [2]);
  assert.equal(b.profile.pass.premium, true, 'premium again');
  assert.ok(b.grants.some(([id, info]) => id === 'pass' && info.season === 2 && info.restored === true), 'restored for its own season');
  b.svc.destroy();

  // a save rollback on the first phone: the record owns the pass, the profile not – buying it again
  // does not open the Play sheet, it grants the one Play holds
  const rolled = defaultProfile(play.now);
  const c = await device(play, { phone: 'p1', profile: rolled });
  await quiet(play);
  const n = play.calls.filter((x) => x === 'purchaseProduct').length;
  const owned = await c.svc.purchase('pass', { season: 2 });
  assert.equal(owned.ok, false);
  assert.equal(owned.error, 'owned');
  assert.equal(play.calls.filter((x) => x === 'purchaseProduct').length, n, 'no second payment');
  assert.equal(rolled.pass.premium, true, 'the profile has premium again');

  // season 3: the return to the app consumes the season-2 pass, so the new one can be bought
  play.now = S3;
  c.doc.back();
  await quiet(play);
  assert.deepEqual(play.consumed, ['tok-1'], 'the ended season’s pass is consumed');
  const r3 = await c.svc.purchase('pass', { season: 3 });
  assert.equal(r3.ok, true, 'next season’s pass is buyable');
  assert.equal(r3.season, 3);
  await quiet(play);
  assert.deepEqual(rolled.purchases.passSeasons, [2, 3]);
  c.svc.destroy();
});

test('Play: an ended season’s pass still on Play is consumed before the new one is bought (no recovery in between)', async () => {
  const play = fakePlay({ now: S3 });
  play.now = S2;
  play.add('pass', '1', { isAcknowledged: true }); // bought in season 2 on this phone, never consumed
  play.now = S3;
  const profile = defaultProfile(S2);
  applyPurchase(profile, 'pass', S2, { season: 2, restored: false });
  // the adapter's start-up recovery fails (offline), Play is back when KAUFEN is tapped
  play.offline = true;
  const d = await device(play, { phone: 'p3', profile });
  await quiet(play);
  play.offline = false;
  const r = await within(d.svc.purchase('pass', { season: 3 }));
  assert.equal(r.done, true);
  assert.equal(r.value.ok, true, 'not refused as ITEM_ALREADY_OWNED');
  assert.ok(play.consumed.includes('tok-1'), 'the season-2 pass was consumed first');
  assert.deepEqual(profile.purchases.passSeasons, [2, 3]);
  d.svc.destroy();
});

test('Play: errors by err.code – cancelled, already owned (granted now), no connection to Google Play, pending', async () => {
  const play = fakePlay();
  play.add('noads', '1', { isAcknowledged: true }); // bought on another phone
  play.offline = true; // … and this phone's start-up recovery could not ask Play
  const { svc, profile, doc } = await device(play, { phone: 'e1' });
  await quiet(play);
  assert.equal(profile.purchases.noads, false);
  play.offline = false;

  play.answer = 'cancel';
  assert.deepEqual(await svc.purchase('starter'), { ok: false, id: 'starter', error: 'cancelled' });
  assert.equal(profile.purchases.starter, false);

  play.answer = 'buy';
  const owned = await svc.purchase('noads');
  assert.equal(owned.error, 'owned', 'ITEM_ALREADY_OWNED is no cancellation');
  assert.equal(owned.retry, false, 'it came back now – nothing to buy again');
  await quiet(play);
  assert.equal(profile.purchases.noads, true, 'Werbefrei is granted from Play’s list');

  play.offline = true;
  assert.equal((await svc.purchase('starter')).error, 'unavailable', 'Product not found (offline, not set up)');
  play.offline = false;
  play.setupFails = true;
  assert.equal((await svc.purchase('starter')).error, 'unavailable', 'billing setup failed');
  play.setupFails = false;
  play.answer = 'network';
  assert.equal((await svc.purchase('starter')).error, 'unavailable', 'NETWORK_ERROR');

  play.answer = 'pending';
  const pend = await svc.purchase('starter');
  assert.equal(pend.error, 'pending');
  assert.equal(profile.purchases.starter, false, 'nothing before the payment is confirmed');
  play.complete('tok-2');
  doc.back();
  await quiet(play);
  assert.equal(profile.purchases.starter, true, 'granted once the payment went through');
  assert.ok(play.acknowledged.includes('tok-2'), 'and acknowledged');
  svc.destroy();
});

test('Play: a restore that cannot ask Play rejects – never "no purchases"', async () => {
  const play = fakePlay();
  const { svc } = await device(play, { phone: 'f1' });
  await quiet(play);
  play.offline = true;
  const r = await within(svc.restore());
  assert.equal(r.done, true);
  assert.ok(r.error, 'rejected (main.js: „Wiederherstellen fehlgeschlagen“)');
  play.setupFails = true;
  play.offline = false;
  assert.ok((await within(svc.restore())).error, 'a failed billing setup rejects as well');
  play.setupFails = false;
  assert.deepEqual(await svc.restore(), [], 'reachable and empty: no purchases');
  svc.destroy();
});

test('Play: refunds are never revoked (decision 03.12.2026) – a purchase that disappears from Play stays', async () => {
  const play = fakePlay();
  const { svc, profile, doc } = await device(play, { phone: 'r1' });
  await quiet(play);
  await svc.purchase('noads');
  await svc.purchase('skinghost');
  await quiet(play);
  play.refund('noads');
  play.refund('skinghost');
  doc.back();
  await quiet(play);
  assert.deepEqual(await svc.restore(), []);
  assert.equal(profile.purchases.noads, true, 'Werbefrei stays');
  assert.ok(profile.cosmetics.owned.includes('neonghost'), 'the skin stays');
  assert.equal(svc.owns('noads'), true);
  svc.destroy();
});

test('capacitor.config.json: NativePurchases.autoFinishTransactions is off; the adapter never calls restorePurchases', () => {
  const cfg = JSON.parse(readFileSync(new URL('../capacitor.config.json', import.meta.url), 'utf8'));
  assert.equal(cfg.plugins.NativePurchases.autoFinishTransactions, false);
  const src = readFileSync(new URL('../src/native/purchases-play.js', import.meta.url), 'utf8').replace(/\/\/.*$/gm, '');
  assert.ok(!/restorePurchases\s*\(/.test(src), 'no restorePurchases() call');
});
