// 2.1 (user decision 04.12.2026: „Krait mit Schockwelle muss rosa sein und Nova mit dem Orbit grün. Also genau
// anders rum."): every runner wears the colour of its start weapon. Until 2.0.4 NOVA was pink with green drones
// and KRAIT green with a pink shockwave; the first fix only recoloured the weapon chip on the card, which then
// disagreed with the weapon in the run. Now NOVA and KRAIT have swapped their colours; the weapons keep theirs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/config.js';
import { defaultProfile, normalizeProfile } from '../src/meta/profile.js';
import { dailyModel, menuModel, shopModel } from '../src/meta/views.js';

const NOW = Date.UTC(2026, 11, 9, 12);

/** Hue of '#rrggbb' in degrees (0 = red, 120 = green, 240 = blue). */
function hue(hex) {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  assert.ok(m, 'a #rrggbb colour: ' + hex);
  const [r, g, b] = [m[1], m[2], m[3]].map((h) => parseInt(h, 16) / 255);
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  assert.ok(d > 0.2, hex + ' is a colour, not a grey');
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
}
const hueGap = (a, b) => {
  const d = Math.abs(hue(a) - hue(b));
  return Math.min(d, 360 - d);
};

test('runner colours: NOVA is green like its Drohnen-Orbit, KRAIT pink like its Schockwelle, VEX cyan like its Plasma-Bolzen', () => {
  const C = CONFIG.characters;
  assert.deepEqual(Object.fromEntries(Object.keys(C).map((id) => [id, C[id].startWeapon])), { vex: 'plasma', nova: 'drones', krait: 'wave' }, 'the runners keep their start weapons');
  assert.deepEqual(Object.fromEntries(Object.keys(C).map((id) => [id, C[id].color])), { vex: '#3ef6ff', nova: '#7dff6a', krait: '#ff6ad5' });
  // the weapons keep the colours they have in the run
  assert.deepEqual([CONFIG.weapons.plasma.color, CONFIG.weapons.drones.color, CONFIG.weapons.wave.color], ['#3ef6ff', '#5effa8', '#ff7ad9']);
  // green: 80–160°, pink / magenta: 290–340°, cyan: 170–200°
  assert.ok(hue(C.nova.color) > 80 && hue(C.nova.color) < 160, 'NOVA is green');
  assert.ok(hue(C.krait.color) > 290 && hue(C.krait.color) < 340, 'KRAIT is pink');
  assert.ok(hue(C.vex.color) > 170 && hue(C.vex.color) < 200, 'VEX is cyan');
  for (const [id, c] of Object.entries(C)) {
    const w = CONFIG.weapons[c.startWeapon];
    assert.ok(hueGap(c.color, w.color) <= 45, `${c.name} (${c.color}) and its ${w.name} (${w.color}) are one colour family`);
    // … and no other runner's start weapon is closer to this runner
    for (const [other, o] of Object.entries(C)) {
      if (other === id) continue;
      assert.ok(hueGap(c.color, CONFIG.weapons[o.startWeapon].color) > hueGap(c.color, w.color) + 20, `${c.name} is clearly closer to its own start weapon than to ${o.name}'s`);
      assert.ok(hueGap(c.color, o.color) > 60, `${c.name} and ${o.name} stay clearly apart`);
    }
  }
});

test('runner colours: card, shop and daily show the runner and its start weapon in that one colour', () => {
  const p = normalizeProfile(defaultProfile(NOW), { now: NOW });
  p.characters = ['vex', 'nova', 'krait'];
  for (const list of [menuModel(p, NOW).characters, shopModel(p, null, NOW).characters]) {
    assert.deepEqual(list.map((c) => c.id), ['vex', 'nova', 'krait']);
    for (const c of list) {
      assert.equal(c.color, CONFIG.characters[c.id].color, c.id);
      assert.equal(c.startWeapon.color, c.color, c.id + ': the start weapon on the card');
    }
    assert.deepEqual(list.map((c) => [c.startWeapon.name, c.color]), [['Plasma-Bolzen', '#3ef6ff'], ['Drohnen-Orbit', '#7dff6a'], ['Schockwelle', '#ff6ad5']]);
  }
  // the daily lends a runner: its card uses the same colour
  const d = dailyModel(p, NOW).character;
  assert.ok(CONFIG.characters[d.id], 'the daily names its runner');
  assert.equal(d.color, CONFIG.characters[d.id].color);
});
