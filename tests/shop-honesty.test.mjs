// 2.0 release audit, package "Wirtschaft und Shop": every number the shop, the cards, the portal screen
// and the results notes show is what the game really does – the cooldown floor never swallows a bought or
// picked level, Kernboost shows the run's real damage multiplier, the level texts match their config,
// the portal names the mini-boss that really comes, the daily keeps 1.1.2's zones until its new from-day,
// one record unit reads singular, and main.js never sells what the shop would not (store price, booster cap).
// 2.0.1 review: a refused purchase names its reason on the screen it came from (shop line, pass sheet, offer
// card), the pass sheet without a store price says so, and the store is asked once at a time, a missing
// price at most every PRICE_RETRY_MS.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { CONFIG } from '../src/config.js';
import { t } from '../src/core/i18n.js';
import { DAY_MS, dayIndex, keyOfIndex } from '../src/core/time.js';
import * as sim from '../src/game/index.js';
import { miniTypeAt } from '../src/game/bosses.js';
import { recomputeStats } from '../src/game/stats.js';
import { passView } from '../src/meta/battlepass.js';
import { dailyInfo } from '../src/meta/daily.js';
import { nearMissNotes } from '../src/meta/nearmiss.js';
import { defaultProfile } from '../src/meta/profile.js';
import { computeMetaBonuses } from '../src/meta/shop.js';
import { nextThreat, productBlock, shopModel } from '../src/meta/views.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const near = (a, b) => Math.abs(a - b) < 1e-9;
const isObj = (v) => v !== null && typeof v === 'object';
const flush = () => new Promise((r) => setImmediate(r));

/** The whole text of the top-level `function name(` in main.js (up to its closing brace at a line start). */
function fnText(src, name) {
  const at = src.indexOf('\nfunction ' + name + '(');
  assert.ok(at >= 0, name + ' found');
  return src.slice(at, src.indexOf('\n}\n', at) + 2);
}

test('cooldown floor: every Kühlsystem and Übertakter level counts for every runner (nothing capped away)', () => {
  const kuehl = CONFIG.shop.upgrades.cooldown;
  const passive = CONFIG.passives.overclock;
  for (const ch of Object.keys(CONFIG.characters)) {
    const own = (CONFIG.characters[ch].mods && CONFIG.characters[ch].mods.pct && CONFIG.characters[ch].mods.pct.cooldown) || 0;
    for (let k = 0; k <= kuehl.maxLevel; k++) {
      const p = defaultProfile(0);
      p.upgrades.cooldown = k;
      const w = sim.createWorld({ seed: 'cd-floor', characterId: ch, meta: computeMetaBonuses(p) });
      let prev = Infinity;
      for (let u = 0; u <= passive.maxLevel; u++) {
        w.passives.overclock = u;
        recomputeStats(w);
        let pct = own + kuehl.mods.pct.cooldown * k;
        for (let i = 0; i < u; i++) pct += passive.levels[i].pct.cooldown;
        const promised = CONFIG.stats.base.cooldown * (1 + pct);
        assert.ok(near(w.stats.cooldown, Math.max(promised, CONFIG.stats.min.cooldown)), `${ch} K${k} Ü${u}`);
        assert.ok(promised >= CONFIG.stats.min.cooldown - 1e-9, `${ch} Kühlsystem ${k} + Übertakter ${u}: ${promised} under the floor`);
        assert.ok(w.stats.cooldown < prev, `${ch} K${k}: Übertakter ${u} lowers the cooldown`);
        prev = w.stats.cooldown;
      }
    }
  }
  // the best build reaches the floor exactly: KRAIT -15 %, Kühlsystem 5, Übertakter 5 = -70 %
  assert.ok(near(CONFIG.stats.min.cooldown, 0.3));
});

test('Kernboost: the shop row shows the run’s real damage multiplier now → after the next level', () => {
  const p = defaultProfile(0);
  for (const id in CONFIG.shop.upgrades) p.upgrades[id] = CONFIG.shop.upgrades[id].maxLevel;
  p.characters = Object.keys(CONFIG.characters);
  const fmt = (x) => '×' + x.toFixed(2).replace('.', ',');
  const O = CONFIG.shop.overclock;
  for (const ch of p.characters) {
    p.selected.character = ch;
    for (const level of [0, 1, 7, 12, O.maxLevel - 1, O.maxLevel]) {
      p.overclock = level;
      const run = sim.createWorld({ seed: 'oc', characterId: ch, meta: computeMetaBonuses(p) });
      const row = shopModel(p, null, 0).overclock;
      assert.equal(row.totalText, 'Schaden ' + fmt(run.stats.damage), `${ch} level ${level}`);
      if (level < O.maxLevel) {
        p.overclock = level + 1;
        const next = sim.createWorld({ seed: 'oc', characterId: ch, meta: computeMetaBonuses(p) });
        assert.equal(row.nextText, fmt(next.stats.damage), `${ch} level ${level} → ${level + 1}`);
      } else assert.equal(row.nextText, null);
    }
  }
  // one level is 0,02 on that multiplier – the text says so, and nothing calls the capped sink endless
  assert.deepEqual(O.mods, { pct: { damage: 0.02 } });
  assert.equal(O.desc, '+2 % Grundschaden je Stufe');
  assert.equal(O.maxLevel, 25);
  const shopUi = readFileSync(ROOT + 'src/ui/screens/shop.js', 'utf8');
  assert.match(shopUi, /t\('Stufe \{0\}\/\{1\}', fmtInt\(o\.level\), fmtInt\(o\.maxLevel\)\)/, 'the unlocked row says "Stufe n/25"');
  // 2.0.1 review: also the comments of its icon, its CSS and the debug keys, and the dev UI preview
  const files = ['src/config.js', 'src/meta/shop.js', 'src/ui/screens/shop.js', 'src/ui/data.js', 'README.md', 'src/ui/icons.js', 'css/ui.css', 'src/debug/debug.js', 'dev/ui-preview.js'];
  for (const f of files) {
    assert.ok(!/endless credit sink|sink is endless|endlose Credit-Senke|endless shop/i.test(readFileSync(ROOT + f, 'utf8')), f);
  }
  // the preview's mock card is the real one: its text, its cap and the multiplier now → next
  const preview = readFileSync(ROOT + 'dev/ui-preview.js', 'utf8');
  const mock = preview.slice(preview.indexOf('function shopModel4('), preview.indexOf('function shopHandlers4('));
  assert.match(mock, /desc: O\.desc/);
  assert.match(mock, /maxLevel: O\.maxLevel/);
  assert.doesNotMatch(mock, /maxLevel: 100|% Schaden/);
});

test('weapon level texts: "Abklingzeit -N %" is the real cut of that level (Blitzkette 5: 1,4 s → 1,0 s = -29 %)', () => {
  let checked = 0;
  for (const [id, w] of Object.entries(CONFIG.weapons)) {
    let cd = w.base.cd;
    for (const lv of w.levels) {
      const m = /^Abklingzeit -(\d+) %\.$/.exec(lv.desc || '');
      const add = lv.add && Number.isFinite(lv.add.cd) ? lv.add.cd : 0;
      if (m) {
        assert.equal(Number(m[1]), Math.round((-add / cd) * 100), `${id}: ${lv.desc} (${cd} s → ${cd + add} s)`);
        checked++;
      }
      cd += add;
    }
  }
  assert.ok(checked >= 5, `${checked} cooldown texts`);
});

test('portal: the next mini-boss is the one the game spawns – JÄGER and PHALANX take turns', () => {
  const B = CONFIG.bosses;
  for (let n = 0; n < 6; n++) {
    const t = nextThreat({ time: 200, nextMiniBossAt: 230, zoneIndex: 0, bossState: { miniCount: n } });
    assert.deepEqual([t.kind, t.id, t.name], ['mini', miniTypeAt(n), B[miniTypeAt(n)].name], 'mini-bosses spawned so far: ' + n);
  }
  // a real world at the 3:00 portal: the second mini-boss (4:00) is PHALANX
  const w = sim.createWorld({ seed: 'threat', zoneIndex: 0 });
  w.time = 180;
  w.nextMiniBossAt = 240;
  w.bossState.miniCount = 1;
  assert.deepEqual(nextThreat(w), { kind: 'mini', id: 'phalanx', name: B.phalanx.name, inSeconds: 60 });
  // without a boss state the schedule decides: 2:00 JÄGER, 4:00 PHALANX, 6:00 JÄGER
  assert.equal(nextThreat({ time: 70 }).id, miniTypeAt(0));
  assert.equal(nextThreat({ time: 200 }).id, miniTypeAt(1));
  assert.equal(nextThreat({ time: 330 }).id, miniTypeAt(2));
  const portal = readFileSync(ROOT + 'src/ui/screens/portal.js', 'utf8');
  assert.match(portal, /hasIcon\(th\.id\) \? th\.id : 'hunter'/, 'the threat line shows that boss’s icon');
});

test('special attacks: the SPEZIAL hint says the truth – the bosses of the first three zones, TEMPEST none', () => {
  const zones = CONFIG.abilities.order.map((id) => CONFIG.abilities[id].unlockZone).sort();
  assert.deepEqual(zones, [0, 1, 2]);
  assert.ok(CONFIG.zones.length > 3, 'a zone boss without a special attack');
  const shopUi = readFileSync(ROOT + 'src/ui/screens/shop.js', 'utf8');
  assert.ok(shopUi.includes("t('Die Bosse der ersten drei Zonen schalten je eine Spezialattacke frei"));
  assert.ok(!shopUi.includes('Jeder besiegte Zonen-Boss schaltet'));
});

test('daily: the 2.0 rotation keeps the 1.1.2 zone of every day until its from-day (15.12.2026, the release moved)', () => {
  const rot = CONFIG.daily.zoneRotations;
  const at = (key) => Date.parse(key + 'T12:00:00Z');
  const now = [];
  for (let d = dayIndex('2026-12-03'); d < dayIndex('2026-12-20'); d++) now.push(dailyInfo(at(keyOfIndex(d))).zoneIndex);
  CONFIG.daily.zoneRotations = []; // 1.1.2: the three-zone rotation only
  let old;
  try {
    old = [];
    for (let d = dayIndex('2026-12-03'); d < dayIndex('2026-12-20'); d++) old.push(dailyInfo(at(keyOfIndex(d))).zoneIndex);
  } finally {
    CONFIG.daily.zoneRotations = rot;
  }
  const from = dayIndex(rot[rot.length - 1].from) - dayIndex('2026-12-03');
  assert.equal(rot[rot.length - 1].from, '2026-12-15');
  assert.deepEqual(now.slice(0, from), old.slice(0, from), 'no daily changes its zone for a player who updates before');
  assert.notDeepEqual(now.slice(from), old.slice(from), 'ION-STURM joins from that day on');
  assert.equal(dailyInfo(at('2026-12-14') + DAY_MS / 2 - 1).zoneIndex, old[11], 'the last old day lasts until UTC midnight');
});

test('near-miss notes: one level, kill or point reads singular (German and English)', () => {
  const p = defaultProfile(0);
  p.best = { time: 10000, kills: 101, level: 30, combo: 1000 };
  const sum = (o) => ({ outcome: 'extracted', time: 100, kills: 1, level: 1, bestCombo: 1, daily: false, ...o });
  assert.equal(nearMissNotes(p, sum({ level: 29 }), { records: [] })[0].text, 'Nur 1 Level bis zu deinem Level-Rekord');
  assert.equal(nearMissNotes(p, sum({ kills: 100 }), { records: [] })[0].text, 'Nur 1 Gegner bis zu deinem Kill-Rekord');
  const daily = (score, best) => nearMissNotes(p, sum({ daily: true }), { records: [], daily: { score, best, prevBest: best, isBest: false } });
  assert.equal(daily(999, 1000)[0].text, 'Nur 1 Punkt bis zu deinem Tagesrekord');
  assert.equal(daily(990, 1000)[0].text, 'Nur 10 Punkte bis zu deinem Tagesrekord');
  const code = `
    import { nearMissNotes } from './src/meta/nearmiss.js';
    import { defaultProfile } from './src/meta/profile.js';
    const p = defaultProfile(0);
    p.best = { time: 10000, kills: 101, level: 30, combo: 1000 };
    const sum = (o) => ({ outcome: 'extracted', time: 100, kills: 1, level: 1, bestCombo: 1, daily: false, ...o });
    const out = [
      nearMissNotes(p, sum({ level: 29 }), { records: [] })[0].text,
      nearMissNotes(p, sum({ kills: 100 }), { records: [] })[0].text,
      nearMissNotes(p, sum({ daily: true }), { records: [], daily: { score: 999, best: 1000, prevBest: 1000, isBest: false } })[0].text,
      nearMissNotes(p, sum({ level: 28 }), { records: [] })[0].text,
    ];
    console.log(JSON.stringify(out));
  `;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', code], { cwd: ROOT, env: { ...process.env, VR_LANG: 'en' }, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout), [
    'Just 1 level from your level record',
    'Just 1 kill from your kill record',
    'Just 1 point from your daily record',
    'Just 2 levels from your level record',
  ]);
});

test('main.js: the purchase path refuses what the shop would not sell; offer card and pass sheet show the store price', () => {
  const main = readFileSync(ROOT + 'src/main.js', 'utf8');
  const body = (name) => {
    const i = main.indexOf('function ' + name + '(');
    assert.ok(i >= 0, name);
    return main.slice(i, main.indexOf('\n}\n', i));
  };
  const buy = body('purchaseProduct');
  const block = buy.indexOf("metaCall('views', 'productBlock', profile, pid, now(), storeProducts())");
  assert.ok(block > 0, 'purchaseProduct asks meta/views productBlock (booster cap, store price)');
  assert.ok(block < buy.indexOf('purchases.purchase('), '… before the store sheet opens');
  assert.match(buy.slice(block), /^[^]*?if \(isObj\(block\)\) \{[^]*?return Promise\.resolve\(\{ ok: false, id: pid, error: 'blocked' \}\);/, 'and stops there');
  assert.match(body('offerProduct'), /storePrice\('starter'\)/);
  assert.match(body('offerProduct'), /if \(!price\) return null;/, 'no offer at a guessed price');
  assert.match(body('passViewNow'), /price: storePrice\('pass'\)/);
  // the pass sheet: PREMIUM FREISCHALTEN only with the store's price – also when Play answers while it is open
  assert.match(body('passOpts'), /onBuyPremium: isObj\(view\) && view\.price \? \(\) => purchaseProduct\('pass', 'pass'\) : undefined/);
  assert.match(body('openPass'), /ui\.showPass\(view, passOpts\(view\)\)/);
  assert.match(body('updatePassScreen'), /ui\.call\('isOpen', 'pass'\) === true\) ui\.showPass\(view, passOpts\(view\)\)/, 'an open sheet takes the new handlers');
  assert.match(body('shopModelNow'), /storeProducts\(\)/);
  assert.match(body('menuModelNow'), /storeProducts\(\)/);
  assert.match(body('storeProducts'), /NATIVE_APP \? \[\] : undefined/, 'the app: nothing for sale before Play answered');
});

test('prices: a list without a price is asked for again where prices show; no screen falls back to a guessed price', async () => {
  const main = readFileSync(ROOT + 'src/main.js', 'utf8');
  const body = (name) => {
    const i = main.indexOf('function ' + name + '(');
    assert.ok(i >= 0, name);
    return main.slice(i, main.indexOf('\n}\n', i));
  };
  // a product without the store's price has no buy button – so menu, shop and pass sheet ask Play again
  // (offline at the start), and its answer refreshes them
  assert.match(body('refreshMissingPrices'), /list\.length === 0 \|\| list\.some\(/);
  assert.match(body('refreshMissingPrices'), /if \(refreshProducts\(\)\) priceRetryAt = at;\s*$/);
  for (const name of ['openMenu', 'openShop', 'openPass']) assert.match(body(name), /refreshMissingPrices\(\)/, name);
  assert.match(body('refreshProducts'), /productsCache = list;\s*refreshMenus\(\);/);
  // the pass sheet's normalizer keeps the view's price, '' too – the config's euro only for a view without one
  const { normPass } = await import('../src/ui/models.js');
  const L = { passPrice: () => CONFIG.products.pass.price };
  assert.equal(normPass({ price: '' }, L).price, '', 'the store has no price: none shown');
  assert.equal(normPass({ price: 'US$4.99' }, L).price, 'US$4.99');
  assert.equal(normPass({}, L).price, CONFIG.products.pass.price, 'a view without a price (UI preview)');
  // the SKINS tab: a real-money skin sells at its PREMIUM entry's store price, never while that is blocked,
  // and its list signature holds the price, so the row gets its button when Play answers late
  const shopUi = readFileSync(ROOT + 'src/ui/screens/shop.js', 'utf8');
  assert.match(shopUi, /return p && !p\.owned && !p\.blocked \? p\.price : '';/);
  assert.match(shopUi, /:\$\{k\.product \? skinProductPrice\(d, k\.product\) : ''\}\|`;/);
  // merged with the purchases package: the blocked-aware store price and the row's busy state (2.0.4: and
  // the web demo's app-only note)
  assert.match(shopUi, /skinRow\(s, runnerColor\(\), s\.product \? skinProductPrice\(data, s\.product\) : '', !!s\.product && busyProducts\.has\(s\.product\), !!s\.product && appOnly\.includes\(s\.product\)\)/);
});

test('prices: one store request at a time; a list without a price is asked for again at most every PRICE_RETRY_MS', async () => {
  const main = readFileSync(ROOT + 'src/main.js', 'utf8');
  const retry = /^const PRICE_RETRY_MS = (\d+);/m.exec(main);
  assert.ok(retry, 'main.js: PRICE_RETRY_MS');
  const ms = Number(retry[1]);
  assert.ok(ms >= 5000 && ms <= 30000, 'a few seconds: ' + ms);
  // main.js's own state and refreshProducts / storeProducts / refreshMissingPrices on a scripted store
  const decl = (name) => {
    const m = new RegExp(`^(?:let|const) ${name} = [^;\\n]*;`, 'm').exec(main);
    assert.ok(m, 'main.js: ' + name);
    return m[0];
  };
  const asks = [];
  const errors = [];
  let clock = 1000;
  let menus = 0;
  const store = { getProducts: (arg) => new Promise((resolve, reject) => asks.push({ arg, resolve, reject })) };
  const code =
    ['productsCache', 'productsAsk', 'PRICE_RETRY_MS', 'priceRetryAt'].map(decl).join('\n') +
    '\n' +
    ['refreshProducts', 'storeProducts', 'refreshMissingPrices'].map((name) => fnText(main, name)).join('\n') +
    '\nreturn { refreshProducts, refreshMissingPrices, cache: () => productsCache };';
  const names = ['purchases', 'currentSeason', 'reportError', 'refreshMenus', 'isObj', 'NATIVE_APP', 'performance'];
  const app = new Function(...names, code)(store, () => 3, (err) => errors.push(err), () => menus++, isObj, true, { now: () => clock });
  // the app start: initServices asks, the menu opens and a restored purchase is granted before Play answered
  app.refreshProducts();
  app.refreshMissingPrices();
  app.refreshProducts();
  assert.equal(asks.length, 1, 'one request in flight – the others wait for its answer');
  assert.deepEqual(asks[0].arg, { season: 3 });
  // Play answers without one product (not set up in the Play Console)
  const list = Object.keys(CONFIG.products).map((id) => ({ id, price: id === 'skinghost' ? '' : '1 €' }));
  asks[0].resolve(list);
  await flush();
  assert.equal(app.cache(), list);
  assert.equal(menus, 1, 'the answer refreshes the screens');
  // 2.0.1 review: the menu's ask while the start's request was in flight sent nothing – it starts no
  // window, so the next visit after the answer without a price asks at once
  app.refreshMissingPrices();
  assert.equal(asks.length, 2, 'an ask while a request was in flight does not delay the next real one');
  asks[1].resolve(list);
  await flush();
  assert.equal(menus, 2);
  // menu, shop and pass sheet opened one after another: the missing price is asked for at most every ms
  clock += ms / 2;
  app.refreshMissingPrices();
  assert.equal(asks.length, 2, 'not again within PRICE_RETRY_MS');
  clock += ms / 2;
  app.refreshMissingPrices();
  assert.equal(asks.length, 3, 'again after PRICE_RETRY_MS');
  app.refreshMissingPrices();
  assert.equal(asks.length, 3);
  // offline: the request fails – the next one may start (a grant is never held back by the retry limit)
  asks[2].reject(new Error('offline'));
  await flush();
  assert.equal(errors.length, 1);
  app.refreshProducts();
  assert.equal(asks.length, 4);
  asks[3].resolve(list.map((p) => ({ ...p, price: '1 €' })));
  await flush();
  assert.equal(menus, 3);
  clock += 10 * ms;
  app.refreshMissingPrices();
  assert.equal(asks.length, 4, 'every price there: nothing to ask');
  // the web demo before its mock store answered: the views show the CONFIG prices, nothing to ask either
  const web = new Function(...names, code)(store, () => 3, (err) => errors.push(err), () => menus++, isObj, false, { now: () => clock });
  web.refreshMissingPrices();
  assert.equal(asks.length, 4);
});

test('purchase refused (booster cap, no store price): the screen it came from says why – never „Kauf abgebrochen“', async () => {
  const main = readFileSync(ROOT + 'src/main.js', 'utf8');
  const NOW = Date.UTC(2026, 11, 3, 12);
  const capped = defaultProfile(0);
  capped.boostUntil = NOW + CONFIG.boost.maxDays * DAY_MS; // another 7 days would not fit under the cap
  const all = Object.keys(CONFIG.products).map((id) => ({ id, price: '1 €' }));
  const without = (id) => all.filter((p) => p.id !== id);
  /** main.js purchaseProduct with recorded effects; the Play sheet must never open for a blocked product. */
  function buy(id, source, { profile = defaultProfile(0), products = all, popup = null } = {}) {
    const calls = [];
    const deps = {
      t,
      ui: { toast: (text, kind, o) => calls.push(['toast', text, kind, o && o.icon]) },
      purchases: { purchase: () => assert.fail('the Play sheet opened') },
      purchaseBusy: false,
      overlayDepth: 0,
      metaCall: (mod, fn, ...args) => (mod === 'views' && fn === 'productBlock' ? productBlock(...args) : assert.fail(mod + '.' + fn)),
      profile,
      now: () => NOW,
      storeProducts: () => products,
      isObj,
      refreshProducts: () => calls.push(['refreshProducts']),
      refreshMenus: () => calls.push(['refreshMenus']),
      popup,
      closePopup: () => calls.push(['closePopup']),
    };
    const fn = new Function(...Object.keys(deps), fnText(main, 'purchaseProduct') + '\nreturn purchaseProduct;')(...Object.values(deps));
    return { res: fn(id, source), calls };
  }
  // the shop: its own short line (main.js toasts wait while it is open); its row shows the full text
  const boost = productBlock(capped, 'booster7', NOW, all);
  assert.equal(boost.reason, 'boost');
  assert.match(boost.short, /^Wieder kaufbar ab \d\d\.\d\d\.$/);
  assert.ok(boost.text.endsWith(boost.short.slice('Wieder kaufbar ab '.length)), 'the same day as the row: ' + boost.text);
  let b = buy('booster7', 'shop', { profile: capped });
  assert.deepEqual(await b.res, { ok: false, id: 'booster7', error: 'blocked', note: { text: boost.short, kind: 'info', icon: 'clock' } });
  assert.deepEqual(b.calls, [['refreshMenus']], 'the stale row shows the block now – no toast after the shop, no store request');
  b = buy('pass', 'shop', { products: without('pass') });
  assert.deepEqual(await b.res, { ok: false, id: 'pass', error: 'blocked', note: { text: 'Gerade nicht verfügbar', kind: 'info', icon: 'info' } });
  assert.deepEqual(b.calls, [['refreshProducts'], ['refreshMenus']], 'no store price: asked again');
  // the pass sheet: its status line says it (main.js refreshes it without the buy button) – no toast behind it
  b = buy('pass', 'pass', { products: without('pass'), popup: 'pass' });
  assert.deepEqual(await b.res, { ok: false, id: 'pass', error: 'blocked' });
  assert.deepEqual(b.calls, [['refreshProducts'], ['refreshMenus']]);
  // the offer card has no line for it: it closes, and the toast says why right away
  b = buy('starter', 'offer', { products: without('starter'), popup: 'offer' });
  assert.deepEqual(await b.res, { ok: false, id: 'starter', error: 'blocked' });
  assert.deepEqual(b.calls, [['refreshProducts'], ['closePopup'], ['toast', 'Gerade nicht verfügbar', 'info', 'info']]);
  // anywhere else (debug): the full text as a toast
  b = buy('booster7', 'debug', { profile: capped });
  assert.deepEqual(await b.res, { ok: false, id: 'booster7', error: 'blocked' });
  assert.deepEqual(b.calls, [['refreshMenus'], ['toast', boost.text, 'info', 'clock']]);
});

test('pass sheet without the store’s price: „Gerade nicht verfügbar“ where PREMIUM FREISCHALTEN was; the shop names a refused purchase', async () => {
  const { fakeEvent, installDom } = await import('./fake-dom.mjs');
  const dom = installDom();
  try {
    const { createUI } = await import('../src/ui/ui.js');
    const app = document.createElement('div');
    app.id = 'app';
    document.body.appendChild(app);
    const root = document.createElement('div');
    root.id = 'ui';
    app.appendChild(root);
    const ui = createUI(root, { config: CONFIG });
    const NOW = Date.UTC(2026, 11, 3, 12);
    // no countdown chip: the fake DOM cannot replace it (outerHTML) – the status line is what counts here
    const view = { ...passView(defaultProfile(NOW), NOW), price: '', endsInMs: null };
    const status = () => document.querySelector('.vr-pass .vr-ps-status');
    const button = () => document.querySelector('.vr-pass [data-act="premium"]');
    // booleans in the asserts: a failing one must never carry the fake DOM in its message
    const hasButton = () => button() !== null;
    const opts = (o = {}) => ({ onClaim() {}, onClose() {}, ...o });
    // main.js passOpts: no onBuyPremium without the store's price (Play did not return the pass)
    ui.showPass(view, opts());
    assert.equal(hasButton(), false, 'nothing to tap');
    assert.match(status().textContent, /PREMIUM\s*Gerade nicht verfügbar/, 'the reason, in the words of the PREMIUM row');
    assert.equal(status().querySelector('.vr-ps-prem.is-off') !== null, true, 'a quiet line (css), not PREMIUM AKTIV');
    // Play answers while the sheet is open: main.js shows it again with the price and the handler
    ui.showPass({ ...view, price: '4,99 €' }, opts({ onBuyPremium: () => new Promise(() => {}) }));
    assert.equal(hasButton(), true, 'the buy button comes with the price');
    assert.match(button().textContent, /PREMIUM FREISCHALTEN[^]*4,99 €/);
    assert.doesNotMatch(status().textContent, /Gerade nicht verfügbar/);
    // the handler decides, not the price alone: the same view without one cannot be bought here
    ui.showPass({ ...view, price: '4,99 €' }, opts());
    assert.equal(hasButton(), false, 'an open sheet drops the button with its handler');
    assert.match(status().textContent, /Gerade nicht verfügbar/);
    ui.hidePass();
    // premium: PREMIUM AKTIV, never the reason
    ui.showPass({ ...view, premium: true }, opts());
    assert.match(status().textContent, /PREMIUM AKTIV/);
    assert.doesNotMatch(status().textContent, /Gerade nicht verfügbar/);
    ui.hidePass();
    // the shop: a refused purchase (main.js: error 'blocked' with its note) is named in the shop's own line
    const list = Object.keys(CONFIG.products).map((id) => ({ id, price: '1 €' }));
    const note = { text: 'Wieder kaufbar ab 11.12.', kind: 'info', icon: 'clock' };
    const onBuyProduct = (id) => Promise.resolve({ ok: false, id, error: 'blocked', note });
    ui.showShop(shopModel(defaultProfile(NOW), list, NOW), { tab: 'premium', armMs: 0, onBuyProduct, onClose() {} });
    document.querySelector('.vr-shop .vr-money[data-product="booster7"]').dispatchEvent(fakeEvent('click', { detail: 1 }));
    await flush();
    assert.equal(document.querySelector('.vr-shop .vr-snack span').textContent, note.text);
  } finally {
    dom.restore();
  }
});
