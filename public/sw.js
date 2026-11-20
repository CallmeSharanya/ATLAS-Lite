/**
 * Atlas Lite service worker (SPEC Phase 10).
 *
 * - "save-offline" message: download a list of URLs into the cache and report
 *   progress on the message port.
 * - SOG rungs and audio (presigned S3 links, whose query string changes on
 *   every request) are served cache-first, matched with ignoreSearch.
 * - Hashed Next.js files are served cache-first.
 * - Pages and the package API go to the network first and fall back to the
 *   cache when offline.
 */

const CACHE = "atlas-offline-v1";

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

function isSceneFile(url) {
  return /\.(sog|mp3)$/i.test(url.pathname);
}

self.addEventListener("message", (event) => {
  const data = event.data || {};
  if (data.type !== "save-offline" || !Array.isArray(data.urls)) return;
  const port = event.ports && event.ports[0];
  const report = (message) => (port ? port.postMessage(message) : undefined);

  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      const urls = [...new Set(data.urls)];
      let done = 0;
      const failed = [];
      for (const url of urls) {
        try {
          const sameOrigin = new URL(url, self.location.href).origin === self.location.origin;
          // Cross-origin files need a CORS response to be readable by the page later.
          const response = await fetch(url, { mode: sameOrigin ? "same-origin" : "cors", cache: "no-store" });
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          const parsed = new URL(url, self.location.href);
          // Store scene files without the presigned query so later links match.
          const key = isSceneFile(parsed) ? parsed.origin + parsed.pathname : url;
          await cache.put(key, response);
        } catch (error) {
          failed.push(url);
        }
        done += 1;
        report({ type: "save-progress", done, total: urls.length });
      }
      report({ type: "save-done", total: urls.length, failed });
    })()
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);

  if (isSceneFile(url) || url.pathname.startsWith("/_next/static/")) {
    // Cache-first for large or immutable files.
    event.respondWith(
      caches.match(request, { ignoreSearch: isSceneFile(url) }).then((cached) => cached || fetch(request))
    );
    return;
  }

  if (url.origin !== self.location.origin) return;

  // Network-first for pages, the package API and everything else we saved.
  event.respondWith(
    fetch(request).catch(async () => {
      const cached = await caches.match(request);
      if (cached) return cached;
      throw new Error("offline and not saved");
    })
  );
});
