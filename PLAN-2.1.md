# Plan 2.1 – Wochen-Herausforderung, Erinnerungen, Meisterschaft, Schwierigkeit

> Stand 04.12.2026, nach dem Release von 2.0.4. **Noch nichts gebaut**, das hier ist nur der Plan. Grundlage ist der
> Code auf `feature/v2.0` (`d93c3a8`), in vier Teilen gelesen und danach von einem zweiten Prüfer Punkt für Punkt
> gegengeprüft. Abschnitt 4 (Schwierigkeit) kam am Nachmittag nach deinem Test aller Zonen dazu. Deine Entscheidungen
> stehen in Abschnitt 8; wo du nichts sagst, gilt die Empfehlung.

## Auf einen Blick

- **Umfang von 2.1 (deine Entscheidung vom 04.12.2026, abends):** 2.1 erscheint mit dem, was gebaut ist: mehr
  Schwierigkeit je Zone mit Heat-Deckel (Punkt 4), die getauschten Farben (5), die Skins (6), Querformat als Standard
  (7) und der erste Teil der Meisterschaft (3: Stufen, Fenster, Abzeichen, Titel, Rahmen). **Ins nächste Update
  (2.2, geplant für die Woche danach) wandern:** die Wochen-Herausforderung (1), die Erinnerungen (2) und der zweite
  Teil der Meisterschaft (Waffen-Abzeichen außerhalb des Fensters, Spur-Stile, Meister-Skins). Grund: das
  Nutzungslimit. Die Abschnitte 1 und 2 bleiben als Plan für 2.2 stehen. Was zum Release von 2.1 noch zu tun ist,
  steht in Abschnitt 7.
- **Drei neue Dinge, mehr Schwierigkeit und eine Korrektur** (deine Wahl vom 04.12.2026):
  1. **Wochen-Herausforderung:** jeden Montag ein fester Run für alle, mit Mutatoren, Belohnungsstufen und eigener
     Wochen-Rangliste.
  2. **Erinnerungen:** freiwillig, nur in der App, höchstens eine am Tag.
  3. **Meisterschaft:** Stufen 1–10 je Runner und je Waffe, nur kosmetische Belohnungen.
  4. **Mehr Schwierigkeit je Zone, Heat-Deckel je Zone** (Abschnitt 4): Ab Zone 2 ist jede Zone etwas schwerer als die
     davor (Gegner +10 / 20 / 30 %, Schaden +5 / 10 / 15 %). Jede Zone trägt nur so viel Heat: 3 / 5 / 7 / 10. Spätere
     Zonen zahlen wieder ×1,5 / 2,2 / 3,0. So gebaut nach deinem Handy-Test vom 04.12.2026 (17:00 Uhr); die erste
     Fassung (+20 / 40 / 60 %, weniger Credits in späteren Zonen) war dir zu schwer und machte Zone 1 zur Farm.
     Dazu deine Entscheidung „A und B“ vom selben Abend: Heat zahlt nur noch +10 % Credits je Stufe, und Tagesbonus,
     Daily und Missionen zahlen mit dem Faktor der höchsten offenen Zone.
  5. **NOVA und KRAIT tauschen die Farben:** Jeder Runner trägt die Farbe seiner Startwaffe (dein Befund und deine
     Korrektur vom 04.12.2026, Abschnitt 5).
  6. **Skins: neue Preise, fünf mit Bonus, feste Reihenfolge** (deine Vorgaben vom 04.12.2026 abends, Abschnitt 4): Die
     Skins für Credits kosten 5.000 bis 35.000. Prismenbruch, Hologramm und Weltenbrecher geben +10 % Schaden, Neon-Geist
     und Sonnensturm +20 % Schaden und +20 % HP. Neon-Geist kostet 9,99 € wie Sonnensturm. Shop und Menü zeigen die Skins
     geordnet, die mit Bonus ganz am Ende.
  7. **Querformat ist der Standard,** Hochformat die Option (dein Wunsch vom 04.12.2026 abends, Abschnitt 4). Gebaut;
     auch Bestandsspieler wechseln einmal ins Querformat (deine Entscheidung 15 vom selben Abend).
- **Wichtige Befunde:**
  - Heute steigen die Zonen nach Zone 2 **kaum noch:** Zone 4 trifft nur 25 % härter als Zone 1, und TEMPEST hält nur
    3 % mehr aus als VOID-HERZ. Die Credits verdreifachen sich dagegen bis Zone 4.
  - Das Spiel hat **keine Serie, die reißen kann.** Der 7-Tage-Login zählt einfach weiter, verpasste Tage setzen nichts
    zurück; das Login-Fenster sagt das sogar. Erinnerungen sagen darum nur, was stimmt: Tagesbonus wartet, Mining-Bot
    voll, neue Woche.
  - Für Runner und Waffen speichert das Spiel **keine Vorgeschichte.** Die Meisterschaft startet darum fast bei null;
    alte Spielstände bekommen nur einen kleinen Startwert aus dem Sammelbuch.
  - Die Wochen-Rangliste braucht **einen Server-Deploy** (Migration und Worker, nur mit deinem OK). `MIN_VERSION`
    bleibt 2.0.1: Ältere Versionen spielen Daily und Allzeit-Rangliste weiter wie bisher.
  - Woche und Meisterschaft teilen sich **einen Profil-Schritt (Version 3 → 4).**
  - Neu ist ein **kostenloses Plugin** (Capacitor Local Notifications). Kein neuer Dienst, keine Kosten.
- **Version:** 2.1.0 (versionCode 20100).

## 1. Wochen-Herausforderung

### Für Spieler
- Jeden **Montag um 00:00 UTC** (in Deutschland 01:00 Uhr, im Sommer 02:00 Uhr) beginnt eine neue Woche: fester Runner,
  feste Zone und ein bis zwei **Mutatoren.** Alle spielen dieselbe Welt, wie in der Daily.
- **Versuche unbegrenzt,** der beste zählt. Ein Limit ließe sich mit NEUSTART umgehen, und der Server kann es nicht prüfen.
- Der Run ist **fair wie die Daily:** Heat 0, keine Shop-Upgrades, Attacken auf Stufe 1, keine Wiederbelebung und im
  Run keine Werbung. CREDITS VERDOPPELN nach dem Run gibt es wie in der Daily, aber nur für die Credits aus dem Run,
  nicht für die Stufen-Belohnung. Gegner und Bosse folgen den neuen Regeln von 2.1 (Abschnitt 4). Nur die Daily bleibt,
  wie sie ist, weil dort noch 2.0.1–2.0.4 mitspielen.
- **Belohnung in drei Stufen,** einmal pro Woche und aufbauend: Wer gleich Stufe 3 schafft, bekommt 1 und 2 mit.
  Eine zurückgedrehte Uhr zahlt nichts doppelt.

  | Stufe | Ziel | Credits | Pass-XP |
  |---|---|---|---|
  | 1 | einen Run von mindestens 60 s beenden | 100 | 100 |
  | 2 | 4:00 überleben oder ab dem 3. Portal extrahieren | 150 | 150 |
  | 3 | den Zonen-Boss besiegen | 250 | 250 |

  - Höchstens 500 Credits pro Woche. Das sind etwa 7 % von dem, was Login, Missionen, Daily und Pass einem regelmäßigen
    Spieler zusammen bringen (≈ 1.085 am Tag laut `src/config.js`). Mit dem Mining-Bot und den Credits aus den Runs ist
    der Anteil noch kleiner. Die Beträge sind ein Vorschlag und werden mit Bots gemessen.
  - Dazu **ein neuer Erfolg mit Skin,** zum Beispiel „Stufe 3 in vier Wochen“.
  - Mutatoren mit mehr Gegnern lassen weniger Credits fallen, damit die Woche die Kürzungen von 2.0.4 und 2.1 nicht aushebelt.
- **Wo:** ein Tab **WOCHE** im DAILY-Fenster, denn die Leiste im Menü hat schon sechs Kacheln. Der Punkt auf der
  DAILY-Kachel leuchtet auch, solange die Woche ungespielt ist. RANGLISTE bekommt einen dritten Tab WOCHE, das Ergebnis
  nach dem Run eine Karte mit der erreichten Stufe.

### Mutatoren
Ein Mutator ändert nur Zahlen im Run; der Zufall kommt weiter nur aus dem Seed. Fast alle lassen sich schon vor dem Bau
mit einem Konfig-Patch für die Bots messen (`tools/balance/`).

| Mutator | Was er tut | Aufwand | Server-Grenzen |
|---|---|---|---|
| EINZELKÄMPFER | nur ein Waffenplatz | klein | unverändert |
| ELITE-JAGD | dreimal so viele Elite-Gegner | klein | messen |
| TURBO-HORDE | Gegner und ihre Geschosse 20 % schneller | klein | unverändert |
| GLASKANONE | +75 % Schaden, −40 % HP | klein | messen |
| LEIHWAFFE | Start mit der Railgun | klein | messen |
| IONENSTURM ÜBERALL | die Blitze aus Zone 4 in jeder Zone | mittel | messen |
| OHNE HEILUNG | keine Heilung aus Drops, Karten, Boss und Regeneration | mittel | unverändert |
| DOPPELTE HORDE | 1,6- bis 2-mal so viele Gegner | mittel | braucht eigene Grenzen |
| BOSS-ANSTURM | Bosse früher und öfter | groß | Prüfung der Boss-Zeiten schlägt an |

- **Empfehlung für die ersten vier Wochen:** EINZELKÄMPFER, ELITE-JAGD, TURBO-HORDE, GLASKANONE. Alle sind klein, fair und
  ohne Mehrlast fürs Handy.
- Später LEIHWAFFE und IONENSTURM ÜBERALL. DOPPELTE HORDE erst mit eigenen Server-Grenzen und einem Leistungstest: Bis zu
  480 Gegner gleichzeitig wären 1,4-mal die schwerste bisher gemessene Szene. BOSS-ANSTURM zuletzt.
- **Wochenplan** als Tabelle in `src/config.js` (`weekly.rotations`, gebaut wie `daily.zoneRotations`):
  - Jede Zeile nennt Montag, Runner, Zone und Mutatoren. Runner und Zone sind bewusst gewählt, zum Beispiel kein KRAIT
    mit nur einer Waffe: Die Schockwelle tötet zu langsam.
  - Zeilen werden nur angehängt und nie geändert; eine Änderung heißt neue Mutator-Id.
  - Jedes Release plant mehrere Wochen im Voraus.

### Technik
- **Spiel:** ein neuer Run-Typ `weekly` neben `daily`, beide mit derselben Fair-Regel. Die Daily selbst bleibt
  unverändert, denn sie ist an den Server gekoppelt. Die Mutatoren landen als reine Zahlen in `world.rules` und
  überstehen so auch die Run-Wiederherstellung.
- **Meta:** ein neues Modul für Woche, Plan und Belohnung (Muster: `src/meta/daily.js`) und ein Profil-Block `weekly`
  mit Bestwerten, erreichter Stufe und den letzten acht Wochen.
- **Server** (`src/meta/ranking.js`, `backend/src/worker.js`, neue Migration `0003`):
  - Ein Brett `weekly-<Montag>`. Wochen-Runs zählen nur dort, nicht in der Allzeit-Rangliste.
  - Geprüft wird: Heat 0; Runner, Zone und Mutatoren passen zum Wochenplan; die Mindestversion des Plan-Abschnitts;
    eigene Grenzen je Mutator, mit Bots gemessen.
  - Der Server bedient die letzte, die aktuelle und die nächste Woche.
  - Die Migration `0003` fügt `scores.challenge` hinzu. Damit kann die Moderation einen markierten Wochen-Run dem
    richtigen Brett zuordnen.
  - **`MIN_VERSION` bleibt 2.0.1,** solange 2.1 keinen versionsgekoppelten Wert ändert: `daily.*`, `dailyBossHpMul` und
    die neuen Daily-Werte je Zone (Abschnitt 4), Boss- und Portalzeiten, `heat.max` und `heat.spawnRate`, die
    Punkteformel. Ein Test hält fest, dass die Daily genau wie in 2.0.4 läuft.
  - **Reihenfolge:** Migration → Worker → App und Web-Demo. Ein 2.1-Spiel an einem alten Worker trüge Wochen-Runs in die
    Allzeit-Liste ein. Die erste Woche beginnt an einem Montag, an dem beides live ist.
  - **Gratis-Kontingent:** Ein Wochen-Run schreibt nicht mehr als ein Daily-Run und ersetzt einen normalen Run. Mehr
    kosten nur die Aufrufe des WOCHE-Tabs (eine Liste und ein Rang je Aufruf).

## 2. Erinnerungen

### Für Spieler
- **Freiwillig und nur in der App.** Die Web-Demo bekommt keine.
- **Höchstens eine am Tag,** geplant für morgen und in drei Tagen, danach Ruhe bis zum nächsten Öffnen. Nie zwischen
  21 und 9 Uhr. Die Uhrzeit ist wählbar: 12, 18 oder 20 Uhr, Standard 18 Uhr.
- **Nur was zu diesem Zeitpunkt stimmt,** in dieser Rangfolge:
  1. „Neue Wochen-Herausforderung“ – „Eine neue Woche, ein neues Ziel.“
  2. „Dein Tagesbonus wartet“ – „Tag {n}: {Belohnung} – hol ihn dir ab.“ Tag 7 hat einen eigenen Text.
  3. „Dein Mining-Bot ist voll.“
  - Stimmt nichts davon, kommt nichts. Kein Druck, keine „letzte Chance“, keine Angebote, keine Preise.
- **Wann das Spiel fragt:**
  - Nie am ersten Tag.
  - An Login-Tag 2–4 erscheint nach dem Abholen des Tagesbonus ein Knopf **„Morgen erinnern?“.** Erst nach diesem
    Tippen fragt Android 13+ nach der Erlaubnis. Android zeigt diese Frage höchstens zweimal, darum nie ungefragt.
  - Jederzeit in den Einstellungen, Gruppe „Erinnerungen“ (nur in der App).
  - Wer ablehnt, bei dem bleibt alles aus. Die Einstellungen zeigen dann einen Weg zu den Android-Einstellungen.
- Ein Tippen auf die Erinnerung öffnet beim nächsten Menü das passende Fenster, nie mitten im Run und nie am ersten Tag.

### Technik
- **Plugin:** `@capacitor/local-notifications` in der 8er-Version (passend zu Capacitor 8), wie die anderen Plugins genau
  angeheftet. Kostenlos, ohne Server.
- **Planer** `src/meta/reminders.js`: rein und in Node testbar. Aus Profil, Uhrzeit und Einstellungen werden 0–2
  Erinnerungen.
- **Anbindung** `src/native/reminders-local.js`:
  - Neu geplant wird beim Start, nach jedem Run und beim Verlassen der App.
  - Beim Zurückkehren werden angezeigte Erinnerungen gelöscht.
  - Vor jedem Planen prüft sie die Erlaubnis; eine auf ein neues Handy übertragene Sicherung hat sie vielleicht nicht.
- **Nur ungenaue Wecker,** kein `SCHEDULE_EXACT_ALARM`: Das schont den Akku und braucht keine Sonder-Erlaubnis. Trägt das
  Plugin die Erlaubnis doch ein, wird sie im Manifest entfernt.
- **Symbol:** ein einfarbiges Benachrichtigungs-Symbol `ic_stat_vr`, erzeugt aus dem Emblem (`tools/make-icons.mjs`);
  Kanal „Erinnerungen“.
- **Testhilfe:** Im Debug-Overlay gibt es einen Knopf „Erinnerung in 1 Minute“.
- **Vor dem Bau zu prüfen:** Das steht im Plugin-Code, der erst nach der Installation da ist. Plant es nach einem
  Neustart des Handys neu, und kommt ein Tippen an, wenn die App geschlossen war?

### Play Console und Datenschutz
- Die Datensicherheit bleibt gleich: Nichts verlässt das Gerät, es gibt keinen Push-Dienst.
- Empfohlen: ein Satz in `datenschutz.html` und `privacy.html` (samt „Stand“) und eine Zeile „Neu“ im Store-Text.

## 3. Meisterschaft

### Für Spieler
- **Stufen 1–10** für jeden der 3 Runner und jede der 6 Waffen. **Nur Kosmetik,** keine Wirkung im Spiel. Für Kernboost
  zählen sie nie (`ARCHITECTURE.md` §29 C); ein neuer Test erzwingt das.
- **Runner-XP pro Run** nach der Formel des Passes:
  - 8 je Minute, 0,015 je Kill, 25 fürs Extrahieren, 15 je Mini-Boss, 40 für den Zonen-Boss.
  - Ein typischer Run bringt ≈ 120 XP (geschätzt).
  - Daily und Woche zählen. Werbung, Booster und Käufe geben keine XP.
- **Waffen-XP:** Jede Waffe, die man am Ende des Runs hält, bekommt Run-XP × (Stufe im Run, +1 wenn entwickelt) ÷ 6. Eine
  entwickelte Waffe auf Stufe 5 bekommt also alles. Am Spiel selbst muss sich dafür nichts ändern.
- **Kurve** (XP gesamt für Stufe 1–10): 100 · 400 · 900 · 1.700 · 3.000 · 4.800 · 7.200 · 10.200 · 13.800 · 18.000.
  Ein Runner erreicht die Stufen also nach 1 / 4 / 8 / 15 / 25 / 40 / 60 / 85 / 115 / 150 Runs:

  | Tempo | ein Runner auf 10 | alle drei auf 10 |
  |---|---|---|
  | 4 Runs und die Daily am Tag | ≈ 35 Tage | ≈ 90 Tage |
  | 3 Runs am Tag | ≈ 50 Tage | ≈ 150 Tage |
  | 1 Run am Tag | ≈ 150 Tage | ≈ 15 Monate |

  Die Daily wechselt jeden Tag den Runner, ein bestimmter Runner bekommt sie also nur jeden dritten Tag. Alle sechs
  Waffen auf 10 brauchen geschätzt ≈ 350 Runs, mindestens 225 (vier Waffenplätze, in jedem Run vier entwickelte
  Waffen). Vor dem Release wird mit `tools/balance/career.mjs` nachgemessen.
- **Belohnungen je Runner:**

  | Stufe | Belohnung |
  |---|---|
  | 1 | Abzeichen „MEISTER I“ auf der Runner-Karte, Titel „{Runner}-Rekrut“ |
  | 2 / 5 / 8 | Kartenrahmen Bronze / Silber / Gold |
  | 3 | Spur-Stil A: VEX Puls, NOVA Prisma, KRAIT Flamme |
  | 4 / 6 / 9 | Titel Pilot / Veteran / Elite |
  | 7 | Spur-Stil B: VEX Blitz, NOVA Glitch; KRAIT bekommt einen Titel |
  | 10 | Meister-Skin (Aura und Funken), Titel „Legende“, animierter Rahmen |

  - **Waffen:** ein Zeichen I–X am Waffensymbol (Karten, Ergebnis, Sammelbuch, Arsenal); Titel „{Waffe}-Profi“ auf
    Stufe 5, „{Waffe}-Meister“ mit goldenem Rahmen auf Stufe 10.
  - **Übergreifend:** Alle Runner oder alle Waffen auf 5 bringen je einen Titel, alles auf 10 einen Skin und den Titel
    „Großmeister“.
  - Spur-Stile sind wählbar und legen sich über die Spur des Skins. Sie kosten so viel wie die heutigen Effekt-Skins.
  - Rahmen und Titel gibt es nur im Menü, im Run kosten sie nichts. Der animierte Rahmen ruht im Akku-Leerlauf.
- **Wo:** Abzeichen und Balken auf der Runner-Karte (Tippen öffnet die Meisterschaft), eine Zeile MEISTERSCHAFT im
  Ergebnis und ein neues Fenster mit den Tabs RUNNER und WAFFEN. Eine siebte Kachel gibt es nicht.

### Technik
- Profil-Block `mastery: { runners: {…}, weapons: {…} }` mit roher XP. Die Stufen ergeben sich aus einer festen Tabelle:
  Stufen werden nur angehängt und Schwellen nie erhöht, damit niemand eine Stufe verliert.
- **Startwert für alte Spielstände:** Waffen aus dem Sammelbuch 100 XP, entwickelte 400 XP, eigene Runner 100 XP. Mehr
  wäre erfunden, denn das Spiel speichert keine Run-Geschichte je Runner oder Waffe.
- Gebucht wird einmal pro Run in `applyRunResult` (`src/meta/progression.js`), direkt nach dem Sammelbuch.
- **Titel in der Online-Rangliste erst mit 2.2.** Dafür bräuchte es Server-Arbeit, eine Liste erlaubter Titel und einen
  Satz in der Datenschutzerklärung.

### Stand (04.12.2026, abends): die Anzeige ist gebaut
- **Fenster MEISTERSCHAFT** mit den Reitern RUNNER und WAFFEN: je Karte Stufe („MEISTER IV“), Titel, XP-Balken und die
  Leiter der zehn Stufen mit ihren Belohnungen; darunter die drei Gesamt-Ziele (Staffelführer, Waffenmeister,
  Großmeister). Geöffnet wird es über das Abzeichen auf der Runner-Karte im Menü.
- **Menü:** Abzeichen mit Stufe und dünnem Balken neben dem Runner-Namen (ab Stufe 1), dazu der Kartenrahmen in Bronze,
  Silber, Gold oder der animierte Meister-Rahmen.
- **Ergebnis:** Zeile MEISTERSCHAFT nach der Pass-Zeile mit Runner, +XP, Stufe und den Waffen, die XP bekommen haben.
- **Ehrliche Leiter:** Sie nennt nur, was diese Version wirklich gibt (Abzeichen, Titel, Rahmen, Gesamt-Titel).
- **Sichtbar ab Stufe 1:** Abzeichen und Fenster gibt es erst, wenn ein Runner Stufe 1 hat (100 XP, etwa ein bis drei
  Runs). Vorher zeigt nur das Ergebnis die Zeile MEISTERSCHAFT. Das bleibt so (Entscheidung 16 in Abschnitt 8).
- **Gebaut (Teil 2, Version 2.1.4):** das Waffen-Zeichen I–X am Waffensymbol auf Karten, im Ergebnis, im
  Sammelbuch und im Arsenal, auf Stufe 10 mit goldenem Rahmen (`ARCHITECTURE.md` §35).
- **Gebaut (Teil 2, Version 2.1.4):** Spur-Stile. VEX bekommt Puls (Stufe 3) und Blitz (7), NOVA Prisma (3)
  und Glitch (7), KRAIT Flamme (3). Gewählt wird im Meisterschafts-Fenster, getragen über jedem Skin.
- **Gebaut (Teil 2, Version 2.1.4):** Meister-Skins mit Aura und Funken. Stufe 10 gibt VEX „Plasmakern“,
  NOVA „Sternenfeuer“, KRAIT „Giftzahn“; alles auf 10 gibt „Großmeister“. Nicht käuflich, zählen nicht für
  „Garderobe“. Entscheidung des Nutzers vom 05.12.2026: Jeder gibt getragen einen eigenen Bonus (nie in der Daily),
  zusätzlich zu allem aus dem Shop – Plasmakern −10 % Abklingzeit, Sternenfeuer +15 % Fläche, Giftzahn +10 %
  Krit-Chance, Großmeister +15 % Schaden, +15 % HP und +10 % Tempo.
- Auf Englisch vollständig. Technik und Tests: `ARCHITECTURE.md` §31, `tests/mastery-view.test.mjs`.

## 4. Schwierigkeit: jede Zone deutlich schwerer, weniger Credits

### Dein Befund (04.12.2026, Test aller Zonen)
- Es ist noch viel zu einfach, und Credits kommen zu leicht. Ab Zone 2 soll jede Zone deutlich schwerer sein als die
  davor, bei den normalen Gegnern wie bei den Bossen, und das soll sich von Zone zu Zone steigern. Dein Vorschlag vom
  Mittag, den du nach dem ersten Handy-Test zurückgezogen hattest, kommt damit in 2.1.
- Die Zahlen geben dir recht. So ist es heute (`src/config.js`, `zones`; ohne Heat, Zone 1 = 1):

  | Zone | Gegner halten aus | Gegner treffen | Zonen-Boss hält aus | Credits |
  |---|---|---|---|---|
  | 1 NEON-DISTRIKT | 1,0 | 1,0 | OVERSEER 26.000 | ×1,0 |
  | 2 SYNTH-WÜSTE | 1,4 | 1,1 | SANDWURM 48.600 | ×1,5 |
  | 3 VOID-KERN | 2,0 | 1,2 | VOID-HERZ 52.900 | ×2,2 |
  | 4 ION-STURM | 2,6 | 1,25 | TEMPEST 54.300 | ×3,0 |

  - Der Schaden steigt kaum: In Zone 4 treffen die Gegner nur 25 % härter als in Zone 1, von Zone 3 auf 4 sind es 4 %.
    Die Bosse treffen mit demselben Zonenwert.
  - Nach SANDWURM treten die Bosse fast auf der Stelle: VOID-HERZ hält 9 % mehr aus als SANDWURM, TEMPEST 3 % mehr als
    VOID-HERZ.
  - In späteren Zonen levelt man schneller (XP ×1,3 / 1,7 / 2,3). Das gleicht die zähere Horde bewusst zum großen Teil
    aus.
  - Die Credits steigen dagegen kräftig: Zone 4 zahlt das Dreifache von Zone 1, mit Heat 10 das 10,5-Fache. Im Bot-Test
    für 2.0.4 hatten 65 % der Profis den ganzen Shop schon an Tag 10 bezahlt; geplant war Tag 18–20
    (`PLAN-SCHWIERIGKEIT.md`, Abschnitt 3).

### Dein Vorschlag (vom 04.12.2026 mittags, jetzt für 2.1)
- **Zone 1 bleibt, wie sie ist,** OVERSEER auch.
- **Normale Gegner und Mini-Bosse** halten in Zone 2 / 3 / 4 je 20 / 40 / 60 % mehr aus als heute. Der Zuschlag wächst
  also von Zone zu Zone.
- **Zonen-Bosse** halten 55 / 75 / 95 % mehr aus als in 2.0.3: die +35 % von 2.0.4 plus dieselben Zonenschritte.
  Gegenüber heute sind das +15 / 29 / 45 %, und jeder Boss hält mehr aus als der davor.
- **XP je Zone bleibt wie heute.** Sonst glich schnelleres Leveln die zähere Horde wieder aus.
- Gebaut als eine Regel mit einem Wert („+20 % je Zone“) in `src/config.js`, damit sie sich später mit einer Zahl
  nachstellen lässt.

### Dazu von mir (Empfehlung, du entscheidest)
- **Schaden:** Die Gegner treffen in Zone 4 nur 25 % härter als in Zone 1. Derselbe Schritt auch für den Schaden
  (+20 / 40 / 60 %) machte jede Zone auch gefährlicher, nicht nur zäher. Die Bosse treffen mit demselben Wert.
- **Credits:** Spätere Zonen zahlen weniger als heute, und jede Heat-Stufe bringt +15 % statt +25 %. Mit Heat 10 zahlt
  Zone 4 dann das 5-Fache von Zone 1 statt des 10,5-Fachen. Weil man in zäheren Zonen weniger tötet, sinkt das
  Einkommen dort noch etwas mehr.

  | Zone | Gegner und Mini-Bosse halten aus | Zonen-Boss hält aus | Gegner treffen (Zusatz) | Credits (Zusatz) |
  |---|---|---|---|---|
  | 1 NEON-DISTRIKT | 1,0 (wie heute) | OVERSEER 26.000 (wie heute) | 1,0 | ×1,0 |
  | 2 SYNTH-WÜSTE | 1,68 (heute 1,4) | SANDWURM 55.800 (48.600) | 1,32 (1,1) | ×1,3 (×1,5) |
  | 3 VOID-KERN | 2,8 (2,0) | VOID-HERZ 68.500 (52.900) | 1,68 (1,2) | ×1,6 (×2,2) |
  | 4 ION-STURM | 4,16 (2,6) | TEMPEST 78.600 (54.300) | 2,0 (1,25) | ×2,0 (×3,0) |

- Die Blitze im ION-STURM hängen am Zonen-Schaden und treffen mit. Die Spezialattacken wachsen wie bisher mit Gegnern
  und Bossen; schwerer wird es also über die Waffen.
- **Risiko:** Zähere Gegner stapeln sich, und weniger Credits bremsen zusätzlich. Mittlere Spieler gewinnen den ersten
  Boss-Versuch schon heute im Bot-Test nur in 26 % der Fälle. Darum wird zuerst gemessen.

### Ziele für die Messung
- **Verglichen werden:** heute, dein Vorschlag, dein Vorschlag mit Schaden, und beides mit den Credit-Kürzungen.
- **Bosse:** Jeder Boss braucht im Schnitt mehr Versuche als der davor. Den ersten Versuch gegen SANDWURM, VOID-HERZ
  und TEMPEST gewinnt der Profi-Bot höchstens etwa jedes zweite Mal (heute 79 %).
- **Zonen:** Mit demselben Build überlebt man in jeder Zone deutlich kürzer als in der davor.
- **Credits:** Der Profi hat den ganzen Shop frühestens an Tag 18–20, der mittlere Spieler deutlich später.
- **Keine Wand:** Der mittlere Spieler schafft alle vier Bosse innerhalb von 20 Spieltagen mit 4 Runs am Tag.
- Bots weichen perfekt aus, ein Mensch weicht um etwa den Faktor 2 ab. Darum entscheidet am Ende dein Handy-Test.

### Was bleibt
- **Die Daily bleibt, wie sie ist,** mit den heutigen Gegnern, Bossen und Credits (eigene Daily-Werte je Zone, gebaut
  wie `dailyBossHpMul`). Dort spielen noch 2.0.1–2.0.4 mit; so bleibt `MIN_VERSION` 2.0.1. Die Woche spielt mit den
  neuen Werten.
- **Nichts geht verloren:** Credits, Upgrades und Skins bleiben. Keine Id, keine Liste und kein Preis ändert sich, auch
  nicht bei den Credit-Paketen.
- **Rangliste:** Die Punkte hängen nicht an der Zone (`CONFIG.daily.score`: je Kill 2, je Sekunde 15, Zonen-Boss
  5.000 …). Härtere Zonen bringen eher weniger Punkte, die Grenzen der Rangliste müssen also nicht steigen;
  `tests/ranking.test.mjs` misst nach. Bis alle aktualisiert haben, sind Spieler mit 2.0.x in der Allzeit-Rangliste im
  Vorteil, und alte Rekorde stammen aus den leichteren Regeln (Entscheidung 9).

### Technik
- Fast nur Werte in `src/config.js`: die Regel „+20 % je Zone“ für `hpMul`, `miniHpMul`, `bossHpMul` (auf Wunsch
  auch `damageMul`) der Zonen 2–4, dazu `creditMul` und `heat.credits`. Neu im Code ist nur die Daily-Ausnahme in
  `src/game/world.js`, wie heute schon für die Boss-HP.
- Tests: Jede Zone ist um den vereinbarten Faktor schwerer als die davor, auch ihr Boss; die Daily bleibt Feld für Feld
  wie in 2.0.4. Tests mit heutigen Messwerten bekommen die neuen Ziele, etwa die Boss-Dauer in `tests/sim.test.mjs`.
- Gemessen wird mit `tools/balance/` (`boss-rate.mjs`, `career.mjs`, `first-run.mjs`) wie bei 2.0.4.
- Die Meisterschaft (Abschnitt 3) bringt bei weniger Kills etwas weniger XP; ihr Tempo wird danach neu gerechnet.

### Wann
- Mit 2.1, wie du es vorgeschlagen hast. Zuerst kommt eine DEV-APK nur mit den neuen Werten, damit du am Handy
  entscheiden kannst, bevor der Rest fertig ist.
- Möglich wäre auch ein kleines 2.0.5 vorab, in wenigen Tagen. Bis 2.1 sammeln die Spieler sonst weiter leicht Credits,
  und die bleiben ihnen (Entscheidung 10).

### Nach deinem Handy-Test (04.12.2026, 17:00): neue Zonen-Logik, gebaut
- **Dein Urteil zur ersten DEV-APK** (Schritt +20 / 40 / 60 %, Credits ×1,3 / 1,6 / 2,0): zu schwer. Zone 1 ließ sich
  als Credit-Farm spielen, und Heat ließ sich schon in Zone 1 voll machen.
- **Entschieden (17:10 Uhr) und gebaut,** nichts davon committet:
  - **Heat-Deckel je Zone: 3 / 5 / 7 / 10.** Ein Run spielt höchstens mit dem Deckel seiner Zone, und eine Extraktion
    hebt Heat nur bis dorthin. Mehr Heat, und damit mehr Credits, gibt es erst in der nächsten Zone. Liegt dein Heat
    über dem Deckel, bleibt es stehen; kein Spielstand verliert etwas.
  - **Spätere Zonen zahlen wieder mehr:** ×1,5 / 2,2 / 3,0 wie in 2.0.4. Jede Heat-Stufe bringt weiter +15 % statt
    +25 %.
  - **Kleinerer Schritt:** Gegner und Mini-Bosse +10 / 20 / 30 %, Schaden +5 / 10 / 15 %.

  | Zone | Heat bis | Gegner halten aus | Gegner treffen | Zonen-Boss hält aus | Credits (mit Heat am Deckel) |
  |---|---|---|---|---|---|
  | 1 NEON-DISTRIKT | 3 | 1,0 | 1,0 | OVERSEER 26.000 | ×1,0 (×1,45) |
  | 2 SYNTH-WÜSTE | 5 | 1,54 | 1,16 | SANDWURM 52.200 | ×1,5 (×2,6) |
  | 3 VOID-KERN | 7 | 2,4 | 1,32 | VOID-HERZ 60.700 | ×2,2 (×4,5) |
  | 4 ION-STURM | 10 | 3,38 | 1,44 | TEMPEST 66.500 | ×3,0 (×7,5) |

- **Anzeige:** Die Zonen-Kacheln zeigen „bis 3 / 5 / 7 / 10“, der Heat-Chip das Heat des nächsten Runs („HEAT 3 · statt
  8“, „HEAT 3 · Limit“). Portal und Ergebnis sagen, wenn der Deckel bremst.
- **Gemessen** mit `tools/balance/zone-pay.mjs`: behaltene Credits pro Minute Spielzeit, jeweils beim besten Heat der
  Zone und mit der besseren Spielweise (am 3. Portal extrahieren oder für den Boss bleiben).

  | Ausbau, Spieler | Zone 1 | Zone 2 | Zone 3 | Zone 4 |
  |---|---|---|---|---|
  | ohne, Profi | 96 | 28 | 34 | 34 |
  | mittel, Profi | 196 | 228 | 263 | 207 |
  | mittel, nur Zufallskarten | 133 | 167 | 234 | 195 |
  | stark, Profi | 270 | 488 | 714 | 686 |
  | stark, halb Zufallskarten | 250 | 470 | 586 | 669 |
  | voll, Profi | 353 | 673 | 1.139 | 1.227 |

  - Ab mittlerem Ausbau ist Zone 1 die schlechteste Farm. Ohne Ausbau zahlt sie am meisten, so soll es sein.
  - Zone 4 lohnt sich erst mit starkem Ausbau und ihrem höheren Heat. Mit mittlerem Ausbau zahlt Zone 3 besser.
  - Bei hoher Heat verdient mehr, wer am 3. Portal extrahiert, als wer für den Boss bleibt.
- **Balance-Schranke** in `tests/sim.test.mjs` (mittlerer Ausbau, Heat 0, ohne Spezialattacken): Sie steht auf den neuen
  Messwerten. Für diesen Spieler ist ab Zone 3 gewollt mehr Widerstand da; den Boss besiegt er in Zone 2 / 3 / 4 in
  62 / 36 / 12 % der Kämpfe (2.0.4: 73 / 61 / 39 %). Mit Attacken sind es beim Profi 6 / 7 / 3 von 8. Nach deinem Urteil
  am Handy werden die Schranken neu gesetzt.
- **Zwei Hinweise:**
  - Geräte mit 2.0.4 können weiter Runs aus Zone 1 mit Heat 10 auf die Allzeit-Rangliste schicken, bis `MIN_VERSION`
    steigt. Das ist beim Release deine Entscheidung (Entscheidung 9).
  - Eine Heat-Mission, die vor dem Update gezogen wurde, kann einen Tag lang unerfüllbar sein. Der Tausch geht.

### Run-Verdienst gegen Belohnungen (deine Frage vom 04.12.2026)
- **Deine Frage:** Passt das Verhältnis zwischen den Credits aus dem Schlachtfeld und denen aus Belohnungen (Erfolge,
  Daily, Missionen …)? Dein Verdacht: Der Run zahlt zu viel.
- **Gemessen** mit `tools/balance/income-mix.mjs`: neue Profile spielen 30 Tage lang 4 Runs am Tag, mit echtem Spiel-
  und Meta-Code. Sie spielen in der höchsten offenen Zone, extrahieren meist am 3. Portal und kaufen immer das billigste
  Upgrade. Tägliche Belohnungen sind Tagesbonus, Mining (einmal am Tag abgeholt), Daily, Missionen und Gratis-Pass.
  Nicht dabei: „Credits verdoppeln“, die Wochen-Herausforderung (höchstens 500 pro Woche) und der Premium-Pass.
- **Vor deiner Entscheidung** (Heat +15 % je Stufe, feste Belohnungen), Credits pro Tag aus Runs : aus täglichen
  Belohnungen:

  | Spieltage | Profi | Mittel (halb Zufallskarten) | Schwach (nur Zufallskarten) |
  |---|---|---|---|
  | 1 | 1.470 : 1.140 | 1.580 : 1.140 | 370 : 880 |
  | 2–3 | 2.940 : 1.410 | 1.690 : 1.510 | 450 : 1.040 |
  | 4–7 | 7.960 : 2.050 | 4.130 : 2.120 | 780 : 1.770 |
  | 8–14 | 12.010 : 2.330 | 10.140 : 2.220 | 2.280 : 1.860 |
  | 15–21 | 16.070 : 2.240 | 13.380 : 2.040 | 9.780 : 2.080 |
  | 22–30 | 16.700 : 2.500 | 16.040 : 2.340 | 13.830 : 2.250 |

  - Einmalige Erfolge kommen dazu: 27.900 Credits in 30 Tagen, das meiste in den ersten zwei Wochen.
  - Über 30 Tage kommen 80 / 78 / 71 % aller Credits aus Runs, 14 / 15 / 20 % aus täglichen Belohnungen und 6–9 % aus
    Erfolgen.
- **Befund:**
  - **Am Anfang stimmt es.** Belohnungen und Runs bringen etwa gleich viel; schwachen Spielern bringen die Belohnungen in
    der ersten Woche sogar mehr als das Doppelte der Runs.
  - **Ab der zweiten Woche kippt es,** dein Verdacht stimmt: Ein später Run behält ≈ 4.000 Credits. Alle täglichen
    Belohnungen zusammen (≈ 2.400) sind dann so viel wert wie gut zwei Minuten Spielzeit, eine Mission (100–350) wie ein
    paar Sekunden. Das Verhältnis liegt bei ≈ 7 : 1.
  - **Warum:** Ein später Run zahlt ≈ 20-mal so viel wie ein früher (Zone ×3, Heat ×2,5, mehr Kills,
    Schmuggler-Chip). Die Belohnungen wachsen nur über das Mining-Rig, auf gut das Doppelte.
  - **Gegenüber 2.0.4 ist es schon besser:** Dort bringen späte Tage dem Profi ≈ 32.000 aus Runs (12 : 1), jetzt
    ≈ 16.700. Alle Upgrades hat er statt an Tag 18–19 um Tag 30 bezahlt, der mittlere Spieler statt an Tag 22–25 erst
    nach Tag 30 (87 % an Tag 30).
  - **„Credits verdoppeln“ verdoppelt den Run-Anteil:** Wer nach jedem Run verdoppelt (Video, mit Werbefrei ohne),
    bekommt 90 % aller Credits aus Runs (≈ 15 : 1) und hat alle Upgrades an Tag 15–17 (Mittel: Tag 19–21).
- **Die Varianten** (mit demselben Werkzeug durchgerechnet):

  | Variante | spät Runs : Belohnungen | Credits in 30 Tagen (Profi) | alle Upgrades (Profi) |
  |---|---|---|---|
  | vor der Entscheidung | 16.700 : 2.500 (≈ 7 : 1) | 479.000 | um Tag 30 |
  | A: Belohnungen wachsen mit der Zone | 17.900 : 4.900 (≈ 3,7 : 1) | 555.000 (+16 %) | Tag 25–28 |
  | B: Heat zahlt +10 % statt +15 % je Stufe | 12.900 : 2.400 (≈ 5,4 : 1) | 393.000 (−18 %) | nach Tag 30 (82 %) |
  | A und B zusammen | 13.800 : 4.800 (≈ 2,9 : 1) | 468.000 (−2 %) | um Tag 30 |

  - **A:** Tagesbonus, Missionen und Daily-Belohnung zahlen mit dem Faktor der höchsten offenen Zone (×1 / 1,5 / 2,2 /
    3,0). Der Anfang bleibt, wie er ist. Aufwand: etwa ein halber Tag mit Tests, die Anzeigen zeigen die Beträge dann von
    selbst richtig.
  - **B:** ein Wert in `src/config.js` (`heat.credits` 0,10; Heat 10 zahlt ×2,0 statt ×2,5).
  - **Empfehlung war: A und B zusammen.** Das Tempo bleibt, aber die Belohnungen zählen spät wieder.
- **Deine Entscheidung (04.12.2026, abends): A und B. Gebaut.** Nachgemessen mit demselben Werkzeug:

  | Spieltage | Profi | Mittel (halb Zufallskarten) | Schwach (nur Zufallskarten) |
  |---|---|---|---|
  | 1 | 1.590 : 1.140 | 1.460 : 1.410 | 370 : 880 |
  | 2–3 | 2.780 : 2.320 | 1.520 : 1.990 | 440 : 1.040 |
  | 4–7 | 7.490 : 4.370 | 5.000 : 4.310 | 770 : 1.770 |
  | 8–14 | 9.630 : 4.450 | 8.870 : 4.400 | 2.580 : 2.880 |
  | 15–21 | 12.820 : 4.490 | 10.920 : 3.930 | 8.990 : 4.180 |
  | 22–30 | 13.790 : 4.770 | 12.260 : 4.430 | 11.710 : 4.360 |

  - **Spät steht es ≈ 2,9 : 1 statt ≈ 7 : 1** (Mittel 2,8 : 1, Schwach 2,7 : 1).
  - Über 30 Tage kommen 67 / 65 / 59 % aller Credits aus Runs, 27 / 29 / 32 % aus täglichen Belohnungen und 6–9 % aus
    Erfolgen. Zusammen sind es 468.000 / 431.000 / 313.000 Credits.
  - Die Hälfte aller Upgrades ist an Tag 17–18 bezahlt (Mittel: Tag 18–21, Schwach: Tag 22–26), alle Upgrades beim Profi
    um Tag 30, bei den anderen danach.
  - **So gebaut:**
    - **A:** `zones[].rewardMul` (1 / 1,5 / 2,2 / 3,0) und `shop.zoneReward`. Es gilt die höchste offene Zone, in
      10er-Schritten gerundet. Der Faktor wirkt auf die Credits von Tagesbonus, Missionen und Daily-Belohnung; Pass-XP,
      Mining, Pass-Stufen und Erfolge bleiben. Beispiele mit ION-STURM offen: die Tagesbonus-Woche bringt 6.600 statt
      2.200, die Daily 450 statt 150, eine Mission 840 statt 280.
    - Ein Run, der eine Zone öffnet, wird schon mit dem neuen Faktor bezahlt. Eine erledigte Mission zeigt weiter, was
      sie wirklich gezahlt hat.
    - **B:** `heat.credits` 0,10. Der höchste Heat einer Zone zahlt ×1,3 / 1,5 / 1,7 / 2,0, mit dem Zonen-Faktor
      zusammen ×1,3 / 2,25 / 3,74 / 6.
    - Tests: `tests/economy-2.1.test.mjs`; messen mit `node tools/balance/income-mix.mjs`.

### Skins: neue Preise und Boni (deine Vorgabe vom 04.12.2026, abends)
- **Preise für Credits:**

  | Skin | neu | bis 2.0.4 |
  |---|---|---|
  | Abendrot, Matrix, Polarlicht, Kobalt | je 5.000 | 6.000 / 12.000 / 25.000 / 50.000 |
  | Hochspannung, Herzschlag | je 10.000 | 100.000 / 40.000 |
  | Glutkern | 20.000 | 80.000 |
  | Prismenbruch, Hologramm | je 35.000 | 150.000 / 200.000 |

  Alle neun kosten zusammen 130.000 statt 663.000 Credits.
- **Boni im Run:**

  | Skin | Bonus | Preis |
  |---|---|---|
  | Prismenbruch, Hologramm | +10 % Schaden | 35.000 Credits |
  | Weltenbrecher | +10 % Schaden | Erfolg „Weltenbrecher“ (alle vier Zonen-Bosse besiegt) |
  | Neon-Geist, Sonnensturm | +20 % Schaden und +20 % HP | 9,99 € (Neon-Geist bisher 4,99 €) |

- **So gebaut:**
  - Der Bonus gilt nur, solange man den Skin trägt, und immer nur der des getragenen Skins.
  - Er ist ein echter Faktor auf den Endwert: +20 % heißt 20 % mehr Schaden, auch mit allen Upgrades und Kernboost.
    Ein Upgrade wie die Waffenkalibrierung zählt dagegen nur auf den Grundschaden.
  - **In der Daily gilt kein Bonus.** Dort spielen alle dieselbe Welt, und 2.0.x trägt auf dieselben Bretter ein.
  - Die Skin-Karte im Shop und die Skin-Leiste im Menü nennen den Bonus in Grün. Der Hinweis unter SKINS und die
    Produkttexte sagen nicht mehr „rein optisch“. Die Schadenszahlen im Shop rechnen den Bonus mit ein.
  - Wer einen Skin schon hat, bekommt den Bonus einfach dazu. Es wird nichts erstattet (deine Entscheidung, Abschnitt 8).
  - Web-Demo: Dort gab es die beiden Kauf-Skins bis 2.0.3 als kostenlosen Testkauf. Ein solches Profil kommt mit 2.1
    nicht mehr in die Online-Rangliste, wie bei den anderen Testkäufen mit Spielvorteil.
  - Technik: `cosmetics.skins[].bonus`, `cosmetics.skinBonus`, `computeMetaBonuses().mul`, `game/stats.js`. Tests:
    `tests/skin-bonus.test.mjs`.
- **Reihenfolge** (dein Wunsch vom 04.12.2026, abends: geordnet, die besten ganz zum Schluss). Der Shop-Reiter SKINS
  und die Skin-Leiste im Menü zeigen die Skins so:
  1. Werkslack
  2. die Skins für Credits nach Preis (Abendrot, Matrix, Polarlicht, Kobalt, Hochspannung, Herzschlag, Glutkern)
  3. die Skins aus dem Battle Pass, Saison für Saison
  4. die Erfolgs-Skins (Veteran, Sturmreiter, Störsignal, Sturmläufer)
  5. Starter-Chrom
  6. ganz am Ende die Skins mit Bonus, der stärkste zuletzt: Hologramm, Prismenbruch, Weltenbrecher (+10 %), dann
     Neon-Geist und Sonnensturm (+20 % und +20 % HP)

  Bei Gleichstand gilt die Reihenfolge aus `CONFIG`. Das ist nur die Anzeige: Der Spielstand und `SKIN_IDS` bleiben,
  wie sie sind. Technik: `cosmetics.skinOrder()`, Tests in `tests/skins.test.mjs`.
- **Rangliste nachgemessen** (288 Bot-Runs mit dem Maximum des Shops, je zur Hälfte mit und ohne den +20-%-Skin):
  Kein ehrlicher Run wird markiert. Die Punkte steigen im Schnitt um 4 %. Der Abstand zur Grenze schrumpft leicht: Der
  höchste Run erreicht 115 % statt 114 % der gemessenen Hüllkurve, markiert wird ab 125 %. Die Grenzen bleiben darum,
  wie sie sind; ein Server-Deploy ist dafür nicht nötig.
- **Nur du kannst:**
  - den Preis von `skinghost` in der Play Console auf 9,99 € setzen. **Erst mit dem Release von 2.1:** Die Version
    2.0.4 im Store verkauft Neon-Geist noch ohne Bonus.
  - dort die Produkttexte der beiden Skins ändern (`store/eintrag.md`, `store/eintrag-en.md`).

### Querformat als Standard (dein Wunsch vom 04.12.2026, abends)
- **Gebaut:** Das Spiel startet im Querformat. Hochformat bleibt als Option unter Einstellungen → Ausrichtung; dort steht
  Querformat jetzt zuerst.
- **Neue Spieler** beginnen im Querformat (App, installierte Web-App, Web-Demo).
- **Bestandsspieler:** 2.0.x hat in jedem Spielstand „Hochformat“ gespeichert, gewählt oder nicht. Das Spiel kann eine
  bewusste Wahl darum nicht erkennen. So gebaut: Jeder Spielstand von vor 2.1 wechselt **einmal** ins Querformat und
  bekommt einen Merker (`settings.landscapeDefault`). Danach gilt wieder, was der Spieler einstellt. Das hast du so
  entschieden („Ja, einmalig“, Entscheidung 15 in Abschnitt 8).
- **App:** Sie öffnet ohne gespeicherte Wahl im Querformat (`AndroidManifest.xml` `sensorLandscape`,
  `MainActivity`). Wer Hochformat wählt, bekommt beim nächsten Start Hochformat.
- **Web-Demo am Handy:** Ein Browser-Tab kann das Format nicht sperren. Wer das Handy aufrecht hält, sieht den Hinweis
  „Bitte ins Querformat drehen“ mit der Schaltfläche „Hochformat verwenden“.
- **Schon beim Laden richtig:** Die Seite kennt die Ausrichtung jetzt vor dem ersten Bild. Vorher konnte beim Start
  kurz „Bitte ins Hochformat drehen“ erscheinen, obwohl das Spiel Querformat will (Befund der Gegenprüfung, behoben).
- **Tablets und Falt-Handys:** Ab Android 16 ignoriert das System die Sperre der Ausrichtung auf großen Bildschirmen,
  außer bei Spielen. Die App ist darum im Manifest als Spiel gekennzeichnet (`android:appCategory="game"`). An der
  Kategorie im Play Store ändert das nichts. Auf einem Tablet oder Falt-Handy ist es nicht getestet (Abschnitt 9).
- **Vor dem Release prüfen:** In der Play Console den Gerätekatalog ansehen. Die Start-Ausrichtung im Manifest ist jetzt
  Querformat; Google kann daraus ableiten, welche Geräte die App bekommen (Handys und Tablets können beides).
- Technik: `DEFAULT_SETTINGS.orientation` in `src/meta/profile.js` und `src/main.js`, `settings.js`,
  `manifest.webmanifest`. Tests: `tests/landscape.test.mjs`, `tests/saves-2.0.4.test.mjs`.

## 5. Korrektur: NOVA und KRAIT tauschen die Farben

- **Deine Korrektur (04.12.2026, nach dem ersten Blick auf die DEV-App):** „Krait mit Schockwelle muss rosa sein und
  Nova mit dem Orbit grün. Also genau anders rum.“ Die erste Behebung (unten) färbte nur das Waffensymbol auf der
  Karte um. Im Run blieb die Schockwelle aber pink und der Drohnen-Orbit grün, Karte und Run widersprachen sich.
- **Jetzt gebaut:** Die beiden Runner tauschen ihre Farben (`src/config.js`, `characters`): NOVA ist grün
  (`#7dff6a`), KRAIT rosa (`#ff6ad5`). Die Waffen behalten ihre Farben. Damit passen Runner und Startwaffe auf der
  Karte, im Shop, in der Daily und im Run zusammen; bei VEX war es schon so. Das Waffensymbol auf der Karte nimmt
  weiter genau den Farbton des Runners.
- **Folgen:** Der Standard-Skin („Werkslack“) von NOVA und KRAIT wechselt mit, alle anderen Skins haben eigene
  Farben. Vor dem Release prüfen, ob Store-Bilder NOVA oder KRAIT in den alten Farben zeigen.
- **Tests:** `tests/runner-colors.test.mjs` (Farben der drei Runner, Nähe zur eigenen Startwaffe, Karte, Shop,
  Daily); mit den alten Farben schlagen beide Tests fehl.

**Der Weg bis dahin (überholt, bleibt als Grundlage im Code):**

- **Befund (04.12.2026):** Auf der Runner-Karte und im Shop trägt die Startwaffe die Farbe der Waffe. Drohnen-Orbit ist
  grün, die Schockwelle pink. So stand NOVA (pink) mit grüner und KRAIT (grün) mit pinker Startwaffe da. Bei VEX passt
  es nur zufällig, weil Plasma-Bolzen dasselbe Cyan hat. Das ist seit 1.0.0 so.
- **Behebung** (deine Wahl: Weg 1, mit 2.1): `src/meta/views.js` gibt der Startwaffe die Farbe des Runners. Menü-Karte und
  Shop lesen beide dieses Modell. Im Run behalten die Waffen ihre Farben.
- **Tests:** `tests/meta.test.mjs` erwartet bisher die Waffenfarbe und wird angepasst. Ein neuer Test prüft für alle
  Runner, dass ihre Startwaffe ihre Farbe trägt.

## 6. Gemeinsam

- **Ein Profil-Schritt 3 → 4** für Woche und Meisterschaft:
  - Warum: Liest 2.0.4 oder ein altes Web-Demo-Tab einen Stand mit höherer Version, behält es unbekannte Blöcke wie
    `weekly` und `mastery` unverändert (`src/meta/profile.js:686-690`). Ohne den Schritt würde es sie löschen, und nach
    einem Zurückspielen zahlte die Wochenstufe doppelt.
  - `weekly` und `mastery` kommen außerdem in die Liste in `profile.js:826`. Sie schützt neue Felder *innerhalb*
    bekannter Blöcke und wirkt erst, wenn 2.1 einen Stand von 2.2 liest.
  - `UPGRADE_SETS[4]` in `tests/kernboost.test.mjs`, mit denselben Upgrades wie Version 3. Der Test verlangt einen
    Eintrag für die aktuelle Profil-Version und scheitert ohne ihn.
  - Echte 2.0.4-Spielstände als Test-Vorlagen; `tools/make-save-fixtures.mjs` baut heute nur Stände von 1.1.2.
- **Texte:** einige Dutzend neue, jeder mit englischem Eintrag (`tests/i18n.test.mjs` prüft das).
- **Version** an den drei Stellen: `android/app/build.gradle`, `package.json`, `src/config.js`.
- `node tools/build-sw.mjs` nach jeder Änderung an ausgelieferten Dateien.
- Datenschutz und Store-Texte: für die Erinnerungen (Abschnitt 2), für die Woche optional.
- Die Liste der versionsgekoppelten Werte in `CLAUDE.md` und `ARCHITECTURE.md` bekommt die neuen Daily-Werte je Zone.

## 7. Reihenfolge (Vorschlag)

**Stand 04.12.2026, abends:** Die Schritte 1 bis 3 sind gebaut (Meisterschaft: erster Teil). Die Schritte 4 und 5
kommen mit 2.2 (Entscheidung 17). Für den Release von 2.1 bleibt:

- **Vorstellbilder** (dein Wunsch): fünf neue Bilder nur im Querformat, deutsch und englisch – Runs auf Level 3, 15
  und 30 mit Skins, die man nicht kaufen kann, dazu Menü und Sammelbuch. Liegen in `store/screenshots/` und
  `store/screenshots-en/`, die alten sind entfernt (`node tools/store-shots.mjs`).
- **Store-Texte:** Beschreibung und „Neu in 2.1“ in `store/eintrag.md` und `store/eintrag-en.md`.
- **Play Console** (Checkliste in `store/eintrag.md`): alte Bilder löschen, neue hochladen, Beschreibung,
  Neuigkeiten, die geänderten In-App-Produkte (`skinghost` 9,99 € und neuer Text, `skinsolar` neuer Text),
  Gerätekatalog.
- **Version** 2.1.0 (20100) an den drei Stellen, `npm test`, dann Commit und Push von `feature/v2.0` (von dir so
  angesagt: „muss natürlich noch gepusht werden“), signierter Build (das Passwort tippst du), Upload, und zum Schluss
  `main` für die Web-Demo – jeder Schritt nach außen mit deinem OK.
- **Kein Server-Schritt:** `backend/` ist unverändert, es gibt nichts zu deployen.
- **Noch offen aus Abschnitt 9:** die Rangliste einmal ganz nachmessen.

1. **Schwierigkeit zuerst:** neue Werte und Bot-Messung, dann eine DEV-APK nur damit für deinen Handy-Test. Dein Urteil
   braucht Zeit, und die Woche baut auf den neuen Regeln auf.
2. **Basis:** Profil-Schritt 3 → 4 mit Tests und Vorlagen, dazu die Startwaffen-Korrektur.
3. **Meisterschaft:** braucht keinen Server und lässt sich für sich testen.
4. **Wochen-Herausforderung:**
   1. Mutatoren im Spiel und Bot-Messungen.
   2. Meta und Fenster.
   3. Server (`ranking.js`, Worker, Migration) mit den lokalen Server-Tests.
5. **Erinnerungen:** zuletzt, weil sie auch die neue Woche ankündigen. Plugin, Planer, Einstellungen, Symbol.
6. **Prüfen:** `npm test`, Prüfer mit Gegenprüfung wie bei 2.0.4, dein Handy-Test mit der DEV-APK nach einer neuen
   `TESTANLEITUNG-2.1.md`.
7. **Release, jeder Schritt mit deinem OK:**
   1. Migration und Worker deployen.
   2. AAB bauen; das Passwort tippst du.
   3. Play Console.
   4. `main` für die Web-Demo nachziehen, nur auf dein ausdrückliches OK wie bei 2.0.4.
   5. Die erste Woche beginnt am Montag danach.

## 8. Deine Entscheidungen

**Wichtig** (bitte kurz bestätigen oder ändern):
1. **Wochen-Rangliste online,** mit Server-Deploy (Empfehlung). Alternative: zuerst nur eine Wochen-Liste auf dem Gerät,
   ohne Server. Das ist einfacher, aber ohne Vergleich mit anderen.
2. **Wochen-Runs zählen nicht für die Allzeit-Rangliste** (Empfehlung). Sonst verschieben die Mutatoren die Allzeit-Liste.
3. **Wochen-Belohnung:** Credits und Pass-XP in drei Stufen, höchstens 500 Credits pro Woche, dazu ein Erfolg mit Skin
   (Empfehlung). Alternative: nur Pass-XP und Kosmetik, dann bleibt die Kürzung von 2.0.4 ganz unberührt.
4. **Die ersten Mutatoren:** EINZELKÄMPFER, ELITE-JAGD, TURBO-HORDE, GLASKANONE (Empfehlung).
5. **Wann das Spiel nach Erinnerungen fragt:** Knopf „Morgen erinnern?“ nach dem Tagesbonus an Login-Tag 2–4, dazu in
   den Einstellungen (Empfehlung). Alternative: nur in den Einstellungen.
6. **Tempo der Meisterschaft:** ein Runner auf Stufe 10 nach ≈ 150 Runs (Empfehlung; nach der Messung feinjustiert).
7. **Stärke je Zone:** *überholt, siehe „Nach deinem Handy-Test“ in Abschnitt 4: Schritt +10 / 20 / 30 %, Schaden
   +5 / 10 / 15 %, Heat-Deckel 3 / 5 / 7 / 10.* Zuerst galt: dein Vorschlag (Gegner und Mini-Bosse +20 / 40 / 60 %,
   Zonen-Bosse +55 / 75 / 95 % gegenüber 2.0.3), dazu derselbe Schritt für den Schaden (Empfehlung). Alternative: nur
   dein Vorschlag, ohne Schaden. Die Bots messen beides, dein Handy-Test entscheidet.
8. **Credits:** *überholt: Die Zonen zahlen wieder ×1,5 / 2,2 / 3,0; Heat bleibt bei +15 % je Stufe.* Zuerst galt:
   spätere Zonen ×1,3 / 1,6 / 2,0 statt ×1,5 / 2,2 / 3,0, Heat +15 % statt +25 % je Stufe (Empfehlung).
   Alternative: nur die Zonen kürzen, Heat bleibt.
9. **Daily und Ranglisten:** Die Daily bleibt, wie sie ist, `MIN_VERSION` bleibt 2.0.1 (Empfehlung). Alternative:
   `MIN_VERSION` 2.1.0, dann gelten überall die neuen Regeln. Runs älterer Versionen verwirft der Server dann ohne
   Meldung an den Spieler, bis er aktualisiert.
10. **Zeitpunkt:** mit 2.1 (dein Vorschlag). Alternative: vorab als kleines 2.0.5.
11. **Run-Verdienst gegen Belohnungen** (neu, 04.12.2026, Abschnitt 4): Tagesbonus, Missionen und Daily-Belohnung
    wachsen mit der höchsten offenen Zone (×1 / 1,5 / 2,2 / 3,0), und Heat zahlt +10 % statt +15 % je Stufe
    (Empfehlung: Das Tempo bleibt, die Belohnungen zählen spät wieder). Alternativen: nur die Belohnungen wachsen
    lassen (dann ≈ 16 % mehr Credits), oder alles so lassen. **Entschieden am 04.12.2026 (abends): A und B. Gebaut.**
12. **Skin-Preise** (deine Vorgabe, 04.12.2026 abends): Abendrot, Matrix, Polarlicht und Kobalt 5.000, Hochspannung und
    Herzschlag 10.000, Glutkern 20.000, Prismenbruch und Hologramm 35.000. **Gebaut.**
13. **Skin-Boni** (deine Vorgabe, 04.12.2026 abends): Prismenbruch, Hologramm und Weltenbrecher +10 % Schaden;
    Neon-Geist und Sonnensturm +20 % Schaden und +20 % HP; Neon-Geist 9,99 €. **Gebaut,** Einzelheiten in Abschnitt 4.
    - **Keine Erstattung** (deine Entscheidung vom 04.12.2026, abends: „Nein, so lassen“): Wer in 2.0.4 schon teurer
      gekauft hat (zum Beispiel Hologramm für 200.000 Credits), bekommt nichts zurück. Den Bonus bekommt er dazu.

14. **Skin-Reihenfolge** (dein Wunsch, 04.12.2026 abends): geordnet, die Skins mit Bonus ganz am Ende. **Gebaut,**
    Einzelheiten in Abschnitt 4.
15. **Querformat als Standard** (dein Wunsch, 04.12.2026 abends). **Gebaut.** Die Frage war, ob auch
    Bestandsspieler einmal ins Querformat wechseln. **Entschieden (04.12.2026, abends): „Ja, einmalig“.** Es bleibt wie
    gebaut: Jeder Spielstand von vor 2.1 wechselt einmal. Wer Hochformat will, stellt es in den Einstellungen zurück,
    und das bleibt dann. Die Alternative „nur neue Spieler“ ist verworfen.
16. **Meisterschaft im Menü erst ab Stufe 1** (deine Frage beim Handy-Test, 04.12.2026 abends: „Wo ist die
    Meisterschaft?“). Ein neuer Spielstand zeigt sie noch nicht: Das Abzeichen kommt mit Stufe 1, und nur darüber
    öffnet sich das Fenster. Mein Vorschlag war ein Feld „MEISTERSCHAFT“ von Anfang an. **Entschieden: so lassen.**
17. **Umfang von 2.1 verkleinert** (04.12.2026, abends; Grund: das Nutzungslimit): 2.1 erscheint mit dem gebauten
    Stand. Wochen-Herausforderung, Erinnerungen und Meisterschaft Teil 2 kommen mit dem nächsten Update, geplant für
    die Woche danach. Zum Release gehören fünf neue Vorstellbilder im Querformat (deutsch und englisch), die
    geänderten In-App-Produkte in der Play Console, die Neuheiten in der Beschreibung und der Push.

**Kleinigkeiten** (es gilt die Empfehlung, wenn du nichts anderes sagst):
- **Woche:** unbegrenzte Versuche; Stufen nach Zielen statt nach Punkten, denn die Punkte schwanken mit jedem Mutator; Tab
  WOCHE im DAILY-Fenster; Wochen-Runs zählen für Rekorde und Erfolge wie die Daily; CREDITS VERDOPPELN nur für die
  Credits aus dem Run.
- **Erinnerungen:** Texte wie in Abschnitt 2; Uhrzeit 12, 18 oder 20 Uhr (Standard 18); morgen und in drei Tagen; mit Ton;
  ein Satz in Datenschutz und Store.
- **Meisterschaft:**
  - Waffen-XP nach der Waffenstufe, nicht nach Kills: Das Ergebnis kennt keine Kills je Waffe, dafür müsste sich das
    Spiel ändern.
  - Nur der kleine Startwert aus dem Sammelbuch.
  - Online-Titel erst mit 2.2.
  - Meister-Skins zählen nicht für den Erfolg „Garderobe“, sonst brächten sie 1.500 Credits.
  - KRAIT bekommt auf Stufe 7 einen Titel, weil es nur fünf Spur-Stile gibt.
  - Name „Meisterschaft“, Stufen als „MEISTER IV“.
- **Schwierigkeit:** XP je Zone bleibt; Upgrade-Preise und Credit-Pakete bleiben (Skin-Preise: Entscheidung 12).

## 9. Nicht geprüft und Nebenbefund

- **Noch nicht gemessen:** alle Beträge der Woche, die Server-Grenzen je
  Mutator, die XP pro Run (≈ 120 ist geschätzt) und damit das Tempo der Meisterschaft, 480 Gegner auf schwachen Handys.
- **Noch nicht gelesen:** das Plugin selbst (erst nach der Installation da) und wie sich die Datenbank D1 bei der
  Migration verhält. Laut SQLite scheitert ein zweiter Lauf, ohne etwas zu ändern; auf D1 ist das ungetestet.
- **Rangliste vor dem Release nachmessen:** Die Hüllkurve in `src/meta/ranking.js` stammt aus 2.0.x. Mit dem
  Heat-Deckel und den Skin-Boni hält sie in der Stichprobe (Abschnitt 4), der längste ehrliche Bot-Run dauerte aber
  17:50 min (ohne Skin; markiert wird ab 20:00). Vor dem Release einmal ganz messen (`tools/ranking-envelope.mjs`).
  Neue Grenzen bräuchten einen Worker-Deploy mit deinem OK.
- **Tablets und Falt-Handys nicht getestet:** Ab Android 16 gilt die Sperre der Ausrichtung auf großen Bildschirmen
  (ab 600 dp kleinster Breite) nur noch für Spiele. Die App ist seit 2.1 im Manifest als Spiel gekennzeichnet; laut
  Googles Doku bleibt die Sperre damit erhalten. Geprüft ist das nur am Handy. Ohne die Kennzeichnung erschiene auf
  einem aufrecht gehaltenen Tablet der Hinweis „Bitte ins Querformat drehen“ mit der Schaltfläche „Hochformat verwenden“.
- **Fortgesetzter Run im Test:** Die DEV-APK trägt noch die Versionsnummer 2.0.4. Ein Run, der in einem früheren Stand
  unterbrochen wurde, wird darum fortgesetzt, mit den Regeln und der Ausrichtung von damals. Für den Handy-Test einen
  neuen Run starten. Mit dem Versionsschritt zum Release verfallen solche Runs wie bei jedem Update.
- **Nebenbefund Daily-Grenze:** Bei einer Bot-Messung für diesen Plan (04.12.2026, nicht im Repo festgehalten) erreichte
  ein ehrlicher Bot in der Daily 47.361 Punkte. Das ist mehr als der hinterlegte Bestwert `ENVELOPE.bestDaily` (46.000)
  in `src/meta/ranking.js`, dessen letzte Messung 45.662 ergab. Ein so langer Daily-Run wird erst ab 57.500 markiert
  (1,25 × 46.000), kürzere schon früher. Es gibt also noch Luft, aber weniger als gedacht; mit 2.1 nachmessen.
