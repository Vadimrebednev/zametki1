/*
 * Service Worker для приложения «Мои заметки».
 *
 * Что делает:
 *  1. При установке кэширует index.html, manifest.json и иконки.
 *  2. Отдаёт файлы из кэша (стратегия «сначала кэш»), а при отсутствии
 *     сети подстрахует страницу сохранённым index.html,
 *     поэтому приложение открывается и работает без интернета.
 *  3. При смене версии (константа CACHE_VERSION) старый кэш удаляется,
 *     а новые файлы загружаются заново.
 */

'use strict';

// Версию нужно менять, когда меняются файлы приложения,
// иначе браузер продолжит отдавать старые файлы из кэша.
const CACHE_VERSION = 'v1';
const CACHE_NAME = 'notes-pwa-' + CACHE_VERSION;

// Файлы, которые нужны для работы офлайн
const APP_SHELL = [
  './',
  './index.html',
  './manifest.json',
  './icons/icon.svg',
  './icons/icon-maskable.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png'
];

// ---------- Установка: складываем файлы в кэш ----------
self.addEventListener('install', event => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      // addAll загружает все файлы сразу; если хотя бы один недоступен,
      // установка не пройдёт — поэтому пути должны быть точными.
      .then(cache => cache.addAll(APP_SHELL))
      // Новый Service Worker активируется сразу, не дожидаясь закрытия вкладок
      .then(() => self.skipWaiting())
  );
});

// ---------- Активация: удаляем кэши прошлых версий ----------
self.addEventListener('activate', event => {
  event.waitUntil(
    caches
      .keys()
      .then(keys =>
        Promise.all(
          keys
            .filter(key => key !== CACHE_NAME)
            .map(key => caches.delete(key))
        )
      )
      .then(() => self.clients.claim()) // сразу берём открытые страницы под контроль
  );
});

// ---------- Запросы: сначала кэш, потом сеть ----------
self.addEventListener('fetch', event => {
  const request = event.request;

  // Нас интересуют только GET-запросы
  if (request.method !== 'GET') return;

  // Запрос самой страницы (переход по адресу или перезагрузка).
  // Если сети нет — отдаём сохранённый index.html, чтобы приложение открылось.
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).catch(() =>
        caches.match('./index.html').then(cached => cached || Response.error())
      )
    );
    return;
  }

  // Остальные файлы (иконки, манифест, скрипты): сначала ищем в кэше,
  // а если там нет — идём в сеть и попутно кладём ответ в кэш.
  event.respondWith(
    caches.match(request).then(cached => {
      if (cached) return cached;

      return fetch(request).then(response => {
        // Кэшируем только успешные ответы своего источника
        if (response && response.ok && response.type === 'basic') {
          const copy = response.clone();
          caches.open(CACHE_NAME).then(cache => cache.put(request, copy));
        }
        return response;
      });
    })
  );
});
