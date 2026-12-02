// Google Play graphics from the running dev server (node tools/serve.mjs 5173 first):
//   node tools/store-shots.mjs [--base http://localhost:5173] [--only 4,5,feature]  (file name prefixes)
//                              [--lang en]  (2.0: the English listing's pictures → store/screenshots-en/,
//                                            store/feature-1024x500-en.jpg; the scene behind it is shared)
//   ->  store/feature-1024x500.jpg              feature graphic (store/feature.html)
//       store/screenshots/<n>-<name>.jpg         phone screenshots, portrait 1620 × 2880 (405 × 720 at DPR 4:
//                                                 9:16 – the Play Console takes phone shots only in 16:9 / 9:16)
// 2.0: the shots are the real game with a played save (tools/store-scenes.js, tests/fixtures/saves/late.json);
// the ranking shot needs the local board with sample players: node tools/lb-dev-server.mjs 8787 --seed 120
// JPEG on purpose: Play takes JPEG or 24-bit PNG without alpha. Every shot is one headless run of
// tools/browser-check.mjs (throw-away profile): the real game with the bot for the run, the UI preview
// (dev/ui-preview.html, sample data) for the screens.

import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const i = process.argv.indexOf('--base');
const base = (i > 0 ? process.argv[i + 1] : 'http://localhost:5173').replace(/\/$/, '');
const outDir = join(root, 'store');
const li = process.argv.indexOf('--lang');
const SHOT_LANG = li > 0 && process.argv[li + 1] === 'en' ? 'en' : 'de';
const shotsDir = join(outDir, SHOT_LANG === 'en' ? 'screenshots-en' : 'screenshots');
mkdirSync(shotsDir, { recursive: true });

const PHONE = ['--width', '405', '--height', '720', '--dpr', '4'];
const scene = (name) => ['--setup', `(async()=>{await import('/tools/store-scenes.js');return await storeScenes.${name}();})()`, '--setup-at', '1'];
const SHOTS = [
  // the game only (no shop, pass or offers – nothing that leads to a purchase), every zone once, each with
  // its own boss and skin, plus the online leaderboard and the collection book
  { file: '1-ion-sturm.jpg', url: '/?bot=1&seed=store-tempest', args: [...PHONE, ...scene('tempest')], seconds: 0.05 },
  { file: '2-synth-wueste.jpg', url: '/?bot=1&seed=store-horde', args: [...PHONE, ...scene('horde')], seconds: 0.05 },
  { file: '3-void-kern.jpg', url: '/?bot=1&seed=store-core', args: [...PHONE, ...scene('core')], seconds: 0.05 },
  { file: '4-neon-distrikt.jpg', url: '/?bot=1&seed=store-phalanx', args: [...PHONE, ...scene('phalanx')], seconds: 0.05 },
  { file: '5-rangliste.jpg', url: '/?lb=http://localhost:8787&seed=store-rank', args: [...PHONE, ...scene('ranking')], seconds: 0.05 },
  { file: '6-sammelbuch.jpg', url: '/?seed=store-book', args: [...PHONE, ...scene('collection')], seconds: 0.05 },
  // last: the feature graphic – the new icon and its own ION-STURM scene (not screenshot 1 again), no HUD
  { file: 'feature-scene.jpg', dir: outDir, url: '/?bot=1&seed=store-feature', args: ['--width', '360', '--height', '720', '--dpr', '2', ...scene('feature')], seconds: 0.05 },
  { file: 'feature-1024x500.jpg', dir: outDir, url: '/store/feature.html', args: ['--desktop', '--width', '1024', '--height', '500', '--dpr', '1'], seconds: 1.5 },
];

const j = process.argv.indexOf('--only');
const only = j > 0 ? process.argv[j + 1].split(',').filter(Boolean) : null;
for (const s of SHOTS.filter((x) => !only || only.some((o) => x.file.startsWith(o)))) {
  // 2.0: the listing's language – German even when this machine's browser speaks English
  if (s.url.startsWith('/?')) s.url += '&lang=' + SHOT_LANG;
  if (SHOT_LANG === 'en' && s.file === 'feature-scene.jpg') continue; // shared: no text in it
  if (SHOT_LANG === 'en' && s.file === 'feature-1024x500.jpg') {
    s.file = 'feature-1024x500-en.jpg';
    s.url = '/store/feature.html?lang=en';
  }
  const tmp = join(tmpdir(), 'vr-store-' + s.file.replace(/\W/g, '_'));
  rmSync(tmp, { recursive: true, force: true });
  const args = [
    join(root, 'tools', 'browser-check.mjs'),
    '--url',
    base + s.url,
    ...s.args,
    '--seconds',
    String(s.seconds),
    '--shots',
    '1',
    '--shot-format',
    'jpeg',
    '--shot-quality',
    '95',
    '--eval',
    '1',
    '--out',
    tmp,
  ];
  const r = spawnSync(process.execPath, args, { encoding: 'utf8' });
  let report = null;
  try {
    report = JSON.parse(r.stdout);
  } catch {
    report = null;
  }
  const shot = report && Array.isArray(report.screenshots) ? report.screenshots[0] : null;
  if (!shot || (report.errors && report.errors.length)) {
    console.error(`${s.file}: failed`, report ? report.errors : r.stderr || r.stdout);
    process.exitCode = 1;
    continue;
  }
  const dest = join(s.dir || shotsDir, s.file);
  copyFileSync(shot, dest);
  rmSync(tmp, { recursive: true, force: true });
  console.log(dest.slice(root.length + 1));
}
