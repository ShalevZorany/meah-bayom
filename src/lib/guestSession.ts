import {
  DAILY_HINTS,
  HINT_POINTS,
  POINTS_PER_CORRECT,
  type ClientQuestion,
  type DailyProgress,
  type Hint,
} from '../../shared/types';

const GUEST_STORAGE_PREFIX = 'mb_guest_daily:';
const LEGACY_TURN_PREFIX = 'mb_guest_turn:';

export interface GuestHintRecord {
  questionId: string;
  hint: Hint;
  visible: number[];
}

export interface GuestAnswerRecord {
  questionId: string;
  version?: string;
  selectedIndex?: number;
  timedOut: boolean;
  isCorrect: boolean;
  correctIndex: number;
  explanation: string;
  sourceName: string;
  sourceUrl?: string;
  explanationEn?: string;
  sourceNameEn?: string;
  hint?: Hint;
}

export interface GuestDailyState {
  gameDate: string;
  hints: Record<string, GuestHintRecord>;
  answers: Record<string, GuestAnswerRecord>;
  completedAt: string | null;
}

function emptyGuestState(gameDate: string): GuestDailyState {
  return {
    gameDate,
    hints: {},
    answers: {},
    completedAt: null,
  };
}

function storageKey(gameDate: string): string {
  return `${GUEST_STORAGE_PREFIX}${gameDate}`;
}

function isOptionIndex(n: unknown): n is number {
  return typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= 3;
}

function isValidVisible(visible: unknown): visible is number[] {
  return (
    Array.isArray(visible) &&
    visible.length === 2 &&
    visible.every(isOptionIndex) &&
    visible[0] !== visible[1]
  );
}

function cleanupStaleStorage(activeGameDate?: string): void {
  try {
    if (typeof localStorage !== 'undefined') {
      const stale: string[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (!k || !k.startsWith(GUEST_STORAGE_PREFIX)) continue;
        if (!activeGameDate || k !== storageKey(activeGameDate)) {
          stale.push(k);
        }
      }
      for (const k of stale) localStorage.removeItem(k);
    }
  } catch {
    // Storage may be disabled.
  }
  try {
    if (typeof sessionStorage !== 'undefined') {
      const legacy: string[] = [];
      for (let i = 0; i < sessionStorage.length; i++) {
        const k = sessionStorage.key(i);
        if (k && k.startsWith(LEGACY_TURN_PREFIX)) legacy.push(k);
      }
      for (const k of legacy) sessionStorage.removeItem(k);
    }
  } catch {
    // Storage may be disabled.
  }
}

function persistGuestDaily(state: GuestDailyState): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(storageKey(state.gameDate), JSON.stringify(state));
  } catch {
    // Ignore quota / privacy mode errors.
  }
}

export function loadGuestDaily(gameDate: string): GuestDailyState {
  cleanupStaleStorage(gameDate);
  try {
    if (typeof localStorage === 'undefined') return emptyGuestState(gameDate);
    const raw = localStorage.getItem(storageKey(gameDate));
    if (!raw) return emptyGuestState(gameDate);
    const parsed = JSON.parse(raw) as Partial<GuestDailyState> | null;
    if (!parsed || parsed.gameDate !== gameDate) return emptyGuestState(gameDate);

    const hints: Record<string, GuestHintRecord> = {};
    if (parsed.hints && typeof parsed.hints === 'object') {
      for (const [k, rec] of Object.entries(parsed.hints)) {
        if (
          /^\d+$/.test(k) &&
          rec &&
          typeof rec.questionId === 'string' &&
          rec.hint === 'half' &&
          isValidVisible(rec.visible)
        ) {
          hints[k] = {
            questionId: rec.questionId,
            hint: 'half',
            visible: [...rec.visible].sort((a, b) => a - b),
          };
        }
      }
    }

    const answers: Record<string, GuestAnswerRecord> = {};
    if (parsed.answers && typeof parsed.answers === 'object') {
      for (const [k, rec] of Object.entries(parsed.answers)) {
        if (
          /^\d+$/.test(k) &&
          rec &&
          typeof rec.questionId === 'string' &&
          typeof rec.timedOut === 'boolean' &&
          isOptionIndex(rec.correctIndex) &&
          (rec.timedOut ? rec.selectedIndex === undefined : isOptionIndex(rec.selectedIndex)) &&
          typeof rec.explanation === 'string' &&
          typeof rec.sourceName === 'string'
        ) {
          answers[k] = {
            questionId: rec.questionId,
            version: typeof rec.version === 'string' ? rec.version : undefined,
            selectedIndex: rec.timedOut ? undefined : rec.selectedIndex,
            timedOut: rec.timedOut,
            isCorrect: !rec.timedOut && rec.selectedIndex === rec.correctIndex,
            correctIndex: rec.correctIndex,
            explanation: rec.explanation,
            sourceName: rec.sourceName,
            sourceUrl: typeof rec.sourceUrl === 'string' ? rec.sourceUrl : undefined,
            explanationEn: typeof rec.explanationEn === 'string' ? rec.explanationEn : undefined,
            sourceNameEn: typeof rec.sourceNameEn === 'string' ? rec.sourceNameEn : undefined,
            hint: rec.hint === 'half' ? 'half' : undefined,
          };
        }
      }
    }

    return {
      gameDate,
      hints,
      answers,
      completedAt: typeof parsed.completedAt === 'string' ? parsed.completedAt : null,
    };
  } catch {
    return emptyGuestState(gameDate);
  }
}

export function saveGuestHint(
  gameDate: string,
  order: number,
  questionId: string,
  visible: number[]
): GuestDailyState {
  const state = loadGuestDaily(gameDate);
  if (!isValidVisible(visible)) return state;
  const key = String(order);
  if (!state.hints[key] && Object.keys(state.hints).length >= DAILY_HINTS) {
    return state;
  }
  state.hints[key] = {
    questionId,
    hint: 'half',
    visible: [...visible].sort((a, b) => a - b),
  };
  persistGuestDaily(state);
  return state;
}

export function saveGuestAnswer(
  gameDate: string,
  order: number,
  answer: GuestAnswerRecord,
  totalQuestions?: number
): GuestDailyState {
  const state = loadGuestDaily(gameDate);
  const key = String(order);
  const existingHint = state.hints[key]?.questionId === answer.questionId ? state.hints[key].hint : undefined;
  state.answers[key] = {
    ...answer,
    hint: answer.hint === 'half' || existingHint === 'half' ? 'half' : undefined,
  };
  if (totalQuestions && Object.keys(state.answers).length >= totalQuestions && !state.completedAt) {
    state.completedAt = new Date().toISOString();
  }
  persistGuestDaily(state);
  return state;
}

export function clearGuestDaily(gameDate?: string): void {
  if (gameDate) {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.removeItem(storageKey(gameDate));
      }
    } catch {
      // ignore
    }
    cleanupStaleStorage();
    return;
  }
  cleanupStaleStorage();
}

export function countGuestHints(
  questions: Pick<ClientQuestion, 'order' | 'id' | 'hint'>[],
  state: GuestDailyState
): number {
  const orders = new Set<number>();
  for (const q of questions) {
    if (q.hint === 'half') orders.add(q.order);
    const savedHint = state.hints[String(q.order)];
    if (savedHint && savedHint.questionId === q.id && savedHint.hint === 'half') {
      orders.add(q.order);
    }
    const savedAns = state.answers[String(q.order)];
    if (savedAns && savedAns.questionId === q.id && savedAns.hint === 'half') {
      orders.add(q.order);
    }
  }
  return Math.min(DAILY_HINTS, orders.size);
}

export function mergeGuestState<
  T extends { playerId: string | null; progress: DailyProgress; questions: ClientQuestion[] },
>(game: T, state: GuestDailyState): T {
  if (game.playerId !== null || state.gameDate !== game.progress.gameDate) {
    return game;
  }

  let hintsAccepted = 0;
  let answeredCount = 0;
  let correctCount = 0;
  let score = 0;
  let currentStreak = 0;
  let bestStreak = 0;

  const mergedQuestions = game.questions.map((q) => {
    const key = String(q.order);
    const savedHint = state.hints[key];
    const savedAns = state.answers[key];

    const hintMatches = Boolean(
      (savedHint && savedHint.questionId === q.id && savedHint.hint === 'half') ||
      (savedAns && savedAns.questionId === q.id && savedAns.hint === 'half')
    );

    let effectiveHint: Hint | undefined = q.hint;
    if (!effectiveHint && hintMatches && hintsAccepted < DAILY_HINTS) {
      effectiveHint = 'half';
      hintsAccepted++;
    } else if (effectiveHint === 'half') {
      hintsAccepted++;
    }

    const ansMatches = Boolean(
      savedAns &&
      savedAns.questionId === q.id &&
      (!q.version || !savedAns.version || savedAns.version === q.version)
    );

    if (!q.answered && ansMatches && savedAns) {
      const isCorrect = !savedAns.timedOut && savedAns.selectedIndex === savedAns.correctIndex;
      answeredCount++;
      if (isCorrect) {
        correctCount++;
        currentStreak++;
        if (currentStreak > bestStreak) bestStreak = currentStreak;
        score += effectiveHint ? HINT_POINTS : POINTS_PER_CORRECT;
      } else {
        currentStreak = 0;
      }
      return {
        ...q,
        hint: effectiveHint,
        answered: true,
        selectedIndex: savedAns.timedOut ? undefined : savedAns.selectedIndex,
        timedOut: savedAns.timedOut,
        isCorrect,
        correctIndex: savedAns.correctIndex,
        explanation: savedAns.explanation,
        sourceName: savedAns.sourceName,
        sourceUrl: savedAns.sourceUrl,
        explanationEn: savedAns.explanationEn,
        sourceNameEn: savedAns.sourceNameEn,
      };
    }

    if (q.answered) {
      answeredCount++;
      if (q.isCorrect) {
        correctCount++;
        currentStreak++;
        if (currentStreak > bestStreak) bestStreak = currentStreak;
        score += effectiveHint ? HINT_POINTS : POINTS_PER_CORRECT;
      } else {
        currentStreak = 0;
      }
    }

    return effectiveHint !== q.hint ? { ...q, hint: effectiveHint } : q;
  });

  if (answeredCount === 0 && hintsAccepted === 0) {
    return game;
  }

  return {
    ...game,
    questions: mergedQuestions,
    progress: {
      ...game.progress,
      answeredCount,
      correctCount,
      score,
      currentStreak,
      bestStreak,
      completedAt:
        answeredCount >= mergedQuestions.length
          ? (state.completedAt ?? game.progress.completedAt ?? new Date().toISOString())
          : null,
    },
  };
}
