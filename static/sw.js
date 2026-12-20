// Caches the app shell so it opens offline; API calls always go to the network.
const CACHE = "cf-dash-v44";
const SHELL = ["./", ...[
  "style.css", "material.css", "glass.css", "settings.css", "motion.css", "appearance.js", "app.js", "motion.js",
  "vendor/navbar/navbar.css", "roboto-flex.woff2",
  "icon.svg", "manifest.webmanifest",
].map(file => "static/" + file)];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith("cf-dash-v") && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.pathname.includes("/api/")) return;
  // Network first, so a deploy shows up right away; fall back to the cache.
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        if (res.ok) caches.open(CACHE).then((c) => c.put(e.request, res.clone()));
        return res;
      })
      .catch(() => caches.match(e.request))
  );
});
