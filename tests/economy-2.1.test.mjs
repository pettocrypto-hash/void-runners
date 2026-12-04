// 2.1, the user's decision 11 (04.12.2026, „A und B“) after the run income was measured against the daily rewards
// (tools/balance/income-mix.mjs: late days brought ≈ 16.700 credits from runs against ≈ 2.500 from rewards):
//   A – the daily bonus, the daily challenge and the missions pay × the factor of the highest zone the profile has
//       opened (CONFIG.zones[i].rewardMul = 1 / 1,5 / 2,2 / 3; meta/shop.js zoneReward),
//   B – heat pays +10 % credits per level instead of +15 % (tests/balance-2.1.test.mjs holds the factors),
// and the collector skins cost what the user set the same day (5.000 … 35.000 instead of 6.000 … 150.000).
// Until then every one of these rewards paid its table value, whatever zone the player had reached.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/config.js';
import { dayKey } from '../src/core/time.js';
import { buySkin, skinCost } from '../src/meta/cosmetics.js';
import { claimLogin, loginReward, loginStatus } from '../src/meta/login.js';
import { claimMining, miningStatus } from '../src/meta/mining.js';
import { applyRunToMissions, missionView } from '../src/meta/missions.js';
import { defaultProfile, normalizeProfile } from '../src/meta/profile.js';
import { applyRunResult } from '../src/meta/progression.js';
import { grantReward } from '../src/meta/rewards.js';
import { creditsOf, zoneReward, zoneRewardMul } from '../src/meta/shop.js';
import { dailyModel, menuModel, missionsModel, shopModel } from '../src/meta/views.js';

const NOW = Date.UTC(2026, 11, 9, 12);
const MULS = [1, 1.5, 2.2, 3];

/** A fresh profile with `zones` zones unlocked. */
function profileAt(zones = 1) {
  const p = normalizeProfile(defaultProfile(NOW), { now: NOW });
  p.zonesUnlocked = zones;
  return p;
}

/** Today's missions of `p`, set by hand: [id, tier] pairs. */
function setMissions(p, list) {
  p.missions = { day: dayKey(NOW), list: list.map(([id, tier]) => ({ id, tier, progress: 0, done: false })), swaps: 0 };
}

let runNo = 0;
function summary(over = {}) {
  return {
    runId: 'eco-' + ++runNo,
    outcome: 'extracted',
    time: 150,
    kills: 200,
    level: 9,
    credits: 100,
    creditsKept: 100,
    retention: 0.3,
    heat: 0,
    bestCombo: 10,
    damageDealt: 5000,
    zoneIndex: 0,
    characterId: 'vex',
    seed: 'eco',
    daily: false,
    weapons: [{ id: 'plasma', level: 3, evolved: false, damage: 5000 }],
    passives: {},
    evolutions: [],
    enemyKills: { glitch: 200 },
    miniBossKills: 0,
    bossKilled: false,
    zoneCleared: false,
    chestsOpened: 0,
    revivesUsed: 0,
    abandoned: false,
    deathContext: null,
    ...over,
  };
}

test('zone rewards: the factor of the highest zone opened – 1 / 1,5 / 2,2 / 3, never below 1', () => {
  assert.deepEqual(CONFIG.zones.map((z) => z.rewardMul), MULS);
  MULS.forEach((m, i) => assert.equal(zoneRewardMul(profileAt(i + 1)), m, `${i + 1} zones`));
  for (let i = 1; i < MULS.length; i++) assert.ok(MULS[i] > MULS[i - 1], 'a later zone pays more');
  // a profile that says nothing or nonsense about its zones is in zone 1
  for (const odd of [null, undefined, {}, { zonesUnlocked: 0 }, { zonesUnlocked: -3 }, { zonesUnlocked: 'x' }, { zonesUnlocked: NaN }]) assert.equal(zoneRewardMul(odd), 1, JSON.stringify(odd));
  assert.equal(zoneRewardMul({ zonesUnlocked: 99 }), 3, 'more zones than there are: the last one');
  // a table without the factor, or with a broken one, pays the reward itself
  const z = CONFIG.zones[3];
  const keep = z.rewardMul;
  try {
    for (const bad of [undefined, null, NaN, Infinity, 0, 0.5, -2, '3']) {
      z.rewardMul = bad;
      const want = bad === '3' ? 3 : 1; // a number in a string still counts as that number
      assert.equal(zoneRewardMul(profileAt(4)), want, String(bad));
      assert.equal(zoneReward(profileAt(4), 150), 150 * want, String(bad));
    }
  } finally {
    z.rewardMul = keep;
  }
});

test('zone rewards: whole credits in steps of 10 once the factor applies, the table value in zone 1', () => {
  const at = (zones, credits) => zoneReward(profileAt(zones), credits);
  assert.deepEqual([80, 100, 150, 157, 250, 400, 600, 800].map((c) => at(1, c)), [80, 100, 150, 157, 250, 400, 600, 800], 'zone 1 pays the table, also an odd value');
  assert.deepEqual([80, 100, 150, 170, 250, 400, 600, 800].map((c) => at(2, c)), [120, 150, 230, 260, 380, 600, 900, 1200]);
  assert.deepEqual([80, 100, 150, 170, 250, 400, 600, 800].map((c) => at(3, c)), [180, 220, 330, 370, 550, 880, 1320, 1760]);
  assert.deepEqual([80, 100, 150, 170, 250, 400, 600, 800].map((c) => at(4, c)), [240, 300, 450, 510, 750, 1200, 1800, 2400]);
  // never less than the reward itself, and nothing from nothing
  for (const zones of [1, 2, 3, 4]) {
    for (const c of [1, 2, 3, 4, 7, 9]) assert.ok(at(zones, c) >= c, `${zones} zones, ${c} credits`);
    for (const bad of [0, -5, NaN, Infinity, null, undefined, '100']) assert.equal(at(zones, bad), 0, String(bad));
    assert.equal(at(zones, 150.9), zoneReward(profileAt(zones), 150), 'a fraction is dropped first');
  }
});

test('zone rewards: the daily bonus shows and pays the cycle × the factor – 2.200 credits a week in zone 1, 6.600 in ION-STURM', () => {
  const table = CONFIG.login.rewards.map((r) => r.credits);
  assert.deepEqual(table, [100, 150, 200, 250, 300, 400, 800]);
  const want = [table, [150, 230, 300, 380, 450, 600, 1200], [220, 330, 440, 550, 660, 880, 1760], [300, 450, 600, 750, 900, 1200, 2400]];
  for (let zones = 1; zones <= 4; zones++) {
    const p = profileAt(zones);
    const status = loginStatus(p, NOW);
    assert.deepEqual(status.rewards.map((r) => r.credits), want[zones - 1], `${zones} zones: the fields`);
    assert.deepEqual(status.rewards.map((r) => r.passXp), [0, 0, 50, 0, 80, 0, 150], `${zones} zones: pass XP stays`);
    assert.match(status.rewards[6].text, new RegExp('^' + String(want[zones - 1][6]).replace(/(\d)(\d{3})$/, '$1\\.$2') + ' Credits \\+ 150 Pass-XP$'));
    // seven days: every claim pays what its field showed
    let paid = 0;
    for (let d = 0; d < 7; d++) {
      const now = NOW + d * 86400000;
      const before = creditsOf(p);
      const shown = loginStatus(p, now).rewards[d].credits;
      const r = claimLogin(p, now);
      assert.equal(r.ok, true);
      assert.equal(r.reward.credits, shown, `${zones} zones, day ${d + 1}`);
      // the seventh claim also unlocks „Stammgast“, which pays on its own (and the same in every zone)
      const ach = r.achievements.reduce((sum, x) => sum + ((x.reward && x.reward.credits) || 0), 0);
      assert.equal(ach, d === 6 ? 500 : 0, 'achievements of the claim');
      assert.equal(creditsOf(p) - before, shown + ach);
      paid += shown;
    }
    assert.equal(paid, want[zones - 1].reduce((a, b) => a + b, 0));
  }
  assert.equal(want[0].reduce((a, b) => a + b, 0), 2200);
  assert.equal(want[3].reduce((a, b) => a + b, 0), 6600);
  // without a profile: the table itself (the 2.0.4 call)
  assert.deepEqual(table.map((_, i) => loginReward(i).credits), table);
});

test('zone rewards: a mission shows and pays its reward × the factor, the pass XP stays', () => {
  const want = [150, 230, 330, 450]; // „Extrahiere 1×“, 150 credits
  for (let zones = 1; zones <= 4; zones++) {
    const p = profileAt(zones);
    setMissions(p, [['extract', 0], ['kills', 2], ['tempest', 0]]);
    const view = missionView(p, NOW);
    assert.equal(view[0].reward, want[zones - 1], `${zones} zones: shown`);
    assert.equal(view[0].passXp, CONFIG.missions.passXp);
    assert.equal(view[0].rewardText, `${want[zones - 1]} Credits + 50 Pass-XP`);
    assert.equal(view[1].reward, [240, 360, 530, 720][zones - 1], 'kills, tier 2 (240)');
    assert.equal(view[2].reward, [600, 900, 1320, 1800][zones - 1], 'TEMPEST (600)');
    assert.deepEqual(missionsModel(p, NOW).list.map((m) => m.reward), view.map((m) => m.reward), 'the sheet shows the same');
    const before = creditsOf(p);
    const done = applyRunToMissions(p, summary(), NOW);
    assert.deepEqual(done.map((m) => [m.id, m.reward, m.passXp]), [['extract', want[zones - 1], 50]], `${zones} zones: paid`);
    assert.equal(creditsOf(p) - before, want[zones - 1]);
  }
});

test('zone rewards: a done mission keeps showing what it paid – whatever zone opens later, and after loading', () => {
  const p = profileAt(1);
  setMissions(p, [['extract', 0], ['kills', 2], ['tempest', 0]]);
  applyRunToMissions(p, summary(), NOW);
  assert.deepEqual(p.missions.list.map((e) => [e.id, e.done, e.paid]), [['extract', true, 150], ['kills', false, undefined], ['tempest', false, undefined]]);
  p.zonesUnlocked = 4; // ION-STURM opens later that day
  let view = missionView(p, NOW);
  assert.deepEqual(
    view.map((m) => [m.done, m.reward, m.rewardText]),
    [[true, 150, '150 Credits + 50 Pass-XP'], [false, 720, '720 Credits + 50 Pass-XP'], [false, 1800, '1.800 Credits + 50 Pass-XP']],
    'paid 150; the open ones now pay × 3',
  );
  // saved and loaded: the amount stays with the done mission; an open one never carries it
  const loaded = normalizeProfile(JSON.parse(JSON.stringify(p)), { now: NOW });
  assert.deepEqual(loaded.missions.list, [
    { id: 'extract', tier: 0, progress: 1, done: true, paid: 150 },
    { id: 'kills', tier: 2, progress: 200, done: false },
    { id: 'tempest', tier: 0, progress: 0, done: false },
  ]);
  assert.deepEqual(missionView(loaded, NOW).map((m) => m.reward), [150, 720, 1800]);
  // a mission booked before 2.1 has no amount: it paid the table value, with no factor
  const old = profileAt(4);
  old.missions = { day: dayKey(NOW), list: [{ id: 'survive', tier: 2, progress: 300, done: true }, { id: 'combo', tier: 2, progress: 57, done: false }], swaps: 0 };
  view = missionView(normalizeProfile(JSON.parse(JSON.stringify(old)), { now: NOW }), NOW);
  assert.deepEqual(view.map((m) => m.reward), [280, 780], 'done under 2.0.4: 280, never „+840“');
  // nonsense in a save is no amount
  for (const bad of [-5, 0, NaN, 'x', null, 1e12]) {
    const q = profileAt(2);
    q.missions = { day: dayKey(NOW), list: [{ id: 'extract', tier: 0, progress: 1, done: true, paid: bad }, { id: 'kills', tier: 0, progress: 0, done: false, paid: 999 }], swaps: 0 };
    const list = normalizeProfile(JSON.parse(JSON.stringify(q)), { now: NOW }).missions.list;
    assert.equal(list[1].paid, undefined, 'an open mission paid nothing');
    if (bad === 1e12) assert.equal(list[0].paid, 999999999, 'capped like the balance');
    else assert.equal(list[0].paid, undefined, String(bad));
  }
});

test('zone rewards: the daily challenge pays 150 credits × the factor once a day; menu and sheet promise what it pays', () => {
  const want = [150, 230, 330, 450];
  for (let zones = 1; zones <= 4; zones++) {
    const p = profileAt(zones);
    setMissions(p, []);
    assert.equal(menuModel(p, NOW).daily.rewardText, `${want[zones - 1]} Credits + 80 Pass-XP`, `${zones} zones: menu`);
    const sheet = dailyModel(p, NOW).reward;
    assert.deepEqual([sheet.credits, sheet.passXp], [want[zones - 1], 80], `${zones} zones: sheet`);
    const first = applyRunResult(p, summary({ daily: true }), { now: NOW });
    assert.deepEqual(first.daily.reward, { credits: want[zones - 1], passXp: 80 }, `${zones} zones: paid`);
    const again = applyRunResult(p, summary({ daily: true }), { now: NOW + 60000 });
    assert.equal(again.daily.reward, null, 'once a day');
  }
});

test('zone rewards: a run that opens the next zone is paid with its factor – the zone opens before missions and daily are booked', () => {
  const p = profileAt(1);
  setMissions(p, [['extract', 0]]);
  const reward = applyRunResult(p, summary({ bossKilled: true, zoneCleared: true }), { now: NOW });
  assert.equal(p.zonesUnlocked, 2);
  assert.deepEqual(reward.missions.map((m) => m.reward), [230], 'SYNTH-WÜSTE is open: × 1,5');
  // a boss beaten in the daily opens nothing the profile could not reach – and so raises nothing
  const d = profileAt(1);
  setMissions(d, []);
  const daily = applyRunResult(d, summary({ daily: true, zoneIndex: 2, bossKilled: true, zoneCleared: true }), { now: NOW });
  assert.equal(d.zonesUnlocked, 1);
  assert.equal(daily.daily.reward.credits, 150);
});

test('zone rewards: only these three – mining, a plain reward and the run itself pay the same in every zone', () => {
  const a = profileAt(1);
  const b = profileAt(4);
  for (const p of [a, b]) {
    setMissions(p, []);
    p.upgrades.mining = 2;
    claimMining(p, NOW);
  }
  const later = NOW + 5 * 3600000;
  assert.ok(miningStatus(a, later).amount > 0);
  assert.equal(miningStatus(b, later).amount, miningStatus(a, later).amount, 'mining');
  assert.equal(grantReward(b, { credits: 100, passXp: 40 }, NOW).credits, 100, 'rewards.grantReward itself adds what it is given');
  const ra = applyRunResult(a, summary(), { now: later });
  const rb = applyRunResult(b, summary(), { now: later });
  assert.equal(rb.creditsKept, ra.creditsKept, 'what the run kept');
  assert.equal(rb.passXp, ra.passXp, 'pass XP of the run');
  assert.deepEqual(rb.achievements.map((x) => [x.id, x.reward && x.reward.credits]), ra.achievements.map((x) => [x.id, x.reward && x.reward.credits]), 'achievements');
});

test('2.1: the collector skins cost what the user set – four at 5.000, two at 10.000, 20.000 and 35.000; Hologramm stays', () => {
  const want = { sunset: 5000, matrix: 5000, aurora: 5000, cobalt: 5000, volt: 10000, heartbeat: 10000, ember: 20000, prismatic: 35000, holo: 35000 }; // Hologramm: 35.000 as well (the user's second message that evening; 2.0.4: 200.000)
  for (const [id, cost] of Object.entries(want)) assert.equal(skinCost(id), cost, id);
  const forCredits = Object.keys(CONFIG.cosmetics.skins).filter((id) => CONFIG.cosmetics.skins[id].source === 'shop');
  assert.deepEqual(forCredits.sort(), Object.keys(want).sort(), 'no other skin is sold for credits');
  assert.equal(forCredits.reduce((sum, id) => sum + skinCost(id), 0), 130000, 'all nine (2.0.4: 663.000)');
  // the shop shows and takes these prices
  const p = profileAt(1);
  p.credits = 5000;
  const row = shopModel(p, null, NOW).skins.find((k) => k.id === 'cobalt');
  assert.equal(row.cost, 5000);
  assert.equal(row.affordable, true, 'Kobalt for 5.000 (2.0.4: 50.000)');
  assert.equal(buySkin(p, 'cobalt').ok, true);
  assert.equal(creditsOf(p), 0);
  assert.equal(buySkin(p, 'volt').reason, 'credits');
});
