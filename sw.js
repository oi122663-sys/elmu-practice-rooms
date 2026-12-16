/* 엘뮤 연습실 예약 앱의 서비스 워커.
 * 하는 일: (1) 화면 파일을 보관해 두어 앱이 빨리 열리고, 인터넷이 끊겨도 화면은 뜨게 한다.
 *          (2) 알림을 누르면 앱 화면으로 데려온다.
 * 예약 데이터와 로그인 요청에는 손대지 않는다. 그건 언제나 인터넷으로 바로 간다. */
'use strict';
const V = 'elmu-v21';
const SHELL = ['./', 'admin.html', 'config.js', 'store.js?v=21', 'app.js?v=21', 'admin-page.js?v=21', 'lesson-photo.js?v=21', 'logo.png',
  'manifest.webmanifest', 'admin.webmanifest', 'icons/icon-192.png', 'icons/admin-icon-192.png'];
const SDK = 'https://www.gstatic.com/firebasejs/';
const FONT_HOSTS = ['fonts.googleapis.com', 'fonts.gstatic.com'];

self.addEventListener('install', e => {
  self.skipWaiting();
  /* 하나라도 못 받아도 설치는 끝낸다: 보관은 덤이다 */
  e.waitUntil(caches.open(V).then(c => Promise.all(SHELL.map(u => c.add(new Request(u, { cache: 'reload' })).catch(() => null)))));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('elmu-') && k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
const keep = (req, res) => {
  if (res && (res.ok || res.type === 'opaque')) { const copy = res.clone(); caches.open(V).then(c => c.put(req, copy)).catch(() => {}); }
  return res;
};
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  let url;
  try { url = new URL(req.url); } catch (err) { return; }
  if (url.origin === self.location.origin) {
    /* 우리 화면 파일: 새것을 먼저 받고, 인터넷이 안 되면 보관해 둔 것을 쓴다 */
    e.respondWith(fetch(req).then(res => keep(req, res)).catch(() =>
      caches.match(req).then(hit => hit || caches.match(req, { ignoreSearch: true })).then(hit => hit || (req.mode === 'navigate' ? caches.match('./') : undefined)).then(hit => hit || Response.error())));
    return;
  }
  if (req.url.startsWith(SDK)) {
    /* 버전이 주소에 박힌 파일이라 한 번 받으면 바뀌지 않는다 */
    e.respondWith(caches.match(req).then(hit => hit || fetch(req).then(res => keep(req, res))));
    return;
  }
  if (FONT_HOSTS.includes(url.hostname)) {
    e.respondWith(caches.match(req).then(hit => {
      const fresh = fetch(req).then(res => keep(req, res)).catch(() => hit || Response.error());
      return hit || fresh;
    }));
  }
  /* 그 밖(예약 데이터베이스, 로그인)은 그대로 둔다 */
});
/* 앱이 꺼져 있을 때 온 소식을 알림으로 띄운다. 글은 보내는 쪽이 정하고, 누르면 갈 곳은 두 화면 중 하나뿐이다. */
self.addEventListener('push', e => {
  let d = {};
  try { const p = e.data ? e.data.json() : {}; d = (p && (p.data || p.notification)) || {}; } catch (err) { d = {}; }
  const admin = d.url === 'admin.html';
  const title = typeof d.title === 'string' && d.title ? d.title.slice(0, 60) : '엘뮤 연습실 알림';
  const body = typeof d.body === 'string' && d.body ? d.body.slice(0, 200) : '새 소식이 있어요. 앱을 열어 확인해 주세요.';
  const tag = typeof d.tag === 'string' && d.tag ? d.tag.slice(0, 80) : 'elmu-note';
  e.waitUntil(self.registration.showNotification(title, { body, tag, lang: 'ko', renotify: true,
    icon: admin ? 'icons/admin-icon-192.png' : 'icons/icon-192.png', data: { url: admin ? 'admin.html' : './' } }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const want = (e.notification.data && e.notification.data.url) || './';
  const target = new URL(want, self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    const same = list.find(c => c.url.split('?')[0].split('#')[0] === target.split('?')[0]);
    if (same && 'focus' in same) return same.focus();
    return self.clients.openWindow(target);
  }));
});
