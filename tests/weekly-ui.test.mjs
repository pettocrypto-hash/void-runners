// 2.2 C weekly challenge, UI side (PLAN-2.2.md §3 C, plan C §5 „U“) in the small DOM of tests/fake-dom.mjs:
// - the normalizers of src/ui/models.js drop garbage (normWeekly, normWeeklyResult, normWeeklyMenu, weekKey);
// - the DAILY window (screens/daily.js): without a week (or without onPlayWeekly) the daily alone, exactly as before;
//   with one the tabs DAILY | WOCHE – the week's runner, zone, mutators (icon and colour), time left, the three tiers
//   with goal, reward and a check mark, the own best and board, the rules line; SPIELEN and Enter play the open tab
//   (onPlay / onPlayWeekly), ← / → and a tap switch tabs (onTab), the window opens on the unplayed challenge;
// - the menu's DAILY dot also lights while this week is unplayed (screens/menu.js hubState);
// - the results (screens/results.js): the weekly card with the tier reached and „schon erhalten" for tiers an
//   earlier run paid, no heat change and no relic mark in a weekly run, the kicker WOCHEN-HERAUSFORDERUNG;
// - the ranking (screens/ranking.js): a third tab only with a weekly board, the relic mark in rows that carry one,
//   the 'plan' note; the pause's „Bestwert der Woche"; the portal's mark WOCHE.
// The view models come from the real meta layer (views.weeklyModel / weeklyResultModel, weekly.recordWeekly) at the
// plan's first week. Where the tabs sit in landscape (SPIELEN without scrolling): tests/ui-screens.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDocument, fakeEvent, installDom } from './fake-dom.mjs';

let clock = 1000; // the tap guard of the screens reads performance.now() (src/ui/dom.js now)
Object.defineProperty(globalThis, 'performance', { configurable: true, writable: true, value: { now: () => clock } });
installDom();
const { createUI } = await import('../src/ui/ui.js');
const { CONFIG } = await import('../src/config.js');
const M = await import('../src/ui/models.js');
const { weeklyCardHtml } = await import('../src/ui/screens/results.js');
const { rowRelic } = await import('../src/ui/screens/ranking.js');
const { hasIcon } = await import('../src/ui/icons.js');
const P = await import('../src/meta/profile.js');
const V = await import('../src/meta/views.js');
const W = await import('../src/meta/weekly.js');
const { weekPlan, weekSeed } = await import('../src/meta/weekplan.js');

const WEEK = '2026-12-07'; // row 1 of the plan: VEX, zone 1, EINZELKÄMPFER
const NOW = Date.UTC(2026, 11, 8, 12); // its Tuesday
const PLAN = weekPlan(WEEK);
const NB = ' '; // t() joins number and unit with a no-break space

const fresh = () => P.normalizeProfile(P.defaultProfile(NOW - 1000), { now: NOW });
let seq = 0;
/** A finished weekly run of WEEK as the simulation reports it (plan row runner, zone, mutators). */
function weekRun(over = {}) {
  return {
    runId: 'wu' + ++seq, outcome: 'dead', retention: 0.35, credits: 100, creditsKept: 35, time: 100, kills: 300, level: 10,
    zoneIndex: PLAN.zoneIndex, characterId: PLAN.characterId, heat: 0, daily: false, seed: weekSeed(WEEK), weekly: WEEK,
    mutators: PLAN.mutators.slice(), bossKilled: false, zoneCleared: false, portalsOpened: 0, abandoned: false, miniBossKills: 0,
    bestCombo: 10, damageDealt: 1000, weapons: [{ id: 'plasma', level: 3, evolved: false }], passives: {}, evolutions: [], enemyKills: {},
    ...over,
  };
}
const REWARD = { credits: 35, balance: 1035, balanceBefore: 1000, heatBefore: 2, heatAfter: 3, records: [], duplicate: false };

/** A page with the game's UI; sounds and handler calls recorded, keys to the newest UI's keydown listener. */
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
  const listeners = window.listeners.get('keydown') || [];
  const onKey = listeners[listeners.length - 1];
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

/** The DAILY window of `profile` with the week (dailyModelNow in main.js: { ...daily, weekly }), past its tap guard. */
function openDaily(pg, profile, opts = {}, weekly = V.weeklyModel(profile, NOW)) {
  pg.ui.showDaily({ ...V.dailyModel(profile, NOW), weekly }, { onPlay: pg.rec('play'), onClose: pg.rec('close'), onPlayWeekly: pg.rec('playWeekly'), onTab: pg.rec('tab'), ...opts });
  clock += 300; // the shell's tap guard (260 ms)
}

// --- normalizers --------------------------------------------------------------------------------

test('weekly UI 2.2 C: the normalizers drop garbage – the week tab, the results card, the menu part', () => {
  assert.equal(M.weekKey('2026-12-07'), '2026-12-07');
  for (const bad of [null, '', '2026-12-7', '07.12.2026', 20261207, {}, '2026-12-07"x']) assert.equal(M.weekKey(bad), null, String(bad));

  assert.equal(M.normWeekly(null), null);
  assert.equal(M.normWeekly({ week: 'nope' }), null, 'no week key: the window stays the daily alone');
  const w = M.normWeekly({
    week: WEEK, title: 'WOCHE 07.12.', characterId: 'vex', zoneIndex: 0, endsInMs: 5000, played: false, tier: 7, runs: -3,
    mutators: [{ id: 'single', name: 'EINZELKÄMPFER', desc: 'x', icon: 'user', color: '#ffd23f' }, { id: 'single' }, { id: 'elite', icon: '<svg>', color: 'red;x' }, { id: '<b>' }, 'junk'],
    tiers: [{ goalText: 'a', rewardText: 'r', credits: 100, passXp: 100, done: false }, null, { goalText: 'c' }, { goalText: 'too many' }],
    rulesText: 'Heat 0', board: [{ score: 10, time: 70 }, { score: 0, time: 0 }],
  });
  assert.equal(w.week, WEEK);
  assert.deepEqual(w.mutators.map((x) => x.id), ['single', 'elite'], 'each id once, unsafe ids dropped');
  assert.deepEqual([w.mutators[1].icon, w.mutators[1].color, w.mutators[1].name], ['star', '#3ef6ff', 'ELITE'], 'unsafe icon and colour fall back');
  assert.equal(w.tier, 3, 'the tier is capped at the three tiers');
  assert.equal(w.runs, 0);
  assert.equal(w.tiers.length, 3, 'three tiers at most');
  assert.ok(w.tiers.every((x) => x.done), 'tier 3 paid: every tier done');
  assert.deepEqual(w.tiers.map((x) => x.tier), [1, 2, 3]);
  assert.equal(w.board.length, 1, 'empty board entries dropped (normDaily)');
  assert.equal(w.played, true, 'an attempt on the board');
  assert.equal(w.rewardAvailable, false, 'the week has no first-run reward of the daily');
  assert.equal(w.tries, null);

  assert.equal(M.normWeeklyResult(null), null);
  assert.equal(M.normWeeklyResult({ week: 'x' }), null);
  const r = M.normWeeklyResult({
    week: WEEK, score: 1234.7, best: -5, rank: 2, tierBefore: 1, tier: 2,
    tiers: [{ paidNow: true, statusText: '+100' }, { paidNow: true, statusText: '+150 Credits' }, {}],
    reward: { credits: 150, passXp: 150, text: '150 Credits + 150 Pass-XP' },
  });
  assert.deepEqual([r.score, r.best, r.rank, r.tierBefore, r.tier], [1234, 0, 2, 1, 2]);
  assert.deepEqual(r.tiers.map((x) => [x.paidNow, x.earlier, x.done]), [[false, true, true], [true, false, true], [false, false, false]], 'a tier paid before is never "now"');
  assert.equal(r.tiers[2].statusText, '–');
  assert.equal(M.normWeeklyResult({ week: WEEK, reward: { credits: 0, passXp: 0 } }).reward, null);

  assert.equal(M.normMenuExtras({}).weekly, null);
  assert.deepEqual(M.normMenuExtras({ weekly: { played: 'yes', tier: 9 } }).weekly, { played: false, tier: 3 });
  assert.deepEqual(M.normMenuExtras({ weekly: { played: true, tier: 1 } }).weekly, { played: true, tier: 1 });

  // every icon the week uses exists (only existing icons, PLAN §3 U)
  for (const id of CONFIG.weekly.mutators.order) assert.ok(hasIcon(CONFIG.weekly.mutators[id].icon), id);
  for (const id of ['medal', 'check', 'lock', 'daily', 'trophy', 'clock', 'info', 'play']) assert.ok(hasIcon(id), id);
});

// --- the DAILY window -----------------------------------------------------------------------------

test('DAILY window 2.2 C: without a week (or without onPlayWeekly) the daily alone, as before – no tabs, SPIELEN plays the daily', () => {
  const p = fresh();
  const daily = V.dailyModel(p, NOW);
  const html = [];
  for (const [model, extra] of [[daily, {}], [{ ...daily, weekly: null }, { onPlayWeekly() {} }], [{ ...daily, weekly: V.weeklyModel(p, NOW) }, {}]]) {
    const pg = page();
    pg.ui.showDaily(model, { onPlay: pg.rec('play'), onClose: pg.rec('close'), ...extra });
    clock += 300;
    assert.equal(pg.$('.vr-dl-tabs'), null, 'no tabs');
    assert.equal(pg.$('.vr-sheet-sub'), null, 'no sub line at all');
    assert.equal(pg.$('.vr-dailys').className, 'vr-screen vr-sheet vr-dailys');
    assert.equal(pg.$('.vr-sheet-title span').textContent, 'DAILY');
    assert.equal(pg.$('.vr-wk-tiers'), null);
    html.push(pg.$('.vr-dailys').innerHTML);
    assert.equal(pg.key('ArrowRight'), false, 'arrows are not taken');
    pg.key('Enter');
    assert.deepEqual(pg.calls, [['play']]);
  }
  assert.equal(html[1], html[0], 'weekly null: the same window');
  assert.equal(html[2], html[0], 'a week without onPlayWeekly: the same window');
});

test('DAILY window 2.2 C: the tabs DAILY | WOCHE – the week shows runner, zone, mutators, time left, tiers, board and rules; SPIELEN plays the open tab', async () => {
  const pg = page();
  const p = fresh();
  openDaily(pg, p);
  const tabs = pg.$$('.vr-dl-tab');
  assert.deepEqual(tabs.map((b) => b.getAttribute('data-tab')), ['daily', 'weekly']);
  assert.deepEqual(tabs.map((b) => b.textContent), ['DAILY', 'WOCHE']);
  assert.equal(pg.$('.vr-dl-tabs').parentNode, pg.$('.vr-sheet-sub'), 'in the sub line – outside the scrolling body');
  assert.ok(tabs[0].classList.contains('is-on') && tabs[0].getAttribute('aria-selected') === 'true', 'both unplayed: DAILY first');
  assert.ok(tabs[0].querySelector('.vr-dl-tab-dot') && tabs[1].querySelector('.vr-dl-tab-dot'), 'a dot on each unplayed challenge');
  assert.ok(pg.$('.vr-dailys').classList.contains('has-week') && !pg.$('.vr-dailys').classList.contains('is-week'));
  assert.equal(pg.$('.vr-sheet-title span').textContent, 'DAILY');
  assert.ok(pg.$('.vr-dl-reward'), 'the daily tab keeps its body');

  pg.tap(tabs[1]);
  assert.deepEqual(pg.calls.splice(0), [['tab', 'weekly']]);
  assert.deepEqual(await pg.heard(), ['toggle']);
  const root = pg.$('.vr-dailys');
  assert.ok(root.classList.contains('is-week'));
  assert.equal(pg.$('.vr-dl-tab.is-on').getAttribute('data-tab'), 'weekly');
  assert.equal(pg.$('.vr-sheet-title span').textContent, 'WOCHE 07.12.');
  assert.ok(pg.$('.vr-sheet-title svg.i-medal'), 'the medal of the tiers (calendar is the daily icon)');
  assert.equal(pg.$('.vr-sheet-chip').textContent, '0/3');
  assert.equal(pg.$('.vr-sheet-chip').getAttribute('aria-label'), 'Stufe 0 von 3');
  assert.match(pg.$('.vr-sheet-in').getAttribute('style'), /--a:#ff3df2/, 'the week\'s pink accent');
  // runner and zone of the plan row
  assert.equal(pg.$('.vr-dl-kicker').textContent, 'Diese Woche für alle');
  assert.equal(pg.$('.vr-dl-char b').textContent, CONFIG.characters[PLAN.characterId].name);
  assert.match(pg.$('.vr-dl-zone').textContent, new RegExp('^ZONE ' + (PLAN.zoneIndex + 1)));
  // the mutators with icon and colour
  const muts = pg.$$('.vr-wk-mut');
  assert.equal(muts.length, PLAN.mutators.length);
  const def = CONFIG.weekly.mutators[PLAN.mutators[0]];
  assert.equal(muts[0].getAttribute('data-mutator'), PLAN.mutators[0]);
  assert.equal(muts[0].querySelector('b').textContent, def.name);
  assert.equal(muts[0].querySelector('small').textContent, def.desc);
  assert.ok(muts[0].querySelector('svg.i-' + def.icon));
  assert.match(muts[0].getAttribute('style'), new RegExp('--m:' + def.color));
  // time left: until Monday 00:00 UTC (5 days 12 h from Tuesday noon)
  assert.equal(pg.$('.vr-dl-left').textContent, '5' + NB + 'Tage');
  // the tiers: goal, reward, no check yet
  const tiers = pg.$$('.vr-wk-tier');
  assert.equal(tiers.length, 3);
  assert.deepEqual(tiers.map((x) => x.querySelector('.vr-wk-goal small').textContent), ['Stufe 1', 'Stufe 2', 'Stufe 3']);
  assert.equal(tiers[0].querySelector('.vr-wk-goal').textContent, 'Stufe 1Ein Run von mindestens 1:00');
  assert.match(tiers[2].querySelector('.vr-wk-goal').textContent, /^Stufe 3Besiege /);
  assert.match(tiers[0].querySelector('.vr-wk-rw').textContent, /^100\sCredits/);
  assert.ok(tiers.every((x) => !x.classList.contains('is-done') && !x.querySelector('svg.i-check')));
  // rules and the empty board of the week
  assert.match(pg.$('.vr-dl-rules span').textContent, /^Heat 0 · ohne Shop-Boni · beliebig viele Versuche/);
  assert.match(pg.$('.vr-dl-empty').textContent, /^Noch kein Versuch diese Woche\./);
  assert.equal(pg.$('.vr-dl-board').getAttribute('aria-label'), 'Bestenliste der Woche');
  assert.equal(pg.$('.vr-dl-reward'), null, 'no daily reward line in the week');
  assert.equal(pg.$('.vr-dl-best'), null, 'no best yet');

  // SPIELEN plays the week: the window closes first, then onPlayWeekly – never onPlay
  pg.tap('[data-act="play"]');
  assert.deepEqual(pg.calls.splice(0), [['playWeekly']]);
  assert.ok(pg.$('.vr-dailys').classList.contains('is-leaving'));
  assert.ok((await pg.heard()).includes('start'));

  // Enter plays the open tab; ← / → switch
  const pg2 = page();
  openDaily(pg2, p);
  assert.equal(pg2.key('ArrowRight'), true, 'with two tabs the arrows are taken');
  assert.equal(pg2.$('.vr-dl-tab.is-on').getAttribute('data-tab'), 'weekly');
  assert.deepEqual(pg2.calls.splice(0), [['tab', 'weekly']]);
  pg2.key('ArrowLeft');
  assert.equal(pg2.$('.vr-dl-tab.is-on').getAttribute('data-tab'), 'daily');
  pg2.calls.length = 0;
  pg2.key('Enter');
  assert.deepEqual(pg2.calls, [['play']], 'on DAILY: the daily');
  const pg3 = page();
  openDaily(pg3, p, { tab: 'weekly' });
  assert.equal(pg3.$('.vr-dl-tab.is-on').getAttribute('data-tab'), 'weekly', 'opts.tab opens that tab');
  pg3.key('Enter');
  assert.deepEqual(pg3.calls, [['playWeekly']], 'on WOCHE: the week');
});

test('DAILY window 2.2 C: tiers paid this week get their check mark, the own best and board show; it opens on the unplayed challenge; a vanished week falls back to DAILY', () => {
  const p = fresh();
  // one run that reached tier 2 (4:00 survived)
  const rec = W.recordWeekly(p, weekRun({ time: 250 }), NOW);
  assert.equal(rec.tier, 2, 'meta paid tiers 1 and 2');
  const pg = page();
  openDaily(pg, p, { tab: 'weekly' });
  const tiers = pg.$$('.vr-wk-tier');
  assert.deepEqual(tiers.map((x) => x.classList.contains('is-done')), [true, true, false]);
  assert.ok(tiers[0].querySelector('.vr-wk-n svg.i-check') && tiers[1].querySelector('.vr-wk-n svg.i-check'));
  assert.equal(tiers[2].querySelector('.vr-wk-n').textContent, '3');
  assert.match(tiers[0].getAttribute('aria-label'), /, erreicht$/);
  assert.equal(pg.$('.vr-sheet-chip').textContent, '2/3');
  assert.equal(pg.$('.vr-dl-best b').textContent, rec.best.toLocaleString('de-DE'));
  assert.equal(pg.$$('.vr-dl-row:not(.is-head)').length, 1, 'the week\'s attempt on its board');
  assert.equal(pg.$('.vr-dl-tab[data-tab="weekly"] .vr-dl-tab-dot'), null, 'played: no dot on WOCHE');

  // the daily played, the week not: the window opens on WOCHE
  const q = fresh();
  const daily = { ...V.dailyModel(q, NOW), played: true, board: [{ score: 500, time: 90, kills: 10 }] };
  const pg2 = page();
  pg2.ui.showDaily({ ...daily, weekly: V.weeklyModel(q, NOW) }, { onPlay: pg2.rec('play'), onPlayWeekly: pg2.rec('playWeekly') });
  assert.equal(pg2.$('.vr-dl-tab.is-on').getAttribute('data-tab'), 'weekly');
  // both played: DAILY
  const pg3 = page();
  pg3.ui.showDaily({ ...daily, weekly: V.weeklyModel(p, NOW) }, { onPlay: pg3.rec('play'), onPlayWeekly: pg3.rec('playWeekly') });
  assert.equal(pg3.$('.vr-dl-tab.is-on').getAttribute('data-tab'), 'daily');

  // an update while open: a new attempt patches the week; the week going away falls back to the daily alone
  W.recordWeekly(p, weekRun({ time: 500, bossKilled: true, zoneCleared: true }), NOW);
  pg.ui.updateDaily({ ...V.dailyModel(p, NOW), weekly: V.weeklyModel(p, NOW) });
  assert.deepEqual(pg.$$('.vr-wk-tier').map((x) => x.classList.contains('is-done')), [true, true, true]);
  assert.ok(pg.$('.vr-sheet-chip').classList.contains('is-done'));
  pg.ui.updateDaily({ ...V.dailyModel(p, NOW), weekly: null });
  assert.equal(pg.$('.vr-dl-tabs'), null);
  assert.equal(pg.$('.vr-sheet-title span').textContent, 'DAILY');
  pg.key('Enter');
  assert.deepEqual(pg.calls.filter((c) => c[0] !== 'tab'), [['play']]);
});

test('DAILY window 2.2 C: the daily tab with its tries used up still lets the week be played', () => {
  const p = fresh();
  const daily = { ...V.dailyModel(p, NOW), tries: { max: 3, used: 3, left: 0, text: '0 von 3 Versuchen übrig' } };
  const pg = page();
  pg.ui.showDaily({ ...daily, weekly: V.weeklyModel(p, NOW) }, { onPlay: pg.rec('play'), onPlayWeekly: pg.rec('playWeekly') });
  clock += 300;
  assert.equal(pg.$('.vr-dl-tab.is-on').getAttribute('data-tab'), 'weekly', 'no daily left: WOCHE first');
  assert.equal(pg.$('[data-act="play"]').disabled, false);
  pg.tap('[data-tab="daily"]');
  assert.equal(pg.$('[data-act="play"]').disabled, true, 'MORGEN WIEDER on DAILY');
  assert.equal(pg.$('.vr-dl-tab[data-tab="daily"] .vr-dl-tab-dot'), null);
  pg.key('Enter');
  assert.deepEqual(pg.calls, []);
  pg.key('ArrowRight');
  pg.key('Enter');
  assert.deepEqual(pg.calls, [['playWeekly']]);
});

// --- the menu ---------------------------------------------------------------------------------------

test('menu 2.2 C: the DAILY tile\'s dot also lights while this week is unplayed', () => {
  const p = fresh();
  const dot = (model) => {
    const pg = page();
    pg.ui.showMenu(model, { armMs: 0, onDaily() {}, onStart() {} });
    const tile = pg.$('[data-hub="daily"]');
    return !!tile.querySelector('.vr-hub-dot');
  };
  const base = V.menuModel(p, NOW);
  assert.deepEqual(base.weekly, { played: false, tier: 0 });
  const playedDaily = { ...base.daily, played: true };
  assert.equal(dot({ ...base, daily: playedDaily }), true, 'daily played, the week not: the dot');
  assert.equal(dot({ ...base, daily: playedDaily, weekly: { played: true, tier: 1 } }), false, 'both played: none');
  assert.equal(dot({ ...base, daily: playedDaily, weekly: null }), false, 'no week: as before 2.2');
  assert.equal(dot({ ...base, weekly: { played: true, tier: 0 } }), true, 'the daily unplayed: as before');
  assert.equal(dot({ ...base, daily: null, weekly: { played: false, tier: 0 } }), true, 'no daily part, the week unplayed');
  // the real profile after a weekly run
  W.recordWeekly(p, weekRun(), NOW);
  assert.deepEqual(V.menuModel(p, NOW).weekly, { played: true, tier: 1 });
});

// --- the results ------------------------------------------------------------------------------------

test('results 2.2 C: the weekly card – tier reached now, „schon erhalten" for tiers paid earlier; no heat change, no relic mark, its own kicker', () => {
  const p = fresh();
  W.recordWeekly(p, weekRun({ time: 80 }), NOW); // tier 1 paid by an earlier run
  const s = weekRun({ time: 500, bossKilled: true, zoneCleared: true, outcome: 'extracted', portalsOpened: 4 });
  const rec = W.recordWeekly(p, s, NOW);
  assert.deepEqual([rec.tierBefore, rec.tier], [1, 3]);
  const pg = page();
  pg.ui.showResults(s, { onRestart: pg.rec('restart'), onMenu: pg.rec('menu'), reward: { ...REWARD, weekly: rec }, weekly: V.weeklyResultModel(rec), relic: { id: 'glass', name: 'Glasherz', icon: 'heal', color: '#ff5c8a' } });
  const card = pg.$('.vr-rd.is-week');
  assert.ok(card, 'the weekly card');
  assert.equal(card.querySelector('.vr-rd-top span').textContent, 'WOCHEN-ERGEBNIS');
  assert.equal(card.querySelector('.vr-rd-score').textContent, rec.score.toLocaleString('de-DE'));
  const rows = card.querySelectorAll('.vr-rwk-tier');
  assert.equal(rows.length, 3);
  assert.ok(rows[0].classList.contains('is-earlier'));
  assert.equal(rows[0].querySelector('.vr-rwk-st').textContent, 'schon erhalten');
  for (const r of [rows[1], rows[2]]) {
    assert.ok(r.classList.contains('is-now'));
    assert.match(r.querySelector('.vr-rwk-st').textContent, /^\+\d+\sCredits/);
  }
  assert.ok([...rows].every((r) => r.querySelector('svg.i-check')));
  assert.equal(pg.$('.vr-rw-heat'), null, 'heat stays in the week: no heat change, even with heatBefore ≠ heatAfter');
  assert.ok(pg.$('.vr-rw-bal'), 'the balance still counts up');
  assert.equal(pg.$('.vr-res-kicker .vr-weekly').textContent, 'WOCHEN-HERAUSFORDERUNG');
  assert.equal(pg.$('.vr-rs-relic'), null, 'never a relic mark in the week');
  assert.equal(pg.$('.vr-rd:not(.is-week)'), null, 'no daily card');

  // a run of the week that paid nothing new: every reached tier „schon erhalten", the rest open
  const again = weekRun({ time: 300 });
  const rec2 = W.recordWeekly(p, again, NOW);
  const pg2 = page();
  pg2.ui.showResults(again, { onRestart: pg2.rec('restart'), reward: { ...REWARD, weekly: rec2 }, weekly: V.weeklyResultModel(rec2) });
  assert.deepEqual(pg2.$$('.vr-rwk-st').map((x) => x.textContent), ['schon erhalten', 'schon erhalten', 'schon erhalten']);

  // the same reward on a normal run: heat change as before, no weekly card even if a model were passed
  const plain = { ...s, weekly: undefined, mutators: undefined, seed: 'x' };
  const pg3 = page();
  pg3.ui.showResults(plain, { onRestart: pg3.rec('restart'), reward: REWARD, weekly: V.weeklyResultModel(rec) });
  assert.ok(pg3.$('.vr-rw-heat'), 'a normal run shows its heat change');
  assert.equal(pg3.$('.vr-rd.is-week'), null);
  assert.equal(pg3.$('.vr-weekly'), null);
  // a daily wins over a stray week key
  const pg4 = page();
  pg4.ui.showResults({ ...s, daily: true }, { onRestart: pg4.rec('restart'), reward: REWARD, weekly: V.weeklyResultModel(rec) });
  assert.equal(pg4.$('.vr-rd.is-week'), null);
  assert.ok(pg4.$('.vr-res-kicker .vr-daily'));

  assert.equal(weeklyCardHtml(null), '');
  assert.match(weeklyCardHtml(M.normWeeklyResult({ week: WEEK, tiers: [{ goalText: '<x>' }] })), /&lt;x&gt;/);
});

// --- ranking, pause, portal --------------------------------------------------------------------------

test('ranking 2.2 C: a third tab WOCHE only with a weekly board; the week is a fair board; a relic mark in the rows that carry one; the plan note', async () => {
  const boards2 = [{ id: 'alltime', label: 'ALLZEIT', note: 'a' }, { id: 'daily-2026-12-08', label: 'DAILY HEUTE', note: 'b' }];
  const boards3 = [...boards2, { id: 'weekly-' + WEEK, label: 'WOCHE', note: 'Fair: gleiche Welt für alle' }];
  const entries = [
    { rank: 1, name: 'ALPHA', score: 900, characterId: 'vex', zoneIndex: 0, relic: 'glass' },
    { rank: 2, name: 'BETA', score: 800, characterId: 'nova', zoneIndex: 1, relic: { id: 'rush' } },
    { rank: 3, name: 'GAMMA', score: 700, characterId: 'krait', zoneIndex: 0, relic: '<script>' },
    { rank: 4, name: 'DELTA', score: 600, characterId: 'vex', zoneIndex: 0 },
  ];
  const show = (boards, board, extra = {}) => {
    const pg = page();
    pg.ui.showRanking({ view: 'list', board, boards, entries, me: null, ...extra }, { onClose: pg.rec('close'), onBoard: pg.rec('board'), onRefresh: pg.rec('refresh') });
    clock += 300;
    return pg;
  };
  const two = show(boards2, 'alltime');
  assert.equal(two.$$('.vr-rk-tab').length, 2);
  assert.ok(!two.$('.vr-rk-tabs').classList.contains('is-3'), 'two boards: the halves as before');
  const three = show(boards3, 'alltime');
  assert.deepEqual(three.$$('.vr-rk-tab').map((b) => b.textContent), ['ALLZEIT', 'DAILY HEUTE', 'WOCHE']);
  assert.ok(three.$('.vr-rk-tabs').classList.contains('is-3'));
  three.tap(three.$$('.vr-rk-tab')[2]);
  assert.deepEqual(three.calls, [['board', 'weekly-' + WEEK]]);
  // on the week: the fair board's check mark
  const week = show(boards3, 'weekly-' + WEEK);
  assert.ok(week.$('.vr-rk-note svg.i-check'), 'the week is fair like the daily');
  assert.ok(show(boards3, 'daily-2026-12-08').$('.vr-rk-note svg.i-check'));
  assert.ok(show(boards3, 'alltime').$('.vr-rk-note svg.i-info'));
  // relic marks: a known id or mark, named and coloured from CONFIG.relics; garbage and no relic: none
  const rows = week.$$('.vr-rk-row');
  const tag0 = rows[0].querySelector('.vr-rk-relic');
  assert.equal(tag0.textContent, 'Glasherz');
  assert.ok(tag0.querySelector('svg.i-' + CONFIG.relics.glass.icon));
  assert.match(tag0.getAttribute('style'), new RegExp('--r:' + CONFIG.relics.glass.color));
  assert.equal(tag0.getAttribute('title'), 'Relikt: Glasherz');
  assert.equal(rows[1].querySelector('.vr-rk-relic').textContent, CONFIG.relics.rush.name);
  assert.equal(rows[2].querySelector('.vr-rk-relic'), null);
  assert.equal(rows[3].querySelector('.vr-rk-relic'), null);
  assert.equal(rowRelic(null), null);
  assert.equal(rowRelic('order'), null, 'never the order list as a relic');
  assert.equal(rowRelic('glass').name, 'Glasherz');
  assert.deepEqual(rowRelic('future'), { id: 'future', name: 'future', icon: 'trophy', color: '#3ef6ff' }, 'an unknown id (a newer app) keeps a neutral mark');
  // the server plays another weekly plan: its own note instead of "not reachable"
  const plan = show(boards3, 'weekly-' + WEEK, { entries: [], error: 'plan' });
  assert.equal(plan.$('.vr-shop-empty').textContent, 'Der Server spielt diese Woche einen anderen Plan – nach einem Update passt es wieder.');
});

test('pause 2.2 C: „Bestwert der Woche" in a weekly run; the daily line as before', () => {
  const line = (opts) => {
    const pg = page();
    pg.ui.showPause({}, { onResume() {}, onQuit() {}, onSetting() {}, dailyScore: 1200, ...opts });
    const el = pg.$('.vr-pause-daily');
    return el ? [el.textContent, el.classList.contains('is-week')] : null;
  };
  assert.deepEqual(line({ weeklyBest: 23456 }), ['Punkte 1.200·Bestwert der Woche 23.456', true]);
  assert.deepEqual(line({ dailyBest: 23456 }), ['Punkte 1.200·Bestwert heute 23.456', false]);
  assert.deepEqual(line({ dailyBest: 500, weeklyBest: 900 }), ['Punkte 1.200·Bestwert heute 500', false], 'the daily wins');
  assert.equal(line({ weeklyBest: 0 }), null, 'no best yet: no line');
  assert.equal(line({}), null);
});

test('portal 2.2 C: the mark WOCHE in a weekly run – heat stays and the points note, like the daily', () => {
  const model = { credits: 300, keepExtract: 300, keepDeath: 90, retentionPct: 30, heat: 0, heatAfterExtract: 0, heatAfterDeath: 0, time: 120, final: false, index: 2, heatStep: null };
  const show = (extra) => {
    const pg = page();
    pg.ui.showPortal({ ...model, ...extra }, { onExtract() {}, onContinue() {} });
    return pg;
  };
  const week = show({ weekly: true });
  assert.equal(week.$('.vr-daily-tag').textContent, 'WOCHE');
  assert.ok(week.$('.vr-daily-tag').classList.contains('is-week'));
  assert.equal(week.$$('.vr-stake-heat.is-same').length, 2, 'Heat bleibt on both sides');
  assert.ok(week.$('.vr-heat-note.is-daily'), 'the points note (the week counts the daily\'s points)');
  const daily = show({ daily: true, weekly: true });
  assert.equal(daily.$('.vr-daily-tag').textContent, 'DAILY CHALLENGE', 'the daily wins');
  assert.ok(!daily.$('.vr-daily-tag').classList.contains('is-week'));
  assert.equal(show({}).$('.vr-daily-tag'), null, 'a normal run: no mark');
});
