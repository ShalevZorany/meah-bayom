import { detectMobilePlatform, isStandaloneWebApp } from '../lib/pwa';
import { androidView } from '../lib/android';
import { AndroidUpdate } from '../components/AndroidUpdate';
import { useEffect, useState } from 'react';
import {
  DAILY_QUESTION_COUNT,
  type ClientQuestion,
  type DailyProgress,
  type UserProfile,
} from '../../shared/types';
import { formatEnglishDate } from '../../shared/israelTime';
import type { PlayTarget } from '../lib/playSession';
import { trackEvent } from '../lib/analytics';
import { BRAND } from '../config/brand';
import { ShareModal } from '../components/ShareModal';
import { MistakeReview } from '../components/QuestionReview';
import { PlayIcon, ShareIcon } from '../components/UiIcons';
import { useLanguage } from '../lib/i18n';

function formatCountdown(ms: number): string {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function DailyCountdown({ rolloverAt, onMidnightRollover }: {
  rolloverAt: number;
  onMidnightRollover: () => void;
}) {
  const [msLeft, setMsLeft] = useState(() => rolloverAt - Date.now());
  useEffect(() => {
    setMsLeft(rolloverAt - Date.now());
    const timer = window.setInterval(() => {
      const next = rolloverAt - Date.now();
      if (next <= 0) {
        window.clearInterval(timer);
        onMidnightRollover();
      } else {
        setMsLeft(next);
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [rolloverAt, onMidnightRollover]);
  return <span dir="ltr">{formatCountdown(msLeft)}</span>;
}

export function HomeView({
  user,
  progress,
  rolloverAt,
  questions,
  notice,
  onRetrySync,
  onStartPlay,

  onMidnightRollover,
}: {
  user: UserProfile | null;
  progress: DailyProgress;
  rolloverAt: number;
  questions: ClientQuestion[];
  notice: string;
  onRetrySync?: () => void;

  onStartPlay: (target: PlayTarget) => void;
  onMidnightRollover: () => void;
}) {
  const { lang, isEn } = useLanguage();
  const [shareOpen, setShareOpen] = useState(false);
  const totalQuestions = questions.length || DAILY_QUESTION_COUNT;
  const pct = Math.min(100, Math.round((progress.answeredCount / totalQuestions) * 100));
  const isFinished = progress.answeredCount >= totalQuestions && totalQuestions > 0;

  const firstUnanswered = questions.find(q => !q.answered);
  const resumeOrder = firstUnanswered?.order ?? 1;

  const displayDate = isEn
    ? progress.englishDate || formatEnglishDate(progress.gameDate)
    : progress.hebrewDate;

  return (
    <main className="container home-fit">
      {notice && <div className="alert-box info" role="status">{notice}</div>}
      {onRetrySync && (
        <div className="alert-box info" role="status">
          {isEn ? 'Could not refresh. Showing the last available results.' : 'לא הצלחנו לעדכן את הלוח. מוצגים הנתונים האחרונים שהתקבלו.'}{' '}
          <button type="button" className="text-link-btn" onClick={onRetrySync}>{isEn ? 'Refresh' : 'עדכון הלוח'}</button>
        </div>
      )}
      <section className="hero-board" aria-label={isEn ? 'Daily game summary' : 'תקציר המשחק היומי'}>
        <div style={{textAlign:'center',marginBottom:8}}>
          <strong>{isEn ? 'Daily game' : 'המשחק היומי'}</strong>
          <div>{isEn ? '20 questions, up to 100 points, 4 hints' : '20 שאלות, עד 100 נקודות, 4 רמזים'}</div>
          <div className="home-status-line" data-testid="home-daily-status">
            {isFinished
              ? (isEn
                  ? `Finished today · ${progress.score}/100 pts · Streak ${progress.dayStreak}`
                  : `סיימת היום · ${progress.score}/100 נקודות · רצף ${progress.dayStreak} ימים`)
              : progress.answeredCount > 0
                ? (isEn
                    ? `In progress · ${progress.answeredCount}/${totalQuestions}`
                    : `באמצע משחק · ${progress.answeredCount}/${totalQuestions}`)
                : (isEn
                    ? 'You have not played today yet'
                    : 'עוד לא שיחקת היום')}
          </div>
          {progress.dayStreak === 0 && (progress.longestDayStreak ?? 0) > 0 && (
            <div className="streak-encourage" data-testid="home-streak-encourage">
              {isEn
                ? 'Great moment to start a new streak today.'
                : 'הזדמנות מעולה להתחיל רצף חדש היום.'}
            </div>
          )}
          {isFinished && <div>{isEn ? 'Correct' : 'תשובות נכונות'} {progress.correctCount}/20 • {isEn ? 'Hints used' : 'רמזים שנוצלו'} {questions.filter(q=>q.hint).length}</div>}
        </div>
        <div className="hero-date-row">
          <span className="date-chip">{displayDate}</span>
          <span
            className="countdown-chip tabular"
            title={isEn ? 'Time until next game at midnight Israel time' : 'זמן למשחק הבא בחצות שעון ישראל'}
          >
            {isEn ? 'Next in ' : 'חדש בעוד '}
            <DailyCountdown rolloverAt={rolloverAt} onMidnightRollover={onMidnightRollover} />
          </span>
        </div>

        <div className="hero-metrics">
          <div className="metric-box">
            <span className="metric-value tabular" data-testid="home-answered">
              {progress.answeredCount}/{totalQuestions}
            </span>
            <span className="metric-label">{isEn ? 'Questions' : 'שאלות היום'}</span>
          </div>
          <div className="metric-box">
            <span className="metric-value tabular" data-testid="home-score">
              {progress.score}/100
            </span>
            <span className="metric-label">{isEn ? 'Daily Score' : 'ניקוד יומי'}</span>
          </div>
          <div className="metric-box">
            <span className="metric-value tabular" data-testid="home-day-streak">
              {progress.dayStreak}
            </span>
            <span className="metric-label">{isEn ? 'Day Streak' : 'רצף ימים'}</span>
          </div>
        </div>

        {progress.answeredCount > 0 && (
          <div
            className="daily-meter-track"
            role="progressbar"
            aria-valuenow={progress.answeredCount}
            aria-valuemin={0}
            aria-valuemax={totalQuestions}
            aria-label={isEn ? 'Daily progress' : 'התקדמות יומית'}
          >
            <div
              className={`daily-meter-fill ${isFinished ? 'complete' : ''}`}
              style={{ width: `${pct}%` }}
            />
          </div>
        )}

        <div style={{ display: 'grid', gap: 8 }}>
          <button
            type="button"
            className={`btn ${isFinished ? 'btn-warm' : 'btn-primary'} btn-block`}
            data-testid="start-game-cta"
            onClick={() => onStartPlay('resume')}
          >
            <PlayIcon size={17} />
            <span>
              {!user
                ? isEn
                  ? `Start Today's ${DAILY_QUESTION_COUNT} Questions`
                  : `התחל את ${DAILY_QUESTION_COUNT} השאלות של היום`
                : isFinished
                  ? isEn
                    ? "Review today's answers"
                    : 'צפה בשאלות היום ובהסברים'
                  : progress.answeredCount > 0
                    ? isEn
                      ? `Continue from Question ${resumeOrder}`
                      : `המשך משאלה ${resumeOrder}`
                    : isEn
                      ? "Start Today's Game"
                      : 'התחל את משחק היום'}
            </span>
          </button>

          {progress.answeredCount > 0 && <div className="home-review-share">
            {user && <MistakeReview key={user.id + progress.gameDate} questions={questions} />}
            {isFinished && <button
              type="button"
              className="btn btn-secondary btn-sm home-share-btn"
              onClick={() => { trackEvent('share_clicked',{mode:'daily'}); setShareOpen(true); }}
              disabled={!progress.answeredCount}
              data-testid="open-share-btn"
            >
              <ShareIcon size={16} />
              <span>{isEn ? 'Share' : 'שיתוף'}</span>
            </button>}
          </div>}
        </div>
      </section>

          <p
            data-testid="question-ai-disclosure"
            className="homeDisclosure"
          >
            {isEn
              ? 'The questions were written with the help of AI and may contain errors.'
              : 'השאלות נכתבו בעזרת בינה מלאכותית ועשויות לכלול טעויות.'}
          </p>

      <ShareModal
        open={shareOpen}
        onClose={() => setShareOpen(false)}
        params={{
          appName: isEn ? '100 a Day' : BRAND.name,
          gameDate: progress.gameDate,
          score: progress.score,
          answeredCount: progress.answeredCount,
          correctCount: progress.correctCount,
          results: questions.map(({isCorrect,hint})=>({isCorrect,hint})),
          appUrl: BRAND.gameUrl,
          lang,
        }}
      />
    </main>
  );
}

export function WeekAndInstall({ progress, openGuide }: {
  progress: DailyProgress;
  openGuide: (p: 'ios' | 'android') => void;
}) {
  const { isEn } = useLanguage();
  const platform = detectMobilePlatform();
  const today = new Date(progress.gameDate + 'T12:00:00Z');
  const installed = isStandaloneWebApp() || androidView;
  const labels = isEn ? ['Su','Mo','Tu','We','Th','Fr','Sa'] : Array.from('אבגדהוש');
  return <div className="container week-area">
    <section className="week-card panel">
      <strong>{isEn ? 'Your week' : 'השבוע שלך'}</strong>
      <div className="week-days">
        {labels.map((label,i) => {
          const date = new Date(today);
          date.setUTCDate(today.getUTCDate() + i - today.getUTCDay());
          const key = date.toISOString().slice(0,10);
          const current = key === progress.gameDate;
          const played = progress.playedDates?.includes(key) || (current && progress.answeredCount > 0);
          return <span key={key} className={played ? 'played' : ''} aria-current={current ? 'date' : undefined}
            aria-label={key + (played ? (isEn ? ' played' : ' שוחק') : '')}>{label}</span>;
        })}
      </div>
      <div>{isEn ? 'New game at midnight in Israel' : 'משחק חדש נפתח בחצות שעון ישראל'}</div>
    </section>
    {androidView && <AndroidUpdate isEn={isEn} />}
    {!installed && <section className="install-options">
      {platform === 'desktop' && <img src="/install.png" width="104" height="104" alt={isEn ? 'Scan to play on mobile' : 'סריקה למשחק בנייד'} />}
      <div>
        {platform !== 'android' && <a className="btn btn-primary" href={BRAND.appStoreUrl}>{isEn ? 'Download on the App Store' : 'הורד מה-App Store'}</a>}
        {platform !== 'ios' && <>
          <a className="btn btn-primary" download href="/downloads/MeahBaYom.apk?v=1.1.1">{isEn ? 'Download APK' : 'הורדת APK'} 1.1.1</a>
          <span dir="ltr">36.2 KB · 27.12.2026</span>
          {platform === 'android' && <span>{isEn ? 'If prompted, allow installation from this browser for this download.' : 'אם תתבקשו, אשרו התקנה מהדפדפן הזה לצורך ההתקנה הנוכחית.'}</span>}
        </>}
        {platform !== 'desktop' && <button className="text-link-btn" data-testid={'home-install-'+platform}
          onClick={() => openGuide(platform)}>{isEn ? 'Or add to Home Screen' : 'או הוסף למסך הבית'}</button>}
      </div>
    </section>}
  </div>;
}
