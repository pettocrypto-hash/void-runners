# VOID RUNNERS 2.2 – Anleitung für den Handy-Test

Stand: 08.12.2026. Wird mit jedem Baustein ergänzt (B, C und A folgen). Alles hier tippst du selbst; ich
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

Quellen: Googles Anleitungen [Test in-app updates](https://developer.android.com/guide/playcore/in-app-updates/test)
und [Test in-app reviews](https://developer.android.com/guide/playcore/in-app-review/test).
