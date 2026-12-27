import { describe, expect, it } from 'vitest';
import {
  assembleDailyGame,
  buildWhatsAppShareText,
  computeAchievements,
  computeContentHash,
  computeDayStreaks,
  getDailyRank,
  getQuestionStage,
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
    expect(byDiff.easy).toBe(6);
    expect(byDiff.medium).toBe(9);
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

  it('builds exact Stage 2 spoiler-free share text and channel URLs', async () => {
    const { buildShareChannelUrl, buildShareUrl, buildChallengeUrl } = await import('../../shared/gameLogic');
    const url = buildShareUrl('https://meah-bayom.connection-lab-il.workers.dev/', 'share');
    expect(url).toBe('https://meah-bayom.connection-lab-il.workers.dev/?src=share');
    expect(buildChallengeUrl('abc123', 'https://meah-bayom.connection-lab-il.workers.dev/')).toBe('https://meah-bayom.connection-lab-il.workers.dev/?duel=abc123&src=challenge');
    const text = buildWhatsAppShareText({
      appName: 'מאה ביום',
      gameDate: '2026-12-07',
      score: 92,
      answeredCount: 20,
      correctCount: 20,
      results: Array.from({length:20},(_,i)=>({isCorrect:true,hint:i<4?'time':undefined})),
      appUrl: 'https://meah-bayom.connection-lab-il.workers.dev/',
    });
    const lines = text.split('\n');
    expect(lines[0]).toBe('מאה ביום | 07.12.2026');
    expect(lines.slice(1,5)).toEqual(['🟨🟨🟨🟨🟩',...Array(3).fill('🟩'.repeat(5))]);
    expect(lines[5]).toBe('92/100 נקודות | 20/20 נכונות | 4 רמזים');
    expect(lines[6]).toBe('מי מנצח אותי?');
    expect(lines[7]).toBe('https://meah-bayom.connection-lab-il.workers.dev/?src=share');
    expect(buildShareChannelUrl('whatsapp', text, url)).toContain('https://wa.me/?text=');
    expect(buildShareChannelUrl('telegram', text, url)).toContain('https://t.me/share/url?url=');
    expect(buildShareChannelUrl('x', text, url)).toContain('https://twitter.com/intent/tweet?text=');
    expect(buildShareChannelUrl('facebook', text, url)).toContain('https://www.facebook.com/sharer/sharer.php?u=');
  });
});

it('keeps a rolling 90-day window and difficulty mix as small categories run out', async () => {
  const { readFileSync } = await import('node:fs');
  const bank = JSON.parse(readFileSync('data/questions.json', 'utf8')) as ReturnType<typeof makeSyntheticPool>;
  const recent: string[][] = [];
  for (let i = 0; i < 180; i++) {
    const exclude = new Set(recent.flat());
    const set = assembleDailyGame(bank, 'window-' + i, exclude);
    expect(set).toHaveLength(20);
    expect(set.filter(q => q.difficulty === 'easy')).toHaveLength(6);
    expect(set.filter(q => q.difficulty === 'medium')).toHaveLength(9);
    expect(set.filter(q => q.difficulty === 'hard')).toHaveLength(5);
    expect(set.every(q => !exclude.has(q.id) && set.filter(x => x.categoryId === q.categoryId).length <= 3)).toBe(true);
    const ids = set.map(q => q.id);
    expect(new Set(ids).size).toBe(20);
    recent.push(ids);
    if (recent.length > 89) recent.shift();
  }
});

describe('getDailyRank & getQuestionStage', () => {
  it('maps score and hint count to the expected Hebrew and English rank tiers', () => {
    expect(getDailyRank(100, 0, 'he')).toEqual({
      title: 'מאה עגול',
      subtitle: 'מושלם בלי אף רמז',
      tier: 'perfect',
    });
    expect(getDailyRank(100, 1, 'he').tier).toBe('gold');
    expect(getDailyRank(90, 0, 'he').title).toBe('אלוף היום');
    expect(getDailyRank(75, 2, 'he').title).toBe('חד כתער');
    expect(getDailyRank(55, 0, 'en').title).toBe('Solid Form');
    expect(getDailyRank(35, 0, 'en').title).toBe('Warming Up');
    expect(getDailyRank(10, 0, 'he').title).toBe('יום של גילויים');
  });

  it('maps question order 1..20 to warmup, challenge and finale stages', () => {
    expect(getQuestionStage(1, 'he')).toEqual({ id: 'warmup', label: 'חימום' });
    expect(getQuestionStage(6, 'he').id).toBe('warmup');
    expect(getQuestionStage(7, 'he')).toEqual({ id: 'challenge', label: 'אתגר' });
    expect(getQuestionStage(14, 'en')).toEqual({ id: 'challenge', label: 'Challenge' });
    expect(getQuestionStage(15, 'he')).toEqual({ id: 'finale', label: 'הכרעה' });
    expect(getQuestionStage(20, 'en')).toEqual({ id: 'finale', label: 'Finale' });
  });
});
