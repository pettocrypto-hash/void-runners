// Child process of tests/snapshot.test.mjs: a fresh module instance (like an Android WebView after
// the process was killed) restores a snapshot from stdin, replays the recorded actions and writes
// the digests to stdout. stdin: { snap (JSON text), actions (encodeActions), n }.
import { decodeActions, replay } from './snapshot-drive.mjs';

let input = '';
process.stdin.setEncoding('utf8');
for await (const chunk of process.stdin) input += chunk;
const job = JSON.parse(input);
const sim = await import(new URL('../src/game/index.js', import.meta.url).href);
const data = JSON.parse(job.snap);
const world = sim.restoreWorld(data);
if (world === null) {
  process.stdout.write(JSON.stringify({ error: 'restoreWorld returned null' }));
} else {
  const start = sim.worldDigest(world);
  const digests = replay(sim, world, decodeActions(job.actions), job.n);
  process.stdout.write(JSON.stringify({ start, digests, state: world.state, time: world.time }));
}
