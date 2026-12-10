// 2.3 B / C / D DER ABGRUND – the wiring in the app (main.js on the fake browser: tests/app-child.mjs, the scenario
// 'abyss'; one child process per app start).
// - D, the pacts: a warden's death makes the run wait (state 'pact'); main.js waits PACT_DELAY, opens the dialog once and
//   plays the cue abyssPact once; the sim does not step while it is open; a tapped card is sim.choosePact(world, id),
//   „Kein Pakt" none; an id the offer does not hold falls back to none (the run never hangs); the bot picks; the dialog
//   goes with the run (a menu, a new run, a run given up) and comes back with a resumed snapshot;
// - __vr.abyssPact() (dev hosts): the offer now, a test run from then on – only while the run is in play;
// - B, the depth toast: a depth where a load starts names it (CONFIG.abyss.loadToasts), any other the plain line;
// - C, the wage: the HUD's credit chip counts it; the pause and the results name it with the pacts; the summary carries
//   abyssWage and abyssPacts beside the five markers – and the server never gets the pacts (the /v2 run is unchanged);
// - the 2.3 clock (120 s a depth, 100 s from depth 11) wherever main.js needs a depth's time: sim.depthStart.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { CONFIG } from '../src/config.js';
import { t } from '../src/core/i18n.js';
import { dayKey } from '../src/core/time.js';
import * as G from '../src/game/index.js';
import { ABYSS_MARKERS, hasAbyssMarker, pactMarks } from '../src/meta/abyss.js';
import { defaultProfile } from '../src/meta/profile.js';
import { ABYSS_LIMITS, RELIC_LIMITS, toRunV2, weekPlan } from '../src/meta/ranking.js';
import { abyssWageText } from '../src/meta/views.js';
import * as M from '../src/ui/models.js';

const CHILD = fileURLToPath(new URL('./app-child.mjs', import.meta.url));
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const DAY = 86400000;
const WALL = Date.parse('2026-12-08T12:00:00Z');
const DEV_URL = 'http://localhost:5173/';
const LB_URL = 'http://localhost:5173/?lb=http://127.0.0.1:9';
const LB_ID = { 'voidrunners.lbId': JSON.stringify({ key: 'k'.repeat(43), playerId: 'player-1', name: 'TESTER' }) }; // an account
const API2 = { 'voidrunners.lbApi': '2' }; // the server said it knows /v2
const HELD = { status: 200, body: { boards: {} }, hold: true }; // POST /v1/scores: counted, never answered
const A = CONFIG.abyss;
const P = A.pacts;
const WAGE = A.wage;
const json = (v) => JSON.parse(JSON.stringify(v));

/** A returning player who beat every zone (the abyss is open), on heat 3. */
function player() {
  const p = defaultProfile(WALL - DAY);
  p.stats.runs = 5;
  p.stats.deaths = 5;
  p.name = 'TESTER';
  for (const k of Object.keys(p.hints)) p.hints[k] = true;
  p.login = { lastDay: dayKey(WALL), claims: 3 };
  p.ads.offerShown.starter = true;
  for (let i = 0; i < 4; i++) p.zoneBest[i] = { ...(p.zoneBest[i] || {}), cleared: true, bestTime: 600 };
  p.zonesUnlocked = 4;
  for (let i = 1; i <= 4; i++) p.achievements['boss' + i] = WALL - 3600000;
  p.heat = 3;
  p.bestHeat = 3;
  return p;
}
const store = (p, more = {}) => ({ 'voidrunners.save': JSON.stringify(p), ...more });

/** One app start of the scenario 'abyss' → its facts (no failure, no error in a frame, a timer or a handler). */
function abyss(job) {
  const r = spawnSync(process.execPath, [CHILD], { cwd: ROOT, input: JSON.stringify({ scenario: 'abyss', wall: WALL, url: DEV_URL, spyMenu: true, spyAudio: true, autoCards: true, ...job }), encoding: 'utf8', maxBuffer: 64 << 20 });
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
const count = (list, x) => list.filter((y) => y === x).length;
/** The steps to the first warden's death with the debug jump (a test run): the look after the last one holds the offer. */
const TO_WARDEN = ['tile', 'start', 'wait:500', 'jump', 'jump', 'jump', 'jump', 'cheat:killAll', 'wait:300', 'jump', 'wait:500', 'cheat:killAll'];
/** The cards main.js must hand the dialog for an offer (CONFIG.abyss.pacts: its texts and looks; the wage step from CONFIG). */
const modelCards = (offer) => offer.map((id) => ({ id, name: P[id].name, bad: P[id].bad, good: P[id].good, wage: `+${Math.round(WAGE.pact * 100)} % Lohn`, icon: P[id].icon, color: P[id].color }));
/** … and what the screen shows of that model (ui/models.normPact: the texts with their no-break spaces; an empty side has no line). */
const shownCards = (model) => M.normPact(model).cards.map((c) => ({ name: c.name, bad: c.bad, good: c.good || null, wage: c.wage || null }));

function mainSrc() {
  return readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
}
/** A top-level function of main.js on its own, its outer names handed in (scope). */
function mainFn(name, scope) {
  const src = mainSrc();
  const at = src.indexOf(`\nfunction ${name}(`);
  assert.ok(at >= 0, `main.js has ${name}()`);
  const code = src.slice(at, src.indexOf('\n}\n', at) + 2);
  return new Function(...Object.keys(scope), `${code}\nreturn ${name};`)(...Object.values(scope));
}
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

// --- D: the pact after a warden --------------------------------------------------------------------------------------

test('abyss 2.3 D (app): a warden’s death makes the run wait – state pact; PACT_DELAY later the dialog opens once with the cue abyssPact once; the sim does not step while it is open; a tapped card is the pact (sim.choosePact); the pause, the results and the summary carry it', () => {
  assert.deepEqual([WAGE.depth, WAGE.warden, WAGE.pact], [25, 100, 0.2], 'the wage of 2.3 C');
  const f = abyss({ storage: store(player()), steps: [...TO_WARDEN, 'wait:200', 'wait:900', 'wait:1000', 'pick:0', 'wait:500', 'pause', 'resume', 'die'] });
  const s = byStep(f);
  // the depths on the way: the plain line; the wage on the HUD's credit chip (C)
  assert.ok(s['3:jump'].toasts.includes('Tiefe 2 – die Gegner werden stärker'), 'a depth without a new load: the plain line');
  assert.equal(s['3:jump'].abyss.wage, WAGE.depth, 'a depth’s end pays the wage');
  assert.equal(s['3:jump'].hudCredits, String(WAGE.depth), 'and the HUD’s credit chip counts it');
  // the warden falls: the offer is dealt, the wage banked – the sim waits from its next step on
  const killed = s['11:cheat:killAll'];
  const offer = killed.abyss.offer;
  assert.equal(killed.abyss.depth, 6, 'its kill starts depth 6');
  assert.equal(offer.length, P.offer, 'the offer after a warden');
  assert.equal(new Set(offer).size, offer.length);
  for (const id of offer) assert.ok(P.order.includes(id), `${id} is a pact`);
  const wage = WAGE.depth * 5 + WAGE.warden;
  assert.equal(wage, 225);
  assert.equal(killed.abyss.wage, wage, 'five depths and a warden');
  const soon = s['12:wait:200'];
  assert.equal(soon.abyss.state, 'pact', 'the run waits');
  assert.equal(soon.phase, 'pactWait', 'main.js waits PACT_DELAY first (the kill is still on screen)');
  assert.equal(soon.pact, null, 'no dialog yet');
  assert.equal(soon.ui.pactShown, 0);
  assert.equal(count(soon.cues, 'abyssPact'), 0, 'and no cue yet');
  assert.equal(soon.hudCredits, String(wage), 'the HUD’s credit chip counts the warden’s wage');
  assert.ok(soon.toasts.includes(`Tiefe 6 · ${A.loadToasts[6]}`), 'depth 6 starts a load: the toast names it – ' + soon.toasts.join(' | '));
  // the dialog
  const open = s['13:wait:900'];
  assert.equal(open.phase, 'pact');
  assert.ok(open.pact, 'the dialog is on screen');
  assert.equal(open.pact.kicker, 'PAKT DES ABGRUNDS');
  assert.deepEqual(open.ui.pact.cards, modelCards(offer), 'the model main.js handed the screen: a card per offered pact in the offer’s order – its name, its bad and its good side, the wage it adds');
  assert.equal(open.ui.pact.cards[0].wage, '+20 % Lohn');
  assert.deepEqual(open.pact.cards, shownCards(open.ui.pact), 'and the screen shows them');
  assert.equal(open.pact.cards.length, P.offer);
  assert.match(open.pact.none, /^Kein Pakt/, '„Kein Pakt" is always there');
  assert.equal(open.pact.now, M.normPact(open.ui.pact).wageText, 'the wage so far');
  assert.equal(open.ui.pact.wageText, 'Lohn 225');
  assert.equal(open.pact.marks, 0, 'no pact taken yet');
  assert.equal(open.ui.pactShown, 1, 'ui.showPact once');
  assert.deepEqual([open.ui.pact.wageText, open.ui.pact.taken], [abyssWageText(wage, 0), []]);
  assert.equal(count(open.cues, 'abyssPact'), 1, 'the cue once');
  assert.equal(open.pauseOpen, false);
  // the sim waits
  const still = s['14:wait:1000'];
  assert.deepEqual([still.abyss.tick, still.abyss.time, still.abyss.clock], [soon.abyss.tick, soon.abyss.time, soon.abyss.clock], 'no step while the dialog is open');
  assert.equal(still.abyss.state, 'pact');
  assert.equal(still.ui.pactShown, 1, 'shown once, not again each frame');
  assert.equal(count(still.cues, 'abyssPact'), 1);
  // a tapped card
  const picked = s['15:pick:0'];
  assert.deepEqual(picked.abyss.pacts, [offer[0]], 'sim.choosePact(world, id): the first card’s pact is taken');
  assert.equal(picked.abyss.offer, null);
  assert.deepEqual([picked.abyss.state, picked.phase], ['playing', 'play'], 'the run goes on');
  assert.equal(picked.pact, null, 'the dialog is gone');
  assert.equal(picked.ui.pactHidden, 1);
  assert.ok(picked.abyss.tick > still.abyss.tick, 'the sim steps again');
  assert.ok(s['16:wait:500'].abyss.tick > picked.abyss.tick);
  assert.equal(count(s['16:wait:500'].cues, 'abyssPact'), 1, 'no second cue');
  // the pause and the end of the run
  const paused = s['17:pause'];
  assert.deepEqual(paused.ui.pause.abyss, { depth: 6, warden: false, best: 0, wageText: abyssWageText(wage, 1), pacts: json(pactMarks([offer[0]])) }, 'the pause: the wage so far and the pact');
  assert.equal(paused.ui.pause.abyss.wageText, 'Lohn 225 · 1 Pakt +20 %');
  const died = s['19:die'];
  const sum = died.end.summary;
  assert.deepEqual(sum.abyssPacts, [offer[0]], 'summary.abyssPacts');
  assert.equal(sum.abyssWage, wage, 'summary.abyssWage');
  assert.deepEqual([sum.abyss, sum.abyssBosses, sum.abyssCap, sum.abyssDev], [6, 1, false, true], 'the markers (a test run: the debug jump)');
  assert.equal(died.pact, null);
  assert.equal(died.ui.results.abyssRun, true);
  assert.deepEqual([died.ui.results.abyss.wage, died.ui.results.abyss.wageText, died.ui.results.abyss.pacts], [wage, abyssWageText(wage, 1), json(pactMarks([offer[0]]))], 'the results card: the wage line and the pact’s mark');
});

test('abyss 2.3 D (app): __vr.abyssPact() forces an offer and makes the run a test run; „Kein Pakt" takes none, and so does any id the offer does not hold – the run never hangs; away and back keeps the dialog; a run given up closes it', () => {
  const f = abyss({
    storage: store(player()),
    steps: ['tile', 'start', 'wait:500', 'pact', 'pact', 'wait:1000', 'pactcall:bogus', 'wait:300', 'pact', 'wait:1000', 'pactcall:@other', 'pact', 'wait:1000', 'pactcall:undefined', 'pact', 'wait:1000', 'pick:none', 'pact', 'wait:1000', 'away', 'abandon', 'wait:4000'],
  });
  const s = byStep(f);
  assert.equal(s['2:wait:500'].abyss.dev, false, 'a real run so far');
  const first = s['3:pact'];
  assert.equal(first.offer.length, P.offer, '__vr.abyssPact() → the offer');
  for (const id of first.offer) assert.ok(P.order.includes(id));
  assert.deepEqual(first.abyss.offer, first.offer);
  assert.equal(first.abyss.state, 'pact', 'the run waits at once');
  assert.equal(first.abyss.dev, true, 'a test run from then on (never online)');
  assert.equal(s['4:pact'].offer, null, 'an offer is open: a second call is refused');
  assert.deepEqual(s['4:pact'].abyss.offer, first.offer, 'and the open offer stays');
  const open = s['5:wait:1000'];
  assert.deepEqual(open.ui.pact.cards, modelCards(first.offer));
  assert.deepEqual(open.pact.cards, shownCards(open.ui.pact));
  assert.equal(count(open.cues, 'abyssPact'), 1);
  // an id the offer does not hold: none – and the run goes on
  const bogus = s['6:pactcall:bogus'];
  assert.deepEqual([bogus.abyss.state, bogus.phase, bogus.abyss.pacts, bogus.abyss.offer, bogus.pact], ['playing', 'play', [], null, null], 'a refused id falls back to no pact');
  assert.ok(s['7:wait:300'].abyss.tick > bogus.abyss.tick, 'the run never hangs');
  const other = s['10:pactcall:@other'];
  assert.ok(P.order.includes(other.called) && !s['8:pact'].offer.includes(other.called), 'a real pact that was not offered: ' + other.called);
  assert.deepEqual([other.abyss.state, other.abyss.pacts, other.pact], ['playing', [], null], 'refused too – only the offered pacts can be taken');
  const nothing = s['13:pactcall:undefined'];
  assert.deepEqual([nothing.abyss.state, nothing.abyss.pacts, nothing.pact], ['playing', [], null], 'no id: no pact');
  // „Kein Pakt"
  const none = s['16:pick:none'];
  assert.deepEqual([none.abyss.state, none.phase, none.abyss.pacts, none.abyss.offer, none.pact], ['playing', 'play', [], null, null], '„Kein Pakt": sim.choosePact(world, null)');
  assert.equal(none.ui.pactShown, 4);
  assert.equal(none.ui.pactHidden, 4, 'each dialog was closed');
  // away and back: the dialog stays, the run still waits, no pause lies over it
  const shown = s['18:wait:1000'];
  const back = s['19:away'];
  assert.deepEqual(back.pact, shown.pact, 'the same dialog after the app was away');
  assert.deepEqual([back.abyss.state, back.abyss.tick, back.pauseOpen], ['pact', shown.abyss.tick, false]);
  // RUN AUFGEBEN's call (the pause cannot open over the dialog; the sim takes it in state pact): the dialog goes at once
  const gone = s['20:abandon'];
  assert.equal(gone.abandoned, true, 'sim.abandonRun takes a run that waits for its pact');
  assert.equal(gone.pact, null, 'the death closes the dialog');
  assert.equal(gone.ui.pactHidden, 5);
  const end = s['21:wait:4000'];
  assert.equal(end.scene, 'results', 'and the run ends as a death');
  assert.equal(end.pact, null);
  assert.deepEqual([end.result.abandoned, end.end.summary.abyssPacts, end.end.summary.abyssDev], [true, [], true]);
});

test('abyss 2.3 D review (app): the pact dialog goes with its run – a change to the menu and a new run close it (leaveRunScreens)', () => {
  const f = abyss({ storage: store(player()), steps: ['abyssrun', 'wait:500', 'pact', 'wait:1000', 'vr:openMenu', 'wait:500', 'abyssrun', 'wait:500', 'pact', 'wait:1000', 'abyssrun', 'wait:800'] });
  const s = byStep(f);
  assert.ok(s['3:wait:1000'].pact, 'the dialog is open');
  const menu = s['4:vr:openMenu'];
  assert.equal(menu.scene, 'menu');
  assert.equal(menu.pact, null, 'the menu never shows a pact dialog');
  assert.equal(s['5:wait:500'].pact, null);
  const next = s['7:wait:500'];
  assert.deepEqual([next.scene, next.abyss.state, next.pact], ['run', 'playing', null], 'nor the next run');
  assert.ok(s['9:wait:1000'].pact, 'its own offer opens its own dialog');
  const again = s['11:wait:800'];
  assert.deepEqual([again.abyss.state, again.abyss.offer, again.pact, again.phase], ['playing', null, null, 'play'], 'a new run over an open dialog: the dialog is gone');
  assert.ok(again.abyss.tick > 0, 'and the new run plays');
});

test('abyss 2.3 D review (app): __vr.abyssPact() only while the run is in play – in the pause it is refused (no dialog over the pause, the run is no test run for it)', () => {
  const f = abyss({ storage: store(player()), steps: ['tile', 'start', 'wait:500', 'pause', 'pact', 'wait:1000', 'resume', 'wait:300', 'pact', 'wait:1000', 'pick:none'] });
  const s = byStep(f);
  assert.equal(s['3:pause'].pauseOpen, true);
  const refused = s['4:pact'];
  assert.equal(refused.offer, null, 'refused in the pause');
  assert.deepEqual([refused.abyss.state, refused.abyss.offer, refused.abyss.dev], ['playing', null, false], 'nothing dealt, the run stays a real one');
  const later = s['5:wait:1000'];
  assert.deepEqual([later.pact, later.pauseOpen, later.ui.pactShown], [null, true, 0], 'no dialog over the pause');
  assert.equal(count(later.cues, 'abyssPact'), 0);
  assert.ok(s['7:wait:300'].abyss.tick > later.abyss.tick, 'WEITER: the run plays on');
  // back in play it works as ever
  assert.equal(s['8:pact'].offer.length, P.offer);
  assert.ok(s['9:wait:1000'].pact);
  assert.equal(s['10:pick:none'].abyss.state, 'playing');
});

test('abyss 2.3 D (app): a run kept while its pact dialog was open comes back with it – the same offer, the dialog again (once, with its cue), no pause over it; the pick is taken', () => {
  const k = abyss({ storage: store(player()), steps: ['tile', 'start', 'wait:500', 'pact', 'wait:1000', 'hide'] });
  const kept = lastLook(k);
  assert.ok(kept.pact, 'left with the dialog open');
  const rec = JSON.parse(k.storage['voidrunners.run']);
  const f = abyss({ storage: k.storage, steps: ['wait:300', 'wait:900', 'wait:500', 'pick:0', 'wait:300'] });
  const [back, open, still, picked, after] = f.looks;
  assert.equal(back.scene, 'run');
  assert.equal(back.run.runId, rec.runId, 'the kept run is on screen');
  assert.equal(back.abyss.state, 'pact', 'it still waits for its pact');
  assert.deepEqual(back.abyss.offer, kept.abyss.offer, 'the same offer');
  assert.ok(back.toasts.includes('Run wiederhergestellt'), 'said once: ' + back.toasts.join(' | '));
  assert.deepEqual(open.pact, kept.pact, 'the dialog again, as it was');
  assert.equal(open.ui.pactShown, 1, 'shown once');
  assert.equal(count(open.cues, 'abyssPact'), 1);
  assert.equal(open.pauseOpen, false, 'no pause over it (the run waits anyway)');
  assert.deepEqual([still.abyss.tick, still.ui.pactShown], [back.abyss.tick, 1], 'the sim waits');
  assert.deepEqual([picked.abyss.pacts, picked.abyss.state, picked.pact], [[kept.abyss.offer[0]], 'playing', null]);
  assert.ok(after.abyss.tick > picked.abyss.tick);
});

test('abyss 2.3 D (app): the bot never hangs on a pact – it picks by its policy after BOT_PACT_DELAY (sim.botPact: none by default, the first pact with bot.pacts first)', () => {
  // with ?bot=1 the app never starts an abyss run (startRun: never for the bot) – the debug overlay's B turns the bot on
  // in a running one
  const f = abyss({ url: DEV_URL + '?debug=1', storage: store(player()), steps: ['abyssrun', 'wait:500', 'key:KeyB', 'pact', 'wait:2500', 'botpacts:first', 'pact', 'wait:2500', 'wait:2500'] });
  const s = byStep(f);
  assert.equal(s['2:key:KeyB'].note, 'Bot an');
  const first = s['3:pact'];
  assert.equal(first.offer.length, P.offer);
  // (the bot plays: a level-up may follow the pact at once – the run is past its pact either way)
  const none = s['4:wait:2500'];
  assert.notEqual(none.abyss.state, 'pact', 'the bot decided');
  assert.deepEqual([none.abyss.pacts, none.abyss.offer, none.pact], [[], null, null], 'the default policy takes no pact');
  assert.deepEqual([none.ui.pactShown, none.ui.pactHidden], [1, 1], 'the dialog was shown and closed again');
  assert.ok(none.abyss.tick > first.abyss.tick, 'the bot plays on');
  const second = s['6:pact'];
  assert.equal(second.offer.length, P.offer);
  const took = s['7:wait:2500'];
  assert.notEqual(took.abyss.state, 'pact');
  assert.deepEqual([took.abyss.pacts, took.abyss.offer, took.pact], [[second.offer[0]], null, null], 'bot.pacts first: the first card, through sim.choosePact');
  assert.ok(took.abyss.tick > second.abyss.tick);
  assert.ok(s['8:wait:2500'].abyss.tick > took.abyss.tick, 'and on');
  // the delays are main.js's own: the dialog first, then the bot's pick
  const src = mainSrc();
  assert.match(src, /phase === 'pactWait' && phaseT >= PACT_DELAY\) showPactScreen\(\);/);
  assert.match(src, /phase === 'pact' && botEnabled && phaseT >= BOT_PACT_DELAY\) botPactPick\(\);/);
});

test('abyss 2.3 D (main.js): __vr.abyssPact exists on dev hosts only – inside the DEV_HOST block that builds window.__vr', () => {
  const src = mainSrc();
  const open = src.indexOf('\nif (DEV_HOST) {\n  window.__vr = {');
  assert.ok(open > 0, 'window.__vr is built for dev hosts only');
  const close = src.indexOf('\n}\n', open);
  const at = src.indexOf('\n    abyssPact() {');
  assert.ok(at > open && at < close, '__vr.abyssPact lives in that block');
  assert.equal(src.indexOf('\n    abyssPact() {', at + 1), -1, 'once');
  assert.ok(src.slice(at, close).includes("cheatsModule.abyssPact(world)"), 'it calls the cheat (cheats.abyssPact marks the test run)');
});

// --- B: the depth toast ------------------------------------------------------------------------------------------------

test('abyss 2.3 B (main.js onAbyssDepth): a depth where a load starts names it – „Tiefe 11 · Ion-Sturm und Elite-Rudel" from CONFIG.abyss.loadToasts – every other depth the plain line; each load’s first depth has its toast', () => {
  const seen = [];
  const onAbyssDepth = mainFn('onAbyssDepth', { CONFIG, isObj, t, ui: { toast: (text, kind, o) => seen.push([text, kind, o && o.icon]) }, world: null, prefetchAbyssBlock: () => {}, abyssLight: () => 0, audioCall: () => {}, ABYSS_SUCK_DELAY: 0 });
  const toasts = A.loadToasts;
  for (let d = 2; d <= 40; d++) {
    seen.length = 0;
    onAbyssDepth(d);
    const want = Object.prototype.hasOwnProperty.call(toasts, d) ? `Tiefe ${d} · ${toasts[d]}` : `Tiefe ${d} – die Gegner werden stärker`;
    assert.deepEqual(seen, [[want, 'warn', 'down']], `depth ${d}`);
  }
  for (const d of [1, 0, -2, NaN, undefined]) {
    seen.length = 0;
    onAbyssDepth(d);
    assert.deepEqual(seen, [], `no toast at depth ${d}`);
  }
  // where a load starts (CONFIG.abyss.loads[*].from, the storm's stormFrom) the toast names it – and nowhere else
  const starts = new Set([A.stormFrom, ...Object.values(A.loads).map((l) => l.from)]);
  assert.deepEqual(Object.keys(toasts).map(Number).sort((a, b) => a - b), [...starts].sort((a, b) => a - b), 'a toast line for each depth a load starts at');
  for (const text of Object.values(toasts)) assert.ok(typeof text === 'string' && text.length > 0);
  seen.length = 0;
  onAbyssDepth(11);
  assert.equal(seen[0][0], 'Tiefe 11 · Ion-Sturm und Elite-Rudel');
  // a line that is no text falls back to the plain one (never „Tiefe 6 · undefined")
  const saved = toasts[6];
  try {
    toasts[6] = 7;
    seen.length = 0;
    onAbyssDepth(6);
    assert.equal(seen[0][0], 'Tiefe 6 – die Gegner werden stärker');
  } finally {
    toasts[6] = saved;
  }
});

// --- the 2.3 clock in the app ------------------------------------------------------------------------------------------

test('abyss 2.3 B (app): main.js runs on the abyss’s own clock – a preview at depth 11 has 100 s to go (HUD), __vr.abyssWarden() sets the clock alarm + 1.5 s before the gate of depth 15, the alarm comes once before the gate, then the warden', () => {
  assert.deepEqual([A.every, A.fast.from, A.fast.every], [120, 11, 100], 'the clock of 2.3');
  assert.deepEqual([G.depthStart(11), G.depthStart(12), G.depthStart(16)], [1200, 1300, 1700]);
  const alarm = A.look.warden.alarm;
  // (god mode: a fresh ship would not live a second in depth 15 – the run is a test run anyway)
  const f = abyss({ storage: store(player()), steps: ['vr:abyssPreview:11', 'cheat:toggleGod', 'forge:noportal', 'wait:500', 'vr:abyssWarden', 'clockto:1', 'clockto:-1', 'wait:300'] });
  const [preview, , , counting, set, rung, came] = f.looks;
  assert.equal(preview.out, 11);
  assert.equal(preview.abyss.depth, 11);
  assert.ok(preview.toasts.includes(`Tiefe 11 · ${A.loadToasts[11]}`), preview.toasts.join(' | '));
  // (the golden portal of warden 2 is still open after the jump: its chip first – the depth’s countdown once it closed)
  assert.deepEqual([counting.chip.cls, counting.chip.label], ['vr-pchip is-next is-abyss', 'TIEFE 11']);
  assert.match(counting.chip.value, /^1:(39|40)$/, 'depth 11 lasts 100 s, not 120: ' + counting.chip.value);
  assert.ok(Math.abs(G.depthStart(12) - preview.abyss.clock - 100) < 1, 'its clock stands at the start of depth 11');
  // the warden of this block: the last depth (15), the clock a few seconds before its end
  assert.equal(set.out, 15);
  assert.equal(set.abyss.depth, 15);
  const left = G.depthStart(16) - set.abyss.clock;
  assert.ok(left > alarm + 1.5 - 0.5 && left <= alarm + 1.5 + 1e-6, `alarm + 1.5 s before the gate by the 2.3 clock: ${left}`);
  assert.equal(set.abyss.gate, 0);
  assert.equal(count(set.cues, 'abyssAlarm'), 0, 'not yet');
  // the alarm: once, alarm seconds before the gate – while the gate is still closed
  assert.ok(rung.left <= 1 && rung.left > 0, `a second before the gate: ${rung.left}`);
  assert.equal(count(rung.cues, 'abyssAlarm'), 1, 'the alarm before the gate (depth 15 ends at 1700 s – 120 s a depth would put it at 1800)');
  assert.equal(rung.abyss.gate, 0, 'the gate is still to come');
  assert.deepEqual([came.abyss.gate, came.abyss.depth], [3, 15], 'then the warden of block 3');
  assert.equal(count(came.cues, 'abyssAlarm'), 1, 'one alarm per gate');
  assert.equal(came.chip.value, 'WÄCHTER');
});

test('abyss 2.3 B (source): nothing in main.js, the renderer or the services takes 120 s for every depth – a depth’s time comes from sim.depthStart only', () => {
  const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/[^\n]*/g, (m, a) => a);
  const files = ['src/main.js', ...readdirSync(new URL('../src/render/', import.meta.url)).map((n) => 'src/render/' + n), ...readdirSync(new URL('../src/services/', import.meta.url)).map((n) => 'src/services/' + n)].filter((n) => n.endsWith('.js'));
  assert.ok(files.includes('src/render/renderer.js') && files.includes('src/render/fx.js') && files.includes('src/services/audio.js'));
  for (const file of files) {
    const code = strip(readFileSync(new URL('../' + file, import.meta.url), 'utf8'));
    assert.doesNotMatch(code, /\b(abyss|A|ab|cfgAbyss)\.every\b(?!\s*\()/, `${file} reads no CONFIG.abyss.every`);
    assert.doesNotMatch(code, /\.fast\.every\b/, `${file} reads no CONFIG.abyss.fast.every`);
    assert.doesNotMatch(code, /\* *\(?\s*(ab\.|abyss\.)?depth\s*(\+ *1\s*)?\)? *\* *120\b|\b120 *\* *\(?\s*(ab\.|abyss\.)?depth\b/, `${file} multiplies no depth by 120`);
  }
  const src = strip(mainSrc());
  assert.match(src, /function abyssDepthStart\(d\) \{\s*return sim\.depthStart\(d\);\s*\}/, 'main.js’s one clock helper is the simulation’s');
  // the alarm, the music’s depth, the warden song’s lead and the dev tool all ask it
  assert.ok((src.match(/abyssDepthStart\(/g) || []).length >= 6, 'used wherever a depth’s time is needed');
});

// --- C: the summary, the online way --------------------------------------------------------------------------------------

test('abyss 2.3 C / D (main.js): fallbackSummary writes an abyss run as getRunSummary does – the five markers, the wage, the pacts; onlinePath reads exactly ABYSS_MARKERS and the pacts change nothing on the way', () => {
  const fallbackSummary = mainFn('fallbackSummary', { isObj });
  const pick = (o) => Object.fromEntries(Object.entries(o).filter(([k]) => k.startsWith('abyss') || k === 'depth'));
  const w = G.createWorld({ seed: 'wiring', runId: 'wiring', characterId: 'vex', abyss: true });
  assert.deepEqual(pick(fallbackSummary(w)), pick(G.getRunSummary(w)), 'a fresh abyss run');
  assert.deepEqual(pick(fallbackSummary(w)), { abyss: 1, abyssBosses: 0, abyssCap: false, abyssWage: 0, abyssPacts: [] });
  // deeper, with a wage, two pacts and the test mark
  w.abyss.depth = 12;
  w.abyss.bosses = 2;
  w.abyss.wage = 2 * WAGE.warden + 11 * WAGE.depth;
  w.abyss.pacts.push(P.order[0], P.order[3]);
  w.abyss.dev = true;
  const fb = fallbackSummary(w);
  assert.deepEqual(pick(fb), pick(G.getRunSummary(w)), 'in step with getRunSummary');
  assert.deepEqual(fb.abyssPacts, [P.order[0], P.order[3]]);
  assert.notEqual(fb.abyssPacts, w.abyss.pacts, 'a copy: the summary never aliases the world');
  assert.equal(fb.abyssCap, false, '2.3 C: no cap – the marker stays');
  assert.equal(hasAbyssMarker(fb), true);
  // every key it writes for an abyss run is a marker, the wage or the pacts – and onlinePath’s list is ABYSS_MARKERS
  for (const k of Object.keys(pick(fb))) assert.ok(ABYSS_MARKERS.includes(k) || k === 'abyssWage' || k === 'abyssPacts', k);
  const src = mainSrc();
  const fn = src.slice(src.indexOf('\nfunction onlinePath('), src.indexOf('\n}\n', src.indexOf('\nfunction onlinePath(')));
  const list = /if \(\[([^\]]+)\]\.some\(set\)\)/.exec(fn);
  assert.ok(list, 'onlinePath asks its marker list');
  assert.deepEqual(list[1].split(',').map((x) => x.trim().replace(/'/g, '')).sort(), [...ABYSS_MARKERS].sort(), 'onlinePath’s markers are ABYSS_MARKERS');
  const onlinePath = mainFn('onlinePath', { weekPlan, RELIC_LIMITS, ABYSS_LIMITS, isObj });
  const honest = { runId: 'r', seed: 'abc', characterId: 'vex', zoneIndex: 3, heat: 0, daily: false, time: 1500, abyss: 12, abyssBosses: 2, abyssCap: false };
  const withPacts = { ...honest, abyssWage: 950, abyssPacts: [P.order[0], P.order[3]] };
  assert.equal(onlinePath(honest), 'v2');
  assert.equal(onlinePath(withPacts), 'v2', 'the wage and the pacts are no markers: the same way');
  assert.equal(onlinePath({ ...withPacts, abyssDev: true }), null, 'a test run stays home, pacts or not');
  // the server never gets the pacts: the /v2 run is the same with and without them
  assert.deepEqual(toRunV2(withPacts, {}), toRunV2(honest, {}), 'toRunV2 sends no pact and no wage');
  assert.doesNotMatch(JSON.stringify(toRunV2(withPacts, {})), /pact|wage/i);
});

test('abyss 2.3 C / D (app): a real run with a pact ends with abyssPacts and abyssWage in its summary and goes over /v2 as before – the posted run carries no pact and no wage', () => {
  const f = online({ storage: store(player(), API2), net: { api: 2, v2: true }, steps: ['tile', 'start', 'wait:1000', 'forge:pact', 'pause', 'resume', 'die', 'wait:1500'] });
  const s = byStep(f);
  const id = P.order[0];
  assert.deepEqual(s['3:forge:pact'].abyss.pacts, [id]);
  assert.deepEqual(s['4:pause'].ui.pause.abyss, { depth: 1, warden: false, best: 0, wageText: abyssWageText(0, 1), pacts: json(pactMarks([id])) });
  const sum = s['6:die'].end.summary;
  assert.deepEqual([sum.abyss, sum.abyssBosses, sum.abyssCap, sum.abyssDev, sum.abyssWage, sum.abyssPacts], [1, 0, false, null, 0, [id]], 'the summary for the meta layer');
  assert.equal(f.net.v2runs.length, 1, 'sent over /v2');
  const sent = f.net.v2runs[0];
  assert.equal(sent.mode, 'abyss');
  assert.deepEqual(Object.keys(sent).sort(), Object.keys(toRunV2({ runId: 'r', seed: 's', characterId: 'vex', zoneIndex: 3, heat: 0, daily: false, time: 5, abyss: 1, abyssBosses: 0, abyssCap: false }, {})).sort(), 'the keys of a /v2 abyss run, nothing more');
  assert.doesNotMatch(JSON.stringify(sent), new RegExp(`pact|wage|${id}`, 'i'), 'no pact, no wage');
  assert.equal(lastLook(f).scorePosts, 0, 'never over v1');
});
