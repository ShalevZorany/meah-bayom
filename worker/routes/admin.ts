import { Hono } from 'hono';
import type { Env } from '../types';
import {
  ADMIN_SESSION_COOKIE,
  buildSessionCookie,
  checkRateLimit,
  clearSessionCookie,
  generateRandomToken,
  getAdminSessionTtl,
  getClientIp,
  getCookieValue,
  sha256Hex,
  timingSafeEqualStrings,
} from '../security';
import { computeContentHash, textSimilarity } from '../../shared/gameLogic';
import { ensureDailyGame } from '../dailyService';
import { getIsraelDateString, shiftDateString } from '../../shared/israelTime';
import { CATEGORIES, CATEGORY_MAP, type Difficulty, type VerificationStatus } from '../../shared/types';

export const adminRoutes = new Hono<{ Bindings: Env }>();

async function isAdminAuthed(request: Request, db: D1Database): Promise<boolean> {
  const token = getCookieValue(request, ADMIN_SESSION_COOKIE);
  if (!token) return false;
  const tokenHash = await sha256Hex(token);
  const row = await db
    .prepare("SELECT token_hash FROM admin_sessions WHERE token_hash = ? AND expires_at > datetime('now')")
    .bind(tokenHash)
    .first();
  return Boolean(row);
}

adminRoutes.get('/session', async (c) => {
  const authenticated = await isAdminAuthed(c.req.raw, c.env.DB);
  return c.json({
    authenticated,
    configured: Boolean(c.env.ADMIN_PASSWORD && c.env.ADMIN_PASSWORD.length >= 8),
  });
});

adminRoutes.post('/login', async (c) => {
  const ip = getClientIp(c.req.raw);
  const rl = await checkRateLimit(c.env.DB, `adm:${ip}`, 8, 600);
  if (!rl.allowed) {
    return c.json({ error: 'יותר מדי ניסיונות התחברות. נסה שוב בעוד 10 דקות.' }, 429);
  }

  const configuredPassword = c.env.ADMIN_PASSWORD;
  if (!configuredPassword || configuredPassword.length < 8) {
    return c.json({ error: 'סיסמת המנהל לא הוגדרה בסביבת השרת (ADMIN_PASSWORD)' }, 503);
  }

  let body: { password?: string };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: 'בקשה לא תקינה' }, 400);
  }

  if (typeof body.password !== 'string' || !(await timingSafeEqualStrings(body.password, configuredPassword))) {
    return c.json({ error: 'סיסמת המנהל שגויה' }, 401);
  }

  const token = generateRandomToken(32);
  const tokenHash = await sha256Hex(token);
  const ttl = getAdminSessionTtl();
  const expiresAt = new Date(Date.now() + ttl * 1000).toISOString().replace('T', ' ').slice(0, 19);

  await c.env.DB.prepare('INSERT INTO admin_sessions (token_hash, expires_at) VALUES (?, ?)')
    .bind(tokenHash, expiresAt)
    .run();

  c.header('Set-Cookie', buildSessionCookie(c.req.raw, ADMIN_SESSION_COOKIE, token, ttl));
  return c.json({ ok: true });
});

adminRoutes.post('/logout', async (c) => {
  const token = getCookieValue(c.req.raw, ADMIN_SESSION_COOKIE);
  if (token) {
    const tokenHash = await sha256Hex(token);
    await c.env.DB.prepare('DELETE FROM admin_sessions WHERE token_hash = ?').bind(tokenHash).run();
  }
  c.header('Set-Cookie', clearSessionCookie(c.req.raw, ADMIN_SESSION_COOKIE));
  return c.json({ ok: true });
});

// Require admin session for all subsequent routes
adminRoutes.use('/*', async (c, next) => {
  const path = new URL(c.req.url).pathname;
  if (path.endsWith('/session') || path.endsWith('/login') || path.endsWith('/logout')) {
    return next();
  }
  const ok = await isAdminAuthed(c.req.raw, c.env.DB);
  if (!ok) {
    return c.json({ error: 'נדרשת הרשאת מנהל' }, 401);
  }
  return next();
});

adminRoutes.get('/overview', async (c) => {
  const today = getIsraelDateString(new Date());
  const weekAgo = shiftDateString(today, -7);

  const [
    qStats,
    catBreakdown,
    userCounts,
    todayActivity,
    openReports,
    scheduledGames,
  ] = await Promise.all([
    c.env.DB.prepare(
      `SELECT
         COUNT(*) AS total,
         SUM(CASE WHEN verification_status = 'verified' AND active = 1 THEN 1 ELSE 0 END) AS verified,
         SUM(CASE WHEN verification_status = 'pending' AND active = 1 THEN 1 ELSE 0 END) AS pending,
         SUM(CASE WHEN verification_status = 'flagged' AND active = 1 THEN 1 ELSE 0 END) AS flagged,
         SUM(CASE WHEN active = 0 THEN 1 ELSE 0 END) AS inactive
       FROM questions`
    ).first<{ total: number; verified: number; pending: number; flagged: number; inactive: number }>(),
    c.env.DB.prepare(
      `SELECT category_id,
              COUNT(*) AS total,
              SUM(CASE WHEN verification_status = 'verified' AND active = 1 THEN 1 ELSE 0 END) AS verified,
              SUM(CASE WHEN difficulty = 'easy' AND active = 1 THEN 1 ELSE 0 END) AS easy,
              SUM(CASE WHEN difficulty = 'medium' AND active = 1 THEN 1 ELSE 0 END) AS medium,
              SUM(CASE WHEN difficulty = 'hard' AND active = 1 THEN 1 ELSE 0 END) AS hard
       FROM questions
       GROUP BY category_id`
    ).all<{
      category_id: string;
      total: number;
      verified: number;
      easy: number;
      medium: number;
      hard: number;
    }>(),
    c.env.DB.prepare(
      `SELECT
         COUNT(*) AS total_users,
         SUM(CASE WHEN last_active_at >= datetime('now', '-1 day') THEN 1 ELSE 0 END) AS active_24h,
         SUM(CASE WHEN last_active_at >= datetime('now', '-7 days') THEN 1 ELSE 0 END) AS active_7d
       FROM mb_people`
    ).first<{ total_users: number; active_24h: number; active_7d: number }>(),
    c.env.DB.prepare(
      `SELECT
         COUNT(*) AS players_today,
         SUM(answered_count) AS answers_today,
         AVG(score) AS avg_score_today,
         MAX(score) AS top_score_today
       FROM mb_scores
       WHERE game_date = ?`
    )
      .bind(today)
      .first<{
        players_today: number;
        answers_today: number;
        avg_score_today: number;
        top_score_today: number;
      }>(),
    c.env.DB.prepare("SELECT COUNT(*) AS count FROM question_reports WHERE status = 'open'").first<{
      count: number;
    }>(),
    c.env.DB.prepare('SELECT COUNT(*) AS count FROM daily_games WHERE game_date >= ?')
      .bind(today)
      .first<{ count: number }>(),
  ]);

  const weeklyAnswers = await c.env.DB.prepare(
    'SELECT COUNT(*) AS count FROM mb_answers WHERE game_date >= ?'
  )
    .bind(weekAgo)
    .first<{ count: number }>();

  const verifiedCount = Number(qStats?.verified ?? 0);
  const readyDaysEstimate = Math.floor(verifiedCount / 20);
  const answersToday = Number(todayActivity?.answers_today ?? 0);

  // Estimate Cloudflare Free Tier consumption (Workers: 100k req/day; D1: 5M reads/day, 100k writes/day)
  const estWorkerReqToday = Math.max(50, answersToday * 2 + Number(todayActivity?.players_today ?? 0) * 15);
  const estD1WritesToday = answersToday * 3 + Number(todayActivity?.players_today ?? 0) * 4;
  const estD1ReadsToday = answersToday * 6 + Number(todayActivity?.players_today ?? 0) * 120;

  return c.json({
    gameDate: today,
    questions: {
      total: Number(qStats?.total ?? 0),
      verified: verifiedCount,
      pending: Number(qStats?.pending ?? 0),
      flagged: Number(qStats?.flagged ?? 0),
      inactive: Number(qStats?.inactive ?? 0),
      readyDaysEstimate,
    },
    categories: CATEGORIES.map((cat) => {
      const row = catBreakdown.results.find((r) => r.category_id === cat.id);
      return {
        ...cat,
        total: Number(row?.total ?? 0),
        verified: Number(row?.verified ?? 0),
        easy: Number(row?.easy ?? 0),
        medium: Number(row?.medium ?? 0),
        hard: Number(row?.hard ?? 0),
      };
    }),
    users: {
      total: Number(userCounts?.total_users ?? 0),
      active24h: Number(userCounts?.active_24h ?? 0),
      active7d: Number(userCounts?.active_7d ?? 0),
    },
    today: {
      players: Number(todayActivity?.players_today ?? 0),
      answers: answersToday,
      avgScore: Math.round(Number(todayActivity?.avg_score_today ?? 0)),
      topScore: Number(todayActivity?.top_score_today ?? 0),
    },
    weeklyAnswers: Number(weeklyAnswers?.count ?? 0),
    openReports: Number(openReports?.count ?? 0),
    scheduledGames: Number(scheduledGames?.count ?? 0),
    cloudflareFreeTier: {
      workersRequestsTodayEst: estWorkerReqToday,
      workersRequestsDailyLimit: 100000,
      d1ReadsTodayEst: estD1ReadsToday,
      d1ReadsDailyLimit: 5000000,
      d1WritesTodayEst: estD1WritesToday,
      d1WritesDailyLimit: 100000,
    },
  });
});

adminRoutes.get('/questions', async (c) => {
  const category = c.req.query('category') || '';
  const difficulty = c.req.query('difficulty') || '';
  const status = c.req.query('status') || '';
  const q = (c.req.query('q') || '').trim();
  const limit = Math.min(100, Math.max(10, Number(c.req.query('limit') || 30)));
  const offset = Math.max(0, Number(c.req.query('offset') || 0));

  const where: string[] = [];
  const binds: unknown[] = [];

  if (category && CATEGORY_MAP[category]) {
    where.push('category_id = ?');
    binds.push(category);
  }
  if (difficulty && ['easy', 'medium', 'hard'].includes(difficulty)) {
    where.push('difficulty = ?');
    binds.push(difficulty);
  }
  if (status && ['verified', 'pending', 'flagged', 'unverified'].includes(status)) {
    where.push('verification_status = ?');
    binds.push(status);
  }
  if (q) {
    where.push('(id = ? OR instr(lower(prompt),lower(?)) OR instr(lower(explanation),lower(?)) OR instr(lower(source_name),lower(?)))');
    binds.push(q, q, q, q);
  }

  const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';

  const [countRow, listRes] = await Promise.all([
    c.env.DB.prepare(`SELECT COUNT(*) AS total FROM questions ${whereSql}`)
      .bind(...binds)
      .first<{ total: number }>(),
    c.env.DB.prepare(
      `SELECT * FROM questions ${whereSql} ORDER BY updated_at DESC, id DESC LIMIT ? OFFSET ?`
    )
      .bind(...binds, limit, offset)
      .all<{
        id: string;
        category_id: string;
        difficulty: Difficulty;
        prompt: string;
        options_json: string;
        correct_index: number;
        explanation: string;
        source_name: string;
        source_url: string | null;
        visual_type: string | null;
        visual_payload: string | null;
        verification_status: VerificationStatus;
        verified_by: string | null;
        verified_at: string | null;
        active: number;
        created_at: string;
        updated_at: string;
      }>(),
  ]);

  // Count published daily sets separately from saved responses. Imported guest
  // turns have a synthetic deadline at claim time, so omit the final second
  // (SQLite timestamps are only precise to a second) and timeouts from timing.
  const usage = await c.env.DB.prepare(`
    WITH page AS (SELECT value AS id FROM json_each(?)),
    sets AS (SELECT j.value id, count(*) appearances FROM daily_games g, json_each(g.question_ids_json) j
      WHERE g.game_date <= ? GROUP BY j.value),
    responses AS (SELECT a.question_id id,a.is_correct,t.hint,
      CASE WHEN a.timed_out=0 AND t.deadline-unixepoch(a.answered_at)*1000 > 1000
        THEN max(0, (CASE WHEN t.hint='time' THEN 60 ELSE 30 END) + unixepoch(a.answered_at) - t.deadline/1000.0 + 0.5) END elapsed
      FROM user_answers a LEFT JOIN daily_turns t USING(user_id,game_date,question_order)
      WHERE a.question_id IN (SELECT id FROM page)),
    totals AS (SELECT id,count(*) samples,round(avg(is_correct)*100,1) accuracy,
      count(hint) hints,count(elapsed) timed,round(avg(elapsed),1) seconds FROM responses GROUP BY id),
    flags AS (SELECT question_id id,count(*) reports FROM question_reports GROUP BY question_id)
    SELECT page.id,coalesce(appearances,0) appearances,coalesce(samples,0) samples,accuracy,
      coalesce(hints,0) hints,coalesce(timed,0) timed,seconds,coalesce(reports,0) reports
    FROM page LEFT JOIN sets USING(id) LEFT JOIN totals USING(id) LEFT JOIN flags USING(id)
  `).bind(JSON.stringify(listRes.results.map(q=>q.id)),getIsraelDateString()).all<{id:string}>();
  const byId = new Map(usage.results.map(row=>[row.id,row]));
  return c.json({
    total: Number(countRow?.total ?? 0),
    items: listRes.results.map((r) => ({
      usage: byId.get(r.id),
      id: r.id,
      categoryId: r.category_id,
      difficulty: r.difficulty,
      prompt: r.prompt,
      options: JSON.parse(r.options_json),
      correctIndex: r.correct_index,
      explanation: r.explanation,
      sourceName: r.source_name,
      sourceUrl: r.source_url,
      visualType: r.visual_type,
      visualPayload: r.visual_payload,
      verificationStatus: r.verification_status,
      verifiedBy: r.verified_by,
      verifiedAt: r.verified_at,
      active: r.active === 1,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    })),
  });
});

adminRoutes.post('/questions', async (c) => {
  let body: {
    categoryId?: string;
    difficulty?: Difficulty;
    prompt?: string;
    options?: string[];
    correctIndex?: number;
    explanation?: string;
    sourceName?: string;
    sourceUrl?: string | null;
    verificationStatus?: VerificationStatus;
  };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: 'בקשה לא תקינה' }, 400);
  }

  if (!body.categoryId || !CATEGORY_MAP[body.categoryId]) {
    return c.json({ error: 'קטגוריה לא תקינה' }, 400);
  }
  if (!body.difficulty || !['easy', 'medium', 'hard'].includes(body.difficulty)) {
    return c.json({ error: 'רמת קושי לא תקינה' }, 400);
  }
  if (!body.prompt || body.prompt.trim().length < 6) {
    return c.json({ error: 'נוסח השאלה קצר מדי' }, 400);
  }
  if (!Array.isArray(body.options) || body.options.length !== 4 || body.options.some((o) => !o?.trim())) {
    return c.json({ error: 'יש להזין 4 אפשרויות בחירה מלאות' }, 400);
  }
  if (typeof body.correctIndex !== 'number' || body.correctIndex < 0 || body.correctIndex > 3) {
    return c.json({ error: 'אינדקס תשובה נכונה לא תקין' }, 400);
  }
  if (!body.explanation?.trim() || !body.sourceName?.trim()) {
    return c.json({ error: 'יש להזין הסבר קצר ומקור עובדתי' }, 400);
  }

  const prompt = body.prompt.trim();
  const contentHash = computeContentHash(prompt);
  const dup = await c.env.DB.prepare('SELECT id FROM questions WHERE content_hash = ?')
    .bind(contentHash)
    .first();
  if (dup) {
    return c.json({ error: 'שאלה זהה כבר קיימת במאגר' }, 409);
  }

  const id = `q_${crypto.randomUUID().slice(0, 12)}`;
  const status: VerificationStatus =
    body.verificationStatus && ['verified', 'pending', 'flagged', 'unverified'].includes(body.verificationStatus)
      ? body.verificationStatus
      : 'pending';

  await c.env.DB.prepare(
    `INSERT INTO questions
     (id, category_id, difficulty, prompt, options_json, correct_index, explanation, source_name, source_url, verification_status, verified_by, verified_at, content_hash)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(
      id,
      body.categoryId,
      body.difficulty,
      prompt,
      JSON.stringify(body.options.map((o) => o.trim())),
      body.correctIndex,
      body.explanation.trim(),
      body.sourceName.trim(),
      body.sourceUrl?.trim() || null,
      status,
      status === 'verified' ? 'admin' : null,
      status === 'verified' ? new Date().toISOString() : null,
      contentHash
    )
    .run();

  return c.json({ ok: true, id }, 201);
});

adminRoutes.put('/questions/:id', async (c) => {
  const id = c.req.param('id');
  let body: Partial<{
    categoryId: string;
    difficulty: Difficulty;
    prompt: string;
    options: string[];
    correctIndex: number;
    explanation: string;
    sourceName: string;
    sourceUrl: string | null;
    verificationStatus: VerificationStatus;
    active: boolean;
  }>;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: 'בקשה לא תקינה' }, 400);
  }

  const existing = await c.env.DB.prepare('SELECT * FROM questions WHERE id = ?')
    .bind(id)
    .first<{
      category_id: string;
      difficulty: Difficulty;
      prompt: string;
      options_json: string;
      correct_index: number;
      explanation: string;
      source_name: string;
      source_url: string | null;
      verification_status: VerificationStatus;
      active: number;
      content_hash: string;
    }>();

  if (!existing) return c.json({ error: 'השאלה לא נמצאה' }, 404);

  const nextPrompt = body.prompt?.trim() || existing.prompt;
  const nextHash = computeContentHash(nextPrompt);
  const nextStatus = body.verificationStatus || existing.verification_status;

  await c.env.DB.prepare(
    `UPDATE questions
     SET category_id = ?, difficulty = ?, prompt = ?, options_json = ?, correct_index = ?,
         explanation = ?, source_name = ?, source_url = ?, verification_status = ?,
         verified_by = CASE WHEN ? = 'verified' THEN COALESCE(verified_by, 'admin') ELSE verified_by END,
         verified_at = CASE WHEN ? = 'verified' THEN COALESCE(verified_at, datetime('now')) ELSE verified_at END,
         active = ?, content_hash = ?, updated_at = datetime('now')
     WHERE id = ?`
  )
    .bind(
      body.categoryId && CATEGORY_MAP[body.categoryId] ? body.categoryId : existing.category_id,
      body.difficulty && ['easy', 'medium', 'hard'].includes(body.difficulty)
        ? body.difficulty
        : existing.difficulty,
      nextPrompt,
      Array.isArray(body.options) && body.options.length === 4
        ? JSON.stringify(body.options.map((o) => o.trim()))
        : existing.options_json,
      typeof body.correctIndex === 'number' && body.correctIndex >= 0 && body.correctIndex <= 3
        ? body.correctIndex
        : existing.correct_index,
      body.explanation?.trim() || existing.explanation,
      body.sourceName?.trim() || existing.source_name,
      body.sourceUrl !== undefined ? body.sourceUrl?.trim() || null : existing.source_url,
      nextStatus,
      nextStatus,
      nextStatus,
      body.active !== undefined ? (body.active ? 1 : 0) : existing.active,
      nextHash,
      id
    )
    .run();

  return c.json({ ok: true });
});

adminRoutes.delete('/questions/:id', async (c) => {
  const id = c.req.param('id');
  await c.env.DB.prepare('DELETE FROM questions WHERE id = ?').bind(id).run();
  return c.json({ ok: true });
});

adminRoutes.get('/duplicates', async (c) => {
  const rows = await c.env.DB.prepare(
    'SELECT id, category_id, prompt FROM questions WHERE active = 1 ORDER BY category_id LIMIT 1500'
  ).all<{ id: string; category_id: string; prompt: string }>();

  const pairs: Array<{ aId: string; aPrompt: string; bId: string; bPrompt: string; similarity: number }> = [];
  const byCat = new Map<string, typeof rows.results>();
  for (const r of rows.results) {
    const arr = byCat.get(r.category_id) ?? [];
    arr.push(r);
    byCat.set(r.category_id, arr);
  }

  for (const list of byCat.values()) {
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const sim = textSimilarity(list[i].prompt, list[j].prompt);
        if (sim >= 0.72) {
          pairs.push({
            aId: list[i].id,
            aPrompt: list[i].prompt,
            bId: list[j].id,
            bPrompt: list[j].prompt,
            similarity: Math.round(sim * 100),
          });
          if (pairs.length >= 50) break;
        }
      }
      if (pairs.length >= 50) break;
    }
  }

  return c.json({ pairs });
});

adminRoutes.post('/import', async (c) => {
  let body: {
    items?: Array<{
      id?: string;
      categoryId: string;
      difficulty: Difficulty;
      prompt: string;
      options: string[];
      correctIndex: number;
      explanation: string;
      sourceName: string;
      sourceUrl?: string | null;
      verificationStatus?: VerificationStatus;
    }>;
  };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: 'קובץ JSON לא תקין' }, 400);
  }

  if (!Array.isArray(body.items) || body.items.length === 0) {
    return c.json({ error: 'לא התקבלו שאלות לייבוא' }, 400);
  }

  let inserted = 0;
  let skipped = 0;
  const statements: D1PreparedStatement[] = [];

  for (const item of body.items.slice(0, 500)) {
    if (
      !item.categoryId ||
      !CATEGORY_MAP[item.categoryId] ||
      !['easy', 'medium', 'hard'].includes(item.difficulty) ||
      !item.prompt?.trim() ||
      !Array.isArray(item.options) ||
      item.options.length !== 4 ||
      typeof item.correctIndex !== 'number' ||
      item.correctIndex < 0 ||
      item.correctIndex > 3 ||
      !item.explanation?.trim() ||
      !item.sourceName?.trim()
    ) {
      skipped++;
      continue;
    }

    const id = item.id || `q_${crypto.randomUUID().slice(0, 12)}`;
    const contentHash = computeContentHash(item.prompt.trim());
    const status: VerificationStatus =
      item.verificationStatus && ['verified', 'pending', 'flagged', 'unverified'].includes(item.verificationStatus)
        ? item.verificationStatus
        : 'pending';

    statements.push(
      c.env.DB.prepare(
        `INSERT OR IGNORE INTO questions
         (id, category_id, difficulty, prompt, options_json, correct_index, explanation, source_name, source_url, verification_status, content_hash)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        id,
        item.categoryId,
        item.difficulty,
        item.prompt.trim(),
        JSON.stringify(item.options.map((o) => String(o).trim())),
        item.correctIndex,
        item.explanation.trim(),
        item.sourceName.trim(),
        item.sourceUrl || null,
        status,
        contentHash
      )
    );
  }

  if (statements.length > 0) {
    const results = await c.env.DB.batch(statements);
    for (const r of results) {
      if ((r.meta?.changes ?? 0) > 0) inserted++;
      else skipped++;
    }
  }

  return c.json({ ok: true, inserted, skipped });
});

adminRoutes.get('/export', async (c) => {
  const format = c.req.query('format') || 'json';
  const rows = await c.env.DB.prepare('SELECT * FROM questions ORDER BY category_id, id').all<{
    id: string;
    category_id: string;
    difficulty: Difficulty;
    prompt: string;
    options_json: string;
    correct_index: number;
    explanation: string;
    source_name: string;
    source_url: string | null;
    verification_status: VerificationStatus;
    active: number;
  }>();

  if (format === 'csv') {
    const esc = (v: string) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const header = [
      'id',
      'categoryId',
      'difficulty',
      'prompt',
      'option1',
      'option2',
      'option3',
      'option4',
      'correctIndex',
      'explanation',
      'sourceName',
      'sourceUrl',
      'verificationStatus',
      'active',
    ].join(',');
    const lines = rows.results.map((r) => {
      const opts = JSON.parse(r.options_json) as string[];
      return [
        r.id,
        r.category_id,
        r.difficulty,
        r.prompt,
        opts[0] ?? '',
        opts[1] ?? '',
        opts[2] ?? '',
        opts[3] ?? '',
        String(r.correct_index),
        r.explanation,
        r.source_name,
        r.source_url ?? '',
        r.verification_status,
        String(r.active),
      ]
        .map(esc)
        .join(',');
    });
    const csv = '\uFEFF' + [header, ...lines].join('\n');
    return new Response(csv, {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': 'attachment; filename="meah-bayom-questions.csv"',
      },
    });
  }

  return new Response(
    JSON.stringify(
      rows.results.map((r) => ({
        id: r.id,
        categoryId: r.category_id,
        difficulty: r.difficulty,
        prompt: r.prompt,
        options: JSON.parse(r.options_json),
        correctIndex: r.correct_index,
        explanation: r.explanation,
        sourceName: r.source_name,
        sourceUrl: r.source_url,
        verificationStatus: r.verification_status,
        active: r.active === 1,
      })),
      null,
      2
    ),
    {
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': 'attachment; filename="meah-bayom-questions.json"',
      },
    }
  );
});

adminRoutes.get('/daily/:date', async (c) => {
  const date = c.req.param('date');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return c.json({ error: 'פורמט תאריך לא תקין (YYYY-MM-DD)' }, 400);
  }
  const ids = await ensureDailyGame(c.env.DB, date);
  if (ids.length === 0) return c.json({ gameDate: date, questions: [] });

  const placeholders = ids.map(() => '?').join(',');
  const qRows = await c.env.DB.prepare(
    `SELECT id, category_id, difficulty, prompt, options_json, correct_index, explanation, source_name, verification_status
     FROM questions WHERE id IN (${placeholders})`
  )
    .bind(...ids)
    .all<{
      id: string;
      category_id: string;
      difficulty: Difficulty;
      prompt: string;
      options_json: string;
      correct_index: number;
      explanation: string;
      source_name: string;
      verification_status: VerificationStatus;
    }>();

  const map = new Map(qRows.results.map((r) => [r.id, r]));
  const ordered = ids
    .map((id, idx) => {
      const r = map.get(id);
      if (!r) return null;
      return {
        order: idx + 1,
        round: Math.floor(idx / 10) + 1,
        id: r.id,
        categoryId: r.category_id,
        difficulty: r.difficulty,
        prompt: r.prompt,
        options: JSON.parse(r.options_json),
        correctIndex: r.correct_index,
        explanation: r.explanation,
        sourceName: r.source_name,
        verificationStatus: r.verification_status,
      };
    })
    .filter(Boolean);

  return c.json({ gameDate: date, questions: ordered });
});

adminRoutes.post('/daily/:date/regenerate', async (c) => {
  const date = c.req.param('date');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return c.json({ error: 'פורמט תאריך לא תקין' }, 400);
  }
  const today = getIsraelDateString(new Date());
  if (date <= today) {
    return c.json({ error: 'לא ניתן להחליף שאלות למשחק שכבר נפתח היום או בעבר' }, 400);
  }
  await c.env.DB.prepare('DELETE FROM daily_games WHERE game_date = ?').bind(date).run();
  const ids = await ensureDailyGame(c.env.DB, date);
  return c.json({ ok: true, gameDate: date, count: ids.length });
});

adminRoutes.get('/reports', async (c) => {
  const rows = await c.env.DB.prepare(
    `SELECT r.id, r.question_id, r.reason, r.details, r.status, r.created_at,
            q.prompt, q.category_id, q.verification_status
     FROM question_reports r
     LEFT JOIN questions q ON q.id = r.question_id
     ORDER BY CASE WHEN r.status = 'open' THEN 0 ELSE 1 END, r.created_at DESC
     LIMIT 100`
  ).all();
  return c.json({ reports: rows.results });
});

adminRoutes.patch('/reports/:id', async (c) => {
  const id = c.req.param('id');
  const body = (await c.req.json().catch(() => ({}))) as { status?: string };
  if (!body.status || !['open', 'resolved', 'dismissed'].includes(body.status)) {
    return c.json({ error: 'סטטוס לא תקין' }, 400);
  }
  await c.env.DB.prepare('UPDATE question_reports SET status = ? WHERE id = ?')
    .bind(body.status, id)
    .run();
  return c.json({ ok: true });
});

adminRoutes.get('/analytics', async (c) => {
  const today = getIsraelDateString(new Date());
  const start14 = shiftDateString(today, -13);

  const [
    summaryRow,
    todayStats,
    dailyTrend,
    todayPlayers,
    categoryAccuracy,
  ] = await Promise.all([
    c.env.DB.prepare(
      `SELECT
         COUNT(*) AS total_users,
         SUM(CASE WHEN firebase_uid IS NOT NULL THEN 1 ELSE 0 END) AS linked_users,
         SUM(CASE WHEN auth_provider = 'apple' THEN 1 ELSE 0 END) AS apple_users,
         SUM(CASE WHEN auth_provider = 'google' THEN 1 ELSE 0 END) AS google_users,
         SUM(CASE WHEN last_active_at >= datetime('now', '-1 day') THEN 1 ELSE 0 END) AS active_24h,
         SUM(CASE WHEN last_active_at >= datetime('now', '-7 days') THEN 1 ELSE 0 END) AS active_7d
       FROM mb_people`
    ).first<{
      total_users: number;
      linked_users: number;
      apple_users: number;
      google_users: number;
      active_24h: number;
      active_7d: number;
    }>(),
    c.env.DB.prepare(
      `SELECT
         COUNT(*) AS players_today,
         SUM(answered_count) AS answers_today,
         SUM(correct_count) AS correct_today,
         SUM(CASE WHEN answered_count >= 20 THEN 1 ELSE 0 END) AS completed_today,
         AVG(score) AS avg_score_today,
         MAX(score) AS top_score_today
       FROM mb_scores
       WHERE game_date = ? AND answered_count > 0`
    )
      .bind(today)
      .first<{
        players_today: number;
        answers_today: number;
        correct_today: number;
        completed_today: number;
        avg_score_today: number;
        top_score_today: number;
      }>(),
    c.env.DB.prepare(
      `SELECT
         game_date,
         COUNT(*) AS players,
         SUM(answered_count) AS total_answers,
         SUM(correct_count) AS total_correct,
         SUM(CASE WHEN answered_count >= 20 THEN 1 ELSE 0 END) AS completed,
         ROUND(AVG(score)) AS avg_score,
         MAX(score) AS top_score
       FROM mb_scores
       WHERE game_date >= ? AND answered_count > 0
       GROUP BY game_date
       ORDER BY game_date DESC`
    )
      .bind(start14)
      .all(),
    c.env.DB.prepare(
      `SELECT
         u.id,
         u.nickname,
         u.auth_provider,
         CASE WHEN u.firebase_uid IS NOT NULL THEN 1 ELSE 0 END AS is_linked,
         u.last_active_at,
         COALESCE(ds.answered_count, 0) AS answered_count,
         COALESCE(ds.correct_count, 0) AS correct_count,
         COALESCE(ds.score, 0) AS score,
         COALESCE(ds.best_streak, 0) AS best_streak
       FROM mb_people u
       LEFT JOIN mb_scores ds ON ds.user_id = u.id AND ds.game_date = ?
       ORDER BY COALESCE(ds.score, -1) DESC, u.last_active_at DESC
       LIMIT 100`
    )
      .bind(today)
      .all(),
    c.env.DB.prepare(
      `SELECT
         q.category_id,
         COUNT(*) AS answered,
         SUM(ua.is_correct) AS correct,
         SUM(ua.timed_out) AS timed_out
       FROM mb_answers ua
       JOIN questions q ON q.id = ua.question_id
       GROUP BY q.category_id`
    ).all<{ category_id: string; answered: number; correct: number; timed_out: number }>(),
  ]);

  const answersToday = Number(todayStats?.answers_today ?? 0);
  const correctToday = Number(todayStats?.correct_today ?? 0);

  return c.json({
    gameDate: today,
    gaMeasurementId: c.env.GA_MEASUREMENT_ID || null,
    summary: {
      totalUsers: Number(summaryRow?.total_users ?? 0),
      linkedUsers: Number(summaryRow?.linked_users ?? 0),
      appleUsers: Number(summaryRow?.apple_users ?? 0),
      googleUsers: Number(summaryRow?.google_users ?? 0),
      active24h: Number(summaryRow?.active_24h ?? 0),
      active7d: Number(summaryRow?.active_7d ?? 0),
      playersToday: Number(todayStats?.players_today ?? 0),
      completedToday: Number(todayStats?.completed_today ?? 0),
      answersToday,
      accuracyToday: answersToday > 0 ? Math.round((correctToday / answersToday) * 100) : 0,
      avgScoreToday: Math.round(Number(todayStats?.avg_score_today ?? 0)),
      topScoreToday: Number(todayStats?.top_score_today ?? 0),
    },
    dailyTrend: dailyTrend.results,
    players: todayPlayers.results,
    categoryPerformance: CATEGORIES.map((cat) => {
      const row = categoryAccuracy.results.find((r) => r.category_id === cat.id);
      const answered = Number(row?.answered ?? 0);
      const correct = Number(row?.correct ?? 0);
      const timedOut = Number(row?.timed_out ?? 0);
      return {
        categoryId: cat.id,
        nameHe: cat.nameHe,
        answered,
        correct,
        timedOut,
        accuracy: answered > 0 ? Math.round((correct / answered) * 100) : 0,
      };
    }),
  });
});

adminRoutes.get('/users', async (c) => {
  const today = getIsraelDateString(new Date());
  const rows = await c.env.DB.prepare(
    `SELECT u.id, u.nickname, u.auth_provider, u.created_at, u.last_active_at,
            CASE WHEN x.user_id IS NOT NULL THEN 1 ELSE 0 END AS is_excluded,
            COALESCE(ds.answered_count, 0) AS answered_count,
            COALESCE(ds.score, 0) AS score
     FROM users u
     LEFT JOIN leaderboard_excluded x ON x.user_id = u.id
     LEFT JOIN daily_scores ds ON ds.user_id = u.id AND ds.game_date = ?
     ORDER BY u.last_active_at DESC
     LIMIT 200`
  ).bind(today).all();
  return c.json({ users: rows.results });
});

adminRoutes.post('/users/:id/exclude', async (c) => {
  const userId = c.req.param('id');
  const body = await c.req.json().catch(() => null);
  const excluded = body?.excluded !== false;
  const exists = await c.env.DB.prepare('SELECT id FROM users WHERE id = ?').bind(userId).first();
  if (!exists) return c.json({ error: 'הפרופיל לא נמצא' }, 404);
  if (excluded) {
    await c.env.DB.prepare('INSERT OR IGNORE INTO leaderboard_excluded (user_id) VALUES (?)').bind(userId).run();
  } else {
    await c.env.DB.prepare('DELETE FROM leaderboard_excluded WHERE user_id = ?').bind(userId).run();
  }
  return c.json({ ok: true, userId, excluded });
});

adminRoutes.post('/users/:id/reset-today', async (c) => {
  const userId = c.req.param('id');
  const body = await c.req.json().catch(() => null) as { gameDate?: string } | null;
  const gameDate =
    body?.gameDate && /^\d{4}-\d{2}-\d{2}$/.test(body.gameDate)
      ? body.gameDate
      : getIsraelDateString(new Date());
  const exists = await c.env.DB.prepare('SELECT id FROM users WHERE id = ?').bind(userId).first();
  if (!exists) return c.json({ error: 'הפרופיל לא נמצא' }, 404);
  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM daily_turns WHERE user_id = ? AND game_date = ?').bind(userId, gameDate),
    c.env.DB.prepare('DELETE FROM user_answers WHERE user_id = ? AND game_date = ?').bind(userId, gameDate),
    c.env.DB.prepare('DELETE FROM daily_scores WHERE user_id = ? AND game_date = ?').bind(userId, gameDate),
    c.env.DB.prepare('DELETE FROM legacy_user_answers WHERE user_id = ? AND game_date = ?').bind(userId, gameDate),
    c.env.DB.prepare('DELETE FROM legacy_daily_scores WHERE user_id = ? AND game_date = ?').bind(userId, gameDate),
  ]);
  return c.json({ ok: true, userId, gameDate });
});

adminRoutes.post('/reset-all-games', async (c) => {
  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM daily_turns'),
    c.env.DB.prepare('DELETE FROM user_answers'),
    c.env.DB.prepare('DELETE FROM daily_scores'),
    c.env.DB.prepare('DELETE FROM legacy_user_answers'),
    c.env.DB.prepare('DELETE FROM legacy_daily_scores'),
  ]);
  await c.env.ARENA.getByName('live').fetch('https://arena.local/reset', { method: 'POST' });
  return c.json({ ok: true });
});

adminRoutes.get('/backup', async (c) => {
  const [questions, dailyGames, legacyDailyGames, users, dailyScores, legacyDailyScores, dailyTurns, reports] = await Promise.all([
    c.env.DB.prepare('SELECT * FROM questions').all(),
    c.env.DB.prepare('SELECT * FROM daily_games').all(),
    c.env.DB.prepare('SELECT * FROM legacy_daily_games').all(),
    c.env.DB.prepare('SELECT id, nickname, avatar_id, created_at, last_active_at FROM users').all(),
    c.env.DB.prepare('SELECT * FROM daily_scores').all(),
    c.env.DB.prepare('SELECT * FROM legacy_daily_scores').all(),
    c.env.DB.prepare('SELECT * FROM daily_turns').all(),
    c.env.DB.prepare('SELECT * FROM question_reports').all(),
  ]);

  return new Response(
    JSON.stringify(
      {
        exportedAt: new Date().toISOString(),
        tables: {
          questions: questions.results,
          daily_games: dailyGames.results,
          legacy_daily_games: legacyDailyGames.results,
          users: users.results,
          daily_scores: dailyScores.results,
          legacy_daily_scores: legacyDailyScores.results,
          daily_turns: dailyTurns.results,
          question_reports: reports.results,
        },
      },
      null,
      2
    ),
    {
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': `attachment; filename="meah-bayom-backup-${getIsraelDateString()}.json"`,
      },
    }
  );
});
