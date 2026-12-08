-- 0006_english_localization.sql
-- תמיכה דו-לשונית מלאה (עברית כברירת מחדל + אנגלית עם נפילה בטוחה לעברית)

ALTER TABLE categories ADD COLUMN name_en TEXT;

UPDATE categories SET name_en = 'General Knowledge' WHERE id = 'general';
UPDATE categories SET name_en = 'Health & Medicine' WHERE id = 'health';
UPDATE categories SET name_en = 'Food & Cuisine' WHERE id = 'food';
UPDATE categories SET name_en = 'Israeli Culture' WHERE id = 'israel_culture';
UPDATE categories SET name_en = 'Film & TV' WHERE id = 'cinema';
UPDATE categories SET name_en = 'Science & Space' WHERE id = 'science';
UPDATE categories SET name_en = 'Geography' WHERE id = 'geography';
UPDATE categories SET name_en = 'Tech & Computing' WHERE id = 'tech';
UPDATE categories SET name_en = 'Music' WHERE id = 'music';
UPDATE categories SET name_en = 'Sports' WHERE id = 'sports';
UPDATE categories SET name_en = 'Animals & Nature' WHERE id = 'nature';
UPDATE categories SET name_en = 'Hebrew & Language' WHERE id = 'hebrew';
UPDATE categories SET name_en = 'History' WHERE id = 'history';
UPDATE categories SET name_en = 'Politics' WHERE id = 'politics';

ALTER TABLE questions ADD COLUMN prompt_en TEXT;
ALTER TABLE questions ADD COLUMN options_en_json TEXT;
ALTER TABLE questions ADD COLUMN explanation_en TEXT;
ALTER TABLE questions ADD COLUMN source_name_en TEXT;
