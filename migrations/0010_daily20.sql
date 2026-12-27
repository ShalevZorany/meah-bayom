DROP VIEW mb_scores;
DROP VIEW mb_answers;
ALTER TABLE daily_games RENAME TO legacy_daily_games;
ALTER TABLE daily_scores RENAME TO legacy_daily_scores;
ALTER TABLE user_answers RENAME TO legacy_user_answers;
CREATE TABLE IF NOT EXISTS daily_games (
  game_date TEXT PRIMARY KEY,
  question_ids_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'published' CHECK (status IN ('scheduled', 'published')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS user_answers (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  game_date TEXT NOT NULL,
  question_order INTEGER NOT NULL CHECK (question_order BETWEEN 1 AND 20),
  question_id TEXT NOT NULL REFERENCES questions(id),
  selected_index INTEGER NOT NULL CHECK (selected_index BETWEEN 0 AND 3),
  is_correct INTEGER NOT NULL CHECK (is_correct IN (0, 1)),
  timed_out INTEGER NOT NULL DEFAULT 0,
  points INTEGER NOT NULL CHECK (points IN (0, 3, 5)),
  answered_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, game_date, question_order)
);

CREATE INDEX IF NOT EXISTS idx_v2_user_answers_user_date ON user_answers(user_id, game_date);
CREATE INDEX IF NOT EXISTS idx_v2_user_answers_question ON user_answers(question_id);

CREATE TABLE IF NOT EXISTS daily_scores (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  game_date TEXT NOT NULL,
  answered_count INTEGER NOT NULL DEFAULT 0,
  correct_count INTEGER NOT NULL DEFAULT 0,
  score INTEGER NOT NULL DEFAULT 0,
  current_streak INTEGER NOT NULL DEFAULT 0,
  best_streak INTEGER NOT NULL DEFAULT 0,
  completed_at TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, game_date)
);

CREATE INDEX IF NOT EXISTS idx_v2_daily_scores_date_score ON daily_scores(game_date, score DESC);

CREATE INDEX idx_v2_score_history ON daily_scores(user_id,game_date DESC);
CREATE VIEW played_days AS
 SELECT user_id,game_date FROM legacy_daily_scores WHERE answered_count>0
 UNION SELECT user_id,game_date FROM daily_scores WHERE answered_count>0;
CREATE TABLE daily_turns (
 user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 game_date TEXT NOT NULL, question_order INTEGER NOT NULL CHECK(question_order BETWEEN 1 AND 20),
 deadline INTEGER NOT NULL, hint TEXT CHECK(hint IN ('half','time')), other INTEGER,
 PRIMARY KEY(user_id,game_date,question_order)
);
CREATE VIEW mb_answers AS
SELECT a.user_id,a.game_date,a.question_order,a.question_id,a.is_correct,a.timed_out,a.points,
       m.platform,m.version,m.visit,m.source,a.answered_at,a.rowid AS seq
FROM user_answers a LEFT JOIN mb_events m
 ON m.id='daily20:'||a.game_date||':'||a.user_id||':'||a.question_order
WHERE coalesce(m.test,0)=0 AND a.user_id NOT IN (SELECT user_id FROM mb_excluded);
CREATE VIEW mb_scores AS
WITH streaks AS (
 SELECT *,sum(1-is_correct) OVER (PARTITION BY user_id,game_date ORDER BY answered_at,seq) AS run
 FROM mb_answers
), totals AS (
 SELECT user_id,game_date,run,count(*) n,sum(is_correct) hits,sum(points) pts
 FROM streaks GROUP BY user_id,game_date,run
)
SELECT user_id,game_date,sum(n) answered_count,sum(hits) correct_count,sum(pts) score,max(hits) best_streak
FROM totals GROUP BY user_id,game_date;
