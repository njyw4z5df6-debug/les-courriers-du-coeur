self.addEventListener('push', event => {
  let payload = {};
  try { payload = event.data ? event.data.json() : {}; } catch { /* no private data */ }
  event.waitUntil(self.registration.showNotification((typeof payload.tag === 'string' && (payload.tag === 'cafe-du-coeur' || payload.tag.startsWith('cafe-du-coeur-'))) ? '☕ Le Café du Cœur' : '💌 Les Courriers du Cœur', {
    body: typeof payload.body === 'string' ? payload.body : 'Vous avez une nouvelle notification.',
    icon: '/app-icons/icon-192.png',
    tag: typeof payload.tag === 'string' ? payload.tag : 'courriers-du-coeur',
    data: { url: typeof payload.url === 'string' && /^\/(?!\/)/.test(payload.url) ? payload.url : '/' }
  }));
});
self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil((async () => {
    const path = event.notification.data?.url || '/';
    const target = new URL(path, self.location.origin);
    const windows = await clients.matchAll({ type: 'window', includeUncontrolled: true });
    const existing = windows.find(client => new URL(client.url).origin === target.origin);
    if (existing) {
      await existing.navigate(target.href);
      return existing.focus();
    }
    return clients.openWindow(target.href);
  })());
});
// Never store requests, API responses, accounts or messages in Cache Storage.
// For a failed page navigation, return only this generic connection screen.
self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || request.mode !== 'navigate' || new URL(request.url).origin !== self.location.origin || new URL(request.url).pathname.startsWith('/api/')) return;
  event.respondWith(fetch(request).catch(() => new Response(
    '<!doctype html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Connexion nécessaire</title><body style="font:18px system-ui;background:#fbf7f1;color:#514033;padding:32px"><h1>Connexion nécessaire</h1><p>Les Courriers du Cœur a besoin d’Internet. Réessayez lorsque votre connexion est rétablie.</p><p><a href="/">Réessayer</a></p></body></html>',
    {status:503,headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}}
  )));
});
