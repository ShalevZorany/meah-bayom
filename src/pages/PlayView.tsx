import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CATEGORY_MAP,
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
import {
  getCategoryLabel,
  getDifficultyLabel,
  getQuestionExplanation,
  getQuestionOptions,
  getQuestionPrompt,
  getQuestionSource,
  useLanguage,
} from '../lib/i18n';

const OPTION_LETTERS_HE = ['א', 'ב', 'ג', 'ד'] as const;
const OPTION_LETTERS_EN = ['A', 'B', 'C', 'D'] as const;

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
  const { lang, isEn } = useLanguage();
  const optionLetters = isEn ? OPTION_LETTERS_EN : OPTION_LETTERS_HE;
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
        <div className="panel">{isEn ? 'No questions found.' : 'לא נמצאו שאלות להצגה.'}</div>
      </main>
    );
  }

  const roundNum = question.round;
  const roundStart = (roundNum - 1) * QUESTIONS_PER_ROUND + 1;
  const roundQuestions = questions.slice(roundStart - 1, roundStart - 1 + QUESTIONS_PER_ROUND);
  const category = CATEGORY_MAP[question.categoryId] ?? {
    nameHe: question.categoryId,
    nameEn: question.categoryId,
    colorHex: '#0E6BA8',
    iconKey: 'compass',
  };
  const displayPrompt = getQuestionPrompt(question, lang);
  const displayOptions = getQuestionOptions(question, lang);
  const displayExplanation = getQuestionExplanation(question, lang);
  const displaySource = getQuestionSource(question, lang);
  const displayCategoryName = getCategoryLabel(question.categoryId, lang, category.nameHe);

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
            explanationEn: res.explanationEn,
            sourceNameEn: res.sourceNameEn,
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
        setError(
          err instanceof Error
            ? err.message
            : isEn
              ? 'Could not save your answer. Check your connection and try again.'
              : 'לא ניתן היה לשמור את התשובה. בדוק את החיבור ונסה שוב.'
        );
      } finally {
        setSubmitting(false);
      }
    },
    [question, submitting, progress.gameDate, questions.length, onQuestionAnswered, onDayRolledOver, isEn]
  );

  // 60-second countdown timer per unanswered question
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
      setError(isEn ? 'Failed to send report, please try again.' : 'שליחת הדיווח נכשלה, נסה שוב.');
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
          <span>{isEn ? 'Board' : 'ללוח'}</span>
        </button>

        <div className="play-hud">
          <span className="hud-pill tabular" data-testid="play-question-counter">
            {isEn ? `Q ${question.order}/${questions.length}` : `שאלה ${question.order}/${questions.length}`}
          </span>
          <span className="hud-pill tabular" data-testid="play-score">
            {isEn ? `${progress.score} pts` : `${progress.score} נק'`}
          </span>
          {progress.currentStreak > 0 && (
            <span className="hud-pill streak tabular" data-testid="play-streak">
              {isEn ? `Streak ${progress.currentStreak}` : `רצף ${progress.currentStreak}`}
            </span>
          )}
        </div>
      </div>

      {/* 10-question progress strip for current round */}
      <div className="round-strip" aria-label={isEn ? `Round ${roundNum} progress` : `התקדמות בסבב ${roundNum}`}>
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
              title={isEn ? `Question ${rq.order}` : `שאלה ${rq.order}`}
              aria-label={isEn ? `Go to question ${rq.order}` : `מעבר לשאלה ${rq.order}`}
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
            className={`q-timer-fill ${secondsLeft <= 10 ? 'danger' : secondsLeft <= 20 ? 'warn' : ''}`}
            style={{ width: `${Math.max(0, (secondsLeft / QUESTION_TIME_SECONDS) * 100)}%` }}
          />
        </div>
        <div className="question-meta-row">
          <span
            className="category-badge"
            style={{ backgroundColor: category.colorHex }}
          >
            <CategoryIcon iconKey={category.iconKey} size={15} />
            <span>{displayCategoryName}</span>
          </span>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <span
              className={`q-timer-pill tabular ${secondsLeft <= 10 ? 'danger' : secondsLeft <= 20 ? 'warn' : ''}`}
              data-testid="question-timer"
              aria-label={isEn ? `${secondsLeft} seconds left` : `נותרו ${secondsLeft} שניות`}
              style={{ visibility: question.answered ? 'hidden' : 'visible' }}
            >
              {isEn ? `${secondsLeft}s` : `${secondsLeft} שנ׳`}
            </span>
            <span className="difficulty-tag">
              {isEn
                ? `Round ${roundNum} | ${getDifficultyLabel(question.difficulty, lang)}`
                : `סבב ${roundNum} | ${getDifficultyLabel(question.difficulty, lang)}`}
            </span>
          </div>
        </div>

        <h1 className="question-text" data-testid="question-prompt">
          {displayPrompt}
        </h1>

        <VisualPrompt
          visualType={question.visualType}
          visualPayload={question.visualPayload}
        />
      </article>

      <div className="answers-list" role="group" aria-label={isEn ? 'Answer choices' : 'אפשרויות תשובה'}>
        {displayOptions.map((opt, idx) => {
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
              <span className="answer-letter">{optionLetters[idx]}</span>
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
                ? isEn
                  ? 'Correct! +10 points'
                  : 'תשובה נכונה! +10 נקודות'
                : question.timedOut
                  ? isEn
                    ? "Time's up! (0 points)"
                    : 'נגמר הזמן! (0 נקודות)'
                  : isEn
                    ? 'Not quite'
                    : 'לא הפעם'}
            </span>
            {!question.isCorrect && question.correctIndex !== undefined && (
              <span style={{ fontSize: '0.86rem' }}>
                {isEn
                  ? `Answer: ${optionLetters[question.correctIndex]}`
                  : `הנכונה: ${optionLetters[question.correctIndex]}`}
              </span>
            )}
          </div>
          <p className="feedback-body">{displayExplanation}</p>
          <div className="feedback-foot">
            <span>{isEn ? `Source: ${displaySource}` : `מקור: ${displaySource}`}</span>
            <button
              type="button"
              className="text-link-btn"
              style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
              onClick={() => setReportOpen((v) => !v)}
            >
              <FlagIcon size={14} />
              <span>{isEn ? 'Report issue' : 'דווח על טעות'}</span>
            </button>
          </div>

          {reportOpen && (
            <form onSubmit={handleSendReport} style={{ marginTop: 12, paddingTop: 10, borderTop: '1px solid var(--border-soft)' }}>
              {reportSent ? (
                <div className="alert-box info" style={{ marginBottom: 0 }}>
                  {isEn
                    ? 'Report received and sent for editorial review.'
                    : 'הדיווח התקבל ונשלח לבדיקה במערכת הניהול.'}
                </div>
              ) : (
                <>
                  <div className="field" style={{ marginBottom: 8 }}>
                    <label htmlFor="rep-reason">{isEn ? 'Reason' : 'סיבת הדיווח'}</label>
                    <select
                      id="rep-reason"
                      className="select"
                      value={reportReason}
                      onChange={(e) => setReportReason(e.target.value)}
                    >
                      <option value="טעות עובדתית בתשובה">
                        {isEn ? 'Factual error in answer' : 'טעות עובדתית בתשובה'}
                      </option>
                      <option value="ניסוח לא ברור או שגיאת כתיב">
                        {isEn ? 'Unclear wording or typo' : 'ניסוח לא ברור או שגיאת כתיב'}
                      </option>
                      <option value="שאלה כפולה">{isEn ? 'Duplicate question' : 'שאלה כפולה'}</option>
                      <option value="אחר">{isEn ? 'Other' : 'אחר'}</option>
                    </select>
                  </div>
                  <div className="field" style={{ marginBottom: 8 }}>
                    <input
                      className="input"
                      type="text"
                      placeholder={isEn ? 'Short note (optional)' : 'הערה קצרה (לא חובה)'}
                      value={reportDetails}
                      onChange={(e) => setReportDetails(e.target.value)}
                    />
                  </div>
                  <button type="submit" className="btn btn-secondary btn-sm">
                    {isEn ? 'Submit report' : 'שלח דיווח'}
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
                  ? isEn
                    ? `Round ${roundNum} Summary`
                    : `לסיכום סבב ${roundNum}`
                  : isEn
                    ? 'Next Question'
                    : 'לשאלה הבאה'}
              </span>
              <NextArrowIcon size={17} />
            </button>
          </div>
        </section>
      )}

      {/* Round Summary Modal */}
      {roundSummaryNum !== null && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={isEn ? `Round ${roundSummaryNum} summary` : `סיכום סבב ${roundSummaryNum}`}
        >
          <div className="modal-sheet" style={{ textAlign: 'center' }}>
            <h2 className="modal-title">
              {isEn ? `Round ${roundSummaryNum} Complete!` : `סיימת את סבב ${roundSummaryNum}`}
            </h2>
            <p style={{ color: 'var(--ink-secondary)', marginTop: 0 }}>
              {isEn
                ? `You got ${summaryCorrect} out of ${QUESTIONS_PER_ROUND} questions right in this round.`
                : `ענית נכון על ${summaryCorrect} מתוך ${QUESTIONS_PER_ROUND} שאלות בסבב זה.`}
            </p>
            <div className="hero-metrics" style={{ marginBottom: 16 }}>
              <div className="metric-box">
                <span className="metric-value tabular">+{summaryCorrect * 10}</span>
                <span className="metric-label">{isEn ? 'This Round' : 'בסבב זה'}</span>
              </div>
              <div className="metric-box">
                <span className="metric-value tabular">{progress.score}</span>
                <span className="metric-label">{isEn ? 'Total Today' : 'סה״כ היום'}</span>
              </div>
              <div className="metric-box">
                <span className="metric-value tabular">{progress.bestStreak}</span>
                <span className="metric-label">{isEn ? 'Best Streak' : 'רצף שיא'}</span>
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
                  {isEn ? `Continue to Round ${roundSummaryNum + 1}` : `המשך לסבב ${roundSummaryNum + 1}`}
                </button>
              )}
              <button
                type="button"
                className="btn btn-secondary btn-block"
                onClick={() => setShareOpen(true)}
              >
                <ShareIcon size={16} />
                <span>{isEn ? 'Share Score' : 'שתף ופרסם תוצאה'}</span>
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-block"
                onClick={() => {
                  setRoundSummaryNum(null);
                  onBackHome();
                }}
              >
                {isEn ? 'Pause & Return Home' : 'עצור וחזור למסך הבית'}
              </button>
            </div>
          </div>
        </div>
      )}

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
          roundResults: Array.from({ length: 10 }, (_, idx) => {
            const qs = questions.slice(idx * QUESTIONS_PER_ROUND, (idx + 1) * QUESTIONS_PER_ROUND);
            return {
              round: idx + 1,
              answered: qs.filter((q) => q.answered).length,
              correct: qs.filter((q) => q.answered && q.isCorrect).length,
            };
          }),
          appUrl: window.location.origin,
          lang,
        }}
      />

      <ConfettiCelebration
        open={showPerfectModal}
        title={isEn ? '100 out of 100!' : 'מאה מתוך מאה!'}
        subtitle={
          isEn
            ? "Rare achievement: You answered all 100 of today's questions right for a perfect 1,000 points!"
            : 'הישג נדיר: ענית נכון על כל 100 השאלות של היום והגעת ל-1,000 נקודות מושלמות.'
        }
        onClose={() => setShowPerfectModal(false)}
      />
    </main>
  );
}
