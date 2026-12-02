# VOID RUNNERS – Globales Online-Leaderboard (Top 100): Analyse und Umsetzungsplan

Stand 2026-12-01, Branch `feature/v2.0`. Dieses Dokument ist der Plan.

**Fortschritt (02.12.2026):**
- **Fertig:** L1–L5 sind gebaut und getestet. Beschrieben ist alles in ARCHITECTURE.md §24; die Entwürfe liegen in `docs/rangliste/`.
- **Im Spiel aus:** Die Rangliste bleibt ausgeschaltet, bis `CONFIG.online.endpoint` gesetzt ist.
- **Offen:**
  - 6.2 und 6.5 sind nach den Empfehlungen umgesetzt: Allzeit plus Daily; Spieler-Code nur zur Anzeige. Du kannst das noch ändern.
  - ~~6.3 (mit 2.0 oder als 2.1)~~ – **geändert am 02.12.2026: mit 2.0.** Du hast das Cloudflare-Konto angelegt („wenn ja, dann bring es mit ein“). Davor war entschieden: erst mit 2.1. VOID RUNNERS 2.0 erscheint ohne Rangliste: `CONFIG.online.endpoint` bleibt leer, Menü und Einstellungen zeigen nichts davon, und das Spiel stellt keine Anfrage an einen fremden Server (im Browser geprüft). Die App enthält weder `backend/` noch `docs/`.
  - ~~L6 braucht dein kostenloses Cloudflare-Konto~~ – **L6 erledigt am 02.12.2026:**
    - Server: https://void-runners-lb.void-runners.workers.dev, Datenbank in Westeuropa, Gratis-Tarif.
    - Tests gegen den echten Server: alle Szenarien grün (`tools/lb-live-scenarios.mjs`, Nr. 8 nur lokal).
    - Offen bis zum Release (L7): Mindestversion 2.0.0, Testeinträge löschen, Datenschutz und Play-Angaben (`backend/README.md`, „Vor dem Release“).

## 0. Einordnung: nichts aus dem 2.0-Auftrag fällt weg

Das Leaderboard ist ein **zusätzliches** Paket. Der 2.0-Auftrag läuft vollständig weiter:

- **Erledigt:**
  - Phase 0 Bestandsaufnahme.
  - Phase 1 Freeze-Fix + Run-Sicherung.
  - Phase 2 Zone ION-STURM + TEMPEST.
  - Phase 3 Effekt-Skins + Skin-Wahl.
  - Phase 4 PHALANX.
- **In Arbeit:** Phase 5, die Spezialattacken.
- **Offen:**
  - Phase 6 Langzeitmotivation.
  - Phase 7 Suno-Audio – zeitkritisch, das Premier-Abo endet am 15.12.
  - Phase 8 Performance.
  - Phase 9 Spielstände.
  - Phase 10 QA.
  - Phase 11 Push + dein Handy-Test.
  - Phase 12 Veröffentlichung.

Empfohlener Platz für das Leaderboard:
- **L1–L5** (Code, Tests, Datenschutz-Entwürfe) direkt nach Phase 6, vor Phase 8–10. So laufen Performance, Spielstand-Prüfung und QA auch über das Leaderboard.
- **L6** startet erst, wenn du das Backend-Konto angelegt hast.
- Veröffentlicht wird es mit 2.0 (Entscheidung 6.3, geändert am 02.12.2026).
- Phase 7 (Musik) zieht vor, falls die Zeit bis zum 15.12. knapp wird.

## 1. Was es heute gibt

| Bereich | Stand |
|---|---|
| Hosting | Website als statische Seite auf GitHub Pages, Android-App (Capacitor) lädt dasselbe Spiel lokal. **Kein eigener Server, keine Datenbank.** |
| Spielername | `profile.name` (bis 16 Zeichen, Leerzeichen und Sonderzeichen erlaubt, zufälliger Vorschlag „Runner-1234“). Nur auf dem Gerät. |
| Rangliste | Lokale Tages-Bestenliste der Daily Challenge (`src/services/leaderboard.js`, 10 eigene Versuche je Tag, 14 Tage). Ein **Online-Adapter ist vorbereitet, aber aus** (`createOnlineLeaderboard`: REST-Schnittstelle, Zeitlimits, Fehler werden nie zum Absturz). |
| Punkte | `dailyScore(summary)` in `src/meta/daily.js`: Kills × 2 + Sekunden × 15 + Level × 100 + Mini-Boss × 1.500 + Zonen-Boss × 5.000 + Extraktion × 3.000. |
| Run-Daten | `getRunSummary` liefert u. a. `runId`, `time`, `kills`, `level`, `zoneIndex`, `characterId`, `heat`, `seed`, `daily`, `bossKilled`, `miniBossKills`, `outcome`, `damageDealt`, Waffen. Jede Run-ID ist pro Gerät eindeutig (`newRunId`). |
| Simulation | **Deterministisch** (fester Zeitschritt, Seeds, reine Funktionen): ein Run mit denselben Eingaben ergibt immer dasselbe Ergebnis. Das ist der stärkste Hebel gegen Betrug (Abschnitt 4). |
| Datenschutz | `datenschutz.html` und die Play-Console-Angaben sagen heute: kein Konto, Name bleibt auf dem Gerät, Daten nur durch AdMob. **Ein Online-Leaderboard ändert beides** (Abschnitt 5). |

## 2. Architektur (entschieden: Cloudflare Workers + D1)

**Backend: Cloudflare Workers** (kleines Server-Programm) **+ D1** (SQL-Datenbank auf SQLite-Basis).

- **Warum:**
  - Der Gratis-Tarif pausiert nie.
  - Er reicht weit: 100.000 Worker-Aufrufe am Tag, D1 mit 5 GB Speicher, Millionen gelesener und 100.000 geschriebener Zeilen am Tag.
  - Eindeutige Namen über einen `UNIQUE`-Index.
  - Schreiben nur über den Worker. Der Datenbank-Zugang ist eine Bindung im Worker, kein Schlüssel im Spiel.
- **Grenzen des Gratis-Tarifs:**
  - Über den Tageslimits lehnt Cloudflare Aufrufe ab (Fehler, keine Kosten).
  - Das Spiel fängt das ab: Postausgang, später erneut senden.
  - Bezahlt wird nur, wenn du selbst auf einen Bezahltarif wechselst.
  - Cloudflare kann seine Tarife ändern. „Dauerhaft kostenlos“ gilt, solange die Gratis-Grenzen so bleiben und das Spiel darunter liegt. Bei einigen tausend Spielern am Tag ist das der Fall.
- **Standort:** D1 mit Standort-Hinweis Westeuropa; wenn verfügbar, EU-Zuständigkeit für die Datenhaltung. Das prüfen wir beim Einrichten.

```
Spiel (Web/App) ──HTTPS──► Worker (prüft, schreibt, vergibt Rang) ──► D1
```

**Identität (ohne E-Mail, ohne Passwort):**
- Beim ersten Öffnen der Rangliste erzeugt das Spiel einen zufälligen **Geräteschlüssel** (256 Bit) und legt ihn nur auf dem Gerät ab.
- Bei der Registrierung bekommt der Server den Schlüssel einmal über HTTPS und speichert nur dessen Hash.
- Daraus entsteht eine unveränderliche **Player-ID** (UUID, vom Server vergeben).
- Jede spätere Anfrage weist sich mit dem Schlüssel aus.
- Der öffentliche Name ist eine eigene Spalte, nie die ID.
- Ein vorhandener Spieler behält Name und ID ohne neue Registrierung.
- Gerätewechsel: Ein Übertragungscode („Spieler-Code“, aus dem Schlüssel abgeleitet) bindet dasselbe Konto an ein zweites Gerät. Vorschlag für später.

### Datenbank

```
players       player_id text PK (UUID) · key_hash text UNIQUE · username text · normalized_username text UNIQUE ·
              created_at · renamed_at · banned int
scores        score_id bigserial PK · player_id FK · run_id uuid · score int · zone int · character text ·
              heat int · time_s real · kills int · level int · version text · flags int · created_at
              UNIQUE (player_id, run_id)                       – keine doppelte Übertragung
best_scores   player_id PK FK · best_score int · best_at timestamptz · score_id FK · zone · character
              INDEX (best_score DESC, best_at ASC, player_id)  – Top 100 und eigener Rang schnell
rate_limits   bucket text PK (z. B. 'submit:<player>:<minute>') · count · expires – Rate-Limit
```

- **Rangvergabe** nur auf dem Server, im Worker per SQL: `rank() over (order by best_score desc, best_at asc, player_id)`. SQLite in D1 kann Fensterfunktionen.
- **Gleichstand:** Wer die Punktzahl zuerst erreicht hat, steht vorn. Danach entscheidet die Player-ID, damit die Reihenfolge immer eindeutig ist.
- **Rechte:** Das Spiel spricht nur mit dem Worker. Die Datenbank hat keinen öffentlichen Zugang.
- **Geheimnisse:** Es gibt keine geheimen Schlüssel im Spiel oder im Repo. Falls einmal nötig (z. B. für das Admin-Werkzeug), stehen sie nur als Secret bei Cloudflare.

### Schnittstellen (Worker, JSON über HTTPS, Versionspfad `/v1`)

| Anfrage | Zweck |
|---|---|
| `GET /v1/names/{name}` | → `{ available, reason }`. Prüft Regeln und Belegung, Rate-Limit. Nur ein Hinweis – verbindlich ist erst die Registrierung. |
| `POST /v1/players` | Name reservieren und Konto anlegen: Geräteschlüssel-Hash + Name. Der `UNIQUE`-Index entscheidet auch bei zwei gleichzeitigen Anfragen; der Verlierer bekommt „vergeben“. |
| `PATCH /v1/players/me` | Namensänderung, z. B. höchstens alle 30 Tage, gleiche Prüfung. |
| `POST /v1/scores` | Ergebnis prüfen (Abschnitt 4), speichern, Bestwert nur bei mehr Punkten ersetzen. Antwort: neuer Rang, Bestwert, Abstand nach oben. |
| `GET /v1/leaderboard/top?n=100`, `GET /v1/leaderboard/me` | Lesen: Platz, Name, Punkte, Runner, Zone; eigener Rang (auch außerhalb der Top 100), Abstand zum Nächsthöheren, letzter Rekord. Kurz zwischengespeichert (Cache 30 s), schont die Gratis-Grenzen. |
| `DELETE /v1/players/me` | Konto und alle Ergebnisse löschen (Pflicht bei Google Play, Abschnitt 5). |

**Namensregeln** (Client und Server gleich, Server verbindlich):
- 3–16 Zeichen aus `A–Z a–z 0–9 _`.
- Prüfwert `normalized_username = lower(name)`: „NeoRunner“, „NEORUNNER“ und „neorunner“ sind derselbe Name.
- Eine Sperrliste für beleidigende und reservierte Namen (Admin, VOID, Support …).
- Der heutige lokale Name kann Leerzeichen enthalten. Die Registrierung schlägt daraus eine gültige Form vor („Runner 1234“ → „Runner_1234“).

## 3. Im Spiel

- **Menüpunkt „GLOBAL LEADERBOARD“:**
  - Eine neue Kachel in der Hub-Leiste über SHOP.
  - Bei Platznot ersetzt die Rangliste den Tab „Lokal“ im Daily-Blatt.
  - Das klären wir beim Bau im Handy-Format.
- **Registrierungsbildschirm:**
  - Erscheint beim ersten Öffnen der Rangliste. Ein Run ist nie davon abhängig: Das Spiel startet weiter sofort.
  - Inhalt: Logo, Namensfeld, Live-Prüfung (400 ms nach dem Tippen) mit Haken bzw. Fehlermeldung, BESTÄTIGEN, die eigene Spieler-ID als Kurzcode.
  - Ohne Netz kommt nie ein „frei“, sondern „Keine Verbindung – Prüfung später“.
- **Ranglisten-Bildschirm:**
  - Top 100 im Neon-Stil, Platz 1–3 in Gold, Silber und Bronze hervorgehoben, ab Platz 4 nummeriert.
  - Je Zeile: Runner-Farbe bzw. Skin-Farbe und Zone.
  - Weiches Scrollen, Lade-Animation, AKTUALISIEREN-Knopf.
  - Unten fest: die eigene Zeile mit Rang (auch außerhalb der Top 100), Punkten, Abstand nach oben und Verbesserung zum letzten Rekord.
  - Ohne Ergebnis: Hinweis „Noch kein gewerteter Run“.
- **Nach jedem Run:**
  - Das Ergebnis kommt in einen Postausgang auf dem Gerät (`voidrunners.lbOutbox`, mit Run-ID).
  - Das Spiel sendet im Hintergrund und wiederholt bei Fehlern mit wachsender Pause: beim Start, bei Rückkehr in die App, bei wiederhergestellter Verbindung.
  - Doppelte Sendungen sind harmlos (Run-ID eindeutig).
  - Neuer Rekord: Toast „Neuer Rang 37 weltweit“ und die Liste aktualisiert sich.
- **Offline:**
  - Spielen ohne Netz wie heute, lokale Bestwerte bleiben.
  - Offline erzielte Ergebnisse gehen später raus.
  - Netzwerkzugriffe laufen nie in der Spielschleife: nur außerhalb von Runs oder asynchron mit Zeitlimit.
- **Erweiterbarkeit:**
  - `scores` speichert jeden gewerteten Run, nicht nur den Bestwert.
  - Saisonale Listen, Daily-Weltranglisten, Turniere, Freunde und Clans lassen sich später als zusätzliche Abfragen bzw. Tabellen anlegen, ohne Umbau.

## 4. Schutz gegen Manipulation – und seine Grenzen

Der Client ist veränderbar. Ein versteckter Schlüssel im Spiel ist **kein** Schutz, auch keine Verschlüsselung der
Punkte. Deshalb gilt:

1. **Keine Schreibrechte für Clients.**
   - Rang und Bestwert setzt nur der Server.
   - Ein Client kann höchstens ein Ergebnis einreichen.
2. **Plausibilität auf dem Server**, abgeleitet aus der echten Simulation:
   - Die Punkte müssen exakt zur Punkteformel aus Kills, Zeit, Level, Bossen und Extraktion passen. Der Server rechnet nach.
   - **Obergrenzen je Minute,** gemessen mit dem Test-Bot über viele Seeds und die stärksten Upgrade-Stände:
     - Kills pro Minute.
     - Level zur Spielzeit (XP-Kurve).
     - Bosse nur zu ihren festen Zeiten (Mini-Bosse ab 2:00 alle 2 Minuten, Zonen-Boss ab 5:00).
     - Extraktion nur zu Portal-Zeiten.
   - Gültige Spielversion, Zone/Runner/Heat im erlaubten Bereich, Run-Dauer ≤ Grenze.
   - Auffällige Werte werden nicht verworfen, sondern markiert (`flags`) und erscheinen nicht in den Top 100, bis du sie freigibst.
3. **Einmalige Run-IDs**:
   - `UNIQUE (player_id, run_id)` schützt gegen Wiederholung.
   - Zusätzlich ein Zeitfenster: ein Run kann nur kurz nach seinem Ende eingereicht werden, ausgenommen der Offline-Postausgang mit Höchstalter.
4. **Rate-Limits**:
   - Je Spieler höchstens 1 Ergebnis in 20 s und 300 am Tag.
   - Namensprüfung höchstens 2 pro Sekunde.
   - Registrierungen je Netz begrenzt.
   - Cloudflare-Rate-Limiting-Bindung und die Tabelle `rate_limits`; ein Bot-Schutz (Turnstile) nur bei Missbrauch.
5. **Stufe 2 (später, stark): Nachspielen auf dem Server.**
   - Weil die Simulation deterministisch ist, kann der Server die Eingaben eines Runs nachspielen und das Ergebnis selbst ausrechnen.
   - Eingaben sind Lenkrichtung je Schritt (komprimiert), Kartenwahl, Portal und Spezialattacken.
   - Das kostet Rechenzeit: Ein 10-Minuten-Run sind 36.000 Schritte.
   - Deshalb lohnt es sich nur für Top-100-Kandidaten, in einer Warteschlange.
   - Erst damit sind Top-100-Plätze praktisch fälschungssicher.
   - Vorbereitet wird das gleich: Das Spiel kann seine Eingaben aufzeichnen.

**Grenzen:**
- Ohne Nachspielen kann jemand mit verändertem Client ein Ergebnis knapp unter den Grenzen erfinden. Die Plausibilität begrenzt den Schaden, verhindert ihn aber nicht.
- Bots, die ehrlich spielen, sind nicht von Menschen zu unterscheiden.
- Upgrades aus dem Shop verschaffen in der Allzeit-Liste einen Vorteil (Entscheidung 6.2).
- Mehrfachkonten sind nicht ganz zu verhindern.

## 5. Recht, Datenschutz, Google Play (vor der Veröffentlichung Pflicht)

- **Datenschutzerklärung** (`datenschutz.html`) neu fassen:
  - Was gespeichert wird: Name, Player-ID, Ergebnisse, technische Zugriffsdaten.
  - Wo: Cloudflare, Standort Westeuropa bzw. EU. Auftragsverarbeitung nach DSGVO Art. 28 mit Cloudflare (Cloudflares DPA gilt für alle Konten).
  - Wie lange, und wie man löscht.
- **Google Play – Datensicherheit:**
  - Neu als erhoben:
    - Personenbezogen → Name (öffentlich sichtbar).
    - Nutzer-IDs.
    - App-Aktivität (Spielergebnisse).
  - Übertragung verschlüsselt, Löschung möglich.
  - Die Angaben in der Play Console trägt erst jemand ein, wenn du zustimmst.
- **Kontolöschung:**
  - Google verlangt bei Apps mit Kontoerstellung eine Löschung **in der App** und über **eine Web-Adresse**.
  - Geplant: ein Knopf „Online-Profil löschen“ in den Einstellungen und eine kleine Lösch-Seite auf GitHub Pages.
- **Moderation:** Namen sind für alle sichtbar. Geplant sind Sperrliste, Melde-Möglichkeit per E-Mail und Admin-Umbenennung im Dashboard.
- **Altersfreigabe (IARC):**
  - Öffentliche Namen können als „Nutzer interagieren“ zählen.
  - Den Fragebogen gegebenenfalls neu einreichen. Das machst du, ich bereite die Antworten vor.

## 6. Entscheidungen für dich

1. **Backend:** ✅ **entschieden (2026-12-01): Cloudflare Workers + D1** – bleibt im Gratis-Tarif dauerhaft kostenlos (pausiert nie). Zuerst war Supabase gewählt, dann gewechselt wegen der Pause im Gratis-Tarif.
2. **Was zählt:**
   - **(A)** jeder Run mit der bekannten Punkteformel. Upgrades helfen; Zone und Heat könnten zusätzlich gewichten.
   - **(B)** nur Daily-Runs: fair für alle, gleicher Seed, ohne Upgrades, später voll nachspielbar.
   - Empfehlung: (A) als „Allzeit“, (B) als zweite Liste „Daily weltweit“ im selben System.
3. **Zeitpunkt:** ~~mit 2.0 veröffentlichen oder als 2.1 danach~~ – **entschieden am 02.12.2026: mit 2.0** (erst 2.1, nach dem Anlegen des Kontos geändert). 2.0 ist schon groß, und das Leaderboard braucht ein Backend, eine neue Datenschutzerklärung und neue Play-Angaben.
4. **Konto anlegen:**
   - Das Cloudflare-Konto legst **du** an (kostenlos); ich lege keine Konten für dich an.
   - Danach richte ich mit deinem OK Worker und D1 ein: mit dem Werkzeug `wrangler`, nach deiner Anmeldung im Browser, oder im Dashboard.
   - Bezahltarife wähle ich nie.
5. **Gerätewechsel:** Spieler-Code jetzt oder später.

## 7. Umsetzung in Schritten (nach deinen Entscheidungen)

| Schritt | Inhalt | Prüfung |
|---|---|---|
| L1 | Worker und D1-Schema als Code im Repo (`backend/`, ohne Geheimnisse) | Worker-Tests lokal mit `wrangler dev` / Miniflare (läuft ohne Konto); ein Node-Testserver für die Spiel-Tests |
| L2 | Spiel: Identität, Postausgang, Netz-Adapter (baut auf `createOnlineLeaderboard` auf) | Unit-Tests: Offline, Wiederverbindung, doppelte Sendung, Serverausfall |
| L3 | Registrierung (Live-Prüfung) und Ranglisten-Bildschirm (Top 100 + eigene Zeile) | Browser im Handy-Format, 320–430 px |
| L4 | Plausibilitätsgrenzen aus Bot-Messungen, Rate-Limits, Markierung auffälliger Ergebnisse | Tests mit manipulierten Einsendungen |
| L5 | Kontolöschung (App + Web-Seite), Datenschutzerklärung, Vorlage für die Play-Angaben | Durchsicht mit dir |
| L6 | Echtes Backend (dein Cloudflare-Konto), Testkonten, die 14 Szenarien aus deinem Auftrag gegen den Server | Testbericht |
| L7 | Feature-Branch pushen, Testversion, dein Handy-Test | **keine Veröffentlichung ohne deine Freigabe** |

**Die 14 Testszenarien** aus deinem Auftrag laufen in L2 und L4 gegen den Testserver und in L6 gegen das echte Backend:
1. Freier Name.
2. Vergebener Name.
3. Groß- und Kleinschreibung (NeoRunner/neorunner).
4. Gleichzeitige Registrierung desselben Namens.
5. Neuer Rekord.
6. Niedrigere Punktzahl.
7. Gleichstand.
8. Spieler außerhalb der Top 100.
9. Highscore offline erzielt.
10. Verbindung kommt zurück.
11. Manipulierte Einsendung.
12. Doppelter Run.
13. Serverausfall.
14. Aktualisierung der Rangliste.
