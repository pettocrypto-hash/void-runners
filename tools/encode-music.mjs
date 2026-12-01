// Encodes a music source (WAV/MP3 from Suno) into a web-friendly, loudness-normalised MP3 and
// registers it in assets/music/tracks.json (the game only loads tracks listed there and falls
// back to its procedural synth music otherwise).
//   node tools/encode-music.mjs <input file> <name> [--start <s>] [--gain <dB>] [--loop <start> <end>] [--cut <s>]
//     --start  where the track begins in game (seconds into the encoded file, e.g. to skip a long
//              intro so a boss track opens on its drop)
//     --gain   mix trim for this track in dB (e.g. -3 for a calmer menu)
//     --loop   the bar-accurate loop region in seconds of the ENCODED file (end − start ≥ 10): the
//              intro plays once, then the game loops start → end sample-accurately and never plays
//              the outro (services/audio.js). Without it the loop runs over the whole file. Measure
//              it on the encoded MP3 (beat-tracked; Suno songs drift 1–2.5 % in tempo, so one BPM is
//              not enough) and again after every re-encode – a new file never inherits the old values.
//     --cut    keep only the first <s> seconds of the source (before the silence trim), e.g. a short
//              mini-boss or portal song that ends a few seconds after its loop end: a shorter file
//              decodes to less memory (≈ 23 MB per minute of decoded stereo). Measure --loop on the
//              cut encoding (find-loop.mjs) – the loop must end before the cut's 1.5 s fade-out.
// Needs ffmpeg on PATH (or FFMPEG=<path to ffmpeg>).
// Silence is trimmed at both ends and the very end gets a short fade (the game loops the track,
// so an abrupt last chord would cut hard into the intro). Loudness is normalised in two passes:
// measure first, then apply one linear gain, so the song keeps its dynamics.
// tracks.json also stores a content hash per track; the game requests <name>.mp3?v=<hash>, so an
// installed PWA fetches a re-encoded song instead of keeping the cached old one.
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const flags = {};
const positional = [];
let loop;
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--start' || args[i] === '--gain' || args[i] === '--cut') flags[args[i].slice(2)] = Number(args[++i]);
  else if (args[i] === '--loop') loop = [Number(args[++i]), Number(args[++i])];
  else positional.push(args[i]);
}
const [input, name] = positional;
const loopBad = loop !== undefined && !(loop.every(Number.isFinite) && loop[0] >= 0 && loop[1] - loop[0] >= 10);
const cutBad = flags.cut !== undefined && !(flags.cut >= 15);
if (!input || !name || !/^[a-z0-9-]+$/.test(name) || Object.values(flags).some((v) => !Number.isFinite(v)) || loopBad || cutBad) {
  console.error(
    'usage: node tools/encode-music.mjs <input.wav|mp3> <name: menu|results|zone1…zone4|boss|boss4|mini|extract> [--start <s>] [--gain <dB>] [--loop <start> <end>] [--cut <s>]' +
      (cutBad ? '\n--cut needs seconds ≥ 15' : '') +
      (loopBad ? '\n--loop needs two numbers in seconds, start ≥ 0 and end − start ≥ 10' : ''),
  );
  process.exit(2);
}
if (!existsSync(input)) {
  console.error(`input not found: ${input}`);
  process.exit(2);
}

const FFMPEG = process.env.FFMPEG || 'ffmpeg';
const TARGET = 'I=-18:TP=-1.5:LRA=11';
const TRIM =
  (flags.cut !== undefined ? `atrim=0:${flags.cut},` : '') +
  'silenceremove=start_periods=1:start_threshold=-50dB,afade=t=in:d=0.02,areverse,' +
  'silenceremove=start_periods=1:start_threshold=-50dB,afade=t=in:d=1.5,areverse';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const outDir = join(root, 'assets', 'music');
mkdirSync(outDir, { recursive: true });
const out = join(outDir, `${name}.mp3`);

// pass 1: measure the trimmed track
const probe = spawnSync(
  FFMPEG,
  ['-hide_banner', '-nostats', '-i', input, '-af', `${TRIM},loudnorm=${TARGET}:print_format=json`, '-f', 'null', '-'],
  { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
);
if (probe.error) throw probe.error;
if (probe.status !== 0) {
  process.stderr.write(probe.stderr || '');
  process.exit(probe.status || 1);
}
const found = /\{[^{}]*"input_i"[^{}]*\}/.exec(probe.stderr || '');
const m = found ? JSON.parse(found[0]) : null;
if (!m || !Number.isFinite(parseFloat(m.input_i))) {
  console.error('loudness measurement failed (silent or unreadable file?)');
  process.exit(1);
}

// pass 2: one linear gain to the target (loudnorm falls back to dynamic mode only if the peaks
// would clip)
const norm =
  `loudnorm=${TARGET}:measured_I=${m.input_i}:measured_TP=${m.input_tp}:measured_LRA=${m.input_lra}` +
  `:measured_thresh=${m.input_thresh}:offset=${m.target_offset}:linear=true`;
execFileSync(
  FFMPEG,
  [
    '-y',
    '-hide_banner',
    '-loglevel', 'error',
    '-i', input,
    '-af', `${TRIM},${norm}`,
    '-ar', '44100',
    '-ac', '2',
    '-codec:a', 'libmp3lame',
    '-b:a', '128k',
    '-map_metadata', '-1',
    out,
  ],
  { stdio: 'inherit' },
);
console.log(`input ${m.input_i} LUFS, LRA ${m.input_lra} LU, peak ${m.input_tp} dBTP -> -18 LUFS`);
console.log(`${out} (${Math.round(statSync(out).size / 1024)} KB)`);

const listFile = join(outDir, 'tracks.json');
let list = { tracks: [] };
if (existsSync(listFile)) {
  try {
    list = JSON.parse(readFileSync(listFile, 'utf8'));
  } catch {
    list = { tracks: [] };
  }
}
if (!Array.isArray(list.tracks)) list.tracks = [];
if (!list.tracks.includes(name)) list.tracks.push(name);
list.tracks.sort();
const sorted = (obj) => Object.fromEntries(Object.keys(obj).sort().map((k) => [k, obj[k]]));
const versions = list.versions && typeof list.versions === 'object' ? list.versions : {};
versions[name] = createHash('sha256').update(readFileSync(out)).digest('hex').slice(0, 10);
list.versions = sorted(versions);
// a new file never inherits the old file's start/gain/loop
const mix = list.mix && typeof list.mix === 'object' ? list.mix : {};
delete mix[name];
if (flags.start !== undefined || flags.gain !== undefined || loop !== undefined) {
  mix[name] = {};
  if (flags.start !== undefined) mix[name].start = flags.start;
  if (flags.gain !== undefined) mix[name].gainDb = flags.gain;
  if (loop !== undefined) mix[name].loop = loop;
}
list.mix = sorted(mix);
writeFileSync(listFile, JSON.stringify(list, null, 2) + '\n');
console.log(`assets/music/tracks.json: ${list.tracks.map((t) => `${t}@${list.versions[t] || '-'}`).join(', ')}`);
