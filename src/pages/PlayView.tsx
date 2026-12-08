import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CATEGORY_MAP,
  DIFFICULTY_LABELS,
  QUESTION_TIME_SECONDS,
  QUESTIONS_PER_ROUND,
  type ClientQuestion,
  type DailyProgress,
} from '../../shared/types';
import { CategoryIcon } from '../components/CategoryIcons';
import { VisualPrompt } from '../components/VisualPrompt';
import { ConfettiCelebration } from '../components/ConfettiCelebration';
import { ShareModal } from '../components/ShareModal';
import { BackArrowIcon, FlagIcon, NextArrowIcon, ShareIcon } from '../components/UiIcons';
import { BRAND } from '../config/brand';
import { api, ApiError } from '../api/client';
import { trackEvent } from '../lib/analytics';

const OPTION_LETTERS = ['א', 'ב', 'ג', 'ד'] as const;

export function PlayView({
  progress,
  questions,
  initialOrder,
  onBackHome,
  onQuestionAnswered,
  onDayRolledOver,
}: {
  progress: DailyProgress;
  questions: ClientQuestion[];
  initialOrder: number;
  onBackHome: () => void;
  onQuestionAnswered: (
    order: number,
    patch: Partial<ClientQuestion>,
    nextProgress: Partial<DailyProgress>
  ) => void;
  onDayRolledOver: () => void;
}) {
  const [currentOrder, setCurrentOrder] = useState(initialOrder);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [roundSummaryNum, setRoundSummaryNum] = useState<number | null>(null);
  const [showPerfectModal, setShowPerfectModal] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState('טעות עובדתית בתשובה');
  const [reportDetails, setReportDetails] = useState('');
  const [reportSent, setReportSent] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(QUESTION_TIME_SECONDS);

  useEffect(() => {
    setCurrentOrder(initialOrder);
  }, [initialOrder]);

  useEffect(() => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
  }, [currentOrder]);

  const question = useMemo(
    () => questions.find((q) => q.order === currentOrder) ?? questions[0],
    [questions, currentOrder]
  );

  if (!question) {
    return (
      <main className="container" style={{ paddingTop: 24 }}>
        <div className="panel">לא נמצאו שאלות להצגה.</div>
      </main>
    );
  }

  const roundNum = question.round;
  const roundStart = (roundNum - 1) * QUESTIONS_PER_ROUND + 1;
  const roundQuestions = questions.slice(roundStart - 1, roundStart - 1 + QUESTIONS_PER_ROUND);
  const category = CATEGORY_MAP[question.categoryId] ?? {
    nameHe: question.categoryId,
    colorHex: '#0E6BA8',
    iconKey: 'compass',
  };

  const handleSelectOption = useCallback(
    async (selectedIndex?: number, timedOut = false) => {
      if (!question || question.answered || submitting) return;
      setError('');
      setSubmitting(true);

      try {
        const res = await api.submitAnswer({
          questionOrder: question.order,
          selectedIndex,
          timedOut,
          gameDate: progress.gameDate,
        });

        onQuestionAnswered(
          question.order,
          {
            answered: true,
            selectedIndex: res.selectedIndex,
            isCorrect: res.isCorrect,
            timedOut: res.timedOut,
            correctIndex: res.correctIndex,
            explanation: res.explanation,
            sourceName: res.sourceName,
          },
          res.progress
        );

        trackEvent('question_answered', {
          question_order: question.order,
          category_id: question.categoryId,
          difficulty: question.difficulty,
          is_correct: res.isCorrect,
          timed_out: Boolean(res.timedOut),
        });

        if (res.progress.answeredCount >= questions.length) {
          trackEvent('daily_game_completed', {
            total_score: res.progress.score,
            correct_count: res.progress.correctCount,
            best_streak: res.progress.bestStreak,
            is_perfect_100: res.progress.score >= 1000,
          });
        }

        if (res.progress.answeredCount >= questions.length && res.progress.score >= 1000) {
          setShowPerfectModal(true);
        }
      } catch (err) {
        if (err instanceof ApiError && err.code === 'DAY_ROLLED_OVER') {
          onDayRolledOver();
          return;
        }
        setError(err instanceof Error ? err.message : 'לא ניתן היה לשמור את התשובה. בדוק את החיבור ונסה שוב.');
      } finally {
        setSubmitting(false);
      }
    },
    [question, submitting, progress.gameDate, questions.length, onQuestionAnswered, onDayRolledOver]
  );

  // 30-second countdown timer per unanswered question
  useEffect(() => {
    if (!question || question.answered || roundSummaryNum !== null) {
      return;
    }
    setSecondsLeft(QUESTION_TIME_SECONDS);
    const timer = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          window.clearInterval(timer);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [question?.id, question?.answered, roundSummaryNum]);

  useEffect(() => {
    if (secondsLeft === 0 && question && !question.answered && !submitting && roundSummaryNum === null) {
      handleSelectOption(undefined, true);
    }
  }, [secondsLeft, question, submitting, roundSummaryNum, handleSelectOption]);

  const handleNext = () => {
    setReportOpen(false);
    setReportSent(false);
    setError('');

    const isEndOfRound = question.order % QUESTIONS_PER_ROUND === 0;
    const allInRoundAnswered = roundQuestions.every((q) => q.answered);

    if (isEndOfRound && allInRoundAnswered) {
      const roundScore = roundQuestions.filter((q) => q.isCorrect).length * 10;
      trackEvent('round_completed', {
        round_number: roundNum,
        round_score: roundScore,
        total_score: progress.score,
      });
      setRoundSummaryNum(roundNum);
      return;
    }

    if (currentOrder < questions.length) {
      setCurrentOrder(currentOrder + 1);
    } else {
      onBackHome();
    }
  };

  const handleContinueAfterRound = () => {
    const nextOrder = (roundSummaryNum ?? roundNum) * QUESTIONS_PER_ROUND + 1;
    setRoundSummaryNum(null);
    if (nextOrder <= questions.length) {
      setCurrentOrder(nextOrder);
    } else {
      onBackHome();
    }
  };

  const handleSendReport = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.reportQuestion({
        questionId: question.id,
        reason: reportReason,
        details: reportDetails,
      });
      setReportSent(true);
      setReportDetails('');
      setTimeout(() => setReportOpen(false), 1200);
    } catch {
      setError('שליחת הדיווח נכשלה, נסה שוב.');
    }
  };

  const summaryRoundQuestions =
    roundSummaryNum !== null
      ? questions.slice((roundSummaryNum - 1) * QUESTIONS_PER_ROUND, roundSummaryNum * QUESTIONS_PER_ROUND)
      : [];
  const summaryCorrect = summaryRoundQuestions.filter((q) => q.isCorrect).length;

  return (
    <main className="container">
      <div className="play-topbar">
        <button type="button" className="btn btn-secondary btn-sm" onClick={onBackHome}>
          <BackArrowIcon size={16} />
          <span>ללוח</span>
        </button>

        <div className="play-hud">
          <span className="hud-pill tabular" data-testid="play-question-counter">
            שאלה {question.order}/{questions.length}
          </span>
          <span className="hud-pill tabular" data-testid="play-score">
            {progress.score} נק'
          </span>
          {progress.currentStreak > 0 && (
            <span className="hud-pill streak tabular" data-testid="play-streak">
              רצף {progress.currentStreak}
            </span>
          )}
        </div>
      </div>

      {/* 10-question progress strip for current round */}
      <div className="round-strip" aria-label={`התקדמות בסבב ${roundNum}`}>
        {roundQuestions.map((rq) => {
          const cls =
            rq.order === question.order
              ? 'current'
              : !rq.answered
                ? ''
                : rq.isCorrect
                  ? 'ok'
                  : 'bad';
          return (
            <button
              key={rq.order}
              type="button"
              className={`round-strip-seg ${cls}`}
              style={{ border: 'none', padding: 0 }}
              title={`שאלה ${rq.order}`}
              aria-label={`מעבר לשאלה ${rq.order}`}
              onClick={() => setCurrentOrder(rq.order)}
            />
          );
        })}
      </div>

      {error && <div className="alert-box error">{error}</div>}

      <article className="question-stage" aria-live="polite">
        <div
          className="q-timer-track"
          aria-hidden="true"
          style={{ visibility: question.answered ? 'hidden' : 'visible' }}
        >
          <div
            className={`q-timer-fill ${secondsLeft <= 5 ? 'danger' : secondsLeft <= 10 ? 'warn' : ''}`}
            style={{ width: `${Math.max(0, (secondsLeft / QUESTION_TIME_SECONDS) * 100)}%` }}
          />
        </div>
        <div className="question-meta-row">
          <span
            className="category-badge"
            style={{ backgroundColor: category.colorHex }}
          >
            <CategoryIcon iconKey={category.iconKey} size={15} />
            <span>{category.nameHe}</span>
          </span>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <span
              className={`q-timer-pill tabular ${secondsLeft <= 5 ? 'danger' : secondsLeft <= 10 ? 'warn' : ''}`}
              data-testid="question-timer"
              aria-label={`נותרו ${secondsLeft} שניות`}
              style={{ visibility: question.answered ? 'hidden' : 'visible' }}
            >
              {secondsLeft} שנ׳
            </span>
            <span className="difficulty-tag">
              סבב {roundNum} | {DIFFICULTY_LABELS[question.difficulty]}
            </span>
          </div>
        </div>

        <h1 className="question-text" data-testid="question-prompt">
          {question.prompt}
        </h1>

        <VisualPrompt
          visualType={question.visualType}
          visualPayload={question.visualPayload}
        />
      </article>

      <div className="answers-list" role="group" aria-label="אפשרויות תשובה">
        {question.options.map((opt, idx) => {
          let stateCls = '';
          if (question.answered) {
            if (idx === question.correctIndex) {
              stateCls = 'correct';
            } else if (idx === question.selectedIndex && !question.isCorrect) {
              stateCls = 'wrong';
            } else {
              stateCls = 'dimmed';
            }
          }

          return (
            <button
              key={`${question.id}-${idx}`}
              type="button"
              className={`answer-btn ${stateCls}`}
              disabled={question.answered || submitting}
              onClick={() => handleSelectOption(idx)}
              data-testid={`answer-option-${idx}`}
            >
              <span className="answer-letter">{OPTION_LETTERS[idx]}</span>
              <span className="answer-text">{opt}</span>
            </button>
          );
        })}
      </div>

      {question.answered && (
        <section
          className={`feedback-card ${question.isCorrect ? 'ok' : 'bad'}`}
          aria-live="assertive"
          data-testid="answer-feedback"
        >
          <div className="feedback-head">
            <span>
              {question.isCorrect
                ? 'תשובה נכונה! +10 נקודות'
                : question.timedOut
                  ? 'נגמר הזמן! (0 נקודות)'
                  : 'לא הפעם'}
            </span>
            {!question.isCorrect && question.correctIndex !== undefined && (
              <span style={{ fontSize: '0.86rem' }}>
                הנכונה: {OPTION_LETTERS[question.correctIndex]}
              </span>
            )}
          </div>
          <p className="feedback-body">{question.explanation}</p>
          <div className="feedback-foot">
            <span>מקור: {question.sourceName}</span>
            <button
              type="button"
              className="text-link-btn"
              style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
              onClick={() => setReportOpen((v) => !v)}
            >
              <FlagIcon size={14} />
              <span>דווח על טעות</span>
            </button>
          </div>

          {reportOpen && (
            <form onSubmit={handleSendReport} style={{ marginTop: 12, paddingTop: 10, borderTop: '1px solid var(--border-soft)' }}>
              {reportSent ? (
                <div className="alert-box info" style={{ marginBottom: 0 }}>
                  הדיווח התקבל ונשלח לבדיקה במערכת הניהול.
                </div>
              ) : (
                <>
                  <div className="field" style={{ marginBottom: 8 }}>
                    <label htmlFor="rep-reason">סיבת הדיווח</label>
                    <select
                      id="rep-reason"
                      className="select"
                      value={reportReason}
                      onChange={(e) => setReportReason(e.target.value)}
                    >
                      <option>טעות עובדתית בתשובה</option>
                      <option>ניסוח לא ברור או שגיאת כתיב</option>
                      <option>שאלה כפולה</option>
                      <option>אחר</option>
                    </select>
                  </div>
                  <div className="field" style={{ marginBottom: 8 }}>
                    <input
                      className="input"
                      type="text"
                      placeholder="הערה קצרה (לא חובה)"
                      value={reportDetails}
                      onChange={(e) => setReportDetails(e.target.value)}
                    />
                  </div>
                  <button type="submit" className="btn btn-secondary btn-sm">
                    שלח דיווח
                  </button>
                </>
              )}
            </form>
          )}

          <div style={{ marginTop: 10 }}>
            <button
              type="button"
              className="btn btn-primary btn-block"
              onClick={handleNext}
              data-testid="next-question-btn"
            >
              <span>
                {question.order % QUESTIONS_PER_ROUND === 0
                  ? `לסיכום סבב ${roundNum}`
                  : 'לשאלה הבאה'}
              </span>
              <NextArrowIcon size={17} />
            </button>
          </div>
        </section>
      )}

      {/* Round Summary Modal */}
      {roundSummaryNum !== null && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label={`סיכום סבב ${roundSummaryNum}`}>
          <div className="modal-sheet" style={{ textAlign: 'center' }}>
            <h2 className="modal-title">סיימת את סבב {roundSummaryNum}</h2>
            <p style={{ color: 'var(--ink-secondary)', marginTop: 0 }}>
              ענית נכון על {summaryCorrect} מתוך {QUESTIONS_PER_ROUND} שאלות בסבב זה.
            </p>
            <div className="hero-metrics" style={{ marginBottom: 16 }}>
              <div className="metric-box">
                <span className="metric-value tabular">+{summaryCorrect * 10}</span>
                <span className="metric-label">בסבב זה</span>
              </div>
              <div className="metric-box">
                <span className="metric-value tabular">{progress.score}</span>
                <span className="metric-label">סה״כ היום</span>
              </div>
              <div className="metric-box">
                <span className="metric-value tabular">{progress.bestStreak}</span>
                <span className="metric-label">רצף שיא</span>
              </div>
            </div>
            <div style={{ display: 'grid', gap: 10 }}>
              {roundSummaryNum < 10 && (
                <button
                  type="button"
                  className="btn btn-primary btn-block"
                  onClick={handleContinueAfterRound}
                  data-testid="continue-next-round-btn"
                >
                  המשך לסבב {roundSummaryNum + 1}
                </button>
              )}
              <button
                type="button"
                className="btn btn-secondary btn-block"
                onClick={() => setShareOpen(true)}
              >
                <ShareIcon size={16} />
                <span>שתף ופרסם תוצאה</span>
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-block"
                onClick={() => {
                  setRoundSummaryNum(null);
                  onBackHome();
                }}
              >
                עצור וחזור למסך הבית
              </button>
            </div>
          </div>
        </div>
      )}

      <ShareModal
        open={shareOpen}
        onClose={() => setShareOpen(false)}
        params={{
          appName: BRAND.name,
          gameDate: progress.gameDate,
          score: progress.score,
          answeredCount: progress.answeredCount,
          correctCount: progress.correctCount,
          bestStreak: progress.bestStreak,
          roundResults: Array.from({ length: 10 }, (_, idx) => {
            const qs = questions.slice(idx * QUESTIONS_PER_ROUND, (idx + 1) * QUESTIONS_PER_ROUND);
            return {
              round: idx + 1,
              answered: qs.filter((q) => q.answered).length,
              correct: qs.filter((q) => q.answered && q.isCorrect).length,
            };
          }),
          appUrl: window.location.origin,
        }}
      />

      <ConfettiCelebration
        open={showPerfectModal}
        title="מאה מתוך מאה!"
        subtitle="הישג נדיר: ענית נכון על כל 100 השאלות של היום והגעת ל-1,000 נקודות מושלמות."
        onClose={() => setShowPerfectModal(false)}
      />
    </main>
  );
}
