// Sound service tests (node:test, ARCHITECTURE §15.1): services/audio.js against a recording mock
// AudioContext – the volume sliders (a tap applies at once, also to 0 %), the accent samples
// (stopped on a revive, a new run and when the app is hidden, faded as the results open), the
// evolution fanfare that waits for its banner, and the sliders at 0 % counting as switched off
// (battery, memory). AudioParam values follow the Web Audio automation rules as Chrome renders them
// (a ramp after a SetTarget event replaces it). No browser, no real audio, a fake clock – fast.
// main.js's part of the wiring is checked in its source, like tests/meta.test.mjs does.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createAudio } from '../src/services/audio.js';

const MUSIC_GAIN = 0.36; // audio.js: the music bus at full volume (slider gain = v²)

// ---------------------------------------------------------------------------------------------
// mock AudioContext

/** An AudioParam on the mock clock: events as scheduled, values by the spec's automation rules. */
class MockParam {
  constructor(ctx, value) {
    this.ctx = ctx;
    this.base = value; // the value before the first event
    this.events = [];
  }
  get value() {
    return this.at(this.ctx.currentTime);
  }
  set value(v) {
    // with automation events, setting .value is setValueAtTime(v, currentTime)
    if (this.events.length === 0) this.base = v;
    else this.setValueAtTime(v, this.ctx.currentTime);
  }
  add(e) {
    // a new event goes after those at the same time, before later ones
    let i = this.events.length;
    while (i > 0 && this.events[i - 1].time > e.time) i--;
    this.events.splice(i, 0, e);
    return this;
  }
  setValueAtTime(value, time) {
    return this.add({ type: 'set', value, time });
  }
  linearRampToValueAtTime(value, time) {
    return this.add({ type: 'linear', value, time });
  }
  exponentialRampToValueAtTime(value, time) {
    return this.add({ type: 'exp', value, time });
  }
  setTargetAtTime(value, time, tc) {
    return this.add({ type: 'target', value, time, tc });
  }
  cancelScheduledValues(time) {
    this.events = this.events.filter((e) => e.time < time);
    return this;
  }
  /** The value at time t. A ramp after a SetTarget replaces it: it starts where that one began. */
  at(t) {
    let v = this.base;
    let t0 = 0;
    let target = null; // a SetTarget running from t0
    const now = (x) => (target ? target.value + (v - target.value) * Math.exp(-(x - t0) / target.tc) : v);
    for (const e of this.events) {
      if (e.type === 'linear' || e.type === 'exp') {
        target = null;
        if (t < e.time && e.time > t0) {
          const k = (t - t0) / (e.time - t0);
          if (e.type === 'linear') return v + (e.value - v) * k;
          return v > 0 && e.value > 0 ? v * Math.pow(e.value / v, k) : v;
        }
        v = e.value;
        t0 = e.time;
        continue;
      }
      if (t < e.time) return now(t);
      if (e.type === 'set') {
        v = e.value;
        target = null;
      } else {
        v = now(e.time);
        target = { value: e.value, tc: e.tc };
      }
      t0 = e.time;
    }
    return now(t);
  }
}

class MockNode {
  constructor(ctx, kind) {
    this.ctx = ctx;
    this.kind = kind;
    this.outputs = [];
    ctx.nodes.push(this);
  }
  connect(dest) {
    this.outputs.push(dest);
    return dest;
  }
  disconnect() {
    this.outputs = [];
  }
}

/** Oscillator or buffer source: start / stop as asked, onended once it fell silent (advance()). */
class MockSource extends MockNode {
  constructor(ctx, kind) {
    super(ctx, kind);
    this.startedAt = null;
    this.stopAt = null; // the last stop() counts (spec)
    this.stops = [];
    this.ended = false;
    this.onended = null;
    this.buffer = null;
    this.loop = false;
  }
  start(when = 0, offset = 0) {
    this.startedAt = Math.max(when, this.ctx.currentTime);
    this.offset = offset;
  }
  stop(when = 0) {
    if (this.startedAt === null) throw new Error('InvalidStateError: stop() before start()');
    this.stops.push(when);
    this.stopAt = Math.max(when, this.ctx.currentTime);
  }
  endTime() {
    if (this.startedAt === null) return Infinity;
    let end = this.stopAt === null ? Infinity : this.stopAt;
    if (this.kind === 'buffer' && this.buffer && !this.loop) end = Math.min(end, this.startedAt + this.buffer.duration - (this.offset || 0));
    return end;
  }
}

class MockContext {
  constructor() {
    this.currentTime = 0;
    this.sampleRate = 8000;
    this.state = 'suspended'; // created outside a gesture
    this.nodes = [];
    this.calls = { resume: 0, suspend: 0 };
    this.destination = new MockNode(this, 'destination');
    MockContext.last = this;
  }
  param(node, name, value) {
    node[name] = new MockParam(this, value);
    return node;
  }
  createGain() {
    return this.param(new MockNode(this, 'gain'), 'gain', 1);
  }
  createDynamicsCompressor() {
    const n = new MockNode(this, 'comp');
    for (const k of ['threshold', 'knee', 'ratio', 'attack', 'release']) this.param(n, k, 0);
    return n;
  }
  createBiquadFilter() {
    const n = new MockNode(this, 'filter');
    for (const k of ['frequency', 'Q', 'gain']) this.param(n, k, 1);
    return n;
  }
  createConvolver() {
    return new MockNode(this, 'convolver');
  }
  createDelay() {
    return this.param(new MockNode(this, 'delay'), 'delayTime', 0);
  }
  createOscillator() {
    const n = new MockSource(this, 'osc');
    this.param(n, 'frequency', 440);
    return this.param(n, 'detune', 0);
  }
  createBufferSource() {
    return this.param(new MockSource(this, 'buffer'), 'playbackRate', 1);
  }
  createBuffer(channels, length, sampleRate) {
    const data = Array.from({ length: channels }, () => new Float32Array(length));
    return { numberOfChannels: channels, length, sampleRate, duration: length / sampleRate, getChannelData: (c) => data[c] };
  }
  /** The mock "MP3" is its name and length in s ('fx-gameover:3'). */
  decodeAudioData(ab, ok, fail) {
    const [name, len] = new TextDecoder().decode(new Uint8Array(ab)).split(':');
    const buf = Number(len) > 0 ? { name, duration: Number(len), numberOfChannels: 2, sampleRate: this.sampleRate } : null;
    Promise.resolve().then(() => (buf ? ok(buf) : fail(new Error('EncodingError'))));
  }
  resume() {
    this.calls.resume++;
    if (this.state !== 'closed') this.state = 'running';
    return Promise.resolve();
  }
  suspend() {
    this.calls.suspend++;
    if (this.state !== 'closed') this.state = 'suspended';
    return Promise.resolve();
  }
  close() {
    this.state = 'closed';
    return Promise.resolve();
  }
  /** The clock moves only while the context runs (a suspended context freezes every voice). */
  advance(s) {
    if (this.state === 'running') this.currentTime += s;
    for (const n of this.nodes) {
      if (n.startedAt === null || n.startedAt === undefined || n.ended || n.endTime() > this.currentTime + 1e-9) continue;
      n.ended = true;
      if (typeof n.onended === 'function') n.onended();
    }
  }
  /** Buffer sources playing the file `name` ('menu', 'fx-gameover' …), oldest first. */
  sources(name) {
    return this.nodes.filter((n) => n.kind === 'buffer' && n.buffer && n.buffer.name === name);
  }
  count(kind) {
    return this.nodes.filter((n) => n.kind === kind).length;
  }
}

// assets/music/tracks.json as the service sees it, and the mock files' lengths (s)
const TRACKS = {
  tracks: ['menu', 'zone1', 'boss'],
  versions: { menu: 'm1', zone1: 'z1', boss: 'b1' },
  mix: { boss: { start: 17.7 } },
  samples: { evolve: 'e1', victory: 'v1', gameover: 'g1' },
};
const LENGTH = { menu: 120, zone1: 150, boss: 160, 'fx-evolve': 2.6, 'fx-victory': 3, 'fx-gameover': 3 };

/** Installs the mock AudioContext and fetch; returns the list of requested URLs. */
function installEnv() {
  const requests = [];
  globalThis.AudioContext = MockContext;
  globalThis.fetch = async (url) => {
    const u = String(url);
    requests.push(u);
    if (u.includes('tracks.json')) return { ok: true, json: async () => JSON.parse(JSON.stringify(TRACKS)) };
    const m = /([a-z0-9-]+)\.mp3/.exec(u);
    if (m && LENGTH[m[1]]) {
      const bytes = new TextEncoder().encode(m[1] + ':' + LENGTH[m[1]]);
      return { ok: true, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) };
    }
    return { ok: false, status: 404 };
  };
  return requests;
}

async function flush() {
  for (let i = 0; i < 12; i++) await new Promise((r) => setImmediate(r));
}

/** A fresh service on the mock (all sound on, full volume unless `settings` say otherwise), unlocked. */
async function setup(t, settings = {}) {
  const requests = installEnv();
  const a = createAudio({ settings: { music: true, sfx: true, musicVolume: 1, sfxVolume: 1, ...settings } });
  t.after(() => a.destroy());
  a.unlock();
  const ctx = MockContext.last;
  await a.samplesReady();
  await flush();
  return { a, ctx, requests };
}

/** main.js applyAudioSettings, in its order: both switches, then both sliders. */
function applySettings(a, s) {
  a.setMusicEnabled(s.music !== false);
  a.setSfxEnabled(s.sfx !== false);
  a.setMusicVolume(s.musicVol);
  a.setSfxVolume(s.sfxVol);
}

/** Plays `track` and returns its voice and the music chain behind it (bus → duck → dip). */
async function playSong(a, ctx, track) {
  a.music(track);
  await flush();
  ctx.advance(0.05);
  const src = ctx.sources(track).at(-1);
  assert.ok(src && src.startedAt !== null, track + ' plays');
  const bus = src.outputs[0].outputs[0];
  const duck = bus.outputs[0];
  const dip = duck.outputs[0];
  return { src, bus, duck, dip };
}

function events(...items) {
  return { count: items.length, items: items.map((e) => ({ a: 0, b: 0, v: 0, ref: null, ...e })) };
}

/** The accent sample voice that plays file `name` (its source and its gain). */
function accent(ctx, name) {
  const src = ctx.sources(name).at(-1);
  assert.ok(src, name + ' started');
  return { src, gain: src.outputs[0].gain };
}

const near = (actual, expected, tol, msg) => assert.ok(Math.abs(actual - expected) <= tol, `${msg}: ${actual} (expected ${expected} ± ${tol})`);

// ---------------------------------------------------------------------------------------------
// the sliders

test('audio: the music slider applies at once – one tap (also to 0 %) and a drag end on the slider', async (t) => {
  const { a, ctx } = await setup(t);
  const { bus } = await playSong(a, ctx, 'menu');
  near(bus.gain.value, MUSIC_GAIN, 1e-6, 'full volume');
  // one tap on the track at 30 %: a single settings change (the music switch unchanged)
  applySettings(a, { music: true, sfx: true, musicVol: 0.3, sfxVol: 1 });
  ctx.advance(1);
  near(bus.gain.value, MUSIC_GAIN * 0.09, 1e-4, 'tap to 30 %');
  // a drag back to 100 % in steps of 5 %, one change per frame
  for (let v = 0.35; v <= 1.0001; v += 0.05) {
    applySettings(a, { music: true, sfx: true, musicVol: Math.round(v * 20) / 20, sfxVol: 1 });
    ctx.advance(0.016);
  }
  ctx.advance(1);
  near(bus.gain.value, MUSIC_GAIN, 1e-4, 'drag to 100 %');
  // a later, unrelated settings change (vibration) leaves the music where it is
  applySettings(a, { music: true, sfx: true, musicVol: 1, sfxVol: 1 });
  ctx.advance(1);
  near(bus.gain.value, MUSIC_GAIN, 1e-6, 'unrelated change');
  // the left end silences it
  applySettings(a, { music: true, sfx: true, musicVol: 0, sfxVol: 1 });
  ctx.advance(1);
  assert.ok(bus.gain.value < 1e-4, 'tap to 0 %: ' + bus.gain.value);
});

test('audio: the music switch still fades over 0.3 s, a slider move right after it wins, either call order', async (t) => {
  const { a, ctx } = await setup(t);
  const { bus } = await playSong(a, ctx, 'menu');
  applySettings(a, { music: false, sfx: true, musicVol: 1, sfxVol: 1 });
  ctx.advance(0.15);
  near(bus.gain.value, MUSIC_GAIN / 2, 0.01, 'half way through the switch fade');
  ctx.advance(0.2);
  near(bus.gain.value, 0, 1e-6, 'switched off');
  applySettings(a, { music: true, sfx: true, musicVol: 1, sfxVol: 1 });
  ctx.advance(0.1); // the switch fade is still running …
  applySettings(a, { music: true, sfx: true, musicVol: 0.5, sfxVol: 1 }); // … when the slider moves
  ctx.advance(1);
  near(bus.gain.value, MUSIC_GAIN * 0.25, 1e-4, 'the slider after the switch');
  // both in one settings change (another window's save adopted), in either call order
  applySettings(a, { music: false, sfx: true, musicVol: 0.5, sfxVol: 1 });
  ctx.advance(1);
  applySettings(a, { music: true, sfx: true, musicVol: 0.6, sfxVol: 1 });
  ctx.advance(1);
  near(bus.gain.value, MUSIC_GAIN * 0.36, 1e-4, 'switch on + slider, main.js order');
  a.setMusicVolume(0.9);
  a.setMusicEnabled(false);
  ctx.advance(1);
  near(bus.gain.value, 0, 1e-6, 'slider, then switch off');
  a.setMusicVolume(0.8);
  a.setMusicEnabled(true);
  ctx.advance(1);
  near(bus.gain.value, MUSIC_GAIN * 0.64, 1e-4, 'slider, then switch on');
});

test('audio: the effects slider applies at once', async (t) => {
  const { a, ctx } = await setup(t);
  const { bus } = await playSong(a, ctx, 'menu');
  const master = bus.outputs[0].outputs[0].outputs[0];
  const sfxBus = ctx.nodes.find((n) => n.kind === 'gain' && n !== bus.outputs[0].outputs[0] && n.outputs.includes(master) && Math.abs(n.gain.base - 0.85) < 1e-9);
  assert.ok(sfxBus, 'the effects bus');
  applySettings(a, { music: true, sfx: true, musicVol: 1, sfxVol: 0.4 });
  ctx.advance(1);
  near(sfxBus.gain.value, 0.85 * 0.16, 1e-4, 'effects at 40 %');
});

// ---------------------------------------------------------------------------------------------
// the accent samples (Suno stingers, up to 3 s)

test('audio: the game-over stinger stops on a revive', async (t) => {
  const { a, ctx } = await setup(t);
  a.consume(events({ type: 'death' }), { state: 'dead' });
  ctx.advance(0.4);
  const { src, gain } = accent(ctx, 'fx-gameover');
  assert.equal(src.stopAt, null, 'the stinger runs to its end on its own');
  a.consume(events({ type: 'revive' }), { state: 'playing' });
  const t0 = ctx.currentTime;
  assert.ok(src.stopAt !== null && src.stopAt <= t0 + 0.2, 'stopped right after the revive: ' + src.stopAt);
  assert.ok(gain.at(t0 + 0.02) > 0.3 * gain.at(t0) && gain.at(t0 + 0.06) < 1e-3, 'a short fade, no click');
  ctx.advance(0.3);
  assert.ok(src.ended, 'ended (on its own it would run until 3.05 s)');
  ctx.advance(2); // the synth voices of the death and the revive ring out
  assert.equal(a.state().voices, 0, 'every voice is free again');
});

test('audio: the stinger is cut when the app is hidden – nothing of it plays after the return', async (t) => {
  const { a, ctx } = await setup(t);
  a.consume(events({ type: 'death' }), { state: 'dead' });
  ctx.advance(0.6);
  const { src } = accent(ctx, 'fx-gameover');
  a.suspend();
  assert.equal(ctx.state, 'suspended');
  assert.ok(src.stopAt !== null && src.stopAt <= ctx.currentTime + 1e-9, 'stopped before the context froze: ' + src.stopAt);
  assert.equal(src.outputs.length + src.outputs.reduce((n, g) => n + g.outputs.length, 0), 0, 'unhooked');
  a.resume();
  ctx.advance(0.05);
  assert.ok(src.ended, 'silent at once after the return');
});

test('audio: a new run stops the last run\'s stinger, the results screen fades the fanfare out', async (t) => {
  const { a, ctx } = await setup(t);
  // NOCHMAL while the stinger plays
  a.consume(events({ type: 'death' }), { state: 'dead' });
  ctx.advance(1.6);
  const over = accent(ctx, 'fx-gameover');
  a.stopAccents();
  assert.ok(over.src.stopAt !== null && over.src.stopAt <= ctx.currentTime + 0.2, 'stopped for the new run');
  ctx.advance(0.3);
  assert.ok(over.src.ended);
  // the results open 1 s after the extraction: the victory fanfare (3 s) fades under the reward rows
  a.consume(events({ type: 'extract' }), { state: 'extracted' });
  ctx.advance(1);
  const win = accent(ctx, 'fx-victory');
  const level = win.gain.at(ctx.currentTime);
  assert.ok(level > 0.1, 'the fanfare plays');
  a.fadeAccents();
  const t0 = ctx.currentTime;
  assert.ok(win.gain.at(t0 + 0.15) > 0.2 * level && win.gain.at(t0 + 0.15) < 0.8 * level, 'a fade, not a cut');
  assert.ok(win.gain.at(t0 + 0.3) < 1e-3, 'gone after 0.3 s');
  assert.ok(win.src.stopAt !== null && win.src.stopAt <= t0 + 0.4, 'and stopped: ' + win.src.stopAt);
  ctx.advance(0.5);
  assert.ok(win.src.ended);
  // the first reward row (ROW_START_MS 0.7 s after the results open) sounds into silence
  assert.equal(a.state().voices, 0, 'no accent left at the first reward row');
  a.ui('mission');
  ctx.advance(0.05);
  assert.ok(a.state().voices > 0, 'the mission chime plays');
});

// ---------------------------------------------------------------------------------------------
// the evolution fanfare and its banner

test('audio: the evolution fanfare waits while the next cards cover the run and plays as they close', async (t) => {
  const { a, ctx } = await setup(t);
  const { dip } = await playSong(a, ctx, 'menu');
  // an evolution card picked, more level-ups pending: the next cards are dealt at once (main.js
  // ducks the music while they are open, ui/banner.js holds the EVOLUTION! banner meanwhile)
  a.duck(true);
  ctx.advance(0.3);
  a.consume(events({ type: 'evolve', ref: 'plasma' }), { state: 'levelup' });
  ctx.advance(0.5);
  assert.equal(a.stats().fired.evolve || 0, 0, 'no fanfare under the cards');
  assert.equal(ctx.sources('fx-evolve').length, 0);
  near(dip.gain.value, 1, 1e-6, 'no dip under the cards');
  // the last card picked: the screen closes, the banner starts – and with it the fanfare and its dip
  a.duck(false);
  assert.equal(a.stats().fired.evolve, 1, 'the fanfare plays now');
  const { src } = accent(ctx, 'fx-evolve');
  near(src.startedAt, ctx.currentTime, 0.02, 'at once');
  near(dip.gain.at(ctx.currentTime + 0.4), 0.45, 0.05, 'the music dips under it');
  // in play (nothing covers the run) it plays in the frame of its event, as before
  ctx.advance(2);
  a.consume(events({ type: 'evolve', ref: 'beam' }), { state: 'playing' });
  assert.equal(a.stats().fired.evolve, 2);
});

test('audio: a held evolution fanfare is dropped when the run ends or a new one starts', async (t) => {
  const { a, ctx } = await setup(t);
  a.duck(true);
  a.consume(events({ type: 'evolve', ref: 'plasma' }), { state: 'levelup' });
  a.fadeAccents(); // RUN AUFGEBEN from the pause: the results open
  a.duck(false);
  assert.equal(a.stats().fired.evolve || 0, 0, 'not on the results screen');
  ctx.advance(1);
  a.duck(true);
  a.consume(events({ type: 'evolve', ref: 'plasma' }), { state: 'levelup' });
  a.stopAccents(); // NEUSTART
  a.duck(false);
  assert.equal(a.stats().fired.evolve || 0, 0, 'not in the new run');
  // a hidden app keeps it: the banner waits too and shows after the return
  ctx.advance(1);
  a.duck(true);
  a.consume(events({ type: 'evolve', ref: 'plasma' }), { state: 'levelup' });
  a.suspend();
  a.resume();
  a.duck(false);
  assert.equal(a.stats().fired.evolve, 1, 'after the return, as the cards close');
});

// ---------------------------------------------------------------------------------------------
// a slider at 0 % is "off" for battery and memory

test('audio: the music slider at 0 % frees the song and stops downloads; back up the song goes on', async (t) => {
  const { a, ctx, requests } = await setup(t);
  await playSong(a, ctx, 'menu');
  ctx.advance(10);
  a.setMusicVolume(0);
  ctx.advance(1.2); // the fade-out
  let s = a.state();
  assert.equal(s.playing, false, 'no song plays at 0 %');
  assert.deepEqual(s.decoded, [], 'nothing decoded (≈ 70 MB per song)');
  a.prefetch('zone1');
  a.prepare('boss');
  await flush();
  assert.ok(!requests.some((u) => /zone1\.mp3|boss\.mp3/.test(u)), 'no downloads at 0 %: ' + requests.join(' '));
  assert.equal(a.state().prepared, null, 'nothing prepared');
  a.setMusicVolume(0.5);
  await flush();
  ctx.advance(0.1);
  s = a.state();
  assert.equal(s.playing, true, 'back up: the song plays');
  assert.equal(s.track, 'menu');
  assert.ok(s.position >= 10, 'where it stopped: ' + s.position);
  await flush();
  assert.ok(requests.some((u) => /zone1\.mp3/.test(u)), 'the remembered download follows');
});

test('audio: with the music slider at 0 % an idle menu lets the context sleep', async (t) => {
  const { a, ctx, requests } = await setup(t, { musicVolume: 0 });
  a.music('menu');
  await flush();
  for (let i = 0; i < 50 && !a.state().sleeping; i++) {
    a.idle(true);
    ctx.advance(0.1);
  }
  assert.equal(a.state().sleeping, true, 'asleep after a few silent seconds');
  assert.equal(ctx.state, 'suspended');
  assert.equal(ctx.sources('menu').length, 0, 'the menu song never started');
  assert.ok(!requests.some((u) => /menu\.mp3/.test(u)), 'not even downloaded');
  a.idle(false);
  assert.equal(ctx.state, 'running', 'input wakes it (effects are on)');
});

test('audio: the effects slider at 0 % builds no effect voices; both sliders at 0 % keep the context asleep', async (t) => {
  const { a, ctx } = await setup(t, { sfxVolume: 0 });
  const before = ctx.count('osc') + ctx.count('buffer');
  a.consume(events({ type: 'kill' }, { type: 'hit' }, { type: 'xp' }, { type: 'levelup' }), { state: 'playing' });
  a.ui('tap');
  a.ui('mission');
  assert.equal(ctx.count('osc') + ctx.count('buffer'), before, 'nothing built for inaudible effects');
  assert.equal(a.state().played, 0);
  a.setSfxVolume(1);
  ctx.advance(1);
  a.ui('tap');
  assert.equal(a.state().played, 1, 'back up: effects play');

  const both = await setup(t, { musicVolume: 0, sfxVolume: 0 });
  assert.equal(both.a.state().sleeping, true, 'nothing audible: asleep from the first gesture');
  both.a.unlock();
  assert.equal(both.ctx.state, 'suspended', 'another gesture does not wake it');
  both.a.setSfxVolume(0.5);
  assert.equal(both.ctx.state, 'running', 'a slider up wakes it');
});

// ---------------------------------------------------------------------------------------------
// main.js wiring (source checks: main.js needs the DOM)

const MAIN = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');

/** The body of main.js function `name` (up to the next top-level function). */
function body(name) {
  const at = MAIN.indexOf('\nfunction ' + name + '(');
  assert.ok(at >= 0, name + ' exists');
  const end = MAIN.indexOf('\n}\n', at);
  return MAIN.slice(at, end);
}

test('main.js: the results fade the accents, a new run stops them', () => {
  assert.match(body('finishRun'), /audioCall\('fadeAccents'\)/, 'finishRun fades the stinger / fanfare under the reward rows');
  assert.match(body('enterRun'), /audioCall\('stopAccents'\)/, 'a new (or continued) run stops what the last one left');
});

test('main.js: the Android app starts its sound at boot, only once the saved settings are applied', () => {
  const s = body('applyAudioSettings');
  const unlock = s.indexOf("audioCall('unlock')");
  assert.ok(unlock > 0, 'applyAudioSettings unlocks in the app');
  for (const call of ['setMusicEnabled', 'setSfxEnabled', 'setMusicVolume', 'setSfxVolume']) {
    const at = s.indexOf(`audioCall('${call}'`);
    assert.ok(at > 0 && at < unlock, call + ' before the unlock (no blip of music the player switched off)');
  }
  assert.match(s, /NATIVE_APP && store !== null/, 'only in the app, only with the saved settings (not the defaults before the save loaded)');
  assert.match(body('onGesture'), /audio\.unlock\(\)/, 'gestures still unlock (the web, and a WebView that needs one)');
});

test('main.js: the boss song decoded ahead is asked for again after the app was hidden', () => {
  const r = body('onReturn');
  assert.ok(r.indexOf("audioCall('resume')") >= 0 && r.indexOf('bossSongReady = false') > r.indexOf("audioCall('resume')"), 'onReturn re-arms the boss song prepare (audio.suspend freed it)');
});

test('audio: suspend frees the boss song decoded ahead (main.js prepares it again on return)', async (t) => {
  const { a, ctx } = await setup(t);
  await playSong(a, ctx, 'zone1');
  a.prepare('boss');
  await flush();
  assert.equal(a.state().prepared, 'boss');
  assert.ok(a.state().decoded.includes('boss'));
  a.suspend();
  assert.equal(a.state().prepared, null);
  assert.deepEqual(a.state().decoded, []);
  a.resume();
  a.prepare('boss');
  await flush();
  assert.ok(a.state().decoded.includes('boss'), 'a second prepare decodes it again');
});
