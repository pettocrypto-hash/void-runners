# VOID RUNNERS – Architektur

Einhand-Survivors-Roguelite im Neon-Look, Hochformat, als PWA. Dieses Dokument ist die
Architekturübersicht **und** der verbindliche Vertrag zwischen den Modulen. Wer eine hier
festgelegte Schnittstelle ändert, passt dieses Dokument im selben Schritt an.

## 1. Leitplanken

- **Technik:** HTML5-Canvas 2D + DOM-Overlays, native ES-Module, **kein Build-Schritt, keine
  Abhängigkeiten**. Läuft statisch (GitHub Pages), als PWA und später via Capacitor als App.
- **60 FPS auf Mittelklasse-Handys:** Objekt-Pools, Fixed Timestep (60 Hz), vorgerenderte
  Glow-Sprites (kein `shadowBlur` pro Frame), Device-Pixel-Ratio auf 2 begrenzt, keine
  Allokationen in heißen Schleifen.
- **Reine Simulation:** `src/game/**` kennt kein DOM, kein `window`, kein Canvas, kein
  `Math.random`, kein `Date`. Zufall kommt nur aus `world.rng*` (`src/core/rng.js`). Dadurch
  läuft die Simulation headless in Node (Tests, Balancing-Bot) und ein Seed reproduziert einen
  Run (Daily Challenge).
- **Präsentation liest, Simulation schreibt:** Renderer, FX, Audio, Haptik und UI lesen den
  World-State und konsumieren `world.events`. Sie verändern Sim-State nur über die
  exportierten Sim-Funktionen (`applyChoice`, `revivePlayer`, …).
- **Balancing** steht ausschließlich in `src/config.js`.
- **Konventionen:** englische Bezeichner und Kommentare, **UI-Texte auf Deutsch**. 2 Leerzeichen,
  einfache Anführungszeichen, Semikolons, relative Imports mit `.js`-Endung. Weltkoordinaten:
  y zeigt nach unten, Winkel per `Math.atan2(dy, dx)`, Geschwindigkeiten in Einheiten/Sekunde.

## 2. Verzeichnisstruktur

(Zahl = Stufe, in der die Datei entsteht; alle vier Stufen sind gebaut – Release 1.0.0)

```
index.html                 1  Canvas + #fade + UI-Root, lädt css/*.css und src/main.js (+ modulepreload der dynamischen Module; Stufe 4: Manifest, Theme-Farbe)
css/style.css              1  Reset, App-Layout, Canvas, Safe-Areas, Debug-Overlay (Engine)
css/ui.css                 1  HUD, Karten, Screens, Buttons, Animationen (UI; Stufe 2: Menü, Shop, Portal …; Stufe 3: Hub, Sheets)
manifest.webmanifest       4  PWA-Manifest: Vollbild, Hochformat, Icons, Screenshots, launch_handler (§15.3)
sw.js                      4  Service Worker: Precache (von tools/build-sw.mjs erzeugt), Musik-Cache, sichere Updates (§15.3)
assets/icons/ assets/music/ assets/screens/   4  App-Icons (per Skript), Musik (tracks.json + 5 MP3), Install-Screenshots
src/
  main.js                  1  Bootstrap: Canvas/DPR, Loop, Szenen menu | run | results, Verdrahtung aller Schichten
  config.js                1  ALLE Balancing- und Inhaltswerte
  core/                       gemeinsame Bausteine (rein, auch in Node nutzbar)
    pool.js  rng.js  math.js  grid.js  events.js   1  (vorhanden, siehe §4)
    loop.js                1  Fixed-Timestep-Loop, Pause, timeScale, Hit-Stop
    input.js               1  Touch/Maus/Tastatur → Bewegungsvektor (fester / freier / folgender Joystick)
    storage.js             2  generischer Spielstand: JSON + Version, Migration, Backup, entprellt, Mehrfenster-Erkennung (§10)
    time.js                3  Tages-Schlüssel (lokal/UTC), Countdowns (§14.2)
    host.js                3  isDevHost: Entwicklungs-Host oder Release (Cheats, __vr, Debug-Uhr; §14.2)
    pwa.js                 4  Service-Worker-Registrierung, Update beim nächsten Start, Vollbild im Browser-Tab (§15.3)
  game/                       REINE Simulation (kein DOM)
    index.js               1  öffentliche Sim-API (Fassade, §5.1)
    world.js               1  createWorld / stepWorld / abandonRun / getRunSummary, Update-Reihenfolge
    player.js  stats.js    1  Spieler, Stat-Ableitung (Charakter + Meta + Passive)
    enemies.js spawner.js  1  Gegner-KI, Wellen-Regie (Zeit, Heat, Zone)
    weapons.js projectiles.js combat.js pickups.js   1  (Stufe 2: Railgun-Strahlen, Minen, Truhe, Credit-Cache)
    upgrades.js            1  Level-up-/Truhen-Karten (geseedet), Anwenden, Evolution, Arsenal-Sperre
    bot.js  cheats.js      1  Test-Bot (headless + ?bot=1, Portal-Entscheidung), Debug-Cheats
    extraction.js          2  Portale: Zeitplan, Platzierung, Ladung, Entscheidung, chooseExtraction
    bosses.js              2  JÄGER + Zonen-Bosse: Zeitplan, KI, Muster, Phasen, Beute (Truhe, Cache, finales Portal)
  render/                     Canvas-Darstellung (liest nur)
    renderer.js camera.js sprites.js fx.js   1  (Stufe 2: Portal, Bosse, Telegraphen, Minen, Menü-Hintergrund)
  ui/                         DOM-Overlays
    ui.js hud.js icons.js hints.js toasts.js data.js dom.js   1
    banner.js buy.js models.js                2  Boss-Banner (Stufe 4: Evolutions-Banner), Preis-Knopf (scharf → kaufen), Modell-Normalisierer
    sfx.js                                    4  UI-Klänge: ein Klang pro Interaktion → onSfx(name, arg) (§15.1)
    screens/levelup.js results.js pause.js    1  (Stufe 2: TRUHE, Belohnung, RUN AUFGEBEN)
    screens/menu.js shop.js portal.js settings.js   2  (Stufe 3: Hub-Kacheln, Mining, SKINS/PREMIUM, Name, Käufe)
    screens/shell.js daily.js missions.js login.js collection.js achievements.js pass.js offer.js revive.js   3
  meta/                       Fortschritt außerhalb des Runs (rein, in Node testbar)
    profile.js shop.js progression.js views.js   2  Profil (v2 seit Stufe 3), Käufe/Boni, Run-Ergebnis, Anzeige-Modelle
    daily.js login.js missions.js mining.js nearmiss.js rewards.js   3  Daily, Tagesbonus, Missionen, Mining-Bot, Fast-geschafft, Belohnungen/Käufe
    collection.js achievements.js battlepass.js cosmetics.js   3  Sammelbuch, Erfolge, Battle Pass, Skins
  services/
    ads.js purchases.js leaderboard.js   3  Mock-Implementierungen hinter festen Schnittstellen (§14.6)
    audio.js haptics.js                  4  WebAudio-Effekte + Musik (Dateien oder Synth), Vibration (§10, §15.2)
  debug/debug.js           1  FPS-/Entity-Anzeige, Cheat-Panel (nur Entwicklungs-Hosts), Debug-Uhr
dev/ui-preview.html|js     1  UI-Vorschau ohne Spiel + UI-Selbsttest
tests/sim.test.mjs         1  node --test: Simulation headless (Balance, Determinismus, Stufe-2-Systeme)
tests/meta.test.mjs        2  node --test: Storage, Profil, Shop, Run-Ergebnis, Views (Stufe 3: Zeit, Daily, Login, Missionen, Mining …)
tests/rewards.test.mjs     3  node --test: Sammelbuch, Erfolge, Battle Pass, Skins
tests/services.test.mjs    3  node --test: Werbe-/Kauf-Mock (Fake-DOM), Interstitial-Regeln, Bestenliste
tests/pwa.test.mjs         4  node --test: Precache-Liste, sw.js-Protokoll im Fake-Worker, Manifest, Icons, index.html, core/pwa.js (Persistenz, App/iOS-Tab)
tests/ui-screens.test.mjs  2.0.1  node --test: die echten Bildschirme im Test-DOM (fake-dom.mjs), CSS-Kaskade (css-cascade.mjs), dazu ein kleines Layout (Roboto-Breiten, CSS-Grid-Spuren) für HUD-Zeile und Menü-Fuß
tests/upgrade-value.test.mjs  2.0.1  node --test: Wert-Beweis – jede kaufbare Stufe wirkt im Run wie ihr Text (§11)
tools/serve.mjs browser-check.mjs   Dev-Server (npm run serve → http://localhost:5173), Headless-Chrome-Check (§11; Stufe 4: --offline, --install …)
tools/build-www.mjs        3  kopiert das Spiel nach www/ (Capacitor-webDir, sauberes Deploy)
tools/build-sw.mjs         4  schreibt Precache-Liste + VERSION in sw.js (npm run build:sw, --check = npm run check:sw)
tools/make-icons.mjs encode-music.mjs audio-lab.html   4  App-Icons (deckende als RGB ohne Alphakanal, verlustfrei gefiltert), Musik kodieren (tracks.json, --loop, 2.0 --cut), Pegel- und Musik-Labor
tools/find-loop.mjs        2.0  taktgenaue Schleifenpunkte per Beat-Tracking (§23)
```

## 3. Datenfluss

```
Pointer/Tastatur ─► input.js ─► { mx, my }
                                   │
loop.js (rAF) ─ Akkumulator, feste 1/60 s ─► stepWorld(world, DT, input)      [src/game]
                                   │  verändert world.*, schreibt world.events
                                   ▼
        fx.consume(events) · audio.consume(events) · haptics.consume(events) · events.clear()
                                   ▼
        renderer.draw(world, fx) · ui.hud.update(world)          (einmal pro rAF-Frame)
                                   ▼
world.state wechselt: 'levelup' | 'portal' | 'dead' | 'extracted'
   └► main.js zeigt den passenden Screen ─► Callback ─► applyChoice() / chooseExtraction() / abandonRun() / …
Run-Ende ─► sofort (commitRun, auch aus hidden/pagehide): getRunSummary(world) ─► applyRunResult(profile, summary)
          ─► storage.save() ─► 1 s Todes-/Extraktions-FX ─► showResults(…, { reward })
          (Stufe 3: im selben Schritt Missionen, Daily, Sammelbuch, Pass, Erfolge, Interstitial-Zähler,
           Notizen; ein Tod mit Werbe-Wiederbelebungsangebot wird erst nach der Entscheidung gebucht, §14.8)
```

- Events werden über alle Sim-Schritte eines Frames gesammelt und **einmal pro Frame**
  konsumiert und geleert. Jeder Verbraucher (Ansagen je Event, `fx.consume`, ab Stufe 4 `audio`/`haptics`)
  läuft in einem eigenen `try/catch`, `events.clear()` läuft immer: ein werfender Handler kostet nur seine
  eigene Wirkung, nie den Run. Headless-Tests leeren nach jedem Schritt.
- Hit-Stop, Zeitlupe und Screenshake entscheidet die Präsentation (fx/main) anhand der Events
  über `loop.hitStop(s)` bzw. `loop.timeScale`. Die Simulation kennt keine Echtzeit.
- Pausiert die Sim (Level-up, Pause-Menü, App im Hintergrund), läuft der Render-Loop weiter.
  Deckt ein Screen (Level-up, Pause, Ergebnis) das Bild länger als 1,5 s ab, behält der Canvas
  sein letztes Bild, bis der Screen schließt oder neue Events kommen.

## 4. Core-Module (vorhanden – nicht umschreiben, höchstens erweitern)

| Modul | API |
|---|---|
| `core/pool.js` | `new Pool(capacity, factory)` → `.spawn()` (Objekt mit `alive=true`, neuer `id`, oder `null` wenn voll; **alle anderen Felder setzt der Aufrufer**), `.sweep()` einmal pro Schritt, `.clear()`, `.items`, `.count`, `.full`; `isLive(obj, id)` für langlebige Referenzen (z. B. Zielsuche). Iteration: `for (i < pool.count) { o = items[i]; if (!o.alive) continue; … }` |
| `core/rng.js` | `new RNG(seed)` → `.next()` [0,1), `.range(a,b)`, `.int(a,b)` inkl., `.chance(p)`, `.sign()`, `.angle()`, `.pick(arr)`, `.weighted({key: w} \| [[key, w]])`, `.shuffle(arr)`, `.fork(label)`; `hashString(str)` |
| `core/math.js` | `TAU, clamp, lerp, invLerp, dist2, dist, len, approach, wrapAngle, angleLerp, damp, easeOutCubic, easeInCubic, easeInOutSine, easeOutBack` |
| `core/grid.js` | `new SpatialGrid(cellSize=64, capacity=2048)` → `.clear()`, `.insert(obj{x,y,r})`, `.query(x, y, r, out)` (Kandidaten, Aufrufer prüft Distanz), `.queryInto(x, y, r, out) → n` (allokationsfrei: schreibt `out[0..n)`, kürzt `out` nie – **in heißen Schleifen verwenden**; `query()` leert per `length = 0`, wodurch V8 den Speicher verwirft und jeder Aufruf neu alloziert), `.nearest(x, y, maxDist, filter?)` |
| `core/events.js` | `new EventQueue(cap)` → `.emit(type, x, y, v, a, b, ref)`, `.items`, `.count`, `.clear()` |
| `core/lifecycle.js` (2.0) | `createLifecycle({ onHold, onRelease, onExpire, onHide, onShow, onPageGone, isHidden?, now?, wall?, graceMs? })` → `.set(kind, value, why)` (`visible` / `focused` / `native`), `.touch()`, `.update()` (jeder Frame), `.pageGone()`, `.note(ev, detail)`, `.log`, `.state` (`active` / `inactive` / `hidden`), `.holding`; `bindLifecycle(life, window, document)` → `unbind()` – §17 |
| `game/hazards.js` (2.0) | `createHazardPool()`, `spawnStrike / spawnTrail / spawnBeam / spawnEye`, `updateHazards(world, dt)`, `clearHazards(world)`, `createStorm()`, `updateStorm(world, dt)`, `segDist2`; Arten `HZ_STRIKE 1`, `HZ_TRAIL 2`, `HZ_BEAM 3`, `HZ_EYE 4` – §18 |
| `core/timers.js` (2.0) | `setTimer(fn, ms)`, `setEvery(fn, ms)`, `clearTimer(id)` statt `setTimeout`/`setInterval`/`clear…` in UI, Diensten und Speicher; `pumpTimers()` einmal pro Frame; `timerStats` `{ rescued, stalled, stalls }`, `onTimerStall(fn)`, `robustTimers` (DOM-Namen, für `timers`-Optionen), `createTimers(env)` (Tests) – §17 |

## 5. Simulations-Vertrag (`src/game`)

### 5.1 Öffentliche API – `src/game/index.js`

```js
createWorld(opts?) → World
  // opts: { seed = 'dev' (string|number), runId = null (eindeutige Run-ID, main.js), characterId = 'vex',
  //         zoneIndex = 0, heat = 0, meta = null (MetaBonuses), view = { w: 400, h: 720 }, daily = false,
  //         skin = null ({ color, trail } – nur Optik, Stufe 3) }
  // daily: true erzwingt heat 0 und meta null (egal was übergeben wird) und zielt im festen
  // CONFIG.targeting.dailyView statt in world.view (gleicher Seed + gleiche Eingaben ⇒ gleicher Run auf
  // jedem Bildschirm, §14.3)
stepWorld(world, dt, input)        // dt = 1/60; input = { mx, my }, Länge ≤ 1. No-op außer state === 'playing'
applyChoice(world, index) → Card|null   // nur in state 'levelup' (Level-up- ODER Truhen-Angebot, world.choiceSource);
                                        // nächstes offenes Angebot oder zurück zu 'playing'
rerollChoices(world) → boolean          // verbraucht world.rerolls; false (nichts verbraucht), wenn keiner übrig
                                        // ist oder kein anderes Angebot möglich ist; teilt neue Karten vor alten aus
canReroll(world) → boolean              // Reroll übrig UND Angebot änderbar – nur dann zeigt die UI „NEU MISCHEN“
grantRerolls(world, n = 1) → n          // Stufe 3, Rewarded-Reroll: gewährt 0..n (höchstens CONFIG.ads.rerollsPerRun je
                                        // Run, world.adRerolls zählt mit; in der Daily immer 0)
canAdReroll(world) → boolean            // 'levelup', kein Reroll übrig, ein Werbe-Reroll übrig, Angebot änderbar
adRerollsLeft(world) → n                // übrige Werbe-Rerolls dieses Runs (Daily: 0)
revivePlayer(world, hpFraction = 0.5)   // 'dead' → 'playing', Gegner in der Nähe zurückstoßen, i-Frames;
                                        // verweigert (false) bei aufgegebenen Runs (kennt die Daily nicht:
                                        // main.js bietet dort keine Werbe-Wiederbelebung an)
chooseExtraction(world, extract) → boolean  // nur in state 'portal' (true = Entscheidung angewendet):
                                        // true → 'extracted' (Event extract, portalClose a=2);
                                        // false → portalClose a=1, 'playing', i-Frames, Rückstoß
abandonRun(world) → boolean             // 'playing' | 'levelup' | 'portal' → 'dead' (Event death, nie Auto-Revive)
isWeaponUnlocked(world, id) → boolean   // Arsenal-Waffen (CONFIG.weapons[id].unlock) nur mit meta.weapons
getRunSummary(world) → RunSummary
xpForLevel(level) → XP für level → level + 1
// zusätzlich re-exportiert: botInput, botChoose, botPortal (bot.js) und `cheats` (Namespace von cheats.js)
```

- `opts.meta` = MetaBonuses aus `meta/shop.computeMetaBonuses`: `{ add: { stat: n }, pct: { stat: n },
  rerolls, revives, retention, weapons: [id] }`. `add/pct` im Format von Charakteren und Passiven
  (`final = (base + Σadd) × (1 + Σpct)`); `rerolls` zusätzlich zu `CONFIG.run.freeRerolls`; `revives` =
  automatische Wiederbelebungen (Phönix); `retention` = Bonus-Anteil bei Tod
  (`world.retention = min(run.retentionMax, run.deathRetention + retention)`); `weapons` = gekaufte
  Arsenal-Waffen (nur sie kommen als Karte).
- Tod hat Vorrang vor Portal-Entscheidung, Truhe und Level-up im selben Schritt; offene Level-ups öffnen
  sich im ersten Schritt nach `revivePlayer()`. Truhen haben Vorrang vor offenen Level-ups.
- Eine Extraktion setzt `state = 'extracted'`; `getRunSummary` liefert dann `outcome: 'extracted'` mit
  `retention: 1`. Die Sim kennt kein Profil: Heat-Änderungen und Gutschriften macht `meta/progression`.

`src/game/bot.js`: `botInput(world, out) → out` (setzt `out.mx/out.my`, weicht Gegnern und
Boss-Telegraphen aus, sammelt XP, hält Bosse im Bild, fliegt in ein Portal, durch das er extrahieren will),
`botChoose(world) → index` und `botPortal(world) → boolean` (nur die Entscheidung – der Aufrufer wendet sie
mit `chooseExtraction` an). Politik: `world.bot.extractAt` / `extractFinal` (Tests), sonst
`CONFIG.bot.extractAt` (Portal 3) bzw. immer beim finalen Portal. Genutzt von Tests und `?bot=1`.

`src/game/cheats.js`: `toggleGod(world) → bool`, `levelUp(world, n=1)`, `addCredits(world, n)`,
`skipTime(world, s)` (nur Schwierigkeit; übersprungene Regie-Events, Portale und Boss-Termine entfallen),
`killAll(world)` (mit Beute, ohne Teilen), `spawn(world, type, n=1, elite=false)`,
`maxWeapons(world, evolve=false)` (nur freigeschaltete Waffen), `evolveAll(world)` (ergänzt fehlende
Evo-Passive), `heal(world)`, `openPortal(world)` (normales Portal in der Portal-Box um den Spieler, ersetzt ein offenes),
`spawnBoss(world, 'mini' | 'zone')`, `giveChest(world)` (Truhe auf dem Spieler).

### 5.2 World

```js
world = {
  seed, runId, rng, rngSpawn, rngCards, rngLoot, rngAI, rngEvents, rngBoss,   // getrennte Ströme (rng.fork), siehe unten
  time: 0, tick: 0,                          // Sim-Zeit (s), läuft nur in 'playing'
  state: 'playing',                          // 'playing' | 'levelup' | 'portal' | 'dead' | 'extracted'
  view: { w, h },                            // sichtbarer Ausschnitt in Welteinheiten; main.js setzt ihn bei Resize
  zoneIndex, zone,                           // zone = CONFIG.zones[zoneIndex]
  heat: 0, daily: false,
  player,                                    // §5.3
  enemies, bullets, enemyBullets, pickups,   // Pools (§5.3)
  grid,                                      // SpatialGrid der Gegner, jeden Schritt neu aufgebaut
  weapons: [WeaponInstance], passives: { [id]: level }, stats,   // §5.5
  level: 1, xp: 0, xpToNext, pendingLevelUps: 0,
  levelChoices: [Card], rerolls,             // rerolls = CONFIG.run.freeRerolls + meta.rerolls
  adRerolls: 0,                              // per Werbung erhaltene Rerolls (Stufe 3, grantRerolls)
  choiceSource: 'level',                     // 'level' | 'chest' – Herkunft des offenen Angebots (UI: Titel „TRUHE“)
  kills: 0, credits: 0,                      // credits = im Run gesammelt (vor Todesabzug)
  combo: { count: 0, timer: 0, best: 0 },    // Treffer am Spieler setzen count zurück (CONFIG.combo.breakOnHurt)
  damageDealt: 0, damageTaken: 0, enemyKills: { [type]: n }, evolutions: [], revives: 0,
  damageOutput: 0,                           // 2.0 QA: jeder Treffer voll, mit Overkill (damageDealt endet bei den übrigen HP)
  retention,                                 // Credit-Anteil bei Tod in diesem Run (0,3 + Meta-Bonus, max. 0,5)
  autoRevives, abandoned: false,             // übrige Phönix-Wiederbelebungen; Run aufgegeben
  // Extraktion (extraction.js)
  portal: null,                              // null | { x, y, r, life (s übrig), maxLife, final, charge (0..1), index, id }
                                             //   index = laufende Nummer (portalsOpened: 1, 2, …; übersprungene Termine zählen nicht)
  portalsOpened: 0, portalsDeclined: 0, extractedAt: null,   // extractedAt = Sim-Zeit (s) der Extraktion
  nextPortalAt,                              // nächster Termin (überspringt 5:00 – zwischen 4:00 und 6:00 zeigt es auf 6:00)
  // Bosse (bosses.js) und Truhen
  boss: null,                                // der Boss in der Leiste (Gegner-Objekt) oder null
  bossBar: null,                             // null | { name, title, kind (1 Mini | 2 Zone), hp, maxHp, phase (0..2), color, accent }
                                             //   EIN wiederverwendetes Objekt (Werte vergleichen, nicht die Identität)
  nextMiniBossAt, zoneBossDone: false,       // nächster JÄGER (s); Zonen-Boss besiegt
  miniBossKills: 0, bossKilled: false, pendingChests: 0, chestsOpened: 0,
  events,                                    // EventQueue
  debug: { god: false },
  // intern (lesen erlaubt, nicht schreiben): characterId, character (CONFIG-Eintrag), meta,
  //   mods { hp, damage, speed, spawn, spawnMax, credits, bossHp, xp } (Zone × Heat; xp = zone.xpMul),
  //   director (Spawner-Zustand),
  //   bossState (Boss-Slots, Zeitplan), bot (Autoplay-Scratch + Politik), mergeT
}
```

Zufallsströme (Daily-Seed: welche Gegner wann kommen, hängt nicht von den Eingaben ab):
`rngSpawn` nur Regie-Gruppen, 6 Ziehungen pro Gruppe; `rngEvents` Skript-Events, Portal- und
Boss-Spawn-Positionen (feste Ziehungen pro Termin, auch wenn ein Portal übersprungen wird); `rngBoss`
Angriffs-Details der Bosse (spielabhängig); `rngAI` Gegner-KI, Teilung, Rudel-Streuung, Cheats;
`rngCards` Level-up- und Truhen-Karten; `rngLoot` Beute; `rng` Crits. Eine vom Lebend-Limit verzögerte
Gruppe nutzt Mix/Elite-Chance ihres Spawn-Zeitpunkts. **Fester Sim-Rahmen:** Spawn-Ring, Recycling,
Schützen-Orbit und Portal-Box nutzen `CONFIG.view.simWidth × simHeight` (400 × 900). Angriffe von
Schützen, Sprintern und Bossen starten (und Bosse teleportieren) nur im Angriffs-Rahmen `simWidth ×
[−safeUp, +safeDown]` (400 × [−180, +300]) um den Spieler – asymmetrisch, weil oben der HUD mit Boss-Leiste
≈ 173 Einheiten eines 360 × 640-Handys verdeckt; `safeHeight` (400 × 710) nutzt nur die Boss-Leine. Ein Seed
spielt auf jedem Seitenverhältnis gleich. Nur das Auto-Zielen liest `world.view` (in der Daily den festen
`CONFIG.targeting.dailyView` 400 × 710).

Update-Reihenfolge in `stepWorld`: Zeit → Spieler (Bewegung, Regeneration, i-Frames) →
Spawner → Grid neu aufbauen → Gegner (KI, Separation, Kontaktschaden) → Waffen →
Spieler-Projektile (Treffer via Grid) → Gegner-Projektile → Pickups (Magnet, Einsammeln) →
Bosse (Zeitplan, KI, Muster, Phasen, Leiste) → Extraktion (Zeitplan, Lebenszeit, Ladung) → Combo-Timer →
`sweep()` aller Pools → Tod-Check (Auto-Revive oder `state = 'dead'`) → nur ohne Tod: Portal-Check
(volle Ladung → `state = 'portal'`) → sonst Truhen-Check (`'levelup'`, `choiceSource 'chest'`) →
sonst Level-up-Check (`'levelup'`, `choiceSource 'level'`).

### 5.3 Entities (Felder, die der Renderer liest, sind **fett**)

- **Player:** **`x, y, r`**, `vx, vy`, **`hp, maxHp`**, **`iframes`** (s), **`facing`** (rad),
  **`moving`**, `characterId`, **`color`** (Schiff: Charakter- oder Skin-Farbe), **`trailColor`** (Spur und
  Triebwerk; Standard = `color`, Stufe 3), `alive`, **`shield`** (s, Nova-Bastion-Schild; gibt auch i-Frames).
- **Enemy** (Pool `enemies`): **`type, x, y, r, color, shape`**, `vx, vy`, **`hp, maxHp`**,
  `speed, damage, xp`, **`flash`** (Treffer-Blitz in s, zählt runter), **`spawnT`** (s seit Spawn,
  für Einblend-Animation), **`angle`** (Rotation), **`tele, teleAngle, teleLen`** (Angriffs-Warnung,
  `tele` 0..1, 0 = keine), **`elite`** (bool), **`boss`** (0 normal, 1 Mini-Boss, 2 Zonen-Boss),
  sowie KI-Felder nach Bedarf (`ai, t`, Knockback, Waffen-Treffer-Cooldowns, `stunT` …).
  Shapes: `'tri' | 'square' | 'arrow' | 'hex' | 'diamond' | 'star' | 'boss'`.
  Telegraphen: `tele > 0` mit `teleLen ≥ 100` = Sprinter-Bahn entlang `teleAngle` (Renderer zeigt
  Korridor + Linie + Pfeil), `teleLen` 46 = Zielanzeige des Schützen (nur Linie + Pfeil).
  Zusätzlich **`teleKind`** (`''` = Regel oben): `'lane'` = Boss-Sprint (`teleAngle`, `teleLen` =
  Sprintlänge), `'aim'` = Zielschuss (`teleLen` 90), `'ring'` = Rundum-Salve (Ring um den Boss wächst mit
  `tele`, `teleLen` = Radius-Hinweis: r + 40, bei Beschwörungen r + 28), `'teleport'` = Zielmarke bei
  **`teleX, teleY`**. `vx, vy` = eigene Bewegung ohne Rückstoß (Renderer extrapoliert damit).
  **Bosse** sind Gegner im selben Pool: `boss` 1/2, `type` `'hunter' | 'boss1' | 'boss2' | 'boss3'`,
  `shape` `'star'` (JÄGER) / `'boss'`, **`accent`**, **`phase`** (Boss-Phase 0..2), **`enraged`**;
  Beschwörungen tragen `summon: true`. Bosse sind immun gegen Stun, Verlangsamung und den
  Singularität-Sog, holen außerhalb des Bildes mindestens mit Spielertempo auf (`bosses.leash`) und
  werden nie recycelt; höchstens 4 gleichzeitig.
- **Spieler-Projektil** (Pool `bullets`): **`x, y, vx, vy, r, color, shape, life, maxLife`**,
  `dmg, pierce`, `hitIds`/Treffer-Gedächtnis nach Bedarf. Shapes: `'bolt'` (Plasma, Plasma-Sturm) |
  `'orb'` (reserviert) | `'needle'` (Orbital-Halo) | **`'mine'`** (Minenleger: `vx = vy = 0`, **`armed`**,
  **`life, maxLife, color`**, `r` 7, **`evolved`**, **`pullR`** (Singularität-Sog), intern `radius, trigger,
  pull, fuse`). Railgun-Strahlen sind sofort und existieren nur als Event `beam`.
- **Gegner-Projektil** (Pool `enemyBullets`): **`x, y, vx, vy, r, color, life`**, `dmg`; Boss-Geschosse
  zusätzlich `boss` (bool) und `homing` (rad/s, > 0 = zielsuchende Kugel, r 9). Boss-Geschosse haben
  r 5,5–9 und die normale Gegner-Geschossfarbe; höchstens `bosses.bulletBudget` gleichzeitig.
- **Pickup** (Pool `pickups`): **`kind`** (`'xp' | 'credit' | 'heal' | 'magnet' | 'chest'`),
  **`x, y, r, tier`** (XP-Kristall 0/1/2; Credit-Cache der Bosse = `'credit'` mit `tier` 1, r 11),
  **`t`** (Alter in s), `value` (Truhe: Bonus-Credits, r 13), `vx, vy`, `magnetized`.
- **WeaponInstance:** **`id, level, evolved`**, **`color`** (wechselt bei Evolution auf die
  Evolutionsfarbe), `kind` (`'bolt' | 'orbit' | 'chain' | 'pulse' | 'beam' | 'mine'`), `damage` (Gesamtschaden im Run),
  `p` (aktuelle Parameter), `cd` …; Drohnen zusätzlich **`orbs: [{ x, y, r }]`** (Weltpositionen, jeden
  Schritt von der Sim aktualisiert, der Renderer zeichnet sie; internes Feld `rad`).
- **Auto-Zielen:** Plasma, der erste Blitzketten-Treffer und die Halo-Nadeln wählen nur Gegner im
  sichtbaren Ausschnitt (`world.view` um den Spieler, um `CONFIG.targeting.viewInset` verkleinert) –
  Gegner werden nicht jenseits des Bildschirmrands abgeschossen, bevor man sie sieht (Durchschlag
  und Kettensprünge dürfen weiter reichen). Umgekehrt kreisen Schützen im Hochformat-Ausschnitt und
  feuern nur aus der Auto-Ziel-Box. Bosse zählen bei der Zielwahl (Plasma, Railgun, erster
  Kettentreffer) nur mit `CONFIG.targeting.bossBias` (0,3) ihrer Entfernung – die Waffen arbeiten sichtbar
  am Boss, Kanonenfutter direkt daneben gewinnt trotzdem.

Pool-Kapazitäten (Richtwerte, in `CONFIG.limits`): Gegner 500, Spieler-Projektile 600,
Gegner-Projektile 300, Pickups 600 (darüber werden XP-Kristalle zusammengelegt).

### 5.4 Events (`world.events.emit(type, x, y, v, a, b, ref)`)

| type | x, y | v | a | ref |
|---|---|---|---|---|
| `hit` | Trefferpunkt | Schaden (ungerundet, mind. 1; die Schadenszahl rundet beim Zeichnen) | 1 = Crit | Gegnerfarbe |
| `kill` | Gegner | Radius | Flags: 1 Elite, 2 Mini-Boss, 4 Zonen-Boss | Gegnerfarbe |
| `hurt` | Spieler | Schaden | – | – |
| `xp` | Pickup | Menge (ohne xpGain) | Kristall-Stufe 0/1/2 | – |
| `credit` | Pickup | Menge | Stufe (1 = Credit-Cache) | – |
| `heal` | Pickup | Menge | – | – |
| `magnet` | Pickup | – | – | – |
| `levelup` | Spieler | neues Level | – | – |
| `fire` | Mündung | – | – | Waffen-ID (für Sound, gedrosselt) |
| `chain` | Start | – | 1 = evolviert | Punkte-Array `[x0, y0, x1, y1, …]` (gepoolt, Ring aus 96: im selben Frame lesen, keine Referenz behalten) |
| `wave` | Zentrum | Radius | 1 = evolviert | – |
| `enemyFire` | Gegner | – | – | – |
| `evolve` | Spieler | – | – | Waffen-ID |
| `death` | Spieler | – | – | – |
| `revive` | Spieler | – | 1 = automatisch (Phönix) | – |
| `portalOpen` | Portal | Lebenszeit (s) | 1 = final | – |
| `portalWarn` | Portal | – | – | – (einmal, `portal.warnAt` s vor dem Schließen) |
| `portalEnter` | Portal | – | 1 = final | – (Ladung voll, die Entscheidung öffnet) |
| `portalClose` | Portal | – | 0 abgelaufen, 1 abgelehnt, 2 extrahiert | – |
| `extract` | Spieler | Run-Credits | – | – |
| `spawnBoss` | Boss | maxHp | 1 Mini / 2 Zone | Name (String) |
| `bossPhase` | Boss | neue Phase (1, 2) | 1 / 2 (Art) | – |
| `chest` | Truhe | Bonus-Credits | – | – (eingesammelt) |
| `beam` | Spieler | Länge | 1 = evolviert | Breite in Welteinheiten (schon × Fläche); `b` = Winkel (rad) |
| `mine` | Mine | – | 1 = evolviert | – (gelegt) |
| `blast` | Zentrum | Radius | 1 = evolviert | – |

Die Sim sendet kein `heat`-Event: Heat ändert nur `meta/progression` nach dem Run.

### 5.5 Stats (abgeleitet in `world.stats`, neu berechnet bei jeder Build-Änderung)

`maxHp` (Basis 100) · `armor` (flach pro Treffer, min. 1 Schaden) · `regen` (HP/s) ·
`moveSpeed` (Einheiten/s) · `magnet` (Pickup-Radius) · `damage` (×) · `cooldown` (×, < 1 = schneller) ·
`area` (×) · `projSpeed` (×) · `duration` (×) · `amount` (+Projektile/Drohnen) · `crit` (0..1) ·
`critMult` (Basis 2) · `xpGain` (×) · `creditGain` (×) · `luck` (×) · `knockback` (×).
Quelle: Charakter-Basis ⊕ Meta-Boni (Stufe 2) ⊕ Passive. Grenzen `CONFIG.stats.min` / `max`; `cooldown` mindestens
0,30 (2.0, vorher 0,35): Der stärkste Bau – KRAIT −15 %, Kühlsystem 5, Übertakter 5 = −70 % – erreicht sie genau,
keine gekaufte oder gewählte Stufe verpufft (`tests/shop-honesty.test.mjs`). Seit 2.0.1 (Entscheidung 03.12.2026, `tests/upgrade-value.test.mjs`): Eine Waffe nimmt den Rest ihres 60-Hz-Frames
in die nächste Wartezeit mit (`weapons.js` `nextWait`) – im Mittel wartet sie genau, was der Wert sagt, statt auf
ganze Frames aufzurunden (vorher bekamen schnelle Waffen nur einen Teil jeder Kühlsystem-Stufe, z. B. +38,5 % statt
+44,4 % Schüsse über fünf Stufen). Die Drohnen kreisen mit der Abklingzeit schneller (eine Drohne rammt einen Gegner
einmal je Vorbeiflug) und warten je Gegner `hitCd` × Abklingzeit – vorher half das Kühlsystem NOVAs Startwaffe gar nicht.

### 5.6 IDs

- Waffen: `plasma` (Plasma-Bolzen), `drones` (Drohnen-Orbit), `chain` (Blitzkette), `wave` (Schockwelle);
  Arsenal (Stufe 2, im Shop gekauft): `railgun` (Railgun, `kind 'beam'`, 1.500 Credits), `mines`
  (Minenleger, `kind 'mine'`, 3.000 Credits).
- Evolutionen (Waffe Stufe 5 + Passiv besessen): `plasmaStorm` ← plasma + `overclock`,
  `droneHalo` ← drones + `lens`, `stormNet` ← chain + `sensor`, `novaBastion` ← wave + `plating`,
  `ionLance` (Ionen-Lanze, betäubt) ← railgun + `cell`, `singularity` (Singularität, Sog) ← mines + `magnet`.
- Passive: `servo` (Tempo), `overclock` (Feuerrate), `lens` (Reichweite/Fläche), `magnet` (Magnet),
  `plating` (Panzerung), `sensor` (Crit), `cell` (Schaden), `nanobots` (Regeneration).
- Gegner: `glitch` (Schwärmer), `brute` (Koloss, Tank), `dasher` (Sprinter, Anlauf + Sprint),
  `shooter` (Schütze, Fernkampf), `splitter` (Teiler, zerfällt); Mini-Boss `hunter` (JÄGER),
  Zonen-Bosse `boss1` (OVERSEER), `boss2` (SANDWURM), `boss3` (VOID-HERZ).
- Charaktere: `vex` (frei), `nova` (1.500), `krait` (4.000). Zonen: Index 0..2 (NEON-DISTRIKT,
  SYNTH-WÜSTE, VOID-KERN).
- Shop-Upgrades (`CONFIG.shop.upgrades`, 16): `hp, damage, speed, cooldown, magnet, armor, regen, crit,
  area, xp, credits, luck, retention` (Notfall-Tresor), `reroll` (Neu mischen), `revive` (Phönix-Protokoll),
  `mining` (Mining-Rig, Stufe 3: nur der Mining-Bot).
- Stufe 3: Skins `default, starter, synth, toxic, ice, gold, inferno, void, prism, veteran, sunset, matrix,
  aurora, cobalt, volt, holo`; Produkte `noads, starter, pass`; Werbe-Platzierungen `revive, double, reroll`;
  26 Erfolge und 13 Missionen (IDs in `CONFIG.achievements` / `CONFIG.missions.pool`).

### 5.7 Level-up-Karte (Card)

```js
{ kind: 'weapon' | 'upgrade' | 'passive' | 'evolution' | 'heal' | 'credits',
  id,              // Waffen-/Passiv-/Evolutions-ID
  level, maxLevel, // level = Stufe NACH der Wahl (1 = neu)
  name, desc,      // deutsch; desc beschreibt genau diese Stufe ("+1 Projektil, +15 % Schaden")
  icon,            // Schlüssel für ui/icons.js (= id; 'heal' | 'credits' für Füllkarten)
  color,           // Hex-Farbe
  rarity,          // 'common' | 'rare' | 'epic' | 'legendary' (Evolution)
  weaponId?,       // nur Evolution: Basiswaffe (level = maxLevel = 5)
  value?,          // nur 'credits': gutgeschriebene Credits
  steps? }         // nur Truhen-Karten: Stufen auf einmal (1 oder 2); level = Stufe NACH der Wahl
```

Füllkarten (`heal`, `credits`) haben `level = maxLevel = 0`. Ist der Build komplett, werden nur
diese zwei Karten angeboten – der Level-up-Screen kommt mit jeder Anzahl (1–9) zurecht. Eine
mögliche Evolution ist immer unter den Karten. **Truhen-Karten** (`choiceSource 'chest'`): bevorzugt
eigene Waffen/Passive (`chest.ownedWeight`), je +`chest.levels` (2) Stufen auf einmal (`steps`), eine
Seltenheitsstufe höher; `desc` fasst die Stufen zusammen (unterscheiden sich die Stufen-Texte nur in den
Zahlen, werden diese addiert – „+50 % Sammelradius.“ –, sonst werden die Texte der Reihe nach verbunden; den
Sprung zeigt die Stufen-Zeile „Stufe 1 → 3“); neue Waffen/Passive können auf Stufe 2 starten;
Credits-Füllkarte × `chest.creditsMul`.

### 5.8 RunSummary

```js
{ outcome: 'dead' | 'extracted', time, kills, level, credits, creditsKept, retention, heat,
  bestCombo, damageDealt, zoneIndex, characterId, seed, daily,
  damageOutput, damageMult,       // 2.0 QA: Gesamtschaden mit Overkill (Ergebnis-Kachel „Schaden“) und
                                  //   stats.damage am Ende (2 Nachkommastellen: Runner, Upgrades, Kernboost, Passive)
  weapons: [{ id, level, evolved, damage }], passives: { id: level }, evolutions: [id],
  enemyKills: { type: n },        // inkl. hunter, boss1..boss3
  miniBossKills, bossKilled,      // echt (Stufe 2)
  runId, extractedAt,             // extractedAt: Sim-Zeit (s) oder null
  portalsOpened, portalsDeclined, chestsOpened,
  zoneCleared,                    // = bossKilled (Zonen-Boss besiegt, zählt auch bei späterem Tod)
  revivesUsed,                    // manuelle + automatische Wiederbelebungen
  abandoned,                      // „RUN AUFGEBEN“
  deathContext }                  // Stufe 3, nur bei outcome 'dead' (sonst null):
                                  //   { portalOpen, nextPortalIn (s, 0,1-s-Schritte, null = keins geplant),
                                  //     boss: null | { name, title, kind: 1 | 2, hpFrac 0..1 } }
```

`retention` ist der tatsächliche Anteil (1 bei Extraktion, sonst `world.retention`),
`creditsKept = ⌊credits × retention⌋`. Ein noch laufender Run meldet `outcome: 'dead'`.

## 6. `src/config.js` – Schlüssel, die Render/UI lesen

```js
CONFIG.version            // Spielversion (String, '1.1.2'; package.json gleich halten, dann npm run build:sw)
CONFIG.view.width         // sichtbare Breite in Welteinheiten (Hochformat, 400); view.height 720 = Headless-Standard
CONFIG.view.simWidth|simHeight   // fester Sim-Rahmen 400 × 900 (§5.2)
CONFIG.view.safeUp|safeDown      // Angriffs-Rahmen: 180 über, 300 unter dem Spieler; safeHeight 710 nur Boss-Leine
CONFIG.colors             // { bg, text, textDim, player, xp: [c0, c1, c2], credit, heal, magnet, danger, gold,
                          //   shield, enemyBullet, elite, rarity: { common, rare, epic, legendary } }
CONFIG.zones[i]           // { id, name, palette: { bg, grid, accent, accent2 }, mix, hpMul, damageMul, xpMul,
                          //   bossHpMul, creditMul, boss (CONFIG.bosses-Schlüssel), music (Stufe 4) }
CONFIG.weapons[id]        // { name, desc, color, icon, kind, maxLevel, base, levels: [{ add?, desc }],
                          //   evolution: { id, name, desc, color, icon, requires, add }, unlock? (Arsenal-Preis) }
CONFIG.evolutions[evoId]  // abgeleitet: Evolutions-Eintrag + `weapon` (Basis-Waffen-ID)
CONFIG.passives[id]       // { name, desc, color, icon, maxLevel, levels: [{ add?/pct?, desc }] }
CONFIG.enemies[type]      // { name, desc, color, shape, radius, … (Splitter: childType, childRadius) }
CONFIG.elite              // { radiusMul, … } (Renderer baut Elite-Sprites vorab)
CONFIG.characters[id]     // { name, title, desc, color, startWeapon, cost, mods }
CONFIG.run                // { freeRerolls, deathRetention 0.3, retentionMax 0.5, weaponSlots, passiveSlots, … }
CONFIG.heat               // { max 10, extract +1, death −1, spawnRate, hp, speed, damage, credits } (Wirkung je Stufe)
CONFIG.portal             // { firstAt 60, interval 60, life 20, finalLife 30, radius, box { x, up, down }, minDist,
                          //   landscapeBox { x, up, down } (2.0 Querformat, §28), channel 0.5, chargeDecay,
                          //   warnAt 5, resumeIframes, pushRadius, pushSpeed }
CONFIG.bosses             // Zeitplan miniFirstAt 120 / miniEvery 120 / zoneAt 300, Regie-Dämpfung, enrage, phaseRate,
                          //   phaseCount, bulletBudget, summonCap, leash …; je Boss (hunter, boss1..3): { name, title,
                          //   desc, color, accent, shape, radius, hp, hpRepeat?, dmgRepeat?, speed, damage, credits,
                          //   chestCredits, heal, spin, keepDist?, phases: [hp-Anteile], patterns: [{ kind, … }] }
CONFIG.chest              // { levels 2, ownedWeight, newWeight, creditsMul } (Truhen-Angebot)
CONFIG.pickups            // … + chestRadius, cacheRadius, creditPace [[s, Faktor]] (Credit-Kurve über die Run-Zeit)
CONFIG.shop.upgrades[id]  // { name, desc, icon, color, maxLevel, cost: [Preis je Stufe], mods? | effect? }
                          //   effect: { rerolls | revives | retention | mining } je Stufe (mining: nur Mining-Bot, nie im Run)
CONFIG.shop.overclock     // Stufe 4: Kernboost (bis 1.0 „Übertakten“) { name, desc, icon 'turbo', color, baseCost 20000,
                          //   growth 1.15, maxLevel 25 (2.0, vorher 100), mods { pct { damage 0.02 } } } – frei, wenn alle Upgrades auf Max sind (§15.6)
CONFIG.bot                // Bot-Tuning; extractAt 3 (?bot=1), portalWeight …, bossThreat, bossEngage …
CONFIG.combo.window       // Sekunden bis die Combo verfällt (HUD: Balken = timer / window)
CONFIG.targeting.viewInset// Auto-Zielen nur im sichtbaren Ausschnitt, um so viele Einheiten verkleinert (null = aus)
CONFIG.targeting.bossBias // Bosse zählen bei der Zielwahl mit diesem Anteil ihrer Entfernung (0,3)
CONFIG.targeting.dailyView// fester Auto-Ziel-Ausschnitt der Daily { w: 400, h: 710 } (gleicher Run auf jedem Gerät)
CONFIG.limits             // Pool-Kapazitäten { enemies, bullets, enemyBullets, pickups, events, gridCell }
CONFIG.player.radius      // Spielerradius (Sprite-Vorbau); player.phoenixHp = HP-Anteil nach Auto-Revive
// Stufe 3 (Inhalte und Regeln §14; Meta/Dienste lesen sie, die UI über ui/data.js nur Anzeige-Fallbacks)
CONFIG.daily              // { characters, zones (Rotation je UTC-Tag), reward 150, passXp 80,
                          //   score { kill 2, second 15, level 100, miniBoss 1500, boss 5000, extract 3000 }, boardSize 10, historyDays 14 }
CONFIG.login.rewards      // 7 Felder { credits, passXp? } (kumulativ, ein verpasster Tag setzt nichts zurück)
CONFIG.missions           // { perDay 3, freeSwaps 1, passXp 50, pool: [{ id, text, textPlural?, stat, mode 'sum'|'max',
                          //   n: [Stufen], reward: [Credits je Stufe], format?, minHeat?, minBossKills? }] }
CONFIG.mining             // { capHours 8, rate: [Credits/h je Stufe des Upgrades 'mining' (0..5)] }
CONFIG.pass               // { epoch '2026-11-02' (UTC), seasonDays 28, tiers 30, xpPerTier 350,
                          //   runXp { perMinute, perKill, extract, miniBoss, boss }, free: [30], premium: [30] (null = leer),
                          //   themes: [{ name, skins: [7 Skin-IDs] }] (Stufe 4: Saison s → Thema (s − 1) % 6, §15.6) }
CONFIG.cosmetics          // { duplicateCredits 300, skins: { id: { name, desc, color, trail, source, cost? } } }
CONFIG.achievements       // [{ id, name, desc, stat, n, reward { credits, skin? } }] (27 – Stufe 4: „Volle Kraft“, stat 'overclock')
CONFIG.products           // { noads, starter (grants, offerAfterRuns 3), pass (type 'season') }: name, desc, price, type
CONFIG.ads                // { interstitialEvery 3, interstitialMinRuns 3, reviveSeconds 5, rerollsPerRun 2,
                          //   mockSeconds { rewarded 5, interstitial 3 } }
CONFIG.legal              // Stufe 4: { privacyUrl, imprintUrl } – https-Adressen der Rechtstexte für die Einstellungen
                          //   („Rechtliches“), leer = keine Zeile (§15.5)
```

## 7. Engine & Render (`main.js`, `core/loop.js`, `core/input.js`, `render/*`)

- **Canvas:** füllt `#app`; Backbuffer = CSS-Größe × min(devicePixelRatio, 2). Desktop (feiner
  Zeiger) und Bildschirme ab 4:5: zentrierte Hochformat-Spalte, damit Tests repräsentativ sind;
  Handys im Hochformat volle Breite; Handy quer (coarse, Höhe ≤ 540 px): Hinweis „Bitte ins
  Hochformat drehen“ (`.rotate-hint`) + Auto-Pause. Skalierung: `scale = cssWidth /
  CONFIG.view.width`; `world.view` = sichtbarer Ausschnitt in Welteinheiten.
- **Loop:** `requestAnimationFrame`, Akkumulator mit DT = 1/60, max. 5 Schritte pro Frame,
  `paused`, `timeScale`, `hitStop(seconds)`; Stufe 4: `throttle(fps)` (Akku: höchstens `fps` Bildaufrufe pro
  Sekunde über Timer + rAF, `0` = Bildschirmrate; `throttled` = aktuelle Grenze); 2.0: `kick()` – nach jeder
  Unterbrechung genau ein Frame unterwegs, Akkumulator leer, keine Aufholschritte (§17). Verborgen, Fokusverlust
  und Handy quer regelt der Lebenszyklus (§17).
- **Input:** Pointer-Events nur auf dem Canvas (`touch-action: none`). Jeder Kontakt lenkt relativ zu
  seinem Aufsetzpunkt (Zentrum; danebenlanden oder ein wandernder Daumen bewegt nichts). Modi `fixed`
  („Fest“, Standard: der gezeichnete Joystick bleibt unten links, Abstand zu den Safe-Area-Rändern über
  `setLayout`, und zeigt die Richtung; lenken lässt sich überall unterhalb des HUD-Streifens (obere 20 %);
  das unsichtbare Zentrum wandert mit, sobald der Finger weiter als den Radius weg ist – Richtungswechsel
  ohne langen Rückweg; seit 1.1 – vorher maß der feste Stick vom Kreismittelpunkt), `float` („Frei“:
  Stick am Aufsetzpunkt, bleibt dort) und `trail` („Folgt“: wie `fixed`, aber der gezeichnete Stick wandert
  mit; hieß vor 1.0 `follow` – gespeichertes `follow` lädt als `fixed`), dazu WASD/Pfeiltasten. Ausgabe
  `{ mx, my }` mit Totzone 10 %, volles Tempo ab 66 % des Radius (~36 px Daumenweg); der Renderer
  zeichnet den Joystick (fest: in Ruhe gedimmt sichtbar, Knopf federt zurück) und dreht den Rumpf
  weich zur Steuerrichtung (20/s); die Kamera folgt direkt (16/s, kurzer Vorlauf – 1.1, vorher 9/s, das
  wirkte rutschig). Weitere Kontakte (bis 5) werden verfolgt und übernehmen nur einen ruhenden Stick,
  sobald sie einen halben Radius ziehen.
- **Render-Ebenen:** Hintergrund (Zonenfarbe, Neon-Raster mit Parallaxe) → Portal (Wirbel, Lebensbogen,
  Ladungsring; final golden; weiches Pulsieren 2 → 6,5 Hz vor dem Schließen) → Pickups (Truhe gold mit
  Lichtsäule, Credit-Cache) → Gegner, darüber Bosse (`accent`, Phase/Enrage sichtbar; Treffer-Blitz als
  Tönung 0,3, bei reduzierter Bewegung 0,15) → Telegraphen (`lane/aim/ring/teleport`) →
  Spieler-Projektile/Minen/Drohnen/Strahlen → Spieler (+ Spur) → FX (additiv `lighter`) → Schadenszahlen →
  **Gegner-Projektile** (oberste Welt-Ebene, Gefahr wird nie verdeckt; nach dem Tod direkt nach den
  Telegraphen, damit die Abdunklung sie deckt) → Off-Screen-Pfeile (Boss, Elite, Truhe, Portal – auch wenn
  der Körper hinter dem oberen HUD liegt) → Vignette (rot pulsierend bei wenig HP) → Joystick. **Menü-Hintergrund** (`renderer.drawMenu`): Zonenhintergrund mit
  langsamer Drift und weichem Licht hinter dem Menü-Schiff, ~30 fps, keine Simulation; nach 8 s ohne Eingabe nur
  noch ~10 Bildaufrufe/s (`loop.throttle`, §15.6). Über dem Canvas liegt `#fade` (Einblenden Menü/Ergebnis → Run,
  nur `opacity`, unter der UI).
- **Neon ohne Kosten:** `sprites.js` erzeugt Glow-Sprites einmalig in Offscreen-Canvases
  (Schlüssel aus Form + Farbe + Größe, neu bei DPR/Skalierungs-Wechsel); gezeichnet wird per
  `drawImage` mit `setTransform`, kein `save/restore` pro Entity.
- **FX** (`fx.js`): eigene Pools für Partikel, Schadenszahlen, Ringe, Blitze; gespeist aus Events;
  Kamera-Trauma-Shake (dosiert); Zufall hier darf `Math.random` sein (rein visuell).
  `prefers-reduced-motion`: Trauma × 0,25, Vollbild-Blitze × 0,35 (folgt der Einstellung live).
- **Vorbau:** `renderer.resize(cssW, cssH, dpr, rebuild?)` baut die Sprites vorab (Gegner inkl. Elite und
  Splitter-Kinder, Gegner-Projektile, Bolzen/Drohnen/Nadeln auch in Evolutionsgröße, Schild-Ring, Pickups,
  Telegraphen, Joystick, Schiffe aller Charaktere, zonenunabhängige Stufe-2-Sprites, beide Vignetten) – neu
  nur bei DPR- oder Breitenwechsel bzw. `rebuild === true` (`contextrestored`); eine reine Höhenänderung
  (Adressleiste) baut nur die Vignetten neu (`sprites.clearVignettes()`). `renderer.reset(world)` baut zu
  jedem Run-Start JÄGER, den Boss der Zone, die Portalfarben der Zone und (Stufe 3, Skins) Schiff, Glow, Ring und
  Spur-Punkte in `player.color`/`player.trailColor` – nach einem Resize neu, nie mitten im Run;
  `renderer.prewarmShip(color, trail)` baut ein im Menü gewähltes Skin-Schiff sofort; `fx.prewarm()` die
  Schadenszahlen-Atlanten und die Effektfarben aller Waffen und Evolutionen (inkl. Railgun-Strahlen); nur
  durch Stats vergrößerte Projektile entstehen beim ersten Auftreten. Boss-Geschosse
  nutzen ein skaliertes Einheits-Sprite, große Ringe halbe Auflösung (Atlas bei DPR 2: 5 Seiten).

Modul-APIs (Stufe 1, so implementiert):

```js
createLoop({ step(dt), frame(realDt, alpha), onError? })
  → { paused, timeScale, alpha, stats: { fps, frameMs, simMs, steps, peakMs }, start(), stop(),
      hitStop(s), running, hitStopLeft,
      throttle(fps), throttled }                               // DT = 1/60, max. 5 Schritte/Frame; Stufe 4: Akku-Grenze
createInput(canvas, { mode = 'fixed', radius = 54, deadzone = 0.1, fullAt = 0.66 })
  → { mx, my, mode, active, joystick: { active, baseX, baseY, knobX, knobY, radius, mode },
      setMode('fixed' | 'float' | 'trail'), setLayout(cssW, cssH, safeLeft, safeBottom), reset(), destroy() }                      // Joystick in CSS-px relativ zum Canvas
createRenderer(canvas, { config })
  → { resize(cssW, cssH, dpr, rebuild?), setSafeArea(top, bottom), reset(world),
      draw(world, fx, joystick | null, alpha, dt), camera, sprites, view, viewW, viewH, pxPerUnit, dpr,
      drawMenu(menuView { palette, shipColor, trailColor?, accent, calm }, dt),   // Menü-Hintergrund (Stufe 2)
      prewarmShip(color, trail?),    // Stufe 3: Sprites eines Skin-Schiffs (Menü-Auswahl) vorab
      setMenuAnchor(x, y, hull),     // CSS-px des Menü-Schiffs; hull = false → nur Licht (die UI zeigt ihr Schiff)
      setReducedMotion(on) }         // ruhigere Menü-Drift, Portal-Warnung bei 2 Hz
createFx({ sprites, camera, config, onHitStop(s), onSlowMo(scale, s), reducedMotion? })
  → { consume(events, world), update(dt), reset(), prewarm(), setReducedMotion(on),
      drawRings/drawBolts/drawBeams/drawParticles/drawNumbers(ctx, view),
      burstAt(x, y, n, color), flashA, flashColor, hurtA, warnA (roter Rand bei Boss-Ankunft), particleCount }
createDebug(root, { loop, cheats, getWorld, getParticles, isBot, onToggleBot, onAddCredits(n) → bool,
                    allowCheats = true,             // Stufe 3: false (Release-Host) = nur FPS/Frame-Anzeige
                    onTimeShift(ms) → text | false, onPassXp(n) → text | false, inRun() → boolean,
                    onCombo(n?) → text | false, onMaxUpgrades() → text | false })   // Stufe 4: Q, V
  → { setEnabled(on), setShowFps(on), setBlocked(on), showError(msg), update(world, dt, uiBlocking), destroy() }
```

**Szenen** `boot → menu | run | results`. Boot: Canvas/Sprites sofort, die Meta-Schicht
(`core/storage.js`, `meta/*.js`) wird parallel per dynamischem `import()` geladen (6 s Zeitlimit; fehlt ein
Modul, startet das Spiel ohne Speichern und ohne Menü statt schwarz zu bleiben; kommt die Meta-Schicht nach
dem Zeitlimit doch noch an, wird sie übernommen: echter Spielstand, der laufende Run wird gutgeschrieben, das
Menü funktioniert danach; der Toast „Speichern nicht möglich“ kommt nur, wenn ein Modul wirklich fehlt) →
`storage.load()` → Profil (Migration auf v2) → Stufe 3: Name `RUNNER-` + 4 Ziffern, falls leer →
`refreshMeta` (Uhr-Schutz, Mining-Start, Saisonwechsel, Missionen des Tages, Erfolge) → Dienste (Werbung,
Käufe, Bestenliste; still `purchases.restore()` bei einem frischen Spielstand, nach einem Laden aus dem Backup
oder mit Fehlern und wenn der Store Werbefrei, das Starterpaket oder den Pass der laufenden Saison besitzt, das
Profil aber nicht – ohne Dialog, ohne Toast). `profile.stats.runs === 0`
(allererster Start) → sofort Run (Zone 1, VEX), sonst Menü; `?bot=1` spielt immer. Stufe 4: vor der ersten Szene
übernimmt eine seit der letzten Sitzung wartende App-Version (`core/pwa.js activateWaitingWorker`, ein Neuladen,
§15.3). Im Menü läuft keine Simulation (`loop.paused`), nur `renderer.drawMenu` (~30 fps, 1,5 s nach
dem Abdecken durch Shop/Einstellungen/Sheets eingefroren; nach 8 s ohne Eingabe ~10 Bildaufrufe/s).

`main.js` pro rAF-Frame im Run: `loop.step` → `stepWorld(world, 1/60, input | botInput)` solange
`state === 'playing'`; dann Ansagen (`evolve` → `ui.showEvolution(…)`, Stufe 4; ohne Banner ein Toast, `spawnBoss` →
`ui.showBossBanner(ref, a, bossBar.title)`, `portalOpen` → Hinweis „Flieg ins Portal – Credits sichern“
bis zum ersten Hineinfliegen, höchstens für 2 Portale, gegenüber dem Portal platziert) →
`fx.consume(events)` → Stufe 4: `audio.consume(events, world)`, `haptics.consume(events)` → `events.clear()` →
Screen-Ablauf → `fx.update` → `renderer.draw` → `ui.hud.update(world)` (Daily: Punkte-Chip ≤ 2×/s) →
`debug.update` → Musik/Ducken/Intensität (`syncAudio`) → Akku-Leerlauf (`updateIdle`). Ablauf: `levelup` → 0,25 s Highlight → Karten (Titel „TRUHE“
bei `choiceSource 'chest'`; `onPick` → `applyChoice`; weitere offene Angebote sofort, sonst zurück ins
Spiel); `portal` → 0,22 s Eintritts-Blitz → „NOCH EINE MINUTE?“ (`portalModel(world, profile)`) →
`chooseExtraction` (WEITERKÄMPFEN: Zeit-Rampe wie nach WEITER); Run-Ende (`dead` | `extracted`) → im selben
Frame `commitRun`: `getRunSummary` → `applyRunResult(profile, summary, { now })` → `storage.save` (einmal je
Run, auch aus `visibilitychange: hidden`/`pagehide` – wer die App während der FX schließt, verliert nichts)
→ `dead`: 1 s Todes-Explosion in Zeitlupe, `extracted`: 1 s Implosion + weißer Blitz → `showResults(summary,
{ reward, notes, explainDeath, onRestart, onMenu, onDouble, doubleAvailable, noAds })`. Stufe 3: ein Tod, der
noch per Werbung wiederbelebt werden kann, wird erst nach der Entscheidung gebucht (Ablauf §14.8).
NOCHMAL = neuer Run mit derselben Auswahl (nach einer Daily: die Daily), MENÜ = Menü (Bot: Neustart nach
2,5 s); nach einem Tod kann vorher das Interstitial kommen (§14.1). Pause → RUN
AUFGEBEN → `abandonRun` (Todes-Ablauf, zählt als Tod); NEUSTART in der Pause verwirft den Run ohne
Ergebnis und ohne Heat-Änderung. Rekorde zeigt der Ergebnis-Screen selbst (Abzeichen aus
`reward.records`); `notes` trägt die Erklärung beim ersten Tod und, wenn das Speichern scheiterte, die Warnung
„Speichern nicht möglich – Fortschritt geht beim Schließen verloren“ (`kind 'warn'`). `world.view` = sichtbarer Ausschnitt bei Zoom 1, bei Resize
in place aktualisiert. Auto-Pause bei `visibilitychange`/`pagehide`, Fokusverlust länger als 1,5 s (§17) und Handy quer,
nur im Spiel; kommt sie während der Level-up-Karten (inkl. 150-ms-Bestätigung), holt main.js sie
beim Zurückkehren nach, außer Fokus/Sichtbarkeit sind zurück. Escape/P toggelt Pause. Nach der
letzten Kartenwahl läuft die Zeit über 0,5 s wieder an (0,1 → 1), nach WEITER über 0,8 s
(0,05 → 1), ebenso nach einer Werbe-Wiederbelebung. „NEU MISCHEN“ bekommt `rerolls` nur, wenn
`canReroll(world)` gilt; sonst „GRATIS NEU MISCHEN ▶“ (`onAdReroll`, `adRerollsLeft`), wenn
`canAdReroll(world)` gilt (nie in der Daily).
Zurück-Geste/-Taste: ein History-Eintrag (`pushState`, nur bei Nutzeraktivierung) fängt das erste
Back ab: im laufenden Run → Pause; in der Pause = WEITER; Ergebnis-Screen → Menü; Menü mit offenem
Shop/Einstellungen/Stufe-3-Sheet → schließt es; Werbe- oder Kauf-Overlay → wie dessen ✕/ABBRECHEN (keine
Belohnung, kein Kauf); Wiederbelebungsangebot → NEIN, DANKE; im blanken Menü verlässt Back die Seite; während
der Karten, der Portal-Entscheidung, des Interstitials und der Todes-/Extraktions-FX wird es geschluckt. Im Run wird der Eintrag in jeder Phase
sofort neu gesetzt (zweites Back in der Pause = WEITER, Karten schlucken jedes Back). Ein Fenster, das sich im
Menü von selbst öffnet (Tagesbonus, Angebot), wartet, solange kein Guard-Eintrag liegt und keine
Nutzeraktivierung besteht, auf den ersten Tipp bzw. die erste Taste und kommt dann 0,45 s später – der
Guard wird im selben Frame gesetzt, Back schließt es also, statt die Seite zu verlassen (§14.1).
Einstellungen und gelernte Hinweise liegen im Profil (`profile.settings`, `profile.hints`; die
Stufe-1-Schlüssel `voidrunners.settings`/`voidrunners.hints` werden einmalig migriert; der Bot zählt nie
als „gelernt“). Speichern: `saveSoon` nach Kauf/Auswahl/Einstellung/Hinweis, `save` sofort beim Run-Ende,
`flush` bei `pagehide` und `visibilitychange: hidden`; Backup benutzt → Toast „Spielstand
wiederhergestellt“, Schreiben unmöglich → einmal Toast „Speichern nicht möglich“ (nach einer gelungenen
Schreibung warnt eine neue Fehlerserie erneut). **Mehrere Fenster** (zweiter Tab, installierte App neben dem
Browser-Tab, bfcache): vor jeder Änderung oder Anzeige des Profils (Kauf, Auswahl, Einstellung, Hinweis,
Menü/Shop/Einstellungen, Run-Start, Run-Gutschrift) sowie bei `storage`-Event, `pageshow` (persisted) und
Rückkehr in den Vordergrund prüft `syncProfile()` `store.changedElsewhere()` und übernimmt den fremden Stand;
Run-Ergebnisse werden als Delta darauf gebucht, Käufe gegen den neuen Kontostand geprüft. Off-Screen-Pfeile
halten `HUD_TOP_CSS` (118 CSS-px, mit Boss-Leiste + 38 = 156, + Safe-Area) frei. Bricht der Modulgraph vor dem Boot ab, zeigt
`index.html` „VOID RUNNERS konnte nicht starten. Tippen zum Neuladen.“ (Details mit `?debug=1`).

## 8. UI-Vertrag (`src/ui/*`, `css/ui.css`)

```js
import { createUI } from './ui/ui.js';
const ui = createUI(document.getElementById('ui'), { onPause, config?, onSfx? });  // config: CONFIG (spart den Lazy-Import);
                                                      // onSfx(name, arg): UI-Klänge (Stufe 4, §15.1)
ui.hud.show(); ui.hud.hide(); ui.hud.update(world); ui.hud.isVisible();  // update jedes Frame – DOM nur bei Wertänderung
ui.showLevelUp(choices, { onPick(index), rerolls, onReroll, level?, pending?, world?, armMs?,
                          title?, icon?, subtitle? });  ui.hideLevelUp();   // title 'TRUHE' → Truhen-Optik
ui.showResults(summary, { onRestart, onMenu?, notes?: [{ text, kind: 'record'|'near'|'good'|'warn'|'info'|'explain', icon? }],
                          reward?, explainDeath?, armMs? });  ui.hideResults();   // reward = RunReward (§13.4)
ui.showPause(settings, { onResume, onRestart, onSetting(key, value), onDebug?, onQuit?, retention? });  ui.hidePause();
ui.showHint(id, text, { kind: 'drag' | 'arrow', dir?, pos?: 'top'|'center'|'bottom', icon?, duration? });
ui.hideHint(id?);                                       // In-Game-Erklärungen (kein Tutorial-Text vorab)
ui.toast(text, kind = 'info'|'good'|'warn'|'epic', { icon?, duration? }) → dismiss()   // HEAT +1, Erfolg …
// Stufe 2
ui.showMenu(model /* MenuModel */, { onStart(info), onShop, onCharacter(id), onZone(index), onSettings,
                                     onBuyCharacter(id) → result? });  ui.updateMenu(model);  ui.hideMenu();
ui.showShop(model /* ShopModel */, { onBuy(kind, id) → result?, onSelectCharacter(id), onClose, tab? });
ui.updateShop(model);  ui.hideShop();                 // kind 'upgrade' | 'character' | 'weapon'
ui.showSettings(settings, { onSetting(key, value), onClose, onDebug? });  ui.hideSettings();
ui.showPortal(model /* PortalModel */, { onExtract, onContinue, armMs? });  ui.hidePortal();   // „NOCH EINE MINUTE?“
ui.showBossBanner(name, kind /* 1 | 2 */, title?);    // ~2,2 s, nicht blockierend; obere Hinweise treten
                                                      // so lange zurück (vr-banner-on), ihre Restzeit verlängert sich
ui.isBlocking() → boolean;  ui.isOpen(name) → boolean;  ui.back() → boolean   // back: Angebot, Tagesbonus,
                                                      // Einstellungen, Shop, dann die Sheets (nie das Revive-Angebot)
ui.destroy()
// Stufe 3 (Sheets, Revive, Verdoppeln, Gratis-Reroll, Skins, Premium, Name, Käufe): §14.7
// Stufe 4 (§15): ui.showEvolution({ id, from, to, color, … }), ui.hud.setDailyScore(n | null), Einstellungen
// mit { fullscreen: null | boolean, privacyUrl?, imprintUrl?, onPrivacyOptions? } (Rechtliches, §15.5),
// showPause mit { dailyBest, dailyScore }, Pass-Kopf (theme, repeat),
// Shop-Karte KERNBOOST (onBuy('overclock'))
```

- Screens schließen sich selbst, wenn ihre Aktion feuert, und rufen dann den Callback; ein
  `hide*()` im Callback schadet nicht. Ein `showLevelUp()` **innerhalb** von `onPick`/`onReroll`
  teilt immer neu aus (nächstes offenes Level-up bzw. abgelehnte Wahl).
- Level-up: Taps erst 450 ms nach Erscheinen, Wahl braucht pointerdown + pointerup auf derselben
  Karte, 150 ms Bestätigungs-Animation; Tasten 1–9 / R (nach 220 ms). „Stufe N“ = `opts.level` oder
  `world.level − (pendingLevelUps − 1)`. Nach Reroll ruft main.js `showLevelUp(newChoices,
  { …, rerolls })` mit `rerolls = canReroll(world) ? world.rerolls : 0` (0 blendet den Knopf aus).
- Ergebnis: NOCHMAL/Enter/Leertaste nach 520 ms; MENÜ nur mit `onMenu`. Mit `reward`: Gesammelt →
  Behalten (Prozent), Kontostand mit Gutschrift (zählt hoch), Heat vorher → nachher, „Neue Zone frei“,
  „Zonen-Boss besiegt!“, „Erste Extraktion …“; REKORD-Abzeichen auf den Kacheln aus `reward.records`
  (nur geschlagene Rekorde, `prev > 0`; das Wort kommt aus `t('REKORD')` über `data-rec`, CSS `attr()` – 2.0.1, vorher
  stand es deutsch im CSS). Erklärung beim ersten Tod mit `explainDeath`,
  `reward.firstDeath` oder einer Notiz `kind 'explain'`. Titel: EXTRAKTION ERFOLGREICH / SIGNAL VERLOREN /
  RUN AUFGEGEBEN (`summary.abandoned`).
- Pause, von oben: „PAUSE“ + Run-Zeile, NEUSTART / RUN AUFGEBEN (weit weg vom Daumen), die
  Schnell-Einstellungen, unten WEITER groß in der Daumenzone (bleibt bei wenig Höhe sichtbar). Schlüssel
  `music`, `sfx`, `vibration`, `control` (`'fixed' | 'float' | 'trail'`, Leiste „Fest · Frei · Folgt“ mit Erklärzeile), `showFps`; NEUSTART braucht einen zweiten
  Tap innerhalb von 3 s; mit `onQuit` zusätzlich „RUN AUFGEBEN“ (zweiter Tap: „WIRKLICH AUFGEBEN? Du
  behältst nur 30 % …“, Anteil aus `retention` bzw. `world.retention`); 5× Versionsnummer → `onDebug`.
- **Zwei-Tap-Bestätigungen** (KAUFEN?, WIRKLICH NEUSTARTEN?/AUFGEBEN?): der zweite Tap zählt frühestens
  `CONFIRM_MIN_MS` = 400 ms nach dem ersten (`dom.createArmer().canConfirm`); ein schneller Doppel-Tap stupst
  den Knopf nur an (`nudge`) und kauft bzw. verwirft nie etwas.
- **Menü** (Hub): Credits (ab 100.000 kompakt „123K“ / „1,23M“ per `dom.fmtCompact`, exakt in
  `title`/`aria-label`) + Heat-Chip oben (Kurzwirkung „Credits ×1,25 · Gegner +15 %“, bei Heat 0
  „Extrahieren erhöht Heat“; die volle Wirkung `heatInfo.detail` in `title`/`aria-label`), Logo, Runner-Karussell
  (Wischen / ‹ ›, Schiff in Charakterfarbe, Startwaffe, Stat-Balken; gesperrt: gedimmt mit Schloss und
  Preis-Knopf „KAUFEN 1.500“), 3 Zonen-Kacheln (gesperrt: Schloss + „Besiege OVERSEER“, sonst Bestzeit
  und -Credits), SHOP (Punkt = bezahlbare Käufe) + Zahnrad, START groß in der Daumenzone. Ein
  gezeigter, gekaufter, aber nicht gewählter Runner wird über `onCharacter` gewählt; ändert sich die
  Auswahl von außen (Shop-Kauf, WÄHLEN), folgt das Karussell. Taps erst 250 ms nach dem Öffnen.
- **Shop:** Tabs UPGRADES / RUNNER / ARSENAL, Zeilen mit Icon, Stufen-Punkten, „jetzt → nächste Stufe“.
  Kaufen: erster Tap auf den Preis → „KAUFEN?“ (2,5 s scharf, Balken läuft ab), zweiter Tap (ab 400 ms) kauft;
  nicht bezahlbar → gedimmt, Tap zeigt „Fehlen 120“; MAX/GEKAUFT. Rückmeldung (Zeile blinkt, Punkt füllt
  sich, Mini-Toast im Shop) aus dem Vergleich alter/neuer Modelle in `updateShop`. Der Shop ist
  deckend, das Menü wird darunter nicht gezeichnet; die Einstellungen zeigen das gedimmte Menü.
- **Portal-Screen:** Kopf „PORTAL n · Zeit“ (final: „ZONE GESCHAFFT“), Gegenüberstellung Sichern
  (100 %, Heat +1 in Bernstein: Risiko und Lohn) ODER Bei Tod (Anteil, Heat −1 rot), darunter was die
  Extraktion für die nächsten Runs bedeutet (`heatStep`: „Heat +1 · Gegner: +15 % Anzahl, … · Credits +25 %“;
  nicht bei Daily oder Max-Heat), optional „Mini-Boss JÄGER in 0:55“ (2.0: der wirklich kommende – JÄGER und
  PHALANX abwechselnd, mit seinem Symbol); EXTRAHIEREN /
  WEITERKÄMPFEN (Tasten 1/2) mit derselben Tap-Sicherung wie die Karten (450 ms). Gleiches Modell erneut
  gesendet = keine Wirkung.
- **HUD (Stufe 2):** Boss-Leiste aus `world.bossBar` (Art, Name, Phasen-Rauten, HP mit nachlaufendem
  Schadensstück; HUD-Unterkante dann 156 statt 118 CSS-px), unter 390 px Breite zeigen die Chips nur Icon +
  Wert (ohne „HEAT“/„PORTAL“), Heat-Chip bei `world.heat > 0`, Portal-Chip: offen „PORTAL 0:14“
  (rot pulsierend in den letzten `portal.warnAt` s, golden beim finalen Portal), sonst dezent „Portal 0:23“
  bis `world.nextPortalAt` (nicht mehr nach Tod/Extraktion).
- Tastatur: ein Capture-Listener; nur der oberste offene Screen bekommt Tasten, nur behandelte
  Tasten werden gestoppt (WASD und Debug-Tasten laufen durch).
- `#ui` bekommt die Klasse `vr-ui`, solange ein Screen offen ist zusätzlich `vr-blocking`
  (Hinweise und Combo treten zurück). Toasts warten, solange ein Screen offen ist (Timer
  angehalten, danach ≥ 1,2 s sichtbar); `showResults` und NEUSTART verwerfen offene Toasts.
  Meldungen zum Run-Ende gehören deshalb in `showResults(…, { notes })`, nicht in `toast()`.
- Level-up-Karten zeigen das Evolutions-Rezept: Waffen-/Upgrade-Karten „Evo braucht: <Passiv>“
  (gedimmt), „Evo-Partner“/„Evolution bereit!“ (gold) oder „Keine Evo – Passiv-Slots voll“ (rot);
  eine neue Passiv-Karte für den letzten freien Slot warnt „Letzter Slot – <Passiv> fehlt“.

- `#ui` liegt über dem Canvas mit `pointer-events: none`; nur interaktive Elemente setzen
  `pointer-events: auto`. Safe-Area über `env(safe-area-inset-*)`.
- Tap-Ziele ≥ 48 px, Ein-Tap-Neustart, Karten fliegen gestaffelt ein, Evolution als Highlight.
- `ui/icons.js`: `icon(id, color?, { glow?, cls?, label? }) → SVG-String` für alle Waffen,
  Evolutionen, Passive und allgemeine Symbole (`heal, credits, heat, skull, clock, combo, pause`, …);
  `ICON_IDS`, `hasIcon(id)`; unbekannte IDs liefern ein Ersatz-Symbol. Auch aus `ui.js` re-exportiert.
- Neue Icons (Stufe 2): `railgun, ionLance, mines, singularity, xp, luck, vault, reroll, revive, portal, chest,
  boss, hunter, lock, shop, gear, home, check, ship` (+ `fight, chevLeft, chevRight, arrowLeft, trophy` …).
  Stufe 3: `mining, daily, missions, gift, pass, crown, book, ad, noads, palette, premium, restore, medal, swap,
  edit, user, sparkle, unlock, flag` und die Gegner `glitch, brute, dasher, shooter, splitter` (Sammelbuch).
- `ui/models.js` normalisiert Menü-/Shop-Modelle (nie dem Format trauen, nie mutieren); Zahlen bleiben
  Zahlen, angezeigt wird über die `…Text`-Felder bzw. eigene Formatierer (`fmtInt` „1.234“).
- Vorschau ohne Spiel: `dev/ui-preview.html?screen=hud|levelup|evolution|results|pause|hint|toast|icons|selftest`
  (Stufe 2: `menu|shop|settings|portal|portal-final|boss|hud-boss|results-extracted|results-dead|levelup-chest`;
  Stufe 3: `menu3|daily|missions|login|collection|achievements|pass|offer|revive|results-stage3|shop-skins|
  shop-premium|levelup-adreroll|settings3`, dazu `results-stage3&explain=1`, `portal&daily=1`, `shop-premium&late=1`
  (letzte Saisontage); Stufe 4: `evolution` (Banner; `&queue=1` mehrere), `levelup-evo` (die frühere
  Evolutions-Karte), `combo`, `settings4`, `pass-theme`, `shop-overclock`, `hud-daily`, `pause-daily`;
  `window.__uiPreview.sfx()` = Klang-Protokoll; Selbsttest 361 Prüfungen).
- Keine externen Fonts/Bilder; Neon-Optik per CSS (`text-shadow`, `box-shadow`, Verläufe).

## 9. Debug

**Nur auf Entwicklungs-Hosts** (`core/host.js`: `localhost`, `127.0.0.1`, `[::1]`, `*.localhost`, `file:`; nie
in einer nativen App-Hülle, §14.1): `?debug=1` zeigt FPS, Frame-/Sim-Zeit, Entity-Zahlen, Heat, Portal
(Lebenszeit, Ladung) und Boss-HP sowie ein Cheat-Panel (Tastatur: `G` God-Mode, `L` Level-up, `K` alle töten,
`T` +30 s, `B` Bot an/aus, `H` heilen, `M` alle Waffen max, `O` Portal, `X` Zonen-Boss, `J` JÄGER, `U` Truhe,
`C` +1000 Credits ins Profil – auch im Menü; Stufe 3: `D` +1 Tag, `N` +8 h Debug-Uhr, `P` +500 Pass-XP – die
Tasten nur außerhalb eines Runs, die Knöpfe überall; Stufe 4: `E` alle Waffen entwickeln, `Q` Combo auf den
nächsten Meilenstein, `V` alle Shop-Upgrades auf Max – Kernboost frei). Auf allen anderen Hosts zeigen `?debug=1` und das 5×-Tippen
nur die lesende Leistungsanzeige (FPS, Frame-/Sim-/Spitzen-ms); `?bot`, `?seed`, `?dpr` und `window.__vr` gibt es
dort nicht. `?bot=1` lässt den Bot spielen, Karten wählen und bei Portal
`CONFIG.bot.extractAt` (3) bzw. am finalen Portal extrahieren, danach startet nach 2,5 s ein neuer Run
(kein Menü; Bot-Runs werden dem Profil gutgeschrieben, markieren aber nie Hinweise). `?seed=…` setzt den
Seed. Tippt man 5× auf die Versionsnummer (Pause oder Einstellungen), erscheint der Debug-Modus. Der Bot sieht
nie Werbung, Popups oder das Wiederbelebungsangebot. **Debug-Uhr:** `now()` = `Date.now()` + Versatz (in
`sessionStorage`, überlebt ein Neuladen des Tabs); nur vorwärts stellen – zurückgedreht greifen die Uhr-Regeln
(Tagesbonus, Missionen, Daily-Belohnung und Mining warten, bis die echte Zeit aufgeholt hat).

Test-Hook (nur Entwicklungs-Hosts, billig): `window.__vr = { world(), report(), cheats, loop, startRun,
profile(), store, openMenu(), openShop(tab?), openSettings(), buy(kind, id), select(kind, value), ui,` Stufe 3:
`now(), timeShift(ms?) → Gesamtversatz, passXp(n = 500), ads, purchases, leaderboard, services, adLog,
startDaily(), openDaily/openMissions/openLogin/openPass/openCollection/openAchievements/openOffer(),
claimLogin(), claimMining(), claimPass(tier?, track?), purchase(id) → Promise, restore() → Promise,
setName(name), lastResult() → { summary, reward, notes } | null, kill() }` (`kill` = HP 0, normaler Tod inkl.
Phönix; `adLog` = jede Werbeanfrage mit Ergebnis).
`world`/`profile` sind Funktionen (liefern die aktuellen Objekte); die `cheats` sind an die aktuelle Welt
gebunden (`__vr.cheats.levelUp(2)` und `__vr.cheats.levelUp(world, 2)` gehen beide);
`startRun(opts?)` startet einen neuen Run (`seed, runId, characterId, zoneIndex, heat, meta, daily, skin`;
Standard = Profil-Auswahl); `buy`/`select` gehen denselben Weg wie die UI (speichern entprellt).
`report()` liefert `{ state, time, level, kills, hp, maxHp, enemies, bullets, enemyBullets, pickups,
particles, fps, frameMs, simMs, credits, combo, scene, phase, portal: { life, charge, final } | null,
boss: { name, hp, maxHp, phase } | null, heat, profileCredits,` Stufe 3: `day, passTier, passXp, missionsDone,
miningAmount, noAds, skin, daily, popup, overlay, runs, runsSinceInterstitial, timeShift,` Stufe 4: `musicTrack,
audioMode, musicWant, duck, idle, loopCap, dailyScore, overclock, metaDamage, damage }` (`metaDamage` =
Schaden-Bonus des Runs aus Upgrades + Kernboost, 0 in der Daily; `damage` = `world.stats.damage`) und wird von
`tools/browser-check.mjs` ausgewertet. `window.__vrBooted` wird nach dem Boot gesetzt.
Stufe 4 ergänzt `__vr` um `audio()` (`audio.state()` + `engine: { want, duck, intensity }`), `audioStats()`,
`haptics()`, `audioUnlock()` (Headless ohne Geste), `setting(key, value)` (wie die Schalter, auch
`'fullscreen'`), `combo(n?)`, `maxUpgrades()`, `updateReady()` (simuliert „Update wartet“), `pwa()`
(`pwaState()` → `{ allowed, registered, controlled, waiting, installing, active, updateNotified, installed,
persistAsked, persisted }`), `fullscreen()`, `idle()` → `{ idle, cap, fps, sinceInput }`, `idleShift(ms)`.
`?dpr=…` überschreibt die DPR-Grenze von 2 (nur zum Testen).
2.0 (Phase 1): `__vr.life()` → `{ state, holding, softHold, visible, focused, timers }`, `__vr.saveRun()` (legt den
laufenden Run ab wie beim Verlassen der App; → gespeicherte Zeichen), `__vr.lifeReport()` →
der Text der LOG-Ansicht. **LOG** (Debug-Overlay, auch auf Release-Hosts und in der App, nur außerhalb eines
Runs): das Lebenszyklus-Protokoll dieser und der vorigen Sitzung mit KOPIEREN (§17).

## 10. Meta & Dienste

- **Spielstand** (`core/storage.js` generisch + `meta/profile.js`, gebaut in Stufe 2, Details §13.3): ein
  JSON-Profil in `localStorage['voidrunners.save']` mit `version` (2 seit Stufe 3, §14.4); Migrationen `n → n+1`, danach
  Normalisierung (Tiefen-Merge mit Defaults, Clamps); Backup unter `voidrunners.save.bak` (letzter gut
  geladener Stand, beim allerersten Speichern angelegt), kaputter Inhalt bleibt unter
  `voidrunners.save.corrupt`; `saveSoon` entprellt (400 ms), `flush` bei `pagehide`/hidden; ohne Speicher
  (privater Modus, Quota) läuft alles im Speicher weiter; `changedElsewhere()` erkennt, dass ein anderes
  Fenster des Spiels gespeichert hat (main.js lädt dann neu, bevor es etwas ändert).
- **Meta-Logik** (`src/meta/*`) ist rein und in Node testbar (kein `Date`, `now` wird übergeben): Stufe 2
  Profil, Shop-Käufe und Boni, Run-Ergebnis (Credits, Heat, Rekorde, Zonen), Anzeige-Modelle; Stufe 3
  Daily Challenge, Tagesbonus, Missionen, Mining-Bot (max. 8 h, Uhr-Manipulation abgefangen),
  Fast-geschafft-Notizen, Sammelbuch, Erfolge, Battle Pass, Skins und `rewards.js` als einziger Weg für
  Belohnungen und Kauf-Gutschriften (APIs §14.5). `applyRunResult` bucht alles in einem idempotenten Schritt.
- **Dienste mit fester Schnittstelle, zunächst Mock (Stufe 3, §14.6):** `AdService` (`showRewarded(placement)
  → Promise<boolean>`, `interstitialDue(ctx)`, `showInterstitial()`; Regeln §14.1), `PurchaseService`
  (`getProducts()`, `purchase(id)`, `restore()`; Demo-Dialog, eigener Store-Schlüssel
  `voidrunners.mockstore`), `LeaderboardService` (`submit(board, entry)`, `top(board, n)`; lokal im Profil +
  vorbereiteter, inaktiver Online-Adapter). Adapter-Hinweise (AdMob, Play Billing/RevenueCat, StoreKit 2,
  Server-API) stehen als Kommentar in den Dateien, die Release-Checkliste im README.
- **Klang (Stufe 4, §15.1/§15.2):** `services/audio.js` `createAudio({ settings: { music, sfx } })` → `unlock()`
  (bei jeder Geste; startet den AudioContext auch nach einer iOS-Unterbrechung; 2.0.1: ohne Geste – die App beim
  Start – spielt ein Kontext, der nicht läuft, keine Effekte und UI-Klänge, bis er läuft oder eine Geste kommt; der
  Song beginnt mit dem ersten Tippen), `consume(events, world)`,
  `ui(name, arg?)`, `music(track | null, { restart }?)` (`'menu'`, `'zone1'…'zone4'` aus `CONFIG.zones[i].music`,
  `'boss'`, 2.0: `'boss4'`, `'mini'`, `'extract'`, `'results'` nur als Datei, §23; `has(track)` sagt, ob ein Song spielen kann; Dateien aus `assets/music/tracks.json` per Web Audio, sonst ein prozeduraler Synth-Song; entpackt ist
  nur der hörbare Song, ein Song setzt dort fort, wo er aufhörte, `restart` beginnt am `tracks.json`-Start – auch
  beim Song, der gerade läuft; `mix.<song>.loop: [Start, Ende]` = taktgenaue Schleife zwischen Intro und Outro,
  `loopStart`/`loopEnd` der Quelle), `prefetch(track)` (im Hintergrund, ein Song nach dem anderen, der gewünschte
  zuerst, nur mit Musik an – mit Musik aus gemerkt –, nie mit Data Saver), `prepare(track | null)` (entpackt einen
  sicher kommenden Song vorab, gehalten bis zum nächsten `music()`; `null` verwirft ihn), `setIntensity(0..1)` (nur
  Synth), `setMusicEnabled(on)`, `setSfxEnabled(on)`, `setMusicVolume(v)`/`setSfxVolume(v)` (live, auch auf 0; 2.0.1:
  ein Regler auf 0 gilt als aus – kein Song entpackt oder geladen, keine Effekt-Stimmen), `stopAccents()` (neuer Run;
  auch Wiederbelebung und `suspend()` beenden die Akzente), `fadeAccents()` (Ergebnis: 0,3 s), `duck(on)` (2.0.1: eine
  Evolution unter einer Abdeckung hält Fanfare und Dip, bis der Duck endet – ihr Banner wartet ebenso; eine Fanfare
  je Schub, ein Tod verwirft sie), `suspend()`/`resume()` (2.0.1: ein Kontext, der während `suspend()` entsteht,
  läuft erst mit `resume()`), `idle(on)` (Leerlauf-Screen:
  nach 3 s Stille schläft der Kontext; `idle(false)`, jeder Klang und jeder Song wecken ihn; mit Musik und Effekten
  aus – Schalter oder Regler auf 0 – schläft er immer), `state()` → `{ ready, unlocked, track, mode: 'file' | 'synth' | null, voices, context,
  playing, position, fading, decoded, downloaded, prepared, sleeping, suspended, sfxEnabled, musicEnabled, ducked,
  played, dropped, peakVoices }`, `stats()` → `{ fired, dropped, peakVoices }`. Pegel je Effekt in `LEVEL_DB`,
  gemessen mit `tools/audio-lab.html` (`__audioLab.run()` Pegel voll und durch ein Handy-Lautsprecher-Modell,
  Kampfszenen aus echten Bot-Runs, Schleifen-Nahtstellen; `combat()` nur die Szenen, `selfTest()` Musik-Wiedergabe).
- **Haptik (Stufe 4):** `services/haptics.js` `createHaptics({ enabled })` → `consume(events)` (höchstens ein Muster
  pro Frame, Prioritäten), `pulse(name)` → gesendet?, `setEnabled(on)`, `state()` → `{ enabled, supported, count,
  last, activated }`. Vor der ersten Geste sendet es nichts (Chrome protokolliert sonst jeden Aufruf).
- **PWA (Stufe 4, §15.3):** `core/pwa.js` (Registrierung im Leerlauf nach dem Boot, nur in sicherem Kontext,
  nie in Capacitor, auf Entwicklungs-Hosts nur mit `?sw=1`; eine wartende Version übernimmt beim nächsten Start;
  Vollbild im Browser-Tab; `requestPersistentStorage()` → `true | false | null` (einmal je Sitzung
  `navigator.storage.persist()`, nie wenn `persisted()` schon wahr ist, `null` ohne API, in Capacitor oder beim zweiten
  Aufruf; wirft nie), `runsInstalled()` (Anzeigemodus fullscreen/standalone oder iOS-Home-Bildschirm, nicht ein Tab im
  Element-Vollbild), `isIosBrowserTab()` (`navigator.standalone === false`, nie in Capacitor)), `sw.js`
  (`vr-app-<VERSION>` Precache cache-first, `vr-music-v1` Musik), `tools/build-sw.mjs` (`npm run build:sw`,
  `npm run check:sw`), `manifest.webmanifest`.

## 11. Tests

- `npm test` → `node --test tests/*.test.mjs` (Node ≥ 22, §15.5; 238 Tests: sim 31, meta 82, rewards 24, services 14, pwa 26,
  2.0: lifecycle 20, snapshot 23 (§17), zone4 9 (§18), skins 5 (§19), phalanx 5 (§20), abilities 13 +
  shop-abilities 13 (§21); 265 Tests insgesamt, ~85 s,
  unter Last bis ~120 s, fast alles in `sim.test.mjs`; die anderen Dateien zusammen < 4 s; 2.0.1: die Zonen-Tore mit
  36 Seeds kosten `sim.test.mjs` rund 40 % mehr Rechenzeit, ohne Last ≈ 120 s). Stufe 3 im Detail: §14.9,
  Stufe 4: §15.7.
- `tests/sim.test.mjs` simuliert headless viele Seeds im Handy-Ausschnitt 400×866: lange Runs bis
  15 Min. (Bot, 0,2-s-Bot, mit Zufallskarten; NOVA/KRAIT; volle Runs mit Extraktion; maximales Meta-Profil)
  ohne Exceptions, `NaN` oder Pool-Überlauf; Determinismus (gleicher Seed + Bot inkl. Bosse, Truhen,
  Bot-Extraktion ⇒ gleiche Summary, auch über Isolates); Daily-Seed-Stabilität (Regie-, Portal- und
  Boss-Ströme unabhängig von Eingaben); Leerlauf-Tod nach ~40–150 s; Zeitmessung pro Schritt
  (Ø < 1 ms, p99 < 4 ms mit Bossen und allen Evolutionen); Balance: Druck ab Minute 2, Überlebens-Median
  eines nie extrahierenden VEX-Bots 5:30–8:30, Level bei 5:00 24–44, Kampfdauer JÄGER 10–28 s und
  OVERSEER 38–85 s (Ziele 12–25 / 40–75 s), Credit-Kurve (Ziel ≈ 40 / 120 / 250 bei 1:00 / 2:00 / 3:00,
  voller Run ≈ 650), NOVA/KRAIT-Median ±20 % von VEX, maximales Meta-Profil stärker, jeder Run endet;
  Zonen 2/3 halten mit mittlerem Meta-Profil mit Zone 1 Schritt (volle Runs der Zonen 2+ mit 36 Seeds: JÄGER@2:00 im
  Mittel ≤ 48 s, Zonen-Boss ≥ 35 % besiegt; behaltene Credits/min ≥ Zone 1; 2.0.1, gemessen mit 240 Seeds je Zone: die
  JÄGER-Kämpfe zerfallen in 5–15 s und 20–70 s, die langsame Gruppe verteilt sich flach über 20–70 s, darum sprang der Median selbst bei 48 Seeds
  zwischen 21 und 41 s, bei 12 Seeds zwischen 11 und 54 s – kein Median-Tor war stabil und scharf. Das Mittel aus 36
  Seeds: VOID-KERN ≈ 35 s, SYNTH-WÜSTE und ION-STURM ≈ 25 s; das Tor hält 99,7 % der neu gewürfelten Seed-Sätze und
  fängt einen 50 % längeren VOID-KERN-JÄGER in drei von vier; Zonen-Boss besiegt 83 / 67 / 58 %); Wirtschaft (alle Shop-Stufen ≥ 45 ×, teuerste Stufe ≥ 3 × eines
  späten Runs in Zone 3 mit Heat 10 und vollem Meta (mindestens 4 von 6 extrahiert), Preise steigen je Stufe,
  billigste erste Stufe ≤ 150); Regie; Karten/Slots/Evolution; Rerolls/Revive/Summary; Cheats; Portale (Zeitplan ohne 5:00,
  Lebenszeit, Warnung, finales Portal); Extraktion (Ladung → 'portal', beide Wege, Summary); Bosse
  (Telegraphen, Phasen, Beschwörungen, Budget, Recycling-Immunität, Beute); Truhen; MetaBonuses
  (Stats, Rerolls, Phönix, Retention-Kappe, Arsenal-Sperre, `abandonRun`); Railgun/Minen +
  Evolutionen; Gegner-Verhalten; Auto-Zielen; fester Sim-Rahmen; Reinheit von `src/game`.
- `tests/meta.test.mjs` (Stufe 2: 43 Tests, < 1 s): Storage mit Fake-Backend (neu, Backup einmal pro Sitzung,
  kaputt → Backup + `.corrupt`, Legacy-Import, Migration, neuere Versionen unangetastet, Quota → im
  Speicher + `onError` + Wiederholung, kein Backend, Entprellen/Flush, `clear`, zwei Fenster auf einem Stand:
  `changedElsewhere`, Neuladen, beide Runs gutgeschrieben, veraltetes `saveSoon` verworfen); Profil (Clamps,
  unbekannte IDs, `__proto__`, Hinweise/Einstellungen, Zonen-Kette beim Laden); Shop (Kosten, Max, zu wenig Credits,
  Charaktere, Arsenal, Auswahl, Boni, Badge); `applyRunResult` (Heat-Grenzen, Daily, Idempotenz,
  Zone frei, Rekorde, Statistik, kaputte Summaries, Credit-Kappe); Views (Formen, deutsche Zahlen,
  Heat-Texte gegen `createWorld().mods` je Heat-Stufe);
  Ablauf Erststart → Run → Speichern → Menü; Reinheit von `src/meta` + `core/storage.js`.
- `tests/upgrade-value.test.mjs` (2.0.1 „Wert-Beweis“, 29 Tests, ≈ 2 s): Jede im Menü kaufbare Stufe bringt im Run, was
  ihr Text verspricht. Geprüft wird auf den echten Wegen (`buyUpgrade` → `computeMetaBonuses` → `createWorld`/`stepWorld`
  mit festen Seeds, Texte aus `meta/views` und dem echten Shop-Bildschirm), nie mit nachgebauten Formeln:
  (1) alle 15 Stat-Upgrades, jede Stufe L → L+1, für jeden Runner, allein und auf vollem Shop mit Kernboost 25 und jeder
  Passive auf Max: Der Stat wandert genau um den Text, keine Grenze aus `CONFIG.stats.min/max` frisst etwas;
  (2) Notfall-Tresor (Summary, Buchung, Portal), Neu mischen, Phönix, Mining-Rig, Arsenal-Waffen; (3) Kernboost 0 … 25:
  +0,02 auf den Multiplikator und auf jeden echten Treffer (Plasma-Bolzen 1, Ionen-Lanze, ohne Rundungsverlust), MAX
  bei 25, die Zeile „Stufe n/25“ mit ×jetzt → ×nächste; (4) NOVA, DASH, STORM 1 … 5: Abklingzeit, Schaden und
  Meistereffekt wie in der SPEZIAL-Zeile; (5) je Stat ein kurzer Lauf, der die Stufe im Spiel zeigt (Schaden je Treffer,
  Strecke je Sekunde, Schüsse je 10 s, Sammelradius, Treffer am Spieler, Heilung in 10 s, Krit-Anteil, Wellenradius,
  XP je Kristall, Credits aus Kills und Boss-Beute, Drops, Spezial-Abklingzeit, Blitz-, Spur- und Minenschaden,
  Bossschaden, HP); (6) Geld: Der Booster wird nie mit gekappten Tagen verkauft, Pakete zählen einmal pro Token,
  Starterpaket, Bundle und Skins einmal. Gefundene Grenzen (offene Entscheidungen): Spielerschaden in ganzen HP und
  mindestens 1 (Titanhülle gegen schwache Treffer, Blitzableiter gegen frühe WEBER-Spuren) und der 60-Hz-Takt der
  Waffen (§5.5).
- Browser: `npm run serve`, dann `http://localhost:5173/?debug=1&bot=1` im Handy-Viewport.
- Headless-Browser: `node tools/browser-check.mjs --url "http://localhost:5173/?debug=1&bot=1"
  --seconds 30 --shots 3 [--touch] [--width 360 --height 740] [--desktop] [--setup "<js>" --setup-at 1]
  [--eval "<js>"]` startet Chrome/Edge headless (eigenes Wegwerf-Profil mit leerem `localStorage`, mobile
  Emulation 390×844 @3; `--desktop` = Maus/Tastatur ohne Touch-Emulation, DPR 1),
  sammelt Konsolenfehler, macht Screenshots und gibt `window.__vr.report()` aus (bzw. das Ergebnis
  von `--eval`, Promises werden abgewartet). `--setup` läuft einmal vor den Screenshots (z. B. Tod
  erzwingen, Portal öffnen und hineinsetzen, Shop-Käufe per DOM-Klick; ein nicht abgewarteter Rest des
  Skripts läuft während der Screenshots weiter), sein Ergebnis steht in `setupResult`. Ein Neuladen
  (`location.reload()`) im Setup prüft das Speichern, ein `<iframe>` derselben Seite einen zweiten Start
  mit demselben Speicher. Exit-Code 1 bei Fehlern. Bekanntes Headless-Artefakt: Während eines
  Screenshots kommt eine simulierte Berührung mit durch 3 geteilten Koordinaten an (Joystick sitzt im
  Bild dann falsch) – kein Spielfehler. Auch `fps` in `report()` ist headless (Software-Rendering,
  Screenshots) nicht aussagekräftig; maßgeblich ist `frameMs` (CPU-Zeit pro Frame).
  Stufe 4: `--eval`/`--setup` laufen wie die DevTools-Konsole (oberstes `await` geht); `--offline` (mit `?sw=1`
  laden, warten bis der Service Worker steuert, Netz für Seite und Worker aus, kalter Neustart direkt nach dem
  ersten Besuch und warmer nach einem weiteren Online-Start – beide müssen fehlerfrei booten; Bericht `offline`),
  `--install` (Manifest- und Installierbarkeits-Fehler, nur berichtet), `--autoplay` (Standard: Audio ohne Geste;
  `--no-autoplay` wie ein echter Browser, dann entsperrt z. B. `--touch` beim Loslassen), `--reduced-motion`,
  `--shot-format png|jpeg|webp`, `--shot-quality`, `--cpu <Faktor>` (CPU-Drosselung ab dem Start, 4 ≈ Mittelklasse-Handy),
  `--net <kbit/s>[:<RTT ms>]` (gedrosseltes Netz der Seite, mit `--offline` auch des Workers, solange er online ist),
  `--http-cache` (echter HTTP-Cache, 64 MB, statt keinem – nötig, um `only-if-cached`-Kopien zu sehen). Ungültige
  Werte enden vor dem Chrome-Start mit Exit 2, ebenso ein Node ohne globales `WebSocket` (< 22). Der Bericht hat
  zusätzlich `flags`.
- Audio-Labor: `--url ".../tools/audio-lab.html" --eval "await __audioLab.run()"` (Pegel aller Effekte gegen die
  Musik, Kampfszenen; `problems` muss leer sein) und `--eval "await __audioLab.selfTest()"` (Musik-Zustandsautomat,
  `problems` leer).
- UI-Selbsttest: `--url ".../dev/ui-preview.html?screen=selftest" --eval "window.__uiPreview.selfTest()"`
  (Verhalten von Level-up, Truhe, Ergebnis mit Belohnung, Pause, Toasts, Hinweisen, HUD mit Boss-Leiste
  und Portal-Chip, Banner + Hinweise, Menü, Shop, Portal-Screen, Doppel-Tap-Schutz, WEITER-Position, `nbsp`;
  Stufe 3: alle Sheets, Revive, Verdoppeln, Gratis-Reroll, Skins/Premium, Name; Stufe 4: Klänge je Interaktion,
  Evolutions-Banner, Combo-Meilensteine (nur neue Höhen), Vollbild-Zeile, „Rechtliches“, Pass-Thema, KERNBOOST,
  Daily-Chip/-Pause, Leerlauf-CSS, Saison-Toast bei 320 px) – 361 Prüfungen (360 × 740 und 390 × 844).

## 12. Stufenplan

1. **Kern** (fertig): Loop, Input, Render, 4 Waffen (je 5 Stufen + Evolution), 8 Passive, 5 Gegnertypen,
   Level-up-Karten, Tod-Bildschirm mit Ein-Tap-Neustart, HUD, Debug, Headless-Tests.
2. **Extraktion & Meta** (fertig, v0.2.0): Portale alle 60 s, Heat, 30 %-Regel, Mini-Boss alle
   2 Min., Zonen-Boss mit Truhe und finalem Portal, 3 Zonen, Speichern + Migration + Backup,
   Meta-Shop (15 Upgrades, 2 Charaktere, 2 Arsenal-Waffen), Hauptmenü, Sofortstart beim ersten Öffnen.
3. **Retention & Monetarisierung** (fertig, v0.3.0, §14): Daily Seed + lokale Bestenliste, Tagesbonus
   (7 Tage, kumulativ), 3 Tagesmissionen, Mining-Bot, Fast-geschafft-Notizen, Sammelbuch, Erfolge, Battle
   Pass (Gratis/Premium), Skins, Rewarded-/Interstitial-Mocks, Kauf-Mocks (Werbefrei, Starterpaket,
   Premium-Pass, Wiederherstellen), Profil v2, Release-Sicherheit.
4. **Juice, Sound & PWA** (fertig, v1.0.0, §15): Sound, Musik und Vibration verdrahtet und abgemischt,
   Evolutions-Banner mit Zeitlupe, Combo-Meilensteine, Übergänge, installierbare Offline-PWA mit sicheren Updates
   und Vollbild, eigene Skins je Pass-Saison, Kernboost (Credit-Senke, 2.0 bis Stufe 25), Daily-Punkte im HUD, Akku-Leerlauf
   im Menü.

## 13. Stufe 2 – wie gebaut (Extraktion, Bosse, Arsenal, Meta, Speichern)

Stand v0.2.0. Die Schnittstellen stehen jetzt in §2–§11 (Sim §5, Config §6, Engine §7, UI §8, Debug §9,
Speicher §10, Tests §11); dieser Abschnitt fasst Spielablauf, Spielstand, Meta-Modelle und die beim Bau
getroffenen Entscheidungen zusammen. Inhalte/Zahlen stehen in `src/config.js` (`portal`, `bosses`,
`chest`, `shop`, `heat`, `weapons.railgun|mines`, `zones[i].boss|bossHpMul|creditMul|music`,
`run.retentionMax`, `view.simWidth|simHeight|safeUp|safeDown|safeHeight`, `zones[i].xpMul`, `bot.extractAt`).

### 13.1 Spielablauf

- **Zeitplan eines Runs:** Portal bei 1:00, 2:00, 3:00, 4:00 (je `portal.life` = 20 s offen). Mini-Boss
  JÄGER bei 2:00, 4:00, 6:00 … (gleichzeitig mit dem Portal: „fliehen oder kämpfen?“; jeder weitere JÄGER
  hat mehr HP/Schaden: `hpRepeat`, `dmgRepeat`). Bei 5:00 kommt **statt des Portals** der Zonen-Boss
  (`zones[i].boss`, HP × `bossHpMul`); während er lebt, dämpft die Regie die Horde (`zoneSpawnRate/Max`,
  ab 60 s Kampf über 30 s ausgeblendet – Hinhalten lohnt nie); nach 90 s Enrage. Sein Tod: Truhe +
  Credit-Cache + **finales Portal** (golden, `portal.finalLife` = 30 s, am Todesort, in Reichweite
  geklemmt) + nächste Zone frei (zählt auch, wenn man danach stirbt). Ab 6:00 öffnet wieder jede Minute
  ein Portal – auch wenn der Zonen-Boss noch lebt (Notausgang). Ein Termin, der ein noch offenes Portal
  findet, entfällt (seine Zufallsziehungen werden trotzdem verbraucht).
- **Extraktion:** In ein offenes Portal fliegen und `portal.channel` (0,5 s) darin bleiben
  (Durchfliegen mit vollem Tempo löst nichts aus; außerhalb sinkt die Ladung) → Sim steht
  (`state = 'portal'`), Screen **„NOCH EINE MINUTE?“**: **EXTRAHIEREN** (Run endet, 100 % der
  Run-Credits, Heat +1) oder **WEITERKÄMPFEN** (Portal schließt sofort, `portal.resumeIframes` s i-Frames,
  Gegner im `pushRadius` werden weggestoßen, Run läuft weiter). Ungenutzte Portale schließen nach ihrer
  Lebenszeit ohne Strafe (HUD und Renderer warnen `portal.warnAt` = 5 s vorher).
- **Tod:** Run-Credits × Retention (`run.deathRetention` 30 % + Shop „Notfall-Tresor“, max.
  `run.retentionMax` 50 %), Heat −1 (nie unter 0). Shop „Phönix-Protokoll“: einmal pro Run automatische
  Wiederbelebung mit `player.phoenixHp` (Event `revive`, a = 1). „RUN AUFGEBEN“ im Pausenmenü zählt als Tod
  (nie automatisch wiederbelebt, Titel „RUN AUFGEGEBEN“).
- **Heat (persistent im Profil, 0..`heat.max` 10):** Extraktion +1, Tod −1; Daily-Runs (Stufe 3) ändern
  sie nie. Wirkung über `createWorld({ heat })` → `world.mods`: Spawns +15 %, HP +12 %, Tempo +3 %, Schaden
  +5 % je Stufe; Credits × (1 + 0,25 · Heat) × `zone.creditMul`. Anzeige: Menü-Chip kurz „Credits ×1,25 ·
  Gegner +15 %“ (`heatLabel`), vollständig „Gegner: +15 % Anzahl, +12 % HP, +3 % Tempo, +5 % Schaden · Credits
  ×1,25“ (`heatDetail`, alle Werte aus `CONFIG.heat`); der Portal-Screen zeigt den Schritt (`heatStep`).
- **Zonen:** Zone 1 frei; Zonen-Boss von Zone n besiegt → Zone n+1 frei (nur aus einer bereits
  freigeschalteten Zone; `cleared` zählt nur dort, beim Laden folgen Freischaltungen nur der Kette und
  verirrte `cleared`-Flags gesperrter Zonen werden verworfen). Auswahl im Menü.
- **Truhe** (Pickup `kind 'chest'`, von jedem Boss): Einsammeln → Bonus-Credits sofort + Karten-Screen
  „TRUHE“ (§5.7). Truhen haben Vorrang vor offenen Level-ups.
- **Arsenal:** Railgun (1.500) und Minenleger (3.000) werden im Shop gekauft und kommen erst danach als
  Level-up-Karte (`isWeaponUnlocked`). Evolutionen: Railgun + Energiezelle → Ionen-Lanze (betäubt),
  Minenleger + Magnetfeld → Singularität (Sog).
- **Charaktere:** VEX frei, NOVA 1.500, KRAIT 4.000; ein Kauf wählt den Runner gleich aus. KRAIT: +40 % HP,
  +2 Panzerung, −15 % Abklingzeit, −5 % Tempo (ohne die schnellere Abklingzeit verdiente der teuerste Runner
  mit der langsamen Schockwelle weniger als VEX).
- **Menü (Hub):** Das allererste Öffnen startet sofort einen Run (Zone 1, VEX, kein Menü). Danach
  startet die App im Menü. Ergebnis-Screen: NOCHMAL (gleiche Wahl, sofort) und MENÜ.
- **Erklärungen im Spiel statt Tutorial** (einmalig, `profile.hints`): Bewegen → Zieh-Hinweis; erstes
  Portal → „Flieg ins Portal – Credits sichern“ (bis man hineinfliegt, höchstens 2 Portale); jeder Boss →
  Banner; Truhe → Titel „TRUHE“; erster Tod → Ergebnis erklärt „Bei Tod behältst du nur 30 % … extrahiere –
  dann gehören dir 100 %“; erste Extraktion → Notiz „Erste Extraktion – Heat steigt: mehr und zähere Gegner, mehr Credits“.
- **Wirtschaft (Ziel, Heat 0, Zone 1, ohne Upgrades):** Extraktion bei 1:00 ≈ 40 Credits, 2:00 ≈ 120,
  3:00 ≈ 250, voller Run mit Zonen-Boss ≈ 650 (gemessen 42 / 125 / 253 / 731). Das erste Upgrade ist nach
  1–2 Runs bezahlbar. Preise (Stand Stufe 3): Stufen 1–3 ≈ ×2,75 je Stufe (Titanhülle/Nano-Reparatur/Neu
  mischen ×3,2, Tresor ×3), die Spitzenstufen springen (Stufe 4 ≈ ×4,4, Stufe 5 ≈ ×4,1; letzte Stufe von
  Titanhülle/Nano-Reparatur/Neu mischen/Tresor ≈ ×6; Phönix-Protokoll 30.000); alle Stufen zusammen 362.440
  Credits. Karrieren (echte Sim + Meta, 0,2-s-Bot in der höchsten freien Zone, 55 % Portal 3 / 25 % volle
  Runs / 20 % Tode, billigster Kauf zuerst, mit Tagesbonus, Missionen, Daily, Mining, Pass): 4 Runs + Daily
  pro Tag → Shop nach 18–20 Tagen komplett (6,6–8,1 h Spielzeit, danach ≈ 24–31k Credits/Tag; Stand 1.x, mit
  ION-STURM und den Spezialattacken ging es 2.0 deutlich schneller, §30), schwache
  Builds 33 Tage, 1 Run am Tag ≈ 66 Tage; danach halten die Sammler-Skins (50.000 / 100.000 / 200.000; 2.1: 5.000 bis 35.000, §31) die
  Credits bis ≈ Tag 30–32 wertvoll; Tor-K = Zone 3 (≈ 6.800). Glück erhöht Heil-/Magnet-Chancen und die
  Elite-Beute, nie die normale Credit-Drop-Chance.

### 13.2 Simulation – Entscheidungen

API, Felder, Entities und Events: §5. Beim Bau festgelegt:
- `botPortal` liefert nur die Entscheidung (wie `botChoose`); main.js/Tests wenden sie mit
  `chooseExtraction` an, dessen Rückgabe „Entscheidung angewendet“ bedeutet.
- `world.boss` ist der Boss in der Leiste; `world.bossBar` ein wiederverwendetes Objekt. Phasen-Schwellen:
  Zonen-Bosse 66 % / 33 %, JÄGER 50 %. Für „Zonen-Boss in X s“: `CONFIG.bosses.zoneAt − time`, solange
  `!zoneBossDone`; nächster JÄGER: `nextMiniBossAt`.
- Auto-Zielen bevorzugt Bosse (`targeting.bossBias`) – ohne das bekamen Bosse nur 8–17 % des Schadens.
- Bosse: immun gegen Stun, Verlangsamung und Sog; außerhalb des Bildes holen sie mindestens mit
  Spielertempo auf; Angriffe und Boss-Teleports nur in `simWidth × [−safeUp 180, +safeDown 300]` (oben
  verdeckt der HUD mehr als unten der Rand; das Teleport-Ziel liegt mindestens 120 vom Spieler, `TELE_MIN`
  in bosses.js, im Querformat siehe §28), `safeHeight` nur für die Boss-Leine; höchstens 4 gleichzeitig,
  `bulletBudget` 150 Boss-Geschosse, `summonCap` 30 Beschwörungen.
- Zonen 2/3 wurden entschärft (`hpMul`/`damageMul` 1,4/1,1 und 2,0/1,2) und haben `bossHpMul` sowie
  `xpMul` 1,3 / 1,7 (≈ hpMul^0,75, nur normale Gegner; Elites skalieren mit, Bosse und Teiler-Kinder nicht) –
  ohne das hinkten Level und Boss-Kämpfe hinterher. Gemessen (mittleres Meta-Profil, 12 Seeds je Zone):
  Level @2:00/@4:00 14/28 · 16/33 · 15/28, JÄGER@2:00 18,3 / 17,1 / 23,8 s, Zonen-Boss besiegt 11/12 · 10/12 ·
  7/11.
- Truhen-Karten-Texte: Stufen-Texte, die sich nur in Zahlen unterscheiden, werden addiert, sonst verbunden
  (§5.7); drei Stufe-1-Texte wurden gekürzt, damit sie auf kurzen Bildschirmen nicht abgeschnitten werden.
- Gemessene Balance (Bot, 24 Seeds): JÄGER 18,3 s / 18,4 s, OVERSEER 66,8 s; Überlebens-Median
  VEX/NOVA/KRAIT 433/470/484 s ohne Extraktion; maximales Meta-Profil 613 s, OVERSEER in 23,6 s.
  Leistung: Ø 0,010 ms pro Schritt im vollen Run, alle sechs Waffen evolviert mit 449 Gegnern Ø 0,083 ms
  (p99 0,22 ms).

### 13.3 Spielstand – `src/core/storage.js` (generisch) + `src/meta/profile.js`

```js
// core/storage.js – kennt keine Spielinhalte, wirft nie bei Speicherproblemen
createStorage({ key, backupKey = key + '.bak', version, migrate(raw, fromVersion) → data,
                defaults() → data, legacy?() → data | null, backend = globalThis.localStorage,
                debounceMs = 400, onError?(err) })
  → { load() → { data, source: 'main' | 'backup' | 'legacy' | 'new', migratedFrom: n | null, error: string | null },
      save(data) → boolean,   // sofort (Hauptschlüssel, ersetzt ein wartendes saveSoon)
      saveSoon(data),         // entprellt (Käufe, Auswahl, Einstellungen, Hinweise)
      flush() → boolean,      // wartendes saveSoon sofort (pagehide / visibilitychange hidden)
      clear(),                // Debug: Haupt-, Backup- und corrupt-Schlüssel löschen
      changedElsewhere() → boolean,  // ein anderes Fenster hat den Hauptschlüssel seit dem letzten eigenen
                              //   load/save geschrieben oder gelöscht (eigenes wartendes saveSoon zählt nicht)
      pending, available,     // Getter: saveSoon wartet / letzter Schreibversuch gelang
      backend, key, backupKey, corruptKey }
getDefaultBackend() → localStorage | null    // abgesichert: schon der Zugriff kann werfen
```
- `load()`: Hauptschlüssel → bei Fehler (fehlt, kein JSON, kein Objekt, Migration wirft) Backup →
  `legacy()` → `defaults()`. `migrate` läuft für jedes geladene Dokument (auch die aktuelle Version =
  Normalisierung). Der erste gut geladene Hauptstand einer Sitzung wird als Backup kopiert; bei einer
  Neuinstallation legt das erste erfolgreiche `save` das Backup an. Kaputter Inhalt bleibt unter
  `key + '.corrupt'`; ein aus Backup/Legacy geretteter Stand wird sofort in den Hauptschlüssel geschrieben.
  Eine neuere Version (z. B. nach einem App-Rollback) wird durchgereicht, nie gelöscht. `load()` verwirft ein
  wartendes `saveSoon` (der Aufrufer übernimmt den geladenen Stand).
- `onError(err)` mit `err.code` `'unavailable'` (schon beim ersten `load()`), `'write'`, `'read'`,
  `'serialize'` – einmal pro Fehlerserie (UI: ein Toast „Speichern nicht möglich“); Werte bleiben im
  Speicher. Volle Quota: die `.corrupt`-Kopie wird gelöscht und einmal neu versucht.
- `meta/profile.js`: `PROFILE_VERSION = 1`, `SAVE_KEY = 'voidrunners.save'`, `LEGACY_KEYS` (Stufe 1:
  `voidrunners.settings`, `voidrunners.hints` → einmalig als Version 0 importiert), `MAX_CREDITS`,
  `DEFAULT_SETTINGS`, `HINT_IDS`, `defaultProfile(now)`, `migrateProfile(raw, fromVersion, { now })`
  (stufenweise n → n+1, danach `normalizeProfile`), `normalizeProfile(p, { now })` (neues Objekt, wirft
  nie: Tiefen-Merge mit Defaults, ganzzahlige Credits 0..MAX, Heat 0..max, Upgrade-Stufen 0..max,
  unbekannte IDs raus, Auswahl nur Gekauftes/Freigeschaltetes, `__proto__`-Schlüssel ignoriert,
  Freischaltungen nur entlang der Zonen-Kette, `cleared` gesperrter Zonen verworfen),
  `readLegacy(backend)`, `createProfileStorage({ backend?, now, onError?, debounceMs? })` (verdrahtet
  `createStorage` mit dem Profil; `clear()` löscht auch die Stufe-1-Schlüssel), `touchProfile`,
  `setSetting`, `markHint`, `normalizeRunId`, `isFreeCharacter`, `freeCharacterIds`, `defaultCharacterId`.

Profil v1:
```js
{ version: 1, createdAt, updatedAt,              // ms (main.js übergibt now – meta nutzt kein Date)
  credits: 0, heat: 0, bestHeat: 0,
  upgrades: { [id]: level },                     // alle 15 Shop-IDs, 0 = nicht gekauft
  characters: ['vex'], weapons: [],              // gekaufte Runner / Arsenal-Waffen (Config-Reihenfolge)
  selected: { character: 'vex', zone: 0 },
  zonesUnlocked: 1,                              // 1..CONFIG.zones.length
  stats: { runs, deaths, extractions, kills, playTime, creditsEarned, bossKills, miniBossKills, chestsOpened, evolutions },
  best: { time, kills, level, combo, credits },  // Rekorde über alle Zonen (credits = behaltene Credits)
  zoneBest: [{ time, credits, cleared }],        // je Zone
  lastRunId: null,                               // Schutz gegen doppelte Gutschrift
  settings: { music: true, sfx: true, vibration: true, control: 'fixed', showFps: false },
  hints: { move, portal, boss, chest, death, … } }   // false = noch nicht gelernt
// Stufe 3 ergänzt per Migration 1 → 2: daily, login, missions, mining, collection, achievements, pass, purchases, ads
```

### 13.4 Meta-Logik (`src/meta/*`, rein, in Node testbar)

```js
// meta/shop.js
upgradeLevel(profile, id) → n;  upgradeMaxLevel(id);  upgradeCost(id, level) → number | null   // Preis der Stufe level+1, null = MAX
canBuyUpgrade(profile, id) → { ok, reason: null | 'max' | 'credits' | 'unknown', cost }
buyUpgrade(profile, id) → { ok, reason, cost, level }                     // mutiert profile
canBuyCharacter / buyCharacter(profile, id), canBuyWeapon / buyWeapon(profile, id)   // gleiche Rückgabe;
                                       // schon besessen → reason 'max'; buyCharacter wählt den Runner aus
buy(profile, kind, id)                 // kind 'upgrade' | 'character' | 'weapon' (ein Einstieg für die UI)
selectCharacter(profile, id) → boolean;  selectZone(profile, index) → boolean
computeMetaBonuses(profile) → MetaBonuses   // { add, pct, rerolls, revives, retention (Bonus-Anteil,
                                            //   gekappt auf retentionMax − deathRetention), weapons }
deathRetention(bonus), creditsOf, grantCredits(profile, n) → Kontostand, ownsCharacter, ownsWeapon,
characterCost, weaponCost, isArsenalWeapon, arsenalWeaponIds, selectedCharacterId, selectedZoneIndex,
zonesUnlockedOf, countAffordable
// meta/progression.js
applyRunResult(profile, summary, { now }) → RunReward   // idempotent je summary.runId (profile.lastRunId)
//   RunReward = { credits (gutgeschrieben), balance, heatBefore, heatAfter, zoneUnlocked: index | null,
//                 records: [{ key: 'time'|'kills'|'level'|'combo'|'credits', value, prev }],  // prev 0 = erster Run
//                 firstExtraction, firstBossKill, firstDeath, duplicate }
heatInfo(heat) → { creditsMul, enemiesPct, hpPct, speedPct, dmgPct }   // aus CONFIG.heat, ganze %
nextHeat(heat, outcome, daily);  RECORD_KEYS
// meta/views.js – fertige Anzeige-Modelle (Zahlen bleiben Zahlen, jede angezeigte Zahl hat ein …Text-Feld)
menuModel(profile) → MenuModel;  shopModel(profile) → ShopModel;  portalModel(world, profile?) → PortalModel
upgradeEffectText(id, level), heatLabel(heat) (kurz, Menü-Chip), heatDetail(heat) (vollständig),
heatStep(from, to) → HeatStep | null, nextThreat(world), characterBars(),
fmtInt '1.234', fmtNum, fmtSigned, fmtPct '16 %', fmtMul '×1,75', fmtTime '4:12'
```

```js
MenuModel = { credits, creditsText, heat, bestHeat,
  heatInfo: { creditsMul, enemiesPct, hpPct, speedPct, dmgPct, label, detail },
  character: { id, name, title, desc, color },
  characters: [Character],
  zone: { index, name, palette, bossName },
  zones: [{ index, name, palette, unlocked, selected, cleared, bossName,
            lockText /* 'Besiege OVERSEER', null wenn frei */, best: { time, credits, timeText, creditsText } }],
  shopBadge,     // Anzahl gerade bezahlbarer Käufe (Punkt am SHOP-Knopf)
  version }
Character = { id, name, title, desc, color, owned, selected, cost, costText, affordable,
  missing, missingText,                          // fehlende Credits (0 wenn besessen/bezahlbar)
  startWeapon: { id, name, icon, color }, bars: { hp, speed, power } }   // bars 0..1
ShopModel = { credits, creditsText,
  upgrades: [{ id, name, desc, icon, color, level, maxLevel, cost /* null = MAX */, costText, affordable,
               missing, missingText, effectNow /* '+16 % max. HP' | '–' */, effectNext /* null bei MAX */ }],
  characters: [Character],
  weapons: [{ id, name, desc, icon, color, owned, cost, costText, affordable, missing, missingText,
              evolution: { id, name, icon, color, requires: { id, name, icon } } }] }
PortalModel = { credits, creditsText, keepExtract, keepExtractText, keepDeath, keepDeathText,
  retentionPct /* ganze %, z. B. 35 */, heat, heatAfterExtract, heatAfterDeath, time, final, index, daily,
  nextThreat: null | { kind: 'mini' | 'zone', id, name, inSeconds },   // nur wenn binnen 60 s Sim-Zeit fällig;
                    // id = Schlüssel in CONFIG.bosses (2.0: 'hunter' / 'phalanx' nach bossState.miniCount)
  heatStep: HeatStep | null }      // heatStep(heat, heatAfterExtract); null bei Daily und Max-Heat
// keepDeath = ⌊credits × round(retention × 100) / 100⌋ – exakt wie getRunSummary (ganze Prozent)
HeatStep = { from, to, enemiesPct, hpPct, speedPct, dmgPct, creditsPct,   // Differenzen, ganze %
  riskText /* 'Gegner: +15 % Anzahl, +12 % HP, +3 % Tempo, +5 % Schaden' */, rewardText /* 'Credits +25 %' */, text }
```
- „Credits bei Tod“ im Shop zeigt den Gesamtwert inkl. der 30 % Basis („35 % Credits bei Tod“).
- Stat-Balken der Runner nur aus `characters[id].mods`: hp = maxHp / (1 − Panzerung/12), speed =
  Tempo, power = Schaden / Abklingzeit × √Fläche × Krit-Faktor × (1 + 0,25 × Anzahl); je Achse durch den
  besten Runner geteilt, quadriert, min. 0,12 (VEX 0,35/1/0,72 · NOVA 0,26/0,83/0,87 · KRAIT 1/0,75/1).
- Zone frei nur, wenn der Boss in einer bereits freigeschalteten Zone fällt (Daily kann keine Zone
  überspringen; `zoneBest[i].cleared` ebenso, das Menü zeigt gesperrte Zonen nie als geschafft); Rekorde des allerersten Runs kommen mit `prev: 0` (die UI zeigt sie nicht als Rekord).

### 13.5 UI – Entscheidungen

API und Screens: §8. Beim Bau festgelegt: gesperrter Runner im Karussell gedimmt mit Schloss, der
Preis-Knopf ersetzt dort den Startwaffen-Chip (gleiche Kartenhöhe beim Wischen); Level-Punkte unter dem
Shop-Icon (lange Namen passen bei 360 px); Shop deckend (Menü darunter nicht gezeichnet), Einstellungen
über dem gedimmten Menü mit angehaltenen Endlos-Animationen; Boss-Leiste: das weiße Schadensstück holt in
~320-ms-Schritten auf; Zahlen bleiben mit ihrer Einheit zusammen (geschützte Leerzeichen); Toasts warten
nicht unter dem Menü allein (sie erscheinen unter seiner oberen Leiste), wohl aber unter jedem anderen
Screen (`vr-toasts-held`). Truhen-Karten zeigen „NEU → Stufe 2“ bzw. „Stufe 1 → 3“ (`steps`); bei ≤ 680 px
Höhe steht das Truhen-Icon neben „TRUHE“ (ohne Untertitel), damit NEU MISCHEN ohne Scrollen passt.
Heat-Anstieg in Bernstein (Risiko und Lohn), nicht grün; Doppel-Tap-Schutz 400 ms für alle
Zwei-Tap-Bestätigungen; Pause mit WEITER unten in der Daumenzone; obere Hinweise treten während eines
Boss-Banners zurück; HUD-Chips unter 390 px ohne Beschriftung; `fmtPct` und Kartentexte mit geschützten
Leerzeichen („30 %“ bricht nie um, auch nicht in der Heat-Zeile des Portal-Screens); Kontostand im Menü ab
100.000 kompakt, damit der Heat-Chip daneben bei 360 px seine Wirkung ganz zeigt (gemessen bis HEAT 10 und
1,23M).

### 13.6 Engine/App – Entscheidungen

Ablauf und APIs: §7, Debug: §9. Beim Bau festgelegt: Meta-Schicht per dynamischem `import()` (ein
kaputtes Modul degradiert statt den Start zu blockieren; `modulepreload` in `index.html` spart den
Umweg); `runId` = Zeit + Zähler + Zufall (main.js); Extraktions-Verzögerung 1,0 s, 0,22 s vor der
Portal-Entscheidung (Bot: 0,7 s); Back auf dem Ergebnis-Screen → Menü; Kauf-Toasts nur außerhalb des
Shops (der Shop hat eigene Rückmeldung); Portal-Warnung als weiches Pulsieren statt hartem Flackern
(reduzierte Bewegung: 2 Hz); FPS-Anzeige im Menü ausgeblendet; Run-Gutschrift und Speichern im Frame des
Run-Endes, nicht erst nach der 1-s-FX; Back-Guard in jeder Run-Phase neu gesetzt; jeder Event-Verbraucher
einzeln abgesichert; eine verspätete Meta-Schicht wird übernommen; mehrere Fenster gleichen sich über
`syncProfile()` ab. Audio/Haptik kamen in Stufe 4 dazu: `audio.consume`/`haptics.consume` laufen in `frame()` je
in einem eigenen `try/catch` vor `events.clear()` (§15.1).

### 13.7 Tests

Siehe §11: `tests/sim.test.mjs` (24 Tests inkl. aller Stufe-2-Systeme, Balance-, Zonen- und
Wirtschafts-Tore) und `tests/meta.test.mjs` (43 Tests); `npm test` 67/67 grün, UI-Selbsttest 143/143 bei
360 × 740 und 390 × 844. Browser-Abläufe (headless, §11): Erststart →
Sofort-Run; Tod → Belohnung (30 %), Heat −1 (bei 0 geklemmt) → MENÜ; Portal → EXTRAHIEREN (100 %,
Heat +1) bzw. WEITERKÄMPFEN; Käufe per DOM-Klick (Upgrade, NOVA, Railgun) → nächster Run mit Boni;
Neuladen behält den Stand, kaputter Hauptschlüssel → Backup + Toast; JÄGER/Zonen-Boss/Truhe/finales
Portal → Zone 2 frei; `?bot=1` extrahiert bei Portal 3; zwei Fenster auf einem Spielstand (iframe: Kauf in B
→ A übernimmt ihn per `storage`-Event, Kauf in A → B sieht ihn beim Run-Start); Doppel-Tap kauft/verwirft
nie; Layouts 360×740, 390×844, 430×932 und Desktop-Spalte.

## 14. Stufe 3 – wie gebaut (Retention & faire Monetarisierung)

Stand v0.3.0. Bei Widerspruch zu §1–§13 gilt dieser Abschnitt; die Schnittstellen sind zusätzlich in §2–§12
eingetragen. Inhalte und Zahlen stehen in `src/config.js` (`daily`, `login`, `missions`, `mining`, `pass`,
`cosmetics`, `achievements`, `products`, `ads`, `shop.upgrades.mining`, `targeting.dailyView`). Alle
Meta-Module bleiben rein (Zeit `now` in ms wird übergeben, kein `Date`/`Math.random` in `src/meta`); Dienste
(`src/services`) dürfen DOM und Zeit nutzen. Grundsatz **fair**: Werbung immer freiwillig (außer dem seltenen
Interstitial nach einem Tod), keine künstliche Dringlichkeit (keine Timer oder Streichpreise im Angebot, keine
Streak, die verfällt), keine Bezahlschranke vor Spielinhalten, nichts Käufliches in der Daily, Demo-Käufe klar
als Test beschriftet.

### 14.1 Spielablauf

- **Tage:** Tagesbonus und Missionen wechseln um Mitternacht **lokaler** Zeit (Zonen-Offset des jeweiligen
  Zeitpunkts); Daily Challenge und Pass-Saisons rechnen in **UTC**. Jeder Tageszustand läuft nur vorwärts
  (`login.lastDay`, `missions.day`, `daily.lastRewardDay`, `mining.lastAt`, `pass.season`): eine vorgestellte
  Uhr zahlt nur früher – danach zahlt nichts Neues, bis die echte Zeit aufgeholt hat –, eine zurückgestellte
  zahlt nichts doppelt. Bewusst keine Toleranz für große Uhr-Korrekturen (jede Toleranz wäre durch Hin- und
  Herstellen ausnutzbar).
- **Erster Start bleibt unangetastet:** Die Sitzung des allerersten Starts (`stats.runs === 0` beim Booten)
  öffnet bis zum lokalen Tageswechsel **kein** Fenster von selbst (weder Tagesbonus noch Angebot); der erste
  Run startet sofort (Zone 1, VEX), sein Tod erklärt die 30 %-Regel, statt eine Wiederbelebung anzubieten;
  ein Interstitial ist in den ersten Runs ohnehin ausgeschlossen, und das Ergebnis des allerersten Runs bietet
  kein CREDITS VERDOPPELN an (es erklärt die 30 %-Regel). Ein frischer Spielstand holt gekaufte Produkte still
  zurück (`purchases.restore()`, ohne Dialog, ohne Toast) – ebenso ein aus dem Backup oder mit Fehlern
  geladener und einer, dem ein Kauf fehlt, den der Store besitzt (Werbefrei, Starterpaket, Pass der laufenden
  Saison). Geschenk- und ANGEBOT-Knopf im Menü sind sichtbar, öffnen aber nichts von selbst.
- **Automatische Fenster:** höchstens eins pro Menü-Besuch, 0,45 s nach dem Öffnen des Menüs, nie für den Bot,
  nie über Shop, Einstellungen oder einem Sheet: der Tagesbonus, wenn abholbar (einmal je lokalem Tag und
  Sitzung), sonst einmalig das Starterpaket nach dem `products.starter.offerAfterRuns`-ten Run (gilt als gezeigt,
  auch wenn sofort geschlossen; danach verkauft es nur noch der PREMIUM-Tab – kein Dauer-Hinweis). Das Angebot
  kommt nie im Menü-Besuch direkt nach einem Interstitial (Werbung und Verkauf nie direkt hintereinander; es
  bleibt ungezeigt und kommt beim nächsten Besuch), der Tagesbonus als Geschenk schon. Solange kein Back-Guard
  liegt (§7), wartet das Fenster auf den ersten Tipp bzw. die erste Taste und kommt 0,45 s danach.
- **Daily Challenge:** Seed `daily-YYYY-MM-DD` (UTC); Runner und Zone rotieren per UTC-Tagesindex (die Zone
  rückt je vollem Runner-Zyklus einen Schritt extra: alle 9 Paare in 9 Tagen) und sind „geliehen“, auch wenn
  nicht gekauft/freigeschaltet. `createWorld({ daily: true })` erzwingt Heat 0 und `meta: null` (keine Shop-Boni,
  keine Arsenal-Waffen); das Auto-Zielen nutzt den festen Ausschnitt `targeting.dailyView` (400 × 710), damit
  gleicher Seed + gleiche Eingaben auf jedem Bildschirm denselben Run ergeben; der Skin ist nur Optik. Punkte
  nach `daily.score` (Kill 2, Sekunde 15, Level 100, Mini-Boss 1.500, Zonen-Boss 5.000, Extraktion 3.000;
  gemessen: Extraktion bei 2:00 / 3:00 / 4:00 ≈ 7.200 / 11.400 / 14.100, ein Run durch den Zonen-Boss
  ≈ 20.000–27.000 – die Extraktion ist etwa eine Minute Punkte wert, „noch eine Minute?“ bleibt eine Frage).
  Beliebig viele Versuche; lokale Bestenliste je UTC-Tag (beste `boardSize` eigene Versuche, Verlauf
  `historyDays` Tage); ein Run zählt für den Tag seines Seeds (auch über Mitternacht UTC). Die Belohnung
  (`daily.reward` Credits + `daily.passXp`) gibt es nur für den ersten beendeten Daily-Run eines UTC-Tages nach
  `daily.lastRewardDay`. Daily-Runs ändern weder Heat noch Zonen-Freischaltungen, zählen aber für Statistik,
  Missionen, Sammelbuch, Erfolge und Pass. In der Daily gibt es **keine** Werbe-Wiederbelebung, keine
  Werbe-Rerolls (`grantRerolls` gibt 0) und kein Interstitial; CREDITS VERDOPPELN geht (Credits, nie Punkte).
  NOCHMAL/NEUSTART starten wieder die Daily.
- **Tagesbonus:** 7-Tage-Zyklus (`login.rewards`), kumulativ – ein verpasster Tag setzt nichts zurück; ein
  Abholen je lokalem Tag. Fenster mit 7 Feldern (heute hervorgehoben, Tag 7 groß), ABHOLEN zählt hoch; der
  Geschenk-Knopf neben SHOP öffnet es jederzeit, solange etwas abholbar ist.
- **Tagesmissionen:** 3 je lokalem Tag, deterministisch aus dem Tag gezogen (Stufe 0..2 je Tag), Fortschritt
  über alle Runs des Tages (`sum`) oder als Bestwert eines Runs (`max`). Statistik je Mission aus der
  RunSummary: `kills`, `extractions`, `level`, `time`, `miniBossKills`, `bossKills`, `creditsKept`,
  `bestCombo`, `evolutions` (Anzahl), `runs` (1), `chestsOpened`, `dailyRuns`, `extractHeat` (Heat des Runs bei
  Extraktion, sonst 0). Die Heat-Mission kommt erst ab `max(heat, bestHeat) ≥ minHeat` und solange ihre
  leichteste Stufe ≤ Heat + 1 ist; Stufen nur bis Ziel ≤ Heat + 1 (Heat = aktuelle Heat des nächsten Runs, eine
  Extraktion entfernt, nie drei; gilt auch für den Tausch). Die Zonen-Boss-Mission kommt erst nach dem ersten
  besiegten Zonen-Boss (`stats.bossKills ≥ minBossKills` = 1). Gezogen wird vor der Heat-Änderung des Runs (so
  wie das Menü es zeigte). Erfüllt → einmal gutgeschrieben (Credits + `missions.passXp`) und im Ergebnis als
  Zeile gezeigt. 1 Gratis-Tausch je Tag (nur offene Missionen; zwei Taps wie beim Kaufen; ein Tausch bringt nie
  eine schwerere Stufe). Ziele gemessen: Stufe 0 ≈ ein gewöhnlicher Run eines neuen Spielers, Stufe 1 ≈ ein
  normaler Tag, Stufe 2 ≈ ein guter Tag (≈ 500 Credits/Tag für einen regelmäßigen Spieler, ≈ 230 für einen
  neuen – seit die Zonen-Boss-Mission auf den ersten Zonen-Boss wartet etwas mehr, nicht neu gemessen).
- **Mining-Bot:** `mining.rate[Stufe]` Credits/h (Upgrade `mining`; wirkt nie im Run; eine höhere Stufe gilt
  auch für schon Gesammeltes), voll nach `mining.capHours` h, auch bei geschlossenem Spiel. Er startet beim
  ersten Laden (ein neues oder migriertes Profil bekommt kein 8-h-Geschenk aus der Vergangenheit). Abholen
  im Menü (Streifen unter dem Kontostand, der Betrag fliegt in die Credits): `lastAt` rückt nur um die bezahlte
  Zeit vor (kein Bruchteil geht verloren), ein voller Speicher setzt ihn auf jetzt. Uhr zurückgedreht → für
  diese Lücke nichts („pausiert“), Sprünge nach vorn deckelt die Kapazität.
- **Fast-geschafft** (`nearMissNotes`, höchstens 3, in dieser Reihenfolge): neuer Tagesrekord in der Daily
  (`record`); Boss in der Leiste mit ≤ 25 % HP beim Tod („OVERSEER hatte nur noch 7 % HP“); Tod bei offenem
  Portal oder ≤ 15 s davor („Das Portal war offen – du hättest alles behalten“ / „Das nächste Portal war nur
  10 s entfernt“); ein Rekord zu ≥ 85 % (Zeit, Kills, Level, Combo bzw. Tagespunkte); Kontostand ≥ 75 % des
  günstigsten offenen Kaufs („Noch 20 Credits bis Schmuggler-Chip“) und der Rest höchstens etwa zwei Runs
  (Stufe 4: ≤ 2 × max(Credits dieses Runs, Durchschnitts-Run, 100) – sonst kämen späte Kernboost-Stufen Wochen
  zu früh); `info` „Jetzt bezahlbar: …“. Die beiden
  Tod-Notizen nie nach RUN AUFGEBEN. main.js ergänzt die Erklärung beim ersten Tod, „Saison n vorbei: k
  Pass-Belohnungen erhalten“ und die Speicher-Warnung. Die Notizen stehen im Kopf des Ergebnisses (ohne
  Scrollen sichtbar), NOCHMAL bleibt in der Daumenzone.
- **Sammelbuch:** 29 Einträge – Waffen 6, Evolutionen 6, Passive 8, Gegner 9 (5 Typen, JÄGER, 3 Zonen-Bosse).
  2.0: 32 – Gegner 12 (+ FUNKE, WEBER, TEMPEST; Hinweis „Besiege ihn im ION-STURM“ für Typen nur einer Zone, §18).
  Freigeschaltet: Waffe/Passiv einmal im Run gehabt, Evolution erreicht, Gegner einmal besiegt; Gegner tragen
  Sterne ★ / ★★ / ★★★ bei 1 / 100 / 1.000 Kills (kumulativ). % je Kategorie und gesamt (abgerundet, 100 erst
  komplett); gesperrt = „???“ mit einem Hinweis, der den Eintrag nicht verrät („Im Shop-Arsenal kaufen
  (1.500 Credits)“). Ein migriertes Profil beginnt leer (Stufe 2 speicherte keine Einzeldaten).
- **Erfolge:** 26 (`CONFIG.achievements`), Belohnung beim Freischalten (Credits; „Phantom“ zusätzlich den Skin
  „Veteran“). Geprüft nach jedem Run, Kauf, Abholen, Verdoppeln und beim Start: ein Stufe-2-Spieler bekommt
  seine schon erreichten Erfolge beim ersten Start nachgezahlt (Toast für den ersten, dann „+N weitere
  Erfolge“). „Im Fluss“ (×100-Combo) fällt meist im ersten Run; „Unaufhaltsam“ braucht ×500 (×300 fiel
  ebenfalls schon im ersten Run).
- **Battle Pass:** Saisons à `pass.seasonDays` Tage ab `pass.epoch` (UTC, Saison 1 beginnt dort), 30 Stufen,
  Stufe = ⌊XP / `xpPerTier`⌋ (XP über Stufe 30 bleibt stehen). Pass-XP aus Runs (`pass.runXp`: 8 je Minute,
  0,015 je Kill, Extraktion 25, Mini-Boss 15, Zonen-Boss 40), Missionen (50), Tagesbonus (Felder 3/5/7) und
  Daily (80). Gratis- und Premium-Spur; Premium = Kauf `pass` für die laufende Saison. Abholen einzeln (eine
  Stufe ohne Spur = beide Spuren) oder ALLE ABHOLEN. Ein neues/migriertes Profil übernimmt die laufende
  Saison ohne Auszahlung. Saisonwechsel: erst die neue Saison setzen, dann die erreichten, offenen Belohnungen
  der gespeicherten Saison auszahlen (Premium nur, wenn gekauft; bei mehreren übersprungenen Saisons nur die
  gespeicherte), XP und Abholungen beginnen neu; eine Saison läuft nie rückwärts. Gemessen: ein regelmäßiger
  Spieler (3 Runs/Tag + Missionen + Bonus + Daily ≈ 650 XP/Tag) erreicht Stufe 30 nach ≈ 17 Tagen, mit einem
  Run am Tag ≈ Stufe 23 zum Saisonende, ein neuer Spieler ≈ 14. Jede Saison nutzt dieselben Belohnungstabellen:
  ein Skin, den der Spieler schon besitzt, steht vor dem Abholen als „BESITZT DU · +300 Credits“ in der Zelle
  und zahlt `cosmetics.duplicateCredits`; PREMIUM FREISCHALTEN verspricht nur noch nicht besessene Skins
  (`premiumNewSkins`, sonst „Mehr Credits pro Stufe“). Ein Premium-Pass, dessen Kauf erst nach dem Ende seiner
  Saison bestätigt wird, zählt vor dem Saisonwechsel: der Wechsel zahlt die erreichten Premium-Belohnungen
  dieser Saison aus; ein neuer Kauf (`restored: false`) einer Saison, die das Profil schon ohne Premium
  beendet hat (Kauf erst später abgeschlossen, Profil der Uhr voraus), gilt für die laufende Saison; ein
  Wiederherstellen verschiebt nie eine alte Saison.
- **Skins (bis 2.0.4 rein kosmetisch; 2.1: fünf Skins geben einen Bonus im Run, §31):** Schiff- und Spurfarbe ersetzen die Charakterfarbe. Quellen: Pass (gratis
  Synthwave/Toxin/Kryo, premium Gold-Chrom/Inferno/Void/Prisma), Starterpaket (Starter-Chrom), Erfolg
  (Veteran), Shop für Credits (Abendrot 6.000, Matrix 12.000, Polarlicht 25.000 und die Sammler-Skins Kobalt
  50.000, Hochspannung 100.000, Hologramm 200.000 – Credit-Abfluss, wenn die Upgrades voll sind; 2.1: neue Preise, §31). Ein gekaufter Skin (und der des Starterpakets) wird gleich angelegt, verliehene nicht;
  doppelte zahlen `cosmetics.duplicateCredits`. Auswahl im Shop-Tab SKINS; das Menü zeigt den gewählten Runner
  in Skin-Farbe; der Renderer baut das Skin-Schiff beim Run-Start vor.
- **Werbung (Mock, fair):** Rewarded, immer freiwillig, jeder Werbe-Knopf mit kleinem Video-Symbol (mit
  Werbefrei ohne): **Wiederbeleben** (1× pro Run, erst nach dem Phönix, nicht in der Daily, nicht nach RUN
  AUFGEBEN, nie im allerersten Run, nie für den Bot; Angebot `ads.reviveSeconds` s mit Countdown-Ring,
  WIEDERBELEBEN und NEIN, DANKE gleich groß; weiter mit 50 % HP), **Credits verdoppeln** (Ergebnis, behaltene
  Credits ×2, einmal je `runId`, nie nach dem allerersten Run; danach rechnet main.js die Fast-geschafft-Notizen
  gegen den neuen Kontostand neu), **Gratis neu mischen** (Level-up/Truhe ohne Rerolls, `ads.rerollsPerRun` je
  Run, nie in der Daily). Ein vorzeitig geschlossenes Video gibt nichts. **Interstitial:** der Zähler
  `ads.runsSinceInterstitial` steigt um 1 je gutgeschriebenem Run (in `applyRunResult`) und fällt auf 0, wenn
  eins gezeigt wird (vor dem Zeigen); fällig nur nach einem Tod, nicht in der Daily, nicht mit Werbefrei, nicht
  für den Bot, wenn mindestens `ads.interstitialMinRuns` Runs vor diesem beendet sind und der Zähler
  ≥ `ads.interstitialEvery` ist – also frühestens nach Run 4, danach höchstens alle 3 Runs, nie nach einer
  Extraktion. Es erscheint beim Verlassen des Ergebnisses (NOCHMAL/MENÜ), nie darüber; ✕ jederzeit (nach
  300 ms). **Werbefrei:** keine Interstitials, Rewarded-Belohnungen sofort ohne Video (zählen nicht als
  gesehenes Video in `stats.adsWatched`).
- **Käufe (Mock):** Werbefrei (einmalig), Starterpaket (einmalig: 20.000 Credits + Skin „Starter-Chrom“; 2.0: vorher 2.000),
  Premium-Pass (je Saison). Der Demo-Dialog sagt „Testkauf – es wird nichts berechnet“; KAUFEN (TESTKAUF)
  wirkt erst 400 ms nach dem Öffnen, der Fokus startet auf ABBRECHEN; Enter startet nie einen Kauf. Beim
  Premium-Pass nennen Dialog und PREMIUM-Tab die Saison und ihre Restlaufzeit als feste Angabe („Saison 1 · noch
  26 Tage“, kein laufender Timer) und in den letzten 3 Tagen einer Saison, was der Pass dann noch bringt („Gilt
  nur bis Saisonende: schaltet 4 Premium-Belohnungen der erreichten Stufen frei – Saison 2 braucht einen neuen
  Pass.“). Die Käufe liegen getrennt vom Spielstand
  (`voidrunners.mockstore`, wie bei einem Store); „Käufe wiederherstellen“ in den Einstellungen und das stille
  Wiederherstellen bei einem frischen Spielstand holen sie zurück (die Gutschrift ist je Profil idempotent – das
  Starterpaket auf einem neuen Profil zahlt seine Credits einmal neu). Das Angebot hat keinen Timer und keinen
  Streichpreis; Echtgeld-Artikel tragen nie rote Punkte.
- **Release-Sicherheit:** Cheats, Cheat-Panel, die Profil-Debug-Tasten (C, D, N, P), die Debug-Uhr,
  `?bot`/`?seed`/`?dpr` und `window.__vr` gibt es nur auf Entwicklungs-Hosts (`core/host.js`: `localhost`,
  `127.0.0.1`, `[::1]`, `*.localhost`, `file:`) – nie in einer nativen App-Hülle: Capacitor liefert die App
  von `capacitor://localhost` (iOS) bzw. `https://localhost` (Android) und setzt `window.Capacitor` vor jedem
  Seiten-Skript. Anderswo zeigen `?debug=1` und das 5×-Tippen auf die Versionsnummer nur die lesende
  Leistungsanzeige (FPS, Frame-Zeit).
- **Zeitformat und Begriffe:** „m:ss“ (Ergebnis, Pause, Missionen, Bestenliste), nur der laufende HUD-Timer
  „mm:ss“; Countdowns „45 s“ | „12:05 min“ | „3:12 h“ | „3 Tage“. Der Knopf heißt „NEU MISCHEN“, das Upgrade
  „Neu mischen“ („+1× Neu mischen pro Run“).

### 14.2 Zeit und Host – `src/core/time.js`, `src/core/host.js` (rein)

```js
// core/time.js – Date nur als Kalender für ein übergebenes ms, nie Date.now()
DAY_MS, HOUR_MS, MINUTE_MS
dayKey(ms, { utc = false } = {}) → 'YYYY-MM-DD'   // lokal mit dem Zonen-Offset DIESES Zeitpunkts (Sommerzeit,
                                                  // halbe Stunden, Zonenwechsel); ungültig → '1970-01-01'
dayIndex(key) → n | NaN;  isDayKey(v);  keyOfIndex(n);  daysBetween(fromKey, toKey) → n | NaN
msUntilNextDay(ms, { utc = false } = {}) → ms > 0  // lokal über Sommerzeit-Wechsel (23/25 h, übersprungene Tage)
formatCountdown(ms) → '45 s' | '12:05 min' | '3:12 h' | '3 Tage'    // Sekunden aufgerundet, ab 48 h Tage
// core/host.js
isDevHost(loc = location, win = window) → boolean  // Release-Sicherheit (§14.1), wirft nie
```

### 14.3 Simulation – Ergänzungen (`src/game`)

- `createWorld({ daily: true })` erzwingt Heat 0 und `meta: null` (traut dem Aufrufer nicht) und zielt im
  festen `CONFIG.targeting.dailyView` (400 × 710). Test: ein Bot-Run bis 5:30 mit 3 Bossen und ein Run mit
  geskripteten Eingaben ergeben in den Sichten 400 × 710 / 866 / 933 identische Summaries und Positionen.
  Auf hohen Handys werden Gegner im äußersten oberen/unteren Band in der Daily nicht automatisch anvisiert.
- `createWorld({ skin })`: `{ color, trail } | null` → `player.color`, `player.trailColor` (nur `#rgb` /
  `#rrggbb`; Standard die Charakterfarbe, ein Skin ohne Spur nutzt seine Schiffsfarbe); ändert den Run nicht.
- `grantRerolls(world, n = 1) → gewährt` (höchstens `ads.rerollsPerRun` je Run, in der Daily 0),
  `canAdReroll(world)`, `adRerollsLeft(world)`, `world.adRerolls`.
- `getRunSummary().deathContext` (§5.8): `{ portalOpen, nextPortalIn (0,1-s-Schritte, null = keins geplant),
  boss: null | { name, title, kind, hpFrac } }` bei `outcome 'dead'`, sonst `null`.
- Eine von einem Boss ausgelöste Singularität-Mine detoniert sofort (Bosse lassen sich nicht ziehen).
- Arsenal-Feinschliff (Railgun-Abfall 0,6, L2 +10, Ionen-Lanze +0,15; Minen L2 +4, L3 Radius +8, Singularität
  +20 Schaden / +22 Radius), geprüft mit einem DPS-Tor (eine Waffe allein, relativ zu Plasma/Blitzkette:
  Horde 0,7–1,75, Boss 0,15–1,5, evolvierte Horde ≥ 1,5 × Stufe 5). Folge für Stufe-2-Tore: maximales
  Meta-Profil 586 s Überleben, OVERSEER in 22,0 s – alle Tore grün.
- **Grenze:** Runs sind nur innerhalb einer JavaScript-Engine bitgleich (`Math.sin/cos/atan2/exp/log`
  unterscheiden sich zwischen Node 24 und Chrome im letzten Bit; derselbe Daily-Seed ergab 657 bzw. 718 Kills
  nach 150 s). Gegnertypen und Spawn-Zeiten, Portal- und Boss-Zeitplan kommen auf jedem Gerät aus dem Seed.
  Eine Online-Bestenliste, die Runs per Replay prüft, bräuchte deterministische Trigonometrie.

### 14.4 Profil v2 (Migration 1 → 2 in `meta/profile.js`; Version 3 seit 2.0: §26)

```js
{ …v1, version: 2,
  upgrades: { …, mining: 0 },                  // 16 Shop-IDs
  name: null,                                  // Anzeigename (Bestenliste), 3–16 Zeichen; main.js setzt 'RUNNER-' + 4 Ziffern
  lastSeenAt: 0,                               // ms, größter je gesehener Zeitpunkt (Uhr-Schutz, `now` der Views)
  daily: { lastRewardDay: null, days: 0, boards: { [utcDay]: [entry] }, best: { [utcDay]: score } },
  login: { lastDay: null, claims: 0 },         // claims % 7 = nächstes Feld (0-basiert)
  missions: { day: null, list: [{ id, tier, progress, done }], swaps: 0 },
  mining: { lastAt: 0 },                       // ms, ab hier wird gesammelt (0 = beim Laden auf jetzt)
  collection: { weapons: { id: true }, evolutions: { id: true }, passives: { id: true }, enemies: { [type]: kills } },
  achievements: { [id]: unlockedAtMs },        // ≥ 1, nur bekannte IDs
  pass: { season: 0, xp: 0, premium: false, claimed: { free: [], premium: [] } },   // Stufen-Nummern
  cosmetics: { owned: ['default'], selected: 'default' },
  purchases: { noads: false, starter: false, passSeasons: [] },
  ads: { runsSinceInterstitial: 0, offerShown: { starter: false }, doubled: null /* letzte runId */ },
  seen: { missions: localDay | null, achievements: n, collection: n },   // Menü-Badges: zuletzt angesehen
  stats: { …v1, dailyRuns, loginClaims, missionsDone, adsWatched } }
// entry = { score, time, kills, level, extracted, characterId, zoneIndex, at, name }
```
Normalisierung wie v1 (wirft nie, löscht nie Daten, neues Objekt): Tages-Schlüssel nur echte Daten; Boards je
Tag auf `daily.boardSize` gekappt, nur die `daily.historyDays` jüngsten Tage, `best` nie unter dem Board-Besten;
Missionen nur bekannte IDs, ohne Doppelte, höchstens `perDay`, Stufe/Fortschritt geklemmt; `mining.lastAt` 0 →
`now`; `lastSeenAt = max(gespeichert, updatedAt, now)`; Pass-Stufen ganzzahlig 1..30, `premium` auch wahr, wenn
die Saison gekauft ist; `cosmetics.selected` nur Besessenes; `__proto__`-Schlüssel ignoriert. Neuere Versionen
behalten unbekannte Felder und IDs. Erfolgs-Werte (`achievements[i].stat`): `extractions`, `kills`,
`miniBossKills`, `evolutions`, `creditsEarned` (= `stats.*`), `zoneClear<i>` (= `zoneBest[i].cleared`),
`bestHeat`, `bestCombo`, `bestLevel`, `bestTime` (= `bestHeat`, `best.*`), `collectEvolutions` (gesammelte
Evolutionen), `charactersOwned` (inkl. freiem Runner), `collectionPct`, `dailyDays` (= `daily.days`),
`loginClaims` (= `login.claims`).

### 14.5 Meta-Module (`src/meta/*`, rein)

```js
// daily.js
dailyInfo(now) → { day, seed, characterId, zoneIndex, endsInMs, title }   // title 'DAILY 03.11.'
dailyScore(summary) → { score, parts: [{ key, label, value, points, valueText, pointsText }] }   // immer alle 6
recordDaily(profile, summary, now) → { day, score, best, prevBest, isBest, rank, board, reward: { credits, passXp } | null }
dailyDayOf(summary, now), dailyBoard(profile, day) → [entry], dailyBest(profile, day), dailyRewardDue(profile, day)
// login.js
loginStatus(profile, now) → { claimable, dayInCycle (1..7), claims, today, nextInMs, nextInText,
                              rewards: [{ day, credits, passXp, claimed, today, text }] }
claimLogin(profile, now) → { ok, reward: { credits, passXp } | null, dayInCycle, achievements };  loginReward(index)
// missions.js
ensureMissions(profile, now) → list            // zieht die Missionen des lokalen Tages, falls neu (füllt beschädigte auf)
missionView(profile, now) → [{ id, text, icon, progress, target, done, reward, passXp, pct, progressText, rewardText }]
applyRunToMissions(profile, summary, now) → [{ id, text, reward, passXp }]   // neu erfüllte (gutgeschrieben)
swapMission(profile, index, now) → boolean;  swapsLeft(profile, now);  missionsDay(profile, now)
missionStat(summary, stat);  draftMissions(profile, day)
// mining.js
miningStatus(profile, now) → { amount, rate, capacity, fullInMs, level, pct, full, paused, elapsedMs, capMs }
claimMining(profile, now) → amount;  miningRate(level);  miningLevel(profile)
// nearmiss.js
nearMissNotes(profile, summary, reward) → [{ text, kind: 'near' | 'record' | 'info', icon }]   // ≤ 3
// rewards.js – der einzige Weg für Belohnungen
grantReward(profile, { credits?, passXp?, skin? }, now) → { credits, passXp, skin, duplicate, tierUps }
applyPurchase(profile, id, now, { season, restored }?) → { ok, id, changed, reward }   // idempotent (onGrant + restore);
//   restored wird an grantPremium durchgereicht, wie der Dienst es meldet (nie „fehlt“ → false machen)
markOfferShown(profile, id = 'starter') → boolean;  offerDue(profile) → 'starter' | null;  isNoAds(profile)
// collection.js
collectionEntries() → [29 × { category, id, name, desc, icon, color, title, shape }];  COLLECTION_CATEGORIES, STAR_KILLS
updateCollection(profile, summary) → [{ category, id, name, icon, color }]   // neu freigeschaltet
collectionView(profile) → { pct, unlocked, total, categories: [{ id, name, icon, pct, unlocked, total,
  entries: [{ id, name, desc, icon, color, title, shape, unlocked, hint, stars, maxStars, kills, killsText, nextStarAt }] }] }
collectionPct(profile), collectionCount(profile, category?), starsFor(kills)
// achievements.js
checkAchievements(profile, now) → [{ id, name, desc, reward, rewardText, icon }]   // neu, Belohnung bezahlt
achievementsView(profile) → [{ id, name, desc, icon, unlocked, unlockedAt, progress, target, pct, progressText, reward, rewardText }]
//   reward/rewardText: was der Erfolg zahlt; erhalten nur noch der Skin, den er gab (2.0.4: kein Betrag, §30)
achievementCounts(profile) → { unlocked, total, ready };  achievementValue(profile, stat);  isAchievementUnlocked(profile, id)
// battlepass.js
seasonInfo(now) → { season, startsAt, endsAt, endsInMs };  seasonBounds(season);  tierForXp(xp)
syncSeason(profile, now) → { rolledOver, granted: [{ tier, track, credits?, skin?, text, result }], season, endedSeason }
addPassXp(profile, xp, now) → { xp, added, tier, tierUps, sync }
claimPass(profile, now, tier?, track?) → [{ tier, track, credits?, skin?, text, result }]   // ohne tier: alle offenen
grantPremium(profile, season?, now, { restored }?) → boolean;  runPassXp(summary) → n
//   trägt die Saison VOR dem Saison-Sync in purchases.passSeasons ein (ein über die Saisongrenze bestätigter Kauf
//   zahlt beim Wechsel ihre Premium-Spur); nur restored === false (neuer Kauf auf diesem Gerät) einer Saison, die das
//   Profil schon ohne Premium beendet hat, zählt für die laufende Saison – ein Restore (true/fehlt) nie
passView(profile, now) → { season, startsAt, endsAt, endsInMs, tier, maxTier, xp, xpInTier, xpPerTier, xpToNext, pct,
  maxed, premium, claimable, premiumLocked, premiumNewSkins, tiers: [{ tier, free, premium, freeText, premiumText,
  freeClaimed, premiumClaimed, freeClaimable, premiumClaimable, reached, freeOwned, premiumOwned }] }
//   ändert nichts, zeigt den Stand nach syncSeason; freeOwned/premiumOwned = der Skin der Stufe gehört dem Spieler
//   schon (auch durch eine anstehende Saison-Auszahlung) – Abholen zahlt duplicateCredits, freeText/premiumText
//   sagen es („Skin „Gold-Chrom“ – besitzt du (+300 Credits)“); premiumNewSkins = Premium-Skins der Saison, die ihm
//   noch fehlen
// cosmetics.js
SKIN_IDS, ownedSkins(profile), ownsSkin(profile, id), grantSkin(profile, id, now?) → { ok, duplicate, credits }
selectSkin(profile, id) → boolean, selectedSkinId(profile), skinCost(id), canBuySkin(profile, id)
buySkin(profile, id) → { ok, reason: null | 'owned' | 'credits' | 'unknown' | 'notForSale', cost, level }
skinFor(profile) → { color, trail } | null;  skinsView(profile) → ShopModel.skins;  isRewardSkin(id) → boolean
rewardText(reward, { owned }?) → '1.500 Credits + Skin „Veteran“' (owned: '… – besitzt du (+300 Credits)')
// shop.js (erweitert): buy(profile, 'skin', id) → cosmetics.buySkin; computeMetaBonuses ignoriert effect.mining;
//   countAffordable (SHOP-Punkt) zählt keine Skins
// progression.js (erweitert)
applyRunResult(profile, summary, { now, hints = false }) → RunReward   // idempotent je runId wie bisher
//   RunReward (Stufe 2, §13.4) += { runId, balanceBefore, bonusCredits (Missionen, Daily, Erfolge, Saisonende:
//   balanceBefore + credits + bonusCredits = balance), missions, achievements, collectionNew, passXp (alles aus
//   diesem Ergebnis), passTierUps, passTier, passSeason: null | { endedSeason, season, granted },
//   daily: recordDaily(…) | null, notes (Erklärung beim ersten Tod mit hints: true + nearMissNotes),
//   adDouble: { available, credits, done } }
//   Reihenfolge: Saison-Sync → Missionen des Tages ziehen → Stufe-2-Teil → Missionen → Daily → Sammelbuch →
//   Run-Pass-XP → Erfolge → ads.runsSinceInterstitial + 1 → Notizen
applyAdDouble(profile, reward, { ad = true }?) → { ok, credits, balance, achievements }   // einmal je runId und
//   je Reward-Objekt; aktualisiert reward.balance/adDouble; ad: false (Werbefrei) zählt kein Video
noteRewardedAd(profile) → n;  noteInterstitial(profile)
refreshMeta(profile, now) → { season, achievements }   // Uhr-Schutz, Mining-Start, syncSeason, ensureMissions, Erfolge
//   – der Tageszustand läuft auf dem übergebenen now (jeder Block läuft nur vorwärts, §14.1); lastSeenAt ist nur
//   Buchführung und der Ersatz für ein ungültiges now (ein vorgestelltes updatedAt friert keinen Tag ein)
markSeen(profile, 'missions' | 'achievements' | 'collection', now) → boolean   // Menü-Badge gelesen
// views.js (erweitert; jede Zahl mit …Text, deutsche Formate, pct ganze %, 100 nur wenn komplett)
menuModel(profile, now?, products?) += { daily: { title, day, characterId, characterName, characterColor, zoneIndex, zoneName,
  zoneColor, endsInMs, endsInText, best, bestText, played, attempts, rewardAvailable, rewardText },
  login: { claimable, dayInCycle }, missions: { done, total, badge }, mining: { amount, amountText, pct, full, rate,
  rateText, capacity, capacityText, fullInMs, fullInText, paused }, pass: { season, tier, maxTier, pct, claimable,
  premium, maxed }, collectionPct, collectionBadge, achievements: { unlocked, total, badge },
  offer: null | { id: 'starter', name, desc, price } }   // 2.0: price = productPrice – ohne Store-Preis kein Angebot
shopModel(profile, products?, now?) += { skins: [{ id, name, desc, color, trail, owned, selected, source, sourceText,
  cost, costText, affordable, missing, missingText }], premium: [{ id, name, desc, price, type, owned, ownedText, restorable,
  blocked, blockedText, credits, season, endsAt, endsInMs, validText, lateText }] }   // season … lateText nur beim Pass
  // (sonst null): validText 'Saison 1 · noch 26 Tage' (feste Angabe), lateText nur ungekauft in den letzten 3 Tagen
  // der Saison; 2.0 blocked / blockedText = productBlock (nicht kaufbar, Text statt Kaufknopf)
productPrice(id, products?) → string   // 2.0: mit Store-Liste nur deren Preis ('' = fehlt: nie geraten), ohne Liste CONFIG
productBlock(profile, id, now?, products?) → null | { reason: 'boost' | 'store', until, text, short }   // 2.0: Booster-Grenze
  // ('Höchstens 56 Tage im Voraus – wieder kaufbar ab 11.12.', rewards.boostFullUntil) / kein Store-Preis;
  // 2.0.1 short = die kurze Zeile des Shops bei einem abgelehnten Kauf ('Wieder kaufbar ab 11.12.')
dailyModel(profile, now) → { title, day, seed, endsInMs, endsInText, character: { id, name, title, color, borrowed },
  zone: { index, name, palette, bossName, borrowed }, board: [{ rank, score, scoreText, time, timeText, kills, killsText,
  level, extracted, characterId, characterName, at, name }], best, bestText, played, attempts, rewardAvailable,
  reward: { credits, passXp, text }, rules: [{ key, label, text }], rulesText }
missionsModel(profile, now) → { day, list: missionView(…), swapsLeft, done, total, resetInMs, resetInText }
loginModel(profile, now) = loginStatus;  dailyScoreModel(summary) → { score, scoreText, parts }
upgradeEffectText('mining', level) → '30 Credits/h' (auf jeder Stufe);  upgradeEffectText('reroll', 1) → '+1× Neu mischen'
```
Zirkuläre Importe (z. B. `rewards.js` ↔ `battlepass.js`) nur mit Funktionsdeklarationen, keine Aufrufe auf
Modulebene.

### 14.6 Dienste (`src/services/*`, feste Schnittstellen, Mock)

```js
// ads.js
createAdService({ isNoAds() → boolean, onShow?(kind, placement), onClose?(kind, result), root = document.body }) → {
  rewardedAvailable(placement) → boolean,       // 'revive' | 'double' | 'reroll'
  showRewarded(placement) → Promise<boolean>,   // true nur nach Ablauf; Werbefrei: sofort true ohne Overlay
  interstitialDue({ outcome, runs /* vor diesem Run */, runsSinceInterstitial, daily }) → boolean,
  showInterstitial() → Promise<void>, isShowing(), back() /* wie ✕ */, destroy(),
  privacyOptionsRequired() → boolean, showPrivacyOptions() → Promise,   // Stufe 4 (§15.5): UMP-Datenschutz-Optionen;
                                                                       // der Mock: false / nichts
  hidesPage? }   // nur ein natives Adapter setzt hidesPage = true (eigene Activity über der WebView, §14.8, §16)
isInterstitialDue(ctx, { noAds, ads }?) → boolean;  AD_PLACEMENTS
// purchases.js
createPurchaseService({ root, storeKey = 'voidrunners.mockstore', onGrant(id, { season, restored }), getSeason?() }) → {
  getProducts({ season }?) → Promise<[{ id, name, desc, price, type, owned, grants }]>,
  purchase(id, { season, note, lateNote }?) → Promise<{ ok, id, season?, granted?, error?: 'unknown' | 'owned' |
                                         'season' | 'busy' | 'unavailable' | 'cancelled' }>,
                                         // note/lateNote: Klartext für den Demo-Dialog eines Saison-Produkts
  restore() → Promise<string[]>, owns(id, season?), isOpen(), back() /* = ABBRECHEN */, destroy() }
// leaderboard.js
createLeaderboard({ getProfile, save, boardSize?, historyDays? }) → { online: false,
  submit(board /* UTC-Tag */, entry) → Promise<{ rank, best, kept }>, top(board, n = 10) → Promise<[entry]>, days() }
createOnlineLeaderboard({ endpoint, fetchImpl?, timeoutMs?, playerId?, headers? }) → gleiche Schnittstelle + active;
  wirft nie (Fehler: error 'inactive' | 'board' | 'network' | 'timeout' | 'http' | 'format') – vorbereitet, nicht aktiv
normalizeEntry(entry) (Name ≤ 16 Zeichen wie im Profil), compareEntries(a, b)
```
Die Mock-Overlays liegen außerhalb von `#ui` (z-index 1000, eigenes einmal eingefügtes `<style>`), Neon-Optik,
deutsch, Tap-Ziele ≥ 48 px, „WERBUNG (Demo)“ / „Testanzeige · kein echtes Video“ bzw. „Testkauf – es wird nichts
berechnet“; nur eins zugleich; sie pausieren nichts selbst (main.js hält das Spiel an). Ohne DOM (Node) gibt
ein Rewarded nie eine Belohnung. Die lokale Bestenliste schreibt `profile.daily.boards/best` im v2-Format und
ignoriert einen Eintrag mit gleichem `at`, Punkten und Namen (sicher neben `recordDaily`). Adapter-Hinweise
(AdMob mit UMP/ATT, Play Billing über RevenueCat oder cordova-plugin-purchase, StoreKit 2, Server-API) stehen
als Kommentar in den Dateien; das README verweist darauf. `onGrant(id, { season, restored })`: `restored: false` nur
für einen Kauf, den dieses Gerät gerade abgeschlossen hat (`purchase()`, auch ein ausstehender/Ask-to-Buy-Kauf, der
später durchgeht – mit der gekauften Saison); alles von anderswo Synchronisierte (Wiederherstellen,
Transaction.currentEntitlements/updates, Play queryPurchases) ist `restored: true` und verschiebt nie eine alte
Pass-Saison in die laufende. Ein natives Werbe-Adapter mit `hidesPage = true` muss einen offenen Tod selbst
speichern, bevor es die Wiederbeleben-Werbung zeigt.

### 14.7 UI (`src/ui/*`) – Ergänzungen zu §8

```js
ui.showMenu(model, { …Stufe 2…, onDaily, onMissions, onLogin, onPass, onCollection, onAchievements,
                     onMining /* abholen */, onOffer });  ui.updateMenu(model)   // Kachel nur mit Callback
ui.showDaily(model, { onPlay, onClose });  ui.updateDaily(model);  ui.hideDaily()
ui.showMissions(model, { onSwap(index) → boolean, onClose });  ui.updateMissions(model);  ui.hideMissions()
ui.showLogin(status, { onClaim → { ok, reward }, onClose });  ui.updateLogin(status);  ui.hideLogin()
ui.showCollection(view, { onClose });  ui.hideCollection()
ui.showAchievements(list, { onClose });  ui.hideAchievements()
ui.showPass(view, { onClaim(tier?, track?), onBuyPremium → Promise, onClose });  ui.updatePass(view);  ui.hidePass()
ui.showOffer(product, { onBuy → Promise, onClose });  ui.hideOffer()
ui.showRevive({ seconds, noAds, hpPct?, demo? }, { onAccept, onDecline });  ui.hideRevive()   // bei 0 = Ablehnen
ui.holdRevive(on)   // 2.0: Fokus woanders – Countdown und Ring stehen; false = weiter mit dem Rest (§17)
ui.showResults(summary, { …, reward, onDouble? → Promise, doubleAvailable?, noAds? });  ui.updateResults(reward)
ui.showLevelUp(choices, { …, onAdReroll? → Promise, adRerollsLeft?, noAds? })
ui.showShop(model, { …, onBuy('skin', id), onSelectSkin(id), onBuyProduct(id) → Promise, tab })   // + SKINS, PREMIUM
ui.showSettings(settings, { …, profileName, onName(name), noAds, onRestore → Promise })
ui.isOpen(name)   // zusätzlich 'revive' | 'daily' | 'missions' | 'login' | 'collection' | 'achievements' | 'pass' | 'offer'
```
- Knöpfe, deren Callback ein Promise liefert, warten darauf; `false` oder `{ ok: false }` macht sie wieder
  scharf. Screens schließen sich vor dem Callback (wie bisher).
- **Menü:** Kontostand + Heat oben, direkt darunter der Mining-Streifen (Füllbalken, Betrag, ABHOLEN; voll =
  gold), Logo (unter 600 px Höhe ausgeblendet), Runner-Karussell (bis 760 px Höhe ohne Beschreibung), Zonen,
  eine Reihe Hub-Kacheln mit Badges (DAILY mit Countdown, MISSIONEN, PASS, SAMMELBUCH, ERFOLGE), darunter SHOP
  + Geschenk (nur wenn der Tagesbonus abholbar ist) + ANGEBOT (bis das einmalige Angebot gezeigt wurde) + Zahnrad,
  START groß in der Daumenzone; passt ohne Scrollen auf 360 × 640 (und 320 × 568). Pass, Daily, Missionen,
  Sammelbuch und Erfolge sind deckende Sheets wie der Shop; Tagesbonus und Angebot liegen über dem gedimmten
  Menü. Hub-Kacheln und Mining-Streifen werden nur bei einer Strukturänderung neu gebaut; Countdown, Werte, Ring
  und Füllbalken werden in place gepatcht (der Fokus bleibt). SAMMELBUCH trägt ein Badge für neue Einträge seit
  dem letzten Öffnen; ein Tipp auf den leeren Mining-Streifen zeigt „Sammelt auch offline – voll nach 8 h“
  (höchstens alle 3 s, kein tickender „voll in …“-Timer). Abgedeckt ruhen die Endlos-Animationen (auch das
  Atmen von START).
- **Ergebnis:** Notizen im Kopf (ohne Scrollen sichtbar), CREDITS VERDOPPELN in der Credits-Karte, direkt darunter
  beim ersten Tod die 30 %-Erklärung, Kontostand zählt von `reward.balanceBefore` hoch („+N“ = alles, was dieses
  Ergebnis brachte), Daily-Karte (Punkte, Platz, Bestwert, Tagesbelohnung), Zeilen für Pass-XP („Stufe n“ bei
  Aufstieg), erfüllte Missionen, Erfolge und „Neu im Sammelbuch“ (Chips). `updateResults(reward)` mit anderen
  Notizen tauscht die geänderten Kopf-Notizen (nach dem Verdoppeln: „Noch N Credits bis …“ → „Jetzt bezahlbar: …“).
- **Portal in der Daily:** statt der Heat-Zeile „Extrahieren: +3.000 Punkte · bei einem Tod entfallen sie“.
- **Fair:** jeder Werbe-Knopf ist optional und trägt ein kleines Video-Symbol (mit Werbefrei weg), NEIN, DANKE
  so groß wie WIEDERBELEBEN (auf dem Desktop mit Tasten-Hinweisen 1 / 2), Enter startet nie eine Werbung oder
  einen Kauf, keine roten Punkte auf Echtgeld-Artikeln, Käufe als „Testkauf“ beschriftet, das Angebot ohne Timer
  und Streichpreis. Der PREMIUM-Tab zeigt beim Pass die Saison und ihre Restlaufzeit als feste Zeile (Uhr-Symbol)
  und in den letzten 3 Tagen der Saison eine bernsteinfarbene Notiz, was der Pass noch bringt.
- **Pass:** ein Skin, den der Spieler schon besitzt, steht als „BESITZT DU · +300 Credits“ in der Zelle; das
  Abholen meldet die Credits statt „Skin X“; PREMIUM FREISCHALTEN zählt nur Skins, die noch fehlen
  („n exklusive Skins + mehr Credits“, „1 exklusiver Skin …“, sonst „Mehr Credits pro Stufe“).
- **Missionen:** ein scharfes TAUSCHEN? fällt ab, sobald in seinem Platz eine andere Mission steht (Tausch oder
  neuer Tag).
- Gesperrte Sammelbuch-Einträge als „???“ mit dem Hinweis des Meta-Modells (z. B. „Noch nicht entdeckt – Im
  Shop-Arsenal kaufen (1.500 Credits)“); Sterne und „besiegt“ nur bei Gegnern; Gegner mit eigenem Symbol
  (`glitch` …) bzw. Form; Erfolge: offene zuerst, die nächsten vorn; `prefers-reduced-motion` beachtet
  (Revive-Ring nur per Transform).

### 14.8 Engine/App (`src/main.js`, `src/render/*`, `src/debug/*`)

- **Laden:** Meta-Module und Dienste per dynamischem `import()`, jedes optional – ein fehlendes Modul schaltet
  nur sein Feature ab. Ein eigener Tasten-Wächter (vor `createUI()` registriert) hält Tasten von den Screens
  fern, solange ein Werbe-/Kauf-Overlay offen ist (Escape = ✕).
- **Zeit:** `now()` = `Date.now()` + Debug-Versatz (nur Entwicklungs-Hosts); jeder Meta-Aufruf bekommt `now()`.
  `createProfileStorage({ now, onError })`.
- **Tagesbuchhaltung** (`refreshMeta` + Toasts für Saisonende/Erfolge): beim Start, beim Öffnen des Menüs,
  beim Zurückkehren in den Vordergrund an einem neuen Tag, einmal pro Sekunde im Menü bei Tageswechsel
  (dann auch das Tagesbonus-Fenster) und nach Debug-Zeitsprüngen. Erkannt werden der lokale und der UTC-Tag;
  offene Sheets folgen: Missionen zeigen die neue Liste (TAUSCHEN auf der Liste von gestern wird abgelehnt –
  „Tausch nicht möglich“, nichts verbraucht), die Daily die neue Challenge (SPIELEN auf der von gestern öffnet
  erst die neue), Pass-ABHOLEN rollt eine beendete Saison zuerst mit Ansage über.
- **Menü:** `menuModel(profile, now())` (mit Skin: der gewählte Runner in Skin-Farbe, das Modell wird kopiert,
  nie verändert), jede Sekunde aktualisiert (Mining, Countdowns); Sheets öffnen über `showPopup` (höchstens
  eins), `markSeen` beim Öffnen von Missionen/Erfolgen/Sammelbuch; Mining-Abholen ohne Toast (der Streifen
  feiert selbst).
- **Daily:** `dailyInfo(now())` → `startRun({ seed, daily: true, characterId, zoneIndex, heat: 0, meta: null })`;
  nach dem Run `leaderboard.submit(reward.daily.day, Eintrag aus reward.daily.board)`.
- **Tod:** Phönix (Sim) → sonst, falls die Werbe-Wiederbelebung erlaubt ist (§14.1): 1 s Todes-FX →
  `ui.showRevive` (Phase `revive`) → WIEDERBELEBEN → Rewarded (Phase `reviveAd`) → `revivePlayer(world, 0.5)` →
  weiter mit Zeit-Rampe; NEIN, DANKE / Ablauf / Video abgebrochen → Gutschrift + Ergebnis. Die Gutschrift wartet
  auf diese Entscheidung; `hidden`/`pagehide` während des Angebots und während des Demo-Videos bucht sofort als
  Tod, zeigt das Ergebnis und schließt das Video wie ✕ (keine Belohnung, ein spätes Ergebnis wird ignoriert).
  Nur ein natives Werbe-SDK (`ads.hidesPage === true`, die Anzeige in einer eigenen Activity über der WebView –
  bei AdMob durchscheinend, `hidden` kommt dann nur bei einer Unterbrechung, §16) lässt `hidden` auf das
  Ergebnis warten – `main.js` speichert den offenen Tod selbst; `pagehide` bucht immer.
- **Ergebnis:** `applyRunResult(profile, summary, { now, hints: !bot })` → `showResults` mit `reward.notes` (+
  Saisonende, Speicher-Warnung), `doubleAvailable` = `reward.adDouble.available`, Rewarded verfügbar und nicht der
  allererste Run; CREDITS VERDOPPELN → Rewarded → `applyAdDouble(profile, reward, { ad: !Werbefrei })` →
  `nearMissNotes` gegen den neuen Kontostand (Erklärungs-Notizen bleiben) → `updateResults` + speichern. NOCHMAL/MENÜ nach einem Tod → ggf. Interstitial (`noteInterstitial` vor dem Zeigen), dann weiter.
- **Level-up/Truhe:** ohne Rerolls und mit `canAdReroll` → „GRATIS NEU MISCHEN ▶“ → Rewarded →
  `grantRerolls(world, 1)` → `rerollChoices` → neue Karten (abgebrochen: dieselben Karten, Knopf wieder scharf).
- **Skins:** `startRun` übergibt `skin: skinFor(profile)` (auch in der Daily, nur Optik); `renderer.reset(world)`
  baut das Schiff vor, `prewarmShip` die Menü-Auswahl.
- **Käufe:** `purchases.purchase(id, { season, note, lateNote })` (beim Pass: `validText`/`lateText` des
  PREMIUM-Eintrags aus `shopModel`; Saison = max(Saison der Uhr, `profile.pass.season`), damit Dialog, Store und
  Pass-Sheet übereinstimmen) → `onGrant(id, { season, restored })` → `rewards.applyPurchase(…, { season,
  restored })` (idempotent; nach dem Kauf noch einmal mit `restored: false`) → Erfolge prüfen → speichern →
  Menü/Shop/Pass/Einstellungen aktualisieren; Werbefrei wirkt sofort; hat der Kauf die Saison gewechselt (Kauf
  über die Saisongrenze), kommt die Ansage „Neue Pass-Saison“. Toast nur außerhalb
  von Shop, Pass-Sheet und Angebot (die zeigen ihren Zustand selbst). Wiederherstellen: Toast „Käufe
  wiederhergestellt“ bzw. „Keine Käufe gefunden“.
- **Halten:** Solange ein Overlay offen ist, steht das Spiel (`loop.paused`, keine Ablauf-Timer, keine FX-Zeit),
  Back/Escape schließen es wie ✕.
- **Debug (nur Entwicklungs-Hosts):** `D` +1 Tag, `N` +8 h, `P` +500 Pass-XP (Tasten nur außerhalb eines Runs,
  Knöpfe überall); `__vr`-Ergänzungen §9.

### 14.9 Tests und Browser-Abläufe

- `npm test`: 142 Tests grün (sim 30, meta 78, rewards 20, services 14; ~60 s) – Stand v0.3.0, für 1.0.0 siehe §15.7.
- `tests/sim.test.mjs` (+6): Daily (Heat/Meta erzwungen, Bot-Run bis 5:30 mit 3 Bossen und Skript-Eingaben
  identisch in 400 × 710 / 866 / 933), `deathContext`, Werbe-Rerolls, Skins (ändern den Run nicht),
  Arsenal-DPS-Tor, Inhalts-Bericht mit Toren für Daily-Punkte, Run-XP, Missionsstufen und Pass-Tempo.
- `tests/meta.test.mjs` (78): alles aus §13.7 plus Tages-Schlüssel (lokal/UTC, Sommerzeit in Berlin, Santiago,
  Lord Howe, Chatham, Apia unter umgestellter TZ, Zonenwechsel, Uhr vor/zurück), Daily (Rotation, Punkte,
  Bestenliste, Belohnung einmal pro Tag, Verlauf), Login (kumulativ, Uhr zurück), Missionen (Ziehung
  deterministisch, sum/max, Gutschrift einmal, Tausch nie schwerer, Heat-Stufe ≤ Heat + 1 der aktuellen Heat,
  Zonen-Boss-Mission erst nach dem ersten Zonen-Boss), `refreshMeta` mit vorgestelltem `updatedAt`, Mining (Rate, Deckel, Uhr
  zurück, keine verlorenen Bruchteile), Migration 1 → 2 (auch kaputte/feindliche Felder, `__proto__`, riesige
  Zahlen), Fast-geschafft-Regeln (auch: keine Tod-Notizen nach RUN AUFGEBEN), `applyRunResult`/`applyAdDouble`
  idempotent (Werbefrei zählt kein Video), `passTier` im Ergebnis, Views-Formen, Erststart- und
  Update-Abläufe, Release-Sicherheit (`core/host.js` inkl. Capacitor-Hülle), Reinheit, PREMIUM-Eintrag mit
  Saison-Angaben (3-Tage-Grenze, „1:00 h“, keine Notiz nach dem Kauf).
- `tests/rewards.test.mjs` (20): Sammelbuch (%), Erfolge (Schwellen, Belohnung einmal), Pass (XP, Stufen,
  Saisonwechsel mit Gutschrift, Premium je Saison, Abholen, nie rückwärts, Kauf über die Saisongrenze, später
  neuer Kauf → laufende Saison, Restore nie – auch über `applyPurchase`, besessene Skins markiert,
  `premiumNewSkins`), Skins (Kauf, Duplikat, Auswahl), echte Sim-Summary und Speichern → Laden über den
  v2-Normalisierer.
- `tests/services.test.mjs` (14): Interstitial-Takt und -Regeln, Rewarded mit Werbefrei, Mock-Overlays mit
  Fake-DOM/-Timern (Ablauf, ✕, Escape, Aufräumen), Kauf-Mock (Kauf, Abbrechen, Pass je Saison,
  Wiederherstellen, getrennter Store-Schlüssel, Speicher-Ausfall, Saison- und Spät-Notiz im Dialog),
  lokale + Online-Bestenliste,
  `textContent` statt `innerHTML`, kein `Math.random`.
- UI-Selbsttest 256/256 (360 × 740).
- Browser (headless, `tools/browser-check.mjs`, Wegwerf-Profil je Lauf, null Konsolenfehler), geprüft:
  Erststart = Sofort-Run ohne Fenster; v1-Profil vor dem Boot → v2 ohne Verlust (Credits + nachgezahlte
  Erfolge, Upgrades, Runner, Waffen, Zonen, Einstellungen, Hinweise, Statistik); +1 Tag → Tagesbonus-Fenster
  → ABHOLEN (+100), zweites Abholen unmöglich; Missionen (Fortschritt über Runs, einmal gutgeschrieben, Tausch
  einmal je Tag); Daily (geliehene Zone 3, Heat 1 bleibt, Punkte/Platz, Belohnung nur beim ersten Versuch,
  Bestenliste mit 2 Einträgen behalten, kein Interstitial); Mining (+1 Tag → 240 → abgeholt, +8 h → voll);
  Tod → Wiederbeleben-Angebot → Demo-Video → Run läuft mit 50 % HP weiter, zweiter Tod ohne Angebot;
  Ablehnen → Ergebnis; Verdoppeln einmal; Interstitial nach Run 4 und 7 (Tode), nicht nach Run 5, nicht nach
  einer Extraktion, nicht mit Werbefrei; Werbefrei (Wiederbelebung/Verdoppeln sofort), Starterpaket (+2.000,
  Skin angelegt, zweiter Kauf „owned“), Premium-Pass (Premium-Spur abholbar, Skin Gold-Chrom), Profil gelöscht
  → stilles Wiederherstellen; Pass-XP aus Runs, ALLE ABHOLEN, Saisonwechsel (+28 Tage) zahlt 3 offene
  Belohnungen; Sammelbuch/Erfolge nach Runs; Skin-Kauf im Shop → grünes Schiff im Run; Fast-geschafft (Portal
  offen, Portal in 10 s, OVERSEER 7 %); Neuladen behält alles, zweiter Start: Tagesbonus, beim nächsten
  Menü-Besuch das Starterpaket; Gratis-Neu-Mischen; Layouts 360 × 640, 360 × 740, 390 × 844, 430 × 932 und
  Desktop-Spalte ohne waagrechtes Scrollen; Release-Host `localhost.` ohne `__vr`, Cheats und Bot.
- Schlussprüfung Stufe 3 (360 × 740, Wegwerf-Profile, null Konsolenfehler): `?debug=1&bot=1` 60 s; `--touch` 20 s
  auf frischem Profil (Sofort-Run, kein Fenster); Erststart (kein Wiederbeleben, kein VERDOPPELN, Erklärung, Menü
  ohne Fenster); v1-Migration (13 Erfolge nachgezahlt, alles übernommen); +1 Tag → Tagesbonus nach dem ersten
  Tipp; Missionen (Fortschritt, Gutschrift, Tausch); Daily (Punkte, Platz, Belohnung einmal, Heat bleibt);
  Mining +8 h; Wiederbeleben/Ablehnen; Verdoppeln (Notizen neu); Interstitial nach Run 4 und 7, nicht nach Run 5
  und nicht nach der Extraktion; Werbefrei/Starterpaket/Premium-Pass (Dialog mit Saison + Spät-Notiz) +
  stilles Wiederherstellen; ALLE ABHOLEN + Saisonwechsel (3 offene Belohnungen, „BESITZT DU“ in Saison 2);
  Skin-Kauf → Schiff im Run; Erfolg im Run → Ergebnis + Badge; Neuladen behält alles.

### 14.10 Beim Integrieren entschieden, bekannte Grenzen

- Integriert/korrigiert: Ergebnis zählt den Kontostand von `balanceBefore` (vorher zu hoch, wenn Missionen oder
  Erfolge mitbezahlten) und die Verdoppel-Animation nutzt die verdoppelten Credits selbst; `passTier` im
  RunReward; Saisonende-Notiz im Ergebnis; Werbefrei-Verdoppeln zählt kein Video; Heat-Mission nur bis Heat + 1;
  keine Tod-Notizen nach RUN AUFGEBEN; „Unaufhaltsam“ ×500 statt ×300 (`combo500`); Upgrade-Name „Neu mischen“;
  Bestenlisten-Name ≤ 16 Zeichen; Menü-Karte folgt einem im Shop gewählten Skin sofort; Mining ohne doppelten
  Toast; `shopModel` bekommt `now()`; Release-Erkennung als `core/host.js` (auch in der Capacitor-Hülle Release);
  Einstellungen: Zeilen blenden unter dem klebenden ZURÜCK aus; `package.json` 0.3.0.
- Nach dem Review (Fixer-Runde und Schlussprüfung): Preise der Spitzen-Upgrades angehoben und Sammler-Skins als
  Credit-Abfluss (§13.1); `refreshMeta` rechnet auf `now` statt auf `lastSeenAt`; Heat-Mission an der aktuellen
  Heat, Zonen-Boss-Mission erst nach dem ersten Zonen-Boss, Tausch nie schwerer; ein Pass-Kauf über die
  Saisongrenze geht nie verloren (`restored`-Flag), besessene Skins weist der Pass ehrlich aus; das
  Wiederbeleben-Video wird beim Verlassen gebucht statt verloren; kein Angebot direkt nach einem Interstitial;
  automatische Fenster erst mit Back-Guard; Sheets folgen dem Tageswechsel; stilles Wiederherstellen nach
  Backup-Laden; die Erklärung beim ersten Tod direkt unter der Credits-Karte; Enter startet keine Werbung;
  Sammelbuch-Hinweise; Hub ohne Neuaufbau je Sekunde; Saison-Angaben im Kauf-Dialog und im PREMIUM-Tab; kein
  VERDOPPELN im allerersten Run; Notizen nach dem Verdoppeln neu.
- Bekannt/offen: Daily-Runs sind nur innerhalb einer Engine bitgleich (§14.3); die Online-Bestenliste ist
  vorbereitet, nicht aktiv; ein migriertes Profil beginnt mit leerem Sammelbuch; die Fast-geschafft-Notiz zum
  Portal (offen oder ≤ 15 s) trifft bei etwa jedem zweiten Tod zu (Spezifikation beibehalten; ≤ 10 s wäre
  seltener); der Debug-Zeitversatz zurückgedreht lässt die Uhr-Regeln greifen (nur vorwärts verstellen).
  Jede Pass-Saison wiederholt dieselben 7 Pass-Skins (besessene zahlen 300 Credits, der Pass sagt es) – vor
  Saison 2 (ab 30.11.2026) wären eigene Belohnungstabellen je Saison besser (z. B. `CONFIG.pass.seasons` mit neuen
  Skins). Eine auf die laufende Saison übertragene Pass-Saison steht nur im Profil, der Store kennt die gekaufte:
  ein Wiederherstellen auf einem anderen Gerät nach deren Ende gibt nichts für die laufende Saison. Verlässt man
  die App in den 650 ms „Belohnung erhalten!“ nach dem Wiederbeleben-Video, wird der Tod gebucht (das Video zählt,
  keine Wiederbelebung). Ein regelmäßiger Spieler besitzt um Tag 30–32 alles – danach fehlt ein wiederholbarer
  Credit-Abfluss. Pass-Tempo: Run-XP überwiegt (≈ 800 XP/Tag gegen ≈ 245 aus Missionen, Bonus und Daily); ein
  Tagesdeckel für Run-XP wäre der Hebel, falls die Saison-Ziele enger werden sollen. Mining-Anteil am Einkommen
  ≈ 9 % (regelmäßig) bis ≈ 39 % (schwacher Gelegenheitsspieler im ersten Monat) – bewusst so gelassen.
  Automatische Fenster warten (ohne CloseWatcher-Brücke) auf den ersten Tipp; der Menü-Hintergrund läuft auch im
  Leerlauf mit ~30 fps.
- In Stufe 4 gelöst (§15): eigene Skins je Pass-Saison, Kernboost (bis 1.0 „Übertakten“) als Credit-Abfluss nach Tag 30, Wiederbeleben
  in den 650 ms nach „Belohnung erhalten!“, Menü-Leerlauf mit ~10 statt ~30 fps.

## 15. Stufe 4 – wie gebaut (Juice, Sound, Haptik, PWA, Feinschliff, Release 1.0.0)

Stand **v1.0.0**. Die Schnittstellen stehen in §7–§11 (Engine §7, UI §8, Debug/`__vr` §9, Audio/Haptik/PWA §10,
Tests §11); dieser Abschnitt beschreibt, was gebaut wurde, und die Entscheidungen dabei. Bei Widerspruch zu §1–§14
gilt dieser Abschnitt.

### 15.1 Audio und Haptik im Spiel (`src/main.js`)

- **Laden:** `services/audio.js`, `services/haptics.js` und `core/pwa.js` kommen per dynamischem `import()` (mit
  `modulepreload`, wie die Meta-Schicht): ein fehlendes oder kaputtes Modul schaltet nur seine Funktion ab. Erzeugt
  wird, sobald das Modul da ist – mit den Profil-Einstellungen, vor dem Profil mit `DEFAULT_SETTINGS`;
  `applySettings()` folgt jeder Änderung live (`setMusicEnabled`, `setSfxEnabled`, `haptics.setEnabled` nur bei
  einer Änderung). Vorab geladen – nur mit Musik an (das Einschalten holt es nach), `audio.prefetch` lädt einen Song
  nach dem anderen, den gewünschten zuerst, nie mit Data Saver: Menüsong + Song der gewählten Zone nach dem Boot,
  `'boss'` bei jedem Run-Start, der Song einer neu gewählten Zone sofort, der Song der Daily-Zone (sie rotiert durch
  alle Zonen) einmal je UTC-Tag aus dem Menü (ab dessen zweiter Sekunde, der Menüsong zuerst) und beim Öffnen des
  Daily-Sheets. **Boss-Song vorab entpackt:** `BOSS_SONG_LEAD` = 10 s vor `CONFIG.bosses.zoneAt` ruft `syncAudio`
  einmal je Run `audio.prepare('boss')` – der Wechsel beim Zonen-Boss kommt sofort (headless gemessen: 0 ms, ab 17,7 s),
  der Drop landet unter dem Banner. 2.0.1: Im Hintergrund gibt `audio.suspend()` ihn frei; `onReturn` setzt
  `bossSongReady` zurück, damit `syncAudio` ihn erneut anfragt, solange er noch fällig ist.
- **Entsperren:** ein passiver Capture-Listener für `pointerdown`, `touchend`, `keydown`, vor allen anderen
  registriert (die Screens stoppen die Tasten, die sie behandeln). `audio.unlock()` nur bei transienter Aktivierung
  (beim Finger erst `touchend`; ein bei `pointerdown` gestarteter Kontext bliebe stumm). Jede Geste zählt auch als
  Eingabe für den Akku-Leerlauf (§15.6). Folge im Browser (Plattform-Grenze): Wer im allerersten Run den Daumen auf
  dem Stick lässt, hört den Ton erst beim ersten Loslassen – spätestens beim Tipp auf eine Level-up-Karte. 2.0.1: Die
  Android-App entsperrt schon beim Start (`startAppSound`, einmal, aus `applyAudioSettings` nach den vier Einstellungen),
  sobald die gespeicherten Einstellungen gelten – mit den Standardwerten käme ein Schnipsel Musik, die der Spieler
  ausgeschaltet hat; ihr WebView verlangt keine Geste (Capacitor: `setMediaPlaybackRequiresUserGesture(false)`).
  Nur bei sichtbarer Seite (Prüfung 2.0.1): Ein Kaltstart, der gleich in den Hintergrund ging (App gewechselt,
  Bildschirm gesperrt), lädt dort weiter und spielte den Song des Sofort-Runs ungesehen bzw. hielt im Menü einen
  stummen Kontext wach (Akku). Jetzt kommt sein Ton bei der ersten Rückkehr (`onReturn`); ein auf verborgener Seite
  erzeugter Dienst schläft wie eine verborgene App (`initAudio` → `suspend`: der Lebenszyklus meldet nur Wechsel),
  ein dabei entstehender Kontext läuft erst mit `resume()`. Verlangte der WebView doch eine Geste, bliebe der Kontext
  bis zum ersten Tippen stehen; der Dienst plant bis dahin keine Effekte und UI-Klänge auf seiner stehenden Uhr (sonst
  erklänge beim ersten Tippen alles Aufgelaufene auf einmal); nur der Song steht bereit und beginnt mit dem ersten Tippen. Tests: `tests/audio.test.mjs`, die ganze App im Fake-Browser über
  `tests/audio-app-child.mjs`.
- **Pro Run-Frame** (nur wenn Events da sind), je in eigenem `try/catch`, vor `events.clear()`:
  `audio.consume(events, world)`, `haptics.consume(events)` (nur bei Vibration an).
- **Musik** (`syncAudio`, jedes Frame, nur Vergleiche; 2.0-Erweiterung in §23): Menü, Shop, Sheets und Ergebnis → `'menu'` (das Ergebnis
  erst nach den End-FX); Run-Start → Zonensong von vorn (Daily: Song der Daily-Zone; auch wenn derselbe Song läuft
  oder der Menüsong noch entpackt wird – `audio.music(track, { restart })` blendet in den Anfang); **Zonenboss** (`spawnBoss` mit
  `e.a === 2` – die Art steht in `a`, §5.4; der Vertragstext nannte `b`) → `'boss'` von vorn (ab dem Start aus
  `tracks.json`); ein **Mini-Boss** behält den Zonensong; Zonenboss besiegt (`bossState.zoneAlive`, sonst die
  Boss-Leiste) → der Zonensong setzt fort, wo er aufhörte; Tod, Extraktion und Wiederbeleben-Angebot behalten,
  was läuft. Ein Datei-Wechsel ohne Vorbereitung braucht (Download + Entpacken) headless 0,4–1,7 s, die alte Musik
  spielt so lange; der vorbereitete Boss-Song wechselt sofort. Die Songs laufen in ihrer taktgenauen Schleife
  (`tracks.json` `mix.<song>.loop`, §10): das Intro einmal, das Outro nie.
- **Intensität** (nur Synth-Musik): höchstens 4×/s aus Gegnerzahl, HP-Not und Boss; außerhalb eines Runs 0,3.
- **Ducken** (nur bei Änderung): Level-up-/Truhenkarten, Pause, Portal-Entscheidung, Wiederbeleben-Angebot, jede
  Werbe- und Kauf-Demo, Interstitial. **Lebenszyklus:** `hidden`/`pagehide` → `suspend()`, wieder sichtbar →
  `resume()` (dazu `pwa.checkForUpdate()`, höchstens stündlich). **Akku-Leerlauf** (§15.6): `updateIdle` ruft auf
  einem ruhenden Screen jedes Frame `audio.idle(true)` (der Kontext schläft nach 3 s Stille – nicht, solange ein
  Song spielt), `wakeUp()` ruft `audio.idle(false)`.
- **UI-Klänge:** `createUI(root, { onPause, config, onSfx })`, `onSfx(name, arg)` → `audio.ui(name, arg)`; dazu
  `haptics.pulse(name)` für `pick, buy, error, start, claim, mission, achievement, tierUp, reward, purchase, combo`.
  **Entscheidung (Integrator): nicht für `tap`** – Taps sind häufig (Tabs, Karussell, Preis scharf stellen), ein
  Brummen bei jedem ermüdet; `open/close/toggle` vibrieren ebenfalls nicht. Die Engine meldet selbst `reward`
  (Werbe-Belohnung erhalten, auch sofort mit Werbefrei) und `purchase` (Testkauf gutgeschrieben).

### 15.2 Klänge und Haptik (`src/services/audio.js`, `haptics.js`, `src/ui/sfx.js`)

- **UI → Klang** (`ui/sfx.js`): genau ein Klang pro Interaktion – alle Aufrufe eines Event-Handlers werden
  zusammengefasst und direkt danach gespielt, ein bestimmter Name schlägt `tap`; eigene Aufgaben (Hochzählen,
  Ergebniszeilen, Combo) klingen je für sich; programmatische `show*`/`update*` sind still. Namen: `tap` (Karussell,
  Tabs, Preis scharf, Echtgeld-Knöpfe …), `open`, `close`, `toggle`, `pick` (Karte, Portal-Wahl, WIEDERBELEBEN),
  `reroll`, `buy`, `error` (zu teuer, abgelehnt, START gesperrt …), `start`, `claim`, `swap`, `count` (Hochzählen,
  `arg` = Fortschritt 0..1, UI ≥ 66 ms, Audio ≥ 50 ms Abstand), `mission`, `achievement`, `tierUp` (Ergebniszeilen
  ab 700 ms alle 300 ms), `combo` (`arg` = Meilenstein-Index 0..6).
- **Feiern** (`claim, mission, achievement, tierUp, reward, purchase`): gleichzeitige im Abstand 0,26 s, was länger
  als 0,9 s warten müsste, fällt weg; dieselbe Feier binnen 1,5 s erneut → ein kurzes, je Stufe höheres
  Glockenspiel statt der Fanfare (fünf Erfolge = eine Fanfare + vier steigende Glocken).
- **Kampf-Mix:** Sperren je Klangtyp werden mit der Dichte weiter und die Stimmen leiser (Kills 8 → 48/s, Treffer
  20 → 120/s); alle kleinen One-Shots teilen 30/s; große Momente (Tod, Evolution, Extraktion, Boss-Tod/-Phase,
  Wiederbeleben, Portal, JÄGER und Zonen-Boss bei ihrer Ankunft) senken die Musik kurz ab (eigener Gain nach dem
  Duck). Krit ist ein eigener Klang, der Magnet ein Sog; der Kill-Ton steigt mit der Combo um höchstens 5 Halbtöne,
  die XP-Folge läuft pentatonisch auf und ab. Die häufigsten One-Shots (Kill, Plasma, Plasma-Sturm, Treffer, Krit,
  Nadel, Gegnerschuss) variieren je Abspielen um ±35 Cent und 0…−1,5 dB (nie lauter als gemessen; das Labor setzt
  den Zufall fest, seine Zahlen bleiben reproduzierbar). Behoben: der Plasma-Sturm klang nie (das `fire`-Event trägt die Basis-ID → `world.weapons[i].evolved`),
  normale Credits konnten die Boss-Cache-Fanfare spielen (jetzt `e.a === 1`), große Ereignisse stapelten sich
  (Sperre 0,3–0,5 s), geerbte Namen (`toString`) spielten.
- **Pegel** (`LEVEL_DB`, Spitze dBFS nach 1 s Vorlauf – ein frischer Kompressor startet bis 13 dB zu leise):
  häufige Kampfklänge −26…−17, mittlere −18…−10, große −12…−4, UI −30…−12 (nie lauter als der leiseste große
  Kampfmoment), `count` −42…−30; Musik ≈ −28 dBFS RMS. Kampfszenen aus echten Bot-Runs: kein Übersteuern
  (Mix-Spitze −4,8 … −7,0 dBFS), die Horde ist höchstens 3 LU lauter als ein Scharmützel. **Handy-Regel:** durch
  einen 500-Hz-Hochpass gemessen (ein Handy-Lautsprecher spielt darunter kaum etwas) bleibt jeder Effekt außer
  `count` ≥ Musik − 12 LU und jeder große Moment ≥ Musik – darum hat jeder Sub-Bass-Abfall (Welle, Explosion,
  Boss-Ankunft/-Phase, Start) einen Sägezahn-Körper eine Oktave höher, der mit ihm durch einen schließenden Tiefpass
  fällt; der JÄGER-Sirenenton ist lauter, der Gegnerschuss höher (600/340 Hz).
- **Haptik:** neue Muster `claim`, `mission`, `achievement`, `tierUp`, `reward`, `purchase`, `combo` (≥ 0,3 s
  Abstand); Prioritäten (UI: `tap` 0, `pick`/`combo` 1, `buy/error/start/claim` 2, Feiern 3) – höhere schneiden
  niedrigere, ≥ 4 schneidet immer. Vor der ersten Geste sendet nichts, `count`/`last` laufen trotzdem (Tests).

### 15.3 PWA (`index.html`, `manifest.webmanifest`, `src/core/pwa.js`, `sw.js`, `tools/build-sw.mjs`)

- **`index.html`:** Manifest, `apple-touch-icon` (180 px, deckend), Favicon als SVG (inline) mit PNG-Rückfall
  (`favicon-32.png`), Theme-Farbe `#07040f` = `CONFIG.colors.bg` = `--app-bg`; `modulepreload` für Audio, Haptik und PWA.
- **Manifest:** **kein `id`** – Browser lösen `id` gegen den Origin der `start_url` auf; `./` wäre auf Pages
  `https://<name>.github.io/`, dieselbe App wie die Nutzerseite und jede andere PWA des Kontos. Die Identität ist
  `start_url` je Ordner (`…/void-runners/?source=pwa`; eine Beta in einem anderen Ordner ist eine eigene App); nach
  1.0.0 weder `start_url` noch den Ordner ändern und kein `id` ergänzen (ein Test pinnt das). `start_url ./?source=pwa`,
  `scope ./`, `display: fullscreen` + `display_override`
  (fullscreen, standalone), Hochformat, Farben `#07040f`, Icons 192/512 `any` + `maskable` + SVG, `categories`,
  `launch_handler` `focus-existing` (das Icon erneut antippen holt das laufende Spiel nach vorn, statt den Run neu zu
  laden), zwei Hochformat-Screenshots (`assets/screens/`, nicht im Precache).
- **Sprachen (2.0.1):** Ein Manifest hat genau einen Satz Texte für jedes Gerät – Browser wählen keine Übersetzung
  nach der Gerätesprache (lokalisierte Manifest-Felder sind nicht standardisiert), und ein zweites Manifest je
  Sprache bräuchte einen Server, der nach `Accept-Language` ausliefert (GitHub Pages kann das nicht). Darum stehen
  `description` und die Screenshot-Labels als „Deutsch · English“ darin (`lang: de`), ebenso die `meta description`
  in `index.html`. Das `aria-label` des Canvas setzt `main.js` beim Start per `t('Spielfeld')`. Die Android-App
  nutzt das Manifest nicht.
- **Registrierung** (`core/pwa.js`): nur mit `serviceWorker` und `isSecureContext`, nie in Capacitor
  (`window.Capacitor`), auf Entwicklungs-Hosts nur mit `?sw=1` (ohne räumt der Entwicklungs-Host übrig gebliebene
  Worker ab, sie lieferten sonst alte Dateien); 1 s nach dem Boot im Leerlauf (`requestIdleCallback`, sonst 2 s),
  nie vor dem ersten Frame.
- **Updates:** `sw.js` ruft beim Install kein `skipWaiting()` auf, eine neue Version wartet. Erkannt (installiert
  neben einem Controller oder schon wartend) → `onUpdateReady()` einmal → beim nächsten Menü-Besuch einmal der Toast
  „Update geladen – aktiv beim nächsten Start“ (nie über Run oder Ergebnis, nie für den Bot). Beim nächsten Start
  wartet `boot()` auf `activateWaitingWorker()`: Controller + `reg.waiting` → `{ type: 'SKIP_WAITING' }` →
  `controllerchange` → genau ein Neuladen (Schutz in `sessionStorage`, 60 s), bevor Menü oder Run beginnen
  (Suche ≤ 0,6 s, Übernahme ≤ 3 s, danach nie mehr). `controllerchange` wird nur in diesem Fenster abgehört: beim
  allerersten Besuch übernimmt `clients.claim()` den laufenden Run ohne Neuladen.
- **`sw.js`:** `vr-app-<VERSION>` = App-Hülle. Install kopiert jede Datei, die das Gerät mit dem gelisteten Hash
  schon hat (SHA-256-Präfix = Hash; beim Update aus dem älteren `vr-app-*`-Cache, nach dem Erstbesuch per
  `only-if-cached` aus dem HTTP-Cache; veraltete oder beschädigte Kopien zählen nie; ohne `crypto.subtle` wird alles
  geladen), und lädt nur Neues oder Geändertes mit `cache: 'reload'` + `?v=<Hash>` an alten CDN-Kopien vorbei,
  gespeichert unter der reinen URL – gemessen: ein Update, bei dem nur `main.js` sich änderte, lädt 1 statt 90
  Dateien. Vollständig vor dem Aktivieren: ein Fehler lässt den Install scheitern, ein neuer Versuch holt nur das
  Fehlende; cache-first, zur Laufzeit nichts nachgeschrieben. `vr-music-v1` überlebt Updates:
  `tracks.json` network-first, MP3 cache-first je URL (eine neue `?v=` ersetzt die alte). **Integrator:** der
  Install speichert auch `tracks.json` und kopiert die Songs, die der erste Besuch schon geladen hat, per
  `only-if-cached` aus dem HTTP-Cache (nie ein neuer Download); offline, bei 5xx oder nach 4 s bekommt die Seite
  die letzte `tracks.json`, **gekürzt auf die Songs, die das Gerät hat** (ohne Kopie eine leere Liste) – das Spiel
  fragt nie nach einer Datei, die scheitern muss, und spielt für den Rest die Synth-Version. Nachrichten:
  `SKIP_WAITING` → `skipWaiting()`, `'version'` → `{ type: 'version', version }` (an `ports[0]` oder den Absender).
  Navigationen auf `./` und `./index.html` mit beliebiger Query → `index.html` aus dem Cache; `dev/`, `tools/`, alles
  außerhalb des Precache, Nicht-GET und fremde Origins gehen unverändert ans Netz. Aktivieren löscht die anderen
  `vr-app-*`/`vr-music-*`-Caches, dann `clients.claim()`. Alle Pfade relativ (GitHub-Pages-Unterordner).
- **`tools/build-sw.mjs`:** `VERSION` = Version aus `package.json` + 12 Hex SHA-256 über alle Dateien und den
  Worker-Code, Einträge `[Datei, 10-Hex-Hash]`; nie `dev/`, `tests/`, `tools/`, Doku/`*.md`, `assets/music/`,
  `assets/screens/`, `www/`, `store-*`, `sw.js`. `npm run check:sw` (= `--check`) schreibt nichts, nennt die
  gültige `VERSION` (`1.0.0-` + 12 Hex), die Zahl der Dateien und die Größe (1.0.0: 90 Dateien, ≈ 1,84 MB) und endet
  mit 1, wenn `sw.js` veraltet ist. Beide Modi enden mit 1 bei `CONFIG.version` ≠ `package.json` (ein Test prüft das
  auch). Maßstab für die `'version'`-Antwort einer ausgelieferten Seite ist diese Ausgabe für denselben Stand – hier
  steht bewusst kein Hash, jede Änderung an einer Precache-Datei ändert ihn.
- **Spielstand dauerhaft (Integrator nach dem Review):** `localStorage` samt `.bak` liegt im „best effort“-Speicher.
  `main.js askPersistence()` fragt im Menü – nach dem ersten beendeten Run, per MENÜ-Tipp oder beim Start, nie im Run,
  nie für den Bot – `requestPersistentStorage()`: als installierte App einmal je Sitzung, im Browser-Tab einmal je
  Profil (Hinweis `persist`, weil Firefox dafür einen Dialog zeigt; Chrome/Edge entscheiden still). Ein
  iPhone/iPad-Safari-Tab bekommt ab dem zweiten Run einmal die Ergebnis-Notiz „Tipp: Teilen → „Zum Home-Bildschirm“
  – Safari löscht Spielstände nach 7 Tagen ohne Besuch, die App nicht (eigener Spielstand).“ (Hinweis `homescreen`; nie
  neben der Erklärung des ersten Tods und nur, wenn die Kopf-Notizen sie nicht verdrängen).
- **Vollbild im Browser-Tab:** Einstellungszeile „Vollbild“ nach „Vibration“, nur mit Fullscreen-API, nicht als
  installierte App und nicht in Capacitor (sonst `null` = keine Zeile, z. B. iPhone-Safari; Integrator: Capacitor); `requestFullscreen({ navigationUI: 'hide' })`
  nur mit der Aktivierung des Tipps (ohne würde Chrome warnen), danach `screen.orientation.lock('portrait')`
  versuchen; `fullscreenchange` (auch Esc/System-Zurück) zeigt die Zeile neu; nie gespeichert.

### 15.4 Juice und Highlights

- **Evolution:** Zeitlupe 0,3 für 0,6 s und Goldblitz (fx) + Banner „EVOLUTION!“ im oberen Drittel (Basis-Icon
  verschmilzt mit dem Evolutions-Icon, Ringwelle, beide Namen aus `CONFIG`) + eigener Klang und Muster. Banner warten
  hinter blockierenden Screens, reihen sich (≤ 4, Duplikate fallen weg, bei Stau je 1,5 s); ein Boss-Banner ist
  dringend (ein Evolutions-Banner blendet in 170 ms aus und kommt danach wieder, wenn weniger als die Hälfte
  gezeigt war); der Combo-Zähler tritt währenddessen zurück.
- **Weitere Zeitlupen:** JÄGER-Tod 0,5 für 0,45 s, Boss-Phasenwechsel 0,6 für 0,32 s; Wünsche verschmelzen (der
  langsamere Start und das spätere Ende gewinnen).
- **Combo:** Meilensteine 25/50/100/200/300/500/1000 als Pop-Wort am Zähler (SAUBER!, STARK!, IM FLUSS!,
  WAHNSINN!, ENTFESSELT!, UNAUFHALTSAM!, LEGENDÄR!) mit `onSfx('combo', index)`; je Frame nur der höchste – und nur
  neue Höhen des Runs (`world.combo.best`, überlebt Kettenbrüche und Wiederbeleben): eine neue Kette nach einem
  Treffer pulst nur den Zähler, ohne Wort und Klang (höchstens 7 Pops je Run, jedes Wort einmal).
- **Übergänge und Beute:** Karten fliegen gestaffelt ein (240 ms, Versatz ≤ 100 ms; Tap-Sperre 450 ms
  unverändert); START: 180 ms Start-Ausblendung des Menüs, das Feld blendet über `#fade` in 340 ms ein (der Run ist
  ab dem ersten Frame steuerbar); Ergebnis zählt mit `count`-Ticks hoch (≤ 15/s); gesammelte Credits funkeln, ein
  Boss-Cache klingt.
- **`prefers-reduced-motion`:** Shake × 0,25, Blitze × 0,35, ruhige Banner und Pops – Klang und Zeitlupe bleiben.

### 15.5 Feinschliff

- **Steuerung** unverändert (§7: fester Joystick unten links, Totzone 10 %, volles Tempo ab 72 %, weiche
  Rumpfdrehung, Knopf federt zurück).
- **Menü passt ohne Scrollen (Integrator):** `menu.js` misst nach dem Zeigen, einem Formwechsel (Mining-Leiste,
  Hub) und jedem Resize die Layout-Höhe (`offsetHeight`, nicht `scrollHeight` – die Einblend-Animation transformiert)
  und blendet bei Platzmangel die Runner-Beschreibung aus (`.vr-menu.is-tight`, Lücken 8 px). Die Container-Queries
  sehen Safe Areas und Plattform-Schriften nicht: vorher lag START bei 360 × 780/800, 375 × 812 und in der 800 px
  hohen Desktop-Spalte 10–39 px unter dem Rand.
- **Hub-Beschriftungen** 10,5 px unter 700 px Höhe, 11 px darüber; bei 320 px Breite 10 px und SAMMELBUCH → BUCH;
  ein Label, das trotzdem abschneidet, wechselt automatisch zur Kurzform. 2.0.1 (`menu.js fitHubLabels`): mit der
  sechsten Kachel RANGLISTE bleiben auf 360 px rund 46 px je Label – eines ohne Kurzform (MISSIONEN, ERFOLGE,
  TROPHIES) oder auch als Kurzform zu breit verliert den Zeichenabstand (`.is-fit`) und bekommt eine passende
  Schrift (mindestens 9 px), erst darunter „…“; vorher war der letzte Buchstabe abgeschnitten. Nach dem Review:
  `scrollWidth`/`clientWidth` sind ganze Pixel (je bis 1 px daneben) – die Schrift passt auf den gemessenen Platz
  minus 2 px, wird nachgemessen und notfalls in 0,5-px-Schritten kleiner; „…“ nur für ein Label, das bei 9 px noch
  abschneidet (`.is-cut`), statt für jedes (ein Bruchteil-Pixel Überstand hieß sonst „MISSIONE…“).
- **Wiederbeleben:** Wer die App in den 650 ms „Belohnung erhalten!“ verlässt, wird trotzdem wiederbelebt (50 % HP,
  der Run wartet in der Pause, kein Tod gebucht); wer mitten im Video geht, bucht den Tod (wie in Stufe 3).
- **Version** `1.0.0` in `package.json` und `CONFIG.version`; `npm run build:sw` als letzter Schritt. Werkzeuge
  und Tests brauchen Node ≥ 22 (`package.json` `engines`): `node --test` löst den Glob `tests/*.test.mjs` erst ab
  Node 21 selbst auf (Windows-Shells expandieren ihn nicht), `tools/browser-check.mjs` nutzt das globale
  `WebSocket` (ab Node 22); entwickelt mit Node 24.
- **Rechtliches und Werbe-Einwilligung** (für den Store-Release, README-Checkliste): `CONFIG.legal = { privacyUrl,
  imprintUrl }` (volle `https:`-Adressen, leer = nicht gesetzt; in 1.0.0 leer; ab 1.0.1 ist `privacyUrl` die Seite
  `datenschutz.html` auf GitHub Pages – eine statische Seite im Projektordner, nicht
  in der Offline-Liste, `navigate` auf sie geht am Service Worker vorbei ans Netz). `main.js` reicht sie mit
  `ui.showSettings(settings, { …, privacyUrl, imprintUrl, onPrivacyOptions? })` weiter: Die Einstellungen zeigen
  nach den Käufen die Gruppe „Rechtliches“ mit den Link-Zeilen „Datenschutz“ und „Impressum“ (`<a class="vr-row
  vr-row-btn vr-row-link" target="_blank" rel="noopener">`, nur für volle `https:`-Adressen, bei gleicher Adresse
  eine Zeile „Datenschutz & Impressum“, Klang `tap`; `settings.js` `legalUrl`/`legalHtml`, ein erneutes
  `showSettings` patcht die Gruppe); ohne gültige Adresse fehlt die Gruppe (die Web-Version 1.0.0 zeigte sie nicht, ab 1.0.1 steht dort
  „Datenschutz“; der
  UI-Selbsttest prüft sie mit Beispiel-Adressen). Eine Funktion `onPrivacyOptions` ergibt die Zeile
  „Datenschutz-Einstellungen (Werbung)“: `main.js` übergibt `showPrivacyOptions` (→ `ads.showPrivacyOptions()`) nur,
  wenn `ads.privacyOptionsRequired()` wahr ist – ein nativer AdMob-Adapter meldet das bei UMP
  `privacyOptionsRequirementStatus === 'REQUIRED'` und öffnet `AdMob.showPrivacyOptionsForm()` (Einwilligung
  jederzeit änderbar und widerrufbar), der Mock meldet `false`. Gebaut vom Integrator (die Doku stand zuerst).

### 15.6 Inhalt und Wirtschaft

1. **Pass-Saisons mit eigenen Skins:** `CONFIG.pass.themes` = Neonnacht (die Stufe-3-Skins), Tiefsee, Sternenstaub,
   Kirschblüte, Dschungel, Gewitter – 35 neue Skins, Plätze free 10/20/30 (`source 'pass'`), premium 5/15/25/30
   (`'premium'`). Saison `s` → Thema `(s − 1) % 6`; Saison 7 ist die erste Wiederholung, der Pass sagt ehrlich
   „Wiederholung – Skins, die du hast, werden zu +300 Credits“. `battlepass.js`: `seasonTheme(season)`,
   `seasonRewards(season)`, `themeOfSkin(id)`; `passView` + `theme`, `repeat`, `repeatText`; Abholen, ALLE ABHOLEN
   und das Gutschreiben beim Saisonwechsel nutzen die Tabellen der betroffenen Saison; `premiumNewSkins` zählt nur
   nicht besessene. `skinsView` zeigt Pass-Skins künftiger Themen erst, wenn sie besessen sind. Kaufdialog nennt
   Saison und Thema, der Saisonwechsel-Toast „Saison Tiefsee“ (eine Zeile auch bei 320 px – „Neue Saison:
   Sternenstaub“ wurde abgeschnitten; ein Themenname über 13 Zeichen stünde allein; UI-Selbsttest misst alle sechs),
   die Ergebnis-Notiz „Pass-Saison 2 „Tiefsee“ gestartet“ (Integrator). Farben (Tests): Schiff ΔE_OK ≥ 0,08 zu jedem anderen Skin und Runner, Schiff + Spur
   ≥ 0,2, Schiff zu Spur ≥ 0,1, Schiff-Helligkeit L_OK ≥ 0,5.
2. **Kernboost – Credit-Senke nach den Upgrades:** `CONFIG.shop.overclock` (Name „Kernboost“, `baseCost 20000`,
   `growth 1.15`, `maxLevel` 2.0: 25 statt 100, „+2 % Grundschaden je Stufe“ = +0,02 auf den Schadens-Multiplikator,
   derselbe Topf wie Waffenkalibrierung und Energiezelle, Icon `turbo`), frei, sobald alle 16 Upgrades auf Max sind. **Name (nach dem
   Review):** bis 1.0 hieß sie „Übertakten“ – einen Buchstaben vom Passiv „Übertakter“ entfernt, das die
   Evolutions-Hinweise nennen („Evo braucht: Übertakter“), beides las sich als eine Sache; „Kalibrierung“ stünde neben
   „Waffenkalibrierung“. Die IDs (`overclock`, `profile.overclock`, Erfolg `overclock10`) blieben, keine Migration; ein
   Test hält Shop- und Erfolgsnamen ≥ 4 Buchstaben von jedem Passiv-, Waffen-, Evolutions-, Upgrade- und Runner-Namen
   entfernt. `shop.js`: `upgradesMaxed`,
   `overclockUnlocked`, `overclockLevel`, `overclockMaxLevel`, `overclockCost(level)` (auf 100 gerundet, `null` bei
   Max), `canBuyOverclock`, `buyOverclock`, `buy(p, 'overclock')`; `computeMetaBonuses` addiert `level × mods`
   (gekaufte Stufen wirken weiter, falls ein Update wieder sperrt); `countAffordable` zählt die nächste Stufe mit.
   `profile.overclock` 0..maxLevel (Saves neuerer Builds bis 1000), `PROFILE_VERSION` bleibt 2. Shop: Karte
   KERNBOOST am Ende der UPGRADES (gesperrt mit „Alle Upgrades auf Max: 12/16“ samt Fortschrittsbalken; frei:
   „Stufe 24/25“, 2.0 der echte Schadens-Multiplikator jetzt → nach der nächsten Stufe aus Runner und
   `computeMetaBonuses`, ohne Passive – „Schaden ×1,78 → ×1,80“, `views.js` `totalText` / `nextText` –, Preis, „Gilt
   nicht in der Daily“). Erfolg „Volle Kraft“ („Bring Kernboost auf Stufe 10.“, +5.000), Fast-geschafft-Notizen (nur, wenn der
   Rest ≤ 2 × max(Credits dieses Runs, Durchschnitts-Run, 100) ist, §14.1 – späte Stufen sonst Wochen zu früh: im
   700-Run-Karrieremodell fielen die Notizen der Runs 451–700 von 69 auf 13). Daily und Rangliste bleiben ohne Meta.
   Karriere (90 Tage, Stufe-3-Modell mit Tagesbonus, Missionen, Daily, Mining und Pass, **ohne** CREDITS
   VERDOPPELN): ein regelmäßiger Spieler hat den Shop an Tag 18–20 voll, Kernboost Stufe 8–9 / 16 / 19–20 an Tag
   30 / 60 / 90. Wer jedes Ergebnis verdoppelt (freiwillige Werbung, mit Werbefrei sofort), verdoppelt die behaltenen
   Credits seiner Runs und ist deutlich schneller (Schätzung eines Review-Modells, nicht nachgemessen: Shop rund ein
   Drittel früher voll, Kernboost an Tag 90 ≈ 5 Stufen höher).
   Mit Stufe 20 fordert Heat weiter (Sim-Tor: Median 520 s, der Boss kein Selbstläufer); das Tor prüft Stufe 20,
   laut der Messung in `CONFIG.shop.overclock` stirbt auch Stufe 78 im nie extrahierenden Bot-Run (Median ≈ 9 min).
3. **Daily-Punkte im HUD:** höchstens 2×/s `dailyScore(getRunSummary(world)).score` → `ui.hud.setDailyScore` (Chip
   „★ 12.345“ unter dem Timer, nur in der Daily; `hud.show()` setzt ihn zurück); die Pause zeigt „★ Punkte … ·
   Bestwert heute …“ (`dailyBest(profile, Tag aus dem Seed)`).
4. **Akku:** Das Menü – und eine Pause oder ein Ergebnis mit eingefrorenem Canvas – drosselt nach 8 s ohne Eingabe
   auf 10 Bildaufrufe/s (`loop.throttle`, Timer statt jedes rAF); jede Eingabe (Zeiger, Rad, Taste) und die Rückkehr
   in den Vordergrund wecken sofort. `#app.vr-idle` hält jede Endlos-Animation in `css/ui.css` an (das Logo ruht in
   voller Helligkeit; Einblendungen und Toasts laufen weiter – eine neue `infinite`-Animation gehört in diesen Block;
   für Skin-Chips, Shop-Swatches und Skin-Zeilen prüft das `tests/skins.test.mjs`).
   Der AudioContext schläft auf dem ruhenden Screen nach 3 s Stille (nicht, solange ein Song spielt) und immer, wenn
   Musik und Effekte beide aus sind (gemessen: Menü mit Musik aus → Kontext `suspended`, eine Bewegung weckt ihn). Ein
   laufender Run drosselt nie.

### 15.7 Tests (Stand 1.0.0)

- `npm test`: 177/177 (~70 s; sim 31, meta 82, rewards 24, services 14, pwa 26). Neu: `tests/pwa.test.mjs` (26:
  Precache-Liste vollständig und ohne dev/Tests/Werkzeuge/Musik, `sw.js` im Fake-Worker – Install mit Hash-URLs,
  Wiederholung nach Fehler, Updates kopieren unveränderte Dateien, Erstbesuch kopiert aus dem HTTP-Cache und nie eine
  veraltete Kopie, ohne `crypto.subtle` alles laden, Musik-Vorwärmen nur aus dem HTTP-Cache, Aktivieren, Nachrichten,
  Routing auch im Unterordner, Musik-Cache, gekürzte Offline-Liste –, `CONFIG.version` = `package.json`, Manifest und
  App-Identität ohne `id`, Icons (deckende als RGB), `index.html`, `core/pwa.js`: Persistenz einmal je Sitzung, nie
  bei schon persistiert, wirft nie, Capacitor, installiert/iOS-Tab); Inhaltstests für Saison-Themen 1–7 mit
  Wiederholung, Abholen und Gutschrift, Skin-Farben, Kernboost (Kosten, Freischaltung, Bonus, Normalisierung, Daily,
  Namensabstand zu allen Karten- und Shop-Namen), Fast-geschafft-Grenze (späte Stufe, Mitte, 0- und 1-Credit-Run)
  und das Meta-Tor mit Stufe 20.
- Audio-Labor: `run()` 0 Probleme (68 Varianten, 3 Kampfszenen mit Mix-Spitze −4,8 … −7,0 dBFS und 0 verworfenen
  Klängen, Handy-Modell: leisester Effekt außer `count` −10,1 LU unter der Musik; Nahtstellen mit Schleife −1,7 …
  −3,3 LU, keine Bass-Lücke; einzige Notiz: das Menü hat keine Schleifenpunkte), `selfTest()` 26 Schritte ohne Probleme
  (u. a. NOCHMAL während der Menüsong entpackt, Wechsel während des Entpackens, vorbereiteter Boss-Song sofort,
  Leerlauf-Schlaf). UI-Selbsttest 361/361 (360 × 740 und 390 × 844).
- Schlussprüfung 1.0.0 (360 × 740, Wegwerf-Profile, null Konsolenfehler und -warnungen): Bot 60 s (`frameMs` 0,39,
  `simMs` 0,1); `--touch --no-autoplay` 20 s auf frischem Profil (Sofort-Run, kein Fenster, Audio nach dem Loslassen
  entsperrt, `zone1` aus der Datei, fester Stick steuert, Knopf federt zurück); Run → 10 s vor dem Zonen-Boss
  `prepared: 'boss'` → Zonen-Boss: Wechsel in 0 ms ab 17,7 s → besiegt: `zone1` setzt bei 18,6 s fort → Tod: Song
  bleibt in den FX → Ergebnis `'menu'` → MENÜ (Song läuft weiter); Ducken bei Pause, Karten und Kauf-Demo; Musik aus
  / beides aus (Kontext schläft, nichts entpackt) / Vibration aus / alles an (Menüsong setzt fort); Menü-Leerlauf
  10 Bildaufrufe/s, Musik aus → Kontext schläft, eine Bewegung weckt; Evolution (Zeitlupe 0,3, Banner, Klang,
  Muster `evolve`); Pass-Saisons 1–7 (Themen, Wiederholungs-Notiz in Saison 7, Toasts „Saison <Thema>“); Kernboost
  frei → 2 Stufen gekauft → `metaDamage` 0,34 (Upgrades 0,3 + 2 × 0,02), Daily 0; Daily-Chip live (≤ 2×/s), Pause
  „Punkte · Bestwert heute“; `--offline` kalt und warm fehlerfrei (Netz von Seite und Worker blockiert, 90 Dateien
  im App-Cache); `--install` ohne Manifest- und Installierbarkeits-Fehler (`appId` `…/?source=pwa`); Update-Ablauf
  (zweite VERSION wartet nach 0,2 s, kein Toast im Run, Toast im Menü, nächster Start übernimmt, nur der neue
  App-Cache bleibt); Release-Host `localhost.` ohne `__vr`, Cheats und Bot; `--reduced-motion`; `--cpu 4` Bot 200 s
  (`frameMs` 2,9, `simMs` 0,4 bei 60 fps) und das erste Öffnen von Pass, Erfolgen, Sammelbuch und Shop (42–103 ms bis
  zum Bild); Erststart mit `--net 8000:80 --cpu 4` (Run läuft nach dem Boot sofort, `zone1.mp3` vor `menu.mp3`).
  Diese Prüfungen gehören zu jedem Release (README „Headless-Browser-Checks“).
- Browser (Stand der Stufen-4-Integration, Wegwerf-Profile, null Konsolenfehler und -warnungen): Erststart = Sofort-Run ohne Fenster, Audio vor der
  Geste gesperrt, nach dem ersten Loslassen Zonensong aus der Datei; Menü → Run → JÄGER (Zonensong bleibt) →
  Zonenboss (`'boss'` ab 17,7 s) → besiegt (Zonensong setzt fort) → Tod (Song bleibt in den FX) → Ergebnis
  (`'menu'`); Ducken bei Karten, Pause, Portal, Wiederbeleben-Angebot und -Video, Kauf-Demo, Interstitial; Musik-,
  Effekt- und Vibrations-Schalter erreichen `audio.state()`/`haptics.state()`; UI-Klänge (open, close, tap, buy,
  claim, 9–24 count-Ticks, pick, combo) samt Vibration; Evolution (Banner, Zeitlupe 0,3, Klang, Muster) und
  Combo-Pop; Offline kalt und warm (Musik aus dem Cache); installierbar ohne Fehler; Update-Ablauf (zweite VERSION
  wartet, kein Toast im Run, Toast im Menü, nächster Start übernimmt mit genau einem Neuladen, nur der neue
  App-Cache bleibt); kein Service Worker in Capacitor und auf `http://<LAN-IP>`; Release-Host ohne `__vr`;
  Layouts 360 × 640 bis 430 × 932, Notch-Insets und Desktop-Spalte; reduzierte Bewegung; Bot 60 s (`frameMs` 0,3,
  `simMs` 0,04); Pass-Saisons 1–7; Kernboost (frei → Kauf → `metaDamage` 0,5 = Upgrades 0,3 + 10 Stufen, Daily 0);
  Daily-Chip und Pausen-Bestwert; Menü-Leerlauf (10 Bildaufrufe/s nach 8 s, sofort wach); `www/` bootet online und
  offline.

### 15.8 Beim Integrieren entschieden, bekannte Grenzen

- **Integriert/korrigiert:** keine Vibration bei `tap` (§15.1); `sw.js` speichert `tracks.json` beim Install,
  kopiert schon geladene Songs aus dem HTTP-Cache und liefert offline nur die vorhandenen Songs (§15.3) –
  `tools/browser-check.mjs --offline` behandelt einen fehlschlagenden Musik-Request deshalb auch beim kalten Start
  als Fehler; das Menü passt per Messung auf jeden Bildschirm (§15.5); Saison-Toast und -Notiz nennen das Thema;
  `report()` mit `overclock`, `metaDamage`, `damage`; `npm run check:sw`; Version 1.0.0.
- **Nach dem Review (Fixer-Runde und Schlussprüfung 1.0.0):** Combo-Wörter nur bei neuen Höhen des Runs; Leerlauf
  hält alle Endlos-Animationen an und lässt den AudioContext schlafen; Kernboost-Karte ohne „/100“ und Stufenbalken
  (2.0 mit der Obergrenze 25: „Stufe n/25“);
  `--vr-faint` mit 4,8 : 1 Kontrast; Songs nur mit Musik an und nacheinander geladen, der Song der Daily-Zone vorab,
  der Boss-Song 10 s vor dem Zonen-Boss entpackt, taktgenaue Schleifen ohne Outro, Decode-Rennen bei schnellem
  NOCHMAL behoben, große Klänge mit Körper für Handy-Lautsprecher, Zufallsvariation häufiger Klänge; Manifest ohne
  `id`, Updates laden nur geänderte Dateien, Icons deckend als RGB und 44 % kleiner, Versions-Abgleich in `build-sw`;
  Spielstand als dauerhaft angefragt, iOS-Tab-Tipp; Saison-Toast „Saison <Thema>“; „Übertakten“ heißt „Kernboost“
  (Erfolg „Volle Kraft“), Fast-geschafft-Notizen nur bis etwa zwei Runs vor dem Ziel; „Rechtliches“ in den
  Einstellungen und `ads.privacyOptionsRequired`/`showPrivacyOptions`; `.gitignore` für Signatur-Schlüssel;
  PNG-Favicon als Rückfall; `browser-check` mit `--cpu`, `--net`, `--http-cache` und Node-Prüfung.
- **Bekannt/offen:** Die Pegel sind gemessen, nicht am Handy gehört – ein Hördurchgang auf einem echten Gerät lohnt
  (jeder Effekt hat seinen Regler in `LEVEL_DB`; der Handy-Durchgang des Labors ist ein Modell). Die Suno-Songs
  werden über ihre Länge 1–2,5 % schneller: die Schleifenpunkte sind per Beat-Tracking gesetzt (Takt an der Naht auf
  1,5 ms genau), an der Naht springt das Tempo um so viel zurück; nach jedem neuen Kodieren neu messen; der Menüsong hat keine Schleife (seine Rhythmus-Analyse war nicht eindeutig,
  die Naht sackt dort hörbar ab – er läuft im Menü, wo das kaum auffällt). Ton gibt es erst ab dem ersten Loslassen
  eines Fingers (Plattform-Regel, §15.1). **Spielstand auf iPhone/iPad:** Ein Safari-Tab verliert allen
  Seiten-Speicher (Spielstand und `.bak`) nach 7 Tagen Safari-Nutzung ohne Besuch, was `persist()` auch sagt; die
  Home-Bildschirm-App ist ausgenommen, hat aber eigenen Speicher (der Tab-Spielstand zieht nicht um) – darum der
  einmalige Tipp (Hinweise `persist`/`homescreen`). In Chrome wird `localStorage` nicht vom Speicher-Kontingent
  geräumt; `persist()` schützt dort vor allem die Offline-Caches. Den Vollbild-Schalter mit echtem Tipp prüft headless niemand
  (geprüft: Zeile, Zustand, kein Aufruf ohne Geste). Der allererste Offline-Start direkt nach dem ersten Besuch hat
  die Songs nur, wenn der HTTP-Cache sie hielt (GitHub Pages ja, der `no-store`-Dev-Server nicht: dann Synth-Musik).
  Über `http://<LAN-IP>` gibt es weder Service Worker noch Installation (kein sicherer Kontext). Aus Stufe 3 bleibt:
  Daily-Runs sind nur innerhalb einer Engine bitgleich; die Online-Bestenliste ist vorbereitet, nicht aktiv; ein
  migriertes Profil beginnt mit leerem Sammelbuch; die Debug-Uhr nur vorwärts stellen; eine auf die laufende Saison
  übertragene Pass-Saison kennt nur das Profil; automatische Fenster warten auf den ersten Tipp. Für Capacitor
  (README): `audio.suspend()` während echter Werbung, kein Service Worker, `@capacitor/haptics` statt
  `navigator.vibrate` (iOS), die npm-Plugins über eine mit esbuild gebündelte `src/native/plugins.js` nur in
  `www/` (ohne Bundler löst der Browser `@capacitor/…` nicht auf; die Web-Version bleibt ohne Build-Schritt und
  lädt die Datei nie), Rechtstexte und UMP-Datenschutz-Optionen (§15.5). Die Karriere-Zahlen (§15.6) rechnen ohne
  CREDITS VERDOPPELN – eine Messung mit 0 / 50 / 100 % verdoppelten Runs steht aus.

## 16. Android-App (Capacitor) – wie gebaut (1.1.0)

Dasselbe Spiel in einer Capacitor-8-Hülle für Google Play (nur Android; iOS braucht einen Mac). Die Website
bleibt unverändert und lädt nichts davon. Bauen, Konten und Store: README „Android-App“.

- **Erkennung:** `main.js` setzt `NATIVE_APP` aus `window.Capacitor.isNativePlatform()` und lädt dann für die
  Meta-Module `adsService` / `purchaseService` `src/native/ads-admob.js` / `src/native/purchases-play.js`
  statt der Mocks (gleiche Schnittstellen wie §14.1). Fehlt ein nativer Adapter, gibt es in der App keine
  Werbung bzw. keine Käufe – nie die Demo-Dialoge der Website.
- **Plugins:** `src/native/plugins.js` exportiert AdMob (`@capacitor-community/admob`), NativePurchases
  (`@capgo/native-purchases`) und Haptics (`@capacitor/haptics`); `tools/build-android.mjs` bündelt die Datei
  mit esbuild über die Kopie in `www/`. `src/native/native.js`: `isNativeApp()`, `loadPlugins()` (lehnt auf der
  Website ab) und `installNativeVibrate()` – ersetzt `navigator.vibrate` durch Haptics-Pulse (Muster als Kette);
  `services/haptics.js` prüft `navigator.vibrate` deshalb bei jedem Puls, nicht beim Erzeugen.
  `@capacitor/app`: Sein natives Back-Handling ruft `history.back()` (popstate-Guard) – das geht nur, solange
  **kein** `backButton`-Listener registriert ist; 2.0 hört nur auf `pause` / `resume` / `appStateChange` (§17).
  `VrSystem` ist das eigene Plugin der App (`VrSystemPlugin.java`, `resumeTimers()`).
- **Werbung** (`ads-admob.js`): `start()` – erst die UMP-Einwilligung (`requestConsentInfo()`, bei `REQUIRED`
  `showConsentForm()`), dann – erst wenn sie Werbeanfragen erlaubt (`canRequestAds`) – `AdMob.initialize()` und
  je eine Rewarded- und eine Interstitial-Anzeige vorladen (Fehlschlag: neuer Versuch nach 15 s … 5 min, ebenso
  für ein gescheitertes `initialize()` – 2.0-Review: sonst gab es bis zum Neustart keine Werbung; 2.0-Audit:
  vorher startete das SDK vor der Einwilligung). `DELAY_APP_MEASUREMENT_INIT` im Manifest hält die App-Messung des
  SDK bis dahin an. `main.js` ruft `startAds()` nur auf ruhigen Bildschirmen: Menü und Ergebnis
  ab dem 2. Run (der erste Start bleibt ohne Popups). Mit Werbefrei startet das SDK nie. Geladen wird nur bei
  `canRequestAds`; ein Test-Build (`CONFIG.native.admob.testing`, Googles Test-Anzeigenblöcke) lädt auch, wenn
  die Einwilligungsabfrage scheitert (Googles Beispiel-App-ID hat keine Mitteilung). `showRewarded` → `true` nur
  mit Belohnung (der Show-Aufruf löst erst beim Verdienen auf; dazu das `Rewarded`-Event, 300 ms Nachlauf nach
  `Dismissed`); `rewardedAvailable()` = Anzeige geladen; `interstitialDue()` nur mit geladener Anzeige;
  `hidesPage: true`. Eine Anzeige endet nur mit den SDK-Ereignissen (`Dismissed`, `FailedToShow`), nie mit der
  Sichtbarkeit der Seite: Die AdMob-Activity ist durchscheinend, eine Unterbrechung (Bildschirm aus, Anruf)
  macht die Seite unsichtbar und wieder sichtbar, während das Video weiterläuft – zu Ende geschaut zahlt es
  (2.0-Audit), genau einmal. Fehlt das Schließen-Ereignis, beendet das `resume` des App-Plugins (MainActivity
  läuft erst wieder, wenn die Anzeige weg ist) sie nach 2,5 s mit dem, was sie verdient hat. Während einer
  Anzeige ist das Spiel stumm (`onShow` / `onClose` → `audio.suspend()` / `resume()`; die Seite bleibt unter der
  Anzeige sichtbar). `privacyOptionsRequired()` / `showPrivacyOptions()` aus der UMP-Info (eine spätere
  Einwilligung startet das SDK dann).
- **Wiederbeleben mit echter Anzeige:** Weil `hidden` dann auf das Ergebnis wartet, legt `main.js` vor dem Video
  die Todes-Zusammenfassung unter `voidrunners.pendingDeath` ab und löscht sie danach; stirbt die App während
  des Videos, bucht der nächste Start den Run als Tod (`applyRunResult`, doppelte runIds zählen nicht).
- **Käufe** (`purchases-play.js`): Produkte = `CONFIG.products` mit denselben IDs in der Play Console (`noads`,
  `starter`, `bundle`, Echtgeld-Skins einmalig – bestätigt; Pakete und Booster verbraucht; `pass` je Saison).
  Preise aus dem Store (`priceString`) – 2.0: in der App nur diese (Shop, Angebotskarte, Pass-Blatt; `main.js` `storeProducts()` gibt den
  Views bis zu Plays Antwort `[]`): ein Produkt, das der Store nicht liefert, zeigt keinen geratenen Preis und ist
  nicht kaufbar („Gerade nicht verfügbar“, `views.productBlock`, auch in `purchaseProduct`); fehlt ein Preis, fragt
  `refreshMissingPrices()` den Store beim Öffnen von Menü, Shop und Pass-Blatt erneut (offline gestartet; 2.0.1:
  höchstens alle 10 s, `PRICE_RETRY_MS`, und `refreshProducts()` stellt immer nur eine Anfrage zugleich), und ein
  offenes Pass-Blatt bekommt den Kaufknopf mit der Antwort – bis dahin steht dort „Gerade nicht verfügbar“; die
  Web-Demo zeigt die CONFIG-Preise ihres Probe-Stores. Lehnt `purchaseProduct` einen Kauf über einen vorher
  gezeichneten Knopf ab, sagt der Bildschirm den Grund (2.0.1): der Shop in der Zeile und als eigene kurze Meldung
  (`productBlock().short`, nie „Kauf abgebrochen“), das Pass-Blatt in der Statuszeile; die Angebotskarte schließt
  sich, und ein Hinweis nennt den Grund.
  `purchase` → Play-Kaufblatt →
  `onGrant` → erst danach bestätigen bzw. verbrauchen. 2.0-Audit:
  - **Eine Warteschlange:** Das Plugin hat einen einzigen BillingClient und schließt ihn bei jedem Aufruf –
    überlappende Aufrufe verloren ihre Antwort. Jeder NativePurchases-Aufruf läuft nacheinander; einer ohne
    Antwort zählt nach 30 s als Fehler (nur das Kaufblatt hat keine Frist). Eine Preisabfrage, die kommt, während
    eine wartet oder läuft, teilt deren Antwort (2.0-Review: jede Gutschrift fragt die Preise neu ab – ein Kauf
    wartete auf einem neuen Handy hinter einer Abfrage je wiederhergestelltem Produkt). `restorePurchases()` wird nie
    gerufen (es bestätigte offene Käufe, Pakete eingeschlossen); `capacitor.config.json` setzt
    `NativePurchases.autoFinishTransactions: false` (wirkt nach `cap sync`, das `tools/build-android.mjs` macht).
  - **Abgleich** (`recover()` beim Start und bei jeder Rückkehr, `restore()`, der Weg bei „schon gekauft“): Plays
    Kaufliste → jeder gekaufte, noch nicht abgeschlossene Kauf wird gutgeschrieben (Pakete einmal je Token) und
    dann abgeschlossen – ein Paket wird verbraucht, auch wenn es schon bestätigt ist. Lehnt `main.js` die
    Gutschrift ab (`onGrant` → `null`: kein Profil, ein Paket-Token, den das Profil nicht nimmt), bleibt der Kauf
    offen – nie ein verbrauchtes Paket ohne Credits (2.0-Review); Play erstattet, was 3 Tage offen bleibt. Was
    der eigene Eintrag `voidrunners.playstore` noch nicht kennt (neues Handy, leiser Abgleich offline
    gescheitert), kommt als wiederhergestellt – ein gescheiterter erster Abgleich wiederholt sich so von selbst.
  - **Pass:** bleibt bestätigt, solange seine Saison läuft (wiederherstellbar nach Neuinstallation, neuem Handy
    oder zurückgerolltem Spielstand), und wird verbraucht, sobald sie vorbei ist – der nächste Pass ist dann
    kaufbar. Seine Saison: die, für die dieses Gerät ihn gutschrieb (Token im Eintrag; das Profil kann der Uhr
    voraus sein), sonst die Saison seines `purchaseDate`. Vor dem Kauf eines Passes läuft der Abgleich: Ein Pass
    einer vergangenen Saison würde Play sonst „schon gekauft“ melden lassen. Grenzfall (bekannt, 2.0-Review): Eine
    ausstehende Pass-Zahlung, die erst nach dem Ende ihrer Saison bestätigt wird, zählt für die laufende Saison,
    wenn das Profil schon in ihr ist (`meta/battlepass.grantPremium`), ist bei Play aber der Kauf der vergangenen –
    sie wird verbraucht, und nach einer Neuinstallation oder einem zurückgerollten Spielstand kommt der Pass dieser
    Saison nicht zurück (Plays Kauf trägt nur sein `purchaseDate`).
  - **Werbefrei, Starterpaket, Bündel** (2.0-Review): Das Bündel gibt Werbefrei und das Starterpaket, Play führt
    alle drei als getrennte Produkte. Vor ihrem Kauf läuft deshalb auch der Abgleich: Hält Play eines, das dasselbe
    gibt (nach einem gescheiterten Abgleich beim Start fehlt es nur im Profil), kommt `owned` ohne Kaufblatt statt
    einer zweiten Zahlung; ohne Plays Liste wird keins davon verkauft (`unavailable`).
  - **Fremder Kauf im Kaufblatt** (2.0-Review): Das Plugin beantwortet das offene Kaufblatt mit dem ersten Kauf
    jeder Kauf-Meldung – auch dem eines anderen Produkts (eine ausstehende Zahlung, die gerade durchging, ein
    Promo-Code). So einer wird nie als das gekaufte Produkt gutgeschrieben oder abgeschlossen: `pending`, und
    `recover()` nimmt jeden Kauf unter seiner eigenen ID.
  - **Fehler nach `err.code`:** `USER_CANCELED` → `cancelled` („Kauf abgebrochen“); `ITEM_ALREADY_OWNED` →
    `owned` mit Abgleich (gibt zurück, was Play hält; `retry`, wenn nur ein alter Kauf im Weg war);
    Netz-/Billing-Fehler, Produkt unbekannt, ein Abgleich, der Play nicht fragen konnte → `unavailable` („Google
    Play ist gerade nicht erreichbar …“, nie „Schon gekauft“ für etwas, das dem Profil fehlen kann);
    `pending` (Zahlung offen: Toast, kommt automatisch – auch, wenn Plays Liste noch eine offene Zahlung dafür
    hält und Play deshalb ablehnt, 2.0-Review). `restore()` lehnt ab, wenn Play nicht gefragt werden
    konnte – die Einstellungen sagen dann „Wiederherstellen fehlgeschlagen“, nie „Keine Käufe gefunden“.
  - **Rückerstattungen (Entscheidung 03.12.2026):** Nichts wird automatisch entzogen. Ein erstatteter Kauf
    verschwindet nur aus Plays Liste; eine Abfrage, die fälschlich leer zurückkommt, darf einem zahlenden Spieler
    nie etwas wegnehmen. Die Kehrseite: Wer sich Werbefrei oder einen Skin erstatten lässt, behält ihn.
  Eigener Eintrag `voidrunners.playstore` (IDs, Pass-Saisons, Saison je Pass-Token) für `owns()`. Keine
  serverseitige Belegprüfung. Tests: `tests/purchases-play.test.mjs` (eine Google-Play-Attrappe mit dem Verhalten
  von @capgo/native-purchases 8.9.6: ein BillingClient, Fehlercodes, Auto-Bestätigen), `tests/ads-admob.test.mjs`,
  `tests/shop-purchases.test.mjs`.
- **Natives Projekt** (`android/`): App-ID `io.github.pettocrypto_hash.voidrunners`, Hochformat (Manifest),
  Vollbild (SystemBars `hidden` in `capacitor.config.json` + `MainActivity` blendet die Leisten bei jedem
  Fokusgewinn wieder aus), dunkler Start (Splash-API, `vr_background`), Icons aus `tools/make-icons.mjs`,
  AdMob-App-ID über `android/gradle.properties` → Manifest-Platzhalter, `DELAY_APP_MEASUREMENT_INIT` (2.0-Audit:
  keine App-Messung des Werbe-SDK, bevor die App es startet), `versionName`/`versionCode` aus
  `CONFIG.version`, Release-Signatur aus einer Properties-Datei außerhalb des Projekts.
- **Website-Precache:** `src/native/` ist ausgeschlossen (`tools/build-sw.mjs`, Test in `tests/pwa.test.mjs`).
- **Store:** `store/` – Eintragstexte, Datensicherheit, Feature-Grafik und Screenshots (`tools/store-shots.mjs`).
- **Debug-Builds (2.0)** sind eine eigene App: `applicationIdSuffix ".dev"`, Name „VOID RUNNERS DEV“
  (`android/app/src/debug/res/values/strings.xml`). Sie installieren sich neben der Play-Version und haben
  ihren eigenen Spielstand – ein Test-Build kann den echten nie überschreiben. Release-Builds unverändert.

## 17. Lebenszyklus und Unterbrechungen – 2.0, Phase 1

Anlass: Auf dem Handy konnte das Spiel bei einer Push-Benachrichtigung hängen oder einfrieren. Die genaue
Ursache auf dem Gerät ist (Stand Phase 1) nicht bewiesen; die Mechanismen, die dazu führen können, sind alle
abgedeckt, und das Protokoll (unten) zeigt beim nächsten Fall, welcher es war.

**Zustände** (`core/lifecycle.js`), abgeleitet aus drei Fakten – Seite sichtbar, Fenster fokussiert, Activity
fortgesetzt (Android, `@capacitor/app` `pause`/`resume`):

| Zustand | Bedeutung | main.js |
|---|---|---|
| `active` | sichtbar, Fokus, Activity läuft | Spiel läuft |
| `inactive` | sichtbar, aber Fokus woanders (Benachrichtigungsleiste, Banner auf manchen Geräten, Systemdialog, anderes Fenster) oder Activity pausiert | **Halten:** `softHold` – `step()` macht nichts, FX/Zeitlupe stehen, keine Render-Extrapolation, kein Pause-Panel, Finger bleiben; nur gehaltene Tasten werden losgelassen. Zurück innerhalb von 1,5 s (`HOLD_GRACE_MS`): weiter, ab 250 ms gehalten mit kurzer Zeitlupe (0,2 → 1 über 0,35 s). Länger: `autoPause()` wie bisher (Pause-Panel bzw. Wunsch während Karten/Portal). Ein Wiederbelebungsangebot hält seinen Countdown samt Ring und Rückfallgrenze in main.js, solange der Fokus fehlt (`syncReviveHold` → `ui.holdRevive`), und läuft danach mit dem Rest weiter |
| `hidden` | Seite nicht zu sehen (Hintergrund, Bildschirm aus, anderer Tab) | `leaveApp()`: Pause, `commitOnLeave`, `flushSave`, Audio `suspend`, Protokoll speichern; zurück: `loop.kick()` + `onReturn()`. `pagehide` = dasselbe mit `pageGone` |

Der Bot ignoriert den Fokus (DevTools anklicken stoppt `?bot=1` nicht). **Selbstheilung**, weil Ereignisse auf
einer WebView verloren gehen können: jede Berührung, jeder Tastendruck und jede Touch-/Stift-Bewegung
(`life.touch()`) stellt Fokus und Activity wieder her (die Maus nur per Klick); ein Frame auf einem laut
`document.hidden` sichtbaren Dokument stellt die Sichtbarkeit wieder her. `document.hasFocus()` wird nie gepollt.

**Timer** (`core/timers.js`): Android kann die JavaScript-Timer der WebView anhalten, während sie weiter zeichnet
(`WebView.pauseTimers()` gilt für den ganzen Prozess; SDKs rufen es). Dann hingen alle Abläufe, die auf einen
Timer warten – Kartenwahl (150 ms Bestätigung), Bildschirmwechsel, Werbe-Ergebnis. Deshalb laufen alle Timer von
UI, Diensten, Speicher (`saveSoon`), Audio, PWA und nativen Adaptern über `setTimer`/`setEvery`: zwei Uhren
(Browser-Timer und Frames), es feuert, was zuerst kommt; die Frame-Pumpe greift erst 50 ms nach Fälligkeit, gesund
feuert also immer der Browser. Frames kommen aus `frame()` (`pumpTimers()`) und, für kurze Einmal-Timer
(≤ 5 s), aus einer eigenen rAF-Kette – so sind auch der Boot und gedrosselte Ruhe-Bildschirme abgedeckt. Eine
**Sonde** (Null-Timeout etwa jede Sekunde) meldet einen angehaltenen Timer-Strom bei laufenden Frames
(`onTimerStall` → Protokoll + nativ `resumeTimers`), während des Anhaltens alle 5 s eine neue Sonde, bis sie
wieder feuert. Ausnahmen: `core/loop.js` (der Drossel-Timer der Ruhe-Bildschirme; steht er, weckt die nächste
Berührung), `main.js`-Boot-Timeout, Tests.

**Schleife:** `loop.kick()` bei jeder Rückkehr (sichtbar, Fokus zurück): ein Frame unterwegs, nie eine zweite
Kette, keine Zeitschuld (`last = now`, Akkumulator leer). Lange Pausen erzeugen so keine Delta-Sprünge.

**Audio:** `audio.heal()` (etwa 1×/s aus `syncAudio`) startet einen Kontext neu, den das System angehalten hat,
obwohl er laufen sollte (Anruf, andere App, WebView-Rückkehr ohne Ereignis). Eine Geste auf sichtbarer Seite hebt
ein hängengebliebenes `suspend` auf (das „sichtbar“-Ereignis kam nie).

**Android:** `MainActivity` ruft bei `onResume` und jedem Fokusgewinn `WebView.resumeTimers()`; das Plugin
`VrSystem` (`resumeTimers()`) erlaubt dasselbe aus der Seite. `src/native/native.js` `bindNativeLifecycle()`
setzt das dritte Fakt aus den `pause`/`resume`-Ereignissen. Stirbt der WebView-Renderer (`onRenderProcessGone`,
seit Phase 1.5), startet `MainActivity` neu – seit dem 2.0-Audit erst, wenn die Activity wieder gestartet ist (im
Hintergrund bootete die Seite sonst versteckt und lud das ganze Spiel unter demselben Speicherdruck); nach mehr als
2 echten Abstürzen binnen 60 s endet die App wie ohne Handler, statt endlos neu zu laden.

**Run-Sicherung** (`src/game/snapshot.js`, `sim.snapshotWorld` / `restoreWorld` / `worldDigest`,
`SNAPSHOT_VERSION` 1): Beim Verlassen der App (`hidden` / `pagehide`) legt `main.js` einen laufenden Run
(`playing`, `levelup`, `portal`; nie mit Bot) unter `voidrunners.run` ab: `{ v: 1, version, at, runId,
adReviveUsed, summary, world }` – etwa 10–35 KB, späte volle Runs ~130 KB, alle Pools voll ~300 KB, 1–4 ms.
Kommt die Seite zurück, wird er wieder gelöscht (nichts ging verloren; nie während des Boots – dann gehört er
noch der Sitzung davor); ebenso bei jedem neuen Run und sobald
ein Run gebucht ist (`commitRun`). Beendet Android die App im Hintergrund, setzt der nächste Start den Run fort
(`resumeSavedRun()` vor Menü/Erststart, einmal verbraucht): im Pause-Fenster mit „Run wiederhergestellt“
(`opts.note` der Pause), bzw. direkt mit den wartenden Karten / der Portal-Entscheidung. Läuft dieser Start noch
verborgen (Android baut die Activity nach einem beendeten Renderer im Hintergrund neu), wird der Run sofort
wieder gesichert – es folgt kein `hidden`, und ein zweites Beenden darf ihn nicht kosten. Verbraucht wird er nur
von einer Sitzung, die buchen kann (`canBookRuns`: Speicher und `applyRunResult`; ein Ersatzprofil reicht
nicht). Fehlt ein Meta-Modul, lässt die Sitzung ihn unberührt (`keptRunWaits`: kein Löschen, kein Überschreiben)
bis zum nächsten Start. Ist die Meta-Schicht nur verspätet (6-s-Zeitlimit des Boots, 2.0.1), läuft der Run trotzdem
gleich weiter – nie ein Ersatz-Run auf dem Ersatzprofil an seiner Stelle – und bleibt gesichert: Nur sein eigener
neuerer Stand ersetzt die Sicherung (`keptRunId`), Löschen wartet. `lateMeta` übernimmt ihn, ohne etwas zu starten
oder zu buchen; sein Ende bucht ihn einmal wie jeden Run. Endet er, bevor sie da ist, ersetzt sein Ende die
Sicherung (`keepRunEnd`: `summary` ohne `world`, `ended: true`): `lateMeta` bucht es und zeigt das Ergebnis mit der
Gutschrift, sonst der nächste Start (ohne Toast – sein Ergebnis war schon zu sehen); nie wird er von vorher fortgesetzt.
NEUSTART gibt ihn wie bei jedem Start auf (nicht gebucht). Kommt die Meta-Schicht nie, setzt der nächste Start ihn
fort. Lässt er sich nicht fortsetzen, spielt der Boot einen eigenen Run, und `lateMeta` bucht den gesicherten als
beendet. Ebenso wartet ein offener Tod (`voidrunners.pendingDeath`). Lässt er sich
nicht fortsetzen (andere Version, kaputte Daten, Speicher voll – dann nur `summary`), wird er aus `summary` als
Tod gebucht (30 %, Toast) – ein Run geht nie verloren; schon gebucht (`lastRunId` oder einer der letzten 50 in
`recentRunIds`, auch aus einem zweiten Fenster, das denselben Run fortgesetzt hat) → nichts. Die Sicherung ist ein
Graph mit Identitätstabelle: CONFIG-Bezüge als Pfad, Pools spaltenweise (Zahlen als Base64-Float64), RNG über
`a, b, c, d`, Gitter und Ereignisse leer neu, `world.bot` = `null`; modulweite Zähler (`core/pool.js`
`getNextPoolId`/`ensureNextPoolId`, `extraction.js` `getPortalSeq`/`ensurePortalSeq`) reisen mit und werden
nur angehoben. `snapshotWorld` wirft bei unbekannten Werte-Arten (neue Felder brauchen einen Codec – der Test
meldet es), `restoreWorld` wirft nie (→ `null`). Nach dem Wiederherstellen setzt `syncView()` die aktuelle
Bildschirmgröße. Grenze: nur eine Welt pro Sitzung darf laufen (gemeinsame Zähler); die Sicherung prüft Form,
nicht Sinn. Ausnahme (2.0 QA): einer Sicherung eines früheren 2.0.0-Builds fehlt `world.damageOutput` – sie läuft
weiter, mit `damageDealt` als Startwert, statt als Tod gebucht zu werden (die Web-Version hält solche Sicherungen schon).

**Protokoll:** Ein Ring von 80 Einträgen `[Uhrzeit, Ereignis, Zustand, Detail]` (`life.log`): Start, jedes
Lebenszyklus-Ereignis (auch doppelte als `same`), Halten/Ablauf, Berührungs-Heilung, `freeze`/`resume`
(Page Lifecycle), `app-pause`/`app-resume`/`app-state`, `timers-stalled`/`timers-back`, `audio-heal`,
`run-saved` (Größe, Zeit) / `run-restored` / `run-lost`,
Fehler in Handlern. Gespeichert bei jedem Verlassen und bei Timer-Meldungen unter `voidrunners.lifelog`; der
nächste Start zeigt es als „Sitzung davor“. Ansicht: Debug-Overlay (5× Versionsnummer) → **LOG** im Menü,
mit KOPIEREN – auch in der Play-App, ohne Cheats, ohne Spielstand-Daten.

**Tests:** `tests/lifecycle.test.mjs` (20, falsche Uhren): Halten/Freigeben/Ablauf, verborgen/sichtbar,
Heilung, Ring, DOM-Verdrahtung; Timer gesund/angehalten/Reihenfolge/Intervall/Fehler/Sonde/verlorene Sonde/
eigene Frame-Kette; `kick()` ohne Aufholschritte und ohne zweite Kette, auch gedrosselt. `tests/snapshot.test.mjs`
(20): Sicherung → JSON → Wiederherstellen in einem frischen Prozess (`tests/snapshot-child.mjs`) → dieselben
Aktionen (`tests/snapshot-drive.mjs`) ergibt denselben `worldDigest` wie ohne Unterbrechung – 12 Lagen (früh,
Karten, Truhe, Portal offen/Entscheidung, JÄGER, Evolutionen mit Meta, spät und voll, Zonen-Boss, Tod mit
Wiederbelebung, Daily, endlos; alle Figuren und Zonen); Werte-Arten-Wanderer über echte Welten, −0/NaN/±∞,
Identität (Boss, Bossleiste, Geschoss → Waffe), ~400 zufällig verdorbene Daten ohne Ausnahme.
`tests/app-flow.test.mjs` (2.0-Prüfung) startet das ganze Spiel (`src/main.js`) auf einem kleinen Schein-Browser
(`tests/app-harness.mjs`, falsche Uhr), je App-Start ein frischer Prozess (`tests/app-child.mjs`): verborgen
fortgesetzter Run übersteht ein zweites Beenden, Sichtbarkeitswechsel während des Boots, zwei Fenster mit
demselben Run zahlen einmal, Countdown hält bei fehlendem Fokus, fehlende oder verspätete Meta-Schicht (2.0.1:
Run läuft gleich weiter, endet vorher – auch bei vollem Speicher –, NEUSTART, verborgener Start, kommt nie, nicht
fortsetzbar – `late` hält das Laden zurück, bis das Szenario es kommen lässt), Ausrichtung bleibt beim Run,
Auto-Qualität unter 30-Hz-Deckel und an der GPU-Füllrate, „(Demo)“ nur im Web, Einzahl für Screenreader („Noch 1
Sekunde“, „1 Kauf“).

## 18. Vierte Zone ION-STURM – 2.0, Phase 2

Zone 4 (`CONFIG.zones[3]`, `id 'storm'`, angehängt: Zonen-Indizes sind positionsgebunden): Nachtblau, elektrisches
Blau und Weiß, eigener Hintergrund, eigene Zonen-Mechanik, zwei neue Gegner und der Zonen-Boss TEMPEST.

**Konfiguration:** `palette.theme 'storm'` (Renderer und Menü-Hintergrund), `mix` (die alten Typen seltener, FUNKE
und WEBER dazu), `mixAs { funke: 'glitch', weber: 'dasher' }` – ein neuer Typ folgt dem Zeitplan-Gewicht eines alten
(× eigener Mix-Wert), `eventTypes { glitch: 'funke', shooter: 'weber' }` – die geskripteten Director-Ereignisse
bringen hier die Zonen-Typen. Leben ×2,6, Schaden ×1,25, XP ×2,3, Boss-Leben ×1,55 (seit 2.0.4 ×2,09, in der Daily weiter ×1,55, §30), **`miniHpMul` 1,2** (neu:
JÄGER-Leben je Zone, Standard = `bossHpMul`; `world.mods.miniHp`), Credits ×3,0, Musik `zone4` (bis Phase 7 der
Synth-Song `SONGS.zone4` in `services/audio.js`). Neue Typen stehen am Ende von `CONFIG.enemies`: der gewichtete
Wurf überspringt Gewicht 0, die alten Zonen behalten ihre Spawn-Ströme (Test).

**Gefahrenfelder** (`src/game/hazards.js`, Pool `world.hazards`, `CONFIG.limits.hazards` 256, nach den Bossen und
vor der Extraktion im Schritt): `HZ_STRIKE` Blitzeinschlag – Vorwarnung `warn` s, dann ein Treffer auf Spieler
(`damagePlayer`, I-Frames) und jeden normalen Gegner im Radius (`damageEnemy`, nie ein Boss), Ereignis
`'strike'` (`v` Radius, `a` 1 = Spieler getroffen, `b` 1 = vom Boss); `HZ_TRAIL` Stromspur-Segment (nur der
Spieler, nach `warn` s Einblenden; 64 Plätze bleiben Blitzen vorbehalten); `HZ_BEAM` Speiche eines Bosses
(Slot + id, dreht sich nach der Vorwarnung, endet mit dem Boss); `HZ_EYE` Sturmauge (Ring um einen Punkt, schrumpft
nach der Vorwarnung von `r0` auf `r2`, außerhalb Schaden). Boss-Gefahren (`slot ≥ 0`) enden mit ihrem Boss; eine
Wiederbelebung räumt alle ab. Fairness: Blitze, Speichen und Auge warnen ≥ 0,6 s (Test), Platzierung nur im
Angriffsrahmen (`CONFIG.view`, nie unter dem HUD).

**Sturm** (`zone.storm`, `updateStorm`): ab `start` (14 s) eine Salve alle `every` s (5,5 → 2,4 über `rampTime`
300 s) mit `count` (1 → 3) Blitzen, Vorwarnung 1,15 s (+0,12 s je weiterem), der erste nah am Spieler (`near`
0–45), die übrigen weiter weg (`far` 70–175), wo die Horde läuft. Spieler-Schaden 14 × Director × Zone × Heat,
Gegner-Schaden 40 × Director-HP × Zone × Heat (die Horde verbrennt mit – wer gut steht, lässt den Sturm für sich
arbeiten). Während TEMPEST lebt halb so oft (`bossRelief`). Zufall aus `world.rngStorm` (eigener Fork; ein Fork
verschiebt `world.rng` nicht): genau 2 Ziehungen je möglichem Blitz, der Rhythmus hängt nie vom Spiel ab (Daily).
Ereignis `'stormWarn'` je Salve (Knistern), `'strike'` je Einschlag (Donner, Blitz aus dem Himmel, Funken, Wackeln
nur in der Nähe).

**Gegner:** FUNKE (`shape 'spark'`, Schwarm 3–5, schnell, wenig Leben) – `zigzag` 0,85 rad: gerade Abschnitte neben
der direkten Linie, die Seite wechselt alle `zigEvery` 0,34 s (eigener Takt über `phase`). WEBER (`ai 'weaver'`,
`AI_WEAVER` 4, `shape 'weaver'`) – kreist um den Spieler, der Radius pendelt zwischen `orbitMin` 80 und
`orbitMax` 165 (`orbitTime`), wendet alle `turnEvery` s; legt alle `trailEvery` 0,15 s ein Spursegment (nur im
Angriffsrahmen; `dashX/dashY` = letzter Ablagepunkt, `ai 1` = gesetzt; Betäubung, Rückholen und Wiederbelebung
beginnen die Spur neu). Elite: breitere, stärkere Spur.

**TEMPEST** (`bosses.boss4`, Zonen-Boss bei 5:00, 3 Phasen): neue Muster in `bosses.js` – `strikes`
(Ringvorwarnung, dann 4 + 2 je Phase Blitze, der erste auf den Spieler, gestaffelt), `wheel` (Blitzrad: 3 + 1 je
Phase Speichen, 0,9 s Vorwarnung, 4 s aktiv, Drehrichtung wechselt), `eye` (`minPhase` 2: Sturmauge um den Spieler,
270 → 125 in 6 s), dazu Funken-Beschwörung und Fächer. **`minPhase`** (jedes Muster, neu): erst ab dieser Phase.

**Darstellung:** `renderer.js` `drawStormBackground` (zwei kachelbare Wolkenschichten mit Parallaxe, Wetterleuchten
alle 3–8 s – nicht mit reduzierter Bewegung –, ein schwaches nasses Raster, Pfützen-Ringe fest am Boden, schräger
Regen in zwei Tiefen) statt Raster und Lichtpunkten; `drawHazards` über den Gegnern (Auge verdunkelt außen, Blitz:
Bodenleuchten, Rand flackert schneller, Countdown-Ring schließt sich, Kreuz; Spur/Speiche: Korridor + weißer Kern,
gedimmt während der Vorwarnung). Formen `spark` und `weaver` in `sprites.js`; Symbole `funke`, `weber`, `boss4`.

**Meta:** freigeschaltet nach VOID-HERZ (wie jede Zone; `normalizeProfile` leitet es aus `zoneBest[2].cleared` ab,
wer Zone 3 in 1.x schon geschafft hat, hat Zone 4 sofort). Erfolg `boss4` „Sturmbrecher“ (`zoneClear3`, 2.500
Credits, seit 2.0.4 1.500, + Skin „Sturmreiter“ `stormrider`). `BOSS_IDS` in `meta/profile.js` und `meta/collection.js` um `boss4`
ergänzt (nur anhängen). Menü: `.vr-zones.is-4` 2 × 2 Kacheln. **Daily:** `daily.zoneRotations` – je Eintrag ab
einem UTC-Tag eine neue Rotation (der neueste begonnene gilt), die Rotation mit ION-STURM ab **2026-12-15** (an dem
Tag VOID-KERN, die erste ION-STURM-Daily am 16.12.; Entscheidung vom
03.12.2026, der Release verschiebt sich; rückt er weiter, rückt das Datum mit – ein paar Tage danach); bei teilerfremden Anzahlen (3 Runner, 4 Zonen) einfache Rotation
(alle 12 Paare in 12 Tagen), bei gleichen Anzahlen die alte versetzte Formel (sonst fiele eine Zone immer aus).

**Balance** (`sim.test.mjs` prüft jede Zone, mittleres Meta): ION-STURM JÄGER@2:00 Median 13,7 s (12/12),
TEMPEST 5/9 besiegt (Median 52,5 s), behaltene Credits/min 172,5 (Portal 3) / 154,7 (voller Run) – mehr als jede
andere Zone. Spätes Spiel und Kernboost-Prüfung laufen jetzt in Zone 4 (oberste Zone): Wirtschaft und „Heat fordert
noch“ bestehen. Der Test-Bot weicht Blitzen (die innerhalb seines Horizonts einschlagen), Spuren, Speichen und dem
Rand des Auges aus.

**Tests:** `tests/zone4.test.mjs` (9): Konfiguration, Blitz (Vorwarnung, Spieler + Horde, nie Boss), Spur/Speiche/Auge,
Sturm (feste Ziehungen trotz anderer Bewegung, Rahmen, nichts in alten Zonen), FUNKE/WEBER, TEMPEST (Auge erst ab
Phase 3, alles endet mit ihm), Wiederbelebung, Daily-Stichtag, alter Spielstand → Zone 4 offen. Run-Sicherung: zwei
Sturm-Lagen in `tests/snapshot.test.mjs` (laufende Blitze und Spuren, TEMPEST mit Sturmauge).

## 19. Effekt-Skins und Skin-Wahl im Menü – 2.0, Phase 3

**Effekt-Feld** (`CONFIG.cosmetics.skins[id].effect`, optional, rein optisch – kein Wert ändert sich, Test „effects are
purely visual“): `trail` 'pulse' | 'flame' | 'glitch' | 'bolt' | 'prism' (Stil der Spur), `aura` (Farbe: Ring um
das Schiff), `sparks` (Farbe: Triebwerksfunken beim Fliegen). `meta/cosmetics.js`: `SKIN_TRAILS`,
`skinEffect(id)` → `{ trail, aura, sparks }` | null (geprüft: unbekannter Stil → '', ungültige Farbe → ''),
`effectText(effect)` → „Flammen-Spur · Funken“; `skinFor` liefert zusätzlich `effect`, `skinsView` `effect` +
`effectText`. `main.js` `skinNow()` reicht `effect` an `createWorld` → `createPlayer`: `player.fxTrail` /
`fxAura` / `fxSparks` (Strings, '' = keiner; nur der Renderer liest sie).

**Sechs neue Skins** (nur angehängt, keine ID geändert; Farben halten die Abstandsregel der Pass-Skins ein):
Shop – Herzschlag `heartbeat` (Puls, 40.000), Glutkern `ember` (Flamme + Funken, 80.000), Prismenbruch `prismatic`
(Prisma + Aura, 150.000); Erfolge – Störsignal `glitch` (Glitch; „Kurzschluss“: 500 Funken, `kills_funke`),
Sturmläufer `stormrunner` (Blitz + Funken; „Auge des Sturms“: 8 Minuten im Ion-Sturm, `zoneTime3`), Weltenbrecher
`worldbreaker` (Aura + Funken; „Weltenbrecher“: alle vier Zonen-Bosse, `zonesCleared`). Sturmreiter (Phase 2)
bekam Funken. Neue Erfolgs-Werte in `meta/achievements.js`: `kills_<typ>` = Kills eines Gegnertyps im Sammelbuch
(Symbol: der Gegner), `zoneTime<i>` = Bestzeit in Zone i (Uhr, „m:ss“), `zonesCleared` = Zonen mit besiegtem Boss.

**Darstellung** (`renderer.js`): `drawTrailFx` zeichnet die Spur-Proben je Stil (Puls: Takt läuft die Spur hinab;
Flamme: flackernd, zitternd, heiße Punkte dazwischen; Glitch: versetzte Balken in Schiff- und Spurfarbe; Blitz:
knisternde Linie mit weißem Kern; Prisma: Spektrumfarben laufen mit), `drawAura` zwei gegenläufige gestrichelte
Ringe + Glühen, `sparksStep` Funken im Weltraum (bleiben zurück); `prewarmShip(color, trail, fx)` baut die
Effekt-Sprites vorab, `reset` leert die Funken. Das Menü-Schiff auf der Leinwand zeigt dieselben Effekte, wenn es
gezeichnet wird (`data-menu-ship`); die heutige Runner-Karte (HTML-Schiff) zeigt sie als CSS-Vorschau
(`.vr-char-trail`, `.vr-char-aura`, `.vr-char-sparks`, pausiert im Leerlauf und unter Bildschirmen).

**Signatur-Effekte** (`effect.signature`; jeder gehört genau einem Skin): `SKIN_SIGNATURES` in `meta/cosmetics.js`
und `FX_SIGNATURES` in `game/player.js` müssen gleich sein, sonst verwirft die Simulation den Effekt (Test „four
skins have a signature effect“). 2.0.1: `ghost` Neon-Geist und `corona` Sonnensturm (Echtgeld). 2.0.4 (Wunsch vom
04.12.2026):
- `chrome` **Starter-Chrom**: vorher kaum von Kryo zu unterscheiden. Jetzt Stahlsilber `#a9b2bf` mit Kupferspur
  `#ffb36b`. Die Flanke zum Licht hin leuchtet, je nach Flugrichtung. Alle 2,4 s läuft ein Spiegelreflex von der
  Spitze zum Heck, mit einem Lichtstern an der Spitze und dann an einer Flügelspitze.
- `holo` **Hologramm**: der teuerste Credit-Skin (2.1: 35.000 wie Prismenbruch, dazu +10 % Schaden, §31), vorher ohne Effekt. Jetzt ein Projektionsrahmen aus vier Ecken,
  Farbversatz Rosa/Cyan, Scanlinien mit Bildlauf-Balken und alle 2,2 s eine kurze Bildstörung (der Rumpf reißt in
  zwei Streifen). Mit „Bewegung reduzieren“ gibt es keine Bildstörung.

Renderer: `drawChrome`, `drawStar`, `drawHoloFrame`, `drawHoloShip`. Reflex und Scanlinien sind auf den Umriss des
Rumpfs beschnitten (`traceShipHull` aus `sprites.js`, ein Clip pro Bild). Menü, Shop und Starterpaket-Angebot
nutzen CSS (`.sig-chrome` / `.sig-holo`), die Runner-Karte `.vr-char-sheen` (Maske in Rumpfform), `.vr-char-star`
und `.vr-char-holo`. Der Shop vergibt die Effekt-Klassen auch an Skins, die nur eine Signatur haben.

**Skin-Leiste im Hauptmenü** (`.vr-skinbar` direkt unter der Runner-Karte): `MenuModel.skins` = die eigenen Skins
in Config-Reihenfolge `{ id, name, color (null = Runner-Farbe), trail, fx, aura, sparks, effectText, selected }`
(`meta/views.js`), Chips mit Schiff und Spur (Goldpunkt = Effekt-Skin, Spur-Stil und Aura als CSS-Andeutung),
Tipp → `onSkin(id)` (sofort angezeigt, `select('skin')`), „+“ → `onSkinShop` (Shop, Reiter SKINS); die Zeile
darüber nennt Skin und Effekt. Platz: `fitHub` hat eine zweite Stufe `is-tighter` (kleinere Schiffsbühne,
flachere Zonen-Kacheln, kleinere Chips, engere Abstände), damit START auf 375 × 812 sichtbar bleibt. Shop: Effekt-Skins
zeigen ihre Effekt-Zeile (gold) und die Andeutung im Farbfeld.

**Tests:** `tests/skins.test.mjs` (5): sechs Skins mit gültigen, verschiedenen Effekten (alle Spur-Stile benutzt,
alle 1.x-IDs vorhanden), Effekt-Modell und Bereinigung, Shop-Kauf und die drei Erfolge (Werte, Fortschritt, Symbol,
Skin), Menü-Modell der Skin-Leiste, Effekt ändert die Simulation nicht.

## 20. Zweiter Mini-Boss PHALANX und Boss-Liste aus der Konfiguration – 2.0, Phase 4

Die neuen Bosse von 2.0 sind TEMPEST (Zonen-Boss ION-STURM, schon mit Phase 2 gebaut, §18) und **PHALANX**.

**Wechsel:** `CONFIG.bosses.miniTypes` ['hunter', 'phalanx'] – die Mini-Bosse um 2:00, 4:00, 6:00 … wechseln sich in
jeder Zone ab (`miniTypeAt(n)` in `bosses.js`, n = bisher gespawnte Mini-Bosse; auch der Debug-Spawn J nimmt den
nächsten). Die Lebens-Steigerung je Wiederholung (`hpRepeat`) zählt alle Mini-Bosse. Weiterhin genau eine
`rngEvents`-Ziehung je Spawn (Daily-Ströme unverändert).

**PHALANX** (`bosses.phalanx`, Sechseck, 820 Leben vor Skalierung): `shield { arc 1,1 rad, block 0,9, turn 0,75 rad/s }` –
`combat.damageEnemy` nimmt einem Treffer, dessen Quelle (gegen die Rückstoß-Richtung) im Bogen ±arc um `e.face`
liegt, 90 % (Ereignis `'block'`, höchstens alle 0,12 s: Funken, metallisches „Ting“); Treffer ohne Richtung, von der
Seite und von hinten zählen voll. Der Schild dreht sich langsamer zum Spieler, als ein umkreisender Spieler läuft, und
hält beim Sturmlauf die Richtung – danach ist der Rücken offen. Muster: Sturmlauf (`dash`, 0,9 s Bahn-Vorwarnung,
1,1 s Erholung), Schockwelle (`ring` aus 16 Geschossen, 0,8 s), **Minenfeld** (neu `mines`: 5 + 2 je Phase Minen um
den Spieler, Zündschnur 1,6 s gestaffelt, nur gegen den Spieler, enden mit dem Boss; Gefahrenfeld `HZ_STRIKE` mit
`style 1` → orange Warnung mit blinkendem Kern, Ereignis `'bossMine'` → Explosion statt Blitz). Phasen [0,5]
(Lebensleiste mit Marke), Banner und Belohnung über den vorhandenen Weg (XP, Credit-Cache, Truhe, Heilung). Felder am
Gegner: `face`, `blockT`. Der Renderer zeichnet den Schildbogen (hell, flammt beim Blocken auf). Der Test-Bot zieht
bei einem Schild-Boss hinter dessen Rücken (`bot.flank` 1,6, `flankDist` 130).

**Boss-Liste aus der Konfiguration:** `BOSS_IDS` in `meta/profile.js` und `meta/collection.js` = alle
`CONFIG.bosses`-Einträge mit `hp` (Config-Reihenfolge) – ein neuer Boss erscheint ohne Listenpflege im Sammelbuch
(33 Einträge; Mini-Bosse mit eigenem Symbol und Hinweis „Besiege den Mini-Boss“). Erfolg „Schildbrecher“ (`kills_phalanx`).

**Balance** (Bot, `tests/sim.test.mjs`): PHALANX um 4:00 Median ≤ 33 s ohne Meta (Ziel 15–30 s); mit mittlerem Meta
gemessen 22–27 s je Zone (JÄGER 13–21 s).

**Tests:** `tests/phalanx.test.mjs` (5): Wechsel, Schild vorn/Seite/hinten/ohne Richtung, Drehtempo und Sturmlauf-
Sperre, Minenfeld, Boss-Liste und Spielstand.

## 21. Spezialattacken NEON NOVA, PHANTOM DASH, VOID STORM – 2.0, Phase 5

**Konfiguration** `CONFIG.abilities` (`order` nova/dash/storm = Eingabe-IDs 1/2/3, `maxLevel` 5): Abklingzeit, Schaden und
Wirkung je Attacke. Stufe L wirkt mit `× (1 + …PerLevel × (L − 1))`. Schaden = Basis × Stufe × `director.hpMul` ×
`mods.hp` × `stats.damage`: Er wächst mit dem Run. Bosse nehmen ihn seit 2.0.4 mit festem Maß (`bossScale`, §30):
`director.hpMul` zählt höchstens `bossDirector` (4), Zone und Heat wie die eigene Boss-HP; in der Daily gilt die Regel
von 2.0.3. Der PHALANX-Schild blockt NOVA und STORM von vorn.

**Simulation** (`src/game/abilities.js`, Export `ABILITY_IDS`, `abilityReady`, `useAbility`):
- `stepWorld` liest `input.ab` einmal je Schritt (0 keiner). `updateAbilities` läuft direkt nach `updatePlayer`.
- Zustand `world.abilities`:
  - `{ nova|dash|storm: { level, cd, max } }`
  - `dashT`, `dashX/Y`, `dashSeq`, `stormT`, `stormX/Y`, `stormAcc`
  - `used` – auch in `getRunSummary().abilitiesUsed`.
- **NOVA:** Treffer und Rückstoß im Radius, löscht feindliche Geschosse.
- **DASH:** 150 Einheiten in 11 Schritten in Blickrichtung; Lenkung aus, I-Frames ≥ 0,45 s, jeder Gegner höchstens einmal getroffen (Feld `dashHit`).
- **STORM:** Bleibt am Ort, Treffer beim Wirken und dann alle 0,4 s (8 in 3 s), zieht normale Gegner an, Bosse nicht.
- **Stufen** aus `opts.meta.abilities`. Die Daily spielt Stufe 1. Eine Wiederbelebung behält die Abklingzeiten.
- **Ereignisse:**
  - `ability`: a = ID, b = Stufe, v = Radius bzw. Weg.
  - `abilityReady`.
  - `voidTick`: a = Zahl der Treffer.
  - `dashHit`.
- **Test-Bot:** setzt `out.ab` nur mit `world.bot.abilities === true` (Schwellen `CONFIG.bot.abilityUse`). Ohne das Feld bleiben alle bisherigen Balance-Zahlen gleich.

**Meta und Shop:**
- Profil `abilities: { nova, dash, storm }` (1…5, alte Spielstände bekommen 1).
- `shop.abilityLevel / abilityCost / canBuyAbility / buyAbility`.
- `computeMetaBonuses().abilities`.
- Neuer Shop-Reiter **SPEZIAL** (`onBuy('ability', id)`; `main.js buy` → `buyAbility`) mit Stufen-Punkten und Effekt-Zeilen („Abklingzeit 14 s → 12,9 s“).
- Der Kernboost-Freischalt-Regel ist das egal.
- Das Menü-Abzeichen zählt bezahlbare Attacken-Stufen mit.

**Bedienung:**
- **Knöpfe:** Drei runde Knöpfe unten rechts (`.vr-abil`, `hud.js`) mit Abklingring (`--p`), Sekunden und Bereit-Leuchten. Sie reagieren auf `pointerdown` → `ui.onAbility(id)` → `main.requestAbility` → `input.ab` des nächsten Schritts, nur in `play` ohne Pause oder Halten.
- **Richtung halten:** Springt der Lenk-Daumen zum Knopf (Stick vor < 300 ms losgelassen), hält `input.holdDir(380)` die letzte Richtung.
- **Einstellung „Spezial automatisch“** (`settings.autoAbility`, Standard aus): NOVA bei ≥ 7 Gegnern nah, STORM bei ≥ 16 Gegnern oder einem Boss in Reichweite. Gefragt wird nur eine freigeschaltete, bereite Fähigkeit (`abilityReady`): Eine gesperrte STORM (Stufe 0, Abklingzeit 0) schluckte vorher bei jedem Boss und jeder großen Gruppe in Reichweite die automatische NOVA (Audit 03.12.2026). DASH bleibt von Hand.

**Darstellung und Klang:**
- **FX:** NOVA Ringe, Blitz, Wackeln; DASH Funken und Nachbilder des Schiffs; STORM Wirbel aus Ringen und zwei Spiralarmen, solange `stormT` läuft, mit Puls je Treffer.
- **Klänge:** `abNova`, `abDash`, `abStorm`, `voidTick`, `abReady`.
- **Vibration** beim Auslösen.

**Balance** (Bot, mittleres Meta, 24 Seeds, Stand 2.0.4): Überleben mit Attacken in Zone 1 ×0,96, in Zone 4 ×1,15. Zone 1
reagiert kaum, weil späte Läufe dort am Gegner-Limit stehen. Der Test verlangt je Zone ×0,9…×1,6.

**Tests:** `tests/abilities.test.mjs` (18, darunter „Spezial automatisch“ mit gesperrten Fähigkeiten und seit 2.0.4 drei
Tests zur Boss-Regel), `tests/shop-abilities.test.mjs` (13), eine Szenario-Lage in `tests/snapshot.test.mjs`
(Sturm aktiv, DASH im Flug, Bot nutzt alle drei).

**Hinweis:** Run-Sicherungen von vor dieser Phase passen nicht mehr. Sie werden wie vorgesehen als Tod gebucht. Für Spieler gibt
es diesen Fall erst mit dem Release, bei dem `CONFIG.version` steigt.

## 22. Langzeitmotivation – 2.0, Phase 6

- **Tagesmissionen** 13 → 18 (angehängt): `ionExtract`, `phalanx`, `tempest`, `abilities`, `funke`. Neue Sperren in `missions.js`:
  `zone` (erst wenn die Zone offen ist) und `minKills` (erst nach dem ersten Sieg über den Typ); 2.0 `minAbilities`
  (`abilities` erst mit einer freigeschalteten Spezialattacke – ein neuer Spieler hat keinen Knopf). Neue Werte in
  `missionStat`: `kills_<typ>`, `abilitiesUsed`, `zoneExtractions`.
- **Erfolge** 32 → 40 (angehängt, nur Credits): `nova100`, `dash200`, `voidStorm50`, `phalanx10`, `weber250`,
  `ionExtract10`, `ionHeat5`, `skins10`.
  - Neue Profilwerte: `stats.novaUses` / `dashUses` / `stormUses`, `zoneBest[i].extractions` / `extractHeat`.
  - Neue Werte in `achievementValue`: `zoneExtract<i>`, `zoneHeat<i>`, `skinsOwned`.
  - Erfolge mit `kills_<boss>` zeigen das Boss-Symbol.
- **Sammelbuch:** fünfte Kategorie `abilities` („Spezial“, 3 Einträge, freigeschaltet bei der ersten Nutzung), 36 Einträge.
- **Dauer-Upgrades** 16 → 19 (Stat-Basiswerte in `CONFIG.stats.base`, neutral 1):
  - `abilityCore` Spezialkern: −4 % Abklingzeit je Stufe, in `useAbility`.
  - `lightningRod` Blitzableiter: −6 % Schaden durch Gefahrenfelder je Stufe, in `hazards.js`.
  - `bossBreaker` Bossbrecher: +6 % Schaden an Bossen je Stufe, in `damageEnemy`.
  - ~~Kernboost sperrt sich wieder, bis auch diese voll sind~~ – geändert am 02.12.2026 (deine Entscheidung, §26): Wer Kernboost einmal frei hatte, behält ihn (`profile.overclockOpen`). Neue Spieler brauchen weiter alle Upgrades auf Max. Gekaufte Kernboost-Stufen wirken immer.
- **Oberfläche:**
  - Level-up-Karten zeigen Zahlen-Chips „vorher → nachher“ (Waffe bis 3, Truhen-Sprung über zwei Stufen bis 4, Passiv
    bis 2, Evolution 2, Heilung/Credits).
    2.0 QA (Meldung „Kernboost: Schaden steigt nicht“): Waffenwerte so, wie die Waffe feuert – Schaden × `stats.damage`,
    Abklingzeit × `stats.cooldown`, Flächenwerte × `stats.area`, Anzahl + `stats.amount` (`data.js` FIRED, geprüft in
    `tests/cards.test.mjs`). Mit Chips sagt eine Waffen- oder Passiv-Karte, was das Teil tut, statt des Stufen-Texts
    („Schaden +5.“ widerspräche den Chips). Treffer werden nicht mehr gerundet (`combat.js`), jede Kernboost-Stufe zählt.
    Die Ergebnis-Kachel „Schaden“ zeigt `damageOutput` und „×2,30 pro Treffer“ (`damageMult`).
    2.0.1: Jede Änderung einer Waffen-Wahl hat ihren Chip (Drohnen-Orbit 3 → 5 verlor „Größe“ an die Grenze von 3).
    Kurze Bildschirme (unter 600 px Höhe, also jedes Querformat) zeigen zwei Chips je Karte; ein Upgrade mit drei oder
    mehr behält dort alle und lässt seinen Text weg (`.keep-stats`). HP unter 1e-6 nach einem Treffer gilt als 0 (Rest
    der Gleitkomma-Rechnung, sonst lief der Gegner bis zum nächsten Treffer weiter). Einen Kauf belegt nur die ×-Zeile:
    Die Summe folgt der Horde, die der Run erzeugt (gemessen in VOID-KERN, Heat 3, volles Meta: eine Kernboost-Stufe
    −0,2 %, alle 25 Stufen +5 % in 300 s und +0,4 % im vollen Run, bei +28 % pro Treffer). Im Querformat zeigt die
    Kachel Summen ab 100.000 kurz („694K“, „1,00M“).
  - Ergebnis-Bildschirm mit Zeile **NÄCHSTES ZIEL**: Bezahlbares im Shop, dann die nächste Zone, dann der nächste Kauf mit Balken.
  - Rekord-Kacheln mit „bisher …“, Hinweis „Neue Rekorde“, Erfolgs-Skin mit „NEU“.
  - Bekannte Lücke: Das Kaufziel kennt Preise nur aus der zuletzt gesehenen Shop-Ansicht. Ein `reward.nextGoal` aus `progression.js` würde das schließen.
- **Tests:** `tests/progression2.test.mjs` (14); `MAX_META` in `tests/sim.test.mjs` enthält die drei neuen Upgrades. 280 Tests insgesamt.

## 23. Suno-Musik für 2.0 – 2.0, Phase 7

**Neue Songs** (Suno v6, instrumental, im Premier-Abo erzeugt und heruntergeladen; Quellen und Lizenz in `assets/music/TRACKS.md`):

| Song | Einsatz | Datei | Start | Schleife |
|---|---|---|---|---|
| `zone4` | Zone 4 ION-STURM (ersetzt den Synth-Song) | 3:01 (gekürzt) | – | 76 Takte |
| `boss4` | TEMPEST (`CONFIG.zones[3].bossMusic`) | 2:43 (gekürzt) | ein Takt vor dem Drop | 80 Takte |
| `mini` | jeder Mini-Boss | 1:12 | ein Takt vor dem Drop | 24 Takte |
| `extract` | goldenes End-Portal nach dem Zonenboss | 1:24 | ein Takt vor dem Drop | 32 Takte |
| `results` | Ergebnis-Bildschirm (−3 dB wie das Menü) | 2:00 | – | 20 Takte |

**Abspielen** (`main.js desiredTrack`, Vorrang von oben):
1. Zonenboss → `zoneBossSong`: `bossMusic` der Zone, wenn `audio.has` sie kennt, sonst `'boss'`.
2. Mini-Boss (`world.bossBar.kind === 1`) → `'mini'`.
3. Goldenes End-Portal offen (`world.portal.final`) → `'extract'`. Die normalen Portale jede Minute wechseln den Song nicht (20 s, zu oft).
4. Sonst der Zonensong.

- Ergebnis → `'results'`, Menü → `'menu'`.
- `mini`, `extract` und `results` beginnen bei jedem Einsatz am `tracks.json`-Start (`startsFresh`). Der unterbrochene Song setzt danach fort, wo er aufhörte (wie bisher nach dem Boss).
- **Ohne Datei** gibt es für diese Songs keine Synth-Fassung. `audio.has(track)` ist dann falsch: wenn die Datei fehlt, offline nicht im Cache liegt, kaputt ist oder `tracks.json` noch lädt. Das Spiel bleibt dann beim bisherigen Song (Zonensong, `'boss'` oder `'menu'`).
- **Downloads:** Ab Run-Start lädt `prefetchRunSongs` der Reihe nach `mini` (2:00), den Zonenboss-Song, `extract` und `results`, nur mit Musik an und ohne Data Saver. `audio.prepare` entpackt 10 s vor dem Zonenboss dessen eigenen Song.
- **Speicher:** Die selten gehörten Songs sind kurz kodiert (`encode-music.mjs --cut`, Datei endet ein paar Sekunden nach der Schleife). Entpackt brauchen `mini` und `extract` je ≈ 25–30 MB statt ≈ 60 MB.

**Werkzeug** `tools/find-loop.mjs`:
- Ablauf: Spektralfluss-Onsets → Tempo (Autokorrelation, `--bpm` als Vorgabe) → Beats per dynamischer Programmierung (folgt Sunos Tempo-Schwankung) → Taktanfänge am stärksten Harmoniewechsel.
- Paarwahl: Für jedes Taktpaar werden die Takte davor und danach verglichen (Chroma + vier Bandpegel).
- Feinschnitt: Beide Punkte liegen 3 ms vor dem Kick-Transienten; das Ende wird per Kreuzkorrelation des Drum-Musters ausgerichtet.
- Optionen: `--at` (Schleife am Drop), `--min`/`--max` (Länge), `--profile 1` (Pegel je Takt).
- Geprüft an den November-Songs: Tempo und Taktraster stimmen mit den alten, von Hand bestätigten Punkten überein.

**Prüfung:**
- `tools/audio-lab.html`: `__audioLab.run()` misst Pegel und Schleifennähte aller Dateien; der Kampf-Bezugspegel enthält jetzt `zone4`, `boss4`, `mini` und `extract`.
- `__audioLab.selfTest()` prüft zusätzlich `has()` gegen `tracks.json`, den `mini`-Start und das Fortsetzen des Zonensongs danach.
- Die Kampf-Effekte bleiben synthetisch.
- Das Labor misst jetzt auch die Effekte aus Phase 2–5: `strike`, `stormWarn`, `block`, `abNova`, `abDash`, `abStorm`, `voidTick`, `abReady`. Angepasst wurden:
  - `stormWarn` +4 dB, `block` +3 dB, `abReady` +3,5 dB;
  - `abDash` +6 dB (mittlere Gruppe);
  - `abStorm` und `voidTick` bekommen einen Mittenanteil, damit ein Handy-Lautsprecher ohne Tiefbass sie hört.

**Offen:**
- ~~Kampfszene „Mitte“ 3,9 LU über dem Scharmützel~~ – in Phase 8 behoben (§25).

**Akzent-Samples** (`tracks.json` → `samples`: id → Hash; Dateien `assets/music/fx-<id>.mp3`, kodiert mit `tools/encode-sfx.mjs`):
- `evolve` und `victory` (Rezept `extract`) ersetzen den Synth-Klang. `gameover` kommt beim Tod auf die Explosion drauf. 2.0.1: Der Level-up spielt wieder sein Arpeggio aus 1.x, der Suno-Akzent `levelup` ist entfernt (Wunsch vom 03.12.2026).
- **Laden:** Die Samples (je ≤ 50 KB) laden, sobald `tracks.json` da ist und Effekte an sind. Entpackt werden sie, sobald der AudioContext existiert, und bleiben für die Sitzung (≈ 1 MB je Sample).
- **Abspielen:** `sample(id, t, vol)` geht über den Trim-Bus des Effekts (`LEVEL_DB`). Pegel in `SAMPLE_VOL`. Es spielt je Sample eine Instanz; ein neuer Auslöser blendet die alte in ≈ 30 ms aus.
- **Ende (2.0.1):** Eine Wiederbelebung, ein neuer Run (`stopAccents`, aus `enterRun`) und `suspend()` beenden laufende Akzente (sonst kam der Game-Over-Höhepunkt nach dem Revive oder nach der Rückkehr aus der Revive-Werbung). Öffnet das Ergebnis (`finishRun` → `fadeAccents`), blenden sie in 0,3 s aus, bevor die erste Belohnungszeile erklingt (0,7 s). Die Evolutions-Fanfare samt Dip wartet, solange eine Abdeckung den Run duckt (die nächsten Karten), und spielt, wenn ihr Banner erscheint. Mehrere so gehaltene Evolutionen (eine Truhe, dann Level-ups) teilen sich eine Fanfare beim ersten Banner, wie zwei Evolutionen im selben Frame ihr Gate; das zweite Banner folgt 1,5 s später ohne eigene. Endet der Run, während sie wartet (RUN AUFGEBEN aus der Pause, die gleich nach der letzten Karte aufging: der Duck endet erst während der Todes-Effekte), verwirft der Tod sie – keine Fanfare über der Explosion; ebenso ein neuer Run und das Ergebnis.
- Fehlt die Datei, spielt das Rezept seine Synth-Stimmen.
- `audio.samplesReady()` lädt Manifest und Samples (Labor, Tests); `state().samples` listet die entpackten.
- Offline hält der Service Worker sie wie Songs (Cache `vr-music-v1`).
- Auswahl und Begründung stehen in `assets/music/TRACKS.md`. „Freischalten“ und „Spezialattacke“ bleiben synthetisch (zu viel Tiefbass bzw. Spitze zu spät).

**Lautstärkeregler** (Plan Phase 7 „Technik“):
- Neue Einstellungen `musicVol` und `sfxVol` (0…1 in Schritten von 0,05, Standard 1): `profile.js` (`volumeOf`, `setSetting`), `main.js` (`volumeSetting`, `DEFAULT_SETTINGS`).
- Auf dem Einstellungs- und dem Pause-Bildschirm sitzt je ein Regler unter „Musik“ und „Soundeffekte“ (`settings.js` `volumeRow` / `applyVolumeInput` / `patchVolumes`, CSS `.vr-row-vol` / `.vr-vol`).
- Beim Ziehen wirkt der Regler sofort (`onSetting`). Beim Loslassen spielt `tap` als Hörprobe. Ist der Schalter aus, wird der Regler blass.
- Audio: `setMusicVolume` / `setSfxVolume` oder `options.settings.musicVolume/sfxVolume`. Gain = v² (50 % ≈ −12 dB) auf dem Musik- bzw. Effekt-Bus.
- 2.0.1: Ein einzelner Tipp und 0 % wirken sofort. Vorher setzte `applySettings` bei jeder Änderung auch den unveränderten Musik-Schalter, dessen Rampe (mit dem alten Pegel) das Ziel des Reglers ersetzte; der Musik-Bus endete eine Stufe daneben, bis zur nächsten fremden Einstellung. Jetzt fasst der Schalter den Bus nur bei einer Änderung an, der Regler bricht Geplantes zuerst ab. Ein Regler auf 0 % gilt als aus (Akku, Speicher). Tests: `tests/audio.test.mjs` (Mock-AudioContext).
- Alte Spielstände bekommen 1. Fehlende Werte werden beim Laden aufgefüllt; die Versionsnummer hebt erst Phase 9 auf 3 (§26).
- Tests: `tests/meta.test.mjs` (Normalisierung, `setSetting`; 281 Tests insgesamt).

## 24. Globale Online-Rangliste – L1–L5 (PLAN-LEADERBOARD.md)

**Stand:** gebaut und getestet, im Spiel **aus**, solange `CONFIG.online.endpoint` leer ist. L6 (dein Cloudflare-Konto) und
L7 (Livegang) brauchen deine Freigabe. Ohne eigene Entscheidung gebaut nach den Empfehlungen: Liste „Allzeit“ für jeden
Run plus „Daily heute“, Spieler-Code zur Anzeige (Gerätewechsel später).

**Server** (`backend/`, Cloudflare Workers + D1, Anleitung `backend/README.md`):
- `src/worker.js`: `/v1/names/{name}`, `POST /v1/players`, `/v1/players/me` (GET, PATCH, DELETE), `POST /v1/scores`, `/v1/leaderboard/top` und `/me`.
- **Anmeldung:** Bearer-Geräteschlüssel (256 Bit, nur sein SHA-256 liegt in D1).
- **Rang:** Reihenfolge `(best_score DESC, best_at ASC, player_id)`; bei Gleichstand steht der frühere Rekord vorn.
  - Seit 2.0.1 eine Summe über `rank_buckets` (Einträge je 10.000-, 1.000-, 100- und 10-Punkte-Bereich, je Stufe höchstens etwa zehn Zeilen) plus eine Einzelzählung im eigenen 10-Punkte-Bereich über den Index `best_rank` (höchstens 50, darüber geschätzt). Vorher las jede Zählung alle Einträge davor. Gesamtzahl aus derselben Tabelle. Trigger auf `best_scores` halten die Zähler aktuell, auch bei SQL von Hand (`backend/migrations/0002_quota.sql`).
  - Gezählt wird bei `/me` (eine Minute im Speicher des Isolates, Tagesbudget je Spieler und Netz) und für die Boards, auf denen ein Run einen neuen Bestwert setzt. Ein wiederholter Run bekommt keine Ränge mehr.
- **Rate-Limits:** kurze Fenster im Speicher des Isolates ohne D1-Zeile (Namensprüfung 2/s und 30/min, Listen 60/min, Runs 30/min, Wiederholungen 10/min, ein Ergebnis je 20 s, eigener Rang 20/min). In `rate_limits` nur noch Budgets: Anmeldungen 5 je Netz und Stunde, Ergebnisse 300 je Spieler und je Netz am Tag, gezählte Ränge 150 je Spieler und 600 je Netz am Tag. Je IP nur als gesalzener Hash (IPv6: je /64-Netz).
  - Ein abgelehnter Request schreibt nichts; ein abgelehntes Budget merkt sich das Isolate und liest danach auch nichts mehr. Spieler- und Netz-Budget eines Ergebnisses oder gezählten Rangs werden zuerst gelesen und nur zusammen gezählt (`allowAll`, 2.0.1 Review), so verbraucht ein volles Netz kein Spieler-Budget und ein Spieler am Limit nicht das Netz-Budget seiner Nachbarn (CGNAT). Ein 429 nennt die Sekunden bis zum Ende des Fensters.
  - Ein stündlicher Cron Trigger (`wrangler.toml`) löscht abgelaufene Zähler und alte Listen-Schnappschüsse, das Löschen eines Kontos seine Zähler mit.
  - Top-Listen: eine pro Board, egal welches `n`, 30 s im Speicher des Isolates und im Edge-Cache, sonst ein Schnappschuss in `list_cache` (eine Zeile), den die Trigger bei jeder Änderung leeren. Listen und eigener Rang nur für Allzeit und die Daily von gestern, heute und morgen.
  - Das Konto liegt für Lesezugriffe 30 s im Speicher; Schreibzugriffe fragen D1.
  - Gemessen für einen Tag auf 100.000 Einträgen (`tests/lb-backend.test.mjs`): ein Client in einer Schleife höchstens 0,2–1,7 % des Gratis-Kontingents, ein Netz mit allem zusammen 3,6 % gelesen und 6,6 % geschrieben; Tabelle in `backend/README.md`. Offen bleibt das Anfrage-Kontingent des Workers selbst (100.000 am Tag).
- **Schema:** `schema.sql` (`players`, `scores` mit jedem Run, `best_scores` je Board, `rate_limits`), dazu `migrations/0002_quota.sql` (`rank_buckets`, `list_cache`, Index `best_player`, Trigger). In `wrangler.toml` stehen keine Geheimnisse.

**Gemeinsame Regeln** `src/meta/ranking.js` (rein, Spiel und Server importieren sie):
- **Namen:** 3–16 Zeichen `[A-Za-z0-9_]`, Vergleich in Kleinschreibung. Gesperrt sind reservierte Namen, lange Schimpfwörter überall, kurze nur als ganzer Namensteil (`Scunthorpe`/`Ignazio` bleiben erlaubt).
  - Namensteile trennen `_`, Ziffern und Wechsel der Schreibung (`Nazi88`, `SS1488`, `NAZIking`); eine 1 zählt als i und als l (`Hit1er`).
  - Wörter, die den Betreiber vortäuschen: admin, moderator, staff, official (auch in der Mehrzahl) in jedem Teil; mod, support, owner, developer nur, wenn der Name sonst nichts enthält (`Owner1`, `VR_Mod`, `TheOwner`, `Mods`), denn `HomeOwner`, `SupportMain` und `Mod_Squad` sind normale Namen (2.0.1). Der Spielname ist überall gesperrt, ein Name nur aus reservierten Wörtern auch (`Dev_Team`). `Android18`, `System32` oder `Dev1988` bleiben erlaubt.
  - Szene-Codes 88, 18, 14, 28 nur neben einem Szene-Wort (`Heil88`), 1488 überall; `Classic88` und `Aryan18` (ein Vorname) bleiben erlaubt.
  - Die kürzesten Wörter (ss, kkk) zählen nur in Buchstaben, Ziffern allein sind eine Zahl: `Agent_55`, `GalaxyS5` bleiben erlaubt. Dreifach gedehnte Buchstaben zählen einfach (`Naaazi`).
- `suggestName` macht aus dem lokalen Namen einen gültigen.
- **Punkte:** `runScore` ist genau `dailyScore` und wird auf dem Server nachgerechnet. Ein falscher Wert führt zu 422.
- `checkRun` unterscheidet:
  - **Harte Fehler (422):** Format, Version, Zone, Runner, Heat, Daily, Punkte, älter als 14 Tage.
  - **Weiche Flags:** `FLAG`: Kills, Level, Boss-Zeit, Extraktion ohne Portal, Uhr, überlange Runs. Solche Ergebnisse werden gespeichert, stehen aber erst nach Prüfung in der Liste.
- **Grenzen** (`LIMITS`, gemessen am 02.12.2026 mit Gott-Modus-Bots, maximalem Shop, Stufe-5-Attacken, Heat 0–10):
  - Kills ≤ (300 + 2,5·t + 0,045·t²)·(1 + 0,15·Heat)
  - Level ≤ 15 + 0,28·t
  - der knappste ehrliche Bot lag bei 70 % bzw. 78 % der Grenze
  - 2.0-Audit (03.12.2026): Ab 15:00 (`LIMITS.horizon`) wachsen die Grenzen nicht weiter, denn kein ehrlicher Run lebt so lange. Gemessen mit dem echten Shop-Maximum samt Kernboost, Phönix-Protokoll und Werbe-Revive: längster Run 13:44. Runs über 20:00 (`longRun`) werden markiert.
  - Vorher wuchsen sie bis 25:00 mit t² weiter, und ein erfundener Run kam unmarkiert auf Platz 1 (618.500 Punkte), danach noch mit 262.700 (Daily 145.700).
  - **Punkte (2.0.1, `ENVELOPE`, `scoreLimit`):** höchstens das 1,25-Fache (Entscheidung „Streng“, 03.12.2026; vorher das Doppelte) der Punkte, die die besten ehrlichen Bots zu dieser Sekunde und Heat hatten (`tools/ranking-envelope.mjs`: zweimal 492 Runs mit dem echten Shop-Maximum, jeder Runner × Zone × Heat 0–10, dazu 192 Daily-Runs ohne Shop). Tabelle je Minute für Heat 0, +5 % je Heat-Stufe, dazu die Extraktion, nie über dem 1,25-Fachen des besten ehrlichen Ergebnisses (96.369; Daily 43.982). Zonen unterschieden sich nicht über den Zufall hinaus. Darüber `FLAG.SCORE_RATE` (64). Die drei Läufe aus der Prüfung sind markiert; ehrliche Runs liegen höchstens beim 1,2-Fachen der Tabelle, Gott-Modus-Runs bis 15:00 darunter. Ein erfundener Run bis ≈ 200.000 (Daily ≈ 92.000) bleibt möglich und kann vorn landen (Offen, unten).
- `boardsFor`: `alltime`, dazu `daily-YYYY-MM-DD` für Daily-Runs von heute oder gestern (UTC).

**Spiel:**
- `src/services/online-board.js`:
  - Identität (`voidrunners.lbId`, der Schlüssel verlässt das Gerät nur im Header).
  - Postausgang `voidrunners.lbOutbox`: höchstens 50 Runs, höchstens 14 Tage, nacheinander. Backoff 30 s·2ⁿ bis 1 h, bei 429 die `retryAfter`; ein 422 wird verworfen.
  - Über 50 Runs fällt der schwächste weg, nie der beste und nie der beste Daily-Run von heute oder gestern (vorher der älteste). Runs über 14 Tage fallen auch ohne Konto weg (beim nächsten Run oder Start).
  - Ein 401 heißt: Der Server kennt das Konto nicht mehr (gelöscht, Test-Wipe). Die Identität ist dann wieder unregistriert (`lost` = alter Name), Schlüssel und Postausgang bleiben. Nach der neuen Anmeldung gehen die wartenden Runs an das neue Konto (vorher: 14 Tage Backoff, das Spiel sah weiter angemeldet aus). Seit 2.0.1 nur mit der Antwort des Workers (`{ error: 'auth' }`, kein Captive Portal) und nur für das Konto, für das die Anfrage ging (eine späte Antwort beendet kein neues Konto).
  - Ein gesendeter Run geht nach der Antwort per Identität aus dem Postausgang (2.0.1: vorher `shift()`, das nach einem `trim()` während der Anfrage einen ungesendeten Run nahm).
  - Zeitlimit 8 s. Der Dienst wirft nie.
- `main.js`:
  - `initOnline()` nach dem Profil (dynamischer Import, nur mit Adresse). Auf einem Dev-Host gilt `?lb=http://localhost:8787`.
  - `queueOnline()` nach `commitRun`. Nicht für Bot, Cheats (Dev-Host mit `debug=1`) und aufgegebene Runs; ohne Konto wartet der Run im Postausgang.
  - Auch Runs, die erst beim nächsten Start gebucht werden (`creditPendingDeath`, `bookLostRun`), kommen in den Postausgang; bis `initOnline` das Board hat, warten sie in `lbWaiting`. Seit 2.0.1 mit Version und Zeit ihres eigenen Eintrags (`MIN_VERSION` und die 14 Tage greifen); ein wartender Tod aus einem älteren Build ohne Version zählt nur auf dem Gerät.
  - `flushOnline()` beim Start, bei Rückkehr in die App, bei `online`, nach dem Registrieren und nach jedem Run, mit Timer für den Backoff. Nie in der Spielschleife: Während eines Runs versucht es ein Timer in 30 s wieder, das Ende des Runs sendet sofort.
  - Toast „Neuer Rang N weltweit“. Kommt die Antwort während eines Runs, wartet er auf die Ergebnisse oder das Menü.
  - Ein 401 (siehe oben) zeigt Kachel und RANGLISTE wieder als „NEU“ bzw. mit der Anmeldung (`setOnlineIdentity`).
- **Menü:** Kachel **RANGLISTE** in der Hub-Leiste (nur mit `onRanking`), Wert „Platz N“ / „–“ / „NEU“. Den Rang hält das Gerät 6 h (`voidrunners.lbRank`); erst danach fragt ein Start den Server.
- `ui/screens/ranking.js`:
  - Registrierung mit Live-Prüfung (400 ms, offline nie „frei“) und BESTÄTIGEN. Der Vorschlag aus dem lokalen Namen geht erst mit BESTÄTIGEN an den Server, die Live-Prüfung beginnt mit der ersten Änderung (Datenschutzerklärung §8).
  - Bei 429 nennt die Meldung die Minuten bis zum nächsten Versuch. Ein verlorenes Konto zeigt einen Hinweis und den alten Namen als Vorschlag.
  - Liste mit Tabs ALLZEIT / DAILY HEUTE, Top 100 (Gold, Silber, Bronze), Runner-Farbe und Zone, AKTUALISIEREN. Nach 00:00 UTC öffnet DAILY HEUTE den neuen Tag (`currentBoard`).
  - Eigene Zeile unten mit Rang, Gesamtzahl, Abstand nach oben und wartenden Ergebnissen. Kann der Rang nicht gelesen werden (429, offline), bleibt die zuletzt gesehene Zeile des Boards stehen, sonst nennt die Zeile den Grund (2.0.1; vorher „Noch kein gewerteter Run“).
- **Einstellungen:** Gruppe „Online-Rangliste“ (Name, Spieler-Code, „Online-Profil löschen“ mit zweitem Tippen). Sie löscht Konto und Ergebnisse auf dem Server und den Schlüssel auf dem Gerät. Der Name oben in den Einstellungen bleibt auf dem Gerät (eigene Daily-Liste, Vorschlag beim Anmelden).

**Tests:**
- `tests/lb-backend.test.mjs` (15): die Server-Szenarien aus dem Auftrag gegen echtes SQLite (`tools/d1-sqlite.mjs` auf `node:sqlite`, mit Zähler für geschriebene Zeilen), dazu Namen, Limits, IPv6-Netze, Löschen der Zähler, Cron; seit 2.0.1 Ränge gegen eine Zählung aller Einträge davor, die Migration auf einer 2.0.0-Datenbank, Listen-Schnappschüsse und ein Tag schleifender Clients auf 100.000 Einträgen.
- `tests/online-board.test.mjs` (14): Client gegen den Worker, also offline, wieder online, Ausfall, Rate-Limit, Ablehnung, Duplikat, Zeitlimit, Löschen, gelöschtes Konto (401, auch spät und vom Captive Portal), Postausgang über 50, nach 14 Tagen und während einer Anfrage, Wartezeit beim Anmelden, die eigene Zeile bei 429; die Verdrahtung in `main.js` und `ranking.js` per Quelltext.
- `tests/ranking.test.mjs` (4): Regeln, die Grenzen ab 15:00, die Punkte-Grenze mit den Läufen aus der Prüfung und L4 mit echten Bot-Runs aller Runner × Zonen sowie Daily (in Workern, ≈ 35 s).
- Messen: `node tools/ranking-envelope.mjs` (≈ 7–9 min) für die Tabelle in `ENVELOPE`.
- Lokal: `node tools/lb-dev-server.mjs 8787 --seed 120` (auch `.claude/launch.json` „lb-dev“).

**L5-Entwürfe** (`docs/rangliste/`): Datenschutz-Abschnitt, Google-Play-Angaben (Datensicherheit, Kontolöschung, IARC),
Lösch-Seite `konto-loeschen.html`. Alles geht erst beim Livegang ins Hauptverzeichnis bzw. in die Play Console.

**L6 (02.12.2026):**
- **Server:** live unter https://void-runners-lb.void-runners.workers.dev (`CONFIG.online.endpoint`), D1 in Westeuropa.
- **Entwicklungs-Hosts:** `main.js onlineEndpoint` gibt dort nur `?lb=<Adresse>` zurück, niemals den Live-Server von selbst. QA-Läufe und der Bot berühren ihn also nie.
- **Listen-Cache:** Die Listen liegen 30 s im Cloudflare-Cache (`max-age=30`).
- **Mindestversion:** `MIN_VERSION` steht seit dem 03.12.2026 auf 2.0.1 (vorher 2.0.0, `backend/README.md`). Das Spiel meldet seine Version selbst; sie hält nur ehrliche alte Builds fern.
- **Prüfwerkzeuge:** `tools/lb-live-check.mjs` und `tools/lb-live-scenarios.mjs` arbeiten mit Wegwerf-Spielern, die am Ende samt Ergebnissen gelöscht werden.

**Offen:** Nachspielen auf dem Server für Top-100-Kandidaten (Plan §4.5; die Simulation ist deterministisch, Eingaben
aufzeichnen fehlt noch), Admin-Freigabe markierter Runs (SQL im Dashboard, `backend/README.md`), Aufräumen inaktiver
Konten (Entscheidung), Gerätewechsel per Spieler-Code. Seit „Streng“ (03.12.2026): Ein erfundener Run kommt höchstens
auf das 1,25-Fache des besten ehrlichen Ergebnisses, alles darüber wartet auf die Freigabe von Hand – auch ein echter
Ausnahmespieler; das Anfrage-Kontingent des Workers (100.000 am Tag) schützt nur Cloudflare selbst.

## 25. Balancing und Performance – 2.0, Phase 8

**Automatische Qualitätsstufen** (`src/render/quality.js`, rein, ohne DOM und Uhr):

| Stufe | DPR-Obergrenze | Partikel | Leuchtblitze | Hintergrund-Staub |
|---|---|---|---|---|
| Hoch | 2 | 100 % (weich 1.400 / hart 2.000) | 100 % | 44 |
| Mittel | 1,5 | 60 % | 80 % | 60 % |
| Sparsam | 1 | 35 % | 60 % | 30 % |

- **Messung:** `main.js sampleQuality()` misst jedes Display-Frame (`performance.now()`), aber nur in aktivem Spiel. Ausgenommen sind Menü, Pause, Halten, Overlay, gedrosselter Leerlauf und Aussetzer über 250 ms (Rückkehr aus dem Hintergrund).
- **Runter:** wenn 3 Sekunden in Folge im Schnitt unter 48 FPS lagen oder mehr als ein Viertel der Frames über 25 ms. Danach 8 s Sperre.
- **Gleichmäßige 30 Hz bei wenig Arbeit: Probe-Schritt** (2.0.1): Neben dem Abstand bekommt der Regler die eigene Arbeit eines Frames (`loop.stats.frameMs`, Schritt + Zeichnen, geglättet). Eine langsame Sekunde mit gleichmäßigen Abständen (Streuung ≤ 15 %, `CAP_SPREAD`) und wenig Arbeit (≤ 10 ms, `CAP_WORK_MS`) ist entweder ein Bildraten-Deckel (iOS-Stromsparmodus, Akkusparer halten rAF bei 30 Hz; eine kleinere Auflösung hebt das nicht auf) oder eine GPU, die an ihrer Füllrate hängt – die Arbeitszeit misst nur JavaScript, nicht das Rastern im GPU-Prozess. Darum schaltet sie wie bisher herunter, aber auf Probe: Gespeichert wird `keep`, nicht die Stufe darunter. Wird der Abstand danach deutlich kürzer (um 15 %), war es die GPU: Die Stufe bleibt und wird gespeichert. Bleibt er 3 gleichmäßige Sekunden gleich (`TRIAL_SECONDS`), kommt die nächste Stufe auf Probe; bringt auch Sparsam nichts, ist es ein Deckel: Die gespeicherte Stufe kommt sofort zurück, und die Sitzung versucht es nicht mehr (`capped`: solche Sekunden zählen in keine Richtung). Unter 30 Hz also Mittel nach 3 s, Sparsam nach 6 s, Hoch nach 9 s – gespeichert bleibt Hoch, der nächste Start beginnt dort (vorher: Sparsam für immer, 6 flüssige Runs zurück zu Hoch). Ein Handy, das an der Füllrate hängt, kommt wie vor der Prüfung herunter (Mittel nach 3 s, wenn erst Sparsam hilft nach 6 s). Gleichmäßige Sekunden fallen aus der Run-Bewertung (zählen weder als flüssig noch setzen sie die Zählung zurück). Entscheidend ist die Sekunde, die herunterschaltet: Ein einzelner verlorener Frame davor (Speicherbereinigung) macht den Schritt nicht endgültig.
- **Hoch:** nie während eines Runs (ein Resize baut alle Sprites neu) – außer der Rücknahme eines Probe-Schritts, der nichts brachte. Erst nach 3 Runs in Folge mit mindestens 10 s Spiel, ≥ 57 FPS und < 3 % langsamen Frames startet der nächste Run eine Stufe höher. Ein Run mit Herunterschalten setzt die Zählung zurück (ein Probe-Schritt erst, wenn er sich bewährt).
- **Speicher:** die zu behaltende Stufe (`keep`) und die Zählung je Gerät in `voidrunners.quality` (nicht im Profil), bei jedem Wechsel, am Run-Ende und sobald sich ein Probe-Schritt bewährt.
- **Einstellung „Grafik“** (`settings.quality`: `auto` | `high` | `medium` | `low`, Segment im Einstellungs- und Pause-Bildschirm): Bei Auto zeigt die Notiz „gerade: Mittel“; eine feste Wahl hält die Stufe.
- **Anwendung:** `fx.setQuality` (Budget, Blitzgröße), `renderer.setQuality` (Staub) und die DPR-Grenze in `layout()` (`?dpr=` auf Dev-Hosts geht vor).

**Grenzen melden statt still verwerfen:**
- **Pools:** `core/pool.js` zählt `refused` (spawn bei vollem Pool). Das ist Diagnose und kein Run-Zustand: Der Snapshot speichert es nicht und startet bei 0.
- **Bosse:** `bossState.refusedSlots` (alle 4 Plätze belegt) und `refusedBullets` (Boss-Geschoss-Budget).
- **Effekte:** `fx.caps` mit `particlesThinned`, `particlesDropped` und `ringsReplaced`, je Run zurückgesetzt.
- **Report:** `__vr.report()` enthält `caps` (dazu Gegner, Geschosse, Beute, Hazards und verworfene Events), `quality` (Stufe, Auto, Zählung, DPR) und `spriteMB`.
- **Gefundener Fehler:** Credit-Drops gingen bei vollem Beute-Pool verloren. Jetzt holen sie sich wie Truhen einen Platz, indem der fernste XP-Kristall verschmilzt (`spawnPickup` → `reservePickup`). Heilung und Magnet werden bei vollem Pool übersprungen und gezählt.
- **Sprite-Speicher:** `sprites.bytes` (Atlas-Seiten à 4 MB plus große Einzel-Sprites). Über 96 MB wird der Cache am Run-Ende neu aufgebaut (`layout(true)`), nie mitten im Kampf. Gemessen: 32 MB unter Volllast.

**Messung im Browser-Test** (`tools/perf-stress.js` für `tools/browser-check.mjs --setup/--eval`):
- **Szene:** Zone 4, Heat 10, 7:00, alle Waffen entwickelt, Bot mit Spezialattacken, Gott-Modus. Alle 4 Boss-Plätze werden ständig nachgefüllt; mit `saturate` wird zusätzlich alle 0,4 s die Horde vernichtet.
- **Ergebnis am 02.12.2026** (Headless-Chrome, Handy 390 × 844 bei DPR 3):

| Lauf | FPS (p5 / Median) | Frame-Zeit (Median / p95 / max) | Sim | Last |
|---|---|---|---|---|
| `--cpu 4` | 58 / 60 | 5,4 / 11,5 / 14,0 ms | 1,1 ms | bis 336 Gegner, 4 Bosse, 774 Partikel |
| Sättigung `--cpu 6` | 45 / 58 | 8,3 / 11,2 / 12,2 ms | – | bis 1.236 Partikel |

- Keine Grenze wurde erreicht, außer dem Beute-Pool bei Massen-Kills. Seither gehen dabei keine Credits mehr verloren.
- Headless-Chrome misst die CPU-Seite. Die Füllrate einer Handy-GPU fängt die automatische Stufe auf dem Gerät ab – auch bei gleichmäßigen 30 Hz und wenig JavaScript-Arbeit (5,4 ms Median wie hier): Dann entscheidet der Probe-Schritt, nicht die Arbeitszeit.

**Balance** (Sim-Tests, Bot, mittlerer Shop, Heat 0, 12 Seeds je Zone):

| Zone | Mini-Boss 2:00 | Zonen-Boss (besiegt, Median) | Credits/min (beste Taktik) |
|---|---|---|---|
| NEON-DISTRIKT | 18,3 s | 11/12, 52 s | 97 |
| SYNTH-WÜSTE | 17,1 s | 10/12, 56 s | 151 |
| VOID-KERN | 23,8 s | 6/11, 82 s | 117 |
| ION-STURM | 13,7 s | 6/8, 63 s | 173 |

- **Spezialattacken:** Überleben ×1,05 in Zone 1 und ×1,20 in Zone 4.
- **Wirtschaft:** Shop gesamt 235 späte Runs.
- Alles liegt in den Zielbereichen der Tests; es gab keine Zahlenänderung.
- **2.0.4** (§30): Die Zonen-Bosse 2–4 halten 35 % mehr aus. Im Zonen-Test (Bot ohne Attacken, 36 Seeds) fallen sie
  in 25/34, 18/35 und 13/30 Runs (2.0.3: 28/34, 23/35, 20/30); die Mini-Bosse sind unverändert. Der Test verlangt in
  ION-STURM seitdem 15 statt 35 % Siege.

**Kampf-Mix** (Audio-Labor, Szene 4:00 mit starkem Build und PHALANX war 3,9 LU über dem Scharmützel):
- **Ursache:** Die Ursache ist kein einzelner Klang, wie Einzel-Stummschaltungen zeigten. Es ist die Dichte vieler Waffen.
- **Pegel:** `LEVEL_DB` crit −2, chain −3, beam −3 dB.
- **Waffen-Bus:** Neu ist ein eigener Bus für die Waffenklänge (`WEAPON_SOUNDS`). Seine Lautstärke folgt der Rate: bis 3 Klänge pro Sekunde unverändert, bei 8 pro Sekunde −4 dB.
- **Kein Kompressor:** Web Audios Kompressor hebt den Pegel automatisch wieder an und wurde deshalb verworfen.
- **Ergebnis:** früh −29,7, Mitte −26,8, spät −31,5 LUFS. Die Mitte liegt damit 2,9 LU über dem Scharmützel; `problems: []`.

**Tests:** `tests/quality.test.mjs` (10, darunter 30- und 20-Hz-Deckel mit wenig und viel Arbeit, eine GPU an der Füllrate, bei der nur Mittel oder erst Sparsam hilft, und eine Deckel-Sitzung auf Mittel, die Stufe und Zählung behält); `tests/app-flow.test.mjs` prüft dasselbe in der ganzen App (gespeichert wird nur `keep`). Die Profil-Tests enthalten `quality: 'auto'`.

## 26. Spielstände – 2.0, Phase 9

**Profil Version 3** (`meta/profile.js`, `PROFILE_VERSION = 3`):
- **Schritt 2 → 3** (`MIGRATIONS[2]`): Er benennt nichts um und kürzt keine Liste. Credits, Upgrades, Runner, Waffen, Skins, Zonen, Rekorde, Daily, Pass und Käufe bleiben, wie sie sind.
- **Neu und aus den Standardwerten:** Spezialfähigkeiten (Stufe 1), `autoAbility`, `musicVol`, `sfxVol`, `quality`, die Zähler `novaUses`, `dashUses` und `stormUses`, die Extraktions-Rekorde je Zone (0) und die Sammlungskategorie `abilities`.
- **Kernboost bleibt offen** (deine Entscheidung vom 02.12.2026): Der Schritt 2 → 3 setzt `overclockOpen` für einen 1.1.2-Spielstand, in dem die 16 Upgrades von 1.1.2 (`UPGRADES_112`) auf Max stehen oder schon Kernboost-Stufen gekauft sind.
  - Die drei neuen Upgrades sperren ihn damit nicht wieder.
  - Sonst setzt jede Normalisierung das Feld, sobald alle Upgrades auf Max sind, und ein einmal gesetztes `true` bleibt. Eine spätere Erweiterung des Shops sperrt Kernboost also nie wieder.
  - `shop.js overclockUnlocked` ist wahr bei `overclockOpen` oder wenn alle Upgrades auf Max stehen.
  - 2.0.4: Das Feld wird sofort geschrieben, und eine gekaufte Stufe zählt als Beweis. Dazu die Checkliste für spätere Updates: §29.
  - 1.1.2 behält das Feld bei einem Rückweg (unbekanntes Feld eines „zukünftigen“ Spielstands).
  - Tests: `progression2` (2 Tests), `saves` (der späte 1.1.2-Spielstand kauft weiter, der Rückweg behält das Feld).
- **Zone 4:** Eine in 1.1.2 geschaffte Zone 3 öffnet den ION-STURM (Kette wie bisher).
- **`recentRunIds`** (2.0-Prüfung, ohne Versionssprung): die letzten 50 gebuchten Run-IDs (`RECENT_RUNS`), älteste zuerst, `lastRunId` immer dabei. `applyRunResult` lehnt jede davon ab (`runBooked`). Vorher merkte sich nur `lastRunId` einen Run: Setzte ein zweites Fenster einen gesicherten Run fort und buchte ihn, zahlte das erste ihn nach einem weiteren Run noch einmal. Ein Spielstand ohne Ring (1.1.2, 2.0 vor der Prüfung) beginnt ihn mit seinem `lastRunId`; 1.1.2 behält das Feld auf dem Rückweg und setzt nur `lastRunId`.
- **Warum die Nummer zählt:** 1.1.2 kennt Version 2. Einen Spielstand mit Version 3 behandelt es als „zukünftig“ und behält jedes Feld, das es nicht kennt, statt es wegzunormalisieren. So übersteht ein Rückweg auf 1.1.2 den 2.0-Fortschritt.
- **Unverändert:** App-ID `io.github.pettocrypto_hash.voidrunners` und WebView-Herkunft (Capacitor-Standard `https://localhost`, kein `server`-Block). Damit bleibt derselbe localStorage. Debug-Builds heißen `.dev` und teilen ihn nie.
- **Speicher-Schlüssel:** Alle 7 Schlüssel von 1.1.2 liest 2.0 weiter (`voidrunners.save` und `.bak`, `pendingDeath`, `settings`, `hints`, `playstore`, `mockstore`, `swReload`). 2.0 fügt nur neue hinzu (`run`, `quality`, `lifelog`, `lbId`, `lbOutbox`).

**Echte 1.1.2-Spielstände** (`tools/make-save-fixtures.mjs` → `tests/fixtures/saves/`):
- **Herkunft:** Der Generator holt 1.1.2 selbst aus Git (Commit `14f670b`). Er spielt Karrieren mit dessen Simulation, Bot, Shop, Pass, Login, Mining und Daily und speichert über dessen Storage mit Haupt- und Backup-Schlüssel. Das Ergebnis ist reproduzierbar: zwei Läufe ergeben dieselben Dateien.
- `fresh`: erster Start, ein Run (der erste Tod).
- `mid`: etwa drei Wochen, Zone 2, ein gekaufter Runner, eine Arsenal-Waffe, Dailys, Login-Tage, 16 Erfolge.
- `late`: Monate. Zone 3 geschafft, alle Upgrades auf Max, Kernboost 3, Premium-Pass mit abgeholten Stufen, 8 Skins, Heat 10. Dazu ein wartender Tod (`voidrunners.pendingDeath`: Run gestorben, während das Wiederbelebungs-Video offen war).
- `corrupt`: `mid` mit abgeschnittenem Hauptschlüssel (unterbrochener Schreibvorgang), das 1.1.2-Backup ist heil.
- `rollback`: `late`, von 2.0 geöffnet und mit 2.0-Werten gespeichert, dann von 1.1.2 geöffnet. Ein 1.1.2-Run folgt, 1.1.2 speichert.
- `ids-1.1.2.json`: die IDs, Schlüssel und App-Identität von 1.1.2.

**Tests** (`tests/saves.test.mjs`):
- **Update:** Alles bleibt erhalten, neue Felder bekommen Standardwerte. Das Backup ist danach der unberührte 1.1.2-Spielstand. Alle 2.0-Bildschirme zeigen ihn ohne Fehler.
- **Erneutes Speichern:** byte-gleich.
- **Weiterspielen:** Ein später 1.1.2-Spielstand spielt einen echten 2.0-Run im ION-STURM, bucht ihn und speichert.
- **Wartender Tod:** wird einmal gutgeschrieben, ein zweiter Start bucht nichts doppelt.
- **IDs:** Keine 1.1.2-ID ist umbenannt, keine Liste gekürzt, keine Maximalstufe gesenkt. Zonen, Runner, Waffen und Skins behalten ihre Reihenfolge. Die Play-Produkte haben dieselben IDs und Arten.
- **App-Identität:** gleiche App-ID und WebView-Herkunft, `versionCode` steigt nur, `.dev` nur im Debug-Build.
- **Beschädigte Daten:** abgeschnitten an jeder 61. Stelle, gültiges JSON ohne Profil, falsche Typen, beides kaputt. Es greift erst das Backup, dann die Standardwerte, und es wird nie geworfen.

**Rückweg 2.0 → 1.1.2 → 2.0** (für einen Notfall-Rollback, etwa wenn 1.1.2-Code unter höherem `versionCode` erneut ausgeliefert wird):
- **Was 1.1.2 behält:** Es stürzt nicht ab, behält die Version 3 und bucht seinen Run.
- **Was 2.0 danach wieder hat:** Credits beider Versionen, Spezialfähigkeiten, Lautstärken, Grafik, Auto-Spezial, die drei neuen Upgrades, 2.0-Skins (im Besitz), 2.0-Erfolge, Sammlung, Nutzungszähler, den ION-STURM-Rekord und die freigeschaltete Zone 4.
- **Was 1.1.2 bewusst zurücksetzt** (die Tests halten es fest):
  - Der getragene 2.0-Skin wird zum Standard-Skin. Er bleibt im Besitz.
  - Die gewählte Zone 4 wird zu Zone 3.
  - Die Extraktionszähler der Zonen 1–3 fallen auf 0.
- **Warum das vertretbar ist:** Keiner dieser drei Werte zahlt oder schaltet etwas frei. Die Erfolge `ionExtract10` und `ionHeat5` lesen nur Zone 4, und die bleibt.
- **Seit 2.2 (§37, Rangliste):** Ein Rollback-Build mit Code von vor 2.2 muss die Relikt-Sperre in `queueOnline` mitbringen. Sonst bucht er einen von 2.2 gespeicherten Relikt-Run als Tod auf die globale Rangliste.

## 27. Qualitätssicherung – 2.0, Phase 10

Den Bericht mit allen Ergebnissen enthält `QA-BERICHT-2.0.md`. Hier steht, was die Phase am Code geändert hat.

**Browser-Szenarien** (`tools/qa-flows.js` für `tools/browser-check.mjs`, Handy-Format, Dev-Host mit `?debug=1`):

| Szenario | Was es prüft |
|---|---|
| `qa.zone(z)` (mit `&bot=1`) | Ein echter Run in Zone z. Er prüft Mini-Bosse bei 2:00 und 4:00 und den Zonen-Boss bei 5:00 mit Phasen und Musik, die Spezialattacken des Bots, die Gefahren und das goldene Portal. Danach folgen Extraktion, Ergebnis-Bildschirm und gebuchte Credits. Gezählt wird außerdem, welche Boss- und Fähigkeits-Klänge wirklich gespielt wurden. |
| `qa.interrupt()` + `qa.afterReload()` | Benachrichtigungsleiste (nur Fokus weg): Das Spiel hält ohne Fenster an und läuft danach von selbst weiter. App-Wechsel (Fokus weg, verborgen): Die Sim steht, der gedrückte Stick wird losgelassen, das Pause-Fenster erscheint, und mit WEITER läuft das Spiel einfach schnell weiter. Langer Hintergrund: kein Zeitsprung. Verborgen plus `pagehide`: Der Run wird gesichert und nach dem Neuladen an derselben Stelle fortgesetzt. |
| `qa.audioBackground()` | Im Hintergrund werden die entpackten Songs freigegeben, danach läuft der Song weiter. |
| `qa.memory(runs, secs)` | Mehrere Runs hintereinander. Gemessen werden JS-Heap, DOM-Knoten, Sprite-Speicher und entpackte Songs. |
| `qa.meta()` | Alle Menü-Fenster, Lautstärke- und Grafik-Einstellung, Mining-Deckel und Daily-Start. |

**Änderungen:**
- **Offline-Kaltstart** (`sw.js`): Die Akzent-Sounds (`samples`, `fx-<id>.mp3`) behandelt der Service Worker wie Songs. Bei der Installation übernimmt er sie aus dem HTTP-Cache. Offline listet `tracks.json` nur die Akzente, die das Gerät hat; fehlende spielt der Synthesizer. Vorher forderte der erste Offline-Start alle vier an, und alle vier schlugen fehl. Dazu gibt es einen Test in `pwa.test`.
- **Eigene Boss-Klänge:**
  - TEMPEST bekommt eigene Blitze (`strike` mit `b = 1` → `bossStrike`). Für sein Blitzrad und sein Sturmauge sendet die Sim jetzt neue Ereignisse (`bossWheel`, `bossEye`) mit eigenem Klang; vorher blieben beide stumm.
  - Die PHALANX-Minen klingen nicht mehr wie die Spielerwaffe Blast, sondern haben einen eigenen Klang (`bossMine`).
  - Alle Pegel liegen im Audio-Labor in ihren Zielbereichen (`bossWheel` +11 dB in `LEVEL_DB`).
- **Eigene Boss-Körper** (`render/sprites.js`):
  - TEMPEST: `tempest`, ein Blitzrad mit 6 gezackten Armen und der Vierzack-Spitze eines Sturmauges als Kern, 6 Kronenplatten.
  - PHALANX: `bulwark`, eine Schildwand mit flacher Front in Laufrichtung und hinteren Dornen.
  - Vorher waren es der umgefärbte Stern der alten Zonen-Bosse und das Sechseck des Schützen.
- **Meisterstufe der Spezialattacken** (Plan Phase 5 „Zusatzeffekt“, `CONFIG.abilities[id].master`, gilt nur auf `maxLevel` und nie in der Daily):
  - NOVA **Nachbeben**: 0,45 s später eine zweite Welle am Auslöseort, Radius ×1,15, Schaden ×0,5.
  - DASH **Phantomschlag**: am Ziel eine Schockwelle mit 80 Einheiten Radius und vollem Dash-Schaden.
  - STORM **Kollaps**: am Ende ein Schlag mit dem 3-fachen Tick-Schaden im 0,7-fachen Radius, der die gesammelte Horde wegschleudert.
  - Dazu gehören Ereignis `abilityMaster`, Effekte, Klänge, Vibration und Shop-Texte („Stufe 5: Nachbeben“).
  - Tests: Fähigkeiten- und Shop-Tests.
- **Leerlauf-Drosselung ohne Timer** (`core/loop.js`, Plan Phase 1.3): Die gedrosselte Schleife überspringt Display-Frames, statt auf `setTimeout` zu warten. Ein `WebView.pauseTimers()` von Android kann das Menü damit nicht mehr bis zur nächsten Berührung anhalten. Dazu gibt es einen Test.
- **Songs im Hintergrund freigeben** (`services/audio.js` `freeSongs`, Plan Phase 1.6): Beim Verbergen gibt das Spiel die entpackten Songs frei, das sind rund 70 MB je Song. Die komprimierten Daten bleiben. Bei der Rückkehr wird der Song neu entpackt und läuft an seiner Stelle weiter.
- **Android** (`MainActivity.java`, Plan Phase 1.5): Stirbt der WebView-Renderer im Hintergrund, startet die Activity neu (`onRenderProcessGone`), statt dass die App endet – seit dem 2.0-Audit erst, wenn sie wieder gestartet ist, und eine Absturzschleife endet nach 2 Neustarts (§17). Der gesicherte Run läuft danach weiter. Die Systemleisten werden beim Fokusgewinn nur noch versteckt, wenn sie zu sehen sind.
- **Run-Sicherung:** Fehlt beim Start das Profil (die Meta-Schicht lädt nicht), bleibt die Sicherung für den nächsten Start liegen.
- **Tastatur:** 1, 2 und 3 lösen die Spezialattacken aus (Plan Phase 5 „Tastatur zum Testen“).
- **Lizenzseite:** nennt Pro- und Premier-Plan und die vier Suno-Akzente.
- **`.gitignore`:** enthält `.env`.

## 28. Release 2.0 – Phase 12

- **Version:** 2.0.0. `tools/build-android.mjs` leitet daraus versionCode 20000 ab. `package.json` und `sw.js` führen `2.0.0-<hash>`.
- **Daily:** ION-STURM ist ab Dienstag, 15.12.2026, in der Rotation (`daily.zoneRotations`; Entscheidung vom 03.12.2026, vorher 07.12. – bis dahin hat jeder Tag dieselbe Zone wie in 1.1.2).
- **Rangliste:** `MIN_VERSION` steht auf 2.0.0. Die Testeinträge werden vor dem Livegang gelöscht (`backend/README.md`).
- **Datenschutz:**
  - `datenschutz.html` hat den neuen Abschnitt 8 „Globale Rangliste“ mit Cloudflare als Auftragsverarbeiter, DPA- und DPF-Link.
  - Die Abschnitte 3, 4 und 9 sind angepasst.
  - Neu ist die öffentliche Seite `konto-loeschen.html`, die auch für die Play-Kontolöschung dient.
- **Einstellung `stickRight`** („Joystick rechts, Spezial links“, Profil-Standard false):
  - `input.setSide('right')` setzt den festen Stick in die rechte untere Ecke (`setLayout` nimmt dafür den rechten Safe-Area-Rand).
  - Die Klasse `vr-stick-right` am UI-Wurzelelement legt die Spezial-Knöpfe nach links.
  - Der Bewegungshinweis zeigt dann nach rechts.
- **Spezialattacken durch Fortschritt** (Entscheidung 02.12.2026):
  - `CONFIG.abilities.<id>.unlockZone`: NEON NOVA nach dem Zonen-Boss von NEON-DISTRIKT (0), PHANTOM DASH nach SYNTH-WÜSTE (1), VOID STORM nach VOID-KERN (2).
  - Freigeschaltet heißt `profile.zoneBest[unlockZone].cleared`. Es gibt kein eigenes Feld im Spielstand: Ein 1.1.2-Spieler hat sofort, was er schon besiegt hat (geprüft mit den echten Spielständen in `tests/saves.test.mjs`).
  - `shop.js`: `abilityUnlocked`, `lockedAbilities`, `abilityUnlockText` („Besiege den Boss von …“). `canBuyAbility` meldet `locked`.
  - Die Simulation bekommt `opts.lockedAbilities` (`createAbilities(meta, locked)`): Gesperrte Slots haben Stufe 0, `abilityReady` verlangt Stufe > 0, und der Bot nutzt sie nicht.
  - In der Daily nicht: Dort hat jeder alle drei auf Stufe 1, egal was er freigeschaltet hat (`shop.runLockedAbilities`; Entscheidung vom 03.12.2026, gleicher Start für alle – vorher spielte ein neuer Spieler die Daily ohne, ein erfahrener mit allen dreien auf derselben Rangliste).
  - HUD: Gesperrte Knöpfe sind versteckt, die Spalte erscheint erst ab der ersten Fähigkeit.
  - Shop-Reiter SPEZIAL: Gesperrte Zeilen zeigen Schloss und Bedingung statt Preis; der Hinweis darunter sagt „Die Bosse der ersten drei Zonen schalten je eine Spezialattacke frei“ (TEMPEST schaltet keine frei).
  - Sammelbuch: Eine gesperrte Spezialattacke nennt zuerst ihren Boss („Besiege den Boss von …“), danach „Setze die Spezialattacke in einem Run ein“. Die Tagesmission `abilities` kommt erst mit der ersten (`minAbilities: 1`).
  - Ergebnis: `reward.abilitiesUnlocked` kündigt „Neue Spezialattacke“ an.
- **Querformat** (Einstellung „Ausrichtung: Hochformat | Querformat“, Wunsch vom 02.12.2026):
  - **Nur im Menü umstellbar:** Die Zeile steht nur in den Einstellungen des Hauptmenüs (`settingsRowsHtml(…, { orientation: true })`), nie in der Pause. Damit steht die Ausrichtung für einen ganzen Run fest. Das Drehen des Handys allein ändert nichts.
  - **Sperre:** In der App setzt `VrSystemPlugin.setOrientation({ landscape })` die Activity auf PORTRAIT oder SENSOR_LANDSCAPE (beide Querseiten) und merkt sich die Wahl. `MainActivity.applySavedOrientation` öffnet beim nächsten Start gleich so. Im Web versucht `pwa.setOrientation` die Sperre (nur Vollbild oder installierte App). Sonst zeigt der Dreh-Hinweis „Bitte ins Querformat drehen“ mit dem Knopf „Hochformat verwenden“ (main.js `PORTRAIT_MQ`, `rotateBlocked`).
  - **Ein Run behält seine Ausrichtung** (2.0-Prüfung): Anzeige, Sperre und Dreh-Hinweis folgen im Run dem Rahmen des Runs (`landscapeShown()` = `world.frame.landscape`), sonst der Einstellung. Tippt man im Querformat-Run auf „Hochformat verwenden“ oder stellt ein anderes Fenster die Ausrichtung um, wird die Wahl gespeichert und gilt ab dem Ergebnis bzw. dem nächsten Run (`followOrientation` bei jedem Szenenwechsel). Der Knopf sagt dann „Hochformat nach diesem Run“ und ruht sichtbar (abgeblendet, ohne Leuchten, `:disabled` in `css/style.css`). Vorher wechselte die Anzeige mitten im Run ins Hochformat, während Spawn-, Angriffs- und Leinen-Rahmen quer blieben: Gegner erschienen im Bild und griffen von außerhalb an.
  - **Renderer:** `CONFIG.view.width` (400) Einheiten auf der kurzen Seite. Im Hochformat ist das wie bisher die Breite. Im Querformat sieht man dieselbe Fläche gedreht (844 × 390 CSS px = 866 × 400 Einheiten). Die Pfeile für Gegner außerhalb des Bildes richten sich nach der flacheren Anzeige (`renderer.setLandscape`).
  - **Simulation:** `world.frame` (`makeFrame`, world.js) ersetzt die festen `CONFIG.view`-Werte in Spawner, Gegnern, Bossen, Gefahren und dem Daily-Zielbereich. Hochformat = exakt die alten Werte (alle Seeds spielen gleich, Tests unverändert grün). Querformat dreht Spawn-Rahmen, Boss-Leine und Daily-Zielbereich um 90°. Der Angriffsrahmen ist eigen (`CONFIG.view.landscape`: ±340 × 110 oben / 170 unten, etwa dieselbe Fläche wie 400 × 480 im Hochformat). Der Rahmen reist mit der Run-Sicherung.
    - **Portale** (Audit 03.12.2026): Im Querformat gilt `CONFIG.portal.landscapeBox` (±290 × 60 oben / 100 unten), damit Portal und goldenes End-Portal ganz im Bild bleiben und nicht unter dem HUD liegen, auch nicht unter der Boss-Leiste (JÄGER und PHALANX kommen mit den Portalen um 2:00 und 4:00). Der Querformat-HUD endet bei 58 CSS-px, mit Boss-Leiste bei 94 (Gitterzeilen von `css/landscape.css`, im Test aus den Stylesheets summiert wie die 118/156 px des Hochformats). Über dem Spieler bleiben damit auf 360 px hohen Handys ≈ 96 Einheiten frei, auf 390 px ≈ 104; die Portal-Oberkante liegt bei 90. 2.0.1-Nachprüfung: Vorher war oben 80 (Oberkante 110 = `safeUp`), und auf 360 px hohen Handys lag gut ein Fünftel der Portale bis zu 14 Einheiten unter der Boss-Leiste. Die Box ist oben und unten kürzer als `minDist`: Zu steile Richtungen klappen flacher (`fitDirection`, extraction.js), ein gekapptes End-Portal rückt seitlich auf `minDist`. Hochformat platziert genau wie vorher.
    - **VOID-HERZ-Teleport** (Audit 03.12.2026): Zu steile Richtungen klappen ebenso flacher (gleiche Seite, gleiche Hälfte), bevor x und y wie bisher gekappt werden. So liegt das Ziel in beiden Ausrichtungen mindestens 120 vom Spieler. Vorher landete es im Querformat bis auf 50 heran (Körperkontakt ab 61). Im Hochformat passt jede Richtung, die Ziele bleiben exakt wie vorher.
  - **Oberfläche:** `css/landscape.css`; jede Regel steht unter `html.vr-landscape`, das Hochformat bleibt unberührt (Test). Die Anordnung:
    - **Anzeige im Run:** zwei flache Zeilen, die Spezial-Knöpfe als Bogen um die Daumenecke (gespiegelt mit „Joystick rechts“). 2.0.1: acht Spuren statt zehn, unter 760 px Portal- und Heat-Chip ohne Beschriftung – die zweite Zeile passt in 612 px, die Pause bleibt auch bei 640 px im Bild (vorher rechts hinausgeschoben). Die flexible Spur zentriert den Timer und wird nie schmaler als er (`minmax(max-content, 1fr)`; ein bloßes `1fr` bekam wegen `.vr-timebox { min-width: 0 }` nur, was nach den 230 px der XP-Spalte übrig blieb – bei 640–760 px nichts, die Chips lagen über dem Timer); was fehlt, gibt die XP-/HP-Spalte ab (die HP-Leiste wird kürzer). `tests/ui-screens.test.mjs` legt die Zeile mit Androids Schriften aus (Roboto als obere Schranke, CSS-Grid-Spurgrößen), 640 × 360 bis 932 × 430, Deutsch und Englisch, mit Kamera-Aussparung. Der Schatten im Bosskampf ist der des Querformats (112 statt 162 px). Die Safe-Area-Sonde (`css/style.css .safe-probe`) misst auch den rechten Einzug: der feste Joystick rechts hält Abstand zu einer Kamera-Aussparung rechts (vorher immer 0).
    - **Hauptmenü:** zwei Hälften: links Runner und Skins, rechts Mining, Zonen, Hub sowie SHOP, Einstellungen und START in einer Zeile. 2.0.1: START nie schmaler als sein Wort (`minmax(min-content, 1fr)`); mit Tagesbonus- oder Angebotsknopf und unter 720 px zeigt SHOP nur sein Symbol (Name bleibt „Shop“), unter 844 px verliert START dann das ▶ (ein gesperrtes START behält sein Schloss, mit Extraknopf bricht die Zeile dann unter ≈ 700 px um); mit beiden Extraknöpfen bricht die Zeile erst unter 700 px notfalls um (Browser-Check 03.12.2026: mit dem ▶ brach sie bei 740 × 360 um, START lag halb unter dem Bildrand). Die Skin-Leiste scrollt nur seitlich zum gewählten Skin, nie das Menü selbst (vorher öffnete ein Menü, das etwas scrollen musste, mit abgeschnittener Kopfzeile). 4 px zwischen den Hub-Kacheln. Auf dem Handy gelten die Lücken der kurzen Bildschirme (5 px zwischen den Hälften, den Zeilen und vor START) – gewollt, sonst passt die SHOP-Zeile bei 720 px nicht neben START; 18/8 px (und 8/10 px im Fuß) nur auf hohen Bildschirmen.
    - **Level-up:** die Karten nebeneinander.
    - **Ergebnis:** links das Urteil und die Knöpfe, rechts der Inhalt, der scrollt. 2.0.1: der Kopf (Titel, bis zu fünf Notizen) scrollt selbst, solange er passt bleibt er mittig – vorher ragte er über den oberen Rand und unter NOCHMAL.
    - **Portal (2.0.1):** Titel oben, links die Einsätze, rechts Heat-Hinweis und nächste Bedrohung, EXTRAHIEREN und WEITERKÄMPFEN nebeneinander (≈ 300 px bei 640 × 360); zu hoch, scrollt die Tafel von oben. Vorher waren die Knöpfe abgeschnitten und der Run hing am Portal.
    - **Listen:** Shop, Missionen, Erfolge und Rangliste zweispaltig, das Sammelbuch sechsspaltig.
    - **Pass:** links der Stand, rechts der Stufen-Pfad.
    - **Pause und Einstellungen:** zweispaltig.
    - **Tagesbonus, Angebot und Wiederbelebung:** kompakt, die Knöpfe nebeneinander. 2.0.1: das Kleingedruckte der Wiederbelebung steht in einer eigenen Zeile darunter (vorher dritte Spalte, WIEDERBELEBEN lief über NEIN, DANKE); Labels enden notfalls in „…“, die Tafel scrollt notfalls.
  - **Tests:** `tests/landscape.test.mjs`: Rahmen, Spawn-Punkte außerhalb des Bildes, `fitDirection` (gleiche Seite und Hälfte, gleichmäßig verteilt), Portale (Zeitplan über 300 Seeds, jede Richtung, End-Portal, oben gegen die aus den Stylesheets gemessene HUD-Unterkante mit Boss-Leiste bei 640 × 360, 780 × 360 und 844 × 390 – dieselbe Rechnung trifft im Hochformat die gemessenen 118/156 px; Hochformat wie in 1.x), VOID-HERZ-Teleport in beiden Ausrichtungen, ein Bot-Run im Querformat, Run-Sicherung, Einstellung, CSS-Abgrenzung, Einstellung nur im Menü. `tests/ui-screens.test.mjs` (2.0.1): die echten Bildschirme in einem kleinen Test-DOM (`tests/fake-dom.mjs`) und die Stylesheets als Daten (`tests/css-cascade.mjs`) – jeder Selektor von `landscape.css` trifft ein Element, und die Korrekturen gewinnen die Kaskade; HUD-Zeile und Menü-Fuß werden ausgelegt (Roboto als obere Schranke für Androids Schriften, die Spurgrößen von CSS Grid), die Hub-Labels mit ganzzahligen Messwerten wie in Chrome.
- **Starterpaket:** 10.000 statt 2.000 Credits (Entscheidung vom 02.12.2026; kurz waren es 20.000, und am 04.12.2026 vor dem Build von 2.0.4 kurz 50.000, §29).
- **Credit-Pakete** (Wunsch vom 02.12.2026): `credits5k` 1,99 € · `credits15k` 4,99 € · `credits35k` 9,99 € (Endpreise inkl. MwSt.; das Spiel zeigt den Preistext des Stores – in der App nur diesen, ohne ihn ist das Produkt nicht kaufbar; die Web-Demo zeigt den aus `CONFIG.products`). Die Pakete mit 80.000 und 200.000 Credits sind wieder entfallen, weil sie den Großteil des Fortschritts auf einmal verkauften. Eine Preisleiter mit 25.000 / 75.000 / 200.000 wurde am 04.12.2026 vor dem Build von 2.0.4 zurückgenommen (§29); es bleibt bei diesen drei Paketen.
  - **Art `consumable`:** beliebig oft kaufbar, nie „gekauft“, nie wiederherstellbar.
  - **Genau eine Gutschrift pro Kauf:** `meta/rewards.applyPurchase` schreibt nur mit Kauf-Token (`opts.tx`) gut und merkt sich die letzten 100 Tokens in `profile.purchases.tx` (je bis 4096 Zeichen, `PURCHASE_TX_LEN` – 2.0-Review: Googles Tokens haben keine feste Länge, bei 200 wäre ein längerer abgelehnt worden). So zählt weder die Sicherheits-Wiederholung in `purchaseProduct` (ohne Token) noch die Wiederaufnahme nach einem Absturz (gleicher Token) doppelt.
  - **Google Play:** `purchases-play.js` kauft die Pakete als Verbrauchsprodukt (`isConsumable`), meldet den `purchaseToken` als `tx` und verbraucht erst nach der Gutschrift. `recover()` und `restore()` schreiben ein nicht verbrauchtes Paket einmal je Token gut und verbrauchen es dann, auch ein schon bestätigtes (2.0-Audit, §16); `restore()` nennt es nur, wenn es gerade erst gutgeschrieben wurde.
  - **Web-Demo** (2.0-Audit, Entscheidung 03.12.2026): Pakete und Booster gibt es nur in der App – die kostenlose Kauf-Simulation ließe sich beliebig wiederholen. Der Shop zeigt sie mit „Nur in der Android-App“ (`opts.appOnly`), `services/purchases.js` lehnt sie mit `app-only` ab. Ein Spielstand, der je einen Spielvorteil aus einem Testkauf bekam (Starterpaket, auch im Bündel, Premium-Pass, Paket- oder Booster-Token aus der Zeit davor; `demoBoosted(profile)`), schickt keine Runs mehr in die globale Online-Rangliste (`main.js` `queueOnline`); der Testkauf-Dialog sagt das vorher, RANGLISTE danach (2.0-Review, `model.demo`: sonst stand dort nur „Noch kein gewerteter Run“). Werbefrei und Skins zählen nicht dazu. In der App bleibt alles, wie es ist.
  - **Tests:** `tests/credit-packs.test.mjs` (mit einer Google-Play-Attrappe) und `services.test.mjs`.
- **Credit-Booster** (`booster7`, 4,99 €, Verbrauchsprodukt):
  - **Wirkung:** +100 % auf die behaltenen Credits jedes Runs, 7 Tage lang (`CONFIG.boost`: Faktor 2, höchstens 56 Tage im Voraus).
  - **Gespeichert:** `profile.boostUntil` (ms), abgefragt über `boostInfo(profile, now)`. Ein weiterer Kauf hängt 7 Tage ans Ende.
  - **Nie Geld für gekappte Tage** (Entscheidung vom 03.12.2026, die Obergrenze bleibt): Solange Restzeit + 7 Tage über 56 Tagen läge, ist der Booster nicht kaufbar – `rewards.boostFullUntil` sagt, ab wann wieder; der Shop zeigt statt des Preises „Höchstens 56 Tage im Voraus – wieder kaufbar ab 11.12.“ (der erste ganze Tag, nie zu früh), `purchaseProduct` lehnt mit demselben Text ab (im Shop als kurze Meldung „Wieder kaufbar ab 11.12.“, 2.0.1). Der Produkttext nennt die Grenze.
  - **Abrechnung:** `applyRunResult` schreibt den Bonus als eigenen Posten `reward.boostCredits` gut. Die Werbe-Verdopplung verdoppelt weiter nur `reward.credits`.
  - **Anzeige:** „×2“ an der Credit-Anzeige im Menü (mit Restzeit), „Aktiv · noch N Tage“ im Shop, die Zeile „Credit-Booster +X“ im Ergebnis.
- **Bündel** `bundle` „Werbefrei + Starterpaket“ (5,99 €, einmalig):
  - wirkt wie beide Käufe einzeln, jeder höchstens einmal,
  - erscheint nur, solange man keins von beiden besitzt,
  - Wiederherstellen und der Abgleich beim Start (`storeOwnsMore`) kennen es.
- **Echtgeld-Skins** `skinghost` „Neon-Geist“ (0,99 €) und `skinsolar` „Sonnensturm“ (1,99 €; 2.0.4: 4,99 € und 9,99 €, nur in der App, §29):
  - rein optisch (bis 2.0.4; 2.1: getragen +20 % Schaden und +20 % HP, beide 9,99 €, §31): Skins mit `source: 'product'`, `product: <id>`, je mit eigener Spur, Aura und Funken,
  - kaufbar im Reiter PREMIUM und direkt im Reiter SKINS (Preis aus dem Store),
  - nach dem Kauf sofort angelegt; Wiederherstellen gibt den Skin zurück.
- **Kernboost bei Stufe 25 gedeckelt** (Entscheidung vom 02.12.2026, vorher 100):
  - höchstens +50 % Grundschaden (+0,50 auf den Multiplikator: auf einem vollen Shop ×1,30 → ×1,80, mit Energiezelle 5 rund +28 %); ein langes Ziel (≈ 4,3 Mio. Credits), aber keine unbegrenzte Stärke zu kaufen,
  - ehrliche Anzeige (03.12.2026): Text „+2 % Grundschaden je Stufe“, die Zeile zeigt „Stufe n/25“ und den echten Multiplikator jetzt → nächste Stufe,
  - ein Spielstand mit mehr Stufen behält 25 und bekommt den Preis der übrigen Stufen einmal als Credits zurück (`normalizeProfile`),
  - die bewusste Ausnahme von der Regel „keine Obergrenze aus 1.1.2 senken“ (`tests/saves.test.mjs`).
- **Rangliste:** Unter den Reitern steht, was verglichen wird. Bei der Allzeit-Liste ist es „Mit deinen Upgrades, Runnern und Waffen“, bei der Daily „Fair: gleiche Welt für alle, ohne Shop-Boni“.
- **Sprachen Deutsch und Englisch** (Wunsch vom 02.12.2026):
  - **Sprache wählen:** `src/core/i18n.js` legt die Sprache pro Seitenaufruf fest. Gilt die Wahl im Profil (`settings.lang`: `'de'` | `'en'`; `'auto'` = Gerätesprache: deutsches Gerät Deutsch, jedes andere Englisch). Auf Testservern erzwingt `?lang=de|en` die Sprache. Unter Node ist es Deutsch, außer mit `VR_LANG=en`.
  - **Umstellen:** Die Einstellung „Sprache · Language“ steht nur im Menü. Ein Wechsel speichert und lädt die Seite neu, damit alle Texte, auch die beim Laden gebauten (`config.js`), sofort stimmen.
  - **Texte:** Jeder Anzeigetext läuft durch `t(deutsch, …args)`. Das englische Wörterbuch `src/i18n/en.js` (Teile `en-config`, `en-core`, `en-meta`, `en-screens-a`, `en-screens-b`) ist nach dem deutschen Text verschlüsselt; `{0}`, `{1}` … füllt `t()`, andere Platzhalter wie `{n}` bleiben. Fehlt eine Übersetzung, erscheint Deutsch.
  - **Zahlen:** `NUM` gibt Tausender- und Dezimaltrenner sowie das Prozentzeichen vor. Die Formatierer `fmtInt`, `fmtDec`, `fmtNum`, `fmtPct` und die Stufen-Summen in `upgrades.js` folgen ihm.
  - **Prüfung:** `tools/i18n-scan.mjs` findet Texte ohne `t()` und fehlende Übersetzungen. `tests/i18n.test.mjs`:
    - jedes Wörterbuch vollständig, Platzhalter gleich, kein Deutsch im Englischen,
    - kein deutscher Text ohne `t()`,
    - die Meta-Ebene in Englisch ohne deutsches Wort,
    - die Zahlen in Englisch.
  - **Store:** `store/eintrag-en.md` enthält Kurzbeschreibung, Beschreibung, Neuigkeiten und die Produkttexte auf Englisch. Englische Bilder erzeugt `node tools/store-shots.mjs --lang en`; die deutschen Bilder sind fest auf Deutsch.
  - **Rechtliches:** Die Datenschutzerklärung gibt es zusätzlich auf Englisch (`privacy.html`, Übersetzung von `datenschutz.html`; die deutsche Fassung ist maßgeblich und verlinkt die englische). Die englischen Einstellungen öffnen sie über `CONFIG.legal.privacyUrlEn`. Das Impressum bleibt deutsch („Legal notice (German)“). Ändert sich `datenschutz.html`, muss `privacy.html` mitziehen.
- **Kein „Testkauf“ in der App:** Die Hinweise „Demo-Version: Testkauf – es wird nichts berechnet“ in Shop und Angebot standen seit 1.x auch in der Play-App. Jetzt erscheinen sie nur in der Web-Demo (`opts.demo = !NATIVE_APP`). Die App sagt stattdessen „Preise inkl. MwSt. · bezahlt wird über Google Play“ (auf Englisch ohne MwSt. und Euro: „Prices as shown by Google Play“ – außerhalb der EU enthalten Play-Preise die Steuer nicht; 2.0-Audit). Ebenso das Wiederbelebungsangebot (2.0-Prüfung): „Freiwilliges Werbevideo (Demo)“ nur in der Web-Demo, in der App mit echter AdMob-Werbung „Freiwilliges Werbevideo“ (`ui.showRevive({ …, demo })`).
- **Rangliste, Feinschliff:** Die Reiter ALLZEIT und DAILY HEUTE sind zentriert. Die Unterzeile eines Eintrags gibt dem Leuchtpunkt der Runner-Farbe Platz, sodass sein Schein links nicht mehr abgeschnitten wird.
- **Icon** (`tools/make-icons.mjs`, `makeShade3` Stil 'C'):
  - Das Spielschiff ist in den Portal-Ring einbeschrieben. Der Umkreismittelpunkt der drei Spitzen liegt im Ringmittelpunkt, der Radius ist der Ring-Innenrand.
  - Es fliegt 30° nach rechts geneigt.
  - Der Ring ist konisch (Cyan, Violett, Magenta), dahinter liegen Sterne und der Gitterboden.
  - Entstanden ist das Icon aus drei Entwürfen; Stil 'B' war die aufrechte Variante.
- **Store-Bilder** (`tools/store-shots.mjs`, Szenen `tools/store-scenes.js`):
  - Format: 1440 × 2880 (360 × 720 bei DPR 4, das 2:1-Maximum von Google Play), JPEG Qualität 95.
  - Grundlage ist das echte Spiel mit dem späten 1.1.2-Spielstand. Der Bot spielt mit natürlichem Build, und das Bild entsteht erst, wenn kein Banner offen ist und der Boss mittig über dem Runner steht.
  - Motive: jede Zone einmal mit eigenem Boss und Skin, dazu Rangliste (lokaler Testserver mit Beispielspielern) und Sammelbuch. Shop, Pass und Angebote zeigt kein Bild.
  - Rangliste und Sammelbuch liegen auf dem Standard-Hintergrund (NEON-DISTRIKT), nicht auf dem Regen.
  - Für die Rangliste meldet sich der Spielstand am lokalen Testserver an (`tools/lb-dev-server.mjs 8787 --seed 120`, 60 verschiedene Beispielnamen) und lädt einen Run hoch, der die Plausibilitätsprüfung besteht.
  - Die Feature-Grafik (`store/feature.html`) verbindet Icon, Logo und 2.0-Hinweis mit einer eigenen ION-STURM-Szene (`store/feature-scene.jpg`, `storeScenes.feature`): anderer Seed und Skin als Bild 1, ohne HUD, ohne Schadenszahlen und ohne VOID STORM des Bots. Die Zahlen unterdrückt nur diese Aufnahme, indem sie die `hit`-Events verwirft; das Spiel bleibt unverändert.
  - `--only 4,5,feature` nimmt nur einzelne Bilder neu auf.

## 29. 2.0.4 – Skin-Preise und Kernboost für spätere Updates

**Preise** (Entscheidung vom 04.12.2026): Die Credit-Pakete bleiben wie in 2.0 (`credits5k` 1,99 € · `credits15k`
4,99 € · `credits35k` 9,99 €, §28), Starterpaket und Bündel bringen weiter 10.000 Credits. Nur die exklusiven
Skins kosten mehr. Die Reihenfolge in `CONFIG.products` ist die Reihenfolge im Reiter PREMIUM.

| Produkt (Play-ID) | Preis | vorher |
|---|---|---|
| `skinghost` Neon-Geist | 4,99 € | 0,99 € |
| `skinsolar` Sonnensturm | 9,99 € | 1,99 € |

- **Am selben Tag zurückgenommen**, vor jedem Build und jedem Schritt in der Play Console (Commit `5f8d6f7`): eine
  Preisleiter mit 25.000 / 75.000 / 200.000 Credits unter neuen Play-IDs (`credits25k`, `credits75k`,
  `credits200k`), das Starterpaket mit 50.000, die Skins für 9,99 € / 19,99 € und `retired` für die 2.0-Pakete.
  - **Warum:** Die Leiter beruhte auf der Annahme „Ein Run bringt schon über 4.000 Credits“. Früh schafft das nur
    der erste Run, und fast alles davon ist einmalig. Nachgerechnet mit dem echten Spielcode (Bot mit 0,2 s
    Reaktionszeit, neues Profil, Zone 1, Heat 0, 8 Seeds): Ein erster Run mit Sieg über OVERSEER endet bei
    ≈ 5.300 Credits. Davon kommen 3.750 aus zehn Erfolgen (u. a. „Overseer offline“ 500, ×500-Combo 800; Werte von 2.0.3, seit
    2.0.4 zusammen 1.650, §30), 790 aus
    den Tagesmissionen und 100 aus dem Login-Bonus; der Run selbst behält 650–800, weitere frühe Runs in Zone 1
    60–800. Spät ist es anders (verkettete Runs, gemessen am 04.12.2026): Ein Run im ION-STURM behält ab Heat 3
    über 4.000 Credits (Heat 10: ≈ 13.900), ein geübter Spieler verdient ab dem fünften Tag 50.000–63.000 am Tag.
    Für 9,99 € hätte es 200.000 Credits gegeben, 43 % aller Upgrades (470.460) – das 200.000er-Paket, das am
    02.12. schon gestrichen war (§28).
  - **Was davon bleibt:** nichts im Spiel. Die drei IDs waren nie in der Play Console und nie in einem Build, also
    durften sie wieder aus `CONFIG.products` heraus. Mit ihnen ging `retired` (ein Verbrauchsprodukt zurückziehen:
    Eintrag behalten, nie mehr verkaufen, offene Käufe weiter gutschreiben und verbrauchen; nur für
    Verbrauchsprodukte, ein Einmalprodukt verschwände bei Besitzern aus PREMIUM); die geprüfte Umsetzung samt
    Tests steht in `5f8d6f7`, der aktuelle Code kennt `retired` nicht. `native/purchases-play.js` ist wieder die Datei von 2.0.3, und
    `meta/views.js` (PREMIUM, `productBlock`) verkauft wieder alles aus `CONFIG.products`.
- **Exklusive Skins nur in der App** (`appOnly: true`): Die kostenlose Kauf-Simulation der Web-Demo würde sie
  verschenken. `services/purchases.js` antwortet `app-only`. `main.js openShop` gibt sie mit den Paketen als
  `opts.appOnly` an den Shop. Dort zeigen SKINS (`skinRow`, 5. Parameter) und PREMIUM „Nur in der Android-App“ ohne
  Kaufknopf. Wer einen Skin in der Demo früher gekauft hat, behält ihn: Er ist weiter anlegbar und wiederherstellbar.
  Die Meldung bei einem abgelehnten Kauf heißt jetzt für Skins „Exklusive Skins gibt es nur in der Android-App.“
  (`purchaseNote`).
- **Play Console** (nur mit deinem OK, siehe `QA-BERICHT-2.0.md`): nur die Preise von `skinghost` (4,99 €) und
  `skinsolar` (9,99 €) ändern. Die App zeigt immer den Preis von Google Play, also zeigt auch 2.0.3 die neuen
  Preise, sobald sie dort stehen. Pakete, Starterpaket und Bündel bleiben samt ihren Texten, wie sie sind.
- **Tests:** `tests/price-ladder.test.mjs` (die 2.0-Pakete in der Reihenfolge von 2.0.3, keine zurückgenommene ID,
  kein `retired`, Starterpaket und Bündel mit 10.000, Skin-Preise, PREMIUM, `appOnly` im Shop und in `main.js`,
  Kaufmeldung des Starterpakets) und ein 2.0.4-Test in `services.test.mjs` (exklusive Skins in der Web-Demo). Die
  Kauf-Tests kaufen wieder die 2.0-Pakete wie in 2.0.3. Aus der Prüfung der Rücknahme: `purchases-play.test.mjs`
  prüft, dass die App Google Play nach jedem Produkt fragt und jedes mit dem Preis von Play zeigt;
  `kernboost.test.mjs`, dass auch der Debug-Befehl „alle Upgrades auf Max“ die Freischaltung schreibt; der
  englische Eintrag „0,99 €“ (Preis von Neon-Geist bis 2.0.3) ist gestrichen.
- **Aus der Prüfung vor dem Commit:** Die Kaufmeldung des Starterpakets nennt seine Credits, nicht nur den Skin
  (`main.js purchaseFeedback`, Test in `price-ladder.test.mjs`). Die Skin-Effekte auf Chips, Shop-Swatches und
  Skin-Zeilen ruhen im Akku-Leerlauf (§15.6; `skins.test.mjs` prüft jede Endlos-Animation davon). Starter-Chroms
  Flanke blendet an der Lichtachse aus, statt mit 30 % die Seite zu wechseln (`renderer.js chromeFlankAlpha`).

**Kernboost bleibt offen, auch wenn neue Upgrades kommen** (Frage vom 04.12.2026):
- **Regel:** Einmal freigeschaltet, immer freigeschaltet. Neue Spieler brauchen weiter alle Upgrades auf Max
  (Entscheidung vom 02.12.2026). Die gesperrte Karte sagt es: „Einmal freigeschaltet, immer freigeschaltet – auch
  wenn neue Upgrades kommen.“
- **Die Lücke vor 2.0.4:** `profile.overclockOpen` schrieb erst das nächste Laden. Wer im selben Spiel den Shop
  vollmachte, Kernboost kaufte und dann ein Update mit einem neuen Upgrade bekam, hatte ihn wieder gesperrt.
- **Jetzt:**
  - `meta/shop.js`: `buyUpgrade` schreibt das Feld mit der letzten Stufe (`markOverclockOpen`), `buyOverclock`
    ebenso. Debug „Upgrades maximieren“ ruft `markOverclockOpen`.
  - `normalizeProfile` setzt es auch bei gekauften Stufen (`overclock > 0`).
  - `overclockUnlocked` ist wahr bei gesetztem Feld, bei einer gekauften Stufe oder wenn alle Upgrades auf Max stehen.
    Ein 2.0.0–2.0.3-Spielstand mit Stufen, aber ohne Feld bleibt damit offen.
  - `PROFILE_VERSION` bleibt 3.
- **Checkliste für spätere Updates** (die Wächter-Tests in `tests/kernboost.test.mjs` erzwingen Punkt A):
  - **A) Neues Shop-Upgrade oder höhere Maximalstufe:**
    - nur anhängen;
    - `PROFILE_VERSION` + 1;
    - die Upgrade-Liste der Version 3 einfrieren (`UPGRADES_V3`, wie `UPGRADES_112`);
    - `MIGRATIONS[3]` setzt `overclockOpen` für jeden, der nach den alten Regeln offen war;
    - `UPGRADE_SETS` im Test ergänzen;
    - jede Gutschrift über `buyUpgrade` oder `markOverclockOpen`;
    - die ganze neue Linie kostet höchstens etwa 40.000 Credits (Empfehlung der Prüfung vom 04.12.2026);
    - die Ranglisten-Tests neu laufen lassen;
    - ein Satz in den Neuigkeiten.
  - **B) Neue Waffe:** Sie zählt nie für Kernboost. Ans Ende anhängen. Trotzdem `PROFILE_VERSION` + 1 mit leerem
    Schritt, damit ein Rückweg die gekauften Waffen behält. Die Ranglisten-Hülle neu messen.
  - **C) Spezialattacken, Runner, Skins:** zählen ebenso nie. Neue Stufensysteme (zum Beispiel Meisterschaft)
    bekommen einen eigenen Block im Profil, nie `CONFIG.shop.upgrades`.
  - **D) Kernboost selbst:** `maxLevel` nur erhöhen. Die Stufen 1–25 nie neu sperren. Ein „Kernboost II“ bekommt eine
    eigene ID.
  - **E) Spielstände zusammenführen** (falls es je eine Cloud-Sicherung gibt): `overclockOpen` mit ODER verbinden.
- **Tests:** `tests/kernboost.test.mjs` (6 Tests, davon 2 Wächter), dazu angepasste Fälle in `progression2`, `meta`
  und `shop-abilities` (Waffen und Runner zählen nie).

## 30. 2.0.4 – Schwierigkeit und Credits

**Anlass** (Rückmeldung vom 04.12.2026): „Man bekommt zu schnell zu viele Credits, und die Bosse sind nach einem Versuch
besiegt.“ Gemessen wurde mit dem echten Spiel- und Meta-Code: verkettete Karrieren über bis zu zehn Spieltage mit Bots
verschiedener Stärke (`PLAN-SCHWIERIGKEIT.md`, Skripte in `tools/balance/`).

- **Credits:** Ein geübter Spieler (0,2-s-Bot, beste Karten) hat nach dem ersten Run ≈ 5.000 Credits, 3.750 davon aus
  zehn einmaligen Erfolgen. Tag 1 mit 4 Runs bringt ihm 14.000–22.000. Danach kommt das meiste aus ION-STURM bei hoher
  Heat (bis ≈ 13.900 je Run), und der ganze Shop ist nach 39–43 Runs bezahlt.
- **Bosse:** SANDWURM, VOID-HERZ und TEMPEST fielen im ersten Versuch 47 von 48 Mal (Bot und 0,2-s-Bot). Dafür gibt es
  zwei Gründe:
  - Der Einmal-Schub aus Run 1 kauft ≈ 20 Upgrade-Stufen.
  - Die Spezialattacken wuchsen mit der HP der Horde (`director.hpMul` × `mods.hp`), die Bosse nur mit Zone und Heat.
    Ein VOID STORM nahm TEMPEST 12–23 % seiner HP. Mit vollem Shop bei Heat 10 fiel er in ≈ 27 s.
- **OVERSEER** (Zone 1) ist für mittlere Spieler schon eine Hürde (≈ 19 % im ersten Versuch). Seine HP bleibt.

**Änderungen:** Keine Id, keine Liste, keine Maximalstufe und kein Preis ändert sich. Erhaltene Belohnungen bleiben.
- **Attacken treffen Bosse mit festem Maß** (`abilities.js` `bossScale`, `CONFIG.abilities.bossDirector: 4`):
  - Gegen Bosse zählt `director.hpMul` höchstens 4; er steht bei 5:00 bei ≈ 8 und bei 6:00 bei ≈ 15.
  - Zone und Heat zählen wie die eigene HP des Bosses (`mods.bossHp`, Mini-Bosse `mods.miniHp`, statt `mods.hp`).
  - Ein Treffer nimmt so in jeder Zone und bei jeder Heat denselben Anteil eines Bosses (bei gleicher Grund-HP):
    ≈ 0,85 % je NOVA, ≈ 3,7 % je STORM (Stufe 1, ohne Schadensboni).
  - Die Regel gilt für alle vier Treffer-Wege: NOVA, DASH, STORM und die Meisterstufen (`masterWave`).
  - Gegen die Horde bleibt alles wie vorher.
  - Auch gekaufte Stufen treffen Bosse schwächer. Im Bot-Test braucht TEMPEST mit allen Attacken auf Stufe 5 ≈ 32
    statt ≈ 10 s.
  - `bossDirector: 0` schaltet die Regel ab. In der Daily gilt sie nicht (siehe unten).
- **Zonen-Bosse 2–4 halten 35 % mehr aus** (`zones[].bossHpMul` 1,2 → 1,62, 1,45 → 1,96, 1,55 → 2,09):
  - JÄGER und PHALANX behalten ihre HP. SYNTH-WÜSTE und VOID-KERN bekommen dafür `miniHpMul` 1,2 / 1,45 (den alten
    `bossHpMul`); ION-STURM hatte ihn schon (1,2).
  - Erhöht wurde `bossHpMul` und nicht `bosses.*.hp`: Die Attacken wachsen gegen Bosse mit `bossHpMul` mit, nur die
    Waffen brauchen länger. So wurde es gemessen.
  - In der Daily bleibt die HP von 2.0.3 (`zones[].dailyBossHpMul`, siehe unten).
- **Einmalige Erfolge etwa halbiert** (`achievements[].reward.credits`):
  - Die zehn Erfolge eines ersten Runs zahlen 1.650 statt 3.750 Credits, die acht der ersten Tage 6.250 statt 11.900.
  - Alle 40 zusammen zahlen 41.400 statt 49.150.
  - Ids, Ziele und Skins bleiben.
  - Unverändert bleiben auch die Credits aus den Runs selbst, Missionen, Login, Mining, Daily und Pakete.
- **ERFOLGE zeigt bei erhaltenen Erfolgen keinen Betrag mehr** (`achievementsView`), nur den Skin, den der Erfolg gab.
  Wer ihn in 2.0.3 bekam, bekam den alten Betrag; die Liste zeigte sonst den halbierten. Offene Erfolge zeigen, was sie
  zahlen werden. Der Ergebnis-Bildschirm nach dem Run zeigt neu erhaltene Erfolge weiter mit Betrag.

**Gemessen** (Sim-Tests, alter gegen neuer Stand):
- **TEMPEST** (voller Shop, Heat 10, Attacken Stufe 1, der Bot feuert, die 10 Seeds des Tests): Median 26,8 s → 65,4 s,
  weiter 10/10 Siege. Über 40 Seeds: 35/40 Siege in 61 s (2.0.3: 40/40 in 26,5 s). Nach dem Sieg stirbt gut jeder
  Zweite vor dem goldenen Portal (57 %, 2.0.3: 15 %), denn die Horde wächst während des längeren Kampfs. Mit allen
  Attacken auf Stufe 5: ≈ 10 → ≈ 32 s.
- **Zonen-Bosse ohne Attacken** (Bot, mittleres Profil, Heat 0, die 36 Seeds des Zonen-Tests): 28/34, 23/35 und 20/30 →
  25/34, 18/35 und 13/30 Siege. Über 504 Seeds gewinnt der Bot gegen TEMPEST 39 % der Begegnungen (2.0.3: 58 %), mit
  allen drei Attacken ≈ 85 %.
- **Zone 1:** unverändert.
- **Erster Run** (frisches Profil, Zone 1, 32 Seeds): mit OVERSEER-Sieg 5.343 → 3.243 Credits, ohne 2.447 → 1.397.
- **Karrieren** (16–48 Profile, je 4 Runs am Tag; „Profi“: 0,2-s-Bot mit den besten Karten, „Mittel“: die Hälfte der
  Karten zufällig):
  - Tag 1: Profi 13.953 → 7.746 Credits (48 Profile; mit OVERSEER-Sieg in Run 1 8.929), Mittel 9.425 → 4.526.
  - Ersten Versuch gegen die Bosse 2–4 gewonnen: Profi 92 → 79 % (40 Profile), Mittel 78 → 26 %.
  - Alle vier Bosse besiegt: Profi weiter im Median in Run 5, Mittel in Run 11 statt 6. Für OVERSEER braucht der
    Mittel jetzt 4 statt 2 Runs, weil Run 1 weniger Credits für Upgrades bringt.
  - Späte Tage (12 Profile × 10 Tage, ION-STURM): Profi 54.100 → 39.100 Credits am Tag, Mittel 44.000 → 20.600. Den
    ganzen Shop haben bis Tag 10 65 statt 94 % (Profi) bzw. 32 statt 73 % (Mittel) bezahlt.
- Mehr Boss-HP (×1,5 statt ×1,35) senkt die Erstversuchs-Quote des Profis im Bot-Test nur wenig (79 → 72,5 %); vor
  allem dauert der Kampf länger, denn Bots weichen perfekt aus. Ob ein Mensch dann öfter verliert, zeigt nur der
  Handy-Test.
- Einzelheiten und Befehle: `PLAN-SCHWIERIGKEIT.md`.

**Server und Daily:**
- Kein server-gekoppelter Schlüssel ist geändert (`daily.*`, `bosses.zoneAt/miniFirstAt/miniEvery`, `portal.*`,
  `heat.max/spawnRate`). Die Rangliste prüft nur Zeiten, Raten und Punkte pro Zeit; L4 bleibt grün. Kein Deploy.
- **Die Daily bleibt wie in 2.0.3.** 2.0.1–2.0.3 tragen weiter auf dieselben Daily-Bretter ein (`MIN_VERSION` 2.0.1 in
  `backend/wrangler.toml`), und die Daily verspricht allen dieselbe Welt. Darum gibt `bossScale` in der Daily 1 zurück,
  und `heatMods` nimmt dort `zones[].dailyBossHpMul` (1,2 / 1,45 / 1,55, die Werte von 2.0.3). Geprüft: 15 Daily-Runs
  (5 Tage × 3 Bot-Stärken, mit Attacken) liefern Feld für Feld dieselbe Run-Zusammenfassung wie mit `54cb763`.
- `dailyBossHpMul` ist versionsgekoppelt wie die `daily.*`-Schlüssel. Soll die Daily härter werden: beide Regeln
  ändern und `MIN_VERSION` auf die neue Version setzen; Reihenfolge laut `backend/README.md`, nur mit OK des Nutzers.
- App und Web-Demo müssen darum nicht am selben Tag erscheinen.

**Reserve** (erst nach dem Handy-Test, je einzeln; Werte in `PLAN-SCHWIERIGKEIT.md`):
- R1: Heat beißt mehr
- R2: Heat zahlt weniger
- R3: `bossDirector` 2,5
- R4: OVERSEER-HP ×1,6
- R5: Boss-Angriffe

**Tests:** Jeder neue Test scheitert am Stand von 2.0.3.
- `tests/balance-2.0.4.test.mjs`: Erfolge, die Boss-HP je Zone, die Daily mit den Regeln von 2.0.3 und die
  ERFOLGE-Anzeige.
- `tests/abilities.test.mjs`: „2.0.4: abilities hit bosses on a fixed scale …“, „2.0.4: every ability path hits
  bosses on the fixed scale …“ (Stufe 5 mit Nachbeben, Phantomschlag und Kollaps) und „2.0.4: bossDirector 0 turns the
  boss rule off …“. Per Mutation geprüft: Fehlt `bossScale` an einer der vier Treffer-Stellen oder die Bedingung für den
  Ausschalter, scheitert ein Test. Der Ausschalter-Test läuft auch am alten Stand grün, denn dort gab es die Regel nicht.
- `tests/sim.test.mjs`: das Gate „balance 2.0.4: TEMPEST …“ (Bot mit Attacken, Median 45–120 s; ohne die Regel
  ≈ 36 s). `runJob` reicht dafür `input.ab` weiter. Das Zonen-Gate (Bot ohne Attacken) verlangt in ION-STURM 15 statt
  35 % Siege: Mit 35 % fiel jeder dritte neu gewürfelte Satz von 36 Seeds durch, mit 15 % sind es ≈ 0,3 %. „stage 3
  daily …“ erwartet in der Daily jetzt die Boss-HP von 2.0.3 (`dailyBossHpMul`), sonst die Werte eines normalen Runs bei
  Heat 0.
- `tests/rewards.test.mjs`: `extract1` zahlt 100.

**Messen:** `tools/balance/` (`career.mjs`, `boss-rate.mjs`, `first-run.mjs`, `lib.mjs`; die Nutzung steht in den
Kopfzeilen). `VR_REPO` wählt einen anderen Stand, zum Beispiel aus `git archive <commit> src`. Die 2.0.4-Hebel sind im
Spiel: Gemessen wird mit `base`.

## 31. 2.1 – Profil-Version 4, Meisterschaft (Kern), Zonen-Schritt und Heat-Deckel

**Stand 04.12.2026:** in Arbeit, nichts veröffentlicht. Plan und Entscheidungen des Nutzers: `PLAN-2.1.md`. Gebaut sind
bisher die Basis (Profil-Schritt, Kern der Meisterschaft, Farben der Runner), die Schwierigkeit je Zone, die Credits
(Entscheidung „A und B“) und die Skin-Preise und Skin-Boni. Offen sind die Anzeige der Meisterschaft, die
Wochen-Herausforderung und die Erinnerungen.

**Profil-Version 4** (`src/meta/profile.js`):
- Der Schritt 3 → 4 benennt keine Id um und kürzt keine Liste. Neu sind die Blöcke `mastery` (rohe XP je Runner und
  Waffe) und `weekly` (Wochen-Herausforderung); beide kommen aus der Normalisierung.
- Der Schritt selbst setzt nur den Startwert der Meisterschaft für Spielstände von vor 2.1 (`seedMastery`,
  `CONFIG.mastery.seed`): Waffen aus dem Sammelbuch 100 XP, entwickelte 400 XP, eigene Runner 100 XP, sobald ein Run
  gespielt wurde. Er läuft einmal; vorhandene XP senkt er nie.
- Die Versionsnummer schützt den Rückweg: 2.0.x (Version 3) und ein alter Tab der Web-Demo lassen beide Blöcke eines
  Version-4-Spielstands unangetastet. Ohne den Schritt würfen sie sie weg; bei der Rückkehr zu 2.1 begänne die
  Meisterschaft neu, und die Wochen-Stufe würde ein zweites Mal bezahlt.
- 2.1 bringt kein Shop-Upgrade. Kernboost bleibt darum unberührt (§29 A); `tests/kernboost.test.mjs` führt Version 4 mit
  derselben Upgrade-Liste.

**Meisterschaft, Kern** (`src/meta/mastery.js`, `CONFIG.mastery`):
- Stufen 1–10 je Runner und Waffe aus roher XP. Die Tabelle wird nur angehängt, Schwellen steigen nie.
- Ein Run bringt die XP der Pass-Formel (`runPassXp`). Jede Waffe, die man am Ende hält, bekommt Run-XP × (Stufe im Run,
  +1 wenn entwickelt) ÷ `weaponShare` (6).
- Gebucht wird einmal je Run in `applyRunResult`, direkt nach dem Sammelbuch. Daily-Runs zählen; CREDITS VERDOPPELN und
  der Booster geben keine XP.
- Nur kosmetisch: Weder die Simulation noch der Shop noch Kernboost lesen den Block (§29 C).

**Farben der Runner** (`CONFIG.characters`): NOVA ist grün wie ihr Drohnen-Orbit, KRAIT rosa wie seine Schockwelle
(Korrektur des Nutzers vom 04.12.2026). Jeder Runner trägt damit die Farbe seiner Startwaffe.

**Schwierigkeit je Zone.** Anlass: Beim Test aller Zonen war 2.0.4 dem Nutzer viel zu leicht. Die erste DEV-APK
(Schritt +20 / 40 / 60 %, Credits ×1,3 / 1,6 / 2,0) war ihm zu schwer; außerdem ließ sich Zone 1 als Credit-Farm
spielen und Heat schon dort voll machen. Gebaut ist darum (Entscheidung vom 04.12.2026, 17:10 Uhr):
- **Zonen-Schritt** (`CONFIG.zoneStep`, angewendet in `heatMods`, `src/game/world.js`): Für die Zone mit Index i halten
  Horde und Mini-Bosse `1 + hp × i` mal so viel aus und alles trifft `1 + damage × i` mal so hart; `hp: 0.1`,
  `damage: 0.05`.
  - Horde ×1 / 1,54 / 2,4 / 3,38, Mini-Bosse ×1 / 1,32 / 1,74 / 1,56, Schaden ×1 / 1,155 / 1,32 / 1,4375.
  - Zonen-Bosse: `bossHpMul + dailyBossHpMul × hp × i`, also OVERSEER 26.000, SANDWURM 52.200, VOID-HERZ 60.682,5,
    TEMPEST 66.495.
  - Die Werte in `CONFIG.zones` bleiben die von 2.0.4; was ein Run spielt, steht in `world.mods`. Ein Schritt von 0
    schaltet die Regel ab. XP je Zone bleibt.
- **Heat-Deckel je Zone** (`CONFIG.zones[i].heatMax` = 3 / 5 / 7 / 10):
  - Ein Run spielt mit `min(Profil-Heat, Deckel)`. `createWorld` klemmt, `world.heat` ist das gespielte Heat; Ergebnis,
    HUD und Ranglisten-Eintrag tragen es.
  - `progression.nextHeat(heat, outcome, daily, zoneIndex)`: Eine Extraktion hebt Heat nur bis zum Deckel der Zone,
    ein Tod senkt es wie bisher. Liegt das Profil-Heat über dem Deckel, bleibt es stehen, bei Extraktion und Tod.
  - Kein Spielstand wird geändert: Ein Profil mit Heat 10 behält es und spielt in Zone 1 mit Heat 3.
  - Bremst der Deckel eine Extraktion, sagt das Ergebnis, wo es mehr Heat gibt (`heatCapText`, Notiz `kind: 'info'`).
  - Helfer: `shop.zoneHeatMax(zoneIndex)` (dort, um einen Import-Kreis zwischen `progression` und `missions` zu
    vermeiden), `progression.runHeat`, `game/world.js` `zoneHeatMax`. Simulation und Meta spiegeln sich;
    `tests/heat-cap.test.mjs` vergleicht beide für jede Zone und jedes Heat.
  - Die Mission „Extrahiere bei Heat n“ wird nur so weit gezogen, wie die offenen Zonen tragen (`missions.reachHeat`).
  - Die Erfolge bleiben: Heat 6 braucht jetzt Zone 3, Heat 10 Zone 4.
- **Credits:** `creditMul` wieder 1 / 1,5 / 2,2 / 3,0 (wie 2.0.4, gleich `dailyCreditMul`), `heat.credits` 0,10 statt
  0,25 (zuerst 0,15; 0,10 seit der Entscheidung „A und B“, siehe unten). Der höchste Faktor je Zone (Zone × Heat am
  Deckel) ist ×1,3 / 2,25 / 3,74 / 6; in 2.0.4 waren es ×3,5 / 5,25 / 7,7 / 10,5.
- **Anzeige:** Das Menü zeigt das Heat des nächsten Runs („HEAT 3 · statt 8“, „HEAT 3 · Limit“), die Zonen-Kacheln den
  Deckel („bis 3“). Das Portal sagt am Deckel, dass Heat nicht weiter steigt (`menuModel.runHeat / heatCap /
  heatCapText`, `portalModel.capText`).
- **Die Daily bleibt die Welt von 2.0.4:** kein Zonen-Schritt, Heat 0, `dailyBossHpMul`, `dailyCreditMul`. Ältere
  Versionen tragen auf dieselben Bretter ein, `MIN_VERSION` bleibt 2.0.1. `tests/balance-2.1.test.mjs` spielt dafür einen
  aufgezeichneten 2.0.4-Run je Zone nach (`tests/fixtures/daily-golden-2.0.4.json`, `tools/make-daily-golden.mjs`).
- **Rangliste:** Eingetragen wird das gespielte Heat. Der Server nimmt 0 bis `heat.max` an, es braucht keinen Deploy.
  Geräte mit 2.0.4 können weiter Zone-1-Runs mit Heat 10 auf die normalen Bretter schicken, bis `MIN_VERSION` steigt
  (Entscheidung des Nutzers beim Release).

**Belohnungen wachsen mit der Zone** (Entscheidung „A und B“ des Nutzers vom 04.12.2026, abends; `PLAN-2.1.md` §4).
Anlass: Späte Runs brachten etwa siebenmal so viel wie alle täglichen Belohnungen zusammen.
- **A:** `CONFIG.zones[i].rewardMul` = 1 / 1,5 / 2,2 / 3,0. `shop.zoneRewardMul(profile)` ist der Faktor der höchsten
  offenen Zone (nie unter 1), `shop.zoneReward(profile, credits)` der Betrag damit, in 10er-Schritten und nie unter dem
  Grundbetrag.
  - Er gilt für die Credits von Tagesbonus (`login.loginReward(index, profile)`), Missionen (`missions.viewOf`,
    `applyRunToMissions`) und Daily-Belohnung (`daily.recordDaily`, `views.dailyReward`).
  - Pass-XP, Mining, Pass-Stufen und Erfolge bleiben unverändert.
  - `applyRunResult` öffnet eine Zone, bevor Missionen und Daily gebucht werden: Der Run, der die Zone öffnet, wird
    schon mit dem neuen Faktor bezahlt.
  - Eine erledigte Mission merkt sich ihren Betrag (`paid`, in `normMissions` nur an erledigten Einträgen) und zeigt
    ihn weiter. Vor 2.1 erledigte Missionen zeigen den Tabellenwert.
- **B:** `CONFIG.heat.credits` 0,10. Heat am Deckel zahlt ×1,3 / 1,5 / 1,7 / 2,0.
- Die Daily selbst (Punkte, Welt, `dailyCreditMul`) bleibt unberührt; nur ihre Belohnung in Credits wächst.

**Skins: Preise und Boni** (Vorgabe des Nutzers vom 04.12.2026, abends):
- **Preise für Credits:** Abendrot, Matrix, Polarlicht, Kobalt je 5.000; Hochspannung und Herzschlag je 10.000; Glutkern
  20.000; Prismenbruch und Hologramm je 35.000. Alle neun zusammen 130.000 (2.0.4: 663.000). Niemand bekommt etwas
  erstattet, auch nicht, wer in 2.0.4 teurer gekauft hat (Entscheidung des Nutzers vom 04.12.2026, `PLAN-2.1.md` §8,
  Entscheidung 13).
- **Boni** (`CONFIG.cosmetics.skins[id].bonus`, Anteile am Endwert): Prismenbruch, Hologramm und der Erfolgs-Skin
  Weltenbrecher `{ damage: 0.1 }`, Neon-Geist und Sonnensturm `{ damage: 0.2, maxHp: 0.2 }`. `skinghost` kostet im Spieltext 9,99 € wie `skinsolar`;
  den Preis in der Play Console setzt der Nutzer, und erst mit dem Release von 2.1.
- **2.2 (Entscheidung des Nutzers vom 09.12.2026):** Vier Erfolgs-Skins, die viel Aufwand kosten, geben getragen einen
  eigenen Bonus, nie in der Daily und nie in der Woche: Veteran (50 Extraktionen) `{ maxHp: 0.1 }`, Sturmreiter
  (TEMPEST) `{ cooldown: 0.1 }`, Sturmläufer (8 Minuten im Ion-Sturm) `{ moveSpeed: 0.1 }`, Signalfeuer (der Skin der
  Woche, §38) `{ damage: 0.05, maxHp: 0.05 }`. Störsignal (500 Funken) bleibt ohne, der Erfolg kommt nebenbei. Keiner
  wiegt mehr als Weltenbrecher; in der Anzeige rücken sie zu den Bonus-Skins ans Ende (`tests/skin-bonus.test.mjs`,
  `tests/skins.test.mjs`). Die Werte hat Claude festgelegt („nach deinem ermässen“).
- **Weg des Bonus:**
  - `cosmetics.skinBonus(id)` prüft den Eintrag: nur `damage` und `maxHp`, nur Werte über 0, höchstens +100 %.
  - `cosmetics.wornSkinBonus(profile)` nimmt den getragenen Skin, also den gewählten, den das Profil auch besitzt. Es
    zählt immer nur dieser eine.
  - `shop.computeMetaBonuses(profile)` gibt dann zusätzlich `mul: { damage: 1.2, maxHp: 1.2 }` zurück. Ohne Bonus fehlt
    das Feld, die MetaBonuses sind dann die von 2.0.4.
  - `game/stats.js` `recomputeStats` multipliziert nach `(Basis + ADD) × (1 + PCT)` und vor den Grenzen aus
    `CONFIG.stats`. Der Bonus ist damit ein echter Faktor: +20 % sind 20 % mehr, auch mit allen Upgrades und Kernboost.
    Fremde Schlüssel und ungültige Faktoren ändern nichts.
  - Die Option `skin` von `createWorld` bleibt reines Aussehen.
- **Die Daily kennt keinen Bonus:** `createWorld` verwirft dort alle MetaBonuses. Ein Schnappschuss behält `meta.mul`,
  ein fortgesetzter Run also seinen Bonus.
- **Anzeige:** `skinsView` liefert `bonus` und `bonusText` („+10 % Schaden“, „+20 % Schaden · +20 % HP“), die Skin-Karte
  zeigt die Zeile in Grün (`.vr-srow-fx.is-bonus`), die Skin-Leiste im Menü nennt den Bonus des getragenen Skins. Der
  Hinweis unter SKINS und die Produkttexte sagen nicht mehr „rein optisch“. `views.damageMulOf` rechnet den Faktor
  ein, die Zeilen Waffenkalibrierung und Kernboost zeigen also den echten Startschaden.
- **Web-Demo:** Bis 2.0.3 gab es die beiden Kauf-Skins dort als kostenlosen Testkauf. `demoBoosted`
  (`src/services/purchases.js`) zählt darum auch ein Profil, das einen Kauf-Skin mit Bonus besitzt: Es kommt nicht in
  die Online-Rangliste. In der App ist jeder Kauf echt, dort gilt die Regel nicht.
- **Rangliste:** Die Bots von `tests/ranking-bot.mjs` tragen den stärksten Bonus-Skin; der Test L4 bewertet jeden Run
  mit dem gespielten Heat. Gemessen mit 288 Bot-Runs (Maximum des Shops, je zur Hälfte mit und ohne Skin): kein
  ehrlicher Run markiert, Punkte im Schnitt +4 %, höchster Run 115 % statt 114 % der Hüllkurve (markiert ab 125 %).
  `LIMITS` und `ENVELOPE` bleiben, es braucht keinen Deploy. Der längste Bot-Run dauerte 17:50 min (ohne Skin,
  markiert ab 20:00): vor dem Release mit `tools/ranking-envelope.mjs` ganz nachmessen.

**Reihenfolge der Skins** (Wunsch des Nutzers vom 04.12.2026, abends: geordnet, die besten ganz zum Schluss; seit
2.2.1 in Abschnitten, §40):
- `cosmetics.skinOrder()` liefert jede Id aus `SKIN_IDS` genau einmal: Werkslack, die Skins für Credits nach Preis, die
  Pass-Skins Saison für Saison, die Erfolgs-Skins, Starter-Chrom, Kauf-Skins ohne Bonus; ganz am Ende die Skins mit
  Bonus, sortiert nach der Summe ihrer Anteile (der stärkste zuletzt). Bei Gleichstand gilt die Reihenfolge aus `CONFIG`
  (bis 2.2.0; die Regeln von 2.2.1 stehen in §40).
- `skinsView` listet in dieser Reihenfolge, die Skin-Leiste im Menü (`views.menuSkins`) folgt ihr damit.
- Nur Anzeige: `SKIN_IDS`, `ownedSkins` und der Spielstand bleiben in der Reihenfolge aus `CONFIG`. Die Reihenfolge
  wird bei jedem Aufruf aus `CONFIG` gelesen, nichts davon wird gespeichert.

**Querformat als Standard** (Wunsch des Nutzers vom 04.12.2026, abends; Hochformat bleibt die Option):
- `DEFAULT_SETTINGS.orientation` ist `'landscape'` (`src/meta/profile.js`, Kopie in `src/main.js`); unbekannte Werte
  werden zu Querformat. Die Einstellungen nennen Querformat zuerst.
- **Einmaliger Wechsel:** 2.0.x speichert in jedem Spielstand `'portrait'`, gewählt oder nicht. Der Merker
  `settings.landscapeDefault` sagt, dass ein Spielstand den Wechsel hinter sich hat. Fehlt er, setzt
  `normalizeProfile` die Ausrichtung einmal auf Querformat und den Merker auf `true`; danach bleibt die Wahl des
  Spielers unangetastet. Der Merker ist keine Einstellung: `setSetting` und `onSetting` lehnen ihn ab. 2.0.x behält
  ihn in einem neueren Spielstand (unbekannte Einstellungen bleiben dort erhalten).
- **Android:** `AndroidManifest.xml` startet mit `sensorLandscape`, `MainActivity.applySavedOrientation` nimmt ohne
  gespeicherte Wahl Querformat. Eine Installation von 2.0.x hat `landscape = false` gespeichert: Sie öffnet nach dem
  Update einmal im Hochformat und dreht dann, sobald das Spiel den Wechsel meldet (`VrSystem.setOrientation`).
- **Start der App:** Die nativen Plugins können vor dem Profil geladen sein. `main.js` sperrt die Ausrichtung dann
  noch nicht (`if (profile) applyOrientation()`), sonst gälte kurz der Standard: Die App eines Spielers mit der anderen
  Wahl drehte sich bei jedem Start hin und zurück. Diese Lücke gab es seit 2.0 für Querformat-Spieler; mit dem neuen
  Standard hätte sie die Hochformat-Spieler getroffen.
- **Vor dem ersten Bild:** `index.html` setzt `html.vr-landscape` in einem kleinen Skript im `<head>`, nach
  derselben Regel wie `normalizeProfile` (Hochformat nur mit `orientation: 'portrait'` und dem Merker). Sonst wäre die
  Seite bis zum Start von `main.js` eine Hochformat-Seite, und ein quer gehaltenes Handy zeigte „Bitte ins Hochformat
  drehen“. Wer die Regel ändert, ändert beide Stellen; `tests/landscape.test.mjs` vergleicht sie.
- **Tablets und Falt-Handys (Android 16):** Mit `targetSdk 36` ignoriert Android ab 600 dp kleinster Breite jede
  Sperre der Ausrichtung (Manifest und `setRequestedOrientation`), außer bei Spielen. Das Manifest nennt darum
  `android:appCategory="game"`. Ohne das zeigte ein aufrecht gehaltenes Tablet den Hinweis „Bitte ins Querformat
  drehen“. Auf einem solchen Gerät ist es nicht getestet.
- **Web:** `manifest.webmanifest` `"orientation": "landscape"`. Ein Browser-Tab kann nicht sperren; dort bleibt der
  Dreh-Hinweis mit „Hochformat verwenden“.
- Ein laufender oder fortgesetzter Run behält seinen Rahmen (`world.frame`, §28), der Wechsel gilt ab dem Ergebnis.
- Entschieden (`PLAN-2.1.md` §8, Entscheidung 15, 04.12.2026): Bestandsspieler werden einmal umgestellt. Der Schritt
  3 → 4 setzt den Merker darum **nicht**; täte er es, begännen nur neue Profile im Querformat.
- Vor dem Release: Gerätekatalog in der Play Console prüfen (die Start-Ausrichtung im Manifest ist ein Filter-Merkmal).

**Meisterschafts-Anzeige (M1, 04.12.2026):**
- `src/meta/mastery.js`: `romanNumeral`, `runnerRank`, `weaponRank`, `masteryFrame`, `masteryLevelLabel`
  („MEISTER IV“), `masteryTitle`, `masteryLadder`, `masteryGoals`. Alles wird bei jeder Anzeige aus der XP
  abgeleitet, nichts gespeichert.
- `src/meta/views.js`: `masteryModel(profile)` (`{ runners, weapons, goals }`), im `menuModel` je Runner
  `mastery` (nur eigene Runner ab Stufe 1), `masteryRunModel(reward.mastery)` für das Ergebnis. Normalisierer in
  `src/ui/models.js`: `normMastery`, `normMasteryBadge`, `normMasteryRun`.
- `src/ui/screens/mastery.js`: Fenster mit den Reitern RUNNER und WAFFEN, registriert in `ui.js`
  (`showMastery`, `hideMastery`), geöffnet von `main.js` `openMastery(runnerId?)` über das Abzeichen der
  Runner-Karte. Eine fokussierte Karte rollt nur die Liste, nie mit `scrollIntoView` (das verschiebt auch die
  Vorfahren).
- Menü: `masteryBadgeHtml` (das Abzeichen nutzt `<strong class="vr-char-mlv">`, kein `<b>`: die Namenszeile
  gestaltet jedes `<b>` als Runner-Namen), Kartenrahmen `fr-bronze` bis `fr-master`. Ergebnis: `masteryRowHtml`
  nach der Pass-Zeile; ein Run ohne XP zeigt keine Zeile.
- Die einzige Endlos-Animation (`.vr-char.fr-master::before`) ruht unter `#app.vr-idle`, unter einem deckenden
  Fenster und bei reduzierter Bewegung.
- Noch offen (M2): Waffen-Abzeichen außerhalb des Fensters, Spur-Stile, Meister-Skins.

**Gemessen** (`tools/balance/`, Nutzung in den Kopfzeilen; echte `src/game` und `src/meta`, Bots wie in §30):
- `zone-pay.mjs`: behaltene Credits pro Minute je Ausbau, Zone, Heat und Spielweise (am 3. Portal extrahieren oder für
  den Boss bleiben). Beim besten Heat der Zone, Profi-Bot: mittlerer Ausbau 196 / 228 / 263 / 207, starker 270 / 488 /
  714 / 686, voller 353 / 673 / 1.139 / 1.227. Ab mittlerem Ausbau ist Zone 1 die schlechteste Farm; ohne Ausbau zahlt
  sie am meisten. Zone 4 lohnt sich erst mit starkem Ausbau und ihrem höheren Heat.
- `income-mix.mjs`: neue Profile, 30 Tage × 4 Runs, Credits aus Runs gegen tägliche Belohnungen (Tagesbonus, Mining,
  Daily, Missionen, Gratis-Pass) und einmalige Erfolge.
  - Wie gebaut (A und B): Späte Tage bringen dem Profi ≈ 13.800 Credits aus Runs gegen ≈ 4.800 aus Belohnungen
    (≈ 2,9 : 1). Über 30 Tage sind es 468.000 Credits, 67 % aus Runs, 27 % aus Belohnungen, 6 % aus Erfolgen. Die
    Hälfte aller Upgrades ist an Tag 17–18 bezahlt, alle um Tag 30.
  - Vor der Entscheidung (`rw=1,1,1,1 hc=0.15`): ≈ 16.700 gegen ≈ 2.500 (≈ 7 : 1), zusammen 479.000.
  - Mit den Werten von 2.0.4: ≈ 32.000 gegen ≈ 2.800, alle Upgrades an Tag 18–19.
  - Die ganze Auswertung steht in `PLAN-2.1.md` §4.

**Tests:**
- `tests/heat-cap.test.mjs`: Deckel je Zone, Simulation gegen Meta für jede Zone und jedes Heat, `nextHeat`, zwölf
  Extraktionen in Zone 1 enden bei Heat 3, ein Profil über dem Deckel behält sein Heat, Texte, Heat-Mission, Menü- und
  Portal-Modell. Gegenprobe mit 30 absichtlichen Fehlern (der alte Code und naheliegende Versehen): alle gefangen.
- `tests/balance-2.1.test.mjs`: Schritt für Horde, Mini-Bosse, Zonen-Bosse und Schaden, Credits und Höchstfaktoren,
  Schritt 0, die Daily Feld für Feld und als nachgespielter 2.0.4-Run.
- `tests/economy-2.1.test.mjs`: Faktor je Zone, 10er-Schritte, Tagesbonus-Woche, Missionen (gezeigt, gezahlt, `paid`),
  Daily-Belohnung, der Run, der eine Zone öffnet, was gleich bleibt, Skin-Preise. Gegenprobe: 37 absichtliche Fehler,
  alle gefangen.
- `tests/skin-bonus.test.mjs`: welche Skins welchen Bonus haben, Preise und Produkttexte, Prüfung von `skinBonus`,
  nur getragen und nur im Besitz, echter Faktor für jeden Runner und mit vollem Shop, Neuberechnung und Schnappschuss,
  ungültige Faktoren, die Daily ohne Bonus, Shop-Karte und Menü, `demoBoosted`. Gegenprobe: 54 absichtliche Fehler,
  alle gefangen. `tests/ranking.test.mjs` (L4) prüft, dass die Bots den Skin wirklich tragen.
- `tests/skins.test.mjs`: die Reihenfolge der Anzeige (jede Id einmal, Gruppen, Preis, Bonus-Skins am Ende, Shop-Liste
  und Menü-Leiste, aus `CONFIG` gelesen). Gegenprobe: 5 absichtliche Fehler, alle gefangen.
- `tests/landscape.test.mjs`: Querformat als Standard, der einmalige Wechsel eines Spielstands von vor 2.1 und die Wahl
  danach, Android-Manifest (auch `appCategory`), `MainActivity`, Web-Manifest, `main.js`, das frühe Skript in
  `index.html` (stimmt in jedem Fall mit dem Profil überein), Reihenfolge in den Einstellungen. Gegenprobe:
  5 absichtliche Fehler, alle gefangen.
- `tests/mastery-view.test.mjs`: Helfer, Modelle, Normalisierer, Fenster, Abzeichen, Ergebniszeile, Verdrahtung in
  `main.js`, CSS. Gegenprobe des Agenten: 16 absichtliche Fehler, alle gefangen.
- `tests/profile-2.1.test.mjs`, `tests/saves-2.0.4.test.mjs` (echte 2.0.4-Spielstände, Update und Rückweg),
  `tests/mastery.test.mjs`, `tests/runner-colors.test.mjs`, `tests/kernboost.test.mjs` (Version 4).
- `tests/sim.test.mjs`, Zonen-Gate (mittlerer Ausbau, Heat 0, Bot ohne Attacken): Dieses Profil ist ab VOID-KERN
  gewollt unterlegen, das Gate steht darum auf den neuen Messwerten. JÄGER im Schnitt ≤ 60 s (VOID-KERN 51 s, vorher
  ≈ 35 s). Zonen-Boss besiegt: SYNTH-WÜSTE ≥ 35 %, VOID-KERN ≥ 20 % (gemessen 31–36 %), ION-STURM mindestens einmal und
  in einem Drittel der Runs erreicht (gemessen 12,5 %). Credits pro Minute: SYNTH-WÜSTE mindestens wie Zone 1, ab
  VOID-KERN mindestens 70 % davon. Nach dem Handy-Urteil des Nutzers werden die Schranken neu gesetzt.
- **Nach der Gegenprüfung** (ein unabhängiger Prüfer, 04.12.2026) behoben, je mit Test in `tests/heat-cap.test.mjs`:
  - Ein Tod über dem Deckel lässt Heat stehen; das Ergebnis sagt jetzt auch dort, warum (`heatCapText`).
  - Ein Zonen-Index, der keine Zone ist, bedeutet in `shop.zoneHeatMax` die Zone, die `createWorld` spielen würde, und
    nicht mehr „kein Deckel“. `createWorld` spielt Heat nur noch ganzzahlig und endlich, wie `runHeat`.
  - Bekannt und belassen: Eine unter 2.0.4 gezogene Heat-Mission kann am Update-Tag unerfüllbar sein (Tausch geht). Die
    Ersatz-Ansicht des Portals (`fallbackPortalModel`, nur wenn die Meta-Schicht ausfällt) rechnet mit dem gespielten
    Heat. Ein unterbrochener Run eines älteren Stands wird nur bei gleicher `CONFIG.version` fortgesetzt; mit 2.1.0
    verfallen die Schnappschüsse von 2.0.4, wie vorgesehen. Ein späteres viertes Wochen-Tier braucht wieder einen
    Profil-Schritt, weil `normWeekly` auf `CONFIG.weekly.tiers` begrenzt.

## 32. 2.1.1 – langsamere Level und Credits nach Spielzeit

Anlass ist die Rückmeldung des Nutzers nach dem Release von 2.1.0 (04.12.2026, spät abends): Level-ups und damit
Karten kommen viel zu schnell, die Gegner halten selbst in Zone 4 kaum etwas aus (ihr Schaden passt), und ein Run zahlt
viel zu viel. Seine Vorgaben: Ein Run soll ungefähr höchstens 200–500 Credits bringen, der erste Run eines neuen
Spielers in Zone 1 etwa 100–200, und je höher das Level, desto mehr muss man einsammeln.

**XP-Kurve** (`CONFIG.xp`, `xpForLevel(level, daily)` in `src/game/player.js`): Zur alten Formel kommt
`late · max(0, level − 1 − knee)²` mit `knee: 16`, `late: 1`. Die ersten 16 Level kosten so viel wie bisher, danach
wird jedes Level stetig teurer: Level 30 braucht insgesamt 1,2-mal, Level 40 1,6-mal und Level 50 2,1-mal so viel XP
wie in 2.1.0. Ein voller Run endet mit vollem Shop in ION-STURM bei Level 44 statt 54, bei Heat 10 bei 53 statt 79.
Die Gegnerwerte selbst bleiben; sie halten länger, weil der Build schwächer ist. Verworfen wurden `late: 2` (mittlerer
Shop ohne Attacken besiegte den Boss von Zone 2 nur noch in 3 von 33 Runs), eine von Anfang an steilere Kurve (der
erste JÄGER dauerte 64 s statt etwa 20) und `knee: 12, late: 3`. Die Daily spielt mit `CONFIG.xpDaily`, der Kurve von
2.1.0, weil ältere Versionen auf dieselben Daily-Bretter eintragen.

**Credits nach Spielzeit** (`CONFIG.pickups.creditFlow`, `creditFlow(t)` und `takeFlow` in `src/game/pickups.js`):
Außerhalb der Daily würfelt ein Kill nicht mehr um Credits. Die Tabelle sagt, wie viele Credits die Gegner bis zur
Sekunde t insgesamt fallen gelassen haben dürfen (60 s: 15, 120 s: 45, 180 s: 80, 300 s: 115, 900 s: 160, danach
nichts mehr). Ein Kill lässt fallen, was bereitsteht, höchstens `creditFlowDrop` (2), ein Elite `creditFlowElite` (5);
`world.creditFlowPaid` zählt mit. Wer dreimal so viel tötet, verdient also nicht mehr als jemand, der gleich lang
überlebt. Dazu kommt bei Elites ein eigener Credit mit der Chance `creditFlowEliteBonus × Glück` (das „Elite-Beute“
des Glücksmoduls). Zone, Heat und Schmuggler-Chip multiplizieren wie bisher.

**Kleinere Faktoren:** `run.cacheScale: 0.4` für Boss-Caches, Truhen-Credits und Credit-Karten
(`world.mods.cache`, in der Daily gibt es den Schlüssel nicht), `zones[].creditMul` 1 / 1,15 / 1,3 / 1,5 (waren
1 / 1,5 / 2,2 / 3; `dailyCreditMul` bleibt), `heat.credits: 0.03` (war 0,10). Die beste Zone zahlt bei höchstem Heat
damit 1,95-mal so viel wie Zone 1 bei Heat 0 (vorher 6-mal).

**Gemessen** (`tests/sim.test.mjs`, Bot): Zone 1 ohne Shop 14 / 40 / 90 Credits nach 1 / 2 / 3 Minuten und etwa 240
für einen vollen Run mit Boss (2.1.0: 40 / 120 / 250 und etwa 650); der OVERSEER fällt in 17 von 22 Kämpfen. Mit
vollem Shop bringen volle Runs etwa 350–570. Zonen-Boss besiegt (0,2-s-Bot, je 8 Runs, 2.1.0 → neu): Zone 1 ohne Shop
8 → 2, Zone 1 mittlerer Shop 7 → 6, Zone 2 mittlerer Shop 4 → 2, Zone 2 halber Shop Heat 3 8 → 8, Zone 3 Heat 5 5 → 6,
ION-STURM voller Shop Heat 0 8 → 8, Heat 10 2 → 2.

**Entscheidung des Nutzers (05.12.2026):** Die Shop- und Skin-Preise bleiben, langsamer Fortschritt und Sparen ist
gewollt. Er hat die Fassung am Handy abgenommen. Alle Stufen kosten zusammen 470.460 Credits,
die Skins 5.000–35.000; bei 200–500 Credits je Run wären das Tausende Runs. Tagesbonus, Daily, Missionen, Erfolge und
Bergbau zahlen unverändert und wären damit die Hauptquelle.

**Schnappschuss:** Ein unter 2.1.0 unterbrochener Run hat kein `creditFlowPaid`; `restoreWorld` setzt es auf den Stand
der bereits gespielten Zeit, damit nichts nachgezahlt wird.

**Tests:** `tests/pace-2.1.1.test.mjs` (Kurve, Daily-Kurve, Fluss, Daily-Drops, Schnappschuss),
`tests/balance-2.1.test.mjs` (Faktoren, `cache` nicht in der Daily), `tests/heat-cap.test.mjs`,
`tests/upgrade-value.test.mjs` (Schmuggler-Chip, Glücksmodul), Schranken in `tests/sim.test.mjs`.

## 33. 2.1.2 – härtere Zonen-Bosse, Belohnung nach Stärke, Daily zahlt wie ein Run

**Anlass (Nutzer, 05.12.2026, nach 2.1.1):** Die Bosskämpfe sollen schwerer werden: Zone 1 bleibt, jede spätere Zone
schwerer als die davor. Ein stärkerer Boss soll etwas mehr Credits bringen, aber nicht viel, damit niemand nur die
leichte Zone farmt. Die Daily zahlte am meisten; er ließ offen, ob ein Versuch am Tag oder Bezahlung wie im Run.
Der Nutzer hat die DEV-APK am 05.12.2026 am Handy abgenommen („Passt, release“); Version 2.1.2, versionCode 20102,
seit dem 05.12.2026, 14:48 Uhr im Play Store veröffentlicht (Produktion, voller Roll-out); `main` = `feature/v2.0` = `a4c1b58`.

**Zonen-Boss (`CONFIG.zoneStep`, `heatMods` in `src/game/world.js`), nur außerhalb der Daily, i = Zonen-Index:**

| Schlüssel | Wirkung | Zone 1 / 2 / 3 / 4 |
|---|---|---|
| `bossHp` 0,2 | HP × (1 + 0,2 × i) | 26.000 / 62.640 / 84.956 / 106.392 (2.1.1: 26.000 / 52.200 / 60.683 / 66.495) |
| `bossRate` 0,15 | Abklingzeiten und Pausen der Muster laufen × (1 + 0,15 × i) so schnell (`mods.bossRate`, `bosses.js`) | × 1 / 1,15 / 1,3 / 1,45 |
| `bossDamage` 0,15 | Treffer des Zonen-Bosses × (1 + 0,15 × i) zusätzlich zu `mods.damage` (`mods.bossDamage`) | × 1 / 1,15 / 1,3 / 1,45 |
| `bossHeatFade` 0,67 | Heat härtet den Boss schon: die drei Schritte oben klingen mit der Heat ab, am Heat-Deckel der Zone bleibt ein Drittel | TEMPEST bei Heat 10: 175.254 HP (2.1.1: 146.289; ohne Abklingen 234.062) |
| `bossPay` 0,5 | Cache und Truhe des Zonen-Bosses × (HP ÷ HP des Zone-1-Bosses, Heat 0)^0,5 statt × `creditMul` (`mods.bossPay`) | 80 / 124 / 144 / 161 Credits (2.1.1: 80 / 92 / 104 / 120) |

Mini-Bosse, Horde und Zone 1 sind unberührt. Mehr HP allein machte die Kämpfe nur länger (Bot gewann weiter 8 von 8),
darum Tempo und Schaden. Die Wurzel bei der Belohnung: Ein Boss mit vierfachen HP zahlt das Doppelte.

**Gemessen (Bot, voller Shop, 8–10 Runs):** Kampfdauer bei Heat 0: 40 s (Zone 1, Heat 3) / 64 / 70 / 76 s (2.1.1: 39 /
54 / 57 / 57 s); Siege 10/10, 10/10, 10/10, 8/10. Am Heat-Deckel: Zone 2 9/10, Zone 3 8/10, Zone 4 4/10 (95 s). Mit
mittlerem Shop in Zone 2: 7/8 in 109 s (2.1.1: 85 s). Credits je Minute über den ganzen Run: 70 (Zone 1, Heat 3) / 71 /
88 / 83 bei Heat 0. Der Bot weicht sehr gut aus: Seine Siegquote sinkt kaum, die Kämpfe werden vor allem länger und
dichter. Wie viel schwerer es sich am Handy anfühlt, zeigt erst der Test des Nutzers.

**Daily, drei Versuche je UTC-Tag (`daily.attempts` 3; Entscheidung des Nutzers am 05.12.2026):** In der Daily hat
auch ein Anfänger alle drei Attacken und spielt je nach Tag eine spätere Zone – eine leichtere Farm als sein eigener
Run. Gezählt wird beim Start (`meta/daily.useDailyTry`, sofort gespeichert); Abbruch und Neustart sind Versuche, in der
Pause gibt es in der Daily kein NEUSTART mehr. Das Verstellen der Uhr darf nichts bringen (Vorgabe des Nutzers):
- Das Profil merkt sich den spätesten gespielten Tag (`daily.tries { day, n }`). Steht die Uhr davor, gibt es keinen
  Versuch (`dailyTries().ahead`).
- Vor jedem Start fragt `main.js` (`serverNow`, `startDailyRun`) die Serverzeit ab: `GET /v1/leaderboard/top` liefert
  sie als `at`, ohne Konto und ohne Server-Update. Weicht der UTC-Tag des Geräts ab (`dailyClockOk`, 5 Minuten Spiel um
  Mitternacht), startet die Daily nicht; ohne Internet auch nicht. Das gilt auch in der DEV-App (nur dieser Abruf);
  Dev-Hosts und der Bot haben keinen Server und zählen nur lokal.
- Was bleibt: Wer die App-Daten löscht, hat wieder drei Versuche, verliert aber den ganzen Spielstand.
Tests: `tests/daily-tries.test.mjs`.

**Daily, ganze Credits (Nutzer, 05.12.2026: eingesammelte Münzen zeigten „+0“):** Bezahlt wird an der Quelle, nicht
beim Einsammeln. `pickups.dropCredit` zählt den Wert der Drops in `world.payCarry` zusammen; eine Münze trägt die
fälligen ganzen Credits. Ein Drop, der noch keinen ganzen Credit bringt, bleibt als Münze mit Wert 0 im Pool: Der
Renderer zeichnet sie nicht, das Einsammeln tut nichts. So bleiben Pool und Loot-Würfe, also der ganze Run, wie zuvor
(ein Drop ganz ohne Pickup ließ den aufgezeichneten Run in Zone 4 auseinanderlaufen). Boss-Cache, Truhe und
Credit-Karte runden auf ganze Credits, mindestens 1.

**Daily, Credits im Run:** Ein Daily-Run bankt, was ein normaler Run der Zone bankt:
Jeder aufgesammelte Credit, jede Truhe und jede Credit-Karte zählt × `mods.pay` = `daily.runPay` 0,37 × `creditMul` ÷
`dailyCreditMul` (0,37 / 0,28 / 0,22 / 0,185). Die Drops und damit jeder Zufallswurf bleiben wie in 2.1.0
(`tests/balance-2.1.test.mjs` spielt die 2.0.4-Runs nach: alles gleich bis auf die Credits). Das meiste Geld der Daily
ist die Belohnung einmal am Tag (`daily.reward` × `shop.zoneReward`), wie vom Nutzer gewollt. Der Worker ist nicht
betroffen, die Wertung kennt keine Credits.

**Tests:** `tests/boss-2.1.2.test.mjs` (HP, Tempo, Schaden, Abklingen, Belohnung, Daily ohne Boss-Regeln, Daily-Pay),
angepasst: `tests/balance-2.1.test.mjs`, `tests/balance-2.0.4.test.mjs`, `tests/sim.test.mjs`, `tests/abilities.test.mjs`.

## 34. Version 2.1.3: Werbung lädt nicht im Kampf, Heat nur nach dem Zonen-Boss

2.1.3 (versionCode 20103) ist seit dem 05.12.2026, 17:11 Uhr im Play Store veröffentlicht (Produktion, voller Roll-out).

**Werbung und Ruckeln.** Rückmeldung vom 05.12.2026: Nach der Wiederbelebung per Werbung ruckelte der Kampf
dauerhaft. Zwei Dinge liefen genau dann an, wenn die Werbung schließt und der Run weitergeht:
- Die nächste Werbung wurde sofort nachgeladen. Jetzt lädt nichts, solange der Run im Spiel ist
  (`createAdService({ busy })`, `main.js runInPlay`, zählt auch die Phase `reviveAd`). Das Laden wartet
  (`ads.waiting`) und startet auf einem ruhigen Bildschirm (`refillAds` in `frame`: Karten, Pause, Ergebnis, Menü).
- Die Musik wurde für die Werbung freigegeben und danach neu entpackt (≈ 70 MB). Jetzt bleibt sie während der
  Werbung entpackt (`audio.suspend({ keep: true })` in `silenceForAd`); ein Verlassen der App gibt sie weiter frei.

Der Nutzer meldete danach, dass das Ruckeln beim Wechsel der Grafik von „Gering“ auf „Auto“ aufhörte. Dieser
Wechsel baut Zeichenfläche und Sprite-Cache neu auf. Vermutung (am Handy nicht bewiesen): Googles Werbefenster
belegt die GPU, und der WebView gibt die Canvas danach ohne Beschleunigung zurück. Darum baut `endOverlay` in der
App beides neu auf (`layout(true)`), und `renderer.resize` setzt bei einem erzwungenen Neuaufbau auch die Breite
der Canvas neu (frischer Speicher).

**Heat.** Entscheidung des Nutzers („A“, 05.12.2026): Heat steigt nur noch, wenn man nach dem Sieg über den
Zonen-Boss extrahiert (`CONFIG.heat.needBoss`). Die Portale kommen jede Minute, und wer durchs erste ging, füllte
die Heat ohne einen Bosskampf. `progression.nextHeat(heat, outcome, daily, zoneIndex, bossDone)` lässt die Heat bei
`bossDone === false`; `applyRunResult` liest `summary.zoneCleared`. Portal und Ergebnis nennen den Grund
(`heatBossText`); der Deckel der Zone geht als Grund vor. Tod, Deckel und Daily sind unverändert.
Tests: `tests/heat-cap.test.mjs`, `tests/ads-admob.test.mjs`, `tests/audio.test.mjs`.

Dazu (Entscheidung des Nutzers, 05.12.2026): `CONFIG.heat.credits` 0,05 statt 0,03 – Heat 10 zahlt × 1,5. Das
Höchste je Zone am Heat-Deckel: × 1,15 / 1,4375 / 1,755 / 2,25 (`tests/balance-2.1.test.mjs`).

## 35. Meisterschaft Teil 2 (2.1.4)

2.1.4 (versionCode 20104) ist seit dem 05.12.2026, 18:50 Uhr im Play Store veröffentlicht (Produktion, voller Roll-out).

**Waffen-Zeichen außerhalb des Fensters** (`PLAN-2.1.md` §3). Eine Waffe mit Meisterschafts-Stufe ≥ 1 trägt ihre
Stufe als römische Zahl (I–X) an der Ecke ihres Symbols: auf den Level-up- und Truhen-Karten (neue Waffe,
Waffen-Stufe, Evolution – dort die Stufe der Basis-Waffe; nie auf Passiven), in der Waffenliste des Ergebnisses, im
Sammelbuch (nur freigeschaltete Waffen-Einträge) und im Shop-Arsenal. Auf der letzten Stufe ist das Zeichen golden
gerahmt. Rein optisch: Nichts wird gespeichert, `src/game/*` und Kernboost sind unberührt, die Daily zeigt es auch.

- **Woher die Stufe kommt:** `mastery.weaponMasteryMark(profile, id)` → `{ level, mark: 'IV', max, title } | null`
  (null unter Stufe 1, bei unbekannter Waffe und bei kaputtem `profile.mastery`), jedes Mal neu aus den XP.
  `title` ist ab Stufe 5 „{Waffe}-Profi“, auf Stufe 10 „{Waffe}-Meister“ und steht im Tooltip / aria-label.
- **Modelle:** `views.shopModel` → `weapons[i].mastery`; `collection.collectionView` → `mastery` an den
  Waffen-Einträgen; `views.weaponMarksModel(profile)` → `{ [waffenId]: Zeichen }` für Karten und Ergebnis, deren
  Waffen aus dem Run kommen. `main.js` reicht es als `opts.weaponMarks` an `ui.showLevelUp` (`levelUpOptions`)
  und `ui.showResults` (`finishRun`, Stand nach dem Run) – die Simulation sieht es nie.
- **Normalisierer:** `models.normWeaponMark` (ganze Stufe ≥ 1 und römische Zahl, sonst null) und
  `models.normWeaponMarks` (Objekt ohne Prototyp); `normWeapon` und `normCollection` nutzen sie.
- **Ein Helfer für alle vier Stellen:** `dom.masteryMarkHtml(mark)` → `<i class="vr-mm[ is-max]" role="img"
  aria-label title>IV</i>` als letztes Kind der Symbol-Box, `''` ohne Zeichen; `dom.masteryMarkLabel(mark)` liefert den
  Text („Meisterschaft Stufe 4“), den Karte und Sammelbuch-Eintrag an ihr eigenes aria-label hängen.
- **CSS** (`css/ui.css`, am Ende): `.vr-mm` liegt absolut auf der Ecke (`.vr-card-ico` und `.vr-w-ico` sind dafür
  `position: relative`), ändert also keine Box-Größe; keine Animation, darum nichts für `#app.vr-idle`.
- **Tests:** `tests/mastery-marks.test.mjs` – Stufe und Zeichen (400 XP → II, 18.000 → X und golden), die vier
  Modelle, kaputte Profile, Normalisierer, der Helfer (Escaping), die vier Bildschirme im Fake-DOM, die Verdrahtung in
  `main.js` und die CSS-Regeln.

**Spur-Stile** (`PLAN-2.1.md` §3). Ein Runner schaltet mit seiner Meisterschafts-Stufe Spur-Stile frei
(`CONFIG.mastery.trails`: VEX Puls ab 3 und Blitz ab 7, NOVA Prisma ab 3 und Glitch ab 7, KRAIT Flamme ab 3). Die Stile
sind die Spur-Looks der Skins (`cosmetics.SKIN_TRAILS`), der Renderer bekam nichts Neues. Gewählt wird im
Meisterschafts-Fenster an der Karte des Runners; ein Tipp auf den getragenen Stil legt ihn wieder ab. Rein optisch,
auch in der Daily; `src/game/*` kennt es nicht.

- **Speichern:** `profile.mastery.trails = { [runnerId]: stil }`. Der Block fehlt, solange nichts gewählt ist (ein
  Spielstand von 2.1.x bleibt, wie er ist); `normMastery` in `profile.js` behält nur bekannte Runner und Stile
  (`MASTERY_TRAILS`, gleiche Liste wie `SKIN_TRAILS`, der Test vergleicht sie). Kein Profil-Versionsschritt.
- **Regeln:** `mastery.runnerTrails(id)`, `unlockedTrails(profile, id)`, `selectedTrail(profile, id)` (ein gespeicherter
  Stil, dessen Stufe nicht erreicht ist, wird nicht getragen), `selectTrail(profile, id, stil)` (`''` legt ab, `false`
  wenn nicht frei), `trailName(stil)`. `masteryLadder(kind, name, id)` nennt den Stil als Belohnung (`kind: 'trail'`).
- **Anzeige:** `views.masteryModel` → `runners[i].trails = [{ id, name, on }]`; `models.normTrailChoices`;
  `screens/mastery.js` `trailsHtml` (Knöpfe `data-act="trail"`), Klick → `opts.onTrail(runnerId, stil | '')`.
- **Tragen:** `main.js` `pickTrail` speichert und zeigt das Fenster neu; `skinNow()` legt den Stil des gewählten
  Runners über die Spur des Skins (Aura, Funken und Signatur des Skins bleiben) – ohne Skin mit der Farbe des Runners.
- **Tests:** `tests/mastery-trails.test.mjs`.

**Meister-Skins** (`PLAN-2.1.md` §3). Vier Skins mit `source: 'mastery'` in `CONFIG.cosmetics.skins`: Plasmakern
(`vexmaster`, VEX Stufe 10), Sternenfeuer (`novamaster`), Giftzahn (`kraitmaster`) und Großmeister (`grandmaster`,
Gesamt-Ziel `all10`). Jeder hat Aura und Funken, keiner einen Preis oder ein Play-Produkt. Was ein Skin
verlangt, steht an ihm selbst: `mastery: { runner, level }` oder `mastery: { goal }`.

- **Bonus (Entscheidung des Nutzers, 05.12.2026):** Jeder Meister-Skin gibt getragen einen eigenen Bonus, nie in der
  Daily: Plasmakern −10 % Abklingzeit, Sternenfeuer +15 % Fläche, Giftzahn +10 Punkte Krit-Chance, Großmeister
  +15 % Schaden, +15 % HP und +10 % Tempo. `cosmetics.skinBonus` kennt dafür `cooldown`, `area`, `crit` und
  `moveSpeed` (immer positive Anteile). `shop.computeMetaBonuses` macht daraus `meta.mul` (Abklingzeit als Faktor
  1 − Anteil) und für Krit `meta.plus` (Punkte obendrauf). `game/stats.js` rechnet beides auf den fertigen Wert, also
  zusätzlich zu allem aus dem Shop; der Abklingzeit-Faktor kommt erst nach der Untergrenze (`CONFIG.stats.min`),
  damit er auch bei einem ausgereizten Build wirkt (0,30 → 0,27). Tests: `tests/mastery-skin-bonus.test.mjs`.
  Das Meisterschafts-Fenster sagt deshalb nicht mehr „Nur Optik“.

- **Vergabe:** `cosmetics.syncMasterSkins(profile)` trägt jeden verdienten Skin in `cosmetics.owned` ein und gibt die
  neuen Ids zurück. Aufgerufen in `progression.applyRunResult` gleich nach `applyRunToMastery` (neue Ids stehen dann in
  `reward.mastery.skins`, das Feld gibt es nur mit Inhalt) und einmal beim Laden in `main.js`. Nie wird einer
  weggenommen, ein Duplikat zahlt nichts. Kein Profil-Versionsschritt: Die Liste wächst nur.
- **Garderobe:** `achievements` zählt bei `skinsOwned` keine Meister-Skins (`isMasterSkin`), sonst brächten sie
  1.500 Credits (`PLAN-2.1.md` §8).
- **Anzeige:** Shop-Zeile „Meisterschaft · VEX Stufe 10“ bzw. „Meisterschaft · Großmeister“ (`sourceText`, Symbol
  `medal`), in der Reihenfolge nach den Erfolgs-Skins (`SOURCE_RANK.mastery`). Die Leiter nennt den Skin auf Stufe 10
  (`kind: 'skin'`, `mastery.runnerMasterSkin`), das Gesamt-Ziel trägt `skin` („Titel „Großmeister“ · Skin „Großmeister““).
  Nach dem Run meldet ein Toast „Meister-Skin „…“ freigeschaltet“.
- **Tests:** `tests/mastery-skins.test.mjs`.

Damit ist Teil 2 der Meisterschaft vollständig gebaut.

## 36. 2.2 – Update-Hinweis (E) und In-App-Bewertung (G)

2.2.0 (versionCode 20200, §36–§39) ist seit dem 09.12.2026, 15:35 Uhr im Play Store veröffentlicht (Produktion, voller
Roll-out); der Server-Teil (Migration 0003, Worker v2) ist seit demselben Tag online.

Gebaut am 08.12.2026 im Zweig `claude/void-runners-2-2-bf3df9` (noch nicht committet, noch nicht am Handy geprüft).
Beides gibt es nur in der Android-App; die Web-Demo aktualisiert sich weiter über ihren Service Worker
(`announceUpdate`).

**Android-Seite.** Das eigene Plugin `VrSystem` (`VrSystemPlugin.java`) bekam sechs Aufrufe mit Googles Play-Core-
Bibliotheken (`com.google.android.play:app-update:2.1.0`, `review:2.0.2` in `android/app/build.gradle`), keine
Drittanbieter-Plugins aus npm:

- `checkUpdate()` → `{ available, inProgress, immediate, code }` (code = versionCode in Play) oder `{ error }`.
- `startUpdate({ resume? })` → `{ result: 'ok' | 'canceled' | 'none' | 'notAllowed' | 'failed' }`: Googles sofortiges
  Update (`AppUpdateType.IMMEDIATE`, Vollbild-Download, danach startet die App neu; der Spielstand bleibt). Mit
  `resume: true` nur das Fortsetzen eines eigenen, noch laufenden Updates (sonst `none`). Die frische Antwort von Play
  vor Googles Dialog muss binnen `INFO_TIMEOUT_MS` (10 s) kommen, sonst `failed`; eine späte Antwort startet nichts.
- `cancelUpdate()` → `{ canceled }`: Der Hinweis ging zu (SPÄTER, Zurück, vom Spiel geschlossen), während
  `startUpdate` noch auf Play wartet – dieser Aufruf endet sofort mit `canceled`, die späte Antwort startet nichts
  (Nachprüfung vom 08.12.2026: sonst kam Googles Dialog nach dem SPÄTER doch noch über das Menü). Ein gemeinsames
  Einmal-Flag (`Waiting.settled`) sorgt dafür, dass genau eines den Aufruf beendet: Plays Antwort, das Zeitlimit oder
  der Abbruch. Hat Play schon geantwortet, ist Googles Dialog unterwegs, und der Abbruch ändert nichts.
- `openStore()` → `{ opened }`: die Seite des Spiels im Play Store (`market://`, sonst die https-Adresse).
- `prepareReview()` → `{ ok }`: holt Googles Bewertungs-Info vorab (Googles Empfehlung) und hält sie für ein
  `requestReview`, höchstens `REVIEW_AHEAD_MS` (5 min) lang – Google nennt sie nur begrenzt gültig.
- `requestReview()` → `{ ok }`: Googles Bewertungsfenster, nur aus dieser frischen Info (kein eigener Abruf mehr, dessen
  Fenster einen Moment später über dem aufginge, was gerade kommt); `ok` nur, wenn Googles Ablauf wirklich lief
  (`isSuccessful`). Ob das Fenster erscheint, entscheidet Google.

Kein Aufruf lehnt ab (`call.reject` kommt nicht vor), ein Fehler ist eine Antwort. Die DEV-APK (Paket `.dev`) bekommt
von Play einen Fehler und zeigt darum nie einen Hinweis.

**Spiel-Seite.** `src/native/play-core.js` enthält die Regeln (rein, mit Fakes testbar) und den Adapter
(`createPlayCore`, Zeitlimit 15 s für `checkUpdate`). `main.js` lädt das Modul erst, wenn die nativen Plugins da sind
(`initPlayCore`); `src/native/` gehört nicht zum Web-Precache.

- **Wann der Hinweis kommt:** nur im Menü, nie über einem Run, nie für den Bot. Der wegtippbare Hinweis wartet auf
  ein ruhiges Menü (kein Fenster, Shop oder Einstellungen offen), nie am allerersten Spieltag (§14.1), höchstens ein
  Fenster von selbst je Menübesuch (`autoSheetShown`) und erst, wenn Zurück ihn schließen kann (`backCatchable`:
  vor dem ersten Tippen würde Androids Zurück die App verlassen). Er steht in `maybeAutoPopup` vor allem anderen und
  wird außerdem einmal pro Sekunde geprüft (`liveMenuTick`), falls die Antwort von Play später kommt.
- **Wegtippbar (Entscheidung 5, 05.12.2026):** SPÄTER, Zurück und Escape blenden ihn für die Version aus, die Play
  anbietet, für `CONFIG.native.update.dismissHours` (24 h). Gespeichert in `voidrunners.update` = `{ code, at }`
  (nicht im Profil). Eine neuere Version fragt sofort wieder; eine zurückgestellte Uhr verlängert nichts.
- **Zwingend** nur, wenn die Rangliste diese Version ablehnt: `online-board.refusedVersion()` ist die neueste
  Version, deren Run der Worker mit 422 `version` (`MIN_VERSION`) abgelehnt hat (`voidrunners.lbRefused`; gelöscht,
  sobald ein Run dieser oder einer neueren Version durchgeht, bei `remove()` und beim Kontoverlust (401); ohne Konto ist
  sie immer `null`). Zusätzlich muss Play wirklich etwas Neueres anbieten – ein zu hoch gesetztes `MIN_VERSION` sperrt
  also niemanden aus – und das Gerät muss online sein (`navigator.onLine`): offline lädt kein Update, also bleibt der
  Hinweis dort wegtippbar (Prüfung vom 08.12.2026, damit das Spiel nie gesperrt ist). Der zwingende Hinweis kommt
  sofort und über allem im Menü, hat kein SPÄTER, schluckt Zurück und Escape; kommt die Ablehnung, während der
  wegtippbare offen ist, wird er an Ort und Stelle zwingend (geht das Netz weg, wieder wegtippbar). Ein abgelehnter Run
  einer älteren Version zwingt nichts.
- **JETZT AKTUALISIEREN:** sofortiges Update; erlaubt Play es gerade nicht oder schlägt es fehl, öffnet sich die
  Store-Seite – nur, solange der Spieler noch auf diesem Hinweis wartet (`stillWanted`), nie nach einem SPÄTER.
  „Abgebrochen“ oder Store zählen beim wegtippbaren Hinweis wie SPÄTER; der zwingende bleibt. Hat Play nichts mehr zu
  installieren (`none`), verschwindet der Hinweis. Während JETZT auf Play wartet, schließen SPÄTER, Zurück und Escape
  den wegtippbaren Hinweis trotzdem und brechen die Anfrage ab (`updateClosed` in `popupClosed` → `cancelUpdate`;
  dieses `canceled` zählt nicht noch einmal als SPÄTER); wird er dabei zwingend oder offline wieder wegtippbar, wartet
  JETZT weiter (kein zweiter Ablauf). Nur JETZT wirkt währenddessen gedimmt, SPÄTER bleibt voll sichtbar.
- **Fortsetzen:** Ein noch laufendes sofortiges Update wird nach einem Neustart einmal wieder aufgenommen
  (`inProgress`, Googles Empfehlung) – nur fortgesetzt, nie die Store-Seite an seiner Stelle. Bricht der Spieler es ab,
  zählt das wie SPÄTER; danach wird Play neu gefragt, und die üblichen Regeln gelten (zwingend für die Rangliste).
- **Nachfragen:** beim Start und nach der Rückkehr aus dem Hintergrund, wenn die letzte Antwort mindestens
  `CONFIG.native.update.recheckHours` (6 h) alt ist.
- **Der Bildschirm:** `src/ui/screens/update.js` im Aufbau des Starterangebots (`vr-of-*`, Querformat-Regeln
  inklusive), in Cyan; CSS am Ende von `css/ui.css` (`.vr-update`, `.vr-up-*`). Texte in `en-screens-b.js`.
- **Prüfen ohne Play:** Debug-Taste Z (Hinweis → zwingend → zu), `__vr.updatePrompt({ forced })`; für die
  Ablauf-Tests `__vr.playCore(plugin)` mit einem Ersatz-Plugin. Echt prüfbar nur mit einem Build aus Google Play
  (interner Test-Track oder interne App-Freigabe mit höherem versionCode).

**In-App-Bewertung (G).** Einmal je Profil (`hints.review`, gesetzt, sobald Googles Ablauf lief): im Menü nach einer
Extraktion mit besiegtem Zonen-Boss, ab dem fünften Run (`CONFIG.native.review.afterRuns`), nie nach einem Tod, nie in
der Daily, nie direkt nach einer Werbung. `commitRun` merkt es vor (`reviewPending`, Regel `reviewDue`),
`maybeAutoPopup` fragt (`askReview`) nach der Erststart-Regel und vor dem Login-Bonus – das Fenster nimmt den Platz
dieses Menübesuchs ein. Die Info dafür holt `prepareReviewNow` schon, während die Ergebnisse zu sehen sind; gefragt
  wird nur, wenn sie bis zum Menü da ist (`reviewReady`) – so öffnet sich Googles Fenster sofort und nie einen Moment
  später über einem gerade gestarteten Run. Kam sie nicht, ist sie älter als 5 Minuten oder lief Googles Ablauf nicht
  an, fragt der nächste passende Run wieder. Kein Profil-Versionsschritt: `normalizeProfile` behält zusätzliche Hinweise.

**Tests:** `tests/play-core.test.mjs` (Regeln, Adapter samt Capacitor-Proxy und Abbruch, Android-Quelltext,
Verdrahtung), `tests/update-screen.test.mjs` (der Bildschirm, während JETZT wartet, auch zwingend → wegtippbar; nur
JETZT gedimmt), `tests/online-board.test.mjs` (abgelehnte Version, Kontoverlust), `tests/app-flow.test.mjs` (14
App-Abläufe mit Ersatz-Plugin: wegtippbar, Zurück = SPÄTER, erster Tipp, ein Fenster je Besuch, zwingend, an Ort und
Stelle zwingend, SPÄTER/Zurück während JETZT wartet samt Abbruch, Fortsetzen, offline samt Schließen nach SPÄTER, über
dem Shop, Nachfrage nach 6 h, Bewertung vorab geholt), `tests/ui-screens.test.mjs`.
Das Java kompiliert gegen das echte Android-SDK 36 und die echten Capacitor-Klassen; die Play-Core-Bibliotheken sind
dabei Platzhalter nach Googles Schnittstelle (noch nicht heruntergeladen). Offen: Gradle-Build und der Handy-Test.
Möglich, aber nicht gebaut: Der Worker könnte `MIN_VERSION` vorab mitteilen (braucht einen Deploy, nur mit OK des
Nutzers).

## 37. 2.2 – Relikte (B)

Gebaut am 08.12.2026 im Zweig `claude/void-runners-2-2-bf3df9` (noch nicht committet, noch nicht am Handy geprüft),
nach der Entscheidung des Nutzers „Ja, so bauen“ (`PLAN-2.2.md` §2, Umsetzung). Vor einem Run trägt der Spieler
höchstens ein Relikt: ein Nachteil und ein Vorteil als reine Regel-Zahlen. Kein Credit-Bonus, nie in der Daily oder
der Woche, Belohnungen nur Titel.

**Die fünf Relikte** (`CONFIG.relics`, Reihenfolge `order`; Namen und Texte über `t()`, Englisch in `en-config.js`):

| Relikt (Id) | Nachteil | Vorteil | frei mit Erfolg | eigener Erfolg → Titel |
|---|---|---|---|---|
| Glasherz (`glass`) | halbe Max-HP | +30 % Schaden, auch für Spezialattacken | `boss1` | `relicGlass` „Zerbrechlich“ → „Glasläufer“ |
| Eine Waffe (`solo`) | nur die Startwaffe | jede Waffenkarte +2 Stufen | `evolve1` | `relicSolo` „Einzelgänger“ → „Spezialist“ |
| Stille (`silence`) | keine Spezialattacke | −20 % Abklingzeit der Waffen | `heat3` | `relicSilence` „Lautlos“ → „Stiller Jäger“ |
| Sturmfront (`stormfront`) | die Blitze des Ion-Sturms in jeder Zone | sie treffen auch die Gegner | `storm8` | `relicStormfront` „Wetterfest“ → „Sturmrufer“ (nur Zone 1–3) |
| Zeitdruck (`rush`) | normale Portale schließen nach 10 s | Zonen-Boss nach 4:00, erster Mini-Boss nach 1:00 | `extract10` | `relicRush` „Gegen die Uhr“ → „Zeitbrecher“ |

Festlegungen des Leads (`DECISIONS.md`, 08.12.2026): Zeitdruck 10 s statt der 20 s des Plans (20 s ist schon heute
die Grundeinstellung; vom Nutzer am 08.12.2026 bestätigt), das goldene Portal bleibt 30 s. Eine Waffe: Karten mit der
Seltenheit der erreichten Stufe, Truhen wie immer (`CONFIG.chest.levels` = 2), kein Credit-Ersatz für leere Plätze
(`creditFill: false`). Stille: der Faktor 0,8 nach der Untergrenze 0,3 und nach dem Faktor des Skins. Glasherz: beide
Faktoren vor der Begrenzung, die HP-Untergrenze hält. Sturmfront: in ION-STURM ohne Wirkung, darum zählt sein Erfolg
nur in Zone 1–3.

**Simulation** (`src/game/rules.js`, rein): `buildRules(id, { daily })` legt `world.rules` an – `null` für einen
normalen Run, die Daily und jede unbekannte Id (auch `order`, `__proto__`), sonst ein frisches Objekt
`{ id, maxHp, damage, cooldown, weaponSlots, weaponSteps, creditFill, noAbilities, stormZone, portalLife, bossAt,
miniFirstAt }`. Neutral heißt 1 / 0 / −1 / `true` / `false` („nimm CONFIG“); ein Wert außerhalb seines Bereichs fällt
einzeln auf neutral zurück. `world.mods` bekommt keinen neuen Schlüssel. `zoneBossAt(world)` (240 s mit Zeitdruck,
sonst `CONFIG.bosses.zoneAt`), `rulesEqual(a, b)`. Verbraucher: `stats.js` (Glasherz, Stille), `upgrades.js` (Eine
Waffe), `hazards.js` (Sturmfront), `extraction.js` und `bosses.js` (Zeitdruck, auch `cheats.skipTime`).
`getRunSummary` setzt `relic` nur, wenn eins getragen wird (sonst fehlt der Schlüssel; Daily-Replays bleiben gleich).
Ein normaler Run ist bitgleich zu 2.1.4: `tests/run-golden.test.mjs` spielt vier aufgezeichnete Runs (Zone 1–4, Heat
am Deckel, Meta mit Skin-Bonus, beide Ausrichtungen) aus `tests/fixtures/run-golden-2.1.4.json` nach (Aufnahme:
`tools/make-run-golden.mjs` auf dem Stand von 2.1.4); schon 0,1 % mehr Schaden fällt auf.

**Kein Credit-Bonus.** Jeder Credit hängt nur an `stats.creditGain` × `world.mods` (credits, cache, bossPay, pay) ×
CONFIG; kein Relikt fasst sie an. `tests/relics-sim.test.mjs` prüft das direkt (gleiche Kills und Boss-Kills zahlen in
jeder Zone dasselbe) und mit dem Bot an den Runs des Golden (Zone 1 und 3): kein Relikt-Run bankt mehr als 1,15 × den
Run ohne. Dabei zählt bei einer Extraktion die Boss-Beute, die der Bot liegen ließ, auf beiden Seiten als gebankt –
der Bot springt sofort ins goldene Portal, im VOID-KERN-Run lagen so 207 Credits am Boden, und jeder Relikt-Run, der
seine Beute aufhob, sah nach 1,6–1,7 × aus. Höchstwert danach: 1,061 × (Glasherz, VOID-KERN). Zeitdruck zahlt je Run
nicht mehr, ist aber etwa eine Minute kürzer (je Minute also mehr).

**Snapshots.** `snapshotWorld` speichert `world.rules` als Wert. `restoreWorld` baut die Regeln neu und setzt den Run
nur fort, wenn sie gleich sind (`rulesEqual`); sonst `null`, und die Hülle bucht den Run aus seiner gespeicherten
Summary (mit `relic`). Ein Spielstand von vor 2.2 hat kein `rules` und läuft ohne Relikt weiter. Folge: Ändert ein
späteres Update eine Relikt-Zahl, enden davor gespeicherte Relikt-Runs.

**Meta.** Profil-Version 5 (`src/meta/profile.js`): leerer Schritt 4→5, neuer Block `relics = { selected, wins }`;
keine Id umbenannt, keine Liste gekürzt. `normRelics` behält `selected` nur für eine bekannte Id (in einem Stand aus
der Zukunft jede sichere), Siege als ganze Zahlen > 0. Der Rückweg ist geprüft: 2.1.4 behält einen Stand der Version
5 samt Block und den fünf Erfolgen. Freigeschaltet wird nie gespeichert, sondern aus den Erfolgen gelesen
(`src/meta/relics.js`: `relicUnlocked`, `selectRelic`, `runRelic`, `relicActiveIn`, `runRelicOf`, `addRelicWin`).
`progression.applyRunResult` zählt einen Sieg (Extraktion nach dem Zonen-Boss, nicht aufgegeben, nicht die Daily,
eine Zone, in der das Relikt wirkt) vor `checkAchievements`, also kommt der Titel mit demselben Ergebnis; eine schon
gebuchte `runId` zählt nichts doppelt. `reward.relic` und `reward.relicsUnlocked` sind neu. Relikt-Erfolge geben nur
einen Titel (`tests/balance-2.0.4.test.mjs`, `tests/progression2.test.mjs`).
**Checkliste für ein neues Relikt** (unabhängige Prüfung, B-SEC-3): Ein neues Relikt oder ein neuer Relikt-Erfolg
braucht `PROFILE_VERSION` + 1 (einen Migrationsschritt, auch einen leeren). Sonst verwirft 2.2 in einem Stand derselben
Version die Wahl, die Siege und den Erfolg samt Titel, und die Siege lassen sich aus nichts zurückholen.
`tests/relics-meta.test.mjs` hält die Relikte und ihre Erfolge je Profil-Version fest (wie Kernboost, §29).

**Rangliste.** Bis zu C gingen Relikt-Runs nicht in die globale Rangliste: `queueOnline` in `main.js` ließ keine
Summary mit `relic` durch, und das ist der einzige Weg dorthin (`commitRun`, `bookLostRun`, `creditPendingDeath`).
Seit C (§38, Server-Update nur mit OK des Nutzers) gehen sie über `POST /v2/scores` nach ALLZEIT, aber nur mit einem
Relikt, das in `RELIC_LIMITS` steht (`onlinePath`, bei jeder Buchung gelesen). `toRunV2` schickt `relic` mit, und der
Server prüft Boss-, Mini-Boss- und Portal-Zeiten mit den Regeln des Relikts (`buildRules(relic)`), also auch Zeitdruck
richtig (B-SEC-4 erledigt). **Stille fehlt in `RELIC_LIMITS`** (Messung L, 09.12.2026): Ehrliche Runs ohne
Spezialattacken leben bis über 20:00 und wären als LONG_RUN markiert, und dieses Merkmal hat keinen Faktor. Stille-Runs
bleiben darum auf dem Gerät; das Relikt-Fenster sagt es. Der Rückweg (B-SEC-1): 2.1.x kennt die Sperre
nicht. Findet es einen von 2.2 gespeicherten Relikt-Run (Snapshot oder wartender Tod), bucht es ihn als Tod mit der
Version 2.2.0 auf die globale Liste, und weder `toRun` noch der Worker sehen das Relikt. Ein Notfall-Rollback-Build
(alter Code unter höherem `versionCode`, siehe „Rückweg 2.0 → 1.1.2 → 2.0“) muss deshalb die eine Zeile der Sperre in
`queueOnline` mitbringen, und die Web-Demo wird nach 2.2 nie auf eine ältere Version zurückgesetzt.

**main.js.** `startRun` gibt `createWorld` das gewählte Relikt nur über `relics.runRelic` (also nur, solange es
freigeschaltet ist), nie in der Daily, nie dem Bot, nie ohne funktionierende Meta-Schicht. Auf Dev-Hosts gehen
`startRun({ relic })` und die Debug-Taste I (`devRelic`, nur im Menü). Die Wahl wird nie gespeichert, Siege und
Erfolge mit dem Test-Relikt zählen aber, auch für ein gesperrtes Relikt: So lässt sich der eigene Erfolg in der
DEV-APK prüfen (B-SEC-2; die DEV-APK hat ihren eigenen Spielstand). `openRelics`, `pickRelic`,
`setRelicNow`; `POPUP_HIDE.relics`, `STAGE3_UI` `showRelics`. Der Boss-Song wird zur Boss-Zeit des Runs vorgeladen
(`zoneBossTime`, Zeitdruck 230 s). `__vr.openRelics`, `__vr.setRelic(id)`, `__vr.relics()`.

**UI.** Das RELIKT-Feld (`menu.js` `relicFieldHtml`) steht in einem eigenen Platz `.vr-menu-relic` direkt nach
`.vr-zones`: im Hochformat unter den Zonen, im Querformat links unter der Runner-Karte (`css/landscape.css`,
`.vr-menu.has-relic`). Browser-Prüfung des Leads vom 08.12.2026: Im Zonen-Block der rechten Hälfte rutschte START bei
640 × 360 ganz und bei 740 / 800 × 360 um 2 px unter den Rand; am neuen Platz sitzt START dort wie ohne Feld. Das Feld
ist versteckt, bis das erste Relikt frei ist, und ohne `onRelic`. Der Name kürzt sich nie, der Hinweis „Im Ion-Sturm
ohne Wirkung“ weicht zuerst. Die Auswahl (`src/ui/screens/relics.js`, `ui.showRelics` / `hideRelics`): eine Zeile je
Relikt mit Nachteil und Vorteil, gesperrte Zeilen wackeln und nennen den Erfolg, ein Tippen auf eine freie Zeile
schließt das Fenster und wählt. Ergebnis: die Marke „RELIKT · Name“ in der Kicker-Zeile (die dann auch auf kurzen
Bildschirmen erscheint) und eine Zeile „Neues Relikt: …“ je neu freigeschaltetem Relikt. ERFOLGE: ein Titel-Chip.

**Tests.** `tests/relics-sim.test.mjs` (Regeln, alle fünf Relikte im Run, Daily, Summary, kein Credit-Bonus),
`tests/run-golden.test.mjs`, `tests/snapshot.test.mjs` (je Relikt ein Fortsetzen im frischen Prozess),
`tests/relics-meta.test.mjs`, `tests/relics-ui.test.mjs`, `tests/ui-screens.test.mjs` (Platz und Raster),
`tests/app-flow.test.mjs` (Auswahl, Rangliste A/B, Buchungswege, Daily/Bot, Debug I, Boss-Song), dazu die
angepassten Versions-Pins (Profil-Version 5) in den Spielstand-Tests. Nach der unabhängigen Prüfung (08.12.2026) kamen
vier Tests dazu, jeder gegen eine Code-Variante gegengeprüft. Drei davon bemerkte vorher kein Test der betroffenen
Dateien: Passiv-Karten steigen bei Eine Waffe nur um 1 (B-QA-01); die anderen vier Relikte behalten die Credit-Karte
für einen fertigen Build (B-QA-02); das offene Menü passt sich an, wenn das Feld kommt oder geht (B-QA-03). Der
Wächter je Profil-Version (B-SEC-3) ist der einzige Test, der bei einem sechsten Relikt den Versionsschritt verlangt;
die übrigen Pins auf fünf Relikte schlagen dabei auch an.

## 38. 2.2 – Wochen-Herausforderung (C)

Gebaut am 08. und 09.12.2026 im Zweig `claude/void-runners-2-2-bf3df9` (noch nicht am Handy geprüft), nach den
Antworten des Nutzers auf C1–C5 („Ja, alle annehmen“, `PLAN-2.2.md` §3). Von Montag 00:00 UTC bis zum nächsten
Montag spielen alle dieselbe Welt: einen festen Runner, eine feste Zone und ein oder zwei Mutatoren. Die Woche ist
fair wie die Daily (Heat 0, keine Shop-Boni, alle Attacken auf Stufe 1), hat aber beliebig viele Versuche, und der
beste zählt. Drei Stufen zahlen je Woche einmal Credits und Pass-XP. Kein Modus zahlt mehr als ein normaler Run.

**Entscheidungen** (`DECISIONS.md`):
- C1: Run-Credits wie in einem normalen Run bei Heat 0 ohne Shop, mal `weeklyPay` (`world.mods.pay`). Gedeckelt ist auf
  den Zonen-Faktor der höchsten offenen Zone: Mit nur Zone 1 offen zahlen Wochen in Zone 1–4 das 1 / 0,870 / 0,769 /
  0,667-Fache. Eine Woche in einer fremden Zone ist damit keine Credit-Farm. Der Zonen-Boss zahlt seit 2.1.2 nach
  seiner Stärke (`mods.bossPay`), nicht nach dem Zonen-Faktor; der Faktor allein ließ ihn darum mehr zahlen als den
  Boss der höchsten offenen Zone (QA, 09.12.2026: Zone 2 108 statt 80 Credits). Deshalb deckelt `createWorld` seine
  Beute und Truhe zusätzlich auf die des Bosses dieser Zone in einem normalen Run bei Heat 0 (`weekBossPay`, mit
  `weekly.payZone` aus `weeklyPayZone`). Fluss, Mini-Bosse und alles andere zahlen weiter genau `mods.pay`.
- C2: `CONFIG.weekly.needServer: false`. Die Woche startet mit dem Release, auch vor dem Server-Update. Bis dahin liegen
  Bestenliste, Stufen und Erfolg nur auf dem Gerät, und ein Wochen-Run wartet in seiner eigenen Outbox.
- C3: Datumsprüfung am Server einmal je App-Sitzung und nach jeder Rückkehr in die App. Offline startet die Woche nicht.
  Der Plan läuft nach seiner letzten Zeile im Kreis; sicher ist das nur mit dieser Prüfung, sonst holte eine
  vorgestellte Uhr alle künftigen Wochen auf einmal.
- C4: Zwischenwerbung nach einem Tod in der Woche wie nach einem normalen Run (sonst wären Wochen-Runs ein
  kostenloses „Werbefrei“).
- C5: Der Skin der Woche (Signalfeuer) war zuerst ohne Bonus. Am 09.12.2026 hat der Nutzer das geändert: Er gibt jetzt
  +5 % Schaden und +5 % HP (§31).
- Festlegungen des Leads: Ein aufgegebener Run zählt für die Stufen wie ein Tod und geht nie online. TURBO-HORDE lässt
  die Bosse und den Sprint des Dashers aus. ELITE-JAGD verdreifacht mit den Elites auch deren Heil- und Magnet-Drops,
  nie Credits. Wochen-Runs zählen wie die Daily für Rekorde, Missionen, Meisterschaft, Pass, Erfolge und
  Zonen-Freischaltung, nicht aber für `dailyRuns`.

**Mutatoren** (`CONFIG.weekly.mutators`, Reihenfolge `order`; Namen und Texte über `t()`, Englisch in `en-config.js`):

| Mutator (Id) | Regel (`world.rules`) | Englisch |
|---|---|---|
| EINZELKÄMPFER (`single`) | `weaponSlots: 1`, nur die Startwaffe | LONE FIGHTER |
| ELITE-JAGD (`elite`) | `eliteMul: 3`, dreimal so viele Elites | ELITE HUNT |
| TURBO-HORDE (`turbo`) | `enemySpeed: 1.2`, Gegner und ihre Geschosse 20 % schneller | TURBO HORDE |
| GLASKANONE (`glasscannon`) | `damage: 1.75`, `maxHp: 0.6` | GLASS CANNON |

Eine Mutator-Id wird gespeichert (Bretter der Woche, Planprüfung am Server) und ändert sich nie. Eine andere Zahl
heißt eine neue Id, nie eine geänderte, denn ein Run der letzten Woche wird noch nach ihr beurteilt. Eine
Mutator-Id ist nie eine Relikt-Id.

**Plan** (`CONFIG.weekly.rotations`, `src/meta/weekplan.js`, rein): 26 Zeilen vom 07.12.2026 bis 31.05.2027, je
`{ week, characterId, zoneIndex, mutators, minVersion: '2.2.0' }`. VEX und NOVA haben je 9 Zeilen, KRAIT 8; je Zone
sind es 9 / 9 / 8, Zone 4 kommt nicht vor, darunter neun Paare von Mutatoren; EINZELKÄMPFER steht nur in Zone 1. Die
Zeilen sind nach der Messung L (09.12.2026, `tools/balance/weekly.mjs`) neu gesetzt: In jeder Zeile schafft ein guter
Bot den Zonen-Boss (Stufe 3) in 11 bis 32 von 32 Runs. Vorher schaffte er ihn in 11 von 26 Zeilen nie oder fast nie,
darunter jede Woche in Zone 4. `weekPlan(week)` gibt die geprüfte Zeile der Woche zurück
(null für einen ungültigen Schlüssel, eine Woche vor Zeile 1 oder eine kaputte Zeile). Nach der letzten Zeile spielt
eine Woche die Zeile `(Wochen seit Zeile 1) mod (Zeilenzahl)`, aber nur, wenn der Plan keine Lücke hat. Weitere
Helfer: `weekKeyOf`, `isWeekKey`, `msUntilNextWeek`, `weekSeed` (`'weekly-' + week`, zugleich der Name des Bretts),
`weekOfSeed`.
**Checkliste für Planzeilen** (Risiken R9, R10):
- Zeilen nur anhängen, nie ändern oder löschen: Das Brett einer Woche und die Prüfung am Server hängen an ihr.
  `tests/weekly-plan.test.mjs` hält die Zeilen fest.
- Angehängte Zeilen ändern, welche Zeile eine spätere Kreis-Woche spielt. Der Worker bündelt `weekplan.js`, also geht
  er vor dem ersten Montag neuer Zeilen live. Weicht sein Plan vom Plan einer App ab, lehnt er deren Wochen-Runs mit
  `week` ab, und die Liste zeigt den Hinweis `plan`.
- `minVersion` je Zeile ist die erste App-Version, die alle Mutatoren der Zeile kennt. Die App selbst muss mindestens
  diese Version tragen, sonst lehnt der Server jeden ihrer Wochen-Runs ab (Prüfung N1, 09.12.2026: der Stand hieß noch
  2.1.4). Die DEV-App geht nie online und zeigt das nicht; der Test dazu kommt mit der Anhebung auf 2.2.0.
- Fehler der Woche heißen `week`, `path` oder `relic`, nie `version`: Sonst erzwänge der Update-Hinweis (E, §36) ein
  Update.

**Simulation** (`src/game`, rein): `createWorld({ weekly: { week, mutators, pay, payZone } })` legt `world.weekly = { week,
mutators }` an. Dazu kommen `world.daily = false`, Heat 0, `meta` null und `world.rules = buildWeekRules(mutators)`
(Id `'week:' + ids`, `creditFill: false`, neu die neutralen Schlüssel `eliteMul` 1 und `enemySpeed` 1). Ein Relikt
wird ignoriert, und `mods.pay` wird auf 0,05–1 begrenzt. Liegt `payZone` unter der Zone der Woche, ist `mods.bossPay`
höchstens so groß, dass der Zonen-Boss nicht mehr zahlt als der Boss von `payZone` (fehlt `payZone`, wie in den
Werkzeugen, bleibt es beim Wert der Zone). Die Daily ignoriert `weekly`; ein ungültiges `weekly` gibt
einen normalen Run (`main.js` startet so einen nie). `getRunSummary` setzt `weekly` (die Woche) und `mutators` (eine
Kopie), nie `relic`. Normale und Daily-Summaries sind unverändert, ihre Schlüssel-Liste ist festgehalten. Karten
lassen sich in der Woche nicht per Werbung neu mischen. Fluss-Münzen und Elite-Bonus laufen über `dropCredit`, damit
`mods.pay` greift; bei `pay` 1 ist das bitgleich. ELITE-JAGD teilt die Chance auf den Elite-Credit durch `eliteMul`,
der Wurf bleibt.
**Snapshots:** `restoreWorld` setzt nur einen Wochen-Run fort, den `createWorld` so hätte bauen können. Ein Snapshot
ohne den Schlüssel bekommt `weekly` null, wie bei `rules`; sonst endete jeder ältere normale Run als Tod.
**Credits:** Gemessen wird wie mit wie (`tests/weekly-sim.test.mjs`). Bei A extrahiert jeder Run bei 4:00, und die
Münzen am Boden zählen auf beiden Seiten. Bei B läuft der Gott-Modus bis zum goldenen Portal oder bis 10:00.
Höchstwerte nach der Messung L: Auszug bei 4:00 1,039 ×, bei 2:00 1,023 ×, gleich endende Runs (Zonen-Boss auf beiden
Seiten oder auf keiner) 1,110 × gegen den Run ohne Mutator; die Grenze ist 1,15 ×.

**Meta** (`src/meta/weekly.js`, rein):
- `weeklyInfo(now)`, `weeklyWeekOf`, `weeklyPay`, `weeklyPayZone` (die höchste offene Zone, höchstens die der Woche),
  `weeklyClockOk` (Schlupf `CONFIG.daily.clockSlackMs`),
  `weeklyStatus`, `weeklyBoard`, `weeklyBest`.
- `weeklyTierOf(summary)` (Ziele in `CONFIG.weekly.goals`): Stufe 1 ist ein Run ab 60 s; Stufe 2 heißt 4:00 überlebt
  oder ab dem 3. Portal extrahiert; Stufe 3 heißt den Zonen-Boss besiegt.
- `recordWeekly(profile, summary, now)` (aus `progression.applyRunResult`, vor den Erfolgen) trägt den Versuch ins
  Brett der Woche ein. Neu erreichte Stufen zahlt es kumuliert und je Woche einmal in `bonusCredits`: 100 / 150 / 250
  Credits und dieselben Pass-XP, höchstens 500 je Woche, ohne `shop.zoneReward`. Gezahlt wird nur, wenn der Run genau
  zur Planzeile seiner Woche passt (Runner, Zone, Mutatoren in Reihenfolge, Heat 0), wenn die Woche ≥
  `lastRewardWeek` ist und wenn sie noch im Verlauf liegt (`historyWeeks` 8). Eine schon gebuchte `runId` ändert
  nichts. CREDITS VERDOPPELN und der Booster wirken nur auf `reward.credits`, nie auf die Stufen.
- Spielstand: `src/meta/profile.js` bleibt unverändert. `normWeekly` kennt seit 2.1 `lastRewardWeek`, `tierWeeks` und
  `weeks{tier, best, runs, board}`. Neu sind der Erfolg `weekly4` „Wochenheld“ (Statistik `weeklyTier3` =
  `tierWeeks[2]`, 4 Wochen, Skin `beacon` „Signalfeuer“) und der Skin, jeweils am Ende ihrer Liste. Profil-Version 5
  kommt erst mit 2.2 heraus, darum brauchen beide keinen eigenen Schritt. Nach dem Release braucht jede Änderung an
  diesen Listen einen (§29, §37).
- Anzeige: `views.weeklyModel`, `views.weeklyResultModel` (je Stufe `paidNow`, `earlier`, `statusText`) und
  `menuModel().weekly`.

**Server** (KRITISCH; Deploy nur mit OK des Nutzers):
- v1 bleibt unverändert (`checkRun`, `toRun`, `boardsFor`). Ein Golden der Urteile, aufgenommen auf dem Stand von
  2.1.4, hält das fest: `tools/make-ranking-verdicts.mjs` und `tests/fixtures/ranking-verdicts-v1.json` mit 5271
  `checkRun`, 250 `toRun`, 91 `boardsFor` und 119 `currentBoard`. `MIN_VERSION` bleibt 2.0.1.
- `src/meta/ranking.js`, neu:
  - `toRunV2` und `isV2Run`.
  - `checkRunV2`. Eine Woche prüft es so: die Woche ist diese oder die letzte, oder die nächste ab
    `CONFIG.daily.clockSlackMs` (5 Minuten) vor ihrem Montag, denn so weit darf die Uhr des Geräts vorgehen
    (`weeklyClockOk`, Prüfung L1); `endedAt` liegt nicht vor dem Montag der Woche minus demselben Spielraum (L2), nach
    hinten gibt es keine Grenze (ein fortgesetzter Run endet später). Damit hängt ein Urteil des Servers an
    `CONFIG.daily.clockSlackMs`: Wer es ändert, hebt `MIN_VERSION` mit an wie bei jedem `daily.*`; die Zeile passt zu
    `weekPlan`; die
    Version ist ≥ `minVersion`; Heat 0, keine Daily, kein Relikt. Sonst lautet der Fehler `week`. Bretter:
    `['weekly-' + week]`; markiert wird mit der Hüllkurve der Daily × `WEEKLY_LIMITS`. Ein Relikt prüft es so: die Id
    steht in `RELIC_LIMITS`, keine Daily, keine Woche. Sonst lautet der Fehler `relic`. Brett: `['alltime']`; Boss-,
    Mini-Boss- und Portal-Zeiten kommen aus `buildRules(relic)`. Jeder andere Modus gibt `path`.
  - `isBoard` und `currentBoard` kennen `weekly-<Montag>`.
  - Grenzen, gemessen mit ehrlichen Bot-Runs (`tools/balance/weekly.mjs`, gleicher Bot wie in den Tests,
    `tests/ranking-bot.mjs`). Jeder Run wurde an seinem Ende und zu jeder Sekunde als Tod beurteilt, bei offenem
    Portal auch als Extraktion. `WEEKLY_LIMITS` ist 1 für alle vier Mutatoren. In 1664 Wochen-Runs (26 Zeilen,
    4 Strategien, 16 Seeds, Zeilen der Messung L) wurde keiner markiert; höchstens 0,875 der Punkte-Linie, 0,60 der
    Kills und 0,46 der Level. 1 ist die Untergrenze (`limitsOf` nimmt keinen Faktor unter 1), und ein Run 3 % über der Linie der Daily
    ist in jeder Woche markiert. `RELIC_LIMITS`: Glasherz und Eine Waffe 1, Sturmfront Punkte 1,1, Zeitdruck Punkte
    1,15 (gemessen 0,987 bzw. 1,031 der normalen Linie). So bleibt jedes gelistete Relikt bei höchstens 0,902 seiner
    Linie, etwa 10 % Luft wie ein normaler Run. Stille fehlt (LONG_RUN, siehe §37). `tests/ranking.test.mjs` spielt
    82 ehrliche Wochen- und Relikt-Runs und hält beide Tabellen fest.
  - Abgewogen (Prüfung L3): Das Relikt meldet der Client selbst. Ein erfundener Run mit der Marke Zeitdruck hat darum
    15 % mehr Raum, bevor er markiert wird: höchstens 143.750 statt 125.000 Punkte auf ALLZEIT. Das beste ehrliche
    Ergebnis liegt bei etwa 96.000, und Platz 1 hätte ein Fälscher schon mit 125.000; eine neue Art von Angriff ist
    das nicht.
- Worker:
  - `POST /v2/scores` hat dieselbe Anmeldung, dieselben Fenster und Budgets und dieselbe Doppel-Regel wie v1.
    `insertScore` und `insertExtra` laufen in einem Batch.
  - `POST /v1/scores` mit einem Merkmal antwortet 422 `path`.
  - Jede Antwort von top, me und scores trägt `api: 2`, auch Fehler und 429. Jede Antwort von top trägt außerdem
    `now`, die Zeit der Anfrage (M1); gespeichert wird es nie, die Liste in `list_cache` behält ihr `at`.
  - Bedient werden die letzte, diese und die nächste Woche. Die Liste einer Woche nennt ihre Planzeile, und jede
    Zeile nennt ihr Relikt (LEFT JOIN).
  - `DELETE me` löscht `score_extra` vor `scores` im selben Batch.
  - `sweepLists` räumt Wochen-Listen auf, die älter als die letzte Woche sind.
- Migration `backend/migrations/0003_weekly.sql` (wiederholbar, kein ALTER): `CREATE TABLE IF NOT EXISTS
  score_extra`, ein Index auf `week`, `DELETE FROM list_cache`. Die Tabelle erfüllt den Zweck von `scores.challenge`
  aus `PLAN-2.1.md` §1: Die Moderation ordnet einen Run seinem Brett zu.
- Client (`src/services/online-board.js`):
  - Wochen- und Relikt-Runs liegen in der eigenen Outbox `voidrunners.lbOutbox2`. Gesendet wird an `/v2` erst, wenn
    der Server `api: 2` gemeldet hat (`voidrunners.lbApi`).
  - Ein 404 setzt `api` auf 1. Der Run wartet dann (höchstens 14 Tage) und geht nie über v1. Ein Run mit Merkmal in
    der alten Outbox zieht beim Laden in die neue um.
  - Warten Runs in der Outbox 2 und ist `api` noch 1, fragt `flush()` selbst die öffentliche Top-Liste ab (eine Zeile,
    höchstens alle 15 Minuten, `API_PROBE_MS`). Sagt die Antwort `api: 2`, gehen die Runs im selben Durchgang raus
    (Prüfung L7). Sonst warteten sie nach dem Update oft Stunden: Die Rangkachel fragt nur alle 6 Stunden, und die
    Datumsprüfung einer Woche ist eine eigene Anfrage von `main.js`.
  - `trim2` behält den besten Relikt-Run und den besten Wochen-Run dieser und der letzten Woche.
  - `top()` liefert `{ entries (mit relic), plan, at }`.
  - Damit trägt auch ein alter oder zurückgesetzter Worker nichts in ALLZEIT ein (Risiko R1).
- Reihenfolge (bindend, `backend/README.md` „2.2 (Wochen-Herausforderung): Server-Update“): Sicherung, dann `0003`, dann
  der Worker, dann das Spiel. Der Worker von 2.2 geht nie vor `0003` live, denn ohne die Tabelle antwortet die Liste
  mit 500. Ein Worker von 2.1 läuft auf einer Datenbank mit `0003` weiter. Die Pflege-Abfragen des README halten
  Wochen-Runs aus `alltime`.

**Rückweg** (Risiko R3, wie B-SEC-1 in §37): 2.1.x kennt weder Woche noch Relikt. Findet es einen von 2.2
gespeicherten Wochen- oder Relikt-Run (Snapshot oder wartender Tod), bucht es ihn als normalen Tod über v1 mit der
Version 2.2.0, und der Worker kann das nicht erkennen. Ein Notfall-Rollback-Build muss darum die Sperre für `relic` und
`weekly` in `queueOnline` mitbringen. Die Web-Demo wird nach 2.2 nie auf eine ältere Version zurückgesetzt.

**main.js** (KRITISCH: Credits, Werbung, Snapshots, Weg in die Rangliste):
- `startWeeklyRun(onFail, opts)` startet die Zeile der Woche (`weeklyInfo`): Runner, Zone und Mutatoren, Heat 0, `meta`
  null, alle Attacken auf Stufe 1 (`runLockedAbilities(profile, true)`), kein Relikt, `world.daily` false. Liegt
  `weeklyPay` außerhalb von (0, 1] oder ist `weeklyPayZone` keine ganze Zahl, startet nichts; `startRun` reicht beide an
  `createWorld` weiter. `enterRun` merkt sich die Woche (`runWeekly`), auch für einen
  fortgesetzten Run.
- Die Uhr des Servers (`serverNow`) ist seit der Sicherheitsprüfung (M1, 09.12.2026) `now` aus der Antwort der
  Top-Liste, also die Zeit der Anfrage. Vorher las sie `at`, den Zeitpunkt, an dem die gespeicherte Liste gebaut wurde
  (bis zu einer Stunde alt). Kurz nach 00:00 UTC stand eine Liste von 23:30 so in einem anderen Tag oder einer anderen
  Woche als ein ehrliches Gerät, und Daily wie Woche lehnten den Start bis zu eine Stunde ab; die Daily hatte das seit
  2.1.2. Ein Worker vor 2.2 schickt kein `now`, dann gilt `at` wie bisher: Behoben ist es erst mit dem Worker von 2.2.
- Datumsprüfung (C3): Vor dem Start fragt die App die Uhr des Servers (`serverNow`, wie die Daily), einmal je Sitzung
  und wieder nach jeder Rückkehr in die App (`forgetWeeklyClock` in `leaveApp` und `onLifeShow`). Dazwischen gilt die
  Prüfung, solange die Geräteuhr mit `performance.now()` mitläuft (Schlupf `CONFIG.daily.clockSlackMs`) und
  `weeklyClockOk` stimmt. Ohne Antwort oder ohne Endpunkt startet keine Woche („Woche braucht Internet – das Datum wird
  geprüft“), bei falscher Uhr kommt der Hinweis der Daily. Eine Antwort, die erst nach dem Verlassen der App eintrifft,
  zählt nicht (`weeklyEpoch`). Dev-Hosts und der Bot nehmen die Geräteuhr. `serverNow` wartet bis zu 6 s. Fragt die
  App den Server wirklich und hat er nach `WEEKLY_HINT_MS` (700 ms) noch nicht geantwortet, zeigt sie „Datum wird
  geprüft …“. So wirkt der eingefrorene Run eines NEUSTART nie wie ein Hänger. Eine schnellere Antwort, eine noch
  gültige Prüfung oder ein Verlassen der App zeigt nichts.
- NOCHMAL spielt dieselbe Woche. Ist sie inzwischen vorbei, öffnet sich das Fenster auf der neuen. NEUSTART in der Pause
  lässt den Run eingefroren, solange der Server gefragt wird; eine Absage bringt die Pause zurück, eine vorbei gegangene
  Woche den Hinweis „Neue Woche – starte sie im Menü“.
- Kein Wiederbeleben und kein Neumischen per Werbung; nach einem Tod kommt die Zwischenwerbung wie nach einem normalen
  Run (C4). Portal: Heat bleibt, Marke WOCHE (`weeklyPortalModel`). Die HUD-Punkte zählen wie in der Daily, die Pause
  zeigt „Bestwert der Woche“ (`weeklyBestNow`), das Ergebnis die Karte aus `views.weeklyResultModel`.
- `onlinePath(summary)` wählt den Weg in die Rangliste. `v1` gilt ohne Merkmal: Normale und Daily-Runs gehen byte-gleich
  wie vorher. `v2` gilt für einen Wochen-Run, der genau seine Planzeile spielt, und für einen Relikt-Run, dessen Relikt
  in `RELIC_LIMITS` steht (bei jeder Buchung gelesen). Jeder andere Run bleibt auf dem Gerät. `queueOnline` bleibt der
  einzige Weg, auch für `bookLostRun` und `creditPendingDeath`; aufgegebene Runs gehen wie bisher nie online.
- Rangliste: Der Reiter WOCHE erscheint erst bei `api` 2 und mit einer Planzeile der Woche. Weicht die Zeile, die der
  Server mitschickt, von der eigenen ab (`samePlanRow`, alle sechs Felder), zeigt die Liste den Hinweis `plan` statt
  Einträgen. Die Menü-Kachel DAILY leuchtet für die Woche nur, solange die Woche gezeigt wird.
- Dev (`DEV_CHEATS`): `__vr.startWeekly(week?)`, `__vr.weekly()` und `?week=JJJJ-MM-TT` starten ohne Datumsprüfung.
  Solche Runs tragen das runId-Präfix `devweek-` und gehen nie online, auch nicht über einen Snapshot oder einen
  wartenden Tod.
- Debug-Taste F „Test-Woche“ (`debugTestWeek`, nur im Menü), für den Handy-Test: Die DEV-APK hat weder `?week=` noch
  `window.__vr`, und ihre echte Woche ist nur eine Zeile. Jeder Druck zeigt und spielt die nächste Planzeile nach der
  echten Woche (`testWeeks`). Liegt die echte Woche schon auf der letzten Zeile oder danach, kommt die nächste Runde
  des Plans. Nach der letzten Test-Woche gilt wieder die echte Woche mit ihrer Datumsprüfung. Ein offenes DAILY-Fenster
  springt sofort auf die gewählte Woche. Test-Wochen spielen wie die Dev-Runs (`devweek-`, ohne Datumsprüfung, nie
  online) und werden nie gespeichert. Ihre Runs bucht `recordWeekly` aber wie jede Woche auf den Spielstand: Eine
  künftige Woche schiebt `lastRewardWeek` nach vorn, danach zahlt die echte Woche keine Stufen mehr. Darum wird die
  echte Woche zuerst geprüft (`TESTANLEITUNG-2.2.md`, C Punkt 11). Die DEV-APK hat ihre eigene App-Id (`.dev`) und
  damit ihren eigenen Spielstand; der Spielstand aus dem Play Store bleibt unberührt.

**UI** (`src/ui`):
- DAILY-Fenster (`daily.js`): Reiter DAILY | WOCHE, erst mit `model.weekly` und `onPlayWeekly`. Der Reiter WOCHE hat
  einen pinken Akzent, das Medaillen-Symbol und den Chip `n/3`. Er zeigt die Runner-Karte, die Mutatoren, den
  Countdown, die Regel-Zeile, die drei Stufen, die Bestenliste der Woche und die Punkte. SPIELEN spielt den offenen
  Reiter. Ohne Woche ist das HTML byte-gleich zu vorher.
- Menü: Der Punkt der DAILY-Kachel leuchtet auch für eine ungespielte Woche.
- Ergebnis: eine Karte WOCHEN-ERGEBNIS, je Stufe „+N Credits + N Pass-XP“, „schon erhalten“ oder „–“.
- Rangliste: ein dritter Reiter WOCHE (Reiter in Dritteln), ein Relikt-Chip je Eintrag, der Hinweis `plan`.
- Pause: „Bestwert der Woche“. Portal: die Marke WOCHE, „Heat bleibt“.
- Im Querformat sitzt SPIELEN in der festen Fußzeile. Der Reiter WOCHE steht dort in zwei Spalten, und jede Zeile ist
  so hoch wie ihr Inhalt (`grid-auto-rows: max-content`). Beim Browser-Check am 09.12.2026 lag sonst bei 740 × 360 die
  Runner-Karte über dem Countdown, weil der scrollende Körper dem Raster keinen freien Platz lässt.

**Tests:**
- Simulation und Meta: `tests/weekly-plan.test.mjs`, `tests/weekly-sim.test.mjs`, `tests/weekly-meta.test.mjs`,
  `tests/weekly-flow.test.mjs` (echte Runs jeder Planzeile durch `applyRunResult`, gebuchte Credits =
  Run + Stufen + Erfolge + Missionen), `tests/snapshot.test.mjs` (Fortsetzen je Mutator).
- Server: `tests/ranking.test.mjs` (mit Golden), `tests/lb-backend.test.mjs` (Worker, Migration, Kontingent, `now`
  in jeder Top-Antwort, die Wochengrenze von `checkRunV2` (L1, L2), die SQL-Blöcke „Freigeben“ und „Entsperren“ aus `backend/README.md` so ausgeführt, wie sie dort
  stehen), `tests/online-board.test.mjs` (Outbox 2, api, 404, die eigene Abfrage nach `api`).
- UI: `tests/weekly-ui.test.mjs`, `tests/ui-screens.test.mjs`.
- App: `tests/weekly-app.test.mjs` (die echte App im Kindprozess mit gespieltem Server: Start aus dem Reiter,
  Datumsprüfung offline, mit falscher Uhr und nach der Rückkehr, NOCHMAL, Werbung, Outbox 2 bei `api` 1 und 2,
  Buchungswege, Bretter, Hinweis `plan`, Fortsetzen, Dev-Runs) und `tests/app-flow.test.mjs` (Relikt-Runs warten auf
  `/v2`, nie über v1).

## 39. 2.2 – Der Abgrund (A)

Gebaut am 09.12.2026 im Zweig `claude/void-runners-2-2-bf3df9` (noch nicht am Handy geprüft), in drei Stufen: A1
Simulation, Meta und Server, A2 App und Bildschirme, A3 Doku und Prüfung. Plan: `PLAN-2.2.md` §1 (Bauplan, 13
Punkte), Empfehlungen 1a–8 vom Nutzer angenommen. Der Abgrund ist der Endlos-Modus für alle, die TEMPEST besiegt
haben:
- Alle 120 s geht es eine Tiefe hinab.
- Am Ende jeder fünften Tiefe kommt ein Wächter.
- Danach steht 30 s ein goldenes Portal offen. Es ist der einzige Ausgang.

Kein Modus zahlt mehr als ein normaler Run. Der Lohn sind die Tiefe, Titel, Rahmen, ein Skin und eine eigene
Rangliste.

**Entscheidungen** (`DECISIONS.md`):
- **Freischaltung:** `profile.zoneBest[3].cleared`, derselbe Wert wie beim Erfolg „Sturmbrecher“; kein eigener
  Zähler.
  - Die erste Freischaltung setzt `reward.abyssUnlocked` und den Hinweis „DER ABGRUND ist offen“ (einmal).
  - `selected.abyss` gilt nur, solange der Abgrund offen ist.
- **Was gilt:** Shop, Kernboost, Fähigkeiten, Arsenal, Skin-Bonus, Missionen sowie Pass- und Meisterschafts-XP.
- **Was nicht gilt:**
  - Heat: Der Run spielt Zone 4 auf Heat 0 (`world.mods = heatMods(zones[3], 3, 0)`), die Heat im Profil bleibt.
  - Relikte.
  - Zonen: `zoneBest`, die Zonen-Freischaltung, Zonen-Erfolge und die Mission `zoneExtractions` zählen ihn nie.
- **Credits:**
  - Höchstens `creditCap` 600 je Run, so viel wie ein starker Zone-4-Run auf Heat 0.
  - Jeder Credit zählt beim Gutschreiben × `pay` 0,7.
  - Der Ausstieg behält alles, ein Tod den Rückhalt wie sonst (30 %, mit Tresor bis 50 %).
  - Booster und CREDITS VERDOPPELN rechnen danach wie nach jedem Run.
  - Gemessen bringt der beste Ausstieg (nach dem ersten Wächter) etwa die Hälfte von Zone 4 je Minute (0,51 / 0,52).
  - Pass- und Meisterschafts-XP liegen je Minute höchstens 3 % über Zone 4.
- **Lohn:**
  - Erfolge `abyss5`, `abyss10`, `abyss15`, `abyss20` (stat `abyssDepth`) geben die Titel Taucher, Tiefgänger,
    Schattenläufer und Abgrundläufer.
  - Die Rahmen Bronze, Silber, Gold und Meister (`CONFIG.abyss.frames`, die Meisterschafts-Rahmen) folgen aus der
    besten Tiefe.
  - `abyss25` gibt den Skin `abyssal` „Tiefenrausch“ mit +10 % Fläche, nie in der Daily oder der Woche (§31). Er ist
    nicht stärker als Weltenbrecher.
  - Die Texte der Rahmen stehen in `src/meta/frames.js` (`FRAME_TEXT`), für Meisterschaft und Abgrund gemeinsam:
    eigenes Modul, weil `profile.js` → `abyss.js` → `mastery.js` → `profile.js` sonst einen Kreis schlösse.
- **Rangliste:**
  - Ein eigenes Brett `'abyss'`, nur über `POST /v2/scores` (Outbox 2, erst bei `api: 2`).
  - Wert `depth × 10000 + min(9999, time)`: die beste Tiefe zählt, bei Gleichstand die längere Zeit.
  - Keine neue Migration: Es reicht 0003 aus B/C.

**Werte** (`CONFIG.abyss`; was jeder Wert tut, steht im Kommentar darüber):

| Wert | Stand | Bedeutung |
|---|---|---|
| `every` / `block` | 120 / 5 | s je Tiefe; ein Wächter am Ende jeder 5. Tiefe. **Server-gekoppelt** |
| `curve` (ab Tiefe 5) | HP 1,2, Schaden 1,08, Rate 1,05 (≤ 1,6), Menge 1,02 (≤ 1,1), Tempo 1,02 (≤ 1,2) | je Tiefe hoch n |
| `late` | ab Tiefe 22: × 1,35 HP / 1,15 Schaden je Tiefe | hält Rekord-Runs nahe einer Stunde |
| `maxAlive` | 480 | Regler für alte Handys (die Engine-Grenze bleibt) |
| `bosses` / `boss` | OVERSEER, SANDWURM, VOID-HERZ, TEMPEST im Kreis; je Block HP +50 %, Rate +10 %, Schaden +25 % | auf den Zone-4-Werten von 2.1.2 |
| `mini.repMax` | 3 | Mini-Boss zu Beginn jeder Tiefe außer der ersten eines Blocks |
| `stormFrom` | 16 | der Ion-Sturm in voller Stärke |
| `creditCap` / `pay` | 600 / 0,7 | siehe oben |
| `music` | zone1…zone4 | ein Stück je Block, der Reihe nach |

**Messung** (W, 09.12.2026, `tools/balance/abyss.mjs`, `A-MESSUNG.md` im Notizordner der Sitzung):
- 300 ehrliche Bot-Runs: vex / nova / krait × volle und halbe Ausrüstung × 20 Seeds, dazu 10 starke Seeds je Runner,
  2 Familien.
- Volle Ausrüstung: Median Tiefe 16, P90 24, Tiefe 25 in 7,5 %, höchstens 27.
- Halbe Ausrüstung: Median 10, Tiefe 5 in jedem Run.
- Jeder Run bleibt bei höchstens 600 Credits und höchstens 473 Gegnern.
- Wie schwer es sich anfühlt, entscheidet der Nutzer beim Handy-Test.

**Simulation** (`src/game/abyss.js`, rein):
- `createWorld({ abyss: true })` (oder `{ abyss: { dev: true } }`) legt `world.abyss` an: `depth`, `clock`, `gate`,
  `bosses`, `minis`, `cap`, `capHit`, `stormOn`, die Faktoren `f` und `dev`. Dazu kommen Zone 4 auf Heat 0, `world.zone` als Mischzone (die
  Gegner aller vier Zonen, kein Zonen-Boss, kein eigener Sturm), kein Relikt, keine Woche und keine Daily.
- Zufall nur aus `world.rngAbyss` (Fork `'abyss'`). Normale Runs bleiben bitgleich, die Goldens unverändert.
- **Uhr:** `updateAbyss` zählt die Tiefen und steht, solange ein Wächter lebt. Am Ende eines Blocks öffnet sie das
  Tor: Ereignis `abyssGate`, dann `spawnBoss` (Art 2), der Wächter wartet auf einen freien Boss-Platz. Nach seinem
  Tod (`abyssBossDown`) beginnt die nächste Tiefe, und das goldene Portal steht 30 s offen. Ein Ausstieg geht also
  nur bei Tiefe 5k + 1.
- **Ereignisse:** `abyssDepth` (jede neue Tiefe), `abyssGate`, `abyssCap` (einmal, wenn der Deckel erreicht ist).
- **Credit-Deckel:**
  - Jede Credit-Quelle bucht über `bankCredits(world, n)`: Münze, Cache, Truhe, Credit-Karte, Boss-Beute und
    `cheats.addCredits`.
  - Dort wirken Deckel und `pay`. Ein ungültiger Betrag (NaN, ±Infinity, ≤ 0, keine Zahl) bucht 0 (Prüfung L-S1).
  - Am Deckel fällt keine Münze mehr und keine Credit-Karte. Münzen und Caches auf dem Feld verschwinden
    (`clearCoins`, Prüfung L-S2), Truhen, XP und Reparatur-Kits bleiben.
  - Eine Truhe zahlt nur den Rest, danach 0, öffnet aber ihr Angebot weiter.
- **Test-Runs:** Jeder Cheat in einem Abgrund-Run setzt `abyss.dev` (`markTest` in `cheats.js`, Prüfung N-S1); der
  Test verlangt jeden Export von `cheats.js` in seiner Tabelle. Ein normaler Run bekommt nie einen Abgrund-Block.
- **Summary:**
  - `abyss` (die Tiefe), `abyssBosses`, `abyssCap` und, nur bei einem Test-Run, `abyssDev`. Der Ausstieg ist
    `extracted` wie sonst.
  - Normale, Daily-, Wochen- und Relikt-Summaries sind unverändert.
- **Snapshot:**
  - `world.abyss` steht im Snapshot. `restoreWorld` prüft ihn mit `abyssWorldOk` und `miniScaleOk` (Skalen, die die
    Simulation aus der Tiefe so gebaut hätte); passt etwas nicht, gibt es null zurück.
  - `SNAPSHOT_VERSION` bleibt 1.
  - Ein Snapshot, der vor dem Fix L-S2 gespeichert wurde (Deckel erreicht, Münzen noch auf dem Feld), läuft weiter;
    seine Münzen buchen 0.

**Meta** (`src/meta/abyss.js`, rein):
- **Ein Marker, eine Regel:** `ABYSS_MARKERS` und `hasAbyssMarker(s)`. Ein Run ist ein Abgrund-Run, sobald einer der
  Schlüssel `abyss`, `abyssBosses`, `abyssCap`, `abyssDev` oder `depth` einen Wert hat (nicht `undefined` oder
  `null`).
- **Was in `applyRunResult` daran hängt:**
  - der Deckel `min(kept, 600)`;
  - die Heat bleibt unverändert;
  - keine Zonen-Freischaltung, kein `zoneBest`, kein Relikt.

  Diese Regeln hängen nie an einer gültigen Tiefe (Prüfung L-A1: Ein kaputter Marker darf nicht durchfallen).
- **Buchung:**
  - Nur eine gültige Tiefe (`isAbyssSummary`) bucht `recordAbyss` (`profile.abyss = { best, time, runs, exits }`) und
    `reward.abyss`; sonst bleibt `reward.abyss` null, und das Ergebnis zeigt keine Karte.
  - `PROFILE_VERSION` bleibt 5 (unveröffentlicht); 2.1.x behält unbekannte Felder.
- **Anzeige-Modelle:** `menuModel().abyss` (null, solange zu) und `abyssResultModel(reward.abyss)` in `views.js`.

**Server** (`src/meta/ranking.js`, `backend/src/worker.js`):
- **`checkAbyssRun` urteilt mit festen Regeln:**
  - Zeit ≥ 120 · (Tiefe − 1) − 2;
  - Wächter und Mini-Bosse passend zur Tiefe;
  - ein Ausstieg nur bei 5k + 1;
  - Zone 3, Heat 0, kein Relikt, keine Woche, keine Daily;
  - Tiefe 1…`depthMax` 200, Zeit ≤ `timeMax` 14400.
- **Flags** (der Run wartet auf die Moderation, er wird nicht abgelehnt):
  - Kills und Level über den gemessenen Linien `killsAt` / `levelAt` (Rate);
  - ein Run über `longRun` 4800 s;
  - `ABYSS_FLAG.DEPTH` (128) über Tiefe `depthFlag` 34.
- **`ABYSS_FLAG`** steht getrennt von `FLAG`; `FLAG` bleibt bei den 7 Bits von v1, das Urteils-Golden bleibt gleich.
- **Die Linien** stammen aus der Messung: Mit allen 300 ehrlichen Runs liegt keine Sekunde über 0,80 einer Linie.
  Die vorläufigen Linien hätten 279 von 300 markiert.
- **Worker:** `servedBoard('abyss')`; Top und eigener Platz wie bei jedem Brett. Moderation und Löschen:
  `backend/README.md`.

**App** (`src/main.js`):
- **Start:** `startRun` und `enterRun` mit `runAbyss`. START, NEUSTART und NOCHMAL spielen den Abgrund, solange
  `selected.abyss`. Wer eine Zone tippt, verlässt ihn.
- **Weg in die Rangliste:** `onlinePath` schickt einen Abgrund-Run nur nach `'v2'`, wenn alles passt:
  - Tiefe ganz und in 1…`depthMax`;
  - Zone 3, Heat 0;
  - keine Daily, kein Relikt, keine Woche;
  - kein `abyssDev`.

  Sonst bleibt er auf dem Gerät (null), nie v1. Die fünf Marker stehen dort ausgeschrieben (`weekly-app` führt
  `onlinePath` allein aus); ein Test in `app-flow` hält sie gleich mit `ABYSS_MARKERS`.
- **Ansagen:**
  - ein Toast je Tiefe;
  - beim Wächter das Boss-Banner mit eigenem Kicker „ACHTUNG – WÄCHTER DER TIEFE“, dem Namen und „Tiefe n“
    (`ui.showBossBanner(name, kind, title, kicker)`);
  - ein Toast am Deckel.
- **HUD:** Der Chip zeigt „TIEFE n“ mit Countdown, „WÄCHTER“ am Tor und danach das Portal. Die Lebensleiste des
  Wächters sagt „WÄCHTER“ statt „ZONEN-BOSS“ (`hud.setupBoss`: ein Zonen-Boss, dessen Leiste bei offenem Tor erscheint;
  das Merkmal hält bis die Leiste geht, denn ein später Treffer im Schritt schließt das Tor einen Frame früher).
- **Musik:** ein Stück je Block; jeder Wächter mit dem Boss-Stück seiner Zone (sonst `'boss'`), in den letzten 10 s
  vorab dekodiert.
- **Rangliste:** der 4. Reiter ABGRUND, nur bei `api ≥ 2` und offenem Abgrund, und der Rang-Toast „Platz n im
  Abgrund“.
- **Debug-Taste 0:** im Run eine Tiefe weiter (ein Test-Run), im Menü „Abgrund offen (Test)“ nur im Speicher.
- **Schnittstelle zu den Bildschirmen:** Normalisierer in `src/ui/models.js` (`normAbyssMenu`, `normAbyssResult`,
  `normAbyssPause`, `normAbyssRow`).

**Bildschirme:**
- Menü: die fünfte Kachel DER ABGRUND (Kicker ENDLOS, beste Tiefe und Zeit, Titel, Rahmen, NEU, nächster Titel).
  Während sie gewählt ist, zeigen der Heat-Regler „Heat gilt hier nicht“ und das Relikt-Feld „Im Abgrund ohne
  Relikt“. Ohne Freischaltung ist das Menü byte-gleich.
- Ergebnis: die Abgrund-Karte (Kicker „DER ABGRUND · TIEFE n“, Ausgestiegen oder Gefallen, beste Tiefe, Titel,
  Rahmen, nächster Titel, die Credit-Grenze nur bei `capHit`); bei einem Abgrund-Run keine Heat-Zeile, keine Zone und
  kein HEAT in der Unterzeile, keine Relikt-Marke. Daily und Woche haben Vorrang.
- Pause: „DER ABGRUND · TIEFE n“, am Tor dazu „WÄCHTER“, mit Bestwert „Beste Tiefe n“ (`is-ahead`, wenn der Run tiefer
  ist).
- Rangliste: Reiter in Vierteln (`is-4`); Zeilen „Tiefe n · m:ss“ mit Rahmen statt Punkten (`fmtDur` wie Kachel und
  Ergebnis, §14.1); die eigene Zeile mit Platz, Tiefe und Zeit. Zeilen ohne lesbare Tiefe fallen weg.
- Querformat: die Kachel in Spalte 3 über beide Zonenzeilen (`contain: size`, nimmt keine Höhe); START bleibt bei
  640/740/800 × 360 ganz sichtbar (Browser-Check 09.12.2026). Hochformat: eine eigene Zeile unter den Zonen; bei
  360 × 640 und 360 × 740 lag START schon vorher unter dem Rand (das Menü scrollt), die Kachel kostet 34 px.

**Checkliste für spätere Änderungen:**
- **Server-gekoppelt:** `CONFIG.abyss.every` / `block` und `ABYSS_LIMITS` liest das Urteil am Server.
  - Bis zum ersten Deploy von Worker v2 frei.
  - Danach nur noch lockerer: Ein längeres `every` oder eine strengere Linie lehnte ehrliche Runs älterer Versionen ab.
- **Snapshots über ein Update:** Ein Update, das `CONFIG.abyss` oder `zones[3]` neu stimmt, lässt einen vorher
  gespeicherten, unterbrochenen Abgrund-Run als null zurückkommen (Prüfung N-S2). Er wird dann gebucht, wie er
  gespeichert war: als verlorener Run mit seinen Markern (`tests/abyss-app.test.mjs`).
- **Neue Quellen:**
  - Jede neue Credit-Quelle im Abgrund bucht über `bankCredits`, sonst greifen weder Deckel noch `pay`.
  - Jeder neue Cheat ruft `markTest`; der Test erzwingt das.
- **R3, Rückweg-Build:** 2.1.x kennt den Abgrund nicht. Einen von 2.2 gespeicherten Abgrund-Run (Snapshot oder
  wartender Tod) buchte es als Zone-4-Run: eine Zonen-Bestzeit von 40 Minuten samt „Auge des Sturms“ und Skin, dazu
  ein normaler Run über v1. Ein Notfall-Rollback-Build muss darum `abyss` wie `relic` und `weekly` in `queueOnline`
  sperren und Abgrund-Snapshots und -Tode verwerfen (`backend/README.md`, „Rückweg“).
- **Bekannte Grenze (Prüfung R3-L1):** Wie bei den v1-Brettern vertraut der Server dem Client. Ein erfundener Run bei
  Tiefe 30–34 mit plausiblen Zahlen bekommt kein Flag. Neue Spitzenreiter im Abgrund deshalb in der Moderation
  ansehen (`backend/README.md`).
- **Beim Handy-Test prüfen:**
  - Ein Spieler, der stärker ist als der Bot, könnte in den ersten zehn Minuten nahe der Kill-Linie landen (Prüfung
    R3-N1, Anteil 0,78 bei 421 s). Ein markierter Run wartet auf die Freigabe.
  - Lange Runs auf alten Handys ab Tiefe 15 mit dem FPS-Overlay.
  - Die Dauer bis Tiefe 25 (≈ 50 Minuten).

**Tests:**
- Simulation: `tests/abyss-sim.test.mjs` (22), `tests/abyss-config.test.mjs` (4), `tests/snapshot.test.mjs`.
- Meta: `tests/abyss-meta.test.mjs` (23), dazu `meta`, `profile-2.1`, `saves`, `saves-2.0.4`, `relics-meta`,
  `balance-2.0.4`, `skin-bonus`.
- Server: `tests/abyss-ranking.test.mjs` (16, mit ehrlichen Bot-Runs, jede Sekunde geurteilt), `tests/lb-backend.test.mjs`,
  `tests/online-board.test.mjs`, `tests/ranking.test.mjs` (Golden).
- App: `tests/abyss-app.test.mjs` (20, die echte App im Kindprozess: auch ein fortgesetzter Test-Run und sein NEUSTART
  bleiben Test-Runs, die Pause am Tor, kein Rang-Toast ohne Verbesserung), `tests/app-flow.test.mjs`.
- Bildschirme: `tests/abyss-ui.test.mjs` (24, auch der Kicker des Banners escaped und die Lebensleiste des Wächters).

## 40. 2.2.1 – Skins in fester Ordnung

Gebaut am 09.12.2026 nach `PLAN-2.3.md` E (vom Nutzer am selben Abend angenommen, §8 Nr. 6). Bis 2.2.0 standen im Pass
erst die freien Skins (Stufe 10, 20, 30), dann die Premium-Skins (5, 15, 25, 30); darum kam Stufe 5 hinter Stufe 30.
Unter den Bonus-Skins waren Shop, Erfolg und Meisterschaft gemischt. Nur Anzeige: `SKIN_IDS`, `ownedSkins` und der
Spielstand bleiben in der Reihenfolge aus `CONFIG`, nichts wird gespeichert, kein Profil-Schritt.

**Abschnitte** (`cosmetics.SKIN_SECTIONS`, `skinSection(id)`):

| Abschnitt | Überschrift | Wer | Ordnung darin |
|---|---|---|---|
| `default` | keine | Werkslack, immer oben | – |
| `shop` | Shop | Skins für Credits | Preis, dann `CONFIG` |
| `pass` | Battle Pass | freie und Premium-Skins zusammen | Saison-Thema, Stufe, bei gleicher Stufe frei zuerst |
| `achievement` | Erfolge | Erfolgs-Skins | Reihenfolge der Liste ERFOLGE (`CONFIG.achievements`) |
| `mastery` | Meisterschaft | Meister-Skins | Runner für Runner (VEX, NOVA, KRAIT), dann die Ziele für alles |
| `exclusive` | Exklusiv | Starter-Chrom und die Skins für Geld | Starter-Chrom zuerst, dann `CONFIG` |
| `other` | Spezial | eine Quelle, die die Tabelle nicht kennt | `CONFIG` |
| `bonus` | Mit Bonus | jeder Skin mit Bonus | Summe der Anteile, auf sechs Stellen gerundet (der stärkste zuletzt), bei Gleichstand nach dem Abschnitt seiner Quelle und dessen Ordnung |

Heute haben alle vier Meister-Skins und beide Skins für Geld einen Bonus; Meisterschaft ist darum leer und fehlt in der
Liste, Exklusiv enthält nur Starter-Chrom. Am Ende der Liste stehen Großmeister, Neon-Geist und Sonnensturm (je 40 %).

**Anzeige:**
- `skinsView` liefert dazu `section` und `sectionText`, `normSkin` (`src/ui/models.js`) prüft beides.
- Der Shop (`src/ui/screens/shop.js`) setzt im Tab SKINS eine Überschrift `.vr-shop-sec` (`role="heading"`), wo der
  Abschnitt wechselt. Ein Modell ohne Abschnitte zeigt keine.
- Aussehen wie die Gruppen-Titel der Einstellungen; im Querformat über beide Spalten (`css/landscape.css`).
- Die Skin-Leiste im Menü (`views.menuSkins`) folgt derselben Ordnung, ohne Überschriften.

**Englisch:** Der Schlüssel `'Großmeister'` stand in `src/i18n/en-config.js` zweimal („Grand Master“ und „Grandmaster“);
im Objekt gilt der letzte. Der erste ist weg, das Spiel zeigt also weiter „Grandmaster“. Ein Test liest die Quelltexte
der Wörterbücher und lässt keinen doppelten Schlüssel mehr zu (`tests/i18n.test.mjs`).

**Tests:** `tests/skins-2.2.1.test.mjs` (Pass nach Stufe, Abschnitte, Ordnung je Abschnitt, Mit Bonus, Gleichstand
trotz Kommazahlen, Menü-Leiste, `normSkin`, Bildschirm im Fake-DOM, Kaufen und WÄHLEN mit Überschriften, CSS), angepasst
`tests/skins.test.mjs`. Gegenprobe: Alle elf neuen Tests (zehn dort, einer in `tests/i18n.test.mjs`) schlagen auf dem
Stand von 2.2.0 fehl; der Test zum Gleichstand auch auf 2.2.1 ohne die Rundung.

**Prüfung:** Die unabhängige Prüfung (09.12.2026) fand keinen Fehler im Code. Nach ihren Hinweisen ist die Bonus-Summe
gerundet (sonst sortiert 0,1 + 0,2 hinter 0,3), der Store-Text nennt den leeren Abschnitt Meisterschaft nicht mehr, und
die Käufe im Tab SKINS sind mit Überschriften getestet. Für den Handy-Test bleibt: Im Querformat lässt ein Abschnitt mit
ungerader Zahl von Skins neben seinem letzten Skin eine Lücke, zum Beispiel neben Werkslack ganz oben.

## 41. 2.3 – Der Abgrund, neu gedacht

Plan und Entscheidungen: `PLAN-2.3.md` (vom Nutzer am 09.12.2026 angenommen, §8). Gebaut im Zweig
`claude/mystifying-bardeen-8dff58` in Stufen: A (Look und Klang, `c63cf35`), S1 (Server-Regeln, `74483e7`), dann B/D/C
(Lasten, Pakte, Lohn). Der verbesserte Abgrund ersetzt den alten auf derselben Liste ABGRUND. Veröffentlicht als 2.3.0
(versionCode 20300) am 10.12.2026: zuerst der Worker, dann Web-Demo und App.

**A – eigene Stimmung (nur Darstellung und Ton; die Vorschau hat der Nutzer abgenommen):**
- **Musik:** eigene Suno-Songs `abyss1` (Tiefe 1–10), `abyss2` (11–20), `abyss3` (ab 21) und `warden` für jeden
  Wächter. Die Songs stehen in `CONFIG.abyss.music`, `musicDepths` 10 und `wardenMusic`; die Herkunft und die Befehle in
  `assets/music/TRACKS.md`.
  - Kann eine Datei nicht spielen, nimmt `main.js` (`abyssSongOf`) die Songs von 2.2 (`fallbackMusic`).
  - Nachgeladen wird nur das nächste Stück. Mit der Tiefe öffnet sich die Musik: Tiefpass und Bass
    (`audio.setMusicDepth`).
- **Look** (`CONFIG.abyss.look`, nur Darstellung):
  - Rissboden mit Leere statt des Neon-Gitters, jeder Block in eigener Farbe;
  - Fallstreifen, Dunkelheit ab Tiefe 6;
  - der Sturz in jede neue Tiefe mit Zeitlupe und Beben;
  - der Auftritt des Wächters: Alarm 3 s vorher, Licht aus, roter Puls, Brüllen;
  - Herzschlag unter 30 % HP und ein Sog-Ton.

  Simulation, Meta, Urteil und Spielstand lesen `look` nie (`tests/abyss-look.test.mjs`). Über der Dunkelheit bleiben
  Bosse, Telegraphen, Gefahren, Portal, alle Geschosse und die Randmarken; normale Gegner und Pickups versinken darin.
- **Anzeige:** die Tiefen-Leiste im HUD, die Menü-Kachel und die Ergebnis-Karte in der Farbe des Blocks (`flex-shrink: 0`,
  sonst quetscht die Ergebnis-Spalte sie im Querformat auf eine Zeile).
- **Für den Handy-Test:**
  - Laut sind die neuen Klänge nur nach Gehör gesetzt.
  - Beim Blockwechsel baut der Renderer Boden und Tiefe neu: Ruckelt es dort?
  - Synthetische Klänge klingen wie bisher über eine Pause nach.

**S1 – Server-Regeln (`src/meta/ranking.js`, `backend/README.md` „2.3“):**
- `ABYSS_MIN_VERSION` 2.3.0: Ein Abgrund-Run einer älteren Version bekommt 422 `'abyss'`, nie `'version'`. Ein
  2.2-Client verwirft ihn still; nur `'version'` würde dort das Update erzwingen (Prüfung R10).
- `CONFIG.abyss.fast` `{ from: 11, every: 100 }`: ab Tiefe 11 dauert eine Tiefe 100 statt 120 s. **An den Server
  gekoppelt** wie `every` / `block`. Das Urteil rechnet mit `abyssMinTime(d)`, die Simulation mit ihrem eigenen
  Helfer; ein Test vergleicht beide. Ein kaputtes `fast` schließt das Urteil (jeder Run `'abyss'`).
- Reihenfolge beim Veröffentlichen: erst der Worker, dann das Spiel. Ein alter Worker urteilt mit 120 s je Tiefe und
  lehnt ehrliche 2.3-Runs ab Tiefe 12 ab.

**B – mehr Druck mit jeder Tiefe (`CONFIG.abyss.curve`, `late`, `loads`, `rage`; `src/game/abyss.js`):**
- **Kurve:** `curve.after` darf unter 1 liegen. Mit −2 trägt schon Tiefe 1 drei Schritte (HP × 1,82, Schaden × 1,33),
  danach je Tiefe HP × 1,22 und Schaden × 1,10; ab Tiefe 12 (`late.after` 11) kommt der späte Schritt dazu.
  `abyssFactors(d)` rechnet alles; kein Test nagelt die abgestimmten Zahlen fest.
- **Lasten** beginnen mit einem Block und bleiben bis zum Ende (`abyssLoad(world, id)`):
  - `dark` ab Tiefe 6: Gruppen und Schwärme erscheinen näher (`spawn` 0,8 × Abstand).
  - Ion-Sturm (`stormFrom` 11) und `elite` ab Tiefe 11: doppelte Elite-Chance und zu Beginn jeder Tiefe ein Rudel.
  - `heal` × 0,5 und `speed` × 1,15 ab Tiefe 16 (Bosse behalten ihr Tempo).
  - `cracks` ab Tiefe 21: Risse im Boden, 1 s Warnung (Fairness-Regel: mindestens 0,6 s), dann Schaden.
  - Der Sturz-Hinweis nennt die Last (`loadToasts`, `main.js` `onAbyssDepth`).
- **Uhr:** `depthStart(d)` in der Simulation, `abyssMinTime(d)` im Urteil, `abyssDepthStart` in `main.js` und `ui/hud.js`
  (Anzeige). Tests vergleichen sie; nichts rechnet mehr mit 120 s für jede Tiefe.
- **Wut:** Ein Wächter gerät nach `rage.after` 60 s in Wut (× `rage.mul` 1,45, Ereignis `wardenRage`). Mini-Bosse und
  alle Bosse außerhalb des Abgrunds behalten 90 s / 1,3.
- **Zufall:** Rudel, Risse und Pakt-Angebot ziehen nur aus `world.rngAbyss`; `world.rng` bleibt unberührt.

**C – fester Lohn statt Münzen (`CONFIG.abyss.wage` `{ depth: 25, warden: 100, pact: 0.2 }`):**
- Im Abgrund fällt keine Münze, kein Cache, keine Credit-Karte; Truhen buchen nichts. `world.credits` ist immer genau
  `world.abyss.wage`. `CONFIG.abyss.pay` und `creditCap` gibt es nicht mehr.
- Gezahlt wird, wenn die Uhr eine Tiefe beendet (25) und wenn ein Wächter fällt (100), jede Zahlung × (1 + 0,2 × Pakte)
  und für sich gerundet. Ausstieg nach Wächter 1 / 2 / 4 ohne Pakt: 225 / 450 / 900.
- **Zweite Linie in der Meta:** `progression.applyRunResult` bucht höchstens `abyssKeepMax(summary)` (= `abyssWageMax`
  der Simulation: ein Pakt nach jedem Wächter). Kaputte Tiefe oder Wächterzahl bucht 0. Ob ein Run ein Abgrund-Run ist,
  sagt weiter `hasAbyssMarker`; `abyssCap` bleibt als Marker und ist immer `false`.
- Tod behält 30 % (Tresor 50 %), Booster und „Credits verdoppeln“ wirken wie in jedem Run.

**D – Pakte nach jedem Wächter (`CONFIG.abyss.pacts`, `src/game/pacts.js`, `src/ui/screens/pact.js`):**
- Fällt ein Wächter, zieht `dealPacts` zwei noch nicht genommene Pakte; der Schritt endet im Zustand `'pact'`. Die
  Simulation steht, das goldene Portal läuft erst nach der Wahl an. `choosePact(world, id | null)` nimmt einen oder keinen.
- Sechs Pakte: Glasherz, Stille, Sturmfront, Zeitdruck, Blutdurst, Schwerkraft. Jeder gilt bis zum Run-Ende und erhöht
  jeden weiteren Lohn um 20 %. Ihre Regeln liest der Code nur über die Helfer in `abyss.js` (`pactMul`, `pactSum`,
  `pactHas`, `pactLeast`, `abyssRageAfter`, `abyssHealMul`, `abyssKillHeal`), nie über `world.rules`. `solo` ist kein Pakt.
- Die Relikte vor dem Run bleiben unverändert; ein Abgrund-Run trägt weiter kein Relikt.
- **App:** `main.js` zeigt das Fenster `PACT_DELAY` nach dem Tod des Wächters (Phasen `pactWait` / `pact`), der Bot wählt
  nach `world.bot.pacts` (`'none'` | `'first'`). Summary: `abyssWage`, `abyssPacts`. Über `/v2` geht weder Lohn noch
  Pakt; die fünf Marker bleiben dieselben.

**Spielstand eines laufenden Runs (`src/game/snapshot.js`):**
- Der Abgrund-Block hat die Schlüssel `depth, clock, gate, bosses, minis, wage, pacts, offer, packDue, crackT, stormOn,
  f, dev`. Geprüft wird fail closed: die Uhr nach `depthStart`, der Lohn als ganze Zahl innerhalb seiner Grenzen und
  gleich `world.credits` (ehrlicher Run), Pakte als bekannte Ids, je einmal, höchstens einer je Wächter, ein Angebot nur
  mit offenem Pakt. Die Listen werden beim Wiederherstellen kopiert, damit keine auf ein `CONFIG`-Array zeigt.
- Ein Snapshot einer anderen Spielversion wird wie bei jedem Update nicht fortgesetzt (die Shell bucht den Run aus
  seiner gespeicherten Summary). Ein Abgrund-Block von 2.2 würde auch sonst abgelehnt.
- `tests/abyss-snapshot-2.3.test.mjs` spielt Snapshots des veröffentlichten 2.2.0 weiter
  (`tests/fixtures/snapshots-2.2.0.json`, erzeugt mit `tools/make-snapshot-fixtures-2.2.mjs`): Zonen-, Relikt- und
  Wochen-Runs laufen in 2.3 exakt wie in 2.2.0. Außerhalb des Abgrunds hat sich die Simulation nicht geändert.

**Abstimmung und Messung (10.12.2026, `tools/balance/abyss.mjs seeds=20 strong=10 pacts=none,first`, 300 Runs):**

| Ausrüstung | Median | P90 | tiefster Run | Ziel des Nutzers |
|---|---|---|---|---|
| voller Shop | 8 | 14 | 18 | Median 8–10, P90 ≤ 14, Tiefe 20 in ≤ 3 % |
| halber Shop | 5 | 9 | 12 | Median 5–6 |
| stärkster Bot (jedes Bild) | 9 | 16 | 20 (mit Pakten) | – |

- Pakte machen es nie leichter (Paarvergleich je Seed: im Mittel −0,5 Tiefen beim vollen Shop).
- Ein zäherer oder früher wütender erster Wächter und zähere Mini-Bosse änderten den Median des halben Shops nicht;
  erst die zähere Horde ab Tiefe 1 trennt die beiden. `boss.base` (HP jedes Wächters) bleibt als Hebel bei 1.
- Lohn je Minute: etwa ein Siebtel eines Zone-4-Runs bei Heat 0 (voller Shop: 225 Credits nach gut 10 Minuten gegen
  580 Credits in gut 5 Minuten). Das sind die Zahlen des Nutzers (C).
- Tiefe 25 (Skin Tiefenrausch) erreichte kein Bot mehr.
- **`ABYSS_LIMITS` neu gemessen:** 278.177 Sekunden geurteilt, keine über 0,8 der neuen Linien. `longRun` 3.600 s und
  `depthFlag` 26 lassen Platz für das letzte Ziel des Spiels (Tiefe 25). Die Linien von 2.2 hätten eine ehrliche Sekunde
  markiert (Kills bei 1,01).

**Wer `CONFIG.abyss` ändert:** `tools/balance/abyss.mjs` neu laufen lassen, den Vorschlag für `ABYSS_LIMITS` übernehmen
und vor dem Spiel den Worker veröffentlichen (nur mit OK des Nutzers). Nach dem 2.3-Deploy gilt wieder: nur noch
lockerer.
