// A small fake browser for booting the whole game (src/main.js) in node: a DOM that parses the
// markup the screens build and answers their selectors, a 2D canvas that draws nothing, storage,
// media queries, the lifecycle events and one fake clock for timers, frames, performance.now() and
// Date.now(). tests/app-child.mjs boots the game in a child process on top of it (one fresh game per
// process: main.js and the simulation keep module-wide state) and runs one scenario through the
// development API window.__vr (the page pretends to be http://localhost, a development host).
//
//   const env = installBrowser({ storage?: { key: text }, hidden?: false, url? });
//   await import('../src/main.js');
//   await env.settle();                 // real event-loop turns: dynamic imports, promise chains
//   await env.advance(ms);              // fake time: timers fire, frames run at 60 Hz while visible
//   env.setHidden(true); env.blur(); env.focus(); env.click(el); env.storage (Map)
//
// What it is not: a layout engine (every box is 390 × 844), a style engine (getComputedStyle knows
// only zero paddings) or a renderer (the canvas context records nothing). It is enough for the game
// flows – run, death, revive offer, results, menu, the run snapshot, settings.

const VOID_TAGS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0', times: '×', middot: '·', hellip: '…', ndash: '–', mdash: '—' };

function decode(s) {
  return String(s).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') return String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
    const v = ENTITIES[e.toLowerCase()];
    return v === undefined ? m : v;
  });
}

// ---------------------------------------------------------------------------------------------
// selectors: compound (tag, #id, .class, [attr], [attr="v"]) with ' ' and '>' combinators, groups

function parseSelector(sel) {
  const groups = [];
  for (const part of splitTop(sel, ',')) {
    const seq = [];
    let s = part.trim();
    let comb = ' ';
    while (s.length) {
      if (s[0] === '>') {
        comb = '>';
        s = s.slice(1).trim();
        continue;
      }
      const m = /^([a-zA-Z*][a-zA-Z0-9-]*)?((?:[#.][a-zA-Z0-9_-]+|\[[^\]]+\])*)/.exec(s);
      if (!m || m[0] === '') throw new Error('fake DOM: selector not supported: ' + sel);
      const compound = { tag: m[1] && m[1] !== '*' ? m[1].toUpperCase() : null, ids: [], classes: [], attrs: [], comb };
      const re = /([#.])([a-zA-Z0-9_-]+)|\[\s*([a-zA-Z0-9_:-]+)\s*(?:([~^$*|]?=)\s*(?:"([^"]*)"|'([^']*)'|([^\]\s]+)))?\s*\]/g;
      let r;
      while ((r = re.exec(m[2]))) {
        if (r[1] === '#') compound.ids.push(r[2]);
        else if (r[1] === '.') compound.classes.push(r[2]);
        else compound.attrs.push({ name: r[3], op: r[4] || null, value: r[5] !== undefined ? r[5] : r[6] !== undefined ? r[6] : r[7] });
      }
      seq.push(compound);
      comb = ' ';
      s = s.slice(m[0].length);
      if (s.length && s[0] !== ' ' && s[0] !== '>') throw new Error('fake DOM: selector not supported: ' + sel);
      s = s.trim();
    }
    groups.push(seq);
  }
  return groups;
}

function splitTop(s, ch) {
  const out = [];
  let depth = 0;
  let quote = null;
  let start = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quote) {
      if (c === quote) quote = null;
    } else if (c === '"' || c === "'") quote = c;
    else if (c === '[' || c === '(') depth++;
    else if (c === ']' || c === ')') depth--;
    else if (c === ch && depth === 0) {
      out.push(s.slice(start, i));
      start = i + 1;
    }
  }
  out.push(s.slice(start));
  return out;
}

function matchCompound(el, c) {
  if (!el || el.nodeType !== 1) return false;
  if (c.tag && el.tagName !== c.tag) return false;
  for (const id of c.ids) if (el.getAttribute('id') !== id) return false;
  if (c.classes.length) {
    const list = (el.getAttribute('class') || '').split(/\s+/);
    for (const cl of c.classes) if (!list.includes(cl)) return false;
  }
  for (const a of c.attrs) {
    const v = el.getAttribute(a.name);
    if (v === null) return false;
    if (a.op === '=' && v !== a.value) return false;
    if (a.op === '^=' && !v.startsWith(a.value)) return false;
    if (a.op === '$=' && !v.endsWith(a.value)) return false;
    if (a.op === '*=' && !v.includes(a.value)) return false;
    if (a.op === '~=' && !v.split(/\s+/).includes(a.value)) return false;
  }
  return true;
}

function matchSeq(el, seq, i, scope) {
  if (!matchCompound(el, seq[i])) return false;
  if (i === 0) return true;
  const comb = seq[i].comb;
  let p = el.parentNode;
  while (p && p.nodeType === 1 && p !== scope) {
    if (matchSeq(p, seq, i - 1, scope)) return true;
    if (comb === '>') return false;
    p = p.parentNode;
  }
  return false;
}

function matches(el, groups, scope = null) {
  return groups.some((seq) => matchSeq(el, seq, seq.length - 1, scope));
}

const selCache = new Map();
function selector(sel) {
  let g = selCache.get(sel);
  if (!g) {
    g = parseSelector(sel);
    selCache.set(sel, g);
  }
  return g;
}

// ---------------------------------------------------------------------------------------------
// nodes

class FakeNode {
  constructor(doc) {
    this.ownerDocument = doc;
    this.parentNode = null;
    this.childNodes = [];
    this.listeners = {};
  }
  get parentElement() {
    return this.parentNode && this.parentNode.nodeType === 1 ? this.parentNode : null;
  }
  get firstChild() {
    return this.childNodes[0] || null;
  }
  get lastChild() {
    return this.childNodes[this.childNodes.length - 1] || null;
  }
  get nextSibling() {
    const p = this.parentNode;
    if (!p) return null;
    return p.childNodes[p.childNodes.indexOf(this) + 1] || null;
  }
  get previousSibling() {
    const p = this.parentNode;
    if (!p) return null;
    return p.childNodes[p.childNodes.indexOf(this) - 1] || null;
  }
  get isConnected() {
    let n = this;
    while (n.parentNode) n = n.parentNode;
    return n === this.ownerDocument;
  }
  addEventListener(type, fn, opts) {
    if (typeof fn !== 'function' && !(fn && typeof fn.handleEvent === 'function')) return;
    const capture = opts === true || !!(opts && opts.capture === true);
    const list = this.listeners[type] || (this.listeners[type] = []);
    if (list.some((l) => l.fn === fn && l.capture === capture)) return;
    list.push({ fn, capture, once: !!(opts && opts.once) });
  }
  removeEventListener(type, fn, opts) {
    const capture = opts === true || !!(opts && opts.capture === true);
    const list = this.listeners[type] || [];
    const i = list.findIndex((l) => l.fn === fn && l.capture === capture);
    if (i >= 0) list.splice(i, 1);
  }
  dispatchEvent(e) {
    return dispatch(this, e);
  }
  contains(n) {
    for (let x = n; x; x = x.parentNode) if (x === this) return true;
    return false;
  }
  appendChild(c) {
    return this.insertBefore(c, null);
  }
  insertBefore(c, ref) {
    if (c.nodeType === 11) {
      for (const k of c.childNodes.slice()) this.insertBefore(k, ref);
      return c;
    }
    if (c.parentNode) c.parentNode.removeChild(c);
    c.parentNode = this;
    const i = ref ? this.childNodes.indexOf(ref) : -1;
    if (i < 0) this.childNodes.push(c);
    else this.childNodes.splice(i, 0, c);
    return c;
  }
  removeChild(c) {
    const i = this.childNodes.indexOf(c);
    if (i < 0) throw new Error('fake DOM: not a child');
    this.childNodes.splice(i, 1);
    c.parentNode = null;
    return c;
  }
  replaceChild(n, old) {
    this.insertBefore(n, old);
    return this.removeChild(old);
  }
  remove() {
    if (this.parentNode) this.parentNode.removeChild(this);
  }
  append(...nodes) {
    for (const n of nodes) this.appendChild(typeof n === 'string' ? this.ownerDocument.createTextNode(n) : n);
  }
  prepend(...nodes) {
    const first = this.firstChild;
    for (const n of nodes) this.insertBefore(typeof n === 'string' ? this.ownerDocument.createTextNode(n) : n, first);
  }
  replaceChildren(...nodes) {
    for (const c of this.childNodes.slice()) this.removeChild(c);
    this.append(...nodes);
  }
  get textContent() {
    return this.childNodes.map((c) => c.textContent).join('');
  }
  set textContent(v) {
    for (const c of this.childNodes.slice()) this.removeChild(c);
    if (v !== '' && v !== null && v !== undefined) this.appendChild(this.ownerDocument.createTextNode(String(v)));
  }
}

class FakeText extends FakeNode {
  constructor(doc, data) {
    super(doc);
    this.nodeType = 3;
    this.nodeName = '#text';
    this.data = String(data);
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

class FakeFragment extends FakeNode {
  constructor(doc) {
    super(doc);
    this.nodeType = 11;
  }
}

function styleObject() {
  const props = {};
  const st = {
    setProperty: (k, v) => {
      props[k] = String(v);
    },
    getPropertyValue: (k) => (k in props ? props[k] : ''),
    removeProperty: (k) => {
      const v = props[k];
      delete props[k];
      return v === undefined ? '' : v;
    },
  };
  return new Proxy(st, {
    get(t, k) {
      if (k in t) return t[k];
      if (typeof k !== 'string') return undefined;
      return k in props ? props[k] : '';
    },
    set(t, k, v) {
      if (k === 'cssText') {
        for (const p of Object.keys(props)) delete props[p];
        for (const decl of String(v).split(';')) {
          const i = decl.indexOf(':');
          if (i > 0) props[decl.slice(0, i).trim()] = decl.slice(i + 1).trim();
        }
        return true;
      }
      props[k] = v === null || v === undefined ? '' : String(v);
      return true;
    },
  });
}

function fakeContext2d(canvas) {
  const state = { canvas, globalAlpha: 1, globalCompositeOperation: 'source-over', fillStyle: '#000', strokeStyle: '#000', lineWidth: 1, font: '10px sans-serif', textAlign: 'start', textBaseline: 'alphabetic', filter: 'none', imageSmoothingEnabled: true, shadowBlur: 0, shadowColor: 'transparent', lineCap: 'butt', lineJoin: 'miter' };
  const gradient = () => ({ addColorStop() {} });
  const special = {
    createLinearGradient: gradient,
    createRadialGradient: gradient,
    createConicGradient: gradient,
    createPattern: () => ({ setTransform() {} }),
    measureText: (s) => ({ width: String(s).length * 6, actualBoundingBoxAscent: 7, actualBoundingBoxDescent: 2, actualBoundingBoxLeft: 0, actualBoundingBoxRight: String(s).length * 6 }),
    getImageData: (x, y, w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(Math.max(0, w * h * 4)) }),
    createImageData: (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(Math.max(0, w * h * 4)) }),
    isPointInPath: () => false,
    getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }),
    getLineDash: () => [],
    isContextLost: () => false,
  };
  const noop = () => {};
  return new Proxy(state, {
    get(t, k) {
      if (k in special) return special[k];
      if (k in t) return t[k];
      if (typeof k === 'string') return noop; // drawImage, fillRect, setTransform, … record nothing
      return undefined;
    },
    set(t, k, v) {
      t[k] = v;
      return true;
    },
  });
}

class FakeElement extends FakeNode {
  constructor(doc, tag) {
    super(doc);
    this.nodeType = 1;
    this.tagName = String(tag).toUpperCase();
    this.nodeName = this.tagName;
    this.attrs = new Map();
    this.style = styleObject();
    this.scrollTop = 0;
    this.scrollLeft = 0;
    this.value = '';
    this.checked = false;
    if (this.tagName === 'CANVAS') {
      this.width = 300;
      this.height = 150;
      this._ctx = null;
    }
    const el = this;
    this.classList = {
      add: (...cs) => cs.forEach((c) => el._setClasses([...el._classes().filter((x) => x !== c), c])),
      remove: (...cs) => el._setClasses(el._classes().filter((x) => !cs.includes(x))),
      toggle: (c, force) => {
        const has = el._classes().includes(c);
        const want = force === undefined ? !has : !!force;
        if (want && !has) el.classList.add(c);
        if (!want && has) el.classList.remove(c);
        return want;
      },
      contains: (c) => el._classes().includes(c),
      replace: (a, b) => {
        if (!el._classes().includes(a)) return false;
        el._setClasses(el._classes().map((x) => (x === a ? b : x)));
        return true;
      },
      get length() {
        return el._classes().length;
      },
      get value() {
        return el.getAttribute('class') || '';
      },
      item: (i) => el._classes()[i] || null,
    };
    this.dataset = new Proxy(
      {},
      {
        get: (t, k) => (typeof k === 'string' ? (el.getAttribute('data-' + k.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase())) ?? undefined) : undefined),
        set: (t, k, v) => {
          el.setAttribute('data-' + String(k).replace(/[A-Z]/g, (m) => '-' + m.toLowerCase()), v);
          return true;
        },
        deleteProperty: (t, k) => {
          el.removeAttribute('data-' + String(k).replace(/[A-Z]/g, (m) => '-' + m.toLowerCase()));
          return true;
        },
      },
    );
  }
  _classes() {
    return (this.getAttribute('class') || '').split(/\s+/).filter(Boolean);
  }
  _setClasses(list) {
    this.setAttribute('class', list.join(' '));
  }
  get children() {
    return this.childNodes.filter((c) => c.nodeType === 1);
  }
  get firstElementChild() {
    return this.children[0] || null;
  }
  get lastElementChild() {
    const c = this.children;
    return c[c.length - 1] || null;
  }
  get childElementCount() {
    return this.children.length;
  }
  get nextElementSibling() {
    const p = this.parentNode;
    if (!p) return null;
    const c = p.childNodes;
    for (let i = c.indexOf(this) + 1; i < c.length; i++) if (c[i].nodeType === 1) return c[i];
    return null;
  }
  get previousElementSibling() {
    const p = this.parentNode;
    if (!p) return null;
    const c = p.childNodes;
    for (let i = c.indexOf(this) - 1; i >= 0; i--) if (c[i].nodeType === 1) return c[i];
    return null;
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
    return this.hasAttribute('hidden');
  }
  set hidden(v) {
    this.toggleAttribute('hidden', !!v);
  }
  get disabled() {
    return this.hasAttribute('disabled');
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
  get type() {
    return this.getAttribute('type') || '';
  }
  set type(v) {
    this.setAttribute('type', v);
  }
  get tabIndex() {
    const v = this.getAttribute('tabindex');
    return v === null ? -1 : Number(v);
  }
  set tabIndex(v) {
    this.setAttribute('tabindex', v);
  }
  getAttribute(k) {
    return this.attrs.has(k) ? this.attrs.get(k) : null;
  }
  setAttribute(k, v) {
    this.attrs.set(k, String(v));
  }
  removeAttribute(k) {
    this.attrs.delete(k);
  }
  hasAttribute(k) {
    return this.attrs.has(k);
  }
  toggleAttribute(k, force) {
    const want = force === undefined ? !this.attrs.has(k) : !!force;
    if (want) this.attrs.set(k, this.attrs.get(k) || '');
    else this.attrs.delete(k);
    return want;
  }
  get innerHTML() {
    return this.childNodes.map(serialize).join('');
  }
  set innerHTML(html) {
    for (const c of this.childNodes.slice()) this.removeChild(c);
    parseInto(this, String(html));
  }
  insertAdjacentHTML(pos, html) {
    const frag = new FakeElement(this.ownerDocument, 'template');
    frag.innerHTML = html;
    const nodes = frag.childNodes.slice();
    if (pos === 'beforeend') for (const n of nodes) this.appendChild(n);
    else if (pos === 'afterbegin') {
      const first = this.firstChild;
      for (const n of nodes) this.insertBefore(n, first);
    } else if (pos === 'beforebegin' && this.parentNode) for (const n of nodes) this.parentNode.insertBefore(n, this);
    else if (pos === 'afterend' && this.parentNode) {
      const next = this.nextSibling;
      for (const n of nodes) this.parentNode.insertBefore(n, next);
    }
  }
  matches(sel) {
    return matches(this, selector(sel));
  }
  closest(sel) {
    const g = selector(sel);
    for (let n = this; n && n.nodeType === 1; n = n.parentNode) if (matches(n, g)) return n;
    return null;
  }
  querySelectorAll(sel) {
    const g = selector(sel);
    const out = [];
    const walk = (n) => {
      for (const c of n.childNodes) {
        if (c.nodeType !== 1) continue;
        if (matches(c, g, null)) out.push(c);
        walk(c);
      }
    };
    walk(this);
    return out;
  }
  querySelector(sel) {
    return this.querySelectorAll(sel)[0] || null;
  }
  getElementsByTagName(tag) {
    return this.querySelectorAll(tag);
  }
  getElementsByClassName(cls) {
    return this.querySelectorAll('.' + cls);
  }
  getBoundingClientRect() {
    const w = this.ownerDocument.view.innerWidth;
    const h = this.ownerDocument.view.innerHeight;
    return { x: 0, y: 0, left: 0, top: 0, width: w, height: h, right: w, bottom: h };
  }
  getClientRects() {
    return [this.getBoundingClientRect()];
  }
  get offsetWidth() {
    return this.ownerDocument.view.innerWidth;
  }
  get offsetHeight() {
    return this.ownerDocument.view.innerHeight;
  }
  get clientWidth() {
    return this.offsetWidth;
  }
  get clientHeight() {
    return this.offsetHeight;
  }
  get scrollWidth() {
    return this.offsetWidth;
  }
  get scrollHeight() {
    return this.offsetHeight;
  }
  get offsetParent() {
    return this.parentElement;
  }
  scrollIntoView() {}
  scrollTo() {}
  scrollBy() {}
  focus() {
    this.ownerDocument.activeElement = this;
  }
  blur() {
    if (this.ownerDocument.activeElement === this) this.ownerDocument.activeElement = this.ownerDocument.body;
  }
  click() {
    dispatch(this, makeEvent('click', { detail: 1, button: 0, isPrimary: true }));
  }
  animate() {
    const a = { finished: Promise.resolve(), cancel() {}, finish() {}, play() {}, pause() {}, onfinish: null, playState: 'finished' };
    return a;
  }
  getAnimations() {
    return [];
  }
  setPointerCapture() {}
  releasePointerCapture() {}
  hasPointerCapture() {
    return false;
  }
  requestFullscreen() {
    return Promise.reject(new Error('fake DOM: no fullscreen'));
  }
  cloneNode(deep) {
    const c = new FakeElement(this.ownerDocument, this.tagName);
    for (const [k, v] of this.attrs) c.attrs.set(k, v);
    if (deep) c.innerHTML = this.innerHTML;
    return c;
  }
  getContext(kind) {
    if (this.tagName !== 'CANVAS' || kind !== '2d') return null;
    if (!this._ctx) this._ctx = fakeContext2d(this);
    return this._ctx;
  }
  toDataURL() {
    return 'data:image/png;base64,';
  }
  toBlob(cb) {
    cb(null);
  }
  get outerHTML() {
    return serialize(this);
  }
}

function serialize(n) {
  if (n.nodeType === 3) return n.data.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  if (n.nodeType !== 1) return '';
  const tag = n.tagName.toLowerCase();
  let attrs = '';
  for (const [k, v] of n.attrs) attrs += ` ${k}="${String(v).replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"`;
  if (VOID_TAGS.has(tag)) return `<${tag}${attrs}>`;
  return `<${tag}${attrs}>${n.childNodes.map(serialize).join('')}</${tag}>`;
}

/** Parses the markup the screens build (tags, quoted attributes, text, entities, comments). */
function parseInto(root, html) {
  const doc = root.ownerDocument;
  const stack = [root];
  const top = () => stack[stack.length - 1];
  let i = 0;
  const n = html.length;
  while (i < n) {
    const lt = html.indexOf('<', i);
    if (lt < 0) {
      top().appendChild(doc.createTextNode(decode(html.slice(i))));
      break;
    }
    if (lt > i) top().appendChild(doc.createTextNode(decode(html.slice(i, lt))));
    if (html.startsWith('<!--', lt)) {
      const end = html.indexOf('-->', lt + 4);
      i = end < 0 ? n : end + 3;
      continue;
    }
    if (html[lt + 1] === '/') {
      const end = html.indexOf('>', lt);
      const tag = html.slice(lt + 2, end).trim().toUpperCase();
      for (let k = stack.length - 1; k > 0; k--) {
        if (stack[k].tagName === tag) {
          stack.length = k;
          break;
        }
      }
      i = end + 1;
      continue;
    }
    // an opening tag: name, then attributes until '>' (quotes may hold '>')
    let j = lt + 1;
    while (j < n && /[^\s/>]/.test(html[j])) j++;
    const tag = html.slice(lt + 1, j);
    const el = doc.createElement(tag);
    let selfClose = false;
    for (;;) {
      while (j < n && /\s/.test(html[j])) j++;
      if (html[j] === '>') {
        j++;
        break;
      }
      if (html[j] === '/' && html[j + 1] === '>') {
        selfClose = true;
        j += 2;
        break;
      }
      if (j >= n) break;
      let k = j;
      while (k < n && /[^\s=/>]/.test(html[k])) k++;
      const name = html.slice(j, k);
      j = k;
      while (j < n && /\s/.test(html[j])) j++;
      let value = '';
      if (html[j] === '=') {
        j++;
        while (j < n && /\s/.test(html[j])) j++;
        const q = html[j];
        if (q === '"' || q === "'") {
          const end = html.indexOf(q, j + 1);
          value = html.slice(j + 1, end);
          j = end + 1;
        } else {
          let e = j;
          while (e < n && /[^\s>]/.test(html[e])) e++;
          value = html.slice(j, e);
          j = e;
        }
      }
      if (name) el.setAttribute(name, decode(value));
      else j++;
    }
    top().appendChild(el);
    if (!selfClose && !VOID_TAGS.has(tag.toLowerCase())) stack.push(el);
    i = j;
  }
}

// ---------------------------------------------------------------------------------------------
// events

function makeEvent(type, props = {}) {
  const e = {
    type,
    bubbles: props.bubbles !== false,
    cancelable: true,
    defaultPrevented: false,
    target: null,
    currentTarget: null,
    timeStamp: 0,
    isTrusted: true,
    _stop: false,
    _stopNow: false,
    preventDefault() {
      e.defaultPrevented = true;
    },
    stopPropagation() {
      e._stop = true;
    },
    stopImmediatePropagation() {
      e._stop = true;
      e._stopNow = true;
    },
    composedPath() {
      const path = [];
      for (let n = e.target; n; n = n.parentNode) path.push(n);
      return path;
    },
    ...props,
  };
  return e;
}

function callListeners(node, e, capture) {
  const list = (node.listeners && node.listeners[e.type]) || [];
  for (const l of list.slice()) {
    if (l.capture !== capture) continue;
    e.currentTarget = node;
    if (l.once) node.removeEventListener(e.type, l.fn, { capture: l.capture });
    try {
      if (typeof l.fn === 'function') l.fn.call(node, e);
      else l.fn.handleEvent(e);
    } catch (err) {
      console.error('[fake DOM] listener error', err);
      if (globalThis.__fakeErrors) globalThis.__fakeErrors.push(String(err && err.stack ? err.stack : err));
    }
    if (e._stopNow) return;
  }
}

function dispatch(target, e) {
  if (!e.target) e.target = target;
  const path = [];
  for (let n = target; n; n = n.parentNode) path.push(n);
  const doc = target.ownerDocument || target;
  if (path[path.length - 1] === doc && doc.view) path.push(doc.view);
  if (target === doc.view && !path.includes(doc.view)) path.push(doc.view);
  // capture: window → … → parent of the target, then the target (both phases), then bubble up
  for (let k = path.length - 1; k > 0; k--) {
    callListeners(path[k], e, true);
    if (e._stop) return !e.defaultPrevented;
  }
  callListeners(target, e, true);
  if (!e._stop) callListeners(target, e, false);
  if (e.bubbles) {
    for (let k = 1; k < path.length && !e._stop; k++) callListeners(path[k], e, false);
  }
  return !e.defaultPrevented;
}

// ---------------------------------------------------------------------------------------------
// the browser

export function installBrowser(opts = {}) {
  const g = globalThis;
  const clock = { t: 1000 };
  const wall0 = Number.isFinite(opts.wall) ? opts.wall : Date.UTC(2026, 11, 3, 12, 0, 0);
  const url = new URL(opts.url || 'http://localhost:5173/');
  const env = {
    clock,
    hidden: opts.hidden === true,
    focused: opts.focused !== false,
    frameMs: 1000 / 60,
    errors: [],
    frames: 0,
    reloads: 0,
  };
  g.__fakeErrors = env.errors;

  // --- clock: performance.now(), Date.now(), timers, frames
  const realDateNow = Date.now;
  Date.now = () => Math.floor(wall0 + clock.t);
  Object.defineProperty(g, 'performance', { configurable: true, writable: true, value: { now: () => clock.t, timeOrigin: wall0, mark() {}, measure() {}, getEntriesByType: () => [] } });
  const timers = new Map();
  let timerSeq = 0;
  g.setTimeout = (fn, ms, ...args) => {
    const id = ++timerSeq;
    timers.set(id, { at: clock.t + Math.max(0, Number(ms) || 0), fn, args, every: 0 });
    return id;
  };
  g.clearTimeout = (id) => {
    timers.delete(id);
  };
  g.setInterval = (fn, ms, ...args) => {
    const id = ++timerSeq;
    const every = Math.max(1, Number(ms) || 0);
    timers.set(id, { at: clock.t + every, fn, args, every });
    return id;
  };
  g.clearInterval = g.clearTimeout;
  const frameQueue = new Map();
  let frameSeq = 0;
  g.requestAnimationFrame = (fn) => {
    const id = ++frameSeq;
    frameQueue.set(id, fn);
    return id;
  };
  g.cancelAnimationFrame = (id) => {
    frameQueue.delete(id);
  };
  g.requestIdleCallback = (fn) => g.setTimeout(() => fn({ didTimeout: false, timeRemaining: () => 10 }), 1);
  g.cancelIdleCallback = g.clearTimeout;

  // --- storage
  const storage = new Map(Object.entries(opts.storage || {}));
  const makeStorage = (map) => ({
    getItem: (k) => (map.has(String(k)) ? map.get(String(k)) : null),
    setItem: (k, v) => {
      map.set(String(k), String(v));
    },
    removeItem: (k) => {
      map.delete(String(k));
    },
    clear: () => map.clear(),
    key: (i) => [...map.keys()][i] ?? null,
    get length() {
      return map.size;
    },
  });
  env.storage = storage;
  g.localStorage = makeStorage(storage);
  g.sessionStorage = makeStorage(new Map());

  // --- window + document
  const win = g;
  win.window = win;
  win.self = win;
  win.top = win;
  win.parent = win;
  win.listeners = {};
  win.ownerDocument = null;
  win.parentNode = null;
  win.addEventListener = FakeNode.prototype.addEventListener;
  win.removeEventListener = FakeNode.prototype.removeEventListener;
  win.dispatchEvent = (e) => dispatch(win, e);
  win.innerWidth = 390;
  win.innerHeight = 844;
  win.devicePixelRatio = 1;
  win.screen = { width: 390, height: 844, orientation: { type: 'portrait-primary', angle: 0, addEventListener() {}, lock: () => Promise.reject(new Error('no lock')), unlock() {} } };
  win.visualViewport = null;
  win.location = {
    href: url.href,
    protocol: url.protocol,
    host: url.host,
    hostname: url.hostname,
    port: url.port,
    pathname: url.pathname,
    search: url.search,
    hash: url.hash,
    origin: url.origin,
    reload() {
      env.reloads++;
    },
    assign() {},
    replace() {},
  };
  const hist = [{ state: null }];
  let histAt = 0;
  win.history = {
    get state() {
      return hist[histAt].state;
    },
    get length() {
      return hist.length;
    },
    pushState(state) {
      hist.length = histAt + 1;
      hist.push({ state });
      histAt++;
    },
    replaceState(state) {
      hist[histAt] = { state };
    },
    back() {
      if (histAt === 0) return;
      histAt--;
      const state = hist[histAt].state;
      g.setTimeout(() => dispatch(win, makeEvent('popstate', { state, bubbles: false })), 0);
    },
    go() {},
    forward() {},
  };
  Object.defineProperty(g, 'navigator', {
    configurable: true,
    writable: true,
    value: {
      userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36 (fake)',
      language: 'de-DE',
      languages: ['de-DE', 'de'],
      maxTouchPoints: 5,
      onLine: true,
      platform: 'Linux armv8l',
      vibrate: () => true,
      userActivation: { isActive: false, hasBeenActive: false },
      storage: { persisted: () => Promise.resolve(true), persist: () => Promise.resolve(true), estimate: () => Promise.resolve({ usage: 0, quota: 1e9 }) },
      clipboard: { writeText: () => Promise.resolve() },
    },
  });
  const mqs = [];
  env.media = {};
  win.matchMedia = (q) => {
    const mq = {
      media: q,
      get matches() {
        return env.media[q] === true;
      },
      listeners: [],
      addEventListener(type, fn) {
        mq.listeners.push(fn);
      },
      removeEventListener(type, fn) {
        const i = mq.listeners.indexOf(fn);
        if (i >= 0) mq.listeners.splice(i, 1);
      },
      addListener(fn) {
        mq.listeners.push(fn);
      },
      removeListener(fn) {
        mq.removeEventListener('change', fn);
      },
    };
    mqs.push(mq);
    return mq;
  };
  /** Sets a media query's answer (the exact query text main.js uses) and fires its change listeners. */
  env.setMedia = (q, on) => {
    env.media[q] = on === true;
    for (const mq of mqs) if (mq.media === q) for (const fn of mq.listeners.slice()) fn({ matches: on === true, media: q });
  };
  win.getComputedStyle = () => new Proxy({ getPropertyValue: () => '' }, { get: (t, k) => (k in t ? t[k] : /^padding|^margin|^border.*Width$/.test(String(k)) ? '0px' : '') });
  win.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  win.IntersectionObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  win.MutationObserver = class {
    observe() {}
    disconnect() {}
    takeRecords() {
      return [];
    }
  };
  win.CSS = { escape: (s) => String(s).replace(/["\\]/g, '\\$&'), supports: () => false };
  win.Image = class {
    constructor() {
      this.complete = true;
      this.naturalWidth = 1;
      this.naturalHeight = 1;
    }
    decode() {
      return Promise.resolve();
    }
  };
  win.HTMLElement = FakeElement;
  win.Element = FakeElement;
  win.Node = FakeNode;
  win.Event = class {
    constructor(type, o = {}) {
      Object.assign(this, makeEvent(type, o));
    }
  };
  win.CustomEvent = win.Event;
  win.KeyboardEvent = win.Event;
  win.PointerEvent = win.Event;
  win.fetch = () => Promise.reject(new TypeError('fake browser: offline'));
  win.alert = () => {};
  win.confirm = () => false;
  win.prompt = () => null;
  win.scrollTo = () => {};
  win.focus = () => {};
  win.open = () => null;

  const doc = new FakeNode(null);
  doc.ownerDocument = doc;
  doc.nodeType = 9;
  doc.view = win;
  win.ownerDocument = doc;
  doc.createElement = (tag) => new FakeElement(doc, tag);
  doc.createElementNS = (ns, tag) => new FakeElement(doc, tag);
  doc.createTextNode = (s) => new FakeText(doc, s);
  doc.createComment = () => new FakeText(doc, '');
  doc.createDocumentFragment = () => new FakeFragment(doc);
  doc.createRange = () => ({ selectNodeContents() {}, setStart() {}, setEnd() {}, collapse() {} });
  doc.execCommand = () => false;
  doc.hasFocus = () => env.focused;
  doc.fullscreenElement = null;
  doc.fullscreenEnabled = false;
  doc.exitFullscreen = () => Promise.resolve();
  doc.fonts = { ready: Promise.resolve(), load: () => Promise.resolve([]), check: () => true, add() {} };
  Object.defineProperty(doc, 'hidden', { get: () => env.hidden });
  Object.defineProperty(doc, 'visibilityState', { get: () => (env.hidden ? 'hidden' : 'visible') });
  const html = doc.createElement('html');
  doc.appendChild(html);
  const head = doc.createElement('head');
  const body = doc.createElement('body');
  html.appendChild(head);
  html.appendChild(body);
  doc.documentElement = html;
  doc.head = head;
  doc.body = body;
  doc.activeElement = body;
  doc.getElementById = (id) => html.querySelector('#' + id);
  doc.querySelector = (s) => html.querySelector(s);
  doc.querySelectorAll = (s) => html.querySelectorAll(s);
  doc.getElementsByTagName = (s) => html.querySelectorAll(s);
  win.document = doc;
  // the body of index.html
  body.innerHTML =
    '<div id="app"><canvas id="game" aria-label="Spielfeld"></canvas><div id="fade" class="app-fade" aria-hidden="true"></div><div id="ui"></div><div id="debug" hidden></div></div>' +
    '<div class="rotate-hint" role="status"><span class="rotate-hint-icon" aria-hidden="true"></span><span class="rotate-hint-portrait">Bitte ins Hochformat drehen</span><span class="rotate-hint-landscape">Bitte ins Querformat drehen</span><button type="button" class="rotate-hint-back">Hochformat verwenden</button></div>';

  // --- driving
  /** Real event-loop turns: dynamic imports and promise chains go on (fake time stands still). */
  env.settle = async (turns = 30) => {
    for (let k = 0; k < turns; k++) await new Promise((r) => setImmediate(r));
  };
  const turn = () => new Promise((r) => setImmediate(r));
  function runTimer(id, tm) {
    if (tm.every > 0) tm.at += tm.every;
    else timers.delete(id);
    try {
      tm.fn(...tm.args);
    } catch (err) {
      env.errors.push(String(err && err.stack ? err.stack : err));
    }
  }
  function runFrame() {
    const list = [...frameQueue.values()];
    frameQueue.clear();
    env.frames++;
    for (const fn of list) {
      try {
        fn(clock.t);
      } catch (err) {
        env.errors.push(String(err && err.stack ? err.stack : err));
      }
    }
  }
  let nextFrameAt = clock.t + env.frameMs;
  /**
   * Fake time passes: due timers fire in order; while the page is visible a display frame runs every
   * env.frameMs (a hidden page gets no frames). Promise chains settle after every timer and frame,
   * like the microtasks of a browser.
   */
  env.advance = async (ms) => {
    const end = clock.t + ms;
    for (;;) {
      let best = null;
      for (const [id, tm] of timers) if (best === null || tm.at < best[1].at || (tm.at === best[1].at && id < best[0])) best = [id, tm];
      if (nextFrameAt <= clock.t) nextFrameAt = clock.t + env.frameMs; // no burst of frames after a hidden spell
      const frameAt = env.hidden ? Infinity : nextFrameAt;
      const timerAt = best ? best[1].at : Infinity;
      const next = Math.min(timerAt, frameAt);
      if (next > end) break;
      if (next > clock.t) clock.t = next;
      if (timerAt <= frameAt) runTimer(best[0], best[1]);
      else {
        nextFrameAt += env.frameMs;
        runFrame();
      }
      await turn();
    }
    clock.t = end;
    await turn();
  };
  /**
   * Fake time jumps at once: due timers fire right now, without event-loop turns or frames – what
   * is still loading from disk (dynamic imports) cannot arrive in between (the boot's meta timeout).
   */
  env.jump = (ms) => {
    const end = clock.t + ms;
    for (;;) {
      let best = null;
      for (const [id, tm] of timers) if (tm.at <= end && (best === null || tm.at < best[1].at || (tm.at === best[1].at && id < best[0]))) best = [id, tm];
      if (best === null) break;
      if (best[1].at > clock.t) clock.t = best[1].at;
      runTimer(best[0], best[1]);
    }
    clock.t = end;
    nextFrameAt = end + env.frameMs;
  };
  env.setHidden = (on) => {
    env.hidden = on === true;
    dispatch(doc, makeEvent('visibilitychange', { bubbles: false }));
  };
  env.pagehide = () => {
    env.hidden = true;
    dispatch(win, makeEvent('pagehide', { bubbles: false, persisted: false }));
  };
  env.blur = () => {
    env.focused = false;
    dispatch(win, makeEvent('blur', { bubbles: false }));
  };
  env.focus = () => {
    env.focused = true;
    dispatch(win, makeEvent('focus', { bubbles: false }));
  };
  /** A primary pointer press and release on an element (the screens decide on pointerup), then a click. */
  env.tap = (el) => {
    const p = { pointerId: 1, pointerType: 'touch', isPrimary: true, button: 0, buttons: 1, clientX: 10, clientY: 10 };
    dispatch(el, makeEvent('pointerdown', p));
    dispatch(el, makeEvent('pointerup', { ...p, buttons: 0 }));
    dispatch(el, makeEvent('click', { detail: 1, button: 0 }));
  };
  env.click = (el) => dispatch(el, makeEvent('click', { detail: 1, button: 0 }));
  /** Any other event, e.g. env.fire(env.window, 'storage', { key }) – another window saved. */
  env.fire = (target, type, props = {}) => dispatch(target, makeEvent(type, { bubbles: false, ...props }));
  env.key = (key, code = key) => dispatch(doc.activeElement || body, makeEvent('keydown', { key, code, repeat: false }));
  env.realDateNow = realDateNow;
  env.document = doc;
  env.window = win;
  return env;
}
