// Services tests (node:test, ARCHITECTURE §14.9): ad rules (interstitial cadence, daily, no-ads,
// first runs), the rewarded / interstitial mock overlay, the purchase mock (demo dialog, own store
// key, owned / per season, restore, broken storage) and the leaderboards (local board in the
// profile, prepared online adapter). The overlays run against a tiny fake DOM with a fake clock –
// no real DOM, no real timers, fast.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CONFIG } from '../src/config.js';
import { defaultProfile, normalizeProfile } from '../src/meta/profile.js';
import { applyPurchase } from '../src/meta/rewards.js';
import { AD_PLACEMENTS, createAdService, isInterstitialDue } from '../src/services/ads.js';
import { MOCK_STORE_KEY, createPurchaseService, demoBoosted } from '../src/services/purchases.js';
import { compareEntries, createLeaderboard, createOnlineLeaderboard, normalizeEntry } from '../src/services/leaderboard.js';

// ---------------------------------------------------------------------------------------------
// fake DOM, window and clock

class FakeElement {
  constructor(doc, tag) {
    this.ownerDocument = doc;
    this.tagName = String(tag).toUpperCase();
    this.children = [];
    this.parentNode = null;
    this.attributes = {};
    this.listeners = {};
    this.className = '';
    this.id = '';
    this.innerHTML = '';
    this._text = '';
    const el = this;
    this.classList = {
      add: (c) => {
        if (!el.classList.contains(c)) el.className = (el.className + ' ' + c).trim();
      },
      remove: (c) => {
        el.className = el.className.split(/\s+/).filter((x) => x && x !== c).join(' ');
      },
      contains: (c) => el.className.split(/\s+/).includes(c),
    };
  }
  get textContent() {
    return this._text + this.children.map((c) => c.textContent).join('');
  }
  set textContent(v) {
    this._text = String(v);
    this.children = [];
  }
  setAttribute(k, v) {
    this.attributes[k] = String(v);
  }
  getAttribute(k) {
    return Object.prototype.hasOwnProperty.call(this.attributes, k) ? this.attributes[k] : null;
  }
  appendChild(c) {
    if (c.parentNode) c.parentNode.removeChild(c);
    c.parentNode = this;
    this.children.push(c);
    return c;
  }
  removeChild(c) {
    const i = this.children.indexOf(c);
    if (i < 0) throw new Error('not a child');
    this.children.splice(i, 1);
    c.parentNode = null;
    return c;
  }
  addEventListener(type, fn) {
    (this.listeners[type] = this.listeners[type] || []).push(fn);
  }
  removeEventListener(type, fn) {
    const l = this.listeners[type] || [];
    const i = l.indexOf(fn);
    if (i >= 0) l.splice(i, 1);
  }
  /** Bubbling click from this element up to the root. */
  click() {
    const e = { type: 'click', target: this };
    for (let n = this; n; n = n.parentNode) for (const fn of (n.listeners.click || []).slice()) fn(e);
  }
  focus() {
    this.ownerDocument.activeElement = this;
  }
}

function fakeDocument() {
  const doc = { activeElement: null };
  doc.createElement = (tag) => new FakeElement(doc, tag);
  doc.head = doc.createElement('head');
  doc.body = doc.createElement('body');
  doc.getElementById = (id) => {
    const walk = (n) => {
      if (n.id === id) return n;
      for (const c of n.children) {
        const hit = walk(c);
        if (hit) return hit;
      }
      return null;
    };
    return walk(doc.head) || walk(doc.body);
  };
  return doc;
}

function fakeWindow() {
  const listeners = [];
  return {
    listeners,
    addEventListener(type, fn, capture) {
      listeners.push({ type, fn, capture });
    },
    removeEventListener(type, fn, capture) {
      const i = listeners.findIndex((l) => l.type === type && l.fn === fn && l.capture === capture);
      if (i >= 0) listeners.splice(i, 1);
    },
    key(key, extra = {}) {
      const e = { type: 'keydown', key, repeat: false, stopped: false, prevented: false, ...extra };
      e.stopImmediatePropagation = () => (e.stopped = true);
      e.preventDefault = () => (e.prevented = true);
      for (const l of listeners.slice()) if (l.type === 'keydown') l.fn(e);
      return e;
    },
  };
}

function fakeClock() {
  let t = 1000;
  let seq = 0;
  const due = new Map(); // id → { at, fn, every }
  const clock = {
    now: () => t,
    timers: {
      setTimeout(fn, ms) {
        due.set(++seq, { at: t + Math.max(0, ms || 0), fn, every: 0 });
        return seq;
      },
      clearTimeout(id) {
        due.delete(id);
      },
      setInterval(fn, ms) {
        due.set(++seq, { at: t + Math.max(1, ms || 0), fn, every: Math.max(1, ms || 0) });
        return seq;
      },
      clearInterval(id) {
        due.delete(id);
      },
    },
    get pending() {
      return due.size;
    },
    /** Moves the clock forward, firing due timers in time order. */
    advance(ms) {
      const end = t + ms;
      for (;;) {
        let next = null;
        for (const [id, d] of due) if (d.at <= end && (!next || d.at < next[1].at)) next = [id, d];
        if (!next) break;
        const [id, d] = next;
        t = d.at;
        if (d.every) d.at += d.every;
        else due.delete(id);
        d.fn();
      }
      t = end;
    },
  };
  return clock;
}

const flush = () => new Promise((resolve) => setImmediate(resolve));

function find(root, pred) {
  if (pred(root)) return root;
  for (const c of root.children) {
    const hit = find(c, pred);
    if (hit) return hit;
  }
  return null;
}

const byClass = (root, cls) => find(root, (n) => n.classList.contains(cls));

function adSetup(extra = {}) {
  const doc = fakeDocument();
  const win = fakeWindow();
  const clock = fakeClock();
  let noAds = false;
  const shown = [];
  const closed = [];
  const ads = createAdService({
    isNoAds: () => noAds,
    onShow: (kind, placement) => shown.push([kind, placement]),
    onClose: (kind, result) => closed.push([kind, result]),
    root: doc.body,
    doc,
    win,
    timers: clock.timers,
    now: clock.now,
    ...extra,
  });
  return { doc, win, clock, ads, shown, closed, setNoAds: (v) => (noAds = v) };
}

// ---------------------------------------------------------------------------------------------
// ads

test('ads: interstitial only after a death, never in the daily, with no-ads or in the first runs, at most every N runs', () => {
  const min = CONFIG.ads.interstitialMinRuns;
  const every = CONFIG.ads.interstitialEvery;
  assert.equal(min, 3);
  assert.equal(every, 3);
  const ok = { outcome: 'dead', runs: min, runsSinceInterstitial: every, daily: false };
  assert.equal(isInterstitialDue(ok), true);
  assert.equal(isInterstitialDue({ ...ok, outcome: 'extracted' }), false, 'never after an extraction');
  assert.equal(isInterstitialDue({ ...ok, daily: true }), false, 'never in the daily');
  assert.equal(isInterstitialDue(ok, { noAds: true }), false, 'never with no-ads');
  assert.equal(isInterstitialDue({ ...ok, runs: min - 1 }), false, 'not in the first runs');
  assert.equal(isInterstitialDue({ ...ok, runsSinceInterstitial: every - 1 }), false, 'at most one every N runs');
  assert.equal(isInterstitialDue({ ...ok, runs: 50, runsSinceInterstitial: 40 }), true);
  assert.equal(isInterstitialDue({}), false);
  assert.equal(isInterstitialDue(null), false);
  assert.equal(isInterstitialDue({ ...ok, runs: NaN }), false);
  assert.equal(isInterstitialDue({ ...ok, runsSinceInterstitial: 1 }, { ads: { interstitialEvery: 1, interstitialMinRuns: 0 } }), true);

  // cadence over a career: a player who always dies (runs = finished runs before this one,
  // runsSinceInterstitial counts this run, reset after an interstitial)
  const { ads, setNoAds } = adSetup();
  let since = 0;
  const shownAt = [];
  for (let run = 1; run <= 15; run++) {
    since++;
    if (ads.interstitialDue({ outcome: 'dead', runs: run - 1, runsSinceInterstitial: since, daily: false })) {
      shownAt.push(run);
      since = 0;
    }
  }
  assert.deepEqual(shownAt, [4, 7, 10, 13], 'first after the 3 protected runs, then every 3rd run');
  setNoAds(true);
  assert.equal(ads.interstitialDue({ outcome: 'dead', runs: 20, runsSinceInterstitial: 9 }), false);
  ads.destroy();
});

test('ads: rewarded with no-ads pays at once, without overlay', async () => {
  const { ads, doc, setNoAds, shown, clock } = adSetup();
  setNoAds(true);
  for (const placement of AD_PLACEMENTS) {
    assert.equal(ads.rewardedAvailable(placement), true);
    assert.equal(await ads.showRewarded(placement), true);
  }
  assert.equal(doc.body.children.length, 0, 'no overlay');
  assert.equal(doc.head.children.length, 0, 'not even the stylesheet');
  assert.deepEqual(shown, [], 'no ad shown');
  await ads.showInterstitial();
  assert.equal(doc.body.children.length, 0);
  assert.equal(clock.pending, 0);
  assert.equal(await ads.showRewarded('jackpot'), false, 'unknown placement');
  assert.equal(ads.rewardedAvailable('jackpot'), false);
  ads.destroy();
});

test('ads: rewarded mock – full countdown pays, overlay labelled, cleans up after itself', async () => {
  const { ads, doc, clock, shown, closed } = adSetup();
  let result = null;
  const pending = ads.showRewarded('double').then((r) => (result = r));
  const overlay = doc.body.children[0];
  assert.ok(overlay && overlay.classList.contains('vr-ad'));
  assert.equal(overlay.getAttribute('role'), 'dialog');
  assert.equal(overlay.getAttribute('aria-modal'), 'true');
  assert.match(overlay.textContent, /WERBUNG \(Demo\)/);
  assert.match(overlay.textContent, /Belohnung erst nach Ablauf/);
  assert.match(overlay.textContent, /Credits verdoppeln/);
  assert.deepEqual(shown, [['rewarded', 'double']]);
  assert.equal(doc.head.children.length, 1, 'stylesheet injected');
  const sec = byClass(overlay, 'vr-ad-sec');
  assert.equal(sec.textContent, String(CONFIG.ads.mockSeconds.rewarded));
  assert.match(byClass(overlay, 'vr-ad-ring').innerHTML, new RegExp('animation-duration:' + CONFIG.ads.mockSeconds.rewarded + 's'));
  const closeBtn = byClass(overlay, 'vr-ad-close');
  assert.equal(doc.activeElement, closeBtn, 'focus on ✕');
  assert.equal(ads.isShowing(), true);
  assert.equal(ads.rewardedAvailable('revive'), false, 'one ad at a time');
  assert.equal(await ads.showRewarded('revive'), false);

  clock.advance(2100);
  assert.equal(sec.textContent, String(CONFIG.ads.mockSeconds.rewarded - 2));
  assert.ok(!overlay.classList.contains('is-done'));
  clock.advance(CONFIG.ads.mockSeconds.rewarded * 1000 - 2100 + 50);
  assert.ok(overlay.classList.contains('is-done'));
  assert.equal(sec.textContent, '✓');
  assert.match(overlay.textContent, /Belohnung erhalten/);
  await flush();
  assert.equal(result, null, 'the ✓ state stays a moment');
  clock.advance(1000);
  await pending;
  assert.equal(result, true);
  assert.deepEqual(closed, [['rewarded', true]]);
  clock.advance(500);
  assert.equal(doc.body.children.length, 0, 'overlay removed');
  assert.equal(clock.pending, 0, 'no timer left');
  assert.equal(ads.isShowing(), false);
  ads.destroy();
  assert.equal(doc.head.children.length, 0, 'stylesheet removed with the last service');
});

test('ads: closing a rewarded ad early gives no reward; ✕ ignores the opening tap; Escape closes', async () => {
  const { ads, doc, clock, win } = adSetup();
  const p1 = ads.showRewarded('revive');
  const closeBtn = byClass(doc.body.children[0], 'vr-ad-close');
  closeBtn.click(); // same tap that opened the ad
  assert.equal(ads.isShowing(), true, 'armed only after 300 ms');
  clock.advance(1000);
  closeBtn.click();
  assert.equal(await p1, false, 'closed before the end: no reward');
  assert.equal(ads.isShowing(), false);

  const p2 = ads.showRewarded('reroll');
  clock.advance(500);
  const enter = win.key('Enter', { repeat: true });
  assert.equal(enter.stopped, true, 'keys never reach the game or the UI below');
  assert.equal(enter.prevented, true, 'a held Enter does not close the ad');
  const one = win.key('1');
  assert.equal(one.stopped, true);
  assert.equal(ads.isShowing(), true);
  const esc = win.key('Escape');
  assert.equal(esc.stopped && esc.prevented, true);
  assert.equal(await p2, false);
  assert.equal(win.key('1').stopped, false, 'no ad open: keys pass');

  // back() (Android Back) closes like ✕
  const p3 = ads.showRewarded('double');
  assert.equal(ads.back(), true);
  assert.equal(await p3, false);
  assert.equal(ads.back(), false);
  clock.advance(1000);
  assert.equal(doc.body.children.length, 0);
  ads.destroy();
  assert.equal(win.listeners.length, 0, 'key listener removed');
});

test('ads: interstitial mock resolves after its countdown or ✕; destroy closes everything', async () => {
  const { ads, doc, clock, shown, closed } = adSetup();
  let done = false;
  const p = ads.showInterstitial().then((v) => {
    done = true;
    return v;
  });
  const overlay = doc.body.children[0];
  assert.equal(overlay.getAttribute('data-kind'), 'interstitial');
  assert.match(overlay.textContent, /WERBUNG \(Demo\)/);
  assert.doesNotMatch(overlay.textContent, /Belohnung:/);
  assert.equal(byClass(overlay, 'vr-ad-sec').textContent, String(CONFIG.ads.mockSeconds.interstitial));
  clock.advance(CONFIG.ads.mockSeconds.interstitial * 1000 + 1000);
  assert.equal(await p, undefined);
  assert.equal(done, true);
  assert.deepEqual(shown, [['interstitial', null]]);
  assert.deepEqual(closed, [['interstitial', undefined]]);

  // two ads in a row share one stylesheet; destroy() mid-ad resolves and removes everything
  const p2 = ads.showInterstitial();
  assert.equal(doc.head.children.length, 1);
  clock.advance(400);
  byClass(doc.body.children[doc.body.children.length - 1], 'vr-ad-close').click();
  await p2;
  const p3 = ads.showRewarded('revive');
  ads.destroy();
  assert.equal(await p3, false);
  assert.equal(doc.body.children.length, 0);
  assert.equal(doc.head.children.length, 0);
  assert.equal(clock.pending, 0);
  assert.equal(await ads.showRewarded('revive'), false, 'destroyed');
  await ads.showInterstitial();
});

test('ads: without a DOM (Node, headless) a rewarded ad cannot pay and nothing throws', async () => {
  const ads = createAdService({ isNoAds: () => false });
  assert.equal(await ads.showRewarded('revive'), false);
  assert.equal(await ads.showInterstitial(), undefined);
  ads.destroy();
  const broken = createAdService({
    isNoAds: () => {
      throw new Error('boom');
    },
  });
  assert.equal(await broken.showRewarded('revive'), false, 'a throwing isNoAds never grants for free');
  assert.equal(broken.interstitialDue({ outcome: 'dead', runs: 9, runsSinceInterstitial: 9 }), true);
});

// ---------------------------------------------------------------------------------------------
// purchases

function fakeBackend(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => data.set(k, String(v)),
    removeItem: (k) => data.delete(k),
  };
}

function shopSetup(extra = {}) {
  const doc = fakeDocument();
  const win = fakeWindow();
  const clock = fakeClock();
  const backend = extra.backend || fakeBackend({ 'voidrunners.save': '{"version":2}' });
  const grants = [];
  const shop = createPurchaseService({
    root: doc.body,
    doc,
    win,
    timers: clock.timers,
    now: clock.now,
    backend,
    onGrant: (id, info) => grants.push([id, info]),
    getSeason: () => 3,
    ...extra,
  });
  return { doc, win, clock, backend, grants, shop };
}

const dialogOf = (doc) => doc.body.children.find((c) => c.classList.contains('vr-buy') && !c.classList.contains('is-closing'));

test('purchases: demo dialog „Testkauf – es wird nichts berechnet“, KAUFEN grants and records in its own key', async () => {
  const { doc, clock, backend, grants, shop } = shopSetup();
  const products = await shop.getProducts();
  assert.deepEqual(products.map((p) => p.id), Object.keys(CONFIG.products).filter((id) => CONFIG.products[id].retired !== true), 'everything on sale (2.0.4: no retired pack)');
  for (const p of products) {
    assert.equal(p.name, CONFIG.products[p.id].name);
    assert.equal(p.price, CONFIG.products[p.id].price);
    assert.equal(p.owned, false);
  }
  assert.deepEqual(products.find((p) => p.id === 'starter').grants, CONFIG.products.starter.grants);
  assert.equal(products.find((p) => p.id === 'pass').type, 'season');

  const pending = shop.purchase('noads');
  const dlg = dialogOf(doc);
  assert.ok(dlg, 'dialog open');
  assert.equal(dlg.getAttribute('role'), 'dialog');
  const text = dlg.textContent;
  assert.match(text, /Testkauf – es wird nichts berechnet/);
  assert.match(text, /TESTKAUF · DEMO/);
  assert.ok(text.includes(CONFIG.products.noads.name) && text.includes(CONFIG.products.noads.desc) && text.includes(CONFIG.products.noads.price));
  const ok = byClass(dlg, 'vr-buy-ok');
  const cancel = byClass(dlg, 'vr-buy-cancel');
  assert.equal(ok.textContent, 'KAUFEN (TESTKAUF)');
  assert.equal(cancel.textContent, 'ABBRECHEN');
  assert.equal(doc.activeElement, cancel, 'safe default focus');
  assert.equal(shop.isOpen(), true);
  ok.click(); // the double tap that opened the dialog
  assert.equal(shop.isOpen(), true, 'KAUFEN armed only after 400 ms');
  assert.ok(ok.classList.contains('is-nudge'));
  clock.advance(450);
  ok.click();
  const r = await pending;
  assert.deepEqual(r, { ok: true, id: 'noads', season: null, granted: true });
  assert.deepEqual(grants, [['noads', { season: null, restored: false }]]);
  assert.deepEqual(JSON.parse(backend.getItem(MOCK_STORE_KEY)), { version: 1, owned: ['noads'], passSeasons: [] });
  assert.equal(MOCK_STORE_KEY, 'voidrunners.mockstore');
  assert.equal(backend.getItem('voidrunners.save'), '{"version":2}', 'the save game is never touched');
  assert.equal(shop.owns('noads'), true);
  assert.equal((await shop.getProducts()).find((p) => p.id === 'noads').owned, true);

  // a nonconsumable only once
  assert.deepEqual(await shop.purchase('noads'), { ok: false, id: 'noads', season: null, error: 'owned' });
  assert.equal(grants.length, 1);
  clock.advance(500);
  assert.equal(doc.body.children.length, 0, 'dialog removed');
  shop.destroy();
  assert.equal(doc.head.children.length, 0);
});

test('purchases: cancel (button, Escape, backdrop, back) records nothing; unknown, busy', async () => {
  const { doc, clock, win, backend, grants, shop } = shopSetup();
  let p = shop.purchase('starter');
  byClass(dialogOf(doc), 'vr-buy-cancel').click();
  assert.deepEqual(await p, { ok: false, id: 'starter', season: null, error: 'cancelled' });

  p = shop.purchase('starter');
  assert.deepEqual(await shop.purchase('noads'), { ok: false, id: 'noads', season: null, error: 'busy' });
  const esc = win.key('Escape');
  assert.equal(esc.stopped && esc.prevented, true);
  assert.equal((await p).error, 'cancelled');

  p = shop.purchase('starter');
  const dlg = dialogOf(doc);
  byClass(dlg, 'vr-buy-name').click(); // a tap on the card is not the backdrop
  assert.equal(shop.isOpen(), true);
  dlg.click(); // the dimmed backdrop
  assert.equal((await p).error, 'cancelled');

  p = shop.purchase('starter');
  assert.equal(shop.back(), true);
  assert.equal((await p).error, 'cancelled');
  assert.equal(shop.back(), false);

  assert.deepEqual(await shop.purchase('gems'), { ok: false, id: 'gems', error: 'unknown' });
  assert.deepEqual(grants, []);
  assert.equal(backend.getItem(MOCK_STORE_KEY), null);
  clock.advance(1000);
  assert.equal(doc.body.children.length, 0);
  shop.destroy();
  assert.equal(win.listeners.length, 0);
});

test('purchases: premium pass once per season; restore grants everything owned again', async () => {
  const { doc, clock, grants, shop, backend } = shopSetup();
  const buy = async (id, info) => {
    const p = shop.purchase(id, info);
    const dlg = dialogOf(doc);
    if (!dlg) return p;
    clock.advance(450);
    byClass(dlg, 'vr-buy-ok').click();
    return p;
  };
  const r = await buy('pass', { season: 2 });
  assert.deepEqual(r, { ok: true, id: 'pass', season: 2, granted: true });
  assert.match(doc.body.children[0].textContent, /Saison 2/);
  // the shop's facts for a season product (main.js: shopModel validText / lateText): the note
  // replaces 'Saison n', the late note sits below it; anything that is not a text is ignored
  {
    const late = 'Gilt nur bis Saisonende: schaltet 3 Premium-Belohnungen der erreichten Stufen frei – Saison 5 braucht einen neuen Pass.';
    const p = shop.purchase('pass', { season: 4, note: 'Saison 4 · noch 1:00 h', lateNote: late });
    const dlg = dialogOf(doc);
    assert.equal(byClass(dlg, 'vr-buy-season').textContent, 'Saison 4 · noch 1:00 h');
    assert.equal(byClass(dlg, 'vr-buy-late').textContent, late);
    assert.equal(shop.back(), true);
    assert.equal((await p).error, 'cancelled');
    const q = shop.purchase('pass', { season: 4, note: '   ', lateNote: 42 });
    const d2 = dialogOf(doc);
    // without a note the dialog still names season and skin theme (stage 4, CONFIG.pass.themes)
    const themes = CONFIG.pass.themes;
    assert.equal(byClass(d2, 'vr-buy-season').textContent, 'Saison 4 „' + themes[3 % themes.length].name + '“');
    assert.equal(byClass(d2, 'vr-buy-late'), null);
    assert.equal(shop.back(), true);
    assert.equal((await q).error, 'cancelled');
    clock.advance(500);
  }
  assert.equal(shop.owns('pass', 2), true);
  assert.equal(shop.owns('pass', 3), false);
  assert.equal(shop.owns('pass'), false, 'getSeason() → 3');
  assert.deepEqual(await buy('pass', { season: 2 }), { ok: false, id: 'pass', season: 2, error: 'owned' });
  assert.deepEqual(await buy('pass'), { ok: true, id: 'pass', season: 3, granted: true }, 'season defaults to getSeason()');
  assert.equal((await shop.getProducts()).find((p) => p.id === 'pass').owned, true);
  assert.equal((await shop.getProducts({ season: 4 })).find((p) => p.id === 'pass').owned, false);
  await buy('starter');
  assert.deepEqual(JSON.parse(backend.getItem(MOCK_STORE_KEY)), { version: 1, owned: ['starter'], passSeasons: [2, 3] });

  grants.length = 0;
  const restored = await shop.restore();
  assert.deepEqual(restored, ['starter', 'pass']);
  assert.deepEqual(grants, [
    ['starter', { season: null, restored: true }],
    ['pass', { season: 2, restored: true }],
    ['pass', { season: 3, restored: true }],
  ]);

  // a second service instance (new app start) reads the same store
  const again = createPurchaseService({ backend, onGrant: () => {}, root: doc.body, doc, win: null });
  assert.equal(again.owns('starter'), true);
  assert.equal(again.owns('pass', 3), true);
  again.destroy();

  // no season known for the pass → error, no dialog
  const noSeason = createPurchaseService({ backend: fakeBackend(), root: doc.body, doc, win: null, onGrant: () => {} });
  assert.deepEqual(await noSeason.purchase('pass'), { ok: false, id: 'pass', error: 'season' });
  noSeason.destroy();
  shop.destroy();
});

test('purchases: missing or throwing storage keeps working in memory; onGrant errors are survivable', async (t) => {
  const logged = [];
  t.mock.method(console, 'error', (...args) => logged.push(args[0]));
  const throwing = {
    getItem() {
      throw new Error('SecurityError');
    },
    setItem() {
      throw new Error('QuotaExceededError');
    },
    removeItem() {},
  };
  for (const backend of [null, throwing]) {
    let calls = 0;
    const { doc, clock, shop } = shopSetup({
      backend,
      onGrant: () => {
        calls++;
        if (calls === 1) throw new Error('profile not ready');
      },
    });
    const p = shop.purchase('noads');
    clock.advance(450);
    byClass(dialogOf(doc), 'vr-buy-ok').click();
    assert.deepEqual(await p, { ok: true, id: 'noads', season: null, granted: false }, 'recorded even though the grant failed');
    assert.equal(shop.owns('noads'), true, 'kept in memory');
    assert.deepEqual(await shop.restore(), ['noads'], 'restore grants it again');
    assert.equal(calls, 2);
    shop.destroy();
  }
  assert.deepEqual(logged, ['[purchases] onGrant failed', '[purchases] onGrant failed'], 'the failed grant is logged');
  // corrupt store JSON → treated as empty
  const { shop } = shopSetup({ backend: fakeBackend({ [MOCK_STORE_KEY]: '{oops' }) });
  assert.equal(shop.owns('noads'), false);
  assert.deepEqual(await shop.restore(), []);
  shop.destroy();
  // no DOM at all → cannot confirm
  const headless = createPurchaseService({ backend: fakeBackend(), onGrant: () => {} });
  assert.deepEqual(await headless.purchase('noads'), { ok: false, id: 'noads', season: null, error: 'unavailable' });
  headless.destroy();
});

// ---------------------------------------------------------------------------------------------
// leaderboards

const entry = (score, at, extra = {}) => ({ score, time: 200, kills: 300, level: 20, extracted: false, characterId: 'nova', zoneIndex: 1, at, name: 'RUNNER-1234', ...extra });

test('leaderboard: local board in the profile – sorted, capped, best, idempotent, saved', async () => {
  const profile = defaultProfile(1000);
  let saves = 0;
  const board = createLeaderboard({ getProfile: () => profile, save: (p) => (saves += p === profile ? 1 : 0) });
  const day = '2026-11-03';
  assert.deepEqual(await board.top(day), []);
  assert.deepEqual(await board.submit(day, entry(5000, 10)), { rank: 1, best: 5000, kept: true });
  assert.deepEqual(await board.submit(day, entry(9000, 20)), { rank: 1, best: 9000, kept: true });
  assert.deepEqual(await board.submit(day, entry(5000, 30)), { rank: 3, best: 9000, kept: true }, 'a tie ranks after the earlier attempt');
  assert.deepEqual(await board.submit(day, entry(9000, 20)), { rank: 1, best: 9000, kept: true }, 'same entry again: not listed twice');
  const top = await board.top(day, 10);
  assert.deepEqual(top.map((e) => [e.score, e.at]), [[9000, 20], [5000, 10], [5000, 30]]);
  assert.equal(profile.daily.best[day], 9000);
  assert.equal(saves, 4);

  const size = CONFIG.daily.boardSize;
  for (let i = 0; i < size + 3; i++) await board.submit(day, entry(6000 + i, 100 + i));
  assert.equal(profile.daily.boards[day].length, size, 'capped at daily.boardSize');
  const low = await board.submit(day, entry(10, 999));
  assert.equal(low.kept, false);
  assert.equal(low.rank, size + 1);
  assert.equal((await board.top(day, 3)).length, 3);
  const sorted = (await board.top(day, 50)).slice();
  assert.deepEqual(sorted, sorted.slice().sort(compareEntries));

  // only the newest daily.historyDays day boards stay
  for (let d = 1; d <= CONFIG.daily.historyDays + 2; d++) await board.submit('2026-10-' + String(d).padStart(2, '0'), entry(100, d));
  const days = await board.days();
  assert.equal(days.length, CONFIG.daily.historyDays);
  assert.equal(days[0], day);
  assert.ok(!days.includes('2026-10-01'));
  assert.ok(!('2026-10-01' in profile.daily.best));

  // what the board writes survives normalisation (profile v2)
  const loaded = normalizeProfile(JSON.parse(JSON.stringify(profile)), { now: 2000 });
  assert.deepEqual(loaded.daily.boards[day], profile.daily.boards[day]);

  assert.equal((await board.submit('__proto__', entry(1, 1))).error, 'board');
  assert.equal((await createLeaderboard({ getProfile: () => null }).submit(day, entry(1, 1))).error, 'profile');
});

test('leaderboard: entries are sanitised', () => {
  const e = normalizeEntry({ score: 12.7, time: 312.456, kills: -3, level: '9', extracted: 'yes', characterId: 'bogus', zoneIndex: 7, at: NaN, name: '  Ab\u0007c  '.repeat(10) });
  assert.equal(e.score, 12);
  assert.equal(e.time, 312.46);
  assert.equal(e.kills, 0);
  assert.equal(e.level, 0);
  assert.equal(e.extracted, false);
  assert.equal(e.characterId, null);
  assert.equal(e.zoneIndex, 0);
  assert.equal(e.at, 0);
  assert.ok(e.name.length <= 16 && !e.name.includes('\u0007'));
  assert.deepEqual(Object.keys(normalizeEntry(null)).sort(), ['at', 'characterId', 'extracted', 'kills', 'level', 'name', 'score', 'time', 'zoneIndex']);
});

test('leaderboard: online adapter – documented requests, safe failures, inactive without endpoint', async () => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    if (url.endsWith('/entries')) return { ok: true, status: 200, json: async () => ({ rank: 17, best: 31250 }) };
    return { ok: true, status: 200, json: async () => ({ entries: [entry(31250, 5), { junk: true }, 'x'] }) };
  };
  const online = createOnlineLeaderboard({ endpoint: 'https://scores.example.test/api/', fetchImpl, playerId: 'p-1' });
  assert.equal(online.active, true);
  assert.deepEqual(await online.submit('2026-11-03', entry(31250, 5)), { rank: 17, best: 31250, kept: true });
  assert.equal(calls[0].url, 'https://scores.example.test/api/v1/boards/2026-11-03/entries');
  assert.equal(calls[0].init.method, 'POST');
  assert.equal(calls[0].init.credentials, 'omit');
  const body = JSON.parse(calls[0].init.body);
  assert.deepEqual(Object.keys(body), ['board', 'version', 'playerId', 'entry']);
  assert.equal(body.version, CONFIG.version);
  assert.equal(body.playerId, 'p-1');
  assert.equal(body.entry.score, 31250);
  const top = await online.top('2026-11-03', 5);
  assert.equal(calls[1].url, 'https://scores.example.test/api/v1/boards/2026-11-03/top?n=5');
  assert.equal(top.length, 2, 'non-objects dropped');
  assert.equal(top[0].score, 31250);
  assert.equal(top[1].score, 0, 'junk entries are sanitised');

  const failing = createOnlineLeaderboard({ endpoint: 'https://x.test', fetchImpl: async () => ({ ok: false, status: 503, json: async () => ({}) }) });
  assert.deepEqual(await failing.submit('2026-11-03', entry(1, 1)), { rank: null, best: null, kept: false, error: 'http' });
  assert.deepEqual(await failing.top('2026-11-03'), []);
  const offline = createOnlineLeaderboard({
    endpoint: 'https://x.test',
    fetchImpl: async () => {
      throw new TypeError('Failed to fetch');
    },
  });
  assert.equal((await offline.submit('2026-11-03', entry(1, 1))).error, 'network');
  const badJson = createOnlineLeaderboard({ endpoint: 'https://x.test', fetchImpl: async () => ({ ok: true, json: async () => JSON.parse('{') }) });
  assert.equal((await badJson.submit('2026-11-03', entry(1, 1))).error, 'format');
  const slow = createOnlineLeaderboard({ endpoint: 'https://x.test', timeoutMs: 20, fetchImpl: () => new Promise(() => {}) });
  assert.equal((await slow.submit('2026-11-03', entry(1, 1))).error, 'timeout');

  const inactive = createOnlineLeaderboard({ endpoint: '', fetchImpl });
  assert.equal(inactive.active, false);
  assert.deepEqual(await inactive.submit('2026-11-03', entry(1, 1)), { rank: null, best: null, kept: false, error: 'inactive' });
  assert.deepEqual(await inactive.top('2026-11-03'), []);
  assert.equal(calls.length, 2, 'inactive adapters never touch the network');
});

test('services: no Math.random; texts go in via textContent (only the static SVG ring of ads.js uses innerHTML)', async () => {
  const { readFileSync } = await import('node:fs');
  for (const f of ['ads.js', 'purchases.js', 'leaderboard.js']) {
    const src = readFileSync(new URL('../src/services/' + f, import.meta.url), 'utf8').replace(/\/\/.*$/gm, '');
    assert.ok(!src.includes('Math.random'), f);
    assert.ok(!src.includes('innerHTML =') || f === 'ads.js', f + ': text via textContent only');
  }
});

test('purchases (2.0 audit, decision 03.12.2026): the web demo sells no credit pack and no booster – app-only, no dialog, nothing granted', async () => {
  const { doc, backend, grants, shop } = shopSetup();
  for (const id of Object.keys(CONFIG.products).filter((k) => CONFIG.products[k].type === 'consumable' && CONFIG.products[k].retired !== true)) {
    assert.deepEqual(await shop.purchase(id), { ok: false, id, error: 'app-only' }, id);
    assert.equal(dialogOf(doc), undefined, id + ': no test dialog');
  }
  assert.equal(['credits25k', 'credits75k', 'credits200k', 'booster7'].filter((id) => CONFIG.products[id].type === 'consumable').length, 4, 'the packs and the booster are among them');
  assert.deepEqual(grants, []);
  assert.equal(backend.getItem(MOCK_STORE_KEY), null, 'nothing recorded');
  assert.equal(shop.owns('credits5k'), false);
  assert.deepEqual(await shop.restore(), [], 'nothing to restore');
  shop.destroy();
});

test('purchases (2.0 audit): a test purchase with gameplay value says it keeps the runs off the online board; demoBoosted marks such a profile', async () => {
  const { doc, clock, grants, shop } = shopSetup();
  const warns = (id) => {
    const pending = shop.purchase(id);
    const dlg = dialogOf(doc);
    assert.ok(dlg, id + ': dialog open');
    const has = dlg.textContent.includes('Danach zählen deine Runs nicht mehr für die Online-Rangliste.');
    byClass(dlg, 'vr-buy-cancel').click();
    clock.advance(500);
    return pending.then(() => has);
  };
  for (const id of ['starter', 'bundle', 'pass']) assert.equal(await warns(id), true, id + ' warns');
  assert.equal(await warns('noads'), false, 'noads (no gameplay value) does not');
  // (2.0.4: the exclusive skins are app-only – no test dialog at all, services 2.0.4 test)
  assert.deepEqual(grants, [], 'all cancelled');
  shop.destroy();

  // what the grants of meta/rewards.applyPurchase leave in a profile
  const after = (...ids) => {
    const p = defaultProfile(0);
    for (const id of ids) applyPurchase(p, id, 0, CONFIG.products[id].type === 'consumable' ? { tx: 'mock-' + id } : { season: 1, restored: false });
    return demoBoosted(p);
  };
  assert.equal(after(), false, 'a fresh profile');
  assert.equal(after('noads', 'skinghost', 'skinsolar'), false, 'Werbefrei and skins bring no gameplay value');
  for (const id of ['starter', 'bundle', 'pass', 'credits25k', 'credits5k', 'booster7']) assert.equal(after(id), true, id);
  assert.equal(demoBoosted({ purchases: { passSeasons: [1] } }), true, 'a 1.x demo pass');
  assert.equal(demoBoosted(null), false);
  // main.js keeps such a profile's runs off the global board (only the web build: in the app every purchase is real)
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  const queue = main.slice(main.indexOf('function queueOnline('), main.indexOf('function flushOnline('));
  assert.match(queue, /if \(demoBoosted\(\)\) return;/);
  const guard = main.slice(main.indexOf('function demoBoosted('), main.indexOf('function queueOnline('));
  assert.match(guard, /if \(NATIVE_APP\) return false;/);
  assert.match(guard, /P\.demoBoosted\(profile\)/);
});

test('ranking (2.0 review): RANGLISTE tells a web profile with test-purchase advantages why its runs never appear', async () => {
  const { installDom } = await import('./fake-dom.mjs');
  const dom = installDom();
  const line = 'Vorteile aus Testkäufen der Demo: Deine Runs zählen nicht für die Online-Rangliste.';
  try {
    const { createUI } = await import('../src/ui/ui.js');
    const shown = (model) => {
      const root = dom.document.createElement('div');
      dom.document.body.appendChild(root);
      const ui = createUI(root, { config: CONFIG });
      const noop = () => {};
      ui.showRanking(model, { onClose: noop, onCheckName: () => Promise.resolve({}), onRegister: () => Promise.resolve({}), onBoard: noop, onRefresh: noop });
      return root.textContent;
    };
    const list = { view: 'list', board: 'alltime', boards: [], entries: [], me: { name: 'NeoRunner', rank: null, best: null, gapUp: null, total: 0 } };
    assert.ok(shown({ ...list, demo: true }).includes(line), 'the list says why („Noch kein gewerteter Run“ alone did not)');
    assert.ok(!shown(list).includes(line), 'nothing for any other profile');
    assert.ok(shown({ view: 'register', suggestion: 'NeoRunner', demo: true }).includes(line), 'the registration says it before a name is chosen');
  } finally {
    dom.restore();
  }
  // main.js hands the screen the same verdict that keeps the runs off the board (false in the app)
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  const model = main.slice(main.indexOf('function rankingModel('), main.indexOf('function rankingHandlers('));
  assert.match(model, /const demo = demoBoosted\(\);/);
  assert.match(model, /lost: !!idn\.lost, demo \}/);
  assert.match(model, /view: 'list',\s+demo,/);
});

test('purchases (2.0.4): the exclusive skins are app-only in the web demo – no dialog; a retired pack is never listed or sold; a skin bought in the demo before stays restorable', async () => {
  const { doc, clock, backend, grants, shop } = shopSetup();
  for (const id of ['skinghost', 'skinsolar']) {
    const pending = shop.purchase(id);
    const dlg = dialogOf(doc);
    if (dlg) {
      // before 2.0.4 the free test dialog opened: closed here, so the failing test does not hang
      byClass(dlg, 'vr-buy-cancel').click();
      clock.advance(500);
    }
    assert.equal(dlg, undefined, id + ': no test dialog');
    assert.deepEqual(await pending, { ok: false, id, error: 'app-only' }, id);
  }
  const retired = Object.keys(CONFIG.products).filter((id) => CONFIG.products[id].retired === true);
  assert.deepEqual(retired, ['credits5k', 'credits15k', 'credits35k']);
  for (const id of retired) assert.deepEqual(await shop.purchase(id), { ok: false, id, error: 'unknown' }, id);
  const ids = (await shop.getProducts()).map((p) => p.id);
  assert.deepEqual(ids, Object.keys(CONFIG.products).filter((id) => !retired.includes(id)), 'listed: everything on sale (PREMIUM shows the app-only ones as such)');
  assert.deepEqual(grants, []);
  assert.equal(backend.getItem(MOCK_STORE_KEY), null, 'nothing recorded');
  shop.destroy();
  // Neon-Geist bought as a test purchase before 2.0.4 (0,99 €): it stays the player's
  const b = shopSetup({ backend: fakeBackend({ [MOCK_STORE_KEY]: JSON.stringify({ version: 1, owned: ['skinghost'], passSeasons: [] }) }) });
  assert.equal(b.shop.owns('skinghost'), true);
  assert.equal((await b.shop.getProducts()).find((p) => p.id === 'skinghost').owned, true);
  assert.deepEqual(await b.shop.restore(), ['skinghost']);
  assert.deepEqual(b.grants, [['skinghost', { season: null, restored: true }]]);
  b.shop.destroy();
});
