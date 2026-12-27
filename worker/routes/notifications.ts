import { Hono } from 'hono';
import type { Env } from '../types';
import { getAuthedUser } from './auth';
import { checkRateLimit, getClientIp } from '../security';
import { getIsraelTimeParts } from '../../shared/israelTime';
import { sendWebPushNotification } from '../webPush';

export const DEFAULT_REMINDER_HOUR = 12;

export function createNotificationRoutes(copy: {
  testTitle: string;
  testBody: string;
}) {
  const routes = new Hono<{ Bindings: Env }>();

  routes.get('/config', (c) => {
    const publicKey = c.env.VAPID_PUBLIC_KEY?.trim() || null;
    return c.json({
      configured: Boolean(publicKey && c.env.VAPID_PRIVATE_KEY?.trim()),
      vapidPublicKey: publicKey,
      defaultHour: DEFAULT_REMINDER_HOUR,
    });
  });

  routes.post('/status', async (c) => {
    let body: { endpoint?: string };
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: 'בקשה לא תקינה' }, 400);
    }

    if (typeof body.endpoint !== 'string' || !body.endpoint.startsWith('https://')) {
      return c.json({ subscribed: false, enabled: false, reminderHour: DEFAULT_REMINDER_HOUR });
    }

    const row = await c.env.DB.prepare(
      'SELECT enabled, reminder_hour FROM push_subscriptions WHERE endpoint = ?'
    )
      .bind(body.endpoint)
      .first<{ enabled: number; reminder_hour: number }>();

    if (!row) {
      return c.json({ subscribed: false, enabled: false, reminderHour: DEFAULT_REMINDER_HOUR });
    }

    return c.json({
      subscribed: true,
      enabled: row.enabled === 1,
      reminderHour: Number(row.reminder_hour),
    });
  });

  routes.post('/subscribe', async (c) => {
    const ip = getClientIp(c.req.raw);
    const rl = await checkRateLimit(c.env.DB, `push:${ip}`, 30, 600);
    if (!rl.allowed) {
      return c.json({ error: 'בוצעו יותר מדי בקשות. נסה שוב בעוד מספר דקות.' }, 429);
    }

    let body: {
      endpoint?: string;
      keys?: { p256dh?: string; auth?: string };
      reminderHour?: number;
    };
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: 'בקשה לא תקינה' }, 400);
    }

    const endpoint = typeof body.endpoint === 'string' ? body.endpoint.trim() : '';
    const p256dh = typeof body.keys?.p256dh === 'string' ? body.keys.p256dh.trim() : '';
    const auth = typeof body.keys?.auth === 'string' ? body.keys.auth.trim() : '';
    const reminderHour =
      body.reminderHour === undefined ? DEFAULT_REMINDER_HOUR : Number(body.reminderHour);

    try {
      const url = new URL(endpoint);
      if (url.protocol !== 'https:') throw new Error('HTTPS required');
    } catch {
      return c.json({ error: 'כתובת ההתראה אינה תקינה' }, 400);
    }

    if (p256dh.length < 20 || auth.length < 10) {
      return c.json({ error: 'מפתחות ההתראה חסרים או לא תקינים' }, 400);
    }

    if (!Number.isInteger(reminderHour) || reminderHour < 0 || reminderHour > 23) {
      return c.json({ error: 'שעת התזכורת חייבת להיות בין 0 ל-23' }, 400);
    }

    const user = await getAuthedUser(c.req.raw, c.env.DB);
    const id = crypto.randomUUID();

    await c.env.DB.prepare(
      `INSERT INTO push_subscriptions (id, endpoint, p256dh, auth, user_id, reminder_hour, enabled)
       VALUES (?, ?, ?, ?, ?, ?, 1)
       ON CONFLICT(endpoint) DO UPDATE SET
         p256dh = excluded.p256dh,
         auth = excluded.auth,
         user_id = COALESCE(excluded.user_id, push_subscriptions.user_id),
         reminder_hour = excluded.reminder_hour,
         enabled = 1,
         updated_at = datetime('now')`
    )
      .bind(id, endpoint, p256dh, auth, user?.id ?? null, reminderHour)
      .run();

    return c.json({ ok: true, reminderHour });
  });

  routes.post('/unsubscribe', async (c) => {
    let body: { endpoint?: string };
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: 'בקשה לא תקינה' }, 400);
    }

    const endpoint = typeof body.endpoint === 'string' ? body.endpoint.trim() : '';
    if (endpoint) {
      await c.env.DB.prepare(
        "UPDATE push_subscriptions SET enabled = 0, updated_at = datetime('now') WHERE endpoint = ?"
      )
        .bind(endpoint)
        .run();
    }
    return c.json({ ok: true });
  });

  routes.post('/test', async (c) => {
    const ip = getClientIp(c.req.raw);
    const rl = await checkRateLimit(c.env.DB, `pushtest:${ip}`, 8, 600);
    if (!rl.allowed) {
      return c.json({ error: 'בוצעו יותר מדי בדיקות התראה. נסה שוב בעוד מספר דקות.' }, 429);
    }

    const vapidPublicKey = c.env.VAPID_PUBLIC_KEY?.trim();
    const vapidPrivateKey = c.env.VAPID_PRIVATE_KEY?.trim();
    const subject = c.env.VAPID_SUBJECT?.trim() || 'mailto:alerts@hamishimbayom.il';
    if (!vapidPublicKey || !vapidPrivateKey) {
      return c.json({ error: 'שליחת ההתראות אינה מוגדרת בשרת' }, 503);
    }

    let body: { endpoint?: string };
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: 'בקשה לא תקינה' }, 400);
    }

    const endpoint = typeof body.endpoint === 'string' ? body.endpoint.trim() : '';
    const sub = await c.env.DB.prepare(
      'SELECT endpoint, p256dh, auth FROM push_subscriptions WHERE endpoint = ? AND enabled = 1'
    )
      .bind(endpoint)
      .first<{ endpoint: string; p256dh: string; auth: string }>();

    if (!sub) {
      return c.json({ error: 'המכשיר עדיין לא רשום להתראות. הפעל תזכורת ונסה שוב.' }, 404);
    }

    const res = await sendWebPushNotification({
      endpoint: sub.endpoint,
      p256dh: sub.p256dh,
      auth: sub.auth,
      payload: {
        title: copy.testTitle,
        body: copy.testBody,
        url: '/',
      },
      vapidPublicKey,
      vapidPrivateKey,
      subject,
    });

    if (res.gone) {
      await c.env.DB.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?').bind(sub.endpoint).run();
      return c.json({ error: 'רישום ההתראות פג תוקף. הפעל את התזכורת מחדש.' }, 410);
    }

    if (!res.ok) {
      return c.json({ error: `שליחת התראת הניסיון נכשלה (קוד ${res.status})` }, 502);
    }

    return c.json({ ok: true });
  });

  return routes;
}

export async function sendHourlyReminders(
  env: Env,
  reminderCopy: { title: string; body: string }
): Promise<{ sent: number; skippedCompleted: number; removed: number }> {
  const vapidPublicKey = env.VAPID_PUBLIC_KEY?.trim();
  const vapidPrivateKey = env.VAPID_PRIVATE_KEY?.trim();
  if (!vapidPublicKey || !vapidPrivateKey) {
    return { sent: 0, skippedCompleted: 0, removed: 0 };
  }
  const subject = env.VAPID_SUBJECT?.trim() || 'mailto:alerts@hamishimbayom.il';
  const { date, hour } = getIsraelTimeParts(new Date());

  const rows = await env.DB.prepare(
    `SELECT ps.id, ps.endpoint, ps.p256dh, ps.auth, ps.user_id,
            CASE WHEN COALESCE(ds.answered_count, 0) > 0 OR ds.completed_at IS NOT NULL THEN 1 ELSE 0 END AS completed_today
     FROM push_subscriptions ps
     LEFT JOIN daily_scores ds ON ds.user_id = ps.user_id AND ds.game_date = ?
     WHERE ps.enabled = 1 AND ps.reminder_hour = ? AND (ps.last_sent_date IS NULL OR ps.last_sent_date != ?)
     LIMIT 500`
  )
    .bind(date, hour, date)
    .all<{
      id: string;
      endpoint: string;
      p256dh: string;
      auth: string;
      user_id: string | null;
      completed_today: number;
    }>();

  let sent = 0;
  let skippedCompleted = 0;
  let removed = 0;

  for (const sub of rows.results) {
    if (sub.completed_today === 1) {
      skippedCompleted++;
      await env.DB.prepare('UPDATE push_subscriptions SET last_sent_date = ? WHERE id = ?')
        .bind(date, sub.id)
        .run();
      continue;
    }

    try {
      const res = await sendWebPushNotification({
        endpoint: sub.endpoint,
        p256dh: sub.p256dh,
        auth: sub.auth,
        payload: {
          title: reminderCopy.title,
          body: reminderCopy.body,
          url: '/',
        },
        vapidPublicKey,
        vapidPrivateKey,
        subject,
      });

      if (res.gone) {
        removed++;
        await env.DB.prepare('DELETE FROM push_subscriptions WHERE id = ?').bind(sub.id).run();
      } else if (res.ok) {
        sent++;
        await env.DB.prepare('UPDATE push_subscriptions SET last_sent_date = ? WHERE id = ?')
          .bind(date, sub.id)
          .run();
      }
    } catch {
      // Leave subscription intact for retry on transient network errors
    }
  }

  return { sent, skippedCompleted, removed };
}
