// 2.0.1 screens (audit "Bildschirme": ui-screens, texts-i18n): the real screens of src/ui rendered
// into a small DOM (tests/fake-dom.mjs, Node has none) and the three stylesheets as data
// (tests/css-cascade.mjs) – what a rule declares and whether it wins, never a measured layout.
// - every selector of css/landscape.css hits an element of the real screens (a rule that matches
//   nothing was the bug class of the 2.0.0 landscape cards and of `.vr-ab-lock .vr-ico`);
// - the fixes win the cascade where they must: landscape HUD (eight tracks, the pause button on
//   screen, the boss-fight shade), menu foot (START never narrower than its word, a locked START keeps
//   its lock, the short-screen gaps), portal and revive (buttons side by side, the panel scrolls),
//   results head (scrolls), sheet titles (24 px below 400 px, ellipsis), the SPEZIAL lock icon, the
//   record ribbon (its word from t());
// - laid out (css-cascade.mjs gridColumns / boxWidth: Android's Roboto as an upper bound, CSS grid's
//   track sizing): the landscape HUD row at 640 × 360 … 932 × 430 in German and English – the pause
//   button on screen, the timer never under a chip (review 2.0.1) – and the menu foot's SHOP row
//   beside START;
// - the menu's "+" skin chip opens the shop (was a ReferenceError), hub labels that clip get a
//   short form or a fitted font (six tiles once RANGLISTE is live) that stays inside its tile with
//   whole-pixel measurements, "…" only at the 9 px floor;
// - the canvas label follows the language, the install texts speak both;
// - 2.2 relics: the RELIKT field in its own slot after .vr-zones (landscape: the left half under the runner card,
//   34 / 28 px), the picker in two columns in landscape, the results mark whose kicker line shows on short screens
//   (behaviour: relics-ui.test.mjs);
// - 2.2 C weekly challenge: the DAILY window's tabs sit in the sheet's sub line, outside the scrolling body – SPIELEN
//   in the footer is seen without scrolling at 640 / 740 / 800 × 360 on both tabs; WOCHE in two columns in landscape
//   (behaviour: weekly-ui.test.mjs);
// - 2.2 A DER ABGRUND: the fifth tile in the menu – before the first descent and at depth 14, chosen (behaviour, fits
//   and colours: abyss-ui.test.mjs);
// - 2.3 D: the pact dialog after a warden, so its landscape rules aim at something (behaviour, fits and motion:
//   pact-ui.test.mjs).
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
import { boxWidth, condHolds, declared, loadCss, parseTrack, sizeTracks, textWidth, toPx, valueOf } from './css-cascade.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const dom = installDom({ computed: (el) => (el.ownerDocument && el.ownerDocument.computed ? el.ownerDocument.computed(el) : {}) });
const { createUI } = await import('../src/ui/ui.js');
const { fitHubLabels } = await import('../src/ui/screens/menu.js');
const { CONFIG } = await import('../src/config.js');
const P = await import('../src/meta/profile.js');
const V = await import('../src/meta/views.js');
const BP = await import('../src/meta/battlepass.js');
const AC = await import('../src/meta/achievements.js');
const CO = await import('../src/meta/collection.js');
const ABY = await import('../src/meta/abyss.js');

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
// 2.2 relics: OVERSEER beaten (Glasherz) and a first evolution (Eine Waffe) unlocked, Glasherz worn – the menu's
// RELIKT field and the picker; the results of a Glasherz run that unlocked Eine Waffe (the mark, a "Neues Relikt" row)
const RELIC_PROFILE = P.defaultProfile();
RELIC_PROFILE.achievements = { ...RELIC_PROFILE.achievements, boss1: NOW - 500, evolve1: NOW - 400 };
RELIC_PROFILE.relics = { selected: 'glass', wins: {} };
const RELIC_SUMMARY = { ...SUMMARY, relic: 'glass' };
// 2.2 C weekly challenge: the plan's first week (2026-12-07) – the DAILY window with its WOCHE tab, a weekly result
const WEEK_NOW = Date.UTC(2026, 11, 8, 12);
const weeklyDaily = (tab) => ({ model: { ...V.dailyModel(PROFILE, WEEK_NOW), weekly: V.weeklyModel(PROFILE, WEEK_NOW) }, tab });
const WEEK_SUMMARY = { ...SUMMARY, heat: 0, seed: 'weekly-2026-12-07', weekly: '2026-12-07', mutators: ['single'] };
const WEEK_RESULT = { week: '2026-12-07', score: 4200, best: 4200, isBest: true, rank: 1, tierBefore: 1, tier: 2, paid: [{ tier: 2, credits: 150, passXp: 150 }], reward: { credits: 150, passXp: 150 } };
// 2.2 A DER ABGRUND: every zone boss beaten (TEMPEST too: the abyss is open) – the tile before the first descent, and
// at depth 14 in 31:20 (silver frame, the title Tiefgänger, the next title at 15), chosen
const abyssProfile = (abyss, chosen = false) => {
  const p = P.defaultProfile();
  p.zonesUnlocked = CONFIG.zones.length;
  p.zoneBest = CONFIG.zones.map((z, i) => ({ time: 300 + i, credits: 200 + i, cleared: true, extractions: 2, extractHeat: 3 }));
  p.selected.zone = 3;
  p.selected.abyss = chosen;
  p.abyss = abyss;
  return p;
};
const ABYSS_NEW = abyssProfile({ best: 0, time: 0, runs: 0, exits: 0 });
const ABYSS_DEEP = abyssProfile({ best: 14, time: 1880, runs: 5, exits: 2 }, true);
// 2.3 D: the pact dialog as main.js pactModel builds it – a pact with a good side and one without (Zeitdruck), the wage
// so far and a pact taken before
const pactCard = (id) => {
  const p = CONFIG.abyss.pacts[id];
  return { id, name: p.name, bad: p.bad, good: p.good, wage: t('+{0} % Lohn', Math.round(CONFIG.abyss.wage.pact * 100)), icon: p.icon, color: p.color };
};
const PACT = {
  kicker: t('PAKT DES ABGRUNDS'),
  title: t('Ein Pakt für die Tiefe?'),
  note: t('Er gilt bis zum Ende des Runs. Jeder Pakt hebt deinen Lohn.'),
  cards: ['stormfront', 'rush'].map(pactCard),
  noneText: t('Kein Pakt'),
  wageText: V.abyssWageText(270, 1),
  taken: ABY.pactMarks(['glass']),
};
const relicResults = (ui) =>
  ui.showResults(RELIC_SUMMARY, { onRestart: noop, onMenu: noop, notes: NOTES, reward: { ...REWARD, relicsUnlocked: [V.relicMarkModel({ relic: 'solo' })] }, relic: V.relicMarkModel(RELIC_SUMMARY) });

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
  add((ui) => ui.showMenu(V.menuModel(RELIC_PROFILE, NOW), handlers())); // 2.2: the RELIKT field, a relic worn
  add((ui) => ui.showMenu(V.menuModel(ABYSS_NEW, NOW), handlers())); // 2.2 A: the DER ABGRUND tile before the first descent
  add((ui) => ui.showMenu(V.menuModel(ABYSS_DEEP, NOW), handlers())); // 2.2 A: depth 14 – frame, title, next title; chosen
  add((ui) => ui.showLevelUp(CARDS, { onPick: noop, rerolls: 2, onReroll: noop, world: { weapons: [{ id: 'plasma', level: 3 }], passives: {} } }));
  add((ui) => ui.showResults(SUMMARY, { onRestart: noop, onMenu: noop, notes: NOTES, reward: REWARD }));
  add(relicResults); // 2.2: the relic mark in the kicker, a "Neues Relikt" row
  add((ui) => ui.showPause(SETTINGS, { onResume: noop, onRestart: noop, onQuit: noop, onSetting: noop, retention: 0.45 }));
  add((ui) => ui.showSettings(SETTINGS, { onSetting: noop, onClose: noop, profileName: 'Max', onName: noop, onRestore: noop, orientation: true }));
  for (const tab of ['upgrades', 'characters', 'weapons', 'spezial', 'skins', 'premium']) {
    add((ui) => ui.showShop(V.shopModel(PROFILE, undefined, NOW), handlers([], { tab })));
  }
  add((ui) => ui.showShop({ ...V.shopModel(PROFILE, undefined, NOW), weapons: [] }, handlers([], { tab: 'weapons' })));
  add((ui) => ui.showDaily(V.dailyModel(PROFILE, NOW), handlers()));
  for (const tab of ['daily', 'weekly']) add((ui) => ui.showDaily(weeklyDaily(tab).model, handlers([], { tab }))); // 2.2 C: the tabs
  add((ui) => ui.showResults(WEEK_SUMMARY, { onRestart: noop, onMenu: noop, notes: NOTES, reward: REWARD, weekly: V.weeklyResultModel(WEEK_RESULT) })); // 2.2 C
  add((ui) => ui.showMissions(V.missionsModel(PROFILE, NOW), handlers()));
  add((ui) => ui.showLogin(V.loginModel(PROFILE, NOW), handlers()));
  add((ui) => ui.showCollection(CO.collectionView(PROFILE), handlers()));
  add((ui) => ui.showMastery(V.masteryModel(PROFILE), handlers())); // 2.1
  add((ui) => ui.showRelics(V.relicsModel(RELIC_PROFILE), handlers())); // 2.2: the relic picker
  add((ui) => ui.showAchievements(AC.achievementsView(PROFILE), handlers()));
  add((ui) => ui.showAchievements([], handlers()));
  add((ui) => ui.showPass(BP.passView(PROFILE, NOW), handlers()));
  add((ui) => ui.showRanking({ view: 'list', entries: [{ rank: 1, name: 'ALPHA', score: 1234 }, { rank: 2, name: 'BETA', score: 999 }], me: { name: 'ME', rank: 7, best: 10 } }, handlers()));
  add((ui) => ui.showRanking({ view: 'register', suggestion: 'MAX' }, handlers()));
  add((ui) => ui.showOffer({ id: 'starter', name: 'Starterpaket', price: '1,99 €', items: [{ icon: 'credits', text: '10.000 Credits' }] }, handlers()));
  add((ui) => ui.showUpdate({ version: '2.3.0', current: '2.2.0', forced: false }, handlers())); // 2.2: the app's update prompt
  add((ui) => ui.showUpdate({ version: '2.3.0', current: '2.2.0', forced: true }, handlers()));
  add((ui) => ui.showPortal(PORTAL, { onExtract: noop, onContinue: noop }));
  add((ui) => assert.equal(ui.showPact(PACT, { onPick: noop, onNone: noop }), true)); // 2.3 D: the pact after a warden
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
    // the timer's track never gets narrower than the timer: a content-based minimum (min- / max-content,
    // or auto over an item that keeps min-width: auto). Review 2.0.1: a plain 1fr over .vr-timebox
    // { min-width: 0 } fell to 0 px while the XP column took its 230 px, and the chips covered the timer.
    const track = cols[rows[1].indexOf('time')];
    const minWidth = valueOf(CSS, doc.querySelector('.vr-timebox'), 'min-width', env);
    const { min } = parseTrack(track);
    assert.ok(min === 'min-content' || min === 'max-content' || (min === 'auto' && (minWidth === undefined || minWidth === 'auto')), `the timer's track ${track} may shrink below the timer (.vr-timebox min-width: ${minWidth})`);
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

// Row 2 at its widest – level 99, 5-digit kills and credits, the open portal ("PORTAL 0:15" is wider than
// "Portal 4:59") or the golden final one, HEAT 10; the daily with its score beside the timer (heat 0
// there) – and at its narrowest, the start of a run.
const BIG = { level: 99, kills: 12345, credits: 99999, time: 754.2, player: { x: 0, y: 0, r: 13, hp: 250, maxHp: 250, alive: true } };
const ROW_WORLDS = [
  { name: 'open portal, HEAT 10, boss', world: hudWorld(BIG) },
  { name: 'next portal, HEAT 10', world: hudWorld({ ...BIG, portal: null, nextPortalAt: 754.2 + 299 }) },
  { name: 'final portal', world: hudWorld({ ...BIG, portal: { x: 0, y: -120, r: 30, life: 4, maxLife: 20, final: true, charge: 0, index: 5, id: 5 } }) },
  { name: 'daily', world: hudWorld({ ...BIG, heat: 0 }), daily: 99999 },
  { name: 'start', world: hudWorld({ level: 1, kills: 0, credits: 0, heat: 0, time: 3, portal: null, nextPortalAt: 60, bossBar: null }) },
];
// landscape phones – Android 640 × 360 … 915 × 412, iPhones up to 932 × 430; 759 / 760: the labels come
// back – with a 48 px camera cutout, and the notch iPhones' 59 px on both sides
const ROW_SIZES = [[640, 360], [667, 375], [720, 360], [759, 360], [760, 360], [800, 360], [844, 390], [873, 393], [915, 412], [932, 430]].flatMap(
  ([w, h]) => [{ w, h }, { w, h, sal: 48 }, ...(w >= 844 ? [{ w, h, sal: 59, sar: 59 }] : [])],
);

/**
 * The landscape HUD's grid laid out for every world and size (tests/css-cascade.mjs gridColumns:
 * Roboto, the track sizing of CSS grid) in a child process – the language is fixed when core/i18n.js
 * loads (VR_LANG).
 */
function hudRows(lang) {
  const script = `
    import { LANG } from './src/core/i18n.js';
    import { installDom } from './tests/fake-dom.mjs';
    import { boxWidth, gridColumns, loadCss, toPx, valueOf } from './tests/css-cascade.mjs';
    if (LANG !== ${JSON.stringify(lang)}) throw new Error('language ' + LANG);
    installDom();
    document.documentElement.className = 'vr-landscape';
    const { createUI } = await import('./src/ui/ui.js');
    const { CONFIG } = await import('./src/config.js');
    const css = loadCss();
    const root = document.createElement('div');
    document.body.appendChild(root);
    const ui = createUI(root, { config: CONFIG });
    ui.hud.show();
    const hud = root.querySelector('.vr-hud');
    const out = [];
    for (const s of ${JSON.stringify(ROW_WORLDS)}) {
      ui.hud.update(s.world);
      ui.hud.setDailyScore(s.daily ?? null);
      const texts = ['.vr-lv b', '.vr-chip-kills b', '.vr-chip-credits b', '.vr-timer', '.vr-dchip', '.vr-pchip', '.vr-heat'].map((q) => hud.querySelector(q).textContent);
      const cache = new Map(); // this world's cascade, shared by its sizes
      for (const env of ${JSON.stringify(ROW_SIZES)}) {
        const g = gridColumns(css, hud, env, { cache });
        out.push({
          world: s.name, env, texts, tracks: g.tracks, avail: g.avail, used: g.used,
          items: g.items.map(({ area, span, width, room }) => ({ area, span, width, room })),
          hpVal: boxWidth(css, hud.querySelector('.vr-hp-val'), env, { cache }).maxContent,
          hpBoxMax: toPx(valueOf(css, hud.querySelector('.vr-hpbox'), 'max-width', env), env),
        });
      }
    }
    console.log(JSON.stringify(out));
  `;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', script], { cwd: ROOT, env: { ...process.env, VR_LANG: lang }, encoding: 'utf8', maxBuffer: 1 << 26 });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
}

test('landscape HUD laid out with Android fonts (German, English; 640 × 360 … 932 × 430, cutouts): the pause button on screen, the timer never under a chip, the XP / HP column gives way first', () => {
  const XP = 1; // the XP / HP column (minmax(0, 230px))
  for (const lang of ['de', 'en']) {
    const rows = hudRows(lang);
    assert.equal(rows.length, ROW_WORLDS.length * ROW_SIZES.length);
    const big = rows.find((r) => r.world === 'daily');
    assert.deepEqual(big.texts.slice(0, 5), lang === 'en' ? ['99', '12,345', '99,999', '12:34', '99,999'] : ['99', '12.345', '99.999', '12:34', '99.999'], `${lang}: the real texts`);
    for (const r of rows) {
      const at = `${lang}, ${r.world}, ${r.env.w}×${r.env.h}${r.env.sal ? ` (insets ${r.env.sal}/${r.env.sar || 0})` : ''}`;
      assert.ok(r.used <= r.avail + 0.01, `${at}: row 2 needs ${r.used.toFixed(1)} of ${r.avail.toFixed(1)} px – the pause button is pushed off`);
      for (const it of r.items.filter((i) => i.span === 1)) {
        assert.ok(it.width <= it.room + 0.01, `${at}: ${it.area} is ${it.width.toFixed(1)} px wide in a ${it.room.toFixed(1)} px track – it runs under its neighbours`);
      }
      const time = r.items.find((i) => i.area === 'time');
      if (r.tracks[XP] < 230 - 0.01) assert.ok(time.room - time.width < 0.01, `${at}: the XP column is down to ${r.tracks[XP].toFixed(1)} px while the timer has ${(time.room - time.width).toFixed(1)} px to spare`);
      const hp = r.items.find((i) => i.area === 'hp');
      assert.ok(Math.min(r.hpBoxMax, hp.room - hp.width) >= r.hpVal, `${at}: the HP bar (${(hp.room - hp.width).toFixed(1)} px) is narrower than its value (${r.hpVal.toFixed(1)} px)`);
    }
    // the daily on the smallest phone with a cutout: the tightest row – the XP / HP column still has room
    const tight = rows.find((r) => r.world === 'daily' && r.env.w === 640 && r.env.sal === 48);
    assert.ok(tight.tracks[XP] > 20, `${lang}: XP / HP column ${tight.tracks[XP].toFixed(1)} px`);
  }
});

// --- landscape menu (ui-screens #11, #5) ------------------------------------------------------------------

test('landscape menu: START is never narrower than its word; with gift / offer SHOP goes icon-only, below 844 px START drops ▶', () => {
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
  // browser check 03.12.2026: with the ▶ the row and START needed 374 of 367 px at 740 × 360
  for (const w of [720, 740, 800, 843]) assert.equal(valueOf(CSS, doc.querySelector('.vr-start-ico'), 'display', { w, h: 360 }), 'none', w + ' px');
  assert.notEqual(valueOf(CSS, doc.querySelector('.vr-start-ico'), 'display', { w: 844, h: 390 }), 'none');
  // without gift and offer: SHOP keeps its word from 720 px on, START its ▶ everywhere
  const plain = page(true);
  plain.ui.showMenu(menuModel(NO_EXTRAS), handlers());
  assert.ok(plain.doc.querySelector('.vr-menu-extra').hidden);
  assert.equal(valueOf(CSS, plain.doc.querySelector('.vr-btn-shop > span'), 'display', LAND), 'none');
  assert.notEqual(valueOf(CSS, plain.doc.querySelector('.vr-btn-shop > span'), 'display', { w: 720, h: 360 }), 'none');
  assert.notEqual(valueOf(CSS, plain.doc.querySelector('.vr-start-ico'), 'display', LAND), 'none');
  checkGrid(plain.doc.querySelector('.vr-menu-in'), LAND, 'menu');
});

test('landscape menu: a locked runner\'s START keeps its lock below 720 px – only the ▶ goes (review 2.0.1: renderFoot draws both in one span)', () => {
  const { doc, ui } = page(true);
  ui.showMenu(menuModel(WITH_EXTRAS), handlers());
  const start = doc.querySelector('.vr-btn-start');
  const ico = doc.querySelector('.vr-start-ico');
  assert.ok(!start.classList.contains('is-disabled') && ico.querySelector('svg.i-play'), 'the own runner: ▶ START');
  for (const w of [640, 700, 719]) assert.equal(valueOf(CSS, ico, 'display', { w, h: 360 }), 'none', `${w} px with gift / offer: START without ▶`);
  doc.querySelector('[data-act="next"]').dispatchEvent(fakeEvent('click', { detail: 1 }));
  assert.ok(start.classList.contains('is-disabled') && ico.querySelector('svg.i-lock'), 'the next runner is locked: its START shows the lock');
  for (const env of [LAND, { w: 700, h: 360 }, { w: 719, h: 360 }, { w: 844, h: 390 }]) assert.notEqual(valueOf(CSS, ico, 'display', env), 'none', `${env.w} px: the lock stays`);
});

test('landscape menu gaps: on a phone the short-screen 5 px between the halves and beside START (intended, review 2.0.1), 18 / 8 and 8 / 10 px on tall screens', () => {
  const { doc, ui } = page(true);
  ui.showMenu(menuModel(WITH_EXTRAS), handlers());
  assert.ok(doc.querySelector('.vr-menu').classList.contains('has-hub'), 'the hub row is there');
  const inner = doc.querySelector('.vr-menu-in');
  const foot = doc.querySelector('.vr-menu-foot');
  // ui.css's max-height 700 / 600 rules (0,3,0) hold on every landscape phone: the SHOP row and START
  // share the right half (≈ 315 px at 640 px) – with 18 / 10 px the plain row would not fit beside START at 720 px
  for (const env of [LAND, { w: 720, h: 360 }, { w: 844, h: 390 }, { w: 932, h: 430 }]) {
    for (const [el, what] of [[inner, 'halves'], [foot, 'foot']]) {
      for (const p of ['column-gap', 'row-gap']) assert.equal(valueOf(CSS, el, p, env), '5px', `${env.w}×${env.h} ${what} ${p}`);
    }
  }
  const tall = { w: 1280, h: 800 }; // a tablet in landscape
  assert.deepEqual(['column-gap', 'row-gap'].map((p) => valueOf(CSS, inner, p, tall)), ['18px', '8px']);
  assert.deepEqual(['column-gap', 'row-gap'].map((p) => valueOf(CSS, foot, p, tall)), ['10px', '8px']);
});

/** The landscape menu's foot: the SHOP row's width and START's word beside it against the right half (layout model, Roboto). */
function footRow(doc, env) {
  const v = (el, p) => valueOf(CSS, el, p, env);
  const len = (el, p) => toPx(v(el, p), env) ?? 0;
  const scroller = doc.querySelector('.vr-menu-scroll');
  const inner = doc.querySelector('.vr-menu-in');
  const [left, right] = tracks(v(inner, 'grid-template-columns')).map(parseTrack);
  assert.ok(left.min === 0 && right.min === 0 && left.max.fr > 0 && right.max.fr > 0, 'two minmax(0, …fr) halves: their widths do not depend on the content');
  const width = Math.min(env.w - len(scroller, 'padding-left') - len(scroller, 'padding-right'), len(inner, 'max-width'));
  const room = ((width - len(inner, 'column-gap')) * right.max.fr) / (left.max.fr + right.max.fr);
  const foot = doc.querySelector('.vr-menu-foot');
  const need = boxWidth(CSS, foot.querySelector('.vr-menu-row'), env).maxContent + len(foot, 'column-gap') + boxWidth(CSS, foot.querySelector('.vr-btn-start'), env).minContent;
  return { need, room };
}

// Below these widths the row takes its second line (START keeps its word, see above). The Roboto bound
// is a little wider than Android's Roboto Condensed: gift and offer fit there from ~800 px.
test('landscape menu laid out with Android fonts: the SHOP row beside START from 640 px (also with the gift), with gift and offer from 760 px (Roboto bound), a locked START with the gift from 700 px', () => {
  const SIZES = [[640, 360], [667, 375], [700, 360], [719, 360], [720, 360], [760, 360], [800, 360], [844, 390], [932, 430]];
  const cases = [
    ['plain', NO_EXTRAS, false, 640],
    ['gift', { login: { claimable: true }, offer: null }, false, 640],
    ['gift, locked runner', { login: { claimable: true }, offer: null }, true, 700],
    // 2.0.1 browser check: START without its ▶ below 844 px – with a condensed font (Bahnschrift SemiCondensed)
    // the row fits beside it from 700 px; the Roboto bound here proves it from 760 px (720: 361 of 357 px)
    ['gift and offer', WITH_EXTRAS, false, 760],
  ];
  for (const [name, extras, locked, from] of cases) {
    const { doc, ui } = page(true);
    ui.showMenu(menuModel(extras), handlers());
    if (locked) doc.querySelector('[data-act="next"]').dispatchEvent(fakeEvent('click', { detail: 1 }));
    assert.equal(doc.querySelector('.vr-btn-start').classList.contains('is-disabled'), locked);
    for (const [w, h] of SIZES.filter(([sw]) => sw >= from)) {
      const { need, room } = footRow(doc, { w, h });
      assert.ok(need <= room, `${name}, ${w}×${h}: SHOP row and START need ${need.toFixed(1)} of ${room.toFixed(1)} px`);
    }
  }
});

test('menu (browser check 03.12.2026): the skin strip scrolls sideways to the selected skin – never the menu itself', () => {
  const { doc, ui } = page(true);
  const proto = Object.getPrototypeOf(doc.createElement('div'));
  const into = proto.scrollIntoView;
  let calls = 0;
  proto.scrollIntoView = () => calls++;
  const rect = proto.getBoundingClientRect;
  // the strip shows 0–200 px; the selected chip lies at 260–312 px
  proto.getBoundingClientRect = function () {
    if (this.classList && this.classList.contains('vr-skinbar-list')) return { left: 0, right: 200, top: 0, bottom: 60, width: 200, height: 60 };
    if (this.classList && this.classList.contains('is-selected')) return { left: 260, right: 312, top: 4, bottom: 56, width: 52, height: 52 };
    return rect.call(this);
  };
  try {
    ui.showMenu(menuModel(), handlers());
    assert.equal(calls, 0, 'no scrollIntoView: it scrolled every scrolling ancestor, the menu too');
    assert.equal(doc.querySelector('.vr-skinbar-list').scrollLeft, 112, 'the strip alone, by what the chip lay beyond its edge');
  } finally {
    proto.scrollIntoView = into;
    proto.getBoundingClientRect = rect;
  }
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
// font (inline style, else the css size: 11 px from 700 px height) and its letter-spacing (.is-long
// −0.02em, .is-fit 0, else 0.04em).
const EM = { I: 0.26, M: 0.75, W: 0.78, ' ': 0.25 };
function labelWidth(l, base = 11) {
  const text = l.classList.contains('is-short') ? l.getAttribute('data-short') : l.textContent;
  const px = parseFloat(l.style.fontSize) || base;
  const ls = l.classList.contains('is-long') ? -0.02 : l.classList.contains('is-fit') ? 0 : 0.04;
  let w = 0;
  for (const ch of text) w += ((EM[ch] ?? 0.56) + ls) * px;
  return w;
}

/**
 * What Chrome reports for a label of text width w in room px of tile, its left edge at x: both widths
 * pixel-snapped to whole numbers (round(x + width) − round(x)) – up to 1 px off the real ones.
 */
function measured(w, room, x) {
  const client = Math.round(x + Math.min(w, room)) - Math.round(x);
  return { clientWidth: client, scrollWidth: Math.max(client, Math.round(x + w) - Math.round(x)) };
}

function hubPage(tile, x = 0.4) {
  const p = page(false);
  p.doc.layout = (el, prop) => (el.classList.contains('vr-hub-label') ? measured(labelWidth(el), p.tile, x)[prop] ?? 0 : 0);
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
  const clipped = p.doc.querySelectorAll('.vr-hub-label').filter((l) => labelWidth(l) > p.tile);
  assert.deepEqual(clipped.map((l) => l.textContent), [], 'every label fits its tile');
  assert.ok(p.label('collection').classList.contains('is-short'), 'SAMMELBUCH → BUCH');
  assert.ok(p.label('ranking').classList.contains('is-short'), 'RANGLISTE → TOP');
  const m = p.label('missions');
  assert.ok(m.classList.contains('is-fit') && !m.classList.contains('is-short'), 'MISSIONEN has no short form: fitted');
  const px = parseFloat(m.style.fontSize);
  assert.ok(px >= 9 && px < 11, `MISSIONEN at ${px} px`);
  for (const l of p.doc.querySelectorAll('.vr-hub-label')) {
    assert.ok(!l.classList.contains('is-cut'), `${l.textContent}: no ellipsis while it fits`);
    assert.notEqual(valueOf(CSS, l, 'text-overflow', { w: 360, h: 780 }), 'ellipsis', `${l.textContent}: no ellipsis while it fits`);
  }
  for (const id of ['daily', 'pass']) {
    const l = p.label(id);
    assert.ok(!l.classList.contains('is-fit') && !l.classList.contains('is-short') && !l.style.fontSize, `${id} untouched`);
  }
  // a wider tile (rotated, another phone): the next fit starts from the css again
  p.tile = 80;
  for (const fn of window.listeners.get('resize') || []) fn();
  dom.flushFrames();
  for (const l of p.doc.querySelectorAll('.vr-hub-label')) assert.ok(!['is-fit', 'is-short', 'is-cut'].some((c) => l.classList.contains(c)) && !l.style.fontSize, l.textContent);
  // far too narrow: 9 px is the floor, the css ellipsis does the rest – there and only there
  const tiny = hubPage(30);
  assert.equal(tiny.label('missions').style.fontSize, '9px');
  assert.ok(tiny.label('missions').classList.contains('is-cut'));
  assert.equal(valueOf(CSS, tiny.label('missions'), 'text-overflow', { w: 320, h: 568 }), 'ellipsis');
  assert.equal(valueOf(CSS, tiny.label('missions'), 'letter-spacing', { w: 360, h: 780 }), '0', '.is-fit drops the letter-spacing');
});

test('menu: fitHubLabels with whole-pixel measurements – a fitted label never overflows its tile, "…" only at 9 px (review 2.0.1: "MISSIONE…" for 0.3 px)', () => {
  // the six labels in both languages: [text, short form]
  const SETS = {
    de: [['DAILY'], ['MISSIONEN'], ['PASS'], ['SAMMELBUCH', 'BUCH'], ['ERFOLGE'], ['RANGLISTE', 'TOP']],
    en: [['DAILY'], ['MISSIONS'], ['PASS'], ['CODEX', 'CODEX'], ['ACHIEVEMENTS', 'TROPHIES'], ['LEADERBOARD', 'TOP']],
  };
  const doc = createDocument();
  let seed = 20261203;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  let fitted = 0;
  let cut = 0;
  for (let trial = 0; trial < 4000; trial++) {
    const room = 43 + rnd() * 6; // ≈ 46 px of label in each of six tiles on a 360 px phone, ± the platform
    const base = rnd() < 0.5 ? 10.5 : 11; // the css size below / from 700 px height
    const lang = rnd() < 0.5 ? 'de' : 'en';
    const at = new Map();
    doc.layout = (el, prop) => measured(labelWidth(el, base), room, at.get(el))[prop] ?? 0;
    doc.computed = (el) => ({ fontSize: el.style.fontSize || base + 'px' });
    const labels = SETS[lang].map(([text, short]) => {
      const l = doc.createElement('span');
      l.className = `vr-hub-label${text.length > 9 ? ' is-long' : ''}`;
      if (short) l.setAttribute('data-short', short);
      l.innerHTML = `<span>${text}</span>`;
      at.set(l, rnd() * 300);
      return l;
    });
    fitHubLabels(labels);
    for (const l of labels) {
      const over = labelWidth(l, base) - room;
      const what = `${lang} ${l.textContent}${l.classList.contains('is-short') ? ' → ' + l.getAttribute('data-short') : ''} at ${l.style.fontSize || base + 'px'} in ${room.toFixed(2)} px`;
      if (l.style.fontSize) fitted++;
      if (l.classList.contains('is-cut')) {
        cut++;
        assert.equal(l.style.fontSize, '9px', `${what}: the ellipsis before the 9 px floor`);
        assert.ok(over > 0, `${what}: an ellipsis on a label that fits`);
      } else if (l.style.fontSize) assert.ok(over <= 0, `${what}: fitted, still ${over.toFixed(2)} px over – the text is cut`);
      // untouched, or only its letter-spacing dropped: what whole pixels cannot show (< 1 px, a side
      // bearing) stays clipped as before 2.0.1 – no ellipsis
      else assert.ok(over < 1, `${what}: ${over.toFixed(2)} px over, unnoticed`);
    }
  }
  assert.ok(fitted > 1500, `${fitted} labels with a fitted font`);
  assert.equal(cut, 0, 'at ≈ 46 px every label fits from 9 px up');
  // only .is-cut has the ellipsis
  const l = doc.createElement('span');
  l.className = 'vr-hub-label is-fit';
  assert.notEqual(valueOf(CSS, l, 'text-overflow', { w: 360, h: 780 }), 'ellipsis');
  l.classList.add('is-cut');
  assert.equal(valueOf(CSS, l, 'text-overflow', { w: 360, h: 780 }), 'ellipsis');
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

// --- 2.2 relics: the RELIKT field in the menu grid, the picker in landscape, the results mark ---------------

// Lead, browser check 08.12.2026: as the last child of .vr-zones (the right half in landscape) the field pushed START
// under the screen edge – all of it at 640 × 360, by 2 px (and the menu scrolled) at 740 / 800 × 360. Its own slot
// after the zone block keeps the portrait place and moves it under the runner card in landscape, where the left half
// has the room: START sat at 296–348 px at 640 / 740 / 800 × 360 then, as without the field.
test('menu (2.2 relics): the RELIKT field in its own slot after .vr-zones – portrait under the zone tiles, landscape in the left half under the runner card; 34 px, 28 px on the second fit level', () => {
  for (const landscape of [false, true]) {
    const env = landscape ? LAND : { w: 360, h: 640 };
    const { doc, ui } = page(landscape);
    ui.showMenu(V.menuModel(RELIC_PROFILE, NOW), handlers());
    const menu = doc.querySelector('.vr-menu');
    const inner = doc.querySelector('.vr-menu-in');
    const zones = doc.querySelector('.vr-zones');
    const slot = doc.querySelector('.vr-menu-relic');
    const field = doc.querySelector('.vr-relic-field');
    assert.ok(field, `${env.w}×${env.h}: the field is there`);
    assert.equal(field.parentNode, slot, 'in its slot');
    assert.equal(slot.parentNode, inner, 'the slot is a child of .vr-menu-in');
    assert.equal(zones.nextElementSibling, slot, 'right after the zone block (portrait: under the zone tiles)');
    assert.equal(zones.querySelector('.vr-relic-field'), null, 'never inside the zone block');
    assert.ok(menu.classList.contains('has-relic'));
    assert.equal(field.getAttribute('data-act'), 'relic');
    assert.ok(field.classList.contains('is-on') && /Glasherz/.test(field.textContent));
    assert.equal(valueOf(CSS, field, 'width', env), '100%', 'the slot\'s whole width');
    assert.equal(valueOf(CSS, field, 'min-height', env), '34px');
    // the name never shrinks beside the note ('Storm Fro…' at 640 × 360 with flex-shrink 1); the note gives way
    assert.equal(valueOf(CSS, field.querySelector('.vr-relic-v b'), 'flex', env), '0 0 auto');
    assert.equal(valueOf(CSS, zones, 'display', env), 'grid');
    if (landscape) {
      const { rows } = checkGrid(inner, LAND, 'menu with the RELIKT field');
      assert.equal(valueOf(CSS, slot, 'grid-area', env), 'relic');
      assert.deepEqual(rows.map((r) => r[0]), ['top', 'hero', 'hero', 'relic', 'skin'], 'the left half: top bar, runner card, RELIKT, skins');
      assert.deepEqual(rows.map((r) => r[1]), ['mine', 'zones', 'foot', 'foot', 'foot'], 'the right half as without the field');
    } else assert.equal(valueOf(CSS, inner, 'display', env), 'flex', 'portrait: the column in document order');
    menu.classList.add('is-tight');
    assert.equal(valueOf(CSS, field, 'min-height', env), '34px', 'the first fit level keeps it');
    menu.classList.add('is-tighter');
    assert.equal(valueOf(CSS, field, 'min-height', env), '28px', 'the second fit level: 28 px');
  }
  for (const landscape of [false, true]) {
    const plain = page(landscape);
    plain.ui.showMenu(menuModel(), handlers());
    assert.equal(plain.doc.querySelector('.vr-relic-field'), null, 'no relic unlocked: no field');
    const slot = plain.doc.querySelector('.vr-menu-relic');
    assert.equal(slot.hidden, true, 'its slot is hidden');
    assert.ok(!plain.doc.querySelector('.vr-menu').classList.contains('has-relic'));
    if (landscape) {
      assert.equal(valueOf(CSS, slot, 'display', LAND), 'none');
      const { rows } = checkGrid(plain.doc.querySelector('.vr-menu-in'), LAND, 'menu without the RELIKT field');
      assert.deepEqual(rows.map((r) => r.join(' ')), ['top mine', 'hero zones', 'hero foot', 'skin foot'], 'the four rows of 2.1.4');
    }
  }
});

test('relics sheet (2.2): portrait – one column, the rules lines above ZURÜCK; landscape – two columns like the other sheet lists, the lines beside it', () => {
  const portrait = page(false);
  portrait.ui.showRelics(V.relicsModel(RELIC_PROFILE), handlers());
  const P0 = { w: 360, h: 640 };
  assert.equal(valueOf(CSS, portrait.doc.querySelector('.vr-relics .vr-sheet-body'), 'display', P0), 'flex');
  assert.equal(valueOf(CSS, portrait.doc.querySelector('.vr-relics .vr-sheet-foot'), 'flex-direction', P0), 'column');
  const land = page(true);
  land.ui.showRelics(V.relicsModel(RELIC_PROFILE), handlers());
  for (const env of [LAND, { w: 740, h: 360 }]) {
    const body = land.doc.querySelector('.vr-relics .vr-sheet-body');
    assert.equal(valueOf(CSS, body, 'display', env), 'grid', `${env.w}×${env.h}`);
    assert.equal(tracks(valueOf(CSS, body, 'grid-template-columns', env)).length, 2);
    assert.equal(valueOf(CSS, land.doc.querySelector('.vr-relics .vr-sheet-foot'), 'flex-direction', env), 'row');
    assert.equal(valueOf(CSS, land.doc.querySelector('.vr-rl-info'), 'min-width', env), '0');
  }
  assert.equal(land.doc.querySelectorAll('.vr-rl-row').length, 6);
  // the other sheets keep their footer as it was
  const missions = page(true);
  missions.ui.showMissions(V.missionsModel(PROFILE, NOW), handlers());
  assert.notEqual(valueOf(CSS, missions.doc.querySelector('.vr-sheet-foot'), 'flex-direction', LAND), 'column');
});

test('results (2.2 relics): the kicker line with the relic mark shows on short screens and in landscape – the plain kicker stays hidden there', () => {
  for (const landscape of [false, true]) {
    const short = landscape ? LAND : { w: 360, h: 640 };
    const withRelic = page(landscape);
    relicResults(withRelic.ui);
    const kicker = withRelic.doc.querySelector('.vr-res-kicker');
    assert.ok(kicker.classList.contains('has-relic') && kicker.querySelector('.vr-rs-relic'));
    assert.equal(valueOf(CSS, kicker, 'display', short), 'flex', `${short.w}×${short.h}: the mark is seen`);
    assert.equal(valueOf(CSS, kicker, 'display', { w: 360, h: 780 }), 'flex');
    assert.ok(withRelic.doc.querySelector('.vr-res-body > .vr-unlock.is-relic'), 'the "Neues Relikt" row');
    assert.equal(valueOf(CSS, withRelic.doc.querySelector('.vr-unlock.is-relic small'), 'text-transform', short), 'none', 'its sub line is a sentence');
    const plain = page(landscape);
    plain.ui.showResults(SUMMARY, { onRestart: noop, onMenu: noop, notes: NOTES, reward: REWARD });
    assert.equal(valueOf(CSS, plain.doc.querySelector('.vr-res-kicker'), 'display', short), 'none', 'without a relic: as before');
  }
  const land = page(true);
  relicResults(land.ui);
  checkGrid(land.doc.querySelector('.vr-res'), LAND, 'results with a relic');
});

// --- 2.2 C weekly challenge: the DAILY window's tabs and SPIELEN in landscape --------------------------

test('DAILY window (2.2 C): landscape 640 / 740 / 800 × 360 – the tabs in the sub line, the body scrolls, SPIELEN in the footer without scrolling, on both tabs', () => {
  for (const w of [640, 740, 800]) {
    const env = { w, h: 360 };
    for (const tab of ['daily', 'weekly']) {
      const { doc, ui } = page(true);
      ui.showDaily(weeklyDaily(tab).model, handlers([], { tab }));
      const label = `${w}×360 ${tab}`;
      const inner = doc.querySelector('.vr-sheet-in');
      const head = doc.querySelector('.vr-sheet-head');
      const sub = doc.querySelector('.vr-sheet-sub');
      const tabs = doc.querySelector('.vr-dl-tabs');
      const body = doc.querySelector('.vr-sheet-body');
      const foot = doc.querySelector('.vr-sheet-foot');
      const play = doc.querySelector('[data-act="play"]');
      assert.ok(tabs && play, `${label}: tabs and SPIELEN`);
      assert.equal(tabs.parentNode, sub, `${label}: the tabs in the sub line`);
      assert.equal(play.parentNode, foot, `${label}: SPIELEN in the footer`);
      assert.deepEqual([head, sub, body].map((el) => el.parentNode), [inner, inner, inner]);
      assert.equal(foot.parentNode, inner);
      assert.ok(body.contains(tabs) === false && body.contains(play) === false, `${label}: neither scrolls with the body`);
      // the sheet: a full-height column; only the body grows, shrinks and scrolls
      assert.equal(valueOf(CSS, inner, 'position', env), 'absolute');
      assert.equal(valueOf(CSS, inner, 'inset', env), '0');
      assert.equal(valueOf(CSS, inner, 'display', env), 'flex');
      assert.equal(valueOf(CSS, inner, 'flex-direction', env), 'column');
      for (const el of [head, sub, foot]) assert.equal(valueOf(CSS, el, 'flex', env), 'none', `${label}: <${el.className}> keeps its height`);
      assert.equal(valueOf(CSS, body, 'flex', env), '1 1 auto');
      assert.equal(valueOf(CSS, body, 'min-height', env), '0');
      assert.equal(valueOf(CSS, body, 'overflow-y', env), 'auto');
      // what the fixed parts take of the 360 px, from the declared sizes (no layout engine): enough body is left
      const px = (el, prop) => toPx(valueOf(CSS, el, prop, env), env) ?? 0;
      const tab0 = tabs.querySelector('.vr-dl-tab');
      const tabsH = px(tab0, 'min-height') + px(tabs, 'padding-top') + px(tabs, 'padding-bottom');
      const footH = px(foot, 'padding-top') + Math.max(...[...foot.querySelectorAll('.vr-btn')].map((b) => px(b, 'min-height')));
      const fixed = px(inner, 'padding-top') + px(inner, 'padding-bottom') + px(head, 'min-height') + px(sub, 'margin-top') + tabsH + px(body, 'margin-top') + footH;
      assert.ok(px(tab0, 'min-height') >= 32 && tabsH <= 40, `${label}: a slim tab row (${tabsH} px)`);
      assert.ok(fixed + 140 <= env.h, `${label}: head, tabs and footer take ${fixed} px – at least 140 px of body left`);
      if (tab === 'weekly') {
        assert.equal(valueOf(CSS, body, 'display', env), 'grid', `${label}: WOCHE in two columns`);
        assert.equal(valueOf(CSS, body, 'grid-template-columns', env), 'repeat(2, minmax(0, 1fr))');
        // lead's browser check (09.12.2026, 740 × 360): rows as tall as their content – the scrolling body leaves the
        // grid no free space, and an auto row kept the runner card (overflow hidden) at the mutators' height, over the
        // countdown below it
        assert.equal(valueOf(CSS, body, 'grid-auto-rows', env), 'max-content', `${label}: rows as tall as their content`);
        assert.equal(valueOf(CSS, doc.querySelector('.vr-dl-score-rules'), 'grid-column', env), '1 / -1');
      } else assert.equal(valueOf(CSS, body, 'display', env), 'flex', `${label}: the daily tab as before`);
    }
  }
  // portrait: the same column, the tabs over the whole width
  const p = page(false);
  p.ui.showDaily(weeklyDaily('weekly').model, handlers([], { tab: 'weekly' }));
  const P0 = { w: 360, h: 640 };
  assert.equal(valueOf(CSS, p.doc.querySelector('.vr-dl-tabs'), 'width', P0), '100%');
  assert.equal(valueOf(CSS, p.doc.querySelector('.vr-sheet-body'), 'display', P0), 'flex');
  assert.equal(p.doc.querySelector('[data-act="play"]').parentNode, p.doc.querySelector('.vr-sheet-foot'));
});

test('DAILY tabs and ranking tabs (2.2 C): the labels fit their tab in German and English at 360 px', () => {
  // two tabs share 360 − 2 × 12 (sheet) − 2 × 4 (padding) − 4 (gap); three ranking tabs the same row in thirds
  const row = 360 - 24 - 8;
  for (const [label, n, size, spacing, pad, extra] of [
    ['DAILY', 2, 14, 0.1, 16, 15 + 6], [t('WOCHE'), 2, 14, 0.1, 16, 15 + 6], ['WEEK', 2, 14, 0.1, 16, 21],
    ['ALLZEIT', 3, 12, 0.04, 8, 0], ['DAILY HEUTE', 3, 12, 0.04, 8, 0], ['WOCHE', 3, 12, 0.04, 8, 0], ['ALL-TIME', 3, 12, 0.04, 8, 0], ['DAILY TODAY', 3, 12, 0.04, 8, 0],
  ]) {
    const room = (row - (n - 1) * 4) / n;
    const need = textWidth(label, { size, weight: 800, spacing: spacing * size }) + pad + extra;
    assert.ok(need <= room, `${label} in ${n} tabs: ${need.toFixed(1)} px of ${room.toFixed(1)} px`);
  }
  // the declared sizes the numbers above assume
  const { doc, ui } = page(false);
  ui.showDaily(weeklyDaily('weekly').model, handlers([], { tab: 'weekly' }));
  const P0 = { w: 360, h: 640 };
  const tab = doc.querySelector('.vr-dl-tab');
  assert.deepEqual([valueOf(CSS, tab, 'font-size', P0), valueOf(CSS, tab, 'letter-spacing', P0), valueOf(CSS, tab, 'padding', P0)], ['14px', '0.1em', '0 8px']);
  const rk = page(false);
  rk.ui.showRanking({ view: 'list', board: 'alltime', boards: [{ id: 'alltime', label: 'ALLZEIT' }, { id: 'daily-2026-12-08', label: 'DAILY HEUTE' }, { id: 'weekly-2026-12-07', label: 'WOCHE' }], entries: [] }, handlers());
  const rkTab = rk.doc.querySelector('.vr-rk-tab');
  assert.equal(valueOf(CSS, rk.doc.querySelector('.vr-rk-tabs'), 'grid-template-columns', P0), 'repeat(3, minmax(0, 1fr))');
  assert.deepEqual([valueOf(CSS, rkTab, 'font-size', P0), valueOf(CSS, rkTab, 'letter-spacing', P0), valueOf(CSS, rkTab, 'padding', P0)], ['12px', '0.04em', '0 4px']);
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
  // the layout model: Roboto's advances (Bold up to 700, the wider of Bold / Black above), and CSS grid's
  // track sizing as the HUD review found it – a plain 1fr over an item with min-width: 0 gets what the
  // 230 px column leaves (here nothing), a content-based minimum keeps the item, spare room goes to it
  // only once the column has its 230 px
  assert.equal(textWidth('0', { size: 2048, weight: 700 }), 1175);
  assert.equal(textWidth('0', { size: 2048, weight: 800 }), 1186);
  assert.equal(textWidth('LV', { size: 10, spacing: 1.4 }), ((1109 + 1339) / 2048) * 10 + 2.8);
  const defs = ['auto', 'minmax(0, 230px)', '1fr', 'auto'].map(parseTrack);
  const items = [{ col: 0, minimum: 50, minContent: 50, maxContent: 50 }, { col: 2, minimum: 0, minContent: 60, maxContent: 60 }, { col: 3, minimum: 40, minContent: 40, maxContent: 40 }];
  assert.deepEqual(sizeTracks(defs, items, 300, 10).size, [50, 180, 0, 40]);
  defs[2] = parseTrack('minmax(max-content, 1fr)');
  assert.deepEqual(sizeTracks(defs, items, 300, 10).size, [50, 120, 60, 40]);
  assert.deepEqual(sizeTracks(defs, items, 600, 10).size, [50, 230, 250, 40]);
  // an item across a flexible track widens it (§11.5 step 4)
  assert.deepEqual(sizeTracks(['auto', '1fr'].map(parseTrack), [{ col: 0, minimum: 50, minContent: 50, maxContent: 50 }, { col: 0, span: 2, minimum: 200, minContent: 200, maxContent: 200 }], 150, 0).size, [50, 150]);
});
