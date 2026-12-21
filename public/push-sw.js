// Notifications de DayBoost : chargé par le service worker de l'app (workbox importScripts).
self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { title: 'DayBoost', body: event.data ? event.data.text() : '' };
  }
  const title = data.title || 'DayBoost';
  event.waitUntil(
    self.registration.showNotification(title, {
      body: data.body || '',
      tag: data.tag || undefined,
      // Pas d'« icon » : sur Android il s'affiche en grand à droite, en double du logo de l'app déjà à gauche.
      // « badge » = petite icône de la barre d'état Android : Android n'en garde que la transparence,
      // donc il faut une silhouette blanche sur fond transparent (sinon on voit un carré blanc).
      badge: 'notification-badge.png',
      data: { url: data.url || './' },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || './', self.registration.scope).href;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const c of list) if (c.url.startsWith(self.registration.scope) && 'focus' in c) return c.focus();
      return self.clients.openWindow(target);
    }),
  );
});
