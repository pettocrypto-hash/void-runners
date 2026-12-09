// Public simulation API (facade, ARCHITECTURE §5.1 + §13.2). Pure: no DOM, no Math.random, no Date.
//
//   createWorld(opts?) → World             opts: seed, characterId, zoneIndex, heat, meta, view, daily, runId, skin,
//                                          relic (2.2: a CONFIG.relics id → world.rules; never in the daily)
//                                          weekly (2.2 C: { week, mutators, pay } → world.weekly, world.rules =
//                                          buildWeekRules(mutators), mods.pay; heat 0, no meta, no relic; never in the daily)
//                                          abyss (2.2 A: true | { dev: true } → DER ABGRUND, world.abyss – zone 4 at heat
//                                          0 with the shop; never the daily, a week or a relic, whatever is passed)
//                                          (daily: heat 0 and no meta bonuses, whatever is passed)
//   stepWorld(world, dt, input)            dt = 1/60, input = { mx, my, ab? } (length ≤ 1; ab 2.0: 0 none, 1 nova, 2 dash, 3 storm)
//   applyChoice(world, index) → Card|null  state 'levelup' only (level-up or chest offer, world.choiceSource)
//   rerollChoices(world) → boolean         consumes world.rerolls; false (nothing consumed) when no different offer is possible
//   canReroll(world) → boolean             a reroll is left AND could change the offer (UI: show the button)
//   grantRerolls(world, n = 1) → granted   stage 3: rewarded rerolls (world.adRerolls, ≤ CONFIG.ads.rerollsPerRun, never daily)
//   canAdReroll(world) → boolean           stage 3: offer "GRATIS NEU MISCHEN ▶" (no reroll left, ad reroll left, offer can change)
//   adRerollsLeft(world) → n               stage 3: rewarded rerolls left this run (0 in the daily and the weekly)
//   revivePlayer(world, hpFraction = 0.5)  'dead' → 'playing'
//   chooseExtraction(world, extract) → boolean   state 'portal' only: true = EXTRAHIEREN, false = WEITERKÄMPFEN
//   abandonRun(world) → boolean            'playing' | 'levelup' | 'portal' → 'dead' (no auto-revive)
//   isWeaponUnlocked(world, id) → boolean  arsenal weapons only after purchase (opts.meta.weapons)
//   getRunSummary(world) → RunSummary      stage 3: + deathContext (outcome 'dead' only); 2.0 QA: + damageOutput
//                                          (every hit in full, overkill included) and damageMult (stats.damage);
//                                          2.2: + relic (the relic's id) – only when one is worn; 2.2 C: + weekly
//                                          ('YYYY-MM-DD') and mutators ([ids]) – only in a weekly run (then no relic);
//                                          2.2 A: + abyss (depth), abyssBosses, abyssCap (boolean: the credit cap was
//                                          reached), abyssDev (only when true: a test run – any cheat marks one)
//                                          – only in an abyss run
//   botInput / botChoose / botPortal       autoplay (bot.js); botPortal returns the decision, the caller applies it
//   snapshotWorld(world) → data            2.0: JSON-safe run snapshot (throws on a value kind without codec)
//   restoreWorld(data) → World|null        2.0: continue a snapshotted run (null: corrupt / other version); never throws
//   worldDigest(world) → string            2.0: hash of the future-relevant state (tests)
//   ABILITY_IDS                            2.0 Phase 5: CONFIG.abilities.order (input.ab = index + 1)
//   abilityReady(world, key) → boolean     'playing', player alive, cooldown 0 (world.abilities[key].cd)
//   useAbility(world, key) → boolean       fires it now (false when not ready); stepWorld does it for input.ab
//   buildRules(id, { daily }) → Rules|null 2.2 relics: what createWorld puts in world.rules (game/rules.js: a fresh
//                                          object; null for the daily, a non-string or an unknown id)
//   zoneBossAt(world) → s                  2.2 relics: when the run's zone boss comes (Zeitdruck: rules.bossAt)
//   buildWeekRules(ids) → Rules|null       2.2 C: world.rules of a weekly run with these mutators (id 'week:a+b',
//                                          creditFill false; null: empty, > 2, unknown, repeated or relic ids, a shared key)
//   abyssFactors(depth) → { hp, damage, rate, alive, speed }   2.2 A: the factors of an abyss depth (game/abyss.js)
//   abyssGateBoss(block) → { type, hpScale, dmg, rateMul, rep } 2.2 A: the depth boss of a block
//   ABYSS_ZONE                             2.2 A: the zone an abyss run plays at (3: ION-STURM)
//   cheats.abyssDepth(world, n = 1)        2.2 A: debug jump n depths on (into a gate at most) → depth | false; a test run
export { createWorld, stepWorld, getRunSummary, abandonRun } from './world.js';
export { applyChoice, rerollChoices, canReroll, isWeaponUnlocked, grantRerolls, canAdReroll, adRerollsLeft } from './upgrades.js';
export { revivePlayer, xpForLevel } from './player.js';
export { chooseExtraction } from './extraction.js';
export { botInput, botChoose, botPortal } from './bot.js';
export * as cheats from './cheats.js';
export { SNAPSHOT_VERSION, snapshotWorld, restoreWorld, worldDigest } from './snapshot.js';
export { ABILITY_IDS, abilityReady, useAbility } from './abilities.js';
export { buildRules, buildWeekRules, zoneBossAt } from './rules.js';
export { ABYSS_ZONE, abyssFactors, abyssGateBoss } from './abyss.js';
