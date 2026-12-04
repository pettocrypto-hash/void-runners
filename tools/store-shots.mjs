// Google Play graphics from the running dev server (node tools/serve.mjs 5173 first):
//   node tools/store-shots.mjs [--base http://localhost:5173] [--only 4,5,feature]  (file name prefixes)
//                              [--lang en]  (2.0: the English listing's pictures → store/screenshots-en/,
//                                            store/feature-1024x500-en.jpg; the scene behind it is shared)
//   ->  store/feature-1024x500.jpg              feature graphic (store/feature.html)
//       store/screenshots/<n>-<name>.jpg         phone screenshots, landscape 2880 × 1620 (720 × 405 at DPR 4:
//                                                 16:9 – the Play Console takes phone shots only in 16:9 / 9:16;
//                                                 2.1: landscape is the game's default, the listing shows only that)
// 2.0: the shots are the real game with a played save (tools/store-scenes.js, tests/fixtures/saves/late.json);
// 2.1: five pictures per language – a run at level 3, 15 and 30, each in another skin that cannot be bought
// (achievement skins), the menu and the collection book. No ranking picture any more (no local board needed).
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

const PHONE = ['--width', '720', '--height', '405', '--dpr', '4'];
const scene = (name) => ['--setup', `(async()=>{await import('/tools/store-scenes.js');return await storeScenes.${name}();})()`, '--setup-at', '1'];
const SHOTS = [
  // 2.1 (the user's wish of 04.12.2026): landscape only. Three runs at level 3, 15 and 30 – another zone, runner
  // and skin each time, and only skins that cannot be bought (achievement skins) – then the menu and the collection
  // book. Nothing with purchases.
  { file: '1-level-3-neon-distrikt.jpg', url: '/?bot=1&land=1&seed=store-l3', args: [...PHONE, ...scene('level3')], seconds: 0.05 },
  { file: '2-level-15-synth-wueste.jpg', url: '/?bot=1&land=1&seed=store-l15', args: [...PHONE, ...scene('level15')], seconds: 0.05 },
  { file: '3-level-30-ion-sturm.jpg', url: '/?bot=1&land=1&seed=store-l30', args: [...PHONE, ...scene('level30')], seconds: 0.05 },
  { file: '4-menue.jpg', url: '/?land=1&seed=store-menu', args: [...PHONE, ...scene('menu')], seconds: 0.05 },
  { file: '5-sammelbuch.jpg', url: '/?land=1&seed=store-book', args: [...PHONE, ...scene('collection')], seconds: 0.05 },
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
  // (2.1: a scene that never found its picture – 'timeout', 'no …' – is a failure, not a shot of something else)
  const staged = report ? report.setupResult : null;
  const missed = staged === 'timeout' || (typeof staged === 'string' && staged.startsWith('no '));
  if (!shot || missed || (report.errors && report.errors.length)) {
    console.error(`${s.file}: failed`, missed ? staged : report ? report.errors : r.stderr || r.stdout);
    process.exitCode = 1;
    continue;
  }
  const dest = join(s.dir || shotsDir, s.file);
  copyFileSync(shot, dest);
  rmSync(tmp, { recursive: true, force: true });
  console.log(dest.slice(root.length + 1));
}
