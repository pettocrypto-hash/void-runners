// App flows (node:test, 2.0 audit, package „App-Ablauf“): the whole game – src/main.js with its UI,
// simulation, meta layer and web services – booted on the fake browser of tests/app-harness.mjs, one
// child process per app start (tests/app-child.mjs: a killed and reopened app starts fresh as well).
// Covered: the orientation stays with the run (rotate hint, another window); a run continued while
// the page is still hidden is kept again, a page shown during the boot never drops it; a run
// continued in two windows pays once; the revive offer waits while the focus is elsewhere; „(Demo)“
// and the screen-reader singulars of the revive screen and the menu's SHOP; a kept run and a
// pending death wait for a session that can book them (meta layer broken); a late meta layer
// (2.0.1): the kept run goes on at once and is booked once, as it ended; auto quality under a 30-Hz
// cap and on a GPU-bound phone (2.0.1); the menu's Werkslack chip in the runner's own colour (2.0.3).
// 2.2: Google Play's update prompt and review question; the relics – the RELIKT field and its picker,
// what each run wears (never the daily or the bot), a kept run's relic, debug I, and every booking of a
// relic run kept off the v1 leaderboard (2.2 C: it waits for /v2 in an outbox of its own).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { CONFIG } from '../src/config.js';
import { buildRules } from '../src/game/rules.js';
import { ABYSS_MARKERS } from '../src/meta/abyss.js';
import { PROFILE_VERSION, defaultProfile, normalizeProfile } from '../src/meta/profile.js';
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

test('menu (2.0.3, a phone with 2.0.2): the Werkslack chip shows the runner’s own colour – Sonnensturm on never turns it yellow', () => {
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

test('menu (2.0.3, a phone with 2.0.2): a runner bought in the carousel takes over the Werkslack chip at once – NOVA pink, KRAIT green', () => {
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

// --- 2.2 (PLAN-2.2.md E, G): Google Play's update prompt and review question in the app -----------------
// The stand-in plugin of tests/app-child.mjs (fakeVrSystem) answers as Play would; NEXT is the next
// minor version after this build (2.1.4 → 2.2.0), as a version code.
const [MAJOR, MINOR, PATCH] = CONFIG.version.split('.').map(Number);
const MINE = MAJOR * 10000 + MINOR * 100 + PATCH;
const NEXT = MAJOR * 10000 + (MINOR + 1) * 100;
const NEXT_NAME = `${MAJOR}.${MINOR + 1}.0`;
const OFFERS_UPDATE = { available: true, inProgress: false, immediate: true, code: NEXT };
const LB_URL = 'http://localhost:5173/?lb=http://127.0.0.1:9';
const LB_ID = { 'voidrunners.lbId': JSON.stringify({ key: 'k'.repeat(43), playerId: 'player-1', name: 'TESTER' }) }; // a leaderboard account
/** The leaderboard refused this version (online-board refusedVersion) – for an account on it. */
const refusedSave = (runs) => ({ ...quietSave(runs), ...LB_ID, 'voidrunners.lbRefused': JSON.stringify(CONFIG.version) });

/** save() with the starter offer already shown (no other sheet takes the menu visit). */
function quietSave(runs = 5) {
  const p = JSON.parse(save()['voidrunners.save']);
  p.ads.offerShown.starter = true;
  p.stats.runs = runs;
  p.stats.deaths = runs;
  return { 'voidrunners.save': JSON.stringify(p) };
}

test('update prompt (2.2): Play offers a newer version – it shows in the menu, SPÄTER keeps it away for that version, also at the next start', () => {
  const f = start({ scenario: 'update-prompt', storage: quietSave(), play: OFFERS_UPDATE, steps: ['later'] });
  const [first, later] = f.looks;
  assert.equal(first.open, true, 'the prompt shows');
  assert.equal(first.forced, false);
  assert.equal(first.later, true, 'SPÄTER is there');
  assert.equal(first.why, false, 'no leaderboard warning');
  assert.equal(first.version, `Version ${NEXT_NAME} ist da`);
  assert.equal(first.installed, `Installiert: Version ${CONFIG.version}`);
  assert.equal(later.open, false, 'SPÄTER closes it – and 2 s of menu do not bring it back');
  assert.equal(later.dismissed.code, NEXT, 'kept for the version Play offers');
  assert.ok(Number.isFinite(later.dismissed.at));
  assert.deepEqual(later.calls, ['checkUpdate'], 'nothing started');
  assert.equal(f.scene, 'menu');
  // the Back gesture is SPÄTER too (before 2.2 review: it closed the prompt without remembering it)
  const back = start({ scenario: 'update-prompt', storage: quietSave(), play: OFFERS_UPDATE, steps: ['back'] });
  assert.equal(back.looks[0].open, true);
  assert.equal(back.looks[1].open, false, 'Back closes it');
  assert.equal(back.looks[1].dismissed && back.looks[1].dismissed.code, NEXT, 'and counts as SPÄTER');
  assert.equal(back.scene, 'menu');
  // the next start an hour later: Play still offers that version – the prompt stays away …
  const hourAgo = { ...quietSave(), 'voidrunners.update': JSON.stringify({ code: NEXT, at: NOW - 3600000 }) };
  const next = start({ scenario: 'update-prompt', storage: hourAgo, play: OFFERS_UPDATE });
  assert.deepEqual(next.looks[0].calls, ['checkUpdate']);
  assert.equal(next.looks[0].open, false, 'dismissed an hour ago');
  // … and a day later it asks again
  const dayAgo = { ...quietSave(), 'voidrunners.update': JSON.stringify({ code: NEXT, at: NOW - 25 * 3600000 }) };
  assert.equal(start({ scenario: 'update-prompt', storage: dayAgo, play: OFFERS_UPDATE }).looks[0].open, true, 'a day later');
});

test('update prompt (2.2): nothing without a newer version, on the very first day, or for a Play error', () => {
  const none = start({ scenario: 'update-prompt', storage: quietSave(), play: { available: false, inProgress: false, immediate: false, code: 0 } });
  assert.equal(none.looks[0].open, false, 'Play has nothing');
  const same = start({ scenario: 'update-prompt', storage: quietSave(), play: { ...OFFERS_UPDATE, code: MINE } });
  assert.equal(same.looks[0].open, false, 'Play offers this very build');
  const error = start({ scenario: 'update-prompt', storage: quietSave(), play: { error: 'play' } });
  assert.equal(error.looks[0].open, false, 'a Play error (the DEV app, a sideloaded build)');
  const firstDay = start({ scenario: 'update-prompt', storage: quietSave(0), play: OFFERS_UPDATE });
  assert.equal(firstDay.looks[0].open, false, 'the very first start stays untouched (§14.1)');
  // like every sheet that opens by itself: only once Back can close it (after the first tap)
  const untapped = start({ scenario: 'update-prompt', storage: quietSave(), play: OFFERS_UPDATE, active: false, steps: ['tap'] });
  assert.equal(untapped.looks[0].open, false, 'before the first tap Android’s Back would leave the app');
  assert.equal(untapped.looks[1].open, true, 'after it');
});

test('update prompt (2.2): one sheet by itself per menu visit – after the login bonus the prompt waits for the next visit', () => {
  const p = JSON.parse(quietSave()['voidrunners.save']);
  p.login = { lastDay: '2026-12-02', claims: 2 }; // today's bonus waits
  const f = start({ scenario: 'update-prompt', storage: { 'voidrunners.save': JSON.stringify(p) }, play: OFFERS_UPDATE, wireAfter: 1500, steps: ['loginLater', 'run'] });
  const [first, closed, next] = f.looks;
  assert.equal(first.login, true, 'the login bonus opened by itself');
  assert.equal(first.open, false, 'the prompt waits behind it');
  assert.equal(closed.login, false);
  assert.equal(closed.open, false, 'and does not follow in the same visit');
  assert.equal(next.open, true, 'the next menu visit');
  assert.equal(next.forced, false);
});

test('update prompt (2.2): forced once the leaderboard refused this version – no SPÄTER, Back and Escape do nothing, it stays until Play has nothing left to install', () => {
  const storage = refusedSave();
  const f = start({ scenario: 'update-prompt', storage, url: LB_URL, play: OFFERS_UPDATE, active: false, start: ['canceled', 'failed', 'none'], steps: ['escape', 'tap', 'back', 'go', 'go', 'go'] });
  const [first, escape, , back, canceled, store, none] = f.looks;
  assert.equal(first.open, true, 'without waiting for a tap');
  assert.equal(first.forced, true, 'forced');
  assert.equal(first.later, false, 'no SPÄTER');
  assert.equal(first.why, true, 'the leaderboard warning');
  assert.equal(escape.open, true, 'Escape does nothing');
  assert.equal(back.open, true, 'Back is absorbed');
  assert.equal(back.dismissed, null);
  assert.equal(canceled.open, true, 'Google’s dialog closed without the update: the prompt stays');
  assert.equal(canceled.dismissed, null, 'a forced prompt is never dismissed');
  assert.equal(store.open, true, 'the Play Store page opened instead: still forced');
  assert.deepEqual(store.calls, ['checkUpdate', 'startUpdate', 'startUpdate', 'openStore']);
  assert.equal(none.open, false, 'Play has nothing left to install: the prompt goes');
  assert.equal(none.calls.filter((c) => c === 'startUpdate').length, 3);
  // an older build's refused run never forces a newer build: dismissible as usual
  const older = { ...quietSave(), ...LB_ID, 'voidrunners.lbRefused': JSON.stringify(`${MAJOR - 1}.9.0`) };
  const g = start({ scenario: 'update-prompt', storage: older, url: LB_URL, play: OFFERS_UPDATE });
  assert.equal(g.looks[0].open, true);
  assert.equal(g.looks[0].forced, false, 'refused for an older version only');
  // 2.2 review: a refusal left behind on a device without a leaderboard account forces nothing
  const noAccount = { ...quietSave(), 'voidrunners.lbRefused': JSON.stringify(CONFIG.version) };
  const h = start({ scenario: 'update-prompt', storage: noAccount, url: LB_URL, play: OFFERS_UPDATE });
  assert.equal(h.looks[0].open, true);
  assert.equal(h.looks[0].forced, false, 'without an account the leaderboard demands nothing');
});

test('update prompt (2.2 review): while JETZT waits for Play, SPÄTER and Back still close the dismissible prompt – and cancel the request: neither Google’s dialog nor the store page comes up afterwards', () => {
  const later = start({ scenario: 'update-prompt', storage: quietSave(), play: OFFERS_UPDATE, start: [{ hold: 'ok' }], steps: ['go', 'later', 'answer'] });
  const [, waiting, closed, answered] = later.looks;
  assert.equal(waiting.open, true);
  assert.equal(waiting.waits, true, 'JETZT waits for Play');
  assert.equal(closed.open, false, 'SPÄTER closed the prompt (before: blocked until the app restarted)');
  assert.equal(closed.dismissed.code, NEXT, 'kept like any SPÄTER');
  assert.deepEqual(closed.calls, ['checkUpdate', 'startUpdate', 'cancelUpdate'], 'SPÄTER cancels the request that waits');
  assert.equal(answered.open, false);
  assert.deepEqual(answered.ended, ['canceled'], 'Play’s late answer brings no Google dialog over the menu (before: it came up after the SPÄTER)');
  assert.deepEqual(answered.calls, ['checkUpdate', 'startUpdate', 'cancelUpdate'], 'and no store page');
  const back = start({ scenario: 'update-prompt', storage: quietSave(), play: OFFERS_UPDATE, start: [{ hold: 'notAllowed' }], steps: ['go', 'back', 'answer'] });
  const [, , gone, late] = back.looks;
  assert.equal(gone.open, false, 'Back is SPÄTER also while JETZT waits');
  assert.equal(gone.dismissed.code, NEXT);
  assert.deepEqual(late.calls, ['checkUpdate', 'startUpdate', 'cancelUpdate']);
  assert.deepEqual(late.ended, ['canceled']);
  // the player still waits on the prompt: the store page in place of Google's flow, as before
  const stay = start({ scenario: 'update-prompt', storage: quietSave(), play: OFFERS_UPDATE, start: [{ hold: 'notAllowed' }], steps: ['go', 'answer'] });
  assert.deepEqual(stay.looks[2].calls, ['checkUpdate', 'startUpdate', 'openStore']);
  assert.equal(stay.looks[2].open, false, 'the store page opened: asked and answered');
});

test('update prompt (2.2 review): a JETZT that waits survives the prompt turning forced in place – no second Google flow, and its answer still arrives', () => {
  const run = { runId: 'r-refused', version: CONFIG.version, score: 1234, endedAt: NOW - 3600000 };
  const storage = { ...quietSave(), ...LB_ID, 'voidrunners.lbOutbox': JSON.stringify([{ run, tries: 0, nextAt: 0, at: NOW - 3600000 }]) };
  const f = start({ scenario: 'update-prompt', storage, url: LB_URL, play: OFFERS_UPDATE, scores: { status: 422, body: { error: 'version' }, hold: true }, start: [{ hold: 'canceled' }], steps: ['go', 'release', 'go', 'answer'] });
  const [, waiting, forced, again, answered] = f.looks;
  assert.equal(waiting.waits, true);
  assert.equal(forced.forced, true, 'forced in place');
  assert.equal(forced.waits, true, 'JETZT still waits (before: the refresh freed the button)');
  assert.equal(again.calls.filter((c) => c === 'startUpdate').length, 1, 'never a second Google flow');
  assert.equal(answered.open, true, 'canceled: the forced prompt stays');
  assert.equal(answered.waits, false, 'and JETZT is back');
});

test('update prompt (2.2 review): an immediate update still running is resumed once – never the store page by itself; a cancel counts as SPÄTER, the leaderboard still forces', () => {
  const RUNNING = { available: false, inProgress: true, immediate: true, code: NEXT };
  const failed = start({ scenario: 'update-prompt', storage: quietSave(), play: RUNNING, start: ['failed'] });
  assert.deepEqual(failed.looks[0].calls, ['checkUpdate', 'startUpdate:resume', 'checkUpdate'], 'resumed, then Play asked afresh – no store page');
  assert.equal(failed.looks[0].open, true, 'still running: offered like any update (JETZT brings Google back)');
  assert.equal(failed.looks[0].forced, false);
  const canceled = start({ scenario: 'update-prompt', storage: quietSave(), play: RUNNING, start: ['canceled'] });
  assert.equal(canceled.looks[0].open, false, 'the player said no on Google’s screen: like SPÄTER');
  assert.equal(canceled.looks[0].dismissed.code, NEXT);
  const refused = start({ scenario: 'update-prompt', storage: refusedSave(), url: LB_URL, play: RUNNING, start: ['canceled'] });
  assert.equal(refused.looks[0].open, true, 'the leaderboard demands the version: forced after the cancel');
  assert.equal(refused.looks[0].forced, true);
  assert.equal(refused.looks[0].calls.includes('openStore'), false);
  const ok = start({ scenario: 'update-prompt', storage: quietSave(), play: RUNNING, start: ['ok'] });
  assert.deepEqual(ok.looks[0].calls, ['checkUpdate', 'startUpdate:resume'], 'Google’s download runs on: nothing more');
  assert.equal(ok.looks[0].open, false);
});

test('update prompt (2.2 review): offline the forced prompt stays dismissible – online again it turns forced in place, offline again dismissible; after a SPÄTER it goes offline, and a JETZT that waits goes with it', () => {
  const f = start({ scenario: 'update-prompt', storage: refusedSave(), url: LB_URL, play: OFFERS_UPDATE, offline: true, start: [{ hold: 'ok' }], steps: ['online', 'offline', 'later', 'online', 'go', 'offline'] });
  const [first, online, offline, later, back, go, gone] = f.looks;
  assert.equal(first.open, true);
  assert.equal(first.forced, false, 'no network: the update cannot download – never a locked game');
  assert.equal(first.later, true);
  assert.equal(online.forced, true, 'online: forced in place');
  assert.equal(offline.forced, false, 'offline again: dismissible in place');
  assert.equal(later.open, false, 'SPÄTER works offline');
  assert.equal(back.open, true, 'online again the leaderboard’s demand comes back, SPÄTER or not');
  assert.equal(back.forced, true);
  assert.equal(go.waits, true, 'JETZT waits for Play');
  assert.equal(gone.open, false, 'offline after a SPÄTER: the forced prompt goes instead of turning dismissible');
  assert.ok(gone.calls.includes('cancelUpdate'), 'the request that waited is cancelled');
  assert.deepEqual(gone.ended, ['canceled'], 'no Google dialog later over the menu');
});

test('update prompt (2.2 review): forced over the open shop; Play is asked again after six hours away, not after one', () => {
  const run = { runId: 'r-refused', version: CONFIG.version, score: 1234, endedAt: NOW - 3600000 };
  const storage = { ...quietSave(), ...LB_ID, 'voidrunners.lbOutbox': JSON.stringify([{ run, tries: 0, nextAt: 0, at: NOW - 3600000 }]) };
  const f = start({ scenario: 'update-prompt', storage, url: LB_URL, play: OFFERS_UPDATE, scores: { status: 422, body: { error: 'version' }, hold: true }, steps: ['later', 'shop', 'release'] });
  const [, , shop, refused] = f.looks;
  assert.equal(shop.shop, true, 'the shop is open, the dismissed prompt stays away');
  assert.equal(shop.open, false);
  assert.equal(refused.open, true, 'the refusal comes in: forced over the shop');
  assert.equal(refused.forced, true);
  assert.equal(refused.shop, false, 'the shop closed');
  const NOTHING = { available: false, inProgress: false, immediate: false, code: 0 };
  const g = start({ scenario: 'update-prompt', storage: quietSave(), play: NOTHING, playLater: OFFERS_UPDATE, steps: ['away1h', 'away6h'] });
  const [first, hour, hours] = g.looks;
  assert.equal(first.open, false, 'nothing on Play');
  assert.equal(hour.calls.filter((c) => c === 'checkUpdate').length, 1, 'an hour away: no new question');
  assert.equal(hours.calls.filter((c) => c === 'checkUpdate').length, 2, 'six hours away: Play again');
  assert.equal(hours.open, true, 'and its new offer shows');
});

test('update prompt (2.2 review): JETZT with Play\'s ok keeps a forced prompt until the app restarts; Play has nothing left – the dismissible one goes for good', () => {
  const forced = start({ scenario: 'update-prompt', storage: refusedSave(), url: LB_URL, play: OFFERS_UPDATE, start: ['ok'], steps: ['go'] });
  assert.equal(forced.looks[1].open, true, 'Google’s download runs: the forced prompt stays');
  assert.equal(forced.looks[1].waits, false);
  const none = start({ scenario: 'update-prompt', storage: quietSave(), play: OFFERS_UPDATE, start: ['none'], steps: ['go'] });
  assert.equal(none.looks[1].open, false, 'nothing left to install');
  assert.equal(none.looks[1].dismissed, null, 'no SPÄTER needed');
});

test('update prompt (2.2): the leaderboard refuses this version while the dismissible prompt is up – it turns forced in place, the run is dropped', () => {
  const run = { runId: 'r-refused', version: CONFIG.version, score: 1234, endedAt: NOW - 3600000 };
  const storage = {
    ...quietSave(),
    'voidrunners.lbId': JSON.stringify({ key: 'k'.repeat(43), playerId: 'player-1', name: 'TESTER' }),
    'voidrunners.lbOutbox': JSON.stringify([{ run, tries: 0, nextAt: 0, at: NOW - 3600000 }]),
  };
  const f = start({ scenario: 'update-prompt', storage, url: LB_URL, play: OFFERS_UPDATE, scores: { status: 422, body: { error: 'version' }, hold: true }, steps: ['release'] });
  const [first, refused] = f.looks;
  assert.equal(first.open, true);
  assert.equal(first.forced, false, 'dismissible while the leaderboard has not answered');
  assert.equal(first.refused, null);
  assert.equal(refused.refused, CONFIG.version, 'the refused version is kept');
  assert.equal(refused.open, true);
  assert.equal(refused.forced, true, 'forced in place');
  assert.equal(refused.later, false, 'SPÄTER is gone');
  assert.equal(f.storage['voidrunners.lbOutbox'], undefined, 'the refused run left the outbox');
});

test('review question (2.2): once, in the menu after an extraction with the zone boss beaten from the fifth run on – never after a death or without the boss', () => {
  const f = start({ scenario: 'review-prompt', storage: quietSave(3), runs: ['boss', 'die', 'extract', 'boss', 'boss'] });
  const steps = f.after.map((a) => [a.kind, a.outcome, a.runs, a.reviews, a.asked]);
  assert.deepEqual(steps, [
    ['boss', 'extracted', 4, 0, false], // the fourth run: too early
    ['die', 'dead', 5, 0, false],
    ['extract', 'extracted', 6, 0, false], // no boss
    ['boss', 'extracted', 7, 1, true], // asked – and remembered
    ['boss', 'extracted', 8, 1, true], // never again
  ]);
});

test('review question (2.2 review): Google\'s review is fetched while the results show – without its answer by the menu nothing is asked; a flow that could not start asks again next time', () => {
  const f = start({ scenario: 'review-prompt', storage: quietSave(4), runs: ['boss', 'boss', 'boss'], reviewPrep: [false, true, true], review: [false, true] });
  assert.deepEqual(
    f.after.map((a) => [a.runs, a.prepared, a.reviews, a.asked]),
    [
      [5, 1, 0, false], // fetched before MENÜ – no answer: nothing asked (before: asked at once in the menu)
      [6, 2, 1, false], // fetched, asked – Google's flow could not start: not remembered
      [7, 3, 2, true], // asked again, the flow ran: remembered
    ],
  );
  const hang = start({ scenario: 'review-prompt', storage: quietSave(4), runs: ['boss'], reviewPrep: ['hang'] });
  assert.deepEqual(hang.after.map((a) => [a.prepared, a.reviews, a.asked]), [[1, 0, false]], 'an answer that never comes: never a window later over a run');
});

test('review question (2.2 review): never together with the update prompt in one menu visit – the update first; once it was dismissed, the review comes', () => {
  const both = start({ scenario: 'review-prompt', storage: quietSave(4), play: OFFERS_UPDATE, runs: ['boss'] });
  assert.equal(both.after[0].popup, 'update', 'the update prompt takes the visit');
  assert.equal(both.after[0].reviews, 0, 'no review window on top of it');
  const dismissed = { ...quietSave(4), 'voidrunners.update': JSON.stringify({ code: NEXT, at: NOW }) };
  const later = start({ scenario: 'review-prompt', storage: dismissed, play: OFFERS_UPDATE, runs: ['boss'] });
  assert.equal(later.after[0].popup, null);
  assert.equal(later.after[0].reviews, 1, 'SPÄTER said before: the review gets its turn');
});

// --- 2.2 relics (PLAN-2.2.md §2): the RELIKT field, what each run wears, the global leaderboard ------------------
// A relic run never reaches the v1 leaderboard (real players: kills and boss times are judged without relics). 2.2 C
// (PLAN-2.2.md §3, risk R1): it waits in the v2 outbox for a server that judges relics (POST /v2/scores, only while
// the server reports api 2 – here never: the leaderboard of ?lb=… is offline). Each booking path is checked as an
// A/B: the same run or record without its relic is sent over v1 (HELD: the POST is counted, its answer never comes,
// so the run waits in the outbox) – the relic one is not sent and waits only in the v2 outbox, as a relic run.

/** quietSave() with the achievements `unlocked` (boss1: Glasherz) and `selected` the relic chosen (null: none). */
function relicSave(selected = 'glass', unlocked = ['boss1'], fields = {}) {
  const p = JSON.parse(quietSave()['voidrunners.save']);
  for (const id of unlocked) p.achievements[id] = NOW - 3600000;
  p.relics = { selected, wins: {} };
  Object.assign(p, fields);
  return { 'voidrunners.save': JSON.stringify(p) };
}
const HELD = { status: 200, body: { boards: {} }, hold: true };
/** One start on the leaderboard's way (an account, ?lb=…, every POST held): its facts, what was sent and what waits. */
function lbStart(scenario, storage, more = {}) {
  const f = start({ scenario, storage: { ...storage, ...LB_ID }, url: LB_URL, scores: HELD, ...more });
  const waiting = JSON.parse(f.storage['voidrunners.lbOutbox'] || '[]').map((e) => e.run.runId);
  // 2.2 C: the v2 outbox – [runId, mode, relic] of each run waiting for /v2
  const waiting2 = JSON.parse(f.storage['voidrunners.lbOutbox2'] || '[]').map((e) => [e.run.runId, e.run.mode, e.run.relic]);
  return { ...f, sent: f.scorePosts, waiting, waiting2 };
}
/** A top-level function of src/main.js, from `function name(` to its closing brace. */
function mainFn(src, name) {
  const at = src.indexOf(`\nfunction ${name}(`);
  assert.ok(at >= 0, `main.js has ${name}()`);
  return src.slice(at, src.indexOf('\n}\n', at) + 2);
}

// A run with Glasherz played for 4 s, then the app went to the background and was killed: the kept relic run.
let keptRelic = null;
function keptRelicRun() {
  if (keptRelic === null) {
    const f = start({ scenario: 'leave-run', storage: relicSave('glass') });
    assert.equal(f.kept, f.runId, 'leaving the app keeps the run');
    assert.deepEqual(f.rules, buildRules('glass'), 'a run with Glasherz');
    keptRelic = f;
  }
  return keptRelic;
}

test('relics (2.2): the RELIKT field opens the picker – Back closes it unchanged, a locked relic only shakes, a pick is saved, worn by START and NOCHMAL and marked in the results', () => {
  const f = start({ scenario: 'relic-pick', storage: relicSave(null) });
  assert.equal(f.menu, true);
  assert.deepEqual(f.field, { on: false, name: 'Kein Relikt', label: 'Relikt: Kein Relikt' }, 'the field shows once a relic is unlocked – none worn yet');
  assert.deepEqual([f.opened.open, f.opened.popup], [true, 'relics'], 'a tap opens the picker');
  assert.deepEqual(
    f.opened.rows.map((r) => [r.id, r.locked, r.selected]),
    [['', false, true], ['glass', false, false], ['solo', true, false], ['silence', true, false], ['stormfront', true, false], ['rush', true, false]],
    '„Kein Relikt“ chosen, Glasherz open (boss1), the rest locked',
  );
  assert.deepEqual([f.back.open, f.back.popup, f.back.selected, f.back.field.name], [false, null, null, 'Kein Relikt'], 'Back closes it – nothing chosen');
  assert.deepEqual([f.locked.open, f.locked.shook, f.locked.selected], [true, true, null], 'a locked relic shakes, the picker stays');
  assert.deepEqual([f.picked.open, f.picked.popup, f.picked.selected, f.picked.saved], [false, null, 'glass', 'glass'], 'a pick closes the picker and is saved');
  assert.deepEqual(f.picked.field, { on: true, name: 'Glasherz', label: 'Relikt: Glasherz' }, 'the field shows it at once');
  assert.equal(f.run.scene, 'run');
  assert.deepEqual(f.run.rules, buildRules('glass'), 'START wears it');
  assert.equal(f.run.report, 'glass', '__vr.report() names it');
  assert.equal(f.died, true);
  assert.deepEqual(f.results, { summary: 'glass', reward: 'glass', mark: 'Glasherz' }, 'its death is marked in the results');
  assert.deepEqual(f.again, { newRun: true, relic: 'glass' }, 'NOCHMAL wears it again');
  assert.deepEqual([f.none.relic, f.none.saved], [null, null], 'set to none: a normal run');
  assert.ok(Math.abs(f.run.maxHp - f.none.maxHp * CONFIG.relics.glass.rules.maxHp) <= 1, `Glasherz: half the HP (${f.run.maxHp} of ${f.none.maxHp})`);
});

test('relics (2.2, the global leaderboard): a relic run is booked on the device, never sent over v1 nor kept in its outbox – 2.2 C: it waits for /v2 as a relic run; the same run without it is sent', () => {
  const a = lbStart('relic-lb', relicSave('glass'), { seed: 'relic-lb' });
  assert.deepEqual([a.relic, a.died, a.summary], ['glass', true, 'glass']);
  assert.equal(a.lastRunId, a.runId, 'booked on the device as any run');
  assert.equal(a.sent, 0, 'never sent over v1');
  assert.deepEqual(a.waiting, [], 'nor waiting in the v1 outbox');
  assert.deepEqual(a.waiting2, [[a.runId, 'relic', 'glass']], '2.2 C: it waits for /v2, marked as a relic run');
  const b = lbStart('relic-lb', relicSave(null), { seed: 'relic-lb' });
  assert.deepEqual([b.relic, b.died, b.summary, b.lastRunId], [null, true, null, b.runId]);
  assert.equal(b.sent, 1, 'the same run without the relic is sent');
  assert.deepEqual(b.waiting, [b.runId], '… and waits in the outbox for its answer');
  assert.deepEqual(b.waiting2, [], '… never in the v2 outbox');
});

test('relics (2.2): a kept run keeps its relic across a restore – though the choice changed meanwhile – and its death stays off the leaderboard', () => {
  const k = keptRelicRun();
  const p = booked(k.storage);
  p.relics.selected = null; // meanwhile the next runs were set to none
  const f = lbStart('relic-restore', { ...k.storage, 'voidrunners.save': JSON.stringify(p) });
  assert.deepEqual([f.back.scene, f.back.runId, f.back.pause], ['run', k.runId, true], 'continued, in the pause');
  assert.deepEqual(f.back.rules, k.rules, 'with the rules it was left with');
  assert.equal(f.back.maxHp, k.maxHp, 'half the HP still');
  assert.ok(!f.back.toasts.includes(LOST));
  assert.equal(f.died, true);
  assert.deepEqual([f.summary, f.reward, f.mark], ['glass', 'glass', 'Glasherz'], 'its results mark the relic');
  assert.deepEqual([f.runs, f.lastRunId], [6, k.runId], 'booked once on the device');
  assert.deepEqual([f.sent, f.waiting], [0, []], 'never on the v1 leaderboard');
  assert.deepEqual(f.waiting2, [[k.runId, 'relic', 'glass']], '2.2 C: it waits for /v2 as a relic run');
});

test('relics (2.2, the global leaderboard): a relic run booked at a start stays off too – a kept run that cannot go on, a pending death – the same records without the relic are sent', () => {
  const k = keptRelicRun();
  const rec = JSON.parse(k.storage['voidrunners.run']);
  assert.equal(rec.summary.relic, 'glass', 'the snapshot’s summary names the relic');
  const plain = (summary) => {
    const s = { ...summary };
    delete s.relic;
    return s;
  };
  const base = relicSave(null);
  const kept = (r) => ({ ...base, 'voidrunners.run': JSON.stringify(r) });
  // rules that do not fit the relic (tampered, or a build that reads them otherwise): restoreWorld refuses the world
  const bad = JSON.parse(JSON.stringify(rec));
  bad.world.objs[bad.world.objs[bad.world.root[0]].rules[0]].maxHp = 1;
  const old = { ...rec, version: '1.9.9' }; // another build's snapshot
  const death = (summary) => ({ ...base, 'voidrunners.pendingDeath': JSON.stringify({ summary: { ...summary, outcome: 'dead' }, version: CONFIG.version, at: NOW - 60000 }) });
  const cases = [
    ['a kept run whose rules do not fit', 'relic-restore', kept(bad), kept({ ...bad, summary: plain(rec.summary) })],
    ['a kept run of another version', 'look', kept(old), kept({ ...old, summary: plain(rec.summary) })],
    ['a pending death', 'look', death(rec.summary), death(plain(rec.summary))],
  ];
  for (const [how, scenario, withRelic, without] of cases) {
    const a = lbStart(scenario, withRelic);
    const shown = a.back ? a.back : a;
    assert.equal(shown.scene, 'menu', `${how}: not continued`);
    assert.deepEqual([a.runs, a.lastRunId], [6, k.runId], `${how}: booked once on the device`);
    assert.deepEqual([a.sent, a.waiting], [0, []], `${how}: with the relic never on the v1 leaderboard`);
    assert.deepEqual(a.waiting2, [[k.runId, 'relic', 'glass']], `${how}: 2.2 C – it waits for /v2 as a relic run`);
    const b = lbStart(scenario, without);
    assert.deepEqual([b.runs, b.lastRunId], [6, k.runId], `${how} without the relic: booked`);
    assert.deepEqual([b.sent, b.waiting, b.waiting2], [1, [k.runId], []], `${how} without the relic: sent over v1`);
  }
});

test('relics (2.2): the daily never wears a relic – main.js hands the simulation none – nor the bot; a locked or unknown choice plays a normal run', () => {
  const d = start({ scenario: 'relic-daily', storage: relicSave('glass'), spyWorld: true });
  assert.equal(d.field, true);
  assert.deepEqual(d.run, { daily: false, rules: 'glass' }, 'a normal run wears the choice');
  assert.deepEqual(d.daily, { daily: true, rules: null }, 'today’s daily: none');
  assert.deepEqual(d.asked, { daily: true, rules: null }, 'a daily asked for one: none');
  assert.deepEqual(d.worlds, [{ relic: 'glass', daily: false }, { relic: null, daily: true }, { relic: null, daily: true }], 'none handed on for a daily – the simulation drops one there as well');
  // locked: Glasherz chosen, but the zone-1 boss was never beaten (another device's save) – the field stays hidden
  const locked = start({ scenario: 'relic-daily', storage: relicSave('glass', []), spyWorld: true });
  assert.equal(locked.field, false, 'no relic unlocked: no RELIKT field');
  assert.deepEqual([locked.run, locked.worlds[0]], [{ daily: false, rules: null }, { relic: null, daily: false }], 'a locked choice: a normal run');
  // unknown: a newer build's relic in a newer build's save (kept for the way back)
  const unknown = start({ scenario: 'relic-daily', storage: relicSave('nova', ['boss1'], { version: PROFILE_VERSION + 1 }), spyWorld: true });
  assert.equal(unknown.field, true);
  assert.deepEqual([unknown.run, unknown.worlds[0]], [{ daily: false, rules: null }, { relic: null, daily: false }], 'an unknown choice: a normal run');
  assert.equal(booked(unknown.storage).relics.selected, 'nova', 'and the newer build gets it back');
  // the bot: its own run at the start, and a run asked for a relic (dev opts)
  const bot = start({ scenario: 'relic-bot', storage: relicSave('glass'), url: 'http://localhost:5173/?bot=1', spyWorld: true });
  assert.notEqual(bot.boot, null, 'the bot plays from the start');
  assert.deepEqual([bot.boot.rules, bot.asked.rules], [null, null], 'the bot never wears a relic');
  assert.deepEqual(bot.worlds.map((w) => w.relic), [null, null]);
});

test('relics (2.2, debug I): a test relic for the next runs – none, each relic in turn, off – unlocked or not, never saved; the key is the menu’s only', () => {
  const f = start({ scenario: 'relic-debug', storage: relicSave('glass'), url: 'http://localhost:5173/?debug=1', presses: [1, 2, 4] });
  assert.deepEqual(f.notes, [
    ['Test-Relikt: Kein Relikt'],
    ['Test-Relikt: Glasherz', 'Test-Relikt: Eine Waffe'], // the press during the run before changed nothing
    ['Test-Relikt: Stille', 'Test-Relikt: Sturmfront', 'Test-Relikt: Zeitdruck', 'Test-Relikt aus'],
  ]);
  assert.deepEqual(f.relics, [null, 'solo', 'glass'], 'none over the saved Glasherz, Eine Waffe though locked, then the saved choice again');
  assert.equal(f.selected, 'glass', 'the save keeps its choice');
});

test('relics (2.2, the boss song): with Zeitdruck the zone boss comes a minute early – its song is still decoded ahead before it', () => {
  const f = start({ scenario: 'relic-boss-song', storage: relicSave(null), spyAudio: true });
  assert.deepEqual([f.none.bossAt, f.rush.bossAt], [null, CONFIG.relics.rush.rules.bossAt]);
  assert.deepEqual([f.none.alive, f.rush.alive], [true, true]);
  assert.deepEqual(f.none.at231, [], 'no relic: nothing at 231 s (the boss at 300 s) …');
  assert.equal(f.none.at291.length, 1, '… its song at 291 s');
  assert.equal(f.rush.at231.length, 1, 'Zeitdruck: its song at 231 s already (the boss at 240 s)');
  assert.deepEqual(f.rush.at291, f.rush.at231, 'once');
  assert.equal(f.rush.at231[0], f.none.at291[0], 'the zone boss song');
});

test('relics (2.2) and the weekly challenge (2.2 C), the global leaderboard: queueOnline picks the way by the summary’s markers before it builds a run – the one way to the board, taken by every booking', () => {
  const src = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  const fnAt = (i) => /^\nfunction (\w+)\(/.exec(src.slice(src.lastIndexOf('\nfunction ', i)))[1];
  const body = mainFn(src, 'queueOnline');
  // the dev tools' weekly runs first – on any host, with or without the debug switch (nothing around the line)
  const dev = body.search(/\n {2}if \(devWeekRun\(summary\.runId\)\) return;\n/);
  assert.ok(dev > 0, 'queueOnline turns away the dev tools’ weekly runs');
  // 2.2 C: then the way – null (a relic the server does not judge, a week without its plan row) turns the run away
  const guard = body.search(/\n {2}const path = onlinePath\(summary\);\n {2}if \(path === null\) return;\n/);
  assert.ok(guard > dev, 'queueOnline turns away a summary whose markers do not fit');
  for (const step of ['run = toRun(summary, extra)', 'lbWaiting.push(run)', 'onlineBoard.enqueue(run)']) assert.ok(guard < body.indexOf(step), `before ${step}`);
  // a weekly or relic run is built for /v2 (ranking.js toRunV2: the online board keeps it in its second outbox) –
  // never as a v1 run; a normal or daily run exactly as before (toRun alone)
  assert.match(body, /\n {4}run = toRun\(summary, extra\);\n( {4}\/\/[^\n]*\n)* {4}if \(path === 'v2'\) run = toRunV2\(summary, extra\);\n/);
  // nothing else builds, holds or enqueues a run for the board (initOnline hands the held ones to the board) …
  for (const re of [/\btoRun\(/g, /\btoRunV2\(/g, /\blbWaiting\.(push|unshift|splice)\(/g, /\.enqueue\(/g]) {
    for (const m of src.matchAll(re)) assert.ok(['queueOnline', 'initOnline'].includes(fnAt(m.index)), `${m[0]} in ${fnAt(m.index)}()`);
  }
  // … every booking of a finished run goes through it, with a summary that names the relic or the week
  const callers = new Set([...src.matchAll(/\bqueueOnline\(/g)].map((m) => fnAt(m.index)).filter((n) => n !== 'queueOnline'));
  assert.deepEqual([...callers].sort(), ['bookLostRun', 'commitRun', 'creditPendingDeath']);
  // fallbackSummary as getRunSummary: a weekly run names its week and mutators and never a relic (its rules are the
  // mutators'), any other run its relic
  assert.match(mainFn(src, 'fallbackSummary'), /\n {2}if \(isObj\(w\.weekly\)\) \{\n {4}s\.weekly = [^\n]+\n {4}s\.mutators = [^\n]+\n {2}\} else if \(w\.rules && typeof w\.rules\.id === 'string' && w\.rules\.id\) s\.relic = w\.rules\.id;\n/);
});

// --- 2.2 A: DER ABGRUND (tests/abyss-app.test.mjs plays it; here: its one way to the board) -------------------------

test('abyss (2.2 A, the global leaderboard): onlinePath judges any abyss marker first – the fields of abyss.ABYSS_MARKERS, before the relic and week checks – and fallbackSummary keeps the abyss markers (2.3: the cap marker always false, the wage and the pacts beside them); without main.js’s abyss module a normal run goes over v1 exactly as before', () => {
  const src = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  const path = mainFn(src, 'onlinePath');
  // written out (tests/weekly-app.test.mjs runs onlinePath on its own, with weekPlan, RELIC_LIMITS and isObj alone)
  const list = /\n {2}if \(\[([^\]\n]*)\]\.some\(set\)\) \{\n/.exec(path);
  assert.ok(list, 'onlinePath asks for any abyss marker');
  assert.deepEqual(list[1].split(',').map((x) => x.trim().replace(/^'|'$/g, '')), [...ABYSS_MARKERS], 'the same fields as meta/abyss.js');
  for (const later of ["const relic = set('relic')", 'if (weekly) {', 'RELIC_LIMITS']) assert.ok(list.index < path.indexOf(later), `before ${later}`);
  const fb = mainFn(src, 'fallbackSummary');
  // 2.3 C: no credit cap any more – the cap marker stays and is always false (ab.capHit is gone from the world); 2.3 C / D:
  // the wage and the pacts ride along for the results card (tests/abyss-app-2.3.test.mjs runs it against getRunSummary)
  for (const line of ['s.abyss = ab.depth;', 's.abyssBosses = ab.bosses;', 's.abyssCap = false;', 's.abyssWage = Number.isInteger(ab.wage) ? ab.wage : 0;', 's.abyssPacts = Array.isArray(ab.pacts) ? ab.pacts.slice() : [];', 'if (ab.dev === true) s.abyssDev = true;']) assert.ok(fb.includes(line), line);
  assert.ok(!/capHit|creditCap/.test(src.replace(/\/\/[^\n]*/g, '')), 'main.js reads no cap of 2.2 any more');
  const block = /\n {2}if \(isObj\(ab\)\) \{\n([\s\S]*?)\n {2}\}\n/.exec(fb);
  assert.ok(block, 'fallbackSummary has its abyss block');
  const keys = [...block[1].matchAll(/\bs\.(\w+) = /g)].map((m) => m[1]);
  assert.deepEqual(keys, ['abyss', 'abyssBosses', 'abyssCap', 'abyssWage', 'abyssPacts', 'abyssDev'], 'what it writes for an abyss run');
  // every marker the simulation writes ('depth' is the server run's own name for it) – and nothing else but the wage and the pacts
  for (const k of ABYSS_MARKERS) if (k !== 'depth') assert.ok(keys.includes(k), `the marker ${k}`);
  for (const k of keys) assert.ok(ABYSS_MARKERS.includes(k) || k === 'abyssWage' || k === 'abyssPacts', `${k} is a marker, the wage or the pacts`);
  // main.js without its abyss module (metaCall answers undefined): the menu, a normal run and its way to the board as before
  const lb = { 'voidrunners.lbId': JSON.stringify({ key: 'k'.repeat(43), playerId: 'player-1', name: 'TESTER' }) };
  const f = start({ scenario: 'abyss', url: 'http://localhost:5173/?lb=http://127.0.0.1:9', scores: { status: 200, body: { boards: {} }, hold: true }, net: {}, spyMenu: true, broken: './meta/abyss.js', storage: { ...save(), ...lb }, steps: ['tile', 'normal', 'die', 'wait:1000'] });
  const [tile, started] = f.looks;
  assert.equal(tile.ui.menu, null, 'no abyss tile');
  assert.equal(started.scene, 'run');
  assert.equal(started.abyss, null, 'a normal run');
  const last = f.looks[f.looks.length - 1];
  assert.equal(booked(f.storage).stats.runs, 6, 'the run is booked');
  assert.equal(last.scorePosts, 1, 'sent over v1');
  assert.equal(JSON.parse(f.storage['voidrunners.lbOutbox'] || '[]').length, 1, 'held in the v1 outbox (the post is never answered)');
  assert.deepEqual(JSON.parse(f.storage['voidrunners.lbOutbox2'] || '[]'), [], 'nothing for /v2');
});
