// Pooled presentation-event queue. The simulation emits, presentation layers
// (fx, audio, haptics, UI toasts) consume once per rendered frame, then clear().
// Events are fire-and-forget: game flow must never depend on them (use world state).

export class EventQueue {
  constructor(capacity = 2048) {
    this.items = new Array(capacity);
    for (let i = 0; i < capacity; i++) {
      this.items[i] = { type: '', x: 0, y: 0, v: 0, a: 0, b: 0, ref: null };
    }
    this.count = 0;
    this.dropped = 0;
  }

  emit(type, x = 0, y = 0, v = 0, a = 0, b = 0, ref = null) {
    if (this.count >= this.items.length) {
      this.dropped++;
      return;
    }
    const e = this.items[this.count++];
    e.type = type;
    e.x = x;
    e.y = y;
    e.v = v;
    e.a = a;
    e.b = b;
    e.ref = ref;
  }

  clear() {
    for (let i = 0; i < this.count; i++) this.items[i].ref = null;
    this.count = 0;
  }
}
