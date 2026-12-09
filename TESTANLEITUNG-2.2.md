# VOID RUNNERS 2.2 – Anleitung für den Handy-Test

Stand: 09.12.2026. Enthält alle Bausteine (E, G, B, C, A). Alles hier tippst du selbst; ich
veröffentliche nichts und lade nichts in die Play Console hoch.

## E – Update-Hinweis

Der Hinweis erscheint nur, wenn **Google Play** eine neuere Version meldet. Die DEV-APK (Paket `.dev`) kennt Play
nicht und zeigt ihn deshalb nie. Für den echten Test braucht es die **interne App-Freigabe** der Play Console
(veröffentlicht nichts) und zwei Builds der Release-App:

- **Build A**: 2.2.0 (versionCode 20200), so wie er später in den Store soll.
- **Build B**: derselbe Code mit höherem versionCode, nur für diesen Test (nie in eine Spur hochladen).

Schritte (nach Googles Testanleitung):

1. Play Console → Interne App-Freigabe: Build A hochladen, den Link auf dem Handy öffnen und installieren. Das Konto
   auf dem Handy muss die App schon einmal aus Google Play geladen haben (dein Konto hat das).
2. Build B hochladen. Den Link auf dem Handy **nur öffnen, nicht installieren** – die Play-Seite wieder schließen.
3. Die App (Build A) vom Startbildschirm öffnen, im Menü einmal irgendwo tippen. Erwartet: „UPDATE VERFÜGBAR –
   Version … ist da“ mit JETZT AKTUALISIEREN und SPÄTER.
4. SPÄTER (oder Zurück): Der Hinweis geht und kommt in den nächsten 24 Stunden nicht wieder, auch nicht nach einem
   Neustart der App.
5. JETZT AKTUALISIEREN: Googles Vollbild-Update lädt Build B, die App startet neu. Erwartet: dein Spielstand ist
   vollständig da (Credits, Skins, Meisterschaft).
6. Fortsetzen (wenn du magst): In Googles Vollbild-Update die App mit der Home-Taste verlassen, bevor der Download
   fertig ist, und die App wieder öffnen. Erwartet: Googles Update-Bildschirm kommt von selbst zurück – nie die
   Store-Seite. Brichst du ihn dort ab, kommt im Menü kein Hinweis mehr (zählt wie SPÄTER).

**Zwingender Hinweis:** Er kommt nur, wenn die Rangliste diese Version ablehnt. Das hieße, `MIN_VERSION` auf dem
Live-Server anzuheben – das träfe echte Spieler und ist deshalb kein Test. Am Handy prüfst du nur sein Aussehen:
in der DEV-APK im Menü das Debug-Fenster öffnen (5× auf die Versionsnummer tippen) und auf den Knopf **Z Update**
tippen – einmal: wegtippbar, zweimal: zwingend (ohne SPÄTER, mit roter Warnzeile), dreimal: zu. Der Knopf meldet dort nur „Testanzeige: kein echtes
Update“. Die Regeln dahinter prüfen die automatischen Tests (`tests/app-flow.test.mjs`). Ohne Netz ist der Hinweis
nie zwingend (offline lädt kein Update, das Spiel bleibt spielbar); mit Netz wird er es wieder.

## G – In-App-Bewertung

Google zeigt sein Bewertungsfenster nur einer App aus Google Play. Wann das Spiel fragt: einmal je Spielstand, im
Menü nach einer **Extraktion mit besiegtem Zonen-Boss**, frühestens ab dem fünften Run; nie nach einem Tod, nie in
der Daily, nie direkt nach einer Werbung.

- **Interne App-Freigabe:** Das Fenster erscheint, aber „Senden“ ist gesperrt – so macht Google den Testmodus
  kenntlich.
- **Interner Test-Track:** Dort lässt sich wirklich bewerten, wenn das Testkonto die App noch nicht bewertet hat.
- Das Fenster erscheint gleich, wenn das Menü nach dem Run aufgeht (das Spiel holt Googles Antwort schon, während
  das Ergebnis zu sehen ist). Erwartet: Es liegt nie über einem gerade gestarteten Run, auch wenn du schnell START
  tippst. Bleibst du länger als 5 Minuten auf dem Ergebnis, kommt es diesmal nicht (Googles Antwort gilt nur kurz),
  sondern nach einem späteren passenden Run.
- Google entscheidet selbst, ob das Fenster erscheint (zum Beispiel nicht, wenn du die App schon bewertet hast).
  Das Spiel fragt danach auf diesem Spielstand nie wieder – auch dann, wenn Google nichts gezeigt hat.
- In der DEV-APK erscheint nichts (Play kennt sie nicht); das Spiel versucht es dann beim nächsten passenden Run
  wieder, ohne dass man etwas davon sieht.

## B – Relikte

Vor einem Run trägst du ein Relikt oder keins. Jedes macht den Run in einer Richtung schwerer und in einer anderen
stärker. Es zahlt nie mehr: Heat, Meisterschaft und Credits laufen wie in jedem Run.

| Relikt | Nachteil | Vorteil | Frei durch den Erfolg |
|---|---|---|---|
| Glasherz | Halbe HP | +30 % Schaden | „Overseer offline“ (OVERSEER besiegen) |
| Eine Waffe | Nur deine Startwaffe | Sie steigt doppelt so schnell | „Mutation“ (erste Waffe entwickeln) |
| Stille | Keine Spezialattacke | -20 % Abklingzeit der Waffen | „Es wird warm“ (Heat 3 erreichen) |
| Sturmfront | Blitze des Ion-Sturms in jeder Zone | Sie treffen auch die Gegner | „Auge des Sturms“ (8 Minuten im Ion-Sturm) |
| Zeitdruck | Portale schließen nach 10 Sekunden | Bosse kommen eine Minute früher | „Fluchthelfer“ (10-mal extrahieren) |

1. **Feld RELIKT im Menü:** Es erscheint erst, wenn das erste Relikt frei ist. Hast du den OVERSEER schon besiegt,
   ist es gleich da. Im Hochformat steht es unter den Zonen-Kacheln, im Querformat links unter der Runner-Karte.
   Erwartet: Im Querformat bleibt START ohne Scrollen zu sehen, und der Name im Feld ist nicht abgeschnitten (auch
   auf Englisch, zum Beispiel „Storm Front“). Im Hochformat musst du auf kleinen Handys wie schon in 2.1 etwas
   scrollen, um START zu sehen; das ist nicht neu.
2. **Relikt wählen:** Tippe auf das Feld. Das Fenster RELIKTE zeigt oben „Kein Relikt“ und darunter alle fünf. Jede
   Zeile zeigt Nachteil und Vorteil. Ein freies Relikt nennt dazu seinen eigenen Erfolg mit Titel, ein gesperrtes
   den Erfolg, der es freischaltet. Die Wahl bleibt für die nächsten Runs, bis du sie änderst.
3. **Im Run:**
   - **Glasherz:** Die HP-Zahl neben der Leiste zeigt den halben Höchstwert, und Gegner fallen schneller.
   - **Eine Waffe:** Beim Level-up kommt keine neue Waffe. Eine Karte für deine Startwaffe hebt sie um zwei Stufen.
   - **Stille:** Die Knöpfe der Spezialattacken (NOVA, DASH, STORM) fehlen; die Waffen feuern schneller.
   - **Sturmfront:** Die Blitze des Ion-Sturms schlagen auch in Zone 1 bis 3 ein und treffen dich und die Gegner. Im
     Ion-Sturm selbst ändert sich nichts; das Menü schreibt dort „Im Ion-Sturm ohne Wirkung“.
   - **Zeitdruck:** Ein Portal schließt nach 10 statt 20 Sekunden. Der erste Mini-Boss kommt bei 1:00 statt 2:00,
     der Zonen-Boss bei 4:00 statt 5:00. Das goldene Portal nach dem Boss bleibt wie immer 30 Sekunden offen.
4. **Ergebnis:** Nach einem Run mit Relikt steht oben „RELIKT · …“ mit seinem Zeichen. Schaltet ein Run ein Relikt
   frei, kommt die Zeile „Neues Relikt: …“ mit dem Hinweis „Wähle es im Menü unter RELIKT.“
5. **Eigener Erfolg:** Extrahierst du mit einem Relikt nach dem Sieg über den Zonen-Boss, bekommst du seinen Erfolg
   mit einem Titel, nie Credits (Glasherz: „Zerbrechlich“, Titel „Glasläufer“). Sturmfront zählt nur in Zone 1
   bis 3.
6. **Daily:** Sie spielt immer ohne Relikt, auch wenn eins gewählt ist. Erwartet: kein Relikt-Zeichen im Ergebnis
   der Daily, und danach ist deine Wahl für normale Runs noch da.
7. **Rangliste:** Relikt-Runs kommen auf die globale Rangliste (ALLZEIT, mit ihrem Relikt), sobald der Server
   Relikte kennt (dieses Server-Update kommt nur mit deinem OK, zusammen mit C). Ausnahme: **Stille** kommt nie auf die
   globale Rangliste. Ehrliche Stille-Runs dauern so lange, dass der Server sie als verdächtig markieren würde; das
   Relikt-Fenster sagt es bei Stille. Das prüfen die automatischen Tests. Die DEV-APK schickt nie etwas an die
   Rangliste; bitte keine Test-Runs an die echte Rangliste schicken.
8. **Schneller testen (DEV-APK):** Debug-Fenster öffnen (5× auf die Versionsnummer tippen), dann im Menü auf
   **I Relikt** tippen. Jedes Tippen wählt das nächste Test-Relikt für die folgenden Runs: erst „Kein Relikt“, dann
   jedes Relikt der Reihe nach, am Ende „Test-Relikt aus“ (dann gilt wieder deine eigene Wahl). Das geht auch ohne
   Freischaltung. Die Wahl wird nie gespeichert, Siege mit dem Test-Relikt zählen aber für seinen Erfolg (Schritt 5),
   auch wenn das Relikt noch gesperrt ist. Die DEV-APK hat ihren eigenen Spielstand. In der Daily wirkt es nicht.
9. **Gefühl:** Ist jedes Relikt ein echter Tausch? Ist eines klar zu stark oder zu schwach?

## C – Wochen-Herausforderung

Von Montag 00:00 UTC (bei uns im Winter Montag 01:00 Uhr) bis zum nächsten Montag spielen alle dieselbe Welt: einen
festen Runner, eine feste Zone und ein oder zwei Mutatoren. Wie in der Daily gibt es kein Heat, keine Shop-Boni und
alle Attacken auf Stufe 1, aber beliebig viele Versuche; der beste zählt. Welche Woche gerade läuft, steht im Reiter
WOCHE (die erste: VEX in Zone 1 mit EINZELKÄMPFER).

| Mutator | Was er tut |
|---|---|
| EINZELKÄMPFER | Nur ein Waffenplatz: deine Startwaffe |
| ELITE-JAGD | Dreimal so viele Elite-Gegner |
| TURBO-HORDE | Gegner und ihre Geschosse 20 % schneller (Bosse nicht) |
| GLASKANONE | +75 % Schaden, −40 % HP |

1. **Reiter WOCHE:** Tippe im Menü auf DAILY. Oben stehen die Reiter DAILY und WOCHE; ein Punkt markiert, was du
   heute oder in dieser Woche noch nicht gespielt hast. Erwartet im Reiter WOCHE: Runner und Zone der Woche, die
   Mutatoren mit Zeichen und Text, „Neu in …“, die drei Stufen mit ihrer Belohnung und die Bestenliste der Woche. Im
   Querformat bleibt SPIELEN ohne Scrollen zu sehen, auch auf Englisch (Reiter „WEEK“). Wechseln geht per Tippen.
2. **Start und Datum:** SPIELEN im Reiter WOCHE. Die App prüft das Datum am Server, einmal je App-Sitzung und wieder,
   wenn du in die App zurückkehrst. Erwartet: Im Flugmodus kommt „Woche braucht Internet – das Datum wird geprüft“, und
   der Run startet nicht. Mit Internet startet er. Stellst du die Uhr des Handys einen Tag vor, kommt „Datum oder
   Uhrzeit deines Geräts stimmt nicht“ (danach die Uhr wieder auf automatisch stellen). Wechsle mitten in einem
   Wochen-Run kurz in eine andere App, komm zurück und tippe in der Pause auf NEUSTART: Die App fragt den Server noch
   einmal. Dauert das, steht „Datum wird geprüft …“ da; im Flugmodus kommt die Pause mit dem Hinweis zurück, und der
   alte Run bleibt erhalten.
3. **Im Run:** Heat 0, auch wenn du sonst mit Heat spielst. Shop-Upgrades und Skin-Bonus wirken nicht, und es gibt kein
   Relikt, auch wenn eins gewählt ist. Kein Wiederbeleben per Werbung, kein Neumischen der Karten. Oben steht die
   Punktzahl wie in der Daily (★ …). Erwartet je Mutator: EINZELKÄMPFER bietet beim Level-up keine zweite Waffe an,
   ELITE-JAGD bringt deutlich mehr Elites, bei TURBO-HORDE sind Gegner schneller, bei GLASKANONE fällt die HP-Zahl.
4. **Stufen:** Stufe 1 ab 60 Sekunden; Stufe 2 nach 4:00 oder bei einer Extraktion ab dem 3. Portal; Stufe 3 mit dem
   Sieg über den Zonen-Boss. Jede zahlt einmal je Woche: 100 / 150 / 250 Credits und ebenso viele Pass-XP. Erwartet:
   Das Ergebnis heißt „WOCHEN-ERGEBNIS“; neu erreichte Stufen zeigen „+… Credits“, frühere „schon erhalten“. Ein
   zweiter Run derselben Woche zahlt eine Stufe nie noch einmal.
5. **Credits im Run:** wie in einem normalen Run ohne Heat. Liegt die Woche in einer Zone, die du noch nicht offen
   hast, zahlt sie weniger (bis zum 0,67-Fachen). CREDITS VERDOPPELN gilt wie sonst nur für die Credits des Runs.
6. **NOCHMAL** spielt dieselbe Woche. Nach einem Tod kommt die Zwischenwerbung wie nach einem normalen Run.
7. **Fortsetzen:** Schließe die App mitten in einem Wochen-Run und öffne sie wieder. Erwartet: Der Run geht mit
   denselben Mutatoren weiter.
8. **Rangliste:** Der Reiter WOCHE der Rangliste erscheint erst, wenn der Server die Woche kennt (dieses Server-Update
   kommt nur mit deinem OK). Bis dahin bleiben Wochen-Runs auf dem Gerät. Bitte keine Test-Runs an die echte
   Rangliste schicken.
9. **Erfolg „Wochenheld“:** Stufe 3 in vier verschiedenen Wochen gibt den Skin „Signalfeuer“: Signalrot, Fliederspur mit
   Puls, weiße Funken, +5 % Schaden und +5 % HP. Name und Look bestätigst du beim Test.
10. **Erfolgs-Skins mit Bonus** (dein Wunsch vom 09.12.2026): Veteran +10 % HP, Sturmreiter −10 % Abklingzeit,
    Sturmläufer +10 % Tempo, Signalfeuer +5 % Schaden und +5 % HP; Störsignal bleibt ohne. Erwartet: In SKINS steht der
    Bonus grün, und diese Skins stehen bei den Bonus-Skins am Ende. In Daily und Woche wirkt kein Bonus.
11. **Test-Woche (nur DEV-APK):** Damit du alle Mutatoren prüfen kannst, ohne auf die nächsten Wochen zu warten:
    Debug-Fenster öffnen (5× auf die Versionsnummer tippen), dann im Menü auf **F Test-Woche** tippen. Jedes
    Tippen springt eine Woche des Plans weiter (Hinweis „Test-Woche: Datum · Runner · Zone · Mutatoren“), am Ende kommt
    „Test-Woche aus“. Der Reiter WOCHE zeigt dann diese Woche, SPIELEN startet sie ohne Datumsprüfung, und nichts davon
    geht online. Wichtig: Prüfe die Stufen der echten Woche (Punkt 4) **vorher**. Hat eine spätere Test-Woche Stufen
    gezahlt, zahlt die echte Woche auf diesem DEV-Spielstand keine mehr (jede Woche zahlt einmal, nie eine frühere).
12. **Gefühl:** Sind die Mutatoren fair? Ist Stufe 3 in jeder Woche machbar? Ist eine Woche zu leicht oder zu schwer?

## A – Der Abgrund

Der Endlos-Modus für alle, die TEMPEST besiegt haben:
- Alle 2 Minuten geht es eine Tiefe hinab. Die Gegner kommen aus allen vier Zonen und werden mit jeder Tiefe stärker.
- Am Ende jeder fünften Tiefe kommt ein Wächter: OVERSEER, SANDWURM, VOID-HERZ, TEMPEST, dann wieder von vorn, jedes
  Mal stärker.
- Nach seinem Sieg steht 30 Sekunden ein goldenes Portal offen. Du kannst aussteigen oder weiter hinab.
- Heat und Relikte gelten hier nicht, deine Heat bleibt.
- Ein Run bringt höchstens 600 Credits.

1. **Kachel:** Hat dein Spielstand TEMPEST besiegt, steht im Menü eine fünfte Kachel DER ABGRUND mit ENDLOS und NEU.
   Ohne diesen Sieg fehlt sie.
   - Tippen wählt sie. Die Zonen-Kacheln sehen dann nicht gewählt aus.
   - Der Heat-Regler zeigt „Heat gilt hier nicht“, das Relikt-Feld „Im Abgrund ohne Relikt“.
   - Tippen auf eine Zone verlässt den Abgrund.
   - START bleibt ohne Scrollen zu sehen, im Quer- und im Hochformat, auch auf Englisch („THE ABYSS“).
   - **Ohne TEMPEST-Sieg (nur DEV-APK):** Debug-Fenster öffnen (5× auf die Versionsnummer tippen), dann im Menü auf
     **0 Abgrund** tippen. Es kommt „Abgrund offen (Test)“. So ein Run ist ein Test-Run und geht nie online. Noch
     einmal 0 im Menü schaltet es aus.
2. **Im Run:**
   - Oben zeigt der Chip „TIEFE n“ und die Zeit bis zur nächsten Tiefe.
   - Jede neue Tiefe meldet „Tiefe n – die Gegner werden stärker“.
   - Zu Beginn jeder Tiefe kommt ein Mini-Boss, außer in der ersten Tiefe eines Blocks (Tiefe 1, 6, 11 …).
   - Ab Tiefe 16 tobt der Ion-Sturm.
   - Alle fünf Tiefen wechselt die Musik zum nächsten Zonen-Stück.
3. **Wächter:**
   - Am Ende von Tiefe 5 (10, 15 …) bleibt die Uhr stehen, und der Chip zeigt „WÄCHTER“.
   - Das Banner sagt „ACHTUNG – WÄCHTER DER TIEFE“, darunter seinen Namen und die Tiefe. Er spielt das Boss-Stück seiner
     Zone. Auch seine Lebensleiste oben sagt „WÄCHTER“, nicht „ZONEN-BOSS“.
   - Nach seinem Sieg geht es in die nächste Tiefe, und 30 Sekunden steht das goldene Portal offen.
   - **Abkürzung (nur DEV-APK):** Im Run auf **0 Abgrund** im Debug-Fenster tippen. Jedes Tippen bringt eine Tiefe
     weiter: Viermal führt in Tiefe 5, das fünfte Tippen ruft den ersten Wächter. Solange er lebt, bewegt das Tippen
     nichts. Der Run wird dadurch ein Test-Run.
4. **Aussteigen durchs goldene Portal:**
   - Das Ergebnis zeigt die Abgrund-Karte: „Ausgestiegen in Tiefe 6“, die beste Tiefe, Titel und Rahmen, den nächsten
     Titel.
   - Alle Credits des Runs bleiben. Eine Heat-Zeile gibt es nicht.
5. **Tod:**
   - Das Ergebnis zeigt „Gefallen in Tiefe n“.
   - Credits bleiben wie sonst mit dem Rückhalt: 30 %, mit Tresor bis 50 %.
   - Wiederbeleben, Zwischenwerbung und CREDITS VERDOPPELN funktionieren wie nach jedem Run. NOCHMAL spielt wieder den
     Abgrund.
6. **Credit-Grenze:**
   - Bei 600 Credits kommt einmal „Mehr Credits gibt es in diesem Run nicht“.
   - Münzen auf dem Feld verschwinden. Truhen bleiben: Sie öffnen ihr Angebot, zahlen aber nichts mehr.
   - Im Ergebnis steht „Credit-Grenze erreicht (600)“.
7. **Pause:** zeigt „DER ABGRUND · TIEFE n“, während der Wächter lebt dazu „WÄCHTER“, und ab dem zweiten Run die beste
   Tiefe.
8. **Fortsetzen:** Schließe die App einmal mitten in einer Tiefe und einmal, während der Wächter lebt. Öffne sie jeweils
   wieder. Erwartet: Der Run geht in derselben Tiefe weiter.
9. **Lohn:**
   - Tiefe 5, 10, 15 und 20 geben die Titel Taucher, Tiefgänger, Schattenläufer und Abgrundläufer, dazu die Rahmen
     Bronze, Silber, Gold und Meister.
   - Tiefe 25 gibt den Skin „Tiefenrausch“: +10 % Fläche, nie in Daily und Woche.
   - Diese Erfolge zahlen keine Credits.
10. **Rangliste:** Der Reiter ABGRUND erscheint erst mit dem Server-Update, das nur mit deinem OK kommt. Bis dahin
    bleiben Abgrund-Runs auf dem Gerät. Bitte keine Test-Runs an die echte Rangliste schicken.
11. **Leistung:** Ab Tiefe 15 sind bis zu 480 Gegner unterwegs. Schau mit der FPS-Anzeige im Debug-Fenster, ob es
    flüssig bleibt. Falls nicht, lässt sich die Gegnerzahl in `src/config.js` begrenzen (`CONFIG.abyss.maxAlive`).
12. **Gefühl und Dauer:**
    - Wie schwer ist es? Der Bot kommt mit voller Ausrüstung im Mittel bis Tiefe 15 oder 16, mit halber bis Tiefe 10.
    - Tiefe 25 heißt etwa 50 Minuten am Stück. Ist dir das zu lang, lässt sich der Takt von 2 Minuten kürzer stellen.
      Das braucht dann auch den neuen Server.
    - Bei einem richtig starken Run: Notiere Tiefe, Zeit, Kills und Level aus dem Ergebnis. Ich prüfe dann, ob so ein
      Run unter den Grenzen der Rangliste bleibt. Darüber würde er am Server zurückgehalten, nicht abgelehnt.

Quellen: Googles Anleitungen [Test in-app updates](https://developer.android.com/guide/playcore/in-app-updates/test)
und [Test in-app reviews](https://developer.android.com/guide/playcore/in-app-review/test).
