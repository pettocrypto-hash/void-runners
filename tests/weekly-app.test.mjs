// 2.2 C (PLAN-2.2.md §3, group W): the weekly challenge wired into the app – src/main.js with its UI, simulation, meta
// layer and web services on the fake browser of tests/app-harness.mjs, one child process per app start
// (tests/app-child.mjs, scenario 'weekly': steps, a look after each). Covered: the WOCHE tab starts this week's row
// (heat 0, no shop bonuses, every ability, no relic, credits × weeklyPay – user decision F1); no revive, no ad reroll,
// an interstitial after a death like a normal run (F4); the portal, the pause and the results of a week; NOCHMAL and
// NEUSTART the same week; the run kept across a restore and booked at a start; the way to the global board (a weekly
// or relic run only over /v2 – relics only those RELIC_LIMITS lists – a normal or daily run exactly as before over v1,
// a given-up run never); the WOCHE board in RANGLISTE; CONFIG.weekly.needServer; a week that turns while the window
// is open; the dev tools' weekly runs (never online); and on a release host the server's clock (user decision F3),
// with its note „Datum wird geprüft …“ while a start waits. For the user's phone test on the DEV app: debug F, a test
// week for the WOCHE tab (every later row of the plan in turn, then off; never saved, never online).
// The plan is read at run time (weekPlan, weeklyInfo, CONFIG.weekly.rotations), never a row written down here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { CONFIG } from '../src/config.js';
import { dayKey } from '../src/core/time.js';
import { buildWeekRules } from '../src/game/rules.js';
import { defaultProfile } from '../src/meta/profile.js';
import { RELIC_LIMITS, toRun } from '../src/meta/ranking.js';
import { runLockedAbilities } from '../src/meta/shop.js';
import { weeklyInfo, weeklyPay, weeklyPayZone } from '../src/meta/weekly.js';
import { weekPlan } from '../src/meta/weekplan.js';

const CHILD = fileURLToPath(new URL('./app-child.mjs', import.meta.url));
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const DAY = 86400000;
const LB_URL = 'http://localhost:5173/?lb=http://127.0.0.1:9';
const RELEASE_URL = 'https://app.example/'; // no development host (core/host.js): the release rules, no window.__vr
const LB_ID = { 'voidrunners.lbId': JSON.stringify({ key: 'k'.repeat(43), playerId: 'player-1', name: 'TESTER' }) }; // an account
const API2 = { 'voidrunners.lbApi': '2' }; // the server said it knows /v2 (online-board API_KEY)
const HELD = { status: 200, body: { boards: {} }, hold: true }; // POST /v1/scores: counted, never answered
const PLAN_TEXT = 'Der Server spielt diese Woche einen anderen Plan – nach einem Update passt es wieder.';
const NET_TEXT = 'Woche braucht Internet – das Datum wird geprüft';
const CLOCK_TEXT = 'Datum oder Uhrzeit deines Geräts stimmt nicht';

// --- the plan, read at run time ---------------------------------------------------------------------------------
const FIRST = CONFIG.weekly.rotations[0].week;
/** The i-th Monday of the plan (it cycles after its last row – weekPlan has a row for every one). */
const weekAt = (i) => new Date(Date.parse(FIRST + 'T00:00:00Z') + i * 7 * DAY).toISOString().slice(0, 10);
/** Tuesday noon UTC of a week: a start well inside it. */
const noonOf = (week) => Date.parse(week + 'T12:00:00Z') + DAY;
/** The first plan week whose row passes test(row). */
function findWeek(test) {
  for (let i = 0; i < 200; i++) if (test(weekPlan(weekAt(i)))) return weekAt(i);
  throw new Error('no such week in the plan');
}
const WEEK = FIRST;
const WALL = noonOf(WEEK);
const INFO = weeklyInfo(WALL);
const IDS = INFO.mutators.map((m) => m.id);

/** A returning player at `wall`: five runs, every hint learned, today's login bonus claimed, the starter offer seen. */
function player(fields = {}, wall = WALL) {
  const p = defaultProfile(wall - DAY);
  p.stats.runs = 5;
  p.stats.deaths = 5;
  p.name = 'TESTER';
  for (const k of Object.keys(p.hints)) p.hints[k] = true;
  p.login = { lastDay: dayKey(wall), claims: 3 };
  p.ads.offerShown.starter = true;
  Object.assign(p, fields);
  return p;
}
const store = (p, more = {}) => ({ 'voidrunners.save': JSON.stringify(p), ...more });
/** player() wearing Glasherz (unlocked by the zone-1 boss). */
function relicPlayer(selected = 'glass', fields = {}, wall = WALL) {
  const p = player(fields, wall);
  p.achievements.boss1 = wall - 3600000;
  p.relics = { selected, wins: {} };
  return p;
}

/** One app start of the scenario 'weekly' → its facts (no failure, no error in a frame, a timer or a handler). */
function week(job) {
  const r = spawnSync(process.execPath, [CHILD], { cwd: ROOT, input: JSON.stringify({ scenario: 'weekly', wall: WALL, ...job }), encoding: 'utf8', maxBuffer: 64 << 20 });
  assert.equal(r.status, 0, r.stderr);
  const facts = JSON.parse(r.stdout);
  assert.equal(facts.failed, undefined, facts.failed);
  assert.deepEqual(facts.errors, [], 'no error in a frame, a timer or a handler');
  return facts;
}
/** On the leaderboard's way (dev host, ?lb=…, an account; v1 posts held): job.storage plus the account. */
const online = (job) => week({ url: LB_URL, scores: HELD, net: {}, ...job, storage: { ...job.storage, ...LB_ID } });
const byStep = (f) => Object.fromEntries(f.looks.map((l, i) => [`${i}:${l.step}`, l]));

// --- the WOCHE tab and the run it starts --------------------------------------------------------------------------

test('weekly (2.2 C): the WOCHE tab starts this week’s row – heat 0, no shop bonuses, every ability, no relic though one is chosen; the HUD counts its points; NOCHMAL plays the same week', () => {
  const p = relicPlayer('glass', { heat: 2, bestHeat: 2 });
  const f = online({ storage: store(p), spyWorld: true, steps: ['tab', 'play', 'wait:1500', 'die', 'again'] });
  const [tab, play, , died, again] = f.looks;
  assert.deepEqual(tab.sheet, { tabs: true, week: true, title: INFO.title }, 'the DAILY window has the tab WOCHE, on this week');
  assert.equal(play.scene, 'run');
  assert.deepEqual(play.run.weekly, { week: INFO.week, mutators: IDS }, 'world.weekly: the week and its mutators');
  assert.equal(play.run.daily, false, 'never a daily');
  assert.deepEqual([play.run.seed, play.run.characterId, play.run.zoneIndex], [INFO.seed, INFO.characterId, INFO.zoneIndex], 'the row’s world, runner and zone');
  assert.deepEqual([play.run.heat, play.run.meta], [0, null], 'heat 0, no shop bonuses (the profile is on heat 2)');
  assert.equal(play.run.rules, buildWeekRules(IDS).id, 'its rules are the mutators’ – not Glasherz');
  assert.deepEqual(play.report, { weekly: INFO.week, mutators: IDS, relic: null, daily: false }, '__vr.report() names the week, never a relic');
  assert.equal(play.points, true, 'the HUD’s points chip');
  // what main.js handed the simulation: no relic, the daily's fairness (every ability, none locked), the pay of F1
  assert.deepEqual(f.worlds[0], { relic: null, daily: false, weekly: { week: INFO.week, mutators: IDS, pay: weeklyPay(p, INFO.zoneIndex), payZone: weeklyPayZone(p, INFO.zoneIndex) }, heat: 0, meta: null, locked: runLockedAbilities(p, true) });
  assert.ok(runLockedAbilities(p, false).length > 0, 'a normal run of this profile would lock abilities');
  assert.equal(play.net.clock, 0, 'a dev host counts on the device clock (no server asked)');
  // its death: no revive offer, the week's results
  assert.equal(died.revive, false, 'no revive offer');
  assert.deepEqual(died.results, { kicker: true, card: true, tiers: CONFIG.weekly.tiers.length, relic: false }, 'WOCHEN-HERAUSFORDERUNG and the week’s card');
  assert.deepEqual([died.result.weekly, died.result.mutators, died.result.relic], [INFO.week, IDS, null]);
  assert.equal(died.result.reward.weekly.week, INFO.week, 'booked for the week');
  assert.equal(died.result.reward.heatAfter, 2, 'the profile’s heat stays');
  // NOCHMAL: the same week again
  assert.equal(again.scene, 'run');
  assert.notEqual(again.run.runId, play.run.runId, 'a new attempt');
  assert.deepEqual(again.run.weekly, play.run.weekly, 'of the same week');
  assert.equal(f.worlds.length, 2);
  assert.deepEqual(f.worlds[1], f.worlds[0]);
});

test('weekly (2.2 C, F1): a week in a zone the player has not opened pays its credits × weeklyPay – the world gets it', () => {
  const wk = findWeek((row) => row.zoneIndex > 0);
  const wall = noonOf(wk);
  const p = player({}, wall); // zone 1 open only
  const pay = weeklyPay(p, weekPlan(wk).zoneIndex);
  assert.ok(pay > 0 && pay < 1, `a lower pay (${pay})`);
  const f = week({ wall, storage: store(p), spyWorld: true, steps: ['tab', 'play'] });
  const play = f.looks[1];
  assert.deepEqual([play.run.weekly.week, play.run.zoneIndex], [wk, weekPlan(wk).zoneIndex]);
  assert.equal(play.run.pay, pay, 'world.mods.pay');
  assert.equal(f.worlds[0].weekly.pay, pay);
  // 2.2 C QA (C1): … and the zone whose boss caps the week's zone boss – zone 1, the only one open
  assert.equal(f.worlds[0].weekly.payZone, 0);
});

test('weekly (2.2 C): no revive offer and no ad reroll in a weekly run – a normal run of the same player gets both; after a death the interstitial comes as after a normal run (F4)', () => {
  // the simulation refuses the ad reroll in a weekly run itself (upgrades.js adRerollsLeft): here it would always offer
  // one (adRerollAlways) – main.js's own guard alone keeps it away
  const f = week({ storage: store(player()), adRerollAlways: true, steps: ['tab', 'play', 'cards', 'die', 'normal', 'cards', 'die'] });
  const [, , weekCards, weekDeath, , normalCards, normalDeath] = f.looks;
  assert.equal(weekCards.cards.adReroll, false, 'GRATIS NEU MISCHEN ▶ never in a weekly run');
  assert.equal(normalCards.cards.adReroll, true, 'a normal run offers it');
  const real = week({ storage: store(player()), steps: ['tab', 'play', 'cards'] });
  assert.deepEqual([real.looks[2].cards.adReroll, real.looks[2].cards.simOffers], [false, false], 'with the real simulation: refused twice');
  assert.equal(weekDeath.revive, false, 'no revive offer');
  assert.equal(normalDeath.revive, true, 'a normal run gets one');
  // F4: the interstitial rule of a normal run (every 3 runs, from the 4th on; the save counted 2 since the last)
  const p = player({}, WALL);
  p.ads.runsSinceInterstitial = 2;
  const ad = week({ storage: store(p), steps: ['tab', 'play', 'die', 'menu'] });
  assert.equal(ad.looks[2].result.weekly, INFO.week);
  assert.equal(ad.looks[3].interstitials, 1, 'MENÜ after the weekly death shows the interstitial');
  assert.equal(ad.looks[3].menu, true);
});

test('weekly (2.2 C): the portal of a weekly run – the mark WOCHE, heat stays (also with the boss beaten), the points note; a normal run’s raises heat', () => {
  const f = week({ storage: store(player()), steps: ['tab', 'play', 'portal:boss', 'extract', 'normal', 'portal:boss', 'extract'] });
  const [, , wp, we, , np, ne] = f.looks;
  assert.deepEqual(wp.portal.tags, [['WOCHE', true]], 'the mark WOCHE');
  assert.equal(wp.portal.same, 2, '„Heat bleibt“ on both sides');
  assert.equal(wp.portal.points, true, 'the points note instead of the heat note');
  assert.deepEqual([we.result.outcome, we.result.weekly, we.saved.heat], ['extracted', INFO.week, 0], 'extracted after the boss: heat stays 0');
  assert.deepEqual(np.portal.tags, [], 'a normal run: no mark');
  assert.ok(np.portal.same < 2, 'its extraction raises heat');
  assert.equal(np.portal.points, false);
  assert.equal(ne.saved.heat, 1, 'and it did');
});

test('weekly (2.2 C): the pause of a weekly run – „Bestwert der Woche“ once there is one, beside the live points; NEUSTART plays the same week', () => {
  const f = week({ storage: store(player()), steps: ['tab', 'play', 'wait:3000', 'pause', 'resume', 'die', 'again', 'wait:3000', 'pause', 'restart'] });
  const s = f.looks;
  assert.deepEqual([s[3].pause.restart, s[3].pause.line], [true, null], 'no best before a first attempt; NEUSTART is there');
  const best = s[5].saved.weeks[INFO.week];
  assert.equal(best.runs, 1);
  assert.equal(s[8].pause.week, true, 'the week’s line');
  assert.match(s[8].pause.line, /Bestwert der Woche/);
  assert.match(s[8].pause.line, /Punkte/, 'with the live points');
  const restarted = s[9];
  assert.equal(restarted.scene, 'run');
  assert.notEqual(restarted.run.runId, s[8].run.runId, 'NEUSTART: a new attempt');
  assert.deepEqual(restarted.run.weekly, s[8].run.weekly, 'of the same week');
  assert.equal(restarted.pause, null);
});

// --- the way to the global board ----------------------------------------------------------------------------------

/** A top-level function of src/main.js (from `function name(` to its closing brace), with `scope` as its names. */
function mainFn(name, scope) {
  const src = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  const at = src.indexOf(`\nfunction ${name}(`);
  assert.ok(at >= 0, `main.js has ${name}()`);
  const code = src.slice(at, src.indexOf('\n}\n', at) + 2);
  return new Function(...Object.keys(scope), `${code}\nreturn ${name};`)(...Object.values(scope));
}
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

test('weekly (2.2 C, main.js onlinePath): the way to the board by a summary’s markers – v1 without any, v2 for a listed relic or a run of its week’s row, nothing for everything else (fail closed)', () => {
  const onlinePath = mainFn('onlinePath', { weekPlan, RELIC_LIMITS, isObj });
  const plain = { runId: 'r', seed: 'abc', characterId: 'vex', zoneIndex: 0, heat: 2, daily: false };
  assert.equal(onlinePath(plain), 'v1', 'a normal run');
  assert.equal(onlinePath({ ...plain, daily: true, seed: 'daily-2026-12-08', heat: 0 }), 'v1', 'a daily');
  assert.equal(onlinePath({ ...plain, relic: null }), 'v1');
  assert.equal(onlinePath({ ...plain, relic: '' }), 'v1', 'no relic worn (as the guard of 2.2 read it)');
  for (const id of Object.keys(RELIC_LIMITS)) assert.equal(onlinePath({ ...plain, relic: id }), 'v2', `${id}: a relic the server judges`);
  for (const id of ['nova', 'toString', '__proto__', 7, true]) assert.equal(onlinePath({ ...plain, relic: id }), null, `${String(id)}: none it judges`);
  assert.equal(onlinePath({ ...plain, daily: true, relic: 'glass' }), null, 'a daily never carries a marker');
  // a weekly run: its week's row, field by field
  const row = weekPlan(WEEK);
  const wk = { ...plain, seed: row.seed, characterId: row.characterId, zoneIndex: row.zoneIndex, heat: 0, weekly: WEEK, mutators: row.mutators.slice() };
  assert.equal(onlinePath(wk), 'v2', 'a weekly run of its row');
  const other = Object.keys(CONFIG.characters).find((id) => id !== row.characterId);
  const turned = [
    ['another seed', { seed: row.seed + 'x' }],
    ['another runner', { characterId: other }],
    ['another zone', { zoneIndex: (row.zoneIndex + 1) % CONFIG.zones.length }],
    ['heat', { heat: 1 }],
    ['a mutator more', { mutators: [...row.mutators, CONFIG.weekly.mutators.order.find((id) => !row.mutators.includes(id))] }],
    ['no mutators', { mutators: [] }],
    ['mutators missing', { mutators: undefined }],
    ['not a Monday', { weekly: new Date(Date.parse(WEEK) + DAY).toISOString().slice(0, 10) }],
    ['no week key', { weekly: 20261207 }],
    ['with a relic', { relic: 'glass' }],
    ['a marker it never writes (mode)', { mode: 'weekly' }],
    ['a marker it never writes (week)', { week: WEEK }],
    ['a daily', { daily: true }],
  ];
  for (const [how, change] of turned) assert.equal(onlinePath({ ...wk, ...change }), null, how);
  assert.equal(onlinePath({ ...plain, mutators: row.mutators.slice() }), null, 'mutators without a week');
  const pair = findWeek((r) => r.mutators.length > 1);
  const pr = weekPlan(pair);
  const pw = { ...plain, seed: pr.seed, characterId: pr.characterId, zoneIndex: pr.zoneIndex, heat: 0, weekly: pair, mutators: pr.mutators.slice() };
  assert.equal(onlinePath(pw), 'v2');
  assert.equal(onlinePath({ ...pw, mutators: pr.mutators.slice().reverse() }), null, 'its mutators in another order');
});

test('weekly (2.2 C): the menu’s DAILY dot lights for the unplayed week too – only while the week shows (CONFIG.weekly.needServer)', () => {
  const steps = ['daily', 'die', 'menu'];
  const shown = online({ storage: store(player()), steps });
  assert.equal(shown.looks[2].menu, true);
  assert.equal(shown.looks[2].dailyDot, true, 'the daily played, the week not: the dot');
  const hidden = online({ storage: store(player()), config: { 'weekly.needServer': true }, steps });
  assert.equal(hidden.looks[2].dailyDot, false, 'a week that does not show lights nothing');
});

test('weekly (2.2 C, the global board): a weekly run waits in the v2 outbox while the server knows only v1 – never over v1; once it knows /v2 it is sent there; a normal and a daily run go over v1 exactly as before', () => {
  const a = online({ storage: store(player()), steps: ['tab', 'play', 'wait:1000', 'die'] });
  const died = a.looks[3];
  assert.deepEqual(died.outbox2, [{ runId: died.result.runId, mode: 'weekly', week: INFO.week, mutators: IDS, relic: null, heat: 0, daily: false, characterId: INFO.characterId, zoneIndex: INFO.zoneIndex }]);
  assert.deepEqual([died.outbox, died.scorePosts, died.net.v2], [[], 0, 0], 'nothing over v1, nothing to /v2 before the server knows it');
  assert.equal(died.net.probe, 1, 'review L7: after the run the board asked once whether the server knows /v2 – its answer did not say so');
  // review L7: the first start after the update – no api kept, the rank tile's rank fresh (kept under 6 h: the start
  // asks no rank), the run the only thing to send. The server's answer to the board's question says api 2: the run
  // goes to /v2 at once, not hours later
  const freshRank = { 'voidrunners.lbRank': JSON.stringify({ rank: 7, at: WALL - 3600000 }) };
  const c = online({ storage: store(player(), freshRank), net: { api: 2, v2: true }, steps: ['tab', 'play', 'wait:1000', 'die'] });
  const learned = c.looks[3];
  assert.deepEqual([learned.net.v2, learned.outbox2, learned.outbox, learned.scorePosts], [1, [], [], 0], 'sent to /v2/scores right after the run');
  const b = online({ storage: store(player(), API2), net: { api: 2, v2: true }, steps: ['tab', 'play', 'wait:1000', 'die'] });
  const sent = b.looks[3];
  assert.equal(sent.net.v2, 1, 'sent to /v2/scores');
  assert.equal(sent.net.probe, 0, 'api 2 known: never asked');
  assert.deepEqual(sent.net.v2runs, [{ runId: sent.result.runId, mode: 'weekly', week: INFO.week, mutators: IDS, relic: null, heat: 0 }]);
  assert.deepEqual([sent.outbox2, sent.outbox, sent.scorePosts], [[], [], 0], 'answered: gone from the outbox; never over v1');
  // the same server: a normal and a daily run over v1 – the run of toRun, no v2 marker (a guard: as before 2.2 C)
  // the server knows /v2 and the first POST /v1 is held: the normal run is sent, the daily waits behind it
  const f = online({ storage: store(player(), API2), net: { api: 2, v2: true }, full: true, steps: ['normal', 'die', 'daily', 'die'] });
  const [, normal, , daily] = f.looks;
  const shape = Object.keys(toRun({}, {}));
  const same = (run, summary) => toRun(summary, { endedAt: run.endedAt, version: run.version });
  assert.equal(normal.scorePosts, 1, 'the normal run over v1');
  assert.deepEqual(normal.v1sent, [shape], 'exactly the fields of toRun');
  assert.deepEqual(normal.full.sent[0], same(normal.full.sent[0], normal.full.summary), 'byte for byte the run toRun builds');
  assert.equal(daily.full.summary.daily, true);
  assert.deepEqual(daily.v1keys, [shape, shape], 'the daily waits in the v1 outbox behind it, the same shape');
  assert.deepEqual(daily.full.v1[1], same(daily.full.v1[1], daily.full.summary), 'byte for byte the daily’s run of toRun');
  assert.deepEqual([daily.net.v2, daily.outbox2], [0, []], 'nothing over /v2');
});

test('weekly (2.2 C, the global board): a relic run takes the v2 way – each relic RELIC_LIMITS lists; one it does not list (the server does not judge it) never goes online', () => {
  const relics = Object.keys(RELIC_LIMITS);
  assert.ok(relics.length > 0);
  const steps = relics.flatMap((id) => [`relic:${id}`, 'die']);
  const f = online({ storage: store(relicPlayer('glass')), steps });
  const last = f.looks[f.looks.length - 1];
  assert.deepEqual(
    last.outbox2.map((x) => [x.mode, x.relic, x.week, x.mutators]),
    relics.map((id) => ['relic', id, null, null]),
    'each relic run waits for /v2',
  );
  assert.deepEqual([last.outbox, last.scorePosts], [[], 0], 'never over v1');
  // the relic of the save, unlisted: neither outbox
  const off = online({ storage: store(relicPlayer('glass')), unlistRelic: 'glass', steps: ['normal', 'die'] });
  const died = off.looks[1];
  assert.equal(died.result.relic, 'glass');
  assert.deepEqual([died.outbox2, died.outbox, died.scorePosts], [[], [], 0], 'a relic RELIC_LIMITS does not list stays on the device');
  // at api 2 the listed relic is sent to /v2
  const sent = online({ storage: store(relicPlayer('glass'), API2), net: { api: 2, v2: true }, steps: ['normal', 'die'] });
  assert.deepEqual(sent.looks[1].net.v2runs.map((x) => [x.mode, x.relic]), [['relic', 'glass']]);
  assert.equal(sent.looks[1].scorePosts, 0);
});

test('weekly (2.2 C): a weekly run given up (RUN AUFGEBEN) is booked on the device and never goes online', () => {
  const f = online({ storage: store(player(), API2), net: { api: 2, v2: true }, steps: ['tab', 'play', 'wait:1000', 'pause', 'quit'] });
  const quit = f.looks[4];
  assert.deepEqual([quit.result.abandoned, quit.result.weekly], [true, INFO.week]);
  assert.equal(quit.saved.weeks[INFO.week].runs, 1, 'booked for the week');
  assert.deepEqual([quit.outbox2, quit.outbox, quit.net.v2, quit.scorePosts], [[], [], 0, 0], 'never online');
});

// --- a weekly run across app starts --------------------------------------------------------------------------------

let kept = null;
/** A weekly run played 2 s, then the app went to the background and was killed: the kept weekly run. */
function keptWeekly() {
  if (kept === null) {
    const f = online({ storage: store(player()), steps: ['tab', 'play', 'wait:2000', 'hide'] });
    const hid = f.looks[3];
    assert.deepEqual([hid.kept.runId, hid.kept.world], [hid.run.runId, true], 'leaving the app keeps the run');
    kept = { runId: hid.run.runId, storage: f.storage };
  }
  return kept;
}

test('weekly (2.2 C): a kept weekly run comes back as one – its week, mutators and rules – and its death takes the v2 way', () => {
  const k = keptWeekly();
  const f = online({ storage: k.storage, steps: ['resume', 'wait:500', 'die'] });
  const [back, , died] = f.looks;
  assert.deepEqual([back.scene, back.run.runId], ['run', k.runId], 'continued');
  assert.deepEqual(back.run.weekly, { week: INFO.week, mutators: IDS });
  assert.equal(back.run.rules, buildWeekRules(IDS).id);
  assert.deepEqual(back.report, { weekly: INFO.week, mutators: IDS, relic: null, daily: false });
  assert.deepEqual([died.revive, died.result.weekly], [false, INFO.week]);
  assert.deepEqual(died.outbox2.map((x) => [x.runId, x.mode, x.week]), [[k.runId, 'weekly', INFO.week]]);
  assert.deepEqual(died.outbox, []);
});

test('weekly (2.2 C): a weekly run booked at a start – a kept run of another version, a pending death – keeps its week and takes the v2 way, never v1', () => {
  const k = keptWeekly();
  const rec = JSON.parse(k.storage['voidrunners.run']);
  assert.deepEqual([rec.summary.weekly, rec.summary.mutators, rec.summary.relic], [INFO.week, IDS, undefined], 'the snapshot’s summary names the week');
  const base = { ...k.storage };
  delete base['voidrunners.run'];
  const cases = [
    ['a kept run of another version', { ...base, 'voidrunners.run': JSON.stringify({ ...rec, version: '1.9.9' }) }],
    ['a pending death', { ...base, 'voidrunners.pendingDeath': JSON.stringify({ summary: { ...rec.summary, outcome: 'dead' }, version: CONFIG.version, at: WALL - 60000 }) }],
  ];
  for (const [how, storage] of cases) {
    const f = online({ storage, steps: ['wait:2000'] });
    const l = f.looks[0];
    assert.equal(l.menu, true, `${how}: not continued`);
    assert.deepEqual([l.saved.runs, l.saved.lastRunId], [6, k.runId], `${how}: booked once on the device`);
    assert.equal(l.saved.weeks[INFO.week].runs, 1, `${how}: for the week`);
    assert.deepEqual(l.outbox2.map((x) => [x.runId, x.mode, x.week, x.mutators]), [[k.runId, 'weekly', INFO.week, IDS]], `${how}: the v2 way`);
    assert.deepEqual([l.outbox, l.scorePosts], [[], 0], `${how}: never v1`);
  }
});

// --- the dev tools' weekly runs ------------------------------------------------------------------------------------

test('weekly (2.2 C, dev tools): __vr.startWeekly and ?week= play a week without the date check – marked, never online; the same run from the tab goes online', () => {
  const f = online({ storage: store(player(), API2), net: { api: 2, v2: true }, steps: ['dev', 'wait:500', 'die', 'menu', 'tab', 'play', 'wait:500', 'die'] });
  const [dev, , devDied, , , play, , died] = f.looks;
  assert.equal(dev.started, true);
  assert.deepEqual(dev.run.weekly, { week: INFO.week, mutators: IDS });
  assert.ok(dev.run.runId.startsWith('devweek-'), 'its run id is marked');
  assert.deepEqual([devDied.result.weekly, devDied.net.v2, devDied.outbox2, devDied.outbox], [INFO.week, 0, [], []], 'never online');
  assert.ok(!play.run.runId.startsWith('devweek-'));
  assert.equal(died.net.v2, 1, 'the tab’s run is sent');
  assert.equal(died.net.v2runs[0].runId, play.run.runId);
  // ?week=: another week of the plan in the tab – its row, a marked run
  const other = weekAt(2);
  const oi = weeklyInfo(noonOf(other));
  const q = online({ url: LB_URL + '&week=' + other, storage: store(player(), API2), net: { api: 2, v2: true }, steps: ['tab', 'play', 'wait:500', 'die'] });
  assert.equal(q.looks[0].sheet.title, oi.title, 'the tab shows ?week=');
  assert.deepEqual(q.looks[1].run.weekly, { week: other, mutators: oi.mutators.map((m) => m.id) });
  assert.ok(q.looks[1].run.runId.startsWith('devweek-'));
  assert.deepEqual([q.looks[3].net.v2, q.looks[3].outbox2], [0, []], 'never online');
  assert.equal(q.dev.dev, other);
  // a release host knows no ?week=
  const r = week({ url: RELEASE_URL + '?week=' + other, storage: store(player()), steps: ['tab'] });
  assert.equal(r.looks[0].sheet.title, INFO.title, 'a release host shows this week');
  assert.equal(r.dev, null, 'and has no __vr');
});

// --- RANGLISTE, needServer, a week that turns ----------------------------------------------------------------------

test('weekly (2.2 C, RANGLISTE): the board WOCHE only once the server knows /v2; its list only when the server plays the app’s plan row', () => {
  const day = 'daily-' + new Date(WALL).toISOString().slice(0, 10);
  const v1 = online({ storage: store(player()), steps: ['tab', 'play', 'wait:500', 'die', 'menu', 'ranking'] });
  const r1 = v1.looks[5].rank;
  assert.deepEqual(r1.boards, ['alltime', day], 'an older server: no WOCHE');
  assert.equal(v1.looks[5].outbox2.length, 1, 'the weekly run waits for /v2 …');
  assert.doesNotMatch(r1.text, /wartet auf Verbindung|warten auf Verbindung/, '… which is no „waiting for a connection“');
  const v2 = online({ storage: store(player(), API2), net: { api: 2 }, steps: ['tab', 'play', 'wait:500', 'die', 'menu', 'ranking'] });
  assert.equal(v2.looks[5].net.v2, 1, 'a server that knows /v2: sent, its answer held');
  assert.match(v2.looks[5].rank.text, /1 Ergebnis wartet auf Verbindung/, 'that one waits for the connection');
  const same = online({ storage: store(player(), API2), net: { api: 2, plan: 'same' }, steps: ['ranking', 'board:weekly-' + WEEK] });
  assert.deepEqual(same.looks[0].rank.boards, ['alltime', day, 'weekly-' + WEEK], 'WOCHE beside ALLZEIT and DAILY HEUTE');
  const wb = same.looks[1].rank;
  assert.deepEqual([wb.on, wb.rows], ['weekly-' + WEEK, 1], 'the week’s list');
  assert.ok(!wb.text.includes(PLAN_TEXT));
  assert.ok(same.looks[1].net.top.includes('weekly-' + WEEK));
  const other = online({ storage: store(player(), API2), net: { api: 2, plan: 'other' }, steps: ['ranking', 'board:weekly-' + WEEK] });
  const ob = other.looks[1].rank;
  assert.deepEqual([ob.on, ob.rows], ['weekly-' + WEEK, 0], 'another plan row: no list');
  assert.ok(ob.text.includes(PLAN_TEXT), 'the note why');
  const none = online({ storage: store(player(), API2), net: { api: 2, plan: null }, steps: ['ranking', 'board:weekly-' + WEEK] });
  assert.deepEqual([none.looks[1].rank.rows, none.looks[1].rank.text.includes(PLAN_TEXT)], [0, true], 'no plan row at all: the same');
});

test('weekly (2.2 C, CONFIG.weekly.needServer): true – the tab WOCHE waits for a server that knows /v2; false (F2) – it is there from the start', () => {
  const wait = online({ storage: store(player()), config: { 'weekly.needServer': true }, steps: ['tab'] });
  assert.deepEqual([wait.looks[0].sheet.tabs, wait.looks[0].sheet.week], [false, false], 'the daily alone');
  assert.equal(wait.dev.model, null);
  const ready = online({ storage: store(player(), API2), net: { api: 2 }, config: { 'weekly.needServer': true }, steps: ['tab'] });
  assert.deepEqual(ready.looks[0].sheet, { tabs: true, week: true, title: INFO.title });
  assert.equal(CONFIG.weekly.needServer, false, 'F2: the release starts the week at once');
  const now = online({ storage: store(player()), steps: ['tab'] });
  assert.equal(now.looks[0].sheet.tabs, true);
});

test('weekly (2.2 C): the open window follows Monday 00:00 UTC – the tab turns to the new week, SPIELEN plays it', () => {
  const next = weekAt(1);
  const wall = Date.parse(next + 'T00:00:00Z') - 5000; // Sunday 23:59:55 UTC (the boot and the taps take ≈ 3 s)
  const before = weeklyInfo(wall);
  const after = weeklyInfo(wall + 9000);
  assert.notEqual(before.week, after.week);
  const f = week({ wall, storage: store(player({}, wall)), steps: ['tab', 'wait:6000', 'play'] });
  assert.equal(f.looks[0].sheet.title, before.title);
  assert.equal(f.looks[1].sheet.title, after.title, 'the tab shows the new week');
  assert.deepEqual(f.looks[2].run.weekly, { week: next, mutators: after.mutators.map((m) => m.id) }, 'SPIELEN plays it');
});

// --- the server's clock on a release host (user decision F3) --------------------------------------------------------

test('weekly (2.2 C, F3, release host): no answer of the server – no start, a note; its answer – the run; a clock in another week – no start', () => {
  const off = week({ url: RELEASE_URL, storage: store(player(), LB_ID), net: { clock: ['offline'] }, steps: ['tab', 'play', 'tab', 'play'] });
  const [, refused, , started] = off.looks;
  assert.deepEqual([refused.hud, refused.menu, refused.net.clock], [false, true, 1], 'offline: still the menu');
  assert.ok(refused.toasts.includes(NET_TEXT), 'the note');
  assert.deepEqual([started.hud, started.points, started.net.clock], [true, true, 2], 'answered: the weekly run (its points chip)');
  const wrong = week({ url: RELEASE_URL, storage: store(player(), LB_ID), net: { clock: [{ shift: 8 * DAY }] }, steps: ['tab', 'play'] });
  assert.deepEqual([wrong.looks[1].hud, wrong.looks[1].menu, wrong.looks[1].net.clock], [false, true, 1]);
  assert.ok(wrong.looks[1].toasts.includes(CLOCK_TEXT), 'a device clock in another week than the server’s');
  const none = week({ url: RELEASE_URL, storage: store(player(), LB_ID), config: { 'online.endpoint': '' }, net: {}, steps: ['tab', 'play'] });
  assert.deepEqual([none.looks[1].hud, none.looks[1].net.clock], [false, 0], 'no server to ask: no start');
  assert.ok(none.looks[1].toasts.includes(NET_TEXT));
});

test('weekly and daily (2.2 C review M1, release host): 10 minutes into a week, the server’s kept list of 23:30 – the 2.2 worker’s `now` lets both start; a worker before 2.2 (only the list’s `at`) turns them down as before', () => {
  const wall = Date.parse(weekAt(1) + 'T00:10:00Z'); // a Monday, 00:10 UTC (01:10 in Germany in winter)
  const stale = 40 * 60000; // the kept list (list_cache) was built on Sunday 23:30 – it lives up to an hour
  const storage = () => store(player({}, wall), LB_ID);
  const w = week({ url: RELEASE_URL, wall, storage: storage(), net: { clock: [{ stale }] }, steps: ['tab', 'play'] });
  const wk = w.looks[1];
  assert.deepEqual([wk.hud, wk.points, wk.net.clock, wk.toasts.includes(CLOCK_TEXT)], [true, true, 1, false], 'the week: its run, no note');
  if (wk.run) assert.equal(wk.run.weekly && wk.run.weekly.week, weekAt(1), 'this week’s row');
  const d = week({ url: RELEASE_URL, wall, storage: storage(), net: { clock: [{ stale }] }, steps: ['tab', 'daily-tab', 'play'] });
  const dl = d.looks[2];
  assert.deepEqual([dl.hud, dl.points, dl.net.clock, dl.toasts.includes(CLOCK_TEXT)], [true, true, 1, false], 'the daily: its run, no note');
  if (dl.run) assert.deepEqual([dl.run.daily, dl.run.weekly], [true, null]);
  // a worker before 2.2 sends no `now`: the list's `at` as before – the fix works once the 2.2 worker is live
  const old = week({ url: RELEASE_URL, wall, storage: storage(), net: { clock: [{ shift: -stale }] }, steps: ['tab', 'play'] });
  assert.deepEqual([old.looks[1].hud, old.looks[1].menu], [false, true]);
  assert.ok(old.looks[1].toasts.includes(CLOCK_TEXT), 'turned down, as before the update');
});

test('weekly (2.2 C, F3, release host): the check holds for the session – NEUSTART and NOCHMAL start at once; after a return to the app or a jump of the device clock the server is asked again', () => {
  const f = week({
    url: RELEASE_URL,
    storage: store(player(), LB_ID),
    net: { clock: ['ok', 'ok', 'ok'] },
    steps: ['tab', 'play', 'pause', 'restart', 'pause', 'quit', 'again', 'away', 'restart', 'skew:' + (CONFIG.daily.clockSlackMs + 60000), 'pause', 'restart'],
  });
  const s = byStep(f);
  assert.deepEqual([s['1:play'].hud, s['1:play'].net.clock], [true, 1], 'asked once');
  assert.deepEqual([s['3:restart'].hud, s['3:restart'].pause, s['3:restart'].net.clock], [true, null, 1], 'NEUSTART: at once');
  assert.ok(s['5:quit'].results, 'RUN AUFGEBEN: the results');
  assert.deepEqual([s['5:quit'].outbox2, s['5:quit'].outbox], [[], []], 'a given-up run never goes online');
  assert.deepEqual([s['6:again'].hud, s['6:again'].net.clock], [true, 1], 'NOCHMAL: at once');
  assert.ok(s['7:away'].pause, 'back from the background: the pause');
  assert.deepEqual([s['8:restart'].hud, s['8:restart'].pause, s['8:restart'].net.clock], [true, null, 2], 'after the return: asked again');
  assert.deepEqual([s['11:restart'].pause, s['11:restart'].net.clock], [null, 3], 'after a jump of the device clock: asked again');
});

test('weekly (2.2 C, F3, release host): an answer that comes after the app was left counts no more; NEUSTART turned down keeps the run, paused', () => {
  const held = week({ url: RELEASE_URL, storage: store(player(), LB_ID), net: { clock: ['hold', 'ok'] }, steps: ['tab', 'play', 'away', 'release', 'tab', 'play'] });
  const [, waiting, , late, , started] = held.looks;
  assert.deepEqual([waiting.hud, waiting.net.clock], [false, 1], 'waiting for the server');
  assert.deepEqual([late.hud, late.menu], [false, true], 'its answer after the return: no run');
  assert.deepEqual([started.hud, started.net.clock], [true, 2], 'asked again: the run');
  const down = week({ url: RELEASE_URL, storage: store(player(), LB_ID), net: { clock: ['ok', 'offline'] }, steps: ['tab', 'play', 'away', 'restart'] });
  const refused = down.looks[3];
  assert.equal(refused.net.clock, 2);
  assert.ok(refused.toasts.includes(NET_TEXT), 'the note');
  assert.deepEqual([refused.hud, !!refused.pause, refused.pause && refused.pause.restart], [true, true, true], 'the run stays, paused, NEUSTART still there');
});

const MOVED_TEXT = 'Neue Woche – starte sie im Menü';

test('weekly (2.2 C QA): the week turns over after a run – NOCHMAL opens the window on the new week and starts no run of the old one (SPIELEN there starts the new week); NEUSTART keeps the paused run with a note', () => {
  const NEXT = weekAt(1);
  const a = week({ storage: store(player()), steps: ['tab', 'play', 'die', 'skew:' + 7 * DAY, 'again', 'play'] });
  const [, played, died, , again, next] = a.looks;
  assert.deepEqual([played.hud, played.run.weekly.week], [true, WEEK]);
  assert.ok(died.results, 'the results');
  assert.deepEqual([again.hud, again.menu, again.sheet && again.sheet.title], [false, true, titleOf(NEXT)], 'NOCHMAL: the window on the new week');
  assert.equal(again.run.runId, died.run.runId, '… and no run of the week before');
  assert.deepEqual([next.hud, next.run.weekly.week], [true, NEXT], 'SPIELEN there: the new week');
  const r = week({ storage: store(player()), steps: ['tab', 'play', 'pause', 'skew:' + 7 * DAY, 'restart'] });
  const [, , paused, , restart] = r.looks;
  assert.deepEqual([restart.hud, !!restart.pause, restart.run.runId, restart.run.weekly.week], [true, true, paused.run.runId, WEEK], 'NEUSTART: the run stays, paused');
  assert.ok(restart.toasts.includes(MOVED_TEXT), '… with the note');
});

test('weekly (2.2 C QA, release host): the week turns while the server’s clock is asked – its answer after Monday 00:00 UTC starts no run of the week before; the window shows the new week', () => {
  const NEXT = weekAt(1);
  // 5 s before Monday: SPIELEN asks while it is still Sunday (the steps before it take about 3 s of the clock), and the
  // held answer comes after Monday 00:00 UTC
  const wall = Date.parse(NEXT + 'T00:00:00Z') - 5000;
  const f = week({ url: RELEASE_URL, wall, storage: store(player({}, wall), LB_ID), net: { clock: ['hold'] }, steps: ['tab', 'play', 'wait:3000', 'release', 'wait:1000'] });
  const [tab, asked, , answered, later] = f.looks;
  assert.equal(tab.sheet && tab.sheet.title, titleOf(WEEK), 'Sunday 23:59: this week');
  assert.deepEqual([asked.hud, asked.net.clock], [false, 1], 'asked');
  for (const l of [answered, later]) assert.equal(l.hud, false, `${l.step}: no run of the week before`);
  assert.deepEqual([later.menu, later.sheet && later.sheet.title], [true, titleOf(NEXT)], 'the window on the new week');
});
const HINT_TEXT = 'Datum wird geprüft …';

test('weekly (2.2 C, F3, release host): „Datum wird geprüft …“ while a start waits for the server’s clock – after a moment, not when it answers at once or the check holds, never once the app was left', () => {
  const slow = week({ url: RELEASE_URL, storage: store(player(), LB_ID), net: { clock: ['hold'] }, steps: ['tab', 'play', 'wait:300', 'release'] });
  const [, asked, later, answered] = slow.looks;
  assert.deepEqual([asked.hud, asked.net.clock, asked.toasts.includes(HINT_TEXT)], [false, 1, false], 'asked – no note at once (the answer usually comes first)');
  assert.deepEqual([later.hud, later.toasts.includes(HINT_TEXT)], [false, true], 'still waiting a moment later: the note');
  assert.equal(answered.hud, true, 'the answer: the run');
  const s = byStep(week({ url: RELEASE_URL, storage: store(player(), LB_ID), net: { clock: ['ok', 'hold'] }, steps: ['tab', 'play', 'wait:300', 'pause', 'restart', 'wait:300', 'away', 'restart', 'wait:300', 'release'] }));
  assert.deepEqual([s['2:wait:300'].hud, s['2:wait:300'].toasts.includes(HINT_TEXT)], [true, false], 'an answer at once: no note');
  assert.deepEqual([s['5:wait:300'].hud, s['5:wait:300'].net.clock, s['5:wait:300'].toasts.includes(HINT_TEXT)], [true, 1, false], 'NEUSTART while the check holds: no question, no note');
  const frozen = s['7:restart'];
  assert.deepEqual([frozen.hud, frozen.pause, frozen.net.clock, frozen.toasts.includes(HINT_TEXT)], [true, null, 2, false], 'NEUSTART after a return: asked, the run frozen');
  assert.deepEqual([s['8:wait:300'].pause, s['8:wait:300'].toasts.includes(HINT_TEXT)], [null, true], '… and a moment later the note – it never looks like a hang');
  assert.deepEqual([s['9:release'].hud, s['9:release'].pause, s['9:release'].toasts.includes(NET_TEXT)], [true, null, false], 'the answer: the new run');
  const left = week({ url: RELEASE_URL, storage: store(player(), LB_ID), net: { clock: ['hold'] }, steps: ['tab', 'play', 'away', 'release', 'wait:1000'] });
  for (const l of left.looks.slice(2)) assert.equal(l.toasts.includes(HINT_TEXT), false, `${l.step}: no note once the app was left`);
  assert.equal(left.looks[4].hud, false, 'and its late answer starts nothing');
});

// --- debug F (2.2 C, the DEV app's phone test): a test week for the WOCHE tab ------------------------------------
// The DEV app has no ?week= and no window.__vr: the key F of the debug overlay (its button on the phone) is its way to
// every week of the plan. The rows are read at run time (group L may change them).
const ROWS = CONFIG.weekly.rotations;
const DBG_URL = LB_URL + '&debug=1';

/** The real week of these tests: two rows before the plan's last pair – the second test week (played) is that pair, and
 * the walk to the last row stays short. */
function realWeekForF() {
  // (lead: from the second-to-last row down – the test needs at least three rows after the real week)
  for (let i = ROWS.length - 2; i >= 2; i--) if (ROWS[i].mutators.length > 1) return ROWS[i - 2].week;
  throw new Error('the plan has no pair of mutators in rows 3 … second-to-last');
}
/** Debug F's note on a test week: its Monday (TT.MM.), runner, zone and mutators. */
function testWeekNote(wk) {
  const row = weekPlan(wk);
  const names = row.mutators.map((id) => CONFIG.weekly.mutators[id].name).join(' + ');
  return `Test-Woche: ${wk.slice(8, 10)}.${wk.slice(5, 7)}. · ${CONFIG.characters[row.characterId].name} · Zone ${row.zoneIndex + 1} · ${names}`;
}
const titleOf = (wk) => weeklyInfo(noonOf(wk)).title;
const idsOf = (wk) => weekPlan(wk).mutators;

test('weekly (2.2 C, debug F – the DEV app’s phone test): each press the next week of the plan up to its last row, then off; the tab and an open window follow it, SPIELEN and NOCHMAL play it as a dev run – never online; the key is the menu’s only; off: the real week again', () => {
  const real = realWeekForF();
  const wall = noonOf(real);
  const later = ROWS.map((r) => r.week).filter((w) => w > real); // every row after the real week, in order
  assert.ok(later.length >= 3);
  const steps = [
    'key:KeyF', // 0  the menu: the week after the real one
    'tab', //      1
    'key:KeyF', // 2  the window open: the next week (the pair) – the window follows
    'close', //    3
    'debug', //    4  the overlay off (the test week stays): from here on the dev mark alone keeps its runs home
    'tab', //      5
    'play', //     6  SPIELEN: the pair's week
    'die', //      7
    'again', //    8  NOCHMAL: the same week
    'die', //      9
    'menu', //     10
    'debug', //    11 the overlay on
    'normal', //   12 a run
    'key:KeyF', // 13 in the run: nothing
    'btn:F', //    14 its button there: only in the menu
    'die', //      15
    'key:KeyF', // 16 the results: only in the menu
    'menu', //     17
    ...later.slice(2).map(() => 'key:KeyF'), // the rest of the plan – the presses outside the menu changed nothing
    'key:KeyF', // off
    'debug',
    'tab', // the real week
    'play',
    'die',
    'menu',
    'debug',
    'key:KeyF', // from the start again
  ];
  const f = online({ wall, storage: store(player({}, wall)), url: DBG_URL, steps });
  const L = f.looks;
  assert.deepEqual(
    L.filter((l) => l.step === 'key:KeyF' || l.step === 'btn:F').map((l) => l.note),
    [testWeekNote(later[0]), testWeekNote(later[1]), null, 'Nur im Menü', 'Nur im Menü', ...later.slice(2).map(testWeekNote), 'Test-Woche aus', testWeekNote(later[0])],
    'next week … last row, off, again – never outside the menu',
  );
  assert.deepEqual([L[1].sheet.title, L[1].sheetMutators], [titleOf(later[0]), idsOf(later[0])], 'the tab on the test week');
  assert.deepEqual([L[2].popup, L[2].sheet.title, L[2].sheetMutators], ['daily', titleOf(later[1]), idsOf(later[1])], 'an open window follows the key');
  assert.deepEqual([L[4].debugOn, L[5].sheet.title], [false, titleOf(later[1])], 'the overlay off: the test week stays');
  const row = weekPlan(later[1]);
  assert.ok(row.mutators.length > 1, 'a pair');
  for (const i of [6, 8]) {
    const run = L[i].run;
    assert.ok(run.runId.startsWith('devweek-'), `${L[i].step}: a dev run (${run.runId})`);
    assert.deepEqual(
      [run.weekly, run.characterId, run.zoneIndex, run.seed, run.rules, run.heat, run.daily],
      [{ week: later[1], mutators: row.mutators }, row.characterId, row.zoneIndex, row.seed, buildWeekRules(row.mutators).id, 0, false],
      `${L[i].step}: the test week's row`,
    );
  }
  assert.notEqual(L[8].run.runId, L[6].run.runId, 'NOCHMAL: a new run');
  for (const i of [7, 9]) {
    assert.equal(L[i].result.weekly, later[1]);
    assert.deepEqual([L[i].outbox2, L[i].outbox, L[i].scorePosts, L[i].net.v2], [[], [], 0, 0], `${L[i].step}: never online`);
  }
  assert.equal(L[9].saved.weeks[later[1]].runs, 2, 'booked on this save as attempts of that week');
  // off: the real week – a run of it is no dev run and takes the way to the board (the server here knows only v1)
  const n = L.length;
  const [tab, play, died] = [L[n - 6], L[n - 5], L[n - 4]];
  assert.deepEqual([tab.step, tab.debugOn, tab.sheet.title, tab.sheetMutators], ['tab', false, titleOf(real), idsOf(real)]);
  assert.equal(play.run.runId.startsWith('devweek-'), false, 'the real week: no dev run');
  assert.deepEqual(play.run.weekly, { week: real, mutators: idsOf(real) });
  assert.deepEqual(died.outbox2.map((x) => [x.runId, x.mode, x.week]), [[play.run.runId, 'weekly', real]], 'it waits for /v2');
  assert.equal(f.dev.dev, later[0], '__vr.weekly: the first test week once more');
});

test('weekly (2.2 C, debug F): a test week is never saved – the next app start shows the real week; a release host has no such key', () => {
  const real = realWeekForF();
  const wall = noonOf(real);
  const a = online({ wall, storage: store(player({}, wall)), url: DBG_URL, steps: ['key:KeyF', 'tab'] });
  assert.equal(a.looks[1].sheet.title, titleOf(ROWS.map((r) => r.week).find((w) => w > real)), 'the test week');
  const b = online({ wall, storage: a.storage, url: DBG_URL, steps: ['tab'] });
  assert.deepEqual([b.looks[0].sheet.title, b.dev.dev], [titleOf(real), null], 'a new start: the real week');
  const r = week({ wall, url: RELEASE_URL + '?debug=1', storage: store(player({}, wall), LB_ID), net: {}, steps: ['key:KeyF', 'tab'] });
  assert.deepEqual([r.looks[0].debugOn, r.looks[0].note], [true, null], 'a release host: the performance overlay, no key');
  assert.equal(r.looks[1].sheet.title, titleOf(real));
});
