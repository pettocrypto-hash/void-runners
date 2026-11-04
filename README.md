# VOID RUNNERS

Einhand-Survivors-Roguelite im Cyberpunk-Neon-Look – als Web-App (PWA) fürs Handy im Hochformat.
Du steuerst mit dem Daumen, die Waffen feuern automatisch. Alle 60 Sekunden öffnet sich ein Portal:
**jetzt sichern oder noch eine Minute riskieren?** Wer stirbt, behält nur 30 % der Credits.

Reines HTML5-Canvas mit ES-Modulen – kein Build-Schritt, keine Abhängigkeiten, installierbar und offline
spielbar. **Version 1.0.1.**

**Spielen:** <https://pettocrypto-hash.github.io/void-runners/> – am Handy öffnen und „App installieren“
bzw. „Zum Home-Bildschirm“ wählen: Vollbild, Hochformat, offline spielbar.

## Inhalt

- **Runs von 3–5 Minuten:** 6 Waffen mit je 5 Stufen und einer Evolution, 8 Passive, 5 Gegnertypen,
  Mini-Boss JÄGER alle 2 Minuten, ein Zonen-Boss pro Zone (OVERSEER, SANDWURM, VOID-HERZ), Truhen.
- **Extraktion mit Risiko:** Portal jede Minute, Heat steigt mit jeder Extraktion (mehr und zähere
  Gegner, mehr Credits), 30 %-Regel beim Tod.
- **Meta:** 3 Runner (VEX frei, NOVA und KRAIT für Credits), 3 Zonen, Shop mit 16 permanenten
  Upgrades, 2 Arsenal-Waffen (Railgun, Minenleger), Skins. Sind alle Upgrades auf Max, öffnet sich
  **Kernboost**: +2 % Schaden je Stufe, jede Stufe teurer – die endlose Credit-Senke, gilt nie in der Daily.
- **Bindung:** Daily Seed Challenge mit Bestenliste und Live-Punkten im HUD, 7-Tage-Login-Bonus,
  3 Tagesmissionen, Mining-Bot (sammelt bis zu 8 Stunden offline), Fast-geschafft-Hinweise, Sammelbuch,
  27 Erfolge, Battle Pass (Gratis- und Premium-Spur).
- **Pass-Saisons (28 Tage) mit eigenen Skins:** Neonnacht, Tiefsee, Sternenstaub, Kirschblüte, Dschungel,
  Gewitter – je 7 Skins. Ab Saison 7 wiederholen sich die Themen; der Pass sagt das offen, und Skins, die
  du schon hast, werden zu +300 Credits. Nicht abgeholte Belohnungen kommen beim Saisonwechsel automatisch.
- **Faire Monetarisierung (vorbereitet, als Mock):** Rewarded Ads (Wiederbeleben, Credits verdoppeln,
  Gratis neu mischen) – immer freiwillig, höchstens ein Interstitial alle 3 Runs und nur nach einem Tod,
  Werbefrei-Kauf, Starterpaket, Premium-Pass (nur Kosmetik und Credits, nie in der Daily). Testkäufe sind
  als solche beschriftet.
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

- **Joystick unten links** bewegt den Runner: Totzone 10 %, volles Tempo ab 72 % des Radius, der Rumpf
  dreht weich mit, der Knopf federt zurück. Einstellungen → Steuerung: „Fest“ (Standard), „Frei“ =
  Joystick dort, wo der Daumen landet, „Folgt“ = Joystick wandert mit. Am Desktop WASD/Pfeiltasten.
  Waffen feuern automatisch.
- **Level-up:** 3 Karten (Waffe, Upgrade, Passiv). Hat eine Waffe Stufe 5 und das passende Passiv,
  kommt ihre **Evolution** – mit Banner, kurzer Zeitlupe und eigenem Klang.
- **Portal (alle 60 s):** hineinfliegen → „NOCH EINE MINUTE?“ → EXTRAHIEREN (100 % der Credits, Heat
  +1) oder WEITERKÄMPFEN.
- **Bosse:** JÄGER bei 2:00, 4:00 …, Zonen-Boss bei 5:00 – sein Tod öffnet ein goldenes Portal und die
  nächste Zone.
- Der allererste Start beginnt sofort mit einem Run; Erklärungen kommen im Spiel, ohne Tutorial.
- **Einstellungen** (Zahnrad im Menü, die wichtigsten auch in der Pause): Musik, Soundeffekte, Vibration,
  Vollbild (nur im Browser-Tab; die installierte App ist ohnehin Vollbild), Steuerung, FPS anzeigen, Name
  für die Bestenliste, Käufe wiederherstellen und „Rechtliches“ mit der Datenschutzerklärung (ein Impressum
  erscheint dort, sobald es in `CONFIG.legal` eingetragen ist).

## Sound, Musik und Vibration

- **Musik:** Menü-Song, ein Song je Zone und ein Boss-Song. Der Zonen-Boss bringt seinen Song, nach seinem
  Tod läuft der Zonen-Song dort weiter, wo er aufgehört hat; der JÄGER behält den Zonen-Song. Unter
  Karten, Pause, Portal-Entscheidung, Werbung und Kaufdialog wird die Musik leiser. Fehlt eine Musikdatei
  (oder ist man offline und der Song wurde noch nie gespielt), spielt eine eingebaute Synth-Version.
- **Soundeffekte** sind komplett synthetisch (WebAudio): Kampf, Beute, Bosse, Portale und jede
  Bedienung – genau ein Klang pro Tipp, Feiern (Missionen, Erfolge, Pass-Stufen) nacheinander statt
  übereinander. Große Horden klingen dichter, aber kaum lauter als ein kleines Gefecht.
- Browser erlauben Ton erst nach dem ersten Tippen – das Spiel startet die Musik dann von selbst.
  Ist die App im Hintergrund, schläft der Ton (Akku).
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
| `tests/` | `npm test` – Simulation, Meta, Belohnungen, Dienste, PWA |
| `tools/` | Dev-Server, Headless-Browser-Check, Service-Worker-Liste, Musik-Encoder, Audio-Labor |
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
  zeigt `?debug=1` bzw. 5× Tippen auf die Versionsnummer nur die Leistungsanzeige (`src/core/host.js`).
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

Fünf instrumentale Tracks, erzeugt mit **Suno** im Pro-Plan (Liste, Links und Befehle:
[assets/music/TRACKS.md](assets/music/TRACKS.md)). Laut Suno-Bedingungen dürfen Songs, die während
eines aktiven Pro-/Premier-Abos erzeugt wurden, **kommerziell genutzt** werden – die Abo-Rechnung
als Nachweis aufbewahren. Ein Song wird ausgetauscht mit:

```bash
node tools/encode-music.mjs "<pfad>/Song.wav" zone1
```

Mit `--start <s>` beginnt ein Song später, `--gain <dB>` korrigiert die Lautstärke, `--loop <Start> <Ende>` setzt die
taktgenaue Schleife zwischen Intro und Outro (Sekunden der kodierten Datei, nach jedem neuen Kodieren neu messen –
Werte und Befehle in TRACKS.md). Fehlt eine Datei, spielt das Spiel automatisch seine eingebaute Synth-Musik. Lautstärken der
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

## Store-Release mit Capacitor – Checkliste

Capacitor verpackt die Web-App als native App für Google Play und den App Store.

**Vorbereiten**
- [ ] `npm run build:sw` und `npm run build:www` – kopiert nur das Spiel (ohne Werkzeuge/Tests) nach `www/`
  (die Install-Screenshots in `assets/screens/` braucht nur die Web-Version).
- [ ] Capacitor einrichten:
  ```bash
  npm install @capacitor/core @capacitor/cli @capacitor/android @capacitor/ios
  ```
  ```bash
  npx cap init "VOID RUNNERS" de.deinname.voidrunners --web-dir www
  ```
  ```bash
  npx cap add android
  ```
  ```bash
  npx cap add ios
  ```
  (iOS braucht einen Mac mit Xcode.) Nach jeder Änderung: `npm run build:www`, mit Plugins danach der
  esbuild-Schritt (unten), dann `npx cap sync`.
- [ ] **Kein Service Worker in der App:** die App ist ohnehin offline; `src/core/pwa.js` registriert ihn
  nicht, sobald `window.Capacitor` existiert – so lassen.
- [ ] Release-Sicherheit prüfen: In der App zeigt 5× Tippen auf die Versionsnummer nur FPS/Frame-Zeit, keine
  Cheats und keine Debug-Uhr (`src/core/host.js` erkennt die App-Hülle an `window.Capacitor`).
- [ ] Hochformat fest: Android `android:screenOrientation="portrait"` in der `AndroidManifest.xml`,
  iOS nur „Portrait“ unter *Deployment Info*. Vollbild/Statusleiste über `@capacitor/status-bar`;
  Safe Areas berücksichtigt das Spiel schon. Die Einstellung „Vollbild“ erscheint in der App nicht.
- [ ] App-Icon und Splash mit `@capacitor/assets`: Das Werkzeug liest nur feste Namen aus seinem Ordner – darum
  `assets/icons/store-1024.png` (deckend, ohne Alphakanal, wie der App Store es verlangt) nach
  `resources/icon-only.png` kopieren, dann
  ```bash
  npx @capacitor/assets generate --assetPath resources --ios --android
  ```
  (`--ios --android` lässt das Web-Manifest des Spiels unangetastet). Ein Splash braucht zusätzlich
  `resources/splash.png` (mindestens 2732 px) oder den einfachen Modus mit `logo.png`; die Optionen der
  installierten Version zeigt `npx @capacitor/assets generate --help`.
- [ ] Versionsnummern abgleichen: `CONFIG.version` (1.0.1) ↔ Android `versionName`/`versionCode` ↔ iOS
  `CFBundleShortVersionString`/`CFBundleVersion`.

**Werbung, Käufe, Bestenliste, Ton** (die Schnittstellen bleiben gleich, nur die Mocks werden ersetzt)
- [ ] **Plugins ohne Bundler laden:** Das Spiel hat keinen Build-Schritt, also löst der Browser
  `import … from '@capacitor/haptics'` (ebenso AdMob, RevenueCat) nicht auf – das Modul scheitert, und
  `main.js` schaltet die Funktion still ab. Darum eine Datei `src/native/plugins.js` anlegen, die nur die
  Plugins weiterreicht (`export { Haptics, ImpactStyle } from '@capacitor/haptics';` …), und sie nach jedem
  `npm run build:www` für `www/` bündeln (einmalig `npm install -D esbuild`):
  ```bash
  npx esbuild src/native/plugins.js --bundle --format=esm --outfile=www/src/native/plugins.js
  ```
  Die Adapter laden sie mit `await import('../native/plugins.js')` nur, wenn `window.Capacitor` existiert –
  die Web-Version lädt sie nie und behält die Mocks. Auf dem Gerät prüfen, dass Werbung, Käufe und
  Vibration wirklich ankommen (Fehler wie „Failed to resolve module specifier“ zeigt `chrome://inspect`
  bzw. Safari → Entwickler).
- [ ] `src/services/ads.js` → Adapter auf `@capacitor-community/admob`: Rewarded (Wiederbeleben,
  Verdoppeln, Neu mischen) und Interstitial mit **Test-IDs** zuerst, dann echte Anzeigenblöcke.
  Einwilligung über das Google-UMP-Formular (DSGVO; laut Plugin-README erst `AdMob.initialize()`, dann
  `requestConsentInfo()`/`showConsentForm()`, Anzeigen nur laden, solange `canRequestAds` gilt), auf iOS
  zusätzlich App Tracking Transparency. Nach `AdMob.requestConsentInfo()` den Wert
  `privacyOptionsRequirementStatus` prüfen: Bei `REQUIRED` dauerhaft die Zeile „Datenschutz-Einstellungen
  (Werbung)“ in den Einstellungen zeigen (Adapter: `privacyOptionsRequired()` → `true`,
  `showPrivacyOptions()` → `AdMob.showPrivacyOptionsForm()`) – die Einwilligung muss sich jederzeit ändern
  und widerrufen lassen.
- [ ] **Ton während echter Werbung:** vor dem Anzeigen `audio.suspend()`, nach dem Schließen
  `audio.resume()` aufrufen (der Mock duckt nur die Musik, ein echtes Video hat eigenen Ton).
- [ ] `src/services/purchases.js` → Adapter auf RevenueCat (`@revenuecat/purchases-capacitor`) oder
  `cordova-plugin-purchase`. Produkte anlegen: `noads` und `starter` (einmalig, nicht verbrauchbar),
  `pass` (je Saison). „Käufe wiederherstellen“ ist schon in den Einstellungen; Belege serverseitig prüfen.
- [ ] Optional online: `createOnlineLeaderboard({ endpoint })` in `src/services/leaderboard.js` an
  einen eigenen Server anbinden, oder Google Play Games / Game Center.
- [ ] Vibration: `src/services/haptics.js` auf `@capacitor/haptics` umstellen – iOS kennt
  `navigator.vibrate` nicht (Muster und Prioritäten bleiben, nur der Aufruf ändert sich).
- [ ] Spielstand: `localStorage` bleibt in der App erhalten; für mehr Sicherheit
  `@capacitor/preferences` als Speicher-Backend (Schnittstelle in `src/core/storage.js`).

**Store-Einträge und Recht**
- [ ] Datenschutzerklärung (wegen Werbung und Käufen Pflicht) online stellen, in Play Console und App Store
  Connect eintragen **und in der App verlinken** – Pflicht laut Google-Play-Richtlinie „Nutzerdaten“ und
  App-Store-Richtlinie 5.1.1: die Adresse in `CONFIG.legal.privacyUrl` eintragen, dann zeigen die
  Einstellungen unter „Rechtliches“ die Zeile „Datenschutz“.
- [ ] Impressum (§ 5 DDG): in beiden Store-Einträgen (Anbieterangaben/Website) und in der App erreichbar –
  `CONFIG.legal.imprintUrl` (Zeile „Impressum“; dieselbe Adresse für beides ergibt eine Zeile „Datenschutz &
  Impressum“). In der nativen App prüfen, dass die Links den Browser öffnen, sonst über `@capacitor/browser`.
- [ ] EU-Händlerstatus (Digital Services Act) in Play Console und App Store Connect angeben – mit Werbung und
  Käufen in der Regel „Händler“: Dann stehen Adresse, Telefon und E-Mail öffentlich im Store (Apple bietet
  Apps ohne diese Angabe in der EU nicht an).
- [ ] Google Play: Formular „Datensicherheit“, Werbe-ID-Erklärung (AdMob nutzt sie), Altersfreigabe
  (IARC-Fragebogen), Zielgruppe ab 13 Jahren (eine jüngere Altersgruppe unterstellt die App der
  Familienrichtlinie: nur dafür zertifizierte Werbe-SDKs), Hinweis „Enthält Werbung“ und „In-App-Käufe“.
  App Store: „App-Datenschutz“-Angaben, Altersfreigabe, Datenschutz-Manifest `PrivacyInfo.xcprivacy`
  (Capacitor-Doku „Privacy Manifest“; fehlen die Angaben, weist App Store Connect den Upload zurück).
- [ ] Open-Source-Hinweise: Capacitor und die Plugins stehen unter MIT-Lizenz – ihre Lizenztexte in der App
  oder auf der Rechtliches-Seite nennen.
- [ ] Store-Grafiken: Screenshots im Hochformat (z. B. 1080 × 1920 und 1290 × 2796), Play-Feature-Grafik
  1024 × 500, Beschreibung auf Deutsch (und Englisch).
- [ ] Musikrechte: Suno-Abo-Rechnung des Erstellungszeitraums aufbewahren (siehe oben). Alle Grafiken
  und Sounds sind selbst erzeugt (Code), es gibt keine fremden Assets oder Schriftarten.
- [ ] Neues privates Play-Entwicklerkonto (nach dem 13.11.2023 angelegt): Vor dem Antrag auf
  Produktionszugriff braucht es einen **geschlossenen** Test mit mindestens 12 Testern, 14 Tage ohne
  Unterbrechung – der interne Test-Track zählt nicht (Organisationskonten sind ausgenommen). Die zwei
  Wochen einplanen.
- [ ] Testen: interner Test-Track (Play Console) bzw. TestFlight, dabei auch ein schwaches Android-Gerät,
  Offline-Start, Unterbrechungen (Anruf, App-Wechsel – der Ton muss danach wiederkommen), Käufe und
  Werbung mit Test-Konten, ein Hördurchgang mit Kopfhörern und Lautsprecher.
- [ ] Upload-Schlüssel (`.jks`) und seine Passwörter außerhalb des Projektordners aufbewahren (z. B.
  `%USERPROFILE%\keys\`) und sichern; Passwörter nie in `capacitor.config.*` (`android.buildOptions`) oder
  `build.gradle` eintragen – das Repository ist öffentlich, und GitHub Pages liefert jede Datei darin aus.
- [ ] Release: AAB über die Play Console, iOS-Archiv über Xcode / App Store Connect.

## Lizenz und Credits

Spiel, Code und Grafiken: © Rechteinhaber dieses Projekts. Musik: erzeugt mit Suno (Pro-Plan,
kommerzielle Nutzung erlaubt). Die Web-Version nutzt keine Fremdbibliotheken (die native App bringt
Capacitor und seine Plugins mit, siehe Checkliste).
