import { chooseConsent, useConsent } from '../lib/consent';
import { useLanguage } from '../lib/i18n';
import './consent.css';

export function AnalyticsConsent({ preferences = false }: { preferences?: boolean }) {
  const choice = useConsent();
  const { isEn } = useLanguage();
  if (!preferences && choice !== null) return null;
  return (
    <section className={preferences ? 'analytics-choice analytics-preferences' : 'analytics-choice analytics-banner'} dir={isEn ? 'ltr' : 'rtl'} aria-label={isEn ? 'Analytics preferences' : 'העדפות מדידת שימוש'} data-testid={preferences ? 'analytics-preferences' : 'analytics-banner'}>
      <h2>{isEn ? 'Help us improve the game?' : 'עוזרים לנו לשפר את המשחק?'}</h2>
      <p>{isEn
        ? 'With your permission, we use Google Analytics and our own usage measurement to understand how the game works and improve it. You can continue playing either way. The game still saves the data needed to run it.'
        : 'באישור שלכם נוכל למדוד את השימוש במשחק בעזרת Google Analytics וכלי מדידה שלנו ולשפר את החוויה. אפשר להמשיך לשחק בכל בחירה. מידע שנדרש לפעולת המשחק נשמר בנפרד.'}</p>
      {preferences && <p className="analytics-choice-note" role="status">{isEn
        ? choice === 'granted' ? 'Current choice: analytics allowed.' : choice === 'denied' ? 'Current choice: analytics off.' : 'No choice made yet.'
        : choice === 'granted' ? 'הבחירה הנוכחית: מדידה מופעלת.' : choice === 'denied' ? 'הבחירה הנוכחית: מדידה כבויה.' : 'טרם בחרתם.'}</p>}
      <div className="analytics-choice-actions">
        <button type="button" onClick={() => chooseConsent('granted')} aria-pressed={choice === 'granted'}>{isEn ? 'Allow analytics' : 'לאפשר מדידה'}</button>
        <button type="button" onClick={() => chooseConsent('denied')} aria-pressed={choice === 'denied'}>{isEn ? 'No thanks' : 'לא תודה'}</button>
      </div>
      {!preferences && <p className="analytics-choice-note">{isEn ? 'You can change your choice any time under Privacy.' : 'תמיד אפשר לשנות את הבחירה במסך הפרטיות.'}</p>}
    </section>
  );
}
