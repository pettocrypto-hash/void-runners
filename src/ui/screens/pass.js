// Battle pass (ARCHITECTURE §14.1/§14.7): season header with countdown, tier + XP bar, a vertical
// tier track with the free and the premium reward side by side (credits, skin swatches),
// claimable rewards glow, ALLE ABHOLEN, premium lock + PREMIUM FREISCHALTEN (price).
//
//   ui.showPass(view /* passView */, { onClaim(tier?, track?), onBuyPremium, onClose });
//   ui.updatePass(view);  ui.hidePass();                   // showPass while open = update
//
// A glowing reward cell → onClaim(tier, 'free' | 'premium'); ALLE ABHOLEN → onClaim() (all
// open ones). main.js claims (meta/battlepass.claimPass) and calls updatePass(passView(…)):
// the update patches only the rows that changed (scroll position stays) and celebrates every
// newly claimed reward (cell pop + snack). PREMIUM FREISCHALTEN → onBuyPremium() (may return a
// Promise: the button waits meanwhile); premium arriving via updatePass unlocks the right column.
// A skin the player owns already (the seasons repeat the same skins; tiers[i].freeOwned /
// premiumOwned) reads "BESITZT DU · +300 Credits" and its claim reports the credits; the premium
// pitch counts only skins not owned yet (passView.premiumNewSkins).
// Stage 4 (§15.6): the header line under the title names the season's theme (passView.theme.name,
// "SAISON 2 · NEON-NACHT") and, when the theme ran before (passView.repeat), says honestly
// "Wiederholung – Skins, die du hast, werden zu +300 Credits". Without a theme the line is absent.
// Sounds: a reward cell / ALLE ABHOLEN 'claim', PREMIUM FREISCHALTEN 'tap' (main.js plays
// 'purchase'), ZURÜCK / Escape 'close'.

import { icon } from '../icons.js';
import { esc, fmtCountdown, fmtInt, isFailure, isThenable, nudge } from '../dom.js';
import { normPass } from '../models.js';
import { duplicateCredits, passPrice, passXpPerTier, skinInfo } from '../data.js';
import { accentStyle, backHtml, backSquareHtml, createShell, createSnack, sheetHtml } from './shell.js';

const ACCENT = accentStyle('#c77dff', '199, 125, 255');
const LOOKUPS = { xpPerTier: passXpPerTier, passPrice };

/**
 * An open skin reward the player owns already (the seasons repeat the same skins): claiming it pays
 * CONFIG.cosmetics.duplicateCredits instead – the cell says so before the claim.
 */
function ownedOpen(t, track) {
  return track === 'free' ? t.freeOwned && !t.freeClaimed : t.premiumOwned && !t.premiumClaimed;
}

function rewardInner(r, owned) {
  if (!r) return '<span class="vr-ps-none">–</span>';
  if (r.skin) {
    const sk = skinInfo(r.skin);
    const c = (sk && sk.color) || '#ffffff';
    const t = (sk && sk.trail) || c;
    const name = esc(sk ? sk.name : r.skin);
    return (
      `<span class="vr-ps-skin${owned ? ' is-owned' : ''}" style="--s:${c};--t:${t}"><span class="vr-swatch is-mini">${icon('ship', c)}<i></i></span>` +
      (owned
        ? `<span><small>BESITZT DU</small><b>${name}</b><em>+${fmtInt(duplicateCredits())}&nbsp;Credits</em></span></span>`
        : `<span><small>Skin</small><b>${name}</b></span></span>`)
    );
  }
  let s = '';
  if (r.credits) s += `<span class="vr-ps-cr">${icon('credits', null, { glow: false })}<b>${fmtInt(r.credits)}</b></span>`;
  if (r.passXp) s += `<span class="vr-ps-xp">+${fmtInt(r.passXp)} XP</span>`;
  return s || '<span class="vr-ps-none">–</span>';
}

function rewardLabel(r, owned) {
  if (!r) return 'nichts';
  if (r.skin) {
    const sk = skinInfo(r.skin);
    const name = sk ? sk.name : r.skin;
    return owned ? `Skin ${name} – besitzt du, stattdessen ${fmtInt(duplicateCredits())} Credits` : `Skin ${name}`;
  }
  return `${fmtInt(r.credits)} Credits`;
}

function cellState(t, track, premium) {
  const r = track === 'free' ? t.free : t.premium;
  const claimed = track === 'free' ? t.freeClaimed : t.premiumClaimed;
  if (!r) return 'empty';
  if (claimed) return 'claimed';
  if (track === 'premium' && !premium) return t.reached ? 'locked-ready' : 'locked';
  return t.reached ? 'claimable' : 'pending';
}

function cellHtml(t, track, premium) {
  const r = track === 'free' ? t.free : t.premium;
  const st = cellState(t, track, premium);
  const cls = `vr-ps-cell is-${track} st-${st}`;
  const owned = ownedOpen(t, track);
  const inner = rewardInner(r, owned);
  if (st === 'claimable') {
    return (
      `<button type="button" class="${cls}" data-claim="${t.tier}:${track}" aria-label="Stufe ${t.tier}, ${track === 'free' ? 'Gratis' : 'Premium'}: ${esc(rewardLabel(r, owned))} abholen">` +
      `${inner}<span class="vr-ps-take">ABHOLEN</span></button>`
    );
  }
  const badge =
    st === 'claimed'
      ? `<i class="vr-ps-badge is-ok" aria-hidden="true">${icon('check', null, { glow: false })}</i>`
      : st === 'locked' || st === 'locked-ready'
        ? `<i class="vr-ps-badge is-lock" aria-hidden="true">${icon('lock', null, { glow: false })}</i>`
        : '';
  return `<div class="${cls}">${inner}${badge}</div>`;
}

function rowSig(t, premium, current) {
  return `${t.tier}|${t.reached ? 1 : 0}|${current ? 1 : 0}|${cellState(t, 'free', premium)}|${cellState(t, 'premium', premium)}|${JSON.stringify(t.free)}|${JSON.stringify(t.premium)}|${t.freeOwned ? 1 : 0}${t.premiumOwned ? 1 : 0}`;
}

export function createPass(layer, ctx) {
  const shell = createShell(layer, ctx, { cls: 'vr-sheet vr-pass', label: 'Battle Pass' });
  const root = shell.root;
  let opts = {};
  let data = normPass(null);
  let sigs = new Map();
  let statusSig = '';
  let footSig = '';
  let themeSig = '';
  let buying = false;
  let el = {};
  const snack = createSnack(() => el.snack, 2200);

  const currentTier = () => Math.min(Math.max(1, data.tier + 1), Math.max(1, data.maxTier)); // the tier being worked on

  function rowHtml(t) {
    const current = !t.reached && t.tier === currentTier();
    return (
      `<div class="vr-ps-row${t.reached ? ' is-reached' : ''}${current ? ' is-current' : ''}" data-tier="${t.tier}">` +
      cellHtml(t, 'free', data.premium) +
      `<div class="vr-ps-tier"><b>${t.tier}</b></div>` +
      cellHtml(t, 'premium', data.premium) +
      '</div>'
    );
  }

  /**
   * What the premium track adds for THIS player (no promises the view does not hold): the premium
   * skins not owned yet (passView.premiumNewSkins; else counted from the tiers) – a season that
   * repeats skins the player has brings credits only.
   */
  function premiumPitch() {
    let n = data.premiumNewSkins;
    if (n === null) {
      const fresh = new Set();
      for (const t of data.tiers) if (t.premium && t.premium.skin && !t.premiumOwned && !t.premiumClaimed) fresh.add(t.premium.skin);
      n = fresh.size;
    }
    if (n > 1) return `${n} exklusive Skins + mehr Credits`;
    if (n === 1) return '1 exklusiver Skin + mehr Credits';
    return 'Mehr Credits pro Stufe';
  }

  function statusHtml() {
    const maxed = data.maxTier > 0 && data.tier >= data.maxTier;
    const frac = maxed ? 1 : data.xpPerTier > 0 ? data.xpInTier / data.xpPerTier : 0;
    const prem = data.premium
      ? `<div class="vr-ps-prem is-on">${icon('crown', null, { glow: false })}<span><b>PREMIUM AKTIV</b><small>Saison ${data.season}</small></span></div>`
      : typeof opts.onBuyPremium === 'function'
        ? `<button type="button" class="vr-ps-buy${buying ? ' is-busy' : ''}" data-act="premium">${icon('crown')}` +
          `<span><b>PREMIUM FREISCHALTEN</b><small>${esc(premiumPitch())}</small></span>` +
          (data.price ? `<em>${esc(data.price)}</em>` : '') +
          '</button>'
        : '';
    // with a theme line in the header the season number is said there already
    const season = data.theme ? (data.maxTier ? `Stufe ${data.tier} von ${data.maxTier}` : `Stufe ${data.tier}`) : `Saison ${data.season}${data.maxTier ? ` · Stufe ${data.tier} von ${data.maxTier}` : ''}`;
    return (
      '<div class="vr-ps-tierbox">' +
      `<span class="vr-ps-big" aria-hidden="true"><small>STUFE</small><b>${data.tier}</b></span>` +
      '<div class="vr-ps-xpbox">' +
      `<div class="vr-ps-season">${season}</div>` +
      `<span class="vr-ps-bar" aria-hidden="true"><i style="--v:${Math.round(frac * 1000) / 1000}"></i></span>` +
      `<div class="vr-ps-xp">${maxed ? 'Alle Stufen erreicht!' : `${fmtInt(data.xpInTier)} / ${fmtInt(data.xpPerTier)} XP bis Stufe ${data.tier + 1}`}</div>` +
      '</div>' +
      '</div>' +
      prem
    );
  }

  function footHtml() {
    if (data.claimable > 0 && typeof opts.onClaim === 'function') {
      return (
        backSquareHtml() +
        `<button type="button" class="vr-btn vr-btn-primary vr-btn-huge vr-ps-all" data-act="all">${icon('gift')}<span>ALLE ABHOLEN</span><i class="vr-ps-n">${data.claimable}</i></button>`
      );
    }
    return backHtml();
  }

  function chipHtml() {
    const t = data.endsInMs == null ? '' : data.endsInMs > 0 ? fmtCountdown(data.endsInMs) : 'endet jetzt';
    return t ? `<span class="vr-sheet-chip">${icon('clock', null, { glow: false })}${esc(t)}</span>` : '';
  }

  /** Header line: the season's theme and, for a repeated theme, the honest duplicate note. */
  function themeHtml() {
    if (!data.theme) return '';
    return (
      `<span class="vr-ps-theme">${icon('sparkle', null, { glow: false })}<span>Saison ${data.season} · <b>${esc(data.theme.name)}</b></span></span>` +
      (data.repeat
        ? `<span class="vr-ps-repeat">${icon('restart', null, { glow: false })}<span>${
            data.repeatText ? esc(data.repeatText) : `Wiederholung – Skins, die du hast, werden zu +${fmtInt(duplicateCredits())}&nbsp;Credits`
          }</span></span>`
        : '')
    );
  }
  const themeSigOf = () => (data.theme ? `${data.season}|${data.theme.name}|${data.repeat ? 1 : 0}|${data.repeatText}` : '');

  /** The theme line changed (season rollover while open): rebuild just that line. */
  function patchTheme() {
    const sig = themeSigOf();
    if (sig === themeSig) return;
    themeSig = sig;
    const html = themeHtml();
    let sub = root.querySelector('.vr-sheet-sub');
    if (!html) {
      if (sub) sub.remove();
      return;
    }
    if (!sub) {
      const head = root.querySelector('.vr-sheet-head');
      if (!head) return;
      head.insertAdjacentHTML('afterend', '<div class="vr-sheet-sub vr-ps-sub"></div>');
      sub = root.querySelector('.vr-sheet-sub');
    }
    sub.innerHTML = html;
  }

  function render() {
    root.className = 'vr-screen vr-sheet vr-pass';
    themeSig = themeSigOf();
    root.innerHTML = sheetHtml({
      ico: 'pass',
      title: 'BATTLE PASS',
      accent: ACCENT,
      chip: chipHtml(),
      sub: themeHtml(),
      body:
        `<section class="vr-ps-status">${statusHtml()}</section>` +
        `<div class="vr-ps-head" aria-hidden="true"><span>GRATIS</span><span>STUFE</span><span>${icon('crown', null, { glow: false })}PREMIUM</span></div>` +
        `<div class="vr-ps-track${data.premium ? ' is-premium' : ''}">${data.tiers.map(rowHtml).join('')}</div>`,
      foot: footHtml(),
      bodyCls: 'is-flat',
    });
    el = {
      chip: root.querySelector('.vr-sheet-chip'),
      status: root.querySelector('.vr-ps-status'),
      track: root.querySelector('.vr-ps-track'),
      foot: root.querySelector('.vr-sheet-foot'),
      snack: root.querySelector('.vr-snack'),
    };
    sigs = new Map();
    const cur = currentTier();
    for (const t of data.tiers) sigs.set(t.tier, rowSig(t, data.premium, !t.reached && t.tier === cur));
    statusSig = statusSigOf();
    footSig = footSigOf();
  }

  const statusSigOf = () =>
    `${data.tier}|${data.xpInTier}|${data.xpPerTier}|${data.premium}|${data.season}|${data.price}|${buying}|${data.maxTier}|${data.premium ? '' : premiumPitch()}|${data.theme ? 1 : 0}`;
  const footSigOf = () => `${data.claimable}|${typeof opts.onClaim === 'function'}`;

  /** Scrolls the track so the first claimable reward, or else the current tier, is in view. */
  function focusTrack() {
    if (!el.track) return;
    const target = el.track.querySelector('.st-claimable') || el.track.querySelector('.vr-ps-row.is-current') || el.track.lastElementChild;
    if (!target) return;
    const row = target.closest('.vr-ps-row') || target;
    el.track.scrollTop = Math.max(0, row.offsetTop - el.track.clientHeight / 2 + row.offsetHeight / 2);
  }

  function show(v, o) {
    if (shell.isOpen()) {
      if (o && typeof o === 'object') opts = o;
      update(v);
      return;
    }
    opts = o && typeof o === 'object' ? o : {};
    data = normPass(v, LOOKUPS);
    buying = false;
    render();
    shell.enter();
    focusTrack();
  }

  function update(v) {
    if (!shell.isOpen()) return;
    const prev = data;
    data = normPass(v, LOOKUPS);
    if (data.tiers.length !== prev.tiers.length) {
      const s = el.track ? el.track.scrollTop : 0;
      render();
      root.classList.add('is-refresh');
      if (el.track) el.track.scrollTop = s;
      return;
    }
    if (!prev.premium && data.premium) buying = false;
    // rows: patch what changed, celebrate fresh claims
    const won = [];
    const cur = currentTier();
    const rows = el.track.children;
    for (let i = 0; i < data.tiers.length; i++) {
      const t = data.tiers[i];
      const s = rowSig(t, data.premium, !t.reached && t.tier === cur);
      if (s === sigs.get(t.tier)) continue;
      sigs.set(t.tier, s);
      const p = prev.tiers[i];
      const holder = document.createElement('div');
      holder.innerHTML = rowHtml(t);
      const row = holder.firstElementChild;
      // dup: the skin was owned already (the cell said so) – it paid the duplicate credits
      if (p && t.free && t.freeClaimed && !p.freeClaimed) {
        row.querySelector('.is-free').classList.add('is-pop');
        won.push({ r: t.free, dup: !!t.free.skin && p.freeOwned === true });
      }
      if (p && t.premium && t.premiumClaimed && !p.premiumClaimed) {
        row.querySelector('.is-premium').classList.add('is-pop');
        won.push({ r: t.premium, dup: !!t.premium.skin && p.premiumOwned === true });
      }
      if (p && !p.reached && t.reached) row.classList.add('is-up');
      if (rows[i]) rows[i].replaceWith(row);
    }
    el.track.classList.toggle('is-premium', data.premium);
    patchTheme();
    const ss = statusSigOf();
    if (ss !== statusSig) {
      statusSig = ss;
      el.status.innerHTML = statusHtml();
    }
    const fs = footSigOf();
    if (fs !== footSig) {
      footSig = fs;
      el.foot.innerHTML = footHtml();
    }
    const chip = chipHtml();
    if (el.chip && chip && el.chip.outerHTML !== chip) {
      el.chip.outerHTML = chip;
      el.chip = root.querySelector('.vr-sheet-chip');
    }
    if (!prev.premium && data.premium) snack('Premium-Spur freigeschaltet!', 'good', 'crown');
    else if (won.length) {
      const dup = duplicateCredits();
      const credits = won.reduce((s, w) => s + (w.r.credits || 0) + (w.dup ? dup : 0), 0);
      const skins = won.filter((w) => w.r.skin && !w.dup);
      const parts = [];
      if (credits) parts.push(`+${fmtInt(credits)} Credits`);
      if (skins.length === 1) parts.push(`Skin ${skinInfo(skins[0].r.skin)?.name || skins[0].r.skin}`);
      else if (skins.length > 1) parts.push(`${skins.length} Skins`);
      snack(parts.length ? `${parts.join(' · ')} abgeholt` : 'Abgeholt', 'good', skins.length ? 'palette' : 'credits');
    }
  }

  function buyPremium(btn) {
    if (buying || data.premium || typeof opts.onBuyPremium !== 'function') return;
    ctx.sfx('tap'); // the store dialog follows; main.js plays 'purchase' when it went through
    const res = opts.onBuyPremium();
    if (isThenable(res)) {
      buying = true;
      btn.classList.add('is-busy');
      const done = (v) => {
        buying = false;
        if (!shell.isOpen()) return;
        const b = root.querySelector('[data-act="premium"]');
        if (b) b.classList.remove('is-busy');
        statusSig = statusSigOf();
        if (isFailure(v) && b) nudge(b);
      };
      res.then(done, () => done(false));
    } else if (isFailure(res)) nudge(btn);
  }

  function close() {
    if (!shell.isOpen()) return;
    ctx.sfx('close');
    shell.closeWith(opts.onClose);
  }

  /** onClaim(tier?, track?) with its sound (one 'claim' per press, also for ALLE ABHOLEN). */
  function claim(tier, track) {
    if (typeof opts.onClaim !== 'function') return;
    ctx.sfx('claim');
    if (tier === undefined) opts.onClaim();
    else opts.onClaim(tier, track);
  }

  root.addEventListener('click', (e) => {
    if (!shell.armed()) return;
    const b = e.target.closest('button');
    if (!b || !root.contains(b)) return;
    const cell = b.getAttribute('data-claim');
    if (cell) {
      const [tier, track] = cell.split(':');
      claim(Number(tier), track);
      return;
    }
    const act = b.getAttribute('data-act');
    if (act === 'all') claim();
    else if (act === 'premium') buyPremium(b);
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
      if (!e.repeat && shell.armed() && data.claimable > 0) claim();
      return true;
    }
    return false;
  }

  return {
    show,
    update,
    hide: () => shell.hide(),
    back: () => (shell.isOpen() ? (close(), true) : false),
    isOpen: shell.isOpen,
    onKey,
  };
}
