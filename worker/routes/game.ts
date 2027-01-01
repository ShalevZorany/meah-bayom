import { tags, fact, insertFact } from '../measurement';
import { Hono } from 'hono';
import type { Env } from '../types';
import { getAuthedUser } from './auth';
import { computeDayStreaks, hashStringHex } from '../../shared/gameLogic';
import { ensureDailyGame, ensureLegacyDailyGame } from '../dailyService';
import {
  buildGuestHintsCookie,
  checkRateLimit,
  clearSessionCookie,
  getClientIp,
  GUEST_HINTS_COOKIE,
  readGuestHintsCookie,
  signGuestHintsCookie,
} from '../security';
import {
  formatEnglishDate,
  formatHebrewDate,
  getIsraelDateString,
  getMsUntilNextIsraelMidnight,
} from '../../shared/israelTime';
import {
  DAILY_QUESTION_COUNT,
  LEGACY_DAILY_QUESTION_COUNT,
  LEGACY_POINTS_PER_CORRECT,
  LEGACY_QUESTIONS_PER_ROUND,
  POINTS_PER_CORRECT, HINT_POINTS, DAILY_HINTS, type Hint,
  QUESTIONS_PER_ROUND,
  type ClientQuestion,
  type Difficulty,
  type VisualType,
} from '../../shared/types';

/**
 * Distinguishes new Daily 20 clients (Web/Android with X-Daily-Format: 20, or iOS >= 2.2.0)
 * from legacy App Store iOS clients (<= 2.1.4) and unrefreshed browser tabs.
 */
export function isDaily20Request(req: Request): boolean {
  if (req.headers.get('X-Daily-Format') === '20') return true;
  const t = tags(req);
  if (t.platform === 'ios' && t.version) {
    const parts = t.version.split('.').map(Number);
    const [maj = 0, min = 0] = parts;
    if (maj > 2 || (maj === 2 && min >= 2)) return true;
  }
  return false;
}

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

function progressFromScore(row?: StoredScore, dayStreak = 0, longestDayStreak = 0) {
  return {
    answeredCount: row?.answered_count ?? 0,
    correctCount: row?.correct_count ?? 0,
    score: row?.score ?? 0,
    currentStreak: row?.current_streak ?? 0,
    bestStreak: row?.best_streak ?? 0,
    dayStreak,
    longestDayStreak,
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
    db.prepare('SELECT game_date FROM played_days WHERE user_id=? AND game_date<=? ORDER BY game_date DESC').bind(userId,gameDate),
    db.prepare('SELECT question_order,hint FROM daily_turns WHERE user_id=? AND game_date=? AND hint IS NOT NULL').bind(userId,gameDate),
  ]);
  const [answers, scores, streak, hints] = results.slice(writes.length);
  const streaks = computeDayStreaks((streak.results as {game_date:string}[]).map(r => String(r.game_date)), gameDate);
  return {
    hints: new Map((hints.results as {question_order:number;hint:Hint}[]).map(r => [Number(r.question_order), r.hint as Hint])),
    writes: results.slice(0, writes.length),
    answers: new Map((answers.results as StoredAnswer[]).map((row) => [row.question_order, row])),
    progress: {
      ...progressFromScore(scores.results[0] as StoredScore | undefined, streaks.currentDayStreak, streaks.longestDayStreak),
      playedDates: (streak.results as {game_date:string}[]).slice(0,7).map(r => String(r.game_date)),
    },
  };
}

async function legacyDailySnapshot(db: D1Database, userId: string, gameDate: string, writes: D1PreparedStatement[] = []) {
  const results = await db.batch([
    ...writes,
    db.prepare(
      `SELECT question_order, question_id, selected_index, is_correct, points, timed_out
       FROM legacy_user_answers WHERE user_id = ? AND game_date = ?`
    ).bind(userId, gameDate),
    db.prepare(
      `SELECT answered_count, correct_count, score, current_streak, best_streak, completed_at
       FROM legacy_daily_scores WHERE user_id = ? AND game_date = ?`
    ).bind(userId, gameDate),
    db.prepare('SELECT game_date FROM played_days WHERE user_id=? AND game_date<=? ORDER BY game_date DESC').bind(userId, gameDate),
  ]);
  const [answers, scores, streak] = results.slice(writes.length);
  const streaks = computeDayStreaks((streak.results as { game_date: string }[]).map(r => String(r.game_date)), gameDate);
  return {
    writes: results.slice(0, writes.length),
    answers: new Map((answers.results as StoredAnswer[]).map((row) => [row.question_order, row])),
    progress: progressFromScore(scores.results[0] as StoredScore | undefined, streaks.currentDayStreak, streaks.longestDayStreak),
  };
}

gameRoutes.get('/today', async (c) => {
  const now = new Date();
  const gameDate = getIsraelDateString(now);
  const isV2 = isDaily20Request(c.req.raw);
  const questionIds = isV2
    ? await ensureDailyGame(c.env.DB, gameDate)
    : await ensureLegacyDailyGame(c.env.DB, gameDate);
  const expectedCount = isV2 ? DAILY_QUESTION_COUNT : LEGACY_DAILY_QUESTION_COUNT;
  const perRound = isV2 ? QUESTIONS_PER_ROUND : LEGACY_QUESTIONS_PER_ROUND;

  if (questionIds.length !== expectedCount || new Set(questionIds).size !== expectedCount) {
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
  const snapshot = user
    ? (isV2
        ? await dailySnapshot(c.env.DB, user.id, gameDate)
        : await legacyDailySnapshot(c.env.DB, user.id, gameDate))
    : null;
  const hintsMap = snapshot && 'hints' in snapshot
    ? (snapshot.hints as Map<number, Hint>)
    : undefined;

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
    const round = Math.floor(i / perRound) + 1;

    if (existingAns) {
      questions.push({
        order,
        ...(isV2 ? { hint: hintsMap?.get(order) } : {}),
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
        ...(isV2 ? { hint: hintsMap?.get(order) } : {}),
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

gameRoutes.get('/percentile', async (c) => {
  const scoreRaw = Number(c.req.query('score'));
  if (!Number.isInteger(scoreRaw) || scoreRaw < 0 || scoreRaw > 100) {
    return c.json({ error: 'ציון לא תקין' }, 400);
  }
  const date = c.req.query('date') || getIsraelDateString(new Date());
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return c.json({ error: 'תאריך לא תקין' }, 400);
  }
  const user = await getAuthedUser(c.req.raw, c.env.DB);
  const MIN_SAMPLE = 5;
  const row = await c.env.DB.prepare(
    `SELECT COUNT(*) AS total,
            SUM(CASE WHEN score < ? THEN 1 ELSE 0 END) AS lower_count
     FROM daily_scores
     WHERE game_date = ? AND answered_count >= ?
       AND user_id NOT IN (SELECT user_id FROM leaderboard_excluded)
       AND (? IS NULL OR user_id != ?)`
  )
    .bind(scoreRaw, date, DAILY_QUESTION_COUNT, user?.id ?? null, user?.id ?? null)
    .first<{ total: number; lower_count: number | null }>();
  const totalPlayers = Number(row?.total ?? 0);
  if (totalPlayers < MIN_SAMPLE) {
    return c.json({ percentile: null, totalPlayers, minSample: MIN_SAMPLE });
  }
  const lower = Number(row?.lower_count ?? 0);
  const beatenPercent = Math.round((lower / totalPlayers) * 100);
  return c.json({
    percentile: { beatenPercent, totalPlayers },
    totalPlayers,
    minSample: MIN_SAMPLE,
  });
});

gameRoutes.post('/claim-guest', async (c) => {
  const user = await getAuthedUser(c.req.raw, c.env.DB);
  if (!user) return c.json({ error: 'נדרשת יצירת פרופיל' }, 401);
  const body = await c.req.json().catch(() => null);
  const day = getIsraelDateString();
  if (body?.gameDate !== day || !Array.isArray(body?.answers) || body.answers.length === 0 || body.answers.length > DAILY_QUESTION_COUNT) {
    return c.json({ error: 'נתוני משחק לא תקינים' }, 400);
  }
  const existingCount = await c.env.DB.prepare(
    'SELECT COUNT(*) AS n FROM user_answers WHERE user_id = ? AND game_date = ?'
  ).bind(user.id, day).first<{ n: number }>();
  if (Number(existingCount?.n ?? 0) > 0) {
    const snap = await dailySnapshot(c.env.DB, user.id, day);
    return c.json({ ok: true, alreadySaved: true, progress: snap.progress });
  }
  const ids = await ensureDailyGame(c.env.DB, day);
  if (ids.length !== DAILY_QUESTION_COUNT) return c.json({ error: 'משחק היום לא זמין' }, 503);

  const placeholders = ids.map(() => '?').join(',');
  const qRows = await c.env.DB.prepare(`SELECT id, correct_index FROM questions WHERE id IN (${placeholders})`)
    .bind(...ids).all<{ id: string; correct_index: number }>();
  const qMap = new Map(qRows.results.map((r) => [r.id, r.correct_index]));

  const sorted = [...body.answers]
    .filter((a: any) => Number.isInteger(a?.questionOrder) && a.questionOrder >= 1 && a.questionOrder <= DAILY_QUESTION_COUNT)
    .sort((a: any, b: any) => a.questionOrder - b.questionOrder);

  const stmts: D1PreparedStatement[] = [];
  let correctCount = 0;
  let scoreSum = 0;
  let curStreak = 0;
  let bestStreak = 0;
  let hintsUsed = 0;
  let answeredCount = 0;
  const nowMs = Date.now();
  const seenOrders = new Set<number>();

  const cookieHints = await readGuestHintsCookie(c.req.raw, c.env, day);
  for (const a of sorted) {
    const order = Number(a.questionOrder);
    if (seenOrders.has(order)) continue;
    seenOrders.add(order);
    const qid = ids[order - 1];
    if (!qid || (a.questionId && a.questionId !== qid)) continue;
    const correctIndex = qMap.get(qid);
    if (correctIndex === undefined) continue;
    const requestedHint = a.hint === 'half' || cookieHints[order] !== undefined;
    const hint: Hint | null = requestedHint && hintsUsed < DAILY_HINTS ? 'half' : null;
    if (hint) hintsUsed++;
    const timedOut = a.timedOut === true;
    const selectedIndex = timedOut ? (correctIndex + 1) % 4 : (Number.isInteger(a.selectedIndex) && a.selectedIndex >= 0 && a.selectedIndex <= 3 ? a.selectedIndex : -1);
    if (selectedIndex < 0) continue;
    const isCorrect = !timedOut && selectedIndex === correctIndex;
    const pts = isCorrect ? (hint ? HINT_POINTS : POINTS_PER_CORRECT) : 0;
    answeredCount++;
    if (isCorrect) {
      correctCount++;
      curStreak++;
      if (curStreak > bestStreak) bestStreak = curStreak;
    } else {
      curStreak = 0;
    }
    scoreSum += pts;
    stmts.push(
      c.env.DB.prepare('INSERT OR IGNORE INTO daily_turns (user_id, game_date, question_order, deadline, hint, other) VALUES (?, ?, ?, ?, ?, NULL)')
        .bind(user.id, day, order, nowMs, hint),
      c.env.DB.prepare(
        `INSERT OR IGNORE INTO user_answers (user_id, game_date, question_order, question_id, selected_index, is_correct, points, timed_out)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(user.id, day, order, qid, selectedIndex, isCorrect ? 1 : 0, pts, timedOut ? 1 : 0)
    );
  }
  if (answeredCount === 0) return c.json({ error: 'לא נמצאו תשובות תקינות לשמירה' }, 400);
  stmts.push(
    c.env.DB.prepare(
      `INSERT INTO daily_scores (user_id, game_date, answered_count, correct_count, score, current_streak, best_streak, completed_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id, game_date) DO UPDATE SET
         answered_count = excluded.answered_count,
         correct_count = excluded.correct_count,
         score = excluded.score,
         current_streak = excluded.current_streak,
         best_streak = excluded.best_streak,
         completed_at = COALESCE(daily_scores.completed_at, excluded.completed_at),
         updated_at = datetime('now')`
    ).bind(user.id, day, answeredCount, correctCount, scoreSum, curStreak, bestStreak, answeredCount === DAILY_QUESTION_COUNT ? new Date().toISOString() : null)
  );
  const snap = await dailySnapshot(c.env.DB, user.id, day, stmts);
  c.header('Set-Cookie', clearSessionCookie(c.req.raw, GUEST_HINTS_COOKIE));
  return c.json({ ok: true, saved: answeredCount, score: scoreSum, progress: snap.progress });
});

gameRoutes.post('/guest-hint', async (c) => {
  const ip = getClientIp(c.req.raw);
  const rl = await checkRateLimit(c.env.DB, `ghint:${ip}`, 30, 60);
  if (!rl.allowed) return c.json({ error: 'יותר מדי בקשות. נסו שוב בעוד מספר שניות.' }, 429);
  const body = await c.req.json().catch(() => null);
  const day = getIsraelDateString();
  const order = body?.questionOrder;
  if (body?.gameDate !== day || !Number.isInteger(order) || order < 1 || order > DAILY_QUESTION_COUNT) {
    return c.json({ error: 'לוח המשחק השתנה. יש לטעון אותו מחדש.' }, 409);
  }
  const ids = await ensureDailyGame(c.env.DB, day);
  if (ids[order - 1] !== body?.questionId) {
    return c.json({ error: 'לוח המשחק השתנה. יש לטעון אותו מחדש.' }, 409);
  }
  const q = await c.env.DB.prepare('SELECT correct_index FROM questions WHERE id = ?')
    .bind(body.questionId).first<{ correct_index: number }>();
  if (!q) return c.json({ error: 'השאלה לא נמצאה' }, 404);

  const hints = await readGuestHintsCookie(c.req.raw, c.env, day);
  if (hints[order] !== undefined && hints[order] !== q.correct_index) {
    return c.json({
      visible: [q.correct_index, hints[order]].sort((a, b) => a - b),
      hintsLeft: Math.max(0, DAILY_HINTS - Object.keys(hints).length),
      applied: false,
    });
  }
  if (Object.keys(hints).length >= DAILY_HINTS) {
    return c.json({ error: 'נוצלו כל רמזי ה-50:50 להיום.', code: 'NO_HINTS_LEFT' }, 409);
  }

  const other = (q.correct_index + 1 + Math.floor(Math.random() * 3)) % 4;
  hints[order] = other;
  const signed = await signGuestHintsCookie(c.env, day, hints);
  c.header('Set-Cookie', buildGuestHintsCookie(c.req.raw, signed));
  return c.json({
    visible: [q.correct_index, other].sort((a, b) => a - b),
    hintsLeft: Math.max(0, DAILY_HINTS - Object.keys(hints).length),
    applied: true,
  });
});

gameRoutes.post('/guest-check', async (c) => {
  const ip = getClientIp(c.req.raw);
  const rl = await checkRateLimit(c.env.DB, `gchk:${ip}`, 80, 60);
  if (!rl.allowed) return c.json({ error: 'קצב התשובות מהיר מדי. המתן מספר שניות.' }, 429);
  const body = await c.req.json().catch(() => null);
  const day = getIsraelDateString();
  const order = body?.questionOrder;
  const isTimeout = body?.timedOut === true;
  const selectedIndex = body?.selectedIndex ?? -1;
  const cookieHints = await readGuestHintsCookie(c.req.raw, c.env, day);
  const usedHint = body?.hint === 'half' || (Number.isInteger(order) && cookieHints[order] !== undefined);
  if (body?.gameDate !== day || !Number.isInteger(order) || order < 1 || order > DAILY_QUESTION_COUNT) {
    return c.json({ error: 'לוח המשחק השתנה. יש לטעון אותו מחדש.', code: 'DATE_CHANGED' }, 409);
  }
  if (!isTimeout && (!Number.isInteger(selectedIndex) || selectedIndex < 0 || selectedIndex > 3)) {
    return c.json({ error: 'בחירת תשובה לא תקינה' }, 400);
  }
  const ids = await ensureDailyGame(c.env.DB, day);
  const questionId = ids[order - 1];
  if (!questionId || (body?.questionId !== undefined && body.questionId !== questionId)) {
    return c.json({ error: 'לוח המשחק השתנה. יש לטעון אותו מחדש.', code: 'DATE_CHANGED' }, 409);
  }
  const question = await c.env.DB.prepare(
    `SELECT id, prompt, options_json, correct_index, explanation, source_name, explanation_en, source_name_en
     FROM questions WHERE id = ?`
  ).bind(questionId).first<{
    id: string;
    prompt: string;
    options_json: string;
    correct_index: number;
    explanation: string;
    source_name: string;
    explanation_en: string | null;
    source_name_en: string | null;
  }>();
  if (!question) return c.json({ error: 'השאלה לא נמצאה' }, 404);
  const isCorrect = !isTimeout && selectedIndex === question.correct_index;
  const pointsEarned = isCorrect ? (usedHint ? HINT_POINTS : POINTS_PER_CORRECT) : 0;
  return c.json({
    questionOrder: order,
    selectedIndex: isTimeout ? undefined : selectedIndex,
    isCorrect,
    timedOut: isTimeout,
    correctIndex: question.correct_index,
    explanation: question.explanation,
    sourceName: question.source_name,
    explanationEn: question.explanation_en?.trim() || undefined,
    sourceNameEn: question.source_name_en?.trim() || undefined,
    hint: usedHint ? 'half' : undefined,
    pointsEarned,
  });
});

interface Turn { deadline: number; hint: Hint | null; other: number | null }

gameRoutes.post('/turn', async c => {
  const user = await getAuthedUser(c.req.raw, c.env.DB);
  if (!user) return c.json({error:'נדרשת כניסה'},401);
  const body = await c.req.json().catch(() => null);
  const day = getIsraelDateString();
  const order = body?.questionOrder;
  const hint = body?.hint;
  const conflict = () => c.json({error:'לוח המשחק השתנה. יש לטעון אותו מחדש.'},409);
  if (body?.gameDate !== day || !Number.isInteger(order) || order < 1 || order > DAILY_QUESTION_COUNT ||
      (hint !== undefined && hint !== 'half')) return conflict();
  const ids = await ensureDailyGame(c.env.DB, day);
  if (ids[order - 1] !== body.questionId) return conflict();
  const db = c.env.DB;
  const q = await db.prepare('SELECT correct_index FROM questions WHERE id=?').bind(body.questionId).first<{correct_index:number}>();
  if (!q) return conflict();
  const other = (q.correct_index + 1 + Math.floor(Math.random()*3)) % 4;
  const key = [user.id, day, order];
  const game = day+':'+user.id;
  const now = Date.now();
  const duration = 86_400_000;
  const event = (name:string) => db.prepare(insertFact+' WHERE changes()=1 AND ?=1')
    .bind(...fact(name+':'+game+':'+order,name,'daily',game,user.id,tags(c.req.raw),order,null,null,day), Number(tags(c.req.raw).consent && !user.measurementExcluded));
  // The batch serializes concurrent tabs. No 30s expiry in daily play; only 2x 50:50 hints allowed.
  const results = await db.batch([
    db.prepare(`INSERT OR IGNORE INTO daily_turns(user_id,game_date,question_order,deadline)
      SELECT ?,?,?,? WHERE (SELECT COUNT(*) FROM user_answers WHERE user_id=? AND game_date=?)=?`)
      .bind(...key,now+duration,user.id,day,order-1),
    ...(order === 1 ? [event('game_start')] : []),
    ...(hint ? [
      db.prepare(`UPDATE daily_turns SET hint=?,other=?
        WHERE user_id=? AND game_date=? AND question_order=? AND hint IS NULL
        AND NOT EXISTS(SELECT 1 FROM user_answers WHERE user_id=? AND game_date=? AND question_order=?)
        AND (SELECT COUNT(*) FROM daily_turns WHERE user_id=? AND game_date=? AND hint IS NOT NULL)<?`)
        .bind('half',other,...key,...key,user.id,day,DAILY_HINTS),
      event('hint_half')
    ] : []),
    db.prepare(`SELECT deadline,hint,other,
      (SELECT COUNT(*) FROM daily_turns WHERE user_id=? AND game_date=? AND hint IS NOT NULL) used
      FROM daily_turns WHERE user_id=? AND game_date=? AND question_order=?
      AND NOT EXISTS(SELECT 1 FROM user_answers WHERE user_id=? AND game_date=? AND question_order=?)`)
      .bind(user.id,day,...key,...key)
  ]);
  const row = results.at(-1)?.results[0] as unknown as Turn & {used:number};
  if (!row) return conflict();
  return c.json({
    started: order===1 && results[0].meta.changes===1,
    applied: !!hint && results.at(-3)?.meta.changes===1,
    remainingMs: duration, hintsLeft: Math.max(0, DAILY_HINTS-row.used), hint:row.hint,
    visible: row.hint==='half' ? [q.correct_index,row.other!].sort((a,b)=>a-b) : undefined
  });
});

gameRoutes.post('/answer', async (c) => {
  if (!isDaily20Request(c.req.raw)) {
    return handleLegacyAnswer(c);
  }
  const received = Date.now();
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
  let isTimeout = body?.timedOut === true;
  const selectedIndex = body?.selectedIndex ?? -1;

  if (typeof order !== 'number' || !Number.isInteger(order) || order < 1 || order > DAILY_QUESTION_COUNT) {
    return c.json({ error: 'מספר שאלה אינו תקין' }, 400);
  }
  if (!isTimeout && (!Number.isInteger(selectedIndex) || selectedIndex < 0 || selectedIndex > 3)) {
    return c.json({ error: 'בחירת תשובה אינה תקינה' }, 400);
  }

  // Always derive authoritative date from server Israel clock
  const serverGameDate = getIsraelDateString(new Date(received));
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

  const required = order - 1;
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
    return c.json({ error: 'יש להשלים תחילה את השאלות הקודמות.', code: 'ROUND_LOCKED' }, 409);
  }

  const changedQuestion = () => c.json({
    error: 'השאלה עודכנה בזמן המשחק. התשובה לא נרשמה. אפשר לחזור לשאלה המעודכנת מהלוח.',
    code: 'QUESTION_CHANGED',
  }, 409);
  if (body.version !== undefined && body.version !== questionVersion(question)) return changedQuestion();

  const turn = await c.env.DB.prepare('SELECT deadline,hint,other FROM daily_turns WHERE user_id=? AND game_date=? AND question_order=?')
    .bind(user.id,serverGameDate,order).first<Turn>();
  if (!turn) return changedQuestion();
  if (!isTimeout && turn.hint === 'half' && selectedIndex !== question.correct_index && selectedIndex !== turn.other) return changedQuestion();
  const effectiveSelectedIndex = isTimeout ? (question.correct_index + 1) % 4 : selectedIndex;
  const isCorrect = !isTimeout && effectiveSelectedIndex === question.correct_index;
  const points = isCorrect ? (turn.hint ? HINT_POINTS : POINTS_PER_CORRECT) : 0;

  const insert = c.env.DB.prepare(
    `INSERT OR IGNORE INTO user_answers
     (user_id, game_date, question_order, question_id, selected_index, is_correct, points, timed_out)
     SELECT ?, ?, ?, ?, ?, ?, ?, ?
     FROM daily_games WHERE game_date = ?
       AND json_extract(question_ids_json, ?) = ?
       AND EXISTS (SELECT 1 FROM daily_turns WHERE user_id=? AND game_date=? AND question_order=? AND hint IS ?)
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
      user.id,serverGameDate,order,turn.hint,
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
    c.env.DB.prepare(insertFact+' WHERE changes()=1 AND ?=1').bind(...fact(
      'daily20:'+serverGameDate+':'+user.id+':'+order,'question_answered','daily',serverGameDate+':'+user.id,
      user.id,tags(c.req.raw),order,isTimeout?null:Number(isCorrect),null,serverGameDate), Number(tags(c.req.raw).consent && !user.measurementExcluded)),
    score,
    ...(order === DAILY_QUESTION_COUNT ? [c.env.DB.prepare(insertFact + ' WHERE EXISTS (SELECT 1 FROM daily_scores WHERE user_id=? AND game_date=? AND completed_at IS NOT NULL) AND ?=1')
      .bind(...fact('done20:'+serverGameDate+':'+user.id,'game_completed','daily',serverGameDate+':'+user.id,user.id,tags(c.req.raw),order,null,null,serverGameDate),user.id,serverGameDate, Number(tags(c.req.raw).consent && !user.measurementExcluded))] : []),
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
    hint: turn.hint ?? undefined,
    pointsEarned: locked.points,
    progress,
  });
});

async function handleLegacyAnswer(c: import('hono').Context<{ Bindings: Env }>) {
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

  if (body?.playerId !== undefined && body.playerId !== user.id) {
    return c.json({ error: 'הפרופיל הפעיל השתנה. יש לטעון את המשחק מחדש.', code: 'PLAYER_CHANGED' }, 409);
  }
  const order = body?.questionOrder;
  const isTimeout = body?.timedOut === true;
  const selectedIndex = body?.selectedIndex ?? -1;

  if (typeof order !== 'number' || !Number.isInteger(order) || order < 1 || order > LEGACY_DAILY_QUESTION_COUNT) {
    return c.json({ error: 'מספר שאלה לא תקין' }, 400);
  }
  if (!isTimeout && (typeof selectedIndex !== 'number' || !Number.isInteger(selectedIndex) || selectedIndex < 0 || selectedIndex > 3)) {
    return c.json({ error: 'בחירת תשובה לא תקינה' }, 400);
  }

  const serverGameDate = getIsraelDateString(new Date());
  const reloadGame = () => c.json(
    {
      error: 'נפתח משחק יומי חדש! הדף יתרענן לשאלות של היום.',
      code: 'DATE_CHANGED',
      currentGameDate: serverGameDate,
    },
    409
  );
  if (body.gameDate && body.gameDate !== serverGameDate) return reloadGame();

  const questionIds = await ensureLegacyDailyGame(c.env.DB, serverGameDate);
  const questionId = questionIds[order - 1];
  if (!questionId) {
    return c.json({ error: 'המשחק היומי לא נמצא' }, 503);
  }
  if (body.questionId !== undefined && body.questionId !== questionId) return reloadGame();

  const required = Math.floor((order - 1) / LEGACY_QUESTIONS_PER_ROUND) * LEGACY_QUESTIONS_PER_ROUND;
  const question = await c.env.DB.prepare(
    `SELECT id, prompt, options_json, correct_index, explanation, source_name, explanation_en, source_name_en,
            (SELECT COUNT(*) FROM legacy_user_answers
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
  const points = isCorrect ? LEGACY_POINTS_PER_CORRECT : 0;

  const insert = c.env.DB.prepare(
    `INSERT OR IGNORE INTO legacy_user_answers
     (user_id, game_date, question_order, question_id, selected_index, is_correct, points, timed_out)
     SELECT ?, ?, ?, ?, ?, ?, ?, ?
     FROM legacy_daily_games WHERE game_date = ?
       AND json_extract(question_ids_json, ?) = ?
       AND EXISTS (SELECT 1 FROM questions
                   WHERE id = ? AND prompt = ? AND options_json = ? AND correct_index = ?)`
  ).bind(
    user.id, serverGameDate, order, question.id, effectiveSelectedIndex,
    isCorrect ? 1 : 0, points, isTimeout ? 1 : 0, serverGameDate,
    `$[${order - 1}]`, question.id, question.id, question.prompt,
    question.options_json, question.correct_index
  );

  const score = c.env.DB.prepare(
    `WITH attempts AS (
       SELECT ROW_NUMBER() OVER (ORDER BY answered_at, rowid) AS n, is_correct, points
       FROM legacy_user_answers WHERE user_id = ? AND game_date = ?
     ), runs AS (
       SELECT *, n - MAX(CASE WHEN is_correct = 0 THEN n ELSE 0 END) OVER (ORDER BY n) AS streak
       FROM attempts
     )
     INSERT INTO legacy_daily_scores
       (user_id, game_date, answered_count, correct_count, score, current_streak, best_streak, completed_at)
     SELECT ?, ?, COUNT(*), SUM(is_correct), SUM(points),
            (SELECT streak FROM runs ORDER BY n DESC LIMIT 1), MAX(streak),
            CASE WHEN COUNT(*) = ? THEN ? END
     FROM runs
     WHERE EXISTS (
       SELECT 1 FROM legacy_daily_games WHERE game_date = ?
         AND json_extract(question_ids_json, ?) = ?
     )
     HAVING COUNT(*) > 0
     ON CONFLICT(user_id, game_date) DO UPDATE SET
       answered_count = excluded.answered_count,
       correct_count = excluded.correct_count,
       score = excluded.score,
       current_streak = excluded.current_streak,
       best_streak = excluded.best_streak,
       completed_at = COALESCE(legacy_daily_scores.completed_at, excluded.completed_at),
       updated_at = datetime('now')
     RETURNING user_id`
  ).bind(
    user.id, serverGameDate, user.id, serverGameDate, questionIds.length,
    new Date().toISOString(), serverGameDate, `$[${order - 1}]`, question.id
  );

  const { writes, answers, progress } = await legacyDailySnapshot(c.env.DB, user.id, serverGameDate, [
    insert,
    c.env.DB.prepare(insertFact + ' WHERE changes()=1 AND ?=1').bind(...fact(
      'daily:' + serverGameDate + ':' + user.id + ':' + order, 'question_answered', 'daily', serverGameDate + ':' + user.id,
      user.id, tags(c.req.raw), order, isTimeout ? null : Number(isCorrect), null, serverGameDate), Number(tags(c.req.raw).consent && !user.measurementExcluded)),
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
}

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
