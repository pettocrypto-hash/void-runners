// In-run HUD: XP bar + level badge, HP bar, run timer, kills, run credits, heat badge,
// combo counter and the pause button (the only element that takes pointer input – 2.0: and the
// three special ability buttons, bottom right: NEON NOVA, PHANTOM DASH, VOID STORM).
// 2.0 Phase 5: createHud({ onAbility(id) }) – a press (pointerdown, at once) asks for ability id 1…3
// (CONFIG.abilities.order); update(world) draws each cooldown ring from world.abilities[key].cd / .max,
// the seconds left, "bereit" glow, and hides the column while world.abilities is missing.
// Stage 2: portal indicator (open → "PORTAL 0:14", red + pulse in the last CONFIG.portal.warnAt s,
// gold for the final portal; closed → subtle "Portal 0:23" until world.nextPortalAt) and the boss
// bar from world.bossBar (name, phase pips, HP with a lagging damage chunk; hidden when null).
// 2.2 A (DER ABGRUND): in an abyss run (world.abyss) the same chip shows „TIEFE 7" and the time to the next depth, or
// „WÄCHTER" while the depth boss is due or alive; the golden portal after it shows as a portal (A2-SCHNITTSTELLE.md §5).
// 2.3 A: and the depth gauge at the screen's edge (.vr-dgauge, decoration – the chip says it in words): the block's
// depths top to bottom as segments in the block's colour, the one being played filling with the abyss clock, the
// warden's mark at the foot, pulsing from the alarm on (CONFIG.abyss.look.warden.alarm s before the gate) and red while
// the warden is due or alive (abyssGauge). Hidden outside the abyss.
//
// Stage 4 (§15.4/§15.6): combo milestones 25/50/100/200/300/500/1000 pop a word at the combo
// counter ("IM FLUSS!") with a subtle scale and onSfx('combo', index) – only the highest milestone a
// frame crosses, once per run: only a chain that beats the run's best combo (world.combo.best, kept by
// the sim across chain breaks and revives) crosses a milestone, a fresh chain after a hit that climbs
// back to ×25/×50/… keeps just the counter pulse (at most 7 pops per run, each word once);
// setDailyScore(n | null) shows a compact "★ 12.345" chip under the timer in the daily (the chip
// has a fixed width: no layout jump while the score grows); the pause button plays 'open'.
//
// update(world) runs once per rendered frame. It caches every shown value and touches the
// DOM only when something visible changes. Bars move via precomputed `scaleX()` strings,
// text lives in dedicated Text nodes, and "pop" animations restart by alternating two
// identical keyframe classes — no layout reads, no reflow, no allocations on the hot path
// apart from number→string conversion when a number actually changes.

import { icon } from './icons.js';
import { bossPhaseMarks, comboWindow, getConfig, portalWarnAt } from './data.js';
import { fmtClock, fmtHeat, fmtInt, fmtTime, h, hexToRgb, now, safeColor, textNode } from './dom.js';
import { abyssDepthColor } from './models.js';
import { t } from '../core/i18n.js';

/** Combo milestones (ARCHITECTURE §15.4) and the word each one pops; index = onSfx('combo', index). */
export const COMBO_MILESTONES = [25, 50, 100, 200, 300, 500, 1000];
// the HUD's texts, translated once (core/i18n.js: the language is fixed for the page load)
const MILE_TEXT = [t('SAUBER!'), t('STARK!'), t('IM FLUSS!'), t('WAHNSINN!'), t('ENTFESSELT!'), t('UNAUFHALTSAM!'), t('LEGENDÄR!')];
const ZONE_BOSS = t('ZONEN-BOSS');
const MINI_BOSS = t('MINI-BOSS');
const MILE_CLS_A = MILE_TEXT.map((_, i) => `vr-combo-pop m${i} pop-a`);
const MILE_CLS_B = MILE_TEXT.map((_, i) => `vr-combo-pop m${i} pop-b`);

/** Index of the highest milestone in (prev, count], -1 if none was crossed (no allocations). */
function crossedMilestone(prev, count) {
  for (let i = COMBO_MILESTONES.length - 1; i >= 0; i--) {
    const m = COMBO_MILESTONES[i];
    if (count >= m) return prev < m ? i : -1;
  }
  return -1;
}

const STEPS = 400;
const SCALE_X = new Array(STEPS + 1);
for (let i = 0; i <= STEPS; i++) SCALE_X[i] = 'scaleX(' + i / STEPS + ')';

const FADE_STEPS = 10;
const FADE = new Array(FADE_STEPS + 1);
for (let i = 0; i <= FADE_STEPS; i++) FADE[i] = String(0.3 + (0.7 * i) / FADE_STEPS);

const COMBO_MIN = 5;
const COMBO_FADE_FROM = 0.35; // starts fading in the last 35 % of the combo window
const LOW_HP = 0.3;
const TIERS = ['', 't1', 't2', 't3', 't4'];
const BOSS_TRAIL_MS = 320; // the damage chunk catches up at most this often (then eases down)
// Portal indicator modes: 0 off · 1 next (closed, counts down to world.nextPortalAt) · 2 open · 3 open, closing soon
// 2.2 A (DER ABGRUND): 4 the depth („TIEFE 7", the time to the next depth) · 5 the depth boss is due or alive
// („WÄCHTER": the abyss clock stands) – the classes of 1 and 3 plus is-abyss / is-warden (A2-SCHNITTSTELLE.md §5)
const P_MODE_CLASS = ['vr-pchip', 'vr-pchip is-next', 'vr-pchip is-open', 'vr-pchip is-open is-warn', 'vr-pchip is-next is-abyss', 'vr-pchip is-open is-warn is-abyss is-warden'];
const P_LABEL = ['', t('Portal'), t('PORTAL'), t('PORTAL'), '', ''];
const WARDEN = t('WÄCHTER');

/**
 * 2.3 B: the abyss clock of CONFIG.abyss (game/abyss.js depthStart) as { every, from, fast } – `every` s a depth, from
 * depth `from` on `fast` s (CONFIG.abyss.fast; without it from = Infinity); 120 s when unknown. `cfgAbyss` defaults to
 * getConfig().abyss.
 */
export function abyssClockOf(cfgAbyss) {
  const A = cfgAbyss !== undefined ? cfgAbyss : getConfig() && getConfig().abyss;
  const n = Number(A ? A.every : NaN);
  const every = Number.isFinite(n) && n > 0 ? n : 120;
  const F = A && A.fast && typeof A.fast === 'object' ? A.fast : null;
  const from = F && Number.isInteger(F.from) && F.from >= 2 ? F.from : Infinity;
  const fe = F ? Number(F.every) : NaN;
  return { every, from: Number.isFinite(fe) && fe > 0 ? from : Infinity, fast: Number.isFinite(fe) && fe > 0 ? fe : every };
}

/** 2.3 B: s on clock `c` (abyssClockOf) when depth `d` starts – the same rule as game/abyss.js depthStart. */
export function abyssDepthStartOf(c, d) {
  return c.every * (Math.min(d, c.from) - 1) + c.fast * Math.max(0, d - c.from);
}

function abyssEvery() {
  return abyssClockOf();
}

// 2.3 A: the depth gauge (abyssGauge) – the depths of a block (CONFIG.abyss.block), the alarm's lead before the gate
// (CONFIG.abyss.look.warden.alarm) and the fill of the depth being played in GAUGE_STEPS steps (one write a few s)
const GAUGE_STEPS = 48;
const SCALE_Y = new Array(GAUGE_STEPS + 1);
for (let i = 0; i <= GAUGE_STEPS; i++) SCALE_Y[i] = 'scaleY(' + i / GAUGE_STEPS + ')';
const GAUGE_MAX = 12; // segments drawn at most (a config with longer blocks still fits the edge)

function abyssBlockSize() {
  const cfg = getConfig();
  const n = Number(cfg && cfg.abyss ? cfg.abyss.block : NaN);
  return Number.isInteger(n) && n >= 1 ? Math.min(GAUGE_MAX, n) : 5;
}

function abyssAlarmLead() {
  const cfg = getConfig();
  const w = cfg && cfg.abyss && cfg.abyss.look && cfg.abyss.look.warden ? cfg.abyss.look.warden : null;
  const n = Number(w ? w.alarm : NaN);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/**
 * 2.3 A: the depth gauge of world.abyss `ab` (into `out`, no allocation): on (an abyss run), depth, seg (the depth's
 * place in its block of `size`, 0 … size − 1), q (how far the abyss clock is through that depth, 0…1; 1 at the gate),
 * gate (the warden is due or alive: the clock stands) and near (the last `alarm` s of a block's last depth – main.js
 * sounds the alarm then). Reads only; depth d runs from depthStart(d) to depthStart(d + 1) on the clock (game/abyss.js;
 * 2.3 B: `clock` the abyss clock, abyssClockOf – 100 s a depth from depth 11 on; a plain number: `every` s a depth).
 */
export function abyssGauge(ab, clock, size, alarm, out) {
  const o = out || { on: false, depth: 0, seg: 0, q: 0, gate: false, near: false };
  if (!ab || typeof ab !== 'object') {
    o.on = false;
    o.depth = o.seg = o.q = 0;
    o.gate = o.near = false;
    return o;
  }
  const n = size >= 1 ? Math.floor(size) : 5;
  const c = clock !== null && typeof clock === 'object' ? clock : { every: clock > 0 ? clock : 120, from: Infinity, fast: clock > 0 ? clock : 120 };
  const depth = ab.depth >= 1 ? Math.floor(ab.depth) : 1;
  const now = +ab.clock || 0;
  const gate = +ab.gate > 0;
  const start = abyssDepthStartOf(c, depth);
  const len = abyssDepthStartOf(c, depth + 1) - start;
  const into = now - start;
  o.on = true;
  o.depth = depth;
  o.seg = (depth - 1) % n;
  o.q = gate ? 1 : into > 0 ? (into < len ? into / len : 1) : 0;
  o.gate = gate;
  o.near = !gate && o.seg === n - 1 && alarm > 0 && start + len - now <= alarm;
  return o;
}

/** Ratio → bar step (NaN and negatives → 0). */
function quant(r) {
  return r > 0 ? (r < 1 ? Math.round(r * STEPS) : STEPS) : 0;
}

/** Restarts a one-shot animation by swapping between two identical keyframe classes. */
function makePopper(el, a, b) {
  let flip = false;
  return () => {
    flip = !flip;
    el.classList.remove(flip ? b : a);
    el.classList.add(flip ? a : b);
  };
}

// 2.0: ability buttons (CONFIG.abilities via data.js would be nicer; the HUD only needs id, icon, colour)
const AB_FALLBACK = [
  { key: 'nova', icon: 'nova', color: '#ff3df2', label: t('NEON NOVA') },
  { key: 'dash', icon: 'dash', color: '#3ef6ff', label: t('PHANTOM DASH') },
  { key: 'storm', icon: 'storm', color: '#9a5cff', label: t('VOID STORM') },
];

export function createHud(parent, { onPause, sfx, onAbility, abilities } = {}) {
  const abList = Array.isArray(abilities) && abilities.length ? abilities : AB_FALLBACK;
  const root = h('div', 'vr-hud is-hidden');
  root.innerHTML =
    '<div class="vr-hud-shade" aria-hidden="true"></div>' +
    '<div class="vr-hud-xp">' +
    `<div class="vr-lv"><small>${t('LV')}</small><b></b></div>` +
    '<div class="vr-bar vr-xpbar"><i class="vr-bar-fill"></i><i class="vr-bar-gloss"></i></div>' +
    '</div>' +
    '<div class="vr-hud-row">' +
    '<div class="vr-hp">' +
    `<span class="vr-hp-ico">${icon('heal', null, { glow: false })}</span>` +
    '<div class="vr-hpbox">' +
    '<div class="vr-bar vr-hpbar"><i class="vr-bar-trail"></i><i class="vr-bar-fill"></i><i class="vr-bar-flash"></i></div>' +
    '<i class="vr-hp-glow" aria-hidden="true"></i>' +
    '<span class="vr-hp-val"><b></b><small></small></span>' +
    '</div>' +
    '</div>' +
    '<div class="vr-timebox"><div class="vr-timer"></div>' +
    `<span class="vr-dchip" hidden>${icon('star', null, { glow: false })}<b></b></span></div>` +
    `<button type="button" class="vr-pause-btn" aria-label="${t('Pause')}">${icon('pause')}</button>` +
    '</div>' +
    '<div class="vr-hud-row2">' +
    `<span class="vr-chip vr-chip-kills" title="${t('Kills')}">${icon('skull', null, { glow: false })}<b></b></span>` +
    `<span class="vr-chip vr-chip-credits" title="${t('Credits')}">${icon('credits', null, { glow: false })}<b></b></span>` +
    `<span class="vr-pchip"><span class="vr-pchip-ico">${icon('portal', null, { glow: false })}</span><small></small><b></b></span>` +
    `<span class="vr-heat" title="${t('Heat')}">${icon('heat', null, { glow: false })}<small>${t('HEAT')}</small><b></b></span>` +
    '</div>' +
    '<div class="vr-bossbar">' +
    '<div class="vr-bb-head"><span class="vr-bb-ico"></span><small class="vr-bb-kind"></small><b class="vr-bb-name"></b><span class="vr-bb-pips"></span></div>' +
    '<div class="vr-bar vr-bb-bar"><i class="vr-bar-trail"></i><i class="vr-bar-fill"></i><span class="vr-bb-ticks"></span></div>' +
    '</div>' +
    '<div class="vr-dgauge" hidden aria-hidden="true"><span class="vr-dg-segs"></span>' +
    `<span class="vr-dg-warden">${icon('boss', null, { glow: false })}</span></div>` +
    '<div class="vr-abil" hidden>' +
    abList
      .map(
        (a, i) =>
          `<button type="button" class="vr-ab" data-ab="${i + 1}" aria-label="${a.label}" style="--a:${a.color}">` +
          '<span class="vr-ab-ring" aria-hidden="true"></span>' +
          `<span class="vr-ab-ico">${icon(a.icon, a.color, { glow: false })}</span>` +
          '<b class="vr-ab-cd"></b></button>',
      )
      .join('') +
    '</div>' +
    '<div class="vr-combo" aria-hidden="true"><div class="vr-combo-inner">' +
    '<div class="vr-combo-num"><small>×</small><b></b></div>' +
    `<div class="vr-combo-label">${t('COMBO')}</div>` +
    '<div class="vr-combo-drain"><i></i></div>' +
    '</div><div class="vr-combo-pop"><b></b></div></div>';
  parent.appendChild(root);

  const $ = (sel) => root.querySelector(sel);
  const lvEl = $('.vr-lv');
  const lvText = textNode($('.vr-lv b'));
  const xpBar = $('.vr-xpbar');
  const xpFill = $('.vr-xpbar .vr-bar-fill');
  const hpWrap = $('.vr-hp');
  const hpBar = $('.vr-hpbar');
  const hpFill = $('.vr-hpbar .vr-bar-fill');
  const hpTrail = $('.vr-hpbar .vr-bar-trail');
  const hpCur = textNode($('.vr-hp-val b'));
  const hpMax = textNode($('.vr-hp-val small'));
  const timerText = textNode($('.vr-timer'));
  const killsText = textNode($('.vr-chip-kills b'));
  const creditsEl = $('.vr-chip-credits');
  const creditsText = textNode($('.vr-chip-credits b'));
  const heatEl = $('.vr-heat');
  const heatText = textNode($('.vr-heat b'));
  const comboEl = $('.vr-combo');
  const comboInner = $('.vr-combo-inner');
  const comboNum = $('.vr-combo-num');
  const comboText = textNode($('.vr-combo-num b'));
  const comboDrain = $('.vr-combo-drain i');
  const comboPop = $('.vr-combo-pop');
  const comboPopText = textNode($('.vr-combo-pop b'));
  const dailyChip = $('.vr-dchip');
  const dailyText = textNode($('.vr-dchip b'));
  const pauseBtn = $('.vr-pause-btn');
  const pchip = $('.vr-pchip');
  const pLabel = textNode($('.vr-pchip small'));
  const pTime = textNode($('.vr-pchip b'));
  const bossEl = $('.vr-bossbar');
  const bossIco = $('.vr-bb-ico');
  const bossKind = textNode($('.vr-bb-kind'));
  const bossName = textNode($('.vr-bb-name'));
  const bossPips = $('.vr-bb-pips');
  const bossTicks = $('.vr-bb-ticks');
  const bossFill = $('.vr-bb-bar .vr-bar-fill');
  const bossTrail = $('.vr-bb-bar .vr-bar-trail');
  let pipEls = [];
  let warnAt = portalWarnAt();
  let every = abyssEvery(); // 2.2 A; 2.3 B: the abyss clock (abyssClockOf), not a number
  // 2.3 A: the depth gauge – its segments (one per depth of a block) and their fills
  const gaugeEl = $('.vr-dgauge');
  const gaugeSegs = $('.vr-dg-segs');
  const gauge = abyssGauge(null, 0, 0, 0, null);
  let gaugeSize = 0;
  let gaugeAlarm = abyssAlarmLead();
  let segEls = [];
  let segFills = [];
  function buildGauge(size) {
    gaugeSize = size;
    gaugeSegs.innerHTML = '<i class="vr-dg-seg"><i></i></i>'.repeat(size);
    segEls = Array.from(gaugeSegs.children);
    segFills = segEls.map((s) => s.firstElementChild);
  }
  buildGauge(abyssBlockSize());

  const popLevel = makePopper(lvEl, 'pop-a', 'pop-b');
  const popXp = makePopper(xpBar, 'pop-a', 'pop-b');
  const flashHp = makePopper(hpBar, 'hit-a', 'hit-b');
  const popCredits = makePopper(creditsEl, 'pop-a', 'pop-b');
  const popHeat = makePopper(heatEl, 'pop-a', 'pop-b');
  const pulseCombo = makePopper(comboNum, 'pulse-a', 'pulse-b');
  const mileCombo = makePopper(comboInner, 'mile-a', 'mile-b');
  const popBoss = makePopper(bossEl, 'pop-a', 'pop-b');
  let mileFlip = false;

  // 2.0 ability buttons: react on pointerdown (no wait for the click), never reach the canvas
  const abBar = $('.vr-abil');
  const abBtns = Array.from(root.querySelectorAll('.vr-ab'));
  const abCdText = abBtns.map((b) => textNode(b.querySelector('.vr-ab-cd')));
  const abState = abBtns.map(() => ({ p: -1, ready: null, sec: -1 }));
  let abShown = false;
  for (const b of abBtns) {
    b.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      if (e.cancelable) e.preventDefault();
      const id = Number(b.getAttribute('data-ab'));
      b.classList.remove('is-press');
      void b.offsetWidth; // restart the press animation (a tap is rare: one reflow is fine)
      b.classList.add('is-press');
      if (typeof onAbility === 'function') onAbility(id);
    });
    b.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
    });
    b.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  function updateAbilities(world) {
    const ab = world && world.abilities;
    // 2.0: an ability not unlocked yet (level 0) has no button; none unlocked: no column at all
    let show = false;
    if (ab) for (let i = 0; i < abList.length; i++) if (ab[abList[i].key] && ab[abList[i].key].level > 0) show = true;
    if (show !== abShown) {
      abShown = show;
      abBar.hidden = !show;
    }
    if (!show) return;
    for (let i = 0; i < abBtns.length; i++) {
      const s = ab[abList[i].key];
      if (!s) continue;
      const st0 = abState[i];
      const locked = !(s.level > 0);
      if (locked !== st0.locked) {
        st0.locked = locked;
        abBtns[i].hidden = locked;
      }
      if (locked) continue;
      const max = s.max > 0 ? s.max : 1;
      const cd = s.cd > 0 ? s.cd : 0;
      // quantised to 1/48: the ring moves smoothly, the DOM is written ~48× per cooldown at most
      const p = cd > 0 ? Math.round((1 - cd / max) * 48) / 48 : 1;
      const st = abState[i];
      if (p !== st.p) {
        st.p = p;
        abBtns[i].style.setProperty('--p', String(p));
      }
      const ready = cd <= 0;
      if (ready !== st.ready) {
        st.ready = ready;
        abBtns[i].classList.toggle('is-ready', ready);
      }
      const sec = ready ? 0 : Math.ceil(cd);
      if (sec !== st.sec) {
        st.sec = sec;
        abCdText[i].nodeValue = ready ? '' : String(sec);
      }
    }
  }

  pauseBtn.addEventListener('pointerdown', (e) => e.stopPropagation());
  pauseBtn.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (typeof onPause === 'function') onPause();
  });

  let visible = false;
  let primed = false; // false until the first full update after show(): no pops on (re)start
  let comboPeak = 0; // measured combo window when CONFIG.combo.window is missing
  let daily = null; // shown daily score (null = no chip)
  const last = {
    level: -1,
    xq: -1,
    hq: -1,
    hp: -1,
    maxHp: -1,
    low: false,
    sec: -1,
    kills: -1,
    credits: -1,
    heat: -1,
    heatOn: false,
    count: -1,
    best: -1, // the run's best combo chain last frame (world.combo.best)
    comboOn: false,
    tier: 0,
    dq: -1,
    fq: -1,
    pmode: -1,
    pfinal: false,
    psec: -1,
    pdepth: -1, // 2.2 A: the depth on the chip's label
    bossOn: false,
    bName: null,
    bKind: -1,
    bColor: null,
    bAccent: null,
    bq: -1,
    tq: -1,
    bLag: 0,
    bPhase: -1,
    gOn: null, // 2.3 A: the depth gauge – shown, its depth and colour, the segment, its fill step, pulse state
    gDepth: -1,
    gColor: null,
    gSeg: -1,
    gQ: -1,
    gState: -1,
  };

  function reset() {
    primed = false;
    last.level = last.xq = last.hq = last.hp = last.maxHp = last.sec = -1;
    last.kills = last.credits = last.heat = last.count = last.best = last.dq = last.fq = -1;
    last.pmode = last.psec = last.pdepth = last.bq = last.tq = last.bPhase = -1;
    last.bName = null;
    last.bLag = 0;
    last.gOn = last.gColor = null;
    last.gDepth = last.gSeg = last.gQ = last.gState = -1;
    warnAt = portalWarnAt(); // CONFIG may have arrived lazily since createHud()
    every = abyssEvery();
    gaugeAlarm = abyssAlarmLead();
    const size = abyssBlockSize();
    if (size !== gaugeSize) buildGauge(size);
  }

  /** 2.3 A: the depth gauge (abyssGauge) – only class, style and attribute writes on change. */
  function updateGauge(world) {
    abyssGauge(world.abyss, every, gaugeSize, gaugeAlarm, gauge);
    if (gauge.on !== last.gOn) {
      gaugeEl.hidden = !gauge.on;
      last.gOn = gauge.on;
      last.gDepth = last.gSeg = last.gQ = last.gState = -1;
    }
    if (!gauge.on) return;
    if (gauge.depth !== last.gDepth) {
      const c = abyssDepthColor(gauge.depth);
      if (c !== last.gColor) {
        gaugeEl.style.setProperty('--g', c);
        gaugeEl.style.setProperty('--g-rgb', hexToRgb(c));
        last.gColor = c;
      }
      last.gDepth = gauge.depth;
    }
    if (gauge.seg !== last.gSeg) {
      for (let i = 0; i < segEls.length; i++) {
        segEls[i].className = i < gauge.seg ? 'vr-dg-seg is-done' : i === gauge.seg ? 'vr-dg-seg is-cur' : 'vr-dg-seg';
        segFills[i].style.transform = SCALE_Y[i < gauge.seg ? GAUGE_STEPS : 0];
      }
      last.gSeg = gauge.seg;
      last.gQ = -1;
    }
    const q = Math.round(gauge.q * GAUGE_STEPS);
    if (q !== last.gQ && gauge.seg < segFills.length) {
      segFills[gauge.seg].style.transform = SCALE_Y[q];
      last.gQ = q;
    }
    const st = gauge.gate ? 2 : gauge.near ? 1 : 0;
    if (st !== last.gState) {
      gaugeEl.className = st === 2 ? 'vr-dgauge is-gate' : st === 1 ? 'vr-dgauge is-near' : 'vr-dgauge';
      last.gState = st;
    }
  }

  function setupBoss(bb, warden) {
    const zone = bb.kind === 2;
    const color = safeColor(bb.color) || '#ff2d55';
    const accent = safeColor(bb.accent) || '#ffd23f';
    // 2.2 A (lead, browser check): the depth boss's bar says WÄCHTER like its banner and the chip, not ZONEN-BOSS
    const kind = zone ? (warden ? WARDEN : ZONE_BOSS) : MINI_BOSS;
    bossName.data = String(bb.name || kind);
    bossKind.data = kind;
    bossIco.innerHTML = icon(zone ? 'boss' : 'hunter', null, { glow: false });
    bossEl.style.setProperty('--b', color);
    bossEl.style.setProperty('--b-rgb', hexToRgb(color));
    bossEl.style.setProperty('--b2', accent);
    bossEl.style.setProperty('--b2-rgb', hexToRgb(accent));
    const marks = bossPhaseMarks(bb.name, bb.kind);
    let ticks = '';
    for (let i = 0; i < marks.length; i++) ticks += `<i style="left:${Math.round(marks[i] * 1000) / 10}%"></i>`;
    bossTicks.innerHTML = ticks;
    bossPips.innerHTML = marks.length ? '<i></i>'.repeat(marks.length + 1) : '';
    pipEls = Array.from(bossPips.children);
    bossEl.classList.toggle('is-zone', zone);
    if (!last.bossOn) {
      root.classList.add('has-boss');
      last.bossOn = true;
    }
    last.bName = bb.name;
    last.bKind = bb.kind;
    last.bColor = bb.color;
    last.bAccent = bb.accent;
    last.bq = last.tq = last.bPhase = -1;
    last.bLag = 0;
  }

  function hideBoss() {
    root.classList.remove('has-boss');
    last.bossOn = false;
    last.bName = null;
  }

  /** Combo milestone `i`: the word pops at the counter, the counter swells once, one sound. */
  function milestone(i) {
    comboPopText.data = MILE_TEXT[i];
    mileFlip = !mileFlip;
    comboPop.className = mileFlip ? MILE_CLS_A[i] : MILE_CLS_B[i];
    mileCombo();
    if (typeof sfx === 'function') sfx('combo', i);
  }

  /**
   * Daily score chip under the timer: n ≥ 0 shows "★ 12.345", null (or anything else) hides it.
   * Called by main.js at most twice a second; the DOM is touched only when the text changes.
   */
  function setDailyScore(n) {
    const raw = n !== null && typeof n === 'object' ? n.score : n; // dailyScore() result works too
    const v = raw === null || raw === undefined || raw === '' || !Number.isFinite(Number(raw)) ? null : Math.max(0, Math.floor(Number(raw)));
    if (v === daily) return;
    if (v === null) {
      dailyChip.hidden = true;
      root.classList.remove('is-daily');
    } else {
      dailyText.data = fmtInt(v);
      if (daily === null) {
        dailyChip.hidden = false;
        root.classList.add('is-daily');
      }
    }
    daily = v;
  }

  function update(world) {
    updateAbilities(world);
    if (!visible || !world) return;
    const p = world.player;

    // Level + XP
    const level = world.level | 0;
    if (level !== last.level) {
      lvText.data = String(level);
      if (primed && level > last.level) {
        popLevel();
        popXp();
      }
      last.level = level;
    }
    const need = +world.xpToNext || 0;
    const xq = need > 0 ? quant((+world.xp || 0) / need) : 0;
    if (xq !== last.xq) {
      // Level-ups reset the bar: snap instead of animating backwards.
      xpFill.classList.toggle('no-anim', xq < last.xq);
      xpFill.style.transform = SCALE_X[xq];
      last.xq = xq;
    }

    // HP
    if (p) {
      const hp = +p.hp || 0;
      const maxHp = +p.maxHp || 0;
      const hq = maxHp > 0 ? quant(hp / maxHp) : 0;
      if (hq !== last.hq) {
        if (primed && hq < last.hq) flashHp();
        hpFill.style.transform = SCALE_X[hq];
        hpTrail.style.transform = SCALE_X[hq];
        const low = hq > 0 && hq < STEPS * LOW_HP;
        if (low !== last.low) {
          hpWrap.classList.toggle('is-low', low);
          last.low = low;
        }
        last.hq = hq;
      }
      const shown = hp > 0 ? Math.ceil(hp) : 0;
      if (shown !== last.hp) {
        hpCur.data = String(shown);
        last.hp = shown;
      }
      const maxShown = Math.round(maxHp);
      if (maxShown !== last.maxHp) {
        hpMax.data = '/' + maxShown;
        last.maxHp = maxShown;
      }
    }

    // Timer
    const sec = Math.floor(+world.time || 0);
    if (sec !== last.sec) {
      timerText.data = fmtTime(sec);
      last.sec = sec;
    }

    // Kills + credits
    const kills = world.kills | 0;
    if (kills !== last.kills) {
      killsText.data = fmtInt(kills);
      last.kills = kills;
    }
    const credits = Math.floor(+world.credits || 0);
    if (credits !== last.credits) {
      creditsText.data = fmtInt(credits);
      if (primed && credits > last.credits) popCredits();
      last.credits = credits;
    }

    // Heat
    const heat = +world.heat || 0;
    if (heat !== last.heat) {
      const on = heat > 0;
      if (on) heatText.data = fmtHeat(heat);
      if (on !== last.heatOn) {
        heatEl.classList.toggle('is-on', on);
        last.heatOn = on;
      }
      if (primed && heat > last.heat && on) popHeat();
      last.heat = heat;
    }

    // Combo
    const combo = world.combo;
    const count = combo ? combo.count | 0 : 0;
    const timer = combo ? +combo.timer || 0 : 0;
    const best = combo ? combo.best | 0 : 0; // the run's best chain (sim; survives chain breaks and revives)
    if (count > last.count && timer > 0) comboPeak = timer; // timer was just reset to the full window
    const on = count >= COMBO_MIN && timer > 0;
    if (on !== last.comboOn) {
      comboEl.classList.toggle('is-on', on);
      last.comboOn = on;
      last.fq = -1;
    }
    if (on && count !== last.count) {
      comboText.data = String(count);
      const tier = count >= 50 ? 4 : count >= 30 ? 3 : count >= 15 ? 2 : 1;
      if (tier !== last.tier) {
        if (last.tier) comboEl.classList.remove(TIERS[last.tier]);
        comboEl.classList.add(TIERS[tier]);
        last.tier = tier;
      }
      if (primed && count > last.count) {
        pulseCombo();
        // Only a new height of this run pops (word, sound, vibration): a fresh chain re-crossing
        // ×25/×50/… below the run's best keeps just the counter pulse. Without combo.best (a mock
        // world) this falls back to once per chain.
        const mile = crossedMilestone(last.best > last.count ? last.best : last.count, count);
        if (mile >= 0) milestone(mile);
      }
    }
    last.count = count;
    last.best = best;
    if (on) {
      const win = comboWindow() || comboPeak;
      const r = win > 0 ? timer / win : 0;
      const dq = quant(r);
      if (dq !== last.dq) {
        comboDrain.style.transform = SCALE_X[dq];
        last.dq = dq;
      }
      const fq = r >= COMBO_FADE_FROM ? FADE_STEPS : Math.round((r / COMBO_FADE_FROM) * FADE_STEPS);
      if (fq !== last.fq) {
        comboInner.style.opacity = FADE[fq];
        last.fq = fq;
      }
    }

    // Portal indicator (stage 2): only class / text writes on change, one text write per second.
    const portal = world.portal;
    let pmode = 0;
    let psec = -1;
    let pfinal = false;
    if (portal && +portal.life > 0) {
      const life = +portal.life;
      psec = Math.ceil(life);
      pmode = life <= warnAt ? 3 : 2;
      pfinal = !!portal.final;
    } else if (world.state !== 'dead' && world.state !== 'extracted') {
      // the countdown to the next portal only while the run goes on (not during the death / extraction FX)
      const ab = world.abyss;
      if (ab) {
        // 2.2 A: no planned portal in the abyss – the depth and the time to the next one (2.3 B: depth d ends where
        // d + 1 starts on the abyss clock, abyssDepthStartOf), or the depth boss (gate > 0: the clock stands until it dies)
        if (+ab.gate > 0) pmode = 5;
        else {
          const left = abyssDepthStartOf(every, (ab.depth | 0) + 1) - (+ab.clock || 0);
          if (left > 0 && left < 3600) {
            psec = Math.ceil(left);
            pmode = 4;
          }
        }
      } else {
        const next = +world.nextPortalAt;
        const left = next - (+world.time || 0);
        if (next > 0 && left > 0 && left < 3600) {
          psec = Math.ceil(left);
          pmode = 1;
        }
      }
    }
    const pdepth = pmode >= 4 ? world.abyss.depth | 0 : -1;
    if (pmode !== last.pmode || pfinal !== last.pfinal || pdepth !== last.pdepth) {
      pchip.className = pfinal && pmode >= 2 && pmode <= 3 ? P_MODE_CLASS[pmode] + ' is-final' : P_MODE_CLASS[pmode];
      pLabel.data = pmode >= 4 ? t('TIEFE {0}', pdepth) : P_LABEL[pmode];
      if (pmode === 5) pTime.data = WARDEN; // no clock while the depth boss is due or alive
      last.pmode = pmode;
      last.pfinal = pfinal;
      last.pdepth = pdepth;
      last.psec = -1; // the clock is written below (again after the warden's text)
    }
    if (pmode && pmode !== 5 && psec !== last.psec) {
      pTime.data = fmtClock(psec);
      last.psec = psec;
    }
    updateGauge(world); // 2.3 A

    // Boss bar (stage 2): world.bossBar is maintained by the simulation every step.
    const bb = world.bossBar;
    if (bb && +bb.maxHp > 0) {
      if (!last.bossOn || bb.name !== last.bName || bb.kind !== last.bKind || bb.color !== last.bColor || bb.accent !== last.bAccent) {
        // the warden: a zone-kind boss that comes while the abyss's gate is open – the same test as main.js's banner
        // (onBossSpawned). Read when its bar comes up: a kill late in a step closes the gate a frame before the bar goes,
        // and the bar keeps WÄCHTER until then.
        setupBoss(bb, bb.kind === 2 && !!world.abyss && +world.abyss.gate > 0);
      }
      const bq = quant(+bb.hp / +bb.maxHp);
      if (bq !== last.bq) {
        if (bq > last.bq) {
          // new boss or healed: the damage chunk snaps along
          bossTrail.style.transform = SCALE_X[bq];
          last.tq = bq;
          last.bLag = 0;
        }
        bossFill.style.transform = SCALE_X[bq];
        last.bq = bq;
      }
      if (last.tq > last.bq) {
        // The white chunk lags behind and catches up in steps, so continuous damage stays visible.
        const t = now();
        if (!last.bLag) last.bLag = t;
        else if (t - last.bLag >= BOSS_TRAIL_MS) {
          bossTrail.style.transform = SCALE_X[last.bq];
          last.tq = last.bq;
          last.bLag = 0;
        }
      }
      const phase = bb.phase | 0;
      if (phase !== last.bPhase) {
        for (let i = 0; i < pipEls.length; i++) {
          pipEls[i].className = i < phase ? 'on' : i === phase ? 'on cur' : '';
        }
        if (primed && last.bPhase >= 0 && phase > last.bPhase) popBoss();
        last.bPhase = phase;
      }
    } else if (last.bossOn) {
      hideBoss();
    }

    primed = true;
  }

  function show() {
    if (visible) return;
    visible = true;
    reset();
    setDailyScore(null); // a new run: main.js sets the daily score again (daily runs only)
    root.classList.remove('is-hidden');
  }

  function hide() {
    if (!visible) return;
    visible = false;
    root.classList.add('is-hidden');
  }

  return {
    el: root,
    show,
    hide,
    update,
    setDailyScore,
    /** The daily score on the chip (null outside the daily) – the pause screen repeats it. */
    dailyScore: () => daily,
    isVisible: () => visible,
  };
}
