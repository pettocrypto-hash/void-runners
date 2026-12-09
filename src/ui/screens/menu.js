// Main menu (hub, ARCHITECTURE §13.5): animated neon title, credits + heat on top, a character
// carousel (swipe or ‹ ›) with stat bars, three zone tiles and the thumb zone with SHOP (badge),
// the settings gear and a huge START.
//
//   ui.showMenu(model /* MenuModel §13.4 */, { onStart(info), onShop, onCharacter(id), onZone(index),
//                                              onSettings, onBuyCharacter(id), onSkin(id), onSkinShop });
// 2.0 (Phase 3): the skin bar under the runner card – the owned skins (model.skins) as small chips;
// a tap selects one (onSkin(id), shown at once; the menu ship previews colour and effect), "+" opens
// the shop's SKINS tab (onSkinShop). The label names the selected skin and its effect.
//   ui.updateMenu(model);  ui.hideMenu();
//
// - The carousel may show a locked character (look before you buy): dimmed with a lock and a
//   "KAUFEN 1.500" price button (arm → "KAUFEN?" for 2.5 s → second tap → onBuyCharacter(id));
//   START is disabled with the reason. Without onBuyCharacter the price taps open the shop.
// - Swiping to an owned character selects it (onCharacter(id), once per view); after a purchase
//   arrives via updateMenu the bought character is selected the same way.
// - Zone tiles: unlocked → onZone(index) (shown as selected at once); locked → shake + lockText.
// - Only START closes the menu, then calls onStart({ characterId, zoneIndex }) (extra info, the
//   profile selection stays authoritative). SHOP / gear open screens on top; the menu stays.
// - Taps are ignored for ARM_MS after show (the tap that opened the menu must not hit START).
// Keys (only while the menu is the topmost screen): ←/→ character, Enter/Space START.
//
// Stage 3 (§14.7): showMenu options onDaily, onMissions, onPass, onCollection, onAchievements,
// onMining, onLogin, onOffer and the MenuModel parts daily, missions, pass, collectionPct,
// achievements, mining, login, offer (models.normMenuExtras):
// - one row of hub tiles above SHOP (DAILY with countdown, MISSIONEN "1/3", PASS with tier ring,
//   SAMMELBUCH %, ERFOLGE n/m; badges for claimable pass rewards / news, SAMMELBUCH: entries new
//   since the book was last opened). A tile shows only when its callback exists (a stage-2 engine
//   keeps the stage-2 menu). 2.2 C: DAILY's dot also lights while MenuModel.weekly says this week's
//   challenge is unplayed ({ played: false }; null = no week, the dot as before).
// - the mining strip under the wallet (fill bar, amount, ABHOLEN when > 0, gold when full): a tap
//   with credits waiting calls onMining(); when updateMenu brings the lower amount and the higher
//   balance, a "+37" flies to the wallet, which counts up.
// - a gift button next to SHOP while the login bonus is claimable (onLogin) and the starter offer
//   button while model.offer is set (onOffer). No timers, no fake urgency.
// Everything updates in place (signatures per block); the hub tiles and the mining strip get new
// nodes only when their shape changes (tile set, badge, ABHOLEN, VOLL) – the ticking DAILY
// countdown and the mining amount are patched, so focus and a press survive. Taps follow the same
// guard as START.
// Stage 4 (§15.4/§15.6): START leaves with a quick launch fade (LAUNCH_MS, the run starts at once
// underneath; reduced motion: a plain fade). Sounds: START 'start', a blocked START / locked zone /
// empty mining strip 'error', SHOP · gear · hub tiles · gift · offer 'open', ABHOLEN 'claim', a price
// tap 'tap' (armed) → 'buy' (bought) or 'error' (too expensive), runner / zone changes 'tap'; the
// wallet ticks 'count' while it counts up (not under a covering screen). Hub labels: 11 px from
// 700 px height, 10.5 px below (css); a label that would still clip (other font metrics, six tiles)
// falls back to its short form (SAMMELBUCH → BUCH), else (2.0.1) to a smaller font (fitHubLabels).
// 2.1 mastery: an owned runner with a mastery level shows the badge 'MEISTER IV' with a thin XP bar in its name
// row (masteryBadgeHtml; a tap → onMastery(runnerId) opens the mastery window) and the frame of its level
// (.vr-char.fr-bronze | fr-silver | fr-gold | fr-master, the animated one). No seventh hub tile.
// 2.2 relics (PLAN-2.2.md §2): showMenu option onRelic and MenuModel.relic (models.normRelicField) → the RELIKT
// field (relicFieldHtml) in its own slot .vr-menu-relic right after .vr-zones: in portrait under the zone tiles, in
// landscape in the left half under the runner card (lead's browser check 08.12.2026: inside the zone block of the
// right half it pushed START under the screen edge – all of it at 640 × 360, 2 px at 740 / 800 × 360). It shows what
// the next run wears ('Kein Relikt' without one) and a note where it does nothing in the selected zone. Hidden until
// the first relic is unlocked (MenuModel.relic null) and without onRelic; a tap → onRelic() opens the picker ('open').
// 2.2 A DER ABGRUND (A2-SCHNITTSTELLE.md §1): showMenu option onAbyss(on) and MenuModel.abyss (models.normAbyssMenu,
// null until TEMPEST is beaten) → a fifth tile after the four zones (abyssTileHtml; .vr-zones.has-abyss): portrait a
// slim row under the 2 × 2 zones, landscape a third column over both zone rows (no height added – START stays where it
// was). It names the best depth and its time, the title and the frame of that depth, 'NEU' before the first descent and
// the next title. A tap → onAbyss(!selected) ('tap', shown at once; updateMenu confirms). While the abyss is chosen no
// zone tile looks selected, a zone tap leaves it (onZone, also on the zone that was selected – main.js takes the choice
// back), the heat chip keeps its number but says 'Heat gilt hier nicht' and the RELIKT field 'Im Abgrund ohne Relikt'.
// Without the model (or without onAbyss) the menu is byte for byte what it was (tests/abyss-ui.test.mjs pins it).

import { icon } from '../icons.js';
import { createCountUp, esc, fmtClock, fmtCompact, fmtHeat, fmtInt, h, hexToRgb, isFailure, isPrimaryPress, now, prefersReducedMotion } from '../dom.js';
import { heatLabel, normChar, normMenuExtras, normMenuSkin, normZone, num } from '../models.js';
import { createBuyControl, priceHtml } from '../buy.js';
import { heatMax, miningCapHours } from '../data.js';
import { clearTimer, setTimer } from '../../core/timers.js';
import { IS_EN, NUM, t } from '../../core/i18n.js';

const ARM_MS = 250;
const PCT = NUM.pct.replace(' ', ' '); // "42 %" (German, non-breaking) / "42%" (English)
const FLY_MS = 900;
const TIP_MS = 3000;

/** Hub tiles in display order: id, callback name, label, icon, accent colour. */
const HUB = [
  { id: 'daily', cb: 'onDaily', label: t('DAILY'), icon: 'daily', color: '#ff9f1c' },
  { id: 'missions', cb: 'onMissions', label: t('MISSIONEN'), icon: 'missions', color: '#4dff88' },
  { id: 'pass', cb: 'onPass', label: t('PASS'), icon: 'pass', color: '#c77dff' },
  { id: 'collection', cb: 'onCollection', label: t('SAMMELBUCH'), short: t('BUCH'), icon: 'book', color: '#3ef6ff' },
  // English ACHIEVEMENTS clips in a tile: it falls back to TROPHIES (German ERFOLGE always fits – no short form)
  { id: 'achievements', cb: 'onAchievements', label: t('ERFOLGE'), short: IS_EN ? 'TROPHIES' : undefined, icon: 'trophy', color: '#ffd23f' },
  // 2.0 global leaderboard: only while it is on (main.js passes onRanking only then)
  { id: 'ranking', cb: 'onRanking', label: t('RANGLISTE'), short: t('TOP'), icon: 'podium', color: '#3ef6ff' },
];
const LEAVE_MS = 240;
const LABEL_MIN_PX = 9; // fitHubLabels: the smallest hub label (css: 10–11 px)
export const LAUNCH_MS = 180; // css .vr-menu.is-launch: START → run (≤ 200 ms, never delays the start)
const SWIPE_PX = 44;
const DRAG_START_PX = 10;

function charSig(list) {
  let s = '';
  for (const c of list) {
    const m = c.mastery;
    // colour: a skin picked in the shop; 2.1: the mastery badge (level, bar, frame) after a run
    s += `${c.id}:${c.owned ? 1 : 0}${c.selected ? 1 : 0}${c.affordable ? 1 : 0}:${c.cost}:${c.color}:${m ? `${m.levelText}~${m.frame}~${Math.round(m.pct * 100)}` : ''}|`;
  }
  return s;
}

/**
 * 2.1 mastery: the runner card's badge – 'MEISTER IV' over a thin XP bar, only for an owned runner with a
 * level (models.normMasteryBadge). A button that opens the mastery window on this runner when the menu has
 * onMastery (`tap`), else a plain label.
 */
export function masteryBadgeHtml(c, tap = true) {
  const m = c && c.owned ? c.mastery : null;
  if (!m || !m.levelText) return '';
  const label = [t('Meisterschaft {0}', c.name), m.levelText, m.title, m.xpText].filter(Boolean).join(' – ');
  // (a <strong>, never a <b>: the name row styles every <b> as the runner's name – 24 to 34 px with its glow;
  // 2.1 browser check: in the landscape menu the badge stood as large as the name)
  const inner =
    `${icon('medal', null, { glow: false })}<span class="vr-char-mtxt"><strong class="vr-char-mlv">${esc(m.levelText)}</strong>` +
    `<i class="vr-char-mbar" aria-hidden="true"><i style="--v:${Math.round(m.pct * 1000) / 1000}"></i></i></span>`;
  const cls = `vr-char-mastery${m.frame ? ' fr-' + m.frame : ''}${m.max ? ' is-max' : ''}`;
  return tap
    ? `<button type="button" class="${cls}" data-act="mastery" data-runner="${esc(c.id)}" aria-label="${esc(label)}">${inner}</button>`
    : `<span class="${cls}" role="img" aria-label="${esc(label)}">${inner}</span>`;
}

function skinSig(list) {
  let s = '';
  for (const k of list) s += `${k.id}:${k.selected ? 1 : 0}:${k.color}:${k.trail}|`;
  return s;
}

function zoneSig(list) {
  let s = '';
  for (const z of list) s += `${z.index}:${z.unlocked ? 1 : 0}${z.selected ? 1 : 0}${z.cleared ? 1 : 0}:${z.bestTime}:${z.bestCredits}:${z.name}:${z.lockText}:${z.heatMax}|`;
  return s;
}

// 2.2 relics: part of the zone block's signature – the field (in .vr-menu-relic) is drawn with the tiles
function relicSig(r) {
  return r ? `${r.id}|${r.name}|${r.note}|${r.icon}|${r.color}` : '';
}

/**
 * 2.2 relics: the RELIKT field (a normalized MenuModel.relic, models.normRelicField) – '' without one. The whole
 * width of its slot (.vr-menu-relic); is-on while a relic is worn (its colour), the note ('Im Ion-Sturm ohne Wirkung')
 * after the name. 2.2 A: `off` – the abyss is chosen, where no run wears a relic: the note says so ('Im Abgrund ohne
 * Relikt', is-off: greyed); the field still opens the picker (the choice holds for the zones).
 */
export function relicFieldHtml(r, off = false) {
  if (!r) return '';
  const note = off ? t('Im Abgrund ohne Relikt') : r.note;
  const label = t('Relikt: {0}', r.name) + (note ? ', ' + note : '');
  return (
    `<button type="button" class="vr-relic-field${r.id ? ' is-on' : ''}${off ? ' is-off' : ''}" data-act="relic" aria-haspopup="dialog" aria-label="${esc(label)}"` +
    ` style="--r:${r.color};--r-rgb:${hexToRgb(r.color)}">` +
    `<span class="vr-relic-k">${t('RELIKT')}</span>` +
    `<span class="vr-relic-v">${icon(r.icon, null, { glow: false })}<b>${esc(r.name)}</b>${note ? `<small>${esc(note)}</small>` : ''}</span>` +
    icon('chevRight', null, { glow: false, cls: 'vr-relic-go' }) +
    '</button>'
  );
}

// 2.2 A: part of the zone block's signature – the DER ABGRUND tile is drawn with the zone tiles
function abyssSig(a) {
  return a
    ? `${a.selected ? 1 : 0}|${a.best}|${a.time}|${a.timeText}|${a.frame}|${a.title}|${a.isNew ? 1 : 0}|${a.next}|${a.name}|${a.desc}|${a.bestText}|${a.nextText}|${a.pal.accent}|${a.pal.accent2}`
    : '';
}

/**
 * 2.2 A: the DER ABGRUND tile (a normalized MenuModel.abyss, models.normAbyssMenu) – '' without one. Two lines:
 * 'ENDLOS', the name, 'NEU' before the first descent and the title of the best depth; the best depth with its time (the
 * model's desc before the first depth) and the next title. Its border is the frame of the best depth (the mastery
 * frames' colours: bronze, silver, gold, the breathing master one). Landscape stacks the parts in its column
 * (css/landscape.css); the aria-label names everything, also what a small screen leaves out.
 */
export function abyssTileHtml(a) {
  if (!a) return '';
  const cls = `vr-abyss is-5${a.selected ? ' is-selected' : ''}${a.isNew ? ' is-new' : ''}${a.frame ? ' fr-' + a.frame : ''}`;
  const best = a.bestText
    ? `<span class="vr-abyss-best"><b>${esc(a.bestText)}</b>${a.timeText ? `<small>${icon('clock', null, { glow: false })}<span>${esc(a.timeText)}</span></small>` : ''}</span>`
    : a.desc
      ? `<span class="vr-abyss-best is-desc">${esc(a.desc)}</span>`
      : '';
  const parts = [a.bestText || a.desc, a.timeText, a.title ? t('Titel „{0}“', a.title) : '', a.nextText, a.isNew ? t('neu') : ''].filter(Boolean);
  return (
    `<button type="button" class="${cls}" data-act="abyss" aria-pressed="${a.selected}" aria-label="${esc(a.name + (parts.length ? ': ' + parts.join(', ') : ''))}"` +
    ` style="--z:${a.pal.accent};--z-rgb:${hexToRgb(a.pal.accent)};--z2:${a.pal.accent2};--z2-rgb:${hexToRgb(a.pal.accent2)}">` +
    // 2.3 A: the abyss moves – streaks falling past and a dark ring breathing (css/ui.css: decoration, resting in
    // battery idle and under a sheet, still with reduced motion)
    '<i class="vr-abyss-fx" aria-hidden="true"></i>' +
    '<span class="vr-abyss-top">' +
    `<span class="vr-abyss-k">${t('ENDLOS')}</span>` +
    `<span class="vr-abyss-name">${esc(a.name)}</span>` +
    (a.isNew ? `<em class="vr-abyss-new">${t('NEU')}</em>` : '') +
    (a.title ? `<span class="vr-abyss-title">${icon('medal', null, { glow: false })}<span>${esc(a.title)}</span></span>` : '') +
    '</span>' +
    (best || a.nextText ? `<span class="vr-abyss-sub">${best}${a.nextText ? `<span class="vr-abyss-next">${esc(a.nextText)}</span>` : ''}</span>` : '') +
    '</button>'
  );
}

function barHtml(label, v) {
  return `<div class="vr-sbar"><span>${label}</span><i style="--v:${Math.round(v * 100) / 100}"><b></b></i></div>`;
}

const clips = (l) => l.scrollWidth > l.clientWidth + 0.5;
// fitHubLabels: scrollWidth and clientWidth are whole pixels, each up to 1 px off the real widths. A
// font fitted to the measured room minus 2 px keeps the text inside the real room however they round
// (fitted to the measured room, a label could still overflow by a fraction of a pixel, and the
// ellipsis read "MISSIONE…" – review 2.0.1). FIT_STEP_PX: the step down where glyphs do not scale exactly.
const FIT_MARGIN_PX = 2;
const FIT_STEP_PX = 0.5;

/**
 * Hub labels that clip in their tile (fonts differ per platform; six tiles once RANGLISTE is live
 * leave ~46 px on a 360 px phone and in the landscape menu's column): first the short form
 * (data-short: SAMMELBUCH → BUCH). 2.0.1: a label without one (MISSIONEN, ERFOLGE, TROPHIES) or
 * still too wide then drops its letter-spacing (.is-fit) and gets a font scaled to the tile minus
 * FIT_MARGIN_PX – before, it was cut mid-letter. Measured again, one that still clips (glyph widths
 * do not scale exactly) steps down FIT_STEP_PX at a time to LABEL_MIN_PX; only one that clips even
 * there gets the css ellipsis (.is-cut). Each step measures all labels at once: at most seven layout
 * reads, usually three.
 */
export function fitHubLabels(labels) {
  const list = Array.from(labels);
  for (const l of list) {
    l.classList.remove('is-short', 'is-fit', 'is-cut');
    l.style.fontSize = '';
  }
  let over = list.filter(clips);
  for (const l of over) if (l.hasAttribute('data-short')) l.classList.add('is-short');
  over = over.filter(clips);
  for (const l of over) l.classList.add('is-fit');
  const fit = over.filter(clips).map((l) => {
    const px = parseFloat(getComputedStyle(l).fontSize) || 11;
    return { l, px: Math.max(LABEL_MIN_PX, Math.floor(((px * (l.clientWidth - FIT_MARGIN_PX)) / l.scrollWidth) * 10) / 10) };
  });
  for (const f of fit) f.l.style.fontSize = f.px + 'px';
  let tight = fit.filter((f) => clips(f.l));
  for (let i = 0; i < 4 && tight.some((f) => f.px > LABEL_MIN_PX); i++) {
    for (const f of tight) {
      f.px = Math.max(LABEL_MIN_PX, f.px - FIT_STEP_PX);
      f.l.style.fontSize = f.px + 'px';
    }
    tight = tight.filter((f) => clips(f.l));
  }
  for (const f of tight) f.l.classList.add('is-cut');
}

export function createMenu(layer, ctx) {
  const root = h('div', 'vr-screen vr-menu');
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-label', t('Hauptmenü'));
  root.hidden = true;
  layer.appendChild(root);

  let open = false;
  let opts = {};
  let armedAt = 0;
  let leaveTimer = 0;
  let model = null;
  let chars = [];
  let zones = [];
  let skins = []; // 2.0: owned skins (skin bar)
  let viewIdx = 0;
  let requested = null; // character id onCharacter() was last asked for (once per view)
  let sig = { top: '', chars: '', zones: '', foot: '' };
  let walletCount = null;
  let el = {};
  let drag = null; // { id, x0, y0, dx, active }
  let suppressClick = false;
  let flip = false;
  let extras = normMenuExtras(null);
  let flyTimer = 0;
  let tipAt = -Infinity;

  const buy = createBuyControl(root, {
    credits: () => (model ? num(model.credits) : 0),
    sfx: (name) => ctx.sfx(name),
    confirm(key, btn) {
      const id = key.slice(key.indexOf(':') + 1);
      if (typeof opts.onBuyCharacter !== 'function') {
        if (typeof opts.onShop === 'function') {
          ctx.sfx('open');
          opts.onShop(); // no direct purchase: the shop sells it
        }
        return;
      }
      const res = opts.onBuyCharacter(id);
      if (res && typeof res === 'object' && res.ok === false && res.reason === 'credits') {
        const b = el.hero && el.hero.querySelector('.vr-price');
        if (b) {
          b.classList.add('is-poor');
          buy.miss(b);
        } else if (btn && btn.isConnected) buy.miss(btn);
      }
      ctx.sfx(isFailure(res) ? 'error' : 'buy');
    },
  });

  /** The wallet ticks while it counts up (a claim, a reward) – not under a covering screen. */
  const walletTick = (progress, rising) => {
    if (rising && open && !root.classList.contains('is-covered')) ctx.tick(progress);
  };

  function normalize(m) {
    const src = m && typeof m === 'object' ? m : {};
    let cl = Array.isArray(src.characters) ? src.characters.map(normChar) : [];
    if (!cl.length && src.character) cl = [normChar({ ...src.character, owned: true, selected: true }, 0)];
    if (!cl.length) cl = [normChar({ id: 'vex', name: 'VEX', owned: true, selected: true }, 0)];
    let zl = Array.isArray(src.zones) ? src.zones.map(normZone) : [];
    if (!zl.length && src.zone) zl = [normZone({ ...src.zone, unlocked: true, selected: true }, 0)];
    const sk = Array.isArray(src.skins) ? src.skins.map(normMenuSkin) : [];
    return { src, chars: cl, zones: zl, skins: sk };
  }

  // --- rendering -----------------------------------------------------------------------------

  function topHtml() {
    const own = num(model.heat); // the profile's heat
    if (abyssOn()) return abyssHeatHtml(own);
    // 2.1: the chip shows the heat the next run plays at – the selected zone's cap may hold it below the profile's
    const heat = model.runHeat != null && Number.isFinite(Number(model.runHeat)) ? Math.max(0, Math.min(own, Number(model.runHeat))) : own;
    const cap = model.heatCap != null && Number.isFinite(Number(model.heatCap)) ? Number(model.heatCap) : heatMax();
    // heat 0: 'Credits ×1 · Gegner +0 %' explains nothing – say how heat rises instead
    const label = heat > 0 ? heatLabel(model.heatInfo) : t('Steigt nach dem Zonen-Boss');
    const best = num(model.bestHeat);
    const info = model.heatInfo && typeof model.heatInfo === 'object' ? model.heatInfo : null;
    const base = heat > 0 && info && typeof info.detail === 'string' && info.detail ? info.detail : t('Heat: Extraktion nach dem Zonen-Boss +1, Tod −1. Mehr Heat = mehr Gegner, mehr Credits.');
    const capText = typeof model.heatCapText === 'string' ? model.heatCapText : '';
    const detail = capText ? `${base} · ${capText}` : base;
    // beside the number: the profile's heat when the zone holds the run below it, „Limit" at the zone's cap,
    // else the best heat so far
    const side = own > heat ? t('statt {0}', esc(fmtHeat(own))) : heat >= cap && cap < heatMax() ? t('Limit') : best > heat ? t('max {0}', esc(fmtHeat(best))) : '';
    return (
      `<div class="vr-heatchip${heat > 0 ? '' : ' is-zero'}" title="${esc(detail)}" aria-label="${t('Heat {0} – {1}', esc(fmtHeat(heat)), esc(detail))}">` +
      `${icon('heat', null, { glow: heat > 0 })}` +
      `<span class="vr-heatchip-txt"><b>${t('HEAT {0}', esc(fmtHeat(heat)))}${side ? `<small> · ${side}</small>` : ''}</b>` +
      (label ? `<small>${esc(label)}</small>` : '') +
      '</span></div>'
    );
  }

  /**
   * 2.2 A: the abyss is chosen – an abyss run plays at heat 0 and leaves the heat as it is (A2-SCHNITTSTELLE.md §1):
   * the chip keeps the profile's number, greyed (is-off), and says so instead of the zone's factors and cap.
   */
  function abyssHeatHtml(own) {
    const note = t('Heat gilt hier nicht');
    return (
      `<div class="vr-heatchip is-off${own > 0 ? '' : ' is-zero'}" title="${esc(note)}" aria-label="${t('Heat {0} – {1}', esc(fmtHeat(own)), esc(note))}">` +
      `${icon('heat', null, { glow: false })}` +
      `<span class="vr-heatchip-txt"><b>${t('HEAT {0}', esc(fmtHeat(own)))}</b><small>${esc(note)}</small></span></div>`
    );
  }

  function heroHtml(c, dir) {
    const locked = !c.owned;
    const sw = c.startWeapon;
    const anim = dir ? (dir > 0 ? ' in-r' : ' in-l') : '';
    let dots = '';
    if (chars.length > 1) {
      for (let i = 0; i < chars.length; i++) {
        dots += `<i class="${i === viewIdx ? 'on' : ''}${chars[i].owned ? '' : ' is-locked'}"></i>`;
      }
    }
    // 2.0: the selected runner previews the selected skin's effect (trail style, aura, sparks)
    const fk = !locked && c.selected ? skins.find((k) => k.selected && (k.fx || k.aura || k.sparks)) : null;
    const fxCls = fk ? ` has-fx${fk.fx && fk.fx !== 'fx' ? ' fx-' + fk.fx : ''}${fk.aura ? ' has-aura' : ''}${fk.sparks ? ' has-sparks' : ''}${fk.sig ? ' sig-' + fk.sig : ''}` : '';
    const fxStyle = fk ? ` style="--t:${fk.trail || c.color}${fk.aura ? ';--a:' + fk.aura : ''}${fk.sparks ? ';--k:' + fk.sparks : ''}"` : '';
    const fxHtml = fk
      ? (fk.fx && fk.fx !== 'fx' ? '<span class="vr-char-trail" aria-hidden="true"></span>' : '') +
        // 2.0.1: an exclusive skin shows its signature effect instead of the aura ring
        (fk.aura && !fk.sig ? '<span class="vr-char-aura" aria-hidden="true"></span>' : '') +
        (fk.sig === 'ghost' ? '<span class="vr-char-wisps" aria-hidden="true"><i></i><i></i></span>' : '') +
        (fk.sig === 'corona' ? '<span class="vr-char-corona" aria-hidden="true"></span><span class="vr-char-flare" aria-hidden="true"></span>' : '') +
        (fk.sig === 'holo' ? '<span class="vr-char-holo" aria-hidden="true"></span>' : '') + // 2.0.4: projection frame
        (fk.sparks ? '<span class="vr-char-sparks" aria-hidden="true"><i></i><i></i><i></i></span>' : '')
      : '';
    // 2.1 mastery: the card's frame follows the runner's level (bronze, silver, gold, the animated master one)
    const frame = !locked && c.mastery && c.mastery.frame ? ' fr-' + c.mastery.frame : '';
    return (
      `<div class="vr-char${locked ? ' is-locked' : ''}${frame}${anim}" style="--c:${c.color};--c-rgb:${hexToRgb(c.color)}">` +
      `<div class="vr-char-ship${fxCls}"${fxStyle}>` +
      fxHtml +
      '<span class="vr-char-halo" aria-hidden="true"></span>' +
      // 2.0.4: Starter-Chrom's glint and star ride on the hull (inside the hovering icon)
      `<span class="vr-char-ico">${icon('ship', c.color)}${fk && fk.sig === 'chrome' ? '<span class="vr-char-sheen" aria-hidden="true"></span><span class="vr-char-star" aria-hidden="true"></span>' : ''}</span>` +
      (locked
        ? `<span class="vr-char-lock" aria-hidden="true">${icon('lock', null, { glow: false })}</span>`
        : c.selected
          ? `<span class="vr-char-sel" aria-hidden="true">${icon('check', null, { glow: false })}</span>`
          : '') +
      '</div>' +
      (dots ? `<div class="vr-car-dots" aria-hidden="true">${dots}</div>` : '') +
      `<div class="vr-char-name"><b>${esc(c.name)}</b>${c.title ? `<small>${esc(c.title)}</small>` : ''}${masteryBadgeHtml(c, typeof opts.onMastery === 'function')}</div>` +
      (c.desc ? `<p class="vr-char-desc">${esc(c.desc)}</p>` : '') +
      '<div class="vr-char-row">' +
      // locked: the price takes the start weapon's place (every description names the weapon)
      (locked
        ? `<span class="vr-char-buy">${priceHtml('character:' + c.id, { cost: c.cost, affordable: c.affordable, label: t('KAUFEN') })}</span>`
        : sw
        ? `<span class="vr-char-weapon" style="--w:${sw.color};--w-rgb:${hexToRgb(sw.color)}">${icon(sw.icon, sw.color, { glow: false })}` +
          `<span><small>${t('Startwaffe')}</small><b>${esc(sw.name)}</b></span></span>`
        : '') +
      `<div class="vr-char-bars">${barHtml(t('HP'), c.bars.hp)}${barHtml(t('Tempo'), c.bars.speed)}${barHtml(t('Kraft'), c.bars.power)}</div>` +
      '</div>' +
      '</div>'
    );
  }

  // --- 2.0 skin bar ---------------------------------------------------------------------------

  function skinChipHtml(k, runner) {
    const color = k.color || runner;
    const trail = k.trail || color;
    const cls = `vr-skin-chip${k.selected ? ' is-selected' : ''}${k.fx ? ' has-fx fx-' + k.fx : ''}${k.aura ? ' has-aura' : ''}${k.sig ? ' sig-' + k.sig : ''}${k.exclusive ? ' is-exclusive' : ''}`;
    const label = k.name + (k.effectText ? ' – ' + k.effectText : '') + (k.bonusText ? ' – ' + k.bonusText : '') + (k.selected ? ', ' + t('ausgewählt') : '');
    return (
      `<button type="button" class="${cls}" data-skin="${esc(k.id)}" aria-pressed="${k.selected}" aria-label="${esc(label)}"` +
      ` style="--s:${color};--t:${trail}${k.aura ? ';--a:' + k.aura : ''}">` +
      `<span class="vr-skin-ship">${icon('ship', color, { glow: false })}</span><i aria-hidden="true"></i></button>`
    );
  }

  /**
   * The colour of the runner the skin bar dresses – the one in view once it is picked, else the picked
   * one. 'Werkslack' (no colour of its own) shows it: the runner's own, never the tint of the skin that
   * is on (2.0.3, a phone with 2.0.2: yellow with Sonnensturm on, cyan again only on Werkslack).
   */
  function skinRunnerColor() {
    const c = chars[viewIdx] && chars[viewIdx].selected ? chars[viewIdx] : chars.find((x) => x.selected) || chars[0];
    return (c && c.ownColor) || '#3ef6ff';
  }

  function renderSkins() {
    if (!el.skins) return;
    const show = skins.length > 0 && (typeof opts.onSkin === 'function' || typeof opts.onSkinShop === 'function');
    el.skins.hidden = !show;
    if (!show) return;
    const runner = skinRunnerColor();
    const sel = skins.find((k) => k.selected) || skins[0];
    let chips = '';
    for (const k of skins) chips += skinChipHtml(k, runner);
    if (typeof opts.onSkinShop === 'function') {
      chips += `<button type="button" class="vr-skin-chip is-more" data-act="skinshop" aria-label="${t('Mehr Skins im Shop')}">${icon('plus', null, { glow: false })}</button>`;
    }
    el.skins.innerHTML =
      `<div class="vr-skinbar-head"><span class="vr-skinbar-label">${t('SKIN')}</span><b>${esc(sel ? sel.name : '')}</b>` +
      // 2.1: a skin with a bonus in the run names the bonus here (its look is on the ship above)
      (sel && sel.bonusText
        ? `<small class="is-bonus">${icon('damage', null, { glow: false })}${esc(sel.bonusText)}</small>`
        : sel && sel.effectText
          ? `<small>${icon('sparkle', null, { glow: false })}${esc(sel.effectText)}</small>`
          : '') +
      '</div>' +
      `<div class="vr-skinbar-list">${chips}</div>`;
    // the strip alone scrolls sideways to the selected chip (2.0.1 browser check: scrollIntoView also
    // scrolled the menu itself – a landscape menu that needs a little scrolling opened with its top,
    // credits, heat and mining bot, cut off)
    const on = el.skins.querySelector('.vr-skin-chip.is-selected');
    const list = el.skins.querySelector('.vr-skinbar-list');
    if (on && list && typeof on.getBoundingClientRect === 'function' && typeof list.getBoundingClientRect === 'function') {
      const lr = list.getBoundingClientRect();
      const cr = on.getBoundingClientRect();
      const by = cr.left < lr.left ? cr.left - lr.left : cr.right > lr.right ? cr.right - lr.right : 0;
      if (by !== 0) list.scrollLeft = (Number(list.scrollLeft) || 0) + by;
    }
  }

  function pickSkin(btn) {
    const id = btn.getAttribute('data-skin');
    const k = skins.find((x) => x.id === id);
    if (!k) return;
    ctx.sfx('tap');
    if (k.selected) return;
    for (const x of skins) x.selected = x === k; // optimistic; updateMenu() confirms
    sig.skins = skinSig(skins);
    renderSkins();
    if (typeof opts.onSkin === 'function') opts.onSkin(id);
  }

  /** off (2.2 A): the abyss is chosen – the zone that stays selected underneath (selected.zone) does not look it. */
  function zoneHtml(z, off = false) {
    const selected = z.selected && !off;
    const cls = `vr-zone${selected ? ' is-selected' : ''}${z.unlocked ? '' : ' is-locked'}${z.cleared ? ' is-cleared' : ''}`;
    let meta;
    if (!z.unlocked) {
      meta = `<span class="vr-zone-lock">${icon('lock', null, { glow: false })}<span>${esc(z.lockText)}</span></span>`;
    } else if (z.bestTime > 0 || z.bestCredits > 0) {
      meta =
        '<span class="vr-zone-best">' +
        // floored like the results screen and meta/views (fmtClock rounds up for countdowns):
        // a 4:59.5 best must not read as the 5:00 zone-boss minute
        (z.bestTime > 0 ? `<span>${icon('clock', null, { glow: false })}${fmtClock(Math.floor(z.bestTime))}</span>` : '') +
        (z.bestCredits > 0 ? `<span class="is-cr">${icon('credits', null, { glow: false })}${fmtInt(z.bestCredits)}</span>` : '') +
        '</span>';
    } else if (z.isNew) {
      meta = `<span class="vr-zone-best is-new">${t('Neu')}</span>`; // 2.0: only the newest zone (CONFIG zone.isNew)
    } else {
      meta = `<span class="vr-zone-best">${t('Noch nicht gespielt')}</span>`;
    }
    // 2.1: the zone's heat cap – a run here plays at most at this heat, and heat rises here only up to it
    const capText = z.heatMax != null ? t('Heat bis {0}', fmtHeat(z.heatMax)) : '';
    const capHtml = capText ? `<span class="vr-zone-heat" title="${esc(capText)}">${icon('heat', null, { glow: false })}${t('bis {0}', esc(fmtHeat(z.heatMax)))}</span>` : '';
    const label =
      t('Zone {0}: {1}', z.index + 1, z.name) + (z.unlocked ? (z.cleared ? ', ' + t('geschafft') : '') : ', ' + t('gesperrt – {0}', z.lockText)) + (capText ? ', ' + capText : '');
    return (
      `<button type="button" class="${cls}" data-zone="${z.index}" aria-pressed="${selected}" aria-label="${esc(label)}"` +
      ` style="--z:${z.pal.accent};--z-rgb:${hexToRgb(z.pal.accent)};--z2:${z.pal.accent2};--z2-rgb:${hexToRgb(z.pal.accent2)}">` +
      `<span class="vr-zone-n">${t('ZONE {0}', z.index + 1)}${z.cleared ? icon('check', null, { glow: false, cls: 'vr-zone-check' }) : ''}${capHtml}</span>` +
      `<span class="vr-zone-name">${esc(z.name)}</span>` +
      meta +
      '</button>'
    );
  }

  // --- stage 3: hub tiles, mining strip, gift / offer buttons ----------------------------------

  const hubTiles = () => HUB.filter((t) => typeof opts[t.cb] === 'function');
  // 2.2 relics: the RELIKT field shows only with its callback (like the hub tiles) and once a relic is unlocked
  const relicField = () => (typeof opts.onRelic === 'function' ? extras.relic : null);
  // 2.2 A: the DER ABGRUND tile – like the field, only with its callback (and once the abyss is open)
  const abyssTile = () => (typeof opts.onAbyss === 'function' ? extras.abyss : null);
  const abyssOn = () => {
    const a = abyssTile();
    return !!(a && a.selected);
  };
  const zonesSig = () => zoneSig(zones) + '#' + relicSig(relicField()) + '#' + abyssSig(abyssTile());

  /** Value line + badge of one hub tile from the model extras. */
  function hubState(tile) {
    const x = extras;
    let value = '';
    let badge = 0;
    let dot = false;
    let done = false;
    let ring = -1;
    // 2.2 C: the dot also lights while this week's challenge is unplayed (its tab sits in the DAILY window)
    const weekOpen = !!(x.weekly && !x.weekly.played);
    if (tile.id === 'daily' && x.daily) {
      value = x.daily.endsInText || (x.daily.played ? t('gespielt') : t('heute'));
      dot = !x.daily.played || weekOpen;
    } else if (tile.id === 'daily') {
      dot = weekOpen;
    } else if (tile.id === 'missions' && x.missions) {
      value = x.missions.total ? `${x.missions.done}/${x.missions.total}` : '';
      done = x.missions.total > 0 && x.missions.done >= x.missions.total;
      badge = x.missions.badge;
    } else if (tile.id === 'pass' && x.pass) {
      value = t('Stufe {tier}').replace('{tier}', x.pass.tier); // a pass tier (English "Tier"; 'Stufe {0}' is a level)
      badge = x.pass.claimable;
      ring = x.pass.pct;
    } else if (tile.id === 'collection' && x.collectionPct != null) {
      value = `${x.collectionPct}${PCT}`;
      done = x.collectionPct >= 100;
      badge = x.collectionBadge; // entries unlocked since the book was last opened
    } else if (tile.id === 'ranking') {
      value = x.ranking && x.ranking.rank ? t('Platz {0}', x.ranking.rank) : x.ranking && x.ranking.registered ? '–' : t('NEU');
      dot = !(x.ranking && x.ranking.registered);
    } else if (tile.id === 'achievements' && x.achievements) {
      value = x.achievements.total ? `${x.achievements.unlocked}/${x.achievements.total}` : '';
      done = x.achievements.total > 0 && x.achievements.unlocked >= x.achievements.total;
      badge = x.achievements.badge;
    }
    return { value, badge, dot, done, ring };
  }

  /** Accessible name of a hub tile: "PASS: Stufe 7, 2 neu". */
  const hubLabel = (tile, s) => `${tile.label}${s.value ? ': ' + s.value : ''}${s.badge > 0 ? ', ' + t('{0} neu', s.badge) : s.dot ? ', ' + t('neu') : ''}`;
  const ringVal = (s) => String(Math.round(s.ring * 1000) / 1000);

  function hubTileHtml(t) {
    const s = hubState(t);
    const premium = t.id === 'pass' && extras.pass && extras.pass.premium;
    return (
      `<button type="button" class="vr-hub-tile${s.done ? ' is-done' : ''}${s.badge > 0 || s.dot ? ' is-news' : ''}" data-hub="${t.id}"` +
      ` style="--a:${t.color};--a-rgb:${hexToRgb(t.color)}" aria-label="${esc(hubLabel(t, s))}">` +
      (s.ring >= 0
        ? `<span class="vr-hub-ico is-ring" style="--p:${ringVal(s)}">${icon(t.icon)}${premium ? `<i class="vr-hub-crown">${icon('crown', null, { glow: false })}</i>` : ''}</span>`
        : `<span class="vr-hub-ico">${icon(t.icon)}</span>`) +
      `<span class="vr-hub-label${t.label.length > 9 ? ' is-long' : ''}"${t.short ? ` data-short="${t.short}"` : ''}><span>${t.label}</span></span>` +
      `<span class="vr-hub-val">${esc(s.value)}</span>` +
      (s.badge > 0 ? `<i class="vr-badge">${s.badge > 9 ? '9+' : s.badge}</i>` : s.dot ? '<i class="vr-hub-dot" aria-hidden="true"></i>' : '') +
      '</button>'
    );
  }

  function hubSig() {
    return hubTiles()
      .map((t) => {
        const s = hubState(t);
        return `${t.id}:${s.value}:${s.badge}:${s.dot ? 1 : 0}:${s.done ? 1 : 0}:${Math.round(s.ring * 100)}:${t.id === 'pass' && extras.pass && extras.pass.premium ? 1 : 0}`;
      })
      .join('|');
  }

  function renderHub() {
    const tiles = hubTiles();
    el.hub.innerHTML = tiles.map(hubTileHtml).join('');
    el.hub.hidden = tiles.length === 0;
    el.hub.style.setProperty('--n', String(Math.max(1, tiles.length)));
    if (open) fitHubSoon();
  }

  /**
   * A label that clips in its tile (fonts differ per platform; the css sizes are measured with
   * Bahnschrift) switches to its short form or a smaller font (fitHubLabels). And the menu must fit
   * the screen without scrolling (START never below the fold): where it does not – the safe areas
   * of a notched phone and the platform's fonts are invisible to the css container queries – the
   * runner card drops its description (.vr-menu.is-tight; weapon chip and stat bars stay).
   * Measured in the next frame (a few layout reads per menu show / shape change / resize).
   */
  let fitRaf = 0;
  function fitHubSoon() {
    if (!fitRaf) fitRaf = requestAnimationFrame(fitHub);
  }
  function fitHub() {
    fitRaf = 0;
    if (!open || !el.hub) return;
    fitHubLabels(el.hub.querySelectorAll('.vr-hub-label'));
    // layout heights (offsetHeight), never scrollHeight: the entrance animation's transforms would
    // count as overflow. .vr-menu-in grows to the scroller's content box when everything fits.
    const sc = el.scroller;
    const inner = el.menuIn;
    if (sc && inner) {
      root.classList.remove('is-tight', 'is-tighter');
      const cs = getComputedStyle(sc);
      const avail = sc.clientHeight - (parseFloat(cs.paddingTop) || 0) - (parseFloat(cs.paddingBottom) || 0);
      if (inner.offsetHeight > avail + 1) {
        root.classList.add('is-tight');
        // 2.0: still too tall (the skin bar): a smaller ship stage, compact zone tiles and chips
        if (inner.offsetHeight > avail + 1) root.classList.add('is-tighter');
      }
    }
  }
  window.addEventListener('resize', () => {
    if (open) fitHubSoon();
  });

  /** What needs new tile nodes (rare): the tile set, ring, crown, badge count, dot. */
  function hubShapeSig() {
    return hubTiles()
      .map((t) => {
        const s = hubState(t);
        return `${t.id}:${s.ring >= 0 ? 1 : 0}:${t.id === 'pass' && extras.pass && extras.pass.premium ? 1 : 0}:${s.badge}:${s.dot ? 1 : 0}`;
      })
      .join('|');
  }

  /**
   * Values, countdown and ring in place: the tile nodes stay, so focus, :active, a press in
   * progress and the badge pulse survive the DAILY countdown ticking (every second in its last hour).
   */
  function patchHub() {
    for (const t of hubTiles()) {
      const b = el.hub.querySelector(`[data-hub="${t.id}"]`);
      const v = b && b.querySelector('.vr-hub-val');
      if (!v) return renderHub();
      const s = hubState(t);
      b.classList.toggle('is-done', s.done);
      const label = hubLabel(t, s);
      if (b.getAttribute('aria-label') !== label) b.setAttribute('aria-label', label);
      if (v.textContent !== s.value) v.textContent = s.value;
      const r = s.ring >= 0 ? b.querySelector('.vr-hub-ico.is-ring') : null;
      if (r && r.style.getPropertyValue('--p') !== ringVal(s)) r.style.setProperty('--p', ringVal(s));
    }
  }

  /** "Sammelt auch offline – voll nach 8 h": the strip never says it, a tap on the empty one does. */
  const mineInfo = () => t('Sammelt auch offline – voll nach {0} h', Math.round(miningCapHours()));
  const mineLabel = (m, amount) =>
    m.amount > 0
      ? t('Mining-Bot: {0} Credits abholen', amount) + (m.full ? ' – ' + t('Speicher voll') : '')
      : `${t('Mining-Bot')}${m.rateText ? ' ' + m.rateText : ''}. ${mineInfo()}`;
  const mineVal = (m) => String(Math.round(m.pct * 1000) / 1000);

  function mineHtml() {
    const m = extras.mining;
    if (!m) return '';
    const amount = m.amountText || fmtInt(m.amount);
    const ready = m.amount > 0;
    // compact rate ("50/h"); the full text ("50 Credits/h") is in the label
    const rate = m.rate > 0 ? t('{0}/h', fmtInt(m.rate)) : m.rateText;
    return (
      `<button type="button" class="vr-mine${ready ? ' is-ready' : ' is-empty'}${m.full ? ' is-full' : ''}" data-act="mining" aria-label="${esc(mineLabel(m, amount))}"${ready ? '' : ' aria-disabled="true"'}>` +
      `<span class="vr-mine-ico">${icon('mining')}</span>` +
      '<span class="vr-mine-main">' +
      `<span class="vr-mine-top"><b>${t('MINING-BOT')}</b>${m.full ? `<em>${t('VOLL')}</em>` : rate ? `<small>${esc(rate)}</small>` : ''}</span>` +
      `<span class="vr-mine-bar" aria-hidden="true"><i style="--v:${mineVal(m)}"></i></span>` +
      '</span>' +
      `<span class="vr-mine-amt">${icon('credits', null, { glow: false })}<b>${esc(amount)}</b></span>` +
      (ready ? `<span class="vr-mine-cta">${t('ABHOLEN')}</span>` : '') +
      '</button>'
    );
  }

  const mineSig = () => {
    const m = extras.mining;
    return m ? `${m.amount}:${m.amountText}:${Math.round(m.pct * 100)}:${m.full ? 1 : 0}:${m.rate}:${m.rateText}` : '';
  };

  /** What needs a new strip (rare): present, ready (ABHOLEN), full, rate. */
  const mineShapeSig = () => {
    const m = extras.mining;
    return m ? `${m.amount > 0 ? 1 : 0}:${m.full ? 1 : 0}:${m.rate}:${m.rateText}` : '';
  };

  function renderMine() {
    el.mine.innerHTML = mineHtml();
    el.mine.hidden = !extras.mining;
  }

  /** Amount and fill bar in place (+1 credit every 20–120 s): the strip node stays. */
  function patchMine() {
    const m = extras.mining;
    const b = el.mine.firstElementChild;
    const amt = b && b.querySelector('.vr-mine-amt b');
    const bar = b && b.querySelector('.vr-mine-bar i');
    if (!m || !amt || !bar) return renderMine();
    const amount = m.amountText || fmtInt(m.amount);
    const label = mineLabel(m, amount);
    if (b.getAttribute('aria-label') !== label) b.setAttribute('aria-label', label);
    if (amt.textContent !== amount) amt.textContent = amount;
    if (bar.style.getPropertyValue('--v') !== mineVal(m)) bar.style.setProperty('--v', mineVal(m));
  }

  /** Extra square buttons in the SHOP row: login gift (claimable) and the starter offer. */
  function extraHtml() {
    let s = '';
    if (extras.login.claimable && typeof opts.onLogin === 'function') {
      s += `<button type="button" class="vr-btn vr-btn-ghost vr-btn-sq vr-btn-gift" data-act="login" aria-label="${t('Tagesbonus abholen')}">${icon('gift')}<i class="vr-badge">!</i></button>`;
    }
    if (extras.offer && typeof opts.onOffer === 'function') {
      s +=
        `<button type="button" class="vr-btn vr-btn-ghost vr-btn-sq vr-btn-offer" data-act="offer" aria-label="${t('Angebot: {0}', esc(extras.offer.name))}">` +
        `${icon('premium')}<small>${t('ANGEBOT')}</small></button>`;
    }
    return s;
  }

  const extraSig = () => `${extras.login.claimable && typeof opts.onLogin === 'function' ? 1 : 0}|${extras.offer && typeof opts.onOffer === 'function' ? extras.offer.name : ''}`;

  function renderExtra() {
    el.extra.innerHTML = extraHtml();
    el.extra.hidden = !el.extra.firstChild;
  }

  /** "+37" rises from the mining strip to the wallet (the wallet count-up does the rest). */
  function flyCredits(amount) {
    if (!el.mine || !el.wallet || prefersReducedMotion()) return;
    const from = el.mine.getBoundingClientRect();
    const to = el.wallet.getBoundingClientRect();
    const base = root.getBoundingClientRect();
    if (!from.width || !to.width) return;
    const fly = h('span', 'vr-mine-fly', `${icon('credits', null, { glow: false })}+${fmtInt(amount)}`);
    fly.setAttribute('aria-hidden', 'true');
    const x0 = from.right - 70 - base.left;
    const y0 = from.top + from.height / 2 - 12 - base.top;
    fly.style.left = x0 + 'px';
    fly.style.top = y0 + 'px';
    fly.style.setProperty('--dx', Math.round(to.left + to.width / 2 - 40 - base.left - x0) + 'px');
    fly.style.setProperty('--dy', Math.round(to.top + to.height / 2 - 12 - base.top - y0) + 'px');
    root.appendChild(fly);
    clearTimer(flyTimer);
    flyTimer = setTimer(() => {
      for (const f of root.querySelectorAll('.vr-mine-fly')) f.remove();
    }, FLY_MS);
  }

  function startState() {
    const c = chars[viewIdx];
    if (c && !c.owned) return { ok: false, reason: t('{0} gesperrt', c.name) };
    const z = zones.find((x) => x.selected);
    // 2.2 A: START plays the abyss while it is chosen (main.js) – the zone underneath does not count then
    if (z && !z.unlocked && !abyssOn()) return { ok: false, reason: t('Zone gesperrt') };
    return { ok: true, reason: '' };
  }

  /** The wallet may show a compact number ("123K"): the exact balance stays readable for assistive tech. */
  function walletTitle(credits) {
    if (!el || !el.wallet) return;
    // 2.0 credit booster: a "×2" badge on the wallet, the time left in title / aria-label
    const b = extras && extras.boost;
    const label = t('{0} Credits', fmtInt(credits)) + (b ? ' · ' + b.text : '');
    el.wallet.title = label;
    el.wallet.setAttribute('aria-label', label);
    el.wallet.classList.toggle('is-boost', !!b);
    if (b) el.wallet.setAttribute('data-boost', '×' + b.multiplier);
    else el.wallet.removeAttribute('data-boost');
  }

  function renderTop() {
    el.heat.innerHTML = topHtml();
  }

  function renderHero(dir) {
    const c = chars[viewIdx];
    el.hero.innerHTML = heroHtml(c, dir);
    el.card = el.hero.firstElementChild;
    el.prev.hidden = el.next.hidden = chars.length < 2;
    buy.restore(el.hero);
  }

  function renderZones() {
    // 2.2 A: the DER ABGRUND tile after the zones; while it is chosen no zone tile looks selected
    const a = abyssTile();
    const off = !!(a && a.selected);
    const hadAbyss = el.zones.classList.contains('has-abyss');
    el.zones.innerHTML = zones.map((z) => zoneHtml(z, off)).join('') + abyssTileHtml(a);
    el.zones.hidden = zones.length === 0;
    el.zones.classList.toggle('is-4', zones.length === 4); // 2.0: 2 × 2 (three per row is the default)
    if (a || hadAbyss) el.zones.classList.toggle('has-abyss', !!a); // portrait: its row; landscape: its column
    // 2.2 relics: the RELIKT field in its slot after the zone block (has-relic: landscape gives it a grid row)
    const had = !el.relic.hidden;
    const field = relicFieldHtml(relicField(), off);
    el.relic.innerHTML = field;
    el.relic.hidden = !field;
    root.classList.toggle('has-relic', !!field);
    if (had !== !!field || hadAbyss !== !!a) fitHubSoon(); // the field or the tile came or went – the height changed
  }

  /** Footer: SHOP badge and START state; writes the DOM only when one of them changed. */
  function renderFoot() {
    const badge = Math.max(0, num(model.shopBadge) | 0);
    const st = startState();
    const s = `${badge}|${st.ok ? 1 : 0}|${st.reason}`;
    if (s === sig.foot) return;
    sig.foot = s;
    el.badge.textContent = badge > 9 ? '9+' : String(badge);
    el.badge.hidden = badge <= 0;
    // 2.0: the singular for one purchase (screen readers read "1 Käufe" otherwise)
    el.shop.setAttribute('aria-label', badge === 1 ? t('Shop – 1 Kauf möglich') : badge > 0 ? t('Shop – {0} Käufe möglich', badge) : t('Shop'));
    el.start.classList.toggle('is-disabled', !st.ok);
    el.start.setAttribute('aria-disabled', String(!st.ok));
    el.startIco.innerHTML = icon(st.ok ? 'play' : 'lock');
    el.startWhy.textContent = st.reason;
    el.startWhy.hidden = st.ok;
  }

  function render() {
    root.className = 'vr-screen vr-menu';
    root.innerHTML =
      '<div class="vr-backdrop vr-menu-bg" aria-hidden="true"></div>' +
      '<div class="vr-scroll vr-menu-scroll"><div class="vr-menu-in">' +
      '<header class="vr-menu-top">' +
      `<div class="vr-wallet" title="${t('Credits')}">${icon('credits')}<b></b></div>` +
      '<div class="vr-menu-heat"></div>' +
      '</header>' +
      '<div class="vr-menu-mine" hidden></div>' +
      '<h1 class="vr-logo" aria-label="VOID RUNNERS"><span class="vr-logo-a" data-text="VOID">VOID</span><span class="vr-logo-b" data-text="RUNNERS">RUNNERS</span></h1>' +
      `<section class="vr-hero" aria-label="${t('Runner')}">` +
      `<button type="button" class="vr-car-nav is-prev" data-act="prev" aria-label="${t('Vorheriger Runner')}">${icon('chevLeft')}</button>` +
      '<div class="vr-car-view"></div>' +
      `<button type="button" class="vr-car-nav is-next" data-act="next" aria-label="${t('Nächster Runner')}">${icon('chevRight')}</button>` +
      '</section>' +
      `<section class="vr-skinbar" aria-label="${t('Skin')}" hidden></section>` +
      `<section class="vr-zones" aria-label="${t('Zone')}"></section>` +
      '<div class="vr-menu-relic" hidden></div>' +
      '<footer class="vr-menu-foot">' +
      `<nav class="vr-hub" aria-label="${t('Fortschritt')}" hidden></nav>` +
      '<div class="vr-menu-row">' +
      `<button type="button" class="vr-btn vr-btn-ghost vr-btn-shop" data-act="shop">${icon('shop')}<span>${t('SHOP')}</span><i class="vr-badge" hidden></i></button>` +
      '<span class="vr-menu-extra" hidden></span>' +
      `<button type="button" class="vr-btn vr-btn-ghost vr-btn-gear" data-act="settings" aria-label="${t('Einstellungen')}">${icon('gear')}</button>` +
      '</div>' +
      '<button type="button" class="vr-btn vr-btn-primary vr-btn-huge vr-btn-start" data-act="start">' +
      `<span class="vr-start-ico"></span><span class="vr-start-txt"><span>${t('START')}</span><small class="vr-start-why" hidden></small></span></button>` +
      '</footer>' +
      '</div></div>';
    const $ = (s) => root.querySelector(s);
    el = {
      wallet: $('.vr-wallet'),
      heat: $('.vr-menu-heat'),
      hero: $('.vr-car-view'),
      card: null,
      prev: $('.vr-car-nav.is-prev'),
      next: $('.vr-car-nav.is-next'),
      zones: $('.vr-zones'),
      relic: $('.vr-menu-relic'),
      skins: $('.vr-skinbar'),
      shop: $('.vr-btn-shop'),
      badge: $('.vr-badge'),
      start: $('.vr-btn-start'),
      startIco: $('.vr-start-ico'),
      startWhy: $('.vr-start-why'),
      mine: $('.vr-menu-mine'),
      hub: $('.vr-hub'),
      extra: $('.vr-menu-extra'),
      scroller: $('.vr-menu-scroll'),
      menuIn: $('.vr-menu-in'),
    };
    const wb = $('.vr-wallet b');
    // compact from 100.000 on (the heat chip shares the row); the exact balance is in title / aria-label
    walletCount = createCountUp(wb.appendChild(document.createTextNode('')), 700, fmtCompact, walletTick);
    walletCount.set(num(model.credits), false);
    walletTitle(num(model.credits));
    sig = {
      top: topSigOf(),
      chars: charSig(chars),
      zones: zonesSig(),
      skins: skinSig(skins),
      foot: '',
      hub: hubSig(),
      hubShape: hubShapeSig(),
      mine: mineSig(),
      mineShape: mineShapeSig(),
      extra: extraSig(),
    };
    root.classList.toggle('has-hub', hubTiles().length > 0);
    root.classList.toggle('has-mine', !!extras.mining);
    renderTop();
    renderHero(0);
    renderSkins();
    renderZones();
    renderFoot();
    renderMine();
    renderHub();
    renderExtra();
  }

  // 2.2 A: and whether the abyss is chosen (the chip says 'Heat gilt hier nicht' then)
  const topSigOf = () => `${num(model.heat)}|${num(model.bestHeat)}|${heatLabel(model.heatInfo)}|${model.runHeat}|${model.heatCap}|${model.heatCapText}|${abyssOn() ? 1 : 0}`;

  function indexOfChar(id) {
    for (let i = 0; i < chars.length; i++) if (chars[i].id === id) return i;
    return -1;
  }

  function selectedId(list) {
    for (let i = 0; i < list.length; i++) if (list[i].selected) return list[i].id;
    return null;
  }

  function selectedIndex(m) {
    let i = chars.findIndex((c) => c.selected);
    if (i < 0 && m && m.character && m.character.id) i = indexOfChar(m.character.id);
    return i < 0 ? 0 : i;
  }

  /** Owned character in view but not selected yet → ask main.js once (per view). */
  function syncSelection() {
    const c = chars[viewIdx];
    if (!c || !c.owned || c.selected || requested === c.id) return;
    requested = c.id;
    if (typeof opts.onCharacter === 'function') opts.onCharacter(c.id);
  }

  function setView(idx, dir) {
    if (!chars.length) return;
    const n = chars.length;
    const next = ((idx % n) + n) % n;
    if (next === viewIdx && dir) return;
    viewIdx = next;
    requested = null;
    ctx.sfx('tap'); // only user input moves the carousel (‹ ›, swipe, ←/→)
    buy.disarm();
    renderHero(prefersReducedMotion() ? 0 : dir);
    renderFoot();
    syncSelection();
  }

  // --- public --------------------------------------------------------------------------------

  function show(m, o) {
    if (open) {
      // already open (e.g. re-sent): new handlers, then a regular update – the view stays
      if (o && typeof o === 'object') opts = o;
      update(m);
      return;
    }
    opts = o && typeof o === 'object' ? o : {};
    const n = normalize(m);
    model = n.src;
    chars = n.chars;
    zones = n.zones;
    skins = n.skins;
    extras = normMenuExtras(model);
    clearTimer(leaveTimer);
    buy.reset();
    viewIdx = selectedIndex(model);
    requested = null;
    drag = null;
    render();
    root.hidden = false;
    open = true;
    armedAt = now() + (Number.isFinite(opts.armMs) ? opts.armMs : ARM_MS);
    fitHubSoon();
    ctx.changed();
  }

  function update(m) {
    if (!open) {
      if (m && typeof m === 'object') model = m;
      return;
    }
    const n = normalize(m);
    const viewId = chars[viewIdx] ? chars[viewIdx].id : null;
    const prevSel = selectedId(chars);
    const prevCredits = num(model && model.credits);
    const prevMine = extras.mining;
    model = n.src;
    chars = n.chars;
    zones = n.zones;
    skins = n.skins;
    extras = normMenuExtras(model);
    walletTitle(num(model.credits)); // 2.0: the booster badge follows a purchase (the balance may not change)
    // Selected from outside (shop purchase or WÄHLEN): the carousel follows it – otherwise
    // syncSelection() would select the runner still in view and undo the choice.
    const sel = selectedId(chars);
    const follow = sel && sel !== prevSel && sel !== requested ? indexOfChar(sel) : -1;
    const keep = follow >= 0 ? follow : viewId ? indexOfChar(viewId) : -1;
    viewIdx = keep >= 0 ? keep : selectedIndex(model);

    const credits = num(model.credits);
    if (walletCount && credits !== walletCount.value) {
      const up = credits > walletCount.value;
      walletCount.set(credits);
      walletTitle(credits);
      flip = !flip;
      el.wallet.classList.remove('pop-a', 'pop-b', 'is-up', 'is-down');
      el.wallet.classList.add(flip ? 'pop-a' : 'pop-b', up ? 'is-up' : 'is-down');
    }
    const top = topSigOf();
    if (top !== sig.top) {
      sig.top = top;
      renderTop();
    }
    const cs = charSig(chars);
    const heroDrawn = cs !== sig.chars;
    if (heroDrawn) {
      const bought = keep >= 0 && chars[viewIdx].owned && el.card && el.card.classList.contains('is-locked');
      sig.chars = cs;
      renderHero(0);
      if (bought && el.card) el.card.classList.add('is-bought');
    }
    const zs = zonesSig();
    if (zs !== sig.zones) {
      sig.zones = zs;
      renderZones();
    }
    // the dressed runner's colour too (2.0.3: NOVA looked at for a second – the menu refreshes once a
    // second – then bought left the Werkslack chip in VEX's blue: skins and runner in view were the same)
    const ks = skinSig(skins) + (chars[viewIdx] ? chars[viewIdx].id : '') + ':' + skinRunnerColor();
    if (ks !== sig.skins) {
      const shown = !!el.skins && !el.skins.hidden;
      sig.skins = ks;
      renderSkins();
      // the card previews the new skin's effect – unless it was just drawn above from this model: a
      // second draw took its purchase flash (2.0.3: the bar now also redraws when a runner is bought)
      if (!heroDrawn) renderHero(0);
      if ((!!el.skins && !el.skins.hidden) !== shown) fitHubSoon(); // the bar came or went
    }
    renderFoot();
    renderExtras(prevMine, prevCredits);
    syncSelection();
  }

  /**
   * Stage-3 blocks: only what changed; new nodes only when a block's shape changed, values are
   * patched in place. A lower mining amount + more credits = collected.
   */
  function renderExtras(prevMine, prevCredits) {
    const ms = mineSig();
    if (ms !== sig.mine) {
      sig.mine = ms;
      const shape = mineShapeSig();
      if (shape !== sig.mineShape) {
        sig.mineShape = shape;
        renderMine();
        root.classList.toggle('has-mine', !!extras.mining);
        fitHubSoon(); // the strip came or went: the height changed
      } else patchMine();
      const got = prevMine && extras.mining ? prevMine.amount - extras.mining.amount : 0;
      if (got > 0 && num(model.credits) > prevCredits) {
        const strip = el.mine.firstElementChild;
        if (strip) strip.classList.add('is-collected');
        flyCredits(Math.min(got, num(model.credits) - prevCredits));
      }
    }
    const hs = hubSig();
    if (hs !== sig.hub) {
      sig.hub = hs;
      const shape = hubShapeSig();
      if (shape !== sig.hubShape) {
        sig.hubShape = shape;
        renderHub();
        root.classList.toggle('has-hub', hubTiles().length > 0);
      } else patchHub();
    }
    const xs = extraSig();
    if (xs !== sig.extra) {
      sig.extra = xs;
      renderExtra();
    }
  }

  /** launch: START → run – the quicker, slightly zooming exit (css .vr-menu.is-launch, ≤ 200 ms). */
  function hide(launch) {
    if (!open) return;
    open = false;
    drag = null;
    buy.reset();
    if (walletCount) walletCount.stop();
    clearTimer(flyTimer);
    if (launch === true) root.classList.add('is-launch');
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

  /** on: another screen lies on top (loops rest); under: it is opaque (menu not painted). */
  function setCovered(on, under) {
    root.classList.toggle('is-covered', !!on);
    root.classList.toggle('is-under', !!(on && under));
    if (on) buy.disarm();
  }

  // --- actions -------------------------------------------------------------------------------

  function shake(target) {
    if (!target) return;
    flip = !flip;
    target.classList.remove('shake-a', 'shake-b');
    target.classList.add(flip ? 'shake-a' : 'shake-b');
  }

  /** Tap on the empty mining strip: what the bot does (at most every TIP_MS – no toast pile). */
  function mineTip() {
    if (!extras.mining || typeof ctx.toast !== 'function' || now() - tipAt < TIP_MS) return;
    tipAt = now();
    ctx.toast(mineInfo(), 'info', { icon: 'mining' });
  }

  function start() {
    const st = startState();
    if (!st.ok) {
      shake(el.start);
      const priceBtn = el.hero.querySelector('.vr-price');
      if (priceBtn) shake(priceBtn.closest('.vr-char-buy'));
      ctx.sfx('error');
      return;
    }
    const c = chars[viewIdx];
    const z = zones.find((x) => x.selected);
    const cb = opts.onStart;
    ctx.sfx('start');
    hide(true); // the launch fade runs over the first frames of the run – it never waits
    if (typeof cb === 'function') cb({ characterId: c ? c.id : null, zoneIndex: z ? z.index : null });
  }

  function pickZone(btn) {
    const index = Number(btn.getAttribute('data-zone'));
    const z = zones.find((x) => x.index === index);
    if (!z) return;
    if (!z.unlocked) {
      shake(btn);
      ctx.sfx('error');
      return;
    }
    ctx.sfx('tap');
    // 2.2 A: a zone tile leaves the abyss – also the zone that stayed selected underneath (main.js takes the choice back)
    const a = abyssOn() ? abyssTile() : null;
    if (z.selected && !a) return;
    for (const x of zones) x.selected = x === z; // optimistic; updateMenu() confirms
    if (a) a.selected = false;
    sig.zones = zonesSig();
    renderZones();
    if (a) {
      sig.top = topSigOf();
      renderTop();
    }
    renderFoot();
    if (typeof opts.onZone === 'function') opts.onZone(index);
  }

  /** 2.2 A: the DER ABGRUND tile – chosen or left at once (optimistic), then onAbyss(on); updateMenu() confirms. */
  function pickAbyss() {
    const a = abyssTile();
    if (!a) return;
    ctx.sfx('tap');
    const on = !a.selected;
    const redraw = () => {
      sig.zones = zonesSig();
      renderZones();
      sig.top = topSigOf();
      renderTop();
      renderFoot();
    };
    a.selected = on;
    redraw();
    const res = opts.onAbyss(on);
    // refused (main.js returns the choice now) and no updateMenu came meanwhile: back to what holds
    if (typeof res === 'boolean' && res !== on && open && abyssTile() === a) {
      a.selected = res;
      redraw();
    }
  }

  root.addEventListener('click', (e) => {
    if (!open || root.classList.contains('is-covered')) return;
    if (suppressClick) {
      suppressClick = false;
      return;
    }
    if (now() < armedAt) return;
    const b = e.target.closest('button');
    if (!b || !root.contains(b)) return;
    if (buy.tap(b)) return;
    const act = b.getAttribute('data-act');
    if (b.hasAttribute('data-zone')) return pickZone(b);
    if (act === 'abyss') return pickAbyss(); // 2.2 A: the fifth tile
    if (b.hasAttribute('data-skin')) return pickSkin(b); // 2.0 skin bar
    if (act === 'prev') return setView(viewIdx - 1, -1);
    if (act === 'next') return setView(viewIdx + 1, 1);
    if (act === 'start') return start();
    buy.disarm();
    // every other button opens a screen (main.js shows it) – one 'open' for the press
    const opener = (fn) => {
      ctx.sfx('open');
      fn();
    };
    if (act === 'shop' && typeof opts.onShop === 'function') return opener(opts.onShop);
    // the skin bar's "+" (shop, SKINS tab) – 2.0.1: until then it called opener above its declaration
    // (temporal dead zone: a ReferenceError on every tap, the shop never opened)
    if (act === 'skinshop' && typeof opts.onSkinShop === 'function') return opener(opts.onSkinShop);
    if (act === 'settings' && typeof opts.onSettings === 'function') return opener(opts.onSettings);
    // 2.1: the runner card's mastery badge opens the mastery window on that runner
    if (act === 'mastery' && typeof opts.onMastery === 'function') return opener(() => opts.onMastery(b.getAttribute('data-runner') || ''));
    // 2.2 relics: the RELIKT field opens the picker (main.js shows it)
    if (act === 'relic' && typeof opts.onRelic === 'function') return opener(opts.onRelic);
    const hub = b.getAttribute('data-hub');
    if (hub) {
      const t = HUB.find((x) => x.id === hub);
      if (t && typeof opts[t.cb] === 'function') opener(opts[t.cb]);
      return;
    }
    if (act === 'mining') {
      if (extras.mining && extras.mining.amount > 0 && typeof opts.onMining === 'function') {
        b.classList.add('is-busy'); // until updateMenu brings the claimed state (or a moment passed)
        setTimer(() => b.classList.remove('is-busy'), 1500);
        ctx.sfx('claim');
        opts.onMining();
      } else {
        shake(b);
        mineTip();
        ctx.sfx('error');
      }
      return;
    }
    if (act === 'login' && typeof opts.onLogin === 'function') return opener(opts.onLogin);
    if (act === 'offer' && typeof opts.onOffer === 'function') return opener(opts.onOffer);
    ctx.sfx('tap');
  });
  root.addEventListener('contextmenu', (e) => e.preventDefault());

  // Swipe on the carousel: the card follows the finger, a flick of SWIPE_PX changes the runner.
  root.addEventListener('pointerdown', (e) => {
    suppressClick = false;
    if (!open || !isPrimaryPress(e) || !el.hero || !el.hero.contains(e.target)) return;
    drag = { id: e.pointerId, x0: e.clientX, y0: e.clientY, dx: 0, active: false };
  });
  root.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id || !el.card) return;
    const dx = e.clientX - drag.x0;
    const dy = e.clientY - drag.y0;
    if (!drag.active) {
      if (Math.abs(dx) < DRAG_START_PX || Math.abs(dx) < Math.abs(dy)) {
        if (Math.abs(dy) > DRAG_START_PX) drag = null; // vertical: let the page scroll
        return;
      }
      drag.active = true;
      el.card.classList.add('is-dragging');
      try {
        root.setPointerCapture(e.pointerId);
      } catch {
        // pointer already gone
      }
    }
    drag.dx = dx;
    el.card.style.transform = `translateX(${Math.round(dx * 0.85)}px)`;
  });
  const endDrag = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag;
    drag = null;
    if (!d.active) return;
    suppressClick = true; // the click after a swipe must not tap a button
    setTimer(() => (suppressClick = false), 0);
    if (el.card) {
      el.card.classList.remove('is-dragging');
      el.card.style.transform = '';
    }
    if (e.type === 'pointerup' && Math.abs(d.dx) >= SWIPE_PX && chars.length > 1) {
      setView(viewIdx + (d.dx < 0 ? 1 : -1), d.dx < 0 ? 1 : -1);
    }
  };
  root.addEventListener('pointerup', endDrag);
  root.addEventListener('pointercancel', endDrag);

  function onKey(e) {
    if (!open) return false;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      const dir = e.key === 'ArrowLeft' ? -1 : 1;
      if (chars.length > 1) setView(viewIdx + dir, dir);
      return true;
    }
    if (e.key === 'Enter' || e.key === ' ' || e.code === 'Space') {
      if (e.target && e.target.closest && e.target.closest('button') && root.contains(e.target)) return false;
      if (!e.repeat && now() >= armedAt) start();
      return true;
    }
    return false;
  }

  return {
    show,
    update,
    hide,
    setCovered,
    isOpen: () => open,
    onKey,
  };
}
