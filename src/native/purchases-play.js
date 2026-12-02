// PurchaseService of the Android app: Google Play Billing through @capgo/native-purchases. Same interface
// as the mock in src/services/purchases.js; main.js loads this module instead of the mock inside the
// native app (src/native/native.js). Play Console products („In-App-Produkte“, the ids of
// CONFIG.products): noads and starter (bought once – acknowledged), pass (consumed after its grant: one
// per pass season, the season lives in the profile and in this adapter's record, so the next season can
// buy it again), 2.0 credit packs credits5k … credits200k (consumed after their grant, bought any number
// of times; the grant carries the purchase token as info.tx, the profile credits each token once).
//
//   createPurchaseService({ onGrant(id, { season?, restored }), getSeason?() → n })
//     → { getProducts({ season }?), purchase(id, { season }?), restore(), owns(id, season?), isOpen(),
//         back(), destroy() }
//
// - getProducts → CONFIG.products with the store's localized prices (priceString) and ownership; a
//   product the store does not know yet (not created in the Play Console, offline) has no price, so the
//   shop shows the CONFIG price and a purchase fails – never a made-up price at checkout.
// - purchase(id, { season }) → the Play sheet. On success onGrant(id, { season, restored: false }) and
//   only then acknowledge (noads, starter) or consume (pass): a grant that never ran (app killed) is
//   repeated by recover(), and Play refunds what stays unacknowledged for 3 days.
//   Errors: 'unknown', 'owned', 'season', 'busy', 'unavailable', 'cancelled', 'pending' (the payment is
//   not confirmed yet – it is granted by recover() once it completes).
// - restore() → onGrant(id, { restored: true }) for every noads / starter Play still lists; resolves
//   the ids. A consumed pass cannot be restored (it only counts for its season anyway).
// - recover(), at creation and whenever the app comes back to the foreground: purchases that are
//   PURCHASED but not acknowledged (a pending payment that completed, a grant the app died in) are
//   granted, then acknowledged or consumed – the pass as a purchase of this device (restored: false,
//   it counts for the season it is credited in).
// - owns(id, season?) reads this adapter's record ('voidrunners.playstore': owned ids and pass seasons,
//   like the mock's store record) – main.js compares it with the profile at start (storeOwnsMore).
// - No server-side receipt check: grants stay in the local profile like everything else offline.

import { CONFIG } from '../config.js';
import { loadPlugins } from './native.js';

export const PLAY_STORE_KEY = 'voidrunners.playstore';

const PURCHASED = '1'; // Purchase.PurchaseState.PURCHASED as the plugin reports it (PENDING is '2')

const isObj = (v) => v !== null && typeof v === 'object';

function warn(what, err) {
  console.warn('[VOID RUNNERS] Play Billing ' + what + ':', err && err.message ? err.message : err);
}

function readRecord() {
  try {
    const r = JSON.parse(globalThis.localStorage.getItem(PLAY_STORE_KEY) || 'null');
    return {
      owned: isObj(r) && Array.isArray(r.owned) ? r.owned.filter((x) => typeof x === 'string') : [],
      passSeasons: isObj(r) && Array.isArray(r.passSeasons) ? r.passSeasons.filter((n) => Number.isFinite(n) && n > 0) : [],
    };
  } catch {
    return { owned: [], passSeasons: [] };
  }
}

export function createPurchaseService(opts) {
  const o = isObj(opts) ? opts : {};
  const onGrant = typeof o.onGrant === 'function' ? o.onGrant : () => {};
  const getSeason = typeof o.getSeason === 'function' ? o.getSeason : () => 1;
  const defs = isObj(CONFIG.products) ? CONFIG.products : {};
  const ids = Object.keys(defs);
  const record = readRecord();
  let busy = false;
  let destroyed = false;
  let store = {}; // id → Product of the last getProducts
  let recovering = null;

  const P = () => loadPlugins();
  const type = (p) => (p && p.PURCHASE_TYPE ? p.PURCHASE_TYPE.INAPP : 'inapp');
  const isPass = (id) => isObj(defs[id]) && defs[id].type === 'season';
  const isPack = (id) => isObj(defs[id]) && defs[id].type === 'consumable'; // 2.0 credit packs
  const consumed = (id) => isPass(id) || isPack(id);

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

  function note(id, s) {
    if (isPack(id)) return; // a credit pack is never owned
    if (isPass(id)) {
      if (!record.passSeasons.includes(s)) record.passSeasons.push(s);
    } else if (!record.owned.includes(id)) record.owned.push(id);
    save();
  }

  function grant(id, info) {
    try {
      onGrant(id, info);
      return true;
    } catch (err) {
      console.error('[purchases] onGrant failed', err);
      return false;
    }
  }

  /** Acknowledge (one-time) or consume (pass, credit packs) – only after the grant ran. */
  function settle(p, id, token) {
    if (!token) return Promise.resolve();
    const call = consumed(id) ? p.NativePurchases.consumePurchase({ purchaseToken: token }) : p.NativePurchases.acknowledgePurchase({ purchaseToken: token });
    return Promise.resolve(call).catch((err) => warn((consumed(id) ? 'consume ' : 'acknowledge ') + id, err));
  }

  /** The grant's info: the pass with its season, a credit pack with its purchase token. */
  function infoFor(id, s, t) {
    if (isPass(id)) return { season: s, restored: false };
    if (isPack(id)) return { restored: false, tx: isObj(t) ? String(t.purchaseToken || t.orderId || '') : '' };
    return { restored: false };
  }

  function listPurchases(p) {
    return Promise.resolve(p.NativePurchases.getPurchases({ productType: type(p) })).then((r) => (isObj(r) && Array.isArray(r.purchases) ? r.purchases : []));
  }

  /** Purchases Play reports as PURCHASED but never acknowledged: grant them now, then settle. */
  function recover() {
    if (recovering || destroyed) return recovering || Promise.resolve();
    recovering = P()
      .then((p) =>
        listPurchases(p).then(async (list) => {
          for (const t of list) {
            const id = isObj(t) ? t.productIdentifier : '';
            if (!ids.includes(id) || String(t.purchaseState) !== PURCHASED || t.isAcknowledged === true) continue;
            const s = season();
            if (grant(id, infoFor(id, s, t))) {
              note(id, s);
              await settle(p, id, t.purchaseToken);
            }
          }
        }),
      )
      .catch((err) => warn('recover', err))
      .finally(() => {
        recovering = null;
      });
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
      return P()
        .then((p) => p.NativePurchases.getProducts({ productIdentifiers: ids, productType: type(p) }))
        .then(
          (r) => {
            store = {};
            for (const prod of isObj(r) && Array.isArray(r.products) ? r.products : []) {
              if (isObj(prod) && typeof prod.identifier === 'string') store[prod.identifier] = prod;
            }
          },
          (err) => warn('products', err),
        )
        .then(() =>
          ids.map((id) => {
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
      if (!ids.includes(id)) return Promise.resolve({ ok: false, id, error: 'unknown' });
      if (busy) return Promise.resolve({ ok: false, id, error: 'busy' });
      const pass = isPass(id);
      const s = pass ? season(isObj(arg) ? arg.season : undefined) : 0;
      if (owns(id, s)) return Promise.resolve({ ok: false, id, error: 'owned' });
      busy = true;
      return P()
        .then((p) =>
          Promise.resolve(
            p.NativePurchases.purchaseProduct({
              productIdentifier: id,
              productType: type(p),
              isConsumable: consumed(id),
              autoAcknowledgePurchases: false,
            }),
          ).then(
            async (t) => {
              if (!isObj(t) || (t.purchaseState !== undefined && String(t.purchaseState) !== PURCHASED)) return { ok: false, id, error: 'pending' };
              const info = infoFor(id, s, t);
              const granted = grant(id, info);
              note(id, s);
              if (granted) await settle(p, id, t.purchaseToken);
              return pass ? { ok: true, id, season: s, granted } : info.tx ? { ok: true, id, granted, tx: info.tx } : { ok: true, id, granted };
            },
            (err) => {
              const msg = String((err && err.message) || err || '');
              if (/pending/i.test(msg)) return { ok: false, id, error: 'pending' };
              if (/already owned|ITEM_ALREADY_OWNED/i.test(msg)) {
                recover(); // owned on Play but not in this profile: grant it now
                return { ok: false, id, error: 'owned' };
              }
              if (!/cancel/i.test(msg)) warn('purchase ' + id, err);
              return { ok: false, id, error: 'cancelled' };
            },
          ),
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
      return P()
        .then((p) =>
          Promise.resolve(p.NativePurchases.restorePurchases())
            .catch(() => {})
            .then(() => listPurchases(p)),
        )
        .then(
          (list) => {
            const restored = [];
            for (const t of list) {
              const id = isObj(t) ? t.productIdentifier : '';
              if (!ids.includes(id) || consumed(id) || String(t.purchaseState) !== PURCHASED) continue;
              if (grant(id, { restored: true })) {
                note(id, 0);
                if (!restored.includes(id)) restored.push(id);
              }
            }
            recover(); // unacknowledged ones (pending → completed) get settled as well
            return restored;
          },
          (err) => {
            warn('restore', err);
            return [];
          },
        );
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
