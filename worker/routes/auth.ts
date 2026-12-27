import { excluded } from '../measurement';
import { Hono } from 'hono';
import type { AuthedUser, Env } from '../types';
import { verifyFirebaseIdToken } from '../firebaseVerify';
import {
  USER_SESSION_COOKIE,
  buildSessionCookie,
  checkRateLimit,
  clearSessionCookie,
  generateRandomToken,
  generateRecoveryCode,
  getClientIp,
  getCookieValue,
  getUserSessionTtl,
  hashRecoveryCode,
  sha256Hex,
  timingSafeEqualStrings,
  verifyTurnstileIfConfigured,
} from '../security';

const VALID_AVATARS = new Set([
  'owl',
  'fox',
  'turtle',
  'cat',
  'hoopoe',
  'flamingo',
  'hedgehog',
  'dolphin',
]);

function extractSessionToken(request: Request): string | null {
  const auth = request.headers.get('Authorization');
  if (auth && auth.toLowerCase().startsWith('bearer ')) {
    const bearer = auth.slice(7).trim();
    if (bearer.length >= 16) return bearer;
  }
  return getCookieValue(request, USER_SESSION_COOKIE);
}

export async function getAuthedUser(request: Request, db: D1Database): Promise<AuthedUser | null> {
  const token = extractSessionToken(request);
  if (!token) return null;
  const tokenHash = await sha256Hex(token);
  const row = await db
    .prepare(
      `SELECT EXISTS(SELECT 1 FROM mb_excluded WHERE user_id=u.id) AS blocked, u.id, u.nickname, u.avatar_id, u.created_at, u.firebase_uid, u.auth_provider
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ? AND s.expires_at > datetime('now')`
    )
    .bind(tokenHash)
    .first<{
      id: string;
      nickname: string;
      blocked: number;
      avatar_id: string;
      created_at: string;
      firebase_uid: string | null;
      auth_provider: 'apple' | 'google' | null;
    }>();

  if (!row) return null;
  return {
    id: row.id,
    measurementExcluded: Boolean(row.blocked),
    nickname: row.nickname,
    avatarId: row.avatar_id,
    createdAt: row.created_at,
    hasGoogle: Boolean(row.firebase_uid),
    authProvider: row.auth_provider ?? (row.firebase_uid ? 'google' : null),
  };
}

function validateNickname(raw: unknown): { ok: true; value: string } | { ok: false; error: string } {
  if (typeof raw !== 'string') return { ok: false, error: 'יש להזין כינוי תקין' };
  const cleaned = raw.trim().replace(/\s+/g, ' ');
  if (cleaned.length < 2 || cleaned.length > 24) {
    return { ok: false, error: 'הכינוי חייב להכיל בין 2 ל-24 תווים' };
  }
  if (/[<>]/.test(cleaned)) {
    return { ok: false, error: 'הכינוי מכיל תווים לא מורשים' };
  }
  return { ok: true, value: cleaned };
}

export const authRoutes = new Hono<{ Bindings: Env }>();

authRoutes.get('/me', async (c) => {
  const user = await getAuthedUser(c.req.raw, c.env.DB);
  const measurementId = user?.measurementExcluded || new URL(c.req.url).hostname !== 'meah-bayom.connection-lab-il.workers.dev'
    ? null : c.env.GA_MEASUREMENT_ID?.trim() || null;
  const firebaseConfigured = Boolean(
    c.env.FIREBASE_API_KEY?.trim() &&
      c.env.FIREBASE_AUTH_DOMAIN?.trim() &&
      c.env.FIREBASE_PROJECT_ID?.trim()
  );
  return c.json({
    user,
    turnstileSiteKey: c.env.TURNSTILE_SITEKEY || null,
    gaMeasurementId: measurementId,
    firebaseConfig: firebaseConfigured
      ? {
          apiKey: c.env.FIREBASE_API_KEY!.trim(),
          authDomain: c.env.FIREBASE_AUTH_DOMAIN!.trim(),
          projectId: c.env.FIREBASE_PROJECT_ID!.trim(),
          appId: c.env.FIREBASE_APP_ID?.trim() || undefined,
          measurementId: measurementId || undefined,
        }
      : null,
  });
});

authRoutes.post('/firebase-google', async (c) => {
  const projectId = c.env.FIREBASE_PROJECT_ID?.trim();
  if (!projectId) {
    return c.json({ error: 'התחברות עם גוגל (Firebase) טרם הוגדרה בסביבת השרת' }, 503);
  }

  const ip = getClientIp(c.req.raw);
  const rl = await checkRateLimit(c.env.DB, `fbg:${ip}`, 20, 600);
  if (!rl.allowed) {
    return c.json({ error: 'בוצעו יותר מדי ניסיונות התחברות. נסה שוב בעוד מספר דקות.' }, 429);
  }

  let body: { idToken?: string; avatarId?: string };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: 'בקשה לא תקינה' }, 400);
  }

  if (typeof body.idToken !== 'string' || body.idToken.length < 50) {
    return c.json({ error: 'אסימון אימות של גוגל חסר או לא תקין' }, 400);
  }

  const verified = await verifyFirebaseIdToken(body.idToken, projectId);
  if (!verified) {
    return c.json({ error: 'אימות חשבון גוגל נכשל. נסה להתחבר שוב.' }, 401);
  }

  const provider = verified.provider ?? 'google';

  // Check if user already linked by firebase_uid
  let userRow = await c.env.DB.prepare(
    'SELECT id, nickname, avatar_id, created_at, auth_provider FROM users WHERE firebase_uid = ?'
  )
    .bind(verified.uid)
    .first<{
      id: string;
      nickname: string;
      avatar_id: string;
      created_at: string;
      auth_provider: 'apple' | 'google' | null;
    }>();

  let isNewUser = false;

  if (!userRow) {
    isNewUser = true;
    const defaultName = provider === 'apple' ? 'שחקן אפל' : 'שחקן גוגל';
    const rawName = (verified.name || defaultName).trim().replace(/[<>]/g, '').replace(/\s+/g, ' ');
    const safeNick = rawName.length >= 2 ? rawName.slice(0, 24) : 'שחקן חדש';
    const avatarId =
      typeof body.avatarId === 'string' && VALID_AVATARS.has(body.avatarId) ? body.avatarId : 'owl';

    const userId = crypto.randomUUID();
    const recoveryCode = generateRecoveryCode();
    const recoverySalt = generateRandomToken(16);
    const recoveryHash = await hashRecoveryCode(recoveryCode, recoverySalt);

    await c.env.DB.prepare(
      `INSERT INTO users (id, nickname, nickname_normalized, avatar_id, recovery_hash, recovery_salt, firebase_uid, auth_provider)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(userId, safeNick, safeNick.toLowerCase(), avatarId, recoveryHash, recoverySalt, verified.uid, provider)
      .run();

    userRow = {
      id: userId,
      nickname: safeNick,
      avatar_id: avatarId,
      created_at: new Date().toISOString(),
      auth_provider: provider,
    };
  } else {
    await c.env.DB.prepare(
      "UPDATE users SET last_active_at = datetime('now'), auth_provider = COALESCE(auth_provider, ?) WHERE id = ?"
    )
      .bind(provider, userRow.id)
      .run();
  }

  const sessionToken = generateRandomToken(32);
  const sessionTokenHash = await sha256Hex(sessionToken);
  const ttl = getUserSessionTtl();
  const expiresAt = new Date(Date.now() + ttl * 1000).toISOString().replace('T', ' ').slice(0, 19);

  await c.env.DB.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)')
    .bind(sessionTokenHash, userRow.id, expiresAt)
    .run();

  c.header('Set-Cookie', buildSessionCookie(c.req.raw, USER_SESSION_COOKIE, sessionToken, ttl));

  return c.json({
    isNewUser,
    sessionToken,
    user: {
      measurementExcluded: await excluded(c.env.DB,userRow.id),
      id: userRow.id,
      nickname: userRow.nickname,
      avatarId: userRow.avatar_id,
      createdAt: userRow.created_at,
      hasGoogle: true,
      authProvider: userRow.auth_provider ?? provider,
    },
  });
});

authRoutes.post('/link-google', async (c) => {
  const user = await getAuthedUser(c.req.raw, c.env.DB);
  if (!user) return c.json({ error: 'נדרשת התחברות לפרופיל' }, 401);

  const projectId = c.env.FIREBASE_PROJECT_ID?.trim();
  if (!projectId) {
    return c.json({ error: 'חיבור חברתי דרך Firebase לא מוגדר בשרת' }, 503);
  }

  let body: { idToken?: string };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: 'בקשה לא תקינה' }, 400);
  }

  if (typeof body.idToken !== 'string' || body.idToken.length < 50) {
    return c.json({ error: 'אסימון אימות חסר או לא תקין' }, 400);
  }

  const verified = await verifyFirebaseIdToken(body.idToken, projectId);
  if (!verified) {
    return c.json({ error: 'אימות החשבון נכשל. נסה שוב.' }, 401);
  }

  const conflict = await c.env.DB.prepare(
    'SELECT id FROM users WHERE firebase_uid = ? AND id != ?'
  )
    .bind(verified.uid, user.id)
    .first<{ id: string }>();

  if (conflict) {
    return c.json({ error: 'חשבון זה כבר משויך לפרופיל אחר במשחק.' }, 409);
  }

  const provider = verified.provider ?? 'google';

  await c.env.DB.prepare(
    "UPDATE users SET firebase_uid = ?, auth_provider = ?, last_active_at = datetime('now') WHERE id = ?"
  )
    .bind(verified.uid, provider, user.id)
    .run();

  return c.json({
    ok: true,
    user: {
      ...user,
      hasGoogle: true,
      authProvider: provider,
    },
  });
});

authRoutes.post('/register', async (c) => {
  const ip = getClientIp(c.req.raw);
  const rl = await checkRateLimit(c.env.DB, `reg:${ip}`, 15, 600);
  if (!rl.allowed) {
    return c.json({ error: 'בוצעו יותר מדי ניסיונות הרשמה. נסה שוב בעוד מספר דקות.' }, 429);
  }

  let body: { nickname?: string; avatarId?: string; turnstileToken?: string };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: 'בקשה לא תקינה' }, 400);
  }

  const ts = await verifyTurnstileIfConfigured(c.env, c.req.raw, body.turnstileToken, 'register');
  if (!ts.ok) {
    return c.json({ error: ts.reason || 'אימות אבטחה נכשל' }, 403);
  }

  const nickCheck = validateNickname(body.nickname);
  if (!nickCheck.ok) {
    return c.json({ error: nickCheck.error }, 400);
  }

  const avatarId = typeof body.avatarId === 'string' && VALID_AVATARS.has(body.avatarId)
    ? body.avatarId
    : 'owl';

  const userId = crypto.randomUUID();
  const recoveryCode = generateRecoveryCode();
  const recoverySalt = generateRandomToken(16);
  const recoveryHash = await hashRecoveryCode(recoveryCode, recoverySalt);

  const sessionToken = generateRandomToken(32);
  const sessionTokenHash = await sha256Hex(sessionToken);
  const ttl = getUserSessionTtl();
  const expiresAt = new Date(Date.now() + ttl * 1000).toISOString().replace('T', ' ').slice(0, 19);

  await c.env.DB.batch([
    c.env.DB.prepare(
      `INSERT INTO users (id, nickname, nickname_normalized, avatar_id, recovery_hash, recovery_salt)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).bind(userId, nickCheck.value, nickCheck.value.toLowerCase(), avatarId, recoveryHash, recoverySalt),
    c.env.DB.prepare(
      `INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)`
    ).bind(sessionTokenHash, userId, expiresAt),
  ]);

  c.header('Set-Cookie', buildSessionCookie(c.req.raw, USER_SESSION_COOKIE, sessionToken, ttl));

  return c.json(
    {
      sessionToken,
      user: {
        measurementExcluded: false,
        id: userId,
        nickname: nickCheck.value,
        avatarId,
        createdAt: new Date().toISOString(),
      },
      recoveryCode,
    },
    201
  );
});

authRoutes.post('/recover', async (c) => {
  const ip = getClientIp(c.req.raw);
  const rl = await checkRateLimit(c.env.DB, `rec:${ip}`, 10, 600);
  if (!rl.allowed) {
    return c.json({ error: 'בוצעו יותר מדי ניסיונות שחזור. נסה שוב בעוד מספר דקות.' }, 429);
  }

  let body: { nickname?: string; recoveryCode?: string; turnstileToken?: string };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: 'בקשה לא תקינה' }, 400);
  }

  const ts = await verifyTurnstileIfConfigured(c.env, c.req.raw, body.turnstileToken, 'recover');
  if (!ts.ok) {
    return c.json({ error: ts.reason || 'אימות אבטחה נכשל' }, 403);
  }

  const nickCheck = validateNickname(body.nickname);
  if (!nickCheck.ok || typeof body.recoveryCode !== 'string' || body.recoveryCode.trim().length < 8) {
    return c.json({ error: 'הכינוי או קוד השחזור אינם תקינים' }, 400);
  }

  const candidates = await c.env.DB.prepare(
    `SELECT id, nickname, avatar_id, recovery_hash, recovery_salt, created_at
     FROM users
     WHERE nickname_normalized = ?`
  )
    .bind(nickCheck.value.toLowerCase())
    .all<{
      id: string;
      nickname: string;
      avatar_id: string;
      recovery_hash: string;
      recovery_salt: string;
      created_at: string;
    }>();

  let matchedUser: (typeof candidates.results)[number] | null = null;
  for (const row of candidates.results) {
    const candidateHash = await hashRecoveryCode(body.recoveryCode, row.recovery_salt);
    if (await timingSafeEqualStrings(candidateHash, row.recovery_hash)) {
      matchedUser = row;
      break;
    }
  }

  if (!matchedUser) {
    return c.json({ error: 'לא נמצא פרופיל התואם לכינוי ולקוד השחזור שהוזנו' }, 401);
  }

  const sessionToken = generateRandomToken(32);
  const sessionTokenHash = await sha256Hex(sessionToken);
  const ttl = getUserSessionTtl();
  const expiresAt = new Date(Date.now() + ttl * 1000).toISOString().replace('T', ' ').slice(0, 19);

  await c.env.DB.batch([
    c.env.DB.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)').bind(
      sessionTokenHash,
      matchedUser.id,
      expiresAt
    ),
    c.env.DB.prepare("UPDATE users SET last_active_at = datetime('now') WHERE id = ?").bind(
      matchedUser.id
    ),
  ]);

  c.header('Set-Cookie', buildSessionCookie(c.req.raw, USER_SESSION_COOKIE, sessionToken, ttl));

  return c.json({
    sessionToken,
    user: {
      measurementExcluded: await excluded(c.env.DB,matchedUser.id),
      id: matchedUser.id,
      nickname: matchedUser.nickname,
      avatarId: matchedUser.avatar_id,
      createdAt: matchedUser.created_at,
    },
  });
});

authRoutes.patch('/profile', async (c) => {
  const user = await getAuthedUser(c.req.raw, c.env.DB);
  if (!user) return c.json({ error: 'נדרשת התחברות לפרופיל' }, 401);

  let body: { nickname?: string; avatarId?: string };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: 'בקשה לא תקינה' }, 400);
  }

  let nextNickname = user.nickname;
  if (body.nickname !== undefined) {
    const check = validateNickname(body.nickname);
    if (!check.ok) return c.json({ error: check.error }, 400);
    nextNickname = check.value;
  }

  let nextAvatar = user.avatarId;
  if (body.avatarId !== undefined) {
    if (!VALID_AVATARS.has(body.avatarId)) {
      return c.json({ error: 'תמונת הפרופיל שנבחרה אינה תקינה' }, 400);
    }
    nextAvatar = body.avatarId;
  }

  await c.env.DB.prepare(
    "UPDATE users SET nickname = ?, nickname_normalized = ?, avatar_id = ?, last_active_at = datetime('now') WHERE id = ?"
  )
    .bind(nextNickname, nextNickname.toLowerCase(), nextAvatar, user.id)
    .run();

  return c.json({
    user: {
      ...user,
      nickname: nextNickname,
      avatarId: nextAvatar,
    },
  });
});

authRoutes.post('/rotate-recovery', async (c) => {
  const user = await getAuthedUser(c.req.raw, c.env.DB);
  if (!user) return c.json({ error: 'נדרשת התחברות לפרופיל' }, 401);

  const recoveryCode = generateRecoveryCode();
  const recoverySalt = generateRandomToken(16);
  const recoveryHash = await hashRecoveryCode(recoveryCode, recoverySalt);

  await c.env.DB.prepare('UPDATE users SET recovery_hash = ?, recovery_salt = ? WHERE id = ?')
    .bind(recoveryHash, recoverySalt, user.id)
    .run();

  return c.json({ recoveryCode });
});

authRoutes.post('/logout', async (c) => {
  const token = extractSessionToken(c.req.raw);
  if (token) {
    const tokenHash = await sha256Hex(token);
    await c.env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(tokenHash).run();
  }
  c.header('Set-Cookie', clearSessionCookie(c.req.raw, USER_SESSION_COOKIE));
  return c.json({ ok: true });
});

authRoutes.delete('/me', async (c) => {
  const user = await getAuthedUser(c.req.raw, c.env.DB);
  if (!user) return c.json({ error: 'נדרשת התחברות לפרופיל' }, 401);

  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM daily_turns WHERE user_id = ?').bind(user.id),
    c.env.DB.prepare('DELETE FROM user_answers WHERE user_id = ?').bind(user.id),
    c.env.DB.prepare('DELETE FROM daily_scores WHERE user_id = ?').bind(user.id),
    c.env.DB.prepare('DELETE FROM legacy_user_answers WHERE user_id = ?').bind(user.id),
    c.env.DB.prepare('DELETE FROM legacy_daily_scores WHERE user_id = ?').bind(user.id),
    c.env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(user.id),
    c.env.DB.prepare('DELETE FROM users WHERE id = ?').bind(user.id),
  ]);

  c.header('Set-Cookie', clearSessionCookie(c.req.raw, USER_SESSION_COOKIE));
  return c.json({ ok: true, deleted: true });
});
