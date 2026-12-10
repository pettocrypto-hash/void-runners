// 2.2 A DER ABGRUND – the shell in the app (A-BAUPLAN.md §4 A2 „Shell“, A2-SCHNITTSTELLE.md): main.js on the fake
// browser (tests/app-child.mjs, the scenario 'abyss'; one child process per app start).
// - the tile (the menu's handler onAbyss) chooses the abyss once TEMPEST is beaten; START plays it: createWorld({ abyss:
//   true }) without a relic, at heat 0; a zone's tile leaves it;
// - the HUD chip counts the depths, the pause names the depth, the results get the abyss card (abyssRun);
// - a death keeps the run's credits × retention (2.3 C: the wage, no cap – bounded by what its depth could pay), the heat
//   stays; the run goes over /v2 only (mode 'abyss')
//   once the server reports api 2, never over v1; a test run (the debug jump, any cheat, debug 0's test unlock) never;
// - a lost run and a pending death are booked with their markers; forged markers stay on the device;
// - a resumed abyss snapshot stays an abyss run; the ABGRUND board (api 2, unlocked) with its rows and the rank toast;
// - the music by block and each depth boss's song; debug 0 (menu: the test unlock, never saved; run: +1 depth).
// On their own: main.js onlinePath (every forged summary) and the music rotation; the normalizers of src/ui/models.js (the
// interface for the screens).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { CONFIG } from '../src/config.js';
import { dayKey } from '../src/core/time.js';
import { ABYSS_MARKERS, abyssKeepMax, pactMarks } from '../src/meta/abyss.js';
import { defaultProfile } from '../src/meta/profile.js';
import { ABYSS_LIMITS, RELIC_LIMITS, abyssScore, toRunV2, weekPlan } from '../src/meta/ranking.js';
import { runLockedAbilities } from '../src/meta/shop.js';
import { abyssWageText } from '../src/meta/views.js';
import * as M from '../src/ui/models.js';

const CHILD = fileURLToPath(new URL('./app-child.mjs', import.meta.url));
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const DAY = 86400000;
const WALL = Date.parse('2026-12-08T12:00:00Z');
const DEV_URL = 'http://localhost:5173/';
const LB_URL = 'http://localhost:5173/?lb=http://127.0.0.1:9';
const LB_ID = { 'voidrunners.lbId': JSON.stringify({ key: 'k'.repeat(43), playerId: 'player-1', name: 'TESTER' }) }; // an account
const API2 = { 'voidrunners.lbApi': '2' }; // the server said it knows /v2 (online-board API_KEY)
const HELD = { status: 200, body: { boards: {} }, hold: true }; // POST /v1/scores: counted, never answered
const CAP_TEXT = 'Mehr Credits gibt es in diesem Run nicht'; // 2.2's cap toast – 2.3 C: never said any more
const WAGE = CONFIG.abyss.wage; // 2.3 C: 25 a depth, 100 a warden, +20 % per pact
const json = (v) => JSON.parse(JSON.stringify(v));

/** A returning player who beat every zone (TEMPEST too: the abyss is open), wearing Glasherz, on heat 3. */
function player(fields = {}, { tempest = true } = {}) {
  const p = defaultProfile(WALL - DAY);
  p.stats.runs = 5;
  p.stats.deaths = 5;
  p.name = 'TESTER';
  for (const k of Object.keys(p.hints)) p.hints[k] = true;
  p.login = { lastDay: dayKey(WALL), claims: 3 };
  p.ads.offerShown.starter = true;
  const beaten = tempest ? 4 : 3;
  for (let i = 0; i < beaten; i++) p.zoneBest[i] = { ...(p.zoneBest[i] || {}), cleared: true, bestTime: 600 };
  p.zonesUnlocked = 4;
  for (let i = 1; i <= beaten; i++) p.achievements['boss' + i] = WALL - 3600000;
  p.relics = { selected: 'glass', wins: {} };
  p.heat = 3;
  p.bestHeat = 3;
  Object.assign(p, fields);
  return p;
}
const store = (p, more = {}) => ({ 'voidrunners.save': JSON.stringify(p), ...more });

/** One app start of the scenario 'abyss' → its facts (no failure, no error in a frame, a timer or a handler). */
function abyss(job) {
  const r = spawnSync(process.execPath, [CHILD], { cwd: ROOT, input: JSON.stringify({ scenario: 'abyss', wall: WALL, url: DEV_URL, spyMenu: true, autoCards: true, ...job }), encoding: 'utf8', maxBuffer: 64 << 20 });
  assert.equal(r.status, 0, r.stderr);
  const facts = JSON.parse(r.stdout);
  assert.equal(facts.failed, undefined, facts.failed);
  assert.deepEqual(facts.errors, [], 'no error in a frame, a timer or a handler');
  return facts;
}
/** On the leaderboard's way (dev host, ?lb=…, an account; v1 posts counted and held). */
const online = (job) => abyss({ url: LB_URL, scores: HELD, net: {}, ...job, storage: { ...job.storage, ...LB_ID } });
const byStep = (f) => Object.fromEntries(f.looks.map((l, i) => [`${i}:${l.step}`, l]));
const lastLook = (f) => f.looks[f.looks.length - 1];
const v1Runs = (storage) => JSON.parse(storage['voidrunners.lbOutbox'] || '[]').map((e) => e.run);
const v2Runs = (storage) => JSON.parse(storage['voidrunners.lbOutbox2'] || '[]').map((e) => e.run);
const savedOf = (storage) => JSON.parse(storage['voidrunners.save']);

// --- the tile, START, the run on screen ---------------------------------------------------------------------------

test('abyss (2.2 A): the tile chooses the abyss once TEMPEST is beaten; START plays it – createWorld({ abyss: true }) without the chosen relic, heat 0, the abilities of a normal run; the HUD chip counts the depth, the pause names it', () => {
  const p = player();
  const f = abyss({ storage: store(p), spyWorld: true, steps: ['tile', 'start', 'wait:1500', 'pause', 'resume'] });
  const [tile, start, played, paused] = f.looks;
  assert.equal(tile.tile, true, 'handlers.onAbyss(true) chose it');
  assert.equal(tile.ui.menu.selected, true, 'the menu model shows the tile chosen');
  assert.equal(f.worlds.length, 1);
  assert.deepEqual(f.worlds[0], { relic: null, daily: false, abyss: true, heat: 0, locked: runLockedAbilities(p, false) }, 'what main.js handed the simulation');
  assert.equal(start.scene, 'run');
  assert.deepEqual(
    { depth: start.abyss.depth, gate: start.abyss.gate, dev: start.abyss.dev, zoneIndex: start.abyss.zoneIndex, heat: start.abyss.heat, rules: start.abyss.rules },
    { depth: 1, gate: 0, dev: false, zoneIndex: 3, heat: 0, rules: null },
    'an abyss run at depth 1: zone 4 at heat 0, no relic, no test run',
  );
  assert.equal(start.reportAbyss.depth, 1, '__vr.report() names the abyss');
  assert.equal(played.profileAbyss.selected, true, 'the choice is saved (selected.abyss)');
  assert.equal(played.profileAbyss.zone, 0, 'selected.zone stays as it was');
  assert.equal(played.chip.cls, 'vr-pchip is-next is-abyss', 'the portal chip counts the depths');
  assert.equal(played.chip.label, 'TIEFE 1');
  assert.match(played.chip.value, /^1:5\d$/, 'the time to the next depth (every 120 s)');
  assert.deepEqual(paused.ui.pause, { abyss: { depth: 1, warden: false, best: 0, wageText: 'Lohn 0', pacts: [] }, restart: true }, 'the pause names the depth – 2.3 C / D: the wage so far, no pact yet; NEUSTART stays');
  // 2.3 A: the fake browser is offline (no tracks.json), so the abyss's own song cannot play: the 2.2 stand-in of block 1
  assert.equal(paused.music, CONFIG.abyss.fallbackMusic[0], 'block 1 plays its stand-in while its own song cannot play');
});

test('abyss (2.2 A): a zone tile leaves the abyss – START plays that zone with the chosen relic; a closed abyss has no tile and its handler chooses nothing', () => {
  const f = abyss({ storage: store(player()), spyWorld: true, steps: ['tile', 'zone:2', 'start'] });
  const [tile, zone, start] = f.looks;
  assert.equal(tile.tile, true);
  assert.equal(zone.zone, true);
  assert.equal(start.profileAbyss.selected, false, 'the zone tile took the abyss’s choice back (saved)');
  assert.equal(start.profileAbyss.zone, 2);
  assert.equal(zone.ui.menu.selected, false);
  assert.equal(start.abyss, null, 'a normal run');
  assert.deepEqual(f.worlds[0], { relic: 'glass', daily: false }, 'no abyss asked, the chosen relic worn');
  const closed = abyss({ storage: store(player({}, { tempest: false })), spyWorld: true, steps: ['tile', 'start'] });
  assert.equal(closed.looks[0].ui.menu, null, 'no tile while TEMPEST was never beaten');
  assert.equal(closed.looks[0].tile, false, 'the handler refuses');
  assert.equal(closed.looks[0].profileAbyss.selected, false);
  assert.equal(closed.looks[1].abyss, null);
  assert.equal(closed.worlds[0].abyss, undefined);
});

// --- the end of a run: credits, heat, the online way --------------------------------------------------------------

test('abyss (2.2 A, 2.3 C): a death keeps the run’s credits × retention – no cap any more: the sim banks every credit, the wage pays the depth (HUD chip), and the meta layer books at most what the depth could pay; the heat stays; the results get the abyss card; the run goes over /v2 (mode abyss, depth × 10.000 + s) at api 2, never over v1; its rank toast', () => {
  assert.deepEqual([WAGE.depth, WAGE.warden, WAGE.pact], [25, 100, 0.2], 'the wage of 2.3 C');
  assert.equal(CONFIG.abyss.creditCap, undefined, 'no credit cap in CONFIG.abyss any more');
  const f = online({
    storage: store(player(), API2),
    spyWorld: true,
    net: { api: 2, v2: true, boards: { abyss: { rank: 3, best: 20002, improved: true, previous: null, gapUp: 7 } } },
    // depth 1 ends by its own clock (no cheat: the run stays a real one), then credits far beyond 2.2's cap
    steps: ['tile', 'start', 'wait:1000', 'clock:0.5', 'wait:1200', 'bank:1000', 'die', 'wait:1500'],
  });
  const s = byStep(f);
  const paid = s['4:wait:1200'];
  assert.deepEqual([paid.abyss.depth, paid.abyss.wage, paid.abyss.credits, paid.abyss.dev], [2, WAGE.depth, WAGE.depth, false], 'the end of depth 1 pays the wage – the run’s only credits');
  assert.equal(paid.hudCredits, String(WAGE.depth), 'the HUD’s credit chip counts the wage');
  const banked = s['5:bank:1000'];
  assert.equal(banked.banked, 1000, 'the sim banks every credit – no cap');
  assert.equal(banked.abyss.credits, WAGE.depth + 1000);
  assert.equal(banked.abyss.wage, WAGE.depth, 'only the wage counts as wage');
  assert.equal(banked.hudCredits.replace(/\D/g, ''), String(WAGE.depth + 1000), 'the chip shows them all');
  assert.ok(!banked.toasts.includes(CAP_TEXT), 'no cap toast any more');
  const died = s['6:die'];
  assert.equal(died.revive, true, 'the revive offer as after any death');
  const sum = died.end.summary;
  assert.deepEqual([sum.abyss, sum.abyssCap, sum.abyssDev, sum.zoneIndex, sum.heat, sum.relic, sum.daily], [2, false, null, 3, 0, null, false], 'the summary’s markers (abyssCap stays, always false)');
  assert.deepEqual([sum.credits, sum.abyssWage, sum.abyssPacts], [WAGE.depth + 1000, WAGE.depth, []], 'its credits, its wage, no pact');
  // what the death keeps: credits × retention – but never more than the depth could have paid (meta/abyss.js abyssKeepMax,
  // the second line of defence in place of the cap: an honest run cannot reach it, a bug cannot pass it)
  const keptRaw = Math.floor(((WAGE.depth + 1000) * Math.round(sum.retention * 100)) / 100);
  const bound = abyssKeepMax({ abyss: 2, abyssBosses: 0 });
  assert.equal(bound, 2 * WAGE.depth, 'depth 2, no warden: two depths’ wage at most');
  assert.ok(keptRaw > bound, 'the forged thousand would keep more');
  assert.equal(died.end.reward.credits, bound, 'booked: the bound');
  assert.equal(died.end.reward.heatAfter, 3, 'the heat stays (a death in zone 4 would lower it)');
  assert.equal(died.profileAbyss.heat, 3);
  assert.deepEqual(died.profileAbyss.block, { best: 2, time: died.end.reward.abyss.time, runs: 1, exits: 0 }, 'booked in profile.abyss');
  assert.equal(died.ui.results.abyssRun, true, 'the results: no heat line');
  assert.equal(died.ui.results.abyss.depth, 2, 'and the abyss card');
  assert.equal(died.ui.results.abyss.headline, 'Gefallen in Tiefe 2');
  assert.deepEqual([died.ui.results.abyss.wage, died.ui.results.abyss.wageText, died.ui.results.abyss.pacts], [WAGE.depth, abyssWageText(WAGE.depth, 0), []], '2.3 C: the wage line instead of the cap line');
  assert.equal(died.ui.results.abyss.capText, undefined, 'no cap line');
  // the online way: /v2 alone
  const last = lastLook(f);
  assert.equal(last.v2Full.length, 1, 'sent over /v2');
  assert.deepEqual([last.v2Full[0].mode, last.v2Full[0].depth], ['abyss', 2]);
  assert.equal(last.v2Full[0].score, abyssScore({ depth: 2, time: f.net.v2runs[0].time }), 'its score: depth × 10.000 + seconds');
  assert.equal(last.scorePosts, 0, 'never over v1');
  assert.deepEqual(v1Runs(f.storage), []);
  assert.ok(last.toasts.includes('Platz 3 im Abgrund'), 'the ABGRUND board’s rank toast');
  assert.ok(!last.toasts.some((x) => x.startsWith('Neuer Rang')), 'no ALLZEIT toast');
});

test('abyss (2.3 C): an honest wage is kept × retention – a death after the first warden keeps 30 % of 225, far under the bound', () => {
  const f = abyss({ storage: store(player()), steps: ['tile', 'start', 'wait:500', 'jump', 'jump', 'jump', 'jump', 'cheat:killAll', 'wait:300', 'jump', 'wait:500', 'cheat:killAll', 'wait:1500', 'pick:none', 'die'] });
  const died = lastLook(f);
  const sum = died.end.summary;
  const wage = 5 * WAGE.depth + WAGE.warden;
  assert.equal(wage, 225, 'an exit after warden 1 would bank 225 (2.3-BDC-brief §2)');
  assert.deepEqual([sum.abyss, sum.abyssBosses, sum.abyssWage, sum.credits, sum.abyssPacts], [6, 1, wage, wage, []], 'the wage is the run’s only credit source');
  const kept = Math.floor((wage * Math.round(sum.retention * 100)) / 100);
  assert.ok(kept < abyssKeepMax({ abyss: 6, abyssBosses: 1 }), 'under the bound');
  assert.equal(died.end.reward.credits, kept, 'the death keeps wage × retention');
  assert.equal(died.ui.results.abyss.wageText, 'Lohn 225');
});

test('abyss (2.2 A, QA N3): an abyss run that does not improve the ABGRUND board brings no rank toast – „Platz n im Abgrund" only for a new best', () => {
  const f = online({
    storage: store(player(), API2),
    net: { api: 2, v2: true, boards: { abyss: { rank: 3, best: 20002, improved: false, previous: 20002, gapUp: 7 } } },
    steps: ['tile', 'start', 'wait:1000', 'die', 'wait:1500'],
  });
  const last = lastLook(f);
  assert.equal(last.v2Full.length, 1, 'sent over /v2 and answered');
  assert.ok(!last.toasts.some((x) => /im Abgrund/.test(x)), 'no rank toast: ' + JSON.stringify(last.toasts));
  assert.ok(!last.toasts.some((x) => x.startsWith('Neuer Rang')), 'nor an ALLZEIT toast');
});

test('abyss (2.2 A): before the server reports api 2 the abyss run waits in the second outbox – nothing over v1 or /v2', () => {
  const f = online({ storage: store(player()), steps: ['tile', 'start', 'wait:1000', 'die', 'wait:1000'] });
  const last = lastLook(f);
  assert.equal(last.end.summary.abyss, 1);
  assert.deepEqual(last.outbox2Full.map((x) => [x.mode, x.depth, x.relic, x.week]), [['abyss', 1, null, null]], 'kept for /v2');
  assert.equal(f.net.v2, 0, 'not sent: the server never said api 2');
  assert.equal(last.scorePosts, 0, 'never over v1');
  assert.deepEqual(v1Runs(f.storage), []);
});

test('abyss (2.2 A): a test run never reaches a board – the debug jump or any other cheat on the run (summary.abyssDev), even at api 2; the profile books it', () => {
  const f = online({
    storage: store(player(), API2),
    net: { api: 2, v2: true },
    steps: ['tile', 'start', 'wait:500', 'jump', 'die', 'menu', 'start', 'wait:500', 'cheat:heal', 'die', 'wait:1000'],
  });
  const s = byStep(f);
  assert.equal(s['3:jump'].jumped, 2, 'one depth further');
  assert.equal(s['3:jump'].abyss.dev, true, 'a test run from then on');
  assert.equal(s['4:die'].end.summary.abyssDev, true);
  assert.equal(s['8:cheat:heal'].abyss.dev, true, 'any cheat makes it a test run');
  assert.equal(s['9:die'].end.summary.abyssDev, true);
  const last = lastLook(f);
  assert.equal(last.profileAbyss.block.runs, 2, 'both booked on the device');
  assert.equal(f.net.v2, 0, 'never sent');
  assert.deepEqual(last.outbox2Full, [], 'never queued');
  assert.equal(last.scorePosts, 0);
  assert.deepEqual(v1Runs(f.storage), []);
});

// --- runs booked at the next start ---------------------------------------------------------------------------------

test('abyss (2.2 A): a lost abyss run (another version’s snapshot) and a pending death are booked with their markers – as abyss runs, for the ABGRUND board, never v1', () => {
  const k = abyss({ storage: store(player()), steps: ['tile', 'start', 'wait:2000', 'hide'] });
  const rec = JSON.parse(k.storage['voidrunners.run']);
  assert.equal(rec.summary.abyss, 1, 'the kept run is an abyss run');
  const pending = { summary: { ...rec.summary, runId: 'pending-abyss-1', outcome: 'dead' }, version: CONFIG.version, at: rec.at };
  const storage = { ...k.storage, 'voidrunners.run': JSON.stringify({ ...rec, version: '1.9.9' }), 'voidrunners.pendingDeath': JSON.stringify(pending), ...LB_ID };
  const f = abyss({ url: LB_URL, scores: HELD, net: {}, storage, steps: ['wait:1500'] });
  const look = f.looks[0];
  assert.equal(look.scene, 'menu', 'the lost run is not continued');
  assert.equal(look.profileAbyss.block.runs, 2, 'both booked as abyss runs (profile.abyss)');
  assert.equal(look.profileAbyss.heat, 3, 'the heat stays');
  assert.deepEqual(
    look.outbox2Full.map((x) => [x.runId, x.mode, x.depth, x.version]).sort(),
    [[rec.runId, 'abyss', 1, '1.9.9'], ['pending-abyss-1', 'abyss', 1, CONFIG.version]].sort(),
    'both wait for /v2 – with their build',
  );
  assert.deepEqual(v1Runs(f.storage), [], 'never v1');
  assert.equal(look.scorePosts, 0);
  assert.equal(f.storage['voidrunners.pendingDeath'], undefined, 'the pending death is consumed');
});

test('abyss (2.2 A): forged markers stay on the device – an abyss run with a relic, as a daily, with a week, at depth 0 or deeper than the server takes, in zone 3 or at heat 1; an honest one after them is sent', () => {
  const forges = ['relic', 'daily', 'week', 'depth0', 'deep', 'zone2', 'heat1'];
  const steps = ['tile'];
  for (const x of forges) steps.push('start', 'wait:300', 'forge:' + x, 'die', 'menu');
  steps.push('start', 'wait:300', 'die', 'wait:1000');
  const f = online({ storage: store(player(), API2), net: { api: 2, v2: true }, steps });
  const ends = f.looks.filter((l) => l.step === 'die').map((l) => l.end.summary);
  assert.equal(ends.length, forges.length + 1);
  assert.deepEqual(ends.slice(0, forges.length).map((x) => x.abyss !== null), forges.map(() => true), 'every forged run carries its abyss marker');
  assert.equal(ends[0].relic, 'glass');
  assert.equal(ends[1].daily, true);
  assert.deepEqual([ends[3].abyss, ends[4].abyss, ends[5].zoneIndex, ends[6].heat], [0, ABYSS_LIMITS.depthMax + 1, 2, 1]);
  const last = lastLook(f);
  assert.equal(f.net.v2, 1, 'the honest run alone went over /v2');
  assert.deepEqual([f.net.v2runs[0].mode, f.net.v2runs[0].depth, f.net.v2runs[0].relic], ['abyss', 1, null]);
  assert.deepEqual(last.outbox2Full, [], 'no forged run waits for /v2');
  assert.equal(last.scorePosts, 0, 'none went over v1');
  assert.deepEqual(v1Runs(f.storage), []);
});

test('abyss (2.2 A): a resumed abyss snapshot stays an abyss run – the pause names its depth, its end goes the ABGRUND way, NOCHMAL plays the abyss again', () => {
  const k = abyss({ storage: store(player()), steps: ['tile', 'start', 'wait:2000', 'hide'] });
  const rec = JSON.parse(k.storage['voidrunners.run']);
  const f = online({ storage: { ...k.storage, ...API2 }, spyWorld: true, net: { api: 2, v2: true }, steps: ['wait:300', 'resume', 'die', 'again'] });
  const [back, resumed, died, again] = f.looks;
  assert.equal(back.scene, 'run');
  assert.equal(back.run.runId, rec.runId, 'the kept run is on screen');
  assert.equal(back.abyss.depth, 1, 'still an abyss run');
  assert.deepEqual(back.ui.pause.abyss, { depth: 1, warden: false, best: 0, wageText: 'Lohn 0', pacts: [] }, 'its pause names the depth (2.3: and the wage so far)');
  assert.equal(resumed.chip.label, 'TIEFE 1');
  assert.equal(died.end.summary.abyss, 1);
  assert.deepEqual(f.net.v2runs.map((x) => [x.runId, x.mode]), [[rec.runId, 'abyss']], 'over /v2 as an abyss run');
  assert.equal(died.scorePosts, 0);
  assert.equal(again.abyss.depth, 1, 'NOCHMAL: the abyss again');
  assert.deepEqual(f.worlds, [{ relic: null, daily: false, abyss: true, heat: 0, locked: runLockedAbilities(player(), false) }], 'the new start asked for the abyss');
});

test('abyss (2.2 A, QA N1): a resumed test run stays one – debug 0’s test unlock, the app killed and started again (devAbyss is gone): the run, its NEUSTART and its end never reach a board, even at api 2', () => {
  const k = abyss({ url: DEV_URL + '?debug=1', storage: store(player({}, { tempest: false })), steps: ['key:Digit0', 'tile', 'start', 'wait:2000', 'hide'] });
  assert.equal(k.looks[2].abyss.dev, true, 'the test unlock’s run is a test run from its first second');
  const f = online({ storage: { ...k.storage, ...API2 }, spyWorld: true, net: { api: 2, v2: true }, steps: ['wait:300', 'resume', 'pause', 'restart', 'wait:1000', 'die', 'wait:1500'] });
  const [back, , , restarted, , died] = f.looks;
  assert.equal(back.scene, 'run', 'the kept run is on screen');
  assert.equal(back.abyss.dev, true, 'still a test run (runAbyss from its snapshot)');
  assert.ok(restarted.abyss, 'NEUSTART: the abyss again – not a zone run');
  assert.equal(restarted.abyss.dev, true, 'and a test run again');
  assert.deepEqual(f.worlds.map((w) => w.abyss), [{ dev: true }], 'restartRun asked for a test run (opts.abyss → { dev: true }), never a real one');
  assert.equal(died.end.summary.abyssDev, true);
  const last = lastLook(f);
  assert.equal(f.net.v2, 0, 'never sent');
  assert.deepEqual(last.outbox2Full, [], 'never queued');
  assert.equal(last.scorePosts, 0);
  assert.deepEqual(v1Runs(f.storage), []);
});

// --- the depth boss, the music, the ranking ------------------------------------------------------------------------

test('abyss (2.2 A): each depth is said, the depth boss gets the warning banner and its song (decoded ahead), the chip says WÄCHTER; after it the golden portal shows and block 2 plays its song', () => {
  const f = abyss({ storage: store(player()), spyAudio: true, steps: ['tile', 'start', 'wait:500', 'jump', 'jump', 'jump', 'jump', 'cheat:killAll', 'wait:300', 'jump', 'wait:500', 'cheat:killAll', 'wait:1500'] });
  const s = byStep(f);
  assert.equal(s['1:start'].music, CONFIG.abyss.fallbackMusic[0], '2.3 A: offline (no tracks.json) the stand-in of block 1');
  assert.ok(s['3:jump'].toasts.includes('Tiefe 2 – die Gegner werden stärker'), 'a new depth is said');
  assert.equal(s['6:jump'].chip.label, 'TIEFE 5');
  const gate = s['9:jump'];
  assert.equal(gate.abyss.gate, 1, 'the gate of block 1');
  assert.deepEqual([gate.chip.cls, gate.chip.label, gate.chip.value], ['vr-pchip is-open is-warn is-abyss is-warden', 'TIEFE 5', 'WÄCHTER']);
  assert.match(gate.banner, /OVERSEER/i, 'the banner names the depth boss');
  assert.match(gate.banner, /ACHTUNG – WÄCHTER DER TIEFE/, 'and warns of it');
  // lead fix: the warning is the kicker itself, not a second line under the zone kicker ("ACHTUNG" read twice)
  assert.equal((gate.banner.match(/ACHTUNG/g) || []).length, 1, 'one warning line: ' + gate.banner);
  assert.doesNotMatch(gate.banner, /ZONEN-BOSS/, 'never the zone kicker over a warden');
  assert.match(gate.banner, /Tiefe 5/, 'the depth under its name');
  // lead (browser check): its bar said ZONEN-BOSS under the banner and the chip that say WÄCHTER
  assert.equal(gate.bossKind, 'WÄCHTER', 'the boss bar names the warden too');
  assert.equal(gate.music, 'boss', '2.3 A: offline the warden song cannot play – the shared boss song');
  assert.deepEqual(gate.prepared, ['boss'], 'decoded ahead once');
  const after = s['12:wait:1500'];
  assert.equal(after.abyss.depth, 6, 'its kill starts the next depth');
  assert.deepEqual([after.chip.cls, after.chip.label], ['vr-pchip is-open is-final', 'PORTAL'], 'the golden portal shows as a portal');
  assert.equal(after.music, CONFIG.abyss.fallbackMusic[1], 'block 2 plays the next stand-in (offline)');
});

test('abyss (2.2 A, QA N2): a pause while the depth boss lives names the warden – pauseOptions().abyss.warden at the open gate', () => {
  const f = abyss({ storage: store(player()), steps: ['tile', 'start', 'wait:500', 'jump', 'jump', 'jump', 'jump', 'cheat:killAll', 'wait:300', 'jump', 'wait:300', 'pause'] });
  const paused = lastLook(f);
  assert.equal(paused.abyss.gate, 1, 'the gate of block 1 is open');
  // 2.3 C: five depths ended on the way (the last one as its gate opened) – 5 × 25
  assert.deepEqual(paused.ui.pause, { abyss: { depth: 5, warden: true, best: 0, wageText: abyssWageText(5 * WAGE.depth, 0), pacts: [] }, restart: true }, 'the pause: depth 5 and WÄCHTER, the wage so far');
  assert.equal(paused.ui.pause.abyss.wageText, 'Lohn 125');
});

test('abyss (2.2 A, lead): outside the abyss a boss banner keeps its own kicker – the warden’s warning line is the abyss’s alone', () => {
  const f = abyss({ storage: store(player()), steps: ['start', 'cheat:spawnBoss', 'wait:300'] });
  const [start, , shown] = f.looks;
  assert.equal(start.abyss, null, 'a zone run: START without the tile');
  assert.match(shown.banner || '', /ACHTUNG – MINI-BOSS/, 'the mini-boss kicker: ' + shown.banner);
  assert.equal((shown.banner.match(/ACHTUNG/g) || []).length, 1);
  assert.doesNotMatch(shown.banner, /WÄCHTER/);
  assert.equal(shown.bossKind, 'MINI-BOSS', 'its bar names the mini-boss');
});

test('abyss (2.2 A, lead): a zone boss outside the abyss keeps ZONEN-BOSS on its banner and its bar – WÄCHTER is the depth boss’s alone', () => {
  const f = abyss({ storage: store(player()), steps: ['start', 'cheat:spawnBoss:zone', 'wait:300'] });
  const [start, , shown] = f.looks;
  assert.equal(start.abyss, null, 'a zone run');
  assert.match(shown.banner || '', /ACHTUNG – ZONEN-BOSS/, 'the zone kicker: ' + shown.banner);
  assert.equal((shown.banner.match(/ACHTUNG/g) || []).length, 1);
  assert.doesNotMatch(shown.banner, /WÄCHTER/);
  assert.equal(shown.bossKind, 'ZONEN-BOSS', 'its bar: the zone boss');
});

test('abyss (2.2 A): the ABGRUND board – once the abyss is open and the server reports api 2: a fourth tab, its rows carry depth, time and frame', () => {
  const f = online({ storage: store(player(), API2), net: { api: 2 }, steps: ['ranking', 'board:abyss'] });
  const [opened, board] = f.looks;
  assert.equal(opened.ui.ranking.boards[opened.ui.ranking.boards.length - 1], 'abyss', 'the last tab');
  assert.ok(opened.ui.ranking.boards.includes('alltime'));
  assert.ok(board.net.top.includes('abyss'), 'its list asked for');
  assert.equal(board.ui.ranking.board, 'abyss');
  assert.deepEqual(board.ui.ranking.rows, [{ depth: 14, time: 1880, frame: 'silver' }], 'depth 14 in 31:20 – the silver frame');
  assert.deepEqual(board.ui.ranking.me, { depth: 9, time: 1145, frame: 'bronze' }, 'the own row from its best');
  const closed = online({ storage: store(player({}, { tempest: false }), API2), net: { api: 2 }, steps: ['ranking'] });
  assert.ok(!closed.looks[0].ui.ranking.boards.includes('abyss'), 'no tab while the abyss is closed');
  const older = online({ storage: store(player()), net: {}, steps: ['ranking'] });
  assert.ok(!older.looks[0].ui.ranking.boards.includes('abyss'), 'no tab before the server reports api 2');
});

test('abyss (2.2 A): debug 0 – in the menu the test unlock (never saved): the tile, its run a test run from the start; in the run one depth further; again in the menu it is off', () => {
  const f = abyss({
    url: DEV_URL + '?debug=1',
    storage: store(player({}, { tempest: false })),
    spyWorld: true,
    steps: ['key:Digit0', 'tile', 'start', 'wait:500', 'key:Digit0', 'die', 'menu', 'key:Digit0', 'wait:1500'],
  });
  const s = byStep(f);
  assert.equal(s['0:key:Digit0'].note, 'Abgrund offen (Test)');
  assert.equal(s['0:key:Digit0'].ui.menu.selected, false, 'the tile, not chosen yet');
  assert.equal(s['1:tile'].tile, true);
  assert.equal(s['1:tile'].ui.menu.selected, true);
  assert.deepEqual(f.worlds[0].abyss, { dev: true }, 'a test run from its first second');
  assert.equal(s['2:start'].abyss.dev, true);
  const jump = s['4:key:Digit0'];
  assert.equal(jump.note, 'Tiefe 2 (Test-Run)');
  assert.equal(jump.abyss.depth, 2);
  assert.equal(jump.chip.label, 'TIEFE 2');
  assert.ok(jump.toasts.includes('Tiefe 2 – die Gegner werden stärker'));
  assert.equal(s['5:die'].end.summary.abyssDev, true);
  assert.equal(s['7:key:Digit0'].note, 'Abgrund-Test aus');
  assert.equal(s['7:key:Digit0'].ui.menu, null, 'no tile again');
  const p = savedOf(f.storage);
  assert.equal(p.selected.abyss, false, 'the test choice never reached the save');
  assert.ok(!(p.zoneBest[3] && p.zoneBest[3].cleared), 'nothing unlocked');
  const open = abyss({ url: DEV_URL + '?debug=1', storage: store(player()), steps: ['key:Digit0'] });
  assert.equal(open.looks[0].note, 'Der Abgrund ist schon offen');
});

test('abyss (2.2 A): the depth boss’s song is decoded ahead – in the last 10 s of the depth that ends a block, before its gate opens; once', () => {
  const f = abyss({ storage: store(player()), spyAudio: true, steps: ['tile', 'start', 'wait:500', 'jump', 'jump', 'jump', 'clock:8', 'wait:500', 'jump', 'clock:30', 'wait:500', 'clock:8', 'wait:500', 'cheat:killAll', 'jump', 'wait:500'] });
  const s = byStep(f);
  assert.equal(s['7:wait:500'].abyss.depth, 4);
  assert.deepEqual(s['7:wait:500'].prepared, [], 'depth 4 ends no block: no depth boss after it');
  const early = s['10:wait:500'];
  assert.deepEqual([early.abyss.depth, early.abyss.gate], [5, 0]);
  assert.deepEqual(early.prepared, [], '30 s before: not yet');
  const ahead = s['12:wait:500'];
  assert.deepEqual([ahead.abyss.depth, ahead.abyss.gate], [5, 0], 'the gate is still closed');
  assert.deepEqual(ahead.prepared, ['boss'], 'decoded ahead: the boss song (offline the warden song cannot play)');
  const gate = s['15:wait:500'];
  assert.equal(gate.abyss.gate, 1, 'the gate opened (the debug jump)');
  assert.equal(gate.music, 'boss', 'its song plays');
  assert.deepEqual(gate.prepared, ['boss'], 'decoded once');
});

// --- main.js on its own: onlinePath (as tests/weekly-app.test.mjs reads it) and the music ------------------------------

/** A top-level function of src/main.js (from `function name(` to its closing brace), with `scope` as its names. */
function mainFn(name, scope) {
  const src = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  const at = src.indexOf(`\nfunction ${name}(`);
  assert.ok(at >= 0, `main.js has ${name}()`);
  const code = src.slice(at, src.indexOf('\n}\n', at) + 2);
  return new Function(...Object.keys(scope), `${code}\nreturn ${name};`)(...Object.values(scope));
}
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

test('abyss (2.2 A, main.js onlinePath): an abyss run goes over /v2 only as the server judges it – depth 1..depthMax, zone 4, heat 0, no daily, relic or week, never a test run; any abyss marker alone or forged keeps a run home, never v1', () => {
  const onlinePath = mainFn('onlinePath', { weekPlan, RELIC_LIMITS, ABYSS_LIMITS, isObj });
  const plain = { runId: 'r', seed: 'abc', characterId: 'vex', zoneIndex: 3, heat: 0, daily: false };
  assert.equal(onlinePath(plain), 'v1', 'a zone-4 run without a marker: as before');
  const honest = { ...plain, abyss: 7, abyssBosses: 1, abyssCap: false };
  assert.equal(onlinePath(honest), 'v2');
  assert.equal(onlinePath({ ...honest, abyss: 1, abyssBosses: 0 }), 'v2', 'depth 1');
  assert.equal(onlinePath({ ...honest, abyss: ABYSS_LIMITS.depthMax, abyssCap: true }), 'v2', 'the deepest the server takes');
  assert.equal(toRunV2(honest, {}).mode, 'abyss', 'and that run is built as an abyss run');
  // any marker alone: the abyss way (a run with abyss 1 alone is one), nothing else
  for (const k of ABYSS_MARKERS) {
    for (const v of [0, 1, 7, true, false, 'x', '', {}, []]) {
      const want = k === 'abyss' && Number.isInteger(v) && v >= 1 ? 'v2' : null;
      assert.equal(onlinePath({ ...plain, [k]: v }), want, `${k}: ${JSON.stringify(v)}`);
    }
  }
  const forged = [
    ['a relic', { relic: 'glass' }],
    ['an empty relic', { relic: '' }],
    ['the daily', { daily: true, seed: 'daily-2026-12-08' }],
    ['daily unknown', { daily: undefined }],
    ['daily as a word', { daily: 'false' }],
    ['a week', { weekly: '2026-12-07' }],
    ['mutators', { mutators: [] }],
    ['a mode', { mode: 'abyss' }],
    ['a week field', { week: '2026-12-07' }],
    ['a depth field of the run', { depth: 7 }],
    ['a test run', { abyssDev: true }],
    ['abyssDev written false', { abyssDev: false }],
    ['depth 0', { abyss: 0 }],
    ['depth -1', { abyss: -1 }],
    ['depth 1.5', { abyss: 1.5 }],
    ['depth as text', { abyss: '7' }],
    ['depth beyond the server', { abyss: ABYSS_LIMITS.depthMax + 1 }],
    ['depth infinite', { abyss: Infinity }],
    ['depth missing', { abyss: undefined }],
    ['zone 3', { zoneIndex: 2 }],
    ['zone 1', { zoneIndex: 0 }],
    ['zone as text', { zoneIndex: '3' }],
    ['heat 1', { heat: 1 }],
    ['heat missing', { heat: undefined }],
  ];
  for (const [how, change] of forged) assert.equal(onlinePath({ ...honest, ...change }), null, how);
  assert.equal(onlinePath({ ...honest, relic: 'glass', daily: true }), null, 'a relic daily with a depth');
  // a relic or a week never hides an abyss marker: the abyss decides first
  for (const id of Object.keys(RELIC_LIMITS)) assert.equal(onlinePath({ ...plain, relic: id, abyssCap: true }), null, `${id} with an abyss marker`);
});

test('abyss (2.3 A, main.js music): its own songs by depth – 1–10 abyss1, 11–20 abyss2, from 21 abyss3 – and every warden the warden song; while a file cannot play the 2.2 songs stand in (one zone song per block in turn, the shared boss song)', () => {
  const A = CONFIG.abyss;
  assert.deepEqual([A.music, A.musicDepths, A.wardenMusic], [['abyss1', 'abyss2', 'abyss3'], 10, 'warden']);
  // the stand-in: 2.2's rule, one zone song per block of depths in turn
  const fallbackOf = mainFn('abyssFallbackSong', { CONFIG, isObj, zoneSongOf: () => 'none' });
  for (let d = 1; d <= A.block * A.fallbackMusic.length * 2; d++) assert.equal(fallbackOf(d), A.fallbackMusic[Math.floor((d - 1) / A.block) % A.fallbackMusic.length], `stand-in at depth ${d}`);
  // the configured song (downloads)
  const nameOf = mainFn('abyssSongName', { CONFIG, isObj, abyssFallbackSong: fallbackOf });
  const want = (d) => (d <= 10 ? 'abyss1' : d <= 20 ? 'abyss2' : 'abyss3');
  for (const d of [1, 5, 6, 10, 11, 15, 20, 21, 25, 40, 99, 200]) assert.equal(nameOf(d), want(d), `depth ${d}`);
  for (const bad of [0, -3, NaN, undefined, 1.5]) assert.equal(nameOf(bad), 'abyss1', `depth ${bad}: the first song`);
  for (let d = 2; d <= 60; d++) if (nameOf(d) !== nameOf(d - 1)) assert.equal((d - 1) % A.block, 0, `the change at depth ${d} opens a block (after a warden)`);
  const saved = A.music;
  try {
    A.music = [];
    for (const d of [1, 7, 23]) assert.equal(nameOf(d), fallbackOf(d), `no list: 2.2's song at depth ${d}`);
  } finally {
    A.music = saved;
  }
  // what plays: its own song while audio can play it, else the stand-in of the block
  const can = new Set();
  const songOf = mainFn('abyssSongOf', { abyssSongName: nameOf, abyssFallbackSong: fallbackOf, songAvailable: (t) => can.has(t) });
  assert.deepEqual([songOf(3), songOf(12), songOf(33)], ['zone1', 'zone3', 'zone3'], 'no file (tracks.json loading, offline, failed): the stand-ins');
  can.add('abyss1').add('abyss2').add('abyss3');
  assert.deepEqual([songOf(3), songOf(10), songOf(11), songOf(12), songOf(21), songOf(33)], ['abyss1', 'abyss1', 'abyss2', 'abyss2', 'abyss3', 'abyss3']);
  // the warden: its own song at every gate; zoneBossSong plays the shared boss song while it cannot play
  const bossSong = mainFn('abyssBossSongName', { CONFIG, isObj });
  for (let g = 0; g <= A.bosses.length * 2; g++) assert.equal(bossSong(g), 'warden', `gate ${g}`);
  const zoneBossSong = mainFn('zoneBossSong', { zoneBossSongName: () => 'warden', songAvailable: (t) => can.has(t) });
  assert.equal(zoneBossSong({}), 'boss', 'no warden file: the boss song');
  can.add('warden');
  assert.equal(zoneBossSong({}), 'warden');
  // without wardenMusic: 2.2's rule – each depth boss the boss song of the zone whose boss it is, TEMPEST its own
  const warden = A.wardenMusic;
  try {
    delete A.wardenMusic;
    for (let g = 1; g <= A.bosses.length * 2; g++) {
      const type = A.bosses[(g - 1) % A.bosses.length];
      const zone = CONFIG.zones.find((z) => z.boss === type);
      assert.ok(zone, `${type} is a zone boss`);
      assert.equal(bossSong(g), zone.bossMusic || 'boss', `gate ${g}: ${type}`);
    }
    assert.equal(bossSong(A.bosses.indexOf(CONFIG.zones[3].boss) + 1), CONFIG.zones[3].bossMusic, 'TEMPEST: its own song');
    assert.equal(bossSong(0), 'boss', 'no gate: the boss song');
  } finally {
    A.wardenMusic = warden;
  }
});

// --- the normalizers (A2-SCHNITTSTELLE.md) --------------------------------------------------------------------------

test('abyss (2.2 A): the normalizers of the abyss models drop garbage and keep their shapes', () => {
  assert.equal(M.normAbyssMenu(null), null, 'closed: no tile');
  assert.equal(M.normMenuExtras({}).abyss, null);
  const menu = M.normAbyssMenu({ selected: 'yes', best: -3, time: Infinity, frame: 'diamond', next: 4.5, palette: { accent: 'url(x)' } });
  assert.deepEqual(menu, { selected: false, best: 0, time: 0, timeText: '', frame: '', title: '', isNew: false, next: null, name: 'DER ABGRUND', desc: '', bestText: '', nextText: '', pal: { accent: '#b06bff', accent2: '#c6ff4d' } });
  assert.equal(M.normMenuExtras({ abyss: { selected: true, best: 12, frame: 'silver' } }).abyss.frame, 'silver');
  assert.equal(M.normAbyssMenu({ best: 5000 }).best, 999, 'capped like the profile');
  for (const bad of [null, {}, { depth: 0 }, { depth: 1.5 }, { depth: '3' }, { depth: -2 }]) assert.equal(M.normAbyssResult(bad), null, JSON.stringify(bad));
  const card = M.normAbyssResult({ depth: 7, best: 3, next: 5, isBest: false, isBestText: 'Neue beste Tiefe!', capHit: false, capText: 'x', cap: 600, frame: 'bronze' });
  assert.equal(card.best, 7, 'never below the run’s own depth');
  assert.deepEqual([card.next, card.nextText], [null, ''], 'a next title above the best only');
  assert.deepEqual([card.isBestText, card.frame], ['', 'bronze']);
  // 2.3 C: the cap is gone from the card (a stale model’s cap fields are dropped) – the wage line and the pacts’ marks instead
  for (const k of ['capHit', 'capText', 'cap']) assert.ok(!(k in card), `no ${k} on the card`);
  assert.deepEqual([card.wage, card.wageText, card.pacts], [0, '', []], 'no wage, no pact: empty, never missing');
  const marks = json(pactMarks(['glass', 'rush']));
  assert.equal(marks.length, 2, 'meta/abyss.js pactMarks knows the pacts');
  const paid = M.normAbyssResult({ depth: 11, wage: 450, wageText: abyssWageText(450, 2), pacts: [...marks, marks[0], null, { id: 'no id!' }, 7] });
  assert.equal(paid.wage, 450);
  assert.equal(paid.wageText.replace(/\u00a0/g, ' '), 'Lohn 450 · 2 Pakte +40 %', 'the wage line (no-break spaces on screen)');
  assert.deepEqual(paid.pacts, marks, 'the marks as main.js hands them: each pact once, junk dropped');
  for (const bad of [-5, NaN, Infinity, null, undefined, {}, 'viel']) assert.equal(M.normAbyssResult({ depth: 3, wage: bad }).wage, 0, `wage ${String(bad)}: a whole number ≥ 0 or nothing`);
  assert.equal(M.normAbyssResult({ depth: 3, wage: 449.9 }).wage, 449, 'never rounded up');
  assert.equal(M.normAbyssPause({ depth: 0 }), null);
  assert.deepEqual(M.normAbyssPause({ depth: 4, warden: 1, best: 9 }), { depth: 4, warden: false, best: 9, wageText: '', pacts: [] });
  assert.deepEqual(M.normAbyssPause({ depth: 4, warden: true, best: 9, wageText: 'Lohn 100', pacts: marks }), { depth: 4, warden: true, best: 9, wageText: 'Lohn 100', pacts: marks }, 'the pause: the wage so far and the pacts');
  // 2.3 D: the pact dialog’s model – a card per valid pact (1–3, each once), no dialog without one
  for (const bad of [null, {}, { cards: [] }, { cards: [null, { id: '' }, 7] }, { cards: 'glass' }]) assert.equal(M.normPact(bad), null, JSON.stringify(bad));
  const P = CONFIG.abyss.pacts;
  const cardOf = (id) => ({ id, name: P[id].name, bad: P[id].bad, good: P[id].good, wage: '+20 % Lohn', icon: P[id].icon, color: P[id].color });
  const pact = M.normPact({ kicker: 'PAKT DES ABGRUNDS', title: 'Ein Pakt für die Tiefe?', note: 'x', cards: [cardOf('glass'), cardOf('glass'), null, cardOf('rush')], noneText: 'Kein Pakt', wageText: 'Lohn 225', taken: [marks[1], 'junk'] });
  assert.deepEqual(pact.cards.map((c) => c.id), ['glass', 'rush'], 'each offered pact once, junk dropped');
  assert.deepEqual([pact.cards[0].name, pact.cards[0].icon, pact.cards[0].color], [P.glass.name, P.glass.icon, P.glass.color], 'the pact’s own name, icon and colour reach the screen');
  assert.equal(pact.cards[0].wage.replace(/\u00a0/g, ' '), '+20 % Lohn');
  assert.deepEqual([pact.kicker, pact.noneText, pact.wageText, pact.taken], ['PAKT DES ABGRUNDS', 'Kein Pakt', 'Lohn 225', [marks[1]]]);
  assert.equal(M.normPact({ cards: [cardOf('glass'), cardOf('rush'), cardOf('silence'), cardOf('gravity')] }).cards.length, 3, 'three cards at most');
  assert.equal(M.normAbyssRow(null), null);
  assert.equal(M.normAbyssRow({ depth: 0, time: 5 }), null);
  assert.deepEqual(M.normAbyssRow({ depth: 14, time: 1880, frame: 'silver' }), { depth: 14, time: 1880, timeText: '31:20', frame: 'silver' });
});
