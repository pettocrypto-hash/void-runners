# VOID RUNNERS

Survivors-Roguelite im Cyberpunk-Neon-Look – als Web-App (PWA) und Android-App, im Hoch- oder Querformat.
Du steuerst mit dem Daumen, die Waffen feuern automatisch. Alle 60 Sekunden öffnet sich ein Portal:
**jetzt sichern oder noch eine Minute riskieren?** Wer stirbt, behält nur 30 % der Credits.

Reines HTML5-Canvas mit ES-Modulen – kein Build-Schritt, keine Abhängigkeiten, installierbar und offline
spielbar; dazu eine Android-App für Google Play (Abschnitt „Android-App“). **Version 1.1.2.**

**Spielen:** <https://pettocrypto-hash.github.io/void-runners/> – am Handy öffnen und „App installieren“
bzw. „Zum Home-Bildschirm“ wählen: Vollbild, Hochformat, offline spielbar.

## Inhalt

- **Runs von 3–5 Minuten:** 6 Waffen mit je 5 Stufen und einer Evolution, 8 Passive, 5 Gegnertypen,
  Mini-Boss JÄGER alle 2 Minuten, ein Zonen-Boss pro Zone (OVERSEER, SANDWURM, VOID-HERZ), Truhen.
- **Extraktion mit Risiko:** Portal jede Minute, Heat steigt mit jeder Extraktion (mehr und zähere
  Gegner, mehr Credits), 30 %-Regel beim Tod.
- **Meta:** 3 Runner (VEX frei, NOVA und KRAIT für Credits), 4 Zonen (2.0: ION-STURM mit Blitzeinschlägen), Shop mit 16 permanenten
  Upgrades, 2 Arsenal-Waffen (Railgun, Minenleger), Skins. Sind alle Upgrades auf Max, öffnet sich
  **Kernboost**: +2 % Grundschaden je Stufe bis Stufe 25, jede Stufe teurer; der Shop zeigt den echten
  Schadens-Multiplikator vorher → nachher (z. B. ×1,78 → ×1,80). Gilt nie in der Daily.
- **Bindung:** Daily Seed Challenge mit Bestenliste und Live-Punkten im HUD, 7-Tage-Login-Bonus,
  3 Tagesmissionen, Mining-Bot (sammelt bis zu 8 Stunden offline), Fast-geschafft-Hinweise, Sammelbuch,
  27 Erfolge, Battle Pass (Gratis- und Premium-Spur).
- **Pass-Saisons (28 Tage) mit eigenen Skins:** Neonnacht, Tiefsee, Sternenstaub, Kirschblüte, Dschungel,
  Gewitter – je 7 Skins. Ab Saison 7 wiederholen sich die Themen; der Pass sagt das offen, und Skins, die
  du schon hast, werden zu +300 Credits. Nicht abgeholte Belohnungen kommen beim Saisonwechsel automatisch.
- **Faire Monetarisierung** (in der Web-Version als Demo, in der Android-App echt: Google AdMob und Google
  Play): Rewarded Ads (Wiederbeleben, Credits verdoppeln, Gratis neu mischen) – immer freiwillig, höchstens
  ein Interstitial alle 3 Runs und nur nach einem Tod, Werbefrei-Kauf, Starterpaket, Premium-Pass (nur
  Kosmetik und Credits, nie in der Daily). Testkäufe der Web-Version sind als solche beschriftet; Credit-Pakete,
  Booster und (ab 2.0.4) die exklusiven Skins gibt es nur in der App, und ein Spielstand mit Spielvorteilen aus
  Testkäufen schickt keine Runs in die Online-Rangliste. Preise und Produkte: `store/eintrag.md`.
- **Spielgefühl:** Screenshake und Hit-Stop dosiert, Partikel, Schadenszahlen, Combo-Meilensteine
  (×25 … ×1000), Evolutions-Banner mit Zeitlupe, gestaffelte Karten, weiche Übergänge, Musik,
  synthetische Soundeffekte und Vibration. „Bewegung reduzieren“ des Systems dämpft Shake und Blitze.

## Schnellstart

Voraussetzung nur für die Werkzeuge: [Node.js](https://nodejs.org) ab Version 22 (`npm test` und der
Headless-Browser-Check brauchen es; entwickelt mit Node 24). Das Spiel selbst braucht keinen Build.

```bash
npm run serve
```

Dann im Browser **http://localhost:5173/** öffnen. Am Desktop zeigt das Spiel eine Hochformat-Spalte;
in den Entwicklertools (Gerätesymbol) siehst du es wie auf dem Handy.

### Auf dem Handy testen

PC und Handy im selben WLAN (nicht im Gastnetz):

```bash
npm run serve:lan
```

Der Server zeigt unter „im WLAN (Handy)“ eine Adresse wie `http://192.168.178.24:5173/` – diese am Handy
öffnen. Ist der Port belegt (etwa weil `npm run serve` schon läuft), nimmt er automatisch den nächsten
freien (5174, …). Fragt Windows beim ersten Mal nach der Firewall: Zugriff für **private Netzwerke**
zulassen. Am Handy gilt das Release-Verhalten (keine Cheats); die Bildrate zeigt Einstellungen →
„FPS anzeigen“. Ohne HTTPS gibt es dort keinen Service Worker (Offline-Modus, Installieren); das klappt
erst über GitHub Pages (siehe unten) oder am PC über `localhost` mit `?sw=1`.

## Steuerung und Ablauf

- **Joystick unten links** zeigt die Richtung; gelenkt wird überall in der unteren Bildschirmfläche,
  relativ zu der Stelle, wo der Daumen aufsetzt (danebenlanden oder Wegrutschen bewegt nichts,
  Richtungswechsel ohne langen Rückweg). Totzone 10 %, volles Tempo ab 66 % des Radius, der Rumpf dreht
  weich mit, der Knopf federt zurück. Einstellungen → Steuerung: „Fest“ (Standard), „Frei“ = Joystick
  dort, wo der Daumen landet, „Folgt“ = Joystick wandert mit. Am Desktop WASD/Pfeiltasten.
  Waffen feuern automatisch.
- **Level-up:** 3 Karten (Waffe, Upgrade, Passiv). Hat eine Waffe Stufe 5 und das passende Passiv,
  kommt ihre **Evolution** – mit Banner, kurzer Zeitlupe und eigenem Klang.
- **Portal (alle 60 s):** hineinfliegen → „NOCH EINE MINUTE?“ → EXTRAHIEREN (100 % der Credits, Heat
  +1) oder WEITERKÄMPFEN.
- **Bosse:** JÄGER bei 2:00, 4:00 …, Zonen-Boss bei 5:00 – sein Tod öffnet ein goldenes Portal und die
  nächste Zone.
- Der allererste Start beginnt sofort mit einem Run; Erklärungen kommen im Spiel, ohne Tutorial.
- **Einstellungen** (Zahnrad im Menü, die wichtigsten auch in der Pause): Musik und Soundeffekte (je mit
  Lautstärkeregler), Vibration,
  Vollbild (nur im Browser-Tab; die installierte App ist ohnehin Vollbild), Steuerung, FPS anzeigen, Name
  für die Bestenliste, Käufe wiederherstellen und „Rechtliches“ mit der Datenschutzerklärung (ein Impressum
  erscheint dort, sobald es in `CONFIG.legal` eingetragen ist).

## Sound, Musik und Vibration

- **Musik:** Menü-Song, ein Song je Zone, ein Boss-Song (TEMPEST in Zone 4 hat einen eigenen), ein
  Mini-Boss-Song, ein Song für das goldene End-Portal und einer für den Ergebnis-Bildschirm. Nach einem
  Boss, Mini-Boss oder dem End-Portal läuft der Zonen-Song dort weiter, wo er aufgehört hat. Unter
  Karten, Pause, Portal-Entscheidung, Werbung und Kaufdialog wird die Musik leiser. Fehlt eine Musikdatei
  (oder ist man offline und der Song wurde noch nie gespielt), spielt eine eingebaute Synth-Version.
- **Soundeffekte** sind synthetisch (WebAudio). Nur Evolution, Extraktion und Game Over
  nutzen kurze Suno-Akzente (ohne Datei der Synth-Klang); der Level-up spielt seit 2.0.1 wieder sein Arpeggio aus 1.x. Synthetisch sind Kampf, Beute, Bosse, Portale und jede
  Bedienung – genau ein Klang pro Tipp, Feiern (Missionen, Erfolge, Pass-Stufen) nacheinander statt
  übereinander. Große Horden klingen dichter, aber kaum lauter als ein kleines Gefecht.
- Browser erlauben Ton erst nach dem ersten Tippen – das Spiel startet die Musik dann von selbst. Die
  Android-App spielt ab dem Start. Ist die App im Hintergrund, schläft der Ton (Akku); ein Regler auf 0 %
  zählt wie ausgeschaltet.
- **Vibration:** kurz und dosiert bei Treffern, Level-up, Evolution, Bossen, Tod, Käufen, Belohnungen und
  Combo-Meilensteinen; normale Tipps vibrieren nicht. Android vibriert, iPhone-Safari kennt die
  Vibrations-API nicht (in der nativen App über Capacitor, siehe Checkliste).

## Als App installieren (PWA)

- **Installieren:** Android/Chrome „App installieren“, iPhone/Safari Teilen → „Zum Home-Bildschirm“.
  Die App startet im Vollbild und im Hochformat; erneutes Antippen des Icons holt das laufende Spiel
  nach vorn.
- **Offline:** Nach dem ersten Besuch läuft das ganze Spiel ohne Netz. Musik ist offline da, sobald ein
  Song einmal gespielt wurde – sonst übernimmt die Synth-Musik.
- **Updates:** Eine neue Version lädt im Hintergrund und wartet. Im Menü erscheint einmal
  „Update geladen – aktiv beim nächsten Start“; beim nächsten Öffnen ist sie aktiv. Nie ein Neuladen
  mitten im Run oder auf dem Ergebnis.
- Der Spielstand liegt im Browser (`localStorage`, mit Backup) und überlebt Updates. Nach dem ersten Run bittet
  das Spiel den Browser im Menü, ihn dauerhaft zu behalten (`navigator.storage.persist`): Chrome und Edge
  entscheiden still, Firefox fragt einmal, die installierte App fragt bei jedem Start.
- **iPhone/iPad:** In einem Safari-Tab löscht Safari die Daten einer Seite – auch Spielstand und Backup –, wenn sie
  7 Tage lang bei Safari-Nutzung nicht besucht wurde. Die App auf dem Home-Bildschirm ist davon ausgenommen, hat aber
  ihren eigenen Speicher: Der Spielstand aus dem Tab zieht nicht mit um. Wer im Safari-Tab spielt, bekommt nach dem
  zweiten Run einmal den Tipp „Zum Home-Bildschirm“ auf dem Ergebnis.

## Entwicklung

| Pfad | Inhalt |
|---|---|
| `index.html`, `css/` | Einstieg, Layout, Neon-Oberfläche |
| `src/config.js` | **alle Balancing-Werte und Inhalte** (Waffen, Gegner, Bosse, Shop, Kernboost, Missionen, Pass-Themen …) |
| `src/game/` | Simulation – rein und deterministisch (fester Zeitschritt, eigener Zufall) |
| `src/render/` | Canvas-Renderer, Sprites, Effekte |
| `src/ui/` | Menü, Shop, HUD und alle Screens (DOM), UI-Klänge (`sfx.js`) |
| `src/meta/` | Spielstand, Shop, Fortschritt, Missionen, Pass … (rein, in Node testbar) |
| `src/services/` | Werbung, Käufe, Bestenliste (Mocks), Audio, Vibration |
| `src/core/` | Loop, Eingabe, Speicher, Pools, Zufall, Zeit, PWA (`pwa.js`) |
| `sw.js`, `manifest.webmanifest` | Service Worker (Liste per `npm run build:sw`), App-Manifest |
| `assets/` | Icons (`tools/make-icons.mjs`), Musik (`assets/music/TRACKS.md`), Install-Screenshots |
| `tests/` | `npm test` – Simulation, Meta, Belohnungen, Dienste, PWA, Bildschirme und CSS (kleines Test-DOM, `tests/fake-dom.mjs`) |
| `tools/` | Dev-Server, Headless-Browser-Check, Service-Worker-Liste, Musik-Encoder, Audio-Labor, Ranglisten-Testserver |
| `backend/` | 2.0: Server der globalen Rangliste (Cloudflare Workers + D1), noch nicht eingerichtet – `backend/README.md` |
| `dev/ui-preview.html` | alle Screens ohne Spiel ansehen (`?screen=menu`, `?screen=evolution`, `?screen=selftest` …) |

Die verbindliche Modulbeschreibung steht in **[ARCHITECTURE.md](ARCHITECTURE.md)**.

```bash
npm test
```

177 Tests: Simulation (viele Seeds headless, Balance-, Determinismus- und Leistungs-Tore, Kernboost
mit Heat), Spielstand, Belohnungen (Pass-Saisons, Skin-Farben), Dienste und PWA (Precache-Liste,
Service Worker im Fake-Worker, Manifest, Icons, dauerhafter Speicher).

```bash
npm run check:sw
```

Meldet (Exit-Code 1), ob `sw.js` zur aktuellen Version und den Dateien passt.

### Debug-Modus (nur auf `localhost`)

- `http://localhost:5173/?debug=1` – FPS, Frame-Zeit, Entity-Zahlen und Cheat-Panel. Tasten: `G` God-Mode,
  `L` Level-up, `K` alle töten, `T` +30 s, `B` Bot, `H` heilen, `M` Waffen max, `E` alle Waffen
  entwickeln, `Q` Combo-Meilenstein, `O` Portal, `X` Zonen-Boss, `J` JÄGER, `U` Truhe, `C` +1000 Credits,
  `V` alle Upgrades auf Max (Kernboost frei), `D` +1 Tag, `N` +8 h, `P` +500 Pass-XP.
- `?bot=1` – der Bot spielt selbst (gut für Tests), `?seed=123` – fester Seed, `?sw=1` – Service Worker
  auch auf `localhost` (sonst bewusst aus, damit beim Entwickeln nie alte Dateien kommen).
- Auf echten Webseiten (z. B. GitHub Pages) und in der nativen App (Capacitor) gibt es keine Cheats; dort
  zeigt `?debug=1` bzw. 5× Tippen auf die Versionsnummer nur die Leistungsanzeige (`src/core/host.js`) – und im
  Menü den Knopf **LOG**: das Protokoll von Hintergrund, Fokus und Timern dieser und der vorigen Sitzung zum
  Kopieren (Fehlersuche bei Einfrieren nach Benachrichtigungen, ARCHITECTURE.md §17).
- Test-Haken für Skripte: `window.__vr` (nur `localhost`), z. B. `__vr.report()`, `__vr.audio()`,
  `__vr.haptics()`, `__vr.idle()` – Liste in ARCHITECTURE.md §9.

### Headless-Browser-Checks

Startet Chrome/Edge mit einem Wegwerf-Profil (Handy-Format 390 × 844), sammelt Konsolenfehler, macht
Screenshots und gibt `__vr.report()` aus:

```bash
node tools/browser-check.mjs --url "http://localhost:5173/?debug=1&bot=1" --seconds 20 --shots 2
```

- `--touch` Daumen-Wischen, `--width 360 --height 640` andere Größe, `--desktop` Maus/Tastatur-Spalte,
  `--setup "<js>"` / `--eval "<js>"` (oberstes `await` geht), `--shots 0` ohne Bilder.
- `--offline` startet mit `?sw=1`, wartet auf den Service Worker, schaltet das Netz ab und prüft einen
  kalten und einen warmen Offline-Start; `--install` meldet Manifest- und Installierbarkeits-Fehler.
- `--autoplay` (Standard) lässt Audio ohne Geste zu; `--no-autoplay` verhält sich wie ein echter Browser.
  `--reduced-motion` simuliert „Bewegung reduzieren“.
- `--cpu 4` drosselt die CPU (≈ Mittelklasse-Handy), `--net 8000:80` das Netz (kbit/s und Latenz in ms),
  `--http-cache` gibt Chrome einen echten HTTP-Cache.
- UI-Selbsttest (361 Prüfungen):
  `node tools/browser-check.mjs --url "http://localhost:5173/dev/ui-preview.html?screen=selftest" --eval "window.__uiPreview.selfTest()"`
- Audio-Labor (Pegel aller Klänge und Kampfszenen gegen die Musik; Musik-Wiedergabe):
  `node tools/browser-check.mjs --url "http://localhost:5173/tools/audio-lab.html" --eval "await __audioLab.run()"`
  bzw. `--eval "await __audioLab.selfTest()"` – beide müssen `problems: []` melden.
- Vor jedem Release zusätzlich (Ablauf und Messwerte in ARCHITECTURE.md §15.7): `npm test`, beide Labor-Läufe, der
  UI-Selbsttest bei 360 × 740 und 390 × 844, ein Bot-Lauf mit `--cpu 4` über 200 s, ein Erststart mit
  `--net 8000:80`, `--offline --install` – alle ohne Konsolenfehler.

## Musik

Zehn instrumentale Tracks, erzeugt mit **Suno**: fünf im Pro-Plan (November 2026), fünf für 2.0 im
Premier-Plan (Dezember 2026). Liste, Links und Befehle stehen in [assets/music/TRACKS.md](assets/music/TRACKS.md).
Laut Suno-Bedingungen dürfen Songs, die während eines aktiven Pro-/Premier-Abos erzeugt **und
heruntergeladen** wurden, **kommerziell genutzt** werden, auch nach dem Abo-Ende. Die Abo-Rechnungen
als Nachweis aufbewahren. Ein Song wird ausgetauscht mit:

```bash
node tools/encode-music.mjs "<pfad>/Song.wav" zone1
```

Mit `--start <s>` beginnt ein Song später, `--gain <dB>` korrigiert die Lautstärke, `--cut <s>` kürzt die Quelle, `--loop <Start> <Ende>` setzt die
taktgenaue Schleife zwischen Intro und Outro (Sekunden der kodierten Datei, nach jedem neuen Kodieren neu messen mit
`node tools/find-loop.mjs assets/music/<song>.mp3` – Werte und Befehle in TRACKS.md). Fehlt eine Datei, spielt das Spiel automatisch seine eingebaute Synth-Musik. Lautstärken der
Soundeffekte stehen je Effekt in `LEVEL_DB` (`src/services/audio.js`) und werden mit dem Audio-Labor
gemessen; vor einem Store-Release lohnt ein Hördurchgang auf einem echten Handy.

## Veröffentlichen auf GitHub Pages

Das Repository ist öffentlich (kostenlose Pages brauchen das), und GitHub Pages liefert **jede** Datei darin
aus: keine Schlüssel, Passwörter oder privaten Dateien in den Projektordner legen (`.gitignore` hält Signatur-Schlüssel
und Dienst-Konfigurationen heraus). Vor jedem Commit zeigt `git status`, was öffentlich wird. Die leere Datei
`.nojekyll` lässt Pages alle Dateien unverändert ausliefern (ohne Jekyll), und `.gitattributes` hält die
Zeilenenden auf LF – so passen die Prüfsummen der Offline-Liste (`build:sw`) auch zu den ausgelieferten Dateien.

**Wichtig für installierte Apps:** Die Identität der App ist ihre Startadresse im Ordner
(`https://<dein-name>.github.io/void-runners/?source=pwa`). Nach der ersten Veröffentlichung das Repository nie
umbenennen und `start_url` im Manifest nie ändern – sonst gilt das Spiel als neue App, und wer es installiert hat,
bekommt keine Updates mehr. Eine Beta in einem anderen Ordner ist eine eigene App.

1. **Rechtliches:** GitHub Pages speichert die IP-Adressen der Besucher (Sicherheits-Logs). Darum gehört eine
   Datenschutzerklärung dazu: `datenschutz.html` im Projektordner (die Angaben zum Verantwortlichen stehen in
   Abschnitt 1). Pages liefert sie mit aus, und `CONFIG.legal.privacyUrl` (`src/config.js`, volle
   `https://`-Adresse) verlinkt sie in den Einstellungen unter „Rechtliches“. Wird die
   Seite geschäftsmäßig betrieben, kommt ein Impressum nach § 5 DDG dazu (`CONFIG.legal.imprintUrl`). Bekommt das
   Spiel echte Werbung, echte Käufe oder Online-Dienste, die Erklärung vorher anpassen. Die Seite ist nicht Teil
   der Offline-Liste: Sie zu ändern braucht kein `build:sw`, ohne Netz ist sie aber nicht erreichbar.
2. **Vor jedem Release** die Version anheben (`version` in `src/config.js` und `package.json` – beide gleich, sonst
   brechen `build:sw` und `check:sw` mit einer Meldung ab), dann als **letzten** Schritt die Offline-Liste des
   Service Workers neu erzeugen und prüfen:
   ```bash
   npm run build:sw
   ```
   ```bash
   npm run check:sw
   ```
   Eine neue Version sorgt dafür, dass installierte Spiele beim nächsten Start aktualisieren.
3. Repository anlegen und hochladen (einmalig; mit der [GitHub CLI](https://cli.github.com), angemeldet
   über `gh auth login`):
   ```bash
   git init -b main
   ```
   Einmalig je PC die E-Mail-Adresse für Commits setzen, sonst bricht `git commit` mit „Author identity
   unknown“ ab. Am besten die anonyme GitHub-Adresse (GitHub → Settings → Emails, Form
   `<ID>+<name>@users.noreply.github.com` – **deine** Adresse einsetzen, nicht das Beispiel): Sie hält die
   private Adresse aus der öffentlichen Historie und wird auch mit „Block command line pushes that expose
   my email“ angenommen.
   ```bash
   git config --global user.email "12345678+deinname@users.noreply.github.com"
   ```
   Der Name ist meist schon gesetzt (`git config user.name` zeigt ihn; ändern mit
   `git config --global --replace-all user.name "…"`).
   ```bash
   git add -A
   ```
   ```bash
   git commit -m "VOID RUNNERS"
   ```
   ```bash
   gh repo create void-runners --public --source . --push
   ```
4. Auf GitHub: **Settings → Pages → Build and deployment → Deploy from a branch**, Branch `main` (wurde
   das Repository ohne `-b main` angelegt, heißt er `master` – dann diesen wählen), Ordner `/ (root)` → Save.
   Nach ein bis zwei Minuten ist das Spiel unter `https://<dein-name>.github.io/void-runners/` erreichbar
   (alle Pfade sind relativ, ein Unterordner ist kein Problem).
5. Am Handy öffnen → „App installieren“ bzw. „Zum Home-Bildschirm“: Vollbild, Hochformat, offline
   spielbar.
6. Späteres Update: Version anheben, `npm run build:sw`, `git add -A`, `git status`, `git commit -m "…"`,
   `git push`.

## Android-App (Google Play)

Die Android-App ist dasselbe Spiel in einer Capacitor-Hülle (`android/`) – mit echter Werbung (Google AdMob,
mit Googles Einwilligungsformular), echten Käufen (Google Play Billing) und nativer Vibration. Die Website
bleibt, wie sie ist: Sie lädt die App-Teile nie (`src/native/` steht nicht in der Offline-Liste), Werbung und
Käufe sind dort weiter Demos. iOS ist nicht eingerichtet (braucht einen Mac mit Xcode).

**Aufbau**
- `capacitor.config.json` – App-ID `io.github.pettocrypto_hash.voidrunners` (nach der ersten
  Veröffentlichung nie mehr ändern), Vollbild über Capacitors SystemBars.
- `src/native/` – `ads-admob.js` (AdService mit Einwilligung), `purchases-play.js` (PurchaseService),
  `native.js` (App-Erkennung, Vibration), `plugins.js` (die Plugins; für die App mit esbuild gebündelt).
  `main.js` lädt sie statt der Demos, sobald das Spiel in der App läuft.
- `android/` – das native Projekt: Hochformat, Vollbild (`MainActivity.java`), Icons und Startbild
  (`node tools/make-icons.mjs` erzeugt die Icons), AdMob-App-ID (`android/gradle.properties`), Signatur
  (`android/app/build.gradle`).
- `datenschutz.html`, `impressum.html`, `lizenzen.html` – die Rechtstexte (Website und App), in den
  Einstellungen unter „Rechtliches“ verlinkt (`CONFIG.legal`).

**Werkzeuge (einmalig)**
- JDK 21 (Eclipse Temurin) in `%USERPROFILE%\Android\jdk-21` und das Android-SDK (Command-line Tools) in
  `%USERPROFILE%\Android\sdk` mit `platforms/android-36`, `build-tools/35.0.0` und `platform-tools`
  (installiert mit `android sdk install …`, der neuen Android-CLI im Ordner `cmdline-tools\latest\bin`).
  Liegen sie woanders: `JAVA_HOME` und `ANDROID_HOME` setzen.
- `npm install` (Capacitor, Plugins, esbuild – nur für die App, die Website braucht nichts davon).

**Bauen**
```bash
npm run build:android
```
erzeugt die Test-App `android/app/build/outputs/apk/debug/app-debug.apk` (mit Googles Test-Anzeigen). Sie heißt
„VOID RUNNERS DEV“ (App-ID mit `.dev`) und installiert sich **neben** der Play-Store-Version, mit eigenem
Spielstand – der echte Spielstand bleibt unberührt.
```bash
npm run build:android:release
```
erzeugt `android/app/build/outputs/bundle/release/app-release.aab` für die Play Console – signiert, sobald
der Upload-Schlüssel eingerichtet ist (unten). Blockiert Windows-PowerShell `npm` („UnauthorizedAccess“, keine
Skripte erlaubt), geht es ohne Umweg: `node tools/build-android.mjs --release` (bzw. ohne `--release` für die
Test-App) oder `npm.cmd run …`. Beide bauen zuerst `www/`, bündeln die Plugins, setzen
`versionName` und `versionCode` aus `CONFIG.version` (1.2.3 → 10203: jede neue Play-Version braucht eine
höhere Version, also wie bei der Website vorher anheben) und synchronisieren das Android-Projekt.

**Test-App auf dem Handy**
- Die APK aufs Handy, öffnen, „Installation aus dieser Quelle zulassen“, installieren. Vor der ersten
  Play-Version wieder deinstallieren (anderer Schlüssel, Android lehnt das Update sonst ab).
- Prüfen: Vollbild und Hochformat, Ton ab dem Start ohne Tippen (Musik aus: kein Schnipsel), Kaltstart sofort in
  den Hintergrund: keine Musik, Ton bei der Rückkehr, Vibration, die Zurück-Taste schließt
  Fenster, das Einwilligungsformular (ab dem 2. Run oder im Menü), Test-Anzeigen „Test Ad“ beim
  Wiederbeleben, Verdoppeln und Neu mischen, App-Wechsel mitten im Run (Pause, Ton kommt wieder).
- Fehlersuche: Handy per USB, am PC `chrome://inspect` – zeigt die Konsole der Test-App.

**Google Play Console** (play.google.com/console)
1. Entwicklerkonto „Für mich selbst“: 25 US-Dollar, Identitätsprüfung, Android-Gerät bestätigen.
2. App erstellen: „VOID RUNNERS“, Spiel, kostenlos.
3. Zahlungsprofil (Händlerkonto) einrichten – ohne kann die App nichts verkaufen.
4. Monetarisieren → Produkte → Einmalkaufprodukte mit genau diesen IDs: `noads` (Werbefrei), `starter`
   (Starterpaket), `pass` (Premium-Pass – wird in jeder Saison neu gekauft), je eine Kaufoption `kaufen`
   (Kaufen, „Digitale Inhalte“, abwärtskompatibel). Die Preise legst du dort fest; die App zeigt die
   Play-Preise. Achtung: „Preise im Bulk-Verfahren bearbeiten“ nimmt den Betrag **netto** – für 3,99 € in
   Deutschland 3,35 eingeben (2,99 € → 2,51, 4,99 € → 4,19), dann Deutschland in der Liste prüfen.
   Angelegt am 2026-11-07: 3,99 / 2,99 / 4,99 € (Deutschland).
5. Store-Eintrag mit den Texten und Grafiken aus `store/`.
6. App-Inhalte (alle Antworten in `store/datensicherheit.md`): Datenschutzerklärung
   `https://pettocrypto-hash.github.io/void-runners/datenschutz.html`, „enthält Werbung“, Werbe-ID-Erklärung
   (AdMob nutzt sie), Datensicherheit, Finanzfunktionen und Gesundheit (keine), KI-Kennzeichnung der
   Store-Grafiken, Altersfreigabe (IARC-Fragebogen), Zielgruppe „18 Jahre und älter“ (jede Gruppe unter 18
   bringt Teile der Familienrichtlinie mit; Jüngere können trotzdem laden), Kontaktdaten und EU-Händlerstatus (mit Werbung und
   Käufen „Händler“: Adresse, Telefon und E-Mail stehen dann öffentlich im Store).
7. Upload-Schlüssel erstellen (unten), `npm run build:android:release`, das AAB im **internen Test**
   hochladen. Käufe testest du dort ohne echte Belastung mit Lizenztestern (Einstellungen → Lizenztests).
8. **Geschlossener Test** mit mindestens 12 Testern über 14 Tage ohne Unterbrechung (Pflicht für neue private
   Konten; der interne Test zählt nicht), danach Produktionszugriff beantragen.

**AdMob** (admob.google.com)
1. Konto anlegen und die App hinzufügen (Android; mit dem Play-Eintrag verknüpfen, sobald er veröffentlicht
   ist).
2. Zwei Anzeigenblöcke erstellen: „Mit Prämie“ (Belohnungen) und „Interstitial“.
3. Datenschutz und Mitteilungen → eine DSGVO-Mitteilung für die App erstellen und veröffentlichen. Ohne sie
   zeigt die App in der EU kein Einwilligungsformular und damit keine Werbung.
4. Die echten IDs stehen schon drin (App-ID `admobAppId` in `android/gradle.properties`, die Anzeigenblöcke
   „Belohnung“ und „Interstitial“ in `CONFIG.native.admob`). Die Test-App (`npm run build:android`, ein
   Debug-Build) nimmt trotzdem immer Googles Test-Anzeigen, nur die Store-Version echte: Nie auf echte Anzeigen
   tippen, das gilt als ungültige Zugriffe und kann das Konto sperren.
5. Optional `app-ads.txt`: AdMob nennt eine Zeile, die als Datei an der Wurzel der Website liegen muss, die im
   Play-Eintrag steht. Unter `…github.io/void-runners/` geht das nicht; dafür bräuchte es eine eigene Domain
   oder das Repository `pettocrypto-hash.github.io`.

**Upload-Schlüssel** (einmalig, in PowerShell selbst ausführen – das Passwort tippst du selbst ein):
```powershell
New-Item -ItemType Directory -Force "$env:USERPROFILE\keys\void-runners"
& "$env:USERPROFILE\Android\jdk-21\bin\keytool.exe" -genkeypair -v -keystore "$env:USERPROFILE\keys\void-runners\upload.jks" -alias upload -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=Erzlicht Games, O=Erzlicht Games, C=DE"
```
Das Passwort steht in keiner Datei: `npm run build:android:release` fragt beim Start danach (die Eingabe
bleibt unsichtbar), reicht es nur diesem einen Build weiter und prüft am Ende, ob das Bundle signiert ist.
Wer lieber eine Datei nutzt: `keystore.properties` neben dem Schlüssel (`storeFile`, `storePassword`,
`keyAlias`, `keyPassword`). Der Ordner liegt bewusst außerhalb des Projekts (das Repository ist öffentlich);
`.jks` und `keystore.properties` stehen zusätzlich in `.gitignore`. Den Ordner sichern (z. B. auf einen
USB-Stick) und das Passwort im Passwort-Manager ablegen. Mit „Play App Signing“ verwaltet Google den
eigentlichen App-Schlüssel; ein verlorener Upload-Schlüssel lässt sich über den Play-Support ersetzen, kostet
aber Zeit.

**Noch offen für später**
- Belege serverseitig prüfen: Ohne eigenen Server schreibt die App Käufe nur lokal gut (wie alles Übrige).
- Optional online: `createOnlineLeaderboard({ endpoint })` in `src/services/leaderboard.js` an einen eigenen
  Server anbinden, oder Google Play Games.
- Musikrechte: Suno-Abo-Rechnung des Erstellungszeitraums aufbewahren. Alle Grafiken und Sounds sind selbst
  erzeugt (Code), es gibt keine fremden Assets oder Schriftarten.

## Lizenz und Credits

Spiel, Code und Grafiken: © Rechteinhaber dieses Projekts. Musik: erzeugt mit Suno (Pro-Plan,
kommerzielle Nutzung erlaubt). Die Web-Version nutzt keine Fremdbibliotheken; die Android-App bringt
Capacitor und seine Plugins mit (MIT, @capgo/native-purchases unter MPL-2.0) – aufgezählt in `lizenzen.html`.
