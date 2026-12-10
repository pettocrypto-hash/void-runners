// 2.2 A (PLAN-2.2.md §1, the build plan's §3.1): DER ABGRUND's values – CONFIG.abyss, the five depth achievements and the
// skin of depth 25 (Tiefenrausch). Shape only; the simulation is tests/abyss-sim.test.mjs, the meta layer
// tests/abyss-meta.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { CONFIG } from '../src/config.js';
import { skinBonus, skinEffect, skinOrder } from '../src/meta/cosmetics.js';
import { hasIcon } from '../src/ui/icons.js';

const A = CONFIG.abyss;
const S = CONFIG.cosmetics.skins;
const LIST = JSON.parse(readFileSync(new URL('../assets/music/tracks.json', import.meta.url), 'utf8'));
const TRACKS = LIST.tracks;
const DEPTHS = [5, 10, 15, 20, 25];

test('abyss config: the clock, the zone object with every field the game reads, no boss and no storm of its own', () => {
  assert.ok(A && typeof A === 'object', 'CONFIG.abyss');
  assert.ok(Number.isInteger(A.every) && A.every > 0, 'every: whole seconds per depth');
  assert.ok(Number.isInteger(A.block) && A.block >= 2, 'block: a depth boss every block-th depth');
  // the golden portal after a depth boss closes inside the first depth of the next block: an exit is always at a depth
  // block × k + 1 (the server's rule, ranking.js checkAbyssRun)
  assert.ok(CONFIG.portal.finalLife < A.every, 'the golden portal closes before the next depth');
  const z = A.zone;
  assert.equal(z.id, 'abyss');
  assert.equal(z.name, 'DER ABGRUND');
  assert.equal(z.boss, null, 'no zone boss: the depth bosses come with the gates');
  assert.equal(z.storm, null, 'no storm of its own: ION-STURM\'s from stormFrom on');
  for (const k of ['bg', 'grid', 'accent', 'accent2']) assert.match(z.palette[k], /^#[0-9a-f]{6}$/, 'palette.' + k);
  assert.ok(TRACKS.includes(z.music), 'music ' + z.music);
  // the mix: the enemies of all four zones (spawner.js reads zone.mix and zone.mixAs)
  const types = Object.keys(CONFIG.enemies);
  assert.deepEqual(Object.keys(z.mix).sort(), [...types].sort(), 'a weight for every enemy type');
  for (const t of types) assert.ok(z.mix[t] > 0, t + ' comes');
  const timeline = new Set(CONFIG.spawner.timeline.flatMap((k) => Object.keys(k.mix)));
  for (const [t, as] of Object.entries(z.mixAs)) {
    assert.ok(types.includes(t) && !timeline.has(t), t + ': a type the timeline does not know');
    assert.ok(timeline.has(as), t + ' follows ' + as);
  }
  for (const t of types) assert.ok(timeline.has(t) || z.mixAs[t], t + ': has a weight in the timeline');
  // FUNKE and WEBER half as often as in ION-STURM (PLAN-2.2.md §1: the enemies of all zones, not a fifth ION-STURM)
  const storm = CONFIG.zones[3].mix;
  assert.ok(z.mix.funke <= storm.funke * 0.5 + 1e-9 && z.mix.weber <= storm.weber * 0.5 + 1e-9);
  // the multipliers come from ION-STURM (createWorld: world.mods of zone 4) – the abyss zone carries none of its own
  for (const k of ['hpMul', 'damageMul', 'bossHpMul', 'miniHpMul', 'creditMul', 'xpMul', 'heatMax', 'dailyBossHpMul', 'dailyCreditMul', 'eventTypes', 'bossMusic']) {
    assert.equal(k in z, false, 'no ' + k);
  }
});

test('abyss config: the curve per depth, the depth bosses, the mini-bosses, the storm, the wage, the loads and the limits', () => {
  const c = A.curve;
  // 2.3 tuning: the curve may start before depth 1 (after below 1: depth 1 carries 1 − after steps already)
  assert.ok(Number.isInteger(c.after) && c.after >= -10 && c.after < A.block, 'curve.after');
  for (const k of ['hp', 'damage', 'rate', 'alive', 'speed']) assert.ok(c[k] >= 1, 'curve.' + k + ' never makes it easier');
  for (const k of ['rateMax', 'aliveMax', 'speedMax']) assert.ok(c[k] >= 1, 'curve.' + k);
  assert.ok(Number.isInteger(A.late.after) && A.late.after > c.after && A.late.hp >= 1 && A.late.damage >= 1);
  assert.ok(Number.isInteger(A.maxAlive) && A.maxAlive > 0 && A.maxAlive <= CONFIG.limits.enemies - 20, 'maxAlive within the pool');
  assert.ok(A.bosses.length >= 1);
  for (const id of A.bosses) {
    const b = CONFIG.bosses[id];
    assert.ok(b && typeof b.hp === 'number' && Array.isArray(b.patterns), id + ' is a boss');
    assert.ok(CONFIG.zones.some((z) => z.boss === id), id + ' is a zone boss');
  }
  assert.deepEqual(A.bosses, CONFIG.zones.map((z) => z.boss), 'the four zone bosses in their order');
  for (const k of ['hp', 'rate', 'damage']) assert.ok(A.boss[k] >= 0, 'boss.' + k);
  assert.ok(A.boss.base > 0 && Number.isFinite(A.boss.base), 'boss.base: every warden’s HP');
  assert.ok(Number.isInteger(A.mini.repMax) && A.mini.repMax >= 0);
  assert.ok(Number.isInteger(A.stormFrom) && A.stormFrom > 1);
  assert.ok(CONFIG.zones[3].storm && typeof CONFIG.zones[3].storm === 'object', 'ION-STURM has the storm the abyss borrows');
  // 2.3 C (the user's decision of 09.12.2026, PLAN-2.3.md): a fixed wage instead of coins – 25 a depth, 100 a warden,
  // + 20 % a pact; the cap of 600 and the pay factor of 2.2 are gone (an exit after warden 1 / 2 / 4: 225 / 450 / 900)
  assert.deepEqual(A.wage, { depth: 25, warden: 100, pact: 0.2 });
  assert.deepEqual(['creditCap' in A, 'pay' in A], [false, false], 'no cap, no pay factor');
  // 2.3 B: every load starts with a block and stays – the storm is one of them; a crack warns long enough to dodge
  // (the fairness rule: ≥ 0.6 s); a warden rages sooner and harder than every other boss
  for (const [k, l] of Object.entries(A.loads)) {
    assert.ok(Number.isInteger(l.from) && l.from > A.block && (l.from - 1) % A.block === 0, 'loads.' + k + ' starts with a block after the first');
  }
  assert.equal((A.stormFrom - 1) % A.block, 0, 'the storm starts with a block');
  assert.deepEqual(Object.keys(A.loadToasts).map(Number).sort((a, b) => a - b), [...new Set([A.stormFrom, ...Object.values(A.loads).map((l) => l.from)])].sort((a, b) => a - b), 'one toast line per depth where a load starts');
  assert.ok(A.loads.cracks.warn >= 0.6 && A.loads.cracks.life > 0 && A.loads.cracks.every > A.loads.cracks.warn, 'cracks');
  assert.ok(A.rage.after > 0 && A.rage.after <= CONFIG.bosses.enrageAfter && A.rage.mul >= CONFIG.bosses.enrageMul, 'rage');
  // 2.3 D: six pacts, two offered after every warden
  assert.deepEqual([A.pacts.offer, A.pacts.order.length], [2, 6]);
  // 2.3 A: its own songs by depth and the warden's; while one cannot play, main.js falls back to the 2.2 zone songs
  assert.deepEqual(A.music, ['abyss1', 'abyss2', 'abyss3']);
  assert.equal(A.wardenMusic, 'warden');
  assert.ok(Number.isInteger(A.musicDepths) && A.musicDepths > 0, 'musicDepths');
  assert.equal(A.musicDepths % A.block, 0, 'a song changes only where a block starts – after a warden, never mid-block');
  assert.deepEqual(A.fallbackMusic.slice().sort(), ['zone1', 'zone2', 'zone3', 'zone4'], 'the 2.2 songs stand in');
  for (const t of A.fallbackMusic) assert.ok(TRACKS.includes(t), t);
});

test('abyss config (2.3 A): its four songs are listed in tracks.json with a loop, their files are the ones the list names (hash), the warden song opens before its drop', () => {
  for (const t of [...A.music, A.wardenMusic]) {
    assert.ok(TRACKS.includes(t), t + ' listed');
    const mix = LIST.mix[t];
    assert.ok(mix && Array.isArray(mix.loop) && mix.loop.length === 2, t + ' has its loop');
    assert.ok(mix.loop[0] > 0 && mix.loop[1] - mix.loop[0] >= 60, t + ': a long loop after the intro (it plays for up to ten depths)');
    const file = readFileSync(new URL(`../assets/music/${t}.mp3`, import.meta.url));
    assert.ok(file.length > 500000 && file.length < 4000000, t + ': a real song of 0.5–4 MB');
    assert.equal(createHash('sha256').update(file).digest('hex').slice(0, 10), LIST.versions[t], t + ': the file the list names (?v= cache busting)');
  }
  const w = LIST.mix[A.wardenMusic];
  assert.ok(w.start > 0 && w.start < w.loop[0], 'the warden song starts one bar before its drop, ahead of the loop');
});

test('abyss config: five depth achievements appended at the very end – titles, the frames and the skin, never credits', () => {
  const list = CONFIG.achievements;
  const tail = list.slice(-DEPTHS.length);
  assert.deepEqual(tail.map((a) => a.id), DEPTHS.map((n) => 'abyss' + n), 'appended after every older achievement');
  assert.equal(new Set(list.map((a) => a.id)).size, list.length, 'ids unique');
  const titles = ['Taucher', 'Tiefgänger', 'Schattenläufer', 'Abgrundläufer'];
  const names = ['Erster Abstieg', 'Tiefenmesser', 'Lichtlos', 'Bodenlos', 'Grundberührung'];
  tail.forEach((a, i) => {
    assert.equal(a.stat, 'abyssDepth', a.id);
    assert.equal(a.n, DEPTHS[i], a.id);
    assert.equal(a.name, names[i], a.id);
    assert.equal(a.desc, `Erreiche Tiefe ${DEPTHS[i]} im Abgrund.`, a.id);
    assert.ok(hasIcon(a.icon), a.id + ': icon ' + a.icon);
    assert.equal('credits' in a.reward, false, a.id + ': never credits');
    if (i < 4) assert.deepEqual(a.reward, { title: titles[i] }, a.id);
    else assert.deepEqual(a.reward, { skin: 'abyssal' }, a.id);
  });
  // no other achievement uses the stat, and no title is used twice
  assert.equal(list.filter((a) => a.stat === 'abyssDepth').length, DEPTHS.length);
  const allTitles = list.map((a) => a.reward && a.reward.title).filter(Boolean);
  assert.equal(new Set(allTitles).size, allTitles.length, 'titles unique');
  // the frames: keyed by the depths of the title achievements, mastery frame ids, rising
  const F = A.frames;
  assert.deepEqual(Object.keys(F).map(Number), DEPTHS.slice(0, 4));
  const mastery = Object.values(CONFIG.mastery.frames);
  for (const v of Object.values(F)) assert.ok(mastery.includes(v), v + ' is a mastery frame');
  assert.deepEqual(Object.values(F), ['bronze', 'silver', 'gold', 'master']);
});

/** '#rrggbb' → OKLab [L, a, b] (the colour rules of tests/rewards.test.mjs, tests/skins.test.mjs). */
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

function dE(a, b) {
  const x = oklab(a);
  const y = oklab(b);
  return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
}

test('skin abyssal (Tiefenrausch): appended at the very end, for depth 25, +10 % area – never above Weltenbrecher – and its own look', () => {
  const ids = Object.keys(S);
  assert.equal(ids[ids.length - 1], 'abyssal', 'new skins only at the end (a save keeps the list in config order)');
  const s = S.abyssal;
  assert.equal(s.name, 'Tiefenrausch');
  assert.equal(s.source, 'achievement');
  assert.equal(s.cost, undefined);
  assert.equal(s.product, undefined);
  for (const k of Object.keys(s)) assert.ok(['name', 'desc', 'color', 'trail', 'source', 'effect', 'bonus'].includes(k), 'only visual fields and its bonus: ' + k);
  assert.ok(CONFIG.achievements.some((a) => a.id === 'abyss25' && a.reward.skin === 'abyssal'));
  // the user's rule of 09.12.2026: a small bonus, not stronger than Weltenbrecher (+10 % damage)
  assert.deepEqual(s.bonus, { area: 0.1 });
  const b = skinBonus('abyssal');
  assert.deepEqual(b, { area: 0.1 });
  const weight = (x) => Object.values(x).reduce((a, v) => a + v, 0);
  assert.ok(weight(b) <= weight(skinBonus('worldbreaker')) + 1e-9, 'weight ≤ Weltenbrecher');
  assert.ok(!(b.damage > 0.1), 'never more damage than Weltenbrecher');
  assert.deepEqual(skinEffect('abyssal'), { trail: 'pulse', aura: '', sparks: '#c6ff4d' });
  // shown among the bonus skins of weight 0.1; 2.2.1 (PLAN-2.3 E): at the same strength in the order of the sections,
  // so it is the last achievement skin (the ERFOLGE list ends with Grundberührung) and the master skins follow
  const order = skinOrder();
  assert.equal(order.indexOf('abyssal'), order.indexOf('beacon') + 1);
  assert.equal(order.indexOf('abyssal') + 1, order.indexOf('vexmaster'));
  assert.ok(order.indexOf('abyssal') < order.indexOf('novamaster'), 'before Sternenfeuer (+15 % area)');
  // the palette rule of every new skin (tests/rewards.test.mjs): text, brightness, ship vs trail, far from every look
  assert.match(s.color, /^#[0-9a-f]{6}$/);
  assert.match(s.trail, /^#[0-9a-f]{6}$/);
  assert.ok(s.name.length >= 3 && s.name.length <= 14, s.name);
  assert.ok(s.desc.length >= 15 && s.desc.length <= 60 && /\.$/.test(s.desc), s.desc);
  assert.ok(oklab(s.color)[0] >= 0.5, 'bright enough on the dark zone backgrounds');
  assert.ok(dE(s.color, s.trail) >= 0.1, 'ship and trail differ');
  const looks = Object.entries(S)
    .filter(([id, x]) => x.color && id !== 'abyssal')
    .map(([id, x]) => ({ id, color: x.color, trail: x.trail || x.color }))
    .concat(Object.entries(CONFIG.characters).map(([id, c]) => ({ id: 'runner ' + id, color: c.color, trail: c.color })));
  assert.ok(looks.length > 60);
  for (const o of looks) {
    const ship = dE(s.color, o.color);
    assert.ok(ship >= 0.08, `abyssal vs ${o.id}: ship colours ΔE ${ship.toFixed(3)} < 0.08`);
    assert.ok(ship + dE(s.trail, o.trail) >= 0.2, `abyssal vs ${o.id}: ship + trail`);
  }
});
