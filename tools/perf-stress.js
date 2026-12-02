// Stress scenario for tools/browser-check.mjs (2.0 Phase 8): every boss slot filled (zone boss + three
// mini-bosses), every weapon evolved, the 7:00 horde, the bot with its special abilities – sampled
// four times a second. start({ saturate: true }) also blows up the whole horde every 0.4 s (particle
// saturation); start({ zone, heat, at }) changes the scene. Needs a dev host with ?debug=1&bot=1 (cheats, the bot plays).
//   node tools/browser-check.mjs --url "http://localhost:5173/?debug=1&bot=1" --cpu 4 --seconds 30 \
//     --setup "$(cat tools/perf-stress.js); perfStress.start()" --eval "perfStress.report()"
// report() → { samples, fps: {p5, p50}, frameMs: {p50, p95, max}, simMs, peakMs, particles: {p50, max},
//              enemies: {p50, max}, bosses, quality, caps }
window.perfStress = {
  samples: [],
  async start(opts = {}) {
    const vr = window.__vr;
    if (!vr || !vr.cheats) return 'no __vr.cheats (dev host with ?debug=1 needed)';
    for (let i = 0; i < 40 && vr.report().scene !== 'run'; i++) await new Promise((r) => setTimeout(r, 100));
    vr.startRun({ zoneIndex: opts.zone !== undefined ? opts.zone : 3, heat: opts.heat !== undefined ? opts.heat : 10 }); // the storm zone, the highest heat
    await new Promise((r) => setTimeout(r, 500));
    const c = vr.cheats;
    const w = vr.world();
    w.bot = { ...(w.bot || {}), abilities: true };
    c.toggleGod();
    c.maxWeapons(true);
    c.evolveAll();
    c.skipTime(opts.at || 420);
    // every boss slot stays filled: a boss that falls is called again
    const fill = () => {
      const w1 = vr.world();
      if (!w1 || !w1.bossState) return;
      let n = 0;
      let zone = false;
      for (const sl of w1.bossState.slots) if (sl.e) { n++; if (sl.kind === 2) zone = true; }
      if (!zone && n < 4) { c.spawnBoss('zone'); n++; }
      while (n < 4) { c.spawnBoss('mini'); n++; }
    };
    fill();
    this.filler = setInterval(fill, 1500);
    // particle saturation: the whole horde explodes every 0.4 s (opts.saturate)
    if (opts.saturate) this.killer = setInterval(() => c.killAll(), 400);
    const warm = opts.warmMs || 3000;
    setTimeout(() => {
      this.timer = setInterval(() => {
        const r = vr.report();
        const w2 = vr.world();
        let bosses = 0;
        if (w2 && w2.bossState) for (const s of w2.bossState.slots) if (s.e) bosses++;
        this.samples.push({ fps: r.fps, frameMs: r.frameMs, simMs: r.simMs, peakMs: r.peakMs, particles: r.particles, enemies: r.enemies, bosses, quality: r.quality });
      }, 250);
    }, warm);
    return 'stress started';
  },
  report() {
    clearInterval(this.timer);
    clearInterval(this.filler);
    clearInterval(this.killer);
    const s = this.samples;
    const q = (key, p) => {
      const a = s.map((x) => x[key]).filter((v) => typeof v === 'number').sort((x, y) => x - y);
      return a.length ? a[Math.min(a.length - 1, Math.floor(p * a.length))] : null;
    };
    const max = (key) => Math.max(...s.map((x) => (typeof x[key] === 'number' ? x[key] : -Infinity)));
    const r = window.__vr.report();
    return {
      samples: s.length,
      fps: { p5: q('fps', 0.05), p50: q('fps', 0.5) },
      frameMs: { p50: q('frameMs', 0.5), p95: q('frameMs', 0.95), max: max('frameMs') },
      simMs: { p50: q('simMs', 0.5), p95: q('simMs', 0.95) },
      peakMs: { p50: q('peakMs', 0.5), max: max('peakMs') },
      particles: { p50: q('particles', 0.5), max: max('particles') },
      enemies: { p50: q('enemies', 0.5), max: max('enemies') },
      bosses: { p50: q('bosses', 0.5), max: max('bosses') },
      quality: r.quality || null,
      caps: r.caps || null,
    };
  },
};
