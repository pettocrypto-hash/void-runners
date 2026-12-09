// 2.2 relics (PLAN-2.2.md §2 „B“): the UI side of the relics in the small DOM of tests/fake-dom.mjs –
// - the normalizers of src/ui/models.js drop garbage (normRelicMark, normRelicField, normRelics, a title reward,
//   normMenuExtras.relic, normRunExtras.relicsUnlocked);
// - the picker sheet src/ui/screens/relics.js: rows locked, selected and won; only armed taps count, a locked row
//   shakes ('error') and stays, a pick closes the sheet before onPick(id | null), ZURÜCK / Back / Escape → onClose;
// - the menu's RELIKT field (screens/menu.js): hidden until a relic is unlocked, the worn relic and its note, a tap
//   → onRelic; the results mark and the "Neues Relikt" rows (screens/results.js); the title chip in ERFOLGE;
// - every icon the relics use exists (icons.js hasIcon: 2.2 added `mute`).
// Where the field sits in the menu grid and what the cascade does with the new classes: tests/ui-screens.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDocument, fakeEvent, installDom } from './fake-dom.mjs';

let clock = 1000; // the tap guard of the screens reads performance.now() (src/ui/dom.js now)
Object.defineProperty(globalThis, 'performance', { configurable: true, writable: true, value: { now: () => clock } });
const dom = installDom();
const { createUI } = await import('../src/ui/ui.js');
const { CONFIG } = await import('../src/config.js');
const M = await import('../src/ui/models.js');
const { relicRowHtml } = await import('../src/ui/screens/relics.js');
const { relicFieldHtml } = await import('../src/ui/screens/menu.js');
const { relicMarkHtml } = await import('../src/ui/screens/results.js');
const { rewardChips } = await import('../src/ui/screens/achievements.js');
const { hasIcon } = await import('../src/ui/icons.js');
const P = await import('../src/meta/profile.js');
const V = await import('../src/meta/views.js');
const R = await import('../src/meta/relics.js');
const AC = await import('../src/meta/achievements.js');

const NOW = Date.UTC(2026, 11, 8, 12);
const NB = ' ';
// the achievement that unlocks each relic (CONFIG.relics[id].unlock) and the relic's own one
const UNLOCK = { glass: 'boss1', solo: 'evolve1', silence: 'heat3', stormfront: 'storm8', rush: 'extract10' };
const SUMMARY = {
  outcome: 'extracted', time: 330, kills: 400, level: 12, credits: 300, creditsKept: 300, retention: 1, heat: 1, bestCombo: 20, damageDealt: 50000,
  zoneIndex: 0, characterId: 'vex', seed: 'relic', daily: false, weapons: [{ id: 'plasma', level: 3, evolved: false }], passives: {}, evolutions: [],
  enemyKills: { glitch: 300 }, miniBossKills: 0, bossKilled: true, zoneCleared: true,
};
const REWARD = { credits: 300, balance: 1300, balanceBefore: 1000, heatBefore: 1, heatAfter: 2, records: [], duplicate: false };

/** A loaded profile holding the unlocking achievements of `unlock` (relic ids) and the achievements `extra`. */
function profileWith(unlock = [], extra = []) {
  const p = P.normalizeProfile(P.defaultProfile(NOW - 1000), { now: NOW });
  for (const id of unlock) p.achievements[UNLOCK[id]] = NOW - 500;
  for (const id of extra) p.achievements[id] = NOW - 400;
  return p;
}

/** A page with the game's UI; sounds and handler calls recorded, keys to the newest UI's keydown listener. */
function page() {
  const doc = createDocument();
  globalThis.document = doc;
  const app = doc.createElement('div');
  app.id = 'app';
  doc.body.appendChild(app);
  const root = doc.createElement('div');
  root.id = 'ui';
  app.appendChild(root);
  const sounds = [];
  const ui = createUI(root, { config: CONFIG, onSfx: (name) => sounds.push(name) });
  const listeners = window.listeners.get('keydown') || [];
  const onKey = listeners[listeners.length - 1]; // this UI's (fake-dom's removeEventListener keeps the old ones)
  const calls = [];
  const rec = (name) => (...args) => calls.push([name, ...args]);
  const $ = (sel) => doc.querySelector(sel);
  const $$ = (sel) => doc.querySelectorAll(sel);
  const tap = (el) => {
    const node = typeof el === 'string' ? $(el) : el;
    if (!node) throw new Error('nothing to tap: ' + el);
    node.dispatchEvent(fakeEvent('click', { detail: 1 }));
  };
  const key = (k, repeat = false) => {
    const ev = fakeEvent('keydown', { key: k, repeat, stopImmediatePropagation() {} });
    onKey(ev);
    return ev.defaultPrevented;
  };
  const heard = async () => {
    await new Promise((r) => setImmediate(r)); // ui/sfx.js plays on a microtask
    return sounds.splice(0);
  };
  return { doc, ui, calls, rec, $, $$, tap, key, heard };
}

/** The picker with recorded onPick / onClose, past its tap guard. */
function openRelics(pg, profile) {
  pg.ui.showRelics(V.relicsModel(profile), { onPick: pg.rec('pick'), onClose: pg.rec('close') });
  clock += 300; // the shell's tap guard (220 ms)
}

// --- normalizers --------------------------------------------------------------------------------

test('relics UI 2.2: the normalizers drop garbage – marks, the RELIKT field, the picker model, a title reward, the results rows', () => {
  // a mark: a plain id, a name (else the id), a known-format icon (else the trophy), a safe colour (else cyan)
  assert.deepEqual(M.normRelicMark({ id: 'glass', name: 'Glasherz', icon: 'heal', color: '#ff5c8a' }), { id: 'glass', name: 'Glasherz', icon: 'heal', color: '#ff5c8a' });
  assert.deepEqual(M.normRelicMark({ id: 'glass', name: 7, icon: '<svg>', color: 'red;}' }), { id: 'glass', name: 'glass', icon: 'trophy', color: '#3ef6ff' });
  for (const bad of [null, undefined, 'glass', 3, [], {}, { id: '' }, { id: 7 }, { id: '"><x' }, { id: '1abc' }, { id: 'a'.repeat(33) }, { id: 'a b' }]) {
    assert.equal(M.normRelicMark(bad), null, JSON.stringify(bad));
  }
  // the field: id null / '' = "Kein Relikt" (its grey, the close icon); no id key or a broken id = hidden
  assert.deepEqual(M.normRelicField({ id: null }), { id: null, name: 'Kein Relikt', icon: 'close', color: '#8a96b8', note: '' });
  assert.deepEqual(M.normRelicField({ id: '', name: 'Kein Relikt', icon: 'close', color: '#8a96b8', note: '' }).id, null);
  assert.deepEqual(M.normRelicField({ id: 'stormfront', name: 'Sturmfront', icon: 'chain', color: '#fff27a', note: 'Im Ion-Sturm ohne Wirkung' }), {
    id: 'stormfront', name: 'Sturmfront', icon: 'chain', color: '#fff27a', note: 'Im Ion-Sturm ohne Wirkung',
  });
  for (const bad of [null, undefined, 'glass', [], {}, { name: 'Glasherz' }, { id: 5 }, { id: '<b>' }, { id: false }]) {
    assert.equal(M.normRelicField(bad), null, JSON.stringify(bad));
  }
  assert.equal(M.normMenuExtras({}).relic, null, 'no relic in the model: no field');
  assert.equal(M.normMenuExtras({ relic: { id: 'glass', name: 'Glasherz', icon: 'heal', color: '#ff5c8a', note: '' } }).relic.id, 'glass');

  // the picker: row 0 is always "Kein Relikt"; relic rows need a usable unique id; only unlocked: true counts
  const blank = M.normRelics(null);
  assert.deepEqual(blank, { selected: null, rows: [{ id: null, name: 'Kein Relikt', desc: '', icon: 'close', color: '#8a96b8', unlocked: true, selected: true }], info: [] });
  const junk = M.normRelics({
    selected: 'solo',
    rows: [
      7,
      null,
      { id: 'glass', name: 'Glasherz', bad: 'Halbe HP', good: '+30 % Schaden', icon: 'heal', color: '#ff5c8a', unlocked: true, won: 'yes' },
      { id: 'glass', name: 'Glasherz again', unlocked: true },
      { id: '"><img>', name: 'x', unlocked: true },
      { id: 'solo', name: 'Eine Waffe', unlocked: 1, selected: true },
      { id: 'rush', unlocked: true, lockText: 5 },
    ],
    info: ['Kein Credit-Bonus: +10 % nie', '', 4, null],
  });
  assert.deepEqual(junk.rows.map((r) => r.id), [null, 'glass', 'solo', 'rush'], 'garbage rows and a second glass dropped, row 0 added');
  assert.equal(junk.rows[1].good, '+30' + NB + '% Schaden', 'nbsp keeps "30 %" on one line');
  assert.equal(junk.rows[1].won, false, 'won only when true');
  assert.equal(junk.rows[2].unlocked, false, 'unlocked only when true');
  assert.equal(junk.rows[3].name, 'rush');
  assert.equal(junk.rows[3].lockText, 'Gesperrt');
  assert.equal(junk.selected, null, 'a locked relic is never the selection – then "Kein Relikt" is');
  assert.deepEqual(junk.rows.map((r) => r.selected), [true, false, false, false], 'exactly one row is selected');
  assert.deepEqual(junk.info, ['Kein Credit-Bonus: +10' + NB + '% nie']);
  // the model's `selected` decides; the row flags stand in only without it
  const rows = [{ id: 'glass', unlocked: true, selected: true }, { id: 'solo', unlocked: true }];
  assert.equal(M.normRelics({ selected: 'solo', rows }).selected, 'solo');
  assert.equal(M.normRelics({ selected: null, rows }).selected, null);
  assert.equal(M.normRelics({ rows }).selected, 'glass');
  assert.equal(M.normRelics({ selected: 'nope', rows }).selected, null);
  assert.equal(M.normRelics({ rows: new Array(40).fill(0).map((_, i) => ({ id: 'r' + i, unlocked: true })) }).rows.length, 17, 'at most 16 rows read');
  // the real model passes unchanged in shape
  const real = M.normRelics(V.relicsModel(profileWith(['glass'])));
  assert.deepEqual(real.rows.map((r) => r.id), [null, ...R.RELIC_IDS]);

  // a title is a reward of its own (the relic achievements give nothing else) – before 2.2 it normalised to null
  assert.deepEqual(M.normReward({ title: 'Glasläufer' }), { credits: 0, passXp: 0, skin: '', title: 'Glasläufer' });
  assert.equal(M.normReward({ title: '' }), null);
  assert.equal(M.normReward({ title: 5 }), null);
  assert.deepEqual(M.normReward(50), { credits: 50, passXp: 0, skin: '', title: '' });
  assert.equal(M.normAchievements([{ id: 'relicGlass', reward: { title: 'Glasläufer' } }])[0].reward.title, 'Glasläufer');

  // RunReward.relicsUnlocked: marks only, each relic once, at most eight read
  const x = M.normRunExtras({
    relicsUnlocked: [{ id: 'solo', name: 'Eine Waffe', icon: 'fight', color: '#ffb84d' }, 'glass', null, { id: 'solo', name: 'twice' }, { id: '<x>' }, { id: 'glass', name: 'Glasherz' }],
  });
  assert.deepEqual(x.relicsUnlocked, [{ id: 'solo', name: 'Eine Waffe', icon: 'fight', color: '#ffb84d' }, { id: 'glass', name: 'Glasherz', icon: 'trophy', color: '#3ef6ff' }]);
  assert.deepEqual(M.normRunExtras(null).relicsUnlocked, []);
  assert.deepEqual(M.normRunExtras({ relicsUnlocked: 'glass' }).relicsUnlocked, []);
});

test('relics UI 2.2: every icon of the relics exists – CONFIG.relics, their achievements, the "no relic" row (2.2: mute)', () => {
  assert.deepEqual(R.RELIC_IDS, ['glass', 'solo', 'silence', 'stormfront', 'rush']);
  for (const id of R.RELIC_IDS) {
    const def = CONFIG.relics[id];
    assert.ok(hasIcon(def.icon), `${id}: icon ${def.icon}`);
    const win = CONFIG.achievements.find((a) => a.id === def.win);
    assert.ok(win && hasIcon(win.icon), `${def.win}: icon ${win && win.icon}`);
  }
  assert.equal(CONFIG.relics.silence.icon, 'mute');
  for (const ic of ['close', 'lock', 'check', 'trophy', 'medal', 'info', 'sparkle', 'chevRight']) assert.ok(hasIcon(ic), ic);
  // drawn as its own symbol, not the fallback hexagon
  const pg = page();
  pg.doc.body.innerHTML = relicRowHtml(M.normRelics(V.relicsModel(profileWith(['silence']))).rows[3]);
  assert.ok(pg.doc.querySelector('.vr-rl-ico svg.i-mute'), 'Stille shows the mute symbol');
});

// --- the picker -------------------------------------------------------------------------------------

test('relics sheet 2.2: the rows – "Kein Relikt" first, then each relic selected, unlocked, won or locked (with the achievement that opens it)', () => {
  const pg = page();
  const p = profileWith(['glass', 'solo', 'stormfront'], ['relicGlass']);
  assert.equal(R.selectRelic(p, 'glass'), true);
  openRelics(pg, p);
  assert.ok(pg.ui.isOpen('relics') && pg.ui.isBlocking());
  const sheet = pg.$('.vr-screen.vr-relics');
  assert.ok(sheet && !sheet.hidden);
  assert.equal(sheet.getAttribute('aria-label'), 'Relikt wählen');
  assert.equal(pg.$('.vr-sheet-title').textContent, 'RELIKTE');
  assert.equal(pg.$('.vr-rl-sub').textContent, 'Ein Relikt macht den Run in einer Richtung schwerer und in einer anderen stärker.');
  const rows = pg.$$('.vr-rl-row');
  assert.deepEqual(rows.map((b) => b.getAttribute('data-relic')), ['', 'glass', 'solo', 'silence', 'stormfront', 'rush']);
  assert.ok(rows.every((b) => b.localName === 'button' && b.getAttribute('type') === 'button'));
  const row = (id) => pg.$(`[data-relic="${id}"]`);

  // "Kein Relikt": its line, not selected while Glasherz is worn
  assert.ok(row('').classList.contains('is-none') && !row('').classList.contains('is-selected'));
  assert.match(row('').textContent, /Kein Relikt.*Ein normaler Run ohne Sonderregeln\./);
  assert.equal(row('').getAttribute('aria-pressed'), 'false');

  // Glasherz: worn (GEWÄHLT, pressed), drawback and advantage, its goal won (ERHALTEN) with the title
  const glass = row('glass');
  assert.ok(glass.classList.contains('is-selected') && glass.classList.contains('is-won') && !glass.classList.contains('is-locked'));
  assert.equal(glass.getAttribute('aria-pressed'), 'true');
  assert.equal(glass.getAttribute('aria-disabled'), null);
  assert.equal(glass.querySelector('.vr-rl-on').textContent, 'GEWÄHLT');
  assert.equal(pg.$$('.vr-rl-on').length, 1, 'one row is the selected one');
  assert.equal(glass.querySelector('.vr-rl-bad').textContent, 'NachteilHalbe HP');
  assert.equal(glass.querySelector('.vr-rl-good').textContent, 'Vorteil+30' + NB + '% Schaden');
  assert.ok(glass.querySelector('.vr-rl-goal.is-won svg.i-check'));
  assert.equal(glass.querySelector('.vr-rl-won').textContent, 'ERHALTEN');
  assert.match(glass.querySelector('.vr-rl-goal').textContent, /Extrahiere mit dem Relikt „Glasherz“.*Titel „Glasläufer“/);
  assert.match(glass.getAttribute('style'), /--r:#ff5c8a;--r-rgb:255, 92, 138/);

  // Eine Waffe: unlocked, its goal still open (trophy, no ERHALTEN)
  const solo = row('solo');
  assert.ok(!solo.classList.contains('is-selected') && !solo.classList.contains('is-won') && !solo.classList.contains('is-locked'));
  assert.ok(solo.querySelector('.vr-rl-goal:not(.is-won) svg.i-trophy'));
  assert.equal(solo.querySelector('.vr-rl-won'), null);
  assert.match(solo.querySelector('.vr-rl-goal small').textContent, /^Titel „Spezialist“$/);

  // Stille: locked – the lock badge, aria-disabled, the achievement that opens it; its rules still show
  const silence = row('silence');
  assert.ok(silence.classList.contains('is-locked'));
  assert.equal(silence.getAttribute('aria-disabled'), 'true');
  assert.ok(silence.querySelector('.vr-rl-ico .vr-rl-lock svg.i-lock'));
  assert.equal(silence.querySelector('.vr-rl-lockline b').textContent, 'Freischalten: Erfolg „Es wird warm“');
  assert.equal(silence.querySelector('.vr-rl-lockline small').textContent, 'Erreiche Heat 3.');
  assert.equal(silence.querySelector('.vr-rl-goal'), null, 'no goal while locked – the lock line says how to get it');
  assert.ok(silence.querySelector('.vr-rl-bad') && silence.querySelector('.vr-rl-good'), 'a locked relic shows what it does');

  // Sturmfront: its note (no effect in the ION-STURM zone); 2.2 C: Stille's – its runs stay off the global board
  // (no RELIC_LIMITS entry, measurement L), shown on its row also while it is locked
  assert.match(row('stormfront').querySelector('.vr-rl-note').textContent, /Im Ion-Sturm ohne Wirkung/);
  assert.match(silence.querySelector('.vr-rl-note').textContent, /Nicht in der globalen Rangliste/);
  assert.equal(pg.$$('.vr-rl-note').length, 2);

  // the footer: the two rules lines, then ZURÜCK
  const foot = pg.$('.vr-sheet-foot');
  assert.deepEqual(foot.querySelectorAll('.vr-rl-info p').map((x) => x.textContent), [
    'Kein Credit-Bonus: Heat, Meisterschaft und Credits wie in jedem Run.',
    'Daily und Woche spielen immer ohne Relikt.',
  ]);
  assert.equal(foot.lastElementChild.getAttribute('data-act'), 'close');

  // the builder alone: a row of a normalized model, data-relic escaped (ids are plain anyway)
  const none = relicRowHtml({ id: null, name: '<b>', desc: '', icon: 'nope', color: '#8a96b8', unlocked: true, selected: true });
  assert.match(none, /data-relic=""/);
  assert.match(none, /&lt;b&gt;/);
  assert.match(none, /svg class="vr-icon i-close/, 'an unknown icon: the close icon on the "no relic" row');
});

test('relics sheet 2.2: only armed taps count; a locked row shakes and stays; a pick closes it, then onPick(id | null); ZURÜCK, Back, Escape → onClose', async () => {
  const pg = page();
  const p = profileWith(['glass', 'solo'], []);
  R.selectRelic(p, 'glass');
  let openAtPick = null; // the sheet is closed by the time onPick runs (main.js may open the next screen there)
  const onPick = (id) => {
    openAtPick = pg.ui.isOpen('relics');
    pg.calls.push(['pick', id]);
  };
  pg.ui.showRelics(V.relicsModel(p), { onPick, onClose: pg.rec('close') });
  // the tap that opened the sheet (on the RELIKT field) must not pick a row
  pg.tap('[data-relic="solo"]');
  assert.ok(pg.ui.isOpen('relics') && pg.calls.length === 0, 'tap before the guard: nothing');
  clock += 300;

  // a locked row: shake (A/B twins restart it), 'error', the sheet stays, no pick
  const locked = pg.$('[data-relic="silence"]');
  pg.tap(locked);
  assert.ok(locked.classList.contains('shake-a') || locked.classList.contains('shake-b'));
  const first = locked.classList.contains('shake-a') ? 'shake-a' : 'shake-b';
  assert.deepEqual(await pg.heard(), ['error']);
  pg.tap(locked);
  assert.ok(locked.classList.contains(first === 'shake-a' ? 'shake-b' : 'shake-a') && !locked.classList.contains(first), 'the second tap shakes again');
  assert.deepEqual(await pg.heard(), ['error']);
  assert.ok(pg.ui.isOpen('relics'));
  assert.deepEqual(pg.calls, []);

  // an unlocked row: the sheet closes first, then onPick(id) – no onClose
  pg.tap('[data-relic="solo"]');
  assert.equal(pg.ui.isOpen('relics'), false);
  assert.deepEqual(pg.calls.splice(0), [['pick', 'solo']]);
  assert.equal(openAtPick, false, 'closed before onPick');
  assert.deepEqual(await pg.heard(), ['tap']);
  pg.tap('[data-relic="glass"]');
  assert.deepEqual(pg.calls, [], 'a closed sheet takes no taps');

  // "Kein Relikt" → onPick(null); the worn relic again → onPick('glass') (main.js keeps it, the sheet closes)
  for (const [sel, want] of [['[data-relic=""]', null], ['[data-relic="glass"]', 'glass']]) {
    openRelics(pg, p);
    pg.tap(sel);
    assert.equal(pg.ui.isOpen('relics'), false, sel);
    assert.deepEqual(pg.calls.splice(0), [['pick', want]], sel);
    assert.deepEqual(await pg.heard(), ['tap'], sel);
  }

  // ZURÜCK
  openRelics(pg, p);
  pg.tap('.vr-relics [data-act="close"]');
  assert.equal(pg.ui.isOpen('relics'), false);
  assert.deepEqual(pg.calls.splice(0), [['close']]);
  assert.deepEqual(await pg.heard(), ['close']);

  // Back (the gesture / key main.js routes to ui.back())
  openRelics(pg, p);
  assert.equal(pg.ui.back(), true);
  assert.equal(pg.ui.isOpen('relics'), false);
  assert.deepEqual(pg.calls.splice(0), [['close']]);
  assert.equal(pg.ui.back(), false, 'nothing left to close');

  // Escape and Backspace (a held key repeats: taken, not acted on)
  for (const k of ['Escape', 'Backspace']) {
    openRelics(pg, p);
    assert.equal(pg.key(k, true), true, k + ' repeat is taken');
    assert.ok(pg.ui.isOpen('relics'), k + ' repeat closes nothing');
    assert.equal(pg.key(k), true, k);
    assert.equal(pg.ui.isOpen('relics'), false, k);
    assert.deepEqual(pg.calls.splice(0), [['close']], k);
  }
  assert.equal(pg.key('Escape'), false, 'a closed sheet takes no keys');

  // hideRelics from outside: closed, no callback
  openRelics(pg, p);
  pg.ui.hideRelics();
  assert.equal(pg.ui.isOpen('relics'), false);
  assert.deepEqual(pg.calls, []);
});

test('relics sheet 2.2: over the menu it covers it (opaque, like the other hub sheets); a refresh while open keeps the scroll', () => {
  const pg = page();
  const p = profileWith(['glass']);
  pg.ui.showMenu(V.menuModel(p, NOW), { armMs: 0, onRelic: pg.rec('relic'), onStart: pg.rec('start') });
  openRelics(pg, p);
  const menu = pg.$('.vr-menu');
  assert.ok(menu.classList.contains('is-covered') && menu.classList.contains('is-under'), 'the menu is under an opaque sheet');
  const body = pg.$('.vr-relics .vr-sheet-body');
  body.scrollTop = 120;
  R.selectRelic(p, 'glass');
  pg.ui.showRelics(V.relicsModel(p), { onPick: pg.rec('pick'), onClose: pg.rec('close') });
  const again = pg.$('.vr-relics .vr-sheet-body');
  assert.ok(pg.$('.vr-screen.vr-relics').classList.contains('is-refresh'), 'no second entrance');
  assert.equal(again.scrollTop, 120);
  assert.ok(pg.$('[data-relic="glass"]').classList.contains('is-selected'), 'the new model is drawn');
  pg.tap('[data-relic="glass"]');
  assert.deepEqual(pg.calls.splice(0), [['pick', 'glass']]);
  assert.ok(!menu.classList.contains('is-covered'), 'the menu is free again');
});

// --- the menu field -------------------------------------------------------------------------------

test('menu RELIKT field 2.2: hidden until a relic is unlocked (and without onRelic); the worn relic, its note; a tap → onRelic', async () => {
  const pg = page();
  const p = profileWith([]);
  const opts = { armMs: 0, onRelic: pg.rec('relic'), onZone: pg.rec('zone'), onStart: pg.rec('start') };
  pg.ui.showMenu(V.menuModel(p, NOW), opts);
  assert.equal(pg.$('.vr-relic-field'), null, 'no relic unlocked: no field');
  assert.equal(pg.$('.vr-menu-relic').hidden, true, 'its slot is hidden');
  assert.ok(!pg.$('.vr-menu').classList.contains('has-relic'), 'no has-relic: landscape keeps its four rows');

  // the first unlock arrives with updateMenu: the field appears, "Kein Relikt" (nothing worn yet)
  p.achievements.boss1 = NOW - 10;
  pg.ui.updateMenu(V.menuModel(p, NOW));
  let field = pg.$('.vr-relic-field');
  assert.ok(field, 'the field came with the first relic');
  assert.ok(pg.$('.vr-menu').classList.contains('has-relic'), 'has-relic: landscape gives the field its row');
  assert.equal(field.getAttribute('data-act'), 'relic');
  assert.equal(field.getAttribute('aria-haspopup'), 'dialog');
  assert.equal(field.getAttribute('aria-label'), 'Relikt: Kein Relikt');
  assert.ok(!field.classList.contains('is-on'));
  assert.equal(field.querySelector('.vr-relic-k').textContent, 'RELIKT');
  assert.equal(field.querySelector('.vr-relic-v b').textContent, 'Kein Relikt');
  assert.ok(field.querySelector('.vr-relic-v svg.i-close') && field.querySelector('svg.vr-relic-go'));

  // worn: its name and colour, is-on
  R.selectRelic(p, 'glass');
  pg.ui.updateMenu(V.menuModel(p, NOW));
  field = pg.$('.vr-relic-field');
  assert.ok(field.classList.contains('is-on'));
  assert.equal(field.querySelector('.vr-relic-v b').textContent, 'Glasherz');
  assert.ok(field.querySelector('.vr-relic-v svg.i-heal'));
  assert.match(field.getAttribute('style'), /--r:#ff5c8a;--r-rgb:255, 92, 138/);
  assert.equal(field.querySelector('.vr-relic-v small'), null, 'no note: Glasherz acts in every zone');

  // a tap opens the picker (main.js) – 'open', like the hub tiles
  pg.tap(field);
  assert.deepEqual(pg.calls.splice(0), [['relic']]);
  assert.deepEqual(await pg.heard(), ['open']);

  // Sturmfront in the ION-STURM zone: the note in the field and in its label
  p.achievements.storm8 = NOW - 10;
  p.zonesUnlocked = CONFIG.zones.length;
  p.selected.zone = CONFIG.zones.findIndex((z) => z.id === 'storm');
  R.selectRelic(p, 'stormfront');
  pg.ui.updateMenu(V.menuModel(p, NOW));
  field = pg.$('.vr-relic-field');
  assert.equal(field.querySelector('.vr-relic-v small').textContent, 'Im Ion-Sturm ohne Wirkung');
  assert.equal(field.getAttribute('aria-label'), 'Relikt: Sturmfront, Im Ion-Sturm ohne Wirkung');

  // always alone in its slot right after the zone block (lead, 08.12.2026: landscape puts the slot under the runner
  // card – ui-screens.test.mjs); the zone tiles stay buttons with data-zone, the zone block holds nothing else
  const zones = pg.$('.vr-zones');
  const slot = pg.$('.vr-menu-relic');
  assert.equal(field.parentNode, slot);
  assert.equal(slot.children.length, 1);
  assert.equal(slot.hidden, false);
  assert.equal(zones.nextElementSibling, slot);
  assert.equal(zones.querySelectorAll('[data-zone]').length, CONFIG.zones.length);
  assert.equal(zones.children.length, CONFIG.zones.length);

  // the same menu shown without onRelic (a stage-2 engine): no field
  const other = page();
  other.ui.showMenu(V.menuModel(p, NOW), { armMs: 0, onStart: other.rec('start') });
  assert.equal(other.$('.vr-relic-field'), null);

  // the builder alone: '' without a field; the name escaped
  assert.equal(relicFieldHtml(null), '');
  assert.match(relicFieldHtml(M.normRelicField({ id: 'glass', name: '<i>x</i>', icon: 'heal', color: '#ff5c8a', note: '' })), /<b>&lt;i&gt;x&lt;\/i&gt;<\/b>/);
});

test('menu RELIKT field 2.2: the open menu refits when the field comes or goes – also for an unlock ERFOLGE has already shown (review B-QA-03)', () => {
  // a new, unseen achievement changes the hub badge, and that refits anyway (menu.js renderHub); an unlock that was
  // already seen (another window of the web demo opened ERFOLGE first) changes nothing but the field – then only
  // renderZones asks for the fit. Counted as requestAnimationFrame calls: fitHubSoon is the only caller here.
  const raf = globalThis.requestAnimationFrame;
  let frames = 0;
  globalThis.requestAnimationFrame = (fn) => {
    frames++;
    return raf(fn);
  };
  try {
    const pg = page();
    const p = profileWith([]);
    pg.ui.showMenu(V.menuModel(p, NOW), { armMs: 0, onRelic: pg.rec('relic'), onStart: pg.rec('start'), onAchievements: pg.rec('ach') });
    dom.flushFrames(); // the first fit (show) has run
    let before = frames;
    pg.ui.updateMenu(V.menuModel(p, NOW));
    assert.equal(frames, before, 'nothing changed: no refit (so the counts below mean the field)');

    p.achievements.boss1 = NOW - 10;
    p.seen.achievements = 1; // seen: the badge stays 0
    const m = V.menuModel(p, NOW);
    assert.equal(m.achievements.badge, 0);
    before = frames;
    pg.ui.updateMenu(m);
    assert.ok(pg.$('.vr-relic-field'), 'the field came');
    assert.ok(frames > before, 'the field came: the menu refits');
    dom.flushFrames();

    before = frames;
    pg.ui.updateMenu(V.menuModel(p, NOW));
    assert.equal(frames, before, 'the same field again: no refit');

    delete p.achievements.boss1; // the way back: a model without any unlock
    before = frames;
    pg.ui.updateMenu(V.menuModel(p, NOW));
    assert.equal(pg.$('.vr-relic-field'), null, 'the field went');
    assert.ok(frames > before, 'the field went: the menu refits');
    dom.flushFrames();
  } finally {
    globalThis.requestAnimationFrame = raf;
  }
});

// --- results ---------------------------------------------------------------------------------------

test('results 2.2: the mark of the relic a run wore in the kicker line, never on a daily; a "Neues Relikt" row per relic unlocked', () => {
  const pg = page();
  const mark = V.relicMarkModel({ ...SUMMARY, relic: 'glass' });
  const unlocked = [R.relicMark('solo'), R.relicMark('solo'), 'junk', R.relicMark('stormfront')];
  pg.ui.showResults({ ...SUMMARY, relic: 'glass' }, { onRestart: pg.rec('restart'), onMenu: pg.rec('menu'), reward: { ...REWARD, relicsUnlocked: unlocked }, relic: mark });
  const kicker = pg.$('.vr-res-kicker');
  assert.ok(kicker.classList.contains('has-relic'));
  const tag = kicker.querySelector('.vr-rs-relic');
  assert.equal(tag.textContent, 'RELIKT · Glasherz');
  assert.ok(tag.querySelector('svg.i-heal'));
  assert.match(tag.getAttribute('style'), /--r:#ff5c8a/);
  assert.match(kicker.textContent, /^ZONE GESCHAFFT/, 'the kicker keeps its own word');

  const rows = pg.$$('.vr-unlock.is-relic');
  assert.deepEqual(rows.map((r) => r.querySelector('b').textContent), ['Neues Relikt: Eine Waffe', 'Neues Relikt: Sturmfront'], 'each relic once, junk dropped');
  for (const r of rows) assert.equal(r.querySelector('small').textContent, 'Wähle es im Menü unter RELIKT.');
  assert.ok(rows[0].querySelector('svg.i-fight') && /--z:#ffb84d/.test(rows[0].getAttribute('style')));
  assert.equal(rows[0].parentNode, pg.$('.vr-res-body'), 'with the other unlock rows at the top of the body');

  // without a relic: the plain kicker, no rows
  const plain = page();
  plain.ui.showResults(SUMMARY, { onRestart: plain.rec('restart'), reward: REWARD, relic: null });
  assert.ok(!plain.$('.vr-res-kicker').classList.contains('has-relic'));
  assert.equal(plain.$('.vr-rs-relic'), null);
  assert.equal(plain.$('.vr-unlock.is-relic'), null);

  // a daily is always played without a relic: no mark even if one were passed; its unlock rows still show
  const daily = page();
  daily.ui.showResults({ ...SUMMARY, daily: true, relic: 'glass' }, { onRestart: daily.rec('restart'), reward: { ...REWARD, relicsUnlocked: [R.relicMark('glass')] }, relic: mark });
  assert.equal(daily.$('.vr-rs-relic'), null);
  assert.ok(!daily.$('.vr-res-kicker').classList.contains('has-relic'));
  assert.equal(daily.$$('.vr-unlock.is-relic').length, 1, 'a daily can unlock a relic (its achievement) – the row says so');

  // the builder alone
  assert.equal(relicMarkHtml(null), '');
  assert.match(relicMarkHtml(M.normRelicMark({ id: 'glass', name: '<x>', icon: 'heal', color: '#ff5c8a' })), /<b>&lt;x&gt;<\/b>/);
});

// --- ERFOLGE ---------------------------------------------------------------------------------------

test('ERFOLGE 2.2: a title reward gets the title chip (medal), credits keep the gift chip', () => {
  assert.match(rewardChips({ credits: 0, passXp: 0, skin: '', title: 'Glasläufer' }, 'Titel „Glasläufer“'), /^<span class="vr-rw-chip is-title"><svg class="vr-icon i-medal[^>]*>.*<\/svg>Titel „Glasläufer“<\/span>$/);
  assert.match(rewardChips({ credits: 0, passXp: 0, skin: '', title: 'Glasläufer' }, ''), /class="vr-rw-chip is-title"><svg class="vr-icon i-medal[^>]*>.*Glasläufer<\/span>$/);
  assert.match(rewardChips({ credits: 500, passXp: 0, skin: '', title: '' }, '500 Credits'), /^<span class="vr-rw-chip"><svg class="vr-icon i-gift/);
  assert.doesNotMatch(rewardChips({ credits: 500, passXp: 0, skin: '', title: 'X' }, '500 Credits + Titel'), /is-title/, 'a title among other rewards: the gift chip with the full text');

  const pg = page();
  pg.ui.showAchievements(AC.achievementsView(profileWith(['glass'], ['relicGlass'])), { onClose: pg.rec('close') });
  const won = pg.$('.vr-ac[data-id="relicGlass"]');
  assert.ok(won && won.classList.contains('is-done'));
  assert.equal(won.querySelector('.vr-rw-chip.is-title').textContent, 'Titel „Glasläufer“');
  assert.ok(won.querySelector('.vr-rw-chip.is-title svg.i-medal'));
  const open = pg.$('.vr-ac[data-id="relicSilence"]');
  assert.ok(open.querySelector('.vr-rw-chip.is-title svg.i-medal') && open.querySelector('.vr-ac-ico svg.i-mute'), 'Lautlos: the title chip and the mute symbol');
  const credits = pg.$$('.vr-ac').find((a) => a.querySelector('.vr-rw-chip.is-cr, .vr-rw-chip:not(.is-title)'));
  assert.ok(credits, 'the other achievements keep their chips');
  dom.advance(1000);
});
