-- 0001_initial.sql
-- סכמת מסד הנתונים הראשית למשחק "מאה ביום"

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS categories (
  id TEXT PRIMARY KEY,
  name_he TEXT NOT NULL,
  daily_quota INTEGER NOT NULL,
  color_hex TEXT NOT NULL,
  icon_key TEXT NOT NULL,
  sort_order INTEGER NOT NULL,
  fallback_category_id TEXT
);

INSERT OR IGNORE INTO categories (id, name_he, daily_quota, color_hex, icon_key, sort_order, fallback_category_id) VALUES
  ('general', 'ידע כללי', 15, '#0E6BA8', 'compass', 1, NULL),
  ('science', 'מדע וחלל', 10, '#1D7A6E', 'atom', 2, NULL),
  ('geography', 'גאוגרפיה', 10, '#2A7F62', 'globe', 3, NULL),
  ('tech', 'טכנולוגיה ומחשבים', 10, '#2C5282', 'chip', 4, NULL),
  ('cinema', 'קולנוע וטלוויזיה', 10, '#B84A39', 'film', 5, NULL),
  ('music', 'מוזיקה', 8, '#8E4A87', 'music', 6, NULL),
  ('sports', 'ספורט', 10, '#C46D1B', 'trophy', 7, NULL),
  ('nature', 'בעלי חיים וטבע', 8, '#4F772D', 'leaf', 8, NULL),
  ('food', 'אוכל ומטבחים', 7, '#B55D28', 'bowl', 9, NULL),
  ('hebrew', 'עברית ושפה', 5, '#5B5F97', 'book', 10, NULL),
  ('israel_culture', 'תרבות ישראלית', 4, '#0B7285', 'star', 11, NULL),
  ('history', 'היסטוריה', 2, '#7F5539', 'scroll', 12, NULL),
  ('politics', 'פוליטיקה', 1, '#4A5568', 'columns', 13, 'general');

CREATE TABLE IF NOT EXISTS questions (
  id TEXT PRIMARY KEY,
  category_id TEXT NOT NULL REFERENCES categories(id),
  difficulty TEXT NOT NULL CHECK (difficulty IN ('easy', 'medium', 'hard')),
  prompt TEXT NOT NULL,
  options_json TEXT NOT NULL,
  correct_index INTEGER NOT NULL CHECK (correct_index BETWEEN 0 AND 3),
  explanation TEXT NOT NULL,
  source_name TEXT NOT NULL,
  source_url TEXT,
  visual_type TEXT CHECK (visual_type IS NULL OR visual_type IN ('flag', 'shape', 'diagram', 'map', 'music')),
  visual_payload TEXT,
  verification_status TEXT NOT NULL DEFAULT 'pending' CHECK (verification_status IN ('verified', 'pending', 'flagged', 'unverified')),
  verified_by TEXT,
  verified_at TEXT,
  content_hash TEXT NOT NULL UNIQUE,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_questions_cat_diff_status ON questions(category_id, difficulty, verification_status, active);
CREATE INDEX IF NOT EXISTS idx_questions_status ON questions(verification_status, active);

CREATE TABLE IF NOT EXISTS daily_games (
  game_date TEXT PRIMARY KEY,
  question_ids_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'published' CHECK (status IN ('scheduled', 'published')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  nickname TEXT NOT NULL,
  nickname_normalized TEXT NOT NULL,
  avatar_id TEXT NOT NULL,
  recovery_hash TEXT NOT NULL,
  recovery_salt TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_active_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_users_nickname_norm ON users(nickname_normalized);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

CREATE TABLE IF NOT EXISTS admin_sessions (
  token_hash TEXT PRIMARY KEY,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS user_answers (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  game_date TEXT NOT NULL,
  question_order INTEGER NOT NULL CHECK (question_order BETWEEN 1 AND 100),
  question_id TEXT NOT NULL REFERENCES questions(id),
  selected_index INTEGER NOT NULL CHECK (selected_index BETWEEN 0 AND 3),
  is_correct INTEGER NOT NULL CHECK (is_correct IN (0, 1)),
  points INTEGER NOT NULL CHECK (points IN (0, 10)),
  answered_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, game_date, question_order)
);

CREATE INDEX IF NOT EXISTS idx_user_answers_user_date ON user_answers(user_id, game_date);
CREATE INDEX IF NOT EXISTS idx_user_answers_question ON user_answers(question_id);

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

CREATE INDEX IF NOT EXISTS idx_daily_scores_date_score ON daily_scores(game_date, score DESC);
CREATE INDEX IF NOT EXISTS idx_daily_scores_user_date ON daily_scores(user_id, game_date DESC);

CREATE TABLE IF NOT EXISTS question_reports (
  id TEXT PRIMARY KEY,
  question_id TEXT NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  reason TEXT NOT NULL,
  details TEXT,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved', 'dismissed')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_reports_status ON question_reports(status, created_at DESC);

CREATE TABLE IF NOT EXISTS rate_limits (
  rate_key TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  reset_at INTEGER NOT NULL
);
