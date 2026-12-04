# Handy-Test VOID RUNNERS 2.0.1 – die echte App aus dem internen Test

Stand 03.12.2026 · versionCode 20001 · Branch `feature/v2.0`

Diesmal testest du nicht die DEV-App, sondern genau die App, die später in den Store geht. Google Play
installiert sie dir über den **internen Test**. Das ist keine Veröffentlichung: Nur die Konten auf
deiner Testerliste sehen sie.

## Vorher einrichten (einmalig, das machst du selbst)

1. **Lizenztester eintragen:** Play Console → Einstellungen → Lizenztests. Trag das Google-Konto ein,
   das auf deinem Handy angemeldet ist, Antwort „LICENSED“. Nur dann sind Käufe im Test kostenlose
   Testkäufe. **Ohne diesen Schritt kosten Käufe echtes Geld.**
2. **Handy als AdMob-Testgerät:** AdMob → Einstellungen → Testgeräte → Testgerät hinzufügen. Dafür
   brauchst du die Werbe-ID des Handys (Android-Einstellungen → Google → Alle Dienste → Werbung). Dann
   zeigt dir die echte App Test-Anzeigen. Ohne das gilt: **nie auf eine Anzeige tippen.** Klicks auf
   eigene Anzeigen können das AdMob-Konto sperren.
3. **Internen Test anlegen:** Play Console → Testen → Interner Test.
   - Unter „Tester“ eine E-Mail-Liste mit deinem Konto anlegen.
   - Ein neues Release mit der Datei `app-release.aab` (versionCode 20001) erstellen und für den internen
     Test freigeben.
   - Den Teilnahme-Link auf dem Handy öffnen, „Tester werden“ antippen, dann über Google Play aktualisieren.

## Gut zu wissen

- **Dein Spielstand:** Die Test-App ersetzt deine installierte Version, denn es ist dieselbe App. Dein
  echter 1.1.2-Spielstand wird dabei auf 2.0 umgestellt, und genau das soll der Test prüfen. Mach vorher
  einen Screenshot vom Menü zum Vergleich. Zurück auf 1.1.2 geht auf diesem Handy danach nicht mehr;
  beim Release passiert dasselbe.
- **Rangliste:** Der Server arbeitet noch mit den Regeln von 2.0.0. Die neuen Regeln (Kontingent,
  Namensfilter) kommen erst mit dem Worker-Update, und das gibt es nur mit deinem OK.
- **Debug-Overlay:** 5× auf die Versionsnummer zeigt FPS und das LOG (außerhalb eines Runs LOG, dann
  KOPIEREN). Cheats wie Zeit-Sprung oder Gott-Modus gibt es in dieser App nicht.

## Was zu prüfen ist (wichtigstes zuerst)

1. **Spielstand nach dem Update:** Sind Credits, Upgrades, Runner, Skins, Heat und Rekorde wie vorher?
2. **Käufe (nur mit Lizenztester):**
   - Ein Credit-Paket kaufen: Kommen die Credits genau einmal an?
   - Einen Exklusiv-Skin kaufen (Neon-Geist oder Sonnensturm): Ist er sofort da und gewählt?
   - Auf dem Google-Blatt abbrechen: Steht dort „Kauf abgebrochen“, und ist nichts gebucht?
   - Einstellungen → „Käufe wiederherstellen“: Wird nichts doppelt gutgeschrieben?
3. **Werbung (nur als Testgerät):**
   - Ein Werbevideo für eine Belohnung ansehen: Kommt die Belohnung genau einmal?
   - Nach dem Kauf von „Werbefrei“: Kommt keine Werbung mehr?
4. **Querformat** (Einstellungen → Ausrichtung → Querformat, das geht nur im Menü):
   - Sind die Level-up-Karten gleich groß, und steht der Text in den Kästchen?
   - Passt das Menü ganz auf den Bildschirm, mit START unten und der Kopfzeile oben?
   - Ist der Timer im Run frei?
5. **Upgrade-Klang:** Kommt beim Level-up wieder der Klang aus 1.x?
6. **Kernboost und Waffenkalibrierung** im Shop: Zeigen beide „Schaden ×… → ×…“, und erhöht jede gekaufte
   Stufe die Zahl? Die Titanhülle nennt die Regel „ein Treffer kostet immer mindestens 1 HP“.
7. **Grafik:** Einstellungen → Grafik → Maximal. Ist das Bild sichtbar schärfer als auf Hoch?
8. **Exklusiv-Skins:** Heben sich Neon-Geist und Sonnensturm im Menü und im Run deutlich ab?
   - **NOVA mit gekauftem Kühlsystem:** Kreisen die Drohnen spürbar schneller als ohne?
9. **Daily:** Jeder hat dort alle drei Spezialattacken auf Stufe 1, egal was im Shop gekauft ist.
10. **Ton beim Start:**
    - Spielt die Musik ohne Tippen?
    - App gleich nach dem Start in den Hintergrund: Bleibt es still?
    - Zurück in der App: Ist der Ton wieder da?
11. **Unterbrechungen:** Benachrichtigung, App-Wechsel, Bildschirm sperren, wie in `TESTANLEITUNG-2.0.md`
    unter Punkt 1.

## Spätspiel testen mit der DEV-App (Cheats)

Für alles, was viele Credits braucht – etwa den Kernboost Stufe für Stufe bis 25 (zusammen 4.255.800
Credits) –, gibt es die DEV-App `android/app/build/outputs/apk/debug/app-debug.apk` („VOID RUNNERS DEV“,
2.0.1). Sie ist eine eigene App mit eigenem Spielstand neben der Play-Version, kauft nichts, schickt
nichts an die Rangliste und zeigt nur Test-Werbung.

1. **Installieren:** Die Datei (35 MB) vom PC aufs Handy bringen (USB-Kabel, Google Drive) und antippen;
   „Unbekannte Apps installieren“ einmalig erlauben. Steht eine ältere DEV-App drauf, wird sie ersetzt.
2. **Cheats öffnen:** In den Einstellungen 5× auf die Versionsnummer tippen. Das Debug-Overlay zeigt
   die Knöpfe, unter anderem **Y +1 Mio** (Credits), **V Upg max** (alle Upgrades auf Max, schaltet den
   Kernboost frei), **G Gott**, **T +30s**, **X Boss**.
3. **Kernboost:** Jede Stufe einzeln kaufen und prüfen: „Schaden ×… → ×…“ steigt pro Stufe um 0,02, die
   Stufe zählt hoch (n/25), der Preis steigt, bei 25 steht „MAX“. Im Run steigen die Schadenszahlen
   leicht mit.

## Kurztest 2.0.2 (versionCode 20002)

2.0.2 bringt nur zwei Korrekturen aus diesem Test. Über den internen Test geprüft:

1. **App-Icon:** Auf dem Startbildschirm und in der App-Übersicht sind Ring, Schiff, Sterne und
   Horizont ganz zu sehen, nichts ist abgeschnitten. Manche Launcher merken sich das alte Icon; dann
   hilft ein Neustart des Handys.
2. **Dreh-Hinweis:** Im Querformat einen Kauf antippen. Hinter dem Google-Blatt steht kein „Bitte ins
   Querformat drehen“ mehr. Nach dem Kauf oder Abbruch dreht das Spiel von selbst zurück ins Querformat.

## Kurztest 2.0.3 (versionCode 20003)

2.0.3 bringt nur eine Korrektur an der Skin-Leiste im Menü. Nach dem Update auf dem Handy:

1. **Mit einem farbigen Skin** (zum Beispiel Sonnensturm) bleibt der erste Chip, Werkslack, in der
   Farbe deines Runners: VEX Blau, NOVA Rosa, KRAIT Grün – nicht gelb.
2. **Runner kaufen:** Im Karussell einen neuen Runner kurz ansehen und dann kaufen. Der Werkslack-Chip
   wechselt sofort in dessen Farbe, ohne dass du das Menü neu öffnen musst.

## Kurztest 2.0.4 (versionCode 20004)

2.0.4 bringt höhere Preise für die exklusiven Skins, zwei neu gestaltete Skins, die Kernboost-Regel für
spätere Updates und mehr Schwierigkeit: stärkere Zonen-Bosse 2–4 und Attacken gegen Bosse mit festem Maß (beides
nicht in der Daily), dazu weniger Credits aus einmaligen Erfolgen. Der ausführliche Handy-Test steht in
`PLAN-SCHWIERIGKEIT.md`. Vorher in der Play Console: die Preise von `skinghost` (4,99 €) und `skinsolar` (9,99 €) geändert
(siehe `QA-BERICHT-2.0.md`). Die App zeigt immer den Preis von Google Play.

1. **PREMIUM:** Die Pakete heißen wie bisher 5.000, 15.000 und 35.000 Credits, das Starterpaket nennt 10.000
   Credits. Neon-Geist kostet 4,99 €, Sonnensturm 9,99 €. Zeigen die Skins noch 0,99 € und 1,99 €, sind ihre
   Preise in der Play Console noch nicht geändert.
2. **Käufe (nur mit Lizenztester):** Ein 5.000er-Paket kaufen: Kommen genau 5.000 Credits an? Danach
   „Käufe wiederherstellen“: Es kommt nichts doppelt.
3. **Skins:** Starter-Chrom glänzt silbern mit Kupferspur, ein Lichtreflex läuft über den Rumpf.
   Hologramm flackert mit Scanlinien und kurzen Bildstörungen. Beide sehen im Shop, in der Skin-Leiste
   und im Run gleich aus. Fliegt man mit Starter-Chrom schräg nach links oben, wandert der Glanz ruhig mit
   und springt nicht hin und her.
4. **Kernboost:** Solange nicht alle Upgrades auf Max stehen, sagt die Kernboost-Karte „Einmal
   freigeschaltet, immer freigeschaltet – auch wenn neue Upgrades kommen.“ Wer Kernboost schon hat,
   sieht die Karte wie bisher mit „Stufe n/25“.
5. **Web-Demo** (Browser, nicht die App; lokal mit `npm run serve`, denn die Demo auf GitHub Pages bleibt
   bis zum Push 2.0.3): Neon-Geist und Sonnensturm zeigen „Nur in der Android-App“ statt eines Kaufknopfs.
6. **Erfolge:** Unter ERFOLGE zeigen offene Erfolge die neuen Beträge, zum Beispiel „Raus hier!“ 100 Credits
   (vorher 200), „Overseer offline“ 300 (vorher 500) und „Sturmbrecher“ 1.500 Credits und den Skin. Schon
   erhaltene zeigen ihren Haken und keinen Betrag mehr, nur den Skin, falls es einen gab; der Kontostand bleibt.
7. **Bosse:** Der SANDWURM (SYNTH-WÜSTE) hält spürbar länger durch als in 2.0.3. Ein VOID STORM nimmt TEMPEST nur
   ein kleines Stück vom Balken. Gegen die normale Horde wirken die Attacken wie bisher, und JÄGER und PHALANX
   halten so viel aus wie in 2.0.3.

## Rückmeldung

Schreib mir, was dir auffällt, am besten mit Screenshot, Gerät und dem Schritt, bei dem es passiert ist.
Erst nach deinem OK aus diesem Test ersetzt 2.0.1 die genehmigte 2.0.0 in der Produktion, und
veröffentlicht wird nur mit deiner ausdrücklichen Freigabe.
