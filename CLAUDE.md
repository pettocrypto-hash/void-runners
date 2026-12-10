# VOID RUNNERS – Kurzanleitung für Agenten

Mobiles Neon-Roguelite: Canvas 2D und DOM-Overlays, native ES-Module, kein Build-Schritt. Es läuft als
Web-Demo/PWA und als Android-App (Capacitor 8). Stand: **2.1.0 (versionCode 20100) ist seit dem
04.12.2026, 23:26 Uhr im Play Store veröffentlicht** (Produktion, voller Roll-out, 178 Länder/Regionen). Davor liefen
2.0.4 (20004, ab 04.12.2026, 14:15), 2.0.3 (20003, ab 04.12.2026, 00:48) und 2.0.2 (20002, ab 03.12.2026); 2.0.0 und
2.0.1 gingen nie in die Produktion. Die Web-Demo (GitHub Pages aus `main`) ist ebenfalls 2.1.0.
2.0.4 brachte exklusive Skins für 4,99 € / 9,99 € nur in der App, zwei neue Skin-Looks und die Kernboost-Regel für
spätere Updates (`ARCHITECTURE.md` §29). Die Credit-Pakete blieben wie in 2.0; eine größere Preisleiter wurde vor dem
Build zurückgenommen. Dazu kam **mehr Schwierigkeit** (Rückmeldung vom 04.12.2026: zu schnell zu viele Credits, Bosse im
ersten Versuch besiegt): Attacken treffen Bosse mit festem Maß, die Zonen-Bosse 2–4 halten 35 % mehr aus, und 18
einmalige Erfolge zahlen etwa die Hälfte (§30); die Daily behält die Regeln von 2.0.3. Nach dem ersten Handy-Test
war es schwer genug; beim Test aller Zonen (04.12.2026, nachmittags) ist es dem Nutzer viel zu leicht, und Credits
kommen zu leicht. Die erste Fassung für 2.1 (+20 / 40 / 60 % je Zone, weniger Credits in späteren Zonen) war ihm zu
schwer und machte Zone 1 zur Credit-Farm. Darum bringt 2.1: Gegner je
Zone +10 / 20 / 30 % (Schaden halb so viel), ein Heat-Deckel je Zone (3 / 5 / 7 / 10) und Credits je Zone wie in 2.0.4
(`ARCHITECTURE.md` §31, `PLAN-2.1.md` §4). Dazu seine Entscheidung „A und B“ vom selben Abend: Heat zahlt nur noch
+10 % Credits je Stufe, und Tagesbonus, Daily und Missionen zahlen mit dem Faktor der höchsten offenen Zone
(×1 / 1,5 / 2,2 / 3, `shop.zoneReward`). Die Skins für Credits kosten nach seiner Vorgabe 5.000 bis 35.000 (auch
Hologramm). Fünf Skins geben getragen einen Bonus im Run, nie in der Daily: Prismenbruch, Hologramm und Weltenbrecher +10 % Schaden,
Neon-Geist und Sonnensturm +20 % Schaden und +20 % HP; Neon-Geist kostet 9,99 € (`ARCHITECTURE.md` §31,
`tests/skin-bonus.test.mjs`). Seit 2.2 (Wunsch des Nutzers vom 09.12.2026) geben auch die vier aufwendigen Erfolgs-Skins
Veteran, Sturmreiter, Sturmläufer und Signalfeuer einen kleinen Bonus, Störsignal nicht (§31). In der Play Console stehen seit dem 04.12.2026 der Preis von 9,99 € für `skinghost` und die neuen Texte beider
Skins (`store/eintrag.md`). Mit 2.1 fielen 10 Geräte aus der Unterstützung (Hinweis der Play Console). Shop und Menü zeigen die
Skins geordnet, die mit Bonus ganz am Ende (`cosmetics.skinOrder`). Querformat ist der Standard, Hochformat die Option;
ein Spielstand von vor 2.1 wechselt einmal ins Querformat (`settings.landscapeDefault`; vom Nutzer so entschieden,
`PLAN-2.1.md` §8, Entscheidung 15). Die Anzeige der Meisterschaft ist gebaut (Fenster, Abzeichen und Rahmen im Menü, Zeile im Ergebnis).
Weitere Hebel:
`PLAN-SCHWIERIGKEIT.md` §8.
2.1 brachte auch NOVA und KRAIT mit getauschten Farben (jeder Runner trägt die Farbe seiner Startwaffe).
**2.1.1 (versionCode 20101) ist seit dem 05.12.2026, 01:57 Uhr im Play Store veröffentlicht** (Produktion, voller
Roll-out; vom Nutzer am Handy abgenommen: „genau so wie ich es wollte“). Die Web-Demo ist ebenfalls 2.1.1. Die
Store-Beschreibung verspricht keine Run-Dauer mehr. Nach dem Release von 2.1.0 meldete der Nutzer, dass Level-ups
viel zu schnell kommen, Gegner kaum etwas aushalten und ein Run zu viel zahlt (Ziel: höchstens etwa 200–500 Credits je
Run, erster Run in Zone 1 etwa 100–200). Darum: ab Level 17 teurere Level (`CONFIG.xp.knee` / `late`), Credits der
Gegner nach Spielzeit statt nach Kills (`pickups.creditFlow`), kleinere Zonen- und Heat-Faktoren, Caches × 0,4
(`ARCHITECTURE.md` §32). Die Shop- und Skin-Preise bleiben nach seiner Entscheidung, wie sie sind: langsamer
Fortschritt und Sparen ist gewollt.
Danach kamen 2.1.2, 2.1.3 und 2.1.4 (Meisterschaft Teil 2, `ARCHITECTURE.md` §33–§35).
**2.2.0 (versionCode 20200) ist seit dem 09.12.2026, 15:35 Uhr im Play Store veröffentlicht** (Produktion, voller
Roll-out, 178 Länder/Regionen; vom Nutzer ohne Handy-Test freigegeben). Die Web-Demo ist ebenfalls 2.2.0. Neu:
Update-Hinweis (E), In-App-Bewertung (G), Relikte (B), Wochen-Herausforderung (C) und der Abgrund (A, Endlos-Modus).
Plan und Entscheidungen: `PLAN-2.2.md`; Technik: `ARCHITECTURE.md` §36–§39; Handy-Test: `TESTANLEITUNG-2.2.md`. Der
Server-Teil (Migration `0003`, Worker v2) ist seit demselben Tag online (`backend/README.md`). Erinnerungen und der
vierte Runner sind auf 2.4 verschoben (`PLAN-2.3.md` §8, Nr. 7).
**2.3.0 (versionCode 20300, der verbesserte Abgrund) ist seit dem 10.12.2026, 16:06 Uhr im Play Store veröffentlicht**
(Produktion, voller Roll-out, 178 Länder/Regionen; vom Nutzer ohne Handy-Test freigegeben: „so teste ich am besten“).
Die Web-Demo ist ebenfalls 2.3.0, der Worker 2.3 ist seit demselben Tag online (`backend/README.md`, Abschnitt „2.3“).
2.3 enthält 2.2.1 (Skins in fester Ordnung; erschien nie allein, Entscheidung des Nutzers vom 10.12.2026) und bringt dem
Abgrund eigene Musik, Klänge und Optik (A), mit jedem Block eine neue Last und viel mehr Schwierigkeit (B), einen festen
Lohn statt Münzen (C: 25 je Tiefe, 100 je Wächter) und Pakte nach jedem Wächter (D). Der Nutzer hat A in der Vorschau
abgenommen und die Zahlen von B, C und D vorgegeben; sein Test auf der echten App steht aus (`TESTANLEITUNG-2.3.md`).
Plan und Entscheidungen: `PLAN-2.3.md`; Technik: `ARCHITECTURE.md` §41.
Die verwaltete Veröffentlichung ist an: Auch nach Googles Freigabe geht nichts von selbst live.
Arbeitszweig: `feature/v2.0`.

Für die meisten Aufgaben reicht diese Datei. `ARCHITECTURE.md` (≈ 2.900 Zeilen) nur abschnittsweise
lesen: `grep -n "^## " ARCHITECTURE.md` listet die Abschnitte, dann nur den passenden § öffnen.

## Harte Regeln (vom Nutzer)
- Nie auf `main` pushen. Nichts pushen, deployen oder veröffentlichen ohne ausdrückliches OK des Nutzers.
  Das gilt für GitHub, den Cloudflare-Worker (`backend/`) und die Play Console.
- Keine Schlüssel, Passwörter oder Tokens in Git. Das Passwort des Upload-Keys tippt nur der Nutzer.
- Keine kostenpflichtigen Aktionen. Bestehende Spielstände nie gefährden: In Profil-Migrationen
  (`src/meta/profile.js`) wird keine Id umbenannt und keine Liste gekürzt.
- Subagenten und Workflow-Agenten benutzen keine Browser-Werkzeuge und nie den Chrome des Nutzers.
- Die E-Mail-Adresse des Nutzers ist privat: nie in Code, Tests, Texte oder Anfragen an Dienste.

## Wo was liegt
| Bereich | Dateien |
|---|---|
| Alle Balancing- und Inhaltswerte | `src/config.js` (nur dort, nie im Code verstreut) |
| Simulation, rein: kein DOM, kein `Math.random`, kein `Date`, Zufall nur aus `world.rng*` | `src/game/*` |
| Meta: Profil, Shop, Käufe, Daily, Pass, Missionen (rein, in Node testbar) | `src/meta/*`, Anzeige-Modelle `src/meta/views.js` |
| Verdrahtung, Szenen, Ablauf von Käufen und Werbung | `src/main.js` (≈ 5.700 Zeilen, gezielt greppen) |
| Darstellung (liest nur), Grafikstufen | `src/render/*`, `src/render/quality.js` |
| UI-Bildschirme | `src/ui/screens/*`, Normalisierer `src/ui/models.js` |
| Android: Google-Play-Käufe, AdMob, Plugins | `src/native/purchases-play.js`, `ads-admob.js`, `plugins.js` |
| Englisch (Schlüssel = der deutsche Text) | `src/i18n/en-*.js` |
| Ton und Musik | `src/services/audio.js`, `assets/music/tracks.json` |
| Rangliste: Server und geteilte Regeln | `backend/src/worker.js`, `backend/schema.sql`, `backend/migrations/`, `src/meta/ranking.js`; Deploy und Moderation in `backend/README.md` |
| Stylesheets | `css/style.css`, `css/ui.css`, `css/landscape.css` (Querformat) |
| Offene Entscheidungen, Gerätechecks | `QA-BERICHT-2.0.md`, Abschnitt „Offen – deine Entscheidung“ |
| Anleitung für den Handy-Test | `TESTANLEITUNG-2.0.md` |

## Konventionen
- Bezeichner und Kommentare auf Englisch, UI-Texte auf Deutsch über `t('…')`. Jeder neue Text braucht
  seinen englischen Eintrag in `src/i18n/en-*.js`; `tests/i18n.test.mjs` prüft das.
- Formatierung: 2 Leerzeichen, einfache Anführungszeichen, Semikolons, relative Imports mit `.js`.
- Preise nie raten: Angezeigt und verkauft wird nur mit dem Preis von Google Play (`storeProducts()` in `main.js`).
- Kommentare erklären das Warum. Ein Fix nennt seinen Anlass kurz, zum Beispiel „2.0.1 review: …“.

## Prüfen und testen
- `npm test` startet alle Tests (≈ 540, 2–4 Minuten, also im Hintergrund). Eine Datei:
  `node --test tests/x.test.mjs`; ein einzelner Test: `--test-name-pattern="…"`.
- `node --check` auf jede geänderte `.js`-Datei. `src/main.js` und `src/ui/screens/*` lädt kein
  Node-Test, ein Syntaxfehler dort fällt sonst erst im Browser auf.
- Jede Korrektur bekommt einen Test, der mit dem alten Code fehlschlägt. Das kurz gegenprüfen.
- Nach jeder Änderung an ausgelieferten Dateien `node tools/build-sw.mjs` ausführen (`--check` prüft nur).
  `sw.js` nie von Hand zusammenführen, nach einem Merge neu erzeugen.
- Browser: `npm run serve`, dann http://localhost:5173 (in `.claude/launch.json` als „void-runners“).
  Hilfen: `window.__vr` (Dev-API), `?land=1` (Querformat), `?lang=en`, `?bot=1`. Das Debug-Overlay
  öffnet sich nach 5× Tippen auf die Versionsnummer.
- Android: `npm run build:android:release` baut signiert, das Passwort tippt der Nutzer. Die Version
  steht an drei Stellen: `android/app/build.gradle` (versionCode/versionName), `package.json`, `src/config.js`.

## Stolpersteine
- In Bash-Heredocs können hier Backslashes verloren gehen. Patch-Skripte deshalb mit dem
  Write-Werkzeug schreiben und Regex in `String.raw` setzen.
- In `String.replace` ist `$&` im Ersatztext ein Sonderzeichen. Als Ersatz eine Funktion übergeben.
- Tests mit Kindprozessen (`tests/app-child.mjs`, `tests/audio-app-child.mjs`) sind unter Last langsam.
- Backend-Änderungen wirken erst nach dem Deploy, und den macht nur der Nutzer bzw. nur mit seinem OK.
  Reihenfolge laut `backend/README.md`: Migration, dann Worker, dann Spiel.
- Seit dem Release (03.12.2026) stehen in der Rangliste echte Spieler: nie pauschal leeren. Einzelne
  Konten nur so, wie es `backend/README.md` unter „Pflege“ beschreibt.
- Ein Play-Produkt nie aus `CONFIG.products` löschen oder umbenennen: Sonst wird ein offener Kauf weder
  gutgeschrieben noch abgeschlossen, und Play erstattet ihn. Zurückziehen heißt: Eintrag behalten, nicht mehr
  verkaufen, und das nur bei Verbrauchsprodukten (ein Einmalprodukt verschwände bei Besitzern aus PREMIUM).
  Der aktuelle Code kennt `retired` nicht mehr; die geprüfte Umsetzung steht in Commit `5f8d6f7` (`ARCHITECTURE.md` §29).
- Die Daily spielt seit 2.0.4 mit den Boss-Regeln von 2.0.3 (`zones[].dailyBossHpMul`; `bossScale` gibt dort 1
  zurück), denn ältere Versionen tragen auf dieselben Daily-Bretter ein. Wer daran oder an `daily.*` dreht, hebt
  `MIN_VERSION` im Worker mit an, nur mit OK des Nutzers (`backend/README.md`).
- `settings.landscapeDefault` (2.1) ist ein Merker, keine Einstellung: Fehlt er, stellt `normalizeProfile` die
  Ausrichtung einmal auf Querformat. Ein Test-Spielstand, der Hochformat braucht, setzt `orientation` und den Merker.
  Dieselbe Regel steht im frühen Skript von `index.html` (Layout vor dem ersten Bild); `tests/landscape.test.mjs`
  vergleicht beide.
- Der Heat-Deckel je Zone (`zones[].heatMax`, 2.1) steht zweimal im Code: `zoneHeatMax` in `src/game/world.js` und in
  `src/meta/shop.js`. Wer eine Stelle ändert, ändert beide; `tests/heat-cap.test.mjs` vergleicht sie. Die Daily kennt
  weder Deckel noch Zonen-Schritt (`tests/balance-2.1.test.mjs` spielt dafür 2.0.4-Runs nach).
- Die Daily lässt Credits fallen wie in 2.1.0, bankt sie aber × `world.mods.pay` (`daily.runPay`, 2.1.2). Wer eine
  neue Credit-Quelle im Run baut, rechnet `mods.pay` beim Gutschreiben ein, nie beim Drop (`tests/boss-2.1.2.test.mjs`).
- Die Daily behält XP-Kurve (`CONFIG.xpDaily`) und Credit-Drops von 2.1.0; der Credit-Fluss und `mods.cache` gelten nur
  außerhalb der Daily (`tests/pace-2.1.1.test.mjs`).
- Ein neues Shop-Upgrade oder eine höhere Maximalstufe braucht einen Profil-Versionsschritt, damit Kernboost
  offen bleibt. Die Checkliste steht in `ARCHITECTURE.md` §29, `tests/kernboost.test.mjs` erzwingt sie.
- Ein neues Relikt oder ein neuer Relikt-Erfolg braucht ebenso `PROFILE_VERSION` + 1 (§37, `tests/relics-meta.test.mjs`).
- Wochen- und Relikt-Runs (2.2) gehen nur über `POST /v2/scores` und ihre eigene Outbox (`voidrunners.lbOutbox2`),
  gesendet erst, wenn der Worker `api: 2` meldet. Den Weg wählt `onlinePath` in `src/main.js` nach den Markern der
  Summary: Ein Relikt ohne Eintrag in `RELIC_LIMITS` und ein Wochen-Run ohne passende Planzeile bleiben auf dem Gerät.
  Normale und Daily-Runs bleiben auf v1 genau wie vorher; `tests/ranking.test.mjs` vergleicht die v1-Urteile mit dem
  Golden (`tools/make-ranking-verdicts.mjs --check`).
- Den Wochenplan (`CONFIG.weekly.rotations`) nur hinten ergänzen, nie ändern; eine andere Mutator-Zahl ist eine neue
  Id. Der Worker bündelt den Plan: Neue Zeilen brauchen vor ihrem ersten Montag den neuen Worker (Deploy nur mit OK des
  Nutzers), sonst lehnt er die Wochen-Runs ab. Checkliste: `ARCHITECTURE.md` §38.
- Der Abgrund (2.2 A): `CONFIG.abyss.every` / `block` und `ABYSS_LIMITS` (`src/meta/ranking.js`) liest das Urteil am Server.
  Bis zum ersten Deploy von Worker v2 sind sie frei, danach nur noch lockerer. Jeder neue Cheat ruft `markTest`, und
  ob ein Run ein Abgrund-Run ist, sagt `hasAbyssMarker` (`onlinePath` schreibt dieselben fünf Marker aus). Checkliste:
  `ARCHITECTURE.md` §39.
- Der Abgrund seit 2.3: Er zahlt **nur den festen Lohn** (`CONFIG.abyss.wage`, `payWage` in `src/game/abyss.js`).
  Münzen, Caches, Credit-Karten und Truhen buchen dort nichts, und `world.credits` ist immer gleich `world.abyss.wage`.
  Wer eine neue Credit-Quelle baut, lässt sie im Abgrund aus; die Meta bucht höchstens `abyssKeepMax`
  (`src/meta/abyss.js`, gleich `abyssWageMax` der Simulation, `tests/abyss-wage-meta.test.mjs` vergleicht beide).
- Pakte (2.3 D) liest der Code nur über die Helfer in `src/game/abyss.js` (`pactMul`, `pactHas` …), nie über
  `world.rules`. Ein neuer Pakt kommt hinten an `CONFIG.abyss.pacts.order`; der Snapshot prüft Ids, Anzahl und Angebot.
- `CONFIG.abyss.curve.after` darf unter 1 liegen (2.3: −2, schon Tiefe 1 ist härter). Wer `CONFIG.abyss` ändert
  (`fast`, `curve`, `loads`, `rage`, `pacts`), misst mit `node tools/balance/abyss.mjs` neu, übernimmt den Vorschlag für
  `ABYSS_LIMITS` und braucht den neuen Worker vor dem Spiel. Abgrund-Runs nimmt der Worker erst ab `ABYSS_MIN_VERSION`
  (2.3.0) an; ältere bekommen 422 `abyss`, nie `version`. Checkliste: `ARCHITECTURE.md` §41.

## Commits
Commit-Nachrichten auf Deutsch: erste Zeile „Bereich: was sich ändert“, darunter kurz das Warum.
Nie `--no-verify`, nie Geheimnisse committen.
