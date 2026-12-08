# VOID RUNNERS 2.2 – Anleitung für den Handy-Test

Stand: 08.12.2026. Wird mit jedem Baustein ergänzt (C und A folgen). Alles hier tippst du selbst; ich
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
7. **Rangliste:** Relikt-Runs kommen nicht auf die globale Rangliste, bis der Server Relikte kennt (dieses
   Server-Update kommt nur mit deinem OK). Das prüfen die automatischen Tests. Am Handy ist dafür nichts zu tun:
   Bitte keine Test-Runs auf die echte Rangliste schicken.
8. **Schneller testen (DEV-APK):** Debug-Fenster öffnen (5× auf die Versionsnummer tippen), dann im Menü auf
   **I Relikt** tippen. Jedes Tippen wählt das nächste Test-Relikt für die folgenden Runs: erst „Kein Relikt“, dann
   jedes Relikt der Reihe nach, am Ende „Test-Relikt aus“ (dann gilt wieder deine eigene Wahl). Das geht auch ohne
   Freischaltung. Die Wahl wird nie gespeichert, Siege mit dem Test-Relikt zählen aber für seinen Erfolg (Schritt 5),
   auch wenn das Relikt noch gesperrt ist. Die DEV-APK hat ihren eigenen Spielstand. In der Daily wirkt es nicht.
9. **Gefühl:** Ist jedes Relikt ein echter Tausch? Ist eines klar zu stark oder zu schwach?

Quellen: Googles Anleitungen [Test in-app updates](https://developer.android.com/guide/playcore/in-app-updates/test)
und [Test in-app reviews](https://developer.android.com/guide/playcore/in-app-review/test).
