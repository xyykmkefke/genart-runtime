/* genart PWA Service Worker（genart-pwa-43733c2a）
 * 预缓存应用壳，cache-first：离线打开即完整画廊。
 * 作品渲染全在本地确定性完成，无任何网络请求依赖。 */
var CACHE = "genart-pwa-43733c2a";
var PRECACHE = ["./","./index.html","./runtime.js","./manifest.webmanifest","./icons/icon-192.png","./icons/icon-512.png"];
var CACHE_PREFIX = "genart-pwa-";

self.addEventListener("install", function (e) {
  // 单个资源失败不应让整个 SW 永远装不上（allSettled + 警告）；装载后立刻接管。
  e.waitUntil(caches.open(CACHE).then(function (c) {
    return Promise.allSettled(PRECACHE.map(function (u) { return c.add(u); }));
  }).then(function (results) {
    var failed = results.filter(function (r) { return r.status === "rejected"; }).length;
    if (failed) console.warn("precache 部分失败:", failed + "/" + PRECACHE.length);
    return self.skipWaiting();
  }));
});

self.addEventListener("activate", function (e) {
  // 只清理本应用命名空间的旧缓存：同源下别的应用缓存不能被误删。
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k !== CACHE && k.indexOf(CACHE_PREFIX) === 0; }).map(function (k) {
      return caches.delete(k);
    }));
  }).then(function () { return self.clients.claim(); }));
});

self.addEventListener("fetch", function (e) {
  if (e.request.method !== "GET" || new URL(e.request.url).origin !== self.location.origin) return;
  e.respondWith(
    caches.match(e.request).then(function (hit) {
      if (hit) return hit;
      return fetch(e.request).then(function (resp) {
        if (resp.ok) {
          var copy = resp.clone();
          // 写缓存失败（配额/不可缓存响应）不能变成未处理的 rejection。
          caches.open(CACHE).then(function (c) { return c.put(e.request, copy); }).catch(function () {});
        }
        return resp;
      });
    })
  );
});
