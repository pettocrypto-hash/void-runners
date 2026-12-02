// QA scenarios of 2.0 Phase 10 for tools/browser-check.mjs (mobile viewport, dev host with ?debug=1&bot=1).
// Each scenario works in the real page (renderer, audio, UI); the result is also kept in qa.result:
//   qa.zone(z)          zone z (0–3) at heat 0 (URL with &bot=1): strong build + god mode (the bot cannot
//                       die), mini-bosses at 2:00 and 4:00, zone boss at 5:00, the bot uses its special
//                       abilities and takes the golden portal → results screen. Reports bosses seen (name,
//                       phases, music), abilities used, hazards, the boss / ability sounds that played,
//                       extraction, credits booked, the results song and every cap that was hit.
//   qa.interrupt()      notification shade (blur only), app switch with the thumb on the stick (blur +
//                       hidden), WEITER at 1× speed, 12 s in the background, hidden + pagehide → snapshot;
//                       reloads the page at the end – qa.afterReload() (as --eval) checks the restored run.
//   qa.audioBackground() hidden: no decoded song kept; back: the same song plays on.
//   qa.memory(runs, s)  runs in a row: JS heap, DOM nodes, sprite memory, decoded songs (leak check).
//   qa.meta()           the menu screens, both volume sliders and Grafik, the 8-h mining cap, the daily start.
// Loaded with import() (the dev server serves tools/; passing the file text twice is too long for a
// Windows command line):
//   node tools/browser-check.mjs --url "http://localhost:5173/?debug=1&bot=1" --seconds 3 \
//     --setup "await import('/tools/qa-flows.js'); await qa.zone(3)" --setup-at 2 --eval "qa.result"
//   node tools/browser-check.mjs --url "http://localhost:5173/?debug=1" --seconds 8 \
//     --setup "await import('/tools/qa-flows.js'); await qa.interrupt()" --setup-at 2 \
//     --eval "await import('/tools/qa-flows.js'); qa.afterReload()"
window.qa = {
  result: null,
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
  async ready() {
    const vr = window.__vr;
    if (!vr || !vr.cheats) throw new Error('no __vr.cheats (dev host with ?debug=1 needed)');
    for (let i = 0; i < 80 && !window.__vrBooted; i++) await this.sleep(100);
    return vr;
  },
  async zone(z, opts = {}) {
    const out = (this.result = { scenario: 'zone', zone: z, ok: false, steps: [], bosses: {}, abilities: null, hazardsMax: 0, music: [], portal: null, scene: null, reward: null, caps: null, fps: [], problems: [] });
    try {
      const vr = await this.ready();
      vr.audioUnlock();
      const p = vr.profile();
      p.zonesUnlocked = Math.max(p.zonesUnlocked, z + 1); // the zone must be open for the menu flow
      vr.startRun({ zoneIndex: z, heat: opts.heat || 0 });
      await this.sleep(400);
      const c = vr.cheats;
      const w = vr.world();
      w.bot = { ...(w.bot || {}), abilities: true, extractAt: 0, extractFinal: true };
      c.toggleGod();
      c.maxWeapons(true);
      c.evolveAll();
      out.steps.push('run ' + w.zoneIndex + ' ' + (w.zone && w.zone.id));
      const seen = (name, phase, track) => {
        const b = (out.bosses[name] = out.bosses[name] || { phases: 0, music: new Set() });
        b.phases = Math.max(b.phases, phase + 1);
        if (track) b.music.add(track);
      };
      const sample = () => {
        const r = vr.report();
        const w1 = vr.world();
        if (r.boss) seen(r.boss.name, r.boss.phase, r.musicTrack);
        if (r.musicTrack && out.music[out.music.length - 1] !== r.musicTrack) out.music.push(r.musicTrack);
        if (w1 && w1.hazards) out.hazardsMax = Math.max(out.hazardsMax, w1.hazards.count | 0);
        if (r.portal && !out.portal) out.portal = { at: r.time, final: r.portal.final };
        if (r.fps) out.fps.push(r.fps);
        return r;
      };
      // the mini-boss at 2:00
      c.skipTime(115);
      out.steps.push('skip to 1:55');
      let r = null;
      for (let i = 0; i < 160; i++) {
        await this.sleep(250);
        r = sample();
        if (r.time > 150 && !r.boss) break;
      }
      // the second mini-boss at 4:00 (CONFIG.bosses.miniTypes alternate: JÄGER, PHALANX)
      const w1 = vr.world();
      if (w1 && w1.state === 'playing' && w1.time < 235) c.skipTime(235 - w1.time);
      out.steps.push('skip to 3:55');
      for (let i = 0; i < 160; i++) {
        await this.sleep(250);
        r = sample();
        if (r.time > 270 && !r.boss) break;
      }
      // the zone boss at 5:00
      const w2 = vr.world();
      if (w2 && w2.state === 'playing') c.skipTime(Math.max(0, 295 - w2.time));
      out.steps.push('skip to 4:55');
      for (let i = 0; i < 480; i++) {
        await this.sleep(250);
        r = sample();
        if (r.scene !== 'run') break;
      }
      const w3 = vr.world();
      out.abilities = w3 && w3.abilities ? { ...w3.abilities.used } : null;
      out.caps = r.caps;
      for (let i = 0; i < 40 && vr.report().scene === 'run'; i++) await this.sleep(250);
      await this.sleep(1500);
      const fin = vr.report();
      out.scene = fin.scene;
      out.resultsMusic = fin.musicTrack;
      const res = vr.lastResult();
      out.reward = res ? { outcome: res.summary.outcome, zoneCleared: !!res.summary.zoneCleared, credits: res.reward.credits, zoneUnlocked: res.reward.zoneUnlocked, records: res.reward.records } : null;
      out.profileCredits = fin.profileCredits;
      // the sounds that really played (audio.stats: fired per effect) – the boss and ability ones
      const st = vr.audioStats();
      const fired = st && (st.fired || st.played || st.counts || st);
      out.sounds = {};
      if (fired && typeof fired === 'object') for (const k of Object.keys(fired)) if (/^(boss|strike|stormWarn|block|ab|voidTick|spawnBoss)/.test(k)) out.sounds[k] = fired[k];
      for (const k in out.bosses) out.bosses[k].music = [...out.bosses[k].music];
      out.fps = { n: out.fps.length, min: Math.min(...out.fps), median: out.fps.sort((a, b) => a - b)[out.fps.length >> 1] };
      if (!res) out.problems.push('no results');
      else if (res.summary.outcome !== 'extracted') out.problems.push('outcome ' + res.summary.outcome);
      if (Object.keys(out.bosses).length < 2) out.problems.push('bosses seen: ' + Object.keys(out.bosses).join(', '));
      if (!out.abilities || !(out.abilities.nova + out.abilities.dash + out.abilities.storm > 0)) out.problems.push('no ability used');
      out.ok = out.problems.length === 0;
    } catch (err) {
      out.problems.push('throw: ' + (err && err.stack ? err.stack : err));
    }
    return out;
  },
  // Order of a real phone: the notification shade = blur only (the page stays visible); an app switch or
  // the lock = blur + hidden (+ pagehide when the OS may kill the page); back = visible + focus.
  async interrupt() {
    const out = (this.result = { scenario: 'interrupt', ok: false, steps: [], problems: [] });
    const fire = (type, target = window) => target.dispatchEvent(new Event(type));
    const setHidden = (hidden) => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (hidden ? 'hidden' : 'visible') });
      fire('visibilitychange', document);
    };
    const round = (v) => Math.round(v * 100) / 100;
    try {
      const vr = await this.ready();
      vr.audioUnlock();
      vr.startRun({ zoneIndex: 0 });
      await this.sleep(1500);
      const T = () => vr.world().time;
      const step = (label, extra) => {
        const r = vr.report();
        out.steps.push({ label, time: round(T()), state: r.state, phase: r.phase, overlay: r.overlay, life: vr.life().state, audio: (vr.audio() || {}).mode || null, ...extra });
      };
      const pressStick = () => {
        const cv = document.querySelector('canvas');
        const rect = cv.getBoundingClientRect();
        const o = { bubbles: true, cancelable: true, pointerId: 7, pointerType: 'touch', isPrimary: true, clientX: rect.left + 70, clientY: rect.bottom - 90 };
        cv.dispatchEvent(new PointerEvent('pointerdown', o));
        cv.dispatchEvent(new PointerEvent('pointermove', { ...o, clientX: o.clientX + 30 }));
      };
      // 1. notification shade: blur 1.2 s → the sim holds; focus → it goes on by itself (no panel)
      let t = T();
      fire('blur');
      await this.sleep(1200);
      step('shade open 1.2 s', { advanced: round(T() - t) });
      if (T() - t > 0.1) out.problems.push('sim advanced under the shade: ' + round(T() - t));
      fire('focus');
      t = T();
      await this.sleep(1000);
      step('shade closed 1 s', { advanced: round(T() - t) });
      if (T() - t < 0.5) out.problems.push('run did not go on after the shade: ' + round(T() - t));
      // 2. app switch with the thumb on the stick: blur + hidden 3 s
      pressStick();
      await this.sleep(150);
      const stickBefore = vr.input().joystick.active;
      fire('blur');
      setHidden(true);
      t = T();
      await this.sleep(3000);
      step('hidden 3 s', { advanced: round(T() - t), stickBefore });
      if (T() - t > 0.05) out.problems.push('sim advanced while hidden: ' + round(T() - t));
      setHidden(false);
      fire('focus');
      await this.sleep(1200);
      const back = vr.report();
      step('back', { stickAfter: vr.input().joystick.active, pauseShown: !!document.querySelector('.vr-btn-resume') });
      if (back.scene !== 'run' || back.state !== 'playing') out.problems.push('run lost after hidden');
      if (vr.input().joystick.active) out.problems.push('stick still pressed after the return');
      // the pause panel: WEITER (after its guard time) → the run goes on at 1× speed (one loop)
      const resume = document.querySelector('.vr-btn-resume');
      if (resume) resume.click();
      await this.sleep(300);
      t = T();
      const t0 = performance.now();
      await this.sleep(2000);
      const rate = (T() - t) / ((performance.now() - t0) / 1000);
      step('WEITER, 2 s', { simPerRealSecond: round(rate) });
      if (rate < 0.7 || rate > 1.2) out.problems.push('sim speed after the return ×' + round(rate) + ' (one loop = ×1)');
      // 3. long background: hidden 12 s → no time jump on return
      fire('blur');
      setHidden(true);
      t = T();
      await this.sleep(12000);
      setHidden(false);
      fire('focus');
      await this.sleep(800);
      step('hidden 12 s, back', { advanced: round(T() - t) });
      if (T() - t > 0.3) out.problems.push('time jump after a long background: ' + round(T() - t));
      const r2 = document.querySelector('.vr-btn-resume');
      if (r2) r2.click();
      await this.sleep(500);
      // 4. the OS may kill the page: hidden + pagehide → the run is kept for the next start
      fire('blur');
      setHidden(true);
      fire('pagehide');
      await this.sleep(200);
      let snap = null;
      try {
        snap = JSON.parse(localStorage.getItem('voidrunners.run') || 'null');
      } catch {
        snap = null;
      }
      out.runId = vr.world().runId;
      out.snapshot = snap ? { runId: snap.runId, time: snap.world && snap.world.time, bytes: (localStorage.getItem('voidrunners.run') || '').length } : null;
      step('pagehide', { snapshot: !!snap });
      if (!snap || snap.runId !== out.runId) out.problems.push('no run snapshot after hidden + pagehide');
      out.ok = out.problems.length === 0;
      // the next start (--eval qa.afterReload() after --seconds): the killed page comes back
      sessionStorage.setItem('qa.interrupt', JSON.stringify({ runId: out.runId, time: round(T()) }));
      setTimeout(() => location.reload(), 300);
    } catch (err) {
      out.problems.push('throw: ' + (err && err.stack ? err.stack : err));
    }
    return out;
  },
  /** After interrupt()'s reload: the run continues from its snapshot (same run id, same time, pause panel). */
  afterReload() {
    const vr = window.__vr;
    const want = JSON.parse(sessionStorage.getItem('qa.interrupt') || 'null');
    const w = vr && vr.world();
    const r = vr && vr.report();
    const ok = !!(want && w && w.runId === want.runId && r.scene === 'run' && Math.abs(w.time - want.time) < 0.5);
    return { ok, want, got: w ? { runId: w.runId, time: Math.round(w.time * 100) / 100, scene: r.scene, state: r.state, overlay: r.overlay, pauseShown: !!document.querySelector('.vr-btn-resume') } : null, snapshotLeft: localStorage.getItem('voidrunners.run') !== null };
  },
  /**
   * Plan Phase 8 "keine Speicherlecks": `runs` runs in a row (all four zones, strong build, 7:00 horde,
   * bot with abilities), the JS heap, DOM nodes and sprite memory sampled at every run start and end.
   * A leak shows as a heap that climbs from run to run instead of settling.
   */
  async memory(runs = 8, secs = 12) {
    const out = (this.result = { scenario: 'memory', ok: false, samples: [], problems: [] });
    const mem = () => (performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null);
    try {
      const vr = await this.ready();
      vr.audioUnlock();
      out.samples.push({ at: 'menu', heapMB: mem(), dom: document.getElementsByTagName('*').length });
      for (let i = 0; i < runs; i++) {
        vr.startRun({ zoneIndex: i % 4, heat: 6 });
        await this.sleep(300);
        const c = vr.cheats;
        const w = vr.world();
        w.bot = { ...(w.bot || {}), abilities: true };
        c.toggleGod();
        c.maxWeapons(true);
        c.evolveAll();
        c.skipTime(i % 2 ? 290 : 400);
        await this.sleep(secs * 1000);
        const r = vr.report();
        out.samples.push({ at: 'run ' + (i + 1) + ' z' + (i % 4 + 1), heapMB: mem(), dom: document.getElementsByTagName('*').length, spriteMB: r.spriteMB, enemies: r.enemies, particles: r.particles, decoded: (vr.audio() || {}).decoded });
      }
      vr.openMenu();
      await this.sleep(3000);
      out.samples.push({ at: 'menu after', heapMB: mem(), dom: document.getElementsByTagName('*').length, decoded: (vr.audio() || {}).decoded });
      const heaps = out.samples.map((s) => s.heapMB).filter((v) => v !== null);
      if (heaps.length >= 4) {
        const firstHalf = heaps.slice(1, 1 + (heaps.length >> 1));
        const lastHalf = heaps.slice(-(heaps.length >> 1));
        const avg = (a) => a.reduce((x, y) => x + y, 0) / a.length;
        out.trendMB = Math.round((avg(lastHalf) - avg(firstHalf)) * 10) / 10;
        if (out.trendMB > 25) out.problems.push('heap climbs run after run: +' + out.trendMB + ' MB');
      }
      const doms = out.samples.map((s) => s.dom);
      if (doms[doms.length - 1] > doms[1] * 1.3 + 50) out.problems.push('DOM grows: ' + doms.join(' → '));
      out.ok = out.problems.length === 0;
    } catch (err) {
      out.problems.push('throw: ' + (err && err.stack ? err.stack : err));
    }
    return out;
  },
  /** Plan Phase 1.6: hidden → the decoded songs are freed; back → the song decodes again and goes on. */
  async audioBackground() {
    const out = (this.result = { scenario: 'audioBackground', ok: false, steps: [], problems: [] });
    const setHidden = (hidden) => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (hidden ? 'hidden' : 'visible') });
      document.dispatchEvent(new Event('visibilitychange'));
    };
    try {
      const vr = await this.ready();
      vr.audioUnlock();
      let a = null;
      for (let i = 0; i < 80; i++) {
        await this.sleep(250);
        a = vr.audio();
        if (a && a.playing && a.decoded.length) break;
      }
      const st = (label) => {
        const s = vr.audio();
        out.steps.push({ label, track: s.track, mode: s.mode, playing: s.playing, position: s.position, decoded: s.decoded, context: s.context, suspended: s.suspended });
        return s;
      };
      const before = st('menu song playing');
      if (!before.playing) out.problems.push('no song playing before the test');
      window.dispatchEvent(new Event('blur'));
      setHidden(true);
      await this.sleep(600);
      const hidden = st('hidden');
      if (hidden.decoded.length) out.problems.push('decoded songs kept in the background: ' + hidden.decoded.join(', '));
      setHidden(false);
      window.dispatchEvent(new Event('focus'));
      let back = null;
      for (let i = 0; i < 40; i++) {
        await this.sleep(250);
        back = vr.audio();
        if (back.playing) break;
      }
      back = st('back');
      if (!back.playing || back.track !== before.track) out.problems.push('the song did not come back');
      else if (before.position !== null && back.position !== null && back.position + 0.5 < before.position) out.problems.push('the song started over (' + before.position + ' → ' + back.position + ')');
      out.ok = out.problems.length === 0;
    } catch (err) {
      out.problems.push('throw: ' + (err && err.stack ? err.stack : err));
    }
    return out;
  },
  async meta() {
    const out = (this.result = { scenario: 'meta', ok: false, screens: {}, problems: [] });
    try {
      const vr = await this.ready();
      const ui = vr.ui;
      const screen = async (name, open) => {
        try {
          const r = open();
          await this.sleep(500);
          const rep = vr.report();
          const vis = [...document.querySelectorAll('.vr-screen, .vr-sheet, .vr-popup, [role="dialog"]')].filter((e) => e.offsetParent !== null).map((e) => e.className.split(' ')[0]);
          out.screens[name] = { popup: rep.popup, overlay: rep.overlay, visible: vis.slice(0, 4), ret: r === undefined ? null : typeof r };
          document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
          await this.sleep(300);
          vr.openMenu();
          await this.sleep(300);
        } catch (err) {
          out.problems.push(name + ': ' + (err && err.message));
        }
      };
      await screen('shop', () => vr.openShop());
      await screen('settings', () => vr.openSettings());
      await screen('daily', () => vr.openDaily());
      await screen('missions', () => vr.openMissions());
      await screen('login', () => vr.openLogin());
      await screen('pass', () => vr.openPass());
      await screen('collection', () => vr.openCollection());
      await screen('achievements', () => vr.openAchievements());
      // settings: both volume sliders and the Grafik level reach the profile
      out.settings = {
        music: vr.setting('musicVol', 0.4),
        sfx: vr.setting('sfxVol', 0.6),
        quality: vr.setting('quality', 'low'),
      };
      vr.setting('musicVol', 1);
      vr.setting('sfxVol', 1);
      vr.setting('quality', 'auto');
      // mining: 9 h offline pay at most 8 h
      const before = vr.report().miningAmount;
      vr.timeShift(9 * 3600 * 1000);
      await this.sleep(200);
      const after9h = vr.report().miningAmount;
      vr.timeShift(-9 * 3600 * 1000);
      out.mining = { before, after9h };
      // the daily seed run starts with the day's seed, heat 0, no shop bonuses
      vr.startDaily();
      await this.sleep(800);
      const dw = vr.world();
      out.daily = dw ? { daily: dw.daily, seed: dw.seed, heat: dw.heat, meta: dw.meta } : null;
      if (!dw || !dw.daily || dw.heat !== 0 || dw.meta) out.problems.push('daily run setup ' + JSON.stringify(out.daily));
      out.ok = out.problems.length === 0;
    } catch (err) {
      out.problems.push('throw: ' + (err && err.stack ? err.stack : err));
    }
    return out;
  },
};
