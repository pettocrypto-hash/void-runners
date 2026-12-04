// PurchaseService of the Android app: Google Play Billing through @capgo/native-purchases. Same interface
// as the mock in src/services/purchases.js; main.js loads this module instead of the mock inside the
// native app (src/native/native.js). Play Console products („In-App-Produkte“, the ids of
// CONFIG.products): noads, starter, bundle and the real-money skins (bought once – acknowledged), pass
// (one per pass season: acknowledged while its season runs, so a reinstall or a new phone gets it back;
// consumed once that season is over, so the next season can buy it again – the season lives in the
// profile and in this adapter's record), the 2.0 credit packs and the booster (consumed after their
// grant, bought any number of times; the grant carries the purchase token as info.tx, the profile
// credits each token once).
//
//   createPurchaseService({ onGrant(id, { season?, restored, tx? }) → changed? (null: refused), getSeason?() → n })
//     → { getProducts({ season }?), purchase(id, { season }?), restore(), owns(id, season?), isOpen(),
//         back(), destroy() }
//
// - One call at a time (2.0 audit): the plugin keeps ONE BillingClient and closes it when any call
//   starts and when it ends – Play Billing's endConnection drops the callbacks of a call still in flight,
//   which then never settles (a lost price list, a lost recovery, at worst the result of the open Play
//   sheet). So every NativePurchases call runs in one queue (exclusive): a job starts once the job
//   before it has settled, and a job's own calls run one after another. A call without an answer after
//   CALL_MS (a callback lost anyway) counts as failed, so the queue never stalls behind it; only the
//   Play sheet (purchaseProduct) has no limit – the player takes as long as they need. A getProducts
//   asked for while one is queued or under way shares its answer (2.0 review: every grant refreshes the
//   prices, and a purchase waited behind one billing connection per restored product).
//   restorePurchases() is never called: while the plugin's autoFinishTransactions is on (its default;
//   capacitor.config.json sets it off) it acknowledges every open purchase, consumables included, and an
//   acknowledged pack can then only be consumed by an adapter that knows to – getPurchases() is all a
//   restore needs on Android.
// - 2.0.4: a retired product (CONFIG.products retired – the 2.0 credit packs) is never asked from Play,
//   listed or sold again ('unknown'), but a purchase of it Play still holds is granted and consumed like
//   any other (sync / recover / restore) – Play would refund it after 3 days unsettled.
// - getProducts → CONFIG.products on sale with the store's localized prices (priceString) and ownership; a
//   product the store does not know yet (not created in the Play Console, offline) has no price: the app
//   shows „Gerade nicht verfügbar“ instead of a buy button and main.js refuses its purchase before the
//   Play sheet opens (meta/views productBlock; main.js asks again: refreshMissingPrices) – never a
//   guessed price, not on screen and not at checkout.
// - purchase(id, { season }) → the Play sheet. On success onGrant(id, { season, restored: false }) and
//   only then settle it (below): a grant that never ran (app killed) is repeated by recover(), and Play
//   refunds what stays unacknowledged for 3 days. The pass first syncs Play's list: a pass of an ended
//   season still on Play is consumed (Play would refuse the new one as already owned), one of this
//   season the profile lacks is granted instead of sold a second time. So do noads, starter and the
//   bundle (2.0 review: one grants what the others grant, and Play sells them as separate products –
//   after a failed start-up sync it charged again for what the profile only lacked): 'owned' when Play
//   holds one of the others, and without Play's list nothing of them is sold ('unavailable').
//   The plugin hands the open sheet the first purchase of ANY purchase update (onPurchasesUpdated:
//   a pending payment of another product that went through meanwhile, a promo code): one of another
//   product is never granted or settled as this one – 'pending', and recover() takes each under its
//   own id (this sheet's own purchase too, once Play lists it).
//   Errors, by the plugin's err.code: 'cancelled' (USER_CANCELED), 'owned' (ITEM_ALREADY_OWNED, or this
//   adapter's record owns it: the restore path then grants what Play still holds and finishes a stuck
//   pack or an ended season's pass; retry: true when the product can be bought right now – an older
//   purchase was only finished, nothing of it granted now), 'pending' (the payment is not confirmed yet
//   – recover() grants it once it completes; also when Play's list still holds a pending payment of it,
//   so Play refuses a second one), 'unavailable' (no connection to Google Play, billing unavailable, the
//   product not set up, or the restore path could not ask Play – main.js says so), 'busy', 'unknown'.
// - Settling, only after the grant ran: a pack / the booster is consumed whatever isAcknowledged says
//   (only a consume lets Play sell it again), a one-time product acknowledged once, the pass
//   acknowledged while its season runs and consumed once that season is over. A grant main.js refused
//   (onGrant → null: no profile, a pack token the profile cannot take) is never settled – the next sync
//   tries again, and Play refunds what stays unsettled for 3 days (2.0 review: such a pack was consumed
//   without its credits).
// - recover(), at creation and whenever the app comes back to the foreground: Play's purchase list →
//   every PURCHASED purchase not settled yet (a pending payment that completed, a grant the app died in,
//   a pack whose consume failed) is granted (restored: false – this device completes it now), then
//   settled; settled ones this adapter's record does not know yet (a new phone, cleared data, a quiet
//   restore that failed offline) are granted as restored – so a failed first sync is simply retried.
//   A pass counts for the season this device credited it for (its token in the record – the profile
//   may be ahead of the clock), else for the pass season of its purchaseDate (Play's clock). Known
//   limit (ARCHITECTURE §16): a pending pass payment that completes only after its season ended counts
//   for the running season once the profile is in it (meta/battlepass.grantPremium), but it is Play's
//   purchase of the ended one – consumed, so a reinstall or a rolled-back save cannot bring that
//   season's pass back (Play's purchase carries nothing but its purchaseDate).
// - restore() → the same sync, granting everything Play still lists; resolves the restored ids (one-time
//   products, the pass of the running season, a pack credited only now). It REJECTS when Play could not
//   be asked (offline, billing unavailable, the query failed): a failed query is never "no purchases".
// - owns(id, season?) reads this adapter's record ('voidrunners.playstore': owned ids, pass seasons and
//   the season of each pass token, like the mock's store record) – main.js compares it with the profile
//   at start (storeOwnsMore).
// - No server-side receipt check: grants stay in the local profile like everything else offline.
// - Refunds are never revoked (decision 03.12.2026, ARCHITECTURE §16): a refunded purchase just
//   disappears from Play's list, and nothing here takes away what a profile has – a store query that
//   wrongly comes back empty must never cost a paying player anything.

import { CONFIG } from '../config.js';
import { seasonInfo } from '../meta/battlepass.js';
import { clearTimer, setTimer } from '../core/timers.js';
import { loadPlugins } from './native.js';

export const PLAY_STORE_KEY = 'voidrunners.playstore';

const PURCHASED = '1'; // Purchase.PurchaseState.PURCHASED as the plugin reports it
const PENDING = '2'; // Purchase.PurchaseState.PENDING: the payment is not confirmed yet
const CALL_MS = 30000; // one plugin call at most: the billing setup alone may take 11 s (2 tries of 5 s + 1 s)
const PASS_TOKENS_MAX = 20; // pass purchases whose season the record keeps (one per season)

const isObj = (v) => v !== null && typeof v === 'object';

function warn(what, err) {
  console.warn('[VOID RUNNERS] Play Billing ' + what + ':', err && err.message ? err.message : err);
}

function readRecord() {
  try {
    const r = JSON.parse(globalThis.localStorage.getItem(PLAY_STORE_KEY) || 'null');
    const tokens = isObj(r) && Array.isArray(r.passTokens) ? r.passTokens.filter((e) => Array.isArray(e) && typeof e[0] === 'string' && e[0] !== '' && Number.isInteger(e[1]) && e[1] > 0) : [];
    return {
      owned: isObj(r) && Array.isArray(r.owned) ? r.owned.filter((x) => typeof x === 'string') : [],
      passSeasons: isObj(r) && Array.isArray(r.passSeasons) ? r.passSeasons.filter((n) => Number.isFinite(n) && n > 0) : [],
      passTokens: tokens.slice(-PASS_TOKENS_MAX),
    };
  } catch {
    return { owned: [], passSeasons: [], passTokens: [] };
  }
}

/**
 * A rejection of the plugin as a purchase error. Capacitor rejects with { message, code }; the plugin
 * puts Play's BillingResponseCode name into code (USER_CANCELED, ITEM_ALREADY_OWNED, NETWORK_ERROR,
 * SERVICE_UNAVAILABLE, BILLING_UNAVAILABLE …), swaps the two for a failed billing setup (message
 * 'BILLING_SETUP_FAILED') and rejects a pending payment with 'Purchase is pending' and no code.
 * Anything that is neither a cancellation, an owned item nor a pending payment means Play could not
 * sell it now – no connection, billing unavailable, the product not set up ('Product not found').
 */
function purchaseError(err) {
  const code = String((isObj(err) && err.code) || '');
  const msg = String((isObj(err) && err.message) || err || '');
  const tag = code + ' ' + msg;
  if (/\bUSER_CANCELED\b/.test(tag)) return 'cancelled';
  if (/\bITEM_ALREADY_OWNED\b/.test(tag)) return 'owned';
  if (/\bpending\b/i.test(msg)) return 'pending';
  return 'unavailable';
}

export function createPurchaseService(opts) {
  const o = isObj(opts) ? opts : {};
  const onGrant = typeof o.onGrant === 'function' ? o.onGrant : () => {};
  const getSeason = typeof o.getSeason === 'function' ? o.getSeason : () => 1;
  const callMs = Number.isFinite(o.callMs) && o.callMs > 0 ? o.callMs : CALL_MS; // tests: a shorter limit
  const defs = isObj(CONFIG.products) ? CONFIG.products : {};
  const ids = Object.keys(defs);
  // 2.0.4: what is sold – a retired product (the 2.0 credit packs) is never asked from Play, listed or
  // bought again; `ids` stays the list of everything Play may still hold (sync grants and settles those)
  const sellable = ids.filter((id) => isObj(defs[id]) && defs[id].retired !== true);
  const record = readRecord();
  let busy = false;
  let destroyed = false;
  let store = {}; // id → Product of the last getProducts
  let recovering = null;
  let pricing = null; // the getProducts job queued or under way: later callers share its answer
  let queue = Promise.resolve(); // the job in flight (see exclusive)

  const P = () => loadPlugins();
  const type = (p) => (p && p.PURCHASE_TYPE ? p.PURCHASE_TYPE.INAPP : 'inapp');
  const isPass = (id) => isObj(defs[id]) && defs[id].type === 'season';
  const isPack = (id) => isObj(defs[id]) && defs[id].type === 'consumable'; // 2.0 credit packs, the booster
  const tokenOf = (t) => (isObj(t) && typeof t.purchaseToken === 'string' ? t.purchaseToken : '');
  const grantsOf = (id) => (isObj(defs[id]) && isObj(defs[id].grants) ? defs[id].grants : {});
  // the other products that grant some of what `id` grants: the bundle is noads + starter
  const sharedWith = (id) => ids.filter((x) => x !== id && (grantsOf(id)[x] === true || grantsOf(x)[id] === true));

  /**
   * Runs job() once every job queued before it has settled. A job never waits for another queued job
   * (that would wait for itself): its own plugin calls simply run one after another inside it.
   */
  function exclusive(job) {
    const run = queue.then(job);
    queue = run.then(
      () => {},
      () => {},
    );
    return run;
  }

  /** NativePurchases[name](arg) as a promise (a synchronous throw rejects) that settles within callMs. */
  function call(p, name, arg) {
    let r;
    try {
      r = p.NativePurchases[name](arg);
    } catch (err) {
      r = Promise.reject(err);
    }
    let timer = 0;
    const limit = new Promise((resolve, reject) => {
      timer = setTimer(() => reject(new Error(name + ': no answer from Google Play')), callMs);
    });
    return Promise.race([Promise.resolve(r), limit]).finally(() => clearTimer(timer));
  }

  function save() {
    try {
      globalThis.localStorage.setItem(PLAY_STORE_KEY, JSON.stringify(record));
    } catch {
      // storage blocked: Play's purchase list stays the source of truth
    }
  }

  function season(n) {
    const s = Number(n);
    if (Number.isFinite(s) && s > 0) return Math.floor(s);
    let cur = 1;
    try {
      cur = Number(getSeason()) || 1;
    } catch {
      cur = 1;
    }
    return Math.max(1, Math.floor(cur));
  }

  /** The season this device credited the pass with this token for (0: not one of its own purchases). */
  function tokenSeason(token) {
    const e = token ? record.passTokens.find((x) => x[0] === token) : null;
    return e ? e[1] : 0;
  }

  /**
   * The pass season of Play purchase `t`: the one this device credited it for, else the pass season of
   * its purchaseDate (Play's clock – a new phone, cleared data), the running one without a date.
   */
  function passSeason(t) {
    const known = tokenSeason(tokenOf(t));
    if (known > 0) return known;
    const ms = Date.parse(isObj(t) && typeof t.purchaseDate === 'string' ? t.purchaseDate : '');
    return Number.isFinite(ms) && ms > 0 ? seasonInfo(ms).season : season();
  }

  /** Records a grant: a one-time id, a pass season (with the season of its token) – never a pack. */
  function note(id, s, token) {
    if (isPack(id)) return; // a credit pack is never owned
    if (isPass(id)) {
      if (!record.passSeasons.includes(s)) record.passSeasons.push(s);
      if (token && !tokenSeason(token)) {
        record.passTokens.push([token, s]);
        if (record.passTokens.length > PASS_TOKENS_MAX) record.passTokens.splice(0, record.passTokens.length - PASS_TOKENS_MAX);
      }
    } else if (!record.owned.includes(id)) record.owned.push(id);
    save();
  }

  /**
   * onGrant(id, info) → { changed } (main.js: the profile changed), null when it threw or refused the
   * grant (null: no profile, a pack token the profile cannot take) – never settled then (above).
   */
  function grant(id, info) {
    let r;
    try {
      r = onGrant(id, info);
    } catch (err) {
      console.error('[purchases] onGrant failed', err);
      return null;
    }
    if (r === null) {
      // the token's length in the log: a license tester's run shows what Play hands out
      warn('grant refused ' + id, 'token length ' + (isObj(info) && typeof info.tx === 'string' ? info.tx.length : 0));
      return null;
    }
    return { changed: r === true };
  }

  /**
   * Settles purchase `t` on Play – only after its grant ran: a pack is consumed (also when something
   * acknowledged it already), the pass acknowledged while its season `s` runs and consumed once it is
   * over, a one-time product acknowledged once. A failure only warns: the next recovery tries again.
   */
  function settle(p, id, t, s) {
    const token = tokenOf(t);
    if (!token) return Promise.resolve();
    const consume = isPack(id) || (isPass(id) && s < season());
    if (!consume && t.isAcknowledged === true) return Promise.resolve();
    return call(p, consume ? 'consumePurchase' : 'acknowledgePurchase', { purchaseToken: token }).catch((err) => warn((consume ? 'consume ' : 'acknowledge ') + id, err));
  }

  /** The grant's info: the pass with its season, a credit pack with its purchase token. */
  function infoFor(id, s, t) {
    if (isPass(id)) return { season: s, restored: false };
    if (isPack(id)) return { restored: false, tx: isObj(t) ? String(t.purchaseToken || t.orderId || '') : '' };
    return { restored: false };
  }

  /** Play's purchases (not consumed; PENDING ones too) – rejects when Play could not be asked. */
  function listPurchases(p) {
    return call(p, 'getPurchases', { productType: type(p) }).then((r) => (isObj(r) && Array.isArray(r.purchases) ? r.purchases : []));
  }

  /**
   * Play's purchase list → the profile, inside a queued job. Every PURCHASED purchase not settled yet
   * is granted (restored: false), then settled: a pack by its token, the pass for its season (above).
   * Settled one-time products and passes are granted as restored when `all` (restore, the restore path
   * of a purchase) or when the record does not know them yet. A grant that fails is never settled (the
   * next sync tries again). → the restored ids: one-time products, the pass of the running season, a
   * pack the profile credited only now.
   */
  async function sync(p, list, all) {
    const out = [];
    const cur = season();
    for (const t of list) {
      const id = isObj(t) ? t.productIdentifier : '';
      if (!ids.includes(id) || String(t.purchaseState) !== PURCHASED) continue; // a pending payment: once it completes
      const pack = isPack(id);
      const pass = isPass(id);
      const s = pass ? passSeason(t) : 0;
      const open = t.isAcknowledged !== true; // completed now: a pending payment, a grant the app died in
      const ended = pass && s < cur; // its season is over: consumed, so the next season's pass can be bought
      const known = pass ? record.passSeasons.includes(s) : record.owned.includes(id);
      if (pack || open || all || !known) {
        const info = pack ? infoFor(id, 0, t) : pass ? { season: s, restored: !open } : { restored: !open };
        const g = grant(id, info);
        if (!g) continue;
        note(id, s, tokenOf(t));
        if ((pack ? g.changed : !ended) && !out.includes(id)) out.push(id);
      }
      if (pack || open || ended) await settle(p, id, t, s);
    }
    return out;
  }

  /** Purchases Play holds that are not settled (or not known here) yet: granted now, then settled. */
  function recover() {
    if (destroyed) return Promise.resolve([]);
    if (!recovering) {
      recovering = exclusive(() => P().then((p) => listPurchases(p).then((list) => sync(p, list, false))))
        .catch((err) => {
          warn('recover', err);
          return [];
        })
        .finally(() => {
          recovering = null;
        });
    }
    return recovering;
  }

  function onVisibility() {
    if (document.visibilityState === 'visible' && !busy) recover();
  }
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisibility);
  recover();

  function owns(id, s) {
    if (isPack(id)) return false;
    if (isPass(id)) return record.passSeasons.includes(season(s));
    return record.owned.includes(id);
  }

  return {
    getProducts(arg) {
      const s = season(isObj(arg) ? arg.season : undefined);
      if (!pricing) {
        const job = exclusive(() => P().then((p) => call(p, 'getProducts', { productIdentifiers: sellable, productType: type(p) }))).then(
          (r) => {
            store = {};
            for (const prod of isObj(r) && Array.isArray(r.products) ? r.products : []) {
              if (isObj(prod) && typeof prod.identifier === 'string') store[prod.identifier] = prod;
            }
          },
          (err) => warn('products', err),
        );
        pricing = job;
        job.then(() => {
          if (pricing === job) pricing = null;
        });
      }
      // ownership as of the answer: a grant while the query ran counts
      return pricing.then(() =>
        sellable.map((id) => {
          const def = defs[id];
          const prod = store[id];
          return {
            id,
            name: def.name,
            desc: def.desc,
            price: prod && typeof prod.priceString === 'string' ? prod.priceString : '',
            type: def.type || 'nonconsumable',
            owned: owns(id, s),
            grants: def.grants || null,
          };
        }),
      );
    },

    purchase(id, arg) {
      if (!sellable.includes(id)) return Promise.resolve({ ok: false, id, error: 'unknown' }); // 2.0.4: retired too
      if (busy) return Promise.resolve({ ok: false, id, error: 'busy' });
      const pass = isPass(id);
      const s = pass ? season(isObj(arg) ? arg.season : undefined) : 0;
      const shared = sharedWith(id);
      busy = true;
      return exclusive(() =>
        P().then(async (p) => {
          let waiting = false; // Play's list holds a payment of it (or of a product it shares grants with) not confirmed yet
          let held = false; // … holds a product it shares grants with (whether its grant ran now or not)
          // the restore path: what Play still holds goes to the profile (a one-time product it lacks, the
          // pass of this season), a stuck pack and an ended season's pass are finished → the ids granted
          // (null: Play could not be asked)
          const restorePath = () =>
            listPurchases(p).then(
              (list) => {
                const sharing = (t) => isObj(t) && shared.includes(t.productIdentifier);
                waiting = list.some((t) => (sharing(t) || (isObj(t) && t.productIdentifier === id)) && String(t.purchaseState) === PENDING);
                held = list.some((t) => sharing(t) && String(t.purchaseState) === PURCHASED);
                return sync(p, list, true);
              },
              (err) => {
                warn('purchases', err);
                return null;
              },
            );
          // 2.0 review: a payment still pending (Play refuses a second one meanwhile) says so – not „bitte
          // noch einmal versuchen“ on every try; Play out of reach says so – never „Schon gekauft“ for what
          // the profile may lack. retry: nothing of this product came now and it is not owned – the
          // finished purchase was only in the way (a stuck pack, an ended season's pass), so it can be
          // bought right now
          const owned = (got) => {
            if (waiting) return { ok: false, id, error: 'pending' };
            if (!Array.isArray(got)) return { ok: false, id, error: 'unavailable' };
            return { ok: false, id, error: 'owned', retry: !owns(id, s) && !got.includes(id) };
          };
          // Play's list first: for the pass (an ended season's pass still on Play would block this one)
          // and for a product another one shares grants with (Play would charge again for what the profile
          // only lacks after a failed start-up sync – without the list nothing of them is sold)
          const got = pass || shared.length > 0 ? await restorePath() : undefined;
          if (waiting || (shared.length > 0 && got === null)) return owned(got);
          if (held || shared.some((x) => owns(x))) return { ok: false, id, error: 'owned', retry: false };
          if (owns(id, s)) return owned(got !== undefined ? got : await restorePath());
          let t;
          try {
            t = await p.NativePurchases.purchaseProduct({
              productIdentifier: id,
              productType: type(p),
              isConsumable: isPack(id),
              autoAcknowledgePurchases: false,
            });
          } catch (err) {
            const error = purchaseError(err);
            // already owned on Play: granted from Play's list (a pack whose consume failed: consumed)
            if (error === 'owned') return owned(await restorePath());
            if (error !== 'cancelled' && error !== 'pending') warn('purchase ' + id, err);
            return { ok: false, id, error };
          }
          if (!isObj(t) || (t.purchaseState !== undefined && String(t.purchaseState) !== PURCHASED)) return { ok: false, id, error: 'pending' };
          // 2.0 review: the open sheet got another product's purchase (the plugin answers it with the
          // first purchase of any update) – never granted or settled as this one: recover() grants and
          // settles each purchase Play holds under its own id, this sheet's own one once it is there
          if (typeof t.productIdentifier === 'string' && t.productIdentifier !== '' && t.productIdentifier !== id) {
            recover();
            return { ok: false, id, error: 'pending' };
          }
          const info = infoFor(id, s, t);
          const g = grant(id, info);
          // noted only once granted, as in sync() (2.0.1 review: a refused grant was noted as owned –
          // Play refunds the unsettled purchase after 3 days, and the record kept the skin „gekauft“:
          // never buyable again on this device). The next recover() grants it under its own id.
          if (g) {
            note(id, s, tokenOf(t));
            await settle(p, id, t, s);
          }
          const granted = !!g;
          return pass ? { ok: true, id, season: s, granted } : info.tx ? { ok: true, id, granted, tx: info.tx } : { ok: true, id, granted };
        }),
      )
        .catch((err) => {
          warn('purchase ' + id, err);
          return { ok: false, id, error: 'unavailable' };
        })
        .finally(() => {
          busy = false;
        });
    },

    restore() {
      return exclusive(() => P().then((p) => listPurchases(p).then((list) => sync(p, list, true))));
    },

    owns,
    isOpen: () => busy,
    back: () => false,
    destroy() {
      destroyed = true;
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisibility);
    },
  };
}
