// 2.1.2: three daily attempts a day (user, 05.12.2026: in the daily a beginner has all three abilities and may
// play a later zone – „wegen der Gefahr dass Anfänger dort anfangen zu farmen"; turning the phone's clock to get
// more attempts „ist für mich leider nicht vertretbar"). The attempts are counted when a run starts; the profile
// never goes back behind the latest day it played, and main.js checks the date against the server before a start.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/config.js';
import { dailyClockOk, dailyTries, useDailyTry } from '../src/meta/daily.js';
import { defaultProfile, normalizeProfile } from '../src/meta/profile.js';
import { dailyModel, menuModel } from '../src/meta/views.js';

const DAY = 86400000;
const T0 = Date.UTC(2026, 11, 5, 10, 0, 0);

test('2.1.2: three daily runs may start per UTC day – the fourth is refused, the next day has three again', () => {
  assert.equal(CONFIG.daily.attempts, 3);
  const p = defaultProfile(T0);
  assert.deepEqual(dailyTries(p, T0), { day: '2026-12-05', max: 3, used: 0, left: 3, ahead: false });
  for (let i = 1; i <= 3; i++) {
    assert.equal(useDailyTry(p, T0 + i * 1000), true, `attempt ${i}`);
    assert.equal(dailyTries(p, T0 + i * 1000).left, 3 - i);
  }
  assert.equal(useDailyTry(p, T0 + 5000), false, 'no fourth attempt');
  assert.deepEqual(p.daily.tries, { day: '2026-12-05', n: 3 }, 'a refused start changes nothing');
  // still the same UTC day at 23:59:59, a new one a second later
  assert.equal(dailyTries(p, Date.UTC(2026, 11, 5, 23, 59, 59)).left, 0);
  assert.equal(dailyTries(p, Date.UTC(2026, 11, 6, 0, 0, 0)).left, 3);
  assert.equal(useDailyTry(p, T0 + DAY), true);
  assert.deepEqual(p.daily.tries, { day: '2026-12-06', n: 1 });
});

test('2.1.2: a clock turned back brings no attempt – nor does a day played with the clock ahead', () => {
  const p = defaultProfile(T0);
  for (let i = 0; i < 3; i++) useDailyTry(p, T0);
  // back one day, a week, a year
  for (const back of [1, 7, 365]) {
    const s = dailyTries(p, T0 - back * DAY);
    assert.deepEqual([s.left, s.used, s.ahead], [0, 3, true], `clock ${back} day(s) back`);
    assert.equal(useDailyTry(p, T0 - back * DAY), false);
  }
  assert.deepEqual(p.daily.tries, { day: '2026-12-05', n: 3 });
  // one attempt with the clock a month ahead: the days until then are gone, also with attempts left that day
  const q = defaultProfile(T0);
  assert.equal(useDailyTry(q, T0 + 30 * DAY), true);
  assert.equal(dailyTries(q, T0).left, 0, 'back at the real date');
  assert.equal(dailyTries(q, T0 + 29 * DAY).left, 0);
  assert.equal(dailyTries(q, T0 + 30 * DAY).left, 2, 'the day it played keeps what was left');
});

test('2.1.2: the attempts survive a save and load; a profile from before has all three', () => {
  const p = defaultProfile(T0);
  useDailyTry(p, T0);
  useDailyTry(p, T0);
  const loaded = normalizeProfile(JSON.parse(JSON.stringify(p)), T0);
  assert.deepEqual(loaded.daily.tries, { day: '2026-12-05', n: 2 });
  assert.equal(dailyTries(loaded, T0).left, 1);
  const old = JSON.parse(JSON.stringify(defaultProfile(T0)));
  delete old.daily.tries;
  assert.equal(dailyTries(normalizeProfile(old, T0), T0).left, 3);
  // broken values never open more attempts than a fresh day
  const broken = JSON.parse(JSON.stringify(p));
  broken.daily.tries = { day: '2026-12-05', n: -4 };
  assert.ok(dailyTries(normalizeProfile(broken, T0), T0).left <= 3);
  broken.daily.tries = { day: 'x', n: 1 };
  assert.equal('tries' in normalizeProfile(broken, T0).daily, false);
});

test('2.1.2: attempts 0 turns the limit off', () => {
  const keep = CONFIG.daily.attempts;
  try {
    CONFIG.daily.attempts = 0;
    const p = defaultProfile(T0);
    for (let i = 0; i < 10; i++) assert.equal(useDailyTry(p, T0), true);
    assert.equal(dailyTries(p, T0).max, 0);
    assert.equal(dailyModel(p, T0).tries, null);
  } finally {
    CONFIG.daily.attempts = keep;
  }
});

test('2.1.2: the device clock must show the server\'s UTC day – a few minutes around midnight are forgiven', () => {
  assert.equal(CONFIG.daily.clockSlackMs, 5 * 60000);
  const noon = Date.UTC(2026, 11, 5, 12, 0, 0);
  assert.equal(dailyClockOk(noon, noon + 3 * 3600000), true, 'same UTC day, hours apart: the day is what counts');
  assert.equal(dailyClockOk(noon + DAY, noon), false, 'a day ahead');
  assert.equal(dailyClockOk(noon - DAY, noon), false, 'a day back');
  assert.equal(dailyClockOk(noon + 400 * DAY, noon), false, 'a year ahead');
  const midnight = Date.UTC(2026, 11, 6, 0, 0, 0);
  assert.equal(dailyClockOk(midnight + 60000, midnight - 60000), true, 'two minutes apart across midnight');
  assert.equal(dailyClockOk(midnight + 4 * 60000, midnight - 4 * 60000), false, 'eight minutes apart across midnight');
  for (const bad of [null, undefined, NaN, 0, -1, 'x']) {
    assert.equal(dailyClockOk(bad, noon), false);
    assert.equal(dailyClockOk(noon, bad), false, 'no server answer never passes');
  }
});

test('2.1.2: the daily sheet and the menu say how many attempts are left', () => {
  const p = defaultProfile(T0);
  assert.deepEqual(dailyModel(p, T0).tries, { max: 3, used: 0, left: 3, text: 'Versuche heute: 3 von 3' });
  useDailyTry(p, T0);
  assert.deepEqual(dailyModel(p, T0).tries, { max: 3, used: 1, left: 2, text: 'Versuche heute: 2 von 3' });
  assert.equal(menuModel(p, T0).daily.tries.left, 2);
  useDailyTry(p, T0);
  useDailyTry(p, T0);
  assert.equal(dailyModel(p, T0).tries.left, 0);
});
