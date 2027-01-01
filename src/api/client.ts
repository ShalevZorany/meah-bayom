import { DAILY_HINTS, HINT_POINTS, DAILY_QUESTION_COUNT, POINTS_PER_CORRECT, QUESTIONS_PER_ROUND } from '../../shared/types';
import type {
  AdminQuestionRecord,
  ClientQuestion,
  DailyProgress,
  LeaderboardEntry,
  UserProfile,
  UserStats,
} from '../../shared/types';
import type { FirebaseClientConfig } from '../../shared/types';

import { identify, measurementHeaders } from '../lib/analytics';
export class ApiError extends Error {
  status: number;
  code?: string;
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 20000);
  let res: Response | undefined;
  let data: Record<string, unknown>;
  try {
    res = await fetch(url, {
      signal: controller.signal,
      ...init,
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        'X-Daily-Format': '20',
        ...measurementHeaders(),
        ...init?.headers,
      },
    });
    data = await res.json();
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error();
  } catch {
    throw new ApiError('לא התקבלה תשובה מהשרת. בדקו את החיבור לאינטרנט ונסו שוב.', res && !res.ok ? res.status : 0);
  } finally {
    window.clearTimeout(timeout);
  }
  if (!res.ok) {
    throw new ApiError(
      typeof data.error === 'string' ? data.error : 'אירעה שגיאה בתקשורת עם השרת',
      res.status,
      typeof data.code === 'string' ? data.code : undefined
    );
  }
  if(url.startsWith('/api/auth/') && data.user && url!=='/api/auth/me') identify(data.user as UserProfile);
  return data as T;
}

type Score = Omit<DailyProgress, 'gameDate' | 'hebrewDate' | 'englishDate' | 'msUntilMidnight'>;

function validScore(score: Score) {
  if (!score) return false;
  const { answeredCount, correctCount, currentStreak, bestStreak, dayStreak } = score;
  return [answeredCount, correctCount, currentStreak, bestStreak, dayStreak].every(n => Number.isInteger(n) && n >= 0)
    && currentStreak <= bestStreak && bestStreak <= correctCount
    && correctCount <= answeredCount && answeredCount <= DAILY_QUESTION_COUNT
    && Number.isInteger(score.score) && score.score >= correctCount * POINTS_PER_CORRECT - Math.min(DAILY_HINTS,correctCount)*(POINTS_PER_CORRECT-HINT_POINTS)
    && score.score <= correctCount * POINTS_PER_CORRECT && (correctCount*POINTS_PER_CORRECT-score.score)%2===0;
}

function validResult(result: Pick<ClientQuestion, 'selectedIndex' | 'correctIndex' | 'timedOut' | 'isCorrect' | 'explanation' | 'sourceName'>) {
  const option = (n?: number) => n !== undefined && Number.isInteger(n) && n >= 0 && n < 4;
  return typeof result.timedOut === 'boolean' && option(result.correctIndex)
    && (result.timedOut ? result.selectedIndex === undefined : option(result.selectedIndex))
    && result.isCorrect === (result.selectedIndex === result.correctIndex)
    && typeof result.explanation === 'string' && typeof result.sourceName === 'string';
}

export const api = {
  getMe: () =>
    requestJson<{
      user: UserProfile | null;
      turnstileSiteKey: string | null;
      gaMeasurementId: string | null;
      firebaseConfig: FirebaseClientConfig | null;
    }>('/api/auth/me').then(me => {
      if (me.user !== null && typeof me.user?.id !== 'string') {
        throw new ApiError('לא התקבלו פרטי הכניסה. נסו שוב.', 0);
      }
      return me;
    }),

  loginWithFirebaseGoogle: (payload: { idToken: string; avatarId?: string }) =>
    requestJson<{ user: UserProfile; isNewUser: boolean }>('/api/auth/firebase-google', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  linkGoogle: (payload: { idToken: string }) =>
    requestJson<{ ok: boolean; user: UserProfile }>('/api/auth/link-google', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  register: (payload: { nickname: string; avatarId: string; turnstileToken?: string }) =>
    requestJson<{ user: UserProfile; recoveryCode: string }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  recover: (payload: { nickname: string; recoveryCode: string; turnstileToken?: string }) =>
    requestJson<{ user: UserProfile }>('/api/auth/recover', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateProfile: (payload: { nickname?: string; avatarId?: string }) =>
    requestJson<{ user: UserProfile }>('/api/auth/profile', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  rotateRecovery: () =>
    requestJson<{ recoveryCode: string }>('/api/auth/rotate-recovery', { method: 'POST' }),

  logout: () => requestJson<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),

  deleteAccount: () => requestJson<{ ok: boolean }>('/api/auth/me', { method: 'DELETE' }),

  getTodayGame: async () => {
    const game = await requestJson<{ playerId: string | null; progress: DailyProgress; questions: ClientQuestion[] }>('/api/game/today');
    const { questions, progress } = game;
    if (!validScore(progress) || typeof progress.gameDate !== 'string' || !Number.isFinite(progress.msUntilMidnight)
      || !Array.isArray(questions) || questions.length !== DAILY_QUESTION_COUNT
      || new Set(questions.map(q => q?.id)).size !== questions.length
      || !questions.every((q, i) => q?.order === i + 1 && q.round === Math.floor(i / QUESTIONS_PER_ROUND) + 1
        && typeof q.id === 'string' && typeof q.prompt === 'string' && Array.isArray(q.options)
        && q.options.length === 4 && q.options.every(o => typeof o === 'string')
        && (q.answered === false || (q.answered === true && validResult(q))))
      || questions.filter(q => q.answered).length !== progress.answeredCount
      || questions.filter(q => q.answered && q.isCorrect).length !== progress.correctCount
      || questions.reduce((sum,q)=>sum+(q.isCorrect ? (q.hint ? HINT_POINTS : POINTS_PER_CORRECT) : 0),0)!==progress.score) {
      throw new ApiError('לא התקבל משחק יומי מלא. נסו לטעון את המשחק שוב.', 0);
    }
    return game;
  },

  turn: (gameDate: string, q: ClientQuestion, hint?: ClientQuestion['hint']) =>
    requestJson<{hint: ClientQuestion['hint'] | null; visible?: number[]; hintsLeft: number; remainingMs: number; started: boolean; applied: boolean}>(
      '/api/game/turn', {method:'POST',body:JSON.stringify({gameDate, questionOrder:q.order, questionId:q.id, hint})}),
  guestHint: (gameDate: string, q: ClientQuestion) =>
    requestJson<{ visible: number[]; hintsLeft?: number; applied?: boolean }>(
      '/api/game/guest-hint', { method: 'POST', body: JSON.stringify({ gameDate, questionOrder: q.order, questionId: q.id }) }
    ),
  guestCheck: (payload: {
    gameDate: string;
    questionOrder: number;
    questionId: string;
    selectedIndex?: number;
    timedOut?: boolean;
    hint?: ClientQuestion['hint'];
  }) =>
    requestJson<{
      questionOrder: number;
      selectedIndex?: number;
      isCorrect: boolean;
      timedOut?: boolean;
      correctIndex: number;
      explanation: string;
      sourceName: string;
      explanationEn?: string;
      sourceNameEn?: string;
      hint?: ClientQuestion['hint'];
      pointsEarned: number;
    }>('/api/game/guest-check', { method: 'POST', body: JSON.stringify(payload) }),
  getPercentile: (score: number, date: string) =>
    requestJson<{ percentile: { beatenPercent: number; totalPlayers: number } | null; totalPlayers: number; minSample: number }>(
      `/api/game/percentile?score=${encodeURIComponent(score)}&date=${encodeURIComponent(date)}`
    ),
  claimGuestGame: (payload: {
    gameDate: string;
    answers: Array<{ questionOrder: number; questionId: string; selectedIndex?: number; timedOut?: boolean; hint?: ClientQuestion['hint'] }>;
  }) =>
    requestJson<{ ok: boolean; saved?: number; score?: number; progress: DailyProgress }>(
      '/api/game/claim-guest',
      { method: 'POST', body: JSON.stringify(payload) }
    ),
  submitAnswer: async (payload: {
    playerId: string;
    version?: string;
    questionOrder: number;
    questionId: string;
    selectedIndex?: number;
    timedOut?: boolean;
    gameDate: string;
  }) => {
    const saved = await requestJson<{
      alreadyAnswered: boolean;
      questionOrder: number;
      selectedIndex?: number;
      isCorrect: boolean;
      timedOut?: boolean;
      correctIndex: number;
      explanation: string;
      sourceName: string;
      sourceUrl?: string;
      explanationEn?: string;
      sourceNameEn?: string;
      hint?: ClientQuestion['hint'];
      pointsEarned: number;
      progress: Score;
    }>('/api/game/answer', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    // A replay may return a different choice already committed by another tab.
    if (saved.questionOrder !== payload.questionOrder || typeof saved.alreadyAnswered !== 'boolean'
      || !validResult(saved) || !validScore(saved.progress) || saved.progress.answeredCount < 1
      || (saved.isCorrect ? saved.progress.correctCount === 0 : saved.progress.correctCount === saved.progress.answeredCount)) {
      throw new ApiError('לא התקבל אישור מלא לשמירת התשובה. נסו לשמור שוב.', 0);
    }
    return saved;
  },

  reportQuestion: (payload: { questionId: string; reason: string; details?: string }) =>
    requestJson<{ ok: boolean }>('/api/game/report', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getLeaderboard: (period: 'daily' | 'weekly' | 'monthly') =>
    requestJson<{
      period: 'daily' | 'weekly' | 'monthly';
      gameDate: string;
      entries: LeaderboardEntry[];
    }>(`/api/leaderboard?period=${period}`),

  getMyStats: () => requestJson<UserStats>('/api/stats/me'),

  getNotificationConfig: () =>
    requestJson<{ configured: boolean; vapidPublicKey: string | null; defaultHour: number }>(
      '/api/notifications/config'
    ),

  getNotificationStatus: (endpoint: string) =>
    requestJson<{ subscribed: boolean; enabled: boolean; reminderHour: number }>(
      '/api/notifications/status',
      { method: 'POST', body: JSON.stringify({ endpoint }) }
    ),

  subscribeNotifications: (payload: {
    endpoint: string;
    keys: { p256dh: string; auth: string };
    reminderHour: number;
  }) =>
    requestJson<{ ok: boolean; reminderHour: number }>('/api/notifications/subscribe', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  unsubscribeNotifications: (endpoint: string) =>
    requestJson<{ ok: boolean }>('/api/notifications/unsubscribe', {
      method: 'POST',
      body: JSON.stringify({ endpoint }),
    }),

  sendTestNotification: (endpoint: string) =>
    requestJson<{ ok: boolean }>('/api/notifications/test', {
      method: 'POST',
      body: JSON.stringify({ endpoint }),
    }),

  // Admin API
  adminSession: () =>
    requestJson<{ authenticated: boolean; configured: boolean }>('/api/admin/session'),

  adminLogin: (password: string) =>
    requestJson<{ ok: boolean }>('/api/admin/login', {
      method: 'POST',
      body: JSON.stringify({ password }),
    }),

  adminLogout: () => requestJson<{ ok: boolean }>('/api/admin/logout', { method: 'POST' }),

  adminOverview: () => requestJson<Record<string, unknown>>('/api/admin/overview'),

  adminAnalytics: () => requestJson<Record<string, any>>('/api/admin/analytics'),

  adminUsers: () =>
    requestJson<{
      users: Array<{
        id: string;
        nickname: string;
        auth_provider: string | null;
        created_at: string;
        last_active_at: string;
        is_excluded: number;
        answered_count: number;
        score: number;
      }>;
    }>('/api/admin/users'),

  adminSetUserExcluded: (id: string, excluded: boolean) =>
    requestJson<{ ok: boolean; userId: string; excluded: boolean }>(
      `/api/admin/users/${encodeURIComponent(id)}/exclude`,
      { method: 'POST', body: JSON.stringify({ excluded }) }
    ),

  adminResetUserToday: (id: string, gameDate?: string) =>
    requestJson<{ ok: boolean; userId: string; gameDate: string }>(
      `/api/admin/users/${encodeURIComponent(id)}/reset-today`,
      { method: 'POST', body: JSON.stringify(gameDate ? { gameDate } : {}) }
    ),

  adminListQuestions: (params: Record<string, string | number>) => {
    const qs = new URLSearchParams(
      Object.entries(params)
        .filter(([, v]) => v !== '' && v !== undefined)
        .map(([k, v]) => [k, String(v)])
    );
    return requestJson<{ total: number; items: AdminQuestionRecord[] }>(
      `/api/admin/questions?${qs.toString()}`
    );
  },

  adminCreateQuestion: (payload: Record<string, unknown>) =>
    requestJson<{ ok: boolean; id: string }>('/api/admin/questions', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  adminUpdateQuestion: (id: string, payload: Record<string, unknown>) =>
    requestJson<{ ok: boolean }>(`/api/admin/questions/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  adminDeleteQuestion: (id: string) =>
    requestJson<{ ok: boolean }>(`/api/admin/questions/${id}`, { method: 'DELETE' }),

  adminDuplicates: () =>
    requestJson<{
      pairs: Array<{ aId: string; aPrompt: string; bId: string; bPrompt: string; similarity: number }>;
    }>('/api/admin/duplicates'),

  adminImport: (items: unknown[]) =>
    requestJson<{ ok: boolean; inserted: number; skipped: number }>('/api/admin/import', {
      method: 'POST',
      body: JSON.stringify({ items }),
    }),

  adminDailyPreview: (date: string) =>
    requestJson<{ gameDate: string; questions: Array<Record<string, unknown>> }>(
      `/api/admin/daily/${date}`
    ),

  adminDailyRegenerate: (date: string) =>
    requestJson<{ ok: boolean; gameDate: string; count: number }>(
      `/api/admin/daily/${date}/regenerate`,
      { method: 'POST' }
    ),

  adminReports: () =>
    requestJson<{ reports: Array<Record<string, unknown>> }>('/api/admin/reports'),

  adminUpdateReport: (id: string, status: 'open' | 'resolved' | 'dismissed') =>
    requestJson<{ ok: boolean }>(`/api/admin/reports/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }),
};
