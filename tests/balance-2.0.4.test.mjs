// 2.0.4 difficulty (user feedback 04.12.2026: „man bekommt zu schnell zu viele Credits, und die Bosse sind nach
// einem Versuch besiegt“). Measured with the real game and meta code (chained careers, bots of several skills;
// PLAN-SCHWIERIGKEIT.md, ARCHITECTURE.md §30): a skilled player's first run kept ≈ 5.000 credits, 3.750 of them
// from ten one-time achievements; SANDWURM, VOID-HERZ and TEMPEST fell in the first attempt 47 of 48 times.
// Three changes – no id, list, level or price changes and rewards already paid stay paid, but bought ability
// levels hit bosses weaker too (TEMPEST with all three at level 5, bot: ≈ 10 → ≈ 32 s): the one-time rewards
// about halved (here), the zone bosses of zones 2–4 with 35 % more HP (here), and the special abilities hit
// bosses on a fixed scale (abilities.test.mjs; TEMPEST with abilities: sim.test.mjs, 'balance 2.0.4: TEMPEST …').
// The daily keeps the 2.0.3 rules, and ERFOLGE shows no amount for an unlocked achievement (both here).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/config.js';
import { createWorld, useAbility } from '../src/game/index.js';
import { spawnBossAt } from '../src/game/bosses.js';
import { achievementsView } from '../src/meta/achievements.js';
import { defaultProfile } from '../src/meta/profile.js';

const ach = (id) => CONFIG.achievements.find((a) => a.id === id);
const pay = (ids) => ids.reduce((n, id) => n + ach(id).reward.credits, 0);
// what a first run through OVERSEER unlocks, and the chain of the first days after it
const FIRST_RUN = ['extract1', 'kills1k', 'mini1', 'boss1', 'phalanx1', 'combo100', 'combo500', 'level30', 'evolve1', 'book50'];
const FIRST_DAYS = ['boss2', 'boss3', 'boss4', 'allBosses', 'funke500', 'kills10k', 'mini10', 'earn10k'];

test('2.0.4: the one-time rewards of a first run and of the first days are about halved; ids, goals and skins stay', () => {
  assert.ok(pay(FIRST_RUN) <= 2000, `the ten achievements of a first run pay ${pay(FIRST_RUN)} credits (2.0.3: 3.750)`);
  assert.ok(pay(FIRST_DAYS) <= 7000, `the chain of the first days pays ${pay(FIRST_DAYS)} credits (2.0.3: 11.900)`);
  // every achievement still pays credits – except the 2.2 relic ones: a title, never credits (PLAN-2.2.md §2), and
  // the 2.2 C weekly one: its skin, never credits (the tiers already pay), and the 2.2 A abyss ones: a title or, at
  // depth 25, the skin – never credits (PLAN-2.2.md §1); the skins of the boss chain stay
  const SKIN_ONLY = ['weekly4'];
  const isAbyss = (a) => a.stat === 'abyssDepth';
  for (const a of CONFIG.achievements) {
    if (a.relic) assert.ok(!('credits' in a.reward) && typeof a.reward.title === 'string' && a.reward.title !== '', `${a.id}: a title only`);
    else if (isAbyss(a)) assert.ok(Object.keys(a.reward).length === 1 && ((typeof a.reward.title === 'string' && a.reward.title !== '') || a.reward.skin === 'abyssal'), `${a.id}: a title or the abyss skin only`);
    else if (SKIN_ONLY.includes(a.id)) assert.deepEqual(Object.keys(a.reward), ['skin'], `${a.id}: a skin only`);
    else assert.ok(a.reward.credits >= 100, `${a.id}: ${a.reward.credits}`);
  }
  assert.deepEqual(CONFIG.achievements.filter((a) => !a.relic && !isAbyss(a) && !('credits' in a.reward)).map((a) => a.id), SKIN_ONLY, 'no other achievement without credits');
  assert.deepEqual(CONFIG.achievements.filter(isAbyss).map((a) => a.n), [5, 10, 15, 20, 25], 'the abyss ladder');
  assert.deepEqual(['boss4', 'funke500', 'allBosses'].map((id) => ach(id).reward.skin), ['stormrider', 'glitch', 'worldbreaker']);
  // goals unchanged (only reward.credits moved)
  assert.deepEqual(
    [...FIRST_RUN, ...FIRST_DAYS].map((id) => [ach(id).stat, ach(id).n]),
    [
      ['extractions', 1], ['kills', 1000], ['miniBossKills', 1], ['zoneClear0', 1], ['kills_phalanx', 1], ['bestCombo', 100],
      ['bestCombo', 500], ['bestLevel', 30], ['evolutions', 1], ['collectionPct', 50], ['zoneClear1', 1], ['zoneClear2', 1],
      ['zoneClear3', 1], ['zonesCleared', 4], ['kills_funke', 500], ['kills', 10000], ['miniBossKills', 10], ['creditsEarned', 10000],
    ],
  );
});

test('2.0.4: the zone bosses of zones 2–4 have 35 % more HP; zone 1 and the mini-bosses stay as in 2.0.3 (before the 2.1 zone step)', () => {
  // 2.0.3: zone.bossHpMul 1 / 1,2 / 1,45 / 1,55; the mini-bosses used bossHpMul, ION-STURM its own miniHpMul 1,2
  const OLD = [
    { boss: 1, mini: 1 },
    { boss: 1.2, mini: 1.2 },
    { boss: 1.45, mini: 1.45 },
    { boss: 1.55, mini: 1.2 },
  ];
  assert.equal(CONFIG.zones.length, OLD.length);
  // 2.1 puts a step per zone on top (CONFIG.zoneStep, tests/balance-2.1.test.mjs); this is the base it counts on
  const keep = { ...CONFIG.zoneStep };
  try {
    CONFIG.zoneStep.hp = 0;
    CONFIG.zoneStep.bossHp = 0; // 2.1.2: and a step for the zone boss alone (tests/boss-2.1.2.test.mjs)
    for (const heat of [0, 7]) {
      for (let z = 0; z < OLD.length; z++) {
        const w = createWorld({ seed: 'zb', zoneIndex: z, heat });
        // 2.1: a run plays at most at its zone's heat cap (zone 1: 3, zone 2: 5) – w.heat is what it plays at
        const h = 1 + w.heat * CONFIG.heat.hp;
        const name = `${CONFIG.zones[z].name}, heat ${w.heat}`;
        const want = OLD[z].boss * (z === 0 ? 1 : 1.35);
        assert.ok(Math.abs(w.mods.bossHp / h - want) < 0.005, `${name}: zone boss × ${w.mods.bossHp / h}, want ≈ ${want}`);
        assert.ok(Math.abs(w.mods.miniHp / h - OLD[z].mini) < 1e-9, `${name}: mini-bosses × ${w.mods.miniHp / h} as in 2.0.3`);
      }
    }
  } finally {
    Object.assign(CONFIG.zoneStep, keep);
  }
});

test('2.0.4: the daily keeps the 2.0.3 boss rules – 2.0.1–2.0.3 still post to the same daily boards', () => {
  // review 04.12.2026: the worker takes daily runs from MIN_VERSION 2.0.1 on, one board per day, and the daily
  // promises the same world for all (user decision 03.12.2026). So the daily keeps the 2.0.3 zone-boss HP
  // (zones[].dailyBossHpMul) and the abilities hit bosses there as in 2.0.3; outside the daily the 2.0.4 rules hold.
  const OLD_BOSS = [1, 1.2, 1.45, 1.55];
  const OLD_MINI = [1, 1.2, 1.45, 1.2];
  for (let z = 0; z < CONFIG.zones.length; z++) {
    const w = createWorld({ seed: 'daily-2026-12-16', daily: true, zoneIndex: z });
    assert.equal(w.mods.bossHp, OLD_BOSS[z], `daily zone ${z + 1}: the zone boss as in 2.0.3`);
    assert.equal(w.mods.miniHp, OLD_MINI[z], `daily zone ${z + 1}: the mini-bosses as in 2.0.3`);
  }
  // NOVA on TEMPEST at director 8: in the daily × director × zone HP as in 2.0.3, outside capped at bossDirector
  const A = CONFIG.abilities;
  const nova = (daily) => {
    const w = createWorld({ seed: 'ab', zoneIndex: 3, daily });
    for (let i = 0; i < w.enemies.count; i++) w.enemies.items[i].alive = false;
    w.enemies.sweep();
    w.weapons.length = 0;
    w.stats.crit = 0;
    w.director.hpMul = 8;
    const boss = spawnBossAt(w, 'boss4', 2, w.player.x + 90, w.player.y);
    const h = boss.hp;
    assert.equal(useAbility(w, 'nova'), true);
    return { w, lost: h - boss.hp };
  };
  const d = nova(true);
  const want = A.nova.damage * 8 * d.w.mods.hp * d.w.stats.damage;
  assert.ok(Math.abs(d.lost - want) < 1e-6, `daily: TEMPEST lost ${d.lost}, 2.0.3 rule ${want}`);
  const n = nova(false);
  const capped = A.nova.damage * Math.min(8, A.bossDirector) * n.w.mods.bossHp * n.w.stats.damage;
  assert.ok(Math.abs(n.lost - capped) < 1e-6, `normal run: TEMPEST lost ${n.lost}, 2.0.4 rule ${capped}`);
  // 2.1: a normal run puts the zone step on the 2.0.4 zone boss (bossHpMul + 2.0.3 HP × step × zone index)
  const z4 = CONFIG.zones[3];
  // 2.1.2: × the zone boss's own step (heat 0 here)
  assert.equal(n.w.heat, 0);
  assert.ok(Math.abs(n.w.mods.bossHp - (z4.bossHpMul + z4.dailyBossHpMul * CONFIG.zoneStep.hp * 3) * (1 + CONFIG.zoneStep.bossHp * 3)) < 1e-9, 'normal run: the 2.0.4 zone boss plus the 2.1 zone step, × the 2.1.2 boss step');
  assert.ok(n.w.mods.bossHp >= z4.bossHpMul && z4.bossHpMul > d.w.mods.bossHp, 'normal run: never the 2.0.3 zone boss of the daily');
});

test('2.0.4: ERFOLGE shows no credit amount for an unlocked achievement – a 2.0.3 player got the old one', () => {
  // review 04.12.2026: the profile keeps only the unlock time, not what was paid. „1.500 Credits · ERHALTEN“ next to
  // Sturmbrecher would read as a cut after the fact for a player who got 2.500 in 2.0.3. An open achievement still
  // shows what it pays; the skin an unlocked one gave stays shown.
  const NOW = Date.UTC(2026, 11, 3, 12);
  const p = defaultProfile(NOW);
  p.achievements = { extract1: NOW, boss1: NOW, boss4: NOW };
  const view = Object.fromEntries(achievementsView(p).map((a) => [a.id, a]));
  for (const id of ['extract1', 'boss1', 'boss4']) {
    assert.equal(view[id].unlocked, true, id);
    assert.equal(view[id].reward.credits, undefined, id);
    assert.doesNotMatch(view[id].rewardText, /Credits/, id);
  }
  assert.equal(view.extract1.rewardText, '', 'no chip at all');
  assert.equal(view.boss4.reward.skin, 'stormrider');
  assert.match(view.boss4.rewardText, /Sturmreiter/);
  assert.equal(view.boss2.unlocked, false);
  assert.equal(view.boss2.reward.credits, ach('boss2').reward.credits, 'an open one shows what it pays');
  assert.match(view.boss2.rewardText, /Credits/);
  assert.equal(ach('boss4').reward.credits, 1500, 'the view never touches CONFIG');
});
