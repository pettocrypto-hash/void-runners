// 2.1 skin bonuses (user decision 04.12.2026, evening): Hologramm costs 35.000 like Prismenbruch, and both give
// +10 % damage; the two skins for money – Neon-Geist (now 9,99 € like Sonnensturm) and Sonnensturm – give +20 %
// damage and +20 % HP. A bonus counts while the skin is worn, as a true factor on the run's final stat, and never
// in the daily (the same world for everyone; 2.0.x posts to the same daily boards). Until 2.0.4 every skin was a
// look only, and the shop said so – these tests fail on that code.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CONFIG } from '../src/config.js';
import * as G from '../src/game/index.js';
import { recomputeStats } from '../src/game/stats.js';
import { checkAchievements } from '../src/meta/achievements.js';
import { bonusText, buySkin, ownsSkin, selectSkin, skinBonus, skinsView, wornSkinBonus } from '../src/meta/cosmetics.js';
import { defaultProfile, normalizeProfile } from '../src/meta/profile.js';
import { applyPurchase } from '../src/meta/rewards.js';
import { abilityIds, abilityMaxLevel, arsenalWeaponIds, computeMetaBonuses, upgradeMaxLevel } from '../src/meta/shop.js';
import { menuModel, shopModel } from '../src/meta/views.js';
import { demoBoosted } from '../src/services/purchases.js';
import { normMenuSkin, normSkin } from '../src/ui/models.js';
import { skinRow } from '../src/ui/screens/shop.js';
import EN from '../src/i18n/en.js';

const NOW = Date.UTC(2026, 11, 4, 19);
const S = CONFIG.cosmetics.skins;
const src = (rel) => readFileSync(new URL('../' + rel, import.meta.url), 'utf8');

/** A fresh profile that owns `ids` and wears `worn` (default: the last of them). */
function wearing(ids, worn) {
  const p = defaultProfile(NOW);
  for (const id of ids) p.cosmetics.owned.push(id);
  if (worn !== null) assert.equal(selectSkin(p, worn === undefined ? ids[ids.length - 1] : worn), true);
  return p;
}

/** Everything the shop sells at its maximum (like tests/ranking-bot.mjs), wearing `skin`. */
function maxed(skin) {
  const p = defaultProfile(NOW);
  p.overclock = 25;
  p.overclockOpen = true;
  p.weapons = arsenalWeaponIds();
  for (const id in CONFIG.shop.upgrades) p.upgrades[id] = upgradeMaxLevel(id);
  for (const id of abilityIds()) p.abilities[id] = abilityMaxLevel();
  if (skin) {
    p.cosmetics.owned.push(skin);
    selectSkin(p, skin);
  }
  return p;
}

/** Temporarily replaces a skin's `bonus`, runs fn, restores. */
function withBonus(id, bonus, fn) {
  const had = Object.prototype.hasOwnProperty.call(S[id], 'bonus');
  const old = S[id].bonus;
  S[id].bonus = bonus;
  try {
    return fn();
  } finally {
    if (had) S[id].bonus = old;
    else delete S[id].bonus;
  }
}

test('config: fourteen skins bring a bonus (the four master skins: tests/mastery-skin-bonus.test.mjs) – Prismenbruch, Hologramm and Weltenbrecher +10 % damage, the two skins for money +20 % damage and +20 % HP, five achievement skins a small bonus each (2.2 C and A)', () => {
  const withBonusIds = Object.keys(S).filter((id) => S[id].bonus !== undefined);
  // 2.2 A: + Tiefenrausch (abyssal, depth 25 in DER ABGRUND: +10 % area – tests/abyss-config.test.mjs)
  assert.deepEqual(withBonusIds.sort(), ['abyssal', 'beacon', 'grandmaster', 'holo', 'kraitmaster', 'neonghost', 'novamaster', 'prismatic', 'solarflare', 'stormrider', 'stormrunner', 'veteran', 'vexmaster', 'worldbreaker']);
  assert.deepEqual(S.prismatic.bonus, { damage: 0.1 });
  assert.deepEqual(S.holo.bonus, { damage: 0.1 });
  assert.deepEqual(S.worldbreaker.bonus, { damage: 0.1 }, 'Weltenbrecher: the user\'s third message that evening');
  assert.deepEqual(S.neonghost.bonus, { damage: 0.2, maxHp: 0.2 });
  assert.deepEqual(S.solarflare.bonus, { damage: 0.2, maxHp: 0.2 });
  // 2.2 (user decision 09.12.2026: special achievement skins that take great effort bring a bonus; sized by Claude):
  // each a stat of its own, never above Weltenbrecher's weight (0.1) and far below the skins for money (0.4)
  assert.deepEqual(S.veteran.bonus, { maxHp: 0.1 }, 'Veteran: 50 extractions');
  assert.deepEqual(S.stormrider.bonus, { cooldown: 0.1 }, 'Sturmreiter: TEMPEST');
  assert.deepEqual(S.stormrunner.bonus, { moveSpeed: 0.1 }, 'Sturmläufer: 8 minutes in the Ion-Sturm');
  assert.deepEqual(S.beacon.bonus, { damage: 0.05, maxHp: 0.05 }, 'Signalfeuer: tier 3 of the weekly in four weeks');
  assert.equal(S.glitch.bonus, undefined, 'Störsignal (500 Funken) stays a look');
  for (const id of ['veteran', 'stormrider', 'stormrunner', 'beacon']) {
    assert.equal(S[id].source, 'achievement', id);
    const w = Object.values(S[id].bonus).reduce((a, v) => a + v, 0);
    assert.ok(w > 0 && w <= 0.1 + 1e-9, `${id}: weight ${w}`);
  }
  // the user's prices: Hologramm 35.000 like Prismenbruch (was 200.000); both still bought with credits
  assert.deepEqual([S.holo.source, S.holo.cost, S.prismatic.source, S.prismatic.cost], ['shop', 35000, 'shop', 35000]);
  // the two for money: sold as products, never for credits
  for (const id of ['neonghost', 'solarflare']) {
    assert.equal(S[id].source, 'product');
    assert.equal(S[id].cost, undefined);
    assert.equal(CONFIG.products[S[id].product].grants.skin, id);
  }
  // no id renamed or dropped, the look untouched (a save that owns them keeps them)
  assert.deepEqual([S.holo.effect, S.prismatic.effect], [{ signature: 'holo' }, { trail: 'prism', aura: '#ffffff' }]);
  assert.equal(S.neonghost.effect.signature, 'ghost');
  assert.equal(S.solarflare.effect.signature, 'corona');
});

test('config: Neon-Geist costs 9,99 € like Sonnensturm; both product texts name the bonus instead of „Rein optisch“', () => {
  const P = CONFIG.products;
  assert.deepEqual([P.skinghost.price, P.skinsolar.price], ['9,99 €', '9,99 €']);
  for (const id of ['skinghost', 'skinsolar']) {
    assert.equal(P[id].type, 'nonconsumable', id);
    assert.equal(P[id].appOnly, true, `${id}: still sold in the Android app only`);
    assert.match(P[id].desc, /Getragen: \+20 % Schaden und \+20 % HP\.$/, id);
    assert.doesNotMatch(P[id].desc, /optisch/i, `${id}: no longer a look only`);
    assert.match(EN[P[id].desc], /Worn: \+20% damage and \+20% HP\.$/, `${id}: the English text says the same`);
  }
  // every product that grants a skin with a bonus says so – and none claims to be cosmetic
  for (const id in P) {
    const skin = P[id].grants && P[id].grants.skin;
    if (typeof skin !== 'string' || !skinBonus(skin)) continue;
    assert.doesNotMatch(P[id].desc, /rein optisch|kein Spielvorteil/i, id);
  }
  // the starter pack's skin has no bonus: its offer may still call it a look
  assert.equal(skinBonus(P.starter.grants.skin), null);
  // the product ids are the ones Play knows (a renamed product would never be credited)
  assert.deepEqual([P.skinghost.grants, P.skinsolar.grants], [{ skin: 'neonghost' }, { skin: 'solarflare' }]);
});

test('skinBonus: validated – known stats with a positive share only, nothing for unknown ids or a broken config', () => {
  assert.deepEqual(skinBonus('prismatic'), { damage: 0.1 });
  assert.deepEqual(skinBonus('neonghost'), { damage: 0.2, maxHp: 0.2 });
  assert.deepEqual(skinBonus('worldbreaker'), { damage: 0.1 });
  assert.deepEqual(skinBonus('stormrunner'), { moveSpeed: 0.1 }); // 2.2: an achievement skin with a bonus
  for (const id of ['default', 'glitch', 'sunset', 'starter', 'ember', 'nope', '', null, undefined, 7, {}, '__proto__', 'constructor']) {
    assert.equal(skinBonus(id), null, String(id));
  }
  const bad = [null, 0, 'x', [], {}, { damage: 0 }, { damage: -0.5 }, { damage: NaN }, { damage: Infinity }, { damage: '0.2' }, { luck: 1 }, { xpGain: 0.5, creditGain: 2 }];
  for (const b of bad) withBonus('sunset', b, () => assert.equal(skinBonus('sunset'), null, JSON.stringify(b)));
  // only the six known stats (damage, max HP; master skins: cooldown, area, crit, speed) – whatever else a config
  // names is dropped, credits and XP above all; a share is capped at +100 %
  withBonus('sunset', { damage: 0.3, creditGain: 1, xpGain: 0.5, luck: 2, maxHp: 0 }, () => assert.deepEqual(skinBonus('sunset'), { damage: 0.3 }));
  withBonus('sunset', { damage: 50, maxHp: 0.25 }, () => assert.deepEqual(skinBonus('sunset'), { damage: 1, maxHp: 0.25 }));
  // the returned object is a copy: changing it never changes the config
  const b = skinBonus('holo');
  b.damage = 9;
  assert.deepEqual(S.holo.bonus, { damage: 0.1 });
});

test('bonusText: what the card says – „+10 % Schaden“, „+20 % Schaden · +20 % HP“, nothing without a bonus', () => {
  assert.equal(bonusText(skinBonus('prismatic')), '+10 % Schaden');
  assert.equal(bonusText(skinBonus('holo')), '+10 % Schaden');
  assert.equal(bonusText(skinBonus('worldbreaker')), '+10 % Schaden');
  assert.equal(bonusText(skinBonus('neonghost')), '+20 % Schaden · +20 % HP');
  assert.equal(bonusText(skinBonus('solarflare')), '+20 % Schaden · +20 % HP');
  assert.equal(bonusText({ maxHp: 0.2 }), '+20 % HP');
  assert.equal(bonusText({ damage: 0.125 }), '+12,5 % Schaden', 'a fraction with the German comma');
  for (const b of [null, undefined, {}, [], 'x', 3, { damage: 0 }, { luck: 1 }]) assert.equal(bonusText(b), '', JSON.stringify(b));
  assert.equal(EN['+{0} Schaden'], '+{0} damage');
  assert.equal(EN['+{0} HP'], '+{0} HP');
});

test('wornSkinBonus / computeMetaBonuses: the bonus counts only while the skin is owned AND worn – as factors in meta.mul', () => {
  const plain = computeMetaBonuses(defaultProfile(NOW));
  assert.equal('mul' in plain, false, 'no skin: the MetaBonuses of 2.0.4, key for key');
  assert.deepEqual(Object.keys(plain), ['add', 'pct', 'rerolls', 'revives', 'retention', 'weapons', 'abilities']);

  const worn = wearing(['prismatic']);
  assert.deepEqual(wornSkinBonus(worn), { damage: 0.1 });
  assert.deepEqual(computeMetaBonuses(worn).mul, { damage: 1.1 });
  assert.deepEqual(computeMetaBonuses(wearing(['holo'])).mul, { damage: 1.1 });
  assert.deepEqual(computeMetaBonuses(wearing(['neonghost'])).mul, { damage: 1.2, maxHp: 1.2 });
  assert.deepEqual(computeMetaBonuses(wearing(['solarflare'])).mul, { damage: 1.2, maxHp: 1.2 });
  // the rest of the bonuses is untouched by the skin (the pool is the shop's alone)
  const { mul, ...rest } = computeMetaBonuses(wearing(['neonghost']));
  assert.deepEqual(rest, plain);
  assert.ok(mul);

  // owned but another skin worn: nothing
  const owned = wearing(['neonghost', 'prismatic', 'sunset']);
  assert.equal(wornSkinBonus(owned), null);
  assert.equal('mul' in computeMetaBonuses(owned), false, 'Abendrot is worn');
  assert.equal(selectSkin(owned, 'default'), true);
  assert.equal('mul' in computeMetaBonuses(owned), false, 'Werkslack is worn');
  // one bonus at a time: the worn skin's, never the sum of the owned ones
  assert.equal(selectSkin(owned, 'prismatic'), true);
  assert.deepEqual(computeMetaBonuses(owned).mul, { damage: 1.1 });
  assert.equal(selectSkin(owned, 'neonghost'), true);
  assert.deepEqual(computeMetaBonuses(owned).mul, { damage: 1.2, maxHp: 1.2 });

  // a save that names a skin it does not own (edited, or broken) gets nothing – before and after normalising
  const forged = defaultProfile(NOW);
  forged.cosmetics.selected = 'neonghost';
  assert.equal(wornSkinBonus(forged), null);
  assert.equal('mul' in computeMetaBonuses(forged), false);
  assert.equal('mul' in computeMetaBonuses(normalizeProfile(JSON.parse(JSON.stringify(forged)), { now: NOW })), false);
  for (const odd of [null, undefined, 7, 'x', [], {}, { cosmetics: null }, { cosmetics: { owned: 'neonghost', selected: 'neonghost' } }, { cosmetics: { owned: ['neonghost'], selected: ['neonghost'] } }]) {
    assert.equal(wornSkinBonus(odd), null, JSON.stringify(odd));
  }
  // … and survives a save round trip when it is honest
  const saved = normalizeProfile(JSON.parse(JSON.stringify(wearing(['solarflare']))), { now: NOW });
  assert.deepEqual(computeMetaBonuses(saved).mul, { damage: 1.2, maxHp: 1.2 });
});

test('Weltenbrecher: the skin of the achievement for all four zone bosses gives +10 % damage – earned by playing, then worn', () => {
  assert.deepEqual([S.worldbreaker.source, S.worldbreaker.cost, S.worldbreaker.product], ['achievement', undefined, undefined]);
  // earned: the fourth zone boss unlocks the achievement and with it the skin
  const p = defaultProfile(NOW);
  for (let i = 0; i < 4; i++) p.zoneBest[i].cleared = true;
  assert.ok(checkAchievements(p, NOW).some((a) => a.id === 'allBosses'));
  assert.equal(ownsSkin(p, 'worldbreaker'), true);
  // a granted skin is not put on by itself: no bonus until the player wears it
  assert.equal('mul' in computeMetaBonuses(p), false);
  assert.equal(selectSkin(p, 'worldbreaker'), true);
  assert.deepEqual(computeMetaBonuses(p).mul, { damage: 1.1 });
  const plain = G.createWorld({ seed: 'wb', characterId: 'krait', meta: computeMetaBonuses(defaultProfile(NOW)) });
  const worn = G.createWorld({ seed: 'wb', characterId: 'krait', meta: computeMetaBonuses(p) });
  assert.ok(Math.abs(worn.stats.damage - plain.stats.damage * 1.1) < 1e-9, `damage ${worn.stats.damage}`);
  assert.equal(worn.stats.maxHp, plain.stats.maxHp, 'damage only, no HP');
  // never in the daily
  assert.equal(G.createWorld({ seed: 'daily-2026-12-06', characterId: 'krait', daily: true, meta: computeMetaBonuses(p) }).stats.damage, plain.stats.damage);
  // shown on the SKINS card and in the menu's skin bar
  const row = skinsView(p, NOW).find((s) => s.id === 'worldbreaker');
  assert.deepEqual([row.bonus, row.bonusText, row.owned, row.selected], [{ damage: 0.1 }, '+10 % Schaden', true, true]);
  assert.match(skinRow(normSkin(row), '#ffffff'), /<div class="vr-srow-fx is-bonus">.*<span>\+10 % Schaden<\/span><\/div>/);
  assert.equal(menuModel(p, NOW).skins.find((k) => k.id === 'worldbreaker').bonusText, '+10 % Schaden');
  // a locked Weltenbrecher already tells what it will give
  const locked = skinsView(defaultProfile(NOW), NOW).find((s) => s.id === 'worldbreaker');
  assert.deepEqual([locked.owned, locked.bonusText], [false, '+10 % Schaden']);
  // earned by playing: such a profile stays on the web demo's online board
  assert.equal(demoBoosted(p), false);
});

test('buying Hologramm for 35.000 credits wears it – and the next run has its +10 % damage', () => {
  const p = defaultProfile(NOW);
  p.credits = 34999;
  assert.equal(buySkin(p, 'holo').reason, 'credits', '34.999 are not enough');
  p.credits = 35000;
  const r = buySkin(p, 'holo');
  assert.deepEqual([r.ok, r.cost, p.credits], [true, 35000, 0]);
  assert.deepEqual(computeMetaBonuses(p).mul, { damage: 1.1 }, 'a bought skin is selected right away');
  // a profile that already owned Hologramm in 2.0.4 (bought for 200.000) simply gets the bonus when it wears it
  const old = normalizeProfile({ version: 3, credits: 10, cosmetics: { owned: ['default', 'holo'], selected: 'holo' } }, { now: NOW });
  assert.deepEqual(computeMetaBonuses(old).mul, { damage: 1.1 });
  assert.equal(old.credits, 10, 'nothing is charged or refunded');
});

test('simulation: the worn skin is a true factor on the final stat – 20 % more damage and HP for every runner, on top of the shop', () => {
  // every runner, no shop: damage × 1.2 and max HP × 1.2 (NOVA 85 → 102, VEX 100 → 120, KRAIT 140 → 168)
  for (const characterId of Object.keys(CONFIG.characters)) {
    const plain = G.createWorld({ seed: 'sb', characterId, meta: computeMetaBonuses(defaultProfile(NOW)) });
    const ghost = G.createWorld({ seed: 'sb', characterId, meta: computeMetaBonuses(wearing(['neonghost'])) });
    const prism = G.createWorld({ seed: 'sb', characterId, meta: computeMetaBonuses(wearing(['prismatic'])) });
    assert.ok(Math.abs(ghost.stats.damage - plain.stats.damage * 1.2) < 1e-9, `${characterId}: damage ${ghost.stats.damage}`);
    assert.equal(ghost.stats.maxHp, Math.round(plain.stats.maxHp * 1.2), `${characterId}: max HP`);
    assert.equal(ghost.player.hp, ghost.stats.maxHp, `${characterId}: the run starts with full HP`);
    assert.equal(ghost.player.maxHp, ghost.stats.maxHp, `${characterId}: the player's max HP follows`);
    assert.ok(Math.abs(prism.stats.damage - plain.stats.damage * 1.1) < 1e-9, `${characterId}: Prismenbruch damage`);
    assert.equal(prism.stats.maxHp, plain.stats.maxHp, `${characterId}: Prismenbruch gives no HP`);
    // nothing else moves
    for (const k in plain.stats) {
      if (k === 'damage' || k === 'maxHp') continue;
      assert.equal(ghost.stats[k], plain.stats[k], `${characterId}: ${k}`);
    }
  }
  assert.deepEqual(
    ['nova', 'vex', 'krait'].map((c) => G.createWorld({ seed: 'sb', characterId: c, meta: computeMetaBonuses(wearing(['solarflare'])) }).stats.maxHp),
    [102, 120, 168],
  );

  // with everything the shop sells: still exactly 20 % of the real damage (a share of the BASE damage in the
  // upgrade pool – like Waffenkalibrierung – would be ≈ 11 % for a maxed player)
  const base = G.createWorld({ seed: 'sb', characterId: 'vex', meta: computeMetaBonuses(maxed(null)) });
  const top = G.createWorld({ seed: 'sb', characterId: 'vex', meta: computeMetaBonuses(maxed('neonghost')) });
  assert.ok(base.stats.damage >= 1.8, `a maxed profile starts at ×${base.stats.damage}`);
  assert.ok(Math.abs(top.stats.damage / base.stats.damage - 1.2) < 1e-9, `×${top.stats.damage / base.stats.damage}`);
  assert.ok(Math.abs(top.stats.maxHp - base.stats.maxHp * 1.2) <= 0.5, `${top.stats.maxHp} vs ${base.stats.maxHp}`);
  const tenth = G.createWorld({ seed: 'sb', characterId: 'vex', meta: computeMetaBonuses(maxed('holo')) });
  assert.ok(Math.abs(tenth.stats.damage / base.stats.damage - 1.1) < 1e-9);
  assert.equal(tenth.stats.maxHp, base.stats.maxHp);
});

test('simulation: the factor stays through the run – after a recompute (a passive, a level-up) and after a snapshot', () => {
  const meta = computeMetaBonuses(wearing(['neonghost']));
  const w = G.createWorld({ seed: 'sb-run', characterId: 'krait', zoneIndex: 1, meta });
  const twin = G.createWorld({ seed: 'sb-run', characterId: 'krait', zoneIndex: 1, meta: computeMetaBonuses(defaultProfile(NOW)) });
  // the same passive on both: the pool grows, the factor stays on top of it
  const passive = Object.keys(CONFIG.passives).find((id) => CONFIG.passives[id].levels[0].pct && CONFIG.passives[id].levels[0].pct.damage > 0);
  assert.ok(passive, 'a passive that raises damage');
  for (const x of [w, twin]) {
    x.passives[passive] = 2;
    recomputeStats(x);
  }
  assert.ok(twin.stats.damage > 1, 'the passive counts');
  assert.ok(Math.abs(w.stats.damage / twin.stats.damage - 1.2) < 1e-9);
  assert.equal(w.stats.maxHp, Math.round(twin.stats.maxHp * 1.2));
  // a run the app closed and resumed keeps its bonus
  const input = { mx: 0, my: 0 };
  for (let i = 0; i < 300; i++) {
    if (w.state === 'levelup') G.applyChoice(w, G.botChoose(w));
    else {
      G.stepWorld(w, 1 / 60, G.botInput(w, input));
      w.events.clear();
    }
  }
  const back = G.restoreWorld(JSON.parse(JSON.stringify(G.snapshotWorld(w))));
  assert.ok(back, 'the snapshot is accepted');
  assert.deepEqual(back.meta.mul, { damage: 1.2, maxHp: 1.2 });
  const before = [back.stats.damage, back.stats.maxHp];
  recomputeStats(back);
  assert.deepEqual([back.stats.damage, back.stats.maxHp], before);
  assert.deepEqual(before, [w.stats.damage, w.stats.maxHp]);
});

test('simulation: meta.mul is validated – junk factors change nothing, a stat that is none is ignored', () => {
  const plain = G.createWorld({ seed: 'sb-junk', characterId: 'vex' });
  const junk = [
    { damage: 0 }, { damage: -2 }, { damage: NaN }, { damage: Infinity }, { damage: '1.5' }, { damage: null }, { nope: 3 }, { toString: 2, constructor: 5 },
    [], 'x', 7, null,
  ];
  for (const mul of junk) {
    const w = G.createWorld({ seed: 'sb-junk', characterId: 'vex', meta: { add: {}, pct: {}, mul } });
    assert.deepEqual(w.stats, plain.stats, JSON.stringify(mul));
  }
  // the limits of CONFIG.stats still hold after the factor (a tiny max HP never falls below the minimum)
  const tiny = G.createWorld({ seed: 'sb-junk', characterId: 'vex', meta: { add: {}, pct: {}, mul: { maxHp: 0.001, moveSpeed: 100, crit: 1000 } } });
  assert.equal(tiny.stats.maxHp, CONFIG.stats.min.maxHp);
  assert.equal(tiny.stats.moveSpeed, CONFIG.stats.max.moveSpeed);
  assert.equal(tiny.stats.crit, CONFIG.stats.max.crit);
});

test('daily: no skin bonus – the daily world is the same with and without the skin, to the last number', () => {
  const run = (meta) => {
    const w = G.createWorld({ seed: 'daily-2026-12-06', characterId: 'nova', zoneIndex: 1, daily: true, meta });
    const input = { mx: 0, my: 0 };
    for (let i = 0; i < 60 * 100 && w.state !== 'dead'; i++) {
      if (w.state === 'levelup') G.applyChoice(w, G.botChoose(w));
      else if (w.state === 'portal') G.chooseExtraction(w, false);
      else {
        G.stepWorld(w, 1 / 60, G.botInput(w, input));
        w.events.clear();
      }
    }
    // (worldDigest hashes pool ids that count on across the worlds of one process – the numbers of the run instead)
    const play = { state: w.state, time: w.time, kills: w.kills, level: w.level, hp: w.player.hp, x: w.player.x, y: w.player.y, dealt: w.damageDealt, rng: w.rng ? JSON.stringify(w.rng) : null };
    return { meta: w.meta, stats: { ...w.stats }, play, summary: G.getRunSummary(w) };
  };
  const none = run(null);
  const ghost = run(computeMetaBonuses(wearing(['neonghost'])));
  const top = run(computeMetaBonuses(maxed('solarflare')));
  assert.equal(ghost.meta, null, 'the daily drops every meta bonus');
  assert.deepEqual(ghost.stats, none.stats);
  assert.ok(none.play.kills > 100 && none.play.dealt > 1000, `a real run: ${none.play.kills} kills`);
  assert.deepEqual(ghost.play, none.play, 'the whole run, not only the stats');
  assert.deepEqual(ghost.summary, none.summary);
  assert.deepEqual(top.play, none.play, 'a maxed shop with the skin as well');
  // outside the daily the same call does give the bonus (the test would pass on a createWorld that ignores meta)
  const start = (daily) => G.createWorld({ seed: 'daily-2026-12-06', characterId: 'nova', zoneIndex: 1, daily, meta: computeMetaBonuses(wearing(['neonghost'])) }).stats;
  assert.deepEqual([start(true).damage, start(true).maxHp], [1, 85], 'the daily starts as without a skin');
  assert.ok(Math.abs(start(false).damage - 1.2) < 1e-9);
  assert.equal(start(false).maxHp, 102);
});

test('the look stays a look: the `skin` option of a run (colour, trail, effect) changes no stat – the bonus travels in meta alone', () => {
  const look = { color: S.neonghost.color, trail: S.neonghost.trail, effect: S.neonghost.effect };
  const a = G.createWorld({ seed: 'sb-look', characterId: 'vex' });
  const b = G.createWorld({ seed: 'sb-look', characterId: 'vex', skin: look });
  assert.deepEqual(b.stats, a.stats);
  // main.js passes both: the look (also in the daily) and the profile's MetaBonuses
  const main = src('src/main.js');
  assert.match(main, /meta: profile \? metaCall\('shop', 'computeMetaBonuses', profile\) \|\| null : null,/);
  assert.match(main, /skin: skinNow\(\),/);
});

test('shop: the SKINS card names the bonus, the honest damage numbers include it, the hint no longer promises „kein Spielvorteil“', () => {
  const p = defaultProfile(NOW);
  const view = skinsView(p, NOW);
  const row = (id) => view.find((s) => s.id === id);
  assert.deepEqual([row('prismatic').bonus, row('prismatic').bonusText], [{ damage: 0.1 }, '+10 % Schaden']);
  assert.deepEqual([row('holo').bonus, row('holo').bonusText, row('holo').cost, row('holo').costText], [{ damage: 0.1 }, '+10 % Schaden', 35000, '35.000']);
  assert.deepEqual([row('neonghost').bonus, row('neonghost').bonusText], [{ damage: 0.2, maxHp: 0.2 }, '+20 % Schaden · +20 % HP']);
  assert.deepEqual([row('solarflare').bonus, row('solarflare').bonusText], [{ damage: 0.2, maxHp: 0.2 }, '+20 % Schaden · +20 % HP']);
  assert.deepEqual([row('sunset').bonus, row('sunset').bonusText], [null, '']);
  assert.deepEqual([row('ember').bonus, row('ember').bonusText], [null, '']);

  // the card (ui/screens/shop.js skinRow over the normalised model)
  const html = (id) => skinRow(normSkin(row(id)), '#ffffff', id === 'neonghost' || id === 'solarflare' ? '9,99 €' : '');
  assert.match(html('prismatic'), /<div class="vr-srow-fx is-bonus">.*<span>\+10 % Schaden<\/span><\/div>/);
  assert.match(html('holo'), /<div class="vr-srow-fx is-bonus">.*<span>\+10 % Schaden<\/span><\/div>/);
  assert.match(html('neonghost'), /<div class="vr-srow-fx is-bonus">.*<span>\+20 % Schaden · \+20 % HP<\/span><\/div>/);
  assert.match(html('solarflare'), /<div class="vr-srow-fx is-bonus">.*<span>\+20 % Schaden · \+20 % HP<\/span><\/div>/);
  assert.doesNotMatch(html('sunset'), /is-bonus/, 'a plain skin: no bonus line');
  assert.doesNotMatch(html('heartbeat'), /is-bonus/, 'an effect skin without a bonus: only its effect line');
  assert.match(html('heartbeat'), /class="vr-srow-fx"/);
  // a model without the field (an older caller) shows none; markup in the text is escaped
  assert.equal(normSkin({ id: 'x' }).bonusText, '');
  assert.equal(normSkin({ id: 'x', bonusText: 7 }).bonusText, '');
  assert.doesNotMatch(skinRow(normSkin({ id: 'x', name: 'X', bonusText: '<b>+1</b>' }), '#ffffff'), /<b>\+1<\/b>/);

  // honest numbers: the Waffenkalibrierung and Kernboost rows show the run's real start damage
  const dmg = (prof) => shopModel(prof, null, NOW).upgrades.find((u) => u.id === 'damage');
  assert.equal(dmg(defaultProfile(NOW)).effectNow, 'Schaden ×1,00');
  assert.equal(dmg(wearing(['prismatic'])).effectNow, 'Schaden ×1,10');
  assert.equal(dmg(wearing(['neonghost'])).effectNow, 'Schaden ×1,20');
  assert.equal(dmg(wearing(['neonghost', 'sunset'])).effectNow, 'Schaden ×1,00', 'owned, not worn');
  assert.equal(shopModel(wearing(['holo']), null, NOW).overclock.totalText, 'Schaden ×1,10');

  // the hint under SKINS and its English text
  const ui = src('src/ui/screens/shop.js');
  const hint = 'Skins geben Schiff und Spur eine neue Farbe. Steht ein Bonus auf der Karte, gilt er im Run, solange du den Skin trägst – nicht in der Daily.';
  assert.ok(ui.includes(`t('${hint}')`), 'the new hint');
  assert.match(EN[hint], /not in the daily/i);
  for (const f of ['src/ui/screens/shop.js', 'src/config.js', 'src/i18n/en-screens-a.js', 'src/i18n/en-config.js']) {
    const text = src(f);
    assert.doesNotMatch(text, /kein Spielvorteil|no gameplay edge/, `${f}: the old promise is gone`);
    assert.doesNotMatch(text, /Exklusiv:[^'\n]*Rein optisch/, `${f}: no exclusive skin is called a look only`);
  }
});

test('menu: the skin bar shows the worn skin’s bonus; every chip carries its bonus text', () => {
  const p = wearing(['sunset', 'ember', 'prismatic', 'neonghost'], 'neonghost');
  const chips = menuModel(p, NOW).skins;
  const chip = (id) => chips.find((k) => k.id === id);
  assert.equal(chip('neonghost').bonusText, '+20 % Schaden · +20 % HP');
  assert.equal(chip('prismatic').bonusText, '+10 % Schaden');
  assert.equal(chip('ember').bonusText, '');
  assert.equal(chip('default').bonusText, '');
  assert.equal(chip('ember').effectText, 'Flammen-Spur · Funken', 'the effect text as before');
  assert.equal(normMenuSkin(chip('neonghost')).bonusText, '+20 % Schaden · +20 % HP');
  assert.equal(normMenuSkin({ id: 'x' }).bonusText, '');
  assert.equal(normMenuSkin({ id: 'x', bonusText: {} }).bonusText, '');
  // the bar's head names the bonus of the selected skin (its look is on the ship), else the effect as before
  const menu = src('src/ui/screens/menu.js');
  assert.match(menu, /sel && sel\.bonusText\s*\? `<small class="is-bonus">\$\{icon\('damage', null, \{ glow: false \}\)\}\$\{esc\(sel\.bonusText\)\}<\/small>`\s*: sel && sel\.effectText/);
  assert.match(menu, /\(k\.bonusText \? ' – ' \+ k\.bonusText : ''\)/, 'the chip’s label for screen readers names it too');
  assert.match(src('css/ui.css'), /\.vr-srow-fx\.is-bonus,\s*\.vr-skinbar-head small\.is-bonus \{\s*color: var\(--vr-green\);/);
});

test('web demo: a profile that owns a skin for money with a bonus stays off the online board (free test purchases until 2.0.3)', () => {
  const after = (...ids) => {
    const p = defaultProfile(NOW);
    for (const id of ids) applyPurchase(p, id, NOW, { season: 1, restored: false });
    return demoBoosted(p);
  };
  assert.equal(after(), false, 'a fresh profile');
  assert.equal(after('noads'), false, 'Werbefrei brings nothing in a run');
  assert.equal(after('skinghost'), true, 'Neon-Geist: +20 % damage and HP');
  assert.equal(after('skinsolar'), true, 'Sonnensturm as well');
  assert.equal(after('noads', 'skinsolar'), true);
  // owning counts, not wearing: the skin can be put on before any run
  const owner = defaultProfile(NOW);
  applyPurchase(owner, 'skinghost', NOW, { season: 1, restored: true });
  selectSkin(owner, 'default');
  assert.equal(demoBoosted(owner), true);
  // skins earned by playing – Prismenbruch and Hologramm for credits, an achievement skin – do not count
  assert.equal(demoBoosted(wearing(['prismatic', 'holo', 'sunset', 'veteran', 'worldbreaker'])), false);
  // without a bonus in the config the skins are a look again (the rule reads the config, not a list of ids)
  withBonus('neonghost', undefined, () => assert.equal(after('skinghost'), false));
  for (const odd of [null, undefined, 7, 'x', {}, { cosmetics: null }, { cosmetics: { owned: 'neonghost' } }, { cosmetics: { owned: [null, 7, {}, 'nope', '__proto__'] } }]) {
    assert.equal(demoBoosted(odd), false, JSON.stringify(odd));
  }
  // in the Android app every purchase is real: main.js asks the store module only on the web
  const main = src('src/main.js');
  const fn = main.slice(main.indexOf('function demoBoosted()'), main.indexOf('function queueOnline('));
  assert.match(fn, /if \(NATIVE_APP\) return false;/);
});
