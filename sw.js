var SW_URL = new URL(self.location.href);
var BASE = new URL("./", SW_URL).href;          /* .../hongkong-trip/ */
var CACHE = "hka-v3";
var CORE = [
  BASE,
  BASE + "index.html",
  BASE + "manifest.webmanifest",
  BASE + "assets/hk-192.png",
  BASE + "assets/hk-512.png"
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
          keys.map(function (k) { return !["hka-v1","hka-v2"].includes(k) ? null : caches.delete(k); })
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

self.addEventListener('push',event=>{
 let data={};try{data=event.data.json()}catch{}
 const valid=/^[a-f0-9-]{36}$/.test(data.post);
 const body=({reply:'내 댓글에 답글이 달렸어요.',heart:'내 이야기에 하트가 달렸어요.',comment:'내 이야기에 댓글이 달렸어요.',post:'새로운 여행 이야기가 올라왔어요.'})[data.kind]||'새 소식이 있어요.';
 event.waitUntil(self.registration.showNotification('HongKong Trip',{body,icon:BASE+'assets/hk-192.png',data:{post:valid?data.post:'',thread:['comment','reply'].includes(data.kind)}}))
});
self.addEventListener('notificationclick',event=>{
 event.notification.close();
 const post=event.notification.data?.post||'',thread=!!event.notification.data?.thread;
 event.waitUntil((async()=>{
 const tabs=await clients.matchAll({type:'window',includeUncontrolled:true});
 const tab=tabs.find(t=>t.url.startsWith(BASE));
 if(tab){await tab.focus();tab.postMessage({type:'OPEN_POST',post,thread});return}
 await clients.openWindow(BASE+'?post='+encodeURIComponent(post)+(thread?'&thread=1':''))
 })())
});
