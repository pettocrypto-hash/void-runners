// 2.2 relics (PLAN-2.2.md §2, the user's „Ja, so bauen“ of 08.12.2026): before a run the player may wear one relic –
// a drawback and an advantage as plain rule numbers (CONFIG.relics, game/rules.js buildRules → world.rules). This is
// the simulation side: the builder and its checks, the five relics in the run, the daily that never plays one, the
// summary that names it, and no hidden credit bonus. Normal runs without a relic: tests/run-golden.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CONFIG } from '../src/config.js';
import * as G from '../src/game/index.js';
import { abilityDamage } from '../src/game/abilities.js';
import { bossKilled, spawnBossAt } from '../src/game/bosses.js';
import { killEnemy } from '../src/game/combat.js';
import { spawnEnemy } from '../src/game/enemies.js';
import { HZ_STRIKE } from '../src/game/hazards.js';
import { evolveWeapon, rollChestChoices, rollChoices, setPassiveLevel, setWeaponLevel } from '../src/game/upgrades.js';

const DT = 1 / 60;
const IDLE = { mx: 0, my: 0, ab: 0 };
const RELICS = CONFIG.relics.order;
// what a normal run plays with – every key a relic may set (0 / -1: use CONFIG)
const NEUTRAL = { maxHp: 1, damage: 1, cooldown: 1, weaponSlots: 0, weaponSteps: 1, creditFill: true, noAbilities: false, stormZone: -1, portalLife: 0, bossAt: 0, miniFirstAt: 0, eliteMul: 1, enemySpeed: 1 };
// a mid-level shop as meta/shop.computeMetaBonuses gives it; MUL / PLUS / MUL_CD add a worn skin's bonus
const META = {
  add: { armor: 1, regen: 0.2, crit: 0.06 },
  pct: { maxHp: 0.24, damage: 0.18, moveSpeed: 0.08, cooldown: -0.12, magnet: 0.24, area: 0.1 },
  rerolls: 2,
  revives: 1,
  retention: 0.1,
  weapons: ['railgun'],
  abilities: { nova: 3, dash: 2, storm: 2 },
};
const MUL = { ...META, mul: { damage: 1.2, maxHp: 1.2 } };
const PLUS = { ...META, plus: { crit: 0.1 } };
const MUL_CD = { ...META, mul: { cooldown: 0.9 } };

const near = (a, b, msg, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps * Math.max(1, Math.abs(b)), `${msg}: ${a}, want ${b}`);
const plain = (s) => JSON.parse(JSON.stringify(s));
const label = (v) => (typeof v === 'string' ? `'${v}'` : String(v));

/**
 * Plays `opts` with the bot until `seconds` or the run ends – exactly as tools/make-run-golden.mjs records a run (the
 * bot decides every 12 frames, inputs in whole 64ths, an ability press is a single event), so the golden's options
 * played here give the golden run.
 */
function botRun(opts, seconds, policy = { extractAt: 0, extractFinal: true, abilities: true }) {
  const w = G.createWorld(opts);
  w.bot = { ...policy };
  const held = { mx: 0, my: 0, ab: 0 };
  const input = { mx: 0, my: 0, ab: 0 };
  let frame = 0;
  let guard = 0;
  while (w.time < seconds) {
    if (w.state === 'levelup') {
      assert.ok(++guard < 500, 'level-up loop');
      G.applyChoice(w, G.botChoose(w));
      continue;
    }
    if (w.state === 'portal') {
      assert.ok(++guard < 500, 'portal loop');
      G.chooseExtraction(w, G.botPortal(w));
      continue;
    }
    guard = 0;
    if (w.state !== 'playing') break;
    if (frame % 12 === 0) {
      G.botInput(w, held);
      input.mx = Math.round(held.mx * 64) / 64;
      input.my = Math.round(held.my * 64) / 64;
    }
    input.ab = held.ab || 0;
    held.ab = 0;
    frame++;
    G.stepWorld(w, DT, input);
    w.events.clear();
  }
  return { w, summary: plain(G.getRunSummary(w)) };
}

/** Steps `w` standing still until `until` s: offers take card 0, portals are declined; onStep(w) sees the events. */
function idle(w, until, onStep = null) {
  let guard = 0;
  while (w.time < until) {
    if (w.state === 'levelup') {
      assert.ok(++guard < 500, 'level-up loop');
      G.applyChoice(w, 0);
      continue;
    }
    if (w.state === 'portal') {
      assert.ok(++guard < 500, 'portal loop');
      G.chooseExtraction(w, false);
      continue;
    }
    guard = 0;
    if (w.state !== 'playing') break;
    G.stepWorld(w, DT, IDLE);
    if (onStep !== null) onStep(w);
    w.events.clear();
  }
}

/** A test relic in CONFIG.relics for the duration of fn (removed afterwards). */
function withRelic(def, fn) {
  CONFIG.relics.zztest = def;
  try {
    return fn();
  } finally {
    delete CONFIG.relics.zztest;
  }
}

// --- the builder -------------------------------------------------------------------------------

test('2.2 relics: buildRules copies a relic\'s CONFIG rules into a fresh plain object – every other key neutral', () => {
  assert.deepEqual(RELICS, ['glass', 'solo', 'silence', 'stormfront', 'rush']);
  for (const id of RELICS) {
    const src = CONFIG.relics[id].rules;
    const r = G.buildRules(id, {});
    assert.ok(r !== null && Object.getPrototypeOf(r) === Object.prototype, `${id}: a plain object`);
    assert.deepEqual(Object.keys(r), ['id', ...Object.keys(NEUTRAL)], `${id}: the same keys in the same order`);
    assert.equal(r.id, id);
    assert.ok(Object.keys(src).every((k) => k in NEUTRAL), `${id}: every config rule is a known key`);
    for (const k of Object.keys(NEUTRAL)) {
      const want = !(k in src) ? NEUTRAL[k] : k === 'stormZone' ? CONFIG.zones.findIndex((z) => z.id === src[k]) : src[k];
      assert.equal(r[k], want, `${id}.${k}`);
    }
    // fresh: never a CONFIG object, a new one per call – changing it changes nothing else
    assert.notEqual(G.buildRules(id, {}), r);
    r.maxHp = 0.123;
    assert.notEqual(G.buildRules(id, {}).maxHp, 0.123);
    assert.notEqual(CONFIG.relics[id].rules.maxHp, 0.123);
  }
  // spelled out: what the five relics play with (the lead's defaults of 08.12.2026)
  const of = (id, rules) => ({ id, ...NEUTRAL, ...rules });
  assert.deepEqual(G.buildRules('glass', {}), of('glass', { maxHp: 0.5, damage: 1.3 }));
  assert.deepEqual(G.buildRules('solo', {}), of('solo', { weaponSlots: 1, weaponSteps: 2, creditFill: false }));
  assert.deepEqual(G.buildRules('silence', {}), of('silence', { noAbilities: true, cooldown: 0.8 }));
  assert.deepEqual(G.buildRules('stormfront', {}), of('stormfront', { stormZone: 3 })); // ION-STURM's storm, by index
  assert.equal(CONFIG.zones[3].id, 'storm');
  assert.deepEqual(G.buildRules('rush', {}), of('rush', { portalLife: 10, bossAt: 240, miniFirstAt: 60 }));
});

test('2.2 relics: buildRules – a value out of range or of the wrong kind falls back to the neutral value, key by key', () => {
  const P = CONFIG.portal;
  const B = CONFIG.bosses;
  const good = {
    maxHp: [0.1, 0.5, 1],
    damage: [1, 1.3, 3],
    cooldown: [0.5, 0.8, 1],
    weaponSlots: [1, 2, CONFIG.run.weaponSlots],
    weaponSteps: [1, 2, 4],
    creditFill: [false, true],
    noAbilities: [true, false],
    portalLife: [P.warnAt + 0.5, 10, P.life],
    bossAt: [P.firstAt, P.firstAt + P.interval, B.zoneAt - P.interval],
    miniFirstAt: [0.5, 60, B.miniFirstAt],
  };
  const bad = {
    maxHp: [0.09, 1.01, 0, -0.5, NaN, Infinity, '0.5', null, true, [0.5]],
    damage: [0.99, 3.01, 0, NaN, -Infinity, '1.3', null],
    cooldown: [0.49, 1.01, 0, NaN, '0.8'],
    weaponSlots: [0, CONFIG.run.weaponSlots + 1, 1.5, -1, NaN, '1', true],
    weaponSteps: [0, 5, 2.5, -2, '2', null],
    creditFill: [0, 1, 'false', null, undefined],
    noAbilities: [1, 'true', null],
    stormZone: ['neon', 'desert', 'core', 'zz', 'STORM', 3, '', null, 'toString', 'heatMax'],
    portalLife: [P.warnAt, P.warnAt - 1, P.life + 0.01, 0, -10, NaN, Infinity, '10'],
    bossAt: [B.zoneAt, B.zoneAt + P.interval, P.firstAt - 1, 250, 240.5, 0, -60, NaN, '240'],
    miniFirstAt: [0, -1, B.miniFirstAt + 0.01, NaN, Infinity, '60'],
  };
  for (const k of Object.keys(good)) {
    for (const v of good[k]) withRelic({ rules: { [k]: v } }, () => assert.equal(G.buildRules('zztest', {})[k], v, `${k} ${label(v)} is accepted`));
  }
  for (const k of Object.keys(bad)) {
    for (const v of bad[k]) {
      withRelic({ rules: { [k]: v } }, () => assert.deepEqual(G.buildRules('zztest', {}), { id: 'zztest', ...NEUTRAL }, `${k} ${label(v)} falls back to ${label(NEUTRAL[k])}`));
    }
  }
  // all at once, and a garbage key that is no rule at all
  const garbage = { maxHp: 0.05, damage: 5, cooldown: 0.2, weaponSlots: 9, weaponSteps: 1.5, creditFill: 'no', noAbilities: 1, stormZone: 'neon', portalLife: 5, bossAt: 250, miniFirstAt: 0, speed: 3 };
  withRelic({ rules: garbage }, () => assert.deepEqual(G.buildRules('zztest', {}), { id: 'zztest', ...NEUTRAL }));
  // a relic with an empty rule set plays as a normal run; one without a rules object is no relic
  withRelic({ rules: {} }, () => assert.deepEqual(G.buildRules('zztest', {}), { id: 'zztest', ...NEUTRAL }));
  for (const def of [{}, { rules: null }, { rules: [0.5] }, { rules: 'glass' }, { rules: 7 }, null, 'glass']) {
    withRelic(def, () => assert.equal(G.buildRules('zztest', {}), null, JSON.stringify(def)));
  }
});

test('2.2 relics: buildRules gives null in the daily, for a non-string and for an unknown id', () => {
  for (const id of RELICS) {
    assert.equal(G.buildRules(id, { daily: true }), null, `${id} in the daily`);
    assert.notEqual(G.buildRules(id, { daily: false }), null, `${id} in a normal run`);
    assert.notEqual(G.buildRules(id), null, `${id}: opts are optional`);
  }
  for (const id of [undefined, null, '', 'none', 'zz', 'GLASS', ' glass', 7, 0, true, {}, [], ['glass'], 'order', 'toString', 'constructor', '__proto__', 'hasOwnProperty', 'valueOf']) {
    assert.equal(G.buildRules(id, {}), null, `relic ${label(id)}`);
  }
});

test('2.2 relics: zoneBossAt and rulesEqual', async () => {
  const { rulesEqual } = await import('../src/game/rules.js');
  assert.equal(G.zoneBossAt(G.createWorld({ seed: 'zb' })), CONFIG.bosses.zoneAt);
  assert.equal(G.zoneBossAt(G.createWorld({ seed: 'zb', relic: 'rush' })), 240);
  assert.equal(G.zoneBossAt(G.createWorld({ seed: 'zb', relic: 'glass' })), CONFIG.bosses.zoneAt);
  assert.equal(G.zoneBossAt(G.createWorld({ seed: 'zb', relic: 'rush', daily: true })), CONFIG.bosses.zoneAt);
  for (const w of [null, undefined, {}, { rules: null }, { rules: { bossAt: 0 } }]) assert.equal(G.zoneBossAt(w), CONFIG.bosses.zoneAt);
  const a = G.buildRules('rush', {});
  assert.ok(rulesEqual(a, G.buildRules('rush', {})));
  for (const k of ['id', ...Object.keys(NEUTRAL)]) {
    const b = G.buildRules('rush', {});
    b[k] = typeof b[k] === 'number' ? b[k] + 1 : typeof b[k] === 'boolean' ? !b[k] : 'other';
    assert.equal(rulesEqual(a, b), false, `${k} differs`);
    const c = G.buildRules('rush', {});
    delete c[k];
    assert.equal(rulesEqual(a, c), false, `${k} missing`);
  }
  for (const x of [null, undefined, 7, 'rush', [], {}]) {
    assert.equal(rulesEqual(a, x), false, label(x));
    assert.equal(rulesEqual(x, a), false, label(x));
  }
  assert.equal(rulesEqual(a, G.buildRules('glass', {})), false);
});

// --- the world ---------------------------------------------------------------------------------

test('2.2 relics: createWorld – world.rules is the relic\'s rules in a normal run; null without one, in the daily, for garbage', () => {
  const w0 = G.createWorld({ seed: 'rules-w' });
  assert.ok('rules' in w0);
  assert.equal(w0.rules, null);
  for (const relic of [undefined, null, '', 'none', 'zz', 7, {}, ['glass']]) assert.equal(G.createWorld({ seed: 'rules-w', relic }).rules, null, `relic ${label(relic)}`);
  for (const id of RELICS) {
    // the sim checks no unlock (meta/relics.js runRelic does)
    const w = G.createWorld({ seed: 'rules-w', relic: id, zoneIndex: 1, heat: 2, meta: META });
    assert.deepEqual(w.rules, G.buildRules(id, {}));
    assert.equal(G.createWorld({ seed: 'rules-w', relic: id, daily: true }).rules, null, `${id}: never in the daily`);
    assert.equal(G.createWorld({ seed: 'rules-w', relic: id, daily: true, meta: META, heat: 4 }).rules, null, `${id}: never in the daily`);
  }
});

test('2.2 relics: the run summary names the relic – and has no such key without one', () => {
  for (const id of RELICS) {
    const s = G.getRunSummary(G.createWorld({ seed: 'sum', relic: id }));
    assert.equal(s.relic, id);
    assert.equal(typeof s.relic, 'string');
  }
  assert.equal('relic' in G.getRunSummary(G.createWorld({ seed: 'sum' })), false);
  assert.equal('relic' in G.getRunSummary(G.createWorld({ seed: 'sum', relic: 'zz' })), false);
  assert.equal('relic' in G.getRunSummary(G.createWorld({ seed: 'sum', relic: 'glass', daily: true })), false);
  // a relic run that ended keeps it (death and extraction)
  const dead = G.createWorld({ seed: 'sum', relic: 'solo' });
  G.abandonRun(dead);
  assert.equal(G.getRunSummary(dead).relic, 'solo');
});

test('2.2 relics: the daily never plays a relic – the same summary after 240 s of bot play for every relic and for garbage', () => {
  const opts = { seed: 'daily-2026-12-08', characterId: 'vex', daily: true, view: { w: 400, h: 866 } };
  const want = botRun(opts, 240).summary;
  assert.equal('relic' in want, false);
  assert.ok(want.time >= 60, `the daily run lasts (${want.time} s)`);
  for (const relic of [...RELICS, undefined, null, 'none', 'zz', 7]) {
    const r = botRun({ ...opts, relic }, 240);
    assert.equal(r.w.rules, null, `relic ${label(relic)}`);
    assert.deepEqual(r.summary, want, `relic ${label(relic)}: the daily differs`);
  }
});

test('2.2 relics: a garbage relic is no relic – a normal run plays exactly as without the option', () => {
  const opts = { seed: 'relic-none', characterId: 'nova', zoneIndex: 0, heat: 2, meta: MUL, view: { w: 400, h: 866 } };
  const want = botRun(opts, 240).summary;
  for (const relic of [undefined, null, 'none', 'zz', 7]) {
    const r = botRun({ ...opts, relic }, 240);
    assert.equal(r.w.rules, null, `relic ${label(relic)}`);
    assert.deepEqual(r.summary, want, `relic ${label(relic)}`);
  }
});

// --- Glasherz ----------------------------------------------------------------------------------

test('2.2 Glasherz: half max HP (never below the floor) and +30 % damage on the final stat – with and without meta', () => {
  const R = CONFIG.relics.glass.rules;
  const floor = CONFIG.stats.min.maxHp;
  let odd = 0;
  for (const characterId of ['vex', 'nova', 'krait']) {
    for (const meta of [null, META, MUL, PLUS, { pct: { maxHp: -0.95 } }, { pct: { maxHp: -0.85 } }]) {
      const name = `${characterId}, meta ${JSON.stringify(meta && (meta.mul || meta.plus || meta.pct))}`;
      const n = G.createWorld({ seed: 'glass', characterId, meta });
      const r = G.createWorld({ seed: 'glass', characterId, meta, relic: 'glass' });
      // both are rounded once: the relic halves the unrounded value, so an odd normal value may round either way
      const half = n.stats.maxHp * R.maxHp;
      if (Number.isInteger(half)) assert.equal(r.stats.maxHp, Math.max(floor, half), `${name}: max HP`);
      else {
        odd++;
        assert.ok(r.stats.maxHp === Math.max(floor, Math.floor(half)) || r.stats.maxHp === Math.max(floor, Math.ceil(half)), `${name}: max HP ${r.stats.maxHp}, half of ${n.stats.maxHp}`);
      }
      assert.ok(r.stats.maxHp >= floor && Number.isInteger(r.stats.maxHp), `${name}: whole and at least the floor`);
      assert.equal(r.stats.damage, n.stats.damage * R.damage, `${name}: damage`);
      // the run starts at its (half) max HP; every other stat as in the normal run
      assert.equal(r.player.hp, r.stats.maxHp);
      assert.equal(r.player.maxHp, r.stats.maxHp);
      for (const k of Object.keys(n.stats)) if (k !== 'maxHp' && k !== 'damage') assert.equal(r.stats[k], n.stats[k], `${name}: ${k}`);
    }
  }
  assert.ok(odd > 0, 'an odd max HP is among the cases');
  // the floor: a build whose half would be below CONFIG.stats.min.maxHp keeps the floor
  const low = G.createWorld({ seed: 'glass', meta: { pct: { maxHp: -0.85 } }, relic: 'glass' });
  assert.equal(low.stats.maxHp, floor);
  // a build change (a passive with max HP and damage) recomputes with the relic
  const n = G.createWorld({ seed: 'glass', characterId: 'krait', meta: MUL });
  const r = G.createWorld({ seed: 'glass', characterId: 'krait', meta: MUL, relic: 'glass' });
  for (const w of [n, r]) {
    setPassiveLevel(w, 'plating', 3);
    setPassiveLevel(w, 'cell', 2);
  }
  assert.ok(Math.abs(r.stats.maxHp - n.stats.maxHp * R.maxHp) <= 0.5, `after passives: ${r.stats.maxHp} vs ${n.stats.maxHp}`);
  assert.equal(r.stats.damage, n.stats.damage * R.damage);
});

test('2.2 Glasherz: the special attacks hit 30 % harder too (they scale with stats.damage)', () => {
  const n = G.createWorld({ seed: 'glass-ab', meta: META, zoneIndex: 2, heat: 3 });
  const r = G.createWorld({ seed: 'glass-ab', meta: META, zoneIndex: 2, heat: 3, relic: 'glass' });
  for (const key of CONFIG.abilities.order) {
    for (const level of [1, 3, CONFIG.abilities.maxLevel]) near(abilityDamage(r, key, level) / abilityDamage(n, key, level), CONFIG.relics.glass.rules.damage, `${key} level ${level}`, 1e-12);
  }
});

// --- Eine Waffe --------------------------------------------------------------------------------

// rarity of a weapon card by the level it reaches (game/upgrades.js RARITY_BY_LEVEL) and a chest's tier up
const RARITY_AT = ['common', 'common', 'common', 'common', 'rare', 'epic'];
const TIER_UP = { common: 'rare', rare: 'epic', epic: 'epic', legendary: 'legendary' };

test('2.2 Eine Waffe: 60 level-ups and the chests – only the start weapon, +2 levels per card, no credit filler', () => {
  const R = CONFIG.relics.solo.rules;
  for (const characterId of ['vex', 'nova', 'krait']) {
    // arsenal weapons bought: they would be offered in a normal run
    const w = G.createWorld({ seed: `solo-${characterId}`, characterId, relic: 'solo', meta: { ...META, weapons: ['railgun', 'mines'] } });
    w.debug.god = true;
    const start = w.character.startWeapon;
    const wp = w.weapons[0];
    const seen = { level: 0, chest: 0, jumps: 0, chestUps: 0, complete: 0, completeChest: 0, passives: 0 };
    for (let i = 0; i < 60; i++) {
      if (i % 5 === 4) w.pendingChests++; // a chest now and then (dealt right after the level-up offer)
      G.cheats.levelUp(w, 1);
      assert.equal(w.state, 'levelup');
      while (w.state === 'levelup') {
        const offer = w.levelChoices;
        const chest = w.choiceSource === 'chest';
        const name = `${characterId}, ${chest ? 'chest' : 'level-up'} at level ${w.level}`;
        seen[chest ? 'chest' : 'level']++;
        assert.ok(offer.length >= 1, `${name}: an offer`);
        assert.equal(offer.some((c) => c.kind === 'weapon'), false, `${name}: a new-weapon card`);
        assert.equal(offer.some((c) => c.kind === 'credits'), false, `${name}: a credit card`);
        for (const c of offer) {
          if (c.kind === 'passive' && !chest) {
            // 2.2 review B-QA-01: only weapon cards jump – a passive card on a level-up stays +1 (chests give passives
            // their +2 in every run, collectChestOptions)
            assert.equal(c.level, (w.passives[c.id] || 0) + 1, `${name}: passive card level`);
            assert.ok(!(c.steps > 1), `${name}: a passive card does not jump`);
            seen.passives++;
          }
          if (c.kind !== 'upgrade') continue;
          assert.equal(c.id, start, `${name}: an upgrade of another weapon`);
          const from = wp.level;
          if (chest) {
            // chests keep their +2 and their tier up
            const to = Math.min(c.maxLevel, from + CONFIG.chest.levels);
            assert.equal(c.level, to, `${name}: chest level`);
            assert.equal(c.rarity, TIER_UP[RARITY_AT[from + 1]], `${name}: chest rarity`);
            seen.chestUps++;
          } else {
            const to = Math.min(c.maxLevel, from + R.weaponSteps);
            assert.equal(c.level, to, `${name}: card level`);
            assert.equal(c.steps, to - from, `${name}: steps`);
            assert.equal(c.rarity, RARITY_AT[to], `${name}: the rarity of the level reached`);
            if (to - from > 1) seen.jumps++;
          }
        }
        if (offer.every((c) => c.kind === 'heal')) seen[chest ? 'completeChest' : 'complete']++;
        G.applyChoice(w, 0);
      }
    }
    assert.equal(w.weapons.length, 1, `${characterId}: one weapon`);
    assert.equal(w.weapons[0], wp);
    assert.equal(wp.level, CONFIG.weapons[start].maxLevel, `${characterId}: at its top level`);
    assert.ok(seen.jumps >= 1 || seen.chestUps >= 1, `${characterId}: the weapon went up by cards`);
    assert.ok(seen.chest >= 10, `${characterId}: chest offers (${seen.chest})`);
    assert.ok(seen.complete >= 5 && seen.completeChest >= 1, `${characterId}: a complete build is offered the heal card alone (${JSON.stringify(seen)})`);
    assert.ok(seen.passives >= 5, `${characterId}: passive cards on level-ups were checked (${seen.passives})`);
  }
});

test('2.2 Eine Waffe: a weapon card jumps 1 → 3 → 5 with the rarity of the level reached; rerolls follow the same pool', () => {
  const w = G.createWorld({ seed: 'solo-jump', relic: 'solo' });
  const wp = w.weapons[0];
  const cfg = CONFIG.weapons[wp.id];
  const dealt = (roll) => {
    for (let k = 0; k < 400; k++) {
      const c = roll(w).find((x) => x.kind === 'upgrade');
      if (c) return c;
    }
    return null;
  };
  for (const [from, to, rarity] of [[1, 3, 'common'], [3, 5, 'epic']]) {
    setWeaponLevel(w, wp, from);
    const card = dealt(rollChoices);
    assert.ok(card !== null, `level ${from}: the weapon is offered`);
    assert.equal(card.level, to);
    assert.equal(card.steps, to - from);
    assert.equal(card.rarity, rarity);
    // the text of the jump is the chest's for the same jump (CONFIG.chest.levels is 2 as well): the level texts summed
    assert.equal(CONFIG.chest.levels, 2);
    const chest = dealt(rollChestChoices);
    assert.ok(chest !== null && chest.level === to, `level ${from}: the chest jumps to ${to} as well`);
    assert.equal(card.desc, chest.desc, `level ${from}: card text`);
    assert.notEqual(card.desc, cfg.levels[from].desc, `level ${from}: not the text of one level`);
    G.cheats.levelUp(w, 1);
    const offered = w.levelChoices.find((c) => c.kind === 'upgrade');
    if (offered) {
      G.applyChoice(w, w.levelChoices.indexOf(offered));
      assert.equal(wp.level, to, `level ${from}: the card raises the weapon to ${to}`);
    } else G.applyChoice(w, 0);
  }
  // no reroll for nothing: the pool has no weapon card to deal
  setWeaponLevel(w, wp, cfg.maxLevel);
  w.rerolls = 5;
  G.cheats.levelUp(w, 1);
  for (let i = 0; i < 5 && G.canReroll(w); i++) {
    assert.ok(G.rerollChoices(w));
    assert.equal(w.levelChoices.some((c) => c.kind === 'weapon' || c.kind === 'upgrade'), false);
  }
});

test('2.2 Eine Waffe: a complete build gets the heal card alone – a normal run and every other relic add the credit filler', () => {
  const complete = (w) => {
    for (const wp of w.weapons) {
      setWeaponLevel(w, wp, CONFIG.weapons[wp.id].maxLevel);
      evolveWeapon(w, wp);
    }
    const ids = Object.keys(CONFIG.passives).slice(0, CONFIG.run.passiveSlots);
    for (const id of ids) setPassiveLevel(w, id, CONFIG.passives[id].maxLevel);
  };
  const solo = G.createWorld({ seed: 'solo-full', relic: 'solo' });
  complete(solo);
  assert.deepEqual(rollChoices(solo).map((c) => c.kind), ['heal']);
  assert.deepEqual(rollChestChoices(solo).map((c) => c.kind), ['heal']);
  // the same build in a normal run (it may still be offered new weapons: take them away from the pool first)
  const normal = G.createWorld({ seed: 'solo-full' });
  G.cheats.maxWeapons(normal, true);
  complete(normal);
  assert.deepEqual(rollChoices(normal).map((c) => c.kind), ['heal', 'credits']);
  assert.deepEqual(rollChestChoices(normal).map((c) => c.kind), ['heal', 'credits']);
  // 2.2 review B-QA-02: only Eine Waffe drops the filler – the other relics keep it, on level-ups and in chests (the
  // bot never takes it, so the credit comparison further down cannot see it either way)
  for (const id of CONFIG.relics.order.filter((r) => r !== 'solo')) {
    const w = G.createWorld({ seed: 'solo-full', relic: id });
    assert.equal(w.rules.creditFill, true, `${id}: creditFill`);
    G.cheats.maxWeapons(w, true);
    complete(w);
    assert.deepEqual(rollChoices(w).map((c) => c.kind), ['heal', 'credits'], `${id}: level-up`);
    assert.deepEqual(rollChestChoices(w).map((c) => c.kind), ['heal', 'credits'], `${id}: chest`);
  }
});

// --- Stille ------------------------------------------------------------------------------------

test('2.2 Stille: no special attack – every ability locked, never ready, presses refused', () => {
  const meta = { ...META, abilities: { nova: 5, dash: 5, storm: 5 } };
  const w = G.createWorld({ seed: 'silence', relic: 'silence', meta, lockedAbilities: [] });
  const n = G.createWorld({ seed: 'silence', meta, lockedAbilities: [] });
  for (const key of CONFIG.abilities.order) {
    assert.equal(w.abilities[key].level, 0, key);
    assert.equal(G.abilityReady(w, key), false, key);
    assert.equal(G.useAbility(w, key), false, key);
    assert.equal(G.abilityReady(n, key), true, `${key}: ready without the relic`);
  }
  w.debug.god = true;
  for (let i = 0; i < 600; i++) {
    if (w.state === 'levelup') G.applyChoice(w, 0);
    G.stepWorld(w, DT, { mx: 0, my: 0, ab: (i % 3) + 1 });
  }
  assert.deepEqual(w.abilities.used, { nova: 0, dash: 0, storm: 0 });
  assert.deepEqual(G.getRunSummary(w).abilitiesUsed, { nova: 0, dash: 0, storm: 0 });
  // the bot asks for them all the time: refused as well
  const b = botRun({ seed: 'silence-bot', relic: 'silence', meta, zoneIndex: 1, heat: 2 }, 120);
  assert.deepEqual(b.summary.abilitiesUsed, { nova: 0, dash: 0, storm: 0 });
});

test('2.2 Stille: -20 % weapon cooldown after the clamp – also at the floor', () => {
  const f = CONFIG.relics.silence.rules.cooldown;
  for (const meta of [null, META, MUL_CD, { pct: { cooldown: -0.95 } }, { pct: { cooldown: -0.95 }, mul: { cooldown: 0.9 } }]) {
    for (const characterId of ['vex', 'krait']) {
      const name = `${characterId}, meta ${JSON.stringify(meta && (meta.mul || meta.pct))}`;
      const n = G.createWorld({ seed: 'cd', characterId, meta });
      const r = G.createWorld({ seed: 'cd', characterId, meta, relic: 'silence' });
      assert.equal(r.stats.cooldown, n.stats.cooldown * f, `${name}: cooldown`);
      for (const k of Object.keys(n.stats)) if (k !== 'cooldown') assert.equal(r.stats[k], n.stats[k], `${name}: ${k}`);
    }
  }
  // at the floor (CONFIG.stats.min.cooldown 0.3): 0.3 × 0.8 = 0.24, with a skin's −10 % 0.216
  near(G.createWorld({ seed: 'cd', meta: { pct: { cooldown: -0.95 } }, relic: 'silence' }).stats.cooldown, 0.24, 'at the floor');
  near(G.createWorld({ seed: 'cd', meta: { pct: { cooldown: -0.95 }, mul: { cooldown: 0.9 } }, relic: 'silence' }).stats.cooldown, 0.216, 'at the floor with a skin');
});

// --- Sturmfront --------------------------------------------------------------------------------

test('2.2 Sturmfront: ION-STURM\'s lightning in NEON-DISTRIKT – volleys, and strikes that hurt the enemies too', () => {
  const storm = CONFIG.zones[3].storm;
  const w = G.createWorld({ seed: 'storm-0', relic: 'stormfront', zoneIndex: 0 });
  const n = G.createWorld({ seed: 'storm-0', zoneIndex: 0 });
  for (const x of [w, n]) x.debug.god = true;
  let strikes = 0;
  idle(w, 60, (x) => {
    for (let i = 0; i < x.events.count; i++) if (x.events.items[i].type === 'strike') strikes++;
  });
  idle(n, 60);
  assert.ok(w.storm.volleys >= 5, `volleys in NEON-DISTRIKT with the relic (${w.storm.volleys})`);
  assert.ok(strikes >= w.storm.volleys, `strikes (${strikes})`);
  assert.equal(n.storm.volleys, 0, 'NEON-DISTRIKT has no storm of its own');
  assert.equal(CONFIG.zones[0].storm, undefined);
  // a strike that is about to land: a dummy there takes its enemy damage (and only from it)
  let h = null;
  for (let k = 0; k < 6000 && h === null; k++) {
    G.stepWorld(w, DT, IDLE);
    if (w.state === 'levelup') G.applyChoice(w, 0);
    w.events.clear();
    for (let i = 0; i < w.hazards.count; i++) {
      const x = w.hazards.items[i];
      if (x.alive && x.kind === HZ_STRIKE && !x.hit && x.slot < 0 && !x.boss && x.t < x.warn * 0.5) h = x;
    }
  }
  assert.ok(h !== null, 'a storm strike with its warning still running');
  assert.ok(h.edmg > 0, 'strikes hurt enemies');
  near(h.edmg / (storm.enemyDmg * w.director.hpMul * w.mods.hp), 1, 'enemy damage scaled by the zone played', 1e-9);
  // only the strike may hurt the dummy: no weapons, no bullets in flight, no level-ups, no new horde
  w.weapons.length = 0;
  for (let i = 0; i < w.bullets.count; i++) w.bullets.items[i].alive = false;
  w.bullets.sweep();
  w.xpToNext = 1e12;
  w.director.acc = -1e9;
  const e = spawnEnemy(w, 'brute', h.x, h.y, false, false, null);
  e.hp = e.maxHp = 1e7;
  e.speed = 0;
  let before = -1;
  for (let k = 0; k < 240 && !h.hit; k++) {
    before = e.hp;
    if (w.state === 'levelup') G.applyChoice(w, 0);
    G.stepWorld(w, DT, IDLE);
    w.events.clear();
  }
  assert.ok(h.hit, 'the strike landed');
  assert.equal(before, 1e7, 'untouched until the strike landed');
  // a hit may crit (damageEnemy rolls stats.crit), never less than the strike's damage
  assert.ok(1e7 - e.hp >= h.edmg * (1 - 1e-9), `the dummy took the strike: ${1e7 - e.hp} of ${h.edmg}`);
});

test('2.2 Sturmfront in ION-STURM changes nothing – the same run as without it', () => {
  const opts = { seed: 'storm-3', characterId: 'krait', zoneIndex: 3, heat: 4, meta: META, view: { w: 400, h: 866 } };
  const a = botRun({ ...opts, relic: 'stormfront' }, 150);
  const b = botRun(opts, 150);
  assert.equal(a.w.rules.stormZone, 3);
  assert.equal(a.summary.relic, 'stormfront');
  const s = { ...a.summary };
  delete s.relic;
  assert.deepEqual(s, b.summary);
  assert.equal(a.w.storm.volleys, b.w.storm.volleys);
  assert.ok(b.w.storm.volleys > 0, 'ION-STURM has its storm');
});

// --- Zeitdruck ---------------------------------------------------------------------------------

/** Plays a god-mode world standing still to `until` s and lists portal openings and boss spawns. */
function schedule(opts, until) {
  const w = G.createWorld(opts);
  w.debug.god = true;
  w.xpToNext = 1e12; // no level-ups: nothing but the clock moves the run
  const portals = [];
  const bosses = [];
  idle(w, until, (x) => {
    for (let i = 0; i < x.events.count; i++) {
      const e = x.events.items[i];
      if (e.type === 'portalOpen') portals.push({ t: x.time, life: e.v, final: e.a === 1 });
      else if (e.type === 'spawnBoss') bosses.push({ t: x.time, kind: e.a });
    }
  });
  return { w, portals, bosses };
}

const slot = (t) => Math.floor(t + 1e-6); // the whole second a scheduled event landed in

test('2.2 Zeitdruck: the zone boss at 4:00 on the portal grid, mini-bosses from 1:00 – and normal portals close after 10 s', () => {
  const R = CONFIG.relics.rush.rules;
  const r = schedule({ seed: 'rush', relic: 'rush', zoneIndex: 1 }, 310);
  assert.equal(r.w.rules.bossAt, R.bossAt);
  // portals: 1:00, 2:00, 3:00 – the 4:00 slot is the boss's – 5:00; each a normal one of 10 s
  assert.deepEqual(r.portals.map((p) => slot(p.t)), [60, 120, 180, 300]);
  assert.ok(r.portals.every((p) => p.life === R.portalLife && !p.final));
  // the zone boss at 4:00 (not before), the mini-bosses at 1:00, 3:00, 5:00
  assert.deepEqual(r.bosses.filter((b) => b.kind === 2).map((b) => slot(b.t)), [R.bossAt]);
  assert.deepEqual(r.bosses.filter((b) => b.kind === 1).map((b) => slot(b.t)), [60, 180, 300]);
  // the same seed without the relic: as in every run (portals 1:00 – 4:00 of 20 s, the boss at 5:00, minis at 2:00 / 4:00)
  const n = schedule({ seed: 'rush', zoneIndex: 1 }, 310);
  assert.deepEqual(n.portals.map((p) => slot(p.t)), [60, 120, 180, 240]);
  assert.ok(n.portals.every((p) => p.life === CONFIG.portal.life));
  assert.deepEqual(n.bosses.filter((b) => b.kind === 2).map((b) => slot(b.t)), [CONFIG.bosses.zoneAt]);
  assert.deepEqual(n.bosses.filter((b) => b.kind === 1).map((b) => slot(b.t)), [120, 240]);
});

test('2.2 Zeitdruck: the open portal really closes after 10 s; the golden portal after the boss keeps its 30 s', () => {
  const r = schedule({ seed: 'rush-life', relic: 'rush' }, 61);
  assert.ok(r.w.portal !== null && !r.w.portal.final);
  assert.equal(r.w.portal.maxLife, CONFIG.relics.rush.rules.portalLife);
  idle(r.w, 70.5);
  assert.equal(r.w.portal, null, 'closed after 10 s');
  // the zone boss at 4:00, beaten: the golden portal
  idle(r.w, 241);
  assert.ok(r.w.boss !== null && r.w.boss.boss === 2, 'the zone boss is there');
  G.cheats.killAll(r.w);
  assert.ok(r.w.portal !== null && r.w.portal.final, 'the golden portal');
  assert.equal(r.w.portal.maxLife, CONFIG.portal.finalLife);
  assert.equal(r.w.bossKilled, true);
});

test('2.2 Zeitdruck: cheats.skipTime keeps the moved schedule consistent', () => {
  const a = G.createWorld({ seed: 'rush-skip', relic: 'rush' });
  G.cheats.skipTime(a, 250);
  assert.equal(a.nextPortalAt, 300, 'the 4:00 slot is the boss\'s');
  assert.equal(a.nextMiniBossAt, 300);
  assert.equal(a.bossState.zoneSpawned, true, 'a skipped zone boss never comes');
  const b = G.createWorld({ seed: 'rush-skip', relic: 'rush' });
  G.cheats.skipTime(b, 230);
  assert.equal(b.nextPortalAt, 300);
  assert.equal(b.nextMiniBossAt, 300);
  assert.equal(b.bossState.zoneSpawned, false);
  b.debug.god = true;
  idle(b, 241);
  assert.ok(b.boss !== null && b.boss.boss === 2, 'the zone boss comes at 4:00');
  // without the relic: the 5:00 slot is the boss's
  const n = G.createWorld({ seed: 'rush-skip' });
  G.cheats.skipTime(n, 250);
  assert.equal(n.nextPortalAt, 360);
  assert.equal(n.nextMiniBossAt, 360);
  assert.equal(n.bossState.zoneSpawned, false);
});

// --- no credit bonus ---------------------------------------------------------------------------

// a mid-level shop that also raises the credits (creditGain) and the elite loot (luck), as the golden's runs have it
const META_PAY = { ...META, pct: { ...META.pct, creditGain: 0.16, luck: 0.16 } };

/** Credit coins (tier 0) and boss loot (caches of tier 1 and chests) on the field: their worth and their number. */
function fieldPay(w) {
  const out = { coins: 0, nCoins: 0, loot: 0, nLoot: 0 };
  for (let i = 0; i < w.pickups.count; i++) {
    const p = w.pickups.items[i];
    if (!p.alive) continue;
    if (p.kind === 'credit' && p.tier !== 1) {
      out.coins += p.value;
      out.nCoins++;
    } else if (p.kind === 'chest' || (p.kind === 'credit' && p.tier === 1)) {
      out.loot += p.value;
      out.nLoot++;
    }
  }
  return out;
}

// Lead, 08.12.2026: the rule itself, without a bot. Every credit of a run is worth stats.creditGain × world.mods
// (credits, cache, bossPay, pay) × CONFIG (game/pickups.js creditValue / creditFlow, bosses.js bossKilled,
// upgrades.js creditsCard). A relic touches neither, so the same kills and boss kills pay the same in every zone.
test('2.2 relics: no relic touches a credit value – the same mods, creditGain, kill drops, boss caches and chests', () => {
  for (let z = 0; z < CONFIG.zones.length; z++) {
    const zone = CONFIG.zones[z];
    const opts = { seed: `relic-pay-${z}`, runId: `relic-pay-${z}`, characterId: 'vex', zoneIndex: z, heat: zone.heatMax ?? 0, meta: META_PAY };
    const pay = (relic) => {
      const w = G.createWorld(relic ? { ...plain(opts), relic } : plain(opts));
      assert.equal(w.rules === null ? null : w.rules.id, relic, `${zone.name}: the relic is worn`);
      w.time = 200;
      w.pickups.clear();
      for (let i = 0; i < 400; i++) killEnemy(w, spawnEnemy(w, 'brute', w.player.x + 300 + i, w.player.y, i % 9 === 0, false, null));
      const kills = fieldPay(w);
      w.pickups.clear();
      bossKilled(w, spawnBossAt(w, zone.boss, 1, w.player.x + 400, w.player.y));
      const mini = fieldPay(w);
      w.pickups.clear();
      bossKilled(w, spawnBossAt(w, zone.boss, 2, w.player.x + 400, w.player.y));
      const boss = fieldPay(w);
      return { mods: plain(w.mods), creditGain: w.stats.creditGain, kills, mini, boss };
    };
    const none = pay(null);
    assert.ok(none.kills.coins > 50 && none.mini.nLoot === 2 && none.boss.nLoot === 2 && none.boss.loot >= none.mini.loot, `${zone.name}: the kills pay, each boss leaves a cache and a chest (${JSON.stringify(none)})`);
    for (const id of RELICS) assert.deepEqual(pay(id), none, `${zone.name}: ${id} pays as a run without a relic`);
  }
});

// The relic runs against the very runs of the 2.1.4 golden (tests/run-golden.test.mjs: zone 1 and zone 3, at their
// heat caps, a mid-level shop with a worn bonus skin; both extract through the golden portal), played live by the bot.
const GOLDEN = JSON.parse(readFileSync(new URL('./fixtures/run-golden-2.1.4.json', import.meta.url), 'utf8'));

// What a run banks, with one correction for the bot (lead, 08.12.2026): it steps through the golden portal at once,
// and the boss loot may still lie on the field then – in the golden's VOID-KERN run the zone boss's cache and a
// mini-boss's, 207 credits, which made every relic run that picked its loot up look like 1.6–1.7 ×. Boss loot pays
// the same with and without a relic (the test above), so a run that extracts counts the boss loot it left behind as
// banked – on both sides; a run that died keeps what it kept. The bound stays 1.15 ×.
const bankedWithLoot = (r) => r.summary.creditsKept + (r.summary.outcome === 'extracted' ? fieldPay(r.w).loot : 0);

test('2.2 relics: no credit bonus – with a fixed seed and the bot no relic run banks more than 1.15 × the same run without one', (t) => {
  const rows = [];
  const over = [];
  for (const z of [0, 2]) {
    const golden = GOLDEN.runs.find((r) => r.opts.zoneIndex === z);
    const opts = golden.opts;
    const baseRun = botRun(JSON.parse(JSON.stringify(opts)), golden.cap);
    const base = baseRun.summary;
    // the bot of today plays the recorded 2.1.4 run (if bot.js changes, this pins it before the bound is read)
    assert.deepEqual(base, golden.summary, `zone ${z + 1}: the run without a relic is the golden run`);
    assert.equal(base.outcome, 'extracted', `zone ${z + 1}: the run without a relic extracts`);
    const baseBank = bankedWithLoot(baseRun);
    rows.push(`zone ${z + 1} none: ${base.outcome} at ${Math.round(base.time)} s, banks ${base.creditsKept} + boss loot left ${baseBank - base.creditsKept}`);
    for (const id of RELICS) {
      const r = botRun({ ...JSON.parse(JSON.stringify(opts)), relic: id }, golden.cap);
      const s = r.summary;
      assert.equal(s.relic, id);
      const bank = bankedWithLoot(r);
      const ratio = (bank / baseBank).toFixed(3);
      rows.push(`zone ${z + 1} ${id}: ${s.outcome} at ${Math.round(s.time)} s, banks ${s.creditsKept} + boss loot left ${bank - s.creditsKept} (${ratio} ×)`);
      if (!(bank <= 1.15 * baseBank)) over.push(`zone ${z + 1}, ${id}: ${bank}, the same run without a relic ${baseBank} (${ratio} ×)`);
    }
  }
  t.diagnostic(rows.join(' | '));
  // every row first, then the bound (1.15 × – the lead's; never loosened)
  assert.deepEqual(over, [], `relic runs that bank more than 1.15 × the same run without one: ${over.join('; ')}`);
});
