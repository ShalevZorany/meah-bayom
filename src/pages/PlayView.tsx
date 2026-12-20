import { Modal } from '../components/Modal';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  CATEGORY_MAP,
  DAILY_QUESTION_COUNT,
  MAX_DAILY_SCORE,
  QUESTION_TIME_SECONDS,
  POINTS_PER_CORRECT,
  QUESTIONS_PER_ROUND,
  ROUNDS_PER_DAY,
  type ClientQuestion,
  type DailyProgress,
} from '../../shared/types';
import { CategoryIcon } from '../components/CategoryIcons';
import { VisualPrompt } from '../components/VisualPrompt';
import { ConfettiCelebration } from '../components/ConfettiCelebration';
import { ShareModal } from '../components/ShareModal';
import { MistakeReview, QuestionSource } from '../components/QuestionReview';
import { BackArrowIcon, FlagIcon, NextArrowIcon, ShareIcon } from '../components/UiIcons';
import { nextQuestion, nextRound, pendingChoice, questionDeadline, secondsRemaining, type AnswerChoice } from '../lib/playSession';
import { BRAND } from '../config/brand';
import { api, ApiError } from '../api/client';
import { trackEvent } from '../lib/analytics';
import {
  getCategoryLabel,
  getDifficultyLabel,
  getQuestionExplanation,
  getQuestionOptions,
  getQuestionPrompt,
  useLanguage,
} from '../lib/i18n';

const OPTION_LETTERS_HE = ['א', 'ב', 'ג', 'ד'] as const;
const OPTION_LETTERS_EN = ['A', 'B', 'C', 'D'] as const;

interface PlayProps {
  playerId: string;
  onSavingChange: (saving: boolean) => void;
  progress: DailyProgress;
  questions: ClientQuestion[];
  initialOrder: number;
  onBackHome: () => void;
  onQuestionAnswered: (
    order: number,
    patch: Partial<ClientQuestion>,
    nextProgress: Partial<DailyProgress>
  ) => void;
  onGameChanged: (message: string) => void;
}

export function PlayView(props: PlayProps) {
  const [order, setOrder] = useState(props.initialOrder);
  const question = props.questions.find(q => q.order === order) ?? props.questions[0];
  if (!question) return (
    <main className="container">
      <p role="alert">לא נמצאו שאלות להצגה.</p>
      <button className="btn btn-secondary" onClick={props.onBackHome}>חזרה ללוח</button>
    </main>
  );

  // A fresh component isolates the timer, submission and report state of each question.
  const sessionKey = `mb_question:${props.playerId}:${props.progress.gameDate}:${question.id}:${question.version ?? ''}`;
  return <PlayQuestion key={sessionKey} {...props} question={question} sessionKey={sessionKey} setOrder={setOrder} />;
}

function PlayQuestion({
  playerId, progress, questions, question, sessionKey, setOrder, onBackHome, onQuestionAnswered, onGameChanged, onSavingChange,
}: PlayProps & { question: ClientQuestion; sessionKey: string; setOrder: (order: number) => void }) {
  const { lang, isEn } = useLanguage();
  const optionLetters = isEn ? OPTION_LETTERS_EN : OPTION_LETTERS_HE;
  const [justAnswered, setJustAnswered] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [reportError, setReportError] = useState('');
  const inFlight = useRef(false);
  const mainRef = useRef<HTMLElement>(null);
  const feedbackRef = useRef<HTMLElement>(null);
  const errorRef = useRef<HTMLDivElement>(null);
  const [submitting, setSubmitting] = useState(false);
  const [showSummary, setShowSummary] = useState(false);
  const [showPerfectModal, setShowPerfectModal] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState('טעות עובדתית בתשובה');
  const [reportDetails, setReportDetails] = useState('');
  const [reportSent, setReportSent] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [deadline] = useState(() => {
    let saved = null;
    try { saved = sessionStorage.getItem(sessionKey); } catch { /* Storage may be disabled. */ }
    return questionDeadline(saved, Date.now());
  });
  const [secondsLeft, setSecondsLeft] = useState(() => secondsRemaining(deadline, Date.now()));
  const retryKey = sessionKey + ':retry';
  const [pending, setPending] = useState<AnswerChoice | null>(() => {
    if (question.answered) return null;
    try { return pendingChoice(sessionStorage.getItem(retryKey)); } catch { return null; }
  });

  // A confirmation from another tab supersedes a local network error.
  const awaitingSave = !question.answered && pending !== null;
  const [error, setError] = useState(pending === null ? '' : isEn ? 'Save not confirmed. Retry to save your answer.' : 'שמירת התשובה לא אושרה. נסו לשמור שוב.');

  useLayoutEffect(() => {
    window.scrollTo(0, 0);
    mainRef.current?.scrollTo(0, 0);
    mainRef.current?.querySelector('h1')?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    if (justAnswered && !showPerfectModal) {
      feedbackRef.current?.focus({ preventScroll: true });
      feedbackRef.current?.scrollIntoView({ block: 'nearest' });
    }
  }, [justAnswered, showPerfectModal]);

  useEffect(() => {
    if (error && awaitingSave) errorRef.current?.scrollIntoView({ block: 'center' });
  }, [error, awaitingSave]);

  const roundNum = question.round;
  const roundQuestions = questions.filter(q => q.round === roundNum);
  const next = nextQuestion(questions, question, justAnswered);
  const nextRoundStart = nextRound(questions, roundNum);
  const category = CATEGORY_MAP[question.categoryId] ?? {
    nameHe: question.categoryId,
    nameEn: question.categoryId,
    colorHex: '#0E6BA8',
    iconKey: 'compass',
  };
  const displayPrompt = getQuestionPrompt(question, lang);
  const displayOptions = getQuestionOptions(question, lang);
  const displayExplanation = getQuestionExplanation(question, lang);
  const displayCategoryName = getCategoryLabel(question.categoryId, lang, category.nameHe);

  const handleSelectOption = useCallback(
    async (choice: AnswerChoice, retry = false) => {
      if (question.answered || inFlight.current || (retry ? pending !== choice : pending !== null)) return;
      inFlight.current = true;
      const timedOut = choice === 'timeout' || (!retry && Date.now() >= deadline);
      const selectedIndex = timedOut ? undefined : choice;
      const lockedChoice = timedOut ? 'timeout' : choice;
      // Save before starting the request. A reload may happen without a catch or cleanup.
      try { sessionStorage.setItem(retryKey, String(lockedChoice)); } catch { /* Memory only. */ }
      setPending(lockedChoice);
      setError('');
      setSubmitting(true);
      onSavingChange(true);

      try {
        const res = await api.submitAnswer({
          playerId,
          questionOrder: question.order,
          questionId: question.id,
          version: question.version,
          selectedIndex,
          timedOut,
          gameDate: progress.gameDate,
        });

        setJustAnswered(true);
        setPending(null);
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
            sourceUrl: res.sourceUrl,
            explanationEn: res.explanationEn,
            sourceNameEn: res.sourceNameEn,
          },
          res.progress
        );

        if (!res.alreadyAnswered) {
          trackEvent('question_answered', {
            question_order: question.order,
            category_id: question.categoryId,
            difficulty: question.difficulty,
            is_correct: res.isCorrect,
            timed_out: Boolean(res.timedOut),
          });
          if (res.progress.answeredCount === 1) {
            trackEvent('daily_game_started');
          } else if (res.progress.answeredCount === DAILY_QUESTION_COUNT) {
            trackEvent('daily_game_completed', {
              total_score: res.progress.score,
              correct_count: res.progress.correctCount,
              best_streak: res.progress.bestStreak,
              is_perfect_100: res.progress.score >= MAX_DAILY_SCORE,
            });
          }
        }

        if (!res.alreadyAnswered && res.progress.answeredCount >= questions.length && res.progress.score >= MAX_DAILY_SCORE) {
          setShowPerfectModal(true);
        }
      } catch (err) {
        if (err instanceof ApiError && (err.status === 401 || err.status === 409)) {
          onGameChanged(err.message);
          return;
        }
        setError(
          err instanceof Error && !isEn
            ? err.message
            : isEn
              ? 'Could not save your answer. Check your connection and try again.'
              : 'לא ניתן היה לשמור את התשובה. בדוק את החיבור ונסה שוב.'
        );
      } finally {
        inFlight.current = false;
        setSubmitting(false);
        onSavingChange(false);
      }
    },
    [question, pending, deadline, playerId, progress.gameDate, questions.length, onQuestionAnswered, onGameChanged, onSavingChange, isEn, retryKey]
  );

  useEffect(() => {
    try {
      if (question.answered) {
        sessionStorage.removeItem(sessionKey);
        sessionStorage.removeItem(retryKey);
      } else if (!awaitingSave) {
        sessionStorage.setItem(sessionKey, String(deadline));
      }
    } catch { /* The in-memory clock still works without browser storage. */ }

    if (question.answered || awaitingSave || submitting) return;
    const tick = () => setSecondsLeft(secondsRemaining(deadline, Date.now()));
    const timer = window.setInterval(tick, 1000);
    const expiry = window.setTimeout(tick, Math.max(0, deadline - Date.now()));
    document.addEventListener('visibilitychange', tick);
    return () => {
      window.clearInterval(timer);
      window.clearTimeout(expiry);
      document.removeEventListener('visibilitychange', tick);
      // Leaving this question in the app pauses its remaining budget. A reload or
      // backgrounded tab still uses the absolute deadline, including elapsed time.
      try {
        sessionStorage.setItem(sessionKey, `paused:${Math.max(0, deadline - Date.now())}`);
      } catch { /* Storage may be disabled. */ }
    };
  }, [deadline, question.answered, awaitingSave, sessionKey, retryKey, submitting]);

  useEffect(() => {
    if (secondsLeft === 0 && !question.answered && !submitting && !awaitingSave) {
      void handleSelectOption('timeout');
    }
  }, [secondsLeft, question.answered, submitting, awaitingSave, handleSelectOption]);

  const handleNext = () => {
    if (next) {
      setOrder(next.order);
      return;
    }
    if (justAnswered) {
      trackEvent('round_completed', {
        round_number: roundNum,
        round_score: roundQuestions.filter(q => q.isCorrect).length * POINTS_PER_CORRECT,
        total_score: progress.score,
      });
    }
    setShowSummary(true);
  };

  const handleSendReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (reporting || reportSent) return;
    setReporting(true);
    setReportError('');
    try {
      await api.reportQuestion({
        questionId: question.id,
        reason: reportReason,
        details: reportDetails,
      });
      setReportSent(true);
      setReportDetails('');
    } catch {
      setReportError(isEn ? 'Failed to send report, please try again.' : 'שליחת הדיווח נכשלה. נסו שוב.');
    } finally {
      setReporting(false);
    }
  };

  const summaryCorrect = roundQuestions.filter(q => q.isCorrect).length;

  return (
    <main className="container" ref={mainRef}>
      <div className="play-topbar">
        <button type="button" className="btn btn-secondary btn-sm" disabled={submitting} onClick={onBackHome}>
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

      <div className="round-strip" role="group" aria-label={isEn ? `Round ${roundNum} progress` : `התקדמות בסבב ${roundNum}`}>
        {roundQuestions.map((rq) => {
          const current = rq.order === question.order;
          const cls = !rq.answered ? '' : rq.isCorrect ? 'ok' : 'bad';
          const status = !rq.answered ? ''
            : isEn ? (rq.timedOut ? ', timed out' : rq.isCorrect ? ', correct' : ', incorrect')
            : rq.timedOut ? ', נגמר הזמן' : rq.isCorrect ? ', תשובה נכונה' : ', תשובה שגויה';
          return (
            <button
              key={rq.order}
              type="button"
              className={`round-strip-seg ${cls} ${current ? 'current' : ''}`}
              aria-current={current ? 'step' : undefined}
              disabled={submitting || reporting}
              title={isEn ? `Question ${rq.order}` : `שאלה ${rq.order}`}
              aria-label={isEn ? `Go to question ${rq.order}${status}` : `מעבר לשאלה ${rq.order}${status}`}
              onClick={() => setOrder(rq.order)}
            >
              {rq.order}
            </button>
          );
        })}
      </div>

      {error && awaitingSave && (
        <div className="alert-box error" role="alert" ref={errorRef}>
          <p>{error}</p>
          <button type="button" className="btn btn-secondary" data-testid="retry-answer"
            disabled={submitting} onClick={() => handleSelectOption(pending, true)}>
            {isEn
              ? (pending === 'timeout' ? 'Time expired. Retry saving' : `Retry saving answer ${optionLetters[pending]}`)
              : pending === 'timeout' ? 'הזמן נגמר. נסו לשמור שוב' : `שמירה חוזרת של תשובה ${optionLetters[pending]}`}
          </button>
        </div>
      )}

      <article className="question-stage">
        <div
          className="q-timer-track"
          aria-hidden="true"
          style={{ visibility: question.answered || awaitingSave ? 'hidden' : 'visible' }}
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
            {awaitingSave ? (
              <span className="q-timer-pill warn" role="status">
                {isEn ? (submitting ? 'Saving...' : 'Pending') : (submitting ? 'שומר...' : 'ממתין לאישור')}
              </span>
            ) : !question.answered && (
              <span
                className={`q-timer-pill tabular ${secondsLeft <= 10 ? 'danger' : secondsLeft <= 20 ? 'warn' : ''}`}
                data-testid="question-timer"
                role="timer"
                aria-label={isEn ? `${secondsLeft} seconds left` : `נותרו ${secondsLeft} שניות`}
              >
                {isEn ? `${secondsLeft}s` : `${secondsLeft} שנ׳`}
              </span>
            )}
            <span className="difficulty-tag">
              {isEn
                ? `Round ${roundNum} | ${getDifficultyLabel(question.difficulty, lang)}`
                : `סבב ${roundNum} | ${getDifficultyLabel(question.difficulty, lang)}`}
            </span>
          </div>
        </div>

        <h1 tabIndex={-1} className="question-text" data-testid="question-prompt">
          {displayPrompt}
        </h1>

        <VisualPrompt
          visualType={question.visualType}
          visualPayload={question.visualPayload}
        />
      </article>

      <div className="answers-list" role="group" aria-label={isEn ? 'Answer choices' : 'אפשרויות תשובה'}>
        {displayOptions.map((opt, idx) => {
          let stateCls = awaitingSave && pending === idx ? 'pending' : '';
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
              disabled={question.answered || submitting || awaitingSave || secondsLeft === 0}
              onClick={() => handleSelectOption(idx)}
              data-testid={`answer-option-${idx}`}
            >
              <span className="answer-letter">{optionLetters[idx]}</span>
              <span className="answer-text">
                {opt}
                {stateCls === 'correct' && <span className="answer-caption">{isEn ? (question.isCorrect ? 'You got it right' : 'Correct answer') : (question.isCorrect ? 'בחרת נכון' : 'התשובה הנכונה')}</span>}
                {stateCls === 'wrong' && <span className="answer-caption">{isEn ? 'Your answer' : 'התשובה שבחרת'}</span>}
                {stateCls === 'pending' && <span className="answer-caption">{isEn ? 'Your choice' : 'הבחירה שלך'}</span>}
              </span>
            </button>
          );
        })}
      </div>

      {question.answered && (
        <section
          className={`feedback-card ${question.isCorrect ? 'ok' : 'bad'}`}
          ref={feedbackRef}
          tabIndex={-1}
          aria-live="polite"
          data-testid="answer-feedback"
        >
          <div className="feedback-head">
            <span>
              {question.isCorrect
                ? isEn
                  ? 'Correct! +10 points'
                  : `תשובה נכונה! קיבלת ${POINTS_PER_CORRECT} נקודות`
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
            <QuestionSource question={question} />
            <button
              type="button"
              className="text-link-btn feedback-report-btn"
              onClick={() => setReportOpen((v) => !v)}
            >
              <FlagIcon size={14} />
              <span>{isEn ? 'Report issue' : 'דווח על טעות'}</span>
            </button>
          </div>

          {reportOpen && (
            <form onSubmit={handleSendReport} style={{ marginTop: 12, paddingTop: 10, borderTop: '1px solid var(--border-soft)' }}>
              {reportError && <div className="alert-box error" role="alert">{reportError}</div>}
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
                      maxLength={500}
                      aria-label="הערה קצרה"
                      value={reportDetails}
                      onChange={(e) => setReportDetails(e.target.value)}
                    />
                  </div>
                  <button type="submit" disabled={reporting} className="btn btn-secondary btn-sm">
                    {isEn ? 'Submit report' : 'שלח דיווח'}
                  </button>
                </>
              )}
            </form>
          )}

          <div style={{ marginTop: 12 }}>
            <button
              type="button"
              className="btn btn-primary btn-block"
              disabled={reporting}
              onClick={handleNext}
              data-testid="next-question-btn"
            >
              <span>
                {!next
                  ? isEn
                    ? `Round ${roundNum} Summary`
                    : `לסיכום סבב ${roundNum}`
                  : isEn
                    ? 'Next Question'
                    : next.order === question.order + 1 ? 'לשאלה הבאה' : `לשאלה ${next.order}`}
              </span>
              <NextArrowIcon size={17} />
            </button>
          </div>
        </section>
      )}

      {/* Round Summary Modal */}
      {showSummary && (
        <Modal aria-label={isEn ? `Round ${roundNum} summary` : `סיכום סבב ${roundNum}`}
        >
          <div className="modal-sheet round-summary" style={{ textAlign: 'center' }}>
            <h2 className="modal-title">
              {isEn ? `Round ${roundNum} Complete!` : `סיימת את סבב ${roundNum}`}
            </h2>
            <p style={{ color: 'var(--ink-secondary)', marginTop: 0 }}>
              {isEn
                ? `You got ${summaryCorrect} out of ${QUESTIONS_PER_ROUND} questions right in this round.`
                : `ענית נכון על ${summaryCorrect} מתוך ${QUESTIONS_PER_ROUND} שאלות בסבב זה.`}
            </p>
            <div className="hero-metrics" style={{ marginBottom: 16 }}>
              <div className="metric-box">
                <span className="metric-value tabular" dir="ltr">+{summaryCorrect * POINTS_PER_CORRECT}</span>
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
              {nextRoundStart && (
                <button
                  type="button"
                  className="btn btn-primary btn-block"
                  onClick={() => setOrder(nextRoundStart.order)}
                  data-testid="continue-next-round-btn"
                >
                  {isEn ? `Continue to Round ${nextRoundStart.round}` : `המשך לסבב ${nextRoundStart.round}`}
                </button>
              )}
              <MistakeReview questions={roundQuestions} round={roundNum} />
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
                data-modal-close
                onClick={() => {
                  onBackHome();
                }}
              >
                {progress.answeredCount >= DAILY_QUESTION_COUNT
                  ? (isEn ? 'Return Home' : 'חזרה למסך הבית')
                  : (isEn ? 'Pause & Return Home' : 'עצור וחזור למסך הבית')}
              </button>
            </div>
          </div>
        </Modal>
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
          roundResults: Array.from({ length: ROUNDS_PER_DAY }, (_, idx) => {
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
