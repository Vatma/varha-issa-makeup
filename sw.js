// Service Worker — غيّري رقم النسخة عند كل تحديث كبير لإجبار تحديث الملفات
const VERSION = 'v4';
const CACHE = `varha-${VERSION}`;
const SHELL = [
  './', 'index.html', 'admin.html', 'style.css', 'app.js', 'admin.js', 'config.js',
  'manifest.json', 'admin.webmanifest', 'icons/icon.svg', 'icons/icon-192.png',
];
const CDN = 'https://cdn.jsdelivr.net/';

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // مكتبة Supabase بنسخة مثبتة: من الكاش أولاً
  if (req.url.startsWith(CDN)) {
    e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
      return res;
    })));
    return;
  }

  // ملفات الموقع: من الشبكة أولاً (لتظهر التحديثات فوراً) ثم الكاش عند انقطاع الاتصال
  // طلبات Supabase والفيديوهات لا تمر من هنا ولا تُخزَّن
  if (url.origin !== location.origin) return;
  e.respondWith(
    fetch(req).then((res) => {
      if (res.ok && res.type === 'basic') { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
      return res;
    }).catch(() => caches.match(req, { ignoreSearch: true }).then((hit) => hit || caches.match('index.html'))),
  );
});
