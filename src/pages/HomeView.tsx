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
import { getDailyRank } from '../../shared/gameLogic';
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
  onDismissNotice,
  onRetrySync,
  onStartPlay,

  onMidnightRollover,
}: {
  user: UserProfile | null;
  progress: DailyProgress;
  rolloverAt: number;
  questions: ClientQuestion[];
  notice: string;
  onDismissNotice?: () => void;
  onRetrySync?: () => void;

  onStartPlay: (target: PlayTarget) => void;
  onMidnightRollover: () => void;
}) {
  const { lang, isEn } = useLanguage();
  const [shareOpen, setShareOpen] = useState(false);
  const totalQuestions = questions.length || DAILY_QUESTION_COUNT;

  const isFinished = progress.answeredCount >= totalQuestions && totalQuestions > 0;
  const usedHints = questions.filter((q) => Boolean(q.hint)).length;
  const rank = getDailyRank(progress.score, usedHints, lang);

  const firstUnanswered = questions.find(q => !q.answered);
  const resumeOrder = firstUnanswered?.order ?? 1;

  const displayDate = isEn
    ? progress.englishDate || formatEnglishDate(progress.gameDate)
    : progress.hebrewDate;

  return (
    <main className="container home-fit">
      {notice && (
        <div className="alert-box info alert-dismissible" role="status">
          <span>{notice}</span>
          {onDismissNotice && (
            <button
              type="button"
              className="alert-close"
              onClick={onDismissNotice}
              aria-label={isEn ? 'Dismiss notice' : 'סגירת הודעה'}
            >
              ×
            </button>
          )}
        </div>
      )}
      {onRetrySync && (
        <div className="alert-box info" role="status">
          {isEn ? 'Could not refresh. Showing the last available results.' : 'לא הצלחנו לעדכן את הלוח. מוצגים הנתונים האחרונים שהתקבלו.'}{' '}
          <button type="button" className="text-link-btn" onClick={onRetrySync}>{isEn ? 'Refresh' : 'עדכון הלוח'}</button>
        </div>
      )}
      <section className="daily-stage" aria-labelledby="daily-title">
        <div className="daily-meta-row">
          <div className="daily-date">{displayDate}</div>
          {progress.dayStreak > 0 && (
            <span className="daily-streak-pill" data-testid="home-day-streak">
              {isEn ? `Streak ${progress.dayStreak}d` : progress.dayStreak === 1 ? 'רצף: יום 1' : `רצף ${progress.dayStreak} ימים`}
            </span>
          )}
        </div>
        <div className="daily-dial">
          <svg viewBox="0 0 200 200" aria-hidden="true">
            {Array.from({length: totalQuestions}, (_, i) => {
              const angle = 360 * i / totalQuestions;
              const blend = (1 + Math.sin(angle * Math.PI / 180)) / 2;
              const q = questions[i];
              const color = !progress.answeredCount
                ? `rgb(${Math.round(14 + 45 * blend)},${Math.round(107 + 57 * blend)},${Math.round(168 + 48 * blend)})`
                : !q?.answered ? 'var(--border-soft)' : !q.isCorrect ? 'var(--wrong)' :
                  q.hint ? 'var(--accent-warm)' : 'var(--correct)';
              return <rect key={i} x="93.5" y="2" width="13" height="30" rx="6.5"
                transform={`rotate(${angle} 100 100)`} fill={color} />;
            })}
          </svg>
          <div className="daily-dial-center">
            <strong data-testid="home-score" dir="ltr" aria-label={progress.answeredCount
              ? (isEn ? `${progress.score} out of 100` : `${progress.score} נקודות מתוך 100`)
              : (isEn ? 'Goal: 100' : 'היעד הוא 100 נקודות')}>
              {progress.answeredCount ? progress.score : 100}
            </strong>
            <span className="daily-dial-sub">
              {progress.answeredCount ? (isEn ? 'out of 100' : 'מתוך 100') : (isEn ? 'daily goal' : 'יעד יומי')}
            </span>
          </div>
        </div>
        <h1 id="daily-title">{isFinished ? rank.title :
          progress.answeredCount ? (isEn ? 'Ready to continue?' : 'ממשיכים מאיפה שעצרת') :
          (isEn ? 'How high can you score?' : 'כמה תוציאו היום?')}</h1>
        <div className="daily-detail" data-testid="home-daily-status">
          {isFinished ? (isEn ? `${progress.correctCount} of ${totalQuestions} correct` :
            `ענית נכון על ${progress.correctCount} מתוך ${totalQuestions} שאלות`) :
            progress.answeredCount ? <>{isEn ? 'Questions answered' : 'שאלות שנענו'} <b dir="ltr" data-testid="home-answered">{progress.answeredCount}/{totalQuestions}</b></> :
              (isEn ? '20 questions · 2 × 50:50 hints' : '20 שאלות · 2 רמזי 50:50')}
        </div>
        {isFinished && (
          <div className="daily-mini-grid" aria-hidden="true">
            {questions.slice(0, totalQuestions).map((q, i) => (
              <span
                key={q.id || i}
                className={`daily-mini-cell ${!q.isCorrect ? 'bad' : q.hint ? 'hint' : 'ok'}`}
              />
            ))}
          </div>
        )}
        {isFinished && <button type="button" className="daily-action" data-testid="open-share-btn"
          onClick={() => { trackEvent('share_clicked',{mode:'daily'}); setShareOpen(true); }}>
          <ShareIcon size={20} />{isEn ? 'Share result' : 'שתף תוצאה'}
        </button>}
        <button type="button" className={isFinished ? 'text-link-btn daily-review' : 'daily-action'}
          data-testid="start-game-cta" onClick={()=>onStartPlay('resume')}>
          {!isFinished && <PlayIcon size={18} />}
          {isFinished ? (isEn ? 'Review all answers' : 'סקירת כל התשובות') :
           progress.answeredCount ? (isEn ? `Continue question ${resumeOrder}` : `המשך משאלה ${resumeOrder}`) :
             (isEn ? 'Let’s play' : 'מתחילים')}
        </button>
        {progress.answeredCount > 0 && <MistakeReview key={(user?.id ?? 'guest') + progress.gameDate} questions={questions} />}
        <div hidden={!isFinished} className="daily-date">
          {isEn ? 'Next game in ' : 'משחק חדש בעוד '}
          <DailyCountdown rolloverAt={rolloverAt} onMidnightRollover={onMidnightRollover} />
        </div>
      </section>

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
    </section>
    {androidView && <AndroidUpdate isEn={isEn} />}
    {!installed && <section className="install-options">
      {platform === 'desktop' && <img src="/install.png" width="76" height="76" alt={isEn ? 'Scan to play on mobile' : 'סריקה למשחק בנייד'} />}
      <div>
        <div className="install-options-links">
          {platform !== 'android' && <a className="btn" href={BRAND.appStoreUrl}>{isEn ? 'App Store' : 'להורדה ב-App Store'}</a>}
          {platform !== 'ios' && (
            <a className="btn" download href="/downloads/MeahBaYom.apk?v=1.1.2">{isEn ? 'Download APK' : 'הורדת APK'}</a>
          )}
          {platform !== 'desktop' && <button className="text-link-btn" data-testid={'home-install-'+platform}
            onClick={() => openGuide(platform)}>{isEn ? 'Add to Home Screen' : 'הוספה למסך הבית'}</button>}
        </div>
      </div>
    </section>}
    <p data-testid="question-ai-disclosure" className="homeDisclosure">
      {isEn ? 'The questions were written with the help of AI and may contain errors.' :
        'השאלות נכתבו בעזרת בינה מלאכותית ועשויות לכלול טעויות.'}
    </p>
  </div>;
}
