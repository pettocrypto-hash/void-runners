// Rewards (ARCHITECTURE §14.5): the single path through which credits, pass XP and skins reach the
// profile – daily bonus, missions, daily challenge, mining, achievements, pass tiers, purchases. Pure:
// mutates only the profile passed in, no DOM, no clock (`now` in ms is passed in).
//
//   grantReward(profile, reward, now) → { credits, passXp, skin, duplicate, tierUps }
//        reward = { credits?, passXp?, skin? }; what was actually granted: credits via
//        shop.grantCredits (balance capped at MAX_CREDITS; whole credits ≥ 0, never a deduction),
//        passXp via battlepass.addPassXp (tierUps = pass tiers gained), skin via cosmetics.grantSkin
//        (an owned skin pays CONFIG.cosmetics.duplicateCredits instead – granted there, counted in
//        `credits` here, duplicate: true); an unknown skin grants nothing (skin: null)
//   applyPurchase(profile, id, now, { season, restored }?) → { ok, id, changed, reward }
//        the profile side of a store purchase or restore (PurchaseService onGrant): 'noads' →
//        purchases.noads; 'starter' → purchases.starter + CONFIG.products.starter.grants (credits +
//        skin, the skin gets selected) – once per profile, a restore on the same profile grants
//        nothing twice; 'pass' → battlepass.grantPremium (purchases.passSeasons, premium active when
//        it is the current season; season = opts.season or the season of `now`; restored as the
//        service reported it: false = a purchase just completed on this device, whose season may
//        have ended meanwhile → it counts for the current season; true / missing = a restore).
//        changed = something new; reward = grantReward's result (starter) or null; unknown id → ok false
//   boostFullUntil(profile, id, now) → ms   2.0 credit booster: buying `id` at `now` would add fewer days
//        than it promises (profile.boostUntil may run at most CONFIG.boost.maxDays ahead) – it can be
//        bought again from the returned time on (remaining time + its days ≤ maxDays); 0 when its days
//        fit now or `id` is no booster. The shop and main.js never sell it before (no money for days
//        the cap would cut); applyPurchase keeps the cap for a purchase that arrives anyway
//   markOfferShown(profile, id = 'starter') → boolean      true = newly marked (one-time offer)
//   offerDue(profile) → 'starter' | null    starter pack offer: after the products.starter.offerAfterRuns-th
//        run, once, never when owned (the menu shows it, main.js marks it shown)
//   isNoAds(profile) → boolean
import { CONFIG } from '../config.js';
import { addPassXp, grantPremium, seasonInfo } from './battlepass.js';
import { grantSkin, selectSkin } from './cosmetics.js';
import { MAX_CREDITS, PURCHASE_TX_LEN } from './profile.js';
import { creditsOf, grantCredits } from './shop.js';

const MAX_XP = 1e9; // pass XP granted at once

const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

function isObj(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

/** Whole amount ≥ 0 from a finite number (anything else → 0), capped at max. */
function whole(v, max) {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.min(max, Math.floor(v)) : 0;
}

export function grantReward(profile, reward, now) {
  const out = { credits: 0, passXp: 0, skin: null, duplicate: false, tierUps: 0 };
  if (!isObj(profile) || !isObj(reward)) return out;
  const credits = whole(reward.credits, MAX_CREDITS);
  if (credits > 0) {
    const before = creditsOf(profile);
    out.credits = grantCredits(profile, credits) - before;
  }
  const xp = whole(reward.passXp, MAX_XP);
  if (xp > 0) {
    const r = addPassXp(profile, xp, now);
    out.passXp = isObj(r) ? whole(r.added, MAX_XP) : 0;
    out.tierUps = isObj(r) ? whole(r.tierUps, MAX_XP) : 0;
  }
  if (typeof reward.skin === 'string' && reward.skin) {
    const g = grantSkin(profile, reward.skin, now);
    if (isObj(g) && g.ok) {
      out.skin = reward.skin;
      out.duplicate = g.duplicate === true;
      // a duplicate is paid out by grantSkin itself (through grantReward) – only counted here
      if (out.duplicate) out.credits += whole(g.credits, MAX_CREDITS);
    }
  }
  return out;
}

function purchasesOf(profile) {
  if (!isObj(profile.purchases)) profile.purchases = { noads: false, starter: false, passSeasons: [], tx: [] };
  const p = profile.purchases;
  if (!Array.isArray(p.passSeasons)) p.passSeasons = [];
  if (!Array.isArray(p.tx)) p.tx = []; // 2.0: credited credit-pack purchases
  return p;
}

const TX_MAX = 100; // = profile.js PURCHASE_TX_MAX

export function isNoAds(profile) {
  return isObj(profile) && isObj(profile.purchases) && profile.purchases.noads === true;
}

const DAY = 86400000;

/** 2.0 credit booster: the days a product adds (grants.boostDays), 0 for anything else. */
function boostDaysOf(id) {
  const def = typeof id === 'string' && isObj(CONFIG.products) && hasOwn(CONFIG.products, id) ? CONFIG.products[id] : null;
  const days = def && isObj(def.grants) ? Number(def.grants.boostDays) : 0;
  return Number.isFinite(days) && days > 0 ? days : 0;
}

/** How far ahead profile.boostUntil may run (CONFIG.boost.maxDays, 56 when unknown). */
function boostMaxDays() {
  return isObj(CONFIG.boost) && Number(CONFIG.boost.maxDays) > 0 ? Number(CONFIG.boost.maxDays) : 56;
}

/** The booster's clock: `now`, else the last time the profile saw. */
function boostClock(profile, now) {
  return typeof now === 'number' && Number.isFinite(now) && now >= 0 ? now : Number(profile.lastSeenAt) || 0;
}

function boostUntilOf(profile) {
  return Number.isFinite(Number(profile.boostUntil)) ? Number(profile.boostUntil) : 0;
}

export function boostFullUntil(profile, id, now) {
  const days = boostDaysOf(id);
  if (!isObj(profile) || days <= 0) return 0;
  // from this moment on the remaining time plus the purchase's days fit under the cap again
  const at = boostUntilOf(profile) - (boostMaxDays() - days) * DAY;
  return at > boostClock(profile, now) ? at : 0;
}

export function markOfferShown(profile, id = 'starter') {
  if (!isObj(profile) || id !== 'starter') return false;
  if (!isObj(profile.ads)) profile.ads = { runsSinceInterstitial: 0, offerShown: { starter: false }, doubled: null };
  if (!isObj(profile.ads.offerShown)) profile.ads.offerShown = { starter: false };
  if (profile.ads.offerShown[id] === true) return false;
  profile.ads.offerShown[id] = true;
  return true;
}

export function offerDue(profile) {
  if (!isObj(profile)) return null;
  const def = isObj(CONFIG.products) && isObj(CONFIG.products.starter) ? CONFIG.products.starter : null;
  if (!def) return null;
  const after = Number(def.offerAfterRuns);
  const runs = isObj(profile.stats) && Number.isFinite(Number(profile.stats.runs)) ? Number(profile.stats.runs) : 0;
  if (!(Number.isFinite(after) && after > 0) || runs < after) return null;
  if (isObj(profile.purchases) && profile.purchases.starter === true) return null;
  if (isObj(profile.ads) && isObj(profile.ads.offerShown) && profile.ads.offerShown.starter === true) return null;
  return 'starter';
}

export function applyPurchase(profile, id, now, opts) {
  const out = { ok: false, id: typeof id === 'string' ? id : null, changed: false, reward: null };
  if (!isObj(profile) || typeof id !== 'string' || !isObj(CONFIG.products) || !hasOwn(CONFIG.products, id)) return out;
  const pu = purchasesOf(profile);
  if (id === 'noads') {
    out.ok = true;
    if (pu.noads !== true) {
      pu.noads = true;
      out.changed = true;
    }
    return out;
  }
  if (id === 'starter') {
    out.ok = true;
    markOfferShown(profile, 'starter'); // owned: never offer it again
    if (pu.starter === true) return out;
    pu.starter = true;
    out.changed = true;
    const grants = isObj(CONFIG.products.starter.grants) ? CONFIG.products.starter.grants : {};
    out.reward = grantReward(profile, { ...grants }, now);
    if (out.reward.skin && !out.reward.duplicate) selectSkin(profile, out.reward.skin); // bought to be seen
    return out;
  }
  // 2.0 credit packs: every purchase once – by its token (opts.tx). Without one nothing is granted:
  // the purchase flow repeats its grant without a token (main.js), Play's recovery repeats it with the
  // same token after an app that died before consuming
  if (CONFIG.products[id] && CONFIG.products[id].type === 'consumable') {
    const o = isObj(opts) ? opts : {};
    const tx = typeof o.tx === 'string' && o.tx.length > 0 && o.tx.length <= PURCHASE_TX_LEN ? o.tx : null;
    if (tx === null) return out;
    out.ok = true;
    if (pu.tx.indexOf(tx) >= 0) return out; // already credited
    pu.tx.push(tx);
    if (pu.tx.length > TX_MAX) pu.tx.splice(0, pu.tx.length - TX_MAX);
    out.changed = true;
    const grants = isObj(CONFIG.products[id].grants) ? CONFIG.products[id].grants : {};
    if (Number(grants.credits) > 0) out.reward = grantReward(profile, { credits: grants.credits }, now);
    // 2.0 credit booster: its days added to the end (or from now), at most CONFIG.boost.maxDays ahead –
    // the shop and main.js sell it only while all its days fit (boostFullUntil); the cap stays for a
    // purchase that arrives anyway (it never runs further ahead)
    const days = boostDaysOf(id);
    if (days > 0) {
      const t = boostClock(profile, now);
      profile.boostUntil = Math.min(t + boostMaxDays() * DAY, Math.max(boostUntilOf(profile), t) + days * DAY);
      out.reward = { ...(out.reward || {}), boostUntil: profile.boostUntil };
    }
    return out;
  }
  // 2.0: Werbefrei + Starterpaket in one purchase – both as if bought one by one (each once)
  if (id === 'bundle') {
    const a = applyPurchase(profile, 'noads', now, opts);
    const b = applyPurchase(profile, 'starter', now, opts);
    out.ok = a.ok && b.ok;
    out.changed = a.changed || b.changed;
    out.reward = b.reward;
    return out;
  }
  // 2.0: exclusive real-money skins – the skin, worn right away (a restore on a new device: once)
  {
    const def = CONFIG.products[id];
    const skin = isObj(def) && def.type === 'nonconsumable' && isObj(def.grants) ? def.grants.skin : null;
    if (typeof skin === 'string' && skin && id !== 'starter') {
      out.ok = true;
      const owned = isObj(profile.cosmetics) && Array.isArray(profile.cosmetics.owned) && profile.cosmetics.owned.includes(skin);
      if (owned) return out;
      out.reward = grantReward(profile, { skin }, now);
      out.changed = true;
      if (out.reward.skin && !out.reward.duplicate) selectSkin(profile, out.reward.skin);
      return out;
    }
  }
  if (id === 'pass') {
    const o = isObj(opts) ? opts : {};
    const s = Number(o.season);
    const season = Number.isInteger(s) && s >= 1 ? s : seasonInfo(now).season;
    const had = pu.passSeasons.indexOf(season) >= 0;
    // restored passed through as is: only an explicit false (a purchase this device just completed)
    // may carry a season that ended meanwhile into the current one – never a restore or a missing flag
    grantPremium(profile, season, now, { restored: o.restored });
    out.ok = true;
    out.changed = !had;
    return out;
  }
  return out;
}
