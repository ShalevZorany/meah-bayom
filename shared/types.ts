export type AppLanguage = 'he' | 'en';
export type Difficulty = 'easy' | 'medium' | 'hard';
export type VerificationStatus = 'verified' | 'pending' | 'flagged' | 'unverified';
export type VisualType = 'flag' | 'shape' | 'diagram' | 'map' | 'music' | null;

export interface CategoryMeta {
  id: string;
  nameHe: string;
  nameEn: string;
  dailyQuota: number;
  colorHex: string;
  iconKey: string;
  sortOrder: number;
  fallbackCategoryId?: string;
}

export const CATEGORIES: CategoryMeta[] = [
  { id: 'general', nameHe: 'ידע כללי', nameEn: 'General Knowledge', dailyQuota: 2, colorHex: '#0E6BA8', iconKey: 'compass', sortOrder: 1 },
  { id: 'health', nameHe: 'בריאות ורפואה', nameEn: 'Health & Medicine', dailyQuota: 2, colorHex: '#B83358', iconKey: 'heart', sortOrder: 2 },
  { id: 'food', nameHe: 'אוכל ומטבחים', nameEn: 'Food & Cuisine', dailyQuota: 2, colorHex: '#B55D28', iconKey: 'bowl', sortOrder: 3 },
  { id: 'israel_culture', nameHe: 'תרבות ובידור ישראלי', nameEn: 'Israeli Culture', dailyQuota: 2, colorHex: '#0B7285', iconKey: 'star', sortOrder: 4 },
  { id: 'cinema', nameHe: 'קולנוע וטלוויזיה', nameEn: 'Film & TV', dailyQuota: 2, colorHex: '#B84A39', iconKey: 'film', sortOrder: 5 },
  { id: 'science', nameHe: 'מדע וחלל', nameEn: 'Science & Space', dailyQuota: 2, colorHex: '#1D7A6E', iconKey: 'atom', sortOrder: 6 },
  { id: 'geography', nameHe: 'גאוגרפיה', nameEn: 'Geography', dailyQuota: 1, colorHex: '#2A7F62', iconKey: 'globe', sortOrder: 7 },
  { id: 'tech', nameHe: 'טכנולוגיה ומחשבים', nameEn: 'Tech & Computing', dailyQuota: 1, colorHex: '#2C5282', iconKey: 'chip', sortOrder: 8 },
  { id: 'music', nameHe: 'מוזיקה', nameEn: 'Music', dailyQuota: 1, colorHex: '#8E4A87', iconKey: 'music', sortOrder: 9 },
  { id: 'sports', nameHe: 'ספורט', nameEn: 'Sports', dailyQuota: 1, colorHex: '#C46D1B', iconKey: 'trophy', sortOrder: 10 },
  { id: 'nature', nameHe: 'בעלי חיים וטבע', nameEn: 'Animals & Nature', dailyQuota: 1, colorHex: '#4F772D', iconKey: 'leaf', sortOrder: 11 },
  { id: 'hebrew', nameHe: 'עברית ושפה', nameEn: 'Hebrew & Language', dailyQuota: 1, colorHex: '#5B5F97', iconKey: 'book', sortOrder: 12 },
  { id: 'history', nameHe: 'היסטוריה', nameEn: 'History', dailyQuota: 1, colorHex: '#7F5539', iconKey: 'scroll', sortOrder: 13 },
  { id: 'politics', nameHe: 'פוליטיקה', nameEn: 'Politics', dailyQuota: 1, colorHex: '#4A5568', iconKey: 'columns', sortOrder: 14, fallbackCategoryId: 'general' },
];

export const CATEGORY_MAP: Record<string, CategoryMeta> = Object.fromEntries(
  CATEGORIES.map((c) => [c.id, c])
);

export const DIFFICULTY_LABELS: Record<Difficulty, string> = {
  easy: 'קל',
  medium: 'בינוני',
  hard: 'קשה',
};

export const DIFFICULTY_LABELS_EN: Record<Difficulty, string> = {
  easy: 'Easy',
  medium: 'Medium',
  hard: 'Hard',
};

export const VERIFICATION_LABELS: Record<VerificationStatus, string> = {
  verified: 'מאומת',
  pending: 'ממתין לאימות',
  flagged: 'מסומן לבדיקה',
  unverified: 'לא מאומת',
};

export const DAILY_QUESTION_COUNT = 20;
export const ROUNDS_PER_DAY = 1;
export const QUESTIONS_PER_ROUND = DAILY_QUESTION_COUNT;
export const POINTS_PER_CORRECT = 5;
export const MAX_DAILY_SCORE = DAILY_QUESTION_COUNT * POINTS_PER_CORRECT;
export const DAILY_HINTS = 2;
export const HINT_POINTS = 3;
export type Hint = 'half';

export const LEGACY_DAILY_QUESTION_COUNT = 100;
export const LEGACY_QUESTIONS_PER_ROUND = 10;
export const LEGACY_POINTS_PER_CORRECT = 10;

export const DAILY_DIFFICULTY_QUOTAS: Record<Difficulty, number> = {
  easy: 6,
  medium: 9,
  hard: 5,
};

export interface FirebaseClientConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  appId?: string;
}

export interface UserProfile {
  id: string;
  nickname: string;
  avatarId: string;
  createdAt: string;
  hasGoogle?: boolean;
  authProvider?: 'apple' | 'google' | null;
}

export interface ClientQuestion {
  version?: string;
  hint?: Hint;
  order: number; // 1..20
  round: number;
  id: string;
  categoryId: string;
  difficulty: Difficulty;
  prompt: string;
  options: [string, string, string, string];
  promptEn?: string;
  optionsEn?: [string, string, string, string];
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
  sourceUrl?: string;
  explanationEn?: string;
  sourceNameEn?: string;
}

export interface DailyProgress {
  gameDate: string;
  hebrewDate: string;
  englishDate?: string;
  answeredCount: number;
  correctCount: number;
  score: number;
  currentStreak: number;
  bestStreak: number;
  playedDates?: string[];
  dayStreak: number;
  longestDayStreak?: number;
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
  nameEn?: string;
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
  usage?: { appearances:number; samples:number; accuracy:number|null; hints:number; seconds:number|null; timed:number; reports:number };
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
