// Stat derivation: character base ⊕ meta bonuses (stage 2) ⊕ passives → world.stats (ARCHITECTURE §5.5);
// 2.1: × meta.mul (the worn skin's bonus) on the result; 2.2: × the relic's factors (world.rules, game/rules.js);
// 2.3 D: × the factors of the abyss's pacts taken (world.abyss.pacts, game/pacts.js – recomputed when one is taken).
// Recomputed on every build change (never per frame). Modifier format: { add: {stat: n}, pct: {stat: n} }.
import { CONFIG } from '../config.js';
import { pactMul } from './abyss.js';

const ADD = {};
const PCT = {};

function applyMods(mods) {
  if (!mods) return;
  const add = mods.add;
  const pct = mods.pct;
  if (add) for (const k in add) if (k in ADD) ADD[k] += add[k];
  if (pct) for (const k in pct) if (k in PCT) PCT[k] += pct[k];
}

/** Creates a stats object holding every base key (stable shape). */
export function createStats() {
  const s = {};
  const base = CONFIG.stats.base;
  for (const k in base) s[k] = base[k];
  return s;
}

/**
 * Recomputes world.stats in place from character, meta and passives and keeps the player's
 * max HP in sync (gaining max HP also heals by the same amount).
 */
export function recomputeStats(world) {
  const base = CONFIG.stats.base;
  for (const k in base) {
    ADD[k] = 0;
    PCT[k] = 0;
  }
  applyMods(world.character.mods);
  if (world.meta) applyMods(world.meta);
  for (const id in world.passives) {
    const def = CONFIG.passives[id];
    const lvl = world.passives[id];
    for (let i = 0; i < lvl && i < def.levels.length; i++) applyMods(def.levels[i]);
  }
  const s = world.stats;
  for (const k in base) s[k] = (base[k] + ADD[k]) * (1 + PCT[k]);
  // 2.1 (user decision 04.12.2026): factors on the final stat – meta.mul, the bonus of the worn skin (damage,
  // max HP). After the pool, so „+10 %“ is 10 % whatever upgrades and passives add. A daily has no meta.
  const mul = world.meta ? world.meta.mul : null;
  // (own stats only: 'toString' in base is true as well, and a factor there would add a NaN stat)
  const own = (k) => Object.prototype.hasOwnProperty.call(base, k);
  // skin bonus 05.12.2026: the cooldown factor waits until after the clamp – a build at the floor (CONFIG.stats.min)
  // still gets its skin (user 05.12.2026: the bonus comes on top even with everything in the shop at max)
  if (mul) for (const k in mul) if (k !== 'cooldown' && own(k) && typeof mul[k] === 'number' && Number.isFinite(mul[k]) && mul[k] > 0) s[k] *= mul[k];
  // … and meta.plus adds to the final stat (crit chance in points)
  const plus = world.meta ? world.meta.plus : null;
  if (plus) for (const k in plus) if (own(k) && typeof plus[k] === 'number' && Number.isFinite(plus[k]) && plus[k] > 0) s[k] += plus[k];
  // 2.2 relics (Glasherz): half max HP, +30 % damage on the final stat – shop, skin and passives as they are – and
  // before the clamp, so the HP floor holds. The special attacks scale with stats.damage, so they gain too.
  // A normal run and the daily have no rules (world.rules null).
  const R = world.rules;
  if (R) {
    s.maxHp *= R.maxHp;
    s.damage *= R.damage;
  }
  // 2.3 D: the abyss's pacts the same way (Glasherz, Schwerkraft: HP, damage, move speed) – an abyss run has no rules;
  // every other run has no pacts and skips this
  const pacts = world.abyss && Array.isArray(world.abyss.pacts) && world.abyss.pacts.length > 0;
  if (pacts) {
    s.maxHp *= pactMul(world, 'maxHp');
    s.damage *= pactMul(world, 'damage');
    s.moveSpeed *= pactMul(world, 'moveSpeed');
  }

  const mn = CONFIG.stats.min;
  const mx = CONFIG.stats.max;
  for (const k in mn) if (s[k] < mn[k]) s[k] = mn[k];
  for (const k in mx) if (s[k] > mx[k]) s[k] = mx[k];
  if (mul && typeof mul.cooldown === 'number' && Number.isFinite(mul.cooldown) && mul.cooldown > 0 && mul.cooldown <= 1) s.cooldown *= mul.cooldown;
  // 2.2 relics (Stille): -20 % weapon cooldown after the clamp, like a skin's factor (user decision 05.12.2026)
  if (R && R.cooldown < 1) s.cooldown *= R.cooldown;
  if (pacts) {
    const c = pactMul(world, 'cooldown'); // 2.3 D (Stille): after the clamp, like the relic
    if (c < 1) s.cooldown *= c;
  }
  if (s.armor < 0) s.armor = 0;
  if (s.regen < 0) s.regen = 0;
  if (s.crit < 0) s.crit = 0;
  s.maxHp = Math.round(s.maxHp);
  s.amount = Math.round(s.amount);

  const p = world.player;
  if (p) {
    const old = p.maxHp;
    p.maxHp = s.maxHp;
    if (old > 0 && s.maxHp > old) p.hp += s.maxHp - old;
    if (p.hp > p.maxHp) p.hp = p.maxHp;
  }
  return s;
}
