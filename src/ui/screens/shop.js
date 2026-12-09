// Meta shop (ARCHITECTURE §13.5, stage 3 §14.7): credits header, tabs UPGRADES / RUNNER / ARSENAL
// (+ SKINS / PREMIUM when the model carries them; the last tab is remembered for the session),
// rows with icon, name, description, level pips and "effectNow → effectNext", price buttons with
// arm-then-confirm, big ZURÜCK at the bottom.
//
//   ui.showShop(model /* ShopModel §13.4 + §14.5 skins/premium */,
//               { onBuy(kind, id), onSelectCharacter(id), onSelectSkin(id), onBuyProduct(id), onClose, tab? });
//   ui.updateShop(model);  ui.hideShop();
//
// Buying: first tap on a price → "KAUFEN?" (2.5 s), second tap → onBuy(kind, id) with kind
// 'upgrade' | 'character' | 'weapon' | 'skin' | 'ability' (2.0). main.js buys (meta/shop.js), saves and calls
// updateShop(shopModel(profile)) – inside onBuy is fine. The success feedback (row flash, the new
// level pip fills, a small in-screen toast) comes from comparing the old and the new model, so it
// also works when the update arrives later. onBuy may return the meta result ({ ok, reason, cost }
// or a boolean): ok === false shows "Fehlen …" ('credits') or a short message instead.
// Not affordable: the price is dimmed and a tap shows "Fehlen 120". MAX levels show "MAX".
// SKINS: swatch (ship + trail colour), source text ("Battle Pass Stufe 10"); shop skins are bought
// with credits like everything else, owned ones are chosen with WÄHLEN → onSelectSkin(id). 2.2.1: in the model's
// order, a heading (sectionText) where its section changes: Shop · Battle Pass · Erfolge · Meisterschaft · Exklusiv
// · Mit Bonus.
// PREMIUM: real-money products (Werbefrei, Starterpaket, Premium-Pass) → onBuyProduct(id) on one
// tap (the store / demo dialog is the confirmation); a returned Promise keeps the button busy (in the
// SKINS tab too). A failed result's note ({ text, kind, icon }, main.js: pending, already owned, no
// connection, not for sale right now – 'blocked', e.g. „Wieder kaufbar ab 11.12.“) is the snack,
// otherwise „Kauf abgebrochen“. 2.0 audit: opts.appOnly (product ids the
// web demo does not sell: packs, booster; 2.0.4: the exclusive skins) shows those rows as „Nur in der
// Android-App“, no button – in PREMIUM and, for a skin not owned, in SKINS.
// No red dot ever points at real-money items.
// Escape / Backspace / ZURÜCK close the shop (then onClose); ←/→ switch tabs.
// Global toasts wait while the shop is open, so the shop shows its own small toast ("snack").
// Stage 4 (§15.6): the UPGRADES tab ends with the KERNBOOST card from model.overclock (missing =
// no card): locked → what unlocks it ("Alle Upgrades auf Max: 16/19") with a progress bar and, 2.0.4, the
// line that it stays unlocked once unlocked, even when new upgrades come; unlocked →
// "Stufe n/max", the damage multiplier now → next (totalText → nextText) and the usual arm/confirm
// price button → onBuy('overclock'); MAX at maxLevel.
// Sounds: price armed 'tap' → bought 'buy' / refused or too expensive 'error', tabs and
// WÄHLEN 'tap', ZURÜCK / Escape 'close', real-money buttons 'tap' (main.js plays 'purchase').
// 2.0 Phase 5: SPEZIAL (between ARSENAL and SKINS, shown when model.abilities has entries) – the three
// special abilities like upgrade rows: icon, name, level pips (level 1 is everyone's), description,
// what the next level changes (model effects: 'Abklingzeit 14 s → 12,9 s', 'Schaden +0 % → +20 %'), price with
// the same arm/confirm → onBuy('ability', id) (meta/shop.buyAbility, same result shape as upgrades);
// MAX at maxLevel.

import { hasIcon, icon } from '../icons.js';
import { createCountUp, esc, fmtInt, h, hexToRgb, isFailure, isThenable, masteryMarkHtml, now } from '../dom.js';
import { normAbility, normChar, normOverclock, normProduct, normSkin, normUpgrade, normWeapon, num } from '../models.js';
import { createBuyControl, priceHtml } from '../buy.js';
import { overclockInfo } from '../data.js';
import { clearTimer, setTimer } from '../../core/timers.js';
import { t } from '../../core/i18n.js';

const ARM_MS = 200;
const LEAVE_MS = 220;
const SNACK_MS = 1900;
const FLASH_DEDUPE_MS = 700;

const ALL_TABS = [
  { id: 'upgrades', label: t('UPGRADES'), icon: 'star' },
  { id: 'characters', label: t('RUNNER'), icon: 'ship' },
  { id: 'weapons', label: t('ARSENAL'), icon: 'railgun' },
  { id: 'spezial', label: t('SPEZIAL'), icon: 'nova' }, // 2.0 Phase 5: special abilities
  { id: 'skins', label: t('SKINS'), icon: 'palette' },
  { id: 'premium', label: t('PREMIUM'), icon: 'premium' },
];
const KIND_OF_TAB = { upgrades: 'upgrade', characters: 'character', weapons: 'weapon', spezial: 'ability', skins: 'skin', premium: 'product' };
const SOURCE_ICON = { pass: 'pass', premium: 'crown', starter: 'gift', achievement: 'trophy', mastery: 'medal', shop: 'credits', default: 'ship', product: 'premium' };
const PRODUCT_ICON = { noads: 'noads', starter: 'gift', bundle: 'gift', pass: 'crown', credits5k: 'credits', credits15k: 'credits', credits35k: 'credits', booster7: 'turbo', skinghost: 'palette', skinsolar: 'palette' };

let lastTab = 'upgrades'; // remembered for the session (module scope survives hide/show)

function pipsHtml(level, max, fresh) {
  let s = '<span class="vr-pips vr-srow-pips" aria-hidden="true">';
  for (let k = 1; k <= max; k++) s += k <= level ? (k === fresh ? '<i class="on new"></i>' : '<i class="on"></i>') : '<i></i>';
  return s + '</span>';
}

function barsHtml(c) {
  const bar = (label, v) => `<span class="vr-sbar"><span>${label}</span><i style="--v:${Math.round(v * 100) / 100}"><b></b></i></span>`;
  return `<span class="vr-char-bars is-mini">${bar(t('HP'), c.bars.hp)}${bar(t('Tempo'), c.bars.speed)}${bar(t('Kraft'), c.bars.power)}</span>`;
}

function upgradeRow(u, fresh) {
  const key = 'upgrade:' + u.id;
  const max = u.cost === null;
  const eff = max
    ? `<span class="vr-srow-eff is-max">${esc(u.effectNow)}</span>`
    : `<span class="vr-srow-eff"><span>${esc(u.effectNow)}</span>${icon('arrowRight', null, { glow: false })}<b>${esc(u.effectNext || '')}</b></span>`;
  return (
    `<div class="vr-srow k-upgrade${max ? ' is-max' : ''}" data-key="${esc(key)}" style="--c:${u.color};--c-rgb:${hexToRgb(u.color)}">` +
    `<span class="vr-srow-lead"><span class="vr-srow-ico">${icon(u.icon, u.color)}</span>${pipsHtml(u.level, u.maxLevel, fresh)}</span>` +
    '<div class="vr-srow-main">' +
    `<div class="vr-srow-top"><b class="vr-srow-name">${esc(u.name)}</b></div>` +
    (u.desc ? `<div class="vr-srow-desc">${esc(u.desc)}</div>` : '') +
    eff +
    '</div>' +
    `<div class="vr-srow-act">${priceHtml(key, u)}</div>` +
    '</div>'
  );
}

/** One effect line: 'Abklingzeit 14 s → 12,9 s' → now, arrow, the next value in bold; without an arrow the
 *  whole line is the next level's gain (bold) – or, at MAX, what this level does. */
function abilityEffHtml(text, max) {
  const i = text.indexOf(' → ');
  if (max) return `<span class="vr-ab-fx">${esc(text)}</span>`;
  if (i < 0) return `<span class="vr-ab-fx"><b>${esc(text)}</b></span>`;
  return `<span class="vr-ab-fx"><span>${esc(text.slice(0, i))}</span>${icon('arrowRight', null, { glow: false })}<b>${esc(text.slice(i + 3))}</b></span>`;
}

function abilityRow(a, fresh) {
  const key = 'ability:' + a.id;
  const max = a.cost === null;
  const eff = a.effects.length
    ? `<span class="vr-srow-eff vr-ab-eff${max ? ' is-max' : ''}">${a.effects.map((t) => abilityEffHtml(t, max)).join('')}</span>`
    : '';
  return (
    `<div class="vr-srow k-ability${max ? ' is-max' : ''}${a.locked ? ' is-locked' : ''}" data-key="${esc(key)}" style="--c:${a.color};--c-rgb:${hexToRgb(a.color)}">` +
    `<span class="vr-srow-lead"><span class="vr-srow-ico">${icon(hasIcon(a.icon) ? a.icon : 'star', a.color)}</span>${pipsHtml(a.level, a.maxLevel, fresh)}</span>` +
    '<div class="vr-srow-main">' +
    `<div class="vr-srow-top"><b class="vr-srow-name">${esc(a.name)}</b></div>` +
    (a.desc ? `<div class="vr-srow-desc">${esc(a.desc)}</div>` : '') +
    eff +
    '</div>' +
    (a.locked
      ? `<div class="vr-srow-act"><span class="vr-ab-lock">${icon('lock', null, { glow: false })}<small>${esc(a.lockText)}</small></span></div>`
      : `<div class="vr-srow-act">${priceHtml(key, a)}</div>`) +
    '</div>'
  );
}

function charRow(c) {
  const key = 'character:' + c.id;
  const sw = c.startWeapon;
  let act;
  if (!c.owned) act = priceHtml(key, c);
  else if (c.selected) act = `<span class="vr-state is-on">${icon('check', null, { glow: false })}<b>${t('AKTIV')}</b></span>`;
  else act = `<button type="button" class="vr-pick" data-select="${esc(c.id)}">${t('WÄHLEN')}</button>`;
  return (
    `<div class="vr-srow k-char${c.owned ? '' : ' is-locked'}${c.selected ? ' is-active' : ''}" data-key="${esc(key)}" style="--c:${c.color};--c-rgb:${hexToRgb(c.color)}">` +
    `<span class="vr-srow-ico is-ship">${icon('ship', c.color)}${c.owned ? '' : `<i class="vr-srow-lock">${icon('lock', null, { glow: false })}</i>`}</span>` +
    '<div class="vr-srow-main">' +
    `<div class="vr-srow-top"><b class="vr-srow-name">${esc(c.name)}</b>${c.title ? `<small class="vr-srow-sub">${esc(c.title)}</small>` : ''}</div>` +
    (c.desc ? `<div class="vr-srow-desc">${esc(c.desc)}</div>` : '') +
    '<div class="vr-srow-meta">' +
    (sw ? `<span class="vr-mini-chip" style="--w:${sw.color}">${icon(sw.icon, sw.color, { glow: false })}${esc(sw.name)}</span>` : '') +
    barsHtml(c) +
    '</div>' +
    '</div>' +
    `<div class="vr-srow-act">${act}</div>` +
    '</div>'
  );
}

/** One ARSENAL row (models.normWeapon); mastery part 2: w.mastery puts the mark I–X at the symbol. */
export function weaponRow(w) {
  const key = 'weapon:' + w.id;
  const evo = w.evolution;
  const recipe = evo
    ? `<div class="vr-recipe" style="--e:${evo.color};--e-rgb:${hexToRgb(evo.color)}">${icon(evo.icon, evo.color, { glow: false })}` +
      `<span>${
        evo.requires
          ? t('Evolution: {0} mit {1}', `<b>${esc(evo.name)}</b>`, `${icon(evo.requires.icon, evo.requires.color, { glow: false, cls: 'vr-recipe-req' })}<b>${esc(evo.requires.name)}</b>`)
          : t('Evolution: {0}', `<b>${esc(evo.name)}</b>`)
      }</span></div>`
    : '';
  const act = w.owned
    ? `<span class="vr-state is-on">${icon('check', null, { glow: false })}<b>${t('GEKAUFT')}</b></span>`
    : priceHtml(key, w);
  return (
    `<div class="vr-srow k-weapon${w.owned ? ' is-owned' : ''}" data-key="${esc(key)}" style="--c:${w.color};--c-rgb:${hexToRgb(w.color)}">` +
    `<span class="vr-srow-ico">${icon(w.icon, w.color)}${masteryMarkHtml(w.mastery)}</span>` +
    '<div class="vr-srow-main">' +
    `<div class="vr-srow-top"><b class="vr-srow-name">${esc(w.name)}</b></div>` +
    (w.desc ? `<div class="vr-srow-desc">${esc(w.desc)}</div>` : '') +
    recipe +
    (w.owned ? `<div class="vr-srow-note">${t('Erscheint jetzt als Level-up-Karte.')}</div>` : '') +
    '</div>' +
    `<div class="vr-srow-act">${act}</div>` +
    '</div>'
  );
}

/** Ship in the skin colour over a streak in its trail colour. */
export function swatchHtml(color, trail, cls = '') {
  return `<span class="vr-swatch${cls ? ' ' + cls : ''}" style="--s:${color};--t:${trail || color}">${icon('ship', color)}<i></i></span>`;
}

/**
 * 2.0: the store's price of a real-money skin's product (its PREMIUM entry); '' = no buy button (owned,
 * or not for sale right now: blocked, e.g. Play did not return it – never a guessed price).
 */
function skinProductPrice(d, pid) {
  const p = (d.premium || []).find((x) => x.id === pid);
  return p && !p.owned && !p.blocked ? p.price : '';
}

/** 2.2.1: the heading over a section of the SKINS list (escaped; the list scrolls, the heading with it). */
export function skinSectionHtml(text) {
  return `<div class="vr-shop-sec" role="heading" aria-level="3">${esc(text)}</div>`;
}

export function skinRow(s, fallbackColor, productPrice = '', busy = false, appOnly = false) {
  const key = 'skin:' + s.id;
  const color = s.color || fallbackColor;
  const trail = s.trail || color;
  // 2.0.4: the web demo sells no exclusive skin (opts.appOnly) – the row says where it is sold instead;
  // one bought there before stays owned and wearable
  const app = appOnly && !!s.product && !s.owned;
  let act;
  if (s.selected) act = `<span class="vr-state is-on">${icon('check', null, { glow: false })}<b>${t('AKTIV')}</b></span>`;
  else if (s.owned) act = `<button type="button" class="vr-pick" data-skin="${esc(s.id)}">${t('WÄHLEN')}</button>`;
  else if (s.cost !== null) act = priceHtml(key, s);
  else if (app) act = `<span class="vr-state is-lock" role="img" aria-label="${t('Nur in der Android-App')}">${icon('phone', null, { glow: false })}</span>`;
  // 2.0: a real-money skin – bought right here (the store asks for confirmation; busy meanwhile)
  else if (s.product && productPrice) act = `<button type="button" class="vr-money${busy ? ' is-busy' : ''}" data-product="${esc(s.product)}" aria-label="${t('{0} für {1} kaufen', esc(s.name), esc(productPrice))}"><b>${esc(productPrice)}</b></button>`;
  else act = `<span class="vr-state is-lock">${icon('lock', null, { glow: false })}</span>`;
  const src = app
    ? `<div class="vr-srow-src">${icon('phone', null, { glow: false })}<span>${t('Nur in der Android-App')}</span></div>`
    : !s.owned && s.sourceText
      ? `<div class="vr-srow-src">${icon(SOURCE_ICON[s.source] || 'star', null, { glow: false })}<span>${esc(s.sourceText)}</span></div>`
      : '';
  // 2.0: effect skins – the swatch hints the trail style / aura, a gold line names the effect;
  // 2.0.4: a skin with only a signature effect (Starter-Chrom, Hologramm) previews it, too
  const fxCls = s.fx || s.aura || s.sig ? `has-fx${s.fx ? ' fx-' + s.fx : ''}${s.aura ? ' has-aura' : ''}${s.sig ? ' sig-' + s.sig : ''}` : '';
  // 2.0.1: a real-money skin stands out – a running gold frame and the EXKLUSIV ribbon
  const excl = s.exclusive ? `<span class="vr-excl">${t('EXKLUSIV')}</span>` : '';
  return (
    `<div class="vr-srow k-skin${s.owned ? '' : ' is-locked'}${s.selected ? ' is-active' : ''}${s.exclusive ? ' is-exclusive' : ''}" data-key="${esc(key)}" style="--c:${color};--c-rgb:${hexToRgb(color)}${s.aura ? ';--a:' + s.aura : ''}">` +
    swatchHtml(color, trail, fxCls) +
    '<div class="vr-srow-main">' +
    `<div class="vr-srow-top"><b class="vr-srow-name">${esc(s.name)}</b>${excl}</div>` +
    (s.desc ? `<div class="vr-srow-desc">${esc(s.desc)}</div>` : '') +
    // 2.0.1: a hyphenated effect name ("Puls-Spur") never breaks at its hyphen
    (s.effectText ? `<div class="vr-srow-fx">${icon('sparkle', null, { glow: false })}<span>${esc(s.effectText).replace(/[A-Za-zÄÖÜäöüß]+-[A-Za-zÄÖÜäöüß]+/g, (w) => `<i class="vr-nobr">${w}</i>`)}</span></div>` : '') +
    // 2.1 (user decision 04.12.2026): four skins bring a bonus in the run – the card says which
    (s.bonusText ? `<div class="vr-srow-fx is-bonus">${icon('damage', null, { glow: false })}<span>${esc(s.bonusText)}</span></div>` : '') +
    src +
    '</div>' +
    `<div class="vr-srow-act">${act}</div>` +
    '</div>'
  );
}

export const OVERCLOCK_KEY = 'overclock:overclock';

/**
 * KERNBOOST (id overclock) – the credit sink at the end of the upgrades (stage 4, 2.0: capped at maxLevel 25).
 * Locked: the goal and the way there; unlocked: "Stufe n/25", the run's real damage multiplier now → after the
 * next level (meta/views totalText / nextText: 'Schaden ×1,78 → ×1,80'), price (MAX at maxLevel). Never in the
 * daily (no meta there).
 */
/** Name, text, icon and colour of the card: the model's (meta/views), else CONFIG / German defaults. */
function overclockLook(o) {
  const info = overclockInfo();
  const color = o.color || info.color;
  return {
    name: o.name || info.name,
    desc: o.desc || info.desc,
    icon: hasIcon(o.icon) ? o.icon : info.icon,
    style: `--c:${color};--c-rgb:${hexToRgb(color)}`,
  };
}

function overclockRow(o, fresh) {
  const info = overclockLook(o);
  const name = esc(info.name.toUpperCase());
  const ico = `<span class="vr-srow-ico vr-oc-ico">${icon(info.icon, null)}${o.unlocked ? '' : `<i class="vr-srow-lock">${icon('lock', null, { glow: false })}</i>`}</span>`;
  if (!o.unlocked) {
    const frac = o.need && o.need.total > 0 ? o.need.done / o.need.total : 0;
    return (
      `<div class="vr-srow vr-oc is-locked" data-key="${OVERCLOCK_KEY}" style="${info.style}">` +
      ico +
      '<div class="vr-srow-main">' +
      // 2.0: capped (CONFIG.shop.overclock.maxLevel 25) – no longer "endless"
      `<div class="vr-srow-top"><b class="vr-srow-name">${name}</b><small class="vr-srow-sub">${t('Bis Stufe {0}', fmtInt(o.maxLevel))}</small></div>` +
      `<div class="vr-srow-desc">${t('{0} – bis Stufe {1}.', esc(info.desc), fmtInt(o.maxLevel))}</div>` +
      (o.needText || o.need
        ? `<div class="vr-oc-need"><span>${icon('lock', null, { glow: false })}${esc(o.needText || t('Alle Upgrades auf Max: {0}/{1}', o.need.done, o.need.total))}</span>` +
          `<i class="vr-oc-bar" aria-hidden="true"><b style="--v:${Math.round(frac * 1000) / 1000}"></b></i></div>`
        : '') +
      // 2.0.4 (the user's question of 04.12.2026): the rule for later updates – whoever unlocked it keeps it
      // (profile.overclockOpen, a bought level), a new upgrade only counts for players who never had it
      `<div class="vr-oc-keep">${t('Einmal freigeschaltet, immer freigeschaltet – auch wenn neue Upgrades kommen.')}</div>` +
      '</div>' +
      `<div class="vr-srow-act"><span class="vr-state is-lock">${icon('lock', null, { glow: false })}</span></div>` +
      '</div>'
    );
  }
  const max = o.cost === null;
  // "jetzt → nächste Stufe" like every upgrade row; without nextText the total alone
  const eff = o.nextText
    ? `<span class="vr-srow-eff vr-oc-total"><span>${esc(o.totalText || '–')}</span>${icon('arrowRight', null, { glow: false })}<b>${esc(o.nextText)}</b></span>`
    : o.totalText
      ? `<span class="vr-srow-eff vr-oc-total"><span>${t('Gesamt')}</span><b>${esc(o.totalText)}</b></span>`
      : '';
  // 2.0: capped at maxLevel (25) – the row says how far it goes ("Stufe 24/25"), no longer "endless"
  const levelText = t('Stufe {0}/{1}', fmtInt(o.level), fmtInt(o.maxLevel));
  return (
    `<div class="vr-srow vr-oc${max ? ' is-max' : ''}${fresh ? ' is-up' : ''}" data-key="${OVERCLOCK_KEY}" style="${info.style}">` +
    `<span class="vr-srow-lead">${ico}<span class="vr-oc-lv" aria-label="${levelText}"><b>${fmtInt(o.level)}</b></span></span>` +
    '<div class="vr-srow-main">' +
    `<div class="vr-srow-top"><b class="vr-srow-name">${name}</b></div>` +
    `<div class="vr-srow-desc">${esc(info.desc)}</div>` +
    eff +
    `<div class="vr-oc-note"><span>${levelText}</span><span>${t('Gilt nicht in der Daily')}</span></div>` +
    '</div>' +
    `<div class="vr-srow-act">${priceHtml(OVERCLOCK_KEY, o)}</div>` +
    '</div>'
  );
}

export function productRow(p, busy, demo = true, appOnly = false) {
  const key = 'product:' + p.id;
  // 2.0: not for sale right now (meta/views productBlock: the booster's days would be cut, the store did
  // not return it) – no buy button, blockedText says why and when. 2.0 audit (web demo): credit packs and
  // the booster are sold in the Android app only – a free test purchase could be repeated without limit
  // (services/purchases.js); the row says so, no buy button
  const app = appOnly && !p.owned;
  const act = p.owned
    ? `<span class="vr-state is-on">${icon('check', null, { glow: false })}<b>${esc(p.ownedText || t('GEKAUFT'))}</b></span>`
    : app
      ? `<span class="vr-state is-lock" role="img" aria-label="${t('Nur in der Android-App')}">${icon('phone', null, { glow: false })}</span>`
      : p.blocked
        ? `<span class="vr-state is-lock">${icon('lock', null, { glow: false })}</span>`
        : `<button type="button" class="vr-money${busy ? ' is-busy' : ''}" data-product="${esc(p.id)}" aria-label="${t('{0} für {1} kaufen', esc(p.name), esc(p.price || t('Preis')))}${demo ? ' ' + t('(Testkauf)') : ''}">` +
          `<b>${esc(p.price || t('KAUFEN'))}</b></button>`;
  return (
    `<div class="vr-srow k-prod${p.owned ? ' is-owned' : ''}" data-key="${esc(key)}" style="--c:#ffd23f;--c-rgb:255, 210, 63">` +
    `<span class="vr-srow-ico">${icon(PRODUCT_ICON[p.id] || 'premium', '#ffd23f')}</span>` +
    '<div class="vr-srow-main">' +
    `<div class="vr-srow-top"><b class="vr-srow-name">${esc(p.name)}</b></div>` +
    (p.desc ? `<div class="vr-srow-desc">${esc(p.desc)}</div>` : '') +
    (app ? `<div class="vr-srow-valid">${icon('phone', null, { glow: false })}<span>${t('Nur in der Android-App')}</span></div>` : '') +
    // the pass: which season and how long it runs (a static fact, never a ticking timer) and, in
    // the last days of a season, what a pass bought now still brings
    (p.validText ? `<div class="vr-srow-valid">${icon('clock', null, { glow: false })}<span>${esc(p.validText)}</span></div>` : '') +
    (p.lateText && !p.owned ? `<div class="vr-srow-late">${esc(p.lateText)}</div>` : '') +
    (p.blocked && !p.owned && p.blockedText ? `<div class="vr-srow-late">${esc(p.blockedText)}</div>` : '') +
    '</div>' +
    `<div class="vr-srow-act">${act}</div>` +
    '</div>'
  );
}

export function createShop(layer, ctx) {
  const root = h('div', 'vr-screen vr-shop');
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-label', t('Shop'));
  root.hidden = true;
  layer.appendChild(root);

  let open = false;
  let opts = {};
  let armedAt = 0;
  let leaveTimer = 0;
  let snackTimer = 0;
  let tab = lastTab;
  let data = { credits: 0, upgrades: [], characters: [], weapons: [], abilities: null, skins: null, premium: null, overclock: null };
  let tabs = ALL_TABS.slice(0, 3);
  let listSig = '';
  let tabsSig = '';
  let walletCount = null;
  let inBuy = false;
  let updatedInBuy = false;
  let flip = false;
  const flashedAt = new Map();
  const busyProducts = new Set();
  let el = {};

  const buy = createBuyControl(root, {
    credits: () => data.credits,
    confirm: (key, btn) => purchase(key, btn),
    sfx: (name) => ctx.sfx(name),
  });

  function normalize(m) {
    const src = m && typeof m === 'object' ? m : {};
    const upgrades = Array.isArray(src.upgrades) ? src.upgrades.map(normUpgrade) : [];
    return {
      credits: Math.max(0, Math.floor(num(src.credits))),
      upgrades,
      characters: Array.isArray(src.characters) ? src.characters.map(normChar) : [],
      weapons: Array.isArray(src.weapons) ? src.weapons.map(normWeapon) : [],
      abilities: Array.isArray(src.abilities) ? src.abilities.map(normAbility) : null, // 2.0; null: no SPEZIAL tab
      skins: Array.isArray(src.skins) ? src.skins.map(normSkin) : null, // null: a stage-2 model (no tab)
      premium: Array.isArray(src.premium) ? src.premium.map(normProduct) : null,
      overclock: normOverclock(src.overclock, upgrades), // stage 4; null: no card
    };
  }

  /** Tabs this model fills: the stage-2 three plus SPEZIAL / SKINS / PREMIUM when present. */
  function tabsOf(d) {
    return ALL_TABS.filter((t) => {
      if (t.id === 'spezial') return !!(d.abilities && d.abilities.length);
      if (t.id === 'skins') return !!(d.skins && d.skins.length);
      if (t.id === 'premium') return !!(d.premium && d.premium.length);
      return true;
    });
  }

  /** Colour of the runner a "Werkslack" (default) skin shows. */
  function runnerColor() {
    const c = data.characters.find((x) => x.selected) || data.characters[0];
    return c ? c.color : '#3ef6ff';
  }

  function sigOf(d, t) {
    let s = t + '|';
    if (t === 'upgrades') {
      for (const u of d.upgrades) s += `${u.id}:${u.level}:${u.cost}:${u.affordable ? 1 : 0}:${u.effectNow}:${u.effectNext}|`;
      const o = d.overclock;
      if (o) s += `oc:${o.unlocked ? 1 : 0}:${o.level}:${o.maxLevel}:${o.cost}:${o.affordable ? 1 : 0}:${o.totalText}:${o.nextText}:${o.needText}:${o.need ? o.need.done + '/' + o.need.total : ''}:${o.name}:${o.desc}:${o.icon}:${o.color}|`;
    }
    else if (t === 'characters') for (const c of d.characters) s += `${c.id}:${c.owned ? 1 : 0}${c.selected ? 1 : 0}${c.affordable ? 1 : 0}:${c.cost}|`;
    else if (t === 'weapons') for (const w of d.weapons) s += `${w.id}:${w.owned ? 1 : 0}${w.affordable ? 1 : 0}:${w.cost}|`;
    else if (t === 'spezial') for (const a of d.abilities || []) s += `${a.id}:${a.level}/${a.maxLevel}:${a.cost}:${a.affordable ? 1 : 0}:${a.locked ? 1 : 0}:${a.effects.join('/')}:${a.name}:${a.icon}:${a.color}|`;
    else if (t === 'skins') {
      s += runnerColor() + '|';
      // 2.0: with a real-money skin's store price – the row gets its buy button when Play answers late
      // 2.2.1: with its section and heading (a new heading redraws the list)
      for (const k of d.skins || []) s += `${k.id}:${k.owned ? 1 : 0}${k.selected ? 1 : 0}${k.affordable ? 1 : 0}:${k.cost}:${k.sourceText}:${k.color}:${k.trail}:${k.section}:${k.sectionText}:${k.product ? skinProductPrice(d, k.product) : ''}|`;
    } else for (const p of d.premium || []) s += `${p.id}:${p.owned ? 1 : 0}:${p.price}:${p.ownedText}:${p.validText}:${p.lateText}:${p.blocked ? 1 : 0}:${p.blockedText}:${busyProducts.has(p.id) ? 1 : 0}|`;
    return s;
  }

  function buyable(t) {
    if (t === 'upgrades') return data.upgrades.some((u) => u.cost !== null && u.affordable) || !!(data.overclock && data.overclock.affordable);
    if (t === 'characters') return data.characters.some((c) => !c.owned && c.affordable);
    if (t === 'weapons') return data.weapons.some((w) => !w.owned && w.affordable);
    if (t === 'spezial') return !!data.abilities && data.abilities.some((a) => a.cost !== null && a.affordable);
    if (t === 'skins') return !!data.skins && data.skins.some((s) => !s.owned && s.cost !== null && s.affordable);
    return false; // never a dot on real-money items
  }

  // --- rendering -----------------------------------------------------------------------------

  function renderTabs() {
    const sig = tabs.map((t) => t.id).join(',');
    if (sig !== tabsSig) {
      tabsSig = sig;
      el.nav.innerHTML = tabs
        .map(
          (t) =>
            `<button type="button" role="tab" class="vr-tab" data-tab="${t.id}">${icon(t.icon, null, { glow: false })}<span>${t.label}</span><i class="vr-tab-dot" aria-hidden="true"></i></button>`,
        )
        .join('');
      el.nav.style.setProperty('--n', String(tabs.length));
      el.nav.classList.toggle('is-many', tabs.length > 3);
      el.tabs = Array.from(el.nav.querySelectorAll('.vr-tab'));
    }
    for (const b of el.tabs) {
      const id = b.getAttribute('data-tab');
      const on = id === tab;
      b.setAttribute('aria-selected', String(on));
      b.classList.toggle('is-on', on);
      b.classList.toggle('has-dot', buyable(id));
    }
  }

  function renderList(fresh) {
    const f = fresh || {};
    let html = '';
    if (tab === 'upgrades') {
      for (const u of data.upgrades) html += upgradeRow(u, f['upgrade:' + u.id] || 0);
      if (data.overclock) html += overclockRow(data.overclock, !!f[OVERCLOCK_KEY]);
    } else if (tab === 'characters') for (const c of data.characters) html += charRow(c);
    else if (tab === 'weapons') for (const w of data.weapons) html += weaponRow(w);
    else if (tab === 'spezial') for (const a of data.abilities || []) html += abilityRow(a, f['ability:' + a.id] || 0);
    else if (tab === 'skins') {
      // 2.0: real-money skins show the store's price (the PREMIUM entry), bought from here too; 2.0.4: the
      // web demo's app-only ones say so instead
      const appOnly = Array.isArray(opts.appOnly) ? opts.appOnly : [];
      // 2.2.1 (PLAN-2.3 E): a heading where a section begins – Shop · Battle Pass · Erfolge · Meisterschaft ·
      // Exklusiv · Mit Bonus (Werkslack on top has none; neither has a model without sections)
      let section = null;
      for (const s of data.skins || []) {
        if (s.section !== section) {
          section = s.section;
          if (s.sectionText) html += skinSectionHtml(s.sectionText);
        }
        html += skinRow(s, runnerColor(), s.product ? skinProductPrice(data, s.product) : '', !!s.product && busyProducts.has(s.product), !!s.product && appOnly.includes(s.product));
      }
    }
    else {
      const appOnly = Array.isArray(opts.appOnly) ? opts.appOnly : [];
      for (const p of data.premium || []) html += productRow(p, busyProducts.has(p.id), opts.demo !== false, appOnly.includes(p.id));
    }
    if (!html) html = `<div class="vr-shop-empty">${t('Hier gibt es noch nichts.')}</div>`;
    else if (tab === 'weapons') {
      html += `<div class="vr-shop-hint">${icon('info', null, { glow: false })}<span>${t('Gekaufte Waffen kommen im Run als Level-up-Karte.')}</span></div>`;
    } else if (tab === 'spezial') {
      html +=
        // 2.0: three special attacks for the bosses of zones 1–3 (CONFIG.abilities unlockZone) – TEMPEST unlocks none
        `<div class="vr-shop-hint">${icon('info', null, { glow: false })}<span>${t('Die Bosse der ersten drei Zonen schalten je eine Spezialattacke frei – im Run löst du sie mit den Knöpfen unten aus.')} ` +
        `${t('In der Daily spielen alle mit Stufe 1.')}</span></div>`;
    } else if (tab === 'characters') {
      html += `<div class="vr-shop-hint">${icon('info', null, { glow: false })}<span>${t('Jeder Runner startet mit eigener Waffe und eigenen Werten.')}</span></div>`;
    } else if (tab === 'skins') {
      html += `<div class="vr-shop-hint">${icon('info', null, { glow: false })}<span>${t('Skins geben Schiff und Spur eine neue Farbe. Steht ein Bonus auf der Karte, gilt er im Run, solange du den Skin trägst – nicht in der Daily.')}</span></div>`;
    } else if (tab === 'premium') {
      // 2.0: the web demo's mock purchases say so; the app sells for real through Google Play. 2.0 audit:
      // what really comes back – the pass for the season it was bought in (Play keeps it acknowledged
      // until that season is over), the bundle as its two parts, packs and booster never (consumed)
      const restore = t('Werbefrei, Starterpaket, gekaufte Skins und den Pass der laufenden Saison holst du in den Einstellungen zurück („Käufe wiederherstellen“).');
      html +=
        opts.demo === false
          ? `<div class="vr-shop-hint">${icon('info', null, { glow: false })}<span>${t('Preise inkl. MwSt. · bezahlt wird über Google Play.')} ` +
            `${t('Credits kommen sofort aufs Konto.')} ${restore}</span></div>`
          : `<div class="vr-shop-hint is-demo">${icon('info', null, { glow: false })}<span>${t('Demo-Version: Käufe sind Testkäufe – es wird nichts berechnet.')} ` +
            `${restore}</span></div>`;
    }
    el.list.innerHTML = html;
    el.list.setAttribute('aria-label', (ALL_TABS.find((t) => t.id === tab) || ALL_TABS[0]).label);
    listSig = sigOf(data, tab);
    buy.restore(el.list);
  }

  function render() {
    root.className = 'vr-screen vr-shop';
    root.innerHTML =
      '<div class="vr-backdrop" aria-hidden="true"></div>' +
      '<div class="vr-shop-in">' +
      '<header class="vr-shop-head">' +
      `<h2 class="vr-shop-title">${icon('shop')}<span>${t('SHOP')}</span></h2>` +
      `<div class="vr-wallet" title="${t('Credits')}">${icon('credits')}<b></b></div>` +
      '</header>' +
      '<nav class="vr-tabs" role="tablist"></nav>' +
      '<div class="vr-shop-list" role="tabpanel"></div>' +
      '<div class="vr-snack" role="status" aria-live="polite"></div>' +
      '<footer class="vr-shop-foot">' +
      `<button type="button" class="vr-btn vr-btn-ghost vr-btn-big vr-btn-back" data-act="close">${icon('arrowLeft')}<span>${t('ZURÜCK')}</span></button>` +
      '</footer>' +
      '</div>';
    el = {
      wallet: root.querySelector('.vr-wallet'),
      nav: root.querySelector('.vr-tabs'),
      tabs: [],
      list: root.querySelector('.vr-shop-list'),
      snack: root.querySelector('.vr-snack'),
    };
    tabsSig = '';
    walletCount = createCountUp(root.querySelector('.vr-wallet b').appendChild(document.createTextNode('')), 600);
    walletCount.set(data.credits, false);
    renderTabs();
    renderList();
  }

  // --- feedback ------------------------------------------------------------------------------

  function snack(text, kind, ic) {
    if (!el.snack) return;
    clearTimer(snackTimer);
    el.snack.className = 'vr-snack is-on k-' + (kind || 'good') + (flip ? ' re-a' : ' re-b');
    flip = !flip;
    el.snack.innerHTML = `${icon(ic || 'check', null, { glow: false })}<span>${esc(text)}</span>`;
    snackTimer = setTimer(() => {
      if (el.snack) el.snack.classList.remove('is-on');
    }, SNACK_MS);
  }

  function rowOf(key) {
    return el.list ? el.list.querySelector(`.vr-srow[data-key="${CSS.escape(key)}"]`) : null;
  }

  function flashRow(key) {
    const row = rowOf(key);
    if (!row) return;
    row.classList.remove('is-bought');
    // restart the one-shot animation on fresh markup or via a forced style flush on reuse
    void row.offsetWidth;
    row.classList.add('is-bought');
  }

  /** Success feedback for `key` (deduped: diff and onBuy result may both report it). */
  function celebrate(key, text, ic) {
    const t = now();
    if (t - (flashedAt.get(key) || -1e9) < FLASH_DEDUPE_MS) return;
    flashedAt.set(key, t);
    flashRow(key);
    snack(text, 'good', ic);
  }

  function itemText(key, d) {
    const [kind, id] = [key.slice(0, key.indexOf(':')), key.slice(key.indexOf(':') + 1)];
    if (kind === 'upgrade') {
      const u = d.upgrades.find((x) => x.id === id);
      return u ? { text: u.level >= u.maxLevel ? t('{0} – MAX', u.name) : t('{0} – Stufe {1}', u.name, u.level), icon: u.icon } : null;
    }
    if (kind === 'ability') {
      const a = (d.abilities || []).find((x) => x.id === id);
      return a ? { text: a.level >= a.maxLevel ? t('{0} – MAX', a.name) : t('{0} – Stufe {1}', a.name, fmtInt(a.level)), icon: hasIcon(a.icon) ? a.icon : 'star' } : null;
    }
    if (kind === 'character') {
      const c = d.characters.find((x) => x.id === id);
      return c ? { text: t('{0} freigeschaltet', c.name), icon: 'ship' } : null;
    }
    if (kind === 'skin') {
      const s = (d.skins || []).find((x) => x.id === id);
      return s ? { text: t('Skin {0} freigeschaltet', s.name), icon: 'palette' } : null;
    }
    if (kind === 'product') {
      const p = (d.premium || []).find((x) => x.id === id);
      if (!p) return null;
      return { text: id === 'noads' ? t('Werbefrei aktiv – danke!') : t('{0} gekauft – danke!', p.name), icon: PRODUCT_ICON[id] || 'premium' };
    }
    if (kind === 'overclock') {
      const o = d.overclock;
      if (!o) return null;
      const info = overclockLook(o);
      return { text: o.level >= o.maxLevel ? t('{0} – MAX', info.name) : t('{0} – Stufe {1}', info.name, fmtInt(o.level)), icon: info.icon };
    }
    const w = d.weapons.find((x) => x.id === id);
    return w ? { text: t('{0} im Arsenal', w.name), icon: w.icon } : null;
  }

  function purchase(key, btn) {
    const i = key.indexOf(':');
    const kind = key.slice(0, i);
    const id = key.slice(i + 1);
    if (typeof opts.onBuy !== 'function') return;
    let res;
    inBuy = true;
    updatedInBuy = false;
    try {
      // KERNBOOST has no id: onBuy('overclock') (meta/shop.buy(profile, 'overclock'))
      res = kind === 'overclock' ? opts.onBuy('overclock') : opts.onBuy(kind, id);
    } finally {
      inBuy = false;
    }
    const fail = res === false || (res && typeof res === 'object' && res.ok === false);
    const ok = res === true || (res && typeof res === 'object' && res.ok === true);
    ctx.sfx(fail ? 'error' : 'buy');
    if (fail) {
      const reason = res && res.reason;
      const b = rowOf(key)?.querySelector('.vr-price') || btn;
      if (reason === 'credits' && b && b.isConnected) {
        b.classList.add('is-poor');
        if (res.cost != null) b.setAttribute('data-cost', String(res.cost));
        buy.miss(b);
      } else if (reason === 'max' || reason === 'owned') snack(kind === 'skin' ? t('Skin schon in deiner Sammlung') : t('Bereits auf maximaler Stufe'), 'warn', 'warn');
      else snack(t('Kauf nicht möglich'), 'warn', 'warn');
      return;
    }
    if (ok && !updatedInBuy) {
      const info = itemText(key, data);
      celebrate(key, info ? info.text : t('Gekauft'), info ? info.icon : 'check');
    }
  }

  /** PREMIUM: one tap → onBuyProduct(id); the store (or the demo dialog) asks for confirmation. */
  function buyProduct(id, btn) {
    if (busyProducts.has(id) || typeof opts.onBuyProduct !== 'function') return;
    const res = opts.onBuyProduct(id);
    if (!isThenable(res)) {
      if (isFailure(res)) snack(t('Kauf nicht möglich'), 'warn', 'warn');
      return;
    }
    busyProducts.add(id);
    if (btn) btn.classList.add('is-busy');
    const done = (v) => {
      busyProducts.delete(id);
      if (!open) return;
      if (tab === 'premium') renderList();
      // 2.0 audit: the SKINS tab's price button leaves its busy state too (a cancelled skin purchase
      // left it dimmed and untappable) – in place, so a skin just bought keeps its celebration
      else if (tab === 'skins' && el.list) {
        for (const b of el.list.querySelectorAll('.vr-money.is-busy')) if (b.getAttribute('data-product') === id) b.classList.remove('is-busy');
      }
      if (!isFailure(v)) return;
      // main.js names what happened (v.note: payment pending, already owned, no connection to Google
      // Play, not for sale right now …) – only a cancellation is „Kauf abgebrochen“; without a note a
      // pending payment says nothing here (a toast follows)
      const n = v && typeof v === 'object' && v.note && typeof v.note.text === 'string' && v.note.text ? v.note : null;
      if (n) snack(n.text, n.kind === 'good' ? 'good' : 'warn', n.icon || 'info');
      else if (!(v && v.error === 'pending')) snack(t('Kauf abgebrochen'), 'warn', 'info');
    };
    res.then(done, () => done(false));
  }

  // --- public --------------------------------------------------------------------------------

  function show(model, o) {
    if (open) {
      if (o && typeof o === 'object') opts = o;
      update(model);
      return;
    }
    opts = o && typeof o === 'object' ? o : {};
    data = normalize(model);
    tabs = tabsOf(data);
    const want = opts.tab && KIND_OF_TAB[opts.tab] ? opts.tab : lastTab;
    tab = tabs.some((t) => t.id === want) ? want : 'upgrades';
    clearTimer(leaveTimer);
    clearTimer(snackTimer);
    buy.reset();
    flashedAt.clear();
    busyProducts.clear();
    render();
    root.hidden = false;
    open = true;
    armedAt = now() + (Number.isFinite(opts.armMs) ? opts.armMs : ARM_MS);
    ctx.changed();
  }

  function update(model) {
    if (!open) return;
    if (inBuy) updatedInBuy = true;
    const prev = data;
    data = normalize(model);
    tabs = tabsOf(data);
    if (!tabs.some((t) => t.id === tab)) tab = 'upgrades';

    // What improved since the last model → success feedback after the re-render.
    const wins = [];
    const fresh = {};
    for (const u of data.upgrades) {
      const p = prev.upgrades.find((x) => x.id === u.id);
      if (p && u.level > p.level) {
        wins.push('upgrade:' + u.id);
        fresh['upgrade:' + u.id] = u.level;
      }
    }
    for (const a of data.abilities || []) {
      const p = (prev.abilities || []).find((x) => x.id === a.id);
      if (p && a.level > p.level) {
        wins.push('ability:' + a.id);
        fresh['ability:' + a.id] = a.level;
      }
    }
    for (const c of data.characters) {
      const p = prev.characters.find((x) => x.id === c.id);
      if (p && c.owned && !p.owned) wins.push('character:' + c.id);
    }
    for (const w of data.weapons) {
      const p = prev.weapons.find((x) => x.id === w.id);
      if (p && w.owned && !p.owned) wins.push('weapon:' + w.id);
    }
    let skinPicked = null;
    for (const s of data.skins || []) {
      const p = (prev.skins || []).find((x) => x.id === s.id);
      if (p && s.owned && !p.owned) wins.push('skin:' + s.id);
      else if (p && s.selected && !p.selected) skinPicked = s;
    }
    for (const pr of data.premium || []) {
      const p = (prev.premium || []).find((x) => x.id === pr.id);
      if (p && pr.owned && !p.owned) {
        busyProducts.delete(pr.id);
        wins.push('product:' + pr.id);
      }
    }
    if (data.overclock && prev.overclock && data.overclock.unlocked && prev.overclock.unlocked && data.overclock.level > prev.overclock.level) {
      wins.push(OVERCLOCK_KEY);
      fresh[OVERCLOCK_KEY] = data.overclock.level;
    }

    if (walletCount && data.credits !== walletCount.value) {
      walletCount.set(data.credits);
      el.wallet.classList.remove('pop-a', 'pop-b');
      el.wallet.classList.add(flip ? 'pop-a' : 'pop-b');
      flip = !flip;
    }
    renderTabs();
    if (sigOf(data, tab) !== listSig) renderList(fresh);
    for (const key of wins) {
      const info = itemText(key, data);
      if (info) celebrate(key, info.text, info.icon);
    }
    if (skinPicked && !wins.length) celebrate('skin:' + skinPicked.id, t('Skin aktiv: {0}', skinPicked.name), 'palette');
  }

  function hide() {
    if (!open) return;
    open = false;
    buy.reset();
    clearTimer(snackTimer);
    if (walletCount) walletCount.stop();
    root.classList.add('is-leaving');
    clearTimer(leaveTimer);
    leaveTimer = setTimer(() => {
      if (open) return;
      root.hidden = true;
      root.textContent = '';
      el = {};
    }, LEAVE_MS);
    ctx.changed();
  }

  function closeAction() {
    if (!open) return;
    const cb = opts.onClose;
    ctx.sfx('close');
    hide();
    if (typeof cb === 'function') cb();
  }

  function setTab(id) {
    if (!tabs.some((t) => t.id === id) || id === tab || !open) return;
    ctx.sfx('tap');
    tab = id;
    lastTab = id;
    buy.disarm();
    renderTabs();
    renderList();
    el.list.scrollTop = 0;
  }

  root.addEventListener('click', (e) => {
    if (!open || now() < armedAt) return;
    const b = e.target.closest('button');
    if (!b || !root.contains(b)) return;
    if (buy.tap(b)) return;
    buy.disarm();
    const t = b.getAttribute('data-tab');
    if (t) {
      if (t === tab) ctx.sfx('tap'); // the open tab: a press without a change
      return setTab(t);
    }
    if (b.getAttribute('data-act') === 'close') return closeAction();
    ctx.sfx('tap'); // WÄHLEN (runner / skin), real-money buttons (the store dialog follows)
    const sel = b.getAttribute('data-select');
    if (sel) {
      if (typeof opts.onSelectCharacter === 'function') opts.onSelectCharacter(sel);
      return;
    }
    const skin = b.getAttribute('data-skin');
    if (skin) {
      if (typeof opts.onSelectSkin === 'function') opts.onSelectSkin(skin);
      return;
    }
    const product = b.getAttribute('data-product');
    if (product) return buyProduct(product, b);
  });
  root.addEventListener('contextmenu', (e) => e.preventDefault());

  function onKey(e) {
    if (!open) return false;
    if (e.key === 'Escape' || e.key === 'Backspace') {
      if (!e.repeat) closeAction();
      return true;
    }
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      const i = Math.max(0, tabs.findIndex((t) => t.id === tab));
      const n = tabs.length;
      setTab(tabs[(i + (e.key === 'ArrowLeft' ? n - 1 : 1)) % n].id);
      return true;
    }
    return false;
  }

  return {
    show,
    update,
    hide,
    back: () => (open ? (closeAction(), true) : false),
    isOpen: () => open,
    onKey,
    get tab() {
      return tab;
    },
  };
}
