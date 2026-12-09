// Portal decision "NOCH EINE MINUTE?" (world.state 'portal', ARCHITECTURE §13.1): what is at
// stake (credits kept on extraction vs. on death, heat change), the next threat and two big
// thumb-zone buttons: EXTRAHIEREN (primary) and WEITERKÄMPFEN.
//
//   ui.showPortal(model /* PortalModel */, { onExtract, onContinue, armMs? });  ui.hidePortal();
//
// Same tap safety as the level-up cards: taps are ignored for ARM_MS after the screen appears
// (the steering thumb is still on the glass when the ship enters the portal) and a choice needs
// pointerdown + pointerup on the same button. Keys: 1 / Enter = EXTRAHIEREN, 2 = WEITERKÄMPFEN
// (after KEY_ARM_MS). The screen closes itself, then calls the callback.
// model.final (portal left by the zone boss) switches to the gold "ZONE GESCHAFFT" variant.
// model.daily: heat stays, so instead of the heat note the screen names the extraction's daily
// points (CONFIG.daily.score.extract, "Extrahieren: +3.000 Punkte").
// 2.2 C: model.weekly (truthy: a weekly run, never together with daily – the daily wins) – the mark WOCHE in the
// kicker; heat stays there too, and the week's points are the daily's, so the same "Heat bleibt" and points note.

import { hasIcon, icon } from '../icons.js';
import { createCountUp, esc, fmtClock, fmtHeat, fmtInt, fmtPct, h, isPrimaryPress, nbsp, now, pointInside } from '../dom.js';
import { dailyExtractPoints, deathRetention } from '../data.js';
import { clearTimer, setTimer } from '../../core/timers.js';
import { NUM, t } from '../../core/i18n.js';

const ARM_MS = 450;
const KEY_ARM_MS = 220;
const LEAVE_MS = 220;
const COUNT_MS = 520;

const num = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);

/** "Heat 2 → 3" chip; direction class: up (amber: risk and reward) / down (red) / same. */
function heatHtml(before, after, daily) {
  if (daily) return `<span class="vr-stake-heat is-same">${icon('heat', null, { glow: false })}<span>${t('Heat bleibt')}</span></span>`;
  const b = num(before);
  const a = num(after, b);
  const dir = a > b ? 'is-up' : a < b ? 'is-down' : 'is-same';
  const arrow = a > b ? 'arrowUp' : a < b ? 'arrowDown' : '';
  return (
    `<span class="vr-stake-heat ${dir}">${icon('heat', null, { glow: false })}` +
    `<span>${a !== b ? t('Heat {0} → {1}', esc(fmtHeat(b)), `<b>${esc(fmtHeat(a))}</b>`) : t('Heat {0}', esc(fmtHeat(b)))}</span>` +
    (arrow ? icon(arrow, null, { glow: false, cls: 'vr-heat-dir' }) : '') +
    '</span>'
  );
}

/**
 * What extracting does to the next runs (model.heatStep from meta/views.heatStep: null for daily
 * runs and at max heat): "Heat +1 · Gegner: +15 % Anzahl, … · Credits +25 %".
 */
function heatNoteHtml(step) {
  if (!step || typeof step !== 'object' || typeof step.riskText !== 'string' || !step.riskText) return '';
  const d = num(step.to) - num(step.from);
  const label = d > 0 ? t('Heat +{0}', d) : d < 0 ? t('Heat {0}', d) : t('Heat');
  const reward = typeof step.rewardText === 'string' && step.rewardText ? ` · ${esc(nbsp(step.rewardText))}` : '';
  return (
    '<p class="vr-heat-note">' +
    `${icon('heat', null, { glow: false })}<span><b>${esc(nbsp(label))}</b> · ${esc(nbsp(step.riskText))}${reward}</span>` +
    '</p>'
  );
}

/** 2.1: why extracting leaves heat as it is (model.capText from meta/views.portalModel): the zone's heat cap. */
function capNoteHtml(text) {
  if (typeof text !== 'string' || !text) return '';
  return `<p class="vr-heat-note is-cap">${icon('heat', null, { glow: false })}<span>${esc(nbsp(text))}</span></p>`;
}

/**
 * Daily run (heat stays, so no heat note): what the extraction is worth in the challenge – the
 * points make "noch eine Minute?" a real question there too.
 */
function dailyNoteHtml() {
  const pts = dailyExtractPoints();
  if (!pts) return '';
  return (
    '<p class="vr-heat-note is-daily">' +
    `${icon('daily', null, { glow: false })}<span><b>${t('Extrahieren: +{0} Punkte', fmtInt(pts))}</b> · ${t('bei einem Tod entfallen sie')}</span>` +
    '</p>'
  );
}

function threatHtml(th) {
  if (!th || typeof th !== 'object' || !th.name) return '';
  const zone = th.kind === 'zone';
  const secs = num(th.inSeconds, -1);
  const name = `<b>${esc(th.name)}</b>`;
  let text;
  if (secs >= 0) text = zone ? t('Zonen-Boss {0} in {1}', name, fmtClock(secs)) : t('Mini-Boss {0} in {1}', name, fmtClock(secs));
  else text = zone ? t('Zonen-Boss {0} im Anmarsch', name) : t('Mini-Boss {0} im Anmarsch', name);
  // 2.0: the mini-boss that really comes (meta/views nextThreat id: JÄGER 'hunter' or PHALANX 'phalanx')
  const mini = typeof th.id === 'string' && hasIcon(th.id) ? th.id : 'hunter';
  return (
    `<div class="vr-threat${zone ? ' is-zone' : ''}">` +
    `${icon(zone ? 'boss' : mini, null, { glow: false })}` +
    `<span>${text}</span>` +
    '</div>'
  );
}

export function createPortal(layer, ctx) {
  const root = h('div', 'vr-screen vr-portal');
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-label', t('Noch eine Minute?'));
  root.hidden = true;
  layer.appendChild(root);

  let open = false;
  let opts = {};
  let shownAt = 0;
  let armedAt = 0;
  let leaveTimer = 0;
  let down = null; // { el, id }
  let counters = [];
  let sig = '';

  /** Fields the screen shows: an identical re-send (e.g. every frame) keeps the open screen as is. */
  function sigOf(m) {
    const t = m.nextThreat && typeof m.nextThreat === 'object' ? m.nextThreat : null;
    return [m.credits, m.keepExtract, m.keepDeath, m.retentionPct, m.heat, m.heatAfterExtract, m.heatAfterDeath, m.final ? 1 : 0, m.index, m.daily ? 1 : m.weekly ? 2 : 0, Math.floor(Number(m.time) || 0),
      t ? t.kind + ':' + t.name + ':' + Math.ceil(Number(t.inSeconds) || 0) : '', typeof m.capText === 'string' ? m.capText : ''].join('|');
  }

  function render(m) {
    const final = !!m.final;
    // 2.2 C: a weekly run plays like the daily here (heat stays, points), with its own mark
    const week = !m.daily && !!m.weekly;
    const daily = !!m.daily || week;
    const credits = Math.max(0, Math.floor(num(m.credits)));
    const keepExtract = Math.max(0, Math.floor(num(m.keepExtract, credits)));
    let pct = num(m.retentionPct, NaN);
    if (!Number.isFinite(pct)) pct = deathRetention();
    const share = pct > 1 ? pct / 100 : pct;
    const keepDeath = Math.max(0, Math.floor(num(m.keepDeath, Math.floor(credits * share))));
    const heat = num(m.heat);
    const index = num(m.index) | 0;
    const kicker = final
      ? `${icon('check', null, { glow: false })}<span>${t('ZONE GESCHAFFT')}</span>`
      : `${icon('portal', null, { glow: false })}<span>${index > 0 ? t('PORTAL {0}', index) : t('PORTAL')}` +
        `${Number.isFinite(Number(m.time)) && m.time > 0 ? ` · ${fmtClock(m.time)}` : ''}</span>`;
    const sub = final
      ? t('Der Boss ist besiegt. Sichere deine Beute – oder hol dir noch mehr.')
      : t('Jetzt sichern – oder weiterkämpfen für mehr Beute.'); // not "alles riskieren": a death keeps a share (card below)

    root.className = 'vr-screen vr-portal' + (final ? ' is-final' : '');
    root.innerHTML =
      '<div class="vr-backdrop" aria-hidden="true"><span class="vr-portal-swirl"></span></div>' +
      '<div class="vr-portal-in">' +
      '<header class="vr-portal-head">' +
      `<div class="vr-portal-kicker">${kicker}${week ? `<i class="vr-daily-tag is-week">${t('WOCHE')}</i>` : daily ? `<i class="vr-daily-tag">${t('DAILY CHALLENGE')}</i>` : ''}</div>` +
      `<h2 class="vr-portal-title">${t('NOCH EINE MINUTE?')}</h2>` +
      `<p class="vr-portal-sub">${sub}</p>` +
      '</header>' +
      '<div class="vr-stakes">' +
      `<div class="vr-stake is-safe" aria-label="${t('Sichern: {0} Credits (100 %)', fmtInt(keepExtract))}">` +
      `<div class="vr-stake-top">${icon('portal', null, { glow: false })}<span>${t('Sichern')}</span></div>` +
      `<div class="vr-stake-val">${icon('credits')}<b class="vr-stake-a">0</b></div>` +
      `<div class="vr-stake-pct">(100${NUM.pct})</div>` +
      heatHtml(heat, m.heatAfterExtract, daily) +
      '</div>' +
      `<div class="vr-stakes-or" aria-hidden="true"><span>${t('ODER')}</span></div>` +
      `<div class="vr-stake is-risk" aria-label="${t('Bei Tod: {0} Credits ({1})', fmtInt(keepDeath), fmtPct(share))}">` +
      `<div class="vr-stake-top">${icon('skull', null, { glow: false })}<span>${t('Bei Tod')}</span></div>` +
      `<div class="vr-stake-val">${icon('credits', null, { glow: false })}<b class="vr-stake-b">0</b></div>` +
      `<div class="vr-stake-pct">(${fmtPct(share)})</div>` +
      heatHtml(heat, m.heatAfterDeath, daily) +
      '</div>' +
      '</div>' +
      (daily ? dailyNoteHtml() : heatNoteHtml(m.heatStep) || capNoteHtml(m.capText)) +
      threatHtml(m.nextThreat) +
      '<footer class="vr-portal-foot">' +
      `<button type="button" class="vr-btn vr-btn-primary vr-btn-huge vr-btn-extract" data-pick="extract">${icon('portal')}<span>${t('EXTRAHIEREN')}</span><span class="vr-key" aria-hidden="true">1</span></button>` +
      `<button type="button" class="vr-btn vr-btn-ghost vr-btn-big vr-btn-fight" data-pick="continue">${icon('fight')}<span>${t('WEITERKÄMPFEN')}</span><span class="vr-key" aria-hidden="true">2</span></button>` +
      '</footer>' +
      '</div>';

    const a = root.querySelector('.vr-stake-a');
    const b = root.querySelector('.vr-stake-b');
    a.textContent = '';
    b.textContent = '';
    const ca = createCountUp(a.appendChild(document.createTextNode('')), COUNT_MS);
    const cb = createCountUp(b.appendChild(document.createTextNode('')), COUNT_MS);
    ca.set(0, false);
    cb.set(0, false);
    ca.set(keepExtract);
    cb.set(keepDeath);
    counters = [ca, cb];
  }

  function show(model, o) {
    const m = model && typeof model === 'object' ? model : {};
    const nextSig = sigOf(m);
    if (open && nextSig === sig) {
      if (o && typeof o === 'object') opts = o; // fresh handlers, same screen: no re-arm, no re-count
      return;
    }
    const refresh = open;
    opts = o && typeof o === 'object' ? o : {};
    sig = nextSig;
    clearTimer(leaveTimer);
    render(m);
    if (refresh) {
      // changed while open (e.g. the threat countdown): keep the arming, skip the entrance
      root.classList.add('is-refresh');
      for (const c of counters) c.stop();
      down = null; // the pressed button was replaced
      root.hidden = false;
      return;
    }
    root.hidden = false;
    open = true;
    down = null;
    shownAt = now();
    armedAt = shownAt + (Number.isFinite(opts.armMs) ? opts.armMs : ARM_MS);
    ctx.changed();
  }

  function hide() {
    if (!open) return;
    open = false;
    down = null;
    for (const c of counters) c.stop();
    counters = [];
    root.classList.add('is-leaving');
    clearTimer(leaveTimer);
    leaveTimer = setTimer(() => {
      if (open) return;
      root.hidden = true;
      root.textContent = '';
    }, LEAVE_MS);
    ctx.changed();
  }

  /** EXTRAHIEREN / WEITERKÄMPFEN – a decision like a card: 'pick' (the world's sounds follow). */
  function choose(which) {
    if (!open) return;
    const cb = which === 'extract' ? opts.onExtract : opts.onContinue;
    const btn = root.querySelector(`[data-pick="${which}"]`);
    if (btn) btn.classList.add('is-picked');
    ctx.sfx('pick');
    hide();
    if (typeof cb === 'function') cb();
  }

  root.addEventListener('pointerdown', (e) => {
    if (!open || !isPrimaryPress(e)) return;
    const target = e.target.closest('[data-pick]');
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
    if (!open || now() < armedAt) return;
    if (!pointInside(d.el, e.clientX, e.clientY)) return; // slid off the button
    choose(d.el.getAttribute('data-pick'));
  });

  const cancel = (e) => {
    if (!down || (e.pointerId !== undefined && e.pointerId !== down.id)) return;
    down.el.classList.remove('is-pressed');
    down = null;
  };
  root.addEventListener('pointercancel', cancel);
  root.addEventListener('pointerleave', (e) => {
    if (e.pointerType === 'mouse') cancel(e);
  });

  // Keyboard activation of a focused button (click with detail 0); pointer clicks are decided above.
  root.addEventListener('click', (e) => {
    if (e.detail !== 0) return;
    const target = e.target.closest('[data-pick]');
    if (!target || !open || now() < shownAt + KEY_ARM_MS) return;
    choose(target.getAttribute('data-pick'));
  });
  root.addEventListener('contextmenu', (e) => e.preventDefault());

  function onKey(e) {
    if (!open) return false;
    const code = e.code || '';
    let which = '';
    if (e.key === '1' || code === 'Digit1' || code === 'Numpad1') which = 'extract';
    else if (e.key === '2' || code === 'Digit2' || code === 'Numpad2') which = 'continue';
    else if (e.key === 'Enter' || code === 'NumpadEnter') {
      // a focused button handles Enter natively (click with detail 0)
      if (e.target && e.target.closest && e.target.closest('button') && root.contains(e.target)) return false;
      which = 'extract';
    }
    if (!which) return false;
    if (!e.repeat && now() >= shownAt + KEY_ARM_MS) choose(which);
    return true;
  }

  return {
    show,
    hide,
    isOpen: () => open,
    onKey,
  };
}
