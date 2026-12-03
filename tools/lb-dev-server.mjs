// Local leaderboard server for development: runs backend/src/worker.js on Node with a SQLite database
// (tools/d1-sqlite.mjs) – no Cloudflare account needed. The game uses it on a dev host with
//   http://localhost:5173/?lb=http://localhost:8787
//   node tools/lb-dev-server.mjs [port=8787] [--db <file>] [--seed <n>]
//     --db    keep the data in a SQLite file (default: in memory, gone when the server stops)
//     --seed  n fake players with results (to look at a full list)
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { createD1, schemaSql } from './d1-sqlite.mjs';
import { handle } from '../backend/src/worker.js';
import { runScore } from '../src/meta/ranking.js';

const args = process.argv.slice(2);
const opt = { port: 8787, db: ':memory:', seed: 0 };
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--db') opt.db = args[++i];
  else if (args[i] === '--seed') opt.seed = Number(args[++i]) || 0;
  else if (/^\d+$/.test(args[i])) opt.port = Number(args[i]);
}
const schema = schemaSql(); // schema.sql and backend/migrations, as deployed
const env = { DB: createD1(schema, opt.db), ALLOWED_ORIGINS: '*', MIN_VERSION: '0.0.0' };

if (opt.seed > 0) {
  // many different names, so a full list (and the store screenshot) does not repeat the same few
  const names = ['Neon_Fox', 'VoidWalker', 'Krait_Main', 'Nova_Queen', 'Pixel_Pete', 'Storm_Eye', 'Glitch', 'Runner_77', 'Ion_Rider', 'Phalanx',
    'Synthkid', 'Laser_Lotte', 'ByteBandit', 'Mira_X', 'NightShift', 'Overclocked', 'Datenfuchs', 'Sternstaub', 'Kilo_Watt', 'Hexagon',
    'Pulsar', 'Retro_Rex', 'Zero_Lag', 'Funkenflug', 'Grid_Ghost', 'Lumen', 'Turbo_Tom', 'Circuit', 'Nebula_9', 'Aurora_K',
    'Kometa', 'Blitzbirne', 'Echo_One', 'Vektor', 'Plasma_Pia', 'Orbit', 'Quanta', 'Riftwalker', 'Static', 'Wellenreiter',
    'Chromatic', 'Nachtfalter', 'Dash_Dani', 'Ampere', 'Polygon', 'Shard', 'Volt_Vera', 'Mainframe', 'Prisma', 'Zenit',
    'Flux', 'Kernschmelze', 'Photon', 'Lichtjahr', 'Spark_Sam', 'Cyberkatze', 'Tempo', 'Neonherz', 'Raster', 'Sturmjaeger'];
  for (let i = 0; i < opt.seed; i++) {
    const key = randomBytes(32).toString('base64url');
    const name = (names[i % names.length] + (i >= names.length ? '_' + i : '')).slice(0, 16);
    const now = Date.now() - i * 60000;
    await handle(new Request('http://x/v1/players', { method: 'POST', headers: { 'CF-Connecting-IP': '10.1.' + i }, body: JSON.stringify({ key, name }) }), env, null, { now }); // one IP each (registration limit)
    const time = 120 + ((i * 37) % 480);
    const run = {
      runId: 'seed-' + i.toString(36).padStart(4, '0'), version: '2.0.0', endedAt: now, time, kills: Math.floor(time * (2 + (i % 5))),
      level: Math.floor(5 + time / 12), miniBossKills: Math.floor(time / 120), bossKilled: time >= 300 && i % 2 === 0, extracted: i % 3 === 0 && (time - 60) % 60 < 20,
      zoneIndex: i % 4, characterId: ['vex', 'nova', 'krait'][i % 3], heat: i % 6, daily: false, day: null, score: 0,
    };
    run.score = runScore(run);
    await handle(new Request('http://x/v1/scores', { method: 'POST', headers: { Authorization: 'Bearer ' + key, 'CF-Connecting-IP': '10.1.' + i }, body: JSON.stringify({ run }) }), env, null, { now }); // one network each (the daily results budget)
  }
}

createServer(async (req, res) => {
  try {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = chunks.length ? Buffer.concat(chunks) : undefined;
    const headers = new Headers();
    for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string') headers.set(k, v);
    headers.set('CF-Connecting-IP', req.socket.remoteAddress || 'local');
    const request = new Request(`http://localhost:${opt.port}${req.url}`, {
      method: req.method,
      headers,
      body: req.method === 'GET' || req.method === 'HEAD' ? undefined : body,
    });
    const r = await handle(request, env, null);
    res.writeHead(r.status, Object.fromEntries(r.headers.entries()));
    res.end(Buffer.from(await r.arrayBuffer()));
  } catch (err) {
    res.writeHead(500, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'dev-server', message: String(err && err.message) }));
  }
}).listen(opt.port, () => console.log(`leaderboard dev server: http://localhost:${opt.port}  (db ${opt.db}, ${opt.seed} seeded players)`));
