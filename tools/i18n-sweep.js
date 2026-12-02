// Language sweep (dev host only, like tools/store-scenes.js): opens every screen of the real game and
// collects the visible texts, so a run with ?lang=en can be searched for German words left over.
//   await import('/tools/i18n-sweep.js'); await i18nSweep.run()   → { screen: text, … }
// tools/browser-check.mjs runs it with --setup; tests/i18n.test.mjs keeps the dictionaries complete,
// this finds what a test cannot see (texts that only appear in the DOM).
window.i18nSweep = {
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
  text() {
    const ui = document.getElementById('ui');
    const parts = [];
    const walk = (el) => {
      if (!el || el.hidden) return;
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden') return;
      for (const n of el.childNodes) {
        if (n.nodeType === 3) {
          const s = n.textContent.trim();
          if (s) parts.push(s);
        } else if (n.nodeType === 1) {
          for (const a of ['aria-label', 'title', 'placeholder']) if (n.getAttribute(a)) parts.push(n.getAttribute(a));
          walk(n);
        }
      }
    };
    walk(ui);
    return parts.join(' | ');
  },
  async run() {
    await import('/tools/store-scenes.js');
    const S = window.storeScenes;
    const vr = await S.loadSave('stormrider');
    const out = {};
    const grab = async (name, open, wait = 900) => {
      try {
        await open();
        await this.sleep(wait);
        out[name] = this.text();
      } catch (e) {
        out[name] = 'ERROR ' + e.message;
      }
      vr.openMenu();
      await this.sleep(300);
    };
    await grab('menu', async () => {});
    // the shop stays open between its tabs: click each tab like a player
    vr.openShop('upgrades');
    await this.sleep(900);
    for (const tab of [...document.querySelectorAll('.vr-shop .vr-tab')].map((x) => x.getAttribute('data-tab'))) {
      const el = document.querySelector('.vr-shop .vr-tab[data-tab="' + tab + '"]');
      if (el) el.click();
      await this.sleep(700);
      out['shop-' + tab] = this.text();
    }
    const back = document.querySelector('.vr-shop .vr-btn-back');
    if (back) back.click();
    await this.sleep(500);
    vr.openMenu();
    await this.sleep(300);
    await grab('settings', async () => vr.openSettings());
    await grab('missions', async () => vr.openMissions());
    await grab('pass', async () => vr.openPass());
    await grab('daily', async () => vr.openDaily());
    await grab('collection', async () => vr.openCollection());
    for (const tab of ['evolutions', 'passives', 'enemies', 'abilities']) {
      await grab('collection-' + tab, async () => {
        vr.openCollection();
        await this.sleep(500);
        const b = document.querySelector('.vr-cb-tab[data-tab="' + tab + '"]');
        if (b) b.click();
      });
    }
    await grab('achievements', async () => vr.openAchievements());
    await grab('login', async () => vr.openLogin());
    await grab('offer', async () => vr.openOffer && vr.openOffer('starter'));
    // a run: the HUD, level-up cards, the pause, a portal decision, the results
    vr.startRun({ zoneIndex: 3, heat: 4 });
    await this.sleep(1500);
    out.hud = this.text();
    vr.cheats.levelUp(1);
    await this.sleep(1200);
    out.levelup = this.text();
    const G = await import('/src/game/index.js');
    const w = vr.world();
    if (w && w.state === 'levelup') G.applyChoice(w, G.botChoose(w));
    await this.sleep(600);
    document.querySelector('.vr-pause-btn') && document.querySelector('.vr-pause-btn').click();
    await this.sleep(1000);
    out.pause = this.text();
    const resume = document.querySelector('.vr-btn-resume');
    if (resume) resume.click();
    await this.sleep(900);
    vr.cheats.toggleGod();
    vr.cheats.skipTime(296);
    await this.sleep(6000);
    out.boss = this.text();
    vr.cheats.toggleGod();
    for (let i = 0; i < 40 && vr.report().phase !== 'results'; i++) {
      const ww = vr.world();
      if (ww && ww.state === 'levelup') {
        G.applyChoice(ww, G.botChoose(ww));
        await this.sleep(200);
        continue;
      }
      vr.kill();
      await this.sleep(300);
    }
    await this.sleep(3000);
    out.results = this.text();
    return out;
  },
};
