# Backend: globales Leaderboard (Cloudflare Workers + D1)

Plan und Entscheidungen stehen in [`PLAN-LEADERBOARD.md`](../PLAN-LEADERBOARD.md). Hier liegt der Server-Code:

| Datei | Inhalt |
|---|---|
| `src/worker.js` | der Worker: Schnittstellen `/v1/…`, Anmeldung per Geräteschlüssel, Rangvergabe, Rate-Limits, CORS |
| `schema.sql` | die Tabellen in D1 (SQLite), Stand 2.0.0 |
| `migrations/0002_quota.sql` | 2.0.1: Rang-Zähler je Punktebereich, Listen-Schnappschuss, Index für das Löschen (Trigger halten beides aktuell) |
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
  - Ein Ergebnis freigeben: die Flags auf 0 setzen und den Bestwert eintragen, wie im Worker (für eine Daily `'daily-' || daily_day` statt `'alltime'`). Rang-Zähler und Listen halten die Trigger aktuell.
    ```sql
    UPDATE scores SET flags = 0 WHERE score_id = ?;
    INSERT INTO best_scores (board, player_id, best_score, best_at, score_id, zone, character)
      SELECT 'alltime', player_id, score, created_at, score_id, zone, character FROM scores WHERE score_id = ?
      ON CONFLICT (board, player_id) DO UPDATE SET best_score = excluded.best_score, best_at = excluded.best_at,
      score_id = excluded.score_id, zone = excluded.zone, character = excluded.character WHERE excluded.best_score > best_scores.best_score;
    ```
  - Die Bits stehen in `FLAG` in `src/meta/ranking.js`:
    - 1: zu viele Kills pro Minute
    - 2: Level zu hoch für die Zeit
    - 4: Boss zur falschen Zeit
    - 8: Extraktion ohne offenes Portal
    - 16: Uhr in der Zukunft
    - 32: länger als 20 Minuten (`LIMITS.longRun`)
    - 64: mehr als das 1,25-Fache der Punkte, die die besten ehrlichen Bots zu dieser Zeit und Heat hatten (`ENVELOPE`, seit 2.0.1)
  - Kills wachsen bis 15:00 mit t², danach linear bis 20:00 (`LIMITS.horizon`, `longRun`), das Level nur bis 15:00. Seit 2.0.1 haben auch die Punkte eine Grenze, seit der Entscheidung „Streng“ (03.12.2026) das 1,25-Fache der besten ehrlichen Bots zu dieser Zeit und Heat (gemessen mit `node tools/ranking-envelope.mjs`), höchstens 125.000 (Daily 57.500). Das beste ehrliche Ergebnis lag bei 96.369 (Daily 43.982), ehrliche Bot-Runs kommen auf höchstens das 1,10-Fache. **Darüber wird alles zurückgehalten, auch ein echter Ausnahmespieler:** Die Liste oben darum regelmäßig ansehen (etwa einmal die Woche) und echte Ergebnisse freigeben; erfundene bleiben zurückgehalten, der Spieler wird notfalls gesperrt.
- **Sperren** – beides, sonst zählt der Eintrag beim Rang der anderen weiter mit (Rang-Zähler und Listen folgen über die Trigger von selbst):
  ```sql
  UPDATE players SET banned = 1 WHERE username = ?;
  DELETE FROM best_scores WHERE player_id = (SELECT player_id FROM players WHERE username = ?);
  ```
  Die Person verschwindet aus den Listen und kann nichts mehr einreichen. Entsperren: `banned = 0` und die Bestwerte aus `scores` (`flags = 0`) neu eintragen, wie oben beim Freigeben.
- **Umbenennen (Moderation):**
  ```sql
  UPDATE players SET username = ?, normalized_username = lower(?) WHERE player_id = ?;
  ```
- **Löschen** geht im Spiel (Einstellungen → „Online-Profil löschen“) oder per `DELETE /v1/players/me`. Es entfernt das Konto, alle Ergebnisse und die Zähler mit der Spieler-ID.
- **Löschen per E-Mail** (`konto-loeschen.html`): nur mit dem Spieler-Code (die ersten 8 Zeichen der Spieler-ID ohne Bindestriche, groß geschrieben) oder Angaben, die auf keiner Liste stehen – der Name ist öffentlich, die Bestwerte (Allzeit und Daily, mit Tag und Punkten) auch. Also nach Runs fragen, die **nie** ein Bestwert waren – auch kein früherer, der stand eine Zeit lang in der Liste: die genauen Punkte eines solchen Runs oder die genaue Dauer (auf die Sekunde) von zwei. Runner, Zone und ungefähres Datum reichen nicht, sie lassen sich raten (3 Runner × 4 Zonen; 2.0.1 Review). Das Konto zum Code finden:
  ```sql
  SELECT player_id, username, created_at FROM players WHERE upper(substr(replace(player_id, '-', ''), 1, 8)) = ?;
  ```
  Ohne Code die Angaben mit `scores` vergleichen, nicht mit `best_scores`: die Runs, die nie in einer Liste standen – zurückgehaltene (`flags` ≠ 0) und solche, vor denen schon ein mindestens so guter Run lag (bei einem Daily auch einer desselben Tages). Der Name wird ohne Groß- und Kleinschreibung verglichen:
  ```sql
  SELECT s.created_at, s.score, s.time_s, s.zone, s.character FROM scores s JOIN players p ON p.player_id = s.player_id
  WHERE p.normalized_username = lower(?) AND (s.flags <> 0 OR (
    EXISTS (SELECT 1 FROM scores e WHERE e.player_id = s.player_id AND e.flags = 0 AND e.created_at < s.created_at AND e.score >= s.score)
    AND (s.daily_day IS NULL OR EXISTS (SELECT 1 FROM scores e WHERE e.player_id = s.player_id AND e.flags = 0 AND e.daily_day = s.daily_day AND e.created_at < s.created_at AND e.score >= s.score))))
  ORDER BY s.created_at DESC LIMIT 30;
  ```
  Dann wie der Worker löschen (`?` = die `player_id`):
  ```sql
  DELETE FROM best_scores WHERE player_id = ?; DELETE FROM scores WHERE player_id = ?;
  DELETE FROM rate_limits WHERE bucket LIKE '%:' || ? || ':%'; DELETE FROM players WHERE player_id = ?;
  ```
  Das Gerät merkt es bei seiner nächsten Anfrage (401) und bietet die Anmeldung wieder an.
