// Records normal runs (not the daily) of one game version as a test fixture (tests/fixtures/run-golden-<version>.json):
// every option createWorld got – the meta bonuses included, so the replay never recomputes them – every input and
// every decision, and the run summary that came out. tests/run-golden.test.mjs replays them on the current code.
// 2.2 relics (PLAN-2.2.md §2): a relic changes a run through world.rules; with no relic worn (world.rules null) a
// run must play exactly as before, random draws included – this is the proof for the normal run, as
// tools/make-daily-golden.mjs is for the daily.
// Four runs, one per zone, each at its zone's heat cap, portrait and landscape, from a mid-level profile (shop
// upgrades, an arsenal weapon, ability levels, one Phönix revive, two rerolls) that wears a different bonus skin
// per run: meta.mul with damage / max HP, meta.plus (crit), the cooldown factor after the clamp.
// The inputs come from that version's own bot (0.2-s reaction, abilities on), quantised to 1/64 so the fixture
// stays small; the replay needs no bot, so a later change to src/game/bot.js cannot break it.
//
// Usage (repo root; the old tree lives outside the repo, e.g. a copy of src/ taken before a change):
//   node tools/make-run-golden.mjs <tree with src/> 2.1.4
// Not shipped (tools/ is outside the service worker).
import { pathToFileURL, fileURLToPath } from 'node:url';
import { join, resolve } from 'node:path';
import { writeFileSync } from 'node:fs';

const [treeArg, version] = process.argv.slice(2);
if (!treeArg || !version) {
  console.error('usage: node tools/make-run-golden.mjs <tree with src/> <version label, e.g. 2.1.4>');
  process.exit(1);
}
const tree = resolve(treeArg);
const G = await import(pathToFileURL(join(tree, 'src/game/index.js')).href);
const { CONFIG } = await import(pathToFileURL(join(tree, 'src/config.js')).href);
const shop = await import(pathToFileURL(join(tree, 'src/meta/shop.js')).href);

const DT = 1 / 60;
const EVERY = 12; // the bot re-decides every 0.2 s
const SCALE = 64; // inputs are stored as whole 64ths
const CAP = 900;

// a mid-level profile (only what computeMetaBonuses reads)
const PROFILE = {
  upgrades: { hp: 3, damage: 3, speed: 2, cooldown: 3, magnet: 2, armor: 1, regen: 1, crit: 2, area: 2, xp: 2, credits: 2, luck: 2, retention: 2, reroll: 2, revive: 1, abilityCore: 2, lightningRod: 2, bossBreaker: 2 },
  overclock: 0,
  weapons: ['railgun'],
  abilities: { nova: 3, dash: 2, storm: 2 },
};
// per zone: runner, orientation, the worn skin (its bonus) and the abilities a profile at that point has not
// unlocked yet (CONFIG.abilities[id].unlockZone)
const PLAN = [
  { runner: 'vex', landscape: true, skin: 'neonghost', locked: ['dash', 'storm'] }, // mul: damage, max HP
  { runner: 'nova', landscape: false, skin: 'kraitmaster', locked: ['storm'] }, // plus: crit
  { runner: 'krait', landscape: true, skin: 'vexmaster', locked: [] }, // mul: cooldown (after the clamp)
  { runner: 'vex', landscape: false, skin: 'grandmaster', locked: [] }, // mul: damage, max HP, speed
];

function metaFor(skin) {
  const meta = shop.computeMetaBonuses({ ...PROFILE, cosmetics: { owned: [skin], selected: skin } });
  return JSON.parse(JSON.stringify(meta));
}

function record(opts) {
  const w = G.createWorld(JSON.parse(JSON.stringify(opts)));
  w.bot = { extractAt: 0, extractFinal: true, abilities: true };
  const held = { mx: 0, my: 0, ab: 0 };
  const input = { mx: 0, my: 0, ab: 0 };
  const moves = [];
  const abilities = [];
  const choices = [];
  const portals = [];
  let frame = 0;
  let guard = 0;
  let reachedZoneBoss = false;
  let bossKilled = false;
  while (w.time < CAP) {
    if (w.state === 'levelup') {
      if (++guard > 500) throw new Error('levelup loop');
      const idx = G.botChoose(w);
      choices.push(idx);
      G.applyChoice(w, idx);
      continue;
    }
    if (w.state === 'portal') {
      if (++guard > 500) throw new Error('portal loop');
      const pick = G.botPortal(w);
      portals.push(pick);
      G.chooseExtraction(w, pick);
      continue;
    }
    guard = 0;
    if (w.state !== 'playing') break;
    if (frame % EVERY === 0) {
      G.botInput(w, held);
      const qx = Math.round(held.mx * SCALE);
      const qy = Math.round(held.my * SCALE);
      moves.push([qx, qy]);
      input.mx = qx / SCALE;
      input.my = qy / SCALE;
    }
    input.ab = held.ab || 0;
    held.ab = 0; // an ability press is a single event
    if (input.ab) abilities.push([frame, input.ab]);
    frame++;
    G.stepWorld(w, DT, input);
    const ev = w.events;
    for (let i = 0; i < ev.count; i++) {
      const e = ev.items[i];
      if (e.type === 'spawnBoss' && e.a === 2) reachedZoneBoss = true;
      else if (e.type === 'kill' && e.a & 4) bossKilled = true;
    }
    ev.clear();
  }
  return {
    opts,
    dt: DT,
    every: EVERY,
    scale: SCALE,
    cap: CAP,
    frames: frame,
    reachedZoneBoss,
    bossKilled,
    moves,
    abilities,
    choices,
    portals,
    summary: JSON.parse(JSON.stringify(G.getRunSummary(w))),
  };
}

// one run per zone: the first seed whose run fights the zone boss (and beats it, if one of the first tries does)
const runs = [];
for (let z = 0; z < CONFIG.zones.length; z++) {
  const plan = PLAN[z % PLAN.length];
  const skin = CONFIG.cosmetics.skins[plan.skin];
  if (!skin || !skin.bonus) throw new Error(`skin ${plan.skin}: no bonus in this tree`);
  const meta = metaFor(plan.skin);
  let pick = null;
  for (let k = 0; k < 12; k++) {
    const r = record({
      seed: `run-golden-${z}-${k}`,
      runId: `run-golden-${z}-${k}`,
      characterId: plan.runner,
      zoneIndex: z,
      heat: CONFIG.zones[z].heatMax,
      daily: false,
      meta,
      view: plan.landscape ? { w: 866, h: 400 } : { w: 400, h: 866 },
      skin: { color: skin.color, trail: skin.trail },
      lockedAbilities: plan.locked,
      landscape: plan.landscape,
    });
    if (!pick || (r.reachedZoneBoss && !pick.reachedZoneBoss) || (r.bossKilled && !pick.bossKilled)) pick = r;
    if (pick.bossKilled) break;
  }
  runs.push(pick);
  const s = pick.summary;
  console.log(
    `zone ${z + 1} ${pick.opts.characterId} ${pick.opts.landscape ? 'landscape' : 'portrait'} heat ${s.heat} ${pick.opts.seed}: ${s.outcome} at ${Math.round(s.time)} s, ` +
      `${s.kills} kills, level ${s.level}, credits ${s.credits} (kept ${s.creditsKept}), mini-bosses ${s.miniBossKills}, ` +
      `zone boss ${pick.bossKilled ? 'beaten' : pick.reachedZoneBoss ? 'met' : 'not met'}, chests ${s.chestsOpened}, portals ${s.portalsOpened} (declined ${s.portalsDeclined}), ` +
      `revives ${s.revivesUsed}, ${pick.frames} frames, ${pick.abilities.length} ability presses, meta ${Object.keys(pick.opts.meta).join('/')}`,
  );
}

const out = fileURLToPath(new URL(`../tests/fixtures/run-golden-${version}.json`, import.meta.url));
const body = {
  from: version,
  madeWith: 'tools/make-run-golden.mjs',
  note: 'Normal runs (no relic) recorded with this game version: every createWorld option (meta included), inputs (whole 64ths per 12 frames), ability presses [frame, id], level-up and portal decisions, and the summary. Replayed by tests/run-golden.test.mjs.',
  runs,
};
// one run per line keeps the file diffable without pretty-printing 10.000 numbers
writeFileSync(out, `{\n"from": ${JSON.stringify(body.from)},\n"madeWith": ${JSON.stringify(body.madeWith)},\n"note": ${JSON.stringify(body.note)},\n"runs": [\n${runs.map((r) => JSON.stringify(r)).join(',\n')}\n]\n}\n`);
console.log(`wrote ${out}`);
