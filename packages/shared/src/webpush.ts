// Web push with nothing but WebCrypto, so it runs in a Cloudflare Worker:
// the message is encrypted for the browser (RFC 8291, aes128gcm) and the
// request is signed with the server's VAPID key (RFC 8292).

export interface PushTarget {
  endpoint: string;
  p256dh: string; // the browser's public key, base64url
  auth: string; // the browser's auth secret, base64url
}

export interface VapidKeys {
  publicKey: string; // base64url, 65 bytes uncompressed P-256 point
  privateKey: string; // base64url, the 32-byte private scalar
  subject: string; // https://… or mailto:…, for the push service to reach the sender
}

/** Only these services get our requests (the browsers' push servers). */
export const PUSH_SERVICE =
  /^https:\/\/(fcm\.googleapis\.com|([a-z0-9-]+\.)*push\.services\.mozilla\.com|([a-z0-9-]+\.)*push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)\//;

const text = new TextEncoder();
const RECORD_SIZE = 4096;

export function b64u(bytes: ArrayBuffer | Uint8Array): string {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let s = '';
  for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function unb64u(s: string): Uint8Array {
  const t = s.replace(/-/g, '+').replace(/_/g, '/').replace(/=+$/, '');
  const raw = atob(t + '='.repeat((4 - (t.length % 4)) % 4));
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

async function hkdf(salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, bytes: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', ikm as BufferSource, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt: salt as BufferSource, info: info as BufferSource }, key, bytes * 8));
}

/** A P-256 private key from its scalar and public point (WebCrypto imports private EC keys as JWK only). */
function ecJwk(privateKey: string, publicRaw: Uint8Array): JsonWebKey {
  return { kty: 'EC', crv: 'P-256', d: privateKey, x: b64u(publicRaw.slice(1, 33)), y: b64u(publicRaw.slice(33, 65)), ext: true };
}

/** The sender's one-off ECDH key (fixed only in tests). */
export interface LocalKey { privateKey: CryptoKey; publicRaw: Uint8Array }

export async function localKeyFrom(privateKey: string, publicKey: string): Promise<LocalKey> {
  const publicRaw = unb64u(publicKey);
  const key = await crypto.subtle.importKey('jwk', ecJwk(privateKey, publicRaw), { name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']);
  return { privateKey: key, publicRaw };
}

async function newLocalKey(): Promise<LocalKey> {
  const pair = (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])) as CryptoKeyPair;
  return { privateKey: pair.privateKey, publicRaw: new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey) as ArrayBuffer) };
}

/** The body of a push message: header (salt, record size, our key) and one encrypted record. */
export async function encryptPush(target: Pick<PushTarget, 'p256dh' | 'auth'>, plaintext: Uint8Array,
                                  fixed?: { local: LocalKey; salt: Uint8Array }): Promise<Uint8Array> {
  if (plaintext.length > RECORD_SIZE - 17 - 100) throw new Error('push message too long');
  const uaPublic = unb64u(target.p256dh);
  const authSecret = unb64u(target.auth);
  const local = fixed?.local ?? await newLocalKey();
  const salt = fixed?.salt ?? crypto.getRandomValues(new Uint8Array(16));

  const ua = await crypto.subtle.importKey('raw', uaPublic as BufferSource, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  // (Workers' types spell the field "$public"; the runtime, like browsers, takes "public".)
  const ecdh = { name: 'ECDH', public: ua } as unknown as Parameters<typeof crypto.subtle.deriveBits>[0];
  const shared = new Uint8Array(await crypto.subtle.deriveBits(ecdh, local.privateKey, 256));
  const ikm = await hkdf(authSecret, shared, concat(text.encode('WebPush: info\0'), uaPublic, local.publicRaw), 32);
  const cek = await hkdf(salt, ikm, text.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, text.encode('Content-Encoding: nonce\0'), 12);

  const key = await crypto.subtle.importKey('raw', cek as BufferSource, 'AES-GCM', false, ['encrypt']);
  // One record, the last: the content, then the delimiter 0x02, no padding.
  const record = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce as BufferSource }, key,
                                                            concat(plaintext, new Uint8Array([2])) as BufferSource));
  const header = new Uint8Array(16 + 4 + 1);
  header.set(salt, 0);
  new DataView(header.buffer).setUint32(16, RECORD_SIZE);
  header[20] = local.publicRaw.length;
  return concat(header, local.publicRaw, record);
}

/** Authorization header value: a JWT for the push service's origin, signed with the VAPID key. */
export async function vapidAuthorization(endpoint: string, vapid: VapidKeys, now = Date.now()): Promise<string> {
  const head = b64u(text.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const claims = b64u(text.encode(JSON.stringify({
    aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: vapid.subject,
  })));
  const key = await crypto.subtle.importKey('jwk', ecJwk(vapid.privateKey, unb64u(vapid.publicKey)),
                                            { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  // WebCrypto signs ECDSA as r‖s (64 bytes), which is what a JWT wants.
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, text.encode(`${head}.${claims}`) as BufferSource);
  return `vapid t=${head}.${claims}.${b64u(sig)}, k=${vapid.publicKey}`;
}

/**
 * Send one message. Returns the push service's HTTP status: 201 sent; 404 or
 * 410 means the browser is gone (forget it); anything else, try again later.
 */
export async function sendPush(target: PushTarget, message: unknown, vapid: VapidKeys,
                               opts: { ttl?: number; topic?: string; urgency?: 'normal' | 'high' } = {}): Promise<number> {
  if (!PUSH_SERVICE.test(target.endpoint)) return 400;
  const body = await encryptPush(target, text.encode(JSON.stringify(message)));
  const res = await fetch(target.endpoint, {
    method: 'POST',
    headers: {
      authorization: await vapidAuthorization(target.endpoint, vapid),
      'content-encoding': 'aes128gcm',
      'content-type': 'application/octet-stream',
      ttl: String(opts.ttl ?? 24 * 3600),
      urgency: opts.urgency ?? 'normal',
      ...(opts.topic ? { topic: opts.topic } : {}),
    },
    body: body as BodyInit,
  });
  await res.body?.cancel();
  return res.status;
}
