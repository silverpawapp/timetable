/* 電波がなくても使えるようにするしくみ。直したら VERSION を上げる */
const VERSION = "2026-12-12e";
const CACHE = "kyou-" + VERSION;
const SHELL = ["./", "index.html", "style.css", "app.js", "manifest.webmanifest",
  "icons/icon-180.png", "icons/icon-192.png", "icons/icon-512.png", "icons/icon-maskable-512.png",
  "sound/place.mp3", "sound/done.mp3"];

self.addEventListener("install", (e) => {
  // 1つずつ保存する。どれか1つが見つからなくても（音のファイルの上げ忘れなど）更新は止めない
  e.waitUntil(caches.open(CACHE).then((c) => Promise.allSettled(SHELL.map((u) =>
    fetch(new Request(u, { cache: "reload" })).then((res) => { if (res.ok) return c.put(u, res); })))));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith("kyou-") && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener("message", (e) => {
  if (e.data === "skip") self.skipWaiting();
});
self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin === location.origin) {
    e.respondWith(caches.match(req, { ignoreSearch: true }).then((hit) => hit || fetch(req)));
  } else if (/fonts\.(googleapis|gstatic)\.com$/.test(url.hostname)) {
    e.respondWith(caches.open(CACHE).then((c) => c.match(req).then((hit) => {
      const net = fetch(req).then((res) => { if (res && (res.ok || res.type === "opaque")) c.put(req, res.clone()); return res; }).catch(() => hit);
      return hit || net;
    })));
  }
});
