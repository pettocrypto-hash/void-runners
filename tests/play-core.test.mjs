// 2.2 (PLAN-2.2.md E, G): Google Play's in-app update prompt and in-app review – src/native/play-core.js
// (the decisions, and the adapter over the app's own plugin VrSystem against a fake with the answers of
// VrSystemPlugin.java) and what the Android project must carry for it (the two Play libraries, the
// plugin's four calls). Decided by the user on 05.12.2026: the prompt can be dismissed, it is forced
// only when the leaderboard demands the version; the review is asked for once, after an extraction with
// the zone boss beaten, from the fifth run on, never after a death, never in the daily.
// The prompt and the review question in the running game: tests/app-flow.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CONFIG } from '../src/config.js';
import { DISMISS_KEY, DISMISS_MS, REVIEW_AFTER_RUNS, createPlayCore, reviewDue, updatePrompt, versionCodeOf, versionNameOf } from '../src/native/play-core.js';

const ROOT = new URL('..', import.meta.url);
const read = (p) => readFileSync(new URL(p, ROOT), 'utf8');
const H = 3600000;
const T0 = Date.UTC(2026, 11, 8, 12);

function memBackend() {
  const m = new Map();
  return { map: m, getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
}

/** The plugin as VrSystemPlugin.java answers: o.check / o.start / o.prep / o.review, an Error rejects (a broken bridge). */
function fakePlugin(o = {}) {
  const calls = [];
  const answer = (v) => (v instanceof Error ? Promise.reject(v) : Promise.resolve(v));
  return {
    calls,
    checkUpdate: () => (calls.push('checkUpdate'), answer(o.check)),
    startUpdate: (args) => (
      calls.push(args && args.resume === true ? 'startUpdate:resume' : 'startUpdate'),
      o.start instanceof Error ? Promise.reject(o.start) : Promise.resolve({ result: o.start })
    ),
    openStore: () => (calls.push('openStore'), Promise.resolve({ opened: o.store !== false })),
    cancelUpdate: () => (calls.push('cancelUpdate'), answer(o.cancel)),
    prepareReview: () => (calls.push('prepareReview'), answer(o.prep)),
    requestReview: () => (calls.push('requestReview'), answer(o.review)),
  };
}

/**
 * The plugin as Capacitor 8 hands it to the page (registerPlugin): a proxy that answers every name with
 * a function – a call the native side lacks rejects with UNIMPLEMENTED (node_modules/@capacitor/core).
 */
function capacitorProxy(native = {}) {
  return new Proxy(
    {},
    {
      get: (_, name) =>
        typeof name !== 'string' || name === 'then'
          ? undefined
          : (...args) => (name in native ? Promise.resolve(native[name](...args)) : Promise.reject(Object.assign(new Error(`"VrSystem.${name}()" is not implemented on android`), { code: 'UNIMPLEMENTED' }))),
    },
  );
}

const offer = (code, more = {}) => ({ available: true, inProgress: false, immediate: true, code, ...more });

test('version codes: the scheme of tools/build-android.mjs, both ways – and this build agrees with the gradle file', () => {
  assert.equal(versionCodeOf('2.2.0'), 20200);
  assert.equal(versionCodeOf('2.1.4'), 20104);
  assert.equal(versionCodeOf('10.0.1'), 100001);
  for (const bad of ['2.2', '2.2.0.1', 'x', '', null, undefined, '2.100.0', '2.1.100']) assert.equal(versionCodeOf(bad), 0, String(bad));
  assert.equal(versionNameOf(20104), '2.1.4');
  assert.equal(versionNameOf(20200), '2.2.0');
  for (const bad of [0, -1, 1.5, '20200', null]) assert.equal(versionNameOf(bad), '', String(bad));
  assert.match(read('tools/build-android.mjs'), /Number\(m\[1\]\) \* 10000 \+ Number\(m\[2\]\) \* 100 \+ Number\(m\[3\]\)/);
  assert.equal(Number(/versionCode (\d+)/.exec(read('android/app/build.gradle'))[1]), versionCodeOf(CONFIG.version));
});

test('update prompt: only for a newer version Play offers – SPÄTER keeps it away a day for that version, a newer one asks at once', () => {
  const mine = '2.2.0';
  assert.equal(updatePrompt(null, { version: mine, now: T0 }), null);
  assert.equal(updatePrompt({ available: false, code: 20300 }, { version: mine, now: T0 }), null);
  assert.equal(updatePrompt(offer(0), { version: mine, now: T0 }), null, 'no version code');
  assert.equal(updatePrompt(offer(20200), { version: mine, now: T0 }), null, 'Play offers this very build');
  assert.equal(updatePrompt(offer(20104), { version: mine, now: T0 }), null, 'an older one');
  assert.equal(updatePrompt(offer(20300), { version: 'dev', now: T0 }), null, 'no version of its own: never a prompt');
  assert.deepEqual(updatePrompt(offer(20300), { version: mine, now: T0 }), { forced: false, code: 20300, version: '2.3.0' });
  const dismissed = { code: 20300, at: T0 };
  assert.equal(updatePrompt(offer(20300), { version: mine, dismissed, now: T0 + 23 * H }), null, 'SPÄTER: a day');
  assert.deepEqual(updatePrompt(offer(20300), { version: mine, dismissed, now: T0 + DISMISS_MS }), { forced: false, code: 20300, version: '2.3.0' }, 'after a day again');
  assert.deepEqual(updatePrompt(offer(20301), { version: mine, dismissed, now: T0 + H }), { forced: false, code: 20301, version: '2.3.1' }, 'a newer version asks at once');
  assert.ok(updatePrompt(offer(20300), { version: mine, dismissed, now: T0 - H }), 'a clock set back never stretches SPÄTER');
  assert.equal(DISMISS_MS, CONFIG.native.update.dismissHours * H);
});

test('update prompt: forced only when the leaderboard refused this version – and only when Play has something newer to install', () => {
  const dismissed = { code: 20300, at: T0 };
  assert.deepEqual(updatePrompt(offer(20300), { version: '2.2.0', refused: '2.2.0', dismissed, now: T0 + H }), { forced: true, code: 20300, version: '2.3.0' }, 'SPÄTER never hides a forced prompt');
  assert.equal(updatePrompt(offer(20300), { version: '2.2.0', refused: '2.2.1', now: T0 }).forced, true, 'a newer version refused: this one is too old as well');
  assert.equal(updatePrompt(offer(20300), { version: '2.2.0', refused: '2.1.4', now: T0 }).forced, false, 'a run of an older build was refused: this build is fine');
  assert.equal(updatePrompt(offer(20300), { version: '2.2.0', refused: 'latest', now: T0 }).forced, false);
  assert.equal(updatePrompt(offer(20300, { available: false }), { version: '2.2.0', refused: '2.2.0', now: T0 }), null, 'no update on Play: nobody is locked out');
  assert.equal(updatePrompt(offer(20200), { version: '2.2.0', refused: '2.2.0', now: T0 }), null, 'MIN_VERSION above what Play has: nobody is locked out');
});

test('update prompt (2.2 review): offline never forced – the update cannot download there; dismissible as usual, SPÄTER included', () => {
  const o = { version: '2.2.0', refused: '2.2.0', now: T0 };
  assert.equal(updatePrompt(offer(20300), { ...o, online: false }).forced, false, 'no network: dismissible');
  assert.equal(updatePrompt(offer(20300), { ...o, online: true }).forced, true);
  assert.equal(updatePrompt(offer(20300), o).forced, true, 'unknown: as online (the browser says false only without a network)');
  const dismissed = { code: 20300, at: T0 };
  assert.equal(updatePrompt(offer(20300), { ...o, online: false, dismissed, now: T0 + H }), null, 'offline a SPÄTER holds as for any dismissible prompt');
  assert.equal(updatePrompt(offer(20300), { ...o, online: true, dismissed, now: T0 + H }).forced, true, 'online again: forced, whatever SPÄTER said');
});

test('review question: once, after an extraction with the zone boss beaten, from the fifth run on – never after a death, in the daily or for a run not credited just now', () => {
  const summary = { outcome: 'extracted', bossKilled: true, daily: false, abandoned: false };
  const ok = { summary, reward: { duplicate: false }, runs: 5, asked: false };
  assert.equal(REVIEW_AFTER_RUNS, CONFIG.native.review.afterRuns);
  assert.equal(REVIEW_AFTER_RUNS, 5);
  assert.equal(reviewDue(ok), true);
  assert.equal(reviewDue({ ...ok, runs: 4 }), false, 'before the fifth run');
  assert.equal(reviewDue({ ...ok, runs: 50 }), true);
  assert.equal(reviewDue({ ...ok, asked: true }), false, 'once per profile');
  assert.equal(reviewDue({ ...ok, summary: { ...summary, outcome: 'dead' } }), false, 'never after a death');
  assert.equal(reviewDue({ ...ok, summary: { ...summary, bossKilled: false } }), false, 'an extraction without the zone boss');
  assert.equal(reviewDue({ ...ok, summary: { ...summary, daily: true } }), false, 'never in the daily');
  assert.equal(reviewDue({ ...ok, summary: { ...summary, abandoned: true } }), false);
  assert.equal(reviewDue({ ...ok, reward: { duplicate: true } }), false, 'credited before (a second window)');
  assert.equal(reviewDue({ ...ok, reward: null }), false, 'not credited');
  assert.equal(reviewDue({}), false);
  assert.equal(reviewDue(null), false);
});

test('play core: checkUpdate passes Play\'s answer on and turns every failure into null (an error, a rejection, no answer)', async () => {
  const answer = offer(20300);
  assert.deepEqual(await createPlayCore({ plugin: fakePlugin({ check: answer }) }).checkUpdate(), answer);
  assert.deepEqual(await createPlayCore({ plugin: fakePlugin({ check: { available: true, code: 20300.5 } }) }).checkUpdate(), { available: true, inProgress: false, immediate: false, code: 0 });
  assert.equal(await createPlayCore({ plugin: fakePlugin({ check: { error: 'play' } }) }).checkUpdate(), null, 'a build Play did not install (the DEV app)');
  assert.equal(await createPlayCore({ plugin: fakePlugin({ check: new Error('no Play') }) }).checkUpdate(), null);
  const hang = { checkUpdate: () => new Promise(() => {}), startUpdate: () => new Promise(() => {}) };
  assert.equal(await createPlayCore({ plugin: hang, timeoutMs: 20 }).checkUpdate(), null, 'no answer within the limit');
  const throwing = { checkUpdate() { throw new Error('bridge'); }, startUpdate() {} };
  assert.equal(await createPlayCore({ plugin: throwing }).checkUpdate(), null);
  const none = createPlayCore({ plugin: null });
  assert.equal(none.supported, false);
  assert.equal(await none.checkUpdate(), null);
  assert.equal(await none.requestReview(), false);
  assert.equal(await none.openStore(), false);
  assert.equal(createPlayCore({ plugin: fakePlugin() }).supported, true);
});

test('play core (2.2 review): in the app the plugin is Capacitor\'s proxy – supported, and a call the native side lacks still resolves (null, false, \'failed\'), never throws', async () => {
  const bare = createPlayCore({ plugin: capacitorProxy() });
  assert.equal(bare.supported, true, 'the proxy answers every name');
  assert.equal(await bare.checkUpdate(), null);
  assert.equal(await bare.startUpdate(), 'failed', 'neither the flow nor the store page');
  assert.equal(await bare.resumeUpdate(), 'failed');
  assert.equal(await bare.openStore(), false);
  assert.equal(await bare.prepareReview(), false);
  assert.equal(await bare.requestReview(), false);
  // the 2.2 plugin behind the proxy: every call goes through
  const full = createPlayCore({
    plugin: capacitorProxy({ checkUpdate: () => offer(20300), startUpdate: () => ({ result: 'ok' }), openStore: () => ({ opened: true }), prepareReview: () => ({ ok: true }), requestReview: () => ({ ok: true }) }),
  });
  assert.deepEqual(await full.checkUpdate(), offer(20300));
  assert.equal(await full.startUpdate(), 'ok');
  assert.equal(await full.prepareReview(), true);
  assert.equal(await full.requestReview(), true);
});

test('play core: JETZT AKTUALISIEREN is Google\'s immediate update; where Play does not allow it or it failed, the game\'s Play Store page', async () => {
  for (const r of ['ok', 'canceled', 'none']) {
    const p = fakePlugin({ start: r });
    assert.equal(await createPlayCore({ plugin: p }).startUpdate(), r);
    assert.deepEqual(p.calls, ['startUpdate'], r);
  }
  for (const r of ['notAllowed', 'failed', 'something new', undefined]) {
    const p = fakePlugin({ start: r });
    assert.equal(await createPlayCore({ plugin: p }).startUpdate(), 'store', String(r));
    assert.deepEqual(p.calls, ['startUpdate', 'openStore'], String(r));
  }
  const p = fakePlugin({ start: new Error('flow'), store: false });
  assert.equal(await createPlayCore({ plugin: p }).startUpdate(), 'failed', 'not even the Play Store opened');
  assert.deepEqual(p.calls, ['startUpdate', 'openStore']);
});

test('play core (2.2 review): the store page in place of the flow only while the prompt still wants it – never after a SPÄTER meanwhile', async () => {
  const left = fakePlugin({ start: 'failed' });
  assert.equal(await createPlayCore({ plugin: left }).startUpdate({ stillWanted: () => false }), 'failed');
  assert.deepEqual(left.calls, ['startUpdate'], 'the player left the prompt: no store page by itself');
  const still = fakePlugin({ start: 'notAllowed' });
  assert.equal(await createPlayCore({ plugin: still }).startUpdate({ stillWanted: () => true }), 'store');
  assert.deepEqual(still.calls, ['startUpdate', 'openStore']);
  const odd = fakePlugin({ start: 'failed' });
  const broken = () => {
    throw new Error('main.js');
  };
  assert.equal(await createPlayCore({ plugin: odd }).startUpdate({ stillWanted: broken }), 'store', 'a broken question counts as yes');
  for (const r of ['ok', 'canceled', 'none']) assert.equal(await createPlayCore({ plugin: fakePlugin({ start: r }) }).startUpdate({ stillWanted: () => false }), r, r);
});

test('play core (2.2 review): resuming an immediate update still running never opens the Play Store in its place', async () => {
  for (const r of ['ok', 'canceled', 'none']) {
    const p = fakePlugin({ start: r });
    assert.equal(await createPlayCore({ plugin: p }).resumeUpdate(), r, r);
    assert.deepEqual(p.calls, ['startUpdate:resume'], r);
  }
  for (const r of ['failed', 'notAllowed', undefined, new Error('flow')]) {
    const p = fakePlugin({ start: r });
    assert.equal(await createPlayCore({ plugin: p }).resumeUpdate(), 'failed', String(r));
    assert.deepEqual(p.calls, ['startUpdate:resume'], 'no store page: ' + String(r));
  }
});

test('play core (2.2 review): cancelling the request that waits – true only when the Android side ended one; never rejects, never hangs', async () => {
  const ended = fakePlugin({ cancel: { canceled: true } });
  assert.equal(await createPlayCore({ plugin: ended }).cancelUpdate(), true);
  assert.deepEqual(ended.calls, ['cancelUpdate']);
  assert.equal(await createPlayCore({ plugin: fakePlugin({ cancel: { canceled: false } }) }).cancelUpdate(), false, 'Play had answered already');
  assert.equal(await createPlayCore({ plugin: fakePlugin({ cancel: new Error('bridge') }) }).cancelUpdate(), false);
  assert.equal(await createPlayCore({ plugin: capacitorProxy({ checkUpdate: () => ({}), startUpdate: () => ({}) }) }).cancelUpdate(), false, 'a native side without it');
  const hang = { checkUpdate: () => new Promise(() => {}), startUpdate: () => new Promise(() => {}), cancelUpdate: () => new Promise(() => {}) };
  assert.equal(await createPlayCore({ plugin: hang, timeoutMs: 20 }).cancelUpdate(), false, 'no answer within the limit');
  // the page's own startUpdate then ends 'canceled': no store page in its place, whatever stillWanted says
  const canceled = fakePlugin({ start: 'canceled' });
  assert.equal(await createPlayCore({ plugin: canceled }).startUpdate({ stillWanted: () => true }), 'canceled');
  assert.deepEqual(canceled.calls, ['startUpdate']);
});

test('play core: SPÄTER is kept on the device for the version it was given for; unreadable storage is no SPÄTER, never throws', () => {
  const b = memBackend();
  let t = T0;
  const pc = createPlayCore({ plugin: fakePlugin(), backend: b, now: () => t });
  assert.equal(pc.dismissed(), null);
  pc.dismiss(20300);
  assert.deepEqual(pc.dismissed(), { code: 20300, at: T0 });
  assert.deepEqual(JSON.parse(b.map.get(DISMISS_KEY)), { code: 20300, at: T0 });
  t += H;
  pc.dismiss(0); // no version code: nothing changes
  assert.deepEqual(pc.dismissed(), { code: 20300, at: T0 });
  assert.deepEqual(createPlayCore({ plugin: fakePlugin(), backend: b }).dismissed(), { code: 20300, at: T0 }, 'the next start knows it');
  b.map.set(DISMISS_KEY, '{oops');
  assert.equal(createPlayCore({ plugin: fakePlugin(), backend: b }).dismissed(), null);
  b.map.set(DISMISS_KEY, JSON.stringify({ code: 'x', at: T0 }));
  assert.equal(createPlayCore({ plugin: fakePlugin(), backend: b }).dismissed(), null);
});

test('play core (2.2 review): where the storage fails, SPÄTER still holds for the session – the prompt comes back only at the next start', () => {
  const broken = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); }, removeItem() {} };
  const pb = createPlayCore({ plugin: fakePlugin(), backend: broken, now: () => T0 });
  assert.equal(pb.dismissed(), null);
  assert.doesNotThrow(() => pb.dismiss(20300));
  assert.deepEqual(pb.dismissed(), { code: 20300, at: T0 }, 'kept for this session (before: forgotten – back at the next menu visit)');
  assert.equal(updatePrompt(offer(20300), { version: '2.2.0', dismissed: pb.dismissed(), now: T0 + H }), null);
  assert.equal(createPlayCore({ plugin: fakePlugin(), backend: broken }).dismissed(), null, 'the next start asks again');
  const none = createPlayCore({ plugin: fakePlugin(), backend: null, now: () => T0 });
  none.dismiss(20300);
  assert.deepEqual(none.dismissed(), { code: 20300, at: T0 }, 'no storage at all: the same');
});

test('play core: the review flow – true once Google\'s flow ran, false when it could not start', async () => {
  const ran = fakePlugin({ review: { ok: true } });
  assert.equal(await createPlayCore({ plugin: ran }).requestReview(), true);
  assert.deepEqual(ran.calls, ['requestReview']);
  assert.equal(await createPlayCore({ plugin: fakePlugin({ review: { ok: false } }) }).requestReview(), false);
  assert.equal(await createPlayCore({ plugin: fakePlugin({ review: new Error('no Play') }) }).requestReview(), false);
  assert.equal(await createPlayCore({ plugin: fakePlugin({ review: undefined }) }).requestReview(), false);
});

test('play core (2.2 review): the review fetched ahead – true once Google\'s answer is here, false when it is not (no answer in time included)', async () => {
  const ready = fakePlugin({ prep: { ok: true } });
  assert.equal(await createPlayCore({ plugin: ready }).prepareReview(), true);
  assert.deepEqual(ready.calls, ['prepareReview']);
  assert.equal(await createPlayCore({ plugin: fakePlugin({ prep: { ok: false } }) }).prepareReview(), false);
  assert.equal(await createPlayCore({ plugin: fakePlugin({ prep: new Error('no Play') }) }).prepareReview(), false);
  const hang = { checkUpdate: () => new Promise(() => {}), startUpdate: () => new Promise(() => {}), prepareReview: () => new Promise(() => {}) };
  assert.equal(await createPlayCore({ plugin: hang, timeoutMs: 20 }).prepareReview(), false, 'no answer within the limit');
});

test('android: VrSystemPlugin has the six calls and never rejects; the app carries both Play libraries; the web never loads play-core.js', () => {
  const java = read('android/app/src/main/java/io/github/pettocrypto_hash/voidrunners/VrSystemPlugin.java');
  for (const m of ['checkUpdate', 'startUpdate', 'cancelUpdate', 'openStore', 'prepareReview', 'requestReview']) {
    assert.match(java, new RegExp(`@PluginMethod\\s+public void ${m}\\(PluginCall call\\)`), m);
  }
  assert.doesNotMatch(java, /call\.reject\(/, 'every call resolves – play-core.js reads a missing answer as „none“');
  assert.match(java, /AppUpdateOptions\.newBuilder\(AppUpdateType\.IMMEDIATE\)/);
  assert.match(java, /DEVELOPER_TRIGGERED_UPDATE_IN_PROGRESS/, 'an immediate update still running is resumed');
  // 2.2 review: Play's answer before its dialog is limited, a resume only resumes, the review is fetched ahead
  assert.match(java, /static final long INFO_TIMEOUT_MS = 10000L;/);
  assert.match(java, /handler\.postDelayed\(giveUp, INFO_TIMEOUT_MS\);/);
  assert.match(java, /settled\.compareAndSet\(false, true\)\) launchUpdate\(call, manager, info, activity, resumeOnly\)/, 'a late answer starts nothing');
  assert.match(java, /call\.getBoolean\("resume", false\)/);
  assert.match(java, /if \(resumeOnly && !running\) \{\s*resolveResult\(call, "none"\);/);
  // 2.2 review (re-check): the prompt that went cancels the request still waiting – the same once-only
  // flag as Play's answer and the time limit, so exactly one of them ends the call
  assert.match(java, /final AtomicBoolean settled = waiting\.settled;\s*updateWaiting = waiting;/);
  assert.match(java, /waiting != null && waiting\.settled\.compareAndSet\(false, true\);\s*if \(canceled\) resolveResult\(waiting\.call, "canceled"\);/);
  // the review: one window per answer fetched ahead, only while it is fresh, ok only when the flow ran
  assert.match(java, /static final long REVIEW_AHEAD_MS = 5 \* 60 \* 1000L;/);
  assert.match(java, /final Ahead ahead = reviewAhead;\s*reviewAhead = null;/, 'one window per answer fetched ahead');
  assert.match(java, /if \(ahead == null \|\| SystemClock\.elapsedRealtime\(\) - ahead\.at > REVIEW_AHEAD_MS\) \{\s*resolveOk\(call, false\);\s*return;/, 'no request of its own: no window a moment later');
  assert.doesNotMatch(java.slice(java.indexOf('public void requestReview')), /requestReviewFlow\(\)/, 'requestReview never asks Play itself');
  assert.match(java, /addOnCompleteListener\(flow -> resolveOk\(call, flow\.isSuccessful\(\)\)\)/, 'a failed launch is no review asked');
  const gradle = read('android/app/build.gradle');
  assert.match(gradle, /implementation "com\.google\.android\.play:app-update:2\.\d+\.\d+"/);
  assert.match(gradle, /implementation "com\.google\.android\.play:review:2\.\d+\.\d+"/);
  assert.match(read('android/app/src/main/java/io/github/pettocrypto_hash/voidrunners/MainActivity.java'), /registerPlugin\(VrSystemPlugin\.class\)/);
  // main.js imports it only inside the native shell (initPlayCore, from the native plugins' load)
  const main = read('src/main.js');
  assert.equal((main.match(/import\('\.\/native\/play-core\.js'\)/g) || []).length, 1);
  assert.match(main, /initPlayCore\(p\); \/\/ 2\.2/);
});

test('main.js: Back on the prompt is SPÄTER, a forced one keeps it; the update goes before the login bonus, the review question after the first-day rule', () => {
  const src = read('src/main.js');
  // (tests/app-flow.test.mjs plays both with the Back gesture)
  assert.match(src, /else if \(popup === 'update'\) \{\s*\/\/[^\n]*\n\s*if \(!\(updateShown && updateShown\.forced\)\) ui\.call\('back'\);\s*\} else if \(popup\) closePopup\(\);/, 'onPopState: SPÄTER, or absorbed when forced');
  assert.match(src, /if \(autoSheetShown \|\| !backCatchable\(\)\) return false;/, 'a dismissible prompt: one sheet per visit, only once Back can close it');
  const auto = src.slice(src.indexOf('function maybeAutoPopup()'), src.indexOf('function refreshDaySheet()'));
  const upd = auto.indexOf('maybeUpdatePrompt()');
  assert.ok(upd > 0 && upd < auto.indexOf('firstLaunchDay') && upd < auto.indexOf('loginModelNow()'), 'the update first');
  const review = auto.indexOf('askReview()');
  assert.ok(review > auto.indexOf('firstLaunchDay') && review < auto.indexOf('loginModelNow()'), 'the review after the first-day rule, before the login bonus');
  assert.match(auto, /reviewPending && reviewReady && !menuAfterAd && askReview\(\)/, 'never right after an interstitial, only once Google\'s answer is here');
});
