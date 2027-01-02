/* Service worker da página de homologação Web Push (spike, sintético).
   Todo push mostra notificação; clique só abre rota interna. */
self.addEventListener('push', (event) => {
  let payload = {};
  try { payload = event.data ? event.data.json() : {}; } catch { payload = {}; }
  const url = typeof payload.url === 'string' && /^\/(?!\/)/.test(payload.url) ? payload.url : '/app';
  event.waitUntil(
    self.registration.showNotification(payload.title || 'Birth Hub 360', {
      body: payload.body || 'Você tem uma nova notificação.',
      data: { url, sentAt: payload.sentAt || null },
    }),
  );
});
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = event.notification.data && /^\/(?!\/)/.test(event.notification.data.url || '')
    ? event.notification.data.url : '/app';
  event.waitUntil(clients.openWindow(url));
});
