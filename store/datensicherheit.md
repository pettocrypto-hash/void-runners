# Google Play – Antworten für „App-Inhalte“ und „Datensicherheit“ (Android-App)

Antworten für die Play Console (App-Inhalte, darunter Datensicherheit), passend zur Datenschutzerklärung
(`datenschutz.html`, Abschnitte 6 und 7). Grundlage: Googles Angaben zum Google Mobile Ads SDK
(developers.google.com/admob/android/privacy/play-data-disclosure) und die Play-Hilfe zur Datensicherheit.
Vor dem Absenden mit der aktuellen Google-Seite abgleichen – Google ändert die Angaben gelegentlich.

## Was die App selbst tut

- Spielstand, Einstellungen, der Name auf dem Gerät und Kaufbelege bleiben **auf dem Gerät**. Daten, die
  nur auf dem Gerät verarbeitet werden, gelten bei Google nicht als „erhoben“ – nicht angeben.
- Keine Analyse-Dienste. Ein Konto und einen eigenen Server gibt es nur für die freiwillige Online-Rangliste
  (ab 2.0, Cloudflare in Westeuropa, siehe „Neu in 2.0“ unten).
- Käufe: Google Play wickelt die Zahlung ab, die App sieht keine Zahlungsdaten – nicht angeben. Die App
  schickt keinen Kaufverlauf an dich.

## Was das Werbe-SDK (Google AdMob) erhebt und teilt

| Datenkategorie im Formular | Datentyp | Erhoben | Geteilt | Zwecke |
|---|---|---|---|---|
| Standort | Ungefährer Standort (aus der IP-Adresse) | ja | ja | Werbung oder Marketing, Analysen, Betrugsprävention/Sicherheit/Compliance |
| App-Aktivitäten | App-Interaktionen (Starts, Tippen, Videoaufrufe) | ja | ja | Werbung oder Marketing, Analysen, Betrugsprävention/Sicherheit/Compliance |
| App-Informationen und -Leistung | Diagnosedaten (Leistung von App und SDK) | ja | ja | Werbung oder Marketing, Analysen, Betrugsprävention/Sicherheit/Compliance |
| Geräte- oder andere IDs | Geräte- oder andere IDs (Werbe-ID, App-Set-ID) | ja | ja | Werbung oder Marketing, Analysen, Betrugsprävention/Sicherheit/Compliance |

- Ist die Erhebung erforderlich oder optional? **Erforderlich** (das SDK sendet die Daten, sobald die App es
  startet und Werbung lädt). Die App startet es erst nach der Einwilligungsabfrage (Googles UMP-Formular), und
  erst, wenn diese Werbeanfragen zulässt; bis dahin hält `DELAY_APP_MEASUREMENT_INIT` im Manifest auch die
  App-Messung des SDK an. Mit „Werbefrei“ startet die App das SDK ab dem nächsten Start nie (auch keine
  Einwilligungsabfrage). Vor dem 2.0-Audit startete es vor der Einwilligung und maß ohne diese Manifest-Zeile bei
  jedem Start, auch mit „Werbefrei“.
- Werden die Daten verschlüsselt übertragen? **Ja** (TLS, laut Google).
- Können Nutzer die Löschung ihrer Daten beantragen? Die App selbst speichert nichts außerhalb des Geräts
  (Deinstallieren löscht alles; Ausnahme ab 2.0: die Online-Rangliste, siehe „Neu in 2.0“); die Werbe-ID lässt sich in den Android-Einstellungen zurücksetzen oder
  löschen. Wenn du Anfragen per E-Mail annehmen willst, „Ja“ mit der E-Mail-Adresse aus dem Impressum,
  sonst „Nein“.

## Alle Erklärungen unter „App-Inhalte“ (Reihenfolge wie in der Play Console)

Schon erledigt: Datenschutzerklärung (https://pettocrypto-hash.github.io/void-runners/datenschutz.html),
App-Zugriff (keine Anmeldung), enthält Werbung (ja), behördliche App (nein).

1. **Altersfreigaben** (IARC-Fragebogen, Kategorie „Spiel“, E-Mail = Kontakt-E-Mail des Store-Eintrags).
   Wer den Fragebogen ausfüllt, stimmt den IARC-Nutzungsbedingungen zu – „Fragebogen starten“ klickt der
   Entwickler selbst.
   - Gewalt: ja, aber nur gegen abstrakte Neon-Gegner (Fantasy), kein Blut, nichts Realistisches.
   - Angst/Horror, Sexualität, Nacktheit, Schimpfwörter, Drogen/Alkohol/Tabak, Diskriminierung: nein.
   - Glücksspiel (echt oder simuliert): nein. Zufallsbelohnungen gegen echtes Geld (Lootboxen): nein – Truhen
     gibt es nur im Run und sie sind nicht käuflich; „Neu mischen“ kostet Werbung, kein Geld.
   - Nutzer interagieren miteinander oder teilen Inhalte: nein (die Bestenliste bleibt auf dem Gerät).
     **Gilt nur bis 1.x:** Seit 2.0 sind die Namen der Online-Rangliste öffentlich – vor „Veröffentlichen“
     neu einreichen mit „Ja, eingeschränkt“ (Abschnitt „Neu in 2.0“, Punkt 3).
     Standort an andere weitergeben: nein. Uneingeschränkter Internetzugang (Browser): nein.
   - Digitale Käufe: ja (Werbefrei, Starterpaket, Bündel, Premium-Pass, Credit-Pakete, Credit-Booster, Skins).
   - Ergebnis (eingereicht 2026-11-07): PEGI 7, USK ab 6, ESRB „Jedes Alter“ (gemäßigte Fantasy-Gewalt),
     Brasilien ab 14, Australien PG, sonst ab 7. Gewalt-Details: gegen nicht-menschliche Figuren, Fantasy-Setting,
     kein pixeliger/kindgerechter Stil, unrealistische Reaktionen, häufig aus einiger Entfernung, kein Blut,
     keine menschlichen Züge, keine echten Tiere, nichts Bedrohliches. Käufe: „Kauf digitaler Waren“, keine
     Lootboxen, kein Tausch. Sonstiges (Kommunikation, Standort, NS-Symbole, Korea, Terror, Verbrechen): alles nein.
2. **Zielgruppe und Inhalte:** eingetragen (2026-11-07) ist nur **„18 Jahre und älter“**; die Inhalte passen
   für jedes Alter, und Jüngere können das Spiel weiter laden. Keine Gruppe unter 13 (sonst gilt die
   Familienrichtlinie mit nur dafür zertifizierter Werbung). Achtung: Sobald eine Gruppe unter 18 dabei ist (13–15 oder 16–17), zeigt Google,
   dass diese Nutzer in manchen Ländern als Kinder gelten – für sie gelten dann Teile der Familienrichtlinie
   (geeignete Inhalte und Anzeigen, zertifizierte Werbenetzwerke, Kinderdatenschutz) oder es braucht eine
   neutrale Altersabfrage. Nur „18 Jahre und älter“ vermeidet das; herunterladen können Jüngere trotzdem (die
   Option, Minderjährige auszusperren, bleibt aus). „Könnte die App Kinder ansprechen?“ – Nein.
3. **Datensicherheit:** Tabelle oben. Für jeden der vier Datentypen: erhoben und geteilt, nicht nur
   sitzungsspezifisch verarbeitet, Erhebung erforderlich, Zwecke Analysen, Werbung oder Marketing,
   Betrugsprävention/Sicherheit/Compliance (bei Erhebung und Weitergabe). Konten: keine, auch kein Login mit
   fremden Konten. Löschanfrage (freiwillig): leer gelassen – „Ja“ verlangt eine URL mit Lösch-Anleitung, und
   der Entwickler hat keine Daten (die Werbedaten liegen bei Google). Senden lässt sich das Formular erst, wenn
   „Zielgruppe und Inhalte“ fertig ist.
4. **Werbe-ID:** Ja (das AdMob-SDK nutzt sie) → Zwecke wie in der Tabelle: Werbung oder Marketing, Analysen,
   Betrugsprävention/Sicherheit/Compliance.
5. **Finanzfunktionen:** keine. In-App-Käufe zählen nicht dazu (gemeint sind Bank, Kredite, Krypto,
   Zahlungsdienste usw.).
6. **Gesundheits-Apps:** keine Gesundheitsfunktionen.
7. **Händlerstatus auf App-Ebene und Nutzungsbedingungen:** „Ja, mein Händlerstatus gilt für diese App“
   (Werbung und Käufe sind Geschäftstätigkeit). Die URL zu Nutzungsbedingungen ist freiwillig – leer lassen,
   solange es keine gibt.

**Store-Eintrag → „Erklärung zu KI-Assets“** (beim Speichern des Eintrags): Keines der Bilder stammt aus einem
Bildgenerator. Symbol und Vorstellungsgrafik zeichnet Programmcode (`tools/make-icons.mjs`, `store/feature.html`
– den Code hat eine KI geschrieben), die Screenshots sind echte Aufnahmen aus dem Spiel
(`tools/store-shots.mjs`). Die EU-KI-Verordnung verlangt eine Kennzeichnung vor allem für täuschend echte
Inhalte (Deepfakes), Spielgrafik gehört nicht dazu. Daher „Assets nicht kennzeichnen“. Wer es trotzdem
offenlegen will, wählt „als mit KI erstellt kennzeichnen“, dann zeigt Play bei den Bildern ein KI-Label. Die
Entscheidung trifft der Entwickler.

## Neu in 2.0: Online-Rangliste

Zusätzlich zu den Angaben oben (Quelle: `docs/rangliste/play-datensicherheit.md`, Datenschutzerklärung Abschnitt 8).

### 1. Datensicherheit (App-Inhalte → Datensicherheit) – so am 2026-12-02 eingetragen

**Erhebt oder teilt die App Nutzerdaten?** Ja (wie bisher, wegen AdMob). Neu dazu:

| Datentyp (Play-Kategorie) | Was genau | Erhoben | Geteilt | Optional | Zwecke |
|---|---|---|---|---|---|
| Personenbezogene Daten → **Name** | öffentlicher Spielername (ein selbst gewählter Nickname zählt bei Google als „Name“) | ja | nein¹ | ja (nur mit Rangliste) | Funktionen der App; Betrugsprävention, Sicherheit und Compliance; Kontoverwaltung |
| Personenbezogene Daten → **Nutzer-IDs** | Spieler-ID | ja | nein¹ | ja (nur mit Rangliste) | Funktionen der App; Betrugsprävention, Sicherheit und Compliance; Kontoverwaltung |
| **App-Aktivitäten → Andere Aktionen** | Ergebnisse der Runs (Punkte, Zeit, Kills, Level, Zone, Runner, Heat; seit 2.2 auch Woche, Mutatoren, Relikt, Tiefe im Abgrund) | ja | nein¹ | ja | App-Funktionen; Betrugsprävention |
| **Geräte- oder andere IDs** | Hash des zufälligen Geräteschlüssels (App-eigene ID) | ja | nein¹ | – (der Typ bleibt wegen AdMob „erforderlich“) | beim Erheben zusätzlich „Funktionen der App“; die AdMob-Zwecke und das Teilen bleiben wie oben |

¹ Cloudflare arbeitet als Dienstleister in unserem Auftrag. Das gilt bei Google Play nicht als „Teilen“.

- **Kurzlebige Verarbeitung?** Nein, die Daten werden gespeichert.
- **Verschlüsselt übertragen?** Ja (HTTPS).
- **Kontoerstellung** (Schritt „Datenerhebung und Sicherheit“): „Sonstiger“ – „Freiwilliges Profil für die Online-Rangliste:
  öffentlicher Spielername und ein zufälliger Geräteschlüssel, kein Passwort, keine E-Mail.“ Konto-URL löschen:
  https://pettocrypto-hash.github.io/void-runners/konto-loeschen.html. Konten von außerhalb der App: nein.
- **Löschung anfordern?** Das ganze Profil: in der App (Einstellungen → Online-Profil löschen) und über die Web-Adresse
  aus Punkt 2. Die freiwillige Frage nach dem Löschen einzelner Daten ohne Kontolöschung bleibt leer (gibt es nicht).
- **IP-Adresse:** Sie wird nicht zur Standortbestimmung genutzt. Der Dienst speichert sie nicht im Klartext (nur
  gehashte Zähler je IP-Adresse bzw. IPv6-/64-Netz; die kurzen bis 1 min nur im Arbeitsspeicher, die übrigen bis 24 h
  gültig und stündlich nach Ablauf gelöscht; die Zähler für Ergebnisse und den eigenen Rang zusätzlich über die
  Spieler-ID, bis 24 h). Deshalb gibt es keinen eigenen Eintrag „Ungefährer Standort“.

### 2. Kontolöschung (App-Inhalte → Kontolöschung)

Google verlangt bei Apps, in denen man ein Konto anlegen kann, eine Löschung in der App **und** über eine Web-Adresse.

- **In der App:** Einstellungen → „Online-Rangliste“ → „Online-Profil löschen“.
- **Web-Adresse:** https://pettocrypto-hash.github.io/void-runners/konto-loeschen.html (liegt seit 2.0 im Hauptverzeichnis).
- **Was gelöscht wird:** Name, Spieler-ID, alle Ergebnisse und die Zugriffszähler mit der Spieler-ID, sofort (in der
  App) oder innerhalb von 30 Tagen (per E-Mail, nur mit dem Spieler-Code oder Angaben, die auf keiner Liste stehen,
  etwa zu einem Run, der kein Bestwert war – Name und Bestwerte sind öffentlich).
- **Was bleibt:** bis zu 7 Tage in den automatischen Sicherungen von D1 (Time Travel), danach nichts auf dem Server.
  Der lokale Spielstand auf dem Gerät bleibt. Steht in der Play Console noch „nichts“, dort ergänzen.

### 3. Altersfreigabe (IARC-Fragebogen)

Öffentliche Spielernamen sind von Nutzern erstellte Inhalte, die andere sehen.

- Bei der Frage nach Interaktion zwischen Nutzern („Können Nutzer miteinander interagieren oder Inhalte teilen?“) wäre
  die ehrliche Antwort **Ja, eingeschränkt**: Es gibt nur Namen in einer Rangliste, keinen Chat und keine Nachrichten.
- **Vor „Veröffentlichen“ nötig:** den Fragebogen mit dieser Antwort neu einreichen – die eingereichte Fassung vom
  2026-11-07 (Punkt 1 oben) sagt noch „nein“. Das machst du in der Play Console; alle anderen Antworten bleiben.
