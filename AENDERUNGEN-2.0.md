# Änderungsprotokoll VOID RUNNERS 2.0

Stand 02.12.2026 · Branch `feature/v2.0` · gegenüber 1.1.2 (geschlossener Test, versionCode 10102). Die Versionsnummer
bleibt bis zum Release 1.1.2; Phase 12 setzt 2.0.0 (versionCode 20000). Details und Belege: `QA-BERICHT-2.0.md`,
`ARCHITECTURE.md` §17–§27, `PLAN-2.0.md`.

## 2.0.4 (vorbereitet am 04.12.2026, versionCode 20004)

- **Mehr Herausforderung** (Rückmeldung vom 04.12.2026: zu schnell zu viele Credits, Bosse im ersten Versuch besiegt):
  - Die Zonen-Bosse von SYNTH-WÜSTE, VOID-KERN und ION-STURM halten 35 % mehr aus. JÄGER und PHALANX bleiben, wie sie waren.
  - Spezialattacken treffen Bosse mit festem Maß. Gegen Bosse werden sie nicht mehr stärker, je länger der Run dauert und je höher Zone und Heat sind. Das gilt auch für gekaufte Stufen. Gegen die Horde bleibt alles gleich.
  - 18 einmalige Erfolge zahlen etwa die Hälfte, die zehn eines ersten Runs 1.650 statt 3.750 Credits. Schon erhaltene Belohnungen bleiben.
  - Unter ERFOLGE zeigen schon erhaltene Erfolge keinen Betrag mehr, nur den Skin, falls es einen gab.
  - Die Daily bleibt, wie sie war: Dort gelten die Boss-Regeln von 2.0.3, denn ältere Versionen tragen auf dieselben Daily-Bretter ein.
  - Details: `ARCHITECTURE.md` §30, `PLAN-SCHWIERIGKEIT.md`.
- **Exklusive Skins:** Neon-Geist 4,99 €, Sonnensturm 9,99 € (vorher 0,99 € und 1,99 €), nur noch in der App (die Web-Demo zeigt „Nur in der Android-App“).
- **Neuer Look:** Starter-Chrom mit Chrom-Reflex, Lichtstern und Kupferspur; Hologramm mit Projektionsrahmen, Scanlinien und kurzer Bildstörung.
- **Kernboost bleibt freigeschaltet**, auch wenn spätere Updates neue Upgrades bringen. Die gesperrte Karte sagt das, und die Freischaltung wird sofort gespeichert.
- **Kleinigkeiten:** Das Starterpaket meldet nach dem Kauf seine Credits, nicht nur den Skin. Die Skin-Effekte in Skin-Leiste, Shop und Angebot ruhen im Akku-Leerlauf, und Starter-Chroms Glanz flackert nicht mehr, wenn man genau entlang der Lichtachse fliegt.
- Details: `ARCHITECTURE.md` §19, §29 und §30, offene Schritte in der Play Console: `QA-BERICHT-2.0.md`.

## Neu im Spiel

- **Vierte Zone ION-STURM:**
  - Gewitter-Optik mit Wolken, Regen und Wetterleuchten
  - Blitze, die Spieler und Horde treffen
  - neue Gegner FUNKE (Zickzack) und WEBER
  - eigene Musik
  - freigeschaltet durch Zone 3
- **Neue Bosse:**
  - **TEMPEST**, Zonen-Boss von Zone 4: 3 Phasen mit Blitzsalven, Blitzrad und Sturmauge
  - **PHALANX**, zweiter Mini-Boss: Frontschild, Sturmlauf, Schockwelle, Minen
  - Beide haben einen eigenen Körper, eigene Klänge und eigene Erfolge.
- **Spezialattacken** mit Knöpfen unten am Rand, Abklingring und Tasten 1/2/3. Die Bosse der ersten drei Zonen schalten je eine frei (NOVA nach NEON-DISTRIKT, DASH nach SYNTH-WÜSTE, STORM nach VOID-KERN). Wer die Bosse in 1.1.2 schon besiegt hat, hat sie sofort:
  - **NEON NOVA:** Explosion um den Runner
  - **PHANTOM DASH:** Sprung, unverwundbar
  - **VOID STORM:** Wirbel, der Gegner anzieht und trifft
  - **Shop-Reiter SPEZIAL** mit Stufen 2–5. Stufe 5 bringt einen Zusatzeffekt: Nachbeben, Phantomschlag, Kollaps.
  - **Einstellung „Spezial automatisch“** für das Spiel mit einer Hand.
- **Skins:** 7 neue Skins mit Effekten (Spur, Aura, Funken), Skin-Leiste im Hauptmenü, Kauf über Credits oder Erfolge. Kein Spielvorteil.
- **Langzeitmotivation:**
  - 5 neue Missionstypen
  - 40 statt 27 Erfolge
  - Sammelbuch mit neuen Gegnern, Bossen und Fähigkeiten
  - 3 neue Dauer-Upgrades (Spezialkern, Blitzableiter, Bossbrecher)
  - Level-up-Karten mit Zahlen „vorher → nachher“
- **Globale Online-Rangliste** (freiwillig):
  - Allzeit-Liste und Tagesliste
  - Spielername ohne E-Mail oder Passwort
  - Prüfung gegen Schummeln
  - Online-Profil in den Einstellungen löschbar
  - Server bei Cloudflare in Westeuropa
- **Musik und Klang:**
  - Neue Suno-Songs für Zone 4, TEMPEST, Mini-Bosse, das goldene End-Portal und den Ergebnis-Bildschirm.
  - Vier Suno-Akzente: Level-up, Evolution, Sieg, Game Over.
  - Getrennte Lautstärkeregler für Musik und Effekte.
  - Ein ausgewogenerer Kampf-Mix.
- **Grafik-Einstellung** (Auto, Hoch, Mittel, Sparsam). Auto passt die Qualität dem Gerät an.
- **Einstellung „Joystick rechts, Spezial links“** für Linkshänder: Der Joystick sitzt unten rechts, die drei Spezial-Knöpfe unten links.
- **Querformat:** neue Einstellung „Ausrichtung“ (nur im Hauptmenü). Im Querformat füllt das Spiel den ganzen Bildschirm, und Menüs und Anzeigen ordnen sich neu. Die App dreht sich nur nach der Einstellung, nicht von selbst. Hochformat und Querformat sehen gleich viel vom Spielfeld und sind in Daily und Rangliste gleich fair.
- **Starterpaket:** jetzt 10.000 Credits statt 2.000.
- **Credit-Pakete im Shop** (PREMIUM):
  - Pakete: 5.000 für 1,99 €, 15.000 für 4,99 € und 35.000 für 9,99 €.
  - Die Preise sind Endpreise inklusive MwSt.
  - Jeder Kauf wird genau einmal gutgeschrieben, auch wenn die App mitten im Kauf beendet wird.
- **Englisch:** Das ganze Spiel gibt es jetzt auch auf Englisch, dazu eine englische Datenschutzerklärung (die deutsche bleibt maßgeblich). Die Sprache richtet sich nach dem Gerät und lässt sich in den Einstellungen umstellen („Sprache · Language“). Zahlen erscheinen im englischen Format.
- **Credit-Booster** (4,99 €): +100 % Credits aus jedem Run, 7 Tage lang. Ein weiterer Kauf verlängert ihn um 7 Tage, höchstens 56 Tage im Voraus; darüber verkauft ihn das Spiel nicht und sagt, ab wann er wieder kaufbar ist. Er beschleunigt den Fortschritt beim Spielen, statt ihn auf einmal zu verkaufen.
- **Bündel „Werbefrei + Starterpaket“** (5,99 €), solange man keins von beiden hat.
- **Exklusive Skins** „Neon-Geist“ (0,99 €) und „Sonnensturm“ (1,99 €): rein optisch, auch direkt im Skin-Reiter kaufbar.
- **Kernboost** endet bei Stufe 25 (höchstens +50 % Grundschaden), damit sich keine unbegrenzte Stärke kaufen lässt. Mehr Stufen aus älteren Spielständen werden als Credits erstattet. Die Shop-Zeile zeigt „Stufe n/25“ und den echten Schadens-Multiplikator vorher → nachher.
- **Rangliste:** Die Daily ist als faire Wertung gekennzeichnet (gleiche Welt, ohne Shop-Boni).
- **Shop und Angebot in der App:** kein irreführender Hinweis „Testkauf – es wird nichts berechnet“ mehr. Den gibt es nur noch in der Web-Demo.
- **Rangliste:** Die Reiter sind zentriert, und die Leuchtpunkte neben den Namen strahlen rundum.
- **Neues App-Icon:** Der Runner steckt im Portal-Ring, und seine drei Spitzen berühren den Ring. Dahinter liegen Sterne und der Gitterboden.

## Behoben und verbessert

- **Freeze bei Benachrichtigungen:**
  - **Neue Pause-Logik:** Banner und Benachrichtigungsleiste halten das Spiel ohne Fenster an. Ein echter Wechsel in den Hintergrund pausiert mit Fenster.
  - **Ohne Zeitsprünge:** keine doppelte Spielschleife, keine hängenden Eingaben.
  - **Run-Sicherung:** Beendet Android die App, setzt der nächste Start den Run fort.
  - **Energiesparen:** Der Energiespar-Modus kann durch angehaltene Timer nicht mehr stehen bleiben.
  - **Speicher:** Im Hintergrund werden die Songs freigegeben.
  - **Absturz:** Endet die WebView, startet die App neu, statt sich zu beenden.
- **Spielstände:**
  - Version 3. Credits, Upgrades, Runner, Skins, Freischaltungen, Pass und Käufe aus 1.1.2 bleiben erhalten (geprüft mit echten 1.1.2-Spielständen).
  - Kernboost bleibt für alle offen, die ihn schon hatten.
  - Beschädigte Spielstände fallen auf die Sicherung zurück.
- **Abklingzeit:** Die Untergrenze liegt bei −70 % statt −65 %. Damit verpuffen bei KRAIT Kühlsystem 4–5 und die letzte Übertakter-Stufe nicht mehr; jede gekaufte und gewählte Stufe zählt.
- **Offline (PWA):** Der erste Start ohne Netz lädt keine fehlenden Dateien mehr.
- **Leistung:** Partikel, Leuchten und Auflösung passen sich an. Grenzen werden gemeldet statt still verworfen. Credit-Drops gehen bei voller Beute nicht mehr verloren.

## Technik

- Neue Module:
  - `src/core/lifecycle.js`
  - `src/game/snapshot.js`, `src/game/abilities.js`, `src/game/hazards.js`
  - `src/render/quality.js`
  - `src/meta/ranking.js`, `src/services/online-board.js`
  - `backend/` (Cloudflare Worker + D1)
- Tests: 177 → 342. Neu sind unter anderem echte 1.1.2-Spielstände, Lifecycle, Spielstand-Rückweg, Rangliste mit echter SQLite und Spezialattacken.
- Browser-Szenarien: `tools/qa-flows.js`. Server-Prüfungen: `tools/lb-live-check.mjs`, `tools/lb-live-scenarios.mjs`.
- Debug-Builds sind eine eigene App (`….voidrunners.dev`, „VOID RUNNERS DEV“) mit eigenem Spielstand.
