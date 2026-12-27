import { Hono } from 'hono';
import type { Env } from '../types';
import { getAuthedUser } from './auth';
import {
  getIsraelDateString,
  getIsraelMonthStart,
  getIsraelWeekStart,
} from '../../shared/israelTime';
import { computeAchievements, computeDayStreaks } from '../../shared/gameLogic';
import { CATEGORIES, type LeaderboardEntry } from '../../shared/types';
import { isDaily20Request } from './game';

export const leaderboardRoutes = new Hono<{ Bindings: Env }>();

leaderboardRoutes.get('/leaderboard', async (c) => {
  const period = c.req.query('period') || 'daily';
  const today = getIsraelDateString(new Date());
  const user = await getAuthedUser(c.req.raw, c.env.DB);
  const scoreTable = isDaily20Request(c.req.raw) ? 'daily_scores' : 'legacy_daily_scores';

  let rows: Array<{
    user_id: string;
    nickname: string;
    avatar_id: string;
    total_score: number;
    total_correct: number;
    total_answered: number;
    max_streak: number;
    rank_num: number;
  }> = [];

  if (period === 'weekly') {
    const start = getIsraelWeekStart(today);
    const res = await c.env.DB.prepare(
      `WITH agg AS (
         SELECT ds.user_id, u.nickname, u.avatar_id,
                SUM(ds.score) AS total_score,
                SUM(ds.correct_count) AS total_correct,
                SUM(ds.answered_count) AS total_answered,
                MAX(ds.best_streak) AS max_streak
         FROM ${scoreTable} ds
         JOIN users u ON u.id = ds.user_id
         WHERE ds.game_date >= ? AND ds.game_date <= ? AND ds.answered_count > 0
           AND ds.user_id NOT IN (SELECT user_id FROM leaderboard_excluded)
         GROUP BY ds.user_id
       )
       SELECT *, DENSE_RANK() OVER (ORDER BY total_score DESC) AS rank_num
       FROM agg
       ORDER BY total_score DESC, total_correct DESC, nickname ASC
       LIMIT 100`
    )
      .bind(start, today)
      .all<(typeof rows)[number]>();
    rows = res.results;
  } else if (period === 'monthly') {
    const start = getIsraelMonthStart(today);
    const res = await c.env.DB.prepare(
      `WITH agg AS (
         SELECT ds.user_id, u.nickname, u.avatar_id,
                SUM(ds.score) AS total_score,
                SUM(ds.correct_count) AS total_correct,
                SUM(ds.answered_count) AS total_answered,
                MAX(ds.best_streak) AS max_streak
         FROM ${scoreTable} ds
         JOIN users u ON u.id = ds.user_id
         WHERE ds.game_date >= ? AND ds.game_date <= ? AND ds.answered_count > 0
           AND ds.user_id NOT IN (SELECT user_id FROM leaderboard_excluded)
         GROUP BY ds.user_id
       )
       SELECT *, DENSE_RANK() OVER (ORDER BY total_score DESC) AS rank_num
       FROM agg
       ORDER BY total_score DESC, total_correct DESC, nickname ASC
       LIMIT 100`
    )
      .bind(start, today)
      .all<(typeof rows)[number]>();
    rows = res.results;
  } else {
    const res = await c.env.DB.prepare(
      `SELECT ds.user_id, u.nickname, u.avatar_id,
              ds.score AS total_score,
              ds.correct_count AS total_correct,
              ds.answered_count AS total_answered,
              ds.best_streak AS max_streak,
              DENSE_RANK() OVER (ORDER BY ds.score DESC) AS rank_num
       FROM ${scoreTable} ds
       JOIN users u ON u.id = ds.user_id
       WHERE ds.game_date = ? AND ds.answered_count > 0
         AND ds.user_id NOT IN (SELECT user_id FROM leaderboard_excluded)
       ORDER BY ds.score DESC, ds.best_streak DESC, u.nickname ASC
       LIMIT 100`
    )
      .bind(today)
      .all<(typeof rows)[number]>();
    rows = res.results;
  }

  const entries: LeaderboardEntry[] = rows.map((r) => ({
    rank: Number(r.rank_num),
    userId: r.user_id,
    nickname: r.nickname,
    avatarId: r.avatar_id,
    score: Number(r.total_score),
    correctCount: Number(r.total_correct),
    answeredCount: Number(r.total_answered),
    bestStreak: Number(r.max_streak),
    isCurrentUser: user ? r.user_id === user.id : false,
  }));

  return c.json({
    period: period === 'weekly' || period === 'monthly' ? period : 'daily',
    gameDate: today,
    entries,
  });
});

leaderboardRoutes.get('/stats/me', async (c) => {
  const user = await getAuthedUser(c.req.raw, c.env.DB);
  if (!user) {
    return c.json({ error: 'נדרשת התחברות לצפייה בסטטיסטיקות' }, 401);
  }

  const today = getIsraelDateString(new Date());
  const isV2 = isDaily20Request(c.req.raw);
  const scoreTable = isV2 ? 'daily_scores' : 'legacy_daily_scores';
  const answerTable = isV2 ? 'user_answers' : 'legacy_user_answers';

  const [daysRes, catRes] = await Promise.all([
    c.env.DB.prepare(
      `SELECT game_date, score, correct_count, answered_count, best_streak
       FROM ${scoreTable}
       WHERE user_id = ? AND answered_count > 0
       ORDER BY game_date DESC
       LIMIT 180`
    )
      .bind(user.id)
      .all<{
        game_date: string;
        score: number;
        correct_count: number;
        answered_count: number;
        best_streak: number;
      }>(),
    c.env.DB.prepare(
      `SELECT q.category_id, COUNT(*) AS answered, SUM(ua.is_correct) AS correct
       FROM ${answerTable} ua
       JOIN questions q ON q.id = ua.question_id
       WHERE ua.user_id = ?
       GROUP BY q.category_id`
    )
      .bind(user.id)
      .all<{ category_id: string; answered: number; correct: number }>(),
  ]);

  const days = daysRes.results;
  const totalDaysPlayed = days.length;
  let totalAnswered = 0;
  let totalCorrect = 0;
  let bestDailyScore = 0;
  let totalScoreSum = 0;
  let bestAnswerStreak = 0;
  let perfectDays = 0;

  for (const d of days) {
    totalAnswered += d.answered_count;
    totalCorrect += d.correct_count;
    totalScoreSum += d.score;
    if (d.score > bestDailyScore) bestDailyScore = d.score;
    if (d.best_streak > bestAnswerStreak) bestAnswerStreak = d.best_streak;
    if (isV2 ? (d.score === 100 && d.correct_count === 20) : (d.score >= 1000 && d.correct_count >= 100)) perfectDays++;
  }

  const { currentDayStreak, longestDayStreak } = computeDayStreaks(
    (await c.env.DB.prepare('SELECT game_date FROM played_days WHERE user_id=? AND game_date<=?')
      .bind(user.id,today).all<{game_date:string}>()).results.map(d=>d.game_date),
    today
  );

  const catMap = new Map(catRes.results.map((r) => [r.category_id, r]));
  const categoryStats = CATEGORIES.map((cat) => {
    const row = catMap.get(cat.id);
    const answered = Number(row?.answered ?? 0);
    const correct = Number(row?.correct ?? 0);
    return {
      categoryId: cat.id,
      nameHe: cat.nameHe,
      nameEn: cat.nameEn,
      answered,
      correct,
      accuracy: answered > 0 ? Math.round((correct / answered) * 100) : 0,
    };
  });

  const achievements = computeAchievements({
    completedDays: days.filter(d => d.answered_count === (isV2 ? 20 : 100)).length,
    totalAnswered,
    totalDaysPlayed,
    bestDailyScore,
    bestAnswerStreak,
    longestDayStreak,
    perfectDays,
  });

  return c.json({
    totalDaysPlayed,
    totalAnswered,
    totalCorrect,
    overallAccuracy: totalAnswered > 0 ? Math.round((totalCorrect / totalAnswered) * 100) : 0,
    bestDailyScore,
    averageDailyScore: totalDaysPlayed > 0 ? Math.round(totalScoreSum / totalDaysPlayed) : 0,
    bestAnswerStreak,
    currentDayStreak,
    longestDayStreak,
    perfectDays,
    categoryStats,
    recentDays: days.slice(0, 14).map((d) => ({
      gameDate: d.game_date,
      score: d.score,
      correctCount: d.correct_count,
      answeredCount: d.answered_count,
    })),
    achievements,
  });
});
