// Uniform spatial hash for broad-phase queries on an unbounded plane.
// Rebuild once per step: clear(), then insert() every object that has {x, y, r}.
// query() / queryInto() return candidates whose cell lies within the radius padded by the
// largest inserted radius; callers still do the exact distance test. Hot loops use queryInto().

export class SpatialGrid {
  constructor(cellSize = 64, capacity = 2048, bucketBits = 12) {
    this.cellSize = cellSize;
    this.inv = 1 / cellSize;
    this.capacity = capacity;
    this.mask = (1 << bucketBits) - 1;
    this.heads = new Int32Array(1 << bucketBits).fill(-1);
    this.next = new Int32Array(capacity);
    this.cx = new Int32Array(capacity);
    this.cy = new Int32Array(capacity);
    this.objs = new Array(capacity).fill(null);
    this.usedBuckets = new Int32Array(capacity);
    this.usedCount = 0;
    this.count = 0;
    this.maxR = 0;
    this._best = null;
    this._bestD2 = 0;
  }

  _hash(cx, cy) {
    return (Math.imul(cx, 73856093) ^ Math.imul(cy, 19349663)) & this.mask;
  }

  clear() {
    for (let i = 0; i < this.usedCount; i++) this.heads[this.usedBuckets[i]] = -1;
    this.usedCount = 0;
    this.count = 0;
    this.maxR = 0;
  }

  /** Returns false when the grid is full (object is then not queryable this step). */
  insert(obj) {
    if (this.count >= this.capacity) return false;
    const cx = Math.floor(obj.x * this.inv);
    const cy = Math.floor(obj.y * this.inv);
    const h = this._hash(cx, cy);
    const i = this.count++;
    this.objs[i] = obj;
    this.cx[i] = cx;
    this.cy[i] = cy;
    if (this.heads[h] === -1) this.usedBuckets[this.usedCount++] = h;
    this.next[i] = this.heads[h];
    this.heads[h] = i;
    if (obj.r > this.maxR) this.maxR = obj.r;
    return true;
  }

  /** Fills `out` (cleared first) with candidates near (x, y) within r (+ largest inserted radius). Returns out. */
  query(x, y, r, out) {
    out.length = 0;
    const pad = r + this.maxR;
    const x0 = Math.floor((x - pad) * this.inv);
    const x1 = Math.floor((x + pad) * this.inv);
    const y0 = Math.floor((y - pad) * this.inv);
    const y1 = Math.floor((y + pad) * this.inv);
    for (let cy = y0; cy <= y1; cy++) {
      for (let cx = x0; cx <= x1; cx++) {
        for (let i = this.heads[this._hash(cx, cy)]; i !== -1; i = this.next[i]) {
          if (this.cx[i] === cx && this.cy[i] === cy) out.push(this.objs[i]);
        }
      }
    }
    return out;
  }

  /**
   * Allocation-free variant of query() for hot loops: writes the candidates to out[0 .. n) and
   * returns n. `out` is never shortened (entries from index n on are stale), so V8 keeps its
   * backing store – query() empties the array with `length = 0`, which drops the store and
   * makes every later push allocate again.
   *   const n = grid.queryInto(x, y, r, near); for (let j = 0; j < n; j++) { const o = near[j]; … }
   */
  queryInto(x, y, r, out) {
    let n = 0;
    const pad = r + this.maxR;
    const x0 = Math.floor((x - pad) * this.inv);
    const x1 = Math.floor((x + pad) * this.inv);
    const y0 = Math.floor((y - pad) * this.inv);
    const y1 = Math.floor((y + pad) * this.inv);
    for (let cy = y0; cy <= y1; cy++) {
      for (let cx = x0; cx <= x1; cx++) {
        for (let i = this.heads[this._hash(cx, cy)]; i !== -1; i = this.next[i]) {
          if (this.cx[i] === cx && this.cy[i] === cy) out[n++] = this.objs[i];
        }
      }
    }
    return n;
  }

  /**
   * Nearest object (by center distance) within maxDist, optionally accepted by filter(obj).
   * Expanding ring search; returns null if nothing qualifies.
   */
  nearest(x, y, maxDist, filter = null) {
    this._best = null;
    this._bestD2 = maxDist * maxDist;
    const ccx = Math.floor(x * this.inv);
    const ccy = Math.floor(y * this.inv);
    const maxRing = Math.ceil(maxDist * this.inv) + 1;
    for (let ring = 0; ring <= maxRing; ring++) {
      if (ring === 0) {
        this._scan(ccx, ccy, x, y, filter);
      } else {
        for (let cx = ccx - ring; cx <= ccx + ring; cx++) {
          this._scan(cx, ccy - ring, x, y, filter);
          this._scan(cx, ccy + ring, x, y, filter);
        }
        for (let cy = ccy - ring + 1; cy <= ccy + ring - 1; cy++) {
          this._scan(ccx - ring, cy, x, y, filter);
          this._scan(ccx + ring, cy, x, y, filter);
        }
      }
      // Centers in ring+1 are at least ring*cellSize away.
      const reach = ring * this.cellSize;
      if (this._best !== null && this._bestD2 <= reach * reach) break;
    }
    const best = this._best;
    this._best = null;
    return best;
  }

  _scan(cx, cy, x, y, filter) {
    for (let i = this.heads[this._hash(cx, cy)]; i !== -1; i = this.next[i]) {
      if (this.cx[i] !== cx || this.cy[i] !== cy) continue;
      const o = this.objs[i];
      const dx = o.x - x;
      const dy = o.y - y;
      const d2 = dx * dx + dy * dy;
      if (d2 < this._bestD2 && (filter === null || filter(o))) {
        this._best = o;
        this._bestD2 = d2;
      }
    }
  }
}
