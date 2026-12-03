// 2.0.1 screens (audit "Bildschirme": ui-screens, texts-i18n): the real screens of src/ui rendered
// into a small DOM (tests/fake-dom.mjs, Node has none) and the three stylesheets as data
// (tests/css-cascade.mjs) – what a rule declares and whether it wins, never a measured layout.
// - every selector of css/landscape.css hits an element of the real screens (a rule that matches
//   nothing was the bug class of the 2.0.0 landscape cards and of `.vr-ab-lock .vr-ico`);
// - the fixes win the cascade where they must: landscape HUD (eight tracks, the pause button on
//   screen, the boss-fight shade), menu foot (START never narrower than its word), portal and revive
//   (buttons side by side, the panel scrolls), results head (scrolls), sheet titles (24 px below
//   400 px, ellipsis), the SPEZIAL lock icon, the record ribbon (its word from t());
// - the menu's "+" skin chip opens the shop (was a ReferenceError), hub labels that clip get a
//   short form or a fitted font (six tiles once RANGLISTE is live);
// - the canvas label follows the language, the install texts speak both.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
// the language before the fake window exists: outside a browser it is German (VR_LANG=en: English),
// never the machine's own (core/i18n.js reads the device language once a window is there)
import { t } from '../src/core/i18n.js';
import EN from '../src/i18n/en.js';
import { allElements, createDocument, fakeEvent, installDom, matchesSelector } from './fake-dom.mjs';
import { condHolds, declared, loadCss, valueOf } from './css-cascade.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const dom = installDom({ computed: (el) => (el.ownerDocument && el.ownerDocument.computed ? el.ownerDocument.computed(el) : {}) });
const { createUI } = await import('../src/ui/ui.js');
const { CONFIG } = await import('../src/config.js');
const P = await import('../src/meta/profile.js');
const V = await import('../src/meta/views.js');
const BP = await import('../src/meta/battlepass.js');
const AC = await import('../src/meta/achievements.js');
const CO = await import('../src/meta/collection.js');

const CSS = loadCss();
const NOW = Date.UTC(2026, 11, 3, 12);
const PROFILE = P.defaultProfile();
const LAND = { w: 640, h: 360 }; // the smallest landscape phone
const noop = () => {};

/** A fresh page (html.vr-landscape for landscape) with the game's UI on #ui. */
function page(landscape = false) {
  const doc = createDocument();
  globalThis.document = doc;
  if (landscape) doc.documentElement.className = 'vr-landscape';
  const app = doc.createElement('div');
  app.id = 'app';
  doc.body.appendChild(app);
  const root = doc.createElement('div');
  root.id = 'ui';
  app.appendChild(root);
  const sounds = [];
  const ui = createUI(root, { config: CONFIG, onSfx: (name) => sounds.push(name) });
  return { doc, ui, root, sounds };
}

/** Every handler a screen may take (onX), recorded in `calls`; taps count at once (armMs 0); `extra` wins. */
function handlers(calls = [], extra = {}) {
  return new Proxy(extra, {
    get: (o, k) => (k in o ? o[k] : k === 'armMs' ? 0 : typeof k === 'string' && /^on[A-Z]/.test(k) ? (...a) => calls.push([k, ...a]) : undefined),
  });
}

const menuModel = (extra = {}) => ({ ...V.menuModel(PROFILE, NOW), ...extra });
const WITH_EXTRAS = { login: { claimable: true }, offer: { name: 'Starterpaket' } }; // gift + offer in the SHOP row
const NO_EXTRAS = { login: { claimable: false }, offer: null };

function hudWorld(extra = {}) {
  return {
    state: 'playing', time: 254.2, level: 17, xp: 23, xpToNext: 40, pendingLevelUps: 0, kills: 1238, credits: 15700, heat: 10,
    combo: { count: 30, timer: 1.6, best: 31 }, player: { x: 0, y: 0, r: 13, hp: 30, maxHp: 110, alive: true },
    weapons: [{ id: 'plasma', level: 2, evolved: false }], passives: {}, rerolls: 2, retention: 0.3, nextPortalAt: 300,
    portal: { x: 0, y: -120, r: 30, life: 14.2, maxLife: 20, final: false, charge: 0, index: 2, id: 2 },
    bossBar: { name: 'OVERSEER', title: 'Zonen-Boss', kind: 2, hp: 17200, maxHp: 26000, phase: 1, color: '#ff3df2', accent: '#3ef6ff' },
    abilities: { nova: { cd: 2, max: 10, level: 1 }, dash: { cd: 0, max: 8, level: 1 }, storm: { cd: 5, max: 20, level: 1 } },
    ...extra,
  };
}

const PORTAL = {
  credits: 340, keepExtract: 340, keepDeath: 102, retentionPct: 30, heat: 2, heatAfterExtract: 3, heatAfterDeath: 1, time: 120, final: false, index: 2,
  daily: false, heatStep: V.heatStep(2, 3), nextThreat: { kind: 'mini', name: 'JÄGER', inSeconds: 60 },
};
const SUMMARY = {
  outcome: 'dead', time: 272.4, kills: 1342, level: 17, credits: 486, creditsKept: 145, retention: 0.3, heat: 2, bestCombo: 48, damageDealt: 184532,
  zoneIndex: 0, characterId: 'vex', seed: 'test', daily: false, weapons: [{ id: 'plasma', level: 5, evolved: true }, { id: 'drones', level: 4, evolved: false }],
  passives: { overclock: 3, lens: 2 }, evolutions: ['plasmaStorm'], enemyKills: { glitch: 980 }, miniBossKills: 0, bossKilled: false,
};
const REWARD = {
  credits: 145, balance: 1385, heatBefore: 2, heatAfter: 1, zoneUnlocked: 1, firstExtraction: false, firstBossKill: true, duplicate: false,
  records: [{ key: 'kills', value: 1342, prev: 1200 }, { key: 'credits', value: 486, prev: 300 }],
};
const NOTES = [{ text: 'Noch 1.240 Credits bis Waffenkalibrierung', kind: 'warn' }, { text: 'Zonen-Boss besiegt!', kind: 'good' }];
const CARDS = [
  { kind: 'weapon', id: 'chain', level: 1, maxLevel: 5, name: 'Blitzkette', desc: 'Blitz springt über.', icon: 'chain', color: '#9ad8ff', rarity: 'rare' },
  { kind: 'upgrade', id: 'plasma', level: 3, maxLevel: 5, name: 'Plasma-Bolzen', desc: '+1 Bolzen.', icon: 'plasma', color: '#3ef6ff', rarity: 'common' },
  { kind: 'passive', id: 'overclock', level: 1, maxLevel: 5, name: 'Übertakter', desc: 'Abklingzeit -7 %.', icon: 'overclock', color: '#ff9f1c', rarity: 'common' },
];
const SETTINGS = { music: true, sfx: true, vibration: false, control: 'fixed', showFps: false, orientation: 'landscape' };

/** Every screen (and the states the landscape sheet styles) once, each on its own page. */
function renderAll(landscape) {
  const pages = [];
  const add = (fn) => {
    const p = page(landscape);
    fn(p.ui, p);
    pages.push(p);
  };
  add((ui, p) => {
    ui.hud.show();
    ui.hud.update(hudWorld());
    ui.hud.setDailyScore(12345);
    p.root.classList.add('vr-stick-right'); // "Joystick rechts, Spezial links"
  });
  add((ui) => {
    ui.hud.show();
    ui.hud.update(hudWorld({ portal: null, bossBar: null, heat: 0 }));
  });
  add((ui) => ui.showMenu(menuModel(WITH_EXTRAS), handlers()));
  add((ui) => ui.showMenu(menuModel({ mining: null }), handlers()));
  add((ui) => ui.showLevelUp(CARDS, { onPick: noop, rerolls: 2, onReroll: noop, world: { weapons: [{ id: 'plasma', level: 3 }], passives: {} } }));
  add((ui) => ui.showResults(SUMMARY, { onRestart: noop, onMenu: noop, notes: NOTES, reward: REWARD }));
  add((ui) => ui.showPause(SETTINGS, { onResume: noop, onRestart: noop, onQuit: noop, onSetting: noop, retention: 0.45 }));
  add((ui) => ui.showSettings(SETTINGS, { onSetting: noop, onClose: noop, profileName: 'Max', onName: noop, onRestore: noop, orientation: true }));
  for (const tab of ['upgrades', 'characters', 'weapons', 'spezial', 'skins', 'premium']) {
    add((ui) => ui.showShop(V.shopModel(PROFILE, undefined, NOW), handlers([], { tab })));
  }
  add((ui) => ui.showShop({ ...V.shopModel(PROFILE, undefined, NOW), weapons: [] }, handlers([], { tab: 'weapons' })));
  add((ui) => ui.showDaily(V.dailyModel(PROFILE, NOW), handlers()));
  add((ui) => ui.showMissions(V.missionsModel(PROFILE, NOW), handlers()));
  add((ui) => ui.showLogin(V.loginModel(PROFILE, NOW), handlers()));
  add((ui) => ui.showCollection(CO.collectionView(PROFILE), handlers()));
  add((ui) => ui.showAchievements(AC.achievementsView(PROFILE), handlers()));
  add((ui) => ui.showAchievements([], handlers()));
  add((ui) => ui.showPass(BP.passView(PROFILE, NOW), handlers()));
  add((ui) => ui.showRanking({ view: 'list', entries: [{ rank: 1, name: 'ALPHA', score: 1234 }, { rank: 2, name: 'BETA', score: 999 }], me: { name: 'ME', rank: 7, best: 10 } }, handlers()));
  add((ui) => ui.showRanking({ view: 'register', suggestion: 'MAX' }, handlers()));
  add((ui) => ui.showOffer({ id: 'starter', name: 'Starterpaket', price: '1,99 €', items: [{ icon: 'credits', text: '10.000 Credits' }] }, handlers()));
  add((ui) => ui.showPortal(PORTAL, { onExtract: noop, onContinue: noop }));
  add((ui) => ui.showRevive({ seconds: 5, noAds: false, hpPct: 0.5 }, { onAccept: noop, onDecline: noop }));
  dom.advance(0);
  return pages;
}

/** Tracks of a grid-template-columns value (spaces outside parentheses). */
const tracks = (v) => String(v).trim().split(/\s+(?![^(]*\))/);
/** grid-template-areas → rows of names. */
const areaRows = (v) => [...String(v).matchAll(/'([^']*)'|"([^"]*)"/g)].map((m) => (m[1] ?? m[2]).trim().split(/\s+/));

/** Template and areas consistent, and every child of the grid (through display: contents) names an area of it. */
function checkGrid(el, env, label) {
  const cols = tracks(valueOf(CSS, el, 'grid-template-columns', env));
  const rows = areaRows(valueOf(CSS, el, 'grid-template-areas', env));
  assert.ok(rows.length > 0, `${label}: grid-template-areas`);
  for (const r of rows) assert.equal(r.length, cols.length, `${label}: ${r.join(' ')} has ${r.length} columns, the template ${cols.length}`);
  const names = new Set(rows.flat());
  const items = [];
  const collect = (parent) => {
    for (const c of parent.children) {
      const display = valueOf(CSS, c, 'display', env);
      if (display === 'contents') collect(c);
      else if (display === 'none') continue;
      else if (!/^(absolute|fixed)$/.test(valueOf(CSS, c, 'position', env) || '')) items.push(c);
    }
  };
  collect(el);
  for (const c of items) {
    const area = valueOf(CSS, c, 'grid-area', env);
    assert.ok(area && names.has(area), `${label}: <${c.localName} class="${c.className}"> sits in area ${area}`);
  }
  return { cols, rows };
}

// --- the selectors ------------------------------------------------------------------------------

test('css/landscape.css: every selector matches an element of the real screens (no rule aims at nothing)', () => {
  const els = renderAll(true).flatMap((p) => allElements(p.doc.documentElement));
  assert.ok(els.length > 5000, `${els.length} elements rendered`);
  const dead = [];
  for (const rule of CSS.filter((r) => r.file === 'css/landscape.css')) {
    for (const s of rule.selectors) if (!els.some((el) => matchesSelector(el, s, { dynamic: true }))) dead.push(s);
  }
  assert.deepEqual(dead, []);
});

test('css: no stylesheet writes display text – generated content is empty or attr() (2.0.1: "REKORD" skipped t())', () => {
  for (const rule of CSS) {
    for (const d of rule.decls) {
      if (d.prop !== 'content') continue;
      const words = d.value.replace(/attr\([^)]*\)/g, '').match(/["'][^"']*[A-Za-zÄÖÜäöüß][^"']*["']/);
      assert.equal(words, null, `${rule.file}: ${rule.selector} { content: ${d.value} }`);
    }
  }
});

test('css: no rule styles .vr-ico – icons.js draws svg.vr-icon (2.0.1: the SPEZIAL lock was 12 instead of 18 px)', () => {
  for (const rule of CSS) assert.ok(!rule.selectors.some((s) => /\.vr-ico(?![-\w])/.test(s)), `${rule.file}: ${rule.selector}`);
  const { doc, ui } = page();
  ui.showShop(V.shopModel(PROFILE, undefined, NOW), handlers([], { tab: 'spezial' }));
  const lock = doc.querySelector('.vr-ab-lock svg');
  assert.ok(lock, 'a locked special attack shows its lock (new profile)');
  assert.equal(valueOf(CSS, lock, 'width', { w: 360, h: 780 }), '18px');
  assert.equal(valueOf(CSS, lock, 'height', { w: 360, h: 780 }), '18px');
});

// --- landscape HUD (ui-screens #2, #10) --------------------------------------------------------------

test('landscape HUD: eight tracks with the pause button last, no fixed minimum, labels off below 760 px (2.0.1: pause pushed off at 640 px)', () => {
  const { doc, ui } = page(true);
  ui.hud.show();
  ui.hud.update(hudWorld());
  ui.hud.setDailyScore(12345);
  const hud = doc.querySelector('.vr-hud');
  for (const env of [LAND, { w: 740, h: 360 }, { w: 932, h: 430 }]) {
    const { cols, rows } = checkGrid(hud, env, `HUD ${env.w}×${env.h}`);
    assert.equal(cols.length, 8, 'eight tracks (2.0.0: ten with two empty spacers)');
    assert.equal(rows[0][cols.length - 1], 'pause');
    assert.equal(rows[1][cols.length - 1], 'pause', 'the pause button spans both rows in the last track');
    assert.ok(!cols.some((c) => /minmax\(\s*[1-9]\d*(\.\d+)?px/.test(c)), `no track with a fixed minimum: ${cols.join(' ')}`);
    assert.equal(cols.filter((c) => /fr\)?$/.test(c)).length, 1, 'one flexible track (the timer)');
  }
  const labels = [doc.querySelector('.vr-heat small'), doc.querySelector('.vr-pchip small')];
  for (const w of [640, 700, 759]) for (const l of labels) assert.equal(valueOf(CSS, l, 'display', { w, h: 360 }), 'none', `${w} px: icon + value only`);
  for (const w of [760, 844, 932]) for (const l of labels) assert.notEqual(valueOf(CSS, l, 'display', { w, h: 390 }), 'none', `${w} px: labelled`);
  // portrait keeps its own layout
  const p = page(false);
  p.ui.hud.show();
  p.ui.hud.update(hudWorld());
  assert.equal(valueOf(CSS, p.doc.querySelector('.vr-hud'), 'display', { w: 360, h: 780 }), undefined);
  assert.equal(valueOf(CSS, p.doc.querySelector('.vr-heat small'), 'display', { w: 412, h: 915 }), undefined);
});

test('landscape HUD: the boss-fight shade is the landscape one, not the 162 px of portrait (45 % of a 360 px screen)', () => {
  const px = (v) => Number(/\+\s*([\d.]+)px/.exec(v)[1]);
  const land = page(true);
  land.ui.hud.show();
  land.ui.hud.update(hudWorld());
  assert.ok(land.doc.querySelector('.vr-hud').classList.contains('has-boss'));
  const shade = land.doc.querySelector('.vr-hud-shade');
  const boss = declared(CSS, shade, 'height', LAND);
  assert.match(boss.selector, /^html\.vr-landscape /);
  const port = page(false);
  port.ui.hud.show();
  port.ui.hud.update(hudWorld());
  const portrait = px(valueOf(CSS, port.doc.querySelector('.vr-hud-shade'), 'height', { w: 360, h: 780 }));
  land.ui.hud.update(hudWorld({ bossBar: null }));
  const calm = px(valueOf(CSS, shade, 'height', LAND));
  assert.ok(px(boss.value) > calm && px(boss.value) < 0.35 * LAND.h, `boss ${px(boss.value)} px, calm ${calm} px`);
  assert.ok(px(boss.value) < portrait, `landscape ${px(boss.value)} px < portrait ${portrait} px`);
});

// --- landscape menu (ui-screens #11, #5) ------------------------------------------------------------------

test('landscape menu: START is never narrower than its word; with gift / offer SHOP goes icon-only, below 720 px START drops ▶', () => {
  const { doc, ui } = page(true);
  ui.showMenu(menuModel(WITH_EXTRAS), handlers());
  assert.ok(doc.querySelector('.vr-btn-gift') && doc.querySelector('.vr-btn-offer'), 'gift and offer are in the row');
  const foot = doc.querySelector('.vr-menu-foot');
  for (const env of [LAND, { w: 740, h: 360 }, { w: 932, h: 430 }]) {
    const { cols, rows } = checkGrid(foot, env, `menu foot ${env.w}`);
    const start = rows[rows.length - 1].indexOf('start');
    assert.match(cols[start], /^minmax\(\s*min-content\s*,/, `START's track keeps its content: ${cols[start]}`);
    assert.equal(valueOf(CSS, doc.querySelector('.vr-btn-shop > span'), 'display', env), 'none', 'SHOP: icon (aria-label "Shop")');
    assert.equal(valueOf(CSS, doc.querySelector('.vr-menu-foot > .vr-menu-row'), 'flex-wrap', env), 'wrap', 'the last resort: a second line, never under START');
  }
  assert.match(doc.querySelector('.vr-btn-shop').getAttribute('aria-label'), /^Shop\b/, 'the icon keeps its name');
  assert.equal(valueOf(CSS, doc.querySelector('.vr-start-ico'), 'display', LAND), 'none');
  assert.notEqual(valueOf(CSS, doc.querySelector('.vr-start-ico'), 'display', { w: 720, h: 360 }), 'none');
  // without gift and offer: SHOP keeps its word from 720 px on, START its ▶ everywhere
  const plain = page(true);
  plain.ui.showMenu(menuModel(NO_EXTRAS), handlers());
  assert.ok(plain.doc.querySelector('.vr-menu-extra').hidden);
  assert.equal(valueOf(CSS, plain.doc.querySelector('.vr-btn-shop > span'), 'display', LAND), 'none');
  assert.notEqual(valueOf(CSS, plain.doc.querySelector('.vr-btn-shop > span'), 'display', { w: 720, h: 360 }), 'none');
  assert.notEqual(valueOf(CSS, plain.doc.querySelector('.vr-start-ico'), 'display', LAND), 'none');
  checkGrid(plain.doc.querySelector('.vr-menu-in'), LAND, 'menu');
});

test('menu: the skin bar\'s "+" opens the shop (2.0.1: a ReferenceError on every tap – opener was used before its declaration)', async () => {
  const { doc, ui, sounds } = page(true);
  const calls = [];
  ui.showMenu(menuModel(), handlers(calls));
  const plus = doc.querySelector('.vr-skinbar [data-act="skinshop"]');
  assert.ok(plus, 'the "+" chip ends the skin bar');
  plus.dispatchEvent(fakeEvent('click', { detail: 1 }));
  await Promise.resolve(); // the sound is queued for the interaction
  assert.deepEqual(calls, [['onSkinShop']]);
  assert.deepEqual(sounds, ['open']);
  // the other openers of the same handler still work
  doc.querySelector('[data-act="settings"]').dispatchEvent(fakeEvent('click', { detail: 1 }));
  assert.deepEqual(calls.map((c) => c[0]), ['onSkinShop', 'onSettings']);
});

// Hub label widths for the fake layout: ≈ Roboto Condensed Bold capitals (em per letter), the label's
// font (inline style, else the css 11 px) and its letter-spacing (.is-fit 0, .is-long −0.02em, else 0.04em).
const EM = { I: 0.26, M: 0.75, W: 0.78, ' ': 0.25 };
function labelWidth(l) {
  const text = l.classList.contains('is-short') ? l.getAttribute('data-short') : l.textContent;
  const px = parseFloat(l.style.fontSize) || 11;
  const ls = l.classList.contains('is-long') ? -0.02 : l.classList.contains('is-fit') ? 0 : 0.04;
  let w = 0;
  for (const ch of text) w += ((EM[ch] ?? 0.56) + ls) * px;
  return w;
}

function hubPage(tile) {
  const p = page(false);
  p.doc.layout = (el, prop) => {
    if (!el.classList.contains('vr-hub-label')) return 0;
    const w = labelWidth(el);
    return prop === 'scrollWidth' ? w : prop === 'clientWidth' ? Math.min(w, p.tile) : 0;
  };
  p.doc.computed = (el) => (el.classList.contains('vr-hub-label') ? { fontSize: el.style.fontSize || '11px' } : {});
  p.tile = tile;
  p.ui.showMenu(menuModel(), handlers());
  dom.flushFrames();
  const label = (id) => p.doc.querySelector(`[data-hub="${id}"] .vr-hub-label`);
  return Object.assign(p, { label }); // the same object: the layout reads p.tile
}

test('menu: six hub tiles on a 360 px phone – a clipping label gets its short form, else a fitted font, never a cut letter', () => {
  // (332 px − 5 gaps) / 6 tiles − padding and border ≈ 46 px of label
  const p = hubPage(46);
  assert.equal(p.doc.querySelectorAll('.vr-hub-tile').length, 6, 'RANGLISTE is live: six tiles');
  const clipped = p.doc.querySelectorAll('.vr-hub-label').filter((l) => labelWidth(l) > Math.min(labelWidth(l), p.tile) + 0.5);
  assert.deepEqual(clipped.map((l) => l.textContent), [], 'every label fits its tile');
  assert.ok(p.label('collection').classList.contains('is-short'), 'SAMMELBUCH → BUCH');
  assert.ok(p.label('ranking').classList.contains('is-short'), 'RANGLISTE → TOP');
  const m = p.label('missions');
  assert.ok(m.classList.contains('is-fit') && !m.classList.contains('is-short'), 'MISSIONEN has no short form: fitted');
  const px = parseFloat(m.style.fontSize);
  assert.ok(px >= 9 && px < 11, `MISSIONEN at ${px} px`);
  for (const id of ['daily', 'pass']) {
    const l = p.label(id);
    assert.ok(!l.classList.contains('is-fit') && !l.classList.contains('is-short') && !l.style.fontSize, `${id} untouched`);
  }
  // a wider tile (rotated, another phone): the next fit starts from the css again
  p.tile = 80;
  for (const fn of window.listeners.get('resize') || []) fn();
  dom.flushFrames();
  for (const l of p.doc.querySelectorAll('.vr-hub-label')) assert.ok(!l.classList.contains('is-fit') && !l.classList.contains('is-short') && !l.style.fontSize, l.textContent);
  // far too narrow: 9 px is the floor, the css ellipsis does the rest
  const tiny = hubPage(30);
  assert.equal(tiny.label('missions').style.fontSize, '9px');
  assert.equal(valueOf(CSS, tiny.label('missions'), 'text-overflow', { w: 320, h: 568 }), 'ellipsis');
  assert.equal(valueOf(CSS, tiny.label('missions'), 'letter-spacing', { w: 360, h: 780 }), '0', '.is-fit drops the letter-spacing');
});

// --- portal, revive, results (ui-screens #1, #4, #7) ---------------------------------------------

test('landscape portal: EXTRAHIEREN and WEITERKÄMPFEN side by side, and the panel scrolls (2.0.1: both cut off, the run hung)', () => {
  const { doc, ui } = page(true);
  ui.showPortal(PORTAL, { onExtract: noop, onContinue: noop });
  assert.ok(doc.querySelector('.vr-heat-note') && doc.querySelector('.vr-threat'), 'heat note and threat line shown');
  const inner = doc.querySelector('.vr-portal-in');
  for (const env of [LAND, { w: 844, h: 390 }, { w: 932, h: 430 }]) {
    checkGrid(inner, env, `portal ${env.w}`);
    assert.equal(valueOf(CSS, inner, 'overflow-y', env), 'auto');
    assert.equal(valueOf(CSS, inner, 'align-content', env), 'safe center', 'a too tall panel starts at the top, nothing above the scroll origin');
    const foot = doc.querySelector('.vr-portal-foot');
    assert.equal(valueOf(CSS, foot, 'flex-direction', env), 'row');
    for (const b of foot.querySelectorAll('.vr-btn')) {
      assert.equal(valueOf(CSS, b, 'flex', env), '1 1 0');
      assert.equal(valueOf(CSS, b, 'max-width', env), 'none');
    }
    assert.equal(valueOf(CSS, doc.querySelector('.vr-portal-sub'), 'display', env), 'none');
  }
  // portrait is untouched
  const p = page(false);
  p.ui.showPortal(PORTAL, { onExtract: noop, onContinue: noop });
  assert.equal(valueOf(CSS, p.doc.querySelector('.vr-portal-foot'), 'flex-direction', { w: 360, h: 780 }), 'column');
});

test('landscape revive: the fine print takes its own line under the two buttons, labels end in "…" before they overlap', () => {
  const { doc, ui } = page(true);
  ui.showRevive({ seconds: 5, noAds: false, hpPct: 0.5 }, { onAccept: noop, onDecline: noop });
  const foot = doc.querySelector('.vr-rv-foot');
  const fine = foot.querySelector('.vr-rv-fine');
  assert.ok(fine, 'the fine print sits in the footer (revive.js)');
  assert.equal(valueOf(CSS, foot, 'flex-direction', LAND), 'row');
  assert.equal(valueOf(CSS, foot, 'flex-wrap', LAND), 'wrap');
  assert.equal(valueOf(CSS, fine, 'flex', LAND), '1 0 100%');
  for (const b of foot.querySelectorAll('.vr-btn')) {
    const label = b.querySelector('span');
    assert.ok(label.textContent.length > 0);
    assert.equal(valueOf(CSS, label, 'min-width', LAND), '0');
    assert.equal(valueOf(CSS, label, 'text-overflow', LAND), 'ellipsis');
  }
  assert.equal(valueOf(CSS, doc.querySelector('.vr-rv-in'), 'overflow-y', LAND), 'auto');
});

test('landscape results: the head scrolls on its own – title and notes never spill over the top or under NOCHMAL', () => {
  const { doc, ui } = page(true);
  ui.showResults(SUMMARY, { onRestart: noop, onMenu: noop, notes: NOTES, reward: REWARD });
  const res = doc.querySelector('.vr-res');
  checkGrid(res, LAND, 'results');
  const head = doc.querySelector('.vr-res-head');
  assert.equal(valueOf(CSS, head, 'overflow-y', LAND), 'auto');
  assert.equal(valueOf(CSS, head, 'min-height', LAND), '0');
  assert.notEqual(valueOf(CSS, head, 'align-self', LAND), 'center', 'centred it overflowed both ways');
  for (const pseudo of ['before', 'after']) assert.equal(valueOf(CSS, head, 'flex', { ...LAND, pseudo }), '1 1 0', `::${pseudo} shares the free space (centred while it fits)`);
  const p = page(false);
  p.ui.showResults(SUMMARY, { onRestart: noop, onMenu: noop, notes: NOTES, reward: REWARD });
  assert.equal(valueOf(CSS, p.doc.querySelector('.vr-res-head'), 'overflow-y', { w: 360, h: 780 }), undefined, 'portrait: the body scrolls, as before');
});

// --- results ribbon (texts-i18n #4), sheet titles (ui-screens #6) ----------------------------------

test('results: the record ribbon says t("REKORD") – German REKORD, English RECORD', () => {
  const { doc, ui } = page(false);
  ui.showResults(SUMMARY, { onRestart: noop, onMenu: noop, reward: REWARD });
  const tiles = doc.querySelectorAll('.vr-stat.is-record, .vr-credits.is-record');
  assert.equal(tiles.length, 2, 'kills and credits beat their records');
  for (const el of tiles) {
    assert.equal(el.getAttribute('data-rec'), t('REKORD'));
    assert.equal(valueOf(CSS, el, 'content', { w: 360, h: 780, pseudo: 'after' }), 'attr(data-rec)');
  }
  assert.equal(EN.REKORD, 'RECORD');
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', `
    import { LANG } from './src/core/i18n.js'; // before the fake window: VR_LANG decides
    import { installDom } from './tests/fake-dom.mjs';
    if (LANG !== 'en') throw new Error('not English');
    installDom();
    const { createUI } = await import('./src/ui/ui.js');
    const { CONFIG } = await import('./src/config.js');
    const root = document.createElement('div');
    document.body.appendChild(root);
    const ui = createUI(root, { config: CONFIG });
    ui.showResults(${JSON.stringify(SUMMARY)}, { onRestart() {}, reward: ${JSON.stringify(REWARD)} });
    console.log(JSON.stringify(document.querySelectorAll('[data-rec]').map((e) => e.getAttribute('data-rec'))));
  `], { cwd: ROOT, env: { ...process.env, VR_LANG: 'en' }, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout), ['RECORD', 'RECORD']);
});

test('sheet titles: 24 px below 400 px width, and the title ends in "…" instead of running under its chip', () => {
  const { doc, ui } = page(false);
  ui.showPass(BP.passView(PROFILE, NOW), handlers());
  const title = doc.querySelector('.vr-sheet-title');
  const text = doc.querySelector('.vr-sheet-title > span');
  assert.ok(text && text.textContent.length > 0, 'the title text is the span in the h2 (shell.js sheetHtml)');
  for (const env of [{ w: 360, h: 780 }, { w: 393, h: 851 }, { w: 360, h: 640 }]) assert.equal(valueOf(CSS, title, 'font-size', env), '24px', `${env.w}×${env.h}`);
  assert.equal(valueOf(CSS, title, 'font-size', { w: 412, h: 915 }), '28px', 'wide phones keep 28 px');
  for (const [prop, v] of [['min-width', '0'], ['overflow', 'hidden'], ['text-overflow', 'ellipsis']]) {
    assert.equal(valueOf(CSS, text, prop, { w: 412, h: 915 }), v, prop);
  }
});

// --- texts-i18n #14 -----------------------------------------------------------------------------------

test('the canvas label follows the language (main.js, t("Spielfeld")); index.html and the manifest speak German · English', () => {
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  assert.match(main, /canvas\.setAttribute\('aria-label', t\('Spielfeld'\)\)/);
  assert.equal(typeof EN.Spielfeld, 'string');
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const manifest = JSON.parse(readFileSync(new URL('../manifest.webmanifest', import.meta.url), 'utf8'));
  const both = (text, what) => {
    const parts = String(text).split(' · ');
    assert.equal(parts.length, 2, `${what}: "German · English"`);
    assert.match(parts[0], /[äöüÄÖÜß]|\b(und|im|mit|der|das|die)\b/, `${what}: German first (manifest lang "de")`);
    assert.doesNotMatch(parts[1], /[äöüÄÖÜß]|\b(und|im|mit|der|das|die)\b/, `${what}: then English`);
  };
  both(/<meta name="description" content="([^"]*)"/.exec(html)[1], 'meta description');
  both(manifest.description, 'manifest description');
  for (const s of manifest.screenshots) both(s.label, s.src);
  assert.equal(manifest.lang, 'de');
});

test('fake DOM and cascade helpers: selectors, :has(), container queries and specificity as the browser has them', () => {
  const doc = createDocument();
  doc.body.innerHTML = '<div class="a"><span class="b" hidden></span><p class="c"><i data-x="1"></i></p></div><svg class="vr-icon i-x"><path d="M0 0"/></svg>';
  const div = doc.querySelector('.a');
  assert.ok(matchesSelector(div, '.a:has(> .b[hidden])'));
  assert.ok(!matchesSelector(div, '.a:has(> .b:not([hidden]))'));
  assert.ok(matchesSelector(doc.querySelector('i'), 'div > p.c i[data-x="1"]'));
  assert.ok(matchesSelector(doc.querySelector('p'), '.b + p'));
  assert.equal(doc.querySelectorAll('svg.vr-icon').length, 1);
  assert.equal(doc.querySelector('svg').children.length, 1, 'self-closing SVG children');
  assert.ok(condHolds({ kind: 'container', text: 'vrui (max-width: 759px)' }, { w: 640, h: 360 }));
  assert.ok(!condHolds({ kind: 'container', text: 'vrui (max-width: 759px)' }, { w: 760, h: 360 }));
  assert.ok(condHolds({ kind: 'container', text: 'vrui (max-height: 600px)' }, { w: 640, h: 360 }));
  assert.ok(!condHolds({ kind: 'media', text: '(hover: hover) and (pointer: fine)' }, { w: 640, h: 360 }));
});
