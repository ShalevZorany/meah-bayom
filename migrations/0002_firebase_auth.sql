-- 0002_firebase_auth.sql
-- הוספת תמיכה בהתחברות עם חשבון גוגל דרך Firebase Authentication

ALTER TABLE users ADD COLUMN firebase_uid TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_firebase_uid ON users(firebase_uid) WHERE firebase_uid IS NOT NULL;
