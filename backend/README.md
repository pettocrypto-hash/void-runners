# Backend: globales Leaderboard (Cloudflare Workers + D1)

Plan und Entscheidungen stehen in [`PLAN-LEADERBOARD.md`](../PLAN-LEADERBOARD.md). Hier liegt der Server-Code:

| Datei | Inhalt |
|---|---|
| `src/worker.js` | der Worker: Schnittstellen `/v1/…`, Anmeldung per Geräteschlüssel, Rangvergabe, Rate-Limits, CORS |
| `schema.sql` | die Tabellen in D1 (SQLite) |
| `wrangler.toml` | Worker-Einstellungen, **ohne Geheimnisse** |
| `../src/meta/ranking.js` | Regeln, die Spiel und Server teilen: Namen, Sperrliste, Punkteformel, Plausibilität |

Getestet wird ohne Konto:
- Die Tests `tests/lb-backend.test.mjs` und `tests/ranking.test.mjs` laufen mit `npm test`. Sie nutzen eine echte SQLite-Datenbank (`tools/d1-sqlite.mjs` mit `node:sqlite`, denn D1 ist SQLite).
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
4. Die Tabellen anlegen:
   ```bash
   npx wrangler d1 execute void-runners-lb --remote --file=backend/schema.sql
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

1. **Mindestversion:** `MIN_VERSION = "2.0.0"` in `wrangler.toml`. Die Testversionen tragen noch 1.1.2, darum steht dort gerade `"1.1.2"`. Danach neu veröffentlichen.
2. **Testeinträge löschen:**
   ```sql
   DELETE FROM best_scores; DELETE FROM scores; DELETE FROM players; DELETE FROM rate_limits;
   ```
3. **Datenschutz:** den Abschnitt aus `docs/rangliste/datenschutz-rangliste.md` in `datenschutz.html` übernehmen und `docs/rangliste/konto-loeschen.html` als öffentliche Seite. Vorher durchsehen.
4. **Play Console:** Datensicherheit und Kontolöschung nach `docs/rangliste/play-datensicherheit.md`.

## Pflege

- **Auffällige Ergebnisse** (`scores.flags > 0`) prüfen. Im D1-Dashboard: `SELECT * FROM scores WHERE flags <> 0`.
  - Ein Ergebnis freigeben: Die Flags auf 0 setzen und den Bestwert neu berechnen.
    ```sql
    UPDATE scores SET flags = 0 WHERE score_id = ?;
    ```
    Danach ein eigenes `INSERT … ON CONFLICT` in `best_scores`, wie im Worker.
  - Die Bits stehen in `FLAG` in `src/meta/ranking.js`:
    - 1: zu viele Kills pro Minute
    - 2: Level zu hoch für die Zeit
    - 4: Boss zur falschen Zeit
    - 8: Extraktion ohne offenes Portal
    - 16: Uhr in der Zukunft
- **Sperren:**
  ```sql
  UPDATE players SET banned = 1 WHERE username = ?;
  ```
  Die Person verschwindet aus den Listen und kann nichts mehr einreichen.
- **Umbenennen (Moderation):**
  ```sql
  UPDATE players SET username = ?, normalized_username = lower(?) WHERE player_id = ?;
  ```
- **Löschen** geht im Spiel (Einstellungen → „Online-Profil löschen“) oder per `DELETE /v1/players/me`. Es entfernt das Konto und alle Ergebnisse.
