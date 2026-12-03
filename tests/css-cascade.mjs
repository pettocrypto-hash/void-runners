// The game's stylesheets as data for the UI tests (no browser): rules with their selectors,
// declarations, the @container / @media conditions around them and their source order; container
// queries evaluated for a screen size; specificity; and the declared value that wins for a property
// of a (tests/fake-dom.mjs) element – the cascade without layout.
//
//   const css = loadCss();                                  // style.css, ui.css, landscape.css
//   declared(css, el, 'height', { w: 640, h: 360 })         // → { value, rule } | null
//   declared(css, el, 'content', { w, h, pseudo: 'after' })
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
 * One container / media condition for a screen (w × h CSS px; touch phone: no hover, no fine
 * pointer; motion allowed). Size features combined with "and"; anything else is false.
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
};

/**
 * The declaration that wins for `prop` on el (or its ::before / ::after with env.pseudo) on a w × h
 * screen: !important, then specificity, then source order – among the rules whose conditions hold
 * and one of whose selectors matches. Returns { value, rule, selector, specificity } or null.
 */
export function declared(rules, el, prop, env) {
  const pseudo = env.pseudo || '';
  const names = [[prop, (v) => v], ...(SHORT[prop] || [])];
  let best = null;
  for (const rule of rules) {
    if (!rule.conds.every((c) => condHolds(c, env))) continue;
    let spec = null;
    let selector = '';
    for (const s of rule.selectors) {
      if (parseComplex(s).pseudo !== pseudo) continue;
      if (!matchesSelector(el, s, { dynamic: !!env.dynamic })) continue;
      const sp = specificity(s);
      if (!spec || cmp(sp, spec) > 0) {
        spec = sp;
        selector = s;
      }
    }
    if (!spec) continue;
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
