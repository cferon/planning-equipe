// Nom et version du cache (changez la version 'v1' en 'v2', etc., si vous mettez à jour votre site)
const CACHE_NAME = 'mon-app-v2';

// Liste des fichiers de base à mettre en cache dès l'installation
const ASSETS_TO_CACHE = [
  './',
  './index.html',
  './app.js',
  './style.css',
  './logo.png',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png'
];

// 1. INSTALLATION : On télécharge et met en cache les fichiers essentiels
self.addEventListener('install', (event) => {
  console.log('[Service Worker] Installation en cours...');
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      console.log('[Service Worker] Mise en cache des fichiers de base');
      return cache.addAll(ASSETS_TO_CACHE);
    })
  );
  // Force le nouveau Service Worker à s'activer immédiatement sans attendre
  self.skipWaiting();
});

// 2. ACTIVATION : On nettoie les anciens caches pour éviter de garder des fichiers obsolètes
self.addEventListener('activate', (event) => {
  console.log('[Service Worker] Activation en cours...');
  event.waitUntil(
    caches.keys().then((cacheNames) => {
      return Promise.all(
        cacheNames.map((cacheName) => {
          if (cacheName !== CACHE_NAME) {
            console.log('[Service Worker] Suppression de l\'ancien cache :', cacheName);
            return caches.delete(cacheName);
          }
        })
      );
    })
  );
  // Prend le contrôle de toutes les pages ouvertes immédiatement
  self.clients.claim();
});

// 3. FETCH (INTERCEPTION) : Stratégie "Cache First" avec repli sur le réseau
self.addEventListener('fetch', (event) => {
  // On ignore les requêtes non-GET (par exemple les extensions Chrome, etc.)
  if (event.request.method !== 'GET') return;

  event.respondWith(
    caches.match(event.request).then((cachedResponse) => {
      // Si le fichier est présent dans le cache, on le renvoie directement
      if (cachedResponse) {
        return cachedResponse;
      }

      // Sinon, on va le chercher sur le réseau internet
      return fetch(event.request)
        .then((networkResponse) => {
          // Optionnel : Vous pouvez aussi mettre en cache dynamiquement 
          // les nouvelles pages visitées au fur et à mesure si besoin.
          return networkResponse;
        })
        .catch(() => {
          console.log('[Service Worker] Échec de la requête réseau (hors-ligne).');
          return new Response('', {
            status: 504,
            statusText: 'Hors ligne'
          });
        });
    })
  );
});

// 4. PUSH : réception et affichage des notifications
self.addEventListener('push', (event) => {
  event.waitUntil((async () => {
    let data = {};

    if (event.data) {
      try {
        data = event.data.json();
      } catch (error) {
        console.warn('[Push] Payload texte reçu (non-JSON) :', error.message);
        data = {
          body: event.data.text()
        };
      }
    }

    const title = data.title || 'Nouvelle notification';
    const options = {
      body: data.body || 'Une nouvelle information est disponible.',
      icon: new URL(data.icon || 'icons/icon-192.png', self.registration.scope).href,
      badge: new URL(data.badge || 'icons/icon-192.png', self.registration.scope).href,
      tag: data.tag || 'planning-notification',
      data: {
        url: data.url || './'
      }
    };

    await self.registration.showNotification(title, options);
  })());
});

// 5. CLIC : ouverture de l'application
self.addEventListener('notificationclick', (event) => {
  event.notification.close();

  event.waitUntil((async () => {
    const targetUrl = new URL(
      event.notification.data?.url || './',
      self.registration.scope
    ).href;

    const windows = await self.clients.matchAll({
      type: 'window',
      includeUncontrolled: true
    });

    for (const client of windows) {
      if (client.url.startsWith(self.registration.scope)) {
        await client.navigate(targetUrl);
        return client.focus();
      }
    }

    return self.clients.openWindow(targetUrl);
  })());
});