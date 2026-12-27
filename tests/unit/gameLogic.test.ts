import { describe, expect, it } from 'vitest';
import {
  assembleDailyGame,
  buildWhatsAppShareText,
  computeAchievements,
  computeContentHash,
  computeDayStreaks,
  textSimilarity,
} from '../../shared/gameLogic';
import { CATEGORIES, type Difficulty } from '../../shared/types';

function makeSyntheticPool(days = 3) {
  const pool: Array<{ id: string; categoryId: string; difficulty: Difficulty }> = [];
  let seq = 1;
  for (const cat of CATEGORIES) {
    const count = cat.dailyQuota * days;
    for (let i = 0; i < count; i++) {
      const mod = i % 4;
      const difficulty: Difficulty = mod === 0 ? 'easy' : mod === 3 ? 'hard' : 'medium';
      pool.push({ id: `q_${seq++}`, categoryId: cat.id, difficulty });
    }
  }
  return pool;
}

describe('Daily Game Assembly & Game Logic', () => {
  it('assembles exactly 20 questions matching category and difficulty quotas deterministically', () => {
    const pool = makeSyntheticPool(5);
    const gameA = assembleDailyGame(pool, 'meah-bayom:2026-12-07');
    const gameB = assembleDailyGame(pool, 'meah-bayom:2026-12-07');

    expect(gameA).toHaveLength(20);
    expect(gameA.map((q) => q.id)).toEqual(gameB.map((q) => q.id));

    const byCat: Record<string, number> = {};
    const byDiff: Record<Difficulty, number> = { easy: 0, medium: 0, hard: 0 };
    for (const q of gameA) {
      byCat[q.categoryId] = (byCat[q.categoryId] ?? 0) + 1;
      byDiff[q.difficulty]++;
    }

    for (const cat of CATEGORIES) {
      expect(byCat[cat.id]).toBe(cat.dailyQuota);
    }
    expect(byDiff.easy).toBe(5);
    expect(byDiff.medium).toBe(10);
    expect(byDiff.hard).toBe(5);
  });

  it('detects exact and near-duplicate Hebrew prompts', () => {
    const h1 = computeContentHash('מהי עיר הבירה של יפן?');
    const h2 = computeContentHash('מהי עיר הבירה של יפן');
    expect(h1).toBe(h2);
    expect(textSimilarity('מהי עיר הבירה של יפן?', 'מהי עיר הבירה של מדינת יפן?')).toBeGreaterThan(0.7);
  });

  it('computes current and longest consecutive day streaks', () => {
    const res = computeDayStreaks(
      ['2026-12-07', '2026-12-06', '2026-12-05', '2026-12-01', '2026-11-30'],
      '2026-12-07'
    );
    expect(res.currentDayStreak).toBe(3);
    expect(res.longestDayStreak).toBe(3);
  });

  it('evaluates achievements including perfect 100 score', () => {
    const achs = computeAchievements({
      completedDays: 1, totalAnswered: 20,
      totalDaysPlayed: 7,
      bestDailyScore: 100,
      bestAnswerStreak: 20,
      longestDayStreak: 7,
      perfectDays: 1,
    });
    expect(achs.every((a) => a.unlocked)).toBe(true);
  });

  it('builds spoiler-free WhatsApp share text', () => {
    const text = buildWhatsAppShareText({
      appName: 'מאה ביום',
      gameDate: '2026-12-07',
      score: 92,
      answeredCount: 20,
      correctCount: 20,
      results: Array.from({length:20},(_,i)=>({isCorrect:true,hint:i<4?'time':undefined})),
      appUrl: 'https://meah-bayom.workers.dev',
    });
    expect(text).toContain('ניקוד: 92/100');
    expect(text).toContain('תשובות נכונות: 20/20');
    expect(text).toContain('רמזים שנוצלו: 4');
    expect(text).toContain('מאה ביום');
    expect(text.split('\n').slice(2,6)).toEqual(['🟨🟨🟨🟨🟩',...Array(3).fill('🟩'.repeat(5))]);
  });
});
