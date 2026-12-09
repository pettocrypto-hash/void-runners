// Player profile v5 (ARCHITECTURE §13.3, §14.4, §26, §31, §37): defaults, stepwise migrations, normalisation and the
// one-time import of the stage-1 localStorage keys. Pure: no DOM, no window, no Date or
// Math.random – callers pass `now` (ms). Persistence itself is core/storage.js;
// createProfileStorage() wires the two together for main.js.
//
//   PROFILE_VERSION = 5 · SAVE_KEY = 'voidrunners.save' · MAX_CREDITS = 999999999 · NAME_MAX = 16
//   RECENT_RUNS = 50 (booked run ids kept in recentRunIds)
//   LEGACY_KEYS = { settings: 'voidrunners.settings', hints: 'voidrunners.hints' }
//   DEFAULT_SETTINGS · HINT_IDS
//   defaultProfile(now = 0) → Profile
//   migrateProfile(raw, fromVersion, { now }?) → Profile   stepwise n → n+1, then normalizeProfile
//   normalizeProfile(p, { now }?) → Profile                new object, never throws (rules below)
//   readLegacy(backend = localStorage) → { version: 0, settings?, hints? } | null
//   createProfileStorage({ backend?, now?, onError?, debounceMs? }) → Storage (core/storage.js API)
//                                    now: ms number or () → ms (new profiles, migration, first
//                                    mining time); clear() also removes the stage-1 keys
//   touchProfile(profile, now) → profile                   updatedAt = now (and lastSeenAt follows)
//   touchClock(profile, now) → lastSeenAt                  lastSeenAt = max(lastSeenAt, now)
//   setSetting(profile, key, value) → boolean              sanitised write, true = changed
//   markHint(profile, id) → boolean                        true = newly learned (in-game hints)
//   normalizeName(v) → string | null · setProfileName(profile, name) → boolean (true = changed)
//   normalizeRunId(v) → string | number | null
//   compareEntries(a, b) → board order of daily entries (score ↓, then the earlier attempt)
//   isFreeCharacter(id) → boolean · freeCharacterIds() → [id] · defaultCharacterId() → id
//   MAX_MASTERY_XP (2.1: the most XP one runner or weapon holds)
//
// Profile v5 = { version: 5, createdAt, updatedAt (ms), credits, heat, bestHeat,
//   upgrades: { [id]: level } (every CONFIG.shop.upgrades id, 0 = not bought),
//   overclock: n (stage 4, bought Kernboost levels 0..CONFIG.shop.overclock.maxLevel; added by the
//              normalisation like every new field; 2.0: levels above the cap of 25 are refunded),
//   boostUntil: ms (2.0 credit booster: active while > now; 0 = none),
//   abilities: { [id]: level } (2.0 Phase 5: every CONFIG.abilities.order id, 1..CONFIG.abilities.maxLevel;
//              level 1 is free and owned by everyone, the SPEZIAL tab sells 2..max; an older save gets
//              level 1 each),
//   overclockOpen: boolean (2.0: Kernboost unlocked for good – new upgrades never lock it again, shop.js
//              overclockUnlocked. Set by the purchase that completes the shop (shop.buyUpgrade →
//              markOverclockOpen, 2.0.4), by buyOverclock (2.0.4), by every load when every upgrade is at
//              max or a Kernboost level is bought (2.0.4), and by the step 2 → 3 for a 1.1.2 save whose
//              16 upgrades were at max. A version that adds an upgrade or raises a maxLevel needs its own
//              step for the saves of the version before – tests/kernboost.test.mjs, ARCHITECTURE §26),
//   characters: [id] (owned, CONFIG order, free ones always), weapons: [id] (bought arsenal weapons),
//   selected: { character, zone, abyss (2.2 A: the menu's DER ABGRUND tile chosen – true only while the abyss is
//             open, abyss.abyssUnlocked; zone stays the zone the player chose) }, zonesUnlocked (1..zones),
//   stats: { runs, deaths, extractions, kills, playTime (s), creditsEarned, bossKills, miniBossKills,
//            chestsOpened, evolutions, dailyRuns, loginClaims, missionsDone, adsWatched,
//            novaUses, dashUses, stormUses (2.0 Phase 6: special abilities used over all runs) },
//   best: { time (s), kills, level, combo, credits (kept) },
//   zoneBest: [{ time, credits, cleared, extractions, extractHeat }] (2.0 Phase 6: extractions = count
//             of extractions in that zone, extractHeat = the highest heat an extraction there started
//             at; both 0 in an older save – they count from this version on),
//   lastRunId: null, recentRunIds: [runId] (2.0: the last RECENT_RUNS booked run ids, oldest first, lastRunId
//             included – progression.js refuses each of them; an older save starts the ring with its lastRunId),
//   settings: { music, sfx, vibration, control: 'fixed' | 'float' | 'trail', showFps,
//             autoAbility, musicVol, sfxVol (2.0 Phase 7: slider 0..1 in steps of 0.05, default 1),
//             quality: 'auto' | 'max' | 'high' | 'medium' | 'low' (2.0 Phase 8; 'max' 2.0.1), stickRight (2.0: stick right, buttons left),
//             orientation: 'landscape' | 'portrait' (2.0: "Ausrichtung", menu only; 2.1: landscape is the default),
//             landscapeDefault: true (2.1: the save has been through the change to the landscape default – a save
//             without it opens once in landscape, see DEFAULT_SETTINGS),
//             lang: 'auto' | 'de' | 'en' (2.0: "Sprache", menu only; 'auto' = the device's language) },
//   hints: { move, portal, boss, chest, death } (+ further learned flags the engine sets),
//   // stage 3 (§14.4)
//   name: null | string (≤ NAME_MAX), lastSeenAt (ms, the largest time ever seen),
//   daily: { lastRewardDay: utcDay | null, days, boards: { [utcDay]: [entry] }, best: { [utcDay]: score },
//            tries?: { day: utcDay, n } (2.1.2: daily runs started on the latest day played, meta/daily.dailyTries) },
//   login: { lastDay: localDay | null, claims },
//   missions: { day: localDay | null, list: [{ id, tier, progress, done, paid? }], swaps },
//             (paid, 2.1: the credits a done mission paid – only shown; missing on missions from before 2.1)
//   mining: { lastAt (ms) },
//   collection: { weapons: { id: true }, evolutions: { id: true }, passives: { id: true }, enemies: { type: kills },
//                 abilities: { id: true } (2.0 Phase 6) },
//   achievements: { [id]: unlockedAtMs (≥ 1) },
//   pass: { season, xp, premium, claimed: { free: [tier], premium: [tier] } },
//   cosmetics: { owned: ['default', …], selected },
//   purchases: { noads, starter, passSeasons: [season], tx: [token] }  (tx 2.0: credited credit-pack purchases),
//   ads: { runsSinceInterstitial, offerShown: { starter }, doubled: runId | null },
//   seen: { missions: localDay | null, achievements: n, collection: n },   (menu badges, §14.7)
//   // 2.1 (§31)
//   mastery: { runners: { [characterId]: xp }, weapons: { [weaponId]: xp } } (raw XP, whole numbers; every runner
//             and weapon of this build has its entry, 0 = none; meta/mastery.js turns XP into levels. Cosmetic
//             only, never read by the shop or Kernboost),
//   weekly: { lastRewardWeek: weekKey | null (the newest week a tier was paid for – a clock turned back never
//             pays an older week), tierWeeks: [n] (weeks in which tier 1, 2, 3 was reached; outlives the history),
//             weeks: { [weekKey]: { tier (highest tier paid, 0..weekly.tiers), best (score), runs (finished
//             attempts), board: [entry] } } (the newest weekly.historyWeeks weeks, newest first) },
//   // 2.2 (§37)
//   relics: { selected: relicId | null (the relic worn in the next run, saved like the zone; whether it is
//             unlocked is checked where it is worn – meta/relics.js), wins: { [relicId]: n } (extractions after the
//             zone boss while wearing it; only counts > 0 are stored) } – the unlocks are never stored: they follow
//             from the achievements (CONFIG.relics[id].unlock) }
//   // 2.2 A (§39)
//   abyss: { best (the deepest depth reached, 0..999), time (s: the longest time on that depth, 0..86.400), runs
//            (abyss runs booked), exits (of them through a golden portal) } – whole numbers (meta/abyss.js); the
//            frame and the title of a depth are derived from best, never stored
//   weekKey = the UTC day key of the week's Monday
// entry = { score, time, kills, level, extracted, characterId, zoneIndex, at, name }
//
// normalizeProfile: deep merge with the defaults; wrong types → default; credits integer
// 0..MAX_CREDITS; heat / bestHeat integer 0..CONFIG.heat.max (bestHeat ≥ heat); upgrade levels
// integer 0..maxLevel; unknown ids dropped; free characters always owned; `weapons` only holds
// arsenal weapons (CONFIG.weapons[id].unlock > 0); the selected character must be owned (else the
// first free one), the selected zone unlocked (else the highest unlocked); a cleared zone keeps the
// next zone unlocked, but only along the chain (zone i counts only once zone i is unlocked itself,
// so a stray cleared flag on a locked zone – a daily boss kill there – skips nothing and is reset);
// runs ≥ deaths + extractions; extra hint flags survive if they are `true`.
// Stage 3: day keys must be real dates ('YYYY-MM-DD'), else null; daily boards keep the
// daily.boardSize best entries per day (score ↓, earlier first) and only the daily.historyDays most
// recent days (best[day] ≥ the board's top score); missions only known pool ids (no id twice, at
// most missions.perDay, tier clamped to the pool's tiers, progress 0..target; a list without a day is
// dropped); mining.lastAt 0 = never set → `now` of this load (the first load starts the mining bot);
// lastSeenAt = max(stored, updatedAt, now); collection only known ids with `true` / a positive count
// (enemies: kills); achievements only known ids, unlocked time ≥ 1 (`true` → 1); pass tiers integers
// 1..pass.tiers, unique and sorted, premium also when the season was bought; cosmetics own 'default'
// plus known skins (config order), the selection must be owned; purchases booleans, passSeasons
// integers ≥ 1; ads counters ≥ 0, doubled = a run id or null; the four new stats are counts.
// 2.0: ability levels integer 1..abilities.maxLevel (missing / broken → 1), unknown ids dropped;
// recentRunIds valid run ids, each once, the newest RECENT_RUNS, lastRunId always among them.
// 2.1: mastery XP whole numbers 0..MAX_MASTERY_XP, unknown ids dropped; weekly only real Mondays as week keys,
// the newest weekly.historyWeeks of them, tier 0..weekly.tiers, the board like a daily board (weekly.boardSize
// entries, best ≥ its top score, runs ≥ its length), tierWeeks never rising from tier to tier.
// 2.2: relics.selected a relic of CONFIG.relics.order (else null), relics.wins whole counts 1..MAX_COUNT of known
// relics only (0 and junk dropped); a future save also keeps a selected id and wins of relics this build does not know.
// 2.2 A: abyss whole numbers (best ≤ 999, time ≤ 86.400 s and 0 without a depth, runs ≥ exits); selected.abyss true
// only while TEMPEST is beaten (zoneBest[3].cleared after the chain above); a future save keeps unknown fields of the
// block.
// Future saves (version > PROFILE_VERSION, e.g. after an app rollback) are never wiped: their
// version, unknown top-level fields, unknown ids and upgrade / ability levels above today's maximum
// are kept (shop.js clamps when reading); only what this version uses is made safe.
import { CONFIG } from '../config.js';
import { createStorage, getDefaultBackend } from '../core/storage.js';
import { dayIndex, isDayKey } from '../core/time.js';
import { abyssUnlocked, normAbyssBlock } from './abyss.js';

// 3 = 2.0 (Phase 9). The step 2 → 3 renames nothing: 2.0's fields (abilities, the new settings and
// stats, zone 4, the extraction records) come from the normalisation. The number itself matters for
// a rollback: 1.1.2 (version 2) treats a version-3 save as "future" and keeps every field it does
// not know instead of normalising it away (tests/saves.test.mjs with real 1.1.2 saves).
// 4 = 2.1. The step 3 → 4 renames nothing and shortens no list either: it only starts the mastery of a save
// from before 2.1 (MIGRATIONS[3]); the blocks `mastery` and `weekly` themselves come from the normalisation.
// Again the number is what protects the way back: 2.0.x (version 3) and an old web-demo tab keep both blocks
// of a version-4 save untouched. Without the step they would drop them, and the return to 2.1 would start the
// mastery again and pay this week's tier a second time (tests/saves-2.0.4.test.mjs with real 2.0.4 saves).
// 5 = 2.2 (relics, PLAN-2.2.md §2). The step 4 → 5 renames nothing and shortens no list; new are the block `relics`
// (from the normalisation) and five achievement ids at the end of CONFIG.achievements. The number protects the way
// back: 2.1.x (version 4) treats a version-5 save as "future" and keeps both – without the step it would drop the
// block and the five unknown ids, and the return to 2.2 would lose the relic wins and the choice. 2.2 A adds the block
// `abyss`, `selected.abyss` and five more achievement ids (abyss5–abyss25) under the same unpublished number: 2.1.x keeps
// the block and the ids of a version-5 save (only the menu choice selected.abyss is rebuilt away – a choice, no progress).
export const PROFILE_VERSION = 5;
// The upgrades of 1.1.2 (its Kernboost unlocked once these were at max; 2.0 added three more).
export const UPGRADES_112 = Object.freeze(['hp', 'damage', 'speed', 'cooldown', 'magnet', 'armor', 'regen', 'crit', 'area', 'xp', 'credits', 'luck', 'retention', 'reroll', 'revive', 'mining']);
export const SAVE_KEY = 'voidrunners.save';
export const LEGACY_KEYS = Object.freeze({ settings: 'voidrunners.settings', hints: 'voidrunners.hints' });
export const MAX_CREDITS = 999999999;
export const NAME_MAX = 16;
// 2.0: booked runs remembered against a second credit (recentRunIds) – lastRunId alone remembered only
// the last one, so a run continued in two windows was credited again once another run came in between.
// 50 ids (≈ 1 KB) outlast a long day of play.
export const RECENT_RUNS = 50;
// 2.0 Phase 5: autoAbility – „Spezial automatisch" (NOVA / STORM fire on their own; off by default)
// stickRight (2.0): „Joystick rechts" – the fixed stick bottom right, the ability buttons bottom left
export const DEFAULT_SETTINGS = Object.freeze({ music: true, sfx: true, vibration: true, control: 'fixed', showFps: false, autoAbility: false, musicVol: 1, sfxVol: 1, quality: 'auto', stickRight: false, orientation: 'landscape', lang: 'auto', landscapeDefault: true });
// 2.1 (user decision 04.12.2026): landscape is the default, portrait the option. Every 2.0.x save stores
// 'portrait' whether the player chose it or not, so a stored value alone says nothing: `landscapeDefault` marks a
// save that has been through the change. A save without the mark opens ONCE in landscape (normalizeProfile sets
// the mark); from then on "Ausrichtung" is the player's own choice again and is never touched.
// 2.0: "Sprache" – 'auto' (the device decides, core/i18n.js) until the player picks one
const langOf = (v) => (v === 'de' || v === 'en' ? v : 'auto');
// 2.0: "Ausrichtung" – the app's orientation, chosen in the settings only (never by turning the phone)
// (2.1: anything unknown is the default, landscape)
const orientationOf = (v) => (v === 'portrait' ? 'portrait' : 'landscape');
// 2.0 Phase 8: „Grafik" – 'auto' follows the device (render/quality.js), the others fix a level
export const QUALITY_SETTINGS = Object.freeze(['auto', 'max', 'high', 'medium', 'low']); // 2.0.1: + 'max' (full resolution)
const qualityOf = (v) => (QUALITY_SETTINGS.includes(v) ? v : 'auto');
// 2.0 Phase 7: the volume sliders (0..1, steps of 0.05); anything else is full volume
const VOL_KEYS = new Set(['musicVol', 'sfxVol']);
export function volumeOf(v) {
  return typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, Math.round(v * 20) / 20)) : 1;
}
/** Joystick kinds (src/core/input.js). The pre-1.0 default 'follow' – and anything unknown – loads
 *  as the fixed stick, the 1.0 default. */
export const CONTROL_MODES = Object.freeze(['fixed', 'float', 'trail']);
const controlMode = (v) => (CONTROL_MODES.includes(v) ? v : DEFAULT_SETTINGS.control);
export const HINT_IDS = Object.freeze(['move', 'portal', 'boss', 'chest', 'death']);

const STAT_KEYS = [
  'runs', 'deaths', 'extractions', 'kills', 'playTime', 'creditsEarned', 'bossKills', 'miniBossKills', 'chestsOpened', 'evolutions',
  'dailyRuns', 'loginClaims', 'missionsDone', 'adsWatched',
  'novaUses', 'dashUses', 'stormUses', // 2.0 Phase 6
];
const BEST_KEYS = ['time', 'kills', 'level', 'combo', 'credits'];
const COLLECTION_KEYS = ['weapons', 'evolutions', 'passives', 'enemies', 'abilities']; // = collection.js COLLECTION_CATEGORIES
// 2.0: derived from CONFIG.bosses (every entry with hp)
const BOSS_IDS = Object.keys(CONFIG.bosses).filter((k) => CONFIG.bosses[k] !== null && typeof CONFIG.bosses[k] === 'object' && typeof CONFIG.bosses[k].hp === 'number');
const DEFAULT_SKIN = 'default';
const MAX_COUNT = Number.MAX_SAFE_INTEGER;
const MAX_TIME_MS = 8.64e15; // largest valid timestamp
const MAX_RUN_TIME = 1e7; // s
const KEEP_LEVEL_MAX = 99; // future saves: upgrade levels kept up to this (readers clamp to maxLevel)
const KEEP_OVERCLOCK_MAX = 1000; // Kernboost levels: the shop's sanity cap
const MAX_LIST = 256; // entries read from id lists (corrupt saves can hold anything)
const MAX_EXTRA_HINTS = 64;
const MAX_RUN_ID = 128; // characters
const MAX_SEASON = 100000;
const MAX_ADS_COUNTER = 1e6;
export const MAX_MASTERY_XP = 1e9; // far beyond the last level (18.000): a broken save cannot overflow a sum
const ID_RE = /^[A-Za-z0-9_.-]{1,40}$/;
// invisible / control characters a display name must not carry (zero-width, bidi overrides …)
const NAME_STRIP_RE = /[\u0000-\u001f\u007f-\u009f\u00ad\u061c\u115f\u1160\u180e\u200b-\u200f\u202a-\u202e\u2060-\u206f\u3164\ufe00-\ufe0f\ufeff\uffa0]/g;

// Stepwise migrations: MIGRATIONS[n] turns a version-n document into version n + 1;
// normalizeProfile fills in everything else.
const MIGRATIONS = [
  // 0 → 1: stage-1 data (only settings + hints, see readLegacy) or a save without a version.
  // Both keep their names in v1, so the deep merge with the defaults does the rest.
  (d) => {
    const out = { ...d };
    if (isObj(d.settings)) out.settings = { ...d.settings };
    if (isObj(d.hints)) out.hints = { ...d.hints };
    return out;
  },
  // 1 → 2 (stage 3): the new blocks (daily, login, missions, mining, collection, achievements, pass,
  // cosmetics, purchases, ads, seen, name, lastSeenAt) come from the defaults; lastSeenAt starts at
  // the last write, mining.lastAt at this load (normalizeProfile). Nothing of v1 is renamed.
  (d) => {
    const out = { ...d };
    if (isObj(d.stats)) out.stats = { ...d.stats };
    return out;
  },
  // 2 → 3 (2.0): no id renamed, no list shortened; credits, upgrades, runners, weapons, skins, zones,
  // records, daily, pass and purchases stay as they are. New: abilities (level 1 each), settings
  // autoAbility / musicVol / sfxVol / quality, stats novaUses / dashUses / stormUses, zone 4
  // (unlocked by the zone-3 clear, along the chain), zoneBest extractions / extractHeat (0), the
  // collection's abilities – all from the defaults in normalizeProfile.
  (d) => {
    const out = { ...d };
    for (const k of ['settings', 'stats', 'upgrades', 'abilities', 'best', 'hints', 'selected']) if (isObj(d[k])) out[k] = { ...d[k] };
    if (Array.isArray(d.zoneBest)) out.zoneBest = d.zoneBest.map((z) => (isObj(z) ? { ...z } : z));
    // Kernboost stays open for a 1.1.2 player who had it (user decision 02.12.2026): its 16 upgrades at
    // max, or Kernboost levels bought – the three new upgrades of 2.0 never lock it again
    const up = isObj(d.upgrades) ? d.upgrades : {};
    const had = UPGRADES_112.every((id) => !CONFIG.shop.upgrades[id] || clampInt(up[id], 0, KEEP_LEVEL_MAX, 0) >= upgradeMax(id));
    if (had || clampInt(d.overclock, 0, KEEP_OVERCLOCK_MAX, 0) > 0) out.overclockOpen = true;
    return out;
  },
  // 3 → 4 (2.1): no id renamed, no list shortened; everything of 2.0.x stays as it is. New: the blocks
  // `mastery` and `weekly`, from the defaults in normalizeProfile. One thing only this step can do: a save
  // from before 2.1 starts its mastery with what the save proves (seedMastery). It runs once – the step only
  // ever sees a save of version ≤ 3, and 2.0.x keeps the block of a version-4 save on the way back.
  // 2.1 adds no shop upgrade, so nothing here touches Kernboost (a version that does: ARCHITECTURE §29 A).
  (d) => {
    const out = { ...d };
    out.mastery = seedMastery(d);
    return out;
  },
  // 4 → 5 (2.2): empty – no id renamed, no list shortened; everything of 2.1.x stays as it is. The blocks `relics`
  // and (2.2 A) `abyss` come from the defaults in normalizeProfile, the relic and abyss achievements unlock by play. The step exists for its
  // number (the way back, PROFILE_VERSION). 2.2 adds no shop upgrade, so nothing here touches Kernboost (§29 A).
  (d) => ({ ...d }),
];

const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

function isObj(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

/** Number from a number or a numeric string, else NaN. */
function toNum(v) {
  if (typeof v === 'number') return v;
  if (typeof v === 'string' && v.trim() !== '') return Number(v);
  return NaN;
}

/** Floored integer clamped to [min, max]; NaN / ±Infinity / wrong type → fallback. */
function clampInt(v, min, max, fallback) {
  const n = toNum(v);
  if (!Number.isFinite(n)) return fallback;
  const i = Math.floor(n);
  return i < min ? min : i > max ? max : i;
}

function clampNum(v, min, max, fallback) {
  const n = toNum(v);
  if (!Number.isFinite(n)) return fallback;
  return n < min ? min : n > max ? max : n;
}

const round1 = (v) => Math.round(v * 10) / 10;
const round2 = (v) => Math.round(v * 100) / 100;

/** Key usable as an object key from save data (no prototype tricks). */
function safeKey(k) {
  return typeof k === 'string' && ID_RE.test(k) && k !== '__proto__' && k !== 'constructor' && k !== 'prototype';
}

function nowOf(opts) {
  const n = isObj(opts) ? toNum(opts.now) : NaN;
  return Number.isFinite(n) && n >= 0 && n <= MAX_TIME_MS ? Math.floor(n) : 0;
}

function heatMax() {
  const m = Math.floor(toNum(CONFIG.heat && CONFIG.heat.max));
  return m > 0 ? m : 0;
}

function upgradeMax(id) {
  const def = CONFIG.shop.upgrades[id];
  const m = Math.floor(toNum(def.maxLevel));
  return m > 0 ? m : Array.isArray(def.cost) ? def.cost.length : 0;
}

/** 2.0 Phase 5: ability ids in config order (CONFIG.abilities.order, only ids with a definition). */
function abilityIds() {
  const A = isObj(CONFIG.abilities) ? CONFIG.abilities : null;
  if (!A || !Array.isArray(A.order)) return [];
  return A.order.filter((id, i) => safeKey(id) && isObj(A[id]) && A.order.indexOf(id) === i);
}

/** Highest ability level of the config (CONFIG.abilities.maxLevel, like shop.js); at least 1. */
function abilityMax() {
  const m = Math.floor(toNum(isObj(CONFIG.abilities) ? CONFIG.abilities.maxLevel : NaN));
  return m > 1 ? Math.min(KEEP_LEVEL_MAX, m) : 1;
}

/** 2.0: what Kernboost levels from..to-1 cost (shop.js overclockCost: baseCost × growth^level, rounded to 100). */
function overclockRefund(from, to) {
  const def = isObj(CONFIG.shop.overclock) ? CONFIG.shop.overclock : null;
  if (!def) return 0;
  let sum = 0;
  for (let l = from; l < to && sum < MAX_CREDITS; l++) sum += Math.round((toNum(def.baseCost) * Math.pow(toNum(def.growth), l)) / 100) * 100;
  return Number.isFinite(sum) ? Math.min(MAX_CREDITS, sum) : MAX_CREDITS;
}

/**
 * 2.0 credit booster (CONFIG.boost, products.booster7): { active, until, msLeft, daysLeft, multiplier }
 * at `now` – the run's kept credits × multiplier while active.
 */
export function boostInfo(profile, now) {
  const until = isObj(profile) && Number.isFinite(Number(profile.boostUntil)) ? Number(profile.boostUntil) : 0;
  const t = Number(now);
  const msLeft = Number.isFinite(t) ? Math.max(0, until - t) : 0;
  const mul = isObj(CONFIG.boost) && Number(CONFIG.boost.multiplier) > 1 ? Number(CONFIG.boost.multiplier) : 1;
  return { active: msLeft > 0 && mul > 1, until, msLeft, daysLeft: Math.ceil(msLeft / 86400000), multiplier: msLeft > 0 ? mul : 1 };
}

/** Highest Kernboost level of the config (CONFIG.shop.overclock.maxLevel, like shop.js). */
function overclockMax() {
  const def = isObj(CONFIG.shop.overclock) ? CONFIG.shop.overclock : null;
  const m = def ? Math.floor(toNum(def.maxLevel)) : 0;
  return m > 0 ? Math.min(KEEP_OVERCLOCK_MAX, m) : 0;
}

function masterySeed(key) {
  const s = isObj(CONFIG.mastery) && isObj(CONFIG.mastery.seed) ? CONFIG.mastery.seed : {};
  return clampInt(s[key], 0, MAX_MASTERY_XP, 0);
}

/**
 * The mastery a save from before 2.1 starts with (step 3 → 4, PLAN-2.1 §3): every weapon in the collection
 * book mastery.seed.weapon XP, one whose evolution is in the book mastery.seed.evolved XP, and – once a run
 * was played – every owned runner mastery.seed.runner XP. More would be invented: the game kept no run history
 * per runner or weapon. Reads the raw save, so everything is checked; an XP value already there is never lowered.
 */
function seedMastery(d) {
  const had = isObj(d.mastery) ? d.mastery : {};
  const out = { runners: isObj(had.runners) ? { ...had.runners } : {}, weapons: isObj(had.weapons) ? { ...had.weapons } : {} };
  const raise = (map, id, xp) => {
    if (xp > clampInt(hasOwn(map, id) ? map[id] : 0, 0, MAX_MASTERY_XP, 0)) map[id] = xp;
  };
  const col = isObj(d.collection) ? d.collection : {};
  const weapons = isObj(col.weapons) ? col.weapons : {};
  const evolutions = isObj(col.evolutions) ? col.evolutions : {};
  for (const id in CONFIG.weapons) if (hasOwn(weapons, id) && weapons[id] === true) raise(out.weapons, id, masterySeed('weapon'));
  for (const id in CONFIG.evolutions) {
    const evo = CONFIG.evolutions[id];
    if (!hasOwn(evolutions, id) || evolutions[id] !== true || !isObj(evo) || typeof evo.weapon !== 'string' || !hasOwn(CONFIG.weapons, evo.weapon)) continue;
    raise(out.weapons, evo.weapon, masterySeed('evolved'));
  }
  const runs = clampInt(isObj(d.stats) ? d.stats.runs : 0, 0, MAX_COUNT, 0);
  if (runs > 0) {
    const owned = new Set(freeCharacterIds());
    if (Array.isArray(d.characters)) for (let i = 0; i < d.characters.length && i < MAX_LIST; i++) if (isCharacter(d.characters[i])) owned.add(d.characters[i]);
    for (const id of owned) raise(out.runners, id, masterySeed('runner'));
  }
  return out;
}

function isCharacter(id) {
  return typeof id === 'string' && hasOwn(CONFIG.characters, id);
}

function isArsenalWeapon(id) {
  return typeof id === 'string' && hasOwn(CONFIG.weapons, id) && toNum(CONFIG.weapons[id].unlock) > 0;
}

/** Positive integer from config (`fallback` when missing / broken), capped at `max`. */
function cfgInt(v, fallback, max) {
  const n = Math.floor(toNum(v));
  return Number.isFinite(n) && n > 0 ? Math.min(max, n) : fallback;
}

function boardSize() {
  return cfgInt(CONFIG.daily && CONFIG.daily.boardSize, 10, 100);
}

function historyDays() {
  return cfgInt(CONFIG.daily && CONFIG.daily.historyDays, 14, 400);
}

function weeklyBoardSize() {
  return cfgInt(isObj(CONFIG.weekly) ? CONFIG.weekly.boardSize : 0, 10, 100);
}

function weeklyHistory() {
  return cfgInt(isObj(CONFIG.weekly) ? CONFIG.weekly.historyWeeks : 0, 8, 520);
}

/** Reward tiers of the weekly challenge (the profile stores the highest tier paid per week). */
function weeklyTiers() {
  const list = isObj(CONFIG.weekly) && Array.isArray(CONFIG.weekly.tiers) ? CONFIG.weekly.tiers : [];
  return Math.min(list.length, KEEP_LEVEL_MAX);
}

function missionsPerDay() {
  return cfgInt(CONFIG.missions && CONFIG.missions.perDay, 3, 10);
}

function passTiers() {
  return cfgInt(CONFIG.pass && CONFIG.pass.tiers, 1, 1000);
}

function missionDef(id) {
  const pool = CONFIG.missions && Array.isArray(CONFIG.missions.pool) ? CONFIG.missions.pool : [];
  for (let i = 0; i < pool.length; i++) if (isObj(pool[i]) && pool[i].id === id) return pool[i];
  return null;
}

/** Characters without a price (VEX) are owned by everybody. */
export function isFreeCharacter(id) {
  return isCharacter(id) && !(toNum(CONFIG.characters[id].cost) > 0);
}

export function freeCharacterIds() {
  return Object.keys(CONFIG.characters).filter(isFreeCharacter);
}

export function defaultCharacterId() {
  return freeCharacterIds()[0] || Object.keys(CONFIG.characters)[0] || 'vex';
}

/** Run ids are strings (≤ 128 chars) or finite numbers; anything else → null. */
export function normalizeRunId(v) {
  if (typeof v === 'string') return v.length > 0 && v.length <= MAX_RUN_ID ? v : null;
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  return null;
}

/**
 * 2.0: the ring of booked run ids (recentRunIds) – valid ids only, each once, the newest RECENT_RUNS.
 * A save without a ring (1.1.2, an early 2.0) starts it with its lastRunId, so that run stays refused.
 */
function runIdRing(list, last) {
  const out = [];
  for (const v of Array.isArray(list) ? list.slice(-MAX_LIST) : []) {
    const id = normalizeRunId(v);
    if (id !== null && id !== last && !out.includes(id)) out.push(id);
  }
  if (last !== null) out.push(last); // the newest booked run: always in, always last (never trimmed)
  return out.length > RECENT_RUNS ? out.slice(out.length - RECENT_RUNS) : out;
}

/**
 * Display name for the leaderboard: invisible / control characters removed, white space collapsed,
 * at most NAME_MAX characters (code points); empty or not a string → null.
 */
export function normalizeName(v) {
  if (typeof v !== 'string') return null;
  let s = typeof v.normalize === 'function' ? v.normalize('NFC') : v;
  s = s.replace(NAME_STRIP_RE, '').replace(/\s+/g, ' ').trim();
  const chars = Array.from(s);
  if (chars.length > NAME_MAX) s = chars.slice(0, NAME_MAX).join('').trim();
  return s ? s : null;
}

export function setProfileName(profile, name) {
  if (!isObj(profile)) return false;
  const n = normalizeName(name);
  if (n === null || profile.name === n) return false;
  profile.name = n;
  return true;
}

export function defaultProfile(now = 0) {
  const t = nowOf({ now });
  const upgrades = {};
  for (const id in CONFIG.shop.upgrades) upgrades[id] = 0;
  const stats = {};
  for (const k of STAT_KEYS) stats[k] = 0;
  const best = {};
  for (const k of BEST_KEYS) best[k] = 0;
  const hints = {};
  for (const k of HINT_IDS) hints[k] = false;
  const abilities = {};
  for (const id of abilityIds()) abilities[id] = 1; // level 1 is everyone's
  return {
    version: PROFILE_VERSION,
    createdAt: t,
    updatedAt: t,
    credits: 0,
    heat: 0,
    bestHeat: 0,
    upgrades,
    overclock: 0,
    abilities,
    overclockOpen: false,
    characters: freeCharacterIds(),
    weapons: [],
    selected: { character: defaultCharacterId(), zone: 0, abyss: false }, // 2.2 A: abyss – the DER ABGRUND tile
    zonesUnlocked: 1,
    stats,
    best,
    zoneBest: CONFIG.zones.map(() => ({ time: 0, credits: 0, cleared: false, extractions: 0, extractHeat: 0 })),
    lastRunId: null,
    recentRunIds: [], // 2.0: booked run ids, oldest first (see RECENT_RUNS)
    settings: { ...DEFAULT_SETTINGS },
    hints,
    name: null,
    lastSeenAt: t,
    daily: { lastRewardDay: null, days: 0, boards: {}, best: {} },
    login: { lastDay: null, claims: 0 },
    missions: { day: null, list: [], swaps: 0 },
    mining: { lastAt: t },
    collection: { weapons: {}, evolutions: {}, passives: {}, enemies: {}, abilities: {} },
    achievements: {},
    pass: { season: 0, xp: 0, premium: false, claimed: { free: [], premium: [] } },
    cosmetics: { owned: [DEFAULT_SKIN], selected: DEFAULT_SKIN },
    purchases: { noads: false, starter: false, passSeasons: [], tx: [] },
    boostUntil: 0, // 2.0 credit booster (ms; active while > now)
    ads: { runsSinceInterstitial: 0, offerShown: { starter: false }, doubled: null },
    seen: { missions: null, achievements: 0, collection: 0 },
    // 2.1 (appended, so the fields of 2.0 keep their place in the save)
    mastery: normMastery(null, false),
    weekly: normWeekly(null, false),
    // 2.2 relics (appended likewise; a top-level block, because normalizeProfile rebuilds `selected`)
    relics: { selected: null, wins: {} },
    // 2.2 A: DER ABGRUND (appended likewise)
    abyss: normAbyssBlock(null),
  };
}

/** Owned ids of `list` in the order of `order`; unknown ids appended only when `keepUnknown`. */
function idList(list, order, isKnown, base, keepUnknown) {
  const owned = new Set(base);
  const extra = [];
  if (Array.isArray(list)) {
    const n = Math.min(list.length, MAX_LIST);
    for (let i = 0; i < n; i++) {
      const id = list[i];
      if (isKnown(id)) owned.add(id);
      else if (keepUnknown && safeKey(id) && extra.indexOf(id) < 0) extra.push(id);
    }
  }
  return order.filter((id) => owned.has(id)).concat(extra);
}

/** A valid day key or null. */
function dayOrNull(v) {
  return isDayKey(v) ? v : null;
}

// ---------------------------------------------------------------------------------------------
// stage-3 blocks

function normEntry(e) {
  const zones = Math.max(1, CONFIG.zones.length);
  return {
    score: clampInt(e.score, 0, MAX_COUNT, 0),
    time: round2(clampNum(e.time, 0, MAX_RUN_TIME, 0)),
    kills: clampInt(e.kills, 0, MAX_COUNT, 0),
    level: clampInt(e.level, 0, MAX_COUNT, 0),
    extracted: e.extracted === true,
    characterId: isCharacter(e.characterId) ? e.characterId : defaultCharacterId(),
    zoneIndex: clampInt(e.zoneIndex, 0, zones - 1, 0),
    at: clampInt(e.at, 0, MAX_TIME_MS, 0),
    name: normalizeName(e.name),
  };
}

/** Board order: score ↓, then the earlier attempt first (stable for equal entries). */
export function compareEntries(a, b) {
  return b.score - a.score || a.at - b.at;
}

function normDaily(src) {
  const d = isObj(src) ? src : {};
  const out = { lastRewardDay: dayOrNull(d.lastRewardDay), days: clampInt(d.days, 0, MAX_COUNT, 0), boards: {}, best: {} };
  // 2.1.2: the attempts of the latest day played (absent in older profiles: no attempt used)
  if (isObj(d.tries) && dayOrNull(d.tries.day) !== null) out.tries = { day: d.tries.day, n: clampInt(d.tries.n, 0, 99, 0) };
  const boards = isObj(d.boards) ? d.boards : {};
  const best = isObj(d.best) ? d.best : {};
  // the most recent historyDays days that hold a board or a best score
  const days = [];
  for (const k in boards) if (isDayKey(k) && Array.isArray(boards[k]) && days.indexOf(k) < 0) days.push(k);
  for (const k in best) if (isDayKey(k) && days.indexOf(k) < 0) days.push(k);
  days.sort((a, b) => dayIndex(b) - dayIndex(a));
  days.length = Math.min(days.length, historyDays());
  const size = boardSize();
  for (const day of days) {
    const list = [];
    const raw = Array.isArray(boards[day]) ? boards[day] : [];
    for (let i = 0; i < raw.length && i < MAX_LIST; i++) if (isObj(raw[i])) list.push(normEntry(raw[i]));
    list.sort(compareEntries);
    if (list.length > size) list.length = size;
    const top = list.length ? list[0].score : 0;
    const b = Math.max(top, clampInt(best[day], 0, MAX_COUNT, 0));
    if (list.length) out.boards[day] = list;
    if (b > 0 || list.length) out.best[day] = b;
  }
  return out;
}

function normLogin(src) {
  const l = isObj(src) ? src : {};
  return { lastDay: dayOrNull(l.lastDay), claims: clampInt(l.claims, 0, MAX_COUNT, 0) };
}

function normMissions(src) {
  const m = isObj(src) ? src : {};
  const out = { day: dayOrNull(m.day), list: [], swaps: clampInt(m.swaps, 0, 99, 0) };
  if (out.day === null) {
    out.swaps = 0; // no day, no list: the next ensureMissions draws today's
    return out;
  }
  const raw = Array.isArray(m.list) ? m.list : [];
  const max = missionsPerDay();
  for (let i = 0; i < raw.length && i < MAX_LIST && out.list.length < max; i++) {
    const e = raw[i];
    if (!isObj(e)) continue;
    const def = missionDef(e.id);
    if (!def || !Array.isArray(def.n) || !def.n.length) continue;
    if (out.list.some((x) => x.id === e.id)) continue;
    const tier = clampInt(e.tier, 0, def.n.length - 1, 0);
    const target = Math.max(0, toNum(def.n[tier]) || 0);
    const done = e.done === true;
    const entry = { id: e.id, tier, progress: done ? target : round2(clampNum(e.progress, 0, target, 0)), done };
    // 2.1: what a done mission paid (missions.js: its reward × the zone factor of that moment) – only shown
    const paid = done ? clampInt(e.paid, 0, MAX_CREDITS, 0) : 0;
    if (paid > 0) entry.paid = paid;
    out.list.push(entry);
  }
  return out;
}

/** collection map: known ids (unknown safe ids too for future saves) → true | positive count. */
function normFlags(src, isKnown, keepUnknown) {
  const out = {};
  if (!isObj(src)) return out;
  let n = 0;
  for (const k in src) {
    if (n >= MAX_LIST) break;
    if (!(isKnown(k) || (keepUnknown && safeKey(k)))) continue;
    const v = src[k];
    if (v === true) out[k] = true;
    else {
      const c = clampInt(v, 0, MAX_COUNT, 0);
      if (c > 0) out[k] = c;
      else continue;
    }
    n++;
  }
  return out;
}

function normCounts(src, isKnown, keepUnknown) {
  const out = {};
  if (!isObj(src)) return out;
  let n = 0;
  for (const k in src) {
    if (n >= MAX_LIST) break;
    if (!(isKnown(k) || (keepUnknown && safeKey(k)))) continue;
    const c = clampInt(src[k], 0, MAX_COUNT, 0);
    if (c > 0) {
      out[k] = c;
      n++;
    }
  }
  return out;
}

function isBossId(id) {
  return BOSS_IDS.indexOf(id) >= 0 && isObj(CONFIG.bosses) && isObj(CONFIG.bosses[id]);
}

function normCollection(src, future) {
  const c = isObj(src) ? src : {};
  const known = {
    weapons: (id) => hasOwn(CONFIG.weapons, id),
    evolutions: (id) => hasOwn(CONFIG.evolutions, id),
    passives: (id) => hasOwn(CONFIG.passives, id),
    enemies: (id) => hasOwn(CONFIG.enemies, id) || isBossId(id),
    abilities: (id) => abilityIds().indexOf(id) >= 0, // 2.0 Phase 6
  };
  const out = {};
  for (const k of COLLECTION_KEYS) out[k] = k === 'enemies' ? normCounts(c[k], known[k], future) : normFlags(c[k], known[k], future);
  return out;
}

function achievementIds() {
  return Array.isArray(CONFIG.achievements) ? CONFIG.achievements.filter((a) => isObj(a) && typeof a.id === 'string').map((a) => a.id) : [];
}

function normAchievements(src, future) {
  const out = {};
  if (!isObj(src)) return out;
  const ids = achievementIds();
  let n = 0;
  for (const k in src) {
    if (n >= MAX_LIST) break;
    if (!(ids.indexOf(k) >= 0 || (future && safeKey(k)))) continue;
    const v = src[k];
    // what achievements.js reads as unlocked: true or a number ≥ 0 – stored as a time ≥ 1
    // ("0 = not yet" never happens); anything else is not unlocked
    if (v !== true && !(typeof v === 'number' && Number.isFinite(v) && v >= 0)) continue;
    out[k] = v === true ? 1 : Math.max(1, Math.min(MAX_TIME_MS, Math.floor(v)));
    n++;
  }
  return out;
}

function intList(src, min, max) {
  const out = [];
  if (!Array.isArray(src)) return out;
  for (let i = 0; i < src.length && i < 1000; i++) {
    const v = src[i];
    if (Number.isInteger(v) && v >= min && v <= max && out.indexOf(v) < 0) out.push(v);
  }
  return out.sort((a, b) => a - b);
}

// 2.0: the purchase tokens of the last credited credit packs (each counts once; oldest dropped)
export const PURCHASE_TX_MAX = 100;
// … each at most this long: Google's purchase tokens are opaque, of no documented length (about 150
// characters today) – 2.0 review: a limit of 200 would have refused a longer one, its pack consumed
export const PURCHASE_TX_LEN = 4096;

function normPurchases(src) {
  const p = isObj(src) ? src : {};
  const seasons = intList(p.passSeasons, 1, MAX_SEASON);
  if (seasons.length > MAX_LIST) seasons.length = MAX_LIST;
  const tx = [];
  if (Array.isArray(p.tx)) {
    for (let i = 0; i < p.tx.length && i < 1000; i++) {
      const t = p.tx[i];
      if (typeof t === 'string' && t.length > 0 && t.length <= PURCHASE_TX_LEN && tx.indexOf(t) < 0) tx.push(t);
    }
  }
  if (tx.length > PURCHASE_TX_MAX) tx.splice(0, tx.length - PURCHASE_TX_MAX);
  return { noads: p.noads === true, starter: p.starter === true, passSeasons: seasons, tx };
}

function normPass(src, purchases, future) {
  const p = isObj(src) ? src : {};
  const claimed = isObj(p.claimed) ? p.claimed : {};
  const max = future ? 1000 : passTiers();
  const season = clampInt(p.season, 0, MAX_SEASON, 0);
  return {
    season,
    xp: clampInt(p.xp, 0, MAX_COUNT, 0),
    premium: p.premium === true || (season >= 1 && purchases.passSeasons.indexOf(season) >= 0),
    claimed: { free: intList(claimed.free, 1, max), premium: intList(claimed.premium, 1, max) },
  };
}

function normCosmetics(src, future) {
  const c = isObj(src) ? src : {};
  const skins = isObj(CONFIG.cosmetics) && isObj(CONFIG.cosmetics.skins) ? CONFIG.cosmetics.skins : {};
  const order = Object.keys(skins);
  if (order.indexOf(DEFAULT_SKIN) < 0) order.unshift(DEFAULT_SKIN);
  const owned = idList(c.owned, order, (id) => typeof id === 'string' && hasOwn(skins, id), [DEFAULT_SKIN], future);
  const sel = c.selected;
  return { owned, selected: typeof sel === 'string' && hasOwn(skins, sel) && owned.indexOf(sel) >= 0 ? sel : DEFAULT_SKIN };
}

function normAds(src) {
  const a = isObj(src) ? src : {};
  const shown = isObj(a.offerShown) ? a.offerShown : {};
  return {
    runsSinceInterstitial: clampInt(a.runsSinceInterstitial, 0, MAX_ADS_COUNTER, 0),
    offerShown: { starter: shown.starter === true },
    doubled: normalizeRunId(a.doubled),
  };
}

function normSeen(src) {
  const s = isObj(src) ? src : {};
  return {
    missions: dayOrNull(s.missions),
    achievements: clampInt(s.achievements, 0, MAX_LIST, 0),
    collection: clampInt(s.collection, 0, MAX_LIST, 0),
  };
}

// ---------------------------------------------------------------------------------------------
// 2.1 blocks

/** Week key: the UTC day key of a Monday (1970-01-01 was a Thursday, so day 4 was the first Monday). */
function isWeekKey(v) {
  return isDayKey(v) && (dayIndex(v) + 3) % 7 === 0;
}

const MASTERY_TRAILS = ['pulse', 'flame', 'glitch', 'bolt', 'prism']; // = cosmetics.SKIN_TRAILS (tests/mastery-trails.test.mjs compares)

function normMastery(src, future) {
  const m = isObj(src) ? src : {};
  const part = (raw, ids) => {
    const r = isObj(raw) ? raw : {};
    const out = {};
    for (const id of ids) out[id] = clampInt(hasOwn(r, id) ? r[id] : 0, 0, MAX_MASTERY_XP, 0);
    if (future) {
      // a newer build's runner or weapon: its XP survives our saves
      let extra = 0;
      for (const id in r) {
        if (hasOwn(out, id) || !safeKey(id)) continue;
        const xp = clampInt(r[id], 0, MAX_MASTERY_XP, 0);
        if (xp <= 0) continue;
        if (++extra > MAX_LIST) break;
        out[id] = xp;
      }
    }
    return out;
  };
  const runnerIds = Object.keys(CONFIG.characters).filter(isCharacter);
  // part 2: the trail style chosen per runner (meta/mastery.js selectTrail) – a known style of a known runner,
  // nothing else; whether its level is reached is checked where it is worn (a table that changes never breaks a save)
  const rawTrails = isObj(m.trails) ? m.trails : {};
  const trails = {};
  for (const id of runnerIds) if (hasOwn(rawTrails, id) && MASTERY_TRAILS.indexOf(rawTrails[id]) >= 0) trails[id] = rawTrails[id];
  const out = { runners: part(m.runners, runnerIds), weapons: part(m.weapons, Object.keys(CONFIG.weapons).filter((id) => isObj(CONFIG.weapons[id]))) };
  if (Object.keys(trails).length > 0) out.trails = trails; // only once a style was picked: a save without one keeps its 2.1 shape
  return out;
}

function normWeekly(src, future) {
  const w = isObj(src) ? src : {};
  const tiers = weeklyTiers();
  // a newer build may know more tiers: their numbers survive (a cut tier would be paid again there)
  const tierMax = future ? Math.max(tiers, KEEP_LEVEL_MAX) : tiers;
  const out = { lastRewardWeek: isWeekKey(w.lastRewardWeek) ? w.lastRewardWeek : null, tierWeeks: [], weeks: {} };
  const tw = Array.isArray(w.tierWeeks) ? w.tierWeeks : [];
  const counts = future ? Math.min(Math.max(tiers, tw.length), KEEP_LEVEL_MAX) : tiers;
  for (let i = 0; i < counts; i++) out.tierWeeks.push(clampInt(tw[i], 0, MAX_COUNT, 0));
  // tiers build on each other: a week that reached tier 2 reached tier 1
  for (let i = counts - 2; i >= 0; i--) out.tierWeeks[i] = Math.max(out.tierWeeks[i], out.tierWeeks[i + 1]);
  const weeks = isObj(w.weeks) ? w.weeks : {};
  const keys = [];
  for (const k in weeks) if (isWeekKey(k) && isObj(weeks[k])) keys.push(k);
  keys.sort((a, b) => dayIndex(b) - dayIndex(a));
  keys.length = Math.min(keys.length, weeklyHistory());
  const size = weeklyBoardSize();
  for (const k of keys) {
    const e = weeks[k];
    const board = [];
    const raw = Array.isArray(e.board) ? e.board : [];
    for (let i = 0; i < raw.length && i < MAX_LIST; i++) if (isObj(raw[i])) board.push(normEntry(raw[i]));
    board.sort(compareEntries);
    if (board.length > size) board.length = size;
    const entry = {
      tier: clampInt(e.tier, 0, tierMax, 0),
      best: Math.max(board.length ? board[0].score : 0, clampInt(e.best, 0, MAX_COUNT, 0)),
      runs: Math.max(board.length, clampInt(e.runs, 0, MAX_COUNT, 0)),
      board,
    };
    if (future) keepExtra(entry, e);
    out.weeks[k] = entry;
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// 2.2 block

/** 2.2: relic ids in the picker's order (CONFIG.relics.order, only ids with a definition, each once). */
function relicIds() {
  const R = isObj(CONFIG.relics) ? CONFIG.relics : null;
  if (!R || !Array.isArray(R.order)) return [];
  return R.order.filter((id, i) => safeKey(id) && id !== 'order' && hasOwn(R, id) && isObj(R[id]) && R.order.indexOf(id) === i);
}

/**
 * 2.2 relics (meta/relics.js): the choice and the wins per relic. Whether the choice is unlocked is not checked here
 * (relics.runRelic does that where it is worn), so an achievement table that changes never breaks a save. A future
 * save keeps a choice and wins of relics this build does not know – and unknown fields of the block (keepExtra in
 * normalizeProfile) – so the way back to the newer build loses nothing.
 */
function normRelics(src, future) {
  const r = isObj(src) ? src : {};
  const ids = relicIds();
  const sel = r.selected;
  const out = { selected: typeof sel === 'string' && (ids.indexOf(sel) >= 0 || (future && safeKey(sel))) ? sel : null, wins: {} };
  const wins = isObj(r.wins) ? r.wins : {};
  for (const id of ids) {
    const n = clampInt(hasOwn(wins, id) ? wins[id] : 0, 0, MAX_COUNT, 0);
    if (n > 0) out.wins[id] = n;
  }
  if (future) {
    // a newer build's relic: its wins survive our saves untouched (a known relic is made safe above)
    let extra = 0;
    for (const k in wins) {
      if (ids.indexOf(k) >= 0 || hasOwn(out.wins, k) || !safeKey(k)) continue;
      if (++extra > MAX_LIST) break;
      out.wins[k] = wins[k];
    }
  }
  return out;
}

// ---------------------------------------------------------------------------------------------

export function normalizeProfile(p, opts) {
  const src = isObj(p) ? p : {};
  const now = nowOf(opts);
  const stored = clampInt(src.version, 0, MAX_COUNT, 0);
  const future = stored > PROFILE_VERSION;
  const out = defaultProfile(now);

  if (future) {
    // Written by a newer build: keep what this build does not know, it must survive our saves.
    for (const k in src) if (!hasOwn(out, k) && k !== '__proto__') out[k] = src[k];
    out.version = stored;
  }

  out.createdAt = clampInt(src.createdAt, 0, MAX_TIME_MS, now);
  out.updatedAt = clampInt(src.updatedAt, 0, MAX_TIME_MS, out.createdAt);

  out.credits = clampInt(src.credits, 0, MAX_CREDITS, 0);
  const hMax = heatMax();
  out.heat = clampInt(src.heat, 0, hMax, 0);
  out.bestHeat = Math.max(out.heat, clampInt(src.bestHeat, 0, hMax, 0));

  const up = isObj(src.upgrades) ? src.upgrades : {};
  for (const id in out.upgrades) {
    const max = upgradeMax(id);
    out.upgrades[id] = clampInt(up[id], 0, future ? Math.max(max, KEEP_LEVEL_MAX) : max, 0);
  }
  if (future) {
    for (const id in up) {
      if (hasOwn(out.upgrades, id) || !safeKey(id)) continue;
      const lvl = clampInt(up[id], 0, KEEP_LEVEL_MAX, 0);
      if (lvl > 0) out.upgrades[id] = lvl;
    }
  }
  // stage 4: bought Kernboost levels – kept even when a later update adds an upgrade (buying more
  // waits for the unlock, shop.js); a future save keeps levels above today's maximum
  const ocMax = overclockMax();
  out.overclock = clampInt(src.overclock, 0, future ? Math.max(ocMax, KEEP_OVERCLOCK_MAX) : ocMax, 0);
  // 2.0: Kernboost capped at 25 (was 100) – what levels above the cap cost comes back as credits
  // (once: the stored level is the cap from then on)
  const ocRaw = clampInt(src.overclock, 0, KEEP_OVERCLOCK_MAX, 0);
  if (!future && ocRaw > ocMax) out.credits = Math.min(MAX_CREDITS, out.credits + overclockRefund(ocMax, ocRaw));
  // 2.0 credit booster: the end of its time (ms), 0 = none
  out.boostUntil = Number.isFinite(Number(src.boostUntil)) && Number(src.boostUntil) > 0 ? Math.min(Math.floor(Number(src.boostUntil)), 8.64e15) : 0;
  // 2.0 Phase 5: ability levels – 1 (free) when missing or broken (an old save), never below 1; a
  // future save keeps levels above today's maximum and ability ids this build does not know
  const ab = isObj(src.abilities) ? src.abilities : {};
  const abMax = abilityMax();
  for (const id in out.abilities) out.abilities[id] = clampInt(ab[id], 1, future ? Math.max(abMax, KEEP_LEVEL_MAX) : abMax, 1);
  if (future) {
    for (const id in ab) {
      if (hasOwn(out.abilities, id) || !safeKey(id)) continue;
      const lvl = clampInt(ab[id], 0, KEEP_LEVEL_MAX, 0);
      if (lvl > 0) out.abilities[id] = lvl;
    }
  }
  // 2.0: Kernboost unlocked for good – once true it stays (an update that adds upgrades never locks it
  // again); every upgrade at max sets it. 2.0.4 review: a bought level sets it too – a 2.0.0–2.0.3 save
  // that completed the shop and bought Kernboost in one session reached the disk without the flag
  out.overclockOpen =
    src.overclockOpen === true || out.overclock > 0 || Object.keys(out.upgrades).every((id) => !CONFIG.shop.upgrades[id] || out.upgrades[id] >= upgradeMax(id));

  out.characters = idList(src.characters, Object.keys(CONFIG.characters), isCharacter, freeCharacterIds(), future);
  out.weapons = idList(src.weapons, Object.keys(CONFIG.weapons), isArsenalWeapon, [], future);

  const zoneCount = Math.max(1, CONFIG.zones.length);
  let unlocked = clampInt(src.zonesUnlocked, 1, zoneCount, 1);
  const zb = Array.isArray(src.zoneBest) ? src.zoneBest : [];
  for (let i = 0; i < out.zoneBest.length; i++) {
    const z = isObj(zb[i]) ? zb[i] : {};
    const e = out.zoneBest[i];
    e.time = round2(clampNum(z.time, 0, MAX_RUN_TIME, 0));
    e.credits = clampInt(z.credits, 0, MAX_CREDITS, 0);
    e.cleared = z.cleared === true;
    e.extractions = clampInt(z.extractions, 0, MAX_COUNT, 0); // 2.0 Phase 6
    e.extractHeat = clampInt(z.extractHeat, 0, heatMax(), 0);
    // ascending, so a chain of cleared zones opens one after another; a locked zone never counts
    if (e.cleared && i < unlocked) unlocked = Math.max(unlocked, Math.min(zoneCount, i + 2));
  }
  if (!future) for (let i = unlocked; i < out.zoneBest.length; i++) out.zoneBest[i].cleared = false;
  if (future) for (let i = out.zoneBest.length; i < zb.length && i < MAX_LIST; i++) if (isObj(zb[i])) out.zoneBest.push(zb[i]);
  out.zonesUnlocked = unlocked;

  const sel = isObj(src.selected) ? src.selected : {};
  const ch = sel.character;
  out.selected.character = isCharacter(ch) && out.characters.indexOf(ch) >= 0 ? ch : defaultCharacterId();
  out.selected.zone = clampInt(sel.zone, 0, unlocked - 1, 0);
  // 2.2 A: the abyss tile only while TEMPEST is beaten (zoneBest above: a locked zone's cleared flag is reset first)
  out.selected.abyss = sel.abyss === true && abyssUnlocked(out);

  const st = isObj(src.stats) ? src.stats : {};
  for (const k of STAT_KEYS) {
    out.stats[k] = k === 'playTime' ? round1(clampNum(st[k], 0, MAX_COUNT, 0)) : clampInt(st[k], 0, MAX_COUNT, 0);
  }
  out.stats.runs = Math.max(out.stats.runs, Math.min(MAX_COUNT, out.stats.deaths + out.stats.extractions));

  const b = isObj(src.best) ? src.best : {};
  out.best.time = round2(clampNum(b.time, 0, MAX_RUN_TIME, 0));
  out.best.kills = clampInt(b.kills, 0, MAX_COUNT, 0);
  out.best.level = clampInt(b.level, 0, MAX_COUNT, 0);
  out.best.combo = clampInt(b.combo, 0, MAX_COUNT, 0);
  out.best.credits = clampInt(b.credits, 0, MAX_CREDITS, 0);

  out.lastRunId = normalizeRunId(src.lastRunId);
  out.recentRunIds = runIdRing(src.recentRunIds, out.lastRunId);

  const s = isObj(src.settings) ? src.settings : {};
  for (const k in DEFAULT_SETTINGS) {
    if (k === 'control') out.settings.control = controlMode(s.control);
    else if (VOL_KEYS.has(k)) out.settings[k] = volumeOf(s[k]);
    else if (k === 'quality') out.settings.quality = qualityOf(s.quality);
    // 2.1: a save from before the landscape default opens once in landscape (DEFAULT_SETTINGS)
    else if (k === 'orientation') out.settings.orientation = s.landscapeDefault === true ? orientationOf(s.orientation) : DEFAULT_SETTINGS.orientation;
    else if (k === 'landscapeDefault') out.settings.landscapeDefault = true;
    else if (k === 'lang') out.settings.lang = langOf(s.lang);
    else out.settings[k] = typeof s[k] === 'boolean' ? s[k] : DEFAULT_SETTINGS[k];
  }
  if (future) {
    for (const k in s) {
      const v = s[k];
      if (!hasOwn(out.settings, k) && safeKey(k) && (typeof v === 'boolean' || typeof v === 'string' || (typeof v === 'number' && Number.isFinite(v)))) out.settings[k] = v;
    }
  }

  const h = isObj(src.hints) ? src.hints : {};
  for (const k of HINT_IDS) out.hints[k] = h[k] === true;
  let extraHints = 0;
  for (const k in h) {
    if (extraHints >= MAX_EXTRA_HINTS) break;
    if (!hasOwn(out.hints, k) && safeKey(k) && h[k] === true) {
      out.hints[k] = true;
      extraHints++;
    }
  }

  // stage 3
  out.name = normalizeName(src.name);
  out.lastSeenAt = Math.max(clampInt(src.lastSeenAt, 0, MAX_TIME_MS, 0), out.updatedAt, now);
  out.daily = normDaily(src.daily);
  out.login = normLogin(src.login);
  out.missions = normMissions(src.missions);
  const lastAt = clampInt(isObj(src.mining) ? src.mining.lastAt : 0, 0, MAX_TIME_MS, 0);
  out.mining = { lastAt: lastAt > 0 ? lastAt : now }; // 0 = never started: the bot starts with this load
  out.collection = normCollection(src.collection, future);
  out.achievements = normAchievements(src.achievements, future);
  out.purchases = normPurchases(src.purchases);
  out.pass = normPass(src.pass, out.purchases, future);
  out.cosmetics = normCosmetics(src.cosmetics, future);
  out.ads = normAds(src.ads);
  out.seen = normSeen(src.seen);
  // 2.1
  out.mastery = normMastery(src.mastery, future);
  out.weekly = normWeekly(src.weekly, future);
  // 2.2
  out.relics = normRelics(src.relics, future);
  // 2.2 A
  out.abyss = normAbyssBlock(src.abyss);
  if (future) {
    // a newer build may have added fields inside these blocks: they survive our saves
    for (const k of ['stats', 'daily', 'login', 'missions', 'mining', 'collection', 'pass', 'cosmetics', 'purchases', 'ads', 'seen', 'mastery', 'weekly', 'relics', 'abyss']) keepExtra(out[k], src[k]);
  }
  return out;
}

/** Future saves: copies the fields of `src` this build does not know into `out` (safe keys only). */
function keepExtra(out, src) {
  if (!isObj(out) || !isObj(src)) return;
  for (const k in src) if (!hasOwn(out, k) && safeKey(k)) out[k] = src[k];
}

export function migrateProfile(raw, fromVersion, opts) {
  let data = isObj(raw) ? { ...raw } : {};
  const given = toNum(fromVersion);
  let v = Number.isFinite(given) && given >= 0 ? Math.floor(given) : clampInt(data.version, 0, MAX_COUNT, 0);
  if (v > PROFILE_VERSION) {
    data.version = v; // a newer build wrote this: never wipe, only make it usable
    return normalizeProfile(data, opts);
  }
  while (v < PROFILE_VERSION) {
    const step = MIGRATIONS[v];
    const next = step ? step(data) : data;
    data = isObj(next) ? next : data;
    v++;
    data.version = v;
  }
  return normalizeProfile(data, opts);
}

function readJson(backend, key) {
  try {
    const text = backend.getItem(key);
    return typeof text === 'string' && text ? JSON.parse(text) : null;
  } catch {
    return null;
  }
}

/** Stage-1 keys (only settings and learned hints existed) → a version-0 document, or null. */
export function readLegacy(backend) {
  const b = backend === undefined ? getDefaultBackend() : backend;
  if (!b || typeof b.getItem !== 'function') return null;
  const settings = readJson(b, LEGACY_KEYS.settings);
  const hints = readJson(b, LEGACY_KEYS.hints);
  if (!isObj(settings) && !isObj(hints)) return null;
  const out = { version: 0 };
  if (isObj(settings)) out.settings = settings;
  if (isObj(hints)) out.hints = hints;
  return out;
}

/**
 * Storage for the profile (key SAVE_KEY, backup SAVE_KEY + '.bak', migrations, defaults, legacy
 * import). `now` stamps createdAt of new / imported profiles and starts the mining bot of a
 * migrated one. backend: omit = localStorage (guarded), null = in memory only.
 */
export function createProfileStorage(opts) {
  const o = isObj(opts) ? opts : {};
  const nowFn = typeof o.now === 'function' ? o.now : () => o.now;
  const backend = o.backend !== undefined ? o.backend : getDefaultBackend();
  const storage = createStorage({
    key: SAVE_KEY,
    version: PROFILE_VERSION,
    migrate: (raw, from) => migrateProfile(raw, from, { now: nowFn() }),
    defaults: () => defaultProfile(nowFn()),
    legacy: () => readLegacy(backend),
    backend,
    debounceMs: o.debounceMs,
    onError: o.onError,
  });
  // Debug reset ("Spielstand löschen") also forgets the stage-1 keys, else the next load would
  // import their settings and learned hints again.
  const clearSave = storage.clear;
  storage.clear = () => {
    clearSave();
    for (const k of [LEGACY_KEYS.settings, LEGACY_KEYS.hints]) {
      try {
        if (backend) backend.removeItem(k);
      } catch {
        // blocked storage: nothing stored there either
      }
    }
  };
  return storage;
}

export function touchProfile(profile, now) {
  const n = toNum(now);
  if (isObj(profile) && Number.isFinite(n) && n >= 0 && n <= MAX_TIME_MS) {
    profile.updatedAt = Math.floor(n);
    touchClock(profile, n);
  }
  return profile;
}

/** lastSeenAt = the largest time ever seen (clock guard, fallback `now` of the views). */
export function touchClock(profile, now) {
  if (!isObj(profile)) return 0;
  const prev = clampInt(profile.lastSeenAt, 0, MAX_TIME_MS, 0);
  const n = toNum(now);
  const t = Number.isFinite(n) && n >= 0 ? Math.min(MAX_TIME_MS, Math.floor(n)) : 0;
  profile.lastSeenAt = Math.max(prev, t);
  return profile.lastSeenAt;
}

/** Writes one of DEFAULT_SETTINGS' keys (control: one of CONTROL_MODES, musicVol / sfxVol: 0..1, others boolean). */
export function setSetting(profile, key, value) {
  // (landscapeDefault is a mark of normalizeProfile, not a setting: nobody takes it back)
  if (!isObj(profile) || typeof key !== 'string' || !hasOwn(DEFAULT_SETTINGS, key) || key === 'landscapeDefault') return false;
  if (!isObj(profile.settings)) profile.settings = { ...DEFAULT_SETTINGS };
  const v =
    key === 'control' ? controlMode(value) : key === 'quality' ? qualityOf(value) : key === 'orientation' ? orientationOf(value) : key === 'lang' ? langOf(value) : VOL_KEYS.has(key) ? volumeOf(value) : !!value;
  if (profile.settings[key] === v) return false;
  profile.settings[key] = v;
  return true;
}

/** Marks an in-game explanation as learned. Any safe id works (HINT_IDS are the known ones). */
export function markHint(profile, id) {
  if (!isObj(profile) || !safeKey(id)) return false;
  if (!isObj(profile.hints)) profile.hints = {};
  if (profile.hints[id] === true) return false;
  profile.hints[id] = true;
  return true;
}
