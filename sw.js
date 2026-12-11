// 항상 최신 자료를 먼저 받고, 인터넷이 안 될 때만 저장본을 보여줌
const C = "jw-news-v16";
self.addEventListener("install", e => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => k !== C).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener("fetch", e => {
  if (e.request.method !== "GET") return;
  const url = new URL(e.request.url);
  if (url.origin !== location.origin) return;
  if (url.pathname.endsWith("/data/news.json")) return; // 뉴스 자료는 항상 서버에서 직접
  // no-cache: 브라우저 저장본(최대 10분)을 쓰지 말고 항상 서버에 새 버전 확인
  e.respondWith(fetch(e.request.url, { cache: "no-cache", credentials: "same-origin" }).then(r => {
    if (!r.ok || r.type !== "basic") return r;
    const copy = r.clone();
    caches.open(C).then(c => c.put(e.request.url.split("?")[0], copy));
    return r;
  }).catch(() => caches.match(e.request.url.split("?")[0])));
});
