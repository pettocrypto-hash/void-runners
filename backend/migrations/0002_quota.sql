-- VOID RUNNERS leaderboard, 2.0.1 audit: the free D1 quota (5 million rows read, 100.000 written a
-- day – for everyone together) no longer depends on the size of a board or on one looping client.
-- Apply AFTER schema.sql and BEFORE the 2.0.1 worker (order: backend/README.md):
--   npx wrangler d1 execute void-runners-lb --remote --file=backend/migrations/0002_quota.sql
-- Idempotent: a second run changes nothing (the counts are taken from best_scores again). The worker
-- of 2.0.0 keeps working on it – the triggers keep the new tables right for its writes as well.

-- How many entries each board has per score range. Before, a rank counted every entry ahead of the
-- player (a player near the bottom of 100.000 read 100.000 rows); now it sums at most about ten rows
-- per level and counts one by one only inside the player's own 10-point range. w = 0: the board's
-- total (b = 0); w = 10000, 1000, 100, 10: the entries with best_score / w = b (integer division).
CREATE TABLE IF NOT EXISTS rank_buckets (
  board TEXT NOT NULL,
  w INTEGER NOT NULL,
  b INTEGER NOT NULL,
  n INTEGER NOT NULL,
  PRIMARY KEY (board, w, b)
) WITHOUT ROWID;

-- The served top list per board (the JSON of GET /v1/leaderboard/top): one row read instead of 100
-- entries and their players, in every Worker isolate. The triggers below empty it (body '', at = 0,
-- floor 0, a new gen) whenever a change can reach it – the worker's and every statement by hand alike (a ban, a
-- rename, a deletion: the old name is gone from it at once) –, the next read rebuilds it. floor: the
-- lowest score in it (0 below 100 entries), a best below it cannot change the list; an emptied one
-- has none (2.0.1 review: after a deletion the real 100th can lie below the old floor, and a best
-- between the two that came while a rebuild read the list left it out of the stored one). gen: a
-- rebuild that saw an older state is dropped.
CREATE TABLE IF NOT EXISTS list_cache (
  board TEXT PRIMARY KEY,
  body TEXT NOT NULL,
  floor INTEGER NOT NULL,
  at INTEGER NOT NULL,
  gen INTEGER NOT NULL DEFAULT 0
) WITHOUT ROWID;

-- Deleting an account (DELETE /v1/players/me, a ban by hand) read the whole of best_scores to find
-- the player's rows: the primary key starts with the board.
CREATE INDEX IF NOT EXISTS best_player ON best_scores (player_id);

CREATE TRIGGER IF NOT EXISTS best_scores_rank_ins AFTER INSERT ON best_scores BEGIN
  INSERT INTO rank_buckets (board, w, b, n) VALUES (NEW.board, 0, 0, 1), (NEW.board, 10000, NEW.best_score / 10000, 1),
    (NEW.board, 1000, NEW.best_score / 1000, 1), (NEW.board, 100, NEW.best_score / 100, 1), (NEW.board, 10, NEW.best_score / 10, 1)
    ON CONFLICT (board, w, b) DO UPDATE SET n = n + 1;
  UPDATE list_cache SET body = '', at = 0, floor = 0, gen = gen + 1 WHERE board = NEW.board AND floor <= NEW.best_score;
END;

CREATE TRIGGER IF NOT EXISTS best_scores_rank_del AFTER DELETE ON best_scores BEGIN
  UPDATE rank_buckets SET n = n - 1 WHERE board = OLD.board AND w = 0 AND b = 0;
  UPDATE rank_buckets SET n = n - 1 WHERE board = OLD.board AND w = 10000 AND b = OLD.best_score / 10000;
  UPDATE rank_buckets SET n = n - 1 WHERE board = OLD.board AND w = 1000 AND b = OLD.best_score / 1000;
  UPDATE rank_buckets SET n = n - 1 WHERE board = OLD.board AND w = 100 AND b = OLD.best_score / 100;
  UPDATE rank_buckets SET n = n - 1 WHERE board = OLD.board AND w = 10 AND b = OLD.best_score / 10;
  UPDATE list_cache SET body = '', at = 0, floor = 0, gen = gen + 1 WHERE board = OLD.board AND floor <= OLD.best_score;
END;

-- a new best: out of its old ranges, into the new ones (each level only when it changes; the worker
-- never moves a row to another board, by hand that counts like a deletion and an insert)
CREATE TRIGGER IF NOT EXISTS best_scores_rank_upd AFTER UPDATE OF board, best_score ON best_scores BEGIN
  UPDATE rank_buckets SET n = n - 1 WHERE board = OLD.board AND w = 0 AND b = 0 AND OLD.board <> NEW.board;
  INSERT INTO rank_buckets (board, w, b, n) SELECT NEW.board, 0, 0, 1 WHERE OLD.board <> NEW.board
    ON CONFLICT (board, w, b) DO UPDATE SET n = n + 1;
  UPDATE rank_buckets SET n = n - 1 WHERE board = OLD.board AND w = 10000 AND b = OLD.best_score / 10000
    AND (OLD.board <> NEW.board OR OLD.best_score / 10000 <> NEW.best_score / 10000);
  INSERT INTO rank_buckets (board, w, b, n) SELECT NEW.board, 10000, NEW.best_score / 10000, 1
    WHERE OLD.board <> NEW.board OR OLD.best_score / 10000 <> NEW.best_score / 10000 ON CONFLICT (board, w, b) DO UPDATE SET n = n + 1;
  UPDATE rank_buckets SET n = n - 1 WHERE board = OLD.board AND w = 1000 AND b = OLD.best_score / 1000
    AND (OLD.board <> NEW.board OR OLD.best_score / 1000 <> NEW.best_score / 1000);
  INSERT INTO rank_buckets (board, w, b, n) SELECT NEW.board, 1000, NEW.best_score / 1000, 1
    WHERE OLD.board <> NEW.board OR OLD.best_score / 1000 <> NEW.best_score / 1000 ON CONFLICT (board, w, b) DO UPDATE SET n = n + 1;
  UPDATE rank_buckets SET n = n - 1 WHERE board = OLD.board AND w = 100 AND b = OLD.best_score / 100
    AND (OLD.board <> NEW.board OR OLD.best_score / 100 <> NEW.best_score / 100);
  INSERT INTO rank_buckets (board, w, b, n) SELECT NEW.board, 100, NEW.best_score / 100, 1
    WHERE OLD.board <> NEW.board OR OLD.best_score / 100 <> NEW.best_score / 100 ON CONFLICT (board, w, b) DO UPDATE SET n = n + 1;
  UPDATE rank_buckets SET n = n - 1 WHERE board = OLD.board AND w = 10 AND b = OLD.best_score / 10
    AND (OLD.board <> NEW.board OR OLD.best_score / 10 <> NEW.best_score / 10);
  INSERT INTO rank_buckets (board, w, b, n) SELECT NEW.board, 10, NEW.best_score / 10, 1
    WHERE OLD.board <> NEW.board OR OLD.best_score / 10 <> NEW.best_score / 10 ON CONFLICT (board, w, b) DO UPDATE SET n = n + 1;
  UPDATE list_cache SET body = '', at = 0, floor = 0, gen = gen + 1 WHERE board IN (OLD.board, NEW.board) AND floor <= MAX(OLD.best_score, NEW.best_score);
END;

-- a rename or a ban changes every list the player is in
CREATE TRIGGER IF NOT EXISTS players_list_upd AFTER UPDATE OF username, banned ON players BEGIN
  UPDATE list_cache SET body = '', at = 0, floor = 0, gen = gen + 1;
END;

-- the entries already there (from scratch: a second run counts again; a write in between is counted
-- by its trigger and then overwritten with the full count, which includes it)
DELETE FROM rank_buckets;
INSERT INTO rank_buckets (board, w, b, n) SELECT board, 0, 0, COUNT(*) FROM best_scores WHERE true GROUP BY board
  ON CONFLICT (board, w, b) DO UPDATE SET n = excluded.n;
INSERT INTO rank_buckets (board, w, b, n) SELECT board, 10000, best_score / 10000, COUNT(*) FROM best_scores WHERE true GROUP BY board, best_score / 10000
  ON CONFLICT (board, w, b) DO UPDATE SET n = excluded.n;
INSERT INTO rank_buckets (board, w, b, n) SELECT board, 1000, best_score / 1000, COUNT(*) FROM best_scores WHERE true GROUP BY board, best_score / 1000
  ON CONFLICT (board, w, b) DO UPDATE SET n = excluded.n;
INSERT INTO rank_buckets (board, w, b, n) SELECT board, 100, best_score / 100, COUNT(*) FROM best_scores WHERE true GROUP BY board, best_score / 100
  ON CONFLICT (board, w, b) DO UPDATE SET n = excluded.n;
INSERT INTO rank_buckets (board, w, b, n) SELECT board, 10, best_score / 10, COUNT(*) FROM best_scores WHERE true GROUP BY board, best_score / 10
  ON CONFLICT (board, w, b) DO UPDATE SET n = excluded.n;
DELETE FROM list_cache;
