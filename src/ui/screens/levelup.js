// Level-up screen: "LEVEL UP" + "Stufe N", up to three cards flying in staggered, optional
// reroll button and a strip with the current build (weapons + passives).
//
// Mobile safety:
//  - taps are ignored for ARM_MS after the cards appear (the steering thumb is often still
//    on the glass or re-touches right away),
//  - a pick needs pointerdown AND pointerup on the same card (sliding off cancels),
//  - the chosen card plays a short confirm animation, then onPick(index) fires.
// Desktop: keys 1/2/3 pick, R rerolls; focused cards also react to Enter/Space.
// Stage 2: opts.title (e.g. "TRUHE" for a boss chest) shows the gold loot variant
// (opts.icon, default 'chest'; opts.subtitle, default "Wähle deine Beute").
//
// Flow: after onPick the screen closes itself unless showLevelUp() is called again during
// (or right after) the callback, e.g. for the next queued level-up; that re-renders instead.
// Stage 3: without rerolls, opts.onAdReroll + opts.adRerollsLeft > 0 show "GRATIS NEU MISCHEN ▶"
// (rewarded ad; opts.noAds drops the play icon). onAdReroll() may return a Promise: the button
// and the cards wait until it settles or main.js deals new cards (showLevelUp after
// grantRerolls + rerollChoices). Pass onAdReroll only when the offer can change.
// 2.0 Phase 6: every card shows its numbers from CONFIG (data.cardStats) as chips under the level row –
// a weapon what its next level(s) change ("Schaden 15 → 20", ≤ 3, a chest jump ≤ 4), a new weapon its
// values, a passive its bonus before → after (≤ 2), an evolution what it adds (≤ 2), heal / credits the
// HP / run credits before → after. 2.0 QA: weapon numbers as the player fires them (× world.stats: runner,
// shop upgrades, Kernboost, passives); a weapon or passive card with chips says what the item does instead
// of its level text. 2.0.1: on a short phone an upgrade with three or more chips keeps them all and drops
// that text (.keep-stats) – every change of a pick stays on its card.
// Mastery part 2 (ARCHITECTURE §35): opts.weaponMarks (views.weaponMarksModel(profile), main.js) puts the
// weapon's mastery mark I–X at the symbol of a weapon card (new weapon, weapon level, evolution – its base
// weapon's mark); passives and bonus cards never carry one. Cosmetic, in the daily too.

import { icon } from '../icons.js';
import { esc, h, hexToRgb, isPrimaryPress, isThenable, masteryMarkHtml, masteryMarkLabel, nbsp, now, pointInside, safeColor } from '../dom.js';
import { normWeaponMarks } from '../models.js';
import {
  cardStats,
  evolutionBase,
  evolutionOf,
  itemColor,
  itemIcon,
  itemName,
  kindColor,
  maxLevelOf,
  passiveDesc,
  passiveSlots,
  weaponDesc,
} from '../data.js';
import { clearTimer, setTimer } from '../../core/timers.js';
import { t } from '../../core/i18n.js';

const ARM_MS = 450;
const KEY_ARM_MS = 220;
const CONFIRM_MS = 150;
const LEAVE_MS = 240;
const GOLD = '#ffd23f';
// Stage 4: the cards fly in within CARDS_IN_MS in total (css .vr-card-slot: 240 ms each, staggered
// over at most STAGGER_MS) – transform/opacity only; the tap guard (ARM_MS) is unchanged.
export const CARD_IN_MS = 240;
const STAGGER_MS = 100;
export const CARDS_IN_MS = CARD_IN_MS + STAGGER_MS;

/** Fly-in delay of card `i` of `n`: spread over STAGGER_MS, at most 55 ms apart. */
function cardDelay(i, n) {
  if (n <= 1) return 0;
  return i * Math.min(55, Math.floor(STAGGER_MS / (n - 1)));
}

const TYPE_LABEL = {
  weapon: t('NEUE WAFFE'),
  upgrade: t('UPGRADE'),
  passive: t('PASSIV'),
  evolution: t('EVOLUTION'),
  heal: t('BONUS'),
  credits: t('BONUS'),
};
const RARITY_LABEL = { rare: t('SELTEN'), epic: t('EPISCH'), legendary: t('LEGENDÄR') };
const RARITIES = new Set(['common', 'rare', 'epic', 'legendary']);

function signature(list) {
  let s = '';
  for (let i = 0; i < list.length; i++) {
    const c = list[i];
    s += c ? `${c.kind}:${c.id}:${c.level}|` : 'x|';
  }
  return s;
}

/** Level pips: owned levels (1..from) lit, the levels this card adds (from+1..level) highlighted. */
function pipsHtml(level, max, from) {
  let s = '<span class="vr-pips" aria-hidden="true">';
  for (let k = 1; k <= max; k++) s += k <= from ? '<i class="on"></i>' : k <= level ? '<i class="new"></i>' : '<i></i>';
  return s + '</span>';
}

function levelHtml(c, kind) {
  if (kind === 'heal' || kind === 'credits') return '';
  if (kind === 'evolution') {
    const base = (c && typeof c.weaponId === 'string' && c.weaponId) || evolutionBase(c && c.id);
    const req = base ? evolutionOf(base)?.requires : '';
    if (!base) return `<span class="vr-card-lvl is-evo"><span class="vr-lvtext">${t('MAX-STUFE · ENTWICKELT')}</span></span>`;
    let mix = `${icon(itemIcon(base), itemColor(base), { glow: false })}<span>${esc(itemName(base))}</span>`;
    if (req) mix += `<i>+</i>${icon(itemIcon(req), itemColor(req), { glow: false })}<span>${esc(itemName(req))}</span>`;
    return `<span class="vr-card-lvl is-evo">${mix}</span>`;
  }
  const level = Math.max(1, (c && c.level) | 0);
  const max = (c && c.maxLevel) | 0;
  // chest cards add c.steps levels at once (a new item may start at level 2)
  const from = Math.max(0, level - Math.max(1, (c && c.steps) | 0));
  const pips = max > 1 && max <= 10 ? pipsHtml(level, max, from) : '';
  const text =
    from <= 0
      ? level <= 1
        ? `<span class="vr-new">${t('NEU')}</span>`
        : `<span class="vr-new">${t('NEU')}</span> <i>→</i> ${t('Stufe {0}', `<b>${level}</b>`)}`
      : t('Stufe {0}', `${from} <i>→</i> <b>${level}</b>`);
  const maxTag = max > 1 && level >= max ? `<span class="vr-max">${t('MAX')}</span>` : '';
  return `<span class="vr-card-lvl">${pips}<span class="vr-lvtext">${text}</span>${maxTag}</span>`;
}

/**
 * Evolution line under the description → { cls, text } or null. Passive slots are scarce
 * (CONFIG.run.passiveSlots for 8 passives) and never freed, so the recipe has to be visible
 * before it is too late:
 *  - gold: this card completes a pair with something owned ("Evo-Partner: …", "Evolution bereit!"),
 *  - dim (weapon / upgrade cards): the partner passive this weapon still needs,
 *  - warning: the slots no longer allow the evolution, or this new passive takes the last
 *    free slot while an owned weapon still lacks its partner.
 */
function evoHint(c, kind, world) {
  if (!world || !c) return null;
  const ws = Array.isArray(world.weapons) ? world.weapons : [];
  const ps = world.passives && typeof world.passives === 'object' ? world.passives : {};
  let owned = 0;
  for (const id in ps) if (ps[id] > 0) owned++;
  const slots = passiveSlots();
  if (kind === 'passive') {
    for (let i = 0; i < ws.length; i++) {
      const w = ws[i];
      if (!w || w.evolved) continue;
      const evo = evolutionOf(w.id);
      if (evo && evo.requires === c.id) return { cls: '', text: t('Evo-Partner: {0}', itemName(w.id)) };
    }
    if ((c.level | 0) === 1 && owned === slots - 1) {
      for (let i = 0; i < ws.length; i++) {
        const w = ws[i];
        if (!w || w.evolved) continue;
        const evo = evolutionOf(w.id);
        if (evo && evo.requires && !(ps[evo.requires] > 0)) {
          return { cls: ' is-warn', text: t('Letzter Slot – {0} fehlt', itemName(evo.requires)) };
        }
      }
    }
  } else if (kind === 'weapon' || kind === 'upgrade') {
    const evo = evolutionOf(c.id);
    if (!evo || !evo.requires) return null;
    if (ps[evo.requires] > 0) {
      const ready = (c.level | 0) >= ((c.maxLevel | 0) || maxLevelOf(c.id));
      return { cls: '', text: ready ? t('Evolution bereit!') : t('Evo-Partner: {0}', itemName(evo.requires)) };
    }
    return owned >= slots
      ? { cls: ' is-warn', text: t('Keine Evo – Passiv-Slots voll') }
      : { cls: ' is-dim', text: t('Evo braucht: {0}', itemName(evo.requires)) };
  }
  return null;
}

function evoHintHtml(hint) {
  if (!hint) return '';
  return `<span class="vr-card-evo${hint.cls}">${icon('evolve', null, { glow: false })}<span>${esc(hint.text)}</span></span>`;
}

/**
 * 2.0 Phase 6: the card's numbers, one chip each ("Schaden 15 → 20", a new item "Schaden 10"); the
 * chips wrap two to a row on narrow phones and never break inside.
 */
function statsHtml(lines) {
  if (!lines.length) return '';
  let s = '<span class="vr-card-stats" aria-hidden="true">';
  for (const l of lines) {
    s +=
      `<span class="vr-st"><small>${esc(l.label)}</small>` +
      (l.from !== null ? `<span class="vr-st-a">${esc(l.from)}</span><i>→</i>` : '') +
      `<b>${esc(l.to)}</b></span>`;
  }
  return s + '</span>';
}

/** The numbers for assistive tech: "Schaden 15 auf 20, Durchschlag 0 auf 1." */
function statsLabel(lines) {
  if (!lines.length) return '';
  return ' ' + lines.map((l) => (l.from !== null ? t('{0} {1} auf {2}', l.label, l.from, l.to) : `${l.label} ${l.to}`)).join(', ') + '.';
}

/** The mastery mark of a weapon card (marks: models.normWeaponMarks); an evolution shows its base weapon's. */
function cardMark(card, kind, marks) {
  if (!marks || (kind !== 'weapon' && kind !== 'upgrade' && kind !== 'evolution')) return null;
  const id = kind === 'evolution' ? (typeof card.weaponId === 'string' && card.weaponId) || evolutionBase(card.id) : card.id;
  return (typeof id === 'string' && Object.prototype.hasOwnProperty.call(marks, id) && marks[id]) || null;
}

/**
 * Markup of card `c` (index i of n cards); world = the running world (chips, evolution hint) or null;
 * marks = the weapons' mastery marks (models.normWeaponMarks) or null.
 */
export function cardHtml(c, i, world, n, marks = null) {
  const card = c && typeof c === 'object' ? c : {};
  const kind = TYPE_LABEL[card.kind] ? card.kind : 'upgrade';
  const rarity = RARITIES.has(card.rarity) ? card.rarity : 'common';
  const evo = kind === 'evolution';
  const color = safeColor(card.color) || itemColor(card.id) || kindColor(kind);
  const accent = evo ? GOLD : color;
  const name = card.name || itemName(card.id) || t('Unbekannt');
  const stats = cardStats(card, world);
  // With chips a weapon or passive card says what the item does (CONFIG desc) instead of its level text:
  // a passive's text only repeats its numbers ("+10 % Schaden."), a weapon's states the bare CONFIG delta
  // ("Schaden +5.") while its chips show what the player fires (× stats, 2.0 QA) – it would contradict
  // them. Evolution, heal and credits cards keep their text.
  const general = kind === 'passive' ? passiveDesc(card.id) : kind === 'weapon' || kind === 'upgrade' ? weaponDesc(card.id) : '';
  const text = stats.length && general ? general : card.desc;
  const desc = nbsp(text || ''); // "+10 %" never wraps away from its unit
  // 2.0.1: an upgrade's changes then show only in its chips. A short phone (landscape too) shows two chips
  // per card – an upgrade with three or more keeps them all there and drops its text instead (css
  // .vr-card.keep-stats): Drohnen-Orbit 4 → 5 hid "Größe 8 → 10" and named it nowhere.
  const keep = kind === 'upgrade' && stats.length > 2;
  const shine = evo || rarity === 'epic' || rarity === 'legendary';
  const rar = RARITY_LABEL[rarity] ? `<span class="vr-rar">${RARITY_LABEL[rarity]}</span>` : '';
  const hint = evoHint(card, kind, world);
  const hintLabel = hint ? ` ${hint.text}${/[.!?]$/.test(hint.text) ? '' : '.'}` : '';
  const mark = cardMark(card, kind, marks);
  const label = `${TYPE_LABEL[kind]}: ${name}. ${desc}${statsLabel(stats)}${hintLabel}${mark ? ` ${masteryMarkLabel(mark)}.` : ''}`;
  return (
    `<span class="vr-card-slot" style="--i:${i};--d:${cardDelay(i, n)}ms" role="listitem">` +
    `<button type="button" class="vr-card k-${kind} r-${rarity}${evo ? ' is-evo' : ''}${keep ? ' keep-stats' : ''}" data-pick="${i}"` +
    ` style="--c:${accent};--c-rgb:${hexToRgb(accent)};--ic:${color}" aria-label="${esc(label)}">` +
    (evo ? '<span class="vr-evo-frame" aria-hidden="true"><span class="vr-evo-spin"></span></span>' : '') +
    `<span class="vr-card-bg" aria-hidden="true">${shine ? '<span class="vr-sheen"></span>' : ''}</span>` +
    `<span class="vr-card-ico">${icon(card.icon || itemIcon(card.id) || card.id, color)}${masteryMarkHtml(mark)}</span>` +
    '<span class="vr-card-main">' +
    `<span class="vr-card-top"><span class="vr-tag">${TYPE_LABEL[kind]}</span>${rar}</span>` +
    `<span class="vr-card-name">${esc(name)}</span>` +
    levelHtml(card, kind) +
    statsHtml(stats) +
    (desc ? `<span class="vr-card-desc">${esc(desc)}</span>` : '') +
    evoHintHtml(hint) +
    '</span>' +
    `<span class="vr-key" aria-hidden="true">${i + 1}</span>` +
    '</button></span>'
  );
}

function inventoryHtml(world) {
  if (!world) return '';
  const ws = Array.isArray(world.weapons) ? world.weapons : [];
  const ps = world.passives && typeof world.passives === 'object' ? world.passives : {};
  let weapons = '';
  for (let i = 0; i < ws.length; i++) {
    const w = ws[i];
    if (!w || !w.id) continue;
    const evoId = w.evolved ? evolutionOf(w.id)?.id : '';
    const id = evoId || w.id;
    const color = itemColor(id) || kindColor('weapon');
    weapons +=
      `<span class="vr-inv-tile${w.evolved ? ' is-evo' : ''}" style="--c:${color};--c-rgb:${hexToRgb(color)}" title="${esc(itemName(id))}">` +
      `${icon(itemIcon(id), color, { glow: false })}<b>${w.evolved ? '★' : w.level | 0}</b></span>`;
  }
  let passives = '';
  for (const id in ps) {
    const lvl = ps[id] | 0;
    if (lvl <= 0) continue;
    const color = itemColor(id) || kindColor('passive');
    passives +=
      `<span class="vr-inv-tile is-passive" style="--c:${color};--c-rgb:${hexToRgb(color)}" title="${esc(itemName(id))}">` +
      `${icon(itemIcon(id), color, { glow: false })}<b>${lvl}</b></span>`;
  }
  if (!weapons && !passives) return '';
  return (
    `<div class="vr-inv" aria-label="${t('Ausrüstung')}">` +
    weapons +
    (weapons && passives ? '<span class="vr-inv-sep" aria-hidden="true"></span>' : '') +
    passives +
    '</div>'
  );
}

export function createLevelUp(layer, ctx) {
  const root = h('div', 'vr-screen vr-levelup');
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-label', t('{0} – wähle eine Karte', t('Level up')));
  root.hidden = true;
  layer.appendChild(root);

  let open = false;
  let leaving = false;
  let gen = 0;
  let sig = '';
  let choices = [];
  let opts = {};
  let rerolls = 0;
  let adBusy = false; // GRATIS NEU MISCHEN: waiting for the rewarded ad
  let shownAt = 0;
  let armedAt = 0;
  let locked = false;
  let forceRender = false;
  let down = null; // { el, id }
  let pickTimer = 0;
  let leaveTimer = 0;
  let cardEls = [];
  let footEl = null;

  function canReroll() {
    return rerolls > 0 && typeof opts.onReroll === 'function';
  }

  /** Rewarded reroll: only without regular rerolls (those always come first). */
  function canAdReroll() {
    return !canReroll() && typeof opts.onAdReroll === 'function' && Math.max(0, opts.adRerollsLeft | 0) > 0;
  }

  /** What the footer button shows; a re-send that changes none of it leaves the DOM alone. */
  function footSig() {
    return `${rerolls}|${canReroll() ? 1 : 0}|${canAdReroll() ? 1 : 0}|${opts.noAds === true ? 1 : 0}|${adBusy ? 1 : 0}`;
  }

  function rerollHtml() {
    if (canAdReroll()) {
      const noAds = opts.noAds === true;
      return (
        `<button type="button" class="vr-btn vr-btn-ghost vr-reroll is-ad${adBusy ? ' is-busy' : ''}" data-act="adreroll"` +
        ` aria-label="${noAds ? t('Gratis neu mischen') : t('Gratis neu mischen mit Werbevideo')}">` +
        `${icon('reroll')}<span>${t('GRATIS NEU MISCHEN')}</span>` +
        (noAds ? '' : `<span class="vr-ad-tag">${icon('ad', null, { glow: false })}</span>`) +
        '</button>'
      );
    }
    if (!canReroll()) return '';
    return (
      '<button type="button" class="vr-btn vr-btn-ghost vr-reroll" data-act="reroll">' +
      `${icon('reroll')}<span>${t('NEU MISCHEN ({0})', rerolls)}</span></button>`
    );
  }

  function renderFoot() {
    if (!footEl) return;
    const world = opts.world || ctx.getWorld();
    footEl.innerHTML = rerollHtml() + inventoryHtml(world);
  }

  function render(refresh) {
    const world = opts.world || ctx.getWorld();
    const pending = Math.max(0, Number(opts.pending ?? (world ? world.pendingLevelUps : 0)) | 0);
    let level = opts.level != null ? opts.level | 0 : 0;
    if (!level && world) level = (world.level | 0) - Math.max(0, pending - 1);
    const more = pending > 1 ? pending - 1 : 0;
    const hasEvo = choices.some((c) => c && c.kind === 'evolution');
    // Stage 2: a custom title ("TRUHE" for boss chests) switches to the gold loot theme with an
    // icon (opts.icon, default 'chest') and "Wähle deine Beute" (opts.subtitle) instead of "Stufe N".
    const title = typeof opts.title === 'string' && opts.title.trim() ? opts.title.trim() : '';

    let cards = '';
    const marks = normWeaponMarks(opts.weaponMarks); // mastery part 2
    for (let i = 0; i < choices.length; i++) cards += cardHtml(choices[i], i, world, choices.length, marks);
    if (!choices.length) {
      cards =
        '<span class="vr-card-slot" style="--i:0;--d:0ms" role="listitem">' +
        '<button type="button" class="vr-card k-heal r-common" data-pick="0" style="--c:#3ef6ff;--c-rgb:62, 246, 255;--ic:#3ef6ff">' +
        '<span class="vr-card-bg" aria-hidden="true"></span>' +
        `<span class="vr-card-ico">${icon('play', '#3ef6ff')}</span>` +
        `<span class="vr-card-main"><span class="vr-card-name">${t('Weiter')}</span>` +
        `<span class="vr-card-desc">${t('Keine Upgrades mehr verfügbar.')}</span></span></button></span>`;
    }

    let head;
    if (title) {
      const ic = typeof opts.icon === 'string' && opts.icon ? opts.icon : 'chest';
      const sub = typeof opts.subtitle === 'string' && opts.subtitle ? opts.subtitle : t('Wähle deine Beute');
      head =
        `<div class="vr-loot-ico" aria-hidden="true">${icon(ic, '#ffd23f')}</div>` +
        `<h2 class="vr-lu-title">${esc(title)}</h2>` +
        `<div class="vr-lu-sub">${esc(sub)}</div>`;
    } else {
      head =
        `<h2 class="vr-lu-title">${t('LEVEL UP')}</h2>` +
        '<div class="vr-lu-sub">' +
        (level > 0 ? t('Stufe {0}', `<b>${level}</b>`) : t('Wähle ein Upgrade')) +
        (more ? `<span class="vr-lu-more">${t('+{0} WEITERE', more)}</span>` : '') +
        '</div>';
    }

    root.className =
      'vr-screen vr-levelup' + (title ? ' is-loot' : '') + (refresh ? ' is-refresh' : '') + (hasEvo ? ' has-evo' : '');
    root.setAttribute('aria-label', t('{0} – wähle eine Karte', title || t('Level up')));
    root.innerHTML =
      '<div class="vr-backdrop" aria-hidden="true"></div>' +
      '<div class="vr-scroll"><div class="vr-lu">' +
      '<header class="vr-lu-head">' +
      '<div class="vr-rays" aria-hidden="true"></div>' +
      head +
      '</header>' +
      `<div class="vr-cards" role="list">${cards}</div>` +
      '<div class="vr-lu-foot"></div>' +
      '</div></div>';
    cardEls = Array.from(root.querySelectorAll('.vr-card'));
    footEl = root.querySelector('.vr-lu-foot');
    renderFoot();
  }

  function show(list, o) {
    const arr = Array.isArray(list) ? list.slice(0, 9) : [];
    const nextOpts = o && typeof o === 'object' ? o : {};
    const nextSig = signature(arr) + (typeof nextOpts.title === 'string' ? nextOpts.title : '');
    if (open && nextSig === sig && !forceRender) {
      // Same cards (e.g. main.js re-sends every frame). Never disturb a running pick;
      // otherwise only refresh handlers / reroll count.
      if (locked) return;
      const before = footSig();
      opts = nextOpts;
      rerolls = Math.max(0, nextOpts.rerolls | 0);
      if (footSig() !== before) renderFoot();
      return;
    }
    const refresh = open || leaving; // reroll / next queued level-up: only the cards re-animate
    leaving = false;
    clearTimer(pickTimer);
    clearTimer(leaveTimer);
    gen++;
    choices = arr;
    opts = nextOpts;
    sig = nextSig;
    rerolls = Math.max(0, nextOpts.rerolls | 0);
    adBusy = false;
    render(refresh);
    root.hidden = false;
    open = true;
    locked = false;
    down = null;
    shownAt = now();
    armedAt = shownAt + (Number.isFinite(nextOpts.armMs) ? nextOpts.armMs : ARM_MS);
    ctx.changed();
  }

  function close() {
    if (!open) return;
    open = false;
    leaving = true;
    locked = true;
    down = null;
    gen++;
    clearTimer(pickTimer);
    root.classList.add('is-leaving');
    clearTimer(leaveTimer);
    leaveTimer = setTimer(() => {
      if (open) return;
      leaving = false;
      root.hidden = true;
      root.textContent = '';
      cardEls = [];
      footEl = null;
    }, LEAVE_MS);
    ctx.changed();
  }

  function pick(index) {
    if (!open || locked || adBusy || index < 0 || index >= cardEls.length) return;
    locked = true;
    root.classList.add('is-picking');
    cardEls[index].classList.add('is-picked');
    ctx.sfx('pick');
    const myGen = gen;
    clearTimer(pickTimer);
    pickTimer = setTimer(() => {
      if (myGen !== gen || !open) return;
      // A showLevelUp() from inside onPick always takes effect: the next queued level-up,
      // or the same cards again when main.js rejects the pick. Otherwise the screen closes.
      forceRender = true;
      try {
        if (typeof opts.onPick === 'function') opts.onPick(index);
      } finally {
        forceRender = false;
        if (myGen === gen) close();
      }
    }, CONFIRM_MS);
  }

  function reroll() {
    if (!open || locked || !canReroll()) return;
    ctx.sfx('reroll');
    const myGen = gen;
    let res;
    forceRender = true; // a showLevelUp() from inside onReroll always re-deals, even if equal
    try {
      res = opts.onReroll();
    } finally {
      forceRender = false;
    }
    if (myGen !== gen || !open) return; // main.js already re-showed the new cards
    // Either onReroll returned the new cards, or main.js calls showLevelUp() with them (and
    // the authoritative world.rerolls) itself. No optimistic count: a rejected reroll stays put.
    if (Array.isArray(res)) show(res, { ...opts, rerolls: Math.max(0, rerolls - 1) });
  }

  /**
   * GRATIS NEU MISCHEN: main.js plays the rewarded ad, grants a reroll and deals new cards with
   * showLevelUp(). A returned Promise keeps the button (and the cards) waiting until it settles;
   * a cancelled ad (resolves false) simply re-enables the button.
   */
  function adReroll() {
    if (!open || locked || adBusy || !canAdReroll()) return;
    ctx.sfx('tap'); // the ad comes first; main.js plays 'reward' when the reroll is granted
    const myGen = gen;
    let res;
    forceRender = true; // a showLevelUp() from inside onAdReroll always re-deals
    try {
      res = opts.onAdReroll();
    } finally {
      forceRender = false;
    }
    if (myGen !== gen || !open) return; // new cards are already on the table
    if (Array.isArray(res)) {
      show(res, { ...opts, adRerollsLeft: Math.max(0, (opts.adRerollsLeft | 0) - 1) });
      return;
    }
    if (!isThenable(res)) return;
    adBusy = true;
    renderFoot();
    const settle = () => {
      if (myGen !== gen || !open) return;
      adBusy = false;
      renderFoot();
    };
    res.then(settle, settle);
  }

  function activate(el) {
    if (el.hasAttribute('data-pick')) pick(Number(el.getAttribute('data-pick')));
    else if (el.getAttribute('data-act') === 'reroll') reroll();
    else if (el.getAttribute('data-act') === 'adreroll') adReroll();
  }

  root.addEventListener('pointerdown', (e) => {
    if (!open || locked || !isPrimaryPress(e)) return;
    const target = e.target.closest('[data-pick],[data-act]');
    if (!target || !root.contains(target)) return;
    if (now() < armedAt) return; // thumb from steering: ignore this press entirely
    if (down) down.el.classList.remove('is-pressed');
    down = { el: target, id: e.pointerId };
    target.classList.add('is-pressed');
  });

  root.addEventListener('pointerup', (e) => {
    const d = down;
    if (!d || d.id !== e.pointerId) return;
    down = null;
    d.el.classList.remove('is-pressed');
    if (!open || locked || now() < armedAt) return;
    if (!pointInside(d.el, e.clientX, e.clientY)) return; // slid off the card
    activate(d.el);
  });

  const cancel = (e) => {
    if (!down || (e.pointerId !== undefined && e.pointerId !== down.id)) return;
    down.el.classList.remove('is-pressed');
    down = null;
  };
  root.addEventListener('pointercancel', cancel);
  root.addEventListener('pointerleave', (e) => {
    if (e.pointerType === 'mouse') cancel(e); // released outside the UI column on desktop
  });

  // Keyboard activation of a focused card/button (click with detail 0). Pointer clicks are
  // ignored here; pointerdown/pointerup above already decided.
  root.addEventListener('click', (e) => {
    if (e.detail !== 0) return;
    const target = e.target.closest('[data-pick],[data-act]');
    if (!target || !open || locked || now() < shownAt + KEY_ARM_MS) return;
    activate(target);
  });
  root.addEventListener('contextmenu', (e) => e.preventDefault());

  function onKey(e) {
    if (!open) return false;
    const code = e.code || '';
    let idx = -1;
    if (e.key >= '1' && e.key <= '9') idx = e.key.charCodeAt(0) - 49;
    else if (/^(Digit|Numpad)[1-9]$/.test(code)) idx = code.charCodeAt(code.length - 1) - 49;
    if (idx >= 0) {
      if (idx >= cardEls.length) return false;
      if (!e.repeat && now() >= shownAt + KEY_ARM_MS) pick(idx);
      return true;
    }
    if (e.key === 'r' || e.key === 'R') {
      if (!canReroll() && !canAdReroll()) return false;
      if (!e.repeat && now() >= shownAt + KEY_ARM_MS) {
        if (canReroll()) reroll();
        else adReroll();
      }
      return true;
    }
    return false;
  }

  return {
    show,
    hide: close,
    isOpen: () => open,
    onKey,
  };
}
