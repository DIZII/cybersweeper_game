CREATE TABLE runs (
  id TEXT PRIMARY KEY,
  player TEXT NOT NULL,
  mode TEXT NOT NULL,
  seed TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  started_at INTEGER,
  ranked INTEGER NOT NULL DEFAULT 1,
  finished_at INTEGER,
  name TEXT,
  ranked_ms INTEGER,
  moves INTEGER,
  pings INTEGER
);

CREATE INDEX runs_board ON runs (mode, ranked_ms) WHERE ranked_ms IS NOT NULL;
CREATE INDEX runs_player ON runs (player, mode);
CREATE INDEX runs_unfinished ON runs (created_at) WHERE finished_at IS NULL;
