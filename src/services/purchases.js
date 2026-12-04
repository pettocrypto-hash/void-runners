// PurchaseService (ARCHITECTURE §14.1, §14.6): fixed interface, mock implementation. The mock
// shows a clearly labelled demo dialog („Testkauf – es wird nichts berechnet“) and keeps its
// "store" records in their own localStorage key, apart from the save game – like a real store,
// whose purchases survive a deleted save and come back through restore(). Nothing is charged,
// nothing leaves the device. It never pauses the game itself and brings its own small stylesheet.
//
//   createPurchaseService({ root = document.body, storeKey = 'voidrunners.mockstore', onGrant(id, info),
//                           getSeason?() → n, backend?, products?, doc?, win?, now? })
//     → { getProducts({ season }?) → Promise<[{ id, name, desc, price, type, owned, grants }]>,
//         purchase(id, { season, note, lateNote }?) → Promise<{ ok, id, season?, granted?, error? }>,
//           note / lateNote: plain text for the demo dialog of a season product (main.js passes the
//           shop model's validText 'Saison 2 „Tiefsee“ · noch 26 Tage' and lateText; without a note
//           the dialog says 'Saison 2 „Tiefsee“'); a store sheet ignores them
//         restore() → Promise<string[]>,
//         owns(id, season?) → boolean, isOpen() → boolean, back() → boolean, destroy() }
//   MOCK_STORE_KEY = 'voidrunners.mockstore'
//
// - Products: CONFIG.products – type 'nonconsumable' (noads, starter: bought once), 'season'
//   (pass: once per pass season, purchase(id, { season }); season defaults to getSeason()), any
//   other type is consumable (no ownership record).
// - purchase: unknown id → error 'unknown'; already owned (nonconsumable / pass for that season)
//   → 'owned' (use restore() to grant it again); no season for the pass → 'season'; a dialog
//   already open → 'busy'; no DOM → 'unavailable'; ABBRECHEN / Escape / backdrop / back() →
//   'cancelled'. KAUFEN (TESTKAUF) records the purchase, then calls onGrant(id, { season,
//   restored: false }) and resolves { ok: true, id, season, granted } (granted false = onGrant
//   threw; the purchase stays recorded, restore() grants it again). KAUFEN is armed 400 ms after
//   opening (the tap that opened the dialog never buys).
// - 2.0.4: a product marked appOnly (the exclusive skins) → 'app-only' as well – a free test purchase
//   would give them away; one bought in the demo before stays owned and restorable (2.1: such a
//   profile stays off the online board – the skins bring +20 % damage and HP now, demoBoosted).
// - 2.0 audit (decision 03.12.2026): a consumable (credit pack, booster) → 'app-only' without a
//   dialog – sold in the Android app only, a free test purchase could be repeated without limit. The
//   other test purchases that bring gameplay value (starter pack, bundle, pass) say in their dialog
//   that the profile's runs no longer reach the online leaderboard: demoBoosted(profile) is true from
//   then on, and main.js keeps such a profile off the global board.
// - restore(): onGrant(id, { restored: true }) for every owned nonconsumable and
//   onGrant('pass', { season, restored: true }) for every bought pass season; resolves the
//   restored product ids. onGrant must therefore be idempotent (check profile.purchases first).
// - Store record (JSON): { version: 1, owned: ['noads', 'starter'], passSeasons: [1, 2] }.
//   Missing or throwing localStorage (private mode, quota): keeps working in memory.
// - Keyboard: a window keydown listener (capture) handles Escape and swallows every other key
//   while the dialog is open – create the service BEFORE createUI() so it runs first.
//   demoBoosted(profile) → boolean (exported, pure): see the 2.0 audit note above.
//
// Store adapter (Android: src/native/purchases-play.js, Google Play Billing through
// @capgo/native-purchases): replaces the mock body of purchase / restore / getProducts and keeps the
// interface. The real store owns the confirmation sheet (no demo dialog).
// - One-time products ('noads', 'starter', bundle, skins) are acknowledged; the pass stays
//   acknowledged while its season runs (restorable) and is consumed once the season is over (the
//   next season's pass can be bought then); packs are consumed. getProducts → localized prices from
//   the store (never hard-coded '3,99 €'). Acknowledge/consume every purchase (Play refunds
//   unacknowledged ones after 3 days) and only after onGrant succeeded; handle PENDING purchases
//   (grant when they complete).
// - restored flag: onGrant(id, { season, restored: false }) only for a transaction this device has
//   just completed (purchase(), or a PENDING / Ask-to-Buy one it started that completes later –
//   with the season it was bought for). A pass whose season ended meanwhile then counts for the
//   current season (meta/battlepass.grantPremium), so nothing paid is lost. Everything synced from
//   elsewhere (restore, Transaction.currentEntitlements, a purchase made on another device arriving
//   through Transaction.updates, Play queryPurchases) is restored: true – it never moves an old
//   season into the current one.
// - Apple StoreKit 2 (iOS): Product.products(for:), product.purchase(), verify the JWS
//   transaction, Transaction.updates for purchases made elsewhere, restore = AppStore.sync() +
//   Transaction.currentEntitlements. App Review requires a visible "Käufe wiederherstellen".
// - Validate receipts on a server before granting anything that matters online (leaderboard,
//   cloud save); offline grants stay in the local profile like today.
// - No-ads must also be restorable on a new device: restore() at first start of a fresh install.
import { CONFIG } from '../config.js';
import { t } from '../core/i18n.js';

export const MOCK_STORE_KEY = 'voidrunners.mockstore';

const STYLE_ID = 'vr-buy-style';
const CONFIRM_ARM_MS = 400; // like the UI's two-tap confirmations (CONFIRM_MIN_MS)
const STORE_VERSION = 1;
const MAX_SEASON = 100000;
const MAX_LIST = 1000;

const styleUsers = new WeakMap();
let dialogSeq = 0;

const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

function isObj(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function defaultNow() {
  const p = globalThis.performance;
  return p && typeof p.now === 'function' ? p.now() : Date.now();
}

/** localStorage if usable (accessing it can throw), else null. */
function defaultBackend() {
  try {
    const ls = globalThis.localStorage;
    return ls && typeof ls.getItem === 'function' && typeof ls.setItem === 'function' ? ls : null;
  } catch {
    return null;
  }
}

function seasonOf(v) {
  return Number.isInteger(v) && v >= 1 && v <= MAX_SEASON ? v : null;
}

/** 'Saison 2 „Tiefsee“': the pass season and its skin theme (CONFIG.pass.themes, season s → (s − 1) % n). */
function seasonLabel(season) {
  const themes = CONFIG.pass && Array.isArray(CONFIG.pass.themes) ? CONFIG.pass.themes : [];
  const theme = themes.length ? themes[(season - 1) % themes.length] : null;
  const name = isObj(theme) && typeof theme.name === 'string' && theme.name ? theme.name : '';
  return name ? t('Saison {0} „{1}“', season, name) : t('Saison {0}', season);
}

const CSS = `
.vr-buy{position:fixed;inset:0;z-index:1000;display:flex;align-items:center;justify-content:center;box-sizing:border-box;
padding:calc(env(safe-area-inset-top,0px) + 16px) calc(env(safe-area-inset-right,0px) + 16px) calc(env(safe-area-inset-bottom,0px) + 16px) calc(env(safe-area-inset-left,0px) + 16px);
background:rgba(3,2,10,.78);color:#e8f6ff;font:500 15px/1.35 system-ui,-apple-system,'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif;
pointer-events:auto;touch-action:none;-webkit-user-select:none;user-select:none;-webkit-tap-highlight-color:transparent;
animation:vrBuyIn .18s ease-out both}
.vr-buy *{box-sizing:border-box}
.vr-buy-card{width:100%;max-width:360px;padding:22px 20px 18px;border-radius:22px;text-align:center;
background:linear-gradient(180deg,rgba(30,20,74,.97),rgba(10,9,28,.98));
box-shadow:0 0 0 1px rgba(255,210,63,.45),0 0 36px rgba(255,210,63,.14),inset 0 0 24px rgba(199,125,255,.1);
animation:vrBuyPop .22s cubic-bezier(.2,.9,.3,1.2) both}
.vr-buy-badge{display:inline-block;padding:6px 11px;border-radius:9px;background:#ffd23f;color:#1b1300;font-weight:800;font-size:12.5px;letter-spacing:.12em}
.vr-buy-name{margin:14px 0 6px;color:#ffd23f;font:800 26px/1.1 'Avenir Next Condensed','Bahnschrift SemiCondensed',Bahnschrift,'Roboto Condensed','Arial Narrow',system-ui,sans-serif;
letter-spacing:.06em;text-transform:uppercase;text-shadow:0 0 14px rgba(255,210,63,.45)}
.vr-buy-desc{color:#c9d3f2;font-size:15px}
.vr-buy-season{margin-top:8px;color:#3ef6ff;font-size:14px;font-weight:800;letter-spacing:.04em}
.vr-buy-late,.vr-buy-online{margin:8px auto 0;max-width:300px;padding:7px 10px;border-radius:10px;background:rgba(255,176,46,.1);
border:1px solid rgba(255,176,46,.42);color:#ffc966;font-size:13px;font-weight:600;line-height:1.3}
.vr-buy-price{margin:14px 0 4px;font-size:32px;font-weight:800;letter-spacing:.02em}
.vr-buy-note{display:inline-block;margin:4px 0 16px;padding:6px 12px;border-radius:10px;background:rgba(77,255,136,.1);
border:1px solid rgba(77,255,136,.45);color:#4dff88;font-weight:700;font-size:14px}
.vr-buy-actions{display:flex;flex-direction:column;gap:10px}
.vr-buy-btn{display:flex;align-items:center;justify-content:center;width:100%;min-height:52px;margin:0;padding:0 18px;border-radius:14px;
font:800 17px/1 'Avenir Next Condensed','Bahnschrift SemiCondensed',Bahnschrift,'Roboto Condensed','Arial Narrow',system-ui,sans-serif;
letter-spacing:.12em;text-transform:uppercase;cursor:pointer;touch-action:manipulation;transition:transform .1s ease-out}
.vr-buy-btn:active{transform:scale(.96)}
.vr-buy-btn:focus-visible{outline:2px solid #3ef6ff;outline-offset:3px}
.vr-buy-ok{border:0;color:#1b1300;background:linear-gradient(180deg,#fff1b0 0%,#ffd23f 48%,#e0a800 100%);
box-shadow:inset 0 1px 0 rgba(255,255,255,.7),0 0 22px rgba(255,210,63,.4)}
.vr-buy-cancel{border:1px solid rgba(62,246,255,.38);color:#e8f6ff;background:rgba(14,12,40,.84)}
.vr-buy-ok.is-nudge{animation:vrBuyNudge .2s ease-out}
.vr-buy.is-closing{pointer-events:none;animation:vrBuyOut .14s ease-in both}
@keyframes vrBuyIn{from{opacity:0}to{opacity:1}}
@keyframes vrBuyOut{to{opacity:0}}
@keyframes vrBuyPop{from{transform:scale(.94);opacity:0}to{transform:none;opacity:1}}
@keyframes vrBuyNudge{50%{transform:scale(.97)}}
@media (prefers-reduced-motion:reduce){.vr-buy,.vr-buy-card,.vr-buy.is-closing,.vr-buy-ok.is-nudge{animation:none}}
`;

function addStyle(doc) {
  if (!doc || typeof doc.createElement !== 'function') return;
  styleUsers.set(doc, (styleUsers.get(doc) || 0) + 1);
  if (typeof doc.getElementById === 'function' && doc.getElementById(STYLE_ID)) return;
  const el = doc.createElement('style');
  el.id = STYLE_ID;
  el.textContent = CSS;
  const host = doc.head || doc.body;
  if (host) host.appendChild(el);
}

function dropStyle(doc) {
  if (!doc || !styleUsers.has(doc)) return;
  const n = styleUsers.get(doc) - 1;
  if (n > 0) {
    styleUsers.set(doc, n);
    return;
  }
  styleUsers.delete(doc);
  const el = typeof doc.getElementById === 'function' ? doc.getElementById(STYLE_ID) : null;
  if (el && el.parentNode) el.parentNode.removeChild(el);
}

function make(doc, tag, cls, text) {
  const el = doc.createElement(tag);
  if (cls) el.className = cls;
  if (text !== undefined) el.textContent = text;
  return el;
}

/** A test purchase of this product brings gameplay value: credits (the starter pack, also in the bundle), the pass's premium track. */
function demoValue(p) {
  const g = isObj(p.grants) ? p.grants : {};
  return p.type === 'season' || Number(g.credits) > 0 || g.starter === true;
}

/**
 * 2.0 audit (decision 03.12.2026): the web demo's test purchases are free, so a profile that ever got
 * gameplay value from one – the starter pack (also through the bundle), a premium pass season, a credit
 * pack or the booster (their purchase tokens, from the demo before it stopped selling them) – stays off
 * the global online leaderboard (main.js queueOnline). Werbefrei (the demo ad is free for everyone
 * anyway) and skins that are only a look carry none. Reads what meta/rewards.applyPurchase writes.
 * 2.1 (user decision 04.12.2026): the exclusive skins give +20 % damage and HP while worn – the demo
 * gave them away as free test purchases until 2.0.3 (one bought then stays owned), so a profile that
 * owns one stays off the board as well (ownsBonusSkin).
 */
export function demoBoosted(profile) {
  if (!isObj(profile)) return false;
  if (ownsBonusSkin(profile)) return true;
  const pu = isObj(profile.purchases) ? profile.purchases : null;
  if (!pu) return false;
  return pu.starter === true || (Array.isArray(pu.passSeasons) && pu.passSeasons.length > 0) || (Array.isArray(pu.tx) && pu.tx.length > 0);
}

/** 2.1: the profile owns a skin sold for money (skins[].product) that brings a bonus in the run (skins[].bonus). */
function ownsBonusSkin(profile) {
  const owned = isObj(profile.cosmetics) && Array.isArray(profile.cosmetics.owned) ? profile.cosmetics.owned : [];
  const skins = isObj(CONFIG.cosmetics) && isObj(CONFIG.cosmetics.skins) ? CONFIG.cosmetics.skins : {};
  return owned.some((id) => {
    const def = typeof id === 'string' && Object.prototype.hasOwnProperty.call(skins, id) ? skins[id] : null;
    return isObj(def) && typeof def.product === 'string' && isObj(def.bonus) && Object.keys(def.bonus).some((k) => typeof def.bonus[k] === 'number' && def.bonus[k] > 0);
  });
}

export function createPurchaseService(opts) {
  const o = isObj(opts) ? opts : {};
  const storeKey = typeof o.storeKey === 'string' && o.storeKey ? o.storeKey : MOCK_STORE_KEY;
  const onGrant = typeof o.onGrant === 'function' ? o.onGrant : null;
  const getSeason = typeof o.getSeason === 'function' ? o.getSeason : null;
  const products = isObj(o.products) ? o.products : CONFIG.products;
  const backend = o.backend !== undefined ? o.backend : defaultBackend();
  const doc = o.doc || (o.root && o.root.ownerDocument) || globalThis.document || null;
  const win = o.win !== undefined ? o.win : (doc && doc.defaultView) || globalThis.window || null;
  const timers = isObj(o.timers) ? o.timers : globalThis;
  const now = typeof o.now === 'function' ? o.now : defaultNow;
  let memory = { version: STORE_VERSION, owned: [], passSeasons: [] }; // mirror (and fallback)
  let dialog = null;
  let styled = false;
  let destroyed = false;
  const fading = new Map();

  function product(id) {
    return typeof id === 'string' && hasOwn(products, id) && isObj(products[id]) ? products[id] : null;
  }

  function typeOf(id) {
    const p = product(id);
    return p && (p.type === 'nonconsumable' || p.type === 'season') ? p.type : 'consumable';
  }

  function sanitize(raw) {
    const src = isObj(raw) ? raw : {};
    const owned = [];
    if (Array.isArray(src.owned)) {
      for (let i = 0; i < src.owned.length && i < MAX_LIST; i++) {
        const id = src.owned[i];
        if (product(id) && typeOf(id) === 'nonconsumable' && owned.indexOf(id) < 0) owned.push(id);
      }
    }
    const seasons = [];
    if (Array.isArray(src.passSeasons)) {
      for (let i = 0; i < src.passSeasons.length && i < MAX_LIST; i++) {
        const s = seasonOf(src.passSeasons[i]);
        if (s !== null && seasons.indexOf(s) < 0) seasons.push(s);
      }
    }
    return { version: STORE_VERSION, owned, passSeasons: seasons.sort((a, b) => a - b) };
  }

  /** The store record: from the backend when readable (another window may have bought), else memory. */
  function readStore() {
    if (backend) {
      try {
        const text = backend.getItem(storeKey);
        memory = sanitize(typeof text === 'string' && text ? JSON.parse(text) : null);
      } catch {
        // unreadable or broken JSON: keep the in-memory record
      }
    }
    return memory;
  }

  function writeStore(store) {
    memory = sanitize(store);
    if (!backend) return;
    try {
      backend.setItem(storeKey, JSON.stringify(memory));
    } catch {
      // quota / blocked storage: the purchase still counts for this session
    }
  }

  function currentSeason() {
    if (!getSeason) return null;
    try {
      return seasonOf(getSeason());
    } catch {
      return null;
    }
  }

  function seasonArg(info) {
    const s = isObj(info) ? seasonOf(info.season) : null;
    return s !== null ? s : currentSeason();
  }

  function ownsIn(store, id, season) {
    const type = typeOf(id);
    if (type === 'nonconsumable') return store.owned.indexOf(id) >= 0;
    if (type === 'season') return season !== null && store.passSeasons.indexOf(season) >= 0;
    return false;
  }

  function grant(id, info) {
    if (!onGrant) return true;
    try {
      onGrant(id, info);
      return true;
    } catch (err) {
      console.error('[purchases] onGrant failed', id, err);
      return false;
    }
  }

  function onKey(e) {
    if (!dialog) return;
    if (typeof e.stopImmediatePropagation === 'function') e.stopImmediatePropagation();
    const key = e.key;
    if (key === 'Escape' || key === 'Esc') {
      if (typeof e.preventDefault === 'function') e.preventDefault();
      settle(dialog, false);
    } else if ((key === 'Enter' || key === ' ') && e.repeat) {
      if (typeof e.preventDefault === 'function') e.preventDefault();
    }
  }
  if (win && typeof win.addEventListener === 'function') win.addEventListener('keydown', onKey, true);

  function removeEl(el) {
    fading.delete(el);
    if (el.parentNode) el.parentNode.removeChild(el);
  }

  function settle(d, confirmed) {
    if (dialog !== d) return;
    dialog = null;
    d.el.classList.add('is-closing');
    d.el.setAttribute('aria-hidden', 'true');
    fading.set(d.el, timers.setTimeout(() => removeEl(d.el), 150));
    const prev = d.prevFocus;
    if (prev && typeof prev.focus === 'function' && prev.isConnected !== false) {
      try {
        prev.focus({ preventScroll: true });
      } catch {
        // focus is a nicety
      }
    }
    d.resolve(confirmed);
  }

  /** Optional text from the caller's info (note / lateNote): a short single line, never markup. */
  function infoText(info, key) {
    const v = isObj(info) ? info[key] : null;
    return typeof v === 'string' && v.trim() ? v.trim().slice(0, 240) : null;
  }

  /**
   * Demo confirmation sheet → Promise<boolean> (true = KAUFEN (TESTKAUF)). A season product shows
   * its season – info.note ('Saison 2 „Tiefsee“ · noch 26 Tage', a static fact) when given, else
   * 'Saison n „Thema“' (stage 4: the season's skin theme, CONFIG.pass.themes) – and info.lateNote
   * (what a pass bought in a season's last days still brings) below it.
   */
  function confirmDialog(id, p, season, info) {
    const host = o.root || (doc && doc.body) || null;
    if (!doc || !host || typeof doc.createElement !== 'function') return null;
    if (!styled) {
      addStyle(doc);
      styled = true;
    }
    const titleId = 'vr-buy-title-' + ++dialogSeq;
    const el = make(doc, 'div', 'vr-buy');
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-labelledby', titleId);
    el.setAttribute('data-product', id);
    const card = make(doc, 'div', 'vr-buy-card');
    card.appendChild(make(doc, 'div', 'vr-buy-badge', t('TESTKAUF · DEMO')));
    const name = make(doc, 'div', 'vr-buy-name', String(p.name || id));
    name.id = titleId;
    card.appendChild(name);
    if (p.desc) card.appendChild(make(doc, 'div', 'vr-buy-desc', String(p.desc)));
    if (season !== null) {
      card.appendChild(make(doc, 'div', 'vr-buy-season', infoText(info, 'note') || seasonLabel(season)));
      const late = infoText(info, 'lateNote');
      if (late) card.appendChild(make(doc, 'div', 'vr-buy-late', late));
    }
    const price = make(doc, 'div', 'vr-buy-price', String(p.price || ''));
    price.setAttribute('aria-label', t('Preis {0} – wird nicht berechnet', String(p.price || '')));
    card.appendChild(price);
    // 2.0 audit: said before the free purchase, not found out later (demoBoosted, main.js queueOnline)
    if (demoValue(p)) card.appendChild(make(doc, 'div', 'vr-buy-online', t('Danach zählen deine Runs nicht mehr für die Online-Rangliste.')));
    card.appendChild(make(doc, 'div', 'vr-buy-note', t('Testkauf – es wird nichts berechnet')));
    const actions = make(doc, 'div', 'vr-buy-actions');
    const ok = make(doc, 'button', 'vr-buy-btn vr-buy-ok', t('KAUFEN (TESTKAUF)'));
    ok.setAttribute('type', 'button');
    const cancel = make(doc, 'button', 'vr-buy-btn vr-buy-cancel', t('ABBRECHEN'));
    cancel.setAttribute('type', 'button');
    actions.appendChild(ok);
    actions.appendChild(cancel);
    card.appendChild(actions);
    el.appendChild(card);

    return new Promise((resolve) => {
      const d = { el, resolve, armAt: now() + CONFIRM_ARM_MS, prevFocus: doc.activeElement || null };
      dialog = d;
      ok.addEventListener('click', () => {
        if (dialog !== d) return;
        if (now() < d.armAt) {
          // a quick double tap only nudges the button, it never buys
          ok.classList.remove('is-nudge');
          void ok.offsetWidth;
          ok.classList.add('is-nudge');
          return;
        }
        settle(d, true);
      });
      cancel.addEventListener('click', () => settle(d, false));
      el.addEventListener('click', (e) => {
        if (e && e.target === el) settle(d, false); // tap on the dimmed backdrop
      });
      host.appendChild(el);
      try {
        cancel.focus({ preventScroll: true }); // safe default: Enter never buys by accident
      } catch {
        // focus is a nicety
      }
    });
  }

  return {
    getProducts(info) {
      const store = readStore();
      const season = seasonArg(info);
      const list = Object.keys(products)
        .filter((id) => product(id))
        .map((id) => {
          const p = products[id];
          return {
            id,
            name: String(p.name || id),
            desc: String(p.desc || ''),
            price: String(p.price || ''),
            type: typeOf(id),
            owned: ownsIn(store, id, season),
            grants: isObj(p.grants) ? { ...p.grants } : null,
          };
        });
      return Promise.resolve(list);
    },

    purchase(id, info) {
      const p = product(id);
      if (!p) return Promise.resolve({ ok: false, id, error: 'unknown' });
      if (destroyed) return Promise.resolve({ ok: false, id, error: 'unavailable' });
      const type = typeOf(id);
      // 2.0 audit: credit packs and the booster are sold in the Android app only (header note); 2.0.4: the
      // exclusive skins too (appOnly – a free test purchase would give them away)
      if (type === 'consumable' || p.appOnly === true) return Promise.resolve({ ok: false, id, error: 'app-only' });
      const season = type === 'season' ? seasonArg(info) : null;
      if (type === 'season' && season === null) return Promise.resolve({ ok: false, id, error: 'season' });
      if (ownsIn(readStore(), id, season)) return Promise.resolve({ ok: false, id, season, error: 'owned' });
      if (dialog) return Promise.resolve({ ok: false, id, season, error: 'busy' });
      const pending = confirmDialog(id, p, season, info);
      if (!pending) return Promise.resolve({ ok: false, id, season, error: 'unavailable' });
      return pending.then((confirmed) => {
        if (!confirmed) return { ok: false, id, season, error: 'cancelled' };
        const store = readStore(); // fresh: another window may have bought meanwhile
        if (ownsIn(store, id, season)) return { ok: false, id, season, error: 'owned' };
        if (type === 'nonconsumable') writeStore({ ...store, owned: store.owned.concat(id) });
        else writeStore({ ...store, passSeasons: store.passSeasons.concat(season) });
        const granted = grant(id, { season, restored: false });
        return { ok: true, id, season, granted };
      });
    },

    restore() {
      const store = readStore();
      const ids = [];
      for (const id of store.owned) {
        grant(id, { season: null, restored: true });
        ids.push(id);
      }
      if (store.passSeasons.length > 0) {
        for (const id of Object.keys(products)) {
          if (!product(id) || typeOf(id) !== 'season') continue;
          for (const season of store.passSeasons) grant(id, { season, restored: true });
          ids.push(id);
        }
      }
      return Promise.resolve(ids);
    },

    owns(id, season) {
      if (!product(id)) return false;
      const s = season === undefined || season === null ? currentSeason() : seasonOf(season);
      return ownsIn(readStore(), id, s);
    },

    isOpen() {
      return !!dialog;
    },

    back() {
      if (!dialog) return false;
      settle(dialog, false);
      return true;
    },

    destroy() {
      if (destroyed) return;
      if (dialog) settle(dialog, false);
      destroyed = true;
      for (const [el, timer] of Array.from(fading)) {
        timers.clearTimeout(timer);
        removeEl(el);
      }
      if (win && typeof win.removeEventListener === 'function') win.removeEventListener('keydown', onKey, true);
      if (styled) dropStyle(doc);
      styled = false;
    },
  };
}
