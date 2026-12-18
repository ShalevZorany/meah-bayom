import type {
  AdminQuestionRecord,
  ClientQuestion,
  DailyProgress,
  LeaderboardEntry,
  UserProfile,
  UserStats,
} from '../../shared/types';
import type { FirebaseClientConfig } from '../lib/firebaseAuth';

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
  const res = await fetch(url, {
    ...init,
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
    },
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw new ApiError(
      typeof data.error === 'string' ? data.error : 'אירעה שגיאה בתקשורת עם השרת',
      res.status,
      typeof data.code === 'string' ? data.code : undefined
    );
  }
  return data as T;
}

export const api = {
  getMe: () =>
    requestJson<{
      user: UserProfile | null;
      turnstileSiteKey: string | null;
      gaMeasurementId: string | null;
      firebaseConfig: FirebaseClientConfig | null;
    }>('/api/auth/me'),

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

  getTodayGame: () =>
    requestJson<{ progress: DailyProgress; questions: ClientQuestion[] }>('/api/game/today'),

  submitAnswer: (payload: {
    questionOrder: number;
    selectedIndex?: number;
    timedOut?: boolean;
    gameDate: string;
  }) =>
    requestJson<{
      alreadyAnswered: boolean;
      questionOrder: number;
      selectedIndex?: number;
      isCorrect: boolean;
      timedOut?: boolean;
      correctIndex: number;
      explanation: string;
      sourceName: string;
      explanationEn?: string;
      sourceNameEn?: string;
      pointsEarned: number;
      progress: {
        answeredCount: number;
        correctCount: number;
        score: number;
        currentStreak: number;
        bestStreak: number;
        completedAt: string | null;
      };
    }>('/api/game/answer', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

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
