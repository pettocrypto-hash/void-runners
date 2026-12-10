// Sound service (stage 4): synthesized WebAudio effects for sim events and UI, plus music.
// Music plays assets/music/<track>.mp3 when assets/music/tracks.json lists the track (see
// tools/encode-music.mjs), otherwise a procedural synthwave sequencer – so the game always has
// music and never requests a file that is missing (no 404s). No libraries, no sample files needed.
//
//   const audio = createAudio({ settings: { music, sfx } });
//   audio.unlock();                    // call from every user gesture (autoplay policy); cheap, idempotent.
//                                      // 2.0.1: also without one (the Android app at boot): a context
//                                      // that does not run then plays no effects and UI sounds until it
//                                      // runs or a gesture comes (nothing piles up on its frozen clock;
//                                      // only the song waits there and starts with the first tap)
//   audio.consume(world.events, world) // once per frame, before events.clear()
//   audio.ui(name, arg?)               // UI sounds, quieter than combat:
//     'tap' | 'pick' | 'buy' | 'error' | 'open' | 'close' | 'toggle' | 'start' | 'reroll' | 'swap'
//     'claim' (daily bonus, mining, pass) | 'mission' | 'achievement' | 'tierUp' | 'reward' (ad reward)
//     | 'purchase' (test purchase) – no argument; celebrations arriving together play one after
//     another (≤ 0.9 s), the same one again within 1.5 s rings a short chime a step higher instead
//     'count' (count-up tick, ≥ 50 ms apart; arg = progress 0..1 lifts it ≤ 4 semitones)
//     'combo' (milestone; arg = milestone index 0..6 for ×25 … ×1000, the pitch climbs with it)
//   audio.music('menu' | 'results' | 'zone1' … 'zone4' | 'boss' | 'boss4' | 'mini' | 'extract' | null, { restart })
//                                      // crossfades; a song file resumes where it stopped unless
//                                      // restart (then it begins at its tracks.json start – also
//                                      // when that song is the one playing: NOCHMAL, NEUSTART)
//   audio.has(track)                   // 2.0: can music(track) play it – a listed, working file or a
//                                      // procedural song ('mini', 'extract', 'results', 'boss4' are
//                                      // files only: false without the file, offline uncached, or
//                                      // while tracks.json is still loading)
//   audio.prefetch(track)              // download a song file early (the next zone, the boss): in
//                                      // the background, one song at a time, the wanted one first;
//                                      // only with music on and never with Data Saver
//   audio.prepare(track | null)        // decode a song ahead of a switch that is sure to come (the
//                                      // boss song shortly before the zone boss): the switch is then
//                                      // instant; kept until the next music() call, null drops it
//   audio.setIntensity(0..1)           // combat intensity: music layers and brightness
//   audio.cue(name, arg?, delay?)      // 2.3 A: DER ABGRUND's cues main.js times from the run's state:
//                                      // 'abyssAlarm' (the warden is near), 'abyssSuck' (the darkness
//                                      // closes in), 'heartbeat' (arg = urgency 0..1, one lub-dub per call),
//                                      // 2.3 D 'abyssPact' (the pact dialog opens: a short dark chord)
//                                      // – its events play on their own: 'abyssDepth' (the fall's
//                                      // rumble), 'abyssGate' (the warden's roar), 2.3 B 'wardenRage' (an
//                                      // enraged warden's snarl), 'abyssCrack' (a crack tearing open)
//   audio.setMusicDepth(0..1 | null)   // 2.3 A: the depth through an abyss block on any song: a low-pass
//                                      // opens from ~1800 Hz, the bass lifts a little; null: open again
//   audio.setMusicEnabled(on); audio.setSfxEnabled(on)
//   audio.setMusicVolume(0..1); audio.setSfxVolume(0..1)   // 2.0 Phase 7: the settings sliders
//                                      // (perceptual: gain = v², 0.5 ≈ −12 dB); also options.settings
//                                      // { musicVolume, sfxVolume }. Live, also to 0; 2.0.1: a slider
//                                      // at 0 counts as switched off (no song decoded or downloaded,
//                                      // no effect voices built, the context sleeps as with the switch)
//   audio.samplesReady() → Promise     // 2.0 Phase 7: tracks.json "samples" (Suno accents for
//                                      // evolve, extract and – on top – death) loaded and decoded
//                                      // (tests, audio lab); without them the synth plays. 2.0.1: the
//                                      // level-up plays its 1.x synth arpeggio again (user, 03.12.2026)
//   audio.stopAccents()                // 2.0.1: a new run – the last run's accents stop (~50 ms fade);
//                                      // a revive and suspend() stop them too
//   audio.fadeAccents()                // 2.0.1: the results open – the game-over stinger or victory
//                                      // fanfare fades out (0.3 s) before the reward rows sound
//   audio.duck(on)                     // overlays (level-up, pause, portal): music dips. An evolution
//                                      // picked while one covers the run (the next cards follow at
//                                      // once) keeps its fanfare and dip until the duck lifts: its
//                                      // EVOLUTION! banner waits for that moment too (ui/banner.js).
//                                      // One fanfare per batch (two held evolutions: one, like two in
//                                      // one frame); a death, a new run or the results drop it
//   audio.suspend(); audio.resume()    // app hidden / visible (saves battery); 2.0.1: a context created
//                                      // while suspended does not run before resume()
//   audio.idle(on)                     // the screen idles (battery, main.js): after IDLE_SLEEP s of
//                                      // silence the context sleeps; idle(false), any sound or song
//                                      // wakes it. With music and effects both off (switch or slider
//                                      // at 0) it always sleeps.
//   audio.state() → { ready, unlocked, track, mode: 'file' | 'synth' | null, voices, context,
//                     playing, position, fading, decoded, downloaded, prepared, sleeping,
//                     suspended, sfxEnabled, musicEnabled, ducked, played, dropped, peakVoices }
//   audio.stats() → { fired: { name: n }, dropped, peakVoices }   // mix checks (tools/audio-lab.html)
//   audio.destroy()
// options.context: an (Offline)AudioContext to use instead of creating one (tests);
// options.base: URL prefix of the music folder (default 'assets/music/').
//
// Combat mix: every sound type has its own gate; the gates of kills, hits, crits, XP, needles and
// enemy shots widen and their voices get softer as kills and hits get denser (a horde never sounds
// louder than a skirmish), and all small one-shots share a budget (SMALL_RATE per s); the most
// frequent ones vary slightly per play (VARY). Big moments (death, evolution, extraction, boss
// kills and phases, revive, a portal, the JÄGER and the zone boss arriving) dip the music briefly,
// so they cut through without being louder. tools/audio-lab.html run() checks all of it against
// real bot runs, full range and through a phone speaker model.

import { clearTimer, setEvery, setTimer } from '../core/timers.js';

const MAX_VOICES = 40; // one-shot SFX voices alive at once (low-priority sounds are dropped above)
const SFX_GAIN = 0.85;
const MUSIC_GAIN = 0.36;
const SMALL_RATE = 30; // small combat one-shots per s at most (kill, hit, crit, xp, shots, …)
const SMALL_BURST = 6;

// Mix: per-effect trim in dB on top of the recipe volumes, measured with tools/audio-lab.html run()
// (each effect after a 1 s pre-roll: a fresh compressor starts up to 13 dB low and would flatter
// short sounds). Targets, peak dBFS: frequent small combat sounds −26…−17, medium events −18…−10,
// big moments −12…−4; UI below combat: taps and toggles −30…−20, confirmations and celebrations
// −22…−12, the count tick −42…−30. Music sits underneath at about −28 dBFS RMS. Every effect but
// count is audible over the music (loudest 100 ms ≥ music − 12 LU, K-weighted); count stays under it.
// Phone rule (the same measured through a 500 Hz high-pass, a phone speaker plays nothing much
// lower): every effect but count stays ≥ music − 12 LU there too, a big moment ≥ the music. So no
// sound may get its weight from a sub-bass sine alone – each drop has a saw body an octave above.
const LEVEL_DB = {
  // 2.0 Phase 8: crit −2, chain −3, beam −3 dB – the sustained bed of a strong mid-run build (audio lab: the 4:00
  // scene was 3.9 LU over the skirmish)
  plasma: 6, plasmaStorm: 9, needle: 10, hit: 15, crit: 0, kill: 1, xp: 5, credit: 11, cache: 17,
  chain: 5, enemyFire: 8, mine: 9, magnet: 11, heal: 10, hurt: 4, wave: -1, beam: -4, blast: -3,
  levelup: 4, evolve: 13, eliteKill: -5, bossKill: -1, death: 2, revive: 14, portalOpen: 12, portalWarn: 14,
  portalEnter: 12, portalClose: 11, extract: 4.5, spawnBoss: 5, bossPhase: 1, chest: 15, bossWheel: 11, // 2.0 QA: the wheel's charge (audio lab)
  tap: 4, pick: 10, reroll: 13, buy: 9, error: 9, open: 17, close: 10, toggle: 6.5, start: 0,
  swap: 10, claim: 8, mission: 6, achievement: 9, tierUp: 6, reward: 8, purchase: 9, count: -6, combo: 7.5,
  // 2.3 A: DER ABGRUND's own sounds – set by ear from the neighbours they sound with (the fall like a boss kill, the
  // alarm like portalWarn, the roar like bossPhase, the heartbeat under the combat bed), not yet measured in the lab
  abyssDepth: 2, abyssAlarm: 9, wardenRoar: 3, heartbeat: 2, abyssSuck: 6,
  // 2.3 B/D: the warden's rage like its roar, a crack under the strikes' warning, the pact's chord like a UI moment
  wardenRage: 3, abyssCrack: 12, abyssPact: 8,
};
// 2.3 A: the abyss's cues main.js times from the run's state (cue()), and their gaps (s)
const CUE_GAP = { abyssAlarm: 2.5, abyssSuck: 1.5, heartbeat: 0.3, abyssPact: 1 }; // 2.3 D: + the pact dialog
// 2.3 A: the music's depth (setMusicDepth): a low-pass opening from DEPTH_LP[0] Hz at a block's start to DEPTH_LP[1]
// (2.3 A review: 900 Hz muffled the songs too much at a block's start – 1800)
// at its end (exponential, x^DEPTH_CURVE: the first depth is the dull one), a low shelf at DEPTH_SHELF Hz lifting the
// bass DEPTH_BASS[0] → [1] dB; DEPTH_TC the glide (s). Outside the abyss both are open (a low-pass at Nyquist and a
// shelf at 0 dB pass every song untouched).
const DEPTH_LP = [1800, 16000];
const DEPTH_CURVE = 0.6;
const DEPTH_SHELF = 160;
const DEPTH_BASS = [1.5, 4];
const DEPTH_TC = 0.6;
// The most frequent combat one-shots vary a little per play – pitch ±VARY_CENTS, level 0…−VARY_DB
// (never louder than measured) – so thousands of them over a session never turn into one repeated
// sample. The kill pop's combo climb (≤ 5 semitones) stays clearly audible over the spread.
const VARY = { kill: true, plasma: true, plasmaStorm: true, hit: true, crit: true, needle: true, enemyFire: true };
// 2.0 Phase 8: the sounds of the player's weapons (they share the weapons bus)
const WEAPON_SOUNDS = new Set(['plasma', 'plasmaStorm', 'needle', 'chain', 'wave', 'beam', 'blast', 'mine']);
const VARY_CENTS = 35;
const VARY_DB = 1.5;
// UI sounds: minimum gap per name (s, default 0.04); celebrations queue up instead of stacking.
const UI_GAP = { count: 0.05, combo: 0.2, swap: 0.12 };
const CELEBRATE = { claim: true, mission: true, achievement: true, tierUp: true, reward: true, purchase: true };
const CELEBRATE_GAP = 0.26; // s between celebrations that arrive together
const CELEBRATE_MAX_WAIT = 0.9; // a bigger pile-up drops the rest
const CELEBRATE_REPEAT = 1.5; // the same celebration again within this: a short chime, not the fanfare
const CHIME_STEPS = [2, 4, 7, 9, 12]; // each repeat rings a step higher (a row of 5 unlocks climbs)
const COMBO_STEPS = [0, 2, 4, 5, 7, 9, 12]; // semitones per milestone (×25 … ×1000)
const XP_STEPS = [0, 2, 4, 7, 9, 12, 14, 12, 9, 7, 4, 2]; // pickup streak: up and down a pentatonic
const DUCK_GAIN = 0.45;
const FADE = 0.9; // s music crossfade
const LOOKAHEAD = 0.14; // s the sequencer schedules ahead
const TICK_MS = 25;
const IDLE_TICK_MS = 100; // the sequencer's timer while the screen idles (fewer wakeups) …
const IDLE_LOOKAHEAD = 0.35; // … with a longer lookahead
const IDLE_SLEEP = 3; // s of silence on an idle screen before the context sleeps (reverb/delay tails ring out)
const MUTE_SLEEP_MS = 1200; // music and effects both switched off: the context sleeps after this (FADE first)

const mtof = (n) => 440 * Math.pow(2, (n - 69) / 12);
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
// 2.0 Phase 7: level of each accent sample (files are peak-normalised to −1 dBFS; the effect's
// LEVEL_DB trim applies on top) – set with tools/audio-lab.html like the synth recipes
const SAMPLE_VOL = { evolve: 0.13, victory: 0.37, gameover: 0.28 };
// 2.0.1: the accents (up to 3 s) end with the moment they belong to – a revive or a new run stops
// them (a short fade, no click), the results screen fades them out before its first reward row
// sounds (results.js ROW_START_MS: 0.7 s after it opens; the game-over hit peaks at +1.7 s)
const ACCENT_STOP = 0.05;
const ACCENT_FADE = 0.3;

/** True when the run's weapon `id` (base id, as in the 'fire' event) has evolved. */
function weaponEvolved(world, id) {
  const list = world && world.weapons;
  if (!list) return false;
  for (let i = 0; i < list.length; i++) if (list[i].id === id) return !!list[i].evolved;
  return false;
}

// ---------------------------------------------------------------------------------------------
// Procedural songs. One chord per bar ([semitones above the key root, 'm' | 'M']); 16 steps per bar.
// kit: drum pattern family; bass/arp: pattern names below; lead: motif in scale steps (or null).
const SONGS = {
  menu: {
    bpm: 88, root: 45, prog: [[0, 'm'], [8, 'M'], [3, 'M'], [10, 'M']],
    kit: 'soft', bass: 'pulse', arp: 'dream', lead: null, bright: 0.3, padVol: 1.2,
  },
  zone1: {
    bpm: 112, root: 45, prog: [[0, 'm'], [8, 'M'], [3, 'M'], [10, 'M']],
    kit: 'four', bass: 'octave', arp: 'up', lead: [0, null, 2, null, 4, null, 7, 4, 2, null, 0, null, 2, 4, null, null], bright: 0.55, padVol: 1,
  },
  zone2: {
    bpm: 100, root: 50, prog: [[0, 'm'], [1, 'M'], [0, 'm'], [10, 'M']],
    kit: 'half', bass: 'sync', arp: 'exotic', lead: [0, null, null, 1, null, 4, null, null, 3, null, 1, null, 0, null, null, null], bright: 0.5, padVol: 1,
  },
  zone3: {
    bpm: 124, root: 40, prog: [[0, 'm'], [8, 'M'], [5, 'm'], [11, 'M']],
    kit: 'drive', bass: 'gallop', arp: 'down', lead: [7, null, 5, null, 3, null, 2, null, 3, null, 5, null, 7, 8, 7, null], bright: 0.62, padVol: 0.9,
  },
  // 2.0 ION-STURM – the fallback for assets/music/zone4.mp3: fast, driving, a minor key with a
  // raised fourth for the electric edge
  zone4: {
    bpm: 128, root: 43, prog: [[0, 'm'], [6, 'M'], [3, 'M'], [10, 'M']],
    kit: 'drive', bass: 'octave', arp: 'down', lead: [0, null, 6, null, 7, null, 3, null, 0, 2, 3, null, 6, null, 7, null], bright: 0.7, padVol: 0.85,
  },
  boss: {
    bpm: 136, root: 48, prog: [[0, 'm'], [8, 'M'], [5, 'm'], [7, 'M']],
    kit: 'drive', bass: 'gallop', arp: 'up', lead: [0, null, 3, null, 7, null, 8, 7, 3, null, 2, null, 0, null, 2, 3], bright: 0.8, padVol: 0.8,
  },
};
const SCALE_MINOR = [0, 2, 3, 5, 7, 8, 10];
const SCALE_PHRYGIAN_DOM = [0, 1, 4, 5, 7, 8, 10];

const BASS = {
  pulse: [1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0],
  octave: [1, 0, 2, 0, 1, 0, 2, 0, 1, 0, 2, 0, 1, 0, 2, 0],
  sync: [1, 0, 0, 1, 0, 0, 2, 0, 1, 0, 0, 1, 0, 0, 2, 0],
  gallop: [1, 0, 1, 1, 1, 0, 1, 1, 1, 0, 1, 1, 2, 0, 2, 2],
};
const KITS = {
  soft: { kick: [1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0], snare: null, hat: [0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0], hat16: null },
  four: { kick: [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0], snare: [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0], hat: [0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0], hat16: [1, 1, 0, 1, 1, 1, 0, 1, 1, 1, 0, 1, 1, 1, 0, 1] },
  half: { kick: [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0], snare: [0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0], hat: [1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0], hat16: [0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1] },
  drive: { kick: [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 0], snare: [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0], hat: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1], hat16: null },
};

function chordTones(quality) {
  return quality === 'M' ? [0, 4, 7] : [0, 3, 7];
}

/** Arp note (semitones above the chord root) for a step, or null for a rest. */
function arpNote(kind, step, bar, quality) {
  const c = chordTones(quality);
  switch (kind) {
    case 'dream': {
      if (step % 2 === 1) return null;
      const seq = [0, 7, 12, c[1] + 12, 19, c[1] + 12, 12, 7];
      return seq[(step >> 1) % 8];
    }
    case 'up': {
      const seq = [0, c[1], 7, 12, c[1] + 12, 19, 24, 19];
      return seq[(step + (bar & 1) * 2) % 8];
    }
    case 'down': {
      const seq = [24, 19, c[1] + 12, 12, 7, c[1], 0, 7];
      return seq[step % 8];
    }
    case 'exotic': {
      if (step % 4 === 3) return null;
      const seq = [0, 1, 4, 7, 8, 7, 4, 1, 0, 12, 8, 7];
      return seq[(step + bar * 3) % 12];
    }
    default:
      return null;
  }
}

// ---------------------------------------------------------------------------------------------

export function createAudio(options = {}) {
  const settings = options.settings || {};
  // 2.0 Phase 7: slider position 0..1 → gain (perceptual square law)
  const volGain = (v) => (typeof v === 'number' && Number.isFinite(v) ? clamp01(v) * clamp01(v) : 1);
  const base = typeof options.base === 'string' ? options.base : 'assets/music/';
  const AC =
    typeof globalThis !== 'undefined' ? globalThis.AudioContext || globalThis.webkitAudioContext || null : null;

  let ctx = options.context || null;
  let external = !!options.context;
  let sfxEnabled = settings.sfx !== false;
  let musicEnabled = settings.music !== false;
  let sfxVol = volGain(settings.sfxVolume);
  let musicVol = volGain(settings.musicVolume);
  let unlocked = external; // an injected context needs no gesture
  let suspended = false; // app hidden (suspend/resume)
  let sleeping = false; // context suspended because nothing can be heard (idle screen, or all sound off)
  let quietFrom = -1; // ctx time the silence on an idle screen began
  let idleOn = false; // main.js reports an idle screen (idle(on))
  let muteTimer = 0;
  let destroyed = false;
  let voices = 0;
  let ducked = false;
  // 2.0.1: an evolution came while the duck was on – its fanfare plays as it lifts. A flag, not a count:
  // evolutions from consecutive card sets (a chest, then level-ups) share one fanfare at the first of
  // their banners (ui/banner.js shows them one after another), as two in one frame share the gate
  let evolveHeld = false;
  // 2.0.1: unlocked without a gesture while the context does not run (see unlock): nothing is scheduled
  let waitRunning = false;
  // 2.0.1: a slider at 0 counts as switched off (battery, memory): no song decoded or downloaded, no
  // effect voices, and with both silent the context sleeps – the buses alone would only mute them
  const musicAudible = () => musicEnabled && musicVol > 0;
  const sfxAudible = () => sfxEnabled && sfxVol > 0;

  // graph
  let master = null;
  let sfxBus = null;
  let weaponBus = null; // 2.0 Phase 8: the weapons' own sounds (WEAPON_SOUNDS); its gain follows their rate
  let weaponEnv = 0; // weapon sounds, decaying like killEnv (≈ rate × 0.5 s)
  let weaponGain = 1;
  let musicBus = null;
  let musicDuck = null;
  let musicDip = null; // short dips under big stingers (death, evolution, extraction …)
  // 2.3 A: the abyss's depth on the music (setMusicDepth): behind musicDip once first asked for, else not in the chain
  let depthLp = null;
  let depthShelf = null;
  let depthX = -1; // 0…1 through a block; -1: none
  let musicFilter = null;
  let pump = null; // sidechain-style gain for pad + bass
  let reverbIn = null;
  let delayIn = null;
  let noiseBuf = null;

  // per-effect trim buses (LEVEL_DB) and the bus the recipe currently playing writes to
  const trims = new Map();
  let curDest = null;
  let curTrim = 1;
  // per-play variation of the recipe playing now (VARY): detune in cents, its frequency ratio, level
  let curDetune = 0;
  let curRatio = 1;
  let curVar = 1;

  // throttles (ctx time of the last play per key)
  const lastAt = Object.create(null);
  let xpStreak = 0;
  let xpLast = -1;
  let magnetUntil = -1; // the XP rush after a magnet pickup bypasses the small-sound budget
  // combat density: kills and hits in the last ~0.5 s (decaying sums), kills since the last kill sound
  let killEnv = 0;
  let hitEnv = 0;
  let pendingKills = 0;
  let lastKillAt = -1;
  let lastConsume = -1;
  let budget = SMALL_BURST; // small-sound tokens (SMALL_RATE per s, at most SMALL_BURST)
  let celebrateNext = 0; // ctx time the next queued celebration may start
  const uiKeys = Object.create(null); // gate keys of the UI sounds
  const celebrateLast = Object.create(null); // celebration → ctx time it last played
  const celebrateRun = Object.create(null); // celebration → repeats in its current row
  // stats for mix checks
  const fired = Object.create(null);
  let played = 0;
  let dropped = 0;
  let peakVoices = 0;

  // music state
  let wantTrack = null;
  let curTrack = null;
  let curMode = null; // 'file' | 'synth'
  let manifest = null; // Set of available track ids, or null while unknown
  let versions = {}; // track → content hash from tracks.json (?v= cache busting)
  let mix = {}; // track → { start, gainDb } from tracks.json
  let manifestLoading = null;
  const bytes = new Map(); // track → compressed MP3 (ArrayBuffer) | null (failed)
  const loading = new Map(); // track → Promise<boolean> (download)
  const decoded = new Map(); // track → AudioBuffer, only while audible (or wanted, or prepared)
  const decoding = new Map(); // track → Promise<AudioBuffer | null>
  const positions = new Map(); // track → s where it stopped (resume)
  const prefetchQueue = []; // songs to download in the background, one at a time (request order)
  // 2.0 Phase 7 accent samples (tracks.json "samples": id → version; files fx-<id>.mp3)
  let sampleVersions = {};
  const sampleBytes = new Map(); // id → ArrayBuffer | null (failed)
  const sampleBufs = new Map(); // id → AudioBuffer | null (undecodable)
  const sampleLoads = new Map(); // id → Promise (download + decode)
  const sampleVoices = new Map(); // id → { src, g } of the instance playing
  let pinned = null; // the song prepare() decoded ahead; kept until the next music() call
  let curVoice = null; // the audible song file { track, src, gain, buf, offset, at, ls, le }
  const fading = new Set(); // voices still fading out
  let wantRestart = false;
  let intensity = 0.3;
  let intensityTarget = 0.3;

  // sequencer
  let song = null;
  let seqTimer = 0;
  let nextStepTime = 0;
  let stepIndex = 0;
  let seqGain = null;

  function build() {
    if (ctx && master) return true;
    if (!ctx) {
      if (!AC) return false;
      try {
        ctx = new AC({ latencyHint: 'interactive' });
      } catch {
        try {
          ctx = new AC();
        } catch {
          ctx = null;
          return false;
        }
      }
      // 2.0.1: created while the app is hidden (an unlock without a gesture – the Android app's WebView
      // starts a context running at once): it must not run in the background, resume() starts it
      if (suspended && typeof ctx.suspend === 'function') ctx.suspend().catch(() => {});
    }
    master = ctx.createGain();
    master.gain.value = 0.9;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.knee.value = 10;
    comp.ratio.value = 4;
    comp.attack.value = 0.003;
    comp.release.value = 0.18;
    master.connect(comp);
    comp.connect(ctx.destination);

    sfxBus = ctx.createGain();
    sfxBus.gain.value = sfxEnabled ? SFX_GAIN * sfxVol : 0;
    sfxBus.connect(master);
    weaponBus = ctx.createGain();
    weaponBus.gain.value = 1;
    weaponBus.connect(sfxBus);

    musicBus = ctx.createGain();
    musicBus.gain.value = musicEnabled ? MUSIC_GAIN * musicVol : 0;
    musicDuck = ctx.createGain();
    musicDuck.gain.value = ducked ? DUCK_GAIN : 1; // a duck asked for before the first gesture holds
    musicDip = ctx.createGain();
    musicDip.gain.value = 1;
    musicBus.connect(musicDuck);
    musicDuck.connect(musicDip);
    musicDip.connect(master);

    musicFilter = ctx.createBiquadFilter();
    musicFilter.type = 'lowpass';
    musicFilter.frequency.value = 4000;
    musicFilter.Q.value = 0.6;
    seqGain = ctx.createGain();
    seqGain.gain.value = 0;
    musicFilter.connect(seqGain);
    seqGain.connect(musicBus);
    pump = ctx.createGain();
    pump.gain.value = 1;
    pump.connect(musicFilter);

    // noise source material (1 s, reused by every noise voice)
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;

    // reverb: generated impulse response (decaying stereo noise)
    const conv = ctx.createConvolver();
    const len = Math.floor(ctx.sampleRate * 2.2);
    const ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const b = ir.getChannelData(ch);
      for (let i = 0; i < len; i++) b[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2);
    }
    conv.buffer = ir;
    reverbIn = ctx.createGain();
    reverbIn.gain.value = 1;
    const revOut = ctx.createGain();
    revOut.gain.value = 0.32;
    reverbIn.connect(conv);
    conv.connect(revOut);
    revOut.connect(master);

    // tempo delay for the arp (time set per song)
    delayIn = ctx.createGain();
    delayIn.gain.value = 0.32;
    const delay = ctx.createDelay(1.5);
    delay.delayTime.value = 0.4;
    const fb = ctx.createGain();
    fb.gain.value = 0.34;
    const dlp = ctx.createBiquadFilter();
    dlp.type = 'lowpass';
    dlp.frequency.value = 2600;
    delayIn.connect(delay);
    delay.connect(dlp);
    dlp.connect(fb);
    fb.connect(delay);
    dlp.connect(musicFilter);
    delayIn.delay = delay;
    if (depthX >= 0) applyDepth(); // 2.3 A: an abyss run asked for its depth before the first gesture
    pumpSamples(); // bytes fetched before the context existed decode now
    return true;
  }

  // ---------------------------------------------------------------------------------------------
  // voice primitives
  function canPlay(priority) {
    if (voices < MAX_VOICES || priority >= 2) return true;
    dropped++;
    return false;
  }

  /** Runs recipe `name` with its voices routed through the effect's trim bus. */
  function fire(name, t, a, b, c) {
    let bus = trims.get(name);
    if (bus === undefined) {
      bus = ctx.createGain();
      bus.gain.value = Math.pow(10, (LEVEL_DB[name] || 0) / 20);
      bus.connect(WEAPON_SOUNDS.has(name) && weaponBus ? weaponBus : sfxBus);
      trims.set(name, bus);
    }
    curDest = bus;
    curTrim = bus.gain.value;
    if (WEAPON_SOUNDS.has(name)) weaponEnv += 1; // 2.0 Phase 8: the weapon-sound rate
    if (VARY[name] === true) {
      curDetune = (Math.random() * 2 - 1) * VARY_CENTS;
      curRatio = Math.pow(2, curDetune / 1200);
      curVar = Math.pow(10, (-Math.random() * VARY_DB) / 20);
    }
    fired[name] = (fired[name] | 0) + 1;
    played++;
    try {
      fx[name](t, a, b, c);
    } finally {
      curDest = null;
      curTrim = 1;
      curDetune = 0;
      curRatio = 1;
      curVar = 1;
    }
  }

  /** Music dips to `depth` (linear) for `hold` s under a big stinger, then swells back. */
  function dip(depth, hold) {
    if (!musicDip) return;
    const t = ctx.currentTime;
    const g = musicDip.gain;
    g.cancelScheduledValues(t);
    g.setValueAtTime(g.value, t);
    g.setTargetAtTime(depth, t, 0.04);
    g.setTargetAtTime(1, t + hold, 0.4);
  }

  /** Oscillator voice with an exponential envelope; optional filter sweep and reverb send. */
  function tone(t, type, f0, f1, dur, vol, o) {
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) osc.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + (o && o.glide ? o.glide : dur));
    const detune = (o && o.detune ? o.detune : 0) + curDetune;
    if (detune !== 0) osc.detune.setValueAtTime(detune, t);
    const g = ctx.createGain();
    const attack = (o && o.attack) || 0.003;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol * curVar), t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    let head = osc;
    if (o && o.filter) {
      const f = ctx.createBiquadFilter();
      f.type = o.filter;
      f.frequency.setValueAtTime(o.ff0 || 2000, t);
      if (o.ff1) f.frequency.exponentialRampToValueAtTime(o.ff1, t + dur);
      f.Q.value = o.q || 0.8;
      osc.connect(f);
      head = f;
    }
    head.connect(g);
    g.connect((o && o.dest) || curDest || sfxBus);
    if (o && o.send) {
      const s = ctx.createGain();
      s.gain.value = o.send * curTrim;
      g.connect(s);
      s.connect(reverbIn);
    }
    osc.start(t);
    osc.stop(t + dur + 0.05);
    if (++voices > peakVoices) peakVoices = voices;
    osc.onended = () => {
      voices--;
      g.disconnect();
    };
    return osc;
  }

  /** Filtered noise voice. */
  function noise(t, dur, vol, o) {
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = (o && o.type) || 'bandpass';
    f.frequency.setValueAtTime(((o && o.f0) || 2000) * curRatio, t);
    if (o && o.f1) f.frequency.exponentialRampToValueAtTime(o.f1 * curRatio, t + dur);
    f.Q.value = (o && o.q) || 0.9;
    const g = ctx.createGain();
    const attack = (o && o.attack) || 0.002;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol * curVar), t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f);
    f.connect(g);
    g.connect((o && o.dest) || curDest || sfxBus);
    if (o && o.send) {
      const s = ctx.createGain();
      s.gain.value = o.send * curTrim;
      g.connect(s);
      s.connect(reverbIn);
    }
    src.start(t, Math.random() * 0.8);
    src.stop(t + dur + 0.05);
    if (++voices > peakVoices) peakVoices = voices;
    src.onended = () => {
      voices--;
      g.disconnect();
    };
    return src;
  }

  function gate(key, gap, t) {
    const prev = lastAt[key];
    if (prev !== undefined && t - prev < gap) return false;
    lastAt[key] = t;
    return true;
  }

  /** gate() for a small combat one-shot: also needs a free voice and a budget token. */
  function small(key, gap, t) {
    const prev = lastAt[key];
    if (prev !== undefined && t - prev < gap) return false;
    if (!canPlay(0)) return false;
    if (budget < 1) {
      dropped++;
      return false;
    }
    budget -= 1;
    lastAt[key] = t;
    return true;
  }

  /** Short form of a celebration repeated in a row: two bells, a step higher with each repeat. */
  function chime(t, base, repeat) {
    const n = base + CHIME_STEPS[Math.min(CHIME_STEPS.length, repeat) - 1];
    tone(t, 'sine', mtof(n), mtof(n), 0.35, 0.032, { send: 0.4 });
    tone(t + 0.05, 'sine', mtof(n + 7), mtof(n + 7), 0.42, 0.022, { send: 0.45 });
  }

  // ---------------------------------------------------------------------------------------------
  // effect recipes (t = start time)
  const fx = {
    plasma(t) {
      tone(t, 'square', 1300, 380, 0.075, 0.032, { filter: 'lowpass', ff0: 5200, ff1: 1400 });
    },
    plasmaStorm(t) {
      tone(t, 'sawtooth', 1500, 300, 0.09, 0.03, { filter: 'lowpass', ff0: 6000, ff1: 1200 });
      tone(t + 0.012, 'square', 900, 260, 0.08, 0.018);
    },
    needle(t) {
      tone(t, 'triangle', 2600, 1700, 0.045, 0.022);
    },
    hit(t, v) {
      noise(t, 0.035, 0.035 * (v > 0 ? v : 1), { type: 'bandpass', f0: 2500, q: 1.3 });
    },
    crit(t, v) {
      // a bright metallic ting over a sharp click: crits stand out from the hit and kill bed
      const k = v > 0 ? v : 1;
      tone(t, 'sine', 2960, 2890, 0.12, 0.04 * k);
      tone(t, 'sine', 4170, 4100, 0.075, 0.02 * k);
      tone(t, 'square', 1900, 950, 0.04, 0.018 * k, { filter: 'highpass', ff0: 900 });
      noise(t, 0.03, 0.04 * k, { type: 'highpass', f0: 5000 });
    },
    kill(t, pitch, weight) {
      tone(t, 'triangle', 560 * pitch, 160 * pitch, 0.09, 0.06 * weight);
      noise(t, 0.06, 0.035 * weight, { type: 'bandpass', f0: 1900 * pitch, q: 1.1 });
    },
    eliteKill(t) {
      tone(t, 'sawtooth', 320, 55, 0.4, 0.13, { filter: 'lowpass', ff0: 2600, ff1: 180 });
      noise(t, 0.35, 0.12, { type: 'lowpass', f0: 3200, f1: 260, send: 0.25 });
      tone(t, 'sine', 95, 38, 0.35, 0.22);
    },
    bossKill(t, big) {
      const k = big ? 1 : 0.7;
      const v = big ? 1 : 0.75; // a JÄGER falls a size smaller than a zone boss
      tone(t, 'sine', 110, 28, 1.3 * k, 0.4 * v, { send: 0.3 });
      noise(t, 1.5 * k, 0.32 * v, { type: 'lowpass', f0: 5200, f1: 160, send: 0.55 });
      tone(t + 0.02, 'sawtooth', 220, 40, 0.9 * k, 0.12 * v, { filter: 'lowpass', ff0: 3000, ff1: 150 });
      if (big) {
        const notes = [60, 63, 67, 72];
        for (let i = 0; i < notes.length; i++) tone(t + 0.25 + i * 0.09, 'square', mtof(notes[i]), mtof(notes[i]), 0.5, 0.04, { send: 0.4 });
      }
    },
    xp(t, semis, v) {
      const f = 1320 * Math.pow(2, (semis || 0) / 12);
      tone(t, 'sine', f, f * 1.5, 0.07, 0.04 * (v > 0 ? v : 1), { glide: 0.03 });
    },
    credit(t) {
      tone(t, 'square', 1976, 1976, 0.05, 0.022, { filter: 'lowpass', ff0: 7000 });
      tone(t + 0.055, 'square', 2637, 2637, 0.1, 0.022, { filter: 'lowpass', ff0: 7000 });
    },
    cache(t) {
      for (let i = 0; i < 6; i++) tone(t + i * 0.045, 'square', mtof(84 + [0, 4, 7, 12, 16, 19][i]), mtof(84 + [0, 4, 7, 12, 16, 19][i]), 0.12, 0.022, { send: 0.2 });
    },
    heal(t) {
      const n = [72, 76, 79, 84];
      for (let i = 0; i < n.length; i++) tone(t + i * 0.05, 'sine', mtof(n[i]), mtof(n[i]), 0.2, 0.045, { send: 0.25 });
    },
    magnet(t) {
      // a rising vacuum whoosh (two beating saws, swelling noise) that lands on a ping as the XP rush starts
      tone(t, 'sawtooth', 110, 880, 0.62, 0.03, { attack: 0.18, glide: 0.55, detune: -12, filter: 'lowpass', ff0: 500, ff1: 4200 });
      tone(t, 'sawtooth', 112, 900, 0.62, 0.03, { attack: 0.18, glide: 0.55, detune: 12, filter: 'lowpass', ff0: 500, ff1: 4200 });
      noise(t, 0.65, 0.05, { type: 'bandpass', f0: 350, f1: 5500, q: 2.4, attack: 0.3, send: 0.2 });
      tone(t + 0.5, 'sine', 1760, 2637, 0.16, 0.025, { glide: 0.06, send: 0.3 });
    },
    levelup(t) {
      // the 1.x arpeggio: 2.0.1 dropped the Phase 7 Suno accent here – it did not fit the cards
      // appearing (user, 03.12.2026: "das was wir zuvor hatten war eigentlich ganz ok")
      const n = [60, 64, 67, 72, 76, 79, 84];
      for (let i = 0; i < n.length; i++) tone(t + i * 0.045, 'square', mtof(n[i]), mtof(n[i]), 0.22, 0.035, { filter: 'lowpass', ff0: 6000, send: 0.3 });
      tone(t, 'sine', 130, 60, 0.35, 0.18);
      noise(t + 0.1, 0.5, 0.03, { type: 'highpass', f0: 6000, f1: 9000, send: 0.4 });
    },
    evolve(t) {
      if (sample('evolve', t, SAMPLE_VOL.evolve, { send: 0.2 })) return; // 2.0 Phase 7: Suno accent
      const chord = [48, 55, 60, 64, 67, 72];
      for (let i = 0; i < chord.length; i++) {
        tone(t, 'sawtooth', mtof(chord[i]), mtof(chord[i]), 1.4, 0.03, { attack: 0.25, detune: i % 2 ? 9 : -9, filter: 'lowpass', ff0: 900, ff1: 5000, send: 0.45 });
      }
      noise(t, 1.1, 0.05, { type: 'bandpass', f0: 500, f1: 8000, q: 1.5, attack: 0.6, send: 0.5 });
      const bells = [84, 88, 91, 96];
      for (let i = 0; i < bells.length; i++) tone(t + 0.6 + i * 0.08, 'sine', mtof(bells[i]), mtof(bells[i]), 0.6, 0.04, { send: 0.5 });
    },
    hurt(t) {
      tone(t, 'sawtooth', 170, 55, 0.17, 0.13, { filter: 'lowpass', ff0: 1300, ff1: 200 });
      noise(t, 0.12, 0.09, { type: 'lowpass', f0: 1600 });
    },
    death(t) {
      tone(t, 'sawtooth', 640, 35, 1.3, 0.12, { filter: 'lowpass', ff0: 4000, ff1: 120, send: 0.4 });
      tone(t, 'square', 320, 24, 1.1, 0.06, { detune: 30 });
      noise(t, 1.2, 0.16, { type: 'lowpass', f0: 4000, f1: 120, send: 0.5 });
      tone(t, 'sine', 90, 30, 0.9, 0.3);
      sample('gameover', t + 0.05, SAMPLE_VOL.gameover); // 2.0 Phase 7: the Suno stinger on top of the blast
    },
    revive(t, auto) {
      tone(t, 'sawtooth', 120, 1400, 0.6, 0.06, { filter: 'lowpass', ff0: 600, ff1: 6000, send: 0.4 });
      const n = auto ? [57, 64, 69, 73, 76] : [60, 64, 67, 72];
      for (let i = 0; i < n.length; i++) tone(t + 0.35 + i * 0.06, 'square', mtof(n[i]), mtof(n[i]), 0.5, 0.035, { send: 0.45 });
    },
    chain(t, evo) {
      noise(t, 0.15, 0.07, { type: 'bandpass', f0: evo ? 4200 : 3200, q: 2.2 });
      tone(t, 'sawtooth', evo ? 140 : 110, 85, 0.15, 0.05, { filter: 'bandpass', ff0: 1500, q: 3 });
    },
    wave(t, evo) {
      // the sub drop carries the weight on headphones; a saw an octave above falls with it through
      // a closing low-pass – the body a phone speaker (nothing below ~400 Hz) still plays
      tone(t, 'sine', evo ? 160 : 140, 42, evo ? 0.45 : 0.32, 0.12);
      tone(t, 'sawtooth', evo ? 320 : 280, 84, evo ? 0.3 : 0.22, 0.1, { filter: 'lowpass', ff0: 2400, ff1: 400 });
      noise(t, evo ? 0.4 : 0.3, 0.06, { type: 'lowpass', f0: 2000, f1: 180 });
    },
    beam(t, evo) {
      tone(t, 'sawtooth', evo ? 1700 : 2300, evo ? 110 : 170, 0.24, 0.07, { filter: 'lowpass', ff0: 6500, ff1: 700 });
      noise(t, 0.2, 0.05, { type: 'highpass', f0: 3200 });
      tone(t, 'sine', 85, 40, 0.22, 0.12);
    },
    mine(t) {
      tone(t, 'square', 1500, 1500, 0.035, 0.016, { filter: 'lowpass', ff0: 5000 });
    },
    // 2.0 ION-STURM: a strike – crack, crackle and rumble (close: the player stood in it, louder)
    strike(t, close) {
      noise(t, 0.07, close ? 0.17 : 0.11, { type: 'highpass', f0: 2600 });
      tone(t, 'sawtooth', 2600, 320, 0.12, close ? 0.06 : 0.04, { filter: 'bandpass', ff0: 3200, q: 1.4 });
      noise(t + 0.03, 0.75, close ? 0.15 : 0.09, { type: 'lowpass', f0: 1900, f1: 110, send: 0.35 });
      tone(t + 0.03, 'sine', 92, 34, 0.55, close ? 0.13 : 0.08);
      tone(t + 0.03, 'sawtooth', 184, 60, 0.35, 0.05, { filter: 'lowpass', ff0: 1600, ff1: 300 }); // phone body
    },
    // 2.0 Phase 5 abilities: NEON NOVA boom with a bright sweep, PHANTOM DASH whoosh, VOID STORM rumble
    // that rises, a soft pulse per storm tick and a two-note chime when an ability is ready again
    abNova(t) {
      tone(t, 'sine', 120, 38, 0.6, 0.16);
      tone(t, 'sawtooth', 240, 70, 0.4, 0.1, { filter: 'lowpass', ff0: 3000, ff1: 300 });
      tone(t, 'square', 600, 2400, 0.25, 0.03, { filter: 'lowpass', ff0: 5000, send: 0.4 });
      noise(t, 0.45, 0.12, { type: 'lowpass', f0: 3000, f1: 200, send: 0.3 });
    },
    // levels from the audio lab (Phase 7): the dash sits with the medium sounds, the storm and its
    // tick carry a mid band so a phone speaker (no sub-bass) still hears them
    abDash(t) {
      noise(t, 0.22, 0.18, { type: 'bandpass', f0: 600, f1: 5200, q: 1.8 });
      tone(t, 'triangle', 420, 1300, 0.16, 0.1, { filter: 'lowpass', ff0: 4000 });
    },
    abStorm(t) {
      tone(t, 'sawtooth', 55, 160, 0.9, 0.1, { filter: 'lowpass', ff0: 300, ff1: 2400, send: 0.4 });
      noise(t, 1.1, 0.16, { type: 'bandpass', f0: 200, f1: 3000, q: 1.2, attack: 0.2, send: 0.5 });
      tone(t, 'sine', 70, 45, 0.8, 0.12);
      tone(t, 'sawtooth', 330, 990, 0.85, 0.15, { filter: 'bandpass', ff0: 1100, q: 0.8, send: 0.4 }); // phone band
    },
    // 2.0 QA master effects: NOVA's echo (a softer, lower boom), DASH's end blast (a short punch with a
    // swish), STORM's collapse (an inward suck, then a heavy hit)
    abNovaEcho(t) {
      tone(t, 'sine', 95, 34, 0.45, 0.11);
      tone(t, 'sawtooth', 190, 60, 0.3, 0.06, { filter: 'lowpass', ff0: 2200, ff1: 260 });
      noise(t, 0.35, 0.08, { type: 'lowpass', f0: 2200, f1: 180, send: 0.35 });
    },
    abDashBlast(t) {
      noise(t, 0.12, 0.12, { type: 'bandpass', f0: 3800, f1: 900, q: 1.6 });
      tone(t, 'sine', 140, 52, 0.22, 0.12);
      tone(t, 'triangle', 620, 240, 0.12, 0.06, { filter: 'lowpass', ff0: 3000 });
    },
    abStormCollapse(t) {
      tone(t, 'sawtooth', 1400, 180, 0.28, 0.05, { filter: 'bandpass', ff0: 1200, q: 1.2, send: 0.3 });
      noise(t, 0.28, 0.1, { type: 'bandpass', f0: 4200, f1: 400, q: 1.4 });
      tone(t + 0.26, 'sine', 80, 30, 0.7, 0.16);
      tone(t + 0.26, 'sawtooth', 240, 70, 0.45, 0.08, { filter: 'lowpass', ff0: 2400, ff1: 260 }); // phone body
      noise(t + 0.26, 0.6, 0.12, { type: 'lowpass', f0: 2600, f1: 160, send: 0.45 });
    },
    voidTick(t) {
      tone(t, 'sine', 160, 90, 0.18, 0.05, { filter: 'lowpass', ff0: 1200 });
      tone(t, 'triangle', 760, 520, 0.09, 0.05, { filter: 'lowpass', ff0: 2600 }); // phone band
    },
    abReady(t) {
      tone(t, 'sine', 1046, 1046, 0.12, 0.045, { send: 0.3 });
      tone(t + 0.07, 'sine', 1568, 1568, 0.16, 0.038, { send: 0.3 });
    },
    // 2.0 PHALANX: a hit glances off the shield – a short metallic ting
    block(t) {
      tone(t, 'triangle', 2100, 1650, 0.09, 0.05, { filter: 'bandpass', ff0: 2400, q: 3 });
      tone(t, 'square', 3150, 2900, 0.05, 0.017, { filter: 'lowpass', ff0: 6000 });
    },
    // the warning of a storm volley: a dry crackle that rises (the strikes follow ~1 s later)
    stormWarn(t) {
      noise(t, 0.32, 0.08, { type: 'bandpass', f0: 1800, f1: 5200, q: 2.5, attack: 0.08 });
      tone(t, 'square', 1240, 1660, 0.22, 0.02, { filter: 'lowpass', ff0: 5000 });
    },
    // 2.0 TEMPEST (zone-4 boss): its strikes crack deeper and roll longer than the zone's, under an ion
    // whine; the lightning wheel charges with a rising buzz until its spokes go live; the storm eye
    // closes with a sinking roar
    bossStrike(t, close) {
      tone(t, 'sawtooth', 3400, 900, 0.09, close ? 0.05 : 0.035, { filter: 'bandpass', ff0: 3600, q: 2 });
      noise(t, 0.06, close ? 0.16 : 0.11, { type: 'highpass', f0: 2200 });
      noise(t + 0.04, 1.1, close ? 0.17 : 0.11, { type: 'lowpass', f0: 1500, f1: 70, send: 0.45 });
      tone(t + 0.04, 'sine', 74, 28, 0.8, close ? 0.15 : 0.1);
      tone(t + 0.04, 'sawtooth', 148, 46, 0.5, 0.06, { filter: 'lowpass', ff0: 1300, ff1: 220 }); // phone body
    },
    bossWheel(t) {
      tone(t, 'sawtooth', 110, 440, 0.55, 0.05, { filter: 'bandpass', ff0: 900, q: 2.5, attack: 0.15, send: 0.35 });
      tone(t, 'square', 220, 880, 0.55, 0.018, { filter: 'lowpass', ff0: 3000, attack: 0.15 });
      noise(t + 0.5, 0.25, 0.08, { type: 'bandpass', f0: 2800, q: 1.5 });
    },
    bossEye(t) {
      noise(t, 1.4, 0.13, { type: 'lowpass', f0: 2400, f1: 160, attack: 0.3, send: 0.55 });
      tone(t, 'sawtooth', 260, 65, 1.3, 0.07, { filter: 'lowpass', ff0: 1800, ff1: 200, attack: 0.25, send: 0.4 });
      tone(t, 'sine', 58, 40, 1.2, 0.12, { attack: 0.3 });
    },
    // 2.0 PHALANX: its mines – a metallic arming click, then a hard, short detonation
    bossMine(t) {
      tone(t, 'square', 2600, 2600, 0.025, 0.02, { filter: 'lowpass', ff0: 6000 });
      tone(t + 0.03, 'triangle', 900, 240, 0.12, 0.06, { filter: 'bandpass', ff0: 1200, q: 2 });
      noise(t + 0.03, 0.28, 0.12, { type: 'bandpass', f0: 1400, f1: 300, q: 1.1 });
      tone(t + 0.03, 'sine', 130, 48, 0.3, 0.12);
    },
    blast(t, evo) {
      if (evo) tone(t, 'sawtooth', 90, 900, 0.12, 0.04, { filter: 'lowpass', ff0: 400, ff1: 3000 });
      const t0 = evo ? t + 0.1 : t;
      tone(t0, 'sine', 115, 34, 0.42, 0.14);
      tone(t0, 'sawtooth', 230, 68, 0.3, 0.12, { filter: 'lowpass', ff0: 2400, ff1: 400 }); // phone body
      noise(t0, 0.38, 0.13, { type: 'lowpass', f0: 2600, f1: 200, send: 0.15 });
    },
    enemyFire(t) {
      tone(t, 'triangle', 600, 340, 0.08, 0.022); // above the phone speaker's roll-off
    },
    portalOpen(t, final) {
      const n = final ? [64, 68, 71, 76, 80] : [60, 67, 72, 79];
      for (let i = 0; i < n.length; i++) tone(t + i * 0.07, 'sine', mtof(n[i]), mtof(n[i] + 0.3), 0.9, 0.035, { attack: 0.05, send: 0.55 });
      noise(t, 0.9, 0.035, { type: 'bandpass', f0: 400, f1: 6000, q: 1.6, attack: 0.3, send: 0.5 });
    },
    portalWarn(t) {
      tone(t, 'square', 880, 880, 0.09, 0.03, { filter: 'lowpass', ff0: 4000 });
      tone(t + 0.13, 'square', 660, 660, 0.12, 0.03, { filter: 'lowpass', ff0: 4000 });
    },
    portalEnter(t) {
      tone(t, 'sawtooth', 160, 2200, 0.45, 0.05, { filter: 'lowpass', ff0: 600, ff1: 7000, send: 0.4 });
      noise(t, 0.45, 0.04, { type: 'bandpass', f0: 300, f1: 6000, q: 2 });
    },
    portalClose(t, reason) {
      if (reason === 2) return; // the extraction sound covers it
      tone(t, 'sine', reason === 1 ? 900 : 700, 120, 0.4, 0.04, { send: 0.3 });
    },
    extract(t) {
      if (sample('victory', t, SAMPLE_VOL.victory, { send: 0.2 })) return; // 2.0 Phase 7: Suno fanfare
      tone(t, 'sawtooth', 110, 3000, 0.8, 0.07, { filter: 'lowpass', ff0: 500, ff1: 8000, send: 0.5 });
      const n = [60, 67, 72, 76, 79, 84];
      for (let i = 0; i < n.length; i++) tone(t + 0.5 + i * 0.05, 'square', mtof(n[i]), mtof(n[i]), 0.8, 0.03, { send: 0.55 });
      noise(t, 0.9, 0.06, { type: 'highpass', f0: 1500, f1: 9000, attack: 0.7, send: 0.6 });
      tone(t + 0.8, 'sine', 140, 40, 0.6, 0.25);
    },
    spawnBoss(t, kind) {
      const reps = kind === 2 ? 3 : 2;
      const siren = kind === 2 ? 0.05 : 0.075; // the JÄGER has no sub landing: its siren carries it
      for (let i = 0; i < reps; i++) {
        tone(t + i * 0.42, 'sawtooth', 440, 440, 0.2, siren, { filter: 'lowpass', ff0: 2400, send: 0.3 });
        tone(t + i * 0.42 + 0.2, 'sawtooth', 330, 330, 0.2, siren, { filter: 'lowpass', ff0: 2400, send: 0.3 });
      }
      tone(t, 'sawtooth', 55, 52, reps * 0.42 + 0.5, 0.09, { attack: 0.2, filter: 'lowpass', ff0: 300 });
      tone(t, 'sawtooth', 110, 104, reps * 0.42 + 0.5, 0.07, { attack: 0.2, filter: 'lowpass', ff0: 1400 }); // the drone an octave up: phones hear it
      if (kind === 2) {
        // the zone boss lands with weight: a sub drop, and a saw body falling with it for phone speakers
        tone(t, 'sine', 70, 28, 1.4, 0.16, { send: 0.3 });
        tone(t, 'sawtooth', 140, 56, 1.1, 0.13, { filter: 'lowpass', ff0: 1800, ff1: 350, send: 0.3 });
      }
    },
    bossPhase(t, kind, phase) {
      const mini = kind === 1;
      const v = mini ? 0.8 : 1;
      tone(t, 'sine', 100, 30, mini ? 0.5 : 0.7, 0.24 * v, { send: 0.3 });
      tone(t, 'sawtooth', 200, 60, mini ? 0.4 : 0.55, 0.15 * v, { filter: 'lowpass', ff0: 2400, ff1: 300 }); // phone body
      tone(t, 'sawtooth', 90, 60, mini ? 0.45 : 0.6, 0.09 * v, { filter: 'lowpass', ff0: 1200, ff1: 200, detune: 25 });
      noise(t, mini ? 0.4 : 0.6, 0.12 * v, { type: 'lowpass', f0: 3000, f1: 200, send: 0.4 });
      // a zone boss's last phase snarls upward
      if (!mini && phase >= 2) tone(t + 0.08, 'sawtooth', 70, 150, 0.8, 0.07, { detune: -20, filter: 'lowpass', ff0: 400, ff1: 1800 });
    },
    chest(t) {
      const n = [72, 76, 79, 84, 88, 91];
      for (let i = 0; i < n.length; i++) tone(t + i * 0.055, 'square', mtof(n[i]), mtof(n[i]), 0.16, 0.025, { filter: 'lowpass', ff0: 7000, send: 0.3 });
      tone(t + 0.35, 'sine', mtof(96), mtof(96), 0.9, 0.04, { send: 0.6 });
    },
    // 2.3 A: DER ABGRUND. Each has its weight in the mid range too (a saw body, a band of noise): a phone speaker
    // plays nothing much under 500 Hz, the sub alone would be silent there
    abyssDepth(t) {
      // the fall to a new depth: a sub sweeping down under a rumble of filtered noise, a saw body falling with it and
      // a whistle of air rushing past
      tone(t, 'sine', 92, 30, 1.5, 0.3, { attack: 0.04, send: 0.3 });
      tone(t, 'sawtooth', 184, 58, 1.3, 0.11, { attack: 0.03, filter: 'lowpass', ff0: 2400, ff1: 300, send: 0.35 });
      noise(t, 1.5, 0.2, { type: 'lowpass', f0: 900, f1: 120, q: 0.9, attack: 0.08, send: 0.45 });
      noise(t, 1.1, 0.06, { type: 'bandpass', f0: 4200, f1: 600, q: 1.4, attack: 0.05, send: 0.4 });
    },
    abyssAlarm(t) {
      // the warden is near: a two-tone alarm pulsing four times over a low drone (the drone an octave up for phones)
      for (let i = 0; i < 4; i++) {
        tone(t + i * 0.5, 'square', 698, 698, 0.22, 0.028, { filter: 'lowpass', ff0: 3200, send: 0.3 });
        tone(t + i * 0.5 + 0.25, 'square', 523, 523, 0.22, 0.028, { filter: 'lowpass', ff0: 3200, send: 0.3 });
      }
      tone(t, 'sawtooth', 58, 55, 2.1, 0.07, { attack: 0.3, filter: 'lowpass', ff0: 320 });
      tone(t, 'sawtooth', 116, 110, 2.1, 0.05, { attack: 0.3, filter: 'lowpass', ff0: 1500 });
    },
    wardenRoar(t) {
      // a growl from below: detuned saws beating against each other (the snarl), a square through a rising band-pass
      // (its throat – what a phone plays), rasping noise and a sub under it all
      tone(t, 'sawtooth', 62, 48, 1.4, 0.12, { attack: 0.08, detune: -28, filter: 'lowpass', ff0: 900, ff1: 260, send: 0.35 });
      tone(t, 'sawtooth', 64, 50, 1.4, 0.12, { attack: 0.08, detune: 31, filter: 'lowpass', ff0: 900, ff1: 260, send: 0.35 });
      tone(t + 0.02, 'square', 124, 92, 1.2, 0.07, { attack: 0.1, filter: 'bandpass', ff0: 700, ff1: 1500, q: 2.5 });
      noise(t, 1.3, 0.12, { type: 'bandpass', f0: 600, f1: 2200, q: 1.8, attack: 0.15, send: 0.3 });
      tone(t, 'sine', 55, 30, 1.5, 0.26, { attack: 0.06 });
    },
    heartbeat(t, k) {
      // lub-dub: two thumps, closer together and a little louder as HP sinks (k = 0 at the threshold … 1 at 0 HP);
      // a short knock of noise carries each on a phone
      const u = k > 0 ? (k < 1 ? k : 1) : 0;
      const v = 0.75 + 0.25 * u;
      const gap = 0.3 - 0.08 * u;
      tone(t, 'sine', 62, 44, 0.16, 0.3 * v, { attack: 0.006 });
      tone(t, 'triangle', 124, 88, 0.12, 0.09 * v, { attack: 0.004, filter: 'lowpass', ff0: 1400 });
      noise(t, 0.05, 0.05 * v, { type: 'bandpass', f0: 900, q: 1.4 });
      tone(t + gap, 'sine', 55, 40, 0.2, 0.22 * v, { attack: 0.008 });
      tone(t + gap, 'triangle', 110, 80, 0.15, 0.07 * v, { attack: 0.005, filter: 'lowpass', ff0: 1200 });
      noise(t + gap, 0.05, 0.035 * v, { type: 'bandpass', f0: 800, q: 1.4 });
    },
    wardenRage(t) {
      // 2.3 B: the warden enrages – its roar's snarl climbing (detuned saws rising against each other), a hiss of noise
      // tearing upward and a hard thud: angrier, not deeper
      tone(t, 'sawtooth', 70, 140, 0.9, 0.11, { attack: 0.04, detune: -30, filter: 'lowpass', ff0: 700, ff1: 2600, send: 0.35 });
      tone(t, 'sawtooth', 72, 146, 0.9, 0.11, { attack: 0.04, detune: 34, filter: 'lowpass', ff0: 700, ff1: 2600, send: 0.35 });
      tone(t + 0.05, 'square', 150, 300, 0.7, 0.05, { attack: 0.05, filter: 'bandpass', ff0: 900, ff1: 2200, q: 2.4 });
      noise(t, 0.8, 0.12, { type: 'bandpass', f0: 500, f1: 4200, q: 1.5, attack: 0.1, send: 0.3 });
      tone(t, 'sine', 60, 32, 0.6, 0.24, { attack: 0.01 });
    },
    abyssCrack(t) {
      // 2.3 B: a crack tears the ground open: a dry splintering burst of noise, a short saw groan sinking and a knock
      noise(t, 0.35, 0.09, { type: 'bandpass', f0: 2600, f1: 700, q: 2, send: 0.25 });
      tone(t, 'sawtooth', 210, 90, 0.4, 0.05, { filter: 'lowpass', ff0: 1600, ff1: 400, send: 0.25 });
      tone(t, 'sine', 90, 45, 0.25, 0.12);
    },
    abyssPact(t) {
      // 2.3 D: the pact dialog opens – a low minor chord swelling out of a hiss, a bell-like tritone above it
      const n = [45, 48, 52];
      for (let i = 0; i < n.length; i++) tone(t + i * 0.03, 'sawtooth', mtof(n[i]), mtof(n[i]), 1.1, 0.035, { attack: 0.25, filter: 'lowpass', ff0: 700, ff1: 1500, send: 0.5 });
      tone(t + 0.12, 'sine', mtof(81), mtof(81), 0.9, 0.025, { send: 0.6 });
      tone(t + 0.12, 'sine', mtof(87), mtof(87), 0.9, 0.018, { send: 0.6 });
      noise(t, 0.6, 0.04, { type: 'lowpass', f0: 1200, f1: 300, attack: 0.3, send: 0.4 });
      tone(t, 'sine', 55, 40, 0.8, 0.14, { attack: 0.08 });
    },
    abyssSuck(t) {
      // the darkness closes in: a reversed swell (noise and a rising saw swelling up), cut off by a thud
      noise(t, 1, 0.1, { type: 'bandpass', f0: 300, f1: 3800, q: 1.6, attack: 0.92, send: 0.5 });
      tone(t, 'sawtooth', 90, 360, 1, 0.05, { attack: 0.9, glide: 0.95, filter: 'lowpass', ff0: 400, ff1: 3000, send: 0.4 });
      tone(t + 0.95, 'sine', 80, 36, 0.35, 0.2);
      tone(t + 0.95, 'sawtooth', 160, 70, 0.25, 0.06, { filter: 'lowpass', ff0: 1600, ff1: 300 });
    },
    // UI
    tap(t) {
      tone(t, 'sine', 1400, 900, 0.04, 0.03);
    },
    pick(t) {
      tone(t, 'square', 880, 1760, 0.09, 0.03, { filter: 'lowpass', ff0: 5000 });
      tone(t + 0.04, 'sine', 1760, 1760, 0.12, 0.03, { send: 0.2 });
    },
    reroll(t) {
      for (let i = 0; i < 4; i++) tone(t + i * 0.035, 'square', 600 + i * 220, 600 + i * 220, 0.04, 0.02);
    },
    buy(t) {
      fx.credit(t);
      tone(t + 0.12, 'sine', mtof(84), mtof(84), 0.4, 0.04, { send: 0.35 });
      tone(t + 0.16, 'sine', mtof(91), mtof(91), 0.45, 0.035, { send: 0.35 });
    },
    error(t) {
      tone(t, 'square', 180, 150, 0.14, 0.035, { filter: 'lowpass', ff0: 1200 });
      tone(t + 0.16, 'square', 150, 120, 0.16, 0.035, { filter: 'lowpass', ff0: 1200 });
    },
    open(t) {
      noise(t, 0.16, 0.03, { type: 'bandpass', f0: 500, f1: 3000, q: 1.5 });
    },
    close(t) {
      noise(t, 0.14, 0.025, { type: 'bandpass', f0: 3000, f1: 500, q: 1.5 });
    },
    toggle(t) {
      tone(t, 'square', 1200, 1200, 0.025, 0.02, { filter: 'lowpass', ff0: 4000 });
    },
    start(t) {
      tone(t, 'sawtooth', 220, 1760, 0.35, 0.05, { filter: 'lowpass', ff0: 800, ff1: 6000, send: 0.3 });
      tone(t + 0.25, 'sine', 110, 50, 0.35, 0.15);
      tone(t + 0.25, 'sawtooth', 220, 100, 0.3, 0.06, { filter: 'lowpass', ff0: 1800, ff1: 400 }); // phone body
    },
    swap(t) {
      // a card flipping over: a short whoosh and two blips
      noise(t, 0.12, 0.03, { type: 'bandpass', f0: 900, f1: 4200, q: 2 });
      tone(t + 0.02, 'square', 740, 740, 0.05, 0.02, { filter: 'lowpass', ff0: 3000 });
      tone(t + 0.08, 'square', 1109, 1109, 0.07, 0.02, { filter: 'lowpass', ff0: 3500 });
    },
    count(t, p) {
      // a barely-there counter tick; p = progress 0..1 lifts it up to 4 semitones, a tiny jitter keeps
      // a long count from sounding like a machine gun
      const k = typeof p === 'number' && p > 0 ? (p <= 1 ? p : ((p | 0) % 4) / 8) : 0;
      const f = 2400 * Math.pow(2, (k * 4 + (Math.random() - 0.5) * 0.25) / 12);
      tone(t, 'triangle', f, f * 0.8, 0.022, 0.03, { filter: 'highpass', ff0: 1500 });
    },
    claim(t, repeat) {
      if (repeat > 0) return chime(t, 84, repeat);
      // coins into the account: three rising plinks, a soft bell and a little body
      tone(t, 'sine', 330, 160, 0.12, 0.045);
      tone(t, 'square', mtof(84), mtof(84), 0.07, 0.02, { filter: 'lowpass', ff0: 6500 });
      tone(t + 0.05, 'square', mtof(88), mtof(88), 0.07, 0.02, { filter: 'lowpass', ff0: 6500 });
      tone(t + 0.1, 'square', mtof(91), mtof(91), 0.09, 0.02, { filter: 'lowpass', ff0: 6500 });
      tone(t + 0.15, 'sine', mtof(96), mtof(96), 0.55, 0.035, { send: 0.4 });
    },
    mission(t, repeat) {
      if (repeat > 0) return chime(t, 84, repeat);
      // objective done: a check-mark click, a confident fourth up over a soft major chord
      noise(t, 0.02, 0.03, { type: 'highpass', f0: 5000 });
      tone(t, 'triangle', mtof(79), mtof(79), 0.18, 0.06, { send: 0.25 });
      tone(t + 0.11, 'triangle', mtof(84), mtof(84), 0.42, 0.06, { send: 0.35 });
      tone(t + 0.1, 'sine', mtof(72), mtof(72), 0.6, 0.018, { attack: 0.04, send: 0.4 });
      tone(t + 0.1, 'sine', mtof(76), mtof(76), 0.6, 0.018, { attack: 0.04, send: 0.4 });
      tone(t + 0.1, 'sine', mtof(79), mtof(79), 0.6, 0.018, { attack: 0.04, send: 0.4 });
    },
    achievement(t, repeat) {
      if (repeat > 0) return chime(t, 88, repeat);
      // a small fanfare: quick major arpeggio into a held, detuned chord with bells and shimmer on top
      const arp = [60, 64, 67, 72];
      for (let i = 0; i < 4; i++) tone(t + i * 0.07, 'square', mtof(arp[i]), mtof(arp[i]), 0.2, 0.03, { filter: 'lowpass', ff0: 4500, send: 0.25 });
      const chord = [72, 76, 79];
      for (let i = 0; i < 3; i++) {
        tone(t + 0.28, 'sawtooth', mtof(chord[i]), mtof(chord[i]), 0.85, 0.016, { attack: 0.06, detune: i % 2 ? 7 : -7, filter: 'lowpass', ff0: 1400, ff1: 4200, send: 0.45 });
      }
      tone(t + 0.32, 'sine', mtof(96), mtof(96), 0.7, 0.028, { send: 0.5 });
      tone(t + 0.4, 'sine', mtof(100), mtof(100), 0.6, 0.022, { send: 0.5 });
      noise(t + 0.28, 0.5, 0.015, { type: 'highpass', f0: 7000, f1: 10000, attack: 0.05, send: 0.4 });
    },
    tierUp(t, repeat) {
      if (repeat > 0) return chime(t, 86, repeat);
      // one tier higher: a quick pentatonic ladder and a double bell at the top
      tone(t, 'sawtooth', 200, 800, 0.22, 0.02, { filter: 'lowpass', ff0: 500, ff1: 3000 });
      const n = [72, 74, 76, 79, 81];
      for (let i = 0; i < 5; i++) tone(t + i * 0.035, 'triangle', mtof(n[i]), mtof(n[i]), 0.1, 0.045);
      tone(t + 0.19, 'sine', mtof(84), mtof(84), 0.5, 0.04, { send: 0.4 });
      tone(t + 0.19, 'sine', mtof(91), mtof(91), 0.55, 0.03, { send: 0.45 });
    },
    reward(t, repeat) {
      if (repeat > 0) return chime(t, 88, repeat);
      // a reward granted: a warm swell and a shower of coins
      tone(t, 'triangle', mtof(60), mtof(60), 0.55, 0.03, { attack: 0.05, send: 0.3 });
      tone(t, 'triangle', mtof(64), mtof(64), 0.55, 0.03, { attack: 0.05, send: 0.3 });
      tone(t, 'triangle', mtof(67), mtof(67), 0.55, 0.03, { attack: 0.05, send: 0.3 });
      const n = [88, 91, 96, 100, 103];
      for (let i = 0; i < 5; i++) tone(t + 0.08 + i * 0.05, 'square', mtof(n[i]), mtof(n[i]), 0.08, 0.016, { filter: 'lowpass', ff0: 7500, send: 0.25 });
      noise(t + 0.05, 0.45, 0.02, { type: 'highpass', f0: 6000, f1: 9500, attack: 0.08, send: 0.35 });
    },
    purchase(t, repeat) {
      if (repeat > 0) return chime(t, 91, repeat);
      // a purchase confirmed: register click, two bells, a warm major swell underneath
      noise(t, 0.035, 0.05, { type: 'bandpass', f0: 3200, q: 1.4 });
      tone(t + 0.03, 'sine', mtof(91), mtof(91), 0.6, 0.04, { send: 0.4 });
      tone(t + 0.1, 'sine', mtof(96), mtof(96), 0.75, 0.035, { send: 0.45 });
      const c = [60, 64, 67, 72];
      for (let i = 0; i < 4; i++) {
        tone(t + 0.08, 'sawtooth', mtof(c[i]), mtof(c[i]), 0.7, 0.012, { attack: 0.08, detune: i % 2 ? 6 : -6, filter: 'lowpass', ff0: 900, ff1: 2600, send: 0.35 });
      }
    },
    combo(t, index) {
      // a combo milestone: an upward stab that climbs with the milestone (index 0..6 = ×25 … ×1000)
      const k = typeof index === 'number' && index > 0 ? Math.min(COMBO_STEPS.length - 1, index | 0) : 0;
      const root = 67 + COMBO_STEPS[k];
      const v = 1 + k * 0.08;
      noise(t, 0.03, 0.03, { type: 'bandpass', f0: 2800, q: 1.2 });
      tone(t, 'square', mtof(root), mtof(root), 0.09, 0.03 * v, { filter: 'lowpass', ff0: 2500, ff1: 6000 });
      tone(t + 0.055, 'square', mtof(root + 7), mtof(root + 7), 0.16, 0.03 * v, { filter: 'lowpass', ff0: 3000, ff1: 7000, send: 0.2 });
      if (k >= 3) tone(t + 0.055, 'sawtooth', mtof(root + 12), mtof(root + 12), 0.2, 0.014 * v, { filter: 'lowpass', ff0: 5000, send: 0.25 });
      if (k >= 5) noise(t + 0.05, 0.3, 0.02, { type: 'highpass', f0: 6500, f1: 9500, send: 0.3 });
    },
  };

  // ---------------------------------------------------------------------------------------------
  // sim events → sounds

  function consume(events, world) {
    if (!ctx || !master || !sfxAudible() || suspended || !unlocked || !events) return;
    if (waitRunning && !running()) return;
    if (sleeping) wake();
    const t = ctx.currentTime + 0.005;
    // the small-sound budget refills and the kill density decays on the audio clock
    const dt = lastConsume < 0 ? 0 : Math.min(0.25, Math.max(0, t - lastConsume));
    lastConsume = t;
    budget = Math.min(SMALL_BURST, budget + dt * SMALL_RATE);
    if (killEnv > 0 || hitEnv > 0 || weaponEnv > 0) {
      const decay = Math.exp(-dt / 0.5);
      killEnv *= decay;
      hitEnv *= decay;
      weaponEnv *= decay;
    }
    // 2.0 Phase 8: many weapons firing at once (four evolved weapons at 4:00) stack less than their sum:
    // up to 3 weapon sounds per s nothing changes, at 8 per s the weapons bus is at 0.63 (-4.0 dB)
    if (weaponBus) {
      const rate = weaponEnv * 2;
      const g = rate <= 3 ? 1 : Math.max(0.63, 1 - 0.37 * Math.min(1, (rate - 3) / 5));
      if (Math.abs(g - weaponGain) > 0.02) {
        weaponGain = g;
        weaponBus.gain.setTargetAtTime(g, t, 0.25);
      }
    }
    const n = events.count | 0;
    if (n === 0) return;
    const items = events.items;
    // frequent events are counted first and played below in priority order; rare ones play at once
    let kills = 0;
    let killFlags = 0;
    let hits = 0;
    let crits = 0;
    let xps = 0;
    let credits = 0;
    let cache = false;
    let plasma = false;
    let storm = false;
    let needle = false;
    let mine = false;
    let enemyFire = false;
    let chain = -1; // -1 none, 0 normal, 1 evolved (the evolved sound wins)
    let wave = -1;
    let beam = -1;
    let blast = -1;
    let strike = -1; // 2.0: -1 none, 0 a strike, 1 one that hit the player
    let stormWarn = false;
    let block = false; // 2.0 PHALANX shield
    let bossStrike = -1; // 2.0 QA: a TEMPEST strike (event 'strike' with b = 1), 1 = it hit the player
    let bossMine = false; // 2.0 QA: a PHALANX mine went off
    let abyssFall = false; // 2.3 A: a new depth
    let abyssRoar = false; // 2.3 A: a warden comes in
    let abyssRage = false; // 2.3 B: a warden enrages
    let abyssCrack = false; // 2.3 B: a crack tears open
    for (let i = 0; i < n; i++) {
      const e = items[i];
      switch (e.type) {
        case 'hit':
          hits++;
          if (e.a === 1) crits++;
          break;
        case 'kill':
          kills++;
          killFlags |= e.a | 0;
          break;
        case 'fire': {
          const id = e.ref; // the base weapon id; the evolution is a flag on the weapon instance
          if (id === 'plasma') {
            plasma = true;
            storm = storm || weaponEvolved(world, 'plasma');
          } else if (id === 'plasmaStorm') {
            plasma = storm = true;
          } else if (id === 'drones' || id === 'droneHalo') {
            needle = true; // only the halo fires (needles)
          }
          break;
        }
        case 'xp':
          xps++;
          break;
        case 'credit':
          if (e.a === 1) cache = true; // tier 1 = a boss credit cache (plain values grow with heat)
          else credits++;
          break;
        case 'chain':
          chain = e.a === 1 ? 1 : chain < 0 ? 0 : chain;
          break;
        case 'wave':
          wave = e.a === 1 ? 1 : wave < 0 ? 0 : wave;
          break;
        case 'beam':
          beam = e.a === 1 ? 1 : beam < 0 ? 0 : beam;
          break;
        case 'blast':
          blast = e.a === 1 ? 1 : blast < 0 ? 0 : blast;
          break;
        case 'strike':
          if (e.b === 1) bossStrike = e.a === 1 ? 1 : bossStrike < 0 ? 0 : bossStrike; // TEMPEST's own strikes
          else strike = e.a === 1 ? 1 : strike < 0 ? 0 : strike;
          break;
        case 'bossWheel':
          if (gate('bossWheel', 0.5, t)) fire('bossWheel', t);
          break;
        case 'bossEye':
          if (gate('bossEye', 1, t)) fire('bossEye', t);
          break;
        case 'stormWarn':
          stormWarn = true;
          break;
        case 'bossMine':
          bossMine = true; // 2.0 QA: its own detonation (no longer the player's blast)
          break;
        case 'block':
          block = true;
          break;
        case 'ability':
          if (gate('ability' + (e.a | 0), 0.2, t)) {
            fire(e.a === 1 ? 'abNova' : e.a === 2 ? 'abDash' : 'abStorm', t);
            if (e.a !== 2) dip(0.7, 0.6);
          }
          break;
        case 'voidTick':
          if (small('voidTick', 0.2, t)) fire('voidTick', t);
          break;
        case 'abilityMaster':
          // 2.0 QA: the master effects (Nachbeben, Phantomschlag, Kollaps)
          if (gate('abMaster' + (e.a | 0), 0.2, t)) fire(e.a === 1 ? 'abNovaEcho' : e.a === 2 ? 'abDashBlast' : 'abStormCollapse', t);
          break;
        case 'abilityReady':
          if (gate('abReady', 0.4, t)) fire('abReady', t);
          break;
        case 'mine':
          mine = true;
          break;
        case 'enemyFire':
          enemyFire = true;
          break;
        case 'heal':
          if (gate('heal', 0.2, t)) fire('heal', t);
          break;
        case 'magnet':
          magnetUntil = t + 1.5; // the XP rush that follows is part of the payoff
          if (gate('magnet', 0.3, t)) fire('magnet', t);
          break;
        case 'levelup':
          if (gate('levelup', 0.3, t)) fire('levelup', t);
          break;
        case 'evolve':
          // 2.0.1: picked while a screen covers the run (more level-ups or a chest follow: their cards
          // come at once) the EVOLUTION! banner waits for that screen – the fanfare and its dip wait
          // with it and play as the duck lifts (duck(false)); they played under the next cards before
          if (ducked) evolveHeld = true;
          else playEvolve(t);
          break;
        case 'hurt':
          if (gate('hurt', 0.12, t)) fire('hurt', t);
          break;
        case 'death':
          // 2.0.1: the run is over – a fanfare still held for its banner must not sound over the death
          // (RUN AUFGEBEN from the auto-pause that opened right after the last card: the pause closes
          // at once and the duck lifts during the death FX, a second before the results fade it)
          evolveHeld = false;
          if (gate('death', 0.5, t)) {
            fire('death', t);
            dip(0.3, 1.2);
          }
          break;
        case 'revive':
          // 2.0.1: back in the run – the game-over stinger must not reach its climax over the revive
          endSamples(ACCENT_STOP);
          if (gate('revive', 0.5, t)) {
            fire('revive', t, e.a === 1);
            dip(0.55, 0.7);
          }
          break;
        case 'portalOpen':
          if (gate('portalOpen', 0.5, t)) {
            fire('portalOpen', t, e.a === 1);
            dip(0.7, 0.8);
          }
          break;
        case 'portalWarn':
          if (gate('portalWarn', 0.3, t)) fire('portalWarn', t);
          break;
        case 'portalEnter':
          if (gate('portalEnter', 0.3, t)) fire('portalEnter', t);
          break;
        case 'portalClose':
          if (gate('portalClose', 0.3, t)) fire('portalClose', t, e.a | 0);
          break;
        case 'extract':
          if (gate('extract', 0.5, t)) {
            fire('extract', t);
            dip(0.35, 1.2);
          }
          break;
        case 'spawnBoss':
          if (gate(e.a === 2 ? 'spawnZone' : 'spawnMini', 0.5, t)) {
            fire('spawnBoss', t, e.a | 0);
            // both kinds dip: the zone boss's own song takes over only after its crossfade (0.9 s,
            // plus decoding unless main.js prepared it), the siren must not drown in the zone song
            dip(0.6, 1);
          }
          break;
        case 'bossPhase':
          if (gate('bossPhase', 0.3, t)) {
            fire('bossPhase', t, e.a | 0, e.v | 0);
            dip(0.6, 0.6);
          }
          break;
        case 'chest':
          if (gate('chest', 0.3, t)) fire('chest', t);
          break;
        case 'abyssDepth':
          abyssFall = true;
          break;
        case 'abyssGate':
          abyssRoar = true;
          break;
        case 'wardenRage':
          abyssRage = true;
          break;
        case 'abyssCrack':
          abyssCrack = true;
          break;
        default:
          break;
      }
    }

    // 2.3 A: the abyss – a new depth rumbles, a warden roars right after its siren starts (spawnBoss). Before the
    // bosses: a warden's death starts the next depth in the same step, and its deeper boss-kill dip must win
    if (abyssFall && gate('abyssDepth', 0.8, t)) {
      fire('abyssDepth', t);
      dip(0.5, 1.2);
    }
    if (abyssRoar && gate('wardenRoar', 1, t)) {
      fire('wardenRoar', t + 0.45);
      dip(0.5, 1.6);
    }
    if (abyssRage && gate('wardenRage', 1, t)) {
      fire('wardenRage', t);
      dip(0.6, 1);
    }
    if (abyssCrack && gate('abyssCrack', 0.5, t)) fire('abyssCrack', t);

    // bosses and elites
    if (killFlags & 6) {
      const zone = (killFlags & 4) !== 0;
      if (gate(zone ? 'bossKillZone' : 'bossKillMini', 0.5, t)) {
        fire('bossKill', t, zone);
        if (zone) dip(0.35, 1.1);
        else dip(0.55, 0.7);
      }
    } else if (killFlags & 1) {
      if (gate('eliteKill', 0.1, t)) fire('eliteKill', t);
    }

    // the combat bed: gates widen and voices soften as the action gets denser (kills 8 → 48 per s,
    // hits 20 → 120 per s), so a horde stays as loud as a skirmish
    killEnv += kills;
    hitEnv += hits;
    const killDense = clamp01((killEnv * 2 - 8) / 40);
    const dense = Math.max(killDense, clamp01((hitEnv * 2 - 20) / 100));
    let popped = false;
    if (kills > 0) {
      if (t - lastKillAt > 0.3) pendingKills = 0;
      lastKillAt = t;
      pendingKills += kills;
      if (small('kill', 0.035 + killDense * 0.045, t)) {
        const combo = world && world.combo ? world.combo.count | 0 : 0;
        const pitch = Math.pow(2, (5 * (1 - Math.exp(-combo / 70))) / 12); // climbs with the combo, ≤ +5 semitones
        const weight = Math.min(1.5, 1 + 0.25 * Math.log2(pendingKills)) * (1 - 0.3 * dense); // multi-kills sound chunkier
        fire('kill', t, pitch, weight);
        pendingKills = 0;
        popped = true;
      }
    }
    if (crits > 0 && small('crit', 0.09 + dense * 0.07, t)) {
      fire('crit', t, 1 - 0.3 * dense);
    } else if (!popped && hits > 0 && small('hit', 0.04 + dense * 0.08, t)) {
      fire('hit', t, 1 - 0.35 * dense);
    }
    if (xps > 0) {
      if (xpLast < 0 || t - xpLast > 0.28) xpStreak = 0;
      xpLast = t;
      const rush = t < magnetUntil;
      if (rush ? canPlay(0) && gate('xp', 0.03, t) : small('xp', 0.03 + dense * 0.04, t)) {
        fire('xp', t, XP_STEPS[xpStreak % XP_STEPS.length], rush ? 1 : 1 - 0.3 * dense);
        xpStreak++;
      }
    }
    if (cache) {
      if (canPlay(1) && gate('cache', 0.2, t)) fire('cache', t);
    } else if (credits > 0 && small('credit', 0.06, t)) {
      fire('credit', t);
    }
    if (plasma && small('plasma', 0.05, t)) fire(storm ? 'plasmaStorm' : 'plasma', t);
    if (needle && small('needle', 0.07 + dense * 0.08, t)) fire('needle', t);
    if (chain >= 0 && canPlay(1) && gate('chain', 0.06, t)) fire('chain', t, chain === 1);
    if (wave >= 0 && canPlay(1) && gate('wave', 0.12, t)) fire('wave', t, wave === 1);
    if (beam >= 0 && canPlay(1) && gate('beam', 0.06, t)) fire('beam', t, beam === 1);
    if (blast >= 0 && canPlay(1) && gate('blast', 0.07, t)) fire('blast', t, blast === 1);
    if (strike >= 0 && canPlay(1) && gate('strike', 0.09, t)) fire('strike', t, strike === 1);
    if (bossStrike >= 0 && canPlay(1) && gate('bossStrike', 0.09, t)) fire('bossStrike', t, bossStrike === 1);
    if (bossMine && canPlay(1) && gate('bossMine', 0.08, t)) fire('bossMine', t);
    if (stormWarn && gate('stormWarn', 0.4, t)) fire('stormWarn', t);
    if (block && small('block', 0.1, t)) fire('block', t);
    if (mine && small('mine', 0.1, t)) fire('mine', t);
    if (enemyFire && small('enemyFire', 0.09 + dense * 0.06, t)) fire('enemyFire', t);
  }

  /** The evolution fanfare with its music dip (big moments are gated: several at once never stack). */
  function playEvolve(t) {
    if (gate('evolve', 0.5, t)) {
      fire('evolve', t);
      dip(0.45, 1.1);
    }
  }

  function ui(name, arg) {
    if (!ctx || !master || !sfxAudible() || suspended || !unlocked) return;
    if (!hasEffect(name)) return;
    if (waitRunning && !running()) return;
    if (sleeping) wake(); // starts within ~20–50 ms (the context resumes), the tap sound follows
    const now = ctx.currentTime + 0.003;
    const gap = typeof UI_GAP[name] === 'number' ? UI_GAP[name] : 0.04;
    let key = uiKeys[name];
    if (key === undefined) key = uiKeys[name] = 'ui:' + name; // count ticks ~15/s: no string per call
    if (!gate(key, gap, now)) return;
    let t = now;
    if (CELEBRATE[name] === true) {
      // celebrations arriving together (results: mission + tier + achievement) play one after another
      if (celebrateNext > t) t = celebrateNext;
      if (t - now > CELEBRATE_MAX_WAIT) return;
      celebrateNext = t + CELEBRATE_GAP;
      // a row of the same one (five achievements) plays the fanfare once, then climbing chimes
      const prev = celebrateLast[name];
      celebrateLast[name] = t;
      const run = prev !== undefined && t - prev < CELEBRATE_REPEAT ? (celebrateRun[name] | 0) + 1 : 0;
      celebrateRun[name] = run;
      fire(name, t, run);
      return;
    }
    fire(name, t, arg);
  }

  function hasEffect(name) {
    return typeof name === 'string' && Object.prototype.hasOwnProperty.call(fx, name);
  }

  /**
   * 2.3 A: a cue of the abyss that main.js times from the run's state (no event says when): 'abyssAlarm' (the warden
   * is near; the music dips under it), 'abyssSuck' (the darkness closes in), 'heartbeat' (arg = urgency 0…1: each call
   * one lub-dub, so the beat stops the moment main.js stops asking – pause, death, menu). `delay` s later (≤ 2).
   * Silent like the effects: off, hidden, before the context runs. → true when it played
   */
  function cue(name, arg, delay) {
    if (!ctx || !master || !sfxAudible() || suspended || !unlocked) return false;
    if (typeof name !== 'string' || typeof CUE_GAP[name] !== 'number') return false;
    if (waitRunning && !running()) return false;
    if (sleeping) wake();
    const now = ctx.currentTime + 0.005;
    if (!gate(name, CUE_GAP[name], now)) return false;
    const t = now + (delay > 0 ? (delay < 2 ? delay : 2) : 0);
    fire(name, t, arg);
    if (name === 'abyssAlarm') dip(0.7, 1.8);
    return true;
  }

  /**
   * 2.3 A: the abyss's depth on the music – x 0…1 through a block (main.js: the clock's progress; 1 while a warden
   * lives), null outside the abyss. A low-pass opens from DEPTH_LP[0] Hz to DEPTH_LP[1] as x grows and a low shelf
   * lifts the bass; both sit behind the music's dip, so every song – file or synth – passes them. They join the chain
   * at the first x (a run that never enters the abyss keeps the chain as it was); null opens them fully again.
   */
  function setMusicDepth(x) {
    depthX = typeof x === 'number' && Number.isFinite(x) && x >= 0 ? (x < 1 ? x : 1) : -1;
    if (ctx && master && musicDip) applyDepth();
  }

  function applyDepth() {
    if (depthLp === null) {
      if (depthX < 0) return; // never asked for: nothing to open
      depthLp = ctx.createBiquadFilter();
      depthLp.type = 'lowpass';
      depthLp.frequency.value = ctx.sampleRate / 2; // starts open, glides in below
      depthLp.Q.value = 0; // dB: a soft knee, no ringing
      depthShelf = ctx.createBiquadFilter();
      depthShelf.type = 'lowshelf';
      depthShelf.frequency.value = DEPTH_SHELF;
      depthShelf.gain.value = 0;
      musicDip.disconnect();
      musicDip.connect(depthLp);
      depthLp.connect(depthShelf);
      depthShelf.connect(master);
    }
    const t = ctx.currentTime;
    const on = depthX >= 0;
    const f = on ? DEPTH_LP[0] * Math.pow(DEPTH_LP[1] / DEPTH_LP[0], Math.pow(depthX, DEPTH_CURVE)) : ctx.sampleRate / 2;
    const db = on ? DEPTH_BASS[0] + (DEPTH_BASS[1] - DEPTH_BASS[0]) * depthX : 0;
    depthLp.frequency.cancelScheduledValues(t);
    depthLp.frequency.setTargetAtTime(f, t, DEPTH_TC);
    depthShelf.gain.cancelScheduledValues(t);
    depthShelf.gain.setTargetAtTime(db, t, DEPTH_TC);
    if (!on) {
      // out of the abyss: land exactly on open (a glide only nears its target), after which both pass untouched
      depthLp.frequency.setValueAtTime(f, t + DEPTH_TC * 6);
      depthShelf.gain.setValueAtTime(0, t + DEPTH_TC * 6);
    }
  }

  // ---------------------------------------------------------------------------------------------
  // music: files when listed in tracks.json, otherwise the sequencer.
  // Song files stay compressed in memory (~3 MB each) and are decoded only while audible: a decoded
  // 3-minute song holds ~70 MB of samples, so a track that has faded out is dropped and decoded
  // again when it returns (the old music plays on meanwhile). A decode that lands after the music
  // moved on is dropped too (a fast NOCHMAL, music switched off); the one exception is a song
  // prepare() decodes ahead of a sure switch (the boss song). Web Audio rather than <audio>
  // elements on purpose: no lock-screen media controls, the player's own music app keeps playing,
  // the iOS silent switch is respected and loops are seamless. A track resumes where it stopped
  // unless music(track, { restart }) – then it begins at its tracks.json start. tracks.json "mix"
  // can give a song a bar-aligned loop region (loop: [start, end] s): the intro then plays once and
  // the outro never, the loop runs gapless between the two.

  function loadManifest() {
    if (manifest !== null || manifestLoading) return manifestLoading;
    if (typeof fetch !== 'function') {
      manifest = new Set();
      return null;
    }
    manifestLoading = fetch(base + 'tracks.json', { cache: 'no-cache' })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        const list = j && Array.isArray(j.tracks) ? j.tracks : [];
        manifest = new Set(list.filter((x) => typeof x === 'string'));
        versions = j && j.versions && typeof j.versions === 'object' ? j.versions : {};
        mix = j && j.mix && typeof j.mix === 'object' ? j.mix : {};
        sampleVersions = j && j.samples && typeof j.samples === 'object' ? j.samples : {};
      })
      .catch(() => {
        manifest = new Set();
      })
      .then(() => {
        manifestLoading = null;
        applyMusic();
        pumpPrefetch();
        pumpSamples();
      });
    return manifestLoading;
  }

  /** Where a file track begins (s), e.g. a boss song on its drop (tracks.json "mix"). */
  function trackStart(track) {
    const m = mix[track];
    return m && Number.isFinite(+m.start) && +m.start > 0 ? +m.start : 0;
  }

  /** Mix trim of a file track as a linear gain (tracks.json "mix"). */
  function trackGain(track) {
    const m = mix[track];
    return m && Number.isFinite(+m.gainDb) ? Math.pow(10, +m.gainDb / 20) : 1;
  }

  /**
   * Bar-aligned loop region of a file track (tracks.json "mix": loop [start, end] s, after the intro
   * and before the outro); null = the loop runs over the whole file.
   */
  function trackLoop(track, buf) {
    const m = mix[track];
    const l = m && Array.isArray(m.loop) ? m.loop : null;
    if (l === null) return null;
    const a = +l[0];
    const b = Math.min(+l[1], buf.duration);
    return Number.isFinite(a) && Number.isFinite(b) && a >= 0 && b - a >= 10 ? [a, b] : null;
  }

  /**
   * 2.0 Phase 7: can music(track) play this song? A file listed in tracks.json that has not failed,
   * or a procedural song. False while tracks.json is loading: main.js then keeps the zone or boss
   * song, because the file-only songs (mini-boss, final portal, results, a zone's own boss song)
   * have no procedural version. Offline the service worker lists only the cached files.
   */
  function has(track) {
    if (typeof track !== 'string') return false;
    if (manifest !== null && manifest.has(track) && bytes.get(track) !== null) return true;
    return Object.prototype.hasOwnProperty.call(SONGS, track);
  }

  /** Downloads a listed track's MP3 once and keeps the compressed bytes; resolves to success. */
  function loadBytes(track) {
    if (bytes.has(track)) return Promise.resolve(bytes.get(track) !== null);
    if (loading.has(track)) return loading.get(track);
    const v = versions[track];
    const p = fetch(base + track + '.mp3' + (typeof v === 'string' && v ? '?v=' + encodeURIComponent(v) : ''))
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error('http ' + r.status))))
      .then(
        (ab) => {
          bytes.set(track, ab);
          return true;
        },
        () => {
          bytes.set(track, null);
          return false;
        },
      )
      .finally(() => {
        loading.delete(track);
        pumpPrefetch();
      });
    loading.set(track, p);
    return p;
  }

  /**
   * Song downloads with music on: the wanted song at once, even before the first gesture and
   * beside a background download (the first launch's run must not share the line with the menu
   * and boss songs); the prefetch() requests one at a time in order, only while no other song
   * downloads and never with Data Saver. A song that plays loads on demand anyway.
   */
  function pumpPrefetch() {
    if (destroyed || !musicAudible() || typeof fetch !== 'function') return;
    if (manifest === null) {
      loadManifest(); // pumps again once the list is here
      return;
    }
    if (wantTrack !== null && manifest.has(wantTrack) && !bytes.has(wantTrack) && !loading.has(wantTrack)) {
      loadBytes(wantTrack);
      return;
    }
    if (loading.size > 0) return;
    const conn = globalThis.navigator ? globalThis.navigator.connection : null;
    if (conn && conn.saveData === true) return;
    while (prefetchQueue.length > 0) {
      const t = prefetchQueue.shift();
      if (manifest.has(t) && !bytes.has(t)) {
        loadBytes(t);
        return;
      }
    }
  }

  // ---------------------------------------------------------------------------------------------
  // 2.0 Phase 7: accent samples. Tiny files (≤ 50 KB, ≤ 3 s): downloaded as soon as tracks.json is
  // known and effects are on, decoded once the context exists, kept for the session (≈ 1 MB each).
  // A recipe asks sample(id, t, vol) and falls back to its synth voices when that returns false.

  /** Downloads (and, with a context, decodes) every listed sample once; resolves when all settled. */
  function pumpSamples(force) {
    if (destroyed || manifest === null || typeof fetch !== 'function') return Promise.resolve();
    if (!sfxAudible() && !force) return Promise.resolve();
    const all = [];
    for (const id of Object.keys(sampleVersions)) {
      if (!/^[a-z0-9-]+$/.test(id)) continue;
      if (sampleBufs.has(id)) continue;
      if (sampleLoads.has(id)) {
        all.push(sampleLoads.get(id));
        continue;
      }
      const v = sampleVersions[id];
      const have = sampleBytes.has(id)
        ? Promise.resolve(sampleBytes.get(id))
        : fetch(base + 'fx-' + id + '.mp3' + (typeof v === 'string' && v ? '?v=' + encodeURIComponent(v) : ''))
            .then((r) => (r.ok ? r.arrayBuffer() : null))
            .catch(() => null)
            .then((ab) => {
              sampleBytes.set(id, ab);
              return ab;
            });
      const p = have
        .then((ab) => {
          if (!ab || !ctx || destroyed) return; // no context yet: build() pumps again
          return new Promise((res, rej) => ctx.decodeAudioData(ab.slice(0), res, rej)).then(
            (buf) => {
              if (!destroyed) sampleBufs.set(id, buf);
            },
            () => sampleBufs.set(id, null),
          );
        })
        .finally(() => sampleLoads.delete(id));
      sampleLoads.set(id, p);
      all.push(p);
    }
    return Promise.all(all).then(() => undefined);
  }

  /** Resolves once tracks.json and every listed sample are loaded (or failed) – tests, audio lab. */
  function samplesReady() {
    if (destroyed) return Promise.resolve(false);
    const m = manifest !== null ? null : loadManifest();
    return Promise.resolve(m).then(() => pumpSamples(true)).then(() => sampleBufs.size > 0);
  }

  /**
   * Plays accent sample `id` at t through the recipe's trim bus (LEVEL_DB of the effect playing);
   * false when it is not loaded (the recipe then plays its synth voices). One instance per sample:
   * a retrigger fades the previous one out in ~30 ms instead of stacking.
   */
  function sample(id, t, vol, o) {
    const buf = sampleBufs.get(id);
    if (!buf || !ctx || !master) return false;
    const prev = sampleVoices.get(id);
    if (prev) {
      try {
        prev.g.gain.setTargetAtTime(0, t, 0.01);
        prev.src.stop(t + 0.08);
      } catch {
        // already ended
      }
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const g = ctx.createGain();
    g.gain.value = vol * curVar;
    src.connect(g);
    g.connect((o && o.dest) || curDest || sfxBus);
    if (o && o.send) {
      const sg = ctx.createGain();
      sg.gain.value = o.send * curTrim;
      g.connect(sg);
      sg.connect(reverbIn);
    }
    src.start(t);
    if (++voices > peakVoices) peakVoices = voices;
    const v = { src, g };
    sampleVoices.set(id, v);
    src.onended = () => {
      voices--;
      g.disconnect();
      if (sampleVoices.get(id) === v) sampleVoices.delete(id);
    };
    return true;
  }

  /**
   * 2.0.1: ends the accents still sounding (they run to their end on their own, up to 3 s): faded
   * over `fade` s, or – fade 0, the hidden app – at once and unhooked, since a stop scheduled for
   * later would land only after resume() (ctx.suspend() freezes the voice and its rest plays then).
   */
  function endSamples(fade) {
    if (!ctx || sampleVoices.size === 0) return;
    const t = ctx.currentTime;
    for (const [id, v] of sampleVoices) {
      if (fade > 0) {
        const g = v.g.gain;
        g.cancelScheduledValues(t);
        g.setValueAtTime(g.value, t);
        g.linearRampToValueAtTime(0, t + fade);
        try {
          v.src.stop(t + fade + 0.02); // onended frees the voice as usual
        } catch {
          // already stopped
        }
        continue;
      }
      v.src.onended = null; // cleaned up here: a source unhooked from the graph may never report its end
      try {
        v.src.stop();
      } catch {
        // already stopped
      }
      try {
        v.src.disconnect();
        v.g.disconnect();
      } catch {
        // already disconnected
      }
      voices--;
      sampleVoices.delete(id);
    }
  }

  /** 2.0.1: a new run (main.js): the last run's stinger or fanfare stops, a held evolution is dropped. */
  function stopAccents() {
    evolveHeld = false;
    endSamples(ACCENT_STOP);
  }

  /** 2.0.1: the results open (main.js): the stinger or fanfare fades out before the reward rows. */
  function fadeAccents() {
    evolveHeld = false;
    endSamples(ACCENT_FADE);
  }

  /** Decodes a downloaded track (a copy: decodeAudioData detaches its input); resolves to the buffer or null. */
  function decodeTrack(track) {
    if (decoded.has(track)) return Promise.resolve(decoded.get(track));
    if (decoding.has(track)) return decoding.get(track);
    const ab = bytes.get(track);
    if (!ab || !ctx) return Promise.resolve(null);
    const p = new Promise((res, rej) => ctx.decodeAudioData(ab.slice(0), res, rej))
      .then(
        (buf) => {
          if (destroyed) return null;
          // kept only while still wanted (or prepared): the music moved on while it decoded (a fast
          // NOCHMAL, the first tap on START, music switched off) – ~70 MB nobody hears would stay
          // until that song plays again. Its bytes stay, so a later want decodes it again.
          if (track !== pinned && (track !== wantTrack || !musicAudible())) return null;
          if (suspended) return null; // 2.0 QA: finished in the background – decoded again on return
          decoded.set(track, buf);
          return buf;
        },
        () => {
          bytes.set(track, null); // undecodable: the procedural song takes over
          return null;
        },
      )
      .finally(() => decoding.delete(track));
    decoding.set(track, p);
    return p;
  }

  /**
   * Downloads a song file ahead of time (the first zone, the boss) so it starts sooner – in the
   * background, one song at a time (pumpPrefetch). With music off the request is remembered.
   */
  function prefetch(track) {
    if (destroyed || typeof track !== 'string') return;
    if (!prefetchQueue.includes(track)) prefetchQueue.push(track);
    pumpPrefetch();
  }

  /**
   * Decodes a song ahead of a switch that is sure to come (main.js: the boss song shortly before
   * the zone boss), so the switch is instant and the boss song's drop lands under the banner. Kept
   * until the next music() call (switching to it uses it; anything else drops it); null drops it.
   * At most two songs are decoded at once, as during any crossfade.
   */
  function prepare(track) {
    if (destroyed) return;
    const next = typeof track === 'string' ? track : null;
    if (next === pinned) return;
    if (pinned !== null) {
      const t = pinned;
      pinned = null;
      release(t);
    }
    if (next === null || next === wantTrack || !ctx || !master || !musicAudible() || !unlocked || suspended || typeof fetch !== 'function') return;
    pinned = next;
    const go = () => {
      if (pinned !== next || !manifest || !manifest.has(next)) return;
      loadBytes(next).then((ok) => {
        if (ok && pinned === next) decodeTrack(next);
      });
    };
    if (manifest !== null) go();
    else {
      const p = loadManifest();
      if (p) p.then(go);
    }
  }

  /** Song position of a voice at context time t (looping, inside its loop region once it got there). */
  function voicePos(v, t) {
    const p = v.offset + Math.max(0, t - v.at);
    const len = v.le - v.ls;
    if (!(len > 0)) return 0;
    return p < v.le ? p : v.ls + ((p - v.ls) % len);
  }

  function startVoice(track, buf, restart) {
    const t = ctx.currentTime;
    const at = t + 0.02;
    const saved = positions.get(track);
    let offset = restart || saved === undefined ? trackStart(track) : saved;
    if (!(offset >= 0 && offset < buf.duration - 0.05)) offset = 0;
    const loop = trackLoop(track, buf);
    if (loop !== null && offset >= loop[1]) offset = loop[0];
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(trackGain(track), t + FADE);
    g.connect(musicBus);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    if (loop !== null) {
      // sample-accurate and gapless: the intro plays once, the outro never
      src.loopStart = loop[0];
      src.loopEnd = loop[1];
    }
    src.connect(g);
    src.start(at, offset);
    const v = { track, src, gain: g, buf, offset, at, ls: loop !== null ? loop[0] : 0, le: loop !== null ? loop[1] : buf.duration };
    src.onended = () => {
      g.disconnect();
      fading.delete(v);
      release(track);
    };
    return v;
  }

  /** Fades a voice out and remembers where its track stopped. */
  function fadeVoice(v, fadeTime) {
    const t = ctx.currentTime;
    positions.set(v.track, voicePos(v, t));
    v.gain.gain.cancelScheduledValues(t);
    v.gain.gain.setValueAtTime(v.gain.gain.value, t);
    v.gain.gain.linearRampToValueAtTime(0, t + fadeTime);
    fading.add(v);
    try {
      v.src.stop(t + fadeTime + 0.05);
    } catch {
      // already stopped
    }
  }

  function stopFileMusic(fadeTime) {
    if (!curVoice) return;
    fadeVoice(curVoice, fadeTime);
    curVoice = null;
  }

  /** Frees a decoded song nobody hears any more (decoded again from its bytes when it returns). */
  function release(track) {
    if (track === pinned) return;
    if (curVoice && curVoice.track === track) return;
    for (const v of fading) if (v.track === track) return;
    decoded.delete(track);
  }

  function applyMusic() {
    if (!ctx || !master || destroyed) return;
    const want = musicAudible() && unlocked && !suspended ? wantTrack : null;
    // the audible song asked for again with { restart } begins anew (NOCHMAL while the menu song
    // was still decoding, NEUSTART, a second zone boss): crossfaded into its start below
    if (want === curTrack && (want === null || !wantRestart)) return;
    if (want !== null && sleeping) wake();
    if (want === null) {
      stopFileMusic(FADE);
      stopSequencer(FADE);
      curTrack = null;
      curMode = null;
      return;
    }
    if (manifest === null) {
      loadManifest();
      return; // retried when the manifest arrives
    }
    if (manifest.has(want) && bytes.get(want) !== null) {
      // the current music plays on while the file downloads and decodes
      if (!bytes.has(want)) {
        loadBytes(want).then(() => applyMusic());
        return;
      }
      const buf = decoded.get(want);
      if (!buf) {
        decodeTrack(want).then(() => applyMusic());
        return;
      }
      const restart = wantRestart;
      wantRestart = false;
      stopSequencer(FADE);
      stopFileMusic(FADE);
      curVoice = startVoice(want, buf, restart);
      curTrack = want;
      curMode = 'file';
      return;
    }
    // procedural fallback
    wantRestart = false;
    stopFileMusic(FADE);
    startSequencer(SONGS[want] || SONGS.zone1);
    curTrack = want;
    curMode = 'synth';
  }

  // ---------------------------------------------------------------------------------------------
  // sequencer

  function startSequencer(s) {
    const t = ctx.currentTime;
    const switching = song !== null;
    song = s;
    if (delayIn && delayIn.delay) delayIn.delay.delayTime.setValueAtTime((60 / s.bpm) * 0.75, t);
    seqGain.gain.cancelScheduledValues(t);
    seqGain.gain.setValueAtTime(seqGain.gain.value, t);
    if (switching) {
      seqGain.gain.linearRampToValueAtTime(0, t + 0.35);
      seqGain.gain.linearRampToValueAtTime(1, t + 0.35 + FADE);
      nextStepTime = t + 0.4;
    } else {
      seqGain.gain.linearRampToValueAtTime(1, t + FADE);
      nextStepTime = t + 0.06;
    }
    stepIndex = 0;
    startTimer();
  }

  /** The sequencer's timer: 40/s, 10/s with a longer lookahead while the screen idles; none while hidden. */
  function startTimer() {
    if (!seqTimer && song !== null && !suspended) seqTimer = setEvery(tick, idleOn ? IDLE_TICK_MS : TICK_MS);
  }

  function stopTimer() {
    if (!seqTimer) return;
    clearTimer(seqTimer);
    seqTimer = 0;
  }

  function stopSequencer(fadeTime) {
    if (!song) return;
    const t = ctx.currentTime;
    seqGain.gain.cancelScheduledValues(t);
    seqGain.gain.setValueAtTime(seqGain.gain.value, t);
    seqGain.gain.linearRampToValueAtTime(0, t + fadeTime);
    song = null;
    stopTimer();
  }

  function tick() {
    if (!ctx || !song || suspended) return;
    // the intensity glide is tuned for 40 ticks/s; the idle timer (10/s) takes bigger steps
    intensity += (intensityTarget - intensity) * (idleOn ? 0.22 : 0.06);
    const now = ctx.currentTime;
    if (nextStepTime < now - 0.25) nextStepTime = now + 0.02; // fell behind (tab throttled): resync
    const cutoff = 900 + (song.bright * 0.5 + intensity * 0.6) * 8200;
    musicFilter.frequency.setTargetAtTime(cutoff, now, 0.25);
    const stepDur = 60 / song.bpm / 4;
    const ahead = idleOn ? IDLE_LOOKAHEAD : LOOKAHEAD;
    while (nextStepTime < now + ahead) {
      scheduleStep(stepIndex, nextStepTime, stepDur);
      nextStepTime += stepDur;
      stepIndex++;
    }
  }

  function scheduleStep(index, t, stepDur) {
    const s = song;
    const step = index & 15;
    const bar = index >> 4;
    const chord = s.prog[bar % s.prog.length];
    const root = s.root + chord[0];
    const q = chord[1];
    const kit = KITS[s.kit];
    const lvl = intensity;
    const fill = (bar & 7) === 7 && step >= 12;

    // pad: one sustained chord per bar
    if (step === 0) {
      const tones = chordTones(q);
      const len = stepDur * 16 + 0.25;
      for (let i = 0; i < 3; i++) {
        const n = root + 24 + tones[i];
        padVoice(t, mtof(n), len, 0.022 * s.padVol);
      }
    }
    // drums
    if (kit.kick && kit.kick[step] && (s.kit !== 'soft' || lvl > 0.05)) {
      kick(t, s.kit === 'soft' ? 0.32 : 0.55);
      pumpAt(t, stepDur);
    }
    if (lvl > 0.18 && kit.snare && (kit.snare[step] || (fill && step % 2 === 0))) snare(t, fill ? 0.16 : 0.22);
    if (lvl > 0.12 && kit.hat && kit.hat[step]) hat(t, s.kit === 'soft' ? 0.025 : 0.045, step % 4 === 2 && lvl > 0.5);
    if (lvl > 0.55 && kit.hat16 && kit.hat16[step]) hat(t, 0.022, false);
    // bass
    const b = BASS[s.bass];
    if (b && b[step] && lvl > 0.08) bassVoice(t, mtof(root + 12 + (b[step] === 2 ? 12 : 0)), stepDur * 1.6, 0.11);
    // arp
    const a = arpNote(s.arp, step, bar, q);
    if (a !== null && (s.kit !== 'soft' || step % 2 === 0)) arpVoice(t, mtof(root + 36 + a), stepDur * 0.9, 0.028 + lvl * 0.01);
    // lead: only when it gets hot
    if (s.lead && lvl > 0.68) {
      const m = s.lead[step];
      if (m !== null && m !== undefined) {
        const scale = s.arp === 'exotic' ? SCALE_PHRYGIAN_DOM : SCALE_MINOR;
        const deg = ((m % 7) + 7) % 7;
        const oct = Math.floor(m / 7);
        leadVoice(t, mtof(s.root + 48 + scale[deg] + oct * 12), stepDur * 1.8, 0.032);
      }
    }
  }

  /** Music oscillator voice; optional send (`sendTo` at `sendGain`), unhooked when the note ends. */
  function musicTone(t, type, f, dur, vol, dest, attack, detune, sendTo, sendGain) {
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f, t);
    if (detune) o.detune.setValueAtTime(detune, t);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + (attack || 0.005));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g);
    g.connect(dest);
    let s = null;
    if (sendTo) {
      s = ctx.createGain();
      s.gain.value = sendGain;
      g.connect(s);
      s.connect(sendTo);
    }
    o.start(t);
    o.stop(t + dur + 0.05);
    o.onended = () => {
      g.disconnect();
      if (s !== null) s.disconnect();
    };
    return g;
  }

  function padVoice(t, f, dur, vol) {
    for (let d = -1; d <= 1; d += 2) {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(f, t);
      o.detune.setValueAtTime(d * 8, t);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(700, t);
      lp.frequency.linearRampToValueAtTime(1500, t + dur * 0.5);
      lp.frequency.linearRampToValueAtTime(800, t + dur);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(vol, t + Math.min(0.5, dur * 0.3));
      g.gain.setValueAtTime(vol, t + dur - 0.3);
      g.gain.linearRampToValueAtTime(0.0001, t + dur);
      o.connect(lp);
      lp.connect(g);
      g.connect(pump);
      const s = ctx.createGain();
      s.gain.value = 0.35;
      g.connect(s);
      s.connect(reverbIn);
      o.start(t);
      o.stop(t + dur + 0.05);
      o.onended = () => {
        g.disconnect();
        s.disconnect();
      };
    }
  }

  function bassVoice(t, f, dur, vol) {
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(f, t);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.Q.value = 6;
    const top = 500 + intensity * 1400;
    lp.frequency.setValueAtTime(top, t);
    lp.frequency.exponentialRampToValueAtTime(180, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(lp);
    lp.connect(g);
    g.connect(pump);
    o.start(t);
    o.stop(t + dur + 0.05);
    o.onended = () => g.disconnect();
  }

  function arpVoice(t, f, dur, vol) {
    musicTone(t, 'square', f, dur, vol, musicFilter, 0.004, 0, delayIn, 0.55);
  }

  function leadVoice(t, f, dur, vol) {
    musicTone(t, 'sawtooth', f, dur, vol, musicFilter, 0.02, -6);
    musicTone(t, 'square', f, dur, vol * 0.7, musicFilter, 0.02, 6, reverbIn, 0.3);
  }

  function kick(t, vol) {
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(150, t);
    o.frequency.exponentialRampToValueAtTime(44, t + 0.12);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.32);
    o.connect(g);
    g.connect(musicFilter);
    o.start(t);
    o.stop(t + 0.36);
    o.onended = () => g.disconnect();
  }

  function snare(t, vol) {
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 1400;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.003);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.17);
    src.connect(hp);
    hp.connect(g);
    g.connect(musicFilter);
    const s = ctx.createGain();
    s.gain.value = 0.25;
    g.connect(s);
    s.connect(reverbIn);
    src.start(t, Math.random() * 0.5);
    src.stop(t + 0.2);
    src.onended = () => {
      g.disconnect();
      s.disconnect();
    };
    musicTone(t, 'triangle', 190, 0.09, vol * 0.5, musicFilter, 0.002);
  }

  function hat(t, vol, open) {
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 7200;
    const g = ctx.createGain();
    const len = open ? 0.16 : 0.045;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    src.connect(hp);
    hp.connect(g);
    g.connect(musicFilter);
    src.start(t, Math.random() * 0.5);
    src.stop(t + len + 0.03);
    src.onended = () => g.disconnect();
  }

  /** Sidechain feel: pad and bass dip on every kick and swell back. */
  function pumpAt(t, stepDur) {
    const g = pump.gain;
    g.cancelScheduledValues(t);
    g.setValueAtTime(0.45, t);
    g.linearRampToValueAtTime(1, t + stepDur * 3);
  }

  // ---------------------------------------------------------------------------------------------
  // lifecycle

  /** Call from every user gesture: starts (or after an iOS interruption restarts) the audio context. */
  function unlock() {
    if (destroyed) return;
    const fresh = !ctx || !master;
    if (!build()) return;
    unlocked = true;
    // 2.0.1: unlocked without a gesture (main.js: the Android app at boot, its WebView needs none) and
    // the new context does not run: should the WebView want a gesture after all, its clock stands
    // still, and every sound scheduled until the first tap (one of each kind, the first small ones,
    // every big moment) would play at once then – consume() and ui() wait until it runs instead. A
    // gesture ends the wait (its resume() below starts the context); no userActivation: a gesture.
    const ua = globalThis.navigator ? globalThis.navigator.userActivation : null;
    if (!ua || ua.isActive) waitRunning = false;
    else if (fresh && ctx.state !== 'running') waitRunning = true;
    // A gesture on a visible page while the hidden-app suspend still holds: its "visible again"
    // never arrived (a WebView can lose that event). The player is here – resume first.
    if (suspended && typeof document !== 'undefined' && document.visibilityState === 'visible') resume();
    if (!musicAudible() && !sfxAudible()) {
      // nothing can be heard: the context sleeps until music or effects are switched on
      if (curVoice === null && fading.size === 0) sleep();
      else muteSleepSoon();
      return;
    }
    sleeping = false;
    quietFrom = -1;
    // 'suspended', or Safari's 'interrupted' after a call or the app switcher
    if (ctx.state !== 'running' && ctx.state !== 'closed' && !suspended && typeof ctx.resume === 'function') {
      ctx.resume().catch(() => {});
    }
    applyMusic();
  }

  function music(track, opts) {
    const next = typeof track === 'string' ? track : null;
    const restart = !!(opts && opts.restart);
    if (next !== wantTrack) wantRestart = restart;
    else if (restart) wantRestart = true; // also restarts the song that is playing (applyMusic)
    wantTrack = next;
    // a prepared song is either the one wanted now (applyMusic uses it) or not needed any more
    if (pinned !== null) {
      const t = pinned;
      pinned = null;
      if (t !== next) release(t);
    }
    if (ctx && master) applyMusic();
    pumpPrefetch(); // the wanted song downloads first, even before the first gesture
  }

  function setIntensity(v) {
    intensityTarget = clamp01(+v || 0);
  }

  function setMusicEnabled(on) {
    const changed = musicEnabled !== !!on;
    musicEnabled = !!on;
    dropPinnedIfSilent();
    if (ctx && master) {
      // 2.0.1: the bus only on a change – main.js applies every setting on every change, and this
      // ramp (with the old slider level) scheduled after the slider's SetTarget replaced it: a tap
      // on the music slider did nothing until the next, unrelated settings change
      if (changed) {
        const t = ctx.currentTime;
        musicBus.gain.cancelScheduledValues(t);
        musicBus.gain.setValueAtTime(musicBus.gain.value, t);
        musicBus.gain.linearRampToValueAtTime(musicEnabled ? MUSIC_GAIN * musicVol : 0, t + 0.3);
      }
      applyMusic();
      if (changed) soundSwitched();
    }
    pumpPrefetch(); // music back on: the remembered songs download, one at a time
  }

  function setSfxEnabled(on) {
    const changed = sfxEnabled !== !!on;
    sfxEnabled = !!on;
    if (sfxEnabled) pumpSamples();
    if (!ctx || !master) return;
    sfxBus.gain.setTargetAtTime(sfxEnabled ? SFX_GAIN * sfxVol : 0, ctx.currentTime, 0.05);
    if (changed) soundSwitched();
  }

  /** 2.0 Phase 7: the music slider (0..1), live with a short ramp; 2.0.1: at 0 the music is off. */
  function setMusicVolume(v) {
    const was = musicAudible();
    const gain = volGain(v);
    const changed = gain !== musicVol;
    musicVol = gain;
    dropPinnedIfSilent();
    if (ctx && master && changed) {
      // cancel first: a ramp still under way (the music switch's 0.3 s fade) would replace this
      // target and end on the old level (Web Audio: a ramp after a SetTarget event replaces it)
      const g = musicBus.gain;
      const t = ctx.currentTime;
      g.cancelScheduledValues(t);
      g.setValueAtTime(g.value, t);
      g.setTargetAtTime(musicEnabled ? MUSIC_GAIN * musicVol : 0, t, 0.05);
    }
    if (musicAudible() === was) return;
    // to or from 0: like the switch – the song stops (and is freed) or comes back where it stopped
    if (ctx && master) {
      applyMusic();
      soundSwitched();
    }
    pumpPrefetch();
  }

  /** 2.0 Phase 7: the effects slider (0..1), live with a short ramp; 2.0.1: at 0 the effects are off. */
  function setSfxVolume(v) {
    const was = sfxAudible();
    sfxVol = volGain(v);
    if (sfxAudible() && !was) pumpSamples();
    if (!ctx || !master) return;
    sfxBus.gain.setTargetAtTime(sfxEnabled ? SFX_GAIN * sfxVol : 0, ctx.currentTime, 0.05);
    if (sfxAudible() !== was) soundSwitched();
  }

  /** Music silenced (switch, or the slider at 0): a song prepared ahead is not kept decoded. */
  function dropPinnedIfSilent() {
    if (musicAudible() || pinned === null) return;
    const t = pinned;
    pinned = null;
    release(t);
  }

  /** Music or effects switched: both off → the context sleeps soon (after the fades); one on → awake. */
  function soundSwitched() {
    if (musicAudible() || sfxAudible()) wake();
    else muteSleepSoon();
  }

  /**
   * Music and effects both off: the context sleeps once the music has faded out – a fade frozen by
   * the sleep would keep its song decoded (~70 MB) until the next wake.
   */
  function muteSleepSoon() {
    if (muteTimer || external || sleeping || destroyed) return;
    muteTimer = setTimer(() => {
      muteTimer = 0;
      if (musicAudible() || sfxAudible() || suspended) return; // hidden: resume() looks again
      if (curVoice !== null || fading.size > 0) muteSleepSoon();
      else sleep();
    }, MUTE_SLEEP_MS);
  }

  function duck(on) {
    const v = !!on;
    if (v === ducked) return;
    ducked = v;
    if (!ctx || !master) return;
    musicDuck.gain.setTargetAtTime(v ? DUCK_GAIN : 1, ctx.currentTime, v ? 0.08 : 0.35);
    // 2.0.1: the screen over the run closed – the held evolution fanfare plays with its banner now
    if (!v && evolveHeld) {
      evolveHeld = false;
      if (!sfxAudible() || suspended || !unlocked) return;
      if (sleeping) wake();
      playEvolve(ctx.currentTime + 0.005);
    }
  }

  /**
   * keep (2.1.3, a native ad): the decoded song stays and waits with the context – the game goes on right
   * after the ad, and decoding ~70 MB again then cost frames. A plain suspend() (the app in the
   * background) frees it as before, also when it follows a keeping one.
   */
  function suspend(opts) {
    const keep = !!opts && opts.keep === true;
    if (suspended) {
      if (!keep) freeSongs();
      return;
    }
    suspended = true;
    stopTimer(); // the synth song waits without its timer
    if (!keep) freeSongs();
    endSamples(0); // 2.0.1: a stinger frozen now would play its rest after the return
    if (ctx && !external && typeof ctx.suspend === 'function') ctx.suspend().catch(() => {});
  }

  /**
   * 2.0 QA (plan Phase 1.6): in the background the decoded songs are freed – about 70 MB each (two
   * around a boss switch), which made the app a likely target of Android's memory reclaim. Their
   * compressed bytes stay; on return (resume → applyMusic) the song is decoded again and continues
   * where it stopped, with its usual fade-in. The synth song is not affected.
   */
  function freeSongs() {
    if (!ctx) return;
    const t = ctx.currentTime;
    const stopVoice = (v) => {
      v.src.onended = null;
      try {
        v.src.stop();
      } catch {
        // already stopped
      }
      try {
        v.src.disconnect();
        v.gain.disconnect();
      } catch {
        // already disconnected
      }
    };
    if (curVoice) {
      positions.set(curVoice.track, voicePos(curVoice, t));
      stopVoice(curVoice);
      curVoice = null;
      if (curMode === 'file') {
        curTrack = null; // applyMusic starts it again on return
        curMode = null;
      }
    }
    for (const v of fading) stopVoice(v);
    fading.clear();
    pinned = null;
    decoded.clear();
  }

  function resume() {
    if (!suspended) return;
    suspended = false;
    quietFrom = -1;
    sleeping = false;
    if (ctx && !external && unlocked && typeof ctx.resume === 'function') ctx.resume().catch(() => {});
    if (ctx && song) {
      nextStepTime = ctx.currentTime + 0.05;
      startTimer();
    }
    applyMusic();
    if (!musicAudible() && !sfxAudible() && unlocked) muteSleepSoon(); // all sound off: back to sleep
  }

  /** 2.0.1: the context unlocked without a gesture runs now – the wait ends (see unlock). */
  function running() {
    if (ctx.state !== 'running') return false;
    waitRunning = false;
    return true;
  }

  /**
   * The context should be running but is not (the system stopped it: a call, another app taking
   * the audio output, a WebView coming back from an interruption without telling the page). Tries
   * to start it again; main.js calls this about once a second. → true when it had to act
   */
  function heal() {
    if (!ctx || !master || external || destroyed || !unlocked || suspended || sleeping) return false;
    if (!musicAudible() && !sfxAudible()) return false;
    if (ctx.state === 'running' || ctx.state === 'closed' || typeof ctx.resume !== 'function') return false;
    ctx.resume().catch(() => {});
    if (song) {
      nextStepTime = ctx.currentTime + 0.05; // the synth song goes on from now
      startTimer();
    }
    return true;
  }

  /**
   * The screen idles (main.js §15.6: 8 s without input on a calm screen; a running run never does).
   * Called repeatedly while idle: once nothing has been audible for IDLE_SLEEP s (no song, no fade,
   * no effect voice; the reverb and delay tails ring out meanwhile) the context sleeps – the output
   * stream and the audio thread rest. idle(false) (any input) wakes it, so do a sound and a song.
   * A synth song keeps playing on an idle screen, with a slower timer.
   */
  function idle(on) {
    if (!ctx || !master || external || destroyed) return;
    const v = !!on;
    if (v !== idleOn) {
      idleOn = v;
      if (seqTimer) {
        stopTimer();
        startTimer();
      }
    }
    if (!v) {
      wake();
      return;
    }
    if (sleeping || suspended || !unlocked || ctx.state !== 'running') return;
    if (curVoice !== null || song !== null || fading.size > 0 || voices > 0) {
      quietFrom = -1;
      return;
    }
    const t = ctx.currentTime;
    if (quietFrom < 0) quietFrom = t;
    else if (t - quietFrom >= IDLE_SLEEP) sleep();
  }

  /** Suspends the context because nothing can be heard (not the hidden-app suspend()). */
  function sleep() {
    if (sleeping || suspended || external || destroyed || !ctx || !master || !unlocked) return;
    sleeping = true;
    quietFrom = -1;
    // also when not 'running' yet: a context created by this very gesture may still be starting up
    if (ctx.state !== 'closed' && typeof ctx.suspend === 'function') ctx.suspend().catch(() => {});
  }

  /** Wakes a sleeping context (a sound, a song, input); with music and effects both off it sleeps on. */
  function wake() {
    quietFrom = -1;
    if (!sleeping || (!musicAudible() && !sfxAudible())) return;
    sleeping = false;
    if (ctx && !suspended && ctx.state !== 'closed' && typeof ctx.resume === 'function') ctx.resume().catch(() => {});
  }

  function destroy() {
    destroyed = true;
    stopTimer();
    if (muteTimer) clearTimer(muteTimer);
    muteTimer = 0;
    prefetchQueue.length = 0;
    pinned = null;
    for (const v of [curVoice, ...fading]) {
      if (!v) continue;
      try {
        v.src.stop();
      } catch {
        // already stopped
      }
    }
    curVoice = null;
    fading.clear();
    decoded.clear();
    bytes.clear();
    sampleBufs.clear();
    sampleBytes.clear();
    if (ctx && !external && typeof ctx.close === 'function') ctx.close().catch(() => {});
    ctx = null;
    master = null;
  }

  if (external) build();
  else loadManifest(); // tiny; the first music() call then needs no extra round trip

  return {
    unlock,
    consume,
    ui,
    cue, // 2.3 A
    setMusicDepth, // 2.3 A
    music,
    has,
    prefetch,
    prepare,
    setIntensity,
    setMusicEnabled,
    setSfxEnabled,
    setMusicVolume,
    setSfxVolume,
    samplesReady,
    stopAccents,
    fadeAccents,
    duck,
    suspend,
    resume,
    heal,
    idle,
    destroy,
    state: () => ({
      ready: !!(ctx && master),
      unlocked,
      track: curTrack,
      mode: curMode,
      voices,
      context: ctx ? ctx.state : null,
      playing: !!curVoice,
      position: curVoice && ctx ? Math.round(voicePos(curVoice, ctx.currentTime) * 10) / 10 : null,
      fading: Array.from(fading, (v) => v.track),
      decoded: Array.from(decoded.keys()), // memory: just the audible song(s), plus a prepared one
      downloaded: Array.from(bytes.keys()).filter((k) => bytes.get(k)),
      samples: Array.from(sampleBufs.keys()).filter((k) => sampleBufs.get(k)), // 2.0: decoded accents
      prepared: pinned,
      sleeping,
      suspended,
      sfxEnabled,
      musicEnabled,
      ducked,
      played, // effects played so far (sim and UI); with effects off it stands still
      dropped,
      peakVoices,
    }),
    /** Mix check: sounds played per effect, small one-shots dropped (voice cap or budget), peak voices. */
    stats: () => ({ fired: Object.assign({}, fired), dropped, peakVoices }),
    /** Test hook: play one named effect now (returns false when unknown or audio is off). */
    play(name, ...args) {
      if (!ctx || !master || !unlocked) return false;
      if (!hasEffect(name)) return false;
      if (sleeping) wake();
      fire(name, ctx.currentTime + 0.003, args[0], args[1], args[2]);
      return true;
    },
    /**
     * Test hook for an OfflineAudioContext: schedules `bars` bars of a procedural song from
     * time `at` without the real-time timer (the offline clock does not advance before rendering).
     */
    scheduleSong(track, bars = 4, level = 0.8, at = 0.05) {
      if (!ctx || !master || !SONGS[track]) return false;
      song = SONGS[track];
      intensity = intensityTarget = clamp01(level);
      if (delayIn && delayIn.delay) delayIn.delay.delayTime.setValueAtTime((60 / song.bpm) * 0.75, 0);
      seqGain.gain.setValueAtTime(1, 0);
      musicFilter.frequency.setValueAtTime(900 + (song.bright * 0.5 + intensity * 0.6) * 8200, 0);
      const stepDur = 60 / song.bpm / 4;
      for (let i = 0; i < bars * 16; i++) scheduleStep(i, at + i * stepDur, stepDur);
      return true;
    },
    effects: Object.keys(fx),
    songs: Object.keys(SONGS),
  };
}
