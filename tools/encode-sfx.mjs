// Encodes a short accent sample (a Suno "Sounds" one-shot) for services/audio.js: cut to length with
// a soft fade-out, peak-normalised to −1 dBFS, MP3 128 kbit/s, and registered in
// assets/music/tracks.json under "samples" (the game plays a sample instead of – or, for 'gameover',
// on top of – its synthesized sound; without the file the synth sound plays as before).
//   node tools/encode-sfx.mjs <input.wav|mp3> <name> [--start <s>] [--cut <s>] [--fade <s>]
//     name     levelup | evolve | victory | gameover (the ids services/audio.js knows, SAMPLE_OF)
//     --start  skip this much of the source (s)
//     --cut    keep this long after --start (s)
//     --fade   fade-out at the end of the kept part (s, default 0.4)
// Output: assets/music/fx-<name>.mp3 – in the music folder on purpose: the service worker keeps it
// like a song (cache-first per URL, ?v=<hash> from tracks.json), so the accent also plays offline
// once it was loaded. Needs ffmpeg on PATH (or FFMPEG=<path to ffmpeg>).
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const opt = { start: 0, cut: 0, fade: 0.4 };
const positional = [];
for (let i = 0; i < args.length; i++) {
  const k = args[i].startsWith('--') ? args[i].slice(2) : null;
  if (k !== null && k in opt) opt[k] = Number(args[++i]);
  else positional.push(args[i]);
}
const [input, name] = positional;
const NAMES = ['evolve', 'victory', 'gameover']; // 2.0.1: the level-up is synthetic again
if (!input || !NAMES.includes(name) || Object.values(opt).some((v) => !Number.isFinite(v) || v < 0) || (opt.cut > 0 && opt.fade >= opt.cut)) {
  console.error(`usage: node tools/encode-sfx.mjs <input.wav|mp3> <${NAMES.join('|')}> [--start <s>] [--cut <s>] [--fade <s>]`);
  process.exit(2);
}
if (!existsSync(input)) {
  console.error(`input not found: ${input}`);
  process.exit(2);
}
const FFMPEG = process.env.FFMPEG || 'ffmpeg';
const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const out = join(root, 'assets', 'music', `fx-${name}.mp3`);

const len = opt.cut > 0 ? opt.cut : null;
const chain = [
  `atrim=${opt.start}${len !== null ? ':' + (opt.start + len) : ''}`,
  'asetpts=PTS-STARTPTS',
  'silenceremove=start_periods=1:start_threshold=-60dB', // the sample starts with its first sound
  'afade=t=in:d=0.004',
];
if (len !== null) chain.push(`afade=t=out:st=${Math.max(0, len - opt.fade)}:d=${opt.fade}`);
const filter = chain.join(',');

// pass 1: peak of the cut sample
const probe = spawnSync(FFMPEG, ['-hide_banner', '-nostats', '-i', input, '-af', `${filter},volumedetect`, '-f', 'null', '-'], {
  encoding: 'utf8',
  maxBuffer: 16 * 1024 * 1024,
});
if (probe.error) throw probe.error;
const pk = /max_volume:\s*(-?[\d.]+) dB/.exec(probe.stderr || '');
if (probe.status !== 0 || !pk) {
  process.stderr.write(probe.stderr || '');
  console.error('peak measurement failed');
  process.exit(1);
}
const gain = -1 - parseFloat(pk[1]); // peak → −1 dBFS
execFileSync(
  FFMPEG,
  ['-y', '-hide_banner', '-loglevel', 'error', '-i', input, '-af', `${filter},volume=${gain.toFixed(2)}dB`, '-ar', '44100', '-ac', '2', '-codec:a', 'libmp3lame', '-b:a', '128k', '-map_metadata', '-1', out],
  { stdio: 'inherit' },
);
const dur = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', out], { encoding: 'utf8' }).stdout.trim();
console.log(`${out} (${Math.round(statSync(out).size / 1024)} KB, ${(+dur).toFixed(2)} s, gain ${gain.toFixed(1)} dB)`);

const listFile = join(root, 'assets', 'music', 'tracks.json');
const list = existsSync(listFile) ? JSON.parse(readFileSync(listFile, 'utf8')) : { tracks: [] };
const samples = list.samples && typeof list.samples === 'object' ? list.samples : {};
samples[name] = createHash('sha256').update(readFileSync(out)).digest('hex').slice(0, 10);
list.samples = Object.fromEntries(Object.keys(samples).sort().map((k) => [k, samples[k]]));
writeFileSync(listFile, JSON.stringify(list, null, 2) + '\n');
console.log(`assets/music/tracks.json samples: ${Object.entries(list.samples).map(([k, v]) => `${k}@${v}`).join(', ')}`);
