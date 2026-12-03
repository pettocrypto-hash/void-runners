// 2.0 QA (audit meta-economy #5, player report on Kernboost): the level-up and chest card chips show a
// weapon's numbers as the running world fires them – × the player's stats (runner, shop upgrades,
// Kernboost, passives) – checked here against what game/weapons.js really fires; and the card text
// never contradicts the chips (no bare level text like "Schaden +5." next to scaled numbers).
// 2.0.1: so every change of a weapon pick has its chip (a chest jump up to four), and a short phone keeps
// an upgrade's chips (its text gives way) instead of hiding the third one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/config.js';
import * as G from '../src/game/index.js';
import { spawnEnemy } from '../src/game/enemies.js';
import { addWeapon, setWeaponLevel } from '../src/game/upgrades.js';
import { cardStats, setConfig, weaponDesc, weaponParams } from '../src/ui/data.js';
import { cardHtml } from '../src/ui/screens/levelup.js';
import { esc, nbsp } from '../src/ui/dom.js';
import { createDocument } from './fake-dom.mjs';
import { loadCss, valueOf } from './css-cascade.mjs';

setConfig(CONFIG);
const DT = 1 / 60;
// a late build: Kernboost and shop upgrades on damage, cooldown and area; + amount, which no shipped
// content gives yet, so the counts are covered as well
const META = { add: { amount: 1 }, pct: { damage: 1.3, cooldown: -0.2, area: 0.25, duration: 0.2 }, weapons: ['railgun', 'mines'] };

/** A chip value back as a number: "34,5" → 34.5, "0,48 s" → 0.48, "115" → 115. */
const val = (s) => Number(String(s).replace(/[^\d,-]/g, '').replace(',', '.'));

/** The chip `label` of a card ('to' value, as a number), or NaN. */
function chip(card, world, label) {
  const l = cardStats(card, world).find((x) => x.label === label);
  return l ? val(l.to) : NaN;
}

/**
 * A world with only weapon `id` at `level`, the META build, no crits, no horde, god mode, and tough
 * dummies in reach: four in a row to the right (chain jumps, beams) and – close – one inside the drone
 * ring (a bolt would hit that one in the step it is fired).
 */
function armed(id, level, close = true) {
  const w = G.createWorld({ seed: `cards-${id}`, meta: META, view: { w: 400, h: 760 } });
  w.weapons.length = 0;
  const wp = addWeapon(w, id);
  setWeaponLevel(w, wp, level);
  w.stats.crit = 0;
  w.debug.god = true;
  w.xpToNext = 1e12;
  w.director.acc = -1e9;
  w.nextPortalAt = 1e9;
  w.nextMiniBossAt = 1e9;
  w.bossState.zoneSpawned = true;
  const p = w.player;
  for (const [dx, dy] of close ? [[60, 0], [120, 0], [180, 0], [240, 0], [0, 40]] : [[90, 0], [150, 0], [210, 0], [270, 0]]) {
    const e = spawnEnemy(w, 'brute', p.x + dx, p.y + dy, false, false, null);
    e.hp = e.maxHp = 1e7;
    e.speed = 0;
  }
  return { w, wp };
}

/** Steps until the weapon fires (its cooldown restarts) → the events of that step. */
// 2.0.1 (Befund A): a shot carries the rest of its 60-Hz step into the next wait (weapons.js nextWait) –
// the wait after one shot is the card’s interval less at most one step; the mean is the interval
const CARRY = 1 / 60 + 0.005;

function fireOnce(w, wp) {
  const input = { mx: 0, my: 0 };
  for (let i = 0; i < 300; i++) {
    const before = wp.cd;
    G.stepWorld(w, DT, input);
    const ev = w.events.items.slice(0, w.events.count).map((e) => ({ type: e.type, v: e.v, ref: e.ref }));
    w.events.clear();
    if (wp.cd > before + 1e-9) return ev;
  }
  throw new Error(`${wp.id} never fired`);
}

const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol + 1e-9, `${what}: card ${a}, fired ${b}`);

test('cards: weapon chips × the player stats, as weapons.js fires them (every kind)', () => {
  const s = armed('plasma', 1).w.stats;
  assert.ok(s.damage > 2.2 && s.cooldown < 0.85 && s.area > 1.2 && s.amount === 1, 'the META build is in the stats');

  // Plasma-Bolzen (bolt): damage per bolt, cooldown, bolts per salvo
  {
    const { w, wp } = armed('plasma', 1, false);
    const card = { kind: 'weapon', id: 'plasma', level: 1 };
    fireOnce(w, wp);
    const bolts = w.bullets.items.filter((b, i) => i < w.bullets.count && b.alive && b.src === wp);
    near(chip(card, w, 'Schaden'), bolts[0].dmg, 0.05, 'plasma damage');
    near(chip(card, w, 'Abklingzeit'), wp.cd, CARRY, 'plasma cooldown');
    assert.equal(chip(card, w, 'Bolzen'), bolts.length, 'plasma bolts');
  }
  // Drohnen-Orbit (orbit): drones, damage per touch; level 5: orbit radius and drone size
  {
    const { w, wp } = armed('drones', 1);
    const card = { kind: 'weapon', id: 'drones', level: 1 };
    let hit = null;
    for (let i = 0; i < 240 && hit === null; i++) {
      G.stepWorld(w, DT, { mx: 0, my: 0 });
      hit = w.events.items.slice(0, w.events.count).find((e) => e.type === 'hit') || null;
      if (hit) hit = { v: hit.v };
      w.events.clear();
    }
    assert.ok(hit, 'a drone hit the dummy');
    assert.equal(chip(card, w, 'Drohnen'), wp.orbs.length, 'drones');
    near(chip(card, w, 'Schaden'), hit.v, 0.05, 'drone damage');
    const five = armed('drones', 5);
    five.w.enemies.items.forEach((e) => (e.alive = false)); // nothing inside the ring: the drones fly at R
    five.w.enemies.sweep();
    G.stepWorld(five.w, DT, { mx: 0, my: 0 });
    const up = { kind: 'upgrade', id: 'drones', level: 5 };
    near(chip(up, five.w, 'Orbit-Radius'), five.wp.orbs[0].rad, 0.5, 'orbit radius');
    near(chip(up, five.w, 'Größe'), five.wp.orbs[0].r, 0.5, 'drone size');
  }
  // Blitzkette (chain): damage of the first strike, cooldown, jumps (hits after the first)
  {
    const { w, wp } = armed('chain', 1);
    const card = { kind: 'weapon', id: 'chain', level: 1 };
    const hits = fireOnce(w, wp).filter((e) => e.type === 'hit');
    near(chip(card, w, 'Schaden'), hits[0].v, 0.05, 'chain damage');
    near(chip(card, w, 'Abklingzeit'), wp.cd, CARRY, 'chain cooldown');
    assert.equal(chip(card, w, 'Sprünge'), hits.length - 1, 'chain jumps');
  }
  // Schockwelle (pulse): damage, cooldown, radius of the wave
  {
    const { w, wp } = armed('wave', 1);
    const card = { kind: 'weapon', id: 'wave', level: 1 };
    const ev = fireOnce(w, wp);
    near(chip(card, w, 'Schaden'), ev.find((e) => e.type === 'hit').v, 0.05, 'wave damage');
    near(chip(card, w, 'Abklingzeit'), wp.cd, CARRY, 'wave cooldown');
    near(chip(card, w, 'Radius'), ev.find((e) => e.type === 'wave').v, 0.5, 'wave radius');
  }
  // Railgun (beam): damage of the first enemy on the beam, cooldown; level 3 beam width, level 4 beams
  {
    const { w, wp } = armed('railgun', 1);
    const card = { kind: 'weapon', id: 'railgun', level: 1 };
    const ev = fireOnce(w, wp);
    near(chip(card, w, 'Schaden'), ev.find((e) => e.type === 'hit').v, 0.05, 'railgun damage');
    near(chip(card, w, 'Abklingzeit'), wp.cd, CARRY, 'railgun cooldown');
    const l3 = armed('railgun', 3);
    near(chip({ kind: 'upgrade', id: 'railgun', level: 3 }, l3.w, 'Strahlbreite'), fireOnce(l3.w, l3.wp).find((e) => e.type === 'beam').ref, 0.5, 'beam width');
    const l4 = armed('railgun', 4);
    assert.equal(chip({ kind: 'upgrade', id: 'railgun', level: 4 }, l4.w, 'Strahlen'), fireOnce(l4.w, l4.wp).filter((e) => e.type === 'beam').length, 'beams');
  }
  // Minenleger (mine): damage and blast radius of a mine, cooldown; level 4 mines per drop
  {
    const { w, wp } = armed('mines', 1);
    const card = { kind: 'weapon', id: 'mines', level: 1 };
    fireOnce(w, wp);
    const mine = w.bullets.items.find((b, i) => i < w.bullets.count && b.alive && b.src === wp && b.shape === 'mine');
    near(chip(card, w, 'Schaden'), mine.dmg, 0.05, 'mine damage');
    near(chip(card, w, 'Abklingzeit'), wp.cd, CARRY, 'mine cooldown');
    near(chip(card, w, 'Radius'), mine.radius, 0.5, 'blast radius');
    const l4 = armed('mines', 4);
    assert.equal(chip({ kind: 'upgrade', id: 'mines', level: 4 }, l4.w, 'Minen je Wurf'), fireOnce(l4.w, l4.wp).filter((e) => e.type === 'mine').length, 'mines per drop');
  }
});

test('cards: more Kernboost, higher numbers; no world or a fresh run shows the CONFIG values', () => {
  const card = { kind: 'upgrade', id: 'plasma', level: 2 };
  const at = (k) => G.createWorld({ seed: 'kb', meta: { pct: { damage: 0.3 + 0.02 * k } } });
  const lines = (w) => cardStats(card, w)[0];
  assert.deepEqual(lines(null), { label: 'Schaden', from: '10', to: '15' }, 'without a world: CONFIG');
  assert.deepEqual(lines(G.createWorld({ seed: 'fresh' })), { label: 'Schaden', from: '10', to: '15' }, 'a fresh run: ×1');
  assert.deepEqual(lines(at(0)), { label: 'Schaden', from: '13', to: '19,5' }, 'Waffenkalibrierung 5');
  assert.deepEqual(lines(at(25)), { label: 'Schaden', from: '18', to: '27' }, '+ Kernboost 25');
  // a single Kernboost level moves the numbers
  assert.notDeepEqual(lines(at(1)), lines(at(0)));
  // chest card: a new Railgun at level 2 (NEU → Stufe 2) with Kernboost 25 on Waffenkalibrierung 5
  const chest = cardStats({ kind: 'weapon', id: 'railgun', level: 2, steps: 2 }, at(25));
  assert.deepEqual(chest[0], { label: 'Schaden', from: null, to: '61,2' }, '(24 + 10) × 1.8');
  // the evolution adds on top of level 5, also × the stats
  const evo = cardStats({ kind: 'evolution', id: 'plasmaStorm', weaponId: 'plasma', level: 5 }, at(25));
  assert.deepEqual(evo[0], { label: 'Schaden', from: '32,4', to: '39,6' }, '(18 → 22) × 1.8');
  // a passive card still shows the passive's own bonus
  assert.deepEqual(cardStats({ kind: 'passive', id: 'cell', level: 2 }, at(25))[0], { label: 'Schaden', from: '+10 %', to: '+20 %' });
});

/** The text line of a rendered card. */
function cardText(card, world) {
  const m = /<span class="vr-card-desc">([^<]*)<\/span>/.exec(cardHtml(card, 0, world, 1));
  return m ? m[1] : '';
}

test('cards: with scaled chips the text says what the weapon does – never a bare level number', () => {
  const w = G.createWorld({ seed: 'txt', meta: { pct: { damage: 0.8 } } });
  let checked = 0;
  for (const id in CONFIG.weapons) {
    const def = CONFIG.weapons[id];
    for (let level = 1; level <= def.maxLevel; level++) {
      for (const steps of [1, 2]) {
        if (steps > level) continue;
        const card = { kind: level === steps ? 'weapon' : 'upgrade', id, level, steps, maxLevel: def.maxLevel, name: def.name, desc: def.levels[level - 1].desc };
        if (!cardStats(card, w).length) continue;
        const text = cardText(card, w);
        assert.equal(text, esc(nbsp(weaponDesc(id))), `${id} ${level} (${steps} step): ${text}`);
        assert.doesNotMatch(text, /Schaden \+\d/, `${id} ${level}`);
        checked++;
      }
    }
  }
  assert.ok(checked >= 40, `${checked} cards`);
  // an evolution keeps its own text (what it does, no damage numbers)
  const evo = CONFIG.weapons.plasma.evolution;
  assert.equal(cardText({ kind: 'evolution', id: evo.id, weaponId: 'plasma', level: 5, maxLevel: 5, name: evo.name, desc: evo.desc }, w), esc(nbsp(evo.desc)));
});

test('cards: every change of a weapon pick has its chip – level-ups and chest jumps (2.0.1: Drohnen-Orbit 3 → 5 lost "Größe")', () => {
  let checked = 0;
  for (const id in CONFIG.weapons) {
    const def = CONFIG.weapons[id];
    for (let level = 2; level <= def.maxLevel; level++) {
      for (const steps of [1, CONFIG.chest.levels]) {
        const from = level - steps;
        if (from < 1) continue;
        const a = weaponParams(id, from);
        const b = weaponParams(id, level);
        const changed = Object.keys(b).filter((k) => Math.abs(b[k] - a[k]) > 1e-9);
        const chips = cardStats({ kind: 'upgrade', id, level, steps }, null).map((l) => l.label);
        assert.equal(chips.length, changed.length, `${id} ${from} → ${level} changes ${changed.join(', ')}, chips: ${chips.join(', ')}`);
        checked++;
      }
    }
  }
  assert.ok(checked >= 40, `${checked} cards`);
  // the one jump over four values: the 3-chip cap dropped the drone size, and the text names no change
  assert.deepEqual(cardStats({ kind: 'upgrade', id: 'drones', level: 5, steps: 2 }, null).map((l) => l.label), ['Schaden', 'Orbit-Radius', 'Rotation', 'Größe']);
  assert.equal(cardStats({ kind: 'upgrade', id: 'drones', level: 5, steps: 1 }, null).length, 3, 'a level-up keeps its cap of three');
});

test('cards on a short phone (landscape too): an upgrade with three or more chips keeps them all and drops its text (2.0.1)', () => {
  // ui.css hides every chip after the second below 600 px of height – every landscape phone. Since 2.0 QA
  // a weapon card's text says what the weapon does, so "Größe 8 → 10" of Drohnen-Orbit 4 → 5 was shown nowhere.
  const CSS = loadCss();
  const render = (card, landscape) => {
    const doc = createDocument();
    if (landscape) doc.documentElement.className = 'vr-landscape';
    const box = doc.createElement('div');
    box.className = 'vr-cards';
    box.innerHTML = cardHtml(card, 0, null, 1);
    doc.body.appendChild(box);
    return { card: box.querySelector('.vr-card'), chips: box.querySelectorAll('.vr-st'), desc: box.querySelector('.vr-card-desc') };
  };
  const shown = (el, env) => valueOf(CSS, el, 'display', env) !== 'none';
  const drones = CONFIG.weapons.drones;
  const plasma = CONFIG.weapons.plasma;
  const up = { kind: 'upgrade', id: 'drones', level: 5, steps: 1, maxLevel: 5, name: drones.name, desc: drones.levels[4].desc };
  const chest = { ...up, steps: 2, desc: `${drones.levels[3].desc} ${drones.levels[4].desc}` };
  const fresh = { kind: 'weapon', id: 'plasma', level: 1, maxLevel: 5, name: plasma.name, desc: plasma.levels[0].desc };
  const small = { kind: 'upgrade', id: 'plasma', level: 4, steps: 1, maxLevel: 5, name: plasma.name, desc: plasma.levels[3].desc };
  for (const [env, landscape] of [
    [{ w: 640, h: 360 }, true],
    [{ w: 740, h: 360 }, true],
    [{ w: 844, h: 390 }, true],
    [{ w: 320, h: 568 }, false],
  ]) {
    const at = `${env.w} × ${env.h}`;
    for (const card of [up, chest]) {
      const r = render(card, landscape);
      assert.ok(r.card.classList.contains('keep-stats'), `${at}: ${card.steps} step(s)`);
      assert.equal(r.chips.length, card.steps > 1 ? 4 : 3);
      assert.deepEqual(r.chips.map((c) => shown(c, env)), r.chips.map(() => true), `${at}: every change of ${card.steps} step(s) shows`);
      assert.equal(shown(r.desc, env), false, `${at}: the general text gives way`);
    }
    // a new weapon: its two most important numbers, and its text says what it does
    const n = render(fresh, landscape);
    assert.ok(!n.card.classList.contains('keep-stats'));
    assert.deepEqual(n.chips.map((c) => shown(c, env)), [true, true, false], `${at}: a new weapon`);
    assert.equal(shown(n.desc, env), true);
    // an upgrade with two chips keeps its text
    const s = render(small, landscape);
    assert.ok(!s.card.classList.contains('keep-stats'));
    assert.equal(s.chips.length, 2);
    assert.equal(shown(s.desc, env), true);
  }
  // a tall phone shows every chip and the text
  const tall = render(chest, false);
  for (const env of [{ w: 360, h: 780 }, { w: 412, h: 915 }]) {
    assert.ok(tall.chips.every((c) => shown(c, env)), `${env.h} px: four chips`);
    assert.equal(shown(tall.desc, env), true);
  }
});
