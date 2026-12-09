// 2.2 relics (PLAN-2.2.md §2 „B“, ARCHITECTURE §37): before a run the player may wear one relic or none – a drawback
// and an advantage as plain rule numbers (CONFIG.relics; the simulation turns them into world.rules, game/rules.js).
// Never in the daily, no credit bonus. Pure: mutates only the profile passed in, no DOM, no clock.
// Unlocks are derived from the existing achievements (CONFIG.relics[id].unlock) and never stored; the profile keeps
// only the choice and the wins: profile.relics = { selected: id | null, wins: { [id]: n } } (profile.js normRelics).
//
//   RELIC_IDS = CONFIG.relics.order (ids with a definition, each once – the order the picker shows)
//   relicDef(id) → the CONFIG.relics entry | null            unknown ids, 'order' and prototype keys → null
//   relicUnlocked(profile, id) → boolean                     the relic's `unlock` achievement is unlocked
//   unlockedRelics(profile) → [id]                           in RELIC_IDS order
//   selectedRelic(profile) → id | null                       the stored choice while it is known and unlocked
//   selectRelic(profile, id | null) → boolean                true = stored (null or '' = no relic; picking the worn
//        one again is true too); an unknown or locked id → false, nothing changes
//   runRelic(profile) → id | null                            what main.js passes to createWorld (= selectedRelic;
//        main.js passes null for the daily and the bot itself)
//   relicActiveIn(id, zoneIndex) → boolean                   whether the relic acts in that zone: false for a relic
//        whose storm (rules.stormZone) the zone already has of its own (Sturmfront in ION-STURM), for an unknown
//        zone of such a relic and for an unknown relic; true otherwise
//   runRelicOf(summary) → id | null                          the known relic a finished run wore (summary.relic,
//        set by the simulation only when one was worn); always null for a daily and (2.2 C) a weekly run
//   relicMark(id) → { id, name, icon, color } | null         the small mark of a relic (results, RunReward.relicsUnlocked)
//   addRelicWin(profile, id) → n                             one more win (whole, capped), the new count; 0 for an
//        unknown relic or a broken profile (progression.applyRunResult: an extraction after the zone boss)
import { CONFIG } from '../config.js';
import { isAchievementUnlocked } from './achievements.js';

const MAX_COUNT = Number.MAX_SAFE_INTEGER;
const FALLBACK_ICON = 'trophy';
const FALLBACK_COLOR = '#3ef6ff';

const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

function isObj(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function table() {
  return isObj(CONFIG.relics) ? CONFIG.relics : {};
}

export const RELIC_IDS = Object.freeze(
  (Array.isArray(table().order) ? table().order : []).filter(
    (id, i, all) => typeof id === 'string' && id !== 'order' && hasOwn(table(), id) && isObj(table()[id]) && all.indexOf(id) === i,
  ),
);

export function relicDef(id) {
  return typeof id === 'string' && RELIC_IDS.indexOf(id) >= 0 ? table()[id] : null;
}

export function relicUnlocked(profile, id) {
  const def = relicDef(id);
  return def !== null && typeof def.unlock === 'string' && def.unlock !== '' && isAchievementUnlocked(profile, def.unlock);
}

export function unlockedRelics(profile) {
  return RELIC_IDS.filter((id) => relicUnlocked(profile, id));
}

export function selectedRelic(profile) {
  const r = isObj(profile) && isObj(profile.relics) ? profile.relics : null;
  const id = r ? r.selected : null;
  return relicUnlocked(profile, id) ? id : null;
}

export function selectRelic(profile, id) {
  if (!isObj(profile)) return false;
  const none = id === null || id === '';
  if (!none && !relicUnlocked(profile, id)) return false;
  if (!isObj(profile.relics)) profile.relics = { selected: null, wins: {} };
  profile.relics.selected = none ? null : id;
  return true;
}

export function runRelic(profile) {
  return selectedRelic(profile);
}

export function relicActiveIn(id, zoneIndex) {
  const def = relicDef(id);
  if (def === null) return false;
  const rules = isObj(def.rules) ? def.rules : {};
  if (typeof rules.stormZone !== 'string') return true;
  const zones = Array.isArray(CONFIG.zones) ? CONFIG.zones : [];
  // the storm comes from that zone (game/rules.js: only a zone with a `storm` object counts – else the rule is off)
  const source = zones.find((z) => isObj(z) && z.id === rules.stormZone);
  if (!source || !isObj(source.storm)) return false;
  const zone = Number.isInteger(zoneIndex) && zoneIndex >= 0 && zoneIndex < zones.length ? zones[zoneIndex] : null;
  // a zone with a storm of its own keeps it (hazards.js: zone.storm first) – the relic changes nothing there
  return isObj(zone) && !isObj(zone.storm);
}

export function runRelicOf(summary) {
  // 2.2 C: never a weekly run either (game/world.js sets summary.relic only without a week; a summary that carries
  // both is read as having no relic, so it wins no relic title)
  if (!isObj(summary) || summary.daily === true || (summary.weekly !== undefined && summary.weekly !== null)) return null;
  return relicDef(summary.relic) !== null ? summary.relic : null;
}

export function relicMark(id) {
  const def = relicDef(id);
  if (def === null) return null;
  return {
    id,
    name: typeof def.name === 'string' && def.name ? def.name : id,
    icon: typeof def.icon === 'string' && def.icon ? def.icon : FALLBACK_ICON,
    color: typeof def.color === 'string' && def.color ? def.color : FALLBACK_COLOR,
  };
}

export function addRelicWin(profile, id) {
  if (!isObj(profile) || relicDef(id) === null) return 0;
  if (!isObj(profile.relics)) profile.relics = { selected: null, wins: {} };
  if (!isObj(profile.relics.wins)) profile.relics.wins = {};
  const wins = profile.relics.wins;
  const v = hasOwn(wins, id) ? wins[id] : 0;
  const had = typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0;
  wins[id] = Math.min(MAX_COUNT, had + 1);
  return wins[id];
}
