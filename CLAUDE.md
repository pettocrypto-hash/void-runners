# VOID RUNNERS – Kurzanleitung für Agenten

Mobiles Neon-Roguelite: Canvas 2D und DOM-Overlays, native ES-Module, kein Build-Schritt. Es läuft als
Web-Demo/PWA und als Android-App (Capacitor 8). Stand: **2.0.3 (versionCode 20003) ist seit dem
04.12.2026 im Play Store veröffentlicht** (Produktion, voller Roll-out, 178 Länder/Regionen; Werkslack-Chip
in der Farbe des Runners). Davor lief 2.0.2 (20002, ab 03.12.2026); 2.0.0 und 2.0.1 gingen nie in die
Produktion. Die Web-Demo (GitHub Pages aus `main`) ist ebenfalls 2.0.3.
In Arbeit: **2.0.4 (versionCode 20004)**, nicht veröffentlicht. Es bringt die Preisleiter mit neuen Play-IDs. Die
2.0-Pakete sind `retired`, und die Play-Console-Schritte stehen im QA-Bericht. Dazu kommen zwei neue Skin-Looks und
die Kernboost-Regel für spätere Updates: `ARCHITECTURE.md` §29.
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
  gutgeschrieben noch abgeschlossen, und Play erstattet ihn. Verbrauchsprodukte zieht man mit `retired: true`
  zurück, Einmalprodukte nie (sie verschwänden bei Besitzern aus PREMIUM, `ARCHITECTURE.md` §29).
- Ein neues Shop-Upgrade oder eine höhere Maximalstufe braucht einen Profil-Versionsschritt, damit Kernboost
  offen bleibt. Die Checkliste steht in `ARCHITECTURE.md` §29, `tests/kernboost.test.mjs` erzwingt sie.

## Commits
Commit-Nachrichten auf Deutsch: erste Zeile „Bereich: was sich ändert“, darunter kurz das Warum.
Nie `--no-verify`, nie Geheimnisse committen.
