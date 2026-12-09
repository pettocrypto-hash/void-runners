// 2.2 C: the contract of the weekly challenge (PLAN-2.2.md §3, group V) – CONFIG.weekly (goals, needServer,
// mutators, rotations), meta/weekplan.js (week keys, seeds, the plan and its cycle), the achievement „Wochenheld“
// and its skin. The rows are frozen here as a literal copy: after a release a row is never changed, only appended
// (the server and older apps judge a week by its row – PLAN risk R9).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CONFIG } from '../src/config.js';
import { DAY_MS, dayIndex, keyOfIndex } from '../src/core/time.js';
import { defaultProfile, normalizeProfile } from '../src/meta/profile.js';
import { isWeekKey, msUntilNextWeek, weekKeyOf, weekOfSeed, weekPlan, weekSeed } from '../src/meta/weekplan.js';
import { SKIN_IDS, skinBonus, skinEffect, skinOrder } from '../src/meta/cosmetics.js';
import { hasIcon } from '../src/ui/icons.js';
import { cmpVersion } from '../src/meta/ranking.js';

const W = CONFIG.weekly;
const WEEK_MS = 7 * DAY_MS;
const NOW = Date.UTC(2026, 11, 8, 12);

// the plan as built for 2.2 (08.12.2026), rewritten before the release (09.12.2026, lead decision after group L's bot
// measurement: in eleven weeks a good bot beat the zone boss in at most 1 of 32 runs – zone 4, EINZELKÄMPFER beyond
// zone 1, VEX in zone 3 without GLASKANONE). After a release only ever append – a row of this list never changes again.
const FROZEN = [
  ['2026-12-07', 'vex', 0, ['single']],
  ['2026-12-14', 'nova', 0, ['elite']],
  ['2026-12-21', 'krait', 1, ['turbo']],
  ['2026-12-28', 'vex', 1, ['glasscannon']],
  ['2027-01-04', 'nova', 2, ['elite', 'glasscannon']],
  ['2027-01-11', 'krait', 0, ['elite']],
  ['2027-01-18', 'vex', 2, ['glasscannon']],
  ['2027-01-25', 'nova', 1, ['elite', 'glasscannon']],
  ['2027-02-01', 'krait', 2, ['glasscannon']],
  ['2027-02-08', 'vex', 0, ['single', 'elite']],
  ['2027-02-15', 'nova', 1, ['glasscannon']],
  ['2027-02-22', 'vex', 1, ['turbo', 'glasscannon']],
  ['2027-03-01', 'krait', 2, ['elite']],
  ['2027-03-08', 'nova', 0, ['glasscannon']],
  ['2027-03-15', 'vex', 0, ['single']],
  ['2027-03-22', 'krait', 1, ['turbo', 'glasscannon']],
  ['2027-03-29', 'nova', 2, ['glasscannon']],
  ['2027-04-05', 'vex', 2, ['elite', 'glasscannon']],
  ['2027-04-12', 'krait', 0, ['turbo']],
  ['2027-04-19', 'nova', 1, ['turbo', 'glasscannon']],
  ['2027-04-26', 'krait', 2, ['elite']],
  ['2027-05-03', 'vex', 0, ['single', 'glasscannon']],
  ['2027-05-10', 'nova', 0, ['turbo']],
  ['2027-05-17', 'krait', 1, ['elite', 'turbo']],
  ['2027-05-24', 'vex', 2, ['glasscannon']],
  ['2027-05-31', 'nova', 1, ['elite']],
].map(([week, characterId, zoneIndex, mutators]) => ({ week, characterId, zoneIndex, mutators, minVersion: '2.2.0' }));

const MUTATORS = ['single', 'elite', 'turbo', 'glasscannon'];
const content = (r) => ({ characterId: r.characterId, zoneIndex: r.zoneIndex, mutators: r.mutators, minVersion: r.minVersion });

// ---------------------------------------------------------------------------------------------
// week keys

test('weekKeyOf: Monday 00:00 UTC starts the week – Sunday 23:59:59.999 still belongs to the week before', () => {
  const monday = Date.UTC(2026, 11, 14);
  assert.equal(weekKeyOf(monday - 1), '2026-12-07', 'Sunday 23:59:59.999');
  assert.equal(weekKeyOf(monday), '2026-12-14', 'Monday 00:00:00.000');
  assert.equal(weekKeyOf(monday + WEEK_MS - 1), '2026-12-14', 'the next Sunday, last millisecond');
  assert.equal(weekKeyOf(NOW), '2026-12-07', 'Tuesday 08.12.2026');
  // every day of a week has the same key, also across a month and a year
  for (let d = 0; d < 7; d++) assert.equal(weekKeyOf(Date.UTC(2026, 11, 28 + d, 13)), '2026-12-28');
  assert.equal(weekKeyOf(Date.UTC(2027, 0, 3, 23, 59, 59, 999)), '2026-12-28');
  assert.equal(weekKeyOf(Date.UTC(2027, 0, 4)), '2027-01-04');
  // the UTC week, never the local one (a string or number timestamp is read alike)
  assert.equal(weekKeyOf(String(monday)), '2026-12-14');
  // a clock that broken has no week
  for (const bad of [NaN, Infinity, -1, 0, null, undefined, 'x', Date.UTC(1970, 0, 4, 23)]) assert.equal(weekKeyOf(bad), null, String(bad));
  assert.equal(weekKeyOf(Date.UTC(1970, 0, 5)), '1970-01-05', 'the first Monday since 1970');
});

test('msUntilNextWeek: up to the next Monday 00:00 UTC, always > 0', () => {
  const monday = Date.UTC(2026, 11, 14);
  assert.equal(msUntilNextWeek(monday - 1), 1);
  assert.equal(msUntilNextWeek(monday), WEEK_MS, 'a week that just began has a whole week left');
  assert.equal(msUntilNextWeek(NOW), monday - NOW);
  for (let i = 0; i < 400; i++) {
    const t = Date.UTC(2026, 0, 1) + i * 7777777;
    const left = msUntilNextWeek(t);
    assert.ok(left > 0 && left <= WEEK_MS, String(t));
    assert.notEqual(weekKeyOf(t + left), weekKeyOf(t), 'the next week begins there');
    assert.equal(weekKeyOf(t + left - 1), weekKeyOf(t), 'and not a millisecond earlier');
  }
  assert.ok(msUntilNextWeek(NaN) > 0 && msUntilNextWeek(-5) > 0, 'an invalid time counts as 0');
});

test('isWeekKey: the rule of profile.js over three years – compared through normalizeProfile', () => {
  const start = dayIndex('2026-01-01');
  let mondays = 0;
  for (let i = 0; i < 3 * 366; i++) {
    const key = keyOfIndex(start + i);
    const p = defaultProfile(NOW);
    p.weekly = { lastRewardWeek: key, tierWeeks: [0, 0, 0], weeks: {} };
    const kept = normalizeProfile(p, { now: NOW }).weekly.lastRewardWeek === key;
    assert.equal(isWeekKey(key), kept, key);
    assert.equal(weekKeyOf((start + i) * DAY_MS + 3600000) === key, kept, key + ': weekKeyOf agrees');
    if (kept) mondays++;
  }
  assert.ok(mondays >= 156 && mondays <= 157, `${mondays} Mondays in three years`);
  for (const bad of ['2026-12-7', '2026-12-08', '2026-02-30', '1969-12-29', 'x', '', 20261207, null, undefined, {}, ['2026-12-07']]) {
    const p = defaultProfile(NOW);
    p.weekly = { lastRewardWeek: bad, tierWeeks: [0, 0, 0], weeks: {} };
    assert.equal(normalizeProfile(p, { now: NOW }).weekly.lastRewardWeek, null, String(bad));
    assert.equal(isWeekKey(bad), false, String(bad));
  }
});

test('weekSeed / weekOfSeed: the seed and board name of a week, and back', () => {
  assert.equal(weekSeed('2026-12-07'), 'weekly-2026-12-07');
  assert.equal(weekOfSeed('weekly-2026-12-07'), '2026-12-07');
  for (const row of W.rotations) assert.equal(weekOfSeed(weekSeed(row.week)), row.week);
  for (const bad of ['2026-12-08', 'x', null]) assert.equal(weekSeed(bad), null, String(bad));
  for (const bad of ['weekly-2026-12-08', 'daily-2026-12-07', 'weekly-2026-12-07x', ' weekly-2026-12-07', 'weekly-', null, 7]) {
    assert.equal(weekOfSeed(bad), null, String(bad));
  }
});

// ---------------------------------------------------------------------------------------------
// CONFIG.weekly

test('CONFIG.weekly: the keys, the goals of the tiers and F2 (the week starts with the release)', () => {
  assert.deepEqual(Object.keys(W), ['boardSize', 'historyWeeks', 'tiers', 'goals', 'needServer', 'mutators', 'rotations']);
  assert.deepEqual(W.goals, { minTime: 60, surviveTime: 240, extractPortal: 3 });
  assert.equal(W.needServer, false, 'user decision F2 (08.12.2026)');
  // the tiers of 2.1 stay (the profile stores positions)
  assert.deepEqual(W.tiers, [{ credits: 100, passXp: 100 }, { credits: 150, passXp: 150 }, { credits: 250, passXp: 250 }]);
});

test('mutators: four ids that never change, never a relic id, plain rule numbers, a name, a text, an icon, a colour', () => {
  const M = W.mutators;
  assert.deepEqual(M.order, MUTATORS);
  assert.deepEqual(Object.keys(M), ['order', ...MUTATORS], 'nothing else in the block');
  assert.deepEqual(
    Object.fromEntries(MUTATORS.map((id) => [id, M[id].rules])),
    { single: { weaponSlots: 1 }, elite: { eliteMul: 3 }, turbo: { enemySpeed: 1.2 }, glasscannon: { damage: 1.75, maxHp: 0.6 } },
    'a changed number means a new mutator id',
  );
  const relicIds = new Set([...CONFIG.relics.order, ...Object.keys(CONFIG.relics)]);
  for (const id of MUTATORS) {
    const m = M[id];
    assert.ok(!relicIds.has(id), id + ' is no relic id');
    assert.ok(typeof m.name === 'string' && m.name.length >= 3 && m.name === m.name.toUpperCase(), id + ': name in capitals');
    assert.ok(typeof m.desc === 'string' && m.desc.length >= 10 && m.desc.length <= 50, id + ': a short text');
    assert.ok(hasIcon(m.icon), id + ': an icon that exists (' + m.icon + ')');
    assert.match(m.color, /^#[0-9a-f]{6}$/, id);
  }
  assert.deepEqual(MUTATORS.map((id) => M[id].name), ['EINZELKÄMPFER', 'ELITE-JAGD', 'TURBO-HORDE', 'GLASKANONE']);
  assert.equal(new Set(MUTATORS.map((id) => M[id].icon)).size, 4, 'four different icons');
});

// ---------------------------------------------------------------------------------------------
// the rows

test('rotations: frozen – the rows of 2.2 never change, new ones only at the end', () => {
  assert.ok(W.rotations.length >= FROZEN.length, 'no row removed');
  assert.deepEqual(W.rotations.slice(0, FROZEN.length), FROZEN);
  assert.equal(FROZEN.length, 26);
  assert.equal(FROZEN[FROZEN.length - 1].week, '2027-05-31');
});

test('rotations: one row per Monday without gaps from 07.12.2026, at least 12 weeks past the release', () => {
  const rows = W.rotations;
  assert.equal(rows[0].week, '2026-12-07', 'the DEV APK and the phone test see the week without a clock trick');
  const start = dayIndex(rows[0].week);
  rows.forEach((r, i) => {
    assert.ok(isWeekKey(r.week), r.week + ' is a Monday');
    assert.equal(dayIndex(r.week), start + 7 * i, r.week + ': row ' + (i + 1) + ' follows the one before by a week');
    assert.deepEqual(Object.keys(r), ['week', 'characterId', 'zoneIndex', 'mutators', 'minVersion'], r.week);
  });
  assert.ok(dayIndex(rows[rows.length - 1].week) - dayIndex('2027-01-04') >= 12 * 7, 'twelve weeks and more after a release in December');
});

test('rotations: only the four mutators, at most two per row without a shared rule key, never KRAIT with EINZELKÄMPFER', () => {
  const M = W.mutators;
  for (const r of W.rotations) {
    assert.ok(Object.keys(CONFIG.characters).includes(r.characterId), r.week + ': a runner');
    assert.ok(Number.isInteger(r.zoneIndex) && r.zoneIndex >= 0 && r.zoneIndex < CONFIG.zones.length, r.week + ': a zone');
    assert.ok(Array.isArray(r.mutators) && r.mutators.length >= 1 && r.mutators.length <= 2, r.week + ': one or two mutators');
    assert.equal(new Set(r.mutators).size, r.mutators.length, r.week + ': no mutator twice');
    for (const id of r.mutators) assert.ok(MUTATORS.includes(id), r.week + ': ' + id + ' is one of the four');
    const keys = r.mutators.flatMap((id) => Object.keys(M[id].rules));
    assert.equal(new Set(keys).size, keys.length, r.week + ': no rule key shared');
    assert.ok(!(r.characterId === 'krait' && r.mutators.includes('single')), r.week + ': KRAIT alone with the shock wave kills too slowly');
    assert.match(r.minVersion, /^\d+\.\d+\.\d+$/, r.week);
  }
  // the first four weeks: the PLAN-2.1 recommendation, one mutator each, in zone 1 or 2 (a newer player reaches tier 3)
  assert.deepEqual(W.rotations.slice(0, 4).map((r) => r.mutators), [['single'], ['elite'], ['turbo'], ['glasscannon']]);
  for (const r of W.rotations.slice(0, 4)) assert.ok(r.zoneIndex <= 1, r.week + ': zone 1 or 2');
  // variety: every runner and every mutator plays; a pair about every third week
  assert.deepEqual(new Set(W.rotations.map((r) => r.characterId)), new Set(Object.keys(CONFIG.characters)));
  const pairs = W.rotations.filter((r) => r.mutators.length === 2).length;
  assert.ok(pairs >= Math.floor(W.rotations.length / 5) && pairs <= Math.ceil(W.rotations.length / 3), `${pairs} pairs`);
  // the rows a bot measured (group L, 09.12.2026, lead decision – the CONFIG.weekly comment): tier 3 within reach in
  // every week. At the weekly's rules a zone-4 boss fell in at most 1 of 32 runs, EINZELKÄMPFER works only for VEX in
  // zone 1, and VEX and NOVA beat a zone-3 boss often enough only with GLASKANONE
  assert.deepEqual([...new Set(W.rotations.map((r) => r.zoneIndex))].sort(), [0, 1, 2], 'zones 1–3, no zone-4 week');
  for (const r of W.rotations) {
    if (r.mutators.includes('single')) assert.ok(r.characterId === 'vex' && r.zoneIndex === 0, r.week + ': EINZELKÄMPFER only for VEX in zone 1');
    if (r.zoneIndex === 2 && r.characterId !== 'krait') assert.ok(r.mutators.includes('glasscannon'), r.week + ': VEX and NOVA in zone 3 only with GLASKANONE');
  }
  // the rows of 2.2: runners and zones about evenly, every mutator in four weeks or more
  const count = (f) => FROZEN.filter(f).length;
  assert.deepEqual(['vex', 'nova', 'krait'].map((c) => count((r) => r.characterId === c)), [9, 9, 8], 'weeks per runner');
  assert.deepEqual([0, 1, 2].map((z) => count((r) => r.zoneIndex === z)), [9, 9, 8], 'weeks per zone');
  for (const id of MUTATORS) assert.ok(count((r) => r.mutators.includes(id)) >= 4, id + ' in four weeks or more');
  // never the same row twice within six weeks – across the start of the next cycle too
  const n = W.rotations.length;
  for (let i = 0; i < n; i++) {
    for (let d = 1; d <= 6; d++) assert.notDeepEqual(content(W.rotations[(i + d) % n]), content(W.rotations[i]), `${W.rotations[i].week} and ${d} weeks later`);
  }
});

// ---------------------------------------------------------------------------------------------
// weekPlan

test('weekPlan: each row as written, null before row 1 and for anything but a Monday', () => {
  for (const r of W.rotations) {
    assert.deepEqual(weekPlan(r.week), { week: r.week, seed: 'weekly-' + r.week, ...content(r) }, r.week);
  }
  assert.equal(weekPlan('2026-11-30'), null, 'the week before row 1');
  assert.equal(weekPlan('1970-01-05'), null);
  for (const bad of ['2026-12-08', 'x', null, undefined, 20261207]) assert.equal(weekPlan(bad), null, String(bad));
  // a copy: changing the result never changes the plan
  const p = weekPlan('2026-12-07');
  p.mutators.push('elite');
  assert.deepEqual(weekPlan('2026-12-07').mutators, ['single']);
  assert.deepEqual(W.rotations[0].mutators, ['single']);
  // the week of now (08.12.2026) has its row
  assert.equal(weekPlan(weekKeyOf(NOW)).characterId, 'vex');
});

test('weekPlan: after the last row the plan starts again at row 1 (F3) – week by week, with its own week and seed', () => {
  const rows = W.rotations;
  const n = rows.length;
  const start = dayIndex(rows[0].week);
  for (let k = 0; k < 3 * n; k++) {
    const week = keyOfIndex(start + 7 * (n + k));
    const plan = weekPlan(week);
    assert.ok(plan, week);
    assert.deepEqual(plan, { week, seed: 'weekly-' + week, ...content(rows[k % n]) }, week + ' plays row ' + ((k % n) + 1));
  }
  assert.deepEqual(content(weekPlan(keyOfIndex(start + 7 * n))), content(rows[0]), 'the week after the last row is row 1');
  // far ahead too
  const far = keyOfIndex(start + 7 * (100 * n + 5));
  assert.deepEqual(content(weekPlan(far)), content(rows[5]));
});

test('weekPlan: a broken plan or row is never guessed – null instead', () => {
  const keep = W.rotations;
  const last = keep[keep.length - 1].week;
  const after = keyOfIndex(dayIndex(last) + 7);
  try {
    // a gap: the weeks inside keep their rows, the gap week has none, nothing cycles
    W.rotations = keep.filter((r) => r.week !== '2027-01-11');
    assert.equal(weekPlan('2027-01-11'), null, 'no row for the gap');
    assert.equal(weekPlan('2027-01-18'), null, 'a row out of place is not read as the next one');
    assert.deepEqual(content(weekPlan('2027-01-04')), content(keep[4]));
    assert.equal(weekPlan(after), null, 'a plan with a gap does not cycle');
    // broken rows
    const bad = (patch) => {
      W.rotations = keep.map((r, i) => (i === 1 ? { ...r, ...patch } : r));
      return weekPlan(keep[1].week);
    };
    assert.equal(bad({ characterId: 'nobody' }), null, 'unknown runner');
    assert.equal(bad({ characterId: 'constructor' }), null, 'not an own runner');
    assert.equal(bad({ zoneIndex: 4 }), null, 'zone out of range');
    assert.equal(bad({ zoneIndex: 0.5 }), null);
    assert.equal(bad({ mutators: [] }), null, 'no mutator');
    assert.equal(bad({ mutators: ['single', 'elite', 'turbo'] }), null, 'three mutators');
    assert.equal(bad({ mutators: ['elite', 'elite'] }), null, 'twice');
    assert.equal(bad({ mutators: ['glass'] }), null, 'a relic id is no mutator');
    assert.equal(bad({ mutators: ['toString'] }), null);
    assert.equal(bad({ minVersion: '2.2' }), null, 'a version x.y.z');
    assert.ok(bad({}), 'the unchanged row still plays');
    // two mutators on the same rule key
    const M = W.mutators;
    const keepRules = M.turbo.rules;
    M.turbo.rules = { enemySpeed: 1.2, eliteMul: 2 };
    try {
      W.rotations = keep;
      assert.equal(weekPlan('2027-05-17'), null, 'ELITE-JAGD and a mutator that also sets eliteMul');
    } finally {
      M.turbo.rules = keepRules;
    }
    W.rotations = [];
    assert.equal(weekPlan('2026-12-07'), null, 'no plan');
  } finally {
    W.rotations = keep;
  }
  assert.ok(weekPlan(after), 'restored');
});

test('weekplan.js is pure: only the config and core/time.js, no clock, no browser, no random', () => {
  const src = readFileSync(new URL('../src/meta/weekplan.js', import.meta.url), 'utf8');
  const imports = [...src.matchAll(/^import .* from '([^']+)';$/gm)].map((m) => m[1]);
  assert.deepEqual(imports, ['../config.js', '../core/time.js']);
  const code = src.replace(/^\s*\/\/.*$/gm, '');
  for (const word of ['Date.now', 'new Date', 'Math.random', 'window', 'document', 'navigator', 'localStorage', 'performance']) {
    assert.ok(!code.includes(word), 'no ' + word);
  }
});

// ---------------------------------------------------------------------------------------------
// the achievement and its skin (F5: a look only – since the user's decision of 09.12.2026 +5 % damage and +5 % HP)

test('achievement weekly4: tier 3 in four weeks, appended at the very end, the skin and never credits', () => {
  const list = CONFIG.achievements;
  // 2.2 A: only the depths of DER ABGRUND came after it
  const LATER = ['abyss5', 'abyss10', 'abyss15', 'abyss20', 'abyss25'];
  assert.deepEqual(list.slice(-LATER.length).map((x) => x.id), LATER, 'after it only achievements added later');
  const a = list[list.length - 1 - LATER.length];
  assert.equal(a.id, 'weekly4', 'new achievements only at the end');
  assert.equal(list.filter((x) => x.id === 'weekly4').length, 1);
  assert.equal(a.stat, 'weeklyTier3');
  assert.equal(a.n, 4);
  assert.deepEqual(a.reward, { skin: 'beacon' }, 'the skin and nothing else');
  assert.ok(!('credits' in a.reward) && !('title' in a.reward));
  assert.ok(typeof a.name === 'string' && a.name.length >= 3);
  assert.ok(typeof a.desc === 'string' && /\.$/.test(a.desc));
  assert.ok(hasIcon(a.icon), a.icon);
});

test('skin beacon: appended at the very end, for the achievement, +5 % damage and +5 % HP (user decision 09.12.2026, replaces F5), a valid effect, far from every look', () => {
  const S = CONFIG.cosmetics.skins;
  const ids = Object.keys(S);
  // 2.2 A: only Tiefenrausch came after it
  assert.deepEqual(ids.slice(-1), ['abyssal'], 'after it only skins added later');
  assert.equal(ids[ids.length - 2], 'beacon', 'new skins only at the end (a save keeps the list in config order)');
  assert.deepEqual(SKIN_IDS, ids);
  const s = S.beacon;
  assert.equal(s.source, 'achievement');
  // F5 (08.12.2026) made it a look only; the user's decision of 09.12.2026 – special achievement skins that take great
  // effort bring a bonus – replaces that. Never above Weltenbrecher's weight and never in the daily or the weekly
  assert.deepEqual(s.bonus, { damage: 0.05, maxHp: 0.05 });
  assert.deepEqual(skinBonus('beacon'), { damage: 0.05, maxHp: 0.05 });
  assert.equal(s.cost, undefined);
  assert.equal(s.product, undefined);
  for (const k of Object.keys(s)) assert.ok(['name', 'desc', 'color', 'trail', 'source', 'effect', 'bonus'].includes(k), 'only visual fields and its bonus: ' + k);
  assert.deepEqual(skinEffect('beacon'), { trail: 'pulse', aura: '', sparks: '#ffffff' });
  assert.equal(s.effect.signature, undefined, 'a signature effect belongs to the skins for money');
  assert.match(s.color, /^#[0-9a-f]{6}$/);
  assert.match(s.trail, /^#[0-9a-f]{6}$/);
  assert.ok(s.name.length >= 3 && s.name.length <= 14, s.name);
  assert.ok(s.desc.length >= 15 && s.desc.length <= 60 && /\.$/.test(s.desc), s.desc);
  assert.ok(CONFIG.achievements.some((a) => a.reward && a.reward.skin === 'beacon'));
  // clearly its own look (the rules of tests/skins.test.mjs for Starter-Chrom)
  assert.ok(oklab(s.color)[0] >= 0.5, 'bright enough on the dark zone backgrounds');
  assert.ok(dE(s.color, s.trail) >= 0.1, 'ship and trail differ');
  const looks = Object.entries(S)
    .filter(([id, x]) => x.color && id !== 'beacon')
    .map(([id, x]) => ({ id, color: x.color, trail: x.trail || x.color }))
    .concat(Object.entries(CONFIG.characters).map(([id, c]) => ({ id: 'runner ' + id, color: c.color, trail: c.color })));
  for (const o of looks) {
    const ship = dE(s.color, o.color);
    assert.ok(ship >= 0.08, `beacon vs ${o.id}: ship colours ΔE ${ship.toFixed(3)} < 0.08`);
    assert.ok(ship + dE(s.trail, o.trail) >= 0.2, `beacon vs ${o.id}: ship + trail`);
  }
  // shown among the bonus skins of weight 0.1, before Sternenfeuer; 2.2.1 (PLAN-2.3 E): at the same strength in the
  // order of the sections – the achievement skins in the order of the ERFOLGE list, then the master skins
  const order = skinOrder();
  assert.equal(order.indexOf('beacon'), order.indexOf('worldbreaker') + 1);
  // 2.2 A: Tiefenrausch (+10 % area, the next achievement) follows, then Plasmakern and Giftzahn
  assert.deepEqual(order.slice(order.indexOf('beacon') + 1, order.indexOf('novamaster')), ['abyssal', 'vexmaster', 'kraitmaster']);
  assert.ok(order.indexOf('beacon') > order.indexOf('starter'));
});

/** OKLab of '#rrggbb' (the colour rules of tests/rewards.test.mjs and tests/skins.test.mjs). */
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

test('weekly plan (2.2 N1): the app carries at least every row’s minVersion – an older build would see every weekly run of that row refused by the server (rule week, never version), and the DEV app never goes online to show it', () => {
  assert.match(CONFIG.version, /^\d+\.\d+\.\d+$/);
  for (const r of CONFIG.weekly.rotations) {
    assert.ok(cmpVersion(CONFIG.version, r.minVersion) >= 0, r.week + ': the app is ' + CONFIG.version + ', the row needs ' + r.minVersion);
  }
});
