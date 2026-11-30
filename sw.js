
"use strict";

const CACHE_NAME = "mi-balance-static-v2";
const DATA_CACHE = "mi-balance-data-v1";

const APP_FILES = [
  "./",
  "./index.html",
  "./styles.css",
  "./app.js",
  "./manifest.json",
  "./movements.json"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_FILES))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys
          .filter((key) =>
            key.startsWith("mi-balance-static-") &&
            key !== CACHE_NAME
          )
          .map((key) => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);

  if (
    request.method !== "GET" ||
    url.origin !== self.location.origin
  ) {
    return;
  }

  // 1. Archivo maestro financiero:
  // consultar primero la versión publicada en GitHub.
  if (url.pathname.endsWith("/movements.json")) {
    event.respondWith(
      fetch(new Request(request, { cache: "no-store" }))
        .then(async (response) => {
          if (response.ok) {
            const cache = await caches.open(DATA_CACHE);
            await cache.put(request, response.clone());
          }
          return response;
        })
        .catch(async () => {
          const cached = await caches.match(request);

          if (cached) return cached;

          return new Response(
            JSON.stringify({
              error: "No hay conexión ni respaldo disponible."
            }),
            {
              status: 503,
              headers: {
                "Content-Type": "application/json"
              }
            }
          );
        })
    );
    return;
  }

  // 2. Navegación: primero intentar obtener la página publicada.
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();

            caches.open(CACHE_NAME).then((cache) => {
              cache.put("./index.html", copy);
            });
          }

          return response;
        })
        .catch(async () => {
          return (await caches.match("./index.html")) ||
            (await caches.match("./"));
        })
    );
    return;
  }

  // 3. Recursos estáticos: utilizar caché y después red.
  event.respondWith(
    caches.match(request)
      .then((cached) => cached || fetch(request))
  );
});
