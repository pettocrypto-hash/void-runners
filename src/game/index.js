// Public simulation API (facade, ARCHITECTURE §5.1 + §13.2). Pure: no DOM, no Math.random, no Date.
//
//   createWorld(opts?) → World             opts: seed, characterId, zoneIndex, heat, meta, view, daily, runId, skin
//                                          (daily: heat 0 and no meta bonuses, whatever is passed)
//   stepWorld(world, dt, input)            dt = 1/60, input = { mx, my } (length ≤ 1)
//   applyChoice(world, index) → Card|null  state 'levelup' only (level-up or chest offer, world.choiceSource)
//   rerollChoices(world) → boolean         consumes world.rerolls; false (nothing consumed) when no different offer is possible
//   canReroll(world) → boolean             a reroll is left AND could change the offer (UI: show the button)
//   grantRerolls(world, n = 1) → granted   stage 3: rewarded rerolls (world.adRerolls, ≤ CONFIG.ads.rerollsPerRun, never daily)
//   canAdReroll(world) → boolean           stage 3: offer "GRATIS NEU MISCHEN ▶" (no reroll left, ad reroll left, offer can change)
//   adRerollsLeft(world) → n               stage 3: rewarded rerolls left this run (0 in the daily)
//   revivePlayer(world, hpFraction = 0.5)  'dead' → 'playing'
//   chooseExtraction(world, extract) → boolean   state 'portal' only: true = EXTRAHIEREN, false = WEITERKÄMPFEN
//   abandonRun(world) → boolean            'playing' | 'levelup' | 'portal' → 'dead' (no auto-revive)
//   isWeaponUnlocked(world, id) → boolean  arsenal weapons only after purchase (opts.meta.weapons)
//   getRunSummary(world) → RunSummary      stage 3: + deathContext (outcome 'dead' only)
//   botInput / botChoose / botPortal       autoplay (bot.js); botPortal returns the decision, the caller applies it
//   snapshotWorld(world) → data            2.0: JSON-safe run snapshot (throws on a value kind without codec)
//   restoreWorld(data) → World|null        2.0: continue a snapshotted run (null: corrupt / other version); never throws
//   worldDigest(world) → string            2.0: hash of the future-relevant state (tests)
export { createWorld, stepWorld, getRunSummary, abandonRun } from './world.js';
export { applyChoice, rerollChoices, canReroll, isWeaponUnlocked, grantRerolls, canAdReroll, adRerollsLeft } from './upgrades.js';
export { revivePlayer, xpForLevel } from './player.js';
export { chooseExtraction } from './extraction.js';
export { botInput, botChoose, botPortal } from './bot.js';
export * as cheats from './cheats.js';
export { SNAPSHOT_VERSION, snapshotWorld, restoreWorld, worldDigest } from './snapshot.js';
