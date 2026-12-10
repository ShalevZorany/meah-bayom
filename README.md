# מאה ביום - משחק טריוויה יומי בעברית

משחק טריוויה יומי בעברית בגישת Mobile First, הכולל 100 שאלות חדשות מדי יום בחצות לפי שעון ישראל (`Asia/Jerusalem`, כולל מעבר אוטומטי לשעון קיץ וחורף), בחלוקה ל-10 סבבים של 10 שאלות, טבלת מובילים, סטטיסטיקות, פרופילים ללא מייל או טלפון, ומערכת ניהול מלאה.

## טכנולוגיות ותשתית

- **צד לקוח:** React 19, TypeScript, Vite, עיצוב מותאם למובייל ו-RTL, תמיכה במצב בהיר וכהה, נגישות WCAG 2.2 AA ו-PWA.
- **צד שרת:** Cloudflare Workers עם Hono, הגשת נכסים סטטיים דרך Workers Static Assets.
- **מסד נתונים:** Cloudflare D1 (SQLite) עם מיגרציות ממוספרות.
- **הגנה מבוטים ואבטחה:** בדיקת תשובות וחישוב ניקוד בצד השרת בלבד, הגבלת קצב בקשות, אימות מקור (Same-Origin), תמיכה ב-Cloudflare Turnstile וסשנים מאובטחים ב-HttpOnly Cookie.

## הפעלה מקומית

```bash
npm install
npm run db:migrate:local
npm run questions:build
npm run questions:validate
npm run questions:seed:local
npm run dev
```

האפליקציה זמינה בכתובת `http://localhost:5173`, ומערכת הניהול בכתובת `http://localhost:5173/admin`.
סיסמת המנהל המקומית מוגדרת בקובץ `.dev.vars` (קובץ זה אינו נשמר ב-Git).

## בניית מאגר השאלות ואימותו

- `npm run questions:build` - מאחד את 13 קובצי הנתונים תחת `scripts/datasets/`, מערבב מיקומי תשובות באיזון שווה, מסיר כפילויות ומפיק את `data/questions.json`.
- `npm run questions:validate` - בודק תקינות מלאה: כמות מעל 3,000 שאלות, אפס כפילויות, איזון מיקום תשובה נכונה, עמידה במכסות 13 הקטגוריות וברמות הקושי, וסימולציית 30 ימי משחק רצופים ללא חזרות.
- `npm run questions:seed:local` / `npm run questions:seed:remote` - טוען את מאגר השאלות למסד D1 ומתזמן 30 ימי משחק קדימה.

## בדיקות

- **בדיקות יחידה (Vitest):** `npm test` (כולל בדיקות שעון ישראל, מעבר שעון קיץ/חורף, הרכבת 100 שאלות, רצפים והישגים).
- **בדיקות מקצה לקצה ועומס (Playwright):** `npm run test:e2e` (כולל בדיקת רספונסיביות ברוחבי 320 עד 1440 פיקסלים, משחק מלא של 100 שאלות, מניעת רמאות, שחזור פרופיל, עומס 50 משתמשים במקביל וממשק הניהול).

## העלאה לייצור (Cloudflare Workers + D1)

1. יצירת מסד נתונים בקלאודפלייר:
   ```bash
   npx wrangler d1 create meah-bayom-db
   ```
   עדכן את `database_id` בקובץ `wrangler.jsonc`.
2. הגדרת סודות ייצור:
   ```bash
   npx wrangler secret put ADMIN_PASSWORD
   # אופציונלי להגנת Turnstile:
   npx wrangler secret put TURNSTILE_SECRET
   ```
3. הרצת מיגרציות וייבוא שאלות לייצור:
   ```bash
   npm run db:migrate:remote
   npm run questions:seed:remote
   ```
4. פריסה:
   ```bash
   npm run deploy
   ```

## תחזוקה, גיבוי ושחזור

- **גיבוי מהדפדפן:** במערכת הניהול (`/admin`) לחץ על **גיבוי מלא (JSON)** להורדת כל השאלות, הימים המתוזמנים, הפרופילים, התוצאות והדיווחים.
- **גיבוי D1 מהטרמינל:**
  ```bash
  npx wrangler d1 export meah-bayom-db --remote --output=backup-$(date +%F).sql
  ```
- **שחזור D1:**
  ```bash
  npx wrangler d1 execute meah-bayom-db --remote --file=backup-YYYY-MM-DD.sql
  ```
- **עדכון שם ולוגו המותג:** ערוך את `src/config/brand.ts` והחלף את `public/icon.svg`.

## גרסה 2.0.0 לבדיקה פנימית (2026-12-10)

אפל אימתה את הבניות שנוצרו מגרסת הקוד `9b6be8144e4c`. הן פעילות בקבוצות TestFlight המפורטות בטבלה.

| פלטפורמה | גרסה | בנייה | קבוצה פנימית | מצב הפצה |
| --- | --- | --- | --- | --- |
| מערכת iOS | 2.0.0 | 6 | בדיקות פנימיות | [אומת ב-App Store Connect](https://appstoreconnect.apple.com/apps/6844099658/testflight) |

## גרסה 2.0.0 לבדיקה פנימית (2026-12-10)

אפל אימתה את הבניות שנוצרו מגרסת הקוד `9b6be8144e4c`. הן פעילות בקבוצות TestFlight המפורטות בטבלה.

| פלטפורמה | גרסה | בנייה | קבוצה פנימית | מצב הפצה |
| --- | --- | --- | --- | --- |
| מערכת iOS | 2.0.0 | 6 | בדיקות פנימיות | [אומת ב-App Store Connect](https://appstoreconnect.apple.com/apps/6844099658/testflight) |
