# Google Play – Formular „Datensicherheit“ (Android-App)

Antworten für die Play Console (App-Inhalte → Datensicherheit), passend zur Datenschutzerklärung
(`datenschutz.html`, Abschnitte 6 und 7). Grundlage: Googles Angaben zum Google Mobile Ads SDK
(developers.google.com/admob/android/privacy/play-data-disclosure) und die Play-Hilfe zur Datensicherheit.
Vor dem Absenden mit der aktuellen Google-Seite abgleichen – Google ändert die Angaben gelegentlich.

## Was die App selbst tut

- Spielstand, Einstellungen, Name für die Bestenliste und Kaufbelege bleiben **auf dem Gerät**. Daten, die
  nur auf dem Gerät verarbeitet werden, gelten bei Google nicht als „erhoben“ – nicht angeben.
- Kein Konto, keine Analyse-Dienste, kein eigener Server.
- Käufe: Google Play wickelt die Zahlung ab, die App sieht keine Zahlungsdaten – nicht angeben. Die App
  schickt keinen Kaufverlauf an dich.

## Was das Werbe-SDK (Google AdMob) erhebt und teilt

| Datenkategorie im Formular | Datentyp | Erhoben | Geteilt | Zwecke |
|---|---|---|---|---|
| Standort | Ungefährer Standort (aus der IP-Adresse) | ja | ja | Werbung oder Marketing, Analysen, Betrugsprävention/Sicherheit/Compliance |
| App-Aktivitäten | App-Interaktionen (Starts, Tippen, Videoaufrufe) | ja | ja | Werbung oder Marketing, Analysen, Betrugsprävention/Sicherheit/Compliance |
| App-Informationen und -Leistung | Diagnosedaten (Leistung von App und SDK) | ja | ja | Werbung oder Marketing, Analysen, Betrugsprävention/Sicherheit/Compliance |
| Geräte- oder andere IDs | Geräte- oder andere IDs (Werbe-ID, App-Set-ID) | ja | ja | Werbung oder Marketing, Analysen, Betrugsprävention/Sicherheit/Compliance |

- Ist die Erhebung erforderlich oder optional? **Erforderlich** (das SDK sendet die Daten, sobald Werbung
  geladen wird; mit „Werbefrei“ startet es gar nicht).
- Werden die Daten verschlüsselt übertragen? **Ja** (TLS, laut Google).
- Können Nutzer die Löschung ihrer Daten beantragen? Die App selbst speichert nichts außerhalb des Geräts
  (Deinstallieren löscht alles); die Werbe-ID lässt sich in den Android-Einstellungen zurücksetzen oder
  löschen. Wenn du Anfragen per E-Mail annehmen willst, „Ja“ mit der E-Mail-Adresse aus dem Impressum,
  sonst „Nein“.

## Weitere Fragen in der Play Console

- **Werbe-ID:** „Ja, die App nutzt die Werbe-ID“ → Zweck „Werbung oder Marketing“ (und „Analysen“).
- **Enthält Werbung:** Ja.
- **Zielgruppe:** ab 13 Jahren (keine Kinder unter 13 als Zielgruppe).
- **Datenschutzerklärung:** https://pettocrypto-hash.github.io/void-runners/datenschutz.html
