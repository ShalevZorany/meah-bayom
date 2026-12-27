import {
  CATEGORIES,
  DAILY_DIFFICULTY_QUOTAS,
  DAILY_QUESTION_COUNT,
  ROUNDS_PER_DAY,
  QUESTIONS_PER_ROUND,
  type Achievement,
  type Difficulty,
} from './types';
import { formatIsraelShortDate, shiftDateString } from './israelTime';

/**
 * Normalizes Hebrew/Latin text for duplicate detection:
 * strips niqqud, punctuation, extra whitespace, and lowercases.
 */
export function normalizeForDuplicateCheck(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/[\u0591-\u05C7]/g, '') // Hebrew niqqud & cantillation
    .replace(/["'״׳.,?!:;()[\]{}\-–—/\\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/**
 * Fast, deterministic FNV-1a 64-bit hex hash (pure JS, works in Workers & Node).
 */
export function hashStringHex(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x811c9dc5 ^ 0x9e3779b9;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + i;
    h2 = Math.imul(h2, 0x01000193);
  }
  return (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0');
}

export function computeContentHash(prompt: string): string {
  return hashStringHex(normalizeForDuplicateCheck(prompt));
}

/**
 * Computes Jaccard similarity over word trigrams / tokens for near-duplicate detection.
 */
export function textSimilarity(a: string, b: string): number {
  const tokensA = new Set(normalizeForDuplicateCheck(a).split(' ').filter((w) => w.length > 1));
  const tokensB = new Set(normalizeForDuplicateCheck(b).split(' ').filter((w) => w.length > 1));
  if (tokensA.size === 0 || tokensB.size === 0) return 0;
  let intersection = 0;
  for (const t of tokensA) {
    if (tokensB.has(t)) intersection++;
  }
  const union = tokensA.size + tokensB.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

/**
 * Deterministic Mulberry32 PRNG seeded from a string (e.g. gameDate).
 */
export function createSeededRng(seedStr: string): () => number {
  let a = parseInt(hashStringHex(seedStr).slice(0, 8), 16) || 1;
  return function rng() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function seededShuffle<T>(items: T[], rng: () => number): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export interface PoolQuestion {
  id: string;
  categoryId: string;
  difficulty: Difficulty;
}

/**
 * Assemble a deterministic daily set using category and difficulty quotas.
 */
export function assembleDailyGame(
  pool: PoolQuestion[],
  seed: string,
  excludeIds: Set<string> = new Set()
): PoolQuestion[] {
  const rng = createSeededRng(seed);
  const available = seededShuffle(
    pool.filter((q) => !excludeIds.has(q.id)),
    rng
  );

  // Target counts per difficulty
  const diffRemaining: Record<Difficulty, number> = { ...DAILY_DIFFICULTY_QUOTAS };
  const selected: PoolQuestion[] = [];
  const usedIds = new Set<string>();

  // Group available by category
  const byCategory = new Map<string, PoolQuestion[]>();
  for (const q of available) {
    const list = byCategory.get(q.categoryId) ?? [];
    list.push(q);
    byCategory.set(q.categoryId, list);
  }

  const belowLimit = (q: PoolQuestion) => selected.filter(p => p.categoryId === q.categoryId).length < 3;
  // Helper to pick best difficulty candidate from a list respecting diffRemaining
  const pickFromList = (list: PoolQuestion[]): PoolQuestion | null => {
    // Prefer difficulties that still have quota remaining, weighted by remaining quota
    const order: Difficulty[] = (['easy', 'medium', 'hard'] as Difficulty[]).sort(
      (a, b) => diffRemaining[b] - diffRemaining[a]
    );
    for (const diff of order) {
      if (diffRemaining[diff] <= 0) continue;
      const idx = list.findIndex((q) => !usedIds.has(q.id) && belowLimit(q) && q.difficulty === diff);
      if (idx !== -1) {
        const [picked] = list.splice(idx, 1);
        usedIds.add(picked.id);
        diffRemaining[diff]--;
        return picked;
      }
    }
    // Fallback: any unused question in the category
    const idx = list.findIndex((q) => !usedIds.has(q.id) && belowLimit(q));
    if (idx !== -1) {
      const [picked] = list.splice(idx, 1);
      usedIds.add(picked.id);
      if (diffRemaining[picked.difficulty] > 0) {
        diffRemaining[picked.difficulty]--;
      }
      return picked;
    }
    return null;
  };

  // First pass: satisfy category quotas (politics falls back to general if needed)
  for (const cat of CATEGORIES) {
    let needed = cat.dailyQuota;
    const list = byCategory.get(cat.id) ?? [];
    while (needed > 0) {
      const picked = pickFromList(list);
      if (picked) {
        selected.push(picked);
        needed--;
      } else if (cat.fallbackCategoryId) {
        const fallbackList = byCategory.get(cat.fallbackCategoryId) ?? [];
        const fallbackPicked = pickFromList(fallbackList);
        if (fallbackPicked) {
          selected.push(fallbackPicked);
          needed--;
        } else {
          break;
        }
      } else {
        break;
      }
    }
  }

  // Fill any shortfall from remaining unused questions in pool
  if (selected.length < DAILY_QUESTION_COUNT) {
    const leftovers = available.filter((q) => !usedIds.has(q.id));
    while (selected.length < DAILY_QUESTION_COUNT && leftovers.length > 0) {
      const picked = pickFromList(leftovers);
      if (!picked) break;
      selected.push(picked);
    }
  }

  // Small categories may have exhausted an entire difficulty. Trade a surplus
  // slot, preferring the same category before relaxing its target.
  const levels = Object.keys(DAILY_DIFFICULTY_QUOTAS) as Difficulty[];
  const count = (level: Difficulty) => selected.filter(q => q.difficulty === level).length;
  for (const level of levels) {
    while (count(level) < DAILY_DIFFICULTY_QUOTAS[level]) {
      const candidates = available.filter(q => q.difficulty === level && !usedIds.has(q.id));
      const surplus = selected.filter(q => count(q.difficulty) > DAILY_DIFFICULTY_QUOTAS[q.difficulty]);
      const remove = surplus.find(q => candidates.some(c => c.categoryId === q.categoryId)) ?? surplus[0];
      if (!remove) break;
      const add = candidates.find(c => c.categoryId === remove.categoryId) ?? candidates.find(belowLimit);
      if (!add) break;
      selected[selected.indexOf(remove)] = add;
      usedIds.delete(remove.id);
      usedIds.add(add.id);
    }
  }

  // Distribute the selected difficulties
  const easy = seededShuffle(selected.filter((q) => q.difficulty === 'easy'), rng);
  const medium = seededShuffle(selected.filter((q) => q.difficulty === 'medium'), rng);
  const hard = seededShuffle(selected.filter((q) => q.difficulty === 'hard'), rng);

  const rounds: PoolQuestion[][] = Array.from({ length: ROUNDS_PER_DAY }, () => []);

  const dealIntoRounds = (bucket: PoolQuestion[]) => {
    let r = 0;
    for (const q of bucket) {
      // Find a round with space and preferably without this category already
      let placed = false;
      for (let attempt = 0; attempt < ROUNDS_PER_DAY; attempt++) {
        const idx = (r + attempt) % ROUNDS_PER_DAY;
        if (rounds[idx].length < QUESTIONS_PER_ROUND && !rounds[idx].some((x) => x.categoryId === q.categoryId)) {
          rounds[idx].push(q);
          r = (idx + 1) % ROUNDS_PER_DAY;
          placed = true;
          break;
        }
      }
      if (!placed) {
        for (let attempt = 0; attempt < ROUNDS_PER_DAY; attempt++) {
          const idx = (r + attempt) % ROUNDS_PER_DAY;
          if (rounds[idx].length < QUESTIONS_PER_ROUND) {
            rounds[idx].push(q);
            r = (idx + 1) % ROUNDS_PER_DAY;
            break;
          }
        }
      }
    }
  };

  dealIntoRounds(easy);
  dealIntoRounds(medium);
  dealIntoRounds(hard);

  // Within each round, order questions smoothly (start approachable, avoid adjacent same category)
  const finalOrdered: PoolQuestion[] = [];
  for (const round of rounds) {
    const shuffled = seededShuffle(round, rng);
    // Put an easy or medium question first in each round for welcoming rhythm
    const firstEasyIdx = shuffled.findIndex((q) => q.difficulty === 'easy');
    if (firstEasyIdx > 0) {
      [shuffled[0], shuffled[firstEasyIdx]] = [shuffled[firstEasyIdx], shuffled[0]];
    }
    // Simple swap pass to reduce adjacent duplicate categories
    for (let i = 1; i < shuffled.length; i++) {
      if (shuffled[i].categoryId === shuffled[i - 1].categoryId) {
        const swapIdx = shuffled.findIndex(
          (q, idx) => idx > i && q.categoryId !== shuffled[i - 1].categoryId
        );
        if (swapIdx !== -1) {
          [shuffled[i], shuffled[swapIdx]] = [shuffled[swapIdx], shuffled[i]];
        }
      }
    }
    finalOrdered.push(...shuffled);
  }

  return finalOrdered;
}

/**
 * Calculates current consecutive play day streak and longest day streak from sorted YYYY-MM-DD dates.
 */
export function computeDayStreaks(
  playedDatesDesc: string[],
  todayIsrael: string
): { currentDayStreak: number; longestDayStreak: number } {
  const uniqueDates = Array.from(new Set(playedDatesDesc)).sort((a, b) => (a < b ? 1 : -1));
  if (uniqueDates.length === 0) {
    return { currentDayStreak: 0, longestDayStreak: 0 };
  }

  // Current streak is active if player played today or yesterday
  const yesterday = shiftDateString(todayIsrael, -1);
  let currentDayStreak = 0;
  if (uniqueDates[0] === todayIsrael || uniqueDates[0] === yesterday) {
    currentDayStreak = 1;
    let cursor = uniqueDates[0];
    for (let i = 1; i < uniqueDates.length; i++) {
      const expectedPrev = shiftDateString(cursor, -1);
      if (uniqueDates[i] === expectedPrev) {
        currentDayStreak++;
        cursor = uniqueDates[i];
      } else {
        break;
      }
    }
  }

  // Longest streak across all history
  let longestDayStreak = 1;
  let running = 1;
  for (let i = 1; i < uniqueDates.length; i++) {
    const expectedPrev = shiftDateString(uniqueDates[i - 1], -1);
    if (uniqueDates[i] === expectedPrev) {
      running++;
      if (running > longestDayStreak) longestDayStreak = running;
    } else {
      running = 1;
    }
  }

  return { currentDayStreak, longestDayStreak };
}

/**
 * Evaluates player achievements from aggregated stats.
 */
export function computeAchievements(stats: {
  completedDays: number;
  totalAnswered: number;
  totalDaysPlayed: number;
  bestDailyScore: number;
  bestAnswerStreak: number;
  longestDayStreak: number;
  perfectDays: number;
}): Achievement[] {
  return [
    {
      id: 'first_round',
      title: 'עשירייה ראשונה',
      description: 'השלמת 10 שאלות ראשונות במשחק',
      unlocked: stats.totalAnswered >= 10,
      progressText: `${Math.min(stats.totalAnswered, 10)}/10`,
    },
    {
      id: 'full_century',
      title: 'יום מלא',
      description: 'השלמת את כל 20 השאלות של יום אחד',
      unlocked: stats.completedDays >= 1,
      progressText: `${Math.min(stats.completedDays, 1)}/1`,
    },
    {
      id: 'streak_10',
      title: 'עשירייה ברצף',
      description: 'ענית נכון על 10 שאלות ברציפות',
      unlocked: stats.bestAnswerStreak >= 10,
      progressText: `${Math.min(stats.bestAnswerStreak, 10)}/10`,
    },
    {
      id: 'streak_20',
      title: 'בלתי ניתן לעצירה',
      description: 'ענית נכון על 20 שאלות ברציפות',
      unlocked: stats.bestAnswerStreak >= 20,
      progressText: `${Math.min(stats.bestAnswerStreak, 20)}/20`,
    },
    {
      id: 'score_75',
      title: 'אלוף הבוקר',
      description: 'הגעת ל-75 נקודות ומעלה ביום אחד',
      unlocked: stats.bestDailyScore >= 75,
      progressText: `${Math.min(stats.bestDailyScore, 75)}/75`,
    },
    {
      id: 'days_7',
      title: 'שבוע של טריוויה',
      description: 'שיחקת 7 ימים ברציפות',
      unlocked: stats.longestDayStreak >= 7,
      progressText: `${Math.min(stats.longestDayStreak, 7)}/7`,
    },
    {
      id: 'perfect_100',
      title: 'שלמות 100',
      description: 'צברת 100 נקודות ללא רמזים',
      unlocked: stats.perfectDays >= 1,
      progressText: `${Math.min(stats.perfectDays, 1)}/1`,
    },
  ];
}

export type SocialNetwork = 'whatsapp' | 'telegram' | 'x' | 'instagram' | 'facebook' | 'threads';

export interface ShareParams {
  appName: string;
  gameDate: string;
  score: number;
  answeredCount: number;
  correctCount: number;
  results: Array<{ isCorrect?: boolean; hint?: string }>;
  appUrl: string;
  lang?: 'he' | 'en';
}

export const SHARE_BASE_URL = 'https://meah-bayom.connection-lab-il.workers.dev/?src=share';

export function buildShareUrl(baseUrl = 'https://meah-bayom.connection-lab-il.workers.dev/', src = 'share'): string {
  const url = new URL(baseUrl);
  url.searchParams.set('src', src);
  return url.toString();
}

export function buildChallengeUrl(code: string, baseUrl = 'https://meah-bayom.connection-lab-il.workers.dev/'): string {
  const url = new URL(baseUrl);
  url.searchParams.set('duel', code);
  url.searchParams.set('src', 'challenge');
  return url.toString();
}

export function buildChallengeShareText(code: string, baseUrl = 'https://meah-bayom.connection-lab-il.workers.dev/', lang: 'he' | 'en' = 'he'): string {
  const link = buildChallengeUrl(code, baseUrl);
  return lang === 'en'
    ? `I challenged you to a 100 a Day trivia duel!\nRoom code: ${code}\nWho wins?\n${link}`
    : `אתגרתי אותך לדו-קרב טריוויה במאה ביום!\nקוד חדר: ${code}\nמי מנצח?\n${link}`;
}

export function buildShareChannelUrl(network: Extract<SocialNetwork, 'whatsapp' | 'telegram' | 'x' | 'facebook'>, text: string, shareUrl: string): string {
  switch (network) {
    case 'whatsapp':
      return `https://wa.me/?text=${encodeURIComponent(text)}`;
    case 'telegram': {
      const textWithoutUrl = text.replace(shareUrl, '').trim();
      return `https://t.me/share/url?url=${encodeURIComponent(shareUrl)}&text=${encodeURIComponent(textWithoutUrl)}`;
    }
    case 'x':
      return `https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}`;
    case 'facebook':
      return `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(shareUrl)}&quote=${encodeURIComponent(text)}`;
  }
}

/**
 * Generates spoiler-free share copy matching the exact Stage 2 format.
 */
export function buildSocialShareText(_network: SocialNetwork, params: ShareParams): string {
  const { appName, gameDate, score, correctCount, results, appUrl, lang } = params;
  const grid = results.map(q => !q.isCorrect ? '🟥' : q.hint ? '🟨' : '🟩');
  const used = results.filter(q => q.hint).length;
  const rows = Array.from({ length: 4 }, (_, i) => grid.slice(i * 5, i * 5 + 5).join(''));
  const link = appUrl.includes('src=') ? appUrl : buildShareUrl(appUrl, 'share');
  const title = lang === 'en' ? '100 a Day' : appName;
  const summary = lang === 'en'
    ? `${score}/100 pts | ${correctCount}/20 correct | ${used} hints`
    : `${score}/100 נקודות | ${correctCount}/20 נכונות | ${used} רמזים`;
  const cta = lang === 'en' ? 'Who can beat me?' : 'מי מנצח אותי?';
  return [
    `${title} | ${formatIsraelShortDate(gameDate)}`,
    ...rows,
    summary,
    cta,
    link,
  ].join('\n');
}

/**
 * Generates a spoiler-free WhatsApp share summary for today's game.
 */
export function buildWhatsAppShareText(params: ShareParams): string {
  return buildSocialShareText('whatsapp', params);
}

export type DailyRankTier = 'perfect' | 'gold' | 'silver' | 'bronze' | 'starter';

export function getDailyRank(
  score: number,
  usedHints: number,
  lang: 'he' | 'en' = 'he',
): { title: string; subtitle: string; tier: DailyRankTier } {
  const isEn = lang === 'en';
  if (score >= 100 && usedHints === 0) {
    return {
      title: isEn ? 'Perfect 100' : 'מאה עגול',
      subtitle: isEn ? 'Flawless, zero hints' : 'מושלם בלי אף רמז',
      tier: 'perfect',
    };
  }
  if (score >= 90) {
    return {
      title: isEn ? 'Daily Champion' : 'אלוף היום',
      subtitle: isEn ? 'Near-flawless run' : 'שליטה כמעט מושלמת',
      tier: 'gold',
    };
  }
  if (score >= 75) {
    return {
      title: isEn ? 'Razor Sharp' : 'חד כתער',
      subtitle: isEn ? 'A score to beat' : 'תוצאה שכולם ירצו לעקוף',
      tier: 'gold',
    };
  }
  if (score >= 55) {
    return {
      title: isEn ? 'Solid Form' : 'בכושר טוב',
      subtitle: isEn ? 'Close to the top tier' : 'עוד שתי שאלות ואתם בצמרת',
      tier: 'silver',
    };
  }
  if (score >= 35) {
    return {
      title: isEn ? 'Warming Up' : 'מתחמם',
      subtitle: isEn ? 'Good sparks, room to climb' : 'חלק פגעתם בול, מחר עולים שלב',
      tier: 'bronze',
    };
  }
  return {
    title: isEn ? 'Discovery Day' : 'יום של גילויים',
    subtitle: isEn ? 'Every miss is a new fact' : 'כל טעות היא עובדה חדשה',
    tier: 'starter',
  };
}

export type QuestionStageId = 'warmup' | 'challenge' | 'finale';

export function getQuestionStage(
  order: number,
  lang: 'he' | 'en' = 'he',
): { id: QuestionStageId; label: string } {
  const isEn = lang === 'en';
  if (order <= 6) {
    return { id: 'warmup', label: isEn ? 'Warm-up' : 'חימום' };
  }
  if (order <= 14) {
    return { id: 'challenge', label: isEn ? 'Challenge' : 'אתגר' };
  }
  return { id: 'finale', label: isEn ? 'Finale' : 'הכרעה' };
}
