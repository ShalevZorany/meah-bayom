import { useEffect, useState } from 'react';
import {
  DAILY_QUESTION_COUNT,
  QUESTIONS_PER_ROUND,
  POINTS_PER_CORRECT,
  ROUNDS_PER_DAY,
  type ClientQuestion,
  type DailyProgress,
  type UserProfile,
} from '../../shared/types';
import { formatEnglishDate } from '../../shared/israelTime';
import type { PlayTarget } from '../lib/playSession';
import { BRAND } from '../config/brand';
import { ShareModal } from '../components/ShareModal';
import { MistakeReview } from '../components/QuestionReview';
import { AppleLogoIcon, BellIcon, LockIcon, PlayIcon, ShareIcon, SmartphoneIcon, TrophyIcon } from '../components/UiIcons';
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
  onOpenLeaderboard,
  onOpenInstallGuide,
  onOpenReminder,
  showInstallBanner = false,
  onMidnightRollover,
}: {
  user: UserProfile | null;
  progress: DailyProgress;
  rolloverAt: number;
  questions: ClientQuestion[];
  notice: string;
  onRetrySync?: () => void;
  onStartPlay: (target: PlayTarget) => void;
  onOpenLeaderboard: () => void;
  onOpenInstallGuide?: () => void;
  onOpenReminder?: () => void;
  showInstallBanner?: boolean;
  onMidnightRollover: () => void;
}) {
  const { lang, isEn } = useLanguage();
  const [shareOpen, setShareOpen] = useState(false);
  const [bannerDismissed, setBannerDismissed] = useState(() => {
    try {
      return localStorage.getItem('pwa_banner_dismissed') === '1';
    } catch {
      return false;
    }
  });

  const totalQuestions = questions.length || DAILY_QUESTION_COUNT;
  const pct = Math.min(100, Math.round((progress.answeredCount / totalQuestions) * 100));
  const isFinished = progress.answeredCount >= totalQuestions && totalQuestions > 0;

  const rounds = Array.from({ length: ROUNDS_PER_DAY }, (_, idx) => {
    const roundNum = idx + 1;
    const qs = questions.slice(idx * QUESTIONS_PER_ROUND, (idx + 1) * QUESTIONS_PER_ROUND);
    const answered = qs.filter((q) => q.answered).length;
    const correct = qs.filter((q) => q.answered && q.isCorrect).length;
    return {
      round: roundNum,
      questions: qs,
      answered,
      correct,
      score: correct * POINTS_PER_CORRECT,
      completed: qs.length > 0 && answered === qs.length,
    };
  });

  const firstUnanswered = questions.find(q => !q.answered);
  const nextActiveRound = firstUnanswered?.round ?? ROUNDS_PER_DAY;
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
            <span className="metric-label">{isEn ? "Today's Questions" : 'שאלות היום'}</span>
          </div>
          <div className="metric-box">
            <span className="metric-value tabular" data-testid="home-score">
              {progress.score}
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
                    ? "Review Today's Questions & Explanations"
                    : 'צפה בשאלות היום ובהסברים'
                  : progress.answeredCount > 0
                    ? isEn
                      ? `Continue from Question ${resumeOrder} (Round ${nextActiveRound})`
                      : `המשך משאלה ${resumeOrder} (סבב\u00a0${nextActiveRound})`
                    : isEn
                      ? "Start Today's Game"
                      : 'התחל את משחק היום'}
            </span>
          </button>

          <p
            data-testid="question-ai-disclosure"
            style={{ margin: 0, fontSize: '0.78rem', lineHeight: 1.4, color: 'var(--ink-secondary)', textAlign: 'center' }}
          >
            {isEn
              ? 'The questions were written with the help of AI and may contain errors.'
              : 'השאלות נכתבו בעזרת בינה מלאכותית ועשויות לכלול טעויות.'}
          </p>

          {user && <MistakeReview key={user.id + progress.gameDate} questions={questions} />}
          <div className="home-secondary-actions">
            <button type="button" className="btn btn-secondary btn-sm" onClick={onOpenLeaderboard}>
              <TrophyIcon size={16} />
              <span>{isEn ? 'Leaderboard' : 'טבלת המובילים'}</span>
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setShareOpen(true)}
              disabled={!progress.answeredCount}
              data-testid="open-share-btn"
            >
              <ShareIcon size={16} />
              <span>{isEn ? 'Share Score' : 'שתף ופרסם'}</span>
            </button>
          </div>
        </div>
      </section>

      {showInstallBanner && !bannerDismissed && onOpenInstallGuide && (
        <section className="pwa-banner" aria-label={isEn ? 'Add to Home Screen' : 'הוספה למסך הבית'}>
          <div className="pwa-banner-text">
            <SmartphoneIcon size={18} />
            <span>
              {isEn
                ? 'Add to Home Screen (iPhone / Android) for app mode & reminders'
                : 'הוסיפו למסך הבית (אייפון / אנדרואיד) לגישה מהירה והתראות'}
            </span>
          </div>
          <div className="pwa-banner-actions">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={onOpenInstallGuide}
              data-testid="home-install-guide-btn"
            >
              {isEn ? 'How?' : 'איך מוסיפים?'}
            </button>
            {onOpenReminder && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={onOpenReminder}
                data-testid="home-reminder-btn"
                title={isEn ? 'Daily reminder' : 'תזכורת יומית'}
              >
                <BellIcon size={15} />
              </button>
            )}
            <button
              type="button"
              className="icon-btn"
              style={{ width: 32, height: 32 }}
              aria-label={isEn ? 'Dismiss' : 'סגירה'}
              onClick={() => {
                setBannerDismissed(true);
                try {
                  localStorage.setItem('pwa_banner_dismissed', '1');
                } catch {
                  // ignore
                }
              }}
            >
              ✕
            </button>
          </div>
        </section>
      )}

      <div className="section-head home-rounds-head">
        <h2 className="section-title">{isEn ? '10 Daily Rounds' : 'לוח 10 הסבבים'}</h2>
        <span className="section-meta tabular">
          {rounds.filter((r) => r.completed).length}/10 {isEn ? 'completed' : 'הושלמו'}
        </span>
      </div>

      <section className="rounds-grid" aria-label={isEn ? 'Daily rounds' : 'סבבי המשחק היומי'}>
        {rounds.map((r) => {
          const isCurrent = r.round === firstUnanswered?.round;
          const isLocked = r.round > nextActiveRound;
          return (
            <button
              key={r.round}
              type="button"
              className={`round-tile ${isLocked ? '' : r.completed ? 'completed' : isCurrent ? 'active' : ''}`}
              disabled={isLocked}
              onClick={() => onStartPlay(r.round)}
              aria-label={isLocked
                ? isEn ? `Round ${r.round}, locked` : `סבב ${r.round} נעול`
                : isEn ? `Round ${r.round}, ${r.answered} of ${QUESTIONS_PER_ROUND} answered, ${r.score} points`
                  : `סבב ${r.round}, נענו ${r.answered} מתוך ${QUESTIONS_PER_ROUND} שאלות, ${r.score} נקודות`}
              data-testid={`round-tile-${r.round}`}
            >
              <div className="round-tile-top">
                <span className="round-num">{isLocked && <LockIcon size={13} />}{isEn ? `Round ${r.round}` : `סבב ${r.round}`}</span>
                <span className="round-score tabular">
                  {r.answered > 0
                    ? isEn
                      ? `${r.score} pts`
                      : `${r.score} נק'`
                    : isEn
                      ? `${QUESTIONS_PER_ROUND} questions`
                      : `${QUESTIONS_PER_ROUND} שאלות`}
                </span>
              </div>
              <div className="round-dots" aria-hidden="true">
                {Array.from({ length: QUESTIONS_PER_ROUND }, (_, i) => {
                  const q = r.questions[i];
                  const cls = !q || !q.answered ? '' : q.isCorrect ? 'ok' : 'bad';
                  return <span key={i} className={`round-dot ${cls}`} />;
                })}
              </div>
            </button>
          );
        })}
      </section>

      <a className="app-store-link" href={BRAND.appStoreUrl} target="_blank" rel="noopener noreferrer">
        <AppleLogoIcon />
        <span>
          {isEn ? 'On iPhone?' : 'משתמשי אייפון?'}{' '}
          <strong>{isEn ? 'Download here' : 'הורידו כאן'}</strong>
        </span>
      </a>

      <ShareModal
        open={shareOpen}
        onClose={() => setShareOpen(false)}
        params={{
          appName: isEn ? '100 a Day' : BRAND.name,
          gameDate: progress.gameDate,
          score: progress.score,
          answeredCount: progress.answeredCount,
          correctCount: progress.correctCount,
          bestStreak: progress.bestStreak,
          roundResults: rounds.map((r) => ({
            round: r.round,
            correct: r.correct,
            answered: r.answered,
          })),
          appUrl: window.location.origin,
          lang,
        }}
      />
    </main>
  );
}
