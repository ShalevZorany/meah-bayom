import { useEffect, useState } from 'react';
import { BRAND } from '../config/brand';
import { useLanguage } from '../lib/i18n';
import { Modal } from './Modal';

export type InfoTab = 'how' | 'rules' | 'privacy';

export function InfoModal({
  open,
  initialTab = 'how',
  onClose,
}: {
  open: boolean;
  initialTab?: InfoTab;
  onClose: () => void;
}) {
  const { isEn } = useLanguage();
  const [tab, setTab] = useState<InfoTab>(initialTab);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab, open]);

  if (!open) return null;

  return (
    <Modal aria-label={isEn ? 'How to play, rules & privacy' : 'מידע, חוקי משחק ומדיניות פרטיות'}>
      <div className="modal-sheet" style={{ maxWidth: 480 }}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: 12,
          }}
        >
          <h2 className="modal-title" style={{ margin: 0 }}>
            {isEn ? '100 a Day - Info & Rules' : `${BRAND.name} - מידע וחוקים`}
          </h2>
          <button
            type="button"
            className="icon-btn"
            data-modal-close
            onClick={onClose}
            aria-label={isEn ? 'Close' : 'סגירה'}
          >
            ✕
          </button>
        </div>

        <div className="tabs-row" role="tablist" aria-label={isEn ? 'Info topics' : 'נושאי מידע'}>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'how'}
            className={`tab-btn ${tab === 'how' ? 'active' : ''}`}
            onClick={() => setTab('how')}
            data-testid="info-tab-how"
          >
            {isEn ? 'How to play' : 'איך לשחק'}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'rules'}
            className={`tab-btn ${tab === 'rules' ? 'active' : ''}`}
            onClick={() => setTab('rules')}
            data-testid="info-tab-rules"
          >
            {isEn ? 'Rules' : 'חוקי המשחק'}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'privacy'}
            className={`tab-btn ${tab === 'privacy' ? 'active' : ''}`}
            onClick={() => setTab('privacy')}
            data-testid="info-tab-privacy"
          >
            {isEn ? 'Privacy' : 'פרטיות'}
          </button>
        </div>

        <div style={{ fontSize: '0.92rem', lineHeight: 1.6, color: 'var(--ink-primary)' }}>
          {tab === 'how' && (
            <div style={{ display: 'grid', gap: 10 }}>
              <p style={{ margin: 0 }}>
                {isEn
                  ? 'Every day at midnight Israel time, a new set of 100 trivia questions opens, identical for all players.'
                  : 'בכל יום בחצות לפי שעון ישראל נפתח סט חדש של 100 שאלות טריוויה בעברית, זהה לכל השחקנים.'}
              </p>
              <ul style={{ margin: 0, paddingInlineStart: 20, display: 'grid', gap: 7 }}>
                <li>
                  <strong>{isEn ? '10 rounds of 10 questions:' : '10 סבבים של 10 שאלות:'}</strong>{' '}
                  {isEn
                    ? 'Complete all rounds in a row or pause and continue later today from the same spot.'
                    : 'אפשר להשלים את כל הסבבים ברצף או לעצור ולחזור בהמשך היום מאותה נקודה.'}
                </li>
                <li>
                  <strong>{isEn ? 'Scoring & streaks:' : 'ניקוד ורצפים:'}</strong>{' '}
                  {isEn
                    ? 'Each correct answer earns 10 points, up to 1,000 points per day. Consecutive answers build your streak.'
                    : 'כל תשובה נכונה מזכה ב-10 נקודות, עד ניקוד יומי מרבי של 1,000 נקודות. מענה רצוף בונה רצף תשובות ושומר על רצף הימים שלך.'}
                </li>
                <li>
                  {isEn
                    ? 'Each question has 60 seconds. Leaving the question pauses your remaining time.'
                    : 'לכל שאלה מוקצות 60 שניות. מעבר לשאלה אחרת או ללוח עוצר את השעון, וכשחוזרים ממשיכים מהזמן שנותר. אם הזמן נגמר, השאלה ננעלת ללא ניקוד.'}
                </li>
                <li>
                  {isEn
                    ? 'Review missed questions anytime from the board or round summary without affecting your score.'
                    : 'אפשר לחזור על טעויות מהלוח או מסיכום הסבב. החזרה מציגה את התשובות וההסברים ואינה משנה את הניקוד.'}
                </li>
                <li>
                  <strong>{isEn ? 'Share & compete:' : 'שיתוף ותחרות:'}</strong>{' '}
                  {isEn
                    ? 'The leaderboard updates live (daily, weekly, monthly) and you can copy a spoiler-free summary to any social app.'
                    : 'טבלת המובילים מתעדכנת בזמן אמת (יומית, שבועית וחודשית) וניתן להעתיק סיכום תוצאה ללא ספוילרים לכל רשת חברתית.'}
                </li>
              </ul>
            </div>
          )}

          {tab === 'rules' && (
            <div style={{ display: 'grid', gap: 10 }}>
              <div className="alert-box error" style={{ marginBottom: 0 }}>
                {isEn
                  ? 'Using bots, scripts, automation, browser extensions or any automated tool to answer questions or influence the leaderboard is strictly prohibited.'
                  : 'חל איסור מוחלט על שימוש בבוטים, סקריפטים, אוטומציות, תוספי דפדפן או כל כלי אוטומטי אחר לצורך מענה לשאלות, צבירת ניקוד או השפעה על טבלת המובילים.'}
              </div>
              <ul style={{ margin: 0, paddingInlineStart: 20, display: 'grid', gap: 7 }}>
                <li>
                  <strong>{isEn ? 'Fair play:' : 'משחק הוגן:'}</strong>{' '}
                  {isEn
                    ? 'All answers are validated and scored server-side only.'
                    : 'כל השאלות נבדקות ומחושבות בצד השרת בלבד. אין לנסות לעקוף את מנגנוני האבטחה או לשלוח בקשות מזויפות לשרת.'}
                </li>
                <li>
                  <strong>{isEn ? 'Timer & lock:' : 'זמן ונעילת תשובה:'}</strong>{' '}
                  {isEn
                    ? 'Each question has 60 seconds. Once answered or expired, it locks permanently.'
                    : 'לכל שאלה יש דקה אחת (60 שניות) למענה. לאחר בחירת תשובה או בסיום הדקה השאלה ננעלת ולא ניתן לשנות או לענות עליה שוב.'}
                </li>
                <li>
                  <strong>{isEn ? 'Respectful nicknames:' : 'כינוי מכבד:'}</strong>{' '}
                  {isEn
                    ? 'Admins may remove players or accounts violating fair-play guidelines.'
                    : 'יש לבחור כינוי הולם. הנהלת האתר רשאית להסיר מטבלת המובילים או למחוק פרופילים שמפרים את חוקי המשחק ההוגן.'}
                </li>
                <li>
                  <strong>{isEn ? 'Report issues:' : 'דיווח על טעויות:'}</strong>{' '}
                  {isEn
                    ? 'Spot a factual error or typo? Tap "Report issue" right after answering.'
                    : 'מצאת טעות עובדתית או ניסוח לא ברור? ניתן ללחוץ על "דווח על טעות" מיד לאחר המענה כדי שנבדוק ונתקן.'}
                </li>
              </ul>
            </div>
          )}

          {tab === 'privacy' && (
            <div style={{ display: 'grid', gap: 10 }}>
              <p style={{ margin: 0 }}>
                {isEn
                  ? 'Built with minimal personal data and zero ads.'
                  : 'המשחק תוכנן תוך שמירה על מינימום מידע אישי וללא פרסומות.'}
              </p>
              <ul style={{ margin: 0, paddingInlineStart: 20, display: 'grid', gap: 7 }}>
                <li>
                  <strong>{isEn ? 'Data stored:' : 'איזה מידע נשמר:'}</strong>{' '}
                  {isEn
                    ? 'Nickname, avatar, game answers, scores and statistics only. Email or phone number are never required.'
                    : 'כינוי השחקן, דמות הפרופיל שבחרת, תשובות המשחק, ניקוד וסטטיסטיקות בלבד. אין חובה למסור כתובת מייל או מספר טלפון.'}
                </li>
                <li>
                  <strong>{isEn ? 'Apple & Google sign-in:' : 'התחברות עם אפל או גוגל:'}</strong>{' '}
                  {isEn
                    ? 'When linking via Firebase, only a technical ID is stored for recovery. Your email is never shown publicly.'
                    : 'כאשר בוחרים להתחבר או לשייך פרופיל דרך חשבון אפל או גוגל (באמצעות Firebase), נשמר מזהה טכני מוצפן לצורך שחזור הגישה בלבד. כתובת המייל אינה מוצגת ואינה נחשפת בטבלת המובילים.'}
                </li>
                <li>
                  <strong>{isEn ? 'Cookies & analytics:' : 'עוגיות ומדידת שימוש:'}</strong>{' '}
                  {isEn
                    ? 'A secure HttpOnly session cookie keeps you signed in, and anonymized Google Analytics 4 helps improve the experience.'
                    : 'נשמרת עוגיית סשן מאובטחת (HttpOnly) לצורך זיהוי הפרופיל שלך, ומופעל שירות Google Analytics 4 (עם אנונימיזציית כתובת IP) לצורך מדידת נתוני שימוש כלליים ושיפור החוויה.'}
                </li>
                <li>
                  <strong>{isEn ? 'Full control:' : 'שליטה ומחיקה:'}</strong>{' '}
                  {isEn
                    ? 'You can permanently delete your profile and all data at any time from Profile.'
                    : 'באפשרותך למחוק את הפרופיל ואת כל הנתונים המשויכים אליו לצמיתות בכל עת מתוך מסך הפרופיל. המידע אינו נמכר ואינו מועבר לצדדים שלישיים לצורכי פרסום.'}
                </li>
              </ul>
            </div>
          )}
        </div>

        <div style={{ marginTop: 14 }}>
          <button type="button" className="btn btn-primary btn-block" data-modal-close onClick={onClose}>
            {isEn ? 'Got it, back to game' : 'הבנתי, חזרה למשחק'}
          </button>
        </div>
      </div>
    </Modal>
  );
}
