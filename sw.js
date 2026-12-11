/* Guarda la app en el teléfono para que abra al instante y sin señal.
   Las peticiones a Google (datos) no pasan por aquí: van directo a la red. */
var VERSION = 'casa-v5';
var ARCHIVOS = ['./', 'index.html', 'app.js', 'logica.js', 'manifest.webmanifest', 'icono-192.png', 'icono-512.png'];
self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(VERSION).then(function (c) { return c.addAll(ARCHIVOS.map(function (a) { return new Request(a, { cache: 'reload' }); })); }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (ks) {
    return Promise.all(ks.filter(function (k) { return k !== VERSION; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
/* Primero la copia guardada (rápido); en segundo plano se actualiza para la próxima vez.
   cache 'reload'/'no-cache': pide al servidor la versión vigente, no la del caché del navegador. */
self.addEventListener('fetch', function (e) {
  var u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== self.location.origin) return;
  var base = self.registration.scope, rel = u.href.split('?')[0].split('#')[0].replace(base, '');
  var esApp = e.request.mode === 'navigate' || ARCHIVOS.indexOf(rel) >= 0 || rel === '';
  if (!esApp) return;                       // solo los archivos de la app; nada más se guarda
  var clave = e.request.mode === 'navigate' || rel === '' ? 'index.html' : rel;
  e.respondWith(caches.open(VERSION).then(function (c) {
    return c.match(clave, { ignoreSearch: true }).then(function (guardado) {
      var red = fetch(base + clave, { cache: 'no-cache' }).then(function (r) { if (r && r.ok) c.put(clave, r.clone()); return r; }).catch(function () { return guardado; });
      return guardado || red;
    });
  }));
});
