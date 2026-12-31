var SW_URL = new URL(self.location.href);
var BASE = new URL("./", SW_URL).href;          /* .../hongkong-trip/ */
var CACHE = "hka-v5";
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
          keys.map(function (k) { return !["hka-v1","hka-v2","hka-v3","hka-v4"].includes(k) ? null : caches.delete(k); })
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
      fetch(req,{cache:"no-store"})
        .then(function (res) {
          if (!res.ok) return res;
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

// One visible notification per device. The active notification is the counter,
// so opening or dismissing it resets the next notification to one.
const ALBUM_ALERT_TAG='hongkong-trip-inbox';
let alertQueue=Promise.resolve();
function albumAlerts(){
 return self.registration.getNotifications().then(list=>list.filter(n=>n.tag===ALBUM_ALERT_TAG||n.title==='HongKong Trip'))
}
function alertCount(list){
 return list.reduce((total,n)=>total+(n.tag===ALBUM_ALERT_TAG&&Number.isSafeInteger(n.data?.count)&&n.data.count>0?n.data.count:1),0)
}
async function updateAppBadge(count){
 try{
  if(count>0&&typeof self.navigator?.setAppBadge==='function')await self.navigator.setAppBadge(count);
  if(count===0&&typeof self.navigator?.clearAppBadge==='function')await self.navigator.clearAppBadge()
 }catch{}
}
async function showGroupedAlert(data){
 const previous=await albumAlerts(),count=alertCount(previous)+1;
 const valid=/^[a-f0-9-]{36}$/.test(data.post);
 await self.registration.showNotification('HongKong Trip',{
  body:'새 알림 '+count+'개',
  tag:ALBUM_ALERT_TAG,
  renotify:false,
  silent:previous.length>0,
  icon:BASE+'assets/hk-192.png',
  data:{count,post:valid?data.post:'',thread:['comment','reply'].includes(data.kind)}
 });
 // Clean up any old, untagged HongKong Trip notifications after replacement succeeds.
 for(const n of previous)if(n.tag!==ALBUM_ALERT_TAG)n.close();
 await updateAppBadge(count)
}
self.addEventListener('push',event=>{
 let data={};try{data=event.data.json()||{}}catch{}
 // Serialize overlapping pushes so a rapid burst cannot drop increments.
 alertQueue=alertQueue.catch(()=>{}).then(()=>showGroupedAlert(data));
 event.waitUntil(alertQueue)
});
self.addEventListener('notificationclose',event=>{
 if(event.notification.tag!==ALBUM_ALERT_TAG&&event.notification.title!=='HongKong Trip')return;
 event.waitUntil(alertQueue.catch(()=>{}).then(albumAlerts).then(list=>updateAppBadge(alertCount(list))))
});
self.addEventListener('notificationclick',event=>{
 event.notification.close();
 const post=event.notification.data?.post||'',thread=!!event.notification.data?.thread;
 event.waitUntil(Promise.all([
 alertQueue.catch(()=>{}).then(albumAlerts).then(list=>updateAppBadge(alertCount(list))),
 (async()=>{
 const tabs=await clients.matchAll({type:'window',includeUncontrolled:true});
 const tab=tabs.find(t=>t.url.startsWith(BASE));
 if(tab){await tab.focus();tab.postMessage({type:'OPEN_POST',post,thread});return}
 await clients.openWindow(BASE+'?post='+encodeURIComponent(post)+(thread?'&thread=1':''))
 })()
 ]))
});
