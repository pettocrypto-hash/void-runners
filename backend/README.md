# Backend: globales Leaderboard (Cloudflare Workers + D1)

Plan und Entscheidungen stehen in [`PLAN-LEADERBOARD.md`](../PLAN-LEADERBOARD.md). Hier liegt der Server-Code:

| Datei | Inhalt |
|---|---|
| `src/worker.js` | der Worker: Schnittstellen `/v1/…`, Anmeldung per Geräteschlüssel, Rangvergabe, Rate-Limits, CORS |
| `schema.sql` | die Tabellen in D1 (SQLite), Stand 2.0.0 |
| `migrations/0002_quota.sql` | 2.0.1: Rang-Zähler je Punktebereich, Listen-Schnappschuss, Index für das Löschen (Trigger halten beides aktuell) |
| `migrations/0003_weekly.sql` | 2.2: Tabelle `score_extra` für Wochen- und Relikt-Runs (`POST /v2/scores`), leert den Listen-Schnappschuss |
| `wrangler.toml` | Worker-Einstellungen, **ohne Geheimnisse** |
| `../src/meta/ranking.js` | Regeln, die Spiel und Server teilen: Namen, Sperrliste, Punkteformel, Plausibilität |

Getestet wird ohne Konto:
- Die Tests `tests/lb-backend.test.mjs` und `tests/ranking.test.mjs` laufen mit `npm test`. Sie nutzen eine echte SQLite-Datenbank (`tools/d1-sqlite.mjs` mit `node:sqlite`, denn D1 ist SQLite) mit `schema.sql` und allen Migrationen.
- `node tools/lb-dev-server.mjs` startet einen lokalen Server auf Port 8787.
- Das Spiel nutzt ihn auf dem Entwicklungsrechner mit `http://localhost:5173/?lb=http://localhost:8787`.

## Einrichten (Schritt L6, mit deinem Cloudflare-Konto)

Kosten: keine. Der Gratis-Tarif reicht. Wähle **nie** einen Bezahltarif; über den Tageslimits lehnt Cloudflare nur Anfragen ab.

1. Das kostenlose Cloudflare-Konto legst **du** an, unter https://dash.cloudflare.com/sign-up.
2. Im Projektordner anmelden. Das öffnet den Browser, dort bestätigst du selbst:
   ```bash
   npx wrangler login
   ```
3. Die Datenbank in Westeuropa anlegen. Die ausgegebene `database_id` kommt in `wrangler.toml`:
   ```bash
   npx wrangler d1 create void-runners-lb --location=weur
   ```
4. Die Tabellen anlegen, dann die Migrationen in ihrer Reihenfolge:
   ```bash
   npx wrangler d1 execute void-runners-lb --remote --file=backend/schema.sql
   ```
   ```bash
   npx wrangler d1 execute void-runners-lb --remote --file=backend/migrations/0002_quota.sql
   ```
   ```bash
   npx wrangler d1 execute void-runners-lb --remote --file=backend/migrations/0003_weekly.sql
   ```
5. `ALLOWED_ORIGINS` in `wrangler.toml` setzen: die GitHub-Pages-Adresse des Spiels und `https://localhost` für die App.
6. Optional ein Salz für die IP-Hashes der Rate-Limits. Es steht nur bei Cloudflare, nie im Repo:
   ```bash
   npx wrangler secret put RATE_SALT --config backend/wrangler.toml
   ```
7. Veröffentlichen:
   ```bash
   npx wrangler deploy --config backend/wrangler.toml
   ```
   Die Worker-Adresse (`https://void-runners-lb.<konto>.workers.dev`) kommt dann als `CONFIG.online.endpoint` ins Spiel. Erst damit ist die Rangliste im Spiel aktiv.

## Stand: eingerichtet am 02.12.2026 (L6)

- **Adresse:** https://void-runners-lb.void-runners.workers.dev (`CONFIG.online.endpoint`). Die Subdomain `void-runners` ist bewusst neutral. Cloudflare hatte zuerst eine aus der E-Mail-Adresse vergeben; sie ist umbenannt.
- **Datenbank:** `void-runners-lb` in Westeuropa (WEUR), ID in `wrangler.toml`. Gratis-Tarif.
- **Geheimnis:** `RATE_SALT` ist gesetzt (zufällig, nur bei Cloudflare).
- **Wrangler-Anmeldung:** nur mit den nötigen Rechten, nicht mit den breiten Standardrechten (die enthalten auch `billing:write`):
  ```bash
  wrangler login --scopes account:read user:read workers:write workers_scripts:write workers_tail:read d1:write
  ```
  Widerrufen lässt sich das bei Cloudflare unter „My Profile → Access Management → Connected Applications“.
- **Wrangler unter Windows:** Mit npm 11 fehlte bei `npx wrangler` das Windows-Programm von workerd (`@cloudflare/workerd-windows-64`, ein optionales Paket). Abhilfe: Wrangler in einen eigenen Ordner installieren und das Paket ausdrücklich dazunehmen:
  ```bash
  npm install wrangler @cloudflare/workerd-windows-64
  ```
- **Entwicklung:** `localhost` nutzt den echten Server nie von selbst, nur mit `?lb=<Adresse>`. Zudem lassen die CORS-Regeln nur die App (`https://localhost`) und die GitHub-Pages-Seite zu.
- **Prüfen gegen den echten Server** (legen Wegwerf-Spieler `QA_…` an und löschen sie am Ende mit allen Ergebnissen):
  ```bash
  node tools/lb-live-check.mjs
  ```
  ```bash
  node tools/lb-live-scenarios.mjs
  ```
  Ergebnis am 02.12.2026: alle Szenarien aus dem Auftrag grün, nur Nr. 8 (außerhalb der Top 100) lokal, denn live bräuchte es über 100 Konten. Die Registrierung erlaubt 5 pro Stunde und IP; zwei Läufe hintereinander brauchen danach `DELETE FROM rate_limits`.

## Vor dem Release (Phase 12, L7)

1. **Mindestversion:** `MIN_VERSION = "2.0.1"` in `wrangler.toml` (seit dem 03.12.2026, vorher 2.0.0: die alte Test-APK und die Web-Demo 2.0.0 tragen nichts mehr ein – in die Produktion geht 2.0.1, nicht die genehmigte 2.0.0). Das Spiel meldet seine Version selbst: Das hält ehrliche alte Builds fern, schützt aber vor nichts.
2. **Testeinträge löschen** – erst, wenn das Spiel mit der 401-Erkennung (2.0-Audit, unten) im Web und in der App läuft. **Am 03.12.2026 erledigt** (6 Testkonten, 7 Runs, mit dem OK des Nutzers, nach dem Server-Update unten); **vor dem Release noch einmal geprüft** (03.12.2026, 23:06, direkt vor dem Veröffentlichen von 2.0.2): leer, kein zweiter Wipe nötig. **Seit dem Release stehen hier echte Spieler: dieses SQL nie mehr ausführen**; einzelne Konten nur wie unter „Pflege“. Ein älterer Build merkt nicht, dass sein Konto weg ist: Er zeigt weiter den alten Namen ohne Rang und sendet 14 Tage lang ins Leere. Wer so einen Build hat: Einstellungen → „Online-Profil löschen“, dann neu anmelden. Vorher die vergebenen Namen prüfen, falls der Wipe ausfällt (2.0-Audit, Punkt 4).
   ```sql
   DELETE FROM best_scores; DELETE FROM scores; DELETE FROM players; DELETE FROM rate_limits; DELETE FROM rank_buckets; DELETE FROM list_cache;
   ```
3. **Datenschutz:** übernommen. Maßgeblich sind jetzt `datenschutz.html`, `privacy.html` und `konto-loeschen.html` im Hauptverzeichnis (seit dem 2.0-Audit genauer bei Zählern, Sicherungen und Löschen per E-Mail); die Entwürfe in `docs/rangliste/` sind überholt.
4. **Play Console:** Datensicherheit und Kontolöschung nach `store/datensicherheit.md` („Neu in 2.0“). Den IARC-Fragebogen neu einreichen (öffentliche Namen).

## 2.0-Audit (03.12.2026): veröffentlichen in dieser Reihenfolge

Geändert: Namensregeln (Ziffern und Großbuchstaben verstecken kein Wort mehr), Grenzen für endlos lange Fantasie-Runs, Limits für den eigenen Rang und wiederholte Runs, Zähler je IPv6-/64-Netz, ein abgelehnter Request schreibt nichts mehr, der Rang wird nur noch für einen neuen Bestwert gezählt, Löschen nimmt die Zähler mit der Spieler-ID mit, ein stündlicher Cron löscht abgelaufene Zähler.

1. **Gesperrte Spieler aus `best_scores` nehmen** (der Rang zählt jetzt nur noch `best_scores`, ohne Blick auf `players.banned`):
   ```sql
   DELETE FROM best_scores WHERE player_id IN (SELECT player_id FROM players WHERE banned = 1);
   ```
2. **Den Worker veröffentlichen** (`npx wrangler deploy --config backend/wrangler.toml`). Das legt auch den Cron Trigger aus `wrangler.toml` an (stündlich, Minute 17; im Dashboard unter „Settings → Triggers“ prüfen). Alte Spielversionen laufen weiter: gleiche Schnittstelle; ohne neuen Bestwert fehlt im Ergebnis nur der Rang (den nutzt das Spiel nur für den Toast), und über den neuen Limits antwortet der Server mit 429, worauf jeder Build wartet.
3. **Danach das Spiel:** Web (Merge nach `main`, GitHub Pages) und ein neuer App-Build. Erst dann den Test-Wipe aus „Vor dem Release“, Punkt 2.
4. **Vergebene Namen prüfen:** Namen, die vor dem Audit angelegt wurden, prüft niemand nach. Nötig nur, wenn der Test-Wipe („Vor dem Release“, Punkt 2) ausfällt – danach gibt es keine alten Namen mehr; also vor dem Wipe oder gar nicht. Liste holen und mit den neuen Regeln prüfen, Treffer umbenennen (Pflege, unten). In **Git Bash**: Windows PowerShell schreibt mit `>` UTF-16 oder ein BOM, dann liest `JSON.parse` die Datei nicht (das BOM nimmt der zweite Befehl auch so heraus):
   ```bash
   npx wrangler d1 execute void-runners-lb --remote --command "SELECT username FROM players" --json > names.json
   node -e "import('./src/meta/ranking.js').then(({checkName})=>{const r=JSON.parse(require('fs').readFileSync('names.json','utf8').replace(/^﻿/,''));for(const {username} of r[0].results)if(!checkName(username).ok)console.log(username)})"
   ```

## 2.0.1 (Prüfung der Fixes, 03.12.2026): veröffentlichen in dieser Reihenfolge

**Veröffentlicht am 03.12.2026** mit dem OK des Nutzers: Migration 0002 (geprüft: jede Stufe von `rank_buckets` zählte die 5 Bestwerte), dann der Worker (Version `7ae6d12f-9b3e-43e9-b1e5-fe52ca604702`, `MIN_VERSION` 2.0.1, Cron `17 * * * *`), danach der Test-Wipe.

Geändert: Das D1-Gratiskontingent hängt nicht mehr an der Größe der Liste oder an einem Client in einer Schleife (Abschnitt „Gratis-Kontingent“), erfundene Runs über dem 1,25-Fachen der besten ehrlichen Bots werden markiert (Flag 64; bis zur Entscheidung „Streng“ am 03.12.2026 über dem Doppelten), der Namensfilter blockt die gemeldeten normalen Namen nicht mehr.

1. **Zuerst die Datenbank.** Der laufende 2.0.0-Worker arbeitet mit ihr weiter: Er nutzt die neuen Tabellen nicht, und die Trigger zählen auch seine Bestwerte mit.
   ```bash
   npx wrangler d1 execute void-runners-lb --remote --file=backend/migrations/0002_quota.sql
   ```
   Prüfen – bei jedem `w` ist `SUM(n)` die Zahl der Einträge in `best_scores`:
   ```sql
   SELECT w, COUNT(*), SUM(n) FROM rank_buckets GROUP BY w; SELECT COUNT(*) FROM best_scores;
   ```
   Meldet wrangler bei den Triggern „incomplete input“, teilt eine alte Version die Datei an den Semikolons in `BEGIN … END`: mit aktuellem wrangler wiederholen (die Migration darf zweimal laufen).
2. **Dann den Worker** (`npx wrangler deploy --config backend/wrangler.toml`). Andersherum fände der neue Worker `rank_buckets` und `list_cache` nicht: Fehler 500, das Spiel wartet und sendet später.
3. **Alte Spielversionen laufen weiter:** gleiche Schnittstelle. Anders ist nur: Die Antwort auf einen wiederholten Run enthält keine Ränge mehr (kein Build nutzt sie), Liste und eigener Rang gibt es nur noch für Allzeit und die Daily von gestern, heute und morgen (mehr fragt kein Build), und über den Tagesbudgets antwortet der Server mit 429 samt Wartezeit, auf die jeder Build wartet.
4. **Danach das Spiel** (Web und App-Build) mit den Fixes im Client (Postausgang, 401, Version verlorener Runs, eigene Zeile bei 429).

## 2.2 (Wochen-Herausforderung): Server-Update, veröffentlichen in dieser Reihenfolge

**Veröffentlicht am 09.12.2026** mit dem OK des Nutzers: Sicherung (lokal, nie im Repo), Migration 0003 (geprüft: `score_extra` leer, `players`, `scores` und `best_scores` unverändert), dann der Worker (Version `e2ea7fcb-90a0-45b3-aaec-1f2f40731e86`, `MIN_VERSION` 2.0.1, wrangler 4.172.1), Live-Check grün; danach Web-Demo und App 2.2.0. In der Rangliste stehen echte Spieler: nichts leeren.

Neu: Wochen-Runs und Relikt-Runs kommen über einen eigenen Weg, `POST /v2/scores`, mit ihren Merkmalen (`mode`, `week`, `mutators`, `relic`) in der neuen Tabelle `score_extra`. Ein Wochen-Run zählt nur auf der Liste seiner Woche (`weekly-<Montag>`), nie auf Allzeit; ein Relikt-Run zählt auf Allzeit, die Liste zeigt sein Relikt. `POST /v1/scores` lehnt einen Run mit einem dieser Merkmale ab (422 `path`), damit ihn weder ein alter Worker noch ein alter Client als normalen Run auf Allzeit setzt. Liste und eigener Rang gibt es auch für die Woche von letzter, dieser und nächster Woche (UTC, ab Montag 0:00); die Liste einer Woche enthält ihre Zeile des Wochenplans (`plan`). Jede Antwort von `top`, `me` und `scores` trägt `api: 2`: Erst danach sendet das Spiel über `/v2`. `checkRun` und damit das Urteil über jeden v1-Run bleibt wie in 2.1.4 (`tests/fixtures/ranking-verdicts-v1.json`), `MIN_VERSION` bleibt 2.0.1.

Jede Antwort von `top` trägt außerdem `now`, die Zeit der Anfrage (Prüfung M1 vom 09.12.2026). Die Datumsprüfung des Spiels für Daily und Woche las bisher `at`, den Zeitpunkt, zu dem die gespeicherte Liste gebaut wurde – bis zu einer Stunde alt. Kurz nach 00:00 UTC (01:00 Uhr bei uns) stand eine Liste von 23:30 so in einem anderen Tag als ein ehrliches Gerät, und der Start wurde bis zu einer Stunde abgelehnt („Datum oder Uhrzeit deines Geräts stimmt nicht“). Das betrifft die Daily seit 2.1.2. Das Spiel 2.2 nimmt `now` und nur bei einem älteren Worker `at`: Behoben ist es also erst, wenn dieser Worker live ist.

Beurteilt werden Wochen-Runs mit der Grenze der Daily (`WEEKLY_LIMITS`, Faktor 1) und Relikt-Runs mit der normalen Grenze mal `RELIC_LIMITS` (Glasherz und Eine Waffe 1, Sturmfront Punkte 1,1, Zeitdruck Punkte 1,15; gemessen am 09.12.2026, `ARCHITECTURE.md` §38). **Stille steht nicht in `RELIC_LIMITS`:** Ein Stille-Run bekommt 422 `relic`, und das Spiel schickt ihn gar nicht erst (ehrliche Stille-Runs leben bis über 20 Minuten, das Merkmal LONG_RUN hat keinen Faktor). Die Woche kennt der Worker aus dem mitgebündelten Plan (`src/meta/weekplan.js`): Bekommt das Spiel neue Planzeilen, muss der Worker mit demselben Plan vor dem ersten Montag dieser Zeilen live sein, sonst lehnt er deren Runs mit `week` ab.

1. **Zuerst eine Sicherung der Datenbank.** **Befehl vor dem Ausführen prüfen** (`npx wrangler d1 export --help`; nicht mit diesem Stand getestet). Die Datei enthält Spieler-Daten: nur lokal ablegen, nie ins Repo:
   ```bash
   npx wrangler d1 export void-runners-lb --remote --output=lb-backup-vor-2.2.sql
   ```
2. **Dann die Migration.** Sie legt nur `score_extra` und einen Index an und leert `list_cache` (die Listen bauen sich beim nächsten Lesen neu auf, dann mit dem Relikt je Eintrag); keine bestehende Zeile ändert sich, sie darf zweimal laufen. Der laufende 2.1-Worker arbeitet mit ihr weiter, er liest die neue Tabelle nicht:
   ```bash
   npx wrangler d1 execute void-runners-lb --remote --file=backend/migrations/0003_weekly.sql
   ```
   Prüfen – die Tabelle ist da und leer, die anderen sind unverändert:
   ```sql
   SELECT COUNT(*) FROM score_extra; SELECT COUNT(*) FROM players; SELECT COUNT(*) FROM scores; SELECT COUNT(*) FROM best_scores;
   ```
3. **Dann den Worker** (`npx wrangler deploy --config backend/wrangler.toml`). Nie vor der Migration: Die Liste liest `score_extra` (LEFT JOIN), ohne die Tabelle antwortet jede Liste mit Fehler 500 – für jede Version des Spiels –, und auch das Löschen eines Kontos schlägt fehl (es löscht `score_extra` mit).
4. **Danach das Spiel** (Web und App-Build 2.2). Ältere Builds laufen weiter wie bisher: gleiche v1-Schnittstelle, gleiches Urteil; das zusätzliche `api` in den Antworten ignorieren sie.
5. **Prüfen:** `node tools/lb-live-check.mjs`. Er liest nicht nur: Er legt einen Wegwerf-Spieler `QA_…` an, trägt einen Bot-Run ein und löscht beides am Ende wieder. Nicht zweimal hintereinander starten: Am 09.12.2026 meldete ein zweiter Lauf direkt danach „in the all-time list“; vor einem weiteren Lauf `DELETE FROM rate_limits` (siehe oben).

Zurückrollen: Ein 2.1-Worker antwortet auf `/v2` mit 404. Das Spiel 2.2 behält dann Wochen-, Relikt- und Abgrund-Runs in seinem zweiten Postausgang und sendet sie nie über `/v1`, bis der Server wieder `api: 2` sagt. Die Tabelle `score_extra` kann bleiben.

### Der Abgrund (Endlos-Modus, 2.2): mit demselben Worker

Keine eigene Migration und kein eigener Schritt: Der Abgrund kommt mit dem Worker oben. Ein Abgrund-Run geht über `POST /v2/scores` mit `mode: 'abyss'` und seiner Tiefe (`depth`) auf eine eigene Liste für alle Zeit, `abyss`, **nie** auf Allzeit. In `score_extra` steht `mode = 'abyss'`, `week`, `mutators` und `relic` bleiben leer. Liste und eigener Rang: `board=abyss`.

**Der Wert** ist `Tiefe × 10.000 + Sekunden` (die Sekunden höchstens 9.999): Die Tiefe zählt zuerst, bei gleicher Tiefe die längere Zeit. Zurückrechnen: `score / 10000` ist die Tiefe, `score % 10000` die Zeit in Sekunden (Tiefe 14 nach 31:20 ist 141.880).

**Das Urteil** (`checkAbyssRun` in `src/meta/ranking.js`):
- Feste Regeln, sonst 422 `abyss`: Tiefe 1–200, Zeit 1–14.400 s, Zone 4, Heat 0, keine Daily, kein Relikt, keine Woche. Dazu passt die Zeit zur Tiefe (je Tiefe 120 s, `CONFIG.abyss.every`), der Wächter-Sieg zur Tiefe (ab Tiefe 6), die Zahl der Mini-Bosse zur Tiefe, und ein Ausstieg liegt in der ersten Tiefe nach einem Wächter (6, 11, 16 …).
- Passt der Wert nicht zu Tiefe und Zeit: 422 `score`. `version` kommt wie immer nur von `MIN_VERSION`.
- Flags nach `ABYSS_LIMITS`: Kills und Level über die Zeit, länger als 60 Minuten, tiefer als 26 (Flag 128). Für 2.3 neu gemessen am 10.12.2026 mit 300 ehrlichen Bot-Runs (`tools/balance/abyss.mjs`, mit und ohne Pakte): Keiner kam über 0,8 einer Linie, keiner über 2.450 s oder Tiefe 20. Die beiden letzten Grenzen lassen Platz für das letzte Ziel des Spiels, Tiefe 25. (2.2: 80 Minuten, Tiefe 34; gemessen am 09.12.2026, kein Run über 3.658 s oder Tiefe 30.) Ein Flag liegt also gut ein Viertel über dem besten Bot; ein echter Ausnahmespieler kann trotzdem darüber kommen, darum zurückgehaltene Abgrund-Runs wie die anderen ansehen. Umgekehrt vertraut der Server dem Spiel wie bei den anderen Listen: Ein erfundener Run bei Tiefe 30–34 mit passenden Zahlen bekommt kein Flag (Prüfung R3-L1, 09.12.2026). Darum auch einen neuen Spitzenreiter im Abgrund ansehen: Die Abfrage „Zurückgehaltene Abgrund-Runs“ unten zeigt ohne `AND s.flags <> 0` die Spitze mit Tiefe und Zeit.

**An den Server gekoppelt:** `CONFIG.abyss.every`, `block`, `fast` (seit 2.3) und `ABYSS_LIMITS` gehören zum Urteil, der Worker bündelt sie. Seit dem Deploy des Workers von 2.3 (10.12.2026) dürfen sie nur noch lockerer werden: Sonst lehnt der Worker ehrliche Runs älterer Spielversionen ab. Eine Änderung wirkt erst mit einem neuen Worker (Deploy nur mit dem OK des Nutzers).

**Rückweg (Risiko R3):** 2.1.x kennt den Abgrund nicht. Findet es einen von 2.2 gespeicherten Abgrund-Run (Snapshot oder wartender Tod), bucht es ihn als Zone-4-Run: eine Zonen-Bestzeit von 40 Minuten und damit „Auge des Sturms“ samt Skin, dazu ein normaler Run über v1. Ein Notfall-Rollback-Build muss darum `abyss` wie `relic` und `weekly` in `queueOnline` sperren und Abgrund-Snapshots und -Tode verwerfen.

## 2.3 (der verbesserte Abgrund): Server-Update, veröffentlichen in dieser Reihenfolge

**Veröffentlicht am 10.12.2026** mit dem OK des Nutzers: Sicherung (lokal, nie im Repo), dann der Worker (Version `23712d2f-d8a5-46b5-849c-320fe6a1a311`, keine Migration), Live-Check ohne Befund, danach das Spiel (Web-Demo 2.3.0, App 20300 seit 16:06 Uhr im Play Store). Ein weiterer Deploy nur mit dem OK des Nutzers. Entschieden in `PLAN-2.3.md` §8, Nr. 3: Der verbesserte Abgrund ersetzt den alten auf derselben Liste `abyss`, es gibt keine eigene Liste und keine Migration.

- **Abgrund-Runs erst ab 2.3.0** (`ABYSS_MIN_VERSION` in `src/meta/ranking.js`). Ein Abgrund-Run einer älteren Version (2.2.x, dort der leichtere Abgrund) bekommt 422 `abyss`, **nie** `version`. Ein 2.2-Spiel wirft jede 422 still weg (Prüfung R10, 09.12.2026); nur `version` würde dort bei jedem Run das Update erzwingen. Seine beste Tiefe bleibt auf dem Gerät, und Einträge aus 2.2 bleiben auf der Liste stehen. Die Liste nie pauschal leeren.
- **Die Uhr:** je Tiefe 120 s bis Tiefe 10, ab Tiefe 11 100 s (`CONFIG.abyss.fast`; `abyssMinTime` im Urteil). Das ist lockerer als in 2.2.
- **`ABYSS_LIMITS`** sind für 2.3 neu gemessen (10.12.2026; Kills, Level, lange Runs ab 60 Minuten, Tiefen-Flag ab Tiefe 27; Messung in `ARCHITECTURE.md` §41). Die Linien für Kills und Level liegen höher als in 2.2, weil die Horde von der ersten Tiefe an dichter ist; `longRun` und `depthFlag` sind enger, was nur Runs zur Prüfung markiert und nie ablehnt.
- **Lohn und Pakte** gehen nicht an den Server: Ein Abgrund-Run trägt weiter nur Tiefe, Zeit, Kills, Level und Bosse.
- **Alles andere bleibt:** Normale, Daily-, Wochen- und Relikt-Runs jeder Version werden geurteilt wie bisher (`tests/fixtures/ranking-verdicts-v1.json` unverändert). `MIN_VERSION` bleibt 2.0.1.

1. **Zuerst eine Sicherung** wie bei 2.2 (`npx wrangler d1 export void-runners-lb --remote --output=lb-backup-vor-2.3.sql`, nur lokal, nie ins Repo).
2. **Dann den Worker** (`npx wrangler deploy --config backend/wrangler.toml`). Keine Migration.
3. **Prüfen:** `node tools/lb-live-check.mjs` (legt einen Wegwerf-Spieler an und löscht ihn wieder; nicht zweimal hintereinander).
4. **Erst danach das Spiel 2.3** (Web-Demo und App). Kommt das Spiel vor dem Worker, urteilt der alte Worker mit 120 s je Tiefe. Dann lehnt er viele ehrliche 2.3-Runs ab Tiefe 12 mit `abyss` ab, je tiefer, desto mehr, und das Spiel verwirft sie still.

Zwischen dem Worker und dem Update auf 2.3 zählen die Abgrund-Runs von 2.2 nicht, alle anderen Runs schon. **Zurückrollen** auf den Worker von 2.2: Er nimmt 2.2-Abgrund-Runs wieder an, lehnt aber viele ehrliche 2.3-Runs ab Tiefe 12 ab, aus demselben Grund wie in Schritt 4.

## Gratis-Kontingent (seit 2.0.1)

D1 gratis: 5 Mio. gelesene und 100.000 geschriebene Zeilen am Tag, für alle zusammen. Vorher brauchte ein einzelner Client in einer Schleife mehr als das: Der eigene Rang zählte jeden Eintrag davor (bei 1.000 Einträgen ≈ 28,8 Mio. Zeilen am Tag), und Namensprüfungen schrieben ≈ 260.000 Zähler-Zeilen.

- **Rang:** eine Summe über `rank_buckets` (Einträge je 10.000-, 1.000-, 100- und 10-Punkte-Bereich, je Stufe höchstens etwa zehn Zeilen) und eine Einzelzählung nur im eigenen 10-Punkte-Bereich. Am Ende einer Liste mit 100.000 Einträgen ≈ 140 Zeilen. Exakt; erst ab über 50 Einträgen vor einem im selben 10-Punkte-Bereich wird dieser Teil geschätzt.
- **Liste:** ein Schnappschuss je Board (`list_cache`), den die Trigger bei jeder Änderung, die ihn erreicht, leeren – auch bei SQL von Hand. Neu gelesen wird er nach einer solchen Änderung, spätestens nach einer Stunde.
- **Im Speicher des Workers, ohne Zeile:** Namensprüfung 2/s und 30/min je Netz, Listen 60/min je Netz, Runs 30/min, Wiederholungen 10/min, ein Ergebnis je 20 s, eigener Rang 20/min je Spieler. Antworten für den eigenen Rang und wiederholte Runs hält er eine Minute, das Konto für Lesezugriffe 30 s. Das gilt je Isolate (Instanz); gebunden wird das Kontingent durch die Budgets unten.
- **In D1 gezählt (`rate_limits`):** Anmeldungen 5 je Netz und Stunde, Ergebnisse 300 je Spieler und Tag und 300 je Netz und Tag, gezählte Ränge 150 je Spieler und Tag und 600 je Netz und Tag. Eine Ablehnung schreibt nichts und wird im Speicher gemerkt, danach liest sie auch keine Zeile mehr. Ergebnis und gezählter Rang haben je ein Budget für Spieler und Netz: beide werden zuerst gelesen und nur gezählt, wenn beide Platz haben (`allowAll`; 2.0.1 Review: vorher zählte eine Anfrage, die das Netz-Budget ablehnte, beim Spieler weiter – 120 Schlüssel an einem Netz schrieben so die Hälfte der freien Schreibzugriffe eines Tages).

Gemessen in `tests/lb-backend.test.mjs` auf einer Liste mit 100.000 Einträgen, je ein Tag (Anteil am Tageskontingent):

| Client | gelesen | geschrieben |
|---|---|---|
| ein Schlüssel fragt in einer Schleife seinen Rang ab, ganz unten in der Liste (der Fall aus der Prüfung) | 0,8 % | 0,3 % |
| ein Schlüssel schickt denselben Run immer wieder | 0,2 % | 0,0 % |
| ein Netz prüft Namen, so schnell es darf | 1,7 % | 0 % |
| ein Netz lädt beide Listen in einer Schleife | 0,4 % | 0,1 % |
| ein Netz mit 5 neuen Schlüsseln pro Stunde, neuen Bestwerten an der Spitze, Rang und Listen | 3,6 % | 6,6 % |
| Obergrenze für ein Netz: alle Budgets voll, dazu 100.000 Anfragen | 17 % | 8 % |

**Was kein Code verhindert:** Der Worker selbst hat im Gratis-Tarif 100.000 Anfragen am Tag, abgelehnte eingeschlossen. Ein Client mit etwa einer Anfrage pro Sekunde verbraucht sie; dann antwortet Cloudflare bis 0:00 UTC allen mit einem Fehler, und das Spiel sendet später. Dagegen hilft nur etwas bei Cloudflare selbst, vor dem Worker (eine Rate-Limiting-Regel; sie braucht eine eigene Domain statt `workers.dev`, die Bedingungen des Tarifs vorher prüfen).

## Pflege

- **Auffällige Ergebnisse** (`scores.flags > 0`) prüfen. Im D1-Dashboard: `SELECT * FROM scores WHERE flags <> 0`. Sie stehen in keiner Liste, bleiben aber gespeichert (beim Besitzer, bis er sein Konto löscht); nichts löscht sie von selbst.
  - Ein Ergebnis freigeben: die Flags auf 0 setzen und den Bestwert eintragen, wie im Worker. Rang-Zähler und Listen halten die Trigger aktuell. Seit 2.2 entscheidet `score_extra` über die Liste: Ein Wochen-Run (`mode = 'weekly'`) gehört **nie** auf Allzeit, nur auf `'weekly-' || week`; ein Relikt-Run (`mode = 'relic'`) bleibt auf Allzeit (die Liste zeigt sein Relikt); ein Abgrund-Run (`mode = 'abyss'`) gehört **nie** auf Allzeit, nur auf `abyss`; ein Daily-Run zählt auf Allzeit **und** auf seiner Tagesliste. Die drei Abfragen unten wählen die Listen darum selbst. Bei einem noch gesperrten Spieler setzen sie nur die Flags zurück: Sein Eintrag zählte sonst beim Rang der anderen mit, obwohl die Liste ihn ausblendet; auf seine Listen kommt der Run beim Entsperren. Jedes `?` ist dieselbe `score_id` (`tests/lb-backend.test.mjs` führt genau diesen Block aus):
    ```sql
    -- Freigeben: jedes ? ist die score_id
    UPDATE scores SET flags = 0 WHERE score_id = ?;
    -- Allzeit; ein Wochen-Run nur auf seine Woche, ein Abgrund-Run nur auf den Abgrund, beide nie auf Allzeit
    INSERT INTO best_scores (board, player_id, best_score, best_at, score_id, zone, character)
      SELECT CASE WHEN x.mode = 'abyss' THEN 'abyss' ELSE COALESCE('weekly-' || x.week, 'alltime') END, s.player_id, s.score, s.created_at, s.score_id, s.zone, s.character
      FROM scores s LEFT JOIN score_extra x ON x.score_id = s.score_id WHERE s.score_id = ?
      AND EXISTS (SELECT 1 FROM players p WHERE p.player_id = s.player_id AND p.banned = 0)
      ON CONFLICT (board, player_id) DO UPDATE SET best_score = excluded.best_score, best_at = excluded.best_at,
      score_id = excluded.score_id, zone = excluded.zone, character = excluded.character WHERE excluded.best_score > best_scores.best_score;
    -- ein Daily-Run zählt dazu auf seiner Tagesliste (bei jedem anderen Run trägt das nichts ein)
    INSERT INTO best_scores (board, player_id, best_score, best_at, score_id, zone, character)
      SELECT 'daily-' || s.daily_day, s.player_id, s.score, s.created_at, s.score_id, s.zone, s.character
      FROM scores s WHERE s.score_id = ? AND s.daily_day IS NOT NULL
      AND EXISTS (SELECT 1 FROM players p WHERE p.player_id = s.player_id AND p.banned = 0)
      ON CONFLICT (board, player_id) DO UPDATE SET best_score = excluded.best_score, best_at = excluded.best_at,
      score_id = excluded.score_id, zone = excluded.zone, character = excluded.character WHERE excluded.best_score > best_scores.best_score;
    ```
    Welche Runs Wochen-Runs sind: `SELECT s.score_id, x.week, x.mutators FROM scores s JOIN score_extra x ON x.score_id = s.score_id WHERE x.mode = 'weekly' AND s.flags <> 0`. Die Liste einer Woche zeigt der Worker nur bis eine Woche nach ihrem Ende.
    Zurückgehaltene Abgrund-Runs mit Tiefe und Zeit aus dem Wert (`tests/lb-backend.test.mjs` führt auch diesen Block aus):
    ```sql
    -- Abgrund-Runs: die zurückgehaltenen, mit Tiefe und Sekunden
    SELECT s.score_id, s.score / 10000 AS tiefe, s.score % 10000 AS sekunden, s.kills, s.level, s.extracted, s.flags
      FROM scores s JOIN score_extra x ON x.score_id = s.score_id WHERE x.mode = 'abyss' AND s.flags <> 0 ORDER BY s.score DESC;
    ```
  - Die Bits stehen in `FLAG` in `src/meta/ranking.js`, das Bit des Abgrunds daneben in `ABYSS_FLAG` (`flags` ist ein Bitfeld für beide):
    - 1: zu viele Kills pro Minute
    - 2: Level zu hoch für die Zeit
    - 4: Boss zur falschen Zeit
    - 8: Extraktion ohne offenes Portal
    - 16: Uhr in der Zukunft
    - 32: länger als 20 Minuten (`LIMITS.longRun`)
    - 64: mehr als das 1,25-Fache der Punkte, die die besten ehrlichen Bots zu dieser Zeit und Heat hatten (`ENVELOPE`, seit 2.0.1)
    - 128: tiefer als Tiefe 26 (`ABYSS_FLAG.DEPTH`, Grenze `ABYSS_LIMITS.depthFlag`, nur Abgrund-Runs, seit 2.2; bis zum Worker von 2.3: 34)
  - Bei Abgrund-Runs messen 1 und 2 an den Linien `ABYSS_LIMITS.killsAt` und `levelAt` und 32 an 60 Minuten (`longRun`; bis zum Worker von 2.3: 80). 4, 8 und 64 kommen dort nicht vor: Wächter, Ausstieg und Wert sind feste Regeln, ein Verstoß wird abgelehnt (422 `abyss` bzw. `score`).
  - Kills wachsen bis 15:00 mit t², danach linear bis 20:00 (`LIMITS.horizon`, `longRun`), das Level nur bis 15:00. Seit 2.0.1 haben auch die Punkte eine Grenze, seit der Entscheidung „Streng“ (03.12.2026) das 1,25-Fache der besten ehrlichen Bots zu dieser Zeit und Heat (gemessen mit `node tools/ranking-envelope.mjs`), höchstens 125.000 (Daily 57.500). Das beste ehrliche Ergebnis lag bei 96.369 (Daily 43.982), ehrliche Bot-Runs kommen auf höchstens das 1,10-Fache. **Darüber wird alles zurückgehalten, auch ein echter Ausnahmespieler:** Die Liste oben darum regelmäßig ansehen (etwa einmal die Woche) und echte Ergebnisse freigeben; erfundene bleiben zurückgehalten, der Spieler wird notfalls gesperrt.
- **Sperren** – beides, sonst zählt der Eintrag beim Rang der anderen weiter mit (Rang-Zähler und Listen folgen über die Trigger von selbst):
  ```sql
  UPDATE players SET banned = 1 WHERE username = ?;
  DELETE FROM best_scores WHERE player_id = (SELECT player_id FROM players WHERE username = ?);
  ```
  Die Person verschwindet aus den Listen und kann nichts mehr einreichen. **Entsperren:** `banned = 0` und je Liste ihr bester freigegebener Run (`flags = 0`) neu eintragen. Seit 2.2 wählt die Abfrage für Allzeit nie einen Wochen-Run (sonst stünde er auf seiner Woche, und der Allzeit-Bestwert fehlte), für jede Woche nur ihre Wochen-Runs, für den Abgrund nur Abgrund-Runs (nie auf Allzeit) und für jeden Tag nur seine Daily-Runs. Jedes `?` ist dieselbe `player_id` (`SELECT player_id FROM players WHERE username = '…'`; `tests/lb-backend.test.mjs` führt genau diesen Block aus):
  ```sql
  -- Entsperren: jedes ? ist die player_id
  UPDATE players SET banned = 0 WHERE player_id = ?;
  -- je Liste der beste freigegebene Run (bei Gleichstand der frühere, wie im Worker)
  INSERT INTO best_scores (board, player_id, best_score, best_at, score_id, zone, character)
    SELECT board, player_id, score, created_at, score_id, zone, character FROM (
      SELECT r.*, ROW_NUMBER() OVER (PARTITION BY r.board ORDER BY r.score DESC, r.created_at ASC, r.score_id ASC) AS k FROM (
        SELECT CASE WHEN x.mode = 'abyss' THEN 'abyss' ELSE COALESCE('weekly-' || x.week, 'alltime') END AS board, s.player_id, s.score, s.created_at, s.score_id, s.zone, s.character
          FROM scores s LEFT JOIN score_extra x ON x.score_id = s.score_id WHERE s.player_id = ? AND s.flags = 0
        UNION ALL
        SELECT 'daily-' || s.daily_day, s.player_id, s.score, s.created_at, s.score_id, s.zone, s.character
          FROM scores s WHERE s.player_id = ? AND s.flags = 0 AND s.daily_day IS NOT NULL
      ) r
    ) WHERE k = 1
    ON CONFLICT (board, player_id) DO NOTHING;
  ```
- **Umbenennen (Moderation):**
  ```sql
  UPDATE players SET username = ?, normalized_username = lower(?) WHERE player_id = ?;
  ```
- **Löschen** geht im Spiel (Einstellungen → „Online-Profil löschen“) oder per `DELETE /v1/players/me`. Es entfernt das Konto, alle Ergebnisse (seit 2.2 auch ihre Zeilen in `score_extra`) und die Zähler mit der Spieler-ID.
- **Löschen per E-Mail** (`konto-loeschen.html`): nur mit dem Spieler-Code (die ersten 8 Zeichen der Spieler-ID ohne Bindestriche, groß geschrieben) oder Angaben, die auf keiner Liste stehen – der Name ist öffentlich, die Bestwerte (Allzeit, Daily und seit 2.2 Woche und Abgrund, mit Tag bzw. Woche und Punkten; im Wert des Abgrunds steckt die Dauer auf die Sekunde) auch. Also nach Runs fragen, die **nie** ein Bestwert waren – auch kein früherer, der stand eine Zeit lang in der Liste: die genauen Punkte eines solchen Runs oder die genaue Dauer (auf die Sekunde) von zwei. Runner, Zone und ungefähres Datum reichen nicht, sie lassen sich raten (3 Runner × 4 Zonen; 2.0.1 Review). Das Konto zum Code finden:
  ```sql
  SELECT player_id, username, created_at FROM players WHERE upper(substr(replace(player_id, '-', ''), 1, 8)) = ?;
  ```
  Ohne Code die Angaben mit `scores` vergleichen, nicht mit `best_scores`: die Runs, die nie in einer Liste standen – zurückgehaltene (`flags` ≠ 0) und solche, vor denen schon ein mindestens so guter Run lag (bei einem Daily auch einer desselben Tages). Seit 2.2: Ein Wochen-Run stand nur auf der Liste seiner Woche, also zählt dort nur ein früherer, mindestens so guter Wochen-Run derselben Woche; ebenso ein Abgrund-Run nur auf dem Abgrund (ein früherer, mindestens so guter Abgrund-Run). Für Allzeit zählen beide nicht mit (die Spalten `mode` und `week` zeigen, welcher Run einer war). Der Name wird ohne Groß- und Kleinschreibung verglichen (`tests/lb-backend.test.mjs` führt diesen Block aus):
  ```sql
  SELECT s.created_at, s.score, s.time_s, s.zone, s.character, x.mode, x.week FROM scores s JOIN players p ON p.player_id = s.player_id
  LEFT JOIN score_extra x ON x.score_id = s.score_id
  WHERE p.normalized_username = lower(?) AND (s.flags <> 0 OR (CASE WHEN x.mode = 'abyss'
    THEN EXISTS (SELECT 1 FROM scores e JOIN score_extra ex ON ex.score_id = e.score_id WHERE e.player_id = s.player_id AND e.flags = 0 AND ex.mode = 'abyss' AND e.created_at < s.created_at AND e.score >= s.score)
    WHEN x.week IS NOT NULL
    THEN EXISTS (SELECT 1 FROM scores e JOIN score_extra ex ON ex.score_id = e.score_id WHERE e.player_id = s.player_id AND e.flags = 0 AND ex.week = x.week AND e.created_at < s.created_at AND e.score >= s.score)
    ELSE EXISTS (SELECT 1 FROM scores e LEFT JOIN score_extra ex ON ex.score_id = e.score_id WHERE e.player_id = s.player_id AND e.flags = 0 AND ex.week IS NULL AND COALESCE(ex.mode, '') <> 'abyss' AND e.created_at < s.created_at AND e.score >= s.score)
      AND (s.daily_day IS NULL OR EXISTS (SELECT 1 FROM scores e WHERE e.player_id = s.player_id AND e.flags = 0 AND e.daily_day = s.daily_day AND e.created_at < s.created_at AND e.score >= s.score))
    END))
  ORDER BY s.created_at DESC LIMIT 30;
  ```
  Dann wie der Worker löschen (`?` = die `player_id`):
  ```sql
  DELETE FROM best_scores WHERE player_id = ?; DELETE FROM score_extra WHERE score_id IN (SELECT score_id FROM scores WHERE player_id = ?);
  DELETE FROM scores WHERE player_id = ?;
  DELETE FROM rate_limits WHERE bucket LIKE '%:' || ? || ':%'; DELETE FROM players WHERE player_id = ?;
  ```
  Das Gerät merkt es bei seiner nächsten Anfrage (401) und bietet die Anmeldung wieder an.
