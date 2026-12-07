import { useEffect, useState } from 'react';
import {
  DAILY_QUESTION_COUNT,
  QUESTIONS_PER_ROUND,
  ROUNDS_PER_DAY,
  type ClientQuestion,
  type DailyProgress,
  type UserProfile,
} from '../../shared/types';
import { buildWhatsAppShareText } from '../../shared/gameLogic';
import { BRAND } from '../config/brand';

function formatCountdown(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function HomeView({
  user,
  progress,
  questions,
  onStartPlay,
  onOpenRound,
  onOpenLeaderboard,
  onOpenAuth,
  onMidnightRollover,
}: {
  user: UserProfile | null;
  progress: DailyProgress;
  questions: ClientQuestion[];
  onStartPlay: () => void;
  onOpenRound: (roundNum: number) => void;
  onOpenLeaderboard: () => void;
  onOpenAuth: () => void;
  onMidnightRollover: () => void;
}) {
  const [msLeft, setMsLeft] = useState(progress.msUntilMidnight);
  const [shareCopied, setShareCopied] = useState(false);

  useEffect(() => {
    setMsLeft(progress.msUntilMidnight);
    const startedAt = Date.now();
    const timer = window.setInterval(() => {
      const next = progress.msUntilMidnight - (Date.now() - startedAt);
      if (next <= 0) {
        window.clearInterval(timer);
        onMidnightRollover();
      } else {
        setMsLeft(next);
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [progress.msUntilMidnight, progress.gameDate, onMidnightRollover]);

  const totalQuestions = questions.length || DAILY_QUESTION_COUNT;
  const pct = Math.min(100, Math.round((progress.answeredCount / totalQuestions) * 100));
  const isFinished = progress.answeredCount >= totalQuestions && totalQuestions > 0;

  // Build 10 round summaries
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
      score: correct * 10,
      completed: qs.length > 0 && answered === qs.length,
    };
  });

  const nextActiveRound =
    rounds.find((r) => !r.completed)?.round ?? ROUNDS_PER_DAY;

  const handleShareWhatsApp = () => {
    const text = buildWhatsAppShareText({
      appName: BRAND.name,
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
    });
    const waUrl = `https://wa.me/?text=${encodeURIComponent(text)}`;
    window.open(waUrl, '_blank', 'noopener,noreferrer');
    navigator.clipboard?.writeText(text).then(() => {
      setShareCopied(true);
      setTimeout(() => setShareCopied(false), 2500);
    }).catch(() => {});
  };

  return (
    <main className="container">
      <section className="hero-board" aria-label="תקציר המשחק היומי">
        <div className="hero-date-row">
          <span className="date-chip">{progress.hebrewDate}</span>
          <span className="countdown-chip tabular" title="זמן למשחק הבא בחצות שעון ישראל">
            משחק חדש בעוד {formatCountdown(msLeft)}
          </span>
        </div>

        <div className="hero-metrics">
          <div className="metric-box">
            <span className="metric-value tabular" data-testid="home-answered">
              {progress.answeredCount}/{totalQuestions}
            </span>
            <span className="metric-label">שאלות היום</span>
          </div>
          <div className="metric-box">
            <span className="metric-value tabular" data-testid="home-score">
              {progress.score}
            </span>
            <span className="metric-label">ניקוד יומי</span>
          </div>
          <div className="metric-box">
            <span className="metric-value tabular" data-testid="home-day-streak">
              {progress.dayStreak}
            </span>
            <span className="metric-label">רצף ימים</span>
          </div>
        </div>

        <div
          className="daily-meter-track"
          role="progressbar"
          aria-valuenow={progress.answeredCount}
          aria-valuemin={0}
          aria-valuemax={totalQuestions}
          aria-label="התקדמות יומית"
        >
          <div
            className={`daily-meter-fill ${isFinished ? 'complete' : ''}`}
            style={{ width: `${pct}%` }}
          />
        </div>

        {!user ? (
          <div style={{ display: 'grid', gap: 10 }}>
            <button
              type="button"
              className="btn btn-primary btn-block"
              data-testid="start-game-cta"
              onClick={onOpenAuth}
            >
              התחל את 100 השאלות של היום
            </button>
            <p style={{ margin: 0, textAlign: 'center', fontSize: '0.84rem', color: 'var(--ink-secondary)' }}>
              בחירת כינוי בלבד, ללא מייל, ללא טלפון וללא פרסומות.
            </p>
          </div>
        ) : (
          <div style={{ display: 'grid', gap: 10 }}>
            <button
              type="button"
              className={`btn ${isFinished ? 'btn-warm' : 'btn-primary'} btn-block`}
              data-testid="start-game-cta"
              onClick={onStartPlay}
            >
              {isFinished
                ? 'צפה בשאלות היום ובהסברים'
                : progress.answeredCount > 0
                  ? `המשך משאלה ${Math.min(progress.answeredCount + 1, totalQuestions)} (סבב ${nextActiveRound})`
                  : 'התחל את משחק היום'}
            </button>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <button type="button" className="btn btn-secondary btn-sm" onClick={onOpenLeaderboard}>
                טבלת המובילים
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={progress.answeredCount === 0}
                onClick={handleShareWhatsApp}
              >
                {shareCopied ? 'הועתק לשיתוף' : 'שתף בוואטסאפ'}
              </button>
            </div>
          </div>
        )}
      </section>

      <div className="section-head">
        <h2 className="section-title">לוח 10 הסבבים</h2>
        <span className="section-meta tabular">
          {rounds.filter((r) => r.completed).length} מתוך 10 הושלמו
        </span>
      </div>

      <section className="rounds-grid" aria-label="עשרת הסבבים היומיים">
        {rounds.map((r) => {
          const isCurrent = !isFinished && r.round === nextActiveRound;
          return (
            <button
              key={r.round}
              type="button"
              className={`round-tile ${r.completed ? 'completed' : isCurrent ? 'active' : ''}`}
              onClick={() => (user ? onOpenRound(r.round) : onOpenAuth())}
              data-testid={`round-tile-${r.round}`}
            >
              <div className="round-tile-top">
                <span className="round-num">סבב {r.round}</span>
                <span className="round-score tabular">
                  {r.answered > 0 ? `${r.score} נק'` : '10 שאלות'}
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
    </main>
  );
}
