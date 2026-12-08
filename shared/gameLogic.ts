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
 * Selects 100 questions for a single day according to category quotas & difficulty quotas
 * (25 easy, 50 medium, 25 hard) and mixes them across 10 balanced rounds of 10 questions
 * so no two consecutive questions share the same category when avoidable.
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

  // Helper to pick best difficulty candidate from a list respecting diffRemaining
  const pickFromList = (list: PoolQuestion[]): PoolQuestion | null => {
    // Prefer difficulties that still have quota remaining, weighted by remaining quota
    const order: Difficulty[] = (['easy', 'medium', 'hard'] as Difficulty[]).sort(
      (a, b) => diffRemaining[b] - diffRemaining[a]
    );
    for (const diff of order) {
      if (diffRemaining[diff] <= 0) continue;
      const idx = list.findIndex((q) => !usedIds.has(q.id) && q.difficulty === diff);
      if (idx !== -1) {
        const [picked] = list.splice(idx, 1);
        usedIds.add(picked.id);
        diffRemaining[diff]--;
        return picked;
      }
    }
    // Fallback: any unused question in the category
    const idx = list.findIndex((q) => !usedIds.has(q.id));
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

  // Fill any shortfall up to 100 from remaining unused questions in pool
  if (selected.length < DAILY_QUESTION_COUNT) {
    const leftovers = available.filter((q) => !usedIds.has(q.id));
    while (selected.length < DAILY_QUESTION_COUNT && leftovers.length > 0) {
      const picked = pickFromList(leftovers);
      if (!picked) break;
      selected.push(picked);
    }
  }

  // Distribute into 10 balanced rounds (each round gets ~2-3 easy, 5 medium, 2-3 hard, mixed categories)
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
      title: 'סבב ראשון',
      description: 'השלמת 10 שאלות ראשונות במשחק',
      unlocked: stats.totalAnswered >= 10,
      progressText: `${Math.min(stats.totalAnswered, 10)}/10`,
    },
    {
      id: 'full_century',
      title: 'מאה מלאה',
      description: 'השלמת את כל 100 השאלות של יום אחד',
      unlocked: stats.totalAnswered >= 100,
      progressText: `${Math.min(stats.totalAnswered, 100)}/100`,
    },
    {
      id: 'streak_10',
      title: 'עשירייה ברצף',
      description: 'ענית נכון על 10 שאלות ברציפות',
      unlocked: stats.bestAnswerStreak >= 10,
      progressText: `${Math.min(stats.bestAnswerStreak, 10)}/10`,
    },
    {
      id: 'streak_25',
      title: 'בלתי ניתן לעצירה',
      description: 'ענית נכון על 25 שאלות ברציפות',
      unlocked: stats.bestAnswerStreak >= 25,
      progressText: `${Math.min(stats.bestAnswerStreak, 25)}/25`,
    },
    {
      id: 'score_750',
      title: 'אלוף הבוקר',
      description: 'הגעת ל-750 נקודות ומעלה ביום אחד',
      unlocked: stats.bestDailyScore >= 750,
      progressText: `${Math.min(stats.bestDailyScore, 750)}/750`,
    },
    {
      id: 'days_7',
      title: 'שבוע של טריוויה',
      description: 'שיחקת 7 ימים ברציפות',
      unlocked: stats.longestDayStreak >= 7,
      progressText: `${Math.min(stats.longestDayStreak, 7)}/7`,
    },
    {
      id: 'perfect_1000',
      title: 'שלמות 1000',
      description: 'ענית נכון על כל 100 השאלות ביום אחד',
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
  bestStreak: number;
  roundResults: Array<{ round: number; correct: number; answered: number }>;
  appUrl: string;
  lang?: 'he' | 'en';
}

/**
 * Generates spoiler-free share copy tailored specifically to each social network.
 */
export function buildSocialShareText(network: SocialNetwork, params: ShareParams): string {
  const { appName, gameDate, score, answeredCount, correctCount, bestStreak, roundResults, appUrl, lang = 'he' } = params;
  const displayDate = formatIsraelShortDate(gameDate);
  const accuracy = answeredCount > 0 ? Math.round((correctCount / answeredCount) * 100) : 0;
  const playedRounds = roundResults.filter((r) => r.answered > 0);

  if (lang === 'en') {
    const enAppName = '100 a Day';
    const roundBarsEn = playedRounds
      .map((r) => {
        const filled = Math.round((r.correct / QUESTIONS_PER_ROUND) * 5);
        const bar = '■'.repeat(filled) + '□'.repeat(5 - filled);
        return `Round ${r.round}: ${bar} (${r.correct}/${r.answered})`;
      })
      .join('\n');

    switch (network) {
      case 'whatsapp':
        return [
          `*${enAppName}* - ${displayDate}`,
          `I scored *${score} / 1,000 pts* (${correctCount}/${answeredCount} correct, best streak ${bestStreak}).`,
          roundBarsEn ? `\n${roundBarsEn}` : '',
          `\nThink you can beat my score today?\n${appUrl}`,
        ]
          .filter(Boolean)
          .join('\n');

      case 'telegram':
        return [
          `${enAppName} | Today's Results (${displayDate})`,
          `Score: ${score} / 1,000 (${accuracy}% accuracy)`,
          `Answered: ${answeredCount}/100 | Best streak: ${bestStreak}`,
          roundBarsEn ? `\nRound breakdown:\n${roundBarsEn}` : '',
          `\nPlay today's game: ${appUrl}`,
        ]
          .filter(Boolean)
          .join('\n');

      case 'x':
        return [
          `Finished today's ${enAppName} trivia challenge: ${score}/1,000 pts (${correctCount}/${answeredCount} correct, best streak ${bestStreak}).`,
          `Can you top that? ${appUrl}`,
          `#100aDay #DailyTrivia`,
        ].join('\n');

      case 'instagram':
        return [
          `My score today on ${enAppName}: ${score} / 1,000!`,
          `${correctCount} correct out of ${answeredCount} with a best streak of ${bestStreak}.`,
          `100 fresh trivia questions every midnight - try to beat my score:`,
          appUrl,
          `#100aDay #DailyTrivia #TriviaChallenge`,
        ].join('\n');

      case 'facebook':
        return [
          `Played ${enAppName} today and scored ${score} out of 1,000 pts (${accuracy}% accuracy, best streak ${bestStreak}).`,
          `100 fresh daily trivia questions every midnight across 10 quick rounds.`,
          `Give it a try and share your score:\n${appUrl}`,
        ].join('\n\n');

      case 'threads':
        return [
          `Daily trivia on ${enAppName}: ${score}/1,000 pts (${correctCount}/${answeredCount} correct, best streak ${bestStreak}).`,
          `Anyone beating this score today?\n${appUrl}`,
        ].join('\n');
    }
  }

  const roundBars = playedRounds
    .map((r) => {
      const filled = Math.round((r.correct / QUESTIONS_PER_ROUND) * 5);
      const bar = '■'.repeat(filled) + '□'.repeat(5 - filled);
      return `סבב ${r.round}: ${bar} (${r.correct}/${r.answered})`;
    })
    .join('\n');

  switch (network) {
    case 'whatsapp':
      return [
        `*${appName}* - ${displayDate}`,
        `הגעתי ל-*${score} נקודות* מתוך 1,000 (${correctCount}/${answeredCount} נכונות, רצף שיא ${bestStreak}).`,
        roundBars ? `\n${roundBars}` : '',
        `\nנראה אם תעקפו אותי היום:\n${appUrl}`,
      ]
        .filter(Boolean)
        .join('\n');

    case 'telegram':
      return [
        `${appName} | תוצאות היום (${displayDate})`,
        `ניקוד: ${score} / 1,000 (${accuracy}% דיוק)`,
        `שאלות שנענו: ${answeredCount}/100 | רצף שיא: ${bestStreak}`,
        roundBars ? `\nפירוט סבבים:\n${roundBars}` : '',
        `\nלמשחק היומי: ${appUrl}`,
      ]
        .filter(Boolean)
        .join('\n');

    case 'x':
      return [
        `סיימתי את משחק היום ב-${appName}: ${score} מתוך 1,000 נקודות (${correctCount}/${answeredCount} נכונות, רצף שיא ${bestStreak}).`,
        `חושבים שתוציאו יותר? ${appUrl}`,
        `#מאה_ביום #טריוויה`,
      ].join('\n');

    case 'instagram':
      return [
        `הציון שלי היום ב-${appName}: ${score} מתוך 1,000!`,
        `${correctCount} תשובות נכונות מתוך ${answeredCount} ורצף שיא של ${bestStreak}.`,
        `100 שאלות טריוויה חדשות בכל חצות - תנסו לעקוף אותי:`,
        appUrl,
        `#מאהביום #טריוויהיומית #אתגריומי`,
      ].join('\n');

    case 'facebook':
      return [
        `שיחקתי היום ב-${appName} והגעתי ל-${score} נקודות מתוך 1,000 (${accuracy}% דיוק, רצף שיא ${bestStreak}).`,
        `המשחק כולל 100 שאלות טריוויה חדשות בעברית בכל יום בחצות, בחלוקה ל-10 סבבים קצרים.`,
        `מוזמנים לנסות ולשתף בתגובות כמה הוצאתם:\n${appUrl}`,
      ].join('\n\n');

    case 'threads':
      return [
        `משחק הטריוויה היומי ב-${appName}: ${score}/1,000 נקודות (${correctCount}/${answeredCount} נכונות, רצף שיא ${bestStreak}).`,
        `מישהו כאן עוקף את התוצאה הזו היום?\n${appUrl}`,
      ].join('\n');
  }
}

/**
 * Generates a spoiler-free WhatsApp share summary for today's game.
 */
export function buildWhatsAppShareText(params: ShareParams): string {
  return buildSocialShareText('whatsapp', params);
}
