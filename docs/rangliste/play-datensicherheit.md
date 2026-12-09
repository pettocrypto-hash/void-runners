# Vorlage: Google-Play-Angaben für die globale Rangliste

Stand 02.12.2026 · **Vorlage zum Durchsehen**. Eingetragen wird erst, wenn du der Veröffentlichung zustimmst. Das machst
du in der Play Console oder ich nach deinem OK. Die bisherigen Angaben zu AdMob und Käufen bleiben, das hier kommt dazu.

## 1. Datensicherheit (App-Inhalte → Datensicherheit)

**Erhebt oder teilt die App Nutzerdaten?** Ja (wie bisher, wegen AdMob). Neu dazu:

| Datentyp (Play-Kategorie) | Was genau | Erhoben | Geteilt | Optional | Zwecke |
|---|---|---|---|---|---|
| Personenbezogene Daten → **Nutzer-IDs** | öffentlicher Spielername, Spieler-ID | ja | nein¹ | ja (nur mit Rangliste) | App-Funktionen; Betrugsprävention, Sicherheit und Compliance |
| **App-Aktivitäten → Andere Aktionen** | Ergebnisse der Runs (Punkte, Zeit, Kills, Level, Zone, Runner, Heat; seit 2.2 auch Woche, Mutatoren, Relikt, Tiefe im Abgrund) | ja | nein¹ | ja | App-Funktionen; Betrugsprävention |
| **Geräte- oder andere IDs** | Hash des zufälligen Geräteschlüssels (App-eigene ID) | ja | nein¹ | ja | App-Funktionen; Betrugsprävention |

¹ Cloudflare arbeitet als Dienstleister in unserem Auftrag. Das gilt bei Google Play nicht als „Teilen“.

**2.2 (Wochen-Herausforderung, Relikte, Abgrund):** Neu gespeichert werden je Run die Woche, ihre Mutatoren und das
getragene Relikt, bei einem Run im Abgrund die Art des Runs (`mode`; seine Tiefe steckt im Punktwert) – Tabelle
`score_extra`, gelöscht mit dem Online-Profil. Das sind weiter Ergebnisse der Runs, also dieselbe
Kategorie „App-Aktivitäten → Andere Aktionen“ mit denselben Zwecken. Die Angaben in der Play Console brauchen dafür
keine Änderung; die Datenschutzerklärung (`datenschutz.html`, `privacy.html`) nennt die Felder seit 2.2.

- **Kurzlebige Verarbeitung?** Nein, die Daten werden gespeichert.
- **Verschlüsselt übertragen?** Ja (HTTPS).
- **Löschung anfordern?** Ja: in der App (Einstellungen → Online-Profil löschen) und über die Web-Adresse aus Punkt 2.
- **IP-Adresse:** Sie wird nicht zur Standortbestimmung genutzt. Der Dienst speichert sie nicht im Klartext (nur ein
  gehashter Zähler, höchstens 1 h). Deshalb gibt es keinen eigenen Eintrag „Ungefährer Standort“.

## 2. Kontolöschung (App-Inhalte → Kontolöschung)

Google verlangt bei Apps, in denen man ein Konto anlegen kann, eine Löschung in der App **und** über eine Web-Adresse.

- **In der App:** Einstellungen → „Online-Rangliste“ → „Online-Profil löschen“.
- **Web-Adresse:** `https://<deine-github-pages-adresse>/konto-loeschen.html`. Den Entwurf `docs/rangliste/konto-loeschen.html` verschiebst du dafür beim Livegang ins Hauptverzeichnis.
- **Was gelöscht wird:** Name, Spieler-ID und alle Ergebnisse, sofort (in der App) oder innerhalb von 30 Tagen (per E-Mail).
- **Was bleibt:** nichts auf dem Server. Der lokale Spielstand auf dem Gerät bleibt.

## 3. Altersfreigabe (IARC-Fragebogen)

Öffentliche Spielernamen sind von Nutzern erstellte Inhalte, die andere sehen.

- Bei der Frage nach Interaktion zwischen Nutzern („Können Nutzer miteinander interagieren oder Inhalte teilen?“) wäre
  die ehrliche Antwort **Ja, eingeschränkt**: Es gibt nur Namen in einer Rangliste, keinen Chat und keine Nachrichten.
- Vorschlag: den Fragebogen beim Release mit dieser Antwort neu einreichen. Das machst du; ich bereite die Antworten vor,
  wenn du so weit bist.

## 4. Datenschutzerklärung

- Neuer Abschnitt nach `docs/rangliste/datenschutz-rangliste.md`.
- In der Store-Beschreibung, falls dort „kein Konto“ steht, den Satz anpassen.
