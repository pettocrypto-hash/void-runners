// Google Play graphics from the running dev server (node tools/serve.mjs 5173 first):
//   node tools/store-shots.mjs [--base http://localhost:5173]
//   ->  store/feature-1024x500.jpg              feature graphic (store/feature.html)
//       store/screenshots/<n>-<name>.jpg         phone screenshots, portrait 1080 × 1920 (360 × 640 at DPR 3)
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
const shotsDir = join(outDir, 'screenshots');
mkdirSync(shotsDir, { recursive: true });

const PHONE = ['--width', '360', '--height', '640', '--dpr', '3'];
const SHOTS = [
  { file: 'feature-1024x500.jpg', dir: outDir, url: '/store/feature.html', args: ['--desktop', '--width', '1024', '--height', '500', '--dpr', '1'], seconds: 1 },
  // the bot plays until the field is busy, then the shot comes 80 ms after a frame without any screen open
  {
    file: '1-run.jpg',
    url: '/?bot=1&seed=store',
    args: [
      ...PHONE,
      '--setup',
      "(async()=>{const w=(ms)=>new Promise((r)=>setTimeout(r,ms));for(let i=0;i<1100;i++){const r=window.__vr&&window.__vr.report();if(r&&r.time>80&&r.enemies>=35&&r.phase==='play'&&!r.overlay&&!r.popup)return r.enemies;await w(100);}return 'timeout';})()",
    ],
    seconds: 0.08,
  },
  { file: '2-levelup.jpg', url: '/dev/ui-preview.html?screen=levelup', args: PHONE, seconds: 2 },
  { file: '3-evolution.jpg', url: '/dev/ui-preview.html?screen=evolution', args: PHONE, seconds: 1.2 },
  { file: '4-menu.jpg', url: '/dev/ui-preview.html?screen=menu', args: PHONE, seconds: 2 },
  { file: '5-pass.jpg', url: '/dev/ui-preview.html?screen=pass', args: PHONE, seconds: 2 },
  { file: '6-shop.jpg', url: '/dev/ui-preview.html?screen=shop', args: PHONE, seconds: 2 },
];

for (const s of SHOTS) {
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
    '92',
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
