// The app's service worker: lets the app be installed on a phone's home screen,
// and shows the shop's notifications (late COD parcels).
// It does not cache data: stock numbers must always be live.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => {});

// A message from the server: { title, body, url, tag }.
self.addEventListener('push', (e) => {
  let m = {};
  try { m = e.data ? e.data.json() : {}; } catch { m = { body: e.data ? e.data.text() : '' }; }
  e.waitUntil(self.registration.showNotification(m.title || 'Touvang Shop', {
    body: m.body || '',
    tag: m.tag || undefined,
    renotify: !!m.tag,
    icon: '/apple-touch-icon.png',
    data: { url: m.url || '/' },
  }));
});

// A tap opens the app on the right screen (or brings it forward if it is open).
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || '/', self.location.origin);
  if (url.origin !== self.location.origin) return;
  e.waitUntil((async () => {
    const open = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const win = open.find((c) => new URL(c.url).origin === url.origin);
    if (win) {
      await win.focus();
      win.postMessage({ type: 'open', hash: url.hash });
      return;
    }
    await self.clients.openWindow(url.href);
  })());
});
