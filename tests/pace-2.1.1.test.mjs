// 2.1.1: slower levels and a run income by time. The user's feedback after 2.1.0 went live (04.12.2026):
// - „die lvl ups kommen viel zu schnell … man muss mehr einsammeln umso höher das lvl“: a run had 40–80 card offers
//   and builds outgrew every zone („die gegner … halten kaum was aus obwohl zone 4“). From level 17 on every level
//   costs clearly more XP (CONFIG.xp.knee / late).
// - „mit einem run sollten ungefähr maximal 200-500 verdient werden können“, a first run in zone 1 „100-200“: the
//   credits of killed enemies come by time (CONFIG.pickups.creditFlow), caches and credit cards pay 40 %.
// The daily keeps the old curve and the old drops: older versions post to the same daily boards.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/config.js';
import * as G from '../src/game/index.js';
import { killEnemy } from '../src/game/combat.js';
import { spawnEnemy } from '../src/game/enemies.js';
import { creditFlow } from '../src/game/pickups.js';

// the curve of 2.0–2.1.0, spelled out
const old = (level) => Math.round(5 + 5 * (level - 1) + 0.12 * (level - 1) * (level - 1));
const total = (to, fn) => {
  let s = 0;
  for (let l = 1; l < to; l++) s += fn(l);
  return s;
};
// kills one enemy and books the credits it drops (pools are emptied, so thousands of kills fit)
const got = new WeakMap();
const dropped = (w) => got.get(w) || 0;
const kill = (w, type = 'brute', elite = false) => {
  killEnemy(w, spawnEnemy(w, type, w.player.x + 300, w.player.y, elite, false, null));
  let n = dropped(w);
  for (let i = 0; i < w.pickups.count; i++) if (w.pickups.items[i].alive && w.pickups.items[i].kind === 'credit') n += w.pickups.items[i].value;
  got.set(w, n);
  w.pickups.clear();
  w.enemies.sweep();
};

test('2.1.1: the first levels come as before, later ones need clearly more XP – the daily keeps the old curve', () => {
  const knee = CONFIG.xp.knee;
  assert.ok(knee >= 10 && knee <= 20, `the curve bends at level ${knee + 1}`);
  // a new player's first minutes are untouched
  for (let l = 1; l <= knee + 1; l++) assert.equal(G.xpForLevel(l), old(l), `level ${l}`);
  // then every level costs more than the one before, and more than it did
  for (let l = knee + 2; l <= 80; l++) {
    assert.ok(G.xpForLevel(l) > old(l), `level ${l} costs more than in 2.1.0`);
    assert.ok(G.xpForLevel(l) - G.xpForLevel(l - 1) > old(l) - old(l - 1), `level ${l}: the step grows faster`);
  }
  // what a run has to collect: level 30 ≈ 1.2 ×, level 40 ≈ 1.6 ×, level 50 ≈ 2.1 × the XP of 2.1.0
  const r = (l) => total(l, (x) => G.xpForLevel(x)) / total(l, old);
  assert.ok(r(30) > 1.12 && r(30) < 1.35, `level 30 needs ${r(30).toFixed(2)} × the XP`);
  assert.ok(r(40) > 1.45 && r(40) < 1.9, `level 40 needs ${r(40).toFixed(2)} × the XP`);
  assert.ok(r(50) > 1.9 && r(50) < 2.5, `level 50 needs ${r(50).toFixed(2)} × the XP`);
  // the daily: the 2.1.0 curve at every level, in the function and in a run
  for (let l = 1; l <= 80; l++) assert.equal(G.xpForLevel(l, true), old(l), `daily, level ${l}`);
  const d = G.createWorld({ seed: 'pace', daily: true });
  const w = G.createWorld({ seed: 'pace' });
  for (const [x, daily] of [[d, true], [w, false]]) {
    x.level = 30;
    x.xpToNext = G.xpForLevel(30, daily);
  }
  assert.equal(d.xpToNext, old(30));
  assert.ok(w.xpToNext > d.xpToNext * 1.5, `level 30 → 31: ${w.xpToNext} XP in a run, ${d.xpToNext} in the daily`);
});

test('2.1.1: the credits of killed enemies come by time – killing more does not pay more', () => {
  const flow = CONFIG.pickups.creditFlow;
  for (let i = 1; i < flow.length; i++) assert.ok(flow[i][0] > flow[i - 1][0] && flow[i][1] >= flow[i - 1][1], 'the table only rises');
  assert.equal(creditFlow(0), 0);
  assert.equal(creditFlow(90), 30);
  assert.equal(creditFlow(1e6), flow[flow.length - 1][1]);
  // the user's frame: about 80 by the 3rd portal, never more than ≈ 160 from the horde of one run (before zone,
  // heat and Schmuggler-Chip)
  assert.ok(creditFlow(180) >= 60 && creditFlow(180) <= 110);
  assert.ok(flow[flow.length - 1][1] <= 200);

  const w = G.createWorld({ seed: 'flow' });
  kill(w);
  assert.equal(dropped(w), 0, 'second 0: nothing is ready');
  w.time = 180;
  for (let i = 0; i < 20; i++) kill(w);
  assert.equal(dropped(w), 20 * CONFIG.pickups.creditFlowDrop, 'a kill drops its share, not everything');
  for (let i = 0; i < 2000; i++) kill(w);
  assert.equal(dropped(w), creditFlow(180), 'two thousand more kills: what the time allows and no more');
  assert.equal(w.creditFlowPaid, creditFlow(180));
  w.time = 240;
  for (let i = 0; i < 500; i++) kill(w);
  assert.equal(dropped(w), creditFlow(240), 'a minute later the next credits are ready');
  // an enemy that never dropped credits (credit 0) still drops none
  const none = Object.keys(CONFIG.enemies).find((k) => !(CONFIG.enemies[k].credit > 0));
  if (none) {
    w.time = 900;
    const before = dropped(w);
    kill(w, none);
    assert.equal(dropped(w), before, `${none} drops no credits`);
  }
});

test('2.1.1: the daily still drops credits by chance and pays its caches in full', () => {
  const d = G.createWorld({ seed: 'flow', daily: true });
  for (let i = 0; i < 2000; i++) kill(d);
  assert.ok(dropped(d) > 100, `2.000 kills at second 0 of a daily drop ${dropped(d)} credits`);
  assert.equal(d.creditFlowPaid, 0, 'the daily never touches the flow');
  assert.equal('cache' in d.mods, false);
});

test('2.1.1: a run saved by 2.1.0 continues – nothing is owed for the time already played', () => {
  const w = G.createWorld({ seed: 'snap' });
  w.time = 200;
  const data = G.snapshotWorld(w);
  const now = G.restoreWorld(JSON.parse(JSON.stringify(data)));
  assert.ok(now, 'a 2.1.1 snapshot restores');
  assert.equal(now.creditFlowPaid, 0);
  // the same snapshot without the new field = what 2.1.0 wrote
  const json = JSON.stringify(data);
  assert.ok(json.includes('"creditFlowPaid"'));
  const oldData = JSON.parse(json, (k, v) => (k === 'creditFlowPaid' ? undefined : v));
  const back = G.restoreWorld(oldData);
  assert.ok(back, 'a 2.1.0 snapshot restores');
  assert.equal(back.creditFlowPaid, creditFlow(200));
});
