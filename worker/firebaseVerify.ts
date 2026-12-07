interface GoogleJwk extends JsonWebKey {
  kid: string;
  alg?: string;
}

interface CachedJwks {
  keys: Map<string, GoogleJwk>;
  expiresAt: number;
}

const JWKS_URL =
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';

let jwksCache: CachedJwks | null = null;

function base64UrlToUint8Array(input: string): Uint8Array<ArrayBuffer> {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(input.length / 4) * 4, '=');
  const bin = atob(padded);
  const buf = new ArrayBuffer(bin.length);
  const bytes = new Uint8Array(buf);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

function decodeJwtPart<T>(part: string): T {
  const bytes = base64UrlToUint8Array(part);
  return JSON.parse(new TextDecoder().decode(bytes)) as T;
}

async function getGoogleJwk(kid: string): Promise<GoogleJwk | null> {
  const now = Date.now();
  if (jwksCache && jwksCache.expiresAt > now) {
    const found = jwksCache.keys.get(kid);
    if (found) return found;
  }

  const resp = await fetch(JWKS_URL);
  if (!resp.ok) return null;

  const cc = resp.headers.get('Cache-Control') || '';
  const maxAgeMatch = cc.match(/max-age=(\d+)/i);
  const ttlMs = (maxAgeMatch ? Number(maxAgeMatch[1]) : 3600) * 1000;

  const data = (await resp.json()) as { keys?: GoogleJwk[] };
  const map = new Map<string, GoogleJwk>();
  for (const k of data.keys ?? []) {
    if (k.kid) map.set(k.kid, k);
  }
  jwksCache = { keys: map, expiresAt: now + ttlMs };
  return map.get(kid) ?? null;
}

export interface VerifiedFirebaseIdentity {
  uid: string;
  name?: string;
  picture?: string;
  provider?: 'apple' | 'google';
}

/**
 * Cryptographically verifies a Firebase Auth ID Token (RS256 JWT) using Web Crypto
 * directly inside Cloudflare Workers.
 */
export async function verifyFirebaseIdToken(
  idToken: string,
  expectedProjectId: string
): Promise<VerifiedFirebaseIdentity | null> {
  const parts = idToken.split('.');
  if (parts.length !== 3) return null;

  let header: { alg?: string; kid?: string };
  let payload: {
    aud?: string;
    iss?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    name?: string;
    picture?: string;
    firebase?: { sign_in_provider?: string };
  };

  try {
    header = decodeJwtPart(parts[0]);
    payload = decodeJwtPart(parts[1]);
  } catch {
    return null;
  }

  if (header.alg !== 'RS256' || !header.kid) return null;

  const nowSec = Math.floor(Date.now() / 1000);
  if (payload.aud !== expectedProjectId) return null;
  if (payload.iss !== `https://securetoken.google.com/${expectedProjectId}`) return null;
  if (!payload.sub || typeof payload.sub !== 'string' || payload.sub.length > 128) return null;
  if (!payload.exp || payload.exp <= nowSec) return null;
  if (!payload.iat || payload.iat > nowSec + 300) return null;

  const jwk = await getGoogleJwk(header.kid);
  if (!jwk) return null;

  try {
    const key = await crypto.subtle.importKey(
      'jwk',
      jwk,
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['verify']
    );
    const sigBytes = base64UrlToUint8Array(parts[2]);
    const dataBytes = new TextEncoder().encode(`${parts[0]}.${parts[1]}`);
    const valid = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, sigBytes, dataBytes);
    if (!valid) return null;

    const signInProvider = payload.firebase?.sign_in_provider;
    const provider: 'apple' | 'google' | undefined =
      signInProvider === 'apple.com'
        ? 'apple'
        : signInProvider === 'google.com'
          ? 'google'
          : undefined;

    return {
      uid: payload.sub,
      name: payload.name,
      picture: payload.picture,
      provider,
    };
  } catch {
    return null;
  }
}
