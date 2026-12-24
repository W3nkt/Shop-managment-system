import { expect, test } from 'vitest';
import { EXPO_ADDRESS, sendExpo } from '../src/expopush';

const message = { title: 'T', body: 'B', url: '/#/cod', tag: 'late-cod' };
const to = (n: number) => ({ endpoint: `expo:ExponentPushToken[abcdefghij${n}]`, message });

test('each answer goes to its own device', async () => {
  let sent: { to: string; data: unknown }[] = [];
  const r = await sendExpo([to(1), to(2), to(3)], (async (_u: unknown, i: RequestInit) => {
    sent = JSON.parse(i.body as string);
    return Response.json({ data: [{ status: 'ok' }, { status: 'error', details: { error: 'DeviceNotRegistered' } }, { status: 'error', details: { error: 'MessageRateExceeded' } }] });
  }) as typeof fetch);
  expect(r).toEqual(['ok', 'gone', 'failed']);
  expect(sent[0]).toMatchObject({ to: 'ExponentPushToken[abcdefghij1]', data: { url: '/#/cod' } });
});
test('100 at a time, and an outage forgets nobody', async () => {
  const sizes: number[] = [];
  const r = await sendExpo(Array.from({ length: 150 }, (_, n) => to(n)), (async (_u: unknown, i: RequestInit) => {
    const n = JSON.parse(i.body as string).length; sizes.push(n);
    if (n === 50) throw new Error('down');
    return Response.json({ data: Array(n).fill({ status: 'ok' }) });
  }) as typeof fetch);
  expect(sizes).toEqual([100, 50]);
  expect(r.filter((x) => x === 'ok')).toHaveLength(100);
  expect(r).not.toContain('gone');
});
test('only real tokens', () => {
  expect(EXPO_ADDRESS.test('expo:ExponentPushToken[abcDEF123_-abcDEF1234]')).toBe(true);
  for (const bad of ['expo:x', 'ExponentPushToken[abcdefghijk]', 'https://evil.com', 'expo:ExponentPushToken[abc]']) expect(EXPO_ADDRESS.test(bad)).toBe(false);
});
