# QA-Bericht VOID RUNNERS 2.0

Erstellt 02.12.2026 (Phase 10 aus `PLAN-2.0.md`) · Stand 04.12.2026: **2.0.4 im Play Store veröffentlicht** (davor 2.0.3) · Branch `feature/v2.0`, auf GitHub gleich `main`

**Update (04.12.2026, 14:15):** 2.0.4 (versionCode 20004) ist im Play Store veröffentlicht: Produktion, voller Roll-out, 178 Länder/Regionen. Eingereicht um 13:42, von Google zwischen 14:07 und 14:14 genehmigt, mit deinem OK um 14:15 veröffentlicht. Vorher, je mit deinem OK: die Preise der beiden Skins in der Play Console geändert (Punkt 9) und den signierten Build gegen 2.0.3 geprüft (gleiches Upload-Zertifikat, nativer Teil byte-gleich, jede geänderte Spieldatei gleich dem Repo). Den Handy-Test hast du mit der DEV-APK gemacht: schwer genug (Punkt 12). Was 2.0.4 bringt: Abschnitt „2.0.4“ weiter unten. Die Web-Demo auf GitHub Pages ist ebenfalls 2.0.4. Play nennt zu 20004 drei Empfehlungen (zweimal randlose Anzeige, einmal R8); sie betreffen den nativen Teil, der seit 2.0.3 unverändert ist.

**Update (04.12.2026):** 2.0.3 (versionCode 20003) ist im Play Store veröffentlicht: Produktion, voller Roll-out, 178 Länder/Regionen. Eingereicht um 00:21, von Google um 00:43 genehmigt, mit deinem OK um 00:48 veröffentlicht. Es bringt nur die Korrektur am Werkslack-Chip (Befund 1 unter „Nach dem Release von 2.0.2“). Die Web-Demo auf GitHub Pages ist ebenfalls 2.0.3. Auf dem Handy noch zu sehen: Kurztest 2.0.3 in `TESTANLEITUNG-2.0.1.md`.

**Release (03.12.2026):** 2.0.2 (versionCode 20002) ist im Play Store veröffentlicht: Produktion, voller Roll-out, 178 Länder/Regionen. Eingereicht um 22:47, von Google bis 23:04 genehmigt, mit deinem OK gegen 23:07 veröffentlicht – zusammen mit dem englischen Store-Eintrag, den neuen Grafiken, der Inhaltseinstufung und der Datensicherheit. 2.0.0 und 2.0.1 gingen nie in die Produktion; 2.0.1 lief nur im internen Test. Die Rangliste war direkt davor leer. Die Web-Demo auf GitHub Pages ist ebenfalls 2.0.2. Auf dem Handy noch zu sehen: das kleinere Icon und der Dreh-Hinweis unter dem Kaufblatt (Kurztest 2.0.2 in `TESTANLEITUNG-2.0.1.md`).

**Ergebnis (02.12.2026):** Kein kritischer Fehler ist offen. Der Push von `feature/v2.0` kann mit deiner Freigabe folgen (Phase 11). Zwei Dinge lassen sich nur auf deinem Handy beweisen: dass der Freeze bei Benachrichtigungen behoben ist, und wie Haptik, Ton und Leistung am Gerät wirken.

## Wie getestet wurde

- **Automatische Tests:** `npm test`, 342 Tests in 21 Dateien, alle grün (Stand Phase 12). Simulation, Bosse, Zone 4, Fähigkeiten, Skins, Shop, Spielstände mit echten 1.1.2-Dateien, Rangliste, Lifecycle, Service Worker und Qualitätsstufen.
- **Browser im Handy-Format** (Headless-Chrome, 390 × 844 bei DPR 3, Touch-Emulation): echte Runs mit Renderer, Ton und Oberfläche. Die Szenarien liegen in `tools/qa-flows.js`, damit man sie wiederholen kann.
- **Gegenproben:**
  - zwei unabhängige Prüfungen aller Pflichtpunkte deines Auftrags gegen den Code
  - eine absichtlich eingebaute Migration, die Waffen verliert. Die Spielstand-Tests werden davon rot.
- **Android:** Debug-APK mit Gradle gebaut, Capacitor 8, inklusive der neuen `MainActivity`.
- **Schlusslauf mit dem endgültigen Code:** alle vier Zonen (je JÄGER, PHALANX und Zonen-Boss mit 3 Phasen, Extraktion, Ergebnis-Song), Unterbrechungen samt Neustart, Offline-Kalt- und -Warmstart, Menü-Szenario. Alles grün, ohne Fehler in der Konsole. Gespielt haben auch die neuen Klänge: PHALANX-Minen 5–10×, TEMPEST-Blitze 30×, Blitzrad 3×, Sturmauge 1× je Run.

## Pflichttests aus deinem Auftrag

| Pflichttest | Ergebnis | Wie geprüft |
|---|---|---|
| Alle bisherigen Level | bestanden | Zonen 1–3 im Browser: Mini-Boss JÄGER (2:00), PHALANX (4:00), Zonen-Boss mit 3 Phasen (OVERSEER, SANDWURM, VOID-HERZ), goldenes Portal, Extraktion, Ergebnis, Credits gebucht, nächste Zone frei. Dazu die Balance-Tests der Simulation. |
| Neue vierte Zone | bestanden | ION-STURM mit JÄGER, PHALANX und TEMPEST, bis zu 48 Sturm-Gefahren gleichzeitig, eigene Musik (`zone4`, `boss4`). Ein später 1.1.2-Spielstand öffnet sie. |
| Neue Bosse | bestanden, nachgebessert | TEMPEST: 3 Phasen, Blitzsalven, Blitzrad, Sturmauge. PHALANX: 2 Phasen, Frontschild, Sturmlauf, Minen. Erst in dieser Phase bekamen beide einen eigenen Körper und eigene Klänge (siehe Fehler 2 und 3). |
| Spezialattacken | bestanden, nachgebessert | Alle drei im Browser vom Bot eingesetzt. 14 Tests, darunter die neue Meisterstufe (Fehler 4). Tasten 1/2/3 am PC. |
| Skins und Freischaltungen | bestanden | 7 neue Skins mit Effekten, Kauf über Credits oder Erfolge, Skin-Leiste im Menü, Vorschau am Runner. Kein Spielvorteil (Test). Alle 51 alten Skins bleiben. |
| Meta-Shop | bestanden | Alle Reiter öffnen, SPEZIAL mit Stufentexten, auf 5 Bildschirmgrößen ohne Überlauf. |
| Speichern und Laden | bestanden | 14 Tests mit echten 1.1.2-Spielständen: Update, erneutes Speichern, Rückweg auf 1.1.2, beschädigte Daten, wartender Tod. Ein später 1.1.2-Spielstand startet im echten Spiel. |
| Daily-System | bestanden | Der Daily-Run startet mit dem Tages-Seed, Heat 0 und ohne Shop-Boni. Bestenliste, Login und Missionen per Test. |
| Offline-Fortschritt | bestanden | Der Mining-Bot ist auf 8 Stunden gedeckelt (9 h und 24 h zahlen 240 wie 8 h). Eine zurückgestellte Uhr bringt nichts. |
| Mobile Touch-Steuerung | bestanden (Browser) | Emulierter Daumen: Stick 84 % der Zeit gehalten, Runner gesteuert, keine Fehler. Nach einer Unterbrechung ist der Stick wieder frei. Am Gerät noch zu prüfen. |
| Push-Benachrichtigungen | bestanden (Browser) | Benachrichtigungsleiste simuliert (Fokus weg, Seite sichtbar): Das Spiel hält ohne Fenster an und läuft danach von selbst weiter. **Am Gerät noch zu prüfen.** |
| App-Unterbrechungen | bestanden (Browser) | App-Wechsel: Pause-Fenster, WEITER in normalem Tempo, also keine doppelte Schleife. 12 s im Hintergrund ohne Zeitsprung. Wird die App beendet, setzt der Neustart den Run an derselben Stelle fort. Am Gerät noch zu prüfen. |
| Audio und Musik | bestanden, nachgebessert | Audio-Labor ohne Befund (`problems: []`), auch für die 7 neuen Klänge. Musik je Lage geprüft: Zone, Mini-Boss, Boss, Extraktion, Ergebnis. Im Hintergrund werden die Songs freigegeben und laufen danach weiter. |
| PWA-Offline-Verhalten | bestanden, nachgebessert | Offline-Kalt- und Warmstart booten ohne fehlgeschlagenen Request (Fehler 1). |
| Android-Kompatibilität | bestanden (Build) | Debug-APK baut, App-ID und WebView-Herkunft sind unverändert, damit bleibt der Spielstand. Am Gerät noch zu prüfen. |

## Messungen

- **Bildschirmgrößen:** Menü, Shop und Run auf 320 × 568, 360 × 640, 393 × 873, 412 × 915, 768 × 1024 und 1280 × 800. Nirgends gibt es horizontalen Überlauf, kein Knopf liegt außerhalb. Die Skin-Leiste ist absichtlich seitlich scrollbar. *Nachtrag 2.0.1:* Querformat-Handys (640 × 360 … 932 × 430) waren nicht dabei. Dort lagen die Portal-Knöpfe und die Pause außerhalb, START schrumpfte, Ergebnis-Kopf und Wiederbelebung liefen über; behoben, dazu 360 × 780 (Blatt-Titel unter dem Chip). Außerdem schnitt die Schadens-Kachel Summen ab 100.000 ab („69…“): Im Querformat steht jetzt die Kurzform („694K“, „1,00M“). Upgrade-Karten mit drei Änderungen zeigten dort nur zwei; jetzt alle, dafür ohne Beschreibung. Browser-Check vom 03.12.2026 (Headless-Chrome, gespielter Spielstand, Tagesbonus und Angebot sichtbar): Bei 740 × 360 passte das Querformat-Menü nicht – START lag halb unter dem Bildrand, und das Menü öffnete mit abgeschnittener Kopfzeile. Behoben (START ohne ▶ unter 844 px, die Skin-Leiste scrollt nur seitlich); 700–844 × 360 passen jetzt ganz, nur 640 × 360 scrollt mit beiden Extraknöpfen ein wenig. Geprüft per `tests/ui-screens.test.mjs`, `tests/damage.test.mjs`, `tests/cards.test.mjs` und Rechnung, nicht am Gerät. Nach dem Review: die erste Korrektur schob den Timer unter die Chips (seine flexible Spur fiel auf 0 px) – behoben; der Test legt die HUD-Zeile jetzt mit Androids Schriften aus (Roboto als obere Schranke), Deutsch und Englisch, mit Kamera-Aussparung.
- **Speicher (8 Runs hintereinander, alle Zonen, 7:00-Horde):**
  - Der JS-Heap steigt, bis jede Zone einmal gebaut ist (20 → 33 MB), danach bleibt er über vier weitere Runs bei 33–34 MB. Es gibt kein Leck.
  - DOM-Knoten bleiben bei 249, Sprites bei 36 MB.
  - Entpackt sind höchstens zwei Songs (Zone und Boss).
- **Ladezeit** (Browser-Version, erster Besuch):

  | Bedingung | Seite fertig | Erstes Bild |
  |---|---|---|
  | 4-fach gedrosselte CPU | 1,3 s | 2,2 s |
  | zusätzlich 8 Mbit/s mit 80 ms | 4,0 s | 4,8 s |

  Die Android-App lädt aus lokalen Dateien.
- **Leistung** (Phase 8, ARCHITECTURE §25): Unter 4-facher CPU-Drossel mit 4 Bossen und 336 Gegnern 58/60 FPS (p5/Median). Bei Partikel-Sättigung 45/58 FPS.
- **Audio-Labor:** Alle Klänge liegen in ihren Zielbereichen. Kampfszenen ohne Übersteuerung (früh −29,7, Mitte −26,8, spät −31,5 LUFS Bett).

## Fehlgeschlagen

Offen ist kein Test. In dieser Phase schlug zuerst Folgendes fehl:
- Der Offline-Kaltstart, inzwischen behoben (Fehler 1).
- Ein Zone-2-Lauf mit drei Browsern parallel kam nicht ins Ziel. Das war kein Spielfehler, sondern CPU-Konkurrenz: Einzeln läuft Zone 2 sauber durch.

## Behobene Fehler (Phase 10)

1. **Offline-Kaltstart:** Direkt nach dem ersten Besuch forderte das Spiel die vier Suno-Akzente an, die der Service Worker noch nicht hatte. Das ergab vier Netzfehler. Jetzt übernimmt der Service Worker sie bei der Installation, und offline wird nur angeboten, was da ist. Test ergänzt.
2. **Boss-Klänge:** Blitzrad und Sturmauge von TEMPEST waren stumm, seine Blitze klangen wie die Zonenblitze, die PHALANX-Minen wie die Spielerwaffe. Jetzt hat jeder Angriff einen eigenen, im Audio-Labor eingepegelten Klang.
3. **Boss-Aussehen:** TEMPEST war der umgefärbte Stern der alten Zonen-Bosse, PHALANX das Sechseck des Schützen. Jetzt hat TEMPEST einen eigenen Körper als Blitzrad mit Sturmauge, PHALANX einen als Schildwand.
4. **Zusatzeffekt der Spezialattacken fehlte** (im Plan versprochen). Neu ist die Meisterstufe 5:
   - NOVA „Nachbeben“: eine zweite Druckwelle folgt.
   - DASH „Phantomschlag“: eine Schockwelle am Ziel.
   - STORM „Kollaps“: zum Schluss ein schwerer Schlag.

   Alle drei haben eigene Effekte, Klänge und Shop-Texte. In der Daily gilt weiter Stufe 1.
5. **Menü konnte bis zur Berührung stehen bleiben:** Die Energiespar-Drosselung lief über einen Timer, und Android hält die Timer der WebView manchmal an. Jetzt überspringt sie Frames statt zu warten. Ein Kandidat für den Freeze. Test ergänzt.
6. **Speicher im Hintergrund:** Entpackte Songs blieben im Hintergrund belegt, bis zu ~130 MB. Android beendet so speicherhungrige Apps eher. Jetzt werden sie freigegeben.
7. **Android-Absturz bei beendetem Renderer:** Räumte Android den WebView-Prozess im Hintergrund weg, endete die ganze App. Jetzt startet sie neu und setzt den Run fort (seit der Prüfung vom 03.12.2026 wird er dabei gleich wieder gesichert, wenn der Neustart noch im Hintergrund läuft – vorher kostete ihn ein zweites Beenden). Die Systemleisten werden nicht mehr bei jedem Fokuswechsel neu versteckt, das ersparte ein Neu-Layout nach jeder Benachrichtigungsleiste.
8. **Run-Sicherung bei fehlendem Profil:** Startete die App ohne Profil (Meta-Schicht nicht geladen), wurde der gesicherte Run verworfen. Jetzt wartet er auf den nächsten Start. (Die Prüfung vom 03.12.2026 fand, dass die Abfrage nie griff, weil es immer ein Ersatzprofil gibt. Jetzt zählt, ob die Sitzung buchen kann; eine verspätete Meta-Schicht übernimmt ihn, ebenso einen offenen Tod. Seit 2.0.1 läuft der Run bei nur verspäteter Meta-Schicht gleich weiter, bleibt gesichert und wird einmal an seinem Ende gebucht, nie als Tod an seiner Stelle.)
9. **Tastatur für Spezialattacken fehlte** (im Plan versprochen): jetzt 1, 2, 3.
10. **Lizenzseite veraltet:** Sie nannte nur den Pro-Plan und alle Sounds „eigene Arbeit“. Jetzt stehen dort Pro- und Premier-Plan und die vier Suno-Akzente.
11. **Kleinigkeiten:** `.gitignore` ohne `.env`-Muster, falsche Testzahl in der Doku.
12. **Kernboost wurde für 1.1.2-Spieler wieder gesperrt** (stand so im Plan, widersprach aber deiner Regel „keine bestehenden Freischaltungen sperren“). Nach deiner Entscheidung bleibt er offen für alle, die ihn in 1.1.2 frei hatten. Einmal frei, bleibt er frei, auch wenn der Shop später wächst. Neue Spieler brauchen weiter alle Upgrades auf Max. Geprüft mit dem echten späten 1.1.2-Spielstand: Er kauft nach dem Update weiter, und der Rückweg auf 1.1.2 behält die Freischaltung.

## Bekannte Einschränkungen

- **Freeze (Phase 1):** Die Ursache ist nie auf deinem Gerät gemessen worden. Alles Bekannte ist abgesichert:
  - Fokus-Halten ohne Fenster
  - Timer-Wächter
  - Frame-Drosselung ohne Timer
  - Run-Sicherung
  - Neustart bei Renderer-Ende

  Den Beweis liefert erst dein Handy-Test.
- **Nur am Gerät prüfbar:** Haptik-Gefühl, 60 FPS und Auto-Qualität auf echter GPU, Daumenwechsel zu den Fähigkeits-Knöpfen, Ton über den Handy-Lautsprecher, Rückkehr nach Push und Sperrbildschirm, Ton ab dem App-Start ohne Tippen (2.0.1; mit Musik aus darf kein Schnipsel kommen; kommt der Ton erst beim ersten Tippen, verlangt der WebView doch eine Geste – dann darf beim Tippen nichts Aufgestautes auf einmal erklingen), App beim Kaltstart sofort in den Hintergrund: keine Musik (der Ton kommt erst bei der Rückkehr).
- **Browser-Version:** Beim ersten Run lädt sie im Hintergrund nacheinander rund 13 MB Musik vor (Mini-Boss, Boss, Extraktion, Ergebnis), damit die Wechsel sofort klappen. Die Android-App hat die Dateien lokal.
- **Rückweg auf 1.1.2** (nur im Notfall): Drei harmlose Werte setzt 1.1.2 zurück, nämlich den getragenen 2.0-Skin (er bleibt im Besitz), die gewählte Zone 4 und die Extraktionszähler der Zonen 1–3 (ARCHITECTURE §26).
- **Effekte:**
  - Die häufigen Kampfklänge bleiben bewusst synthetisch, denn sie reagieren ohne Verzögerung und variieren. Suno-Akzente gibt es für Level-up, Evolution, Sieg und Game Over.
  - Für Freischaltung und Spezialattacke waren die Suno-Varianten ungeeignet, dort bleibt der Synthesizer (`assets/music/TRACKS.md`).
- **Musik:**
  - Extraktionsmusik spielt am goldenen End-Portal, nicht an den kurzen Minuten-Portalen.
  - PHALANX teilt den Mini-Boss-Song mit JÄGER.
- **Skin-Vorschau** im Menü: ein CSS-Abbild mit Spur, Aura und Funken, nicht der Spiel-Renderer.
- **Nächstes Ziel:** Das Kaufziel erscheint erst, wenn der Shop in der Sitzung einmal offen war (seit Phase 6 bekannt).
- **Uhr vorstellen:** Mining und Login lassen sich je Sprung einmal vorziehen. Offline ist das nicht zu verhindern, die 8-h-Grenze bleibt.
- **Kleine Bedien-Details:** Ein Druck während der Abklingzeit gibt keine Rückmeldung, und die drei Fähigkeits-Symbole werden im Run nicht erklärt.
- **Ohne Node-Tests:** Klangbild und Pegel, Effekte, Kamera, Vibration und Eingabe. Sie sind über die Browser-Szenarien und das Audio-Labor abgedeckt. Die Logik des Klang-Dienstes (Regler, Akzente, Evolutions-Timing, Akku-Schlaf) prüft seit 2.0.1 `tests/audio.test.mjs` mit einem Mock-AudioContext, den Ton der App ab dem Start (nie im Hintergrund, kein Schnipsel bei Musik aus) im ganzen Spiel über `tests/audio-app-child.mjs`.

## Phase 12: Spezialattacken durch Fortschritt

- **Neues Profil:** Keine Spezial-Knöpfe im Run, alle drei Fähigkeiten in der Simulation auf Stufe 0. Im Shop-Reiter SPEZIAL steht bei gesperrten Zeilen „Besiege den Boss von …“ statt eines Preises.
- **Nachgebessert am 03.12.2026:** Die Tagesmission „Setze {n} Spezialattacken ein“ kam auch ohne freigeschaltete Spezialattacke (an 107 von 365 Tagen, unlösbar). Sie kommt jetzt erst mit der ersten (`minAbilities: 1`), und das Sammelbuch nennt bei einer gesperrten zuerst ihren Boss.
- **Boss von NEON-DISTRIKT besiegt:** Der Ergebnis-Bildschirm zeigt „Neue Spezialattacke – NEON NOVA“. Im nächsten Run ist nur der NOVA-Knopf da, DASH und STORM bleiben gesperrt.
- **1.1.2-Spielstände:** Jeder hat genau die Fähigkeiten, deren Boss er schon besiegt hat (fresh: keine, mid: NOVA, late: alle drei; `tests/saves.test.mjs`).
- **Test robuster gemacht:** Der Postausgang-Test der Rangliste brach unter der Last der ganzen Suite an einer Zeitgrenze von 200 ms ab. Er nutzt jetzt 5 s, und nur der Hänger-Fall prüft weiterhin 200 ms.

## Phase 12: Englisch

- **Umfang:** rund 1.240 Texte in 5 Wörterbüchern (Inhalte 428, Kern 210, Spiellogik 127, Hauptbildschirme 301, Blätter und Dienste 178). Gemeinsame Begriffe sind überall gleich übersetzt (Test).
- **Deutsch unverändert:**
  - Konfiguration als Ganzes byte-gleich (SHA-256),
  - 8,4 MB Ausgabe der Spiellogik byte-gleich,
  - alle Bildschirme in einem Test-Dokument gerendert (937 und 132 Schreibvorgänge) ohne Unterschied,
  - alle 342 Tests grün, die deutschen Text-Erwartungen der bisherigen Tests unverändert.
- **Englisch vollständig:**
  - `tests/i18n.test.mjs`: jede Übersetzung vorhanden, kein deutscher Text ohne `t()`, die Spiellogik auf Englisch ohne deutsches Wort.
  - Im echten Spiel öffnet `tools/i18n-sweep.js` 24 Bildschirme (alle Shop- und Sammelbuch-Reiter, Run, Level-up, Pause, Boss, Ergebnis): kein deutsches Wort.
- **Sprachwechsel im Browser geprüft:** Deutsch → English → Deutsch über die Einstellungen; die Seite lädt neu und steht in der neuen Sprache, die Wahl bleibt gespeichert.
- **Bilder:** Menü im Hoch- und Querformat, Level-up und Einstellungen auf Englisch – alles passt, auch „ACHIEVEMENTS“ in seiner Kachel. *Nachtrag 2.0.1:* geprüft war das mit fünf Kacheln; mit der sechsten (RANGLISTE, nur mit Server) schnitten MISSIONEN, ERFOLGE und TROPHIES ab – jetzt Kurzform oder kleinere Schrift (`menu.js fitHubLabels`), mit 2 px Reserve für die ganzzahligen Messwerte; „…“ erst, wenn 9 px nicht reichen. Das per CSS erzeugte „REKORD“ sah der Sweep nicht; es kommt jetzt aus `t()`, ein Test verbietet Text im CSS.
- **Datenschutz auf Englisch:** `privacy.html` übersetzt die deutsche Erklärung Abschnitt für Abschnitt; die deutsche Fassung bleibt maßgeblich und verlinkt die englische. Im Spiel auf Englisch öffnet „Privacy policy“ die englische Seite (im Browser geprüft). Das Impressum bleibt deutsch.

## Handy-Test 2.0.1 (interner Test, ab 03.12.2026) – Befunde

1. **Alte Testeinträge in der Rangliste** – behoben am 03.12.2026: Server-Update, alle 6 Testkonten gelöscht (vor dem Release noch einmal geprüft: leer, kein zweiter Wipe nötig).
2. **Dreh-Hinweis hinter dem Google-Kaufblatt** – behoben in 2.0.2 (kosmetisch): Im Querformat dreht das Kaufblatt von Google Play den Bildschirm kurz ins Hochformat; dahinter zeigte das Spiel „Bitte ins Querformat drehen“ mit „Hochformat verwenden“. `main.js` nahm an, dass die gesperrte App den Hinweis nie zeigt – unter einem fremden Fenster (Kaufblatt, wohl auch Werbung) stimmte das nicht. Jetzt ruhen Hinweis und Run-Pause, solange in der App ein Kaufblatt oder eine Anzeige offen ist (`main.js` syncNativeOverlay, `css/style.css` html.vr-native-overlay, Test in `tests/landscape.test.mjs`). Auf dem Handy zu prüfen: Dreht das Spiel nach dem Kauf von selbst zurück ins Querformat?
3. **„Durchlesen und zustimmen“** vor einem Kauf: kein Fehler – das Fenster ist von Google Play (EU-Regel für digitale Inhalte: sofortige Lieferung, Verzicht auf das Widerrufsrecht) und erscheint auch echten Käufern.
4. **App-Icon: auf dem Handy nur die Mitte zu sehen** – behoben in 2.0.2 (`tools/make-icons.mjs`): Der Launcher schneidet das adaptive Icon rund zu, manche (Xiaomi) zeigen nur die innere 66-dp-Zone. Das Bild im Vordergrund ist jetzt auf 0,6 verkleinert: Ring, Schiff, Sterne und Neon-Horizont sind ganz zu sehen. Geändert sind nur die fünf `ic_launcher_foreground.png`; das Store-Icon (512 px) und die übrigen Icons sind unverändert.

## Nach dem Release von 2.0.2 (03.12.2026) – Befunde

1. **Werkslack-Chip in der falschen Farbe** – behoben in 2.0.3, veröffentlicht am 04.12.2026 (kosmetisch): Mit einem farbigen Skin wie Sonnensturm wurde der Werkslack-Chip in der Skin-Leiste gelb statt blau. Und nach dem Kauf eines Runners im Karussell (erst kurz ansehen, dann kaufen) blieb er in der Farbe des vorherigen Runners, bis das Menü neu geöffnet wurde – NOVA zeigte Blau statt Rosa. Jetzt zeigt Werkslack immer die eigene Farbe des Runners: VEX Blau, NOVA Rosa, KRAIT Grün (`main.js` menuModelNow, `src/ui/models.js` normChar, `src/ui/screens/menu.js`; zwei Tests in `tests/app-flow.test.mjs`). Auf dem Handy zu prüfen: Kurztest 2.0.3 in `TESTANLEITUNG-2.0.1.md`.

## 2.0.4 (veröffentlicht am 04.12.2026, 14:15)

Wünsche vom 04.12.2026, Details in `ARCHITECTURE.md` §19 (Skins) und §29:
- **Preise:** Neon-Geist kostet 4,99 €, Sonnensturm 9,99 € (vorher 0,99 € und 1,99 €); beide gibt es nur noch in der App. Die Credit-Pakete bleiben wie in 2.0, Starterpaket und Bündel bei 10.000 Credits. Eine größere Preisleiter (25.000 / 75.000 / 200.000, Starterpaket 50.000) war am selben Tag eingebaut und wurde vor dem Build zurückgenommen: Sie beruhte auf der Annahme, ein Run bringe über 4.000 Credits. Früh schafft das nur der erste Run, fast ganz mit einmaligen Erfolgen; der Run selbst behält 650–800. Spät behält ein Run im ION-STURM ab Heat 3 über 4.000 (`ARCHITECTURE.md` §29).
- **Skins:** Starter-Chrom (Chrom-Reflex, Kupferspur) und Hologramm (Projektionsrahmen, Scanlinien, Bildstörung) haben einen eigenen Look.
- **Kernboost:** Einmal freigeschaltet, immer freigeschaltet, auch wenn spätere Updates neue Upgrades bringen. Die Freischaltung wird sofort gespeichert, gekaufte Stufen zählen als Beweis, und eine Checkliste mit Wächter-Test regelt spätere Updates.
- **Prüfung vor dem Commit** (04.12.2026, vier unabhängige Prüfer, jeder Befund gegengeprüft): Kaufwege, Kernboost und Spielstand ohne Fehler. Behoben: Die Skin-Effekte auf Chips, Swatches und Skin-Zeilen liefen im Akku-Leerlauf weiter (seit 2.0.1, mit 2.0.4 auch im Starter-Angebot). Starter-Chroms Glanz flackerte, wenn man genau entlang der Lichtachse flog. Die Kaufmeldung des Starterpakets nannte nur den Skin, nicht die Credits (seit 2.0). Dazu vier Ungenauigkeiten in Doku und Store-Texten. Jede Korrektur hat einen Test, der am alten Stand scheitert.
- **Schwierigkeit** (Rückmeldung vom 04.12.2026, umgesetzt in deinem Auftrag über Nacht, `ARCHITECTURE.md` §30):
  - Die Zonen-Bosse 2–4 halten 35 % mehr aus.
  - Spezialattacken treffen Bosse mit festem Maß.
  - 18 Erfolge zahlen etwa die Hälfte.
  - Gemessen mit dem echten Spielcode; Stand, Messwerte, Handy-Test und deine Entscheidungen in `PLAN-SCHWIERIGKEIT.md`.
  - Kein Server-Deploy nötig: Die Rangliste prüft nur Zeiten, Raten und Punkte pro Zeit; L4 ist grün.
  - Die Daily behält die Boss-Regeln von 2.0.3 und ist darum in allen Versionen gleich.
- **Danach** (deine Wahl vom 04.12.2026): Wochen-Herausforderung, freiwillige Erinnerungen und Meisterschaft, dazu jede Zone deutlich schwerer und weniger Credits. Der Plan steht in `PLAN-2.1.md`.

## Nach dem Release von 2.0.4 (04.12.2026) – Befunde

1. **Startwaffen in der Farbe des anderen Runners** – kommt mit 2.1 (kosmetisch, deine Wahl vom 04.12.2026): Auf der Runner-Karte im Menü und im Shop trägt die Startwaffe die Farbe der Waffe, nicht die des Runners. Drohnen-Orbit ist grün (`#5effa8`), die Schockwelle pink (`#ff7ad9`), also stand NOVA (pink) mit grüner und KRAIT (grün) mit pinker Startwaffe da. Bei VEX fiel es nicht auf, weil Plasma-Bolzen dasselbe Cyan hat. So seit 1.0.0 (`src/meta/views.js`, `characterEntries`); ein Test schrieb es sogar fest (`tests/meta.test.mjs`). Erste Behebung: Karte und Shop-Chip nehmen die Farbe des Runners. Deine Korrektur vom selben Tag („Krait mit Schockwelle muss rosa sein und Nova mit dem Orbit grün“): NOVA und KRAIT tauschen ihre Farben (NOVA grün, KRAIT rosa), die Waffen behalten ihre; so passen Runner und Startwaffe auch im Run zusammen (`PLAN-2.1.md`, Abschnitt 5, `tests/runner-colors.test.mjs`).
2. **Schwierigkeit beim Test aller Zonen** – kommt mit 2.1 (deine Wahl vom 04.12.2026): Nach dem ersten Handy-Test war 2.0.4 schwer genug. Beim Test aller Zonen am Nachmittag ist es dir noch viel zu einfach, und Credits kommen zu leicht. Ab Zone 2 soll jede Zone deutlich schwerer werden als die davor, bei normalen Gegnern und Bossen, und das soll sich von Zone zu Zone steigern. Heute steigen Gegner-Schaden und Boss-HP nach Zone 2 kaum noch (TEMPEST hält 3 % mehr aus als VOID-HERZ), die Credits dagegen bis zum Dreifachen. Grundlage ist dein Vorschlag vom Mittag (Gegner und Mini-Bosse +20 / 40 / 60 % je Zone, Zonen-Bosse +55 / 75 / 95 % gegenüber 2.0.3); Plan: `PLAN-2.1.md`, Abschnitt 4.

## Offen – deine Entscheidung

1. ~~**Kernboost für Max-Spieler**~~ – **entschieden am 02.12.2026:** Kernboost bleibt für alle offen, die ihn in 1.1.2 schon freigeschaltet hatten (umgesetzt, siehe Fehler 12).
2. ~~**Neue Suno-Songs für Menü und Zonen 1–3?**~~ – **entschieden am 02.12.2026:** Die Suno-Songs vom November bleiben für Hauptmenü, Zonen 1–3 und den Boss der Zonen 1–3. Neu für 2.0 sind Zone 4, TEMPEST, Mini-Boss, Extraktion, Ergebnis und vier Akzente.
3. ~~**Rangliste:** mit 2.0 oder als 2.1?~~ – **entschieden am 02.12.2026: mit 2.0.** Du hast das Cloudflare-Konto angelegt.
   - **L6 ist erledigt:** Der Server läuft unter https://void-runners-lb.void-runners.workers.dev (Datenbank in Westeuropa, Gratis-Tarif).
   - **Tests gegen den echten Server:** Alle Szenarien aus dem Ranglisten-Auftrag sind grün: Namen, Rekorde, Gleichstand, offline, manipulierte und doppelte Einsendungen, Serverausfall, Aktualisierung. Nur Nr. 8 läuft lokal.
   - **Vor dem Release** (L7, `backend/README.md`): Mindestversion 2.0.0, Testeinträge löschen, Datenschutzerklärung und Play-Angaben aus den Entwürfen übernehmen, nachdem du sie gelesen hast.
   - **2.0-Audit (03.12.2026):** Namensfilter, Grenzen für erfundene Runs, Limits für die Gratis-Kontingente, 401-Erkennung im Spiel und genauere Datenschutz- und Löschtexte sind umgesetzt. Den Worker veröffentlichst du mit deinem OK in der Reihenfolge aus `backend/README.md` („2.0-Audit“); die Testeinträge erst löschen, wenn das Spiel mit der 401-Erkennung draußen ist. Den IARC-Fragebogen vor „Veröffentlichen“ neu einreichen (öffentliche Namen).
   - **2.0.1 (Prüfung der Fixes):** Ein einzelner Client konnte das D1-Gratiskontingent noch aufbrauchen; jetzt kostet ein schleifender Client auf einer Liste mit 100.000 Einträgen 0,2–1,7 % am Tag (Messung und Tabelle in `backend/README.md`). Erfundene Runs über dem Doppelten der besten ehrlichen Bots werden markiert (die Läufe aus der Prüfung mit 618.500, 262.700 und 145.700 Punkten). Zuerst die Migration `backend/migrations/0002_quota.sql`, dann der Worker, dann das Spiel; alte Spielversionen laufen weiter. Offen und deine Entscheidung: Ein erfundener Run knapp unter der Grenze (≈ 200.000, Daily ≈ 92.000) landet noch vorn (Punkt 7).
   - **Server-Update am 03.12.2026** (dein OK): Migration 0002 und der neue Worker sind live (Mindestversion 2.0.1, strenge Punktegrenze, Kontingent- und Namensfilter-Korrekturen); alle Testeinträge gelöscht (6 Konten, 7 Runs). Vor dem Release noch einmal geprüft (03.12.2026, 23:06): leer, also kein zweiter Wipe. Seit dem Release stehen dort echte Spieler – nie mehr pauschal leeren.
   - **2.0.1, Prüfung der Nachbesserung (03.12.2026):** Spieler- und Netz-Budget werden zuerst gelesen und nur zusammen gezählt – eine Ablehnung schreibt jetzt wirklich nichts (vorher: 120 Schlüssel an einem Netz ≈ 51 % der freien Schreibzugriffe am Tag). Der Namensfilter sperrt SS in Ziffern wieder neben Szene-Wörtern und -Codes (S5_88, Heil_S5, Waffen_55), gedehnte Buchstaben in jeder Schreibung (Nnnazi, Kkkk, Nigggger), Aryan88 und Namen wie TechSupport oder GameMod; GalaxyS5, Audi_S5, Agent_55 und Aryan18 bleiben erlaubt (Vergleich über 27.000 typische Namen: nichts neu freigegeben). Ein geleerter Listen-Schnappschuss behält keine alte Untergrenze mehr. Ein Spieler, der länger als 15 Minuten lebt, wird nicht mehr wegen seiner Abschüsse aussortiert (die Grenze wächst linear weiter bis 20:00). Löschen per E-Mail ohne Code: nur noch genaue Punkte oder Dauer von Runs, die nie ein Bestwert waren.
4. **Daily-Stichtag:** Zone 4 kommt ab Dienstag, 15.12.2026, in die Daily-Rotation (`daily.zoneRotations`, entschieden am 03.12.2026; vorher stand im Code 07.12.2026, hier 04.01.2027). Die erste Daily in ION-STURM ist am Mittwoch, 16.12.; am 15.12. ist es VOID-KERN. Bis dahin hat jeder Tag dieselbe Daily-Zone wie in 1.1.2. Verschiebt sich der Release über den 12.12. hinaus, gehört das Datum wieder auf ein paar Tage nach dem echten Termin. Der Release kam am 03.12.2026, der Stichtag bleibt also.
5. ~~**Name in Tests**~~ – **erledigt am 02.12.2026:** Der persönlich wirkende Beispielname in zwei Ranglisten-Tests ist durch „Neo Runner“ ersetzt. In Phase 12 sind die übrigen Stellen gefolgt: drei Testdateien, die Kommentare in `src/meta/ranking.js` und `backend/schema.sql` sowie `PLAN-LEADERBOARD.md` nutzen jetzt „NeoRunner“. Name und Kontakt stehen nur noch in Impressum und Datenschutzerklärung, wo sie hingehören.
6. ~~**Phase 11:**~~ – **erledigt:** Push von `feature/v2.0` und, mit deinem OK, auch `main` (zuletzt am 03.12.2026 auf `5157638`); Handy-Test mit 2.0.1 aus dem internen Test am 03.12.2026.
7. ~~**Rangliste, erfundene Runs (2.0.1):**~~ – **entschieden am 03.12.2026: streng.** Markiert wird über dem 1,25-Fachen der besten ehrlichen Bots (höchstens 125.000 Punkte, Daily 57.500); alles darüber wartet auf die Freigabe von Hand (`backend/README.md`, „Pflege“). Wirkt mit dem Worker-Update. Vorher: Unter dem Doppelten der besten ehrlichen Bots (≈ 200.000 Punkte, Daily ≈ 92.000) kommt ein erfundener Run ungeprüft auf Platz 1. Belohnungen für Plätze gibt es keine. (a) Streng: Was über dem gemessenen besten ehrlichen Ergebnis liegt (mit kleinem Puffer), bleibt verborgen, bis es freigegeben wird (SQL in `backend/README.md`) – ein echter Ausnahmespieler sieht seinen Rekord dann erst danach in der Liste. (b) So lassen und Fälschungen von Hand löschen.
8. ~~**Upgrade-Wert (2.0.1, `tests/upgrade-value.test.mjs`):**~~ – **entschieden am 03.12.2026: A und B behoben, C und D bleiben.** (A) Jede Waffe nimmt den Rest ihres 60-Hz-Frames in die nächste Wartezeit mit (`weapons.js` `nextWait`): Jede Kühlsystem-Stufe bringt ihren vollen Wert. (B) Die Drohnen kreisen mit dem gekauften Kühlsystem schneller und warten je Gegner kürzer (nur die Shop-Stufen; der Übertakter im Run und KRAITs Grundwert wirken auf sie wie vorher, sonst überlebten Max-Meta-Runs 20:00). Der Beweis-Test prüft beides. Die Titanhülle nennt die 1-Punkt-Regel, die Waffenkalibrierung zeigt den Run-Multiplikator. Vorher: Jede kaufbare Stufe bringt den Wert, den ihr Text verspricht, und wirkt im Spiel. Vier Grenzfälle: (A) Kühlsystem bei schnellen Waffen – das 60-Hz-Raster schluckt einen Teil (5 Stufen: +38,5 % statt +44,4 % Schüsse); (B) NOVAs Drohnen rammen fest alle 0,4 s, das Kühlsystem hilft ihnen nicht; (C) Blitzableiter gegen schwache Blitze – ganze Lebenspunkte, manche Stufe spart bei einem einzelnen Treffer nichts (die Summe sinkt jede Stufe); (D) Titanhülle gegen sehr schwache Treffer – mindestens 1 Lebenspunkt je Treffer. Dazu: Die Waffenkalibrierung zeigt „+24 % → +30 %“ vom Grundschaden (im Run ×1,24 → ×1,30, +4,8 %), der Kernboost zeigt schon den Run-Multiplikator; die SPEZIAL-Zeile auf Stufe 1 zeigt „Schaden +20 %“ ohne Pfeil (das ist die nächste Stufe).
9. ~~**Play Console für 2.0.4**~~ – **erledigt am 04.12.2026** (dein OK, vor dem Release): `skinghost` kostet 4,99 €, `skinsolar` 9,99 € (die anderen Länder über die Preisumrechnung der Play Console). Die App zeigt immer den Preis von Google Play, also zeigte auch 2.0.3 schon die neuen Preise. Sonst nichts geändert: keine neuen Pakete; die Credit-Pakete, Starterpaket und Bündel blieben samt ihren Texten, wie sie waren.
10. ~~**Frühere Käufer des Starterpakets**~~ – **entfällt (04.12.2026):** Das Starterpaket bleibt bei 10.000 Credits, es gibt nichts nachzureichen.
11. **Kernboost für neue Spieler** (offen, kein Handlungsbedarf): Heute gilt die Entscheidung vom 02.12.2026: Wer Kernboost noch nie hatte, braucht alle Upgrades auf Max, auch spätere neue. Die Alternative wäre, die Bedingung auf die heutigen 19 Upgrades einzufrieren.
12. ~~**Schwierigkeit 2.0.4**~~ – **entschieden am 04.12.2026:** Dein Handy-Test sagt: schwer genug. Veröffentlicht
    sind die empfohlenen Pakete A–C, dazu aus der Prüfung: Die Daily behält die Regeln von 2.0.3, und ERFOLGE zeigt bei
    erhaltenen Erfolgen keinen Betrag mehr. Deinen Vorschlag, die Gegner jeder weiteren Zone 20 % mehr aushalten zu
    lassen, hast du nach weiteren Tests zurückgezogen. Weitere Hebel nur bei neuer Rückmeldung (`PLAN-SCHWIERIGKEIT.md`,
    Abschnitt 8). Vorher offen waren: ob es für geübte Spieler reicht (im Bot-Test gewinnen sie den ersten Versuch bei
    den Bossen 2–4 weiter in ≈ 4 von 5 Fällen, 79 % statt 92 %), gekaufte Spezial-Stufen gegen Bosse, OVERSEER, die
    Stärke der Erfolgs-Kürzung, die Reserve-Hebel, die Daily und der Release-Text.
