// 2.1.2: harder zone bosses in zones 2–4, paid by their toughness, and a daily run that banks what a normal run
// banks. The user's feedback after 2.1.1 (05.12.2026):
// - „die bosskämpfe müssen im allgemeinen schwieriger werden. vor allem in weiteren zonen: also 1 kann so bleiben
//   aber zone zwei ist schwerer als die zuvor, drei noch schwerer und 4 nochmal schwerer“
// - „umso schwerer die zone bzw. die bosse, man nach dem bosskampf … auch etwas mehr credits verdienen kann damit
//   man nicht nur die leichte zone spielt … darf aber auch nicht viel mehr credit verdient werden“
// - the daily „verdient man das meiste“: it kept the credit drops of 2.1.0, so every attempt paid 2.7–6 × a normal
//   run. Its once-a-day reward stays; the run itself banks like a normal run (CONFIG.daily.runPay).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/config.js';
import * as G from '../src/game/index.js';
import { spawnBossAt, bossKilled } from '../src/game/bosses.js';
import { killEnemy } from '../src/game/combat.js';
import { spawnEnemy } from '../src/game/enemies.js';

const world = (z, o = {}) => G.createWorld({ seed: 'b212', zoneIndex: z, ...o });
const near = (a, b, msg, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${msg}: ${a}, want ${b}`);
const bossOf = (z) => CONFIG.bosses[CONFIG.zones[z].boss];
const hpOf = (z, o) => world(z, o).mods.bossHp * bossOf(z).hp;
const S = CONFIG.zoneStep;

test('2.1.2: zone 1 keeps its boss, zones 2–4 each get a clearly tougher one – more HP, faster patterns, harder hits', () => {
  assert.deepEqual([S.bossHp, S.bossRate, S.bossDamage], [0.2, 0.15, 0.15]);
  // 2.1.1: 26.000 / 52.200 / 60.682,5 / 66.495
  [26000, 62640, 84955.5, 106392].forEach((v, z) => near(hpOf(z), v, `${CONFIG.zones[z].name}: zone boss HP`, 1e-6));
  for (let z = 0; z < 4; z++) {
    const m = world(z).mods;
    near(m.bossRate, 1 + 0.15 * z, `${CONFIG.zones[z].name}: pattern speed`);
    near(m.bossDamage, 1 + 0.15 * z, `${CONFIG.zones[z].name}: boss damage`);
    // 2.1.1 had less than 17 % between two zone bosses (zone 3 → 4: 10 %)
    if (z > 1) assert.ok(hpOf(z) >= hpOf(z - 1) * 1.2, `${CONFIG.zones[z].name}: its boss holds ${hpOf(z) / hpOf(z - 1)} × the one before`);
  }
  assert.deepEqual([world(0).mods.bossRate, world(0).mods.bossDamage, world(0).mods.bossPay], [1, 1, 1], 'zone 1 is untouched');
});

test('2.1.2: heat still hardens the boss, and the step fades with it – a third is left at the heat cap of the zone', () => {
  assert.equal(S.bossHeatFade, 0.67);
  const off = { ...S };
  for (let z = 0; z < 4; z++) {
    const cap = CONFIG.zones[z].heatMax;
    const name = CONFIG.zones[z].name;
    let before = 0;
    for (let heat = 0; heat <= cap; heat++) {
      const m = world(z, { heat }).mods;
      const keep = 1 - 0.67 * (heat / cap);
      S.bossHp = 0;
      const plain = world(z, { heat }).mods.bossHp; // 2.1.1, heat included
      Object.assign(S, off);
      near(m.bossHp, plain * (1 + 0.2 * z * keep), `${name}, heat ${heat}: zone boss HP`);
      near(m.bossRate, 1 + 0.15 * z * keep, `${name}, heat ${heat}: pattern speed`);
      near(m.bossDamage, 1 + 0.15 * z * keep, `${name}, heat ${heat}: boss damage`);
      assert.ok(m.bossHp > before, `${name}: more heat, more boss HP (heat ${heat})`);
      assert.ok(m.bossHp >= plain, `${name}, heat ${heat}: never below 2.1.1`);
      before = m.bossHp;
      // the cache is paid by the boss at heat 0; heat pays through mods.credits alone
      near(m.bossPay, world(z).mods.bossPay, `${name}, heat ${heat}: boss pay`);
    }
  }
  // the hardest fight of the game: 2.1.1 had 146.289 HP, the full step would make it 234.062
  near(hpOf(3, { heat: 10 }), 146289 * (1 + 0.6 * 0.33), 'TEMPEST at heat 10', 1e-6);
});

test('2.1.2: only the zone boss – mini-bosses hit and act as before', () => {
  const w = world(3);
  const zone = spawnBossAt(w, CONFIG.zones[3].boss, 2, w.player.x + 300, w.player.y);
  const mini = spawnBossAt(w, CONFIG.zones[3].boss, 1, w.player.x - 300, w.player.y);
  assert.ok(zone && mini);
  const st = w.bossState.slots;
  near(st[zone.bossSlot].dmgMul, w.mods.damage * 1.45, 'zone boss: bullets and beams × mods.damage × bossDamage');
  near(st[mini.bossSlot].dmgMul, w.mods.damage, 'mini-boss: × mods.damage alone');
  near(zone.maxHp / mini.maxHp, w.mods.bossHp / w.mods.miniHp, 'the mini-boss keeps mods.miniHp', 1e-9);
});

test('2.1.2: the zone boss of a later zone runs its patterns faster – same seed, more bullets in the same time', () => {
  // the same boss in zone 1 and zone 4 of the same seed, 60 seconds each, the player standing still far away
  const shots = (z) => {
    const w = world(z, { meta: { pct: { maxHp: 50 } } });
    const e = spawnBossAt(w, 'boss1', 2, w.player.x, w.player.y - 260);
    assert.ok(e);
    e.hp = e.maxHp = 1e9; // never a phase change
    let n = 0;
    let last = -1;
    const input = { mx: 0, my: 0, ab: 0 };
    for (let i = 0; i < 60 * 60 && w.state !== 'dead'; i++) {
      if (w.state === 'levelup') {
        G.applyChoice(w, 0);
        continue;
      }
      G.stepWorld(w, 1 / 60, input);
      const act = w.bossState.slots[e.bossSlot].act;
      if (act >= 0 && last < 0) n++; // a pattern starts
      last = act;
      w.events.clear();
    }
    return { n };
  };
  const keep = S.bossRate;
  try {
    const a = shots(3);
    S.bossRate = 0;
    const b = shots(3);
    assert.ok(a.n > b.n, `zone 4 with the step: ${a.n} patterns in 60 s, without: ${b.n}`);
  } finally {
    S.bossRate = keep;
  }
});

test('2.1.2: a tougher zone boss pays more, by the square root of its HP – and never much', () => {
  assert.equal(S.bossPay, 0.5);
  const paid = [];
  for (let z = 0; z < 4; z++) {
    const w = world(z);
    const b = bossOf(z);
    near(w.mods.bossPay * w.mods.credits, Math.sqrt(hpOf(z) / 26000), `${CONFIG.zones[z].name}: cache factor`);
    const e = spawnBossAt(w, CONFIG.zones[z].boss, 2, w.player.x + 400, w.player.y);
    w.pickups.clear();
    bossKilled(w, e);
    let chest = 0;
    let cache = 0;
    for (let i = 0; i < w.pickups.count; i++) {
      const p = w.pickups.items[i];
      if (p.alive && p.kind === 'chest') chest += p.value;
      if (p.alive && p.kind === 'credit' && p.tier === 1) cache += p.value;
    }
    const f = CONFIG.run.cacheScale * Math.sqrt(hpOf(z) / 26000);
    assert.equal(chest, Math.round(b.chestCredits * f), `${CONFIG.zones[z].name}: chest`);
    assert.equal(cache, Math.round(b.credits * f), `${CONFIG.zones[z].name}: cache`);
    paid.push(chest + cache);
  }
  // 2.1.1: 80 / 92 / 104 / 120
  assert.deepEqual(paid, [80, 124, 144, 161]);
  for (let z = 1; z < 4; z++) {
    assert.ok(paid[z] > paid[z - 1] * 1.1, `${CONFIG.zones[z].name}: its boss pays more than the one before`);
    // „darf aber auch nicht viel mehr“: the pay grows far slower than the HP
    assert.ok(paid[z] / paid[0] < (hpOf(z) / hpOf(0)) * 0.7, `${CONFIG.zones[z].name}: pays ${paid[z] / paid[0]} × for ${hpOf(z) / hpOf(0)} × the HP`);
  }
  assert.ok(paid[3] <= paid[0] * 2.1, 'the last boss pays about twice the first, not more');
  // a mini-boss cache is not touched
  const w = world(3);
  const m = spawnBossAt(w, CONFIG.zones[3].boss, 1, w.player.x + 400, w.player.y);
  w.pickups.clear();
  bossKilled(w, m);
  let v = 0;
  for (let i = 0; i < w.pickups.count; i++) if (w.pickups.items[i].alive && w.pickups.items[i].kind !== 'xp') v += w.pickups.items[i].value;
  const off = world(3);
  const keep = { ...S };
  try {
    S.bossPay = 0;
    const m2 = spawnBossAt(off, CONFIG.zones[3].boss, 1, off.player.x + 400, off.player.y);
    off.pickups.clear();
    bossKilled(off, m2);
  } finally {
    Object.assign(S, keep);
  }
  let v2 = 0;
  for (let i = 0; i < off.pickups.count; i++) if (off.pickups.items[i].alive && off.pickups.items[i].kind !== 'xp') v2 += off.pickups.items[i].value;
  assert.equal(v, v2, 'mini-boss loot');
});

test('2.1.2: the daily fights the bosses of 2.0.3 – no step, no rate, no extra damage, no boss pay', () => {
  for (let z = 0; z < 4; z++) {
    const m = world(z, { daily: true }).mods;
    for (const k of ['bossRate', 'bossDamage', 'bossPay', 'cache']) assert.equal(k in m, false, `daily in ${CONFIG.zones[z].name}: no mods.${k}`);
    assert.equal(m.bossHp, CONFIG.zones[z].dailyBossHpMul ?? CONFIG.zones[z].bossHpMul ?? CONFIG.zones[z].hpMul, `daily in ${CONFIG.zones[z].name}: zone boss`);
  }
});

test('2.1.2: a daily run drops as before and banks what a normal run banks', () => {
  assert.equal(CONFIG.daily.runPay, 0.37);
  for (let z = 0; z < 4; z++) {
    const zone = CONFIG.zones[z];
    const d = world(z, { daily: true });
    const n = world(z);
    const want = 0.37 * (zone.creditMul / (zone.dailyCreditMul ?? zone.creditMul));
    near(d.mods.pay, want, `daily in ${zone.name}: mods.pay`);
    assert.equal(n.mods.pay, 1, 'a normal run banks every credit');
    assert.equal(d.mods.credits, zone.dailyCreditMul ?? zone.creditMul, 'the drops themselves keep the daily factor of 2.1.0');
  }
  // „wenn Credits eingesammelt werden dann müssen sie auch wirklich eingesammelt werden und da darf nicht einfach
  // stehen +0" (user, 05.12.2026): every coin a daily shows is worth whole credits, at least 1; the drops add up
  for (let z = 0; z < 4; z++) {
    const zone = CONFIG.zones[z];
    const d = world(z, { daily: true });
    const raw = world(z, { daily: true });
    raw.mods.pay = 1; // what 2.1.0 dropped
    const sum = (w) => {
      let v = 0;
      let seen = 0;
      let unseen = 0;
      for (let i = 0; i < w.pickups.count; i++) {
        const p = w.pickups.items[i];
        if (!p.alive || p.kind !== 'credit') continue;
        assert.ok(Number.isInteger(p.value) && p.value >= 0, `${zone.name}: a coin of ${p.value} credits`);
        v += p.value;
        if (p.value > 0) seen++;
        else unseen++;
      }
      return { v, seen, unseen, n: seen + unseen };
    };
    for (const w of [d, raw]) {
      w.time = 200;
      for (let i = 0; i < 400; i++) killEnemy(w, spawnEnemy(w, 'brute', w.player.x + 300 + i, w.player.y, i % 9 === 0, false, null));
    }
    const got = sum(d);
    const old = sum(raw);
    assert.equal(got.n, old.n, `${zone.name}: the same number of drops (the loot rolls are untouched)`);
    assert.ok(old.v > 50, `${zone.name}: 400 kills dropped ${old.v} credits in 2.1.0`);
    assert.ok(Math.abs(got.v - old.v * d.mods.pay) < 1, `${zone.name}: pays ${got.v}, ${old.v} × ${d.mods.pay}`);
    assert.ok(got.unseen > 0 && got.seen > 0, 'some drops pay nothing yet – they are coins of value 0');
    // walking over everything: whole credits, and no event for a coin of 0
    for (let i = 0; i < d.pickups.count; i++) {
      const p = d.pickups.items[i];
      if (p.alive && p.kind === 'credit') {
        p.x = d.player.x;
        p.y = d.player.y;
      } else p.alive = false;
    }
    d.events.clear();
    G.stepWorld(d, 1 / 60, { mx: 0, my: 0, ab: 0 });
    assert.equal(d.credits, got.v, `${zone.name}: banked`);
    const evs = d.events.items.slice(0, d.events.count).filter((e) => e.type === 'credit');
    assert.equal(evs.length, got.seen, 'one credit event per coin that pays');
    for (const e of evs) assert.ok(Number.isInteger(e.v) && e.v >= 1, `${zone.name}: a pickup shows +${e.v}`);
    // a normal run is untouched: no carry, every drop a coin
    const n = world(z);
    n.time = 200;
    for (let i = 0; i < 400; i++) killEnemy(n, spawnEnemy(n, 'brute', n.player.x + 300 + i, n.player.y, i % 9 === 0, false, null));
    assert.equal(sum(n).unseen, 0, 'a normal run has no unseen coins');
    assert.equal(n.payCarry, 0);
    // the boss cache and chest of the daily: whole credits, × pay
    const dz = world(z, { daily: true });
    const e = spawnBossAt(dz, zone.boss, 2, dz.player.x + 400, dz.player.y);
    dz.pickups.clear();
    bossKilled(dz, e);
    for (let i = 0; i < dz.pickups.count; i++) {
      const p = dz.pickups.items[i];
      if (!p.alive || !(p.kind === 'chest' || (p.kind === 'credit' && p.tier === 1))) continue;
      const base = p.kind === 'chest' ? bossOf(z).chestCredits : bossOf(z).credits;
      assert.equal(p.value, Math.max(1, Math.round(base * dz.mods.credits * dz.mods.pay)), `daily ${zone.name}: ${p.kind}`);
    }
  }
  // per zone a daily credit is worth 0.37 / 0.28 / 0.22 / 0.185 – the zone factors of a normal run stay in it
  const pays = [0, 1, 2, 3].map((z) => world(z, { daily: true }).mods.pay);
  for (let z = 0; z < 4; z++) {
    near(pays[z] * (CONFIG.zones[z].dailyCreditMul ?? CONFIG.zones[z].creditMul), 0.37 * CONFIG.zones[z].creditMul, `${CONFIG.zones[z].name}: drop factor × pay`);
  }
  assert.ok(pays[3] < pays[0] * 0.55, 'ION-STURM dropped 3 × in the daily and pays 1.5 × in a run');
});
