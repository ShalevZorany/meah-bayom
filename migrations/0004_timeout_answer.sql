-- 0004_timeout_answer.sql
-- סימון שאלות שבהן נגמר הזמן (30 שניות) ללא בחירה

ALTER TABLE user_answers ADD COLUMN timed_out INTEGER NOT NULL DEFAULT 0;
