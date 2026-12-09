// Effect skins tests (node:test, 2.0 Phase 3, ARCHITECTURE §19): the six new skins and their effects,
// the validated effect model, the achievements that grant three of them, the shop purchase of the
// other three, the menu's skin bar model – and that an effect never changes the simulation.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/config.js';
import * as sim from '../src/game/index.js';
import { SKIN_IDS, SKIN_SIGNATURES, SKIN_TRAILS, buySkin, effectText, ownedSkins, ownsSkin, selectSkin, selectedSkinId, skinBonus, skinCost, skinEffect, skinFor, skinOrder, skinsView } from '../src/meta/cosmetics.js';
import { achievementValue, achievementsView, checkAchievements } from '../src/meta/achievements.js';
import { defaultProfile } from '../src/meta/profile.js';
import { menuModel } from '../src/meta/views.js';
import { readFileSync } from 'node:fs';
import { normSkin } from '../src/ui/models.js';
import { setConfig, skinInfo } from '../src/ui/data.js';
import { skinRow } from '../src/ui/screens/shop.js';
import { parseCss } from './css-cascade.mjs';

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
  p.credits = 10000; // 2.1: Herzschlag costs 10.000 (2.0.4: 40.000)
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
  assert.deepEqual(m.skins.map((k) => k.id), ['default', 'sunset', 'ember', 'prismatic'], 'display order (2.1), owned only');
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

test('2.0.1 / 2.0.4: four skins have a signature effect – the two exclusive ones, Starter-Chrom, Hologramm – validated and visual only', () => {
  const withSig = Object.keys(CONFIG.cosmetics.skins).filter((id) => skinEffect(id) && skinEffect(id).signature);
  assert.deepEqual(withSig.sort(), ['holo', 'neonghost', 'solarflare', 'starter']);
  // one signature per skin, none shared
  assert.deepEqual(withSig.map((id) => skinEffect(id).signature).sort(), [...SKIN_SIGNATURES].sort());
  for (const id of ['neonghost', 'solarflare']) assert.equal(CONFIG.cosmetics.skins[id].source, 'product', `${id} is sold for money`);
  assert.equal(CONFIG.cosmetics.skins.starter.source, 'starter');
  assert.equal(CONFIG.cosmetics.skins.holo.source, 'shop');
  assert.deepEqual(skinEffect('neonghost'), { trail: 'pulse', aura: '#7df9ff', sparks: '', signature: 'ghost' });
  assert.deepEqual(skinEffect('solarflare'), { trail: 'flame', aura: '#ffb02e', sparks: '#fff1b8', signature: 'corona' });
  assert.deepEqual(skinEffect('starter'), { trail: '', aura: '', sparks: '', signature: 'chrome' });
  assert.deepEqual(skinEffect('holo'), { trail: '', aura: '', sparks: '', signature: 'holo' });
  // the signature stands first and replaces the plain "Aura" in the effect line
  assert.equal(effectText(skinEffect('neonghost')), 'Nachbilder & Irrlichter · Puls-Spur');
  assert.equal(effectText(skinEffect('solarflare')), 'Korona & Sonnenausbrüche · Flammen-Spur · Funken');
  assert.equal(effectText(skinEffect('starter')), 'Spiegelglanz & Lichtblitze');
  assert.equal(effectText(skinEffect('holo')), 'Scanlinien & Farbversatz');
  // the player carries it for the renderer – every signature the meta layer knows (2.0.4: the
  // simulation keeps a list of its own and dropped the new ones); an unknown signature is dropped
  for (const sig of SKIN_SIGNATURES) {
    assert.equal(sim.createWorld({ seed: 'x', skin: { color: '#a9b2bf', trail: '#ffb36b', effect: { signature: sig } } }).player.fxSignature, sig, sig);
  }
  assert.equal(sim.createWorld({ seed: 'x', skin: skinFor({ ...defaultProfile(NOW), cosmetics: { owned: ['default', 'neonghost'], selected: 'neonghost' } }) }).player.fxSignature, 'ghost');
  assert.equal(sim.createWorld({ seed: 'x', skin: skinFor({ ...defaultProfile(NOW), cosmetics: { owned: ['default', 'starter'], selected: 'starter' } }) }).player.fxSignature, 'chrome');
  assert.equal(sim.createWorld({ seed: 'x', skin: { color: '#ffec7a', trail: '#ff5a1f', effect: { trail: 'flame', signature: 'nova' } } }).player.fxSignature, '');
  assert.equal(sim.createWorld({ seed: 'x' }).player.fxSignature, '');
  // the shop and the menu mark only the bought ones as exclusive
  const p = defaultProfile(NOW);
  p.cosmetics.owned.push('solarflare', 'starter', 'holo');
  const view = skinsView(p, NOW);
  assert.ok(view.find((s) => s.id === 'neonghost').effect.signature === 'ghost');
  const chips = menuModel(p, NOW).skins;
  const chip = (id) => chips.find((k) => k.id === id);
  assert.deepEqual([chip('solarflare').sig, chip('solarflare').exclusive], ['corona', true]);
  assert.deepEqual([chip('starter').sig, chip('starter').exclusive], ['chrome', false]);
  assert.deepEqual([chip('holo').sig, chip('holo').exclusive], ['holo', false]);
});

test('2.0.4: Starter-Chrom no longer looks like Kryo – steel silver with a copper trail, far from every look', () => {
  const S = CONFIG.cosmetics.skins;
  const dE = (a, b) => {
    const x = oklab(a);
    const y = oklab(b);
    return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
  };
  // the user's complaint (04.12.2026): Starter-Chrom #dfe8ff / #8fb8ff was ΔE 0.04 from Kryo's ship
  assert.ok(dE(S.starter.color, S.ice.color) >= 0.12, `Starter-Chrom vs Kryo ΔE ${dE(S.starter.color, S.ice.color).toFixed(3)}`);
  assert.ok(oklab(S.starter.color)[0] >= 0.5, 'bright enough on the dark zone backgrounds');
  assert.ok(dE(S.starter.color, S.starter.trail) >= 0.1, 'ship and trail differ');
  const looks = Object.entries(S)
    .filter(([id, s]) => s.color && id !== 'starter')
    .map(([id, s]) => ({ id, color: s.color, trail: s.trail || s.color }))
    .concat(Object.entries(CONFIG.characters).map(([id, c]) => ({ id: 'runner ' + id, color: c.color, trail: c.color })));
  for (const o of looks) {
    const ship = dE(S.starter.color, o.color);
    assert.ok(ship >= 0.08, `Starter-Chrom vs ${o.id}: ship colours ΔE ${ship.toFixed(3)} < 0.08`);
    assert.ok(ship + dE(S.starter.trail, o.trail) >= 0.2, `Starter-Chrom vs ${o.id}: ship + trail`);
  }
});

test('2.0.4: shop swatch and starter-pack offer preview the new signature effects (a skin with no trail or aura, too)', () => {
  const p = defaultProfile(NOW);
  const view = skinsView(p, NOW);
  const row = (id) => skinRow(normSkin(view.find((s) => s.id === id)), '#ffffff');
  // the shop gave the swatch its effect classes only for a trail or an aura – Hologramm showed nothing
  assert.match(row('holo'), /class="vr-swatch has-fx[^"]* sig-holo"/);
  assert.match(row('holo'), /Scanlinien &amp; Farbversatz|Scanlinien & Farbversatz/);
  assert.match(row('neonghost'), /class="vr-swatch has-fx fx-pulse has-aura sig-ghost"/, 'the exclusive skins as before');
  assert.match(row('sunset'), /class="vr-swatch"/, 'a plain skin: a plain swatch');
  // the starter pack's offer shows Starter-Chrom's glint (skinInfo carries the signature)
  setConfig(CONFIG);
  try {
    assert.equal(skinInfo('starter').sig, 'chrome');
    assert.equal(skinInfo('sunset').sig, '');
    assert.equal(skinInfo('nope').sig, '');
  } finally {
    setConfig(null);
  }
  assert.match(readFileSync(new URL('../src/ui/screens/offer.js', import.meta.url), 'utf8'), /class="vr-swatch\$\{sig\}"/);
});

test('2.0.4 review – battery idle (§15.6): every endless skin effect on a chip, a shop swatch or a skin row rests under #app.vr-idle', () => {
  // the new Starter-Chrom / Hologramm swatches (starter-pack offer, SKINS) kept animating at the display
  // rate while the idle menu drew 10 frames a second – and so did the effect chips and swatches of 2.0.1
  const rules = parseCss(readFileSync(new URL('../css/ui.css', import.meta.url), 'utf8'), 'css/ui.css');
  const paused = new Set();
  for (const r of rules) {
    if (r.decls.some((d) => d.prop === 'animation-play-state' && /\bpaused\b/.test(d.value))) for (const s of r.selectors) paused.add(s);
  }
  const endless = [];
  for (const r of rules) {
    if (!r.decls.some((d) => (d.prop === 'animation' || d.prop === 'animation-iteration-count') && /\binfinite\b/.test(d.value))) continue;
    for (const s of r.selectors) if (/\.vr-(skin-chip|swatch|srow)\b/.test(s)) endless.push(s);
  }
  for (const s of ['.vr-swatch.sig-chrome::after', '.vr-swatch.sig-holo::after', '.vr-swatch.sig-holo > .vr-icon', '.vr-skin-chip.sig-chrome::after']) {
    assert.ok(endless.includes(s), s + ' found');
  }
  assert.deepEqual(endless.filter((s) => !paused.has('#app.vr-idle ' + s)), [], 'paused when idle');
});

test('2.0.4 review: Starter-Chrom’s lit flank fades out where it changes sides – no flicker when steering along the light axis', () => {
  // it jumped to the other half of the hull at 30 % strength whenever the heading crossed CHROME_LIGHT
  const src = readFileSync(new URL('../src/render/renderer.js', import.meta.url), 'utf8');
  const at = src.indexOf('\nfunction chromeFlankAlpha(');
  assert.ok(at >= 0, 'chromeFlankAlpha in renderer.js');
  const fade = Number((/const CHROME_FLANK_FADE = ([\d.]+);/.exec(src) || [])[1]);
  assert.ok(fade > 0 && fade < 1, 'CHROME_FLANK_FADE');
  const alpha = new Function('CHROME_FLANK_FADE', src.slice(at, src.indexOf('\n}\n', at) + 2) + '\nreturn chromeFlankAlpha;')(fade);
  assert.equal(alpha(0), 0, 'on the light axis neither flank is lit');
  for (const lit of [1e-3, -1e-3, 1e-2, -1e-2]) assert.ok(alpha(lit) < 0.05, `lit ${lit}: hardly visible`);
  for (const lit of [fade, 0.59, 1, -0.5, -1]) assert.ok(Math.abs(alpha(lit) - (0.3 + 0.5 * Math.abs(lit))) < 1e-9, `lit ${lit}: the look as before`);
  let prev = alpha(-1);
  for (let i = -100; i <= 100; i++) {
    const a = alpha(i / 100);
    assert.ok(Math.abs(a - prev) < 0.05, `continuous at ${i / 100}`);
    prev = a;
  }
  assert.match(src, /ctx\.globalAlpha = chromeFlankAlpha\(lit\);/, 'drawChrome uses it');
});

/** OKLab of '#rrggbb' (the colour rules of tests/rewards.test.mjs). */
function oklab(hex) {
  const n = parseInt(hex.slice(1), 16);
  const lin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const r = lin(((n >> 16) & 255) / 255);
  const g = lin(((n >> 8) & 255) / 255);
  const b = lin((n & 255) / 255);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}

// --- 2.1: the display order (user wish 04.12.2026: "in an ordered sequence, the best at the very end") -------------

const bonusSum = (id) => {
  const b = skinBonus(id);
  return b ? Object.values(b).reduce((a, v) => a + v, 0) : 0;
};

// the end of the list, by what the bonus adds in total: the 10 % skins (Hologramm and Prismenbruch from the shop, the
// achievement skins Veteran, Sturmreiter, Sturmläufer, Weltenbrecher, Signalfeuer and Tiefenrausch in the order of the
// ERFOLGE list, then Plasmakern and Giftzahn), Sternenfeuer (15 %), then the 40 % skins – Großmeister, then the two
// for money. 2.2.1 (PLAN-2.3 E): at the same strength in the order of the sections (Shop · Battle Pass · Erfolge ·
// Meisterschaft · Exklusiv); until 2.2.0 ties kept the config order, so shop, achievement and master skins were mixed.
const BONUS_ORDER = ['holo', 'prismatic', 'veteran', 'stormrider', 'stormrunner', 'worldbreaker', 'beacon', 'abyssal', 'vexmaster', 'kraitmaster', 'novamaster', 'grandmaster', 'neonghost', 'solarflare'];

test('2.1 skin order: every skin once – Werkslack first, the bonus skins at the very end, the strongest last', () => {
  const order = skinOrder();
  assert.equal(order.length, SKIN_IDS.length);
  assert.deepEqual([...order].sort(), [...SKIN_IDS].sort(), 'every id exactly once');
  assert.equal(order[0], 'default');
  assert.deepEqual(order.slice(-14), BONUS_ORDER);
  const firstBonus = order.findIndex((id) => bonusSum(id) > 0);
  assert.equal(firstBonus, order.length - 14, 'no bonus skin before the last fourteen');
  for (let i = 0; i < firstBonus; i++) assert.equal(skinBonus(order[i]), null, order[i] + ' is a look only');
  for (let i = firstBonus + 1; i < order.length; i++) assert.ok(bonusSum(order[i]) >= bonusSum(order[i - 1]), order[i] + ' is not weaker than the one before');
  assert.ok(bonusSum(order[order.length - 1]) > bonusSum(order[firstBonus]), 'the strongest bonus is the last one');
});

test('2.1 skin order: credits by price, then the Battle Pass season by season, achievements, Starter-Chrom', () => {
  const order = skinOrder();
  const S = CONFIG.cosmetics.skins;
  const plain = order.filter((id) => !skinBonus(id));
  // 2.2.1: Starter-Chrom and the skins for money share the section Exklusiv, after the master skins
  const groupOf = (id) => ({ default: 0, shop: 1, pass: 2, premium: 2, achievement: 3, mastery: 4, starter: 5, product: 5 })[S[id].source];
  const groups = plain.map(groupOf);
  for (let i = 1; i < groups.length; i++) assert.ok(groups[i] >= groups[i - 1], plain[i] + ' stands in its group');
  // the skins for credits: cheapest first, the same price in config order
  const shop = plain.filter((id) => S[id].source === 'shop');
  assert.deepEqual(shop, ['sunset', 'matrix', 'aurora', 'cobalt', 'volt', 'heartbeat', 'ember']);
  for (let i = 1; i < shop.length; i++) assert.ok(skinCost(shop[i]) >= skinCost(shop[i - 1]), shop[i] + ' costs no less than the one before');
  // pass skins: every one of them, season by season (2.2.1: by tier inside a season – tests/skins-2.2.1.test.mjs)
  const pass = plain.filter((id) => S[id].source === 'pass' || S[id].source === 'premium');
  assert.deepEqual([...pass].sort(), SKIN_IDS.filter((id) => S[id].source === 'pass' || S[id].source === 'premium').sort());
  assert.deepEqual([...pass.slice(0, 7)].sort(), [...CONFIG.pass.themes[0].skins].sort(), 'season 1 first');
  // 2.2 (user decision 09.12.2026): Veteran, Sturmreiter, Sturmläufer and Signalfeuer bring a bonus – among the
  // looks only Störsignal is left of the achievement skins
  assert.deepEqual(plain.filter((id) => S[id].source === 'achievement'), ['glitch']);
  assert.equal(plain[plain.length - 1], 'starter');
  // display only: the save and the id list keep the config order
  assert.deepEqual(SKIN_IDS, Object.keys(S));
  const p = fresh();
  p.cosmetics.owned.push('solarflare', 'sunset', 'toxic');
  assert.deepEqual(ownedSkins(p), ['default', 'toxic', 'sunset', 'solarflare'], 'ownedSkins: config order');
});

test('2.1 skin order: the shop list and the menu bar follow it – also with pass skins of later seasons left out', () => {
  const p = fresh();
  const view = skinsView(p, NOW).map((k) => k.id);
  const order = skinOrder();
  assert.deepEqual(view, order.filter((id) => view.includes(id)), 'the shop list is a part of the order, in order');
  assert.ok(view.length < order.length, 'later pass seasons are left out');
  assert.equal(view[0], 'default');
  assert.deepEqual(view.slice(-14), BONUS_ORDER);
  // the menu bar: what the player owns, the best at the right end
  p.cosmetics.owned.push('solarflare', 'holo', 'veteran', 'synth', 'volt', 'starter', 'worldbreaker', 'sunset');
  selectSkin(p, 'holo');
  const m = menuModel(p, NOW);
  // 2.2: Veteran has a bonus; 2.2.1: at the same +10 % the shop's Hologramm comes before the achievement skins
  assert.deepEqual(m.skins.map((k) => k.id), ['default', 'sunset', 'volt', 'synth', 'starter', 'holo', 'veteran', 'worldbreaker', 'solarflare']);
  assert.equal(m.skins.find((k) => k.selected).id, 'holo');
  // an owned pass skin of a later season stays listed, in its place
  const q = fresh();
  const laterSkin = CONFIG.pass.themes[2].skins[0];
  q.cosmetics.owned.push(laterSkin, 'neonghost');
  const ids = skinsView(q, NOW).map((k) => k.id);
  assert.ok(ids.includes(laterSkin));
  assert.ok(ids.indexOf(laterSkin) > ids.indexOf('ember') && ids.indexOf(laterSkin) < ids.indexOf('glitch')); // 2.2: the look-only achievement skin
});

test('2.1 skin order: read from CONFIG – a look-only skin that gets the strongest bonus moves to the very end', () => {
  const S = CONFIG.cosmetics.skins;
  const had = Object.prototype.hasOwnProperty.call(S.sunset, 'bonus');
  assert.equal(had, false);
  try {
    S.sunset.bonus = { damage: 0.5, maxHp: 0.5 };
    assert.equal(skinOrder()[SKIN_IDS.length - 1], 'sunset');
    S.sunset.bonus = { damage: 0.05 };
    assert.deepEqual(skinOrder().slice(-15), ['sunset', ...BONUS_ORDER], 'the weakest bonus opens the group');
    S.sunset.bonus = { damage: 'viel' };
    assert.equal(skinOrder()[1], 'sunset', 'a broken bonus is no bonus');
  } finally {
    delete S.sunset.bonus;
  }
  assert.equal(skinOrder()[1], 'sunset');
  // the skins for credits follow their price, not their place in CONFIG
  const cost = S.ember.cost;
  try {
    S.ember.cost = 1000;
    assert.deepEqual(skinOrder().slice(0, 3), ['default', 'ember', 'sunset'], 'the cheapest skin opens the shop group');
    S.ember.cost = 10000;
    assert.deepEqual(skinOrder().slice(5, 8), ['volt', 'heartbeat', 'ember'], 'the same price: config order');
  } finally {
    S.ember.cost = cost;
  }
  assert.deepEqual(skinOrder().slice(5, 8), ['volt', 'heartbeat', 'ember']);
});
