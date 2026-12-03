// App flows (node:test, 2.0 audit, package „App-Ablauf“): the whole game – src/main.js with its UI,
// simulation, meta layer and web services – booted on the fake browser of tests/app-harness.mjs, one
// child process per app start (tests/app-child.mjs: a killed and reopened app starts fresh as well).
// Covered: the orientation stays with the run (rotate hint, another window); a run continued while
// the page is still hidden is kept again, a page shown during the boot never drops it; a run
// continued in two windows pays once; the revive offer waits while the focus is elsewhere; „(Demo)“
// and the screen-reader singulars of the revive screen and the menu's SHOP; a kept run and a
// pending death wait for a session that can book them (meta layer broken); a late meta layer
// (2.0.1): the kept run goes on at once and is booked once, as it ended; auto quality under a 30-Hz
// cap and on a GPU-bound phone (2.0.1); the menu's Werkslack chip in the runner's own colour (2.0.2).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { CONFIG } from '../src/config.js';
import { defaultProfile, normalizeProfile } from '../src/meta/profile.js';
import { countAffordable, countAffordableAbilities } from '../src/meta/shop.js';
import { parseCss } from './css-cascade.mjs';

const CHILD = fileURLToPath(new URL('./app-child.mjs', import.meta.url));
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const NOW = Date.UTC(2026, 11, 3, 12); // the fake browser's clock (tests/app-harness.mjs)

/** A returning player: five runs behind them (menu, revive offers), every hint learned, today's login claimed. */
function save(settings = {}, fields = {}) {
  const p = defaultProfile(NOW - 86400000);
  p.stats.runs = 5;
  p.stats.deaths = 5;
  p.name = 'TESTER';
  for (const k of Object.keys(p.hints)) p.hints[k] = true;
  p.login = { lastDay: '2026-12-03', claims: 3 };
  Object.assign(p.settings, settings);
  Object.assign(p, fields);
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

// The audit's probe: a run worth 500 credits on heat 3, left and killed in the background.
let keptRich = null;
function keptRichRun() {
  if (keptRich === null) {
    const f = start({ scenario: 'leave-run', storage: save({}, { heat: 3, bestHeat: 3 }), credits: 500 });
    assert.equal(f.kept, f.runId);
    assert.equal(f.heat, 3);
    keptRich = f;
  }
  return keptRich;
}

const LOST = 'Der letzte Run ließ sich nicht fortsetzen – er wurde als beendet gewertet';
/** No step of a scenario showed the "could not be resumed" toast. */
function noLostToast(facts, how) {
  for (const [k, v] of Object.entries(facts)) if (v && Array.isArray(v.toasts)) assert.ok(!v.toasts.includes(LOST), `${how} (${k}): no „ließ sich nicht fortsetzen“`);
}

test('orientation: „Hochformat verwenden“ in a landscape run is saved and applies after the run – the run keeps frame and layout', () => {
  const f = start({ scenario: 'landscape-hint', storage: save({ orientation: 'landscape' }) });
  assert.equal(f.during.sameRun, true);
  assert.equal(f.during.frame, true, 'the landscape frame (spawn, attack, leash)');
  assert.equal(f.during.cls, true, 'and the landscape layout stay for the whole run');
  assert.equal(f.during.setting, 'portrait', 'the choice is taken …');
  assert.equal(f.during.saved, 'portrait', '… and saved');
  assert.equal(f.during.button, 'Hochformat nach diesem Run', 'the button says when it applies');
  assert.equal(f.during.disabled, true);
  assert.equal(f.after.results, true);
  assert.equal(f.after.cls, false, 'from the results on: portrait – as the button said');
  assert.deepEqual([f.after.button, f.after.disabled], ['Hochformat verwenden', false]);
  assert.deepEqual(f.next, { frame: false, cls: false }, 'the next run is a portrait run');
  // the resting button looks it: dimmed, without the glow (the hint's text shadow), no live cursor
  const rules = parseCss(readFileSync(new URL('../css/style.css', import.meta.url), 'utf8'), 'css/style.css');
  const live = rules.find((r) => r.selectors.includes('html.vr-landscape .rotate-hint-back'));
  const off = rules.find((r) => r.selectors.includes('html.vr-landscape .rotate-hint-back:disabled'));
  assert.ok(off, 'a style for the disabled button');
  assert.deepEqual(off.conds, live.conds, 'where the button shows');
  const d = Object.fromEntries(off.decls.map((x) => [x.prop, x.value]));
  assert.ok(Number(d.opacity) <= 0.5, 'dimmed');
  assert.equal(d['text-shadow'], 'none', 'no glow');
  assert.equal(d.cursor, 'default');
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

test('menu (2.0.2, a phone after the release): the Werkslack chip shows the runner’s own colour – Sonnensturm on never turns it yellow', () => {
  // The selected runner is drawn in the skin that is on (main.js menuModelNow); Werkslack, the skin
  // without a colour of its own, took that tinted colour: yellow with Sonnensturm on, cyan again only
  // with Werkslack itself on. Each runner, bought and picked, shows its own: VEX cyan, NOVA pink, KRAIT green.
  const solar = CONFIG.cosmetics.skins.solarflare.color;
  for (const runner of ['vex', 'nova', 'krait']) {
    const own = CONFIG.characters[runner].color;
    assert.notEqual(own, solar);
    const p = JSON.parse(save()['voidrunners.save']);
    p.characters = ['vex', 'nova', 'krait'];
    p.selected.character = runner;
    p.cosmetics = { owned: ['default', 'solarflare'], selected: 'solarflare' };
    const f = start({ scenario: 'skin-chips', storage: { 'voidrunners.save': JSON.stringify(p) }, steps: ['default', 'solarflare'] });
    assert.equal(f.scene, 'menu');
    const chips = { default: own, solarflare: solar };
    assert.deepEqual(f.boot, { runner, selected: 'solarflare', chips }, `${runner}: opened with Sonnensturm on`);
    assert.deepEqual(
      f.steps,
      [
        { step: 'default', runner, selected: 'default', chips, flash: false },
        { step: 'solarflare', runner, selected: 'solarflare', chips, flash: false },
      ],
      `${runner}: Werkslack tapped, then Sonnensturm`,
    );
  }
});

test('menu (2.0.2, a phone after the release): a runner bought in the carousel takes over the Werkslack chip at once – NOVA pink, KRAIT green', () => {
  // The skin bar is redrawn when its signature changes: the skins and the runner in view. A runner
  // looked at for a second (the menu refreshes once a second) and then bought kept the old runner's
  // colour on the Werkslack chip – blue after buying NOVA – until the menu was opened again. Redrawn
  // with the purchase, the bar must not redraw the card a second time: that took its purchase flash.
  const solar = CONFIG.cosmetics.skins.solarflare.color;
  const own = (id) => CONFIG.characters[id].color;
  for (const skin of ['default', 'solarflare']) {
    const p = JSON.parse(save()['voidrunners.save']);
    p.credits = 1e6;
    p.cosmetics = { owned: ['default', 'solarflare'], selected: skin };
    const f = start({ scenario: 'skin-chips', storage: { 'voidrunners.save': JSON.stringify(p) }, steps: ['next', 'buy', 'next', 'buy'] });
    assert.equal(f.scene, 'menu');
    const chips = (id) => ({ default: own(id), solarflare: solar });
    assert.deepEqual(f.boot, { runner: 'vex', selected: skin, chips: chips('vex') }, `${skin}: opened on VEX`);
    assert.deepEqual(
      f.steps,
      [
        { step: 'next', runner: 'vex', selected: skin, chips: chips('vex'), flash: false }, // NOVA in view, not bought: the bar is VEX's
        { step: 'buy', runner: 'nova', selected: skin, chips: chips('nova'), flash: true },
        { step: 'next', runner: 'nova', selected: skin, chips: chips('nova'), flash: false },
        { step: 'buy', runner: 'krait', selected: skin, chips: chips('krait'), flash: true },
      ],
      `${skin} on: NOVA, then KRAIT bought in the carousel`,
    );
  }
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

test('run snapshot: a meta layer that arrives late – the kept run goes on at once, stays kept until then and is booked once, at its end', () => {
  const k = keptRichRun();
  const f = start({ scenario: 'late-meta', storage: k.storage, late: true });
  // the boot can book nothing yet: the kept run is on screen all the same, never a stand-in run in its place
  assert.equal(f.boot.runId, k.runId, 'the kept run goes on');
  assert.equal(f.boot.heat, 3, 'on its own heat (the stand-in profile has 0)');
  assert.equal(f.boot.pause, true, 'in the pause, as at any start');
  assert.deepEqual([f.boot.kept.runId, f.boot.kept.world], [k.runId, true], 'and stays kept until the meta layer is here');
  assert.equal(f.boot.runs, 5);
  // played on and left meanwhile: its own newer state replaces the kept one; back, it is not dropped
  assert.equal(f.left.kept.runId, k.runId);
  assert.ok(f.left.kept.time > f.boot.kept.time, 'the newer state is kept');
  assert.equal(f.back.kept.runId, k.runId, 'still kept after the return');
  // the meta layer arrives: the run is this session's now – nothing started, nothing booked
  assert.equal(f.arrived.runId, k.runId, 'the same run goes on');
  assert.equal(f.arrived.kept, null, 'taken over (kept again when the app is left)');
  assert.equal(f.arrived.runs, 5, 'not booked as ended');
  // its end books it once, like any run
  assert.equal(f.died, true);
  assert.equal(f.end.runs, 6);
  assert.equal(f.end.savedHeat, 2, 'the death costs one heat, once');
  assert.equal(f.end.lastRunId, k.runId);
  assert.ok(f.end.reward && f.end.reward.credits >= 150, '30 % of its 500 credits (and what it collected)');
  assert.equal(f.end.credits, f.end.reward.balance, 'booked as its results show');
  noLostToast(f, 'late');
  const again = start({ scenario: 'look', storage: f.storage });
  assert.equal(again.scene, 'menu', 'not continued again');
  assert.deepEqual([again.runs, again.credits, again.savedHeat], [6, f.end.credits, 2], 'never twice');
});

test('run snapshot: the kept run ends before the late meta layer – its end waits, is booked once, and its results get the reward', () => {
  const k = keptRichRun();
  const f = start({ scenario: 'late-meta', storage: k.storage, late: true, endFirst: true });
  assert.equal(f.endedFirst, true);
  assert.equal(f.ended.results, true);
  assert.equal(f.ended.runs, 5, 'nothing could book it yet');
  assert.equal(f.ended.kept.runId, k.runId);
  assert.deepEqual([f.ended.kept.world, f.ended.kept.ended, f.ended.kept.outcome], [false, true, 'dead'], 'its end replaces the snapshot: never continued from before it');
  assert.ok(!f.ended.notes.some((n) => /Fortschritt geht beim Schließen verloren/.test(n)), 'nothing of it is lost on closing');
  assert.equal(f.arrived.runs, 6, 'the meta layer books it');
  assert.equal(f.arrived.savedHeat, 2);
  assert.equal(f.arrived.lastRunId, k.runId);
  assert.equal(f.arrived.results, true);
  assert.ok(f.arrived.reward && f.arrived.reward.credits >= 150, 'its results show the reward now');
  assert.equal(f.arrived.credits, f.arrived.reward.balance);
  assert.equal(f.arrived.kept, null);
  noLostToast(f, 'ended first');
  const again = start({ scenario: 'look', storage: f.storage });
  assert.deepEqual([again.runs, again.credits], [6, f.arrived.credits], 'never twice');
});

test('run snapshot: the storage is full just as the kept run ends before the late meta layer – the meta layer still books its end once', () => {
  const k = keptRichRun();
  const f = start({ scenario: 'late-meta', storage: k.storage, late: true, endFirst: true, fullOnEnd: true });
  assert.equal(f.ended.runs, 5);
  assert.deepEqual([f.ended.kept.runId, f.ended.kept.world], [k.runId, true], 'its end could not be kept: the snapshot from before stays');
  assert.equal(f.arrived.runs, 6, 'booked from the end still on screen');
  assert.equal(f.arrived.lastRunId, k.runId);
  assert.ok(f.arrived.reward && f.arrived.reward.credits >= 150);
  assert.equal(f.arrived.kept, null, 'and the snapshot from before its end is gone');
  const again = start({ scenario: 'look', storage: f.storage });
  assert.deepEqual([again.scene, again.runs], ['menu', 6], 'never continued, never twice');
});

test('run snapshot (2.0.1 review): no room for the kept run’s end and the meta layer never arrives – the end takes the snapshot’s place, booked once, never continued', () => {
  const k = keptRichRun();
  const f = start({ scenario: 'late-meta', storage: k.storage, late: true, endFirst: true, fullOnEnd: 'room', arrive: false });
  assert.deepEqual([f.ended.kept.runId, f.ended.kept.ended], [k.runId, true], 'its end in place of the snapshot from before');
  const next = start({ scenario: 'look', storage: f.storage });
  assert.deepEqual([next.scene, next.runs, next.kept], ['menu', 6, null], 'the next start books it – the run from before its death is never continued');
  const again = start({ scenario: 'look', storage: next.storage });
  assert.equal(again.runs, 6, 'once');
});

test('run snapshot: the meta layer never arrives – the next start books the kept run’s end once and never continues it', () => {
  const k = keptRichRun();
  const f = start({ scenario: 'late-meta', storage: k.storage, late: true, endFirst: true, arrive: false });
  assert.deepEqual([f.ended.kept.runId, f.ended.kept.ended], [k.runId, true]);
  const next = start({ scenario: 'look', storage: f.storage });
  assert.equal(next.scene, 'menu', 'its end is not continued');
  assert.equal(next.runs, 6, 'booked by the next start');
  assert.equal(next.savedHeat, 2);
  assert.equal(next.lastRunId, k.runId);
  assert.equal(next.kept, null);
  assert.ok(!next.toasts.includes(LOST), 'it ended as it was seen ending – no „ließ sich nicht fortsetzen“');
  const again = start({ scenario: 'look', storage: next.storage });
  assert.equal(again.runs, 6, 'once');
});

test('run snapshot: rebuilt in the background with a late meta layer – the kept run waits in the pause, kept for a second kill', () => {
  const k = keptRichRun();
  const away = start({ scenario: 'late-hidden', storage: k.storage, late: true, hidden: true, arrive: false });
  assert.equal(away.boot.hidden, true);
  assert.equal(away.boot.runId, k.runId, 'continued');
  assert.equal(away.boot.kept.runId, k.runId, 'and kept');
  assert.equal(away.boot.runs, 5);
  // killed again before the meta layer came: the next start still has it
  const next = start({ scenario: 'look', storage: away.storage });
  assert.equal(next.runId, k.runId);
  assert.equal(next.runs, 5);
  // the meta layer arrives while hidden: the run is this session's now and kept again at once
  const f = start({ scenario: 'late-hidden', storage: k.storage, late: true, hidden: true });
  assert.equal(f.arrived.runId, k.runId);
  assert.equal(f.arrived.kept.runId, k.runId, 'kept again (no hidden transition will come)');
  assert.equal(f.arrived.runs, 5);
  assert.deepEqual([f.shown.runId, f.shown.kept, f.shown.runs], [k.runId, null, 5], 'shown: taken over, nothing booked');
});

test('run snapshot: a kept run that cannot be continued waits for the late meta layer and is booked once as ended', () => {
  const k = keptRichRun();
  const rec = JSON.parse(k.storage['voidrunners.run']);
  const storage = { ...k.storage, 'voidrunners.run': JSON.stringify({ ...rec, version: '1.9.9' }) }; // another version's
  const f = start({ scenario: 'late-meta', storage, late: true, end: false });
  assert.notEqual(f.boot.runId, null);
  assert.notEqual(f.boot.runId, k.runId, 'the boot plays a run of its own');
  assert.equal(f.boot.kept.runId, k.runId, 'the kept one waits');
  assert.equal(f.arrived.kept, null);
  assert.equal(f.arrived.runs, 6, 'booked as ended');
  assert.equal(f.arrived.lastRunId, k.runId);
  assert.ok(f.arrived.toasts.includes(LOST), 'the toast says it could not be resumed – true here');
  assert.equal(f.arrived.runId, f.boot.runId, 'the run of this session stays');
  const again = start({ scenario: 'look', storage: f.storage });
  assert.equal(again.runs, 6, 'never twice');
});

test('run snapshot: NEUSTART on the kept run before the late meta layer gives it up as at any start – never booked', () => {
  const k = keptRichRun();
  const f = start({ scenario: 'late-meta', storage: k.storage, late: true, newRun: true, end: false });
  assert.equal(f.boot.runId, k.runId);
  assert.notEqual(f.newRun.runId, k.runId, 'a new run');
  assert.equal(f.newRun.kept, null, 'the run given up is kept no longer');
  assert.equal(f.arrived.runId, f.newRun.runId);
  assert.deepEqual([f.arrived.runs, f.arrived.lastRunId], [5, null], 'nor booked when the meta layer arrives');
  noLostToast(f, 'NEUSTART');
});

test('auto quality in the app: a 30-Hz cap is tried and undone, never saved – a GPU-bound phone keeps the step that helped', () => {
  const bot = 'http://localhost:5173/?bot=1';
  const cap = start({ scenario: 'quality-device', url: bot, device: 'cap' });
  assert.deepEqual(cap.levels, ['high', 'medium', 'low', 'high'], 'down as before, nothing gained down to Sparsam: back to Hoch');
  assert.deepEqual(cap.saved, ['high'], 'voidrunners.quality never held a step down');
  assert.equal(cap.quality.capped, true, 'and the session stops trying');
  const gpu = start({ scenario: 'quality-device', url: bot, device: 'gpu' });
  assert.deepEqual(gpu.levels, ['high', 'medium'], 'Mittel reaches 60 fps: the step stays');
  assert.deepEqual(gpu.saved, ['high', 'medium'], 'saved once it proved itself');
  assert.equal(gpu.quality.capped, false);
});

test('test harness: the fake media queries remove a listener in both styles', () => {
  const f = start({ scenario: 'media-listeners' });
  assert.deepEqual(f.both, ['a', 'b']);
  assert.deepEqual(f.after, [], 'removeListener and removeEventListener both remove');
  assert.equal(f.listeners, 0);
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
