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
