import { beforeEach, describe, expect, it } from 'vitest';
import {
  clearGuestDaily,
  countGuestHints,
  loadGuestDaily,
  mergeGuestState,
  saveGuestAnswer,
  saveGuestHint,
} from '../../src/lib/guestSession';
import {
  DAILY_QUESTION_COUNT,
  type ClientQuestion,
  type DailyProgress,
} from '../../shared/types';

function createMemoryStorage() {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    getItem(key: string) {
      return map.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      map.set(key, String(value));
    },
    removeItem(key: string) {
      map.delete(key);
    },
    clear() {
      map.clear();
    },
  };
}

function makeBoard(gameDate = '2026-12-29', playerId: string | null = null) {
  const questions: ClientQuestion[] = Array.from({ length: DAILY_QUESTION_COUNT }, (_, i) => ({
    order: i + 1,
    round: 1,
    id: `q_${i + 1}`,
    version: `v_${i + 1}`,
    categoryId: 'general',
    difficulty: 'easy',
    prompt: `שאלה ${i + 1}`,
    options: ['א', 'ב', 'ג', 'ד'],
    promptEn: `Question ${i + 1}`,
    optionsEn: ['A', 'B', 'C', 'D'],
    visualType: null,
    visualPayload: null,
    answered: false,
  }));
  const progress: DailyProgress = {
    gameDate,
    hebrewDate: 'כ״ט בדצמבר',
    englishDate: 'Dec 29, 2026',
    answeredCount: 0,
    correctCount: 0,
    score: 0,
    currentStreak: 0,
    bestStreak: 0,
    dayStreak: 0,
    completedAt: null,
    msUntilMidnight: 3600_000,
  };
  return { playerId, progress, questions };
}

describe('guestSession persistence & merging', () => {
  beforeEach(() => {
    (globalThis as unknown as { localStorage: Storage }).localStorage = createMemoryStorage() as unknown as Storage;
    (globalThis as unknown as { sessionStorage: Storage }).sessionStorage = createMemoryStorage() as unknown as Storage;
  });

  it('persists guest answers and hints across reloads and merges them onto a fresh board', () => {
    const day = '2026-12-29';
    saveGuestHint(day, 1, 'q_1', [0, 2]);
    saveGuestAnswer(day, 1, {
      questionId: 'q_1',
      version: 'v_1',
      selectedIndex: 2,
      timedOut: false,
      isCorrect: true,
      correctIndex: 2,
      explanation: 'הסבר 1',
      sourceName: 'מקור 1',
      hint: 'half',
    });
    saveGuestAnswer(day, 2, {
      questionId: 'q_2',
      version: 'v_2',
      selectedIndex: 1,
      timedOut: false,
      isCorrect: true,
      correctIndex: 1,
      explanation: 'הסבר 2',
      sourceName: 'מקור 2',
    });
    saveGuestAnswer(day, 3, {
      questionId: 'q_3',
      version: 'v_3',
      selectedIndex: 0,
      timedOut: false,
      isCorrect: false,
      correctIndex: 3,
      explanation: 'הסבר 3',
      sourceName: 'מקור 3',
    });

    const board = makeBoard(day, null);
    const saved = loadGuestDaily(day);
    const merged = mergeGuestState(board, saved);

    expect(merged.progress.answeredCount).toBe(3);
    expect(merged.progress.correctCount).toBe(2);
    // Q1 correct with 50:50 = 3 pts, Q2 correct without hint = 5 pts, Q3 wrong = 0 -> 8 pts
    expect(merged.progress.score).toBe(8);
    expect(merged.progress.currentStreak).toBe(0);
    expect(merged.progress.bestStreak).toBe(2);
    expect(merged.questions[0]).toMatchObject({ answered: true, isCorrect: true, hint: 'half', selectedIndex: 2 });
    expect(merged.questions[1]).toMatchObject({ answered: true, isCorrect: true, selectedIndex: 1 });
    expect(merged.questions[2]).toMatchObject({ answered: true, isCorrect: false, selectedIndex: 0, correctIndex: 3 });
    expect(countGuestHints(merged.questions, saved)).toBe(1);
  });

  it('preserves an active un-answered 50:50 hint after returning to board and caps at 2 hints', () => {
    const day = '2026-12-29';
    saveGuestHint(day, 1, 'q_1', [1, 3]);
    saveGuestHint(day, 2, 'q_2', [0, 2]);
    // 3rd hint must be ignored
    saveGuestHint(day, 3, 'q_3', [1, 2]);

    const saved = loadGuestDaily(day);
    expect(Object.keys(saved.hints)).toEqual(['1', '2']);

    const merged = mergeGuestState(makeBoard(day, null), saved);
    expect(merged.questions[0].hint).toBe('half');
    expect(merged.questions[1].hint).toBe('half');
    expect(merged.questions[2].hint).toBeUndefined();
    expect(countGuestHints(merged.questions, saved)).toBe(2);
  });

  it('prunes previous days and legacy sessionStorage keys, and never modifies logged-in boards', () => {
    localStorage.setItem('mb_guest_daily:2026-12-28', JSON.stringify({ gameDate: '2026-12-28', hints: {}, answers: {} }));
    sessionStorage.setItem('mb_guest_turn:2026-12-29:1', JSON.stringify({ hint: 'half', visible: [0, 1] }));

    const loaded = loadGuestDaily('2026-12-29');
    expect(localStorage.getItem('mb_guest_daily:2026-12-28')).toBeNull();
    expect(sessionStorage.getItem('mb_guest_turn:2026-12-29:1')).toBeNull();
    expect(loaded.answers).toEqual({});

    saveGuestHint('2026-12-29', 1, 'q_1', [0, 1]);
    const authedBoard = makeBoard('2026-12-29', 'user_123');
    const mergedAuthed = mergeGuestState(authedBoard, loadGuestDaily('2026-12-29'));
    expect(mergedAuthed.questions[0].hint).toBeUndefined();

    clearGuestDaily('2026-12-29');
    expect(loadGuestDaily('2026-12-29').hints).toEqual({});
  });
});
