// Service Worker: legt beim ersten Öffnen alle Dateien auf dem Gerät ab.
// Danach startet die App auch ohne Internet, z. B. auf der Baustelle.
// Bei einer neuen Version ändert sich VERSION, dann wird alles frisch geladen
// (cache: 'reload' umgeht den Zwischenspeicher des Browsers, sonst mischen sich alte und neue Dateien).
const VERSION = '26ad59dd4655', DATEIEN = ["./", "SCHRIFT-LIZENZ.txt", "app.js", "commands.js", "commands2.js", "geo.js", "icon-180.png", "icon-192.png", "icon-512.png", "icon-maske.png", "index.html", "layout3dm.js", "lib/lines/LineMaterial.js", "lib/lines/LineSegments2.js", "lib/lines/LineSegmentsGeometry.js", "lib/rhino3dm.min.js", "lib/three.core.min.js", "lib/three.module.min.js", "manifest.webmanifest", "manifold.js", "manifold.wasm", "material.js", "plan-400.ttf", "plan-600.ttf", "print.js", "render.js", "rhino3dm.wasm", "studio.js", "text.js", "ui-400.woff2", "ui-500.woff2", "ui-600.woff2", "view.js"];
self.addEventListener('install', e => e.waitUntil(caches.open(VERSION).then(c => c.addAll(DATEIEN.map(d => new Request(d, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n !== VERSION).map(n => caches.delete(n)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => { if (e.request.method === 'GET' && new URL(e.request.url).origin === location.origin) e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(r => r || fetch(e.request))); });
