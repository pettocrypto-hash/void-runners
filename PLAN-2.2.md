# VOID RUNNERS – Plan für 2.2 (das nächste größere Update)

Stand: 09.12.2026. Die Entscheidungen in Abschnitt 6 sind getroffen. Gebaut, geprüft und lokal committet: E und G, B
(Relikte, Abschnitt 2), C (Wochen-Herausforderung, Abschnitt 3, Commit `354419f`) und A (der Abgrund, Abschnitt 1); was
beim Bau festgelegt wurde, steht jeweils unter „Gebaut“. Version 2.2.0 (versionCode 20200), seit dem 09.12.2026, 15:35 Uhr im Play Store veröffentlicht (ohne
Handy-Test). Der Server-Teil von B, C und A ist seit demselben Tag online (`backend/README.md`).

## Auf einen Blick

2.1.x hat Schwierigkeit, Tempo und Meisterschaft geordnet. Was heute fehlt, ist ein Grund, nach Zone 4 weiterzuspielen:
Wer TEMPEST besiegt hat, hat alles gesehen. 2.2 soll deshalb vor allem **neuen Inhalt für späte Spieler** bringen und
dazu einen **wöchentlichen Anlass**, wiederzukommen.

Mein Vorschlag für den Kern von 2.2:

| Nr. | Baustein | Was der Spieler davon hat | Aufwand |
|---|---|---|---|
| A | **Der Abgrund** (Endlos-Modus) | Ein Run ohne Ende nach Zone 4, mit eigener Rangliste | groß |
| B | **Relikte** | Vor dem Run ein Risiko wählen, das den Run verändert | mittel |
| C | **Wochen-Herausforderung** | Jede Woche ein fester Run mit Sonderregeln (Plan steht schon) | groß |
| D | **Vierter Runner** | Ein neuer Spielstil, neue Startwaffe, neue Meisterschaft | mittel |
| E | **Update-Hinweis beim Start** | Niemand spielt mehr auf einer alten Version | klein |
| G | **In-App-Bewertung** | Mehr Bewertungen im Play Store, also bessere Sichtbarkeit (von dir am 05.12.2026 aufgenommen) | klein |
| F | **Kleines für die Bindung** | Sammelbuch-Belohnungen, Willkommen-zurück, Erinnerungen | klein bis mittel |

A, B und C greifen ineinander: Die Sonderregeln der Woche und die Relikte sind dieselbe Technik, und der Abgrund ist
der Ort, an dem beides am meisten Spaß macht.

Grundsätze, die für alles gelten (deine bisherigen Entscheidungen):

- Fortschritt bleibt langsam, Sparen ist gewollt. Neue Modi zahlen **nicht mehr Credits** als ein normaler Run.
  Belohnungen sind vor allem Skins, Titel, Rahmen und Ranglistenplätze.
- Shop- und Skin-Preise bleiben. Die Daily bleibt, wie sie ist.
- Kein Spielstand geht verloren: neue Felder kommen dazu, nichts wird umbenannt oder gekürzt.
- Alles, was den Server (Rangliste) braucht, geht erst nach deinem OK online.

## 1. Der Abgrund – Endlos-Modus (A)

**Idee:** Nach dem Sieg über TEMPEST öffnet sich im Menü eine fünfte Kachel, „DER ABGRUND“. Dort gibt es kein Portal
zum Extrahieren nach Plan und keinen Schluss-Boss. Die Gegner aller vier Zonen kommen gemischt, und alle zwei Minuten
steigt die „Tiefe“ um 1: mehr Gegner, mehr Leben, mehr Schaden. Alle fünf Tiefen kommt ein Zonen-Boss in stärkerer
Form. Der Run endet erst mit dem Tod – oder wenn der Spieler an einem der seltenen Portale aussteigt.

- **Ziel:** die erreichte Tiefe. Sie steht im Menü („Beste Tiefe: 14“) und in einer eigenen Rangliste.
- **Aussteigen oder weitergehen:** Alle fünf Tiefen, nach dem Boss, öffnet sich ein Portal. Wer aussteigt, behält
  alles. Wer stirbt, behält 30 % wie heute. Das ist dieselbe Wette wie im normalen Run, nur länger.
- **Belohnung:** Credits wie ein normaler Run in Zone 4, nicht mehr (mit einem Deckel, damit der Abgrund keine
  Credit-Farm wird). Dazu Titel und Rahmen bei Tiefe 5, 10, 15, 20 und ein Skin bei Tiefe 25.
- **Heat:** gilt im Abgrund nicht; die Tiefe übernimmt diese Rolle.
- **Meisterschaft:** zählt wie in jedem Run.

**Warum das:** Es ist der eine Modus, der nie „durch“ ist, und er braucht keine neuen Gegner-Grafiken. Das meiste
ist vorhanden (Gegner, Bosse, Rangliste, Portal).

**Aufwand:** groß. Neuer Ablauf in der Simulation, neue Kachel, Ergebnisbild, Rangliste (Server), Balance-Messung.

### Bauplan (09.12.2026)

Geplant nach deiner Idee oben und Entscheidung 2 (Abschnitt 6). Die Empfehlungen habe ich nach deiner Vorgabe („empfohlenes
von dir automatisch anwenden“) übernommen. Die technischen Einzelheiten kommen mit dem Bau nach `ARCHITECTURE.md` §39.

1. „Der Abgrund“ ist der Endlos-Modus für alle, die TEMPEST besiegt haben. Erst dann erscheint er als fünfte Kachel im Menü.
2. Alle zwei Minuten geht es eine Tiefe hinunter. Die Gegner kommen aus allen vier Zonen gemischt und werden mit jeder Tiefe stärker.
3. Am Ende jeder fünften Tiefe kommt ein Wächter: die vier Zonen-Bosse der Reihe nach, jedes Mal stärker. Danach steht 30 Sekunden ein goldenes Portal offen. Du kannst aussteigen oder weiter hinab.
4. Credits: höchstens 600 pro Run, so viel wie ein guter Run in Zone 4 auf Heat 0. Jede Credit-Quelle zahlt dabei 70 % von Zone 4 (nach der Messung festgelegt, siehe Punkt 13). Beim Aussteigen bleiben alle, beim Tod 30 % (mit Tresor bis 50 %).
5. Pro Minute bringt der Abgrund nur etwa die Hälfte von Zone 4, er wird also kein Farm-Ort. Pass- und Meisterschafts-XP gibt es pro Minute wie in Zone 4.
6. Der Lohn ist die Tiefe: Titel und Rahmen bei Tiefe 5, 10, 15 und 20. Bei Tiefe 25 gibt es den Skin „Tiefenrausch“ mit +10 % Fläche, schwächer als Weltenbrecher.
7. Der Abgrund hat eine eigene Rangliste. Es zählt die beste Tiefe, bei Gleichstand die längere Zeit.
8. Shop, Skin-Bonus, Meisterschaft, Pass und Missionen zählen. Heat und Relikte gelten im Abgrund nicht, deine Heat bleibt. Die Daily bleibt, wie sie ist.
9. Bot-Test mit dem gebauten Abgrund (3 Runner × volle und halbe Ausrüstung × 20 Seeds, zwei Seed-Familien): Mit voller Ausrüstung kommt der Bot im Mittel bis Tiefe 15, jeder zehnte Run bis Tiefe 24, und 9 % der Runs erreichen Tiefe 25 (am tiefsten 28). Mit halber Ausrüstung kommt er im Mittel bis Tiefe 10 bis 11; Tiefe 5 schaffen alle.
10. Tiefe 25 heißt etwa 50 Minuten am Stück. Ist dir das zu lang, lässt sich der Takt von 2 Minuten in src/config.js kürzer stellen.
11. Wie schwer es sich anfühlt, entscheidest du beim Handy-Test. Alle Werte stehen in src/config.js.
12. Der Server-Teil geht mit dem schon geplanten Update live (Migration 0003 und Worker v2), nur mit deinem OK. Eine neue Migration braucht es nicht.
13. Nach der Messung nachgestellt (die ersten Werte verfehlten drei Ziele): Mini-Bosse werden ab Tiefe 5 eine Stufe zäher, die steile Stufe beginnt ab Tiefe 22 statt 26, und Credits zahlen 70 % von Zone 4. Damit bringt die beste Ausstiegs-Strategie etwa die Hälfte von Zone 4 pro Minute, Pass- und Meisterschafts-XP höchstens 4 % mehr als Zone 4. Mit halber Ausrüstung stirbt der Bot jetzt meist an einem Mini-Boss statt am Wächter; wie sich das anfühlt, sagst du beim Handy-Test.

### Gebaut (09.12.2026)

So wie im Bauplan. Technik und Tests: `ARCHITECTURE.md` §39; Handy-Test: `TESTANLEITUNG-2.2.md`, Abschnitt A.
Wo der Bauplan keine Zahl festlegte, habe ich entschieden (deine Freigabe „empfohlenes automatisch anwenden“):

- **Grenzen der Rangliste gemessen:** Der Server prüft Kills und Level eines Abgrund-Runs gegen Linien, die aus
  ehrlichen Bot-Runs gemessen sind. Ehrliche Runs bekommen damit kein Flag; die ersten, geschätzten Linien hätten 279
  von 300 ehrlichen Runs markiert. Diese Werte darf man nach dem ersten Server-Update nur noch lockern.
- **Test-Runs bleiben auf dem Gerät:** Jeder Cheat und die Debug-Taste 0 machen einen Run zum Test-Run, auch nach dem
  Fortsetzen und nach NEUSTART. Er zählt nur auf dem Gerät.
- **Der Wächter** hat im Banner eine eigene Warnzeile („ACHTUNG – WÄCHTER DER TIEFE“, nicht zweimal ACHTUNG), und seine
  Lebensleiste sagt „WÄCHTER“ statt „ZONEN-BOSS“.
- **Zeiten** stehen überall gleich da („0:07“, „31:20“), auch in der ABGRUND-Rangliste.
- **Menü:** Im Querformat steht die Kachel als dritte Spalte neben den Zonen; START bleibt bei 640, 740 und 800 × 360
  ganz sichtbar. Im Hochformat lag START auf kleinen Handys schon vorher unter dem Rand; die Kachel schiebt ihn 34 px
  weiter, das Menü scrollt.
- **Unabhängige Sicherheitsprüfung** in vier Runden (Simulation, Meta, Server, App): nichts Kritisches, Hohes oder
  Mittleres; jeder Befund behoben oder als Abwägung festgehalten.
- **Unabhängige QA-Prüfung** von A1 und A2: bestanden mit kleinen Testlücken; jede ist mit einem Test geschlossen, der
  die fehlerhafte Variante erkennt.
- Der Server-Teil (Worker v2 mit dem ABGRUND-Brett; eine neue Migration braucht es nicht) ist gebaut, getestet und
  seit dem 09.12.2026 online, mit deinem OK in der Reihenfolge aus `backend/README.md`.

## 2. Relikte – ein Risiko vor dem Run (B)

**Idee:** Vor dem Start kann der Spieler ein Relikt einsetzen (oder keines). Jedes Relikt macht den Run in einer
Richtung schwerer und in einer anderen stärker. Beispiele:

| Relikt | Nachteil | Vorteil |
|---|---|---|
| Glasherz | halbe HP | +30 % Schaden |
| Schwarm | doppelt so viele Gegner, jeder mit halben Leben | mehr XP-Splitter |
| Eine Waffe | nur die Startwaffe, keine weiteren | sie steigt doppelt so schnell |
| Stille | keine Spezialfähigkeit | −20 % Abklingzeit der Waffen |
| Sturmfront | Blitze schlagen überall ein | Gegner werden auch getroffen |
| Zeitdruck | Portale schließen nach 20 Sekunden | Bosse kommen früher |

- **Freischalten:** Relikte verdient man durch Spielen (Erfolge, Meisterschaft, Tiefe im Abgrund), nicht durch Kauf.
- **Belohnung:** kein Credit-Bonus. Ein Run mit Relikt zählt für eigene Erfolge und bekommt im Ergebnis und in der
  Rangliste ein Zeichen. Wer will, spielt sich so selbst eine härtere Stufe frei.
- **Daily:** bleibt ohne Relikte, damit alle am selben Brett unter gleichen Regeln spielen.

**Warum das:** Es macht aus denselben vier Zonen viele verschiedene Runs und gibt erfahrenen Spielern etwas zu
entscheiden. Die Technik dahinter (Sonderregeln für einen Run) braucht die Wochen-Herausforderung ohnehin.

**Aufwand:** mittel, wenn es zusammen mit C gebaut wird.

### Umsetzung (von dir am 08.12.2026 angenommen: „Ja, so bauen“)

- **Eine Technik für B und C:** Regeln für einen Run als reine Zahlen in `world.rules` (wie die Mutatoren der Woche,
  `PLAN-2.1.md` §1); sie überstehen die Run-Wiederherstellung. Ein Relikt ist ein Paar aus Nachteil und Vorteil, die
  Woche nutzt dieselben Bausteine als feste Regeln.
- **Relikte für 2.2 (Vorschlag):** Glasherz, Eine Waffe, Stille, Sturmfront (die Blitze aus Zone 4 in jeder Zone,
  sie treffen auch Gegner) und Zeitdruck. **Schwarm später:** Doppelt so viele Gegner überschreiten die bisher
  gemessene Last am Handy und die Grenzen, mit denen der Server Runs prüft (wie DOPPELTE HORDE in `PLAN-2.1.md` §1).
- **Freischalten über vorhandene Erfolge**, damit erfahrene Spieler sie gleich nach dem Update haben: Glasherz mit
  „Overseer offline“, Eine Waffe mit „Mutation“, Stille mit „Es wird warm“, Zeitdruck mit „Fluchthelfer“, Sturmfront
  mit „Auge des Sturms“.
- **Wahl im Menü:** ein Feld RELIKT neben der Zonen-Wahl; es öffnet ein Fenster mit allen Relikten (gesperrte mit
  ihrer Bedingung). Nie in der Daily und der Woche. Heat, Meisterschaft und Credits wie in jedem Run, kein Bonus.
- **Rangliste:** Die Punkte hängen an den Kills, und der Server prüft Kills und Boss-Zeiten auf Plausibilität. Relikt-
  Runs gehen deshalb erst auf die Liste (mit Zeichen), wenn der Server das Relikt kennt: eine Spalte und eigene
  Grenzen je Relikt, zusammen mit dem Wochen-Brett (C) in einem Server-Update (Migration, dann Worker, nur mit deinem
  OK). Bis dahin zählen Relikt-Runs nur im Spiel (Zeichen im Ergebnis, eigene Erfolge).
- **Eigene Erfolge:** je Relikt einer für eine Extraktion mit besiegtem Zonen-Boss; Belohnung Titel oder Rahmen,
  keine Credits.

### Gebaut (08.12.2026, Commit `36054d3`)

So wie oben angenommen. Technik und Tests: `ARCHITECTURE.md` §37; Handy-Test: `TESTANLEITUNG-2.2.md`, Abschnitt B.
Wo die Vorlage keine Zahl oder kein Wort festlegte, habe ich entschieden. Die 10 Sekunden bei Zeitdruck und die
Namen und Titel der Relikt-Erfolge hast du am 08.12.2026 bestätigt:

- **Zeitdruck: Portale schließen nach 10 Sekunden** (von dir am 08.12.2026 bestätigt: „Ja, 10 Sekunden“). Oben
  standen 20, aber jedes Portal schließt schon heute nach 20 Sekunden; das wäre kein Nachteil. Dazu kommt der
  Zonen-Boss bei 4:00 statt 5:00 und der erste Mini-Boss bei 1:00 statt 2:00. Ein Run zahlt damit gleich viel, ist
  aber etwa eine Minute kürzer, also mehr Credits je Minute (nicht je Run).
- **Namen und Titel der Relikt-Erfolge** (von dir bestätigt: „Ja, so lassen“): Glasherz „Zerbrechlich“ (Titel
  „Glasläufer“), Eine Waffe „Einzelgänger“ („Spezialist“), Stille „Lautlos“ („Stiller Jäger“), Sturmfront
  „Wetterfest“ („Sturmrufer“), Zeitdruck „Gegen die Uhr“ („Zeitbrecher“). Alle fünf geben einen Titel, keinen Rahmen.
- Eine Waffe: Eine Karte für die Startwaffe hebt sie um zwei Stufen; die Credit-Karte für einen fertigen Build fällt
  weg (sie wäre ein versteckter Credit-Bonus). Truhen geben wie immer.
- Stille sperrt alle drei Spezialattacken für den Run. Sturmfront wirkt im Ion-Sturm nicht (der hat seine Blitze
  schon) und zählt dort auch nicht für seinen Erfolg.
- Das Feld RELIKT erscheint erst, wenn das erste Relikt frei ist. Es steht im Hochformat unter den Zonen, im
  Querformat links unter der Runner-Karte (dort bleibt START ohne Scrollen sichtbar).
- Relikt-Runs bleiben bis zum Server-Update von der globalen Rangliste (nur mit deinem OK, zusammen mit C).
- Ein Test belegt, dass kein Relikt einen Credit-Wert ändert. Im Bot-Vergleich bankt ein Relikt-Run höchstens 6,1 %
  mehr als derselbe Run ohne (Zone 1 und 3; die Grenze im Test liegt bei 15 %).

## 3. Wochen-Herausforderung (C)

Der Plan steht in `PLAN-2.1.md`, Abschnitt 1, und ist von dir schon angenommen: ein fester Run je Woche mit
Sonderregeln, Belohnungsstufen und eigener Wochen-Rangliste. Neu wäre nur: Die Sonderregeln der Woche sind dieselben
Bausteine wie die Relikte aus Abschnitt 2, also wird beides zusammen gebaut.

**Aufwand:** groß (Server-Teil für die Wochen-Rangliste, nur mit deinem OK online).

### Bauplan (08.12.2026)

Der Bauplan folgt `PLAN-2.1.md`, Abschnitt 1: Jeden Montag um 00:00 UTC beginnt ein fester Run mit einem oder zwei
der vier Mutatoren EINZELKÄMPFER, ELITE-JAGD, TURBO-HORDE und GLASKANONE. Dazu kommen drei Stufen (100 / 150 / 250
Credits, höchstens 500 je Woche) und ein Erfolg mit Skin. Zwei Planer und ein Schiedsrichter haben ihn gegen den Code
geprüft. Gebaut ist er seit dem 09.12.2026 (unten unter „Gebaut“).

Zwei Abweichungen von PLAN-2.1, beide technisch und sicherer für die Live-Rangliste:

- Die Migration `0003` legt eine eigene Tabelle an, statt der Tabelle `scores` eine Spalte hinzuzufügen. Sie lässt
  sich gefahrlos wiederholen und ändert keinen bestehenden Eintrag.
- Wochen- und Relikt-Runs gehen an eine eigene Adresse des Servers, und erst, wenn der Server meldet, dass er sie
  kennt. So landet auch bei einem alten Server kein Wochen- oder Relikt-Run in ALLZEIT. Normale Runs und die Daily
  laufen unverändert über den bisherigen Weg.

Fragen, je mit meiner Empfehlung. Du hast am 08.12.2026 alle fünf Empfehlungen angenommen („Ja, alle annehmen“):

| Nr. | Frage | Empfehlung (von dir angenommen) |
|---|---|---|
| C1 | Die Woche spielt in einer festen Zone. Was zahlt ein Run in einer Zone, die der Spieler noch nicht offen hat? | Höchstens so viel wie seine höchste offene Zone: Wer nur Zone 1 hat, bekommt in Zone 4 das 0,67-Fache. Das folgt aus deinem Grundsatz „nicht mehr als ein normaler Run“ |
| C2 | Startet die Woche mit dem Release, auch wenn der Server-Teil später kommt? | Ja. Bis dahin gibt es Stufen, Erfolg und eine Bestenliste auf dem Gerät, und in ALLZEIT kann nichts landen. Bisher geplant war: erst, wenn beides live ist |
| C3 | Prüft die Woche das Datum am Server? | Ja, einmal je App-Sitzung (die Daily prüft vor jedem Start). Offline startet die Woche dann nicht. Ohne Prüfung könnte eine vorgestellte Uhr alle geplanten Wochen auf einmal holen, etwa 13 × 500 Credits |
| C4 | Zwischenwerbung nach einem Tod in der Woche? | Ja, wie nach einem normalen Run (höchstens nach jedem dritten Run). Ohne sie wären unbegrenzte Wochen-Runs ein kostenloses Werbefrei. Im Run bleibt es ohne Werbung |
| C5 | Bekommt der Skin für „Stufe 3 in vier Wochen“ einen Bonus? | Nein, rein kosmetisch: Die Woche soll keine Run-Stärke verteilen. Name und Look schlage ich beim Bau vor, du bestätigst sie beim Handy-Test. **Am 09.12.2026 von dir geändert:** Erfolgs-Skins, die viel Aufwand kosten, bekommen einen Bonus (siehe Abschnitt 6) |

### Gebaut (09.12.2026, Commit `354419f`)

So wie oben angenommen. Technik und Tests: `ARCHITECTURE.md` §38; Handy-Test: `TESTANLEITUNG-2.2.md`, Abschnitt C.
Wo der Bauplan keine Zahl festlegte, habe ich entschieden (deine Freigabe „empfohlenes automatisch anwenden“):

- **Planzeilen neu gesetzt:** 26 Wochen vom 07.12.2026 bis 31.05.2027, danach läuft der Plan im Kreis. Eine Messung
  mit dem Bot zeigte, dass in 11 der ersten 26 Zeilen niemand den Zonen-Boss (Stufe 3) schafft, darunter jede Woche
  in Zone 4. Die neuen Zeilen haben keine Zone 4 und EINZELKÄMPFER nur in Zone 1; in jeder schafft ein guter Bot
  Stufe 3 in 11 bis 32 von 32 Runs. Im Bot-Vergleich bankt ein Wochen-Run höchstens 11 % mehr als derselbe Run ohne
  Mutator (die Grenze im Test liegt bei 15 %), und nie mehr als in der höchsten offenen Zone (C1).
- **Signalfeuer** heißt der Wochen-Skin (Stufe 3 in vier Wochen). Er gibt +5 % Schaden und +5 % HP, wie jeder
  Skin-Bonus nie in der Daily und nie in der Woche (Abschnitt 6).
- **Datumsprüfung:** einmal je App-Sitzung und nach jeder Rückkehr in die App. Dauert sie länger als 0,7 Sekunden,
  steht „Datum wird geprüft …“ da.
- **Stille** bleibt von der globalen Rangliste weg: Ehrliche Stille-Runs dauern so lange, dass der Server sie
  markieren würde. Sie zählen auf dem Gerät, und das Relikt-Fenster sagt es.
- **Unabhängige Sicherheitsprüfung** (nichts Kritisches oder Hohes, alle Befunde behoben oder als Abwägung
  festgehalten). Ein Befund betraf auch die Daily: Kurz nach 00:00 UTC konnte die Datumsprüfung ehrliche Spieler
  bis zu eine Stunde lang ablehnen, weil sie die Zeit einer gespeicherten Liste las. Behoben, wirksam erst mit dem
  neuen Server; die Regeln der Daily bleiben, wie sie sind. Dazu: Wochen-Runs gehen raus, sobald der Server sie
  kennt, und eine Geräte-Uhr, die ein paar Minuten vorgeht, darf die neue Woche schon kurz vor Montag spielen.
- **Unabhängige QA-Prüfung** (bestanden mit kleinen Lücken, nichts Kritisches, Hohes oder Mittleres): Der Zonen-Boss
  einer Woche über deiner höchsten offenen Zone zahlte etwa 35 % mehr als der Boss dieser Zone (Zone 2: 108 statt 80
  Credits); ein gewonnener Run bankte damit etwa 10 % mehr. Behoben: Er zahlt jetzt höchstens so viel, wie C1 es sagt
  (die Nachprüfung der QA hat das bestätigt). Dazu kamen Tests für den Wochenwechsel während eines Runs.
- **Für den Handy-Test** hat die DEV-APK die Debug-Taste „F Test-Woche“: Sie spielt die nächsten Wochen des Plans
  und geht nie online.
- Der Server-Teil (Migration `0003`, Worker) ist gebaut, getestet und seit dem 09.12.2026 online, mit deinem OK in
  der Reihenfolge aus `backend/README.md`: Sicherung, Migration, Worker, Spiel.

## 4. Vierter Runner (D)

**Idee:** Ein neuer Runner mit eigenem Stil und eigener Startwaffe. Zwei Vorschläge zur Auswahl:

- **ECHO, die Technikerin:** Startwaffe „Geschützturm“ (stellt alle paar Sekunden einen kleinen Turm ab, der selbst
  schießt). Wenig HP, dafür stärkere Spezialfähigkeit. Spielt sich über Positionen statt über Ausweichen.
- **TITAN, der Panzer:** Startwaffe „Rammstoß“ (Schaden durch Berührung nach einem kurzen Sprint). Viel HP und
  Panzerung, langsam. Spielt sich mitten im Gedränge.

Der Runner bringt eine neue Waffe mit Evolution, eine eigene Meisterschafts-Leiter (Titel, Rahmen, Spur-Stil,
Meister-Skin) und einen Eintrag im Sammelbuch. Den Preis in Credits legst du fest.

**Zu beachten:** „Großmeister“ verlangt heute alle Runner und Waffen auf Stufe 10. Ein neuer Runner würde das Ziel
für alle weiter wegschieben. Vorschlag: Wer den Großmeister-Skin schon hat, behält ihn; für die Anzeige zählt der
neue Runner erst ab 2.2.

**Aufwand:** mittel (eine neue Waffe mit Evolution ist der größte Teil; die Grafik entsteht wie bisher im Code).

## 5. Kleineres

### Update-Hinweis beim Start (E)

Deine Frage vom 05.12.2026. Die App prüft beim Start über Google Play, ob eine neuere Version da ist, und zeigt dann
einen Vollbild-Hinweis mit „Jetzt aktualisieren“. Kostenlos, braucht ein kleines Plugin in der Android-App. Wirkt
erst ab der Version, die es enthält. Zu entscheiden ist, ob der Hinweis zwingend ist oder sich einmal wegtippen lässt.

**Aufwand:** klein. Am Handy zu prüfen, im Browser nicht testbar.

### Sammelbuch-Belohnungen (F1)

Bei 25 / 50 / 75 / 100 % des Sammelbuchs gibt es je eine Belohnung (Titel, Rahmen, bei 100 % ein Skin). Heute
belohnen nur zwei Erfolge das Sammeln. **Aufwand:** klein.

### Willkommen zurück (F2)

Wer mehrere Tage nicht gespielt hat, bekommt beim nächsten Start ein kleines Paket (zum Beispiel ein voller
Mining-Bot und eine Gratis-Wiederbelebung für den nächsten Run). Bewusst klein, damit Wegbleiben sich nicht lohnt.
**Aufwand:** klein.

### Erinnerungen (F3)

Plan in `PLAN-2.1.md`, Abschnitt 2 (freiwillig, höchstens eine am Tag, ehrliche Texte). Passt gut zur
Wochen-Herausforderung („Die neue Woche ist da“). **Aufwand:** mittel, mit Eintrag in Datenschutz und Store.

### In-App-Bewertung (G)

Von dir am 05.12.2026 für 2.2 aufgenommen. Die App fragt über Googles eigenes Fenster nach Sternen, ohne dass der
Spieler sie verlässt. Vorschlag für den Zeitpunkt: einmal, nach einer Extraktion mit besiegtem Zonen-Boss, frühestens
nach dem fünften Run, nie nach einem Tod und nie in der Daily. Google begrenzt selbst, wie oft das Fenster erscheint.
Zusammen mit Baustein E bauen (beides sind kleine Android-Plugins, beides nur am Handy prüfbar).

**Aufwand:** klein.

### Sichtbarkeit im Play Store (außerhalb des Codes)

Beim nächsten Mal in der Play Console nachsehen, was für dein Konto freigeschaltet ist: Store-Eintrag-Tests,
Werbeinhalte (Events im Store), Android Vitals. Dazu möglich: Store-Eintrag in mehr Sprachen, Play Games-Dienste
(passt zum Duell in 2.3), ein Video auf deinem YouTube-Kanal. Bezahlte Werbung nur, wenn du Betrag und Dauer
selbst festlegst und einrichtest.

### Offene Kleinigkeiten aus 2.1.x

- Menü-Kopfzeile sagte „Extrahieren erhöht Heat“; richtig ist „nach dem Zonen-Boss“. Erledigt (Commit `8525d0b`).
- Store-Beschreibung in der Play Console nannte die alte Heat-Regel. Erledigt (Store-Eintrag vom 05.12.2026).
- Ruckeln nach Werbung: in 2.1.3 behoben, am Handy nicht bestätigt.

## 6. Deine Entscheidungen

**Entschieden am 05.12.2026:** Du hast alle sieben Empfehlungen angenommen („ich nehme alle deine vorschläge an“).
Die rechte Spalte gilt damit als Entscheidung. Die nächste Sitzung beginnt mit den Bausteinen E und G, dann B, C und A.

| Nr. | Frage | Entscheidung (meine Empfehlung, von dir angenommen) |
|---|---|---|
| 1 | Welche Bausteine kommen in 2.2? | A, B, C und E; D und F danach als 2.3 (Abschnitt 7) |
| 2 | Abgrund: Credits wie Zone 4 mit Deckel, Belohnung vor allem Titel, Rahmen, Skin? | Ja |
| 3 | Relikte ohne Credit-Bonus, nur Zeichen und eigene Erfolge? | Ja |
| 4 | Vierter Runner: ECHO oder TITAN? | ECHO (neuer Spielstil, den es noch nicht gibt) |
| 5 | Update-Hinweis: zwingend oder wegtippbar? | Zwingend nur, wenn die Rangliste die Version verlangt; sonst wegtippbar |
| 6 | Reihenfolge beim Bauen | E zuerst (klein), dann B, C, A |
| 7 | Vor der Veröffentlichung am Handy testen? | Ja, der Abgrund braucht deinen Eindruck zur Schwierigkeit |

**Entschieden am 08.12.2026:** Relikte so bauen, wie in Abschnitt 2 unter „Umsetzung“ vorgeschlagen („Ja, so bauen“).
Am selben Abend bestätigt: Zeitdruck schließt Portale nach 10 Sekunden („Ja, 10 Sekunden“), und die Namen und
Titel der Relikt-Erfolge bleiben so („Ja, so lassen“; Abschnitt 2, „Gebaut“).

**Entschieden am 08.12.2026 (nachts):** Wochen-Herausforderung: Du hast alle fünf Empfehlungen C1–C5 angenommen
(„Ja, alle annehmen“; Abschnitt 3, „Bauplan“). Run-Credits höchstens wie die höchste offene Zone; die Woche startet
mit dem Release, auch vor dem Server-Teil; Datumsprüfung am Server einmal je App-Sitzung; Zwischenwerbung nach einem
Tod wie nach einem normalen Run; der Wochen-Skin ist rein kosmetisch.

**Geändert am 09.12.2026:** „bei besonderen durch erfolg freigeschaltete skins, die mit großem aufwand erreicht wurden
sollten bonus besitzen … nach deinem ermässen“. Festgelegt habe ich: Veteran (50 Extraktionen) +10 % HP, Sturmreiter
(TEMPEST) −10 % Abklingzeit, Sturmläufer (8 Minuten im Ion-Sturm) +10 % Tempo, Signalfeuer (der Wochen-Skin, vier
Wochen Stufe 3) +5 % Schaden und +5 % HP. Störsignal (500 Funken) bleibt ohne Bonus, der Erfolg kommt nebenbei.
Keiner ist stärker als Weltenbrecher (+10 % Schaden), alle bleiben weit unter den Kauf-Skins, und wie jeder Skin-Bonus
zählen sie nie in der Daily und nie in der Woche.

## 7. Empfehlung für 2.3 (das Update danach)

Auf deinen Wunsch vom 05.12.2026 festgehalten. Das sind Empfehlungen, noch keine Entscheidungen.

| Nr. | Baustein | Was es ist | Aufwand |
|---|---|---|---|
| 1 | **Duell auf gleichem Run** | Mehrspieler, zeitversetzt: Du schickst einem Freund einen Code, beide spielen denselben Run mit denselben Gegnern, danach steht da, wer weiter kam. | mittel |
| 2 | **Vierter Runner ECHO** | Abschnitt 4: Technikerin mit Geschütztürmen, neue Waffe mit Evolution, eigene Meisterschaft. | mittel |
| 3 | **Sammelbuch-Belohnungen** | Abschnitt 5 (F1): Titel, Rahmen und ein Skin bei 25 / 50 / 75 / 100 %. | klein |
| 4 | **Willkommen zurück** | Abschnitt 5 (F2): kleines Paket nach mehreren Tagen Pause. | klein |
| 5 | **Erinnerungen** | Abschnitt 5 (F3): freiwillig, höchstens eine am Tag. | mittel |

**Zum Duell (Mehrspieler):**

- **Warum dieser Weg:** Ein Run ist schon heute aus einem Startwert exakt wiederholbar (so funktioniert die Daily). Das
  Duell braucht deshalb nur einen kleinen Eintrag auf dem Ranglisten-Server, und niemand muss gleichzeitig online
  sein. Es baut auf der Server-Technik der Wochen-Herausforderung aus 2.2 auf, darum erst in 2.3.
- **Regeln (Vorschlag):** Beide spielen ohne Shop-Boni und ohne Skin-Bonus, wie in der Daily, damit das Duell fair
  ist. Kein Credit-Gewinn für den Sieg, nur eine Bilanz gegen Freunde („3 : 2 gegen NOVA_42“) und Erfolge.
- **Später möglich:** das Geister-Rennen (der Lauf des Gegners als durchscheinendes Schiff neben dir).
- **Nicht empfohlen:** Koop in Echtzeit. Das wäre ein Umbau des Spielkerns über viele Wochen, kann laufende
  Serverkosten bringen, und bei wenigen Spielern findet die Spielersuche oft niemanden.

**Reihenfolge (Vorschlag):** 3 und 4 zuerst (klein), dann 2, dann 1, zuletzt 5.

**Zu entscheiden, wenn 2.2 fertig ist:** ob das Duell ohne Boni gespielt wird, der Preis von ECHO in Credits und ob
ECHO für „Großmeister“ mitzählt.

## 8. Später (nicht in 2.2 oder 2.3)

- Zone 5 mit eigenem Boss und neuen Gegnern (groß; sinnvoll, sobald der Abgrund zeigt, wie weit Spieler kommen).
- Heat 11–20 mit Belohnungen an Meilensteinen.
- Wochen-Ligen Bronze bis Diamant (großer Server-Teil).
- Events mit eigener Währung (Winter, Halloween).
- Spielstand-Sicherung über Play Games (Schutz bei Handy-Wechsel).
- Neue Pass-Themen: Die heutigen wiederholen sich ab Saison 7 (19.04.2027).

## 9. Nicht geprüft

Dieser Plan ist eine Ideensammlung. Ich habe für keinen Baustein gemessen, wie er die Credits je Stunde verändert,
und keine Technik ausprobiert. Die Aufwände sind Schätzungen in drei Stufen, keine Zusagen.
