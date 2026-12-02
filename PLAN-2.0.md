# VOID RUNNERS 2.0 – Bestandsaufnahme und Umsetzungsplan

Stand: 01.12.2026 · Ergebnis von Phase 0 · Es wurde keine Spieldatei geändert, nur diese Datei ist neu.

Verbindlicher Ablauf: Entwickeln → intern testen → Fehler beheben → GitHub-Push (Feature-Branch) →
Smartphone-Test durch dich → deine Freigabe → finaler Build → Google Play. Ohne dein ausdrückliches OK wird
nichts veröffentlicht, nichts auf `main` gepusht und nichts in der Play Console ausgelöst.

**Fortschritt (Stand 02.12.2026, alles lokal auf `feature/v2.0`, nichts gepusht):**

| Phase | Stand | Doku |
|---|---|---|
| 0 Analyse | fertig | diese Datei |
| 1 Freeze-Fehler | fertig (gehärtet; Ursache erst mit Handy-Log belegt) | ARCHITECTURE.md §17 |
| 2 Zone 4 ION-STURM | fertig | §18 |
| 3 Effekt-Skins | fertig | §19 |
| 4 PHALANX, TEMPEST | fertig | §20 |
| 5 Spezialattacken | fertig | §21 |
| 6 Langzeitmotivation | fertig | §22 |
| 7 Suno-Audio | fertig: 5 Songs, 4 Akzente, Lautstärkeregler | §23, `assets/music/TRACKS.md` |
| Rangliste L1–L6 | fertig, kommt mit 2.0 (02.12.2026). Server live, im Spiel auf `feature/v2.0` aktiv. Vor dem Release: L7 | ARCHITECTURE.md §24, `PLAN-LEADERBOARD.md`, `backend/README.md` |
| 8 Balancing und Performance | fertig | ARCHITECTURE.md §25 |
| 9 Spielstände | fertig | ARCHITECTURE.md §26 |
| 10 Qualitätssicherung | fertig | QA-BERICHT-2.0.md, ARCHITECTURE.md §27 |
| 11 Push und Handy-Test | offen, nur mit deinem OK | – |
| 12 Release | offen, nur nach deiner Freigabe | – |

---

## 1. Wo das Projekt heute steht

| Bereich | Stand |
|---|---|
| Code lokal | Version 1.1.2 (versionCode 10102) liegt **uncommittet** auf `main`: 12 geänderte Dateien + `store/tester-aufruf.md` |
| GitHub / PWA live | `origin/main` = 1.1.1 (Commit `7df7867`), GitHub Pages liefert diese Version aus. Das Repo ist öffentlich |
| Google Play | Geschlossener Test „Alpha“ mit 1.1.2 aktiv. **Produktionszugriff ist erteilt**, der Produktions-Track ist noch leer (nichts öffentlich) |
| Tests | `npm test`: 177 von 177 grün (70 s). Service Worker aktuell (`1.1.2-02ef911ff06c`) |
| Umfang | rund 45.000 Zeilen: reine Simulation (`src/game`), Meta-Logik (`src/meta`), Render, UI, Dienste, Android-Adapter |
| Suno | Konto im **Premier-Plan** (kommerzielle Nutzung enthalten), Laufzeit bis **15.12.2026**, 8.520 Song-Credits, **57 Downloads** übrig. Die fünf vorhandenen Songs entstanden im Pro-Plan (`assets/music/TRACKS.md`) |

### Was es schon gibt (wird erweitert, nicht doppelt gebaut)

- **Spielkern:** fester Zeitschritt 60 Hz, deterministische Simulation mit Seed, Objekt-Pools (500 Gegner, 600 Geschosse,
  2.000 Partikel), räumliches Raster, Bot für automatische Testläufe.
- **Inhalt:** 3 Zonen (NEON-DISTRIKT, SYNTH-WÜSTE, VOID-KERN), 5 Gegnertypen, Mini-Boss JÄGER, 3 Zonen-Bosse
  (OVERSEER, SANDWURM, VOID-HERZ), 6 Waffen mit 6 Evolutionen, 8 Passive, 3 Runner, 51 Skins.
- **Ablauf:** Ein Run spielt genau eine Zone (Auswahl im Menü). Portale jede Minute, JÄGER alle 2 Minuten, Zonen-Boss
  bei 5:00, danach endlos. Der Boss-Sieg schaltet die nächste Zone frei.
- **Langzeit:** Daily-Seed-Challenge mit lokaler Bestenliste, 3 Tagesmissionen (13 Typen), 7-Tage-Login-Bonus,
  Mining-Bot (8 h Deckel, Zeitstempel-sicher), 27 Erfolge, Sammelbuch (29 Einträge), 16 Dauer-Upgrades + Kernboost,
  Battle Pass mit 6 Saison-Themen, Heat-System.
- **Spielgefühl:** Hit-Stop, Zeitlupe, Kamera-Shake, Schadenszahlen, Treffer-Blitz, Haptik – alles vorhanden.
- **Technik:** PWA mit Service Worker, Capacitor-8-App (AdMob mit Einwilligung, Play Billing), Speicherstand mit
  Version 2, Migrationen, Backup und Schutz vor kaputten Daten.

### Was es noch nicht gibt

- Keine aktive Fähigkeit, kein Dash, keine zweite Eingabe: die Simulation kennt nur die Lenkrichtung.
- Skins ändern nur Schiffs- und Spurfarbe, keine Effekte. Die Skin-Auswahl liegt im Shop, nicht im Hauptmenü.
- Zonen unterscheiden sich nur durch Farbpalette, Gegnermischung und Multiplikatoren – der Hintergrund ist dieselbe
  Grafik in anderer Farbe.
- Bosse haben höchstens **eine** Vorwarnung gleichzeitig und nur vier Arten (Bahn, Zielen, Ring, Teleport).
- Keine Lautstärkeregler (nur Musik an/aus, Effekte an/aus). Keine Qualitätsstufen, keine FPS-abhängige Drosselung.
- Ein laufender Run wird nicht gesichert: Beendet Android die App im Hintergrund, ist der Run weg.

---

## 2. Technische Schwachstellen

### 2.1 Freeze bei Push-Benachrichtigungen (Phase 1)

Die Ursache ist **noch nicht bewiesen** – das geht nur am echten Gerät. Der Code zeigt aber sechs konkrete
Schwachstellen, die zu genau diesem Verhalten führen können:

1. **Jeder Fokusverlust öffnet die Pause.** `window.blur` ruft sofort `autoPause()` (`src/main.js:3898`) und wirft
   alle Finger weg (`src/core/input.js:335`). Nimmt ein Benachrichtigungs-Banner oder die Benachrichtigungsleiste dem
   Fenster kurz den Fokus, steht das Spiel und wartet auf WEITER. Es gibt kein automatisches Weiterspielen, wenn der
   Fokus nach einer Sekunde zurück ist.
2. **Keine Android-Lifecycle-Anbindung.** Das Spiel hört nur auf Web-Ereignisse (`visibilitychange`, `pagehide`,
   `blur`, `focus`). Die Capacitor-Ereignisse `pause` und `resume` werden nicht genutzt. In der Android-WebView kommen
   die Web-Ereignisse je nach Hersteller unvollständig an (zum Beispiel `blur` ohne späteres `focus`).
3. **Die Spielschleife hängt im Leerlauf an einem Timer.** Auf ruhigen Bildschirmen (Menü, Pause, Ergebnis) plant
   `loop.throttle` den nächsten Frame per `setTimeout` (`src/core/loop.js:78`). Android kann WebView-Timer global
   anhalten (`pauseTimers`, bekannt im Zusammenspiel mit Werbe-SDKs). Dann kommt kein Frame mehr. Dasselbe gilt für
   rund 45 UI-Timer, zum Beispiel die 150-ms-Bestätigung der Level-up-Karten: Feuert sie nie, bleibt der Bildschirm
   stehen. Es gibt keinen Wächter, der eine tote Schleife neu startet.
4. **Audio hat nur einen Rückweg.** `audio.resume()` läuft nur bei `visibilitychange → sichtbar`. Fehlt dieses
   Ereignis, bleibt der Ton stumm, bis die App neu startet.
5. **Hoher Speicherbedarf im Hintergrund.** Ein entpackter Song belegt rund 70 MB und bleibt geladen, wenn die App in
   den Hintergrund geht. Das macht es wahrscheinlicher, dass Android den WebView-Prozess beendet. Dieser Fall
   (`onRenderProcessGone`) wird nicht abgefangen.
6. **Laufender Run ungesichert** (siehe oben): nach einem Prozess-Ende im Hintergrund sind Run und Credits verloren.

### 2.2 Weitere Schwachstellen

- **Performance:** keine Qualitätsstufen und keine FPS-Rückkopplung. Große additive Partikel bei DPR 2 sind auf
  Mittelklasse-Handys das größte Ruckel-Risiko. Über 1.400 Partikeln werden neue Effekte still ausgedünnt.
- **Stille Obergrenzen:** 4 Boss-Plätze, 150 Boss-Geschosse, 64 Ringe, 500 Gegner – wird eine Grenze erreicht, fällt
  Arbeit ohne Meldung weg.
- **Doppelt gepflegte Listen:** Boss-IDs stehen fest in `src/meta/profile.js:94` und `src/meta/collection.js:36`. Ein
  neuer Boss, der dort fehlt, verliert seine Abschüsse beim Laden.
- **Fest verdrahtete „3 Zonen“:** Daily-Rotation (`config.js:1060`, Formel in `daily.js:104`), Menü-Raster
  (`css/ui.css:4216`), mehrere Tests.
- **Debug-APK kollidiert mit der Play-Version:** gleiche App-ID, andere Signatur. Zum Testen müsste man die Play-App
  deinstallieren und verlöre den Spielstand.
- **Tests fehlen für:** App-Lifecycle, Render-Leistung, echte alte Spielstände als Dateien.
- **Doku weicht ab:** `ARCHITECTURE.md` nennt noch Profil-Version 1, 16 Skins und 26 Erfolge (Code: 2, 51, 27).

---

## 3. Umsetzungsplan

Größe: K = klein, M = mittel, G = groß. Jede Phase endet mit grünen Tests und einem lokalen Commit auf
`feature/v2.0`. Gepusht wird erst in Phase 11.

### Vorbereitung (K)

- Branch `feature/v2.0` von `main` anlegen. Erster Commit: der heutige 1.1.2-Stand, so wie er im geschlossenen Test
  liegt. `main` bleibt unberührt.
- Debug-Variante der App mit eigener ID (`….voidrunners.dev`, Name „VOID RUNNERS DEV“), damit Testversionen
  **neben** der Play-App installierbar sind und deinen echten Spielstand nicht anfassen.
- Echte 1.1.2-Spielstände als Testdateien ablegen (frisch, mittel, spät, mit Pass, beschädigt).

### Phase 1 – Freeze-Bug und Pause/Resume-Architektur (G, zuerst)

1. **Diagnose am Gerät:** Debug-App per USB, Chrome-Fernanalyse. Benachrichtigungen werden per `adb` gezielt
   ausgelöst. Ein Protokoll zeichnet Sichtbarkeit, Fokus, Android-`pause`/`resume`, Frame-Takt, Timer-Takt und
   Audio-Zustand auf. Erst damit steht die Ursache fest.
2. **Neues Modul `src/core/lifecycle.js`:** eine einzige Quelle für den App-Zustand – aktiv, unfokussiert, verborgen –
   gespeist aus Web-Ereignissen **und** den Capacitor-Ereignissen.
   - Kurzer Fokusverlust bei sichtbarem Spiel (Banner): Simulation hält sofort an, **ohne** Pause-Fenster. Kommt der
     Fokus innerhalb einer kurzen Frist zurück, läuft das Spiel mit sanftem Zeit-Anlauf weiter.
   - Echter Wechsel in den Hintergrund oder längerer Fokusverlust: kontrollierte Pause mit Pause-Fenster wie bisher.
3. **Spielschleife härten:** Leerlauf-Drosselung ohne Timer (Frames überspringen statt `setTimeout`), ein Wächter
   startet die Schleife neu, wenn sie trotz sichtbarer App steht. Garantiert nur eine Schleife, Zeitbasis wird bei
   jeder Rückkehr neu gesetzt (kein Delta-Sprung).
4. **Ablauf-kritische UI-Timer** (Karten-Bestätigung, Schließen von Fenstern) laufen über die Frame-Uhr oder bekommen
   eine Absicherung.
5. **Android:** `MainActivity` setzt beim Zurückkehren die WebView-Timer fort und fängt ein Ende des WebView-Prozesses
   ab (Neuladen statt Absturz). System-Leisten werden nicht mehr bei jedem Fokuswechsel neu versteckt.
6. **Audio:** sauber anhalten und fortsetzen, Zustand nach der Rückkehr prüfen, bei Bedarf beim nächsten Tippen
   nachholen. Entpackte Songs im Hintergrund freigeben.
7. **Run-Sicherung:** Beim Wechsel in den Hintergrund wird der komplette Run gespeichert (`src/game/snapshot.js`).
   Beendet Android die App, bietet der nächste Start „Run fortsetzen“ an – pausiert, an derselben Stelle. Die
   Sicherung wird beim Laden verbraucht, also kein Zurückspulen. Ein automatischer Test prüft: sichern →
   wiederherstellen → weiterspielen ergibt exakt denselben Verlauf wie ohne Unterbrechung.
8. **Tests:** Zustandsautomat als reine Logik getestet, Browser-Abläufe für verborgen/sichtbar, Fokus weg/zurück,
   angehaltene Timer, lange Hintergrundzeit.

**Zwischentest durch dich** direkt nach Phase 1 (Debug-App auf deinem Handy): Banner, Benachrichtigungsleiste,
App-Wechsel, Bildschirmsperre, lange Hintergrundzeit. Erst danach bauen wir Inhalte darauf.

### Phase 2 – Vierte Zone (G)

Arbeitstitel **ION-STURM**: tiefes Nachtblau, elektrisches Blau und Weiß – farblich klar getrennt von Cyan/Magenta,
Orange/Violett und Grün/Rot.

- **Eigener Hintergrund:** Der Renderer bekommt einen Themen-Haken pro Zone (bisher nur Farbe). ION-STURM erhält
  Wolkenbänder, Wetterleuchten und Regen-Partikel statt des Neon-Rasters.
- **Zonen-Mechanik:** Blitzeinschläge mit Vorwarnung am Boden, die Spieler **und** Gegner treffen – wer gut steht,
  lässt den Sturm für sich arbeiten.
- **Neues System „Gefahrenfelder“** (gepoolt, in der Simulation): mehrere Vorwarnungen gleichzeitig. Darauf bauen
  Zone, neue Gegner und neue Bosse auf. Der Test-Bot lernt, ihnen auszuweichen.
- **Zwei neue Gegner:** FUNKE (schneller Zickzack-Schwarm) und WEBER (zieht eine kurzlebige Stromspur hinter sich).
- **Schwierigkeit und Belohnung:** Leben ×2,8, Credits ×3,0 als Startwerte, danach mit den Balance-Tests eingestellt.
  Eigener Erfolg, Sammelbuch-Einträge, Skin als Belohnung.
- **Freischaltung:** nach dem Sieg über VOID-HERZ. Wer Zone 3 schon geschafft hat, hat Zone 4 sofort.
- **Daily:** neue Rotationsformel für 4 Zonen, gültig ab einem festen Stichtag.
- Anzupassen: Menü-Raster, Musik-Zuordnung, Symbole, betroffene Tests.

### Phase 3 – Skins und Charakteranpassung (M)

- Skins bekommen ein optionales Effekt-Feld: Spur-Stil (Puls, Flamme, Glitch, Blitz, Prisma), Aura, Triebwerksfunken.
  Rein optisch, kein Spielvorteil.
- **Sechs neue Skins** mit Effekt. Freischaltung: drei im Shop gegen Credits, drei über neue Erfolge (Zone 4,
  neuer Mini-Boss, Spezialattacken).
- **Skin-Wahl im Hauptmenü** direkt unter der Runner-Auswahl, mit Live-Vorschau am Menü-Schiff.
- Alle bisherigen Skins, Runner und Freischaltungen bleiben unverändert (IDs werden nie umbenannt).

### Phase 4 – Bosse (G)

- **TEMPEST** (Zonen-Boss ION-STURM), 3 Phasen: Blitz-Salven mit mehreren Vorwarnungen, rotierendes „Blitzrad“,
  Funken-Schwärme, Phase 3 mit schrumpfendem Sturmauge.
- **PHALANX** (zweiter Mini-Boss, wechselt sich in allen Zonen mit dem JÄGER ab): Frontschild, der Treffer von vorn
  fast ganz abwehrt – man muss ihn umlaufen. Angriffe: Sturmlauf, Schockwelle, Minenfeld.
- Jede Attacke mit mindestens 0,6 s sichtbarer Vorwarnung, Lebensleiste mit Phasenmarken, eigene Klänge, Banner,
  Belohnungen über den vorhandenen Weg (XP, Credit-Cache, Truhe).
- Boss-Liste wird aus der Konfiguration abgeleitet statt doppelt gepflegt.

### Phase 5 – Spezialattacken (G)

- **NEON NOVA:** Druckwelle um den Spieler – Schaden, Rückstoß, löscht gegnerische Geschosse im Radius.
- **PHANTOM DASH:** kurzer Sprint in Lenkrichtung, währenddessen unverwundbar.
- **VOID STORM:** Sturmfeld über der dichtesten Gegnergruppe, tickt mehrere Sekunden.
- **Simulation:** Eingabe wird um Auslöser erweitert. Alles bleibt deterministisch, der Bot nutzt die Fähigkeiten.
- **Bedienung mit einer Hand:** drei Knöpfe am rechten Rand über der Daumenzone, mit Abklingring. Springt der Daumen
  vom Stick zum Knopf, bleibt die Lenkrichtung kurz erhalten. Zweiter Finger geht auch. Optional „Auto-Spezial“ in
  den Einstellungen. Tastatur zum Testen.
- **Freischalten und Verbessern:** eigener Shop-Reiter, je Fähigkeit 3 Stufen (Abklingzeit, Wirkung, Zusatzeffekt).
  In der Daily gelten für alle dieselben Grundwerte.

### Phase 6 – Gameplay und Langzeitmotivation (M)

Fast alles existiert. Ergänzt wird gezielt:

- Tagesmissionen: 5 neue Typen (Zone 4, neue Bosse, Spezialattacken).
- Erfolge: von 27 auf etwa 40. Sammelbuch: neue Gegner, Bosse, Fähigkeiten.
- Dauer-Upgrades: 3 bis 4 neue. ~~Hinweis: Kernboost-Käufe sperren sich dadurch wieder~~ – deine Entscheidung vom
  02.12.2026: Wer Kernboost einmal frei hatte (auch in 1.1.2), behält ihn; neue Spieler brauchen alle Upgrades auf Max.
- Level-up-Karten zeigen Zahlen „vorher → nachher“ (bisher nur Text).
- Trefferfeedback für neue Inhalte, klarere Belohnungsanzeige, Fortschrittsanzeige zur nächsten Freischaltung.
- Mining-Bot, Login-Bonus, Daily und Bestenliste bleiben wie sie sind (erfüllen die Vorgaben schon).

### Phase 7 – Audio mit Suno (G, zeitkritisch bis 15.12.)

Geplante Stücke – die endgültige Auswahl wird in `assets/music/TRACKS.md` dokumentiert:

| Nr. | Einsatz | Charakter | Form |
|---|---|---|---|
| 1 | Hauptmenü | atmosphärisch, weit, Cyberpunk | Schleife 90–120 s |
| 2–4 | Zonen 1 bis 3 | treibend, je Zone eigene Farbe | Schleifen 90–120 s |
| 5 | Zone 4 ION-STURM | kalt, elektrisch, gewittrig | Schleife 90–120 s |
| 6 | Mini-Boss | Druck über dem Zonen-Song | Schleife 60–90 s |
| 7 | Zonen-Boss | dunkel, intensiv, dynamisch | Schleife 90–120 s |
| 8 | Extraktion | Spannung, solange das Portal offen ist | kurze Schleife |
| 9 | Game Over / Ergebnis | ruhig, emotional | kurze Schleife |
| 10–15 | Akzente | Level-up, Evolution, Sieg, Freischaltung, Spezialattacke, Game Over | Einzelklänge 1–4 s |

Soundeffekte: Plasma- und Energiewaffen, Explosionen, Energieimpulse, Boss-Angriffe, Treffer und Zerstörung, Dash
und Spezialfähigkeiten, Menü und UI, Belohnungen, Evolution, Portal.

- **Vorgehen:** gemeinsamer Stil-Block in allen Prompts (gleiche Klangfarben, verwandte Tonarten) für den
  Wiedererkennungswert. Mehrere Varianten je Stück, Vergleich, Auswahl mit Begründung.
- **Effekte:** häufige Kampfklänge bleiben synthetisch (keine Verzögerung, variieren, kein Speicher). Große Momente
  bekommen Samples aus Suno – sofern die Qualität dort für Einzelklänge reicht. Das prüfe ich zuerst; sonst erweitere
  ich den Synthesizer.
- **Technik:** Lautstärkeregler für Musik und Effekte, Sample-Spieler für Akzente, kürzere Schleifen (halber
  Speicherbedarf), Boss-Übergänge, sauberes Pausieren über das neue Lifecycle-Modul.
- **Grenzen:** 57 Downloads im laufenden Monat. Bei Login, Captcha oder Zahlung halte ich an. Kein Kauf, keine
  Verlängerung ohne dich.

### Phase 8 – Balancing und Performance (M)

- Automatische Qualitätsstufen nach gemessener Framezeit: Partikel-Budget, Glow-Größe, Auflösung.
- Bekannte Allokationen im Kampf beseitigen, Obergrenzen melden statt still verwerfen, Sprite-Speicher begrenzen.
- Neue Messung im Browser-Test: Framezeit unter 4-facher CPU-Drosselung, Partikel-Sättigung, 4 Bosse gleichzeitig.
- Balance über Bot-Läufe in allen 4 Zonen: Boss-Zeiten, Credits pro Minute, Fähigkeiten.

### Phase 9 – Spielstände (M, läuft mit jeder Phase mit)

- Profil-Version 3 mit Migration 2 → 3. Neue Felder: Fähigkeiten, Lautstärken, Zone 4, neue IDs.
- Keine ID wird umbenannt, keine Liste gekürzt, Credits und Freischaltungen bleiben.
- Tests mit echten 1.1.2-Spielständen: Upgrade, Rückweg auf die alte Version, beschädigte Daten, wartender
  `pendingDeath`-Eintrag.
- App-ID und WebView-Herkunft bleiben unverändert (sonst wären Spielstände verwaist).

### Phase 10 – Qualitätssicherung (M)

Automatische Tests, Browser-Abläufe im Handy-Format, manuelle Prüfung aller Pflichtpunkte aus deinem Auftrag.
Ergebnis: `QA-BERICHT-2.0.md` mit bestanden, fehlgeschlagen, behoben, Einschränkungen, offen. Kritische Fehler
stoppen den Push.

### Phase 11 – GitHub-Push und dein Test (K)

- Push nur von `feature/v2.0`. GitHub Pages bleibt bei der Live-Version, weil es nur `main` ausliefert.
- Du bekommst: Branch, Commit-ID, Änderungsprotokoll, QA-Bericht, bekannte Probleme und zwei Testwege:
  1. **Debug-App „VOID RUNNERS DEV“** als APK – neben der Play-App installierbar, mit Test-Werbung.
  2. Auf Wunsch die signierte Vorabversion im **internen Test-Track** – nur so lässt sich das Update mit deinem
     echten Spielstand prüfen. Das ist keine Veröffentlichung, braucht aber dein OK und dein Schlüssel-Passwort.

### Phase 12 – Finale Veröffentlichung (K, nur nach deiner Freigabe)

Rückmeldungen einarbeiten, kompletter Regressionstest, Version 2.0.0 (versionCode 20000), Service Worker und
Manifest prüfen, signiertes AAB, Store-Texte und Screenshots für die neuen Inhalte, Merge nach `main` (damit geht
die PWA live), Upload in die Play Console. Jeder dieser Schritte einzeln mit deinem OK.

---

## 4. Offene Entscheidungen

1. **Wie sieht der Freeze genau aus?** Play-App oder Browser-Version? Steht das Bild ohne Pause-Fenster, oder
   erscheint „PAUSE“? Hilft Tippen? Bei welcher Art Benachrichtigung? Kannst du USB-Debugging am Handy einschalten?
2. **1.1.2 jetzt öffentlich machen oder auf 2.0 warten?** Der Produktions-Track ist frei. Möglich wäre auch: den
   Freeze-Fix aus Phase 1 als 1.1.3 zuerst veröffentlichen und 2.0 danach.
3. **Zone 4:** ION-STURM wie beschrieben, oder ein anderes Thema?
4. **Spezialattacken:** alle drei gleichzeitig im Run (drei Knöpfe), oder Auswahl von einer bis zwei im Menü?
5. **Suno:** Das Abo endet am 15.12. Musik bis dahin produzieren, oder verlängerst du?

Ohne Antwort gelten meine Vorschläge: Zone ION-STURM, alle drei Fähigkeiten gleichzeitig, Musik vor dem 15.12.
