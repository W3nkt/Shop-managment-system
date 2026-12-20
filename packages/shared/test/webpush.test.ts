import { describe, expect, it } from 'vitest';
import { b64u, encryptPush, localKeyFrom, PUSH_SERVICE, unb64u, vapidAuthorization } from '../src/webpush';

// RFC 8291, Appendix A: the worked example of an encrypted push message.
const RFC = {
  plaintext: 'V2hlbiBJIGdyb3cgdXAsIEkgd2FudCB0byBiZSBhIHdhdGVybWVsb24',
  asPrivate: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw',
  asPublic: 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8',
  uaPublic: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
  auth: 'BTBZMqHH6r4Tts7J_aSIgg',
  salt: 'DGv6ra1nlYgDCS1FRnbzlw',
  message:
    'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN',
};

describe('web push', () => {
  it('encrypts exactly as the RFC 8291 example', async () => {
    const local = await localKeyFrom(RFC.asPrivate, RFC.asPublic);
    const body = await encryptPush({ p256dh: RFC.uaPublic, auth: RFC.auth }, unb64u(RFC.plaintext), { local, salt: unb64u(RFC.salt) });
    expect(b64u(body)).toBe(RFC.message);
  });

  it('signs a VAPID token the public key verifies', async () => {
    const pair = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])) as CryptoKeyPair;
    const jwk = await crypto.subtle.exportKey('jwk', pair.privateKey);
    const publicKey = b64u(await crypto.subtle.exportKey('raw', pair.publicKey) as ArrayBuffer);
    const header = await vapidAuthorization('https://fcm.googleapis.com/fcm/send/abc', { publicKey, privateKey: jwk.d!, subject: 'https://shop.example' }, 0);
    const m = /^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/.exec(header)!;
    expect(m[4]).toBe(publicKey);
    const claims = JSON.parse(new TextDecoder().decode(unb64u(m[2])));
    expect(claims).toEqual({ aud: 'https://fcm.googleapis.com', exp: 12 * 3600, sub: 'https://shop.example' });
    const ok = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pair.publicKey, unb64u(m[3]) as BufferSource,
                                          new TextEncoder().encode(`${m[1]}.${m[2]}`));
    expect(ok).toBe(true);
  });

  it('only posts to the browsers’ push services', () => {
    expect(PUSH_SERVICE.test('https://fcm.googleapis.com/fcm/send/x')).toBe(true);
    expect(PUSH_SERVICE.test('https://updates.push.services.mozilla.com/wpush/v2/x')).toBe(true);
    expect(PUSH_SERVICE.test('https://web.push.apple.com/x')).toBe(true);
    expect(PUSH_SERVICE.test('https://wns2-par02p.notify.windows.com/w/?token=x')).toBe(true);
    expect(PUSH_SERVICE.test('https://evil.example.com/fcm.googleapis.com/')).toBe(false);
    expect(PUSH_SERVICE.test('https://fcm.googleapis.com.evil.com/x')).toBe(false);
  });
});
