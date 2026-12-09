# Entwurf: Datenschutz-Abschnitt „Globale Rangliste“

Stand 02.12.2026 · **Entwurf**, keine Rechtsberatung. Bitte durchsehen, bevor die Rangliste live geht (Schritt L7). Der Text
kommt dann als neuer Abschnitt in `datenschutz.html`, zwischen „7. Käufe und Vertrieb über Google Play“ und
„8. Deine Rechte“. Die Nummern danach verschieben sich.

Außerdem ändert sich „Kurz gesagt“: Der Satz „Kein Konto“ stimmt dann nur noch ohne Rangliste. Vorschlag: „Ohne Konto
spielbar. Nur wenn du an der weltweiten Rangliste teilnimmst, werden dein Spielername und deine Ergebnisse auf einem
Server gespeichert (Abschnitt 8).“

---

## 8. Globale Rangliste (freiwillig)

Die weltweite Rangliste ist freiwillig. Daten gehen erst an den Server, wenn du im Menü „RANGLISTE“ öffnest und einen
Spielernamen bestätigst. Ohne Teilnahme bleibt alles wie in Abschnitt 3: Spielstand und Einstellungen bleiben auf
deinem Gerät.

**Was gespeichert wird**

- **Dein Spielername** (3–16 Zeichen). Er ist für alle Spielerinnen und Spieler in der Rangliste sichtbar.
- **Eine zufällige Spieler-ID.** Der Server vergibt sie. Sie steht für niemanden außer dich und wird nicht angezeigt; in
  den Einstellungen siehst du nur einen kurzen „Spieler-Code“.
- **Ein Prüfwert deines Geräteschlüssels.** Das Spiel erzeugt auf deinem Gerät einen zufälligen Schlüssel, mit dem es
  sich bei jeder Anfrage ausweist. Der Schlüssel selbst bleibt auf dem Gerät. Der Server speichert nur einen daraus
  berechneten Hash (SHA-256), aus dem sich der Schlüssel nicht zurückrechnen lässt.
- **Deine Ergebnisse je Run:** Punkte, Spielzeit, besiegte Gegner, Level, Bosse, Extraktion, Zone, Runner, Heat-Stufe,
  Spielversion und der Zeitpunkt. Seit Version 2.2 außerdem bei einem Run der Wochen-Herausforderung die Woche und
  ihre Mutatoren, bei einem Relikt-Run das getragene Relikt und bei einem Run im Abgrund (Endlos-Modus) die erreichte
  Tiefe.
- **Technische Zugriffsdaten:**
  - Bei jeder Anfrage verarbeitet Cloudflare deine IP-Adresse, um die Verbindung herzustellen und Angriffe abzuwehren.
  - Der Ranglisten-Dienst selbst speichert keine IP-Adresse. Er zählt Anfragen gegen Missbrauch nur unter einem
    gekürzten, mit einem Geheimwert versehenen Hash und löscht diesen Zähler nach höchstens einer Stunde.

Es gibt kein Passwort, keine E-Mail-Adresse und kein Profilbild. Die Daten werden nicht für Werbung, Analyse oder Profile
genutzt und nicht an Dritte weitergegeben.

**Zweck und Rechtsgrundlage**

- **Rangliste:** Name, Spieler-ID und Ergebnisse brauchen wir, um sie auf deinen Wunsch bereitzustellen (Art. 6 Abs. 1
  lit. b DSGVO).
- **Missbrauchsabwehr:** Die gehashten Zugriffszähler und die Prüfung, ob ein Ergebnis plausibel ist, schützen die
  Rangliste vor Missbrauch und Betrug (Art. 6 Abs. 1 lit. f DSGVO; berechtigtes Interesse an einer fairen Liste).
- **Auffällige Ergebnisse:** Ein Ergebnis, das nach den Spielregeln kaum möglich ist, wird gespeichert, aber erst nach
  einer Prüfung angezeigt.

**Wer die Daten verarbeitet**

- Die Rangliste läuft auf Cloudflare Workers mit der Datenbank Cloudflare D1. Anbieter ist Cloudflare, Inc., 101
  Townsend St., San Francisco, CA 94107, USA.
- Die Datenbank liegt in Westeuropa. Cloudflare verarbeitet die Daten als Auftragsverarbeiter nach Art. 28 DSGVO; die
  Grundlage ist der Auftragsverarbeitungsvertrag (Data Processing Addendum), der für alle Cloudflare-Konten gilt.
- Für eine mögliche Übermittlung in die USA ist Cloudflare nach dem EU-US Data Privacy Framework zertifiziert.
  *(Beim Einrichten in L6 prüfen und hier mit Link bestätigen.)*

**Wie lange**

- Name, Spieler-ID und Ergebnisse bleiben gespeichert, bis du sie löschst.
- Die gehashten Zugriffszähler bleiben höchstens eine Stunde.
- *(Offen: Sollen Konten ohne neues Ergebnis nach 24 Monaten automatisch gelöscht werden? Dafür braucht der Server einen
  täglichen Aufräum-Auftrag – im Gratis-Tarif möglich.)*

**Löschen**

- **In der App:** Einstellungen → „Online-Rangliste“ → „Online-Profil löschen“ (zweimal tippen). Dein Name, deine
  Spieler-ID und alle Ergebnisse werden sofort vom Server gelöscht, und das Gerät vergisst seinen Schlüssel. Dein
  Spielstand auf dem Gerät bleibt.
- **Ohne die App:** Schreib eine E-Mail an die Adresse in Abschnitt 1, mit deinem Spieler-Code oder deinem Spielernamen.
  Wir löschen das Konto innerhalb von 30 Tagen. Anleitung: [Konto löschen](konto-loeschen.html).

**Namen und Meldungen**

- Namen, die beleidigen, andere nachahmen oder gegen Rechte verstoßen, sind nicht erlaubt. Eine Sperrliste fängt
  bekannte Fälle schon beim Anlegen ab.
- Andere Namen kannst du per E-Mail melden. Wir können sie umbenennen oder das Konto sperren.
