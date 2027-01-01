import { Hono } from 'hono';
import type { Env } from './types';
import { fact, insertFact, tags } from './measurement';
import { ensureDailyGame } from './dailyService';
import { getIsraelDateString, shiftDateString } from '../shared/israelTime';
import { checkRateLimit, getClientIp, sha256Hex, verifySameOrigin } from './security';
export { Arena } from './arena';
import { authRoutes, getAuthedUser } from './routes/auth';
import { gameRoutes } from './routes/game';
import { leaderboardRoutes } from './routes/leaderboard';
import { adminRoutes } from './routes/admin';
import { createNotificationRoutes, sendHourlyReminders } from './routes/notifications';

const REMINDER_COPY = {
  title: 'מאה ביום',
  body: 'המשחק היומי מחכה לך - 20 שאלות, עד 100 נקודות, 2 רמזי 50:50',
};

const app = new Hono<{ Bindings: Env }>();

app.get('/api/live', async (c) => {
  const origin = c.req.header('Origin');
  if (origin && origin !== new URL(c.req.url).origin) return c.body(null, 403);
  if (c.req.header('Upgrade')?.toLowerCase() !== 'websocket') return c.body(null, 426);
  const user = await getAuthedUser(c.req.raw, c.env.DB);
  const url = new URL('https://arena.local/');
  const measurement = tags(c.req.raw);
  if (user?.measurementExcluded) measurement.consent = false;
  url.searchParams.set('tags', JSON.stringify(measurement));
  url.searchParams.set('id', user?.id ?? 'guest-' + crypto.randomUUID());
  url.searchParams.set('name', user?.nickname ?? '');
  url.searchParams.set('avatar', user?.avatarId ?? '');
  return c.env.ARENA.getByName('live').fetch(url.toString(), { headers: { Upgrade: 'websocket' } });
});

// Security headers & CSRF same-origin protection for all /api routes
app.use('/api/*', async (c, next) => {
  if (!verifySameOrigin(c)) {
    return c.json({ error: 'בקשה ממקור לא מורשה' }, 403);
  }
  await next();
  c.header('X-Content-Type-Options', 'nosniff');
  c.header('X-Frame-Options', 'DENY');
  c.header('Referrer-Policy', 'strict-origin-when-cross-origin');
  c.header('Cache-Control', 'no-store');
});

// Only engagement signals are accepted from clients. Scores and matches are server-only.
app.post('/api/engagement', async (c) => {
  const t = tags(c.req.raw);
  if (!t.consent) return c.body(null, 204);
  if (!t.visit || !t.platform || Number(c.req.header('Content-Length')) > 4096) return c.body(null, 400);
  const b = await c.req.json().catch(() => null);
  if (
    !b ||
    ![
      'visit', 'play_open', 'active_time', 'share', 'share_clicked', 'share_completed',
      'share_whatsapp', 'share_telegram', 'share_x', 'share_facebook', 'share_instagram', 'share_copy',
      'challenge_created', 'share_landing', 'share_game_start',
      'guest_save_shown', 'guest_save_accepted', 'guest_save_dismissed',
      'reminder_enabled', 'reminder_disabled', 'install_clicked', 'apk_download_clicked', 'day_after_return',
      'login', 'sign_up', 'play_exit', 'client_error',
    ].includes(b.event) ||
    typeof b.id !== 'string' ||
    !/^[a-f0-9-]{36}$/i.test(b.id)
  )
    return c.body(null, 400);
  const u = await getAuthedUser(c.req.raw, c.env.DB);
  if (u?.measurementExcluded || (b.owner != null && u?.id !== b.owner)) return c.body(null, 204);
  // An anonymous visit can finish uploading after login. Keep it anonymous.
  const player = b.owner == null ? null : u?.id ?? null;
  const day = getIsraelDateString();
  if (
    !(
      await checkRateLimit(
        c.env.DB,
        'eng:' + (u?.id ?? (await sha256Hex(day + getClientIp(c.req.raw)))),
        90,
        60,
      )
    ).allowed
  )
    return c.body(null, 429);
  const mode = ['daily', 'private', 'random'].includes(b.mode) ? b.mode : 'other';
  const game =
    mode === 'daily' && player
      ? day + ':' + player
      : typeof b.game === 'string' && /^[a-f0-9-]{36}$/i.test(b.game)
        ? b.game
        : null;
  const seconds =
    b.event === 'active_time' && Number.isFinite(b.seconds) ? Math.max(0, Math.min(31, b.seconds)) : null;
  await c.env.DB.prepare(insertFact)
    .bind(...fact('client:' + b.id, b.event, mode, game, player, t, null, null, seconds))
    .run();
  return c.body(null, 204);
});

app.get('/api/health', async (c) => {
  const row = await c.env.DB.prepare('SELECT COUNT(*) AS count FROM questions').first<{
    count: number;
  }>();
  return c.json({
    ok: true,
    appName: c.env.APP_NAME || 'מאה ביום',
    questionCount: Number(row?.count ?? 0),
    timestamp: new Date().toISOString(),
  });
});

app.route('/api/auth', authRoutes);
app.route('/api/game', gameRoutes);
app.route(
  '/api/notifications',
  createNotificationRoutes({
    testTitle: 'מאה ביום - התראת ניסיון',
    testBody: 'התראות התזכורת היומית מופעלות בהצלחה במכשיר זה.',
  }),
);
app.route('/api', leaderboardRoutes);
app.route('/api/admin', adminRoutes);

app.all('/api/*', (c) => c.json({ error: 'נתיב API לא נמצא' }, 404));

app.onError((err, c) => {
  console.error(JSON.stringify({ level: 'error', message: err.message, path: c.req.path }));
  const t = tags(c.req.raw);
  if (!t.consent) return c.json({ error: 'אירעה שגיאה בלתי צפויה בשרת' }, 500);
  const recordError = c.env.DB.prepare(insertFact)
    .bind(...fact('err:' + crypto.randomUUID(), 'server_error', 'other', null, null, t, 500))
    .run()
    .catch(() => {});
  try {
    c.executionCtx.waitUntil(recordError);
  } catch {
    // Non-Worker test context
  }
  return c.json({ error: 'אירעה שגיאה בלתי צפויה בשרת' }, 500);
});

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext) {
    const url = new URL(request.url);
    if (env.INTERNAL_ONLY === '1') {
      if (['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) {
        return url.pathname.startsWith('/api/') ? app.fetch(request, env, ctx) : env.ASSETS ? env.ASSETS.fetch(request) : app.fetch(request, env, ctx);
      }
      const secret = env.INTERNAL_ACCESS;
      if (!secret) return new Response(null, { status: 403 });
      if (url.pathname === '/unlock' && request.method === 'POST') {
        const key = (await request.formData()).get('key');
        if (key !== secret) return new Response('קוד שגוי', { status: 403 });
        return new Response(null, { status: 303, headers: {
          Location: '/', 'Set-Cookie': '__Host-mbtest=' + secret + '; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=2592000'
        } });
      }
      const cookie = request.headers.get('Cookie')?.split(/; */).includes('__Host-mbtest=' + secret);
      if (!cookie && request.headers.get('X-Internal') !== secret) {
        return new Response('<!DOCTYPE html><html lang="he" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>בדיקות פנימיות</title><form method="post" action="/unlock" style="font:20px system-ui;margin:10% auto;width:300px"><label>קוד גישה לבדיקה פנימית<br><input required type="password" name="key"></label> <button>כניסה</button></form></html>', {
          status: 403, headers: { 'Content-Type': 'text/html;charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' }
        });
      }
      return url.pathname.startsWith('/api/') ? app.fetch(request, env, ctx) : env.ASSETS ? env.ASSETS.fetch(request) : app.fetch(request, env, ctx);
    }
    return url.pathname.startsWith('/api/') || !env.ASSETS ? app.fetch(request, env, ctx) : env.ASSETS.fetch(request);
  },
  scheduled: async (_controller: ScheduledController, env: Env, ctx: ExecutionContext) => {
    ctx.waitUntil(ensureDailyGame(env.DB, shiftDateString(getIsraelDateString(), 1), true));
    ctx.waitUntil(sendHourlyReminders(env, REMINDER_COPY));
  },
};
