// Daily login bonus "TAGESBONUS" (ARCHITECTURE §14.1/§14.7): seven fields (credits, pass XP),
// claimed ones checked, today highlighted, ABHOLEN in the thumb zone. The claim is celebrated
// (burst on today's field, count-up of the reward); the cycle is cumulative, so the note says
// "Verpasste Tage setzen nichts zurück". A dialog over the dimmed menu.
//
//   ui.showLogin(status /* loginStatus */, { onClaim, onClose });
//   ui.updateLogin(status);  ui.hideLogin();              // showLogin while open = update
//
// ABHOLEN → onClaim() (may return { ok, reward } like meta/login.claimLogin, or a Promise of it):
// ok === false → a short "schon abgeholt" line, otherwise the celebration; the button then reads
// WEITER (closes → onClose). An update whose today field turned claimed celebrates as well (once).
// SPÄTER / Escape → onClose without claiming. Enter / Space = the main button.
// Stage 4 sounds: ABHOLEN 'claim' (then 'count' ticks while the reward counts up; a refused claim
// 'error'), SPÄTER / WEITER / Escape 'close'.

import { icon } from '../icons.js';
import { createCountUp, esc, fmtInt, isFailure, isThenable, nudge } from '../dom.js';
import { normLogin, normReward } from '../models.js';
import { createShell } from './shell.js';
import { t } from '../../core/i18n.js';

const ARM_MS = 350; // opens on its own over the menu: the tap that was meant for the menu must not claim

function daySig(s) {
  return s.rewards.map((r) => `${r.day}:${r.credits}:${r.passXp}:${r.claimed ? 1 : 0}${r.today ? 1 : 0}`).join('|') + '|' + (s.claimable ? 1 : 0);
}

export function createLogin(layer, ctx) {
  const shell = createShell(layer, ctx, { cls: 'vr-login', label: t('Tagesbonus'), armMs: ARM_MS });
  const root = shell.root;
  let opts = {};
  let status = normLogin(null);
  let sig = '';
  let celebrated = false;
  let busy = false;
  let gainCount = null;
  let el = {};

  function dayHtml(r, i, n) {
    const big = i === n - 1 && n === 7;
    const cls =
      'vr-lg-day' +
      (r.claimed ? ' is-claimed' : '') +
      (r.today && !r.claimed ? ' is-today' : '') +
      (r.today && r.claimed ? ' is-done-today' : '') +
      (big ? ' is-big' : '');
    const parts = [t('Tag {0}: {1} Credits', r.day, fmtInt(r.credits))];
    if (r.passXp) parts.push(t('{0} Pass-XP', fmtInt(r.passXp)));
    if (r.claimed) parts.push(t('abgeholt'));
    else if (r.today) parts.push(t('heute'));
    const label = parts.join(', ');
    return (
      `<div class="${cls}" style="--i:${i}" data-day="${i}" aria-label="${esc(label)}">` +
      `<span class="vr-lg-n">${r.today ? t('HEUTE') : t('TAG {0}', r.day)}</span>` +
      `<span class="vr-lg-cr">${icon('credits', null, { glow: false })}<b>${fmtInt(r.credits)}</b></span>` +
      (r.passXp ? `<span class="vr-lg-xp">+${fmtInt(r.passXp)} XP</span>` : '<span class="vr-lg-xp is-none"></span>') +
      `<i class="vr-lg-check" aria-hidden="true">${icon('check', null, { glow: false })}</i>` +
      '<i class="vr-lg-burst" aria-hidden="true"></i>' +
      '</div>'
    );
  }

  function gridHtml() {
    const n = status.rewards.length;
    return status.rewards.map((r, i) => dayHtml(r, i, n)).join('');
  }

  function subText() {
    const n = status.rewards.length || 7;
    return t('Tag {0} von {1}', status.dayInCycle, n);
  }

  function footHtml() {
    if (status.claimable && !celebrated) {
      return (
        `<button type="button" class="vr-btn vr-btn-primary vr-btn-huge vr-lg-claim" data-act="claim">${icon('gift')}<span>${t('ABHOLEN')}</span></button>` +
        `<button type="button" class="vr-btn vr-btn-ghost vr-lg-later" data-act="close">${t('SPÄTER')}</button>`
      );
    }
    return `<button type="button" class="vr-btn vr-btn-primary vr-btn-huge vr-lg-claim is-next" data-act="close">${icon('play')}<span>${t('WEITER')}</span></button>`;
  }

  function render() {
    root.className = 'vr-screen vr-login';
    root.innerHTML =
      '<div class="vr-backdrop" aria-hidden="true"></div>' +
      '<div class="vr-scroll"><div class="vr-panel vr-lg-panel">' +
      '<header class="vr-lg-head">' +
      `<div class="vr-lg-gift" aria-hidden="true">${icon('gift')}</div>` +
      `<h2 class="vr-lg-title">${t('TAGESBONUS')}</h2>` +
      `<div class="vr-lg-sub">${esc(subText())}</div>` +
      '</header>' +
      `<div class="vr-lg-grid">${gridHtml()}</div>` +
      '<div class="vr-lg-gain" aria-live="polite"></div>' +
      `<p class="vr-lg-note">${icon('info', null, { glow: false })}<span>${t('Verpasste Tage setzen nichts zurück – dein nächster Bonus wartet.')}</span></p>` +
      '</div>' +
      `<div class="vr-lg-foot">${footHtml()}</div>` +
      '</div>';
    el = {
      grid: root.querySelector('.vr-lg-grid'),
      sub: root.querySelector('.vr-lg-sub'),
      gain: root.querySelector('.vr-lg-gain'),
      foot: root.querySelector('.vr-lg-foot'),
    };
    gainCount = null;
    sig = daySig(status);
  }

  /** Today's field pops, the burst plays, the reward counts up; ABHOLEN turns into WEITER. */
  function celebrate(reward) {
    if (celebrated || !el.grid) return;
    celebrated = true;
    const idx = status.todayIndex;
    const today = status.rewards[idx] || null;
    const r = normReward(reward) || (today ? { credits: today.credits, passXp: today.passXp, skin: '' } : null);
    const cell = idx >= 0 ? el.grid.querySelector(`[data-day="${idx}"]`) : null;
    if (cell) {
      cell.classList.remove('is-today');
      cell.classList.add('is-claimed', 'is-done-today', 'is-pop');
    }
    if (r) {
      el.gain.className = 'vr-lg-gain is-on';
      el.gain.innerHTML =
        `<span class="vr-lg-gain-cr">${icon('credits')}<b>+<span class="vr-lg-gain-n"></span></b><small>${t('Credits')}</small></span>` +
        (r.passXp ? `<span class="vr-lg-gain-xp">${icon('pass', null, { glow: false })}+${t('{0} Pass-XP', fmtInt(r.passXp))}</span>` : '');
      const n = el.gain.querySelector('.vr-lg-gain-n');
      gainCount = createCountUp(n.appendChild(document.createTextNode('')), 700, fmtInt, (p, rising) => {
        if (rising && shell.isOpen()) ctx.tick(p);
      });
      gainCount.set(0, false);
      gainCount.set(r.credits);
    }
    el.foot.innerHTML = footHtml();
    shell.rearm(380); // the celebrating tap must not hit WEITER right away
  }

  function failed(text) {
    if (!el.gain) return;
    el.gain.className = 'vr-lg-gain is-on is-warn';
    el.gain.innerHTML = `${icon('warn', null, { glow: false })}<span>${esc(text)}</span>`;
    const b = el.foot && el.foot.querySelector('[data-act="claim"]');
    if (b) nudge(b);
  }

  function claim(btn) {
    if (busy || celebrated || !status.claimable) return;
    const today = status.rewards[status.todayIndex];
    if (typeof opts.onClaim !== 'function') return;
    const res = opts.onClaim();
    const settle = (v) => {
      busy = false;
      if (btn) btn.classList.remove('is-busy');
      if (!shell.isOpen()) return;
      if (isFailure(v)) {
        if (!celebrated) {
          failed(t('Der Bonus ist heute schon abgeholt.'));
          ctx.sfx('error');
        }
        return;
      }
      // the claim's sound – also when main.js already sent the claimed status (updateLogin celebrates silently)
      ctx.sfx('claim');
      celebrate((v && typeof v === 'object' && v.reward) || (today ? { credits: today.credits, passXp: today.passXp } : null));
    };
    if (isThenable(res)) {
      busy = true;
      if (btn) btn.classList.add('is-busy');
      res.then(settle, () => settle(false));
    } else settle(res);
  }

  function show(s, o) {
    if (shell.isOpen()) {
      if (o && typeof o === 'object') opts = o;
      update(s);
      return;
    }
    opts = o && typeof o === 'object' ? o : {};
    status = normLogin(s);
    celebrated = false;
    busy = false;
    render();
    shell.enter();
  }

  function update(s) {
    if (!shell.isOpen()) return;
    const prev = status;
    status = normLogin(s);
    const nextSig = daySig(status);
    if (nextSig === sig) return;
    // today's field turned claimed while we showed it claimable: main.js claimed → celebrate
    const ti = status.todayIndex;
    const justClaimed = prev.claimable && !status.claimable && ti >= 0 && status.rewards[ti] && status.rewards[ti].claimed;
    if (justClaimed && !celebrated) {
      sig = nextSig;
      const r = status.rewards[ti];
      celebrate({ credits: r.credits, passXp: r.passXp });
      return;
    }
    if (celebrated) {
      sig = nextSig; // keep the celebration on screen; the fields already show the claim
      return;
    }
    render();
    root.classList.add('is-refresh'); // no second entrance animation
  }

  function hide() {
    if (gainCount) gainCount.stop();
    shell.hide();
  }

  function close() {
    if (!shell.isOpen()) return;
    if (gainCount) gainCount.stop();
    ctx.sfx('close');
    shell.closeWith(opts.onClose);
  }

  root.addEventListener('click', (e) => {
    if (!shell.armed()) return;
    const b = e.target.closest('button');
    if (!b || !root.contains(b)) return;
    const act = b.getAttribute('data-act');
    if (act === 'claim') claim(b);
    else if (act === 'close') close();
  });

  function onKey(e) {
    if (!shell.isOpen()) return false;
    if (e.key === 'Escape' || e.key === 'Backspace') {
      if (!e.repeat) close();
      return true;
    }
    if (e.key === 'Enter' || e.key === ' ' || e.code === 'Space') {
      if (e.target && e.target.closest && e.target.closest('button') && root.contains(e.target)) return false;
      if (!e.repeat && shell.armed()) {
        const b = el.foot && el.foot.querySelector('[data-act="claim"]');
        if (b) claim(b);
        else close();
      }
      return true;
    }
    return false;
  }

  return {
    show,
    update,
    hide,
    back: () => (shell.isOpen() ? (close(), true) : false),
    isOpen: shell.isOpen,
    onKey,
  };
}
