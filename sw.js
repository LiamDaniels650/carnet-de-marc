// Garde l'app sur l'appareil pour l'ouvrir sans Internet.
const VERSION = '1.1.0';
const CACHE = 'carnet-' + VERSION;
const FILES = [
  './',
  'css/app.css',
  'fonts/nunito-sans-500.woff2',
  'fonts/nunito-sans-700.woff2',
  'fonts/rokkitt-700.woff2',
  'icons/apple-touch-icon.png',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable.png',
  'index.html',
  'js/app.js',
  'js/chords.js',
  'js/db.js',
  'js/metronome.js',
  'js/player.js',
  'js/reader.js',
  'js/tuner.js',
  'js/ui.js',
  'lib/pdf.min.mjs',
  'lib/pdf.worker.min.mjs',
  'lib/standard_fonts/FoxitDingbats.pfb',
  'lib/standard_fonts/FoxitFixed.pfb',
  'lib/standard_fonts/FoxitFixedBold.pfb',
  'lib/standard_fonts/FoxitFixedBoldItalic.pfb',
  'lib/standard_fonts/FoxitFixedItalic.pfb',
  'lib/standard_fonts/FoxitSerif.pfb',
  'lib/standard_fonts/FoxitSerifBold.pfb',
  'lib/standard_fonts/FoxitSerifBoldItalic.pfb',
  'lib/standard_fonts/FoxitSerifItalic.pfb',
  'lib/standard_fonts/FoxitSymbol.pfb',
  'lib/standard_fonts/LiberationSans-Bold.ttf',
  'lib/standard_fonts/LiberationSans-BoldItalic.ttf',
  'lib/standard_fonts/LiberationSans-Italic.ttf',
  'lib/standard_fonts/LiberationSans-Regular.ttf',
  'manifest.webmanifest',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))));
});
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('carnet-') && k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});
self.addEventListener('message', (e) => { if (e.data === 'go') self.skipWaiting(); });
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith((async () => {
    const c = await caches.open(CACHE);
    const hit = await c.match(e.request.mode === 'navigate' ? './' : e.request, { ignoreSearch: true });
    return hit || fetch(e.request);
  })());
});
