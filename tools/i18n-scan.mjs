// Language check for VOID RUNNERS 2.0 (German / English, src/core/i18n.js):
//
//   node tools/i18n-scan.mjs [files…]        default: every source file that shows text
//
// Lists per file (1) string literals that look like display text but skip t() and (2) t() keys the
// English dictionary (src/i18n/en.js) lacks. Exit code 1 when (2) finds anything. The lexer knows
// strings, template literals (nested ${…}), comments and regex literals – enough for this code base.
// tests/i18n.test.mjs uses lex() / tKeys() / unwrapped() with a stricter German filter.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));

const REGEX_BEFORE = new Set(['', '(', ',', '=', ':', '[', '!', '&', '|', '?', '{', '}', ';', '+', '-', '*', '%', '<', '>', '~', '^']);
const REGEX_KEYWORDS = new Set(['return', 'typeof', 'case', 'do', 'else', 'in', 'of', 'new', 'delete', 'void', 'throw', 'yield', 'await', 'instanceof']);

/**
 * Tokens of interest: { kind: 'str' | 'tpl', text, start, line }. A template's text is its static
 * parts joined by '{}' (the ${…} expressions are lexed as code, their strings come out on their own).
 */
export function lex(src) {
  const out = [];
  const n = src.length;
  let i = 0;
  let line = 1;
  let last = ''; // last significant token: a punctuator, 'id', 'num', 'str', ')' or ']'
  let lastWord = '';
  const stack = []; // open templates: { tok, depth }
  const lineAt = () => line;

  function scanTemplate(tok) {
    // after the opening ` (or after the } that closed a ${…}); returns when the template ends or a ${ opens
    while (i < n) {
      const c = src[i];
      if (c === '\\') {
        tok.text += src[i + 1] || '';
        i += 2;
        continue;
      }
      if (c === '`') {
        i++;
        last = 'str';
        return false;
      }
      if (c === '$' && src[i + 1] === '{') {
        i += 2;
        tok.text += '{}';
        stack.push({ tok, depth: 0 });
        last = '{';
        return true;
      }
      if (c === '\n') line++;
      tok.text += c;
      i++;
    }
    return false;
  }

  while (i < n) {
    const c = src[i];
    if (c === '\n') {
      line++;
      i++;
      continue;
    }
    if (c === ' ' || c === '\t' || c === '\r') {
      i++;
      continue;
    }
    if (c === '/' && src[i + 1] === '/') {
      while (i < n && src[i] !== '\n') i++;
      continue;
    }
    if (c === '/' && src[i + 1] === '*') {
      const end = src.indexOf('*/', i + 2);
      const stop = end < 0 ? n : end + 2;
      for (let k = i; k < stop; k++) if (src[k] === '\n') line++;
      i = stop;
      continue;
    }
    if (c === "'" || c === '"') {
      const start = i;
      const ln = lineAt();
      let text = '';
      i++;
      while (i < n && src[i] !== c) {
        if (src[i] === '\\') {
          const e = src[i + 1];
          text += e === 'n' ? '\n' : e === 't' ? '\t' : e;
          i += 2;
          continue;
        }
        if (src[i] === '\n') break; // broken string: stop at the line end
        text += src[i];
        i++;
      }
      i++;
      out.push({ kind: 'str', text, start, line: ln });
      last = 'str';
      continue;
    }
    if (c === '`') {
      const tok = { kind: 'tpl', text: '', start: i, line: lineAt() };
      out.push(tok);
      i++;
      scanTemplate(tok);
      continue;
    }
    if (c === '{') {
      if (stack.length) stack[stack.length - 1].depth++;
      last = '{';
      i++;
      continue;
    }
    if (c === '}') {
      if (stack.length) {
        const top = stack[stack.length - 1];
        if (top.depth === 0) {
          stack.pop();
          i++;
          scanTemplate(top.tok);
          continue;
        }
        top.depth--;
      }
      last = '}';
      i++;
      continue;
    }
    if (c === '/') {
      const regexOk = REGEX_BEFORE.has(last) || (last === 'id' && REGEX_KEYWORDS.has(lastWord));
      if (regexOk) {
        i++;
        let inClass = false;
        while (i < n) {
          const r = src[i];
          if (r === '\\') {
            i += 2;
            continue;
          }
          if (r === '\n') break;
          if (r === '[') inClass = true;
          else if (r === ']') inClass = false;
          else if (r === '/' && !inClass) {
            i++;
            break;
          }
          i++;
        }
        while (i < n && /[a-z]/i.test(src[i])) i++; // flags
        last = 'str';
        continue;
      }
      last = '/';
      i++;
      continue;
    }
    if (/[A-Za-z_$À-ɏ]/.test(c)) {
      let j = i + 1;
      while (j < n && /[\w$À-ɏ]/.test(src[j])) j++;
      lastWord = src.slice(i, j);
      last = 'id';
      i = j;
      continue;
    }
    if (/[0-9]/.test(c)) {
      let j = i + 1;
      while (j < n && /[\w.]/.test(src[j])) j++;
      last = 'num';
      i = j;
      continue;
    }
    last = c === ')' || c === ']' ? c : c;
    i++;
  }
  return out;
}

/** True when the token is the first argument of t( – `t('…'` / `t(\`…\`` (t a standalone name). */
export function isWrapped(src, tok) {
  const before = src.slice(Math.max(0, tok.start - 40), tok.start);
  return /(^|[^\w$.])t\(\s*$/.test(before);
}

/** The string keys passed to t() in `src` (plain strings and templates without ${…}). */
export function tKeys(src) {
  const keys = [];
  for (const tok of lex(src)) {
    if (!isWrapped(src, tok)) continue;
    if (tok.kind === 'tpl' && tok.text.includes('{}')) keys.push({ key: null, line: tok.line, bad: 'template with ${} as a key – use t(\'… {0} …\', value)' });
    else keys.push({ key: tok.text, line: tok.line });
  }
  return keys;
}

// calls whose string arguments are never shown to the player
const CODE_CALL = /(console\.\w+|\bwarn|reportError|Error|\bsafe|metaCall|metaFn|metaCallFn|logAd|\.note|\.set|setItem|getItem|removeItem|querySelector(All)?|closest|matches|addEventListener|removeEventListener|classList\.\w+|setAttribute|getAttribute|removeAttribute|hasAttribute|toggleAttribute|\bimport|\brequire|\bh|\bicon|dispatchEvent|Event|postMessage|nativeCall|audioCall|playUiSound|loadModule|warnModule|fetch|media|onMediaChange|setProperty|getPropertyValue|createElement|startsWith|endsWith|includes|indexOf|split|replace|test|match|hasIcon|showHint|toast\.kind)\s*\([^()]*$/;

/** Does `text` look like something shown to the player (not an id, class list, selector, path)? */
export function looksLikeText(text) {
  const plain = text
    .replace(/\{\}/g, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&[a-z]+;/g, ' ')
    .trim();
  if (!/[A-Za-zÄÖÜäöüß]{2,}/.test(plain)) return false;
  if (/^(vr-|is-|has-|data-|aria-|#|\.|\[|\/|\.\/|https?:|mailto:|tel:)/.test(plain)) return false;
  if (/^[a-z][\w-]*(\s+[a-z][\w-]*)*$/.test(plain) && !/[äöüß]/.test(plain) && !/\s/.test(plain)) return false; // one lowercase id / key
  if (/^([a-z][\w-]*\s+)*(vr|is|has)-[\w-]+(\s+[\w-]+)*$/.test(plain)) return false; // class lists
  const umlaut = /[ÄÖÜäöüß]/.test(plain);
  const words = /[A-Za-zÄÖÜäöüß]{2,}\s+[A-Za-zÄÖÜäöüß]{2,}/.test(plain);
  const cap = /^[A-ZÄÖÜ][a-zäöüß]{2,}/.test(plain);
  const upper = /^[A-ZÄÖÜ][A-ZÄÖÜ-]{2,}/.test(plain);
  return umlaut || words || cap || upper;
}

/** Display-looking literals of `src` that skip t() (string arguments of code calls left out). */
export function unwrapped(src) {
  const out = [];
  for (const tok of lex(src)) {
    if (isWrapped(src, tok)) continue;
    if (!looksLikeText(tok.text)) continue;
    const before = src.slice(Math.max(0, tok.start - 200), tok.start);
    if (CODE_CALL.test(before)) continue;
    if (/(^|[\s,{])['"]?[\w$]+['"]?\s*:\s*$/.test(before) && /^[\w-]+$/.test(tok.text)) continue; // object values that are ids
    if (/\bfrom\s*$|\bimport\s*$/.test(before)) continue;
    out.push(tok);
  }
  return out;
}

const SKIP_DIRS = new Set(['i18n', 'debug']);
/** Every source file that can show text (src/**, minus the dictionaries and the dev-only debug panel). */
export function sourceFiles() {
  const list = [];
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) {
        if (!SKIP_DIRS.has(name)) walk(p);
      } else if (/\.js$/.test(name)) list.push(p);
    }
  };
  walk(join(ROOT, 'src'));
  return list;
}

async function main() {
  const args = process.argv.slice(2);
  const files = args.length ? args.map((f) => resolve(f)) : sourceFiles();
  const EN = (await import(pathToFileURL(join(ROOT, 'src/i18n/en.js')).href)).default;
  let missing = 0;
  let loose = 0;
  for (const f of files) {
    const src = readFileSync(f, 'utf8');
    const rel = relative(ROOT, f).replace(/\\/g, '/');
    const lines = [];
    for (const k of tKeys(src)) {
      if (k.bad) {
        lines.push(`  ${k.line}: KEY  ${k.bad}`);
        missing++;
      } else if (!Object.prototype.hasOwnProperty.call(EN, k.key)) {
        lines.push(`  ${k.line}: MISSING EN  ${JSON.stringify(k.key)}`);
        missing++;
      }
    }
    for (const tok of unwrapped(src)) {
      lines.push(`  ${tok.line}: no t()  ${JSON.stringify(tok.text.length > 110 ? tok.text.slice(0, 110) + '…' : tok.text)}`);
      loose++;
    }
    if (lines.length) console.log(rel + '\n' + lines.join('\n'));
  }
  console.log(`\n${missing} t() keys without English, ${loose} display-looking literals without t() (check each: ids and code strings are fine)`);
  process.exitCode = missing > 0 ? 1 : 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
