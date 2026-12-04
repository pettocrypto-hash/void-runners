// Scenes for the Google Play screenshots (tools/store-shots.mjs): the real game in the page, with a real,
// played save (tests/fixtures/saves/late.json – a 1.1.2 career migrated by 2.0 like on a phone). Each
// scene resolves when the picture is ready; store-shots takes it right after. Dev host only (__vr).
//   await import('/tools/store-scenes.js'); await storeScenes.tempest()
window.storeScenes = {
  // 2.0: true = every scene in "Ausrichtung: Querformat" (landscape checks and landscape store shots)
  landscape: new URLSearchParams(location.search).get('land') === '1',
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
  async ready() {
    for (let i = 0; i < 100 && !(window.__vrBooted && window.__vr); i++) await this.sleep(100);
    return window.__vr;
  },
  /** The played save (credits, skins, all four zones, Kernboost) instead of the fresh first start. */
  async loadSave(skin = 'stormrider', runner = '') {
    const vr = await this.ready();
    const fx = await fetch('/tests/fixtures/saves/late.json').then((r) => r.json());
    for (const [k, v] of Object.entries(fx.storage)) if (k !== 'voidrunners.pendingDeath') localStorage.setItem(k, v);
    vr.openMenu(); // syncs the profile from storage
    await this.sleep(300);
    const p = vr.profile();
    p.settings.showFps = false;
    // a 2.0 player: special abilities bought, a 2.0 skin worn, the first ION-STURM runs done
    p.abilities = { nova: 4, dash: 3, storm: 5 };
    // (2.1: the achievement skins of the landscape shots – none of them can be bought)
    for (const id of ['stormrider', 'ember', 'prismatic', 'worldbreaker', 'veteran', 'glitch', 'stormrunner', skin]) if (!p.cosmetics.owned.includes(id)) p.cosmetics.owned.push(id);
    p.cosmetics.selected = skin; // every picture its own skin
    p.zoneBest[3] = { time: 334.2, credits: 2214, cleared: true, extractions: 4, extractHeat: 6 };
    // … and what those runs put into the collection book (the ION-STURM horde, PHALANX, TEMPEST, the abilities)
    Object.assign(p.collection.enemies, { funke: 2480, weber: 912, phalanx: 7, boss4: 3 });
    Object.assign(p.collection.abilities, { nova: true, dash: true, storm: true });
    // the menu screens (ranking, collection) on the standard background – not the ION-STURM rain
    // (user request 02.12.2026); a run picks its zone in startRun anyway
    p.selected.zone = 0;
    if (runner) p.selected.character = runner; // 2.1: every run picture its own runner
    p.zonesUnlocked = Math.max(4, Number(p.zonesUnlocked) || 0); // ION-STURM is played (zoneBest[3] above)
    // 2.1: landscape is the game's default – every scene says which one it wants (the mark keeps the choice,
    // meta/profile.js settings.landscapeDefault)
    const orientation = this.landscape ? 'landscape' : 'portrait';
    p.settings.orientation = orientation;
    p.settings.landscapeDefault = true;
    vr.store.save(p);
    vr.openMenu();
    vr.setting('orientation', orientation);
    await this.sleep(400);
    return vr;
  },
  /** A run, strong build, the bot playing (and using its abilities), invulnerable. */
  /** levels: a natural build – the bot picks its cards (no "everything at max": a readable picture). */
  /** 2.1: runner = the runner of this picture; hold > 0 = the level stays at 1 + levels (holdLevel). */
  async run(zone, at, heat = 6, levels = 14, skin = 'stormrider', runner = '', hold = 0) {
    const vr = await this.loadSave(skin, runner);
    vr.startRun({ zoneIndex: zone, heat });
    await this.sleep(400);
    const c = vr.cheats;
    const w = vr.world();
    w.bot = { ...(w.bot || {}), abilities: true, extractAt: 0, extractFinal: false };
    c.toggleGod();
    const G = await import('/src/game/index.js');
    for (let i = 0; i < levels; i++) {
      c.levelUp(1);
      for (let k = 0; k < 5 && w.state === 'levelup'; k++) G.applyChoice(w, G.botChoose(w));
    }
    if (hold > 0) this.holdLevel(w, hold);
    c.skipTime(at);
    return vr;
  },
  /** 2.1: waits until no toast or banner is on the picture – the staged save earns achievements when it loads,
   *  and their toasts queue up across the menu. False = they never went away. */
  async quiet(maxMs = 40000) {
    const t0 = performance.now();
    let calm = 0;
    while (performance.now() - t0 < maxMs && calm < 5) {
      await this.sleep(200);
      const busy = [...document.querySelectorAll('.vr-evoban, .vr-toast, .vr-banner, .vr-bossban')].some((e) => e.offsetParent !== null && getComputedStyle(e).opacity !== '0');
      calm = busy ? 0 : calm + 1;
    }
    return calm >= 5;
  },
  /** 2.1 store shots: the level stays where the picture wants it – the XP bar rests at `frac`, no card opens
   *  (only in this throw-away page; the game itself is unchanged). */
  holdLevel(w, frac) {
    w.xpToNext = 1e9;
    w.xp = Math.floor(frac * 1e9);
  },
  /** Landscape: the boss of this name is on the picture, beside or above the runner (not on top of it). */
  bossInView(w, name, maxDx = 300, up = 105, down = 140, minDist = 70) {
    for (let i = 0; i < w.enemies.count; i++) {
      const e = w.enemies.items[i];
      const dx = e.x - w.player.x;
      const dy = e.y - w.player.y;
      if (e.alive && e.boss && w.bossBar && w.bossBar.name === name && Math.abs(dx) < maxDx && dy > -up && dy < down && Math.hypot(dx, dy) > minDist) return true;
    }
    return false;
  },
  /** 2.1 (landscape): an early run – level 3 in NEON-DISTRIKT, VEX in the achievement skin Störsignal. */
  async level3() {
    const vr = await this.run(0, 40, 3, 2, 'glitch', 'vex', 0.4);
    return this.frame(vr, (r) => r.level === 3 && r.enemies >= 18 && !r.boss, null, 90000);
  },
  /** 2.1 (landscape): the middle of a career – level 15 in SYNTH-WÜSTE, NOVA in the achievement skin Sturmläufer. */
  async level15() {
    const vr = await this.run(1, 150, 4, 14, 'stormrunner', 'nova', 0.65);
    return this.frame(vr, (r) => r.level === 15 && r.enemies >= 40 && !r.boss, null, 90000);
  },
  /** 2.1 (landscape): late – level 30 in ION-STURM against its boss TEMPEST, KRAIT in the achievement skin
   *  Weltenbrecher. */
  async level30() {
    const vr = await this.run(3, 296, 6, 29, 'worldbreaker', 'krait', 0.8);
    return this.frame(vr, (r, w) => r.level === 30 && r.boss && r.boss.name === 'TEMPEST' && r.time > 304 && r.enemies >= 20 && this.bossInView(w, 'TEMPEST'), null, 120000);
  },
  /** Waits for a busy, clean frame (no screen open) and optionally fires an ability just before. */
  async frame(vr, test, ability, maxMs = 60000) {
    const t0 = performance.now();
    while (performance.now() - t0 < maxMs) {
      await this.sleep(150);
      const w = vr.world();
      if (w && w.state === 'levelup') {
        const G = await import('/src/game/index.js');
        G.applyChoice(w, G.botChoose(w));
        continue;
      }
      const r = vr.report();
      const banner = [...document.querySelectorAll('.vr-evoban, .vr-toast, .vr-banner, .vr-bossban')].some((e) => e.offsetParent !== null && getComputedStyle(e).opacity !== '0');
      if (!banner && r.phase === 'play' && !r.overlay && !r.popup && r.state === 'playing' && test(r, w)) {
        if (ability) {
          const G = await import('/src/game/index.js');
          // wait until it can fire: a cooldown would leave the picture without its effect
          if (!G.abilityReady(w, ability)) continue;
          G.useAbility(w, ability);
          await this.sleep(ability === 'storm' ? 700 : 260);
        }
        return r;
      }
    }
    return 'timeout';
  },
  /** A boss of this name within `dist` units of the runner (so it is on the picture). */
  bossNear(w, name, dist) {
    for (let i = 0; i < w.enemies.count; i++) {
      const e = w.enemies.items[i];
      if (e.alive && e.boss && w.bossBar && w.bossBar.name === name && Math.hypot(e.x - w.player.x, e.y - w.player.y) < dist) return true;
    }
    return false;
  },
  /** The boss of this name stands above the runner, roughly in the middle of the picture (maxDx: how far off the
   *  middle it may be – the 9:16 picture is 400 units wide; near/far: how far above the runner). */
  bossAbove(w, name, maxDx = 95, near = 90, far = 300) {
    for (let i = 0; i < w.enemies.count; i++) {
      const e = w.enemies.items[i];
      const dx = e.x - w.player.x;
      const dy = e.y - w.player.y;
      if (e.alive && e.boss && w.bossBar && w.bossBar.name === name && Math.abs(dx) < maxDx && dy < -near && dy > -far) return true;
    }
    return false;
  },
  async tempest() {
    const vr = await this.run(3, 296, 6, 14, 'stormrider');
    return this.frame(vr, (r, w) => r.boss && r.boss.name === 'TEMPEST' && r.time > 306 && w.hazards.count >= 3 && r.enemies >= 20 && this.bossAbove(w, 'TEMPEST'), null, 120000);
  },
  async horde() {
    const vr = await this.run(1, 160, 8, 18, 'prismatic');
    // the VOID STORM fires for the picture: the bot keeps its hands off the abilities here (it used the storm
    // itself once, and the shot came out without the vortex)
    vr.world().bot.abilities = false;
    return this.frame(vr, (r) => r.enemies >= 60 && !r.boss, 'storm');
  },
  async phalanx() {
    const vr = await this.run(0, 236, 5, 14, 'ember');
    // the jump over 2:00 skipped the JÄGER – the mini-boss at 4:00 is PHALANX (they take turns)
    vr.world().bossState.miniCount = 1;
    return this.frame(vr, (r, w) => r.boss && r.boss.name === 'PHALANX' && r.time > 244 && r.enemies >= 25 && this.bossAbove(w, 'PHALANX'), null, 120000);
  },
  /** VOID-KERN: its zone boss VOID-HERZ at 5:00. It passes over the runner around 5:04 and then circles wide
   *  (often off the picture), so the shot takes it anywhere in the upper picture – early or on a later pass. */
  async core() {
    const vr = await this.run(2, 296, 7, 16, 'worldbreaker');
    // the boss bar shows the name in the game's language („VOID HEART“ in English) – TEMPEST and PHALANX
    // are the same in both languages
    const { t } = await import('/src/core/i18n.js');
    const boss = t('VOID-HERZ');
    return this.frame(vr, (r, w) => r.boss && r.boss.name === boss && r.time > 301 && r.enemies >= 20 && this.bossAbove(w, boss, 175, 60, 330), null, 120000);
  },
  /** The collection book on its enemies page: the horde, the mini-bosses and zone bosses the save has met. */
  async collection() {
    const vr = await this.loadSave();
    // 2.1: the achievement toasts of the staged save play out in the menu first (inside the book the check
    // never came to rest)
    if (!(await this.quiet())) return 'timeout';
    vr.openCollection();
    await this.sleep(800);
    const tab = document.querySelector('.vr-cb-tab[data-tab="enemies"]');
    if (tab) tab.click();
    await this.sleep(1200);
    return tab ? 'collection' : 'no enemies tab';
  },
  /** The scene behind the feature graphic (store/feature.html): another ION-STURM run with its own seed
   *  and skin than screenshot 1, TEMPEST above the runner, without the HUD (the logo sits on the left). */
  async feature() {
    const vr = await this.run(3, 296, 6, 14, 'aurora');
    // no damage numbers over the logo side: this capture drops the 'hit' events the numbers come from
    // (only in this throw-away page – the game itself is unchanged)
    // and no VOID STORM from the bot: it pulls the horde into one white-flashing clump
    vr.world().bot.abilities = false;
    const ev = vr.world().events;
    const emit = ev.emit;
    ev.emit = function (type, ...rest) {
      if (type === 'hit') return undefined;
      return emit.call(this, type, ...rest);
    };
    const r = await this.frame(vr, (q, w) => q.boss && q.boss.name === 'TEMPEST' && q.time > 306 && w.hazards.count >= 2 && q.enemies >= 20 && this.bossAbove(w, 'TEMPEST'), null, 120000);
    for (const e of document.querySelectorAll('.vr-hud, .vr-abil')) e.style.visibility = 'hidden';
    await this.sleep(80);
    return r;
  },
  async menu() {
    const vr = await this.loadSave('stormrider', 'krait');
    // 2.1: the mastery badges of a career like this one (a save from before 2.1 starts with the small seed only)
    const p = vr.profile();
    if (p.mastery && p.mastery.runners) Object.assign(p.mastery.runners, { vex: 5200, nova: 1900, krait: 3300 });
    vr.store.save(p);
    vr.openMenu();
    await this.sleep(1200);
    return (await this.quiet()) ? 'menu' : 'timeout';
  },
  async levelup() {
    const vr = await this.loadSave();
    vr.startRun({ zoneIndex: 3, heat: 4 });
    await this.sleep(400);
    const w = vr.world();
    w.bot = { ...(w.bot || {}), abilities: true };
    vr.cheats.toggleGod();
    vr.cheats.skipTime(70);
    await this.sleep(6000); // the field fills up behind the cards
    vr.cheats.levelUp(1);
    await this.sleep(1600);
    return vr.world().state;
  },
  async spezial() {
    const vr = await this.loadSave();
    vr.openShop('spezial');
    await this.sleep(1200);
    return 'shop';
  },
  /** The online list (the local board: tools/lb-dev-server.mjs 8787 --seed 120): the save registers its
   *  name like a player does, one played VOID-KERN run goes up, the list shows it among the others. */
  async ranking() {
    await this.loadSave();
    await this.sleep(1500);
    const tile = document.querySelector('[data-hub="ranking"]');
    if (!tile) return 'no ranking tile (start the page with ?lb=http://localhost:8787)';
    tile.click();
    await this.sleep(600);
    const input = document.querySelector('#vr-rk-name');
    if (input) {
      input.value = 'VoidVeteran';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      let ok = null;
      for (let i = 0; i < 40 && !(ok && !ok.disabled); i++) {
        await this.sleep(150);
        ok = document.querySelector('[data-act="register"]');
      }
      if (!ok || ok.disabled) return 'name check failed';
      ok.click();
      for (let i = 0; i < 40 && !document.querySelector('.vr-rk-tab'); i++) await this.sleep(150);
    }
    // a played run (checked by the board like any other): rank 3 among the sample players
    const OB = await import('/src/services/online-board.js');
    const R = await import('/src/meta/ranking.js');
    const board = OB.createOnlineBoard({ endpoint: new URLSearchParams(location.search).get('lb'), backend: localStorage, timeoutMs: 5000 });
    const r = { runId: 'store-' + Date.now().toString(36), version: window.__vr.report().version || '2.0.0', endedAt: Date.now(), time: 420, kills: 4100, level: 43, miniBossKills: 3, bossKilled: true, extracted: true, zoneIndex: 2, characterId: 'krait', heat: 6, daily: false, day: null };
    r.score = R.runScore(r);
    board.enqueue(r);
    await board.flush();
    await this.sleep(400);
    const refresh = document.querySelector('[data-act="refresh"]');
    if (refresh) refresh.click();
    // the list answers, the welcome toast fades
    for (let i = 0; i < 60; i++) {
      await this.sleep(150);
      const toast = [...document.querySelectorAll('.vr-toast')].some((e) => e.offsetParent !== null && getComputedStyle(e).opacity !== '0');
      if (!toast && i > 20) break;
    }
    await this.sleep(600);
    return 'ranking';
  },
};
