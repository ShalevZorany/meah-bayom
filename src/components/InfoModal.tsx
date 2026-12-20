import { useEffect, useState } from 'react';
import { BRAND } from '../config/brand';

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
  const [tab, setTab] = useState<InfoTab>(initialTab);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab, open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="מידע, חוקי משחק ומדיניות פרטיות">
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
            {BRAND.name} - מידע וחוקים
          </h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="סגירה">
            ✕
          </button>
        </div>

        <div className="tabs-row" role="tablist" aria-label="נושאי מידע">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'how'}
            className={`tab-btn ${tab === 'how' ? 'active' : ''}`}
            onClick={() => setTab('how')}
            data-testid="info-tab-how"
          >
            איך לשחק
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'rules'}
            className={`tab-btn ${tab === 'rules' ? 'active' : ''}`}
            onClick={() => setTab('rules')}
            data-testid="info-tab-rules"
          >
            חוקי המשחק
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'privacy'}
            className={`tab-btn ${tab === 'privacy' ? 'active' : ''}`}
            onClick={() => setTab('privacy')}
            data-testid="info-tab-privacy"
          >
            פרטיות
          </button>
        </div>

        <div style={{ fontSize: '0.92rem', lineHeight: 1.6, color: 'var(--ink-primary)' }}>
          {tab === 'how' && (
            <div style={{ display: 'grid', gap: 10 }}>
              <p style={{ margin: 0 }}>
                בכל יום בחצות לפי שעון ישראל נפתח סט חדש של 100 שאלות טריוויה בעברית, זהה לכל השחקנים.
              </p>
              <ul style={{ margin: 0, paddingInlineStart: 20, display: 'grid', gap: 7 }}>
                <li>
                  <strong>10 סבבים של 10 שאלות:</strong> אפשר להשלים את כל הסבבים ברצף או לעצור ולחזור בהמשך היום מאותה נקודה.
                </li>
                <li>
                  <strong>ניקוד ורצפים:</strong> כל תשובה נכונה מזכה ב-10 נקודות, עד ניקוד יומי מרבי של 1,000 נקודות. מענה רצוף בונה רצף תשובות ושומר על רצף הימים שלך.
                </li>
                <li>
                  לכל שאלה מוקצות 60 שניות. מעבר לשאלה אחרת או ללוח עוצר את השעון, וכשחוזרים ממשיכים מהזמן שנותר. אם הזמן נגמר, השאלה ננעלת ללא ניקוד.
                </li>
                <li>
                  אפשר לחזור על טעויות מהלוח או מסיכום הסבב. החזרה מציגה את התשובות וההסברים ואינה משנה את הניקוד.
                </li>
                <li>
                  <strong>שיתוף ותחרות:</strong> טבלת המובילים מתעדכנת בזמן אמת (יומית, שבועית וחודשית) וניתן להעתיק סיכום תוצאה ללא ספוילרים לכל רשת חברתית.
                </li>
              </ul>
            </div>
          )}

          {tab === 'rules' && (
            <div style={{ display: 'grid', gap: 10 }}>
              <div className="alert-box error" style={{ marginBottom: 0 }}>
                חל איסור מוחלט על שימוש בבוטים, סקריפטים, אוטומציות, תוספי דפדפן או כל כלי אוטומטי אחר לצורך מענה לשאלות, צבירת ניקוד או השפעה על טבלת המובילים.
              </div>
              <ul style={{ margin: 0, paddingInlineStart: 20, display: 'grid', gap: 7 }}>
                <li>
                  <strong>משחק הוגן:</strong> כל השאלות נבדקות ומחושבות בצד השרת בלבד. אין לנסות לעקוף את מנגנוני האבטחה או לשלוח בקשות מזויפות לשרת.
                </li>
                <li>
                  <strong>זמן ונעילת תשובה:</strong> לכל שאלה יש דקה אחת (60 שניות) למענה. לאחר בחירת תשובה או בסיום הדקה השאלה ננעלת ולא ניתן לשנות או לענות עליה שוב.
                </li>
                <li>
                  <strong>כינוי מכבד:</strong> יש לבחור כינוי הולם. הנהלת האתר רשאית להסיר מטבלת המובילים או למחוק פרופילים שמפרים את חוקי המשחק ההוגן.
                </li>
                <li>
                  <strong>דיווח על טעויות:</strong> מצאת טעות עובדתית או ניסוח לא ברור? ניתן ללחוץ על "דווח על טעות" מיד לאחר המענה כדי שנבדוק ונתקן.
                </li>
              </ul>
            </div>
          )}

          {tab === 'privacy' && (
            <div style={{ display: 'grid', gap: 10 }}>
              <p style={{ margin: 0 }}>
                המשחק תוכנן תוך שמירה על מינימום מידע אישי וללא פרסומות.
              </p>
              <ul style={{ margin: 0, paddingInlineStart: 20, display: 'grid', gap: 7 }}>
                <li>
                  <strong>איזה מידע נשמר:</strong> כינוי השחקן, דמות הפרופיל שבחרת, תשובות המשחק, ניקוד וסטטיסטיקות בלבד. אין חובה למסור כתובת מייל או מספר טלפון.
                </li>
                <li>
                  <strong>התחברות עם אפל או גוגל:</strong> כאשר בוחרים להתחבר או לשייך פרופיל דרך חשבון אפל או גוגל (באמצעות Firebase), נשמר מזהה טכני מוצפן לצורך שחזור הגישה בלבד. כתובת המייל אינה מוצגת ואינה נחשפת בטבלת המובילים.
                </li>
                <li>
                  <strong>עוגיות ומדידת שימוש:</strong> נשמרת עוגיית סשן מאובטחת (`HttpOnly`) לצורך זיהוי הפרופיל שלך, ומופעל שירות Google Analytics 4 (עם אנונימיזציית כתובת IP) לצורך מדידת נתוני שימוש כלליים ושיפור החוויה.
                </li>
                <li>
                  <strong>שליטה ומחיקה:</strong> באפשרותך למחוק את הפרופיל ואת כל הנתונים המשויכים אליו לצמיתות בכל עת מתוך מסך הפרופיל. המידע אינו נמכר ואינו מועבר לצדדים שלישיים לצורכי פרסום.
                </li>
              </ul>
            </div>
          )}
        </div>

        <div style={{ marginTop: 14 }}>
          <button type="button" className="btn btn-primary btn-block" onClick={onClose}>
            הבנתי, חזרה למשחק
          </button>
        </div>
      </div>
    </div>
  );
}
