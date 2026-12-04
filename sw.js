/* 홍콩 영화 앵글 여권 — Service Worker
   목적: Chrome 설치 조건(installable) 충족 + 새 배포가 바로 반영되는 가벼운 캐시.
   - HTML/내비게이션: network-first (구버전 고착 방지)
   - 이미지 등 정적 자산: stale-while-revalidate (빠른 표시 + 백그라운드 갱신)
   - 실패 시에만 캐시로 대체 */
var SW_URL = new URL(self.location.href);
var BASE = new URL("./", SW_URL).href;          /* .../hongkong-trip/ */
var CACHE = "hka-v1";
var CORE = [
  BASE,
  BASE + "index.html",
  BASE + "manifest.webmanifest",
  BASE + "assets/icon-192.png",
  BASE + "assets/icon-512.png"
];

self.addEventListener("install", function (event) {
  event.waitUntil(
    caches
      .open(CACHE)
      .then(function (cache) {
        return Promise.all(
          CORE.map(function (url) {
            return cache.add(new Request(url, { cache: "reload" })).catch(function () {});
          })
        );
      })
      .then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener("activate", function (event) {
  event.waitUntil(
    caches
      .keys()
      .then(function (keys) {
        return Promise.all(
          keys.map(function (k) { return k === CACHE ? null : caches.delete(k); })
        );
      })
      .then(function () { return self.clients.claim(); })
  );
});

self.addEventListener("message", function (event) {
  if (event.data === "SKIP_WAITING" || (event.data && event.data.type === "SKIP_WAITING")) {
    self.skipWaiting();
  }
});

function isStaticAsset(url) {
  return /\.(?:png|jpe?g|webp|gif|svg|ico|css|js|woff2?|ttf)$/i.test(url.pathname);
}

self.addEventListener("fetch", function (event) {
  var req = event.request;
  if (req.method !== "GET") return;

  var url;
  try { url = new URL(req.url); } catch (e) { return; }
  if (url.origin !== self.location.origin) return;
  if (url.href.indexOf(BASE) !== 0) return;      /* scope 밖은 건드리지 않음 */

  /* 1) 페이지 이동: network-first */
  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req)
        .then(function (res) {
          var copy = res.clone();
          caches.open(CACHE).then(function (c) { c.put(req, copy); }).catch(function () {});
          return res;
        })
        .catch(function () {
          return caches.match(req).then(function (hit) {
            return hit || caches.match(BASE + "index.html") || caches.match(BASE);
          });
        })
    );
    return;
  }

  /* 2) 정적 자산: stale-while-revalidate */
  if (isStaticAsset(url)) {
    event.respondWith(
      caches.match(req).then(function (hit) {
        var net = fetch(req)
          .then(function (res) {
            if (res && (res.status === 200 || res.type === "opaque")) {
              var copy = res.clone();
              caches.open(CACHE).then(function (c) { c.put(req, copy); }).catch(function () {});
            }
            return res;
          })
          .catch(function () { return hit; });
        return hit || net;
      })
    );
    return;
  }

  /* 3) 그 밖의 same-scope 요청: network, 실패 시 캐시 */
  event.respondWith(
    fetch(req)
      .then(function (res) {
        var copy = res.clone();
        caches.open(CACHE).then(function (c) { c.put(req, copy); }).catch(function () {});
        return res;
      })
      .catch(function () {
        return caches.match(req).then(function (hit) {
          return hit || new Response("", { status: 504, statusText: "Offline" });
        });
      })
  );
});
