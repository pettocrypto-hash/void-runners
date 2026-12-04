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
// - a call whose callback is lost (play.hang: a RuntimeException in the plugin's task) never settles;
// - onPurchasesUpdated answers the open Play sheet with the first purchase of ANY update
//   (handlePurchase(purchases.get(0), purchaseCall)): play.answer = { other: id } – a pending payment of
//   another product went through while the sheet was open (2.0 review).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { CONFIG } from '../src/config.js';
import { defaultProfile, normalizeProfile } from '../src/meta/profile.js';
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
      if (answer && typeof answer === 'object' && answer.other) {
        // the update of another purchase resolves this call; the sheet's own answer is dropped with the client
        const o = add(answer.other);
        return { ...o, quantity: 1, productType: 'inapp', appAccountToken: null, willCancel: null };
      }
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

/**
 * A phone with the game: its own storage (`phone`), the profile, the adapter on the fake Play.
 * afterGrant(changed): after each grant (main.js asks for the prices again when the profile changed);
 * refuse(id): main.js refuses that grant (onGrant → null, its meta layer broken, say).
 */
async function device(play, { phone = 'a', profile = null, getSeason = null, callMs = undefined, afterGrant = null, refuse = null } = {}) {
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
    // like main.js: true when the profile changed, false when it had it already, null when it refused
    // the grant (meta/rewards.applyPurchase ok: false – a pack without a token it takes)
    onGrant: (id, info) => {
      grants.push([id, info]);
      if (refuse && refuse(id)) return null;
      const res = applyPurchase(p, id, play.now, info);
      const changed = res.ok === true ? res.changed === true : null;
      if (afterGrant) afterGrant(changed);
      return changed;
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
  const r = await within(svc.purchase('credits25k')); // … and KAUFEN comes right after it
  assert.equal(r.done, true, 'the purchase settles');
  assert.equal(r.value.ok, true);
  await quiet(play);
  assert.deepEqual(play.lost, [], 'the recovery was not lost either');
  // the Play sheet stays open while something else asks Play (a price refresh after a grant)
  play.answer = null;
  const buying = svc.purchase('credits25k');
  await until(() => play.sheet, 'the Play sheet opens');
  const prices = svc.getProducts();
  play.sheet.respond('buy');
  const r2 = await within(buying);
  assert.equal(r2.done, true, 'the purchase on the open sheet is not lost');
  assert.equal(r2.value.ok, true);
  assert.equal((await within(prices)).done, true, 'the price refresh follows it');
  await quiet(play);
  assert.equal(profile.credits, c0 + 50000, 'two packs, each credited once');
  assert.equal(play.consumed.length, 2);
  assert.deepEqual(play.lost, []);
  assert.equal(play.maxActive, 1);
  // a later return still recovers (the recovery is not stuck)
  play.answer = 'buy';
  play.add('credits5k'); // a 2.0 pack (retired in 2.0.4) still open on Play
  doc.back();
  await quiet(play);
  assert.equal(profile.credits, c0 + 55000, 'the next return recovers again');
  svc.destroy();
});

test('Play: a call whose answer never comes does not stall the queue – it fails after its limit, the next purchase goes through', async () => {
  const play = fakePlay();
  const { svc, profile } = await device(play, { phone: 'h1', callMs: 80 });
  await quiet(play);
  const c0 = profile.credits;
  play.hang.add('getProducts'); // the price query's callback is lost
  const prices = svc.getProducts();
  const r = await within(svc.purchase('credits25k'), 2000);
  assert.equal(r.done, true, 'the purchase is not stuck behind the lost call');
  assert.equal(r.value.ok, true);
  assert.equal(profile.credits, c0 + 25000);
  const pr = await within(prices, 500);
  assert.equal(pr.done, true, 'the price list settles – without store prices');
  assert.equal(pr.value.find((p) => p.id === 'noads').price, '');
  // a lost purchase-list query: the restore fails (never "no purchases"), the queue goes on
  play.hang.clear();
  play.hang.add('getPurchases');
  assert.ok((await within(svc.restore(), 2000)).error, 'restore rejects');
  play.hang.clear();
  const r2 = await within(svc.purchase('credits25k'), 2000);
  assert.equal(r2.done && r2.value.ok, true);
  assert.equal(profile.credits, c0 + 50000);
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
  const t3 = play.add('credits200k', '1', { isAcknowledged: true });
  applyPurchase(profile, 'credits200k', play.now, { tx: t3.purchaseToken });
  const c1 = profile.credits;
  const r = await svc.purchase('credits200k');
  assert.deepEqual([r.ok, r.error, r.retry], [false, 'owned', true], 'already owned – finished now, buy again (main.js: „bitte noch einmal versuchen“)');
  assert.equal(profile.credits, c1, 'nothing granted twice');
  assert.equal(play.holds('credits200k'), false, 'consumed: Play sells it again');
  const again = await svc.purchase('credits200k');
  assert.equal(again.ok, true);
  assert.equal(profile.credits, c1 + 200000);
  svc.destroy();
});

test('Play: no auto-acknowledge on restore – a stuck pack is credited once by its token, consumed whatever isAcknowledged says, and sells again', async () => {
  const play = fakePlay(); // autoFinishTransactions on, as the plugin defaults
  play.add('credits200k'); // a purchase still open on Play (a pending payment that went through, a failed consume)
  const { svc, profile, grants } = await device(play, { phone: 'q3' });
  const c0 = profile.credits;
  // „Käufe wiederherstellen“ right away (before any return to the app)
  const r = await within(svc.restore());
  assert.equal(r.done, true, 'restore settles');
  await quiet(play);
  assert.ok(!play.calls.includes('restorePurchases'), 'restorePurchases (auto-acknowledge) is never called');
  assert.equal(profile.credits, c0 + 200000, 'the pack is credited');
  assert.equal(grants.filter(([id]) => id === 'credits200k').length >= 1, true);
  assert.deepEqual(play.consumed, ['tok-1'], 'and consumed');
  const again = await within(svc.purchase('credits200k'));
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
  play.add('skinghost', '1', { isAcknowledged: true }); // bought on another phone
  play.offline = true; // … and this phone's start-up recovery could not ask Play
  const { svc, profile, doc } = await device(play, { phone: 'e1' });
  await quiet(play);
  assert.ok(!profile.cosmetics.owned.includes('neonghost'));
  play.offline = false;

  // (a skin: Werbefrei, the starter pack and the bundle read Play's list before the sheet anyway)
  play.answer = 'buy';
  const owned = await svc.purchase('skinghost');
  assert.equal(owned.error, 'owned', 'ITEM_ALREADY_OWNED is no cancellation');
  assert.equal(owned.retry, false, 'it came back now – nothing to buy again');
  assert.deepEqual(play.calls.filter((x) => x === 'purchaseProduct'), ['purchaseProduct'], 'Play refused the sheet');
  await quiet(play);
  assert.ok(profile.cosmetics.owned.includes('neonghost'), 'the skin is granted from Play’s list');

  play.answer = 'cancel';
  assert.deepEqual(await svc.purchase('starter'), { ok: false, id: 'starter', error: 'cancelled' });
  assert.equal(profile.purchases.starter, false);

  // 2.0.1 review: on a product without a look at Play's list first, so the sheet itself is refused (the
  // starter reads the list before the sheet: offline, that look fails first – below)
  const sheetsBefore = play.calls.filter((x) => x === 'purchaseProduct').length;
  play.offline = true;
  assert.equal((await svc.purchase('skinsolar')).error, 'unavailable', 'Product not found (offline, not set up)');
  play.offline = false;
  play.setupFails = true;
  assert.equal((await svc.purchase('skinsolar')).error, 'unavailable', 'billing setup failed (message and code swapped)');
  play.setupFails = false;
  assert.equal(play.calls.filter((x) => x === 'purchaseProduct').length, sheetsBefore + 2, 'both answers came from the sheet');
  assert.ok(!profile.cosmetics.owned.includes('solarflare'));
  play.offline = true;
  assert.equal((await svc.purchase('starter')).error, 'unavailable', 'the starter: Play’s list cannot be read – not sold');
  play.offline = false;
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

// --- 2.0 review (Käufe und Werbung) -------------------------------------------------------------------------

test('Play: the open sheet answered with another product’s purchase (any purchase update) – each granted and settled as itself', async () => {
  const play = fakePlay();
  const { svc, profile, doc } = await device(play, { phone: 'u1' });
  await quiet(play);
  const c0 = profile.credits;
  // the 25.000-credits sheet is open when a pending Werbefrei payment goes through: the plugin hands the
  // open call that purchase
  play.answer = { other: 'noads' };
  const r = await svc.purchase('credits25k');
  assert.deepEqual(r, { ok: false, id: 'credits25k', error: 'pending' }, 'nothing of the pack yet (main.js: „Zahlung ausstehend“)');
  await quiet(play);
  assert.equal(profile.credits, c0, 'no credits for the Werbefrei purchase');
  assert.equal(profile.purchases.noads, true, 'Werbefrei granted as itself');
  assert.deepEqual(play.consumed, [], 'never consumed …');
  assert.deepEqual(play.acknowledged, ['tok-1'], '… but acknowledged: Play keeps it');
  assert.equal(svc.owns('noads'), true);
  // the player paid on the sheet: that purchase is on Play, the next return to the app credits it
  play.answer = 'buy';
  play.add('credits25k');
  doc.back();
  await quiet(play);
  assert.equal(profile.credits, c0 + 25000);
  assert.deepEqual(play.consumed, ['tok-2']);
  svc.destroy();
});

test('Play: Werbefrei, the starter pack and the bundle read Play’s list before the sheet – nothing is charged again for what another product gave', async () => {
  const sheets = (play) => play.calls.filter((x) => x === 'purchaseProduct').length;
  // bought one by one on the old phone; the new phone's start-up sync could not ask Play
  const play = fakePlay();
  play.add('noads', '1', { isAcknowledged: true });
  play.add('starter', '1', { isAcknowledged: true });
  play.offline = true;
  const a = await device(play, { phone: 't1' });
  await quiet(play);
  assert.equal(a.profile.purchases.noads, false);
  play.offline = false; // back online in the same session: the shop still offers the bundle
  const r = await a.svc.purchase('bundle');
  assert.deepEqual([r.ok, r.error, r.retry], [false, 'owned', false], 'not sold (main.js names what came back)');
  assert.equal(sheets(play), 0, 'the Play sheet never opened');
  assert.equal(a.profile.purchases.noads && a.profile.purchases.starter, true, 'both came back from Play’s list');
  a.svc.destroy();

  // the other way round: the bundle on Play – neither Werbefrei nor the starter pack is sold again
  const play2 = fakePlay();
  play2.add('bundle', '1', { isAcknowledged: true });
  play2.offline = true;
  const b = await device(play2, { phone: 't2' });
  await quiet(play2);
  play2.offline = false;
  for (const id of ['noads', 'starter']) {
    const o = await b.svc.purchase(id);
    assert.deepEqual([o.ok, o.error, o.retry], [false, 'owned', false], id);
  }
  assert.equal(sheets(play2), 0);
  assert.equal(b.profile.purchases.noads && b.profile.purchases.starter, true);
  b.svc.destroy();

  // Play's list cannot be read (its answer never comes): no sheet either – it could charge again
  const play3 = fakePlay();
  play3.add('noads', '1', { isAcknowledged: true });
  play3.offline = true;
  const c = await device(play3, { phone: 't3', callMs: 80 });
  await quiet(play3);
  play3.offline = false;
  play3.hang.add('getPurchases');
  assert.deepEqual(await c.svc.purchase('bundle'), { ok: false, id: 'bundle', error: 'unavailable' }, 'main.js: „Google Play ist gerade nicht erreichbar“');
  assert.equal(sheets(play3), 0);
  c.svc.destroy();

  // Play holds Werbefrei but its grant does not go through now: still no second payment
  const play5 = fakePlay();
  play5.add('noads', '1', { isAcknowledged: true });
  const e = await device(play5, { phone: 't5', refuse: (id) => id === 'noads' });
  await quiet(play5);
  assert.deepEqual(await e.svc.purchase('bundle'), { ok: false, id: 'bundle', error: 'owned', retry: false });
  assert.equal(sheets(play5), 0);
  e.svc.destroy();

  // nothing of it on Play: the bundle is sold as usual (one extra look at Play's list)
  const play4 = fakePlay();
  const d = await device(play4, { phone: 't4' });
  await quiet(play4);
  const ok = await d.svc.purchase('bundle');
  assert.equal(ok.ok, true);
  assert.equal(d.profile.purchases.noads && d.profile.purchases.starter, true);
  assert.equal(play4.calls.filter((x) => x === 'getPurchases').length, 2, 'the start-up recovery and the look before the sheet');
  d.svc.destroy();
});

test('Play (2.0.1 review): a skin whose grant main.js refuses is never noted as owned – once Play refunds it, it can be bought again', async () => {
  const play = fakePlay();
  let refusing = true;
  const { svc, profile } = await device(play, { phone: 'rf1', refuse: (id) => refusing && id === 'skinghost' });
  await quiet(play);
  const first = await svc.purchase('skinghost');
  assert.deepEqual([first.ok, first.granted], [true, false], 'paid on Play, not granted');
  assert.equal(svc.owns('skinghost'), false, 'not noted as owned');
  assert.equal((await svc.getProducts()).find((p) => p.id === 'skinghost').owned, false, 'the shop does not show it as bought');
  assert.equal(play.acknowledged.length, 0, 'never settled: Play refunds it after 3 days');
  // Play refunds the unsettled purchase: gone from its list. The grant works again – a new purchase
  play.purchases = play.purchases.filter((t) => t.productIdentifier !== 'skinghost');
  refusing = false;
  const again = await svc.purchase('skinghost');
  assert.deepEqual([again.ok, again.granted], [true, true], 'bought again and granted');
  assert.equal(svc.owns('skinghost'), true);
  assert.ok(profile.cosmetics.owned.includes('neonghost'), 'the skin is in the profile');
  svc.destroy();
});

test('Play: a long purchase token is credited; a grant the profile refuses is never consumed – Play keeps that pack', async () => {
  const play = fakePlay();
  const long = 'L'.repeat(240); // purchase tokens are opaque, of no documented length (today about 150 characters)
  play.add('credits5k', '1', { purchaseToken: long, transactionId: long });
  const p = defaultProfile(play.now);
  const c0 = p.credits;
  const { svc, profile } = await device(play, { phone: 'l1', profile: p });
  await quiet(play);
  assert.equal(profile.credits, c0 + 5000, 'credited by the start-up recovery');
  assert.deepEqual(play.consumed, [long], 'then consumed');
  assert.deepEqual(normalizeProfile(JSON.parse(JSON.stringify(profile))).purchases.tx, [long], 'its token survives a save');
  // a token the profile cannot take (far too long): refused – never consumed, so never lost
  const huge = 'H'.repeat(5000);
  play.add('credits15k', '1', { purchaseToken: huge, transactionId: huge });
  await svc.restore();
  await quiet(play);
  assert.equal(profile.credits, c0 + 5000, 'nothing credited');
  assert.equal(play.holds('credits15k'), true, 'still on Play (Play refunds what stays unsettled for 3 days)');
  assert.deepEqual(play.consumed, [long]);
  svc.destroy();
});

/** The text of `function name(` in src (up to its closing brace at the start of a line). */
function fnText(src, name) {
  const at = src.indexOf('\nfunction ' + name + '(');
  assert.ok(at >= 0, name + ' found');
  return src.slice(at, src.indexOf('\n}\n', at) + 2);
}

test('main.js: onGrant tells a refused grant (null) from one the profile had already (false) – the adapter settles only the latter', async () => {
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  const R = await import('../src/meta/rewards.js');
  const isObj = (v) => v !== null && typeof v === 'object';
  const make = (profile, rewards = R) =>
    new Function(
      'isObj',
      'profile',
      'rewards',
      `let purchaseText = '';
      const settingsOpen = false;
      const STARTER_CFG = {};
      const noop = () => {};
      const [syncProfile, guardProfile, announceSeason, checkAchievementsNow, saveNow, refreshProducts, refreshMenus, showSettingsScreen, grantRewardNow] = Array(9).fill(noop);
      const purchaseFeedback = () => 'ok';
      const passSeasonOf = () => 1;
      const now = () => 0;
      const metaFn = (m, n) => (m === 'rewards' && n === 'applyPurchase' ? rewards.applyPurchase : null);
      const metaCall = (m, n, ...a) => {
        try {
          return rewards.applyPurchase(...a);
        } catch {
          return undefined;
        }
      };
      ${fnText(main, 'applyPurchase')}
      return applyPurchase;`,
    )(isObj, profile, rewards);
  const p = defaultProfile(0);
  const apply = make(p);
  assert.equal(apply('credits5k', { restored: false, tx: 'T1' }), true, 'credited');
  assert.equal(apply('credits5k', { restored: false, tx: 'T1' }), false, 'credited before: consumed now');
  assert.equal(apply('credits5k', { restored: false }), null, 'no token: refused');
  assert.equal(apply('credits5k', { restored: false, tx: 'x'.repeat(5000) }), null, 'a token the profile cannot take: refused');
  assert.equal(apply('noads', { restored: false }), true);
  assert.equal(apply('noads', { restored: true }), false);
  assert.equal(make(null)('noads', { restored: false }), null, 'no profile yet: refused');
  const broken = {
    applyPurchase: () => {
      throw new Error('meta');
    },
  };
  assert.equal(make(defaultProfile(0), broken)('credits5k', { restored: false, tx: 'T2' }), null, 'the meta layer failed: refused');
  assert.match(main, /onGrant: \(id, info\) => applyPurchase\(id, info\)/, 'the service’s onGrant is applyPurchase');
});

test('Play: a payment still pending on Play says so – never „bitte noch einmal versuchen“ on every try', async () => {
  const play = fakePlay();
  const { svc, profile, doc } = await device(play, { phone: 'w1' });
  await quiet(play);
  const c0 = profile.credits;
  const sheets = () => play.calls.filter((x) => x === 'purchaseProduct').length;
  play.answer = 'pending';
  assert.equal((await svc.purchase('credits25k')).error, 'pending', 'paid in cash at a shop later, say');
  play.answer = 'buy';
  // Play refuses a second purchase of it meanwhile (ITEM_ALREADY_OWNED): still pending
  assert.deepEqual(await svc.purchase('credits25k'), { ok: false, id: 'credits25k', error: 'pending' });
  // the pass and Werbefrei: Play's list before the sheet shows them already – no sheet
  play.answer = 'pending';
  assert.equal((await svc.purchase('pass', { season: 2 })).error, 'pending');
  assert.equal((await svc.purchase('noads')).error, 'pending');
  play.answer = 'buy';
  const n = sheets();
  assert.deepEqual(await svc.purchase('pass', { season: 2 }), { ok: false, id: 'pass', error: 'pending' });
  assert.deepEqual(await svc.purchase('bundle'), { ok: false, id: 'bundle', error: 'pending' }, 'the bundle would charge for Werbefrei again');
  assert.equal(sheets(), n, 'no sheet opened');
  // the payments go through: each arrives once
  for (const t of play.purchases) play.complete(t.purchaseToken);
  doc.back();
  await quiet(play);
  assert.equal(profile.credits, c0 + 25000);
  assert.equal(profile.pass.premium, true);
  assert.equal(profile.purchases.noads, true);
  svc.destroy();
});

test('Play: owned by the record but Play out of reach – „nicht erreichbar“, never „Schon gekauft“ for what the profile lacks', async () => {
  const play = fakePlay();
  const a = await device(play, { phone: 'v1' });
  await quiet(play);
  assert.equal((await a.svc.purchase('skinghost')).ok, true);
  assert.equal((await a.svc.purchase('pass', { season: 2 })).ok, true);
  a.svc.destroy();
  // a save rollback on the same phone, and Play cannot be asked
  play.offline = true;
  const b = await device(play, { phone: 'v1', profile: defaultProfile(play.now) });
  await quiet(play);
  assert.deepEqual(await b.svc.purchase('skinghost'), { ok: false, id: 'skinghost', error: 'unavailable' });
  assert.deepEqual(await b.svc.purchase('pass', { season: 2 }), { ok: false, id: 'pass', error: 'unavailable' });
  assert.equal(play.calls.filter((x) => x === 'purchaseProduct').length, 2, 'no second sheet');
  // reachable again: the restore path brings them back
  play.offline = false;
  const r = await b.svc.purchase('skinghost');
  assert.deepEqual([r.error, r.retry], ['owned', false]);
  assert.ok(b.profile.cosmetics.owned.includes('neonghost'));
  assert.equal((await b.svc.purchase('pass', { season: 2 })).error, 'owned');
  assert.equal(b.profile.pass.premium, true);
  b.svc.destroy();
});

test('Play: price refreshes asked for while purchases come back share one query – a purchase never waits behind a row of them', async () => {
  const play = fakePlay();
  for (const id of ['noads', 'starter', 'skinghost', 'skinsolar', 'pass']) play.add(id, '1', { isAcknowledged: true }); // the old phone
  const box = {};
  const lists = [];
  // like main.js: the prices right after creating the service, and again after every grant that changed the profile
  const d = await device(play, { phone: 'g1', afterGrant: (changed) => changed && lists.push(box.svc.getProducts()) });
  box.svc = d.svc;
  lists.push(d.svc.getProducts());
  await quiet(play);
  assert.equal(lists.length, 6, 'the start and five restored products asked');
  assert.equal(play.calls.filter((x) => x === 'getProducts').length, 1, 'one query answered them all');
  const answers = await Promise.all(lists);
  for (const l of answers) assert.equal(l.find((x) => x.id === 'noads').price, 'P:noads');
  assert.equal(answers[answers.length - 1].find((x) => x.id === 'skinsolar').owned, true, 'ownership as of the answer');
  // a refresh after that asks Play again
  await d.svc.getProducts();
  assert.equal(play.calls.filter((x) => x === 'getProducts').length, 2);
  d.svc.destroy();
});

// --- 2.0.4 price ladder --------------------------------------------------------------------------------------

test('Play 2.0.4: a retired pack is never asked for, listed or sold – an open purchase of it (bought in 2.0.3) is still credited with its old amount and consumed', async () => {
  const play = fakePlay();
  play.add('credits35k'); // bought in 2.0.3 – the update came before its consume
  const asked = [];
  const ask = play.getProducts;
  play.getProducts = (a) => (asked.push(a.productIdentifiers.slice()), ask(a));
  const p = defaultProfile(play.now);
  const c0 = p.credits;
  const { svc, profile } = await device(play, { phone: 'r204', profile: p });
  await quiet(play);
  assert.equal(profile.credits, c0 + 35000, 'the start-up recovery credits it with its old amount');
  assert.deepEqual(play.consumed, ['tok-1'], '… and consumes it: Play never refunds it');
  const retired = Object.keys(CONFIG.products).filter((id) => CONFIG.products[id].retired === true);
  assert.deepEqual(retired, ['credits5k', 'credits15k', 'credits35k']);
  const list = await svc.getProducts();
  assert.deepEqual(asked[asked.length - 1], Object.keys(CONFIG.products).filter((id) => !retired.includes(id)), 'Play is asked for the products on sale only');
  assert.ok(!list.some((x) => retired.includes(x.id)), 'and lists only those');
  assert.equal(list.find((x) => x.id === 'credits200k').price, 'P:credits200k');
  // never sold again, even while Play still sells it (until it is deactivated in the Play Console)
  const sheets = () => play.calls.filter((x) => x === 'purchaseProduct').length;
  for (const id of retired) assert.deepEqual(await svc.purchase(id), { ok: false, id, error: 'unknown' }, id);
  assert.equal(sheets(), 0, 'no Play sheet');
  const r = await svc.purchase('credits200k');
  assert.equal(r.ok, true);
  await quiet(play);
  assert.equal(profile.credits, c0 + 35000 + 200000);
  // „Käufe wiederherstellen“ names an old pack it credited only now
  play.add('credits5k');
  assert.deepEqual(await svc.restore(), ['credits5k']);
  await quiet(play);
  assert.equal(profile.credits, c0 + 240000);
  assert.equal(play.holds('credits5k') || play.holds('credits35k') || play.holds('credits200k'), false, 'all consumed');
  svc.destroy();
});
