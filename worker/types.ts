export interface Env {
  ARENA: DurableObjectNamespace;
  DB: D1Database;
  INTERNAL_ONLY?: string;
  INTERNAL_ACCESS?: string;
  APP_NAME?: string;
  ADMIN_PASSWORD?: string;
  TURNSTILE_SITEKEY?: string;
  TURNSTILE_SECRET?: string;
  TURNSTILE_HOSTNAMES?: string;
  FIREBASE_API_KEY?: string;
  FIREBASE_AUTH_DOMAIN?: string;
  FIREBASE_PROJECT_ID?: string;
  FIREBASE_APP_ID?: string;
  GA_MEASUREMENT_ID?: string;
  VAPID_PUBLIC_KEY?: string;
  VAPID_PRIVATE_KEY?: string;
  VAPID_SUBJECT?: string;
  ASSETS?: Fetcher;
}

export interface AuthedUser {
  measurementExcluded?: boolean;
  id: string;
  nickname: string;
  avatarId: string;
  createdAt: string;
  hasGoogle?: boolean;
  authProvider?: 'apple' | 'google' | null;
}
