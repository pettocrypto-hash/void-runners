// UI layer facade (ARCHITECTURE §8 + §13.5): DOM overlays above the canvas.
//
//   const ui = createUI(document.getElementById('ui'), { onPause, config? });
//   ui.hud.show(); ui.hud.hide(); ui.hud.update(world);            // every frame, cheap
//   ui.showLevelUp(choices, { onPick(index), rerolls, onReroll, title? });  ui.hideLevelUp();
//   ui.showResults(summary, { onRestart, onMenu?, notes?, reward?, explainDeath? });  ui.hideResults();
//   ui.showPause(settings, { onResume, onRestart, onQuit?, onSetting(key, value), onDebug? });  ui.hidePause();
//   ui.showMenu(model, { onStart, onShop, onCharacter(id), onZone(index), onSettings, onBuyCharacter(id) });
//   ui.updateMenu(model);  ui.hideMenu();
//   ui.showShop(model, { onBuy(kind, id), onSelectCharacter(id), onClose });  ui.updateShop(model);  ui.hideShop();
//   ui.showSettings(settings, { onSetting(key, value), onClose, onDebug? });  ui.hideSettings();
//   ui.showPortal(model, { onExtract, onContinue });  ui.hidePortal();
//   ui.showPact(model /* models.normPact */, { onPick(id), onNone }) → opened;  ui.hidePact();   (2.3 D, the abyss)
//   ui.showBossBanner(name, kind, title?);                           // non-blocking, ~2.2 s
//   ui.showHint(id, text, { kind: 'drag' | 'arrow' });  ui.hideHint(id);
//   ui.toast(text, kind);   // 'info' | 'good' | 'warn' | 'epic'
//   ui.isBlocking() → boolean;  ui.isOpen(name) → boolean;  ui.back() → boolean
// Stage 3 (ARCHITECTURE §14.7):
//   ui.showMenu(model, { …, onDaily, onMissions, onLogin, onPass, onCollection, onAchievements, onMining, onOffer });
//   ui.showDaily(model, { onPlay, onClose });  ui.updateDaily(model);  ui.hideDaily();
//   ui.showMissions(model, { onSwap(index), onClose });  ui.updateMissions(model);  ui.hideMissions();
//   ui.showLogin(status, { onClaim, onClose });  ui.updateLogin(status);  ui.hideLogin();
//   ui.showCollection(view, { onClose });  ui.hideCollection();
//   ui.showMastery(view /* views.masteryModel */, { onClose, focus? });  ui.hideMastery();   (2.1, menu onMastery(id))
//   ui.showRelics(view /* views.relicsModel */, { onPick(id | null), onClose });  ui.hideRelics();   (2.2, menu onRelic)
//   ui.showAchievements(list, { onClose });  ui.hideAchievements();
//   ui.showPass(view, { onClaim(tier?, track?), onBuyPremium, onClose });  ui.updatePass(view);  ui.hidePass();
//   ui.showOffer(product, { onBuy, onClose });  ui.hideOffer();
//   ui.showUpdate({ version, current, forced }, { onUpdate, onLater, onClose });  ui.hideUpdate();   (2.2, app only)
//   ui.showRevive({ seconds, noAds, hpPct?, demo? }, { onAccept, onDecline });  ui.hideRevive();  ui.holdRevive(on);
//   ui.showResults(summary, { …, reward, onDouble?, doubleAvailable?, noAds? });  ui.updateResults(reward);
//   ui.showLevelUp(choices, { …, onAdReroll?, adRerollsLeft?, noAds? });
//   ui.showShop(model, { …, onSelectSkin(id), onBuyProduct(id), tab });
//   ui.showSettings(settings, { …, profileName, onName(name), noAds, onRestore });
// Stage 4 (ARCHITECTURE §15):
//   createUI(root, { onPause, config, onSfx(name, arg) })   // UI sounds, see ui/sfx.js for the names
//   ui.showEvolution({ id, from, to, color });              // "EVOLUTION!" banner, non-blocking, queued
//   ui.hud.setDailyScore(n | null);                          // "★ 12.345" under the timer (daily only)
//   ui.showSettings(settings, { …, fullscreen: null | boolean })  // "Vollbild" row → onSetting('fullscreen', on)
//   ui.showPause(settings, { …, dailyBest })                 // "Bestwert heute 23.456"
//   passView.theme / passView.repeat (pass header), shopModel.overclock (KERNBOOST card → onBuy('overclock'))
//
// The root keeps pointer-events: none; only screens and the pause button take input.
// Screens close themselves when their action fires (pick, WEITER, NOCHMAL, START, ZURÜCK …) and
// then call the callback, so a callback that also calls hide*() is harmless. While a screen is
// open, only the topmost one gets keys (1/2/3/R, Enter/Space, Escape, ←/→); everything else
// passes through. Stack (top first): update · offer · login · settings · shop | pass | daily | missions |
// collection | mastery | relics | achievements · pause · portal · pact · revive · results · level-up · menu.
// Toasts wait while a screen other than the menu is open (hidden by CSS, timers held) and show
// afterwards; the results screen, NEUSTART and RUN AUFGEBEN drop them, so nothing carries over.

import { createHud } from './hud.js';
import { createHints } from './hints.js';
import { createToasts } from './toasts.js';
import { createBanner } from './banner.js';
import { createLevelUp } from './screens/levelup.js';
import { createPause } from './screens/pause.js';
import { createResults } from './screens/results.js';
import { createMenu } from './screens/menu.js';
import { createShop } from './screens/shop.js';
import { createSettings } from './screens/settings.js';
import { createPortal } from './screens/portal.js';
import { createPact } from './screens/pact.js';
import { createDaily } from './screens/daily.js';
import { createMissions } from './screens/missions.js';
import { createLogin } from './screens/login.js';
import { createCollection } from './screens/collection.js';
import { createMastery } from './screens/mastery.js';
import { createRelics } from './screens/relics.js';
import { createAchievements } from './screens/achievements.js';
import { createRanking } from './screens/ranking.js';
import { createPass } from './screens/pass.js';
import { createOffer } from './screens/offer.js';
import { createUpdate } from './screens/update.js';
import { createRevive } from './screens/revive.js';
import { applyTheme, loadConfig, setConfig } from './data.js';
import { h } from './dom.js';
import { createSfx } from './sfx.js';

export { icon } from './icons.js';

// Font warm-up: every (family, weight, style) the HUD and the screens use (a <b> inside
// 600–800 text resolves to 900 via `bolder`), each with the special glyphs. The node is laid
// out once at boot (main.js forces a layout before loop.start()), so the first level-up /
// results / pause screen no longer instantiates font faces inside its own layout (a one-time
// stall of ~60–75 ms at 4x CPU throttle). It stays for the session: invisible (CSS
// .vr-font-warm), never dirtied or painted, and it keeps the faces in the font cache. A glyph sample,
// not a text (the same in every language): the umlauts are escapes, so the language check
// (tools/i18n-scan.mjs) does not take it for German.
const FONT_WARM_TEXT = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ abcdefghijklmnopqrstuvwxyz 0123456789 \u00C4\u00D6\u00DC\u00E4\u00F6\u00FC\u00DF → × ★ · – … ’ % + - ‹ ›';
const FONT_WARM_HTML = [
  ['var(--vr-font-head)', 600, 'normal'],
  ['var(--vr-font-head)', 700, 'normal'],
  ['var(--vr-font-head)', 800, 'normal'],
  ['var(--vr-font-head)', 900, 'normal'],
  ['var(--vr-font-head)', 800, 'italic'],
  ['var(--vr-font-head)', 900, 'italic'],
  ['inherit', 400, 'normal'],
  ['inherit', 600, 'normal'],
  ['inherit', 700, 'normal'],
  ['inherit', 800, 'normal'],
  ['inherit', 900, 'normal'],
]
  .map(
    ([family, weight, style]) =>
      `<span style="font-family:${family};font-weight:${weight};font-style:${style}">${FONT_WARM_TEXT}</span>`,
  )
  .join('');

/**
 * @param {HTMLElement} root  overlay element covering the game canvas (#ui)
 * @param {{ onPause?: () => void, config?: object|null, onSfx?: (name: string, arg?: number) => void }} [options]
 *        config: pass CONFIG (or null) to skip the lazy import of src/config.js
 *        onSfx: UI sounds (stage 4) – one call per interaction, see ui/sfx.js
 */
export function createUI(root, options) {
  if (!root || typeof root.appendChild !== 'function') {
    throw new TypeError('createUI(root): root element required');
  }
  const opts = options && typeof options === 'object' ? options : {};
  root.classList.add('vr-ui');
  const sfx = createSfx(() => opts.onSfx);

  if ('config' in opts) {
    setConfig(opts.config);
    applyTheme(root);
  } else {
    loadConfig().then(() => applyTheme(root));
  }

  const layers = {
    hud: h('div', 'vr-layer vr-layer-hud'),
    hints: h('div', 'vr-layer vr-layer-hints'),
    banner: h('div', 'vr-layer vr-layer-banner'),
    screens: h('div', 'vr-layer vr-layer-screens'),
    toasts: h('div', 'vr-layer vr-layer-toasts'),
    fontWarm: h('div', 'vr-font-warm', FONT_WARM_HTML),
  };
  layers.fontWarm.setAttribute('aria-hidden', 'true');
  for (const key in layers) root.appendChild(layers[key]);

  let lastWorld = null;
  // 2.0 Phase 6: the last MenuModel / ShopModel the UI got (never mutated) and the zones runs opened
  // since that MenuModel – the results screen names the next goal from them (models.runGoal)
  const seen = { menu: null, shop: null, zonesOpened: new Set() };
  let blocking = false;
  let held = false;
  let menuOpen = false;
  let covered = 0;

  const ctx = {
    getWorld: () => lastWorld,
    changed: syncBlocking,
    toast: (text, kind, o) => toasts.toast(text, kind, o), // a screen explains a tap (called after setup)
    sfx: sfx.play, // stage 4: one UI sound per interaction (ui/sfx.js)
    tick: sfx.count, // count-up tick (throttled)
    dailyScore: () => hud.dailyScore(), // the pause screen repeats the daily score
    models: () => seen,
  };

  const hud = createHud(layers.hud, {
    onPause() {
      if (isBlocking() || typeof opts.onPause !== 'function') return;
      sfx.play('open');
      opts.onPause();
    },
    // 2.0 Phase 5: an ability button (id 1…3); main.js hands it to the next simulation step
    onAbility(id) {
      if (isBlocking() || typeof opts.onAbility !== 'function') return;
      opts.onAbility(id);
    },
    sfx: sfx.play,
  });
  const hints = createHints(layers.hints);
  const toasts = createToasts(layers.toasts);
  const banner = createBanner(layers.banner);
  const menu = createMenu(layers.screens, ctx);
  const levelUp = createLevelUp(layers.screens, ctx);
  const results = createResults(layers.screens, ctx);
  const portal = createPortal(layers.screens, ctx);
  const pact = createPact(layers.screens, ctx); // 2.3 D: DER ABGRUND's pact after a warden
  const pause = createPause(layers.screens, ctx);
  const shop = createShop(layers.screens, ctx);
  const settings = createSettings(layers.screens, ctx);
  // stage 3
  const revive = createRevive(layers.screens, ctx);
  const daily = createDaily(layers.screens, ctx);
  const missions = createMissions(layers.screens, ctx);
  const collection = createCollection(layers.screens, ctx);
  const mastery = createMastery(layers.screens, ctx); // 2.1
  const relics = createRelics(layers.screens, ctx); // 2.2: the relic picker behind the menu's RELIKT field
  const achievements = createAchievements(layers.screens, ctx);
  const ranking = createRanking(layers.screens, ctx); // 2.0 global leaderboard
  const pass = createPass(layers.screens, ctx);
  const login = createLogin(layers.screens, ctx);
  const offer = createOffer(layers.screens, ctx);
  const update = createUpdate(layers.screens, ctx); // 2.2: Google Play's update prompt (app only)
  const sheets = [pass, daily, missions, collection, mastery, relics, achievements, ranking]; // opaque hub screens (like the shop)
  // topmost first
  const keyOrder = [update, offer, login, settings, shop, ...sheets, pause, portal, pact, revive, results, levelUp, menu];
  const byName = {
    settings,
    shop,
    pause,
    portal,
    pact,
    results,
    levelup: levelUp,
    levelUp,
    menu,
    revive,
    daily,
    missions,
    collection,
    mastery,
    relics,
    achievements,
    ranking,
    pass,
    login,
    offer,
    update,
  };
  const overlays = [levelUp, results, pause, portal, pact, shop, settings, revive, ...sheets, login, offer, update];

  /** A screen other than the menu is open: toasts wait, the menu pauses its animations. */
  function overlayOpen() {
    for (let i = 0; i < overlays.length; i++) if (overlays[i].isOpen()) return true;
    return false;
  }

  const sheetOpen = () => shop.isOpen() || sheets.some((s) => s.isOpen());

  function isBlocking() {
    return menu.isOpen() || overlayOpen();
  }

  function syncBlocking() {
    const over = overlayOpen();
    const b = over || menu.isOpen();
    if (b !== blocking) {
      blocking = b;
      root.classList.toggle('vr-blocking', b);
      banner.setHeld(b); // an evolution banner waits for (or pauses under) a blocking screen
    }
    if (over !== held) {
      held = over;
      root.classList.toggle('vr-toasts-held', over);
      toasts.hold(over); // the layer is faded out meanwhile (css: .vr-toasts-held .vr-layer-toasts)
    }
    const m = menu.isOpen();
    if (m !== menuOpen) {
      menuOpen = m;
      root.classList.toggle('vr-menu-open', m); // toasts move up below the menu's top bar
    }
    // 0 free · 1 covered by a dialog (settings, login, offer, update: menu dimmed behind) · 2 under an
    // opaque screen (shop, pass, daily, missions, collection, mastery, relics, achievements, ranking)
    const cov = !m ? 0 : sheetOpen() ? 2 : settings.isOpen() || login.isOpen() || offer.isOpen() || update.isOpen() ? 1 : 0;
    if (cov !== covered) {
      covered = cov;
      menu.setCovered(cov > 0, cov === 2);
    }
  }

  function onKeyDown(e) {
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
    const t = e.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
    for (let i = 0; i < keyOrder.length; i++) {
      const screen = keyOrder[i];
      if (!screen.isOpen()) continue;
      if (screen.onKey(e)) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
      return; // only the topmost open screen gets keys
    }
  }
  window.addEventListener('keydown', onKeyDown, true);

  /** A fresh MenuModel knows every zone opened so far. */
  function rememberMenu(model) {
    if (!model || typeof model !== 'object') return;
    seen.menu = model;
    seen.zonesOpened.clear();
  }

  /** Wraps a run-ending callback so the run's held toasts are dropped before it fires. */
  function dropToastsFirst(fn) {
    return typeof fn === 'function'
      ? (...args) => {
          toasts.clear(true);
          return fn(...args);
        }
      : fn;
  }

  return {
    root,
    hud: {
      show: hud.show,
      hide: hud.hide,
      update(world) {
        if (world) lastWorld = world;
        hud.update(world);
      },
      isVisible: hud.isVisible,
      setDailyScore: hud.setDailyScore, // stage 4: "★ 12.345" under the timer, null hides it
    },
    showLevelUp(choices, o) {
      levelUp.show(choices, o);
    },
    hideLevelUp() {
      levelUp.hide();
    },
    showResults(summary, o) {
      toasts.clear(); // the run is over: its toasts would only reappear in the next run
      banner.clear();
      const z = o && o.reward && typeof o.reward === 'object' ? Number(o.reward.zoneUnlocked) : NaN;
      if (o && o.reward && o.reward.zoneUnlocked != null && Number.isFinite(z)) seen.zonesOpened.add(z | 0);
      results.show(summary, o);
    },
    hideResults() {
      results.hide();
    },
    showPause(settingsValues, o) {
      const src = o && typeof o === 'object' ? o : {};
      // NEUSTART / RUN AUFGEBEN throw the run away: drop its held toasts before the layer fades back in.
      pause.show(settingsValues, { ...src, onRestart: dropToastsFirst(src.onRestart), onQuit: dropToastsFirst(src.onQuit) });
    },
    hidePause() {
      pause.hide();
    },
    showMenu(model, o) {
      banner.clear();
      rememberMenu(model);
      menu.show(model, o);
    },
    updateMenu(model) {
      rememberMenu(model);
      menu.update(model);
    },
    hideMenu() {
      menu.hide();
    },
    showShop(model, o) {
      if (model && typeof model === 'object') seen.shop = model;
      shop.show(model, o);
    },
    updateShop(model) {
      if (model && typeof model === 'object') seen.shop = model;
      shop.update(model);
    },
    hideShop() {
      shop.hide();
    },
    showSettings(settingsValues, o) {
      settings.show(settingsValues, o);
    },
    hideSettings() {
      settings.hide();
    },
    showPortal(model, o) {
      portal.show(model, o);
    },
    hidePortal() {
      portal.hide();
    },
    /** 2.3 D: the abyss's pact dialog – false when the model offers no pact (the caller declines then). */
    showPact(model, o) {
      return pact.show(model, o);
    },
    hidePact() {
      pact.hide();
    },
    showBossBanner(name, kind, title, kicker) {
      banner.show(name, kind, title, kicker);
    },
    /**
     * Stage 4: "EVOLUTION!" fusion banner (base weapon icon → evolved icon, both names, gold), ~2.2 s,
     * never blocks input. id = base weapon id (the evolve event's ref) or the evolution id; from / to /
     * color are optional (names and colours from CONFIG). Queues behind a boss banner, waits while a
     * blocking screen is open.
     */
    showEvolution(info) {
      banner.showEvolution(info);
    },
    // --- stage 3 ---
    updateResults(reward) {
      results.update(reward);
    },
    showRevive(state, o) {
      revive.show(state, o); // toasts and hints wait meanwhile, like under every blocking screen
    },
    hideRevive() {
      revive.hide();
    },
    /** 2.0: the focus is elsewhere – the offer's countdown stands still (main.js syncReviveHold). */
    holdRevive(on) {
      revive.hold(on);
    },
    showDaily(model, o) {
      daily.show(model, o);
    },
    updateDaily(model) {
      daily.update(model);
    },
    hideDaily() {
      daily.hide();
    },
    showMissions(model, o) {
      missions.show(model, o);
    },
    updateMissions(model) {
      missions.update(model);
    },
    hideMissions() {
      missions.hide();
    },
    showLogin(status, o) {
      login.show(status, o);
    },
    updateLogin(status) {
      login.update(status);
    },
    hideLogin() {
      login.hide();
    },
    showCollection(view, o) {
      collection.show(view, o);
    },
    hideCollection() {
      collection.hide();
    },
    /** 2.1: the mastery window (screens/mastery.js); o.focus = a runner id opens it on that runner. */
    showMastery(view, o) {
      mastery.show(view, o);
    },
    hideMastery() {
      mastery.hide();
    },
    /** 2.2: the relic picker (screens/relics.js); a pick closes it, then o.onPick(id | null) – onClose only for ZURÜCK / Back. */
    showRelics(view, o) {
      relics.show(view, o);
    },
    hideRelics() {
      relics.hide();
    },
    showAchievements(list, o) {
      achievements.show(list, o);
    },
    hideAchievements() {
      achievements.hide();
    },
    /** 2.0 global leaderboard (screens/ranking.js): registration or the list; re-sent while open it patches. */
    showRanking(model, o) {
      ranking.show(model, o);
    },
    hideRanking() {
      ranking.hide();
    },
    showPass(view, o) {
      pass.show(view, o);
    },
    updatePass(view) {
      pass.update(view);
    },
    hidePass() {
      pass.hide();
    },
    showOffer(product, o) {
      offer.show(product, o);
    },
    hideOffer() {
      offer.hide();
    },
    showUpdate(model, o) {
      update.show(model, o);
    },
    hideUpdate() {
      update.hide();
    },
    showHint(id, text, o) {
      // A top hint that arrives with a boss banner (portal hint + JÄGER at 2:00) waits behind it
      // (.vr-banner-on fades the top stack out), so its readable time starts after the banner.
      if (o && o.pos === 'top' && o.kind !== 'drag' && Number(o.duration) > 0 && banner.isShowing()) {
        o = { ...o, duration: Number(o.duration) + banner.remaining() };
      }
      hints.show(id, text, o);
    },
    hideHint(id) {
      hints.hide(id);
    },
    toast(text, kind, o) {
      return toasts.toast(text, kind, o);
    },
    isBlocking,
    /**
     * 'menu' | 'shop' | 'settings' | 'portal' | 'pact' | 'levelup' | 'results' | 'pause' | 'revive' |
     * 'daily' | 'missions' | 'login' | 'collection' | 'mastery' | 'relics' | 'achievements' | 'ranking' | 'pass' | 'offer' | 'update'
     */
    isOpen(name) {
      const s = byName[name];
      return !!(s && s.isOpen());
    },
    /**
     * Back gesture / key: closes the topmost menu-side screen (update, offer, login, settings, shop, pass,
     * daily, missions, collection, mastery, relics, achievements, ranking – its onClose fires). True if handled. The revive
     * offer is not closed here: main.js decides (hideRevive + decline).
     */
    back() {
      // 2.2: a forced update prompt takes the gesture and stays (update.back)
      for (const s of [update, offer, login, settings, shop, ...sheets]) if (s.isOpen()) return s.back();
      return false;
    },
    destroy() {
      window.removeEventListener('keydown', onKeyDown, true);
      levelUp.hide();
      results.hide();
      pause.hide();
      portal.hide();
      pact.hide();
      shop.hide();
      settings.hide();
      revive.hide();
      for (const s of sheets) s.hide();
      login.hide();
      offer.hide();
      update.hide();
      menu.hide();
      pause.destroy();
      banner.clear();
      toasts.clear(true);
      for (const key in layers) layers[key].remove();
      root.classList.remove('vr-ui', 'vr-blocking', 'vr-toasts-held', 'vr-menu-open', 'vr-banner-on');
    },
  };
}
