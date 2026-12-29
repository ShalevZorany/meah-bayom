import type { Context } from 'hono';
import type { Env } from './types';
import { DAILY_HINTS, DAILY_QUESTION_COUNT } from '../shared/types';

export const USER_SESSION_COOKIE = 'mb_session';
export const ADMIN_SESSION_COOKIE = 'mb_admin';
export const GUEST_HINTS_COOKIE = 'mb_guest_hints';
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 60; // 60 days
const ADMIN_SESSION_TTL_SECONDS = 60 * 60 * 12; // 12 hours
const GUEST_HINTS_TTL_SECONDS = 60 * 60 * 24; // 24 hours

const RECOVERY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function generateRandomToken(bytes = 32): string {
  const buf = new Uint8Array(bytes);
  crypto.getRandomValues(buf);
  return Array.from(buf)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function generateRecoveryCode(): string {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  let chars = '';
  for (let i = 0; i < 12; i++) {
    chars += RECOVERY_ALPHABET[bytes[i] % RECOVERY_ALPHABET.length];
  }
  return `MB-${chars.slice(0, 4)}-${chars.slice(4, 8)}-${chars.slice(8, 12)}`;
}

export function normalizeRecoveryCode(code: string): string {
  return code.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export async function hashRecoveryCode(code: string, salt: string): Promise<string> {
  const normalized = normalizeRecoveryCode(code);
  // Multi-round SHA-256 stretching using Web Crypto (fast & supported everywhere in Workers)
  let digest = await sha256Hex(`${salt}:${normalized}:meah-bayom-v1`);
  for (let i = 0; i < 120; i++) {
    digest = await sha256Hex(`${digest}:${salt}`);
  }
  return digest;
}

/**
 * Constant-time string comparison using Web Crypto subtle digest + XOR loop.
 */
export async function timingSafeEqualStrings(a: string, b: string): Promise<boolean> {
  const enc = new TextEncoder();
  const [ha, hb] = await Promise.all([
    crypto.subtle.digest('SHA-256', enc.encode(a)),
    crypto.subtle.digest('SHA-256', enc.encode(b)),
  ]);
  const ua = new Uint8Array(ha);
  const ub = new Uint8Array(hb);
  let diff = 0;
  for (let i = 0; i < ua.length; i++) {
    diff |= ua[i] ^ ub[i];
  }
  return diff === 0;
}

export function getCookieValue(request: Request, name: string): string | null {
  const cookieHeader = request.headers.get('Cookie');
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    const k = part.slice(0, eq).trim();
    if (k === name) {
      return decodeURIComponent(part.slice(eq + 1).trim());
    }
  }
  return null;
}

export function buildSessionCookie(
  request: Request,
  name: string,
  value: string,
  maxAgeSeconds = SESSION_TTL_SECONDS
): string {
  const isHttps = new URL(request.url).protocol === 'https:';
  const attrs = [
    `${name}=${encodeURIComponent(value)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAgeSeconds}`,
  ];
  if (isHttps) attrs.push('Secure');
  return attrs.join('; ');
}

export function clearSessionCookie(request: Request, name: string): string {
  return buildSessionCookie(request, name, '', 0);
}

export function getAdminSessionTtl(): number {
  return ADMIN_SESSION_TTL_SECONDS;
}

export function getUserSessionTtl(): number {
  return SESSION_TTL_SECONDS;
}

export function getClientIp(request: Request): string {
  if (import.meta.env.DEV && new URL(request.url).hostname === '127.0.0.1' && request.headers.has('X-Forwarded-For')) {
    return request.headers.get('X-Forwarded-For')!.split(',')[0].trim();
  }
  return (
    request.headers.get('CF-Connecting-IP') ||
    request.headers.get('X-Forwarded-For')?.split(',')[0]?.trim() ||
    '127.0.0.1'
  );
}

/**
 * D1-backed fixed-window rate limiter to prevent abuse without external paid services.
 */
export async function checkRateLimit(
  db: D1Database,
  key: string,
  maxRequests: number,
  windowSeconds: number
): Promise<{ allowed: boolean; remaining: number; resetAt: number }> {
  const nowSec = Math.floor(Date.now() / 1000);
  const existing = await db
    .prepare('SELECT count, reset_at FROM rate_limits WHERE rate_key = ?')
    .bind(key)
    .first<{ count: number; reset_at: number }>();

  if (!existing || existing.reset_at <= nowSec) {
    const resetAt = nowSec + windowSeconds;
    await db
      .prepare(
        'INSERT INTO rate_limits (rate_key, count, reset_at) VALUES (?, 1, ?) ON CONFLICT(rate_key) DO UPDATE SET count = 1, reset_at = excluded.reset_at'
      )
      .bind(key, resetAt)
      .run();
    return { allowed: true, remaining: maxRequests - 1, resetAt };
  }

  if (existing.count >= maxRequests) {
    return { allowed: false, remaining: 0, resetAt: existing.reset_at };
  }

  const nextCount = existing.count + 1;
  await db
    .prepare('UPDATE rate_limits SET count = ? WHERE rate_key = ?')
    .bind(nextCount, key)
    .run();

  return { allowed: true, remaining: Math.max(0, maxRequests - nextCount), resetAt: existing.reset_at };
}

/**
 * Verifies Cloudflare Turnstile token server-side when TURNSTILE_SECRET is configured.
 * If TURNSTILE_SECRET is empty (local dev / testing without Turnstile widget), allows request.
 */
export async function verifyTurnstileIfConfigured(
  env: Env,
  request: Request,
  token: string | undefined,
  expectedAction: string
): Promise<{ ok: boolean; reason?: string }> {
  const secret = env.TURNSTILE_SECRET?.trim();
  if (!secret) {
    return { ok: true };
  }

  const expectedHostnames = new Set(
    (env.TURNSTILE_HOSTNAMES ?? '')
      .split(',')
      .map((h) => h.trim())
      .filter(Boolean)
  );

  if (typeof token !== 'string' || token.length === 0 || token.length > 2048) {
    return { ok: false, reason: 'נדרש אימות אבטחה להשלמת הפעולה' };
  }

  try {
    const resp = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        secret,
        response: token,
        remoteip: getClientIp(request),
      }),
    });
    if (!resp.ok) {
      return { ok: false, reason: 'אימות האבטחה נכשל, נסה שוב' };
    }
    const data = (await resp.json()) as {
      success: boolean;
      action?: string;
      hostname?: string;
    };
    if (!data.success) {
      return { ok: false, reason: 'אימות האבטחה לא הושלם בהצלחה' };
    }
    if (data.action && data.action !== expectedAction) {
      return { ok: false, reason: 'פעולת האימות אינה תואמת' };
    }
    if (expectedHostnames.size > 0 && data.hostname && !expectedHostnames.has(data.hostname)) {
      return { ok: false, reason: 'מקור הבקשה אינו מורשה' };
    }
    return { ok: true };
  } catch {
    return { ok: false, reason: 'שגיאת תקשורת באימות האבטחה' };
  }
}

/**
 * Checks Origin header on mutating API calls to protect against CSRF.
 */
export function verifySameOrigin(c: Context<{ Bindings: Env }>): boolean {
  const method = c.req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return true;
  const origin = c.req.header('Origin');
  if (!origin) {
    // Allow non-browser or same-origin requests with Sec-Fetch-Site: same-origin/none
    const sfs = c.req.header('Sec-Fetch-Site');
    if (sfs && sfs !== 'same-origin' && sfs !== 'none') return false;
    return true;
  }
  const reqOrigin = new URL(c.req.url).origin;
  return origin === reqOrigin;
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(str: string): Uint8Array<ArrayBuffer> | null {
  try {
    const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (str.length % 4)) % 4);
    const binary = atob(padded);
    const out = new Uint8Array(new ArrayBuffer(binary.length));
    for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

async function guestHintHmacKey(env: Env): Promise<CryptoKey> {
  const secret =
    env.ADMIN_PASSWORD?.trim() ||
    env.VAPID_PRIVATE_KEY?.trim() ||
    'meah-bayom-guest-hints-local-key-v1';
  return crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(`guest-hints:${secret}`),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify']
  );
}

export async function signGuestHintsCookie(
  env: Env,
  day: string,
  hints: Record<number, number>
): Promise<string> {
  const payload = toBase64Url(new TextEncoder().encode(JSON.stringify({ d: day, h: hints })));
  const key = await guestHintHmacKey(env);
  const sigBuf = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payload));
  return `${payload}.${toBase64Url(new Uint8Array(sigBuf))}`;
}

export async function readGuestHintsCookie(
  request: Request,
  env: Env,
  day: string
): Promise<Record<number, number>> {
  const raw = getCookieValue(request, GUEST_HINTS_COOKIE);
  if (!raw) return {};
  const dot = raw.indexOf('.');
  if (dot <= 0) return {};
  const payload = raw.slice(0, dot);
  const sig = fromBase64Url(raw.slice(dot + 1));
  const payloadBytes = fromBase64Url(payload);
  if (!sig || !payloadBytes) return {};
  try {
    const key = await guestHintHmacKey(env);
    const ok = await crypto.subtle.verify('HMAC', key, sig, new TextEncoder().encode(payload));
    if (!ok) return {};
    const parsed = JSON.parse(new TextDecoder().decode(payloadBytes)) as {
      d?: unknown;
      h?: Record<string, unknown>;
    };
    if (parsed?.d !== day || !parsed.h || typeof parsed.h !== 'object') return {};
    const result: Record<number, number> = {};
    let count = 0;
    for (const [k, v] of Object.entries(parsed.h)) {
      const order = Number(k);
      if (
        count < DAILY_HINTS &&
        Number.isInteger(order) &&
        order >= 1 &&
        order <= DAILY_QUESTION_COUNT &&
        typeof v === 'number' &&
        Number.isInteger(v) &&
        v >= 0 &&
        v <= 3
      ) {
        result[order] = v;
        count++;
      }
    }
    return result;
  } catch {
    return {};
  }
}

export function buildGuestHintsCookie(request: Request, signedValue: string): string {
  return buildSessionCookie(request, GUEST_HINTS_COOKIE, signedValue, GUEST_HINTS_TTL_SECONDS);
}
