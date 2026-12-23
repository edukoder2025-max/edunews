/* Private admin PWA worker. Deliberately does not cache HTML, API responses, or user data. */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  // Network-only: a disconnected device sees no stale/private review queue.
  event.respondWith(fetch(request));
});
