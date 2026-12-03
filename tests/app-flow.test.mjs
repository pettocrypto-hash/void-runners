// App flows (node:test, 2.0 audit, package „App-Ablauf“): the whole game – src/main.js with its UI,
// simulation, meta layer and web services – booted on the fake browser of tests/app-harness.mjs, one
// child process per app start (tests/app-child.mjs: a killed and reopened app starts fresh as well).
// Covered: the orientation stays with the run (rotate hint, another window); a run continued while
// the page is still hidden is kept again, a page shown during the boot never drops it; a run
// continued in two windows pays once; the revive offer waits while the focus is elsewhere; „(Demo)“
// and the screen-reader singulars of the revive screen and the menu's SHOP; a kept run and a
// pending death wait for a session that can book them (meta layer broken or late).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defaultProfile, normalizeProfile } from '../src/meta/profile.js';
import { countAffordable, countAffordableAbilities } from '../src/meta/shop.js';

const CHILD = fileURLToPath(new URL('./app-child.mjs', import.meta.url));
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const NOW = Date.UTC(2026, 11, 3, 12); // the fake browser's clock (tests/app-harness.mjs)

/** A returning player: five runs behind them (menu, revive offers), every hint learned, today's login claimed. */
function save(settings = {}) {
  const p = defaultProfile(NOW - 86400000);
  p.stats.runs = 5;
  p.stats.deaths = 5;
  p.name = 'TESTER';
  for (const k of Object.keys(p.hints)) p.hints[k] = true;
  p.login = { lastDay: '2026-12-03', claims: 3 };
  Object.assign(p.settings, settings);
  return { 'voidrunners.save': JSON.stringify(p) };
}

/** One app start → the facts of its scenario and the storage it left behind. */
function start(job) {
  const r = spawnSync(process.execPath, [CHILD], { cwd: ROOT, input: JSON.stringify(job), encoding: 'utf8', maxBuffer: 64 << 20 });
  assert.equal(r.status, 0, r.stderr);
  const facts = JSON.parse(r.stdout);
  assert.equal(facts.failed, undefined, facts.failed);
  assert.deepEqual(facts.errors, [], 'no error in a frame, a timer or a handler');
  return facts;
}

const booked = (storage) => JSON.parse(storage['voidrunners.save']);

// A run played for 4 s, then the app went to the background and was killed: the kept run.
let kept = null;
function keptRun() {
  if (kept === null) {
    const f = start({ scenario: 'leave-run', storage: save() });
    assert.equal(f.kept, f.runId, 'leaving the app keeps the run');
    kept = f;
  }
  return kept;
}

test('orientation: „Hochformat verwenden“ in a landscape run is saved for the next run – the run keeps frame and layout', () => {
  const f = start({ scenario: 'landscape-hint', storage: save({ orientation: 'landscape' }) });
  assert.equal(f.during.sameRun, true);
  assert.equal(f.during.frame, true, 'the landscape frame (spawn, attack, leash)');
  assert.equal(f.during.cls, true, 'and the landscape layout stay for the whole run');
  assert.equal(f.during.setting, 'portrait', 'the choice is taken …');
  assert.equal(f.during.saved, 'portrait', '… and saved');
  assert.equal(f.during.button, 'Hochformat ab dem nächsten Run', 'the button says when it applies');
  assert.equal(f.during.disabled, true);
  assert.equal(f.after.results, true);
  assert.equal(f.after.cls, false, 'the results already show portrait');
  assert.deepEqual([f.after.button, f.after.disabled], ['Hochformat verwenden', false]);
  assert.deepEqual(f.next, { frame: false, cls: false }, 'the next run is a portrait run');
});

test('orientation: another window switching „Ausrichtung“ never turns a running run', () => {
  const f = start({ scenario: 'landscape-elsewhere', storage: save({ orientation: 'landscape' }) });
  assert.equal(f.setting, 'portrait', 'the other window’s save is adopted');
  assert.equal(f.frame, true);
  assert.equal(f.cls, true, 'the run stays landscape on screen');
});

test('run snapshot: a run continued while the page is still hidden is kept again – a second kill loses nothing', () => {
  const k = keptRun();
  // Android recreated the activity in the background (renderer killed): the page boots hidden
  const hidden = start({ scenario: 'look', storage: k.storage, hidden: true });
  assert.equal(hidden.hidden, true);
  assert.equal(hidden.runId, k.runId, 'the run is continued');
  assert.equal(hidden.kept, k.runId, 'and kept again right away (no hidden transition will come)');
  // … and the app process is killed again before the player is back: the next start still has it
  const again = start({ scenario: 'look', storage: hidden.storage });
  assert.equal(again.runId, k.runId, 'the same run once more');
  assert.equal(again.kept, null, 'visible: taken over, no longer kept');
  assert.equal(again.runs, 5, 'nothing booked on the way');
});

test('run snapshot: shown – or away and back – while the boot still loads, the kept run is continued, never dropped', () => {
  const k = keptRun();
  for (const hidden of [true, false]) {
    const how = hidden ? 'a hidden boot shown' : 'away and back during the boot';
    const f = start({ scenario: 'look', storage: k.storage, hidden, shownDuringBoot: true });
    assert.equal(f.hidden, false, how);
    assert.equal(f.runId, k.runId, how + ': the run goes on');
    assert.equal(f.kept, null, how + ': taken over (visible)');
    assert.equal(f.runs, 5, how + ': nothing booked');
  }
});

test('run snapshot: a run continued in a second window and booked there never pays twice', () => {
  const f = start({ scenario: 'two-windows', storage: save() });
  assert.ok(f.booked.xCredits > 0, 'the other window booked run X with its credits');
  assert.equal(f.booked.y, false, 'and then a run Y');
  assert.equal(f.sameRun, true, 'this window still holds X');
  assert.equal(f.results, true);
  assert.equal(f.duplicate, true, 'X ends here as already booked');
  assert.equal(f.credits, f.booked.credits, 'no second credit for X');
  assert.equal(f.runs, f.booked.runs, 'no second run counted');
  const p = booked(f.storage);
  assert.ok(p.recentRunIds.includes(f.x) && p.recentRunIds.includes('other-window-y'), 'both runs in the ring');
});

test('revive offer: the countdown waits while the focus is elsewhere (notification shade) and goes on from there', () => {
  const f = start({ scenario: 'revive-hold', storage: save() });
  assert.equal(f.offered, true);
  assert.equal(f.fine, 'Freiwilliges Werbevideo (Demo)', 'the web demo says its ads are a demo');
  // 12 s with the focus away – far past the 5 s offer, main.js's backstop and the hold's grace
  assert.equal(f.held.life, 'inactive');
  assert.equal(f.held.open, true, 'the offer is still there');
  assert.equal(f.held.results, false);
  assert.equal(f.held.runs, f.runs, 'nothing booked without a decision');
  assert.deepEqual(f.held.halves, ['paused', 'paused'], 'the ring stands still');
  assert.equal(f.back.open, true, 'focus back: the rest of the countdown runs');
  assert.deepEqual(f.back.halves, ['', '']);
  assert.equal(f.back.runs, f.runs);
  assert.equal(f.declined, true, 'then it declines itself as before');
  assert.equal(f.after, f.runs + 1, 'and the death is booked once');
});

test('revive screen: hold and resume, „(Demo)“ only in the web demo, „Noch 1 Sekunde“ for screen readers', () => {
  const f = start({ scenario: 'revive-screen' });
  assert.equal(f.demoDefault, 'Freiwilliges Werbevideo (Demo)', 'the default: the web demo');
  assert.equal(f.app, 'Freiwilliges Werbevideo', 'demo: false (the Play app with real ads)');
  assert.deepEqual(f.whileHeld, { open: true, picks: [], sec: '5' }, '20 s held: nothing ran out');
  assert.equal(f.openBefore, true, 'released with 4 s left: still open 2.9 s later');
  assert.deepEqual(f.labels, ['Noch 5 Sekunden', 'Noch 2 Sekunden', 'Noch 1 Sekunde']);
  assert.deepEqual(f.picks, ['decline'], 'ran out after the rest of its time');
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  assert.match(main, /ui\.showRevive\([^;]*demo: !NATIVE_APP/, 'main.js: "(Demo)" only outside the app');
});

test('menu: the SHOP button tells screen readers „1 Kauf“ in the singular, more in the plural', () => {
  const base = JSON.parse(save()['voidrunners.save']);
  const badge = (credits) => {
    const p = normalizeProfile({ ...structuredClone(base), credits }, { now: NOW });
    return countAffordable(p) + countAffordableAbilities(p); // views.menuModel → shopBadge
  };
  let lo = 0;
  let hi = 1e6;
  while (lo < hi) {
    const m = Math.floor((lo + hi) / 2);
    if (badge(m) >= 1) hi = m;
    else lo = m + 1;
  }
  assert.equal(badge(lo), 1, 'the cheapest purchase is one of its kind');
  const label = (credits) => {
    const storage = save();
    storage['voidrunners.save'] = JSON.stringify({ ...base, credits });
    const f = start({ scenario: 'look', storage, waitMs: 500 });
    assert.equal(f.scene, 'menu');
    return f.shopLabel;
  };
  assert.equal(label(lo), 'Shop – 1 Kauf möglich');
  assert.equal(label(1e6), `Shop – ${badge(1e6)} Käufe möglich`);
});

test('run snapshot: without a working meta layer the kept run waits – untouched by this session – for the next start', () => {
  const k = keptRun();
  const broken = start({ scenario: 'play-while-waiting', storage: k.storage, broken: './meta/progression.js' });
  assert.equal(broken.before, k.runId, 'not consumed at the start (it could not be booked)');
  assert.notEqual(broken.runId, k.runId, 'a run of this session …');
  assert.equal(broken.whileHidden, k.runId, '… never overwrites it');
  assert.equal(broken.afterReturn, k.runId, '… nor drops it');
  const next = start({ scenario: 'look', storage: broken.storage });
  assert.equal(next.runId, k.runId, 'the next start continues it');
  assert.equal(next.kept, null);
});

test('run snapshot: a meta layer that arrives late books the kept run once; the run started in its place stays', () => {
  const k = keptRun();
  const f = start({ scenario: 'look', storage: k.storage, late: true });
  assert.notEqual(f.runId, null);
  assert.notEqual(f.runId, k.runId, 'the run the boot started without the meta layer stays on screen');
  assert.equal(f.kept, null, 'the kept run is taken over …');
  assert.equal(f.runs, 6, '… and booked as ended');
  assert.equal(f.lastRunId, k.runId);
  assert.deepEqual(f.recentRunIds, [k.runId]);
  const again = start({ scenario: 'look', storage: f.storage });
  assert.equal(again.runs, 6, 'never twice');
});

test('pending death: waits for a session that can book it, then is booked once', () => {
  const k = keptRun();
  const summary = { ...JSON.parse(k.storage['voidrunners.run']).summary, outcome: 'dead' };
  const storage = { ...save(), 'voidrunners.pendingDeath': JSON.stringify({ summary }) };
  const broken = start({ scenario: 'look', storage, broken: './meta/progression.js' });
  assert.equal(broken.pendingDeath, true, 'kept: this session cannot book it');
  assert.equal(broken.runs, 5);
  const next = start({ scenario: 'look', storage: broken.storage });
  assert.equal(next.pendingDeath, false);
  assert.equal(next.runs, 6, 'booked by the next start');
  assert.equal(next.lastRunId, summary.runId);
  const again = start({ scenario: 'look', storage: next.storage });
  assert.equal(again.runs, 6, 'once');
});
