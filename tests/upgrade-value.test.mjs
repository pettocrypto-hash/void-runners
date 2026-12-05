// 2.0.1 package „Wert-Beweis“ – the user's demand: every improvement bought for the upgrades in the menu must
// demonstrably bring added value at the next level, no logic error like the Kernboost's (real money is involved).
// The proof drives the merged game on its own paths – meta/shop buy* + computeMetaBonuses → game createWorld /
// stepWorld with fixed seeds, meta/views and the real shop screen for the texts, meta/rewards for purchases – and
// never re-implements a game formula: the expected numbers come from the shop's own texts or from the run.
//   1. every stat upgrade, every level L → L+1, every runner, alone and on a maxed build with every passive at
//      its max: the run's stat moves by what the text promises; no cap or floor (CONFIG.stats.min / max) eats it
//   2. effect upgrades: share kept on death, rerolls, revives and mining credits grow with every level
//   3. Kernboost 0 … 25: +0,02 on the damage multiplier and on every real hit (weak and strong weapon, no
//      rounding loss), MAX at 25, the shop row shows Stufe n/25 and the run's multiplier now → next
//   4. special abilities 1 … max: cooldown, damage and the master effect as the SPEZIAL row says
//   5. behaviour: per stat a short seeded run shows every level in play
//   6. money: the booster never sells days the cap would cut, packs credit their amount once per token, the
//      starter pack, the bundle and the skins are granted once
// Limits the proof found (reported as open decisions, documented where the test meets them): player damage is
// whole HP with at least 1 per hit (Titanhülle against weak hits, Blitzableiter against weak WEBER trails), and
// weapon intervals ran on the 60-Hz step and the drones' ramming ignored the cooldown stat – both fixed in 2.0.1
// (user decision 03.12.2026, weapons.js nextWait and the orbit speed): every Kühlsystem level gives its full cut.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/config.js';
import { RNG } from '../src/core/rng.js';
import * as G from '../src/game/index.js';
import { spawnBossAt } from '../src/game/bosses.js';
import { killEnemy } from '../src/game/combat.js';
import { spawnEnemy } from '../src/game/enemies.js';
import { HZ_STRIKE, HZ_TRAIL } from '../src/game/hazards.js';
import { dropXp } from '../src/game/pickups.js';
import { damagePlayer } from '../src/game/player.js';
import { addWeapon, evolveWeapon, rollChoices, setPassiveLevel, setWeaponLevel } from '../src/game/upgrades.js';
import { claimMining, miningStatus } from '../src/meta/mining.js';
import { defaultProfile } from '../src/meta/profile.js';
import { applyRunResult } from '../src/meta/progression.js';
import { applyPurchase } from '../src/meta/rewards.js';
import { arsenalWeaponIds, buyAbility, buyOverclock, buyUpgrade, buyWeapon, computeMetaBonuses, creditsOf, lockedAbilities, overclockCost } from '../src/meta/shop.js';
import { abilityEffects, portalModel, productBlock, shopModel } from '../src/meta/views.js';
import { productRow } from '../src/ui/screens/shop.js';
import { installDom } from './fake-dom.mjs';

const DT = 1 / 60;
const UP = CONFIG.shop.upgrades;
const OC = CONFIG.shop.overclock;
const AB = CONFIG.abilities;
const RUNNERS = Object.keys(CONFIG.characters);
const DAY = 86400000;
const HOUR = 3600000;
const NOW = Date.UTC(2026, 11, 3, 12);
const near = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps;
const PASSIVES_MAX = Object.fromEntries(Object.keys(CONFIG.passives).map((id) => [id, CONFIG.passives[id].maxLevel]));
const STILL = { mx: 0, my: 0 };

// --- helpers ---------------------------------------------------------------------------------------------

/** A profile that owns every runner, with `ups` bought level by level through the shop. */
function profile(ups = {}, runner = 'vex') {
  const p = defaultProfile(0);
  p.characters = RUNNERS.slice();
  p.selected.character = runner;
  for (const id in ups) while ((p.upgrades[id] || 0) < ups[id]) buyNext(p, id);
  return p;
}

/** Every shop upgrade at its max level (`except` stays where it is). */
function allMaxed(except = null) {
  const out = {};
  for (const id in UP) if (id !== except) out[id] = UP[id].maxLevel;
  return out;
}

/** Buys the next level of `id` exactly like the shop (enough credits): one level, its price, nothing else. */
function buyNext(p, id) {
  p.credits = 1e8;
  const before = p.upgrades[id] || 0;
  const r = buyUpgrade(p, id);
  assert.ok(r.ok, `${id}: level ${before + 1} can be bought (${r.reason})`);
  assert.equal(r.level, before + 1);
  assert.equal(p.credits, 1e8 - r.cost, `${id}: exactly its price`);
  return r.cost;
}

/** No horde, no scripted swarm, portal, boss or level-up screen: only what a test puts into the run. */
function calm(w) {
  w.director.acc = -1e9;
  w.director.eventIdx = CONFIG.spawner.events.length;
  w.nextPortalAt = 1e9;
  w.nextMiniBossAt = 1e9;
  w.bossState.zoneSpawned = true;
  w.xpToNext = 1e12;
  w.storm.next = 1e9; // ION-STURM: no lightning unless a test wants it
  return w;
}

/** A run of profile `p`: its MetaBonuses, its runner (or `ch`), passives picked in the run (setPassiveLevel). */
function run(p, { ch = null, zone = 0, heat = 0, passives = null, seed = 'wert', quiet = true, god = true, locked } = {}) {
  const w = G.createWorld({ seed, characterId: ch || p.selected.character, zoneIndex: zone, heat, meta: computeMetaBonuses(p), view: { w: 400, h: 866 }, lockedAbilities: locked });
  if (passives) for (const id in passives) setPassiveLevel(w, id, passives[id]);
  if (quiet) calm(w);
  w.debug.god = god;
  w.events.clear();
  return w;
}

/** Only weapon `id` at `level` (evolved), the start weapon dropped. */
function only(w, id, level = 1, evolved = false) {
  w.weapons.length = 0;
  const wp = addWeapon(w, id);
  setWeaponLevel(w, wp, level);
  if (evolved) evolveWeapon(w, wp);
  w.events.clear();
  return wp;
}

// HP no test runs out of – small enough that a fraction of a hit stays exact in e.hp (at 1e12 it would not)
const ENDLESS = 1e6;

/** A target that never dies and never walks, nailed to the spot (dx, dy) from where the player stands now. */
function dummy(w, dx, dy, type = 'brute') {
  const e = spawnEnemy(w, type, w.player.x + dx, w.player.y + dy, false, false, null);
  e.hp = e.maxHp = ENDLESS;
  e.speed = 0;
  return { e, x: e.x, y: e.y };
}

/**
 * A boss kept at (dx, dy) from the player wherever the player goes; below the player it may attack (the
 * attack frame reaches CONFIG.view.safeUp 180 above, safeDown 300 below).
 */
function follow(e, dx, dy) {
  e.hp = e.maxHp = ENDLESS;
  return { e, dx, dy, rel: true };
}

function nail(w, d) {
  d.e.x = d.rel ? w.player.x + d.dx : d.x;
  d.e.y = d.rel ? w.player.y + d.dy : d.y;
  d.e.kbx = 0;
  d.e.kby = 0;
  d.e.vx = 0;
  d.e.vy = 0;
}

/** Steps `seconds` (nailing `nailed` first each step); `on(ev, step)` sees every event; returns the step count. */
function play(w, seconds, { input = STILL, nailed = [], on = null, before = null } = {}) {
  const n = Math.round(seconds / DT);
  for (let i = 0; i < n; i++) {
    for (const d of nailed) nail(w, d);
    if (before) before(i);
    G.stepWorld(w, DT, input);
    if (on) for (let k = 0; k < w.events.count; k++) on(w.events.items[k], i);
    w.events.clear();
  }
  return n;
}

/** Hits on the nailed dummy `d` over `seconds`: [{ v, crit }] from the 'hit' events, and the HP it lost. */
function hitsOn(w, d, seconds) {
  const out = [];
  const hp0 = d.e.hp;
  play(w, seconds, { nailed: [d], on: (ev) => ev.type === 'hit' && out.push({ v: ev.v, crit: ev.a === 1 }) });
  return { hits: out, lost: hp0 - d.e.hp };
}

/** The signed per-level number at the start of a shop text: '+8 % max. HP' → 0.08, '-4 % …' → -0.04, '+0,2 HP/s' → 0.2, '+1 …' → 1. */
/** The multiplier in a row text: 'Schaden ×1,24' → 1.24. */
function mulNumber(text) {
  const m = /×(\d+),(\d{2})/.exec(String(text));
  assert.ok(m, `a multiplier in "${text}"`);
  return Number(m[1] + '.' + m[2]);
}

function textNumber(text) {
  const m = /^([+-])(\d+(?:,\d+)?)( ?%)?/.exec(String(text));
  assert.ok(m, `a signed number at the start of "${text}"`);
  const n = Number(m[2].replace(',', '.')) * (m[1] === '-' ? -1 : 1);
  return m[3] ? n / 100 : n;
}

/** Every number of a German text, in order: 'Abklingzeit 14 s → 12,9 s' → [14, 12.9]. */
function numbers(text) {
  return (String(text).match(/[+-]?\d+(?:\.\d{3})*(?:,\d+)?/g) || []).map((s) => Number(s.replace(/\./g, '').replace(',', '.')));
}

/** Which stats get a flat (add) and which a share (pct) from any source: runners, passives, upgrades, Kernboost. */
function statKinds() {
  const add = new Set();
  const pct = new Set();
  const take = (m) => {
    if (!m) return;
    for (const k in m.add || {}) add.add(k);
    for (const k in m.pct || {}) pct.add(k);
  };
  for (const c of Object.values(CONFIG.characters)) take(c.mods);
  for (const pa of Object.values(CONFIG.passives)) for (const lv of pa.levels) take(lv);
  for (const u of Object.values(UP)) take(u.mods);
  take(OC.mods);
  return { add, pct };
}

/** The one stat an upgrade moves: { kind: 'add' | 'pct', stat, per }. */
function statOf(id) {
  const m = UP[id].mods;
  const keys = [...Object.keys(m.add || {}).map((k) => ['add', k]), ...Object.keys(m.pct || {}).map((k) => ['pct', k])];
  assert.equal(keys.length, 1, `${id}: one stat per upgrade (the proof reads it so)`);
  const [kind, stat] = keys[0];
  return { kind, stat, per: m[kind][stat] };
}

const STAT_UPGRADES = Object.keys(UP).filter((id) => UP[id].mods);

// --- 1. stat upgrades --------------------------------------------------------------------------------------

test('1. stat upgrades: every bought level moves the run’s stat by what its text promises – every runner, alone and on a maxed build with every passive at max, never clamped', () => {
  const kinds = statKinds();
  assert.equal(STAT_UPGRADES.length, 15, 'every upgrade with stat mods is proven here');
  let steps = 0;
  for (const id of STAT_UPGRADES) {
    const def = UP[id];
    const { kind, stat, per } = statOf(id);
    // the description names the config's number per level …
    assert.ok(near(textNumber(def.desc), per), `${id}: "${def.desc}" says ${per}`);
    // … and a % is a share of the base value (stats.js: (base + add) × (1 + pct)) – nothing adds a flat part to
    // a % stat, nothing a share to a flat stat, so "+8 %" is 8 % of the base and "+1" is 1, on every build
    if (kind === 'pct') assert.ok(!kinds.add.has(stat), `${stat}: no flat part anywhere`);
    else assert.ok(!kinds.pct.has(stat), `${stat}: no share anywhere`);
    const promised = kind === 'pct' ? per * CONFIG.stats.base[stat] : per;
    // the shop row: the total now → after the next level, the promise per level apart
    const rowP = profile();
    // 2.0.1 (user decision 03.12.2026): the damage row shows the run's multiplier now → after the next level
    // ('Schaden ×1,24 → ×1,30', like the Kernboost), the others their total; both move by the promise
    const mul = id === 'damage';
    let mul0 = 0;
    for (let L = 0; L < def.maxLevel; L++) {
      const row = shopModel(rowP, null, 0).upgrades.find((u) => u.id === id);
      assert.equal(row.level, L);
      if (L === 0 && !mul) assert.equal(row.effectNow, '–');
      if (L === 0 && mul) mul0 = mulNumber(row.effectNow);
      const now = mul ? mulNumber(row.effectNow) - mul0 : L === 0 ? 0 : textNumber(row.effectNow);
      assert.ok(near(now, per * L, 1e-9), `${id} row at ${L}: ${row.effectNow}`);
      const next = mul ? mulNumber(row.effectNext) - mul0 : textNumber(row.effectNext);
      assert.ok(near(next - now, per, 1e-9), `${id} row ${L} → ${L + 1}: ${row.effectNow} → ${row.effectNext}`);
      buyNext(rowP, id);
    }
    assert.equal(shopModel(rowP, null, 0).upgrades.find((u) => u.id === id).effectNext, null, `${id}: MAX`);
    // the run: buy level by level and look at the stat the run plays with
    for (const ch of RUNNERS) {
      for (const ctx of ['alone', 'maxed']) {
        const p = profile(ctx === 'maxed' ? allMaxed(id) : {}, ch);
        if (ctx === 'maxed') p.overclock = OC.maxLevel; // + Kernboost 25 …
        const passives = ctx === 'maxed' ? PASSIVES_MAX : null; // … and every passive at max (more than 5 slots: the worst case for every cap)
        let before = run(p, { passives }).stats[stat];
        for (let L = 0; L < def.maxLevel; L++) {
          buyNext(p, id);
          const w = run(p, { passives });
          const after = w.stats[stat];
          assert.ok(near(after - before, promised, 1e-9), `${ch} ${ctx}: ${id} ${L} → ${L + 1} moves ${stat} ${before} → ${after}, promised ${promised}`);
          if (stat === 'maxHp') assert.equal(w.player.maxHp, after, 'the HP bar');
          before = after;
          steps++;
        }
      }
    }
  }
  assert.ok(steps >= 15 * 3 * 2 * 3, `${steps} bought levels checked`);
});

test('1. caps and floors: the strongest builds stay inside CONFIG.stats.min / max – the cooldown floor is reached exactly, never passed', () => {
  // KRAIT −15 %, Kühlsystem 5 × −4 %, Übertakter 5 × −7 % = −70 %: 0.30, the floor itself – so Kühlsystem 5 still counted above
  const p = profile(allMaxed(), 'krait');
  p.overclock = OC.maxLevel;
  const w = run(p, { passives: PASSIVES_MAX });
  assert.ok(near(w.stats.cooldown, CONFIG.stats.min.cooldown), `KRAIT maxed: cooldown ${w.stats.cooldown}`);
  for (const ch of RUNNERS) {
    const q = profile(allMaxed(), ch);
    q.overclock = OC.maxLevel;
    const s = run(q, { passives: PASSIVES_MAX }).stats;
    assert.ok(s.crit < CONFIG.stats.max.crit && s.moveSpeed < CONFIG.stats.max.moveSpeed && s.amount <= CONFIG.stats.max.amount, `${ch}: crit ${s.crit}, tempo ${s.moveSpeed}`);
    assert.ok(s.moveSpeed > CONFIG.stats.min.moveSpeed && s.maxHp > CONFIG.stats.min.maxHp && s.area > CONFIG.stats.min.area);
    // the three 2.0 multipliers have no cap or floor at all
    for (const k of ['abilityCooldown', 'hazardDamage', 'bossDamage']) assert.ok(!(k in CONFIG.stats.min) && !(k in CONFIG.stats.max), k);
  }
});

// --- 2. effect upgrades ------------------------------------------------------------------------------------

test('2. Notfall-Tresor: every level keeps 5 % more of a dying run’s credits – summary, booking and portal screen agree with the text', () => {
  // '+5 % Credits bei Tod (30 % → 50 %)': 5 points per level on top of the base, up to the cap
  const [per, from, to] = numbers(UP.retention.desc);
  assert.deepEqual([from, to], [Math.round(CONFIG.run.deathRetention * 100), Math.round(CONFIG.run.retentionMax * 100)]);
  assert.equal(from + per * UP.retention.maxLevel, to, 'the last level reaches the cap exactly');
  const p = profile();
  let prev = -1;
  for (let L = 0; L <= UP.retention.maxLevel; L++) {
    if (L > 0) buyNext(p, 'retention');
    const row = shopModel(p, null, 0).upgrades.find((u) => u.id === 'retention');
    const pct = L === 0 ? from : numbers(row.effectNow)[0]; // '35 % Credits bei Tod'
    assert.equal(pct, from + per * L, `level ${L}: ${row.effectNow}`);
    const w = run(p, { god: false });
    G.cheats.addCredits(w, 999);
    assert.equal(portalModel(w, p).keepDeath, Math.floor((999 * pct) / 100), 'the portal screen names what a death keeps');
    assert.ok(G.abandonRun(w), 'RUN AUFGEBEN counts as a death');
    const s = G.getRunSummary(w);
    assert.equal(s.creditsKept, Math.floor((999 * pct) / 100), `level ${L}: ${pct} % of 999`);
    assert.ok(s.creditsKept > prev, 'more than one level below');
    prev = s.creditsKept;
    const booked = applyRunResult(defaultProfile(0), { ...s, runId: 'vault-' + L }, { now: NOW });
    assert.equal(booked.credits, s.creditsKept, 'the profile gets exactly that');
  }
  assert.equal(prev, Math.floor(999 * CONFIG.run.retentionMax), 'the last level reaches the cap (50 %) – none above it is sold');
});

test('2. Neu mischen and Phönix-Protokoll: every level is one more reroll / one automatic revive in the run', () => {
  const p = profile();
  for (let L = 0; L <= UP.reroll.maxLevel; L++) {
    if (L > 0) buyNext(p, 'reroll');
    const w = run(p);
    G.cheats.levelUp(w, 1);
    assert.equal(w.state, 'levelup');
    let n = 0;
    while (G.rerollChoices(w)) n++;
    assert.equal(n, CONFIG.run.freeRerolls + L, `Neu mischen ${L}: ${n} rerolls in the run`);
    if (L > 0) assert.equal(textNumber(shopModel(p, null, 0).upgrades.find((u) => u.id === 'reroll').effectNow), L);
  }
  for (const L of [0, 1]) {
    const q = profile(L ? { revive: 1 } : {});
    const w = run(q, { god: false });
    damagePlayer(w, 1e6); // a lethal hit
    G.stepWorld(w, DT, STILL);
    if (L === 0) {
      assert.equal(w.state, 'dead', 'without Phönix the run ends');
      continue;
    }
    assert.equal(w.state, 'playing', 'Phönix-Protokoll: the run goes on');
    assert.ok(w.player.hp > 0 && w.revives === 1);
    w.player.iframes = 0;
    damagePlayer(w, 1e6);
    G.stepWorld(w, DT, STILL);
    assert.equal(w.state, 'dead', 'one revive per run, as the text says');
    assert.equal(G.getRunSummary(w).revivesUsed, 1);
  }
});

test('2. Mining-Rig: every level mines more credits an hour – claimed exactly as the row says', () => {
  const p = profile();
  let prev = 0;
  for (let L = 0; L <= UP.mining.maxLevel; L++) {
    if (L > 0) buyNext(p, 'mining');
    const row = shopModel(p, null, 0).upgrades.find((u) => u.id === 'mining');
    const rate = numbers(row.effectNow)[0]; // '50 Credits/h'
    assert.equal(miningStatus(p, NOW).rate, rate);
    if (L < UP.mining.maxLevel) assert.ok(numbers(row.effectNext)[0] > rate, `${row.effectNow} → ${row.effectNext}`);
    assert.ok(rate > prev, `level ${L}: ${rate} credits/h`);
    prev = rate;
    p.mining.lastAt = 0;
    claimMining(p, NOW); // starts the bot
    const before = creditsOf(p);
    assert.equal(claimMining(p, NOW + HOUR), rate, 'one hour pays the rate');
    assert.equal(creditsOf(p) - before, rate);
    assert.equal(miningStatus(p, NOW + HOUR + CONFIG.mining.capHours * HOUR).capacity, rate * CONFIG.mining.capHours, 'the storage holds 8 h of it');
  }
});

test('2. arsenal weapons: a bought weapon joins the run’s level-up offers – never before', () => {
  const ids = arsenalWeaponIds();
  assert.deepEqual(ids, ['railgun', 'mines']);
  for (const id of ids) {
    for (const owned of [false, true]) {
      const p = profile();
      if (owned) {
        p.credits = 1e8;
        const r = buyWeapon(p, id);
        assert.ok(r.ok && p.credits === 1e8 - CONFIG.weapons[id].unlock, `${id}: bought for its price`);
      }
      const w = run(p, { seed: 'arsenal' });
      assert.equal(G.isWeaponUnlocked(w, id), owned);
      let offered = 0;
      for (let i = 0; i < 200; i++) if (rollChoices(w).some((c) => c.kind === 'weapon' && c.id === id)) offered++;
      if (owned) assert.ok(offered > 10, `${id}: offered in ${offered} of 200 level-ups`);
      else assert.equal(offered, 0, `${id}: never offered unbought`);
    }
  }
});

// --- 3. Kernboost -----------------------------------------------------------------------------------------

test('3. Kernboost 0 … 25: every level adds exactly 0,02 to the run’s damage multiplier – every runner, also with Energiezelle 5; MAX at 25', () => {
  const per = textNumber(OC.desc); // '+2 % Grundschaden je Stufe'
  assert.ok(near(per, OC.mods.pct.damage) && near(per, 0.02));
  assert.equal(OC.maxLevel, 25);
  for (const ch of RUNNERS) {
    const p = profile(allMaxed(), ch);
    let prev = null;
    let prevCell = null;
    for (let k = 0; k <= OC.maxLevel; k++) {
      assert.equal(p.overclock, k);
      const dmg = run(p).stats.damage;
      const cell = run(p, { passives: { cell: 5 } }).stats.damage;
      if (prev !== null) {
        assert.ok(near(dmg - prev, per * CONFIG.stats.base.damage), `${ch} Kernboost ${k - 1} → ${k}: ×${prev} → ×${dmg}`);
        assert.ok(near(cell - prevCell, per * CONFIG.stats.base.damage), `${ch} + Energiezelle 5: ×${prevCell} → ×${cell}`);
      }
      prev = dmg;
      prevCell = cell;
      if (k < OC.maxLevel) {
        p.credits = overclockCost(k);
        const r = buyOverclock(p);
        assert.ok(r.ok && r.level === k + 1 && p.credits === 0, `${ch}: level ${k + 1} for exactly ${overclockCost(k)}`);
      }
    }
    // all 25 levels on Waffenkalibrierung 5: ×1,30 → ×1,80 (with Energiezelle 5: ×1,80 → ×2,30)
    const top = CONFIG.stats.base.damage * (1 + textNumber(UP.damage.desc) * UP.damage.maxLevel + per * OC.maxLevel);
    const cell5 = CONFIG.passives.cell.levels.reduce((s, l) => s + l.pct.damage, 0);
    assert.ok(near(prev, top) && near(top, 1.8) && near(prevCell, top + cell5), `${ch}: ×${prev} / ×${prevCell}`);
    assert.equal(overclockCost(OC.maxLevel), null, 'no level 26 for sale');
    p.credits = 1e8;
    assert.deepEqual(buyOverclock(p), { ok: false, reason: 'max', cost: null, level: OC.maxLevel });
    assert.equal(p.credits, 1e8, 'nothing taken at MAX');
    p.overclock = 99; // an old save above the cap counts as 25 (the rest is refunded on load)
    assert.ok(near(run(p).stats.damage, 1.8));
  }
});

test('3. Kernboost: every level deals 0,02 × the weapon’s damage more on every real hit – weak (Plasma-Bolzen 1) and strong (Ionen-Lanze), no rounding loss', () => {
  const per = textNumber(OC.desc); // '+2 % Grundschaden je Stufe'
  const guns = [
    { id: 'plasma', level: 1, evolved: false, base: CONFIG.weapons.plasma.base.dmg }, // 10
    { id: 'railgun', level: 5, evolved: true, base: null }, // Ionen-Lanze: the strongest single hit
  ];
  for (const g of guns) {
    const p = profile(allMaxed());
    p.weapons = ['railgun', 'mines'];
    let prev = null;
    for (let k = 0; k <= OC.maxLevel; k++) {
      p.overclock = k;
      const w = run(p, { seed: 'kb-hit' });
      w.stats.crit = 0; // a hit is exactly the weapon's damage × the build's multiplier
      const wp = only(w, g.id, g.level, g.evolved);
      const d = dummy(w, 0, -90);
      const { hits, lost } = hitsOn(w, d, 3.2);
      assert.ok(hits.length >= 2, `${g.id} Kernboost ${k}: ${hits.length} hits`);
      const hit = hits[0].v;
      for (const h of hits) assert.ok(near(h.v, hit, 1e-9), 'every hit the same');
      assert.ok(near(lost, hit * hits.length, 1e-6), `${g.id} Kernboost ${k}: the dummy lost ${lost} for ${hits.length} hits of ${hit} – no rounding`);
      const dmg = wp.p.dmg; // the weapon's damage at that level (Plasma 1: 10, Ionen-Lanze: 56)
      assert.ok(near(hit, dmg * w.stats.damage, 1e-9), `${g.id}: ${hit} = ${dmg} × ×${w.stats.damage}`);
      if (g.base !== null) assert.equal(dmg, g.base);
      if (prev !== null) assert.ok(near(hit - prev, per * dmg, 1e-9), `${g.id} Kernboost ${k - 1} → ${k}: ${prev} → ${hit} (+${per * dmg})`);
      prev = hit;
    }
  }
});

test('3. Kernboost: the shop row (the real screen) says Stufe n/25 and the run’s multiplier now → next, MAX at 25', async () => {
  const fmt = (x) => '×' + x.toFixed(2).replace('.', ',');
  const dom = installDom();
  try {
    const { createUI } = await import('../src/ui/ui.js');
    for (const ch of RUNNERS) {
      const p = profile(allMaxed(), ch);
      const root = dom.document.createElement('div');
      dom.document.body.appendChild(root);
      const ui = createUI(root, { config: CONFIG, onSfx: () => {} });
      for (let k = 0; k <= OC.maxLevel; k++) {
        p.overclock = k;
        p.credits = 5e6;
        ui.showShop(shopModel(p, undefined, NOW), { tab: 'upgrades', armMs: 0, onBuy: () => null, onClose: () => {} });
        const card = root.querySelector('.vr-oc');
        assert.ok(card && !card.classList.contains('is-locked'), `${ch} ${k}: the KERNBOOST card is unlocked`);
        const text = card.textContent;
        assert.ok(text.includes(`Stufe ${k}/${OC.maxLevel}`), `${ch} ${k}: "${text}"`);
        const now = run(p).stats.damage;
        assert.ok(text.includes(`Schaden ${fmt(now)}`), `${ch} ${k}: shows the run's ${fmt(now)} – "${text}"`);
        if (k < OC.maxLevel) {
          p.overclock = k + 1;
          const next = run(p).stats.damage;
          p.overclock = k;
          assert.ok(text.includes(fmt(next)), `${ch} ${k}: next ${fmt(next)}`);
          assert.ok(card.querySelector('[data-buy]'), 'a price button');
        } else {
          assert.ok(card.classList.contains('is-max') && text.includes('MAX'), `${ch} 25: MAX – "${text}"`);
          assert.equal(card.querySelector('[data-buy]'), null, 'nothing to buy at 25');
        }
        ui.hideShop();
        dom.advance(2000); // its leave fade (fake clock)
      }
      root.remove();
    }
  } finally {
    dom.restore();
  }
});

// --- 4. special abilities --------------------------------------------------------------------------------

/** A profile with every special ability unlocked (its zone boss beaten) at `levels` (bought through the shop). */
function abilityProfile(levels = {}) {
  const p = profile();
  for (const id of AB.order) p.zoneBest[AB[id].unlockZone].cleared = true;
  for (const id in levels) {
    while (p.abilities[id] < levels[id]) {
      p.credits = 1e8;
      const r = buyAbility(p, id);
      assert.ok(r.ok, `${id} ${r.level + 1}: ${r.reason}`);
    }
  }
  assert.deepEqual(lockedAbilities(p), []);
  return p;
}

/** Where a target sits so that ability `id` hits it from a standing player (facing up). */
const ABILITY_SPOT = { nova: [60, 0], dash: [0, -75], storm: [110, 0] };

/** One use of `id`: its full cooldown in frames until ready again, its first hit, and whether a master effect came. */
function useOnce(p, id) {
  const w = run(p, { locked: lockedAbilities(p) });
  w.stats.crit = 0;
  const d = dummy(w, ...ABILITY_SPOT[id]);
  let hit = null;
  let master = 0;
  const on = (ev) => {
    if (ev.type === 'hit' && hit === null) hit = ev.v;
    if (ev.type === 'abilityMaster') master++;
  };
  assert.ok(G.useAbility(w, id), `${id} ready at the start`);
  for (let k = 0; k < w.events.count; k++) on(w.events.items[k]);
  w.events.clear();
  const max = w.abilities[id].max;
  let frames = 0;
  while (!G.abilityReady(w, id)) {
    play(w, DT, { nailed: [d], on });
    frames++;
    assert.ok(frames < 60 * 60, 'ready again');
  }
  return { w, max, frames, hit, master };
}

test('4. special abilities 1 … 5: every level shortens the cooldown and raises the damage as the SPEZIAL row says; level 5 adds its master effect', () => {
  for (const id of AB.order) {
    const A = AB[id];
    const res = [];
    for (let L = 1; L <= AB.maxLevel; L++) res.push(useOnce(abilityProfile({ [id]: L }), id));
    for (let L = 1; L <= AB.maxLevel; L++) {
      const r = res[L - 1];
      const lines = abilityEffects(id, L);
      const cdLine = lines.find((s) => s.startsWith('Abklingzeit'));
      const dmgLine = lines.find((s) => s.startsWith('Schaden'));
      const [cdNow, cdNext] = numbers(cdLine);
      // the row's cooldown is the run's (one decimal) and the real wait is that long (to the 60-Hz step)
      assert.ok(Math.abs(cdNow - r.max) < 0.05 + 1e-9, `${id} ${L}: row ${cdLine}, run ${r.max} s`);
      assert.ok(r.frames >= r.max * 60 - 1 && r.frames <= r.max * 60 + 1, `${id} ${L}: ready after ${r.frames} frames for ${r.max} s`);
      assert.ok(r.hit > 0, `${id} ${L}: it hits`);
      const bonus = r.hit / res[0].hit - 1; // measured damage over level 1
      if (L < AB.maxLevel) {
        const n = res[L];
        assert.ok(Math.abs(cdNext - n.max) < 0.05 + 1e-9, `${id} ${L} → ${L + 1}: row says ${cdNext} s, the run waits ${n.max} s`);
        assert.ok(n.frames < r.frames, `${id} ${L} → ${L + 1}: ${r.frames} → ${n.frames} frames`);
        assert.ok(n.hit > r.hit, `${id} ${L} → ${L + 1}: hit ${r.hit} → ${n.hit}`);
        // 'Schaden +0 % → +20 %' (2.0.1: level 1 too, not the next level alone) / 'Schaden +20 % → +40 %'
        const shown = numbers(dmgLine).map((v) => v / 100);
        const nextBonus = n.hit / res[0].hit - 1;
        assert.ok(near(shown[0], bonus, 1e-9) && near(shown[1], nextBonus, 1e-9), `${id} ${L}: ${dmgLine} vs +${bonus} → +${nextBonus}`);
        assert.equal(r.master, 0, `${id} ${L}: no master effect below level ${AB.maxLevel}`);
        if (L === AB.maxLevel - 1) assert.ok(lines.includes(`Stufe ${AB.maxLevel}: ${A.master.name}`), `${id}: announced – ${lines}`);
      } else {
        assert.ok(near(numbers(dmgLine)[0] / 100, bonus, 1e-9), `${id} max: ${dmgLine} vs +${bonus}`);
        assert.ok(r.master >= 1, `${id} ${L}: the master effect (${A.master.name}) comes`);
        assert.ok(lines.includes(`${A.master.name}: ${A.master.text}`), `${id} max: ${lines}`);
      }
    }
    assert.ok(near(res[AB.maxLevel - 1].hit / res[0].hit, 1 + A.damagePerLevel * (AB.maxLevel - 1), 1e-9), `${id}: level 5 hits ${1 + A.damagePerLevel * 4}× level 1`);
  }
});

// --- 5. behaviour in play -------------------------------------------------------------------------------

test('5. damage: every Waffenkalibrierung level takes more HP per hit off an enemy – each runner’s start weapon, also with Energiezelle 5', () => {
  const spot = { plasma: [0, -90], drones: null, wave: [0, -60] };
  for (const ch of RUNNERS) {
    const start = CONFIG.characters[ch].startWeapon;
    for (const passives of [null, { cell: 5 }]) {
      const p = profile({}, ch);
      let prev = 0;
      for (let L = 0; L <= UP.damage.maxLevel; L++) {
        if (L > 0) buyNext(p, 'damage');
        const w = run(p, { passives });
        w.stats.crit = 0;
        const wp = w.weapons[0];
        assert.equal(wp.id, start);
        // the drones sweep their orbit: the dummy sits on it
        const xy = spot[start] || [0, -wp.p.radius * w.stats.area];
        const d = dummy(w, ...xy);
        const { hits, lost } = hitsOn(w, d, 3);
        assert.ok(hits.length >= 1, `${ch} ${start}: hits`);
        const perHit = lost / hits.length;
        assert.ok(near(perHit, wp.p.dmg * w.stats.damage, 1e-6), `${ch} ${start} L${L}: ${perHit} HP per hit`);
        if (L > 0) assert.ok(near(perHit - prev, textNumber(UP.damage.desc) * wp.p.dmg, 1e-6), `${ch} ${passives ? '+cell ' : ''}${L - 1} → ${L}: ${prev} → ${perHit}`);
        prev = perHit;
      }
    }
  }
});

test('5. moveSpeed: every Schubdüsen level covers 6 units more per second – every runner, also with Servo-Antrieb 5', () => {
  const step = UP.speed.mods.pct.moveSpeed * CONFIG.stats.base.moveSpeed; // +4 % of 150
  for (const ch of RUNNERS) {
    for (const passives of [null, { servo: 5 }]) {
      const p = profile({}, ch);
      let prev = 0;
      for (let L = 0; L <= UP.speed.maxLevel; L++) {
        if (L > 0) buyNext(p, 'speed');
        const w = run(p, { passives });
        const right = { mx: 1, my: 0 };
        play(w, 1, { input: right }); // up to speed
        const x0 = w.player.x;
        play(w, 1, { input: right });
        const dist = w.player.x - x0;
        assert.ok(near(dist, w.stats.moveSpeed, 1e-6), `${ch}: ${dist} units in 1 s at ${w.stats.moveSpeed}`);
        if (L > 0) assert.ok(near(dist - prev, step, 1e-6), `${ch} ${passives ? '+servo ' : ''}${L - 1} → ${L}: ${prev} → ${dist}`);
        prev = dist;
      }
    }
  }
});

/** Frames between the shots of `wp` (its cooldown restarts) over enough seconds for four of them. */
function shotFrames(w, wp, d, seconds, keep = 3) {
  const at = [];
  let prev = wp.cd;
  play(w, seconds, {
    nailed: [d],
    before: (i) => {
      if (wp.cd > prev + 1e-12) at.push(i);
      prev = wp.cd;
    },
  });
  if (wp.cd > prev + 1e-12) at.push(Math.round(seconds / DT));
  const gaps = [];
  for (let i = 1; i < at.length; i++) gaps.push(at[i] - at[i - 1]);
  return gaps.slice(-keep);
}

// A weapon fires when its cooldown has run down in whole 1/60-s steps. Until 2.0.1 it then started the full
// cooldown again, so its real interval was the stat's rounded up to the next frame, and fast weapons got only part
// of a level (KRAIT, Plasma-Bolzen 1, Übertakter 5, Kühlsystem 3 → 4: 13,68 → 12,24 frames asked, 14 → 13 fired:
// +7,7 % instead of +11,8 % shots). Since the user's decision (03.12.2026) it carries the rest of the step into
// the next wait (weapons.js nextWait): the mean interval is the stat's.
test('5. cooldown: every Kühlsystem level fires more shots per 10 s – every runner, every weapon (level 1 and evolved), without and with Übertakter 5', () => {
  // the short intervals are the hard case (a level's cut is the smallest there): every weapon at its fastest,
  // the start weapons also at level 1
  const GUNS = [
    ['plasma', 1, false], ['plasma', 5, false], ['plasma', 5, true], ['chain', 5, true],
    ['wave', 1, false], ['wave', 5, true], ['railgun', 5, true], ['mines', 5, true],
  ];
  for (const ch of RUNNERS) {
    for (const [id, level, evolved] of GUNS) {
      for (const over of [0, 5]) {
        const p = profile({}, ch);
        p.weapons = ['railgun', 'mines'];
        let prev = Infinity;
        for (let L = 0; L <= UP.cooldown.maxLevel; L++) {
          if (L > 0) buyNext(p, 'cooldown');
          const w = run(p, { passives: over ? { overclock: over } : null });
          const wp = only(w, id, level, evolved);
          const d = dummy(w, 0, -60);
          const want = 60 * wp.p.cd * w.stats.cooldown; // frames the stat asks for
          const K = 12;
          const gaps = shotFrames(w, wp, d, (20 + (K + 1) * (Math.ceil(want) + 1)) / 60, K); // the first shot after 0,25 s, then K gaps
          assert.equal(gaps.length, K, `${ch} ${id}${level}${evolved ? 'evo' : ''}: shots`);
          const mean = gaps.reduce((a, b) => a + b, 0) / K;
          // 2.0.1 (Befund A, user decision 03.12.2026): each shot carries the rest of its 60-Hz step – K shots
          // take K × the stat's interval within one frame, so the mean is the stat's (± 1/K), never rounded up
          assert.ok(Math.abs(mean - want) <= 1 / K + 1e-6, `${ch} ${id}: ${mean} frames for ${want}`);
          assert.ok(mean < prev, `${ch} ${id}${level}${evolved ? 'evo' : ''} Ü${over}: Kühlsystem ${L - 1} → ${L}: ${(600 / prev).toFixed(2)} → ${(600 / mean).toFixed(2)} shots per 10 s`);
          prev = mean;
        }
      }
    }
  }
});

// 2.0.1 (Befund B, user decision 03.12.2026): the cooldown stat speeds up the orbit (a drone rams an enemy
// once per pass) and shortens the per-enemy wait – every Kühlsystem level rams more, summed over 12 dummies
// around the orbit (one spot alone aliases with the pass rhythm). Orbital-Halo's needles (needleCd 1 s / 5
// drones) carry the rest of their 60-Hz step like every weapon (Befund A): more needles every level.
test('5. Drohnen-Orbit: every Kühlsystem level rams more – the start weapon and Orbital-Halo, without and with Übertakter 5 – and fires more needles', () => {
  for (const [level, evolved] of [[1, false], [5, true]]) {
    for (const over of [0, 5]) {
      const p = profile({}, 'nova');
      const rams = [];
      const needles = [];
      for (let L = 0; L <= UP.cooldown.maxLevel; L++) {
        if (L > 0) buyNext(p, 'cooldown');
        let r = 0;
        let n = 0;
        for (let k = 0; k < 12; k++) {
          const w = run(p, { passives: over ? { overclock: over } : null, seed: 'orbit-' + k });
          const wp = only(w, 'drones', level, evolved);
          const R = wp.p.radius * w.stats.area;
          const a = (k / 12) * Math.PI * 2;
          const ring = dummy(w, Math.sin(a) * R, -Math.cos(a) * R); // on the orbit: the drones ram it
          let prevT = wp.needleT;
          let prevCd = ring.e.droneCd;
          play(w, 10, {
            nailed: [ring],
            before: () => {
              if (wp.needleT > prevT + 1e-12) n++; // a needle volley (its interval restarts)
              if (ring.e.droneCd > prevCd + 1e-12) r++; // a drone rammed it (its per-enemy wait restarts)
              prevT = wp.needleT;
              prevCd = ring.e.droneCd;
            },
          });
        }
        rams.push(r);
        needles.push(n);
      }
      const tag = `drones ${level}${evolved ? ' evolved' : ''}, Übertakter ${over}`;
      for (let L = 1; L < rams.length; L++) assert.ok(rams[L] > rams[L - 1], `${tag}: rams per 10 s at 12 spots ${rams.join(' / ')}`);
      if (evolved) for (let L = 1; L < needles.length; L++) assert.ok(needles[L] > needles[L - 1], `${tag}: needles per 10 s ${needles.join(' / ')}`);
    }
  }
});

test('5. magnet: every Traktorstrahl level pulls crystals in from 7,68 units farther – every runner, also with Magnetfeld 5', () => {
  const step = UP.magnet.mods.pct.magnet * CONFIG.stats.base.magnet;
  for (const ch of RUNNERS) {
    for (const passives of [null, { magnet: 5 }]) {
      const p = profile({}, ch);
      let prev = 0;
      for (let L = 0; L <= UP.magnet.maxLevel; L++) {
        if (L > 0) buyNext(p, 'magnet');
        const w = run(p, { passives });
        // a crystal every unit from 30,5 to 300,5 units around the player (none moves on its own; the radius,
        // 0,64 × a whole number, never ends in ,5 – no crystal lies on it)
        const rs = [];
        for (let r = 30.5; r <= 300.5; r++) {
          const a = r * 2.399963;
          dropXp(w, w.player.x + Math.cos(a) * r, w.player.y + Math.sin(a) * r, 1);
          rs.push(r);
        }
        for (let i = 0; i < w.pickups.count; i++) {
          w.pickups.items[i].vx = 0;
          w.pickups.items[i].vy = 0;
        }
        const xp0 = w.xp;
        play(w, 1);
        const pulled = Math.round(w.xp - xp0); // xpGain 1: one XP per crystal
        // every crystal inside the radius, none outside
        assert.equal(pulled, rs.filter((r) => r < w.stats.magnet).length, `${ch} L${L}: ${pulled} crystals inside ${w.stats.magnet}`);
        if (L > 0) assert.ok(pulled - prev >= Math.floor(step) && pulled > prev, `${ch} ${L - 1} → ${L}: ${prev} → ${pulled} crystals`);
        prev = pulled;
      }
    }
  }
});

test('5. armor: every Titanhülle level takes 1 HP off every hit stronger than the armor – every runner, also with Panzerplatten 5', () => {
  for (const ch of RUNNERS) {
    for (const passives of [null, { plating: 5 }]) {
      const p = profile({}, ch);
      let prev = Infinity;
      for (let L = 0; L <= UP.armor.maxLevel; L++) {
        if (L > 0) buyNext(p, 'armor');
        const w = run(p, { passives });
        // a brute walks into the player: its first contact hit (16 at the start of a run)
        const e = spawnEnemy(w, 'brute', w.player.x + 40, w.player.y, false, false, null);
        let hurt = null;
        play(w, 3, { on: (ev) => ev.type === 'hurt' && hurt === null && (hurt = ev.v) });
        assert.ok(hurt !== null, `${ch}: the brute hits (${e.damage})`);
        if (L > 0) assert.equal(hurt, prev - 1, `${ch} ${passives ? '+plating ' : ''}Titanhülle ${L - 1} → ${L}: ${prev} → ${hurt} HP`);
        assert.ok(hurt > 1, 'above the 1-HP minimum');
        prev = hurt;
      }
    }
  }
  // the documented rule (ARCHITECTURE §5.5): a hit always costs at least 1 HP – armor stops counting there, e.g.
  // the early 7-HP touch of a glitch against KRAIT with Panzerplatten 5 (armor 7 before any Titanhülle)
  const k = run(profile(allMaxed(), 'krait'), { passives: { plating: 5 } });
  assert.equal(k.stats.armor, 10);
  assert.equal(damagePlayer(k, 7), 1);
});

test('5. regen: every Nano-Reparatur level heals 2 HP more in 10 s – every runner, also with Nanobots 5', () => {
  const step = UP.regen.mods.add.regen * 10;
  for (const ch of RUNNERS) {
    for (const passives of [null, { nanobots: 5 }]) {
      const p = profile({}, ch);
      let prev = -1;
      for (let L = 0; L <= UP.regen.maxLevel; L++) {
        if (L > 0) buyNext(p, 'regen');
        const w = run(p, { passives });
        w.player.hp = Math.floor(w.player.maxHp / 2);
        const hp0 = w.player.hp;
        play(w, 10);
        const healed = w.player.hp - hp0;
        assert.ok(near(healed, w.stats.regen * 10, 1e-6), `${ch}: ${healed} HP in 10 s`);
        if (L > 0) assert.ok(near(healed - prev, step, 1e-6), `${ch} ${passives ? '+nanobots ' : ''}${L - 1} → ${L}: ${prev} → ${healed} HP`);
        prev = healed;
      }
    }
  }
});

test('5. crit: every Zielcomputer level makes 3 % more of many real hits critical – also with Zielsensor 5', () => {
  for (const passives of [null, { sensor: 5 }]) {
    const p = profile({}, 'krait');
    let prev = -1;
    let allHits = 0;
    for (let L = 0; L <= UP.crit.maxLevel; L++) {
      if (L > 0) buyNext(p, 'crit');
      const w = run(p, { passives, seed: 'crit' });
      const wave = w.weapons[0];
      // KRAIT's Schockwelle on 100 nailed dummies, fired every step (its cooldown run down: many real hits in a
      // short run) – the same hits in the same order at every level (only the crit roll draws from world.rng),
      // so a level can only turn more of them critical
      const ds = [];
      for (let i = 0; i < 100; i++) ds.push(dummy(w, Math.cos(i * 0.7) * (20 + i * 0.7), Math.sin(i * 0.7) * (20 + i * 0.7)));
      let hits = 0;
      let crits = 0;
      play(w, 0.5, {
        nailed: ds,
        before: () => (wave.cd = 0),
        on: (ev) => {
          if (ev.type !== 'hit') return;
          hits++;
          if (ev.a === 1) crits++;
        },
      });
      const share = crits / hits;
      if (L === 0) allHits = hits;
      assert.ok(hits > 2500 && hits === allHits, `${hits} hits, the same at every level`);
      // bounds of 4 standard deviations: the share is the stat, one level adds its 3 %
      assert.ok(Math.abs(share - w.stats.crit) < 0.05, `L${L}: ${(share * 100).toFixed(1)} % critical at ${w.stats.crit}`);
      if (L > 0) {
        assert.ok(crits > prev, `${passives ? '+sensor ' : ''}Zielcomputer ${L - 1} → ${L}: ${prev} → ${crits} critical of ${hits}`);
        assert.ok(Math.abs((crits - prev) / hits - textNumber(UP.crit.desc)) < 0.018, `${L - 1} → ${L}: +${(((crits - prev) / hits) * 100).toFixed(1)} % critical`);
      }
      prev = crits;
    }
  }
});

test('5. area: every Feldverstärker level widens what a weapon covers – KRAIT’s wave reaches farther, NOVA’s orbit grows, VEX’s bolts get bigger', () => {
  for (const passives of [null, { lens: 5 }]) {
    // KRAIT: dummies every unit from 60 to 200; the first wave hits more of them every level
    {
      const p = profile({}, 'krait');
      let prev = 0;
      for (let L = 0; L <= UP.area.maxLevel; L++) {
        if (L > 0) buyNext(p, 'area');
        const w = run(p, { passives });
        const ds = [];
        for (let r = 60; r <= 200; r++) ds.push(dummy(w, Math.cos(r * 2.4) * r, Math.sin(r * 2.4) * r, 'glitch'));
        let wave = 0;
        let hit = 0;
        play(w, 0.5, {
          nailed: ds,
          on: (ev) => {
            if (ev.type === 'wave' && wave === 0) wave = ev.v; // the first wave (one in 0.5 s) …
            else if (ev.type === 'hit' && wave > 0) hit++; // … and the enemies it hits
          },
        });
        assert.ok(near(wave, CONFIG.weapons.wave.base.radius * w.stats.area, 1e-9), `wave radius ${wave}`);
        if (L > 0) assert.ok(hit > prev, `KRAIT ${passives ? '+lens ' : ''}Feldverstärker ${L - 1} → ${L}: ${prev} → ${hit} enemies in the wave (radius ${wave})`);
        prev = hit;
      }
    }
    // NOVA: the drones circle farther out; VEX: bigger bolts (projectiles grow by half the area bonus)
    for (const ch of ['nova', 'vex']) {
      const p = profile({}, ch);
      let prev = 0;
      for (let L = 0; L <= UP.area.maxLevel; L++) {
        if (L > 0) buyNext(p, 'area');
        const w = run(p, { passives });
        const d = dummy(w, 0, ch === 'nova' ? -300 : -90); // the bolts need a target; the drones none inside their ring
        let size = 0;
        play(w, 1, {
          nailed: [d],
          before: () => {
            if (ch === 'nova') size = Math.max(size, w.weapons[0].orbs[0] ? w.weapons[0].orbs[0].rad : 0);
            else for (let i = 0; i < w.bullets.count; i++) if (w.bullets.items[i].alive) size = Math.max(size, w.bullets.items[i].r);
          },
        });
        assert.ok(size > 0, `${ch}: measured`);
        if (L > 0) assert.ok(size > prev + 1e-9, `${ch} ${passives ? '+lens ' : ''}Feldverstärker ${L - 1} → ${L}: ${prev} → ${size}`);
        prev = size;
      }
    }
  }
});

test('5. xpGain: every Datenlink level is 6 % more XP from the same crystal – every runner', () => {
  for (const ch of RUNNERS) {
    const p = profile({}, ch);
    let prev = 0;
    for (let L = 0; L <= UP.xp.maxLevel; L++) {
      if (L > 0) buyNext(p, 'xp');
      const w = run(p);
      const e = spawnEnemy(w, 'brute', w.player.x + 30, w.player.y, false, false, null);
      const value = e.xp;
      killEnemy(w, e); // its crystal drops beside the player
      play(w, 1);
      const perOrb = w.xp / value;
      assert.ok(near(perOrb, w.stats.xpGain, 1e-9), `${ch} L${L}: ${w.xp} XP from a ${value}-XP crystal`);
      if (L > 0) assert.ok(near(perOrb - prev, UP.xp.mods.pct.xpGain, 1e-9), `${ch} ${L - 1} → ${L}: ×${prev} → ×${perOrb}`);
      prev = perOrb;
    }
  }
});

test('5. creditGain: every Schmuggler-Chip level brings 8 % more credits from the same kills and from a boss’s cache', () => {
  let base = 0;
  let prev = 0;
  let prevCache = 0;
  const p = profile();
  for (let L = 0; L <= UP.credits.maxLevel; L++) {
    if (L > 0) buyNext(p, 'credits');
    const w = run(p, { seed: 'credits' });
    // 2.1.1: the kills' credits come by time (pickups.creditFlow) – 2.000 credits of flow are ready for this test,
    // so every brute below drops its share and the chip is all that differs between the levels
    w.creditFlowPaid = -2000;
    // 3.000 brutes die at the player's feet at the run's start (every one drops credits there); a drop's value is
    // rounded at random (pickups.js), but with the same rolls at every level – a level never gives less
    for (let b = 0; b < 30; b++) {
      for (let i = 0; i < 100; i++) killEnemy(w, spawnEnemy(w, 'brute', w.player.x + 10, w.player.y, false, false, null));
      w.enemies.sweep();
      play(w, 0.5);
    }
    const got = w.credits;
    if (L === 0) base = got;
    const promised = 1 + textNumber(UP.credits.desc) * L;
    assert.ok(Math.abs(got / base - promised) < 0.025, `Schmuggler-Chip ${L}: ${got} credits = ×${(got / base).toFixed(3)} of ${base}, promised ×${promised}`);
    if (L > 0) assert.ok(got > prev, `${L - 1} → ${L}: ${prev} → ${got}`);
    prev = got;
    // a JÄGER's credit cache and chest (the loot its death leaves)
    w.pickups.clear();
    killEnemy(w, spawnBossAt(w, 'hunter', 1, w.player.x + 20, w.player.y));
    let cache = 0;
    for (let i = 0; i < w.pickups.count; i++) {
      const pk = w.pickups.items[i];
      if (pk.alive && (pk.kind === 'chest' || (pk.kind === 'credit' && pk.tier === 1))) cache += pk.value;
    }
    assert.ok(cache > 0);
    if (L > 0) assert.ok(cache > prevCache, `JÄGER cache + chest ${L - 1} → ${L}: ${prevCache} → ${cache} credits`);
    prevCache = cache;
  }
});

test('5. luck: every Glücksmodul level drops more heal kits / magnets over many kills and more credits from elites', () => {
  const p = profile();
  let prevDrops = -1;
  let prevElite = -1;
  for (let L = 0; L <= UP.luck.maxLevel; L++) {
    if (L > 0) buyNext(p, 'luck');
    const w = run(p);
    w.time = 180; // minute 3 (credit pace 1)
    w.creditFlowPaid = 1e9; // 2.1.1: no flow credits here – what counts below is an elite's own bonus credit
    let drops = 0;
    let elite = 0;
    const count = (kinds) => {
      let n = 0;
      for (let i = 0; i < w.pickups.count; i++) if (w.pickups.items[i].alive && kinds.includes(w.pickups.items[i].kind)) n++;
      w.pickups.clear();
      return n;
    };
    // every kill gets its own seeded loot stream (the same at every level), so a level can only add drops –
    // without it one extra drop shifts every later roll and the counts are noise
    for (let i = 0; i < 30000; i++) {
      w.rngLoot = new RNG('luck:' + i);
      killEnemy(w, spawnEnemy(w, 'glitch', 0, 0, false, false, null));
      w.enemies.sweep();
      drops += count(['heal', 'magnet']);
    }
    for (let i = 0; i < 800; i++) {
      w.rngLoot = new RNG('elite:' + i);
      killEnemy(w, spawnEnemy(w, 'glitch', 0, 0, true, false, null));
      w.enemies.sweep();
      elite += count(['credit']);
    }
    const rate = drops / 30000;
    const promised = (CONFIG.pickups.healChance + CONFIG.pickups.magnetChance) * w.stats.luck;
    // ~140–200 drops: a sanity bound of 4 standard deviations (the per-level gain is the strict check below)
    assert.ok(Math.abs(rate / promised - 1) < 0.35, `Glücksmodul ${L}: ${drops} drops in 30.000 kills (${rate}, chance ${promised})`);
    assert.ok(drops > prevDrops, `${L - 1} → ${L}: ${prevDrops} → ${drops} heal kits / magnets`);
    assert.ok(elite > prevElite, `${L - 1} → ${L}: ${prevElite} → ${elite} credit drops from 800 elites`);
    prevDrops = drops;
    prevElite = elite;
  }
});

test('5. abilityCooldown: every Spezialkern level brings each special ability back sooner – also at ability level 5', () => {
  for (const id of AB.order) {
    for (const lvl of [1, AB.maxLevel]) {
      const p = abilityProfile({ [id]: lvl });
      let prev = Infinity;
      const first = useOnce(p, id).max;
      for (let L = 0; L <= UP.abilityCore.maxLevel; L++) {
        if (L > 0) buyNext(p, 'abilityCore');
        const r = useOnce(p, id);
        // no floor: the wait is exactly the level's cooldown × (1 − 4 % per level)
        assert.ok(near(r.max, first * (1 + UP.abilityCore.mods.pct.abilityCooldown * L), 1e-9), `${id} ${lvl} Spezialkern ${L}: ${r.max} s`);
        assert.ok(r.frames < prev, `${id} ${lvl}: Spezialkern ${L - 1} → ${L}: ${prev} → ${r.frames} frames`);
        prev = r.frames;
      }
    }
  }
});

/**
 * The damage of each strike / mine that hit the player: a strike that hits (event a = 1) took HP in its own
 * damagePlayer, whose 'hurt' event is the last one before it (anything that hit earlier in that step left
 * i-frames, and the strike would not have hit).
 */
function hazardHits(w, seconds, opts = {}) {
  const out = [];
  let last = null;
  play(w, seconds, {
    ...opts,
    on: (ev) => {
      if (ev.type === 'hurt') last = ev.v;
      else if ((ev.type === 'strike' || ev.type === 'bossMine') && ev.a === 1) {
        assert.ok(last !== null, 'a strike that hits took HP');
        out.push({ type: ev.type, boss: ev.b === 1, v: last });
        last = null;
      }
    },
  });
  return out;
}

test('5. hazardDamage: every Blitzableiter level takes HP off lightning (ION-STURM, TEMPEST), WEBER trails and PHALANX mines', () => {
  const levels = UP.lightningRod.maxLevel;
  // ION-STURM: the zone's lightning on a player standing still (the first strike of a volley lands at their feet)
  {
    const p = profile();
    const runs = [];
    for (let L = 0; L <= levels; L++) {
      if (L > 0) buyNext(p, 'lightningRod');
      const w = run(p, { zone: 3, seed: 'storm' });
      w.storm.next = -1; // the zone's lightning on
      runs.push(hazardHits(w, 60).filter((h) => h.type === 'strike' && !h.boss).map((h) => h.v));
    }
    assert.ok(runs[0].length >= 8, `${runs[0].length} strikes hit`);
    for (let L = 1; L <= levels; L++) {
      assert.equal(runs[L].length, runs[0].length, 'the same strikes');
      for (let i = 0; i < runs[0].length; i++) assert.ok(runs[L][i] < runs[L - 1][i], `strike ${i}: Blitzableiter ${L - 1} → ${L}: ${runs[L - 1][i]} → ${runs[L][i]} HP`);
    }
  }
  // TEMPEST's strikes (its first one of a volley lands on the player)
  {
    const p = profile();
    const runs = [];
    for (let L = 0; L <= levels; L++) {
      if (L > 0) buyNext(p, 'lightningRod');
      const w = run(p, { zone: 3, seed: 'tempest' });
      // 260 below: inside the attack frame, out of reach of its 230-unit lightning wheel
      const d = follow(spawnBossAt(w, CONFIG.zones[3].boss, 2, w.player.x, w.player.y + 260), 0, 260);
      const before = () => {
        w.enemyBullets.clear(); // only its lightning reaches the player: no bullets …
        for (let i = 0; i < w.enemies.count; i++) if (w.enemies.items[i].boss === 0) w.enemies.items[i].alive = false; // … no summoned sparks
      };
      runs.push(hazardHits(w, 40, { nailed: [d], before }).filter((h) => h.boss).map((h) => h.v));
    }
    assert.ok(runs[0].length >= 4, `${runs[0].length} TEMPEST strikes hit`);
    for (let L = 1; L <= levels; L++) {
      assert.equal(runs[L].length, runs[0].length);
      for (let i = 0; i < runs[0].length; i++) assert.ok(runs[L][i] < runs[L - 1][i], `TEMPEST strike ${i}: ${L - 1} → ${L}: ${runs[L - 1][i]} → ${runs[L][i]} HP`);
    }
  }
  // PHALANX's mines: the player steps onto the first mine it lays
  {
    const p = profile();
    let prev = Infinity;
    for (let L = 0; L <= levels; L++) {
      if (L > 0) buyNext(p, 'lightningRod');
      const w = run(p, { seed: 'phalanx' });
      const d = follow(spawnBossAt(w, 'phalanx', 1, w.player.x, w.player.y + 220), 0, 220);
      let mine = null;
      const hits = hazardHits(w, 16, {
        nailed: [d],
        before: () => {
          w.enemyBullets.clear();
          if (mine !== null) return;
          for (let i = 0; i < w.hazards.count; i++) {
            const h = w.hazards.items[i];
            if (h.alive && h.kind === HZ_STRIKE && h.style === 1) {
              mine = h;
              w.player.x = h.x; // the player steps onto it before its fuse runs out
              w.player.y = h.y;
              break;
            }
          }
        },
      }).filter((h) => h.type === 'bossMine');
      assert.ok(hits.length >= 1, `L${L}: the mine goes off under the player`);
      if (L > 0) assert.ok(hits[0].v < prev, `PHALANX mine: Blitzableiter ${L - 1} → ${L}: ${prev} → ${hits[0].v} HP`);
      prev = hits[0].v;
    }
  }
  // WEBER trails, one hit every 20 s from 1:00 to 5:00 (WEBERs come from 1:00): the sum falls every level. A single
  // early trail hit of 11–14 HP can keep its whole HP for a level: player damage is whole HP (open decision)
  {
    const p = profile();
    const sums = [];
    const each = [];
    for (let L = 0; L <= levels; L++) {
      if (L > 0) buyNext(p, 'lightningRod');
      const hits = [];
      for (let t = 60; t <= 300; t += 20) {
        const w = run(p, { zone: 3, seed: 'weber-' + t });
        w.time = t;
        const e = spawnEnemy(w, 'weber', w.player.x + 120, w.player.y, false, false, null);
        let got = null;
        let trail = null;
        const on = (ev) => ev.type === 'hurt' && trail !== null && got === null && (got = ev.v);
        for (let i = 0; got === null && i < 180; i++) {
          if (trail === null) {
            for (let k = 0; k < w.hazards.count; k++) {
              const h = w.hazards.items[k];
              if (h.alive && h.kind === HZ_TRAIL && h.t >= h.warn) trail = h;
            }
            if (trail !== null) {
              killEnemy(w, e); // only the trail is left to hurt
              w.player.x = (trail.x + trail.x2) / 2; // the player crosses it
              w.player.y = (trail.y + trail.y2) / 2;
              w.player.iframes = 0;
            }
          }
          play(w, DT, { on });
        }
        assert.ok(got !== null, `t ${t}: the trail hurts`);
        hits.push(got);
      }
      each.push(hits);
      sums.push(hits.reduce((a, b) => a + b, 0));
    }
    for (let L = 1; L <= levels; L++) {
      assert.ok(sums[L] < sums[L - 1], `WEBER trails: Blitzableiter ${L - 1} → ${L}: ${sums[L - 1]} → ${sums[L]} HP over ${each[0].length} hits`);
      for (let i = 0; i < each[0].length; i++) assert.ok(each[L][i] <= each[L - 1][i], `trail ${i}: never more`);
    }
    // all five levels: the promised −30 %, give or take the whole-HP rounding of each hit
    assert.ok(sums[levels] <= sums[0] * (1 + textNumber(UP.lightningRod.desc) * levels) + each[0].length, `all five levels: ${sums[0]} → ${sums[levels]} HP`);
  }
});

test('5. bossDamage: every Bossbrecher level takes 6 % more HP per hit off a mini-boss and a zone boss – normal enemies unchanged', () => {
  for (const type of ['hunter', CONFIG.zones[0].boss]) {
    const p = profile();
    let prev = 0;
    let normal = null;
    for (let L = 0; L <= UP.bossBreaker.maxLevel; L++) {
      if (L > 0) buyNext(p, 'bossBreaker');
      const w = run(p, { seed: 'boss' });
      w.stats.crit = 0;
      const d = follow(spawnBossAt(w, type, type === 'hunter' ? 1 : 2, w.player.x, w.player.y - 120), 0, -120);
      const { hits, lost } = hitsOn(w, d, 2.5);
      const perHit = lost / hits.length;
      assert.ok(hits.length >= 2 && near(perHit, CONFIG.weapons.plasma.base.dmg * w.stats.damage * w.stats.bossDamage, 1e-6), `${type} L${L}: ${perHit} per hit`);
      if (L > 0) assert.ok(near(perHit - prev, UP.bossBreaker.mods.pct.bossDamage * CONFIG.weapons.plasma.base.dmg, 1e-6), `${type} ${L - 1} → ${L}: ${prev} → ${perHit}`);
      prev = perHit;
      // a normal enemy takes the plain hit
      const w2 = run(p, { seed: 'boss' });
      w2.stats.crit = 0;
      const n = hitsOn(w2, dummy(w2, 0, -90), 1.5);
      if (normal === null) normal = n.hits[0].v;
      assert.equal(n.hits[0].v, normal, 'no Bossbrecher on normal enemies');
    }
  }
});

test('5. maxHp: every Verstärkter-Rumpf level is 8 HP more to start with and 8 more damage to survive – every runner', () => {
  for (const ch of RUNNERS) {
    const p = profile({}, ch);
    let prev = 0;
    for (let L = 0; L <= UP.hp.maxLevel; L++) {
      if (L > 0) buyNext(p, 'hp');
      const w = run(p, { god: false });
      assert.equal(w.player.hp, w.stats.maxHp, 'a run starts with full HP');
      // 1-HP hits until it dies: it survives exactly its HP
      let taken = 0;
      while (w.state === 'playing') {
        w.player.iframes = 0;
        taken += damagePlayer(w, 1);
        G.stepWorld(w, DT, STILL);
      }
      assert.equal(w.state, 'dead');
      assert.equal(taken, w.stats.maxHp, `${ch} L${L}: died after ${taken} damage`);
      if (L > 0) assert.equal(taken - prev, UP.hp.mods.pct.maxHp * CONFIG.stats.base.maxHp, `${ch} ${L - 1} → ${L}: ${prev} → ${taken}`);
      prev = taken;
    }
  }
});

// --- 6. money ---------------------------------------------------------------------------------------------

test('6. credit booster: never sold while a purchase would add fewer than its 7 days – sold again exactly when they fit', () => {
  const days = CONFIG.products.booster7.grants.boostDays;
  const cap = CONFIG.boost.maxDays;
  const p = defaultProfile(NOW);
  let t = NOW;
  let sold = 0;
  // a player who buys whenever the shop lets them, checking every 8 hours for 120 days
  for (let h = 0; h < 120 * 3; h++, t += 8 * HOUR) {
    const block = productBlock(p, 'booster7', t);
    const entry = shopModel(p, undefined, t).premium.find((e) => e.id === 'booster7');
    assert.equal(entry.blocked, block !== null, 'the PREMIUM row shows the same block');
    const row = productRow(entry, false, false, false); // the app's PREMIUM row
    const until = Math.max(p.boostUntil, t);
    if (block !== null) {
      // blocked: buying now would have been cut by the cap – the row has no buy button, it says why
      assert.ok(until + days * DAY > t + cap * DAY, `blocked only when days would be cut (${(until - t) / DAY} days left)`);
      assert.equal(block.reason, 'boost');
      assert.equal(block.until, p.boostUntil - (cap - days) * DAY, 'it says from when again');
      assert.ok(!row.includes('data-product=') && row.includes(`Höchstens ${cap} Tage im Voraus`), row);
      continue;
    }
    assert.ok(row.includes('data-product="booster7"'), 'sellable: the price button');
    assert.ok(until + days * DAY <= t + cap * DAY, 'every sold purchase fits whole');
    const r = applyPurchase(p, 'booster7', t, { tx: 'boost-' + h });
    assert.ok(r.ok && r.changed);
    assert.equal(p.boostUntil, until + days * DAY, `purchase ${++sold}: exactly ${days} days more`);
  }
  assert.ok(sold >= 8 + 8, `${sold} boosters sold over 120 days`);
  // at the first moment it may be sold again, all its days fit; a millisecond before, it is blocked
  const q = defaultProfile(NOW);
  for (let i = 0; i < cap / days; i++) applyPurchase(q, 'booster7', NOW, { tx: 'q' + i });
  assert.equal(q.boostUntil, NOW + cap * DAY, '8 at once: 56 days');
  const again = productBlock(q, 'booster7', NOW).until;
  assert.ok(productBlock(q, 'booster7', again - 1) !== null && productBlock(q, 'booster7', again) === null);
  applyPurchase(q, 'booster7', again, { tx: 'q-again' });
  assert.equal(q.boostUntil, NOW + cap * DAY + days * DAY, 'the next one adds all 7 days');
});

test('6. credit packs: each purchase credits exactly its amount once per token – never twice, never without a token', () => {
  const packs = Object.keys(CONFIG.products).filter((id) => CONFIG.products[id].type === 'consumable' && CONFIG.products[id].grants.credits > 0);
  assert.deepEqual(packs, ['credits5k', 'credits15k', 'credits35k']);
  for (const id of packs) {
    const amount = CONFIG.products[id].grants.credits;
    assert.equal(numbers(CONFIG.products[id].name)[0], amount, `${id}: the name says ${amount}`);
    const p = defaultProfile(NOW);
    p.credits = 1234;
    const r1 = applyPurchase(p, id, NOW, { tx: 'tok-1' });
    assert.ok(r1.ok && r1.changed && p.credits === 1234 + amount, `${id}: +${amount}`);
    const again = applyPurchase(p, id, NOW, { tx: 'tok-1' }); // Play redelivers the same purchase
    assert.ok(again.ok && !again.changed && p.credits === 1234 + amount, `${id}: the same token never twice`);
    assert.equal(applyPurchase(p, id, NOW).ok, false, 'no token: nothing');
    assert.equal(p.credits, 1234 + amount);
    applyPurchase(p, id, NOW, { tx: 'tok-2' }); // a second purchase
    assert.equal(p.credits, 1234 + 2 * amount, `${id}: a new purchase credits again`);
  }
});

test('6. starter pack, bundle and real-money skins: granted once – bought, restored or bundled', () => {
  const S = CONFIG.products.starter.grants;
  for (const id of ['starter', 'bundle']) assert.equal(numbers(CONFIG.products[id].desc)[0], S.credits, `${id}: the text says ${S.credits} credits`);
  // the starter pack alone, then again (restore), then the bundle on top: its credits and the skin once
  {
    const p = defaultProfile(NOW);
    const r = applyPurchase(p, 'starter', NOW);
    assert.ok(r.changed && p.credits === S.credits && p.cosmetics.owned.includes(S.skin) && p.cosmetics.selected === S.skin);
    assert.equal(applyPurchase(p, 'starter', NOW, { restored: true }).changed, false);
    const b = applyPurchase(p, 'bundle', NOW);
    assert.ok(b.ok && b.changed && p.purchases.noads === true, 'the bundle still brings Werbefrei');
    assert.equal(p.credits, S.credits, 'no second helping of credits');
    assert.equal(shopModel(p, undefined, NOW).premium.find((e) => e.id === 'bundle'), undefined, 'the bundle is not offered once a part is owned');
  }
  // the bundle first: both parts once; the starter pack afterwards adds nothing
  {
    const p = defaultProfile(NOW);
    applyPurchase(p, 'bundle', NOW);
    assert.ok(p.purchases.noads && p.purchases.starter && p.credits === S.credits);
    assert.equal(applyPurchase(p, 'bundle', NOW, { restored: true }).changed, false);
    assert.equal(applyPurchase(p, 'starter', NOW).changed, false);
    assert.equal(p.credits, S.credits);
    const starter = shopModel(p, undefined, NOW).premium.find((e) => e.id === 'starter');
    assert.ok(starter.owned, 'GEKAUFT – no second purchase');
  }
  // the skins: owned and worn once, a restore or repeat adds nothing (no duplicate credits either)
  for (const id of ['skinghost', 'skinsolar']) {
    const skin = CONFIG.products[id].grants.skin;
    const p = defaultProfile(NOW);
    const r = applyPurchase(p, id, NOW);
    assert.ok(r.changed && p.cosmetics.owned.includes(skin) && p.cosmetics.selected === skin, id);
    const credits = p.credits;
    const owned = p.cosmetics.owned.length;
    assert.equal(applyPurchase(p, id, NOW, { restored: true }).changed, false);
    assert.equal(p.cosmetics.owned.length, owned);
    assert.equal(p.credits, credits);
    assert.ok(shopModel(p, undefined, NOW).premium.find((e) => e.id === id).owned, `${id}: GEKAUFT`);
  }
});
