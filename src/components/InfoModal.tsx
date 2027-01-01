import { useEffect, useState } from 'react';
import { BRAND } from '../config/brand';
import { useLanguage } from '../lib/i18n';
import { Modal } from './Modal';
import { AnalyticsConsent } from './AnalyticsConsent';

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
              <ul style={{ margin: 0, paddingInlineStart: 20, display: 'grid', gap: 7 }}>
                <li>{isEn ? "Everyone gets the same 20 questions at midnight Israel time. Choose from 4 options at your own pace, with no timer in the daily game." : "בכל חצות לפי שעון ישראל מתחלפות 20 השאלות, והן זהות לכל השחקנים. לכל שאלה 4 אפשרויות ואפשר לענות בקצב שלכם, בלי הגבלת זמן במשחק היומי."}</li>
                <li>{isEn ? "Earn 5 points per correct answer, up to 100. A wrong answer earns 0." : "תשובה נכונה מזכה ב-5 נקודות, עד 100 ביום. טעות שווה 0 נקודות."}</li>
                <li>{isEn ? "Use up to 2 × 50:50 hints per day (one per question) to remove two wrong choices." : "לרשותך 2 רמזי 50:50 ביום (עד אחד בשאלה) שמסירים שתי תשובות שגויות."}</li>
                <li>{isEn ? "Hints are final. A correct answer with a 50:50 hint earns 3 points instead of 5." : "אי אפשר לבטל רמז. תשובה נכונה עם רמז 50:50 שווה 3 נקודות במקום 5."}</li>
                <li>{isEn ? "Progress is saved after each answer. Answer at least once each day to keep your streak." : "ההתקדמות נשמרת אחרי כל תשובה. כדי לשמור על רצף הימים יש לענות לפחות על שאלה אחת בכל יום."}</li>
                <li>
                  <strong>{isEn ? 'Streaks, reminders & install:' : 'רצף ימים, תזכורת והתקנה:'}</strong>{' '}
                  {isEn
                    ? 'Playing at least one question a day builds your streak (current and personal best). If you miss a day, you can always start a fresh streak with no penalty. Daily reminders are strictly opt-in, sent at most once a day only if you have not played yet, and can be turned off anytime. On iPhone or Android you can add the game to your Home Screen or download the Android APK.'
                    : 'מענה על שאלה אחת לפחות ביום בונה את רצף הימים שלך (רצף נוכחי ושיא אישי). גם אם פספסת יום, אפשר להתחיל רצף חדש בלי עונש. התזכורת היומית היא בחירה בלבד, נשלחת לכל היותר פעם ביום רק אם עדיין לא שיחקת, וניתנת לכיבוי בכל רגע. ניתן להוסיף את המשחק למסך הבית או להוריד את אפליקציית Android.'}
                </li>
                <li>
                  <strong>{isEn ? 'Share & challenge friends:' : 'שיתוף והזמנת חברים:'}</strong>{' '}
                  {isEn
                    ? 'Share directly to WhatsApp, Telegram, X, Facebook, copy the text, create a 9:16 Instagram Story image, or challenge a friend to a private duel room. Friends opening a shared link can play today’s daily game immediately without signing up.'
                    : 'בסיום המשחק ניתן לשתף ישירות ל-WhatsApp, Telegram, X או Facebook, להעתיק את נוסח התוצאה, ליצור תמונת תוצאה מוכנה לסטורי באינסטגרם, או לאתגר חבר לדו-קרב בחדר פרטי. חברים שמגיעים מקישור שיתוף יכולים להתחיל לשחק מיד בלי הרשמה.'}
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
                  <strong>{isEn ? 'Answer lock:' : 'נעילת תשובה:'}</strong>{' '}
                  {isEn
                    ? 'Once you choose an answer, it locks permanently and cannot be changed.'
                    : 'לאחר בחירת תשובה השאלה ננעלת ולא ניתן לשנות או לענות עליה שוב.'}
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
                    : 'מצאת טעות עובדתית או ניסוח לא ברור? ניתן ללחוץ על "דווח על שאלה" מיד לאחר המענה כדי שנבדוק ונתקן.'}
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
                    ? 'Nickname, avatar, game answers, scores, statistics, timing, hints and any reports and comments you submit. Email or phone number are never required.'
                    : 'כינוי השחקן, דמות הפרופיל שבחרת, תשובות המשחק, ניקוד, סטטיסטיקות, זמני משחק, שימוש ברמזים ודיווחים שתבחרו לשלוח כולל תוכן ההערה. אין חובה למסור כתובת מייל או מספר טלפון.'}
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
                    ? 'A secure HttpOnly session cookie keeps you signed in. Optional usage measurement (Google Analytics 4 and our own measurement) works only with your permission, separately from data needed to run the game.'
                    : 'נשמרת עוגיית סשן מאובטחת (HttpOnly) לצורך זיהוי הפרופיל שלך. מדידת שימוש באמצעות Google Analytics 4 וכלי המדידה שלנו מופעלת רק באישורכם, בנפרד מהמידע הנדרש לפעולת המשחק.'}
                </li>
                <li>
                  <strong>{isEn ? 'Full control:' : 'שליטה ומחיקה:'}</strong>{' '}
                  {isEn
                    ? 'You can permanently delete your profile and all data at any time from Profile.'
                    : 'באפשרותך למחוק את הפרופיל ואת כל הנתונים המשויכים אליו לצמיתות בכל עת מתוך מסך הפרופיל. המידע אינו נמכר ואינו מועבר לצדדים שלישיים לצורכי פרסום.'}
                </li>
              </ul>
              <AnalyticsConsent preferences />
            </div>
          )}
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-around', flexWrap: 'wrap', gap: 10 }}>
          <a href="https://apps.apple.com/il/app/id6844099658">{isEn ? 'App Store' : 'עמוד המשחק ב-App Store'}</a>
          <a href="mailto:guessfour.support@gmail.com">{isEn ? 'Contact support' : 'פנייה לתמיכה'}</a>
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
