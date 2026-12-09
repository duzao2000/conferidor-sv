// Service worker do Conferidor SV: shell offline + cache dos tiles do OSM. Registrado pelo app.js (escopo: app/).
const CACHE = 'sv-v3', TILES = 'sv-tiles', MAX_TILES = 3000;
const SHELL = [
  './', 'index.html', 'manifest.webmanifest',
  'js/app.js', 'js/regras.js', 'js/dados.js', 'js/mapa.js', 'js/conferencia.js', 'js/saidas.js',
  'css/app.css', 'css/mapa.css', 'css/conferencia.css', 'css/saidas.css',
  'vendor/leaflet.js', 'vendor/leaflet.css', 'vendor/jszip.min.js', 'vendor/xlsx.mini.min.js', 'vendor/idb-keyval.js',
  'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png',
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(nomes => Promise.all(nomes.filter(n => n !== CACHE && n !== TILES).map(n => caches.delete(n))))
    .then(() => self.clients.claim()));
});

let novosTiles = 0;
// shortcut: tiles só das áreas já vistas online; pacote offline de tiles é pós-protótipo.
async function tile(req) {
  const cache = await caches.open(TILES);
  const salvo = await cache.match(req);
  if (salvo) return salvo;
  const resp = await fetch(req);
  if (resp.ok) {
    await cache.put(req, resp.clone());
    // keys() vem em ordem de inserção: apaga as mais antigas; confere a cada 100 tiles para não listar o cache a cada um.
    if (++novosTiles % 100 === 0) {
      const chaves = await cache.keys();
      await Promise.all(chaves.slice(0, chaves.length - MAX_TILES).map(k => cache.delete(k)));
    }
  }
  return resp;
}

// Shell: responde do cache na hora (sinal fraco na estrada) e atualiza em segundo plano para a próxima abertura.
async function shell(e) {
  const cache = await caches.open(CACHE);
  const salvo = await cache.match(e.request);
  const rede = fetch(e.request).then(async resp => {
    if (resp.ok) await cache.put(e.request, resp.clone());
    return resp;
  });
  if (salvo) {
    e.waitUntil(rede.catch(() => {}));
    return salvo;
  }
  return rede;
}

self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if (url.hostname.endsWith('tile.openstreetmap.org')) e.respondWith(tile(e.request));
  else if (url.origin === self.location.origin) e.respondWith(shell(e));
});
