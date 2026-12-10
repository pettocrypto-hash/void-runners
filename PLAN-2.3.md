# VOID RUNNERS – Plan für 2.3: Der Abgrund, neu gedacht

Stand: 09.12.2026. Angelegt nach deiner Rückmeldung zu 2.2 vom selben Tag: Der Abgrund klingt und sieht aus wie eine
gewöhnliche Zone, er ist immer noch viel zu einfach, und die Credit-Grenze passt nicht. Dazu kommen die Reihenfolge der
Skins und die Frage, ob die Relikte Sinn ergeben. Am selben Abend hast du alle Empfehlungen
angenommen, bis auf die eigene Rangliste: Der verbesserte Abgrund ersetzt einfach den alten (Abschnitt 8).

**Stand 10.12.2026: A, B, C, D und E sind als 2.3.0 (versionCode 20300) seit 16:06 Uhr im Play Store veröffentlicht**
(von dir ohne Handy-Test freigegeben). Was genau gebaut wurde und was die Messung ergab, steht in Abschnitt 10. Offen
ist dein Test auf der echten App (`TESTANLEITUNG-2.3.md`).

## Auf einen Blick

| Teil | Was | Warum | Aufwand |
|---|---|---|---|
| A | Eigene Stimmung: Musik, Klänge, Optik, Anzeige | Heute ist der Abgrund eine dunkellila Zone mit den alten Songs | groß |
| B | Mehr Druck mit jeder Tiefe | Dein Urteil: immer noch viel zu einfach | mittel |
| C | Credits im Abgrund neu | Weder die 600er-Grenze noch mein Vorschlag ohne Grenze gefallen dir | klein |
| D | Relikte werden Pakte im Abgrund | Heute ein Risiko ohne Lohn | mittel |
| E | Skins in fester Ordnung | Heute steht Premium Stufe 5 hinter Battle Pass Stufe 30 | klein |

**Was diesmal anders läuft:** In 2.2 floss der Aufwand fast ganz in Dinge, die man nicht sieht: die Rangliste mit
Server-Prüfung, Messungen, das Fortsetzen nach einem App-Abbruch, Sicherheitsrunden. Diesmal kommt das Sichtbare zuerst.
Du siehst und hörst eine Vorschau, bevor gemessen und abgesichert wird.

**Was bleibt:** Shop- und Skin-Preise, die Daily, die Woche und jeder Spielstand. Server-Änderungen gehen nur mit
deinem OK online.

## A. Eigene Stimmung

**Heute (im Code geprüft):** Der Abgrund spielt die vier Zonen-Songs der Reihe nach, je einen für fünf Tiefen. Eigene
Klänge hat er nicht; eine neue Tiefe zeigt nur die Zeile „Tiefe 7 – die Gegner werden stärker“. Die Arena ist dieselbe,
nur fast schwarz mit lila Gitter. Im Darstellungs-Code gibt es nichts, was nur für den Abgrund gilt.

**Vorschlag:**
- **Musik (mit Suno, von dir am 09.12.2026 erlaubt):** ein eigener Abgrund-Song in drei Stufen (Tiefe 1–10, 11–20, ab
  21), jede dunkler und treibender, dazu ein eigener Wächter-Song. Mit der Tiefe wird die Musik im Spiel dichter
  (der Filter öffnet sich, der Bass wird lauter). Laut meiner Notiz endet dein Suno-Abo am 15.12.; die Songs sollten
  vorher entstehen.
- **Klänge (im Spiel erzeugt, wie alle Effekte):** ein tiefes Grollen bei jeder neuen Tiefe, ein Alarm vor dem Wächter,
  Herzschlag bei wenig HP, ein Sog, wenn es dunkler wird.
- **Optik:**
  - Dunkelheit, die mit der Tiefe näher rückt: ein Lichtkreis um dich.
  - Teilchen, die an dir nach oben vorbeiziehen: Du fällst.
  - Ein eigener Boden mit Rissen und Leere statt des Neon-Gitters, jeder Block in eigener Farbe.
  - Jede neue Tiefe als kurzer Sturz: Beben, großer Schriftzug „TIEFE 11“, kurz Zeitlupe.
  - Ein Auftritt für jeden Wächter: Licht aus, Name, Brüllen.
- **Anzeige:** eine Tiefenleiste am Rand (wie weit bis zum Wächter), eine Menü-Kachel, die sich bewegt, und ein
  Ergebnisbild im Stil des Abgrunds.

**Ablauf:** Zuerst eine Vorschau mit Optik und Klängen, am PC im Browser, mit Bildern oder kurzen Clips an dein Handy und
auf Wunsch als DEV-APK. Fertig gebaut wird erst, wenn sie dir gefällt.

## B. Mehr Druck mit jeder Tiefe

**Heute:** Im Bot-Test vom 09.12.2026 kommt man mit voller Ausrüstung im Mittel bis Tiefe 15, jeder zehnte Run bis
Tiefe 24. Mit halber Ausrüstung kommt man im Mittel bis Tiefe 10–11. Ab Tiefe 5 steigen Leben und Schaden Tiefe für
Tiefe um feste Prozente, ab Tiefe 16 kommt der Ion-Sturm; andere neue Gefahren gibt es nicht.

**Wichtig:** Mehr Gegner gehen kaum. Ab Tiefe 10 sind heute schon 350–440 gleichzeitig unterwegs, die Grenze für ältere
Handys liegt bei 480. Der Druck muss aus Schaden, Tempo, Sicht und neuen Gefahren kommen.

**Vorschlag: Jeder Block bringt eine neue Last, und sie bleibt.**

| Tiefe | Neu dazu |
|---|---|
| 1–5 | wie heute, zum Eingewöhnen |
| 6–10 | Dunkelheit: Der Lichtkreis schrumpft, Gegner kommen aus dem Schwarz |
| 11–15 | der Ion-Sturm (heute erst ab 16) und Elite-Rudel |
| 16–20 | Heilung halbiert, Gegner schneller |
| ab 21 | Risse im Boden, die Schaden machen; alles zusammen |

Dazu:
- Gegner treffen je Tiefe deutlich härter: heute +8 % je Tiefe, Vorschlag etwa +12 %.
- Ab Tiefe 11 dauert eine Tiefe 100 statt 120 Sekunden. Es geht schneller hinab, und lange Runs werden kürzer.
- Ein Wächter, der nach 60 Sekunden noch lebt, wird wütend: schneller, mehr Geschosse.

**Ziel (Vorschlag, mit dem Bot gemessen):** mit voller Ausrüstung im Mittel Tiefe 8–10, jeder zehnte Run bis Tiefe 14,
Tiefe 20 in höchstens 3 % der Runs; mit halber Ausrüstung im Mittel Tiefe 5–6. Titel, Rahmen und der Skin bleiben bei
Tiefe 5, 10, 15, 20 und 25. Sie werden damit seltener; wer sie schon hat, behält sie.

**Server (von dir am 09.12.2026 entschieden: der verbesserte Abgrund ersetzt den alten, keine eigene Rangliste):** Der
schnellere Takt, die neuen Lasten und andere Kill-Zahlen brauchen einen neuen Worker. Die Liste ABGRUND bleibt dieselbe.
Damit 2.2.0 dort nicht weiter mit dem leichteren Abgrund einträgt, nimmt der neue Worker Abgrund-Runs aus 2.2.0 nicht
mehr an; sie bleiben auf dem Gerät, bis der Spieler aktualisiert. Einträge aus 2.2 bleiben stehen, denn die Liste wird
nie pauschal geleert; es sind wenige, weil sie erst seit dem 09.12. läuft. Die beste Tiefe im Menü bleibt ebenfalls.
Deploy nur mit deinem OK.

## C. Credits im Abgrund

**Heute:** Jede Quelle zahlt 70 % von Zone 4, höchstens 600 je Run. Im Bot-Test erreichen 235 von 300 Runs die Grenze,
meist um den ersten Wächter. Danach bringt keine Tiefe mehr Credits.

**Was du gesagt hast:** Die Grenze gefällt dir nicht. Lieber begrenzen, aber gleichmäßig verdienen. Meinen Vorschlag ohne
Grenze (Münzen wie heute, mit 70 % oder 50 %) hast du ebenfalls abgelehnt.

**Neuer Vorschlag: fester Lohn je Tiefe.** Im Abgrund fallen keine Münzen. Stattdessen zahlt jede erreichte Tiefe einen
festen Betrag, jeder Wächter etwas mehr, und die Anzeige zählt mit. Beim Aussteigen bleibt alles, beim Tod 30 % (mit
Tresor 50 %).
- Zum Beispiel 25 je Tiefe und 100 je Wächter: Aussteigen nach Tiefe 5 bringt 225, nach Tiefe 10 450, nach Tiefe 20 900.
  Das sind etwa 21 Credits pro Minute, gleichbleibend, rund ein Fünftel von Zone 4.
- Die Zahlen bestimmst du. Die Pakte aus D können den Lohn je Tiefe erhöhen.

**Andere Wege:** eine eigene Abgrund-Währung für eigene Belohnungen (groß), oder alles bleibt, wie es ist.

## D. Relikte

**Heute:** Fünf Relikte vor dem Run, je ein Nachteil und ein Vorteil:

| Relikt | Nachteil | Vorteil |
|---|---|---|
| Glasherz | halbe HP | +30 % Schaden |
| Eine Waffe | nur die Startwaffe | sie steigt doppelt so schnell |
| Stille | keine Spezialattacke | −20 % Abklingzeit der Waffen |
| Sturmfront | Blitze des Ion-Sturms in jeder Zone | sie treffen auch Gegner |
| Zeitdruck | Portale schließen nach 10 Sekunden | Bosse kommen eine Minute früher |

Freigeschaltet werden sie über Erfolge, die erfahrene Spieler schon haben. Der Lohn ist je Relikt einmal ein Titel und ein
Zeichen in Ergebnis und Rangliste; keine Credits, keine XP, keine Punkte. Nie in Daily, Woche oder Abgrund.

**Ergeben sie Sinn?** Ehrlich gesagt kaum.
1. **Risiko ohne Lohn:** Nach dem Titel gibt es keinen Grund mehr, ein Relikt zu tragen. Wer es schwerer will, nimmt
   Heat, denn Heat zahlt.
2. **Manche sind kein echter Nachteil:** Zeitdruck macht den Run eine Minute kürzer bei gleichem Lohn, also mehr Credits
   je Minute. Glasherz dürfte für gute Spieler eher ein Vorteil sein, weil Bosse schneller fallen. Sturmfront wirkt im
   Ion-Sturm gar nicht.
3. **Keine Entscheidung im Spiel:** Gewählt wird einmal vor dem Run, danach nicht mehr.

**Vorschlag: Relikte werden Pakte im Abgrund.** Nach jedem Wächter bietet der Abgrund neben dem goldenen Portal zwei
Pakte an; du nimmst einen oder keinen. Pakte gelten bis zum Ende des Runs und stapeln sich. Jeder Pakt erhöht den Lohn je
Tiefe (Vorschlag +20 %) und den Druck. So entscheidest du im Lauf, wie viel du wagst, und der Abgrund wird mit jeder Wahl
härter.
- Die fünf Relikte werden die ersten Pakte. Neue kommen dazu, zum Beispiel „Blutdurst“ (heilen nur durch Kills) und
  „Schwerkraft“ (du bist langsamer und triffst härter).
- Vor dem normalen Run bleiben die Relikte, damit die Titel erreichbar bleiben. Zeitdruck und Sturmfront bekommen einen
  echten Nachteil.
- Keine Id ändert sich, kein Relikt wird gelöscht; jeder Spielstand bleibt sicher.
- Der Lohn je Pakt weicht von deiner Entscheidung vom 05.12.2026 ab (Relikte ohne Credit-Bonus); du hast ihn am
  09.12.2026 angenommen (Abschnitt 8).

**Andere Wege:** Relikte vor dem Run mit echtem Lohn (zum Beispiel +50 % Meisterschafts-XP), oder das Feld RELIKT
verschwindet aus dem Menü.

## E. Skins in fester Ordnung

**Heute (im Code nachgestellt):** Zuerst kommen Standard, die Shop-Skins nach Preis, die Pass-Skins, die Erfolge, das
Starterpaket und die Echtgeld-Skins. Am Ende stehen alle Skins mit Bonus, nach Stärke. Im Pass kommen erst die freien
Skins (Stufe 10, 20, 30), dann die Premium-Skins (Stufe 5, 15, 25, 30); darum steht Stufe 5 hinter Stufe 30. Unter den
Bonus-Skins sind Shop, Erfolg und Meisterschaft gemischt.

**Vorschlag:**
- Pass-Skins nach Stufe aufsteigend, frei und Premium zusammen: 5, 10, 15, 20, 25, 30 (bei gleicher Stufe frei zuerst),
  Saison für Saison.
- Im Shop Abschnitte mit Überschrift: Shop · Battle Pass · Erfolge · Meisterschaft · Exklusiv · Mit Bonus. In jedem
  Abschnitt eine feste Ordnung nach Preis, Stufe oder Bedingung.
- Die Skin-Leiste im Menü folgt derselben Ordnung.
- Das ist klein und kann vorab als 2.2.1 kommen, zusammen mit dem doppelten Übersetzungsschlüssel „Großmeister“.

## F. Was aus dem alten 2.3-Plan wird

`PLAN-2.2.md` §7 sah für 2.3 vor: den vierten Runner ECHO, Sammelbuch-Belohnungen, Willkommen zurück, Erinnerungen und das
Duell. Vorschlag: Diese Teile rücken auf 2.4, der Abgrund geht vor.

## 7. Ablauf (Vorschlag)

1. **E** (klein): Skins in Ordnung, als 2.2.1.
2. **A als Vorschau:** Optik und Klänge, die Suno-Songs bis zum 15.12. Du schaust und hörst, dann entscheidest du.
3. **B und D:** Lasten, Pakte, neue Werte; die Bot-Messung prüft die Ziele.
4. **C:** Lohn je Tiefe mit deiner Zahl.
5. **Server:** dieselbe Liste ABGRUND mit neuen Grenzen aus der Messung; Abgrund-Runs aus 2.2.0 nimmt der Worker
   nicht mehr an. Deploy nur mit deinem OK.
6. **Prüfung:** unabhängige Prüfung, DEV-APK für deinen Handy-Test, Release nur mit deinem OK.

## 8. Deine Entscheidungen

**Entschieden am 09.12.2026 (abends):** Du hast alle Empfehlungen angenommen („bin mit allem einverstanden“), bis auf
Nr. 3. Dort gilt deine Vorgabe: keine eigene Rangliste, „das aktuelle einfach nur mit dem verbesserten austauschen“.

| Nr. | Frage | Entscheidung |
|---|---|---|
| 1 | Credits im Abgrund | Fester Lohn je Tiefe, keine Münzen: 25 je Tiefe, 100 je Wächter |
| 2 | Schwierigkeit | Das Ziel aus B: volle Ausrüstung im Mittel Tiefe 8–10, Tiefe 20 in höchstens 3 % |
| 3 | Rangliste | Keine eigene Liste: Der verbesserte Abgrund ersetzt den alten, die Liste ABGRUND bleibt; Abgrund-Runs aus 2.2.0 nimmt der neue Worker nicht mehr an |
| 4 | Relikte | Pakte im Abgrund mit +20 % Lohn je Pakt; vor dem Run bleiben sie |
| 5 | Musik | Drei Abgrund-Stufen und ein Wächter-Song mit Suno, vor dem 15.12. |
| 6 | Skins | Abschnitte mit Überschrift, der Pass nach Stufe; vorab als 2.2.1 |
| 7 | Alter 2.3-Plan | ECHO, Sammelbuch, Willkommen zurück, Erinnerungen und Duell auf 2.4 |

## 9. Nicht geprüft

- Alle Zahlen in B und C sind Vorschläge. Gemessen wird mit dem Bot; wie es sich anfühlt, entscheidest du am Handy.
- Ob Dunkelheit und Risse auf älteren Handys flüssig laufen, zeigt erst die Vorschau.
- Ob dein Suno-Abo verlängert ist, weiß ich nicht.

## 10. Gebaut (Stand 10.12.2026)

Gebaut auf dem Zweig `claude/mystifying-bardeen-8dff58`, am 10.12.2026 nach `feature/v2.0` und `main` übernommen und als
2.3.0 veröffentlicht (Worker, Web-Demo, Play Store).

**E (2.2.1):** Skins in Abschnitten mit Überschrift, der Pass nach Stufe, die Skin-Leiste im Menü in derselben Ordnung.
Du hast am 10.12.2026 entschieden: 2.2.1 erscheint nicht vorab allein, sondern nur als Teil von 2.3.0.

**A:** eigene Musik, Klänge, Optik und Anzeige. Von dir in der Vorschau abgenommen.

**B, so gebaut:**

| Ab Tiefe | Neue Last (bleibt bis zum Ende) |
|---|---|
| 1 | Gegner halten mehr aus und treffen härter als in 2.2, jede Tiefe legt nach (Leben +22 %, Schaden +10 %) |
| 6 | Dunkelheit, Gegner tauchen näher auf |
| 11 | Ion-Sturm, doppelt so viele Elite-Gegner, zu Beginn jeder Tiefe ein Elite-Rudel, eine Tiefe dauert nur noch 100 s |
| 16 | Heilung halbiert, Gegner 15 % schneller |
| 21 | Risse im Boden (1 s Warnung, dann Schaden) |

Ein Wächter gerät nach 60 s in Wut (vorher 90 s) und schlägt dann 45 % härter zu.

**C, so gebaut:** keine Münzen im Abgrund. 25 Credits je überstandener Tiefe, 100 je Wächter, jeder Pakt +20 % auf jeden
weiteren Lohn. Aussteigen nach Wächter 1 / 2 / 4 ohne Pakt: 225 / 450 / 900. Tod behält 30 % (Tresor 50 %). Die Grenze
von 600 gibt es nicht mehr.

**D, so gebaut:** Nach jedem Wächter stehen zwei von sechs Pakten zur Wahl (oder „Kein Pakt“): Glasherz, Stille,
Sturmfront, Zeitdruck, Blutdurst, Schwerkraft. Ein Pakt gilt bis zum Ende des Runs. Die Relikte vor dem Run bleiben.

**Messung (300 Bot-Runs, 10.12.2026):**

| Ausrüstung | Tiefe im Mittel | 9 von 10 Runs enden bis | tiefster Run | dein Ziel |
|---|---|---|---|---|
| voller Shop | 8 | Tiefe 14 | 18 | Mittel 8–10, Tiefe 20 in höchstens 3 % |
| halber Shop | 5 | Tiefe 9 | 12 | Mittel 5–6 |

Tiefe 20 erreichte nur der stärkste Bot in einem von 60 Runs. Pakte machen es nie leichter. Der Lohn liegt bei etwa
einem Siebtel dessen, was Zone 4 je Minute zahlt.

**Was ich ohne dich entschieden habe (10.12.2026, du hast geschlafen):**
- Schon Tiefe 1 ist härter als in 2.2. Nur so kam der halbe Shop auf dein Ziel; ein zäherer erster Wächter allein
  änderte nichts.
- Der Ion-Sturm beginnt bei Tiefe 11 statt 16, zusammen mit den Elite-Rudeln.
- Die Server-Grenzen sind neu gemessen. Ein Run wird erst ab Tiefe 27 oder nach einer Stunde zur Prüfung markiert, damit
  Tiefe 25 (der Skin Tiefenrausch) nie auffällt.
- Ein laufender Abgrund-Run aus 2.2 wird nach dem Update nicht fortgesetzt, sondern wie bei jedem Update abgerechnet.

**Nicht geprüft:** das Spielgefühl am Handy (zu schwer, zu leicht, Lautstärke, Ruckeln beim Wechsel der Tiefe), die Risse
und die Dunkelheit auf einem älteren Handy. Tiefe 25 hat kein Bot mehr erreicht; ob ein Mensch sie schafft, weiß ich nicht.
