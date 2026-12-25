-- 0008_fun_category_quotas.sql
-- התאמת המכסות היומיות לטובת שאלות כיפיות ומוכרות יותר: ידע כללי ותנ"ך, תרבות ישראלית, קולנוע וטלוויזיה, מוזיקה וטכנולוגיה

UPDATE categories SET daily_quota = 15, sort_order = 1 WHERE id = 'general';
UPDATE categories SET daily_quota = 13, sort_order = 2 WHERE id = 'israel_culture';
UPDATE categories SET daily_quota = 13, sort_order = 3 WHERE id = 'cinema';
UPDATE categories SET daily_quota = 11, sort_order = 4 WHERE id = 'music';
UPDATE categories SET daily_quota = 10, sort_order = 5 WHERE id = 'tech';
UPDATE categories SET daily_quota = 8, sort_order = 6 WHERE id = 'sports';
UPDATE categories SET daily_quota = 6, sort_order = 7 WHERE id = 'geography';
UPDATE categories SET daily_quota = 6, sort_order = 8 WHERE id = 'food';
UPDATE categories SET daily_quota = 5, sort_order = 9 WHERE id = 'science';
UPDATE categories SET daily_quota = 4, sort_order = 10 WHERE id = 'nature';
UPDATE categories SET daily_quota = 4, sort_order = 11 WHERE id = 'health';
UPDATE categories SET daily_quota = 3, sort_order = 12 WHERE id = 'hebrew';
UPDATE categories SET daily_quota = 1, sort_order = 13 WHERE id = 'history';
UPDATE categories SET daily_quota = 1, sort_order = 14 WHERE id = 'politics';
