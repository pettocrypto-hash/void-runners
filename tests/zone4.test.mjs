// Zone 4 ION-STURM tests (node:test, 2.0 Phase 2, ARCHITECTURE §18): the hazard pool (strikes hit
// the player and the horde but never a boss, trails hurt the player only after arming, beams follow
// and end with their boss, the storm eye), the zone's storm (fixed draws per volley, placement in the
// attack frame, nothing in the older zones), FUNKE and WEBER, TEMPEST's patterns, revive, the dated
// daily rotation and the save that opens zone 4 for players who already beat VOID-HERZ.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/config.js';
import * as sim from '../src/game/index.js';
import { spawnEnemy } from '../src/game/enemies.js';
import { spawnBossAt } from '../src/game/bosses.js';
import { HZ_BEAM, HZ_EYE, HZ_STRIKE, HZ_TRAIL, spawnBeam, spawnEye, spawnStrike, spawnTrail, updateHazards, updateStorm } from '../src/game/hazards.js';
import { dailyInfo } from '../src/meta/daily.js';
import { defaultProfile, normalizeProfile } from '../src/meta/profile.js';

const DT = 1 / 60;
const Z4 = CONFIG.zones.findIndex((z) => z.id === 'storm');

/** A zone-4 world without the director's horde: only what a test puts there. */
function bareWorld(seed = 'z4') {
  const w = sim.createWorld({ seed, zoneIndex: Z4, view: { w: 400, h: 866 } });
  for (let i = 0; i < w.enemies.count; i++) w.enemies.items[i].alive = false;
  w.enemies.sweep();
  w.events.clear();
  return w;
}

function live(w, kind) {
  let n = 0;
  for (let i = 0; i < w.hazards.count; i++) if (w.hazards.items[i].alive && w.hazards.items[i].kind === kind) n++;
  return n;
}

function eventsOf(w, type) {
  const out = [];
  for (let i = 0; i < w.events.count; i++) if (w.events.items[i].type === type) out.push(w.events.items[i]);
  return out;
}

/** Runs only the hazards (no director, no weapons) for `s` seconds. */
function hazardsFor(w, s) {
  for (let t = 0; t < s - 1e-9; t += DT) {
    updateHazards(w, DT);
    w.hazards.sweep();
    w.player.iframes = Math.max(0, w.player.iframes - DT);
  }
}

test('zone 4: config – own look, mix, events, storm, boss, achievement and its skin', () => {
  assert.ok(Z4 >= 3, 'ION-STURM is appended (zone indices are positional)');
  const z = CONFIG.zones[Z4];
  assert.equal(z.name, 'ION-STURM');
  assert.equal(z.palette.theme, 'storm');
  assert.equal(z.boss, 'boss4');
  assert.equal(CONFIG.bosses.boss4.name, 'TEMPEST');
  for (const t of Object.keys(z.mixAs)) assert.ok(CONFIG.enemies[t] && CONFIG.enemies[z.mixAs[t]], t);
  for (const t of Object.values(z.eventTypes)) assert.ok(CONFIG.enemies[t], t);
  assert.ok(z.storm.warn >= 0.6, 'a strike always warns at least 0.6 s');
  for (const pat of CONFIG.bosses.boss4.patterns) if (pat.warn !== undefined) assert.ok(pat.warn >= 0.6, pat.kind);
  const a = CONFIG.achievements.find((x) => x.id === 'boss4');
  assert.equal(a.stat, 'zoneClear' + Z4);
  assert.equal(CONFIG.cosmetics.skins[a.reward.skin].source, 'achievement');
  // the new types never spawn in the older zones (zero weight: their spawn streams stay as in 1.x)
  for (let zi = 0; zi < Z4; zi++) {
    const w = sim.createWorld({ seed: 'old', zoneIndex: zi });
    sim.cheats.skipTime(w, 200);
    for (const [type, weight] of w.director.mix) if (type === 'funke' || type === 'weber') assert.equal(weight, 0, `${type} in zone ${zi}`);
  }
});

test('hazards: a strike warns first, then hits the player and every enemy in reach – never a boss', () => {
  const w = bareWorld();
  const p = w.player;
  const near = spawnEnemy(w, 'brute', p.x + 20, p.y, false, false, null);
  const far = spawnEnemy(w, 'brute', p.x + 200, p.y, false, false, null);
  const boss = spawnBossAt(w, 'hunter', 1, p.x - 25, p.y);
  const bossHp = boss.hp;
  const nearHp = near.hp;
  const hp0 = p.hp;
  spawnStrike(w, p.x, p.y, 46, 0.8, 20, 30, false);
  hazardsFor(w, 0.78);
  assert.equal(p.hp, hp0, 'nothing happens during the warning');
  assert.equal(eventsOf(w, 'strike').length, 0);
  hazardsFor(w, 0.05);
  assert.ok(p.hp < hp0, 'the player is hit');
  assert.ok(near.hp < nearHp, 'the enemy in reach is hit');
  assert.equal(far.hp, far.maxHp, 'the far one is not');
  assert.equal(boss.hp, bossHp, 'bosses are immune to lightning');
  const ev = eventsOf(w, 'strike');
  assert.equal(ev.length, 1);
  assert.equal(ev[0].a, 1, 'the event says it hit the player');
  hazardsFor(w, 0.3);
  assert.equal(live(w, HZ_STRIKE), 0, 'the flash fades out');
});

test('hazards: trails hurt only after arming, beams follow and end with their boss, the eye hurts only outside', () => {
  const w = bareWorld();
  const p = w.player;
  const hp0 = p.hp;
  spawnTrail(w, p.x - 30, p.y, p.x + 30, p.y, 5, 0.12, 0.5, 8);
  hazardsFor(w, 0.1);
  assert.equal(p.hp, hp0, 'a fresh trail is still fading in');
  hazardsFor(w, 0.05);
  assert.ok(p.hp < hp0, 'then it hurts');
  hazardsFor(w, 0.6);
  assert.equal(live(w, HZ_TRAIL), 0);

  const boss = spawnBossAt(w, 'boss4', 2, p.x + 400, p.y);
  spawnBeam(w, boss, boss.bossSlot, 0, 1, 200, 7, 0.5, 2, 18);
  const b = w.hazards.items.find((h) => h.alive && h.kind === HZ_BEAM);
  boss.x += 50;
  hazardsFor(w, DT);
  assert.equal(b.x, boss.x, 'the spoke starts at its boss');
  const a0 = b.a;
  hazardsFor(w, 0.2);
  assert.equal(b.a, a0, 'it does not turn while it warns');
  hazardsFor(w, 0.5);
  assert.notEqual(b.a, a0, 'then it turns');
  boss.alive = false;
  hazardsFor(w, DT);
  assert.equal(live(w, HZ_BEAM), 0, 'it ends with its boss');

  const w2 = bareWorld('eye');
  const q = w2.player;
  const hp1 = q.hp;
  spawnEye(w2, q.x, q.y, 200, 100, 0.6, 2, 10);
  hazardsFor(w2, 1);
  assert.equal(q.hp, hp1, 'inside the eye nothing happens');
  q.x += 180; // the eye has shrunk below 180 by now
  hazardsFor(w2, 0.1);
  assert.ok(q.hp < hp1, 'outside it hurts');
  const eye = w2.hazards.items.find((h) => h.alive && h.kind === HZ_EYE);
  assert.ok(eye.r < 200 && eye.r > 100, `it shrinks (${eye.r})`);
});

test('storm: fixed draws per volley (the rhythm never depends on play), placement in the attack frame', () => {
  const a = bareWorld('storm-seed');
  const b = bareWorld('storm-seed');
  const V = CONFIG.view;
  const cfg = CONFIG.zones[Z4].storm;
  let volleys = 0;
  for (let i = 0; i < 60 * 240; i++) {
    a.time += DT;
    b.time += DT;
    b.player.x += 3; // b runs off, a stands still
    b.player.y -= 1;
    const before = a.storm.volleys;
    updateStorm(a, DT);
    updateStorm(b, DT);
    if (a.storm.volleys > before) {
      volleys++;
      for (let k = 0; k < a.hazards.count; k++) {
        const h = a.hazards.items[k];
        if (!h.alive || h.t > 0) continue;
        const dx = h.x - a.player.x;
        const dy = h.y - a.player.y;
        assert.ok(Math.abs(dx) <= V.simWidth * 0.5 - h.r, 'inside the frame horizontally');
        assert.ok(dy >= -(V.safeUp - h.r) && dy <= V.safeDown - h.r, 'clear of the HUD, inside the frame below');
        assert.ok(h.warn >= cfg.warn);
      }
      updateHazards(a, DT); // ages the new ones (h.t > 0) so the next volley is told apart
    }
    assert.deepEqual([a.rngStorm.a, a.rngStorm.b, a.rngStorm.c, a.rngStorm.d], [b.rngStorm.a, b.rngStorm.b, b.rngStorm.c, b.rngStorm.d]);
  }
  assert.ok(volleys >= 40, `volleys in 4 minutes: ${volleys}`);
  assert.equal(a.storm.volleys, b.storm.volleys);
  // the first strike of a volley lands near the player
  const w = bareWorld('near');
  w.time = cfg.start;
  updateStorm(w, DT);
  const first = w.hazards.items[0];
  assert.ok(Math.hypot(first.x - w.player.x, first.y - w.player.y) <= cfg.near[1] + 1e-9);
  // the older zones have no storm at all
  const old = sim.createWorld({ seed: 'old', zoneIndex: 0 });
  const st = [old.rngStorm.a, old.rngStorm.b];
  for (let i = 0; i < 60 * 60; i++) sim.stepWorld(old, DT, { mx: 0, my: 0 });
  assert.equal(old.hazards.count, 0);
  assert.deepEqual([old.rngStorm.a, old.rngStorm.b], st);
});

test('FUNKE zigzags on straight legs; WEBER circles and lays its trail only inside the attack frame', () => {
  const w = bareWorld('enemies');
  const p = w.player;
  const f = spawnEnemy(w, 'funke', p.x + 300, p.y, false, false, null);
  const angles = [];
  for (let i = 0; i < 60; i++) {
    sim.stepWorld(w, DT, { mx: 0, my: 0 });
    if (!f.alive) break;
    const direct = Math.atan2(p.y - f.y, p.x - f.x);
    let off = Math.atan2(f.vy, f.vx) - direct;
    while (off > Math.PI) off -= 2 * Math.PI;
    while (off < -Math.PI) off += 2 * Math.PI;
    angles.push(off);
  }
  const zig = CONFIG.enemies.funke.zigzag;
  assert.ok(angles.some((a) => a > zig * 0.8) && angles.some((a) => a < -zig * 0.8), 'both sides of the direct line');

  const v = bareWorld('weaver');
  const q = v.player;
  const wb = spawnEnemy(v, 'weber', q.x + 120, q.y, false, false, null);
  let trails = 0;
  let minD = Infinity;
  let maxD = 0;
  for (let i = 0; i < 60 * 6; i++) {
    sim.stepWorld(v, DT, { mx: 0, my: 0 });
    v.player.hp = v.player.maxHp; // keep the player alive and still
    if (!wb.alive) break;
    const d = Math.hypot(wb.x - q.x, wb.y - q.y);
    if (i > 60) {
      minD = Math.min(minD, d);
      maxD = Math.max(maxD, d);
    }
    trails = Math.max(trails, live(v, HZ_TRAIL));
  }
  assert.ok(trails >= 5, `trail segments live at once: ${trails}`);
  assert.ok(minD < 120 && maxD > 130, `the orbit swings (${minD.toFixed(0)}–${maxD.toFixed(0)})`);
  // far outside the frame: no trail
  const o = bareWorld('weaver-far');
  const far = spawnEnemy(o, 'weber', o.player.x + 900, o.player.y, false, false, null);
  for (let i = 0; i < 30; i++) sim.stepWorld(o, DT, { mx: 0, my: 0 });
  assert.ok(far.alive);
  assert.equal(live(o, HZ_TRAIL), 0);
});

test('TEMPEST: strikes on the player, the storm eye only from its third phase, everything ends with it', () => {
  const w = bareWorld('tempest');
  const p = w.player;
  w.debug.god = true;
  const boss = spawnBossAt(w, 'boss4', 2, p.x + 120, p.y - 60);
  const kinds = new Set();
  let eyeBeforePhase2 = false;
  for (let i = 0; i < 60 * 40; i++) {
    if (i === 60 * 20) boss.hp = boss.maxHp * 0.3; // test-side: into the third phase
    sim.stepWorld(w, DT, { mx: 0, my: 0 });
    if (w.state === 'levelup') sim.applyChoice(w, 0);
    if (w.state === 'portal') sim.chooseExtraction(w, false);
    for (let k = 0; k < w.hazards.count; k++) {
      const h = w.hazards.items[k];
      if (!h.alive) continue;
      kinds.add(h.kind);
      if (h.kind === HZ_EYE && boss.phase < 2) eyeBeforePhase2 = true;
    }
    w.events.clear();
    if (!boss.alive) break;
  }
  assert.ok(boss.alive, 'TEMPEST is still fighting (the player never shoots back much here)');
  assert.ok(kinds.has(HZ_STRIKE) && kinds.has(HZ_BEAM) && kinds.has(HZ_EYE), `all three: ${[...kinds]}`);
  assert.equal(eyeBeforePhase2, false, 'no eye before phase 3');
  sim.cheats.killAll(w);
  for (let k = 0; k < 10 && boss.alive; k++) {
    boss.hp = 0;
    sim.stepWorld(w, DT, { mx: 0, my: 0 });
  }
  w.player.hp = w.player.maxHp;
  // its hazards go with it
  let left = 0;
  for (let i = 0; i < 3; i++) {
    sim.stepWorld(w, DT, { mx: 0, my: 0 });
    left = 0;
    for (let k = 0; k < w.hazards.count; k++) {
      const h = w.hazards.items[k];
      if (h.alive && h.slot >= 0 && !(h.kind === HZ_STRIKE && h.hit)) left++;
    }
  }
  assert.equal(left, 0, 'no boss hazard outlives TEMPEST');
});

test('revive: the field is cleared of hazards', () => {
  const w = bareWorld('revive');
  const p = w.player;
  spawnStrike(w, p.x, p.y, 40, 1, 10, 10, false);
  spawnTrail(w, p.x, p.y, p.x + 10, p.y, 5, 0, 1, 5);
  p.hp = 0;
  sim.stepWorld(w, DT, { mx: 0, my: 0 });
  assert.equal(w.state, 'dead');
  assert.equal(sim.revivePlayer(w, 0.5), true);
  assert.equal(w.hazards.count, 0);
});

test('daily: the fourth zone joins on its from-day, never in the middle of a day', () => {
  const rot = CONFIG.daily.zoneRotations[CONFIG.daily.zoneRotations.length - 1];
  const from = Date.parse(rot.from + 'T00:00:00Z');
  const day = 86400000;
  let z4 = 0;
  for (let d = -40; d < 40; d++) {
    const t = from + d * day;
    const a = dailyInfo(t + 1000).zoneIndex;
    const b = dailyInfo(t + day - 1000).zoneIndex;
    assert.equal(a, b, 'one zone for the whole UTC day');
    if (d < 0) assert.ok(CONFIG.daily.zones.includes(a), 'before: the old rotation');
    else assert.ok(rot.zones.includes(a));
    if (a === Z4) {
      z4++;
      assert.ok(d >= 0, 'ION-STURM never before its day');
    }
  }
  assert.ok(z4 >= 9, `ION-STURM days in the 40 days after: ${z4}`);
  // every runner meets every zone within 12 days
  const pairs = new Set();
  for (let d = 0; d < 12; d++) {
    const info = dailyInfo(from + d * day + 1000);
    pairs.add(info.characterId + ':' + info.zoneIndex);
  }
  assert.equal(pairs.size, CONFIG.daily.characters.length * rot.zones.length);
});

test('profile: a save that beat VOID-HERZ opens ION-STURM; one that did not keeps it locked', () => {
  const old = defaultProfile(Date.now());
  old.zonesUnlocked = 3; // 1.x maximum
  old.zoneBest = old.zoneBest.slice(0, 3); // a 1.x save has three entries
  old.zoneBest[0].cleared = true;
  old.zoneBest[1].cleared = true;
  old.zoneBest[2].cleared = true;
  const n = normalizeProfile(JSON.parse(JSON.stringify(old)));
  assert.equal(n.zonesUnlocked, 4);
  assert.equal(n.zoneBest.length, CONFIG.zones.length);
  assert.equal(n.zoneBest[3].cleared, false);
  const fresh = defaultProfile(Date.now());
  fresh.zonesUnlocked = 3;
  fresh.zoneBest[0].cleared = true;
  fresh.zoneBest[1].cleared = true;
  assert.equal(normalizeProfile(JSON.parse(JSON.stringify(fresh))).zonesUnlocked, 3);
});
