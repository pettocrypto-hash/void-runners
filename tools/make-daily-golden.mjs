// Records daily runs of one game version as a test fixture (tests/fixtures/daily-golden-<version>.json): seed,
// options, every input and every decision, and the run summary that came out. tests/balance-2.1.test.mjs replays
// them on the current code – the daily is coupled to the server (older versions post to the same daily boards,
// worker MIN_VERSION), so the same seed and inputs must give the same run whatever a later version changes.
// The inputs come from that version's own bot (0.2-s reaction, abilities on), quantised to 1/64 so the fixture
// stays small; the replay needs no bot, so a later change to src/game/bot.js cannot break it.
//
// Usage (Git Bash, repo root; the old tree lands next to the repo, not in it):
//   mkdir -p ../vr-old && git archive d93c3a8 src | tar -x -C ../vr-old
//   node tools/make-daily-golden.mjs ../vr-old 2.0.4
// Not shipped (tools/ is outside the service worker).
import { pathToFileURL, fileURLToPath } from 'node:url';
import { join, resolve } from 'node:path';
import { writeFileSync } from 'node:fs';

const [treeArg, version] = process.argv.slice(2);
if (!treeArg || !version) {
  console.error('usage: node tools/make-daily-golden.mjs <tree with src/> <version label, e.g. 2.0.4>');
  process.exit(1);
}
const tree = resolve(treeArg);
const G = await import(pathToFileURL(join(tree, 'src/game/index.js')).href);
const { CONFIG } = await import(pathToFileURL(join(tree, 'src/config.js')).href);

const DT = 1 / 60;
const EVERY = 12; // the bot re-decides every 0.2 s
const SCALE = 64; // inputs are stored as whole 64ths
const CAP = 900;
const RUNNERS = ['vex', 'nova', 'krait', 'vex'];

function record(opts) {
  const w = G.createWorld({ ...opts });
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
  let pick = null;
  for (let k = 0; k < 12; k++) {
    const r = record({ seed: `daily-golden-${z}-${k}`, characterId: RUNNERS[z % RUNNERS.length], zoneIndex: z, daily: true, view: { w: 400, h: 866 } });
    if (!pick || (r.reachedZoneBoss && !pick.reachedZoneBoss) || (r.bossKilled && !pick.bossKilled)) pick = r;
    if (pick.bossKilled) break;
  }
  runs.push(pick);
  const s = pick.summary;
  console.log(`zone ${z + 1} ${pick.opts.characterId} ${pick.opts.seed}: ${s.outcome} at ${Math.round(s.time)} s, ${s.kills} kills, level ${s.level}, mini-bosses ${s.miniBossKills}, zone boss ${pick.bossKilled ? 'beaten' : pick.reachedZoneBoss ? 'met' : 'not met'}, ${pick.frames} frames, ${pick.abilities.length} ability presses`);
}

const out = fileURLToPath(new URL(`../tests/fixtures/daily-golden-${version}.json`, import.meta.url));
const body = {
  from: version,
  madeWith: 'tools/make-daily-golden.mjs',
  note: 'Daily runs recorded with this game version: options, inputs (whole 64ths per 12 frames), ability presses [frame, id], level-up and portal decisions, and the summary. Replayed by tests/balance-2.1.test.mjs.',
  runs,
};
// one run per line keeps the file diffable without pretty-printing 10.000 numbers
writeFileSync(out, `{\n"from": ${JSON.stringify(body.from)},\n"madeWith": ${JSON.stringify(body.madeWith)},\n"note": ${JSON.stringify(body.note)},\n"runs": [\n${runs.map((r) => JSON.stringify(r)).join(',\n')}\n]\n}\n`);
console.log(`wrote ${out}`);
