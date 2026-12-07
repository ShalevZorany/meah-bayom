export interface Env {
  DB: D1Database;
  APP_NAME?: string;
  ADMIN_PASSWORD?: string;
  TURNSTILE_SITEKEY?: string;
  TURNSTILE_SECRET?: string;
  TURNSTILE_HOSTNAMES?: string;
  ASSETS?: Fetcher;
}

export interface AuthedUser {
  id: string;
  nickname: string;
  avatarId: string;
  createdAt: string;
}
