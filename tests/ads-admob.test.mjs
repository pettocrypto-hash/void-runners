// 2.0 audit (money-services #4 #11 #12, and #6 MainActivity at the end): the AdMob adapter
// (src/native/ads-admob.js) and main.js's silence during a native ad against a fake
// @capacitor-community/admob 8.3.0 + @capacitor/app: showRewardVideoAd() resolves only when the reward is
// earned (OnUserEarnedRewardListener – never on a plain dismissal), the Rewarded / Dismissed /
// FailedToShow events come from the SDK's callbacks; AdMob's AdActivity is translucent, so MainActivity
// is paused (App 'pause') but stays started under it – an interruption (screen off, another app) makes
// the page hidden and visible again while the ad still plays, and only the ad's end resumes MainActivity
// (App 'resume'). The consent form (UMP) works without the Mobile Ads SDK.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';

const EVENTS =
  'export const RewardAdPluginEvents = { Rewarded: "onRewardedVideoAdReward", Dismissed: "onRewardedVideoAdDismissed", FailedToShow: "onRewardedVideoAdFailedToShow", Showed: "onRewardedVideoAdShowed" };' +
  'export const InterstitialAdPluginEvents = { Dismissed: "interstitialAdDismissed", FailedToShow: "interstitialAdFailedToShow", Showed: "interstitialAdShowed" };';
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === './plugins.js' && context.parentURL && context.parentURL.endsWith('/src/native/native.js')) {
      const code =
        'export const AdMob = new Proxy({}, { get: (_, k) => globalThis.__fakeAds.AdMob[k] });' +
        'export const App = new Proxy({}, { get: (_, k) => globalThis.__fakeAds.App[k] });' +
        EVENTS;
      return { url: 'data:text/javascript,' + encodeURIComponent(code), shortCircuit: true };
    }
    return next(specifier, context);
  },
});

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function within(p, ms) {
  return Promise.race([p.then((value) => ({ done: true, value })), sleep(ms).then(() => ({ done: false }))]);
}

async function until(cond, what, ms = 2000) {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) assert.fail('timed out: ' + what);
    await sleep(2);
  }
}

function fakeAds(consent = { status: 'OBTAINED', isConsentFormAvailable: true, canRequestAds: true, privacyOptionsRequirementStatus: 'REQUIRED' }) {
  const f = { calls: [], ev: new Map(), app: new Map(), consent, showing: null };
  const on = (map) => (event, fn) => {
    if (!map.has(event)) map.set(event, new Set());
    map.get(event).add(fn);
    return Promise.resolve({ remove: () => map.get(event).delete(fn) });
  };
  const log = (name, value) => async () => {
    f.calls.push(name);
    return typeof value === 'function' ? value() : value;
  };
  f.initFails = 0; // AdMob.initialize() rejects this many times (Play services updating, say)
  f.AdMob = {
    addListener: on(f.ev),
    initialize: log('initialize', () => {
      if (f.initFails > 0) {
        f.initFails--;
        throw new Error('Mobile Ads SDK failed to initialize');
      }
    }),
    requestConsentInfo: log('requestConsentInfo', () => ({ ...f.consent })),
    showConsentForm: log('showConsentForm', () => ({ ...f.consent, status: f.consent.canRequestAds ? 'OBTAINED' : 'REQUIRED' })),
    showPrivacyOptionsForm: log('showPrivacyOptionsForm'),
    prepareRewardVideoAd: log('prepareRewardVideoAd', { adUnitId: 'r' }),
    prepareInterstitial: log('prepareInterstitial', { adUnitId: 'i' }),
    showRewardVideoAd() {
      f.calls.push('showRewardVideoAd');
      return new Promise((resolve) => (f.showing = { resolve })); // resolves on the reward only
    },
    showInterstitial: log('showInterstitial'),
  };
  f.App = { addListener: on(f.app) };
  f.emit = (event, data = {}) => {
    for (const fn of [...(f.ev.get(event) || [])]) fn(data);
  };
  f.activity = (event) => {
    for (const fn of [...(f.app.get(event) || [])]) fn({});
  };
  // the player has watched it to the end: the SDK's OnUserEarnedRewardListener
  f.reward = () => {
    f.emit('onRewardedVideoAdReward', { type: 'coins', amount: 1 });
    f.showing.resolve({ type: 'coins', amount: 1 });
  };
  return f;
}

function fakeDocument() {
  const ls = new Set();
  const doc = {
    visibilityState: 'visible',
    get hidden() {
      return doc.visibilityState !== 'visible';
    },
    addEventListener(type, fn) {
      if (type === 'visibilitychange') ls.add(fn);
    },
    removeEventListener(type, fn) {
      ls.delete(fn);
    },
    set(state) {
      doc.visibilityState = state;
      for (const fn of [...ls]) fn({ type: 'visibilitychange' });
    },
  };
  return doc;
}

async function setup({ consent, noAds = false, initFails = 0, busy } = {}) {
  globalThis.window = { Capacitor: { isNativePlatform: () => true } };
  const doc = fakeDocument();
  globalThis.document = doc;
  const f = fakeAds(consent);
  f.initFails = initFails;
  globalThis.__fakeAds = f;
  const { createAdService } = await import('../src/native/ads-admob.js');
  const closed = [];
  const shown = [];
  const ads = createAdService({ isNoAds: () => noAds, onShow: (kind, pl) => shown.push([kind, pl]), onClose: (kind, result) => closed.push([kind, result]), busy });
  await ads.start();
  return { ads, f, doc, closed, shown };
}

test('AdMob: the consent flow comes first – the SDK starts only once ads may be requested, never with Werbefrei', async () => {
  const a = await setup();
  await until(() => a.f.calls.includes('prepareRewardVideoAd'), 'preload');
  const c = a.f.calls;
  assert.ok(c.indexOf('requestConsentInfo') >= 0 && c.indexOf('requestConsentInfo') < c.indexOf('initialize'), 'consent before initialize: ' + c.join(', '));
  assert.ok(c.indexOf('initialize') < c.indexOf('prepareRewardVideoAd'), 'initialize before the first load');
  a.ads.destroy();

  // consent required and not given: no SDK start, no ad request
  const b = await setup({ consent: { status: 'REQUIRED', isConsentFormAvailable: true, canRequestAds: false, privacyOptionsRequirementStatus: 'REQUIRED' } });
  await sleep(20);
  assert.deepEqual(b.f.calls, ['requestConsentInfo', 'showConsentForm'], 'the form, nothing else');
  // … given later in the privacy options: now the SDK starts and loads
  b.f.consent = { ...b.f.consent, status: 'OBTAINED', canRequestAds: true };
  await b.ads.showPrivacyOptions();
  await until(() => b.f.calls.includes('prepareRewardVideoAd'), 'loads after consent');
  assert.ok(b.f.calls.indexOf('initialize') > b.f.calls.indexOf('showPrivacyOptionsForm'));
  b.ads.destroy();

  const w = await setup({ noAds: true });
  await sleep(20);
  assert.deepEqual(w.f.calls, [], 'Werbefrei: the SDK is never touched');
  assert.equal(await w.ads.showRewarded('double'), true, '… and rewards come at once');
  w.ads.destroy();

  // the manifest delays the SDK's app measurement until the app starts it
  const manifest = readFileSync(new URL('../android/app/src/main/AndroidManifest.xml', import.meta.url), 'utf8');
  assert.match(manifest, /android:name="com\.google\.android\.gms\.ads\.DELAY_APP_MEASUREMENT_INIT"\s+android:value="true"/);
});

test('AdMob: a rewarded video interrupted and then watched to the end still pays – once', async () => {
  const { ads, f, doc, closed, shown } = await setup();
  await until(() => ads.rewardedAvailable('revive'), 'loaded');
  const p = ads.showRewarded('revive');
  assert.deepEqual(shown, [['rewarded', 'revive']]);
  f.activity('pause'); // AdActivity on top
  doc.set('hidden'); // screen off / another app …
  doc.set('visible'); // … and back: the video still plays on top of the visible page
  const early = await within(p, 2800);
  assert.equal(early.done, false, 'the page turning visible does not end the ad');
  assert.equal(ads.isShowing(), true);
  f.reward(); // watched to the end
  f.emit('onRewardedVideoAdDismissed');
  f.activity('resume'); // the ad's activity is gone
  const r = await within(p, 1500);
  assert.deepEqual(r, { done: true, value: true }, 'the reward is paid');
  // late duplicates of the SDK's events never pay twice
  f.emit('onRewardedVideoAdReward');
  f.emit('onRewardedVideoAdDismissed');
  f.activity('resume');
  await sleep(400);
  assert.deepEqual(closed, [['rewarded', true]], 'closed once');
  ads.destroy();
});

test('AdMob: no close event – the activity resumed again ends the ad with what it earned; a resume before the ad covered it is no end', async () => {
  const { ads, f, closed } = await setup();
  await until(() => ads.rewardedAvailable('double'), 'loaded');
  const p = ads.showRewarded('double');
  f.activity('resume'); // a late resume of the return to the app, before the ad's activity took over
  f.activity('pause'); // … then the ad covers MainActivity
  assert.equal((await within(p, 2800)).done, false, 'still playing');
  f.reward();
  f.activity('resume'); // the ad is gone, but Dismissed never arrives
  const r = await within(p, 4000);
  assert.deepEqual(r, { done: true, value: true }, 'ends with the reward it earned');
  assert.deepEqual(closed, [['rewarded', true]]);

  // an unwatched one that the activity leaves: no reward
  await until(() => ads.rewardedAvailable('reroll'), 'loaded again');
  const q = ads.showRewarded('reroll');
  f.activity('pause');
  f.emit('onRewardedVideoAdDismissed');
  assert.deepEqual(await within(q, 1500), { done: true, value: false });
  ads.destroy();
});

test('AdMob: an interstitial ends on Dismissed, not when the page turns visible', async () => {
  const { ads, f, doc, closed } = await setup();
  await until(() => ads.interstitialDue({ outcome: 'dead', runs: 9, runsSinceInterstitial: 9 }), 'interstitial loaded');
  const p = ads.showInterstitial();
  f.activity('pause');
  doc.set('hidden');
  doc.set('visible');
  assert.equal((await within(p, 2800)).done, false);
  f.emit('interstitialAdDismissed');
  assert.equal((await within(p, 1000)).done, true);
  assert.deepEqual(closed, [['interstitial', undefined]]);
  ads.destroy();
});

test('AdMob (2.0 review): a failed SDK start is tried again with the backoff – the ads and their buttons come back without a restart', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] }); // the adapter's 15 s … 5 min, at once
  const a = await setup({ initFails: 2 });
  const turns = async () => {
    for (let i = 0; i < 30; i++) await new Promise((r) => setImmediate(r));
  };
  const count = (name) => a.f.calls.filter((c) => c === name).length;
  await turns();
  assert.equal(count('initialize'), 1);
  assert.equal(a.ads.rewardedAvailable('revive'), false, 'nothing loaded: no ad can end, so nothing else would try again');
  t.mock.timers.tick(15000);
  await turns();
  assert.equal(count('initialize'), 2, 'tried again after 15 s');
  assert.equal(count('prepareRewardVideoAd'), 0);
  t.mock.timers.tick(30000);
  await turns();
  assert.equal(count('initialize'), 3, '… and after 30 s');
  assert.equal(a.ads.rewardedAvailable('revive'), true, 'the rewarded ad is loaded: the buttons show again');
  t.mock.timers.tick(600000);
  await turns();
  assert.equal(count('initialize'), 3, 'started once it worked – no further tries');
  a.ads.destroy();

  // destroyed while a try waits: nothing runs any more
  const b = await setup({ initFails: 5 });
  await turns();
  b.ads.destroy();
  t.mock.timers.tick(600000);
  await turns();
  assert.equal(b.f.calls.filter((c) => c === 'initialize').length, 1);
});

/** The text of `function name(` in src (up to its closing brace at the start of a line). */
function fnText(src, name) {
  const at = src.indexOf('\nfunction ' + name + '(');
  assert.ok(at >= 0, name + ' found');
  return src.slice(at, src.indexOf('\n}\n', at) + 2);
}

test('AdMob (2.1.3): no ad loads while the run is in play – the next one waits for a calm screen', async () => {
  let inPlay = false;
  const { ads, f } = await setup({ busy: () => inPlay });
  await until(() => ads.rewardedAvailable('revive'), 'loaded');
  const loads = () => f.calls.filter((c) => c === 'prepareRewardVideoAd').length;
  assert.equal(loads(), 1);
  const p = ads.showRewarded('revive');
  f.activity('pause');
  f.reward();
  inPlay = true; // main.js: phase 'reviveAd' – the run goes on as soon as the video closes
  f.emit('onRewardedVideoAdDismissed');
  f.activity('resume');
  assert.deepEqual(await within(p, 1500), { done: true, value: true });
  await sleep(50);
  assert.equal(loads(), 1, 'nothing loads in the middle of the fight');
  assert.equal(ads.waiting, true);
  assert.equal(ads.rewardedAvailable('reroll'), false);
  ads.refill(); // still in play: stays put off
  await sleep(20);
  assert.equal(loads(), 1);
  inPlay = false; // the cards, the pause, the results
  ads.refill();
  await until(() => ads.rewardedAvailable('reroll'), 'loaded on the calm screen');
  assert.equal(loads(), 2);
  assert.equal(ads.waiting, false);
  ads.destroy();
  // main.js: wired, a pending revive video counts as play, and every frame looks for a calm screen
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  assert.match(main, /busy: runInPlay,/);
  assert.match(fnText(main, 'runInPlay'), /phase === 'reviveAd'/);
  assert.ok(fnText(main, 'frame').includes('refillAds();'));
});

test('main.js (2.1.3): canvas and sprite cache are built anew when a native ad or purchase window closes', () => {
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  const run = (native, depth) => {
    const calls = [];
    const end = new Function(
      'NATIVE_APP', 'layout', 'syncNativeOverlay', 'input', 'loop', 'flushAutoPause',
      'let overlayDepth = ' + depth + '; let scene = "run"; let paused = false; let coveredT = 5; let pauseWanted = false; let phase = "play"; ' + fnText(main, 'endOverlay') + ' return endOverlay;',
    )(native, (force) => calls.push(force), () => {}, { reset() {} }, { paused: true }, () => {});
    end();
    return calls;
  };
  assert.deepEqual(run(true, 1), [true], 'the app: a forced rebuild once the window is gone');
  assert.deepEqual(run(true, 2), [], 'not while another overlay is still open');
  assert.deepEqual(run(false, 1), [], 'the web demo’s ad is part of the page: nothing to rebuild');
  // a forced rebuild takes a fresh backing store for the canvas too
  const renderer = readFileSync(new URL('../src/render/renderer.js', import.meta.url), 'utf8');
  assert.ok(renderer.includes('if (canvas.width !== W || rebuild === true) canvas.width = W;'));
});

test('main.js: the game is silent while a native ad shows (its own sound plays) and comes back after it', () => {
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  const calls = [];
  const doc = { hidden: false };
  const silence = new Function('audioCall', 'document', 'let adSilent = false;\n' + fnText(main, 'silenceForAd') + '\nreturn silenceForAd;')((name) => calls.push(name), doc);
  silence(true);
  silence(true);
  assert.deepEqual(calls, ['suspend'], 'silent from the ad’s show (the page may stay visible under it)');
  silence(false);
  assert.deepEqual(calls, ['suspend', 'resume'], 'back after its close');
  silence(true);
  doc.hidden = true;
  silence(false);
  assert.deepEqual(calls, ['suspend', 'resume', 'suspend'], 'closed in the background: the return to the app resumes');
  assert.ok(fnText(main, 'silenceForAd').includes("audioCall('suspend', { keep: true })"), '2.1.3: the song stays decoded during an ad');
  // wired to the ad service (the in-page demo ad has no sound: hidesPage false, it only ducks)
  assert.match(main, /onShow: \(\) => silenceForAd\(adHidesPage\(\)\),/);
  assert.match(main, /adClosed = \{ kind, result \};\s*silenceForAd\(false\);/);
  assert.match(fnText(main, 'onReturn'), /if \(!adSilent\) audioCall\('resume'\);/, 'back to an ad that still plays: still silent');
});

test('Android: a renderer gone in the background is recreated only once the activity is started again; a crash loop ends the app', () => {
  const java = readFileSync(new URL('../android/app/src/main/java/io/github/pettocrypto_hash/voidrunners/MainActivity.java', import.meta.url), 'utf8');
  const gone = java.slice(java.indexOf('public boolean onRenderProcessGone('), java.indexOf('super.onCreate(savedInstanceState);'));
  assert.match(gone, /if \(started\) recreate\(\);\s*else recreatePending = true;/);
  assert.match(gone, /detail\.didCrash\(\)/);
  assert.match(gone, /if \(crashesInRow > MAX_CRASH_RECREATES\) return false;/);
  const start = java.slice(java.indexOf('public void onStart()'), java.indexOf('public void onStop()'));
  assert.match(start, /started = true;[\s\S]*if \(recreatePending && !isFinishing\(\)\) \{\s*recreatePending = false;\s*recreate\(\);/);
  assert.match(java, /public void onStop\(\) \{\s*started = false;/);
});
