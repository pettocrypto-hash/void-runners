// 2.1: the heat cap of a zone. User feedback 04.12.2026 (phone, DEV build): „da könnte man theoretisch auch erstmal
// in Zone 1 alle Heats voll machen, was das Spiel irgendwie kaputt macht“, and nobody should farm zone 1 for credits.
// Until 2.0.4 heat was one value for every zone: ten extractions in zone 1 gave heat 10 and with it the highest pay
// in the easiest zone – or a first visit to a new zone at heat 10. Now a zone carries only so much heat
// (CONFIG.zones[i].heatMax = 3 / 5 / 7 / 10): a run plays at most at its zone's cap, an extraction raises heat only
// up to it, and a save keeps the heat it has.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/config.js';
import * as G from '../src/game/index.js';
import { draftMissions } from '../src/meta/missions.js';
import { defaultProfile, normalizeProfile } from '../src/meta/profile.js';
import { applyRunResult, heatBossText, heatCapText, nextHeat, runHeat } from '../src/meta/progression.js';
import { selectZone, zoneHeatMax } from '../src/meta/shop.js';
import { menuModel, portalModel } from '../src/meta/views.js';

const NOW = Date.UTC(2026, 11, 9, 12);
const CAPS = [3, 5, 7, 10];
const near = (a, b, msg, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${msg}: ${a}, want ${b}`);
// 2.1.3: the zone boss has fallen in these runs (an extraction before it leaves heat as it is – its own test below)
const world = (z, heat, o = {}) => Object.assign(G.createWorld({ seed: 'cap', zoneIndex: z, heat, ...o }), { bossKilled: true });

/** A fresh profile with `zones` zones unlocked and that heat. */
function profileAt(heat, zones = 1) {
  const p = normalizeProfile(defaultProfile(NOW), { now: NOW });
  p.zonesUnlocked = zones;
  p.heat = heat;
  p.bestHeat = Math.max(p.bestHeat, heat);
  return p;
}

let runNo = 0;
/** The summary of a run in zone `z`, started with the profile's heat (the simulation caps it). */
function summaryOf(p, z, outcome, over = {}) {
  const w = world(z, p.heat, over.daily ? { daily: true } : {});
  return {
    runId: 'cap-' + ++runNo,
    outcome,
    time: 150,
    kills: 200,
    level: 9,
    credits: 100,
    creditsKept: outcome === 'extracted' ? 100 : 30,
    retention: 0.3,
    heat: w.heat,
    bestCombo: 10,
    damageDealt: 5000,
    zoneIndex: z,
    characterId: 'vex',
    seed: 'cap',
    daily: over.daily === true,
    weapons: [{ id: 'plasma', level: 3, evolved: false, damage: 5000 }],
    passives: {},
    evolutions: [],
    enemyKills: { glitch: 200 },
    miniBossKills: 0,
    bossKilled: true,
    zoneCleared: true,
    chestsOpened: 0,
    revivesUsed: 0,
    abandoned: false,
    deathContext: null,
    ...over,
  };
}
const book = (p, z, outcome, over) => applyRunResult(p, summaryOf(p, z, outcome, over), { now: NOW });
const capNotes = (reward) => reward.notes.filter((n) => n && n.icon === 'heat').map((n) => n.text);

test('heat cap: 3 / 5 / 7 / 10 – rising with the zone, the last zone carries all of it', () => {
  assert.deepEqual(CONFIG.zones.map((z) => z.heatMax), CAPS);
  assert.deepEqual(CONFIG.zones.map((_, i) => zoneHeatMax(i)), CAPS);
  for (let i = 1; i < CAPS.length; i++) assert.ok(zoneHeatMax(i) > zoneHeatMax(i - 1), CONFIG.zones[i].name + ' carries more heat than the zone before');
  assert.equal(zoneHeatMax(CONFIG.zones.length - 1), CONFIG.heat.max, 'the last zone carries heat.max');
  // no zone, an unknown zone: only heat.max counts
  // review 2.1: an odd zone index means the zone the simulation would play (createWorld clamps it), never „no cap“
  const played = (z) => Math.max(0, Math.min(CONFIG.zones.length - 1, z | 0));
  for (const z of [undefined, null, -1, 4, 99, 1.5, '1', NaN]) assert.equal(zoneHeatMax(z), CAPS[played(z)], String(z));
  // a zone without a cap carries heat.max; a cap above heat.max counts as heat.max
  const keep = CONFIG.zones[0].heatMax;
  try {
    delete CONFIG.zones[0].heatMax;
    assert.equal(zoneHeatMax(0), CONFIG.heat.max);
    assert.equal(world(0, 9).heat, 9);
    CONFIG.zones[0].heatMax = 99;
    assert.equal(zoneHeatMax(0), CONFIG.heat.max);
    assert.equal(world(0, 10).heat, CONFIG.heat.max);
    assert.equal(world(0, 50).heat, CONFIG.heat.max, 'the simulation never plays above heat.max');
  } finally {
    CONFIG.zones[0].heatMax = keep;
  }
});

test('heat cap: a run plays at most at its zone cap – simulation and meta layer agree for every zone and heat', () => {
  // review 2.1: also for what a broken save or summary may hold – the two layers are one rule
  for (const z of [-1, 0.5, null, undefined, '1', 2, 99, NaN]) {
    for (const heat of [2.5, 7.9, Infinity, -Infinity, -1, NaN, '6', null, undefined, 8]) {
      const w = G.createWorld({ seed: 'odd', zoneIndex: z, heat });
      assert.equal(w.heat, runHeat(heat, z, false), `zone ${String(z)}, heat ${String(heat)}`);
      assert.ok(Number.isInteger(w.heat) && w.heat >= 0 && w.heat <= CAPS[w.zoneIndex], `zone ${String(z)}, heat ${String(heat)}: ${w.heat}`);
    }
    // an extraction booked for such a zone never lifts heat past the cap of the zone that was played
    assert.equal(nextHeat(8, 'extracted', false, z), 8 > CAPS[Math.max(0, Math.min(CONFIG.zones.length - 1, z | 0))] ? 8 : 9, `zone ${String(z)}`);
  }
  for (let z = 0; z < CONFIG.zones.length; z++) {
    for (let heat = 0; heat <= CONFIG.heat.max; heat++) {
      const want = Math.min(heat, CAPS[z]);
      const w = world(z, heat);
      assert.equal(w.heat, want, `${CONFIG.zones[z].name}, heat ${heat}`);
      assert.equal(runHeat(heat, z, false), want, `${CONFIG.zones[z].name}, heat ${heat}: runHeat`);
      // the whole world is the one of the capped heat – enemies, bosses, credits
      assert.deepEqual(w.mods, world(z, want).mods, `${CONFIG.zones[z].name}, heat ${heat}: mods`);
      assert.equal(G.getRunSummary(w).heat, want, 'the summary carries the heat the run played at');
    }
    // the daily plays at heat 0 as ever
    assert.equal(world(z, 10, { daily: true }).heat, 0);
    assert.equal(runHeat(10, z, true), 0);
  }
  // what it means for the pay: zone 1 with a profile at heat 10 pays × 1,45 (heat 3), not × 2,5
  near(world(0, 10).mods.credits, 1 + 3 * CONFIG.heat.credits, 'zone 1 at heat 10');
  near(world(0, 10).mods.spawn, 1 + 3 * CONFIG.heat.spawnRate, 'zone 1 at heat 10: spawns');
});

test('heat cap: an extraction raises heat only up to the zone cap, a death lowers it, above the cap nothing moves', () => {
  for (let z = 0; z < CONFIG.zones.length; z++) {
    const cap = CAPS[z];
    for (let h = 0; h <= CONFIG.heat.max; h++) {
      const up = nextHeat(h, 'extracted', false, z);
      const down = nextHeat(h, 'dead', false, z);
      const at = `${CONFIG.zones[z].name}, heat ${h}`;
      if (h > cap) {
        assert.equal(up, h, at + ': an extraction above the cap changes nothing');
        assert.equal(down, h, at + ': a death above the cap changes nothing (the run did not play at that heat)');
      } else {
        assert.equal(up, Math.min(cap, h + 1), at + ': extraction');
        assert.equal(down, Math.max(0, h - 1), at + ': death');
      }
      assert.equal(nextHeat(h, 'extracted', true, z), h, at + ': the daily keeps heat');
      assert.equal(nextHeat(h, 'dead', true, z), h, at + ': the daily keeps heat');
    }
  }
  // 2.1 review: without a zone it is the zone the simulation plays then – zone 1 (it used to mean „no cap“)
  assert.equal(nextHeat(2, 'extracted', false), 3);
  assert.equal(nextHeat(3, 'extracted', false), 3);
  assert.equal(nextHeat(10, 'extracted', false), 10);
  assert.equal(nextHeat(4, 'dead', false), 4);
  assert.equal(nextHeat(3, 'dead', false), 2);
});

test('heat cap: heat can no longer be filled up in zone 1 – it takes the next zone', () => {
  const p = profileAt(0, 1);
  const seen = [];
  for (let i = 0; i < 12; i++) {
    const r = book(p, 0, 'extracted');
    seen.push(p.heat);
    assert.equal(r.heatCap, 3);
    assert.equal(r.heatAfter, p.heat);
    // only an extraction the cap held back explains itself
    assert.equal(capNotes(r).length, r.heatBefore >= 3 ? 1 : 0, 'run ' + (i + 1));
  }
  assert.deepEqual(seen, [1, 2, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3], 'twelve extractions in zone 1');
  assert.equal(p.bestHeat, 3);
  assert.match(capNotes(book(p, 0, 'extracted'))[0], /Heat 3 ist hier das Maximum.*SYNTH-WÜSTE/);
  // a death at the cap lowers heat as ever, and the way back up is open
  assert.equal(book(p, 0, 'dead').heatAfter, 2);
  assert.equal(book(p, 0, 'extracted').heatAfter, 3);

  // zone 2 carries heat 5, zone 3 heat 7, zone 4 all ten
  for (const [z, top] of [[1, 5], [2, 7], [3, 10]]) {
    p.zonesUnlocked = z + 1;
    for (let i = 0; i < 6; i++) book(p, z, 'extracted');
    assert.equal(p.heat, top, CONFIG.zones[z].name);
    assert.equal(p.bestHeat, top);
  }
  // at heat.max there is nothing to explain
  assert.deepEqual(capNotes(book(p, 3, 'extracted')), []);
  assert.equal(p.heat, 10);
});

test('heat cap: a profile above a zone cap keeps its heat there – a save loses nothing', () => {
  // a 2.0.4 save: heat 10 from zone 1 alone
  const p = profileAt(10, 1);
  const before = JSON.parse(JSON.stringify(p));
  const again = normalizeProfile(JSON.parse(JSON.stringify(p)), { now: NOW });
  assert.equal(again.heat, 10, 'loading never lowers heat');
  assert.equal(again.bestHeat, 10);
  assert.equal(again.zonesUnlocked, 1);

  const s = summaryOf(p, 0, 'extracted');
  assert.equal(s.heat, 3, 'the run itself played at the cap');
  const r = applyRunResult(p, s, { now: NOW });
  assert.equal(r.heatBefore, 10);
  assert.equal(r.heatAfter, 10);
  assert.equal(p.heat, 10);
  assert.match(capNotes(r)[0], /höchstens Heat 3.*Heat 10 bleibt/);
  // the zone records what was played, not what the profile carries
  assert.equal(p.zoneBest[0].extractHeat, 3);
  const d = book(p, 0, 'dead');
  assert.equal(d.heatAfter, 10, 'a death in a capped run costs no heat');
  // review 2.1: the results show „HEAT 3“ and „Heat bleibt 10“ – without the reason that read like a bug
  assert.match(capNotes(d)[0], /höchstens Heat 3.*Heat 10 bleibt/, 'a death above the cap says why heat stays');
  // a death at or below the cap costs heat as ever and explains nothing
  for (const h of [0, 2, 3]) {
    const low = book(profileAt(h, 1), 0, 'dead');
    assert.equal(low.heatAfter, Math.max(0, h - 1));
    assert.deepEqual(capNotes(low), [], 'heat ' + h);
  }
  assert.equal(p.bestHeat, before.bestHeat);

  // with every zone open the same profile plays zone 4 at its own heat again
  p.zonesUnlocked = 4;
  assert.equal(summaryOf(p, 3, 'dead').heat, 10);
  assert.equal(book(p, 3, 'dead').heatAfter, 9);
  // the daily never touches heat and names no cap
  const daily = book(p, 0, 'extracted', { daily: true });
  assert.equal(daily.heatAfter, 9);
  assert.equal(daily.heatCap, null);
  assert.deepEqual(capNotes(daily), []);
});

test('heat cap: the text that explains it', () => {
  assert.equal(heatCapText(2, 0), null, 'below the cap an extraction raises heat');
  assert.equal(heatCapText(3, 0), 'Heat 3 ist hier das Maximum – mehr Heat gibt es in SYNTH-WÜSTE');
  assert.equal(heatCapText(8, 0), 'Diese Zone läuft mit höchstens Heat 3 – dein Heat 8 bleibt');
  assert.equal(heatCapText(5, 1), 'Heat 5 ist hier das Maximum – mehr Heat gibt es in ' + CONFIG.zones[2].name);
  assert.equal(heatCapText(10, 3), null, 'heat.max needs no explanation');
  for (const z of [undefined, -1, 4]) assert.equal(heatCapText(10, z), null);
});

test('heat cap: „Extrahiere bei Heat n“ is only drawn as far as the unlocked zones carry', () => {
  const def = CONFIG.missions.pool.find((m) => m.id === 'heat');
  assert.deepEqual(def.n, [2, 4], 'the heat mission asks for heat 2 or 4');
  const tiers = (p) => {
    const seen = new Set();
    for (let d = 1; d <= 28; d++) {
      for (const m of draftMissions(p, '2027-02-' + String(d).padStart(2, '0'))) if (m.id === 'heat') seen.add(m.tier);
    }
    return [...seen].sort();
  };
  // zone 1 alone carries heat 3: „Heat 4" cannot be done, so it is never drawn – „Heat 2" still is
  assert.deepEqual(tiers(profileAt(3, 1)), [0], 'heat 3, zone 1 only');
  assert.deepEqual(tiers(profileAt(10, 1)), [0], 'a 2.0.4 save at heat 10 with zone 1 only');
  // with zone 2 open, heat 4 is one extraction away
  assert.deepEqual(tiers(profileAt(3, 2)), [0, 1], 'heat 3, zone 2 open');
  // as before: one extraction away, never three
  assert.deepEqual(tiers(profileAt(1, 4)), [0], 'heat 1');
  assert.deepEqual(tiers(profileAt(0, 4)), [], 'heat 0 has no heat mission (bestHeat 0)');
});

test('heat cap: menu and portal show the heat of the next run, the cap and what an extraction does', () => {
  const p = profileAt(8, 4);
  selectZone(p, 0);
  let m = menuModel(p, NOW);
  assert.equal(m.heat, 8, "the profile's heat");
  assert.equal(m.runHeat, 3, 'the next run in zone 1');
  assert.equal(m.heatCap, 3);
  assert.equal(m.heatCapText, 'Diese Zone läuft mit höchstens Heat 3 – dein Heat 8 bleibt');
  near(m.heatInfo.creditsMul, 1.15, 'the chip promises what the run pays'); // 2.1.3: +5 % per level (2.1.1: +3 %, 2.1.0: +10 %)
  assert.equal(m.heatInfo.enemiesPct, 45);
  assert.deepEqual(m.zones.map((z) => z.heatMax), CAPS, 'every tile names its cap');
  selectZone(p, 3);
  m = menuModel(p, NOW);
  assert.equal(m.runHeat, 8);
  assert.equal(m.heatCap, 10);
  assert.equal(m.heatCapText, null);
  near(m.heatInfo.creditsMul, 1 + 8 * CONFIG.heat.credits, 'zone 4 at heat 8');

  // portal: at the cap an extraction keeps heat and says where more is; a death still lowers it
  const q = profileAt(3, 2);
  let pm = portalModel(world(0, q.heat), q);
  assert.equal(pm.heat, 3);
  assert.equal(pm.heatAfterExtract, 3);
  assert.equal(pm.heatAfterDeath, 2);
  assert.equal(pm.heatStep, null);
  assert.equal(pm.capText, 'Heat 3 ist hier das Maximum – mehr Heat gibt es in SYNTH-WÜSTE');
  // the same profile in zone 2: the extraction raises heat, nothing to explain
  pm = portalModel(world(1, q.heat), q);
  assert.equal(pm.heatAfterExtract, 4);
  assert.equal(pm.capText, null);
  assert.ok(pm.heatStep && pm.heatStep.to === 4);
  // a profile above the cap: both ways keep its heat
  pm = portalModel(world(0, 8), profileAt(8, 4));
  assert.equal(pm.heat, 8);
  assert.equal(pm.heatAfterExtract, 8);
  assert.equal(pm.heatAfterDeath, 8);
  assert.match(pm.capText, /höchstens Heat 3/);
  // the daily: heat stays, no cap text
  pm = portalModel(world(0, 8, { daily: true }), profileAt(8, 4));
  assert.equal(pm.heatAfterExtract, pm.heat);
  assert.equal(pm.capText, null);
  // … whatever heat a daily world carries
  assert.equal(portalModel({ daily: true, heat: 3, zoneIndex: 0, credits: 10, time: 61 }, profileAt(3, 1)).capText, null);
});

test('heat (2.1.3): only an extraction after the zone boss raises heat – the first portal no longer fills it up', () => {
  assert.equal(CONFIG.heat.needBoss, true);
  // the rule itself
  assert.equal(nextHeat(1, 'extracted', false, 3, false), 1, 'before the boss: heat stays');
  assert.equal(nextHeat(1, 'extracted', false, 3, true), 2, 'after the boss: +1');
  assert.equal(nextHeat(2, 'dead', false, 3, false), 1, 'a death costs heat as ever');
  assert.equal(nextHeat(2, 'dead', false, 3, true), 1);
  assert.equal(nextHeat(4, 'extracted', true, 3, true), 4, 'the daily keeps heat');
  // booked runs: five early extractions in zone 4 move nothing and say why
  const p = profileAt(0, 4);
  for (let i = 0; i < 5; i++) {
    const r = book(p, 3, 'extracted', { bossKilled: false, zoneCleared: false });
    assert.equal(r.heatAfter, 0, 'run ' + (i + 1));
    assert.deepEqual(capNotes(r), ['Heat steigt erst, wenn du nach dem Zonen-Boss extrahierst']);
  }
  assert.equal(p.heat, 0);
  assert.equal(p.bestHeat, 0);
  const win = book(p, 3, 'extracted');
  assert.equal(win.heatAfter, 1);
  assert.deepEqual(capNotes(win), []);
  // a death before the boss still lowers it, without a note about the boss
  const d = book(p, 3, 'dead', { bossKilled: false, zoneCleared: false });
  assert.equal(d.heatAfter, 0);
  assert.deepEqual(capNotes(d), []);
  // at the zone's cap the cap explains itself (the boss would not help there)
  const c = profileAt(3, 2);
  assert.match(capNotes(book(c, 0, 'extracted', { bossKilled: false, zoneCleared: false }))[0], /ist hier das Maximum/);
  // the portal says before the decision what it will do
  const q = profileAt(2, 4);
  const early = G.createWorld({ seed: 'cap', zoneIndex: 3, heat: 2 });
  let pm = portalModel(early, q);
  assert.equal(pm.heatAfterExtract, 2);
  assert.equal(pm.heatStep, null);
  assert.equal(pm.capText, heatBossText(false));
  assert.equal(pm.heatAfterDeath, 1);
  early.bossKilled = true;
  pm = portalModel(early, q);
  assert.equal(pm.heatAfterExtract, 3);
  assert.equal(pm.capText, null);
  assert.equal(heatBossText(true), null);
  // the simulation reports the boss in the run's summary
  assert.equal(G.getRunSummary(G.createWorld({ seed: 'cap', zoneIndex: 0, heat: 0 })).zoneCleared, false);
});
