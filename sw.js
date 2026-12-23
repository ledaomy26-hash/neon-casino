'use strict';

/*
  Офлайн-оболочка (PWA, 23.12.2026). Стратегия «сначала сеть»: свежая версия
  сайта приходит всегда, а без интернета открывается последняя сохранённая.
  Запросы к /api/ не кэшируются никогда — деньги и раунды только с сервера.
*/

const CACHE = 'neon-casino-v1';

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(['./', './index.html', './style.css', './manifest.webmanifest'])).catch(() => {}));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.includes('/api/')) return;
  event.respondWith(
    fetch(request).then((response) => {
      if (response.ok) {
        const copy = response.clone();
        caches.open(CACHE).then((cache) => cache.put(request, copy)).catch(() => {});
      }
      return response;
    }).catch(() => caches.match(request).then((hit) => hit || caches.match('./index.html')))
  );
});
