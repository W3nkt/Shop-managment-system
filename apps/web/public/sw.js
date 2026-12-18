// Minimal service worker so the app can be installed on a phone's home screen.
// It does not cache data: stock numbers must always be live.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => {});
