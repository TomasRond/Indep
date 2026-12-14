// Service worker de Indep (PWA). Cache-First para todo lo propio: la app abre al instante y funciona sin conexión.
// Los datos viven en IndexedDB (no pasan por acá). Las APIs externas (cotizaciones, Drive, Coto) van siempre a la red.
const VERSION = '1.4.0-9c14a89666';
const CACHE = 'indep-' + VERSION;
const ASSETS = [
  "./",
  "CHANGELOG.md",
  "agenda.css",
  "agenda.js",
  "apariencia-admin.js",
  "apariencia.js",
  "app.js",
  "apple-touch-icon.png",
  "asistente.js",
  "assets/Indep.ico",
  "assets/abaco-324.png",
  "assets/abaco-windows.svg",
  "assets/grano-vidrio.svg",
  "assets/iconos.svg",
  "assets/sello.svg",
  "calendario.css",
  "compras.js",
  "coto.js",
  "dark-glass.css",
  "despensa.css",
  "despensa.js",
  "fase3.css",
  "glass.css",
  "grupos.js",
  "icon-192.png",
  "icon-512.png",
  "icon-maskable-512.png",
  "icon-maskable.svg",
  "icon.svg",
  "indep-web.js",
  "index.html",
  "inicio.css",
  "inicio.js",
  "manifest.json",
  "movil.css",
  "movil.js",
  "notas.js",
  "objetivos.js",
  "paleta.js",
  "shader.js",
  "simulador.css",
  "styles.css",
  "sync-ui.js",
  "textura-piedra.jpg",
  "textures.css",
  "textures.js"
];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(key => key.startsWith('indep-') && key !== CACHE).map(key => caches.delete(key))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return; // APIs externas: siempre red (el runtime maneja la caché de datos).
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    // La página abre desde caché aunque venga con parámetros (?vista=..., ?origen=pwa).
    const key = request.mode === 'navigate' ? new URL('./index.html', self.location).href : request;
    const hit = await cache.match(key, { ignoreSearch: request.mode === 'navigate' });
    if (hit) return hit;
    try {
      const response = await fetch(request);
      if (response.ok && response.type === 'basic') cache.put(request, response.clone());
      return response;
    } catch {
      return request.mode === 'navigate' ? (await cache.match(new URL('./index.html', self.location).href)) ?? Response.error() : Response.error();
    }
  })());
});

// La app avisa cuando quiere activar una versión nueva ya descargada.
self.addEventListener('message', event => {
  if (event.data === 'activar') self.skipWaiting();
});
