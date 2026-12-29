// 두 겹 공책 서비스 워커: 앱 껍데기를 담아 두고 인터넷 없이도 연다. 아이 글은 여기로 오가지 않는다(IndexedDB에만).
// 고칠 때마다 VERSION을 올리면 옛 캐시를 지운다. 경로는 모두 상대 경로(하위 경로 배포에서도 동작).
const VERSION = 'tln-2026-12-29-2';
const SHELL = [
  './', './index.html', './style.css', './manifest.webmanifest',
  './icons/icon.svg', './icons/icon-192.png', './icons/icon-512.png', './icons/profile-caricature.jpg',
  './js/main.js', './js/diff.js', './js/features.js', './js/layers.js', './js/segments.js',
  './js/chartdata.js', './js/chart.js', './js/spread.js', './js/sound.js', './js/storage.js', './js/samples.js', './js/tilt.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('tln-') && k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (req.mode === 'navigate') {
    // 화면은 네트워크 먼저(새 판), 안 되면 담아 둔 index.html
    event.respondWith(
      fetch(req).then((res) => {
        if (res.ok && /\/(index\.html)?$/.test(url.pathname)) {
          const copy = res.clone();
          caches.open(VERSION).then((c) => c.put('./index.html', copy)).catch(() => {});
        }
        return res;
      }).catch(() => caches.match('./index.html')),
    );
    return;
  }
  // 나머지: 담아 둔 것 먼저, 없으면 네트워크(받은 것은 담아 둔다)
  event.respondWith(
    caches.match(req, { ignoreSearch: true }).then((hit) => hit || fetch(req).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(req, copy)).catch(() => {}); }
      return res;
    })),
  );
});
