// 2.0 QA, player report "Kernboost: you can keep buying but the damage does not go up" (audit
// meta-economy #3 and #6, texts #13): a hit is never rounded, so every Kernboost level counts; the run
// summary carries the whole output (overkill included) and the build's damage multiplier, and the
// results screen shows both; the German UI names the daily one way.
// 2.0.1: the hit that takes the last HP kills (no float sliver); only the multiplier proves a purchase
// (the total follows the horde); in landscape the damage tile shows the total's short form.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CONFIG } from '../src/config.js';
import * as G from '../src/game/index.js';
import { damageEnemy } from '../src/game/combat.js';
import { spawnEnemy } from '../src/game/enemies.js';
import { addWeapon, setPassiveLevel, setWeaponLevel } from '../src/game/upgrades.js';
import { setConfig } from '../src/ui/data.js';
import { damageTile } from '../src/ui/screens/results.js';
import { createDocument } from './fake-dom.mjs';
import { loadCss, valueOf } from './css-cascade.mjs';

setConfig(CONFIG);
const DT = 1 / 60;

/** A world with one tough enemy next to the player and no crits (a hit is exactly what is passed). */
function dummy(meta = null) {
  const w = G.createWorld({ seed: 'dmg-dummy', meta, view: { w: 400, h: 760 } });
  w.stats.crit = 0;
  const e = spawnEnemy(w, 'brute', w.player.x + 80, w.player.y, false, false, null);
  e.hp = e.maxHp = 1e6;
  w.events.clear();
  return { w, e };
}

test('damage: a hit keeps its fraction – every Kernboost level adds damage per hit', () => {
  // plasma level 1 (10 damage) with Waffenkalibrierung 5 (+30 %) and Kernboost 0 … 25 (+2 % each):
  // rounded per hit it took 13 HP at Kernboost 0, 1 and 2 – the bought levels changed nothing
  let prev = 0;
  for (let k = 0; k <= CONFIG.shop.overclock.maxLevel; k++) {
    const { w, e } = dummy({ pct: { damage: 0.3 + 0.02 * k } });
    const raw = CONFIG.weapons.plasma.base.dmg * w.stats.damage;
    const dealt = damageEnemy(w, e, raw, 1, 0, 0, null);
    const taken = 1e6 - e.hp;
    assert.ok(Math.abs(taken - raw) < 1e-6, `Kernboost ${k}: the hit takes ${taken} HP, not ${raw}`);
    assert.ok(taken > prev, `Kernboost ${k}: ${taken} HP per hit is no more than level ${k - 1} (${prev})`);
    prev = taken;
    assert.ok(Math.abs(dealt - raw) < 1e-6);
    assert.ok(Math.abs(w.damageDealt - raw) < 1e-6 && Math.abs(w.damageOutput - raw) < 1e-6);
    // the damage number gets the exact value (render/sprites.drawNumber rounds what it draws)
    const hit = w.events.items.slice(0, w.events.count).find((ev) => ev.type === 'hit');
    assert.ok(hit && Math.abs(hit.v - raw) < 1e-9, 'hit event value');
  }
  // still at least 1 per hit (a PHALANX shield or a long chain falloff never makes a hit worthless)
  const { w, e } = dummy();
  damageEnemy(w, e, 0.3, 1, 0, 0, null);
  assert.equal(1e6 - e.hp, 1);
});

test('damage: damageOutput counts every hit in full, damageDealt stops at the HP left (overkill)', () => {
  const { w, e } = dummy();
  e.hp = e.maxHp = 5;
  const dealt = damageEnemy(w, e, 50, 1, 0, 0, null);
  assert.equal(dealt, 5, 'dealt = the HP it had');
  assert.equal(e.alive, false);
  assert.equal(w.damageDealt, 5);
  assert.equal(w.damageOutput, 50);
  const s = G.getRunSummary(w);
  assert.equal(s.damageDealt, 5);
  assert.equal(s.damageOutput, 50);
});

test('damage: the hit that takes the last HP kills – the kept fraction leaves no float sliver (2.0.1)', () => {
  // 25 hits of 7.2 are exactly 180; subtracted one by one in floating point they left 4.4e-14 HP, and the
  // enemy walked and shot on until the next hit (measured in bot runs: up to 1.5 s, a shooter among them)
  const { w, e } = dummy();
  e.hp = e.maxHp = 180;
  for (let i = 1; i < 25; i++) damageEnemy(w, e, 7.2, 1, 0, 0, null);
  assert.equal(e.alive, true, 'alive before the last hit');
  damageEnemy(w, e, 7.2, 1, 0, 0, null);
  assert.equal(e.alive, false, 'the 25th hit kills');
  assert.equal(e.hp, 0);
  assert.equal(w.kills, 1);
  assert.equal(Math.round(w.damageDealt), 180);
  // real HP left is no noise: half a point survives (the next hit takes at least 1)
  const d = dummy();
  d.e.hp = d.e.maxHp = 10.5;
  damageEnemy(d.w, d.e, 10, 1, 0, 0, null);
  assert.equal(d.e.alive, true);
  assert.ok(Math.abs(d.e.hp - 0.5) < 1e-9, `${d.e.hp} HP left`);
});

test('summary: damageMult is the build damage multiplier (shop upgrades and Kernboost; 1 in the daily)', () => {
  assert.equal(G.getRunSummary(G.createWorld({ seed: 'm0' })).damageMult, 1);
  assert.equal(G.getRunSummary(G.createWorld({ seed: 'm1', meta: { pct: { damage: 0.3 } } })).damageMult, 1.3);
  // Waffenkalibrierung 5 + Kernboost 25
  assert.equal(G.getRunSummary(G.createWorld({ seed: 'm2', meta: { pct: { damage: 0.3 + 0.5 } } })).damageMult, 1.8);
  // the daily ignores the shop (createWorld daily: meta null)
  assert.equal(G.getRunSummary(G.createWorld({ seed: 'm3', daily: true, meta: { pct: { damage: 0.8 } } })).damageMult, 1);
  // passives count too (Energiezelle 2: +20 %; setPassiveLevel rebuilds world.stats)
  const w = G.createWorld({ seed: 'm4', meta: { pct: { damage: 0.3 } } });
  setPassiveLevel(w, 'cell', 2);
  assert.equal(G.getRunSummary(w).damageMult, 1.5);
});

test('run: one Kernboost level shows up in the output when the HP does not run out (JÄGER with endless HP)', () => {
  // Same seed, a boss that never dies, no horde: both runs fire the same hits at the same moments, so the
  // whole output follows the multiplier exactly – also for one level (×1.80 → ×1.82: plasma level 2 hits
  // 27 → 27.3, which per-hit rounding turned into 27 → 27).
  // 2.0.1: only here. In a real run the total follows the horde the run spawned – measured (VOID-KERN,
  // heat 3, max meta, 300 s): Kernboost 0 → 1 moved it 694.374 → 692.885, 0 → 25 +5 % for +28 % per hit.
  // The multiplier ("×1,82 pro Treffer") is the sign of a purchase the results screen can promise.
  const out = [];
  for (const k of [0, 1, 25]) {
    const w = G.createWorld({ seed: 'kb-boss', meta: { add: { crit: 0.15 }, pct: { damage: 0.3 + 0.5 + 0.02 * k, bossDamage: 0.3 } }, view: { w: 400, h: 866 } });
    w.debug.god = true;
    w.xpToNext = 1e12; // no level-up screens
    w.director.acc = -1e9; // no horde
    w.nextPortalAt = 1e9;
    w.nextMiniBossAt = 1e9;
    w.bossState.zoneSpawned = true;
    setWeaponLevel(w, w.weapons[0], 2); // plasma level 2: 15 damage
    const b = G.cheats.spawnBoss(w, 'mini');
    b.hp = b.maxHp = 1e9;
    const input = { mx: 0, my: 0 };
    for (let i = 0; i < 15 / DT; i++) {
      G.botInput(w, input);
      G.stepWorld(w, DT, input);
      w.events.clear();
    }
    assert.equal(w.state, 'playing');
    out.push({ k, mult: w.stats.damage, s: G.getRunSummary(w), raw: w.damageOutput });
  }
  const [k0, k1, k25] = out;
  assert.ok(k0.raw > 400, `the boss was hit (${k0.raw})`);
  assert.equal(k0.s.damageMult, 1.8);
  assert.equal(k1.s.damageMult, 1.82);
  assert.equal(k25.s.damageMult, 2.3);
  for (const r of [k1, k25]) {
    const want = k0.raw * (r.mult / k0.mult);
    assert.ok(Math.abs(r.raw - want) < 1e-6 * want, `Kernboost ${r.k}: output ${r.raw}, ${want} expected (× ${r.mult} / ${k0.mult})`);
  }
  assert.ok(k1.s.damageOutput > k0.s.damageOutput, 'against endless HP one Kernboost level raises the total');
});

test('run: the results total is the sum of the damage numbers; it includes the overkill', () => {
  const w = G.createWorld({ seed: 'sum-1', characterId: 'nova', zoneIndex: 1, meta: { pct: { damage: 0.8 }, weapons: ['railgun', 'mines'] }, view: { w: 400, h: 866 } });
  w.debug.god = true;
  w.bot = { extractAt: 0, extractFinal: false };
  addWeapon(w, 'railgun');
  const input = { mx: 0, my: 0 };
  let shown = 0;
  while (w.time < 120) {
    if (w.state === 'levelup') {
      G.applyChoice(w, G.botChoose(w));
      continue;
    }
    if (w.state !== 'playing') break;
    G.botInput(w, input);
    G.stepWorld(w, DT, input);
    for (let i = 0; i < w.events.count; i++) if (w.events.items[i].type === 'hit') shown += w.events.items[i].v;
    w.events.clear();
  }
  const s = G.getRunSummary(w);
  assert.equal(w.events.dropped, 0, 'no hit event lost');
  assert.ok(w.time >= 119, `the run lasted (${w.time})`);
  assert.equal(s.damageOutput, Math.round(shown), 'the summary total = every damage number of the run');
  assert.ok(s.damageOutput > s.damageDealt * 1.05, `overkill counted: ${s.damageOutput} vs capped ${s.damageDealt}`);
  assert.equal(s.damageMult, Math.round(w.stats.damage * 100) / 100);
});

test('results: the damage tile shows the whole output and the multiplier per hit', () => {
  const html = damageTile({ damageDealt: 1258626, damageOutput: 1461346, damageMult: 2.3 });
  assert.match(html, /<b class="vr-stat-long">1\.461\.346<\/b><b class="vr-stat-short">1,46M<\/b>/, 'the uncapped total (and its short form)');
  assert.match(html, /×2,30 pro Treffer/, 'the multiplier, two decimals');
  assert.doesNotMatch(html, /1\.258\.626/);
  // a fallback summary (main.js fallbackSummary) without the new fields: the capped total, no multiplier;
  // below 100.000 the short form is the number itself – one form
  const old = damageTile({ damageDealt: 96011 });
  assert.match(old, /<b>96\.011<\/b>/);
  assert.doesNotMatch(old, /pro Treffer/);
});

test('results in landscape: the damage tile shows the short total ("694K", "1,00M"), portrait every digit (2.0.1)', () => {
  // A fifth of the landscape row leaves the number ≈ 56 px at 740 × 360 and 68 px at 844 × 390 (22 px
  // digits): "694.374" and "1.000.148" were cut with an ellipsis. The short form has at most five signs.
  const CSS = loadCss();
  const tile = (landscape, total) => {
    const doc = createDocument();
    if (landscape) doc.documentElement.className = 'vr-landscape';
    const box = doc.createElement('div');
    box.className = 'vr-stats';
    box.innerHTML = damageTile({ damageDealt: Math.round(total * 0.8), damageOutput: total, damageMult: 2.3 });
    doc.body.appendChild(box);
    return { long: box.querySelector('.vr-stat-long'), short: box.querySelector('.vr-stat-short') };
  };
  for (const [total, want] of [
    [694374, '694K'],
    [1000148, '1,00M'],
    [3948771, '3,94M'],
    [12345678, '12,3M'],
  ]) {
    const land = tile(true, total);
    assert.equal(land.short.textContent, want);
    assert.ok(want.length <= 5, want);
    for (const env of [{ w: 640, h: 360 }, { w: 740, h: 360 }, { w: 844, h: 390 }, { w: 932, h: 430 }]) {
      assert.equal(valueOf(CSS, land.long, 'display', env), 'none', `${env.w} × ${env.h}: no full number`);
      assert.equal(valueOf(CSS, land.short, 'display', env), 'block', `${env.w} × ${env.h}: the short form`);
      assert.equal(valueOf(CSS, land.short, 'font-size', env), '22px', 'the tile number style (.vr-stat b), not the label');
    }
    const port = tile(false, total);
    for (const env of [{ w: 320, h: 568 }, { w: 360, h: 780 }, { w: 412, h: 915 }]) {
      assert.equal(valueOf(CSS, port.long, 'display', env), 'block', `portrait ${env.w}: every digit`);
      assert.equal(valueOf(CSS, port.short, 'display', env), 'none', `portrait ${env.w}: no short form`);
    }
  }
});

test('dev preview: the results fixtures carry the whole output and the multiplier (2.0.1: QA shots never showed "×… pro Treffer")', () => {
  const src = readFileSync(new URL('../dev/ui-preview.js', import.meta.url), 'utf8');
  for (const name of ['SUMMARY_DEAD', 'SUMMARY_EXTRACTED']) {
    const block = new RegExp(`const ${name} = \\{([\\s\\S]*?)\\n\\};`).exec(src);
    assert.ok(block, name);
    const value = (key) => Number((new RegExp(`\\n  ${key}: ([\\d.]+)`).exec(block[1]) || [])[1]);
    assert.ok(value('damageOutput') > value('damageDealt'), `${name}: damageOutput ${value('damageOutput')}, damageDealt ${value('damageDealt')}`);
    assert.ok(value('damageMult') >= 1, `${name}: damageMult ${value('damageMult')}`);
  }
});

test('texts: the German UI calls the daily DAILY everywhere (no TAGES-CHALLENGE next to DAILY-ERGEBNIS)', () => {
  for (const f of ['results.js', 'portal.js']) {
    const src = readFileSync(new URL(`../src/ui/screens/${f}`, import.meta.url), 'utf8');
    assert.doesNotMatch(src, /t\('TAGES-CHALLENGE'\)/, f);
    assert.match(src, /t\('DAILY CHALLENGE'\)/, f);
  }
});
