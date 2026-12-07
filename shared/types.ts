export type Difficulty = 'easy' | 'medium' | 'hard';
export type VerificationStatus = 'verified' | 'pending' | 'flagged' | 'unverified';
export type VisualType = 'flag' | 'shape' | 'diagram' | 'map' | 'music' | null;

export interface CategoryMeta {
  id: string;
  nameHe: string;
  dailyQuota: number;
  colorHex: string;
  iconKey: string;
  sortOrder: number;
  fallbackCategoryId?: string;
}

export const CATEGORIES: CategoryMeta[] = [
  { id: 'general', nameHe: 'ידע כללי', dailyQuota: 15, colorHex: '#0E6BA8', iconKey: 'compass', sortOrder: 1 },
  { id: 'science', nameHe: 'מדע וחלל', dailyQuota: 10, colorHex: '#1D7A6E', iconKey: 'atom', sortOrder: 2 },
  { id: 'geography', nameHe: 'גאוגרפיה', dailyQuota: 10, colorHex: '#2A7F62', iconKey: 'globe', sortOrder: 3 },
  { id: 'tech', nameHe: 'טכנולוגיה ומחשבים', dailyQuota: 10, colorHex: '#2C5282', iconKey: 'chip', sortOrder: 4 },
  { id: 'cinema', nameHe: 'קולנוע וטלוויזיה', dailyQuota: 10, colorHex: '#B84A39', iconKey: 'film', sortOrder: 5 },
  { id: 'music', nameHe: 'מוזיקה', dailyQuota: 8, colorHex: '#8E4A87', iconKey: 'music', sortOrder: 6 },
  { id: 'sports', nameHe: 'ספורט', dailyQuota: 10, colorHex: '#C46D1B', iconKey: 'trophy', sortOrder: 7 },
  { id: 'nature', nameHe: 'בעלי חיים וטבע', dailyQuota: 8, colorHex: '#4F772D', iconKey: 'leaf', sortOrder: 8 },
  { id: 'food', nameHe: 'אוכל ומטבחים', dailyQuota: 7, colorHex: '#B55D28', iconKey: 'bowl', sortOrder: 9 },
  { id: 'hebrew', nameHe: 'עברית ושפה', dailyQuota: 5, colorHex: '#5B5F97', iconKey: 'book', sortOrder: 10 },
  { id: 'israel_culture', nameHe: 'תרבות ישראלית', dailyQuota: 4, colorHex: '#0B7285', iconKey: 'star', sortOrder: 11 },
  { id: 'history', nameHe: 'היסטוריה', dailyQuota: 2, colorHex: '#7F5539', iconKey: 'scroll', sortOrder: 12 },
  { id: 'politics', nameHe: 'פוליטיקה', dailyQuota: 1, colorHex: '#4A5568', iconKey: 'columns', sortOrder: 13, fallbackCategoryId: 'general' },
];

export const CATEGORY_MAP: Record<string, CategoryMeta> = Object.fromEntries(
  CATEGORIES.map((c) => [c.id, c])
);

export const DIFFICULTY_LABELS: Record<Difficulty, string> = {
  easy: 'קל',
  medium: 'בינוני',
  hard: 'קשה',
};

export const VERIFICATION_LABELS: Record<VerificationStatus, string> = {
  verified: 'מאומת',
  pending: 'ממתין לאימות',
  flagged: 'מסומן לבדיקה',
  unverified: 'לא מאומת',
};

export const DAILY_QUESTION_COUNT = 100;
export const ROUNDS_PER_DAY = 10;
export const QUESTIONS_PER_ROUND = 10;
export const POINTS_PER_CORRECT = 10;
export const MAX_DAILY_SCORE = DAILY_QUESTION_COUNT * POINTS_PER_CORRECT;
export const QUESTION_TIME_SECONDS = 30;

export const DAILY_DIFFICULTY_QUOTAS: Record<Difficulty, number> = {
  easy: 25,
  medium: 50,
  hard: 25,
};

export interface UserProfile {
  id: string;
  nickname: string;
  avatarId: string;
  createdAt: string;
  hasGoogle?: boolean;
  authProvider?: 'apple' | 'google' | null;
}

export interface ClientQuestion {
  order: number; // 1..100
  round: number; // 1..10
  id: string;
  categoryId: string;
  difficulty: Difficulty;
  prompt: string;
  options: [string, string, string, string];
  visualType: VisualType;
  visualPayload: string | null;
  // Populated ONLY when already answered by the player
  answered: boolean;
  selectedIndex?: number;
  isCorrect?: boolean;
  timedOut?: boolean;
  correctIndex?: number;
  explanation?: string;
  sourceName?: string;
}

export interface DailyProgress {
  gameDate: string;
  hebrewDate: string;
  answeredCount: number;
  correctCount: number;
  score: number;
  currentStreak: number;
  bestStreak: number;
  dayStreak: number;
  completedAt: string | null;
  msUntilMidnight: number;
}

export interface Achievement {
  id: string;
  title: string;
  description: string;
  unlocked: boolean;
  progressText?: string;
}

export interface LeaderboardEntry {
  rank: number;
  userId: string;
  nickname: string;
  avatarId: string;
  score: number;
  correctCount: number;
  answeredCount: number;
  bestStreak: number;
  isCurrentUser: boolean;
}

export interface CategoryStat {
  categoryId: string;
  nameHe: string;
  answered: number;
  correct: number;
  accuracy: number;
}

export interface UserStats {
  totalDaysPlayed: number;
  totalAnswered: number;
  totalCorrect: number;
  overallAccuracy: number;
  bestDailyScore: number;
  averageDailyScore: number;
  bestAnswerStreak: number;
  currentDayStreak: number;
  longestDayStreak: number;
  perfectDays: number;
  categoryStats: CategoryStat[];
  recentDays: Array<{
    gameDate: string;
    score: number;
    correctCount: number;
    answeredCount: number;
  }>;
  achievements: Achievement[];
}

export interface AdminQuestionRecord {
  id: string;
  categoryId: string;
  difficulty: Difficulty;
  prompt: string;
  options: [string, string, string, string];
  correctIndex: number;
  explanation: string;
  sourceName: string;
  sourceUrl: string | null;
  visualType: VisualType;
  visualPayload: string | null;
  verificationStatus: VerificationStatus;
  verifiedBy: string | null;
  verifiedAt: string | null;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}
