import { Hono } from 'hono';
import type { Env } from './types';
import { verifySameOrigin } from './security';
export { Arena } from "./arena";
import { authRoutes, getAuthedUser } from './routes/auth';
import { gameRoutes } from './routes/game';
import { leaderboardRoutes } from './routes/leaderboard';
import { adminRoutes } from './routes/admin';
import { createNotificationRoutes, sendHourlyReminders } from './routes/notifications';

const REMINDER_COPY = {
  title: 'מאה ביום',
  body: 'המשחק היומי מחכה לך - 100 שאלות טריוויה בעברית בעשרה סבבים',
};

const app = new Hono<{ Bindings: Env }>();

app.get('/api/live', async c => {
  const origin = c.req.header('Origin');
  if (origin && origin !== new URL(c.req.url).origin) return c.body(null, 403);
  if (c.req.header('Upgrade')?.toLowerCase() !== 'websocket') return c.body(null, 426);
  const user = await getAuthedUser(c.req.raw, c.env.DB);
  const url = new URL('https://arena.local/');
  url.searchParams.set('id', user?.id ?? 'guest-' + crypto.randomUUID());
  url.searchParams.set('name', user?.nickname ?? '');
  url.searchParams.set('avatar', user?.avatarId ?? '');
  return c.env.ARENA.getByName('live').fetch(url.toString(), {headers: {Upgrade: 'websocket'}});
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
app.route('/api/notifications', createNotificationRoutes({
  testTitle: 'מאה ביום - התראת ניסיון',
  testBody: 'התראות התזכורת היומית מופעלות בהצלחה במכשיר זה.',
}));
app.route('/api', leaderboardRoutes);
app.route('/api/admin', adminRoutes);

app.all('/api/*', (c) => c.json({ error: 'נתיב API לא נמצא' }, 404));

app.onError((err, c) => {
  console.error(JSON.stringify({ level: 'error', message: err.message, path: c.req.path }));
  return c.json({ error: 'אירעה שגיאה בלתי צפויה בשרת' }, 500);
});

export default {
  fetch: app.fetch,
  scheduled: async (_controller: ScheduledController, env: Env, ctx: ExecutionContext) => {
    ctx.waitUntil(sendHourlyReminders(env, REMINDER_COPY));
  },
};
