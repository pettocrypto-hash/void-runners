// PHALANX tests (node:test, 2.0 Phase 4, ARCHITECTURE §20): the mini-bosses take turns, the front
// shield blocks hits from the front only, it turns slower than a player can circle it and holds its
// heading while charging, the minefield, and the boss lists derived from the config.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/config.js';
import * as sim from '../src/game/index.js';
import { miniTypeAt, spawnBossAt, spawnBossNow } from '../src/game/bosses.js';
import { damageEnemy } from '../src/game/combat.js';
import { HZ_STRIKE, updateHazards } from '../src/game/hazards.js';
import { collectionEntries, collectionView, updateCollection } from '../src/meta/collection.js';
import { defaultProfile, normalizeProfile } from '../src/meta/profile.js';

const DT = 1 / 60;

function bare(seed = 'ph') {
  const w = sim.createWorld({ seed, zoneIndex: 0 });
  for (let i = 0; i < w.enemies.count; i++) w.enemies.items[i].alive = false;
  w.enemies.sweep();
  w.events.clear();
  return w;
}

test('mini-bosses take turns: JÄGER, PHALANX, JÄGER … (schedule and debug spawn)', () => {
  assert.deepEqual([0, 1, 2, 3, 4].map(miniTypeAt), ['hunter', 'phalanx', 'hunter', 'phalanx', 'hunter']);
  const w = bare();
  w.debug.god = true;
  const a = spawnBossNow(w, 'mini');
  const b = spawnBossNow(w, 'mini');
  assert.equal(a.type, 'hunter');
  assert.equal(b.type, 'phalanx');
  assert.ok(b.maxHp > CONFIG.bosses.phalanx.hp, 'the second mini-boss of a run scales up like a repeat');
});

test('PHALANX shield: a hit from the front loses most of its damage, from the side or back it lands in full', () => {
  const w = bare();
  const p = w.player;
  const e = spawnBossAt(w, 'phalanx', 1, p.x + 150, p.y); // faces the player (−x)
  assert.ok(Math.abs(Math.abs(e.face) - Math.PI) < 1e-6, 'it faces the player at spawn');
  w.stats.crit = 0;
  const hp0 = e.hp;
  // a shot from the player flies +x: knockback direction (+1, 0) → the source lies in front
  const front = damageEnemy(w, e, 100, 1, 0, 0, null);
  assert.ok(front <= Math.ceil(100 * (1 - CONFIG.bosses.phalanx.shield.block)), `front hit dealt ${front}`);
  const blocks = [];
  for (let i = 0; i < w.events.count; i++) if (w.events.items[i].type === 'block') blocks.push(w.events.items[i]);
  assert.equal(blocks.length, 1, 'the block is reported');
  const back = damageEnemy(w, e, 100, -1, 0, 0, null);
  assert.equal(back, 100, 'from behind: full damage');
  const side = damageEnemy(w, e, 100, 0, 1, 0, null);
  assert.equal(side, 100, 'from the side (outside the arc): full damage');
  const none = damageEnemy(w, e, 100, 0, 0, 0, null);
  assert.equal(none, 100, 'a hit without a direction is not blocked');
  assert.equal(hp0 - e.hp, front + back + side + none);
  // a JÄGER has no shield
  const j = spawnBossAt(w, 'hunter', 1, p.x - 150, p.y);
  assert.equal(damageEnemy(w, j, 100, -1, 0, 0, null), 100);
});

test('PHALANX shield turns slower than a circling player and holds its heading while charging', () => {
  const w = bare('turn');
  w.debug.god = true;
  const p = w.player;
  const e = spawnBossAt(w, 'phalanx', 1, p.x + 140, p.y);
  const s = w.bossState.slots[e.bossSlot];
  for (let k = 0; k < s.cds.length; k++) s.cds[k] = 99; // no attacks in this part
  const turn = CONFIG.bosses.phalanx.shield.turn;
  let prev = e.face;
  let maxStep = 0;
  for (let i = 0; i < 120; i++) {
    // the player jumps round the boss: its shield may only follow at its turn rate
    const a = (i / 120) * Math.PI;
    p.x = e.x + Math.cos(Math.PI + a) * 140;
    p.y = e.y + Math.sin(Math.PI + a) * 140;
    sim.stepWorld(w, DT, { mx: 0, my: 0 });
    let d = e.face - prev;
    d -= 2 * Math.PI * Math.round(d / (2 * Math.PI));
    maxStep = Math.max(maxStep, Math.abs(d));
    prev = e.face;
  }
  assert.ok(maxStep <= turn * DT * CONFIG.bosses.enrageMul + 1e-9, `turned ${maxStep} rad in one step`);
  // charging: its heading is the dash direction, whatever the player does
  for (let k = 0; k < s.cds.length; k++) s.cds[k] = 99;
  s.cds[0] = 0; // the dash
  s.gap = 0;
  p.x = e.x - 120;
  p.y = e.y;
  let charged = false;
  for (let i = 0; i < 240 && !charged; i++) {
    sim.stepWorld(w, DT, { mx: 0, my: 0 });
    if (s.act === 0 && s.stage === 1) {
      charged = true;
      const f = e.face;
      p.x = e.x + 200; // run behind it
      sim.stepWorld(w, DT, { mx: 0, my: 0 });
      if (s.act === 0 && s.stage === 1) assert.ok(Math.abs(e.face - f) < 1e-9, 'heading locked during the charge');
    }
  }
  assert.ok(charged, 'it charged');
});

test('PHALANX minefield: mines around the player with a fuse, they hurt only the player and end with it', () => {
  const w = bare('mines');
  const p = w.player;
  const e = spawnBossAt(w, 'phalanx', 1, p.x + 120, p.y - 40);
  const s = w.bossState.slots[e.bossSlot];
  const pats = CONFIG.bosses.phalanx.patterns;
  const mi = pats.findIndex((x) => x.kind === 'mines');
  for (let k = 0; k < s.cds.length; k++) s.cds[k] = k === mi ? 0 : 99;
  s.gap = 0;
  let mines = [];
  for (let i = 0; i < 120 && mines.length === 0; i++) {
    sim.stepWorld(w, DT, { mx: 0, my: 0 });
    mines = w.hazards.items.filter((h, k) => k < w.hazards.count && h.alive && h.kind === HZ_STRIKE && h.style === 1);
  }
  assert.equal(mines.length, pats[mi].count);
  for (const m of mines) {
    assert.equal(m.edmg, 0, 'mines never hurt enemies');
    assert.ok(m.warn >= pats[mi].warn);
    assert.ok(Math.hypot(m.x - p.x, m.y - p.y) <= 40 + pats[mi].spread + 1e-6);
  }
  // the boss dies: its mines go
  e.alive = false;
  updateHazards(w, DT);
  w.hazards.sweep();
  assert.equal(w.hazards.items.filter((h, k) => k < w.hazards.count && h.alive && h.style === 1).length, 0);
});

test('boss lists follow the config: PHALANX in the collection, its kills survive a save', () => {
  const ids = collectionEntries().filter((e) => e.category === 'enemies').map((e) => e.id);
  for (const k of Object.keys(CONFIG.bosses)) if (CONFIG.bosses[k] && typeof CONFIG.bosses[k].hp === 'number') assert.ok(ids.includes(k), k);
  const p = defaultProfile(Date.now());
  updateCollection(p, { enemyKills: { phalanx: 2 } });
  const n = normalizeProfile(JSON.parse(JSON.stringify(p)));
  assert.equal(n.collection.enemies.phalanx, 2);
  const entry = collectionView(n).categories[3].entries.find((x) => x.id === 'phalanx');
  assert.equal(entry.unlocked, true);
  assert.equal(collectionView(defaultProfile(0)).categories[3].entries.find((x) => x.id === 'phalanx').hint, 'Besiege den Mini-Boss');
  // an achievement for it
  assert.ok(CONFIG.achievements.some((a) => a.stat === 'kills_phalanx'));
});
