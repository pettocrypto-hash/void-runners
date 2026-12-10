// Results screen after a run: "SIGNAL VERLOREN" (dead), "RUN AUFGEGEBEN" (abandoned) or
// "EXTRAKTION ERFOLGREICH" (extracted), credits count-up (collected → kept), the stage-2 reward
// block, stats grid, weapon/passive list and a huge one-tap "NOCHMAL" (+ "MENÜ" with onMenu).
// Enter/Space restarts.
//
//   ui.showResults(summary, { onRestart, onMenu?, notes?, reward?, explainDeath?, armMs?,
//                             onDouble?, doubleAvailable?, noAds? })
//   ui.updateResults(reward)          // after CREDITS VERDOPPELN: kept credits + balance count up
//
// reward (RunReward §13.4, from meta/progression.applyRunResult): { credits, balance, heatBefore,
// heatAfter, zoneUnlocked, records: [{ key, value, prev }], firstExtraction, firstBossKill,
// duplicate } → "Kontostand" counting up to the new balance (+credited), heat before → after
// (up amber, down red), a "NEUE ZONE FREI" banner, REKORD ribbons on the stat tiles / credits and
// short notes for the first extraction / first boss kill. The first-death explanation ("Nur 30 %
// behalten – extrahiere für 100 %") shows with explainDeath: true, reward.firstDeath: true or a
// note of kind 'explain' – directly under the credits card, so it is visible without scrolling
// even with three header notes and every stage-3 row below it (§14.1).
// Stage 3 (§14.5/§14.7): reward.notes (near misses, 'near' first in the header, visible without
// scrolling; merged with opts.notes, duplicates dropped), reward.daily (score, rank, best, daily
// reward), reward.passXp / passTierUps, reward.missions (completed), reward.achievements
// (unlocked) and reward.collectionNew as compact rows/chips. CREDITS VERDOPPELN ▶ (inside the
// credits card) with opts.onDouble when opts.doubleAvailable === true (or, if that option is left
// out, reward.adDouble.available); opts.noAds drops the play icon. A tap calls onDouble() (may
// return a Promise: the button waits; { ok: false } / false re-enables it); main.js then calls
// updateResults(reward with the new balance) → doubled state with a count-up; notes that reward
// no longer carries (recomputed with the doubled balance) leave the header, new ones join it.
// Time tiles use "m:ss" (ARCHITECTURE §14.1).
// 2.1 mastery: opts.mastery (views.masteryRunModel(reward.mastery), main.js finishRun) → the row MEISTERSCHAFT
// after the pass row (masteryRowHtml): runner, +XP, level label, a level reached highlighted, the weapons.
// Mastery part 2 (ARCHITECTURE §35): opts.weaponMarks (views.weaponMarksModel(profile) after the run) puts
// each weapon's mastery mark I–X at its symbol in the weapon list (weaponsHtml).
// 2.2 relics (PLAN-2.2.md §2): opts.relic (views.relicMarkModel(summary): { id, name, icon, color }, null without one)
// → the mark 'RELIKT · Glasherz' in the kicker line (relicMarkHtml; that line then shows on short screens too, css
// .vr-res-kicker.has-relic); reward.relicsUnlocked (RunReward: [{ id, name, icon, color }], also after a daily) → a
// row 'Neues Relikt: …' per relic with where to put it on, after the unlock rows of zones and special attacks.
// 2.2 C weekly challenge: a summary with summary.weekly (the week's Monday key, not a daily) is a weekly run – the
// kicker 'WOCHEN-HERAUSFORDERUNG', no heat change (heat stays, like the daily), no relic mark, and opts.weekly
// (views.weeklyResultModel(reward.weekly), models.normWeeklyResult) → the weekly card after the daily card's place:
// points, place, best and each tier – paid now, 'schon erhalten' (an earlier run of the week) or open.
// 2.2 A DER ABGRUND (A2-SCHNITTSTELLE.md §2): opts.abyssRun (the summary carries an abyss marker) – no heat change
// (an abyss run leaves the heat as it is), no zone in the sub line (the abyss plays on zone 4's ground), no relic mark;
// opts.abyss (views.abyssResultModel(reward.abyss), models.normAbyssResult; null for a broken depth or a run booked
// before) → the kicker 'DER ABGRUND · TIEFE 14' ('DER ABGRUND' without a card) and the abyss card where the heat change
// stood (abyssCardHtml): the headline ('Gefallen in Tiefe 14'), the time, the best ('Neue beste Tiefe!'), the title and
// frame of the best depth, the next title, and the credit cap's line when the run reached it.
// 2.0 Phase 6: "NÄCHSTES ZIEL" under the balance (models.runGoal from the MenuModel / ShopModel the UI
// saw before the run, ctx.models(): something affordable, the frontier zone's boss or the credits to
// the cheapest purchase, with a bar of what this result added; recomputed after a double), beaten
// records name the old value ("bisher 4:12") and get a header note, an achievement's skin gets its
// own line with "NEU" (not when the MenuModel listed it as owned). 2.0 QA: the damage tile shows the
// whole output and the build's multiplier per hit ("×2,30 pro Treffer", damageTile) – the multiplier is
// what shows a purchase, the total follows the horde.
// Stage 4 (§15.4): every count-up frame that shows a new number ticks onSfx('count', progress)
// (throttled to ≈ 15 per second in ui/sfx.js); the reward rows (pass XP, missions, achievements, new
// collection entries) appear one after another ROW_GAP_MS apart and each plays its sound when it
// appears – 'tierUp' (pass row with a new tier), 'mission', 'achievement' – so there is never more
// than one row sound per 250 ms. Leaving the screen cancels whatever has not played yet. NOCHMAL
// ('start') stays armed after ARM_MS like before and sits in the thumb zone; MENÜ plays 'close'.
//
// The restart button arms after ARM_MS so a frantic tap during the death moment cannot skip
// the screen; the entrance animation ends at the same time, so the delay is not noticeable.

import { icon, hasIcon } from '../icons.js';
import {
  clamp01,
  createCountUp,
  easeOutCubic,
  esc,
  fmtBig,
  fmtCompact,
  fmtDec,
  fmtDur,
  fmtHeat,
  fmtInt,
  h,
  hexToRgb,
  isFailure,
  isThenable,
  masteryMarkHtml,
  nbsp,
  now,
  prefersReducedMotion,
  safeColor,
} from '../dom.js';
import { characterName, entryInfo, evolutionOf, itemColor, itemIcon, itemName, kindColor, skinInfo, zoneName, zonePalette } from '../data.js';
import { normAbyssResult, normMasteryRun, normRelicMark, normRunExtras, normWeaponMarks, normWeeklyResult, runGoal, weekKey } from '../models.js';
import { clearTimer, setTimer } from '../../core/timers.js';
import { NUM, t } from '../../core/i18n.js';

const ARM_MS = 520;
const LEAVE_MS = 220;
const COUNT_MS = 900;
const KEPT_DELAY_MS = 420;
const KEPT_MS = 800;
const BAL_DELAY_MS = 900;
const BAL_MS = 750;
const MAX_NOTES = 5;
const MAX_CHIPS = 8;
export const ROW_START_MS = 700; // first reward row (the credits are counting by then)
export const ROW_GAP_MS = 300; // ≥ 250 ms between two row sounds
const LATE_ROW_MS = 350; // an achievement the doubled credits unlocked: after the engine's 'reward' sound

const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const NOTE_RANK = { warn: 0, record: 1, near: 2, good: 3, info: 4, explain: 5 };
const RECORD_LABEL = { time: t('Zeit'), kills: t('Kills'), level: t('Level'), combo: t('Combo'), credits: t('Credits') };
const PCT = NUM.pct.replace(' ', '&nbsp;'); // "(30 %)" never wraps (German) / "(30%)" (English)

function noteOf(n) {
  const note = typeof n === 'string' ? { text: n } : n && typeof n === 'object' ? n : null;
  return note && note.text ? note : null;
}

/** opts.notes + reward.notes: duplicates (same text) dropped, warnings first, near misses early. */
function mergeNotes(...lists) {
  const seen = new Set();
  const out = [];
  for (const list of lists) {
    if (!Array.isArray(list)) continue;
    for (const n of list) {
      const note = noteOf(n);
      if (!note) continue;
      const key = String(note.text);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(note);
    }
  }
  const rank = (n) => (n.kind in NOTE_RANK ? NOTE_RANK[n.kind] : 4);
  return out.map((n, i) => ({ n, i })).sort((a, b) => rank(a.n) - rank(b.n) || a.i - b.i).map((x) => x.n);
}

/** The texts of a notes list (strings or { text }). */
function noteTexts(list) {
  const out = new Set();
  if (Array.isArray(list)) {
    for (const n of list) {
      const note = noteOf(n);
      if (note) out.add(String(note.text));
    }
  }
  return out;
}

function noteHtml(note) {
  if (!note || !note.text || note.kind === 'explain') return '';
  const kind = /^(record|near|good|warn|info)$/.test(note.kind) ? note.kind : 'info';
  const ic = note.icon && hasIcon(note.icon) ? note.icon : kind === 'record' ? 'trophy' : kind === 'near' ? 'arrowUp' : kind === 'warn' ? 'warn' : 'star';
  // nbsp: "7 % HP", "10 s", "37 Credits" never wrap apart (the notes come as plain text)
  return `<span class="vr-note k-${kind}">${icon(ic, null, { glow: false })}<span>${esc(nbsp(note.text))}</span></span>`;
}

/** The run's weapons; marks = views.weaponMarksModel (mastery part 2: the mark at the symbol, by the weapon's own id). */
export function weaponsHtml(s, marks = null) {
  const ws = Array.isArray(s.weapons) ? s.weapons : [];
  const mm = normWeaponMarks(marks);
  let out = '';
  for (let i = 0; i < ws.length; i++) {
    const w = ws[i];
    if (!w || !w.id) continue;
    const evoId = w.evolved ? evolutionOf(w.id)?.id : '';
    const id = evoId || w.id;
    const color = itemColor(id) || kindColor('weapon');
    const lvl = Math.max(1, w.level | 0);
    out +=
      `<li class="vr-w${w.evolved ? ' is-evo' : ''}" style="--c:${color};--c-rgb:${hexToRgb(color)};--i:${i}">` +
      `<span class="vr-w-ico">${icon(itemIcon(id), color)}${masteryMarkHtml(typeof w.id === 'string' ? mm[w.id] : null)}</span>` +
      `<span class="vr-w-main"><span class="vr-w-name">${esc(itemName(id))}</span>` +
      `<span class="vr-w-lvl">${w.evolved ? `<span class="vr-evo-badge">★ ${t('EVO')}</span>` : ''}${t('Stufe {0}', lvl)}</span></span>` +
      '</li>';
  }
  return out;
}

function passivesHtml(s) {
  const ps = s.passives && typeof s.passives === 'object' ? s.passives : {};
  let out = '';
  for (const id in ps) {
    const lvl = ps[id] | 0;
    if (lvl <= 0) continue;
    const color = itemColor(id) || kindColor('passive');
    out +=
      `<span class="vr-inv-tile is-passive" style="--c:${color};--c-rgb:${hexToRgb(color)}" title="${esc(itemName(id))}">` +
      `${icon(itemIcon(id), color, { glow: false })}<b>${lvl}</b></span>`;
  }
  return out;
}

/**
 * 2.0 QA (player report on Kernboost): the damage tile shows the run's whole output (summary.damageOutput,
 * every hit in full, overkill included – the capped damageDealt stayed flat or dropped with more damage)
 * and the build's multiplier per hit (summary.damageMult = stats.damage: runner, shop upgrades,
 * Kernboost, passives). 2.0.1: only the multiplier shows a purchase. The total follows the horde the run
 * spawned – measured (VOID-KERN, heat 3, max meta): one Kernboost level −0.2 %, all 25 levels +5 % in
 * 300 s and +0.4 % over a full run, for +28 % per hit (a stronger build kills the same enemies, and the
 * boss sooner). A summary without the fields (main.js fallbackSummary) shows damageDealt and no
 * multiplier. In landscape the tile is a fifth of the row (≈ 56 px for the number at 740 px): there a
 * total of 100.000 and more shows its short form ("694K", "1,00M", css/landscape.css) – the full
 * "694.374" was cut to "69…".
 */
export function damageTile(s) {
  const total = s.damageOutput != null && Number.isFinite(Number(s.damageOutput)) ? Number(s.damageOutput) : num(s.damageDealt);
  const mult = num(s.damageMult);
  const full = fmtBig(total);
  const short = fmtCompact(total);
  // two <b>, not spans inside one: `.vr-stat span` is the tile's label style
  const value = short === full ? `<b>${full}</b>` : `<b class="vr-stat-long">${full}</b><b class="vr-stat-short">${short}</b>`;
  return (
    `<div class="vr-stat is-wide" style="--i:4"><span>${t('Schaden')}</span>${value}` +
    (mult > 0 ? `<small class="vr-stat-sub">${t('×{0} pro Treffer', fmtDec(mult, 2))}</small>` : '') +
    '</div>'
  );
}

/** "Heat 2 → 3" with direction (extraction raises heat: amber, risk and reward; death lowers it: red). */
function heatChangeHtml(before, after) {
  const b = num(before);
  const a = num(after);
  if (a === b) {
    return `<span class="vr-rw-heat is-same">${icon('heat', null, { glow: false })}<span>${t('Heat bleibt {0}', `<b>${esc(fmtHeat(a))}</b>`)}</span></span>`;
  }
  const up = a > b;
  return (
    `<span class="vr-rw-heat ${up ? 'is-up' : 'is-down'}">${icon('heat', null, { glow: false })}` +
    `<span>${t('Heat {0} → {1}', esc(fmtHeat(b)), `<b>${esc(fmtHeat(a))}</b>`)}</span>${icon(up ? 'arrowUp' : 'arrowDown', null, { glow: false, cls: 'vr-rw-dir' })}</span>`
  );
}

/** 2.2 C: a weekly run (RunSummary.weekly is its Monday key; the daily flag wins, as in meta/weekly.js). */
function weekRun(s) {
  return !!s && !s.daily && weekKey(s.weekly) !== null;
}

/** Daily result card: score, rank, best (+ "NEUER BESTWERT"), the day's first-run reward. */
function dailyHtml(d) {
  if (!d) return '';
  const rank = d.rank > 0 ? (d.boardSize > 1 ? t('Platz {0} von {1}', `<b>${d.rank}</b>`, d.boardSize) : t('Platz {0}', `<b>${d.rank}</b>`)) : '';
  const best = d.best > 0 && !d.isBest ? t('Bestwert {0}', `<b>${fmtInt(d.best)}</b>`) : '';
  const meta = [rank, best].filter(Boolean).join('<i>·</i>');
  const r = d.reward;
  const rw = r
    ? `<div class="vr-rd-reward">${icon('gift', null, { glow: false })}<span>${t('Tagesbelohnung')}</span>` +
      (r.credits ? `<b>${icon('credits', null, { glow: false })}+${fmtInt(r.credits)}</b>` : '') +
      (r.passXp ? `<b class="is-xp">${t('+{0} Pass-XP', fmtInt(r.passXp))}</b>` : '') +
      '</div>'
    : '';
  return (
    `<div class="vr-rd${d.isBest ? ' is-best' : ''}">` +
    `<div class="vr-rd-top">${icon('daily', null, { glow: false })}<span>${t('DAILY-ERGEBNIS')}</span>${d.isBest ? `<em class="vr-rd-new">${t('NEUER BESTWERT')}</em>` : ''}</div>` +
    `<div class="vr-rd-main"><b class="vr-rd-score">${fmtInt(d.score)}</b><small>${t('Punkte')}</small>${meta ? `<span class="vr-rd-meta">${meta}</span>` : ''}</div>` +
    rw +
    '</div>'
  );
}

/**
 * 2.2 C: the weekly card (models.normWeeklyResult of views.weeklyResultModel(reward.weekly)) – the run's points,
 * its place on the week's board, the best, and the three tiers: paid now ('+100 Credits + 100 Pass-XP'), paid by
 * an earlier run of the week ('schon erhalten') or still open ('–').
 */
export function weeklyCardHtml(w) {
  if (!w) return '';
  const rank = w.rank > 0 ? t('Platz {0}', `<b>${w.rank}</b>`) : '';
  const best = w.best > 0 && !w.isBest ? t('Bestwert {0}', `<b>${fmtInt(w.best)}</b>`) : '';
  const meta = [rank, best].filter(Boolean).join('<i>·</i>');
  const tiers = w.tiers
    .map((x) => {
      const state = x.paidNow ? ' is-now' : x.earlier ? ' is-earlier' : x.done ? ' is-done' : '';
      const name = t('Stufe {tier}').replace('{tier}', x.tier);
      return (
        `<li class="vr-rwk-tier${state}" data-tier="${x.tier}">` +
        `${icon(x.paidNow || x.earlier || x.done ? 'check' : 'lock', null, { glow: false })}` +
        `<span class="vr-rwk-goal"><small>${esc(name)}</small>${esc(x.goalText)}</span>` +
        `<b class="vr-rwk-st">${esc(x.statusText)}</b></li>`
      );
    })
    .join('');
  return (
    `<div class="vr-rd is-week${w.isBest ? ' is-best' : ''}">` +
    `<div class="vr-rd-top">${icon('medal', null, { glow: false })}<span>${t('WOCHEN-ERGEBNIS')}</span>${w.isBest ? `<em class="vr-rd-new">${t('NEUER BESTWERT')}</em>` : ''}</div>` +
    `<div class="vr-rd-main"><b class="vr-rd-score">${fmtInt(w.score)}</b><small>${t('Punkte')}</small>${meta ? `<span class="vr-rd-meta">${meta}</span>` : ''}</div>` +
    (tiers ? `<ol class="vr-rwk-tiers">${tiers}</ol>` : '') +
    '</div>'
  );
}

/**
 * 2.2 A: the abyss card (models.normAbyssResult of views.abyssResultModel(reward.abyss)) in the daily card's look, in the
 * abyss violet and with the frame of the best depth: the headline ('Ausgestiegen in Tiefe 14' / 'Gefallen in Tiefe 14')
 * with 'Neue beste Tiefe!', the depth large with the time and (not a new best) the best depth, then the title and frame
 * of the best depth, the next title, 2.3 C the wage ('Lohn 450 · 2 Pakte +40 %') and D the marks of the pacts taken (in
 * their colours, in order).
 */
export function abyssCardHtml(a) {
  if (!a) return '';
  const meta = [a.timeText ? `${icon('clock', null, { glow: false })}<b>${esc(a.timeText)}</b>` : '', !a.isBest && a.bestText ? esc(a.bestText) : '']
    .filter(Boolean)
    .join('<i>·</i>');
  const line = (cls, ico, text) => (text ? `<li class="vr-rab-${cls}">${icon(ico, null, { glow: false })}<span>${esc(text)}</span></li>` : '');
  const lines =
    line('title', 'medal', a.titleText) +
    (a.frameText ? `<li class="vr-rab-frame${a.frame ? ' fr-' + a.frame : ''}"><i class="vr-rab-sw" aria-hidden="true"></i><span>${esc(a.frameText)}</span></li>` : '') +
    line('next', 'down', a.nextText) +
    line('wage', 'credits', a.wageText) +
    pactMarksLi(a.pacts);
  // 2.3 A: the card in the abyss's look – cracked dark ground in the colour of the depth's block (a.color: a plain colour
  // from the normaliser), the depth big behind it (decoration: the score line says it)
  const blk = safeColor(a.color) || '#b06bff'; // a plain colour only: it goes into a style attribute
  return (
    `<div class="vr-rd is-abyss${a.isBest ? ' is-best' : ''}${a.frame ? ' fr-' + a.frame : ''}${a.exited ? ' is-exit' : ''}" data-depth="${esc(String(a.depth))}" style="--blk:${esc(blk)};--blk-rgb:${esc(hexToRgb(blk, '176, 107, 255'))}">` +
    `<span class="vr-rd-deep" aria-hidden="true">${esc(String(a.depth))}</span>` +
    `<div class="vr-rd-top">${icon(a.exited ? 'portal' : 'down', null, { glow: false })}<span>${esc(a.headline)}</span>` +
    (a.isBest && a.isBestText ? `<em class="vr-rd-new">${esc(a.isBestText)}</em>` : '') +
    '</div>' +
    `<div class="vr-rd-main"><b class="vr-rd-score">${esc(a.depthText || String(a.depth))}</b>${meta ? `<span class="vr-rd-meta">${meta}</span>` : ''}</div>` +
    (lines ? `<ul class="vr-rab-lines">${lines}</ul>` : '') +
    '</div>'
  );
}

function rewardBits(r) {
  if (!r) return '';
  let s = '';
  if (r.credits) s += `<b class="vr-pg-cr">${icon('credits', null, { glow: false })}+${fmtInt(r.credits)}</b>`;
  if (r.passXp) s += `<b class="vr-pg-xp">${t('+{0} XP', fmtInt(r.passXp))}</b>`;
  if (r.skin) {
    const sk = skinInfo(r.skin);
    const c = (sk && sk.color) || '#ffd23f';
    s += `<b class="vr-pg-skin" style="--s:${c}">${icon('ship', c, { glow: false })}${esc(sk ? sk.name : r.skin)}</b>`;
  }
  return s;
}

/**
 * 2.0 Phase 6: a skin an achievement brought, on its own line under the name – "NEU" unless the
 * MenuModel from before the run lists it as owned (then meta paid the duplicate credits instead).
 */
function skinLine(id, owned) {
  const sk = skinInfo(id);
  const c = (sk && sk.color) || '#ffd23f';
  return (
    `<span class="vr-pg-newskin" style="--s:${c};--s-rgb:${hexToRgb(c)}">${icon('ship', c, { glow: false })}` +
    `<span>${t('Skin {0}', `<b>${esc(sk ? sk.name : id)}</b>`)}</span>${owned ? '' : `<em>${t('NEU')}</em>`}</span>`
  );
}

/** The skins owned before the run (cached MenuModel.skins), or null when unknown. */
function ownedSkins(seen) {
  const list = seen && seen.menu && Array.isArray(seen.menu.skins) ? seen.menu.skins : null;
  return list ? new Set(list.map((k) => k && k.id).filter(Boolean)) : null;
}

/** Record values as their tiles show them ("bisher 4:12", "bisher ×48"). */
function recordText(key, v) {
  if (key === 'time') return fmtDur(v);
  if (key === 'combo') return '×' + fmtInt(v);
  return fmtInt(v);
}

/**
 * 2.0 Phase 6 "NÄCHSTES ZIEL" (models.runGoal): a purchase (affordable now, or the credits still
 * missing) with a bar – dim up to the balance before this result, bright for what it added; the
 * bright part fills from `from` (the share shown before: the balance before the run, or the last
 * value after a double) – or the boss that opens the next zone.
 */
function goalHtml(g, from) {
  if (!g) return '';
  if (g.kind === 'zone') {
    return (
      `<div class="vr-goal is-zone" style="--g:${g.color};--g-rgb:${hexToRgb(g.color)}">${icon('boss', null, { glow: false })}` +
      `<span class="vr-goal-t"><small>${t('Nächstes Ziel')}</small><span>${t('Besiege {0}, um {1} freizuschalten', `<b>${esc(g.boss)}</b>`, `<b>${esc(g.zone)}</b>`)}</span></span></div>`
    );
  }
  const ic = hasIcon(g.icon) ? g.icon : 'shop';
  const p = (v) => String(Math.round(clamp01(v) * 1000) / 1000);
  const text =
    g.missing > 0
      ? g.missing === 1
        ? t('Noch {0}&nbsp;Credit bis {1}', `<b>${fmtInt(g.missing)}</b>`, `<b>${esc(g.name)}</b>`)
        : t('Noch {0}&nbsp;Credits bis {1}', `<b>${fmtInt(g.missing)}</b>`, `<b>${esc(g.name)}</b>`)
      : g.more > 0
        ? t('Im Shop bezahlbar: {0} und {1}&nbsp;weitere', `<b>${esc(g.name)}</b>`, `<b>${fmtInt(g.more)}</b>`)
        : t('Im Shop bezahlbar: {0}', `<b>${esc(g.name)}</b>`);
  return (
    `<div class="vr-goal is-buy${g.missing > 0 ? '' : ' is-ready'}" style="--g:${g.color};--g-rgb:${hexToRgb(g.color)};--p0:${p(g.before)};--pf:${p(from == null ? g.before : from)};--p:${p(g.have)}">` +
    `${icon(ic, g.color, { glow: false })}` +
    `<span class="vr-goal-t"><small>${t('Nächstes Ziel')}</small><span>${text}</span>` +
    '<span class="vr-goal-bar" aria-hidden="true"><i class="is-gain"></i><i class="is-before"></i></span></span></div>'
  );
}

/** 2.3 D: the pacts an abyss run took (normalized marks) as one line of chips – '' without any. */
function pactMarksLi(list) {
  if (!Array.isArray(list) || list.length === 0) return '';
  const chips = list
    .map((m) => `<span class="vr-rab-pact" style="--p:${m.color};--p-rgb:${hexToRgb(m.color)}">${icon(m.icon, null, { glow: false })}<b>${esc(m.name)}</b></span>`)
    .join('');
  return `<li class="vr-rab-pacts" aria-label="${esc(t('Pakte: {0}', list.map((m) => m.name).join(', ')))}">${chips}</li>`;
}

/** Row attributes: its sound (data-sfx) and its entrance delay (--d), see ROW_START_MS / ROW_GAP_MS. */
function rowAttrs(k, sound) {
  return `${sound ? ` data-sfx="${sound}"` : ''} style="--d:${ROW_START_MS + k * ROW_GAP_MS}ms"`;
}

/** 2.2 relics: the relic a run wore (a normalized mark, models.normRelicMark) in the kicker line – '' without one. */
export function relicMarkHtml(m) {
  if (!m) return '';
  return (
    `<span class="vr-rs-relic" style="--r:${m.color};--r-rgb:${hexToRgb(m.color)}">${icon(m.icon, null, { glow: false })}` +
    `<span>${t('RELIKT')} · <b>${esc(m.name)}</b></span></span>`
  );
}

function achievementRow(a, attrs = '', owned = null) {
  // 2.0 Phase 6: a skin reward gets its own line with "NEU"; credits / XP stay on the right
  const r = a.reward;
  const skin = r && r.skin ? skinLine(r.skin, !!(owned && owned.has(r.skin))) : '';
  const right = skin ? rewardBits({ credits: r.credits, passXp: r.passXp }) : a.rewardText ? `<b>${esc(a.rewardText)}</b>` : rewardBits(r);
  return (
    `<li class="vr-pg is-ach${skin ? ' has-skin' : ''}" data-ach="${esc(a.id)}"${attrs}>${icon('trophy', null, { glow: false })}<span class="vr-pg-t"><small>${t('Erfolg')}</small>${esc(a.name)}${skin}</span>` +
    `<span class="vr-pg-rw">${right}</span></li>`
  );
}

/**
 * 2.1 mastery: the row MEISTERSCHAFT (opts.mastery = views.masteryRunModel(reward.mastery), normalized by
 * models.normMasteryRun) – the runner's name, its level label and '+118 XP'; a level reached in this run is
 * highlighted (is-up, the arrow badge); the weapons that gained XP as compact chips (name, +XP, level label).
 * '' when the run brought no mastery XP. `attrs`: rowAttrs (sound, entrance delay).
 */
export function masteryRowHtml(m, attrs = '') {
  if (!m || (!m.runner && !(m.weapons && m.weapons.length))) return '';
  const r = m.runner;
  const lvl = (text, up) =>
    text ? (up ? `<em class="vr-pg-up">${icon('arrowUp', null, { glow: false })}${esc(text)}</em>` : `<em class="vr-pg-lvl">${esc(text)}</em>`) : '';
  const head = r
    ? `<span class="vr-pg-ma"><b style="--c:${r.color}">${esc(r.name)}</b>${lvl(r.levelText, r.levelUp)}</span>`
    : '';
  let chips = '';
  for (const w of m.weapons || []) {
    chips +=
      `<span class="vr-pg-chip vr-pg-mw${w.levelUp ? ' is-up' : ''}" style="--c:${w.color}">${icon(hasIcon(w.icon) ? w.icon : 'fallback', w.color, { glow: false })}` +
      `<span>${esc(w.name)}</span><b>${esc(w.gainText)}</b>${w.levelText ? `<small>${w.levelUp ? icon('arrowUp', null, { glow: false }) : ''}${esc(w.levelText)}</small>` : ''}</span>`;
  }
  const up = !!(r && r.levelUp) || (m.weapons || []).some((w) => w.levelUp);
  return (
    `<li class="vr-pg is-mastery${up ? ' is-up' : ''}"${attrs}>${icon('medal', null, { glow: false })}` +
    `<span class="vr-pg-t"><small>${t('Meisterschaft')}</small>${head}${chips ? `<span class="vr-pg-chips">${chips}</span>` : ''}</span>` +
    (r ? `<b class="vr-pg-xp">${esc(r.gainText)}</b>` : '') +
    '</li>'
  );
}

/**
 * Pass XP, completed missions, unlocked achievements and new collection entries (compact). Each row
 * enters ROW_GAP_MS after the previous one; rows with a sound carry it in data-sfx.
 */
function progressHtml(x, owned, mastery = null) {
  let rows = '';
  let k = 0;
  if (x.passXp > 0 || x.passTierUps > 0) {
    // pass tiers: 'Stufe {tier}' (English "Tier"; 'Stufe {0}' is a level)
    const up = x.passTierUps > 0 ? `<em class="vr-pg-up">${icon('arrowUp', null, { glow: false })}${x.passTier > 0 ? t('Stufe {tier}').replace('{tier}', x.passTier) : x.passTierUps > 1 ? t('+{0} Stufen', x.passTierUps) : t('Neue Stufe')}</em>` : '';
    rows += `<li class="vr-pg is-pass"${rowAttrs(k++, x.passTierUps > 0 ? 'tierUp' : '')}>${icon('pass', null, { glow: false })}<span class="vr-pg-t">${t('Battle Pass')}</span><b class="vr-pg-xp">${t('+{0} XP', fmtInt(x.passXp))}</b>${up}</li>`;
  }
  // 2.1: the mastery row right after the pass – both are the run's XP; a level reached sounds like a new tier
  if (mastery) rows += masteryRowHtml(mastery, rowAttrs(k++, mastery.runner && mastery.runner.levelUp ? 'tierUp' : mastery.weapons.some((w) => w.levelUp) ? 'tierUp' : ''));
  for (const m of x.missions) {
    rows +=
      `<li class="vr-pg is-mission"${rowAttrs(k++, 'mission')}>${icon('check', null, { glow: false })}<span class="vr-pg-t"><small>${t('Mission erfüllt')}</small>${esc(m.text)}</span>` +
      `<span class="vr-pg-rw">${rewardBits({ credits: m.reward, passXp: m.passXp })}</span></li>`;
  }
  for (const a of x.achievements) rows += achievementRow(a, rowAttrs(k++, 'achievement'), owned);
  if (x.collectionNew.length) {
    const list = x.collectionNew.slice(0, MAX_CHIPS);
    let chips = '';
    for (const c of list) {
      const info = entryInfo(c.id);
      const color = info.color || '#3ef6ff';
      const ic = hasIcon(info.icon) ? info.icon : hasIcon(c.id) ? c.id : 'book';
      chips += `<span class="vr-pg-chip" style="--c:${color}">${icon(ic, color, { glow: false })}${esc(c.name || info.name)}</span>`;
    }
    const more = x.collectionNew.length - list.length;
    if (more > 0) chips += `<span class="vr-pg-chip is-more">${t('+{0} weitere', more)}</span>`;
    rows += `<li class="vr-pg is-book"${rowAttrs(k++, '')}>${icon('book', null, { glow: false })}<span class="vr-pg-t"><small>${t('Neu im Sammelbuch')}</small><span class="vr-pg-chips">${chips}</span></span></li>`;
  }
  return rows ? `<ul class="vr-prog">${rows}</ul>` : '';
}

export function createResults(layer, ctx) {
  const root = h('div', 'vr-screen vr-results');
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.hidden = true;
  layer.appendChild(root);

  let open = false;
  let opts = {};
  let armedAt = 0;
  let leaveTimer = 0;
  let raf = 0;
  let countStart = 0;
  let collected = 0;
  let kept = 0;
  let credited = 0;
  let gain = 0; // the balance's rise shown as „+N": the run's credits + missions, achievements, daily …
  let balFrom = 0;
  let balTo = 0;
  let collectedNode = null;
  let keptNode = null;
  let balNode = null;
  let lastA = -1;
  let lastB = -1;
  let lastC = -1;
  let doubleState = ''; // '' | 'ready' | 'busy' | 'done'
  let gen = 0;
  let keptCount = null;
  let balCount = null;
  let ownNotes = []; // this screen's own notes (first boss kill, first extraction, duplicate)
  let rewardNotes = new Set(); // texts of the shown reward's notes
  let staleNotes = new Set(); // reward notes a newer reward dropped (opts.notes keeps a copy)
  let notesShown = '';
  let rowTimers = []; // pending row sounds (cancelled when the screen goes)
  let summaryNow = {}; // the shown run summary (the goal is recomputed after a double)
  let headerTexts = []; // the header notes' texts (the goal never repeats one)
  let goalShown = null; // the goal on screen (models.runGoal result)
  let ownedBefore = null; // skins owned before the run (MenuModel), null = unknown

  function stopCount() {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
  }

  function clearRows() {
    for (const t of rowTimers) clearTimer(t);
    rowTimers = [];
  }

  /** Plays `name` after `ms`, unless the screen closed or was re-shown meanwhile. */
  function later(name, ms) {
    const myGen = gen;
    rowTimers.push(
      setTimer(() => {
        if (myGen === gen && open) ctx.sfx(name);
      }, ms),
    );
  }

  /** The reward rows' sounds, each when its row appears (data-sfx, --d from progressHtml). */
  function scheduleRows() {
    clearRows();
    for (const row of root.querySelectorAll('.vr-pg[data-sfx]')) {
      const ms = parseFloat(row.style.getPropertyValue('--d')) || ROW_START_MS;
      later(row.getAttribute('data-sfx'), ms);
    }
  }

  /** count-up tick for a rising number (ui/sfx.js throttles to ≈ 15 per second). */
  const countTick = (progress, rising) => {
    if (rising && open) ctx.tick(progress);
  };

  function tick() {
    raf = 0;
    if (!open || !collectedNode) return;
    const t = now() - countStart;
    const a = clamp01(t / COUNT_MS);
    const b = clamp01((t - KEPT_DELAY_MS) / KEPT_MS);
    const c = balNode ? clamp01((t - BAL_DELAY_MS) / BAL_MS) : 1;
    const va = Math.round(collected * easeOutCubic(a));
    const vb = Math.round(kept * easeOutCubic(b));
    let changed = false;
    if (va !== lastA) {
      collectedNode.data = fmtInt(va);
      lastA = va;
      changed = true;
    }
    if (vb !== lastB) {
      keptNode.data = fmtInt(vb);
      lastB = vb;
      changed = true;
    }
    if (balNode) {
      const vc = Math.round(balFrom + (balTo - balFrom) * easeOutCubic(c));
      if (vc !== lastC) {
        balNode.data = fmtInt(vc);
        lastC = vc;
        changed = true;
      }
    }
    // one tick per changed frame (throttled): the pitch rises over the whole count
    if (changed && t > 0) ctx.tick(clamp01(t / (balNode ? BAL_DELAY_MS + BAL_MS : KEPT_DELAY_MS + KEPT_MS)));
    if (a < 1 || b < 1 || c < 1) raf = requestAnimationFrame(tick);
  }

  function rewardHtml(reward, s, abyssRun = false) {
    if (!reward || typeof reward !== 'object') return '';
    const hasBal = reward.balance != null && Number.isFinite(Number(reward.balance));
    // 2.2 C: heat stays in a weekly run too (like the daily) – no heat change to show; 2.2 A: and in the abyss
    const hasHeat = !s.daily && !weekRun(s) && !abyssRun && reward.heatBefore != null && reward.heatAfter != null;
    if (!hasBal && !hasHeat) return '';
    return (
      '<div class="vr-reward">' +
      (hasBal
        ? `<span class="vr-rw-bal">${icon('credits', null, { glow: false })}<span>` +
          `<small>${t('Kontostand')}${gain > 0 && !reward.duplicate ? `<em class="vr-rw-plus">+${fmtInt(gain)}</em>` : ''}</small>` +
          `<b class="vr-rw-b">${fmtInt(reward.balance)}</b></span></span>`
        : '') +
      (hasHeat ? heatChangeHtml(reward.heatBefore, reward.heatAfter) : '') +
      '</div>'
    );
  }

  function unlockHtml(reward, relicsNew) {
    if (!reward) return '';
    let html = '';
    if (reward.zoneUnlocked != null && Number.isFinite(Number(reward.zoneUnlocked))) {
      const idx = Number(reward.zoneUnlocked) | 0;
      const pal = zonePalette(idx);
      html +=
        `<div class="vr-unlock" style="--z:${pal.accent};--z-rgb:${hexToRgb(pal.accent)};--z2:${pal.accent2}">` +
        `${icon('unlock')}<span><small>${t('Neue Zone frei')}</small><b>${esc(zoneName(idx))}</b></span></div>`;
    }
    // 2.0: a special ability unlocked by this run's zone boss
    for (const a of Array.isArray(reward.abilitiesUnlocked) ? reward.abilitiesUnlocked : []) {
      if (!a || typeof a.name !== 'string') continue;
      const c = typeof a.color === 'string' && /^#[0-9a-f]{6}$/i.test(a.color) ? a.color : '#3ef6ff';
      html +=
        `<div class="vr-unlock" style="--z:${c};--z-rgb:${hexToRgb(c)};--z2:${c}">` +
        `${icon(typeof a.icon === 'string' ? a.icon : 'sparkle', c)}<span><small>${t('Neue Spezialattacke')}</small><b>${esc(a.name)}</b></span></div>`;
    }
    // 2.2 relics: a relic this result unlocked (normRunExtras: normalized, each once) and where to put it on
    for (const r of Array.isArray(relicsNew) ? relicsNew : []) {
      html +=
        `<div class="vr-unlock is-relic" style="--z:${r.color};--z-rgb:${hexToRgb(r.color)};--z2:${r.color}">` +
        `${icon(r.icon, r.color)}<span><b>${esc(t('Neues Relikt: {0}', r.name))}</b><small>${t('Wähle es im Menü unter RELIKT.')}</small></span></div>`;
    }
    return html;
  }

  function explainHtml(s, retention) {
    const pct = Math.round(retention * 100);
    return (
      `<div class="vr-explain">${icon('portal')}<p><b>${t('Bei Tod behältst du nur {0}&nbsp;%.', pct)}</b> ` +
      `${t('Flieg in ein Portal und extrahiere – dann gehören dir 100&nbsp;% deiner Credits.')}</p></div>`
    );
  }

  function doubleHtml() {
    if (!doubleState) return '';
    const noAds = opts.noAds === true;
    if (doubleState === 'done') {
      return `<button type="button" class="vr-double is-done" data-act="double" disabled>${icon('check', null, { glow: false })}<span>${t('VERDOPPELT')}</span><b>+${fmtInt(kept)}</b></button>`;
    }
    return (
      `<button type="button" class="vr-double${doubleState === 'busy' ? ' is-busy' : ''}" data-act="double"` +
      ` aria-label="${noAds ? t('Credits verdoppeln') : t('Credits verdoppeln mit Werbevideo')}">` +
      `${icon('credits', null, { glow: false })}<span>${t('CREDITS VERDOPPELN')}</span><b>+${fmtInt(kept)}</b>` +
      (noAds ? '' : `<span class="vr-ad-tag">${icon('ad', null, { glow: false })}</span>`) +
      '</button>'
    );
  }

  function renderDouble() {
    const slot = root.querySelector('.vr-double-slot');
    if (slot) slot.innerHTML = doubleHtml();
  }

  /**
   * The header's notes, merged: this screen's own, opts.notes (main.js: season end, storage
   * warning – and a copy of the reward's notes, so a reward note a newer reward dropped is
   * filtered out there too) and the reward's notes.
   */
  function headerNotes(list) {
    const current = (n) => !noteOf(n) || !staleNotes.has(String(noteOf(n).text));
    const fromOpts = staleNotes.size && Array.isArray(opts.notes) ? opts.notes.filter(current) : opts.notes;
    return mergeNotes(ownNotes.filter((n) => n.kind === 'record'), fromOpts, list, ownNotes.filter((n) => n.kind !== 'record'));
  }

  const notesMarkup = (list) =>
    list
      .filter((n) => n.kind !== 'explain')
      .slice(0, MAX_NOTES)
      .map(noteHtml)
      .join('');

  /**
   * A reward with other notes (e.g. recomputed after CREDITS VERDOPPELN: "Noch 50 Credits bis …"
   * became "Jetzt bezahlbar: …"): the header follows. Unchanged notes touch nothing.
   */
  function refreshNotes(reward) {
    if (!reward || !Array.isArray(reward.notes)) return;
    const texts = noteTexts(reward.notes);
    let changed = texts.size !== rewardNotes.size;
    for (const t of rewardNotes) {
      if (texts.has(t)) continue;
      staleNotes.add(t);
      changed = true;
    }
    if (!changed) return;
    rewardNotes = texts;
    const list = headerNotes(reward.notes);
    headerTexts = list.map((n) => String(n.text));
    const html = notesMarkup(list);
    if (html === notesShown) return;
    notesShown = html;
    const head = root.querySelector('.vr-res-head');
    let box = root.querySelector('.vr-notes');
    if (!html) {
      if (box) box.remove();
      return;
    }
    if (!box && head) box = head.appendChild(h('div', 'vr-notes'));
    if (box) box.innerHTML = html;
  }

  function show(summary, o) {
    const s = summary && typeof summary === 'object' ? summary : {};
    opts = o && typeof o === 'object' ? o : {};
    clearTimer(leaveTimer);
    stopCount();
    clearRows();
    if (keptCount) keptCount.stop();
    if (balCount) balCount.stop();
    keptCount = balCount = null;
    gen++;

    const extracted = s.outcome === 'extracted';
    const title = extracted ? t('EXTRAKTION ERFOLGREICH') : s.abandoned ? t('RUN AUFGEGEBEN') : t('SIGNAL VERLOREN');
    const reward = opts.reward && typeof opts.reward === 'object' ? opts.reward : null;
    const x = normRunExtras(reward);
    collected = Math.max(0, Math.floor(num(s.credits)));
    const retention = s.retention != null ? clamp01(num(s.retention)) : extracted ? 1 : 0.3;
    kept = s.creditsKept != null ? Math.max(0, Math.floor(num(s.creditsKept))) : Math.floor(collected * retention);
    credited = reward ? Math.max(0, Math.floor(num(reward.credits))) : 0;
    // Kontostand counts up from the balance before the run: missions, the daily reward,
    // achievements or a season end may pay on top of the run's credits (RunReward.balanceBefore,
    // stage 3); without it from balance − credits (stage 2)
    balTo = reward ? Math.max(0, Math.floor(num(reward.balance))) : 0;
    const before = reward && reward.balanceBefore != null ? Number(reward.balanceBefore) : NaN;
    if (!reward || reward.duplicate) balFrom = balTo;
    else if (Number.isFinite(before) && before >= 0 && before <= balTo) balFrom = Math.floor(before);
    else balFrom = Math.max(0, balTo - credited);
    gain = balTo - balFrom;
    const pct = Math.round(retention * 100);
    const zoneDone = !!(s.zoneCleared || s.bossKilled);

    // CREDITS VERDOPPELN: only with a handler, something to double and a reward that allows it
    const allowed = opts.doubleAvailable === true || (opts.doubleAvailable == null && !!(x.adDouble && x.adDouble.available));
    doubleState = typeof opts.onDouble === 'function' && kept > 0 && !(reward && reward.duplicate) && allowed ? 'ready' : '';
    if (x.adDouble && x.adDouble.done && typeof opts.onDouble === 'function') doubleState = 'done';

    // 2.2 A: an abyss run (main.js: the summary carries an abyss marker; a card says so too) – never a daily or a week
    const abyss = normAbyssResult(opts.abyss);
    const abyssRun = !s.daily && !weekRun(s) && (opts.abyssRun === true || !!abyss);

    const sub = [];
    // 2.2 A: the abyss plays on zone 4's ground at heat 0 – its kicker names it, the zone and heat would mislead
    if (s.zoneIndex != null && !abyssRun) sub.push(esc(zoneName(s.zoneIndex)));
    if (s.characterId) sub.push(esc(characterName(s.characterId)));
    if (num(s.heat) > 0 && !abyssRun) sub.push(t('HEAT {0}', esc(fmtHeat(s.heat))));

    const extra = [];
    if (reward) {
      // 2.0 Phase 6: beaten records at the top too (the tiles with "bisher …" may need a scroll)
      const beat = (Array.isArray(reward.records) ? reward.records : []).filter((r) => r && RECORD_LABEL[r.key] && num(r.prev) > 0);
      const beatList = beat.map((r) => RECORD_LABEL[r.key]).join(' · ');
      if (beat.length) extra.push({ text: beat.length > 1 ? t('Neue Rekorde: {0}', beatList) : t('Neuer Rekord: {0}', beatList), kind: 'record', icon: 'trophy' });
      if (reward.firstBossKill) extra.push({ text: t('Zonen-Boss besiegt!'), kind: 'record', icon: 'boss' });
      // 2.1.3: only when heat really rose (an extraction before the zone boss leaves it)
      if (reward.firstExtraction && num(reward.heatAfter) > num(reward.heatBefore)) extra.push({ text: t('Erste Extraktion – Heat steigt: mehr und zähere Gegner, mehr Credits'), kind: 'good', icon: 'portal' });
      if (reward.duplicate) extra.push({ text: t('Bereits gutgeschrieben'), kind: 'info', icon: 'check' });
    }
    ownNotes = extra;
    rewardNotes = noteTexts(x.notes);
    staleNotes = new Set();
    const notesList = headerNotes(x.notes);
    headerTexts = notesList.map((n) => String(n.text));
    summaryNow = s;
    const seen = typeof ctx.models === 'function' ? ctx.models() : null;
    ownedBefore = ownedSkins(seen);
    goalShown = runGoal(seen, reward, s, headerTexts);
    const explain =
      !extracted &&
      (opts.explainDeath === true || (reward && reward.firstDeath === true) || notesList.some((n) => n && n.kind === 'explain'));
    const notes = notesMarkup(notesList);
    notesShown = notes;

    // Badges only for beaten records: on the very first run every value is a "record" (prev 0).
    const records = reward && Array.isArray(reward.records) ? reward.records : [];
    const beaten = new Map(records.filter((r) => r && r.key && num(r.prev) > 0).map((r) => [r.key, num(r.prev)]));
    const recordKeys = new Set(beaten.keys());
    // the ribbon's word (css .is-record[data-rec]::after) – 2.0.1: from t(), css had German "REKORD"
    const rec = ` data-rec="${esc(t('REKORD'))}"`;
    // 2.0 Phase 6: a beaten record also says what it was ("bisher 4:12")
    const tile = (i, label, value, key) =>
      `<div class="vr-stat${beaten.has(key) ? ' is-record' : ''}"${beaten.has(key) ? rec : ''} style="--i:${i}"><span>${label}</span><b>${value}</b>` +
      (beaten.has(key) ? `<small class="vr-stat-prev">${t('bisher {0}', recordText(key, beaten.get(key)))}</small>` : '') +
      '</div>';

    const weapons = weaponsHtml(s, opts.weaponMarks);
    const passives = passivesHtml(s);
    const menu = typeof opts.onMenu === 'function';
    const kicker = s.daily
      ? `<span class="vr-daily">${t('DAILY CHALLENGE')}</span>`
      : weekRun(s)
        ? `<span class="vr-weekly">${t('WOCHEN-HERAUSFORDERUNG')}</span>`
        : abyssRun
          ? `<span class="vr-abyss-kicker">${abyss ? t('DER ABGRUND · TIEFE {0}', abyss.depth) : t('DER ABGRUND')}</span>`
          : extracted && zoneDone
            ? `<span class="vr-res-done">${t('ZONE GESCHAFFT')}</span>`
            : t('RUN BEENDET');
    // 2.2 relics: never on a daily (it is always played without a relic); 2.2 C: nor in the week; 2.2 A: nor in the abyss
    const relicMark = s.daily || weekRun(s) || abyssRun ? '' : relicMarkHtml(normRelicMark(opts.relic));

    root.className = 'vr-screen vr-results ' + (extracted ? 'is-extracted' : 'is-dead');
    root.setAttribute('aria-label', title);
    root.innerHTML =
      '<div class="vr-backdrop" aria-hidden="true"></div>' +
      '<div class="vr-res">' +
      '<header class="vr-res-head">' +
      `<div class="vr-res-kicker${relicMark ? ' has-relic' : ''}">${kicker}${relicMark}</div>` +
      `<h2 class="vr-res-title" data-text="${title}">${title}</h2>` +
      (sub.length ? `<div class="vr-res-sub">${sub.join('<i>·</i>')}</div>` : '') +
      (notes ? `<div class="vr-notes">${notes}</div>` : '') +
      '</header>' +
      '<div class="vr-res-body">' +
      unlockHtml(reward, x.relicsUnlocked) +
      `<div class="vr-credits${kept < collected ? ' is-loss' : ''}${recordKeys.has('credits') ? ' is-record' : ''}"${recordKeys.has('credits') ? rec : ''}>` +
      `<div class="vr-cr-part"><small>${t('Gesammelt')}</small>` +
      `<b>${icon('credits', null, { glow: false })}<span class="vr-cr-a">0</span></b></div>` +
      `<div class="vr-cr-arrow" aria-hidden="true">${icon('arrowRight', null, { glow: false })}</div>` +
      `<div class="vr-cr-part is-kept"><small>${t('Behalten')}</small>` +
      `<b>${icon('credits')}<span class="vr-cr-b">0</span><em>(${pct}${PCT})</em><i class="vr-cr-x2" aria-hidden="true">×2</i></b></div>` +
      `<div class="vr-double-slot">${doubleHtml()}</div>` +
      '</div>' +
      // 2.0 credit booster: its bonus on top of the kept credits (already in the balance)
      (reward && Number(reward.boostCredits) > 0
        ? `<div class="vr-boostline">${icon('turbo', null, { glow: false })}<span>${t('Credit-Booster')}</span><b>+${fmtInt(Number(reward.boostCredits))}</b></div>`
        : '') +
      // first death: right under "Behalten (30 %)", visible without scrolling (§14.1) – the
      // stage-3 rows below (balance, daily, pass, missions, achievements, book) can scroll
      (explain ? explainHtml(s, retention) : '') +
      rewardHtml(reward, s, abyssRun) +
      (abyssRun ? abyssCardHtml(abyss) : '') + // 2.2 A: where the heat change stands after other runs
      goalHtml(goalShown) +
      dailyHtml(x.daily) +
      (weekRun(s) ? weeklyCardHtml(normWeeklyResult(opts.weekly)) : '') +
      progressHtml(x, ownedBefore, normMasteryRun(opts.mastery)) +
      '<div class="vr-stats">' +
      tile(0, t('Zeit'), fmtDur(s.time), 'time') +
      tile(1, t('Kills'), fmtInt(s.kills), 'kills') +
      tile(2, t('Level'), fmtInt(s.level || 1), 'level') +
      tile(3, t('Beste Combo'), `<small>×</small>${fmtInt(s.bestCombo)}`, 'combo') +
      damageTile(s) +
      '</div>' +
      (weapons
        ? `<div class="vr-res-section"><div class="vr-res-label">${t('Waffen')}</div>` +
          `<ul class="vr-wlist">${weapons}</ul>` +
          (passives ? `<div class="vr-res-passives">${passives}</div>` : '') +
          '</div>'
        : '') +
      '</div>' +
      '<footer class="vr-res-foot">' +
      `<button type="button" class="vr-btn vr-btn-primary vr-btn-huge" data-act="restart">${icon('restart')}<span>${t('NOCHMAL')}</span></button>` +
      (menu ? `<button type="button" class="vr-btn vr-btn-ghost vr-btn-menu" data-act="menu">${icon('home')}<span>${t('MENÜ')}</span></button>` : '') +
      '</footer>' +
      '</div>';

    // Count-up targets (text nodes, so the loop only swaps strings).
    const a = root.querySelector('.vr-cr-a');
    const b = root.querySelector('.vr-cr-b');
    a.textContent = '';
    b.textContent = '';
    collectedNode = a.appendChild(document.createTextNode('0'));
    keptNode = b.appendChild(document.createTextNode('0'));
    lastA = lastB = 0;
    const balEl = root.querySelector('.vr-rw-b');
    balNode = null;
    if (balEl && reward) {
      balEl.textContent = '';
      balNode = balEl.appendChild(document.createTextNode(fmtInt(balFrom)));
      lastC = balFrom;
    }

    root.hidden = false;
    open = true;
    armedAt = now() + (Number.isFinite(opts.armMs) ? opts.armMs : ARM_MS);
    if (prefersReducedMotion()) {
      collectedNode.data = fmtInt(collected);
      keptNode.data = fmtInt(kept);
      if (balNode) balNode.data = fmtInt(balTo);
    } else {
      countStart = now() + 350; // starts once the panel has risen in
      raf = requestAnimationFrame(tick);
    }
    scheduleRows(); // reduced motion keeps the sounds (rows only fade)
    ctx.changed();
  }

  /**
   * After CREDITS VERDOPPELN: the doubled state, kept credits ×2 and the balance count up. Takes
   * the RunReward with its new balance (or the applyAdDouble result { ok, credits, balance }).
   */
  function update(reward) {
    if (!open) return;
    const r = reward && typeof reward === 'object' ? reward : {};
    const ad = r.adDouble && typeof r.adDouble === 'object' ? r.adDouble : null;
    const bal = Number(r.balance);
    const hasBal = Number.isFinite(bal) && !!balNode;
    let added = hasBal ? Math.max(0, Math.floor(bal) - balTo) : 0;
    const doneFlag = r.doubled === true || !!(ad && (ad.done === true || ad.doubled === true));
    // no balance to compare (e.g. the applyAdDouble result without one): doubling adds the kept credits
    if (!added && !hasBal && (doneFlag || r.ok === true)) added = kept;
    if (doubleState === 'done' || (!added && !doneFlag)) {
      // nothing was credited: a cancelled ad re-arms the button, an offer that is gone removes it
      if (doubleState !== 'done') {
        doubleState = ad && ad.available === false ? '' : 'ready';
        renderDouble();
      }
      return;
    }
    // finish the entrance count first, then animate from the final values
    if (raf) {
      stopCount();
      collectedNode.data = fmtInt(collected);
      keptNode.data = fmtInt(kept);
      if (balNode) balNode.data = fmtInt(balTo);
    }
    // the doubled credits themselves (the balance may also hold an achievement the double unlocked)
    const dbl = ad && ad.done === true && Number(ad.credits) > 0 ? Math.floor(Number(ad.credits)) : added;
    if (hasBal) {
      if (!balCount) {
        balCount = createCountUp(balNode, 800, fmtInt, countTick);
        balCount.set(balTo, false);
      }
      balTo = Math.max(0, Math.floor(bal));
      balCount.set(balTo);
      gain += added;
      const plus = root.querySelector('.vr-rw-plus');
      if (plus && added > 0) plus.textContent = '+' + fmtInt(gain);
    }
    if (dbl > 0 && doubleState !== 'done') {
      if (!keptCount) {
        keptCount = createCountUp(keptNode, 800, fmtInt, countTick);
        keptCount.set(kept, false);
      }
      keptCount.set(kept + dbl);
      credited += dbl;
      const card = root.querySelector('.vr-credits');
      if (card) card.classList.add('is-doubled');
    }
    doubleState = 'done';
    renderDouble();
    appendAchievements(reward);
    refreshNotes(reward); // near misses recomputed with the doubled balance (if main.js sends them)
    if (hasBal) refreshGoal(reward);
  }

  /** After a double: the goal with the new balance (the bar fills on from where it stood). */
  function refreshGoal(reward) {
    const base = opts.reward && typeof opts.reward === 'object' ? opts.reward : {};
    const r = reward && typeof reward === 'object' ? reward : {};
    const merged = { ...base, ...r, balance: balTo, balanceBefore: base.balanceBefore ?? r.balanceBefore, duplicate: false };
    const g = runGoal(typeof ctx.models === 'function' ? ctx.models() : null, merged, summaryNow, headerTexts);
    const prev = goalShown;
    const same = !!(g && prev && g.kind === prev.kind && g.name === prev.name && g.boss === prev.boss);
    if (same && g.missing === prev.missing && g.more === prev.more) return;
    goalShown = g;
    const html = goalHtml(g, same ? prev.have : null);
    const old = root.querySelector('.vr-goal');
    if (old && !html) old.remove();
    else if (old) old.outerHTML = html;
    else if (html) {
      // 2.2 A: after the abyss card, which follows the balance there
      const at = root.querySelector('.vr-rd.is-abyss') || root.querySelector('.vr-reward');
      if (at) at.insertAdjacentHTML('afterend', html);
    }
    const shown = root.querySelector('.vr-goal');
    if (shown) shown.classList.add('is-again'); // the screen stands already: no entrance delay
  }

  /** Achievements that arrived with an updated reward (the doubled credits can unlock one). */
  function appendAchievements(reward) {
    const list = normRunExtras(reward).achievements;
    let rows = '';
    for (const a of list) {
      if (root.querySelector(`.vr-pg.is-ach[data-ach="${CSS.escape(a.id)}"]`)) continue;
      rows += achievementRow(a, '', ownedBefore);
    }
    if (!rows) return;
    let prog = root.querySelector('.vr-prog');
    if (!prog) {
      prog = h('ul', 'vr-prog');
      const at = root.querySelector('.vr-stats');
      if (!at) return;
      at.parentNode.insertBefore(prog, at);
    }
    prog.insertAdjacentHTML('beforeend', rows);
    const added = prog.lastElementChild;
    if (added) added.classList.add('is-new');
    later('achievement', LATE_ROW_MS); // one sound for the new row(s), after the engine's 'reward'
  }

  function close() {
    if (!open) return;
    open = false;
    gen++;
    clearRows();
    stopCount();
    if (keptCount) keptCount.stop();
    if (balCount) balCount.stop();
    root.classList.add('is-leaving');
    clearTimer(leaveTimer);
    leaveTimer = setTimer(() => {
      if (open) return;
      root.hidden = true;
      root.textContent = '';
      collectedNode = keptNode = balNode = null;
      keptCount = balCount = null;
    }, LEAVE_MS);
    ctx.changed();
  }

  function restart() {
    if (!open || now() < armedAt) return;
    const cb = opts.onRestart;
    ctx.sfx('start');
    close();
    if (typeof cb === 'function') cb();
  }

  function menu() {
    if (!open || now() < armedAt) return;
    const cb = opts.onMenu;
    if (typeof cb !== 'function') return;
    ctx.sfx('close');
    close();
    cb();
  }

  function double() {
    if (!open || now() < armedAt || doubleState !== 'ready' || typeof opts.onDouble !== 'function') return;
    ctx.sfx('tap'); // the ad comes first; main.js plays 'reward' when the credits are doubled
    const myGen = gen;
    doubleState = 'busy';
    renderDouble();
    let res;
    try {
      res = opts.onDouble();
    } catch (err) {
      res = false;
      console.error(err);
    }
    const settle = (v) => {
      if (myGen !== gen || !open || doubleState !== 'busy') return; // updateResults already arrived
      if (isFailure(v)) {
        doubleState = 'ready';
        renderDouble();
      }
      // success without updateResults yet: keep waiting (main.js sends the new balance)
    };
    if (isThenable(res)) res.then(settle, () => settle(false));
    else settle(res);
  }

  root.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]');
    if (!b || !root.contains(b)) return;
    const act = b.getAttribute('data-act');
    if (act === 'restart') restart();
    else if (act === 'menu') menu();
    else if (act === 'double') double();
  });
  root.addEventListener('contextmenu', (e) => e.preventDefault());

  function onKey(e) {
    if (!open) return false;
    if (e.key === 'Enter' || e.key === ' ' || e.code === 'Space') {
      // A focused button handles Enter/Space natively (e.g. MENÜ); don't double-fire.
      if (e.target && e.target.closest && e.target.closest('button') && root.contains(e.target)) return false;
      if (!e.repeat) restart();
      return true;
    }
    return false;
  }

  return {
    show,
    update,
    hide: close,
    isOpen: () => open,
    onKey,
  };
}
