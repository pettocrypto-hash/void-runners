// The game's stylesheets as data for the UI tests (no browser): rules with their selectors,
// declarations, the @container / @media conditions around them and their source order; container
// queries evaluated for a screen size; specificity; and the declared value that wins for a property
// of a (tests/fake-dom.mjs) element – the cascade without layout. And (2.0.1) a little layout on top:
// one-line box widths in Android's fonts and the column sizing of a CSS grid.
//
//   const css = loadCss();                                  // style.css, ui.css, landscape.css
//   declared(css, el, 'height', { w: 640, h: 360 })         // → { value, rule } | null
//   declared(css, el, 'content', { w, h, pseudo: 'after' })
//   gridColumns(css, el, { w: 640, h: 360, sal: 48 })       // → { tracks, used, avail, items: [{ area, width, room }] }
import { readFileSync } from 'node:fs';
import { matchesSelector, parseComplex, splitList } from './fake-dom.mjs';

export const SHEETS = ['css/style.css', 'css/ui.css', 'css/landscape.css']; // index.html order

const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '');

function blockEnd(s, open) {
  let depth = 0;
  let quote = '';
  for (let i = open; i < s.length; i++) {
    const ch = s[i];
    if (quote) {
      if (ch === quote && s[i - 1] !== '\\') quote = '';
    } else if (ch === '"' || ch === "'") quote = ch;
    else if (ch === '{') depth++;
    else if (ch === '}' && --depth === 0) return i;
  }
  return s.length;
}

function parseDecls(body) {
  const out = [];
  for (const part of splitList(body, ';')) {
    const i = part.indexOf(':');
    if (i <= 0) continue;
    let value = part.slice(i + 1).trim();
    const important = /!important\s*$/.test(value);
    if (important) value = value.replace(/\s*!important\s*$/, '');
    out.push({ prop: part.slice(0, i).trim().toLowerCase(), value, important });
  }
  return out;
}

/** CSS text → rules [{ file, order, selector, selectors, decls, conds }] (@keyframes / @font-face skipped). */
export function parseCss(text, file = '', start = 0) {
  const rules = [];
  let order = start;
  const walk = (s, conds) => {
    let i = 0;
    while (i < s.length) {
      const open = s.indexOf('{', i);
      const semi = s.indexOf(';', i);
      if (open < 0) break;
      if (semi >= 0 && semi < open && s.slice(i, semi).trim().startsWith('@')) {
        i = semi + 1; // @import / @charset
        continue;
      }
      const prelude = s.slice(i, open).trim();
      const close = blockEnd(s, open);
      const body = s.slice(open + 1, close);
      if (prelude.startsWith('@')) {
        const m = /^@([-a-z]+)\s*([\s\S]*)$/i.exec(prelude);
        const kind = m ? m[1].toLowerCase() : '';
        if (kind === 'container' || kind === 'media' || kind === 'supports') walk(body, [...conds, { kind, text: m[2].trim() }]);
      } else if (prelude) {
        rules.push({ file, order: order++, selector: prelude, selectors: splitList(prelude), decls: parseDecls(body), conds });
      }
      i = close + 1;
    }
  };
  walk(stripComments(text), []);
  return rules;
}

export function loadCss(root = new URL('..', import.meta.url)) {
  const rules = [];
  for (const f of SHEETS) rules.push(...parseCss(readFileSync(new URL(f, root), 'utf8'), f, rules.length));
  return rules;
}

/**
 * One container / media condition for a screen (w × h CSS px; touch phone: no hover, a coarse
 * pointer – env.finePointer: a mouse; motion allowed; the orientation from w × h). Size features
 * combined with "and"; anything else is false.
 */
export function condHolds(c, env) {
  if (c.kind === 'supports') return true;
  const text = c.kind === 'container' ? c.text.replace(/^[a-z][-\w]*\s+(?=\()/i, '') : c.text;
  return text.split(/\s+and\s+/i).every((q) => {
    const m = /^\(\s*(min|max)-(width|height)\s*:\s*([\d.]+)px\s*\)$/i.exec(q.trim());
    if (m) {
      const v = m[2].toLowerCase() === 'width' ? env.w : env.h;
      return m[1].toLowerCase() === 'min' ? v >= Number(m[3]) : v <= Number(m[3]);
    }
    if (/^\(\s*prefers-reduced-motion\s*:\s*reduce\s*\)$/i.test(q.trim())) return !!env.reducedMotion;
    if (/^\(\s*hover\s*:\s*hover\s*\)$/i.test(q.trim()) || /^\(\s*pointer\s*:\s*fine\s*\)$/i.test(q.trim())) return !!env.finePointer;
    // 2.0.2: the rotate hint's queries (css/style.css) – portrait while the screen is at least as high as wide
    const o = /^\(\s*orientation\s*:\s*(portrait|landscape)\s*\)$/i.exec(q.trim());
    if (o) return (o[1].toLowerCase() === 'portrait') === (env.h >= env.w);
    if (/^\(\s*pointer\s*:\s*coarse\s*\)$/i.test(q.trim())) return !env.finePointer;
    return false;
  });
}

/** Specificity [ids, classes, types] of one complex selector. */
export function specificity(sel) {
  const { steps, pseudo } = parseComplex(sel);
  const sum = [0, 0, pseudo ? 1 : 0];
  const add = (s) => {
    sum[0] += s[0];
    sum[1] += s[1];
    sum[2] += s[2];
  };
  const max = (list) => splitList(list).map(specificity).reduce((a, b) => (cmp(a, b) >= 0 ? a : b), [0, 0, 0]);
  for (const st of steps) {
    for (const p of st.parts) {
      if (p.t === 'id') add([1, 0, 0]);
      else if (p.t === 'class' || p.t === 'attr') add([0, 1, 0]);
      else if (p.t === 'tag') add([0, 0, 1]);
      else if (p.t === 'pseudo') {
        if (p.v === 'where') continue;
        if (p.v === 'not' || p.v === 'is' || p.v === 'has') add(max(p.arg));
        else add([0, 1, 0]);
      }
    }
  }
  return sum;
}

export function cmp(a, b) {
  return a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
}

// shorthands a longhand may come from: [shorthand, value → longhand value]
const words = (v) => v.trim().split(/\s+(?![^(]*\))/); // spaces outside calc(…) / var(…)
const SIDES = (i) => (v) => {
  const p = words(v);
  const t = p[0];
  const r = p[1] ?? t;
  const b = p[2] ?? t;
  const l = p[3] ?? r;
  return [t, r, b, l][i];
};
const SHORT = {
  'row-gap': [['gap', (v) => words(v)[0]]],
  'column-gap': [['gap', (v) => words(v)[1] ?? words(v)[0]]],
  'margin-top': [['margin', SIDES(0)]],
  'margin-right': [['margin', SIDES(1)]],
  'margin-bottom': [['margin', SIDES(2)]],
  'margin-left': [['margin', SIDES(3)]],
  'padding-top': [['padding', SIDES(0)]],
  'padding-right': [['padding', SIDES(1)]],
  'padding-bottom': [['padding', SIDES(2)]],
  'padding-left': [['padding', SIDES(3)]],
  'overflow-x': [['overflow', (v) => v.trim().split(/\s+/)[0]]],
  'overflow-y': [['overflow', (v) => { const p = v.trim().split(/\s+/); return p[1] ?? p[0]; }]],
  'border-left-width': [['border', (v) => borderWidthOf(v)], ['border-left', (v) => borderWidthOf(v)], ['border-width', SIDES(3)]],
  'border-right-width': [['border', (v) => borderWidthOf(v)], ['border-right', (v) => borderWidthOf(v)], ['border-width', SIDES(1)]],
  // the font shorthand ("800 11px/1.2 var(--vr-font-head)", "inherit") sets size and weight too
  'font-size': [['font', (v) => (v.trim() === 'inherit' ? 'inherit' : (/(?:^|\s)(\d*\.?\d+(?:px|em|%))(?=\/|\s)/.exec(v) || [])[1] || v)]],
  'font-weight': [['font', (v) => (v.trim() === 'inherit' ? 'inherit' : (/(?:^|\s)(\d{3}|bold|bolder|lighter)(?=\s)/.exec(v) || [])[1] || 'normal')]],
};

/** The width part of a border shorthand ("1px solid …"); a border without a style is none: 0. */
function borderWidthOf(v) {
  const p = words(v);
  if (!p.some((x) => /^(solid|dashed|dotted|double|groove|ridge|inset|outset)$/.test(x))) return '0';
  return p.find((x) => /^(\d|\.\d)/.test(x) || /^(thin|medium|thick)$/.test(x)) ?? 'medium';
}

// The layout below asks the cascade thousands of times: per rules array, each property's selectors are
// indexed by a key their subject compound requires (a class, else the id, else the tag, else '*'), the
// way browsers hash their rules – a lookup only tries selectors that can match the element.
const INDEX = new WeakMap();

function subjectKey(sel) {
  const { steps } = parseComplex(sel);
  const parts = steps.length ? steps[steps.length - 1].parts : [];
  const cls = parts.find((p) => p.t === 'class');
  if (cls) return '.' + cls.v;
  const id = parts.find((p) => p.t === 'id');
  if (id) return '#' + id.v;
  const tag = parts.find((p) => p.t === 'tag' && p.v !== '*');
  return tag ? tag.v.toLowerCase() : '*';
}

function propIndex(rules) {
  let index = INDEX.get(rules);
  if (!index) {
    index = new Map(); // prop → key → [{ rule, selector, pseudo, spec }]
    for (const rule of rules) {
      const props = new Set(rule.decls.map((d) => d.prop));
      const sels = rule.selectors.map((selector) => ({ rule, selector, key: subjectKey(selector), pseudo: parseComplex(selector).pseudo, spec: specificity(selector) }));
      for (const prop of props) {
        if (!index.has(prop)) index.set(prop, new Map());
        const byKey = index.get(prop);
        for (const s of sels) {
          if (!byKey.has(s.key)) byKey.set(s.key, []);
          byKey.get(s.key).push(s);
        }
      }
    }
    INDEX.set(rules, index);
  }
  return index;
}

/** The selectors (with their rules) that declare one of names and could match el. */
function candidates(rules, el, names) {
  const index = propIndex(rules);
  const keys = ['*', String(el.localName || '').toLowerCase(), ...(el.classList ? [...el.classList].map((c) => '.' + c) : [])];
  if (el.id) keys.push('#' + el.id);
  const out = [];
  for (const [name] of names) {
    const byKey = index.get(name);
    if (!byKey) continue;
    for (const k of keys) for (const s of byKey.get(k) || []) out.push(s);
  }
  return out;
}

/**
 * The declaration that wins for `prop` on el (or its ::before / ::after with env.pseudo) on a w × h
 * screen: !important, then specificity, then source order – among the rules whose conditions hold
 * and one of whose selectors matches. Returns { value, rule, selector, specificity } or null.
 */
export function declared(rules, el, prop, env) {
  const pseudo = env.pseudo || '';
  const names = [[prop, (v) => v], ...(SHORT[prop] || [])];
  // per rule: its most specific selector that matches el
  const hits = new Map();
  for (const s of candidates(rules, el, names)) {
    if (s.pseudo !== pseudo) continue;
    const had = hits.get(s.rule);
    if (had && cmp(s.spec, had.spec) <= 0) continue;
    if (!s.rule.conds.every((c) => condHolds(c, env))) continue;
    if (!matchesSelector(el, s.selector, { dynamic: !!env.dynamic })) continue;
    hits.set(s.rule, s);
  }
  let best = null;
  for (const [rule, { spec, selector }] of hits) {
    for (const d of rule.decls) {
      const n = names.find(([name]) => name === d.prop);
      if (!n) continue;
      const cand = { value: n[1](d.value), important: d.important, specificity: spec, order: rule.order, rule, selector, prop: d.prop };
      if (!best || (cand.important !== best.important ? cand.important : cmp(cand.specificity, best.specificity) > 0 || (cmp(cand.specificity, best.specificity) === 0 && cand.order >= best.order))) best = cand;
    }
  }
  return best;
}

/** declared(…).value or undefined. */
export function valueOf(rules, el, prop, env) {
  const d = declared(rules, el, prop, env);
  return d ? d.value : undefined;
}

// --- a little layout (still no browser) ----------------------------------------------------------
//
// Android draws var(--vr-font) (system-ui) with Roboto and var(--vr-font-head) with Roboto Condensed
// (sans-serif-condensed) – wider than the desktop fonts the CSS was tuned with (Bahnschrift, Segoe
// UI). Every text here is measured with Roboto's advance widths – the first font itself, an upper
// bound for the condensed second – per character the widest of the weights a font-weight may get (up
// to 700: Regular, Medium, Bold; above: Bold, Black – 800 is drawn between them). Kerning is left out:
// digits have none, LV / HEAT / PORTAL / START tighten, "Portal" or "gesperrt" widen by ≈ 0.3 px –
// far inside what the condensed font saves. A row that fits here fits on the phone.
const ROBOTO_CHARS = '0123456789.,:/ ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÜabcdefghijklmnopqrstuvwxyzäöüß-–…';
// advance widths in font units (2048 per em), in ROBOTO_CHARS order (Roboto 2.137, Apache 2.0):
// 700 the widest of Regular / Medium / Bold, 900 the wider of Bold / Black
const ROBOTO_UNITS = {
  700:
    '1175 1175 1175 1175 1175 1175 1175 1175 1175 1175 595 500 578 844 510 1378 1307 1340 1343 1164 1132 1395 1460 597 1144 1300 1109 ' +
    '1794 1460 1414 1321 1414 1307 1259 1267 1348 1339 1817 1301 1266 1241 1378 1414 1348 1114 1153 1072 1156 1107 734 1169 1146 543 ' +
    '532 1094 543 1795 1147 1168 1153 1164 747 1057 692 1146 1035 1539 1042 1028 1042 1114 1168 1146 1292 794 1344 1515',
  900:
    '1186 1186 1186 1186 1186 1186 1186 1186 1186 1186 619 552 615 765 510 1395 1321 1344 1331 1152 1122 1396 1447 618 1151 1310 1110 ' +
    '1795 1446 1414 1333 1414 1336 1282 1291 1361 1353 1791 1307 1286 1249 1395 1414 1361 1098 1153 1068 1154 1115 742 1178 1156 563 ' +
    '553 1120 563 1773 1155 1158 1153 1157 776 1053 703 1155 1058 1505 1054 1061 1054 1098 1158 1155 1330 921 1294 1587',
};
const ROBOTO = Object.fromEntries(
  Object.entries(ROBOTO_UNITS).map(([w, s]) => {
    const u = s.split(' ').map(Number);
    if (u.length !== [...ROBOTO_CHARS].length) throw new Error(`ROBOTO_UNITS[${w}]: ${u.length} widths`);
    return [w, new Map([...ROBOTO_CHARS].map((c, i) => [c, u[i] / 2048]))];
  }),
);

/** Width (px) of one line of text in Roboto (see above); letter-spacing (px) follows every character, as Chrome draws it. */
export function textWidth(text, { size, weight = 400, spacing = 0 }) {
  const em = ROBOTO[weight > 700 ? 900 : 700];
  let w = 0;
  for (const ch of String(text)) {
    const a = em.get(ch);
    if (a === undefined) throw new Error(`textWidth: no Roboto metrics for "${ch}" (in "${text}")`);
    w += a * size + spacing;
  }
  return w;
}

const SAFE = { '--vr-sat': 'sat', '--vr-sar': 'sar', '--vr-sab': 'sab', '--vr-sal': 'sal' };
const BORDER_PX = { thin: 1, medium: 3, thick: 5 };

/** calc() terms joined by " + " / " - " (css wants the spaces) outside nested parentheses → [[sign, term]]. */
function calcTerms(s) {
  const out = [];
  let depth = 0;
  let start = 0;
  let sign = 1;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === '(') depth++;
    else if (ch === ')') depth--;
    else if (depth === 0 && (ch === '+' || ch === '-') && s[i - 1] === ' ' && s[i + 1] === ' ') {
      out.push([sign, s.slice(start, i).trim()]);
      sign = ch === '+' ? 1 : -1;
      start = i + 1;
    }
  }
  out.push([sign, s.slice(start).trim()]);
  return out;
}

/**
 * A css length in px: px, em (of font.size), ch (Roboto's "0"), vw / vh (env.w / env.h), thin / medium /
 * thick, calc(a ± b), min() / max(), the safe-area insets var(--vr-sal) … (env.sal, env.sar, env.sat,
 * env.sab; default 0). null for auto, none, normal and the content keywords; anything else throws.
 */
export function toPx(v, env, font = { size: 16, weight: 400 }) {
  if (v === undefined || v === null) return null;
  const s = String(v).trim();
  if (/^(auto|none|normal|min-content|max-content|fit-content)$/.test(s)) return null;
  if (s === '0') return 0;
  if (s in BORDER_PX) return BORDER_PX[s];
  let m = /^(-?\d*\.?\d+)(px|em|ch|vw|vh)$/.exec(s);
  if (m) {
    const n = Number(m[1]);
    if (m[2] === 'px') return n;
    if (m[2] === 'em') return n * font.size;
    if (m[2] === 'ch') return n * textWidth('0', { size: font.size, weight: font.weight });
    return (n * (m[2] === 'vw' ? env.w : env.h)) / 100;
  }
  m = /^var\(\s*(--[\w-]+)\s*(?:,[\s\S]*)?\)$/.exec(s);
  if (m && SAFE[m[1]]) return Number(env[SAFE[m[1]]]) || 0;
  m = /^(calc|min|max)\(([\s\S]*)\)$/.exec(s);
  if (m && m[1] === 'calc') return calcTerms(m[2]).reduce((sum, [sign, term]) => sum + sign * toPx(term, env, font), 0);
  if (m) {
    const args = splitList(m[2]).map((a) => toPx(a, env, font));
    return m[1] === 'min' ? Math.min(...args) : Math.max(...args);
  }
  throw new Error(`toPx: "${s}" is not modeled`);
}

const BLOCK_TAGS = new Set(['div', 'p', 'section', 'header', 'footer', 'nav', 'main', 'article', 'aside', 'ul', 'ol', 'li', 'h1', 'h2', 'h3', 'h4', 'form', 'html', 'body']);
const bolder = (w) => (w < 350 ? 400 : w < 550 ? 700 : w < 900 ? 900 : w);
const lighter = (w) => (w < 550 ? 100 : w < 750 ? 400 : 700);

function weightOf(v, parent) {
  if (v === 'normal') return 400;
  if (v === 'bold') return 700;
  if (v === 'bolder') return bolder(parent);
  if (v === 'lighter') return lighter(parent);
  if (/^\d+$/.test(v)) return Number(v);
  throw new Error(`font-weight "${v}" is not modeled`);
}

// One layout call: the cascade's values and the fonts of its elements, looked up once (the DOM does not
// change during a call). opts.cache (a Map the caller keeps while the DOM stays as it is) shares them
// between calls: they depend on the screen size the container queries see, not on the safe areas.
function layoutCtx(rules, env, cache) {
  if (!cache) return { rules, env, vals: new Map(), fonts: new Map() };
  const key = `${env.w}×${env.h}|${env.pseudo || ''}|${env.dynamic ? 1 : 0}|${env.reducedMotion ? 1 : 0}|${env.finePointer ? 1 : 0}`;
  let c = cache.get(key);
  if (!c) cache.set(key, (c = { vals: new Map(), fonts: new Map() }));
  return { rules, env, vals: c.vals, fonts: c.fonts };
}

function val(ctx, el, prop) {
  let m = ctx.vals.get(el);
  if (!m) ctx.vals.set(el, (m = new Map()));
  if (!m.has(prop)) m.set(prop, valueOf(ctx.rules, el, prop, ctx.env));
  return m.get(prop);
}

function fontIn(ctx, el) {
  let f = ctx.fonts.get(el);
  if (f) return f;
  const up = el.parentNode && el.parentNode.localName ? fontIn(ctx, el.parentNode) : { size: 16, weight: 400, spacing: 0, nowrap: false, upper: false };
  f = { ...up };
  const fs = val(ctx, el, 'font-size');
  if (fs !== undefined && fs !== 'inherit') {
    const px = /^(\d*\.?\d+)px$/.exec(fs);
    if (!px) throw new Error(`fontOf: font-size "${fs}" of <${el.localName} class="${el.className}"> is not modeled`);
    f.size = Number(px[1]);
  } else if (fs === undefined && el.localName === 'small') throw new Error(`fontOf: <small class="${el.className}"> without a font-size (the browser's "smaller") is not modeled`);
  const fw = val(ctx, el, 'font-weight');
  if (fw !== undefined && fw !== 'inherit') f.weight = weightOf(fw, up.weight);
  else if (fw === undefined && (el.localName === 'b' || el.localName === 'strong')) f.weight = bolder(up.weight);
  const ls = val(ctx, el, 'letter-spacing');
  if (ls !== undefined && ls !== 'inherit') f.spacing = toPx(ls, ctx.env, f) ?? 0;
  const ws = val(ctx, el, 'white-space');
  if (ws !== undefined && ws !== 'inherit') f.nowrap = /^(nowrap|pre)$/.test(ws);
  const tt = val(ctx, el, 'text-transform');
  if (tt !== undefined && tt !== 'inherit') f.upper = tt === 'uppercase';
  ctx.fonts.set(el, f);
  return f;
}

/**
 * The font of a box's text: size and weight (inherited; <b> / <strong> are bolder, as the browser's own
 * sheet has it), letter-spacing (inherited; em resolved where it is declared) and whether it stays on
 * one line (white-space), text-transform: uppercase. → { size, weight, spacing, nowrap, upper }
 */
export function fontOf(rules, el, env, { cache } = {}) {
  return fontIn(layoutCtx(rules, env, cache), el);
}

function displayOf(ctx, el) {
  return val(ctx, el, 'display') ?? (BLOCK_TAGS.has(el.localName) ? 'block' : 'inline');
}

/** The children that take part in el's layout: through display: contents, without display: none and absolute / fixed ones. */
function flowKids(ctx, el) {
  const out = [];
  for (const c of el.children) {
    const d = displayOf(ctx, c);
    if (d === 'none') continue;
    if (d === 'contents') out.push(...flowKids(ctx, c));
    else if (!/^(absolute|fixed)$/.test(val(ctx, c, 'position') || '')) out.push(c);
  }
  return out;
}

function lenIn(ctx, el, prop) {
  return toPx(val(ctx, el, prop), ctx.env, fontIn(ctx, el));
}

function marginX(ctx, el) {
  return (lenIn(ctx, el, 'margin-left') ?? 0) + (lenIn(ctx, el, 'margin-right') ?? 0);
}

function boxIn(ctx, el) {
  const len = (p) => lenIn(ctx, el, p) ?? 0;
  const edges = len('padding-left') + len('padding-right') + len('border-left-width') + len('border-right-width');
  const lower = lenIn(ctx, el, 'min-width'); // null: auto
  // a percentage width counts as auto for the box's own contributions (css-sizing: cyclic percentages)
  const width = /%\s*$/.test(val(ctx, el, 'width') || '') ? null : lenIn(ctx, el, 'width');
  if (width !== null) {
    const w = Math.max(width, lower ?? 0, edges);
    return { minimum: w, minContent: w, maxContent: w };
  }
  const kids = flowKids(ctx, el);
  const text = el.childNodes.filter((n) => n.nodeType === 3).map((n) => n.data).join('');
  const what = `<${el.localName} class="${el.className}">`;
  let content = 0;
  let least = null; // the min-content width where it is less (a flex row that wraps)
  if (kids.length) {
    if (text.trim()) throw new Error(`boxWidth: ${what} mixes text and boxes – not modeled`);
    const boxes = kids.map((k) => {
      const b = boxIn(ctx, k);
      const m = marginX(ctx, k);
      return { min: b.minContent + m, max: b.maxContent + m };
    });
    const display = displayOf(ctx, el);
    const flex = /^(inline-)?flex$/.test(display);
    if (flex && !/^column/.test(val(ctx, el, 'flex-direction') || 'row')) {
      const gaps = (lenIn(ctx, el, 'column-gap') ?? 0) * (boxes.length - 1);
      content = boxes.reduce((a, b) => a + b.max, 0) + gaps;
      least = /^wrap/.test(val(ctx, el, 'flex-wrap') || '') ? Math.max(...boxes.map((b) => b.min)) : boxes.reduce((a, b) => a + b.min, 0) + gaps;
    } else if (flex || boxes.length === 1) {
      content = Math.max(...boxes.map((b) => b.max));
      least = Math.max(...boxes.map((b) => b.min));
    } else throw new Error(`boxWidth: ${what} (${display}) with ${boxes.length} boxes – not modeled`);
  } else if (text) {
    const font = fontIn(ctx, el);
    if (/\s/.test(text.trim()) && !font.nowrap) throw new Error(`boxWidth: "${text}" in ${what} may wrap – not modeled`);
    content = textWidth(font.upper ? text.toUpperCase() : text, font);
  }
  const max = Math.max(content + edges, lower ?? 0);
  const min = Math.max((least ?? content) + edges, lower ?? 0);
  return { minimum: lower === null ? min : Math.max(lower, edges), minContent: min, maxContent: max };
}

/**
 * One box: its minimum contribution (min-width when set, else its content – css-grid §6.6) and its
 * min- / max-content width, border-box (the game's box-sizing everywhere), margins excluded. A definite
 * width wins (a percentage counts as auto); a flex row adds up its items and gaps (wrapping: its
 * min-content is the widest item), a flex column or a box with one child takes the widest; text stays
 * on one line, measured with textWidth (text-transform: uppercase applied). Anything else throws: not
 * modeled. → { minimum, minContent, maxContent }
 */
export function boxWidth(rules, el, env, { cache } = {}) {
  return boxIn(layoutCtx(rules, env, cache), el);
}

/** One track of grid-template-columns → { min, max }: px numbers, 'auto', 'min-content', 'max-content'; max also { fr }. */
export function parseTrack(track) {
  const one = (s, flexOk) => {
    const t = s.trim();
    if (/^(auto|min-content|max-content)$/.test(t)) return t;
    const fr = /^(\d*\.?\d+)fr$/.exec(t);
    if (fr && flexOk) return { fr: Number(fr[1]) };
    if (t === '0') return 0;
    const px = /^(\d*\.?\d+)px$/.exec(t);
    if (px) return Number(px[1]);
    throw new Error(`parseTrack: "${track}" is not modeled`);
  };
  const m = /^minmax\(([\s\S]*)\)$/.exec(track.trim());
  if (m) {
    const [a, b] = splitList(m[1]);
    return { min: one(a, false), max: one(b, true) };
  }
  const x = one(track, true);
  return typeof x === 'object' ? { min: 'auto', max: x } : { min: x, max: x };
}

/**
 * CSS grid track sizing of one axis (css-grid-1 §11.4–11.8). defs from parseTrack; items { col, span,
 * minimum, minContent, maxContent } (outer sizes); avail: the content box; gap: the gutter. An item
 * spanning several tracks widens the flexible ones among them (§11.5 step 4); one that spans no
 * flexible track must already fit (step 3 is left out), else this throws. → { base, growth } after
 * the intrinsic sizes (§11.5), size: the used track sizes.
 */
export function sizeTracks(defs, items, avail, gap) {
  const n = defs.length;
  const space = avail - gap * Math.max(0, n - 1);
  const total = (a) => a.reduce((x, y) => x + y, 0);
  const flex = defs.map((d) => (typeof d.max === 'object' ? d.max.fr : 0));
  const span = (it) => it.span || 1;
  const cols = (it) => Array.from({ length: span(it) }, (_, k) => it.col + k);
  const across = (a, it) => total(cols(it).map((i) => a[i])) + gap * (span(it) - 1);
  const crossesFlex = (it) => cols(it).some((i) => flex[i] > 0);
  // §11.4: fixed functions start the track, intrinsic ones start at 0 / an infinite limit
  const base = defs.map((d) => (typeof d.min === 'number' ? d.min : 0));
  const growth = defs.map((d, i) => (typeof d.max === 'number' ? Math.max(d.max, base[i]) : Infinity));
  // §11.5 step 2: the single-track items of the tracks that are not flexible
  for (let i = 0; i < n; i++) {
    if (flex[i] > 0) continue;
    const its = items.filter((it) => span(it) === 1 && it.col === i);
    if (!its.length) continue;
    const top = (k) => Math.max(0, ...its.map((it) => it[k]));
    const d = defs[i];
    if (d.min === 'auto') base[i] = top('minimum');
    else if (d.min === 'min-content') base[i] = top('minContent');
    else if (d.min === 'max-content') base[i] = top('maxContent');
    if (d.max === 'min-content') growth[i] = top('minContent');
    else if (d.max === 'max-content' || d.max === 'auto') growth[i] = top('maxContent');
    if (growth[i] < base[i]) growth[i] = base[i];
  }
  // step 3 – items spanning several tracks, none of them flexible – is left out: they must fit already
  for (const it of items) {
    if (span(it) === 1 || crossesFlex(it)) continue;
    if (it.minContent > across(base, it) + 1e-6 || it.maxContent > across(growth, it) + 1e-6) {
      throw new Error(`sizeTracks: an item across tracks ${it.col}–${it.col + span(it) - 1} would widen them (${it.maxContent.toFixed(1)} px) – not modeled`);
    }
  }
  // step 4: the items in or across a flexible track, all at once – only the flexible tracks' base sizes
  // grow (by their fr), for the minimum, then the min-content, then the max-content contributions
  const subSteps = [
    ['minimum', (d) => typeof d.min === 'string'],
    ['minContent', (d) => d.min === 'min-content' || d.min === 'max-content'],
    ['maxContent', (d) => d.min === 'max-content'],
  ];
  for (const [key, affects] of subSteps) {
    const planned = new Array(n).fill(0);
    for (const it of items.filter(crossesFlex)) {
      const aff = cols(it).filter((i) => flex[i] > 0 && affects(defs[i]));
      const extra = it[key] - across(base, it);
      if (!aff.length || extra <= 0) continue;
      const fsum = total(aff.map((i) => flex[i]));
      for (const i of aff) planned[i] = Math.max(planned[i], fsum >= 1 ? (extra * flex[i]) / fsum : extra * flex[i] + (extra * (1 - fsum)) / aff.length);
    }
    for (let i = 0; i < n; i++) base[i] += planned[i];
  }
  for (let i = 0; i < n; i++) if (!Number.isFinite(growth[i])) growth[i] = base[i]; // step 5: empty and flexible tracks
  const size = base.slice();
  // §11.6 maximize: the free space in equal shares to the tracks below their growth limit
  let free = space - total(size);
  const open = size.map((s, i) => s < growth[i] - 1e-9);
  while (free > 1e-9 && open.some(Boolean)) {
    const share = free / open.filter(Boolean).length;
    for (let i = 0; i < n; i++) {
      if (!open[i]) continue;
      const add = Math.min(share, growth[i] - size[i]);
      size[i] += add;
      free -= add;
      if (size[i] >= growth[i] - 1e-9) open[i] = false;
    }
  }
  // §11.7 flexible tracks: the size of an fr (no free space: they keep their base size)
  if (free > 1e-9 && flex.some((f) => f > 0)) {
    const inflexible = flex.map((f) => f === 0);
    let fr = 0;
    for (;;) {
      const leftover = space - total(size.filter((_, i) => inflexible[i]));
      fr = leftover / Math.max(1, total(flex.filter((_, i) => !inflexible[i])));
      const tooSmall = flex.map((f, i) => !inflexible[i] && fr * f < size[i]);
      if (!tooSmall.some(Boolean)) break;
      tooSmall.forEach((t, i) => (inflexible[i] = inflexible[i] || t));
    }
    for (let i = 0; i < n; i++) if (flex[i] > 0 && fr * flex[i] > size[i]) size[i] = fr * flex[i];
    free = space - total(size);
  }
  // §11.8 justify-content normal: what is still free goes to the auto tracks
  const autos = defs.map((d) => d.max === 'auto');
  if (free > 1e-9 && autos.some(Boolean)) {
    const share = free / autos.filter(Boolean).length;
    for (let i = 0; i < n; i++) if (autos[i]) size[i] += share;
  }
  return { base, growth, size };
}

/**
 * A grid's columns as CSS grid track sizing gives them: template, column-gap and padding from the
 * cascade, the items (through display: contents) placed by grid-area in grid-template-areas, their
 * widths from boxWidth, sized by sizeTracks. The grid is opts.width wide (default env.w: a box across
 * the whole screen); opts.cache: see layoutCtx. → { defs, tracks, gap, avail, used,
 * items: [{ el, area, col, span, width, room }] } – width: the item's outer max-content width, room:
 * its tracks and gaps.
 */
export function gridColumns(rules, grid, env, { width = env.w, cache } = {}) {
  const ctx = layoutCtx(rules, env, cache);
  const len = (p) => lenIn(ctx, grid, p) ?? 0;
  const defs = String(val(ctx, grid, 'grid-template-columns') || '')
    .trim()
    .split(/\s+(?![^(]*\))/)
    .map(parseTrack);
  const rows = [...String(val(ctx, grid, 'grid-template-areas') || '').matchAll(/'([^']*)'|"([^"]*)"/g)].map((m) => (m[1] ?? m[2]).trim().split(/\s+/));
  const gap = len('column-gap');
  const avail = width - len('padding-left') - len('padding-right') - len('border-left-width') - len('border-right-width');
  const items = flowKids(ctx, grid).map((el) => {
    const area = val(ctx, el, 'grid-area');
    const cols = [];
    for (const r of rows) r.forEach((name, i) => name === area && cols.push(i));
    if (!cols.length) throw new Error(`gridColumns: <${el.localName} class="${el.className}"> is in no area of the grid (${area})`);
    const col = Math.min(...cols);
    const b = boxIn(ctx, el);
    const m = marginX(ctx, el);
    return { el, area, col, span: Math.max(...cols) - col + 1, minimum: b.minimum + m, minContent: b.minContent + m, maxContent: b.maxContent + m, width: b.maxContent + m };
  });
  const { size } = sizeTracks(defs, items, avail, gap);
  for (const it of items) it.room = size.slice(it.col, it.col + it.span).reduce((x, y) => x + y, 0) + gap * (it.span - 1);
  return { defs, tracks: size, gap, avail, used: size.reduce((x, y) => x + y, 0) + gap * Math.max(0, size.length - 1), items };
}
