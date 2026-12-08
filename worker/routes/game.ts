import { Hono } from 'hono';
import type { Env } from '../types';
import { getAuthedUser } from './auth';
import { ensureDailyGame } from '../dailyService';
import { checkRateLimit, getClientIp } from '../security';
import {
  formatEnglishDate,
  formatHebrewDate,
  getIsraelDateString,
  getMsUntilNextIsraelMidnight,
} from '../../shared/israelTime';
import { computeDayStreaks } from '../../shared/gameLogic';
import {
  DAILY_QUESTION_COUNT,
  POINTS_PER_CORRECT,
  QUESTIONS_PER_ROUND,
  type ClientQuestion,
  type Difficulty,
  type VisualType,
} from '../../shared/types';

export const gameRoutes = new Hono<{ Bindings: Env }>();

interface QuestionDbRow {
  id: string;
  category_id: string;
  difficulty: Difficulty;
  prompt: string;
  options_json: string;
  prompt_en: string | null;
  options_en_json: string | null;
  correct_index: number;
  explanation: string;
  source_name: string;
  explanation_en: string | null;
  source_name_en: string | null;
  visual_type: VisualType;
  visual_payload: string | null;
}

function safeParseOptionsTuple(raw: string | null | undefined): [string, string, string, string] | undefined {
  if (!raw) return undefined;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (
      Array.isArray(parsed) &&
      parsed.length === 4 &&
      parsed.every((item) => typeof item === 'string' && item.trim().length > 0)
    ) {
      return parsed as [string, string, string, string];
    }
  } catch {
    // Graceful fallback to Hebrew options
  }
  return undefined;
}

gameRoutes.get('/today', async (c) => {
  const now = new Date();
  const gameDate = getIsraelDateString(now);
  const questionIds = await ensureDailyGame(c.env.DB, gameDate);

  if (questionIds.length === 0) {
    return c.json(
      {
        error: 'מאגר השאלות עדיין לא נטען. יש להריץ ייבוא שאלות.',
        gameDate,
      },
      503
    );
  }

  // Fetch all 100 questions for today in one query
  const placeholders = questionIds.map(() => '?').join(',');
  const qRows = await c.env.DB.prepare(
    `SELECT id, category_id, difficulty, prompt, options_json, prompt_en, options_en_json, correct_index, explanation, source_name, explanation_en, source_name_en, visual_type, visual_payload
     FROM questions
     WHERE id IN (${placeholders})`
  )
    .bind(...questionIds)
    .all<QuestionDbRow>();

  const qMap = new Map<string, QuestionDbRow>();
  for (const row of qRows.results) {
    qMap.set(row.id, row);
  }

  const user = await getAuthedUser(c.req.raw, c.env.DB);
  const answersMap = new Map<
    number,
    { selected_index: number; is_correct: number; points: number; timed_out: number }
  >();

  let scoreRow: {
    answered_count: number;
    correct_count: number;
    score: number;
    current_streak: number;
    best_streak: number;
    completed_at: string | null;
  } | null = null;
  let dayStreak = 0;

  if (user) {
    const [ansRes, scRes, datesRes] = await Promise.all([
      c.env.DB.prepare(
        `SELECT question_order, selected_index, is_correct, points, timed_out
         FROM user_answers
         WHERE user_id = ? AND game_date = ?`
      )
        .bind(user.id, gameDate)
        .all<{ question_order: number; selected_index: number; is_correct: number; points: number; timed_out: number }>(),
      c.env.DB.prepare(
        `SELECT answered_count, correct_count, score, current_streak, best_streak, completed_at
         FROM daily_scores
         WHERE user_id = ? AND game_date = ?`
      )
        .bind(user.id, gameDate)
        .first<{
          answered_count: number;
          correct_count: number;
          score: number;
          current_streak: number;
          best_streak: number;
          completed_at: string | null;
        }>(),
      c.env.DB.prepare(
        `SELECT game_date FROM daily_scores WHERE user_id = ? AND answered_count > 0 ORDER BY game_date DESC LIMIT 120`
      )
        .bind(user.id)
        .all<{ game_date: string }>(),
    ]);

    for (const a of ansRes.results) {
      answersMap.set(a.question_order, a);
    }
    scoreRow = scRes ?? null;
    dayStreak = computeDayStreaks(
      datesRes.results.map((r) => r.game_date),
      gameDate
    ).currentDayStreak;
  }

  // SECURITY: Never include correctIndex or explanation for unanswered questions!
  const questions: ClientQuestion[] = [];
  for (let i = 0; i < questionIds.length; i++) {
    const order = i + 1;
    const row = qMap.get(questionIds[i]);
    if (!row) continue;

    const existingAns = answersMap.get(order);
    const options = JSON.parse(row.options_json) as [string, string, string, string];
    const optionsEn = safeParseOptionsTuple(row.options_en_json);
    const promptEn = row.prompt_en?.trim() || undefined;
    const round = Math.floor(i / QUESTIONS_PER_ROUND) + 1;

    if (existingAns) {
      questions.push({
        order,
        round,
        id: row.id,
        categoryId: row.category_id,
        difficulty: row.difficulty,
        prompt: row.prompt,
        options,
        promptEn,
        optionsEn,
        visualType: row.visual_type,
        visualPayload: row.visual_payload,
        answered: true,
        selectedIndex: existingAns.timed_out === 1 ? undefined : existingAns.selected_index,
        isCorrect: existingAns.is_correct === 1,
        timedOut: existingAns.timed_out === 1,
        correctIndex: row.correct_index,
        explanation: row.explanation,
        sourceName: row.source_name,
        explanationEn: row.explanation_en?.trim() || undefined,
        sourceNameEn: row.source_name_en?.trim() || undefined,
      });
    } else {
      questions.push({
        order,
        round,
        id: row.id,
        categoryId: row.category_id,
        difficulty: row.difficulty,
        prompt: row.prompt,
        options,
        promptEn,
        optionsEn,
        visualType: row.visual_type,
        visualPayload: row.visual_payload,
        answered: false,
      });
    }
  }

  return c.json({
    progress: {
      gameDate,
      hebrewDate: formatHebrewDate(gameDate),
      englishDate: formatEnglishDate(gameDate),
      answeredCount: scoreRow?.answered_count ?? 0,
      correctCount: scoreRow?.correct_count ?? 0,
      score: scoreRow?.score ?? 0,
      currentStreak: scoreRow?.current_streak ?? 0,
      bestStreak: scoreRow?.best_streak ?? 0,
      dayStreak,
      completedAt: scoreRow?.completed_at ?? null,
      msUntilMidnight: getMsUntilNextIsraelMidnight(now),
    },
    questions,
  });
});

gameRoutes.post('/answer', async (c) => {
  const user = await getAuthedUser(c.req.raw, c.env.DB);
  if (!user) {
    return c.json({ error: 'יש ליצור פרופיל כדי לשמור תשובות וניקוד' }, 401);
  }

  const rl = await checkRateLimit(c.env.DB, `ans:${user.id}`, 140, 60);
  if (!rl.allowed) {
    return c.json({ error: 'קצב התשובות מהיר מדי. המתן מספר שניות ונסה שוב.' }, 429);
  }

  let body: { questionOrder?: number; selectedIndex?: number; timedOut?: boolean; gameDate?: string };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: 'בקשה לא תקינה' }, 400);
  }

  const order = Number(body.questionOrder);
  const isTimeout = body.timedOut === true;
  const selectedIndex = Number(body.selectedIndex);

  if (!Number.isInteger(order) || order < 1 || order > DAILY_QUESTION_COUNT) {
    return c.json({ error: 'מספר שאלה אינו תקין' }, 400);
  }
  if (!isTimeout && (!Number.isInteger(selectedIndex) || selectedIndex < 0 || selectedIndex > 3)) {
    return c.json({ error: 'בחירת תשובה אינה תקינה' }, 400);
  }

  // Always derive authoritative date from server Israel clock
  const serverGameDate = getIsraelDateString(new Date());
  if (body.gameDate && body.gameDate !== serverGameDate) {
    return c.json(
      {
        error: 'נפתח משחק יומי חדש! הדף יתרענן לשאלות של היום.',
        code: 'DAY_ROLLED_OVER',
        currentGameDate: serverGameDate,
      },
      409
    );
  }

  const questionIds = await ensureDailyGame(c.env.DB, serverGameDate);
  const questionId = questionIds[order - 1];
  if (!questionId) {
    return c.json({ error: 'השאלה לא נמצאה במשחק היומי' }, 404);
  }

  const question = await c.env.DB.prepare(
    `SELECT id, correct_index, explanation, source_name, explanation_en, source_name_en FROM questions WHERE id = ?`
  )
    .bind(questionId)
    .first<{
      id: string;
      correct_index: number;
      explanation: string;
      source_name: string;
      explanation_en: string | null;
      source_name_en: string | null;
    }>();

  if (!question) {
    return c.json({ error: 'השאלה לא נמצאה במאגר' }, 404);
  }

  const effectiveSelectedIndex = isTimeout ? (question.correct_index + 1) % 4 : selectedIndex;
  const isCorrect = !isTimeout && effectiveSelectedIndex === question.correct_index;
  const points = isCorrect ? POINTS_PER_CORRECT : 0;

  // Atomic duplicate-proof insert: PRIMARY KEY (user_id, game_date, question_order)
  const insertRes = await c.env.DB.prepare(
    `INSERT OR IGNORE INTO user_answers
     (user_id, game_date, question_order, question_id, selected_index, is_correct, points, timed_out)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(
      user.id,
      serverGameDate,
      order,
      question.id,
      effectiveSelectedIndex,
      isCorrect ? 1 : 0,
      points,
      isTimeout ? 1 : 0
    )
    .run();

  const changes = insertRes.meta?.changes ?? 0;

  // Recompute authoritative daily score & streaks strictly from user_answers (race-proof!)
  const allAnswers = await c.env.DB.prepare(
    `SELECT question_order, selected_index, is_correct, points, timed_out
     FROM user_answers
     WHERE user_id = ? AND game_date = ?
     ORDER BY answered_at ASC, question_order ASC`
  )
    .bind(user.id, serverGameDate)
    .all<{ question_order: number; selected_index: number; is_correct: number; points: number; timed_out: number }>();

  let totalScore = 0;
  let correctCount = 0;
  let currentStreak = 0;
  let bestStreak = 0;
  let lockedSelectedIndex: number | undefined = isTimeout ? undefined : effectiveSelectedIndex;
  let lockedIsCorrect = isCorrect;
  let lockedTimedOut = isTimeout;

  for (const row of allAnswers.results) {
    totalScore += row.points;
    if (row.is_correct === 1) {
      correctCount++;
      currentStreak++;
      if (currentStreak > bestStreak) bestStreak = currentStreak;
    } else {
      currentStreak = 0;
    }
    if (row.question_order === order) {
      lockedTimedOut = row.timed_out === 1;
      lockedSelectedIndex = lockedTimedOut ? undefined : row.selected_index;
      lockedIsCorrect = row.is_correct === 1;
    }
  }

  const answeredCount = allAnswers.results.length;
  const completedAt =
    answeredCount >= questionIds.length ? new Date().toISOString() : null;

  await c.env.DB.batch([
    c.env.DB.prepare(
      `INSERT INTO daily_scores
       (user_id, game_date, answered_count, correct_count, score, current_streak, best_streak, completed_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
       ON CONFLICT(user_id, game_date) DO UPDATE SET
         answered_count = excluded.answered_count,
         correct_count = excluded.correct_count,
         score = excluded.score,
         current_streak = excluded.current_streak,
         best_streak = excluded.best_streak,
         completed_at = COALESCE(daily_scores.completed_at, excluded.completed_at),
         updated_at = datetime('now')`
    ).bind(
      user.id,
      serverGameDate,
      answeredCount,
      correctCount,
      totalScore,
      currentStreak,
      bestStreak,
      completedAt
    ),
    c.env.DB.prepare("UPDATE users SET last_active_at = datetime('now') WHERE id = ?").bind(user.id),
  ]);

  return c.json({
    alreadyAnswered: changes === 0,
    questionOrder: order,
    selectedIndex: lockedSelectedIndex,
    isCorrect: lockedIsCorrect,
    timedOut: lockedTimedOut,
    correctIndex: question.correct_index,
    explanation: question.explanation,
    sourceName: question.source_name,
    explanationEn: question.explanation_en?.trim() || undefined,
    sourceNameEn: question.source_name_en?.trim() || undefined,
    pointsEarned: lockedIsCorrect ? POINTS_PER_CORRECT : 0,
    progress: {
      answeredCount,
      correctCount,
      score: totalScore,
      currentStreak,
      bestStreak,
      completedAt,
    },
  });
});

gameRoutes.post('/report', async (c) => {
  const ip = getClientIp(c.req.raw);
  const rl = await checkRateLimit(c.env.DB, `rep:${ip}`, 10, 600);
  if (!rl.allowed) {
    return c.json({ error: 'נשלחו יותר מדי דיווחים בזמן קצר.' }, 429);
  }

  const user = await getAuthedUser(c.req.raw, c.env.DB);
  let body: { questionId?: string; reason?: string; details?: string };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: 'בקשה לא תקינה' }, 400);
  }

  if (typeof body.questionId !== 'string' || typeof body.reason !== 'string' || !body.reason.trim()) {
    return c.json({ error: 'יש לציין סיבת דיווח' }, 400);
  }

  const id = crypto.randomUUID();
  await c.env.DB.prepare(
    `INSERT INTO question_reports (id, question_id, user_id, reason, details)
     VALUES (?, ?, ?, ?, ?)`
  )
    .bind(
      id,
      body.questionId.slice(0, 80),
      user?.id ?? null,
      body.reason.trim().slice(0, 120),
      (body.details ?? '').trim().slice(0, 500) || null
    )
    .run();

  return c.json({ ok: true, id }, 201);
});
