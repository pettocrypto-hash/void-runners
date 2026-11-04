// Seeded PRNG (sfc32) and string hashing.
// The simulation must use ONLY these generators (never Math.random / Date),
// so that a seed reproduces a run (daily challenge, headless tests).

/** 32-bit string hash (cyrb53 core, folded to 32 bit). */
export function hashString(str) {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h1 ^ h2) >>> 0;
}

function splitmix32(seed) {
  let a = seed | 0;
  return () => {
    a = (a + 0x9e3779b9) | 0;
    let t = a ^ (a >>> 16);
    t = Math.imul(t, 0x21f0aaad);
    t ^= t >>> 15;
    t = Math.imul(t, 0x735a2d97);
    return (t ^ (t >>> 15)) >>> 0;
  };
}

export class RNG {
  /** @param {number|string} seed */
  constructor(seed = 1) {
    const s = typeof seed === 'string' ? hashString(seed) : seed >>> 0;
    const sm = splitmix32(s);
    this.a = sm();
    this.b = sm();
    this.c = sm();
    this.d = sm();
    for (let i = 0; i < 12; i++) this.next();
  }

  /** Uniform float in [0, 1). */
  next() {
    let a = this.a;
    let b = this.b;
    let c = this.c;
    let d = this.d;
    const t = (((a + b) | 0) + d) | 0;
    d = (d + 1) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11);
    c = (c + t) | 0;
    this.a = a;
    this.b = b;
    this.c = c;
    this.d = d;
    return (t >>> 0) / 4294967296;
  }

  /** Float in [min, max). */
  range(min, max) {
    return min + (max - min) * this.next();
  }

  /** Integer in [min, max] (inclusive). */
  int(min, max) {
    return min + Math.floor(this.next() * (max - min + 1));
  }

  chance(p) {
    return this.next() < p;
  }

  sign() {
    return this.next() < 0.5 ? -1 : 1;
  }

  /** Angle in [0, 2π). */
  angle() {
    return this.next() * Math.PI * 2;
  }

  pick(arr) {
    return arr[Math.floor(this.next() * arr.length)];
  }

  /**
   * Weighted pick. `weights` is an object {key: weight} or an array of [key, weight] pairs.
   * Non-positive weights are skipped. Returns null when the total weight is 0.
   */
  weighted(weights) {
    let total = 0;
    if (Array.isArray(weights)) {
      for (let i = 0; i < weights.length; i++) if (weights[i][1] > 0) total += weights[i][1];
      if (total <= 0) return null;
      let r = this.next() * total;
      let last = null;
      for (let i = 0; i < weights.length; i++) {
        const w = weights[i][1];
        if (w <= 0) continue;
        last = weights[i][0];
        r -= w;
        if (r < 0) return last;
      }
      return last;
    }
    for (const k in weights) if (weights[k] > 0) total += weights[k];
    if (total <= 0) return null;
    let r = this.next() * total;
    let last = null;
    for (const k in weights) {
      const w = weights[k];
      if (w <= 0) continue;
      last = k;
      r -= w;
      if (r < 0) return k;
    }
    return last;
  }

  /** Fisher–Yates shuffle in place; returns arr. */
  shuffle(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(this.next() * (i + 1));
      const tmp = arr[i];
      arr[i] = arr[j];
      arr[j] = tmp;
    }
    return arr;
  }

  /** Derives an independent stream (e.g. rng.fork('cards')) without advancing this generator. */
  fork(label) {
    return new RNG(hashString(`${label}:${this.a}:${this.b}:${this.c}:${this.d}`));
  }
}
