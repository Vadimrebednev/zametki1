/*
 * Service Worker для приложения «Мои заметки» (версия 2).
 *
 * Стратегия: cache-first с обновлением (stale-while-revalidate для файлов).
 *  1. При установке складываем в кэш оболочку приложения.
 *  2. На запрос сначала отдаём копию из кэша, а параллельно обновляем её из сети.
 *  3. Для переходов по страницам при отсутствии сети отдаём сохранённый index.html.
 *  4. При смене CACHE_VERSION удаляем старые кэши.
 */

'use strict';

// Версия кэша задана требованием
const CACHE_VERSION = 'notes-v2';
const CACHE_NAME = CACHE_VERSION;

// Файлы оболочки приложения (пути относительные — для GitHub Pages в подпапке)
const APP_SHELL = [
  './',
  './index.html',
  './manifest.json',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png'
];

// ---------- Установка ----------
self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      // cache.addAll прерывает установку, если хотя бы один файл недоступен
      .then(cache => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting()) // активируемся без ожидания закрытия вкладок
      .catch(err => console.warn('SW: не удалось закэшировать оболочку:', err))
  );
});

// ---------- Активация: чистим кэши прошлых версий ----------
self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(
        keys
          .filter(key => key !== CACHE_NAME)
          .map(key => caches.delete(key))
      ))
      .then(() => self.clients.claim()) // сразу берём открытые вкладки под контроль
  );
});

// ---------- Запросы ----------
self.addEventListener('fetch', event => {
  const request = event.request;

  // Обрабатываем только GET
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // Не трогаем сторонние источники (на случай вставки внешних ресурсов)
  if (url.origin !== self.location.origin) return;

  // Навигация (открытие/перезагрузка страницы):
  // сначала сеть, при ошибке — кэш, чтобы приложение открылось офлайн.
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then(response => {
          const copy = response.clone();
          caches.open(CACHE_NAME).then(cache => cache.put(request, copy)).catch(() => {});
          return response;
        })
        .catch(() =>
          caches.match(request)
            .then(hit => hit || caches.match('./index.html'))
            .then(hit => hit || Response.error())
        )
    );
    return;
  }

  // Остальные файлы: сначала кэш, затем сеть с обновлением кэша
  // (stale-while-revalidate: быстро отдаём старое, а свежее подтягиваем фоном).
  event.respondWith(
    caches.match(request).then(cached => {
      const network = fetch(request)
        .then(response => {
          // Кэшируем только успешные ответы своего источника
          if (response && response.ok && response.type === 'basic') {
            const copy = response.clone();
            caches.open(CACHE_NAME)
              .then(cache => cache.put(request, copy))
              .catch(() => {});
          }
          return response;
        })
        .catch(() => null);

      // Есть в кэше — отдаём сразу, а сеть обновит копию в фоне
      if (cached) return cached;

      // Нет в кэше — ждём сеть, а если её нет, пробуем index.html как запасной вариант
      return network.then(response => response || caches.match('./index.html').then(hit => hit || Response.error()));
    })
  );
});
