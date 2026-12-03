# Testanleitung VOID RUNNERS 2.0 (dein Handy-Test, Phase 11)

Stand 02.12.2026 · Branch `feature/v2.0` · Test-App „VOID RUNNERS DEV“

## Installieren

1. **Datei:** `android/app/build/outputs/apk/debug/app-debug.apk` (36 MB). Ich schicke sie dir auch direkt.
2. **Aufs Handy bringen:** per USB-Kabel, Google Drive oder als Mail an dich selbst.
3. **Öffnen:** Tippe die Datei auf dem Handy an. Fragt Android nach „Unbekannte Apps installieren“, erlaube es einmalig für die App, mit der du die Datei öffnest (Dateien, Drive oder Browser).
4. **Ergebnis:** Die App erscheint als **VOID RUNNERS DEV** neben der Play-Version.
   - **Spielstand:** Sie hat ihren eigenen. Deine Play-Version und ihr Spielstand bleiben unberührt.
   - **Werbung:** Sie zeigt Test-Werbung. Kaufen lässt sich in ihr nichts: Google Play kennt die Test-App nicht und nennt ihr keine Preise. Shop und Pass-Blatt zeigen deshalb „Gerade nicht verfügbar“ statt eines Preises, und das Starterpaket-Angebot erscheint nicht. Das ist so gewollt. Echte Testkäufe gehen nur in der App aus dem internen Test-Track der Play Console.
5. **Schneller testen:** Tippe in der Pause oder in den Einstellungen 5× auf die Versionsnummer. Dann erscheint das Debug-Overlay, unter anderem mit Zeit-Sprung und Gott-Modus.

## Was zu prüfen ist (wichtigstes zuerst)

1. **Freeze bei Benachrichtigungen** (der Grund für Phase 1). Starte einen Run und prüfe:
   - **Benachrichtigung als Banner** (zum Beispiel eine Nachricht an dich): Das Spiel hält kurz an und läuft weiter, ohne Fenster.
   - **Benachrichtigungsleiste herunterziehen und wieder schließen:** dasselbe.
   - **App wechseln, Home-Taste, Bildschirm sperren und entsperren:** Das Pause-Fenster erscheint, WEITER spielt normal weiter, die Musik kommt zurück.
   - **Länger im Hintergrund** (5 Minuten oder mehr), ruhig mit anderen Apps dazwischen. Zurück im Spiel ist der Run da, notfalls nach einem Neustart: „Run wiederhergestellt“.
   - **Wenn es doch hängt:** Bitte nichts schließen. Merke dir, was du zuletzt getan hast. Öffne danach das Debug-Overlay (5× Versionsnummer), tippe außerhalb eines Runs auf **LOG** und dann auf **KOPIEREN**. Schick mir den Text, er zeigt, was passiert ist.
2. **Zone 4 ION-STURM:** Das Debug-Overlay schaltet sie frei, oder du spielst Zone 3 durch. Achte auf Blitze, FUNKE und WEBER, TEMPEST mit Blitzrad und Sturmauge, PHALANX mit Schild und Minen. Klingen die Bosse, läuft die Musik?
3. **Spezialattacken:**
   - Sind die drei Knöpfe gut mit dem Daumen erreichbar?
   - Bleibt die Lenkung erhalten, wenn der Daumen vom Stick zum Knopf springt?
   - Probiere auch „Spezial automatisch“ in den Einstellungen.
4. **Rangliste:**
   - Menü → RANGLISTE, einen Spielernamen wählen, einen Run spielen. Erscheinst du in der Liste?
   - In den Einstellungen: Online-Profil löschen.
   - Hinweis: Die Liste aktualisiert sich nach etwa 30 Sekunden. Deine Testeinträge lösche ich vor dem Release.
5. **Gefühl und Leistung:**
   - Läuft es flüssig, auch mit vielen Gegnern und 4 Bossen?
   - Wie fühlen sich Vibration und Lautstärke über den Handy-Lautsprecher an?
   - Im Debug-Overlay siehst du die FPS.
6. **Skins, Shop, Missionen, Erfolge, Sammelbuch, Daily:** einmal durchklicken. Stimmen die Texte, passt alles auf den Bildschirm?

## Nicht mit dieser App prüfbar

- **Update mit deinem echten Spielstand:** Die Test-App hat einen eigenen Spielstand. Dein echter 1.1.2-Spielstand lässt sich nur über den **internen Test-Track** von Google Play prüfen. Dafür baue ich eine signierte Vorabversion. Das ist keine Veröffentlichung, braucht aber dein OK und dein Schlüssel-Passwort, das du selbst eingibst. Automatisch geprüft ist das Update schon mit echten 1.1.2-Dateien (`QA-BERICHT-2.0.md`).
- **Echte Werbung und echte Käufe:** nur in der signierten Version.

## Rückmeldung

Schreib mir einfach, was dir auffällt, gern mit Screenshot. Am nützlichsten ist es mit Gerät, Android-Version und dem Schritt, bei dem es passiert ist. Danach baue ich die Rückmeldungen ein (Phase 12), und erst nach deiner Freigabe geht etwas live.

## Bekannte Punkte

Die Liste steht in `QA-BERICHT-2.0.md` unter „Bekannte Einschränkungen“. Die wichtigsten:
- Die Ursache des Freezes ist erst mit deinem Gerät bewiesen.
- Ein Druck auf eine Spezialattacke während der Abklingzeit gibt keine Rückmeldung.
- Das Kaufziel unter „Nächstes Ziel“ erscheint erst, wenn der Shop einmal offen war.
