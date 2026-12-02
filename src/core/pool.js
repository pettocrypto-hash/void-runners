// Fixed-capacity object pool with dense storage.
// Live objects occupy items[0 .. count). Kill an object by setting `alive = false`
// and call sweep() once per simulation step to compact the live range (swap-remove).
// Objects keep their identity when recycled, so a long-lived reference must also
// remember the object's `id` and check isLive(obj, id) before using it.
//
// Iteration convention (objects killed mid-step stay in range until sweep()):
//   for (let i = 0; i < pool.count; i++) { const o = pool.items[i]; if (!o.alive) continue; ... }
// Objects spawned during such a loop are appended and visited in the same loop;
// capture `const n = pool.count` first if that is not wanted.

let nextId = 1;

export class Pool {
  /**
   * @param {number} capacity  hard upper bound of simultaneously live objects
   * @param {() => object} factory  creates a blank object; declare every field so hidden classes stay stable
   */
  constructor(capacity, factory) {
    this.capacity = capacity;
    this.items = new Array(capacity);
    for (let i = 0; i < capacity; i++) {
      const o = factory();
      o.alive = false;
      o.id = 0;
      this.items[i] = o;
    }
    this.count = 0;
    this.refused = 0; // 2.0 Phase 8: spawn() calls that found the pool full (diagnostics, never state)
  }

  /** Recycles a free object (alive = true, fresh id) or returns null when the pool is full. The caller initialises every other field. */
  spawn() {
    if (this.count >= this.capacity) {
      this.refused++;
      return null;
    }
    const o = this.items[this.count++];
    o.alive = true;
    o.id = nextId++;
    return o;
  }

  /** Moves dead objects behind the live range. Call once per step after all updates. */
  sweep() {
    const items = this.items;
    let i = 0;
    let n = this.count;
    while (i < n) {
      const o = items[i];
      if (o.alive) {
        i++;
        continue;
      }
      n--;
      items[i] = items[n];
      items[n] = o;
    }
    this.count = n;
  }

  /** Kills every live object. */
  clear() {
    for (let i = 0; i < this.count; i++) this.items[i].alive = false;
    this.count = 0;
  }

  /** True when no further object can be spawned. */
  get full() {
    return this.count >= this.capacity;
  }
}

/** True while `obj` is still the same spawn that had `id` (guards against recycled pool slots). */
export function isLive(obj, id) {
  return obj != null && obj.alive === true && obj.id === id;
}

/** Snapshot support (game/snapshot.js): the next id spawn() hands out (one counter for all pools). */
export function getNextPoolId() {
  return nextId;
}

/** Snapshot support: raises the id counter to at least n (never lowers it, so live ids stay unique). */
export function ensureNextPoolId(n) {
  if (n > nextId) nextId = n;
}
