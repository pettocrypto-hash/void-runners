// Debug overlay (?debug=1): FPS, frame/sim ms, entity counts and a cheat panel
// (buttons + keys: G god, L level-up, K kill all, T +30 s, B bot, H heal, M max weapons;
// stage 2: O open portal, X zone boss, J mini-boss (JÄGER), U chest, C +1000 credits to the profile;
// stage 3: D +1 day, N +8 h (debug time shift), P +500 pass XP;
// stage 4: E evolve every weapon (evolution highlight), Q combo to the next milestone, V every shop
// upgrade on max – unlocks „Kernboost"); 2.2: Z the app's update prompt with a test answer, I a test relic
// for the next runs (none, each relic in turn, off), F a test week for the WOCHE tab (each later week of the plan
// in turn, off); 2.2 A: 0 DER ABGRUND – in an abyss run one depth further (a test run from then on: never online), in
// the menu „Abgrund offen (Test)" on / off (never saved).
// While enabled it also lists runtime errors on screen. Independently of debug mode it can show
// a minimal FPS counter (player setting "showFps").
//
// Release safety (ARCHITECTURE.md §14.1): cheats exist only on development hosts. With
// allowCheats === false (any other host) the overlay is the read-only performance display (FPS,
// frame / sim / peak ms): no panel, no keys, no world details, nothing that changes the save.
//
//   const debug = createDebug(document.getElementById('debug'), {
//     loop, cheats, getWorld: () => world, getParticles: () => fx.particleCount,
//     isBot: () => botEnabled, onToggleBot: () => { ... },
//     onAddCredits: (n) => boolean,     // C: credits to the saved profile (works in the menu too)
//     allowCheats = true,               // false: performance overlay only (release hosts)
//     onTimeShift: (ms) => string|false,// D / N: debug clock (+1 day / +8 h); returns the toast text
//     onPassXp: (n) => string|false,    // P: pass XP; returns the toast text
//     inRun: () => boolean,             // D / N / P keys stay with the game during a run (D = WASD
//                                       // right, P = pause); their buttons work everywhere
//     onCombo: (n?) => string|false,    // Q: live combo to the next milestone; returns the toast text
//     onMaxUpgrades: () => string|false,// V: every shop upgrade on max (profile); returns the toast text
//     onUpdatePrompt: () => string|false,// Z (2.2): the app's update prompt with a test answer, Z again: forced, then closed
//     onRelic: () => string|false,      // I (2.2): a test relic for the next runs (menu only; never saved); returns the toast text
//     onTestWeek: () => string|false,   // F (2.2 C): a test week for the WOCHE tab (menu only; never saved); returns the toast text
//     onAbyss: () => string|false,      // 0 (2.2 A): +1 depth in an abyss run, else (menu) the test unlock of the abyss
//                                       // on / off (never saved); returns the toast text
//     getLog: () => string,             // LOG button (outside a run, also on release hosts): the
//                                       // lifecycle diagnosis as text, with KOPIEREN (clipboard)
//   });
//   debug.setEnabled(true); debug.update(world, dt, ui.isBlocking()) once per frame;
//   debug.showError(msg)

import { clearTimer, setTimer } from '../core/timers.js';

const STATS_INTERVAL = 0.25; // s between text refreshes (DOM writes are not free)
const MAX_ERRORS = 6;
const DAY_MS = 86400000;
const HOUR_MS = 3600000;

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}

const fmt1 = (v) => (Number.isFinite(v) ? v.toFixed(1) : '-');

export function createDebug(root, opts = {}) {
  const loop = opts.loop;
  const allowCheats = opts.allowCheats !== false;
  const cheats = allowCheats ? opts.cheats || {} : {};
  const getWorld = opts.getWorld || (() => null);
  const getParticles = opts.getParticles || (() => 0);
  const isBot = opts.isBot || (() => false);
  const onToggleBot = opts.onToggleBot || (() => false);
  const onAddCredits = opts.onAddCredits || (() => false);
  const onTimeShift = opts.onTimeShift || (() => false);
  const onPassXp = opts.onPassXp || (() => false);
  const inRun = opts.inRun || (() => false);
  const onCombo = opts.onCombo || (() => false);
  const onMaxUpgrades = opts.onMaxUpgrades || (() => false);
  const onUpdatePrompt = opts.onUpdatePrompt || (() => false);
  const onRelic = opts.onRelic || (() => false);
  const onTestWeek = opts.onTestWeek || (() => false);
  const onAbyss = opts.onAbyss || (() => false);
  const getLog = typeof opts.getLog === 'function' ? opts.getLog : null;

  let enabled = false;
  let showFps = false;
  let blocked = false;
  let acc = STATS_INTERVAL;
  let toastTimer = 0;
  let lastText = '';

  root.textContent = '';
  root.classList.toggle('perf-only', !allowCheats);
  const stats = el('div', 'dbg-stats');
  const fpsOnly = el('div', 'dbg-fps');
  const panel = el('div', 'dbg-panel');
  const errors = el('div', 'dbg-errors');
  const toast = el('div', 'dbg-toast');
  root.append(stats, fpsOnly, panel, errors, toast);

  // Lifecycle diagnosis (phase 1 of 2.0): a LOG button while no run is on screen – it never sits in
  // the thumb's way – opens the text of opts.getLog(); KOPIEREN puts it on the clipboard.
  const logBtn = el('button', 'dbg-btn dbg-log-btn', 'LOG');
  logBtn.type = 'button';
  const logBox = el('div', 'dbg-log');
  const logText = el('pre', 'dbg-log-text');
  const logCopy = el('button', 'dbg-btn', 'KOPIEREN');
  const logClose = el('button', 'dbg-btn', 'SCHLIESSEN');
  logCopy.type = 'button';
  logClose.type = 'button';
  const logBar = el('div', 'dbg-log-bar');
  logBar.append(logCopy, logClose);
  logBox.append(logBar, logText);
  logBox.hidden = true;
  logBtn.hidden = true;
  if (getLog) root.append(logBtn, logBox);

  function readLog() {
    try {
      return String(getLog());
    } catch (err) {
      return 'Protokoll nicht lesbar: ' + (err && err.message ? err.message : err);
    }
  }

  function copyLog() {
    const text = logText.textContent;
    const fallback = () => {
      // no clipboard API (old WebView, no permission): select the text so it can be copied by hand
      try {
        const r = document.createRange();
        r.selectNodeContents(logText);
        const sel = window.getSelection();
        sel.removeAllRanges();
        sel.addRange(r);
        say(document.execCommand('copy') ? 'Kopiert' : 'Markiert – bitte kopieren');
      } catch {
        say('Bitte Text markieren und kopieren');
      }
    };
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      navigator.clipboard.writeText(text).then(() => say('Kopiert'), fallback);
    } else fallback();
  }

  logBtn.addEventListener('click', (e) => {
    e.preventDefault();
    logText.textContent = readLog();
    logBox.hidden = false;
  });
  logCopy.addEventListener('click', (e) => {
    e.preventDefault();
    copyLog();
  });
  logClose.addEventListener('click', (e) => {
    e.preventDefault();
    logBox.hidden = true;
  });

  function call(name, ...args) {
    const world = getWorld();
    const fn = cheats[name];
    if (typeof fn !== 'function') {
      say(`${name}: nicht verfügbar`);
      return undefined;
    }
    if (!world) {
      say('Kein Run aktiv');
      return undefined;
    }
    try {
      const v = fn(world, ...args);
      return v === undefined ? true : v; // undefined = the cheat did not run
    } catch (err) {
      showError(`Cheat ${name}: ${err && err.message ? err.message : err}`);
      return undefined;
    }
  }

  function say(text) {
    toast.textContent = text;
    toast.classList.add('show');
    clearTimer(toastTimer);
    toastTimer = setTimer(() => toast.classList.remove('show'), 1100);
  }

  /** Toast for a cheat result: undefined = already reported by call(), false / null = refused. */
  function report(result, okText, failText) {
    if (result === undefined) return;
    say(result === false || result === null ? failText : okText);
  }

  /** Toast for a profile action that returns its own text (false / null = refused). */
  function sayResult(result, failText) {
    say(typeof result === 'string' && result ? result : result ? 'OK' : failText);
  }

  // [key label, button label, action, keyOutsideRunOnly]
  const actions = allowCheats
    ? {
        KeyG: ['G', 'Gott', () => {
          const r = call('toggleGod');
          if (r !== undefined) say(r ? 'Gott-Modus an' : 'Gott-Modus aus');
        }],
        KeyL: ['L', 'Lvl+', () => report(call('levelUp', 1), 'Level-up', 'Kein Level-up möglich')],
        KeyK: ['K', 'Töten', () => report(call('killAll'), 'Alle Gegner getötet', 'Nichts zu töten')],
        KeyT: ['T', '+30s', () => report(call('skipTime', 30), '+30 Sekunden', 'Zeitsprung nicht möglich')],
        KeyB: ['B', 'Bot', () => say(onToggleBot() ? 'Bot an' : 'Bot aus')],
        KeyH: ['H', 'Heilen', () => report(call('heal'), 'Geheilt', 'Heilen nicht möglich')],
        KeyM: ['M', 'Max', () => report(call('maxWeapons'), 'Waffen maximiert', 'Nicht möglich')],
        // stage 2
        KeyO: ['O', 'Portal', () => report(call('openPortal'), 'Portal geöffnet', 'Kein Portal möglich')],
        KeyX: ['X', 'Boss', () => report(call('spawnBoss', 'zone'), 'Zonen-Boss', 'Kein Boss möglich')],
        KeyJ: ['J', 'Jäger', () => report(call('spawnBoss', 'mini'), 'Mini-Boss', 'Kein Boss möglich')],
        KeyU: ['U', 'Truhe', () => report(call('giveChest'), 'Truhe', 'Keine Truhe möglich')],
        KeyC: ['C', '+1000', () => say(onAddCredits(1000) ? '+1000 Credits (Profil)' : 'Kein Profil')],
        // 2.0.1 (the user's phone test): Kernboost 0 … 25 costs 4.255.800 – level by level without test purchases
        KeyY: ['Y', '+1 Mio', () => say(onAddCredits(1000000) ? '+1.000.000 Credits (Profil)' : 'Kein Profil')],
        // stage 3: debug clock and pass XP (profile changes – development hosts only)
        KeyD: ['D', '+1 Tag', () => sayResult(onTimeShift(DAY_MS), 'Kein Profil'), true],
        KeyN: ['N', '+8 h', () => sayResult(onTimeShift(8 * HOUR_MS), 'Kein Profil'), true],
        KeyP: ['P', '+500 XP', () => sayResult(onPassXp(500), 'Kein Pass'), true],
        // stage 4: highlights and the Kernboost credit sink (V: every upgrade at max unlocks it)
        KeyE: ['E', 'Evo', () => report(call('evolveAll'), 'Evolution!', 'Keine Evolution möglich')],
        KeyQ: ['Q', 'Combo', () => sayResult(onCombo(), 'Kein Run aktiv')],
        KeyV: ['V', 'Upg max', () => sayResult(onMaxUpgrades(), 'Kein Profil')],
        // 2.2: the app's update prompt with a test answer – Z again: the forced one, then closed
        KeyZ: ['Z', 'Update', () => sayResult(onUpdatePrompt(), 'Nur im Menü'), true],
        // 2.2: a test relic for the next runs, unlocked or not – I again: the next relic, at the end off
        KeyI: ['I', 'Relikt', () => sayResult(onRelic(), 'Nur im Menü'), true],
        // 2.2 C: a test week for the WOCHE tab (the DEV app's phone test of every mutator) – F again: the next week,
        // at the end off. F, not a letter of WASD: those move the runner on a keyboard
        KeyF: ['F', 'Test-Woche', () => sayResult(onTestWeek(), 'Nur im Menü'), true],
        // 2.2 A: DER ABGRUND – in an abyss run one depth further (the run is a test run from then on: never online), in
        // the menu „Abgrund offen (Test)" on / off (never saved). A digit: every letter is taken (WASD, R, the keys above)
        Digit0: ['0', 'Abgrund', () => sayResult(onAbyss(), 'Nur im Abgrund-Run oder im Menü')],
      }
    : {};

  for (const code in actions) {
    const [key, label, run] = actions[code];
    const b = el('button', 'dbg-btn');
    b.type = 'button';
    b.append(el('b', '', key), document.createTextNode(` ${label}`));
    b.title = `${label} (${key})`;
    b.addEventListener('click', (e) => {
      e.preventDefault();
      run();
    });
    panel.append(b);
  }

  function onKey(e) {
    if (!enabled || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    const t = e.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
    const a = actions[e.code];
    if (!a) return;
    if (a[3] && inRun()) return; // D = WASD right, P = pause while a run is on screen
    e.preventDefault();
    a[2]();
  }
  if (allowCheats) window.addEventListener('keydown', onKey);

  function refreshVisibility() {
    root.hidden = !(enabled || showFps);
    root.classList.toggle('on', enabled);
    stats.hidden = !enabled;
    panel.hidden = !enabled || !allowCheats;
    errors.hidden = !enabled || errors.childElementCount === 0;
    fpsOnly.hidden = enabled || !showFps;
    if (!enabled) logBox.hidden = true;
    logBtn.hidden = !enabled || !getLog || inRun();
    lastText = '';
    acc = STATS_INTERVAL;
  }

  function setEnabled(on) {
    enabled = !!on;
    refreshVisibility();
  }

  function setShowFps(on) {
    showFps = !!on;
    refreshVisibility();
  }

  function showError(msg) {
    if (!allowCheats) return; // release hosts: performance display only (errors go to the console)
    const line = el('div', 'dbg-error', String(msg).slice(0, 400));
    errors.append(line);
    while (errors.childElementCount > MAX_ERRORS) errors.firstChild.remove();
    errors.hidden = !enabled;
  }

  /** While a UI screen (level-up, pause, results) is open the overlay steps back. */
  function setBlocked(on) {
    const b = !!on;
    if (b === blocked) return;
    blocked = b;
    root.classList.toggle('blocked', b);
  }

  function update(world, dt, uiBlocking) {
    setBlocked(uiBlocking);
    if (!enabled && !showFps) return;
    if (enabled && getLog) {
      const hide = inRun(); // never in the thumb's way during a run
      if (logBtn.hidden !== hide) logBtn.hidden = hide;
      if (hide && !logBox.hidden) logBox.hidden = true;
    }
    acc += dt > 0 ? dt : 0.016;
    if (acc < STATS_INTERVAL) return;
    acc = 0;
    const s = loop ? loop.stats : null;
    if (!enabled) {
      const t = s ? `${s.fps} FPS` : '';
      if (t !== lastText) fpsOnly.textContent = lastText = t;
      return;
    }
    let text = s
      ? `FPS ${s.fps}  frame ${fmt1(s.frameMs)} ms  sim ${fmt1(s.simMs)} ms  peak ${fmt1(s.peakMs)}`
      : 'FPS -';
    // Release hosts: performance only (no seed, no world internals).
    const w = allowCheats ? world || getWorld() : null;
    if (w) {
      const pc = (pool) => (pool && pool.count) || 0;
      text +=
        `\n${w.state}  t ${fmt1(w.time)} s  Lv ${w.level}  Kills ${w.kills}` +
        `  HP ${Math.ceil((w.player && w.player.hp) || 0)}/${Math.ceil((w.player && w.player.maxHp) || 0)}` +
        `\nE ${pc(w.enemies)}  B ${pc(w.bullets)}  EB ${pc(w.enemyBullets)}  P ${pc(w.pickups)}  FX ${getParticles()}` +
        `\nSeed ${w.seed}${w.daily ? '  DAILY' : ''}${w.debug && w.debug.god ? '  GOTT' : ''}${isBot() ? '  BOT' : ''}`;
      // 2.2 A: the abyss's depth, its depth boss and the test mark
      const ab = w.abyss;
      if (ab) text += `\nTiefe ${ab.depth | 0}  Uhr ${fmt1(ab.clock)} s${ab.gate > 0 ? '  WÄCHTER' : ''}${ab.dev ? '  TEST' : ''}`;
      // stage 2: heat, open portal (life / charge), boss bar
      const pt = w.portal;
      const bb = w.bossBar;
      if (w.heat > 0 || pt || bb) {
        text += `\nHeat ${w.heat | 0}`;
        if (pt) text += `  Portal ${pt.final ? 'final ' : ''}${fmt1(pt.life)} s  Ladung ${Math.round((pt.charge || 0) * 100)} %`;
        if (bb) text += `  ${bb.name} ${Math.ceil(bb.hp)}/${Math.ceil(bb.maxHp)} P${bb.phase | 0}`;
      }
    }
    if (text !== lastText) stats.textContent = lastText = text;
  }

  function destroy() {
    if (allowCheats) window.removeEventListener('keydown', onKey);
    clearTimer(toastTimer);
    root.textContent = '';
  }

  refreshVisibility();
  return {
    setEnabled,
    setShowFps,
    setBlocked,
    showError,
    update,
    destroy,
    /** Shows a short note in the overlay (e.g. the result of a profile cheat used via __vr). */
    say,
    get enabled() {
      return enabled;
    },
    get allowCheats() {
      return allowCheats;
    },
  };
}
