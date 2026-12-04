self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("message", (event) => {
  if (event.data?.type === "ACTIVATE") event.waitUntil(self.skipWaiting());
});

// La sesión y el catálogo se consultan siempre por red.
self.addEventListener("fetch", (event) => {
  if (event.request.mode !== "navigate" || new URL(event.request.url).origin !== self.location.origin) return;
  event.respondWith(fetch(event.request).catch(() => new Response(
    '<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Watcher Pisos · Sin conexión</title><style>body{background:#f6f4ee;color:#292e25;font:1rem system-ui;max-width:34rem;margin:14vh auto;padding:1.5rem}a{color:#2e5241}</style><h1>Sin conexión</h1><p>Conéctate a internet para consultar tus anuncios y comprobar tu sesión.</p><a href="/">Volver a intentar</a></html>',
    { status: 503, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } },
  )));
});

self.addEventListener("push", (event) => {
  let payload;
  try { payload = event.data?.json(); } catch { return; }
  if (!payload?.title) return;
  event.waitUntil(self.registration.showNotification(payload.title, {
    body: payload.body, tag: payload.tag, icon: "/icon-192.png",
    badge: "/icon-192.png", data: { url: payload.url },
  }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const path = event.notification.data?.url;
  const url = new URL(typeof path === "string" && /^\/anuncios\/[a-zA-Z0-9_-]+$/.test(path) ? path : "/", self.location.origin).href;
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const exact = windows.find((client) => client.url === url);
    if (exact) return exact.focus();
    return self.clients.openWindow(url);
  })());
});
