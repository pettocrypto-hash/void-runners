// Effect skins tests (node:test, 2.0 Phase 3, ARCHITECTURE §19): the six new skins and their effects,
// the validated effect model, the achievements that grant three of them, the shop purchase of the
// other three, the menu's skin bar model – and that an effect never changes the simulation.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/config.js';
import * as sim from '../src/game/index.js';
import { SKIN_TRAILS, buySkin, effectText, ownsSkin, selectSkin, selectedSkinId, skinEffect, skinFor, skinsView } from '../src/meta/cosmetics.js';
import { achievementValue, achievementsView, checkAchievements } from '../src/meta/achievements.js';
import { defaultProfile } from '../src/meta/profile.js';
import { menuModel } from '../src/meta/views.js';

const NOW = Date.UTC(2026, 11, 1, 12);
const NEW = ['heartbeat', 'ember', 'prismatic', 'glitch', 'stormrunner', 'worldbreaker'];
// every skin id of 1.x – ids are never renamed or removed
const OLD = [
  'default', 'starter', 'synth', 'toxic', 'ice', 'gold', 'inferno', 'void', 'prism', 'veteran', 'sunset', 'matrix', 'aurora',
  'cobalt', 'volt', 'holo', 'coral', 'lagoon', 'jelly', 'nautilus', 'angler', 'kraken', 'leviathan', 'comet', 'moonstone',
  'nebula', 'polaris', 'supernova', 'pulsar', 'quasar', 'matcha', 'koi', 'kitsune', 'sakura', 'oni', 'wisteria', 'dragon',
  'fern', 'canopy', 'orchid', 'treefrog', 'mangrove', 'jaguar', 'emerald', 'rain', 'hail', 'stormcloud', 'supercell',
  'duskstorm', 'thunder', 'hurricane',
];

function fresh() {
  return defaultProfile(NOW);
}

test('effect skins: six new skins with valid, distinct effects; every 1.x skin is still there', () => {
  const S = CONFIG.cosmetics.skins;
  for (const id of OLD) assert.ok(S[id], `${id} still exists`);
  const styles = new Set();
  let shop = 0;
  let ach = 0;
  for (const id of NEW) {
    const s = S[id];
    assert.ok(s, id);
    assert.match(s.color, /^#[0-9a-f]{6}$/);
    assert.match(s.trail, /^#[0-9a-f]{6}$/);
    assert.ok(s.name.length >= 3 && s.name.length <= 14, `${id}: name ${s.name}`);
    assert.ok(s.desc.length >= 15 && s.desc.length <= 60 && /\.$/.test(s.desc), `${id}: one-line description`);
    const fx = skinEffect(id);
    assert.ok(fx, `${id} has an effect`);
    styles.add(`${fx.trail}|${fx.aura ? 'a' : ''}|${fx.sparks ? 's' : ''}`);
    if (s.source === 'shop') {
      shop++;
      assert.ok(s.cost >= 10000, `${id}: priced like a collector skin`);
    } else {
      assert.equal(s.source, 'achievement');
      ach++;
      assert.ok(CONFIG.achievements.some((a) => a.reward && a.reward.skin === id), `${id}: an achievement grants it`);
    }
  }
  assert.equal(shop, 3);
  assert.equal(ach, 3);
  assert.equal(styles.size, NEW.length, 'no two new skins share their effect');
  for (const t of SKIN_TRAILS) assert.ok(NEW.some((id) => skinEffect(id).trail === t), `trail style ${t} is used`);
});

test('effect model: validated, null for plain skins, readable text', () => {
  assert.equal(skinEffect('sunset'), null);
  assert.equal(skinEffect('default'), null);
  assert.equal(skinEffect('nope'), null);
  assert.deepEqual(skinEffect('ember'), { trail: 'flame', aura: '', sparks: '#ffd23f' });
  assert.equal(effectText(skinEffect('ember')), 'Flammen-Spur · Funken');
  assert.equal(effectText(skinEffect('prismatic')), 'Prisma-Spur · Aura');
  assert.equal(effectText(null), '');
  // a bad effect in the config is cleaned, not passed on
  const s = CONFIG.cosmetics.skins.heartbeat;
  const keep = s.effect;
  s.effect = { trail: 'laser', aura: 'red', sparks: '#12345' };
  try {
    assert.equal(skinEffect('heartbeat'), null);
  } finally {
    s.effect = keep;
  }
  const p = fresh();
  p.cosmetics.owned.push('glitch');
  assert.equal(selectSkin(p, 'glitch'), true);
  assert.deepEqual(skinFor(p), { color: '#4ee6af', trail: '#ff3df2', effect: { trail: 'glitch', aura: '', sparks: '' } });
  const v = skinsView(p, NOW).find((x) => x.id === 'glitch');
  assert.equal(v.effectText, 'Glitch-Spur');
});

test('effect skins: the shop sells three, the achievements grant three', () => {
  const p = fresh();
  p.credits = 40000;
  const r = buySkin(p, 'heartbeat');
  assert.equal(r.ok, true);
  assert.equal(p.credits, 0);
  assert.equal(selectedSkinId(p), 'heartbeat', 'a bought skin is worn right away');
  assert.equal(buySkin(p, 'ember').reason, 'credits');
  assert.equal(buySkin(p, 'glitch').reason, 'notForSale');

  const q = fresh();
  q.collection.enemies = { funke: 499 };
  assert.equal(achievementValue(q, 'kills_funke'), 499);
  assert.ok(!checkAchievements(q, NOW).some((a) => a.id === 'funke500'));
  q.collection.enemies.funke = 500;
  const got = checkAchievements(q, NOW).map((a) => a.id);
  assert.ok(got.includes('funke500'));
  assert.ok(ownsSkin(q, 'glitch'));

  const z = fresh();
  z.zoneBest[3].time = 479.5;
  assert.equal(achievementValue(z, 'zoneTime3'), 479.5);
  const view = achievementsView(z).find((a) => a.id === 'storm8');
  assert.equal(view.progressText, '7:59 / 8:00');
  assert.equal(view.icon, 'clock');
  z.zoneBest[3].time = 480;
  assert.ok(checkAchievements(z, NOW).some((a) => a.id === 'storm8'));
  assert.ok(ownsSkin(z, 'stormrunner'));

  const b = fresh();
  for (let i = 0; i < 3; i++) b.zoneBest[i].cleared = true;
  assert.equal(achievementValue(b, 'zonesCleared'), 3);
  assert.ok(!checkAchievements(b, NOW).some((a) => a.id === 'allBosses'));
  b.zoneBest[3].cleared = true;
  assert.equal(achievementValue(b, 'zonesCleared'), 4);
  assert.ok(checkAchievements(b, NOW).some((a) => a.id === 'allBosses'));
  assert.ok(ownsSkin(b, 'worldbreaker'));
  assert.equal(achievementsView(b).find((a) => a.id === 'funke500').icon, 'funke', 'the enemy is the icon');
});

test('menu: the skin bar lists the owned skins with their effect, the selection marked', () => {
  const p = fresh();
  p.cosmetics.owned.push('sunset', 'ember', 'prismatic');
  selectSkin(p, 'ember');
  const m = menuModel(p, NOW);
  assert.deepEqual(m.skins.map((k) => k.id), ['default', 'sunset', 'ember', 'prismatic'], 'config order, owned only');
  const ember = m.skins.find((k) => k.id === 'ember');
  assert.equal(ember.selected, true);
  assert.equal(ember.fx, 'flame');
  assert.equal(ember.sparks, '#ffd23f');
  assert.equal(ember.effectText, 'Flammen-Spur · Funken');
  const prism = m.skins.find((k) => k.id === 'prismatic');
  assert.equal(prism.aura, '#ffffff');
  const plain = m.skins.find((k) => k.id === 'sunset');
  assert.equal(plain.fx, '');
  assert.equal(m.skins.find((k) => k.id === 'default').color, null, "'Werkslack' shows the runner's colour");
});

test('effects are purely visual: the same seed and inputs play the same with and without an effect', () => {
  const run = (skin) => {
    const w = sim.createWorld({ seed: 'fx-same', characterId: 'nova', zoneIndex: 3, skin });
    const out = { mx: 0, my: 0 };
    for (let i = 0; i < 60 * 90 && w.state !== 'dead'; i++) {
      if (w.state === 'levelup') sim.applyChoice(w, sim.botChoose(w));
      if (w.state === 'portal') sim.chooseExtraction(w, false);
      sim.stepWorld(w, 1 / 60, sim.botInput(w, out));
      w.events.clear();
    }
    const s = sim.getRunSummary(w);
    return { time: s.time, kills: s.kills, level: s.level, credits: s.credits, x: w.player.x, y: w.player.y, hp: w.player.hp };
  };
  const plain = run(null);
  const fx = run({ color: '#f7a224', trail: '#fb0086', effect: { trail: 'flame', aura: '#ffffff', sparks: '#ffd23f' } });
  assert.deepEqual(fx, plain);
  const w = sim.createWorld({ seed: 'x', skin: { color: '#4ee6af', trail: '#ff3df2', effect: { trail: 'glitch', aura: 'bad', sparks: '' } } });
  assert.equal(w.player.fxTrail, 'glitch');
  assert.equal(w.player.fxAura, '', 'an invalid colour is dropped');
  const p = sim.createWorld({ seed: 'x' }).player;
  assert.deepEqual([p.fxTrail, p.fxAura, p.fxSparks], ['', '', '']);
});

test('2.0.1: only the two exclusive real-money skins have a signature effect, validated and visual only', () => {
  const withSig = Object.keys(CONFIG.cosmetics.skins).filter((id) => skinEffect(id) && skinEffect(id).signature);
  assert.deepEqual(withSig.sort(), ['neonghost', 'solarflare']);
  for (const id of withSig) assert.equal(CONFIG.cosmetics.skins[id].source, 'product', `${id} is sold for money`);
  assert.deepEqual(skinEffect('neonghost'), { trail: 'pulse', aura: '#7df9ff', sparks: '', signature: 'ghost' });
  assert.deepEqual(skinEffect('solarflare'), { trail: 'flame', aura: '#ffb02e', sparks: '#fff1b8', signature: 'corona' });
  // the signature stands first and replaces the plain "Aura" in the effect line
  assert.equal(effectText(skinEffect('neonghost')), 'Nachbilder & Irrlichter · Puls-Spur');
  assert.equal(effectText(skinEffect('solarflare')), 'Korona & Sonnenausbrüche · Flammen-Spur · Funken');
  // the player carries it for the renderer; an unknown signature is dropped
  assert.equal(sim.createWorld({ seed: 'x', skin: skinFor({ ...defaultProfile(NOW), cosmetics: { owned: ['default', 'neonghost'], selected: 'neonghost' } }) }).player.fxSignature, 'ghost');
  assert.equal(sim.createWorld({ seed: 'x', skin: { color: '#ffec7a', trail: '#ff5a1f', effect: { trail: 'flame', signature: 'nova' } } }).player.fxSignature, '');
  assert.equal(sim.createWorld({ seed: 'x' }).player.fxSignature, '');
  // the shop and the menu mark them as exclusive
  const p = defaultProfile(NOW);
  p.cosmetics.owned.push('solarflare');
  const view = skinsView(p, NOW);
  assert.ok(view.find((s) => s.id === 'neonghost').effect.signature === 'ghost');
  const chip = menuModel(p, NOW).skins.find((k) => k.id === 'solarflare');
  assert.deepEqual([chip.sig, chip.exclusive], ['corona', true]);
});
