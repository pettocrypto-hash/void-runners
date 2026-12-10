// Run snapshot (2.0): world ⇄ plain JSON data, so a run survives the app being killed in the
// background and continues bit-exactly (same seed streams, same ids, same step results).
// Pure conversion: no DOM, no storage, no Math.random, no Date. Storing the data is the shell's job.
//
//   snapshotWorld(world) → data      JSON-safe; never mutates the world; THROWS on a value kind it
//                                    has no codec for (function, Map, unknown class …): a new world
//                                    field must fail loudly in tests instead of silently losing state
//   restoreWorld(data) → World|null  null for missing/corrupt data, another SNAPSHOT_VERSION or
//                                    another CONFIG.version; never throws
//   worldDigest(world) → string      hash over everything that influences future steps (tests)
//
// Format (SNAPSHOT_VERSION 1): { v, game, counters: { poolId, portalSeq }, root, objs: [entry] }
// Every object of the world graph is ONE table entry, so shared references and cycles survive;
// values point at entries by [id]. Values:
//   number (finite, not -0) | string | boolean | null      as is
//   [id]                    table entry
//   ['n', 'NaN' | 'Infinity' | '-Infinity' | '-0']   numbers JSON cannot hold
//   ['u']                   undefined          ['h'] array hole
// Entries:
//   { key: value, … }       plain object
//   ['A', value, …]         array
//   ['T', ctor, n, …]       typed array (numbers or ['n', …])
//   ['C', key, key, …]      a live CONFIG object by path (restored as that object, never a copy)
//   ['I', poolEntry, i]     slot i of a pool (an entity referenced from elsewhere: boss, boss slot …)
//   ['X', codec, …]         class instance: RNG, Pool, SpatialGrid, EventQueue (Encoder.entry)
// Pools store every slot that was ever spawned (0 .. used: the live range plus the free slots with
// their stale fields, so the restored memory image is exact – a recycled slot or a reference to a
// just-killed entity behaves the same) column by column with one key list per pool: ['=', value]
// when every slot holds the same value, ['f', base64] for all-number columns where 8 raw bytes per
// value (little endian, exact incl. -0/NaN/±Infinity) beat decimal text, else ['v', value, …].
// Never-spawned slots (id 0, always behind `used`) come back as fresh factory objects of a template
// world.
//
// Rebuilt instead of stored: world.grid (rebuilt by stepWorld before its first query in every step;
// nothing outside stepWorld reads it), world.events (presentation only, the sim never reads it back).
// Skipped: world.bot (autoplay scratch, restored as null). Module state the sim depends on: the pool
// id counter (core/pool.js; enemy separation orders by id) and the portal id counter
// (extraction.js) – both travel in `counters` and are only ever raised on restore.
import { CONFIG } from '../config.js';
import { RNG } from '../core/rng.js';
import { Pool, getNextPoolId, ensureNextPoolId } from '../core/pool.js';
import { SpatialGrid } from '../core/grid.js';
import { EventQueue } from '../core/events.js';
import { abyssMods, createWorld } from './world.js';
import { getPortalSeq, ensurePortalSeq } from './extraction.js';
import { creditFlow } from './pickups.js';
import { buildRules, buildWeekRules, rulesEqual, weekOf, WEEK_PAY_MIN } from './rules.js';
import { ABYSS_ZONE, abyssDepthsPaid, abyssFactors, abyssGateBoss, abyssMinisDue, abyssWageMax, depthStart } from './abyss.js';

export const SNAPSHOT_VERSION = 1;

const SKIP_ROOT = { bot: null }; // world fields replaced by a fixed value (autoplay scratch)
const STATES = ['playing', 'levelup', 'portal', 'pact', 'dead', 'extracted']; // 2.3 D: 'pact' (the abyss's pacts)
const TYPED = {
  Float64Array,
  Float32Array,
  Int32Array,
  Uint32Array,
  Int16Array,
  Uint16Array,
  Int8Array,
  Uint8Array,
  Uint8ClampedArray,
};
const N_NAN = ['n', 'NaN'];
const N_INF = ['n', 'Infinity'];
const N_NINF = ['n', '-Infinity'];
const N_NEG0 = ['n', '-0'];
const UNDEF = ['u'];
const HOLE = ['h'];
const MAX_CAP = 1 << 16; // sanity bound for rebuilt containers (corrupt data must not allocate GBs)

// --- base64 of Float64 columns (no btoa/Buffer: the same in every host) -------------------------

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const B64_INV = new Int16Array(128).fill(-1);
for (let i = 0; i < 64; i++) B64_INV[B64.charCodeAt(i)] = i;
const LE = new Uint8Array(new Float64Array([1]).buffer)[7] === 0x3f; // host byte order

function toBase64(f64) {
  const b = new Uint8Array(f64.buffer);
  if (!LE) for (let i = 0; i < b.length; i += 8) b.subarray(i, i + 8).reverse();
  const parts = [];
  let chunk = '';
  for (let i = 0; i < b.length; i += 3) {
    const n = (b[i] << 16) | ((b[i + 1] | 0) << 8) | (b[i + 2] | 0);
    chunk += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + (i + 1 < b.length ? B64[(n >> 6) & 63] : '=') + (i + 2 < b.length ? B64[n & 63] : '=');
    if (chunk.length >= 4096) {
      parts.push(chunk);
      chunk = '';
    }
  }
  parts.push(chunk);
  return parts.join('');
}

function fromBase64(str, n) {
  if (typeof str !== 'string' || str.length !== Math.ceil((n * 8) / 3) * 4) throw new Error('bad base64');
  const b = new Uint8Array(n * 8);
  let o = 0;
  for (let i = 0; i < str.length; i += 4) {
    let v = 0;
    for (let k = 0; k < 4; k++) {
      const ch = str.charCodeAt(i + k);
      const d = ch === 61 ? 0 : ch < 128 ? B64_INV[ch] : -1; // 61 = '=' padding
      if (d < 0) throw new Error('bad base64');
      v = (v << 6) | d;
    }
    if (o < b.length) b[o++] = (v >> 16) & 255;
    if (o < b.length) b[o++] = (v >> 8) & 255;
    if (o < b.length) b[o++] = v & 255;
  }
  if (!LE) for (let i = 0; i < b.length; i += 8) b.subarray(i, i + 8).reverse();
  return new Float64Array(b.buffer);
}

// --- CONFIG references -------------------------------------------------------------------------

let cfgPaths = null; // Map(CONFIG object → [key, …]), built on first use

function configPaths() {
  if (cfgPaths !== null) return cfgPaths;
  const map = new Map();
  const walk = (o, path) => {
    if (map.has(o)) return;
    map.set(o, path);
    for (const k of Object.keys(o)) {
      const v = o[k];
      if (v !== null && (typeof v === 'object' || typeof v === 'function')) walk(v, path.concat(k));
    }
  };
  walk(CONFIG, []);
  cfgPaths = map;
  return map;
}

function resolveConfig(enc) {
  let o = CONFIG;
  for (let i = 1; i < enc.length; i++) {
    const k = enc[i];
    if ((typeof k !== 'string' && typeof k !== 'number') || o === null || (typeof o !== 'object' && typeof o !== 'function')) throw new Error('bad config path');
    if (!Object.prototype.hasOwnProperty.call(o, k)) throw new Error('bad config path');
    o = o[k];
  }
  if (o === null || (typeof o !== 'object' && typeof o !== 'function')) throw new Error('bad config path');
  return o;
}

// --- encoding ----------------------------------------------------------------------------------

function sameKeys(a, keys) {
  if (a.length !== keys.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== keys[i]) return false;
  return true;
}

function className(o) {
  const p = Object.getPrototypeOf(o);
  return p && p.constructor && p.constructor.name ? p.constructor.name : 'unknown prototype';
}

class Encoder {
  constructor(world) {
    this.world = world;
    this.cfg = configPaths();
    this.ids = new Map(); // object → entry id
    this.objs = [];
    this.owner = new Map(); // pool item → { info, index }
    this.pools = []; // { pool, id, key, keys, used, cols }
    this.path = [];
  }

  fail(what) {
    throw new Error(`snapshot: unsupported ${what} at world.${this.path.join('.')}`);
  }

  run() {
    const w = this.world;
    // Pools first (world top level, ARCHITECTURE §5.2): their slots must be known before anything
    // refers to them. A pool anywhere else fails loudly in ref().
    for (const k of Object.keys(w)) {
      const v = w[k];
      if (!(v instanceof Pool) || this.ids.has(v)) continue;
      const id = this.objs.length;
      this.objs.push(null);
      this.ids.set(v, id);
      const own = Object.keys(v);
      // 2.0 Phase 8: 'refused' is a diagnostics counter (core/pool.js), not run state – it is not saved
      if (!sameKeys(own, ['capacity', 'items', 'count', 'refused']) && !sameKeys(own, ['capacity', 'items', 'count'])) this.fail(`Pool field (${own.join(',')})`);
      const keys = Object.keys(v.items[0]);
      // slots behind the highest ever-spawned one are untouched factory objects (sweep only swaps
      // inside the live range, spawn always sets an id ≥ 1)
      let used = v.items.length;
      while (used > v.count && v.items[used - 1].id === 0 && v.items[used - 1].alive === false) used--;
      const info = { pool: v, id, key: k, keys, used, cols: null };
      this.pools.push(info);
      for (let i = 0; i < v.items.length; i++) this.owner.set(v.items[i], { info, index: i });
    }
    for (let p = 0; p < this.pools.length; p++) {
      const info = this.pools[p];
      this.path.push(info.key);
      info.cols = this.columns(info);
      this.path.pop();
    }
    const root = this.val(w);
    for (let p = 0; p < this.pools.length; p++) {
      const info = this.pools[p];
      this.objs[info.id] = ['X', 'Pool', info.key, info.pool.capacity, info.pool.count, info.used, info.keys, info.cols];
    }
    return {
      v: SNAPSHOT_VERSION,
      game: CONFIG.version,
      counters: { poolId: getNextPoolId(), portalSeq: getPortalSeq() },
      root,
      objs: this.objs,
    };
  }

  /** Slots 0 .. used of a pool, column by column (see the format above). */
  columns(info) {
    const items = info.pool.items;
    const n = info.used;
    const keys = info.keys;
    for (let i = 0; i < n; i++) {
      if (sameKeys(Object.keys(items[i]), keys)) continue;
      this.path.push(i);
      this.fail('pooled object shape (fields added or removed after the factory)');
    }
    const cols = new Array(keys.length);
    for (let j = 0; j < keys.length; j++) {
      const k = keys[j];
      this.path.push(k);
      let same = true;
      let nums = true;
      let text = 0; // rough JSON length of the 'v' form
      const v0 = n > 0 ? items[0][k] : undefined;
      for (let i = 0; i < n; i++) {
        const v = items[i][k];
        if (same && !Object.is(v, v0)) same = false;
        if (nums) {
          if (typeof v !== 'number') nums = false;
          else text += v === (v | 0) ? (v > -10 && v < 10 ? 2 : 6) : 19;
        }
      }
      if (n > 0 && same) cols[j] = ['=', this.val(v0)];
      else if (nums && n > 0 && text > Math.ceil((n * 8) / 3) * 4) {
        const f = new Float64Array(n);
        for (let i = 0; i < n; i++) f[i] = items[i][k];
        cols[j] = ['f', toBase64(f)];
      } else {
        const col = new Array(n + 1);
        col[0] = 'v';
        for (let i = 0; i < n; i++) {
          this.path.push(i);
          col[i + 1] = this.val(items[i][k]);
          this.path.pop();
        }
        cols[j] = col;
      }
      this.path.pop();
    }
    return cols;
  }

  val(v) {
    switch (typeof v) {
      case 'number':
        if (v !== v) return N_NAN;
        if (v === Infinity) return N_INF;
        if (v === -Infinity) return N_NINF;
        if (v === 0 && 1 / v < 0) return N_NEG0;
        return v;
      case 'string':
      case 'boolean':
        return v;
      case 'undefined':
        return UNDEF;
      case 'object':
        return v === null ? null : this.ref(v);
      case 'function':
        return this.cfg.has(v) ? this.ref(v) : this.fail('function');
      default:
        return this.fail(typeof v);
    }
  }

  ref(o) {
    const known = this.ids.get(o);
    if (known !== undefined) return [known];
    const id = this.objs.length;
    this.objs.push(null);
    this.ids.set(o, id);
    const cp = this.cfg.get(o);
    if (cp !== undefined) {
      this.objs[id] = ['C', ...cp];
      return [id];
    }
    const slot = this.owner.get(o);
    if (slot !== undefined) {
      if (slot.index >= slot.info.used) return this.fail('reference to a never-spawned pool slot');
      this.objs[id] = ['I', slot.info.id, slot.index];
      return [id];
    }
    this.objs[id] = this.entry(o);
    return [id];
  }

  entry(o) {
    if (Array.isArray(o)) {
      const out = new Array(o.length + 1);
      out[0] = 'A';
      for (let i = 0; i < o.length; i++) {
        if (!(i in o)) {
          out[i + 1] = HOLE;
          continue;
        }
        this.path.push(i);
        out[i + 1] = this.val(o[i]);
        this.path.pop();
      }
      return out;
    }
    if (ArrayBuffer.isView(o)) {
      const name = className(o);
      if (TYPED[name] === undefined || Object.getPrototypeOf(o) !== TYPED[name].prototype) return this.fail(name);
      if (o.byteOffset !== 0 || o.byteLength !== o.buffer.byteLength) return this.fail(`${name} view sharing a buffer`);
      const out = new Array(o.length + 2);
      out[0] = 'T';
      out[1] = name;
      for (let i = 0; i < o.length; i++) {
        const x = o[i];
        out[i + 2] = x === x && x !== Infinity && x !== -Infinity && !(x === 0 && 1 / x < 0) ? x : this.val(x);
      }
      return out;
    }
    const proto = Object.getPrototypeOf(o);
    if (proto === Object.prototype || proto === null) {
      const out = {};
      const root = o === this.world;
      for (const k of Object.keys(o)) {
        if (k === '__proto__') return this.fail('key __proto__');
        this.path.push(k);
        out[k] = root && Object.prototype.hasOwnProperty.call(SKIP_ROOT, k) ? SKIP_ROOT[k] : this.val(o[k]);
        this.path.pop();
      }
      return out;
    }
    if (proto === RNG.prototype) {
      if (!sameKeys(Object.keys(o), ['a', 'b', 'c', 'd'])) return this.fail('RNG field');
      return ['X', 'RNG', o.a, o.b, o.c, o.d];
    }
    if (proto === SpatialGrid.prototype) return ['X', 'SpatialGrid', o.cellSize, o.capacity, Math.round(Math.log2(o.mask + 1))];
    if (proto === EventQueue.prototype) return ['X', 'EventQueue', o.items.length];
    if (proto === Pool.prototype) return this.fail('Pool outside the world top level');
    return this.fail(className(o));
  }
}

/** Plain JSON-safe copy of everything the run needs to continue (see the format above). */
export function snapshotWorld(world) {
  return new Encoder(world).run();
}

// --- decoding ----------------------------------------------------------------------------------

function isInt(n, lo, hi) {
  return typeof n === 'number' && Number.isInteger(n) && n >= lo && n <= hi;
}

class Decoder {
  constructor(data, template) {
    this.data = data;
    this.tpl = template;
    this.objs = data.objs;
    this.shells = new Array(this.objs.length);
  }

  run() {
    const objs = this.objs;
    const n = objs.length;
    for (let i = 0; i < n; i++) {
      const e = objs[i];
      if (e !== null && typeof e === 'object' && !Array.isArray(e)) this.shells[i] = {};
      else if (Array.isArray(e) && e[0] !== 'I') this.shells[i] = this.shell(e);
    }
    for (let i = 0; i < n; i++) {
      const e = objs[i];
      if (!Array.isArray(e) || e[0] !== 'I') continue;
      const pool = this.shells[e[1]];
      if (!isInt(e[1], 0, n - 1) || !(pool instanceof Pool) || !isInt(e[2], 0, objs[e[1]][5] - 1)) throw new Error('bad slot');
      this.shells[i] = pool.items[e[2]];
    }
    for (let i = 0; i < n; i++) this.fill(objs[i], this.shells[i]);
    return this.val(this.data.root);
  }

  shell(e) {
    switch (e[0]) {
      case 'A':
        return [];
      case 'C':
        return resolveConfig(e);
      case 'T': {
        const C = Object.prototype.hasOwnProperty.call(TYPED, e[1]) ? TYPED[e[1]] : null;
        if (C === null) throw new Error('bad typed array');
        return new C(e.length - 2);
      }
      case 'X':
        switch (e[1]) {
          case 'RNG':
            return Object.create(RNG.prototype);
          case 'Pool': {
            const key = e[2];
            const tp = typeof key === 'string' && Object.prototype.hasOwnProperty.call(this.tpl, key) ? this.tpl[key] : null;
            if (!(tp instanceof Pool) || e[3] !== tp.capacity || !isInt(e[4], 0, tp.capacity) || !isInt(e[5], e[4], tp.capacity)) throw new Error('bad pool');
            // free slots: the template's fresh factory objects (the template world is thrown away)
            const p = Object.create(Pool.prototype);
            p.capacity = tp.capacity;
            p.items = tp.items;
            p.count = e[4];
            p.refused = 0; // diagnostics start anew in a continued run
            return p;
          }
          case 'SpatialGrid':
            if (!(e[2] > 0) || !isInt(e[3], 1, MAX_CAP) || !isInt(e[4], 1, 16)) throw new Error('bad grid');
            return new SpatialGrid(e[2], e[3], e[4]);
          case 'EventQueue':
            if (!isInt(e[2], 1, MAX_CAP)) throw new Error('bad event queue');
            return new EventQueue(e[2]);
          default:
            throw new Error('bad codec');
        }
      default:
        throw new Error('bad entry');
    }
  }

  fill(e, out) {
    if (!Array.isArray(e)) {
      for (const k in e) {
        if (k === '__proto__') throw new Error('bad key');
        out[k] = this.val(e[k]);
      }
      return;
    }
    switch (e[0]) {
      case 'A':
        out.length = e.length - 1;
        for (let i = 1; i < e.length; i++) {
          const v = e[i];
          if (Array.isArray(v) && v.length === 1 && v[0] === 'h') continue;
          out[i - 1] = this.val(v);
        }
        return;
      case 'T':
        for (let i = 2; i < e.length; i++) {
          const v = this.val(e[i]);
          if (typeof v !== 'number') throw new Error('bad typed value');
          out[i - 2] = v;
        }
        return;
      case 'X':
        if (e[1] === 'RNG') {
          for (let i = 2; i < 6; i++) if (!isInt(e[i], -2147483648, 4294967295)) throw new Error('bad rng');
          out.a = e[2];
          out.b = e[3];
          out.c = e[4];
          out.d = e[5];
        } else if (e[1] === 'Pool') this.fillPool(e, out);
        return;
      default:
        return; // 'I': the slot object is filled by its pool
    }
  }

  fillPool(e, pool) {
    const n = e[5];
    const keys = e[6];
    const cols = e[7];
    // same factory shape as this build's template (guards against hand-edited or stale data)
    if (!Array.isArray(keys) || !sameKeys(Object.keys(pool.items[0]), keys)) throw new Error('bad pool keys');
    if (!Array.isArray(cols) || cols.length !== keys.length) throw new Error('bad pool columns');
    const items = pool.items;
    for (let j = 0; j < keys.length; j++) {
      const k = keys[j];
      const c = cols[j];
      if (!Array.isArray(c)) throw new Error('bad column');
      if (c[0] === '=' && c.length === 2) {
        const v = this.val(c[1]);
        for (let i = 0; i < n; i++) items[i][k] = v;
      } else if (c[0] === 'f' && c.length === 2) {
        const f = fromBase64(c[1], n);
        for (let i = 0; i < n; i++) items[i][k] = f[i];
      } else if (c[0] === 'v' && c.length === n + 1) {
        for (let i = 0; i < n; i++) items[i][k] = this.val(c[i + 1]);
      } else throw new Error('bad column');
    }
  }

  val(v) {
    if (v === null || typeof v !== 'object') {
      if (typeof v === 'number' || typeof v === 'string' || typeof v === 'boolean' || v === null) return v;
      throw new Error('bad value');
    }
    if (!Array.isArray(v) || v.length === 0) throw new Error('bad value');
    const t = v[0];
    if (typeof t === 'number') {
      if (v.length !== 1 || !isInt(t, 0, this.shells.length - 1) || this.shells[t] === undefined) throw new Error('bad ref');
      return this.shells[t];
    }
    switch (t) {
      case 'n':
        switch (v[1]) {
          case 'NaN':
            return NaN;
          case 'Infinity':
            return Infinity;
          case '-Infinity':
            return -Infinity;
          case '-0':
            return -0;
          default:
            throw new Error('bad number');
        }
      case 'u':
        return undefined;
      default:
        throw new Error('bad value');
    }
  }
}

function kindOf(v) {
  if (v === null) return 'null';
  if (typeof v !== 'object') return typeof v;
  return Array.isArray(v) ? 'array' : className(v);
}

/** Every field of `ref` exists in `obj` with the same kind (null stands in for any object/value). */
function sameShape(obj, ref) {
  if (obj === null || typeof obj !== 'object') return false;
  for (const k of Object.keys(ref)) {
    if (!(k in obj)) return false;
    const a = kindOf(obj[k]);
    const b = kindOf(ref[k]);
    if (a !== b && a !== 'null' && b !== 'null' && !(a === 'undefined' || b === 'undefined')) return false;
  }
  return true;
}

const ABYSS_KEYS = ['depth', 'clock', 'gate', 'bosses', 'minis', 'wage', 'pacts', 'offer', 'packDue', 'crackT', 'stormOn', 'f', 'dev'];
const FACTOR_KEYS = ['hp', 'damage', 'rate', 'alive', 'speed'];

/** Equal up to the last bits a floating-point function may differ in between two engines (a WebView update). */
function near(a, b) {
  return typeof a === 'number' && typeof b === 'number' && Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(b));
}

function plainWithKeys(o, keys) {
  if (o === null || typeof o !== 'object' || Object.getPrototypeOf(o) !== Object.prototype) return false;
  const own = Object.keys(o);
  return own.length === keys.length && keys.every((k) => own.includes(k));
}

/**
 * 2.2 A: an abyss world continues only as createWorld and the abyss step build one – its block whole and consistent
 * (game/abyss.js: the depth, the clock within the depth or at the end of its block in a gate, the bosses killed and the
 * mini-bosses due for that depth, the storm and the factors of that depth), in the world of ION-STURM at heat 0 (mods
 * as abyssMods builds them), without the daily, a week, a relic or a planned portal or boss, with its own random
 * stream, and the boss slots at their abyss scale. Anything else would play or book another run than the one saved (or
 * a forged one): the shell books it from its saved summary instead.
 * 2.3 (fail closed like the rest): the clock of 2.3 B (depthStart); the wage (C) a whole number, and in a run that is
 * no test run all it banked, within what the depths and wardens paid without a pact and with a pact after every
 * warden (abyssWageMax); the pacts (D) known ids, each once, no more than the wardens killed (a test run: the cheat
 * __vr.abyssPact deals more); an offer only of known ids not taken, at most CONFIG.abyss.pacts.offer, while the run
 * waits for it (state 'pact', or 'playing' / 'dead' in between: a revive) and a warden's pact is still to take – and
 * state 'pact' only with an offer; the elite pack due only from its depth on; the crack timer within (0, every].
 */
/**
 * 2.2 A: a mini-boss's HP scale in the abyss – the depth factor of a depth it came in (game/bosses.js spawnAbyssBosses:
 * ab.f.hp then, so the current depth or an earlier one), or 1 (a debug spawn, cheats.spawnBoss). Never more.
 * 2.3 tuning: the curve may start before depth 1 (curve.after below 1), so no depth need have the factor 1 – a debug
 * spawn's 1 then counts in a test run only (every cheat marks one), and the walk ends where the factors no longer
 * change (the depths up to curve.after and late.after share one).
 */
function miniScaleOk(scale, depth, dev) {
  if (dev === true && near(scale, 1)) return true;
  const A = CONFIG.abyss;
  const first = Math.min(depth, Math.max(1, Math.min(A.curve.after, A.late.after)));
  for (let m = depth; m >= first; m--) if (near(scale, abyssFactors(m).hp)) return true;
  return false;
}

/** 2.3 C/D/B: the wage, the pacts and their offer, the pack and the crack timer of abyss block `ab` (see above). */
function abyssPayOk(world, ab) {
  const A = CONFIG.abyss;
  const P = A.pacts;
  const honest = ab.dev === false;
  if (!isInt(ab.wage, 0, 1e9) || typeof world.credits !== 'number' || !Number.isFinite(world.credits) || world.credits < 0) return false;
  if (honest) {
    const paid = abyssDepthsPaid(ab);
    const least = paid * A.wage.depth + ab.bosses * A.wage.warden;
    if (world.credits !== ab.wage || ab.wage < least || ab.wage > abyssWageMax(paid, ab.bosses)) return false;
  }
  const known = (id) => typeof id === 'string' && P.order.indexOf(id) >= 0;
  const list = ab.pacts;
  if (!Array.isArray(list) || Object.getPrototypeOf(list) !== Array.prototype || list.length > P.order.length) return false;
  for (let i = 0; i < list.length; i++) if (!known(list[i]) || list.indexOf(list[i]) !== i) return false;
  if (honest && list.length > ab.bosses) return false;
  const offer = ab.offer;
  if (offer === null) {
    if (world.state === 'pact') return false;
  } else {
    if (!Array.isArray(offer) || Object.getPrototypeOf(offer) !== Array.prototype || offer.length < 1 || offer.length > P.offer) return false;
    for (let i = 0; i < offer.length; i++) if (!known(offer[i]) || offer.indexOf(offer[i]) !== i || list.indexOf(offer[i]) >= 0) return false;
    if (world.state !== 'pact' && world.state !== 'playing' && world.state !== 'dead') return false;
    if (honest && !(list.length < ab.bosses)) return false;
  }
  if (typeof ab.packDue !== 'boolean' || (ab.packDue && ab.depth < A.loads.elite.from)) return false;
  return typeof ab.crackT === 'number' && ab.crackT > 0 && ab.crackT <= A.loads.cracks.every;
}

function abyssWorldOk(world) {
  const A = CONFIG.abyss;
  const ab = world.abyss;
  if (!plainWithKeys(ab, ABYSS_KEYS) || !plainWithKeys(ab.f, FACTOR_KEYS)) return false;
  const d = ab.depth;
  if (!isInt(d, 1, 1e6) || typeof ab.clock !== 'number' || !Number.isFinite(ab.clock)) return false;
  if (ab.gate === 0) {
    if (!(ab.clock >= depthStart(d) && ab.clock < depthStart(d + 1))) return false;
  } else if (!(d % A.block === 0 && ab.gate === d / A.block && ab.clock === depthStart(d + 1))) return false;
  if (!(typeof world.time === 'number' && ab.clock <= world.time)) return false;
  if (ab.bosses !== Math.floor((d - 1) / A.block) || ab.minis !== abyssMinisDue(d)) return false;
  if (ab.stormOn !== d >= A.stormFrom || typeof ab.dev !== 'boolean') return false;
  if (!abyssPayOk(world, ab)) return false;
  const f = abyssFactors(d);
  for (const k of FACTOR_KEYS) if (!near(ab.f[k], f[k])) return false;
  if (world.zone !== A.zone || world.zoneIndex !== ABYSS_ZONE || world.heat !== 0 || world.daily !== false) return false;
  if (world.weekly !== null || world.rules !== null || !(world.rngAbyss instanceof RNG)) return false;
  if (world.nextPortalAt !== Infinity || world.nextMiniBossAt !== Infinity) return false;
  const mods = abyssMods();
  const keys = Object.keys(mods);
  if (!plainWithKeys(world.mods, keys)) return false;
  for (const k of keys) if (!near(world.mods[k], mods[k])) return false;
  const slots = world.bossState.slots;
  for (let i = 0; i < slots.length; i++) {
    const s = slots[i];
    if (!(s.hpScale > 0 && Number.isFinite(s.hpScale) && s.rateMul > 0 && Number.isFinite(s.rateMul))) return false;
    if (s.e === null || !s.e.alive || s.e.id !== s.id) continue;
    if (s.kind === 2) {
      // a depth boss lives only in its gate, at its block's scale
      const g = ab.gate > 0 ? abyssGateBoss(ab.gate) : null;
      if (g === null || s.type !== g.type || !near(s.hpScale, g.hpScale) || !near(s.rateMul, g.rateMul)) return false;
    } else if (s.rateMul !== 1 || !miniScaleOk(s.hpScale, d, ab.dev)) return false;
  }
  return true;
}

/**
 * A world equivalent to the snapshotted one (continue it with stepWorld / applyChoice /
 * chooseExtraction as usual), or null when `data` is unusable. Never throws.
 * world.bot comes back null; world.view is the one at snapshot time (the shell may set its own).
 */
export function restoreWorld(data) {
  try {
    if (data === null || typeof data !== 'object' || data.v !== SNAPSHOT_VERSION || data.game !== CONFIG.version) return null;
    const c = data.counters;
    if (c === null || typeof c !== 'object' || !isInt(c.poolId, 1, Number.MAX_SAFE_INTEGER) || !isInt(c.portalSeq, 0, Number.MAX_SAFE_INTEGER)) return null;
    if (!Array.isArray(data.objs) || data.objs.length === 0) return null;
    const template = createWorld(); // fresh pool slots and the shape reference
    const world = new Decoder(data, template).run();
    if (world === null || typeof world !== 'object' || Object.getPrototypeOf(world) !== Object.prototype) return null;
    // 2.0 QA: a snapshot of an earlier 2.0.0 build has no world.damageOutput yet (the web version already
    // keeps them) – it continues with the capped total as the start value instead of being booked as a death
    if (!('damageOutput' in world) && typeof world.damageDealt === 'number') world.damageOutput = world.damageDealt;
    // 2.1.1: a run saved by 2.1.0 has no credit flow yet – it continues with nothing owed for the time already
    // played (its kills paid by chance until then) instead of being booked as a death
    if (!('creditFlowPaid' in world) && typeof world.time === 'number') world.creditFlowPaid = creditFlow(world.time) ?? 0;
    // 2.2 relics: a run saved before world.rules existed wore no relic
    if (!('rules' in world)) world.rules = null;
    // 2.2 C: … and before world.weekly existed it was no weekly run
    if (!('weekly' in world)) world.weekly = null;
    // 2.2 A: … nor before world.abyss existed an abyss run – and its boss slots knew no abyss scale (1: as before)
    if (!('abyss' in world)) world.abyss = null;
    if (!('rngAbyss' in world)) world.rngAbyss = null;
    const bs = world.bossState;
    if (bs !== null && typeof bs === 'object' && Array.isArray(bs.slots)) {
      for (const s of bs.slots) {
        if (s === null || typeof s !== 'object') return null;
        if (!('hpScale' in s)) s.hpScale = 1;
        if (!('rateMul' in s)) s.rateMul = 1;
      }
    }
    if (!sameShape(world, template) || !sameShape(world.player, template.player)) return null;
    if (world.abyss !== null) {
      if (!abyssWorldOk(world)) return null;
      // 2.3 D: the run owns its pact list and its offer. A hand-made save may point them at a live CONFIG array
      // (['C', …]: restored as that object) – choosePact pushes onto the list, which would then grow the config.
      world.abyss.pacts = world.abyss.pacts.slice();
      if (world.abyss.offer !== null) world.abyss.offer = world.abyss.offer.slice();
    } else {
      // a normal run: no abyss stream, not the abyss's zone, every boss slot at scale 1 – and no pact to choose (2.3 D)
      if (world.rngAbyss !== null || world.zone === CONFIG.abyss.zone || world.state === 'pact') return null;
      for (const s of world.bossState.slots) if (s.hpScale !== 1 || s.rateMul !== 1) return null;
    }
    // 2.2 relics: a relic run continues only with exactly the rules this game builds for its relic – changed or
    // unknown rules, or rules in a daily, would change the run without a word (the shell books it from its saved
    // summary instead). It goes on with a fresh copy, never an object the data could share or extend.
    if (world.weekly !== null) {
      // 2.2 C: a weekly run continues only as createWorld builds one – never a daily, heat 0, no meta bonuses, a pay
      // within its bounds and exactly the rules of its mutators (no relic, nothing edited); otherwise the shell books
      // it from its saved summary. It goes on with fresh copies of the week and of the rules.
      const wk = weekOf(world.weekly);
      if (wk === null || world.daily !== false || world.heat !== 0 || world.meta !== null) return null;
      const pay = world.mods !== null && typeof world.mods === 'object' ? world.mods.pay : undefined;
      if (!(typeof pay === 'number' && pay >= WEEK_PAY_MIN && pay <= 1)) return null;
      const fresh = buildWeekRules(wk.mutators);
      if (!rulesEqual(world.rules, fresh)) return null;
      world.weekly = wk;
      world.rules = fresh;
    } else if (world.rules !== null) {
      const fresh = buildRules(world.rules && world.rules.id, { daily: world.daily === true });
      if (!rulesEqual(world.rules, fresh)) return null;
      world.rules = fresh;
    }
    if (!STATES.includes(world.state) || !(world.rng instanceof RNG) || !(world.grid instanceof SpatialGrid) || !(world.events instanceof EventQueue)) return null;
    ensureNextPoolId(c.poolId);
    ensurePortalSeq(c.portalSeq);
    return world;
  } catch {
    return null;
  }
}

// cyrb53 over the snapshot JSON (two 32-bit lanes → 53 bits), plus the length
function hash53(str) {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}

/** Stable hash of everything that influences future steps (the snapshot content). */
export function worldDigest(world) {
  const s = JSON.stringify(snapshotWorld(world));
  return `${hash53(s).toString(36)}-${s.length.toString(36)}`;
}
