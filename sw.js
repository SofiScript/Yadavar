/* یادآور PWA — سرویس‌ورکر: کش آفلاین، اعلان‌های سروری (Web Push) و کلیک روی اعلان */
const VERSION = 'yadam-v1.2.0';
const CACHE = `${VERSION}-shell`;
const PRECACHE = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/app.css',
  './js/app.js',
  './js/store.js',
  './js/autobackup.js',
  './js/icons.js',
  './js/notify.js',
  './js/core/jalali.js',
  './js/core/persian.js',
  './js/core/parser.js',
  './js/core/recurrence.js',
  './fonts/vazirmatn_regular.ttf',
  './fonts/vazirmatn_medium.ttf',
  './fonts/vazirmatn_bold.ttf',
  './icons/favicon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png',
  './icons/badge-96.png',
  './icons/splash-1170x2532.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then(async (cache) => {
      // اگر یکی از فایل‌های تزئینی (مثل splash) نبود، نصب کل کش شکست نخورد.
      await Promise.all(PRECACHE.map(async (url) => {
        try {
          const res = await fetch(new Request(url, { cache: 'reload' }));
          if (res && res.ok) await cache.put(url, res);
        } catch (_) { /* آفلاین بودن هنگام نصب اشکالی ندارد */ }
      }));
    }).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // درخواست‌های ناوبری: اول کش (تجربهٔ آنی و آفلاین)، در پس‌زمینه تازه‌سازی.
  if (req.mode === 'navigate') {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      const cached = (await cache.match('./index.html')) || (await cache.match('./'));
      if (cached) {
        event.waitUntil(refresh(cache, './index.html', req).catch(() => {}));
        return cached;
      }
      try {
        const res = await fetch(req);
        if (res && res.ok) cache.put('./index.html', res.clone()).catch(() => {});
        return res;
      } catch (_) {
        return new Response(
          '<!doctype html><html lang="fa" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>یادآور</title><body style="font-family:Tahoma,sans-serif;text-align:center;padding:3rem 1.5rem;background:#F8F4EC;color:#1B2A2A"><h1>یادآور آفلاین است</h1><p>برای اولین بار به اینترنت وصل شو تا برنامه ذخیره شود.</p></body></html>',
          { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
        );
      }
    })());
    return;
  }

  // دارایی‌های ثابت: کش اول + به‌روزرسانی در پس‌زمینه (stale-while-revalidate).
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const cached = await cache.match(req, { ignoreSearch: true });
    if (cached) {
      event.waitUntil(refresh(cache, req, req).catch(() => {}));
      return cached;
    }
    try {
      const res = await fetch(req);
      if (res && res.ok && res.type === 'basic') cache.put(req, res.clone()).catch(() => {});
      return res;
    } catch (_) {
      if (req.destination === 'font') {
        const font = await cache.match('./fonts/vazirmatn_regular.ttf');
        if (font) return font;
      }
      return new Response('', { status: 504, statusText: 'Offline' });
    }
  })());
});

async function refresh(cache, key, req) {
  try {
    const res = await fetch(req, { cache: 'no-cache' });
    if (res && res.ok && res.type === 'basic') await cache.put(key, res.clone());
  } catch (_) { /* آفلاین */ }
}

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'skip-waiting') self.skipWaiting();
  if (event.data && event.data.type === 'show-due') {
    event.waitUntil((async () => {
      const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      clients.forEach((c) => c.postMessage({ type: 'show-due' }));
    })());
  }
});

// ---------- Web Push (اختیاری؛ سرور push/ را ببین) ----------
self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch (_) {
    data = { body: event.data ? event.data.text() : '' };
  }
  const title = data.title || 'یادآور';
  const body = data.body || '';
  const tag = data.tag || data.key || 'yadam-reminder';
  const options = {
    body,
    dir: 'rtl',
    lang: 'fa',
    icon: './icons/icon-192.png',
    badge: './icons/badge-96.png',
    tag,
    renotify: true,
    timestamp: data.dueAt || Date.now(),
    data: { url: data.url || './?source=push', reminderId: data.reminderId || null, dueAt: data.dueAt || null, tag },
    actions: [
      { action: 'done', title: 'انجام شد' },
      { action: 'snooze', title: '۱۰ دقیقه دیگر' },
    ],
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  const notification = event.notification;
  const data = notification.data || {};
  const action = event.action || 'open';
  notification.close();

  event.waitUntil((async () => {
    if (action === 'done' || action === 'snooze') {
      // نتیجهٔ دکمه‌های اعلان به صفحهٔ باز برنامه فرستاده می‌شود تا در حافظه ثبت شود.
      const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const msg = { type: 'notification-action', action, reminderId: data.reminderId, dueAt: data.dueAt, tag: notification.tag };
      if (clients.length) {
        clients.forEach((c) => c.postMessage(msg));
        if ('focus' in clients[0]) await clients[0].focus();
        return;
      }
    }
    const target = new URL(data.url || './', self.location).href;
    const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of clients) {
      if (new URL(c.url).origin === self.location.origin) {
        c.postMessage({ type: 'notification-action', action, reminderId: data.reminderId, dueAt: data.dueAt, tag: notification.tag });
        if ('focus' in c) return c.focus();
      }
    }
    if (self.clients.openWindow) {
      const url = new URL(target);
      if (action === 'snooze') url.searchParams.set('snooze', '10');
      if (action === 'done') url.searchParams.set('done', '1');
      if (data.reminderId) url.searchParams.set('rid', String(data.reminderId));
      const tag = notification.tag || data.tag || '';
      if (tag) url.searchParams.set('tag', tag);
      return self.clients.openWindow(url.href);
    }
  })());
});

self.addEventListener('pushsubscriptionchange', (event) => {
  // اشتراک تازه را دوباره به سرور بفرستد؛ آدرس سرور در IndexedDB ذخیره نشده، پس صفحه در صورت باز بودن همگام‌سازی می‌کند.
  event.waitUntil((async () => {
    const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    clients.forEach((c) => c.postMessage({ type: 'push-resubscribe' }));
  })());
});
