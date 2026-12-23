import { tags, fact, insertFact } from '../measurement';
import { Hono } from 'hono';
import type { Env } from '../types';
import { getAuthedUser } from './auth';
import { hashStringHex } from '../../shared/gameLogic';
import { ensureDailyGame } from '../dailyService';
import { checkRateLimit, getClientIp } from '../security';
import {
  formatEnglishDate,
  formatHebrewDate,
  getIsraelDateString,
  getMsUntilNextIsraelMidnight,
} from '../../shared/israelTime';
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

// Identify what was displayed, without including the answer key or the explanation.
function questionVersion(row: Pick<QuestionDbRow, 'prompt' | 'options_json'>) {
  return hashStringHex(JSON.stringify([row.prompt, JSON.parse(row.options_json)]));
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

interface StoredAnswer {
  question_order: number;
  question_id: string;
  selected_index: number;
  is_correct: number;
  points: number;
  timed_out: number;
}

interface StoredScore {
  answered_count: number;
  correct_count: number;
  score: number;
  current_streak: number;
  best_streak: number;
  completed_at: string | null;
}

function progressFromScore(row?: StoredScore, dayStreak = 0) {
  return {
    answeredCount: row?.answered_count ?? 0,
    correctCount: row?.correct_count ?? 0,
    score: row?.score ?? 0,
    currentStreak: row?.current_streak ?? 0,
    bestStreak: row?.best_streak ?? 0,
    dayStreak,
    completedAt: row?.completed_at ?? null,
  };
}

// Read answers and score from one D1 snapshot. If a write fails the whole batch rolls back.
async function dailySnapshot(db: D1Database, userId: string, gameDate: string, writes: D1PreparedStatement[] = []) {
  const results = await db.batch([
    ...writes,
    db.prepare(
      `SELECT question_order, question_id, selected_index, is_correct, points, timed_out
       FROM user_answers WHERE user_id = ? AND game_date = ?`
    ).bind(userId, gameDate),
    db.prepare(
      `SELECT answered_count, correct_count, score, current_streak, best_streak, completed_at
       FROM daily_scores WHERE user_id = ? AND game_date = ?`
    ).bind(userId, gameDate),
    // Walk only consecutive days, starting today or yesterday if today hasn't been played yet.
    db.prepare(
      `WITH RECURSIVE streak(game_date) AS (
         SELECT MAX(game_date) FROM daily_scores
         WHERE user_id = ? AND game_date BETWEEN date(?, '-1 day') AND ? AND answered_count > 0
         UNION ALL
         SELECT ds.game_date FROM streak
         JOIN daily_scores ds ON ds.user_id = ? AND ds.game_date = date(streak.game_date, '-1 day')
         WHERE ds.answered_count > 0
       )
       SELECT COUNT(game_date) AS day_streak FROM streak`
    ).bind(userId, gameDate, gameDate, userId),
  ]);
  const [answers, scores, streak] = results.slice(writes.length);
  const dayStreak = (streak.results[0] as { day_streak: number }).day_streak;
  return {
    writes: results.slice(0, writes.length),
    answers: new Map((answers.results as StoredAnswer[]).map((row) => [row.question_order, row])),
    progress: progressFromScore(scores.results[0] as StoredScore | undefined, dayStreak),
  };
}

gameRoutes.get('/today', async (c) => {
  const now = new Date();
  const gameDate = getIsraelDateString(now);
  const questionIds = await ensureDailyGame(c.env.DB, gameDate);

  if (questionIds.length !== DAILY_QUESTION_COUNT || new Set(questionIds).size !== DAILY_QUESTION_COUNT) {
    return c.json(
      {
        error: 'המשחק של היום עדיין אינו זמין.',
        gameDate,
      },
      503
    );
  }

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
  const snapshot = user ? await dailySnapshot(c.env.DB, user.id, gameDate) : null;

  // SECURITY: Never include correctIndex or explanation for unanswered questions!
  const questions: ClientQuestion[] = [];
  for (let i = 0; i < questionIds.length; i++) {
    const order = i + 1;
    const row = qMap.get(questionIds[i]);
    if (!row) return c.json({ error: 'משחק היום אינו זמין במלואו. נסו שוב.' }, 503);

    const existingAns = snapshot?.answers.get(order);
    const options = JSON.parse(row.options_json) as [string, string, string, string];
    const optionsEn = safeParseOptionsTuple(row.options_en_json);
    const promptEn = row.prompt_en?.trim() || undefined;
    const round = Math.floor(i / QUESTIONS_PER_ROUND) + 1;

    if (existingAns) {
      questions.push({
        order,
        round,
        id: row.id,
        version: questionVersion(row),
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
        version: questionVersion(row),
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
    playerId: user?.id ?? null,
    progress: {
      gameDate,
      hebrewDate: formatHebrewDate(gameDate),
      englishDate: formatEnglishDate(gameDate),
      ...(snapshot?.progress ?? progressFromScore()),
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

  let body: {
    playerId?: string;
    questionOrder?: number;
    questionId?: string;
    version?: string;
    selectedIndex?: number;
    timedOut?: boolean;
    gameDate?: string;
  };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: 'בקשה לא תקינה' }, 400);
  }

  // The session identifies the player. An older tab may still display a previous profile.
  if (body?.playerId !== undefined && body.playerId !== user.id) {
    return c.json({ error: 'הפרופיל הפעיל השתנה. יש לטעון את המשחק מחדש.', code: 'PLAYER_CHANGED' }, 409);
  }
  const order = body?.questionOrder;
  const isTimeout = body?.timedOut === true;
  const selectedIndex = body?.selectedIndex ?? -1;

  if (typeof order !== 'number' || !Number.isInteger(order) || order < 1 || order > DAILY_QUESTION_COUNT) {
    return c.json({ error: 'מספר שאלה אינו תקין' }, 400);
  }
  if (!isTimeout && (!Number.isInteger(selectedIndex) || selectedIndex < 0 || selectedIndex > 3)) {
    return c.json({ error: 'בחירת תשובה אינה תקינה' }, 400);
  }

  // Always derive authoritative date from server Israel clock
  const serverGameDate = getIsraelDateString(new Date());
  const reloadGame = () => c.json(
    {
      error: 'נפתח משחק יומי חדש! הדף יתרענן לשאלות של היום.',
      code: 'DAY_ROLLED_OVER',
      currentGameDate: serverGameDate,
    },
    409
  );
  if (body.gameDate && body.gameDate !== serverGameDate) return reloadGame();

  const questionIds = await ensureDailyGame(c.env.DB, serverGameDate);
  const questionId = questionIds[order - 1];
  if (!questionId) {
    return c.json({ error: 'השאלה לא נמצאה במשחק היומי' }, 404);
  }

  if (body.questionId !== undefined && body.questionId !== questionId) return reloadGame();

  // Count only earlier rounds. A legacy answer further ahead cannot fill a gap.
  const required = Math.floor((order - 1) / QUESTIONS_PER_ROUND) * QUESTIONS_PER_ROUND;
  const question = await c.env.DB.prepare(
    `SELECT id, prompt, options_json, correct_index, explanation, source_name, explanation_en, source_name_en,
            (SELECT COUNT(*) FROM user_answers
             WHERE user_id = ? AND game_date = ? AND question_order <= ?) AS previous_answers
     FROM questions WHERE id = ?`
  )
    .bind(user.id, serverGameDate, required, questionId)
    .first<{
      previous_answers: number;
      id: string;
      prompt: string;
      options_json: string;
      correct_index: number;
      explanation: string;
      source_name: string;
      explanation_en: string | null;
      source_name_en: string | null;
    }>();

  if (!question) {
    return c.json({ error: 'השאלה לא נמצאה במאגר' }, 404);
  }

  if (question.previous_answers < required) {
    return c.json({ error: 'יש להשלים תחילה את הסבבים הקודמים.', code: 'ROUND_LOCKED' }, 409);
  }

  const changedQuestion = () => c.json({
    error: 'השאלה עודכנה בזמן המשחק. התשובה לא נרשמה. אפשר לחזור לשאלה המעודכנת מהלוח.',
    code: 'QUESTION_CHANGED',
  }, 409);
  if (body.version !== undefined && body.version !== questionVersion(question)) return changedQuestion();

  const effectiveSelectedIndex = isTimeout ? (question.correct_index + 1) % 4 : selectedIndex;
  const isCorrect = !isTimeout && effectiveSelectedIndex === question.correct_index;
  const points = isCorrect ? POINTS_PER_CORRECT : 0;

  const insert = c.env.DB.prepare(
    `INSERT OR IGNORE INTO user_answers
     (user_id, game_date, question_order, question_id, selected_index, is_correct, points, timed_out)
     SELECT ?, ?, ?, ?, ?, ?, ?, ?
     FROM daily_games WHERE game_date = ?
       AND json_extract(question_ids_json, ?) = ?
       AND EXISTS (SELECT 1 FROM questions
                   WHERE id = ? AND prompt = ? AND options_json = ? AND correct_index = ?)`
  )
    .bind(
      user.id,
      serverGameDate,
      order,
      question.id,
      effectiveSelectedIndex,
      isCorrect ? 1 : 0,
      points,
      isTimeout ? 1 : 0,
      serverGameDate,
      `$[${order - 1}]`,
      question.id,
      question.id,
      question.prompt,
      question.options_json,
      question.correct_index
    );

  // The distance since the last miss is the streak at each attempt. Use insertion order
  // to break same-second ties when questions are answered out of order within a round.
  const score = c.env.DB.prepare(
    `WITH attempts AS (
       SELECT ROW_NUMBER() OVER (ORDER BY answered_at, rowid) AS n, is_correct, points
       FROM user_answers WHERE user_id = ? AND game_date = ?
     ), runs AS (
       SELECT *, n - MAX(CASE WHEN is_correct = 0 THEN n ELSE 0 END) OVER (ORDER BY n) AS streak
       FROM attempts
     )
     INSERT INTO daily_scores
       (user_id, game_date, answered_count, correct_count, score, current_streak, best_streak, completed_at)
     SELECT ?, ?, COUNT(*), SUM(is_correct), SUM(points),
            (SELECT streak FROM runs ORDER BY n DESC LIMIT 1), MAX(streak),
            CASE WHEN COUNT(*) = ? THEN ? END
     FROM runs
     WHERE EXISTS (
       SELECT 1 FROM daily_games WHERE game_date = ?
         AND json_extract(question_ids_json, ?) = ?
     )
     HAVING COUNT(*) > 0
     ON CONFLICT(user_id, game_date) DO UPDATE SET
       answered_count = excluded.answered_count,
       correct_count = excluded.correct_count,
       score = excluded.score,
       current_streak = excluded.current_streak,
       best_streak = excluded.best_streak,
       completed_at = COALESCE(daily_scores.completed_at, excluded.completed_at),
       updated_at = datetime('now')
     RETURNING user_id`
  ).bind(
    user.id, serverGameDate, user.id, serverGameDate, questionIds.length,
    new Date().toISOString(), serverGameDate, `$[${order - 1}]`, question.id
  );

  const { writes, answers, progress } = await dailySnapshot(c.env.DB, user.id, serverGameDate, [
    insert,
    c.env.DB.prepare(insertFact+' WHERE changes()=1').bind(...fact(
      'daily:'+serverGameDate+':'+user.id+':'+order,'question_answered','daily',serverGameDate+':'+user.id,
      user.id,tags(c.req.raw),order,isTimeout?null:Number(isCorrect),null,serverGameDate)),
    score,
    c.env.DB.prepare("UPDATE users SET last_active_at = datetime('now') WHERE id = ?").bind(user.id),
  ]);
  const locked = answers.get(order);
  if (!locked) return changedQuestion();
  if (!writes[2].results.length || locked?.question_id !== question.id) return reloadGame();

  return c.json({
    alreadyAnswered: writes[0].meta.changes === 0,
    questionOrder: order,
    selectedIndex: locked.timed_out === 1 ? undefined : locked.selected_index,
    isCorrect: locked.is_correct === 1,
    timedOut: locked.timed_out === 1,
    correctIndex: question.correct_index,
    explanation: question.explanation,
    sourceName: question.source_name,
    explanationEn: question.explanation_en?.trim() || undefined,
    sourceNameEn: question.source_name_en?.trim() || undefined,
    pointsEarned: locked.points,
    progress,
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

  if (typeof body?.questionId !== 'string' || !body.questionId.trim() ||
      (body.details !== undefined && typeof body.details !== 'string')) {
    return c.json({ error: 'פרטי הדיווח אינם תקינים' }, 400);
  }
  if (typeof body.reason !== 'string' || !body.reason.trim()) {
    return c.json({ error: 'יש לציין סיבת דיווח' }, 400);
  }

  const id = crypto.randomUUID();
  const result = await c.env.DB.prepare(
    `INSERT INTO question_reports (id, question_id, user_id, reason, details)
     SELECT ?, id, ?, ?, ? FROM questions WHERE id = ?`
  )
    .bind(
      id,
      user?.id ?? null,
      body.reason.trim().slice(0, 120),
      (body.details ?? '').trim().slice(0, 500) || null,
      body.questionId.trim()
    )
    .run();
  if (!result.meta.changes) return c.json({ error: 'השאלה לא נמצאה במאגר' }, 404);

  return c.json({ ok: true, id }, 201);
});
