-- 0005_health_category_and_quotas.sql
-- הוספת קטגוריית בריאות ורפואה ועדכון מכסות יומיות (אוכל, בריאות ורפואה, תרבות ובידור ישראלי)

INSERT OR IGNORE INTO categories (id, name_he, daily_quota, color_hex, icon_key, sort_order, fallback_category_id)
VALUES ('health', 'בריאות ורפואה', 10, '#B83358', 'heart', 2, NULL);

UPDATE categories SET daily_quota = 11, sort_order = 1 WHERE id = 'general';
UPDATE categories SET name_he = 'בריאות ורפואה', daily_quota = 10, color_hex = '#B83358', icon_key = 'heart', sort_order = 2 WHERE id = 'health';
UPDATE categories SET daily_quota = 11, sort_order = 3 WHERE id = 'food';
UPDATE categories SET name_he = 'תרבות ובידור ישראלי', daily_quota = 9, sort_order = 4 WHERE id = 'israel_culture';
UPDATE categories SET daily_quota = 9, sort_order = 5 WHERE id = 'cinema';
UPDATE categories SET daily_quota = 8, sort_order = 6 WHERE id = 'science';
UPDATE categories SET daily_quota = 8, sort_order = 7 WHERE id = 'geography';
UPDATE categories SET daily_quota = 8, sort_order = 8 WHERE id = 'tech';
UPDATE categories SET daily_quota = 7, sort_order = 9 WHERE id = 'music';
UPDATE categories SET daily_quota = 7, sort_order = 10 WHERE id = 'sports';
UPDATE categories SET daily_quota = 6, sort_order = 11 WHERE id = 'nature';
UPDATE categories SET daily_quota = 4, sort_order = 12 WHERE id = 'hebrew';
UPDATE categories SET daily_quota = 1, sort_order = 13 WHERE id = 'history';
UPDATE categories SET daily_quota = 1, sort_order = 14 WHERE id = 'politics';
