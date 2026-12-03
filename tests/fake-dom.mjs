// A small DOM for the UI tests (Node has none, and the game has no dependencies): elements and text
// nodes, innerHTML parsing of the game's own markup, querySelector(All) / closest / matches with the
// selector subset the UI code and its stylesheets use (also :not(), :has(), attribute selectors and
// the four combinators), classList, attributes, a style object and events. No layout: the sizes an
// element reports (clientWidth, scrollWidth, offsetHeight, …) come from `layout`, a function the test
// installs (default: 0).
//
//   const { document, restore } = installDom();     // globalThis.document / window / rAF / …
//   const el = document.createElement('div'); el.innerHTML = '<b class="x">1</b>';
//   el.querySelector('.x'); matchesSelector(el, 'div > b.x');

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", apos: "'", nbsp: ' ' };
const decode = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+\d*);/gi, (m, e) => {
  if (ENTITIES[e] !== undefined) return ENTITIES[e];
  if (e[0] === '#') return String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
  return m;
});
const escText = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escAttr = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;');

export class FakeNode {
  constructor(doc) {
    this.ownerDocument = doc;
    this.parentNode = null;
    this.childNodes = [];
  }

  get parentElement() {
    return this.parentNode instanceof FakeElement ? this.parentNode : null;
  }

  get firstChild() {
    return this.childNodes[0] || null;
  }

  get lastChild() {
    return this.childNodes[this.childNodes.length - 1] || null;
  }

  get nextSibling() {
    const p = this.parentNode;
    return p ? p.childNodes[p.childNodes.indexOf(this) + 1] || null : null;
  }

  get isConnected() {
    let n = this;
    while (n.parentNode) n = n.parentNode;
    return n === this.ownerDocument;
  }

  appendChild(node) {
    if (node instanceof FakeFragment) {
      for (const c of [...node.childNodes]) this.appendChild(c);
      return node;
    }
    if (node.parentNode) node.parentNode.removeChild(node);
    node.parentNode = this;
    this.childNodes.push(node);
    return node;
  }

  append(...nodes) {
    for (const n of nodes) this.appendChild(typeof n === 'string' ? new FakeText(this.ownerDocument, n) : n);
  }

  insertBefore(node, ref) {
    if (!ref) return this.appendChild(node);
    if (node.parentNode) node.parentNode.removeChild(node);
    node.parentNode = this;
    this.childNodes.splice(this.childNodes.indexOf(ref), 0, node);
    return node;
  }

  removeChild(node) {
    const i = this.childNodes.indexOf(node);
    if (i >= 0) this.childNodes.splice(i, 1);
    node.parentNode = null;
    return node;
  }

  remove() {
    if (this.parentNode) this.parentNode.removeChild(this);
  }

  contains(node) {
    for (let n = node; n; n = n.parentNode) if (n === this) return true;
    return false;
  }

  get textContent() {
    return this.childNodes.map((c) => c.textContent).join('');
  }

  set textContent(v) {
    for (const c of this.childNodes) c.parentNode = null;
    this.childNodes = [];
    if (v !== '' && v != null) this.appendChild(new FakeText(this.ownerDocument, String(v)));
  }
}

export class FakeText extends FakeNode {
  constructor(doc, data) {
    super(doc);
    this.data = String(data);
  }

  get nodeType() {
    return 3;
  }

  get textContent() {
    return this.data;
  }

  set textContent(v) {
    this.data = String(v);
  }

  get nodeValue() {
    return this.data;
  }

  set nodeValue(v) {
    this.data = String(v);
  }
}

class FakeFragment extends FakeNode {}

class ClassList {
  constructor(el) {
    this.el = el;
  }

  get list() {
    return (this.el.getAttribute('class') || '').split(/\s+/).filter(Boolean);
  }

  write(list) {
    this.el.setAttribute('class', list.join(' '));
  }

  contains(c) {
    return this.list.includes(c);
  }

  add(...cs) {
    const l = this.list;
    for (const c of cs) if (!l.includes(c)) l.push(c);
    this.write(l);
  }

  remove(...cs) {
    this.write(this.list.filter((c) => !cs.includes(c)));
  }

  toggle(c, force) {
    const on = force === undefined ? !this.contains(c) : !!force;
    if (on) this.add(c);
    else this.remove(c);
    return on;
  }

  get length() {
    return this.list.length;
  }

  [Symbol.iterator]() {
    return this.list[Symbol.iterator]();
  }
}

function makeStyle() {
  const props = new Map();
  const api = {
    setProperty: (k, v) => props.set(k, String(v)),
    getPropertyValue: (k) => props.get(k) || '',
    removeProperty: (k) => props.delete(k),
  };
  return new Proxy(api, {
    get(target, k) {
      if (k in target) return target[k];
      if (k === 'cssText') return [...props].map(([a, b]) => `${a}: ${b}`).join('; ');
      return typeof k === 'string' ? props.get(k) || '' : undefined;
    },
    set(target, k, v) {
      if (k === 'cssText') {
        props.clear();
        for (const part of String(v).split(';')) {
          const i = part.indexOf(':');
          if (i > 0) props.set(part.slice(0, i).trim(), part.slice(i + 1).trim());
        }
      } else props.set(k, String(v));
      return true;
    },
  });
}

export class FakeElement extends FakeNode {
  constructor(doc, tag) {
    super(doc);
    this.tagName = String(tag).toUpperCase();
    this.localName = String(tag).toLowerCase();
    this.attrs = new Map();
    this.listeners = new Map();
    this.classList = new ClassList(this);
    this._style = null;
  }

  get nodeType() {
    return 1;
  }

  get style() {
    if (!this._style) {
      this._style = makeStyle();
      const inline = this.attrs.get('style');
      if (inline) this._style.cssText = inline;
    }
    return this._style;
  }

  get children() {
    return this.childNodes.filter((c) => c instanceof FakeElement);
  }

  get firstElementChild() {
    return this.children[0] || null;
  }

  get lastElementChild() {
    const c = this.children;
    return c[c.length - 1] || null;
  }

  get nextElementSibling() {
    const p = this.parentNode;
    if (!p) return null;
    const sib = p.childNodes.filter((c) => c instanceof FakeElement);
    return sib[sib.indexOf(this) + 1] || null;
  }

  get previousElementSibling() {
    const p = this.parentNode;
    if (!p) return null;
    const sib = p.childNodes.filter((c) => c instanceof FakeElement);
    return sib[sib.indexOf(this) - 1] || null;
  }

  getAttribute(k) {
    return this.attrs.has(k) ? this.attrs.get(k) : null;
  }

  setAttribute(k, v) {
    this.attrs.set(k, String(v));
    if (k === 'style') this._style = null;
  }

  hasAttribute(k) {
    return this.attrs.has(k);
  }

  removeAttribute(k) {
    this.attrs.delete(k);
  }

  toggleAttribute(k, force) {
    const on = force === undefined ? !this.attrs.has(k) : !!force;
    if (on) this.attrs.set(k, '');
    else this.attrs.delete(k);
    return on;
  }

  get id() {
    return this.getAttribute('id') || '';
  }

  set id(v) {
    this.setAttribute('id', v);
  }

  get className() {
    return this.getAttribute('class') || '';
  }

  set className(v) {
    this.setAttribute('class', v);
  }

  get hidden() {
    return this.attrs.has('hidden');
  }

  set hidden(v) {
    this.toggleAttribute('hidden', !!v);
  }

  get disabled() {
    return this.attrs.has('disabled');
  }

  set disabled(v) {
    this.toggleAttribute('disabled', !!v);
  }

  get title() {
    return this.getAttribute('title') || '';
  }

  set title(v) {
    this.setAttribute('title', v);
  }

  get innerHTML() {
    return this.childNodes.map(serialize).join('');
  }

  set innerHTML(html) {
    for (const c of this.childNodes) c.parentNode = null;
    this.childNodes = [];
    parseInto(this, String(html));
  }

  get outerHTML() {
    return serialize(this);
  }

  querySelectorAll(sel) {
    const list = parseSelectorList(sel);
    const out = [];
    walk(this, (el) => {
      if (el !== this && list.some((cx) => matchComplex(el, cx, this))) out.push(el);
    });
    return out;
  }

  querySelector(sel) {
    return this.querySelectorAll(sel)[0] || null;
  }

  matches(sel) {
    return matchesSelector(this, sel);
  }

  closest(sel) {
    for (let n = this; n instanceof FakeElement; n = n.parentNode) if (matchesSelector(n, sel)) return n;
    return null;
  }

  addEventListener(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push(fn);
  }

  removeEventListener(type, fn) {
    const l = this.listeners.get(type);
    if (l) this.listeners.set(type, l.filter((f) => f !== fn));
  }

  /** Bubbles from this element up to the document (target = this). */
  dispatchEvent(ev) {
    const e = ev;
    if (!e.target) e.target = this;
    for (let n = this; n; n = n.parentNode) {
      e.currentTarget = n;
      for (const fn of n.listeners ? [...(n.listeners.get(e.type) || [])] : []) fn.call(n, e);
      if (e.cancelBubble) break;
    }
    return !e.defaultPrevented;
  }

  click() {
    return this.dispatchEvent(fakeEvent('click', { detail: 1 }));
  }

  // layout: whatever the test's layout hook says (no layout engine here)
  get clientWidth() {
    return this.ownerDocument.layout(this, 'clientWidth');
  }

  get clientHeight() {
    return this.ownerDocument.layout(this, 'clientHeight');
  }

  get scrollWidth() {
    return this.ownerDocument.layout(this, 'scrollWidth');
  }

  get scrollHeight() {
    return this.ownerDocument.layout(this, 'scrollHeight');
  }

  get offsetWidth() {
    return this.ownerDocument.layout(this, 'offsetWidth');
  }

  get offsetHeight() {
    return this.ownerDocument.layout(this, 'offsetHeight');
  }

  getBoundingClientRect() {
    const w = this.offsetWidth;
    const hh = this.offsetHeight;
    return { left: 0, top: 0, right: w, bottom: hh, width: w, height: hh, x: 0, y: 0 };
  }

  scrollIntoView() {}

  focus() {}

  blur() {}

  setPointerCapture() {}

  releasePointerCapture() {}
}

export function fakeEvent(type, init = {}) {
  return {
    type,
    target: null,
    currentTarget: null,
    defaultPrevented: false,
    cancelBubble: false,
    cancelable: true,
    button: 0,
    isPrimary: true,
    pointerId: 1,
    pointerType: 'touch',
    detail: 0,
    clientX: 0,
    clientY: 0,
    preventDefault() {
      this.defaultPrevented = true;
    },
    stopPropagation() {
      this.cancelBubble = true;
    },
    ...init,
  };
}

function serialize(n) {
  if (n instanceof FakeText) return escText(n.data);
  let s = `<${n.localName}`;
  for (const [k, v] of n.attrs) s += v === '' ? ` ${k}` : ` ${k}="${escAttr(v)}"`;
  if (VOID.has(n.localName)) return s + '>';
  return s + '>' + n.childNodes.map(serialize).join('') + `</${n.localName}>`;
}

function walk(root, fn) {
  for (const c of root.childNodes) {
    if (c instanceof FakeElement) {
      fn(c);
      walk(c, fn);
    }
  }
}

/** Every element under (and with) root, in document order. */
export function allElements(root) {
  const out = root instanceof FakeElement ? [root] : [];
  walk(root, (el) => out.push(el));
  return out;
}

// --- HTML parsing (the game's templates: quoted attributes, explicit end tags, SVG with "/>") ------

function parseInto(parent, html) {
  const doc = parent.ownerDocument;
  const stack = [parent];
  const re = /<!--[\s\S]*?-->|<\/([a-zA-Z][\w:-]*)\s*>|<([a-zA-Z][\w:-]*)((?:\s+[^\s"'>/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'>]+))?)*)\s*(\/?)>|([^<]+)|</g;
  let m;
  while ((m = re.exec(html)) !== null) {
    const top = stack[stack.length - 1];
    if (m[0].startsWith('<!--')) continue;
    if (m[1]) {
      const tag = m[1].toLowerCase();
      for (let i = stack.length - 1; i > 0; i--) {
        if (stack[i].localName === tag) {
          stack.length = i;
          break;
        }
      }
      continue;
    }
    if (m[2]) {
      const el = new FakeElement(doc, m[2]);
      const attrRe = /([^\s"'>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;
      let a;
      while ((a = attrRe.exec(m[3] || '')) !== null) {
        const v = a[2] !== undefined ? a[2] : a[3] !== undefined ? a[3] : a[4] !== undefined ? a[4] : '';
        el.attrs.set(a[1], decode(v));
      }
      top.appendChild(el);
      if (!m[4] && !VOID.has(el.localName)) stack.push(el);
      continue;
    }
    if (m[5] !== undefined) top.appendChild(new FakeText(doc, decode(m[5])));
    else top.appendChild(new FakeText(doc, '<'));
  }
}

// --- selectors ------------------------------------------------------------------------------------

/** Splits at top-level commas (not inside parentheses or brackets). */
export function splitList(s, sep = ',') {
  const out = [];
  let depth = 0;
  let quote = '';
  let cur = '';
  for (const ch of s) {
    if (quote) {
      if (ch === quote) quote = '';
    } else if (ch === '"' || ch === "'") quote = ch;
    else if (ch === '(' || ch === '[') depth++;
    else if (ch === ')' || ch === ']') depth--;
    else if (ch === sep && depth === 0) {
      out.push(cur.trim());
      cur = '';
      continue;
    }
    cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

const DYNAMIC = new Set(['hover', 'active', 'focus', 'focus-visible', 'focus-within', 'visited', 'link', 'target']);

/**
 * One complex selector → [{ comb, parts }] from left to right (comb: the combinator BEFORE this
 * compound: ' ', '>', '+', '~' or '' for the first). A leading combinator (inside :has()) is kept on
 * the first compound. Pseudo-elements are returned separately: { steps, pseudo }.
 */
export function parseComplex(sel) {
  const steps = [];
  let i = 0;
  const s = sel.trim();
  let comb = '';
  let pseudo = '';
  const skipWs = () => {
    let any = false;
    while (i < s.length && /\s/.test(s[i])) {
      i++;
      any = true;
    }
    return any;
  };
  skipWs();
  if ('>+~'.includes(s[i])) {
    comb = s[i++];
    skipWs();
  }
  while (i < s.length) {
    const parts = [];
    while (i < s.length && !/[\s>+~]/.test(s[i])) {
      const ch = s[i];
      if (ch === '*') {
        i++;
        continue;
      }
      if (ch === '.' || ch === '#') {
        const mm = /^[.#](-?[_a-zA-Z0-9 -￿][-_a-zA-Z0-9 -￿]*)/.exec(s.slice(i));
        if (!mm) throw new Error(`bad selector ${sel}`);
        parts.push({ t: ch === '.' ? 'class' : 'id', v: mm[1] });
        i += mm[0].length;
        continue;
      }
      if (ch === '[') {
        let j = i + 1;
        let q = '';
        for (; j < s.length; j++) {
          if (q) {
            if (s[j] === q) q = '';
          } else if (s[j] === '"' || s[j] === "'") q = s[j];
          else if (s[j] === ']') break;
        }
        const body = s.slice(i + 1, j);
        const am = /^\s*([^\s~|^$*=\]]+)\s*(?:([~|^$*]?=)\s*(?:"([^"]*)"|'([^']*)'|([^\s\]]+)))?\s*$/.exec(body);
        if (!am) throw new Error(`bad attribute selector ${sel}`);
        parts.push({ t: 'attr', k: am[1], op: am[2] || '', v: am[3] ?? am[4] ?? am[5] ?? '' });
        i = j + 1;
        continue;
      }
      if (ch === ':') {
        const isEl = s[i + 1] === ':';
        const mm = /^::?([-a-zA-Z]+)/.exec(s.slice(i));
        if (!mm) throw new Error(`bad pseudo ${sel}`);
        const name = mm[1].toLowerCase();
        i += mm[0].length;
        let arg = null;
        if (s[i] === '(') {
          let depth = 0;
          let j = i;
          for (; j < s.length; j++) {
            if (s[j] === '(') depth++;
            else if (s[j] === ')' && --depth === 0) break;
          }
          arg = s.slice(i + 1, j);
          i = j + 1;
        }
        if (isEl || name === 'before' || name === 'after' || name === 'placeholder' || name === '-webkit-scrollbar') {
          pseudo = name;
          continue;
        }
        parts.push({ t: 'pseudo', v: name, arg });
        continue;
      }
      const mm = /^[a-zA-Z][-a-zA-Z0-9]*/.exec(s.slice(i));
      if (!mm) throw new Error(`bad selector ${sel} at ${i}`);
      parts.push({ t: 'tag', v: mm[0].toLowerCase() });
      i += mm[0].length;
    }
    steps.push({ comb, parts });
    const ws = skipWs();
    if (i >= s.length) break;
    if ('>+~'.includes(s[i])) {
      comb = s[i++];
      skipWs();
    } else comb = ws ? ' ' : '';
  }
  return { steps, pseudo };
}

const cacheList = new Map();
export function parseSelectorList(sel) {
  let l = cacheList.get(sel);
  if (!l) {
    l = splitList(sel).map(parseComplex);
    cacheList.set(sel, l);
  }
  return l;
}

/**
 * opts.dynamic: how :hover / :active / :focus… count – false (default, like a page nobody touches)
 * or true (a selector that may match once the user interacts).
 */
function matchCompound(el, parts, opts) {
  for (const p of parts) {
    if (p.t === 'tag' && el.localName !== p.v) return false;
    if (p.t === 'class' && !el.classList.contains(p.v)) return false;
    if (p.t === 'id' && el.getAttribute('id') !== p.v) return false;
    if (p.t === 'attr') {
      const v = el.getAttribute(p.k);
      if (v === null) return false;
      if (p.op === '=' && v !== p.v) return false;
      if (p.op === '~=' && !v.split(/\s+/).includes(p.v)) return false;
      if (p.op === '^=' && !v.startsWith(p.v)) return false;
      if (p.op === '$=' && !v.endsWith(p.v)) return false;
      if (p.op === '*=' && !v.includes(p.v)) return false;
      if (p.op === '|=' && v !== p.v && !v.startsWith(p.v + '-')) return false;
    }
    if (p.t === 'pseudo') {
      const n = p.v;
      if (DYNAMIC.has(n)) {
        if (!opts.dynamic) return false;
        continue;
      }
      if (n === 'not') {
        if (parseSelectorList(p.arg).some((cx) => matchComplex(el, cx, null, opts))) return false;
        continue;
      }
      if (n === 'is' || n === 'where') {
        if (!parseSelectorList(p.arg).some((cx) => matchComplex(el, cx, null, opts))) return false;
        continue;
      }
      if (n === 'has') {
        if (!parseSelectorList(p.arg).some((cx) => hasRelative(el, cx, opts))) return false;
        continue;
      }
      const parent = el.parentNode;
      const sibs = parent ? parent.childNodes.filter((c) => c instanceof FakeElement) : [el];
      const same = sibs.filter((c) => c.localName === el.localName);
      if (n === 'first-child' && sibs[0] !== el) return false;
      if (n === 'last-child' && sibs[sibs.length - 1] !== el) return false;
      if (n === 'only-child' && sibs.length !== 1) return false;
      if (n === 'first-of-type' && same[0] !== el) return false;
      if (n === 'last-of-type' && same[same.length - 1] !== el) return false;
      if (n === 'empty' && el.childNodes.some((c) => c instanceof FakeElement || c.data !== '')) return false;
      if (n === 'disabled' && !el.hasAttribute('disabled')) return false;
      if (n === 'checked' && !el.hasAttribute('checked')) return false;
      if (n === 'root' && !(el.parentNode && el.parentNode === el.ownerDocument)) return false;
      if (n === 'nth-child' || n === 'nth-of-type') {
        const list = n === 'nth-child' ? sibs : same;
        if (!nth(p.arg, list.indexOf(el) + 1)) return false;
      }
      if (n === 'nth-last-child') {
        if (!nth(p.arg, sibs.length - sibs.indexOf(el))) return false;
      }
    }
  }
  return true;
}

function nth(arg, pos) {
  const a = String(arg).trim().toLowerCase();
  if (a === 'odd') return pos % 2 === 1;
  if (a === 'even') return pos % 2 === 0;
  const m = /^([+-]?\d*)n\s*([+-]\s*\d+)?$/.exec(a.replace(/\s+/g, ''));
  if (!m) return pos === Number(a);
  const k = m[1] === '' || m[1] === '+' ? 1 : m[1] === '-' ? -1 : Number(m[1]);
  const b = m[2] ? Number(m[2].replace(/\s+/g, '')) : 0;
  if (k === 0) return pos === b;
  return (pos - b) / k >= 0 && Number.isInteger((pos - b) / k);
}

/** Right-to-left match of a complex selector with el as its subject (scope: a :scope / root limit). */
function matchComplex(el, cx, scope, opts = {}) {
  const steps = cx.steps;
  const rec = (node, idx) => {
    if (!matchCompound(node, steps[idx].parts, opts)) return false;
    if (idx === 0) return true;
    const comb = steps[idx].comb;
    if (comb === '>') {
      const p = node.parentNode;
      return p instanceof FakeElement && p !== scope ? rec(p, idx - 1) : false;
    }
    if (comb === ' ' || comb === '') {
      for (let p = node.parentNode; p instanceof FakeElement && p !== scope; p = p.parentNode) if (rec(p, idx - 1)) return true;
      return false;
    }
    if (comb === '+') {
      const prev = node.previousElementSibling;
      return prev ? rec(prev, idx - 1) : false;
    }
    if (comb === '~') {
      for (let p = node.previousElementSibling; p; p = p.previousElementSibling) if (rec(p, idx - 1)) return true;
      return false;
    }
    return false;
  };
  return rec(el, steps.length - 1);
}

/**
 * :has(<relative selector>): some element related to el by the selector's leading combinator ('>',
 * ' ', '+', '~') matches. Right to left like matchComplex; the first compound must stand in that
 * relation to el.
 */
function hasRelative(el, cx, opts) {
  const steps = cx.steps;
  const lead = steps[0].comb || ' ';
  const back = (node, idx) => {
    if (!matchCompound(node, steps[idx].parts, opts)) return false;
    if (idx === 0) {
      if (lead === '>') return node.parentNode === el;
      if (lead === ' ') return node !== el && el.contains(node);
      if (lead === '+') return node.previousElementSibling === el;
      for (let p = node.previousElementSibling; p; p = p.previousElementSibling) if (p === el) return true;
      return false;
    }
    const comb = steps[idx].comb;
    if (comb === '>') return node.parentNode instanceof FakeElement ? back(node.parentNode, idx - 1) : false;
    if (comb === ' ' || comb === '') {
      for (let p = node.parentNode; p instanceof FakeElement; p = p.parentNode) if (back(p, idx - 1)) return true;
      return false;
    }
    if (comb === '+') return node.previousElementSibling ? back(node.previousElementSibling, idx - 1) : false;
    for (let p = node.previousElementSibling; p; p = p.previousElementSibling) if (back(p, idx - 1)) return true;
    return false;
  };
  const candidates = [];
  if (lead === '>' || lead === ' ') walk(el, (n) => candidates.push(n));
  else {
    for (let s = el.nextElementSibling; s; s = s.nextElementSibling) {
      candidates.push(s);
      walk(s, (n) => candidates.push(n));
    }
  }
  return candidates.some((c) => back(c, steps.length - 1));
}

/** el matches the selector (list); pseudo-elements in it are ignored (::after matches its element). */
export function matchesSelector(el, sel, opts = {}) {
  return parseSelectorList(sel).some((cx) => matchComplex(el, cx, null, opts));
}

/** The pseudo-element a selector targets ('' for the element itself). */
export function pseudoOf(sel) {
  return parseComplex(sel).pseudo;
}

// --- document + globals ------------------------------------------------------------------------------

export function createDocument() {
  const doc = new FakeNode(null);
  doc.ownerDocument = doc;
  doc.layout = () => 0;
  doc.listeners = new Map();
  doc.createElement = (tag) => new FakeElement(doc, tag);
  doc.createElementNS = (ns, tag) => new FakeElement(doc, tag);
  doc.createTextNode = (s) => new FakeText(doc, s);
  doc.createDocumentFragment = () => new FakeFragment(doc);
  const html = new FakeElement(doc, 'html');
  doc.appendChild(html);
  const body = new FakeElement(doc, 'body');
  html.appendChild(body);
  doc.documentElement = html;
  doc.body = body;
  doc.visibilityState = 'visible';
  doc.querySelectorAll = (sel) => (matchesSelector(html, sel) ? [html] : []).concat(html.querySelectorAll(sel));
  doc.querySelector = (sel) => doc.querySelectorAll(sel)[0] || null;
  doc.getElementById = (id) => doc.querySelector(`#${id}`);
  doc.addEventListener = (type, fn) => {
    if (!doc.listeners.has(type)) doc.listeners.set(type, []);
    doc.listeners.get(type).push(fn);
  };
  doc.removeEventListener = () => {};
  return doc;
}

/**
 * Installs document, window, requestAnimationFrame (frames run only when the test calls
 * flushFrames()), setTimeout / clearTimeout (a fake clock: they run only on advance(ms), so no screen
 * timer – a countdown, a leave fade – keeps the test process alive), getComputedStyle (via
 * `computed(el)` → an object of css values) and matchMedia (no match).
 * Returns { document, flushFrames(), advance(ms), restore() }.
 */
export function installDom({ computed = () => ({}) } = {}) {
  const g = globalThis;
  const keys = ['document', 'window', 'requestAnimationFrame', 'cancelAnimationFrame', 'getComputedStyle', 'matchMedia', 'setTimeout', 'clearTimeout'];
  const saved = new Map(keys.map((k) => [k, Object.getOwnPropertyDescriptor(g, k)]));
  const document = createDocument();
  let frames = [];
  let nextFrame = 1;
  let timers = [];
  let clock = 0;
  let nextTimer = 1;
  const win = {
    document,
    listeners: new Map(),
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, []);
      this.listeners.get(type).push(fn);
    },
    removeEventListener() {},
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }),
    innerWidth: 360,
    innerHeight: 780,
  };
  const set = (k, v) => Object.defineProperty(g, k, { value: v, configurable: true, writable: true });
  set('document', document);
  set('window', win);
  set('requestAnimationFrame', (fn) => {
    const id = nextFrame++;
    frames.push({ id, fn });
    return id;
  });
  set('cancelAnimationFrame', (id) => {
    frames = frames.filter((f) => f.id !== id);
  });
  set('getComputedStyle', (el) => ({ getPropertyValue: (k) => computed(el)[k] || '', ...computed(el) }));
  set('matchMedia', win.matchMedia);
  set('setTimeout', (fn, ms = 0) => {
    const id = nextTimer++;
    timers.push({ id, fn, at: clock + Math.max(0, Number(ms) || 0) });
    return id;
  });
  set('clearTimeout', (id) => {
    timers = timers.filter((t) => t.id !== id);
  });
  return {
    document,
    /** Runs the frames requested so far (and the ones they request, up to `rounds` times). */
    flushFrames(rounds = 4) {
      for (let r = 0; r < rounds && frames.length; r++) {
        const run = frames;
        frames = [];
        for (const f of run) f.fn(0);
      }
    },
    /** Moves the fake clock on and runs the timers that came due (in order). */
    advance(ms) {
      const end = clock + ms;
      for (;;) {
        timers.sort((a, b) => a.at - b.at || a.id - b.id);
        const t = timers[0];
        if (!t || t.at > end) break;
        timers.shift();
        clock = t.at;
        t.fn();
      }
      clock = end;
    },
    restore() {
      for (const [k, d] of saved) {
        if (d) Object.defineProperty(g, k, d);
        else delete g[k];
      }
    },
  };
}
