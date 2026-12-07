-- 0003_auth_provider.sql
-- שמירת סוג ספק ההתחברות המשויך (apple / google)

ALTER TABLE users ADD COLUMN auth_provider TEXT;
