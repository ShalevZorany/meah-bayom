import { describe, expect, it } from 'vitest';
import {
  base64UrlDecode,
  base64UrlEncode,
  buildVapidJwt,
  encryptWebPushPayload,
} from '../../worker/webPush';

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
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, data));
}

async function hkdfExpand(
  salt: Uint8Array<ArrayBuffer>,
  ikm: Uint8Array<ArrayBuffer>,
  info: Uint8Array<ArrayBuffer>,
  len: number
): Promise<Uint8Array<ArrayBuffer>> {
  const prk = await hmacSha256(salt, ikm);
  const t1 = await hmacSha256(prk, concatBytes(info, new Uint8Array([1])));
  return t1.slice(0, len);
}

describe('Web Push VAPID & aes128gcm encryption', () => {
  it('builds a valid ES256 VAPID JWT verifiable by Web Crypto', async () => {
    const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
    const jwk = await crypto.subtle.exportKey('jwk', kp.privateKey);
    const pubRaw = new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey));
    const pubB64 = base64UrlEncode(pubRaw);

    const jwt = await buildVapidJwt(
      'https://web.push.apple.com/QSomeEndpoint',
      'mailto:alerts@hamishimbayom.il',
      pubB64,
      jwk.d!
    );

    const parts = jwt.split('.');
    expect(parts).toHaveLength(3);
    const payload = JSON.parse(new TextDecoder().decode(base64UrlDecode(parts[1])));
    expect(payload.aud).toBe('https://web.push.apple.com');
    expect(payload.sub).toBe('mailto:alerts@hamishimbayom.il');

    const rawSig = base64UrlDecode(parts[2]);
    expect(rawSig).toHaveLength(64);
    const verified = await crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      kp.publicKey,
      rawSig,
      new TextEncoder().encode(`${parts[0]}.${parts[1]}`)
    );
    expect(verified).toBe(true);
  });

  it('encrypts and decrypts an aes128gcm Web Push payload roundtrip', async () => {
    const uaKp = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
    const uaPubRaw = new Uint8Array(await crypto.subtle.exportKey('raw', uaKp.publicKey));
    const authSecret = crypto.getRandomValues(new Uint8Array(16));

    const message = JSON.stringify({ title: 'נהלים הרצפלד', body: 'תזכורת יומית למשחק!' });
    const encrypted = await encryptWebPushPayload(
      message,
      base64UrlEncode(uaPubRaw),
      base64UrlEncode(authSecret)
    );

    // Parse RFC 8188 / RFC 8291 header
    const salt = encrypted.slice(0, 16);
    const rs = new DataView(encrypted.buffer, encrypted.byteOffset).getUint32(16, false);
    const idLen = encrypted[20];
    expect(rs).toBe(4096);
    expect(idLen).toBe(65);
    const asPubRaw = encrypted.slice(21, 21 + idLen);
    const ciphertext = encrypted.slice(21 + idLen);

    const asPubKey = await crypto.subtle.importKey('raw', asPubRaw, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
    const sharedSecret = new Uint8Array(
      await crypto.subtle.deriveBits({ name: 'ECDH', public: asPubKey }, uaKp.privateKey, 256)
    );

    const enc = new TextEncoder();
    const ikm = await hkdfExpand(authSecret, sharedSecret, concatBytes(enc.encode('WebPush: info\0'), uaPubRaw, asPubRaw), 32);
    const cek = await hkdfExpand(salt, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16);
    const nonce = await hkdfExpand(salt, ikm, enc.encode('Content-Encoding: nonce\0'), 12);

    const aesKey = await crypto.subtle.importKey('raw', cek, { name: 'AES-GCM' }, false, ['decrypt']);
    const decryptedWithPad = new Uint8Array(
      await crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce }, aesKey, ciphertext)
    );
    expect(decryptedWithPad[decryptedWithPad.length - 1]).toBe(0x02);
    const decoded = new TextDecoder().decode(decryptedWithPad.slice(0, -1));
    expect(decoded).toBe(message);
  });
});
