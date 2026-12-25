// Offline support. Bump VERSION to throw away everything cached by older builds.
const PREFIX = "am-fm-lab-";
const VERSION = PREFIX + "v1";
const SHELL = ["./", "./index.html"];
const STATIC = [
  "./manifest.webmanifest",
  "./favicon.svg",
  "./icon-192.png",
  "./icon-512.png",
  "./maskable-512.png",
  "./apple-touch-icon-180.png",
];

const absolute = (path) => new URL(path, self.registration.scope).href;

// Vite adds a hash to file names, so read them from the HTML and then from the
// JavaScript. The second step finds the Web Worker file, which the HTML never names.
async function cacheAssets(cache, html) {
  const found = /[\w.-]+-[\w-]{8}\.(?:js|css)\b/g;
  const queue = (html.match(found) || []).map((name) => absolute("./assets/" + name));
  const seen = new Set();
  while (queue.length) {
    const url = queue.pop();
    if (seen.has(url)) continue;
    seen.add(url);
    let res = await cache.match(url, { ignoreVary: true });
    if (!res) {
      res = await fetch(url);
      if (!res.ok) continue;
      await cache.put(url, res.clone());
    }
    if (url.endsWith(".js")) {
      const code = await res.text();
      for (const name of code.match(found) || []) queue.push(absolute("./assets/" + name));
    }
  }
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(VERSION);
      await cache.addAll([...SHELL, ...STATIC].map((path) => new Request(path, { cache: "reload" })));
      const page = await cache.match("./index.html", { ignoreVary: true });
      await cacheAssets(cache, await page.text());
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      // Only delete our own caches: other apps can share the same origin (GitHub Pages).
      for (const key of await caches.keys()) {
        if (key.startsWith(PREFIX) && key !== VERSION) await caches.delete(key);
      }
      await self.clients.claim();
    })(),
  );
});

// Pages: network first, so a new deploy shows up at once. Cached page when offline.
async function page(event) {
  const cache = await caches.open(VERSION);
  try {
    const res = await fetch(event.request);
    const path = new URL(event.request.url).pathname;
    const isApp = SHELL.some((p) => new URL(absolute(p)).pathname === path);
    if (res.ok && isApp) {
      const copy = res.clone();
      event.waitUntil(
        (async () => {
          await cache.put("./index.html", copy.clone());
          await cacheAssets(cache, await copy.text());
        })().catch(() => {}),
      );
    }
    return res;
  } catch (err) {
    const cached = await cache.match("./index.html", { ignoreVary: true });
    if (cached) return cached;
    throw err;
  }
}

// Hashed assets and icons: cache first.
async function asset(request) {
  const cache = await caches.open(VERSION);
  const cached = await cache.match(request, { ignoreVary: true });
  if (cached) return cached;
  const res = await fetch(request);
  if (res.ok) await cache.put(request, res.clone());
  return res;
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  if (request.mode === "navigate") {
    event.respondWith(page(event));
  } else if (url.href.startsWith(absolute("./assets/")) || STATIC.some((p) => url.href === absolute(p))) {
    event.respondWith(asset(request));
  }
});
