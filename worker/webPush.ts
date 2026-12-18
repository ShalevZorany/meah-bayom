/**
 * Zero-dependency Web Push (RFC 8291 aes128gcm + RFC 8292 VAPID ES256)
 * using only standard Web Crypto API (runs identically in Cloudflare Workers & Node).
 */

export function base64UrlEncode(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function base64UrlDecode(str: string): Uint8Array<ArrayBuffer> {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (str.length % 4)) % 4);
  const binary = atob(padded);
  const out = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function concatBytes(...arrays: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const total = arrays.reduce((sum, a) => sum + a.length, 0);
  const out = new Uint8Array(new ArrayBuffer(total));
  let offset = 0;
  for (const a of arrays) {
    out.set(a, offset);
    offset += a.length;
  }
  return out;
}

async function hmacSha256(keyBytes: Uint8Array<ArrayBuffer>, data: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  const key = await crypto.subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, data);
  return new Uint8Array(sig);
}

async function hkdfExtractAndExpand(
  salt: Uint8Array<ArrayBuffer>,
  ikm: Uint8Array<ArrayBuffer>,
  info: Uint8Array<ArrayBuffer>,
  length: number
): Promise<Uint8Array<ArrayBuffer>> {
  const prk = await hmacSha256(salt.length > 0 ? salt : new Uint8Array(new ArrayBuffer(32)), ikm);
  const t1 = await hmacSha256(prk, concatBytes(info, new Uint8Array([1])));
  return t1.slice(0, length);
}

function derToRawEcdsa(sig: Uint8Array): Uint8Array {
  if (sig.length === 64) return sig;
  if (sig[0] !== 0x30) throw new Error('Invalid DER signature');
  let offset = 2;
  if (sig[1] & 0x80) offset += sig[1] & 0x7f;
  if (sig[offset] !== 0x02) throw new Error('Invalid DER r');
  const rLen = sig[offset + 1];
  const rBytes = sig.slice(offset + 2, offset + 2 + rLen);
  offset += 2 + rLen;
  if (sig[offset] !== 0x02) throw new Error('Invalid DER s');
  const sLen = sig[offset + 1];
  const sBytes = sig.slice(offset + 2, offset + 2 + sLen);

  const out = new Uint8Array(64);
  const rTrim = rBytes.length > 32 ? rBytes.slice(rBytes.length - 32) : rBytes;
  const sTrim = sBytes.length > 32 ? sBytes.slice(sBytes.length - 32) : sBytes;
  out.set(rTrim, 32 - rTrim.length);
  out.set(sTrim, 64 - sTrim.length);
  return out;
}

export async function buildVapidJwt(
  endpoint: string,
  subject: string,
  vapidPublicKeyB64Url: string,
  vapidPrivateKeyB64Url: string
): Promise<string> {
  const audience = new URL(endpoint).origin;
  const exp = Math.floor(Date.now() / 1000) + 12 * 3600;
  const enc = new TextEncoder();

  const header = base64UrlEncode(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const payload = base64UrlEncode(enc.encode(JSON.stringify({ aud: audience, exp, sub: subject })));
  const unsigned = `${header}.${payload}`;

  const pubRaw = base64UrlDecode(vapidPublicKeyB64Url);
  if (pubRaw.length !== 65 || pubRaw[0] !== 0x04) {
    throw new Error('Invalid VAPID public key');
  }
  const x = base64UrlEncode(pubRaw.slice(1, 33));
  const y = base64UrlEncode(pubRaw.slice(33, 65));

  const privateKey = await crypto.subtle.importKey(
    'jwk',
    { kty: 'EC', crv: 'P-256', x, y, d: vapidPrivateKeyB64Url },
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign']
  );

  const sigBuf = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, privateKey, enc.encode(unsigned));
  const rawSig = derToRawEcdsa(new Uint8Array(sigBuf));
  return `${unsigned}.${base64UrlEncode(rawSig)}`;
}

export async function encryptWebPushPayload(
  payloadText: string,
  p256dhB64Url: string,
  authB64Url: string
): Promise<Uint8Array<ArrayBuffer>> {
  const uaPubBytes = base64UrlDecode(p256dhB64Url);
  const authSecret = base64UrlDecode(authB64Url);

  const uaPublicKey = await crypto.subtle.importKey(
    'raw',
    uaPubBytes,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    []
  );

  const asKeyPair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const asPubBytes = new Uint8Array(await crypto.subtle.exportKey('raw', asKeyPair.publicKey));
  const sharedSecret = new Uint8Array(
    await crypto.subtle.deriveBits({ name: 'ECDH', public: uaPublicKey }, asKeyPair.privateKey, 256)
  );

  const enc = new TextEncoder();
  const keyInfo = concatBytes(enc.encode('WebPush: info\0'), uaPubBytes, asPubBytes);
  const ikm = await hkdfExtractAndExpand(authSecret, sharedSecret, keyInfo, 32);

  const salt = crypto.getRandomValues(new Uint8Array(new ArrayBuffer(16)));
  const cek = await hkdfExtractAndExpand(salt, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdfExtractAndExpand(salt, ikm, enc.encode('Content-Encoding: nonce\0'), 12);

  const plaintext = concatBytes(enc.encode(payloadText), new Uint8Array([0x02]));
  const aesKey = await crypto.subtle.importKey('raw', cek, { name: 'AES-GCM' }, false, ['encrypt']);
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, aesKey, plaintext));

  const header = new Uint8Array(16 + 4 + 1 + asPubBytes.length);
  header.set(salt, 0);
  new DataView(header.buffer).setUint32(16, 4096, false);
  header[20] = asPubBytes.length;
  header.set(asPubBytes, 21);

  return concatBytes(header, ciphertext);
}

export async function sendWebPushNotification(params: {
  endpoint: string;
  p256dh: string;
  auth: string;
  payload: Record<string, unknown>;
  vapidPublicKey: string;
  vapidPrivateKey: string;
  subject: string;
}): Promise<{ ok: boolean; status: number; gone: boolean }> {
  const jwt = await buildVapidJwt(
    params.endpoint,
    params.subject,
    params.vapidPublicKey,
    params.vapidPrivateKey
  );
  const body = await encryptWebPushPayload(JSON.stringify(params.payload), params.p256dh, params.auth);

  const resp = await fetch(params.endpoint, {
    method: 'POST',
    headers: {
      Authorization: `vapid t=${jwt}, k=${params.vapidPublicKey}`,
      'Content-Encoding': 'aes128gcm',
      'Content-Type': 'application/octet-stream',
      TTL: '86400',
      Urgency: 'normal',
    },
    body,
  });

  await resp.body?.cancel();
  return {
    ok: resp.ok,
    status: resp.status,
    gone: resp.status === 404 || resp.status === 410,
  };
}
