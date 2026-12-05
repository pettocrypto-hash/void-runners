// After 2.1.4 (user's rule „A“ of 2.1.3): heat only rises for an extraction after the zone boss. The menu's heat
// chip at heat 0 still said „Extrahieren erhöht Heat“ – every extraction, which is no longer true.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CONFIG } from '../src/config.js';
import EN from '../src/i18n/en.js';

test('menu: the heat chip at heat 0 names the rule of 2.1.3 – heat rises after the zone boss', () => {
  assert.equal(CONFIG.heat.needBoss, true, 'the rule this text describes');
  const menu = readFileSync(new URL('../src/ui/screens/menu.js', import.meta.url), 'utf8');
  assert.ok(menu.includes("t('Steigt nach dem Zonen-Boss')"));
  assert.ok(!menu.includes('Extrahieren erhöht Heat'), 'the old promise is gone');
  assert.equal(EN['Steigt nach dem Zonen-Boss'], 'Rises after the zone boss');
  assert.equal(EN['Extrahieren erhöht Heat'], undefined);
});
