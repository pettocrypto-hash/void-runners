// 2.2 A DER ABGRUND – the screens (A-BAUPLAN.md §4 A2, A2-SCHNITTSTELLE.md §1–§5) in the small DOM of tests/fake-dom.mjs,
// the stylesheets as data (tests/css-cascade.mjs: what wins the cascade, Android's Roboto as an upper bound):
// - menu: without the abyss (MenuModel.abyss null, or no onAbyss) byte for byte the menu of the screens before (two
//   pinned hashes); the fifth tile after the four zones – before the first descent ('NEU', the invitation), with the
//   best depth and its time, the title and the frame of that depth and the next title, chosen; a tap → onAbyss(!selected)
//   at once ('tap'), refused → back; while chosen no zone tile looks selected, a zone tap leaves the abyss (onZone – also
//   on the zone selected underneath; a locked zone shakes), the heat chip keeps its number and says 'Heat gilt hier
//   nicht', the RELIKT field 'Im Abgrund ohne Relikt', START plays; the tile coming or going refits the menu;
// - results: the abyss card (fallen / exited, a new best, title, frame, next title, the credit cap only when reached), the
//   kicker 'DER ABGRUND · TIEFE 14', no heat change, no zone and no relic mark in an abyss run – also without a card –
//   and the buttons as after every run;
// - pause: 'DER ABGRUND · TIEFE 7', 'WÄCHTER' while the warden is due or alive, the best depth; without it as before;
// - ranking: four tabs in quarters (is-4), the ABGRUND note with the info symbol, its rows 'Tiefe 14 · 31:20' in the frame
//   of the depth (no points, no zone), the own line 'Platz 3 von 120 · Tiefe 14 · 31:20', rows without a readable depth
//   left out (never 'undefined');
// - css: the tile's place (portrait a row across both columns, landscape the third column over both zone rows, size-
//   contained so the zone block keeps its height and START its place), what fits at 640 / 740 / 800 / 844 px in landscape
//   and at 360 px in portrait in German and English, the HUD chip in the abyss violet and the landscape HUD row with it,
//   the master frame's breath (resting in battery idle and under a sheet, still with reduced motion), four ranking tabs;
// - English (VR_LANG=en, a child process): every new text.
// The landscape selectors' targets: tests/ui-screens.test.mjs renderAll (two abyss menus).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createDocument, FakeElement, fakeEvent, installDom } from './fake-dom.mjs';
import { fontOf, loadCss, parseCss, parseTrack, textWidth, toPx, valueOf } from './css-cascade.mjs';
import { readFileSync } from 'node:fs';

let clock = 1000; // the tap guard of the screens reads performance.now() (src/ui/dom.js now)
Object.defineProperty(globalThis, 'performance', { configurable: true, writable: true, value: { now: () => clock } });
const dom = installDom();
const { createUI } = await import('../src/ui/ui.js');
const { CONFIG } = await import('../src/config.js');
const M = await import('../src/ui/models.js');
const V = await import('../src/meta/views.js');
const P = await import('../src/meta/profile.js');
const { abyssTileHtml, relicFieldHtml } = await import('../src/ui/screens/menu.js');
const { abyssCardHtml } = await import('../src/ui/screens/results.js');
const { abyssRowHtml } = await import('../src/ui/screens/ranking.js');
const EN = (await import('../src/i18n/en.js')).default;

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const CSS = loadCss();
const NOW = Date.UTC(2026, 11, 9, 12); // Wednesday 09.12.2026
const DAY = 86400000;
const noop = () => {};

/** A page with the game's UI; sounds and handler calls recorded. */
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
  const calls = [];
  const rec = (name) => (...args) => {
    calls.push([name, ...args]);
  };
  const $ = (sel) => doc.querySelector(sel);
  const $$ = (sel) => [...doc.querySelectorAll(sel)];
  const tap = (el) => {
    const node = typeof el === 'string' ? $(el) : el;
    if (!node) throw new Error('nothing to tap: ' + el);
    node.dispatchEvent(fakeEvent('click', { detail: 1 }));
  };
  const heard = async () => {
    await new Promise((r) => setImmediate(r)); // ui/sfx.js plays on a microtask
    return sounds.splice(0);
  };
  return { doc, ui, root, calls, rec, $, $$, tap, heard };
}

/**
 * A save that beat every zone boss – TEMPEST too, so the abyss is open – in ION-STURM at heat 6 with every achievement
 * but the depths (a relic is unlocked: the RELIKT field shows), the abyss block `abyss`; `tweak` before it is loaded.
 */
function opened(abyss = {}, tweak = noop) {
  const p = P.defaultProfile(NOW - DAY);
  p.zonesUnlocked = CONFIG.zones.length;
  p.zoneBest = CONFIG.zones.map((z, i) => ({ time: 300 + i, credits: 200 + i, cleared: true, extractions: 2, extractHeat: 3 }));
  p.selected.zone = 3;
  p.heat = 6;
  p.bestHeat = 7;
  p.credits = 1000;
  for (const a of CONFIG.achievements) if (a.stat !== 'abyssDepth') p.achievements[a.id] = NOW - DAY;
  p.abyss = { best: 0, time: 0, runs: 0, exits: 0, ...abyss };
  tweak(p);
  return P.normalizeProfile(JSON.parse(JSON.stringify(p)), { now: NOW });
}

const DEEP = { best: 14, time: 1880, runs: 5, exits: 2 }; // depth 14 in 31:20: silver, 'Tiefgänger', the next title at 15
const menuOpts = (pg, extra = {}) => ({ armMs: 0, onAbyss: pg.rec('abyss'), onZone: pg.rec('zone'), onStart: pg.rec('start'), onRelic: pg.rec('relic'), ...extra });

// --- menu: the pin ------------------------------------------------------------------------------------------------------

// A rich menu model (runner carousel, four zones with best times and heat caps, the RELIKT field, gift, offer, mining,
// hub) with MenuModel.abyss null – every menu before TEMPEST. The hashes are the HTML of the screens before 2.2 A
// (computed on that code: `menu.className + '\n' + menu.innerHTML` after showMenu and the first frames). A deliberate
// change of the menu elsewhere moves them: take the new hash from the message after checking that the change is meant.
const PIN_MODEL = {"credits":12345,"creditsText":"12.345","heat":2,"runHeat":2,"heatCap":5,"heatCapText":null,"bestHeat":4,"heatInfo":{"creditsMul":1.1,"enemiesPct":30,"hpPct":24,"speedPct":6,"dmgPct":10,"label":"Credits ×1,1 · Gegner +30 %","detail":"Gegner: +30 % Anzahl, +24 % HP, +6 % Tempo, +10 % Schaden · Credits ×1,1"},"character":{"id":"vex","name":"VEX","title":"Allrounder","desc":"Ausgewogener Runner mit Plasma-Bolzen. +10 % Tempo.","color":"#3ef6ff"},"characters":[{"id":"vex","name":"VEX","title":"Allrounder","desc":"Ausgewogener Runner mit Plasma-Bolzen. +10 % Tempo.","color":"#3ef6ff","owned":true,"selected":true,"cost":0,"costText":"0","affordable":false,"missing":0,"missingText":"0","startWeapon":{"id":"plasma","name":"Plasma-Bolzen","icon":"plasma","color":"#3ef6ff"},"bars":{"hp":0.35,"speed":1,"power":0.72},"mastery":null},{"id":"nova","name":"NOVA","title":"Drohnen-Spezialistin","desc":"Startet mit Drohnen-Orbit. +20 % Fläche, +30 % Magnet, -15 % HP.","color":"#7dff6a","owned":false,"selected":false,"cost":1500,"costText":"1.500","affordable":true,"missing":0,"missingText":"0","startWeapon":{"id":"drones","name":"Drohnen-Orbit","icon":"drones","color":"#7dff6a"},"bars":{"hp":0.26,"speed":0.83,"power":0.87},"mastery":null}],"skins":[{"id":"default","name":"Werkslack","color":null,"trail":null,"fx":"","aura":"","sparks":"","sig":"","exclusive":false,"effectText":"","bonusText":"","selected":true}],"zone":{"index":1,"name":"SYNTH-WÜSTE","palette":{"bg":"#110605","grid":"#3d1a0e","accent":"#ff9a3c","accent2":"#a66bff"},"bossName":"SANDWURM"},"zones":[{"index":0,"name":"NEON-DISTRIKT","palette":{"bg":"#07040f","grid":"#1d1145","accent":"#3ef6ff","accent2":"#ff3df2"},"unlocked":true,"selected":false,"cleared":true,"bossName":"OVERSEER","isNew":false,"heatMax":3,"lockText":null,"best":{"time":312.6,"credits":455,"timeText":"5:12","creditsText":"455"}},{"index":1,"name":"SYNTH-WÜSTE","palette":{"bg":"#110605","grid":"#3d1a0e","accent":"#ff9a3c","accent2":"#a66bff"},"unlocked":true,"selected":true,"cleared":false,"bossName":"SANDWURM","isNew":false,"heatMax":5,"lockText":null,"best":{"time":128.2,"credits":120,"timeText":"2:08","creditsText":"120"}},{"index":2,"name":"VOID-KERN","palette":{"bg":"#020a05","grid":"#0d2e18","accent":"#4dff88","accent2":"#ff3b4d"},"unlocked":true,"selected":false,"cleared":false,"bossName":"VOID-HERZ","isNew":false,"heatMax":7,"lockText":null,"best":{"time":0,"credits":0,"timeText":"0:00","creditsText":"0"}},{"index":3,"name":"ION-STURM","palette":{"bg":"#030818","grid":"#102a63","accent":"#4d8dff","accent2":"#e9f1ff","theme":"storm"},"unlocked":false,"selected":false,"cleared":false,"bossName":"TEMPEST","isNew":true,"heatMax":10,"lockText":"Besiege VOID-HERZ","best":{"time":0,"credits":0,"timeText":"0:00","creditsText":"0"}}],"shopBadge":23,"boost":null,"version":"2.2.0","daily":{"title":"DAILY 09.12.","day":"2026-12-09","characterId":"vex","characterName":"VEX","characterColor":"#3ef6ff","zoneIndex":2,"zoneName":"VOID-KERN","zoneColor":"#4dff88","endsInMs":43200000,"endsInText":"12:00 h","best":0,"bestText":"0","played":false,"attempts":0,"rewardAvailable":true,"rewardText":"330 Credits + 80 Pass-XP","tries":{"max":3,"used":0,"left":3,"text":"Versuche heute: 3 von 3"}},"login":{"claimable":true,"dayInCycle":1},"missions":{"done":0,"total":3,"badge":3},"mining":{"amount":0,"amountText":"0","pct":0,"full":false,"rate":30,"rateText":"30 Credits/h","capacity":240,"capacityText":"240","fullInMs":28799000,"fullInText":"voll in 7:59 h","paused":false},"pass":{"season":2,"tier":0,"maxTier":30,"pct":0,"claimable":0,"premium":false,"maxed":false,"theme":{"index":1,"name":"Tiefsee"}},"collectionPct":0,"collectionBadge":0,"achievements":{"unlocked":1,"total":51,"badge":1},"offer":null,"relic":{"id":null,"name":"Kein Relikt","icon":"close","color":"#8a96b8","note":""},"weekly":{"played":false,"tier":0}};
const PIN = {
  rich: '552ac2d79f103189dd6ff7a9471851dc5aef747a99426d40e97647f6aa0fdb80',
  plain: 'dbfdc1b9b665adb6f8119e478ec042c211184e255b4fa12b796f2f0f2a20de27',
};
/** Every handler a screen may take (onX) as a no-op, taps count at once – but the ones in `skip`. */
const everyHandler = (skip = []) => new Proxy({}, { get: (o, k) => (k === 'armMs' ? 0 : typeof k === 'string' && /^on[A-Z]/.test(k) && !skip.includes(k) ? noop : undefined) });
const sha = (s) => createHash('sha256').update(s).digest('hex');

function menuHtml(model, { landscape = false, update = false, handlers = everyHandler() } = {}) {
  clock = 1000;
  const pg = page(landscape);
  pg.ui.showMenu(model, handlers);
  dom.flushFrames();
  if (update) {
    pg.ui.updateMenu(model);
    dom.flushFrames();
  }
  const menu = pg.$('.vr-menu');
  return menu.className + '\n' + menu.innerHTML;
}

test('menu 2.2 A: without the abyss the menu is byte for byte the one of the screens before (pinned) – also with an open abyss but no onAbyss', () => {
  const rich = { ...PIN_MODEL };
  assert.ok(!('abyss' in rich));
  const html = menuHtml(rich);
  assert.equal(sha(html), PIN.rich, `the menu without the abyss changed (sha ${sha(html)}, ${html.length} characters)`);
  assert.equal(menuHtml({ ...rich, abyss: null }), html, 'abyss: null');
  assert.equal(menuHtml(rich, { landscape: true }), html, 'landscape draws the same HTML');
  assert.equal(menuHtml(rich, { update: true }), html, 'after updateMenu');
  const plain = { ...rich, relic: null, login: { claimable: false }, offer: null, mining: null };
  const plainHtml = menuHtml(plain);
  assert.equal(sha(plainHtml), PIN.plain, `the plain menu changed (sha ${sha(plainHtml)})`);
  // the abyss open, but an engine without onAbyss: no tile – the same HTML as without the model
  const tile = V.menuModel(opened(DEEP), NOW).abyss;
  assert.equal(tile.best, 14);
  assert.equal(menuHtml({ ...rich, abyss: tile }, { handlers: everyHandler(['onAbyss']) }), html, 'no onAbyss: no tile');
  assert.equal(menuHtml({ ...rich, abyss: { ...tile, selected: true } }, { handlers: everyHandler(['onAbyss']) }), html, 'no onAbyss: a chosen abyss changes nothing');
  // with onAbyss only the zone block changes: the tile after the zones and has-abyss (the pin's counter-check)
  const withTile = menuHtml({ ...rich, abyss: tile });
  assert.notEqual(withTile, html);
  const at = withTile.indexOf('<button type="button" class="vr-abyss is-5');
  const end = withTile.indexOf('</button>', at) + '</button>'.length;
  assert.ok(at > 0 && end > at);
  assert.equal(withTile.slice(0, at).replace('class="vr-zones is-4 has-abyss"', 'class="vr-zones is-4"') + withTile.slice(end), html, 'nothing else changed');
});

// --- menu: the tile -----------------------------------------------------------------------------------------------------

test('menu 2.2 A: the DER ABGRUND tile after the four zones – before the first descent, with its best depth, title, frame and next title', () => {
  const pg = page();
  // TEMPEST beaten, no descent yet: 'NEU', the invitation and the depth of the first title
  pg.ui.showMenu(V.menuModel(opened(), NOW), menuOpts(pg));
  const zones = pg.$('.vr-zones');
  assert.equal(zones.className, 'vr-zones is-4 has-abyss');
  const kids = [...zones.children];
  assert.equal(kids.length, CONFIG.zones.length + 1, 'the four zones and the tile');
  assert.deepEqual(kids.slice(0, 4).map((b) => b.getAttribute('data-zone')), ['0', '1', '2', '3']);
  let tile = kids[4];
  assert.ok(tile === pg.$('.vr-abyss'), 'the fifth child is the tile');
  assert.equal(tile.localName, 'button');
  assert.deepEqual([tile.getAttribute('type'), tile.getAttribute('data-act'), tile.getAttribute('aria-pressed'), tile.hasAttribute('data-zone')], ['button', 'abyss', 'false', false]);
  assert.equal(tile.className, 'vr-abyss is-5 is-new');
  assert.equal(tile.querySelector('.vr-abyss-k').textContent, 'ENDLOS');
  assert.equal(tile.querySelector('.vr-abyss-name').textContent, 'DER ABGRUND');
  assert.equal(tile.querySelector('.vr-abyss-new').textContent, 'NEU');
  assert.ok(!tile.querySelector('.vr-abyss-title'), 'no title before depth 5');
  assert.equal(tile.querySelector('.vr-abyss-best.is-desc').textContent, 'Endlos – wie tief kommst du?');
  assert.equal(tile.querySelector('.vr-abyss-next').textContent, 'Nächster Titel bei Tiefe 5');
  assert.equal(tile.getAttribute('aria-label'), 'DER ABGRUND: Endlos – wie tief kommst du?, Nächster Titel bei Tiefe 5, neu');
  assert.equal(tile.getAttribute('style'), '--z:#b06bff;--z-rgb:176, 107, 255;--z2:#c6ff4d;--z2-rgb:198, 255, 77', 'the palette of CONFIG.abyss.zone');
  assert.ok(zones.nextElementSibling === pg.$('.vr-menu-relic'), 'the RELIKT slot still follows the zone block');

  // depth 14 in 31:20 after five runs: silver, 'Tiefgänger', the next title at 15 – no 'NEU'
  pg.ui.updateMenu(V.menuModel(opened(DEEP), NOW));
  tile = pg.$('.vr-abyss');
  assert.equal(tile.className, 'vr-abyss is-5 fr-silver');
  assert.ok(!tile.querySelector('.vr-abyss-new'));
  assert.equal(tile.querySelector('.vr-abyss-best b').textContent, 'Beste Tiefe 14');
  assert.equal(tile.querySelector('.vr-abyss-best small').textContent, '31:20');
  assert.ok(tile.querySelector('.vr-abyss-best small svg.i-clock'));
  assert.equal(tile.querySelector('.vr-abyss-title').textContent, 'Tiefgänger');
  assert.ok(tile.querySelector('.vr-abyss-title svg.i-medal'));
  assert.equal(tile.querySelector('.vr-abyss-next').textContent, 'Nächster Titel bei Tiefe 15');
  assert.equal(tile.getAttribute('aria-label'), 'DER ABGRUND: Beste Tiefe 14, 31:20, Titel „Tiefgänger“, Nächster Titel bei Tiefe 15');

  // depth 22: the master frame and the last title – no next title (depth 25 brings a skin, not a title)
  pg.ui.updateMenu(V.menuModel(opened({ best: 22, time: 3725, runs: 9 }), NOW));
  tile = pg.$('.vr-abyss');
  assert.equal(tile.className, 'vr-abyss is-5 fr-master');
  assert.equal(tile.querySelector('.vr-abyss-title').textContent, 'Abgrundläufer');
  assert.ok(!tile.querySelector('.vr-abyss-next'));
  assert.equal(tile.querySelector('.vr-abyss-best small').textContent, '62:05');

  // the frame of the best depth (CONFIG.abyss.frames)
  for (const [best, frame] of [[1, ''], [4, ''], [5, 'bronze'], [9, 'bronze'], [10, 'silver'], [15, 'gold'], [19, 'gold'], [20, 'master'], [31, 'master']]) {
    pg.ui.updateMenu(V.menuModel(opened({ best, time: 60 * best, runs: 3 }), NOW));
    assert.equal(pg.$('.vr-abyss').className, 'vr-abyss is-5' + (frame ? ' fr-' + frame : ''), `depth ${best}`);
  }
  // the builder alone: '' without a model, the texts escaped
  assert.equal(abyssTileHtml(null), '');
  const odd = abyssTileHtml(M.normAbyssMenu({ name: '<b>x</b>', best: 3, bestText: 'a<b', title: '"t"' }));
  assert.match(odd, /<span class="vr-abyss-name">&lt;b&gt;x&lt;\/b&gt;<\/span>/);
  assert.match(odd, /<b>a&lt;b<\/b>/);
  assert.ok(!/undefined|NaN/.test(odd));
});

test('menu 2.2 A: chosen – no zone tile looks selected, the heat chip says "Heat gilt hier nicht" and keeps its number, the RELIKT field "Im Abgrund ohne Relikt"; START plays', () => {
  const pg = page();
  const p = opened(DEEP, (q) => {
    q.selected.abyss = true;
  });
  const model = V.menuModel(p, NOW);
  assert.equal(model.zones.findIndex((z) => z.selected), 3, 'the zone stays selected underneath');
  pg.ui.showMenu(model, menuOpts(pg));
  const tile = pg.$('.vr-abyss');
  assert.ok(tile, 'the tile');
  assert.equal(tile.className, 'vr-abyss is-5 is-selected fr-silver');
  assert.equal(tile.getAttribute('aria-pressed'), 'true');
  assert.equal(pg.$$('.vr-zone.is-selected').length, 0, 'no zone looks selected');
  assert.deepEqual(pg.$$('.vr-zone').map((z) => z.getAttribute('aria-pressed')), ['false', 'false', 'false', 'false']);
  const chip = pg.$('.vr-heatchip');
  assert.equal(chip.className, 'vr-heatchip is-off');
  assert.equal(chip.querySelector('.vr-heatchip-txt b').textContent, 'HEAT 6', 'the heat as it is – an abyss run leaves it');
  assert.equal(chip.querySelector('.vr-heatchip-txt > small').textContent, 'Heat gilt hier nicht');
  assert.deepEqual([chip.getAttribute('title'), chip.getAttribute('aria-label')], ['Heat gilt hier nicht', 'Heat 6 – Heat gilt hier nicht']);
  const field = pg.$('.vr-relic-field');
  assert.equal(field.className, 'vr-relic-field is-off');
  assert.equal(field.querySelector('.vr-relic-v small').textContent, 'Im Abgrund ohne Relikt');
  assert.equal(field.getAttribute('aria-label'), 'Relikt: Kein Relikt, Im Abgrund ohne Relikt');
  // a worn relic keeps its colour class, the note says it waits
  assert.match(relicFieldHtml(M.normRelicField({ id: 'glass', name: 'Glasherz', icon: 'heal', color: '#ff5c8a', note: '' }), true), /class="vr-relic-field is-on is-off"[^>]*aria-label="Relikt: Glasherz, Im Abgrund ohne Relikt"/);
  assert.doesNotMatch(relicFieldHtml(M.normRelicField({ id: 'glass', name: 'Glasherz', icon: 'heal', color: '#ff5c8a', note: '' })), /is-off|Abgrund/);
  // START plays (main.js starts the abyss while it is chosen)
  const start = pg.$('.vr-btn-start');
  assert.ok(!start.classList.contains('is-disabled'));
  pg.tap(start);
  assert.deepEqual(pg.calls.splice(0), [['start', { characterId: 'vex', zoneIndex: 3 }]]);
});

test('menu 2.2 A: a tap on the tile → onAbyss(true) at once (tap), again → onAbyss(false); a zone tap leaves the abyss – also on the zone selected underneath; a locked zone shakes', async () => {
  const pg = page();
  const p = opened(DEEP);
  pg.ui.showMenu(V.menuModel(p, NOW), menuOpts(pg));
  await pg.heard();
  const zone3 = () => pg.$('[data-zone="3"]');
  pg.tap('.vr-abyss');
  assert.deepEqual(pg.calls.splice(0), [['abyss', true]]);
  assert.deepEqual(await pg.heard(), ['tap']);
  // shown at once – main.js's updateMenu confirms
  assert.ok(pg.$('.vr-abyss').classList.contains('is-selected'));
  assert.equal(pg.$$('.vr-zone.is-selected').length, 0, 'no zone looks selected');
  assert.ok(pg.$('.vr-heatchip').classList.contains('is-off'));
  assert.ok(pg.$('.vr-relic-field').classList.contains('is-off'));
  p.selected.abyss = true;
  pg.ui.updateMenu(V.menuModel(p, NOW));
  assert.ok(pg.$('.vr-abyss').classList.contains('is-selected'));
  assert.equal(pg.$$('.vr-zone.is-selected').length, 0, 'no zone looks selected');

  // again: back to the zone underneath
  pg.tap('.vr-abyss');
  assert.deepEqual(pg.calls.splice(0), [['abyss', false]]);
  assert.deepEqual(await pg.heard(), ['tap']);
  assert.ok(!pg.$('.vr-abyss').classList.contains('is-selected'));
  assert.equal(pg.$('.vr-abyss').getAttribute('aria-pressed'), 'false');
  assert.ok(zone3().classList.contains('is-selected'));
  assert.equal(pg.$('.vr-heatchip').className, 'vr-heatchip');
  assert.ok(!pg.$('.vr-relic-field').classList.contains('is-off'));
  p.selected.abyss = false;
  pg.ui.updateMenu(V.menuModel(p, NOW));

  // chosen again, then a tap on the zone that stayed selected underneath: onZone(3) – it leaves the abyss
  p.selected.abyss = true;
  pg.ui.updateMenu(V.menuModel(p, NOW));
  assert.ok(!zone3().classList.contains('is-selected'));
  pg.tap(zone3());
  assert.deepEqual(pg.calls.splice(0), [['zone', 3]]);
  assert.deepEqual(await pg.heard(), ['tap']);
  assert.ok(zone3().classList.contains('is-selected'));
  assert.ok(!pg.$('.vr-abyss').classList.contains('is-selected'));
  assert.ok(!pg.$('.vr-heatchip').classList.contains('is-off'));
  p.selected.abyss = false;
  pg.ui.updateMenu(V.menuModel(p, NOW));
  // without the abyss a tap on the selected zone does nothing, as before
  pg.tap(zone3());
  assert.deepEqual(pg.calls.splice(0), []);
  // another zone while chosen: that zone
  p.selected.abyss = true;
  pg.ui.updateMenu(V.menuModel(p, NOW));
  pg.tap('[data-zone="1"]');
  assert.deepEqual(pg.calls.splice(0), [['zone', 1]]);
  assert.ok(pg.$('[data-zone="1"]').classList.contains('is-selected'));
  assert.ok(!pg.$('.vr-abyss').classList.contains('is-selected'));
  await pg.heard();

  // a locked zone (only a hand-made model has one beside the open abyss – the rule holds anyway): it shakes, the abyss stays
  const m = V.menuModel(p, NOW);
  m.zones = m.zones.map((z, i) => (i === 2 ? { ...z, unlocked: false, lockText: 'Besiege X' } : z));
  pg.ui.updateMenu(m);
  assert.ok(pg.$('.vr-abyss').classList.contains('is-selected'));
  pg.tap('[data-zone="2"]');
  assert.deepEqual(pg.calls.splice(0), []);
  assert.deepEqual(await pg.heard(), ['error']);
  assert.ok(pg.$('.vr-abyss').classList.contains('is-selected'), 'a locked zone never leaves the abyss');
});

test('menu 2.2 A: refused – onAbyss returns the choice that holds and no update came: the tile goes back; an update inside onAbyss wins; no answer keeps the tap', async () => {
  const pg = page();
  const p = opened(DEEP);
  let mode = 'refuse';
  const onAbyss = (on) => {
    pg.calls.push(['abyss', on]);
    if (mode === 'refuse') return !on;
    if (mode === 'update') {
      p.selected.abyss = on; // main.js select('abyss') → refreshMenus: updateMenu before it returns
      pg.ui.updateMenu(V.menuModel(p, NOW));
      return on;
    }
    return undefined;
  };
  pg.ui.showMenu(V.menuModel(p, NOW), menuOpts(pg, { onAbyss }));
  pg.tap('.vr-abyss');
  assert.deepEqual(pg.calls.splice(0), [['abyss', true]]);
  assert.ok(!pg.$('.vr-abyss').classList.contains('is-selected'), 'refused: back');
  assert.ok(pg.$('[data-zone="3"]').classList.contains('is-selected'));
  assert.equal(pg.$('.vr-heatchip').className, 'vr-heatchip');
  mode = 'update';
  pg.tap('.vr-abyss');
  assert.deepEqual(pg.calls.splice(0), [['abyss', true]]);
  assert.ok(pg.$('.vr-abyss').classList.contains('is-selected'), 'confirmed inside onAbyss');
  assert.ok(pg.$('.vr-heatchip').classList.contains('is-off'));
  mode = 'silent';
  pg.tap('.vr-abyss');
  assert.deepEqual(pg.calls.splice(0), [['abyss', false]]);
  assert.ok(!pg.$('.vr-abyss').classList.contains('is-selected'), 'no answer: the tap holds until updateMenu');
});

test('menu 2.2 A: the tile comes with the unlock and goes – has-abyss follows, the open menu refits each time and only then', () => {
  const raf = globalThis.requestAnimationFrame;
  let frames = 0;
  globalThis.requestAnimationFrame = (fn) => {
    frames++;
    return raf(fn);
  };
  try {
    const pg = page();
    const closed = opened({}, (q) => {
      q.zoneBest[3].cleared = false;
    });
    assert.equal(V.menuModel(closed, NOW).abyss, null, 'TEMPEST not beaten: no tile');
    pg.ui.showMenu(V.menuModel(closed, NOW), menuOpts(pg));
    dom.flushFrames();
    assert.ok(!pg.$('.vr-abyss'));
    assert.equal(pg.$('.vr-zones').className, 'vr-zones is-4');
    let before = frames;
    pg.ui.updateMenu(V.menuModel(closed, NOW));
    assert.equal(frames, before, 'nothing changed: no refit');
    pg.ui.updateMenu(V.menuModel(opened(), NOW));
    assert.ok(pg.$('.vr-abyss'));
    assert.equal(pg.$('.vr-zones').className, 'vr-zones is-4 has-abyss');
    assert.ok(frames > before, 'the tile came: the menu refits');
    dom.flushFrames();
    before = frames;
    pg.ui.updateMenu(V.menuModel(opened(), NOW));
    assert.equal(frames, before, 'the same tile again: no refit');
    pg.ui.updateMenu(V.menuModel(closed, NOW));
    assert.ok(!pg.$('.vr-abyss'));
    assert.equal(pg.$('.vr-zones').className, 'vr-zones is-4', 'has-abyss went with it');
    assert.ok(frames > before, 'the tile went: the menu refits');
  } finally {
    globalThis.requestAnimationFrame = raf;
  }
});

// --- results ------------------------------------------------------------------------------------------------------------

const SUMMARY = {
  outcome: 'dead', time: 1715, kills: 4210, level: 41, credits: 600, creditsKept: 180, retention: 0.3, heat: 0, bestCombo: 61, damageDealt: 912345,
  zoneIndex: 3, characterId: 'vex', seed: 'abyss', daily: false, weapons: [{ id: 'plasma', level: 5, evolved: true }], passives: {}, evolutions: [],
  enemyKills: { glitch: 3000 }, miniBossKills: 4, bossKilled: false,
};
// heat stays in the abyss: a reward with heatBefore = heatAfter, which other runs show as 'Heat bleibt 6'
const REWARD = { credits: 180, balance: 2180, balanceBefore: 2000, heatBefore: 6, heatAfter: 6, records: [], duplicate: false };
const FELL = { depth: 14, time: 1715, exited: false, best: 20, isBest: false, frame: 'master', title: 'Abgrundläufer', next: null, capHit: false, cap: 600, prevBest: 20 };
const EXIT = { depth: 14, time: 1880, exited: true, best: 14, isBest: true, frame: 'silver', title: 'Tiefgänger', next: 15, capHit: true, cap: 600, prevBest: 9 };
const resultsOpts = (abyss, extra = {}) => ({ onRestart: noop, onMenu: noop, onDouble: noop, doubleAvailable: true, reward: REWARD, abyssRun: true, abyss: V.abyssResultModel(abyss), ...extra });

test('results 2.2 A: the abyss card – fallen at depth 14 below the best 20: headline, depth and time, the best, title and frame; kicker, sub line and buttons', () => {
  const pg = page();
  pg.ui.showResults(SUMMARY, resultsOpts(FELL, { relic: V.relicMarkModel({ relic: 'glass' }) }));
  assert.equal(pg.$('.vr-res-kicker').textContent, 'DER ABGRUND · TIEFE 14');
  assert.ok(pg.$('.vr-res-kicker .vr-abyss-kicker'));
  assert.equal(pg.$('.vr-res-kicker').className, 'vr-res-kicker', 'no relic mark – the abyss is played without one');
  assert.equal(pg.$('.vr-res-sub').textContent, 'VEX', 'no zone (the abyss plays on ION-STURM’s ground), no heat');
  const card = pg.$('.vr-rd.is-abyss');
  assert.equal(card.className, 'vr-rd is-abyss fr-master');
  assert.equal(card.getAttribute('data-depth'), '14');
  assert.equal(card.querySelector('.vr-rd-top').textContent, 'Gefallen in Tiefe 14');
  assert.ok(card.querySelector('.vr-rd-top svg.i-arrowDown'), 'the down arrow');
  assert.ok(!card.querySelector('.vr-rd-new'));
  assert.equal(card.querySelector('.vr-rd-score').textContent, 'Tiefe 14');
  assert.equal(card.querySelector('.vr-rd-meta').textContent, '28:35·Beste Tiefe 20');
  assert.deepEqual([...card.querySelectorAll('.vr-rab-lines li')].map((li) => [li.className, li.textContent]), [
    ['vr-rab-title', 'Titel „Abgrundläufer“'],
    ['vr-rab-frame fr-master', 'Animierter Meister-Rahmen'],
  ]);
  // no heat change in an abyss run; the balance stays, the card right after it, before everything else
  assert.ok(!pg.$('.vr-rw-heat'));
  assert.ok(pg.$('.vr-reward .vr-rw-bal'));
  assert.ok(pg.$('.vr-reward').nextElementSibling === card, 'the card right after the balance');
  // the buttons as after every run
  assert.deepEqual(pg.$$('[data-act="double"], [data-act="restart"], [data-act="menu"]').map((b) => b.getAttribute('data-act')).sort(), ['double', 'menu', 'restart']);
});

test('results 2.2 A: a goal that comes with the doubled credits stands after the abyss card – never between the balance and the card', () => {
  // tests/fake-dom.mjs has no insertAdjacentHTML (results.js refreshGoal uses 'afterend'): here, for this test only
  const proto = FakeElement.prototype;
  assert.ok(!Object.hasOwn(proto, 'insertAdjacentHTML'), 'the fake DOM grew its own – drop this stand-in');
  proto.insertAdjacentHTML = function (where, html) {
    assert.equal(where, 'afterend');
    const box = this.ownerDocument.createElement('div');
    box.innerHTML = html;
    const ref = this.nextSibling;
    for (const n of [...box.childNodes]) this.parentNode.insertBefore(n, ref);
  };
  try {
    const pg = page();
    pg.ui.showResults(SUMMARY, resultsOpts(FELL)); // no menu or shop seen yet: no goal
    assert.ok(!pg.$('.vr-goal'));
    pg.ui.updateShop(V.shopModel(opened(DEEP), undefined, NOW)); // the UI keeps the shop model it was handed (closed shop)
    pg.ui.updateResults({ ...REWARD, balance: REWARD.balance + 180 }); // CREDITS VERDOPPELN: the new balance
    const goal = pg.$('.vr-goal');
    assert.ok(goal, 'the goal with the new balance');
    const card = pg.$('.vr-rd.is-abyss');
    assert.ok(pg.$('.vr-reward').nextElementSibling === card, 'the card stays right after the balance');
    assert.ok(card.nextElementSibling === goal, 'the goal after the card');
  } finally {
    delete proto.insertAdjacentHTML;
  }
});

test('results 2.2 A: exited at a new best with the credit cap reached – the badge, the next title and the cap line; the cap only when reached', () => {
  const pg = page();
  pg.ui.showResults({ ...SUMMARY, outcome: 'extracted', time: 1880, creditsKept: 600 }, resultsOpts(EXIT));
  let card = pg.$('.vr-rd.is-abyss');
  assert.equal(card.className, 'vr-rd is-abyss is-best fr-silver is-exit');
  assert.equal(card.querySelector('.vr-rd-top > span').textContent, 'Ausgestiegen in Tiefe 14');
  assert.ok(card.querySelector('.vr-rd-top svg.i-portal'));
  assert.equal(card.querySelector('.vr-rd-new').textContent, 'Neue beste Tiefe!');
  assert.equal(card.querySelector('.vr-rd-meta').textContent, '31:20', 'a new best: no second best depth beside it');
  assert.deepEqual([...card.querySelectorAll('.vr-rab-lines li')].map((li) => [li.className, li.textContent]), [
    ['vr-rab-title', 'Titel „Tiefgänger“'],
    ['vr-rab-frame fr-silver', 'Kartenrahmen Silber'],
    ['vr-rab-next', 'Nächster Titel bei Tiefe 15'],
    ['vr-rab-cap', 'Credit-Grenze erreicht (600)'],
  ]);
  assert.ok(card.querySelector('.vr-rab-cap svg.i-credits'));
  assert.equal(pg.$('.vr-res-kicker').textContent, 'DER ABGRUND · TIEFE 14');
  assert.ok(!pg.$('.vr-rw-heat'));
  // below the cap: no cap line
  const pg2 = page();
  pg2.ui.showResults(SUMMARY, resultsOpts({ ...EXIT, capHit: false }));
  card = pg2.$('.vr-rd.is-abyss');
  assert.ok(!card.querySelector('.vr-rab-cap'));
  assert.ok(!/Credit-Grenze/.test(card.textContent));
  // the builder alone: '' without a card; the texts escaped
  assert.equal(abyssCardHtml(null), '');
  assert.ok(!/undefined|NaN/.test(abyssCardHtml(M.normAbyssResult({ depth: 3 }))));
  assert.match(abyssCardHtml(M.normAbyssResult({ depth: 3, headline: '<i>x</i>' })), /&lt;i&gt;x&lt;\/i&gt;/);
});

test('results 2.2 A: an abyss run without a card (a broken depth, a run booked before) – no card, no heat change, kicker DER ABGRUND, no crash; other runs as before', () => {
  for (const abyss of [null, undefined, 'x', 7, {}, { depth: 0 }, { depth: 2.5 }, { depth: '14' }]) {
    const pg = page();
    pg.ui.showResults(SUMMARY, { onRestart: noop, onMenu: noop, reward: REWARD, abyssRun: true, abyss });
    const what = JSON.stringify(abyss) ?? 'undefined';
    assert.ok(!pg.$('.vr-rd.is-abyss'), what);
    assert.ok(!pg.$('.vr-rw-heat'), what + ': no heat change');
    assert.equal(pg.$('.vr-res-kicker').textContent, 'DER ABGRUND', what);
    assert.equal(pg.$('.vr-res-sub').textContent, 'VEX', what);
    assert.ok(!/undefined|NaN/.test(pg.$('.vr-results').innerHTML), what);
    assert.ok(pg.$('[data-act="restart"]') && pg.$('[data-act="menu"]'), what);
  }
  // a run of a zone: the heat change, the zone, RUN BEENDET – as before
  const pg = page();
  pg.ui.showResults({ ...SUMMARY, heat: 6 }, { onRestart: noop, onMenu: noop, reward: REWARD });
  assert.ok(pg.$('.vr-rw-heat.is-same'));
  assert.equal(pg.$('.vr-res-kicker').textContent, 'RUN BEENDET');
  assert.equal(pg.$('.vr-res-sub').textContent, 'ION-STURM·VEX·HEAT 6');
  assert.ok(!pg.$('.vr-rd.is-abyss'));
  // a daily stays a daily, whatever the options say
  const daily = page();
  daily.ui.showResults({ ...SUMMARY, daily: true }, { onRestart: noop, onMenu: noop, reward: REWARD, abyssRun: true, abyss: V.abyssResultModel(FELL) });
  assert.ok(!daily.$('.vr-rd.is-abyss'));
  assert.equal(daily.$('.vr-res-kicker').textContent, 'DAILY CHALLENGE');
});

// --- pause --------------------------------------------------------------------------------------------------------------

const SETTINGS = { music: true, sfx: true, vibration: false, control: 'fixed', showFps: false, orientation: 'landscape' };
const pauseOpts = (extra = {}) => ({ onResume: noop, onRestart: noop, onQuit: noop, onSetting: noop, ...extra });

test('pause 2.2 A: DER ABGRUND · TIEFE 7 with the best depth, WÄCHTER while the warden is due, is-ahead deeper than ever; without it the pause as before', () => {
  let pg = page();
  pg.ui.showPause(SETTINGS, pauseOpts({ abyss: { depth: 7, warden: false, best: 14 } }));
  let line = pg.$('.vr-pause-abyss');
  assert.equal(line.className, 'vr-pause-abyss');
  assert.ok(line.querySelector('svg.i-arrowDown'), 'the down arrow');
  assert.deepEqual([...line.children].filter((c) => c.localName === 'span').map((c) => c.textContent), ['DER ABGRUND · TIEFE 7', 'Beste Tiefe 14']);
  assert.ok(!line.querySelector('.vr-pause-warden'));

  pg = page();
  pg.ui.showPause(SETTINGS, pauseOpts({ abyss: { depth: 5, warden: true, best: 14 } }));
  line = pg.$('.vr-pause-abyss');
  assert.equal(line.className, 'vr-pause-abyss is-warden');
  assert.equal(line.querySelector('.vr-pause-warden').textContent, 'WÄCHTER');

  pg = page();
  pg.ui.showPause(SETTINGS, pauseOpts({ abyss: { depth: 16, warden: false, best: 14 } }));
  assert.equal(pg.$('.vr-pause-abyss').className, 'vr-pause-abyss is-ahead');
  pg = page();
  pg.ui.showPause(SETTINGS, pauseOpts({ abyss: { depth: 1, warden: false, best: 0 } }));
  assert.equal(pg.$('.vr-pause-abyss').textContent, 'DER ABGRUND · TIEFE 1', 'the first descent: no best yet');

  // no abyss (or garbage): the pause as before
  const plain = page();
  plain.ui.showPause(SETTINGS, pauseOpts());
  const html = plain.$('.vr-pause').innerHTML;
  assert.ok(!plain.$('.vr-pause-abyss'));
  for (const abyss of [null, 'x', {}, { depth: 0 }, { depth: -3, warden: true }]) {
    const q = page();
    q.ui.showPause(SETTINGS, pauseOpts({ abyss }));
    assert.equal(q.$('.vr-pause').innerHTML, html, JSON.stringify(abyss));
  }
});

// --- the boss banner (lead) -----------------------------------------------------------------------------------------------

test('banner 2.2 A (lead, QA B2): the warden’s kicker takes the place of the warning line – escaped like the name and the title; without one the kind’s own kicker', () => {
  const hostile = '<img src=x onerror=alert(1)>ACHTUNG – WÄCHTER';
  const pg = page();
  pg.ui.showBossBanner('<i>OVERSEER</i>', 2, '<b>Tiefe 5</b>', hostile);
  const ban = pg.$('.vr-bossban');
  assert.ok(ban, 'the banner is up');
  assert.equal(pg.$$('.vr-bossban img').length, 0, 'no element out of the kicker');
  assert.equal(pg.$('.vr-bossban-kicker span').textContent, hostile, 'the kicker as text – one warning line');
  assert.equal(pg.$('.vr-bossban-name b').textContent, '<i>OVERSEER</i>', 'the name as text');
  assert.equal(pg.$$('.vr-bossban-name i').length, 0);
  assert.equal(pg.$('.vr-bossban-sub').textContent, '<b>Tiefe 5</b>', 'the title as text');
  for (const [kind, kicker] of [[2, 'ACHTUNG – ZONEN-BOSS'], [1, 'ACHTUNG – MINI-BOSS']]) {
    const q = page();
    q.ui.showBossBanner('OVERSEER', kind, '');
    assert.equal(q.$('.vr-bossban-kicker span').textContent, kicker, 'kind ' + kind + ' without a kicker');
  }
});

test('HUD 2.2 A (lead): the boss bar names the warden – WÄCHTER when its bar comes up at the open gate, kept until the bar goes; a zone-kind boss outside a gate ZONEN-BOSS, a mini MINI-BOSS', () => {
  const pg = page();
  pg.ui.hud.show();
  const base = {
    state: 'playing', time: 610, level: 20, xp: 23, xpToNext: 40, pendingLevelUps: 0, kills: 4000, credits: 600, heat: 0,
    combo: { count: 3, timer: 1.6, best: 31 }, player: { x: 0, y: 0, r: 13, hp: 250, maxHp: 250, alive: true },
    weapons: [{ id: 'plasma', level: 2, evolved: false }], passives: {}, rerolls: 2, retention: 0.3, nextPortalAt: 0, portal: null, bossBar: null,
    abilities: { nova: { cd: 2, max: 10, level: 1 }, dash: { cd: 0, max: 8, level: 1 }, storm: { cd: 5, max: 20, level: 1 } },
  };
  const boss = { name: 'OVERSEER', title: 'Zonen-Boss', kind: 2, hp: 17200, maxHp: 26000, phase: 0, color: '#ff3df2', accent: '#3ef6ff' };
  const kind = () => pg.$('.vr-bb-kind').textContent;
  pg.ui.hud.update({ ...base, abyss: { depth: 5, gate: 1, clock: 600 }, bossBar: boss });
  assert.equal(kind(), 'WÄCHTER', 'the depth boss at its gate');
  assert.equal(pg.$('.vr-bb-name').textContent, 'OVERSEER');
  // a kill late in a step (a hazard after updateBosses) closes the gate a frame before the bar goes: no ZONEN-BOSS flash
  pg.ui.hud.update({ ...base, abyss: { depth: 6, gate: 0, clock: 600 }, bossBar: { ...boss, hp: 0 } });
  assert.equal(kind(), 'WÄCHTER', 'kept until its bar goes');
  pg.ui.hud.update({ ...base, abyss: { depth: 6, gate: 0, clock: 601 }, bossBar: null });
  pg.ui.hud.update({ ...base, abyss: { depth: 6, gate: 0, clock: 602 }, bossBar: boss });
  assert.equal(kind(), 'ZONEN-BOSS', 'a zone-kind boss outside a gate (a cheat in a test run)');
  pg.ui.hud.update({ ...base, abyss: null, bossBar: null });
  pg.ui.hud.update({ ...base, abyss: null, bossBar: boss });
  assert.equal(kind(), 'ZONEN-BOSS', 'a zone run’s boss');
  pg.ui.hud.update({ ...base, abyss: { depth: 5, gate: 1, clock: 600 }, bossBar: { ...boss, name: 'JÄGER', kind: 1 } });
  assert.equal(kind(), 'MINI-BOSS', 'a mini-boss at the gate stays a mini-boss');
});

// --- ranking ------------------------------------------------------------------------------------------------------------

const BOARDS = [
  { id: 'alltime', label: 'ALLZEIT', note: 'Mit deinen Upgrades, Runnern und Waffen' },
  { id: 'daily-2026-12-09', label: 'DAILY HEUTE', note: 'Fair: gleiche Welt für alle, ohne Shop-Boni' },
  { id: 'weekly-2026-12-07', label: 'WOCHE', note: 'Fair: die ganze Woche gleiche Welt für alle, ohne Shop-Boni' },
  { id: 'abyss', label: 'ABGRUND', note: 'Beste Tiefe – mit deinen Upgrades' },
];
const ROWS = [
  { rank: 1, name: 'ALPHA', characterId: 'nova', zoneIndex: 3, score: 22003725, abyss: { depth: 22, time: 3725, frame: 'master' } },
  { rank: 2, name: 'BETA', characterId: 'krait', zoneIndex: 3, score: 14001880, abyss: { depth: 14, time: 1880, frame: 'silver' } },
  { rank: 3, name: 'ME', characterId: 'vex', zoneIndex: 3, score: 14001700, abyss: { depth: 14, time: 1700, frame: 'silver' } },
];
const ME = { name: 'ME', rank: 3, total: 120, best: 14001700, gapUp: 180, abyss: { depth: 14, time: 1880, frame: 'silver' } };
const rankingPage = (model) => {
  const pg = page();
  pg.ui.showRanking({ view: 'list', boards: BOARDS, ...model }, everyHandler());
  return pg;
};

test('ranking 2.2 A: four boards share the row in quarters (is-4), three in thirds as before; the ABGRUND note gets the info symbol', () => {
  let pg = rankingPage({ board: 'abyss', entries: [] });
  assert.equal(pg.$('.vr-rk-tabs').className, 'vr-rk-tabs is-4');
  assert.deepEqual(pg.$$('.vr-rk-tab').map((b) => [b.textContent, b.getAttribute('aria-selected')]), [['ALLZEIT', 'false'], ['DAILY HEUTE', 'false'], ['WOCHE', 'false'], ['ABGRUND', 'true']]);
  const note = pg.$('.vr-rk-note');
  assert.ok(note.querySelector('svg.i-info'), 'not a fair board: the info symbol');
  assert.equal(note.textContent, 'Beste Tiefe – mit deinen Upgrades');
  // three boards (no week this week): thirds, as before
  pg = page();
  pg.ui.showRanking({ view: 'list', boards: [BOARDS[0], BOARDS[1], BOARDS[3]], board: 'abyss', entries: [] }, everyHandler());
  assert.equal(pg.$('.vr-rk-tabs').className, 'vr-rk-tabs is-3');
  // the daily keeps its check
  pg = rankingPage({ board: 'daily-2026-12-09', entries: [] });
  assert.ok(pg.$('.vr-rk-note svg.i-check'));
});

test('ranking 2.2 A: ABGRUND rows – the depth and its time in the frame of the depth instead of the points, no zone; the own line „Platz 3 von 120 · Tiefe 14 · 31:20"', () => {
  const pg = rankingPage({ board: 'abyss', entries: ROWS, me: ME });
  const rows = pg.$$('.vr-rk-row');
  assert.equal(rows.length, 3);
  assert.deepEqual(rows.map((r) => r.className), ['vr-rk-row is-abyss is-gold', 'vr-rk-row is-abyss is-silver', 'vr-rk-row is-abyss is-bronze is-me']);
  assert.deepEqual(rows.map((r) => [r.querySelector('.vr-rk-depth').className, r.querySelector('.vr-rk-depth').textContent]), [
    ['vr-rk-depth fr-master', 'Tiefe 22 · 62:05'],
    ['vr-rk-depth fr-silver', 'Tiefe 14 · 31:20'],
    ['vr-rk-depth fr-silver', 'Tiefe 14 · 28:20'],
  ]);
  assert.deepEqual(rows.map((r) => r.querySelector('.vr-rk-name small').textContent), ['NOVA', 'KRAIT', 'VEX'], 'the runner, no zone');
  assert.ok(!pg.$('.vr-rk-score'), 'no points');
  assert.ok(rows[0].querySelector('.vr-rk-rank svg.i-crown'));
  assert.equal(pg.$('.vr-rk-me small').textContent, 'Platz 3 von 120 · Tiefe 14 · 31:20', 'no points, no gap to the next place');
  // first place; an own row the app cannot read; no ranked run yet
  for (const [me, line] of [
    [{ ...ME, rank: 1 }, 'Platz 1 von 120 · Tiefe 14 · 31:20'],
    [{ ...ME, abyss: null }, 'Platz 3 von 120'],
    [{ ...ME, abyss: { depth: 'x' } }, 'Platz 3 von 120'],
    [{ name: 'ME', rank: 0, total: 120 }, 'Noch kein gewerteter Run'],
  ]) {
    const q = rankingPage({ board: 'abyss', entries: ROWS, me });
    assert.equal(q.$('.vr-rk-me small').textContent, line, JSON.stringify(me));
  }
  // ALLZEIT keeps its points and zones (main.js adds abyss parts only to the ABGRUND rows; any other board ignores them)
  const all = rankingPage({ board: 'alltime', entries: ROWS, me: ME });
  assert.equal(all.$$('.vr-rk-row.is-abyss').length, 0);
  assert.equal(all.$('.vr-rk-score').textContent, '22.003.725');
  assert.equal(all.$('.vr-rk-name small').textContent, 'NOVA · ION-STURM');
  assert.equal(all.$('.vr-rk-me small').textContent, 'Platz 3 von 120 · 14.001.700 Punkte · noch 180 bis Platz 2');
});

test('ranking 2.2 A: ABGRUND rows the app cannot read are left out – never "undefined", "NaN" or a raw score; all of them: the empty list', () => {
  const junk = [
    null,
    'x',
    7,
    { rank: 2, name: 'B', score: 14001880 },
    { rank: 3, name: 'C', score: 9, abyss: { depth: 'x' } },
    { rank: 4, name: 'D', abyss: { depth: 0, time: 5 } },
    { rank: 5, name: 'E', abyss: null },
    { rank: 6, name: 'F', abyss: 'deep' },
  ];
  const good = [
    { rank: 7, name: { x: 1 }, characterId: 'zz', abyss: { depth: 3, time: 'y', frame: 'diamond' } },
    { rank: 'z', name: 'G', abyss: { depth: 4, time: 65 } },
  ];
  const pg = rankingPage({ board: 'abyss', entries: [...junk, ...good], me: { name: 'G', rank: 9, total: 10, abyss: { depth: 4, time: 65 } } });
  const rows = pg.$$('.vr-rk-row');
  // lead (browser check): 'm:ss' like the tile and the results card – the HUD's '00:07' read differently on the board
  assert.deepEqual(rows.map((r) => r.querySelector('.vr-rk-depth').textContent), ['Tiefe 3 · 0:00', 'Tiefe 4 · 1:05']);
  assert.equal(pg.$('.vr-rk-me small').textContent, 'Platz 9 von 10 · Tiefe 4 · 1:05', 'the own line the same way');
  assert.deepEqual(rows.map((r) => r.querySelector('.vr-rk-depth').className), ['vr-rk-depth', 'vr-rk-depth'], 'an unknown frame: none');
  assert.deepEqual(rows.map((r) => r.querySelector('.vr-rk-rank b').textContent), ['7', '–']);
  assert.deepEqual(rows.map((r) => r.querySelector('.vr-rk-name b').textContent), ['', 'G']);
  assert.ok(rows[1].classList.contains('is-me'));
  const html = pg.$('.vr-rk-list').innerHTML;
  assert.ok(!/undefined|NaN|null|\[object/.test(html), html);
  assert.ok(!/14\.?001\.?880|14001880/.test(html), 'no raw score');
  // only junk: the empty list's text
  const empty = rankingPage({ board: 'abyss', entries: junk });
  assert.ok(!empty.$('.vr-rk-list'));
  assert.equal(empty.$('.vr-shop-empty').textContent, 'Noch keine Einträge – sei die oder der Erste!');
  // the builder alone
  for (const e of [...junk, undefined]) assert.equal(abyssRowHtml(e, false), '', JSON.stringify(e) ?? 'undefined');
});

// --- css ----------------------------------------------------------------------------------------------------------------

const LAND_SIZES = [{ w: 640, h: 360 }, { w: 740, h: 360 }, { w: 800, h: 360 }, { w: 844, h: 390 }];
const tracks = (v) => String(v).trim().split(/\s+(?![^(]*\))/);
const px = (el, prop, env) => toPx(valueOf(CSS, el, prop, env), env) ?? 0;
/** Width of one line in el's font (text-transform: uppercase applied). */
const lineWidth = (el, env, text) => {
  const f = fontOf(CSS, el, env);
  return textWidth(f.upper ? String(text).toUpperCase() : text, f);
};
const contentOf = (el, env, outer) => outer - px(el, 'padding-left', env) - px(el, 'padding-right', env) - px(el, 'border-left-width', env) - px(el, 'border-right-width', env);

/** The landscape zone block's columns: the right half of the menu (two minmax(0, …fr) halves) shared by its fr tracks. */
function zoneColumns(doc, env) {
  const scroller = doc.querySelector('.vr-menu-scroll');
  const inner = doc.querySelector('.vr-menu-in');
  const [left, right] = tracks(valueOf(CSS, inner, 'grid-template-columns', env)).map(parseTrack);
  assert.ok(left.min === 0 && right.min === 0 && left.max.fr > 0 && right.max.fr > 0);
  const width = Math.min(env.w - px(scroller, 'padding-left', env) - px(scroller, 'padding-right', env), px(inner, 'max-width', env));
  const half = ((width - px(inner, 'column-gap', env)) * right.max.fr) / (left.max.fr + right.max.fr);
  const zones = doc.querySelector('.vr-zones');
  const defs = tracks(valueOf(CSS, zones, 'grid-template-columns', env)).map(parseTrack);
  assert.ok(defs.every((d) => d.min === 0 && d.max.fr > 0), 'minmax(0, …fr) tracks: their widths do not depend on the content');
  const sum = defs.reduce((s, d) => s + d.max.fr, 0);
  const free = half - px(zones, 'column-gap', env) * (defs.length - 1);
  return defs.map((d) => (free * d.max.fr) / sum);
}

test('css 2.2 A: the tile\'s place – portrait a row across both zone columns, landscape the third column over both zone rows (size-contained: the zone block keeps its height)', () => {
  const port = page();
  port.ui.showMenu(V.menuModel(opened(DEEP), NOW), menuOpts(port));
  const P0 = { w: 360, h: 740 };
  const zones = port.$('.vr-zones');
  const tile = port.$('.vr-abyss');
  assert.ok(tile, 'the tile');
  assert.equal(valueOf(CSS, zones, 'grid-template-columns', P0), 'repeat(2, minmax(0, 1fr))', 'portrait: the 2 × 2 zones as before');
  assert.equal(valueOf(CSS, tile, 'grid-column', P0), '1 / -1');
  assert.equal(valueOf(CSS, tile, 'contain', P0), undefined, 'portrait: its own height (one slim row)');
  for (const q of ['.vr-abyss-name', '.vr-abyss-title > span', '.vr-abyss-next']) {
    const el = port.$(q);
    assert.equal(valueOf(CSS, el, 'white-space', P0), 'nowrap', q);
    assert.equal(valueOf(CSS, el, 'text-overflow', P0), 'ellipsis', q);
  }
  assert.equal(valueOf(CSS, port.$('.vr-abyss-best'), 'flex', P0), 'none', 'the best depth never gives way');
  assert.notEqual(valueOf(CSS, port.$('.vr-zone-check'), 'display', P0), 'none', 'portrait keeps the zones\' check');
  // the fit levels: less padding, then one line (name and best depth) – only in portrait
  port.$('.vr-menu').classList.add('is-tight', 'is-tighter');
  assert.equal(valueOf(CSS, tile, 'flex-direction', P0), 'row');
  for (const q of ['.vr-abyss-k', '.vr-abyss-title', '.vr-abyss-next']) assert.equal(valueOf(CSS, port.$(q), 'display', P0), 'none', q);

  const land = page(true);
  land.ui.showMenu(V.menuModel(opened(DEEP), NOW), menuOpts(land));
  land.$('.vr-menu').classList.add('is-tight', 'is-tighter');
  const lt = land.$('.vr-abyss');
  assert.ok(lt, 'the tile');
  for (const env of LAND_SIZES) {
    const at = `${env.w}×${env.h}`;
    assert.equal(tracks(valueOf(CSS, land.$('.vr-zones'), 'grid-template-columns', env)).length, 3, at);
    assert.deepEqual(['grid-column', 'grid-row', 'contain'].map((p) => valueOf(CSS, lt, p, env)), ['3', '1 / span 2', 'size'], at);
    assert.equal(valueOf(CSS, lt, 'overflow', env), 'hidden', at);
    assert.equal(valueOf(CSS, lt, 'flex-direction', env), 'column', `${at}: the portrait fit levels stay out of landscape`);
    assert.notEqual(valueOf(CSS, land.$('.vr-abyss-k'), 'display', env), 'none', at);
    for (const q of ['.vr-abyss-top', '.vr-abyss-sub', '.vr-abyss-best']) assert.equal(valueOf(CSS, land.$(q), 'flex-direction', env), 'column', `${at} ${q}`);
    for (const z of land.$$('.vr-zone')) {
      assert.equal(valueOf(CSS, z.querySelector('.vr-zone-name'), 'white-space', env), 'nowrap', `${at}: one line per zone name`);
      assert.equal(valueOf(CSS, z.querySelector('.vr-zone-name'), 'text-overflow', env), 'ellipsis', at);
      for (const q of ['.vr-zone-n', '.vr-zone-best']) assert.deepEqual(['white-space', 'flex-wrap', 'overflow'].map((p) => valueOf(CSS, z.querySelector(q), p, env)), ['nowrap', 'nowrap', 'hidden'], `${at} ${q}`);
      assert.equal(valueOf(CSS, z.querySelector('.vr-zone-check'), 'display', env), 'none', `${at}: every zone is cleared once the abyss is open`);
    }
    assert.equal(valueOf(CSS, land.$('.vr-abyss-next'), 'display', env) === 'none', env.w < 844, `${at}: the next title from 844 px`);
  }
  // without the tile the landscape zones are the 2 × 2 of before
  const before = page(true);
  before.ui.showMenu(V.menuModel(opened({}, (q) => (q.zoneBest[3].cleared = false)), NOW), menuOpts(before));
  assert.equal(valueOf(CSS, before.$('.vr-zones'), 'grid-template-columns', LAND_SIZES[0]), 'repeat(2, minmax(0, 1fr))');
  assert.equal(valueOf(CSS, before.$('.vr-zone-name'), 'white-space', LAND_SIZES[0]), undefined);
});

test('css 2.2 A: landscape 640 / 740 / 800 / 844 px – every zone tile keeps one line per part and the column its words, in German and English (Roboto bound)', () => {
  const en = (de) => {
    assert.ok(typeof EN[de] === 'string', 'English of ' + de);
    return EN[de];
  };
  const fill = (s, ...a) => s.replace(/\{(\d)\}/g, (m, i) => a[+i]);
  const titles = CONFIG.achievements.filter((a) => a.stat === 'abyssDepth' && a.reward && a.reward.title).map((a) => a.reward.title);
  assert.equal(titles.length, 4);
  const LANGS = {
    de: { zones: CONFIG.zones.map((z) => z.name), zone: 'ZONE 4', heat: 'bis 10', clock: '59:59', credits: '99.999', k: 'ENDLOS', name: 'DER ABGRUND', titles, best: 'Beste Tiefe 99', time: '99:59' },
    en: {
      zones: CONFIG.zones.map((z) => en(z.name)), zone: fill(en('ZONE {0}'), 4), heat: fill(en('bis {0}'), 10), clock: '59:59', credits: '99,999', k: en('ENDLOS'), name: en('DER ABGRUND'),
      titles: titles.map(en), best: fill(en('Beste Tiefe {0}'), 99), time: '99:59',
    },
  };
  const pg = page(true);
  pg.ui.showMenu(V.menuModel(opened(DEEP), NOW), menuOpts(pg));
  const zone = pg.$('[data-zone="3"]');
  const tile = pg.$('.vr-abyss');
  assert.ok(tile, 'the tile');
  const icon = (el, env) => px(el, 'font-size', env); // .vr-icon: 1em
  for (const env of LAND_SIZES) {
    const cols = zoneColumns(pg.doc, env);
    const room = contentOf(zone, env, cols[0]);
    const col = contentOf(tile, env, cols[2]);
    for (const [lang, L] of Object.entries(LANGS)) {
      const at = `${lang} ${env.w}×${env.h}`;
      // the zone tile: the name, the top line ('ZONE 4' and the heat cap; no check), the best time and credits
      for (const n of L.zones) {
        const w = lineWidth(zone.querySelector('.vr-zone-name'), env, n);
        assert.ok(w <= room + 0.01, `${at}: ${n} needs ${w.toFixed(1)} of ${room.toFixed(1)} px`);
      }
      const n = zone.querySelector('.vr-zone-n');
      const heat = zone.querySelector('.vr-zone-heat');
      const top = lineWidth(n, env, L.zone) + px(n, 'column-gap', env) + px(heat, 'padding-left', env) + icon(heat.querySelector('svg'), env) + px(heat, 'column-gap', env) + lineWidth(heat, env, L.heat);
      assert.ok(top <= room + 0.01, `${at}: the top line needs ${top.toFixed(1)} of ${room.toFixed(1)} px`);
      const best = zone.querySelector('.vr-zone-best');
      const [t1, t2] = best.querySelectorAll('span');
      const part = (s, text) => icon(s.querySelector('svg'), env) + px(s, 'column-gap', env) + lineWidth(s, env, text);
      const line = part(t1, L.clock) + px(best, 'column-gap', env) + part(t2, L.credits);
      assert.ok(line <= room + 0.01, `${at}: the best line needs ${line.toFixed(1)} of ${room.toFixed(1)} px`);
      // the column: ENDLOS, every word of the name and of the titles (beside the medal where it shows), the best depth, the time
      const k = lineWidth(tile.querySelector('.vr-abyss-k'), env, L.k);
      assert.ok(k <= col + 0.01, `${at}: ${L.k} ${k.toFixed(1)} of ${col.toFixed(1)} px`);
      for (const word of L.name.split(' ')) {
        const w = lineWidth(tile.querySelector('.vr-abyss-name'), env, word);
        assert.ok(w <= col + 0.01, `${at}: ${word} needs ${w.toFixed(1)} of ${col.toFixed(1)} px`);
      }
      const title = tile.querySelector('.vr-abyss-title');
      const medal = valueOf(CSS, title.querySelector('svg'), 'display', env) === 'none' ? 0 : icon(title.querySelector('svg'), env) + px(title, 'column-gap', env);
      for (const word of L.titles.flatMap((s) => s.split(' '))) {
        const w = medal + lineWidth(title.querySelector('span'), env, word);
        assert.ok(w <= col + 0.01, `${at}: the title word ${word} needs ${w.toFixed(1)} of ${col.toFixed(1)} px`);
      }
      const b = lineWidth(tile.querySelector('.vr-abyss-best b'), env, L.best);
      assert.ok(b <= col + 0.01, `${at}: ${L.best} needs ${b.toFixed(1)} of ${col.toFixed(1)} px`);
      const small = tile.querySelector('.vr-abyss-best small');
      const time = icon(small.querySelector('svg'), env) + px(small, 'column-gap', env) + lineWidth(small, env, L.time);
      assert.ok(time <= col + 0.01, `${at}: the time needs ${time.toFixed(1)} of ${col.toFixed(1)} px`);
    }
  }
});

test('css 2.2 A: portrait 360 px – the tile\'s two lines fit in German and English (ENDLOS, the name, the longest title; the best depth with its time, the next title)', () => {
  const pg = page();
  pg.ui.showMenu(V.menuModel(opened(DEEP), NOW), menuOpts(pg));
  const env = { w: 360, h: 740 };
  const scroller = pg.$('.vr-menu-scroll');
  const inner = pg.$('.vr-menu-in');
  const width = Math.min(env.w - px(scroller, 'padding-left', env) - px(scroller, 'padding-right', env), px(inner, 'max-width', env));
  const tile = pg.$('.vr-abyss');
  assert.ok(tile, 'the tile');
  const room = contentOf(tile, env, width);
  const top = tile.querySelector('.vr-abyss-top');
  const sub = tile.querySelector('.vr-abyss-sub');
  const title = tile.querySelector('.vr-abyss-title');
  const best = tile.querySelector('.vr-abyss-best');
  const small = best.querySelector('small');
  const icon = (el) => px(el, 'font-size', env);
  const deTitles = CONFIG.achievements.filter((a) => a.stat === 'abyssDepth' && a.reward && a.reward.title).map((a) => a.reward.title);
  for (const [lang, L] of Object.entries({
    de: { k: 'ENDLOS', name: 'DER ABGRUND', titles: deTitles, best: 'Beste Tiefe 99', time: '99:59', next: 'Nächster Titel bei Tiefe 20' },
    en: { k: EN.ENDLOS, name: EN['DER ABGRUND'], titles: deTitles.map((s) => EN[s]), best: EN['Beste Tiefe {0}'].replace('{0}', '99'), time: '99:59', next: EN['Nächster Titel bei Tiefe {0}'].replace('{0}', '20') },
  })) {
    for (const tt of L.titles) {
      const line1 = lineWidth(tile.querySelector('.vr-abyss-k'), env, L.k) + lineWidth(tile.querySelector('.vr-abyss-name'), env, L.name) + icon(title.querySelector('svg')) + px(title, 'column-gap', env) + lineWidth(title.querySelector('span'), env, tt) + 2 * px(top, 'column-gap', env);
      assert.ok(line1 <= room + 0.01, `${lang}: line 1 with ${tt} needs ${line1.toFixed(1)} of ${room.toFixed(1)} px`);
    }
    const line2 = lineWidth(best.querySelector('b'), env, L.best) + px(best, 'column-gap', env) + icon(small.querySelector('svg')) + px(small, 'column-gap', env) + lineWidth(small, env, L.time) + px(sub, 'column-gap', env) + lineWidth(tile.querySelector('.vr-abyss-next'), env, L.next);
    assert.ok(line2 <= room + 0.01, `${lang}: line 2 needs ${line2.toFixed(1)} of ${room.toFixed(1)} px`);
  }
});

test('css 2.2 A: the colours – the tile, card, pause line, ranking depth and HUD chip in the abyss violet; the frames in the mastery colours; the warden keeps is-warn\'s pulse', () => {
  const pg = page();
  pg.ui.showMenu(V.menuModel(opened(DEEP), NOW), menuOpts(pg));
  const E = { w: 360, h: 740 };
  const tile = pg.$('.vr-abyss');
  assert.ok(tile, 'the tile');
  assert.equal(valueOf(CSS, tile, 'border-color', E), 'var(--fr)');
  assert.equal(valueOf(CSS, tile, '--fr', E), '#d5def0', 'silver: the runner card\'s silver');
  assert.equal(valueOf(CSS, tile, 'box-shadow', E), 'var(--ab-ring), var(--ab-glow)');
  // a chosen framed tile: the frame's ring and the choice's glow at once
  tile.classList.add('is-selected');
  assert.match(valueOf(CSS, tile, '--ab-glow', E), /rgba\(var\(--z-rgb\), 0\.5\)/);
  assert.match(valueOf(CSS, tile, '--ab-ring', E), /var\(--fr\)/);
  const frames = { bronze: '#e09a5a', silver: '#d5def0', gold: 'var(--vr-gold)', master: 'var(--vr-gold)' };
  const ui = readFileSync(new URL('../css/ui.css', import.meta.url), 'utf8');
  for (const [f, c] of Object.entries(frames)) {
    const runner = new RegExp(String.raw`\.vr-char\.fr-${f}[^{]*\{[^}]*border-color: ${c.replace(/[()]/g, '\\$&')};`);
    assert.match(ui, runner, `the runner card's ${f}`);
  }
  // the HUD chip (hud.js classes)
  const hud = page(true);
  hud.ui.hud.show();
  const chip = hud.$('.vr-pchip');
  const L = { w: 640, h: 360 };
  chip.className = 'vr-pchip is-next is-abyss';
  assert.equal(valueOf(CSS, chip, 'border', L), '1px solid rgba(176, 107, 255, 0.55)');
  chip.className = 'vr-pchip is-open is-warn is-abyss is-warden';
  assert.match(valueOf(CSS, chip, 'background', L), /rgba\(176, 107, 255, 0\.66\)/);
  assert.equal(valueOf(CSS, chip, 'border-color', L), '#dcbcff');
  assert.match(valueOf(CSS, chip, 'animation', L), /^vrWarnPulse /, 'the warden pulses like a closing portal');
  assert.notEqual(valueOf(CSS, chip, 'animation', { ...L, reducedMotion: true }), valueOf(CSS, chip, 'animation', L), 'reduced motion: the pulse goes');
  // results, pause, ranking
  const res = page();
  res.ui.showResults(SUMMARY, resultsOpts(EXIT));
  assert.equal(valueOf(CSS, res.$('.vr-abyss-kicker'), 'color', E), '#b06bff');
  assert.equal(valueOf(CSS, res.$('.vr-rd.is-abyss'), 'border-color', E), 'var(--fr)', 'the frame wins over the new best\'s gold');
  assert.equal(valueOf(CSS, res.$('.vr-rd.is-abyss'), '--ab-glow', E), '0 0 16px rgba(var(--vr-gold-rgb), 0.3)', 'a new best glows gold');
  const pause = page();
  pause.ui.showPause(SETTINGS, pauseOpts({ abyss: { depth: 5, warden: true, best: 14 } }));
  assert.equal(valueOf(CSS, pause.$('.vr-pause-abyss'), 'border-color', E), '#ff7d96');
  const rk = rankingPage({ board: 'abyss', entries: ROWS });
  assert.equal(valueOf(CSS, rk.$('.vr-rk-depth'), 'border-color', E), 'var(--fr)');
  assert.equal(valueOf(CSS, rk.$('.vr-rk-depth'), '--fr', E), 'var(--vr-gold)', 'master: gold');
});

test('css 2.2 A: the master frame\'s breath (2.3 A: and the tile\'s streaks and ring) are the abyss screens\' endless loops – resting in battery idle and under a sheet, still with reduced motion', () => {
  const rules = parseCss(readFileSync(new URL('../css/ui.css', import.meta.url), 'utf8'), 'css/ui.css');
  const ours = (s) => /\.vr-(abyss|rab-|rk-depth|pause-abyss)|\.vr-rd\.is-abyss|\.vr-pchip\.is-abyss|\.is-warden/.test(s);
  const endless = [];
  for (const r of rules) {
    if (r.conds.length) continue;
    if (!r.decls.some((d) => (d.prop === 'animation' || d.prop === 'animation-iteration-count') && /\binfinite\b/.test(d.value))) continue;
    for (const s of r.selectors) if (ours(s)) endless.push(s);
  }
  // 2.3 A: the tile's streaks and breathing ring (tests/abyss-look.test.mjs) are the other two – on purpose
  assert.deepEqual(endless, ['.vr-abyss.fr-master::after', '.vr-abyss-fx::before', '.vr-abyss-fx::after']);
  const paused = new Set();
  const still = new Set();
  for (const r of rules) {
    if (r.decls.some((d) => d.prop === 'animation-play-state' && /\bpaused\b/.test(d.value))) for (const s of r.selectors) paused.add(s);
    if (r.conds.some((c) => /prefers-reduced-motion:\s*reduce/.test(c.text)) && r.decls.some((d) => d.prop === 'animation' && d.value === 'none')) for (const s of r.selectors) still.add(s);
  }
  for (const s of endless) {
    assert.ok(paused.has('#app.vr-idle ' + s), `${s}: battery idle`);
    assert.ok(paused.has('.vr-menu.is-covered ' + s), `${s}: under a sheet`);
    assert.ok(still.has(s), `${s}: reduced motion`);
  }
  // and in the cascade, on the real tile
  const pg = page();
  pg.ui.showMenu(V.menuModel(opened({ best: 22, time: 3725, runs: 9 }), NOW), menuOpts(pg));
  const tile = pg.$('.vr-abyss.fr-master');
  assert.ok(tile, 'the master tile');
  const E = { w: 360, h: 740, pseudo: 'after' };
  assert.match(valueOf(CSS, tile, 'animation', E), /^vrMasterFrame 2\.8s/);
  assert.equal(valueOf(CSS, tile, 'animation', { ...E, reducedMotion: true }), 'none');
  pg.$('.vr-menu').classList.add('is-covered');
  assert.equal(valueOf(CSS, tile, 'animation-play-state', E), 'paused');
});

test('css 2.2 A: four ranking tabs fit their quarter at 360 px in German and English (DAILY HEUTE may take a second line below)', () => {
  // the row of tests/ui-screens.test.mjs: 360 − 2 × 12 (sheet) − 2 × 4 (padding), three gaps of 4
  const row = 360 - 24 - 8;
  const room = (row - 3 * 4) / 4;
  const pg = rankingPage({ board: 'abyss', entries: [] });
  const P0 = { w: 360, h: 640 };
  const tab = pg.$('.vr-rk-tab');
  assert.equal(valueOf(CSS, pg.$('.vr-rk-tabs'), 'grid-template-columns', P0), 'repeat(4, minmax(0, 1fr))');
  assert.deepEqual(['font-size', 'letter-spacing', 'padding', 'white-space', 'min-width'].map((p) => valueOf(CSS, tab, p, P0)), ['10.5px', '0.02em', '0 3px', 'normal', '0']);
  for (const label of ['ALLZEIT', 'DAILY HEUTE', 'WOCHE', 'ABGRUND', EN.ALLZEIT, EN['DAILY HEUTE'], EN.WOCHE, EN.ABGRUND]) {
    const need = textWidth(label, { size: 10.5, weight: 800, spacing: 0.02 * 10.5 }) + 6;
    assert.ok(need <= room, `${label}: ${need.toFixed(1)} px of ${room.toFixed(1)} px`);
  }
});

// --- the HUD row in landscape with the abyss chip (child processes: the language is fixed when core/i18n.js loads) -------

const ROW_SIZES = [[640, 360], [667, 375], [720, 360], [759, 360], [760, 360], [800, 360], [844, 390], [873, 393], [915, 412], [932, 430]].flatMap(
  ([w, h]) => [{ w, h }, { w, h, sal: 48 }, ...(w >= 844 ? [{ w, h, sal: 59, sar: 59 }] : [])],
);

function abyssHudRows(lang) {
  const script = `
    import { LANG } from './src/core/i18n.js';
    import { installDom } from './tests/fake-dom.mjs';
    import { gridColumns, loadCss, valueOf } from './tests/css-cascade.mjs';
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
    // an hour deep: 6-digit kills, the credit cap, heat 0 (the abyss plays without heat)
    const base = {
      state: 'playing', time: 3640.2, level: 99, xp: 23, xpToNext: 40, pendingLevelUps: 0, kills: 123456, credits: 600, heat: 0,
      combo: { count: 30, timer: 1.6, best: 31 }, player: { x: 0, y: 0, r: 13, hp: 250, maxHp: 250, alive: true },
      weapons: [{ id: 'plasma', level: 2, evolved: false }], passives: {}, rerolls: 2, retention: 0.3, nextPortalAt: 0, portal: null, bossBar: null,
      abilities: { nova: { cd: 2, max: 10, level: 1 }, dash: { cd: 0, max: 8, level: 1 }, storm: { cd: 5, max: 20, level: 1 } },
    };
    const out = [];
    for (const [name, abyss] of [['warden', { depth: 25, gate: 1, clock: 3000 }], ['countdown', { depth: 27, gate: 0, clock: 27 * 120 - 83 }]]) {
      ui.hud.update({ ...base, abyss });
      const chip = hud.querySelector('.vr-pchip');
      const cache = new Map();
      for (const env of ${JSON.stringify(ROW_SIZES)}) {
        const g = gridColumns(css, hud, env, { cache });
        const look = [valueOf(css, chip, name === 'warden' ? 'border-color' : 'border', env), valueOf(css, chip.querySelector('svg.vr-icon'), 'color', env)];
        out.push({ name, cls: chip.className, text: chip.textContent, look, env, avail: g.avail, used: g.used, items: g.items.map(({ area, span, width, room }) => ({ area, span, width, room })) });
      }
    }
    console.log(JSON.stringify(out));
  `;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', script], { cwd: ROOT, env: { ...process.env, VR_LANG: lang }, encoding: 'utf8', maxBuffer: 1 << 26 });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
}

test('HUD 2.2 A: the landscape row with the abyss chip in its violet (TIEFE 27 · 1:23, TIEFE 25 · WÄCHTER) fits 640 × 360 … 932 × 430 with cutouts, German and English', () => {
  for (const lang of ['de', 'en']) {
    const rows = abyssHudRows(lang);
    assert.equal(rows.length, 2 * ROW_SIZES.length);
    const warden = rows.find((r) => r.name === 'warden');
    const count = rows.find((r) => r.name === 'countdown');
    assert.equal(warden.cls, 'vr-pchip is-open is-warn is-abyss is-warden');
    assert.equal(count.cls, 'vr-pchip is-next is-abyss');
    assert.equal(warden.text, lang === 'en' ? 'DEPTH 25WARDEN' : 'TIEFE 25WÄCHTER');
    assert.equal(count.text, lang === 'en' ? 'DEPTH 271:23' : 'TIEFE 271:23');
    for (const r of rows) {
      const at = `${lang}, ${r.name}, ${r.env.w}×${r.env.h}${r.env.sal ? ` (insets ${r.env.sal}/${r.env.sar || 0})` : ''}`;
      assert.deepEqual(r.look, r.name === 'warden' ? ['#dcbcff', '#fff'] : ['1px solid rgba(176, 107, 255, 0.55)', '#b06bff'], `${at}: the abyss violet`);
      assert.ok(r.used <= r.avail + 0.01, `${at}: the row needs ${r.used.toFixed(1)} of ${r.avail.toFixed(1)} px`);
      for (const it of r.items.filter((i) => i.span === 1)) assert.ok(it.width <= it.room + 0.01, `${at}: ${it.area} is ${it.width.toFixed(1)} px in a ${it.room.toFixed(1)} px track`);
    }
  }
});

// --- English --------------------------------------------------------------------------------------------------------------

test('English (VR_LANG=en): the tile, the heat chip and RELIKT note while chosen, the results card and kicker, the pause line, the ABGRUND rows – no German word', () => {
  const script = `
    let clock = 1000;
    Object.defineProperty(globalThis, 'performance', { configurable: true, writable: true, value: { now: () => clock } });
    const { LANG, t } = await import('./src/core/i18n.js');
    if (LANG !== 'en') throw new Error('language ' + LANG);
    const { createDocument, installDom } = await import('./tests/fake-dom.mjs');
    installDom();
    const { createUI } = await import('./src/ui/ui.js');
    const { CONFIG } = await import('./src/config.js');
    const V = await import('./src/meta/views.js');
    const P = await import('./src/meta/profile.js');
    const NOW = ${NOW};
    function page() {
      const doc = createDocument();
      globalThis.document = doc;
      const app = doc.createElement('div');
      app.id = 'app';
      doc.body.appendChild(app);
      const root = doc.createElement('div');
      root.id = 'ui';
      app.appendChild(root);
      return { doc, ui: createUI(root, { config: CONFIG, onSfx: () => {} }) };
    }
    function opened(abyss, chosen) {
      const p = P.defaultProfile(NOW - 86400000);
      p.zonesUnlocked = CONFIG.zones.length;
      p.zoneBest = CONFIG.zones.map((z, i) => ({ time: 300 + i, credits: 200 + i, cleared: true, extractions: 2, extractHeat: 3 }));
      p.selected.zone = 3;
      p.selected.abyss = chosen;
      p.heat = 6;
      for (const a of CONFIG.achievements) if (a.stat !== 'abyssDepth') p.achievements[a.id] = NOW - 86400000;
      p.abyss = abyss;
      return P.normalizeProfile(JSON.parse(JSON.stringify(p)), { now: NOW });
    }
    const noop = () => {};
    const opts = { armMs: 0, onAbyss: noop, onZone: noop, onStart: noop, onRelic: noop };
    const out = {};
    let pg = page();
    pg.ui.showMenu(V.menuModel(opened({ best: 0, time: 0, runs: 0, exits: 0 }, false), NOW), opts);
    const fresh = pg.doc.querySelector('.vr-abyss');
    out.fresh = [fresh.querySelector('.vr-abyss-k').textContent, fresh.querySelector('.vr-abyss-name').textContent, fresh.querySelector('.vr-abyss-new').textContent, fresh.querySelector('.vr-abyss-best').textContent, fresh.querySelector('.vr-abyss-next').textContent, fresh.getAttribute('aria-label')];
    pg = page();
    pg.ui.showMenu(V.menuModel(opened({ best: 14, time: 1880, runs: 5, exits: 2 }, true), NOW), opts);
    const tile = pg.doc.querySelector('.vr-abyss');
    out.tile = [tile.querySelector('.vr-abyss-best b').textContent, tile.querySelector('.vr-abyss-title').textContent, tile.querySelector('.vr-abyss-next').textContent, tile.getAttribute('aria-label')];
    out.chip = [pg.doc.querySelector('.vr-heatchip-txt b').textContent, pg.doc.querySelector('.vr-heatchip-txt > small').textContent];
    out.relic = [pg.doc.querySelector('.vr-relic-v small').textContent, pg.doc.querySelector('.vr-relic-field').getAttribute('aria-label')];
    const SUMMARY = { outcome: 'dead', time: 1715, kills: 4210, level: 41, credits: 600, creditsKept: 180, retention: 0.3, heat: 0, bestCombo: 61, damageDealt: 912345, zoneIndex: 3, characterId: 'vex', seed: 'abyss', daily: false, weapons: [], passives: {}, evolutions: [], enemyKills: {}, miniBossKills: 0, bossKilled: false };
    const REWARD = { credits: 180, balance: 2180, balanceBefore: 2000, heatBefore: 6, heatAfter: 6, records: [], duplicate: false };
    pg = page();
    pg.ui.showResults(SUMMARY, { onRestart: noop, onMenu: noop, reward: REWARD, abyssRun: true, abyss: V.abyssResultModel({ ...${JSON.stringify(EXIT)}, title: CONFIG.achievements.find((a) => a.id === 'abyss10').reward.title }) });
    const card = pg.doc.querySelector('.vr-rd.is-abyss');
    out.results = [pg.doc.querySelector('.vr-res-kicker').textContent, card.querySelector('.vr-rd-top > span').textContent, card.querySelector('.vr-rd-new').textContent, card.querySelector('.vr-rd-score').textContent, ...[...card.querySelectorAll('.vr-rab-lines li')].map((li) => li.textContent)];
    pg = page();
    pg.ui.showResults(SUMMARY, { onRestart: noop, onMenu: noop, reward: REWARD, abyssRun: true, abyss: null });
    out.kicker = pg.doc.querySelector('.vr-res-kicker').textContent;
    pg = page();
    pg.ui.showPause({ music: true, sfx: true }, { onResume: noop, onRestart: noop, onQuit: noop, onSetting: noop, abyss: { depth: 5, warden: true, best: 14 } });
    out.pause = pg.doc.querySelector('.vr-pause-abyss').textContent;
    pg = page();
    pg.ui.showRanking({ view: 'list', board: 'abyss', boards: [{ id: 'alltime', label: t('ALLZEIT') }, { id: 'abyss', label: t('ABGRUND'), note: t('Beste Tiefe – mit deinen Upgrades') }], entries: ${JSON.stringify(ROWS)}, me: ${JSON.stringify(ME)} }, { armMs: 0 });
    out.ranking = [...pg.doc.querySelectorAll('.vr-rk-tab')].map((b) => b.textContent).concat([pg.doc.querySelector('.vr-rk-note').textContent, pg.doc.querySelector('.vr-rk-depth').textContent, pg.doc.querySelector('.vr-rk-me small').textContent]);
    console.log(JSON.stringify(out));
  `;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', script], { cwd: ROOT, env: { ...process.env, VR_LANG: 'en' }, encoding: 'utf8', maxBuffer: 1 << 24 });
  assert.equal(r.status, 0, r.stderr);
  const out = JSON.parse(r.stdout);
  assert.deepEqual(out, {
    fresh: ['ENDLESS', 'THE ABYSS', 'NEW', 'Endless – how deep can you go?', 'Next title at depth 5', 'THE ABYSS: Endless – how deep can you go?, Next title at depth 5, new'],
    tile: ['Best depth 14', 'Deep Walker', 'Next title at depth 15', 'THE ABYSS: Best depth 14, 31:20, Title “Deep Walker”, Next title at depth 15'],
    chip: ['HEAT 6', 'Heat does not apply here'],
    relic: ['No relic in the Abyss', 'Relic: No relic, No relic in the Abyss'],
    results: ['THE ABYSS · DEPTH 14', 'Exited at depth 14', 'New best depth!', 'Depth 14', 'Title “Deep Walker”', EN['Kartenrahmen Silber'], 'Next title at depth 15', 'Credit limit reached (600)'],
    kicker: 'THE ABYSS',
    pause: 'THE ABYSS · DEPTH 5·WARDEN·Best depth 14',
    ranking: ['ALL-TIME', 'ABYSS', 'Best depth – with your upgrades', 'Depth 22 · 62:05', 'Rank 3 of 120 · Depth 14 · 31:20'],
  });
  const german = /[ÄÖÜäöüß]|\b(Tiefe|Abgrund|ABGRUND|Wächter|WÄCHTER|Gefallen|Ausgestiegen|Beste|Nächster|Rahmen|Titel|Platz|gilt|Relikt|ENDLOS|NEU|von)\b/;
  for (const s of Object.values(out).flat()) assert.ok(!german.test(s), `German in "${s}"`);
});
