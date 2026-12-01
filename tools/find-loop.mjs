// Finds a bar-accurate loop region in a song file for tracks.json "mix.<song>.loop" (see
// tools/encode-music.mjs). Run it on the ENCODED file (assets/music/<song>.mp3): the encoder trims
// silence, so the times of the source differ.
//   node tools/find-loop.mjs <file> [--bpm <hint>] [--min <s>] [--max <s>] [--after <s>] [--top <n>]
//     --bpm    the tempo the song was asked for (the Suno prompt) – a prior for the tempo search,
//              not a constraint (default: none, 120 as a weak prior)
//     --min    shortest loop in seconds (default 40); --max longest (default: the whole song)
//     --after  earliest loop start in seconds (default 4: an intro plays once before the loop)
//     --top    how many candidates to print (default 5)
//     --at     only loops that start on the downbeat nearest to this time (s), e.g. the first drop
//     --profile 1  also print every bar: time, loudest band and bass level in dB (to find the drop)
// How: spectral-flux onsets (11.6 ms frames) → tempo by autocorrelation → beats by dynamic
// programming (follows the 1–2.5 % tempo drift of Suno songs; a fixed BPM does not) → downbeats
// where the harmony changes most → for every pair of downbeats (loop start s, loop end e) the bars
// around them are compared (chroma + four band energies): the jump e → s sounds natural when the
// bars before e match the bars before s, or the bars after s match what followed e in the song.
// Both points are then moved onto the kick transient (1.5 ms resolution), e aligned to s by
// cross-correlating the drum pattern, so the beat keeps its place over the seam.
// Prints the candidates best first; the first line is the pick. Needs ffmpeg on PATH (or FFMPEG=…).
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';

const args = process.argv.slice(2);
const opt = { bpm: 0, min: 40, max: Infinity, after: 4, top: 5, profile: 0, at: -1 };
const positional = [];
for (let i = 0; i < args.length; i++) {
  const k = args[i].startsWith('--') ? args[i].slice(2) : null;
  if (k !== null && k in opt) opt[k] = Number(args[++i]);
  else positional.push(args[i]);
}
const file = positional[0];
if (!file || !existsSync(file) || Object.values(opt).some((v) => Number.isNaN(v))) {
  console.error('usage: node tools/find-loop.mjs <file> [--bpm <hint>] [--min <s>] [--max <s>] [--after <s>] [--top <n>] [--at <s>] [--profile 1]');
  process.exit(2);
}

const FFMPEG = process.env.FFMPEG || 'ffmpeg';
const SR = 22050;
const N = 2048; // STFT window (93 ms)
const HOP = 256; // 11.6 ms
const FPS = SR / HOP;

// --- decode --------------------------------------------------------------------------------------
const dec = spawnSync(FFMPEG, ['-v', 'error', '-i', file, '-ac', '1', '-ar', String(SR), '-f', 'f32le', '-'], {
  maxBuffer: 1 << 30,
});
if (dec.error) throw dec.error;
if (dec.status !== 0) {
  process.stderr.write(dec.stderr || '');
  process.exit(1);
}
const raw = dec.stdout;
const x = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length));
const duration = x.length / SR;

// --- FFT (radix 2, in place) ----------------------------------------------------------------------
const LOG2N = Math.log2(N);
const rev = new Uint32Array(N);
for (let i = 0; i < N; i++) {
  let r = 0;
  for (let b = 0; b < LOG2N; b++) r |= ((i >> b) & 1) << (LOG2N - 1 - b);
  rev[i] = r;
}
const cosT = new Float64Array(N / 2);
const sinT = new Float64Array(N / 2);
for (let i = 0; i < N / 2; i++) {
  cosT[i] = Math.cos((2 * Math.PI * i) / N);
  sinT[i] = -Math.sin((2 * Math.PI * i) / N);
}
const re = new Float64Array(N);
const im = new Float64Array(N);
function fft() {
  for (let i = 0; i < N; i++) {
    const j = rev[i];
    if (j > i) {
      const t = re[i];
      re[i] = re[j];
      re[j] = t;
    }
  }
  im.fill(0);
  for (let size = 2; size <= N; size <<= 1) {
    const half = size >> 1;
    const step = N / size;
    for (let i = 0; i < N; i += size) {
      for (let j = 0; j < half; j++) {
        const k = j * step;
        const a = i + j;
        const b = a + half;
        const tr = re[b] * cosT[k] - im[b] * sinT[k];
        const ti = re[b] * sinT[k] + im[b] * cosT[k];
        re[b] = re[a] - tr;
        im[b] = im[a] - ti;
        re[a] += tr;
        im[a] += ti;
      }
    }
  }
}

// --- STFT features: onset flux, chroma, band energies per frame ----------------------------------
const hann = new Float64Array(N);
for (let i = 0; i < N; i++) hann[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N);
const nBins = N / 2;
const binHz = SR / N;
const BANDS = [
  [20, 150],
  [150, 800],
  [800, 3000],
  [3000, 10000],
];
const pc = new Int8Array(nBins).fill(-1); // pitch class of a bin (55 Hz … 2 kHz)
for (let k = 1; k < nBins; k++) {
  const f = k * binHz;
  if (f >= 55 && f <= 2000) pc[k] = ((Math.round(12 * Math.log2(f / 440) + 69) % 12) + 12) % 12;
}
const band = new Int8Array(nBins).fill(-1);
for (let k = 1; k < nBins; k++) {
  const f = k * binHz;
  for (let b = 0; b < BANDS.length; b++) if (f >= BANDS[b][0] && f < BANDS[b][1]) band[k] = b;
}
const nFrames = Math.max(1, Math.floor((x.length - N) / HOP) + 1);
const flux = new Float64Array(nFrames);
const chroma = new Float32Array(nFrames * 12);
const bandE = new Float32Array(nFrames * 4);
let prev = new Float64Array(nBins);
let cur = new Float64Array(nBins);
for (let t = 0; t < nFrames; t++) {
  const o = t * HOP;
  for (let i = 0; i < N; i++) re[i] = (x[o + i] || 0) * hann[i];
  fft();
  let fl = 0;
  for (let k = 1; k < nBins; k++) {
    const m2 = re[k] * re[k] + im[k] * im[k];
    const l = Math.log1p(Math.sqrt(m2) * 2);
    cur[k] = l;
    const d = l - prev[k];
    if (d > 0 && k * binHz < 8000) fl += d;
    if (pc[k] >= 0) chroma[t * 12 + pc[k]] += m2;
    if (band[k] >= 0) bandE[t * 4 + band[k]] += m2;
  }
  flux[t] = t === 0 ? 0 : fl;
  const sw = prev;
  prev = cur;
  cur = sw;
}
const frameTime = (t) => (t * HOP + N / 2) / SR;

// onset envelope: minus its local mean (0.4 s), half-wave rectified, unit std
const onset = new Float64Array(nFrames);
{
  const W = Math.round(0.2 * FPS);
  let acc = 0;
  for (let t = 0; t < Math.min(nFrames, W); t++) acc += flux[t];
  for (let t = 0; t < nFrames; t++) {
    if (t + W < nFrames) acc += flux[t + W];
    if (t - W - 1 >= 0) acc -= flux[t - W - 1];
    const n = Math.min(nFrames - 1, t + W) - Math.max(0, t - W) + 1;
    onset[t] = Math.max(0, flux[t] - acc / n);
  }
  let s2 = 0;
  for (let t = 0; t < nFrames; t++) s2 += onset[t] * onset[t];
  const sd = Math.sqrt(s2 / nFrames) || 1;
  for (let t = 0; t < nFrames; t++) onset[t] /= sd;
}

// --- tempo: autocorrelation with a log-normal prior -----------------------------------------------
const prior = opt.bpm > 0 ? opt.bpm : 120;
const sigma = opt.bpm > 0 ? 0.35 : 1.0; // octaves
const lagMin = Math.floor((60 / 200) * FPS);
const lagMax = Math.ceil((60 / 60) * FPS);
const ac = new Float64Array(lagMax + 2);
for (let L = lagMin - 1; L <= lagMax + 1; L++) {
  let s = 0;
  for (let t = 0; t + L < nFrames; t++) s += onset[t] * onset[t + L];
  ac[L] = s / (nFrames - L);
}
let bestL = lagMin;
let bestV = -Infinity;
for (let L = lagMin; L <= lagMax; L++) {
  const bpm = (60 * FPS) / L;
  const w = Math.exp(-0.5 * (Math.log2(bpm / prior) / sigma) ** 2);
  const v = ac[L] * w;
  if (v > bestV) {
    bestV = v;
    bestL = L;
  }
}
// parabolic refinement of the peak
const ya = ac[bestL - 1];
const yb = ac[bestL];
const yc = ac[bestL + 1];
const den = ya - 2 * yb + yc;
const period = bestL + (den !== 0 ? (0.5 * (ya - yc)) / den : 0);
const tempo = (60 * FPS) / period;

// --- beats: dynamic programming (Ellis 2007) ------------------------------------------------------
const TIGHT = 100;
const local = new Float64Array(nFrames);
{
  // onset smoothed with a Gaussian of period/32 (the beat's spread)
  const sd = period / 32;
  const R = Math.ceil(3 * sd);
  const g = [];
  for (let i = -R; i <= R; i++) g.push(Math.exp(-0.5 * (i / sd) ** 2));
  for (let t = 0; t < nFrames; t++) {
    let s = 0;
    for (let i = -R; i <= R; i++) {
      const u = t + i;
      if (u >= 0 && u < nFrames) s += onset[u] * g[i + R];
    }
    local[t] = s;
  }
}
const cum = new Float64Array(nFrames);
const back = new Int32Array(nFrames).fill(-1);
const wMin = Math.round(period / 2);
const wMax = Math.round(period * 2);
for (let t = 0; t < nFrames; t++) {
  let best = 0;
  let arg = -1;
  for (let tau = t - wMax; tau <= t - wMin; tau++) {
    if (tau < 0) continue;
    const pen = TIGHT * Math.log((t - tau) / period) ** 2;
    const v = cum[tau] - pen;
    if (arg < 0 || v > best) {
      best = v;
      arg = tau;
    }
  }
  cum[t] = local[t] + (arg >= 0 ? best : 0);
  back[t] = arg;
}
let last = nFrames - 1;
{
  let bv = -Infinity;
  for (let t = Math.max(0, nFrames - Math.round(period * 2)); t < nFrames; t++) {
    if (cum[t] > bv) {
      bv = cum[t];
      last = t;
    }
  }
}
const beatsF = [];
for (let t = last; t >= 0; t = back[t]) beatsF.push(t);
beatsF.reverse();
const nBeats = beatsF.length;

// --- per-beat chroma and band energy; downbeats where the harmony changes most --------------------
function sumRange(a, b) {
  const c = new Float64Array(12);
  const e = new Float64Array(4);
  for (let t = a; t < b; t++) {
    for (let i = 0; i < 12; i++) c[i] += chroma[t * 12 + i];
    for (let i = 0; i < 4; i++) e[i] += bandE[t * 4 + i];
  }
  const n = Math.max(1, b - a);
  for (let i = 0; i < 4; i++) e[i] = 10 * Math.log10(e[i] / n + 1e-9);
  let s = 0;
  for (let i = 0; i < 12; i++) s += c[i] * c[i];
  s = Math.sqrt(s) || 1;
  for (let i = 0; i < 12; i++) c[i] /= s;
  return { c, e };
}
const beatFeat = [];
for (let k = 0; k < nBeats; k++) beatFeat.push(sumRange(beatsF[k], k + 1 < nBeats ? beatsF[k + 1] : Math.min(nFrames, beatsF[k] + Math.round(period))));
const cosSim = (a, b) => {
  let s = 0;
  for (let i = 0; i < 12; i++) s += a[i] * b[i];
  return s;
};
let phase = 0;
{
  let bestP = -Infinity;
  for (let p = 0; p < 4; p++) {
    let s = 0;
    let n = 0;
    for (let k = p; k < nBeats; k += 4) {
      if (k === 0) continue;
      // harmonic change into this beat, plus a little bass accent
      s += 1 - cosSim(beatFeat[k].c, beatFeat[k - 1].c) + 0.02 * (beatFeat[k].e[0] - beatFeat[k - 1].e[0]);
      n++;
    }
    if (n > 0 && s / n > bestP) {
      bestP = s / n;
      phase = p;
    }
  }
}

// --- bars and their features -------------------------------------------------------------------
const bars = []; // { k: beat index of the downbeat, t: time s, c, e, rms }
for (let k = phase; k + 4 <= nBeats; k += 4) {
  const f = sumRange(beatsF[k], beatsF[k + 4] !== undefined ? beatsF[k + 4] : beatsF[k + 3] + Math.round(period));
  const rms = Math.max(...f.e);
  bars.push({ k, t: frameTime(beatsF[k]), c: f.c, e: f.e, rms });
}
const nBars = bars.length;
const rmsSorted = bars.map((b) => b.rms).sort((a, b) => a - b);
const rmsMed = rmsSorted[Math.floor(rmsSorted.length / 2)] || 0;
function barDist(i, j) {
  if (i < 0 || j < 0 || i >= nBars || j >= nBars) return 1.5;
  const a = bars[i];
  const b = bars[j];
  let de = 0;
  for (let q = 0; q < 4; q++) de += Math.abs(a.e[q] - b.e[q]);
  return 1 - cosSim(a.c, b.c) + (de / 4) * 0.1; // 10 dB band difference ≈ a full chroma mismatch
}
function winDist(s, e, from, to) {
  let d = 0;
  for (let q = from; q <= to; q++) d += barDist(s + q, e + q);
  return d / (to - from + 1);
}

// --- candidate loops -------------------------------------------------------------------------------
const cands = [];
let atBar = -1;
if (opt.at >= 0) {
  let bd = Infinity;
  for (let i = 0; i < nBars; i++) if (Math.abs(bars[i].t - opt.at) < bd) {
    bd = Math.abs(bars[i].t - opt.at);
    atBar = i;
  }
}
for (let s = 1; s < nBars; s++) {
  if (atBar >= 0 ? s !== atBar : bars[s].t < opt.after) continue;
  if (bars[s].rms < rmsMed - 6) continue; // never start the loop in a quiet breakdown
  for (let e = s + 4; e < nBars + 1; e += 4) {
    const te = e < nBars ? bars[e].t : frameTime(beatsF[bars[nBars - 1].k]) + (4 * period) / FPS;
    if (te > duration - 1.6) break; // the encoder's 1.5 s fade-out lies at the very end
    const len = te - bars[s].t;
    if (len < opt.min) continue;
    if (len > opt.max) break;
    if (bars[e - 1].rms < rmsMed - 6) continue; // nor end it in one (a hole at the seam)
    const pre = winDist(s, e, -2, -1);
    const post = winDist(s, e, 0, 3);
    const lenBars = e - s;
    const score = Math.min(pre, post) + 0.25 * Math.max(pre, post) - (lenBars % 8 === 0 ? 0.01 : 0) - 0.04 * (len / duration);
    cands.push({ s, e, lenBars, score, pre, post, len });
  }
}
cands.sort((a, b) => a.score - b.score);

// --- refinement onto the transient (1.45 ms envelope) ---------------------------------------------
const H2 = 32;
const nEnv = Math.floor(x.length / H2);
const env = new Float64Array(nEnv);
{
  // one-pole high-pass ~ 60 Hz keeps the kick's click and the snare, drops the sub rumble
  let y = 0;
  let px = 0;
  const a = Math.exp((-2 * Math.PI * 60) / SR);
  for (let i = 0; i < nEnv; i++) {
    let s = 0;
    for (let j = 0; j < H2; j++) {
      const v = x[i * H2 + j];
      y = a * (y + v - px);
      px = v;
      s += y * y;
    }
    env[i] = Math.log(1e-8 + s / H2);
  }
}
const envOn = new Float64Array(nEnv);
for (let i = 1; i < nEnv; i++) envOn[i] = Math.max(0, env[i] - env[i - 1]);
const envIdx = (sec) => Math.round((sec * SR) / H2);
function snap(sec, radius) {
  const c = envIdx(sec);
  const r = Math.round((radius * SR) / H2);
  let best = c;
  let bv = -1;
  for (let i = Math.max(1, c - r); i <= Math.min(nEnv - 1, c + r); i++) {
    if (envOn[i] > bv) {
      bv = envOn[i];
      best = i;
    }
  }
  return (best * H2) / SR;
}
function align(ts, te, span, radius) {
  // shift of te (± radius s) whose onset pattern over `span` s (after when span > 0, before when < 0)
  // matches the pattern at ts best
  const a0 = envIdx(ts);
  const b0 = envIdx(te);
  const n = Math.round((Math.abs(span) * SR) / H2);
  const r = Math.round((radius * SR) / H2);
  const dir = span > 0 ? 0 : -n;
  let best = 0;
  let bv = -Infinity;
  for (let d = -r; d <= r; d++) {
    let s = 0;
    for (let i = 0; i < n; i++) {
      const ia = a0 + dir + i;
      const ib = b0 + d + dir + i;
      if (ia < 0 || ib < 0 || ia >= nEnv || ib >= nEnv) continue;
      s += envOn[ia] * envOn[ib];
    }
    if (s > bv) {
      bv = s;
      best = d;
    }
  }
  return te + (best * H2) / SR;
}
const PRE = 0.003; // the cut lands 3 ms before the attack in both places
const out = [];
for (const c of cands.slice(0, Math.max(1, opt.top))) {
  const ts0 = bars[c.s].t;
  const te0 = c.e < nBars ? bars[c.e].t : ts0 + c.len;
  const ts = snap(ts0, 0.035);
  const span = (2 * period) / FPS;
  const te = align(ts, te0 + (ts - ts0), c.post <= c.pre ? span : -span, 0.03);
  out.push({
    loop: [+(ts - PRE).toFixed(3), +(te - PRE).toFixed(3)],
    bars: c.lenBars,
    seconds: +(te - ts).toFixed(2),
    score: +c.score.toFixed(3),
    pre: +c.pre.toFixed(3),
    post: +c.post.toFixed(3),
  });
}

console.log(
  `${file}: ${duration.toFixed(2)} s, tempo ≈ ${tempo.toFixed(2)} BPM, ${nBeats} beats, ${nBars} bars (downbeat phase ${phase}), first downbeat ${bars.length ? bars[0].t.toFixed(2) : '-'} s`,
);
for (const o of out) {
  console.log(
    `  --loop ${o.loop[0]} ${o.loop[1]}   ${o.bars} bars, ${o.seconds} s   score ${o.score} (before ${o.pre}, after ${o.post})`,
  );
}
if (!out.length) console.log('  no loop found within the limits');
if (opt.profile) {
  console.log('  bar   time      dB  bass');
  for (let i = 0; i < nBars; i++) {
    const b = bars[i];
    console.log(`  ${String(i).padStart(3)} ${b.t.toFixed(3).padStart(8)} ${b.rms.toFixed(1).padStart(6)} ${b.e[0].toFixed(1).padStart(6)}`);
  }
}
