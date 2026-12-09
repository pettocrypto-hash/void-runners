// 2.0 languages (user request 02.12.2026): German and English (src/core/i18n.js). The English dictionary
// is complete for every t() key, keeps every placeholder, has no German left, the parts agree; no German
// display text skips t(); and a run of the meta layer in English shows no German word.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { LANG, NUM, t } from '../src/core/i18n.js';
import EN from '../src/i18n/en.js';
import { lex, sourceFiles, tKeys, unwrapped } from '../tools/i18n-scan.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const PARTS = ['config', 'core', 'meta', 'screens-a', 'screens-b'];

// shown on purpose in both languages (the language row) or never translated (names)
const KEEP = new Set(['Sprache · Language', 'Deutsch', 'English']);

const placeholders = (s) => (String(s).match(/\{[^{}]*\}/g) || []).sort();
const words = (s) => String(s).toLowerCase().match(/[a-zäöüß]{4,}/g) || [];

/** German-only words: in the German keys but in no English text (the English and the names drop out). */
function germanLexicon() {
  const en = new Set();
  for (const v of Object.values(EN)) for (const w of words(v)) en.add(w);
  const de = new Set();
  for (const k of Object.keys(EN)) for (const w of words(k)) if (!en.has(w)) de.add(w);
  return de;
}
const STOP = /(^|[^A-Za-zÄÖÜäöüß])(der|das|und|oder|mit|für|nicht|ist|du|dich|dir|dein|deine|deinen|deiner|eine|einen|einem|einer|im|zum|zur|vom|auf|bei|noch|kein|keine|nach|wird|werden|bis|aus|alle|jetzt|hier|mehr|nur|schon|wenn|dann|über|wieder)(?=$|[^A-Za-zÄÖÜäöüß])/i;
const looksGerman = (s, lex) => /[ÄÖÜäöüß]/.test(s) || STOP.test(s) || words(s).some((w) => lex.has(w));

test('i18n: German outside a browser – t() returns the German text, NUM is German', () => {
  assert.equal(LANG, 'de');
  assert.equal(t('NOCHMAL'), 'NOCHMAL');
  assert.equal(t('Stufe {0} von {1}', 3, 30), 'Stufe 3 von 30');
  assert.equal(t('Hallo {0} {1}', 'x'), 'Hallo x ', 'a missing argument is empty');
  assert.equal(t('Hallo {0}'), 'Hallo {0}', 'without arguments the text stays as it is ({n} of the mission texts)');
  assert.deepEqual([NUM.thousands, NUM.decimal, NUM.pct], ['.', ',', ' %']);
});

test('i18n: the dictionary parts – strings only, no German left, placeholders kept, shared keys agree', async () => {
  const seen = new Map();
  let total = 0;
  for (const part of PARTS) {
    const d = (await import(`../src/i18n/en-${part}.js`)).default;
    assert.equal(Object.getPrototypeOf(d), Object.prototype, part);
    for (const [k, v] of Object.entries(d)) {
      total++;
      assert.equal(typeof v, 'string', `${part}: ${k}`);
      assert.ok(v.trim().length > 0 || k.trim().length === 0, `${part}: empty translation of ${JSON.stringify(k)}`);
      assert.deepEqual(placeholders(v), placeholders(k), `${part}: placeholders of ${JSON.stringify(k)} → ${JSON.stringify(v)}`);
      assert.ok(!/[ÄÖÜäöüß]/.test(v), `${part}: German left in ${JSON.stringify(v)}`);
      if (seen.has(k)) assert.equal(v, seen.get(k).v, `${JSON.stringify(k)}: ${seen.get(k).part} and ${part} disagree`);
      else seen.set(k, { v, part });
    }
  }
  assert.equal(Object.keys(EN).length, seen.size);
  assert.ok(total > 0);
});

test('2.2.1: no dictionary part names a key twice – an object literal keeps only the last one, silently', async () => {
  // until 2.2.0 en-config.js had 'Großmeister' twice ('Grand Master' for the skin, 'Grandmaster' for the title);
  // the second won. Read from the source: the imported object cannot show a duplicate.
  const KEY = /^\s*('(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|[A-Za-z_$][\w$]*)\s*:/;
  for (const part of PARTS) {
    const src = readFileSync(`${ROOT}src/i18n/en-${part}.js`, 'utf8');
    const seen = new Map();
    const dup = [];
    src.split('\n').forEach((line, i) => {
      const m = KEY.exec(line);
      if (!m) return;
      const key = /^['"]/.test(m[1]) ? Function(`"use strict"; return (${m[1]});`)() : m[1];
      if (seen.has(key)) dup.push(`${JSON.stringify(key)} on lines ${seen.get(key)} and ${i + 1}`);
      else seen.set(key, i + 1);
    });
    assert.deepEqual(dup, [], `en-${part}.js: a key twice`);
    // the scan sees every key of the part (or the check above would prove nothing)
    const d = (await import(`../src/i18n/en-${part}.js`)).default;
    assert.equal(seen.size, Object.keys(d).length, `en-${part}.js: keys found in the source`);
  }
});

test('i18n: every t() key in the game has its English text; no template with ${} as a key', () => {
  const missing = [];
  for (const f of sourceFiles()) {
    const src = readFileSync(f, 'utf8');
    for (const k of tKeys(src)) {
      if (k.bad) missing.push(`${f.slice(ROOT.length)}:${k.line} ${k.bad}`);
      else if (!Object.prototype.hasOwnProperty.call(EN, k.key)) missing.push(`${f.slice(ROOT.length)}:${k.line} ${JSON.stringify(k.key)}`);
    }
  }
  assert.deepEqual(missing, []);
});

test('i18n: no German display text skips t()', () => {
  const lexicon = germanLexicon();
  const loose = [];
  for (const f of sourceFiles()) {
    const src = readFileSync(f, 'utf8');
    for (const tok of unwrapped(src)) {
      const plain = tok.text.replace(/\{\}/g, ' ').replace(/<[^>]*>/g, ' ').replace(/&[a-z]+;/g, ' ').trim();
      if (KEEP.has(plain)) continue;
      if (looksGerman(plain, lexicon)) loose.push(`${f.slice(ROOT.length)}:${tok.line} ${JSON.stringify(plain.slice(0, 90))}`);
    }
  }
  assert.deepEqual(loose, []);
});

test('i18n: the lexer finds strings, templates and their ${} parts, never regex literals', () => {
  const src = "const a = 'eins'; const r = /a'b/g; const b = `zwei ${t('drei')} vier`; x = 4 / 2; // 'kommentar'";
  const toks = lex(src).map((x) => x.text);
  assert.deepEqual(toks, ['eins', 'zwei {} vier', 'drei']);
});

/** Runs `code` as an ES module in a child node with VR_LANG=en; returns its JSON output. */
function inEnglish(code) {
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', code], { cwd: ROOT, env: { ...process.env, VR_LANG: 'en' }, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
}

test('i18n: English – numbers, countdowns and t() in a child process', () => {
  const out = inEnglish(`
    import { LANG, t, NUM } from './src/core/i18n.js';
    import { fmtInt, fmtDec } from './src/ui/dom.js';
    import { fmtNum, fmtPct } from './src/meta/views.js';
    import { formatCountdown } from './src/core/time.js';
    console.log(JSON.stringify({ LANG, NUM, int: fmtInt(1234567), dec: fmtDec(1.5), num: fmtNum(1234.5), pct: fmtPct(0.16), cd: formatCountdown(3 * 86400000), again: t('NOCHMAL') }));
  `);
  assert.equal(out.LANG, 'en');
  assert.deepEqual([out.int, out.dec, out.num, out.pct], ['1,234,567', '1.5', '1,234.5', '16%']);
  assert.match(out.cd, /^3 days?$/);
  assert.equal(out.again, EN.NOCHMAL || 'NOCHMAL');
});

test('i18n: English – the meta layer shows no German word (menu, shop, results, collection, missions, achievements)', () => {
  const lexicon = [...germanLexicon()];
  const out = inEnglish(`
    import { readFileSync } from 'node:fs';
    import { CONFIG } from './src/config.js';
    import * as V from './src/meta/views.js';
    import { normalizeProfile } from './src/meta/profile.js';
    import { applyRunResult } from './src/meta/progression.js';
    const fx = JSON.parse(readFileSync('tests/fixtures/saves/late.json', 'utf8'));
    const NOW = Date.UTC(2026, 11, 3, 12);
    const p = normalizeProfile(JSON.parse(fx.storage['voidrunners.save']), { now: NOW });
    const texts = [];
    const walk = (o, path) => {
      if (typeof o === 'string') texts.push([path, o]);
      else if (Array.isArray(o)) o.forEach((x, i) => walk(x, path + '[' + i + ']'));
      else if (o && typeof o === 'object') for (const k of Object.keys(o)) if (!/^(id|key|icon|color|trail|aura|sparks|fx|source|type|kind|stat|product|runId|board|tab|skin|zoneId|characterId|ref|cls|style)$/.test(k)) walk(o[k], path + '.' + k);
    };
    const call = (name, ...a) => { if (typeof V[name] === 'function') { try { walk(V[name](...a), name); } catch (e) { texts.push([name, 'THROWS ' + e.message]); } } };
    call('menuModel', p, NOW);
    call('shopModel', p, null, NOW);
    call('masteryModel', p); // 2.1: the mastery window (runners, weapons, ladders, goals)
    for (const n of ['dailyModel', 'missionsModel', 'loginModel', 'passModel', 'achievementsModel', 'collectionModel']) call(n, p, NOW);
    const r = applyRunResult(p, { runId: 'x1', outcome: 'dead', retention: 0.5, credits: 900, time: 400, kills: 2000, level: 30, zoneIndex: 2, characterId: 'krait', heat: 6, daily: false, bossKilled: true }, { now: NOW });
    walk(r, 'reward');
    call('masteryRunModel', r.mastery); // 2.1: the results row MEISTERSCHAFT
    // 2.2 relics: the picker (drawback, advantage, lock, goal, title, the two rules lines) and the results mark
    call('relicsModel', p);
    call('relicMarkModel', { runId: 'x2', outcome: 'dead', relic: 'glass' });
    walk(CONFIG.relics.order.map((id) => [CONFIG.relics[id].name, CONFIG.relics[id].bad, CONFIG.relics[id].good]), 'relics');
    walk(CONFIG.zones.map((z) => z.name), 'zones');
    walk(Object.values(CONFIG.shop.upgrades).map((u) => [u.name, u.desc]), 'upgrades');
    walk(Object.values(CONFIG.cosmetics.skins).map((s) => [s.name, s.desc]), 'skins');
    console.log(JSON.stringify(texts));
  `);
  assert.deepEqual(out.filter(([, s]) => s.startsWith('THROWS ')), [], 'every view model builds in English');
  assert.ok(out.length > 200, `${out.length} texts checked`);
  const lex = new Set(lexicon);
  const german = out.filter(([, s]) => /[ÄÖÜäöüß]/.test(s) || STOP.test(s) || words(s).some((w) => lex.has(w)));
  assert.deepEqual(german, []);
});
