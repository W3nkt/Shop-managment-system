import { b64u, unb64u, type Lang } from '@stock/shared';
import { api } from './supabase';

// Notifications on this device (web push). The browser keeps the subscription;
// the server keeps its address for the signed-in person.

export type PushState = 'unsupported' | 'needs-install' | 'denied' | 'off' | 'on';

const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const isIos = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const installed = () => matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;

/** The service worker, or null if it is not running (within a few seconds). */
async function worker(): Promise<ServiceWorkerRegistration | null> {
  return Promise.race([navigator.serviceWorker.ready, new Promise<null>((r) => setTimeout(() => r(null), 4000))]);
}

export async function pushState(): Promise<PushState> {
  // iPhone and iPad only allow notifications to an app added to the Home Screen.
  if (!supported()) return isIos() && !installed() ? 'needs-install' : 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  const reg = await worker();
  if (!reg) return 'unsupported';
  const sub = await reg.pushManager.getSubscription();
  return sub && Notification.permission === 'granted' ? 'on' : 'off';
}

const sameKey = (sub: PushSubscription, key: string) => {
  const k = sub.options.applicationServerKey;
  return !!k && b64u(k) === key;
};

function payload(sub: PushSubscription, lang: Lang) {
  const j = sub.toJSON();
  return { endpoint: sub.endpoint, keys: { p256dh: j.keys?.p256dh ?? '', auth: j.keys?.auth ?? '' }, lang };
}

/** Asks for permission (if needed), subscribes and tells the server. */
export async function enablePush(lang: Lang): Promise<'on' | 'denied' | 'not-ready'> {
  const perm = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
  if (perm !== 'granted') return 'denied';
  const { key } = await api.pushKey();
  const reg = await worker();
  if (!key || !reg) return 'not-ready';
  let sub = await reg.pushManager.getSubscription();
  if (sub && !sameKey(sub, key)) { await sub.unsubscribe(); sub = null; }
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: unb64u(key) as BufferSource });
  await api.pushSubscribe(payload(sub, lang));
  return 'on';
}

export async function disablePush() {
  const reg = await worker();
  const sub = await reg?.pushManager.getSubscription();
  if (!sub) return;
  await api.pushUnsubscribe(sub.endpoint).catch(() => {});
  await sub.unsubscribe();
}

/**
 * On each start: a browser that has notifications on tells the server again, so
 * it follows the person signed in now and their language, and moves to a new
 * server key if the key changed. Quiet: never asks for anything.
 */
export async function syncPush(lang: Lang) {
  if (!supported() || Notification.permission !== 'granted') return;
  const reg = await worker();
  const sub = await reg?.pushManager.getSubscription();
  if (!reg || !sub) return;
  const { key } = await api.pushKey();
  if (!key) return;
  if (sameKey(sub, key)) {
    await api.pushSubscribe(payload(sub, lang));
    return;
  }
  await sub.unsubscribe();
  const fresh = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: unb64u(key) as BufferSource });
  await api.pushSubscribe(payload(fresh, lang));
}
