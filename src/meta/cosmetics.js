// Cosmetic ship skins (ARCHITECTURE §14.1, §14.5): ownership, selection, credit purchases and the
// colours a run uses. Until 2.0.4 purely visual; 2.1 (user decision 04.12.2026): five skins carry a `bonus`
// for the run while they are worn (skinBonus) – every other skin still changes no stat. Pure: mutates only the profile
// passed in, no DOM, no clock; every reward goes through rewards.grantReward. Tolerates a profile
// that is not normalised yet (missing containers are created by the writing functions).
//
//   SKIN_IDS = CONFIG.cosmetics.skins keys (config order, 'default' first)
//   ownedSkins(profile) → [id]                 'default' + owned known skins, config order
//   ownsSkin(profile, id) → boolean            'default' always
//   isRewardSkin(id) → boolean                 a skin a reward can grant (known, not 'default')
//   grantSkin(profile, id, now?) → { ok, duplicate, credits }
//        new skin → added (not selected); already owned → duplicate: true and
//        CONFIG.cosmetics.duplicateCredits credited here (grantReward) – the caller must not pay
//        `credits` again, it is only the information; unknown id or 'default' → ok: false
//   selectSkin(profile, id) → boolean          owned skins only ('default' always); true = selected
//   selectedSkinId(profile) → id               the selection if owned and known, else 'default'
//   skinCost(id) → number | null               credit price of a shop skin (source 'shop', cost > 0)
//   canBuySkin(profile, id) / buySkin(profile, id) → { ok, reason, cost, level }
//        reason null | 'owned' | 'credits' | 'unknown' | 'notForSale'; a bought skin is selected
//        right away (like a bought runner); level = 1 when owned afterwards (shop result shape)
//   skinFor(profile) → { color, trail, effect } | null  null for 'default' (= the character colour);
//        2.0 effect = skinEffect(id) (null: a plain skin)
//   skinEffect(id) → { trail, aura, sparks, signature? } | null   the skin's visual effect, validated: trail
//        one of SKIN_TRAILS or '', aura / sparks '#rrggbb' or ''; signature (2.0.1: the exclusive
//        real-money skins, 2.0.4: also Starter-Chrom and Hologramm) one of SKIN_SIGNATURES, left out
//        when the skin has none; null when it has no effect at all (purely visual)
//   skinBonus(id) → { damage?, maxHp? } | null   2.1: what the skin adds to a run while worn, as shares of the
//        final stat (0.1 = 10 % more), validated (known stats, > 0); null for a skin that is a look only
//   wornSkinBonus(profile) → the bonus of the selected (owned) skin | null   (shop.computeMetaBonuses → mul)
//   bonusText(bonus) → '+10 % Schaden' | '+20 % Schaden · +20 % HP' ('' for none)
//   effectText(effect) → 'Flammen-Spur · Funken' ('' for none); a signature comes first and stands for
//        the aura ('Nachbilder & Irrlichter · Puls-Spur')
//   skinOrder() → every id of SKIN_IDS once, in the order the game shows the skins (2.1, shop tab SKINS and the
//        menu's skin bar; 2.2.1 in sections): Werkslack, the skins for credits by price, the Battle Pass skins season
//        by season and by tier (free and premium mixed, the free one first at the same tier), the achievement skins
//        in the order of the ERFOLGE list, the master skins, Starter-Chrom and the real-money skins – and at the very
//        end the skins with a bonus, the strongest last. Display only: SKIN_IDS, ownedSkins and the save keep the
//        config order
//   skinSection(id) → 'default' | 'shop' | 'pass' | 'achievement' | 'mastery' | 'exclusive' | 'other' | 'bonus'
//        (SKIN_SECTIONS, 2.2.1): the shop list's section; every skin with a bonus is in 'bonus'
//   skinsView(profile, now?) → [{ id, section, sectionText, name, desc, color, trail, effect, effectText, bonus, bonusText, owned,
//                          selected, source, sourceText, cost, costText, affordable, missing, missingText }]   (ShopModel.skins)
//        sectionText: the section's heading ('Shop', 'Battle Pass', 'Erfolge', 'Meisterschaft', 'Exklusiv',
//                    'Mit Bonus'; '' for Werkslack, which stands on top without one)
//        sourceText: 'Standard' | 'Starterpaket' | 'Battle Pass · Stufe 10' |
//                    'Premium-Pass · Stufe 5' | 'Erfolg „Phantom“' | 'Shop'; a pass skin of another
//                    season theme names that theme instead of the tier: 'Battle Pass „Tiefsee“'
//        stage 4: pass skins of season themes that have not started yet are left out (no list of
//        28 unreachable skins, no spoilers) unless owned; now (ms, default profile.lastSeenAt) and the
//        profile's pass season (a profile ahead of the clock) decide the current season
//   rewardText(reward, { owned }?) → '1.500 Credits + Skin „Veteran“' ('' for an empty reward);
//        owned: true (the skin is owned already, granting it pays duplicateCredits) →
//        'Skin „Gold-Chrom“ – besitzt du (+300 Credits)'; 2.2: a title (the relic achievements) → 'Titel „Glasläufer“'
import { CONFIG } from '../config.js';
import { NUM, t } from '../core/i18n.js';
import { seasonInfo, seasonTheme, themeOfSkin } from './battlepass.js';
import { masteryGoals, masteryLevel, masteryXp } from './mastery.js';
import { grantReward } from './rewards.js';
import { creditsOf } from './shop.js';

export const SKIN_IDS = Object.freeze(Object.keys(CONFIG.cosmetics.skins));
/** 2.0: trail styles of effect skins (the renderer draws each one). */
export const SKIN_TRAILS = Object.freeze(['pulse', 'flame', 'glitch', 'bolt', 'prism']);
const TRAIL_TEXT = { pulse: t('Puls-Spur'), flame: t('Flammen-Spur'), glitch: t('Glitch-Spur'), bolt: t('Blitz-Spur'), prism: t('Prisma-Spur') };
/**
 * 2.0.1: the signature effects of the exclusive skins (renderer.js) – no other skin has them;
 * 2.0.4: Starter-Chrom ('chrome') and Hologramm ('holo') get one each, too.
 */
export const SKIN_SIGNATURES = Object.freeze(['ghost', 'corona', 'chrome', 'holo']);
const SIGNATURE_TEXT = {
  ghost: t('Nachbilder & Irrlichter'),
  corona: t('Korona & Sonnenausbrüche'),
  chrome: t('Spiegelglanz & Lichtblitze'),
  holo: t('Scanlinien & Farbversatz'),
};
const HEX6 = /^#[0-9a-f]{6}$/i;

const DEFAULT_SKIN = 'default';
const SOURCE_TEXT = {
  default: t('Standard'),
  starter: t('Starterpaket'),
  pass: t('Battle Pass'),
  premium: t('Premium-Pass'),
  achievement: t('Erfolg'),
  mastery: t('Meisterschaft'), // mastery part 2: the master skins
  shop: t('Shop'),
  product: t('Exklusiv · Shop PREMIUM'), // 2.0 real-money skins
};

const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

function isObj(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function isSkin(id) {
  return typeof id === 'string' && hasOwn(CONFIG.cosmetics.skins, id);
}

function skinDef(id) {
  return isSkin(id) ? CONFIG.cosmetics.skins[id] : null;
}

/** Whole number with the language's thousands separator: 12500 → '12.500' (English '12,500'). */
function fmtInt(n) {
  const v = Math.trunc(Number(n) || 0);
  const digits = String(Math.abs(v));
  let out = '';
  for (let i = 0; i < digits.length; i++) {
    if (i > 0 && (digits.length - i) % 3 === 0) out += NUM.thousands;
    out += digits[i];
  }
  return (v < 0 ? '-' : '') + out;
}

function duplicateCredits() {
  const n = Number(CONFIG.cosmetics.duplicateCredits);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

/** profile.cosmetics, created / repaired in place (writers only). */
function cosmeticsOf(profile) {
  if (!isObj(profile.cosmetics)) profile.cosmetics = { owned: [DEFAULT_SKIN], selected: DEFAULT_SKIN };
  const c = profile.cosmetics;
  if (!Array.isArray(c.owned)) c.owned = [DEFAULT_SKIN];
  if (typeof c.selected !== 'string') c.selected = DEFAULT_SKIN;
  return c;
}

/** Adds id to a list kept in config order (ids the config does not know stay at the end). */
function addInOrder(list, id) {
  const out = Array.isArray(list) ? list.slice() : [];
  if (out.indexOf(DEFAULT_SKIN) < 0) out.unshift(DEFAULT_SKIN);
  if (out.indexOf(id) < 0) out.push(id);
  const rank = (v) => {
    const i = SKIN_IDS.indexOf(v);
    return i < 0 ? SKIN_IDS.length : i;
  };
  return out.sort((a, b) => rank(a) - rank(b));
}

export function ownsSkin(profile, id) {
  if (!isSkin(id)) return false;
  if (id === DEFAULT_SKIN) return true;
  const c = isObj(profile) && isObj(profile.cosmetics) ? profile.cosmetics : null;
  return !!c && Array.isArray(c.owned) && c.owned.indexOf(id) >= 0;
}

export function isRewardSkin(id) {
  return isSkin(id) && id !== DEFAULT_SKIN;
}

export function ownedSkins(profile) {
  return SKIN_IDS.filter((id) => ownsSkin(profile, id));
}

export function grantSkin(profile, id, now) {
  if (!isObj(profile) || !isSkin(id) || id === DEFAULT_SKIN) return { ok: false, duplicate: false, credits: 0 };
  if (ownsSkin(profile, id)) {
    const credits = duplicateCredits();
    if (credits > 0) grantReward(profile, { credits }, now);
    return { ok: true, duplicate: true, credits };
  }
  const c = cosmeticsOf(profile);
  c.owned = addInOrder(c.owned, id);
  return { ok: true, duplicate: false, credits: 0 };
}

// --- mastery part 2: master skins ----------------------------------------------------------------------------

/** What a master skin asks for: { runner, level } | { goal } – null for every other skin. */
export function masterSkinNeed(id) {
  const def = skinDef(id);
  const m = def && def.source === 'mastery' && isObj(def.mastery) ? def.mastery : null;
  if (!m) return null;
  if (typeof m.goal === 'string' && m.goal) return { goal: m.goal };
  const level = Number(m.level);
  if (typeof m.runner === 'string' && isObj(CONFIG.characters) && hasOwn(CONFIG.characters, m.runner) && Number.isInteger(level) && level >= 1) return { runner: m.runner, level };
  return null;
}

export function isMasterSkin(id) {
  const def = skinDef(id);
  return !!def && def.source === 'mastery';
}

/** The ids of the master skins, in config order. */
export function masterSkins() {
  return SKIN_IDS.filter(isMasterSkin);
}

/** Has the profile's mastery reached what master skin `id` asks for? */
export function masterSkinReady(profile, id) {
  const need = masterSkinNeed(id);
  if (!need || !isObj(profile)) return false;
  if (need.goal) return masteryGoals(profile).some((g) => g.id === need.goal && g.done === true);
  return masteryLevel(masteryXp(profile, 'runners', need.runner)) >= need.level;
}

/**
 * Adds every master skin the profile has earned and does not own yet (after a run's mastery XP, and once when
 * the save is loaded). Returns the new ids. Never takes one away, never pays for a duplicate.
 */
export function syncMasterSkins(profile) {
  const out = [];
  if (!isObj(profile)) return out;
  for (const id of masterSkins()) {
    if (ownsSkin(profile, id) || !masterSkinReady(profile, id)) continue;
    const c = cosmeticsOf(profile);
    c.owned = addInOrder(c.owned, id);
    out.push(id);
  }
  return out;
}

export function selectedSkinId(profile) {
  const c = isObj(profile) && isObj(profile.cosmetics) ? profile.cosmetics : null;
  const id = c ? c.selected : null;
  return ownsSkin(profile, id) ? id : DEFAULT_SKIN;
}

export function selectSkin(profile, id) {
  if (!isObj(profile) || !ownsSkin(profile, id)) return false;
  cosmeticsOf(profile).selected = id;
  return true;
}

export function skinCost(id) {
  const def = skinDef(id);
  if (!def || def.source !== 'shop') return null;
  const n = Number(def.cost);
  return typeof def.cost === 'number' && Number.isFinite(n) && n > 0 ? Math.ceil(n) : null;
}

export function canBuySkin(profile, id) {
  if (!isObj(profile) || !isSkin(id)) return { ok: false, reason: 'unknown', cost: null, level: 0 };
  const cost = skinCost(id);
  if (ownsSkin(profile, id)) return { ok: false, reason: 'owned', cost, level: 1 };
  if (cost === null) return { ok: false, reason: 'notForSale', cost: null, level: 0 };
  if (creditsOf(profile) < cost) return { ok: false, reason: 'credits', cost, level: 0 };
  return { ok: true, reason: null, cost, level: 0 };
}

export function buySkin(profile, id) {
  const check = canBuySkin(profile, id);
  if (!check.ok) return check;
  profile.credits = creditsOf(profile) - check.cost;
  const c = cosmeticsOf(profile);
  c.owned = addInOrder(c.owned, id);
  c.selected = id; // a new look is what the player wants to fly next
  return { ok: true, reason: null, cost: check.cost, level: 1 };
}

export function skinFor(profile) {
  const id = selectedSkinId(profile);
  if (id === DEFAULT_SKIN) return null;
  const def = skinDef(id);
  if (!def || typeof def.color !== 'string') return null;
  return { color: def.color, trail: typeof def.trail === 'string' ? def.trail : def.color, effect: skinEffect(id) };
}

/** 2.0: the validated visual effect of skin `id` (see the header), or null. */
export function skinEffect(id) {
  const def = skinDef(id);
  const fx = def && isObj(def.effect) ? def.effect : null;
  if (!fx) return null;
  const out = {
    trail: SKIN_TRAILS.includes(fx.trail) ? fx.trail : '',
    aura: typeof fx.aura === 'string' && HEX6.test(fx.aura) ? fx.aura : '',
    sparks: typeof fx.sparks === 'string' && HEX6.test(fx.sparks) ? fx.sparks : '',
  };
  if (SKIN_SIGNATURES.includes(fx.signature)) out.signature = fx.signature; // 2.0.1 / 2.0.4: four skins only
  return out.trail || out.aura || out.sparks || out.signature ? out : null;
}

// 2.1 (user decision 04.12.2026): the stats a skin's `bonus` may raise, and the most a share may be
// mastery part 2 (user decision 05.12.2026): the master skins bring cooldown, area, crit chance and speed.
// Every value is a positive share: cooldown 0.1 = 10 % shorter, crit 0.1 = 10 points more chance.
const BONUS_STATS = Object.freeze(['damage', 'maxHp', 'cooldown', 'area', 'crit', 'moveSpeed']);
const BONUS_MAX = 1;

/**
 * 2.1: the validated bonus of skin `id` – { damage?, maxHp? } as shares of the run's final stat (0.1 = 10 %
 * more), or null. It counts while the skin is worn (shop.computeMetaBonuses → meta.mul), never in the daily.
 */
export function skinBonus(id) {
  const def = skinDef(id);
  const b = def && isObj(def.bonus) ? def.bonus : null;
  if (!b) return null;
  const out = {};
  for (const k of BONUS_STATS) if (typeof b[k] === 'number' && Number.isFinite(b[k]) && b[k] > 0) out[k] = Math.min(BONUS_MAX, b[k]);
  return Object.keys(out).length ? out : null;
}

/** The bonus of the skin the profile wears (owned and selected), or null. */
export function wornSkinBonus(profile) {
  return skinBonus(selectedSkinId(profile));
}

const sharePct = (share) => String(Math.round(share * 1000) / 10).replace('.', NUM.decimal) + NUM.pct;

/** '+10 % Schaden' · '+20 % Schaden · +20 % HP' – '' without a bonus. */
export function bonusText(bonus) {
  if (!isObj(bonus)) return '';
  const parts = [];
  if (bonus.damage > 0) parts.push(t('+{0} Schaden', sharePct(bonus.damage)));
  if (bonus.maxHp > 0) parts.push(t('+{0} HP', sharePct(bonus.maxHp)));
  if (bonus.cooldown > 0) parts.push(t('−{0} Abklingzeit', sharePct(bonus.cooldown)));
  if (bonus.area > 0) parts.push(t('+{0} Fläche', sharePct(bonus.area)));
  if (bonus.crit > 0) parts.push(t('+{0} Krit-Chance', sharePct(bonus.crit)));
  if (bonus.moveSpeed > 0) parts.push(t('+{0} Tempo', sharePct(bonus.moveSpeed)));
  return parts.join(' · ');
}

export function effectText(effect) {
  if (!isObj(effect)) return '';
  const parts = [];
  const sig = hasOwn(SIGNATURE_TEXT, effect.signature) ? SIGNATURE_TEXT[effect.signature] : '';
  if (sig) parts.push(sig);
  if (hasOwn(TRAIL_TEXT, effect.trail)) parts.push(TRAIL_TEXT[effect.trail]);
  if (effect.aura && !sig) parts.push(t('Aura')); // the signature effect is the exclusive skin's aura
  if (effect.sparks) parts.push(t('Funken'));
  return parts.join(' · ');
}

/** The pass season the profile is in at `now`: the clock's, or the profile's own when it is ahead. */
function currentSeason(profile, now) {
  let t = Number(now);
  if (typeof now !== 'number' || !Number.isFinite(t) || t < 0) t = isObj(profile) && Number.isFinite(Number(profile.lastSeenAt)) ? Number(profile.lastSeenAt) : 0;
  const stored = isObj(profile) && isObj(profile.pass) && Number.isInteger(profile.pass.season) ? profile.pass.season : 0;
  return Math.max(seasonInfo(t).season, stored);
}

/** Where a skin comes from, for the shop list ('Battle Pass · Stufe 10'); season = the current one. */
function sourceText(id, season) {
  const def = skinDef(id);
  const source = def ? def.source : '';
  const base = hasOwn(SOURCE_TEXT, source) ? SOURCE_TEXT[source] : t('Spezial');
  if (source === 'pass' || source === 'premium') {
    const slot = themeOfSkin(id);
    if (!slot) return base;
    // this season's skins with their tier; another theme's skins name the theme (its tiers only
    // matter while it runs – and the line stays short enough for one row at 360 px)
    if (slot.index === seasonTheme(season).index || !slot.name) return t('{0} · Stufe {1}', base, slot.tier);
    return t('{0} „{1}“', base, slot.name);
  }
  if (source === 'achievement') {
    const a = Array.isArray(CONFIG.achievements) ? CONFIG.achievements.find((x) => isObj(x) && isObj(x.reward) && x.reward.skin === id) : null;
    return a ? t('{0} „{1}“', base, a.name) : base;
  }
  if (source === 'mastery') {
    // 'Meister · VEX Stufe 10' / 'Meisterschaft · Großmeister'
    const need = masterSkinNeed(id);
    if (need && need.goal) {
      const g = isObj(CONFIG.mastery) && Array.isArray(CONFIG.mastery.overall) ? CONFIG.mastery.overall.find((x) => isObj(x) && x.id === need.goal) : null;
      return g && typeof g.title === 'string' ? t('{0} · {1}', base, g.title) : base;
    }
    // short enough for one row at 360 px (tests/rewards.test.mjs: 28 characters)
    return need ? t('Meister · {0} Stufe {1}', CONFIG.characters[need.runner].name, need.level) : base;
  }
  return base;
}

/** A pass skin of a season theme that has not run yet (theme i first runs in season i + 1). */
function notYetInPass(id, season) {
  const slot = themeOfSkin(id);
  return slot !== null && slot.index + 1 > season;
}

// 2.1 (user wish 04.12.2026: the skins in an ordered sequence, the best at the very end) and 2.2.1 (PLAN-2.3 E, user
// decision 09.12.2026: sections with a heading, the Battle Pass by tier): Werkslack on top without a heading, then
// Shop · Battle Pass · Erfolge · Meisterschaft · Exklusiv, and every skin with a bonus in the last section, Mit
// Bonus. Until 2.2.0 the pass listed its free skins (tiers 10, 20, 30) before the premium ones (5, 15, 25, 30), so
// tier 5 stood behind tier 30. A source this table does not know gets a section of its own ('other', „Spezial“),
// still before the bonus skins.
export const SKIN_SECTIONS = Object.freeze(['default', 'shop', 'pass', 'achievement', 'mastery', 'exclusive', 'other', 'bonus']);
const SECTION_OF_SOURCE = Object.freeze({ default: 'default', shop: 'shop', pass: 'pass', premium: 'pass', achievement: 'achievement', mastery: 'mastery', starter: 'exclusive', product: 'exclusive' });
const SECTION_TEXT = Object.freeze({
  default: '', // Werkslack: the first row, no heading
  shop: t('Shop'),
  pass: t('Battle Pass'),
  achievement: t('Erfolge'),
  mastery: t('Meisterschaft'),
  exclusive: t('Exklusiv'),
  other: t('Spezial'),
  bonus: t('Mit Bonus'),
});

/**
 * What a skin's bonus adds in total (its shares summed): 0 for a look only. Orders the bonus skins. 2.2.1 review:
 * rounded, so that 0.1 + 0.2 ties with 0.3 (a float sum alone would put such a skin after the other in any section).
 */
function bonusWeight(id) {
  const b = skinBonus(id);
  let sum = 0;
  if (b) for (const k in b) sum += b[k];
  return Math.round(sum * 1e6) / 1e6;
}

/** The section of a skin's source, ignoring its bonus. */
function sourceSection(id) {
  const def = skinDef(id);
  const source = def && typeof def.source === 'string' ? def.source : '';
  return hasOwn(SECTION_OF_SOURCE, source) ? SECTION_OF_SOURCE[source] : 'other';
}

/** 2.2.1: the section skin `id` is listed in (SKIN_SECTIONS) – every skin with a bonus in 'bonus'. */
export function skinSection(id) {
  return bonusWeight(id) > 0 ? 'bonus' : sourceSection(id);
}

/**
 * Where a skin stands inside the section of its source, compared part by part (Infinity: not found, at the end):
 * the shop by price; the pass season by season, then by tier, the free skin first at the same tier; the achievements
 * in the order of the ERFOLGE list; the master skins runner by runner, then the goals for everything; Starter-Chrom
 * before the skins for money.
 */
function placeInSection(id, section) {
  if (section === 'shop') {
    const cost = skinCost(id);
    return [cost === null ? Infinity : cost, 0, 0];
  }
  if (section === 'pass') {
    const slot = themeOfSkin(id);
    return slot ? [slot.index, slot.tier, slot.track === 'premium' ? 1 : 0] : [Infinity, 0, 0];
  }
  if (section === 'achievement') {
    const list = Array.isArray(CONFIG.achievements) ? CONFIG.achievements : [];
    const i = list.findIndex((a) => isObj(a) && isObj(a.reward) && a.reward.skin === id);
    return [i < 0 ? Infinity : i, 0, 0];
  }
  if (section === 'mastery') {
    const need = masterSkinNeed(id);
    if (need && need.runner) return [0, Object.keys(CONFIG.characters).indexOf(need.runner), need.level];
    const goals = isObj(CONFIG.mastery) && Array.isArray(CONFIG.mastery.overall) ? CONFIG.mastery.overall : [];
    const i = need && need.goal ? goals.findIndex((g) => isObj(g) && g.id === need.goal) : -1;
    return [i < 0 ? Infinity : 1, i, 0];
  }
  if (section === 'exclusive') {
    const def = skinDef(id);
    return [def && def.source === 'starter' ? 0 : 1, 0, 0];
  }
  return [0, 0, 0];
}

const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * 2.1 / 2.2.1: the order the skins are shown in – every id of SKIN_IDS exactly once. Section by section
 * (SKIN_SECTIONS), each in its fixed order (placeInSection); the skins with a bonus last, the stronger one later, and
 * at the same strength in the order of their source's section. Ties keep the config order. Read from CONFIG on
 * every call (a test may change a skin), never stored.
 */
export function skinOrder() {
  const rows = SKIN_IDS.map((id, index) => {
    const own = sourceSection(id);
    const weight = bonusWeight(id);
    const section = weight > 0 ? 'bonus' : own;
    return { id, key: [SKIN_SECTIONS.indexOf(section), weight, SKIN_SECTIONS.indexOf(own), ...placeInSection(id, own), index] };
  });
  rows.sort((a, b) => {
    for (let i = 0; i < a.key.length; i++) {
      const d = cmp(a.key[i], b.key[i]);
      if (d) return d;
    }
    return 0;
  });
  return rows.map((r) => r.id);
}

export function skinsView(profile, now) {
  const credits = creditsOf(profile);
  const selected = selectedSkinId(profile);
  const season = currentSeason(profile, now);
  // 2.1: in the display order (skinOrder) – the menu's skin bar takes its owned skins from this list
  return skinOrder().filter((id) => ownsSkin(profile, id) || !notYetInPass(id, season)).map((id) => {
    const def = CONFIG.cosmetics.skins[id];
    const owned = ownsSkin(profile, id);
    const cost = skinCost(id);
    const missing = !owned && cost !== null && credits < cost ? cost - credits : 0;
    const effect = skinEffect(id);
    const bonus = skinBonus(id);
    const section = skinSection(id);
    return {
      id,
      section, // 2.2.1: the shop list's section (SKIN_SECTIONS) and its heading ('' for Werkslack's)
      sectionText: SECTION_TEXT[section],
      name: def.name,
      desc: def.desc,
      color: def.color || null,
      trail: def.trail || def.color || null,
      effect, // 2.0
      effectText: effectText(effect),
      bonus, // 2.1: what the skin adds to a run while worn ({ damage?, maxHp? } shares) | null
      bonusText: bonusText(bonus),
      owned,
      selected: id === selected,
      source: def.source,
      sourceText: sourceText(id, season),
      product: typeof def.product === 'string' ? def.product : null, // 2.0: a real-money skin's product id
      cost,
      costText: cost === null ? null : fmtInt(cost),
      affordable: !owned && cost !== null && credits >= cost,
      missing,
      missingText: missing > 0 ? fmtInt(missing) : null,
    };
  });
}

export function rewardText(reward, opts) {
  if (!isObj(reward)) return '';
  const parts = [];
  const credits = Number(reward.credits);
  if (Number.isFinite(credits) && credits > 0) parts.push(t('{0} Credits', fmtInt(credits)));
  const def = skinDef(reward.skin);
  if (def) {
    const owned = isObj(opts) && opts.owned === true;
    const dup = owned ? duplicateCredits() : 0;
    if (!owned) parts.push(t('Skin „{0}“', def.name));
    else if (dup > 0) parts.push(t('Skin „{0}“ – besitzt du (+{1} Credits)', def.name, fmtInt(dup)));
    else parts.push(t('Skin „{0}“ – besitzt du', def.name));
  }
  const xp = Number(reward.passXp);
  if (Number.isFinite(xp) && xp > 0) parts.push(t('{0} Pass-XP', fmtInt(xp)));
  // 2.2 relics: a title is shown, never paid (rewards.grantReward ignores it)
  if (typeof reward.title === 'string' && reward.title) parts.push(t('Titel „{0}“', reward.title));
  return parts.join(' + ');
}
