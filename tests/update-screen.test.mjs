// 2.2 review (PLAN-2.2.md E, QA findings 1 and 3): the update prompt's own states – src/ui/screens/update.js
// in the small DOM of tests/fake-dom.mjs. SPÄTER, Back and Escape close a dismissible prompt also while
// JETZT still waits for Play, whose late answer then changes nothing (before, the menu stayed blocked
// until the app restarted when Play never answered); a forced prompt keeps Back and Escape; a refresh in
// place (it turned forced, or dismissible offline) keeps a JETZT that waits – no second Google flow, its
// answer still arrives; a close from outside lets a late answer go, so it never closes the next showing;
// while JETZT waits only JETZT looks dimmed.
// The prompt in the running game: tests/app-flow.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createDocument, fakeEvent, installDom } from './fake-dom.mjs';

let clock = 1000; // the tap guard of the screens reads performance.now() (src/ui/dom.js now)
Object.defineProperty(globalThis, 'performance', { configurable: true, writable: true, value: { now: () => clock } });
const dom = installDom();
const { createUI } = await import('../src/ui/ui.js');
const { CONFIG } = await import('../src/config.js');

const MODEL = { version: '2.3.0', current: '2.2.0', forced: false };
const FORCED = { ...MODEL, forced: true };

/** A page with the game's UI; prompt() shows the update prompt with recorded handlers and a JETZT answer we hold. */
function page() {
  const doc = createDocument();
  globalThis.document = doc;
  const app = doc.createElement('div');
  app.id = 'app';
  doc.body.appendChild(app);
  const root = doc.createElement('div');
  root.id = 'ui';
  app.appendChild(root);
  const ui = createUI(root, { config: CONFIG, onSfx: () => {} });
  const calls = { update: 0, later: 0, close: 0 };
  const answers = []; // resolve functions of the JETZT answers, in order
  const handlers = {
    onUpdate: () => {
      calls.update += 1;
      return new Promise((resolve) => answers.push(resolve));
    },
    onLater: () => (calls.later += 1),
    onClose: () => (calls.close += 1),
  };
  const $ = (sel) => doc.querySelector(sel);
  const tap = (sel) => {
    const el = $(sel);
    if (!el) throw new Error('nothing to tap: ' + sel);
    el.dispatchEvent(fakeEvent('click', { detail: 1 }));
  };
  const show = (model) => {
    ui.showUpdate(model, handlers);
    clock += 500; // past the prompt's tap guard (armMs 400)
  };
  const key = (k) => {
    const ev = fakeEvent('keydown', { key: k, repeat: false, stopImmediatePropagation() {} });
    for (const fn of window.listeners.get('keydown') || []) fn(ev);
    return ev.defaultPrevented;
  };
  const settle = () => new Promise((r) => setImmediate(r));
  return { ui, calls, answers, $, tap, show, key, settle, open: () => ui.isOpen('update') };
}

test('update prompt (2.2 review): while JETZT waits for Play, SPÄTER still closes a dismissible prompt – the late answer changes nothing', async () => {
  const p = page();
  p.show(MODEL);
  p.tap('.vr-up-go');
  assert.equal(p.calls.update, 1);
  assert.equal(p.$('.vr-up-go').disabled, true, 'JETZT waits for Play');
  assert.equal(p.$('.vr-up-later').disabled, false, 'SPÄTER does not');
  p.tap('.vr-up-later');
  assert.equal(p.open(), false, 'SPÄTER closed the prompt');
  assert.deepEqual([p.calls.later, p.calls.close], [1, 1]);
  p.answers[0]({ ok: true }); // Play answers late
  await p.settle();
  assert.deepEqual([p.calls.later, p.calls.close], [1, 1], 'the late answer closes nothing a second time');
});

test('update prompt (2.2 review): while JETZT waits, Back and Escape are SPÄTER on a dismissible prompt – a forced one keeps them', async () => {
  const back = page();
  back.show(MODEL);
  back.tap('.vr-up-go');
  assert.equal(back.ui.back(), true, 'Back is taken');
  assert.equal(back.open(), false, 'and closes the prompt');
  assert.equal(back.calls.later, 1);

  const esc = page();
  esc.show(MODEL);
  esc.tap('.vr-up-go');
  assert.equal(esc.key('Escape'), true);
  assert.equal(esc.open(), false, 'Escape closes it');
  assert.equal(esc.calls.later, 1);

  const forced = page();
  forced.show(FORCED);
  forced.tap('.vr-up-go');
  assert.equal(forced.ui.back(), true, 'Back is taken …');
  assert.equal(forced.open(), true, '… and the forced prompt stays');
  assert.equal(forced.key('Escape'), true);
  assert.equal(forced.open(), true);
  assert.equal(forced.calls.later, 0);
  forced.answers[0]({ ok: false, text: 'Später im Play Store' });
  await forced.settle();
  assert.equal(forced.$('.vr-up-go').disabled, false, 'the button comes back with the answer');
  assert.equal(forced.$('.vr-up-note').textContent, 'Später im Play Store');
  forced.ui.hideUpdate();
});

test('update prompt (2.2 review): a refresh in place keeps a JETZT that waits – no second Google flow, its answer still comes to the prompt', async () => {
  const p = page();
  p.show(MODEL);
  p.tap('.vr-up-go');
  p.show(FORCED); // the leaderboard refused this version meanwhile: forced in place
  assert.equal(p.open(), true);
  assert.equal(p.$('.vr-up-later'), null, 'forced: no SPÄTER');
  assert.equal(p.$('.vr-up-go').disabled, true, 'JETZT still waits');
  p.tap('.vr-up-go');
  assert.equal(p.calls.update, 1, 'never a second flow');
  p.answers[0]({ ok: true }); // Google's download runs: a forced prompt stays until the app restarts
  await p.settle();
  assert.equal(p.open(), true);
  assert.equal(p.$('.vr-up-go').disabled, false);
  p.tap('.vr-up-go');
  assert.equal(p.calls.update, 2, 'JETZT again once the first one answered');
  p.ui.hideUpdate();
});

test('update prompt (2.2 review): a forced prompt that turns dismissible in place while JETZT waits (offline) – JETZT keeps waiting, SPÄTER is there and closes it', async () => {
  const p = page();
  p.show(FORCED);
  p.tap('.vr-up-go');
  p.show(MODEL); // the device went offline: dismissible in place
  assert.equal(p.open(), true);
  assert.equal(p.$('.vr-up-go').disabled, true, 'JETZT still waits');
  assert.ok(p.$('.vr-up-later'), 'SPÄTER is back');
  assert.equal(p.$('.vr-up-later').disabled, false, 'and usable while JETZT waits');
  p.tap('.vr-up-go');
  assert.equal(p.calls.update, 1, 'never a second flow');
  p.tap('.vr-up-later');
  assert.equal(p.open(), false, 'SPÄTER closed it');
  assert.deepEqual([p.calls.later, p.calls.close], [1, 1]);
  p.answers[0]({ ok: true }); // the old answer, late
  await p.settle();
  assert.deepEqual([p.calls.later, p.calls.close], [1, 1], 'the late answer closes nothing a second time');
});

test('update prompt (2.2 review): while JETZT waits only JETZT looks dimmed – SPÄTER stays at full strength (css/ui.css)', () => {
  const css = readFileSync(new URL('../css/ui.css', import.meta.url), 'utf8');
  const busy = css.match(/^[^\n{}]*\.vr-update\.is-busy[^{]*\{/gm) || [];
  assert.ok(busy.length > 0, 'the busy look is there');
  for (const rule of busy) assert.equal(rule.trim(), '.vr-update.is-busy .vr-up-go {', rule);
});

test('update prompt (2.2 review): closed from outside while JETZT waits, a late answer never touches the next showing', async () => {
  const p = page();
  p.show(MODEL);
  p.tap('.vr-up-go');
  p.ui.hideUpdate(); // a run starts, another sheet takes the menu …
  dom.advance(300); // … the leave fade
  p.show(MODEL); // the next showing
  assert.equal(p.$('.vr-up-go').disabled, false, 'a fresh showing does not wait');
  p.answers[0]({ ok: true }); // the old JETZT's answer, late
  await p.settle();
  assert.equal(p.open(), true, 'the new showing stays open');
  assert.equal(p.calls.close, 0);
  p.ui.hideUpdate();
});
