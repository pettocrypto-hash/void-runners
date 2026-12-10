// VOID RUNNERS – bootstrap and wiring of all layers (ARCHITECTURE.md §3, §7, §8, §9, §13.6, §14.8).
//
// Scenes: 'boot' → 'menu' | 'run' | 'results'
//   boot     The meta layer (core/storage.js, core/time.js, meta/*.js) and the stage-3 services
//            (services/ads|purchases|leaderboard.js) are imported dynamically while the canvas is
//            sized and the sprites are prewarmed; a missing or broken module degrades (stage-2 meta
//            missing → in-memory profile, no menu; a stage-3 module missing → only its feature is
//            gone) instead of a black screen. storage.load() (migration to profile v2) → name
//            ('RUNNER-' + 4 digits) if empty → day bookkeeping (lastSeenAt, syncSeason,
//            ensureMissions). The very first launch (profile.stats.runs === 0) starts a run right
//            away (zone 1, VEX) and shows no popup at all; later launches open the menu; ?bot=1
//            always plays.
//   menu     ui.showMenu(menuModel(profile, now)) above the menu backdrop (renderer.drawMenu at
//            ~30 fps, no simulation). Shop, settings and the stage-3 sheets (daily, missions, login,
//            pass, collection, achievements, starter offer) open above it. The model is refreshed
//            after every change and once per second while the menu is visible (mining amount,
//            countdowns; a new local / UTC day also brings an open sheet to the new day). Auto
//            popups (at most one per menu visit, never for the bot): the daily login bonus when
//            claimable (not during the first launch), else the starter offer once after
//            CONFIG.products.starter.offerAfterRuns runs – never in the menu visit right after an
//            interstitial (ad and sales pitch never back to back). An auto popup waits until a Back
//            can close it: before the first tap / key of the document no history guard exists.
//   run      Per rAF frame:
//              loop.step(dt)   → stepWorld(world, dt, input | botInput) while state === 'playing'
//              loop.frame(...) → announcements (evolution toast, boss banner, portal hint) →
//                                fx.consume(events) + events.clear() → state flow (screens) →
//                                fx.update → renderer.draw → ui.hud.update(world) → debug.update
//              (fx.update + renderer.draw are skipped once a full-screen screen has covered the
//              frozen scene for COVER_FREEZE s – the canvas keeps its last frame)
//            World states drive the screens: 'levelup' → cards (title „TRUHE" for chests; without
//            rerolls „GRATIS NEU MISCHEN ▶" = rewarded ad → grantRerolls → re-deal), 'portal' →
//            „NOCH EINE MINUTE?" → chooseExtraction (time ramps back in after WEITERKÄMPFEN),
//            'dead' → 1 s slow motion → (rewarded revive offer: not daily, once per run, not after
//            RUN AUFGEBEN, after the Phönix) → results, 'extracted' → extraction FX → results.
//            The run is credited and saved the moment it ends (commitRun: getRunSummary →
//            applyRunResult → storage.save; also from hidden / pagehide), so closing the app
//            during the FX loses nothing – except while a revive offer is pending: the credit then
//            waits for the decision (hidden / pagehide during the offer and during the demo video
//            credit it as a death, the video closes without a reward; only a native ad SDK –
//            AdService.hidesPage – makes hidden wait for the ad's result).
//   results  ui.showResults(…, { reward, notes, onDouble }) after the FX. NOCHMAL = new run with the
//            same selection (a daily run repeats the daily), MENÜ = menu (bot: restarts). Leaving
//            after a death may show an interstitial first (ads.interstitialDue, never in the daily,
//            never with Werbefrei).
// Ads and purchases (services, mock overlays): while one is open the game stands still
// (loop paused, no flow timers), Back is absorbed and keys never reach the screens below.
// Leaving the run: hidden / pagehide / window blur / phone turned sideways → auto-pause (a request
// during the level-up cards or the portal decision is applied on return to play); Back gesture →
// pause / WEITER (history guard, re-armed in every run phase). Saving: saveSoon after purchases /
// selection / settings / hints / claims, an immediate save when a run ends, flush on pagehide and
// visibilitychange → hidden. A save written by another window of the game meanwhile (second tab,
// the browser tab next to the installed app, a bfcache restore) is adopted before the profile is
// changed or shown (syncProfile), so a stale copy never overwrites progress made elsewhere.
//
// Stage 4 (§15): sound, haptics, PWA, juice.
//   audio / haptics  services/audio.js + haptics.js, imported like the meta layer (a missing or
//            broken module only silences the game). Created the moment the module arrives with the
//            profile's settings (DEFAULT_SETTINGS before the profile is loaded); applySettings()
//            follows every settings change live. One passive capture listener (pointerdown,
//            touchend, keydown – registered before every other listener) calls audio.unlock() on
//            every gesture with transient activation; 2.0.1: the Android app (its WebView needs no
//            gesture) unlocks at boot as well, once the saved settings are applied and the page is
//            visible (a cold start in the background: on its first return). The run's
//            accents (stinger, fanfare) stop when a new run starts and fade as the results open
//            (audio.stopAccents / fadeAccents). Per run frame, before events.clear():
//            audio.consume + haptics.consume, each guarded on its own (haptics.js itself sends
//            nothing before the first gesture). Music (syncAudio, each
//            frame, string compares only): menu / shop / sheets → 'menu', results → 'results'
//            from its start (only after the end FX; 'menu' without the file), run start → the
//            zone's song from its start, the zone boss (spawnBoss a = 2; §15.1 says b, the sim puts
//            the kind in a – §5.4) → its zone's bossMusic ('boss4' in zone 4) or 'boss' from its
//            start, 2.0: a mini-boss → 'mini', the golden final portal → 'extract' (each from its
//            start; without the file the zone song plays on), boss gone → the zone song resumes, a
//            revive keeps the music; 2.3 A: the abyss plays its own songs by depth (CONFIG.abyss.music)
//            and 'warden' for each warden – the 2.2 zone songs and 'boss' while a file cannot play; intensity (synth fallback) ≤ 4×/s; duck while an overlay
//            covers the run or the results; suspend while hidden (also a page that boots hidden: the
//            lifecycle reports changes only). UI sounds: createUI(…, { onSfx })
//            → audio.ui(name, arg) (+ haptics.pulse for the tactile ones); the engine adds 'reward'
//            (rewarded ad paid) and 'purchase' (test purchase granted).
//   juice    evolution: fx slow motion + gold flash + ui.showEvolution({ id, from, to, color });
//            menu / results → run: the field fades in (never delays input); slow-motion requests
//            merge (a short one never cuts a longer one short).
//   pwa      core/pwa.js (dynamic import): a version that waited since the last session takes over
//            before the menu or a run starts (one guarded reload); sw.js registers once the page is
//            idle after the boot; an update found while the game runs is announced once in the
//            menu („Update geladen – aktiv beim nächsten Start"); never a reload in a run or on the
//            results. Settings „Vollbild" (browser tab only, not persisted).
//   battery  the menu (and a pause / results screen whose canvas froze) drops to ~10 frame
//            callbacks per second after 8 s without input (loop.throttle); any input wakes it at once.
//   daily    live score chip (≤ 2×/s: dailyScore(getRunSummary(world)) → ui.hud.setDailyScore),
//            the pause shows today's best.
//
// Time: now() = Date.now() + the debug time shift (development hosts only); every meta call gets
// now(). Release safety (§14.1): cheats, the cheat panel, the profile debug keys (C, D, N, P),
// ?bot / ?seed / ?dpr and window.__vr exist only on development hosts (core/host.js: localhost, 127.0.0.1, [::1],
// *.localhost, file:); elsewhere ?debug=1 / 5× version tap show the read-only performance overlay.
// URL flags (dev hosts): ?debug=1 (overlay + cheats), ?bot=1 (bot plays, picks cards, extracts at
// CONFIG.bot.extractAt, restarts without the menu, never sees ads or popups), ?seed=… (fixed
// seed, also for restarts), ?dpr=… (override the DPR cap of 2, testing only).
// Math.random / Date are allowed here (run seeds, run ids, names, timestamps) – never inside
// src/game or src/meta.

import * as configModule from './config.js';
import * as sim from './game/index.js';
import * as botModule from './game/bot.js';
import * as cheatsModule from './game/cheats.js';
import * as uiModule from './ui/ui.js';
import { createLoop } from './core/loop.js';
import { CONTROL_MODES, createInput } from './core/input.js';
import { clamp, easeInCubic } from './core/math.js';
import { abyssLight, createRenderer } from './render/renderer.js';
import { createFx } from './render/fx.js';
import { createDebug } from './debug/debug.js';
import { isDevHost } from './core/host.js';
import { LANG, NUM, t } from './core/i18n.js';
import { HIDDEN, INACTIVE, bindLifecycle, createLifecycle } from './core/lifecycle.js';
import { onTimerStall, pumpTimers, robustTimers, setTimer, timerStats } from './core/timers.js';
import { clearTimer } from './core/timers.js';
import { ABYSS_BOARD, ABYSS_LIMITS, RELIC_LIMITS, abyssScoreParts, currentBoard, dayOf, suggestName, toRun, toRunV2, weekKeyOf, weekPlan } from './meta/ranking.js';
import { LEVELS as QUALITY_LEVELS, MAX as QUALITY_MAX, createQuality, levelOf } from './render/quality.js';

const CONFIG = configModule.CONFIG || configModule.default || {};

// The Android app (Capacitor shell): real ads (AdMob), Google Play Billing and native vibration
// replace the web mocks – src/native/*.js, same interfaces. The web/PWA build never loads them.
const CAP = typeof window !== 'undefined' ? window.Capacitor : null;
const NATIVE_APP = !!CAP && (typeof CAP.isNativePlatform === 'function' ? CAP.isNativePlatform() === true : CAP.isNative === true);

// Meta layer + stage-3 services, loaded in parallel with the synchronous setup below (see header).
// Each module is optional for the boot: storage + profile decide whether anything is saved, views
// whether there is a menu; a missing stage-3 module only switches its feature off (in the app a
// missing native adapter means no ads / no purchases – never the web demo dialogs).
const META_TIMEOUT = 6000; // ms: boot without the meta layer if it has not arrived by then
const META_MODULES = [
  ['storage', './core/storage.js'],
  ['profile', './meta/profile.js'],
  ['shop', './meta/shop.js'],
  ['progression', './meta/progression.js'],
  ['views', './meta/views.js'],
  // stage 3
  ['time', './core/time.js'],
  ['daily', './meta/daily.js'],
  ['login', './meta/login.js'],
  ['missions', './meta/missions.js'],
  ['mining', './meta/mining.js'],
  ['collection', './meta/collection.js'],
  ['achievements', './meta/achievements.js'],
  ['battlepass', './meta/battlepass.js'],
  ['cosmetics', './meta/cosmetics.js'],
  ['mastery', './meta/mastery.js'], // mastery part 2: the trail style a runner wears (skinNow, openMastery)
  ['relics', './meta/relics.js'], // 2.2: the relic a run wears (startRun) and the picker's choice (pickRelic)
  ['weekly', './meta/weekly.js'], // 2.2 C: the weekly challenge – its row of the week, its pay and its clock check
  ['abyss', './meta/abyss.js'], // 2.2 A: DER ABGRUND – unlocked and chosen (startRun), its marker test (onlinePath)
  ['rewards', './meta/rewards.js'],
  ['nearmiss', './meta/nearmiss.js'],
  ['adsService', NATIVE_APP ? './native/ads-admob.js' : './services/ads.js'],
  ['purchaseService', NATIVE_APP ? './native/purchases-play.js' : './services/purchases.js'],
  ['leaderboardService', './services/leaderboard.js'],
];
const metaPromise = Promise.all(
  META_MODULES.map(([name, path]) =>
    import(path).then(
      (ns) => [name, ns],
      (err) => {
        console.warn(`[VOID RUNNERS] ${path} not available – running without it:`, err && err.message ? err.message : err);
        return [name, null];
      },
    ),
  ),
);

const DEFAULT_SETTINGS = Object.freeze({ music: true, sfx: true, vibration: true, control: 'fixed', showFps: false, autoAbility: false, musicVol: 1, sfxVol: 1, quality: 'auto', stickRight: false, orientation: 'landscape', lang: 'auto', landscapeDefault: true }); // 2.1: landscape by default (meta/profile.js)
const QUALITY_SETTINGS = ['auto', 'max', 'high', 'medium', 'low']; // 2.0.1: + 'max' (render/quality.js MAX)
const DEFAULT_HINTS = Object.freeze({ move: false, portal: false, boss: false, chest: false, death: false });

const LEVELUP_DELAY = 0.18; // s highlight (ring burst) before the cards appear (~23 picks per 3-min run: keep it brisk)
const PICK_GUARD = 0.22; // s after cards (re)appear in which taps are ignored (no accidental double pick)
const BOT_PICK_DELAY = 0.3;
const PORTAL_DELAY = 0.22; // s: the portal-enter flash plays before „NOCH EINE MINUTE?" opens
const BOT_PORTAL_DELAY = 0.7;
const PACT_DELAY = 0.45; // 2.3 D: s – the warden's death, its wage and the fall play before „PAKT DES ABGRUNDS" opens
const BOT_PACT_DELAY = 0.7;
const DEATH_DELAY = 1.0; // s death explosion in slow motion before the results (or the revive offer)
const DEATH_SLOWMO = 0.25;
const EXTRACT_DELAY = 1.0; // s: implosion (0.42 s) + white flash, then the results
const BOT_RESTART_DELAY = 2.5;
// When a screen closes, its fade-out still covers the field for ~0.2 s: time eases back in
// (requestSlowMo ramp) instead of running at full speed under the overlay.
const RESUME_SLOWMO = 0.2; // timeScale right after the last card pick …
const RESUME_RAMP = 0.35; // … back to 1 over this many seconds
const UNPAUSE_SLOWMO = 0.05; // after WEITER / Escape / P / Back / WEITERKÄMPFEN / a revive (also after an auto-pause)
const UNPAUSE_RAMP = 0.8;
// Once a full-screen screen (level-up cards, portal decision, pause, results, shop, settings) has
// covered the canvas this long, the canvas keeps its last frame instead of redrawing a frozen,
// mostly hidden scene on every rAF. 1.5 s > the longest FX already in flight (death burst ≤ 1.4 s).
const COVER_FREEZE = 1.5;
const MENU_FRAME = 1 / 30 - 0.002; // menu backdrop at ~30 fps (every 2nd frame at 60 Hz): saves battery
const MENU_ANCHOR_EVERY = 0.5; // s between lookups of the menu ship anchor ([data-menu-ship])
const MENU_LIVE_EVERY = 1; // s between live menu refreshes (mining amount, countdowns, day change)
const AUTO_POPUP_DELAY = 0.45; // s after entering the menu before an auto popup (login / offer) slides in
const REVIVE_GRACE = 1.5; // s past the offer's countdown before main.js declines it itself
const REVIVE_HP = 0.5; // HP share after a rewarded revive (revivePlayer's default)
const HINT_MOVE_TIME = 0.4; // s of actual movement until the drag hint disappears
const PORTAL_HINT_TEXT = t('Flieg ins Portal – Credits sichern');
const PORTAL_HINT_MS = 7000;
const PORTAL_HINT_MAX = 2; // portals the hint is shown for if the player never flies in
const NAME_MAX = 16; // characters of the leaderboard name
const HOUR_MS = 3600000;
// stage 4
const IDLE_AFTER_MS = 8000; // no input this long: the menu backdrop (or a frozen pause / results canvas) idles …
const IDLE_FPS = 10; // … at this many frame callbacks per second (battery); any input restores it at once
const INTENSITY_EVERY = 0.25; // s between music intensity updates (synth fallback; ≤ 4×/s)
const MENU_INTENSITY = 0.3;
const DAILY_SCORE_EVERY = 0.5; // s between live daily score updates in the HUD (≤ 2×/s)
const RUN_FADE_MS = 340; // menu / results → run: the field fades in from the app background
const MUSIC_RESTART = Object.freeze({ restart: true });
// 2.0 Phase 7 songs that exist only as files (audio.has says whether one can play): the mini-boss
// fight, the golden final portal after the zone boss, the results screen. Each starts at its
// tracks.json start whenever it comes on; the song it interrupted resumes afterwards.
const MINI_SONG = 'mini';
const EXTRACT_SONG = 'extract';
const RESULTS_SONG = 'results';
// s before the zone boss (CONFIG.bosses.zoneAt; 2.2: a relic's own time, zoneBossTime) the boss song is
// decoded ahead (audio.prepare): the switch is then instant and its drop lands under the boss banner
// instead of 0.4–1.7 s late
const BOSS_SONG_LEAD = 10;
const ZONE_BOSS_AT = CONFIG.bosses && Number(CONFIG.bosses.zoneAt) > 0 ? Number(CONFIG.bosses.zoneAt) : 300;
// UI sounds that also vibrate (haptics ignores names it has no pattern for). Not 'tap' (nor open /
// close / toggle): plain presses – tabs, the carousel, arming a price – are frequent, and a buzz on
// every one tires; confirmations, picks, errors and celebrations vibrate.
const HAPTIC_UI = new Set(['pick', 'buy', 'error', 'start', 'claim', 'mission', 'achievement', 'tierUp', 'reward', 'purchase', 'combo']);
const UPDATE_TOAST = t('Update geladen – aktiv beim nächsten Start');
// iPhone / iPad in a Safari tab: WebKit deletes a site's storage (the save and its .bak) after 7 days
// of Safari use without a visit; a Home Screen app is exempt but has its own storage (it starts
// fresh – the tab's save does not move over). Results note, once per profile (homescreenTipDue).
const HOMESCREEN_TIP = t('Tipp: Teilen → „Zum Home-Bildschirm“ – Safari löscht Spielstände nach 7 Tagen ohne Besuch, die App nicht (eigener Spielstand).');
const media = (q) => (typeof matchMedia === 'function' ? matchMedia(q) : null);
// Mouse + keyboard devices also learn about WASD / arrow keys; phones only see the drag hint.
const FINE_MQ = media('(hover: hover) and (pointer: fine)');
const FINE_POINTER = !!(FINE_MQ && FINE_MQ.matches);
const HINT_MOVE_TEXT = FINE_POINTER ? t('Ziehen oder WASD zum Bewegen') : t('Ziehen zum Bewegen');
const HINT_STICK_TEXT = FINE_POINTER ? t('Joystick ziehen oder WASD') : t('Joystick ziehen');
// Phone held sideways (keep in sync with .rotate-hint in css/style.css): the portrait column would
// be narrower than the 320 px UI minimum, so the run pauses and the CSS hint asks to rotate back.
const ROTATE_MQ = media('(orientation: landscape) and (pointer: coarse) and (max-height: 540px)');
// 2.0: with "Ausrichtung: Querformat" the other way round – a touch device held upright (css/style.css
// html.vr-landscape .rotate-hint); the installed app is locked and never shows it – 2.0.2: not even
// while Google's purchase sheet or an ad turns the screen (syncNativeOverlay)
const PORTRAIT_MQ = media('(orientation: portrait) and (pointer: coarse)');
const REDUCED_MOTION_MQ = media('(prefers-reduced-motion: reduce)');

const ADS_CFG = CONFIG.ads || {};
const PRODUCTS_CFG = CONFIG.products || {};
const STARTER_CFG = PRODUCTS_CFG.starter || {};
// „Rechtliches" in the settings (§15.5): full https addresses of the privacy policy and the imprint;
// settings.js shows a row only for a valid https: address (empty in 1.0.0 = no group)
const LEGAL_CFG = CONFIG.legal && typeof CONFIG.legal === 'object' ? CONFIG.legal : {};
// 2.0: in English the privacy policy's English translation (privacy.html; the German one is binding)
const LEGAL_PRIVACY = LANG === 'en' && typeof LEGAL_CFG.privacyUrlEn === 'string' && LEGAL_CFG.privacyUrlEn.trim() ? LEGAL_CFG.privacyUrlEn : LEGAL_CFG.privacyUrl;
const LEGAL = Object.freeze({
  privacyUrl: typeof LEGAL_PRIVACY === 'string' ? LEGAL_PRIVACY.trim() : '',
  imprintUrl: typeof LEGAL_CFG.imprintUrl === 'string' ? LEGAL_CFG.imprintUrl.trim() : '',
});

// ---------------------------------------------------------------------------------------------
// Development hosts (ARCHITECTURE.md §14.1, core/host.js): only there cheats, profile debug keys,
// the debug clock and window.__vr exist. Any other host – and a native app shell – gets the
// release behaviour.

const DEV_HOST = isDevHost(location, window);
// 2.0.1 (the user's phone test, 03.12.2026): the debug build of the app („VOID RUNNERS DEV“, its own
// package and save; Capacitor.DEBUG, as ads-admob.js reads it) gets the debug overlay's cheats and its
// profile keys too – credits for Kernboost 0 … 25 level by level, without a test purchase each. A
// release build is not debuggable (DEBUG false). The DEV app never reaches the leaderboard
// (onlineEndpoint) and has no window.__vr (no console on a phone).
const DEV_BUILD = NATIVE_APP && !!(CAP && CAP.DEBUG === true);
const DEV_CHEATS = DEV_HOST || DEV_BUILD;

// ---------------------------------------------------------------------------------------------
// URL flags

const params = new URLSearchParams(location.search);
const flag = (name) => {
  const v = params.get(name);
  return v !== null && v !== '0' && v !== 'false';
};
const urlSeed = DEV_HOST ? params.get('seed') || null : null;
let debugEnabled = flag('debug'); // release hosts: performance overlay only (debug.js allowCheats)
let botEnabled = DEV_HOST && flag('bot'); // the bot credits runs without playing: dev hosts only
const dprParam = DEV_HOST ? parseFloat(params.get('dpr')) : NaN;
// 2.0.1: 3, not 2 – "Grafik: Maximal" draws at the device's full resolution; Hoch, Mittel and Sparsam
// keep their own caps (render/quality.js), so nothing changes for them
const DPR_CAP = Number.isFinite(dprParam) ? clamp(dprParam, 0.5, 3) : 3;
const botExtractAt = (CONFIG.bot && CONFIG.bot.extractAt) || 3;
// 2.2 C (dev hosts and the DEV app only): the test week – the WOCHE tab shows and plays that week's row of the plan
// (a Monday the plan has: weekPlan), without the date check. Such runs are marked (DEV_WEEK_RUN) and never reach a
// board, whatever the debug switch says. Its start value is ?week=YYYY-MM-DD; the debug key F (debugTestWeek) moves
// it on – the DEV app has neither a URL nor window.__vr. null: the real week, with its date check. Never saved.
let devWeek = DEV_CHEATS && weekPlan(params.get('week')) ? params.get('week') : null;
const DEV_WEEK_RUN = 'devweek-'; // runId prefix of a weekly run the dev tools started (queueOnline keeps it home)

// ---------------------------------------------------------------------------------------------
// Time: every meta call gets now(). The debug clock (D +1 day, N +8 h, __vr.timeShift) shifts it
// on development hosts only; the shift survives a reload of the tab (sessionStorage).

const TIME_SHIFT_KEY = 'voidrunners.debug.timeShift';

function readTimeShift() {
  if (!DEV_CHEATS) return 0;
  try {
    const v = Number(sessionStorage.getItem(TIME_SHIFT_KEY));
    return Number.isFinite(v) ? v : 0;
  } catch {
    return 0;
  }
}

let timeShift = readTimeShift();

function now() {
  return Date.now() + timeShift;
}

function setTimeShift(ms) {
  if (!DEV_CHEATS || !Number.isFinite(ms)) return timeShift;
  timeShift = Math.round(ms);
  try {
    if (timeShift) sessionStorage.setItem(TIME_SHIFT_KEY, String(timeShift));
    else sessionStorage.removeItem(TIME_SHIFT_KEY);
  } catch {
    // no session storage: the shift lasts until the reload
  }
  return timeShift;
}

/** Subscribes to MediaQueryList changes (Safari < 14 only has addListener). */
function onMediaChange(mq, fn) {
  if (!mq) return;
  if (typeof mq.addEventListener === 'function') mq.addEventListener('change', fn);
  else if (typeof mq.addListener === 'function') mq.addListener(fn);
}

function sanitizeSetting(key, value) {
  // 'follow' (the pre-1.0 default) and anything unknown become the fixed stick
  if (key === 'control') return CONTROL_MODES.includes(value) ? value : 'fixed';
  if (key === 'musicVol' || key === 'sfxVol') return volumeSetting(value); // 2.0 Phase 7 sliders
  if (key === 'quality') return QUALITY_SETTINGS.includes(value) ? value : 'auto'; // 2.0 Phase 8
  if (key === 'orientation') return value === 'portrait' ? 'portrait' : 'landscape'; // 2.0: Ausrichtung; 2.1: landscape is the default
  if (key === 'lang') return value === 'de' || value === 'en' ? value : 'auto'; // 2.0: Sprache
  return value === true;
}

/** A volume slider value: 0..1 in steps of 0.05, anything else full volume (like profile.js volumeOf). */
function volumeSetting(v) {
  const n = Number(v);
  return typeof v === 'number' && Number.isFinite(n) ? Math.min(1, Math.max(0, Math.round(n * 20) / 20)) : 1;
}

function isObj(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

const pad2 = (n) => (n < 10 ? `0${n}` : String(n));

// ---------------------------------------------------------------------------------------------
// DOM + state

const app = document.getElementById('app');
const canvas = document.getElementById('game');
const uiRoot = document.getElementById('ui');
const debugRoot = document.getElementById('debug');
const rotateBack = document.querySelector('.rotate-hint-back'); // 2.0: the landscape rotate hint's way back

const meta = {};
for (const [name] of META_MODULES) meta[name] = null;
let store = null;
let profile = null;
let saveErrorShown = false;

// stage-3 services (null = not available: their features are switched off)
let ads = null;
let purchases = null;
let leaderboard = null;
// 2.0 global online leaderboard (see initOnline)
let onlineBoard = null;
let onlineTimer = 0;
let lbRank = null; // own all-time rank for the hub tile
// The tile's rank is kept on the device for LB_RANK_FRESH_MS: a start asks the server only after that
// (every own-rank answer counts the board – the free plan's daily reads); a run's new best brings it anyway.
const LB_RANK_KEY = 'voidrunners.lbRank';
const LB_RANK_FRESH_MS = 6 * 3600000;
let lbSuggestion = '';
let lbRegistered = false; // the account as last seen: a 401 turns it off (setOnlineIdentity)
let lbHeldRank = 0; // a new rank that arrived during a run: its toast waits for the results or the menu
let lbHeldAbyss = 0; // 2.2 A: the same for a new rank on the ABGRUND board
let lbHeldTimer = 0;
const lbWaiting = []; // runs credited at the start before the board exists (creditPendingDeath, bookLostRun)
const lbView = { board: 'alltime', loaded: null, entries: [], me: null, meBy: {}, loading: false, error: null, seq: 0 }; // meBy: the own row last seen per board
// purchases.getProducts(): the store's prices for the shop (PREMIUM, SKINS), the starter offer card and the pass
// sheet – through storeProducts(), the app never shows a guessed one
let productsCache = null;
let productsAsk = null; // 2.0 audit: the getProducts request in flight – one at a time (refreshProducts)
// 2.0 audit: a list without a price is asked for again at most this often (refreshMissingPrices)
const PRICE_RETRY_MS = 10000;
let priceRetryAt = -Infinity; // performance.now() of the last such ask

let scene = 'boot'; // 'boot' | 'menu' | 'run' | 'results'
let world = null;
// 'menu' | 'play' | 'levelupWait' | 'levelup' | 'portalWait' | 'portal' | 'pactWait' | 'pact' (2.3 D) | 'end' | 'revive'
// | 'reviveAd' | 'results' | 'interstitial'
let phase = 'boot';
let phaseT = 0;
let ended = null; // { world, revives, summary, reward, notes } of the ended run: credited + saved once (commitRun)
let paused = false;
let pauseWanted = false; // auto-pause requested while a screen was open; applied on return to play
let softHold = false; // the focus is elsewhere for a moment (lifecycle hold): the sim waits, no pause panel
let restoredNote = null; // runId of a run continued from its snapshot: its first pause says so
let pendingAbility = 0; // 2.0 Phase 5: ability id 1…3 the next simulation step uses (0 = none)
let coveredT = 0; // s a full-screen screen has covered the canvas (see COVER_FREEZE)
let backGuard = false; // a same-document history entry absorbs the next Back (see armBackGuard)
let hintActive = false;
let hintMoveT = 0;
let portalHintActive = false;
let portalHintShows = 0;
let slowScale = 1;
let slowT = 0;
let slowDur = 0;
let runCounter = 0;
let shopOpen = false;
let settingsOpen = false;
let menuAcc = 0;
let menuDirty = true;
let menuAnchorAcc = MENU_ANCHOR_EVERY;
const menuView = { palette: null, shipColor: '#3ef6ff', trailColor: '#3ef6ff', accent: '#3ef6ff', calm: false, fx: null };
const botOut = { mx: 0, my: 0 };
// stage 3
let firstLaunch = false; // this session started with runs === 0 (instant first run, no login popup)
let firstLaunchDay = null; // local day of that start: a new day ends the grace
let lastLocalDay = null; // local day of the last day check (day change → bookkeeping + login popup)
let lastUtcDay = null; // UTC day of the last day check (daily challenge, pass season)
let loginPopupDay = null; // local day the login popup was shown automatically (once per day and session)
let popup = null; // open stage-3 sheet: 'daily' | 'missions' | 'login' | 'pass' | 'collection' | 'mastery' | 'relics' | 'achievements' | 'offer'
let popupTracked = false; // ui.isOpen(popup) confirmed the sheet at least once (then it is polled)
let popupCheckT = -1; // s until the auto popup check after entering the menu (−1 = none pending)
let menuAfterAd = false; // this menu visit came straight from an interstitial: no paid offer on top of the ad (§14.1)
let autoSheetShown = false; // 2.2: this menu visit already had a sheet that opened by itself (at most one, maybeAutoPopup)
let missionsShownDay = null; // local day whose missions the open missions sheet shows (a swap acts on what is shown)
let dailyShownDay = null; // UTC day whose challenge the open daily sheet shows (SPIELEN starts what is shown)
let loadIssue = false; // the save loaded from the backup or with errors (a rollback: purchases are re-checked)
let menuLiveAcc = 0;
let overlayDepth = 0; // ad / purchase overlays open: the game stands still
let reviveOffer = false; // the dead run waits for the revive decision (no credit yet)
let reviveToken = 0; // bumped whenever a pending revive offer / ad becomes stale
let reviveHeld = false; // the revive offer's countdown waits while the focus is elsewhere (syncReviveHold)
let adReviveUsed = false; // the rewarded revive of this run is spent
let runIsDaily = false; // the current run is a daily challenge attempt (NOCHMAL / NEUSTART repeat it)
let runWeekly = null; // 2.2 C: the current run is a weekly attempt – { week, dev } (NOCHMAL / NEUSTART repeat that week)
let runAbyss = null; // 2.2 A: the current run is an abyss run – { dev } (also one continued from its snapshot)
let weeklyShownWeek = null; // 2.2 C: the week the open DAILY window's WOCHE tab shows (SPIELEN starts what is shown)
let adBusy = false; // a rewarded reroll / double ad is in flight
let purchaseBusy = false;
let purchaseText = ''; // feedback of the last purchase applied (toast outside the shop / pass screens)
let pendingPassSeason = 0; // season of a premium pass purchase in flight
const adLog = []; // dev hosts: every ad request with its outcome (browser tests read it via __vr.adLog)
let adClosed = null; // { kind, result } the ad service reported when its overlay closed (onClose, synchronous)
let adSilent = false; // a native ad (AdMob) is on screen: the game makes no sound until it closes (silenceForAd)
// stage 4
let audio = null; // services/audio.js (null until the module arrived, or when it is missing)
let haptics = null; // services/haptics.js
let hapticsOn = false; // the enabled value haptics has (vibration setting; see syncHaptics)
let pwa = null; // core/pwa.js
let musicWant = null; // the song main.js asked audio.music() for ('menu' | zone song | 'boss' | null)
let duckOn = false;
let lastIntensity = -1;
let intensityAcc = 0;
let musicPrimed = false; // menu + selected zone song prefetched (only once music is on)
let bossSongReady = false; // this run already asked audio to decode the boss song ahead (prepare)
let abyssSongGate = 0; // 2.2 A: the depth boss (its block) whose song this abyss run decoded ahead
let abyssAlarmGate = 0; // 2.3 A: the block whose warden alarm sounded in this run (syncAbyssAudio)
let heartT = 0; // 2.3 A: s to the next heartbeat while the HP are low in the abyss
let musicDepthSent = -1; // 2.3 A: the depth audio.setMusicDepth was told last (-1: none – the music open)
let nativeSoundOn = false; // 2.0.1: the app unlocked its sound without a gesture (startAppSound)
let dailySongDay = null; // UTC day whose daily challenge song was prefetched
let dailyScoreAcc = 0;
let audioHealAcc = 0;
let lastDailyScore; // last value sent to ui.hud.setDailyScore (undefined = nothing sent this run)
let lastInputAt = typeof performance !== 'undefined' ? performance.now() : 0;
let idle = false; // loop throttled to IDLE_FPS (nothing moves, nobody touches)
let updatePending = false; // a new version is installed and waits: announced once in the menu

// ---------------------------------------------------------------------------------------------
// errors

const errorCounts = new Map();
let debug = null;

function firstLine(s) {
  const i = s.indexOf('\n');
  return i === -1 ? s : s.slice(0, i);
}

/** Logs (throttled) and, in debug mode, shows an error on screen. Used by the loop as well. */
function reportError(err, where = 'error') {
  const msg = err && err.stack ? String(err.stack) : String(err && err.message ? err.message : err);
  const key = msg.slice(0, 200);
  const n = (errorCounts.get(key) || 0) + 1;
  errorCounts.set(key, n);
  if (n <= 3) console.error(`[VOID RUNNERS] ${where}:`, err);
  if (n === 1 && debug) debug.showError(`${where}: ${firstLine(msg)}`);
}

window.addEventListener('error', (e) => {
  if (!debug || !debugEnabled) return;
  const file = e.filename ? ` (${e.filename.split('/').pop()}:${e.lineno})` : '';
  debug.showError(`${e.message || t('Fehler')}${file}`);
});
window.addEventListener('unhandledrejection', (e) => {
  if (!debug || !debugEnabled) return;
  const r = e.reason;
  debug.showError(`Promise: ${r && r.message ? r.message : r}`);
});

/** Runs fn, reporting (not throwing) an error: used on promise paths and for optional UI calls. */
function safe(fn, where) {
  try {
    return fn();
  } catch (err) {
    reportError(err, where);
    return undefined;
  }
}

// Stage 4: the gesture listener (onGesture: audio.unlock + activity, see the sound section below)
// comes first of all window listeners – a capture listener registered later (the overlay key guard
// below, the UI's screens) stops the keys it handles, and those must still unlock audio and wake
// an idle screen. Passive: it never changes what the gesture does.
const PASSIVE_CAPTURE = { capture: true, passive: true };
for (const type of ['pointerdown', 'touchend', 'keydown']) window.addEventListener(type, onGesture, PASSIVE_CAPTURE);
window.addEventListener('pointermove', onPointerActivity, PASSIVE_CAPTURE);
window.addEventListener('wheel', noteInput, PASSIVE_CAPTURE);

// While an ad or purchase overlay is open, keys must not reach the game or the screens below it
// (Enter would press NOCHMAL under the „Credits verdoppeln" ad). The services bring their own key
// guards, but they are created after the meta layer arrives – after createUI() – so their capture
// listeners would run after the UI's. This one is registered before createUI() and does the job
// for them: nothing propagates, Escape closes the overlay (like its ✕ / ABBRECHEN), and a key
// aimed below the overlay loses its default action; a focused overlay button keeps its native
// Enter / Space activation.
window.addEventListener(
  'keydown',
  (e) => {
    if (overlayDepth <= 0) return;
    e.stopImmediatePropagation();
    if (e.key === 'Escape' || e.key === 'Esc') {
      e.preventDefault();
      if (!e.repeat) closeOverlay();
      return;
    }
    const t = e.target;
    const inOverlay = !!t && t !== document.body && t !== document.documentElement && !app.contains(t);
    if (!inOverlay) e.preventDefault();
  },
  true,
);

// ---------------------------------------------------------------------------------------------
// UI adapter: binds the contract (ARCHITECTURE.md §8, §13.5, §14.7) once and fills gaps with
// no-ops, so a missing method can never break the game loop. ui.has(name) tells whether a screen
// exists; optional extras (hide* of the stage-3 sheets, update*, isOpen, back) are called through
// ui.call(name, …) only when present.

const OPTIONAL_UI = new Set(['hideSettings']);
const STAGE3_UI = ['showDaily', 'showMissions', 'showLogin', 'showCollection', 'showMastery', 'showRelics', 'showAchievements', 'showPass', 'updatePass', 'showOffer', 'showRevive', 'updateResults', 'showRanking'];

function adaptUI(raw) {
  const r = raw || {};
  const hud = r.hud || {};
  const missing = [];
  const noop = () => {};
  const bind = (obj, name, label, fallback) => {
    if (typeof obj[name] === 'function') return obj[name].bind(obj);
    if (!OPTIONAL_UI.has(label)) missing.push(label);
    return fallback;
  };
  const method = (name, fallback = noop) => bind(r, name, name, fallback);
  const adapted = {
    raw: r,
    has: (name) => typeof r[name] === 'function',
    /** Optional UI method: called when present (errors reported), else undefined. */
    call: (name, ...args) => (typeof r[name] === 'function' ? safe(() => r[name](...args), `ui.${name}`) : undefined),
    hud: {
      show: bind(hud, 'show', 'hud.show', noop),
      hide: bind(hud, 'hide', 'hud.hide', noop),
      update: bind(hud, 'update', 'hud.update', noop),
      // stage 4 (optional): live daily score chip – null when the UI has none
      setDailyScore: typeof hud.setDailyScore === 'function' ? hud.setDailyScore.bind(hud) : null,
    },
    showLevelUp: method('showLevelUp'),
    hideLevelUp: method('hideLevelUp'),
    showResults: method('showResults'),
    hideResults: method('hideResults'),
    showPause: method('showPause'),
    hidePause: method('hidePause'),
    showHint: method('showHint'),
    hideHint: method('hideHint'),
    toast: method('toast'),
    isBlocking: method('isBlocking', () => false),
    // stage 2
    showMenu: method('showMenu'),
    updateMenu: method('updateMenu'),
    hideMenu: method('hideMenu'),
    showShop: method('showShop'),
    updateShop: method('updateShop'),
    hideShop: method('hideShop'),
    showSettings: method('showSettings'),
    hideSettings: method('hideSettings'),
    showPortal: method('showPortal'),
    hidePortal: method('hidePortal'),
    showBossBanner: method('showBossBanner'),
  };
  // stage 3 (§14.7): their features switch off while the UI lacks them
  const missing3 = [];
  for (const name of STAGE3_UI) {
    if (typeof r[name] === 'function') adapted[name] = r[name].bind(r);
    else {
      missing3.push(name);
      adapted[name] = noop;
    }
  }
  if (missing.length) console.warn(`[VOID RUNNERS] UI contract incomplete: ${missing.join(', ')}`);
  if (missing3.length) console.warn(`[VOID RUNNERS] UI stage 3 incomplete (features off): ${missing3.join(', ')}`);
  return adapted;
}

// ---------------------------------------------------------------------------------------------
// layers

const renderer = createRenderer(canvas, { config: CONFIG });

// --- 2.0 Phase 8: quality levels (render/quality.js) -----------------------------------------------
// Auto steps down when a run cannot hold 48 fps and up again after three smooth runs; the level and
// the count stay per device (localStorage, not the profile – it is the device, not the player).
// Settings → „Grafik" fixes a level instead. The level caps the DPR (layout), the particle budget
// and flash size (fx) and the background motes (renderer). A dev host's ?dpr= wins over the cap.
const QUALITY_KEY = 'voidrunners.quality';
const SPRITE_BUDGET = 96 * 1048576; // bytes of sprite cache before a run end rebuilds it (high DPR, every skin and boss seen)
const CAPPED_MS = 86400000; // 2.0.1: a frame-rate cap found by Auto is kept this long (Low Power Mode is often left on)
function loadQuality() {
  try {
    const v = JSON.parse(localStorage.getItem(QUALITY_KEY) || 'null');
    const lv = v && typeof v.level === 'string' ? levelOf(v.level) : -1;
    const at = v && typeof v.cappedAt === 'number' ? v.cappedAt : 0;
    const age = Date.now() - at;
    return { level: lv < 0 ? 0 : lv, smoothRuns: v && Number.isInteger(v.smoothRuns) ? v.smoothRuns : 0, capped: at > 0 && age >= 0 && age < CAPPED_MS, cappedAt: at };
  } catch {
    return { level: 0, smoothRuns: 0, capped: false, cappedAt: 0 };
  }
}
const qualitySaved = loadQuality();
const quality = createQuality(qualitySaved);
let qualityCappedAt = qualitySaved.capped ? qualitySaved.cappedAt : 0; // when Auto last found a cap (kept CAPPED_MS)
let qualityFrameAt = 0;
let qualityApplied = false;
let qualityMax = false; // 2.0.1: "Grafik: Maximal" chosen – the governor rests (auto off), MAX applies
/** The render parameters in force: MAX when chosen, else the governor's level. */
function qualityParams() {
  return qualityMax ? QUALITY_MAX : quality.params;
}
function persistQuality() {
  if (!quality.auto) return; // a fixed „Grafik" choice never overwrites what Auto found for this device
  try {
    const st = quality.state();
    // 2.0.1: keep, not the level on screen – a step down on trial (a steady 30 Hz could be a cap) is never saved;
    // a cap found now is kept a day from its first finding (the next sessions skip the trials)
    if (st.capped && !qualityCappedAt) qualityCappedAt = Date.now();
    const rec = { level: st.keep, smoothRuns: st.smoothRuns };
    if (st.capped && qualityCappedAt) rec.cappedAt = qualityCappedAt;
    localStorage.setItem(QUALITY_KEY, JSON.stringify(rec));
  } catch {
    // storage blocked: the device starts on high next time
  }
}
const input = createInput(canvas, { mode: DEFAULT_SETTINGS.control });

const loop = createLoop({ step, frame, onError: reportError });

const fx = createFx({
  sprites: renderer.sprites,
  camera: renderer.camera,
  config: CONFIG,
  onHitStop: (s) => loop.hitStop(s),
  onSlowMo: requestSlowMo,
  reducedMotion: !!(REDUCED_MOTION_MQ && REDUCED_MOTION_MQ.matches),
});
renderer.setReducedMotion(!!(REDUCED_MOTION_MQ && REDUCED_MOTION_MQ.matches));
onMediaChange(REDUCED_MOTION_MQ, () => {
  if (typeof fx.setReducedMotion === 'function') fx.setReducedMotion(REDUCED_MOTION_MQ.matches);
  renderer.setReducedMotion(REDUCED_MOTION_MQ.matches);
  syncMenuView(); // calmer menu drift
});

const createUI = uiModule.createUI || (uiModule.default && uiModule.default.createUI) || uiModule.default;
let rawUI = null;
try {
  // `config` is an optional extra of the UI implementation: it skips its lazy config import.
  // stage 4: onSfx(name, arg) – the UI's own sounds (taps, picks, count ticks, combo milestones …)
  rawUI = typeof createUI === 'function' ? createUI(uiRoot, { onPause: () => openPause(), config: CONFIG, onSfx: playUiSound, onAbility: (id) => requestAbility(id) }) : null;
  if (!rawUI) console.warn('[VOID RUNNERS] createUI missing – running without UI');
} catch (err) {
  reportError(err, 'createUI');
}
const ui = adaptUI(rawUI);

// Cheats bound to the current world: __vr.cheats.killAll() and __vr.cheats.killAll(world) both work.
// Development hosts and the DEV app only (§14.1).
const cheats = {};
if (DEV_CHEATS) {
  for (const name of Object.keys(cheatsModule)) {
    const fn = cheatsModule[name];
    if (typeof fn !== 'function') continue;
    cheats[name] = (...args) => {
      const first = args[0];
      if (first && typeof first === 'object' && 'player' in first && 'enemies' in first) return fn(...args);
      return fn(world, ...args);
    };
  }
}

debug = createDebug(debugRoot, {
  loop,
  cheats: DEV_CHEATS ? cheatsModule : {},
  allowCheats: DEV_CHEATS, // release hosts and the store app: read-only performance overlay
  getWorld: () => (scene === 'run' ? world : null),
  getParticles: () => fx.particleCount,
  isBot: () => botEnabled,
  onToggleBot: () => {
    botEnabled = DEV_CHEATS && !botEnabled;
    input.reset();
    return botEnabled;
  },
  onAddCredits: addProfileCredits,
  onTimeShift: debugTimeShift,
  onPassXp: debugPassXp,
  inRun: () => scene === 'run',
  // stage 4
  onCombo: (n) => debugCombo(n),
  onMaxUpgrades: () => debugMaxUpgrades(),
  onUpdatePrompt: () => debugUpdatePrompt(), // 2.2: Z – the update prompt's look (no Play behind it)
  onRelic: () => debugRelic(), // 2.2: I – a test relic for the next runs (never saved, no unlock needed)
  onTestWeek: () => debugTestWeek(), // 2.2 C: F – a test week of the plan for the WOCHE tab (never saved, never online)
  onAbyss: () => debugAbyss(), // 2.2 A: 0 – +1 depth in an abyss run (a test run from then on), in the menu the test unlock
  // phase 1 (2.0): the lifecycle diagnosis (read-only, also in the store app)
  getLog: () => lifeReport(),
});
debug.setEnabled(debugEnabled);

// ---------------------------------------------------------------------------------------------
// stage 4: sound + haptics (§15.1) and the PWA glue (§15.3), loaded like the meta layer – a
// missing or broken module only switches its feature off, it never blocks the boot.

function warnModule(path, err) {
  console.warn(`[VOID RUNNERS] ${path} not available – running without it:`, err && err.message ? err.message : err);
  return null;
}

function settingsNow() {
  return profile && profile.settings ? profile.settings : DEFAULT_SETTINGS;
}

/** Calls an optional audio method (rare calls only: the rest arguments allocate). */
function audioCall(name, ...args) {
  if (audio === null || typeof audio[name] !== 'function') return undefined;
  try {
    return audio[name](...args);
  } catch (err) {
    reportError(err, `audio.${name}`);
    return undefined;
  }
}

function initAudio(ns) {
  const create = ns && typeof ns.createAudio === 'function' ? ns.createAudio : null;
  if (!create || audio !== null) return;
  const s = settingsNow();
  try {
    audio = create({ settings: { music: s.music !== false, sfx: s.sfx !== false, musicVolume: volumeSetting(s.musicVol), sfxVolume: volumeSetting(s.sfxVol) } }) || null;
  } catch (err) {
    reportError(err, 'createAudio');
    audio = null;
  }
  if (audio === null) return;
  // 2.0.1: created on a hidden page (the app's cold start switched away at once, a locked screen, a
  // background tab): the lifecycle reports changes only, so no leaveApp suspend reached the service –
  // it sleeps like a hidden app (no song, no running context in the background) until onReturn
  if (document.hidden) audioCall('suspend');
  applyAudioSettings(s);
  // a gesture before the module arrived: unlock now (sticky activation; else the next gesture does)
  if (navigator.userActivation && navigator.userActivation.hasBeenActive) audioCall('unlock');
  primeMusic();
  const want = desiredTrack();
  musicWant = null;
  if (want) setMusic(want, scene === 'run'); // a run that is already on begins its song at the start
}

function initHaptics(ns) {
  const create = ns && typeof ns.createHaptics === 'function' ? ns.createHaptics : null;
  if (!create || haptics !== null) return;
  const on = settingsNow().vibration !== false;
  try {
    haptics = create({ enabled: on }) || null;
  } catch (err) {
    reportError(err, 'createHaptics');
    haptics = null;
  }
  hapticsOn = haptics !== null && on;
}

/**
 * Vibration setting → haptics.setEnabled, only on a change (hapticsOn also spares the per-frame
 * consume while it is off). Before the page's first gesture the service sends nothing itself –
 * browsers block vibration then and Chrome logs every blocked call.
 */
function syncHaptics() {
  if (haptics === null || typeof haptics.setEnabled !== 'function') return;
  const want = settingsNow().vibration !== false;
  if (want === hapticsOn) return;
  hapticsOn = want;
  safe(() => haptics.setEnabled(want), 'haptics.setEnabled');
}

import('./services/audio.js').then(initAudio, (err) => warnModule('./services/audio.js', err)).catch((err) => reportError(err, 'audio'));
import('./services/haptics.js').then(initHaptics, (err) => warnModule('./services/haptics.js', err)).catch((err) => reportError(err, 'haptics'));
// The app vibrates through @capacitor/haptics: navigator.vibrate is replaced once the plugins are
// loaded (haptics.js looks the function up on every pulse, so the order does not matter).
// The same plugins carry the activity's pause / resume into the lifecycle and the app's own
// VrSystem plugin (nativeCall).
let nativePlugins = null;
if (NATIVE_APP) {
  import('./native/native.js')
    .then((m) =>
      m.loadPlugins().then((p) => {
        nativePlugins = p;
        // 2.0: the lock from the settings (the app also opens in it: MainActivity). 2.1: only once the profile
        // is loaded – before that the settings are the defaults, and locking to those would turn the app of a
        // player with the other choice and turn it back at every start (boot's applySettings() follows with
        // the real choice, and by then the plugins are here)
        if (profile) applyOrientation();
        m.installNativeVibrate(p);
        m.bindNativeLifecycle(p, life);
        initPlayCore(p); // 2.2: Google Play's update prompt and review (PLAN-2.2.md E, G)
      }),
    )
    .catch((err) => warnModule('./native/plugins.js', err));
}

/** Calls the app's own native plugin (android: VrSystemPlugin); nothing happens on the web. */
function nativeCall(name, args) {
  const sys = nativePlugins && nativePlugins.VrSystem;
  if (!sys || typeof sys[name] !== 'function') return;
  Promise.resolve()
    .then(() => sys[name](args))
    .catch((err) => console.warn('[VOID RUNNERS] native ' + name + ':', err && err.message ? err.message : err));
}
const pwaPromise = import('./core/pwa.js').then(
  (ns) => {
    pwa = ns || null;
    if (pwa && typeof pwa.onFullscreenChange === 'function') {
      pwa.onFullscreenChange(() => {
        if (settingsOpen) showSettingsScreen(); // the „Vollbild" row follows (also Esc / system Back)
      });
    }
    return pwa;
  },
  (err) => warnModule('./core/pwa.js', err),
);

/** Music, sound effects and vibration as set (live from applySettings). */
function applyAudioSettings(s) {
  if (audio !== null) {
    audioCall('setMusicEnabled', s.music !== false);
    audioCall('setSfxEnabled', s.sfx !== false);
    audioCall('setMusicVolume', volumeSetting(s.musicVol)); // 2.0 Phase 7 sliders
    audioCall('setSfxVolume', volumeSetting(s.sfxVol));
    startAppSound(); // 2.0.1: the app's sound at boot – after the four settings above (no blip)
    if (s.music !== false) {
      // music on (again, or a late audio module): what was not fetched while it was off; the boss
      // song is decoded ahead again if it is due (audio.prepare ignores a repeat and the playing song)
      primeMusic();
      if (scene === 'run') {
        prefetchRunSongs(world);
        bossSongReady = false;
      }
    }
  }
  syncHaptics();
}

/**
 * 2.0.1: the Android app's WebView plays sound without a gesture (Capacitor turns off
 * mediaPlaybackRequiresUserGesture): its sound starts with the boot instead of the first finger lift
 * (the instant first run was silent while the thumb steered). Once, and only
 *  - with the saved settings applied (store: the save is loaded – with the defaults a player who
 *    switched the music off would hear a blip of it; applyAudioSettings calls this after them),
 *  - on a visible page: a cold start switched away at once (or behind a locked screen) keeps loading
 *    in the background, where the unlock started the run's song unseen or kept a silent context
 *    running (battery) – the first return to the front starts the sound instead (onReturn),
 *  - while no native ad plays its own sound (silenceForAd: the unlock would resume the game under it).
 * Gestures still unlock as before (onGesture: the web, and a WebView that wants one after all).
 */
function startAppSound() {
  if (!NATIVE_APP || nativeSoundOn || audio === null || store === null || document.hidden || adSilent) return;
  nativeSoundOn = true;
  audioCall('unlock');
}

/** UI sounds (createUI's onSfx) and the engine's own ('reward', 'purchase'); tactile ones vibrate too. */
function playUiSound(name, arg) {
  if (typeof name !== 'string' || !name) return;
  if (audio !== null && typeof audio.ui === 'function') {
    try {
      audio.ui(name, arg);
    } catch (err) {
      reportError(err, 'audio.ui');
    }
  }
  if (hapticsOn && HAPTIC_UI.has(name) && typeof haptics.pulse === 'function') {
    try {
      haptics.pulse(name);
    } catch (err) {
      reportError(err, 'haptics.pulse');
    }
  }
}

function zoneSongOf(index) {
  const zones = Array.isArray(CONFIG.zones) ? CONFIG.zones : [];
  const z = zones[clamp(index | 0, 0, Math.max(0, zones.length - 1))];
  return (z && typeof z.music === 'string' && z.music) || 'zone1';
}

function zoneSong(w) {
  if (w && isObj(w.abyss)) return abyssSongOf(w.abyss.depth); // 2.2 A: the depth's song (2.3 A: its own)
  const z = w && w.zone;
  return z && typeof z.music === 'string' && z.music ? z.music : zoneSongOf(w ? w.zoneIndex : 0);
}

/**
 * 2.3 A: the abyss's own song at `depth` as configured – CONFIG.abyss.music[i] from depth i × musicDepths + 1 on, the
 * last one stays (depths 1–10, 11–20, from 21) – for downloads; abyssSongOf says what plays. Without the list the 2.2
 * songs (abyssFallbackSong).
 */
function abyssSongName(depth) {
  const A = isObj(CONFIG.abyss) ? CONFIG.abyss : {};
  const list = Array.isArray(A.music) ? A.music.filter((m) => typeof m === 'string' && m) : [];
  if (!list.length) return abyssFallbackSong(depth);
  const per = Number(A.musicDepths) > 0 ? Number(A.musicDepths) : 10;
  return list[Math.min(list.length - 1, Math.floor((Math.max(1, depth | 0) - 1) / per))];
}

/** 2.3 A: the abyss song that plays at `depth` – its own when audio can play it, else the 2.2 song of the block. */
function abyssSongOf(depth) {
  const t = abyssSongName(depth);
  return songAvailable(t) ? t : abyssFallbackSong(depth);
}

/**
 * 2.2 A, since 2.3 A the stand-in: one zone song per block of depths, in turn (CONFIG.abyss.fallbackMusic; depths 1–5 the
 * first, 6–10 the second, …) – its own zone's song (CONFIG.abyss.zone.music) when the list is missing. The zone songs
 * always play (a synth song stands in for a missing file).
 */
function abyssFallbackSong(depth) {
  const A = isObj(CONFIG.abyss) ? CONFIG.abyss : {};
  const list = Array.isArray(A.fallbackMusic) ? A.fallbackMusic.filter((m) => typeof m === 'string' && m) : [];
  const block = Number(A.block) > 0 ? Number(A.block) : 5;
  const b = Math.max(0, Math.ceil(Math.max(1, depth | 0) / block) - 1);
  if (list.length) return list[b % list.length];
  return isObj(A.zone) && typeof A.zone.music === 'string' && A.zone.music ? A.zone.music : zoneSongOf(3);
}

/**
 * The song of block `gate`'s depth boss as configured – 2.3 A: the warden song (CONFIG.abyss.wardenMusic; zoneBossSong
 * plays the shared 'boss' song while it cannot play); without it, as in 2.2, the boss song of the zone whose boss it is
 * (TEMPEST's 'boss4'), else 'boss'.
 */
function abyssBossSongName(gate) {
  const A = isObj(CONFIG.abyss) ? CONFIG.abyss : {};
  if (typeof A.wardenMusic === 'string' && A.wardenMusic) return A.wardenMusic;
  const list = Array.isArray(A.bosses) ? A.bosses : [];
  const type = list.length && gate >= 1 ? list[(gate - 1) % list.length] : null;
  const zones = Array.isArray(CONFIG.zones) ? CONFIG.zones : [];
  const z = type ? zones.find((x) => isObj(x) && x.boss === type) : null;
  return z && typeof z.bossMusic === 'string' && z.bossMusic ? z.bossMusic : 'boss';
}

/** 2.2 A: the block whose depth boss comes next – the open gate's, else the one the current depth belongs to. */
function abyssGateOf(ab) {
  if (ab.gate > 0) return ab.gate | 0;
  const block = isObj(CONFIG.abyss) && Number(CONFIG.abyss.block) > 0 ? Number(CONFIG.abyss.block) : 5;
  return Math.ceil(Math.max(1, ab.depth | 0) / block);
}

/**
 * 2.3 S1/B: the abyss clock (ab.clock) at which depth `d` starts – game/abyss.js depthStart (CONFIG.abyss.every s a
 * depth, CONFIG.abyss.fast.every from depth fast.from: the same clock as the server's abyssMinTime). Depth d ends at
 * abyssDepthStart(d + 1).
 */
function abyssDepthStart(d) {
  return sim.depthStart(d);
}

/** Can audio play this song (2.0: the file-only songs need their file)? Direct call: syncAudio asks per frame. */
function songAvailable(track) {
  if (audio === null || typeof audio.has !== 'function') return false;
  try {
    return audio.has(track) === true;
  } catch (err) {
    reportError(err, 'audio.has');
    return false;
  }
}

/** The zone boss's song as configured (CONFIG.zones[].bossMusic, 2.0 TEMPEST 'boss4'; default 'boss') – for downloads. */
function zoneBossSongName(w) {
  if (w && isObj(w.abyss)) return abyssBossSongName(abyssGateOf(w.abyss)); // 2.2 A: each depth boss its zone's song
  const z = w && w.zone;
  return z && typeof z.bossMusic === 'string' && z.bossMusic ? z.bossMusic : 'boss';
}

/** The zone boss's song that plays: its own when it can, else the shared 'boss' song. */
function zoneBossSong(w) {
  const t = zoneBossSongName(w);
  return t === 'boss' || songAvailable(t) ? t : 'boss';
}

/** The run's other songs download in the background (mini-boss at 2:00 first, then the zone boss, …). */
function prefetchRunSongs(w) {
  prefetchSong(MINI_SONG);
  prefetchSong(zoneBossSongName(w));
  prefetchSong(EXTRACT_SONG);
  prefetchSong(RESULTS_SONG);
  if (w && isObj(w.abyss)) prefetchAbyssBlock(w); // 2.2 A: and the next block's song
}

/**
 * 2.2 A: the song of the block after the current one (it starts with the depth boss's kill) – at the run's start and
 * each new block; 2.3 A: the configured song (abyssSongName), mostly the one playing already.
 */
function prefetchAbyssBlock(w) {
  const block = isObj(CONFIG.abyss) && Number(CONFIG.abyss.block) > 0 ? Number(CONFIG.abyss.block) : 5;
  const ab = w.abyss;
  prefetchSong(abyssSongName(abyssGateOf(ab) * block + 1));
  prefetchSong(abyssBossSongName(abyssGateOf(ab)));
}

/** A zone boss lives (bossState.zoneAlive – readable sim state, §5.2; the boss bar as a fallback). */
function zoneBossAlive(w) {
  const bs = w.bossState;
  if (bs && typeof bs.zoneAlive === 'boolean') return bs.zoneAlive;
  return !!(w.bossBar && w.bossBar.kind === 2);
}

/** The song the current scene wants (see the header: menu, results, run zone / boss / mini / extract song). */
function desiredTrack() {
  if (scene === 'menu') return 'menu';
  if (scene === 'results') return songAvailable(RESULTS_SONG) ? RESULTS_SONG : 'menu';
  if (scene === 'run' && world) {
    // the death / extraction FX and the revive offer keep what is playing (no switch mid-explosion)
    if (phase === 'end' || phase === 'revive' || phase === 'reviveAd') return musicWant;
    if (zoneBossAlive(world)) return zoneBossSong(world);
    // 2.0 Phase 7: a mini-boss brings its own song, the golden final portal the extraction song
    const bb = world.bossBar;
    if (bb && bb.kind === 1 && songAvailable(MINI_SONG)) return MINI_SONG;
    const pt = world.portal;
    if (pt && pt.final === true && songAvailable(EXTRACT_SONG)) return EXTRACT_SONG;
    return zoneSong(world);
  }
  return musicWant;
}

/** 2.0: the mini-boss, final-portal and results songs start at their beginning each time they come on. */
function startsFresh(track) {
  return track === MINI_SONG || track === EXTRACT_SONG || track === RESULTS_SONG;
}

/**
 * Asks audio for a song. restart: from the song's start (run start, zone boss) – also when that song
 * is the one playing (NOCHMAL, NEUSTART, a second zone boss: audio.music crossfades into its start);
 * otherwise a song resumes where it stopped.
 */
function setMusic(track, restart) {
  if (track === musicWant && !restart) return;
  if (audio !== null && typeof audio.music === 'function') {
    try {
      audio.music(track, restart ? MUSIC_RESTART : undefined);
    } catch (err) {
      reportError(err, 'audio.music');
    }
  }
  musicWant = track;
}

/** The music setting is on: song files are only fetched ahead of time while it is. */
function musicOn() {
  return settingsNow().music !== false;
}

/**
 * Downloads a song file ahead of time (≈ 3 MB, audio keeps the bytes) – never while music is off:
 * switching it on catches up (applyAudioSettings → primeMusic).
 */
function prefetchSong(track) {
  if (audio !== null && typeof track === 'string' && track && musicOn()) audioCall('prefetch', track);
}

/** Downloads the menu song and the selected zone's song early (once audio and the profile exist and music is on). */
function primeMusic() {
  if (musicPrimed || audio === null || !profile || !musicOn()) return;
  musicPrimed = true;
  prefetchSong('menu');
  prefetchSong(zoneSongOf(profile.selected ? profile.selected.zone : 0));
}

/**
 * Today's daily challenge song: the daily rotates through every zone, unlocked or not, so its song
 * is often neither the menu's nor the selected zone's. Fetched once per UTC day while the menu shows
 * (from its second second on – the menu song comes first; again after a UTC day change) and when the
 * daily sheet opens: START DAILY then plays the zone's song at once instead of the menu song until a
 * cold download finished.
 */
function prefetchDailySong() {
  if (audio === null || !profile || !musicOn()) return;
  if (dailySongDay !== null && dailySongDay === lastUtcDay) return; // done today (the day check moves lastUtcDay)
  const info = metaCall('daily', 'dailyInfo', now());
  if (!isObj(info) || typeof info.day !== 'string' || info.day === dailySongDay || !Number.isInteger(info.zoneIndex)) return;
  dailySongDay = info.day;
  prefetchSong(zoneSongOf(info.zoneIndex));
}

/** An overlay covers the run or the results: the music dips (§15.1). */
function duckWanted() {
  if (overlayDepth > 0) return true;
  if (scene === 'run') return paused || phase === 'levelup' || phase === 'portal' || phase === 'pact' || phase === 'revive' || phase === 'reviveAd';
  return scene === 'results' && phase === 'interstitial';
}

/** Combat intensity for the synth fallback music: enemy density, low HP, a boss. */
function runIntensity(w) {
  const n = w.enemies ? w.enemies.count | 0 : 0;
  let v = 0.22 + 0.48 * Math.min(1, n / 160);
  const p = w.player;
  if (p && p.maxHp > 0) {
    const f = p.hp / p.maxHp;
    if (f < 0.4) v += (0.4 - f) * 0.5;
  }
  const bb = w.bossBar;
  if (bb) v += bb.kind === 2 ? 0.3 : 0.15;
  return v > 1 ? 1 : v;
}

function setIntensity(v) {
  if (Math.abs(v - lastIntensity) < 0.02) return;
  lastIntensity = v;
  if (audio !== null && typeof audio.setIntensity === 'function') {
    try {
      audio.setIntensity(v);
    } catch (err) {
      reportError(err, 'audio.setIntensity');
    }
  }
}

/**
 * s of the run's zone boss: 2.2 relics – Zeitdruck brings it a minute early (sim.zoneBossAt reads world.rules);
 * a song decoded ahead at the usual time would come after the boss.
 */
function zoneBossTime(w) {
  return typeof sim.zoneBossAt === 'function' ? sim.zoneBossAt(w) : ZONE_BOSS_AT;
}

const MUSIC_DEPTH_STEP = 0.02; // 2.3 A: audio.setMusicDepth hears of a change this big (≈ every 12 s of a block)
const ABYSS_SUCK_DELAY = 0.6; // 2.3 A: s after the fall's rumble starts, the darkness breathes in

/**
 * 2.3 A: DER ABGRUND's sound from the run's state, once per frame (cheap compares – audio is called only when something
 * changes): the music's depth through the block (audio.setMusicDepth: 1 while the warden is due or alive; null outside
 * an abyss run, the music opens again), the warden's alarm once per block CONFIG.abyss.look.warden.alarm s before its
 * gate, and the heartbeat while the HP are under look.heart.below – only while the run is played, so it stops with the
 * pause, an overlay, the death and the menu. Reads the world, never writes it.
 */
function syncAbyssAudio(dt) {
  const A = isObj(CONFIG.abyss) ? CONFIG.abyss : null;
  const look = A !== null && isObj(A.look) ? A.look : null;
  const ab = look !== null && scene === 'run' && world !== null && isObj(world.abyss) ? world.abyss : null;
  const block = A !== null && Number(A.block) > 0 ? Number(A.block) : 5;
  let x = -1;
  if (ab !== null) {
    // 2.3 B: the block's span on the depth clock (its depths are shorter from CONFIG.abyss.fast.from)
    const g = abyssGateOf(ab);
    const b0 = abyssDepthStart(block * (g - 1) + 1);
    const b1 = abyssDepthStart(block * g + 1);
    x = ab.gate > 0 ? 1 : clamp(((+ab.clock || 0) - b0) / (b1 - b0), 0, 1);
  }
  if (x < 0 ? musicDepthSent >= 0 : musicDepthSent < 0 || Math.abs(x - musicDepthSent) >= MUSIC_DEPTH_STEP || (x === 1) !== (musicDepthSent === 1)) {
    musicDepthSent = x;
    audioCall('setMusicDepth', x < 0 ? null : x);
  }
  if (ab === null) {
    heartT = 0;
    return;
  }
  const depth = ab.depth | 0;
  const warden = isObj(look.warden) ? look.warden : null;
  const lead = warden !== null && Number(warden.alarm) > 0 ? Number(warden.alarm) : 0;
  if (lead > 0 && !(ab.gate > 0) && depth > 0 && depth % block === 0 && world.state === 'playing') {
    const g = Math.ceil(depth / block);
    if (g !== abyssAlarmGate && abyssDepthStart(depth + 1) - (+ab.clock || 0) <= lead) {
      abyssAlarmGate = g;
      audioCall('cue', 'abyssAlarm');
    }
  }
  const heart = isObj(look.heart) ? look.heart : null;
  const below = heart !== null && Number(heart.below) > 0 ? Number(heart.below) : 0;
  const p = world.player;
  const f = p && p.maxHp > 0 ? p.hp / p.maxHp : 1;
  if (below > 0 && f > 0 && f < below && phase === 'play' && !paused && overlayDepth === 0 && !softHold && world.state === 'playing') {
    heartT -= dt;
    if (heartT <= 0) {
      const u = 1 - f / below; // 0 at the threshold … 1 at 0 HP: faster and a little louder
      const slow = Number(heart.slow) > 0 ? Number(heart.slow) : 1;
      const fast = Number(heart.fast) > 0 ? Number(heart.fast) : 0.45;
      heartT = slow - (slow - fast) * u;
      audioCall('cue', 'heartbeat', u);
    }
  } else heartT = 0; // the next low moment starts with a beat at once
}

/** Once per frame (cheap compares, no allocation): song, ducking, intensity, the boss song ahead. */
function syncAudio(dt) {
  if (audio === null) return;
  const track = desiredTrack();
  if (track !== musicWant) setMusic(track, startsFresh(track));
  if (scene === 'run' && world !== null && world.abyss) {
    // 2.2 A: no zone boss time in the abyss – each depth boss's song is decoded BOSS_SONG_LEAD s before its depth ends
    const ab = world.abyss;
    const block = isObj(CONFIG.abyss) && Number(CONFIG.abyss.block) > 0 ? Number(CONFIG.abyss.block) : 5;
    const g = abyssGateOf(ab);
    if (g !== abyssSongGate && (ab.gate > 0 || ((ab.depth | 0) % block === 0 && abyssDepthStart(ab.depth + 1) - ab.clock <= BOSS_SONG_LEAD))) {
      abyssSongGate = g;
      audioCall('prepare', zoneBossSong(world));
    }
  } else if (!bossSongReady && scene === 'run' && world !== null && world.bossState && !world.bossState.zoneSpawned && world.time >= zoneBossTime(world) - BOSS_SONG_LEAD) {
    bossSongReady = true;
    audioCall('prepare', zoneBossSong(world)); // once per run (a rest argument allocates – fine at this rate)
  }
  syncAbyssAudio(dt); // 2.3 A
  // about once a second: a context the system stopped behind our back (a call, another app's
  // sound, a WebView hiccup) is started again – audio.heal() does nothing while all is well
  audioHealAcc += dt;
  if (audioHealAcc >= AUDIO_HEAL_EVERY) {
    audioHealAcc = 0;
    if (audio !== null && typeof audio.heal === 'function' && safe(() => audio.heal(), 'audio.heal') === true) life.note('audio-heal');
  }
  const d = duckWanted();
  if (d !== duckOn) {
    duckOn = d;
    if (typeof audio.duck === 'function') {
      try {
        audio.duck(d);
      } catch (err) {
        reportError(err, 'audio.duck');
      }
    }
  }
  if (scene !== 'run') setIntensity(MENU_INTENSITY);
  else if (world && phase === 'play' && !paused) {
    intensityAcc += dt;
    if (intensityAcc >= INTENSITY_EVERY) {
      intensityAcc = 0;
      setIntensity(runIntensity(world));
    }
  }
}

/** Any input (and a return to the app): an idle screen wakes up at once. */
function noteInput() {
  lastInputAt = performance.now();
  if (idle) wakeUp();
}

function wakeUp() {
  idle = false;
  loop.throttle(0);
  app.classList.remove('vr-idle');
  audioIdle(false);
}

/** audio.idle(on) without the rest arguments of audioCall: updateIdle calls it every idle frame. */
function audioIdle(on) {
  if (audio === null || typeof audio.idle !== 'function') return;
  try {
    audio.idle(on);
  } catch (err) {
    reportError(err, 'audio.idle');
  }
}

/**
 * Battery (§15.6): the menu – and a pause or results screen whose canvas froze (COVER_FREEZE) –
 * drops to IDLE_FPS frame callbacks after IDLE_AFTER_MS without input; everything else runs at
 * the display rate. Called at the end of every frame.
 */
function updateIdle() {
  const calm = overlayDepth === 0 && (scene === 'menu' || (coveredT >= COVER_FREEZE && (scene === 'results' || (scene === 'run' && paused))));
  if (!calm) {
    if (idle) wakeUp();
    return;
  }
  if (!idle && performance.now() - lastInputAt >= IDLE_AFTER_MS) {
    idle = true;
    loop.throttle(IDLE_FPS);
    app.classList.add('vr-idle'); // #app.vr-idle: CSS rests its endless animations too
  }
  // audio sleeps after a few silent seconds on the idle screen (the synth song ticks slower)
  if (idle) audioIdle(true);
}

// One passive capture listener for every gesture (§15.1): unlocks audio (also after an iOS
// interruption) and counts as activity; pointer movement and the wheel only count as activity.
// The unlock waits for transient activation where the browser reports it: a finger's pointerdown
// is no activation yet (its touchend is) – an AudioContext started then stays suspended and the
// browser logs a warning; the same tap's touchend unlocks.
function onGesture() {
  noteInput();
  life.touch(); // a tap or a key reached the page: the player is here (heals a missing focus event)
  const ua = navigator.userActivation;
  if (audio !== null && typeof audio.unlock === 'function' && (!ua || ua.isActive)) {
    try {
      audio.unlock();
    } catch (err) {
      reportError(err, 'audio.unlock');
    }
  }
}
/** A finger (or pen) moving on the glass: activity – and proof that the player is here. */
function onPointerActivity(e) {
  noteInput();
  // not the mouse: a pointer hovering over an unfocused window says nothing
  if (e.pointerType !== 'mouse') life.touch();
}
// (registered at the top of this file, before every other key / pointer listener: the screens and
// the overlay key guard stop the keys they handle, which must still unlock audio and wake an idle screen)

// Menu / results → run: the field fades in from the app background (opacity only, under the UI;
// the run is live and steerable from its first frame).
const fadeEl = document.getElementById('fade');

function fadeInRun() {
  if (!fadeEl || typeof fadeEl.animate !== 'function') return;
  try {
    fadeEl.animate([{ opacity: 0.92 }, { opacity: 0 }], { duration: RUN_FADE_MS, easing: 'cubic-bezier(0.3, 0.6, 0.35, 1)' });
  } catch {
    // Web Animations unavailable: no fade
  }
}

/** A new version waits (pwa.js onUpdateReady): announced once, in the menu (never over a run). */
function onUpdateReady() {
  updatePending = true;
  announceUpdate();
}

function announceUpdate() {
  if (!updatePending || scene !== 'menu' || botEnabled) return;
  updatePending = false;
  ui.toast(UPDATE_TOAST, 'info', { icon: 'check' });
}

/** Settings „Vollbild": null = no row (no Fullscreen API, or already an installed app). */
function fullscreenNow() {
  return pwa && typeof pwa.fullscreenState === 'function' ? safe(() => pwa.fullscreenState(), 'fullscreenState') ?? null : null;
}

function toggleFullscreen(on) {
  if (!pwa || typeof pwa.setFullscreen !== 'function') return;
  Promise.resolve(safe(() => pwa.setFullscreen(on === true), 'setFullscreen')).then(
    () => {
      if (settingsOpen) showSettingsScreen();
    },
    (err) => reportError(err, 'setFullscreen'),
  );
}

/**
 * The save (localStorage + its .bak) lives in best-effort storage: asks the browser to keep it
 * (core/pwa.js requestPersistentStorage) at a calm moment – the menu, reached by a MENÜ tap or at the
 * start, never in a run and not before the first finished run. An installed app asks once per
 * session (Safari grants it to Home Screen apps, Chrome / Edge decide silently); a browser tab once
 * per profile, since Firefox shows a prompt for it.
 */
function askPersistence() {
  if (botEnabled || scene !== 'menu' || !pwa || typeof pwa.requestPersistentStorage !== 'function') return;
  if (!profile || !profile.hints || statRuns() < 1) return;
  const installed = typeof pwa.runsInstalled === 'function' && safe(() => pwa.runsInstalled(), 'runsInstalled') === true;
  if (!installed && profile.hints.persist === true) return;
  Promise.resolve(safe(() => pwa.requestPersistentStorage(), 'persist')).catch((err) => reportError(err, 'persist'));
  if (!installed) learnHint('persist');
}

/**
 * The once-per-profile home screen tip (HOMESCREEN_TIP) belongs on this results screen: an iPhone /
 * iPad Safari tab, from the second run on (little progress yet), never next to the first-death
 * explanation, and only where the header cannot push it off – it shows at most 5 notes, 'info'
 * after warnings, records, near misses and good news; this screen's own notes (first boss kill,
 * first extraction, „Bereits gutgeschrieben") and a storage warning come on top. Else a later run.
 */
function homescreenTipDue(notes, reward) {
  if (botEnabled || !profile || !profile.hints || profile.hints.homescreen === true || statRuns() < 2) return false;
  if (!pwa || typeof pwa.isIosBrowserTab !== 'function' || safe(() => pwa.isIosBrowserTab(), 'isIosBrowserTab') !== true) return false;
  if (notes.some((n) => n.kind === 'explain')) return false;
  let shown = notes.length;
  if (isObj(reward)) shown += (reward.firstBossKill ? 1 : 0) + (reward.firstExtraction ? 1 : 0) + (reward.duplicate ? 1 : 0);
  return shown <= 3;
}

// ---------------------------------------------------------------------------------------------
// sizing: CSS size of #app × min(devicePixelRatio, 2); world.view follows the camera's view

const safeProbe = document.createElement('div');
safeProbe.className = 'safe-probe';
safeProbe.setAttribute('aria-hidden', 'true');
app.appendChild(safeProbe);

let lastW = 0;
let lastH = 0;
let lastDpr = 0;

function syncView() {
  if (!world) return;
  if (!world.view || typeof world.view !== 'object') world.view = { w: renderer.viewW, h: renderer.viewH };
  else {
    world.view.w = renderer.viewW;
    world.view.h = renderer.viewH;
  }
}

/** Sizes the canvas to #app. rebuild === true (GPU context restored) also rebuilds every sprite. */
function layout(rebuild) {
  // Fractional CSS size (e.g. 392.73 px on many Androids) keeps the backbuffer 1:1 with the screen.
  const rect = app.getBoundingClientRect();
  const w = rect.width > 0 ? rect.width : window.innerWidth || 360;
  const h = rect.height > 0 ? rect.height : window.innerHeight || 640;
  // 2.0 Phase 8: the quality level caps the resolution (a dev host's ?dpr= sets it directly)
  const d = Math.min(window.devicePixelRatio || 1, DPR_CAP, Number.isFinite(dprParam) ? Infinity : qualityParams().dprCap);
  const force = rebuild === true; // event listeners pass an Event / ResizeObserver entries
  if (!force && Math.abs(w - lastW) < 0.01 && Math.abs(h - lastH) < 0.01 && d === lastDpr) return;
  lastW = w;
  lastH = h;
  lastDpr = d;
  // Flushes + prewarms the sprite cache only when the DPR or the scale (width) changed – a
  // height-only resize (toolbar, split screen) keeps every sprite – or when forced.
  renderer.resize(w, h, d, force);
  try {
    fx.prewarm(); // damage-number atlases + FX colours (built mid-frame on the first kill otherwise; cached → cheap)
  } catch (err) {
    reportError(err, 'prewarm');
  }
  const cs = getComputedStyle(safeProbe);
  const safeBottom = parseFloat(cs.paddingBottom) || 0;
  renderer.setSafeArea(parseFloat(cs.paddingTop) || 0, safeBottom);
  if (typeof input.setLayout === 'function') input.setLayout(w, h, parseFloat(cs.paddingLeft) || 0, safeBottom, parseFloat(cs.paddingRight) || 0);
  syncView();
  menuAnchorAcc = MENU_ANCHOR_EVERY; // the menu ship anchor moves with the layout
  // Repaint right away: resizing clears the canvas and the next rAF may come after a paint (and
  // behind a screen the frame loop may have stopped drawing – COVER_FREEZE).
  try {
    if (scene === 'menu') {
      renderer.drawMenu(menuView, 0);
      menuAcc = 0;
    } else if (world) {
      renderer.draw(world, fx, phase === 'play' && !paused ? input.joystick : null, loop.alpha, 0);
    }
  } catch (err) {
    reportError(err, 'resize');
  }
}

if (typeof ResizeObserver === 'function') new ResizeObserver(layout).observe(app);
window.addEventListener('resize', layout);
if (window.visualViewport) window.visualViewport.addEventListener('resize', layout);
window.addEventListener('orientationchange', () => setTimer(layout, 150));
// GPU context lost and restored: canvas and sprite atlases come back empty – rebuild everything
// and draw again, also behind a screen whose scene was frozen.
canvas.addEventListener('contextrestored', () => {
  coveredT = 0;
  layout(true);
});

// ---------------------------------------------------------------------------------------------
// meta layer helpers (feature-detected: every call degrades gracefully)

function metaFn(mod, name) {
  const ns = meta[mod];
  return ns && typeof ns[name] === 'function' ? ns[name] : null;
}

/** Calls meta[mod][name](...args); undefined when missing or throwing (reported). */
function metaCall(mod, name, ...args) {
  const f = metaFn(mod, name);
  if (!f) return undefined;
  try {
    return f(...args);
  } catch (err) {
    reportError(err, `${mod}.${name}`);
    return undefined;
  }
}

function legacyBackend() {
  try {
    const S = meta.storage;
    if (S && typeof S.getDefaultBackend === 'function') return S.getDefaultBackend();
    return globalThis.localStorage || null;
  } catch {
    return null;
  }
}

function onSaveError(err) {
  if (err) console.warn('[VOID RUNNERS] save:', err.code || '', err.message || err);
  if (saveErrorShown) return;
  saveErrorShown = true;
  ui.toast(t('Speichern nicht möglich'), 'warn');
}

/** Minimal in-memory profile when the meta layer is missing (nothing persists then). */
function fallbackProfile() {
  return {
    version: 0,
    credits: 0,
    heat: 0,
    bestHeat: 0,
    upgrades: {},
    characters: ['vex'],
    weapons: [],
    selected: { character: 'vex', zone: 0 },
    zonesUnlocked: 1,
    stats: { runs: 0 },
    settings: { ...DEFAULT_SETTINGS },
    hints: { ...DEFAULT_HINTS },
  };
}

function initProfile() {
  const P = meta.profile;
  const S = meta.storage;
  if (P && (typeof P.createProfileStorage === 'function' || (S && typeof S.createStorage === 'function' && typeof P.defaultProfile === 'function'))) {
    try {
      if (typeof P.createProfileStorage === 'function') {
        // meta/profile.js wires core/storage.js itself (key, version, migrations up to v3, defaults, legacy)
        store = P.createProfileStorage({ now, onError: onSaveError });
      } else {
        store = S.createStorage({
          key: P.SAVE_KEY || 'voidrunners.save',
          version: P.PROFILE_VERSION || 1,
          migrate: typeof P.migrateProfile === 'function' ? (raw, from) => P.migrateProfile(raw, from, { now: now() }) : (raw) => raw,
          defaults: () => P.defaultProfile(now()),
          legacy: typeof P.readLegacy === 'function' ? () => P.readLegacy(legacyBackend()) : undefined,
          onError: onSaveError,
        });
      }
      const res = store.load();
      profile = res && res.data && typeof res.data === 'object' ? res.data : null;
      loadIssue = !!(res && (res.error || res.source === 'backup'));
      // mastery part 2: a save that already has the level gets its master skin (saved with the next save)
      if (profile) metaCall('cosmetics', 'syncMasterSkins', profile);
      if (res && res.error) console.warn('[VOID RUNNERS] save loaded with problems:', res.error);
      // the main key was unreadable: the last good state (backup) was restored
      if (res && res.source === 'backup') ui.toast(t('Spielstand wiederhergestellt'), 'warn', { icon: 'check' });
    } catch (err) {
      reportError(err, 'storage');
      store = null;
      profile = null;
    }
  }
  if (!profile) profile = fallbackProfile();
  guardProfile();
}

/**
 * Another window of the game (a second tab, the browser tab next to the installed app, a page
 * restored from the back/forward cache) saved since this one last loaded or saved: adopt that state
 * before changing or showing anything, so a stale copy never overwrites progress made elsewhere.
 * Run results are deltas (applyRunResult), purchases are re-checked against the fresh balance.
 * Needs store.changedElsewhere() (core/storage.js); without it this is a no-op.
 */
function syncProfile() {
  if (!store || typeof store.changedElsewhere !== 'function') return false;
  try {
    if (!store.changedElsewhere()) return false;
    const res = store.load();
    if (!res || !res.data || typeof res.data !== 'object') return false;
    profile = res.data;
  } catch (err) {
    reportError(err, 'syncProfile');
    return false;
  }
  guardProfile();
  applySettings();
  refreshMenus();
  return true;
}

function guardProfile() {
  // settings + learned hints are always objects with every key (the meta layer normalises the
  // rest; this only keeps main.js safe against a partial profile)
  if (!profile.settings || typeof profile.settings !== 'object') profile.settings = {};
  for (const k in DEFAULT_SETTINGS) {
    const v = profile.settings[k];
    profile.settings[k] = v === undefined ? DEFAULT_SETTINGS[k] : sanitizeSetting(k, v);
  }
  if (!profile.hints || typeof profile.hints !== 'object') profile.hints = {};
  for (const k in DEFAULT_HINTS) if (typeof profile.hints[k] !== 'boolean') profile.hints[k] = false;
  if (!profile.selected || typeof profile.selected !== 'object') profile.selected = { character: 'vex', zone: 0 };
  if (!isObj(profile.stats)) profile.stats = { runs: 0 };
  // stage 3: only the containers main.js writes itself (profile v2 normalises everything else)
  if (!isObj(profile.ads)) profile.ads = { runsSinceInterstitial: 0, offerShown: { starter: false }, doubled: null };
  if (!isObj(profile.ads.offerShown)) profile.ads.offerShown = { starter: false };
  if (!isObj(profile.purchases)) profile.purchases = { noads: false, starter: false, passSeasons: [] };
  if (!Array.isArray(profile.purchases.passSeasons)) profile.purchases.passSeasons = [];
}

function saveSoon() {
  if (!store || !profile) return;
  if (store.available) saveErrorShown = false; // storage works again: a new failure streak warns again
  profile.updatedAt = now();
  try {
    store.saveSoon(profile);
  } catch (err) {
    reportError(err, 'saveSoon');
  }
}

function saveNow() {
  if (!store || !profile) return;
  if (store.available) saveErrorShown = false;
  profile.updatedAt = now();
  try {
    store.save(profile);
  } catch (err) {
    reportError(err, 'save');
  }
}

function flushSave() {
  if (!store) return;
  try {
    store.flush();
  } catch (err) {
    reportError(err, 'flush');
  }
}

/** Marks an in-game explanation as learned (never for the bot) and saves soon. */
function learnHint(id) {
  if (botEnabled || !profile || !profile.hints || profile.hints[id] === true) return;
  if (syncProfile() && profile.hints[id] === true) return;
  profile.hints[id] = true;
  saveSoon();
}

function menuAvailable() {
  return !botEnabled && ui.has('showMenu') && !!metaFn('views', 'menuModel') && !!store;
}

/** Debug C: credits straight into the saved profile (development hosts only). */
function addProfileCredits(n) {
  if (!DEV_CHEATS || !profile) return false;
  syncProfile();
  profile.credits = Math.max(0, Math.floor((Number(profile.credits) || 0) + n));
  saveSoon();
  refreshMenus();
  return true;
}

function statRuns() {
  const n = profile && profile.stats ? Number(profile.stats.runs) : 0;
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

function isNoAds() {
  return !!(profile && profile.purchases && profile.purchases.noads === true);
}

/** Integer in the page's language ('1.234', English '1,234'), via meta/views when present. */
function fmtInt(n) {
  const f = metaFn('views', 'fmtInt');
  if (f) {
    const s = safe(() => f(n), 'fmtInt');
    if (typeof s === 'string') return s;
  }
  const v = Math.floor(Number(n) || 0);
  return v.toLocaleString(NUM.locale);
}

/** Local calendar day 'YYYY-MM-DD' (core/time.js; a small fallback keeps the popups working). */
function localDayKey(ms) {
  const f = metaFn('time', 'dayKey');
  if (f) {
    const k = safe(() => f(ms), 'time.dayKey');
    if (typeof k === 'string' && k) return k;
  }
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

const UTC_DAY = Object.freeze({ utc: true });

/** UTC calendar day 'YYYY-MM-DD': the daily challenge and the pass seasons change there. */
function utcDayKey(ms) {
  const f = metaFn('time', 'dayKey');
  if (f) {
    const k = safe(() => f(ms, UTC_DAY), 'time.dayKey');
    if (typeof k === 'string' && k) return k;
  }
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
}

function randomRunnerName() {
  return `RUNNER-${String(Math.floor(Math.random() * 10000)).padStart(4, '0')}`;
}

/** Display name for the leaderboard: printable, single spaces, at most NAME_MAX characters. */
function sanitizeName(v) {
  if (typeof v !== 'string') return '';
  // eslint-disable-next-line no-control-regex
  let s = v.replace(/[\u0000-\u001f\u007f-\u009f<>]/g, '').replace(/\s+/g, ' ').trim();
  if (s.length > NAME_MAX) s = s.slice(0, NAME_MAX).trim();
  return s;
}

// ---------------------------------------------------------------------------------------------
// stage 3: day bookkeeping, season, missions, achievements

/**
 * Day bookkeeping (boot, menu, return to the app, run end, debug clock): lastSeenAt (largest time
 * ever seen – the clock guard of mining / login), mining start, season rollover (syncSeason grants
 * the open rewards of an ended season), the missions of the local day. True = profile changed.
 */
function dayCheck() {
  if (!profile) return false;
  const t = now();
  lastLocalDay = localDayKey(t);
  lastUtcDay = utcDayKey(t);
  if (metaFn('progression', 'refreshMeta')) {
    // meta/progression.refreshMeta: clock guard, mining start, season, today's missions, achievements
    const res = metaCall('progression', 'refreshMeta', profile, t);
    if (isObj(res)) {
      if (isObj(res.season)) announceSeason(res.season);
      announceAchievements(res.achievements);
    }
    return true; // lastSeenAt moves with the clock: save it
  }
  // fallback (meta without refreshMeta): the same steps one by one
  let changed = false;
  const seen = Number(profile.lastSeenAt);
  if (!(Number.isFinite(seen) && seen >= t)) {
    profile.lastSeenAt = t;
    changed = true;
  }
  if (isObj(profile.mining) && !(Number(profile.mining.lastAt) > 0)) {
    profile.mining.lastAt = t; // the mining bot starts collecting now
    changed = true;
  }
  const season = metaCall('battlepass', 'syncSeason', profile, t);
  if (isObj(season) && season.rolledOver) {
    changed = true;
    announceSeason(season);
  }
  const missionsBefore = isObj(profile.missions) ? profile.missions.day : undefined;
  metaCall('missions', 'ensureMissions', profile, t);
  if (isObj(profile.missions) && profile.missions.day !== missionsBefore) changed = true;
  return changed;
}

/** A pass season ended meanwhile: its open rewards were paid out (never for a brand-new profile). */
function announceSeason(res) {
  if (botEnabled || !isObj(res) || !(Number(res.endedSeason) > 0)) return;
  const n = Array.isArray(res.granted) ? res.granted.length : 0;
  // Toasts are one line; an epic one fits ≈ 20 big capitals at 360 px (see announceAchievements) –
  // „Neue Saison: Sternenstaub" ended as „NEUE SAISON: STERNENSTAU…", and narrower fallback fonts
  // cut more. The season's theme names it (stage 4): „Saison Sternenstaub" (≤ 19 characters for
  // every theme), a longer theme name alone. No season given (a pass bought across the season
  // border): the profile's, which the grant just rolled over.
  const season = Number(res.season) > 0 ? res.season : profile && isObj(profile.pass) ? profile.pass.season : 0;
  const theme = Number(season) > 0 ? metaCall('battlepass', 'seasonTheme', season) : null;
  const name = isObj(theme) && typeof theme.name === 'string' ? theme.name : '';
  ui.toast(name ? (name.length <= 13 ? t('Saison {0}', name) : name) : t('Neue Pass-Saison'), 'epic', { icon: 'pass' });
  if (n > 0) ui.toast(n === 1 ? t('{0} offene Pass-Belohnung erhalten', n) : t('{0} offene Pass-Belohnungen erhalten', n), 'good', { icon: 'gift' });
}

/**
 * Toasts newly unlocked achievements (their rewards are already credited). More than two at once
 * (e.g. the first start after the update with a long stage-2 career) → the first one plus a
 * summary toast instead of a queue of eight.
 */
function announceAchievements(list) {
  const items = Array.isArray(list) ? list.filter(isObj) : [];
  if (items.length === 0) return 0;
  // One line of big capitals (≈ 20 characters at 360 px): 'Erfolg: <Name>' when it fits, else the
  // name alone (the trophy says the rest); the credits show in the wallet / the Erfolge list.
  const shown = items.length > 2 ? items.slice(0, 1) : items;
  const nameMax = 20 - t('Erfolg: {0}', '').length; // German 12; a longer prefix of the language leaves less
  for (const a of shown) {
    const name = String(a.name || a.id);
    ui.toast(name.length <= nameMax ? t('Erfolg: {0}', name) : name, 'epic', { icon: 'trophy' });
  }
  if (items.length > 2) ui.toast(t('+{0} weitere Erfolge', items.length - 1), 'epic', { icon: 'trophy' });
  saveSoon();
  return items.length;
}

/** Achievements unlocked outside a run (shop, claims, purchases): toast + save. */
function checkAchievementsNow() {
  if (!profile) return 0;
  return announceAchievements(metaCall('achievements', 'checkAchievements', profile, now()));
}

/** A stage-3 sheet was opened: its menu badge clears (meta/progression.markSeen). */
function markSeen(what) {
  if (profile && metaCall('progression', 'markSeen', profile, what, now()) === true) saveSoon();
}

/** Grants a reward through meta/rewards.js (the single path for rewards), with a small fallback. */
function grantRewardNow(reward) {
  if (!profile || !isObj(reward)) return null;
  if (metaFn('rewards', 'grantReward')) return metaCall('rewards', 'grantReward', profile, reward, now());
  const credits = Number(reward.credits) > 0 ? Math.floor(Number(reward.credits)) : 0;
  if (credits > 0) {
    if (metaFn('shop', 'grantCredits')) metaCall('shop', 'grantCredits', profile, credits);
    else profile.credits = Math.max(0, Math.floor(Number(profile.credits) || 0)) + credits;
  }
  if (typeof reward.skin === 'string') metaCall('cosmetics', 'grantSkin', profile, reward.skin);
  return reward;
}

function skinNow() {
  if (!profile) return null;
  const s = metaCall('cosmetics', 'skinFor', profile);
  // mastery part 2: the trail style the selected runner wears lies over the skin's own trail – or over the
  // runner's own colours when it flies without a skin. A look only (also in the daily).
  const runner = profile.selected && typeof profile.selected.character === 'string' ? profile.selected.character : '';
  const style = metaCall('mastery', 'selectedTrail', profile, runner);
  const worn = typeof style === 'string' && style ? style : '';
  if (!isObj(s) || typeof s.color !== 'string' || !s.color) {
    const ch = CONFIG.characters && CONFIG.characters[runner];
    const color = ch && typeof ch.color === 'string' ? ch.color : '';
    return worn && color ? { color, trail: color, effect: { trail: worn, aura: '', sparks: '' } } : null;
  }
  // 2.0: the effect (trail style, aura, sparks) goes along – visual only, also in the daily
  const effect = isObj(s.effect) ? s.effect : null;
  return {
    color: s.color,
    trail: typeof s.trail === 'string' && s.trail ? s.trail : s.color,
    effect: worn ? { aura: '', sparks: '', ...(effect || {}), trail: worn } : effect,
  };
}

/**
 * The pass season a purchase is for: the clock's season, or the profile's when it is ahead (a season
 * never runs backwards – the pass sheet, the buy dialog and the store record then all agree).
 */
function currentSeason() {
  const info = metaCall('battlepass', 'seasonInfo', now());
  const c = info ? Number(info.season) : NaN;
  const p = isObj(profile && profile.pass) ? Number(profile.pass.season) : NaN;
  const s = Math.max(Number.isFinite(c) && c > 0 ? Math.floor(c) : 0, Number.isFinite(p) && p > 0 ? Math.floor(p) : 0);
  return s > 0 ? s : 1;
}

/** stats.adsWatched + 1 for a rewarded video actually watched (revive / reroll; applyAdDouble counts its own). */
function countAdWatched() {
  if (!profile) return;
  if (metaFn('progression', 'noteRewardedAd')) metaCall('progression', 'noteRewardedAd', profile);
  else {
    if (!isObj(profile.stats)) profile.stats = {};
    const n = Number(profile.stats.adsWatched);
    profile.stats.adsWatched = (Number.isFinite(n) && n > 0 ? Math.floor(n) : 0) + 1;
  }
  saveSoon();
}

function logAd(kind, placement, result) {
  if (!DEV_HOST) return;
  adLog.push({ kind, placement, result, runs: statRuns(), at: now() });
  if (adLog.length > 50) adLog.shift();
}

// ---------------------------------------------------------------------------------------------
// stage 3: services (ads, purchases, leaderboard) and their overlays

function initServices() {
  const A = meta.adsService;
  const P = meta.purchaseService;
  const L = meta.leaderboardService;
  if (!ads && A && typeof A.createAdService === 'function') {
    try {
      // onClose(kind, result) runs synchronously when an ad closes – also when main.js closes it
      // itself (commitOnLeave: a revive video that already finished must still pay)
      ads =
        A.createAdService({
          isNoAds,
          timers: robustTimers, // the demo ads' countdowns survive a stalled timer queue (core/timers.js)
          onShow: () => silenceForAd(adHidesPage()),
          busy: runInPlay, // 2.1.3: no ad loads while the run is in play (refillAds)
          onClose: (kind, result) => {
            adClosed = { kind, result };
            silenceForAd(false);
          },
        }) || null;
    } catch (err) {
      reportError(err, 'createAdService');
    }
  }
  if (!purchases && P && typeof P.createPurchaseService === 'function') {
    try {
      purchases = P.createPurchaseService({ onGrant: (id, info) => applyPurchase(id, info), getSeason: currentSeason, timers: robustTimers }) || null;
    } catch (err) {
      reportError(err, 'createPurchaseService');
    }
  }
  if (!leaderboard && L && typeof L.createLeaderboard === 'function') {
    try {
      leaderboard = L.createLeaderboard({ getProfile: () => profile, save: () => saveSoon() }) || null;
    } catch (err) {
      reportError(err, 'createLeaderboard');
    }
  }
  refreshProducts();
}

/** 2.1.3: the run is in play – the next ad loads later (it made the fight stutter right after a revive video). */
function runInPlay() {
  // 'reviveAd': the video closes before the revive is applied – the run is about to go on
  return scene === 'run' && !!world && (phase === 'reviveAd' || (world.state === 'playing' && phase === 'play' && !paused));
}

/** Every frame: an ad load put off during play starts once the screen is calm (cards, pause, results, menu). */
function refillAds() {
  if (!ads || ads.waiting !== true || typeof ads.refill !== 'function' || runInPlay()) return;
  safe(() => ads.refill(), 'ads.refill');
}

/**
 * 2.0 audit: a native ad (AdMob) plays its own sound, and its activity is translucent – the page stays
 * visible under it, so nothing of the hidden-app handling suspends the game's audio (and audio.heal()
 * would restart a context the system stopped). The game is silent from the ad's show to its close:
 * audio.suspend(), audio.resume() afterwards unless the app is in the background (its return resumes
 * then; onReturn skips that while an ad still shows). The in-page demo ad only ducks (it has no sound).
 */
function silenceForAd(on) {
  if (on === adSilent) return;
  adSilent = on;
  // 2.1.3: the song stays decoded during an ad (keep) – decoding its ~70 MB again right when the run
  // went on cost frames; the app left meanwhile still frees it (leaveApp's plain suspend)
  if (on) audioCall('suspend', { keep: true });
  else if (!document.hidden) audioCall('resume');
}

/**
 * Runs an ad / purchase overlay: the game stands still meanwhile (loop paused, flow timers held,
 * keys kept from the screens below; Back / Escape close the overlay like its ✕). Resolves with the
 * overlay's value (null on an error).
 */
function runOverlay(fn) {
  overlayDepth++;
  syncNativeOverlay();
  loop.paused = true;
  input.reset();
  let p;
  try {
    p = Promise.resolve(fn());
  } catch (err) {
    p = Promise.reject(err);
  }
  return p.then(
    (v) => {
      endOverlay();
      return v;
    },
    (err) => {
      endOverlay();
      reportError(err, 'overlay');
      return null;
    },
  );
}

/**
 * 2.0.2 (the user's phone test, 03.12.2026): in the app a purchase or an ad opens Google's own window,
 * and the Play purchase sheet is portrait only – the screen turned, and behind the sheet the landscape
 * game showed its rotate hint („Bitte ins Querformat drehen“, „Hochformat verwenden“). The installed
 * app is locked to its orientation, so a turn under such a window is never the player's: the hint
 * rests (css/style.css html.vr-native-overlay) and rotateBlocked() pauses no run for it.
 */
function syncNativeOverlay() {
  if (NATIVE_APP) document.documentElement.classList.toggle('vr-native-overlay', overlayDepth > 0);
}

function endOverlay() {
  overlayDepth = Math.max(0, overlayDepth - 1);
  syncNativeOverlay();
  if (overlayDepth > 0) return;
  loop.paused = scene === 'menu' || paused; // in a run the sim only steps in 'playing' anyway
  input.reset();
  coveredT = 0;
  // 2.1.3 (user report 05.12.2026: the run stuttered for good after the revive video, and stopped stuttering
  // the moment „Grafik“ was switched – which rebuilds canvas and sprites): Google's ad or purchase window
  // takes the GPU meanwhile, and the WebView may hand the canvases back without acceleration. Canvas and
  // sprite cache are built anew when such a window closes.
  if (NATIVE_APP) layout(true);
  // revived while the app was being left (finishWatchedRevive): the run waits in the pause
  if (pauseWanted && scene === 'run' && phase === 'play' && !paused) flushAutoPause();
}

/** Escape / Back while an overlay is open: closes it like its ✕ / ABBRECHEN (no reward, no purchase). */
function closeOverlay() {
  if (ads && typeof ads.isShowing === 'function' && safe(() => ads.isShowing(), 'ads.isShowing') === true) {
    if (typeof ads.back === 'function') safe(() => ads.back(), 'ads.back');
    return;
  }
  if (purchases && typeof purchases.isOpen === 'function' && safe(() => purchases.isOpen(), 'purchases.isOpen') === true) {
    if (typeof purchases.back === 'function') safe(() => purchases.back(), 'purchases.back');
  }
}

/**
 * Rewarded ad ('revive' | 'double' | 'reroll'): true = give the reward. With Werbefrei instantly
 * true (no video). count = false: the reward's meta function counts stats.adsWatched itself.
 */
function runAd(placement, count = true) {
  if (!ads || typeof ads.showRewarded !== 'function') return Promise.resolve(false);
  const video = !isNoAds();
  return runOverlay(() => ads.showRewarded(placement)).then((ok) => {
    const granted = ok === true;
    if (granted && video && count) countAdWatched();
    if (granted) playUiSound('reward'); // the reward arrives (also instantly with Werbefrei)
    logAd('rewarded', placement, granted);
    return granted;
  });
}

function rewardedAvailable(placement) {
  if (!ads || botEnabled || typeof ads.showRewarded !== 'function') return false;
  if (typeof ads.rewardedAvailable !== 'function') return true;
  return safe(() => ads.rewardedAvailable(placement), 'rewardedAvailable') !== false;
}

function refreshProducts() {
  if (!purchases || typeof purchases.getProducts !== 'function') return false;
  // 2.0 audit: one request at a time – a call while one is in flight leaves it to that answer (the start, the
  // menu, the shop, the pass sheet and every grant ask; the Play adapter runs each as its own billing call,
  // and a purchase tapped meanwhile waits behind all of them). A grant needs no newer answer: the prices
  // stay, and what is owned the views take from the profile.
  if (productsAsk) return false;
  let p;
  try {
    p = purchases.getProducts({ season: currentSeason() });
  } catch (err) {
    reportError(err, 'getProducts');
    return false;
  }
  productsAsk = Promise.resolve(p).then(
    (list) => {
      productsAsk = null;
      if (!Array.isArray(list)) return;
      productsCache = list;
      refreshMenus(); // shop, pass sheet and the menu's starter offer show the store's prices (2.0)
    },
    (err) => {
      productsAsk = null;
      reportError(err, 'getProducts');
    },
  );
  return true; // a request went out (refreshMissingPrices counts its window from it)
}

/**
 * 2.0: the store's products for the meta views (meta/views productPrice / productBlock): the list with
 * Play's localized prices. The app never shows or sells a product with a guessed price – until Play has
 * answered the list is empty (nothing for sale yet); the web demo's mock store sells at the CONFIG prices,
 * so there the config stands in until the mock answered.
 */
function storeProducts() {
  if (Array.isArray(productsCache)) return productsCache;
  return NATIVE_APP ? [] : undefined;
}

/** The store's price of product `id` ('' = not for sale with a price we know: never a guessed one). */
function storePrice(id) {
  const price = metaCall('views', 'productPrice', id, storeProducts());
  return typeof price === 'string' ? price : '';
}

/**
 * 2.0: asks the store again while its list lacks a price (Play not reached at the start, offline): such a
 * product has no buy button, so nothing else would ever retry. Called where prices are shown – the menu,
 * the shop and the pass sheet; the answer refreshes them (refreshProducts → refreshMenus). 2.0 audit: at
 * most every PRICE_RETRY_MS – a product Play never returns (not set up in the Play Console) would else cost
 * a billing call on every visit.
 */
function refreshMissingPrices() {
  const list = storeProducts();
  if (!Array.isArray(list) || !(list.length === 0 || list.some((p) => !isObj(p) || typeof p.price !== 'string' || !p.price))) return;
  const at = performance.now();
  if (at - priceRetryAt < PRICE_RETRY_MS) return;
  // 2.0.1 review: the window counts from a request really sent – one still in flight (the start's) or
  // no purchase service used it up, and an empty answer then waited 10 s for the next visit to ask
  if (refreshProducts()) priceRetryAt = at;
}

function passSeasonOf(id, info) {
  const i = id.indexOf(':');
  const fromId = i > 0 ? Number(id.slice(i + 1)) : NaN;
  if (Number.isFinite(fromId) && fromId > 0) return Math.floor(fromId);
  const fromInfo = isObj(info) ? Number(info.season) : NaN;
  if (Number.isFinite(fromInfo) && fromInfo > 0) return Math.floor(fromInfo);
  if (pendingPassSeason > 0) return pendingPassSeason;
  return currentSeason();
}

/**
 * What the pass's buy dialog states besides the price (the shop model's PREMIUM entry): the season
 * and how long it still runs ('Saison 1 · noch 26 Tage' – a static fact, no ticking timer) and, in
 * the last days of a season, what a pass bought now still brings (§14.1 fair).
 */
function passBuyInfo(season) {
  const info = { season };
  const sm = profile ? shopModelNow() : null;
  const entry = isObj(sm) && Array.isArray(sm.premium) ? sm.premium.find((e) => isObj(e) && e.id === 'pass') : null;
  if (entry && Number(entry.season) === season) {
    if (typeof entry.validText === 'string' && entry.validText) info.note = entry.validText;
    if (typeof entry.lateText === 'string' && entry.lateText) info.lateNote = entry.lateText;
  }
  return info;
}

function purchaseFeedback(base) {
  if (base === 'noads') return t('Werbefrei aktiv – danke!');
  if (base === 'pass') return t('Premium-Pass aktiv');
  if (base === 'bundle') return t('Werbefrei aktiv und Starterpaket erhalten – danke!'); // 2.0
  if (base === 'booster7') return t('Credit-Booster aktiv – doppelte Credits aus jedem Run'); // 2.0
  {
    const d = isObj(PRODUCTS_CFG[base]) ? PRODUCTS_CFG[base] : null;
    // 2.0.4 review: the starter grants a skin too, but its message names the credits (below)
    const sk = base !== 'starter' && d && d.type === 'nonconsumable' && isObj(d.grants) && typeof d.grants.skin === 'string' ? CONFIG.cosmetics.skins[d.grants.skin] : null;
    if (sk) return t('Skin „{0}“ freigeschaltet', sk.name); // 2.0 real-money skin
  }
  const def = isObj(PRODUCTS_CFG[base]) ? PRODUCTS_CFG[base] : null;
  if (def && def.type === 'consumable') return t('+{0} Credits', fmtInt(isObj(def.grants) ? def.grants.credits : 0)); // 2.0 credit pack
  const grants = isObj(STARTER_CFG.grants) ? STARTER_CFG.grants : {};
  return Number(grants.credits) > 0 ? t('Starterpaket: +{0} Credits', fmtInt(grants.credits)) : t('Starterpaket erhalten');
}

/**
 * A purchase was granted (the service's onGrant during purchase / restore, and once more after the
 * purchase resolved – idempotent): noads → Werbefrei (instant), starter → credits + skin once,
 * pass → premium for that season (meta/rewards.applyPurchase; a small fallback without it).
 * Saves and refreshes the menus. → true: something changed, false: the profile had it already (a
 * pack's token credited before), null: refused – no profile, a pack without a token the profile can
 * take, the meta layer failed. The Play adapter settles nothing refused (2.0 review: a refused pack
 * was consumed without its credits).
 */
function applyPurchase(id, info) {
  if (!profile || typeof id !== 'string' || !id) return null;
  syncProfile();
  guardProfile();
  const base = id.split(':')[0];
  const season = base === 'pass' ? passSeasonOf(id, info) : 0;
  // restored as the service reported it (false = just bought on this device; a restore or an
  // unknown caller never moves an ended season into the current one – meta/battlepass.grantPremium)
  const restored = isObj(info) ? info.restored : undefined;
  const seasonBefore = isObj(profile.pass) ? Number(profile.pass.season) || 0 : 0;
  let changed = false;
  if (metaFn('rewards', 'applyPurchase')) {
    // 2.0: a credit pack carries its purchase token (info.tx): each purchase is credited once
    const tx = isObj(info) && typeof info.tx === 'string' ? info.tx : undefined;
    const opts = season ? { season, restored } : tx ? { restored, tx } : undefined;
    const res = metaCall('rewards', 'applyPurchase', profile, base, now(), opts);
    if (!isObj(res) || res.ok !== true) return null;
    changed = res.changed === true;
  } else {
    if (base !== 'noads' && base !== 'starter' && base !== 'pass') return null; // nothing else without meta/rewards
    const P = profile.purchases;
    if (base === 'noads' && P.noads !== true) {
      P.noads = true;
      changed = true;
    } else if (base === 'starter' && P.starter !== true) {
      P.starter = true;
      profile.ads.offerShown.starter = true;
      grantRewardNow({ ...(isObj(STARTER_CFG.grants) ? STARTER_CFG.grants : {}) });
      changed = true;
    } else if (base === 'pass') {
      if (metaFn('battlepass', 'grantPremium')) {
        // 2.0.1 review: a grant that threw is refused (null: never settled), not „had it already“
        if (!P.passSeasons.includes(season)) {
          if (metaCall('battlepass', 'grantPremium', profile, season, now(), { restored }) === undefined) return null;
          changed = true;
        }
      } else if (!P.passSeasons.includes(season)) {
        P.passSeasons.push(season);
        if (isObj(profile.pass) && (Number(profile.pass.season) | 0) === season) profile.pass.premium = true;
        changed = true;
      }
    }
  }
  if (!changed) return false;
  // a pass confirmed just after its season ended: the grant rolled the season over and paid the
  // ended season's reached rewards, premium included (meta/battlepass.grantPremium) – announced
  // like any season change (the sheets show the new season)
  const seasonAfter = isObj(profile.pass) ? Number(profile.pass.season) || 0 : 0;
  if (base === 'pass' && seasonBefore > 0 && seasonAfter > seasonBefore) announceSeason({ endedSeason: seasonBefore, season: seasonAfter, granted: [] });
  purchaseText = purchaseFeedback(base);
  checkAchievementsNow();
  saveNow();
  refreshProducts();
  refreshMenus();
  if (settingsOpen && base === 'noads') showSettingsScreen(); // Werbefrei status
  return true;
}

/** Buys a product through the purchase service (mock: clearly labelled test dialog). */
function purchaseProduct(id, source) {
  const pid = typeof id === 'string' ? id : '';
  if (!pid || !purchases || typeof purchases.purchase !== 'function') {
    ui.toast(t('Käufe sind gerade nicht verfügbar'), 'warn');
    return Promise.resolve({ ok: false, id: pid, error: 'unavailable' });
  }
  if (purchaseBusy || overlayDepth > 0) return Promise.resolve({ ok: false, id: pid, error: 'busy' });
  // 2.0: never money for nothing – no booster whose days the 56-day cap would cut, nothing the store did
  // not return (no guessed price); the shop shows the same text instead of a buy button
  const block = metaCall('views', 'productBlock', profile, pid, now(), storeProducts());
  if (isObj(block)) {
    const icon = block.reason === 'boost' ? 'clock' : 'info';
    if (block.reason === 'store') refreshProducts(); // offline at start, say: ask the store again
    // 2.0 audit: only a button drawn before the block gets here – its screen says why. The shop shows the
    // block in the row and the short text in its own line, the pass sheet in its status line (global toasts
    // wait while they are open and would only come after them); the offer card has no place for it: it
    // closes, and the toast says why
    if (source === 'offer' && popup === 'offer') closePopup();
    else refreshMenus();
    if (source !== 'shop' && source !== 'pass') ui.toast(String(block.text), 'info', { icon });
    if (source === 'shop') return Promise.resolve({ ok: false, id: pid, error: 'blocked', note: { text: String(block.short || block.text), kind: 'info', icon } });
    return Promise.resolve({ ok: false, id: pid, error: 'blocked' });
  }
  purchaseBusy = true;
  purchaseText = '';
  const season = pid === 'pass' ? currentSeason() : 0;
  pendingPassSeason = season;
  return runOverlay(() => purchases.purchase(pid, season ? passBuyInfo(season) : undefined)).then((res) => {
    purchaseBusy = false;
    const ok = !!(res && res.ok);
    // idempotent repeat of the service's onGrant (a purchase this device just completed)
    if (ok) applyPurchase((res && typeof res.id === 'string' && res.id) || pid, season ? { season, restored: false } : { restored: false });
    if (ok) playUiSound('purchase'); // test purchase granted
    pendingPassSeason = 0;
    // what came of it: this purchase, or what Google Play already held and the store adapter's restore
    // path brought back (error 'owned': nothing was charged)
    const e = ok || !isObj(res) ? '' : String(res.error || '');
    const brought = purchaseText !== '' && (ok || e === 'owned');
    // shop, pass sheet and offer card show the new state themselves; elsewhere a toast confirms it
    const pack = isObj(PRODUCTS_CFG[pid]) && PRODUCTS_CFG[pid].type === 'consumable'; // 2.0 credit pack
    if (brought && (pack || (source !== 'shop' && source !== 'pass' && source !== 'offer'))) {
      ui.toast(purchaseText, 'good', { icon: pid === 'noads' ? 'ad' : pid === 'pass' ? 'premium' : pack ? 'credits' : 'gift' });
    }
    // 2.0 audit: a purchase that did not go through says why – only a cancellation is „Kauf
    // abgebrochen“. The shop names it in its own short line (global toasts wait while it is open)
    const note = brought ? (e === 'owned' ? { text: purchaseText, short: purchaseText, kind: 'good', icon: 'restore' } : null) : purchaseNote(e, res);
    if (note && source === 'shop') res.note = { text: note.short, kind: note.kind, icon: note.icon };
    // … and a pending payment in full as well: it arrives by itself later, also after the shop closed
    if (note && !brought && (source !== 'shop' || e === 'pending')) ui.toast(note.text, note.kind, { icon: note.icon });
    refreshMenus();
    return res || { ok: false, id: pid, error: 'failed' };
  });
}

/**
 * 2.0 audit: what a purchase that did not go through tells the player (e = its error) – never „Kauf
 * abgebrochen“ for anything but a cancellation. → { text, short, kind, icon } (text: a toast, short:
 * the shop's one-line snack), null for a cancellation or 'busy' (the shop's „Kauf abgebrochen“).
 */
function purchaseNote(e, res) {
  // Google Play: the payment is not confirmed yet (e.g. cash at a shop) – it arrives by itself later
  if (e === 'pending') return { text: t('Zahlung ausstehend – der Kauf kommt automatisch, sobald sie bestätigt ist'), short: t('Zahlung ausstehend'), kind: 'info', icon: 'gift' };
  // Google Play holds it already and nothing came back now: an older purchase was only finished (retry:
  // it can be bought right now – a stuck credit pack, an ended season's pass) or it is simply owned
  if (e === 'owned') {
    return isObj(res) && res.retry === true
      ? { text: t('Ein früherer Kauf war noch offen – bitte noch einmal versuchen'), short: t('Bitte noch einmal versuchen'), kind: 'info', icon: 'restore' }
      : { text: t('Schon gekauft – es wurde nichts berechnet'), short: t('Schon gekauft'), kind: 'info', icon: 'restore' };
  }
  // no connection to Google Play, billing unavailable, the product not set up (Play adapter)
  if (e === 'unavailable') {
    return NATIVE_APP
      ? { text: t('Google Play ist gerade nicht erreichbar – bitte später erneut versuchen'), short: t('Google Play nicht erreichbar'), kind: 'warn', icon: 'warn' }
      : { text: t('Käufe sind gerade nicht verfügbar'), short: t('Kauf nicht möglich'), kind: 'warn', icon: 'warn' };
  }
  // the web demo sells no credit packs and no booster (services/purchases.js) – 2.0.4: nor the exclusive skins
  if (e === 'app-only') {
    const def = isObj(res) && typeof res.id === 'string' && isObj(PRODUCTS_CFG[res.id]) ? PRODUCTS_CFG[res.id] : null;
    const skin = !!def && def.type !== 'consumable' && isObj(def.grants) && typeof def.grants.skin === 'string';
    return { text: skin ? t('Exklusive Skins gibt es nur in der Android-App.') : t('Credit-Pakete und Booster gibt es nur in der Android-App.'), short: t('Nur in der Android-App'), kind: 'info', icon: 'phone' };
  }
  return null;
}

/**
 * Einstellungen → „Käufe wiederherstellen": the store's purchases back into the profile. → the restored
 * ids, or false when the store could not be asked (offline, billing unavailable: the Play adapter's
 * restore() rejects) – the settings then say „Wiederherstellen fehlgeschlagen“, never „Keine Käufe
 * gefunden“ (2.0 audit).
 */
function restorePurchases() {
  if (!purchases || typeof purchases.restore !== 'function') {
    ui.toast(t('Wiederherstellen nicht möglich'), 'warn');
    return Promise.resolve(false);
  }
  if (purchaseBusy || overlayDepth > 0) return Promise.resolve(false);
  purchaseBusy = true;
  const ask = () =>
    Promise.resolve(purchases.restore()).catch((err) => {
      console.warn('[VOID RUNNERS] restore failed:', err && err.message ? err.message : err);
      return null;
    });
  return runOverlay(ask).then((ids) => {
    purchaseBusy = false;
    if (!Array.isArray(ids)) {
      ui.toast(t('Wiederherstellen fehlgeschlagen – bitte später erneut versuchen.'), 'warn', { icon: 'restore' });
      return false;
    }
    const list = ids.filter((x) => typeof x === 'string');
    // onGrant already applied every restored product (the pass with its season); this only
    // repeats the season-less ones in case a store adapter reports them without onGrant
    for (const id of list) if (isObj(PRODUCTS_CFG[id]) && PRODUCTS_CFG[id].type === 'nonconsumable') applyPurchase(id, null); // 2.0: bundle, skins too
    ui.toast(list.length ? t('Käufe wiederhergestellt') : t('Keine Käufe gefunden'), list.length ? 'good' : 'info', { icon: 'restore' });
    refreshProducts();
    if (settingsOpen) showSettingsScreen(); // Werbefrei status
    return list;
  });
}

// ---------------------------------------------------------------------------------------------
// menu, shop, settings

function syncMenuView() {
  const sel = profile && profile.selected ? profile.selected : {};
  const zones = Array.isArray(CONFIG.zones) ? CONFIG.zones : [];
  const zone = zones[clamp(sel.zone | 0, 0, Math.max(0, zones.length - 1))] || null;
  const ch = CONFIG.characters && CONFIG.characters[sel.character];
  menuView.palette = zone && zone.palette ? zone.palette : null;
  menuView.accent = (zone && zone.palette && zone.palette.accent) || '#3ef6ff';
  // stage 3: the selected skin replaces the character colour (ship, glow, engine flame)
  const skin = skinNow();
  const ship = (skin && skin.color) || (ch && ch.color) || (CONFIG.colors && CONFIG.colors.player) || '#3ef6ff';
  const trail = (skin && skin.trail) || ship;
  const fx = (skin && skin.effect) || null; // 2.0: the menu ship previews the skin's effect
  if (ship !== menuView.shipColor || trail !== menuView.trailColor || fx !== menuView.fx) {
    menuView.shipColor = ship;
    menuView.trailColor = trail;
    menuView.fx = fx;
    safe(() => renderer.prewarmShip(ship, trail, fx), 'prewarmShip'); // built now, not on the next menu frame
  }
  menuView.calm = !!(REDUCED_MOTION_MQ && REDUCED_MOTION_MQ.matches); // slower drift and bobbing
  menuDirty = true;
}

/**
 * Where the canvas ship idles in the menu: an element marked [data-menu-ship] gets the full ship;
 * when the menu shows its own ship icon (.vr-char-ship) the canvas only adds a soft light behind
 * it (never two hulls); without either the ship idles at the renderer's default spot.
 */
function updateMenuAnchor() {
  let x = -1;
  let y = -1;
  let hull = true;
  try {
    let el = uiRoot.querySelector('[data-menu-ship]');
    if (!el) {
      el = uiRoot.querySelector('.vr-menu .vr-char-ship');
      if (el) hull = false;
    }
    if (el) {
      const r = el.getBoundingClientRect();
      const a = canvas.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        x = r.left + r.width / 2 - a.left;
        y = r.top + r.height / 2 - a.top;
      }
    }
  } catch {
    // no layout yet
  }
  renderer.setMenuAnchor(x, y, hull);
}

/**
 * MenuModel for the UI. Stage 3: with a skin selected, the selected runner is shown in the skin's
 * colour (the carousel ship, its halo and card) – that is how it will fly; other runners keep their
 * own colour until picked. The meta model is copied, never mutated; `skin` is extra information.
 * The tinted runner keeps its own colour as `ownColor`: the skin bar's Werkslack chip (a skin without
 * a colour of its own) shows that one (2.0.3, a phone with 2.0.2: it took the tint and turned
 * yellow with Sonnensturm on).
 */
function menuModelNow() {
  let mm = rankTileModel(metaCall('views', 'menuModel', profile, now(), storeProducts())); // 2.0: the offer's store price
  // 2.2 C: the DAILY tile's dot for the week only while the window shows the week (CONFIG.weekly.needServer)
  if (isObj(mm) && mm.weekly && !weeklyShown()) mm = { ...mm, weekly: null };
  // 2.2 A: debug 0's test unlock (dev hosts, never saved) – the tile as the meta layer builds it for an open abyss,
  // chosen or not as debug 0's own choice says (selectAbyss refuses a locked abyss, so nothing of it reaches the save)
  if (isObj(mm) && !mm.abyss && devAbyssOn()) {
    const zb = Array.isArray(profile.zoneBest) ? profile.zoneBest.slice() : [];
    zb[3] = { ...(isObj(zb[3]) ? zb[3] : {}), cleared: true };
    const test = metaCall('views', 'menuModel', { ...profile, zoneBest: zb, selected: { ...profile.selected, abyss: devAbyss.selected } }, now(), storeProducts());
    if (isObj(test) && isObj(test.abyss)) mm = { ...mm, abyss: test.abyss };
  }
  const skin = isObj(mm) ? skinNow() : null;
  if (!skin) return mm;
  const sel = isObj(mm.character) ? mm.character.id : profile && profile.selected && profile.selected.character;
  const out = { ...mm, skin: { id: profile.cosmetics && profile.cosmetics.selected, color: skin.color, trail: skin.trail } };
  const tint = (c) => ({ ...c, color: skin.color, ownColor: c.color });
  if (isObj(mm.character)) out.character = tint(mm.character);
  if (Array.isArray(mm.characters)) out.characters = mm.characters.map((c) => (isObj(c) && c.id === sel && c.owned !== false ? tint(c) : c));
  return out;
}

function shopModelNow() {
  // now: the pass season the PREMIUM tab shows (the profile's lastSeenAt otherwise)
  return metaCall('views', 'shopModel', profile, storeProducts(), now());
}

function refreshShop() {
  if (!shopOpen) return;
  const sm = shopModelNow();
  if (sm) ui.updateShop(sm);
}

/** Keeps every visible model fresh after a change (menu, shop, pass sheet). */
function refreshMenus() {
  if (scene !== 'menu') return;
  syncMenuView();
  refreshShop();
  if (popup === 'pass') updatePassScreen();
  const mm = menuModelNow();
  if (mm) ui.updateMenu(mm);
  menuAnchorAcc = MENU_ANCHOR_EVERY;
}

const menuHandlers = {
  onStart: () => {
    if (scene !== 'menu') return;
    startRun();
  },
  onShop: () => openShop(),
  onCharacter: (id) => select('character', id),
  onZone: (index) => select('zone', index),
  onSettings: () => openSettings(),
  onBuyCharacter: (id) => buy('character', id),
  // 2.0 Phase 3: the skin bar under the runner card
  onSkin: (id) => select('skin', id),
  onSkinShop: () => openShop('skins'),
  // stage 3
  onDaily: () => openDaily(),
  onMissions: () => openMissions(),
  onLogin: () => openLogin(),
  onPass: () => openPass(),
  onCollection: () => openCollection(),
  onMastery: (runnerId) => openMastery(runnerId), // 2.1: the runner card's mastery badge
  onRelic: () => openRelics(), // 2.2: the RELIKT field under the zones (shown once a relic is unlocked)
  onAbyss: (on) => select('abyss', on === true), // 2.2 A: the DER ABGRUND tile (A2-SCHNITTSTELLE.md §1)
  onAchievements: () => openAchievements(),
  onMining: () => claimMiningNow(),
  onOffer: () => openOffer(),
};

/** Leaves whatever is open and shows the menu (falls back to a run when there is no menu). */
function openMenu() {
  if (!menuAvailable()) {
    startRun();
    return false;
  }
  const afterAd = scene === 'results' && phase === 'interstitial'; // MENÜ after a death that showed an interstitial
  syncProfile();
  if (dayCheck()) saveSoon();
  const model = menuModelNow();
  if (!model) {
    startRun();
    return false;
  }
  leaveRunScreens();
  ui.hud.hide();
  scene = 'menu';
  followOrientation(); // 2.0: one chosen during the run applies now
  phase = 'menu';
  phaseT = 0;
  loop.paused = true; // no simulation in the menu
  loop.timeScale = 1;
  slowT = 0;
  input.reset();
  coveredT = 0;
  menuAcc = MENU_FRAME;
  menuLiveAcc = 0;
  syncMenuView();
  ui.showMenu(model, menuHandlers);
  menuAnchorAcc = MENU_ANCHOR_EVERY;
  checkAchievementsNow(); // safety net: reached outside a run and not checked yet (e.g. a save from another window)
  menuAfterAd = afterAd; // every other way into the menu clears the hold
  popupCheckT = AUTO_POPUP_DELAY; // login bonus / starter offer slide in once the menu stands
  autoSheetShown = false;
  announceUpdate(); // stage 4: a new version waits (once)
  startAds();
  refreshMissingPrices(); // 2.0: the starter offer waits for the store's price – ask again if it is missing
  return true;
}

/**
 * The app's ad SDK (src/native/ads-admob.js) asks for consent – Google's form, a dialog over the
 * game – and starts preloading only on a calm screen: the menu, or the results from the second run
 * on (the first start stays free of popups). Idempotent; the web mock has no start().
 */
function startAds() {
  if (!ads || typeof ads.start !== 'function' || botEnabled) return;
  safe(() => ads.start(), 'ads.start');
}

/** Opens the shop (tab: 'upgrades' | 'characters' | 'weapons' | 'skins' | 'premium', optional). */
function openShop(tab) {
  if (scene !== 'menu' || !ui.has('showShop')) return false;
  if (popup) closePopup();
  syncProfile();
  const model = shopModelNow();
  if (!model) return false;
  shopOpen = true;
  coveredT = 0;
  const o = {
    onBuy: (kind, id) => buy(kind, id),
    onSelectCharacter: (id) => select('character', id),
    // stage 3: SKINS + PREMIUM tabs
    onSelectSkin: (id) => select('skin', id),
    onBuyProduct: (id) => purchaseProduct(id, 'shop'),
    onClose: closeShop,
    // 2.0: only the web demo's mock purchases are test purchases – the app sells through Google Play
    demo: !NATIVE_APP,
    // 2.0 audit: the web demo sells no credit packs and no booster (services/purchases.js: free test
    // purchases must never reach the global online board) – PREMIUM shows them as app-only; 2.0.4: nor the
    // exclusive skins (appOnly – SKINS and PREMIUM say so, one bought before stays wearable)
    appOnly: NATIVE_APP ? [] : Object.keys(PRODUCTS_CFG).filter((id) => isObj(PRODUCTS_CFG[id]) && (PRODUCTS_CFG[id].type === 'consumable' || PRODUCTS_CFG[id].appOnly === true)),
  };
  if (typeof tab === 'string' && tab) o.tab = tab;
  ui.showShop(model, o);
  refreshMissingPrices(); // 2.0: PREMIUM / SKINS rows without the store's price come back with it
  return true;
}

function closeShop() {
  if (!shopOpen) return;
  shopOpen = false;
  ui.hideShop();
  coveredT = 0;
  refreshMenus();
}

function settingsOptions() {
  return {
    onSetting,
    onClose: closeSettings,
    onDebug: toggleDebug,
    // stage 3
    profileName: profile && typeof profile.name === 'string' ? profile.name : '',
    onName: setProfileName,
    noAds: isNoAds(),
    onRestore: restorePurchases,
    // stage 4: „Vollbild" row (null hides it: no Fullscreen API, or already running as an app)
    fullscreen: fullscreenNow(),
    // „Rechtliches" (§15.5): the privacy / imprint pages from CONFIG.legal (empty = no row) and the ad
    // consent form – only when the ad service says the consent must stay changeable (UMP 'REQUIRED')
    privacyUrl: LEGAL.privacyUrl,
    imprintUrl: LEGAL.imprintUrl,
    onPrivacyOptions: privacyOptionsRequired() ? showPrivacyOptions : undefined,
    // 2.0 global leaderboard: „Online-Profil löschen" while this device has an account (PLAN §5)
    online: onlineBoard && onlineBoard.identity().registered ? { name: onlineBoard.identity().name, code: onlineBoard.identity().code } : null,
    onDeleteOnline: onlineBoard && onlineBoard.identity().registered ? deleteOnlineProfile : undefined,
    // 2.0 Phase 8: the level Auto runs on right now („Grafik" note)
    qualityNow: quality.params.label,
  };
}

// --- 2.0 global online leaderboard (PLAN-LEADERBOARD.md; src/services/online-board.js) ----------------
// Off until CONFIG.online.endpoint is set (L6); a dev host can use the local server instead:
// ?lb=http://localhost:8787 (tools/lb-dev-server.mjs). Never in the game loop: the outbox is sent at
// start, back in the app, online again, after registering and after each finished run (async).

function onlineEndpoint() {
  // development hosts (localhost, the QA runs, the bot) never reach the live server by accident: only
  // with ?lb=<url> (the local tools/lb-dev-server.mjs, or the live address on purpose)
  if (DEV_HOST) return params.get('lb') || '';
  if (DEV_BUILD) return ''; // the DEV app (its cheats) never reaches the live leaderboard
  return CONFIG.online && typeof CONFIG.online.endpoint === 'string' ? CONFIG.online.endpoint : '';
}

function initOnline() {
  if (onlineBoard !== null || botEnabled) return;
  const endpoint = onlineEndpoint();
  if (!endpoint) return;
  import('./services/online-board.js').then(
    (m) => {
      if (onlineBoard !== null || !m || typeof m.createOnlineBoard !== 'function') return;
      const b = m.createOnlineBoard({ endpoint, onResult: onOnlineResult });
      if (!b || !b.enabled) return;
      onlineBoard = b;
      lbRegistered = b.identity().registered;
      for (const run of lbWaiting.splice(0)) b.enqueue(run);
      menuHandlers.onRanking = () => openRanking();
      window.addEventListener('online', () => flushOnline());
      flushOnline();
      if (!restoreRank()) refreshRankTile();
      refreshMenus();
    },
    (err) => warnModule('./services/online-board.js', err),
  );
}

/**
 * 2.0 audit: the web demo's test purchases are free – a profile that ever got gameplay value from one
 * (services/purchases.js demoBoosted: the starter pack or the bundle, the premium pass, a credit pack or
 * the booster) never reaches the global online board. Without the demo store module nothing can tell,
 * so nothing is sent (fail closed). In the Android app every purchase is real: always false.
 */
function demoBoosted() {
  if (NATIVE_APP) return false;
  const P = meta.purchaseService;
  if (!P || typeof P.demoBoosted !== 'function') return true;
  return safe(() => P.demoBoosted(profile), 'demoBoosted') !== false;
}

/**
 * 2.2 C: the way a finished run takes to the global board, by the markers its summary carries (game/world.js
 * getRunSummary, fallbackSummary; ranking.js isV2Run reads the same ones):
 *   'v1'  no marker – a normal or a daily run, exactly as before 2.2 (toRun, POST /v1/scores)
 *   'v2'  a weekly run that plays its week's plan row (runner, zone, mutators in order, heat 0 – what the server's
 *         checkRunV2 and recordWeekly ask), or a relic run whose relic the server judges: an entry in RELIC_LIMITS,
 *         read at every booking (an entry taken out keeps that relic's runs home)
 *   null  anything else: a daily with a marker, a week with a relic, a week without its row, any other relic –
 *         such a run stays on the device (fail closed; the server would refuse it, or count it wrongly)
 * 2.2 A: any abyss marker decides first – the fields of abyss.ABYSS_MARKERS, the test progression and missions use
 *   (abyss.hasAbyssMarker). Written out here: tests/weekly-app.test.mjs runs onlinePath on its own, with weekPlan,
 *   RELIC_LIMITS and isObj alone, and tests/abyss-app.test.mjs holds the two lists equal. 'v2' only for an abyss run
 *   as the server judges it (ranking.checkAbyssRun) – its depth a whole number in 1..ABYSS_LIMITS.depthMax, zone 4 at
 *   heat 0, no daily, no relic, no week – and never a test run (abyssDev); any other abyss marker: null.
 */
function onlinePath(s) {
  const set = (k) => s[k] !== undefined && s[k] !== null;
  if (['abyss', 'abyssBosses', 'abyssCap', 'abyssDev', 'depth'].some(set)) {
    if (s.daily !== false || set('abyssDev')) return null;
    // no relic, no week – nor a marker a summary never carries (mode, week, depth: a run's own fields, ranking.toRunV2)
    if (set('relic') || set('weekly') || set('mutators') || set('mode') || set('week') || set('depth')) return null;
    const max = isObj(ABYSS_LIMITS) && Number.isInteger(ABYSS_LIMITS.depthMax) ? ABYSS_LIMITS.depthMax : 0;
    if (!Number.isInteger(s.abyss) || s.abyss < 1 || s.abyss > max) return null;
    return s.zoneIndex === 3 && s.heat === 0 ? 'v2' : null;
  }
  const relic = set('relic') && s.relic !== '';
  const weekly = set('weekly') || set('mutators') || set('mode') || set('week');
  if (!relic && !weekly) return 'v1';
  if (s.daily === true) return null; // the daily never carries a marker of the v2 path
  if (weekly) {
    const plan = !relic && !set('mode') && !set('week') && typeof s.weekly === 'string' ? weekPlan(s.weekly) : null;
    if (!plan || s.seed !== plan.seed || s.characterId !== plan.characterId || s.zoneIndex !== plan.zoneIndex || s.heat !== 0) return null;
    const ids = Array.isArray(s.mutators) ? s.mutators : null;
    return ids && ids.length === plan.mutators.length && ids.every((id, i) => id === plan.mutators[i]) ? 'v2' : null;
  }
  const limits = typeof s.relic === 'string' && isObj(RELIC_LIMITS) && Object.prototype.hasOwnProperty.call(RELIC_LIMITS, s.relic) ? RELIC_LIMITS[s.relic] : null;
  return isObj(limits) ? 'v2' : null;
}

/**
 * A finished run → the outbox (also before registering: sent once there is an account, ≤ 14 days).
 * endedAt: when it ended (default now). version: the build that played it (default this one) – a run
 * of an older build booked only now (a snapshot of the last version) keeps its own, so the server's
 * MIN_VERSION still judges it. A run credited at the start before initOnline made the board (the app
 * died during the revive video, a snapshot that cannot go on) waits in lbWaiting.
 */
function queueOnline(summary, endedAt, version) {
  if (botEnabled || (DEV_CHEATS && debugEnabled) || !isObj(summary) || summary.abandoned) return; // cheats never reach the list
  // 2.2 C: a weekly run the dev tools started (__vr.startWeekly, ?week=: no date check) never reaches a board – on
  // any host, with or without the debug switch (its runId keeps the mark through a snapshot and a pending death)
  if (devWeekRun(summary.runId)) return;
  // 2.2 C: the way by the summary's markers (onlinePath). This one guard covers every booking – commitRun,
  // bookLostRun, creditPendingDeath – as their summaries carry the markers (getRunSummary, fallbackSummary).
  // Fail closed: a marker that does not fit (a relic the server does not judge, a week without its plan row) stays off.
  const path = onlinePath(summary);
  if (path === null) return;
  if (!onlineBoard && !onlineEndpoint()) return; // the leaderboard is off
  if (demoBoosted()) return; // free demo purchases never reach the global board either
  let run;
  try {
    const extra = { endedAt: typeof endedAt === 'number' && endedAt > 0 ? endedAt : Date.now() };
    if (typeof version === 'string' && version) extra.version = version;
    run = toRun(summary, extra);
    // 2.2 C: a weekly or relic run – toRun plus its markers (ranking.js toRunV2): the online board keeps it in its
    // second outbox and sends it over /v2 once the server said it knows /v2; never over v1. 2.2 A: an abyss run too
    // (mode 'abyss', its depth; the ABGRUND board alone)
    if (path === 'v2') run = toRunV2(summary, extra);
  } catch (err) {
    reportError(err, 'online.enqueue');
    return;
  }
  if (!onlineBoard) {
    if (lbWaiting.length < 5) lbWaiting.push(run);
    return;
  }
  try {
    onlineBoard.enqueue(run);
  } catch (err) {
    reportError(err, 'online.enqueue');
    return;
  }
  flushOnline();
}

function flushOnline() {
  if (!onlineBoard) return;
  clearTimer(onlineTimer);
  onlineTimer = 0;
  // never while a run is played (§24): a backoff timer or the 'online' event during a run tries again
  // later; the run's own end (commitRun → queueOnline, world dead or extracted) sends at once
  if (scene === 'run' && world && world.state !== 'dead' && world.state !== 'extracted') {
    onlineTimer = setTimer(flushOnline, 30000);
    return;
  }
  onlineBoard.flush().then((r) => {
    if (!onlineBoard || !r) return;
    const next = onlineBoard.nextTryAt();
    if (r.pending > 0 && next > 0) onlineTimer = setTimer(flushOnline, Math.max(1000, Math.min(3600000, next - Date.now())));
    if (setOnlineIdentity()) return;
    if (r.sent > 0 && popup === 'ranking') loadRanking(rankingBoard());
  });
}

/**
 * After an answer: did the server forget the account (a 401 – deleted on request, by moderation, a
 * test-data wipe)? Then the tile and an open RANGLISTE show the registration again (with a note and
 * the old name); the waiting runs go to the new account. → true when it just got lost.
 */
function setOnlineIdentity() {
  if (!onlineBoard) return false;
  const was = lbRegistered;
  lbRegistered = onlineBoard.identity().registered;
  if (!was || lbRegistered) return false;
  setLbRank(null, true);
  lbView.loading = false;
  lbView.entries = [];
  lbView.loaded = null;
  lbView.me = null;
  lbView.meBy = {};
  pushRanking();
  refreshMenus();
  return true;
}

/** A run reached the server: new all-time record → toast with the rank. */
function onOnlineResult(res) {
  // 2.2 A: an abyss run counts on the ABGRUND board alone – its own toast; the menu's rank stays ALLZEIT's
  const ab = res && res.boards && !res.duplicate && !res.flagged ? res.boards[ABYSS_BOARD] : null;
  if (isObj(ab) && ab.improved === true && Number.isInteger(ab.rank) && ab.rank > 0) rankToast(ab.rank, ABYSS_BOARD);
  const a = res && res.boards ? res.boards.alltime : null;
  if (!a || res.duplicate || res.flagged || !a.rank) return;
  setLbRank(a.rank);
  if (a.improved) rankToast(a.rank);
  refreshMenus();
}

/** „Neuer Rang N weltweit" – never over a run (a late answer about an earlier one): it waits for the results or the menu. */
function rankToast(rank, board) {
  const abyss = board === ABYSS_BOARD; // 2.2 A: „Platz 3 im Abgrund"
  if (scene === 'run') {
    if (abyss) lbHeldAbyss = lbHeldAbyss > 0 ? Math.min(lbHeldAbyss, rank) : rank;
    else lbHeldRank = lbHeldRank > 0 ? Math.min(lbHeldRank, rank) : rank;
    clearTimer(lbHeldTimer);
    lbHeldTimer = setTimer(() => {
      const held = lbHeldRank;
      const heldAbyss = lbHeldAbyss;
      lbHeldRank = 0;
      lbHeldAbyss = 0;
      if (held > 0) rankToast(held);
      if (heldAbyss > 0) rankToast(heldAbyss, ABYSS_BOARD);
    }, 1000);
    return;
  }
  if (abyss) ui.toast(t('Platz {0} im Abgrund', fmtInt(rank)), 'epic', { icon: 'podium' });
  else ui.toast(t('Neuer Rang {0} weltweit', fmtInt(rank)), 'epic', { icon: 'podium' });
}

/** lbRank = rank (null = none yet), kept with its time; clear: forget it (deleted or lost account). */
function setLbRank(rank, clear) {
  lbRank = Number.isInteger(rank) && rank > 0 ? rank : null;
  try {
    if (clear) localStorage.removeItem(LB_RANK_KEY);
    else localStorage.setItem(LB_RANK_KEY, JSON.stringify({ rank: lbRank, at: Date.now() }));
  } catch {
    // storage blocked: the next start asks the server
  }
}

/** The kept rank, while fresh and the device has an account → true (no request needed). */
function restoreRank() {
  if (!onlineBoard || !onlineBoard.identity().registered) return false;
  let v = null;
  try {
    v = JSON.parse(localStorage.getItem(LB_RANK_KEY) || 'null');
  } catch {
    v = null;
  }
  const age = isObj(v) && typeof v.at === 'number' ? Date.now() - v.at : -1;
  if (age < 0 || age > LB_RANK_FRESH_MS || !(v.rank === null || (Number.isInteger(v.rank) && v.rank > 0))) return false;
  lbRank = v.rank;
  return true;
}

function refreshRankTile() {
  if (!onlineBoard || !onlineBoard.identity().registered) return;
  onlineBoard.me('alltime').then((m) => {
    if (setOnlineIdentity() || !m || m.error) return;
    setLbRank(m.rank);
    refreshMenus();
  });
}

/** The hub tile's line: „Platz 37" (registered with a result), „–" (none yet), „NEU" (not registered). */
function rankTileModel(mm) {
  if (!onlineBoard || !isObj(mm)) return mm;
  return { ...mm, ranking: { registered: onlineBoard.identity().registered, rank: lbRank } };
}

function rankingBoards() {
  const boards = [
    // 2.0: what each board compares – the daily is the fair one (same world, no shop bonuses)
    { id: 'alltime', label: t('ALLZEIT'), note: t('Mit deinen Upgrades, Runnern und Waffen') },
    { id: 'daily-' + dayOf(Date.now()), label: t('DAILY HEUTE'), note: t('Fair: gleiche Welt für alle, ohne Shop-Boni') },
  ];
  // 2.2 C: the week's board – only once the server said it knows /v2 (before, no weekly run reaches it) and while
  // this week has a row in the plan
  const week = weekKeyOf(Date.now());
  if (onlineApi() >= 2 && week && weekPlan(week)) boards.push({ id: 'weekly-' + week, label: t('WOCHE'), note: t('Fair: die ganze Woche gleiche Welt für alle, ohne Shop-Boni') });
  // 2.2 A: the ABGRUND board – once the abyss is open (dev hosts: also debug 0's test unlock) and the server knows /v2
  // (before, no abyss run reaches it)
  if (onlineApi() >= 2 && (abyssOpen() || devAbyssOn())) boards.push({ id: ABYSS_BOARD, label: t('ABGRUND'), note: t('Beste Tiefe – mit deinen Upgrades') });
  return boards;
}

/** 2.2 A: TEMPEST beaten once – the abyss is open (abyss.abyssUnlocked). */
function abyssOpen() {
  return !!profile && metaCall('abyss', 'abyssUnlocked', profile) === true;
}

/** 2.2 A: a score of the ABGRUND board as its parts (ranking.abyssScoreParts) and the frame its depth earns – null without a depth. */
function abyssRowParts(score) {
  const p = Number.isInteger(score) && score > 0 ? abyssScoreParts(score) : null;
  if (!isObj(p) || !(p.depth >= 1)) return null;
  return { depth: p.depth, time: p.time, frame: metaCall('abyss', 'abyssFrame', p.depth) || '' };
}

/**
 * The board to show: a daily tab of an earlier day (the sheet was left on it before 00:00 UTC) moves on to today's;
 * 2.2 C: a week's tab to this week's – and to ALLZEIT once the week's board is not offered (rankingBoards).
 */
function rankingBoard() {
  const board = currentBoard(lbView.board, Date.now());
  return rankingBoards().some((b) => b.id === board) ? board : 'alltime';
}

/** 2.2 C: 2 once the online board heard from the server that it knows /v2 (online-board api()), else 1 – fail closed. */
function onlineApi() {
  if (!onlineBoard || typeof onlineBoard.api !== 'function') return 1;
  return safe(() => onlineBoard.api(), 'online.api') === 2 ? 2 : 1;
}

/**
 * 2.2 C: the server's plan row in a week board's answer (online-board top: { week, seed, characterId, zoneIndex,
 * mutators, minVersion } | null) is the app's own (weekPlan) – else that board's list belongs to another plan.
 */
function samePlanRow(plan, board) {
  const own = typeof board === 'string' && board.startsWith('weekly-') ? weekPlan(board.slice(7)) : null;
  if (!own || !isObj(plan) || !Array.isArray(plan.mutators) || plan.mutators.length !== own.mutators.length) return false;
  if (!own.mutators.every((id, i) => plan.mutators[i] === id)) return false;
  return plan.week === own.week && plan.seed === own.seed && plan.characterId === own.characterId && plan.zoneIndex === own.zoneIndex && plan.minVersion === own.minVersion;
}

/** Results waiting to be sent – 2.2 C: the weekly and relic runs only once the server knows /v2 (before, they wait for its update, not for a connection). */
function onlinePending() {
  const st = onlineBoard.state();
  const n = Number(st.pending) || 0;
  const v2 = Number(st.pending2) || 0;
  return Math.max(0, onlineApi() >= 2 ? n : n - v2);
}

function rankingModel() {
  const idn = onlineBoard.identity();
  const demo = demoBoosted(); // 2.0 review: the screen says why such a profile's runs never appear
  // a lost account (the server no longer knows it): a note, and its old name as the suggestion
  if (!idn.registered) return { view: 'register', suggestion: idn.lost || lbSuggestion, lost: !!idn.lost, demo };
  return {
    view: 'list',
    demo,
    board: lbView.board,
    boards: rankingBoards(),
    loading: lbView.loading,
    error: lbView.error,
    ...rankingRows(),
    code: idn.code,
    pending: onlinePending(),
  };
}

/**
 * The rows of the board on screen (entries, the own row me). 2.2 A: on the ABGRUND board each one carries its score's
 * parts – abyss: { depth, time, frame } (abyssRowParts; me from its best) – for the screen's „Tiefe 14 · 31:20".
 */
function rankingRows() {
  const entries = lbView.loaded === lbView.board ? lbView.entries : [];
  const me = lbView.me;
  if (lbView.board !== ABYSS_BOARD) return { entries, me };
  return {
    entries: Array.isArray(entries) ? entries.map((e) => (isObj(e) ? { ...e, abyss: abyssRowParts(e.score) } : e)) : [],
    me: isObj(me) ? { ...me, abyss: abyssRowParts(me.best) } : me,
  };
}

function rankingHandlers() {
  return {
    onClose: () => popupClosed('ranking'),
    onCheckName: (name) => onlineBoard.checkName(name),
    onRegister: (name) =>
      onlineBoard.register(name).then((r) => {
        if (r && r.ok) {
          lbRegistered = true;
          lbView.meBy = {}; // a new account: no row of the old one
          ui.toast(t('Willkommen in der Rangliste, {0}!', r.name), 'good', { icon: 'podium' });
          flushOnline(); // the runs that waited for an account
          if (popup === 'ranking') {
            pushRanking();
            loadRanking(rankingBoard());
          }
          refreshMenus();
        }
        return r;
      }),
    onBoard: (id) => loadRanking(id),
    onRefresh: () => loadRanking(rankingBoard()),
  };
}

function pushRanking() {
  if (popup === 'ranking' && onlineBoard) ui.showRanking(rankingModel(), rankingHandlers());
}

function openRanking() {
  if (scene !== 'menu' || !profile || !onlineBoard || !ui.has('showRanking')) return false;
  syncProfile();
  if (!lbSuggestion) lbSuggestion = suggestName(profile.name, String(1000 + Math.floor(Math.random() * 9000)));
  lbView.board = rankingBoard(); // never yesterday's daily as if it were today's
  const shown = showPopup('ranking', () => ui.showRanking(rankingModel(), rankingHandlers()));
  if (shown && onlineBoard.identity().registered) loadRanking(lbView.board);
  return shown;
}

/** Top 100 + own row of `board` (async; the screen shows the last list meanwhile). */
function loadRanking(board) {
  if (!onlineBoard || !onlineBoard.identity().registered) return;
  const seq = ++lbView.seq;
  lbView.board = board;
  lbView.loading = true;
  lbView.error = null;
  if (lbView.loaded !== board) lbView.me = null;
  pushRanking();
  Promise.all([onlineBoard.top(board, 100), onlineBoard.me(board)]).then(([top, me]) => {
    if (seq !== lbView.seq || !onlineBoard) return;
    if (setOnlineIdentity()) return; // the account is gone: the registration shows instead
    const idn = onlineBoard.identity();
    lbView.loading = false;
    lbView.error = top.error || null;
    if (!top.error && typeof board === 'string' && board.startsWith('weekly-') && !samePlanRow(top.plan, board)) {
      // 2.2 C: the server plays another row this week (an older or newer worker, PLAN risk R9): its list is no
      // list of this week's challenge – the screen says so instead (error 'plan'), and shows none
      lbView.error = 'plan';
      if (lbView.loaded === board) {
        lbView.loaded = null;
        lbView.entries = [];
      }
    } else if (!top.error) {
      lbView.entries = top.entries;
      lbView.loaded = board;
    }
    if (!me.error) {
      lbView.me = { name: me.name || idn.name, rank: me.rank, best: me.best, gapUp: me.gapUp, total: me.total };
      lbView.meBy[board] = lbView.me;
    } else {
      // 2.0.1 review: a 429 (tabs switched quickly) or an outage keeps this board's row as last seen;
      // without one the row says why – before, a ranked player read „Noch kein gewerteter Run“
      lbView.me = lbView.meBy[board] || { name: idn.name, rank: null, best: null, gapUp: null, total: 0, error: me.error };
    }
    if (board === 'alltime' && !me.error) setLbRank(me.rank);
    pushRanking();
    refreshMenus();
  });
}

/** Settings → „Online-Profil löschen": the account and every result on the server, the key on the device. */
function deleteOnlineProfile() {
  if (!onlineBoard) return Promise.resolve({ ok: false, error: 'off' });
  return onlineBoard.remove().then((r) => {
    if (r && r.ok) {
      lbRegistered = false;
      setLbRank(null, true);
      lbView.entries = [];
      lbView.loaded = null;
      lbView.me = null;
      lbView.meBy = {};
      ui.toast(t('Online-Profil gelöscht'), 'info', { icon: 'check' });
      if (settingsOpen) showSettingsScreen();
      refreshMenus();
    }
    return r;
  });
}

/** The ad service needs a lasting „Datenschutz-Einstellungen (Werbung)" row (native AdMob + UMP; the mock never). */
function privacyOptionsRequired() {
  return !!ads && typeof ads.privacyOptionsRequired === 'function' && typeof ads.showPrivacyOptions === 'function' && safe(() => ads.privacyOptionsRequired(), 'ads.privacyOptionsRequired') === true;
}

/** Settings → „Datenschutz-Einstellungen (Werbung)": the consent form of the ad SDK (change or withdraw). */
function showPrivacyOptions() {
  if (!ads || typeof ads.showPrivacyOptions !== 'function') return Promise.resolve(false);
  return Promise.resolve(safe(() => ads.showPrivacyOptions(), 'ads.showPrivacyOptions')).catch((err) => {
    reportError(err, 'ads.showPrivacyOptions');
    return false;
  });
}

function showSettingsScreen() {
  ui.showSettings(profile.settings, settingsOptions());
}

function openSettings() {
  if (!ui.has('showSettings')) return false;
  if (popup) closePopup();
  syncProfile();
  settingsOpen = true;
  coveredT = 0;
  showSettingsScreen();
  return true;
}

function closeSettings() {
  if (!settingsOpen) return;
  settingsOpen = false;
  ui.hideSettings();
  coveredT = 0;
  refreshMenus();
}

/** Einstellungen → name for the leaderboard. Returns the name actually stored. */
function setProfileName(name) {
  if (!profile) return '';
  syncProfile();
  if (metaFn('profile', 'setProfileName')) {
    if (metaCall('profile', 'setProfileName', profile, name) === true) saveSoon();
    return typeof profile.name === 'string' ? profile.name : '';
  }
  const clean = sanitizeName(name);
  if (!clean) return profile.name || '';
  if (clean !== profile.name) {
    profile.name = clean;
    saveSoon();
  }
  return clean;
}

function select(kind, value) {
  syncProfile();
  if (kind === 'abyss') return selectAbyssNow(value === true);
  let ok;
  if (kind === 'character') ok = metaCall('shop', 'selectCharacter', profile, value);
  else if (kind === 'skin') ok = metaCall('cosmetics', 'selectSkin', profile, value);
  else ok = metaCall('shop', 'selectZone', profile, value | 0);
  // 2.2 A: a zone's tile leaves the abyss (selected.zone stays what it was while the abyss was chosen) – the zone it
  // chose, or the one that was chosen all along (selectZone has nothing to change then); never a locked one
  const zoneOk = kind === 'zone' && (ok === true || (!!profile && isObj(profile.selected) && (profile.selected.zone | 0) === (value | 0)));
  if (zoneOk && abyssChosen()) {
    metaCall('abyss', 'selectAbyss', profile, false);
    ok = true;
  }
  if (zoneOk && devAbyssOn() && devAbyss.selected) {
    devAbyss.selected = false; // debug 0's choice, in memory alone (nothing to save)
    refreshMenus();
  }
  if (ok === true) {
    saveSoon();
    refreshMenus();
    if (kind === 'zone') prefetchSong(zoneSongOf(value | 0)); // the next run's song downloads now (music on)
  }
  return ok === true;
}

/**
 * 2.2 A: the DER ABGRUND tile chosen (on) or left – abyss.selectAbyss, true only while the abyss is open; debug 0's
 * test unlock (a locked abyss on a dev host) keeps its choice in memory alone. → the choice now.
 */
function selectAbyssNow(on) {
  if (!profile) return false;
  let chosen = false;
  if (metaCall('abyss', 'abyssUnlocked', profile) === true) {
    const was = abyssChosen();
    chosen = metaCall('abyss', 'selectAbyss', profile, on) === true;
    if (chosen !== was) saveSoon();
  } else if (devAbyssOn()) {
    devAbyss.selected = on;
    chosen = on;
  }
  refreshMenus();
  if (chosen) prefetchSong(abyssSongName(1)); // the first song downloads now (music on)
  return chosen;
}

/** 2.2 A: the saved choice of the abyss, while it is open (abyss.abyssUnlocked: TEMPEST beaten once). */
function abyssChosen() {
  return !!profile && isObj(profile.selected) && profile.selected.abyss === true && metaCall('abyss', 'abyssUnlocked', profile) === true;
}

/** 2.2 A: debug 0's test unlock is on (dev hosts) – and only while the abyss is really locked. */
function devAbyssOn() {
  return DEV_CHEATS && devAbyss !== null && !!profile && metaCall('abyss', 'abyssUnlocked', profile) !== true && !!metaFn('abyss', 'abyssUnlocked');
}

function overclockCfg() {
  const oc = CONFIG.shop && CONFIG.shop.overclock;
  return isObj(oc) ? oc : {};
}

function shopItemName(kind, id) {
  if (kind === 'upgrade') {
    const u = CONFIG.shop && CONFIG.shop.upgrades && CONFIG.shop.upgrades[id];
    return (u && u.name) || id;
  }
  if (kind === 'character') {
    const c = CONFIG.characters && CONFIG.characters[id];
    return (c && c.name) || id;
  }
  if (kind === 'skin') {
    const s = CONFIG.cosmetics && CONFIG.cosmetics.skins && CONFIG.cosmetics.skins[id];
    return (s && s.name) || id;
  }
  if (kind === 'overclock') return overclockCfg().name || t('Kernboost');
  if (kind === 'ability') {
    const ab = CONFIG.abilities && CONFIG.abilities[id];
    return (ab && ab.name) || id;
  }
  const w = CONFIG.weapons && CONFIG.weapons[id];
  return (w && w.name) || id;
}

/** Shop purchase (UI onBuy / onBuyCharacter, __vr.buy). Returns the meta result for the UI. */
function buy(kind, id) {
  if (!profile) return null;
  syncProfile(); // the price is checked against the newest balance
  let res;
  if (kind === 'skin') {
    // stage 3: credits skins (meta/shop.buy → cosmetics.buySkin; directly if shop.buy does not know skins)
    res = metaCall('shop', 'buy', profile, 'skin', id);
    if ((!isObj(res) || res.reason === 'unknown') && metaFn('cosmetics', 'buySkin')) res = metaCall('cosmetics', 'buySkin', profile, id);
  } else if (kind === 'overclock') {
    // stage 4: „Kernboost" (id overclock) – the credit sink once every upgrade is maxed (meta/shop.buy)
    res = metaCall('shop', 'buy', profile, 'overclock', id);
  } else {
    const fnName =
      kind === 'upgrade' ? 'buyUpgrade' : kind === 'character' ? 'buyCharacter' : kind === 'weapon' ? 'buyWeapon' : kind === 'ability' ? 'buyAbility' : '';
    if (!fnName) return null;
    res = metaCall('shop', fnName, profile, id);
  }
  if (!res || typeof res !== 'object') return null;
  if (res.ok) {
    // meta/shop.buyCharacter selects the new runner; a bought skin is put on right away the same way
    if (kind === 'skin') metaCall('cosmetics', 'selectSkin', profile, id);
    checkAchievementsNow(); // e.g. „Crew komplett"
    saveSoon();
    refreshMenus();
    const name = shopItemName(kind, id);
    let text;
    if (kind === 'upgrade' || kind === 'overclock' || kind === 'ability') text = res.level > 0 ? t('{0} – Stufe {1}', name, res.level) : t('{0} gekauft', name);
    else if (kind === 'character') text = t('{0} freigeschaltet', name);
    else if (kind === 'skin') text = t('Skin „{0}“ freigeschaltet', name);
    else text = t('{0} freigeschaltet – kommt jetzt als Karte', name);
    const up = kind === 'upgrade' && CONFIG.shop && CONFIG.shop.upgrades ? CONFIG.shop.upgrades[id] : kind === 'overclock' ? overclockCfg() : null;
    const ab = kind === 'ability' && CONFIG.abilities ? CONFIG.abilities[id] : null; // 2.0
    const icon = kind === 'character' ? 'ship' : kind === 'skin' ? 'palette' : kind === 'weapon' ? id : ab ? ab.icon : (up && up.icon) || 'shop';
    if (!shopOpen) ui.toast(text, 'good', { icon }); // the shop shows its own snack (global toasts wait)
  }
  return res;
}

// --- stage-3 sheets above the menu -------------------------------------------------------------

const POPUP_HIDE = {
  ranking: 'hideRanking', // 2.0 global leaderboard
  daily: 'hideDaily',
  missions: 'hideMissions',
  login: 'hideLogin',
  pass: 'hidePass',
  collection: 'hideCollection',
  mastery: 'hideMastery', // 2.1
  relics: 'hideRelics', // 2.2: the relic picker
  achievements: 'hideAchievements',
  offer: 'hideOffer',
  update: 'hideUpdate', // 2.2: Google Play's update prompt
};

function showPopup(name, show) {
  if (scene !== 'menu') return false;
  if (popup && popup !== name) closePopup();
  if (shopOpen) closeShop();
  if (settingsOpen) closeSettings();
  popup = name;
  popupTracked = false;
  coveredT = 0;
  popupCheckT = -1; // no auto popup on top of a sheet the player opened
  try {
    show();
  } catch (err) {
    reportError(err, `show ${name}`);
    popup = null;
    return false;
  }
  if (typeof ui.raw.isOpen === 'function' && safe(() => ui.raw.isOpen(name), 'ui.isOpen') === true) popupTracked = true;
  return true;
}

/** A sheet reported it closed (its onClose, or the UI no longer lists it as open). */
function popupClosed(name) {
  if (popup !== name) return;
  popup = null;
  popupTracked = false;
  coveredT = 0;
  if (name === 'update') updateClosed();
  refreshMenus();
}

/** Closes the open sheet programmatically (Back, a run starting, another sheet). */
function closePopup() {
  const name = popup;
  if (!name) return false;
  const hide = POPUP_HIDE[name];
  if (typeof ui.raw[hide] === 'function') ui.call(hide);
  else if (typeof ui.raw.back === 'function') ui.call('back'); // the UI closes its topmost sheet
  popupClosed(name);
  return true;
}

/** The UI closed a sheet by itself (action fired) without onClose: follow it (every menu frame, no allocation). */
function syncPopupState() {
  if (!popup || !popupTracked || typeof ui.raw.isOpen !== 'function') return;
  let open = true;
  try {
    open = ui.raw.isOpen(popup) !== false;
  } catch (err) {
    reportError(err, 'ui.isOpen');
  }
  if (!open) popupClosed(popup);
}

function dailyModelNow() {
  const model = metaCall('views', 'dailyModel', profile, now());
  // 2.2 C: the DAILY window's WOCHE tab (views.weeklyModel; null hides the tab – no plan row, or not shown yet)
  return isObj(model) ? { ...model, weekly: weeklyModelNow() } : null;
}

/**
 * 2.2 C: the week shows (the WOCHE tab, the menu's dot) – unless CONFIG.weekly.needServer asks for a server that
 * knows /v2 first (user decision F2: false, the week starts with the release; its runs wait in their own outbox).
 */
function weeklyShown() {
  const W = isObj(CONFIG.weekly) ? CONFIG.weekly : null;
  return !!W && !(W.needServer === true && onlineApi() < 2);
}

/** 2.2 C: the moment the week is read at – now(), or the test week (?week=, debug F: its Monday at noon, UTC). */
function weeklyAt() {
  return devWeek !== null ? Date.parse(devWeek + 'T12:00:00Z') : now();
}

/** 2.2 C: meta/weekly.weeklyInfo at `ms` when it is whole (a week, its seed, runner, zone and mutator ids), else null. */
function weeklyInfoAt(ms) {
  const info = metaCall('weekly', 'weeklyInfo', ms);
  if (!isObj(info) || typeof info.week !== 'string' || !weekPlan(info.week) || typeof info.seed !== 'string' || !info.seed) return null;
  if (typeof info.characterId !== 'string' || !Number.isInteger(info.zoneIndex) || !Array.isArray(info.mutators) || !info.mutators.length) return null;
  return info.mutators.every((m) => isObj(m) && typeof m.id === 'string' && m.id) ? info : null;
}

function weeklyModelNow() {
  if (!weeklyShown()) return null;
  const m = metaCall('views', 'weeklyModel', profile, weeklyAt());
  return isObj(m) && typeof m.week === 'string' ? m : null;
}

/** 2.2 C: the week the WOCHE tab would show right now (null: none) – the open window follows it (liveMenuTick). */
function weeklyWeekNow() {
  if (!weeklyShown() || !metaFn('views', 'weeklyModel')) return null;
  const info = weeklyInfoAt(weeklyAt());
  return info ? info.week : null;
}

/** 2.2 C: the week's zone song downloads ahead while its tab is open (SPIELEN then plays it at once). */
function prefetchWeeklySong() {
  if (audio === null || !profile || !musicOn()) return;
  const info = weeklyInfoAt(weeklyAt());
  if (info) prefetchSong(zoneSongOf(info.zoneIndex));
}

/** SPIELEN on the daily sheet: the challenge it shows (a new UTC day since then → the sheet shows that one first). */
function playDailyFromSheet() {
  const info = metaCall('daily', 'dailyInfo', now());
  if (dailyShownDay !== null && isObj(info) && typeof info.day === 'string' && info.day !== dailyShownDay) {
    // the sheet still showed yesterday's runner / zone: never start a run the player did not see
    popupClosed('daily');
    openDaily();
    return;
  }
  // startRun() closes the sheet (if it did not close itself) and leaves the menu
  startDailyRun(() => popupClosed('daily'));
}

/**
 * 2.2 C: SPIELEN on the WOCHE tab (the window closed itself first): the week it shows – a new week since then (or
 * none any more) → the window opens again on what is now, never a run the player did not see.
 */
function playWeeklyFromSheet() {
  const info = weeklyShown() ? weeklyInfoAt(weeklyAt()) : null;
  if (!info || weeklyShownWeek === null || info.week !== weeklyShownWeek) {
    popupClosed('daily');
    openDaily('weekly');
    return;
  }
  startWeeklyRun(() => popupClosed('daily'), devWeek !== null ? { dev: true, week: devWeek } : { week: info.week });
}

const dailyHandlers = {
  onPlay: () => playDailyFromSheet(),
  onClose: () => popupClosed('daily'),
  onPlayWeekly: () => playWeeklyFromSheet(), // 2.2 C: the tabs DAILY and WOCHE (screens/daily.js)
  onTab: (id) => {
    if (id === 'weekly') prefetchWeeklySong();
  },
};

/** tab (2.2 C): 'daily' | 'weekly' – the tab the window opens on (default: screens/daily.js decides). */
function openDaily(tab) {
  if (scene !== 'menu' || !profile) return false;
  prefetchDailySong(); // (normally fetched already by the menu's second tick)
  syncProfile();
  const model = dailyModelNow();
  if (!model || !ui.has('showDaily')) return startDailyRun() !== null; // no sheet: straight into the daily
  const opts = tab === 'daily' || tab === 'weekly' ? { ...dailyHandlers, tab } : dailyHandlers;
  const shown = showPopup('daily', () => ui.showDaily(model, opts));
  if (shown) {
    dailyShownDay = typeof model.day === 'string' ? model.day : null;
    weeklyShownWeek = isObj(model.weekly) ? model.weekly.week : null;
    if (weeklyShownWeek !== null) prefetchWeeklySong();
  }
  return shown;
}

/** The open daily sheet shows the current UTC day's challenge (after midnight UTC) – 2.2 C: and the current week. */
function updateDailySheet() {
  if (popup !== 'daily' || !profile) return;
  const model = dailyModelNow();
  if (!model) return;
  dailyShownDay = typeof model.day === 'string' ? model.day : null;
  weeklyShownWeek = isObj(model.weekly) ? model.weekly.week : null;
  if (ui.has('updateDaily')) ui.call('updateDaily', model);
  else ui.showDaily(model, dailyHandlers); // showDaily while open = update
}

function missionsModelNow() {
  const t = now();
  if (metaFn('views', 'missionsModel')) return metaCall('views', 'missionsModel', profile, t);
  // views without missionsModel: the same { list, swapsLeft } straight from meta/missions.js
  const list = metaCall('missions', 'missionView', profile, t);
  if (!Array.isArray(list)) return null;
  const left = Number(metaCall('missions', 'swapsLeft', profile, t));
  return { list, swapsLeft: Number.isFinite(left) ? left : 0 };
}

const missionHandlers = {
  onSwap: (index) => swapMissionNow(index),
  onClose: () => popupClosed('missions'),
};

function openMissions() {
  if (scene !== 'menu' || !profile) return false;
  syncProfile();
  if (dayCheck()) saveSoon(); // the missions of today (also right after midnight)
  const model = missionsModelNow();
  if (!model || !ui.has('showMissions')) return false;
  const shown = showPopup('missions', () => ui.showMissions(model, missionHandlers));
  if (shown) {
    missionsShownDay = lastLocalDay;
    markSeen('missions'); // the menu badge clears
  }
  return shown;
}

/** The open missions sheet shows the profile's current list (after a swap or a new local day). */
function sendMissionsModel() {
  if (popup !== 'missions' || !profile) return;
  const model = missionsModelNow();
  if (!model) return;
  missionsShownDay = lastLocalDay;
  if (ui.has('updateMissions')) ui.call('updateMissions', model);
  else ui.showMissions(model, missionHandlers);
}

function swapMissionNow(index) {
  if (!profile) return false;
  syncProfile();
  if (localDayKey(now()) !== lastLocalDay && dayCheck()) saveSoon(); // midnight just passed: today's missions
  if (popup === 'missions' && missionsShownDay !== null && missionsShownDay !== lastLocalDay) {
    // The sheet still shows yesterday's list: the swap would hit a mission at that index of a list
    // the player never saw (and spend today's only swap) – show today's missions instead.
    sendMissionsModel();
    refreshMenus();
    return false;
  }
  const ok = metaCall('missions', 'swapMission', profile, index | 0, now()) === true;
  if (ok) saveSoon();
  sendMissionsModel();
  refreshMenus();
  return ok;
}

function loginModelNow() {
  return metaFn('views', 'loginModel') ? metaCall('views', 'loginModel', profile, now()) : metaCall('login', 'loginStatus', profile, now());
}

function openLogin() {
  if (scene !== 'menu' || !profile) return false;
  syncProfile();
  const status = loginModelNow();
  if (!status || !ui.has('showLogin')) return false;
  return showPopup('login', () => ui.showLogin(status, { onClaim: claimLoginNow, onClose: () => popupClosed('login') }));
}

/**
 * Tagesbonus ABHOLEN: credits (+ pass XP) of today's field. Returns the meta result – the login
 * sheet celebrates it itself (count-up), so no toast; achievements it unlocked are toasted.
 */
function claimLoginNow() {
  if (!profile) return null;
  syncProfile();
  const res = metaCall('login', 'claimLogin', profile, now());
  if (isObj(res) && res.ok) {
    saveSoon();
    if (!announceAchievements(res.achievements)) checkAchievementsNow(); // „Treue"
    if (popup !== 'login') {
      const r = isObj(res.reward) ? res.reward : {};
      const credits = Number(r.credits) > 0 ? Number(r.credits) : 0;
      const xp = Number(r.passXp) > 0 ? Number(r.passXp) : 0;
      ui.toast(xp > 0 ? t('Tagesbonus: +{0} Credits · +{1} XP', fmtInt(credits), fmtInt(xp)) : t('Tagesbonus: +{0} Credits', fmtInt(credits)), 'good', { icon: 'gift' });
    }
  }
  refreshMenus();
  return res || { ok: false, reward: null };
}

function passViewNow() {
  const view = metaCall('battlepass', 'passView', profile, now());
  // 2.0: PREMIUM FREISCHALTEN shows the store's price like the shop (Play's, localized), never CONFIG's euro
  return isObj(view) ? { ...view, price: storePrice('pass') } : view;
}

/** The pass sheet's handlers for `view` (passViewNow). */
function passOpts(view) {
  return {
    onClaim: (tier, track) => claimPassNow(tier, track),
    // 2.0: no buy button without the store's price (Play did not return the pass: no guessed price)
    onBuyPremium: isObj(view) && view.price ? () => purchaseProduct('pass', 'pass') : undefined,
    onClose: () => popupClosed('pass'),
  };
}

function updatePassScreen() {
  const view = passViewNow();
  if (!view) return;
  // 2.0: the buy button follows the store's price – an open sheet gets it when Play answers after it
  // opened (showPass on an open sheet only updates it, with these handlers)
  if (popup === 'pass' && ui.call('isOpen', 'pass') === true) ui.showPass(view, passOpts(view));
  else ui.updatePass(view);
}

function openPass() {
  if (scene !== 'menu' || !profile) return false;
  syncProfile();
  if (dayCheck()) saveSoon(); // season rollover before showing the tiers
  const view = passViewNow();
  if (!view || !ui.has('showPass')) return false;
  const shown = showPopup('pass', () => ui.showPass(view, passOpts(view)));
  if (shown) refreshMissingPrices(); // 2.0: no price yet – ask the store again (the button comes with it)
  return shown;
}

/** Pass ABHOLEN (one tier / track) or ALLE ABHOLEN (no tier). Returns the granted rewards. */
function claimPassNow(tier, track) {
  if (!profile) return [];
  syncProfile();
  // A season may have ended since the sheet was drawn (UTC midnight): roll it over with its
  // announcement first – claimPass would otherwise pay the ended season silently.
  if (utcDayKey(now()) !== lastUtcDay && dayCheck()) saveSoon();
  const nowMs = now();
  const list = tier === undefined || tier === null ? metaCall('battlepass', 'claimPass', profile, nowMs) : metaCall('battlepass', 'claimPass', profile, nowMs, tier, track);
  const rewards = Array.isArray(list) ? list.filter(isObj) : [];
  if (rewards.length) {
    checkAchievementsNow();
    saveSoon();
    if (popup !== 'pass') {
      // what was actually paid (result.credits): a skin owned already pays its duplicate credits
      let credits = 0;
      for (const r of rewards) {
        const paid = isObj(r.result) ? Number(r.result.credits) : Number(r.credits);
        credits += paid > 0 ? paid : 0;
      }
      ui.toast(credits > 0 ? t('Pass: +{0} Credits', fmtInt(credits)) : t('Pass-Belohnung erhalten'), 'good', { icon: 'pass' });
    }
  }
  refreshMenus(); // also updates the open pass sheet
  return rewards;
}

function openCollection() {
  if (scene !== 'menu' || !profile) return false;
  syncProfile();
  const view = metaCall('collection', 'collectionView', profile);
  if (!view || !ui.has('showCollection')) return false;
  const shown = showPopup('collection', () => ui.showCollection(view, { onClose: () => popupClosed('collection') }));
  if (shown) markSeen('collection');
  return shown;
}

/**
 * 2.1 mastery window (views.masteryModel): levels, titles and frames of every runner and weapon; opened from
 * the runner card's badge on that runner (runnerId), or from the dev API. Cosmetic only – nothing to buy.
 */
function openMastery(runnerId) {
  if (scene !== 'menu' || !profile) return false;
  syncProfile();
  const view = metaCall('views', 'masteryModel', profile);
  if (!view || !ui.has('showMastery')) return false;
  const focus = typeof runnerId === 'string' ? runnerId : '';
  return showPopup('mastery', () => ui.showMastery(view, { onClose: () => popupClosed('mastery'), focus, onTrail: pickTrail }));
}

/** Mastery part 2: a trail style picked in the window ('' = none) – saved, the menu ship wears it at once. */
function pickTrail(runnerId, style) {
  if (scene !== 'menu' || !profile || popup !== 'mastery') return;
  if (metaCall('mastery', 'selectTrail', profile, runnerId, style) !== true) return;
  saveSoon();
  syncMenuView();
  const view = metaCall('views', 'masteryModel', profile);
  if (view) ui.showMastery(view, { onClose: () => popupClosed('mastery'), onTrail: pickTrail });
}

function openAchievements() {
  if (scene !== 'menu' || !profile) return false;
  syncProfile();
  checkAchievementsNow();
  const list = metaCall('achievements', 'achievementsView', profile);
  if (!list || !ui.has('showAchievements')) return false;
  const shown = showPopup('achievements', () => ui.showAchievements(list, { onClose: () => popupClosed('achievements') }));
  if (shown) markSeen('achievements');
  return shown;
}

/**
 * 2.2 relics (PLAN-2.2.md §2): the picker behind the menu's RELIKT field (views.relicsModel) – every relic, the
 * locked ones with the achievement that unlocks them. Opened by the player only (never by maybeAutoPopup).
 */
function openRelics() {
  if (scene !== 'menu' || !profile) return false;
  syncProfile();
  const view = metaCall('views', 'relicsModel', profile);
  if (!view || !ui.has('showRelics')) return false;
  return showPopup('relics', () => ui.showRelics(view, { onClose: () => popupClosed('relics'), onPick: pickRelic }));
}

/**
 * The relic the next runs wear (null or '' = none): saved like the zone, so NOCHMAL and the next start keep it;
 * startRun still asks relics.runRelic, which wears it only while it is unlocked. → true when stored.
 */
function setRelicNow(id) {
  if (!profile) return false;
  syncProfile();
  if (metaCall('relics', 'selectRelic', profile, id) !== true) return false; // locked or unknown: nothing changes
  saveSoon();
  return true;
}

/** A row picked in the relic picker: the sheet closed itself before this call (screens/relics.js) – the menu shows the choice. */
function pickRelic(id) {
  if (popup !== 'relics') return;
  if (scene === 'menu') setRelicNow(id);
  popupClosed('relics'); // refreshMenus: the RELIKT field with the relic just picked
}

/**
 * The starter pack for the offer card, with the store's price like the shop (2.0: Play's localized one,
 * never CONFIG's euro); null while the store has none for it – the app never sells it at a guessed price.
 */
function offerProduct() {
  const price = storePrice('starter');
  if (!price) return null;
  return { id: 'starter', name: STARTER_CFG.name, desc: STARTER_CFG.desc, price, grants: STARTER_CFG.grants };
}

function openOffer() {
  if (scene !== 'menu' || !profile || !ui.has('showOffer')) return false;
  if (profile.purchases.starter === true) return false;
  const product = offerProduct();
  if (!product) return false;
  return showPopup('offer', () =>
    ui.showOffer(product, {
      // the card waits for the promise (GEKAUFT, or buttons back after ABBRECHEN), then closes itself
      onBuy: () => purchaseProduct((product && product.id) || 'starter', 'offer'),
      onClose: () => popupClosed('offer'),
      demo: !NATIVE_APP, // 2.0: "Testkauf" only in the web demo
    }),
  );
}

// --- 2.2: Google Play's update prompt (PLAN-2.2.md E) and in-app review (G) ------------------------
// The Android app only: src/native/play-core.js decides, VrSystemPlugin.java asks Play. The web version
// updates itself through its service worker (announceUpdate). Play is asked once the native plugins
// are loaded, and again after a return from the background once its last answer is
// CONFIG.native.update.recheckHours old. The prompt waits for a calm menu – no sheet, shop or settings
// open, never on the very first day (§14.1) – unless it is forced (the leaderboard refused a run of
// this version: online-board refusedVersion); then it comes over whatever the menu shows. Never over a
// run, never for the bot. liveMenuTick asks again every second while a prompt waits.

const UPDATE_RECHECK_MS = (Number(CONFIG.native && CONFIG.native.update && CONFIG.native.update.recheckHours) || 6) * 3600000;
let playCore = null; // createPlayCore(…) once the native plugins are here (null on the web)
let playCoreMod = null; // its module: updatePrompt, reviewDue
let updateInfo = null; // Play's last answer when it offers something (null: nothing, or no answer)
let updateAskedAt = 0; // Date.now() of that answer
let updateAsking = false;
let updateShown = null; // the prompt on screen ({ forced, code, version }), for Back
let updateShowing = 0; // counts the prompt's showings (a refresh in place is the same one): JETZT's store fallback
let updateWaiting = null; // JETZT's request while Play's answer is still out (a token): cancelled when the prompt goes
let updateResumed = false; // an immediate update still running was resumed once this session
let reviewPending = false; // the run booked last asks for the review question (play-core reviewDue)
let reviewReady = false; // Google's review for it is fetched ahead (prepareReview): its window opens at once
let debugUpdateForced = false; // debug Z: the test prompt on screen is the forced one

function initPlayCore(P) {
  if (playCore || !P || !P.VrSystem || botEnabled) return;
  import('./native/play-core.js').then(
    (m) => {
      if (playCore || !m || typeof m.createPlayCore !== 'function') return;
      const api = m.createPlayCore({ plugin: P.VrSystem, now });
      if (!api.supported) return;
      playCoreMod = m;
      playCore = api;
      checkUpdateNow();
    },
    (err) => warnModule('./native/play-core.js', err),
  );
}

function checkUpdateNow() {
  if (!playCore || updateAsking) return;
  updateAsking = true;
  playCore.checkUpdate().then((info) => {
    updateAsking = false;
    updateAskedAt = Date.now();
    updateInfo = info && (info.available || info.inProgress) ? info : null;
    maybeUpdatePrompt();
  });
}

/**
 * The prompt Play's last answer calls for now (null: none); forced when the leaderboard refused this
 * version and the device is online (2.2 review: offline the update cannot download – never a locked game).
 */
function updatePromptNow() {
  if (!playCore || !playCoreMod || !updateInfo) return null;
  const refused = onlineBoard && typeof onlineBoard.refusedVersion === 'function' ? safe(() => onlineBoard.refusedVersion(), 'refusedVersion') : null;
  const online = !(typeof navigator !== 'undefined' && navigator && navigator.onLine === false);
  const o = { version: CONFIG.version, refused: refused || null, dismissed: playCore.dismissed(), now: now(), online };
  // an immediate update of ours that still runs after its resume (maybeUpdatePrompt) is offered like
  // any update: JETZT brings Google's screen back
  const info = updateInfo.inProgress ? { ...updateInfo, available: true } : updateInfo;
  return safe(() => playCoreMod.updatePrompt(info, o), 'updatePrompt') || null;
}

/** Shows a due prompt when the moment allows (resumes an immediate update still running). → true when it is on screen. */
function maybeUpdatePrompt() {
  if (scene !== 'menu' || botEnabled || !profile || overlayDepth > 0) return false;
  if (popup === 'update') {
    // the prompt on screen follows the leaderboard and the network in place: the refusal can come in
    // while the dismissible prompt is up (both answers arrive at the start) – it turns forced instead
    // of coming back right after SPÄTER; offline a forced one turns dismissible again (2.2 review: an
    // update that cannot download never locks the game), or goes if SPÄTER was said for it before
    if (updateShown && updateShown.code > 0) {
      const p = updatePromptNow();
      if (p && p.forced !== updateShown.forced) openUpdate(p);
      else if (!p && updateShown.forced) closePopup();
    }
    return true;
  }
  if (updateInfo && updateInfo.inProgress && !updateResumed) {
    // Google's own advice: an immediate update this app started and that still runs comes back on
    // screen. 2.2 review: resumed only – the Play Store never opens by itself in its place – and when
    // the player cancels it (or it ends otherwise) Play is asked afresh, so the usual rules apply: a
    // cancel counts like SPÄTER, the leaderboard's demand still forces the prompt
    updateResumed = true;
    const code = updateInfo.code;
    updateInfo = null; // nothing else asks while Google's screen is back
    playCore.resumeUpdate().then((result) => {
      if (result === 'ok') return; // Google's download runs on; Play restarts the app in the new version
      if (result === 'canceled') playCore.dismiss(code);
      checkUpdateNow();
    });
    return false;
  }
  const p = updatePromptNow();
  if (!p) return false;
  if (!p.forced) {
    if (popup || shopOpen || settingsOpen) return false; // waits for a calm menu
    if (firstLaunch && localDayKey(now()) === firstLaunchDay) return false; // the first start stays untouched (§14.1)
    // like every sheet that opens by itself: at most one per menu visit, and only once Back can close
    // it (a guard entry can be pushed – before the first tap Android's Back would leave the app)
    if (autoSheetShown || !backCatchable()) return false;
  }
  return openUpdate(p);
}

function openUpdate(p) {
  if (!ui.has('showUpdate')) return false;
  const fresh = popup !== 'update'; // else a refresh in place (it turned forced): the same showing
  const shown = showPopup('update', () =>
    ui.call(
      'showUpdate',
      { version: p.version, current: CONFIG.version, forced: p.forced },
      {
        onUpdate: () => runUpdate(p),
        onLater: () => playCore && playCore.dismiss(p.code),
        onClose: () => popupClosed('update'),
      },
    ),
  );
  if (shown) {
    if (fresh) updateShowing += 1;
    updateShown = p;
    autoSheetShown = true;
  }
  return shown;
}

/** JETZT AKTUALISIEREN → Google's immediate update (or the game's Play Store page) → { ok, text? } for the prompt. */
function runUpdate(p) {
  const fail = { ok: false, text: t('Update gerade nicht möglich. Bitte versuch es später im Play Store.') };
  if (!playCore) return Promise.resolve(fail);
  // the Play Store page in place of Google's flow only while this showing of the prompt still waits
  // for it (2.2 review: after a SPÄTER meanwhile the store must not open by itself)
  const showing = updateShowing;
  const stillWanted = () => popup === 'update' && updateShowing === showing;
  const asking = {};
  updateWaiting = asking;
  return playCore.startUpdate({ stillWanted }).then((result) => {
    // false: the prompt went meanwhile and cancelled this request (updateClosed) – its 'canceled' is
    // the game's, not the player's answer (a SPÄTER counted already)
    const mine = updateWaiting === asking;
    if (mine) updateWaiting = null;
    if (result === 'none') {
      // Play has nothing to install any more (it is in already): the prompt goes, forced or not
      updateInfo = null;
      if (popup === 'update') closePopup();
      return { ok: true };
    }
    if (result === 'ok') return { ok: true }; // Google's download runs; Play restarts the app in the new version
    if (result === 'canceled' || result === 'store') {
      if (!p.forced && mine) playCore.dismiss(p.code); // asked and answered: like SPÄTER (a forced prompt stays)
      return { ok: !p.forced };
    }
    return fail;
  });
}

/**
 * The prompt went (SPÄTER, Back, closed by the game) while JETZT still waits for Play's answer. 2.2
 * review: Play's late answer brought Google's full-screen dialog up over the menu anyway – the request
 * is cancelled on the Android side (VrSystemPlugin cancelUpdate), it ends 'canceled' there.
 */
function updateClosed() {
  if (!updateWaiting) return;
  updateWaiting = null;
  if (playCore) playCore.cancelUpdate();
}

/**
 * 2.2 review: Google's review fetched while the results show (its own advice), so in the menu its
 * window opens at once – not a moment later over a run that START began meanwhile. Without that
 * answer by the menu, this run asks nothing (the next fitting run tries again).
 */
function prepareReviewNow() {
  reviewReady = false;
  if (!playCore || !reviewPending) return;
  playCore.prepareReview().then((ok) => {
    if (reviewPending) reviewReady = ok === true;
  });
}

/** 2.2 (PLAN-2.2.md G): Google's review window, once per profile – hints.review once the flow ran. */
function askReview() {
  reviewPending = false;
  reviewReady = false;
  if (!playCore || !profile || !profile.hints || botEnabled || profile.hints.review === true) return false;
  playCore.requestReview().then((ran) => {
    if (ran) learnHint('review');
  });
  return true;
}

/**
 * Debug Z / __vr.updatePrompt({ forced }): the update prompt with a test answer (no Play behind it) – its
 * look on a phone and in the browser. Z goes prompt → forced prompt → closed.
 */
function debugUpdatePrompt(o) {
  if (!DEV_CHEATS || scene !== 'menu' || !ui.has('showUpdate')) return false;
  let forced = false;
  if (isObj(o)) forced = o.forced === true;
  else if (popup === 'update') {
    if (debugUpdateForced) {
      closePopup();
      return t('Update-Hinweis geschlossen');
    }
    forced = true;
  }
  const [major, minor] = String(CONFIG.version).split('.').map(Number);
  const version = `${major}.${(minor | 0) + 1}.0`;
  const shown = showPopup('update', () =>
    ui.call(
      'showUpdate',
      { version, current: CONFIG.version, forced },
      {
        onUpdate: () => Promise.resolve({ ok: false, text: t('Testanzeige: kein echtes Update') }),
        onLater: () => {},
        onClose: () => popupClosed('update'),
      },
    ),
  );
  if (!shown) return false;
  debugUpdateForced = forced;
  updateShown = { forced, code: 0, version };
  return forced ? t('Update-Hinweis (zwingend)') : t('Update-Hinweis');
}

/** Mining-Bot ABHOLEN: credits since the last claim (capped). Returns the amount. */
function claimMiningNow() {
  if (!profile) return 0;
  syncProfile();
  const amount = Number(metaCall('mining', 'claimMining', profile, now()));
  const n = Number.isFinite(amount) && amount > 0 ? Math.floor(amount) : 0;
  // In the menu the strip itself celebrates (the amount flies into the wallet, which counts up):
  // a toast only where that animation is not visible.
  const strip = scene === 'menu' && !popup && !shopOpen && !settingsOpen;
  if (n > 0) {
    if (!strip) ui.toast(t('Mining-Bot: +{0} Credits', fmtInt(n)), 'good', { icon: 'mining' });
    checkAchievementsNow();
    saveSoon();
  } else if (!strip) {
    ui.toast(t('Der Mining-Bot sammelt noch'), 'info', { icon: 'mining' });
  }
  refreshMenus();
  return n;
}

function starterOfferDue() {
  if (!profile || botEnabled || !purchases || !ui.has('showOffer')) return false;
  if (metaFn('rewards', 'offerDue')) return metaCall('rewards', 'offerDue', profile) === 'starter';
  if (profile.purchases.starter === true) return false;
  if (profile.ads.offerShown.starter === true) return false;
  const after = Number(STARTER_CFG.offerAfterRuns);
  return statRuns() >= (Number.isFinite(after) && after > 0 ? after : 3);
}

function markStarterOfferShown() {
  if (metaFn('rewards', 'markOfferShown')) metaCall('rewards', 'markOfferShown', profile, 'starter');
  else profile.ads.offerShown.starter = true;
  saveSoon();
}

/**
 * At most one sheet opens by itself per menu visit (never for the bot, never above the shop or
 * settings, never during the very first app start – that day –, so a new player meets no popup and
 * no offer at all): the daily login bonus when claimable, once per day and session; else the
 * starter offer, once ever, after the offerAfterRuns-th run – but never in the menu visit that
 * directly follows an interstitial (a forced ad and a sales pitch are never back to back; the
 * offer comes on the next menu visit or app start instead, still unshown). The login bonus is a
 * gift and may open after an interstitial.
 */
function maybeAutoPopup() {
  if (scene !== 'menu' || botEnabled || !profile || popup || shopOpen || settingsOpen || overlayDepth > 0) return false;
  if (maybeUpdatePrompt()) return true; // 2.2: Google Play has a newer version – before anything else
  const t = now();
  const day = localDayKey(t);
  if (firstLaunch && day === firstLaunchDay) return false; // the first start stays untouched (§14.1)
  // 2.2 (PLAN-2.2.md G): once, in the menu after an extraction with the zone boss beaten – never right
  // after an interstitial. Google's window takes this visit's turn (the login bonus comes next time);
  // only once its answer is here (prepareReviewNow: then the window opens at once)
  if (reviewPending && reviewReady && !menuAfterAd && askReview()) return true;
  if (loginPopupDay !== day && ui.has('showLogin')) {
    const st = loginModelNow();
    if (st && st.claimable) {
      loginPopupDay = day;
      return openLogin();
    }
  }
  // 2.0: only with the store's price – without it the offer waits for a later visit, still unshown
  if (!menuAfterAd && starterOfferDue() && offerProduct()) {
    markStarterOfferShown(); // once ever, even if closed right away (the shop's PREMIUM tab still sells it)
    return openOffer();
  }
  return false;
}

/** The open missions / daily sheet shows the current day (after a local / UTC day change). */
function refreshDaySheet() {
  if (popup === 'missions') sendMissionsModel();
  else if (popup === 'daily') updateDailySheet();
}

/**
 * Menu: a new local day (login bonus, missions) or UTC day (daily challenge, pass season) began
 * since the last day check – midnight in an open menu, or a return from the background. Books the
 * day and brings what is visible to it (an open sheet included: TAUSCHEN, SPIELEN and ABHOLEN act on
 * what the player sees). A new local day re-arms the auto popup check (login bonus) after `delay` s.
 */
function menuNewDay(delay) {
  const t = now();
  const local = localDayKey(t) !== lastLocalDay;
  if (!local && utcDayKey(t) === lastUtcDay) return false;
  if (dayCheck()) saveSoon();
  checkAchievementsNow();
  if (local && popupCheckT < 0) popupCheckT = delay;
  refreshDaySheet();
  refreshMenus(); // menu, shop (PREMIUM: the season) and the pass sheet
  return true;
}

/** Once per second while the menu is visible: day change, mining amount, countdowns. */
function liveMenuTick() {
  if (!profile || document.hidden) return;
  if (menuNewDay(0)) return; // midnight (or the debug clock) passed while the menu was open: all refreshed
  prefetchDailySong(); // once per UTC day, a second after the menu song
  // 2.2: an update prompt that waited for a calm menu – or one the leaderboard just made forced (also
  // the dismissible prompt on screen: maybeUpdatePrompt turns it forced in place)
  if (updateInfo) maybeUpdatePrompt();
  // 2.2 C: the open DAILY window follows the week – Monday 00:00 UTC, or the server's api (CONFIG.weekly.needServer)
  if (popup === 'daily' && weeklyWeekNow() !== weeklyShownWeek) updateDailySheet();
  if (shopOpen || settingsOpen || popup) return; // the menu is covered: nothing to refresh
  const mm = menuModelNow();
  if (mm) ui.updateMenu(mm);
}

// ---------------------------------------------------------------------------------------------
// run lifecycle

function randomSeed() {
  return Math.random().toString(36).slice(2, 10);
}

function newRunId() {
  runCounter++;
  return `${Date.now().toString(36)}-${runCounter.toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

/** Closes every run screen and run hint (scene change or new run). */
function leaveRunScreens() {
  if (paused) {
    paused = false;
    ui.hidePause();
  }
  pauseWanted = false;
  ui.hideLevelUp();
  ui.hidePortal();
  // 2.3 D review: the pact dialog too – a menu or a new run over an open offer (the dev tools' start, a NEUSTART) left
  // „PAKT DES ABGRUNDS" standing over the next scene, its cards dead (decidePact knows only the run that waits)
  ui.call('hidePact');
  ui.hideResults();
  hideReviveUI();
  hideMoveHint();
  hidePortalHint(false);
}

/**
 * Creates a fresh world and resets every presentation layer. One call = one new run.
 * Defaults come from the profile (selection, heat, meta bonuses, skin, 2.2: relic); opts override them
 * (seed, runId, characterId, zoneIndex, heat, meta, daily, skin; relic on dev hosts only). A daily run
 * always plays with heat 0, without shop bonuses and without a relic.
 */
function startRun(opts = {}) {
  if (shopOpen) closeShop();
  if (settingsOpen) closeSettings();
  if (popup) closePopup();
  ui.hideMenu();
  syncProfile(); // heat, upgrades, selection and skin as saved by any window
  const sel = (profile && profile.selected) || {};
  const daily = opts.daily === true;
  // 2.2 C: a weekly attempt (startWeeklyRun) – fair like the daily: heat 0, no shop bonuses, every special ability
  // at level 1 for everyone, no relic; the daily wins when both are asked (as in createWorld)
  const weekly = !daily && isObj(opts.weekly) ? opts.weekly : null;
  const seed = opts.seed != null ? opts.seed : urlSeed != null ? urlSeed : randomSeed();
  const wopts = {
    seed,
    runId: opts.runId || newRunId(),
    characterId: typeof sel.character === 'string' ? sel.character : 'vex',
    zoneIndex: sel.zone | 0,
    heat: profile ? profile.heat | 0 : 0,
    meta: profile ? metaCall('shop', 'computeMetaBonuses', profile) || null : null,
    view: { w: renderer.viewW, h: renderer.viewH },
    skin: skinNow(), // the look only (also in the daily); 2.1: a worn skin's bonus travels in meta.mul – never in the daily
    // 2.0: abilities unlock through progress; 2.0.1: the daily gives everyone all three at level 1
    // (the same start for all – user decision 03.12.2026; shop.runLockedAbilities)
    lockedAbilities: profile ? metaCall('shop', 'runLockedAbilities', profile, daily || weekly !== null) || [] : [],
    // 2.0: the run's fixed frame turns with "Ausrichtung: Querformat" (world.frame; set in the menu only)
    landscape: landscapeOn(),
  };
  for (const k of ['characterId', 'zoneIndex', 'heat', 'meta', 'daily', 'skin']) {
    if (opts[k] !== undefined) wopts[k] = opts[k];
  }
  if (daily) {
    wopts.heat = 0; // fair daily: same run for everyone, no shop bonuses, no arsenal weapons
    wopts.meta = null;
  }
  if (weekly !== null && !wopts.daily) {
    // 2.2 C: what createWorld keeps of it (week, mutator ids, the pay of user decision F1 and, QA, the zone whose boss
    // caps the week's zone boss); fair whatever opts said
    wopts.weekly = { week: weekly.week, mutators: Array.isArray(weekly.mutators) ? weekly.mutators.slice() : [], pay: weekly.pay, payZone: weekly.payZone };
    wopts.heat = 0;
    wopts.meta = null;
  }
  // 2.2 relics (PLAN-2.2.md §2): the relic the player wears – relics.runRelic: the saved choice while it is known
  // and unlocked, else none (a late meta layer: none). Never in the daily (wopts.daily, as createWorld reads it:
  // game/rules.js drops it there too), 2.2 C never in a weekly run (its rules are the week's mutators), never for
  // the bot, never without the menu that shows the choice. Dev hosts: opts.relic or the debug key I (devRelic) pick
  // one for the run, unlocked or not (never saved).
  // 2.2 A: DER ABGRUND (PLAN-2.2.md §1) – the menu's choice (selected.abyss while the abyss is open: { abyss: true }),
  // never in the daily or a weekly run, never for the bot, never without the menu that shows the choice. Every test start
  // is a test run from its first second ({ abyss: { dev: true } }: summary.abyssDev, never online – security review
  // round 3): opts.abyss on dev hosts and debug 0's test unlock. It wears no relic; createWorld forces zone 4 at heat 0.
  let abyss = null;
  if (!wopts.daily && !wopts.weekly && !botEnabled) {
    if (DEV_CHEATS && opts.abyss !== undefined) abyss = opts.abyss ? { dev: true } : null;
    else if (profile && menuAvailable() && abyssChosen()) abyss = true;
    else if (profile && menuAvailable() && devAbyssOn() && devAbyss.selected) abyss = { dev: true };
  }
  if (abyss !== null) {
    wopts.abyss = abyss;
    wopts.heat = 0;
  }
  let relic = null;
  if (!wopts.daily && !wopts.weekly && abyss === null && !botEnabled) {
    if (DEV_CHEATS && opts.relic !== undefined) relic = opts.relic;
    else if (DEV_CHEATS && devRelic !== undefined) relic = devRelic;
    else if (profile && menuAvailable()) relic = metaCall('relics', 'runRelic', profile) || null;
  }
  wopts.relic = relic;
  const w = sim.createWorld(wopts);
  enterRun(w);
  if (!botEnabled && profile && profile.hints && !profile.hints.move) {
    hintActive = true;
    // fixed stick: point at the corner instead of the drag-anywhere ghost finger
    if (input.mode === 'fixed') ui.showHint('move', HINT_STICK_TEXT, { kind: 'arrow', dir: settingsNow().stickRight === true ? 'right' : 'left' });
    else ui.showHint('move', HINT_MOVE_TEXT, { kind: 'drag' });
  }
  if (rotateBlocked()) openPause(); // started while held sideways: wait until it is upright
  return w;
}

/**
 * Puts world `w` on screen as the current run – a new one (startRun) or one continued from its
 * snapshot (resumeSavedRun): every presentation layer starts fresh, the run's song from its start.
 */
function enterRun(w) {
  // 2.0.1: the kept run continued while the meta layer is late makes way for a new one (NEUSTART):
  // given up as at any start – its snapshot goes and nothing books it
  if (keptRunId !== null && w.runId !== keptRunId) {
    keptRunId = null;
    keptRunWaits = false;
  }
  clearRunSnapshot(); // a new run (or the continued one) replaces whatever was kept
  world = w;
  ended = null;
  runIsDaily = w.daily === true;
  // 2.2 C: a weekly attempt – also one continued from its snapshot (restoreWorld keeps world.weekly)
  runWeekly = !runIsDaily && isObj(w.weekly) && typeof w.weekly.week === 'string' ? { week: w.weekly.week, dev: devWeekRun(w.runId) } : null;
  // 2.2 A: an abyss run – also one continued from its snapshot (restoreWorld keeps world.abyss)
  runAbyss = isObj(w.abyss) ? { dev: w.abyss.dev === true } : null;
  abyssSongGate = 0;
  abyssAlarmGate = 0; // 2.3 A
  heartT = 0;
  reviveOffer = false;
  reviveToken++;
  adReviveUsed = false;
  softHold = false;
  syncView();
  fx.reset();
  renderer.reset(w); // also builds this run's ship / trail sprites (skin)
  leaveRunScreens();
  scene = 'run';
  followOrientation(); // 2.0: the run's own frame (a continued run keeps the one it was saved with)
  coveredT = 0; // the new run must be drawn even if a screen opens right away
  loop.paused = overlayDepth > 0;
  loop.timeScale = 1;
  slowT = 0;
  phase = 'play';
  phaseT = 0;
  ui.hud.show();
  input.reset();
  hintMoveT = 0;
  portalHintShows = 0;
  // stage 4: the field fades in, the zone's song starts from its beginning (the daily: its zone's
  // song), the boss song downloads meanwhile (music on) and is decoded BOSS_SONG_LEAD s before the
  // zone boss (syncAudio); the HUD's daily chip follows the run kind
  fadeInRun();
  if (typeof fx.resetCaps === 'function') fx.resetCaps(); // 2.0 Phase 8: caps count per run
  audioCall('stopAccents'); // 2.0.1: a quick NOCHMAL must not open the run with the last one's stinger
  setMusic(zoneSong(w), true);
  prefetchRunSongs(w);
  bossSongReady = false;
  intensityAcc = INTENSITY_EVERY;
  lastDailyScore = undefined;
  dailyScoreAcc = 0;
  updateDailyScore();
  if (idle) wakeUp();
}

// --- run snapshot (2.0 phase 1, ARCHITECTURE.md §17) ------------------------------------------
// A running run is kept whenever the app is left (hidden / pagehide): Android may kill a hidden
// app without another frame. Back in the app, the snapshot is dropped again (nothing was lost).
// The next start after a kill continues the run in the pause screen – WEITER, NEUSTART or RUN
// AUFGEBEN as usual. A snapshot that cannot be continued (another version, broken data) is booked
// as a death from the summary kept next to it: a run is never lost. Only a session that can book a
// result consumes it; one that cannot leaves it alone until lateMeta() or the next start takes it
// over (keptRunWaits). A meta module failed: the run waits as it is. The meta layer is only late
// (2.0.1): the run goes on all the same (keptRunId) – kept, and replaced only by its own newer state
// or by its end, which then waits to be booked (keepRunEnd).
const RUN_KEY = 'voidrunners.run';
const RUN_REC_VERSION = 1;
let keptRunWaits = false; // the kept run waits for a session that can book it: this one never drops it
let keptRunId = null; // … and is on screen all the same (the meta layer is late): the runId it is kept under

/** The meta layer can book a run's result: a save and applyRunResult (a stand-in profile is not enough). */
function canBookRuns() {
  return !!store && !!profile && !!metaFn('progression', 'applyRunResult');
}

function saveRunSnapshot() {
  if (scene !== 'run' || !world || ended !== null || botEnabled || typeof sim.snapshotWorld !== 'function') return;
  if (keptRunWaits && world.runId !== keptRunId) return; // a run of this session never replaces the waiting one
  const s = world.state;
  // ended runs are credited (commitOnLeave); 2.3 D: an open pact offer is kept with the run (it opens again)
  if (s !== 'playing' && s !== 'levelup' && s !== 'portal' && s !== 'pact') return;
  const t0 = performance.now();
  let rec;
  try {
    rec = {
      v: RUN_REC_VERSION,
      version: CONFIG.version,
      at: Date.now(),
      runId: world.runId,
      adReviveUsed,
      summary: sim.getRunSummary(world), // the fallback: booked as a death if the world cannot be restored
      world: sim.snapshotWorld(world),
    };
  } catch (err) {
    reportError(err, 'snapshotWorld');
    return;
  }
  let text = '';
  try {
    text = JSON.stringify(rec);
    localStorage.setItem(RUN_KEY, text);
    life.note('run-saved', Math.round(text.length / 1024) + ' KB ' + Math.round(performance.now() - t0) + ' ms');
  } catch {
    // quota (or storage blocked): keep at least the summary, so the run is booked as a death
    try {
      rec.world = null;
      localStorage.setItem(RUN_KEY, JSON.stringify(rec));
      life.note('run-saved', 'summary only');
    } catch {
      life.note('run-save-failed');
    }
  }
}

/**
 * 2.0.1: the kept run continued while the meta layer is late ended before it came – nothing could
 * book it. Its end replaces its snapshot (summary, no world, ended), so lateMeta() or the next start
 * books it as it ended: a death is never undone by continuing from before it. → true when kept.
 */
function keepRunEnd(w, summary) {
  const rec = JSON.stringify({ v: RUN_REC_VERSION, version: CONFIG.version, at: Date.now(), runId: w.runId, adReviveUsed, summary, world: null, ended: true });
  try {
    localStorage.setItem(RUN_KEY, rec);
  } catch {
    // 2.0.1 review: no room – the snapshot from before is in the way, and the end record is far smaller:
    // it takes its place (else, the meta layer never coming, the next start continued the run from
    // before its death). Blocked for good: the snapshot from before goes back – continued, never lost.
    let old = null;
    try {
      old = localStorage.getItem(RUN_KEY);
      localStorage.removeItem(RUN_KEY);
      localStorage.setItem(RUN_KEY, rec);
    } catch {
      try {
        if (old !== null) localStorage.setItem(RUN_KEY, old);
      } catch {
        // nothing more to try: the results say „Speichern nicht möglich“
      }
      life.note('run-save-failed', 'end');
      return false;
    }
  }
  keptRunId = null; // no run on screen any more: its end waits like a snapshot that cannot be continued
  life.note('run-saved', 'end');
  return true;
}

function readRunSnapshot() {
  try {
    const rec = JSON.parse(localStorage.getItem(RUN_KEY) || 'null');
    return isObj(rec) && rec.v === RUN_REC_VERSION ? rec : null;
  } catch {
    return null; // unreadable: dropped below
  }
}

function clearRunSnapshot() {
  if (keptRunWaits) return; // an earlier session's run waits for one that can book it
  try {
    localStorage.removeItem(RUN_KEY);
  } catch {
    // storage blocked: nothing kept anyway
  }
}

/**
 * The kept run cannot go on: it ends as a death (its summary), like a run given up – or it had ended
 * already (keepRunEnd: its end, as its results showed it; no toast then).
 */
function bookLostRun(rec) {
  if (!profile || !isObj(rec.summary) || !metaFn('progression', 'applyRunResult')) return;
  syncProfile();
  const reward = metaCall('progression', 'applyRunResult', profile, rec.summary, { now: now(), hints: false });
  saveNow();
  if (reward && !reward.duplicate) {
    if (rec.ended !== true) ui.toast(t('Der letzte Run ließ sich nicht fortsetzen – er wurde als beendet gewertet'), 'warn');
    // 2.0 global leaderboard: it counts there too – with the version and the time of the snapshot
    // (2.0.1 review: it carried this build's version, so an older build's run passed MIN_VERSION)
    queueOnline(rec.summary, rec.at, typeof rec.version === 'string' ? rec.version : '0.0.0');
  }
}

/**
 * Boot: a run the OS ended while the app was in the background continues – in the pause screen
 * (a pending level-up or portal decision shows its screen). → true when a run is on screen now.
 * metaLate: the meta layer missed the boot's timeout (it may still come: lateMeta).
 */
function resumeSavedRun(metaLate = false) {
  let rec = readRunSnapshot();
  if (rec === null) {
    clearRunSnapshot(); // missing, or not ours to read
    return false;
  }
  // 2.0 audit: only a session that can book the result takes the run over – a profile alone proves
  // nothing (initProfile always has one, a stand-in when the meta layer failed). Otherwise the run
  // waits for lateMeta() or the next start, and nothing of this session overwrites or drops it.
  const own = canBookRuns();
  if (own) {
    keptRunWaits = false;
    clearRunSnapshot(); // consumed once, whatever happens below
    // booked already – here, or in another window that continued the same snapshot (the ring of runIds)
    if (metaCall('progression', 'runBooked', profile, rec.runId) === true) return false;
  } else {
    keptRunWaits = true;
    life.note('run-waits');
    // A meta module failed: the run waits as it is. 2.0.1: the meta layer is only late – the run goes
    // on all the same (a stand-in run in its place, on a stand-in profile, would make lateMeta book
    // this one as ended), still kept until lateMeta() takes it over
    if (!metaLate) return false;
  }
  let w = null;
  if (rec.version === CONFIG.version && rec.world && typeof sim.restoreWorld === 'function') {
    w = safe(() => sim.restoreWorld(rec.world), 'restoreWorld') || null;
    if (w && w.runId !== rec.runId) w = null;
  }
  if (w === null) {
    life.note(rec.ended === true ? 'run-ended' : 'run-lost', rec.version === CONFIG.version ? 'restore failed' : 'version ' + rec.version);
    if (own) bookLostRun(rec); // (else lateMeta books it)
    return false;
  }
  if (!own) keptRunId = w.runId; // before enterRun: the kept run stays kept
  enterRun(w);
  adReviveUsed = rec.adReviveUsed === true;
  rec = null;
  life.note('run-restored', Math.round(w.time) + ' s ' + w.state);
  // Continued while the page is still hidden (Android recreated the activity in the background after
  // its renderer was killed): no hidden transition follows to keep it, so it is kept again right
  // away – a second kill before the player is back must not lose it (onLifeShow drops it then)
  if (life.state === HIDDEN) saveRunSnapshot();
  restoredNote = w.runId;
  if (w.state === 'playing') openPause();
  else ui.toast(t('Run wiederhergestellt'), 'restore'); // the level-up cards / the portal decision come first
  return true;
}

/**
 * lateMeta(): the meta layer a kept run waited for (resumeSavedRun) has arrived – this session can
 * book now. The kept run on screen (the boot continued it) is this session's run from here on:
 * nothing is started or booked, its end books it like any run's (once – the ring of runIds). It
 * ended meanwhile: its end is booked now, its results show the reward. Without a run on screen the
 * kept run continues as at a normal start. A run of this session in its place (the kept one could
 * not be continued, or its end waits): that one stays, the kept one is booked as ended – never two
 * runs at once, never a run lost or booked twice.
 */
function takeOverKeptRun() {
  keptRunWaits = false;
  const id = keptRunId;
  keptRunId = null;
  // its end is still on screen, unbooked (kept by keepRunEnd – or not even that, storage full)
  if (ended !== null && world && ended.world === world && (ended.waits === true || world.runId === id)) {
    ended = null; // booked now, like any run's end
    if (scene === 'results' && phase === 'results') finishRun(); // and its results again, with the reward
    else commitRun(); // (its death or extraction is still on screen: the results follow with it)
    return;
  }
  if (id !== null && world && world.runId === id) {
    if (life.state === HIDDEN) saveRunSnapshot(); // kept again at once, as a run continued hidden is
    else clearRunSnapshot(); // kept again when the app is left
    return;
  }
  if (scene !== 'run') {
    resumeSavedRun();
    return;
  }
  const rec = readRunSnapshot();
  clearRunSnapshot();
  if (rec === null || metaCall('progression', 'runBooked', profile, rec.runId) === true) return;
  life.note(rec.ended === true ? 'run-ended' : 'run-lost', 'meta layer late');
  bookLostRun(rec);
}

// 2.1.2 (user, 05.12.2026): CONFIG.daily.attempts daily runs a day, and turning the device clock must not bring
// more. So before a daily starts the game asks the server for its clock: the leaderboard's top list carries it
// (`at`), a plain GET without an account – also from the DEV app, which otherwise never talks to the live board.
// Dev hosts (localhost, the tests) and the bot have no server and count on the device clock alone.
let dailyGate = false; // a daily start is waiting for the server's clock

function dailyTriesNow() {
  const s = metaFn('daily', 'dailyTries') && profile ? metaCall('daily', 'dailyTries', profile, now()) : null;
  return isObj(s) && s.max > 0 ? s : null;
}

function dailyClockEndpoint() {
  if (DEV_HOST || botEnabled) return '';
  return CONFIG.online && typeof CONFIG.online.endpoint === 'string' ? CONFIG.online.endpoint : '';
}

/**
 * The server's clock in ms, or null (offline, an error, no answer within 6 s). 2.2 C review M1: the worker's `now`
 * (the time of the request) – `at` is when its kept top list was built, up to an hour old: right after 00:00 UTC
 * that stood in another day or week than an honest device, and the daily's and the week's date check turned it
 * down. `at` only for a worker from before 2.2, which sends no `now` (the old behaviour until the update is live).
 */
async function serverNow(endpoint) {
  const ctl = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = setTimeout(() => ctl && ctl.abort(), 6000);
  try {
    const r = await fetch(endpoint + '/v1/leaderboard/top?board=alltime&n=1', ctl ? { signal: ctl.signal } : undefined);
    if (!r.ok) return null;
    const j = await r.json();
    const pick = (v) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : null);
    return pick(j && j.now) ?? pick(j && j.at);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Daily challenge (UTC day): seed, character and zone of the day, heat 0, no shop bonuses. Returns null when it
 * cannot start (onFail() is called, also when the server's answer turns it down later), else a truthy value.
 */
function startDailyRun(onFail) {
  const fail = (msg) => {
    if (msg) ui.toast(msg, 'warn');
    if (typeof onFail === 'function') onFail();
    return null;
  };
  const info = metaCall('daily', 'dailyInfo', now());
  if (!isObj(info) || info.seed == null) return fail(t('Daily Challenge gerade nicht verfügbar'));
  const NONE = t('Heute kein Daily-Versuch mehr – morgen wieder');
  const tries = dailyTriesNow();
  if (tries && tries.left <= 0) return fail(NONE);
  const go = () => {
    if (tries) {
      syncProfile();
      // counted at the start and saved at once: closing the app never gives the attempt back
      if (metaCall('daily', 'useDailyTry', profile, now()) !== true) return fail(NONE);
      saveNow();
    }
    return startRun({
      seed: info.seed,
      daily: true,
      characterId: typeof info.characterId === 'string' ? info.characterId : undefined,
      zoneIndex: Number.isInteger(info.zoneIndex) ? info.zoneIndex : undefined,
      heat: 0,
      meta: null,
    });
  };
  const endpoint = tries ? dailyClockEndpoint() : '';
  if (!endpoint) return go();
  if (dailyGate) return true;
  dailyGate = true;
  const from = scene;
  serverNow(endpoint).then((at) => {
    dailyGate = false;
    if (scene !== from) return; // the player went on meanwhile
    if (at === null) return fail(t('Daily braucht Internet – das Datum wird geprüft'));
    if (metaCall('daily', 'dailyClockOk', now(), at) !== true) return fail(t('Datum oder Uhrzeit deines Geräts stimmt nicht'));
    go();
  });
  return true;
}

// 2.2 C (user decision F3): the weekly challenge pays its tiers once a week and the plan cycles after its last row,
// so the device clock must not pick the week. Before a weekly run starts, the server's clock is asked (serverNow, as
// for the daily) once per app session – and again after every return from the background; in between the session
// trusts its check while the device clock runs with performance.now() (a jump of more than CONFIG.daily.clockSlackMs,
// or a week that turned on one clock only, asks again). No answer: no start (also without an endpoint – fail closed).
// Dev hosts and the bot count on the device clock, as for the daily; the dev tools' runs skip it and stay home.
let weeklyGate = false; // a weekly start is waiting for the server's clock
let weeklyClock = null; // { server, perf, device }: this session's check (null: ask the server before the next start)
let weeklyEpoch = 0; // + 1 on every leave of and return to the app: an answer from before never counts after it
// 2.2 C (the user's phone test): serverNow waits up to 6 s – a start still waiting after WEEKLY_HINT_MS says so
// („Datum wird geprüft …"), so the frozen run of a NEUSTART never looks like a hang. The answer usually comes first.
const WEEKLY_HINT_MS = 700;
let weeklyHintTimer = 0;

function clearWeeklyHint() {
  clearTimer(weeklyHintTimer);
  weeklyHintTimer = 0;
}

function weeklyClockEndpoint() {
  if (DEV_HOST || botEnabled) return '';
  return CONFIG.online && typeof CONFIG.online.endpoint === 'string' ? CONFIG.online.endpoint : '';
}

/** 2.2 C: the session's last check still holds – the device clock moved with performance.now() and the week is the server's. */
function weeklyClockTrusted() {
  const c = weeklyClock;
  if (c === null) return false;
  const ran = performance.now() - c.perf;
  const slack = Number(isObj(CONFIG.daily) ? CONFIG.daily.clockSlackMs : NaN);
  if (!(ran >= 0) || !(Math.abs(now() - c.device - ran) <= (Number.isFinite(slack) && slack >= 0 ? slack : 0))) return false;
  return metaCall('weekly', 'weeklyClockOk', now(), c.server + ran) === true;
}

/** 2.2 C: the app was left or is back – the next weekly start asks the server again (F3); a waiting hint is dropped. */
function forgetWeeklyClock() {
  weeklyClock = null;
  weeklyEpoch++;
  clearWeeklyHint();
}

/** 2.2 C: the runId of a weekly run the dev tools started (__vr.startWeekly, ?week=, debug F) – never online. */
function devWeekRun(runId) {
  return typeof runId === 'string' && runId.startsWith(DEV_WEEK_RUN);
}

/**
 * 2.2 C: the weekly challenge (PLAN-2.2.md C) – this week's row of the plan: its seed, runner, zone and mutators, heat 0,
 * no shop bonuses, no relic, credits × weeklyPay (user decision F1). opts.week: the week the player saw (NOCHMAL /
 * the WOCHE tab) – another one now (Monday 00:00 UTC passed) opens the window on it instead. opts.dev (DEV_CHEATS):
 * that week's row without the date check, a run marked to stay home. From a run (the pause's NEUSTART): opts.still()
 * says whether the start is still wanted when the server answers, opts.before() runs right before the new run starts.
 * Returns null when it cannot start (onFail() is called, also when the server's answer turns it down later), else a
 * truthy value (the world when it started at once).
 */
function startWeeklyRun(onFail, opts) {
  const o = isObj(opts) ? opts : {};
  const dev = DEV_CHEATS && o.dev === true && typeof o.week === 'string' && weekPlan(o.week) !== null;
  const still = typeof o.still === 'function' ? o.still : null;
  const fail = (msg) => {
    if (msg) ui.toast(msg, 'warn');
    if (typeof onFail === 'function') onFail();
    return null;
  };
  // the week moved on (or went away) since the player saw it: the window again, on what is now – from a run, a note
  // (the window is the menu's; the run in front of the player stays)
  const moved = () => {
    if (typeof onFail === 'function') onFail();
    if (scene === 'menu') openDaily('weekly');
    else if (still) ui.toast(t('Neue Woche – starte sie im Menü'), 'warn');
    return null;
  };
  const NONE = t('Wochen-Herausforderung gerade nicht verfügbar');
  const at = () => (dev ? Date.parse(o.week + 'T12:00:00Z') : now());
  if (!dev && !weeklyShown()) return fail(NONE);
  const first = weeklyInfoAt(at());
  if (!first) return fail(NONE);
  if (typeof o.week === 'string' && first.week !== o.week) return moved();
  const go = () => {
    const info = weeklyInfoAt(at());
    if (!info || info.week !== first.week) return moved(); // the week turned while the server was asked
    syncProfile();
    const pay = Number(metaCall('weekly', 'weeklyPay', profile, info.zoneIndex));
    if (!(pay > 0 && pay <= 1)) return fail(NONE);
    // 2.2 C QA: the zone boss of a week above the highest open zone pays at most that zone's boss (createWorld)
    const payZone = Number(metaCall('weekly', 'weeklyPayZone', profile, info.zoneIndex));
    if (!Number.isInteger(payZone)) return fail(NONE);
    if (typeof o.before === 'function') o.before();
    return startRun({
      seed: info.seed,
      runId: dev ? DEV_WEEK_RUN + newRunId() : undefined,
      weekly: { week: info.week, mutators: info.mutators.map((m) => m.id), pay, payZone },
      characterId: info.characterId,
      zoneIndex: info.zoneIndex,
      heat: 0,
      meta: null,
    });
  };
  if (dev || DEV_HOST || botEnabled) return go(); // the device clock (dev hosts, the bot) – the dev tools' runs stay home
  const endpoint = weeklyClockEndpoint();
  if (!endpoint) return fail(t('Woche braucht Internet – das Datum wird geprüft')); // no server: no week (fail closed)
  if (weeklyClockTrusted()) return go();
  if (weeklyGate) return true;
  weeklyGate = true;
  const from = scene;
  const epoch = weeklyEpoch;
  // the server is asked for real (not a trusted check): the hint only if its answer takes a moment – never after the
  // answer, never once the app was left (forgetWeeklyClock clears it, the epoch tells a late timer)
  clearWeeklyHint();
  weeklyHintTimer = setTimer(() => {
    weeklyHintTimer = 0;
    if (weeklyGate && epoch === weeklyEpoch) ui.toast(t('Datum wird geprüft …'));
  }, WEEKLY_HINT_MS);
  serverNow(endpoint).then((server) => {
    weeklyGate = false;
    clearWeeklyHint();
    if (still ? !still() : scene !== from) return; // the player went on meanwhile
    if (epoch !== weeklyEpoch) return fail(null); // the app was left meanwhile: that answer counts no more (F3)
    if (server === null) return fail(t('Woche braucht Internet – das Datum wird geprüft'));
    if (metaCall('weekly', 'weeklyClockOk', now(), server) !== true) return fail(t('Datum oder Uhrzeit deines Geräts stimmt nicht'));
    weeklyClock = { server, perf: performance.now(), device: now() };
    go();
  });
  return true;
}

/** 2.2 C (__vr.startWeekly, DEV_CHEATS): a weekly run of `week` (default: this one) – no date check, never online. */
function devStartWeekly(week) {
  const w = typeof week === 'string' ? week : weekKeyOf(now());
  if (!DEV_CHEATS || !w || !weekPlan(w)) return null;
  return startWeeklyRun(null, { dev: true, week: w });
}

/**
 * NOCHMAL / NEUSTART: the same kind of run again (a daily attempt repeats today's daily – if one is left; 2.2 C: a
 * weekly attempt the same week, with its date check – a week that ended meanwhile opens the window on the new one).
 */
function restartRun() {
  if (runIsDaily) {
    startDailyRun(() => openMenu());
    return;
  }
  if (runWeekly !== null) {
    startWeeklyRun(() => openMenu(), { week: runWeekly.week, dev: runWeekly.dev });
    return;
  }
  // 2.2 A: a test run of the abyss repeats as one (dev hosts); a real one by the menu's choice, as any run
  if (runAbyss !== null && runAbyss.dev && DEV_CHEATS && !abyssChosen()) {
    startRun({ abyss: true });
    return;
  }
  startRun();
}

function hideMoveHint() {
  if (!hintActive) return;
  hintActive = false;
  ui.hideHint('move');
}

function hidePortalHint(learned) {
  if (portalHintActive) {
    portalHintActive = false;
    ui.hideHint('portal');
  }
  if (learned || portalHintShows >= PORTAL_HINT_MAX) learnHint('portal');
}

/**
 * Slow motion: timeScale `scale` now, easing back to 1 over `seconds`. Requests merge – while one
 * runs, the slower start and the later end win (a short request, e.g. an evolution right after
 * the cards' resume ramp, never cuts a longer or slower one short).
 */
function requestSlowMo(scale, seconds) {
  if (!(seconds > 0)) return;
  let s = clamp(scale, 0.05, 1);
  let d = seconds;
  if (slowT > 0) {
    if (loop.timeScale < s) s = loop.timeScale;
    if (slowT > d) d = slowT;
  }
  slowScale = s;
  slowDur = d;
  slowT = d;
  loop.timeScale = s;
}

// --- stage 4: live daily score (HUD chip) and the pause's best of the day -----------------------

/**
 * ≤ 2×/s in a daily run: dailyScore(getRunSummary(world)) → ui.hud.setDailyScore (null outside the daily). 2.2 C: in a
 * weekly run as well – the week counts the daily's points (meta/weekly.js recordWeekly).
 */
function updateDailyScore() {
  const set = ui.hud.setDailyScore;
  if (!set) return;
  let n = null;
  if (world && (world.daily || isObj(world.weekly))) {
    const f = metaFn('daily', 'dailyScore');
    if (f) {
      try {
        const res = f(sim.getRunSummary(world));
        const v = res ? Number(res.score) : NaN;
        n = Number.isFinite(v) && v >= 0 ? Math.floor(v) : null;
      } catch (err) {
        reportError(err, 'dailyScore');
      }
    }
  }
  if (n === lastDailyScore) return;
  lastDailyScore = n;
  safe(() => set(n), 'hud.setDailyScore');
}

/** UTC day the current daily run counts for (its seed 'daily-YYYY-MM-DD'). */
function dailyDayNow() {
  const m = world && typeof world.seed === 'string' ? /^daily-(\d{4}-\d{2}-\d{2})$/.exec(world.seed) : null;
  return m ? m[1] : utcDayKey(now());
}

/** Today's best daily score (pause „Bestwert heute"); null outside the daily or before a first attempt. */
function dailyBestNow() {
  if (!world || !world.daily || !profile) return null;
  const v = Number(metaCall('daily', 'dailyBest', profile, dailyDayNow()));
  return Number.isFinite(v) && v > 0 ? Math.floor(v) : null;
}

/** 2.2 C: the week's best score (pause „Bestwert der Woche"); null outside a weekly run or before a first attempt. */
function weeklyBestNow() {
  if (!world || !isObj(world.weekly) || !profile) return null;
  const v = Number(metaCall('weekly', 'weeklyBest', profile, world.weekly.week));
  return Number.isFinite(v) && v > 0 ? Math.floor(v) : null;
}

function updateSlowMo(dt) {
  if (slowT <= 0) return;
  slowT -= dt;
  if (slowT <= 0) {
    slowT = 0;
    loop.timeScale = 1;
  } else {
    loop.timeScale = slowScale + (1 - slowScale) * easeInCubic(1 - slowT / slowDur);
  }
}

// --- level-up / chest cards --------------------------------------------------------------------

/** „GRATIS NEU MISCHEN ▶": no reroll left, a rewarded reroll left (never daily, 2.2 C never weekly), the offer can change. */
function adRerollOffered() {
  if (!world || world.daily || isObj(world.weekly) || !rewardedAvailable('reroll') || typeof sim.canAdReroll !== 'function' || typeof sim.grantRerolls !== 'function') return false;
  return safe(() => sim.canAdReroll(world), 'canAdReroll') === true;
}

function adRerollsLeftNow() {
  if (typeof sim.adRerollsLeft === 'function') {
    const n = safe(() => sim.adRerollsLeft(world), 'adRerollsLeft');
    if (Number.isFinite(n)) return Math.max(0, n | 0);
  }
  return Math.max(0, (ADS_CFG.rerollsPerRun | 0) - (world.adRerolls | 0));
}

function levelUpOptions() {
  // NEU MISCHEN only when a reroll can change the offer (a complete build would just waste it).
  let canReroll = world.rerolls > 0;
  try {
    if (typeof sim.canReroll === 'function') canReroll = sim.canReroll(world);
  } catch (err) {
    reportError(err, 'canReroll');
  }
  const o = { onPick, rerolls: canReroll ? world.rerolls | 0 : 0, onReroll };
  // mastery part 2: the weapons' mastery marks I–X on the weapon cards – read from the profile, the run never sees them
  const marks = profile ? metaCall('views', 'weaponMarksModel', profile) : null;
  if (marks) o.weaponMarks = marks;
  if (world.choiceSource === 'chest') o.title = t('TRUHE');
  if (!canReroll && adRerollOffered()) {
    o.onAdReroll = onAdReroll;
    o.adRerollsLeft = adRerollsLeftNow();
    o.noAds = isNoAds();
  }
  return o;
}

function showCards() {
  const choices = Array.isArray(world.levelChoices) ? world.levelChoices : [];
  if (choices.length === 0) console.warn('[VOID RUNNERS] level-up without choices');
  if (world.choiceSource === 'chest') learnHint('chest');
  ui.showLevelUp(choices, levelUpOptions());
}

function showLevelUp() {
  phase = 'levelup';
  phaseT = 0;
  input.reset();
  showCards();
}

function applyPick(index) {
  const w = world;
  try {
    sim.applyChoice(w, index);
  } catch (err) {
    reportError(err, 'applyChoice');
  }
  if (w !== world) return;
  if (w.state === 'levelup') {
    // further pending level-ups / chests: next set of cards right away (taps guarded for PICK_GUARD)
    phaseT = 0;
    showCards();
  } else {
    ui.hideLevelUp();
    phase = 'play';
    phaseT = 0;
    input.reset();
    requestSlowMo(RESUME_SLOWMO, RESUME_RAMP); // the cards still fade out: ease time back in
    flushAutoPause();
  }
}

function onPick(index) {
  if (!world || world.state !== 'levelup' || phase !== 'levelup' || overlayDepth > 0) return;
  if (phaseT < PICK_GUARD) {
    // Too early (thumb still on the glass). The screen may already have closed itself, so
    // show the same cards again instead of leaving the run stuck in 'levelup'.
    showCards();
    return;
  }
  applyPick(index | 0);
}

function onReroll() {
  if (!world || world.state !== 'levelup' || phase !== 'levelup' || overlayDepth > 0) return;
  let ok = false;
  try {
    ok = typeof sim.rerollChoices === 'function' && sim.rerollChoices(world) === true;
  } catch (err) {
    reportError(err, 'rerollChoices');
  }
  if (!ok) return;
  phaseT = 0;
  showCards();
}

/**
 * „GRATIS NEU MISCHEN ▶" → rewarded ad → grantRerolls(world, 1) → rerollChoices → new cards. The
 * returned promise keeps the button busy while the ad plays; a cancelled ad (false) just re-arms it.
 */
function onAdReroll() {
  const w = world;
  if (!w || w.state !== 'levelup' || phase !== 'levelup' || adBusy || overlayDepth > 0) return false;
  adBusy = true;
  return runAd('reroll').then((ok) => {
    adBusy = false;
    if (w !== world || w.state !== 'levelup' || phase !== 'levelup') return false;
    if (!ok) return false; // cancelled: the same cards, the button armed again
    if ((safe(() => sim.grantRerolls(w, 1), 'grantRerolls') | 0) > 0) safe(() => sim.rerollChoices(w), 'rerollChoices');
    phaseT = 0; // taps guarded again for PICK_GUARD
    showCards(); // deals the new cards (NEU MISCHEN stays if the reroll could not be used)
    return true;
  });
}

function botPick() {
  let i = 0;
  try {
    i = botModule.botChoose(world) | 0;
  } catch (err) {
    reportError(err, 'botChoose');
  }
  applyPick(i);
}

// --- extraction portal: „NOCH EINE MINUTE?" -----------------------------------------------------

function fallbackPortalModel(w) {
  const heatCfg = CONFIG.heat || {};
  const credits = Math.floor(w.credits || 0);
  const retention = Number.isFinite(w.retention) ? w.retention : (CONFIG.run && CONFIG.run.deathRetention) || 0.3;
  const heat = w.heat | 0;
  // 2.1: an extraction raises heat only up to the zone's cap (CONFIG.zones[i].heatMax, like progression.nextHeat)
  const zoneCfg = Array.isArray(CONFIG.zones) ? CONFIG.zones[w.zoneIndex | 0] : null;
  const heatCap = Math.min(heatCfg.max || 10, zoneCfg && typeof zoneCfg.heatMax === 'number' ? zoneCfg.heatMax : heatCfg.max || 10);
  return {
    credits,
    keepExtract: credits,
    keepDeath: Math.floor((credits * Math.round(retention * 100)) / 100), // = getRunSummary
    retentionPct: Math.round(retention * 100),
    heat,
    // 2.1.3: only after the zone boss (CONFIG.heat.needBoss)
    heatAfterExtract: w.daily || (heatCfg.needBoss === true && w.bossKilled !== true) ? heat : Math.max(heat, Math.min(heatCap, heat + (heatCfg.extract || 1))),
    heatAfterDeath: w.daily ? heat : Math.max(0, heat + (heatCfg.death || -1)),
    time: w.time || 0,
    final: !!(w.portal && w.portal.final),
    index: (w.portal && w.portal.index) || 1,
    daily: !!w.daily,
    nextThreat: null,
  };
}

function showPortalScreen() {
  phase = 'portal';
  phaseT = 0;
  input.reset();
  hidePortalHint(true);
  if (!ui.has('showPortal')) {
    // No decision screen in this build: keep fighting (never end a run without asking).
    if (!botEnabled) decidePortal(false);
    return;
  }
  const model = weeklyPortalModel(metaCall('views', 'portalModel', world, profile) || fallbackPortalModel(world), world);
  ui.showPortal(model, { onExtract: () => decidePortal(true), onContinue: () => decidePortal(false) });
}

/**
 * 2.2 C: a weekly run leaves heat as it is, like the daily – views.portalModel knows only the daily (outside it, it
 * reads the profile's heat and its next step), so the week's stake is set here: the run's heat (0) before and after
 * either way, no step and no cap note, and the mark WOCHE (screens/portal.js model.weekly).
 */
function weeklyPortalModel(m, w) {
  if (!isObj(m) || !w || w.daily || !isObj(w.weekly)) return m;
  const heat = w.heat | 0;
  return { ...m, daily: false, weekly: true, heat, heatAfterExtract: heat, heatAfterDeath: heat, heatStep: null, capText: null };
}

function decidePortal(extract) {
  const w = world;
  if (!w || w.state !== 'portal' || (phase !== 'portal' && phase !== 'portalWait')) return;
  ui.hidePortal();
  try {
    if (typeof sim.chooseExtraction === 'function') sim.chooseExtraction(w, extract === true);
  } catch (err) {
    reportError(err, 'chooseExtraction');
  }
  if (w !== world) return;
  if (w.state === 'playing') {
    phase = 'play';
    phaseT = 0;
    input.reset();
    requestSlowMo(UNPAUSE_SLOWMO, UNPAUSE_RAMP); // like after WEITER
    flushAutoPause();
  }
  // 'extracted': updateFlow plays the extraction and shows the results
}

function botPortal() {
  let extract = false;
  const f = typeof sim.botPortal === 'function' ? sim.botPortal : typeof botModule.botPortal === 'function' ? botModule.botPortal : null;
  if (f) {
    try {
      extract = f(world) === true;
    } catch (err) {
      reportError(err, 'botPortal');
    }
  } else {
    const pt = world.portal;
    extract = !!(pt && (pt.final || (pt.index | 0) >= botExtractAt));
  }
  if (world.state === 'portal') decidePortal(extract);
  else ui.hidePortal(); // botPortal applied the decision itself: updateFlow follows the new state
}

// --- 2.3 D: DER ABGRUND's pact after a warden („PAKT DES ABGRUNDS") ------------------------------

/**
 * The pact dialog's model (ui/models.normPact) from the run's offer (world.abyss.offer) and CONFIG.abyss.pacts: a card
 * per pact (its name, bad and good side, the wage it adds), the wage so far and the pacts taken. null: nothing offered.
 */
function pactModel(w) {
  const A = isObj(CONFIG.abyss) ? CONFIG.abyss : null;
  const ab = w && isObj(w.abyss) ? w.abyss : null;
  const P = A !== null && isObj(A.pacts) ? A.pacts : null;
  if (ab === null || P === null || !Array.isArray(ab.offer)) return null;
  const step = isObj(A.wage) && Number(A.wage.pact) > 0 ? Number(A.wage.pact) : 0;
  const pct = Math.round(step * 100);
  const cards = [];
  for (const id of ab.offer) {
    const p = typeof id === 'string' && Object.prototype.hasOwnProperty.call(P, id) && isObj(P[id]) ? P[id] : null;
    if (p === null) continue;
    cards.push({ id, name: p.name, bad: p.bad, good: p.good, wage: pct > 0 ? t('+{0} % Lohn', pct) : '', icon: p.icon, color: p.color });
  }
  if (cards.length === 0) return null;
  const taken = Array.isArray(ab.pacts) ? ab.pacts : [];
  return {
    kicker: t('PAKT DES ABGRUNDS'),
    title: t('Ein Pakt für die Tiefe?'),
    note: t('Er gilt bis zum Ende des Runs. Jeder Pakt hebt deinen Lohn.'),
    cards,
    noneText: t('Kein Pakt'),
    wageText: metaCall('views', 'abyssWageText', ab.wage, taken.length) || '',
    taken: metaCall('abyss', 'pactMarks', taken) || [],
  };
}

function showPactScreen() {
  phase = 'pact';
  phaseT = 0;
  input.reset();
  const model = pactModel(world);
  const opened = model !== null && ui.has('showPact') && ui.call('showPact', model, { onPick: (id) => decidePact(id), onNone: () => decidePact(null) }) === true;
  if (opened) audioCall('cue', 'abyssPact');
  // no dialog in this build (or nothing it can show): no pact – the run never waits on a question nobody sees
  else if (!botEnabled) decidePact(null);
}

/** The pact taken (its id) or none (null) – sim.choosePact; the run goes on (the golden portal's time starts now). */
function decidePact(id) {
  const w = world;
  if (!w || w.state !== 'pact' || (phase !== 'pact' && phase !== 'pactWait')) return;
  ui.call('hidePact');
  let ok = false;
  try {
    ok = sim.choosePact(w, typeof id === 'string' ? id : null) === true;
  } catch (err) {
    reportError(err, 'choosePact');
  }
  if (w !== world) return;
  // an id the offer does not hold (never from the dialog): no pact then, so the run cannot hang on its offer
  if (!ok && w.state === 'pact') safe(() => sim.choosePact(w, null), 'choosePact');
  if (w.state === 'playing') {
    phase = 'play';
    phaseT = 0;
    input.reset();
    requestSlowMo(RESUME_SLOWMO, RESUME_RAMP); // like after the last card: the dialog still fades out
    flushAutoPause();
  }
}

function botPactPick() {
  let id = null;
  try {
    id = typeof sim.botPact === 'function' ? sim.botPact(world) : null;
  } catch (err) {
    reportError(err, 'botPact');
  }
  decidePact(typeof id === 'string' ? id : null);
}

// --- death: rewarded revive offer -------------------------------------------------------------
// After the Phönix (sim) a death may offer one rewarded revive per run: not in the daily (fair
// leaderboard), not after RUN AUFGEBEN, never for the bot. The run is credited only once the
// decision falls: accepted + ad watched → revivePlayer, the run goes on; declined / timed out /
// ad cancelled → credit as a death + results. Hidden / pagehide while the offer is pending or while
// the demo video plays credits the death at once (the video closes without a reward, the results
// wait on return) – except when the video already finished (its „Belohnung erhalten!" moment):
// that still revives, the run waits in the pause (stage 4, finishWatchedRevive). On mobile, hidden
// is the last event before the OS may discard the page – a
// swipe-away or a tab discard fires no pagehide. Only a native ad SDK (store build: AdMob; its adapter
// sets AdService.hidesPage = true) makes hidden wait for the ad's result: its activity is translucent,
// the page stays visible under it and turns hidden only when the ad is interrupted (screen off, a call,
// another app) – main.js keeps the pending death for that time (persistPendingDeath). 2.2 QA: corrected,
// this said the ad hid the page for every ad (ads-admob.js, ARCHITECTURE.md: it stays visible).

function reviveSeconds() {
  const s = Number(ADS_CFG.reviveSeconds);
  return Number.isFinite(s) && s > 0 ? s : 5;
}

function canOfferRevive(w) {
  // 2.2 C: never in a weekly run either – the same fair start and end for everyone, like the daily
  if (!w || w.daily || isObj(w.weekly) || w.abandoned || adReviveUsed || !ui.has('showRevive') || typeof sim.revivePlayer !== 'function') return false;
  // The very first run of a profile (the instant run of the first start) stays exactly as before:
  // its death explains the 30 % rule, no ad offer comes in between (§14.1 „Erster Start …").
  if (statRuns() === 0) return false;
  return rewardedAvailable('revive');
}

function hideReviveUI() {
  reviveHeld = false; // the next offer starts with a running countdown
  ui.call('hideRevive');
}

function showReviveOffer() {
  phase = 'revive';
  phaseT = 0;
  input.reset();
  const token = ++reviveToken;
  try {
    ui.showRevive(
      // 2.0: "(Demo)" in the fine print only in the web demo – the app shows real AdMob ads
      { seconds: reviveSeconds(), noAds: isNoAds(), hpPct: Math.round(REVIVE_HP * 100), demo: !NATIVE_APP },
      {
        onAccept: () => acceptRevive(token),
        onDecline: () => declineRevive(token),
      },
    );
  } catch (err) {
    reportError(err, 'showRevive');
    declineRevive(token);
  }
  syncReviveHold(); // the focus may be elsewhere already (the shade pulled down during the death)
}

/**
 * The revive offer's countdown stands still while the focus is elsewhere (lifecycle 'inactive': the
 * notification shade, a system dialog, a heads-up notification) – for the whole time, also past the
 * hold's grace, when a run in play gets its pause panel – and goes on from where it stood once the
 * focus is back; main.js's own backstop (updateFlow) waits as well. Before, the offer ran out
 * meanwhile and the death was booked without a decision. Hidden still books it at once (commitOnLeave).
 */
function syncReviveHold() {
  const held = phase === 'revive' && !botEnabled && life.state === INACTIVE;
  if (held === reviveHeld) return;
  reviveHeld = held;
  ui.call('holdRevive', held);
}

function acceptRevive(token) {
  const w = world;
  if (token !== reviveToken || phase !== 'revive' || !w || w.state !== 'dead' || overlayDepth > 0) return;
  phase = 'reviveAd';
  phaseT = 0;
  hideReviveUI();
  if (adHidesPage() && !isNoAds()) persistPendingDeath(w);
  runAd('revive').then((ok) => {
    clearPendingDeath();
    if (token !== reviveToken || w !== world || phase !== 'reviveAd') return; // committed or revived meanwhile (hidden / pagehide) or a new run
    if (ok && w.state === 'dead' && applyRevive(w)) return;
    // cancelled or failed: the normal death flow
    reviveOffer = false;
    reviveToken++;
    finishRun();
  });
}

/** The rewarded revive paid: back to life with REVIVE_HP, the run (and its music) goes on. True = revived. */
function applyRevive(w) {
  if (!w || w !== world || w.state !== 'dead') return false;
  const revived = safe(() => sim.revivePlayer(w, REVIVE_HP), 'revivePlayer') !== false;
  if (!revived || w.state !== 'playing') return false;
  adReviveUsed = true;
  reviveOffer = false;
  reviveToken++;
  phase = 'play';
  phaseT = 0;
  coveredT = 0;
  input.reset();
  ui.hud.show();
  requestSlowMo(UNPAUSE_SLOWMO, UNPAUSE_RAMP); // the run eases back in
  flushAutoPause();
  return true;
}

/**
 * The app is being left while the revive video is open (§15.6): a video that already finished –
 * the mock shows „Belohnung erhalten!" for 650 ms before it closes itself – still pays. Closing it
 * now reports its result synchronously (the ad service's onClose); a finished video revives the
 * run, which then waits in the pause (opened when the overlay has ended). A finished video is never
 * lost. True = revived; false = the video had not finished (closed like ✕, no reward).
 */
function finishWatchedRevive() {
  const w = world;
  adClosed = null;
  closeOverlay();
  const paid = adClosed !== null && adClosed.kind === 'rewarded' && adClosed.result === true;
  if (!paid || !applyRevive(w)) return false;
  pauseWanted = true;
  return true;
}

/** NEIN DANKE, countdown over, Back: credit the death and show the results. */
function declineRevive(token) {
  if (token !== undefined && token !== reviveToken) return;
  if (phase !== 'revive') return;
  reviveOffer = false;
  reviveToken++;
  hideReviveUI();
  finishRun();
}

/** A native ad SDK (store build adapter: AdService.hidesPage = true): a hidden page during its ad waits for the ad's result. */
function adHidesPage() {
  return !!ads && ads.hidesPage === true;
}

// While a native revive video plays, hidden waits for its result – so if the app is swiped away or
// killed meanwhile, nothing would book the death. The death's summary is kept under its own key
// for exactly that time; the next start credits it like any death (applyRunResult skips a runId it
// already booked) and drops it.
const PENDING_DEATH_KEY = 'voidrunners.pendingDeath';

function persistPendingDeath(w) {
  let summary;
  try {
    summary = sim.getRunSummary(w);
  } catch (err) {
    reportError(err, 'getRunSummary');
    return;
  }
  try {
    // 2.0.1: with the build and the time of the death – the global leaderboard judges the run by them
    // (creditPendingDeath); 1.1.2 and 2.0.0 read only summary
    localStorage.setItem(PENDING_DEATH_KEY, JSON.stringify({ summary, version: CONFIG.version, at: Date.now() }));
  } catch {
    // storage blocked: nothing can be kept anyway
  }
}

function clearPendingDeath() {
  try {
    localStorage.removeItem(PENDING_DEATH_KEY);
  } catch {
    // storage blocked
  }
}

function creditPendingDeath() {
  let rec = null;
  try {
    rec = JSON.parse(localStorage.getItem(PENDING_DEATH_KEY) || 'null');
  } catch {
    rec = null;
  }
  if (rec === null) return;
  if (!canBookRuns()) return; // 2.0 audit: kept until a session can book it (lateMeta, the next start)
  clearPendingDeath();
  if (!profile || !isObj(rec) || !isObj(rec.summary) || !metaFn('progression', 'applyRunResult')) return;
  syncProfile();
  const reward = metaCall('progression', 'applyRunResult', profile, rec.summary, { now: now(), hints: false });
  saveNow();
  // 2.0 global leaderboard: held until initOnline made the board, with the record's build and time of
  // death (2.0.1 review: it carried this build and this start, so neither MIN_VERSION nor the 14 days
  // applied). A record of an older build ({ summary } only, 1.1.2 and 2.0.0) cannot say which build
  // played it: it counts on the device, not on the global board.
  if (reward && !reward.duplicate && typeof rec.version === 'string') queueOnline(rec.summary, rec.at, rec.version);
}

/**
 * The page is being hidden (pageGone = pagehide): a pending revive decision ends as a death right
 * away, so the run is never lost – during the offer and during the demo video alike (the video
 * closes without a reward). Only a native ad SDK makes hidden wait for the ad's result (see above).
 */
function commitOnLeave(pageGone) {
  if (reviveOffer && world && world.state === 'dead') {
    if (phase === 'reviveAd' && !pageGone && adHidesPage()) return; // native ad: wait for its result
    if (phase === 'reviveAd' && finishWatchedRevive()) return; // the video had finished: revived, not booked
    const adOpen = phase === 'reviveAd';
    reviveOffer = false;
    reviveToken++; // a late ad result is ignored
    if (phase === 'revive' || phase === 'reviveAd') {
      hideReviveUI();
      finishRun(); // credits + saves; the results wait for the player's return
      if (adOpen) closeOverlay(); // the demo video closes like its ✕ (its late result is ignored: no revive)
      return;
    }
    // phase 'end': credited below, the results follow after the death FX
  }
  commitRun();
}

// --- end of run ------------------------------------------------------------------------------

function fallbackSummary(w) {
  const s = {
    outcome: w.state === 'extracted' ? 'extracted' : 'dead',
    time: w.time || 0,
    kills: w.kills || 0,
    level: w.level || 1,
    credits: w.credits || 0,
    creditsKept: 0,
    retention: 0,
    heat: w.heat || 0,
    bestCombo: (w.combo && w.combo.best) || 0,
    damageDealt: w.damageDealt || 0,
    zoneIndex: w.zoneIndex || 0,
    characterId: (w.player && w.player.characterId) || 'vex',
    seed: w.seed,
    runId: w.runId,
    daily: !!w.daily,
    weapons: [],
    passives: {},
    evolutions: [],
    enemyKills: {},
    miniBossKills: 0,
    bossKilled: false,
  };
  // 2.2 C: a weekly run names its week and mutators, as getRunSummary does – and never a relic: its rules are the
  // mutators' (rules.id 'week:…'). 2.2 relics: any other run keeps its relic (last key, only when worn) – the results
  // mark it and queueOnline picks the way to the global board by these keys (onlinePath)
  if (isObj(w.weekly)) {
    s.weekly = typeof w.weekly.week === 'string' ? w.weekly.week : '';
    s.mutators = Array.isArray(w.weekly.mutators) ? w.weekly.mutators.slice() : [];
  } else if (w.rules && typeof w.rules.id === 'string' && w.rules.id) s.relic = w.rules.id;
  // 2.2 A: an abyss run keeps its markers as getRunSummary writes them – progression books it as one (2.3 C: the wage's
  // bound instead of the credit cap, heat stays, no zone record) and onlinePath keeps it off v1. Never booked from here
  // (commitRun: real = false), it only marks the results. 2.3 C / D: the wage and the pacts ride along for the results
  // card (tests/abyss-app-2.3.test.mjs compares these fields with getRunSummary's)
  const ab = w.abyss;
  if (isObj(ab)) {
    s.abyss = ab.depth;
    s.abyssBosses = ab.bosses;
    s.abyssCap = false; // 2.3 C: no cap any more – the marker stays (onlinePath, the five markers)
    s.abyssWage = Number.isInteger(ab.wage) ? ab.wage : 0;
    s.abyssPacts = Array.isArray(ab.pacts) ? ab.pacts.slice() : [];
    if (ab.dev === true) s.abyssDev = true;
  }
  return s;
}

/**
 * Result notes: the meta layer's (near misses, explanations: reward.notes) plus the first-death
 * explanation (once per profile; kind 'explain' makes the results screen show its explanation
 * block) unless the meta layer already explains it. Beaten records are no notes: the results
 * screen badges the tiles from reward.records itself.
 */
function buildNotes(summary, reward) {
  const notes = [];
  if (reward && Array.isArray(reward.notes)) {
    for (const n of reward.notes) if (isObj(n) && typeof n.text === 'string' && n.text) notes.push(n);
  }
  // a pass season ended while this run was played: its open rewards were paid automatically
  const ps = reward && isObj(reward.passSeason) ? reward.passSeason : null;
  if (ps && Number(ps.endedSeason) > 0 && !botEnabled) {
    const n = Array.isArray(ps.granted) ? ps.granted.length : 0;
    const theme = metaCall('battlepass', 'seasonTheme', ps.season);
    const name = isObj(theme) && typeof theme.name === 'string' && theme.name ? theme.name : '';
    let text;
    if (n > 0) text = n === 1 ? t('Saison {0} vorbei: {1} Pass-Belohnung erhalten', ps.endedSeason | 0, n) : t('Saison {0} vorbei: {1} Pass-Belohnungen erhalten', ps.endedSeason | 0, n);
    else text = name ? t('Pass-Saison {0} „{1}“ gestartet', ps.season | 0, name) : t('Pass-Saison {0} gestartet', ps.season | 0);
    notes.push({
      text,
      kind: 'good',
      icon: 'pass',
    });
  }
  const explained = notes.some((n) => n.kind === 'explain');
  // 2.2 C: not after a weekly run either (as progression.applyRunResult): the first death of a normal run explains it
  const weekRun = !!summary && summary.weekly !== undefined && summary.weekly !== null;
  if (!explained && summary && summary.outcome !== 'extracted' && !summary.daily && !weekRun && profile && profile.hints && !profile.hints.death && !botEnabled) {
    const share = Number.isFinite(summary.retention) && summary.retention > 0 ? summary.retention : (CONFIG.run && CONFIG.run.deathRetention) || 0.3;
    const pct = Math.round(clamp(share, 0, 1) * 100);
    notes.push({ text: t('Nur {0} % behalten – extrahiere für 100 %', pct), kind: 'explain', icon: 'portal' });
  }
  if (profile && profile.hints && !botEnabled && notes.some((n) => n.kind === 'explain')) profile.hints.death = true;
  // iPhone / iPad Safari tab: the save may vanish after 7 days without a visit (once per profile;
  // results notes wrap, toasts are one line)
  if (homescreenTipDue(notes, reward)) {
    notes.push({ text: HOMESCREEN_TIP, kind: 'info', icon: 'info' });
    profile.hints.homescreen = true; // commitRun's saveNow() right after this stores it
  }
  return notes;
}

/**
 * Daily attempt → the leaderboard service (local board now, the online adapter later). The entry is
 * the one recordDaily put on the profile's board (same at, score and name), so the local service
 * recognises it and never lists the run twice.
 */
function submitDaily(summary, reward, at) {
  if (!leaderboard || typeof leaderboard.submit !== 'function' || !isObj(reward) || !isObj(reward.daily)) return;
  const d = reward.daily;
  let board = typeof d.day === 'string' && d.day ? d.day : null;
  if (!board) {
    const m = typeof summary.seed === 'string' ? /^daily-(\d{4}-\d{2}-\d{2})$/.exec(summary.seed) : null;
    board = m ? m[1] : null;
  }
  if (!board) return;
  const score = Number(d.score) || 0;
  const t = Math.floor(at);
  const listed = Array.isArray(d.board) ? d.board.find((e) => isObj(e) && e.at === t && e.score === score) : null;
  const entry = listed || {
    score,
    time: Number(summary.time) || 0,
    kills: summary.kills | 0,
    level: summary.level | 0,
    extracted: summary.outcome === 'extracted',
    characterId: summary.characterId,
    zoneIndex: summary.zoneIndex | 0,
    at: t,
    name: (profile && profile.name) || null,
  };
  let p;
  try {
    p = leaderboard.submit(board, entry);
  } catch (err) {
    reportError(err, 'leaderboard.submit');
    return;
  }
  Promise.resolve(p).catch((err) => reportError(err, 'leaderboard.submit'));
}

/**
 * Credits and saves the ended run (world.state 'dead' | 'extracted') right away: called on the
 * frame the run ends (after the revive decision, if one was offered) and from hidden / pagehide, so
 * swiping the app away during the 1 s death or extraction FX loses nothing. Once per ended run (a
 * revive ends it anew; the credit itself is idempotent per runId). Returns { summary, reward,
 * notes } or null. Stage 3: applyRunResult also books missions, achievements, collection, pass, the
 * daily and the interstitial counter; main.js submits a daily attempt to the leaderboard service.
 */
function commitRun() {
  const w = world;
  if (!w || (w.state !== 'dead' && w.state !== 'extracted')) return null;
  const revives = w.revives | 0;
  if (ended !== null && ended.world === w && ended.revives === revives) return ended;
  let summary;
  let real = true;
  try {
    summary = sim.getRunSummary(w);
  } catch (err) {
    reportError(err, 'getRunSummary');
    summary = fallbackSummary(w);
    real = false; // never credit a summary the simulation could not produce
  }
  let reward = null;
  syncProfile(); // credit this run on top of whatever another window banked meanwhile
  const nowMs = now();
  if (real && profile && metaFn('progression', 'applyRunResult')) {
    // stage 3 inside: season, today's missions (a run across midnight counts for the new day),
    // daily board, collection, pass XP, achievements, ads.runsSinceInterstitial + 1, near-miss notes
    // and – hints: true – the first-death explanation (never for the bot)
    reward = metaCall('progression', 'applyRunResult', profile, summary, { now: nowMs, hints: !botEnabled }) || null;
  }
  if (reward && !reward.duplicate && summary.daily) submitDaily(summary, reward, nowMs);
  if (real && reward && !reward.duplicate) queueOnline(summary); // 2.0 global leaderboard (async, never blocks)
  // 2.2 (PLAN-2.2.md G): the review question waits for the menu after this run (maybeAutoPopup) – only
  // after an extraction with the zone boss beaten, never after a death or in the daily (play-core reviewDue)
  reviewPending =
    real && !botEnabled && !!playCoreMod && !!profile && !!profile.hints &&
    safe(() => playCoreMod.reviewDue({ summary, reward, runs: statRuns(), asked: profile.hints.review === true }), 'reviewDue') === true;
  prepareReviewNow();
  const notes = buildNotes(summary, reward);
  saveNow();
  // 2.0.1: the kept run continued while the meta layer is late ended before it came: its end waits
  // to be booked (lateMeta, the next start) – nothing of it is lost on closing
  const waits = real && keptRunId === w.runId && !canBookRuns() && keepRunEnd(w, summary);
  // ui.showResults() drops the run's toasts – the „Speichern nicht möglich" a failed save just
  // raised included – so the results screen says it itself (a 'warn' note under the title).
  if ((!store || !store.available) && !waits) notes.push({ text: t('Speichern nicht möglich – Fortschritt geht beim Schließen verloren'), kind: 'warn' });
  ended = { world: w, revives, summary, reward, notes, waits };
  clearRunSnapshot(); // booked: a kept snapshot of this run must never continue it
  qualityRunEnd(); // 2.0 Phase 8
  return ended;
}

/**
 * CREDITS VERDOPPELN on this results screen? Never after the profile's very first run: that screen
 * teaches the 30 % rule (§14.1 – the first start stays free of ads and offers).
 */
function doubleOffered(r) {
  const rw = r && r.reward;
  if (!rw || rw.duplicate || !isObj(rw.adDouble) || rw.adDouble.available !== true) return false;
  if (statRuns() <= 1) return false; // the run just credited was the first one
  return !!metaFn('progression', 'applyAdDouble') && rewardedAvailable('double');
}

function finishRun() {
  const r = commitRun() || { summary: fallbackSummary(world), reward: null, notes: [] };
  reviveOffer = false;
  phase = 'results';
  scene = 'results';
  followOrientation(); // 2.0: one chosen during the run applies from now on
  phaseT = 0;
  slowT = 0;
  loop.timeScale = 1;
  input.reset();
  hideMoveHint();
  hidePortalHint(false);
  hideReviveUI();
  ui.hud.hide();
  // 2.0.1: the victory fanfare / game-over stinger (3 s, its hit at +1.7 s) fades out before the
  // reward rows sound (0.7 s after the screen opens): mission, tier-up and achievement are heard
  audioCall('fadeAccents');
  const o = { onRestart: restartFromResults, notes: r.notes };
  if (r.notes.some((n) => n.kind === 'explain')) o.explainDeath = true;
  if (r.reward) o.reward = r.reward;
  // 2.1: the row MEISTERSCHAFT – what the run added to its runner's and weapons' mastery (none: no row)
  const mastery = r.reward && !r.reward.duplicate ? metaCall('views', 'masteryRunModel', r.reward.mastery) : null;
  if (mastery) o.mastery = mastery;
  // mastery part 2: a master skin this run earned – said once, it waits in the menu's skin bar
  const earned = r.reward && !r.reward.duplicate && isObj(r.reward.mastery) && Array.isArray(r.reward.mastery.skins) ? r.reward.mastery.skins : [];
  for (const id of earned) {
    const def = isObj(CONFIG.cosmetics) && isObj(CONFIG.cosmetics.skins) ? CONFIG.cosmetics.skins[id] : null;
    if (isObj(def) && typeof def.name === 'string') ui.toast(t('Meister-Skin „{0}“ freigeschaltet', def.name), 'good', { icon: 'medal' });
  }
  // mastery part 2: the marks at the weapon list's symbols (the levels after this run)
  const marks = profile ? metaCall('views', 'weaponMarksModel', profile) : null;
  if (marks) o.weaponMarks = marks;
  // 2.2 relics: the relic the run wore, as a mark in the kicker line (views.relicMarkModel: null without one, never for a daily)
  const relicMark = metaCall('views', 'relicMarkModel', r.summary);
  if (relicMark) o.relic = relicMark;
  // 2.2 C: the week's card – the run's points, the week's best, the tiers reached and paid (views.weeklyResultModel:
  // null outside a weekly run; a run booked before has no reward.weekly, so no card twice)
  const weekCard = r.reward ? metaCall('views', 'weeklyResultModel', r.reward.weekly) : null;
  if (weekCard) o.weekly = weekCard;
  // 2.2 A: an abyss run's card (views.abyssResultModel: null without a valid depth, or for a run booked before) – and
  // abyssRun for any marked run: no heat line there, card or not (A2-SCHNITTSTELLE.md §2)
  const abyssCard = r.reward ? metaCall('views', 'abyssResultModel', r.reward.abyss) : null;
  if (abyssCard) o.abyss = abyssCard;
  if (metaCall('abyss', 'hasAbyssMarker', r.summary) === true) o.abyssRun = true;
  if (menuAvailable()) o.onMenu = menuFromResults;
  // stage 3: CREDITS VERDOPPELN (rewarded, once per runId; with Werbefrei without a video)
  o.noAds = isNoAds();
  o.doubleAvailable = doubleOffered(r);
  if (o.doubleAvailable) o.onDouble = onDouble;
  ui.showResults(r.summary, o);
  if (statRuns() > 1) startAds();
}

/**
 * CREDITS VERDOPPELN → rewarded ad → applyAdDouble (credits the run's kept credits once more, once
 * per runId; it updates reward.balance / reward.adDouble and counts stats.adsWatched itself) →
 * updateResults (the balance counts up) + save. Returns a promise of the double's result.
 */
function onDouble() {
  const r = ended;
  if (scene !== 'results' || phase !== 'results' || !r || !r.reward || adBusy || overlayDepth > 0) return Promise.resolve({ ok: false });
  adBusy = true;
  const video = !isNoAds(); // Werbefrei: the reward comes without a video (not counted as watched)
  return runAd('double', false).then((ok) => {
    adBusy = false;
    let res = { ok: false };
    if (r !== ended || scene !== 'results') return res; // left the results meanwhile
    if (ok) {
      syncProfile();
      res = metaCall('progression', 'applyAdDouble', profile, r.reward, { ad: video }) || res;
      if (isObj(res) && res.ok) {
        const extra = Array.isArray(res.achievements) ? res.achievements : [];
        const before = Array.isArray(r.reward.achievements) ? r.reward.achievements : [];
        const fresh = { ...r.reward, achievements: before.concat(extra) }; // a fresh object for the UI
        // the near-miss notes against the new balance ("Noch 50 Credits bis …" → "Jetzt bezahlbar: …");
        // the results screen swaps the header notes that changed
        const near = metaCall('nearmiss', 'nearMissNotes', profile, r.summary, fresh);
        if (Array.isArray(near)) {
          const kept = Array.isArray(r.reward.notes) ? r.reward.notes.filter((n) => isObj(n) && n.kind === 'explain') : [];
          fresh.notes = kept.concat(near.filter(isObj));
        }
        r.reward = fresh;
        saveNow();
      } else {
        r.reward = { ...r.reward, adDouble: { ...(isObj(r.reward.adDouble) ? r.reward.adDouble : {}), available: false } };
      }
    }
    ui.updateResults(r.reward); // cancelled: the unchanged reward re-arms the button
    return res;
  });
}

/**
 * Interstitial (§14.1) when leaving the results of a death. The counter:
 * profile.ads.runsSinceInterstitial = runs credited since the last interstitial INCLUDING the run
 * just ended – applyRunResult adds 1 for every credited run (death, extraction, daily alike: an
 * extraction or a daily never shows one but still counts as a run between two), only showing an
 * interstitial resets it to 0 (noteInterstitial). The ad service decides (isInterstitialDue):
 * outcome 'dead', not daily, no Werbefrei, runs finished BEFORE this one ≥ ads.interstitialMinRuns
 * (so never during the first 3 runs) and runsSinceInterstitial ≥ ads.interstitialEvery (at most one
 * every 3 runs). main.js adds: only right after a credited run, never for the bot.
 */
function interstitialDue() {
  if (!ads || botEnabled || isNoAds() || !profile || !ended || !ended.summary || typeof ads.showInterstitial !== 'function') return false;
  const s = ended.summary;
  if (s.outcome !== 'dead' || s.daily || !ended.reward || ended.reward.duplicate) return false;
  if (typeof ads.interstitialDue !== 'function') return false;
  const info = {
    outcome: s.outcome,
    runs: Math.max(0, statRuns() - 1), // finished before this run (applyRunResult booked it already)
    runsSinceInterstitial: profile.ads.runsSinceInterstitial | 0,
    daily: !!s.daily,
  };
  return safe(() => ads.interstitialDue(info), 'interstitialDue') === true;
}

/** NOCHMAL / MENÜ: after a death maybe an interstitial first (never over the results screen). */
function leaveResults(next) {
  ui.hideResults();
  if (!interstitialDue()) {
    next();
    return;
  }
  phase = 'interstitial';
  phaseT = 0;
  // reset before it shows: closing the app meanwhile never repeats it
  if (metaFn('progression', 'noteInterstitial')) metaCall('progression', 'noteInterstitial', profile);
  else profile.ads.runsSinceInterstitial = 0;
  saveSoon();
  logAd('interstitial', 'results', true);
  runOverlay(() => ads.showInterstitial()).then(() => {
    if (scene === 'results' && phase === 'interstitial') next();
  });
}

function restartFromResults() {
  if (scene !== 'results' || phase !== 'results') return;
  leaveResults(restartRun);
}

function menuFromResults() {
  if (scene !== 'results' || phase !== 'results') return;
  leaveResults(openMenu);
  askPersistence(); // the menu came in this MENÜ tap (no interstitial): a calm moment, with the tap's activation
}

// --- pause -----------------------------------------------------------------------------------

function pauseOptions() {
  const o = { onResume: resume, onRestart: restartFromPause, onSetting, onDebug: toggleDebug };
  // 2.1.2: a daily attempt is counted – no NEUSTART that would throw one away with a single tap
  if (world && world.daily && dailyTriesNow()) delete o.onRestart;
  if (typeof sim.abandonRun === 'function') o.onQuit = quitFromPause;
  if (restoredNote && world && world.runId === restoredNote) o.note = t('Run wiederhergestellt');
  if (world && world.daily) {
    // stage 4: „Bestwert heute 23.456" (null before the first finished attempt of the day) + the live score
    o.dailyBest = dailyBestNow();
    if (typeof lastDailyScore === 'number') o.dailyScore = lastDailyScore;
  } else if (world && isObj(world.weekly)) {
    // 2.2 C: „Bestwert der Woche 23.456" + the live score (the week counts the daily's points); NEUSTART stays –
    // a weekly run has no counted attempts
    o.weeklyBest = weeklyBestNow();
    if (typeof lastDailyScore === 'number') o.dailyScore = lastDailyScore;
  } else if (world && isObj(world.abyss)) {
    // 2.2 A: the pause names the depth (A2-SCHNITTSTELLE.md §3); NEUSTART stays – an abyss run has no counted attempts
    const best = profile && isObj(profile.abyss) ? profile.abyss.best | 0 : 0;
    // 2.3 C/D: the wage so far („Lohn 175 · 1 Pakt +20 %") and the pacts taken
    const pacts = Array.isArray(world.abyss.pacts) ? world.abyss.pacts : [];
    o.abyss = {
      depth: world.abyss.depth | 0,
      warden: world.abyss.gate > 0,
      best,
      wageText: metaCall('views', 'abyssWageText', world.abyss.wage, pacts.length) || '',
      pacts: metaCall('abyss', 'pactMarks', pacts) || [],
    };
  }
  return o;
}

function openPause() {
  if (scene !== 'run' || !world || paused || phase !== 'play' || world.state !== 'playing' || overlayDepth > 0) return false;
  pendingAbility = 0; // a press from before the pause never fires after it
  paused = true;
  loop.paused = true;
  input.reset();
  ui.showPause(profile ? profile.settings : { ...DEFAULT_SETTINGS }, pauseOptions());
  return true;
}

/**
 * Phone held the other way than the settings say (portrait: sideways, ROTATE_MQ; 2.0 landscape:
 * upright, PORTRAIT_MQ): the run stays paused under the CSS hint. The bot plays on regardless.
 */
function rotateBlocked() {
  if (botEnabled || (NATIVE_APP && overlayDepth > 0)) return false; // a native window turned the screen (syncNativeOverlay)
  const mq = landscapeShown() ? PORTRAIT_MQ : ROTATE_MQ;
  return mq !== null && mq.matches;
}

/** 2.0: "Ausrichtung: Querformat" is set. */
function landscapeOn() {
  return settingsNow().orientation === 'landscape';
}

/**
 * 2.0: the orientation on screen. A run keeps the one its frame was made for (world.frame: spawn,
 * attack and leash frames are fixed for the run, §28) – a change made meanwhile (the rotate hint's
 * „Hochformat verwenden“, another window's settings) is saved and applies once the run is over (its
 * results). Elsewhere (menu, results) the setting.
 */
function landscapeShown() {
  if (scene === 'run' && world && world.frame) return world.frame.landscape === true;
  return landscapeOn();
}

let orientationShown = null;
/**
 * 2.0: applies "Ausrichtung": the landscape layout (html.vr-landscape: full-width app, the
 * landscape arrangement of HUD and screens), the lock (app: VrSystemPlugin; web: fullscreen or an
 * installed app only) and a fresh layout. The setting lives in the menu only: a run keeps its frame
 * (landscapeShown), and the rotate hint's button says that its choice waits until the run is over.
 */
function applyOrientation() {
  const land = landscapeShown();
  document.documentElement.classList.toggle('vr-landscape', land);
  if (typeof renderer.setLandscape === 'function') renderer.setLandscape(land); // the off-screen arrows under the compact HUD
  nativeCall('setOrientation', { landscape: land });
  if (pwa && typeof pwa.setOrientation === 'function') pwa.setOrientation(land);
  const waits = land && !landscapeOn(); // „Hochformat verwenden“ was chosen during a landscape run
  if (rotateBack && rotateBack.disabled !== waits) {
    rotateBack.disabled = waits;
    // 2.0.1: it applies from the run's results on (finishRun → followOrientation), not the next run
    rotateBack.textContent = waits ? t('Hochformat nach diesem Run') : t('Hochformat verwenden');
  }
  if (orientationShown !== land) {
    const first = orientationShown === null;
    orientationShown = land;
    if (!first) setTimer(() => layout(true), 0); // the app's box changes with the class
  }
}

/** A run began or ended: an orientation chosen during the last one applies now. */
function followOrientation() {
  if (orientationShown !== null && orientationShown !== landscapeShown()) applyOrientation();
}

/**
 * Back in play after the level-up cards / the portal decision / a revive: applies an auto-pause
 * that was requested while they were open (incl. the 150 ms pick confirm), and pauses if the phone
 * is still held sideways.
 */
function flushAutoPause() {
  if (!pauseWanted && !rotateBlocked()) return;
  pauseWanted = false;
  openPause();
}

/** Version label tapped 5× in the pause / settings screen (ARCHITECTURE.md §9; release: performance only). */
function toggleDebug() {
  debugEnabled = !debugEnabled;
  debug.setEnabled(debugEnabled);
}

function closePause() {
  paused = false;
  loop.paused = overlayDepth > 0;
  ui.hidePause();
  input.reset();
}

function resume() {
  if (!paused) return;
  restoredNote = null; // said once
  if (rotateBlocked()) {
    // Still sideways (Escape / P / Back): keep the run paused under the rotate hint. The pause
    // screen closed itself before calling back, so show it again.
    ui.showPause(profile.settings, pauseOptions());
    return;
  }
  closePause();
  requestSlowMo(UNPAUSE_SLOWMO, UNPAUSE_RAMP); // the pause screen still fades out: ease time back in
}

/** NEUSTART: throws the run away (no result, no heat change) and starts a new one (daily: a new attempt). */
function restartFromPause() {
  if (!paused) return;
  if (runWeekly !== null) {
    // 2.2 C (F3): a weekly NEUSTART may ask the server's clock first. The run stays frozen meanwhile (the pause
    // screen closed itself before calling back) – never played on unseen, never left for the menu unbooked – and a
    // start that is turned down (offline, a wrong clock, a week that ended) brings the pause back over it
    const w = world;
    const still = () => scene === 'run' && paused && world === w;
    const back = () => {
      if (!still() || !profile) return;
      if (!(typeof ui.raw.isOpen === 'function' && safe(() => ui.raw.isOpen('pause'), 'ui.isOpen') === true)) ui.showPause(profile.settings, pauseOptions());
    };
    startWeeklyRun(back, { week: runWeekly.week, dev: runWeekly.dev, still, before: closePause });
    return;
  }
  closePause();
  restartRun();
}

/** RUN AUFGEBEN: counts as a death – the normal death flow (slow motion → results, no revive offer). */
function quitFromPause() {
  if (!paused || !world) return;
  closePause();
  try {
    sim.abandonRun(world);
  } catch (err) {
    reportError(err, 'abandonRun');
  }
}

function onSetting(key, value) {
  if (key === 'debug') {
    debugEnabled = !!value;
    debug.setEnabled(debugEnabled);
    return;
  }
  if (key === 'fullscreen') {
    toggleFullscreen(value === true); // stage 4: browser tab only, never saved (needs this tap's gesture)
    return;
  }
  // (landscapeDefault is the profile's mark of the 2.1 default change, never a switch)
  if (!Object.prototype.hasOwnProperty.call(DEFAULT_SETTINGS, key) || key === 'landscapeDefault') return;
  if (key === 'lang') {
    // 2.0 "Sprache": saved at once, then the page loads again in the new language (core/i18n.js reads
    // the choice before any text is built). Only from the menu's settings – never during a run.
    const v = sanitizeSetting('lang', value);
    if (v === 'auto' || v === LANG || !profile) return;
    syncProfile();
    profile.settings.lang = v;
    saveNow();
    setTimer(() => {
      try {
        window.location.reload();
      } catch {
        // no reload here: the next start opens in the new language
      }
    }, 120);
    return;
  }
  syncProfile();
  profile.settings[key] = sanitizeSetting(key, value);
  applySettings();
  saveSoon();
}

/** Applies the profile's settings live: steering, FPS counter, music, sound effects, vibration. */
function applySettings() {
  const s = settingsNow();
  input.setMode(s.control);
  // 2.0: „Joystick rechts" – the fixed stick bottom right, the ability buttons bottom left
  const right = s.stickRight === true;
  if (typeof input.setSide === 'function') input.setSide(right ? 'right' : 'left');
  uiRoot.classList.toggle('vr-stick-right', right);
  applyOrientation(); // 2.0: "Ausrichtung"
  // 2.0 Phase 8: „Grafik" – Auto keeps the device's level, a fixed choice sets it
  const qs = QUALITY_SETTINGS.includes(s.quality) ? s.quality : 'auto';
  const before = quality.level;
  const wasAuto = quality.auto;
  const wasMax = qualityMax;
  qualityMax = qs === 'max'; // 2.0.1: full resolution, chosen by hand
  quality.setAuto(qs === 'auto');
  if (qs !== 'auto' && !qualityMax) quality.setLevel(levelOf(qs));
  else if (qs === 'auto' && !wasAuto) quality.setLevel(loadQuality().level); // back to Auto: the level this device found
  if (quality.level !== before || qualityMax !== wasMax || !qualityApplied) {
    qualityApplied = true;
    applyQuality();
  }
  debug.setShowFps(s.showFps);
  applyAudioSettings(s);
}

// --- Back gesture / Back button ----------------------------------------------------------------
// Android's edge-swipe Back, the nav-bar Back button and an installed PWA's Back would leave the
// page mid-run. One same-document history entry absorbs the first Back and acts in the app:
// live run → pause; pause → WEITER; level-up cards / portal decision / death or extraction FX →
// absorbed; revive offer → NEIN DANKE; results → menu; menu with shop, settings or a stage-3 sheet
// open → closes it; bare menu → leaves. While an ad or purchase overlay is open Back closes it like
// its ✕ / ABBRECHEN (no reward, nothing bought) and the flow behind it goes on exactly once.
// A Back that finds no guard leaves as usual (no trap, history never grows: a re-armed guard
// replaces the forward entry). Chrome skips history entries pushed without user activation, so
// the guard is only (re)armed while the page has transient activation (after a tap / key press).
// During a run it is re-armed in every phase (frame() checks each frame, also while paused or
// covered): a Back that opened the pause or was absorbed never leaves the next Back unguarded.
// Later with Capacitor: the default back handling walks the WebView history and reaches the same
// popstate path; an App 'backButton' listener would turn that off and must call history.back().

function guardWanted() {
  if (overlayDepth > 0) return true;
  if (scene === 'menu') return shopOpen || settingsOpen || popup !== null;
  if (scene === 'results') return menuAvailable() || phase === 'interstitial';
  return scene === 'run' && !!world; // every run phase: play → pause, pause → WEITER, cards / portal / end FX → absorbed
}

function armBackGuard() {
  if (!guardWanted()) return;
  const ua = navigator.userActivation;
  if (!ua || !ua.isActive) return;
  try {
    history.pushState({ vrGuard: 1 }, '');
    backGuard = true;
  } catch {
    // history unavailable (sandboxed frame): Back keeps its default behaviour
  }
}

/**
 * A Back now reaches onPopState: a guard entry lies on the history, or armBackGuard() can push one
 * (transient activation). Without the userActivation API no guard is ever pushed: nothing to wait for.
 */
function backCatchable() {
  if (backGuard) return true;
  const ua = navigator.userActivation;
  return !ua || ua.isActive;
}

function onPopState(e) {
  if (e.state && e.state.vrGuard) {
    backGuard = true; // Forward onto the guard entry again (desktop)
    return;
  }
  if (!backGuard) return;
  backGuard = false; // this Back consumed the guard
  if (overlayDepth > 0) {
    closeOverlay(); // ad / purchase overlay: Back = its ✕ / ABBRECHEN (no reward, nothing bought)
    return;
  }
  if (scene === 'menu') {
    if (settingsOpen) closeSettings();
    else if (shopOpen) closeShop();
    else if (popup === 'update') {
      // 2.2: Back on the update prompt is its SPÄTER (dismissed for a day); a forced one stays (absorbed)
      if (!(updateShown && updateShown.forced)) ui.call('back');
    } else if (popup) closePopup();
    else history.back(); // bare menu: let this Back through
    return;
  }
  if (scene === 'results') {
    if (phase === 'interstitial') return; // absorbed
    if (menuAvailable()) menuFromResults();
    else history.back();
    return;
  }
  if (phase === 'revive') {
    declineRevive(); // Back on the revive offer = NEIN DANKE
    return;
  }
  if (openPause()) return; // live run: pause instead of leaving
  if (paused) resume(); // pause screen: Back = WEITER
  // level-up cards / portal decision / death or extraction FX / revive ad: this Back is absorbed
}

// Reloaded while on a guard entry: the entry below it belongs to the discarded document (Back
// would reload), so turn this entry into a plain one; a fresh guard is pushed on the next tap.
try {
  if (history.state && history.state.vrGuard) history.replaceState(null, '');
} catch {
  // history unavailable
}

// --- per-frame state flow ----------------------------------------------------------------------

function updateFlow(dt) {
  const s = world.state;
  if (s === 'playing') {
    if (phase !== 'play') {
      // back in play from outside the normal flow (bot portal decision, a debug revive …)
      if (phase === 'levelup' || phase === 'levelupWait') ui.hideLevelUp();
      if (phase === 'portal' || phase === 'portalWait') ui.hidePortal();
      if (phase === 'pact' || phase === 'pactWait') ui.call('hidePact');
      if (phase === 'revive' || phase === 'reviveAd') {
        hideReviveUI();
        reviveOffer = false;
        reviveToken++;
      }
      if (phase === 'results' || phase === 'end' || phase === 'revive' || phase === 'reviveAd') {
        ui.hideResults();
        ui.hud.show();
        scene = 'run';
        followOrientation(); // back to the run's own frame
      }
      phase = 'play';
      phaseT = 0;
      input.reset();
      flushAutoPause();
    }
    if (hintActive) {
      if (botEnabled) {
        hideMoveHint(); // the bot steers: no hint, and its movement never counts as "learned"
      } else if (hintMoveT >= HINT_MOVE_TIME) {
        hideMoveHint();
        learnHint('move');
      }
    }
    return;
  }

  if (s === 'levelup') {
    if (phase === 'play') {
      phase = 'levelupWait';
      phaseT = 0;
      input.reset();
      return;
    }
    phaseT += dt;
    if (phase === 'levelupWait' && phaseT >= LEVELUP_DELAY) showLevelUp();
    else if (phase === 'levelup' && botEnabled && phaseT >= BOT_PICK_DELAY) botPick();
    return;
  }

  if (s === 'portal') {
    if (phase === 'play') {
      phase = 'portalWait';
      phaseT = 0;
      input.reset();
      return;
    }
    phaseT += dt;
    if (phase === 'portalWait' && phaseT >= PORTAL_DELAY) showPortalScreen();
    else if (phase === 'portal' && botEnabled && phaseT >= BOT_PORTAL_DELAY) botPortal();
    return;
  }

  // 2.3 D: the abyss offers its pacts after a warden – the run waits like for a level-up
  if (s === 'pact') {
    if (phase !== 'pact' && phase !== 'pactWait') {
      if (phase === 'levelup' || phase === 'levelupWait') ui.hideLevelUp();
      if (phase === 'portal' || phase === 'portalWait') ui.hidePortal();
      phase = 'pactWait';
      phaseT = 0;
      input.reset();
      return;
    }
    phaseT += dt;
    if (phase === 'pactWait' && phaseT >= PACT_DELAY) showPactScreen();
    else if (phase === 'pact' && botEnabled && phaseT >= BOT_PACT_DELAY) botPactPick();
    return;
  }

  if (s === 'dead' || s === 'extracted') {
    if (phase !== 'end' && phase !== 'revive' && phase !== 'reviveAd' && phase !== 'results' && phase !== 'interstitial') {
      if (phase === 'levelup' || phase === 'levelupWait') ui.hideLevelUp();
      if (phase === 'portal' || phase === 'portalWait') ui.hidePortal();
      if (phase === 'pact' || phase === 'pactWait') ui.call('hidePact');
      if (paused) closePause();
      phase = 'end';
      phaseT = 0;
      input.reset();
      hideMoveHint();
      hidePortalHint(false);
      // A death that may still be revived waits for the decision before it is credited;
      // everything else is credited + saved now (the FX below only plays, the app may close).
      reviveOffer = s === 'dead' && canOfferRevive(world);
      if (!reviveOffer) commitRun();
      if (s === 'dead') requestSlowMo(DEATH_SLOWMO, DEATH_DELAY);
      else {
        slowT = 0; // the extraction plays at full speed
        loop.timeScale = 1;
      }
      return;
    }
    if (phase === 'revive' && reviveHeld) return; // the offer's countdown waits for the focus (syncReviveHold)
    phaseT += dt;
    if (phase === 'end' && phaseT >= (s === 'dead' ? DEATH_DELAY : EXTRACT_DELAY)) {
      if (reviveOffer && s === 'dead') showReviveOffer();
      else finishRun();
    } else if (phase === 'revive' && phaseT >= reviveSeconds() + REVIVE_GRACE) {
      declineRevive(); // the UI's countdown should have declined already
    } else if (phase === 'results' && botEnabled && phaseT >= BOT_RESTART_DELAY) restartFromResults();
  }
}

// ---------------------------------------------------------------------------------------------
// loop callbacks

/**
 * 2.0 Phase 5: an ability button (HUD) – handed to the next simulation step (input.ab), only while
 * the run is in play. The steering thumb that hopped to the button keeps its heading for a moment.
 */
function requestAbility(id) {
  if (scene !== 'run' || !world || world.state !== 'playing' || phase !== 'play' || paused || softHold || overlayDepth > 0) return;
  const n = id | 0;
  if (n < 1 || n > 3) return;
  pendingAbility = n;
  noteInput();
  input.holdDir(380);
}

/**
 * 2.0 Phase 5 setting „Spezial automatisch" (one hand on the phone): NEON NOVA fires when a crowd
 * closes in, VOID STORM when a big crowd or a boss is within its reach. PHANTOM DASH stays manual
 * (only the player knows where to go). Checked about four times a second. Only an unlocked, ready
 * ability is asked for: a locked slot is { level 0, cd 0 } (abilities.js), so its cooldown alone reads
 * ready forever – a locked STORM was requested (and refused) near every boss and big crowd, and the
 * NOVA check after it never ran.
 */
let autoAbAcc = 0;
function autoAbility(w, dt) {
  if (pendingAbility || !profile || !profile.settings || profile.settings.autoAbility !== true || !w.abilities) return;
  autoAbAcc += dt;
  if (autoAbAcc < 0.25) return;
  autoAbAcc = 0;
  const A = CONFIG.abilities;
  const p = w.player;
  const near = (R) => {
    let n = 0;
    let boss = false;
    const R2 = R * R;
    const pool = w.enemies;
    for (let i = 0; i < pool.count; i++) {
      const e = pool.items[i];
      if (!e.alive) continue;
      const dx = e.x - p.x;
      const dy = e.y - p.y;
      if (dx * dx + dy * dy < R2) {
        n++;
        if (e.boss > 0) boss = true;
      }
    }
    return { n, boss };
  };
  if (sim.abilityReady(w, 'storm')) {
    const c = near(A.storm.radius * 0.85);
    if (c.n >= 16 || c.boss) {
      pendingAbility = 3;
      return;
    }
  }
  if (sim.abilityReady(w, 'nova')) {
    const c = near(A.nova.radius * 0.75);
    if (c.n >= 7) pendingAbility = 1;
  }
}

function step(dt) {
  const w = world;
  if (scene !== 'run' || !w || w.state !== 'playing' || softHold) return;
  const inp = botEnabled ? botModule.botInput(w, botOut) || botOut : input;
  if (inp === input) autoAbility(w, dt);
  if (inp === input) {
    input.ab = pendingAbility; // consumed by this step (CONFIG.abilities.order: 1 nova, 2 dash, 3 storm)
    pendingAbility = 0;
  }
  sim.stepWorld(w, dt, inp);
  if (inp === input) input.ab = 0;
  if (hintActive && inp === input && input.mx * input.mx + input.my * input.my > 0.04) hintMoveT += dt;
}

function bossTitleOf(name, kind) {
  const bb = world && world.bossBar;
  if (bb && bb.name === name && typeof bb.title === 'string' && bb.title) return bb.title;
  const bosses = CONFIG.bosses || {};
  for (const key in bosses) {
    const b = bosses[key];
    if (b && typeof b === 'object' && b.name === name && b.title) return b.title;
  }
  return kind === 2 ? t('Zonen-Boss') : t('Mini-Boss');
}

function onBossSpawned(e) {
  const kind = e.a === 2 ? 2 : 1;
  const bb = world && world.bossBar;
  const name = typeof e.ref === 'string' && e.ref ? e.ref : (bb && bb.name) || t('BOSS');
  // stage 4: the zone boss brings its song from the start (2.0: its zone's own, e.g. TEMPEST's);
  // a mini-boss's song follows in syncAudio (2.0 Phase 7, from its start; without the file the zone song)
  if (kind === 2) setMusic(zoneBossSong(world), true);
  // 2.2 A: a depth boss of the abyss (its gate opened just before: abyssGate) – the banner warns of the warden in its
  // kicker and names the depth (lead: under the zone kicker its line read "ACHTUNG" twice), no second toast over it
  const warden = kind === 2 && !!world && isObj(world.abyss) && world.abyss.gate > 0;
  if (warden) ui.showBossBanner(name, kind, t('Tiefe {0}', world.abyss.depth), t('ACHTUNG – WÄCHTER DER TIEFE'));
  else ui.showBossBanner(name, kind, bossTitleOf(name, kind));
  learnHint('boss');
}

/** 2.2 A: the abyss went a depth down – a toast; a new block's next songs download (music on). */
function onAbyssDepth(depth) {
  if (!(depth >= 2)) return;
  // 2.3 B: a depth where a load starts names it („Tiefe 11 · Ion-Sturm und Elite-Rudel", CONFIG.abyss.loadToasts)
  const loads = isObj(CONFIG.abyss) && isObj(CONFIG.abyss.loadToasts) ? CONFIG.abyss.loadToasts : null;
  const load = loads !== null && Object.prototype.hasOwnProperty.call(loads, depth) && typeof loads[depth] === 'string' ? loads[depth] : '';
  ui.toast(load ? t('Tiefe {0} · {1}', depth, load) : t('Tiefe {0} – die Gegner werden stärker', depth), 'warn', { icon: 'down' });
  const block = isObj(CONFIG.abyss) && Number(CONFIG.abyss.block) > 0 ? Number(CONFIG.abyss.block) : 5;
  if (world && isObj(world.abyss) && (depth - 1) % block === 0) prefetchAbyssBlock(world);
  // 2.3 A: the darkness closes in by a step (CONFIG.abyss.look.dark, the renderer's rule): the dark breathes in, just
  // after the fall's rumble
  const look = isObj(CONFIG.abyss) && isObj(CONFIG.abyss.look) ? CONFIG.abyss.look : null;
  if (look !== null) {
    const light = abyssLight(depth, look);
    const before = abyssLight(depth - 1, look);
    if (light > 0 && (before === 0 || light < before)) audioCall('cue', 'abyssSuck', null, ABYSS_SUCK_DELAY);
  }
}

/**
 * Evolution highlight (§15.4): the UI's fusion banner „EVOLUTION!" with both names (base weapon →
 * evolution, from CONFIG); a plain toast when the UI has no banner. The FX layer adds the gold
 * flash and the slow motion, audio / haptics their own 'evolve'.
 */
function announceEvolution(weaponId) {
  const w = CONFIG.weapons && CONFIG.weapons[weaponId];
  const evo = w && w.evolution;
  if (!evo || !evo.name) return;
  if (ui.has('showEvolution')) {
    ui.call('showEvolution', {
      id: evo.id,
      from: w.name || weaponId,
      to: evo.name,
      color: evo.color || w.color || null,
      weapon: weaponId, // extras: the base weapon and both icon keys
      fromIcon: w.icon || weaponId,
      toIcon: evo.icon || evo.id,
    });
  } else {
    ui.toast(t('Evolution: {0}', evo.name), 'epic');
  }
}

function onPortalOpened(e) {
  if (botEnabled || !profile || profile.hints.portal || portalHintActive) return;
  const p = world && world.player;
  let dir = 'up';
  let pos = 'bottom';
  if (p) {
    const dx = e.x - p.x;
    const dy = e.y - p.y;
    if (Math.abs(dx) > Math.abs(dy)) dir = dx < 0 ? 'left' : 'right';
    else dir = dy < 0 ? 'up' : 'down';
    if (dy > 0) pos = 'top'; // never cover the portal with its own hint
  }
  portalHintActive = true;
  portalHintShows++;
  ui.showHint('portal', PORTAL_HINT_TEXT, { kind: 'arrow', dir, icon: 'portal', pos, duration: PORTAL_HINT_MS });
}

/** UI announcements for rare events (the FX layer handles the visual highlight itself). */
function announce(events) {
  const items = events.items;
  for (let i = 0; i < events.count; i++) {
    const e = items[i];
    // Each announcement is guarded on its own: a throwing UI call costs one toast or banner,
    // never the other announcements of the frame (try/catch allocates nothing).
    try {
      switch (e.type) {
        case 'evolve':
          announceEvolution(e.ref);
          break;
        case 'spawnBoss':
          onBossSpawned(e);
          break;
        case 'portalOpen':
          onPortalOpened(e);
          break;
        case 'portalEnter':
          hidePortalHint(true);
          break;
        case 'portalClose':
          hidePortalHint(e.a === 1 || e.a === 2);
          break;
        // 2.2 A: DER ABGRUND – a new depth, the depth boss (its banner: onBossSpawned). 2.3 C: no credit cap any more
        case 'abyssDepth':
          onAbyssDepth(e.a | 0);
          break;
        default:
          break;
      }
    } catch (err) {
      reportError(err, 'announce');
    }
  }
}

function frameMenu(dt) {
  syncPopupState();
  const covered = shopOpen || settingsOpen || popup !== null || overlayDepth > 0;
  coveredT = covered ? coveredT + dt : 0;
  menuAnchorAcc += dt;
  if (menuAnchorAcc >= MENU_ANCHOR_EVERY) {
    menuAnchorAcc = 0;
    updateMenuAnchor();
  }
  menuAcc += dt;
  if (coveredT < COVER_FREEZE && (menuAcc >= MENU_FRAME || menuDirty)) {
    renderer.drawMenu(menuView, menuAcc);
    menuAcc = 0;
    menuDirty = false;
  }
  if (overlayDepth === 0) {
    if (popupCheckT >= 0) {
      // An auto sheet needs a Back that can close it (Android: the system Back). Before the first
      // tap / key of this document (cold start, back from the background, midnight in an idle
      // menu) no guard entry can be pushed, so the countdown holds; after that input the sheet
      // comes AUTO_POPUP_DELAY later (never under the tap itself) and armBackGuard() below pushes
      // the guard in that same frame.
      if (!backCatchable()) popupCheckT = AUTO_POPUP_DELAY;
      else {
        popupCheckT -= dt;
        if (popupCheckT < 0 && maybeAutoPopup()) autoSheetShown = true;
      }
    }
    menuLiveAcc += dt;
    if (menuLiveAcc >= MENU_LIVE_EVERY) {
      menuLiveAcc = 0;
      liveMenuTick();
    }
  }
  // the debug panel stays usable in the menu (C, D, N, P); it steps back behind shop / settings / sheets
  debug.update(null, dt, covered);
  if (!backGuard) armBackGuard();
  syncAudio(dt); // 'menu' song, ducked under a purchase dialog
  updateIdle(); // ~10 fps after 8 s without input
}

/** 2.0 Phase 8: caps the run hit – pools that were full, boss slots / bullets refused, FX thinned or dropped. */
function capsReport(w) {
  const r = (p) => (p && typeof p.refused === 'number' ? p.refused : 0);
  const bs = w && w.bossState;
  const fc = fx && fx.caps ? fx.caps : {};
  return {
    enemies: r(w && w.enemies),
    enemyBullets: r(w && w.enemyBullets),
    bullets: r(w && w.bullets),
    pickups: r(w && w.pickups),
    hazards: r(w && w.hazards),
    events: w && w.events && typeof w.events.dropped === 'number' ? w.events.dropped : 0,
    bossSlots: bs ? bs.refusedSlots | 0 : 0,
    bossBullets: bs ? bs.refusedBullets | 0 : 0,
    particlesThinned: fc.particlesThinned | 0,
    particlesDropped: fc.particlesDropped | 0,
    ringsReplaced: fc.ringsReplaced | 0,
  };
}

/** 2.0 Phase 8: applies the quality level (fx budget, renderer motes, DPR via layout). */
function applyQuality() {
  const p = qualityParams();
  try {
    if (typeof fx.setQuality === 'function') fx.setQuality(p);
    if (typeof renderer.setQuality === 'function') renderer.setQuality(p);
  } catch (err) {
    reportError(err, 'quality');
  }
  layout(); // a changed DPR cap resizes the canvas (and rebuilds the sprites)
}

/** One display frame of active play → the quality governor (never in the menu, a pause, a hold or idle). */
function sampleQuality() {
  const t = performance.now();
  const dtMs = qualityFrameAt > 0 ? t - qualityFrameAt : 0;
  qualityFrameAt = t;
  if (scene !== 'run' || !world || world.state !== 'playing' || paused || softHold || overlayDepth > 0 || loop.throttled > 0) {
    qualityFrameAt = 0;
    return;
  }
  // the frames' own work (step + draw, smoothed) next to their interval: under a steady 30 Hz with
  // cheap frames (a cap – iOS Low Power Mode, battery savers – or the GPU) a step down is on trial
  // and undone when it gained nothing (render/quality.js); true = the level changed
  const keep = quality.keep;
  if (dtMs > 0 && quality.frame(dtMs, loop.stats.frameMs)) {
    applyQuality();
    persistQuality();
    life.note('quality-' + quality.params.id);
  } else if (quality.keep !== keep) persistQuality(); // the step on trial proved itself: saved now
}

/** Run over: an upgrade after three smooth runs; a sprite cache grown past its budget is rebuilt now (no fight on screen). */
function qualityRunEnd() {
  if (quality.runEnd()) applyQuality();
  persistQuality();
  if (renderer.sprites && renderer.sprites.bytes > SPRITE_BUDGET) layout(true);
}

function frame(realDt, alpha) {
  pumpTimers(); // timers the browser failed to fire (a stalled WebView timer queue) fire here
  sampleQuality();
  refillAds();
  life.update(); // a hold's grace runs on display frames
  input.update(); // 2.0: a thumb hop's direction hold ends
  if (scene === 'menu') {
    frameMenu(realDt);
    return;
  }
  if (!world) return;
  // An ad / purchase overlay holds the game: no slow motion, no flow timers, no FX time.
  const held = overlayDepth > 0;
  // a lifecycle hold (the focus is elsewhere for a moment) stands still as a whole: sim, FX, slow motion
  if (!held && !softHold) updateSlowMo(realDt);
  const pdt = held || softHold ? 0 : realDt * loop.timeScale; // presentation time follows slow motion
  const events = world.events;
  if (events) {
    // Every per-frame event consumer is guarded on its own and the queue is always cleared: one
    // bad event must never stay queued and throw again on every frame (frozen canvas, no results).
    if (events.count > 0) {
      coveredT = 0; // FX spawned while covered (e.g. an evolution picked between two card sets) still play
      announce(events); // guards each announcement itself
    }
    try {
      fx.consume(events, world);
    } catch (err) {
      reportError(err, 'fx');
    }
    // stage 4 (§15.1): sound + haptics, each guarded on its own
    if (events.count > 0) {
      if (audio !== null) {
        try {
          audio.consume(events, world);
        } catch (err) {
          reportError(err, 'audio');
        }
      }
      if (hapticsOn) {
        try {
          haptics.consume(events);
        } catch (err) {
          reportError(err, 'haptics');
        }
      }
    }
    events.clear();
  }
  if (!held) updateFlow(realDt);
  if (scene === 'menu') {
    // the flow left the run (e.g. Back on the results)
    syncAudio(realDt);
    return;
  }
  // Level-up cards, portal decision, pause, revive offer, results and ad overlays cover the frozen
  // scene almost opaquely: after COVER_FREEZE the canvas keeps its last frame (no draw calls, no FX
  // garbage, less heat). paused / phase are set synchronously when a screen closes, so drawing
  // resumes on that frame.
  const covered =
    held || paused || phase === 'levelup' || phase === 'portal' || phase === 'pact' || phase === 'results' || phase === 'revive' || phase === 'reviveAd' || phase === 'interstitial';
  coveredT = covered ? coveredT + realDt : 0;
  if (coveredT < COVER_FREEZE) {
    fx.update(pdt);
    // Extrapolate only while the sim really advances; otherwise alpha keeps cycling (the loop still
    // accumulates while stepWorld no-ops) and moving entities would jitter behind the overlays.
    const live = world.state === 'playing' && !loop.paused && !softHold;
    renderer.draw(world, fx, phase === 'play' && !paused ? input.joystick : null, live ? alpha : 0, pdt);
  }
  ui.hud.update(world);
  // the HUD's points chip (2.2 C: in a weekly run too – the daily's points)
  if ((world.daily || world.weekly) && world.state === 'playing' && phase === 'play' && !paused && !held) {
    dailyScoreAcc += realDt;
    if (dailyScoreAcc >= DAILY_SCORE_EVERY) {
      dailyScoreAcc = 0;
      updateDailyScore(); // ≤ 2×/s (allocates a summary: never per frame)
    }
  }
  debug.update(world, realDt, ui.isBlocking());
  if (!backGuard) armBackGuard(); // allocation-free check; pushes at most once per consumed guard
  syncAudio(realDt);
  updateIdle();
}

// ---------------------------------------------------------------------------------------------
// global input: pause keys, auto-pause when hidden / unfocused / sideways, Back, iOS gesture zoom

// 2.0 QA (plan Phase 5 "Tastatur zum Testen"): 1 / 2 / 3 fire NEON NOVA / PHANTOM DASH / VOID STORM
const ABILITY_KEYS = { Digit1: 1, Digit2: 2, Digit3: 3, Numpad1: 1, Numpad2: 2, Numpad3: 3 };

window.addEventListener('keydown', (e) => {
  if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
  const abKey = ABILITY_KEYS[e.code];
  if (abKey) {
    // the level-up cards take 1 / 2 / 3 themselves (their screen is on top, overlayDepth > 0)
    if (scene === 'run' && overlayDepth === 0 && !paused) {
      e.preventDefault();
      requestAbility(abKey);
    }
    return;
  }
  if (e.code !== 'Escape' && e.code !== 'KeyP') return;
  if (scene !== 'run' || overlayDepth > 0) return;
  if (paused) {
    e.preventDefault();
    resume();
  } else if (openPause()) {
    e.preventDefault();
  }
});

// Auto-pause (the pause panel) when the page is hidden, or when the window has been without focus
// for longer than the lifecycle's grace (core/lifecycle.js: other window or monitor, host page of
// an iframe embed, the notification shade, system dialogs). A request that arrives while the
// level-up cards (incl. the 150 ms pick confirm) or the portal decision are open is kept and
// applied on return to play, unless focus / visibility came back first.
function autoPause() {
  if (scene !== 'run') return;
  if (openPause() || paused || !world || world.state === 'dead' || world.state === 'extracted') return;
  pauseWanted = true;
}

function clearAutoPause() {
  pauseWanted = false;
}

/** Back from the background: other windows' saves, a new day (login bonus), fresh menu numbers. */
function onReturn() {
  clearAutoPause();
  noteInput(); // an idle screen is fully awake again
  if (!adSilent) audioCall('resume'); // back to a native ad that still plays: the game stays silent until it closes
  // 2.0.1: in the background audio.suspend() freed the boss song decoded ahead – syncAudio asks
  // for it again while it is still due (else the zone boss arrived up to 1.7 s before its drop)
  bossSongReady = false;
  if (pwa && typeof pwa.checkForUpdate === 'function') safe(() => pwa.checkForUpdate(), 'checkForUpdate'); // ≤ 1×/h
  syncProfile();
  startAppSound(); // 2.0.1: a cold start that went to the background at once starts its sound now
  if (playCore && Date.now() - updateAskedAt >= UPDATE_RECHECK_MS) checkUpdateNow(); // 2.2: Play again after hours away
  if (scene !== 'menu' || !profile) return;
  if (!menuNewDay(AUTO_POPUP_DELAY)) refreshMenus(); // a new day refreshes everything itself
}

// --- lifecycle (core/lifecycle.js, ARCHITECTURE.md §17) -------------------------------------------
// ACTIVE → the game runs. INACTIVE (visible, but the focus is elsewhere: a notification banner on
// some phones, the notification shade, a system dialog, another window) → the run is held where it
// is, without a pause panel and without dropping the thumb; back within the grace it simply goes
// on, after the grace it becomes a normal pause. HIDDEN → pause, credit, save. The bot ignores the
// focus (clicking into DevTools must not stop ?bot=1).

const AUDIO_HEAL_EVERY = 1; // s between two looks at the audio context (syncAudio)
const HOLD_EASE_MS = 250; // a hold at least this long eases time back in (shorter ones are not noticed)
const LIFE_LOG_KEY = 'voidrunners.lifelog';

/** Focus lost while visible: the simulation waits (step() and the render extrapolation check softHold). */
function onLifeHold() {
  if (scene !== 'run' || !world || botEnabled) return;
  softHold = true;
  input.dropKeys(); // keyup goes elsewhere now; fingers on the glass stay
  syncReviveHold(); // a revive offer's countdown waits too
}

/** Focus is back. late = the grace was over: the pause (or a kept request) already took over. */
function onLifeRelease(ms, late) {
  clearAutoPause();
  loop.kick();
  syncReviveHold(); // a held revive offer counts down again from where it stood
  if (!softHold) return;
  softHold = false;
  if (!late && ms >= HOLD_EASE_MS && scene === 'run' && world && world.state === 'playing' && phase === 'play' && !paused) {
    requestSlowMo(RESUME_SLOWMO, RESUME_RAMP); // a visible stop: ease back in, short – the thumb is still steering
  }
}

/** The focus stayed away: a real interruption – the pause panel (or a kept request) takes over. */
function onLifeExpire() {
  softHold = false;
  if (!botEnabled) autoPause();
}

// Hidden / pagehide: rAF stops, and the OS may kill the page without another frame – a run that
// has just ended is credited right here (commitRun is a no-op otherwise and runs once per run; a
// pending revive offer ends as a death, see commitOnLeave). Audio sleeps meanwhile (battery).
function leaveApp(pageGone) {
  softHold = false;
  forgetWeeklyClock(); // 2.2 C (F3): back in the app, the next weekly start asks the server's clock again
  autoPause();
  commitOnLeave(pageGone);
  saveRunSnapshot(); // a run still going on (an ended one was just credited)
  flushSave();
  audioCall('suspend');
  persistLifeLog();
}

/** Visible again: one frame on its way without a time debt, then the usual return bookkeeping. */
function onLifeShow() {
  loop.kick();
  forgetWeeklyClock(); // 2.2 C (F3): an answer that came in the background counts no more either
  // the app was not killed: the run is still here. Not during the boot, though: a kept run then is
  // the last session's, and resumeSavedRun() has not taken it over yet (2.0 audit: a page booting
  // hidden – Android recreated it in the background – and shown before the meta layer was loaded
  // dropped it unbooked)
  if (scene !== 'boot') clearRunSnapshot();
  onReturn();
  flushOnline(); // results that waited for the network (outside the run frame, async)
}

/** The diagnosis ring survives a killed app: the next start shows what happened before. */
function persistLifeLog() {
  try {
    localStorage.setItem(LIFE_LOG_KEY, JSON.stringify(life.log));
  } catch {
    // storage blocked or full: the log is a diagnosis aid only
  }
}

function readLifeLog() {
  try {
    const v = JSON.parse(localStorage.getItem(LIFE_LOG_KEY) || 'null');
    return Array.isArray(v) ? v.filter((e) => Array.isArray(e) && e.length >= 3).slice(-80) : [];
  } catch {
    return [];
  }
}

const prevLifeLog = readLifeLog(); // the session before this one

const life = createLifecycle({
  visible: !document.hidden,
  isHidden: () => document.hidden,
  onHold: onLifeHold,
  onRelease: onLifeRelease,
  onExpire: onLifeExpire,
  onHide: (why) => {
    if (why !== 'pagehide') leaveApp(false); // pagehide: onPageGone right after does it (once)
  },
  onShow: onLifeShow,
  onPageGone: () => leaveApp(true),
});
bindLifecycle(life, window, document);
life.note('start', CONFIG.version + (NATIVE_APP ? ' app' : ' web'));

// The page's timers stopped although frames keep coming (Android: WebView.pauseTimers() is global
// for the process). core/timers.js already fires the game's own timers from the frame loop; the
// native shell is asked to switch the queue back on for everything else (plugins, the ad SDK's JS).
onTimerStall((stalled) => {
  life.note(stalled ? 'timers-stalled' : 'timers-back', timerStats.stalls);
  if (stalled) nativeCall('resumeTimers');
  persistLifeLog();
});

/** The diagnosis text of the debug overlay's log view (also copied to the clipboard from there). */
function lifeReport() {
  const line = (e) => {
    const d = new Date(e[0]);
    const p = (n, l = 2) => String(n).padStart(l, '0');
    return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}.${p(d.getMilliseconds(), 3)} ${e[1]} [${e[2]}]${e[3] !== '' && e[3] !== undefined ? ' ' + e[3] : ''}`;
  };
  const head =
    `VOID RUNNERS ${CONFIG.version}${NATIVE_APP ? ' (App)' : ' (Web)'} · ${new Date().toISOString()}\n` +
    `state ${life.state} · visible ${life.visible} · focus ${life.focused} · native ${life.nativeActive}\n` +
    `scene ${scene}/${phase} · paused ${paused} · hold ${softHold} · overlay ${overlayDepth} · loop ${loop.running ? 'on' : 'OFF'}${loop.paused ? ' (sim paused)' : ''} cap ${loop.throttled | 0}\n` +
    `timers: stalled ${timerStats.stalled} · stalls ${timerStats.stalls} · rescued ${timerStats.rescued}\n` +
    `audio: ${JSON.stringify(audioBrief())}\n` +
    `ua: ${navigator.userAgent}`;
  const now = life.log.map(line).join('\n');
  const before = prevLifeLog.length ? '\n--- ' + t('Sitzung davor') + ' ---\n' + prevLifeLog.map(line).join('\n') : '';
  return head + '\n--- ' + t('diese Sitzung') + ' ---\n' + now + before;
}

/** The few audio facts that matter for the diagnosis (context state, song, suspended). */
function audioBrief() {
  if (audio === null || typeof audio.state !== 'function') return null;
  const s = safe(() => audio.state(), 'audio.state');
  if (!isObj(s)) return null;
  const out = {};
  for (const k of ['context', 'unlocked', 'suspended', 'sleeping', 'track', 'mode', 'playing', 'musicEnabled', 'sfxEnabled']) {
    if (k in s) out[k] = s[k];
  }
  return out;
}
// another window of the game saved (or the debug reset cleared the save there)
window.addEventListener('storage', (e) => {
  if (store && (e.key === null || e.key === store.key)) syncProfile();
});
window.addEventListener('popstate', onPopState);
// Turned sideways: pause (the CSS hint covers the game); turned upright again: the pause stays
// until WEITER, and a pause still pending from the level-up cards is dropped.
onMediaChange(ROTATE_MQ, () => (rotateBlocked() ? autoPause() : clearAutoPause()));
onMediaChange(PORTRAIT_MQ, () => (rotateBlocked() ? autoPause() : clearAutoPause())); // 2.0: landscape setting
// 2.0: the page's language (core/i18n.js) on the document and the static texts of index.html
try {
  document.documentElement.lang = LANG;
  const set = (sel, text) => {
    const el = document.querySelector(sel);
    if (el) el.textContent = text;
  };
  set('.rotate-hint-portrait', t('Bitte ins Hochformat drehen'));
  set('.rotate-hint-landscape', t('Bitte ins Querformat drehen'));
  set('.rotate-hint-back', t('Hochformat verwenden'));
  // 2.0.1: the canvas's accessible name too (it sits outside #ui; English screen readers said "Spielfeld")
  if (canvas) canvas.setAttribute('aria-label', t('Spielfeld'));
} catch {
  // no document (tools): nothing to set
}
// 2.0: the landscape rotate hint offers the way back ("Hochformat verwenden") for a browser tab that
// cannot lock: the menu's settings are under the hint while the phone is upright. During a run the
// choice is saved for after the run (applyOrientation: the run keeps its frame, the button says so).
if (rotateBack) rotateBack.addEventListener('click', () => onSetting('orientation', 'portrait'));
document.addEventListener('gesturestart', (e) => e.preventDefault());

// ---------------------------------------------------------------------------------------------
// debug clock + pass XP (development hosts only, keys D / N / P and their panel buttons)

function fmtShift(ms) {
  const sign = ms < 0 ? '−' : '+';
  let h = Math.round(Math.abs(ms) / HOUR_MS);
  const d = Math.floor(h / 24);
  h -= d * 24;
  if (d > 0 && h > 0) return t('{0}{1} T {2} h', sign, d, h);
  if (d > 0) return t('{0}{1} T', sign, d);
  return t('{0}{1} h', sign, h);
}

/** Shifts the debug clock (D +1 day, N +8 h, __vr.timeShift): day bookkeeping, menus, login popup. */
function debugTimeShift(ms) {
  if (!DEV_CHEATS || !Number.isFinite(ms)) return false;
  setTimeShift(timeShift + ms);
  if (profile) {
    syncProfile();
    const dayBefore = lastLocalDay;
    if (dayCheck()) saveSoon();
    if (scene === 'menu') {
      if (lastLocalDay !== dayBefore && popupCheckT < 0) popupCheckT = 0; // a new day: the login bonus comes
      refreshDaySheet(); // an open missions / daily sheet follows the clock
      refreshMenus();
    }
  }
  return t('Zeitversatz {0} · {1}', fmtShift(timeShift), localDayKey(now()));
}

/** P: +n pass XP (development hosts only). */
function debugPassXp(n) {
  if (!DEV_CHEATS || !profile || !metaFn('battlepass', 'addPassXp')) return false;
  syncProfile();
  if (dayCheck()) saveSoon();
  const res = metaCall('battlepass', 'addPassXp', profile, n, now());
  if (!isObj(res)) return false;
  saveSoon();
  refreshMenus();
  return t('Pass +{0} XP · Stufe {1}', fmtInt(n), res.tier);
}

const COMBO_STEPS = [25, 50, 100, 200, 300, 500, 1000]; // the HUD's combo milestones (§15.4)

/** Q / __vr.combo(n): sets the live combo (no n: the next milestone) – combo highlight tests. */
function debugCombo(n) {
  if (!DEV_CHEATS || scene !== 'run' || !world || !isObj(world.combo)) return false;
  const c = world.combo;
  let target = Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0;
  if (!Number.isFinite(n)) {
    const cur = c.count | 0;
    target = COMBO_STEPS.find((s) => s > cur) || cur + 100;
  }
  c.count = target;
  const win = CONFIG.combo && Number(CONFIG.combo.window) > 0 ? Number(CONFIG.combo.window) : 2;
  c.timer = win; // full bar: the combo stays alive for a moment
  if (!(c.best >= target)) c.best = target;
  return t('Combo ×{0}', fmtInt(target));
}

/** V / __vr.maxUpgrades(): every shop upgrade on max (development hosts) – unlocks „Kernboost". */
function debugMaxUpgrades() {
  if (!DEV_CHEATS || !profile) return false;
  syncProfile();
  const ups = CONFIG.shop && isObj(CONFIG.shop.upgrades) ? CONFIG.shop.upgrades : {};
  if (!isObj(profile.upgrades)) profile.upgrades = {};
  let n = 0;
  for (const id in ups) {
    const max = isObj(ups[id]) ? Number(ups[id].maxLevel) : 0;
    if (max > 0 && profile.upgrades[id] !== max) {
      profile.upgrades[id] = max;
      n++;
    }
  }
  // 2.0.4: a grant past buyUpgrade writes the Kernboost unlock too, like every other path that maxes the shop
  if (metaFn('shop', 'markOverclockOpen')) metaCall('shop', 'markOverclockOpen', profile);
  checkAchievementsNow();
  saveSoon();
  refreshMenus();
  return t('Upgrades maximiert ({0} geändert)', n);
}

let devRelic; // 2.2 debug I: the test relic of the next runs – undefined: off (the saved choice), null: none, else an id
let devAbyss = null; // 2.2 A debug 0: the abyss's test unlock – { selected } (the tile's choice, in memory alone), null: off

/**
 * 0 (2.2 A, the phone test of DER ABGRUND): in an abyss run one depth further (cheats.abyssDepth – the run is a test run
 * from then on: summary.abyssDev, never online); in the menu „Abgrund offen (Test)" on / off – the tile without beating
 * TEMPEST, its choice and the ABGRUND board in memory alone (never saved). Its runs are test runs from the start
 * (startRun: { abyss: { dev: true } }) and are booked on this save like any run. No window.__vr.
 */
function debugAbyss() {
  if (!DEV_CHEATS) return false;
  if (scene === 'run' && world && isObj(world.abyss)) {
    const d = typeof cheatsModule.abyssDepth === 'function' ? safe(() => cheatsModule.abyssDepth(world, 1), 'cheats.abyssDepth') : false;
    return Number.isInteger(d) && d > 0 ? t('Tiefe {0} (Test-Run)', d) : t('Erst den Wächter besiegen');
  }
  if (scene !== 'menu' || !profile || !metaFn('abyss', 'abyssUnlocked')) return false;
  if (metaCall('abyss', 'abyssUnlocked', profile) === true) return t('Der Abgrund ist schon offen');
  devAbyss = devAbyss === null ? { selected: false } : null;
  refreshMenus();
  return devAbyss !== null ? t('Abgrund offen (Test)') : t('Abgrund-Test aus');
}

/**
 * I (2.2 relics): the next runs wear a test relic, unlocked or not – each press: none, every relic in turn, off (the
 * saved choice again). For the phone test of each relic; never saved, never in the daily or for the bot (startRun).
 */
function debugRelic() {
  if (!DEV_CHEATS || scene !== 'menu') return false;
  const R = isObj(CONFIG.relics) ? CONFIG.relics : {};
  const ids = Array.isArray(R.order) ? R.order.filter((id) => typeof id === 'string' && isObj(R[id])) : [];
  const cycle = [null, ...ids, undefined];
  devRelic = cycle[(cycle.indexOf(devRelic) + 1) % cycle.length];
  if (devRelic === undefined) return t('Test-Relikt aus');
  const name = devRelic !== null && typeof R[devRelic].name === 'string' && R[devRelic].name ? R[devRelic].name : t('Kein Relikt');
  return t('Test-Relikt: {0}', name);
}

const WEEK_MS = 7 * 86400000;

/**
 * 2.2 C: the weeks debug F steps through – every Monday after the real week (now(): with the debug clock) up to the
 * last row of CONFIG.weekly.rotations. Once the real week is that row or later (the plan cycles from there): the
 * next round of the plan instead, one week for each other row.
 */
function testWeeks() {
  const rows = isObj(CONFIG.weekly) && Array.isArray(CONFIG.weekly.rotations) ? CONFIG.weekly.rotations : [];
  const real = weekKeyOf(now());
  if (real === null) return [];
  // week keys are 'YYYY-MM-DD': their string order is their order in time
  const later = rows.map((r) => (isObj(r) ? r.week : null)).filter((w) => typeof w === 'string' && w > real && weekPlan(w) !== null);
  if (later.length) return later;
  const round = [];
  for (let i = 1; i < rows.length; i++) {
    const w = weekKeyOf(Date.parse(real + 'T12:00:00Z') + i * WEEK_MS);
    if (w !== null && weekPlan(w) !== null) round.push(w);
  }
  return round;
}

/**
 * F (2.2 C, the user's phone test of the weekly challenge): the WOCHE tab shows and plays a test week – each press the
 * next of testWeeks(), after the last one off again (the real week, with its date check). The DEV app has neither
 * ?week= nor window.__vr, and its real week is a single row. A test week plays as the dev tools' runs do
 * (startWeeklyRun opts.dev: runId devweek-…, no date check, never online); an open DAILY window shows it at once.
 * Menu only, never saved – its runs are booked on this save like any week's (meta/weekly.js recordWeekly).
 */
function debugTestWeek() {
  if (!DEV_CHEATS || scene !== 'menu') return false;
  const cycle = [...testWeeks(), null];
  devWeek = cycle[(cycle.indexOf(devWeek) + 1) % cycle.length];
  const row = devWeek !== null ? weekPlan(devWeek) : null;
  if (row === null) devWeek = null;
  updateDailySheet(); // the open window on the week it now plays (SPIELEN starts what it shows)
  if (row === null) return t('Test-Woche aus');
  const c = CONFIG.characters[row.characterId];
  const M = isObj(CONFIG.weekly) && isObj(CONFIG.weekly.mutators) ? CONFIG.weekly.mutators : {};
  const names = row.mutators.map((id) => (isObj(M[id]) && M[id].name ? String(M[id].name) : id));
  const monday = `${row.week.slice(8, 10)}.${row.week.slice(5, 7)}.`; // TT.MM.
  const runner = isObj(c) && c.name ? String(c.name) : row.characterId;
  return t('Test-Woche: {0}', [monday, runner, t('Zone {0}', row.zoneIndex + 1), names.join(' + ')].join(' · '));
}

// ---------------------------------------------------------------------------------------------
// test hook (ARCHITECTURE.md §9, §14.8) – development hosts only, cheap

function poolCount(pool) {
  return (pool && pool.count) || 0;
}

const round2 = (v) => (Number.isFinite(v) ? Math.round(v * 100) / 100 : 0);

function passReport(t) {
  const v = profile ? metaCall('battlepass', 'passView', profile, t) : null;
  if (isObj(v)) return { tier: Number(v.tier) || 0, xp: Number(v.xp) || 0 };
  const p = profile && isObj(profile.pass) ? profile.pass : null;
  return { tier: 0, xp: p ? Number(p.xp) || 0 : 0 };
}

function report() {
  const w = world;
  const p = w && w.player;
  const s = loop.stats;
  const pt = w && w.portal;
  const bb = w && w.bossBar;
  const t = now();
  const pass = passReport(t);
  const mining = profile ? metaCall('mining', 'miningStatus', profile, t) : null;
  const list = profile && isObj(profile.missions) && Array.isArray(profile.missions.list) ? profile.missions.list : [];
  const as = audio !== null && typeof audio.state === 'function' ? safe(() => audio.state(), 'audio.state') : null;
  return {
    state: w ? w.state : 'none',
    time: w ? round2(w.time) : 0,
    level: w ? w.level : 0,
    kills: w ? w.kills : 0,
    hp: p ? round2(p.hp) : 0,
    maxHp: p ? round2(p.maxHp) : 0,
    enemies: poolCount(w && w.enemies),
    bullets: poolCount(w && w.bullets),
    enemyBullets: poolCount(w && w.enemyBullets),
    pickups: poolCount(w && w.pickups),
    particles: fx.particleCount,
    // 2.0 Phase 8: the quality level and every cap that was hit this run (work that was refused)
    quality: { ...quality.state(), dpr: round2(renderer.dpr) },
    caps: capsReport(w),
    spriteMB: renderer.sprites ? Math.round(renderer.sprites.bytes / 104857.6) / 10 : null,
    fps: s.fps,
    frameMs: round2(s.frameMs),
    simMs: round2(s.simMs),
    credits: w ? w.credits : 0,
    combo: w && w.combo ? w.combo.count : 0,
    // stage 2
    scene,
    phase,
    portal: pt ? { life: round2(pt.life), charge: round2(pt.charge), final: !!pt.final } : null,
    boss: bb ? { name: bb.name, hp: round2(bb.hp), maxHp: round2(bb.maxHp), phase: bb.phase | 0 } : null,
    heat: profile ? profile.heat | 0 : w ? w.heat | 0 : 0,
    profileCredits: profile ? Math.floor(Number(profile.credits) || 0) : 0,
    // stage 3
    day: localDayKey(t),
    passTier: pass.tier,
    passXp: pass.xp,
    missionsDone: list.filter((m) => m && m.done === true).length,
    miningAmount: isObj(mining) ? Number(mining.amount) || 0 : 0,
    noAds: isNoAds(),
    skin: profile && isObj(profile.cosmetics) && typeof profile.cosmetics.selected === 'string' ? profile.cosmetics.selected : 'default',
    daily: !!(w && w.daily),
    // 2.2: the relic the run wears (world.rules) – 2.2 C: none in a weekly run, whose rules are its mutators'
    relic: w && !isObj(w.weekly) && w.rules && typeof w.rules.id === 'string' ? w.rules.id : null,
    weekly: w && isObj(w.weekly) ? w.weekly.week : null, // 2.2 C: the week of a weekly run, and its mutator ids
    mutators: w && isObj(w.weekly) && Array.isArray(w.weekly.mutators) ? w.weekly.mutators.slice() : null,
    // 2.2 A: an abyss run – its depth, its gate (the depth boss due or alive), the test mark and the credit cap
    abyss: w && isObj(w.abyss)
      ? { depth: w.abyss.depth, gate: w.abyss.gate, clock: w.abyss.clock, dev: w.abyss.dev === true, wage: w.abyss.wage, pacts: Array.isArray(w.abyss.pacts) ? w.abyss.pacts.slice() : [], offer: Array.isArray(w.abyss.offer) ? w.abyss.offer.slice() : null }
      : null,
    popup,
    overlay: overlayDepth,
    runs: statRuns(),
    runsSinceInterstitial: profile ? profile.ads.runsSinceInterstitial | 0 : 0,
    timeShift,
    // stage 4
    musicTrack: as ? as.track || null : null,
    audioMode: as ? as.mode || null : null,
    musicWant,
    duck: duckOn,
    idle,
    loopCap: loop.throttled | 0,
    dailyScore: typeof lastDailyScore === 'number' ? lastDailyScore : null,
    // Kernboost level of the profile (profile.overclock); the run's damage bonus from meta (upgrades
    // + Kernboost, 0 in the daily) and its damage multiplier (world.stats.damage, with passives)
    overclock: profile ? Number(metaCall('shop', 'overclockLevel', profile)) || 0 : 0,
    metaDamage: w && isObj(w.meta) && isObj(w.meta.pct) ? round2(Number(w.meta.pct.damage) || 0) : 0,
    damage: w && w.stats ? round2(w.stats.damage) : 0,
  };
}

/** audio.state() plus what the engine asked for (song, duck, intensity) – test hook. */
function audioState() {
  if (audio === null || typeof audio.state !== 'function') return null;
  const s = safe(() => audio.state(), 'audio.state');
  if (!isObj(s)) return null;
  return { ...s, engine: { want: musicWant, duck: duckOn, intensity: lastIntensity } };
}

if (DEV_HOST) {
  window.__vr = {
    world: () => world,
    report,
    cheats,
    loop,
    startRun,
    input: () => ({ mode: input.mode, mx: input.mx, my: input.my, joystick: { ...input.joystick } }),
    // stage 2
    profile: () => profile,
    get store() {
      return store;
    },
    openMenu,
    openShop,
    openSettings,
    buy,
    select,
    ui: ui.raw,
    // stage 3
    now,
    /** Adds ms to the debug clock (like D / N); returns the total shift. No argument: the shift. */
    timeShift(ms) {
      if (Number.isFinite(ms)) debugTimeShift(ms);
      return timeShift;
    },
    passXp: (n = 500) => debugPassXp(n),
    get ads() {
      return ads;
    },
    get purchases() {
      return purchases;
    },
    get leaderboard() {
      return leaderboard;
    },
    get services() {
      return { ads, purchases, leaderboard };
    },
    adLog,
    startDaily: startDailyRun,
    openDaily,
    /** 2.2 C: a weekly run of `week` (a Monday of the plan; default this one) – no date check, never online. */
    startWeekly: (week) => devStartWeekly(week),
    /** 2.2 C: the week as the app sees it – the WOCHE tab's week, its row and model, this session's clock check, the api. */
    weekly: () => {
      const at = weeklyAt();
      return {
        week: weeklyWeekNow(),
        dev: devWeek,
        info: weeklyInfoAt(at),
        model: profile ? weeklyModelNow() : null,
        status: profile ? metaCall('weekly', 'weeklyStatus', profile, at) || null : null,
        clockTrusted: weeklyClockTrusted(),
        api: onlineApi(),
      };
    },
    openMissions,
    openLogin,
    openPass,
    openCollection,
    openMastery, // 2.1: openMastery(runnerId?)
    openRelics, // 2.2: the relic picker (startRun({ relic }) plays one without the picker)
    /** 2.2: the relic the next runs wear, as a pick in the picker stores it (null / '' = none) – false for a locked or unknown one. */
    setRelic(id) {
      const ok = setRelicNow(id);
      if (ok) refreshMenus();
      return ok;
    },
    /** 2.2: the relic picker's model (views.relicsModel) – null without the meta layer. */
    relics: () => (profile ? metaCall('views', 'relicsModel', profile) || null : null),
    openAchievements,
    openOffer,
    claimLogin: claimLoginNow,
    claimMining: claimMiningNow,
    claimPass: claimPassNow,
    purchase: (id) => purchaseProduct(id, 'debug'),
    restore: restorePurchases,
    setName: setProfileName,
    /** The ended run's { summary, reward, notes } as the results screen got it (null in a live run). */
    lastResult: () => (ended ? { summary: ended.summary, reward: ended.reward, notes: ended.notes } : null),
    /** Ends the current run as a normal death (hp 0; the Phönix still triggers): revive-offer tests. */
    kill() {
      if (!world || world.state !== 'playing' || !world.player) return false;
      world.player.hp = 0;
      return true;
    },
    // stage 4
    /** Changes a setting the way the settings / pause screens do (music, sfx, vibration, control, showFps, fullscreen). */
    setting(key, value) {
      onSetting(key, value);
      return profile ? { ...profile.settings } : null;
    },
    /** audio.state() (+ engine: { want, duck, intensity }) or null while the sound module is missing. */
    audio: () => audioState(),
    /** audio.stats() (sounds fired per effect, dropped, peak voices) when the sound module has it. */
    audioStats: () => (audio !== null && typeof audio.stats === 'function' ? safe(() => audio.stats(), 'audio.stats') || null : null),
    /** haptics.state() → { enabled, supported, count, last } or null. */
    haptics: () => (haptics !== null && typeof haptics.state === 'function' ? safe(() => haptics.state(), 'haptics.state') || null : null),
    /** Unlocks audio without a gesture (headless tests run Chrome with an autoplay flag). */
    audioUnlock() {
      audioCall('unlock');
      return audioState();
    },
    /** Sets the live combo (no n: the next milestone 25/50/100/…). */
    combo: (n) => debugCombo(n),
    /** Every shop upgrade on max (Kernboost unlocks). */
    maxUpgrades: () => debugMaxUpgrades(),
    /** Simulates „a new version is installed and waits" (the announcement only). */
    updateReady: () => {
      onUpdateReady();
      return updatePending;
    },
    /** 2.2: the app's update prompt with a test answer – updatePrompt({ forced: true }) as the leaderboard forces it. */
    updatePrompt: (o) => debugUpdatePrompt(isObj(o) ? o : {}),
    /** 2.2: wires a stand-in VrSystem plugin (checkUpdate, startUpdate, openStore, requestReview) as the app does – app-flow tests. */
    playCore: (plugin) => {
      if (!isObj(plugin)) return false;
      initPlayCore({ VrSystem: plugin });
      return true;
    },
    pwa: () => (pwa && typeof pwa.pwaState === 'function' ? safe(() => pwa.pwaState(), 'pwaState') || null : null),
    fullscreen: () => fullscreenNow(),
    /** Battery saver: { idle, cap (frame callbacks/s, 0 = display rate), fps (measured), sinceInput (ms) }. */
    idle: () => ({ idle, cap: loop.throttled | 0, fps: loop.stats.fps, sinceInput: Math.round(performance.now() - lastInputAt) }),
    // phase 1 (2.0): lifecycle
    /** { state, holding, softHold, timers } – the lifecycle at a glance (browser checks). */
    life: () => ({ state: life.state, holding: life.holding, softHold, visible: life.visible, focused: life.focused, timers: { ...timerStats } }),
    /** The diagnosis text of the debug overlay's LOG view. */
    lifeReport: () => lifeReport(),
    /** Keeps the running run as if the app were left (browser checks of the restore); → stored bytes */
    saveRun() {
      saveRunSnapshot();
      try {
        return (localStorage.getItem(RUN_KEY) || '').length;
      } catch {
        return 0;
      }
    },
    /** Pretends the last input happened ms ago (idle tests without waiting 8 s). */
    idleShift(ms = IDLE_AFTER_MS) {
      lastInputAt -= Number.isFinite(ms) ? ms : IDLE_AFTER_MS;
      return Math.round(performance.now() - lastInputAt);
    },
    /**
     * 2.3 A (the abyss's look as a preview, for screenshots and clips): a test abyss run (abyss.dev – never online) at
     * depth `depth` (1 … 200), dropped in with its fall – the depths on the way jumped (cheats.abyssDepth, like the
     * debug key 0), their wardens killed with their loot; the jump's own events are dropped. → the depth, or null.
     */
    abyssPreview(depth = 6) {
      const want = Math.max(1, Math.min(200, Math.floor(Number(depth)) || 1));
      const w = startRun({ abyss: true });
      if (!w || !isObj(w.abyss)) return null;
      for (let guard = 0; guard < 400 && w.abyss.depth < want && w.state === 'playing'; guard++) {
        const gate = w.abyss.gate;
        if (gate > 0) {
          cheatsModule.killAll(w);
          if (w.abyss.gate === gate) break; // its warden did not come (no free boss slot): stop here
          // 2.3 D: its pacts – the preview takes none (the dialog would cover the look)
          if (sim.checkPact(w)) sim.choosePact(w, null);
        } else if (cheatsModule.abyssDepth(w, want - w.abyss.depth) === false) break;
      }
      w.events.clear();
      if (w.abyss.depth > 1) w.events.emit('abyssDepth', w.player.x, w.player.y, 0, w.abyss.depth, 0, null);
      return w.abyss.depth;
    },
    /**
     * 2.3 A: the warden of the current abyss run comes soon – the block's last depth (jumped to), its clock set to the
     * alarm's lead + 1.5 s before the gate: the alarm, then the lights go out and it roars in. A test run from then on
     * (cheats). → the depth, or null outside an abyss run.
     */
    abyssWarden() {
      if (scene !== 'run' || !world || !isObj(world.abyss) || world.state !== 'playing') return null;
      const ab = world.abyss;
      if (ab.gate > 0) return ab.depth;
      const A = CONFIG.abyss;
      const last = Math.ceil(ab.depth / A.block) * A.block;
      if (ab.depth < last && cheatsModule.abyssDepth(world, last - ab.depth) === false) return null;
      if (ab.gate > 0) return ab.depth;
      const warden = isObj(A.look) && isObj(A.look.warden) ? A.look.warden : {};
      const skip = abyssDepthStart(ab.depth + 1) - ab.clock - ((Number(warden.alarm) || 0) + 1.5); // 2.3: the fast clock
      if (skip > 0) {
        cheatsModule.skipTime(world, skip); // marks the test run; the director follows the time
        ab.clock += skip; // and the abyss clock with it (still ≤ world.time): the gate is a few seconds away
      }
      return ab.depth;
    },
    /**
     * 2.3 D: the pacts' offer now in the running abyss run (cheats.abyssPact – a test run from then on): the dialog
     * „PAKT DES ABGRUNDS" opens as after a warden. → the offer ([ids]), or null (no abyss run, not in play, every pact
     * taken, an offer already open). 2.3 D review: never in the pause or behind another screen (phase 'play' only) – the
     * cheat makes the run wait at once, and the dialog opened over the pause screen (a warden cannot die there).
     */
    abyssPact() {
      if (scene !== 'run' || !world || !isObj(world.abyss) || world.state !== 'playing' || paused || phase !== 'play') return null;
      const offer = safe(() => cheatsModule.abyssPact(world), 'cheats.abyssPact');
      return Array.isArray(offer) ? offer.slice() : null;
    },
  };
}

// ---------------------------------------------------------------------------------------------
// boot: size the canvas and prewarm sprites now, then wait for the meta layer (loaded in
// parallel), load the profile and open the first scene.

layout();

function adoptMeta(mods) {
  for (const [name, ns] of mods) meta[name] = ns;
}

/** After the profile is loaded: name for the leaderboard, day bookkeeping, services. */
function prepareProfile() {
  if (!profile) return;
  let dirty = false;
  const name = metaFn('profile', 'normalizeName') ? metaCall('profile', 'normalizeName', profile.name) : sanitizeName(profile.name);
  if (typeof name !== 'string' || !name) {
    profile.name = randomRunnerName();
    dirty = true;
  }
  if (dayCheck()) dirty = true;
  if (dirty) saveSoon();
  initServices();
  creditPendingDeath(); // the app died during a native revive video: that run ends as a death
  initOnline();
}

/**
 * The meta layer arrived after META_TIMEOUT (slow first load on a flaky connection): adopt it now.
 * The real save replaces the in-memory stand-in, so the current run is credited and saved as usual
 * and the menu works from its results on; a pending death and a kept run of the last session, which
 * waited for it, are booked or taken over now (takeOverKeptRun). Still no storage (a module failed)
 * → one toast.
 */
function lateMeta(mods) {
  if (store || !Array.isArray(mods)) return;
  adoptMeta(mods);
  initProfile();
  prepareProfile();
  applySettings();
  if (!botEnabled && (firstLaunch || loadIssue || storeOwnsMore())) silentRestore(); // the services exist only now
  if (keptRunWaits && canBookRuns()) takeOverKeptRun(); // the run of the last session waited for this
  if (!store) onSaveError(null);
  else console.info('[VOID RUNNERS] meta layer arrived late – saving enabled');
}

/**
 * Stage 4 (§15.3): a version installed during an earlier session waits; it takes over now, before
 * the menu or a run starts (core/pwa.js: SKIP_WAITING → one guarded reload). Resolves true while
 * that reload is under way. Started in parallel with the meta layer, so a normal start pays a few ms.
 */
const pwaTakeover = pwaPromise.then((p) => (p && typeof p.activateWaitingWorker === 'function' ? p.activateWaitingWorker() : false)).catch((err) => {
  reportError(err, 'activateWaitingWorker');
  return false;
});

async function boot() {
  const timeout = new Promise((resolve) => setTimeout(() => resolve(null), META_TIMEOUT));
  const mods = await Promise.race([metaPromise, timeout]);
  if (Array.isArray(mods)) adoptMeta(mods);
  else {
    console.warn('[VOID RUNNERS] meta layer timed out – starting without saving until it arrives');
    metaPromise.then(lateMeta).catch((err) => reportError(err, 'meta'));
  }
  initProfile();
  prepareProfile();
  applySettings();
  primeMusic(); // stage 4: menu + selected zone song download early (audio may already be here)
  if (Array.isArray(mods) && !store) onSaveError(null); // a meta module failed: nothing is saved this session
  // The very first launch: an instant run, no menu and no popup until a new day begins.
  firstLaunch = !(statRuns() > 0);
  firstLaunchDay = firstLaunch ? localDayKey(now()) : null;
  if (!botEnabled && (firstLaunch || loadIssue || storeOwnsMore())) silentRestore();
  // (activateWaitingWorker bounds its own waits: ≤ 0.6 s lookup + ≤ 3 s takeover – and it never
  // reloads after it gave up, so the run or menu started below is never interrupted)
  if ((await pwaTakeover) === true) return; // reloading into the new version
  // the OS ended the app during a run: it goes on (2.0.1: also while the meta layer is late)
  if (!botEnabled && resumeSavedRun(!Array.isArray(mods))) return;
  if (botEnabled || !menuAvailable()) startRun();
  else if (firstLaunch) startRun({ characterId: 'vex', zoneIndex: 0 }); // first launch ever
  else {
    openMenu();
    askPersistence(); // a returning player in the menu (installed: every session; a tab: once per profile)
  }
}

/** After the boot, once the page is idle: sw.js (core/pwa.js decides whether this host may). */
function registerWorker() {
  pwaPromise
    .then((p) => (p && typeof p.registerServiceWorker === 'function' ? p.registerServiceWorker({ onUpdateReady }) : null))
    .catch((err) => reportError(err, 'registerServiceWorker'));
}

/**
 * The store knows a purchase this profile lacks: the save was rolled back (an older state, e.g. the
 * backup after an unreadable main key) or the save after the purchase failed (quota). Real stores
 * re-check entitlements on every start as well.
 */
function storeOwnsMore() {
  if (!profile || !purchases || typeof purchases.owns !== 'function') return false;
  const P = profile.purchases;
  const owns = (id, season) => safe(() => purchases.owns(id, season), 'purchases.owns') === true;
  if (P.noads !== true && owns('noads')) return true;
  if (P.starter !== true && owns('starter')) return true;
  // 2.0: the bundle and the real-money skins
  if ((P.noads !== true || P.starter !== true) && owns('bundle')) return true;
  const skins = isObj(profile.cosmetics) && Array.isArray(profile.cosmetics.owned) ? profile.cosmetics.owned : [];
  for (const id of Object.keys(PRODUCTS_CFG)) {
    const d = PRODUCTS_CFG[id];
    const sk = isObj(d) && d.type === 'nonconsumable' && id !== 'starter' && isObj(d.grants) ? d.grants.skin : null;
    if (typeof sk === 'string' && !skins.includes(sk) && owns(id)) return true;
  }
  const season = currentSeason();
  return !P.passSeasons.includes(season) && owns('pass', season);
}

/**
 * Fresh save (first launch), a save loaded from its backup, or a profile missing a purchase the
 * store owns: purchases the store still knows come back quietly (Werbefrei on a new device, the
 * starter pack after a lost save – purchases.js recommends it). No dialog, no toast, nothing that
 * interrupts the instant first run; onGrant applies each product once (idempotent per profile).
 */
function silentRestore() {
  if (!purchases || typeof purchases.restore !== 'function') return;
  let p;
  try {
    p = purchases.restore();
  } catch (err) {
    reportError(err, 'restore');
    return;
  }
  Promise.resolve(p).then(
    () => refreshProducts(),
    // the store could not be asked (offline): the Play adapter's recovery on the next return to the
    // app grants what its record does not know yet, storeOwnsMore() asks again on the next start
    (err) => console.warn('[VOID RUNNERS] quiet restore failed:', err && err.message ? err.message : err),
  );
}

boot()
  .catch((err) => {
    reportError(err, 'boot');
    if (!profile) profile = fallbackProfile();
    if (!world && scene !== 'menu') {
      try {
        startRun();
      } catch (err2) {
        reportError(err2, 'boot fallback');
      }
    }
  })
  .finally(() => {
    loop.start();
    window.__vrBooted = true;
    registerWorker(); // stage 4: idle registration (never before the first frame)
  });
