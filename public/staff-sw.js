// Retire the old platform worker. The independent PWA owns its own origin/cache.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys
    .filter(key => key.startsWith("mizino-staff-offline-"))
    .map(key => caches.delete(key)))).then(() => self.registration.unregister()));
});
