// VOID RUNNERS – all balancing and content values (single source of truth).
// The simulation (src/game) reads everything from here; render/UI read the keys listed in
// ARCHITECTURE.md §6. UI texts are German, identifiers English. Every display text goes through t()
// (src/core/i18n.js: English from src/i18n/en-config.js, keyed by the German text). Level texts keep
// their signed numbers in the same order in both languages (upgrades.js adds them up on chest cards).
//
// Modifier format used by characters, passives and meta bonuses:
//   { add: { stat: n }, pct: { stat: n } }  →  final = (base + Σadd) × (1 + Σpct)
// (cooldown uses negative pct for faster weapons; crit / critMult / armor / regen / amount use add).

import { t } from './core/i18n.js';

export const CONFIG = {
  version: '2.3.0',

  sim: {
    dt: 1 / 60,
  },

  // Visible world width in world units (portrait). main.js derives world.view from it.
  view: {
    width: 400,
    height: 720, // default for headless runs; the engine sets world.view on resize
    // Fixed simulation frame (stage 2): spawn ring, enemy recycling, shooter orbit and portal
    // placement use this instead of world.view, so a seed plays the same on every aspect ratio
    // (daily challenge). Auto-aim keeps using the real visible area (world.view).
    simWidth: 400,
    simHeight: 900,
    // Height every supported phone shows (360 × 640 CSS px → 400 × 711 units). Only the boss leash
    // uses it: a boss outside simWidth × safeHeight around the player counts as off screen and
    // catches up (bosses.js).
    safeHeight: 710,
    // Attack frame (fixed, never world.view, so a seed plays the same on every device): shooters,
    // dashers and bosses only start attacks, and bosses only teleport, within simWidth ×
    // [−safeUp, +safeDown] around the player. It is asymmetric because the top HUD covers the upper
    // part of the screen: 360 × 640 CSS px = 400 × 711 units, the HUD plus the boss bar ends at
    // 156 CSS px ≈ 173 units, which leaves ≈ 182 units clear above the player; the 26 CSS px
    // off-screen-arrow margin leaves ≈ 326 below. Short browser tabs (iPhone SE Safari, 375 × 548)
    // are only partly covered; the installed app (standalone / fullscreen) covers them.
    safeUp: 180,
    safeDown: 300,
    // 2.0 landscape (setting "Querformat"): the run's frame turns by 90° (world.frame, world.js
    // makeFrame) – spawn frame simHeight × simWidth, leash safeHeight × simWidth, daily auto-aim
    // dailyView h × w. The attack frame is its own: the narrowest supported landscape screen
    // (640 × 360 CSS px = 711 × 400 units) shows ±355 units sideways; the compact landscape HUD ends
    // at 58 CSS px, with the boss bar at 94 (css/landscape.css grid rows, summed like portrait's
    // 118 / 156 in tests/landscape.test.mjs), which leaves ≈ 136 units clear above the player, ≈ 96
    // with the boss bar (≈ 104 on 390 px tall screens), and ≈ 170 below (the off-screen-arrow margin).
    // safeUp lies between the two: in a boss fight the bar covers its top ≈ 14 units on 360 px tall
    // screens (portals keep below the bar: portal.landscapeBox). 680 × 280 ≈ the portrait frame's
    // 400 × 480 in area.
    landscape: { attackHalfWidth: 340, safeUp: 110, safeDown: 170 },
  },

  colors: {
    bg: '#07040f',
    text: '#e8f6ff',
    textDim: '#8a94b8',
    player: '#3ef6ff',
    xp: ['#3fd0ff', '#6bff8e', '#c46bff'], // crystal tiers 0 / 1 / 2
    credit: '#ffd23f',
    heal: '#ff4d79',
    magnet: '#7f9dff',
    danger: '#ff2d55',
    gold: '#ffd23f',
    shield: '#9de9ff',
    enemyBullet: '#ff5a3c',
    elite: '#ffd23f',
    rarity: {
      common: '#9aa4c7',
      rare: '#3ef6ff',
      epic: '#c77dff',
      legendary: '#ffd23f',
    },
  },

  // Pool capacities (ARCHITECTURE §5.3). Above ~70 % pickups, far XP crystals get merged.
  limits: {
    enemies: 500,
    bullets: 600,
    enemyBullets: 300,
    pickups: 600,
    events: 3072,
    gridCell: 64,
    hazards: 256, // 2.0: lightning strikes, electric trails, TEMPEST's wheel and eye (src/game/hazards.js)
  },

  player: {
    radius: 13,
    iframes: 0.5, // s of invulnerability after a hit
    response: 28, // velocity smoothing (1/s); higher = snappier
    bulletHitbox: 0.75, // fraction of the radius used against enemy bullets (fairness)
    reviveIframes: 2.5,
    reviveRadius: 240, // enemies inside are pushed out on revive
    reviveKnockback: 650,
    phoenixHp: 0.5, // HP fraction after the automatic revive (meta upgrade "Phönix-Protokoll")
  },

  stats: {
    base: {
      maxHp: 100,
      armor: 0,
      regen: 0,
      moveSpeed: 150,
      magnet: 64,
      damage: 1,
      cooldown: 1,
      area: 1,
      projSpeed: 1,
      duration: 1,
      amount: 0,
      crit: 0.05,
      critMult: 2,
      xpGain: 1,
      creditGain: 1,
      luck: 1,
      knockback: 1,
      // 2.0 Phase 6: multipliers only the permanent upgrades move (CONFIG.shop.upgrades abilityCore /
      // lightningRod / bossBreaker): special-ability cooldowns (abilities.js, when a cooldown starts),
      // hazard damage to the player (hazards.js: strikes, mines, trails, beams, storm eye) and damage
      // to bosses and mini-bosses (combat.js damageEnemy, e.boss > 0)
      abilityCooldown: 1,
      hazardDamage: 1,
      bossDamage: 1,
    },
    // cooldown 0.30 (2.0, was 0.35): the most a build can reach – KRAIT -15 %, Kühlsystem 5 × -4 %,
    // Übertakter 5 × -7 % = -70 % – so every level bought or picked counts for every runner (at 0.35
    // KRAIT's Kühlsystem 4–5 and the last Übertakter level were capped away)
    min: { cooldown: 0.3, moveSpeed: 60, maxHp: 10, area: 0.4 },
    max: { crit: 1, moveSpeed: 330, amount: 6 },
  },

  run: {
    freeRerolls: 1,
    deathRetention: 0.3, // share of run credits kept on death
    retentionMax: 0.5, // cap incl. the meta upgrade "Notfall-Tresor"
    weaponSlots: 4,
    passiveSlots: 5,
    choices: 3,
    healCard: 0.3, // filler card: heals 30 % max HP
    creditsCard: 30, // filler card: +30 credits (× creditGain)
    // 2.1.1 (user feedback 04.12.2026: "mit einem run sollten ungefähr maximal 200-500 verdient werden können",
    // and a first run in zone 1 "100-200"): 2.1.0 paid 700 (new player, zone 1) to 4,700 (full shop, zone 3) for a
    // full run. Boss caches, chest credits and credit cards × this, never in the daily; the drops of normal
    // enemies follow pickups.creditFlow instead.
    cacheScale: 0.4,
  },

  combo: {
    window: 2.0, // s until the kill combo expires
    breakOnHurt: true, // taking damage resets the combo (makes bestCombo a skill stat)
  },

  // Auto-aim (plasma, first chain strike, drone needles) only picks enemies the player can see:
  // inside world.view centred on the player, shrunk by viewInset world units (null = no limit).
  // Without it, bolts kill enemies beyond the screen edge before they ever appear.
  targeting: {
    viewInset: 10,
    // Bosses count as this fraction of their distance when weapons pick targets (plasma, railgun,
    // first chain strike): the guns visibly work on the boss, fodder right next to you still wins.
    bossBias: 0.3,
    // Stage 3, daily challenge: auto-aim uses this fixed frame instead of world.view, so the same seed
    // and the same inputs give the same run on every screen (fair leaderboard). 400 × 710 is what
    // every supported phone shows (view.safeHeight): no device fires at enemies it cannot see.
    dailyView: { w: 400, h: 710 },
  },

  // XP needed for level L → L+1: base + linear·(L−1) + quad·(L−1)²
  // 2.1.1 (user feedback 04.12.2026: "die lvl ups kommen viel zu schnell … mega störend wenn die ganze Zeit ein
  // upgrade kommt", "man muss mehr einsammeln umso höher das lvl"; the enemies held out too little even in zone 4,
  // their damage was fine): a run had 40–80 card offers, one every 5–9 s, and ION-STURM reached level 55–80.
  // From level knee + 1 on every level costs late·(level − 1 − knee)² more: the first sixteen levels keep their
  // pace, then it slows down – a full run ends at level 33–53 instead of 40–80 (bot: no shop zone 1 33 / 40, full
  // shop ION-STURM heat 0 44 / 54, heat 10 53 / 79). Builds end up weaker, so the enemies hold out longer.
  // Measured (tools/balance, 8 seeds each, zone boss beaten by the 0.2-s bot – 2.1.0 → this curve): no shop zone 1
  // 8/8 → 2/8, mid shop zone 1 7/8 → 6/8, mid shop zone 2 4/8 → 2/8, half a shop zone 2 heat 3 8/8 → 8/8 and zone 3
  // heat 5 5/8 → 6/8, full shop ION-STURM heat 0 8/8 → 8/8 and heat 10 2/8 → 2/8.
  // Tried and dropped: late 2 (a mid shop without abilities beat the zone-2 boss in 3 of 33 runs, was 63 %, and a
  // full shop died before 3:00 in half the heat-10 runs – "too hard" again, like the first 2.1 build); a curve
  // steeper from the start (quad 1.2: level 9 after 2:00, the first JÄGER took 64 s instead of ≈ 20); knee 12 /
  // late 3 (no zone boss fell without a full shop).
  xp: {
    base: 5,
    linear: 5.0,
    quad: 0.12,
    knee: 16,
    late: 1,
  },
  // The daily keeps the 2.1.0 curve: older versions post to the same daily boards (like zones[].dailyBossHpMul).
  xpDaily: {
    base: 5,
    linear: 5.0,
    quad: 0.12,
  },

  pickups: {
    xpTiers: [0, 5, 20], // value thresholds for crystal tier 0 / 1 / 2
    xpRadius: [5, 6.5, 8.5],
    creditRadius: 6,
    healRadius: 9,
    magnetRadius: 9,
    healAmount: 0.25, // fraction of max HP
    magnetAccel: 2400,
    magnetMaxSpeed: 1000,
    collectPad: 4,
    scatterSpeed: [20, 70], // drop pop-out speed
    scatterDamp: 6,
    mergeAt: 0.7, // merge far crystals above this pool fill
    mergeInterval: 0.5,
    mergeRadius: 140,
    mergeFarDist: 420,
    creditValue: [1, 2],
    healChance: 0.0035, // per normal kill (× luck)
    magnetChance: 0.0011,
    chestRadius: 13, // boss chest
    cacheRadius: 11, // boss credit cache ('credit', tier 1)
    // Credit drop chance × factor over the run time ([s, factor], linear in between). Kills per minute
    // grow much faster than the credit curve should (economy targets: see shop).
    creditPace: [[0, 5.0], [60, 3.0], [120, 1.8], [180, 1.0], [240, 0.55], [300, 0.5], [420, 0.4]],
    // 2.1.1: outside the daily the credits of killed enemies come by TIME, not by kills – [s, credits dropped so
    // far] before zone, heat and Schmuggler-Chip, linear in between, nothing after the last point. A kill drops
    // what the flow has ready (creditFlowDrop at most, an elite creditFlowElite), so a strong build that kills
    // three times as much earns the same as a weak one that survives as long: a first run in zone 1 can earn
    // 100–200 (3rd portal ≈ 80 + a JÄGER cache, full run with the zone boss ≈ 230) and the best run about 500–600
    // (ION-STURM × 1.5, heat 10 × 1.3, Schmuggler-Chip × 1.4). The daily keeps creditPace and the kill chances.
    creditFlow: [[0, 0], [60, 15], [120, 45], [180, 80], [240, 100], [300, 115], [420, 130], [900, 160]],
    creditFlowDrop: 2,
    creditFlowElite: 5,
    // an elite's own credit on top of the flow (chance × luck: the Glücksmodul's "Elite-Beute")
    creditFlowEliteBonus: 0.5,
  },

  // Boss chests (stage 2): the card offer 'TRUHE' (world.choiceSource 'chest'). A possible evolution
  // is guaranteed; owned weapons/passives are preferred and rise by `levels` at once (rarity +1 tier).
  chest: {
    levels: 2,
    ownedWeight: 3, // × the level-up weights for upgrades of owned items
    newWeight: 0.35, // × the level-up weights for new weapons / passives
    creditsMul: 3, // credit filler card (complete build) × this
  },

  // Heat: persistent risk level of the profile (stage 2). Every extraction raises it, every death
  // lowers it; daily runs always play at heat 0 and never change it. Applied per run via world.mods.
  // 2.1: a zone carries only so much heat (zones[].heatMax) – a run plays at most at its zone's cap and an
  // extraction raises heat only up to it, so heat can no longer be filled up in zone 1.
  heat: {
    max: 10,
    extract: 1, // heat change after an extraction
    // 2.1.3 (the user's rule „A“, 05.12.2026): only an extraction after the zone boss fell raises heat. The
    // portals come every minute – leaving through the first one filled heat up without a single boss fight.
    needBoss: true,
    death: -1, // heat change after a death
    spawnRate: 0.15, // +15 % spawns per heat level
    hp: 0.12,
    speed: 0.03,
    damage: 0.05,
    // 2.1 (user feedback 04.12.2026: credits still come too easily): +10 % per level, was +25 % in 2.0.4 – heat 10
    // pays × 2 instead of × 3,5. The first 2.1 cut was 0.15; the user's decision 11 (04.12.2026, „A und B“,
    // PLAN-2.1.md §4) took it to 0.10 after the run income was measured against the daily rewards (late runs
    // ≈ 7 × the rewards). The daily plays at heat 0, so nothing changes there.
    // 2.1.1: 0.03 (was 0.10) – heat 10 pays × 1.3; part of the run income cut (pickups.creditFlow).
    // 2.1.3 (the user's decision, 05.12.2026): 0.05 – heat 10 pays × 1.5. Heat now has to be earned (needBoss),
    // so it may be worth a little more.
    credits: 0.05,
  },

  // ---------------------------------------------------------------------------
  // Extraction portals (stage 2, src/game/extraction.js). A portal opens every `interval` s from
  // `firstAt` on – except at bosses.zoneAt, where the zone boss comes instead; killing it opens the
  // final portal. Hovering inside a portal for `channel` s opens the decision (state 'portal').
  portal: {
    firstAt: 60,
    interval: 60,
    life: 20, // s a portal stays open
    finalLife: 30, // portal left behind by the zone boss
    radius: 30,
    // Placement box around the player at opening time (world units); drawn from rngEvents (2 draws
    // per slot). Always on screen on every phone (≥ 400 × 710 visible) and clear of the top HUD even
    // with the boss bar (JÄGER at 2:00 and 4:00): the portal top (up + radius = 180) stays inside
    // the ≈ 182 units clear above the player on a 360 × 640 phone (see view.safeUp).
    box: { x: 150, up: 150, down: 230 },
    // 2.0 landscape (world.frame.landscape): the same rules in the turned frame (view.landscape) – the
    // portal top (up + radius = 90) stays inside the ≈ 96 units the HUD with the boss bar leaves clear
    // above the player on a 360 px tall phone (94 CSS px; ≈ 5 to spare, a larger system font makes the
    // timer row a few px taller), 40 units inside the frame below and 20 at the sides like the box
    // above, so it is on screen on every landscape phone (400 units high, ≥ 711 wide). up and down are
    // shorter than minDist: extraction.js folds steep directions flatter, so a portal still opens at
    // least minDist away.
    landscapeBox: { x: 290, up: 60, down: 100 },
    minDist: 120,
    // s with the player's centre inside the portal before the decision opens. A full-speed pass
    // through the middle (60 units at ≤ 165 units/s ≈ 0.36 s) never triggers it.
    channel: 0.5,
    chargeDecay: 2.5, // charge lost per s outside the portal
    warnAt: 5, // s before closing: the portal flickers (render) and the HUD timer turns red
    resumeIframes: 1.2, // after WEITERKÄMPFEN
    pushRadius: 170, // after WEITERKÄMPFEN: enemies inside are pushed out
    pushSpeed: 520,
  },

  cards: {
    weights: {
      newWeapon: 1.15,
      upgrade: 1.25,
      newPassive: 0.9,
      passiveUp: 1.0,
      evolution: 3,
    },
  },

  // ---------------------------------------------------------------------------
  // Weapons: `base` holds the level-1 parameters, `levels[i].add` the deltas of level i+1,
  // `evolution.add` the deltas on top of level 5. Stats multiply at fire time.
  weapons: {
    plasma: {
      name: t('Plasma-Bolzen'),
      desc: t('Feuert automatisch schnelle Bolzen auf die nächsten Gegner.'),
      color: '#3ef6ff',
      icon: 'plasma',
      kind: 'bolt',
      maxLevel: 5,
      base: {
        dmg: 10,
        cd: 0.6,
        count: 1,
        pierce: 0,
        speed: 560,
        size: 5,
        life: 0.75,
        range: 380,
        kb: 40,
        burst: 1,
        burstGap: 0.08,
        spread: 0.14,
      },
      levels: [
        { desc: t('Feuert schnelle Plasma-Bolzen auf den nächsten Gegner.') },
        { add: { dmg: 5 }, desc: t('Schaden +5.') },
        { add: { count: 1 }, desc: t('+1 Bolzen – trifft ein weiteres Ziel.') },
        { add: { pierce: 1, dmg: 3 }, desc: t('Durchschlag +1, Schaden +3.') },
        { add: { cd: -0.15 }, desc: t('Abklingzeit -25 %.') },
      ],
      evolution: {
        id: 'plasmaStorm',
        name: t('Plasma-Sturm'),
        desc: t('Doppelsalven auf bis zu 3 Ziele. Größere Bolzen, Durchschlag 3.'),
        color: '#6b7bff',
        icon: 'plasmaStorm',
        requires: 'overclock',
        add: { dmg: 4, count: 1, pierce: 2, size: 3, speed: 80, burst: 1, cd: 0.1, life: 0.1 },
      },
    },

    drones: {
      name: t('Drohnen-Orbit'),
      desc: t('Drohnen kreisen um dich und rammen jeden Gegner, den sie streifen.'),
      color: '#5effa8',
      icon: 'drones',
      kind: 'orbit',
      maxLevel: 5,
      base: {
        count: 2,
        dmg: 12,
        radius: 70,
        speed: 3.0, // rad/s
        size: 8,
        hitCd: 0.4, // per-enemy hit cooldown (s)
        kb: 140,
        pulse: 0,
        pulseSpeed: 2.4,
        needleCd: 0,
        needleDmg: 0,
        needleSpeed: 620,
        needleRange: 260,
        needleSize: 3,
        needlePierce: 1,
      },
      levels: [
        { desc: t('2 Drohnen kreisen um dich und rammen Gegner.') },
        { add: { count: 1 }, desc: t('+1 Drohne.') },
        { add: { dmg: 6 }, desc: t('Schaden +6.') },
        { add: { speed: 1.0 }, desc: t('Rotation +33 %.') },
        { add: { radius: 18, size: 2, dmg: 3 }, desc: t('Orbit-Radius +26 %, größere Drohnen, Schaden +3.') },
      ],
      evolution: {
        id: 'droneHalo',
        name: t('Orbital-Halo'),
        desc: t('+2 Drohnen auf pulsierendem Orbit. Jede Drohne feuert Nadeln auf Gegner in der Nähe.'),
        color: '#ffd166',
        icon: 'droneHalo',
        requires: 'lens',
        add: { count: 2, dmg: 6, pulse: 0.22, needleCd: 1.0, needleDmg: 12 },
      },
    },

    chain: {
      name: t('Blitzkette'),
      desc: t('Ein Blitz trifft den nächsten Gegner und springt auf weitere über.'),
      color: '#9ad8ff',
      icon: 'chain',
      kind: 'chain',
      maxLevel: 5,
      base: {
        dmg: 18,
        cd: 1.4,
        range: 250,
        jumps: 2,
        jumpRange: 125,
        falloff: 0.85,
        kb: 25,
        strikes: 1,
        fork: 1,
        critArcs: 0,
      },
      levels: [
        { desc: t('Blitz trifft den nächsten Gegner und springt auf 2 weitere über.') },
        { add: { jumps: 1 }, desc: t('+1 Sprung.') },
        { add: { dmg: 8 }, desc: t('Schaden +8.') },
        { add: { range: 60, jumpRange: 32 }, desc: t('Reichweite und Sprungweite +25 %.') },
        { add: { cd: -0.4 }, desc: t('Abklingzeit -29 %.') }, // 1,4 s → 1,0 s
      ],
      evolution: {
        id: 'stormNet',
        name: t('Gewitter-Netz'),
        desc: t('Zwei Blitze zugleich, jeder verzweigt sich. Kritische Treffer erzeugen zusätzliche Bögen.'),
        color: '#c77dff',
        icon: 'stormNet',
        requires: 'sensor',
        add: { strikes: 1, fork: 1, dmg: 4, cd: -0.1, critArcs: 6 },
      },
    },

    wave: {
      name: t('Schockwelle'),
      desc: t('Eine Druckwelle um dich verletzt Gegner, stößt sie zurück und löscht Geschosse.'),
      color: '#ff7ad9',
      icon: 'wave',
      kind: 'pulse',
      maxLevel: 5,
      base: {
        dmg: 16,
        cd: 2.4,
        radius: 92,
        kb: 280,
        pulses: 1,
        pulseGap: 0.3,
        pulseScale: 1.25,
        slow: 0,
        slowTime: 0,
        shield: 0,
      },
      levels: [
        { desc: t('Druckwelle: Schaden, Rückstoß, löscht Geschosse.') },
        { add: { radius: 20 }, desc: t('Radius +22 %.') },
        { add: { dmg: 8 }, desc: t('Schaden +8.') },
        { add: { kb: 140, dmg: 3 }, desc: t('Rückstoß +50 %, Schaden +3.') },
        { add: { cd: -0.6 }, desc: t('Abklingzeit -25 %.') },
      ],
      evolution: {
        id: 'novaBastion',
        name: t('Nova-Bastion'),
        desc: t('Doppelte, riesige Welle. Verlangsamt Gegner und schenkt dir einen kurzen Schild.'),
        color: '#e8f7ff',
        icon: 'novaBastion',
        requires: 'plating',
        add: { radius: 30, dmg: 6, pulses: 1, slow: 0.25, slowTime: 0.6, shield: 0.35, cd: -0.1 },
      },
    },

    // Arsenal weapons (stage 2): `unlock` = price in the meta shop. A weapon with `unlock` only
    // appears as a level-up card once it is bought (createWorld opts.meta.weapons).
    // Balance gate (tests/sim.test.mjs 'arsenal benchmark', stage 3): one weapon alone at level 5 and
    // evolved, god mode, bot movement; crowd = the minute-3 horde, boss = a JÄGER with endless HP. DPS
    // relative to the mean of plasma and chain at the same tier (measured, 6 seeds):
    //   railgun L5 crowd 1,39 · boss 0,70   evolved 1,02 · 0,77   (lines of enemies, decent on bosses)
    //   mines   L5 crowd 1,53 · boss 0,32   evolved 0,91 · 0,28   (crowd specialist, weak on bosses)
    // Stage 3 retune: railgun falloff 0.65 → 0.6 and L2 +12 → +10 damage (was 1,69× in crowds at L5),
    // Ionen-Lanze falloff +0.15 (unchanged 0.85 when evolved); mines L2 +8 → +4 damage, L3 radius
    // +14 → +8 (was 1,98× at L5), Singularität +20 damage / +22 radius and a boss sets it off at once
    // instead of walking out of the fuse (was a weak upgrade: 0,90× crowd, ≈ 0,2× boss).
    railgun: {
      name: t('Railgun'),
      desc: t('Feuert einen Strahl, der jeden Gegner in seiner Linie durchschlägt.'),
      color: '#eef3ff',
      icon: 'railgun',
      kind: 'beam',
      unlock: 1500,
      maxLevel: 5,
      base: {
        dmg: 24,
        cd: 2.0,
        width: 8, // hits enemies within width / 2 + their radius of the line
        length: 460,
        count: 1,
        spread: 0.22, // rad between beams of one volley
        falloff: 0.6, // each further enemy on the beam takes this × the damage of the one before
        kb: 70,
        stun: 0, // s (evolution): hit enemies stop moving and attacking; bosses are immune
      },
      levels: [
        { desc: t('Strahl durchschlägt jeden Gegner in seiner Linie.') },
        { add: { dmg: 10 }, desc: t('Schaden +10.') },
        { add: { width: 5, falloff: 0.1 }, desc: t('Strahl 60 % breiter, verliert weniger Kraft pro Gegner.') },
        { add: { count: 1 }, desc: t('+1 Strahl im Fächer.') },
        { add: { cd: -0.5 }, desc: t('Abklingzeit -25 %.') },
      ],
      evolution: {
        id: 'ionLance',
        name: t('Ionen-Lanze'),
        desc: t('Drei breite Strahlen, die getroffene Gegner kurz lähmen.'),
        color: '#7a8cff',
        icon: 'ionLance',
        requires: 'cell',
        add: { count: 1, width: 6, dmg: 22, cd: -0.25, falloff: 0.15, stun: 0.45 },
      },
    },

    mines: {
      name: t('Minenleger'),
      desc: t('Legt Minen ab, die explodieren, sobald Gegner nahekommen.'),
      color: '#2bffc6',
      icon: 'mines',
      kind: 'mine',
      unlock: 3000,
      maxLevel: 5,
      base: {
        dmg: 14,
        cd: 1.8,
        count: 1, // mines per drop
        radius: 56, // blast radius
        trigger: 26, // enemy distance (+ its radius) that sets a mine off
        arm: 0.35, // s until a new mine is live
        life: 9, // s, then it blows up on its own
        max: 4, // live mines at once (oldest blows up first)
        kb: 220,
        pull: 0, // evolution: pull speed towards the mine (units/s); bosses are immune
        pullRadius: 0,
        size: 7,
      },
      fuse: 0.45, // evolution: s a triggered Singularität keeps pulling before it blows (a boss sets it off at once)
      levels: [
        { desc: t('Legt Minen ab, die bei Feindkontakt explodieren.') },
        { add: { dmg: 4 }, desc: t('Schaden +4.') },
        { add: { radius: 8 }, desc: t('Explosionsradius +14 %.') },
        { add: { count: 1, max: 2 }, desc: t('+1 Mine pro Wurf.') },
        { add: { cd: -0.45 }, desc: t('Abklingzeit -25 %.') },
      ],
      evolution: {
        id: 'singularity',
        name: t('Singularität'),
        desc: t('Minen saugen Gegner an, bevor sie gewaltig explodieren.'),
        color: '#7f9dff',
        icon: 'singularity',
        requires: 'magnet',
        add: { dmg: 20, radius: 22, pull: 170, pullRadius: 100, max: 1 },
      },

    },
  },

  // ---------------------------------------------------------------------------
  passives: {
    servo: {
      name: t('Servo-Antrieb'),
      desc: t('Erhöht dein Bewegungstempo.'),
      color: '#5effd2',
      icon: 'servo',
      maxLevel: 5,
      levels: [
        { pct: { moveSpeed: 0.08 }, desc: t('+8 % Bewegungstempo.') },
        { pct: { moveSpeed: 0.08 }, desc: t('+8 % Bewegungstempo.') },
        { pct: { moveSpeed: 0.08 }, desc: t('+8 % Bewegungstempo.') },
        { pct: { moveSpeed: 0.08 }, desc: t('+8 % Bewegungstempo.') },
        { pct: { moveSpeed: 0.08 }, desc: t('+8 % Bewegungstempo.') },
      ],
    },
    overclock: {
      name: t('Übertakter'),
      desc: t('Alle Waffen laden schneller nach.'),
      color: '#ff9f1c',
      icon: 'overclock',
      maxLevel: 5,
      levels: [
        { pct: { cooldown: -0.07 }, desc: t('Abklingzeit aller Waffen -7 %.') },
        { pct: { cooldown: -0.07 }, desc: t('Abklingzeit aller Waffen -7 %.') },
        { pct: { cooldown: -0.07 }, desc: t('Abklingzeit aller Waffen -7 %.') },
        { pct: { cooldown: -0.07 }, desc: t('Abklingzeit aller Waffen -7 %.') },
        { pct: { cooldown: -0.07 }, desc: t('Abklingzeit aller Waffen -7 %.') },
      ],
    },
    lens: {
      name: t('Fokuslinse'),
      desc: t('Vergrößert Fläche, Projektile und Reichweite.'),
      color: '#8fb8ff',
      icon: 'lens',
      maxLevel: 5,
      levels: [
        { pct: { area: 0.1, duration: 0.05 }, desc: t('+10 % Fläche, +5 % Geschoss-Reichweite.') },
        { pct: { area: 0.1, duration: 0.05 }, desc: t('+10 % Fläche, +5 % Geschoss-Reichweite.') },
        { pct: { area: 0.1, duration: 0.05 }, desc: t('+10 % Fläche, +5 % Geschoss-Reichweite.') },
        { pct: { area: 0.1, duration: 0.05 }, desc: t('+10 % Fläche, +5 % Geschoss-Reichweite.') },
        { pct: { area: 0.1, duration: 0.05 }, desc: t('+10 % Fläche, +5 % Geschoss-Reichweite.') },
      ],
    },
    magnet: {
      name: t('Magnetfeld'),
      desc: t('Zieht Kristalle und Credits aus größerer Entfernung an.'),
      color: '#c77dff',
      icon: 'magnet',
      maxLevel: 5,
      levels: [
        { pct: { magnet: 0.25 }, desc: t('+25 % Sammelradius.') },
        { pct: { magnet: 0.25 }, desc: t('+25 % Sammelradius.') },
        { pct: { magnet: 0.25 }, desc: t('+25 % Sammelradius.') },
        { pct: { magnet: 0.25 }, desc: t('+25 % Sammelradius.') },
        { pct: { magnet: 0.25 }, desc: t('+25 % Sammelradius.') },
      ],
    },
    plating: {
      name: t('Panzerplatten'),
      desc: t('Verringert jeden erlittenen Treffer und erhöht die HP.'),
      color: '#9aa7c7',
      icon: 'plating',
      maxLevel: 5,
      levels: [
        { add: { armor: 1 }, pct: { maxHp: 0.04 }, desc: t('+1 Panzerung, +4 % max. HP.') },
        { add: { armor: 1 }, pct: { maxHp: 0.04 }, desc: t('+1 Panzerung, +4 % max. HP.') },
        { add: { armor: 1 }, pct: { maxHp: 0.04 }, desc: t('+1 Panzerung, +4 % max. HP.') },
        { add: { armor: 1 }, pct: { maxHp: 0.04 }, desc: t('+1 Panzerung, +4 % max. HP.') },
        { add: { armor: 1 }, pct: { maxHp: 0.04 }, desc: t('+1 Panzerung, +4 % max. HP.') },
      ],
    },
    sensor: {
      name: t('Zielsensor'),
      desc: t('Mehr und härtere kritische Treffer.'),
      color: '#ff4d6d',
      icon: 'sensor',
      maxLevel: 5,
      levels: [
        { add: { crit: 0.05, critMult: 0.1 }, desc: t('+5 % Krit-Chance, +10 % Krit-Schaden.') },
        { add: { crit: 0.05, critMult: 0.1 }, desc: t('+5 % Krit-Chance, +10 % Krit-Schaden.') },
        { add: { crit: 0.05, critMult: 0.1 }, desc: t('+5 % Krit-Chance, +10 % Krit-Schaden.') },
        { add: { crit: 0.05, critMult: 0.1 }, desc: t('+5 % Krit-Chance, +10 % Krit-Schaden.') },
        { add: { crit: 0.05, critMult: 0.1 }, desc: t('+5 % Krit-Chance, +10 % Krit-Schaden.') },
      ],
    },
    cell: {
      name: t('Energiezelle'),
      desc: t('Erhöht den Schaden aller Waffen.'),
      color: '#ffd23f',
      icon: 'cell',
      maxLevel: 5,
      levels: [
        { pct: { damage: 0.1 }, desc: t('+10 % Schaden.') },
        { pct: { damage: 0.1 }, desc: t('+10 % Schaden.') },
        { pct: { damage: 0.1 }, desc: t('+10 % Schaden.') },
        { pct: { damage: 0.1 }, desc: t('+10 % Schaden.') },
        { pct: { damage: 0.1 }, desc: t('+10 % Schaden.') },
      ],
    },
    nanobots: {
      name: t('Nanobots'),
      desc: t('Repariert dich laufend.'),
      color: '#4dff88',
      icon: 'nanobots',
      maxLevel: 5,
      levels: [
        { add: { regen: 0.3 }, desc: t('+0,3 HP pro Sekunde.') },
        { add: { regen: 0.3 }, desc: t('+0,3 HP pro Sekunde.') },
        { add: { regen: 0.3 }, desc: t('+0,3 HP pro Sekunde.') },
        { add: { regen: 0.3 }, desc: t('+0,3 HP pro Sekunde.') },
        { add: { regen: 0.4 }, desc: t('+0,4 HP pro Sekunde.') },
      ],
    },
  },

  // ---------------------------------------------------------------------------
  // Enemies: hp/speed/damage are base values; the director scales them over time.
  // credit = drop chance per kill, group = pack size when spawned by the director.
  enemies: {
    glitch: {
      name: t('Glitch'),
      desc: t('Schneller, zerbrechlicher Schwärmer. Kommt selten allein.'),
      color: '#ff3df2',
      shape: 'tri',
      ai: 'chase',
      radius: 9,
      hp: 7,
      speed: 106,
      damage: 7,
      xp: 1,
      credit: 0.05,
      kbRes: 0,
      mass: 1,
      wobble: 0.45,
      wobbleFreq: 5,
      group: [1, 3],
    },
    brute: {
      name: t('Koloss'),
      desc: t('Langsamer Panzer. Trifft hart und lässt sich kaum zurückstoßen.'),
      color: '#ff8a2a',
      shape: 'square',
      ai: 'chase',
      radius: 18,
      hp: 58,
      speed: 54,
      damage: 16,
      xp: 6,
      credit: 0.2,
      kbRes: 0.8,
      mass: 4,
      wobble: 0,
      wobbleFreq: 0,
      group: [1, 1],
    },
    dasher: {
      name: t('Sprinter'),
      desc: t('Visiert dich an, zeigt seine Bahn und sprintet los. Weich seitlich aus!'),
      color: '#ffe23d',
      shape: 'arrow',
      ai: 'dasher',
      radius: 12,
      hp: 18,
      speed: 92,
      damage: 13,
      xp: 3,
      credit: 0.1,
      kbRes: 0.3,
      mass: 1.5,
      wobble: 0,
      wobbleFreq: 0,
      group: [1, 1],
      triggerDist: 165,
      teleTime: 0.7, // telegraph 0 → 1
      lockAt: 0.45, // fraction of the telegraph after which the aim is locked
      teleLen: 240,
      dashSpeed: 600,
      recover: 0.75,
      cooldown: 1.4,
    },
    shooter: {
      name: t('Schütze'),
      desc: t('Hält Abstand, umkreist dich und feuert langsame Geschosse.'),
      color: '#9dff3a',
      shape: 'hex',
      ai: 'shooter',
      radius: 13,
      hp: 20,
      speed: 78,
      damage: 8,
      xp: 3,
      credit: 0.12,
      kbRes: 0.2,
      mass: 1.5,
      wobble: 0,
      wobbleFreq: 0,
      group: [1, 1],
      // Orbit distance. Must stay below view.width / 2 − targeting.viewInset − radius × elite.radiusMul
      // − margin (≈ 159 for elites), so shooters circle inside the 400-unit portrait view; the AI
      // also clamps it to the current view.
      keepDist: 165,
      fireEvery: 2.5,
      aimTime: 0.45,
      bulletSpeed: 135,
      bulletDmg: 9,
      bulletRadius: 5,
      bulletLife: 4.5,
      strafeTime: 2.2,
    },
    splitter: {
      name: t('Teiler'),
      desc: t('Zerfällt beim Tod in kleine Glitches.'),
      color: '#a66bff',
      shape: 'diamond',
      ai: 'chase',
      radius: 15,
      hp: 32,
      speed: 70,
      damage: 10,
      xp: 3,
      credit: 0.1,
      kbRes: 0.4,
      mass: 2,
      wobble: 0.2,
      wobbleFreq: 2.5,
      group: [1, 1],
      splitMin: 2,
      splitMax: 3,
      childType: 'glitch',
      childHp: 0.55, // × glitch hp
      childRadius: 7,
      childSpeed: 1.1, // × glitch speed
    },
    // 2.0 (zone 4 ION-STURM; the other zones' mix leaves them out). New types always go to the end:
    // the director's weighted pick skips zero weights, so the older zones keep their spawn streams.
    funke: {
      name: t('Funke'),
      desc: t('Zuckt im Zickzack heran – fast nie allein, fast nie geradeaus.'),
      color: '#f4ff6b',
      shape: 'spark',
      ai: 'chase',
      radius: 8,
      hp: 6,
      speed: 124,
      damage: 7,
      xp: 1,
      credit: 0.05,
      kbRes: 0,
      mass: 0.8,
      wobble: 0,
      wobbleFreq: 0,
      group: [3, 5],
      zigzag: 0.85, // rad off the direct line, the side flips every zigEvery s (sharp turns)
      zigEvery: 0.34,
    },
    weber: {
      name: t('Weber'),
      desc: t('Kreist um dich und zieht eine Stromspur hinter sich her. Nicht hindurchfliegen!'),
      color: '#c9a7ff',
      shape: 'weaver',
      ai: 'weaver',
      radius: 14,
      hp: 26,
      speed: 104,
      damage: 10,
      xp: 3,
      credit: 0.12,
      kbRes: 0.3,
      mass: 1.5,
      wobble: 0,
      wobbleFreq: 0,
      group: [1, 1],
      // orbits the player between orbitMin and orbitMax (the radius swings with orbitTime), so its
      // trail sweeps across the player's path; it only drops trail inside the attack frame
      orbitMin: 80,
      orbitMax: 165,
      orbitTime: 2.8,
      turnEvery: 4.5, // s between changes of the circling direction
      trailEvery: 0.15, // s between two trail segments
      trailLife: 1.5, // s a segment stays live
      trailWidth: 5, // half width (world units)
      trailDmg: 8, // × director × zone × heat, like contact damage
      trailArm: 0.12, // s after dropping before a segment hurts (it fades in first)
    },
  },

  // Elites: any type, scaled up, drop credits + a big crystal. Chance grows with time.
  elite: {
    hpMul: 7,
    radiusMul: 1.45,
    damageMul: 1.4,
    speedMul: 0.95,
    kbRes: 0.6,
    xpMul: 8,
    xpBonus: 10,
    credits: [4, 7],
    healChance: 0.3,
    magnetChance: 0.2,
    baseChance: 0.002,
    chancePerMin: 0.0035,
    maxChance: 0.025,
    minTime: 45,
  },

  // ---------------------------------------------------------------------------
  // Bosses (stage 2, src/game/bosses.js). They live in the enemy pool with `boss` = 1 (mini-boss) /
  // 2 (zone boss), `type` = the key below, and their own AI. name/title/color/accent/shape/radius are
  // read by render and UI. hp = value at heat 0 in zone 1 at the scheduled time; the simulation
  // scales it with zone.bossHpMul and heat (world.mods.bossHp; mini-bosses with zone.miniHpMul, default
  // bossHpMul: world.mods.miniHp), repeat mini-bosses with hpRepeat per repeat; damage with zone.damageMul and
  // heat (world.mods.damage). The special abilities hit them on a fixed scale (abilities.bossDirector, 2.0.4).
  // Measured targets (bot, typical build, see tests/sim.test.mjs): JÄGER 12–25 s at 2:00 and 4:00,
  // zone boss 40–75 s at 5:00.
  //
  // patterns: tried in this order whenever the boss is idle, on screen and the pattern's cooldown
  // (`every` s, first one after every × first) has run out. Telegraph times never shrink; phases
  // (phaseRate per phase) and enrage (enrageMul) only shorten the cooldowns and pauses.
  //   dash     lane telegraph `tele` s (aim locks at lockAt), dash `speed` × `time`, `recover` s;
  //            chain dashes in a row (+chainPerPhase per phase, later ones with tele × chainTele);
  //            optional `ring` of bullets when a dash ends
  //   ring     ring telegraph, then `count` bullets in all directions
  //   fan      aim telegraph, then `count` bullets over `spread` rad (volleys, +volleysPhase2)
  //   spiral   ring telegraph, then `arms` rotating streams for `time` s (`rate` shots/s per arm)
  //   summon   short ring telegraph, then `count` × `type` around the boss (not counted by the director)
  //   teleport target marker at `dist` from the player, blink there, optional `ring`
  //   orbs     aim telegraph, then `count` slow orbs that turn towards the player (`homing` rad/s)
  // Bullet counts grow with phaseCount per phase. dmg values are base values × zone × heat.
  bosses: {
    miniFirstAt: 120, // s: mini-boss at 2:00, 4:00, 6:00 …
    miniEvery: 120,
    // 2.0: the mini-bosses take turns (2:00 JÄGER, 4:00 PHALANX, 6:00 JÄGER …) in every zone
    miniTypes: ['hunter', 'phalanx'],
    zoneAt: 300, // s: the zone boss arrives instead of the 5:00 portal (must lie on the portal grid)
    spawnDist: 300, // from the player (outside the view, it walks in from the left or right)
    spawnSpread: 1.1, // rad around horizontal for the spawn side
    zoneSpawnRate: 0.4, // director rate multiplier while the zone boss lives
    zoneSpawnMax: 0.6, // director alive cap multiplier while the zone boss lives
    zoneDampUntil: 60, // s into the fight the relief starts to fade …
    zoneDampFade: 30, // … and is gone this much later (stalling the boss never pays)
    enrageAfter: 90, // s alive, then faster patterns and movement (no endless kiting)
    enrageMul: 1.3,
    phaseRate: 0.18, // pattern cooldowns run this much faster per phase
    phaseCount: 0.25, // bullet / summon counts × (1 + phaseCount × phase)
    gap: 0.5, // s of plain movement between two patterns
    introGap: 1.0, // s after spawning before the first pattern
    mass: 40, // separation: the horde cannot push a boss around
    bulletBudget: 150, // live boss bullets at most (the enemy bullet pool holds 300)
    summonCap: 30, // live summons at most
    // off screen or farther than dist: catches up speedMul × faster, at least playerMul × the player's speed
    leash: { dist: 380, speedMul: 2.4, playerMul: 1.05 },
    hunter: {
      name: t('JÄGER'),
      title: t('Mini-Boss'),
      desc: t('Jagt dich mit Sprints und Geschossringen.'),
      color: '#ff2d55',
      accent: '#ffd23f',
      shape: 'star',
      radius: 26,
      hp: 1000,
      hpRepeat: 3.2, // each later JÄGER: hp × (1 + hpRepeat × repeats)
      dmgRepeat: 0.35, // … and damage × (1 + dmgRepeat × repeats)
      speed: 74,
      damage: 20,
      kbRes: 0.9,
      xp: 60,
      credits: 40, // credit cache dropped on kill (× creditGain × heat × zone creditMul)
      chestCredits: 15, // bonus credits in the chest (same multipliers)
      chest: true,
      heal: true, // drops a repair kit
      spin: 2.4, // rad/s sprite rotation
      phases: [0.5],
      patterns: [
        { kind: 'dash', every: 4.5, first: 0.3, tele: 0.8, lockAt: 0.6, speed: 540, time: 0.5, recover: 0.35, chain: 1, chainPerPhase: 1 },
        { kind: 'ring', every: 3.6, first: 0.6, tele: 0.6, count: 12, speed: 150, dmg: 10, r: 6, life: 4 },
      ],
    },
    boss1: {
      name: t('OVERSEER'),
      title: t('Zonen-Boss · Neon-Distrikt'),
      desc: t('Wacht über den Distrikt. Fächerschüsse, Spiralen, Glitch-Schwärme.'),
      color: '#ff3df2',
      accent: '#3ef6ff',
      shape: 'boss',
      radius: 46,
      hp: 26000,
      speed: 70,
      damage: 28,
      kbRes: 1,
      xp: 300,
      credits: 150,
      chestCredits: 50,
      chest: true,
      heal: true,
      spin: 0.5,
      keepDist: 140, // hovers at this distance and circles the player
      phases: [0.66, 0.33], // hp fractions where the next phase starts (event bossPhase)
      patterns: [
        { kind: 'dash', every: 6, first: 0.5, tele: 0.9, lockAt: 0.6, speed: 520, time: 0.55, recover: 0.4, chain: 1, chainPerPhase: 0.5 },
        { kind: 'spiral', every: 8, first: 0.6, tele: 0.6, time: 3, arms: 2, armsPerPhase: 1, rate: 7, turn: 2.2, speed: 140, dmg: 10, r: 5.5, life: 4.5 },
        { kind: 'summon', every: 9, first: 0.5, tele: 0.5, type: 'glitch', count: 8 },
        { kind: 'fan', every: 2.4, first: 0.2, tele: 0.5, count: 5, spread: 0.6, speed: 170, dmg: 12, r: 6, life: 4, volleys: 1, volleysPhase2: 1 },
      ],
    },
    boss2: {
      name: t('SANDWURM'),
      title: t('Zonen-Boss · Synth-Wüste'),
      desc: t('Pflügt in langen Sprints durch die Wüste und lässt Schockringe zurück.'),
      color: '#ff9a3c',
      accent: '#a66bff',
      shape: 'boss',
      radius: 50,
      hp: 30000,
      speed: 82,
      damage: 32,
      kbRes: 1,
      xp: 360,
      credits: 150,
      chestCredits: 50,
      chest: true,
      heal: true,
      spin: 0.7,
      phases: [0.66, 0.33],
      patterns: [
        {
          kind: 'dash',
          every: 5,
          first: 0.4,
          tele: 1.0,
          lockAt: 0.6,
          speed: 600,
          time: 0.5,
          recover: 0.45,
          chain: 1,
          chainPerPhase: 1,
          chainTele: 0.65,
          ring: { count: 14, speed: 130, dmg: 13, r: 6, life: 4 },
        },
        { kind: 'summon', every: 10, first: 0.6, tele: 0.5, type: 'dasher', count: 4 },
        { kind: 'fan', every: 3, first: 0.3, tele: 0.5, count: 7, spread: 0.9, speed: 160, dmg: 12, r: 6, life: 4, volleys: 1 },
      ],
    },
    boss3: {
      name: t('VOID-HERZ'),
      title: t('Zonen-Boss · Void-Kern'),
      desc: t('Pulsierender Kern. Springt, rotiert Geschossströme, ruft Schützen.'),
      color: '#4dff88',
      accent: '#ff3b4d',
      shape: 'boss',
      radius: 48,
      hp: 27000,
      speed: 72,
      damage: 34,
      kbRes: 1,
      xp: 420,
      credits: 150,
      chestCredits: 50,
      chest: true,
      heal: true,
      spin: 0.9,
      keepDist: 130,
      phases: [0.66, 0.33],
      patterns: [
        { kind: 'teleport', every: 7, first: 0.5, tele: 0.9, dist: 170, ring: { count: 12, speed: 120, dmg: 12, r: 6, life: 4 } },
        { kind: 'spiral', every: 7, first: 0.7, tele: 0.7, time: 3.5, arms: 3, armsPerPhase: 1, rate: 4, turn: 1.4, speed: 150, dmg: 12, r: 6, life: 4.5, move: 0.4 },
        { kind: 'summon', every: 11, first: 0.6, tele: 0.5, type: 'shooter', count: 3 },
        { kind: 'orbs', every: 4.5, first: 0.3, tele: 0.5, count: 3, spread: 0.9, speed: 90, homing: 1.2, life: 6, dmg: 16, r: 9 },
      ],
    },
    // 2.0: the second mini-boss. shield: hits from the front (±arc rad around the way it faces) lose
    // `block` of their damage; it turns towards the player at `turn` rad/s (slower than a player
    // circling it) and keeps its heading while it charges – flank it, or hit its back after a charge.
    //   mines  ring telegraph, then `count` mines (+countPerPhase) around the player, each with a fuse
    //          of `warn` s (staggered); they only hurt the player
    phalanx: {
      name: t('PHALANX'),
      title: t('Mini-Boss'),
      desc: t('Frontschild, Sturmlauf, Schockwelle und Minen. Greif von der Seite an!'),
      color: '#8fa8ff',
      accent: '#ffb02e',
      shape: 'bulwark', // 2.0 QA: its own shield hull (render/sprites.js)
      radius: 28,
      hp: 820, // the shield makes it last longer than its HP says: target 15–28 s at 4:00 (mid meta)
      hpRepeat: 3.2,
      dmgRepeat: 0.35,
      speed: 58,
      damage: 22,
      kbRes: 1,
      xp: 70,
      credits: 45,
      chestCredits: 18,
      chest: true,
      heal: true,
      spin: 0.4,
      shield: { arc: 1.1, block: 0.9, turn: 0.75 },
      phases: [0.5],
      patterns: [
        { kind: 'dash', every: 5.5, first: 0.5, tele: 0.9, lockAt: 0.6, speed: 470, time: 0.55, recover: 1.1, chain: 1, chainPerPhase: 1 },
        { kind: 'ring', every: 6.5, first: 0.8, tele: 0.8, count: 16, speed: 130, dmg: 11, r: 7, life: 4 },
        { kind: 'mines', every: 8, first: 0.4, tele: 0.6, count: 5, countPerPhase: 2, warn: 1.6, stagger: 0.08, r: 34, dmg: 18, spread: 140 },
      ],
    },
    // 2.0: zone boss of ION-STURM. Its own pattern kinds (bosses.js) work through the hazards:
    //   strikes  ring telegraph, then `count` lightning strikes (+countPerPhase per phase) around the
    //            player, each with its own warning of `warn` s (staggered by `stagger`); the first
    //            lands where the player is. Strikes hit the horde too (enemyDmg), never a boss.
    //   wheel    ring telegraph, then `arms` electric spokes around the boss: `warn` s dim, then live
    //            for `time` s while turning at `turn` rad/s (the direction flips each time)
    //   eye      from phase minPhase: the storm eye – a ring centred on the player that shrinks from r0
    //            to r1 within `time` s after a `warn` s warning; outside it the storm hurts
    // minPhase (any pattern): not before this boss phase (0 = from the start).
    boss4: {
      name: t('TEMPEST'),
      title: t('Zonen-Boss · Ion-Sturm'),
      desc: t('Ruft Blitze herab, dreht ein Blitzrad und schließt dich im Sturmauge ein.'),
      color: '#6fb6ff',
      accent: '#f4ff6b',
      shape: 'tempest', // 2.0 QA: its own lightning pinwheel (render/sprites.js)
      radius: 50,
      hp: 26000,
      speed: 76,
      damage: 32,
      kbRes: 1,
      xp: 480,
      credits: 150,
      chestCredits: 50,
      chest: true,
      heal: true,
      spin: 1.1,
      keepDist: 150,
      phases: [0.66, 0.33],
      patterns: [
        { kind: 'eye', every: 15, first: 0.25, tele: 0.8, minPhase: 2, warn: 1.2, r0: 270, r1: 125, time: 6, dmg: 16 },
        { kind: 'strikes', every: 5.5, first: 0.3, tele: 0.6, count: 4, countPerPhase: 2, warn: 1.0, stagger: 0.14, r: 44, dmg: 22, enemyDmg: 30, spread: 150 },
        { kind: 'wheel', every: 9, first: 0.8, tele: 0.7, arms: 3, armsPerPhase: 1, warn: 0.9, len: 230, width: 7, time: 4, turn: 1.05, dmg: 18 },
        { kind: 'summon', every: 10, first: 0.6, tele: 0.5, type: 'funke', count: 10 },
        { kind: 'fan', every: 3, first: 0.3, tele: 0.5, count: 5, spread: 0.7, speed: 165, dmg: 12, r: 6, life: 4, volleys: 1, volleysPhase2: 1 },
      ],
    },
  },

  // ---------------------------------------------------------------------------
  // Director: keyframes are interpolated linearly; after the last one `overtime`
  // keeps raising pressure per minute. Events ignore `max` (but not pool capacity).
  // Steady ramp: spawned enemy HP per second (rate × hp) doubles about every 40–65 s from the
  // first second to 6:00, with no step after 4:30, so pressure builds with the run instead of a
  // calm first four minutes followed by a wall. Speed grows in overtime too, so runs always end.
  spawner: {
    margin: 48, // spawn distance outside the visible view
    aheadChance: 0.35, // share of spawns placed in the movement direction
    aheadSpread: 1.0, // rad
    recycleMargin: 340, // enemies further outside the view are moved ahead of the player
    maxBacklog: 6,
    timeline: [
      // 0–60 s: slightly more than the starting plasma can kill (1.67/s), so the first seconds
      // already show a stream of 3–6 enemies on screen instead of a lone glitch now and then.
      { t: 0, rate: 1.6, max: 22, hp: 1.0, dmg: 1.0, spd: 1.0, mix: { glitch: 10, brute: 0, dasher: 0, shooter: 0, splitter: 0 } },
      { t: 30, rate: 2.4, max: 40, hp: 1.1, dmg: 1.0, spd: 1.0, mix: { glitch: 10, brute: 0, dasher: 0, shooter: 0, splitter: 0 } },
      { t: 60, rate: 3.4, max: 70, hp: 1.35, dmg: 1.1, spd: 1.03, mix: { glitch: 10, brute: 1.2, dasher: 0.6, shooter: 0, splitter: 1.0 } },
      { t: 100, rate: 4.8, max: 110, hp: 1.8, dmg: 1.2, spd: 1.05, mix: { glitch: 10, brute: 1.6, dasher: 1.6, shooter: 1.0, splitter: 1.6 } },
      { t: 150, rate: 6.5, max: 160, hp: 2.5, dmg: 1.35, spd: 1.08, mix: { glitch: 10, brute: 2.0, dasher: 2.0, shooter: 1.6, splitter: 2.0 } },
      { t: 210, rate: 8.5, max: 220, hp: 3.6, dmg: 1.55, spd: 1.11, mix: { glitch: 10, brute: 2.4, dasher: 2.4, shooter: 2.0, splitter: 2.4 } },
      { t: 270, rate: 11, max: 280, hp: 5.6, dmg: 1.8, spd: 1.14, mix: { glitch: 10, brute: 2.8, dasher: 2.6, shooter: 2.4, splitter: 2.8 } },
      { t: 300, rate: 13, max: 320, hp: 8, dmg: 2.05, spd: 1.17, mix: { glitch: 10, brute: 3.0, dasher: 2.8, shooter: 2.6, splitter: 3.0 } },
      { t: 360, rate: 17, max: 400, hp: 15, dmg: 2.6, spd: 1.25, mix: { glitch: 10, brute: 3.2, dasher: 3.0, shooter: 2.8, splitter: 3.2 } },
    ],
    // Relative growth per minute after the last keyframe. spd = enemy move speed: without it a
    // moving player outruns the capped horde forever (glitch 1.25 × 106 < VEX 165).
    overtime: { rate: 0.3, max: 0.12, hp: 1.2, dmg: 0.5, spd: 0.12 },
    events: [
      { t: 50, kind: 'ring', type: 'glitch', count: 18 },
      { t: 75, kind: 'elite', type: 'brute', count: 1 },
      { t: 100, kind: 'swarm', type: 'glitch', count: 24 },
      { t: 135, kind: 'ring', type: 'splitter', count: 10 },
      { t: 150, kind: 'elite', type: 'splitter', count: 1 },
      { t: 170, kind: 'swarm', type: 'dasher', count: 7 },
      { t: 200, kind: 'ring', type: 'glitch', count: 34 },
      { t: 215, kind: 'elite', type: 'dasher', count: 1 },
      { t: 235, kind: 'swarm', type: 'brute', count: 8 },
      { t: 260, kind: 'ring', type: 'shooter', count: 9 },
      { t: 275, kind: 'elite', type: 'shooter', count: 1 },
      { t: 290, kind: 'ring', type: 'glitch', count: 46 },
      { t: 320, kind: 'swarm', type: 'splitter', count: 14 },
      { t: 335, kind: 'elite', type: 'brute', count: 2 },
      { t: 345, kind: 'ring', type: 'brute', count: 14 },
    ],
  },

  // ---------------------------------------------------------------------------
  characters: {
    vex: {
      name: t('VEX'),
      title: t('Allrounder'),
      desc: t('Ausgewogener Runner mit Plasma-Bolzen. +10 % Tempo.'),
      color: '#3ef6ff',
      startWeapon: 'plasma',
      cost: 0,
      mods: { pct: { moveSpeed: 0.1 } },
    },
    nova: {
      name: t('NOVA'),
      title: t('Drohnen-Spezialistin'),
      desc: t('Startet mit Drohnen-Orbit. +20 % Fläche, +30 % Magnet, -15 % HP.'),
      // 2.1 (user decision 04.12.2026: „Krait mit Schockwelle muss rosa sein und Nova mit dem Orbit grün“): NOVA
      // and KRAIT swapped their colours, so every runner wears the colour of its start weapon – on the card, in
      // the shop and in the run (Drohnen-Orbit green, Schockwelle pink; VEX and Plasma-Bolzen were both cyan
      // already). Until 2.0.4 NOVA was pink with green drones and KRAIT green with a pink shockwave.
      color: '#7dff6a',
      startWeapon: 'drones',
      cost: 1500,
      mods: { pct: { area: 0.2, magnet: 0.3, maxHp: -0.15 } },
    },
    krait: {
      name: t('KRAIT'),
      title: t('Bollwerk'),
      desc: t('Startet mit Schockwelle. +40 % HP, +2 Panzerung, -15 % Abklingzeit, -5 % Tempo.'),
      color: '#ff6ad5', // 2.1: swapped with NOVA (see there) – pink like its Schockwelle
      startWeapon: 'wave',
      cost: 4000,
      // The faster cooldown carries the slow-killing Schockwelle start (without it the most expensive
      // runner earned less than the free VEX); the gate keeps survival within ±20 % of VEX.
      mods: { add: { armor: 2 }, pct: { maxHp: 0.4, moveSpeed: -0.05, cooldown: -0.15 } },
    },
  },

  // ---------------------------------------------------------------------------
  // Meta shop (stage 2, src/meta/shop.js). Insertion order = display order. Every bought level adds
  // `mods` once (same format as passives, → createWorld opts.meta.add/pct); `effect` holds the
  // non-stat bonuses per level: rerolls (+n per run), revives (automatic revives per run),
  // retention (+share of credits kept on death, capped at run.retentionMax).
  // cost[i] = price of level i + 1. Characters (CONFIG.characters[id].cost) and arsenal weapons
  // (CONFIG.weapons[id].unlock) are bought in the same shop.
  // Economy target (heat 0, zone 1, no upgrades): extraction at 1:00 ≈ 40 credits, 2:00 ≈ 120,
  // 3:00 ≈ 250, full run with the zone boss ≈ 650. The first upgrade is affordable after 1–2 runs.
  // Progression length: levels 1–3 grow ≈ ×2.75 per level (×3.2 for armor / regen / reroll, ×3 for
  // the vault), the top levels jump (5-level upgrades: level 4 ≈ ×4.4, level 5 ≈ ×4.1; the last level
  // of armor / regen / reroll / vault ≈ ×6; Phönix-Protokoll 30,000), because a late run keeps
  // 10–30× an early one: heat (credits up to ×3.5; 2.1: ×2, and only as far as the zone's heat cap carries –
  // ×1.3 in zone 1, ×2 only in ION-STURM), zone (creditMul up to 3.0, ION-STURM), Schmuggler-Chip.
  // All levels together: 362,440 credits (2.0 Phase 6: + Spezialkern, Blitzableiter, Bossbrecher =
  // 470,460, every level below Phönix; the careers below were measured before them). Careers (stage 3: real src/game +
  // src/meta, 0.2-s-reaction bot in the highest unlocked zone, 55 % portal-3 extractions / 25 % full runs / 20 % deaths,
  // cheapest purchase first, with login, missions, daily, mining and pass): 4 runs + the daily a day
  // complete the shop after ≈ 18–20 days (≈ 6.5–8 h of play, then ≈ 25–30k credits a day), weak
  // builds (random cards) ≈ 33 days, one run a day ≈ 66 days; the first upgrade comes after run 1.
  // Before (zone-1 gate, 182,440 credits, Phönix 15,000) a regular player completed it after ≈ 11 days.
  // 2.0.4 (chained careers with ION-STURM, 04.12.2026): far faster than that target – a 0.2-s bot paid for all
  // upgrades after 39–43 runs (≈ day 10 at 4 runs a day, late days 50–63k). 2.0.4 made the one-time rewards and
  // the zone bosses 2–4 harder (ARCHITECTURE §30); the late economy of skilled players is still above target.
  // Gate (tests/sim.test.mjs): all levels together ≥ 45 × and the priciest level ≥ 3 × the credits
  // a fully upgraded 3-minute run at max heat keeps in the top zone, where a maxed player farms
  // (≈ 6,800; the same run in zone 1 keeps ≈ 2,900).
  shop: {
    upgrades: {
      hp: { name: t('Verstärkter Rumpf'), desc: t('+8 % max. HP'), icon: 'heal', color: '#ff4d79', maxLevel: 5, cost: [100, 280, 760, 3400, 13700], mods: { pct: { maxHp: 0.08 } } },
      damage: { name: t('Waffenkalibrierung'), desc: t('+6 % Grundschaden'), icon: 'cell', color: '#ffd23f', maxLevel: 5, cost: [150, 410, 1100, 5000, 20600], mods: { pct: { damage: 0.06 } } },
      speed: { name: t('Schubdüsen'), desc: t('+4 % Tempo'), icon: 'servo', color: '#5effd2', maxLevel: 5, cost: [120, 330, 910, 4000, 16600], mods: { pct: { moveSpeed: 0.04 } } },
      cooldown: { name: t('Kühlsystem'), desc: t('-4 % Abklingzeit'), icon: 'overclock', color: '#ff9f1c', maxLevel: 5, cost: [180, 500, 1400, 5900, 25200], mods: { pct: { cooldown: -0.04 } } },
      magnet: { name: t('Traktorstrahl'), desc: t('+12 % Sammelradius'), icon: 'magnet', color: '#c77dff', maxLevel: 5, cost: [80, 220, 610, 2700, 11000], mods: { pct: { magnet: 0.12 } } },
      armor: { name: t('Titanhülle'), desc: t('+1 Panzerung (ein Treffer kostet immer mindestens 1 HP)'), icon: 'plating', color: '#9aa7c7', maxLevel: 3, cost: [300, 960, 6200], mods: { add: { armor: 1 } } },
      regen: { name: t('Nano-Reparatur'), desc: t('+0,2 HP pro Sekunde'), icon: 'nanobots', color: '#4dff88', maxLevel: 3, cost: [250, 800, 5200], mods: { add: { regen: 0.2 } } },
      crit: { name: t('Zielcomputer'), desc: t('+3 % Krit-Chance'), icon: 'sensor', color: '#ff4d6d', maxLevel: 5, cost: [150, 410, 1100, 5000, 20600], mods: { add: { crit: 0.03 } } },
      area: { name: t('Feldverstärker'), desc: t('+5 % Fläche'), icon: 'lens', color: '#8fb8ff', maxLevel: 5, cost: [160, 440, 1200, 5300, 22100], mods: { pct: { area: 0.05 } } },
      xp: { name: t('Datenlink'), desc: t('+6 % XP'), icon: 'xp', color: '#3fd0ff', maxLevel: 5, cost: [120, 330, 910, 4000, 16600], mods: { pct: { xpGain: 0.06 } } },
      credits: { name: t('Schmuggler-Chip'), desc: t('+8 % Credits'), icon: 'credits', color: '#ffd23f', maxLevel: 5, cost: [200, 550, 1500, 6700, 27600], mods: { pct: { creditGain: 0.08 } } },
      luck: { name: t('Glücksmodul'), desc: t('+8 % Glück (Heilung, Magnete, Elite-Beute)'), icon: 'luck', color: '#6bff8e', maxLevel: 5, cost: [120, 330, 910, 4000, 16600], mods: { pct: { luck: 0.08 } } },
      retention: { name: t('Notfall-Tresor'), desc: t('+5 % Credits bei Tod (30 % → 50 %)'), icon: 'vault', color: '#ffb02e', maxLevel: 4, cost: [300, 900, 2700, 16200], effect: { retention: 0.05 } },
      reroll: { name: t('Neu mischen'), desc: t('+1× Neu mischen pro Run'), icon: 'reroll', color: '#3ef6ff', maxLevel: 3, cost: [400, 1300, 8200], effect: { rerolls: 1 } },
      revive: { name: t('Phönix-Protokoll'), desc: t('1× automatische Wiederbelebung pro Run'), icon: 'revive', color: '#ff7a3c', maxLevel: 1, cost: [30000], effect: { revives: 1 } },
      // stage 3: offline mining bot level (CONFIG.mining.rate[level]); no effect inside a run
      mining: { name: t('Mining-Rig'), desc: t('Mining-Bot sammelt mehr Credits pro Stunde'), icon: 'mining', color: '#3ef6ff', maxLevel: 5, cost: [200, 550, 1500, 6700, 27600], effect: { mining: 1 } },
      // 2.0 Phase 6: upgrades for the 2.0 content (stats.base abilityCooldown / hazardDamage /
      // bossDamage). Appended (display order). Whoever had Kernboost keeps it (user decision 02.12.2026:
      // profile.overclockOpen, 2.0.4 also a bought level – meta/shop.js overclockUnlocked); only a profile
      // that never had it needs these at max as well. A later upgrade (or a higher maxLevel) needs a
      // profile version step for Kernboost – tests/kernboost.test.mjs, ARCHITECTURE §26.
      // Blitzableiter: everything on the ground that hurts – ION-STURM and TEMPEST lightning, WEBER
      // trails, TEMPEST's wheel and storm eye, PHALANX mines (never bullets or contact damage).
      // Bossbrecher: JÄGER, PHALANX and the zone bosses (every enemy with boss > 0).
      abilityCore: { name: t('Spezialkern'), desc: t('-4 % Abklingzeit der Spezialattacken'), icon: 'sparkle', color: '#ff3df2', maxLevel: 5, cost: [200, 550, 1500, 6700, 27600], mods: { pct: { abilityCooldown: -0.04 } } },
      lightningRod: { name: t('Blitzableiter'), desc: t('-6 % Schaden durch Blitze, Stromspuren und Minen'), icon: 'chain', color: '#4d8dff', maxLevel: 5, cost: [210, 580, 1600, 7000, 28900], mods: { pct: { hazardDamage: -0.06 } } },
      bossBreaker: { name: t('Bossbrecher'), desc: t('+6 % Schaden gegen Bosse und Mini-Bosse'), icon: 'boss', color: '#ff3b4d', maxLevel: 5, cost: [180, 500, 1400, 5900, 25200], mods: { pct: { bossDamage: 0.06 } } },
    },
    // Stage 4 "Kernboost" (id 'overclock', profile.overclock; meta/shop.js): the late credit sink.
    // Named "Übertakten" until the 1.0.0 polish: one letter away from the passive Übertakter
    // (passives.overclock, "Evo braucht: Übertakter" on the level-up cards), the two read as one
    // thing; the ids stay, no migration. Unlocked once every upgrade above is maxed – and open for good
    // from then on (a later upgrade only counts for players who never had it); level n costs
    // baseCost × growth^(n − 1), rounded to 100 (20.000, 23.000, 26.500 … level 10: 70.400, level
    // 20: 284.600; levels 1–10 together ≈ 406k, 1–20 ≈ 2,05M; from level 79 on a level costs more
    // than MAX_CREDITS, so maxLevel is a formality). Every level adds `mods`
    // once (+2 % damage, the upgrade format, summed into MetaBonuses.pct by computeMetaBonuses) – never
    // in the daily or its leaderboard (createWorld daily: meta null). Careers (stage 4, 90 days, the
    // stage-3 career model: real src/game + src/meta, 0.2-s-reaction bot in the top zone, 55 % portal-3
    // extractions / 25 % full runs / 20 % deaths, cheapest purchase first incl. the collector skins,
    // all income but CREDITS VERDOPPELN – a player who doubles every result (optional rewarded ad,
    // instant with Werbefrei) doubles the kept run credits and gets there clearly sooner, not
    // re-measured): 4 runs + the daily a day → shop complete on day 18–20, first level on day 19–21,
    // level 8–9 on day 30, 16 on day 60, 19–20 on day 90 (≈ 2M spent, all collector skins by day
    // 67–70; buying only Kernboost is barely faster: 9 / 17 / 20); 3 runs a day → day 23 / 25, level
    // 4 / 13 / 17; one run a day → day 68 / 72, level 5 on day 90; weak builds (random cards, 4 runs a
    // day) → day 33 / 35, level 10 on day 60, 15 on day 90. Heat stays the limit: late runs keep
    // ≈ 25–32k a day with or without Kernboost (deaths at heat 8–10, not damage, cap the income), and
    // 20 levels on a maxed shop (+40 % damage) at max heat in the top zone still die in every
    // never-extracting bot run (median ≈ 9 min, ≈ 6:40 without; even level 78 ≈ 9 min) and beat the
    // zone boss only about every second time (gate in tests/sim.test.mjs).
    // 2.0 (user decision 02.12.2026): capped at level 25 (+50 % of the base damage) – a long goal (≈ 4,3
    // million credits), but no unlimited strength to buy (fair all-time board); levels above 25 from
    // older saves are refunded (profile.js normalizeProfile). Additive like every damage bonus: +0,02 on
    // the damage multiplier per level, the pool of Waffenkalibrierung and Energiezelle – so the text
    // says Grundschaden and the shop row shows the real multiplier now → next ('Schaden ×1,78 → ×1,80',
    // meta/views.js): all 25 levels on a maxed shop are ×1,30 → ×1,80 (+38 %, +28 % with Energiezelle 5)
    overclock: { name: t('Kernboost'), desc: t('+2 % Grundschaden je Stufe'), icon: 'turbo', color: '#ff3df2', baseCost: 20000, growth: 1.15, maxLevel: 25, mods: { pct: { damage: 0.02 } } },
  },

  // ===========================================================================
  // STAGE 3 – retention & monetisation content (src/meta/*, src/services/*). Pure data; rules in
  // ARCHITECTURE.md 14. Days: login and missions use the player's LOCAL calendar day; the daily
  // challenge and the battle-pass seasons use UTC (one run for every player worldwide).
  // Income on top of runs (≈ per day for a regular player, measured stage 3): login ≈ 310, missions
  // ≈ 500 (3 runs/day; a new player ≈ 230), daily 150, free pass ≈ 125, plus the mining bot. Early
  // that is about two thirds of what 5 zone-1 runs keep (≈ 1,600); late it fades: a maxed player's
  // runs keep ≈ 5–7k each in zone 3, ≈ 25–30k a day at 4 runs (stage 3; in ION-STURM at high heat 2.0.4 measured
  // 50–63k a day for a skilled player, ARCHITECTURE §30). Careers (see shop; measured without
  // CREDITS VERDOPPELN, which doubles a run's kept credits): the upgrades last
  // ≈ 2.5–3 weeks at 4 runs a day, ≈ 5 weeks with weak builds, ≈ 9–10 weeks at one run a day; the
  // collector skins (cosmetics) and Kernboost keep credits worth earning after that. Mining is ≈ 9 % of a
  // regular player's income, ≈ 19 % at one run a day, ≈ 39 % in the first month of a weak (random-card)
  // one-run-a-day player – the rig's levels 4/5 (6,700 / 27,600) are late purchases.

  // Daily seed challenge: same seed, character and zone for everyone on a UTC day; heat 0, no shop
  // bonuses (fair comparison). Character and zone are lent for the day (need not be owned).
  daily: {
    characters: ['vex', 'nova', 'krait'], // rotates by UTC day index
    zones: [0, 1, 2], // rotates by UTC day index (offset so the pairs vary)
    // 2.0: later rotations, each from a UTC day on (the newest that has begun wins). A version that
    // adds a zone schedules it a few days after its release, so no player sees the daily change in
    // the middle of a day. Positional: only ever append.
    // release 2.0: the 4-zone rotation (with ION-STURM) from Tuesday 15.12.2026 – that day VOID-KERN, the first
    // ION-STURM daily Wednesday 16.12. (the release moved; was 07.12.)
    zoneRotations: [{ from: '2026-12-15', zones: [0, 1, 2, 3] }],
    reward: 150, // credits for the first finished daily run of a UTC day
    // 2.1.2 (user, 05.12.2026: the daily paid the most – it may, but only once a day): the daily keeps its world
    // and so its credit drops of 2.1.0 (older versions post to the same boards), which made every further attempt
    // pay 2.7–6 × a normal run. One attempt a day was the other way out, but 2.0.x players can retry as often as
    // they like, and the best attempt counts – so a daily run BANKS what a normal run in
    // that zone banks: every credit picked up or taken as a card counts × runPay × creditMul / dailyCreditMul
    // (world.mods.pay). The drops themselves, and with them every random draw of the run, are untouched. Measured:
    // a normal run pays 0.35–0.37 × the old drops at 1:00, 3:00 and through the zone boss. What makes the daily the
    // best pay of a day is its reward above, once a day (× shop.zoneReward).
    runPay: 0.37,
    // 2.1.2 (user, 05.12.2026: in the daily a beginner has all three abilities and may play a later zone – an
    // easier farm than their own runs): attempts per UTC day, counted when a daily run STARTS (a restart or an
    // abandoned run is an attempt). 0 = unlimited. The date is checked against the server before every start
    // (main.js dailyClock; clockSlackMs = how far the device clock may be off around midnight UTC), and the
    // profile never counts a day before the latest one it played (a clock turned back, meta/daily.dailyTries).
    attempts: 3,
    clockSlackMs: 5 * 60000,
    passXp: 80,
    // score = kills·kill + seconds·second + level·level + miniBossKills·miniBoss + zone boss + extract
    // Measured (stage 3, bot / 0.2-s-reaction bot / random-card bot, every runner × zone, 4 daily seeds,
    // no meta, heat 0): extraction at 2:00 ≈ 7.200 (kills 13 %, time 26 %, level 20 %, extraction 42 %),
    // at 3:00 ≈ 11.400, at 4:00 ≈ 14.100, a run through the zone boss ≈ 20.000–24.000 (kills ≈ 25–30 %,
    // time ≈ 28 %, level ≈ 17 %, bosses ≈ 30 %). Kills were 50–74 % with kill 10 (a long death beat any
    // extraction). Extraction ≈ one minute of points: with perfect foresight, extracting at the last
    // portal before the death beats playing on in ≈ 60 % of strong and ≈ 90 % of weak runs.
    score: { kill: 2, second: 15, level: 100, miniBoss: 1500, boss: 5000, extract: 3000 },
    boardSize: 10, // own attempts kept per day (local leaderboard)
    historyDays: 14, // days of daily boards kept in the profile
  },

  // 2.1 weekly challenge (PLAN-2.1.md §1, meta/weekly.js): one world for everyone from Monday 00:00 UTC to the
  // next – a fixed runner, a fixed zone and one or two mutators, fair like the daily (heat 0, no shop bonuses).
  // Any number of attempts, the best one counts.
  weekly: {
    boardSize: 10, // own attempts kept per week (local board)
    historyWeeks: 8, // weeks kept in the profile
    // Reward tiers, paid once per week and cumulative (whoever reaches tier 3 first gets 1 and 2 with it): at
    // most 500 credits a week, about 7 % of what login, missions, daily and pass pay a regular player (user
    // decision 04.12.2026). Positional: only ever append – the profile stores the highest tier paid.
    tiers: [
      { credits: 100, passXp: 100 }, // 1: a finished run of at least 60 s
      { credits: 150, passXp: 150 }, // 2: 4:00 survived, or extracted from the 3rd portal on
      { credits: 250, passXp: 250 }, // 3: the zone boss beaten
    ],
    // 2.2 C (PLAN-2.2.md §3, meta/weekly.js weeklyTierOf): what the tiers ask for – tier 1 a run of at least
    // minTime s, tier 2 surviveTime s or an extraction from portal extractPortal on, tier 3 the zone boss beaten
    goals: { minTime: 60, surviveTime: 240, extractPortal: 3 },
    // 2.2 C (user decision F2, 08.12.2026): false = the week starts with the release, before the server knows it
    // (board, tiers and achievement on the device; a weekly run waits in its own outbox for /v2, never in ALLZEIT).
    // true = the tab WOCHE only appears once the server reports api 2.
    needServer: false,
    // 2.2 C: the mutators – only plain rule numbers (game/rules.js buildWeekRules → world.rules, the same keys as the
    // relics). Ids are stored (weekly boards, the server's plan check) and never change; a mutator id is never a
    // relic id. A changed number means a new mutator id, never an edited one (a run of last week is judged by it).
    // `order` lists them for views and checks; new ones only at the end.
    mutators: {
      order: ['single', 'elite', 'turbo', 'glasscannon'],
      single: {
        name: t('EINZELKÄMPFER'), desc: t('Nur ein Waffenplatz: deine Startwaffe'),
        icon: 'user', color: '#ffd23f', rules: { weaponSlots: 1 },
      },
      elite: {
        name: t('ELITE-JAGD'), desc: t('Dreimal so viele Elite-Gegner'),
        icon: 'crown', color: '#ff4f6d', rules: { eliteMul: 3 },
      },
      turbo: {
        name: t('TURBO-HORDE'), desc: t('Gegner und ihre Geschosse 20 % schneller'),
        icon: 'turbo', color: '#3ef6ff', rules: { enemySpeed: 1.2 },
      },
      glasscannon: {
        name: t('GLASKANONE'), desc: t('+75 % Schaden, -40 % HP'),
        icon: 'damage', color: '#c58bff', rules: { damage: 1.75, maxHp: 0.6 },
      },
    },
    // 2.2 C: the weekly plan – one row per Monday (UTC), without gaps, from the first week on. A row names the
    // runner, the zone index and one or two mutators (never two that share a rule key, never KRAIT with
    // EINZELKÄMPFER: its shock wave kills too slowly alone – PLAN-2.1.md §1). meta/weekplan.js weekPlan reads it;
    // after the last row the plan starts again at row 1 (user decision F3: only with the server date check).
    // Rules for rows (ARCHITECTURE §38, tests/weekly-plan.test.mjs freezes them):
    //   - before the release rows may be changed (group L measures them with bots); after a release only ever append –
    //     the server and older apps judge a week by its row, and an appended row moves every later cycle week
    //   - a changed mutator number means a new mutator id (see mutators above)
    //   - minVersion per row: the oldest app that knows every mutator of that row (the server's plan check)
    //   - the worker must be deployed before the first Monday of new rows (PLAN risk R9: an old worker bundles the
    //     old plan and judges those weeks by its cycle – a mismatch yields 'week' and a note in the board)
    //   - a row goes in only measured (tools/balance/weekly.mjs part=weekly rows=…, seed families wk and wkb): a good
    //     bot beats the zone boss (tier 3) in at least 8 of 32 runs, and the credits like with like stay ≤ 1.15 × the
    //     same run without the mutators (lead decision 09.12.2026). Measured at the weekly's rules (heat 0, no shop):
    //     a zone-4 boss fell in 0 of 32 runs for every runner without a mutator and in 1 of 32 at best with one – no
    //     zone-4 week; with EINZELKÄMPFER beyond zone 1 no runner beat the zone boss (0 of 32), and NOVA not even in
    //     zone 1 (0–2 of 16) – EINZELKÄMPFER only for VEX in zone 1; VEX and NOVA beat a zone-3 boss in 0–6 of 32
    //     runs without a mutator – zone 3 only with GLASKANONE in the row
    // The first four weeks: one mutator each in the order of the PLAN-2.1 recommendation, in zone 1 or 2 (zoneIndex 0
    // or 1), so a newer player can reach tier 3; from then on the runners take turns, zones 1–3 about evenly (9 / 9 / 8),
    // EINZELKÄMPFER about every sixth week, a pair about every third. Rewritten on 09.12.2026 before the release: the
    // plan of 08.12.2026 had eleven weeks in which a bot beat the zone boss in at most 1 of 32 runs (zone 4,
    // EINZELKÄMPFER beyond zone 1, VEX in zone 3 without GLASKANONE).
    rotations: [
      { week: '2026-12-07', characterId: 'vex', zoneIndex: 0, mutators: ['single'], minVersion: '2.2.0' },
      { week: '2026-12-14', characterId: 'nova', zoneIndex: 0, mutators: ['elite'], minVersion: '2.2.0' },
      { week: '2026-12-21', characterId: 'krait', zoneIndex: 1, mutators: ['turbo'], minVersion: '2.2.0' },
      { week: '2026-12-28', characterId: 'vex', zoneIndex: 1, mutators: ['glasscannon'], minVersion: '2.2.0' },
      { week: '2027-01-04', characterId: 'nova', zoneIndex: 2, mutators: ['elite', 'glasscannon'], minVersion: '2.2.0' },
      { week: '2027-01-11', characterId: 'krait', zoneIndex: 0, mutators: ['elite'], minVersion: '2.2.0' },
      { week: '2027-01-18', characterId: 'vex', zoneIndex: 2, mutators: ['glasscannon'], minVersion: '2.2.0' },
      { week: '2027-01-25', characterId: 'nova', zoneIndex: 1, mutators: ['elite', 'glasscannon'], minVersion: '2.2.0' },
      { week: '2027-02-01', characterId: 'krait', zoneIndex: 2, mutators: ['glasscannon'], minVersion: '2.2.0' },
      { week: '2027-02-08', characterId: 'vex', zoneIndex: 0, mutators: ['single', 'elite'], minVersion: '2.2.0' },
      { week: '2027-02-15', characterId: 'nova', zoneIndex: 1, mutators: ['glasscannon'], minVersion: '2.2.0' },
      { week: '2027-02-22', characterId: 'vex', zoneIndex: 1, mutators: ['turbo', 'glasscannon'], minVersion: '2.2.0' },
      { week: '2027-03-01', characterId: 'krait', zoneIndex: 2, mutators: ['elite'], minVersion: '2.2.0' },
      { week: '2027-03-08', characterId: 'nova', zoneIndex: 0, mutators: ['glasscannon'], minVersion: '2.2.0' },
      { week: '2027-03-15', characterId: 'vex', zoneIndex: 0, mutators: ['single'], minVersion: '2.2.0' },
      { week: '2027-03-22', characterId: 'krait', zoneIndex: 1, mutators: ['turbo', 'glasscannon'], minVersion: '2.2.0' },
      { week: '2027-03-29', characterId: 'nova', zoneIndex: 2, mutators: ['glasscannon'], minVersion: '2.2.0' },
      { week: '2027-04-05', characterId: 'vex', zoneIndex: 2, mutators: ['elite', 'glasscannon'], minVersion: '2.2.0' },
      { week: '2027-04-12', characterId: 'krait', zoneIndex: 0, mutators: ['turbo'], minVersion: '2.2.0' },
      { week: '2027-04-19', characterId: 'nova', zoneIndex: 1, mutators: ['turbo', 'glasscannon'], minVersion: '2.2.0' },
      { week: '2027-04-26', characterId: 'krait', zoneIndex: 2, mutators: ['elite'], minVersion: '2.2.0' },
      { week: '2027-05-03', characterId: 'vex', zoneIndex: 0, mutators: ['single', 'glasscannon'], minVersion: '2.2.0' },
      { week: '2027-05-10', characterId: 'nova', zoneIndex: 0, mutators: ['turbo'], minVersion: '2.2.0' },
      { week: '2027-05-17', characterId: 'krait', zoneIndex: 1, mutators: ['elite', 'turbo'], minVersion: '2.2.0' },
      { week: '2027-05-24', characterId: 'vex', zoneIndex: 2, mutators: ['glasscannon'], minVersion: '2.2.0' },
      { week: '2027-05-31', characterId: 'nova', zoneIndex: 1, mutators: ['elite'], minVersion: '2.2.0' },
    ],
  },

  // 2.2 relics (PLAN-2.2.md §2, user 08.12.2026 „Ja, so bauen“): before a run the player may wear one relic or none –
  // a drawback and an advantage as plain rule numbers (game/rules.js buildRules → world.rules; the weekly challenge
  // will use the same building blocks). Never in the daily or the weekly, no credit bonus: heat, mastery and credits as
  // in any run. `unlock` = the existing achievement that unlocks it (derived, never stored); `win` = its own achievement
  // (an extraction with the zone boss beaten while wearing it; a title, never credits). Relic runs stay off the global
  // leaderboard until the server knows relics (main.js queueOnline). Ids never change; a relic is never deleted.
  // rules (a missing key = as in a normal run):
  //   maxHp, damage   factors on the final stat, before the clamp (CONFIG.stats.min still holds)
  //   cooldown        weapon cooldown factor after the clamp (like a skin's factor)
  //   weaponSlots     at most this many weapons (1 = only the start weapon)
  //   weaponSteps     levels per level-up card of an owned weapon (chests keep CONFIG.chest.levels)
  //   creditFill      false = no credit filler card for a complete build (it would be a hidden credit bonus)
  //   noAbilities     every special ability locked for the run
  //   stormZone       the storm of that zone id in a zone without its own (ION-STURM: no change)
  //   portalLife      s until a normal portal closes (the golden one after the boss keeps CONFIG.portal.finalLife).
  //                   PLAN-2.2.md said 20 s, but every portal already closes after 20 s (CONFIG.portal.life): 10 s
  //                   is the drawback built – confirmed by the user on 08.12.2026 („Ja, 10 Sekunden“)
  //   bossAt          s of the zone boss, on the portal grid (that portal slot goes to the boss)
  //   miniFirstAt     s of the first mini-boss (then every CONFIG.bosses.miniEvery as usual)
  relics: {
    order: ['glass', 'solo', 'silence', 'stormfront', 'rush'],
    glass: {
      name: t('Glasherz'), bad: t('Halbe HP'), good: t('+30 % Schaden'),
      icon: 'heal', color: '#ff5c8a', unlock: 'boss1', win: 'relicGlass',
      rules: { maxHp: 0.5, damage: 1.3 },
    },
    solo: {
      name: t('Eine Waffe'), bad: t('Nur deine Startwaffe'), good: t('Sie steigt doppelt so schnell'),
      icon: 'fight', color: '#ffb84d', unlock: 'evolve1', win: 'relicSolo',
      rules: { weaponSlots: 1, weaponSteps: 2, creditFill: false },
    },
    silence: {
      name: t('Stille'), bad: t('Keine Spezialattacke'), good: t('-20 % Abklingzeit der Waffen'),
      icon: 'mute', color: '#9aa8ff', unlock: 'heat3', win: 'relicSilence',
      rules: { noAbilities: true, cooldown: 0.8 },
    },
    stormfront: {
      name: t('Sturmfront'), bad: t('Blitze des Ion-Sturms in jeder Zone'), good: t('Sie treffen auch die Gegner'),
      icon: 'chain', color: '#fff27a', unlock: 'storm8', win: 'relicStormfront',
      rules: { stormZone: 'storm' },
    },
    rush: {
      name: t('Zeitdruck'), bad: t('Portale schließen nach 10 Sekunden'), good: t('Bosse kommen eine Minute früher'),
      icon: 'clock', color: '#4dffd2', unlock: 'extract10', win: 'relicRush',
      rules: { portalLife: 10, bossAt: 240, miniFirstAt: 60 },
    },
  },

  // 2.1 mastery (PLAN-2.1.md §3, meta/mastery.js): levels 1–10 for every runner and weapon. Cosmetic only – never
  // an effect in a run, and never part of the Kernboost unlock (ARCHITECTURE §29 C: its own profile block, not
  // CONFIG.shop.upgrades).
  mastery: {
    // total XP for level 1, 2, … 10. Append only and never raise a threshold: nobody may lose a level. With
    // ≈ 120 XP a run a runner reaches them after about 1 / 4 / 8 / 15 / 25 / 40 / 60 / 85 / 115 / 150 runs.
    levels: [100, 400, 900, 1700, 3000, 4800, 7200, 10200, 13800, 18000],
    // a weapon held at the end of a run gets the run's XP × (its level in the run, + 1 when evolved) ÷ weaponShare:
    // an evolved weapon at level 5 gets all of it
    weaponShare: 6,
    // What a save from before 2.1 starts with (profile step 3 → 4, once): every weapon in the collection book,
    // an evolved one, and every owned runner once a run was played. Only what the save proves – the game kept no
    // run history per runner or weapon.
    seed: { weapon: 100, evolved: 400, runner: 100 },
    // --- what the levels bring (PLAN-2.1.md §3): cosmetic and shown in the menu only. A reward is derived from
    // the level each time it is shown – nothing of it is stored, so a table that grows needs no profile step.
    // Runner ranks: from this level on the runner wears the title „{Runner}-{Rang}“ (the highest reached one).
    ranks: { 1: t('Rekrut'), 4: t('Pilot'), 6: t('Veteran'), 9: t('Elite'), 10: t('Legende') },
    // The frame of the runner card (the highest reached one); 'master' is the animated one.
    frames: { 2: 'bronze', 5: 'silver', 8: 'gold', 10: 'master' },
    // Part 2: the trail styles a runner unlocks (level → one of cosmetics' SKIN_TRAILS). Chosen in the mastery
    // window (profile.mastery.trails), worn over the trail of whatever skin the runner flies – a look only, also
    // in the daily. KRAIT has one style; its level 7 stays a title (PLAN-2.1.md §3).
    trails: { vex: { 3: 'pulse', 7: 'bolt' }, nova: { 3: 'prism', 7: 'glitch' }, krait: { 3: 'flame' } },
    // Weapon ranks: „{Waffe}-Profi“, then „{Waffe}-Meister“ (with a golden frame around the weapon's mark).
    weaponRanks: { 5: t('Profi'), 10: t('Meister') },
    // Across everything: every runner / every weapon at `level` → a title of its own; `all` = both at once.
    overall: [
      { id: 'runners5', kind: 'runners', level: 5, title: t('Staffelführer') },
      { id: 'weapons5', kind: 'weapons', level: 5, title: t('Waffenmeister') },
      { id: 'all10', kind: 'all', level: 10, title: t('Großmeister') },
    ],
  },

  // 2.0 global online leaderboard (PLAN-LEADERBOARD.md, backend/README.md): the worker's address
  // (L6, 02.12.2026: Cloudflare Workers + D1 in Western Europe, free plan). Empty = off: no menu tile,
  // nothing leaves the device. Development hosts (localhost) never use it unless asked with ?lb=<url>.
  online: { endpoint: 'https://void-runners-lb.void-runners.workers.dev' },

  // Daily login: 7-day cycle, cumulative – a missed day never resets it (fair, no streak anxiety).
  login: {
    rewards: [
      { credits: 100 },
      { credits: 150 },
      { credits: 200, passXp: 50 },
      { credits: 250 },
      { credits: 300, passXp: 80 },
      { credits: 400 },
      { credits: 800, passXp: 150 },
    ],
  },

  // 3 missions per local day, drawn deterministically from the day key (no id twice a day).
  // mode 'sum' adds the stat over all runs of the day, 'max' needs it in a single run.
  // n[i] / reward[i] are difficulty tiers; the tier depends on the day so days vary. Completed
  // missions are credited automatically (shown in the results screen); one free swap per day.
  // Tuning (stage 3, measured bot runs, combos with ≈ 4 extra hits per minute like a person):
  // tier 0 ≈ one ordinary run of a new player, tier 1 ≈ a normal day, tier 2 ≈ a good day. A run
  // reaches ≈ 470 kills by 2:00, ≈ 1.000 by 3:00, ≈ 3.000 by 6:00 and combos of 100–300 in its first
  // minutes, so the old kills (300/600/1.000) and combo (50/100/200) tiers fell in one short run.
  // Completion per day with 3 runs, tiers 0/1/2 (new player · regular · strong): kills 100/61/2 ·
  // 100/90/64 · 100/100/92 %, combo 96/34/0 · 100/97/68 · 100/100/98 %, credits 63/0/0 · 100/98/60 ·
  // 100/100/75 %, level 91/56/8 · 100/97/83 · 100/100/97 %, survive 99/86/73 · 99/83/83 · 100/98/97 %.
  missions: {
    perDay: 3,
    freeSwaps: 1,
    passXp: 50, // per completed mission
    pool: [
      { id: 'kills', text: t('Besiege {n} Gegner'), stat: 'kills', mode: 'sum', n: [800, 2500, 5000], reward: [100, 160, 240] },
      { id: 'extract', text: t('Extrahiere {n}×'), stat: 'extractions', mode: 'sum', n: [1, 2, 3], reward: [150, 250, 350] },
      { id: 'level', text: t('Erreiche Level {n} in einem Run'), stat: 'level', mode: 'max', n: [15, 22, 30], reward: [100, 170, 260] },
      { id: 'survive', text: t('Überlebe {n} in einem Run'), stat: 'time', mode: 'max', n: [180, 240, 300], format: 'time', reward: [100, 180, 280] },
      { id: 'miniBoss', text: t('Besiege {n} Mini-Boss'), textPlural: t('Besiege {n} Mini-Bosse'), stat: 'miniBossKills', mode: 'sum', n: [1, 2, 3], reward: [150, 250, 350] },
      // only after the first zone boss beaten (profile.stats.bossKills ≥ minBossKills), like minHeat
      { id: 'boss', text: t('Besiege einen Zonen-Boss'), stat: 'bossKills', mode: 'sum', n: [1], reward: [400], minBossKills: 1 },
      { id: 'credits', text: t('Sichere {n} Credits'), stat: 'creditsKept', mode: 'sum', n: [150, 400, 800], reward: [100, 170, 260] },
      { id: 'combo', text: t('Erreiche eine ×{n}-Combo'), stat: 'bestCombo', mode: 'max', n: [100, 250, 500], reward: [100, 170, 260] },
      { id: 'evolve', text: t('Entwickle eine Waffe'), textPlural: t('Entwickle {n} Waffen'), stat: 'evolutions', mode: 'sum', n: [1, 2], reward: [150, 250] },
      { id: 'runs', text: t('Spiele {n} Runs'), stat: 'runs', mode: 'sum', n: [2, 3, 5], reward: [80, 120, 200] },
      { id: 'chests', text: t('Öffne eine Truhe'), textPlural: t('Öffne {n} Truhen'), stat: 'chestsOpened', mode: 'sum', n: [1, 2], reward: [150, 250] },
      { id: 'daily', text: t('Spiele die Daily Challenge'), stat: 'dailyRuns', mode: 'sum', n: [1], reward: [150] },
      { id: 'heat', text: t('Extrahiere bei Heat {n} oder höher'), stat: 'extractHeat', mode: 'max', n: [2, 4], reward: [180, 300], minHeat: 1 },
      // 2.0 Phase 6 (appended; ids never change). Gates like minHeat / minBossKills: zone = the zone
      // index the mission plays in – only drawn once that zone is unlocked (zone stats count runs
      // there only); minKills = the collection must hold that many kills of the mission's
      // kills_<type> already (PHALANX at 4:00, TEMPEST: the player has beaten it once); minAbilities =
      // that many special attacks unlocked (their zone boss beaten – a new player has none and no
      // buttons, so the abilities mission waits for OVERSEER).
      // Measured (bot, ION-STURM, mid meta): ≈ 600 FUNKEN in a 3:00 extraction, ≈ 1,500 in a full run.
      { id: 'ionExtract', text: t('Extrahiere im Ion-Sturm'), textPlural: t('Extrahiere {n}× im Ion-Sturm'), stat: 'zoneExtractions', zone: 3, mode: 'sum', n: [1, 2], reward: [250, 400] },
      { id: 'phalanx', text: t('Besiege die PHALANX'), textPlural: t('Besiege die PHALANX {n}×'), stat: 'kills_phalanx', mode: 'sum', n: [1, 2], reward: [250, 400], minKills: 1 },
      { id: 'tempest', text: t('Besiege TEMPEST'), stat: 'kills_boss4', zone: 3, mode: 'sum', n: [1], reward: [600], minKills: 1 },
      { id: 'abilities', text: t('Setze eine Spezialattacke ein'), textPlural: t('Setze {n} Spezialattacken ein'), stat: 'abilitiesUsed', mode: 'sum', n: [8, 20, 40], reward: [100, 160, 240], minAbilities: 1 },
      { id: 'funke', text: t('Besiege {n} Funken'), stat: 'kills_funke', zone: 3, mode: 'sum', n: [500, 1200, 2500], reward: [150, 240, 350] },
    ],
  },

  // Offline mining bot: credits per hour by the shop level of 'mining' (index 0 = not upgraded),
  // storage full after capHours; accrues while the game is closed. Clock turned back → nothing
  // for that gap; jumps forward are capped by the storage.
  mining: {
    capHours: 8,
    rate: [30, 50, 75, 105, 140, 180],
  },

  // Battle pass: seasons of seasonDays from epoch (UTC). The credit tables repeat every season; the
  // skin slots carry the skins of the season's theme (themes below, stage 4). A skin the player owns
  // already pays cosmetics.duplicateCredits instead – the pass says so before the claim, and the
  // premium pitch only counts skins not owned yet. Free and premium track; premium = product 'pass'
  // for the current season. Rewards are claimed in the pass screen; unclaimed rewards of an ended
  // season are granted at the start of the next one.
  // Pacing (stage 3, season simulation over measured bot runs, 3 random missions a day, login 40 XP/day
  // on average): a regular player with 3 runs/day + missions + login + daily ≈ 650 XP/day → tier 30
  // after ≈ 17 days (heat 3: ≈ 21, strong: ≈ 15); one run a day ≈ 290 XP/day → tier ≈ 23 at the
  // season end (strong ≈ 27, brand-new ≈ 14). Before: ≈ 1.6× the run XP (0.05 per kill), tier 30
  // after 12 days.
  pass: {
    epoch: '2026-11-02',
    seasonDays: 28,
    tiers: 30,
    xpPerTier: 350,
    // pass XP of a run: minutes·perMinute + kills·perKill + extract + miniBoss·n + zone boss
    // (a daily run adds daily.passXp once a day). Typical runs (median): extraction at 2:00 ≈ 48, at
    // 3:00 ≈ 79, at 4:00 ≈ 97, through the zone boss ≈ 185, a death at 7–8 min ≈ 200–250, weak
    // random-card runs 60–100.
    runXp: { perMinute: 8, perKill: 0.015, extract: 25, miniBoss: 15, boss: 40 },
    // reward per tier (index 0 = tier 1); null = nothing on that track
    free: [
      { credits: 100 }, null, { credits: 150 }, null, { credits: 200 }, null, { credits: 150 }, null, { credits: 250 }, { skin: 'synth' },
      { credits: 150 }, null, { credits: 200 }, null, { credits: 300 }, null, { credits: 200 }, null, { credits: 300 }, { skin: 'toxic' },
      { credits: 200 }, null, { credits: 250 }, null, { credits: 400 }, null, { credits: 250 }, null, { credits: 400 }, { skin: 'ice' },
    ],
    premium: [
      { credits: 200 }, { credits: 150 }, { credits: 200 }, { credits: 150 }, { skin: 'gold' }, { credits: 200 }, { credits: 250 }, { credits: 200 }, { credits: 300 }, { credits: 400 },
      { credits: 250 }, { credits: 200 }, { credits: 300 }, { credits: 250 }, { skin: 'inferno' }, { credits: 300 }, { credits: 300 }, { credits: 250 }, { credits: 400 }, { credits: 500 },
      { credits: 300 }, { credits: 300 }, { credits: 400 }, { credits: 300 }, { skin: 'void' }, { credits: 400 }, { credits: 400 }, { credits: 400 }, { credits: 500 }, { skin: 'prism' },
    ],
    // Stage 4: every season has its own skins. Season s uses themes[(s − 1) % themes.length]; its
    // skins fill the skin slots of the tables above in this order: free tiers 10 / 20 / 30, premium
    // tiers 5 / 15 / 25 / 30 (battlepass.seasonRewards). Theme 0 is the stage-3 set the tables name.
    // After the last theme the cycle starts again (season 7 = theme 0): the pass says so, and skins the
    // player owns pay duplicateCredits. Theme skins: source 'pass' (free) / 'premium' (cosmetics).
    // Colours: every ship colour differs from every other skin's and runner's by ΔE_OK ≥ 0.08 (OKLab
    // distance: lightness, chroma and hue together; existing pairs went down to 0.04), ship + trail
    // together by ≥ 0.2, ship and trail of one skin by ≥ 0.1, ship lightness L_OK ≥ 0.5 (dark zone
    // backgrounds) – checked in tests/rewards.test.mjs.
    themes: [
      { name: t('Neonnacht'), skins: ['synth', 'toxic', 'ice', 'gold', 'inferno', 'void', 'prism'] },
      { name: t('Tiefsee'), skins: ['coral', 'lagoon', 'jelly', 'nautilus', 'angler', 'kraken', 'leviathan'] },
      { name: t('Sternenstaub'), skins: ['comet', 'moonstone', 'nebula', 'polaris', 'supernova', 'pulsar', 'quasar'] },
      { name: t('Kirschblüte'), skins: ['matcha', 'koi', 'kitsune', 'sakura', 'oni', 'wisteria', 'dragon'] },
      { name: t('Dschungel'), skins: ['fern', 'canopy', 'orchid', 'treefrog', 'mangrove', 'jaguar', 'emerald'] },
      { name: t('Gewitter'), skins: ['rain', 'hail', 'stormcloud', 'supercell', 'duskstorm', 'thunder', 'hurricane'] },
    ],
  },

  // Ship skins: ship and trail colour override the character colour. Until 2.0.4 none had a gameplay effect;
  // 2.1 (user decision 04.12.2026): five carry a `bonus` (see below), every other skin is a look only.
  // Ship and trail colour override the character colour
  // ('default' keeps it). source: where it comes from (UI text); cost: credits for source 'shop'
  // (late-game credit sink once the upgrades are maxed). A skin granted twice pays duplicateCredits.
  cosmetics: {
    duplicateCredits: 300,
    // 2.0: skins may carry an `effect` – purely visual, never a stat: trail 'pulse' | 'flame' |
    // 'glitch' | 'bolt' | 'prism' (the trail's look), aura (colour: a ring around the ship), sparks
    // (colour: engine sparks while moving). Renderer: drawPlayer and the menu ship.
    // 2.1 (user decision 04.12.2026): `bonus` – what the skin adds to a run while it is worn, as shares of the
    // final stat: { damage: 0.1 } = 10 % more damage, { maxHp: 0.2 } = 20 % more HP (a true factor after
    // upgrades and passives – cosmetics.skinBonus → shop.computeMetaBonuses().mul → game/stats.js). Prismenbruch,
    // Hologramm and Weltenbrecher (the skin of the achievement for all four zone bosses – the user's third message
    // that evening) +10 % damage, the two skins for money +20 % damage and +20 % HP. Never in the daily
    // (createWorld drops every meta bonus there: the same world for all, and 2.0.x posts to the same boards).
    skins: {
      default: { name: t('Werkslack'), desc: t('Die Originalfarbe deines Runners.'), color: null, trail: null, source: 'default' },
      // 2.0.4 (user request 04.12.2026: it looked like Kryo): steel silver with a copper trail instead of
      // icy blue-white, and polished chrome as its signature effect – flank light, mirror glints, stars
      starter: { name: t('Starter-Chrom'), desc: t('Poliertes Chrom – Lichtreflexe gleiten über den Rumpf.'), color: '#a9b2bf', trail: '#ffb36b', source: 'starter', effect: { signature: 'chrome' } },
      synth: { name: t('Synthwave'), desc: t('Pink und Cyan wie ein Sonnenuntergang 1986.'), color: '#ff6ad5', trail: '#3ef6ff', source: 'pass' },
      toxic: { name: t('Toxin'), desc: t('Giftgrün aus den Kühltanks des Kerns.'), color: '#9dff3a', trail: '#4dff88', source: 'pass' },
      ice: { name: t('Kryo'), desc: t('Eisblau, gestochen scharf.'), color: '#c8f4ff', trail: '#7fd8ff', source: 'pass' },
      gold: { name: t('Gold-Chrom'), desc: t('Für Runner mit Stil.'), color: '#ffd23f', trail: '#ffb02e', source: 'premium' },
      inferno: { name: t('Inferno'), desc: t('Glühendes Orange mit Funkenspur.'), color: '#ff6a2a', trail: '#ffd23f', source: 'premium' },
      void: { name: t('Void'), desc: t('Schwarzviolett, kaum zu sehen.'), color: '#9a5cff', trail: '#e8f6ff', source: 'premium' },
      prism: { name: t('Prisma'), desc: t('Die Saison-Krone: weißes Licht, bunte Spur.'), color: '#ffffff', trail: '#ff3df2', source: 'premium' },
      // 2.2 (user decision 09.12.2026: special achievement skins that take great effort bring a bonus, sized by
      // Claude): +10 % HP for 50 extractions – each such skin gets a stat of its own, so wearing one is a choice
      veteran: { name: t('Veteran'), desc: t('Für 50 Extraktionen.'), color: '#ff9a3c', trail: '#ff2d55', source: 'achievement', bonus: { maxHp: 0.1 } },
      sunset: { name: t('Abendrot'), desc: t('Orange glühend mit violetter Spur.'), color: '#ff9a3c', trail: '#b388ff', source: 'shop', cost: 5000 },
      matrix: { name: t('Matrix'), desc: t('Grüner Code, der nie schläft.'), color: '#00ff9c', trail: '#00c46a', source: 'shop', cost: 5000 },
      aurora: { name: t('Polarlicht'), desc: t('Türkis mit wandernder Lila-Spur.'), color: '#7fffd4', trail: '#c77dff', source: 'shop', cost: 5000 },
      // Collector skins: a credit sink beside the upgrade shop. 2.1 (the user's prices of 04.12.2026, with the
      // lower run income of decision 11): the four colour skins 5,000 each, Hochspannung and Herzschlag 10,000,
      // Glutkern 20,000, Prismenbruch and Hologramm 35,000 – until 2.0.4 they cost 6,000 … 200,000 (all nine
      // 663,000, now 130,000).
      cobalt: { name: t('Kobalt'), desc: t('Tiefes Neonblau mit eisiger Spur.'), color: '#4d7cff', trail: '#9fe8ff', source: 'shop', cost: 5000 },
      volt: { name: t('Hochspannung'), desc: t('Funkengelb mit Lichtbogen-Spur.'), color: '#f4ff3a', trail: '#3ef6ff', source: 'shop', cost: 10000 },
      // 2.0.4 (user request 04.12.2026): the dearest credit skin gets a look of its own – a projection
      // with a colour split, scanlines, picture glitches and a frame (signature effect 'holo')
      holo: { name: t('Hologramm'), desc: t('Flackernde Projektion mit Scanlinien und Farbversatz.'), color: '#b5fffa', trail: '#ff6ad5', source: 'shop', cost: 35000, effect: { signature: 'holo' }, bonus: { damage: 0.1 } },
      // Stage 4: the pass season themes 1–5 (CONFIG.pass.themes; free tiers 10/20/30, premium 5/15/25/30)
      // Season 2 „Tiefsee“
      coral: { name: t('Koralle'), desc: t('Lachsrot wie ein Riff, mit Seeschaum-Spur.'), color: '#f7807f', trail: '#8affc8', source: 'pass' },
      lagoon: { name: t('Lagune'), desc: t('Türkises Wasser mit rosa Flamingo-Spur.'), color: '#22c7ad', trail: '#ff9ec7', source: 'pass' },
      jelly: { name: t('Qualle'), desc: t('Zartes Flieder, das in der Tiefe leuchtet.'), color: '#d5c2fb', trail: '#66ffe3', source: 'pass' },
      nautilus: { name: t('Nautilus'), desc: t('Kupferne Schale, Spur in Meeresblau.'), color: '#ce7162', trail: '#4fd6ff', source: 'premium' },
      angler: { name: t('Anglerfisch'), desc: t('Tiefes Indigo mit gelbem Köderlicht.'), color: '#604ef7', trail: '#ffe55c', source: 'premium' },
      kraken: { name: t('Krake'), desc: t('Violette Arme, rote Tintenwolke.'), color: '#9f1fdf', trail: '#ff5c8a', source: 'premium' },
      leviathan: { name: t('Leviathan'), desc: t('Die Saison-Krone: Azurblau mit Leuchtspur aus der Tiefe.'), color: '#10acfa', trail: '#5dffb8', source: 'premium' },
      // Season 3 „Sternenstaub“
      comet: { name: t('Komet'), desc: t('Himmelblau mit goldenem Schweif.'), color: '#78cdf5', trail: '#ffe680', source: 'pass' },
      moonstone: { name: t('Mondstein'), desc: t('Kühles Blauviolett mit rosa Schimmer.'), color: '#808edf', trail: '#ffd9f2', source: 'pass' },
      nebula: { name: t('Sternennebel'), desc: t('Leuchtendes Magenta aus einer fernen Galaxie.'), color: '#ef2dfd', trail: '#6f8bff', source: 'pass' },
      polaris: { name: t('Polarstern'), desc: t('Blassgold, der Fixpunkt in der Nacht.'), color: '#f5d5b0', trail: '#6f7dff', source: 'premium' },
      supernova: { name: t('Supernova'), desc: t('Karmesinrot mit glühender Druckwelle.'), color: '#f61e67', trail: '#ff9a3c', source: 'premium' },
      pulsar: { name: t('Pulsar'), desc: t('Lavendelblau, pulsiert im pinken Takt.'), color: '#aca9fe', trail: '#ff7ae6', source: 'premium' },
      quasar: { name: t('Quasar'), desc: t('Die Saison-Krone: Violett mit goldenem Strahl.'), color: '#c777fd', trail: '#ffe66d', source: 'premium' },
      // Season 4 „Kirschblüte“
      matcha: { name: t('Matcha'), desc: t('Grüntee-Grün mit cremiger Spur.'), color: '#a5b218', trail: '#f2ffc4', source: 'pass' },
      koi: { name: t('Koi'), desc: t('Orangerot mit perlweißer Spur.'), color: '#cb421e', trail: '#fff1e0', source: 'pass' },
      kitsune: { name: t('Kitsune'), desc: t('Fuchsocker mit lodernder Fuchsfeuer-Spur.'), color: '#c6903b', trail: '#ff6a3d', source: 'pass' },
      sakura: { name: t('Sakura'), desc: t('Kirschblütenrosa, Blütenblätter wie Schnee.'), color: '#feacc5', trail: '#ffffff', source: 'premium' },
      oni: { name: t('Oni'), desc: t('Dunkles Himbeerrot mit Geisterblau.'), color: '#c90f78', trail: '#5af0ff', source: 'premium' },
      wisteria: { name: t('Glyzinie'), desc: t('Fliederpink mit violetten Blütenrispen.'), color: '#f49bf9', trail: '#9d7bff', source: 'premium' },
      dragon: { name: t('Drache'), desc: t('Die Saison-Krone: Pink wie Leuchtreklame, Spur aus Gold.'), color: '#ff11bb', trail: '#ffd84a', source: 'premium' },
      // Season 5 „Dschungel“
      fern: { name: t('Farn'), desc: t('Sattes Waldgrün mit hellem Trieb.'), color: '#1c882d', trail: '#b6ff6a', source: 'pass' },
      canopy: { name: t('Blätterdach'), desc: t('Lichtgrün mit Blüten in Pink.'), color: '#b0d95b', trail: '#ff7ad9', source: 'pass' },
      orchid: { name: t('Orchidee'), desc: t('Zartes Violett mit grüner Ranke.'), color: '#ba7abe', trail: '#7dff9a', source: 'pass' },
      treefrog: { name: t('Laubfrosch'), desc: t('Knallgrün mit roten Augen.'), color: '#4ad61b', trail: '#ff5a3d', source: 'premium' },
      mangrove: { name: t('Mangrove'), desc: t('Tiefes Blaugrün mit Sonnengold.'), color: '#049a78', trail: '#ffd23f', source: 'premium' },
      jaguar: { name: t('Jaguar'), desc: t('Dunkles Gold, lautlos auf der Jagd.'), color: '#a27409', trail: '#ffe6a3', source: 'premium' },
      emerald: { name: t('Smaragd'), desc: t('Die Saison-Krone: funkelndes Grün mit eisblauem Glanz.'), color: '#10c068', trail: '#9ff3ff', source: 'premium' },
      // Season 6 „Gewitter“
      rain: { name: t('Regen'), desc: t('Stahlblau mit Schlieren in Flieder.'), color: '#1479b0', trail: '#d9c2ff', source: 'pass' },
      hail: { name: t('Hagel'), desc: t('Eisiges Graugrün, kalt wie Hagelkörner.'), color: '#b1caa3', trail: '#e3d2ff', source: 'pass' },
      stormcloud: { name: t('Sturmwolke'), desc: t('Dunkles Violett, von Orange durchzuckt.'), color: '#7f5bb6', trail: '#ff9d5c', source: 'pass' },
      supercell: { name: t('Superzelle'), desc: t('Das grünliche Licht vor dem Sturm.'), color: '#799711', trail: '#ff9d5c', source: 'premium' },
      duskstorm: { name: t('Abendgewitter'), desc: t('Pinker Himmel, violette Wolken.'), color: '#da51a0', trail: '#8f7bff', source: 'premium' },
      thunder: { name: t('Donnerschlag'), desc: t('Magenta mit grellweißem Blitz.'), color: '#d007b8', trail: '#ffffff', source: 'premium' },
      hurricane: { name: t('Orkan'), desc: t('Die Saison-Krone: Königsblau mit weißem Blitz.'), color: '#1f60d4', trail: '#ffffff', source: 'premium' },
      // 2.0: reward of the achievement „Sturmbrecher" (TEMPEST, zone 4); 2.2 (user decision 09.12.2026, see veteran):
      // −10 % cooldown – Weltenbrecher (all four bosses, TEMPEST among them) keeps the damage bonus
      stormrider: { name: t('Sturmreiter'), desc: t('Für den Sieg über TEMPEST: Sturmblau, Spur wie ein Blitz.'), color: '#3699b8', trail: '#4d8dff', source: 'achievement', effect: { sparks: '#e9f1ff' }, bonus: { cooldown: 0.1 } },
      // 2.0 effect skins (Phase 3): three in the shop, three for achievements
      heartbeat: { name: t('Herzschlag'), desc: t('Orchidee mit einer Spur, die im Takt pulsiert.'), color: '#b954cf', trail: '#f69efe', source: 'shop', cost: 10000, effect: { trail: 'pulse' } },
      ember: { name: t('Glutkern'), desc: t('Bernstein, lodernde Spur und sprühende Funken.'), color: '#f7a224', trail: '#fb0086', source: 'shop', cost: 20000, effect: { trail: 'flame', sparks: '#ffd23f' } },
      prismatic: { name: t('Prismenbruch'), desc: t('Kristall, der das Licht in alle Farben bricht.'), color: '#2cecf5', trail: '#ff6ad5', source: 'shop', cost: 35000, effect: { trail: 'prism', aura: '#ffffff' }, bonus: { damage: 0.1 } },
      glitch: { name: t('Störsignal'), desc: t('Mint und Magenta, flackernd wie ein kaputter Bildschirm.'), color: '#4ee6af', trail: '#ff3df2', source: 'achievement', effect: { trail: 'glitch' } },
      // 2.2 (user decision 09.12.2026, see veteran): +10 % speed for 8 minutes in the Ion-Sturm. Störsignal (500
      // Funken) stays a look: that achievement comes along the way, it takes no great effort
      stormrunner: { name: t('Sturmläufer'), desc: t('Elektroblau, Blitzspur, knisternde Funken.'), color: '#3480fc', trail: '#c6ff4d', source: 'achievement', effect: { trail: 'bolt', sparks: '#c6ff4d' }, bonus: { moveSpeed: 0.1 } },
      // 2.0: exclusive skins for money (products.skinghost / skinsolar) – cosmetic only until 2.0.4; 2.1 (user
      // decision 04.12.2026): worn, each gives +20 % damage and +20 % HP (`bonus`, see above). 2.0.1 (user request
      // 03.12.2026: bought skins must stand out clearly): each has a signature effect no other skin has
      // (effect.signature, drawn by src/render/renderer.js) – Neon-Geist a see-through hull with afterimages
      // and two circling wisps, Sonnensturm a white-hot core in a turning sun corona with solar flares
      neonghost: { name: t('Neon-Geist'), desc: t('Durchscheinend, mit Nachbildern und kreisenden Irrlichtern.'), color: '#7df9ff', trail: '#ff3df2', source: 'product', product: 'skinghost', effect: { trail: 'pulse', aura: '#7df9ff', signature: 'ghost' }, bonus: { damage: 0.2, maxHp: 0.2 } },
      solarflare: { name: t('Sonnensturm'), desc: t('Glühender Kern, drehende Korona und Sonnenausbrüche.'), color: '#ffec7a', trail: '#ff5a1f', source: 'product', product: 'skinsolar', effect: { trail: 'flame', sparks: '#fff1b8', aura: '#ffb02e', signature: 'corona' }, bonus: { damage: 0.2, maxHp: 0.2 } },
      worldbreaker: { name: t('Weltenbrecher'), desc: t('Gold mit violetter Aura – für alle vier Zonen-Bosse.'), color: '#f4f521', trail: '#9a5cff', source: 'achievement', effect: { aura: '#9a5cff', sparks: '#f4f521' }, bonus: { damage: 0.1 } },
      // Mastery part 2 (PLAN-2.1.md §3): the master skins. A runner at mastery level 10 earns its skin – the
      // runner's own colour as a bright hull, with aura and sparks; everything at 10 (CONFIG.mastery.overall
      // 'all10') earns the grand master's. Never for sale, and they do not count for the
      // achievement "Garderobe". Granted by cosmetics.syncMasterSkins. User decision 05.12.2026: each brings a
      // bonus of its own while worn (never in the daily) – Plasmakern −10 % cooldown, Sternenfeuer +15 % area,
      // Giftzahn +10 points crit chance, Großmeister +15 % damage, +15 % HP and +10 % speed. On top of everything
      // the shop gives (cosmetics.skinBonus, shop.computeMetaBonuses, game/stats.js).
      vexmaster: { name: t('Plasmakern'), desc: t('VEX auf Stufe 10: weißblauer Rumpf, Plasma-Aura, goldene Funken.'), color: '#e6fdff', trail: '#3ef6ff', source: 'mastery', mastery: { runner: 'vex', level: 10 }, effect: { trail: 'bolt', aura: '#3ef6ff', sparks: '#ffd23f' }, bonus: { cooldown: 0.1 } },
      novamaster: { name: t('Sternenfeuer'), desc: t('NOVA auf Stufe 10: helles Grün, grüne Aura, weiße Funken.'), color: '#dcffd4', trail: '#7dff6a', source: 'mastery', mastery: { runner: 'nova', level: 10 }, effect: { trail: 'prism', aura: '#7dff6a', sparks: '#ffffff' }, bonus: { area: 0.15 } },
      kraitmaster: { name: t('Giftzahn'), desc: t('KRAIT auf Stufe 10: helles Pink, pinke Aura, goldene Funken.'), color: '#ffd9f4', trail: '#ff6ad5', source: 'mastery', mastery: { runner: 'krait', level: 10 }, effect: { trail: 'flame', aura: '#ff6ad5', sparks: '#ffd23f' }, bonus: { crit: 0.1 } },
      grandmaster: { name: t('Großmeister'), desc: t('Alles auf Stufe 10: Blassgold mit goldener Aura und weißen Funken.'), color: '#ffe27a', trail: '#fff6d0', source: 'mastery', mastery: { goal: 'all10' }, effect: { trail: 'prism', aura: '#ffd23f', sparks: '#ffffff' }, bonus: { damage: 0.15, maxHp: 0.15, moveSpeed: 0.1 } },
      // 2.2 C: the skin of the achievement „Wochenheld“ (tier 3 of the weekly challenge in four weeks). F5
      // (08.12.2026) made it a look only; the user's decision of 09.12.2026 (special achievement skins that take
      // great effort bring a bonus, see veteran) replaces that: +5 % damage and +5 % HP – an all-round bonus for a
      // month of weeks. Like every skin bonus it never counts in the daily or the weekly (both play without meta).
      // Signal red (the free spot of the palette: ΔE ≥ 0.08 from every ship colour) with a lilac pulse trail and
      // white sparks. The user confirms name and look at the phone test.
      beacon: { name: t('Signalfeuer'), desc: t('Signalrot mit Fliederspur – vier Wochen auf Stufe 3.'), color: '#ff2200', trail: '#c6c6ff', source: 'achievement', effect: { trail: 'pulse', sparks: '#ffffff' }, bonus: { damage: 0.05, maxHp: 0.05 } },
      // 2.2 A: the skin of the achievement „Grundberührung“ (depth 25 in DER ABGRUND). The user's rule of 09.12.2026: a
      // small bonus, never stronger than Weltenbrecher's +10 % damage – +10 % area, a stat no achievement skin has at
      // that size (Sternenfeuer's +15 % is a master skin). Never in the daily or the weekly (both play without meta).
      // Deep violet is one of the few free spots of the palette left (ΔE_OK 0.092 from the nearest ship colour, ship +
      // trail ≥ 0.2, lightness 0.506 – just over the 0.5 floor); the acid trail keeps it visible on dark ground. The user
      // confirms name and look at the phone test.
      abyssal: { name: t('Tiefenrausch'), desc: t('Tiefviolett mit Säurespur – für Tiefe 25.'), color: '#962da5', trail: '#c6ff4d', source: 'achievement', effect: { trail: 'pulse', sparks: '#c6ff4d' }, bonus: { area: 0.1 } },
    },
  },

  // Achievements: unlocked once, reward credited on unlock. stat = a profile value (mapping in
  // ARCHITECTURE.md 14.4: extractions, kills, miniBossKills, zoneClear<i>, bestHeat, bestCombo,
  // bestLevel, bestTime, evolutions, collectEvolutions, charactersOwned, collectionPct, dailyDays,
  // loginClaims, creditsEarned; stage 4: overclock = profile.overclock, the Kernboost level).
  // 2.0.4 balance (user feedback 04.12.2026: credits came too fast): the ten achievements a first run through
  // OVERSEER unlocks paid 3.750 (≈ 75 % of a skilled player's first run; all one-time achievements together were
  // ≈ 64 % of that player's first day), the boss chain of the first days 11.900 more – now 1.650 and 6.250 (the ids:
  // FIRST_RUN and FIRST_DAYS in tests/balance-2.0.4.test.mjs). Ids, goals and skins stay; rewards already paid stay
  // paid, and ERFOLGE shows no amount for an unlocked one (achievementsView). The run's own credits are untouched
  // (ARCHITECTURE §30).
  achievements: [
    { id: 'extract1', name: t('Raus hier!'), desc: t('Extrahiere zum ersten Mal.'), stat: 'extractions', n: 1, reward: { credits: 100 } },
    { id: 'extract10', name: t('Fluchthelfer'), desc: t('Extrahiere 10-mal.'), stat: 'extractions', n: 10, reward: { credits: 500 } },
    { id: 'extract50', name: t('Phantom'), desc: t('Extrahiere 50-mal.'), stat: 'extractions', n: 50, reward: { credits: 1500, skin: 'veteran' } },
    { id: 'kills1k', name: t('Aufräumer'), desc: t('Besiege 1.000 Gegner.'), stat: 'kills', n: 1000, reward: { credits: 100 } },
    { id: 'kills10k', name: t('Schwarmbrecher'), desc: t('Besiege 10.000 Gegner.'), stat: 'kills', n: 10000, reward: { credits: 400 } },
    { id: 'kills100k', name: t('Legende der Straße'), desc: t('Besiege 100.000 Gegner.'), stat: 'kills', n: 100000, reward: { credits: 3000 } },
    { id: 'mini1', name: t('Jäger gejagt'), desc: t('Besiege einen Mini-Boss.'), stat: 'miniBossKills', n: 1, reward: { credits: 100 } },
    { id: 'mini10', name: t('Trophäensammler'), desc: t('Besiege 10 Mini-Bosse.'), stat: 'miniBossKills', n: 10, reward: { credits: 400 } },
    { id: 'boss1', name: t('Overseer offline'), desc: t('Besiege den OVERSEER.'), stat: 'zoneClear0', n: 1, reward: { credits: 300 } },
    { id: 'boss2', name: t('Wurmfänger'), desc: t('Besiege den SANDWURM.'), stat: 'zoneClear1', n: 1, reward: { credits: 400 } },
    { id: 'boss3', name: t('Herzstillstand'), desc: t('Besiege das VOID-HERZ.'), stat: 'zoneClear2', n: 1, reward: { credits: 800 } },
    // 2.0 (appended in the list's order of bosses; ids never change)
    { id: 'boss4', name: t('Sturmbrecher'), desc: t('Besiege TEMPEST im Ion-Sturm.'), stat: 'zoneClear3', n: 1, reward: { credits: 1500, skin: 'stormrider' } },
    // 2.0 Phase 3: the achievement skins (stats: kills_<type> = collection kills of one enemy type,
    // zoneTime<i> = best time in zone i, zonesCleared = zones whose boss was beaten)
    { id: 'funke500', name: t('Kurzschluss'), desc: t('Besiege 500 Funken.'), stat: 'kills_funke', n: 500, reward: { credits: 750, skin: 'glitch' } },
    // 2.0 Phase 4
    { id: 'phalanx1', name: t('Schildbrecher'), desc: t('Besiege die PHALANX.'), stat: 'kills_phalanx', n: 1, reward: { credits: 150 } },
    { id: 'storm8', name: t('Auge des Sturms'), desc: t('Überlebe 8 Minuten im Ion-Sturm.'), stat: 'zoneTime3', n: 480, reward: { credits: 2000, skin: 'stormrunner' } },
    { id: 'allBosses', name: t('Weltenbrecher'), desc: t('Besiege alle vier Zonen-Bosse.'), stat: 'zonesCleared', n: 4, reward: { credits: 1500, skin: 'worldbreaker' } },
    { id: 'heat3', name: t('Es wird warm'), desc: t('Erreiche Heat 3.'), stat: 'bestHeat', n: 3, reward: { credits: 300 } },
    { id: 'heat6', name: t('Glühend'), desc: t('Erreiche Heat 6.'), stat: 'bestHeat', n: 6, reward: { credits: 800 } },
    { id: 'heat10', name: t('Kernschmelze'), desc: t('Erreiche Heat 10.'), stat: 'bestHeat', n: 10, reward: { credits: 2500 } },
    { id: 'combo100', name: t('Im Fluss'), desc: t('Erreiche eine ×100-Combo.'), stat: 'bestCombo', n: 100, reward: { credits: 100 } },
    // ×100 falls in an ordinary first run (a nice early reward); ×300 did too, so the second combo
    // goal matches the top daily-mission tier (a good day of a regular player, stage-3 measurements)
    { id: 'combo500', name: t('Unaufhaltsam'), desc: t('Erreiche eine ×500-Combo.'), stat: 'bestCombo', n: 500, reward: { credits: 300 } },
    { id: 'level30', name: t('Hochgerüstet'), desc: t('Erreiche Level 30 in einem Run.'), stat: 'bestLevel', n: 30, reward: { credits: 150 } },
    { id: 'survive8', name: t('Überstunden'), desc: t('Überlebe 8 Minuten in einem Run.'), stat: 'bestTime', n: 480, reward: { credits: 600 } },
    { id: 'evolve1', name: t('Mutation'), desc: t('Entwickle deine erste Waffe.'), stat: 'evolutions', n: 1, reward: { credits: 100 } },
    { id: 'evolveAll', name: t('Vollendet'), desc: t('Entdecke alle Evolutionen.'), stat: 'collectEvolutions', n: 6, reward: { credits: 1500 } },
    { id: 'runners', name: t('Crew komplett'), desc: t('Schalte alle Runner frei.'), stat: 'charactersOwned', n: 3, reward: { credits: 1000 } },
    { id: 'book50', name: t('Archivar'), desc: t('Fülle das Sammelbuch zur Hälfte.'), stat: 'collectionPct', n: 50, reward: { credits: 250 } },
    { id: 'book100', name: t('Chronist'), desc: t('Fülle das Sammelbuch komplett.'), stat: 'collectionPct', n: 100, reward: { credits: 2000 } },
    { id: 'daily7', name: t('Stammgast'), desc: t('Spiele die Daily Challenge an 7 Tagen.'), stat: 'dailyDays', n: 7, reward: { credits: 700 } },
    { id: 'login7', name: t('Treue'), desc: t('Hole 7 Tagesboni ab.'), stat: 'loginClaims', n: 7, reward: { credits: 500 } },
    { id: 'earn10k', name: t('Schmugglerkönig'), desc: t('Verdiene insgesamt 10.000 Credits.'), stat: 'creditsEarned', n: 10000, reward: { credits: 500 } },
    // stage 4: a late-game goal of the shop (≈ 406k credits spent on Kernboost; was
    // "Übertaktet" with the old name – read as the passive Übertakter)
    { id: 'overclock10', name: t('Volle Kraft'), desc: t('Bring Kernboost auf Stufe 10.'), stat: 'overclock', n: 10, reward: { credits: 5000 } },
    // 2.0 Phase 6 (stats: novaUses / dashUses / stormUses = uses over all runs, zoneExtract<i> =
    // extractions in zone i, zoneHeat<i> = the highest heat an extraction in zone i started at,
    // skinsOwned = owned skins without the standard one). NOVA / STORM can fire on their own
    // (setting „Spezial automatisch"): ≈ 12 / 5 uses in a 3-minute run; DASH is always a tap.
    { id: 'nova100', name: t('Supernova'), desc: t('Setze NEON NOVA 100-mal ein.'), stat: 'novaUses', n: 100, reward: { credits: 800 } },
    { id: 'dash200', name: t('Schattensprung'), desc: t('Setze PHANTOM DASH 200-mal ein.'), stat: 'dashUses', n: 200, reward: { credits: 800 } },
    { id: 'voidStorm50', name: t('Wirbelwind'), desc: t('Setze VOID STORM 50-mal ein.'), stat: 'stormUses', n: 50, reward: { credits: 800 } },
    { id: 'phalanx10', name: t('Festungsbrecher'), desc: t('Besiege die PHALANX 10-mal.'), stat: 'kills_phalanx', n: 10, reward: { credits: 1200 } },
    { id: 'weber250', name: t('Netzreißer'), desc: t('Besiege 250 Weber.'), stat: 'kills_weber', n: 250, reward: { credits: 1500 } },
    { id: 'ionExtract10', name: t('Sturmflucht'), desc: t('Extrahiere 10-mal im Ion-Sturm.'), stat: 'zoneExtract3', n: 10, reward: { credits: 2000 } },
    { id: 'ionHeat5', name: t('Hitzegewitter'), desc: t('Extrahiere im Ion-Sturm bei Heat 5 oder höher.'), stat: 'zoneHeat3', n: 5, reward: { credits: 3000 } },
    { id: 'skins10', name: t('Garderobe'), desc: t('Besitze 10 Skins.'), stat: 'skinsOwned', n: 10, reward: { credits: 1500 } },
    // 2.2 relics (PLAN-2.2.md §2): one per relic – extract with the zone boss beaten while wearing it (stat
    // relicWins_<relic id> = profile.relics.wins[id]; Sturmfront counts only where it acts, outside ION-STURM).
    // `relic` names the relic; the reward is a title (ERFOLGE, relic window, results), never credits.
    { id: 'relicGlass', relic: 'glass', name: t('Zerbrechlich'), desc: t('Extrahiere mit dem Relikt „Glasherz“ nach dem Sieg über den Zonen-Boss.'), stat: 'relicWins_glass', n: 1, icon: 'heal', reward: { title: t('Glasläufer') } },
    { id: 'relicSolo', relic: 'solo', name: t('Einzelgänger'), desc: t('Extrahiere mit dem Relikt „Eine Waffe“ nach dem Sieg über den Zonen-Boss.'), stat: 'relicWins_solo', n: 1, icon: 'fight', reward: { title: t('Spezialist') } },
    { id: 'relicSilence', relic: 'silence', name: t('Lautlos'), desc: t('Extrahiere mit dem Relikt „Stille“ nach dem Sieg über den Zonen-Boss.'), stat: 'relicWins_silence', n: 1, icon: 'mute', reward: { title: t('Stiller Jäger') } },
    { id: 'relicStormfront', relic: 'stormfront', name: t('Wetterfest'), desc: t('Extrahiere mit dem Relikt „Sturmfront“ in Zone 1–3 nach dem Sieg über den Zonen-Boss.'), stat: 'relicWins_stormfront', n: 1, icon: 'chain', reward: { title: t('Sturmrufer') } },
    { id: 'relicRush', relic: 'rush', name: t('Gegen die Uhr'), desc: t('Extrahiere mit dem Relikt „Zeitdruck“ nach dem Sieg über den Zonen-Boss.'), stat: 'relicWins_rush', n: 1, icon: 'clock', reward: { title: t('Zeitbrecher') } },
    // 2.2 C: tier 3 of the weekly challenge in four weeks (stat weeklyTier3 = profile.weekly.tierWeeks[2]). The
    // reward is the skin Signalfeuer and never credits: the tiers already pay, and the week adds no other income.
    { id: 'weekly4', name: t('Wochenheld'), desc: t('Erreiche in vier Wochen Stufe 3 der Wochen-Herausforderung.'), stat: 'weeklyTier3', n: 4, icon: 'medal', reward: { skin: 'beacon' } },
    // 2.2 A: the depths of DER ABGRUND (stat abyssDepth = profile.abyss.best, the deepest depth reached). The rewards
    // are titles, the frames of CONFIG.abyss.frames (derived from the best depth, never stored) and at depth 25 the
    // skin Tiefenrausch – never credits (PLAN-2.2.md §6, decision 2: the abyss pays like a zone-4 run, not more).
    { id: 'abyss5', name: t('Erster Abstieg'), desc: t('Erreiche Tiefe 5 im Abgrund.'), stat: 'abyssDepth', n: 5, icon: 'down', reward: { title: t('Taucher') } },
    { id: 'abyss10', name: t('Tiefenmesser'), desc: t('Erreiche Tiefe 10 im Abgrund.'), stat: 'abyssDepth', n: 10, icon: 'down', reward: { title: t('Tiefgänger') } },
    { id: 'abyss15', name: t('Lichtlos'), desc: t('Erreiche Tiefe 15 im Abgrund.'), stat: 'abyssDepth', n: 15, icon: 'down', reward: { title: t('Schattenläufer') } },
    { id: 'abyss20', name: t('Bodenlos'), desc: t('Erreiche Tiefe 20 im Abgrund.'), stat: 'abyssDepth', n: 20, icon: 'down', reward: { title: t('Abgrundläufer') } },
    { id: 'abyss25', name: t('Grundberührung'), desc: t('Erreiche Tiefe 25 im Abgrund.'), stat: 'abyssDepth', n: 25, icon: 'down', reward: { skin: 'abyssal' } },
  ],

  // In-app products (PurchaseService ids). Mock until a store adapter exists (Capacitor, README). The
  // order here is the PREMIUM order.
  // 2.0.4 (user decision 04.12.2026): the packs stay those of 2.0; only the exclusive skins cost more. A
  // ladder of 25.000 / 75.000 / 200.000 credits (new ids credits25k / credits75k / credits200k, the starter
  // pack at 50.000, the 2.0 packs `retired`) was taken back the same day, before any build or Play Console
  // step (commit 5f8d6f7): it rested on "a run already keeps over 4.000 credits". A first run through
  // OVERSEER did in 2.0.3 – but ≈ 3.750 of that were one-time achievement rewards (1.650 since the 2.0.4 balance,
  // ARCHITECTURE §30), plus the day's missions and the login bonus; an early run in zone 1 keeps a few hundred
  // (late ION-STURM runs at heat 3+ keep over 4.000; ARCHITECTURE §29). An id created in the Play Console is
  // never removed or renamed: an open purchase of it would be neither credited nor settled.
  //   appOnly: true – the web demo never sells it (its free test purchase would give the skin away); the
  //     app does. Owned stays owned: a demo test purchase from before is still restored.
  products: {
    noads: { name: t('Werbefrei'), desc: t('Keine Werbeunterbrechungen mehr – Belohnungen gibt es sofort, ohne Video.'), price: t('3,99 €'), type: 'nonconsumable' },
    starter: { name: t('Starterpaket'), desc: t('10.000 Credits und der Skin „Starter-Chrom“. Einmalig.'), price: t('2,99 €'), type: 'nonconsumable', grants: { credits: 10000, skin: 'starter' }, offerAfterRuns: 3 },
    // 2.0: Werbefrei and the starter pack together, cheaper – offered only while neither is owned
    bundle: { name: t('Werbefrei + Starterpaket'), desc: t('Keine Werbung, 10.000 Credits und der Skin „Starter-Chrom“ – zusammen günstiger. Einmalig.'), price: t('5,99 €'), type: 'nonconsumable', grants: { noads: true, starter: true } },
    pass: { name: t('Premium-Pass'), desc: t('Schaltet die Premium-Spur der aktuellen Saison frei.'), price: t('4,99 €'), type: 'season' },
    // 2.0 credit packs (user decision 02.12.2026): 'consumable' – bought any number of times, consumed
    // on Play after the grant; each purchase counts once by its token (profile.purchases.tx). The
    // prices are end prices incl. VAT, as Google Play shows them in the EU (the Play Console price
    // includes the tax there) – the game shows the store's own price string when it has one.
    credits5k: { name: t('5.000 Credits'), desc: t('Für Upgrades, Runner, Waffen und Skins.'), price: t('1,99 €'), type: 'consumable', grants: { credits: 5000 } },
    credits15k: { name: t('15.000 Credits'), desc: t('Mehr Credits pro Euro.'), price: t('4,99 €'), type: 'consumable', grants: { credits: 15000 } },
    credits35k: { name: t('35.000 Credits'), desc: t('Beliebt – deutlich mehr Credits pro Euro.'), price: t('9,99 €'), type: 'consumable', grants: { credits: 35000 } },
    // 2.0: instead of the 80.000 / 200.000 packs (they bought most of the progression at once): the
    // booster speeds progress up while you play – +100 % of every run's kept credits (CONFIG.boost); the
    // text names the cap (boost.maxDays): while a purchase would add fewer days the shop does not sell it
    booster7: { name: t('Credit-Booster · 7 Tage'), desc: t('+100 % Credits aus jedem Run, 7 Tage lang. Ein weiterer Kauf verlängert um 7 Tage – bis höchstens 56 Tage im Voraus.'), price: t('4,99 €'), type: 'consumable', grants: { boostDays: 7 } },
    // 2.0: exclusive skins for money, bought once; 2.0.4: 4,99 € / 9,99 € (were 0,99 € / 1,99 €; user decision
    // 04.12.2026), sold in the Android app only. 2.1 (user decision 04.12.2026, evening): both 9,99 €, and worn
    // they give +20 % damage and +20 % HP (cosmetics.skins[].bonus) – until 2.0.4 they were a look only. The price
    // here is the fallback text; the app shows and charges Google Play's price (the user sets it in the Play Console)
    skinghost: { name: t('Skin „Neon-Geist“'), desc: t('Exklusiv: durchscheinendes Cyan mit pulsierender Spur und Aura. Getragen: +20 % Schaden und +20 % HP.'), price: t('9,99 €'), type: 'nonconsumable', grants: { skin: 'neonghost' }, appOnly: true },
    skinsolar: { name: t('Skin „Sonnensturm“'), desc: t('Exklusiv: hellgoldener Kern, lodernde Spur und Sonnenfunken. Getragen: +20 % Schaden und +20 % HP.'), price: t('9,99 €'), type: 'nonconsumable', grants: { skin: 'solarflare' }, appOnly: true },
  },

  // 2.0 credit booster (products.booster7): the run's kept credits × multiplier while it runs; a further
  // purchase adds its days to the end, at most maxDays ahead – and is only sold while all its days fit
  // (meta/rewards.boostFullUntil: never money for days the cap would cut; its text names maxDays)
  boost: { multiplier: 2, maxDays: 56 },

  // Ad rules (AdService). Rewarded ads are always optional; with 'noads' they grant instantly.
  ads: {
    interstitialEvery: 3, // at most one interstitial every 3 runs …
    interstitialMinRuns: 3, // … never during a new player's first runs, only after a death
    reviveSeconds: 5, // the revive offer after a death stays this long
    rerollsPerRun: 2, // rewarded free rerolls per run
    mockSeconds: { rewarded: 5, interstitial: 3 }, // length of the demo ad overlay
  },

  // Android app (Capacitor, README „Android-App“): AdMob ad units of src/native/ads-admob.js – the real
  // units of the AdMob app VOID RUNNERS (app id in android/gradle.properties, admobAppId). Debug builds
  // (window.Capacitor.DEBUG) and testing: true use Google's published test units instead: tapping real
  // ads while developing can get the AdMob account suspended. Testing also loads ads when the consent
  // request fails. The Play products are CONFIG.products by id.
  native: {
    admob: {
      testing: false,
      rewarded: 'ca-app-pub-6947867468027529/1177636591',
      interstitial: 'ca-app-pub-6947867468027529/9363248372',
      test: { rewarded: 'ca-app-pub-3940256099942544/5224354917', interstitial: 'ca-app-pub-3940256099942544/1033173712' },
    },
    // 2.2 (PLAN-2.2.md E, G; src/native/play-core.js): Google Play's in-app update prompt – SPÄTER hides it
    // for the offered version this long, the menu asks Play again after a return from the background
    // once the last answer is this old – and the in-app review, asked for once from this run on.
    update: { dismissHours: 24, recheckHours: 6 },
    review: { afterRuns: 5 },
  },

  // Stage 4: legal pages linked from the settings („Rechtliches“, ARCHITECTURE.md §15.5) – full https:
  // addresses of the privacy policy and the imprint (§ 5 DDG). Empty = no row; with the same address
  // for both, one row „Datenschutz & Impressum“. Required before a store release (README checklist).
  // The pages are datenschutz.html and impressum.html in the project root, served by GitHub Pages.
  legal: {
    privacyUrl: 'https://pettocrypto-hash.github.io/void-runners/datenschutz.html',
    privacyUrlEn: 'https://pettocrypto-hash.github.io/void-runners/privacy.html', // 2.0: the English translation
    imprintUrl: 'https://pettocrypto-hash.github.io/void-runners/impressum.html',
  },

  // ---------------------------------------------------------------------------
  // 2.1: every zone a little harder than the one before, one value per kind. For the zone with index i
  // (NEON-DISTRIKT 0 … ION-STURM 3), heatMods (src/game/world.js) applies it on top of the zone's own multipliers
  // below:
  //   hp      horde and mini-bosses hold × (1 + hp × i): +10 / 20 / 30 % in zones 2 / 3 / 4. The zone boss gets the
  //           same step on its 2.0.3 HP (zones[].dailyBossHpMul), like the +35 % of 2.0.4: +45 / 55 / 65 % over
  //           2.0.3 = SANDWURM 52.200, VOID-HERZ 60.700, TEMPEST 66.500 (2.0.4: 48.600 / 52.900 / 54.400)
  //   damage  everything the zone deals (contact, bullets, boss attacks, lightning) × (1 + damage × i): +5 / 10 /
  //           15 %
  // History: the user's first rule (04.12.2026, after 2.0.4 felt far too easy in every zone) was +20 / 40 / 60 % HP
  // with half of that as damage. On the phone it was too hard (same day, ≈ 17:00: „pro Zone etwas schwieriger"), so
  // both steps were halved. What makes a strong player's run hard is heat, and heat is tied to the zone since then
  // (zones[].heatMax).
  // Zone 1 stays as it is, and so does xpMul: faster levelling would undo the tougher horde. 0 turns a step off.
  // The daily plays without the step (and with dailyBossHpMul / dailyCreditMul): 2.0.1–2.0.4 post to the same
  // daily boards, the worker's MIN_VERSION stays 2.0.1 (tests/balance-2.1.test.mjs pins the daily's world).
  // 2.1.2 (user, 05.12.2026: the boss fights must get harder, zone 1 stays, each later zone harder than the one
  // before – and a tougher boss pays a little more, never much). For the ZONE BOSS alone, on top of the above:
  //   bossHp      its HP × (1 + bossHp × i): SANDWURM 62.600, VOID-HERZ 85.000, TEMPEST 106.400
  //   bossRate    its patterns run × (1 + bossRate × i) as fast: +15 / 30 / 45 %
  //   bossDamage  its attacks hit × (1 + bossDamage × i): +15 / 30 / 45 % (on top of `damage`)
  //   bossPay     its cache and chest pay × (its HP ÷ the zone-1 boss's HP, heat 0) ^ bossPay instead of the zone's
  //               creditMul: 80 / 124 / 144 / 161 credits (were 80 / 92 / 104 / 120). The square root: a boss that
  //               holds 4 × as much pays 2 ×, so the tougher fight is worth it and no zone becomes the farm.
  //   bossHeatFade  heat hardens the boss already, so bossHp / bossRate / bossDamage fade with it: at the zone's
  //               heat cap (1 - bossHeatFade) of them is left. With the full step TEMPEST at heat 10 fell 0 of 8
  //               times (full shop), with the fade 4 of 10 (2.1.1: 3–4) in 95 s instead of 85 s.
  // Measured (full shop, heat 0, 8 runs each): fights 36 → 59 / 72 / 72 s (were 52 / 59 / 56 s), a whole run pays
  // 69 (zone 1, heat 3) / 76 / 77 / 90 credits per minute. More HP alone only made the fights longer, hence rate
  // and damage. Mini-bosses, the horde and the daily are untouched.
  zoneStep: { hp: 0.1, damage: 0.05, bossHp: 0.2, bossRate: 0.15, bossDamage: 0.15, bossHeatFade: 0.67, bossPay: 0.5 },

  // ---------------------------------------------------------------------------
  // Zones: mix multiplies the director weights per enemy type. hpMul, miniHpMul, bossHpMul and damageMul are the
  // values before the zone step (CONFIG.zoneStep, 2.1); what a run plays with is world.mods.
  zones: [
    {
      id: 'neon',
      name: t('NEON-DISTRIKT'),
      palette: { bg: '#07040f', grid: '#1d1145', accent: '#3ef6ff', accent2: '#ff3df2' },
      mix: { glitch: 1, brute: 1, dasher: 1, shooter: 1, splitter: 1 },
      hpMul: 1,
      damageMul: 1,
      // stage 2: XP of normal enemies × this (≈ hpMul^0.75: offsets the tougher horde so levels and
      // boss fights keep pace with zone 1; elites scale on top, bosses and splitter children don't)
      xpMul: 1,
      bossHpMul: 1, // stage 2: boss hp × this instead of hpMul (× heat as usual)
      creditMul: 1, // stage 2: every credit source × this (folded into world.mods.credits)
      // 2.1 (user feedback 04.12.2026: heat could be filled up in zone 1 and farmed there, „was das Spiel irgendwie
      // kaputt macht"): the highest heat a run in this zone plays at, and the highest an extraction here raises the
      // profile's heat to – 3 / 5 / 7 / 10. More heat, and with it more credits, needs the next zone. A profile's
      // heat is never lowered by it (game/world.js zoneHeatMax, meta/shop.js zoneHeatMax, progression.nextHeat).
      heatMax: 3,
      // 2.1 (the user's decision 11 of 04.12.2026, „A und B“, PLAN-2.1.md §4): what the daily bonus, the daily
      // challenge and the missions pay × this, taken from the highest zone the profile has opened – 1 / 1,5 /
      // 2,2 / 3 (meta/shop.js zoneReward). Measured: late runs brought ≈ 7 × the daily rewards; with it and
      // heat.credits 0.1 it is ≈ 3 ×. Pass XP, mining, the pass and the achievements stay as they are.
      rewardMul: 1,
      boss: 'boss1', // stage 2: zone boss (CONFIG.bosses key); killing it unlocks the next zone
      music: 'zone1', // stage 4: assets/music/<music>.mp3 (falls back to synth music)
    },
    {
      id: 'desert',
      name: t('SYNTH-WÜSTE'),
      palette: { bg: '#110605', grid: '#3d1a0e', accent: '#ff9a3c', accent2: '#a66bff' },
      mix: { glitch: 0.8, brute: 1.4, dasher: 1.4, shooter: 0.8, splitter: 1.2 },
      hpMul: 1.4,
      damageMul: 1.1,
      xpMul: 1.3,
      // stage 2: boss hp × this instead of hpMul (bosses would turn into sponges). 2.0.4 balance (user feedback
      // 04.12.2026: the bosses fell at the first try): the zone bosses of zones 2–4 × 1,35 (here 1,2 → 1,62);
      // the mini-bosses keep their 2.0.3 HP through miniHpMul (default: bossHpMul). dailyBossHpMul (2.0.4 review):
      // the daily keeps the 2.0.3 zone boss – 2.0.1–2.0.3 still post to the same daily boards (worker MIN_VERSION
      // 2.0.1). Version-coupled like the daily keys: change it only together with MIN_VERSION.
      // creditMul: a later zone has to pay more than it is tougher, or zone 1 is the best farm. 2.1 first cut it
      // (1,5 / 2,2 / 3,0 → 1,3 / 1,6 / 2,0, user feedback 04.12.2026: credits come too easily); on the phone the
      // later zones then gave no reason to leave zone 1 (same day, ≈ 17:00), so the values are back and the income
      // is held down by heat instead (heat.credits and heatMax). dailyCreditMul: the daily keeps what it paid –
      // version-coupled like dailyBossHpMul, so creditMul can be tuned without touching the daily.
      bossHpMul: 1.62,
      dailyBossHpMul: 1.2,
      miniHpMul: 1.2,
      // 2.1.1: 1.15 / 1.3 / 1.5 (were 1.5 / 2.2 / 3.0) – a run should pay about 200–500 at most
      // (pickups.creditFlow); a later zone still pays more, and the rewards grow with the zone (shop.zoneReward).
      creditMul: 1.15,
      dailyCreditMul: 1.5,
      heatMax: 5, // 2.1, see NEON-DISTRIKT
      rewardMul: 1.5, // 2.1, see NEON-DISTRIKT
      boss: 'boss2',
      music: 'zone2',
    },
    {
      id: 'core',
      name: t('VOID-KERN'),
      palette: { bg: '#020a05', grid: '#0d2e18', accent: '#4dff88', accent2: '#ff3b4d' },
      mix: { glitch: 1, brute: 1.2, dasher: 1.2, shooter: 1.5, splitter: 1.3 },
      hpMul: 2.0,
      damageMul: 1.2,
      xpMul: 1.7,
      bossHpMul: 1.9575, // 2.0.4: × 1,35 (was 1,45), see SYNTH-WÜSTE; 2.1: exact (was rounded to 1,96)
      dailyBossHpMul: 1.45,
      miniHpMul: 1.45,
      creditMul: 1.3, // see SYNTH-WÜSTE
      dailyCreditMul: 2.2,
      heatMax: 7, // 2.1, see NEON-DISTRIKT
      rewardMul: 2.2, // 2.1, see NEON-DISTRIKT
      boss: 'boss3',
      music: 'zone3',
    },
    // 2.0: zone 4. palette.theme 'storm' (renderer, also the menu backdrop): cloud bands, sheet
    // lightning, rain and puddle ripples instead of the neon grid. mixAs: a new type follows another type's timeline weight (× its own mix value);
    // eventTypes: the scripted director events spawn these types instead. storm: lightning strikes
    // with a warning on the ground that hit the player AND the horde (src/game/hazards.js).
    {
      id: 'storm',
      name: t('ION-STURM'),
      palette: { bg: '#030818', grid: '#102a63', accent: '#4d8dff', accent2: '#e9f1ff', theme: 'storm' },
      mix: { glitch: 0.35, brute: 1.1, dasher: 0.9, shooter: 0.5, splitter: 0.8, funke: 0.8, weber: 1.1 },
      mixAs: { funke: 'glitch', weber: 'dasher' },
      eventTypes: { glitch: 'funke', shooter: 'weber' },
      hpMul: 2.6,
      damageMul: 1.25,
      xpMul: 2.3,
      bossHpMul: 2.0925, // 2.0.4: × 1,35 (was 1,55), see SYNTH-WÜSTE; 2.1: exact (was rounded to 2,09)
      dailyBossHpMul: 1.55,
      // 2.0: the mini-boss (JÄGER) uses this instead of bossHpMul – the storm already keeps the player
      // busy, so its fight stays near the other zones' (default: bossHpMul)
      miniHpMul: 1.2,
      creditMul: 1.5, // see SYNTH-WÜSTE
      dailyCreditMul: 3.0,
      heatMax: 10, // 2.1, see NEON-DISTRIKT
      rewardMul: 3.0, // 2.1, see NEON-DISTRIKT
      boss: 'boss4',
      music: 'zone4',
      bossMusic: 'boss4', // 2.0 Phase 7: TEMPEST's own song (main.js falls back to 'boss' without the file)
      isNew: true, // 2.0: the menu tile says „Neu" until the first run here (only the newest zone)
      storm: {
        start: 14, // s: the first strike
        every: [5.5, 2.4], // s between strikes at the start → after rampTime
        rampTime: 300,
        count: [1, 3], // strikes per volley at the start → after rampTime
        warn: 1.15, // s warning on the ground
        radius: 46,
        dmg: 14, // to the player, × director × zone × heat (like contact damage)
        enemyDmg: 40, // to every enemy in reach, × director hp × zone × heat: the horde burns too
        near: [0, 45], // the first strike of a volley lands this close to the player …
        far: [70, 175], // … the others this far
        bossRelief: 0.5, // interval × 1 / this while the zone boss lives (TEMPEST brings its own)
      },
    },
  ],

  // ---------------------------------------------------------------------------
  // 2.2 A: DER ABGRUND (PLAN-2.2.md §1, ARCHITECTURE.md §39) – the endless mode of every player who beat TEMPEST
  // (profile.zoneBest[3].cleared). src/game/abyss.js runs it. No planned portals and no zone boss: an abyss clock
  // counts the depths (it stands while a depth boss lives), and the end of every `block`-th depth brings a depth boss;
  // its golden portal is the only way out. The run is a normal run with the shop at the values of ION-STURM at heat 0
  // (world.mods = heatMods(zones[3], 3, 0)) – no heat, no relic, no zone (zoneBest, the zone unlock and the zone
  // achievements never count it). Every value here can be tuned; the user judges the difficulty at the phone test
  // (PLAN-2.2.md §6, decision 7).
  //   every / block  s of the abyss clock per depth; a depth boss at the end of every block-th depth. SERVER-COUPLED:
  //                  the leaderboard's judge (ranking.js checkAbyssRun) reads both – after the first deploy of
  //                  worker v2 only ever looser (a longer `every` would refuse honest runs of older versions)
  //   fast           2.3 B (PLAN-2.3.md B, decision 2: it goes down faster, long runs get shorter): from depth
  //                  fast.from on a depth lasts fast.every s instead of `every`. SERVER-COUPLED like every / block
  //                  (ranking.js abyssMinTime – the judge's copy of game/abyss.js's clock; a test compares them).
  //                  The 2.3 worker takes abyss runs from 2.3.0 on only (ranking.js ABYSS_MIN_VERSION)
  //   zone           world.zone of an abyss run: the enemies of all four zones mixed (the mean of their mixes, FUNKE
  //                  and WEBER half as often as in ION-STURM), no zone boss, no storm of its own (stormFrom). Only
  //                  the fields the game reads from world.zone – the multipliers come from zones[3]
  //   curve / late   per depth after depth `after` (n = depth − after, never below 0; an `after` below 1 means the
  //                  curve has taken 1 − after steps when depth 1 begins): horde HP × hp^n, damage × damage^n, spawn rate ×
  //                  rate^n (≤ rateMax), alive enemies × alive^n (≤ aliveMax, never over maxAlive and the pool), speed
  //                  × speed^n (≤ speedMax); after depth late.after also × late.hp / late.damage per depth (keeps
  //                  record runs near an hour). No overtime in the abyss: the depths are its overtime
  //   maxAlive       a knob for old phones (the engine's own limit stays limits.enemies − 20)
  //   bosses / boss  the depth boss of block b: bosses[(b − 1) % 4] at zone 4's 2.1.2 boss values (mods.bossHp,
  //                  bossRate, bossDamage), its HP × boss.base × (1 + boss.hp × (b − 1)), its pattern rate × (1 +
  //                  boss.rate × (b − 1)), its damage × (1 + boss.damage × (b − 1)); it waits for a free boss slot.
  //                  boss.base (2.3 B): every warden's HP, the first one's too – a full shop killed warden 1 in about
  //                  20 s (no fight, never enraged); with it the rage (below) checks the damage a build brings
  //   mini           a mini-boss at the start of every depth but the first of a block; its repeat step (hpRepeat /
  //                  dmgRepeat) is min(mini-bosses so far, repMax), times the depth's HP and damage factors
  //   stormFrom      ION-STURM's storm (zones[3].storm) from this depth on, at full strength (2.3 B: the load of the
  //                  third block, with the elite packs)
  //   loads          2.3 B (PLAN-2.3.md B, decision 1: every block brings one more load, and it stays): each from its
  //                  depth `from` on, for the rest of the run – read by the simulation only from world.abyss.depth
  //     dark         director groups and swarms appear at `spawn` × their distance (spawner.spawnPointAt): out of
  //                  the black, closer to the player; rings and scripted elite events keep theirs. The darkness
  //                  itself is look.dark (display only)
  //     elite        the director's elite chance × `mul`, and at the start of every depth a pack of `pack` elites
  //                  (spawner.spawnEvent 'elite', placed from world.rngAbyss; the type in turn from `types`)
  //     heal         regeneration and every heal (repair kit, heal card, a kill's heal of Blutdurst) × `mul`
  //     speed        normal enemies (and their shots) × `mul` at their spawn, like rules.enemySpeed; bosses keep
  //                  their pace
  //     cracks       a crack in the ground (hazards.js HZ_TRAIL, style 2) every `every` s at `near` units from the
  //                  player: `length` long, `width` its half width, live after `warn` s (≥ 0.6: the fairness rule)
  //                  for `life` s, hurting the player only with `dmg` × the director's and the zone's damage (like
  //                  the storm's strikes); inside the attack frame, never under the HUD; drawn from world.rngAbyss
  //   loadToasts     the line of the depth toast where loads start („Tiefe 11 · Ion-Sturm und Elite-Rudel“, main.js)
  //                  – one per start depth of `loads` and stormFrom (tests/abyss-loads.test.mjs holds them in step)
  //   rage           2.3 B: a depth boss (warden) alive `after` s enrages × `mul` (patterns, movement – more
  //                  bullets); every other boss keeps CONFIG.bosses.enrageAfter / enrageMul (zone runs, daily, weekly)
  //   wage           2.3 C (PLAN-2.3.md C, the user's decision 09.12.2026: a fixed wage, no coins, no cap): the run
  //                  banks `depth` when the clock ends a depth (a block's last one too, when its gate opens) and
  //                  `warden` when a depth boss dies, each × (1 + `pact` × the pacts taken so far), rounded – no other
  //                  credit source pays in the abyss (no coins, caches, credit cards, boss credits; a chest banks 0
  //                  and keeps its cards), no cap and no pay factor (world.mods.pay 1). An exit after warden 1 / 2 / 4
  //                  banks 225 / 450 / 900 without pacts; meta/progression.js books at most what the depth and the
  //                  wardens could pay with a pact after every warden (abyssWageMax)
  //   pacts          2.3 D (PLAN-2.3.md D): after every warden `offer` pacts not taken yet (world.rngAbyss); the game
  //                  waits for the choice (state 'pact'). A pact lasts until the run ends, each id once; ids are
  //                  stored (summary.abyssPacts) – never change or reuse one. The first four are relics of the same
  //                  id, name, icon and colour (CONFIG.relics, which stay as they are before a normal run); `solo`
  //                  is no pact (lead's decision: mid-run it either strips every other weapon or costs nothing).
  //                  rules (a missing key: no effect):
  //       maxHp, damage, moveSpeed   factors on the final stat, before the clamp (like the relics)
  //       cooldown     weapon cooldown factor after the clamp (< 1)
  //       noAbilities  no special ability from now on (the slots are locked when it is taken)
  //       storm        ION-STURM's storm from now on, also before stormFrom; strikes × its volley (rounded)
  //       rageAfter    a warden enrages after this many s (instead of rage.after)
  //       finalLife    the golden portal closes after this many s (instead of CONFIG.portal.finalLife; an open one
  //                    too, when the pact is taken)
  //       noHeal       no regeneration, repair kits and heal cards heal nothing
  //       killHeal     every kill heals this share of the max HP (× loads.heal from its depth on)
  //   frames         the frame a depth earns (the mastery frames, CONFIG.mastery.frames ids)
  //   music          one zone track per block, in turn (main.js)
  // Starting values measured with an emulation of the abyss (W, 09.12.2026: full shop + the strongest skin, honest
  // bot, 90 runs: median depth 16, P90 25, depth 25 in 10 %; half a shop: median 10). The built mode, measured with
  // tools/balance/abyss.mjs (A1, 09.12.2026; A-MESSUNG.md): with repMax 2, late from depth 26 and no pay factor the
  // full shop reached P90 28 and depth 25 in 18 %, half a shop a median of 13, and its way out after the first depth
  // boss paid 0.70 × zone 4 a minute – hence tougher mini-bosses from depth 5 on (repMax 3), the steep step from
  // depth 22 on (late.after 21) and pay 0.7.
  // 2.3 (PLAN-2.3.md, 10.12.2026): the user found the abyss far too easy and accepted the targets full shop median
  // depth 8–10, P90 ≤ 14, depth 20 in ≤ 3 % – and half a shop a median of 5–6. Measured with the built 2.3 (loads,
  // wage, pacts; 30 runs a group and variant, honest bot): the 2.2 curve from depth 3 on (after 2, damage 1.15) gave
  // 9 / P90 15 and half a shop 8; a tougher or sooner raging first warden (boss.base 2–4, rage 30–45 s × 1.7–2.2) and
  // tougher mini-bosses (repMax 5–6) moved the half shop's median not at all – it dies to the mini-bosses of depth
  // 7–10, and only a horde that is tougher from the first depth on parts the two. Hence curve.after −2 (depth 1 already
  // carries three steps: HP × 1.82, damage × 1.33), hp 1.22, damage 1.1 and the late step from depth 12 on (late.after
  // 11): full shop median 8, P90 14, none past 16; half a shop median 5.5, P90 9. boss.base stays 1.
  abyss: {
    every: 120,
    block: 5,
    fast: { from: 11, every: 100 },
    zone: {
      id: 'abyss',
      name: t('DER ABGRUND'),
      palette: { bg: '#04010a', grid: '#24113f', accent: '#b06bff', accent2: '#c6ff4d' },
      mix: { glitch: 0.8, brute: 1.2, dasher: 1.1, shooter: 1.0, splitter: 1.1, funke: 0.4, weber: 0.55 },
      mixAs: { funke: 'glitch', weber: 'dasher' },
      boss: null,
      storm: null,
      music: 'zone4',
    },
    curve: { after: -2, hp: 1.22, damage: 1.1, rate: 1.05, rateMax: 1.6, alive: 1.02, aliveMax: 1.1, speed: 1.02, speedMax: 1.2 },
    late: { after: 11, hp: 1.35, damage: 1.15 },
    maxAlive: 480,
    bosses: ['boss1', 'boss2', 'boss3', 'boss4'],
    boss: { base: 1, hp: 0.5, rate: 0.1, damage: 0.25 },
    mini: { repMax: 3 },
    stormFrom: 11,
    loads: {
      dark: { from: 6, spawn: 0.8 },
      elite: { from: 11, mul: 2, pack: 3, types: ['brute', 'dasher', 'shooter', 'splitter', 'glitch'] },
      heal: { from: 16, mul: 0.5 },
      speed: { from: 16, mul: 1.15 },
      cracks: { from: 21, every: 6, warn: 1, life: 4, length: 240, width: 11, dmg: 14, near: [30, 120] },
    },
    loadToasts: {
      6: t('Gegner kommen aus dem Dunkel'),
      11: t('Ion-Sturm und Elite-Rudel'),
      16: t('Halbe Heilung, schnellere Gegner'),
      21: t('Risse im Boden'),
    },
    rage: { after: 60, mul: 1.45 },
    wage: { depth: 25, warden: 100, pact: 0.2 },
    pacts: {
      offer: 2,
      order: ['glass', 'silence', 'stormfront', 'rush', 'bloodlust', 'gravity'],
      glass: {
        name: t('Glasherz'), bad: t('Halbe HP'), good: t('+30 % Schaden'),
        icon: 'heal', color: '#ff5c8a',
        rules: { maxHp: 0.5, damage: 1.3 },
      },
      silence: {
        name: t('Stille'), bad: t('Keine Spezialattacke'), good: t('-20 % Abklingzeit der Waffen'),
        icon: 'mute', color: '#9aa8ff',
        rules: { noAbilities: true, cooldown: 0.8 },
      },
      stormfront: {
        name: t('Sturmfront'), bad: t('Der Ion-Sturm tobt ab sofort, mit 50 % mehr Blitzen'), good: t('Sie treffen auch die Gegner'),
        icon: 'chain', color: '#fff27a',
        rules: { storm: true, strikes: 1.5 },
      },
      rush: {
        // no good side of its own: only the wage (PLAN-2.3.md D – Zeitdruck gets a real drawback)
        name: t('Zeitdruck'), bad: t('Wächter rasen nach 20 Sekunden, das goldene Portal schließt nach 10'), good: '',
        icon: 'clock', color: '#4dffd2',
        rules: { rageAfter: 20, finalLife: 10 },
      },
      bloodlust: {
        name: t('Blutdurst'), bad: t('Keine Heilung mehr'), good: t('Jeder Kill heilt dich ein wenig'),
        icon: 'skull', color: '#ff3b5c',
        rules: { noHeal: true, killHeal: 0.004 },
      },
      gravity: {
        name: t('Schwerkraft'), bad: t('-15 % Tempo'), good: t('+20 % Schaden'),
        icon: 'down', color: '#b48cff',
        rules: { moveSpeed: 0.85, damage: 1.2 },
      },
    },
    frames: { 5: 'bronze', 10: 'silver', 15: 'gold', 20: 'master' },
    // 2.3 A (PLAN-2.3.md A: in 2.2 the abyss borrowed the four zone songs, the user missed a sound of its own): its own
    // Suno songs (assets/music/TRACKS.md), darker and faster with the depth – music[i] plays from depth
    // i × musicDepths + 1 on and the last one stays (depths 1–10, 11–20, from 21); every warden fights to wardenMusic.
    // They are files only: while one cannot play (tracks.json still loading, the file failed) main.js plays the 2.2
    // songs instead – fallbackMusic one per block of depths in turn, a warden the shared boss song.
    music: ['abyss1', 'abyss2', 'abyss3'],
    musicDepths: 10,
    wardenMusic: 'warden',
    fallbackMusic: ['zone1', 'zone2', 'zone3', 'zone4'],
    // 2.3 A (PLAN-2.3.md A: the user found the 2.2 abyss "a dark purple zone" – its own look first, as a preview): the
    // look of an abyss run, DISPLAY ONLY. The renderer, the FX layer, main.js's cues, the HUD's depth gauge and the
    // results card read it; the simulation, the meta layer, the server's judge and the save never do (a run plays the
    // same whatever these say – tests/abyss-look.test.mjs).
    //   blocks   the colour of each block of `block` depths, then the last one for every deeper block: the floor's
    //            cracks, the streaks, the fall's text and flash, the depth gauge and the results card
    //   floor    the cracked floor that replaces the neon grid: a tile of `tile` world units with cells × cells plates
    //            (Voronoi, the same per block), `void` the share of plates that are holes into the deep, `glow` the
    //            cracks' light, `gap` their width (world units) – drawn once per block and size
    //   deep     the specks far below, seen through the holes: a tile of `tile` world units (built at half resolution)
    //            that moves at `parallax` × the camera (slower than the floor: it is further away), `specks` per tile;
    //            the lowest quality level draws plain black there
    //   streaks  screen-space streaks rising past the player (the fall): `count` at depth 1, `perDepth` more each depth,
    //            at most `max` × the quality level's motes share; `speed` CSS px/s, `perDepthSpeed` more, ≤ `speedMax`
    //   dark     the darkness around the player's light: none before depth `from`, then a light of `start` world units
    //            (half dark there) that closes by `step` per depth down to `min` and stays closed; `alpha` its
    //            blackness; `rate` how fast the light follows (1/s). Bosses, telegraphs, hazards, the portal, every
    //            shot, the FX, the enemy bullets and the off-screen markers stay above it; enemies fade into it, and
    //            so do the pickups (intended: the dark hides the field – 2.3 A review)
    //   fall     a new depth (event abyssDepth): its text drops in for `time` s, slow motion [scale, s], camera
    //            `shake`, a `flash` in the new block's colour when a block starts – no shake, slow motion or drop with
    //            reduced motion
    //   warden   its entrance (event abyssGate): lights out for `time` s down to a light of `light` units at `alpha`,
    //            a red pulse at its spot for `pulse` s, `shake`; main.js sounds the alarm `alarm` s before the gate
    //            (the depth gauge pulses from then on)
    //   heart    the heartbeat (main.js → audio 'heartbeat'): while the HP share is under `below`, one beat every
    //            `slow` s at that share down to every `fast` s at 0 HP
    look: {
      blocks: ['#b06bff', '#ff2d62', '#c6ff4d', '#7ae8ff', '#ffe7a3'],
      floor: { tile: 420, cells: 6, void: 0.14, glow: 0.55, gap: 2.4 },
      deep: { tile: 420, parallax: 0.45, specks: 150 },
      streaks: { count: 18, perDepth: 3, max: 72, speed: 260, perDepthSpeed: 22, speedMax: 900 },
      dark: { from: 6, start: 340, step: 35, min: 180, alpha: 0.9, rate: 1.6 },
      fall: { time: 1.9, slowMo: [0.35, 0.45], shake: 0.55, flash: 0.75 },
      warden: { time: 1.5, light: 64, alpha: 0.97, pulse: 1.8, shake: 0.9, alarm: 3 },
      heart: { below: 0.3, slow: 1.05, fast: 0.42 },
    },
  },

  // ---------------------------------------------------------------------------
  // 2.0 Phase 5: special abilities (src/game/abilities.js; every player has level 1, the shop's SPEZIAL
  // tab sells levels 2…maxLevel: costs[level - 1] buys `level`, costs[0] = 0). Values at level L:
  // cooldown × (1 + cooldownPerLevel × (L − 1)), damage × (1 + damagePerLevel × (L − 1)). Damage scales
  // with the director's enemy HP (× world.director.hpMul × world.mods.hp) like the storm's strikes, so an
  // ability stays worth its cooldown all run. The daily plays at level 1.
  // bossDirector (2.0.4 balance, user feedback 04.12.2026: the bosses fell at the first try): bosses take the
  // abilities on a fixed scale – the director counts up to this (it is 8 at 5:00, 15 at 6:00), zone and heat count
  // like the boss's own HP (mods.bossHp / miniHp). Before, one VOID STORM took 12–23 % of TEMPEST, and TEMPEST
  // fell in ≈ 26 s with a full shop at heat 10; a hit now takes the same share of a boss in every zone and at
  // every heat (same base HP). The horde takes the abilities as before; the daily keeps the 2.0.3 rule (2.0.1–2.0.3
  // post to the same boards, zones[].dailyBossHpMul). 0 turns the rule off.
  // unlockZone (2.0, user decision 02.12.2026): the ability unlocks once that zone's boss is beaten
  // (profile.zoneBest[unlockZone].cleared) – NOVA after NEON-DISTRIKT, DASH after SYNTH-WÜSTE, STORM after
  // VOID-KERN. Until then it has no button in the run and the SPEZIAL tab says how to get it.
  // master (2.0 QA, plan Phase 5 "Zusatzeffekt"): what the ability adds at maxLevel – name and text for
  // the shop; damage is × the ability's own damage at that level, radius × its radius (DASH: units).
  abilities: {
    order: ['nova', 'dash', 'storm'], // positional: HUD buttons top → bottom, input ids 1 / 2 / 3
    maxLevel: 5,
    bossDirector: 4,
    nova: {
      name: t('NEON NOVA'),
      short: t('NOVA'),
      desc: t('Energie-Explosion um dich: schleudert Gegner weg und löscht Geschosse in der Nähe.'),
      color: '#ff3df2',
      icon: 'nova',
      unlockZone: 0,
      cooldown: 14,
      cooldownPerLevel: -0.08,
      radius: 150,
      damage: 55,
      damagePerLevel: 0.2,
      knockback: 520,
      clearBullets: true,
      costs: [0, 3000, 8000, 20000, 45000],
      master: { name: t('Nachbeben'), text: t('eine zweite Druckwelle folgt'), delay: 0.45, radius: 1.15, damage: 0.5, knockback: 0.5 },
    },
    dash: {
      name: t('PHANTOM DASH'),
      short: t('DASH'),
      desc: t('Blitzschneller Sprung in Laufrichtung – unverwundbar, schneidet durch die Gegner.'),
      color: '#3ef6ff',
      icon: 'dash',
      unlockZone: 1,
      cooldown: 6,
      cooldownPerLevel: -0.06,
      distance: 150,
      time: 0.18,
      iframes: 0.45, // s of invulnerability from the start of the dash
      damage: 30,
      damagePerLevel: 0.2,
      costs: [0, 2500, 7000, 18000, 40000],
      master: { name: t('Phantomschlag'), text: t('Schockwelle am Ziel'), radius: 80, damage: 1, knockback: 320 },
    },
    storm: {
      name: t('VOID STORM'),
      short: t('STORM'),
      desc: t('Ein Wirbel aus Void-Energie trifft drei Sekunden lang alles im weiten Umkreis.'),
      color: '#9a5cff',
      icon: 'storm',
      unlockZone: 2,
      cooldown: 32,
      cooldownPerLevel: -0.07,
      radius: 230,
      duration: 3,
      tickEvery: 0.4,
      damage: 30, // per tick
      damagePerLevel: 0.2,
      pull: 60, // units/s towards the centre (bosses excepted)
      costs: [0, 5000, 14000, 32000, 70000],
      master: { name: t('Kollaps'), text: t('zum Schluss ein schwerer Schlag'), radius: 0.7, damage: 3, knockback: 380 },
    },
  },

  // ---------------------------------------------------------------------------
  // Test/autoplay bot tuning (src/game/bot.js).
  bot: {
    dirs: 16,
    horizons: [0.22, 0.55, 1.1], // look-ahead seconds
    horizonWeights: [3, 0.6, 0.15],
    dangerRadius: [60, 95, 140],
    senseRadius: 320,
    bulletRadius: 46,
    dashPad: 18,
    pickupWeight: 1.8,
    clusterRadius: 90,
    pickupRange: 520,
    healHp: 0.6,
    inertia: 0.1,
    passivePriority: ['cell', 'overclock', 'servo', 'plating', 'lens', 'sensor', 'nanobots', 'magnet'],
    extractAt: 3, // ?bot=1 autoplay: fly into the 3rd portal and extract (tests pass their own policy, world.bot)
    portalWeight: 7, // attraction towards a portal the bot wants to extract through (× 4 when close)
    portalNear: 220,
    portalHoldDanger: 1.2, // inside that portal it holds still if the danger is below this …
    portalHoldHp: 0.25, // … or its HP fraction is above this
    bossThreat: 0.4, // extra threat of a boss body (on top of its contact damage)
    bossEngage: 1.4, // pull towards a boss outside bossEngageBox (keep it on screen, like a player)
    bossEngageBox: [150, 320],
    flank: 1.6, // 2.0: pull towards the back of a shielded boss (PHALANX) …
    flankDist: 130, // … to this far behind it
    // 2.0 Phase 5: special abilities, only with world.bot.abilities === true (botAbility in bot.js)
    abilityUse: {
      novaReach: 0.8, // enemies within this share of the NOVA radius count (elite 2, boss 4) …
      novaCrowd: 16, // … NOVA from this many, or this many enemy bullets inside its radius …
      novaBullets: 8,
      novaDanger: 150, // … or from this immediate danger (st.danger) with novaDangerCrowd in reach
      novaDangerCrowd: 2,
      stormReach: 0.75, // STORM: enemies within this share of its radius (elite 2) …
      stormCrowd: 24, // … from this many, or a boss in reach
      dashDanger: 250, // DASH from this immediate danger (half of it below hurtHp of max HP) …
      hurtHp: 0.45,
      dashLandPad: 34, // … if the landing point has at most dashLandRatio × the threat around the ship now
      dashLandRatio: 0.5,
    },
  },

};

// Derived lookup: evolution id → its config plus the base weapon id (for UI/icons/collection).
CONFIG.evolutions = {};
for (const id in CONFIG.weapons) {
  const evo = CONFIG.weapons[id].evolution;
  if (evo) CONFIG.evolutions[evo.id] = { ...evo, weapon: id };
}

export default CONFIG;
