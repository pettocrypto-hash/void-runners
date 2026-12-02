-- VOID RUNNERS global leaderboard – Cloudflare D1 (SQLite). PLAN-LEADERBOARD.md §2.
-- Apply: npx wrangler d1 execute void-runners-lb --remote --file=backend/schema.sql (L6, your account)
-- Every statement is idempotent (IF NOT EXISTS); a later change adds a new file, never edits this one.

PRAGMA foreign_keys = ON;

-- One row per device identity. key_hash = SHA-256 of the device key (the key itself never leaves
-- the device except in the Authorization header over HTTPS). The public name is its own column,
-- normalized_username (lower case) makes „NeoRunner“ and „neorunner“ the same name.
CREATE TABLE IF NOT EXISTS players (
  player_id TEXT PRIMARY KEY,
  key_hash TEXT NOT NULL UNIQUE,
  username TEXT NOT NULL,
  normalized_username TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL,
  renamed_at INTEGER,
  banned INTEGER NOT NULL DEFAULT 0
);

-- Every judged run (not only the best): seasons, daily lists or replays can be added later
-- without a rebuild. flags > 0 = suspicious (ranking.js FLAG), kept out of the lists until reviewed.
CREATE TABLE IF NOT EXISTS scores (
  score_id INTEGER PRIMARY KEY AUTOINCREMENT,
  player_id TEXT NOT NULL REFERENCES players(player_id) ON DELETE CASCADE,
  run_id TEXT NOT NULL,
  score INTEGER NOT NULL,
  zone INTEGER NOT NULL,
  character TEXT NOT NULL,
  heat INTEGER NOT NULL,
  time_s REAL NOT NULL,
  kills INTEGER NOT NULL,
  level INTEGER NOT NULL,
  mini_bosses INTEGER NOT NULL,
  boss INTEGER NOT NULL,
  extracted INTEGER NOT NULL,
  daily_day TEXT,
  version TEXT NOT NULL,
  flags INTEGER NOT NULL DEFAULT 0,
  ended_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  UNIQUE (player_id, run_id)
);
CREATE INDEX IF NOT EXISTS scores_flagged ON scores (flags) WHERE flags <> 0;

-- The best visible score per board ('alltime', 'daily-YYYY-MM-DD') and player. Rank = position in
-- (best_score DESC, best_at ASC, player_id ASC): on a tie the earlier record wins, then the id.
CREATE TABLE IF NOT EXISTS best_scores (
  board TEXT NOT NULL,
  player_id TEXT NOT NULL REFERENCES players(player_id) ON DELETE CASCADE,
  best_score INTEGER NOT NULL,
  best_at INTEGER NOT NULL,
  score_id INTEGER NOT NULL,
  zone INTEGER NOT NULL,
  character TEXT NOT NULL,
  PRIMARY KEY (board, player_id)
);
CREATE INDEX IF NOT EXISTS best_rank ON best_scores (board, best_score DESC, best_at ASC, player_id ASC);

-- Fixed-window counters (bucket = '<kind>:<who>:<window>'); expired rows are swept now and then.
CREATE TABLE IF NOT EXISTS rate_limits (
  bucket TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  expires INTEGER NOT NULL
);
