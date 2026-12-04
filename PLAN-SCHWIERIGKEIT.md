# Schwierigkeit und Credits – Bericht vom 04.12.2026

> Über Nacht in deinem Auftrag erledigt. **Stand 04.12.2026, 14:15 Uhr: veröffentlicht.** 2.0.4 (20004) ist im Play
> Store (Produktion, voller Roll-out), die Web-Demo ist ebenfalls 2.0.4. Dein Handy-Test ergab: schwer genug.
> Veröffentlicht ist der Stand, wie er in Abschnitt 4 umgesetzt ist; die Reserve-Hebel (Abschnitt 8) kommen nur bei
> neuer Rückmeldung.
>
> **Nachtrag (04.12.2026, nachmittags):** Beim Test aller Zonen ist es dir noch viel zu einfach, und Credits kommen zu
> leicht. Mehr Schwierigkeit je Zone und weniger Credits kommen mit 2.1 (`PLAN-2.1.md`, Abschnitt 4).
>
> **Nachtrag (04.12.2026, abends):** Die erste Fassung dafür war dir zu schwer, und Zone 1 wurde zur Credit-Farm.
> Gebaut ist jetzt ein kleinerer Schritt je Zone, ein Heat-Deckel je Zone (3 / 5 / 7 / 10) und die Zonen-Credits von
> 2.0.4; dazu die Auswertung „Run-Verdienst gegen Belohnungen“ (`PLAN-2.1.md`, Abschnitt 4).

## Auf einen Blick

- **Commit `54cb763`:** Die Rücknahme der Preisleiter (2.0.4), wie am Abend besprochen.
- **Commit „Balancing 2.0.4: stärkere Zonen-Bosse, …“** direkt danach: mehr Schwierigkeit (Abschnitt 2). Er enthält
  auch diesen Bericht.
- **Wirkung im Bot-Test** (Abschnitt 3):
  - Mittlere Spieler gewinnen den ersten Versuch gegen die Bosse 2–4 noch in 26 statt 78 % der Fälle. Alle vier Bosse
    fallen im Median in Run 11 statt 6.
  - Sehr geübte Spieler kämpfen länger, gewinnen den ersten Versuch aber weiter in 79 statt 92 % der Fälle. Ob das
    für dich reicht, zeigt der Handy-Test (Entscheidung 1).
  - Credits: Tag 1 etwa halbiert (Profi 13.900 → 7.700, Mittel 9.400 → 4.500). Späte Tage bringen dem Profi 28 % und dem
    Mittel 53 % weniger.
  - Die Daily bleibt, wie sie war.
- **Geprüft:**
  - Test-first: Jeder neue Test scheiterte am alten Stand; die eine Ausnahme steht in Abschnitt 7.
  - `npm test`: 566 von 566 Tests grün.
  - Vier Prüfer mit Gegenprüfung (Abschnitt 7).
  - Browser: ERFOLGE auf Deutsch und Englisch (erhaltene ohne Betrag, offene mit dem neuen), keine Konsolenfehler.
    Schon vor der Prüfung: Attacke gegen einen Boss im echten Run, Run-Wiederherstellung.
- **Erledigt am 04.12.2026**, jeder Schritt mit deinem OK:
  1. deine Entscheidungen (Abschnitt 4): Veröffentlicht ist der umgesetzte Stand, also die Empfehlungen.
  2. der Handy-Test (Abschnitt 5): schwer genug. Deinen Vorschlag, die Gegner jeder weiteren Zone 20 % mehr aushalten
     zu lassen, hast du danach zurückgezogen.
  3. Push und Release (Abschnitt 6): um 14:15 Uhr veröffentlicht.

## 1. Warum (gemessen vor der Änderung)

Gemessen wurde mit dem echten Spiel- und Meta-Code: verkettete Runs über bis zu zehn Spieltage und Tausende Einzelruns.
Gespielt haben Bots verschiedener Stärke:
- **Profi:** entscheidet alle 0,2 s, nimmt die besten Karten.
- **Mittel:** wie Profi, aber die Hälfte der Karten zufällig.
- **Schwach:** nur Zufallskarten.

Alle Bots weichen perfekt aus und zünden Attacken, sobald sie bereit sind. Ein Mensch kann darum in beide Richtungen
etwa um den Faktor 2 abweichen.

Deine beiden Eindrücke stimmen:
- **Credits:** Der Profi hat nach Run 1 ≈ 5.000 Credits, 3.750 davon aus zehn einmaligen Erfolgen. Tag 1 bringt ihm im
  Median 13.900 mit 4 Runs und 27.100 mit 5 Runs. Danach farmt er ION-STURM bei hoher Heat (bis ≈ 13.900 je Run) und hat
  den ganzen Shop nach 39–43 Runs bezahlt (bei 4 Runs am Tag ≈ Tag 10; geplant waren Tag 18–20).
- **Bosse:** SANDWURM, VOID-HERZ und TEMPEST fielen im ersten Versuch fast immer: 47 von 48 Mal in der ersten Messung,
  in der Nachmessung 92 % (Profi, 40 Profile) und 78 % (Mittel). Es gibt zwei Gründe:
  - Der Einmal-Schub aus Run 1 kauft ≈ 20 Upgrade-Stufen.
  - Die Spezialattacken wuchsen mit der HP der Horde, die Bosse nicht. Ein VOID STORM nahm TEMPEST 12–23 % seiner HP;
    mit vollem Shop bei Heat 10 fiel er in ≈ 27 s.
- **OVERSEER** ist für mittlere Spieler schon eine Hürde. Darum bleibt seine HP, wie sie ist.

## 2. Was sich ändert

Keine Id, keine Liste, keine Maximalstufe und kein Preis ändert sich. Erhaltene Belohnungen bleiben.

1. **Attacken treffen Bosse mit festem Maß** (`src/game/abilities.js`, `CONFIG.abilities.bossDirector: 4`):
   - Gegen Bosse werden NOVA, DASH und STORM nicht mehr stärker, je länger der Run dauert und je höher Zone und Heat sind.
   - Eine NOVA nimmt jedem Zonen-Boss ≈ 0,85 % seiner HP, ein ganzer STORM ≈ 3,7 % (Stufe 1). Vorher war es bei TEMPEST
     ein Vielfaches.
   - Gegen die Horde bleibt alles gleich.
   - **Auch gekaufte Stufen treffen Bosse schwächer** (Entscheidung 2).
   - `bossDirector: 0` schaltet die Regel ab.
2. **Die Zonen-Bosse 2–4 halten 35 % mehr aus:** SANDWURM, VOID-HERZ und TEMPEST. JÄGER, PHALANX und OVERSEER behalten
   ihre HP.
3. **18 einmalige Erfolge zahlen etwa die Hälfte:** Die zehn eines ersten Runs zahlen 1.650 statt 3.750 Credits, die acht
   der ersten Tage 6.250 statt 11.900. Ziele, Skins und schon erhaltene Belohnungen bleiben.
4. **Die Daily bleibt, wie sie war** (nach der Prüfung, Entscheidung 6): Dort gelten 1 und 2 nicht.
5. **ERFOLGE zeigt bei schon erhaltenen Erfolgen keinen Betrag mehr**, nur den Skin, falls es einen gab (nach der
   Prüfung, Entscheidung 7).

**Nicht angefasst:**
- Preise, Pakete, Booster, CREDITS VERDOPPELN
- Credits pro Run, Missionen, Login, Mining, Daily-Belohnung
- Heat, Portale, Server-Regeln
- die HP von OVERSEER, JÄGER und PHALANX

## 3. Vorher und nachher

Nachmessung mit dem fertigen Code gegen `54cb763`. Die Messung reproduziert die Werte des Plans bit-genau; Abweichungen
zum Plan kommen nur aus der größeren Stichprobe. Die Ziele sind eine Einschätzung aus dem Plan (Genre-Vergleich und
Doku-Ziele), keine Messung.

| Kennzahl | 2.0.3 | 2.0.4 | Ziel |
|---|---|---|---|
| Run 1, frisch, mit OVERSEER-Sieg (32 Seeds) | 5.343 Credits | 3.243 | 2.000–3.500 |
| Run 1 ohne Sieg | 2.447 | 1.397 | 1.000–2.000 |
| Tag 1 mit 4 Runs, Profi (48 Profile) | 13.953 | 7.746 (4.421–18.823) | 5.000–8.000 |
| … davon mit OVERSEER-Sieg in Run 1 (29 von 48) | – | 8.929 | 5.000–8.000 |
| Tag 1 mit 5 Runs, Profi | 27.176 | 14.098 (5.566–26.862) | – |
| Tag 1 mit 4 Runs, Mittel (16 Profile) | 9.425 | 4.526 | 3.000–5.000 |
| Tag 2, Profi / Mittel | 35.500 / 24.620 | 20.961 / 5.144 | – |
| Später Tag (Tage 5–10, ION-STURM), Profi / Mittel | 54.100 / 44.000 | 39.100 / 20.600 | 25.000–35.000 / 15.000–25.000 |
| Ganzer Shop bis Tag 10 bezahlt, Profi / Mittel | 94 % / 73 % | 65 % / 32 % | Profi erst an Tag 18–20 |
| Ersten Versuch gewonnen, Bosse 2–4, Profi (40 Profile) / Mittel | 92 % / 78 % | 79 % / 26 % | ≤ ≈ 60 % / je 2–4 Versuche |
| Alle vier Bosse besiegt in Run (Median), Profi / Mittel | 5 / 6 | 5 / 11 | ≥ 6–8 / ≈ 10–25 |
| … Profi davon vor Run 6 | 33 von 40 | 26 von 40 | – |
| OVERSEER besiegt in Run (Median), Profi / Mittel | 2 / 2 | 2 / 4 | 1–2 / 2–4 |
| Erster Sieg dauert, Zone 2 / 3 / 4, Profi | 46 / 50 / 30 s | 63,5 / 88 / 53 s | 50–90 s |
| Erster Sieg dauert, Zone 2 / 3 / 4, Mittel | 63 / 65,5 / 42,5 s | 88 / 84 / 61,5 s | 60–120 s |
| TEMPEST, voller Shop, Heat 10, Stufe 1 (40 Seeds) | 40/40 Siege in 26,5 s | 35/40 in 61 s | ≥ 45 s (Test) |
| … danach tot vor dem goldenen Portal | 15 % | 57 % | – |
| TEMPEST mit allen Attacken auf Stufe 5 | ≈ 10 s | ≈ 32 s | – |
| Daily | – | unverändert, Feld für Feld gleich | gleich |

Der Mittel trifft alle Ziele. Der Profi verfehlt zwei deutlich (erster Versuch, Run mit allen vier Bossen) und zwei knapp
(später Tag, Tag 1 mit OVERSEER-Sieg in Run 1).

- Der Mittel braucht für OVERSEER jetzt 4 statt 2 Runs, weil Run 1 weniger Credits für Upgrades bringt.
- Mehr Boss-HP (×1,5 statt ×1,35) senkt die Quote des Profis im Bot-Test nur wenig (79 → 72,5 %, 40 Profile); alle vier
  Bosse fallen weiter im Median in Run 5. Vor allem dauern die ersten Siege länger (63,5 / 88 / 53 → 74,5 / 95 /
  57,5 s), denn der Bot weicht perfekt aus.
- Lange Kämpfe gibt es eher beim Mittel: VOID-HERZ bis ≈ 5 min, SANDWURM bis ≈ 3 min.
- Die zehn Run-1-Erfolge noch stärker zu kürzen (1.000 statt 1.650) senkt Tag 1 des Profis nur um 11 % (7.746 → 6.955).

## 4. Deine Entscheidungen

Ich habe jeweils die Empfehlung umgesetzt; die Alternativen stehen dabei.

1. **Reicht es für geübte Spieler?** Der wichtigste offene Punkt. Für mittlere Spieler wirkt das Paket stark, für sehr
   geübte kaum bei der Zahl der Versuche: Der Profi-Bot gewinnt den ersten Versuch gegen die Bosse 2–4 weiter in 79 %
   der Fälle (vorher 92 %) und hat alle vier Bosse wie bisher im Median in Run 5. Seine Kämpfe dauern aber länger
   (Abschnitt 3).
   - Auch ×1,5 Boss-HP erreicht im Bot-Test das Ziel ≤ ≈ 60 % nicht (72,5 %). Was einen Menschen verlieren lässt
     (Treffer einstecken), misst nur das Handy; der Bot weicht perfekt aus.
   - Wer zwischen Profi und Mittel spielt, liegt zwischen 79 und 26 %.
   - Empfehlung: erst der Handy-Test A. Gewinnst du die ersten Versuche dort klar, kommt ×1,5 Boss-HP, danach R5
     (Boss-Angriffe, Abschnitt 5 D).
   - **Ergebnis (04.12.2026):** Dein Handy-Test sagt: Es reicht. ×1,5 Boss-HP und R5 bleiben in Reserve.
2. **Gekaufte Spezial-Stufen gegen Bosse.** Umgesetzt: Sie treffen Bosse schwächer, wie alle Attacken. TEMPEST mit allen
   Attacken auf Stufe 5 fällt im Bot-Test in ≈ 32 statt ≈ 10 s. Gegen die Horde bleiben sie so stark wie bisher, und der
   Release-Text sagt es offen.
   - Warum jetzt: 2.0 ist seit dem 03.12. draußen. Kaum jemand hat Stufen gekauft (NOVA gibt es erst nach OVERSEER, die
     Stufen kosten 2.500–70.000 Credits). Später träfe die Korrektur mehr Spieler.
   - Alternativen: die Regel nur ab Stufe 2 abschwächen (nicht gemessen), oder `bossDirector` höher (z. B. 6, milder).
3. **OVERSEER bleibt.** Der Profi besiegt ihn weiter im Median in Run 2, der Mittel jetzt in Run 4 (2–6), weil Run 1
   weniger Credits bringt.
   - Fällt er bei einem fremden Tester im ersten Versuch, kommt Hebel R4 (Abschnitt 8). Braucht der Tester mehr als 5
     Versuche, sind die Erfolge aus Run 1 zu stark gekürzt.
4. **Erfolge halbiert.** Tag 1 des Profis liegt mit ≈ 7.700 Credits knapp im Ziel 5.000–8.000. Wer OVERSEER schon in
   Run 1 schlägt (6 von 10 Profis), kommt auf ≈ 8.900.
   - Stärker kürzen bringt wenig: Die zehn Run-1-Erfolge auf 1.000 statt 1.650 senken Tag 1 nur um 11 % (≈ 7.000 bzw.
     ≈ 7.800). Es träfe auch den Mittel, der OVERSEER schon jetzt erst in Run 4 schafft.
   - Empfehlung: so lassen.
5. **Reserve-Hebel R1–R5 erst nach dem Handy-Test**, je einzeln. Spät bleibt die Wirtschaft des Profis damit vorerst über
   dem Ziel (39.000 statt geplant ≈ 25.000–30.000 am Tag).
6. **Die Daily bleibt wie in 2.0.3.** Umgesetzt nach der Prüfung. 2.0.1–2.0.3 tragen weiter auf dieselben Daily-Bretter
   ein, und die Daily verspricht „gleiche Welt für alle“. Ohne Ausnahme hätte 2.0.4 dort andere Bosse gespielt; an
   ION-STURM-Tagen gewann der Bot dann 16 statt 24 von 24 Läufen.
   - Geprüft: 15 Daily-Runs liefern Feld für Feld dieselbe Zusammenfassung wie mit `54cb763`.
   - Alternative: Die Daily auch härter machen. Dann muss `MIN_VERSION` auf 2.0.4 (Worker-Deploy mit deinem OK), und
     wer noch 2.0.3 hat, kann die Daily erst nach dem Update einreichen.
7. **ERFOLGE zeigt bei erhaltenen Erfolgen keinen Betrag mehr.** Umgesetzt nach der Prüfung. Das Profil speichert nur,
   wann ein Erfolg kam, nicht was er zahlte. Neben „ERHALTEN“ stand sonst der halbierte Betrag, obwohl ein Spieler von
   2.0.3 den alten bekommen hat.
   - Offene Erfolge zeigen, was sie zahlen werden. Der Ergebnis-Bildschirm nach dem Run zeigt neue Erfolge weiter mit
     Betrag.
   - Alternative: den heutigen Betrag zeigen; das sieht wie eine Kürzung aus.
8. **Release-Text** (`store/eintrag.md` 493 und `store/eintrag-en.md` 469 von 500 Zeichen):
   > Neu in 2.0.4:
   > • Mehr Herausforderung: Zonen-Bosse ab der SYNTH-WÜSTE halten mehr aus. Spezialattacken treffen Bosse und
   > Mini-Bosse schwächer (auch gekaufte Stufen), die Horde wie bisher. Hohe Heat wird härter, die Daily bleibt gleich.
   > • 18 Erfolge geben weniger Credits; schon erhaltene bleiben.
   > • Starter-Chrom und Hologramm mit eigenem, neuem Look
   > • Kernboost bleibt freigeschaltet, auch wenn neue Upgrades kommen
   > • Kleine Verbesserungen und Fehlerbehebungen
   > Dein Spielstand bleibt erhalten.
9. **Version:** 2.0.4 (20004), so gebaut und am 04.12.2026 veröffentlicht.

## 5. Handy-Test (≈ 1,5–2 h)

**Vorbereitung:**
- DEV-APK mit `npm run build:android`. Sie hat einen eigenen Spielstand und erreicht nie die echte Rangliste.
- Für einen frischen Spielstand nur bei der DEV-App den Speicher löschen (App-Info → Speicher), nicht „Online-Profil
  löschen“.
- „Spezial automatisch“ aus lassen.
- Je Run notieren:
  - Zone, Boss erreicht, Boss-Balken bei deinem Tod, eigene HP beim Sieg, Uhr beim Sieg (der Boss kommt um 5:00)
  - Kontostand nach allen Abholungen, Käufe
  - nach einem Sieg: Hast du das goldene Portal erreicht?

**A. Tag 1 als neuer Spieler** (du, ≈ 40 min, 5 Runs, ohne Overlay). Immer bis zum Boss spielen, nach einem Sieg
„EXTRAHIEREN“ am goldenen Portal, kaufen nach Lust.
- **Bestanden**, wenn alle Punkte zutreffen:
  - Run 1 mit OVERSEER-Sieg bringt höchstens ≈ 3.500 Credits, ohne Sieg ≈ 2.000. Gemessen wird der Kontostand vor und
    nach Run 1, nach allen Abholungen, vor Käufen. (Bot: 3.243 bzw. 1.397.)
  - Tag 1 (5 Runs) bringt höchstens ≈ 21.000. Erwartet sind ≈ 14.000, mit OVERSEER-Sieg in Run 1 ≈ 17.000; in 2.0.3
    waren es ≈ 27.000.
  - Mindestens die Hälfte deiner ersten Versuche bei SANDWURM, VOID-HERZ und TEMPEST geht verloren oder wird knapp
    (eigene HP unter ¼).
  - Falls du TEMPEST an Tag 1 erreichst, dauert der Kampf mindestens 45 s.
- **Zu schwer**, wenn eines davon passiert:
  - Du besiegst OVERSEER in 4 Runs nicht.
  - Ein Boss-Kampf dauert über 3 min.
  - Du verlierst 4-mal in Folge gegen den SANDWURM.

**B. Endspiel** (du, ≈ 30 min, Overlay: 5× auf die Versionsnummer tippen):
1. „+1 Mio“, dann „Upg max“. Keine Attacken-Stufen kaufen.
2. Die Zonen 1–3 mit „Boss“, „Töten“ und dem goldenen Portal freischalten. SPEZIAL zeigt dann alle drei Attacken.
3. In ION-STURM „Portal“ und „EXTRAHIEREN“ wiederholen, bis Heat 10 steht.
4. 3 echte TEMPEST-Runs spielen, „Gott“ aus.
5. Danach alle drei Attacken auf Stufe 5 kaufen und 2 weitere TEMPEST-Runs spielen.

- **Bestanden:** Mit Stufe 1 dauert der Kampf im Schnitt mindestens 45 s, und mindestens ein Run geht verloren oder wird
  mit weniger als halber HP gewonnen. (Bot: 61 s, 35 von 40 gewonnen.)
- **Zu schwer:** Alle 3 Runs sind verloren, der Boss jeweils noch über der Hälfte.

**C. Fremder Tester** (45–60 min, frischer Spielstand, keine Hilfe):
- **Bestanden**, wenn er nach Run 1 mindestens 2 Upgrades kauft, OVERSEER bis Run 3 erreicht und ihn im 2.–5. Versuch
  besiegt oder knapp verliert (Boss unter ¼).

**D. Danach entscheiden:**
- Du gewinnst die ersten Versuche bei den Bossen 2–4 klar (A nicht bestanden): `bossHpMul` ×1,5 statt ×1,35 (1,8 /
  2,18 / 2,33). Im Bot-Test senkt das den ersten Versuch des Profis nur wenig (79 → 72,5 %); vor allem dauern die
  Kämpfe länger, und für einen Menschen heißt länger auch: mehr Treffer einstecken. Reicht das nicht: R5.
- Ein Kampf dauert über 3 min oder frustriert: ×1,2 statt ×1,35 (1,44 / 1,74 / 1,86). `miniHpMul` bleibt.
- Du stirbst nach jedem TEMPEST-Sieg vor dem goldenen Portal: ION-STURM ×1,2 (1,86). Im Bot-Test stirbt danach gut jeder
  Zweite (57 %).
- Run 1 oder Tag 1 bringt zu viel: Der Ergebnis-Bildschirm nach dem Run zeigt die neuen Erfolge mit Betrag (ERFOLGE
  selbst zeigt bei erhaltenen keinen Betrag mehr). Den größten Posten in `src/config.js` halbieren.
- TEMPEST fällt mit Stufe 1 unter 45 s: R3. Mit Stufe 5 sind ≈ 30 s erwartet. Ob das als Lohn für gekaufte Stufen gilt,
  entscheidest du.
- In B bleibt die Heat über die 3 TEMPEST-Runs bei 10 (kein Tod): R1.
- Nach jeder Änderung `npm test` laufen lassen; die Gates in `tests/sim.test.mjs` und `tests/balance-2.0.4.test.mjs`
  passen sich nicht von selbst an.

## 6. Release-Schritte (jeder nur mit deinem OK) – erledigt am 04.12.2026

1. `feature/v2.0` pushen (nie `main`). Erledigt (`e883c4e`).
2. Play Console: `skinghost` auf 4,99 €, `skinsolar` auf 9,99 € (`QA-BERICHT-2.0.md`, Punkt 9). Erledigt.
3. `npm run build:android:release`. Das Passwort tippst du. Erledigt; der Build ist gegen 2.0.3 geprüft.
4. Interner Test mit dem Kurztest 2.0.4 (`TESTANLEITUNG-2.0.1.md`, Punkte 1–7). Entfallen: Du hast mit der DEV-APK am
   Handy gespielt. Käufe und Play-Preise (Punkte 1–2) gehen dort nicht; `purchases-play.js` ist byte-gleich mit 2.0.3.
5. Produktion. Die verwaltete Veröffentlichung ist an: Live geht es erst nach deinem Klick. Erledigt: eingereicht um
   13:42, veröffentlicht um 14:15 Uhr (voller Roll-out).
6. `main` pushen (Web-Demo), nur mit eigenem OK. Am besten am Tag der App-Freischaltung, damit Web und App gleich sind.
   Die Daily ist in allen Versionen gleich, die Rangliste braucht keinen Deploy, und `MIN_VERSION` bleibt 2.0.1.
   Erledigt nach der Veröffentlichung, zusammen mit diesem Stand der Doku.

## 7. Prüfung über Nacht

Vier Prüfer mit eigenem Blickwinkel haben den fertigen Stand gelesen, nachgerechnet und nachgemessen: Code, Spieler und
Server-Regeln, Nachmessung, Tests. Jeden mittleren Befund hat ein Gegenprüfer zu widerlegen versucht, keiner wurde
widerlegt. Behoben:
- **ERFOLGE** zeigte bei schon erhaltenen Erfolgen den halbierten Betrag. Jetzt steht dort keiner (Entscheidung 7).
- **Daily:** 2.0.3 und 2.0.4 hätten auf demselben Brett verschiedene Welten gespielt. Jetzt gelten dort die Regeln von
  2.0.3 (Entscheidung 6).
- **Testlücken:** `bossScale` war nur an der NOVA-Stelle geprüft, der Ausschalter `bossDirector: 0` gar nicht. Zwei neue
  Tests decken alle vier Treffer-Stellen und den Ausschalter ab; jede Mutation fällt auf.
- **Zonen-Test ION-STURM:** Mit 35 % wäre er bei jeder dritten unabhängigen Änderung zufällig rot geworden. Jetzt 15 %
  (≈ 0,3 % Fehlalarm). Ein TEMPEST, der nur noch in 10 % der Kämpfe fällt, fällt weiter in ≈ 80 % der Fälle auf.
- **TEMPEST-Test:** Die Untergrenze 40 s trennte „Regel an“ kaum von „Regel aus“ (≈ 36 s). Jetzt 45 s.
- **Release-Text:** Mini-Bosse, hohe Heat und die Daily fehlten. Ergänzt, 493 und 469 Zeichen.
- **Kommentare und Doku:** ein falscher 64-%-Bezug, „nothing a player owns is taken“, veraltete Kommentare an den
  Gates, der fehlende §30 in `ARCHITECTURE.md`, `MIN_VERSION` dort noch mit 2.0.0. Korrigiert.
- **Nachmessung:** Die Werte des Plans stammten aus 4–6 Profilen. Mit 16–48 Profilen bringt Tag 1 dem Profi mehr
  (7.700 statt 5.300), und er gewinnt den ersten Versuch öfter. Daraus Entscheidung 1 und die Zahlen in Abschnitt 3
  und 5.

**Test-first:** Alle neuen Tests scheitern am alten Stand, bis auf den Ausschalter-Test. Der alte Stand hatte die Regel
nicht und verhält sich wie „aus“; dieser Test scheitert dafür, sobald die Bedingung für den Ausschalter fehlt. Ein
älterer Test verlangte, dass die Daily genau die Werte eines normalen Runs bei Heat 0 hat; er erwartet jetzt die
Boss-HP von 2.0.3.

**Nicht geprüft:** echtes Spielgefühl am Handy (Abschnitt 5) und Boss-Angriffe, die der Bot nicht spürt.

## 8. Reserve-Hebel (erst nach dem Handy-Test, je einzeln)

| Hebel | Startwert | gemessen | Risiko |
|---|---|---|---|
| R1 Heat beißt mehr | `heat.hp` 0,12 → 0,15, `heat.damage` 0,05 → 0,08 | Profi-Heat im Median 8 → 7, Heat 10 in 16 → 6 % der Runs, später Run 8.600 → 7.000 | Spieler auf Heat 8–10 merken es sofort |
| R2 Heat zahlt weniger | `heat.credits` 0,25 → 0,2 oder 0,15 | Run-Credits bei Heat 3 −9 % bzw. −17 %, bei Heat 10 mit 0,15 −29 % | sichtbare Kürzung für Veteranen |
| R3 Attacken gegen Bosse noch schwächer | `abilities.bossDirector` 4 → 2,5 | allein: TEMPEST an der Heat-Grenze 8 von 10 in 58 s | trifft gekaufte Stufen noch stärker; die Daily bleibt unberührt |
| R4 OVERSEER härter | `bosses.boss1.hp` 26.000 → 41.600 (×1,6) | erster Versuch frisch: Profi 57 → 23 %, 0,5-s-Bot 48 → 20 %; Kampf 66 → 111 s | trifft Anfänger und die Daily; zwei Testbereiche brechen, ein dritter steht auf der Kante |
| R5 Boss-Angriffe | z. B. Schaden ×1,2, `phaseRate` 0,24, `enrageAfter` 75 | Der Bot merkt keinen Unterschied (±8 Punkte). | nur am Handy zu beurteilen; trifft auch die Daily |

R4 und R5 ändern die Daily mit: Sie bräuchten eine Daily-Ausnahme wie `zones[].dailyBossHpMul` oder `MIN_VERSION` 2.0.4.

**Stand 2.1 (04.12.2026, gebaut, nicht veröffentlicht):** R2 ist gezogen und geht weiter als hier gemessen:
`heat.credits` steht auf 0,10, dazu kommt der Heat-Deckel je Zone (3 / 5 / 7 / 10). Im Gegenzug zahlen Tagesbonus,
Daily und Missionen mit dem Faktor der höchsten offenen Zone (deine Entscheidung „A und B“). Die Zahlen dazu stehen in
`PLAN-2.1.md` §4.

## 9. Selbst nachmessen

Die Skripte liegen in `tools/balance/`. Die Nutzung steht in ihren Kopfzeilen. Sie lesen das Repo nur. Gemessen wird mit
dem Patch `base`, denn die 2.0.4-Hebel sind schon im Spiel. Einen alten Stand misst man so (in Git Bash, im Repo-Ordner;
der alte Stand landet neben dem Repo, nicht darin):

```bash
mkdir -p ../vr-old && git archive 54cb763 src | tar -x -C ../vr-old
VR_REPO=../vr-old node tools/balance/boss-rate.mjs seeds=24 modes=lag patches=base metas=mid zone=1
node tools/balance/career.mjs profiles=16 days=2 runs=4 modes=lag,lagmix patch=base
node tools/balance/first-run.mjs . 32 lag full 1
```
