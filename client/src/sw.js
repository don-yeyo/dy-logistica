import { precacheAndRoute } from 'workbox-precaching';
import { registerRoute } from 'workbox-routing';
import { NetworkFirst, StaleWhileRevalidate } from 'workbox-strategies';
import { ExpirationPlugin } from 'workbox-expiration';
import { CacheableResponsePlugin } from 'workbox-cacheable-response';

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

precacheAndRoute(self.__WB_MANIFEST);

// Fallback explícito para evitar `TypeError: Failed to convert value to 'Response'`
// cuando no hay conectividad ni entrada en caché (permite que Axios maneje el error de red).
const networkErrorFallbackPlugin = {
  handlerDidError: async () => Response.error()
};

registerRoute(
  ({ url, request }) =>
    request.method === 'GET' &&
    (url.pathname.startsWith('/api/remitos/evidencias/') ||
      (url.pathname.startsWith('/api/remitos/firmas/') && url.pathname.endsWith('/imagen'))),
  new StaleWhileRevalidate({
    cacheName: 'evidencias-media-cache',
    plugins: [
      new ExpirationPlugin({
        maxEntries: 80,
        maxAgeSeconds: 60 * 60 * 24 * 7
      }),
      new CacheableResponsePlugin({
        statuses: [0, 200]
      }),
      networkErrorFallbackPlugin
    ]
  })
);

registerRoute(
  ({ url, request }) =>
    request.method === 'GET' &&
    url.pathname.startsWith('/api/') &&
    !url.pathname.startsWith('/api/auth/') &&
    !url.pathname.includes('/system/version'),
  new NetworkFirst({
    cacheName: 'api-cache',
    networkTimeoutSeconds: 4,
    plugins: [
      new CacheableResponsePlugin({
        statuses: [200]
      }),
      new ExpirationPlugin({
        maxEntries: 100,
        maxAgeSeconds: 60 * 60 * 24
      }),
      networkErrorFallbackPlugin
    ]
  })
);

self.addEventListener('push', (event) => {
  const data = event.data
    ? event.data.json()
    : {
        title: 'Don Yeyo Logística',
        body: 'Tienes una actualización pendiente en la aplicación.',
        icon: '/icons/icon-192x192.png'
      };

  const options = {
    body: data.body,
    icon: data.icon || '/icons/icon-192x192.png',
    badge: data.badge || '/icons/icon-192x192.png',
    data: data.data || {}
  };

  event.waitUntil(self.registration.showNotification(data.title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const urlToOpen = event.notification.data?.url || '/';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windowClients) => {
      for (const client of windowClients) {
        if (client.url.includes(urlToOpen) && 'focus' in client) {
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(urlToOpen);
      }
      return undefined;
    })
  );
});
