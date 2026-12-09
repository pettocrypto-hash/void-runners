-- VOID RUNNERS leaderboard, 2.2 C (weekly challenge, PLAN-2.2.md §3): weekly and relic runs (POST /v2/scores).
-- Apply AFTER a backup and BEFORE the 2.2 worker (order: backend/README.md, „2.2: Server-Update“):
--   npx wrangler d1 execute void-runners-lb --remote --file=backend/migrations/0003_weekly.sql
-- Repeatable and safe on the live database: only CREATE … IF NOT EXISTS and an emptied list cache. No ALTER, no
-- existing row changes (players, scores, best_scores, rank_buckets stay as they are – tests/lb-backend.test.mjs runs
-- it twice on a filled database). The 2.1 worker keeps working on it: it never reads the new table.

-- The markers of a run that came over /v2: mode 'weekly' (week = its Monday, mutators = the JSON list of the plan
-- row's mutator ids) or 'relic' (relic = its id). A run without a row here is a v1 run (normal or daily). Its board
-- follows from it: a weekly run counts only on 'weekly-' || week, never on 'alltime'; a relic run on 'alltime'.
-- Deleted with the account (DELETE /v1/players/me deletes it before scores) and with its score row.
CREATE TABLE IF NOT EXISTS score_extra (
  score_id INTEGER PRIMARY KEY REFERENCES scores(score_id) ON DELETE CASCADE,
  mode TEXT NOT NULL,
  week TEXT,
  mutators TEXT,
  relic TEXT
);
-- moderation by week (backend/README.md „Pflege“)
CREATE INDEX IF NOT EXISTS score_extra_week ON score_extra (week);

-- The stored top lists (list_cache) have no relic per entry yet: the next read rebuilds each of them.
DELETE FROM list_cache;
