import { androidView } from '../lib/android';
import { Modal } from '../components/Modal';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  CATEGORY_MAP,
  DAILY_QUESTION_COUNT,
  QUESTION_TIME_SECONDS, DAILY_HINTS, HINT_POINTS, POINTS_PER_CORRECT,
  QUESTIONS_PER_ROUND,
  type ClientQuestion,
  type DailyProgress,
} from '../../shared/types';
import { VisualPrompt } from '../components/VisualPrompt';
import { ShareModal } from '../components/ShareModal';
import { MistakeReview, QuestionSource } from '../components/QuestionReview';
import { BackArrowIcon, FlagIcon, NextArrowIcon, ShareIcon } from '../components/UiIcons';
import { nextQuestion, pendingChoice, secondsRemaining, type AnswerChoice } from '../lib/playSession';
import { getDailyRank, getQuestionStage } from '../../shared/gameLogic';
import { BRAND } from '../config/brand';
import { api, ApiError } from '../api/client';
import { trackEvent } from '../lib/analytics';
import { detectMobilePlatform, isStandaloneWebApp } from '../lib/pwa';
import { shiftDateString } from '../../shared/israelTime';
import type { UserProfile } from '../../shared/types';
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
  isGuest?: boolean;
  rolloverAt: number;
  onSavingChange: (saving: boolean) => void;
  progress: DailyProgress;
  questions: ClientQuestion[];
  initialOrder: number;
  onBackHome: () => void;
  onChallengeFriend?: () => void;
  onRequestAuth?: () => void;
  onOpenReminder?: () => void;
  onOpenInstallGuide?: (platform: 'ios' | 'android') => void;
  onGuestProfileSaved?: (user: UserProfile) => void;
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
  const sessionKey = `mb_daily20:${props.playerId}:${props.progress.gameDate}:${question.id}:${question.version ?? ''}`;
  return <PlayQuestion key={sessionKey} {...props} question={question} sessionKey={sessionKey} setOrder={setOrder} />;
}

function PlayQuestion({
  playerId, isGuest = false, rolloverAt, progress, questions, question, sessionKey, setOrder, onBackHome, onChallengeFriend, onRequestAuth, onOpenReminder, onOpenInstallGuide, onGuestProfileSaved, onQuestionAnswered, onGameChanged, onSavingChange,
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
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState('טעות עובדתית בתשובה');
  const [reportDetails, setReportDetails] = useState('');
  const [reportSent, setReportSent] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [percentile, setPercentile] = useState<{ beatenPercent: number; totalPlayers: number } | null>(null);
  const [midnightLeft, setMidnightLeft] = useState(() => Math.max(0, rolloverAt - Date.now()));
  const [guestName, setGuestName] = useState('');
  const [guestSaving, setGuestSaving] = useState(false);
  const [guestSaveError, setGuestSaveError] = useState('');
  const [guestSavedDone, setGuestSavedDone] = useState(false);
  const [guestDismissed, setGuestDismissed] = useState(() => {
    try { return localStorage.getItem('mb_guest_prompt_dismissed') === progress.gameDate; } catch { return false; }
  });
  const [installDismissed, setInstallDismissed] = useState(() => {
    try { return localStorage.getItem('mb_install_prompt_seen') === '1'; } catch { return false; }
  });
  const guestShownLogged = useRef(false);
  const mobilePlatform = detectMobilePlatform();
  const showInstallOffer = mobilePlatform !== 'desktop' && !androidView && !isStandaloneWebApp() && !installDismissed;
  const showGuestCard = isGuest && !guestDismissed && !guestSavedDone;
  useEffect(() => {
    if (!showSummary) return;
    const t = window.setInterval(() => setMidnightLeft(Math.max(0, rolloverAt - Date.now())), 1000);
    return () => window.clearInterval(t);
  }, [showSummary, rolloverAt]);
  useEffect(() => {
    if (!showSummary) return;
    try {
      const prev = localStorage.getItem('mb_last_play_date');
      if (prev && prev === shiftDateString(progress.gameDate, -1)) {
        trackEvent('day_after_return', { mode: 'daily' });
      }
      localStorage.setItem('mb_last_play_date', progress.gameDate);
    } catch { /* optional */ }
    if (showGuestCard && !guestShownLogged.current) {
      guestShownLogged.current = true;
      trackEvent('guest_save_shown', { mode: 'daily' });
    }
  }, [showSummary, showGuestCard, progress.gameDate]);
  const formatMidnight = (ms: number) => {
    const s = Math.max(0, Math.ceil(ms / 1000));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = s % 60;
    return [h, m, sec].map((n) => String(n).padStart(2, '0')).join(':');
  };
  const handleSaveGuestProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    const nickname = guestName.trim();
    if (nickname.length < 2) {
      setGuestSaveError(isEn ? 'Choose a name with at least 2 characters.' : 'יש להזין כינוי של לפחות 2 תווים.');
      return;
    }
    setGuestSaving(true);
    setGuestSaveError('');
    try {
      const reg = await api.register({ nickname, avatarId: 'owl' });
      const answers = questions
        .filter((q) => q.answered)
        .map((q) => ({
          questionOrder: q.order,
          questionId: q.id,
          selectedIndex: q.selectedIndex,
          timedOut: q.timedOut,
          hint: q.hint,
        }));
      await api.claimGuestGame({ gameDate: progress.gameDate, answers });
      trackEvent('guest_save_accepted', { mode: 'daily' });
      setGuestSavedDone(true);
      onGuestProfileSaved?.(reg.user);
    } catch (err) {
      setGuestSaveError(err instanceof Error ? err.message : (isEn ? 'Could not save profile.' : 'שמירת הפרופיל נכשלה. נסו כינוי אחר.'));
    } finally {
      setGuestSaving(false);
    }
  };
  const [turn, setTurn] = useState<Awaited<ReturnType<typeof api.turn>>>();
  const [deadline,setDeadline] = useState(0);
  const [secondsLeft,setSecondsLeft] = useState(QUESTION_TIME_SECONDS);
  const [loadingTurn,setLoadingTurn] = useState(false);
  const busy = useRef(false);
  const guestUsedHints = questions.filter((q) => Boolean(q.hint)).length;
  async function loadTurn(hint?: ClientQuestion['hint']) {
    if (busy.current || question.answered || inFlight.current) return;
    if (isGuest) {
      const storageKey = `mb_guest_turn:${progress.gameDate}:${question.order}`;
      if (!hint) {
        let savedEnd = 0;
        let savedHint: ClientQuestion['hint'] | null = question.hint ?? null;
        let savedVisible: number[] | undefined;
        try {
          const raw = sessionStorage.getItem(storageKey);
          if (raw) {
            const parsed = JSON.parse(raw);
            savedEnd = Number(parsed.deadline) || 0;
            savedHint = parsed.hint ?? savedHint;
            savedVisible = Array.isArray(parsed.visible) ? parsed.visible : undefined;
          }
        } catch { /* optional */ }
        const end = savedEnd > 0 ? savedEnd : Date.now() + QUESTION_TIME_SECONDS * 1000;
        try {
          sessionStorage.setItem(storageKey, JSON.stringify({ deadline: end, hint: savedHint, visible: savedVisible }));
        } catch { /* optional */ }
        const rem = Math.max(0, end - Date.now());
        setTurn({ hint: savedHint, visible: savedVisible, hintsLeft: Math.max(0, DAILY_HINTS - guestUsedHints), remainingMs: rem, started: false, applied: false });
        setDeadline(end);
        setSecondsLeft(Math.ceil(rem / 1000));
        if (question.order === 1 && !savedEnd) trackEvent('game_start', { mode: 'daily' });
        return;
      }
      if (question.hint || turn?.hint || guestUsedHints >= DAILY_HINTS) return;
      busy.current = true;
      setLoadingTurn(true);
      try {
        let visible: number[] | undefined;
        let nextEnd = deadline;
        if (hint === 'half') {
          const res = await api.guestHint(progress.gameDate, question);
          visible = res.visible;
        } else {
          nextEnd = deadline + QUESTION_TIME_SECONDS * 1000;
        }
        try {
          sessionStorage.setItem(storageKey, JSON.stringify({ deadline: nextEnd, hint, visible }));
        } catch { /* optional */ }
        const rem = Math.max(0, nextEnd - Date.now());
        setTurn({ hint, visible, hintsLeft: Math.max(0, DAILY_HINTS - guestUsedHints - 1), remainingMs: rem, started: false, applied: true });
        setDeadline(nextEnd);
        setSecondsLeft(Math.ceil(rem / 1000));
        question.hint = hint;
        trackEvent(hint === 'half' ? 'hint_half' : 'hint_time', { mode: 'daily' });
      } catch (err) {
        if (err instanceof ApiError && err.status === 409) return onGameChanged(err.message);
        setError(isEn ? 'Connection lost' : 'החיבור נקטע');
      } finally {
        setLoadingTurn(false);
        busy.current = false;
      }
      return;
    }
    busy.current = true;
    setLoadingTurn(true);
    try {
      const state = await api.turn(progress.gameDate,question,hint);
      setTurn(state);
      setDeadline(Date.now()+state.remainingMs);
      setSecondsLeft(Math.ceil(state.remainingMs/1000));
      if (state.started) trackEvent('game_start',{mode:'daily'});
      if (state.applied && state.hint) trackEvent(state.hint === 'half' ? 'hint_half' : 'hint_time', { mode: 'daily' });
      if (!awaitingSave) setError('');
    } catch (err) {
      if (err instanceof ApiError && [401,409].includes(err.status)) return onGameChanged(err.message);
      setTurn(undefined);
      setError(isEn ? 'Connection lost' : 'החיבור נקטע');
    } finally {
      setLoadingTurn(false);
      busy.current=false;
    }
  }
  useEffect(()=>{ void loadTurn(); },[sessionKey]);
  useEffect(() => {
    if (!showSummary) return;
    let cancelled = false;
    api.getPercentile(progress.score, progress.gameDate)
      .then((res) => { if (!cancelled) setPercentile(res.percentile); })
      .catch(() => { if (!cancelled) setPercentile(null); });
    return () => { cancelled = true; };
  }, [showSummary, progress.score, progress.gameDate]);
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
    if (justAnswered) {
      feedbackRef.current?.focus({ preventScroll: true });
      feedbackRef.current?.scrollIntoView({ block: 'nearest' });
    }
  }, [justAnswered]);

  useEffect(() => {
    if (error && awaitingSave) errorRef.current?.scrollIntoView({ block: 'center' });
  }, [error, awaitingSave]);

  const roundNum = question.round;
  const roundQuestions = questions.filter(q => q.round === roundNum);
  const next = nextQuestion(questions, question, justAnswered);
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
  const stage = getQuestionStage(question.order, lang);
  const hintsLeft = turn?.hintsLeft ?? Math.max(0, DAILY_HINTS - questions.filter(q => q.hint).length);
  const usedHintsCount = questions.filter(q => Boolean(q.hint)).length;
  const dailyRank = getDailyRank(progress.score, usedHintsCount, lang);

  const handleSelectOption = useCallback(
    async (choice: AnswerChoice, retry = false) => {
      if (busy.current || question.answered || inFlight.current || (retry ? pending !== choice : pending !== null)) return;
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
        if (isGuest) {
          const activeHint = turn?.hint ?? question.hint;
          const res = await api.guestCheck({
            gameDate: progress.gameDate,
            questionOrder: question.order,
            questionId: question.id,
            selectedIndex,
            timedOut,
            hint: activeHint ?? undefined,
          });
          const nextAnswered = progress.answeredCount + 1;
          const nextCorrect = progress.correctCount + (res.isCorrect ? 1 : 0);
          const nextScore = progress.score + res.pointsEarned;
          const nextStreak = res.isCorrect ? progress.currentStreak + 1 : 0;
          const nextBest = Math.max(progress.bestStreak, nextStreak);
          setPending(null);
          setJustAnswered(true);
          onQuestionAnswered(
            question.order,
            {
              answered: true,
              hint: res.hint,
              selectedIndex: res.selectedIndex,
              isCorrect: res.isCorrect,
              timedOut: res.timedOut,
              correctIndex: res.correctIndex,
              explanation: res.explanation,
              sourceName: res.sourceName,
              explanationEn: res.explanationEn,
              sourceNameEn: res.sourceNameEn,
            },
            {
              answeredCount: nextAnswered,
              correctCount: nextCorrect,
              score: nextScore,
              currentStreak: nextStreak,
              bestStreak: nextBest,
            }
          );
          trackEvent('question_answered', { mode: 'daily', question_order: question.order, category_id: question.categoryId, is_correct: Number(res.isCorrect), timed_out: Number(!!res.timedOut) });
          if (nextAnswered === DAILY_QUESTION_COUNT) {
            trackEvent('game_completed', { mode: 'daily' });
          }
          return;
        }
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
            hint: res.hint,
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
          const count=res.progress.answeredCount;

          trackEvent('question_answered',{mode:'daily',question_order:question.order,category_id:question.categoryId,
            is_correct:Number(res.isCorrect),timed_out:Number(!!res.timedOut)});
          if(count===DAILY_QUESTION_COUNT) trackEvent('game_completed',{mode:'daily'});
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
    if (question.answered) {
      try { sessionStorage.removeItem(retryKey); } catch {}
    }
    if (!turn || question.answered || awaitingSave || submitting || loadingTurn) return;
    const tick = () => setSecondsLeft(secondsRemaining(deadline, Date.now()));
    const timer = window.setInterval(tick, 1000);
    const expiry = window.setTimeout(tick, Math.max(0, deadline - Date.now()));
    document.addEventListener('visibilitychange', tick);
    return () => {
      window.clearInterval(timer);
      window.clearTimeout(expiry);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [deadline, turn, loadingTurn, question.answered, awaitingSave, sessionKey, retryKey, submitting]);

  useEffect(() => {
    if (turn && !loadingTurn && secondsLeft === 0 && !question.answered && !submitting && !awaitingSave) {
      void handleSelectOption('timeout');
    }
  }, [secondsLeft, turn, loadingTurn, question.answered, submitting, awaitingSave, handleSelectOption]);

  const handleNext = () => {
    if (next) {
      setOrder(next.order);
      return;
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
    <main className="container play-scroll" ref={mainRef}>
      <div className="play-topbar-clean">
        <button type="button" className="play-back-btn" disabled={submitting} onClick={onBackHome}>
          <BackArrowIcon size={16} />
          <span>{isEn ? 'Board' : 'ללוח'}</span>
        </button>

        <div className="play-center-hud">
          <span className="tabular" data-testid="play-question-counter">
            {isEn ? `Q ${question.order}/${questions.length}` : `שאלה ${question.order}/${questions.length}`}
          </span>
          <span className="play-stage-tag">{stage.label}</span>
        </div>

        <div className="play-score-hud">
          <span className="tabular" data-testid="play-score">
            {isEn ? `${progress.score} pts` : `${progress.score} נק'`}
          </span>
          {progress.currentStreak >= 2 && (
            <span className="hud-pill streak tabular" style={{ padding: '2px 7px', fontSize: '0.74rem' }} data-testid="play-streak">
              {isEn ? `${progress.currentStreak}×` : `×${progress.currentStreak}`}
            </span>
          )}
        </div>
      </div>

      <div className="play-progress-strip" aria-hidden="true">
        {questions.map((q) => {
          const cls = q.answered
            ? (!q.isCorrect ? 'bad' : q.hint ? 'hint' : 'ok')
            : q.order === question.order ? 'current' : '';
          return <span key={q.id} className={`play-progress-seg ${cls}`} />;
        })}
      </div>

      {error && !awaitingSave && <div className="alert-box error" role="alert">{error}</div>}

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
            style={{ width: `${Math.max(0, (secondsLeft / (turn?.hint==="time" ? 2 * QUESTION_TIME_SECONDS : QUESTION_TIME_SECONDS)) * 100)}%` }}
          />
        </div>
        <div className="question-meta-row">
          <span className="category-chip-soft">
            <span className="category-chip-dot" style={{ backgroundColor: category.colorHex }} aria-hidden="true" />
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
              {getDifficultyLabel(question.difficulty, lang)}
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
          if (!question.answered && turn?.visible && !turn.visible.includes(idx)) return null;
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
              disabled={!turn || loadingTurn || question.answered || submitting || awaitingSave || secondsLeft === 0}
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
                ? question.hint
                  ? isEn ? `Nice with hint! +${HINT_POINTS}` : `נכון עם רמז! +${HINT_POINTS} נקודות`
                  : isEn ? `Spot on! +${POINTS_PER_CORRECT}` : `בול! +${POINTS_PER_CORRECT} נקודות`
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
              <span>{isEn ? 'Report issue' : 'דווח על שאלה'}</span>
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
                      <option value="שאלה דו-משמעית">
                        {isEn ? 'Ambiguous question' : 'שאלה דו-משמעית'}
                      </option>
                      <option value="שגיאת כתיב">{isEn ? 'Typo' : 'שגיאת כתיב'}</option>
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
        </section>
      )}

      {/* Docked Bottom Action Bar (zero layout jump, always under thumb) */}
      <div className="play-bottom-dock">
        <div className="play-bottom-dock-inner">
          {question.answered ? (
            <button
              type="button"
              className="btn btn-primary btn-block"
              style={{ minHeight: 50, fontSize: '1.04rem' }}
              disabled={reporting}
              onClick={handleNext}
              data-testid="next-question-btn"
            >
              <span>
                {!next
                  ? isEn
                    ? 'Daily results'
                    : 'לתוצאות היום'
                  : isEn
                    ? 'Next Question'
                    : next.order === question.order + 1 ? 'לשאלה הבאה' : `לשאלה ${next.order}`}
              </span>
              <NextArrowIcon size={17} />
            </button>
          ) : (
            <div className="play-hint-dock">
              <div className="play-hint-status">
                <div className="play-hint-pips" aria-hidden="true">
                  {Array.from({ length: DAILY_HINTS }, (_, i) => (
                    <span key={i} className={`play-hint-pip ${i >= hintsLeft ? 'used' : ''}`} />
                  ))}
                </div>
                <span className="play-hint-label">
                  {isEn ? `${hintsLeft} hints · +${HINT_POINTS} pts` : `${hintsLeft} רמזים · +${HINT_POINTS} נק׳ עם רמז`}
                </span>
              </div>
              <div className="play-hint-actions">
                {loadingTurn ? (
                  <span className="play-hint-label">…</span>
                ) : !turn ? (
                  <button type="button" className="play-hint-btn" onClick={() => loadTurn()}>
                    {isEn ? 'Retry' : 'נסו שוב'}
                  </button>
                ) : turn.hint || question.hint ? (
                  <span className="play-hint-active-pill">
                    {(turn.hint || question.hint) === 'time' ? (isEn ? '+30s active' : '+30 שנ׳ הופעל') : '50:50 הופעל'}
                  </span>
                ) : hintsLeft > 0 ? (
                  <>
                    <button type="button" className="play-hint-btn" disabled={awaitingSave || submitting || !secondsLeft} onClick={() => loadTurn('half')}>
                      50:50
                    </button>
                    <button type="button" className="play-hint-btn" disabled={awaitingSave || submitting || !secondsLeft} onClick={() => loadTurn('time')}>
                      {isEn ? '+30s' : '+30 שנ׳'}
                    </button>
                  </>
                ) : (
                  <span className="play-hint-label">{isEn ? 'No hints left' : 'אין רמזים'}</span>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Peak-End Daily Results Modal */}
      {showSummary && (
        <Modal aria-label={isEn ? 'Daily results' : 'תוצאות היום'}>
          <div className="modal-sheet round-summary" style={{ textAlign: 'center' }}>
            <div className="results-scorecard">
              <span className={`results-rank-badge ${dailyRank.tier}`}>
                {isEn ? `${summaryCorrect} of ${QUESTIONS_PER_ROUND} correct` : `${summaryCorrect} מתוך ${QUESTIONS_PER_ROUND} נכונות`}
              </span>
              <h2 className="results-rank-title">{dailyRank.title}</h2>
              <p className="results-rank-sub">{dailyRank.subtitle}</p>

              <div className="results-tile-grid" aria-hidden="true">
                {questions.slice(0, DAILY_QUESTION_COUNT).map((q, i) => (
                  <span
                    key={q.id || i}
                    className={`results-tile ${!q.isCorrect ? 'bad' : q.hint ? 'hint' : 'ok'}`}
                  />
                ))}
              </div>

              <div className="hero-metrics">
                <div className="metric-box">
                  <span className="metric-value tabular">{progress.score}/100</span>
                  <span className="metric-label">{isEn ? 'Score' : 'ניקוד'}</span>
                </div>
                <div className="metric-box">
                  <span className="metric-value tabular" data-testid="results-day-streak">{progress.dayStreak}</span>
                  <span className="metric-label">{isEn ? 'Streak' : 'רצף'}</span>
                </div>
                <div className="metric-box">
                  <span className="metric-value tabular" data-testid="results-best-streak">{Math.max(progress.dayStreak, progress.longestDayStreak ?? 0)}</span>
                  <span className="metric-label">{isEn ? 'Best' : 'שיא'}</span>
                </div>
              </div>

              {percentile && (
                <div className="percentile-pill" style={{ marginBottom: 0 }} data-testid="daily-percentile">
                  {isEn
                    ? `You beat ${percentile.beatenPercent}% of players today`
                    : `עקפת ${percentile.beatenPercent}% מהשחקנים שסיימו היום`}
                </div>
              )}

              <div className="results-meta-row" style={{ marginBottom: 0, fontSize: '0.8rem' }}>
                <span>{isEn ? `Hints used: ${usedHintsCount}` : `רמזים שנוצלו: ${usedHintsCount}`}</span>
                <span>•</span>
                <span className="tabular" data-testid="results-countdown">
                  {isEn ? `Next game in ${formatMidnight(midnightLeft)}` : `המשחק הבא בעוד ${formatMidnight(midnightLeft)}`}
                </span>
              </div>

              {progress.dayStreak === 0 && (progress.longestDayStreak ?? 0) > 0 && (
                <p className="streak-encourage" style={{ margin: 0 }}>
                  {isEn ? 'Great moment to start a new streak today.' : 'הזדמנות מעולה להתחיל רצף חדש היום.'}
                </p>
              )}
            </div>

            <div style={{ display: 'grid', gap: 9 }}>
              <button
                type="button"
                className="btn btn-primary btn-block"
                style={{ minHeight: 50, fontSize: '1.04rem' }}
                data-testid="results-share-btn"
                onClick={() => { trackEvent('share_clicked',{mode:'daily'}); setShareOpen(true); }}
              >
                <ShareIcon size={17} />
                <span>{isEn ? 'Share Result' : 'שתף תוצאה'}</span>
              </button>
              {onChallengeFriend && (
                <button
                  type="button"
                  className="btn btn-warm btn-block"
                  data-testid="challenge-friend-btn"
                  onClick={() => {
                    onChallengeFriend();
                  }}
                >
                  <span>{isEn ? 'Challenge a Friend to a Duel' : 'אתגר חבר לדו-קרב'}</span>
                </button>
              )}
            </div>

            {showGuestCard ? (
              <form className="guest-save-card" style={{ marginTop: 12, marginBottom: 0 }} onSubmit={handleSaveGuestProfile} data-testid="guest-save-card">
                <strong>{isEn ? 'Save your name & streak' : 'שמרו את השם והרצף'}</strong>
                <p>{isEn ? 'Keep today’s score and history with no password required.' : 'כדי שהתוצאה, הרצף וההיסטוריה של היום יישמרו - בלי סיסמה.'}</p>
                <div className="guest-save-row">
                  <input
                    className="input"
                    type="text"
                    maxLength={24}
                    placeholder={isEn ? 'Pick a nickname' : 'בחרו כינוי'}
                    value={guestName}
                    onChange={(e) => setGuestName(e.target.value)}
                    data-testid="guest-nickname-input"
                  />
                  <button type="submit" className="btn btn-primary btn-sm" disabled={guestSaving} data-testid="guest-save-submit">
                    {guestSaving ? '...' : (isEn ? 'Save' : 'שמירה')}
                  </button>
                </div>
                {guestSaveError && <small className="alert-box error" role="alert" style={{ margin: '6px 0 0', padding: '6px 8px' }}>{guestSaveError}</small>}
                <button
                  type="button"
                  className="text-link-btn"
                  data-testid="guest-save-skip"
                  onClick={() => {
                    try { localStorage.setItem('mb_guest_prompt_dismissed', progress.gameDate); } catch { /* optional */ }
                    setGuestDismissed(true);
                    trackEvent('guest_save_dismissed', { mode: 'daily' });
                  }}
                >
                  {isEn ? 'Skip for today' : 'דלג היום'}
                </button>
              </form>
            ) : guestSavedDone ? (
              <div className="alert-box info" style={{ marginTop: 12, marginBottom: 0 }}>
                {isEn ? 'Profile saved! Your score and streak are preserved.' : 'הפרופיל נשמר! התוצאה והרצף של היום שמורים בחשבון שלך.'}
              </div>
            ) : showInstallOffer && onOpenInstallGuide ? (
              <div className="install-offer-card" style={{ marginTop: 12, marginBottom: 0 }} data-testid="post-game-install-card">
                <span>
                  {mobilePlatform === 'ios'
                    ? (isEn ? 'Add to Home Screen from Safari for one-tap access tomorrow.' : 'הוסיפו למסך הבית מדפדפן Safari לגישה מהירה מחר.')
                    : (isEn ? 'Add to your Home Screen or download the latest Android APK.' : 'הוסיפו למסך הבית או הורידו את קובץ ה-APK ל-Android.')}
                </span>
                <div className="install-offer-actions">
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => {
                      trackEvent('install_clicked', { mode: 'daily' });
                      try { localStorage.setItem('mb_install_prompt_seen', '1'); } catch { /* optional */ }
                      setInstallDismissed(true);
                      onOpenInstallGuide(mobilePlatform === 'android' ? 'android' : 'ios');
                    }}
                  >
                    {isEn ? 'Add to Home Screen' : 'הוספה למסך הבית'}
                  </button>
                  {mobilePlatform === 'ios' ? <a className="btn btn-primary btn-sm" href={BRAND.appStoreUrl}>{isEn ? 'App Store' : 'App Store'}</a> : (
                    <a
                      className="btn btn-secondary btn-sm"
                      href="/downloads/MeahBaYom.apk"
                      onClick={() => {
                        trackEvent('apk_download_clicked', { mode: 'daily' });
                        try { localStorage.setItem('mb_install_prompt_seen', '1'); } catch { /* optional */ }
                        setInstallDismissed(true);
                      }}
                    >
                      {isEn ? 'Download APK' : 'הורדת APK'}
                    </a>
                  )}
                  <button
                    type="button"
                    className="text-link-btn"
                    onClick={() => {
                      try { localStorage.setItem('mb_install_prompt_seen', '1'); } catch { /* optional */ }
                      setInstallDismissed(true);
                    }}
                  >
                    {isEn ? 'Not now' : 'לא עכשיו'}
                  </button>
                </div>
              </div>
            ) : null}

            <div className="results-utility-row">
              {onOpenReminder && (
                <button
                  type="button"
                  className="text-link-btn"
                  data-testid="results-reminder-btn"
                  onClick={onOpenReminder}
                >
                  {isEn ? 'Daily reminder' : 'תזכורת יומית'}
                </button>
              )}
              {isGuest && !showGuestCard && !guestSavedDone && onRequestAuth && (
                <button type="button" className="text-link-btn" onClick={onRequestAuth}>
                  {isEn ? 'Save score' : 'שמירת ניקוד'}
                </button>
              )}
              <button
                type="button"
                className="text-link-btn"
                data-modal-close
                onClick={onBackHome}
              >
                {progress.answeredCount >= DAILY_QUESTION_COUNT
                  ? (isEn ? 'Return Home' : 'חזרה הביתה')
                  : (isEn ? 'Pause & Home' : 'חזרה ללוח')}
              </button>
            </div>
            <div style={{ marginTop: 8 }}>
              <MistakeReview questions={roundQuestions} />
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
          results: questions.map(({isCorrect,hint})=>({isCorrect,hint})),
          appUrl: BRAND.gameUrl,
          lang,
        }}
      />

    </main>
  );
}
