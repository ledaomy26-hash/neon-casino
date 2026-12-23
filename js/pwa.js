'use strict';

/*
  Установка как приложение: офлайн-оболочка работает только по https и на localhost.
  Вынесено из index.html в файл: политика источников сервера запрещает встроенные скрипты.
*/
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}
