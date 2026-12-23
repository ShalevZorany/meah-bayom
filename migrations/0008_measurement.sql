CREATE TABLE mb_excluded(user_id TEXT PRIMARY KEY);
CREATE TABLE mb_events(
 id TEXT PRIMARY KEY, day TEXT NOT NULL, event TEXT NOT NULL, mode TEXT NOT NULL,
 game TEXT, player TEXT, platform TEXT, version TEXT, source TEXT, visit TEXT,
 n INTEGER, correct INTEGER, seconds REAL, test INTEGER NOT NULL DEFAULT 0,
 recorded_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX mb_by_day ON mb_events(day,event);
CREATE INDEX mb_by_game ON mb_events(game,player);
CREATE INDEX mb_by_player ON mb_events(player,day);
CREATE VIEW mb_clean AS SELECT * FROM mb_events e
 WHERE test=0 AND NOT EXISTS (SELECT 1 FROM mb_excluded x WHERE x.user_id=e.player);
CREATE TABLE mb_start(day TEXT PRIMARY KEY);
INSERT INTO mb_start VALUES(datetime('now'));
